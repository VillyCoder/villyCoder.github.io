// Dev Circuit: carreras callejeras de noche con motor propio en WebGL2, sin librerías.
// Aquí se juntan las piezas: bucle, mandos, pantallas y la reacción a lo que pasa en la carrera.
// La carrera está en sim.js (física), ai.js (rivales), rules.js (reglas) y track.js (circuito);
// lo que se ve, en engine.js (motor), city.js y workshop.js (escenarios) y livery.js (pintura de los coches).
import { CFG, RACERS } from './config.js';
import { GARAGE, MAPS } from './tracks.js';
import { buildTrack } from './track.js';
import { createSim } from './sim.js';
import * as rules from './rules.js';
import { TIERS, makeEngine } from './engine.js';
import { makeCamera } from './camera.js';
import { makeEffects } from './effects.js';
import { makeHud } from './hud.js';
import { makeAudio } from './audio.js';
import { bindGarage, mapDrawing } from './garage.js';
import { gameHTML } from './markup.js';
import { bestRun, loadSetup, localTable, pilotName, saveBestRun, saveLocalTime } from './storage.js';
import { MAILBOX, loadRecords, recordsOf, sendRecord, submitUrl } from './records.js';
import { decodeReplay, makeRecorder, playReplay, quantizeSteer } from './replay.js';
import { place, transform } from './mesh.js';
import { PARKING_SPOT } from './workshop.js';
import { clamp, formatTime, lerp, reducedMotion } from './util.js';

const LOADING_SECONDS = 0.9; // lo justo para leer el nombre del circuito
const MIN_QUALITY = 0.4;
const WHEEL_RADIUS = 0.335; // m
const FINISH_SECONDS = 3.6;
const MAX_CATCH_UP = 5; // pasos de simulación por fotograma como mucho

const PINK = '#ff2d78';
const CYAN = '#19e3ff';
const GREEN = '#27f795';
const AMBER = '#ffd23a';
const WHITE = '#f4f7ff';

const KEYS = {
  arrowleft: 'left', a: 'left', arrowright: 'right', d: 'right', arrowdown: 'brake', s: 'brake',
  arrowup: 'gas', w: 'gas', shift: 'nitro', x: 'nitro', ' ': 'handbrake', v: 'lookBack',
};
const TIPS = [
  'El nitro se rellena poco a poco; derrapando, mucho más deprisa.',
  'Pégate a un rival para coger rebufo y sal disparado.',
  'Rozar el muro te deja a un tercio de la velocidad y corta el nitro.',
  'En curva cerrada, frena antes y suelta el freno al girar: frenando, el coche gira menos.',
];
// en el móvil el coche acelera solo
const KEYBOARD_TIPS = ['Pisa el acelerador justo antes del verde para una salida perfecta.', 'Suelta el acelerador un momento y el morro entrará mejor en la curva.'];
const TOUCH_TIPS = ['Pulsa NITRO justo antes del verde para una salida perfecta.'];
const FONTS = 'https://fonts.googleapis.com/css2?family=Barlow+Condensed:ital,wght@0,600;1,700;1,900&display=swap';
const NO_CONTROLS = { left: false, right: false, gas: false, brake: false, handbrake: false, nitro: false, lookBack: false, touchSteer: 0 };

async function loadFonts() {
  const sheet = Object.assign(document.createElement('link'), { rel: 'stylesheet', href: FONTS });
  const isReady = new Promise(done => (sheet.onload = sheet.onerror = done));
  document.head.append(sheet);
  try {
    await isReady;
    await Promise.all(['italic 900 30px "Barlow Condensed"', 'italic 700 30px "Barlow Condensed"', '700 30px "Source Code Pro"'].map(font => document.fonts.load(font)));
  } catch {
    // sin las fuentes se usan las del sistema
  }
}
/** Deja que el navegador pinte antes de un trabajo largo. */
const wait = seconds => new Promise(done => setTimeout(done, seconds * 1000));
const nextPaint = () => new Promise(done => requestAnimationFrame(() => setTimeout(done)));

/**
 * Monta el juego dentro de `root` y muestra la pantalla de título. `onProgress` recibe la descarga, de 0 a 1.
 * `audioContext` se crea en el toque que abre el juego: después, el navegador ya no deja sonar.
 */
