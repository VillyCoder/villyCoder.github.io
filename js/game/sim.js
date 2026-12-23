// Simulación de la carrera: física, choques y vueltas. Sin DOM y siempre con el mismo resultado para la
// misma semilla y los mismos mandos: por eso una carrera se guarda como una lista de pulsaciones.
// Cada coche vive en coordenadas de pista: z (metros recorridos), x (metros a la derecha del centro)
// e yaw (rumbo respecto a la pista). Lo que pasa se anota en `events` para que otros lo pinten y suenen.
import { CFG, CARS, RACERS, TRAFFIC } from './config.js';
import * as rules from './rules.js';
import { makeDriver, speedProfile } from './ai.js';
import { cos, sin } from './dmath.js';
import { clamp, lerp, seededRandom } from './util.js';

const START_GRID = ['claude', 'chatgpt', 'gemini', 'deepseek', 'villy', 'grok']; // de delante a atrás
const MAX_YAW = 1.2;
const NO_INPUT = { steer: 0, gas: false, brake: false, handbrake: false, nitro: false };
const TAKEOFF_HEIGHT = 0.03; // m; por debajo es solo una junta entre muestras
const DRIFT_REWARD_SCORE = 60; // puntos a partir de los que un derrape se celebra

/**
 * `solo` corre sin rivales ni tráfico (contrarreloj). `playerDef` lleva el coche elegido; su aspecto da igual aquí.
 */
