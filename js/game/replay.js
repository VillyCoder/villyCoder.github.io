// Repeticiones: una carrera se guarda como la lista de pulsaciones del jugador, comprimida en texto.
// Quien la recibe vuelve a correrla con la misma física: así se ven los fantasmas y se comprueban los récords.
import { CFG, CARS } from './config.js';
import { MAPS } from './tracks.js';
import { buildTrack } from './track.js';
import { createSim } from './sim.js';
import { clamp } from './util.js';

const STEER_STEPS = 4; // posiciones del volante a cada lado
// Un fotograma de margen: al sumar pasos, el reloj puede quedarse a un pelo del límite.
const MAX_FRAMES = Math.round(CFG.timeLimit / CFG.step) + 1;
export const MAX_REPLAY_LENGTH = MAX_FRAMES * 2; // letras; con un mando distinto en cada fotograma, ninguna carrera lo supera

// Cada pareja de letras es un número de 0 a 4095: por debajo de EXTEND, un mando y cuántos fotogramas
// dura (de 1 a RUN); de ahí en adelante, cuántas veces RUN se alarga el mando anterior.
// Todas las letras pueden ir en una dirección web sin escaparse.
const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
const CODES = (STEER_STEPS * 2 + 1) * 24;
const RUN = 18;
const EXTEND = CODES * RUN;
const MAX_EXTENSION = 4096 - EXTEND;
const toPair = n => LETTERS[n >> 6] + LETTERS[n & 63];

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
    encode: () => runs.map(([code, count]) => {
      let text = toPair(code * RUN + ((count - 1) % RUN));
      for (let left = Math.floor((count - 1) / RUN); left > 0; left -= MAX_EXTENSION) {
        text += toPair(EXTEND + Math.min(left, MAX_EXTENSION) - 1);
      }
      return text;
    }).join(''),
  };
}

/** Lista de mandos por fotograma, o null si el texto no es una repetición válida. */
export function decodeReplay(text) {
  if (typeof text !== 'string' || text.length > MAX_REPLAY_LENGTH || !/^([\w-]{2})+$/.test(text)) return null;
  const inputs = [];
  let input = null;
  for (let i = 0; i < text.length; i += 2) {
    const n = LETTERS.indexOf(text[i]) * 64 + LETTERS.indexOf(text[i + 1]);
    if (n < EXTEND) input = unpackInput(Math.floor(n / RUN));
    const count = n < EXTEND ? (n % RUN) + 1 : (n - EXTEND + 1) * RUN;
    if (!input || inputs.length + count > MAX_FRAMES) return null;
    for (let k = 0; k < count; k++) inputs.push(input);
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
 * Cada carrera tiene un solo texto posible: con relleno o escrita de otra forma, una copia pasaría por nueva.
 * Es lo que ejecuta GitHub antes de apuntar un récord.
 */
export function verifyRecord({ map, car, gearbox, isPerfect, replay }) {
  if (typeof map !== 'string' || !Object.hasOwn(MAPS, map) || !CARS.some(c => c.id === car) || !['auto', 'manual'].includes(gearbox)) return null;
  const inputs = decodeReplay(replay);
  if (!inputs) return null;
  const recorder = makeRecorder();
  inputs.forEach(recorder.add);
  if (recorder.encode() !== replay) return null;
  const run = playReplay(buildTrack(MAPS[map]), { car, gearbox, isPerfect: isPerfect === true }, inputs);
  let frames = 0;
  for (; !run.isOver; frames++) run.next();
  if (frames < inputs.length) return null;
  const { finished, finishTime } = run.sim.player;
  return finished ? Number(finishTime.toFixed(3)) : null;
}
