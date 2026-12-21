// Dev Circuit: karts de papel en pseudo-3D (carretera proyectada por segmentos).
// Aquí viven el estado, la simulación, los controles y las pantallas. Lo demás:
// rules.js (reglas puras), road.js (pista), renderer.js y hud.js (dibujo), effects.js, audio.js.
import { CFG, RACERS, CARS } from './config.js';
import { MAPS } from './tracks.js';
import * as rules from './rules.js';
import { buildRoad } from './road.js';
import { makeSprites, makeKart, PAPER } from './sprites.js';
import { makeRenderer } from './renderer.js';
import { makeHud, ITEM_NAMES } from './hud.js';
import { makeParticles, makeWeather } from './effects.js';
import { makeAudio } from './audio.js';
import { bindGarage } from './garage.js';
import { gameHTML } from './markup.js';
import { loadSetup, bestTime, saveBestTime } from './storage.js';
import { clamp, lerp, formatTime, reducedMotion } from './util.js';

const START_GRID = ['chatgpt', 'claude', 'gemini', 'deepseek', 'villy', 'grok']; // de delante a atrás
const MAX_ROCKETS = 8;
const MAX_BUGS = 10;
const MAX_STEP = 1 / 30; // s: los fotogramas largos se simulan en varios pasos
const MAX_CANVAS_WIDTH = 1280;
const DEMO_SPEED = 0.55; // velocidad de la escena de fondo en los menús (fracción de la máxima)

const PINK = '#ee1f66';
const YELLOW = '#ffd27a';
const DRAFT_BLUE = '#9fd8ff';
const FLASH = { hit: '238,31,102', boost: '255,210,122', finish: '255,255,255' };

const KEYS = {
  arrowleft: 'left',
  a: 'left',
  arrowright: 'right',
  d: 'right',
  arrowdown: 'brake',
  s: 'brake',
};

async function loadFonts() {
  try {
    await Promise.all(['700 30px', '400 15px'].map(size => document.fonts.load(`${size} "Source Code Pro"`)));
  } catch {
    // sin la fuente se usa la monoespaciada del sistema
  }
}

