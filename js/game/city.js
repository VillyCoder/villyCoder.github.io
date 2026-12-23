// Construye el mundo de un circuito a partir de su trazado. Lo que sigue la carretera (asfalto, aceras, túnel,
// tableros) se hace aquí en una malla; edificios y objetos son copias de las piezas modeladas en Blender.
import { place } from './mesh.js';
import { COLD, M, SODIUM, WARM, WHITE, at, linear, makeStage, shifted } from './stage.js';
import { SIZE } from './tracks.js';
import { clamp, lerp, seededRandom, smoothstep } from './util.js';

const BAY = 3.6; // m: ancho de un módulo de fachada
const FLOOR = 3.3;
const GROUND_FLOOR = 4.2;

/** Cómo se compone un edificio de cada estilo: qué módulos usa y de qué color es la pared. */
const STYLES = {
  tokio: {
    shops: 5, floors: 5, tops: 2, height: [3, 9],
    tints: ['#d8d2c6', '#b9b4ac', '#e6e0d2', '#a8b0b4', '#c9b8a0', '#9b9690', '#d6c9bd'], lit: [0.25, 0.6],
  },
  londres: {
    shops: 5, floors: 5, tops: 3, height: [3, 5],
    tints: ['#ffffff', '#e8dcc6', '#f2e6d2', '#d9c8b0', '#efe9df', '#c9b49a'], lit: [0.18, 0.45],
  },
  moderno: { shops: 2, floors: 3, tops: 1, height: [7, 17], tints: ['#ffffff', '#c8d0d6', '#aeb6bd', '#d8d4cc'], lit: [0.3, 0.7] },
};

