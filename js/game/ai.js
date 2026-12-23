// Piloto automático: conduce a los rivales (y al jugador en los menús y tras la meta) con los mismos
// mandos y la misma física que una persona. Solo ve lo que hay delante y decide.
import { CFG } from './config.js';
import { turnRate } from './rules.js';
import { atan2, length2 } from './dmath.js';
import { clamp } from './util.js';

const BRAKING = 27; // m/s² con los que cuenta al calcular dónde frenar
const DRIFT_GAIN = 1.3; // cuánto más cierra una curva derrapando que con agarre
const DECISION_SECONDS = 0.15;
const LANES = 13;

/** Velocidad a la que se puede pasar por cada muestra, frenando a tiempo para la siguiente curva. */
export function speedProfile(track) {
  const { samples, step } = track;
  const n = samples.length;
  const point = k => {
    const p = samples[(k + n) % n];
    return [p.x + p.rx * p.line, p.z + p.rz * p.line];
  };
  const speeds = samples.map((_, i) => {
    // curvatura de la trazada, no del centro de la pista
    const [[ax, az], [bx, bz], [cx, cz]] = [point(i - 4), point(i), point(i + 4)];
    const cross = (bx - ax) * (cz - bz) - (bz - az) * (cx - bx);
    const curve = Math.abs(2 * cross) / (length2(bx - ax, bz - az) * length2(cx - bx, cz - bz) * length2(cx - ax, cz - az));
    let speed = CFG.maxSpeed * CFG.nitroFactor;
    while (speed > 12 && curve * speed > turnRate(speed, CFG) * DRIFT_GAIN) speed -= 0.5;
    return speed;
  });
  for (let i = 2 * n - 1; i >= 0; i--) {
    const ahead = speeds[(i + 1) % n];
    speeds[i % n] = Math.min(speeds[i % n], Math.sqrt(ahead * ahead + 2 * BRAKING * step));
  }
  return speeds;
}

/** Elige carril: cerca de la trazada, sin chocar, buscando el rebufo y el hueco para adelantar. */
function chooseLane(r, sim, ideal) {
  const { track, racers, traffic } = sim;
  const edge = track.halfWidth - 1.4;
  let best = ideal;
  let bestCost = Infinity;
  for (let i = -1; i < LANES; i++) {
    const lane = i < 0 ? clamp(ideal, -edge, edge) : -edge + (2 * edge * i) / (LANES - 1);
    let cost = (lane - ideal) * (lane - ideal) * 0.16 + (lane - r.x) * (lane - r.x) * 0.05;
    for (const other of racers) {
      if (other === r) continue;
      const near = width => Math.max(0, 1 - Math.abs(lane - other.x) / width);
      const gap = track.gap(other.z, r.z);
      const closing = r.speed - other.speed;
      if (gap > -4.8 && gap < 7) cost += near(2.7) * 7;
      else if (gap > 0 && gap < 12 + closing * 2.2 && closing > 0.4) cost += near(2.5) * 5;
      else if (gap > 8 && gap < CFG.draftMax && closing < 0.6) cost -= near(2) * 3; // rebufo
      // los menos finos cierran la puerta al que viene por detrás
      else if (gap < -5 && gap > -16 && closing < 0) cost -= near(2) * (1 - (r.precision ?? 1)) * 2.5;
    }
    // un taxi se esquiva desde lejos y con más hueco
    for (const v of traffic) {
      const gap = track.gap(v.z, r.z);
      const reach = (v.length + CFG.carLength) / 2;
      if (gap > -reach - 0.5 && gap < reach + 6 + (r.speed - v.speed) * 2.6) cost += Math.max(0, 1 - Math.abs(lane - v.x) / 3.2) * 70;
    }
    if (cost < bestCost) {
      bestCost = cost;
      best = lane;
    }
  }
  return best;
}

export function makeDriver(sim, speeds, rng) {
  const { track } = sim;
  const here = {};
  const target = {};

  /** Mandos de este instante para el coche `r`. */
  return function drive(r) {
    const { time } = sim;
    const brain = (r.brain ??= { lane: r.x, decideAt: 0, mistake: 0, isBurning: false });
    const precision = r.precision ?? 1;
    const look = 8 + r.speed * 0.4;
    track.sampleAt(r.z, here);
    track.sampleAt(r.z + look, target);
    if (time >= brain.decideAt) {
      brain.decideAt = time + DECISION_SECONDS;
      brain.lane = chooseLane(r, sim, target.line);
      // pequeños fallos de trazada: más grandes cuanto menos fino es el piloto
      brain.mistake += (rng() - 0.5) * (1.05 - precision) * 0.9 - brain.mistake * 0.15;
    }

    const wantedYaw = atan2(brain.lane + brain.mistake - r.x, look) * 1.1;
    const middle = track.nearest(r.z + look * 0.42).curve;
    const wantedRate = middle * r.speed + (wantedYaw - r.yaw) * 3.2;
    const grip = Math.max(turnRate(r.speed, CFG), 0.2);
    const need = wantedRate / grip;

    const isTight = Math.abs(middle * r.speed) > grip * 0.78;
    let handbrake = false;
    let steer = clamp(need, -1, 1);
    if (r.drifting) {
      // cruzado: el volante busca el ángulo que da el giro que hace falta
      const angle = clamp(need / (CFG.driftTurn + CFG.driftSteer), -1, 1) * CFG.driftAngle;
      steer = clamp((angle - r.slip) * 2.6 - r.slipSpeed * 0.3 + angle * 0.8, -1, 1);
    } else if (isTight && Math.abs(need) > 0.95 && r.speed > CFG.driftMinSpeed + 5) handbrake = true;

    const limit = speeds[Math.floor(track.wrap(r.z) / track.step) % speeds.length] * (0.92 + 0.08 * precision) * Math.min(1, r.pace + 0.05);
    const isStraight = Math.abs(middle) < 0.006 && Math.abs(track.nearest(r.z + r.speed).curve) < 0.008;
    // ataca al de delante y se defiende del que se le echa encima en cuanto el nitro prende; solo, lo guarda para salir de las curvas
    const isFighting = sim.racers.some(o => {
      const gap = track.gap(o.z, r.z);
      return o !== r && ((gap > 3 && gap < 45) || (gap < -3 && gap > -16 && o.speed > r.speed));
    });
    if (isStraight && r.isNitroReady && r.nitro > (isFighting ? CFG.nitroMinimum : r.speed < CFG.maxSpeed * 0.8 ? 0.35 : 0.6)) brain.isBurning = true;
    if (Math.abs(middle) > 0.012 || r.speed > limit || !r.isNitroReady) brain.isBurning = false;
    return { steer, handbrake, gas: r.speed < limit, brake: r.speed > limit + 1.5, nitro: brain.isBurning };
  };
}
