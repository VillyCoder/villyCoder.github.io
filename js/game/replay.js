// Repeticiones: una carrera se guarda como la lista de pulsaciones del jugador, comprimida en texto.
// Quien la recibe vuelve a correrla con la misma física: así se ven los fantasmas y se comprueban los récords.
import { CFG, CARS } from './config.js';
import { MAPS } from './tracks.js';
import { buildTrack } from './track.js';
import { createSim } from './sim.js';
import { clamp } from './util.js';

const STEER_STEPS = 4; // posiciones del volante a cada lado
const MAX_FRAMES = Math.round(CFG.timeLimit / CFG.step);
export const MAX_REPLAY_LENGTH = 6000; // letras; cabe en la dirección de una página

/** Redondea el volante a las posiciones que se guardan. La carrera se corre ya con ese valor. */
export const quantizeSteer = steer => Math.round(clamp(steer, -1, 1) * STEER_STEPS) / STEER_STEPS;

const packInput = ({ steer, brake, handbrake, nitro, shift }) =>
  (Math.round(steer * STEER_STEPS) + STEER_STEPS) * 24 + (shift + 1) * 8 + (brake ? 4 : 0) + (handbrake ? 2 : 0) + (nitro ? 1 : 0);
const unpackInput = code => ({
  steer: Math.floor(code / 24) / STEER_STEPS - 1,
  shift: (Math.floor(code / 8) % 3) - 1,
  brake: Boolean(code & 4),
  handbrake: Boolean(code & 2),
  nitro: Boolean(code & 1),
});

export function makeRecorder() {
  const runs = []; // [código, fotogramas seguidos]
  return {
    add(input) {
      const code = packInput(input);
      const last = runs.at(-1);
      if (last?.[0] === code) last[1]++;
      else runs.push([code, 1]);
    },
    // dos cifras para el código y el resto para cuántas veces: «3c1f-…»
    encode: () => runs.map(([code, count]) => code.toString(36).padStart(2, '0') + count.toString(36)).join('-'),
  };
}

/** Lista de mandos por fotograma, o null si el texto no es una repetición válida. */
export function decodeReplay(text) {
  if (typeof text !== 'string' || text.length > MAX_REPLAY_LENGTH || !/^[0-9a-z]{3,6}(-[0-9a-z]{3,6})*$/.test(text)) return null;
  const inputs = [];
  for (const run of text.split('-')) {
    const code = parseInt(run.slice(0, 2), 36);
    const count = parseInt(run.slice(2), 36);
    if (code >= (STEER_STEPS * 2 + 1) * 24 || (code >> 3) % 3 > 2 || inputs.length + count > MAX_FRAMES) return null;
    const input = unpackInput(code);
    for (let i = 0; i < count; i++) inputs.push(input);
  }
  return inputs;
}

/** Contrarreloj que repite `inputs`: cada llamada a next() avanza un paso. */
export function playReplay(track, { car, gearbox, isPerfect }, inputs) {
  const sim = createSim(track, { playerDef: { car }, gearbox, solo: true });
  if (isPerfect) sim.perfectStart(sim.player);
  let frame = 0;
  return {
    sim,
    next() {
      sim.step(inputs[frame++]);
      sim.events.length = 0;
    },
    get isOver() {
      return frame >= inputs.length || sim.player.finished;
    },
  };
}

/**
 * Vuelve a correr una marca y devuelve su tiempo en segundos, o null si no llega a meta o los datos no valen.
 * Es lo que ejecuta GitHub antes de apuntar un récord.
 */
export function verifyRecord({ map, car, gearbox, isPerfect, replay }) {
  if (!Object.hasOwn(MAPS, map) || !CARS.some(c => c.id === car) || !['auto', 'manual'].includes(gearbox)) return null;
  const inputs = decodeReplay(replay);
  if (!inputs) return null;
  const run = playReplay(buildTrack(MAPS[map]), { car, gearbox, isPerfect: isPerfect === true }, inputs);
  while (!run.isOver) run.next();
  const { finished, finishTime } = run.sim.player;
  return finished ? Number(finishTime.toFixed(3)) : null;
}