export async function createGame(root, onProgress, audioContext) {
  await Promise.all([Promise.race([loadFonts(), wait(2.5)]), loadRecords()]);
  const poster = [...root.childNodes];
  root.innerHTML = gameHTML();
  root.append(...poster); // la portada tapa el menú hasta que responde
  const $ = selector => root.querySelector(selector);
  const canvas = $('[data-scene]');
  const hudCanvas = $('[data-hud]');
  const screens = Object.fromEntries([...root.querySelectorAll('[data-screen]')].map(el => [el.dataset.screen, el]));
  const hint = $('.game__hint');
  const options = new URLSearchParams(location.search);
  const autopilot = options.has('auto'); // ?auto: el jugador conduce solo
  const isTouch = matchMedia('(pointer: coarse)').matches || options.has('movil');
  const tier = isTouch ? TIERS.movil : TIERS.pc;
  const tips = [...TIPS, ...(isTouch ? TOUCH_TIPS : KEYBOARD_TIPS)];

  let engine;
  try {
    engine = await makeEngine(canvas, tier, onProgress);
  } catch (error) {
    root.replaceChildren(...poster);
    throw error;
  }
  for (const node of poster) node.remove();
  const camera = makeCamera();
  const effects = makeEffects({ density: isTouch ? 0.5 : 1 });
  const hud = makeHud(hudCanvas);
  const audio = makeAudio(audioContext);

  /* ---------- Estado ---------- */
  const setup = loadSetup();
  const garage = bindGarage(screens.garage, setup);
  let mode = 'title'; // title · garage · count · race · finish · result
  let track = null;
  let sim = null;
  let ghost = null; // repetición del récord o de tu mejor marca
  let reference = null; // la marca que persigue el fantasma: { label, time }
  let recorder = null;
  let isPerfect = false;
  let clock = 0; // s que corre siempre, también en los menús
  let debt = 0; // tiempo aún sin simular
  let countdown = 0;
  let lastCount = 0;
  let gasPressedAt = Infinity; // cuenta atrás que quedaba al pisar el acelerador (en el móvil, el nitro) antes de salir
  let finishDelay = 0;
  let banner = { text: '', color: WHITE, at: 0, until: 0 };
  let revving = 0.16; // vueltas del motor parado en la salida
  let unsaved = null; // contrarreloj recién acabada, a la espera de un nombre
  let flash = 0; // fundido desde negro al cambiar de escena
  let paused = false;
  let visible = true; // el juego está en pantalla (no se ha hecho scroll fuera)
  const input = { ...NO_CONTROLS };
  const isRacing = () => mode === 'count' || mode === 'race' || mode === 'finish';
  const isTimeTrial = () => setup.mode === 'crono';

  /** Aspecto con el que se pinta cada piloto. */
  const lookOf = r => (r.player ? { ...r, car: setup.car, color: setup.color, vinyl: setup.vinyl, led: setup.led, rim: setup.rim } : r);

  function loadMap(map) {
    if (track?.map === map) return;
    track = buildTrack(map);
    engine.loadTrack(track);
  }
  function reset({ demo = false, map = MAPS[setup.map] } = {}) {
    loadMap(map);
    const playerDef = { car: setup.car };
    // la contrarreloj usa siempre la misma semilla: así una repetición sale idéntica
    sim = createSim(track, isTimeTrial() && !demo
      ? { playerDef, solo: true }
      : { playerDef, level: demo ? 'normal' : setup.level, hasTraffic: setup.traffic === 'si', seed: 1 + Math.floor(Math.random() * 1e6) });
    if (demo || autopilot) sim.player.auto = true;
    ghost = reference = null;
    debt = 0;
    effects.clear();
    camera.reset();
    banner.until = 0;
    flash = 1;
  }
  /** Prepara el fantasma: el récord público si lo hay o, si no, tu mejor marca. */
  function summonGhost() {
    const record = recordsOf(track.map.id)[0];
    const run = record ?? bestRun(track.map.id);
    const inputs = run && decodeReplay(run.replay);
    if (!inputs) return;
    reference = { label: record ? `Récord de ${record.name}` : 'Tu mejor marca', time: run.time };
    ghost = playReplay(track, run, inputs);
    ghost.look = { ...RACERS[0], player: false, id: 'fantasma', car: run.car, led: CYAN, rim: CYAN, vinyl: 'ninguno' };
  }

  /* ---------- De la simulación a lo que se pinta ---------- */
  const REMEMBERED = ['z', 'x', 'y', 'yaw', 'slip', 'steer', 'speed'];
  const remember = r => (r.before = Object.fromEntries(REMEMBERED.map(key => [key, r[key]])));
  /** Vehículo del tráfico entre el paso anterior y el actual. */
  function describeTraffic(v, t) {
    const before = v.before ?? v;
    const z = before.z + track.gap(v.z, before.z) * t;
    const x = lerp(before.x, v.x, t);
    const s = track.sampleAt(z, scratch);
    return { id: v.id, piece: v.piece, length: v.length, position: [s.x + s.rx * x, lerp(before.y, v.y, t), s.z + s.rz * x], heading: s.heading, brake: v.speed < v.cruise - 1 ? 1 : 0 };
  }
  const scratch = {};

  /** Estado del coche entre el paso anterior y el actual (`t` de 0 a 1), con sus puntos útiles en el mundo. */
  function describe(r, look, t, dt, isGhost = false) {
    const before = r.before ?? r;
    const mix = key => lerp(before[key], r[key], t);
    const z = before.z + track.gap(r.z, before.z) * t;
    const [x, y, yaw, slip, steer, speed] = ['x', 'y', 'yaw', 'slip', 'steer', 'speed'].map(mix);
    const s = track.sampleAt(z, scratch);
    const position = [s.x + s.rx * x, y, s.z + s.rz * x];
    const travel = s.heading + yaw;
    const heading = travel + slip;
    // la carrocería cabecea y balancea con muelle, como si tuviera suspensión
    const body = (r.body ??= { pitch: 0, roll: 0, wheel: 0, speed, brake: 0 });
    const push = dt > 0 ? clamp((speed - body.speed) / dt / 60, -0.6, 0.35) : 0;
    const ease = Math.min(1, dt * 7);
    body.speed = speed;
    body.pitch += (push * 0.06 - body.pitch) * ease;
    body.roll += (-steer * 0.035 - slip * 0.05 - body.roll) * ease;
    body.wheel += (speed * dt) / WHEEL_RADIUS;
    body.brake += (Number(Boolean(r.isBraking)) - body.brake) * Math.min(1, dt * 18);
    const rattle = reducedMotion ? 0 : Math.sin(clock * 57 + r.gridIndex * 2) * 0.004 * Math.min(1, speed / 30);
    const matrix = place(position[0], y + rattle, position[2], {
      heading,
      pitch: Math.atan(s.slope) * Math.cos(yaw + slip) + body.pitch,
      roll: Math.atan(s.bank) + body.roll,
    });
    const shape = engine.carData[look.car];
    const at = p => transform(matrix, p);
    const wheels = [[shape.front, -1], [shape.front, 1], [shape.rear, -1], [shape.rear, 1]].map(([along, side]) => {
      const p = at([along, 0, side * shape.track]);
      const lateral = x + (along * Math.sin(yaw + slip) + side * shape.track);
      return { p: [p[0], track.groundAt(z + along, clamp(lateral, -track.wallX, track.wallX)), p[2]], side: [-Math.sin(travel), Math.cos(travel)] };
    });
    return {
      racer: r,
      look,
      matrix,
      position,
      heading,
      wheels,
      velocity: [Math.cos(travel) * speed, 0, Math.sin(travel) * speed],
      exhausts: shape.escapes.map(at),
      headlights: shape.faros.map(at),
      tails: shape.pilotos.map(at),
      lamp: engine.lampAt(position),
      wheelAngle: body.wheel % (Math.PI * 2),
      steer: clamp(steer * 0.38 - slip * 0.75, -0.6, 0.6),
      brake: body.brake,
      flame: r.isBurning ? 1 : 0,
      ghost: isGhost ? 1 : 0,
    };
  }

  /* ---------- Reacción a lo que pasa en la carrera ---------- */
  function announce(text, color = WHITE, seconds = 1.1) {
    banner = { text, color, at: clock, until: clock + seconds };
  }
  function pointAt(r, lift, lateral = 0) {
    const s = track.sampleAt(r.z, scratch);
    const x = r.x + lateral;
    return [s.x + s.rx * x, r.y + lift, s.z + s.rz * x];
  }
  const velocityOf = r => {
    const angle = track.nearest(r.z).heading + r.yaw;
    return [Math.cos(angle) * r.speed * 0.6, 0, Math.sin(angle) * r.speed * 0.6];
  };
  const sparks = (r, side, count) => effects.spawn('spark', pointAt(r, 0.45, side * 0.95), { count, velocity: velocityOf(r) });

  // Cada suceso: qué se ve para cualquiera y, con `mine`, qué nota además el jugador
  const REACTIONS = {
    nitro(r, e, mine) {
      if (!mine) return;
      audio.nitro();
      camera.shake(0.45);
    },
    limiter(r, e, mine) {
      if (!mine) return;
      audio.limiter(CFG.limiterSeconds);
      effects.spawn('flame', pointAt(r, 0.25), { count: 4, color: [6, 2.4, 0.6], velocity: velocityOf(r) });
    },
    shift(r, { up }, mine) {
      if (up) effects.spawn('flame', pointAt(r, 0.25), { count: 3, color: [6, 2.4, 0.6], velocity: velocityOf(r) });
      if (mine) audio.shift(up);
    },
    perfectStart(r, e, mine) {
      if (!mine) return;
      audio.nitro();
      announce('SALIDA PERFECTA', GREEN, 1.3);
    },
    driftStart(r, e, mine) {
      if (mine) audio.handbrake();
    },
    driftEnd(r, { score }, mine) {
      if (!mine) return;
      const [text, color] = score > 260 ? ['¡DERRAPE DE LEYENDA!', PINK] : score > 140 ? ['¡BRUTAL!', AMBER] : ['BUEN DERRAPE', CYAN];
      announce(`${text} +${(score * 10).toLocaleString('es-ES')}`, color, 1.2);
      audio.reward();
    },
    wall(r, { force, side }, mine) {
      sparks(r, side, clamp(Math.round(force * 1.4), 3, 34));
      if (!mine) return;
      audio.crash(clamp(force / 30, 0.08, 1));
      camera.shake(clamp(force / 32, 0.05, 0.9));
    },
    scrape(r, { side }) {
      sparks(r, side, 8);
    },
    land(r, { force }, mine) {
      sparks(r, 0, 6);
      if (!mine) return;
      audio.land();
      camera.shake(clamp(force / 16, 0.2, 0.7));
    },
    draft(r, e, mine) {
      if (!mine) return;
      audio.draft();
      announce('¡REBUFO!', CYAN, 1);
    },
    bump(r, { other, force }) {
      sparks(r, Math.sign(other.x - r.x), clamp(Math.round(force * 0.8), 2, 20));
      if (r !== sim.player && other !== sim.player) return;
      audio.crash(clamp(force / 38, 0.06, 0.9));
      camera.shake(clamp(force / 40, 0.04, 0.7));
    },
    lap(r, { lap }, mine) {
      if (!mine) return;
      const isLast = lap === CFG.laps - 1;
      audio.lap(isLast);
      announce(isLast ? 'ÚLTIMA VUELTA' : `VUELTA ${lap + 1}/${CFG.laps}`, isLast ? PINK : WHITE, 1.6);
    },
    finish() {},
  };
  function react() {
    for (const e of sim.events) REACTIONS[e.type](e.racer, e, e.racer === sim.player && isRacing());
    sim.events.length = 0;
    // la chapa que roza la valla suelta chispas todo el rato
    for (const r of sim.racers) if (r.scrape > 0.8 && r.speed > 8 && Math.random() < 0.6) sparks(r, Math.sign(r.x), 3);
  }

  /* ---------- Paso de simulación según la pantalla ---------- */
  function readInput() {
    const steer = quantizeSteer(Number(input.right) - Number(input.left) + input.touchSteer);
    const { gas, brake, handbrake, nitro } = input;
    return { steer, gas: gas || isTouch, brake, handbrake, nitro };
  }

  function stepCountdown(dt) {
    countdown -= dt;
    const count = Math.max(0, Math.ceil(countdown));
    if (count !== lastCount) {
      lastCount = count;
      audio.count(count);
    }
    if (countdown > 0) return;
    mode = 'race';
    announce('¡YA!', GREEN, 0.8);
    isPerfect = gasPressedAt < CFG.startWindow;
    for (const r of sim.racers) if (r.player ? isPerfect : Math.random() < 0.4) sim.perfectStart(r);
  }

  function finishRace() {
    const { player } = sim;
    mode = 'finish';
    finishDelay = FINISH_SECONDS;
    releaseControls();
    const isWinner = player.finished && sim.standings()[0] === player;
    audio.finish(isWinner);
    announce(isTimeTrial() ? formatTime(player.finishTime ?? sim.time) : isWinner ? '¡PRIMERO!' : 'META', isWinner ? AMBER : WHITE, 2.4);
    if (isWinner) effects.spawn('confetti', pointAt(player, 3), { count: 120 });
  }

  function stepRace() {
    for (const r of [...sim.racers, ...sim.traffic]) remember(r);
    const controls = mode === 'race' ? readInput() : undefined;
    if (mode === 'race' && !autopilot) recorder.add(controls);
    sim.step(controls);
    react();
    if (ghost && mode === 'race' && !ghost.isOver) {
      remember(ghost.sim.player);
      ghost.next();
    }
    if (mode === 'race' && rules.isRaceOver(sim.player, sim.time, CFG)) finishRace();
  }

  /* ---------- Bucle ---------- */
  const revsOf = r => clamp(rules.rpm(r.gear, r.speed / (CFG.maxSpeed * r.stats.speed), CFG), 0, 1.05);
  /** El rival que más se oye: a cuántos metros va, a qué lado y si se acerca. */
  let heard = null; // sigue sonando el mismo hasta que otro está claramente más cerca
  function nearestRival() {
    const { player, racers } = sim;
    let nearest = null;
    for (const r of racers) {
      if (r === player) continue;
      const along = track.gap(r.z, player.z);
      const distance = Math.hypot(along, r.x - player.x);
      if (distance * (r.id === heard ? 0.6 : 1) < (nearest ? nearest.distance * (nearest.id === heard ? 0.6 : 1) : 60)) nearest = { id: r.id, car: r.car, distance, side: clamp((r.x - player.x) / 5, -1, 1), rpm: revsOf(r), throttle: r.throttle, closing: (player.speed - r.speed) * Math.sign(along) };
    }
    heard = nearest?.id ?? null;
    return nearest;
  }
  function updateAudio() {
    const { player } = sim;
    const isCounting = mode === 'count';
    // en la salida, el motor responde al acelerador en punto muerto
    const isRevving = input.gas || (isTouch && input.nitro);
    revving = isCounting ? revving + ((isRevving ? 0.72 + 0.08 * Math.sin(clock * 21) : 0.16) - revving) * 0.14 : 0.16;
    const isTurningHard = !player.drifting && Math.abs(player.steer) > 0.8 && player.speed > 24;
    audio.update({
      active: isRacing(),
      car: player.car,
      rpm: isCounting ? revving : revsOf(player),
      throttle: isCounting ? Number(isRevving) : player.throttle,
      isCut: sim.time < player.shiftCutUntil,
      skid: player.air > 0 ? 0 : Math.max(clamp((Math.abs(player.slip) - 0.1) * 2, 0, 1), player.isBraking && player.speed > 20 ? 0.45 : 0, isTurningHard ? 0.3 : 0),
      scrape: player.scrape,
      speed: player.speed / CFG.maxSpeed,
      nitro: player.isBurning ? 1 : 0,
      rain: track.map.rain,
      isInside: track.zoneAt(player.z) === 'tunnel',
      rival: isRacing() ? nearestRival() : null,
    });
  }

  /** Baja la resolución si la tarjeta gráfica no llega. */
  let quality = 1;
  let slowFrames = 0;
  let sinceChange = { frames: 0, seconds: 0 }; // desde el último cambio de resolución
  let firstAverage = 0; // s por fotograma antes de bajar nada
  let isCapped = false; // la pantalla va a menos de 60 Hz: bajar la resolución no ayuda
  function adaptQuality(frameSeconds) {
    if (isCapped || frameSeconds > 0.2) return; // un parón suelto (cambio de pestaña) no cuenta
    sinceChange.frames++;
    sinceChange.seconds += frameSeconds;
    slowFrames = Math.max(0, slowFrames + (frameSeconds > 0.0215 ? 1 : -0.35));
    if (slowFrames < 18 || quality <= MIN_QUALITY) return;
    const average = sinceChange.seconds / sinceChange.frames;
    firstAverage ||= average;
    isCapped = quality < 0.6 && average > firstAverage * 0.9;
    quality = isCapped ? 1 : Math.max(MIN_QUALITY, quality * 0.82);
    sinceChange = { frames: 0, seconds: 0 };
    slowFrames = 0;
    resize();
  }

  let lastFrame = performance.now();
  function frame(now) {
    requestAnimationFrame(frame);
    const elapsed = (now - lastFrame) / 1000;
    lastFrame = now;
    if (paused || !visible || !canvas.width || !sim) return;
    adaptQuality(elapsed);
    const dt = Math.min(0.08, elapsed);
    clock += dt;
    flash = Math.max(0, flash - dt * 2.2);
    if (mode === 'count') stepCountdown(dt);
    else if (mode !== 'garage') {
      debt = Math.min(debt + dt, CFG.step * MAX_CATCH_UP);
      for (; debt >= CFG.step; debt -= CFG.step) stepRace();
      if (mode === 'finish' && (finishDelay -= dt) <= 0) showResult();
    }
    draw(dt);
  }

  function draw(dt) {
    const t = mode === 'count' || mode === 'garage' ? 1 : debt / CFG.step;
    const { player } = sim;
    const isMenu = mode === 'title';
    const focus = player;
    const shown = mode === 'garage' ? [player] : sim.racers;
    const cars = shown.map(r => describe(r, lookOf(r), t, dt));
    const target = cars.find(c => c.racer === focus);
    const cameraMode = isMenu ? 'menu' : mode === 'result' ? 'finish' : mode;
    // la cámara sigue la posición intermedia, no la del último paso
    const before = focus.before ?? focus;
    const smooth = { ...focus, z: before.z + track.gap(focus.z, before.z) * t };
    for (const key of ['x', 'y', 'yaw', 'slip']) smooth[key] = lerp(before[key], focus[key], t);
    const view = camera.step({ sim, focus: smooth, mode: cameraMode, countdown, aspect: canvas.width / canvas.height, lookBack: input.lookBack, section: garage.section, dt });
    if (ghost && !ghost.isOver && (mode === 'race' || mode === 'count')) cars.push(describe(ghost.sim.player, ghost.look, t, dt, true));
    // ni el propio coche desde el parachoques ni el rival que se mete dentro de la cámara
    const isInTheWay = c => (c === target ? view.isHidden : Math.hypot(...c.position.map((v, i) => v - view.eye[i])) < 3.3);
    const traffic = isRacing() || mode === 'title' || mode === 'result' ? sim.traffic.map(v => describeTraffic(v, t)) : [];
    effects.step({ cars, traffic, map: track.map, eye: view.eye, velocity: target.velocity, time: clock, dt });
    const isBurning = focus.isBurning && !reducedMotion;
    engine.render({
      view,
      cars: cars.filter(c => !isInTheWay(c)),
      traffic,
      sprites: effects.sprites,
      marks: effects.marks,
      time: clock,
      lens: { blur: reducedMotion ? 0 : isBurning ? 0.9 : 0.55, aberration: isBurning ? 0.05 : 0, nitro: isBurning ? 1 : 0 },
      tint: [1, 1, 1].map(v => v * (1 - flash)),
      mirrorAt: [target.position[0], target.position[1] + 0.95, target.position[2]],
    });
    if (isRacing()) {
      const project = r => engine.project(pointAt(r, 1.55));
      hud.draw({ sim, ghost: ghost?.sim.player, reference, mode, countdown, banner, now: clock, touch: isTouch, project });
      if (isTouch && sim.time > 4) hint.hidden = true;
    }
    updateAudio();
  }

  /* ---------- Pantallas ---------- */
  /** Muestra una pantalla por su nombre; con null, la carrera sin nada encima. */
  function show(name) {
    const racing = name === null;
    for (const [key, el] of Object.entries(screens)) el.hidden = key !== name;
    $('.game__pad').hidden = !racing || !isTouch;
    $('.game__bar').hidden = !racing;
    root.classList.toggle('is-racing', racing);
    if (!racing) hud.clear();
    hint.hidden = !(racing && isTouch && sim.time < 4);
    const focusTarget = racing ? canvas : screens[name].querySelector('[data-focus]');
    focusTarget.focus({ preventScroll: true });
  }
  /** Construir una ciudad tarda un rato: mientras, se enseña el circuito. */
  async function withLoading(map, work) {
    const loading = $('[data-loading]');
    if (track?.map !== map && map !== GARAGE) {
      $('[data-load-map]').innerHTML = mapDrawing(map.id);
      $('[data-load-kanji]').textContent = map.kanji;
      $('[data-load-name]').textContent = map.name;
      $('[data-load-place]').textContent = map.place;
      $('[data-load-tip]').textContent = tips[Math.floor(Math.random() * tips.length)];
      loading.hidden = false;
      await nextPaint();
      await wait(LOADING_SECONDS);
    }
    work();
    loading.hidden = true;
  }
  function showTitle() {
    withLoading(MAPS[setup.map], () => {
      reset({ demo: true });
      mode = 'title';
      show('title');
    });
  }
  function showGarage() {
    paused = false;
    audio.pause(document.hidden);
    reset({ map: GARAGE });
    Object.assign(sim.player, { z: PARKING_SPOT, x: 0, y: 0 });
    mode = 'garage';
    garage.paint();
    show('garage');
  }
  function startRace() {
    paused = true; // nada se mueve hasta que el circuito esté montado
    withLoading(MAPS[setup.map], () => {
      reset();
      if (isTimeTrial()) summonGhost();
      recorder = makeRecorder();
      mode = 'count';
      countdown = CFG.countdown;
      lastCount = 0;
      gasPressedAt = Infinity;
      paused = false;
      releaseControls();
      audio.pause(document.hidden);
      show(null);
    });
  }
  function setPaused(value) {
    if (!isRacing() || paused === value) return;
    paused = value;
    if (paused) releaseControls();
    audio.pause(paused);
    show(paused ? 'pause' : null);
  }

  /** Nombre propio o de GitHub, siempre como texto: nunca se interpreta como HTML. */
  function resultRow({ name, color, time, isYou }, i) {
    const row = document.createElement('li');
    row.classList.toggle('is-you', isYou);
    const swatch = document.createElement('span');
    swatch.className = 'game__swatch';
    swatch.style.background = color;
    const [who, when] = [`${i + 1}. ${name}`, time].map(value => Object.assign(document.createElement('span'), { textContent: value }));
    row.append(swatch, who, when);
    return row;
  }
  function showResult() {
    const { player } = sim;
    const { map } = track;
    mode = 'result';
    $('[data-result-map]').textContent = `${map.name} · ${map.kanji}`;
    $('[data-save]').hidden = true;
    if (isTimeTrial()) showTimeTrialResult(player, map);
    else {
      const order = rules.closeRace(sim.racers, sim.time, track.length, CFG.laps, CFG);
      const position = order.indexOf(player) + 1;
      $('[data-result-title]').textContent = position === 1 ? 'Has ganado a las IA' : `${position}.º · gana ${order[0].name}`;
      $('[data-table]').replaceChildren(...order.map((r, i) => {
        const time = r.finishTime == null ? 'sin llegar' : (r.estimated ? '~' : '') + formatTime(r.finishTime);
        return resultRow({ name: r.name, color: lookOf(r).led, time, isYou: r === player }, i);
      }));
      $('[data-best-line]').textContent = '';
    }
    show('result');
  }
  function showTimeTrialResult(player, map) {
    const previous = bestRun(map.id);
    const title = $('[data-result-title]');
    const isValid = player.finished && !autopilot;
    title.textContent = player.finished ? formatTime(player.finishTime) : 'Fuera de tiempo';
    showRanking(map.id, player.finished ? { name: 'Tú, ahora', time: player.finishTime } : null);
    const line = $('[data-best-line]');
    line.textContent = previous ? `Tu mejor marca: ${formatTime(previous.time)}` : '';
    if (!isValid) return;
    if (!previous) line.textContent = 'Tu primera marca aquí';
    const run = { time: Number(player.finishTime.toFixed(3)), car: setup.car, isPerfect, replay: recorder.encode() };
    if (previous && run.time < previous.time) line.textContent = `¡Mejoras tu marca en ${(previous.time - run.time).toFixed(2)} s!`;
    saveBestRun(map.id, run);
    unsaved = run;
    $('[data-save]').hidden = false;
    $('#pilot').value = pilotName();
    $('[data-save-button]').disabled = false;
    $('[data-save-note]').textContent = MAILBOX ? 'El nombre lo verá todo el mundo. Antes de apuntarla, se repite tu carrera para comprobar el tiempo.' : 'Se guarda en este navegador.';
    const url = MAILBOX ? null : submitUrl(map.id, run);
    $('[data-save-link]').hidden = !url;
    if (url) $('[data-save-link]').href = url;
  }
  /** Los cinco mejores, juntando la tabla pública y la de este navegador, más la carrera de ahora (`mine`). */
  function showRanking(mapId, mine) {
    const all = [...recordsOf(mapId), ...localTable(mapId)].filter(r => r.name !== mine?.name).sort((a, b) => a.time - b.time);
    const rows = all.filter((r, i) => all.findIndex(o => o.name === r.name) === i).slice(0, 5);
    if (mine) rows.push(mine);
    rows.sort((a, b) => a.time - b.time);
    $('[data-table]').replaceChildren(...rows.map((r, i) => resultRow({ name: r.name, color: r === mine ? PINK : CYAN, time: formatTime(r.time), isYou: r === mine }, i)));
  }
  async function saveRecord(e) {
    e.preventDefault();
    const name = $('#pilot').value.trim();
    const [run, mapId, note, button] = [unsaved, track.map.id, $('[data-save-note]'), $('[data-save-button]')];
    saveLocalTime(mapId, name, run.time);
    const times = localTable(mapId).filter(r => r.name === name).map(r => r.time);
    showRanking(mapId, { name, time: Math.min(run.time, ...times) }); // si ya tenía una mejor, es la que cuenta
    button.disabled = true;
    note.textContent = 'Guardada en este navegador.';
    if (!MAILBOX) return;
    note.textContent = 'Enviando…';
    try {
      await sendRecord(mapId, run, name);
      note.textContent = 'Enviada. Saldrá en el ranking de todos en un par de minutos.';
    } catch (error) {
      console.warn(error);
      note.textContent = 'Guardada aquí, pero no ha llegado al ranking de todos. Prueba otra vez.';
      button.disabled = false;
    }
  }

  function updateSoundButtons() {
    for (const [action, label, on, off, isOn] of [['sound', 'Sonido', 'activado', 'apagado', audio.sfx], ['music', 'Música', 'activada', 'apagada', audio.music]]) {
      for (const button of root.querySelectorAll(`[data-act=${action}]`)) {
        button.setAttribute('aria-pressed', isOn);
        button.textContent = `${label}: ${isOn ? on : off}`;
      }
    }
  }
  /** Pantalla completa de verdad donde se puede; en iPhone, ocupando toda la ventana. */
  function toggleFullscreen() {
    const isFull = root.classList.toggle('is-full');
    if (isFull) root.requestFullscreen?.().catch(() => {});
    else if (document.fullscreenElement) document.exitFullscreen();
    for (const button of root.querySelectorAll('[data-act=full]')) button.firstElementChild.textContent = isFull ? 'Salir de pantalla completa' : 'Pantalla completa';
  }
  document.addEventListener('fullscreenchange', () => {
    if (!document.fullscreenElement && root.classList.contains('is-full')) toggleFullscreen();
  });

  /* ---------- Controles ---------- */
  const ACTIONS = {
    title: showTitle,
    garage: showGarage,
    race() {
      // en el móvil, los botones no caben con el menú de la página encima
      if (isTouch && !root.classList.contains('is-full')) toggleFullscreen();
      startRace();
    },
    pause: () => setPaused(true),
    resume: () => setPaused(false),
    view: () => camera.next(),
    full: toggleFullscreen,
    sound() {
      audio.toggleSfx();
      updateSoundButtons();
    },
    music() {
      audio.toggleMusic();
      updateSoundButtons();
    },
  };

  const acceptsInput = () => (mode === 'race' || mode === 'count') && !paused && visible;
  function releaseControls() {
    held.clear();
    touches.clear();
    Object.assign(input, NO_CONTROLS);
  }
  function press(control) {
    const isStarter = control === 'gas' || (isTouch && control === 'nitro');
    if (isStarter && mode === 'count' && !input[control]) gasPressedAt = countdown;
    input[control] = true;
  }

  const held = new Set(); // teclas de conducir pulsadas en carrera y aún sin soltar
  function onKeyDown(e) {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const key = e.key.toLowerCase();
    if (paused && visible && !e.repeat && (key === 'p' || key === 'escape')) {
      e.preventDefault();
      setPaused(false);
      return;
    }
    if (KEYS[key] && (acceptsInput() || mode === 'finish')) held.add(key);
    // quien cruza la meta acelerando sigue con la tecla pulsada: que no mueva la página ni pulse «Otra vez»
    if ((mode === 'finish' || mode === 'result') && held.has(key)) e.preventDefault();
    if (!acceptsInput()) return;
    // con el foco en un botón, Espacio lo pulsa: no debe derrapar a la vez
    if (key === ' ' && e.target.closest?.('button')) return;
    if (KEYS[key]) press(KEYS[key]);
    else if (key === 'p' || key === 'escape') setPaused(true);
    else if (key === 'c') ACTIONS.view();
    else if (key === 'f') toggleFullscreen();
    else return;
    e.preventDefault(); // que las teclas del juego no muevan la página
  }
  // sin comprobar acceptsInput: si se suelta en pausa, la tecla no debe quedarse pulsada
  function onKeyUp(e) {
    const key = e.key?.toLowerCase();
    held.delete(key);
    const control = KEYS[key];
    if (control) input[control] = false;
  }

  // En pantalla táctil se gira tocando el lado izquierdo o el derecho: manda el último dedo que llega
  const touches = new Map(); // dedo → { side: hacia dónde gira (-1, 0 o 1), control: botón que pulsa }
  const steerByTouch = () => (input.touchSteer = [...touches.values()].findLast(touch => touch.side)?.side ?? 0);
  function onTouch(e) {
    if (e.type === 'pointerdown') {
      if (!acceptsInput()) return;
      canvas.setPointerCapture(e.pointerId);
      hint.hidden = true;
    } else if (!touches.has(e.pointerId)) return;
    const { left, width } = canvas.getBoundingClientRect();
    touches.set(e.pointerId, { side: e.clientX < left + width / 2 ? -1 : 1 });
    steerByTouch();
  }
  function onTouchEnd(e) {
    const control = touches.get(e.pointerId)?.control;
    touches.delete(e.pointerId);
    steerByTouch();
    if (control) input[control] = [...touches.values()].some(touch => touch.control === control); // hay dos botones de derrape
  }

  for (const button of root.querySelectorAll('[data-hold]')) {
    const control = button.dataset.hold;
    button.addEventListener('pointerdown', e => {
      e.preventDefault();
      button.setPointerCapture(e.pointerId);
      touches.set(e.pointerId, { side: Number(button.dataset.side ?? 0), control });
      steerByTouch();
      press(control);
    });
    for (const type of ['pointerup', 'pointercancel']) button.addEventListener(type, onTouchEnd);
  }
  $('[data-save]').addEventListener('submit', saveRecord);
  root.addEventListener('click', e => {
    const button = e.target.closest('[data-act]');
    if (!button) return;
    ACTIONS[button.dataset.act]();
    if (isRacing() && !paused) canvas.focus({ preventScroll: true }); // que Espacio vuelva a derrapar
  });
  // si el navegador no ha dejado sonar al abrir, o iOS ha cortado el audio, vuelve con el siguiente toque
  for (const type of ['click', 'touchend', 'keydown']) root.addEventListener(type, audio.wake);
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  window.addEventListener('blur', releaseControls);
  for (const type of ['pointerdown', 'pointermove']) canvas.addEventListener(type, onTouch);
  for (const type of ['pointerup', 'pointercancel']) canvas.addEventListener(type, onTouchEnd);
  canvas.addEventListener('touchmove', e => acceptsInput() && e.preventDefault(), { passive: false });
  // en carrera, que iOS no tome un toque largo o repetido por una selección de texto y saque «Copiar»
  root.addEventListener('touchstart', e => {
    if (root.classList.contains('is-racing') && !e.target.closest('[data-act]')) e.preventDefault();
  }, { passive: false });
  // si el sistema recupera la memoria de la gráfica, lo más seguro es volver a la portada del juego
  let isContextLost = false;
  const reloadIfLost = () => isContextLost && visible && !document.hidden && location.reload(); // solo si se está mirando el juego
  canvas.addEventListener('webglcontextlost', () => {
    isContextLost = true;
    reloadIfLost();
  });

  /* ---------- Pausa automática y tamaño ---------- */
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      setPaused(true);
      audio.pause(true);
    } else if (!paused && visible) audio.pause(false);
    reloadIfLost();
  });
  new IntersectionObserver(
    ([entry]) => {
      visible = entry.isIntersecting;
      lastFrame = performance.now();
      if (visible) {
        reloadIfLost();
        if (!paused) audio.pause(false);
        return;
      }
      releaseControls();
      if (mode === 'race' || mode === 'count') setPaused(true);
      else audio.pause(true);
    },
    { threshold: 0.15 },
  ).observe(root);

  function resize() {
    const { width, height } = root.getBoundingClientRect();
    const pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
    const fit = Math.sqrt(tier.maxPixels / Math.max(width * height * pixelRatio * pixelRatio, 1));
    const scale = pixelRatio * Math.min(1, fit) * quality;
    canvas.width = Math.round(width * scale);
    canvas.height = Math.round(height * scale);
    hudCanvas.width = Math.round(width * pixelRatio);
    hudCanvas.height = Math.round(height * pixelRatio);
  }
  new ResizeObserver(resize).observe(root);

  /** Estado en texto, para las pruebas automáticas. */
  window.render_game_to_text = () => {
    const { player } = sim;
    return JSON.stringify({ mode, paused, map: track.map.id, lap: player.lap, z: Math.round(player.z), speed: Math.round(player.speed * CFG.kmh), nitro: Number(player.nitro.toFixed(2)), time: Number(sim.time.toFixed(2)) });
  };

  /* ---------- Arranque ---------- */
  ACTIONS.sound();
  resize();
  reset({ demo: true });
  show('title');
  requestAnimationFrame(frame);
}
