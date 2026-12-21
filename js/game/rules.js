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

/** Objeto de la caja: el que va primero recibe más bugs, el último más cohetes. */
export function rollItem(rank, total, rng = Math.random) {
  const pRocket = total <= 1 ? 0.5 : 0.25 + 0.5 * (rank / (total - 1));
  return rng() < pRocket ? 'rocket' : 'bug';
}

/** Golpe de cohete o bug: trompo y pérdida de velocidad. Ignora si ya está girando. */
export function applyHit(r, now, cfg) {
  if (r.finished || now < r.spinUntil) return false;
  r.spinUntil = now + cfg.spinSeconds;
  r.speed *= cfg.hitSpeedFactor;
  r.boostUntil = 0;
  return true;
}

/** El kart que va justo delante en la clasificación (objetivo del cohete). */
export function racerAhead(racers, r, trackLength) {
  const order = standings(racers, trackLength).filter(x => !x.finished);
  const i = order.indexOf(r);
  return i > 0 ? order[i - 1] : null;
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

export function makeRacer(def, i, cfg) {
  return {
    ...def,
    z: 0,
    lap: 0,
    x: 0,
    speed: 0,
    item: null,
    turbo: 0,
    spinUntil: 0,
    boostUntil: 0,
    finished: false,
    finishTime: null,
    estimated: false,
    skill: 1,
    lane: 0,
    gridIndex: i,
    gear: 1,
    draft: 0,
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

/* ---------- Peligros ---------- */

/** Efecto del peligro del mapa si el kart lo pisa; si no, null. */
export function hazardAt(seg, x, cfg) {
  const h = seg.hazard;
  if (!h || Math.abs(x - h.x) > h.w) return null;
  return cfg.hazards[h.kind];
}
