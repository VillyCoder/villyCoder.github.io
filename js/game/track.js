// Convierte las esquinas de un mapa en un circuito cerrado en 3D: posición, rumbo, curvatura y peralte
// cada dos metros, más la trazada ideal que siguen los rivales. Sin DOM, para probarlo con node.
import { atan2, cos, length2, sin, tan, wrapAngle } from './dmath.js';
import { clamp, lerp } from './util.js';

const STEP = 2; // m entre muestras
const LINE_MARGIN = 1.7; // m que la trazada deja hasta el borde
const HARD_CORNER = 0.014; // curvatura (1/m) a partir de la cual se señaliza la curva

/** Suaviza en círculo una lista de números. */
function smooth(values, passes) {
  let current = values;
  const n = values.length;
  for (let p = 0; p < passes; p++) {
    current = current.map((v, i) => (current[(i + n - 1) % n] + 2 * v + current[(i + 1) % n]) / 4);
  }
  return current;
}

/** Recorre rectas y arcos y devuelve puntos [x, z, altura] muy juntos. */
function trace(path) {
  const n = path.length;
  const corners = path.map(([x, z, y, radius], i) => {
    const [px, pz] = path[(i + n - 1) % n];
    const [nx, nz] = path[(i + 1) % n];
    const before = atan2(z - pz, x - px);
    const after = atan2(nz - z, nx - x);
    const turn = wrapAngle(after - before);
    const cut = Math.abs(radius * tan(turn / 2)); // lo que el arco se come de cada recta
    return { x, z, y, radius, before, turn, cut };
  });
  const points = [];
  corners.forEach((c, i) => {
    const next = corners[(i + 1) % n];
    const start = [c.x - cos(c.before) * c.cut, c.z - sin(c.before) * c.cut];
    const pieces = Math.max(1, Math.ceil(Math.abs(c.turn) * c.radius));
    const side = Math.sign(c.turn);
    const center = [start[0] - sin(c.before) * c.radius * side, start[1] + cos(c.before) * c.radius * side];
    for (let k = 0; k <= pieces && c.radius; k++) {
      const angle = c.before + (c.turn * k) / pieces;
      points.push([center[0] + sin(angle) * c.radius * side, center[1] - cos(angle) * c.radius * side, c.y]);
    }
    if (!c.radius) points.push([c.x, c.z, c.y]);
    const from = points.at(-1);
    const heading = atan2(next.z - c.z, next.x - c.x);
    const to = [next.x - cos(heading) * next.cut, next.z - sin(heading) * next.cut];
    const distance = length2(to[0] - from[0], to[1] - from[1]);
    for (let d = 1; d < distance - 0.5; d++) {
      const t = d / distance;
      points.push([lerp(from[0], to[0], t), lerp(from[1], to[1], t), lerp(c.y, next.y, t)]);
    }
  });
  return points;
}

/** Los mismos puntos, repartidos por igual. */
function resample(points) {
  const distances = [0];
  points.forEach((p, i) => {
    const q = points[(i + 1) % points.length];
    distances.push(distances[i] + length2(q[0] - p[0], q[1] - p[1]));
  });
  const total = distances.at(-1);
  const count = Math.round(total / STEP);
  const result = [];
  for (let i = 0, j = 0; i < count; i++) {
    const s = (i * total) / count;
    while (distances[j + 1] <= s) j++;
    const t = (s - distances[j]) / (distances[j + 1] - distances[j]);
    const q = points[(j + 1) % points.length];
    result.push(points[j].map((v, axis) => lerp(v, q[axis], t)));
  }
  return result;
}

/** Trazada ideal: la línea que menos se dobla sin salirse del asfalto. Devuelve su x en cada muestra. */
function racingLine(samples, limit) {
  const n = samples.length;
  const offsets = new Float64Array(n);
  const at = i => {
    const s = samples[(i + n) % n];
    const x = offsets[(i + n) % n];
    return [s.x + s.rx * x, s.z + s.rz * x];
  };
  for (let pass = 0; pass < 700; pass++) {
    const bending = pass > 160; // primero acorta camino y luego redondea
    for (let i = 0; i < n; i++) {
      const [ax, az] = at(i - 1);
      const [bx, bz] = at(i + 1);
      let x = (ax + bx) / 2;
      let z = (az + bz) / 2;
      if (bending) {
        const [cx, cz] = at(i - 2);
        const [dx, dz] = at(i + 2);
        x = (4 * (ax + bx) - cx - dx) / 6;
        z = (4 * (az + bz) - cz - dz) / 6;
      }
      const s = samples[i];
      offsets[i] = clamp((x - s.x) * s.rx + (z - s.z) * s.rz, -limit, limit);
    }
  }
  return offsets;
}

