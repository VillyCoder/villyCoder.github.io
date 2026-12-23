// Sonido del juego con WebAudio.
// Motores, petardazos y gomas son grabaciones reales (ver herramientas/sonidos.mjs): bucles a varias vueltas, con carga y en
// retención, que se funden entre sí y se aceleran para seguir al motor. Lo demás se sintetiza aquí.
// Las capas continuas cambian con setTargetAtTime para evitar clics.
import { CLICK, POPS, SAMPLES } from './samples.js';
import { clamp } from './util.js';

const LOOPS_URL = new URL('../../assets/juego/sonidos.mp3', import.meta.url);
const [IDLE_REVS, REVS_RANGE] = [8, 108]; // vueltas por segundo: 8 + 108 × aguja

/** Voz de cada coche: tono, graves, saturación, soplido del turbo y traqueteo de cilindros desiguales. */
const VOICES = {
  kitsune: { pitch: 1, bass: 4, drive: 2.2, turbo: 0.8, rumble: 0 },
  raijin: { pitch: 0.8, bass: 7, drive: 2.8, turbo: 0.6, rumble: 0.12 },
  hayabi: { pitch: 0.9, bass: 6, drive: 2.4, turbo: 1, rumble: 0.34 },
  onibi: { pitch: 1.13, bass: 2, drive: 1.8, turbo: 0, rumble: 0 },
};
const PULLING = ['idle', 'low', 'middle', 'high']; // de menos a más vueltas
const COASTING = ['idle', 'coastLow', 'coastHigh'];

