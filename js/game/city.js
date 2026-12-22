// Construye el mundo de un circuito a partir de su trazado: asfalto, vallas y lo que rodea a cada zona
// (calles de neón, autopista elevada, túnel, puente, bosque, santuario y muelles) con sus luces fijas.
import { makeMesh, place, transform } from './mesh.js';
import { clamp, lerp, seededRandom, shade, smoothstep, toRgb } from './util.js';

/** Materiales que entiende el sombreador del mundo (ver shaders.js). */
const M = { matte: 0, facade: 1, sign: 2, neon: 3, metal: 4, leaves: 5, earth: 6, water: 7, tile: 8 };

const WARM = [1, 0.66, 0.34];
const SODIUM = [1, 0.46, 0.13];
const COLD = [0.68, 0.86, 1];
const LIGHT_CELL = 24; // m: rejilla para buscar rápido las luces cercanas
const WALLS = ['#3c3a48', '#4a4248', '#33404a', '#504a42', '#2f3440', '#46505a', '#5a4c4c'];

export function buildCity(track, regions) {
  const { map, samples, length, step, halfWidth } = track;
  const random = seededRandom(97);
  const between = (min, max) => min + random() * (max - min);
  const pick = list => list[Math.floor(random() * list.length)];
  const world = makeMesh();
  const asphalt = makeMesh();
  const lights = []; // { p, color, range }
  const halos = []; // puntos de luz con resplandor propio: { p, color, size }
  const hasFlatGround = map.ground !== undefined;

  /* ---------- Colocar cosas ---------- */
  const across = (s, x, lift = 0) => [s.x + s.rx * x, s.y - x * s.bank + lift, s.z + s.rz * x];
  const at = (m, x, y, z) => transform(m, [x, y, z]);
  /** Matriz al lado de la pista: +x local sigue la marcha y +z apunta a la derecha. */
  function beside(z, x, lift = 0, options = {}) {
    const s = track.sampleAt(z, {});
    const [px, py, pz] = across(s, x, lift);
    return place(px, py, pz, { ...options, heading: s.heading + (options.heading ?? 0) });
  }
  function light(p, color, power, range, halo = 0) {
    lights.push({ p, color: color.map(v => v * power), range });
    if (halo) halos.push({ p, color, size: halo });
  }
  const neonColor = hex => toRgb(hex).map(v => (v / 255) ** 2);
  const distanceToTrack = (x, z) => {
    let best = Infinity;
    for (let i = 0; i < samples.length; i += 2) best = Math.min(best, (samples[i].x - x) ** 2 + (samples[i].z - z) ** 2);
    return Math.sqrt(best);
  };

  /** Panel del atlas de w × h que mira hacia -x local (a quien llega); con `both`, por las dos caras. */
  function panel(m, w, h, region, { both = false, id = Math.floor(random() * 255), glow = 110 } = {}) {
    const [u0, v0, u1, v1] = regions[region];
    const p = (y, z, x = 0) => at(m, x, y, z);
    const color = [id, glow, 0]; // el rojo elige cuáles parpadean y el verde es el brillo
    world.quad(p(0, -w / 2), p(0, w / 2), p(h, w / 2), p(h, -w / 2), color, M.sign, [[u0, v1], [u1, v1], [u1, v0], [u0, v0]]);
    if (both) world.quad(p(0, w / 2, 0.24), p(0, -w / 2, 0.24), p(h, -w / 2, 0.24), p(h, w / 2, 0.24), color, M.sign, [[u0, v1], [u1, v1], [u1, v0], [u0, v0]]);
  }

  /* ---------- Asfalto, aceras y vallas ---------- */
  const zoneOf = i => track.zoneAt(i * step);
  const ROAD_COLUMNS = 10;

  /** Banda a lo largo de un tramo entre dos puntos [x, altura]. */
  function strip(s, t, left, right, color, material, i = 0) {
    const w = Math.hypot(right[0] - left[0], right[1] - left[1]);
    const [z0, z1] = [i * step, (i + 1) * step];
    world.quad(across(s, ...left), across(s, ...right), across(t, ...right), across(t, ...left), color, material, [[z0, 0], [z0, w], [z1, w], [z1, 0]]);
  }
  /** La misma banda en los dos lados de la pista; `from` es el borde interior. */
  function bothSides(s, t, from, to, color, material, i) {
    strip(s, t, from, to, color, material, i);
    strip(s, t, [-to[0], to[1]], [-from[0], from[1]], color, material, i);
  }

  function buildRoad() {
    const n = samples.length;
    samples.forEach((s, i) => {
      const t = samples[(i + 1) % n];
      const [z0, z1] = [i * step, (i + 1) * step];
      for (let k = 0; k < ROAD_COLUMNS; k++) {
        const [a, b] = [k, k + 1].map(c => lerp(-halfWidth - 0.6, halfWidth + 0.6, c / ROAD_COLUMNS));
        asphalt.quad(across(s, a), across(s, b), across(t, b), across(t, a), '#808080', 0, [[a, z0], [b, z0], [b, z1], [a, z1]]);
      }
      const zone = zoneOf(i);
      const edge = halfWidth + 0.55;
      if (zone === 'street' || zone === 'arcade' || zone === 'market') {
        // bordillo, valla baja de tubo y acera
        bothSides(s, t, [edge, -0.05], [edge, 0.16], '#77777f', M.matte, i);
        bothSides(s, t, [edge, 0.16], [edge + 6.5, 0.2], '#4b4a55', M.matte, i);
        for (const y of [0.5, 0.86]) bothSides(s, t, [edge + 0.16, 0.16 + y], [edge + 0.16, 0.24 + y], '#d8dbe2', M.metal, i);
      } else if (zone === 'highway' || zone === 'bridge') {
        const wall = i % 40 < 20 ? '#83858c' : '#7b7d85';
        bothSides(s, t, [edge, -0.05], [edge + 0.1, 0.95], wall, M.matte, i);
        bothSides(s, t, [edge + 0.1, 0.95], [edge + 0.42, 0.95], '#8d8f96', M.matte, i);
        bothSides(s, t, [edge + 0.42, 0.95], [edge + 0.42, -1.7], '#5c5e66', M.matte, i);
        // línea de reflectores
        if (i % 6 === 0) bothSides(s, t, [edge + 0.02, 0.62], [edge + 0.03, 0.7], i % 12 ? '#ff7a1a' : '#f4f7ff', M.neon, i);
        // bajo del tablero
        strip(s, t, [edge + 0.42, -1.7], [-edge - 0.42, -1.7], '#3a3b42', M.matte, i);
      } else if (zone === 'tunnel') {
        bothSides(s, t, [edge, -0.05], [edge, 1], '#8a8c90', M.matte, i);
        bothSides(s, t, [edge, 1], [edge + 0.35, 3.9], '#c9c4b2', M.tile, i);
        bothSides(s, t, [edge + 0.35, 3.9], [edge - 1.6, 6.1], '#55565c', M.matte, i);
        strip(s, t, [edge - 1.6, 6.1], [-edge + 1.6, 6.1], '#3f4046', M.matte, i);
        bothSides(s, t, [edge + 0.02, 1.02], [edge + 0.04, 1.1], '#ff9a2a', M.neon, i);
      } else if (zone === 'docks' || zone === 'cranes' || zone === 'warehouse') {
        bothSides(s, t, [edge, -0.05], [edge + 0.12, 0.78], Math.floor(i / 2) % 2 ? '#c9a21a' : '#1d1d22', M.matte, i);
        bothSides(s, t, [edge + 0.12, 0.78], [edge + 0.4, 0.78], '#9a9aa0', M.matte, i);
        bothSides(s, t, [edge + 0.4, 0.78], [edge + 0.5, -0.1], '#6b6b72', M.matte, i);
      } else {
        // montaña: arcén y quitamiedos metálico
        bothSides(s, t, [edge, -0.02], [edge + 1.6, -0.08], '#3d3b36', M.earth, i);
        bothSides(s, t, [edge + 0.1, 0.42], [edge + 0.04, 0.6], '#c3c9d2', M.metal, i);
        bothSides(s, t, [edge + 0.04, 0.6], [edge + 0.1, 0.78], '#dfe4ec', M.metal, i);
        if (i % 2 === 0) for (const side of [-1, 1]) world.box(beside(i * step, side * (edge + 0.22), -0.1), 0.1, 0.9, 0.1, '#8a8f98', M.metal);
        if (i % 4 === 0) for (const side of [-1, 1]) world.box(beside(i * step, side * (edge + 0.1), 0.8), 0.06, 0.1, 0.1, side > 0 ? '#ff5a1a' : '#f4f7ff', M.neon);
      }
    });
  }

  /* ---------- Farolas y luces de zona ---------- */
  function streetLamp(z, side, { color = WARM, reach = 2.4, height = 7.2, power = 13, range = 17 } = {}) {
    const m = beside(z, side * (halfWidth + 1.3), 0.1);
    world.cylinder(m, 0.11, 0.07, height, 6, '#3a3d46', M.metal);
    const arm = at(m, 0, height, 0);
    const s = track.nearest(z);
    world.box(place(...at(m, 0, height, (-side * reach) / 2), { heading: s.heading }), 0.1, 0.1, reach, '#3a3d46', M.metal);
    const head = place(arm[0] - s.rx * side * reach, arm[1] - 0.06, arm[2] - s.rz * side * reach, { heading: s.heading });
    world.box(head, 0.36, 0.12, 0.9, '#2a2c33', M.metal);
    const g = (x, zz) => at(head, x, -0.02, zz);
    const hex = color.map(v => Math.min(255, Math.sqrt(v) * 255));
    world.quad(g(-0.15, 0.4), g(-0.15, -0.4), g(0.15, -0.4), g(0.15, 0.4), hex, M.neon);
    light(at(head, 0, -0.4, 0), color, power, range, 1.1);
  }
  function buildLamps() {
    for (let z = 12, i = 0; z < length; z += 25, i++) {
      const zone = track.zoneAt(z);
      const side = i % 2 ? 1 : -1;
      if (zone === 'street') streetLamp(z, side, { color: i % 5 === 0 ? COLD : WARM });
      else if (zone === 'highway') streetLamp(z, side, { color: SODIUM, height: 9.5, reach: 3.2, power: 62, range: 27 });
      else if (zone === 'bridge') streetLamp(z, side, { color: COLD, height: 8.5, reach: 2.6, power: 44, range: 25 });
      else if (zone === 'docks' || zone === 'cranes' || zone === 'warehouse') streetLamp(z, side, { color: i % 3 ? SODIUM : COLD, height: 10, reach: 3, power: 64, range: 28 });
      else if (zone === 'forest' && i % 3 === 0) streetLamp(z, side, { color: COLD, height: 6, power: 26, range: 20 });
      else if (zone === 'village') streetLamp(z, side, { color: WARM, height: 5.4, power: 20, range: 18 });
    }
    // túnel: dos filas de lámparas de sodio en el techo
    for (let z = 0; z < length; z += 8) {
      if (track.zoneAt(z) !== 'tunnel') continue;
      for (const side of [-1, 1]) {
        const m = beside(z, side * halfWidth * 0.55, 5.95);
        const g = (x, zz) => at(m, x, 0, zz);
        world.quad(g(-1.1, 0.16), g(-1.1, -0.16), g(1.1, -0.16), g(1.1, 0.16), '#ffb04a', M.neon);
        light(at(m, 0, -0.5, 0), SODIUM, 11, 13, 0.7);
      }
    }
  }

  /* ---------- Calle ---------- */
  let buildingId = 0;
  /**
   * Edificio con la fachada a la calle. En `m` el frente mira a -z si `side` es 1 (la calle queda a la izquierda).
   * Los bajos se parten en trozos para que recojan bien la luz de los neones.
   */
  function building(m, side, w, h, d, { shop = false, wall = pick(WALLS) } = {}) {
    const front = (-side * d) / 2;
    const u = ++buildingId * 500;
    const pieces = Math.max(1, Math.round(w / 4));
    const levels = [4.2, 8, 13, h].filter((y, i, all) => y <= h && all.indexOf(y) === i);
    if (levels.at(-1) !== h) levels.push(h);
    const face = (ax, az, bx, bz, y0, y1, material, uvs, color = wall) =>
      world.quad(at(m, ax, y0, az), at(m, bx, y0, bz), at(m, bx, y1, bz), at(m, ax, y1, az), color, material, uvs);
    for (let k = 0; k < pieces; k++) {
      // visto desde la calle, de izquierda a derecha
      const [xa, xb] = [k / pieces, (k + 1) / pieces].map(t => side * w * (0.5 - t));
      let y0 = shop ? 4.2 : 0;
      if (shop) {
        // una de cada tres piezas es muro o portal; el resto, el local
        const [u0, v0, u1, v1] = regions[`shop${(buildingId * 7 + (k > 2 ? 1 : 0)) % 4}`];
        const [ua, ub] = [lerp(u0, u1, (k % 2) / 2), lerp(u0, u1, (k % 2) / 2 + 0.5)];
        if (k % 3 === 2) face(xa, front, xb, front, 0, 3.3, M.matte, null, shade(wall, -0.45));
        else face(xa, front, xb, front, 0.1, 3.3, M.sign, [[ua, v1], [ub, v1], [ub, v0], [ua, v0]], [20, 46, 0]);
        face(xa, front, xb, front, 3.3, 4.2, M.matte, null, shade(wall, -0.3));
      }
      for (const y1 of levels) {
        if (y1 <= y0) continue;
        face(xa, front, xb, front, y0, y1, M.facade, [[u + xa * -side, y0], [u + xb * -side, y0], [u + xb * -side, y1], [u + xa * -side, y1]]);
        y0 = y1;
      }
    }
    // costados, trasera y azotea
    for (const end of [-1, 1]) {
      const [za, zb] = end > 0 ? [d / 2, -d / 2] : [-d / 2, d / 2];
      face((end * w) / 2, za, (end * w) / 2, zb, 0, h, M.facade, [[u + 100, 0], [u + 100 + d, 0], [u + 100 + d, h], [u + 100, h]]);
    }
    face((side * -w) / 2, -front, (side * w) / 2, -front, 0, h, M.facade, [[u + 200, 0], [u + 200 + w, 0], [u + 200 + w, h], [u + 200, h]]);
    world.box(place(...at(m, 0, h, 0), { heading: headingOf(m) }), w + 0.3, 0.7, d + 0.3, shade(wall, -0.2), M.matte);
    for (let k = 0; k < 2; k++) world.box(place(...at(m, between(-w / 3, w / 3), h + 0.7, between(-d / 3, d / 3)), { heading: headingOf(m) }), between(1.2, 3), between(1, 2.6), between(1.2, 3), '#4a4d55', M.metal);
    if (h > 34) {
      const top = at(m, 0, h + 0.7, 0);
      world.cylinder(place(...top), 0.16, 0.05, 9, 5, '#8a8d95', M.metal);
      halos.push({ p: [top[0], top[1] + 9, top[2]], color: [1, 0.05, 0.04], size: 1.6 });
    }
  }
  const headingOf = m => Math.atan2(m[2], m[0]);

  /** Rótulo vertical en saliente, perpendicular a la fachada, para leerlo al llegar. */
  function hangingSign(m, front, side, x, y, i) {
    const [w, h] = [1.25, 5];
    const s = place(...at(m, x, y, front - side * (w / 2 + 0.25)), { heading: headingOf(m) });
    world.box(place(...at(s, 0.12, 0, 0), { heading: headingOf(m) }), 0.22, h, w + 0.08, '#15151b', M.metal);
    panel(s, w, h, `v${i % 16}`, { both: true, glow: i % 3 ? 130 : 78 });
    const color = neonColor(['#ff2d78', '#19e3ff', '#ffd23a', '#7bff4a', '#ff7a1a', '#b06bff', '#f4f7ff', '#ff3a3a'][(i % 16) % 8]);
    light(at(s, -1.2, h / 2 - 1, -side * 0.8), color, 4.6, 11, 1.9);
  }
  /** Rótulo pegado a la fachada, que mira a la calle. */
  function wallSign(m, front, side, x, y, w, h, region, color, power = 6) {
    const s = place(...at(m, x, y, front - side * 0.22), { heading: headingOf(m) + (side * Math.PI) / 2 });
    world.box(place(...at(s, 0.1, 0, 0), { heading: headingOf(s) }), 0.16, h, w + 0.1, '#15151b', M.metal);
    panel(s, w, h, region, { glow: region.startsWith('screen') ? 80 : 120 });
    light(at(s, -1.8, h / 2, 0), color, power, 13, 0);
  }

  function buildStreet() {
    for (const side of [-1, 1]) {
      for (let z = 6; z < length - 4; ) {
        const w = between(10, 19);
        const zone = track.zoneAt(z + w / 2);
        const isDense = zone === 'arcade' || zone === 'market';
        if (zone !== 'street' && !isDense) {
          z += w;
          continue;
        }
        const middle = z + w / 2;
        z += w + (random() < 0.12 ? between(3, 7) : 0.4);
        const s = track.nearest(middle);
        // por dentro de las curvas no cabe: dos fachadas se cruzarían
        const isInside = s.curve * side > 0.012;
        const d = between(10, 15);
        const x = side * (halfWidth + 7 + d / 2);
        const m = beside(middle, x, 0.18);
        if (isInside && Math.abs(s.curve) > 0.02) continue;
        if (distanceToTrack(m[12], m[14]) < halfWidth + 5.5 + d / 2) continue;
        const h = isDense ? between(13, 30) : random() < 0.22 ? between(36, 62) : between(14, 34);
        const front = (-side * d) / 2;
        building(m, side, w, h, d, { shop: true });
        light(at(m, 0, 2, front - side * 2.6), [COLD, WARM, [1, 0.35, 0.6], [0.45, 1, 0.9]][(buildingId + 0) % 4], isDense ? 5.5 : 3.4, 12);
        const signs = isDense ? 3 : random() < 0.75 ? 2 : 1;
        for (let k = 0; k < signs; k++) hangingSign(m, front, side, lerp(-w * 0.4, w * 0.4, (k + 0.5) / signs), between(4.6, 8.5), Math.floor(random() * 16));
        if (random() < (isDense ? 0.9 : 0.5)) {
          const i = Math.floor(random() * 12);
          wallSign(m, front, side, between(-2, 2), between(4.4, 5.2) + (h > 20 ? between(0, 6) : 0), Math.min(w - 2, 8), 3, `h${i}`, neonColor(['#19e3ff', '#7bff4a', '#ff2d78', '#ffd23a'][i % 4]));
        }
        if (h > 24 && random() < 0.35) wallSign(m, front, side, 0, between(12, 16), Math.min(w - 1.5, 13), 7.2, `screen${Math.floor(random() * 3)}`, neonColor(['#ff2d78', '#19e3ff', '#7b3cff'][buildingId % 3]), 12);
        // tubos de neón de esquina
        if (random() < 0.4) {
          const color = pick(['#ff2d78', '#19e3ff', '#7b3cff', '#7bff4a']);
          for (const end of [-1, 1]) world.box(place(...at(m, end * (w / 2 - 0.15), 4.4, front - side * 0.12), { heading: headingOf(m) }), 0.09, h - 5, 0.09, color, M.neon);
        }
        for (let k = 0; k < 2; k++) if (random() < 0.4) vending(middle + between(-w / 2, w / 2), side);
      }
    }
    overStreet();
  }
  function vending(z, side) {
    const m = beside(z, side * (halfWidth + 6.3), 0.2, { heading: (side * Math.PI) / 2 });
    world.box(place(...at(m, 0.42, 0, 0), { heading: headingOf(m) }), 0.8, 1.95, 1.1, '#2a2a33', M.metal);
    panel(m, 1.06, 1.9, `vending${Math.floor(random() * 4)}`, { glow: 70 });
    light(at(m, -0.9, 1.2, 0), COLD, 1.5, 6);
  }
  /** Cables, farolillos y arcos que cruzan la calle. */
  function overStreet() {
    for (let z = 20; z < length; z += 9) {
      const zone = track.zoneAt(z);
      const reach = halfWidth + 6.8;
      if (zone === 'street' && random() < 0.55) {
        for (let k = 0; k < 3; k++) cable(z + between(-2, 2), z + between(-3, 3), reach, between(7, 11), 1.1);
      } else if (zone === 'market') {
        cable(z, z, reach, 6.6, 0.8);
        for (let k = -4; k <= 4; k++) {
          const t = k / 4.6;
          const m = beside(z, t * reach, 6.6 - 0.8 * (1 - t * t) - 0.75);
          world.lathe(m, [[0.1, 0.72], [0.3, 0.6], [0.36, 0.36], [0.3, 0.12], [0.1, 0]], 8, shade('#ff4a24', -0.5), M.neon);
          if (k % 2 === 0) light(at(m, 0, -0.2, 0), [1, 0.2, 0.08], 2.2, 9);
        }
      } else if (zone === 'arcade' && Math.floor(z / 9) % 3 === 0) {
        // pórtico de neón que cambia de color
        const color = ['#ff2d78', '#19e3ff', '#b06bff', '#ffd23a'][Math.floor(z / 27) % 4];
        const s = track.nearest(z);
        for (const side of [-1, 1]) world.box(beside(z, side * (halfWidth + 1), 0.1), 0.35, 7.6, 0.35, '#1b1b24', M.metal);
        world.box(beside(z, 0, 7.5), 0.4, 0.5, halfWidth * 2 + 2.4, '#1b1b24', M.metal);
        world.box(beside(z - 0.26, 0, 7.42), 0.1, 0.1, halfWidth * 2 + 1.8, color, M.neon);
        for (const side of [-1, 1]) world.box(beside(z - 0.22, side * (halfWidth + 0.8), 0.4), 0.08, 7, 0.08, color, M.neon);
        for (const x of [-4, 0, 4]) light([s.x + s.rx * x, s.y + 6.6, s.z + s.rz * x], neonColor(color), 4.5, 11, 0);
        panel(beside(z - 0.3, 0, 8), 7, 2.6, `h${Math.floor(random() * 12)}`);
      }
    }
  }
  function cable(z0, z1, reach, y, sag) {
    const points = Array.from({ length: 9 }, (_, i) => {
      const t = i / 4 - 1;
      const m = beside(lerp(z0, z1, i / 8), t * reach, y - sag * (1 - t * t));
      return [m[12], m[13], m[14]];
    });
    for (let i = 0; i < 8; i++) {
      const [a, b] = [points[i], points[i + 1]];
      const up = p => [p[0], p[1] + 0.05, p[2]];
      world.quad(a, b, up(b), up(a), '#0c0c10', M.matte);
      world.quad(b, a, up(a), up(b), '#0c0c10', M.matte);
    }
  }

  /* ---------- Autopista ---------- */
  function buildHighway() {
    // pilares del tablero
    for (let z = 10; z < length; z += 30) {
      const zone = track.zoneAt(z);
      if (zone !== 'highway' && zone !== 'tunnel') continue;
      const s = track.nearest(z);
      const h = s.y - 1.7 - map.ground;
      const m = place(s.x, map.ground, s.z, { heading: s.heading });
      // el pilar no puede caer sobre la calzada que pasa por debajo
      const blocks = samples.some(o => o.y < s.y - 5 && (o.x - s.x) ** 2 + (o.z - s.z) ** 2 < 190);
      if (h < 3 || blocks) continue;
      world.box(m, 2.2, h - 1.4, 3.4, '#6a6c74', M.matte);
      world.box(place(s.x, map.ground + h - 1.4, s.z, { heading: s.heading }), 2.6, 1.4, halfWidth * 1.7, '#73757d', M.matte);
    }
    // pórticos con señales
    for (let z = 60; z < length; z += 210) {
      if (track.zoneAt(z) !== 'highway') continue;
      for (const side of [-1, 1]) world.box(beside(z, side * (halfWidth + 1), 0), 0.4, 7.4, 0.4, '#8d929c', M.metal);
      world.box(beside(z, 0, 7), 0.4, 0.4, halfWidth * 2 + 2.4, '#8d929c', M.metal);
      panel(beside(z - 0.3, -2.8, 6), 8, 3.2, 'highway', { id: 3 });
      light(at(beside(z - 0.3, -2.8, 7), -3, 0, 0), [0.4, 1, 0.75], 3, 12);
    }
    // pantallas antirruido con neón, a ratos
    for (let z = 0; z < length; z += 4) {
      if (track.zoneAt(z) !== 'highway' || Math.floor(z / 130) % 3 !== 1) continue;
      for (const side of [-1, 1]) {
        const [a, b] = [beside(z, side * (halfWidth + 0.9), 0.95), beside(z + 4, side * (halfWidth + 0.9), 0.95)];
        const q = [at(a, 0, 0, 0), at(b, 0, 0, 0), at(b, 0, 2.5, side * 0.5), at(a, 0, 2.5, side * 0.5)];
        world.quad(...(side > 0 ? q : [...q].reverse()), '#39424f', M.tile, [[0, 0], [4, 0], [4, 2.5], [0, 2.5]]);
      }
    }
    // la ciudad que pasa por debajo
    const bounds = boundsOf(150);
    for (let k = 0; k < 330; k++) {
      const [x, z] = [between(bounds[0], bounds[2]), between(bounds[1], bounds[3])];
      const away = distanceToTrack(x, z);
      if (away < 24 || isOverWater(x, z)) continue;
      const h = away < 45 ? between(9, 34) : between(16, 90) * (random() < 0.3 ? 1.35 : 0.8);
      const m = place(x, map.ground, z, { heading: Math.round(random() * 4) * 1.5708 + 0.3 });
      const [w, d] = [between(14, 26), between(12, 22)];
      building(m, 1, w, h, d);
      if (away < 75 && h > 16) {
        // rótulos en azoteas, orientados al tramo más cercano
        const near = samples.reduce((a, b) => ((b.x - x) ** 2 + (b.z - z) ** 2 < (a.x - x) ** 2 + (a.z - z) ** 2 ? b : a));
        const toward = Math.atan2(near.z - z, near.x - x);
        const s = place(x + Math.cos(toward) * 5, map.ground + h + 1, z + Math.sin(toward) * 5, { heading: toward + Math.PI });
        const i = Math.floor(random() * 12);
        if (random() < 0.8) {
          panel(s, 13, 4.9, `h${i}`);
          light(at(s, -3, 2.4, 0), neonColor(['#19e3ff', '#7bff4a', '#ff2d78', '#ffd23a'][i % 4]), 10, 24, 0);
        }
      }
    }
  }
  function boundsOf(margin) {
    const xs = samples.map(s => s.x);
    const zs = samples.map(s => s.z);
    return [Math.min(...xs) - margin, Math.min(...zs) - margin, Math.max(...xs) + margin, Math.max(...zs) + margin];
  }
  const bridgeSamples = samples.filter((_, i) => zoneOf(i) === 'bridge');
  const isOverWater = (x, z) => bridgeSamples.some(s => (s.x - x) ** 2 + (s.z - z) ** 2 < 95 ** 2);

  /** Puente colgante: dos torres, cables principales y tirantes con bombillas. */
  function buildBridge() {
    if (!bridgeSamples.length) return;
    const start = samples.indexOf(bridgeSamples[0]) * step;
    const span = bridgeSamples.length * step;
    const towers = [0.2, 0.8].map(t => start + span * t);
    const [low, high] = [2.2, 34];
    const cableY = z => {
      const t = (z - start) / span;
      if (t < 0.2) return lerp(low, high, (t / 0.2) ** 1.4);
      if (t > 0.8) return lerp(low, high, ((1 - t) / 0.2) ** 1.4);
      const u = (t - 0.5) / 0.3;
      return lerp(4, high, u * u);
    };
    for (const z of towers) {
      for (const side of [-1, 1]) {
        world.box(beside(z, side * (halfWidth + 2.2), -24), 2.4, 60, 1.9, '#c9ced8', M.metal);
        for (let y = 4; y < 34; y += 6) light(at(beside(z, side * (halfWidth + 0.6), y), -2.4, 0, 0), [0.35, 0.6, 1], 5, 12);
      }
      for (const y of [12, 23, 33]) world.box(beside(z, 0, y), 1.8, 1.8, halfWidth * 2 + 4.6, '#c9ced8', M.metal);
      const s = track.nearest(z);
      halos.push({ p: [s.x, s.y + 37, s.z], color: [1, 0.06, 0.04], size: 2.6 });
    }
    for (const side of [-1, 1]) {
      const x = side * (halfWidth + 1.5);
      for (let z = start; z < start + span; z += 6) {
        const [a, b] = [z, Math.min(z + 6, start + span)].map(v => {
          const m = beside(v, x, cableY(v));
          return [m[12], m[13], m[14]];
        });
        const up = p => [p[0], p[1] + 0.3, p[2]];
        world.quad(a, b, up(b), up(a), '#d8dde8', M.metal);
        world.quad(b, a, up(a), up(b), '#d8dde8', M.metal);
        world.box(beside(z, x, 0.6), 0.07, Math.max(0.1, cableY(z) - 0.6), 0.07, '#aab0bc', M.metal);
        halos.push({ p: up(a), color: [0.75, 0.88, 1], size: 0.55 });
      }
    }
  }

  /* ---------- Montaña ---------- */
  function groundHeight(x, z) {
    let nearest = Infinity;
    let weights = 0;
    let height = 0;
    for (let i = 0; i < samples.length; i += 2) {
      const s = samples[i];
      const [dx, dz] = [x - s.x, z - s.z];
      const d2 = dx * dx + dz * dz + 0.5;
      nearest = Math.min(nearest, d2);
      const weight = 1 / (d2 * d2 * d2);
      const lateral = clamp(dx * s.rx + dz * s.rz, -halfWidth - 2, halfWidth + 2);
      weights += weight;
      height += weight * (s.y - lateral * s.bank);
    }
    const away = smoothstep(halfWidth + 4, 60, Math.sqrt(nearest));
    const hills = 13 * Math.sin(x * 0.019 + 1) * Math.cos(z * 0.016) + 6 * Math.sin((x + z) * 0.041);
    return height / weights - 0.42 + away * (hills + 5);
  }
  function buildMountain() {
    const CELL = 6;
    const [left, near, right, far] = boundsOf(130);
    const grid = [];
    for (let z = near; z <= far; z += CELL) {
      const row = [];
      for (let x = left; x <= right; x += CELL) row.push([x, groundHeight(x, z), z]);
      grid.push(row);
    }
    world.surface(grid, '#4a5138', M.earth, { flip: true, crease: 0 });

    const AUTUMN = ['#8f3a1c', '#b5571f', '#a8741f', '#6d2a1c', '#3d4a26', '#2f4030'];
    const planted = [];
    for (let k = 0; k < 5200 && planted.length < 1500; k++) {
      const s = track.nearest(random() * length);
      const x = pick([-1, 1]) * (halfWidth + 3 + random() ** 1.7 * 58);
      const [px, , pz] = across(s, x);
      const away = distanceToTrack(px, pz);
      if (away < halfWidth + 2.6 || planted.some(([ax, az]) => (ax - px) ** 2 + (az - pz) ** 2 < 5.5)) continue;
      planted.push([px, pz]);
      tree(px, groundHeight(px, pz) - 0.3, pz, away, AUTUMN);
    }
  }
  function tree(x, y, z, away, palette) {
    const isCedar = random() < 0.5;
    const scale = between(0.8, 1.35);
    const detail = away < 26 ? 1 : 0;
    if (isCedar) {
      const h = between(9, 16) * scale;
      world.cylinder(place(x, y, z), 0.24, 0.12, h * 0.4, 5, '#3a2c22', M.matte);
      const layers = detail ? 5 : 3;
      for (let i = 0; i < layers; i++) {
        const t = i / layers;
        const m = place(x, y + h * (0.18 + t * 0.62), z, { heading: random() * 6 });
        world.lathe(m, [[0, h * 0.3], [(1 - t) * 2.3 * scale + 0.35, 0]], detail ? 8 : 5, shade('#24382a', t * 0.14), M.leaves, { crease: 0.3 });
      }
      return;
    }
    const color = pick(palette);
    const h = between(4.4, 7.5) * scale;
    world.cylinder(place(x, y, z, { heading: random() * 6, pitch: between(-0.08, 0.08) }), 0.2, 0.1, h, 5, '#4a3a2e', M.matte);
    for (let i = 0; i < (detail ? 5 : 2); i++) {
      const spread = i ? 1.5 * scale : 0;
      const m = place(x + between(-spread, spread), y + h + between(-1.2, 0.8), z + between(-spread, spread), { scale: [1, 0.72, 1] });
      world.blob(m, between(1.5, 2.3) * scale * (detail ? 1 : 1.35), shade(color, between(-0.15, 0.18)), M.leaves, { rings: detail ? 5 : 4, sides: detail ? 8 : 6, rough: 0.34, random });
    }
  }
  /** Santuario: hilera de toriis sobre la carretera y faroles de piedra. */
  function buildShrine() {
    for (let z = 0, i = 0; z < length; z += 15, i++) {
      if (track.zoneAt(z) !== 'shrine') continue;
      torii(z, halfWidth + 1.9);
      for (const side of [-1, 1]) stoneLantern(z + 7.5, side * (halfWidth + 2.5));
    }
  }
  function torii(z, reach) {
    const red = '#c22a14';
    for (const side of [-1, 1]) {
      world.cylinder(beside(z, side * reach, -0.4), 0.42, 0.34, 8, 10, red, M.matte);
      world.cylinder(beside(z, side * reach, -0.4), 0.52, 0.5, 1.1, 10, '#17171a', M.matte);
    }
    world.box(beside(z, 0, 6), 0.4, 0.55, reach * 2 + 1.6, red, M.matte);
    world.box(beside(z, 0, 7.4), 0.62, 0.55, reach * 2 + 3.2, red, M.matte);
    world.box(beside(z, 0, 7.95), 0.8, 0.28, reach * 2 + 3.9, '#17171a', M.matte);
    world.box(beside(z, 0, 6.5), 0.3, 0.95, 0.9, '#17171a', M.matte);
    for (const side of [-1, 1]) light(at(beside(z, side * (reach - 1.1), 1), -1.6, 0, 0), [1, 0.42, 0.16], 5, 9);
  }
  function stoneLantern(z, x) {
    const m = beside(z, x, -0.2);
    world.cylinder(m, 0.34, 0.22, 1, 6, '#6e6f72', M.matte);
    world.box(place(...at(m, 0, 1, 0)), 0.7, 0.14, 0.7, '#77787b', M.matte);
    world.box(place(...at(m, 0, 1.14, 0)), 0.44, 0.46, 0.44, '#ffb35a', M.neon);
    world.cylinder(place(...at(m, 0, 1.6, 0)), 0.62, 0.1, 0.42, 6, '#5f6063', M.matte);
    light(at(m, 0, 1.4, 0), [1, 0.5, 0.18], 1.9, 8, 0.9);
  }
  /** Casas de madera con tejado y ventanas de papel encendidas. */
  function buildVillage() {
    for (let z = 0; z < length; z += 17) {
      if (track.zoneAt(z) !== 'village') continue;
      for (const side of [-1, 1]) {
        if (random() < 0.2) continue;
        const m = beside(z + between(-2, 2), side * (halfWidth + between(8.5, 11)), -0.4, { heading: between(-0.08, 0.08) });
        if (distanceToTrack(m[12], m[14]) < halfWidth + 7) continue;
        const [w, d] = [between(8, 12), 7];
        const front = (-side * d) / 2;
        world.box(m, w, 3.4, d, '#4a3524', M.matte);
        for (let k = 0; k < 4; k++) {
          const x = lerp(-w / 2 + 1.2, w / 2 - 1.2, k / 3);
          world.box(place(...at(m, x, 0.7, front - side * 0.02), { heading: headingOf(m) }), 1.5, 1.8, 0.1, shade('#ffb56a', -0.62), M.neon);
        }
        const roof = [[-d / 2 - 1.3, 3.2], [0, 6.2], [d / 2 + 1.3, 3.2]];
        for (const [a, b] of [[0, 1], [1, 2]]) {
          const p = (x, i) => at(m, x, roof[i][1], roof[i][0]);
          world.quad(p(w / 2 + 0.8, a), p(-w / 2 - 0.8, a), p(-w / 2 - 0.8, b), p(w / 2 + 0.8, b), '#23262e', M.metal, [[0, 0], [w, 0], [w, 5], [0, 5]]);
          world.quad(p(-w / 2 - 0.8, a), p(w / 2 + 0.8, a), p(w / 2 + 0.8, b), p(-w / 2 - 0.8, b), '#23262e', M.matte);
        }
        light(at(m, 0, 1.6, front - side * 2), WARM, 5, 11);
        const i = Math.floor(random() * 16);
        if (random() < 0.5) hangingSign(m, front, side, w * 0.4, 0.4, i);
      }
    }
  }

  /* ---------- Puerto ---------- */
  const CONTAINERS = ['#a8321e', '#1d4f7a', '#2f6b4a', '#b07a1c', '#6d6f76', '#7a2a4a', '#c9c4b8', '#274060'];
  function container(m) {
    const color = pick(CONTAINERS);
    world.box(m, 12.2, 2.55, 2.45, color, M.metal, shade(color, -0.25));
    world.box(place(...at(m, 0, 0.02, 0), { heading: headingOf(m) }), 12.3, 0.16, 2.52, shade(color, -0.45), M.matte);
  }
  function buildDocks() {
    for (const side of [-1, 1]) {
      for (let z = 8; z < length; z += 13.4) {
        const zone = track.zoneAt(z);
        const s = track.nearest(z);
        if (s.curve * side > 0.012) continue;
        if (zone === 'warehouse') {
          if (Math.floor(z / 13.4) % 3) continue;
          const m = beside(z + 12, side * (halfWidth + 17), 0);
          if (distanceToTrack(m[12], m[14]) < halfWidth + 14) continue;
          world.box(m, 36, 11, 22, '#4c5561', M.metal, '#2f343c');
          for (const x of [-11, 0, 11]) {
            panel(place(...at(m, x, 0, -side * 11.1), { heading: headingOf(m) + (side * Math.PI) / 2 }), 8, 5.6, 'garage', { glow: 60 });
            light(at(m, x, 3.6, -side * 14), WARM, 10, 16);
          }
          wallSign(m, -side * 11, side, 0, 7, 12, 3.6, `h${(Math.floor(z) * 5) % 12}`, neonColor('#19e3ff'), 9);
          continue;
        }
        if (zone !== 'docks' && zone !== 'cranes') continue;
        for (let row = 0; row < 3; row++) {
          const x = side * (halfWidth + 3.2 + row * 3.1);
          const high = 1 + Math.floor(random() * (row + 2.4));
          for (let level = 0; level < high; level++) {
            const m = beside(z, x, level * 2.6, { heading: between(-0.012, 0.012) });
            if (distanceToTrack(m[12], m[14]) < halfWidth + 2.6) break;
            container(m);
          }
        }
        if (random() < 0.2) {
          const m = beside(z, side * (halfWidth + 1.75), 8.1);
          panel(m, 5.4, 2, `h${Math.floor(random() * 12)}`);
          world.box(beside(z + 0.2, side * (halfWidth + 1.75), 0), 0.24, 8.2, 0.24, '#5c6069', M.metal);
          light(at(m, -2, 1, 0), neonColor('#ff2d78'), 6, 13);
        }
      }
    }
    for (let z = 40; z < length; z += 62) if (track.zoneAt(z) === 'cranes') crane(z);
    ship(track.length * 0.42, 1);
  }
  /** Grúa pórtico que pasa por encima de la pista. */
  function crane(z) {
    const reach = halfWidth + 14;
    for (const side of [-1, 1]) {
      for (const x of [-5, 5]) world.box(beside(z + x, side * reach, 0), 1.1, 22, 1.1, '#c8451c', M.metal);
      world.box(beside(z, side * reach, 9), 10, 0.9, 0.9, '#c8451c', M.metal);
      light(at(beside(z, side * (halfWidth + 4), 19), 0, 0, 0), COLD, 34, 34, 2);
    }
    for (const x of [-5, 5]) world.box(beside(z + x, 0, 22), 1.3, 1.6, reach * 2 + 18, '#d9521f', M.metal);
    world.box(beside(z, 5, 20.4), 5, 2.4, 3.4, '#e6e8ee', M.metal);
    container(beside(z, 5, 14));
    for (const end of [-1, 1]) world.box(beside(z + end * 4, 5, 16.6), 0.08, 4, 0.08, '#101014', M.matte);
    for (const end of [-1, 1]) halos.push({ p: at(beside(z, end * (reach + 8), 24), 0, 0, 0), color: [1, 0.06, 0.04], size: 2 });
  }
  function ship(z, side) {
    const m = beside(z, side * 95, -1);
    if (distanceToTrack(m[12], m[14]) < 55) return;
    world.box(m, 120, 13, 22, '#20242e', M.metal, '#5a2a1c');
    world.box(place(...at(m, -46, 13, 0), { heading: headingOf(m) }), 14, 17, 18, '#d8dbe2', M.facade);
    for (let k = 0; k < 26; k++) container(place(...at(m, -28 + (k % 7) * 13, 13 + Math.floor(k / 14) * 2.6, -7 + (Math.floor(k / 7) % 2) * 5), { heading: headingOf(m) }));
  }

  /* ---------- Suelo llano, salida, señales y brillo fijo ---------- */
  function buildFlatGround() {
    const [left, near, right, far] = boundsOf(420);
    const CELL = map.id === 'neon' || map.id === 'puerto' ? 14 : 22;
    const [y, color] = [map.ground ?? -0.5, map.id === 'puerto' ? '#46484f' : '#2c2d36'];
    for (let x = left; x < right; x += CELL) {
      for (let z = near; z < far; z += CELL) {
        const [cx, cz] = [x + CELL / 2, z + CELL / 2];
        const away = distanceToTrack(cx, cz);
        const isWater = isOverWater(cx, cz) || (map.id === 'puerto' && away > 85);
        const h = (hasFlatGround ? y : groundUnderStreet(cx, cz)) - (isWater ? 1.6 : map.id === 'puerto' ? 0.06 : 0);
        world.quad([x, h, z + CELL], [x + CELL, h, z + CELL], [x + CELL, h, z], [x, h, z], color, isWater ? M.water : M.matte);
      }
    }
  }
  /** La calle sube y baja un poco: el suelo de alrededor queda siempre por debajo. */
  const lowest = Math.min(...samples.map(s => s.y));
  const groundUnderStreet = () => lowest - 0.6;

  function buildStartArch() {
    const reach = halfWidth + 0.9;
    for (const side of [-1, 1]) {
      world.box(beside(2, side * reach, 0), 0.7, 7, 0.7, '#1b1c24', M.metal);
      world.box(beside(1.6, side * reach, 0.3), 0.08, 6.6, 0.3, '#ff2d78', M.neon);
      light(at(beside(0, side * (reach - 1), 4), 0, 0, 0), neonColor('#ff2d78'), 9, 14, 0);
    }
    world.box(beside(2, 0, 6.6), 0.9, 2.5, reach * 2 + 1, '#101118', M.metal);
    panel(beside(1.5, 0, 6.7), Math.min(14.2, reach * 2), 2.25, 'start', { id: 3 });
    for (const x of [-5, 0, 5]) light(at(beside(-1, x, 6), 0, 0, 0), [0.4, 0.85, 1], 6, 13);
  }
  function buildArrows() {
    for (const corner of track.corners) {
      const count = clamp(Math.round((corner.end - corner.start) / 9), 2, 5);
      for (let i = 0; i < count; i++) {
        const z = lerp(corner.start + 4, corner.end + 4, i / (count - 1));
        const m = beside(z, -corner.side * (halfWidth + 1.1), 1, { heading: corner.side * 0.5 });
        world.box(place(...at(m, 0.1, -1, 0), { heading: headingOf(m) }), 0.1, 1.2, 0.1, '#6b6e77', M.metal);
        panel(m, 1.5, 1.5, corner.side > 0 ? 'arrowR' : 'arrowL', { id: 3 });
        light(at(m, -1.3, 0.7, 0), [1, 0.5, 0.1], 1.6, 7);
      }
    }
  }

  /* ---------- Montaje ---------- */
  buildRoad();
  buildLamps();
  buildStartArch();
  buildArrows();
  const zones = new Set(map.zones.map(([, name]) => name));
  const has = (...names) => names.some(name => zones.has(name));
  if (has('street')) buildStreet();
  if (has('highway')) buildHighway();
  if (has('bridge')) buildBridge();
  if (has('forest')) buildMountain();
  if (has('shrine')) buildShrine();
  if (has('village')) buildVillage();
  if (has('docks')) buildDocks();
  if (!has('forest')) buildFlatGround();

  // cada vértice guarda la luz que le llega de las fijas: gratis al pintar, por muchas que haya
  const cells = new Map();
  for (const l of lights) {
    const reach = Math.ceil(l.range / LIGHT_CELL);
    const [cx, cz] = [Math.floor(l.p[0] / LIGHT_CELL), Math.floor(l.p[2] / LIGHT_CELL)];
    for (let i = -reach; i <= reach; i++) {
      for (let j = -reach; j <= reach; j++) {
        const key = `${cx + i},${cz + j}`;
        if (!cells.has(key)) cells.set(key, []);
        cells.get(key).push(l);
      }
    }
  }
  function lightAt(p, n, material) {
    const sum = [0, 0, 0];
    if (material === M.neon) return sum;
    for (const { p: q, color, range } of cells.get(`${Math.floor(p[0] / LIGHT_CELL)},${Math.floor(p[2] / LIGHT_CELL)}`) ?? []) {
      const [dx, dy, dz] = [q[0] - p[0], q[1] - p[1], q[2] - p[2]];
      const d2 = dx * dx + dy * dy + dz * dz;
      if (d2 > range * range) continue;
      const facing = n ? (dx * n[0] + dy * n[1] + dz * n[2]) / Math.sqrt(d2 + 0.01) : 1;
      const wrapped = Math.max(0, facing * 0.75 + 0.25);
      const fade = 1 - d2 / (range * range);
      const amount = (wrapped * fade * fade) / (4 + d2 * 0.32);
      for (let i = 0; i < 3; i++) sum[i] += color[i] * amount;
    }
    return sum;
  }
  return { world: world.build(lightAt), asphalt: asphalt.build(lightAt), halos, lampAt: p => lightAt(p, null, 0) };
}
