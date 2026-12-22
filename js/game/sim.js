// Simulación de la carrera: física, choques y vueltas. Sin DOM y siempre con el mismo resultado para la
// misma semilla y los mismos mandos: por eso una carrera se guarda como una lista de pulsaciones.
// Cada coche vive en coordenadas de pista: z (metros recorridos), x (metros a la derecha del centro)
// e yaw (rumbo respecto a la pista). Lo que pasa se anota en `events` para que otros lo pinten y suenen.
import { CFG, CARS, RACERS } from './config.js';
import * as rules from './rules.js';
import { makeDriver, speedProfile } from './ai.js';
import { cos, sin } from './dmath.js';
import { clamp, lerp, seededRandom } from './util.js';

const START_GRID = ['claude', 'chatgpt', 'gemini', 'deepseek', 'villy', 'grok']; // de delante a atrás
const MAX_YAW = 1.2;
const NO_INPUT = { steer: 0, brake: false, handbrake: false, nitro: false, shift: 0 };
const TAKEOFF_HEIGHT = 0.03; // m; por debajo es solo una junta entre muestras
const DRIFT_REWARD_SCORE = 60; // puntos a partir de los que un derrape se celebra

/**
 * `solo` corre sin rivales (contrarreloj). `playerDef` lleva el coche elegido; su aspecto da igual aquí.
 */
