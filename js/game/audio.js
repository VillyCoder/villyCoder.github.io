// Sonido del juego con WebAudio. Todo apagado por defecto; se crea al primer toque del usuario.
// Las capas continuas (motor, derrape, viento, turbo) cambian con setTargetAtTime para evitar clics.

export function makeAudio() {
  let ac = null; // AudioContext
  let sfxBus = null;
  let musicBus = null;
  let noise = null; // ruido blanco compartido
  let engine = null; // nodos de las capas continuas
  let sfxOn = false;
  let musicOn = false;
  let musicTimer = 0;
  let nextBeat = 0;
  let beat = 0;

  function init() {
    if (ac) return;
    ac = new (window.AudioContext || window.webkitAudioContext)();
    const compressor = ac.createDynamicsCompressor();
    compressor.threshold.value = -16;
    compressor.knee.value = 12;
    compressor.ratio.value = 4;
    const master = makeGain(0.55);
    master.connect(compressor).connect(ac.destination);
    sfxBus = makeGain(0);
    sfxBus.connect(master);
    musicBus = makeGain(0);
    musicBus.connect(master);
    noise = ac.createBuffer(1, ac.sampleRate * 2, ac.sampleRate);
    const samples = noise.getChannelData(0);
    for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
    engine = buildEngine();
  }

  function makeGain(value) {
    const node = ac.createGain();
    node.gain.value = value;
    return node;
  }
  function makeFilter(type, frequency, q = 1) {
    const node = ac.createBiquadFilter();
    node.type = type;
    node.frequency.value = frequency;
    node.Q.value = q;
    return node;
  }
  function makeOscillator(type, detune = 0) {
    const node = ac.createOscillator();
    node.type = type;
    node.detune.value = detune;
    node.start();
    return node;
  }
  /** Ruido en bucle por un filtro; empieza en silencio. */
  function makeNoiseLayer(type, frequency, q, destination) {
    const source = ac.createBufferSource();
    source.buffer = noise;
    source.loop = true;
    source.start();
    const filter = makeFilter(type, frequency, q);
    const volume = makeGain(0);
    source.connect(filter).connect(volume).connect(destination);
    return { filter, volume };
  }

  function buildEngine() {
    // motor: dos sierras algo desafinadas y una cuadrada una octava por debajo,
    // por un paso bajo que se abre con las vueltas
    const saw = makeOscillator('sawtooth');
    const detunedSaw = makeOscillator('sawtooth', 9);
    const sub = makeOscillator('square');
    const lowpass = makeFilter('lowpass', 600, 3);
    const volume = makeGain(0);
    saw.connect(lowpass);
    detunedSaw.connect(lowpass);
    sub.connect(makeGain(0.45)).connect(lowpass);
    lowpass.connect(volume).connect(sfxBus);
    return {
      saw,
      detunedSaw,
      sub,
      lowpass,
      volume,
      intake: makeNoiseLayer('bandpass', 700, 1.5, volume), // admisión: sube con el acelerador
      skid: makeNoiseLayer('bandpass', 1900, 3, sfxBus),
      wind: makeNoiseLayer('lowpass', 500, 0.7, sfxBus),
      boost: makeNoiseLayer('highpass', 2600, 0.7, sfxBus),
    };
  }

  /** Lleva un parámetro a su valor en unos `seconds`, sin saltos. */
  const glide = (param, value, seconds) => param.setTargetAtTime(value, ac.currentTime, seconds);

  /** Llamada en cada fotograma con el estado del coche del jugador. */
  function update({ active, rpm, gear, throttle, cut, skid, wind, speed, boost }) {
    if (!ac || !sfxOn) return;
    const on = active ? 1 : 0;
    const pitch = 42 + rpm * 150 + gear * 6;
    glide(engine.saw.frequency, pitch, 0.03);
    glide(engine.detunedSaw.frequency, pitch * 1.005, 0.03);
    glide(engine.sub.frequency, pitch * 0.5, 0.03);
    glide(engine.lowpass.frequency, 380 + rpm * 1500 + throttle * 500, 0.05);
    glide(engine.volume.gain, on * (0.05 + throttle * 0.05) * (cut ? 0.35 : 1), cut ? 0.015 : 0.06);
    glide(engine.intake.volume.gain, on * throttle * 0.25, 0.08);
    glide(engine.intake.filter.frequency, 500 + rpm * 900, 0.08);
    glide(engine.skid.volume.gain, on * skid * 0.07, 0.06);
    glide(engine.skid.filter.frequency, 1500 + speed * 900, 0.1);
    glide(engine.wind.volume.gain, on * (wind * 0.16 + speed * 0.015), 0.12);
    glide(engine.wind.filter.frequency, 300 + wind * 900, 0.15);
    glide(engine.boost.volume.gain, on * boost * 0.05, 0.08);
  }

  /** Volumen de un sonido suelto: ataque breve para que no haga clic y caída hasta el silencio. */
  function makeEnvelope(start, attack, peak, duration) {
    const node = ac.createGain();
    node.gain.setValueAtTime(0.0001, start);
    node.gain.exponentialRampToValueAtTime(peak, start + attack);
    node.gain.exponentialRampToValueAtTime(0.0001, start + duration);
    return node;
  }
  function tone(frequency, duration, { type = 'square', vol = 0.06, to = null, delay = 0 } = {}) {
    if (!ac || !sfxOn) return;
    const start = ac.currentTime + delay;
    const oscillator = ac.createOscillator();
    oscillator.type = type;
    oscillator.frequency.setValueAtTime(frequency, start);
    if (to) oscillator.frequency.exponentialRampToValueAtTime(to, start + duration);
    oscillator.connect(makeEnvelope(start, 0.005, vol, duration)).connect(sfxBus);
    oscillator.start(start);
    oscillator.stop(start + duration + 0.05);
  }
  function burst(duration, { type = 'lowpass', f = 800, to = null, vol = 0.12, q = 1, delay = 0 } = {}) {
    if (!ac || !sfxOn) return;
    const start = ac.currentTime + delay;
    const source = ac.createBufferSource();
    source.buffer = noise;
    const filter = makeFilter(type, f, q);
    if (to) filter.frequency.exponentialRampToValueAtTime(to, start + duration);
    source
      .connect(filter)
      .connect(makeEnvelope(start, 0.008, vol, duration))
      .connect(sfxBus);
    source.start(start, Math.random());
    source.stop(start + duration + 0.05);
  }

  const fx = {
    shift(up) {
      burst(0.06, { f: 320, vol: 0.1 });
      if (up) burst(0.12, { type: 'bandpass', f: 180, vol: 0.12, q: 2, delay: 0.04 });
    },
    backfire() {
      burst(0.09, { f: 260, vol: 0.18, q: 3 });
      tone(70, 0.08, { type: 'sine', vol: 0.12 });
    },
    hit() {
      burst(0.35, { f: 1200, to: 150, vol: 0.22 });
      tone(90, 0.3, { type: 'sine', vol: 0.2, to: 40 });
    },
    bump() {
      burst(0.08, { f: 500, vol: 0.12 });
      tone(120, 0.08, { type: 'sine', vol: 0.1 });
    },
    pickup() {
      [660, 880, 1320].forEach((f, i) => tone(f, 0.12, { type: 'triangle', vol: 0.06, delay: i * 0.06 }));
    },
    rocket() {
      burst(0.45, { type: 'bandpass', f: 400, to: 2400, vol: 0.14, q: 2 });
    },
    bug() {
      tone(300, 0.1, { vol: 0.05, to: 150 });
      tone(220, 0.12, { vol: 0.05, delay: 0.08 });
    },
    turbo() {
      burst(0.6, { type: 'highpass', f: 600, to: 4000, vol: 0.14 });
      tone(220, 0.5, { type: 'sawtooth', vol: 0.04, to: 660 });
    },
    draft() {
      burst(0.5, { type: 'bandpass', f: 300, to: 1600, vol: 0.18, q: 1.2 });
      tone(523, 0.12, { type: 'triangle', vol: 0.05 });
      tone(784, 0.18, { type: 'triangle', vol: 0.05, delay: 0.08 });
    },
    pad() {
      tone(990, 0.12, { type: 'triangle', vol: 0.04 });
    },
    count(n) {
      tone(n > 0 ? 440 : 880, n > 0 ? 0.16 : 0.45, { type: 'square', vol: 0.06 });
    },
    lap(last) {
      tone(784, 0.14, { type: 'triangle', vol: 0.06 });
      tone(last ? 1175 : 988, 0.22, { type: 'triangle', vol: 0.06, delay: 0.12 });
    },
    finish(win) {
      const notes = win ? [523, 659, 784, 1047, 1319] : [523, 494, 440, 392];
      notes.forEach((f, i) => tone(f, 0.28, { type: 'triangle', vol: 0.07, delay: i * 0.13 }));
    },
  };

  /* ---------- Música suave (opcional): La menor, Fa, Do, Sol a 96 bpm ---------- */
  const CHORDS = [
    [220, 261.6, 329.6],
    [174.6, 220, 261.6],
    [130.8, 196, 261.6],
    [196, 246.9, 293.7],
  ];
  const EIGHTH = 60 / 96 / 2; // s de una corchea
  const LOOKAHEAD = 0.25; // s de música que se dejan programados

  function musicNote(frequency, start, duration, volume, type) {
    const oscillator = ac.createOscillator();
    oscillator.type = type;
    oscillator.frequency.value = frequency;
    oscillator
      .connect(makeFilter('lowpass', 1400, 0.5))
      .connect(makeEnvelope(start, Math.min(0.08, duration * 0.3), volume, duration))
      .connect(musicBus);
    oscillator.start(start);
    oscillator.stop(start + duration + 0.05);
  }
  function hiHat(start) {
    const source = ac.createBufferSource();
    source.buffer = noise;
    source
      .connect(makeFilter('highpass', 7000))
      .connect(makeEnvelope(start, 0.004, 0.012, 0.05))
      .connect(musicBus);
    source.start(start, Math.random());
    source.stop(start + 0.08);
  }
  function scheduleMusic() {
    while (nextBeat < ac.currentTime + LOOKAHEAD) {
      const chord = CHORDS[Math.floor(beat / 16) % CHORDS.length];
      if (beat % 16 === 0) chord.forEach(note => musicNote(note, nextBeat, EIGHTH * 15, 0.03, 'triangle'));
      if (beat % 4 === 0) musicNote(chord[0] / 2, nextBeat, EIGHTH * 3, 0.06, 'sine');
      musicNote(chord[Math.floor(beat / 2) % 3] * 2, nextBeat, EIGHTH * 0.9, 0.014, 'square');
      if (beat % 2 === 1) hiHat(nextBeat);
      nextBeat += EIGHTH;
      beat++;
    }
  }

  /** Aplica lo que esté encendido; sin nada encendido, duerme el audio tras el fundido. */
  function refresh() {
    glide(sfxBus.gain, sfxOn ? 1 : 0, 0.05);
    glide(musicBus.gain, musicOn ? 1 : 0, 0.3);
    clearInterval(musicTimer);
    if (musicOn) {
      nextBeat = Math.max(nextBeat, ac.currentTime + 0.05);
      musicTimer = setInterval(scheduleMusic, 60);
    }
    if (sfxOn || musicOn) {
      ac.resume();
    } else {
      setTimeout(() => {
        if (!sfxOn && !musicOn) ac.suspend();
      }, 400);
    }
  }

  return {
    ...fx,
    update,
    get sfx() {
      return sfxOn;
    },
    get music() {
      return musicOn;
    },
    toggleSfx() {
      init();
      sfxOn = !sfxOn;
      refresh();
    },
    toggleMusic() {
      init();
      musicOn = !musicOn;
      refresh();
    },
    pause(isPaused) {
      if (!ac) return;
      if (isPaused) {
        clearInterval(musicTimer);
        ac.suspend();
      } else {
        refresh();
      }
    },
  };
}