/** Devuelve las mallas, las copias por casillas, las luces y los halos del circuito. `kit`: ver stage.js. */
export function buildCity(track, kit) {
  const { map, samples, length, step, halfWidth } = track;
  const random = seededRandom(97);
  const between = (min, max) => min + random() * (max - min);
  const pick = list => list[Math.floor(random() * list.length)];
  const { ground, asphalt, halos, light, put, panel, finish } = makeStage(kit, random);
  const edge = halfWidth + 0.55; // donde está el bordillo y chocan los coches

  /* ---------- Colocar cosas ---------- */
  const across = (s, x, lift = 0) => [s.x + s.rx * x, s.y - x * s.bank + lift, s.z + s.rz * x];
  /** Matriz al lado de la pista: +x local sigue la marcha y +z apunta a la derecha. */
  function beside(z, x, lift = 0, heading = 0) {
    const s = track.sampleAt(z, {});
    return place(...across(s, x, lift), { heading: s.heading + heading });
  }
  /** Lo mismo, pero con el frente (+x) mirando a la calzada. */
  const facing = (z, side, away, lift = 0, turn = 0) => beside(z, side * away, lift, (-side * Math.PI) / 2 + turn);
  const distanceToTrack = (x, z) => {
    let best = Infinity;
    for (let i = 0; i < samples.length; i += 2) best = Math.min(best, (samples[i].x - x) ** 2 + (samples[i].z - z) ** 2);
    return Math.sqrt(best);
  };
  function boundsOf(margin) {
    const [xs, zs] = [samples.map(s => s.x), samples.map(s => s.z)];
    return [Math.min(...xs) - margin, Math.min(...zs) - margin, Math.max(...xs) + margin, Math.max(...zs) + margin];
  }
  /** Recorre la vuelta cada `gap` metros en las zonas dadas. */
  function along(gap, zones, visit, start = 0) {
    for (let z = start, i = 0; z < length - gap * 0.4; z += gap, i++) if (zones.includes(track.zoneAt(z))) visit(z, i);
  }
  const both = visit => [-1, 1].forEach(visit);

  /* ---------- Calzada, aceras y muros ---------- */
  const ROAD_COLUMNS = 8;
  const TOWN = ['street', 'arcade', 'market', 'whitehall', 'embankment', 'southbank'];
  /** Banda a lo largo de un tramo entre dos puntos [x, altura]. */
  function strip(s, t, i, left, right, color, material) {
    const w = Math.hypot(right[0] - left[0], right[1] - left[1]);
    const [z0, z1] = [i * step, (i + 1) * step];
    ground.quad(across(s, ...left), across(s, ...right), across(t, ...right), across(t, ...left), color, material, [[z0, 0], [z0, w], [z1, w], [z1, 0]]);
  }
  /** La misma banda en los dos lados; los puntos van del borde interior al exterior. */
  function sides(s, t, i, points, color, material) {
    for (let k = 1; k < points.length; k++) {
      const [from, to] = [points[k - 1], points[k]];
      strip(s, t, i, from, to, color, material);
      strip(s, t, i, [-to[0], to[1]], [-from[0], from[1]], color, material);
    }
  }
  const PROFILES = {
    town(s, t, i) {
      sides(s, t, i, [[edge, -0.05], [edge + 0.02, 0.13], [edge + 0.28, 0.15]], '#d9d6cf', M.stone);
      sides(s, t, i, [[edge + 0.28, 0.15], [edge + 9, 0.19]], '#ffffff', M.pavement);
    },
    highway(s, t, i) {
      sides(s, t, i, [[edge - 0.12, -0.05], [edge, 0.28], [edge + 0.1, 0.95], [edge + 0.36, 0.95], [edge + 0.4, -1.7]], '#cfcdc6', M.concrete);
      strip(s, t, i, [edge + 0.4, -1.7], [-edge - 0.4, -1.7], '#a9a7a2', M.concrete);
      if (i % 6 === 0) sides(s, t, i, [[edge + 0.03, 0.62], [edge + 0.045, 0.69]], i % 12 ? '#8a3a08' : '#7c7e80', M.lamp);
    },
    riverbridge(s, t, i) {
      sides(s, t, i, [[edge, -0.05], [edge + 0.02, 0.15], [edge + 0.28, 0.17]], '#d9d6cf', M.stone);
      sides(s, t, i, [[edge + 0.28, 0.17], [edge + 3, 0.2]], '#ffffff', M.pavement);
      sides(s, t, i, [[edge + 3, 0.2], [edge + 3, 1.1], [edge + 3.4, 1.15], [edge + 3.4, -2.2]], '#e4dccb', M.stone);
      strip(s, t, i, [edge + 3.4, -2.2], [-edge - 3.4, -2.2], '#8c867a', M.stone);
    },
    tunnel(s, t, i) {
      sides(s, t, i, [[edge, -0.05], [edge, 0.9], [edge + 0.18, 0.95]], '#c4c2bb', M.concrete);
      sides(s, t, i, [[edge + 0.18, 0.95], [edge + 0.4, 3.9]], '#f1ead6', M.tile);
      sides(s, t, i, [[edge + 0.4, 3.9], [edge - 0.4, 5.3], [edge - 2.4, 6.1]], '#8f8c86', M.concrete);
      strip(s, t, i, [edge - 2.4, 6.1], [-edge + 2.4, 6.1], '#7f7d78', M.concrete);
      // por fuera, una losa que lo cubre
      sides(s, t, i, [[edge + 1.4, 6.9], [edge + 1.4, -2]], '#a5a29b', M.concrete);
      strip(s, t, i, [-edge - 1.4, 6.9], [edge + 1.4, 6.9], '#a5a29b', M.concrete);
    },
    docks(s, t, i) {
      const isYellow = Math.floor(i / 2) % 2;
      sides(s, t, i, [[edge - 0.1, -0.05], [edge + 0.05, 0.3], [edge + 0.16, 0.8]], isYellow ? '#e0a818' : '#2a2a2c', M.concrete);
      sides(s, t, i, [[edge + 0.16, 0.8], [edge + 0.4, 0.8], [edge + 0.5, -0.1]], '#c9c7c0', M.concrete);
    },
    mountain(s, t, i) {
      sides(s, t, i, [[edge - 0.1, -0.01], [edge + 1.8, -0.12]], '#b8aa94', M.earth);
    },
  };
  const PROFILE_OF = { highway: 'highway', bridge: 'highway', riverbridge: 'riverbridge', tunnel: 'tunnel', docks: 'docks', cranes: 'docks', warehouse: 'docks', forest: 'mountain', shrine: 'mountain', village: 'mountain' };

  function buildRoad() {
    samples.forEach((s, i) => {
      const t = samples[(i + 1) % samples.length];
      const [z0, z1] = [i * step, (i + 1) * step];
      for (let k = 0; k < ROAD_COLUMNS; k++) {
        const [a, b] = [k, k + 1].map(c => lerp(-edge - 0.05, edge + 0.05, c / ROAD_COLUMNS));
        asphalt.quad(across(s, a), across(s, b), across(t, b), across(t, a), '#ffffff', M.asphalt, [[a, z0], [b, z0], [b, z1], [a, z1]]);
      }
      PROFILES[PROFILE_OF[track.zoneAt(i * step)] ?? 'town'](s, t, i);
    });
  }

  /* ---------- Alumbrado ---------- */
  function buildLamps() {
    const lamp = (name, gap, zones, color, power, options = {}) =>
      along(gap, zones, (z, i) => {
        const side = i % 2 ? 1 : -1;
        const m = facing(z, side, options.away ?? edge + 0.7, 0.1);
        const isThere = put(name, m, { power: 0 });
        const head = kit.data[name]?.luces?.[0][0] ?? [2.2, 6.6, 0];
        if (isThere) light(at(m, head[0], head[1] - 0.2, 0), typeof color === 'function' ? color(i) : color, power, { down: true, range: options.range, halo: 0.9 });
      }, gap / 2);
    lamp('farola_tokio', 24, ['street', 'arcade', 'market'], i => (i % 4 ? WARM : COLD), 150, { range: 26 });
    lamp('farola_londres', 17, ['embankment', 'whitehall', 'southbank'], [1, 0.72, 0.42], 220, { range: 20 });
    lamp('farola_londres', 15, ['riverbridge'], [1, 0.76, 0.48], 200, { range: 20, away: edge + 2.6 });
    lamp('farola_autopista', 30, ['highway', 'bridge'], SODIUM, 620, { range: 42 });
    lamp('farola_puerto', 28, ['docks', 'cranes', 'warehouse'], i => (i % 3 ? SODIUM : COLD), 620, { range: 40 });
    lamp('farola_tokio', 46, ['forest'], COLD, 130, { range: 25 });
    lamp('farola_tokio', 28, ['village'], WARM, 120, { range: 24 });
    along(7, ['tunnel'], z => both(side => {
      const m = beside(z, side * halfWidth * 0.5, 6.02);
      ground.box(shifted(m, 0, 0, 0), 2.1, 0.08, 0.34, '#5a5a58', M.painted);
      ground.box(shifted(m, 0, -0.03, 0), 1.9, 0.04, 0.22, '#b8854a', M.lamp);
      light(at(m, 0, -0.35, 0), SODIUM, 26, { range: 13 });
    }));
  }

  /* ---------- Edificios ---------- */
  let buildingCount = 0;
  /**
   * Edificio de `bays` módulos de ancho con el frente en `m`. De cerca lleva todos los módulos;
   * con `isFar`, solo las versiones sencillas en las caras que se ven.
   */
  function building(m, style, bays, floors, depth, { isFar = false, tint = linear(pick(STYLES[style].tints)), signs = 0 } = {}) {
    const { shops, floors: kinds, tops, lit: [dim, bright] } = STYLES[style];
    const lit = between(dim, bright);
    const width = bays * BAY;
    const suffix = isFar ? '_lejos' : '';
    // casi todas las plantas repiten el mismo dibujo, como en la calle
    const [main, other] = [1 + Math.floor(random() * kinds), 1 + Math.floor(random() * kinds)];
    const first = Math.floor(random() * shops);
    const top = 1 + Math.floor(random() * tops);
    const height = GROUND_FLOOR + floors * FLOOR;
    const floorKind = (k, f) => (style === 'londres' ? (f === 0 ? 2 : k % 3 === 1 && main === 3 ? 3 : main) : (k + buildingCount) % 3 === 0 ? other : main);
    buildingCount++;
    for (let k = 0; k < bays; k++) {
      const z = (k - (bays - 1) / 2) * BAY;
      const kind = 1 + ((first + (style === 'tokio' ? k : Math.floor(k / 2))) % shops);
      put(`${style}_bajo_${kind}${suffix}`, shifted(m, 0, 0, z), { tint, lit, sign: isFar ? null : pick(SHOP_SIGNS), power: isFar ? 0 : 14 });
      for (let f = 0; f < floors; f++) put(`${style}_piso_${floorKind(k, f)}${suffix}`, shifted(m, 0, GROUND_FLOOR + f * FLOOR, z), { tint, lit, power: 0 });
      put(`${style}_remate_${top}${suffix}`, shifted(m, 0, height, z), { tint, lit, power: 0 });
    }
    // costados y trasera con ventanas, menos en Londres, donde la medianera es de ladrillo liso
    const isBlind = style === 'londres' && !isFar;
    const wall = { londres: M.brick, moderno: M.concrete }[style] ?? M.plaster;
    const wallColor = tint.map(v => Math.sqrt(v) * 255);
    const p = (x, y, z) => at(m, x, y, z);
    const [w, d] = [width / 2, -depth];
    both(end => {
      const q = [p(end > 0 ? 0 : d, 0, end * w), p(end > 0 ? d : 0, 0, end * w), p(end > 0 ? d : 0, height, end * w), p(end > 0 ? 0 : d, height, end * w)];
      ground.quad(...q, wallColor, wall, [[0, 0], [depth, 0], [depth, height], [0, height]]);
      for (let x = BAY / 2 + 0.6; x < depth - BAY / 2; x += BAY) {
        for (let f = 0; f < floors; f++) if (!isBlind) put(`${style}_piso_${main}_lejos`, shifted(m, -x, GROUND_FLOOR + f * FLOOR, end * (w + 0.15), (end * Math.PI) / 2), { tint, lit, power: 0 });
      }
    });
    if (isFar) for (let k = 0; k < bays; k++) for (let f = 0; f < floors; f++) put(`${style}_piso_${main}_lejos`, shifted(m, -depth - 0.15, GROUND_FLOOR + f * FLOOR, (k - (bays - 1) / 2) * BAY, Math.PI), { tint, lit, power: 0 });
    ground.quad(p(d, 0, w), p(d, 0, -w), p(d, height, -w), p(d, height, w), wallColor, wall, [[0, 0], [width, 0], [width, height], [0, height]]);
    ground.quad(p(0, height, w), p(0, height, -w), p(d, height, -w), p(d, height, w), '#8a8884', M.concrete, [[0, 0], [width, 0], [width, depth], [0, depth]]);
    if (!isFar) put(`cubierta_trastos_${1 + Math.floor(random() * 3)}`, shifted(m, -depth / 2, height, 0), { power: 0 });
    for (let k = 0; k < signs; k++) hangingSign(m, lerp(-w * 0.85, w * 0.85, (k + 0.5) / signs) + between(-0.6, 0.6), between(4.3, 6.5), Math.min(height - 6, 9));
    if (height > 40) {
      const tip = p(-depth / 2, height + 4, 0);
      halos.push({ p: tip, color: [1, 0.05, 0.04], size: 1.4 });
    }
    return height;
  }
  const SHOP_SIGNS = Array.from({ length: 12 }, (_, i) => `h${i}`);
  const NEONS = ['#ff2d78', '#19e3ff', '#ffc23a', '#6bff5a', '#ff7a1a', '#a06bff', '#f4f7ff', '#ff3a3a'];
  function hangingSign(m, z, y, tall) {
    const i = Math.floor(random() * 16);
    const h = clamp(tall * between(0.5, 0.9), 2.6, 5.4);
    panel(shifted(m, 0.95, y, z, Math.PI / 2), h / 4, h, `v${i}`, { isDouble: true, color: linear(NEONS[i % 8]), power: 14 });
  }
  function wallSign(m, y, w) {
    const i = Math.floor(random() * 12);
    panel(shifted(m, 0.5, y, between(-1.5, 1.5)), w, w * 0.375, `h${i}`, { color: linear(NEONS[(i * 3 + 1) % 8]), power: 30 });
  }

  /** Fila de edificios a un lado; `gapAt` deja huecos (río, parques). */
  function row(zones, side, styleAt, { setback = 4.6, isDense = () => false } = {}) {
    for (let z = 5; z < length - 6; ) {
      const zone = track.zoneAt(z + 6);
      if (!zones.includes(zone)) {
        z += 6;
        continue;
      }
      const style = styleAt(zone);
      const { height: [low, high] } = STYLES[style];
      const s = track.nearest(z + 8);
      const isInside = s.curve * side > 0.012;
      const isOutside = s.curve * side < -0.012;
      const bays = isInside ? 2 : isOutside ? 3 : 2 + Math.floor(random() * (style === 'moderno' ? 5 : 3));
      const width = bays * BAY;
      // por fuera de la curva las fachadas se abren: hay que juntarlas
      const advance = width / (1 - clamp(s.curve * side * (halfWidth + setback), -0.75, 0.6));
      const middle = z + advance / 2;
      z += advance + (random() < 0.1 && !isOutside ? between(1.5, 3.5) : 0.05);
      if (isInside && Math.abs(s.curve) > 0.022) continue;
      const m = facing(middle, side, edge + setback, 0.16);
      const depth = between(9, 14);
      const [bx, , bz] = at(m, -depth, 0, 0);
      if (distanceToTrack(m[12], m[14]) < edge + setback - 1 || distanceToTrack(bx, bz) < edge + setback + 1.5) continue;
      const floors = Math.round(between(low, high));
      const dense = isDense(zone);
      const height = building(m, style, bays, floors, depth, { signs: style === 'tokio' ? (dense ? bays + 1 : 1 + Math.floor(random() * bays)) : 0 });
      if (style === 'tokio' && random() < (dense ? 0.9 : 0.45)) wallSign(m, between(4.6, 5.4), Math.min(width - 1, 7));
      if (style !== 'londres' && height > 22 && random() < 0.3) panel(shifted(m, 0.4, between(10, 13), 0), Math.min(width - 1, 11), Math.min(width - 1, 11) * 0.5625, `screen${Math.floor(random() * 3)}`, { color: linear(pick(NEONS)), power: 90 });
    }
  }
  /** Relleno de ciudad detrás de la primera línea, visible entre huecos y desde los puentes. */
  function background(count, styles, { y = 0, near = 34, reach = 170, allowed = () => true, tall = 1 } = {}) {
    const [left, front, right, back] = boundsOf(reach);
    const taken = [];
    for (let k = 0; k < count * 6 && taken.length < count; k++) {
      const [x, z] = [between(left, right), between(front, back)];
      if (!allowed(x, z) || distanceToTrack(x, z) < near || taken.some(([a, b]) => Math.hypot(a - x, b - z) < 21)) continue;
      taken.push([x, z]);
      const style = pick(styles);
      const [low, high] = STYLES[style].height;
      const nearest = samples.reduce((a, b) => ((b.x - x) ** 2 + (b.z - z) ** 2 < (a.x - x) ** 2 + (a.z - z) ** 2 ? b : a));
      const toward = Math.round(Math.atan2(nearest.z - z, nearest.x - x) / (Math.PI / 2)) * (Math.PI / 2);
      building(place(x, y, z, { heading: toward }), style, 3 + Math.floor(random() * 3), Math.round(between(low, high) * tall), between(11, 15), { isFar: true });
    }
  }

  /* ---------- Calle ---------- */
  /** Reparte objetos por la acera; cada uno con su frecuencia, distancia al bordillo y giro. */
  function furniture(zones, list, gap = 5.5) {
    both(side => along(gap, zones, z => {
      const s = track.nearest(z);
      for (const { name, chance, away = 1, turn = 0, tints } of list) {
        if (random() > chance) continue;
        if (Array.isArray(name) ? !name.length : !kit.has(name)) continue;
        put(name, facing(z + between(-2, 2), side, edge + away, 0.16, turn + between(-0.05, 0.05)), { tint: tints ? linear(pick(tints)) : WHITE, power: 10 });
        if (Math.abs(s.curve) > 0.012) break;
        break; // uno por hueco: no se amontonan
      }
    }, side > 0 ? gap / 2 : 0));
  }
  function buildTokyo() {
    const zones = ['street', 'arcade', 'market'];
    both(side => row(zones, side, zone => (zone === 'street' && random() < 0.22 ? 'moderno' : 'tokio'), { isDense: zone => zone !== 'street' }));
    both(side => along(2, zones, z => put('valla_calle', facing(z, side, edge + 0.3, 0.14, 0), { power: 0 })));
    furniture(zones, [
      { name: 'vending', chance: 0.16, away: 3.9 }, { name: 'bici', chance: 0.2, away: 1.1, turn: 1.2 }, { name: 'moto', chance: 0.12, away: 1.2, turn: 1.4 },
      { name: 'papelera', chance: 0.08, away: 1 }, { name: 'cono', chance: 0.1, away: 1 }, { name: 'buzon', chance: 0.05, away: 1.2 }, { name: 'arbol_urbano_1', chance: 0.06, away: 1.6 },
    ]);
    along(31, zones, (z, i) => put('poste_cables', facing(z, i % 2 ? 1 : -1, edge + 1.1, 0.14), { power: 0 }), 9);
    along(172, ['street'], z => both(side => put('semaforo', facing(z, side, edge + 0.8, 0.14), { power: 6 })), 157);
    overStreet();
    background(170, ['tokio', 'moderno', 'moderno'], { near: 36, y: lowest - 0.2, tall: 1.3 });
  }
  /** Cables, farolillos y arcos que cruzan la calle. */
  function overStreet() {
    const reach = edge + 3.8;
    along(9, ['street'], z => {
      if (random() < 0.7) for (let k = 0; k < 4; k++) cable(z + between(-3, 3), z + between(-5, 5), reach, between(7, 11), 0.9);
    });
    along(7, ['market'], z => {
      cable(z, z, reach, 6.4, 0.8);
      for (let k = -4; k <= 4; k++) {
        const t = k / 4.6;
        const m = beside(z, t * reach, 6.4 - 0.8 * (1 - t * t) - 0.7);
        ground.lathe(m, [[0.09, 0.62], [0.24, 0.54], [0.3, 0.3], [0.24, 0.08], [0.09, 0]], 10, '#7a2010', M.lamp);
        if (k % 3 === 0) light(at(m, 0, -0.2, 0), [1, 0.24, 0.1], 9, { range: 9 });
      }
    });
    along(27, ['arcade'], (z, i) => {
      const color = NEONS[(i * 3) % 6];
      both(side => ground.box(beside(z, side * (edge + 0.5), 0.1), 0.4, 7.6, 0.4, '#26262c', M.painted));
      ground.box(beside(z, 0, 7.5), 0.5, 0.6, edge * 2 + 1.4, '#26262c', M.painted);
      for (const y of [7.42, 8.12]) ground.box(beside(z - 0.28, 0, y), 0.05, 0.05, edge * 2 + 1.2, color, M.lamp);
      both(side => ground.box(beside(z - 0.22, side * (edge + 0.3), 0.4), 0.05, 7, 0.05, color, M.lamp));
      for (const x of [-4, 0, 4]) light(at(beside(z, x, 6.8), -1, 0, 0), linear(color), 22, { range: 14 });
      panel(beside(z - 0.4, 0, 8.4, Math.PI), 6.4, 2.4, `h${i % 12}`);
    });
  }
  function cable(z0, z1, reach, y, sag) {
    const points = Array.from({ length: 9 }, (_, i) => {
      const t = i / 4 - 1;
      return at(beside(lerp(z0, z1, i / 8), t * reach, y - sag * (1 - t * t)), 0, 0, 0);
    });
    const up = p => [p[0], p[1] + 0.035, p[2]];
    for (let i = 0; i < 8; i++) ground.quad(points[i], points[i + 1], up(points[i + 1]), up(points[i]), '#101012', M.rubber);
  }

  /* ---------- Londres ---------- */
  const RIVER = [26, 262 * SIZE - 26]; // z de las dos orillas, a 26 m de cada paseo
  const RIVER_LEVEL = -4.2;
  function buildLondon() {
    row(['embankment', 'whitehall'], -1, () => 'londres');
    row(['whitehall'], 1, () => 'londres');
    row(['southbank'], -1, () => (random() < 0.45 ? 'moderno' : 'londres'), { setback: 6 });
    const zones = ['embankment', 'whitehall', 'southbank'];
    // del lado del río, pretil de piedra con verja y árboles
    along(2, ['embankment', 'southbank'], z => put('verja_londres', facing(z, 1, edge + 4.6, 0.16), { power: 0 }));
    along(13, ['embankment', 'southbank'], (z, i) => put(`arbol_urbano_${1 + (i % 2)}`, facing(z, 1, edge + 3, 0.16, random() * 6), { stretch: between(0.9, 1.2), power: 0 }), 6);
    furniture(zones, [
      { name: 'cabina', chance: 0.07, away: 1.5 }, { name: 'buzon', chance: 0.05, away: 1.1 }, { name: 'banco', chance: 0.1, away: 2.4 }, { name: 'bolardo', chance: 0.25, away: 0.6 },
      { name: 'papelera', chance: 0.08, away: 1 }, { name: 'parada_bus', chance: 0.03, away: 2 }, { name: 'quiosco', chance: 0.03, away: 2.2 }, { name: 'cono', chance: 0.05, away: 0.8 },
    ]);
    both(side => along(2, ['whitehall', 'embankment'], z => {
      if (Math.floor(z / 40) % 3 === 0) put('valla_calle', facing(z, side, edge + 0.3, 0.14), { power: 0, tint: linear('#3a3c40') });
    }));
    for (const [z, side, name] of [[0.72, -1, 'autobus'], [0.8, 1, 'taxi'], [0.86, -1, 'taxi'], [0.4, -1, 'autobus'], [0.32, -1, 'taxi'], [0.95, -1, 'autobus']]) {
      put(name, beside(z * length, side * (edge + 1.7), 0.17, side < 0 ? 0 : Math.PI), { power: 8 });
    }
    // agua, orillas y arcos bajo los puentes
    const [left, , right] = boundsOf(420);
    const [near, far] = RIVER;
    for (let x = left; x < right; x += 40) {
      for (let z = near; z < far; z += 42) ground.quad([x, RIVER_LEVEL, z + 42], [x + 40, RIVER_LEVEL, z + 42], [x + 40, RIVER_LEVEL, z], [x, RIVER_LEVEL, z], '#ffffff', M.water);
      ground.quad([x, RIVER_LEVEL - 1, near], [x + 40, RIVER_LEVEL - 1, near], [x + 40, 0.12, near], [x, 0.12, near], '#cfc6b4', M.stone, [[x, 0], [x + 40, 0], [x + 40, 5], [x, 5]]);
      ground.quad([x + 40, RIVER_LEVEL - 1, far], [x, RIVER_LEVEL - 1, far], [x, 0.12, far], [x + 40, 0.12, far], '#cfc6b4', M.stone, [[x, 0], [x + 40, 0], [x + 40, 5], [x, 5]]);
    }
    along(34, ['riverbridge'], z => {
      const s = track.nearest(z);
      if (s.z > near + 8 && s.z < far - 8) ground.box(place(s.x, RIVER_LEVEL - 1, s.z, { heading: s.heading }), 5, s.y - RIVER_LEVEL - 1, edge * 2 + 9, '#d8cfbd', M.stone);
    });
    const bridges = samples.filter((s, i) => track.zoneAt(i * step) === 'riverbridge' && Math.abs(s.z - (near + far) / 2) < 1.4);
    const west = bridges.at(-1);
    for (const offset of [-36, 36]) put('torre_puente', place(west.x, west.y - 0.2, west.z + offset, { heading: west.heading }), { power: 40 });
    for (const offset of [-36, 36]) for (const side of [-1, 1]) for (const y of [4, 16]) light([west.x + side * 13, west.y + y, west.z + offset + 6], [1, 0.72, 0.4], 160, { range: 24 });
    const tower = -292 * SIZE - 26; // al otro lado de la avenida
    put('torre_reloj', place(tower, 0.1, 2, { heading: 0 }), { power: 40 });
    for (const [x, z] of [[tower + 12, 12], [tower + 12, -8], [tower, 14]]) light([x, 6, z], [1, 0.7, 0.36], 420, { range: 42 });
    const wheel = -60 * SIZE;
    put('noria', place(wheel, 0, far - 14, { heading: Math.PI / 2 }), { power: 14 });
    for (let k = 0; k < 24; k++) {
      const a = (k / 24) * Math.PI * 2;
      halos.push({ p: [wheel + Math.cos(a) * 42, 46 + Math.sin(a) * 42, far - 16], color: [0.9, 0.12, 0.3], size: 1.5 });
    }
    for (const x of [-30, 0, 30]) light([wheel + x, 8, far - 4], [1, 0.2, 0.45], 260, { range: 40 });
    background(260, ['londres'], { near: 30, reach: 190, allowed: (x, z) => z < near - 16 || z > far + 44, tall: 1.1 });
  }

  /* ---------- Autopista ---------- */
  function buildHighway() {
    along(30, ['highway', 'tunnel', 'bridge'], z => {
      const s = track.nearest(z);
      const h = s.y - 1.7 - map.ground;
      // el pilar no puede caer sobre la calzada que pasa por debajo
      const blocks = samples.some(o => o.y < s.y - 5 && (o.x - s.x) ** 2 + (o.z - s.z) ** 2 < 260);
      if (h < 3 || blocks) return;
      const m = place(s.x, map.ground, s.z, { heading: s.heading });
      ground.box(m, 2.2, h - 1.3, 3.6, '#c4c2bb', M.concrete);
      ground.box(shifted(m, 0, h - 1.3, 0), 2.7, 1.35, edge * 2 - 1, '#c4c2bb', M.concrete);
    }, 10);
    along(230, ['highway'], z => {
      put('portico_autopista', beside(z, 0, 0, Math.PI), { sign: 'highway', power: 10 });
      panel(beside(z - 0.5, -2.8, 6.1, Math.PI), 7.4, 2.96, 'highway');
      light(at(beside(z, -2.8, 8), -3, 0, 0), [0.7, 1, 0.85], 40, { range: 14 });
    }, 60);
    // pantallas antirruido translúcidas, a ratos
    along(4, ['highway'], z => {
      if (Math.floor(z / 130) % 3 !== 1) return;
      both(side => {
        const m = beside(z, side * (edge + 0.22), 0.95);
        ground.box(shifted(m, -2, 0, 0), 0.12, 2.6, 0.12, '#8d929c', M.zinc);
        ground.box(shifted(m, 0, 0.1, 0), 3.9, 2.3, 0.04, '#5a6a72', M.painted);
      });
    });
    both(side => along(9, ['highway'], z => {
      if (Math.floor(z / 95) % 2 || track.nearest(z).curve * side > 0.01) return;
      const i = Math.floor(z / 9) % 12;
      if (i % 4 === 0) panel(facing(z, side, edge + 9, 5), 9, 3.4, `h${i}`, { color: linear(NEONS[i % 8]), power: 60 });
    }));
    bigGround('#8d8b86', M.asphalt, map.ground);
    background(420, ['tokio', 'moderno', 'moderno'], { near: 27, reach: 170, y: map.ground, tall: 1.25, allowed: (x, z) => !isOverWater(x, z) });
    // farolas de las calles de abajo
    const [left, front, right, back] = boundsOf(110);
    for (let k = 0; k < 480; k++) {
      const [x, z] = [between(left, right), between(front, back)];
      if (distanceToTrack(x, z) > 24 && !isOverWater(x, z)) light([x, map.ground + 6, z], random() < 0.7 ? WARM : COLD, 170, { range: 26, halo: 0.8 });
    }
  }
  const bridgeSamples = samples.filter((_, i) => track.zoneAt(i * step) === 'bridge');
  const isOverWater = (x, z) => bridgeSamples.some(s => (s.x - x) ** 2 + (s.z - z) ** 2 < 85 ** 2);
  /** Puente colgante: dos torres, cables principales y tirantes con bombillas. */
  function buildBridge() {
    const start = samples.indexOf(bridgeSamples[0]) * step;
    const span = bridgeSamples.length * step;
    const [low, high] = [2.2, 32];
    const cableY = z => {
      const t = (z - start) / span;
      if (t < 0.2) return lerp(low, high, (t / 0.2) ** 1.4);
      if (t > 0.8) return lerp(low, high, ((1 - t) / 0.2) ** 1.4);
      return lerp(4, high, ((t - 0.5) / 0.3) ** 2);
    };
    for (const z of [0.2, 0.8].map(t => start + span * t)) {
      both(side => {
        ground.box(beside(z, side * (edge + 2), -22), 2.6, 56, 2, '#e3e6ea', M.painted);
        for (let y = 3; y < 32; y += 7) light(at(beside(z, side * (edge + 0.4), y), -2.6, 0, 0), [0.55, 0.72, 1], 60, { range: 15 });
      });
      for (const y of [11, 22, 31]) ground.box(beside(z, 0, y), 1.9, 1.7, edge * 2 + 4, '#e3e6ea', M.painted);
      halos.push({ p: at(beside(z, 0, 36), 0, 0, 0), color: [1, 0.06, 0.04], size: 2.2 });
    }
    both(side => {
      const x = side * (edge + 1.4);
      for (let z = start; z < start + span; z += 5) {
        const [a, b] = [z, Math.min(z + 5, start + span)].map(v => at(beside(v, x, cableY(v)), 0, 0, 0));
        const up = p => [p[0], p[1] + 0.32, p[2]];
        ground.quad(a, b, up(b), up(a), '#d8dde8', M.painted);
        ground.box(beside(z, x, 0.6), 0.06, Math.max(0.1, cableY(z) - 0.6), 0.06, '#aab0bc', M.zinc);
        halos.push({ p: up(a), color: [0.75, 0.88, 1], size: 0.4 });
      }
    });
  }

  /* ---------- Montaña ---------- */
  function groundHeight(x, z) {
    let [nearest, weights, height] = [Infinity, 0, 0];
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
    const SIZE = 5;
    const [left, near, right, far] = boundsOf(125);
    const grid = [];
    for (let z = near; z <= far; z += SIZE) {
      const line = [];
      for (let x = left; x <= right; x += SIZE) line.push([x, groundHeight(x, z), z]);
      grid.push(line);
    }
    ground.surface(grid, '#b0a890', M.earth, { flip: true, crease: 0, uvOf: face => face.map(p => [p[0], p[2]]) });
    both(side => along(4, ['forest', 'shrine', 'village'], z => put('quitamiedos', facing(z, side, edge + 0.12, 0), { power: 0 })));

    const planted = new Map();
    const cellOf = (x, z) => `${Math.floor(x / 4)},${Math.floor(z / 4)}`;
    for (let k = 0; k < 15000 && planted.size < 4000; k++) {
      const s = track.nearest(random() * length);
      const [x, , z] = across(s, pick([-1, 1]) * (halfWidth + 3.4 + random() ** 1.7 * 62));
      if (planted.has(cellOf(x, z)) || distanceToTrack(x, z) < halfWidth + 3.2) continue;
      planted.set(cellOf(x, z), true);
      const isCedar = random() < 0.6;
      const scale = between(0.8, 1.35);
      const autumn = pick(['#ffffff', '#ffd9b0', '#ffb890', '#e8ffd0']);
      put(isCedar ? `cedro_${1 + Math.floor(random() * 2)}` : `arce_${1 + Math.floor(random() * 2)}`, place(x, groundHeight(x, z) - 0.25, z, { heading: random() * 6.28 }), { tint: isCedar ? linear(pick(['#ffffff', '#dfe8d8', '#c8d8c8'])) : linear(autumn), stretch: scale, power: 0 });
    }
    along(15, ['shrine'], (z, i) => {
      put('torii', beside(z, 0, -0.1), { power: 12 });
      both(side => {
        put('farol_piedra', facing(z + 7.5, side, edge + 1.8, -0.1), { power: 0 });
        light(at(facing(z + 7.5, side, edge + 1.8), 0.3, 1.5, 0), [1, 0.5, 0.18], 14, { range: 10, halo: 0.6 });
        light(at(beside(z, side * (edge - 0.4), 1), -1.6, 0, 0), [1, 0.44, 0.18], 26, { range: 13 });
      });
    });
    both(side => along(17, ['village'], z => {
      const m = facing(z + between(-2, 2), side, edge + between(5, 7), -0.2, between(-0.06, 0.06));
      if (random() < 0.15 || distanceToTrack(...[at(m, -5, 0, 0)].flatMap(p => [p[0], p[2]])) < edge + 6) return;
      put(`casa_madera_${1 + Math.floor(random() * 2)}`, m, { lit: 0.8, power: 12 });
      light(at(m, 1.6, 2.2, 0), WARM, 40, { range: 13 });
      if (random() < 0.35) put('vending', facing(z + 7, side, edge + 2.4, -0.05), { power: 10, sign: `vending${Math.floor(random() * 4)}` });
    }, side > 0 ? 6 : 0));
  }

  /* ---------- Puerto ---------- */
  const CONTAINERS = ['#a8432e', '#2f5f8a', '#3d7355', '#b8862c', '#9aa0a8', '#2f8f8a', '#cfcabd', '#3f6aa0', '#c4622a'].map(hex => linear(hex).map(v => v * 1.8));
  function buildDocks() {
    both(side => {
      along(13, ['docks', 'cranes'], z => {
        const s = track.nearest(z);
        if (s.curve * side > 0.012 && Math.abs(s.curve) > 0.02) return;
        for (let line = 0; line < 3; line++) {
          const high = 1 + Math.floor(random() * (line + 2.4));
          for (let level = 0; level < high; level++) {
            const m = beside(z, side * (edge + 3 + line * 2.9), level * 2.6, between(-0.01, 0.01));
            if (distanceToTrack(m[12], m[14]) < edge + 2.2) break;
            put(random() < 0.16 ? 'contenedor_corto' : 'contenedor', m, { tint: pick(CONTAINERS), power: 0 });
          }
        }
        if (random() < 0.12) panel(beside(z, side * (edge + 1.5), 7.9, Math.PI), 4.8, 1.8, `h${Math.floor(random() * 12)}`, { color: linear(pick(NEONS)), power: 30 });
      }, 6);
      along(BAY * 6, ['warehouse'], z => {
        const m = facing(z, side, edge + 5, 0.05);
        if (distanceToTrack(...[at(m, -9, 0, 0)].flatMap(p => [p[0], p[2]])) < edge + 11) return;
        const tint = linear(pick(['#8fa0a8', '#a89a86', '#7f8a80', '#9a8f8c']));
        for (let k = 0; k < 6; k++) {
          const cut = shifted(m, 0, 0, (k - 2.5) * BAY);
          put(k % 3 === 1 ? 'nave_puerta' : 'nave_muro', cut, { tint, power: 14 });
          put('nave_remate', shifted(cut, 0, nave, 0), { tint, power: 14 });
        }
        ground.box(shifted(m, -9.1, 0, 0), 18, nave + 0.8, BAY * 6, '#83878a', M.painted);
        light(at(m, 2, 5.4, 0), WARM, 120, { range: 22, down: true, halo: 0.7 });
      });
    });
    along(62, ['cranes'], z => {
      put('grua_portico', beside(z, 0, 0), { power: 30 });
      both(side => light(at(beside(z, side * (halfWidth + 3), 17), 0, 0, 0), COLD, 700, { range: 42, down: true, halo: 1.6 }));
    }, 30);
    furniture(['docks', 'cranes', 'warehouse'], [{ name: 'cono', chance: 0.12, away: 1.2 }, { name: 'valla_obra', chance: 0.05, away: 1.3 }, { name: 'furgoneta', chance: 0.02, away: 2.6, turn: 1.57 }], 9);
    bigGround('#9c9a94', M.asphalt, map.ground - 0.06, (x, z) => distanceToTrack(x, z) > 90);
    background(110, ['moderno'], { near: 130, reach: 260, tall: 1.2 });
  }
  const nave = kit.data.nave_muro?.alto ?? 7.5;

  /* ---------- Suelo, salida y señales ---------- */
  const lowest = Math.min(...samples.map(s => s.y));
  function bigGround(color, material, y, isWater = isOverWater) {
    const [left, near, right, far] = boundsOf(420);
    const SIZE = 22;
    for (let x = left; x < right; x += SIZE) {
      for (let z = near; z < far; z += SIZE) {
        const wet = isWater(x + SIZE / 2, z + SIZE / 2);
        const h = y - (wet ? 1.6 : 0);
        const corners = [[x, z + SIZE], [x + SIZE, z + SIZE], [x + SIZE, z], [x, z]];
        ground.quad(...corners.map(([a, b]) => [a, h, b]), wet ? '#ffffff' : color, wet ? M.water : material, corners);
      }
    }
  }
  function buildStart() {
    both(side => {
      ground.box(beside(2, side * (edge + 0.5), 0), 0.6, 7.2, 0.6, '#2a2a2e', M.painted);
      ground.box(beside(1.66, side * (edge + 0.5), 0.3), 0.04, 6.4, 0.08, '#ff2d78', M.lamp);
      light(at(beside(0, side * (edge - 0.6), 4), 0, 0, 0), linear('#ff2d78'), 40, { range: 15 });
    });
    ground.box(beside(2, 0, 6.7), 0.8, 2.4, edge * 2 + 1.6, '#232327', M.painted);
    panel(beside(1.5, 0, 6.8, Math.PI), Math.min(14.2, edge * 2), 2.15, 'start');
    for (const x of [-5, 0, 5]) light(at(beside(-1, x, 6), 0, 0, 0), COLD, 60, { range: 15, down: true });
  }
  function buildArrows() {
    for (const corner of track.corners) {
      const count = clamp(Math.round((corner.end - corner.start) / 8), 2, 5);
      for (let i = 0; i < count; i++) {
        const z = lerp(corner.start + 4, corner.end + 4, i / (count - 1));
        if (track.zoneAt(z) === 'tunnel') continue;
        const m = beside(z, -corner.side * (edge + 0.55), 1, Math.PI + corner.side * 0.5);
        ground.box(shifted(m, -0.1, -1, 0), 0.08, 1.1, 0.08, '#7b7e87', M.zinc);
        panel(m, 2, 2, corner.side > 0 ? 'arrowR' : 'arrowL', { color: [1, 0.5, 0.1], power: 5 });
      }
    }
  }

  /* ---------- Montaje ---------- */
  buildRoad();
  buildLamps();
  buildStart();
  buildArrows();
  ({ neon: buildTokyo, londres: buildLondon, anillo: buildHighway, touge: buildMountain, puerto: buildDocks })[map.id]();
  if (bridgeSamples.length) buildBridge();
  if (map.id === 'neon' || map.id === 'londres') bigGround('#8b8984', M.asphalt, lowest - 0.25, () => false);

  return finish();
}
