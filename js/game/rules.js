// Reglas puras de la carrera: sin DOM ni canvas, para poder probarlas con node.

/** Distancia total recorrida (vueltas completas + tramo actual). */
export const progress = (r, trackLength) => r.lap * trackLength + r.z;

/** Clasificación: primero los que han llegado (por tiempo), luego por distancia. */
export function standings(racers, trackLength) {
  return [...racers].sort((a, b) => {
    if (a.finished && b.finished) return a.finishTime - b.finishTime;
    if (a.finished !== b.finished) return a.finished ? -1 : 1;
    return progress(b, trackLength) - progress(a, trackLength);
  });
}

/**
 * Avanza un kart dz unidades. Cuenta vueltas y marca la llegada.
 * Empieza en lap -1, detrás de la línea de salida; termina al completar `laps` vueltas.
 */
export function advance(r, dz, trackLength, laps, time) {
  if (r.finished) return r;
  r.z += dz;
  while (r.z >= trackLength) {
    r.z -= trackLength;
    r.lap += 1;
    if (r.lap >= laps) {
      r.finished = true;
      r.finishTime = time;
      r.z = 0;
      break;
    }
  }
  while (r.z < 0) r.z += trackLength; // marcha atrás o retroceso por golpe
  return r;
}

/** Fin de carrera: el jugador ha llegado o se ha acabado el tiempo. */
export const isRaceOver = (player, time, cfg) => player.finished || time >= cfg.timeLimit;

/**
 * Al acabar, a quien no ha llegado se le estima el tiempo con su velocidad media,
 * para que el resultado tenga tiempos para todos. Si fue por tiempo límite, quedan sin tiempo.
 */
export function closeRace(racers, time, trackLength, laps, cfg) {
  const byTimeout = time >= cfg.timeLimit;
  for (const r of racers) {
    if (r.finished) continue;
    if (byTimeout) {
      r.finishTime = null;
      continue;
    }
    const done = progress(r, trackLength);
    const avg = done / Math.max(time, 0.001);
    r.finishTime = time + (laps * trackLength - done) / Math.max(avg, 1);
    r.estimated = true;
  }
  return standings(racers, trackLength);
}

export function makeRacer(def, i) {
  return {
    ...def,
    gridIndex: i,
    z: 0, // metros desde la línea de meta
    lap: 0,
    x: 0, // metros desde el centro, positivo a la derecha
    yaw: 0, // hacia dónde se mueve respecto a la pista
    slip: 0, // lo que el morro se aparta de hacia dónde se mueve
    slipSpeed: 0,
    steer: 0,
    speed: 0,
    y: 0,
    vy: 0,
    air: 0,
    airTime: 0,
    drifting: false,
    driftScore: 0,
    nitro: 0,
    isBurning: false,
    boostUntil: 0,
    gear: 1,
    shiftCutUntil: 0,
    draft: 0,
    draftTarget: null,
    scrape: 0,
    finished: false,
    finishTime: null,
    estimated: false,
  };
}

/* ---------- Caja de cambios ---------- */

/** Vueltas del motor (0..1+) para una marcha y una velocidad relativa a la máxima del coche. */
export function rpm(gear, speedFrac, cfg) {
  return Math.max(cfg.idleRpm, speedFrac / cfg.gearTop[gear - 1]);
}

/** Cambio automático: sube al llegar al corte, baja si las vueltas caen. Devuelve la marcha nueva. */
export function autoGear(gear, speedFrac, cfg) {
  const n = cfg.gearTop.length;
  if (gear < n && rpm(gear, speedFrac, cfg) >= cfg.shiftUpRpm) return gear + 1;
  if (gear > 1 && speedFrac < cfg.gearTop[gear - 2] * cfg.shiftDownRpm) return gear - 1;
  return gear;
}

/** Cambio manual: +1 / -1 dentro de 1..n. */
export const shiftGear = (gear, dir, cfg) => Math.max(1, Math.min(cfg.gearTop.length, gear + dir));

/**
 * Empuje de la marcha: más en las cortas, nada en el corte (limitador)
 * y menos si la marcha es demasiado larga para la velocidad.
 */
export function gearThrust(gear, speedFrac, cfg) {
  const r = rpm(gear, speedFrac, cfg);
  if (r >= 1 && gear < cfg.gearTop.length) return 0;
  const lug = r < cfg.lugRpm ? 0.35 + 0.65 * (r / cfg.lugRpm) : 1;
  return cfg.gearAccel[gear - 1] * lug;
}

/** Velocidad máxima que permite la marcha (en manual no pasa del corte). */
export const gearLimit = (gear, cfg) => cfg.gearTop[gear - 1];

/* ---------- Rebufo ---------- */

/** El rival que da rebufo: justo delante, dentro del cono y yendo rápido. */
export function draftTarget(r, racers, trackLength, maxSpeed, cfg) {
  if (r.speed < maxSpeed * cfg.draftMinSpeed) return null;
  let best = null;
  let bestDz = Infinity;
  for (const o of racers) {
    if (o === r) continue;
    let dz = (o.z - r.z) % trackLength;
    if (dz < 0) dz += trackLength;
    const isInCone = dz >= cfg.draftMin && dz <= cfg.draftMax && Math.abs(o.x - r.x) <= cfg.draftWidth;
    if (isInCone && dz < bestDz) {
      best = o;
      bestDz = dz;
    }
  }
  return best;
}

/** Carga o vacía la barra de rebufo; al llenarse da el empujón. Devuelve true si se dispara. */
export function updateDraft(r, inCone, dt, now, cfg) {
  if (inCone) r.draft = Math.min(1, r.draft + dt / cfg.draftCharge);
  else r.draft = Math.max(0, r.draft - dt / cfg.draftDecay);
  if (r.draft >= 1) {
    r.draft = 0;
    r.boostUntil = Math.max(r.boostUntil, now + cfg.draftBoost);
    return true;
  }
  return false;
}

/* ---------- Dirección ---------- */

/** Giro máximo con agarre (rad/s) a esa velocidad: parado no gira y a tope lo limitan los neumáticos. */
export function turnRate(speed, cfg) {
  return Math.min(1, speed / 7) * Math.min(cfg.turnMax, cfg.lateralGrip / Math.max(speed, 1));
}