/** Monta el juego dentro de `root` y muestra la pantalla de título. */
export async function createGame(root) {
  await loadFonts();
  root.innerHTML = gameHTML();
  const $ = selector => root.querySelector(selector);
  const canvas = $('canvas');
  const screens = Object.fromEntries([...root.querySelectorAll('[data-screen]')].map(el => [el.dataset.screen, el]));
  const itemButton = $('[data-act=item]');
  const turboButton = $('[data-act=turbo]');
  const hint = $('.game__hint');

  /* ---------- Estado ---------- */
  // Lo comparten la simulación (este archivo) y el dibujo (renderer, hud y effects, que solo lo leen).
  const g = {
    setup: loadSetup(),
    mode: 'title', // title · garage · count · race · finish · result
    time: 0,
    countdown: 0,
    // tamaño del canvas en píxeles
    width: 0,
    height: 0,
    drawDistance: CFG.drawDistance,
    // mapa
    map: null,
    segments: [],
    trackLength: 1,
    sprites: null,
    // participantes y objetos en pista
    racers: [],
    player: null,
    karts: {},
    rockets: [],
    bugs: [],
    // cámara y efectos
    skyOffset: 0,
    cityOffset: 0,
    hillOffset: 0,
    shake: 0,
    kick: 0,
    flash: 0,
    flashColor: FLASH.hit,
    banner: { text: '', color: PAPER, at: 0, until: 0 },

    get racing() {
      return this.mode !== 'title' && this.mode !== 'garage';
    },
    segmentAt(z) {
      const wrapped = ((z % this.trackLength) + this.trackLength) % this.trackLength;
      return this.segments[Math.floor(wrapped / CFG.segmentLength) % this.segments.length];
    },
  };
  let paused = false;
  let visible = true; // el juego está en pantalla (no se ha hecho scroll fuera)
  let finishDelay = 0;
  let lastCount = 0;
  const input = { left: false, right: false, brake: false, touchSteer: 0, touchId: null, touchStartX: 0 };

  const audio = makeAudio();
  const ctx = canvas.getContext('2d');
  const particles = makeParticles(ctx, g);
  const weather = makeWeather(ctx, g);
  const hud = makeHud(canvas, g);
  const render = makeRenderer(canvas, g, { particles, weather, hud });

  /* ---------- Mapa, coches y parrilla ---------- */
  const kartCache = new Map();
  function kartImages(def) {
    const key = [def.car, def.color, def.detail, def.helmet, def.name].join('|');
    if (!kartCache.has(key)) kartCache.set(key, makeKart(def));
    return kartCache.get(key);
  }
  const playerDef = (car = g.setup.car) => ({
    ...RACERS.find(r => r.player),
    car,
    color: g.setup.color,
    detail: g.setup.detail,
  });

  function loadMap(id) {
    if (g.map && g.map.id === id) return;
    g.map = MAPS[id];
    g.segments = buildRoad(g.map);
    g.trackLength = g.segments.length * CFG.segmentLength;
    g.sprites = makeSprites(g.map.deco);
  }

  /** Coloca un piloto en la parrilla, por detrás de la línea de salida (por eso lap = -1). */
  function placeOnGrid(r) {
    const place = START_GRID.indexOf(r.id);
    const row = Math.floor(place / 2);
    const isRight = place % 2 === 1;
    r.lap = -1;
    r.z = g.trackLength - CFG.segmentLength * (4 + row * 4 + (isRight ? 1.5 : 0));
    r.x = isRight ? 0.45 : -0.45;
    r.lane = r.x;
    // reparto fijo de habilidad entre las IA, sin que dependa del orden de salida
    r.skill = lerp(CFG.aiSkillMin, CFG.aiSkillMax, (place * 0.37) % 1);
  }

  function reset() {
    g.racers = RACERS.map((base, i) => {
      const def = base.player ? playerDef() : base;
      g.karts[def.id] = kartImages(def);
      const racer = {
        ...rules.makeRacer(def, i, CFG),
        carStats: CARS.find(c => c.id === def.car),
        steer: 0,
        skid: 0,
        itemAt: 0,
        hitAt: -Infinity,
        shiftCutUntil: 0,
        draftTarget: null,
      };
      placeOnGrid(racer);
      return racer;
    });
    g.player = g.racers.find(r => r.player);
    g.rockets = Array.from({ length: MAX_ROCKETS }, () => ({ active: false }));
    g.bugs = Array.from({ length: MAX_BUGS }, () => ({ active: false }));
    for (const s of g.segments) if (s.boxes) for (const box of s.boxes) box.back = 0;
    particles.clear();
    g.time = 0;
    g.banner.until = 0;
    g.kick = 0;
  }

  /* ---------- Avisos y efectos del jugador ---------- */
  function announce(text, color = PAPER, seconds = 1.2) {
    g.banner = { text, color, at: g.time, until: g.time + seconds };
  }
  function shakeCamera(shake, kick = 0) {
    if (reducedMotion) return;
    g.shake = Math.max(g.shake, shake);
    g.kick = Math.max(g.kick, kick);
  }
  function flash(seconds, color) {
    g.flash = seconds;
    g.flashColor = color;
  }
  const randomSide = () => (Math.random() < 0.5 ? -1 : 1);
  /** Lanza partículas en el centro (el kart del jugador); `y` es la fracción de la altura. */
  const spawnAtPlayer = (kind, y, count, options) => particles.spawn(kind, g.width / 2, g.height * y, count, options);

  /** Distancia con signo de b a a por el camino corto del circuito. */
  function trackGap(a, b) {
    const d = (a - b) % g.trackLength;
    if (d > g.trackLength / 2) return d - g.trackLength;
    if (d < -g.trackLength / 2) return d + g.trackLength;
    return d;
  }
  const progress = r => rules.progress(r, g.trackLength);

  /* ---------- Acciones ---------- */
  function hit(r) {
    if (!rules.applyHit(r, g.time, CFG)) return;
    r.hitAt = g.time;
    if (r !== g.player) return;
    shakeCamera(0.4);
    flash(0.3, FLASH.hit);
    spawnAtPlayer('spark', 0.84, 26);
    spawnAtPlayer('smoke', 0.85, 6, { spread: g.width * 0.1 });
    audio.hit();
    announce('¡AY!', PINK, 0.8);
  }

  function launchRocket(r) {
    const rocket = g.rockets.find(k => !k.active);
    if (!rocket) return;
    Object.assign(rocket, {
      active: true,
      progress: progress(r) + 300,
      x: r.x,
      target: rules.racerAhead(g.racers, r, g.trackLength),
      born: g.time,
    });
  }
  function dropBug(r) {
    const bug = g.bugs.find(b => !b.active);
    if (!bug) return;
    const z = (((r.z - 350) % g.trackLength) + g.trackLength) % g.trackLength;
    Object.assign(bug, { active: true, z, x: r.x, owner: r, born: g.time });
  }
  function useItem(r) {
    if (!r.item || r.finished) return;
    if (r.item === 'rocket') launchRocket(r);
    else dropBug(r);
    if (r === g.player) audio[r.item]();
    r.item = null;
  }

  function useTurbo(r) {
    if (r.turbo < 1 || r.finished || g.time < r.spinUntil) return;
    r.turbo = 0;
    r.boostUntil = g.time + CFG.turboSeconds;
    if (r !== g.player) return;
    audio.turbo();
    shakeCamera(0.15, 1);
    flash(0.18, FLASH.boost);
    spawnAtPlayer('ring', 0.86, 1);
    announce('TURBO', YELLOW, 0.8);
  }

  /** Cambia de marcha al jugador: +1 sube, -1 baja. */
  function shift(direction) {
    const { player } = g;
    const gear = rules.shiftGear(player.gear, direction, CFG);
    if (gear === player.gear) return;
    player.gear = gear;
    audio.shift(direction > 0);
    if (direction < 0) return;
    player.shiftCutUntil = g.time + CFG.shiftCut;
    shakeCamera(0.06, 0.7);
    if (Math.random() < 0.6) {
      audio.backfire();
      const exhaustX = g.width / 2 + randomSide() * g.width * CFG.kartDrawWidth * 0.14;
      particles.spawn('flame', exhaustX, g.height * 0.93, 5);
    }
  }

  /* ---------- Simulación de un kart ---------- */

  /** Las IA van algo más lentas en curva y se ajustan para no perder de vista al jugador. */
  function aiSpeedFactor(r, segment) {
    let factor = 1;
    if (!g.player.finished) {
      const gap = progress(r) - progress(g.player);
      if (gap > CFG.rubberGap) factor = CFG.rubberAhead;
      else if (gap < -CFG.rubberGap) factor = CFG.rubberBehind;
    }
    return factor * (1 - Math.min(0.12, Math.abs(segment.curve) * 0.015));
  }

  /** Caja de cambios del jugador (las IA no la simulan). Devuelve el empuje y el tope de velocidad. */
  function updateGearbox(topSpeed, isBoosting) {
    const { player } = g;
    const speedFraction = player.speed / topSpeed;
    let limit = Infinity;
    if (g.setup.gearbox === 'auto') {
      const gear = rules.autoGear(player.gear, speedFraction, CFG);
      if (gear !== player.gear) shift(gear - player.gear);
    } else if (player.gear < CFG.gearTop.length && speedFraction >= rules.gearLimit(player.gear, CFG)) {
      limit = topSpeed * rules.gearLimit(player.gear, CFG);
    }
    let thrust = rules.gearThrust(player.gear, Math.min(speedFraction, 1), CFG);
    if (isBoosting) thrust = Math.max(thrust, 1.2);
    if (g.time < player.shiftCutUntil) thrust = 0;
    return { thrust, limit };
  }

  function updateSpeed(r, segment, hazard, dt) {
    const isBoosting = g.time < r.boostUntil;
    const topSpeed = CFG.maxSpeed * (r.player ? r.carStats.speed : r.skill);
    let maxSpeed = topSpeed * (isBoosting ? CFG.boostFactor : 1);
    let accel = CFG.accel;
    if (!r.player) maxSpeed *= aiSpeedFactor(r, segment);
    if (hazard) maxSpeed *= hazard.speedCap;
    if (r.player) {
      const { thrust, limit } = updateGearbox(topSpeed, isBoosting);
      maxSpeed = Math.min(maxSpeed, limit);
      accel *= r.carStats.accel * thrust;
    }

    if (g.time < r.spinUntil) r.speed += CFG.brake * 0.25 * dt;
    else if (r.player && input.brake) r.speed += CFG.brake * dt;
    else r.speed += (isBoosting ? accel * 7 : accel) * dt;

    if (r.speed > maxSpeed) {
      const slowdown = hazard && hazard.speedCap < 1 ? 3 : 1.5;
      r.speed = Math.max(maxSpeed, r.speed - CFG.accel * slowdown * dt);
    }
    return topSpeed;
  }

  function steerPlayer(r, segment, hazard, isSpinning, dt) {
    const speed = r.speed / CFG.maxSpeed;
    const grip = r.carStats.grip * (hazard ? hazard.grip : 1);
    const agility = r.carStats.steer * (hazard ? hazard.steer : 1);
    r.steer = clamp(Number(input.right) - Number(input.left) + input.touchSteer, -1, 1);
    if (!isSpinning) r.x += r.steer * CFG.steer * agility * dt * Math.min(1, speed * 1.4);
    // la curva empuja hacia fuera
    r.x -= (dt * CFG.steer * speed * segment.curve * CFG.centrifugal * 0.5) / Math.max(grip, 0.5);
  }

  /** La IA sigue un carril y se aparta si tiene delante a alguien más lento. */
  function steerAi(r, dt) {
    for (const other of g.racers) {
      if (other === r) continue;
      const gap = trackGap(other.z, r.z);
      const isBlocking = gap > 0 && gap < CFG.segmentLength * 6 && Math.abs(other.x - r.x) < 0.4;
      if (isBlocking && other.speed < r.speed) r.lane = clamp(other.x + (other.x > 0 ? -0.55 : 0.55), -0.8, 0.8);
    }
    const offset = r.lane - r.x;
    r.x += clamp(offset, -1, 1) * Math.min(1, dt * 2.2);
    r.steer = clamp(offset * 4, -1, 1);
    if (Math.random() < dt * 0.15) r.lane = clamp(r.lane + (Math.random() - 0.5) * 0.6, -0.75, 0.75);
  }

  function updatePosition(r, segment, hazard, dt) {
    const isSpinning = g.time < r.spinUntil;
    const speed = r.speed / CFG.maxSpeed;
    if (r.player) steerPlayer(r, segment, hazard, isSpinning, dt);
    else if (!isSpinning) steerAi(r, dt);
    if (hazard) r.x += Math.sin(g.time * 9 + r.gridIndex) * hazard.wobble * dt * speed;

    const curveSkid = (Math.abs(r.steer) * speed * Math.abs(segment.curve)) / 4;
    const hazardSkid = hazard && hazard.grip < 1 ? speed : 0;
    r.skid = clamp(curveSkid + hazardSkid + (isSpinning ? 0.8 : 0), 0, 1);

    const isOffRoad = Math.abs(r.x) > 1;
    if (isOffRoad && r.speed > CFG.offRoadLimit) r.speed += CFG.offRoadDecel * dt;
    if (r === g.player) spawnWheelEffects(isOffRoad, hazard);
    r.x = clamp(r.x, -CFG.xLimit, CFG.xLimit);
    r.speed = clamp(r.speed, 0, CFG.maxSpeed * 1.06 * CFG.boostFactor);
  }

  function spawnWheelEffects(isOffRoad, hazard) {
    const x = g.width / 2 + randomSide() * g.width * CFG.kartDrawWidth * 0.33;
    const y = g.height * 0.93;
    const { skid } = g.player;
    if (isOffRoad && Math.random() < 0.6) particles.spawn('dust', x, y, 1, { color: g.map.light.grass });
    if (hazard && g.map.hazard === 'sand' && Math.random() < 0.7)
      particles.spawn('dust', x, y, 1, { color: '#e3b46c' });
    if (skid > 0.45 && Math.random() < skid * 0.5) particles.spawn('smoke', x, g.height * 0.94, 1);
  }

  function updateDraft(r, topSpeed, dt) {
    r.draftTarget = r.finished ? null : rules.draftTarget(r, g.racers, g.trackLength, topSpeed, CFG);
    const isTriggered = rules.updateDraft(r, Boolean(r.draftTarget), dt, g.time, CFG);
    if (!isTriggered || r !== g.player) return;
    audio.draft();
    shakeCamera(0.12, 1);
    announce('¡REBUFO!', DRAFT_BLUE, 1.1);
    spawnAtPlayer('ring', 0.86, 1, { color: DRAFT_BLUE });
  }

  function updateTurbo(r, segment, dt) {
    r.turbo = Math.min(1, r.turbo + dt / CFG.turboFillSeconds);
    if (!r.player && r.turbo >= 1 && Math.random() < dt * 0.4) useTurbo(r);

    const isOnPad = segment.boost != null && Math.abs(r.x - segment.boost) < 0.3;
    if (!isOnPad || g.time < r.spinUntil) return;
    if (r === g.player && r.boostUntil < g.time + 0.2) {
      audio.pad();
      flash(0.1, FLASH.boost);
    }
    r.boostUntil = Math.max(r.boostUntil, g.time + CFG.padBoostSeconds);
  }

  function updateItems(r, segment) {
    const box = !r.item && segment.boxes?.find(b => g.time >= b.back && Math.abs(r.x - b.x) < 0.28);
    if (box) {
      const rank = rules.standings(g.racers, g.trackLength).indexOf(r);
      box.back = g.time + CFG.itemBoxRespawn;
      r.item = rules.rollItem(rank, g.racers.length);
      r.itemAt = g.time + lerp(CFG.aiItemDelayMin, CFG.aiItemDelayMax, Math.random());
      if (r === g.player) {
        audio.pickup();
        spawnAtPlayer('spark', 0.78, 14);
        spawnAtPlayer('confetti', 0.8, 8);
      }
    }
    if (!r.player && r.item && g.time >= r.itemAt) useItem(r);
  }

  function advance(r, dt) {
    const distance = r.speed * dt;
    if (r.finished) {
      r.z = (r.z + distance) % g.trackLength;
      return;
    }
    const previousLap = r.lap;
    rules.advance(r, distance, g.trackLength, CFG.laps, g.time);
    const isNewLap = r.lap > previousLap && r.lap > 0 && !r.finished;
    if (r !== g.player || !isNewLap) return;
    const isLast = r.lap === CFG.laps - 1;
    audio.lap(isLast);
    if (isLast) announce('ÚLTIMA VUELTA', PINK, 1.6);
    else announce(`VUELTA ${r.lap + 1}/${CFG.laps}`, PAPER, 1.6);
  }

  function updateRacer(r, dt) {
    const segment = g.segmentAt(r.z);
    const hazard = rules.hazardAt(segment, r.x, CFG);
    const topSpeed = updateSpeed(r, segment, hazard, dt);
    updatePosition(r, segment, hazard, dt);
    updateDraft(r, topSpeed, dt);
    updateTurbo(r, segment, dt);
    updateItems(r, segment);
    advance(r, dt);
  }

  /* ---------- Choques y proyectiles ---------- */

  /** El que llega por detrás pierde velocidad y los dos se separan. */
  function collideKarts() {
    for (const back of g.racers) {
      for (const front of g.racers) {
        if (front === back) continue;
        const gap = trackGap(front.z, back.z);
        const isTouching = gap > 0 && gap < CFG.kartLength && Math.abs(front.x - back.x) < CFG.kartWidth;
        if (!isTouching || back.speed <= front.speed) continue;
        back.speed = front.speed * CFG.bumpFactor;
        const push = back.x < front.x ? -0.06 : 0.06;
        back.x += push;
        front.x -= push * 0.5;
        if (back !== g.player && front !== g.player) continue;
        particles.spawn('spark', g.width / 2 + (front.x - back.x) * g.width * 0.3, g.height * 0.8, 8);
        audio.bump();
        shakeCamera(0.12);
      }
    }
  }
  function updateRockets(dt) {
    for (const rocket of g.rockets) {
      if (!rocket.active) continue;
      const { target } = rocket;
      rocket.progress += CFG.maxSpeed * CFG.rocketSpeedFactor * dt;
      if (g.time - rocket.born > CFG.rocketLife || target?.finished) {
        rocket.active = false;
      } else if (target) {
        rocket.x = lerp(rocket.x, target.x, 0.12);
        if (rocket.progress >= progress(target) - 60) {
          hit(target);
          rocket.active = false;
        }
      }
    }
  }
  function updateBugs() {
    for (const bug of g.bugs) {
      if (!bug.active) continue;
      const victim = g.racers.find(r => {
        if (r === bug.owner && g.time - bug.born < CFG.bugOwnerImmunity) return false;
        return Math.abs(trackGap(r.z, bug.z)) < 140 && Math.abs(r.x - bug.x) < 0.25;
      });
      if (!victim) continue;
      hit(victim);
      bug.active = false;
    }
  }

  /* ---------- Paso de simulación según la pantalla ---------- */
  function stepCountdown(dt) {
    g.countdown -= dt;
    const count = Math.ceil(g.countdown);
    if (count !== lastCount) {
      lastCount = count;
      audio.count(Math.max(0, count));
    }
    if (g.countdown <= 0) {
      g.mode = 'race';
      announce('¡YA!', PINK, 0.9);
      shakeCamera(0.1, 1.2);
    }
  }

  /** En los menús las IA corren de fondo y la cámara avanza sola. */
  function stepDemo(dt) {
    g.time += dt;
    for (const r of g.racers) if (!r.player) updateRacer(r, dt);
    g.player.z = (g.player.z + CFG.maxSpeed * DEMO_SPEED * dt) % g.trackLength;
    g.player.lap = 0;
  }

  function stepRace(dt) {
    const { player } = g;
    g.time += dt;
    for (const r of g.racers) updateRacer(r, dt);
    collideKarts();
    updateRockets(dt);
    updateBugs();
    if (g.time < player.boostUntil && !reducedMotion) {
      const x = g.width / 2 + (Math.random() - 0.5) * g.width * CFG.kartDrawWidth * 0.5;
      particles.spawn('flame', x, g.height * 0.9, 2);
    }
    if (g.mode === 'race' && rules.isRaceOver(player, g.time, CFG)) finishRace();
    if (g.mode === 'finish') {
      finishDelay -= dt;
      if (finishDelay <= 0) showResult();
    }
  }
  function finishRace() {
    const { player } = g;
    g.mode = 'finish';
    finishDelay = 1.8;
    const hasWon = player.finished && rules.standings(g.racers, g.trackLength)[0] === player;
    audio.finish(hasWon);
    if (!player.finished) return;
    spawnAtPlayer('confetti', 0.4, 90);
    flash(0.25, FLASH.finish);
  }

  function step(dt) {
    if (g.mode === 'count') stepCountdown(dt);
    else if (g.mode === 'title' || g.mode === 'garage') stepDemo(dt);
    else if (g.mode === 'race' || g.mode === 'finish') stepRace(dt);
  }

  /* ---------- Bucle ---------- */
  function stepCamera(dt, curve) {
    g.shake = Math.max(0, g.shake - dt);
    g.flash = Math.max(0, g.flash - dt);
    g.kick = Math.max(0, g.kick - dt * 4);
    const speed = g.racing ? g.player.speed / CFG.maxSpeed : DEMO_SPEED;
    const turn = curve * speed * 60 * dt;
    g.skyOffset += 0.0006 * turn;
    g.cityOffset += 0.0012 * turn;
    g.hillOffset += 0.002 * turn;
  }

  function engineThrottle() {
    if (g.mode === 'count') return 0.5;
    if (g.mode !== 'race' || input.brake) return 0.1;
    return g.time < g.player.shiftCutUntil ? 0.2 : 1;
  }
  function updateAudio() {
    const { player, mode, time } = g;
    const topSpeed = CFG.maxSpeed * player.carStats.speed;
    const revving = 0.3 + 0.25 * Math.abs(Math.sin(time * 3 + g.countdown * 4)); // acelerones en la salida
    audio.update({
      active: mode === 'race' || mode === 'count' || mode === 'finish',
      rpm: mode === 'count' ? revving : clamp(rules.rpm(player.gear, player.speed / topSpeed, CFG), 0, 1.05),
      gear: player.gear,
      throttle: engineThrottle(),
      cut: time < player.shiftCutUntil,
      skid: player.skid,
      wind: player.draftTarget ? 0.3 + player.draft * 0.7 : 0,
      speed: player.speed / CFG.maxSpeed,
      boost: time < player.boostUntil ? 1 : 0,
    });
  }

  /** Refleja en los botones táctiles la carga del turbo y el objeto que se lleva. */
  function updateButtons() {
    const { turbo, item } = g.player;
    if (g.time > 4) hint.hidden = true;
    turboButton.style.setProperty('--fill', turbo.toFixed(2));
    turboButton.classList.toggle('is-ready', turbo >= 1);
    itemButton.classList.toggle('is-empty', !item);
    const label = item ? ITEM_NAMES[item] : 'OBJETO';
    if (itemButton.textContent !== label) itemButton.textContent = label;
  }

  let lastFrame = performance.now();
  function frame(now) {
    requestAnimationFrame(frame);
    const dt = Math.min(0.05, (now - lastFrame) / 1000);
    lastFrame = now;
    if (paused || !visible) return;
    for (let left = dt; left > 0; left -= MAX_STEP) step(Math.min(left, MAX_STEP));
    const { curve } = g.segmentAt(g.player.z);
    particles.step(dt);
    weather.step(dt, curve);
    stepCamera(dt, curve);
    updateAudio();
    render();
    if (g.racing) updateButtons();
  }

  /* ---------- Pantallas ---------- */

  /** Muestra una pantalla por su nombre; con null, la carrera sin nada encima. */
  function show(name) {
    const isRacing = name === null;
    for (const [key, el] of Object.entries(screens)) el.hidden = key !== name;
    $('.game__pad').hidden = !isRacing;
    $('.game__bar').hidden = !isRacing;
    $('.game__shift').hidden = !isRacing || g.setup.gearbox !== 'manual';
    root.classList.toggle('is-racing', isRacing);
    hint.hidden = !(isRacing && matchMedia('(pointer: coarse)').matches && g.time < 4);
    const focusTarget = isRacing ? canvas : screens[name].querySelector('.btn--primary');
    focusTarget.focus({ preventScroll: true });
  }
  function showTitle() {
    g.mode = 'title';
    show('title');
  }
  function showGarage() {
    if (g.racing) reset();
    paused = false;
    g.mode = 'garage';
    paintGarage();
    show('garage');
  }
  function quitRace() {
    audio.pause(false);
    showGarage();
  }
  function startRace() {
    loadMap(g.setup.map);
    reset();
    g.mode = 'count';
    g.countdown = CFG.countdown;
    lastCount = 0;
    paused = false;
    show(null);
  }
  function setPaused(value) {
    if (g.mode !== 'race' && g.mode !== 'count' && g.mode !== 'finish') return;
    paused = value;
    if (paused) releaseKeys();
    audio.pause(paused);
    show(paused ? 'pause' : null);
  }

  function resultRow(r, i) {
    const time = r.finishTime == null ? 'sin llegar' : (r.estimated ? '~' : '') + formatTime(r.finishTime);
    return `<li class="${r.player ? 'is-you' : ''}">
      <span class="game__swatch" style="background:${r.color}"></span>
      <span>${i + 1}. ${r.name}</span>
      <span>${time}</span>
    </li>`;
  }
  function showResult() {
    const { player, map } = g;
    g.mode = 'result';
    const order = rules.closeRace(g.racers, g.time, g.trackLength, CFG.laps, CFG);
    const position = order.indexOf(player) + 1;
    if (player.finished) saveBestTime(map.id, player.finishTime);
    const best = bestTime(map.id);
    $('[data-result-map]').textContent = `[ ${map.name.toLowerCase()} ]`;
    $('[data-result-title]').textContent =
      position === 1 ? 'Has ganado a las IAs' : `${position}.º puesto · gana ${order[0].name}`;
    $('[data-table]').innerHTML = order.map(resultRow).join('');
    $('[data-best]').textContent = best ? `Tu mejor tiempo aquí: ${formatTime(best)}` : '';
    show('result');
  }

  function updateSoundButtons() {
    const paint = (action, label, isOn) => {
      for (const button of root.querySelectorAll(`[data-act=${action}]`)) {
        button.setAttribute('aria-pressed', isOn);
        button.textContent = `${label}: ${isOn ? 'sí' : 'no'}`;
      }
    };
    paint('sound', 'Sonido', audio.sfx);
    paint('music', 'Música', audio.music);
  }

  /** Dibuja en un canvas del garaje un modelo con los colores elegidos. */
  function drawGarageCar(target, carId) {
    const [, straight] = kartImages(playerDef(carId));
    const scale = Math.min(target.width / straight.width, target.height / straight.height) * 0.95;
    const w = straight.width * scale;
    const h = straight.height * scale;
    const targetCtx = target.getContext('2d');
    targetCtx.clearRect(0, 0, target.width, target.height);
    targetCtx.drawImage(straight, (target.width - w) / 2, (target.height - h) / 2, w, h);
  }

  /* ---------- Controles ---------- */
  const duringRace = action => () => {
    if (g.mode === 'race') action();
  };
  const ACTIONS = {
    title: showTitle,
    garage: showGarage,
    race: startRace,
    pause: () => setPaused(true),
    resume: () => setPaused(false),
    quit: quitRace,
    turbo: duringRace(() => useTurbo(g.player)),
    item: duringRace(() => useItem(g.player)),
    up: duringRace(() => shift(1)),
    down: duringRace(() => shift(-1)),
    sound() {
      audio.toggleSfx();
      updateSoundButtons();
    },
    music() {
      audio.toggleMusic();
      updateSoundButtons();
    },
  };

  const acceptsInput = () => (g.mode === 'race' || g.mode === 'count') && !paused && visible;
  function releaseKeys() {
    input.left = input.right = input.brake = false;
  }

  function onKeyDown(e) {
    if (!acceptsInput() || e.metaKey || e.ctrlKey || e.altKey) return;
    const key = e.key.toLowerCase();
    const isManual = g.setup.gearbox === 'manual';
    if (KEYS[key]) input[KEYS[key]] = true;
    else if (key === ' ') ACTIONS.turbo();
    else if (key === 'p' || key === 'escape') setPaused(true);
    else if (key === 'x') ACTIONS.item();
    else if (key === 'e' && isManual) ACTIONS.up();
    else if (key === 'q' && isManual) ACTIONS.down();
    else if (key !== 'arrowup') return;
    e.preventDefault(); // que las teclas del juego no muevan la página
  }
  // sin comprobar acceptsInput: si se suelta en pausa, la tecla no debe quedarse pulsada
  function onKeyUp(e) {
    const control = KEYS[e.key?.toLowerCase()];
    if (control) input[control] = false;
  }

  function onTouchStart(e) {
    if (!acceptsInput()) return;
    input.touchId = e.pointerId;
    input.touchStartX = e.clientX;
    canvas.setPointerCapture(e.pointerId);
  }
  function onTouchMove(e) {
    if (e.pointerId !== input.touchId) return;
    input.touchSteer = clamp((e.clientX - input.touchStartX) / 50, -1, 1);
    hint.hidden = true;
  }
  function onTouchEnd(e) {
    if (e.pointerId !== input.touchId) return;
    input.touchId = null;
    input.touchSteer = 0;
  }

  // Los botones de carrera actúan al tocar, sin esperar al click. El click que llega después con
  // el mismo toque se ignora (detail > 0); el del teclado (detail 0) sí cuenta.
  const isRaceButton = el => el.classList.contains('game__btn');
  root.addEventListener('pointerdown', e => {
    const button = e.target.closest('.game__btn');
    if (!button) return;
    e.preventDefault();
    ACTIONS[button.dataset.act]();
  });
  root.addEventListener('click', e => {
    const button = e.target.closest('[data-act]');
    if (!button || (isRaceButton(button) && e.detail > 0)) return;
    ACTIONS[button.dataset.act]();
  });
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  canvas.addEventListener('pointerdown', onTouchStart);
  canvas.addEventListener('pointermove', onTouchMove);
  canvas.addEventListener('pointerup', onTouchEnd);
  canvas.addEventListener('pointercancel', onTouchEnd);
  const blockScroll = e => acceptsInput() && e.preventDefault();
  canvas.addEventListener('touchmove', blockScroll, { passive: false });

  /* ---------- Pausa automática y tamaño ---------- */
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      setPaused(true);
      audio.pause(true);
    } else if (!paused && visible) {
      audio.pause(false);
    }
  });
  new IntersectionObserver(
    ([entry]) => {
      visible = entry.isIntersecting;
      lastFrame = performance.now();
      if (visible) {
        if (!paused) audio.pause(false);
        return;
      }
      releaseKeys();
      if (g.mode === 'race') setPaused(true);
      else audio.pause(true);
    },
    { threshold: 0.15 },
  ).observe(root);

  function resize() {
    const { width, height } = root.getBoundingClientRect();
    const pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
    const scale = Math.min(pixelRatio, MAX_CANVAS_WIDTH / Math.max(width, 1));
    const newWidth = Math.round(width * scale);
    const newHeight = Math.round(height * scale);
    g.drawDistance = width < 600 ? CFG.drawDistanceMobile : CFG.drawDistance;
    if (newWidth === g.width && newHeight === g.height) return;
    g.width = canvas.width = newWidth;
    g.height = canvas.height = newHeight;
  }
  new ResizeObserver(resize).observe(root);

  /* ---------- Arranque ---------- */
  resize();
  loadMap(g.setup.map);
  reset();
  const paintGarage = bindGarage(screens.garage, g.setup, {
    onChange() {
      loadMap(g.setup.map);
      reset();
    },
    drawCar: drawGarageCar,
  });
  requestAnimationFrame(frame);
  showTitle();
}
