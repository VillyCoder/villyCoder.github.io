// Sonido del juego con WebAudio. Todo apagado por defecto; se crea al primer toque del usuario.
// Las capas continuas (motor, derrape, viento, nitro) cambian con setTargetAtTime para evitar clics.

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

  /** Eco de túnel: ruido que se apaga en segundo y medio. */
  function makeEcho() {
    const impulse = ac.createBuffer(2, ac.sampleRate * 1.5, ac.sampleRate);
    for (let channel = 0; channel < 2; channel++) {
      const data = impulse.getChannelData(channel);
      for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / data.length) ** 3;
    }
    const echo = ac.createConvolver();
    echo.buffer = impulse;
    const volume = makeGain(0);
    sfxBus.connect(volume).connect(echo).connect(ac.destination);
    return volume;
  }
  /** Curva que satura la onda y le da el gruñido del escape. */
  function makeDistortion() {
    const shaper = ac.createWaveShaper();
    shaper.curve = Float32Array.from({ length: 257 }, (_, i) => Math.tanh((i / 128 - 1) * 2.6));
    return shaper;
  }

  function buildEngine() {
    // motor: sierras desafinadas a media vuelta de cigüeñal, saturadas y por un filtro que se abre al acelerar
    const voices = [[0.5, 'sawtooth', 0.5], [1, 'sawtooth', 0.42], [1.5, 'square', 0.16], [2.01, 'sawtooth', 0.2]].map(([ratio, type, level], i) => {
      const oscillator = makeOscillator(type, i * 5);
      return { ratio, oscillator, gain: makeGain(level) };
    });
    const mixer = makeGain(0.8);
    const lowpass = makeFilter('lowpass', 600, 2);
    const volume = makeGain(0);
    for (const { oscillator, gain } of voices) oscillator.connect(gain).connect(mixer);
    mixer.connect(makeDistortion()).connect(lowpass).connect(volume).connect(sfxBus);
    const whistle = makeOscillator('sine');
    const whistleVolume = makeGain(0);
    whistle.connect(whistleVolume).connect(sfxBus);
    return {
      voices,
      lowpass,
      volume,
      whistle,
      whistleVolume,
      echo: makeEcho(),
      intake: makeNoiseLayer('bandpass', 700, 1.5, volume), // admisión: sube con el acelerador
      skid: makeNoiseLayer('bandpass', 1500, 5, sfxBus),
      scrape: makeNoiseLayer('bandpass', 3100, 4, sfxBus),
      wind: makeNoiseLayer('lowpass', 500, 0.7, sfxBus),
      nitro: makeNoiseLayer('bandpass', 1800, 0.6, sfxBus),
      rain: makeNoiseLayer('highpass', 5200, 0.4, sfxBus),
    };
  }

  /** Lleva un parámetro a su valor en unos `seconds`, sin saltos. */
  const glide = (param, value, seconds) => param.setTargetAtTime(value, ac.currentTime, seconds);

  /** Llamada en cada fotograma con el estado del coche del jugador; todo va de 0 a 1 salvo la marcha. */
  function update({ active, rpm, gear, throttle, isCut, skid, scrape, speed, nitro, rain, isInside }) {
    if (!ac || !sfxOn) return;
    const on = active ? 1 : 0;
    const pitch = 34 + rpm * 128 + gear * 3;
    for (const { ratio, oscillator } of engine.voices) glide(oscillator.frequency, pitch * ratio * 2, 0.025);
    glide(engine.lowpass.frequency, 260 + rpm * 1500 + throttle * 700 + nitro * 900, 0.05);
    glide(engine.volume.gain, on * (0.05 + throttle * 0.07) * (isCut ? 0.25 : 1), isCut ? 0.012 : 0.05);
    glide(engine.intake.volume.gain, on * throttle * 0.5, 0.08);
    glide(engine.intake.filter.frequency, 500 + rpm * 1300, 0.08);
    // silbido del turbo: tarda en coger presión y se corta al cambiar
    glide(engine.whistle.frequency, 2200 + rpm * 4200, 0.12);
    glide(engine.whistleVolume.gain, on * (isCut ? 0 : rpm * rpm * throttle * 0.012), isCut ? 0.02 : 0.25);
    glide(engine.skid.volume.gain, on * skid * 0.2, 0.06);
    glide(engine.skid.filter.frequency, 1050 + speed * 700 + skid * 250, 0.1);
    glide(engine.scrape.volume.gain, on * scrape * speed * 0.3, 0.03);
    glide(engine.wind.volume.gain, on * speed * speed * 0.09, 0.12);
    glide(engine.wind.filter.frequency, 300 + speed * 900, 0.15);
    glide(engine.nitro.volume.gain, on * nitro * 0.12, 0.08);
    glide(engine.rain.volume.gain, on * (isInside ? 0 : rain) * 0.03, 0.3);
    glide(engine.echo.gain, isInside ? 0.5 : 0, 0.2);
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
      burst(0.05, { f: 300, vol: 0.12 });
      if (!up) return;
      // descarga del turbo y petardeo del escape
      burst(0.26, { type: 'bandpass', f: 3400, to: 1100, vol: 0.09, q: 2.2, delay: 0.02 });
      for (let i = 0; i < 3; i++) burst(0.06, { f: 420 - i * 60, vol: 0.2, q: 2, delay: 0.05 + i * 0.055 });
    },
    nitro() {
      burst(0.8, { type: 'bandpass', f: 500, to: 5200, vol: 0.22, q: 0.9 });
      tone(70, 0.5, { type: 'sine', vol: 0.22, to: 38 });
    },
    handbrake() {
      burst(0.12, { type: 'bandpass', f: 1700, vol: 0.09, q: 3 });
    },
    crash(force) {
      burst(0.32, { f: 1500, to: 160, vol: 0.34 * force });
      burst(0.2, { type: 'bandpass', f: 2600, vol: 0.12 * force, q: 6 });
      tone(88, 0.24, { type: 'sine', vol: 0.26 * force, to: 38 });
    },
    draft() {
      burst(0.5, { type: 'bandpass', f: 300, to: 1600, vol: 0.18, q: 1.2 });
    },
    reward() {
      [659, 988].forEach((f, i) => tone(f, 0.16, { type: 'triangle', vol: 0.05, delay: i * 0.07 }));
    },
    land() {
      burst(0.14, { f: 260, vol: 0.24 });
      tone(85, 0.16, { type: 'sine', vol: 0.16, to: 45 });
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

  /* ---------- Música (opcional): ritmo oscuro a 150 pulsos, en fa menor, escrito aquí nota a nota ---------- */
  const SIXTEENTH = 60 / 150 / 4; // s
  const LOOKAHEAD = 0.25; // s de música que se dejan programados
  const BASS = [43.65, 43.65, 51.91, 38.89]; // fa, fa, la bemol, mi bemol: una nota por compás
  const BELL = [0, -1, -1, 7, -1, -1, 3, -1, 5, -1, -1, 3, -1, 2, -1, -1]; // semitonos sobre fa; -1 calla
  const KICK = [1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 0, 0];

  function musicTone(frequency, start, duration, volume, type, { to = null, cutoff = 1400 } = {}) {
    const oscillator = ac.createOscillator();
    oscillator.type = type;
    oscillator.frequency.setValueAtTime(frequency, start);
    if (to) oscillator.frequency.exponentialRampToValueAtTime(to, start + duration * 0.4);
    oscillator.connect(makeFilter('lowpass', cutoff, 1)).connect(makeEnvelope(start, 0.006, volume, duration)).connect(musicBus);
    oscillator.start(start);
    oscillator.stop(start + duration + 0.05);
  }
  function musicNoise(start, duration, volume, type, frequency) {
    const source = ac.createBufferSource();
    source.buffer = noise;
    source.connect(makeFilter(type, frequency)).connect(makeEnvelope(start, 0.003, volume, duration)).connect(musicBus);
    source.start(start, Math.random());
    source.stop(start + duration + 0.05);
  }
  function scheduleMusic() {
    for (; nextBeat < ac.currentTime + LOOKAHEAD; nextBeat += SIXTEENTH, beat++) {
      const step = beat % 16;
      const bar = Math.floor(beat / 16);
      const hasDrums = bar % 16 > 1;
      if (hasDrums && KICK[step]) musicTone(150, nextBeat, 0.3, 0.34, 'sine', { to: 42 });
      if (hasDrums && step === 8) {
        musicNoise(nextBeat, 0.18, 0.16, 'bandpass', 1900);
        musicTone(190, nextBeat, 0.12, 0.1, 'triangle', { to: 120 });
      }
      if (step % 2 === 0 || (bar % 4 === 3 && step > 11)) musicNoise(nextBeat, 0.04, step % 4 === 2 ? 0.05 : 0.026, 'highpass', 8200);
      if (step % 4 === 0 || step === 6 || step === 14) {
        // bajo de dos sierras que baten entre sí
        for (const detune of [1, 1.009]) musicTone(BASS[bar % 4] * detune, nextBeat, SIXTEENTH * 3.4, 0.11, 'sawtooth', { cutoff: 260 + 180 * Math.sin(beat * 0.05) });
      }
      const note = BELL[(step + (bar % 2 ? 0 : 3)) % 16];
      if (bar % 8 > 3 && note >= 0) {
        // cencerro: dos cuadradas en quinta desafinada
        const f = 349.2 * 2 ** (note / 12);
        for (const ratio of [1, 1.48]) musicTone(f * ratio, nextBeat, 0.2, 0.035, 'square', { cutoff: 2600 });
      }
    }
  }

  /** Aplica lo que esté encendido; sin nada encendido, duerme el audio tras el fundido. */
  let isPaused = false;
  function refresh() {
    if (isPaused) return; // al reanudar se vuelve a llamar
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
    pause(value) {
      isPaused = value;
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
