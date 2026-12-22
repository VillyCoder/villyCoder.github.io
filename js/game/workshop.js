// El garaje: un sótano de hormigón con luces en panal, herramientas, ruedas apiladas y un mural.
import { place } from './mesh.js';
import { COLD, M, at, linear, makeStage, shifted } from './stage.js';
import { seededRandom } from './util.js';

export const PARKING_SPOT = 20; // m de recta: el centro de la sala, donde se luce el coche
const [LONG, WIDE, HIGH] = [38, 26, 4.5];
const LIME = '#c8ff2e';
const ORANGE = '#ff6a13';

export function buildWorkshop(track, kit) {
  const random = seededRandom(41);
  const stage = makeStage(kit, random);
  const { ground, asphalt, light, put, poster, panel } = stage;
  const room = place(PARKING_SPOT, 0, 0);
  const spot = (x, y, z, turn = 0) => shifted(room, x, y, z, turn);
  const box = (x, y, z, w, h, d, color, material, turn = 0) => ground.box(spot(x, y, z, turn), w, h, d, color, material);
  const [endX, endZ] = [LONG / 2, WIDE / 2];

  function buildShell() {
    for (let x = -endX; x < endX; x += 2) {
      for (let z = -endZ; z < endZ; z += 2) {
        const corners = [[x, z + 2], [x + 2, z + 2], [x + 2, z], [x, z]];
        asphalt.quad(...corners.map(([a, b]) => at(room, a, 0, b)), '#ffffff', M.asphalt, corners.map(([a, b]) => [b, a + PARKING_SPOT]));
        ground.quad(...corners.reverse().map(([a, b]) => at(room, a, HIGH, b)), '#77756f', M.concrete, corners);
      }
    }
    // paredes con zócalo pintado
    for (const [x, z, w, d] of [[0, -endZ, LONG, 0.3], [0, endZ, LONG, 0.3], [-endX, 0, 0.3, WIDE], [endX, 0, 0.3, WIDE]]) {
      box(x, 0, z, w, HIGH, d, '#a3a19a', M.concrete);
      box(x, 0, z, w + 0.04, 1.1, d + 0.04, '#26282b', M.plaster);
      box(x, 1.1, z, w + 0.05, 0.1, d + 0.05, LIME, M.plaster);
    }
    // vigas y tuberías
    for (let x = -endX + 3; x < endX; x += 6.4) box(x, HIGH - 0.42, 0, 0.5, 0.42, WIDE, '#807e78', M.concrete);
    for (const [z, y, r, color] of [[-9.2, 3.7, 0.13, '#8a2a1c'], [-9.6, 3.78, 0.07, '#8d929c'], [9.4, 3.72, 0.16, '#8d929c']]) {
      const tube = Array.from({ length: 9 }, (_, i) => (i / 8) * Math.PI * 2);
      ground.surface([-endX, endX].map(x => tube.map(a => at(room, x, y + Math.sin(a) * r, z + Math.cos(a) * r))), color, M.zinc);
    }
  }

  function buildPillars() {
    for (const x of [-10.5, -3.5, 3.5, 10.5]) {
      for (const z of [-7.6, 7.6]) {
        box(x, 0, z, 0.8, HIGH, 0.8, '#b2b0a9', M.concrete);
        for (let k = 0; k < 6; k++) box(x, k * 0.2, z, 0.84, 0.2, 0.84, k % 2 ? '#17181a' : '#e8b018', M.plaster);
        const inside = -Math.sign(z);
        box(x, 1.4, z + inside * 0.42, 0.05, 2.5, 0.04, x * inside > 0 ? LIME : ORANGE, M.lamp);
        light(at(room, x, 2.6, z + inside * 0.9), linear(x * inside > 0 ? LIME : ORANGE), 7, { range: 7 });
      }
    }
  }

  /** Techo de tubos led en panal sobre el coche: es lo que dibuja los reflejos en la chapa. */
  function buildHoneycomb() {
    const R = 1.25;
    const seen = new Set();
    for (let column = -3; column <= 3; column++) {
      for (let row = -2; row <= 2; row++) {
        const [cx, cz] = [column * R * 1.5, (row + (Math.abs(column) % 2) / 2) * R * Math.sqrt(3)];
        for (let k = 0; k < 6; k++) {
          const [a, b] = [k, k + 1].map(i => [cx + R * Math.cos((i * Math.PI) / 3), cz + R * Math.sin((i * Math.PI) / 3)]);
          const [mx, mz] = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
          const key = `${mx.toFixed(1)},${mz.toFixed(1)}`;
          if (seen.has(key)) continue;
          seen.add(key);
          box(mx, HIGH - 0.6, mz, R - 0.07, 0.05, 0.07, '#e8f0ff', M.lamp, Math.atan2(b[1] - a[1], b[0] - a[0]));
        }
        if ((column + row) % 2 === 0) light(at(room, cx, HIGH - 0.9, cz), COLD, 9, { range: 13 });
      }
    }
  }

  function buildTools() {
    // bancos y carros de herramientas contra la pared del fondo
    for (const [x, color] of [[-7, '#b3201c'], [-5.2, '#b3201c'], [7.2, '#1d1e21'], [9, '#c8ff2e']]) {
      box(x, 0.12, -endZ + 0.75, 1.6, 0.95, 0.7, color, M.painted);
      box(x, 1.07, -endZ + 0.75, 1.68, 0.05, 0.78, '#2a2b2e', M.rubber);
      for (let k = 0; k < 5; k++) box(x, 0.22 + k * 0.17, -endZ + 1.11, 1.45, 0.02, 0.03, '#d6d8dc', M.zinc);
      for (const s of [-0.65, 0.65]) box(x + s, 0, -endZ + 0.75, 0.14, 0.12, 0.5, '#0e0e10', M.rubber);
    }
    // ruedas apiladas
    for (const [x, z, high] of [[-12.5, -11.4, 4], [-13.4, -11.2, 3], [-12.8, -10.4, 2], [13, 11.2, 4], [12.1, 11.3, 3], [13.6, 10.3, 1], [-3, 11.6, 3]]) {
      for (let k = 0; k < high; k++) {
        ground.lathe(spot(x + (random() - 0.5) * 0.06, k * 0.24, z), [[0.19, 0.22], [0.3, 0.235], [0.335, 0.18], [0.335, 0.05], [0.3, 0], [0.19, 0.01]], 26, '#131315', M.rubber);
      }
    }
    // persiana de salida
    box(endX - 0.2, 0, 0, 0.12, 3.6, 7, '#7e848c', M.sheet);
    box(endX - 0.24, 3.6, 0, 0.5, 0.5, 7.6, '#2a2b2e', M.painted);
    for (const s of [-1, 1]) box(endX - 0.24, 0, s * 3.65, 0.34, 3.7, 0.3, '#e8b018', M.painted);
    put('moto', spot(8.4, 0, 9.6, 2.2), { power: 0 });
    put('vending', spot(-15, 0, endZ - 0.7, Math.PI / -2), { power: 10, sign: 'vending0' });
    put('vending', spot(-13.7, 0, endZ - 0.7, Math.PI / -2), { power: 10, sign: 'vending2' });
    for (const [x, z] of [[14.5, 4.6], [14.8, -4.9], [15.4, -4.2]]) put('cono', spot(x, 0, z));
  }

  function buildSigns() {
    poster(spot(1.2, 0.95, -endZ + 0.2, Math.PI / 2), 5.1, 3.4, 'mural', { isPainted: true });
    poster(spot(3, 0.95, endZ - 0.2, Math.PI / -2), 5.1, 3.4, 'mural', { isPainted: true });
    panel(spot(-6.1, 2.2, -endZ + 0.35, Math.PI / 2), 3.6, 1.35, 'h11', { color: linear(ORANGE), power: 16 });
    panel(spot(8.1, 2.2, -endZ + 0.35, Math.PI / 2), 3.2, 1.2, 'h0', { color: linear('#ff2d78'), power: 14 });
    panel(spot(-endX + 0.35, 1.7, -3), 4.2, 1.6, 'h7', { color: linear('#19e3ff'), power: 16 });
    for (const x of [-12, -2, 6, 13]) for (const z of [-11, 11]) light(at(room, x, 3.9, z), COLD, 30, { range: 12, down: true, halo: 0.5 });
  }

  buildShell();
  buildPillars();
  buildHoneycomb();
  buildTools();
  buildSigns();
  return stage.finish();
}