export function createSim(track, { playerDef, level = 'normal', gearbox = 'auto', solo = false, seed = 1 } = {}) {
  const rng = seededRandom(seed);
  const speeds = (track.speeds ??= speedProfile(track));
  const here = {};
  const sim = {
    track,
    gearbox,
    time: 0,
    racers: [],
    player: null,
    events: [],
    step,
    perfectStart,
    standings: () => rules.standings(sim.racers, track.length),
  };
  const emit = (type, racer, extra) => sim.events.push({ type, racer, ...extra });
  const drive = makeDriver(sim, speeds, rng);
  const progress = r => rules.progress(r, track.length);

  sim.racers = RACERS.filter(base => !solo || base.player).map((base, i) => {
    const def = base.player ? { ...base, ...playerDef } : base;
    const place = solo ? 0 : START_GRID.indexOf(def.id);
    const x = (place % 2 ? 1 : -1) * track.halfWidth * 0.42 * (solo ? 0 : 1);
    const z = track.length - 8 - place * 6;
    const [slowest, fastest] = CFG.levels[level];
    return {
      ...rules.makeRacer(def, i),
      stats: CARS.find(c => c.id === def.car),
      // la parrilla sale de detrás de la línea, por eso lap = -1
      lap: -1,
      z,
      x,
      y: track.groundAt(z, x),
      nitro: CFG.nitroStart,
      pace: def.player ? 1 : lerp(slowest, fastest, def.skill),
      auto: !def.player,
    };
  });
  sim.player = sim.racers.find(r => r.player);

  function perfectStart(r) {
    r.nitro = Math.min(1, r.nitro + CFG.startNitro);
    r.boostUntil = sim.time + 1;
    emit('perfectStart', r);
  }

  /* ---------- Velocidad ---------- */
  /** Ayuda a los que se quedan lejos del jugador y frena a los que se escapan. */
  function rubberBand(r) {
    const { player } = sim;
    if (r === player || player.finished) return 1;
    const lead = clamp((progress(r) - progress(player)) / CFG.rubberGap, -1, 1);
    return 1 - lead * (lead > 0 ? CFG.rubberAhead : CFG.rubberBehind);
  }
  function shift(r, direction) {
    const gear = rules.shiftGear(r.gear, direction, CFG);
    if (gear === r.gear) return;
    r.gear = gear;
    if (direction > 0) r.shiftCutUntil = sim.time + CFG.shiftCut;
    emit('shift', r, { up: direction > 0 });
  }
  /** Empuje y tope de la marcha engranada. */
  function engagedGear(r, input, topSpeed) {
    const fraction = r.speed / topSpeed;
    let limit = Infinity;
    if (r.auto || sim.gearbox === 'auto') {
      const gear = rules.autoGear(r.gear, fraction, CFG);
      if (gear !== r.gear) shift(r, gear - r.gear);
    } else {
      if (input.shift) shift(r, input.shift);
      if (r.gear < CFG.gearTop.length) limit = topSpeed * rules.gearLimit(r.gear, CFG);
    }
    const isCut = sim.time < r.shiftCutUntil;
    return { thrust: isCut ? 0 : rules.gearThrust(r.gear, Math.min(fraction, 1), CFG), limit };
  }

  function updateSpeed(r, input, dt) {
    const wasBurning = r.isBurning;
    r.isBurning = input.nitro && r.nitro > 0 && !r.finished && r.speed > 5;
    if (r.isBurning) r.nitro = Math.max(0, r.nitro - dt / CFG.nitroSeconds);
    if (r.isBurning && !wasBurning) emit('nitro', r);
    const isBoosting = r.isBurning || sim.time < r.boostUntil;

    const topSpeed = CFG.maxSpeed * r.stats.speed * r.pace * rubberBand(r);
    const { thrust, limit } = engagedGear(r, input, topSpeed);
    const maxSpeed = isBoosting ? topSpeed * CFG.nitroFactor : Math.min(topSpeed, limit);
    r.isBraking = input.brake || (r.finished && r.speed > 30);
    if (r.isBraking) r.speed -= CFG.brake * dt;
    else if (input.handbrake) r.speed -= CFG.handbrakeDrag * dt;
    else if (r.speed < maxSpeed) {
      const push = isBoosting ? CFG.nitroAccel : CFG.accel * r.stats.accel * thrust;
      r.speed = Math.min(maxSpeed, r.speed + push * dt);
    }
    if (r.speed > maxSpeed) r.speed = Math.max(maxSpeed, r.speed - 9 * dt);
    if (r.air === 0) r.speed -= here.slope * CFG.slopePull * dt;
    if (r.drifting) r.speed -= (CFG.driftDrag * dt * Math.abs(r.slip)) / CFG.driftAngle;
    r.speed = Math.max(r.speed, 0);
    return topSpeed;
  }

  /* ---------- Dirección y derrape ---------- */
  function endDrift(r) {
    if (r.driftScore > DRIFT_REWARD_SCORE) emit('driftEnd', r, { score: Math.round(r.driftScore) });
    r.drifting = false;
    r.driftScore = 0;
  }
  function updateDrift(r, input, dt) {
    if (!r.drifting) {
      const wants = input.handbrake && Math.abs(input.steer) > 0.2;
      if (wants && r.speed > CFG.driftMinSpeed && r.air === 0) {
        r.drifting = true;
        r.driftScore = 0;
        r.slipSpeed += Math.sign(input.steer) * CFG.driftKick;
        emit('driftStart', r);
      }
    } else {
      const isStraight = Math.abs(r.slip) < 0.1 && Math.abs(r.slipSpeed) < 0.5 && !input.handbrake;
      if (r.speed < CFG.driftMinSpeed * 0.7 || isStraight) endDrift(r);
    }
    let wanted = 0.05 * r.steer;
    if (r.drifting) {
      const angle = CFG.driftAngle * (0.85 + 0.15 * r.stats.drift) + (input.handbrake ? 0.14 : 0);
      wanted = r.slip * CFG.driftHold + r.steer * angle * (1 - CFG.driftHold);
      const amount = Math.abs(r.slip) / CFG.driftAngle;
      r.nitro = Math.min(1, r.nitro + CFG.nitroFromDrift * r.stats.drift * amount * dt);
      r.driftScore += amount * r.speed * dt;
    }
    const spring = r.drifting ? CFG.driftSpring / (1 - CFG.driftHold) : 60;
    const damping = r.drifting ? CFG.driftDamping : 13;
    r.slipSpeed += ((wanted - r.slip) * spring - r.slipSpeed * damping) * dt;
    r.slip = clamp(r.slip + r.slipSpeed * dt, -1.05, 1.05);
  }

  function updateSteering(r, input, dt) {
    r.steer += (input.steer - r.steer) * Math.min(1, CFG.steerResponse * dt);
    updateDrift(r, input, dt);
    let turn = rules.turnRate(r.speed, CFG) * r.stats.steer;
    if (r.air > 0) turn *= 0.3;
    const amount = r.drifting ? CFG.driftSteer * r.steer + (CFG.driftTurn * r.slip) / CFG.driftAngle : r.steer;
    let rate = turn * amount;
    if (!r.drifting && Math.abs(input.steer) < 0.08) rate -= r.yaw * CFG.selfAlign;
    const forward = (r.speed * cos(r.yaw)) / Math.max(0.35, 1 - r.x * here.curve);
    r.yaw = clamp(r.yaw + (rate - here.curve * forward) * dt, -MAX_YAW, MAX_YAW);
    r.x += r.speed * sin(r.yaw) * dt;
    collideWall(r, dt);
    return forward;
  }

  function collideWall(r, dt) {
    const limit = track.wallX - CFG.carWidth / 2 - Math.abs(sin(r.yaw + r.slip)) * 0.8;
    const wasScraping = r.scrape > 0;
    r.scrape = Math.max(0, r.scrape - dt * 6);
    if (Math.abs(r.x) <= limit) return;
    const side = Math.sign(r.x);
    r.x = side * limit;
    const into = sin(r.yaw) * side; // componente contra la valla
    if (into <= 0) return;
    const force = into * r.speed;
    r.scrape = 1;
    r.yaw = -side * Math.min(0.06, into * 0.3);
    r.slip *= 0.6;
    r.speed -= CFG.wallScrape * dt;
    if (force > 3) {
      r.speed *= 1 - clamp(force / 70, 0.02, 0.45);
      emit('wall', r, { force, side });
      if (r.drifting) {
        r.driftScore = 0; // chocar tira los puntos
        endDrift(r);
      }
    } else if (!wasScraping) emit('scrape', r, { side });
  }

  /* ---------- Altura: cambios de rasante y aterrizajes ---------- */
  function updateHeight(r, before, dt) {
    const ground = track.groundAt(r.z, r.x);
    const wasAir = r.air > 0;
    const vy = (wasAir ? r.vy : (r.groundSpeed ?? 0)) - CFG.gravity * dt;
    const y = r.y + vy * dt;
    if (y > ground + (wasAir ? 0 : TAKEOFF_HEIGHT)) {
      r.y = y;
      r.vy = vy;
      r.air = y - ground;
      r.airTime += dt;
      return;
    }
    if (wasAir && r.airTime > 0.2) emit('land', r, { force: -vy });
    r.groundSpeed = clamp((ground - before) / dt, -8, 8);
    r.y = ground;
    r.vy = 0;
    r.air = 0;
    r.airTime = 0;
  }

  function updateDraft(r, topSpeed, dt) {
    r.draftTarget = r.finished ? null : rules.draftTarget(r, sim.racers, track.length, topSpeed, CFG);
    r.nitro = Math.min(1, r.nitro + (CFG.nitroPerSecond + (r.draftTarget ? CFG.nitroFromDraft : 0)) * dt);
    if (rules.updateDraft(r, Boolean(r.draftTarget), dt, sim.time, CFG)) emit('draft', r);
  }

  function advance(r, distance) {
    if (r.finished) {
      r.z = track.wrap(r.z + distance);
      return;
    }
    const lap = r.lap;
    rules.advance(r, distance, track.length, CFG.laps, sim.time);
    if (r.finished) {
      r.auto = true;
      emit('finish', r);
    } else if (r.lap > lap && r.lap > 0) emit('lap', r, { lap: r.lap });
  }

  function updateRacer(r, playerInput, dt) {
    const input = r.auto ? drive(r) : playerInput;
    track.sampleAt(r.z, here);
    const before = track.groundAt(r.z, r.x);
    const topSpeed = updateSpeed(r, input, dt);
    const forward = updateSteering(r, input, dt);
    advance(r, forward * dt);
    updateHeight(r, before, dt);
    updateDraft(r, topSpeed, dt);
  }

  /** Separa a los coches que se solapan; el que llega por detrás empuja al de delante. */
  function collideCars() {
    const { racers } = sim;
    for (let i = 0; i < racers.length; i++) {
      for (let j = i + 1; j < racers.length; j++) {
        const a = racers[i];
        const b = racers[j];
        const dz = track.gap(b.z, a.z);
        const dx = b.x - a.x;
        const overlapZ = CFG.carLength - Math.abs(dz);
        const overlapX = CFG.carWidth - Math.abs(dx);
        if (overlapZ <= 0 || overlapX <= 0) continue;
        const impact = Math.abs(a.speed - b.speed) + Math.abs(sin(a.yaw) * a.speed - sin(b.yaw) * b.speed);
        if (overlapX < overlapZ * 0.6) {
          const side = dx >= 0 ? 1 : -1;
          a.x -= side * overlapX * 0.5;
          b.x += side * overlapX * 0.5;
          // el toque lateral desvía a los dos
          const [ya, yb] = [a.yaw, b.yaw];
          a.yaw = lerp(ya, yb, 0.4) - side * 0.012;
          b.yaw = lerp(yb, ya, 0.4) + side * 0.012;
        } else {
          const [back, front] = dz > 0 ? [a, b] : [b, a];
          back.z = track.wrap(back.z);
          if (back.speed > front.speed) {
            const shared = (back.speed - front.speed) * 0.6;
            back.speed -= shared;
            front.speed += shared * 0.75;
          } else back.speed -= 0.15;
        }
        if (impact > 2 && sim.time > (a.bumpAt ?? 0)) {
          a.bumpAt = sim.time + 0.25;
          emit('bump', a, { other: b, force: impact });
        }
      }
    }
  }

  /** Avanza la carrera un paso fijo con los mandos del jugador. */
  function step(playerInput = NO_INPUT) {
    const dt = CFG.step;
    sim.time += dt;
    for (const r of sim.racers) updateRacer(r, playerInput, dt);
    collideCars();
  }

  return sim;
}