/** `context`: el AudioContext creado al abrir el juego; sin él, se crea al encender el sonido. */
export function makeAudio(context) {
  let ac = null; // AudioContext
  let sfxBus = null;
  let musicBus = null;
  let noise = null; // ruido blanco compartido
  let recording = null; // sonidos.mp3 ya descodificado
  let lag = 0; // s que este navegador retrasa el principio del MP3
  let layers = null; // ruidos continuos: viento, nitro, lluvia…
  let motor = null; // el del jugador
  let rivalMotor = null; // el del rival más cercano
  let squeal = null;
  let scrub = null;
  let sfxOn = false;
  let musicOn = false;
  let musicTimer = 0;
  let nextBeat = 0;
  let beat = 0;

  function init() {
    if (ac) return;
    ac = context ?? new (window.AudioContext || window.webkitAudioContext)();
    // en iPhone, que suene también con el interruptor de silencio puesto
    if (navigator.audioSession) navigator.audioSession.type = 'playback';
    const compressor = ac.createDynamicsCompressor();
    compressor.threshold.value = -16;
    compressor.knee.value = 12;
    compressor.ratio.value = 4;
    compressor.attack.value = 0.012; // deja pasar el golpe de cada petardazo
    const master = makeGain(0.42);
    // redondea los picos de los petardazos en vez de recortarlos
    const softClip = ac.createWaveShaper();
    softClip.curve = Float32Array.from({ length: 1025 }, (_, i) => Math.tanh(((i - 512) / 512) * 1.6) / Math.tanh(1.6));
    master.connect(compressor).connect(softClip).connect(ac.destination);
    sfxBus = makeGain(0);
    sfxBus.connect(master);
    musicBus = makeGain(0);
    musicBus.connect(master);
    noise = ac.createBuffer(1, ac.sampleRate * 2, ac.sampleRate);
    const samples = noise.getChannelData(0);
    for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
    layers = buildLayers();
    loadLoops();
  }
  /** Descarga las grabaciones y arranca los bucles; hasta entonces, el juego va sin motor. */
  async function loadLoops() {
    try {
      const response = await fetch(LOOPS_URL);
      if (!response.ok) throw new Error(`Sonidos: ${response.status}`);
      recording = await ac.decodeAudioData(await response.arrayBuffer());
      const head = recording.getChannelData(0).subarray(0, recording.sampleRate * 0.18);
      lag = head.reduce((best, v, i) => (Math.abs(v) > Math.abs(head[best]) ? i : best), 0) / recording.sampleRate - CLICK;
      const begin = ac.currentTime + 0.05; // todos a la vez: los bucles del motor van al compás
      const play = (name, destination) => {
        const { length, revs } = SAMPLES[name];
        const start = SAMPLES[name].start + lag;
        const source = ac.createBufferSource();
        source.buffer = recording;
        source.loop = true;
        if (revs) source.playbackRate.value = IDLE_REVS / revs;
        [source.loopStart, source.loopEnd] = [start, start + length];
        const volume = makeGain(0);
        source.connect(volume).connect(destination);
        source.start(begin, start);
        return { source, volume };
      };
      motor = makeMotor(play, sfxBus);
      const side = ac.createStereoPanner?.() ?? makeGain(1);
      side.connect(sfxBus);
      rivalMotor = { ...makeMotor(play, side), side };
      // a la goma se le quita el motor del coche con que se grabó
      const tyres = makeFilter('highpass', 620, 0.8);
      tyres.connect(sfxBus);
      squeal = play('squeal', tyres);
      scrub = play('scrub', tyres);
    } catch (error) {
      console.warn(error); // sin grabaciones se juega igual
    }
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
  const saturation = drive => Float32Array.from({ length: 257 }, (_, i) => Math.tanh((i / 128 - 1) * drive) / Math.tanh(drive));

  /** Motor de coche: los bucles grabados, el timbre del escape y su volumen. */
  function makeMotor(play, destination) {
    const mixer = makeGain(1);
    const bass = makeFilter('lowshelf', 130);
    const shaper = ac.createWaveShaper();
    const exhaust = makeFilter('lowpass', 2000, 0.6);
    const volume = makeGain(0);
    const ignition = makeGain(1); // baja de golpe en cada corte de encendido y tras cada petardazo
    // el micrófono del escape hunde los medios, y son lo único que da un altavoz pequeño
    const presence = makeFilter('peaking', 750, 0.6);
    presence.gain.value = 8;
    mixer.connect(bass).connect(shaper).connect(presence).connect(exhaust).connect(volume).connect(ignition).connect(destination);
    // traqueteo: el volumen late una vez por vuelta, como con colectores desiguales
    const beat = makeOscillator('sine');
    const beatDepth = makeGain(0);
    beat.connect(beatDepth).connect(mixer.gain);
    const loops = Object.fromEntries([...new Set([...PULLING, ...COASTING])].map(name => [name, play(name, mixer)]));
    let shown = null; // coche cuya voz lleva puesta

    /** `rpm` y `throttle` de 0 a 1; `doppler` multiplica el tono. */
    function set({ car, rpm, throttle, loudness, doppler = 1, brightness = 1, isShifting = false }) {
      const voice = VOICES[car];
      if (shown !== car) {
        shown = car;
        bass.gain.value = voice.bass;
        shaper.curve = saturation(voice.drive);
        glide(beatDepth.gain, voice.rumble, 0.05);
      }
      const revs = (IDLE_REVS + rpm * REVS_RANGE) * voice.pitch;
      const inertia = isShifting ? 0.06 : 0.025; // al cambiar, las vueltas caen: no saltan
      const levels = {};
      for (const [names, share] of [[PULLING, throttle], [COASTING, 1 - throttle]]) {
        const at = names.map(name => SAMPLES[name].revs);
        const next = at.findIndex(v => v > revs);
        const upper = next < 0 ? names.length - 1 : Math.max(1, next);
        const t = clamp((revs - at[upper - 1]) / (at[upper] - at[upper - 1]), 0, 1);
        for (const [name, part] of [[names[upper - 1], (1 - t) ** 0.8], [names[upper], t ** 0.8]]) {
          levels[name] = (levels[name] ?? 0) + part * share;
        }
      }
      for (const [name, { source, volume: gain }] of Object.entries(loops)) {
        glide(source.playbackRate, clamp((revs * doppler) / SAMPLES[name].revs, 0.05, 8), inertia);
        glide(gain.gain, levels[name] ?? 0, 0.035);
      }
      glide(beat.frequency, revs, 0.025);
      glide(exhaust.frequency, (700 + throttle * 1900 + rpm * 2000) * brightness, 0.05);
      glide(volume.gain, loudness * (0.42 + 0.58 * throttle), 0.04);
    }
    /** Hueco breve en el sonido del motor, a los `delay` segundos. */
    function cut(depth, delay, seconds) {
      const at = ac.currentTime + delay;
      ignition.gain.setTargetAtTime(1 - depth, at, 0.004);
      ignition.gain.setTargetAtTime(1, at + seconds, 0.012);
    }
    return { set, cut };
  }

  function buildLayers() {
    return {
      echo: makeEcho(),
      turbo: makeNoiseLayer('bandpass', 5000, 14, sfxBus), // soplido: sube con la presión
      scrape: makeNoiseLayer('bandpass', 2600, 1.6, sfxBus),
      wind: makeNoiseLayer('lowpass', 500, 0.7, sfxBus),
      nitro: makeNoiseLayer('bandpass', 2400, 0.7, sfxBus),
      rain: makeNoiseLayer('highpass', 5200, 0.4, sfxBus),
    };
  }

  /** Lleva un parámetro a su valor en unos `seconds`, sin saltos. */
  const glide = (param, value, seconds) => param.setTargetAtTime(value, ac.currentTime, seconds);

  /**
   * Llamada en cada fotograma con el estado del coche del jugador; todo va de 0 a 1.
   * `rival`: el más cercano, con su distancia en metros, a qué lado va (-1 a 1) y a cuántos m/s se acerca, o null.
   */
  let pressure = 0; // del turbo
  function update({ active, car, rpm, throttle, isCut, skid, scrape, speed, nitro, rain, isInside, rival }) {
    if (!ac || !sfxOn) return;
    const on = active ? 1 : 0;
    pressure += (throttle * rpm - pressure) * (throttle > 0.5 ? 0.035 : 0.3);
    motor?.set({ car, rpm, throttle: isCut ? 0.6 : throttle, isShifting: isCut, loudness: on * 0.8, brightness: 1 + nitro * 0.4 });
    if (rivalMotor) {
      const near = rival ? 1 / (1 + (rival.distance / 9) ** 2) : 0;
      const doppler = rival ? 343 / (343 - clamp(rival.closing, -60, 60)) : 1;
      rivalMotor.set({ car: rival?.car ?? car, rpm: rival?.rpm ?? 0.2, throttle: rival?.throttle ?? 0, loudness: on * near * 0.75, doppler, brightness: 0.35 + near * 0.6 });
      if (rivalMotor.side.pan) glide(rivalMotor.side.pan, (rival?.side ?? 0) * 0.8, 0.08);
    }
    if (squeal) {
      // un derrape suave chilla; uno fuerte, además, raspa
      glide(squeal.volume.gain, on * skid * 0.5, 0.05);
      glide(squeal.source.playbackRate, 0.86 + speed * 0.2 + skid * 0.08, 0.1);
      glide(scrub.volume.gain, on * skid * skid * 0.7, 0.07);
      glide(scrub.source.playbackRate, 0.9 + speed * 0.25, 0.1);
    }
    glide(layers.turbo.filter.frequency, 2600 + pressure * 5200, 0.06);
    glide(layers.turbo.volume.gain, on * VOICES[car].turbo * pressure * pressure * 0.03, 0.05);
    glide(layers.scrape.volume.gain, on * scrape * (0.1 + speed) * 0.5, 0.03);
    glide(layers.wind.volume.gain, on * speed * speed * 0.015, 0.12);
    glide(layers.wind.filter.frequency, 300 + speed * 900, 0.15);
    glide(layers.nitro.volume.gain, on * nitro * 0.09, 0.06);
    glide(layers.rain.volume.gain, on * (isInside ? 0 : rain) * 0.01, 0.3);
    glide(layers.echo.gain, isInside ? 0.4 : 0, 0.2);
    if (on && VOICES[car].turbo && wasPulling && !throttle && pressure > 0.45) blowOff(pressure * VOICES[car].turbo);
    if (on && wasPulling && !throttle && rpm > 0.5) crackle(rpm);
    wasPulling = throttle > 0.5;
  }
  let wasPulling = false;
  /** Descarga del turbo al soltar: un soplido que tartamudea. */
  function blowOff(strength) {
    for (let i = 0; i < 6; i++) burst(0.05, { type: 'bandpass', f: 3200 - i * 260, vol: 0.13 * strength * 0.8 ** i, q: 1.4, delay: i * 0.042 });
  }
  /** Un petardazo del escape. Nunca suena dos veces igual: cambian la toma, el tono, el brillo y la fuerza. */
  function pop(volume, delay = 0) {
    if (!recording || !sfxOn) return;
    const { start, length } = POPS[Math.floor(Math.random() * POPS.length)];
    const rate = 0.7 + Math.random() * 0.4;
    const source = ac.createBufferSource();
    source.buffer = recording;
    source.playbackRate.value = rate;
    const body = makeFilter('lowshelf', 220); // el pecho del golpe, que el micrófono no recogió
    body.gain.value = 9;
    source
      .connect(body)
      .connect(makeFilter('lowpass', 2200 + Math.min(volume, 2) * 2400 + Math.random() * 1200, 0.5))
      .connect(makeGain(volume))
      .connect(sfxBus);
    source.start(ac.currentTime + delay, start + lag, length);
    if (volume > 0.5) motor.cut(0.5, delay, 0.05); // el estallido tapa al motor
  }
  /** Al soltar gas: una traca corta e irregular que se va apagando. */
  function crackle(rpm) {
    const count = 2 + Math.floor(Math.random() * 5 * rpm);
    let delay = 0.06 + Math.random() * 0.06;
    for (let i = 0; i < count; i++) {
      pop(rpm * (i ? 0.6 + Math.random() * 1.4 : 2.2) * 0.88 ** i, delay);
      delay += 0.045 + Math.random() ** 2 * 0.2;
    }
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
    /** Contra el corte: el encendido va y viene y cada hueco suelta un petardazo. */
    limiter(seconds) {
      if (!motor || !sfxOn) return;
      for (let delay = 0; delay < seconds - 0.03; delay += 0.055) {
        motor.cut(0.5, delay, 0.024);
        pop(0.8 + Math.random() * 0.5, delay + 0.012);
      }
    },
    shift(up) {
      burst(0.06, { f: 190, vol: 0.16 }); // el tirón de la transmisión
      if (!up) return pop(0.5, 0.05);
      pop(1.7, 0.02);
      if (Math.random() < 0.6) pop(0.6 + Math.random() * 0.5, 0.09 + Math.random() * 0.05);
    },
    nitro() {
      burst(0.8, { type: 'bandpass', f: 500, to: 5200, vol: 0.22, q: 0.9 });
      tone(70, 0.5, { type: 'sine', vol: 0.22, to: 38 });
    },
    handbrake() {
      burst(0.12, { type: 'bandpass', f: 1700, vol: 0.09, q: 3 });
    },
    crash(force) {
      burst(0.09, { type: 'highpass', f: 1400, vol: 0.3 * force }); // el golpe seco
      burst(0.4, { f: 1300, to: 130, vol: 0.5 * force });
      tone(82, 0.22, { type: 'sine', vol: 0.34 * force, to: 34 });
      if (force < 0.35) return; // un roce no dobla chapa ni rompe cristales
      // la chapa: parciales que no casan entre sí
      for (const [f, length] of [[412, 0.3], [687, 0.24], [1130, 0.18], [1874, 0.13], [2960, 0.09]]) tone(f * (0.94 + Math.random() * 0.12), length, { type: 'triangle', vol: 0.05 * force });
      for (let i = 0; i < 4; i++) burst(0.04, { type: 'bandpass', f: 2500 + Math.random() * 3000, vol: 0.1 * force, q: 4, delay: 0.08 + Math.random() * 0.3 }); // cristales y trozos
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
    wake() {
      if (ac && !isPaused && (sfxOn || musicOn) && ac.state !== 'running') ac.resume();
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
