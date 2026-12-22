// Lo que comparten la ciudad y el garaje: colocar piezas modeladas, luces, rótulos y mallas propias, y entregarlo
// todo agrupado como lo espera el motor.
import { makeMesh, place, transform } from './mesh.js';
import { clamp, toRgb } from './util.js';

/** Materiales que entiende el sombreador del mundo (ver glsl/world.js y herramientas/ciudad.py). */
export const M = {
  concrete: 0, brick: 1, stone: 2, plaster: 3, tile: 4, wood: 5, painted: 6, zinc: 7, sheet: 8, lamp: 10,
  asphalt: 14, pavement: 15, earth: 16, water: 20, rubber: 21, cobble: 24, grass: 25, poster: 26,
};
export const INSTANCE_FLOATS = 12; // posición y rumbo, tinte y semilla, rótulo, ventanas encendidas y altura
const CELL = 48; // m: casillas en que se agrupan las copias

export const WARM = [1, 0.62, 0.3];
export const SODIUM = [1, 0.5, 0.18];
export const COLD = [0.78, 0.9, 1];
export const WHITE = [1, 1, 1];
export const linear = hex => toRgb(hex).map(v => (v / 255) ** 2);
export const at = (m, x, y, z) => transform(m, [x, y, z]);
const headingOf = m => Math.atan2(m[2], m[0]);
/** Mueve una matriz sobre sus propios ejes y la gira. */
export const shifted = (m, x, y, z, turn = 0) => place(...at(m, x, y, z), { heading: headingOf(m) + turn });

/**
 * `kit` da acceso a las piezas: `data` (luces de cada una), `has(nombre)`, `regions` (recortes del atlas de rótulos)
 * y `signOf(rótulo)` (su número).
 */
export function makeStage(kit, random) {
  const ground = makeMesh();
  const asphalt = makeMesh();
  const lights = []; // { p, color, range, down }
  const halos = []; // puntos de luz con resplandor propio: { p, color, size }
  const cells = new Map();

  function light(p, color, power, { range = clamp(Math.sqrt(power) * 2.6, 5, 42), down = false, halo = 0 } = {}) {
    lights.push({ p, color: color.map(v => v * power), range, down });
    if (halo) halos.push({ p, color, size: halo });
  }
  /** Pone una copia de una pieza en `m`, con sus propias luces. */
  function put(name, m, { tint = WHITE, sign = null, lit = 0.4, stretch = 1, power = 1, seed = random() } = {}) {
    if (!kit.has(name)) return false;
    const [x, y, z] = [m[12], m[13], m[14]];
    const key = `${Math.floor(x / CELL)},${Math.floor(z / CELL)}`;
    if (!cells.has(key)) cells.set(key, new Map());
    const groups = cells.get(key);
    if (!groups.has(name)) groups.set(name, []);
    groups.get(name).push(x, y, z, headingOf(m), ...tint, seed, sign ? kit.signOf(sign) : 0, lit, stretch, 0);
    for (const [p, color, strength] of power ? kit.data[name]?.luces ?? [] : []) {
      const isLamp = strength > 1.5 && p[1] > 3;
      light(at(m, p[0], p[1] * stretch, p[2]), color, strength * power, { down: isLamp, halo: isLamp ? 0.8 : 0 });
    }
    return true;
  }
  /** Imagen del atlas de w × h; +x es hacia donde mira. `isPainted`: pintura en la pared, sin luz propia. */
  function poster(m, w, h, sign, { isPainted = false } = {}) {
    const [u0, v0, u1, v1] = kit.regions[sign];
    const p = (y, z) => at(m, 0.01, y, z);
    ground.quad(p(0, w / 2), p(0, -w / 2), p(h, -w / 2), p(h, w / 2), [Math.floor(random() * 255), isPainted ? 255 : 0, 0], M.poster, [[u0, v1], [u1, v1], [u1, v0], [u0, v0]]);
  }
  /** Rótulo luminoso con su caja. Con `isDouble`, por las dos caras. */
  function panel(m, w, h, sign, { isDouble = false, color = null, power = 0 } = {}) {
    ground.box(shifted(m, isDouble ? 0 : -0.1, -0.06, 0), isDouble ? 0.24 : 0.18, h + 0.12, w + 0.12, '#1c1c20', M.painted);
    poster(shifted(m, isDouble ? 0.125 : 0, 0, 0), w, h, sign);
    if (isDouble) poster(shifted(m, -0.125, 0, 0, Math.PI), w, h, sign);
    if (color) light(at(m, isDouble ? 0 : 1.2, h * 0.5, 0), color, power, { range: clamp(Math.sqrt(power) * 3, 6, 26) });
  }

  /** Casilla de copias con su esfera envolvente. */
  function packCell(groupsOf) {
    const groups = [...groupsOf].map(([name, items]) => ({ name, items: new Float32Array(items) }));
    const [low, high] = [[1e9, 1e9, 1e9], [-1e9, -1e9, -1e9]];
    for (const { items } of groups) {
      for (let i = 0; i < items.length; i += INSTANCE_FLOATS) {
        for (let axis = 0; axis < 3; axis++) {
          low[axis] = Math.min(low[axis], items[i + axis]);
          high[axis] = Math.max(high[axis], items[i + axis]);
        }
      }
    }
    const center = low.map((v, axis) => (v + high[axis]) / 2);
    const tallest = Math.max(...groups.map(({ name }) => kit.data[name]?.radio ?? 5));
    return { groups, center, radius: Math.hypot(...high.map((v, axis) => v - center[axis])) + tallest };
  }
  const finish = () => ({ ground: ground.build(), asphalt: asphalt.build(), lights, halos, cells: [...cells.values()].map(packCell) });

  return { ground, asphalt, halos, light, put, poster, panel, finish };
}