export function buildTrack(map) {
  const raw = resample(trace(map.path));
  const [xs, zs, ys] = [0, 1, 2].map(axis => smooth(raw.map(p => p[axis]), axis === 2 ? 160 : 14));
  const n = xs.length;
  const next = i => (i + 1) % n;
  const previous = i => (i + n - 1) % n;

  const length = xs.reduce((sum, x, i) => sum + length2(xs[next(i)] - x, zs[next(i)] - zs[i]), 0);
  const step = length / n; // tras suavizar, las muestras siguen casi equidistantes
  const headings = xs.map((_, i) => atan2(zs[next(i)] - zs[previous(i)], xs[next(i)] - xs[previous(i)]));
  const curves = smooth(headings.map((_, i) => wrapAngle(headings[next(i)] - headings[previous(i)]) / (2 * step)), 4);
  const banks = smooth(curves.map(k => clamp(k * 3, -0.07, 0.07) * (map.banked ?? 1)), 14);

  const samples = xs.map((x, i) => ({
    x,
    y: ys[i],
    z: zs[i],
    heading: headings[i],
    tx: cos(headings[i]),
    tz: sin(headings[i]),
    rx: -sin(headings[i]),
    rz: cos(headings[i]),
    curve: curves[i], // positiva: gira a la derecha
    bank: banks[i],
    slope: (ys[next(i)] - ys[previous(i)]) / (2 * step),
  }));
  const line = racingLine(samples, map.halfWidth - LINE_MARGIN);
  samples.forEach((s, i) => (s.line = line[i]));

  const wrap = z => ((z % length) + length) % length;
  const nearest = z => samples[Math.floor(wrap(z) / step) % n];

  /** Muestra interpolada en la distancia z, escrita en `out` para no crear basura en cada fotograma. */
  function sampleAt(z, out = {}) {
    const f = wrap(z) / step;
    const i = Math.floor(f) % n;
    const t = f - Math.floor(f);
    const a = samples[i];
    const b = samples[next(i)];
    out.x = lerp(a.x, b.x, t);
    out.y = lerp(a.y, b.y, t);
    out.z = lerp(a.z, b.z, t);
    out.heading = a.heading + wrapAngle(b.heading - a.heading) * t;
    out.rx = -sin(out.heading);
    out.rz = cos(out.heading);
    out.curve = lerp(a.curve, b.curve, t);
    out.bank = lerp(a.bank, b.bank, t);
    out.slope = lerp(a.slope, b.slope, t);
    out.line = lerp(a.line, b.line, t);
    return out;
  }

  /** Distancia con signo de b a a por el camino corto. */
  function gap(a, b) {
    const d = wrap(a - b);
    return d > length / 2 ? d - length : d;
  }

  const scratch = {};
  const groundAt = (z, x) => {
    const s = sampleAt(z, scratch);
    return s.y - x * s.bank;
  };
  /** Ambiente (calle, túnel, bosque…) en la distancia z. */
  const zoneAt = z => map.zones.findLast(([from]) => wrap(z) / length >= from)[1];

  /** Curvas que merecen señal: dónde empiezan, dónde acaban y a qué lado giran. */
  const corners = [];
  samples.forEach((s, i) => {
    if (Math.abs(s.curve) < HARD_CORNER) return;
    const last = corners.at(-1);
    const z = i * step;
    if (last && last.side === Math.sign(s.curve) && z - last.end < 6) last.end = z;
    else corners.push({ start: z, end: z, side: Math.sign(s.curve) });
  });

  const halfWidth = map.halfWidth;
  return { map, samples, step, length, halfWidth, wallX: halfWidth + 0.55, corners, sampleAt, nearest, wrap, gap, groundAt, zoneAt };
}