export function createSim(track, { playerDef, level = 'normal', hasTraffic = false, solo = false, seed = 1 } = {}) {
  const rng = seededRandom(seed);
  const speeds = (track.speeds ??= speedProfile(track));
  const rivals = CFG.levels[level];
  const here = {};
  const sim = {
    track,
    time: 0,
    racers: [],
    traffic: [],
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
    const [slowest, fastest] = rivals.pace;
    return {
      ...rules.makeRacer(def, i),
      stats: CARS.find(c => c.id === def.car),
      // la parrilla sale de detrás de la línea, por eso lap = -1
      lap: -1,
      z,
      x,
      y: track.groundAt(z, x),
      nitro: CFG.nitroStart,
      pace: def.player ? 1 : lerp(slowest, fastest, def.skill) * (track.map.rivals ?? 1),
      auto: !def.player,
    };
  });
  sim.player = sim.racers.find(r => r.player);
  if (hasTraffic && !solo) {
    const gap = track.map.trafficGap ?? CFG.trafficGap;
    const count = Math.floor((track.length - CFG.trafficStart * 2) / gap);
    sim.traffic = Array.from({ length: count }, (_, i) => {
      const kind = TRAFFIC[Math.floor(rng() * TRAFFIC.length)];
      const lane = (rng() < 0.6 ? -1 : 1) * track.halfWidth * 0.62; // más por la izquierda, como en Japón y en Londres
      const z = CFG.trafficStart + (i + rng() * 0.6) * gap;
      return { ...kind, id: `calle${i}`, lane, x: lane, z, y: track.groundAt(z, lane), yaw: 0, cruise: kind.speed };
    });
  }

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
    return 1 - lead * (lead > 0 ? rivals.waits : rivals.chases);
  }
  /** Empuje de la marcha engranada, después de cambiar si toca. */
  function engineThrust(r, topSpeed) {
    const fraction = r.speed / topSpeed;
    const before = r.gear;
    const wanted = rules.autoGear(before, fraction, CFG);
    // antes de subir, el motor aguanta un instante contra el corte
    if (wanted <= before || !r.throttle) r.limiterAt = null;
    else if (r.limiterAt === null) {
      r.limiterAt = sim.time;
      emit('limiter', r);
    }
    r.gear = wanted > before && r.throttle && sim.time - r.limiterAt < CFG.limiterSeconds ? before : wanted;
    if (r.gear !== before) emit('shift', r, { up: r.gear > before });
    if (r.gear > before) {
      r.shiftCutUntil = sim.time + CFG.shiftCut;
      r.limiterAt = null;
    }
    return sim.time < r.shiftCutUntil ? 0 : rules.gearThrust(r.gear, Math.min(fraction, 1), CFG);
  }

  /** Prende o corta el nitro y gasta lo que toca. */
  function updateNitro(r, input, dt) {
    const wasBurning = r.isBurning;
    if (!input.nitro) r.isNitroReady = r.nitro >= CFG.nitroMinimum;
    r.isBurning = input.nitro && r.isNitroReady && !r.finished && r.speed > 5 && r.scrape === 0 && !input.brake;
    if (!r.isBurning) {
      r.nitro = Math.min(1, r.nitro + CFG.nitroPerSecond * dt);
      return;
    }
    r.nitro = Math.max(0, r.nitro - dt / CFG.nitroSeconds);
    if (r.nitro === 0) r.isNitroReady = false;
    if (!wasBurning) emit('nitro', r);
  }

  function updateSpeed(r, input, dt) {
    updateNitro(r, input, dt);
    const isBoosting = r.isBurning || (sim.time < r.boostUntil && input.gas);
    const topSpeed = CFG.maxSpeed * r.stats.speed * r.pace * rubberBand(r);
    const maxSpeed = topSpeed * (isBoosting ? CFG.nitroFactor : 1);
    r.isBraking = input.brake || (r.finished && r.speed > 30);
    r.throttle = (input.gas || input.nitro) && !r.isBraking && !input.handbrake ? 1 : 0;
    const thrust = engineThrust(r, topSpeed);
    if (r.isBraking) r.speed -= CFG.brake * dt;
    else if (input.handbrake) r.speed -= CFG.handbrakeDrag * dt;
    else if (!r.throttle) r.speed -= CFG.engineBrake * (1 + (r.speed / topSpeed) * (r.speed / topSpeed)) * dt;
    else if (r.speed < maxSpeed) {
      const push = isBoosting ? CFG.nitroAccel : CFG.accel * r.stats.accel * thrust;
      r.speed = Math.min(maxSpeed, r.speed + push * dt);
    }
    if (r.speed > maxSpeed) r.speed = Math.max(maxSpeed, r.speed - 9 * dt);
    if (r.scrape > 0) r.speed = Math.max(Math.min(r.speed, topSpeed * CFG.wallSpeed), r.speed - CFG.wallDrag * dt);
    if (r.air === 0) r.speed -= here.slope * CFG.slopePull * dt;
    if (r.drifting) r.speed -= (CFG.driftDrag * dt * Math.abs(r.slip)) / CFG.driftAngle;
    else r.speed -= CFG.cornerDrag * r.steer * r.steer * Math.min(1, r.speed / 30) * dt;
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
    // el neumático reparte su agarre entre frenar y girar
    if (r.isBraking) turn *= CFG.brakeGrip;
    else if (!r.throttle) turn *= CFG.liftGrip;
    const amount = r.drifting ? CFG.driftSteer * r.steer + (CFG.driftTurn * r.slip) / CFG.driftAngle : r.steer;
    let rate = turn * amount;
    if (!r.drifting && Math.abs(input.steer) < 0.08) rate -= r.yaw * CFG.selfAlign;
    const forward = (r.speed * cos(r.yaw)) / Math.max(0.35, 1 - r.x * here.curve);
    r.yaw = clamp(r.yaw + (rate - here.curve * forward) * dt, -MAX_YAW, MAX_YAW);
    r.x += r.speed * sin(r.yaw) * dt;
    collideWall(r);
    return forward;
  }

  function collideWall(r) {
    const limit = track.wallX - CFG.carWidth / 2 - Math.abs(sin(r.yaw + r.slip)) * 0.8;
    const wasScraping = r.scrape > 0;
    r.scrape = Math.max(0, r.scrape - CFG.step * 6);
    if (Math.abs(r.x) <= limit) return;
    const side = Math.sign(r.x);
    r.x = side * limit;
    const into = sin(r.yaw) * side; // componente contra la valla
    if (into <= 0) return;
    const force = into * r.speed;
    r.scrape = 1;
    r.yaw = -side * Math.min(0.05, into * 0.25);
    r.slip *= 0.6;
    if (force > 3) {
      // como la energía del golpe: al doble de velocidad contra el muro, cuatro veces más daño
      r.speed *= 1 - (force * force) / (force * force + CFG.wallHardness * CFG.wallHardness);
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
    if (r.draftTarget) r.nitro = Math.min(1, r.nitro + CFG.nitroFromDraft * dt);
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

  /** El tráfico sigue su carril y frena si tiene algo delante. */
  function updateTraffic(dt) {
    const others = [...sim.racers, ...sim.traffic];
    for (const v of sim.traffic) {
      let wanted = v.cruise;
      for (const o of others) {
        const gap = track.gap(o.z, v.z);
        if (o !== v && gap > 0 && gap < 16 && Math.abs(o.x - v.x) < 2.2) wanted = Math.min(wanted, o.speed * 0.9);
      }
      v.speed += clamp(wanted - v.speed, -12 * dt, 3 * dt);
      v.x += (v.lane - v.x) * Math.min(1, dt * 0.8);
      v.z = track.wrap(v.z + (v.speed * dt) / Math.max(0.35, 1 - v.x * track.nearest(v.z).curve));
      v.y = track.groundAt(v.z, v.x);
    }
  }

  /** Separa a dos vehículos que se solapan; el que llega por detrás empuja al de delante y el que menos pesa cede más. */
  function collide(a, b) {
    const dz = track.gap(b.z, a.z);
    const dx = b.x - a.x;
    const overlapZ = ((a.length ?? CFG.carLength) + (b.length ?? CFG.carLength)) / 2 - Math.abs(dz);
    const overlapX = ((a.width ?? CFG.carWidth) + (b.width ?? CFG.carWidth)) / 2 - Math.abs(dx);
    if (overlapZ <= 0 || overlapX <= 0) return;
    const [weightA, weightB] = [a.weight ?? 1, b.weight ?? 1];
    const giveA = weightB / (weightA + weightB); // lo que cede cada uno
    const giveB = 1 - giveA;
    const impact = Math.abs(a.speed - b.speed) + Math.abs(sin(a.yaw) * a.speed - sin(b.yaw) * b.speed);
    if (overlapX < Math.max(overlapZ * 0.6, CFG.glancing)) {
      const side = dx >= 0 ? 1 : -1;
      // se separan en unos pocos pasos, no de un salto, y cada uno se desvía según lo que pesa el otro
      a.x -= side * overlapX * giveA * 0.35;
      b.x += side * overlapX * giveB * 0.35;
      const [ya, yb] = [a.yaw, b.yaw];
      a.yaw = lerp(ya, yb, 0.5 * giveA) - side * 0.012;
      b.yaw = b.lane === undefined ? lerp(yb, ya, 0.5 * giveB) + side * 0.012 : 0;
    } else {
      const [back, front, giveBack] = dz > 0 ? [a, b, giveA] : [b, a, giveB];
      if (back.speed > front.speed) {
        const difference = back.speed - front.speed;
        back.speed -= difference * 1.05 * giveBack;
        front.speed += difference * 1.05 * (1 - giveBack);
      } else back.speed = Math.max(0, back.speed - 0.15);
    }
    if (impact > 2 && sim.time > (a.bumpAt ?? 0)) {
      a.bumpAt = sim.time + 0.25;
      emit('bump', a, { other: b, force: impact });
    }
  }
  function collideAll() {
    const { racers, traffic } = sim;
    racers.forEach((a, i) => {
      for (let j = i + 1; j < racers.length; j++) collide(a, racers[j]);
      for (const v of traffic) collide(a, v);
    });
  }

  /** Avanza la carrera un paso fijo con los mandos del jugador. */
  function step(playerInput = NO_INPUT) {
    const dt = CFG.step;
    sim.time += dt;
    for (const r of sim.racers) updateRacer(r, playerInput, dt);
    updateTraffic(dt);
    collideAll();
  }

  return sim;
}
