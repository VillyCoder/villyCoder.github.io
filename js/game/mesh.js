// Matrices y constructor de mallas: cajas, cilindros, piezas torneadas y superficies suaves.
import { toRgb } from './util.js';

/* ---------- Matrices 4 × 4 por columnas, como las quiere WebGL ---------- */
export function multiply(a, b, out = new Float32Array(16)) {
  for (let column = 0; column < 4; column++) {
    for (let row = 0; row < 4; row++) {
      let sum = 0;
      for (let k = 0; k < 4; k++) sum += a[k * 4 + row] * b[column * 4 + k];
      out[column * 4 + row] = sum;
    }
  }
  return out;
}
export function perspective(fovY, aspect, near, far) {
  const f = 1 / Math.tan(fovY / 2);
  const depth = near - far;
  return new Float32Array([f / aspect, 0, 0, 0, 0, f, 0, 0, 0, 0, (near + far) / depth, -1, 0, 0, (2 * near * far) / depth, 0]);
}
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const subtract = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export function normalize(v) {
  const length = Math.hypot(...v) || 1;
  return [v[0] / length, v[1] / length, v[2] / length];
}
/** Cámara en `eye` mirando a `target`; `roll` inclina el horizonte. */
export function lookAt(eye, target, roll = 0) {
  const back = normalize(subtract(eye, target));
  let right = normalize(cross([0, 1, 0], back));
  let up = cross(back, right);
  if (roll) {
    const [c, s] = [Math.cos(roll), Math.sin(roll)];
    const tilted = right.map((v, i) => v * c + up[i] * s);
    up = up.map((v, i) => v * c - right[i] * s);
    right = tilted;
  }
  return new Float32Array([
    right[0], up[0], back[0], 0,
    right[1], up[1], back[1], 0,
    right[2], up[2], back[2], 0,
    -dot(right, eye), -dot(up, eye), -dot(back, eye), 1,
  ]);
}

/**
 * Coloca una pieza: el morro apunta a +x, el lado derecho a +z y arriba es +y.
 * `heading` gira en el suelo, `pitch` levanta el morro y `roll` inclina hacia la derecha.
 */
export function place(x, y, z, { heading = 0, pitch = 0, roll = 0, scale = 1 } = {}) {
  const [ch, sh, cp, sp, cr, sr] = [heading, pitch, roll].flatMap(a => [Math.cos(a), Math.sin(a)]);
  const [sx, sy, sz] = Array.isArray(scale) ? scale : [scale, scale, scale];
  const forward = [ch * cp, sp, sh * cp];
  const flatRight = [-sh, 0, ch];
  const flatUp = cross(flatRight, forward);
  const right = flatRight.map((v, i) => v * cr - flatUp[i] * sr);
  const up = flatUp.map((v, i) => v * cr + flatRight[i] * sr);
  return new Float32Array([
    forward[0] * sx, forward[1] * sx, forward[2] * sx, 0,
    up[0] * sy, up[1] * sy, up[2] * sy, 0,
    right[0] * sz, right[1] * sz, right[2] * sz, 0,
    x, y, z, 1,
  ]);
}
/** Inversa de una matriz, por eliminación de Gauss. */
export function invert(m) {
  // filas de [m | identidad], en doble precisión
  const rows = [0, 1, 2, 3].map(r => [m[r], m[4 + r], m[8 + r], m[12 + r], ...[0, 1, 2, 3].map(c => Number(c === r))]);
  for (let c = 0; c < 4; c++) {
    const pivot = rows.slice(c).reduce((a, b) => (Math.abs(b[c]) > Math.abs(a[c]) ? b : a));
    rows.splice(rows.indexOf(pivot), 1);
    rows.splice(c, 0, pivot);
    const scale = pivot[c];
    pivot.forEach((v, i) => (pivot[i] = v / scale));
    rows.forEach((row, r) => {
      const factor = row[c];
      if (r !== c) row.forEach((v, i) => (row[i] = v - factor * pivot[i]));
    });
  }
  return new Float32Array([0, 1, 2, 3].flatMap(c => rows.map(row => row[4 + c])));
}
export const IDENTITY = place(0, 0, 0);
export const transform = (m, [x, y, z]) => [
  m[0] * x + m[4] * y + m[8] * z + m[12],
  m[1] * x + m[5] * y + m[9] * z + m[13],
  m[2] * x + m[6] * y + m[10] * z + m[14],
];

/* ---------- Mallas ---------- */
export const VERTEX_BYTES = 32; // posición 12, uv 8, normal y material 4, color 4, luz fija 4
const CELL = 110; // m: lado de los trozos en que se parte el mundo para no pintar lo que no se ve
const LIGHT_RANGE = 6; // luz máxima que cabe en un vértice

/**
 * Reúne triángulos sueltos. Cada vértice es { p, n, uv }; `n` puede faltar y se calcula de la cara.
 * `material` es un número que interpreta el sombreador.
 */
export function makeMesh() {
  const corners = []; // [p, normal, uv, color, material]
  const rgbCache = new Map();
  const toColor = color => {
    if (typeof color !== 'string') return color;
    if (!rgbCache.has(color)) rgbCache.set(color, toRgb(color));
    return rgbCache.get(color);
  };

  function triangle(a, b, c, color, material = 0, uvs = null, normals = null) {
    const rgb = toColor(color);
    const flat = normals ? null : normalize(cross(subtract(b, a), subtract(c, a)));
    [a, b, c].forEach((p, i) => corners.push([p, normals ? normals[i] : flat, uvs ? uvs[i] : [0, 0], rgb, material]));
  }
  /** Cuadrilátero a-b-c-d en orden antihorario visto de frente. */
  function quad(a, b, c, d, color, material, uvs, normals) {
    triangle(a, b, c, color, material, uvs && [uvs[0], uvs[1], uvs[2]], normals && [normals[0], normals[1], normals[2]]);
    triangle(a, c, d, color, material, uvs && [uvs[0], uvs[2], uvs[3]], normals && [normals[0], normals[2], normals[3]]);
  }
  /** Caja de w (x) × h (y) × d (z), centrada y apoyada en y = 0. */
  function box(m, w, h, d, color, material, top = color) {
    const [x, z] = [w / 2, d / 2];
    const p = (sx, y, sz) => transform(m, [sx * x, y, sz * z]);
    const uv = (width, height) => [[0, 0], [width, 0], [width, height], [0, height]];
    quad(p(1, 0, 1), p(1, 0, -1), p(1, h, -1), p(1, h, 1), color, material, uv(d, h));
    quad(p(-1, 0, -1), p(-1, 0, 1), p(-1, h, 1), p(-1, h, -1), color, material, uv(d, h));
    quad(p(-1, 0, 1), p(1, 0, 1), p(1, h, 1), p(-1, h, 1), color, material, uv(w, h));
    quad(p(1, 0, -1), p(-1, 0, -1), p(-1, h, -1), p(1, h, -1), color, material, uv(w, h));
    quad(p(-1, h, 1), p(1, h, 1), p(1, h, -1), p(-1, h, -1), top, material, uv(w, d));
    quad(p(-1, 0, -1), p(1, 0, -1), p(1, 0, 1), p(-1, 0, 1), color, material, uv(w, d));
  }
  /** Superficie de una rejilla de puntos [fila][columna] con normales suaves; `flip` le da la vuelta. */
  function surface(grid, color, material, { flip = false, crease = 0.6, uvOf = null } = {}) {
    const faces = [];
    for (let i = 0; i < grid.length - 1; i++) {
      for (let j = 0; j < grid[0].length - 1; j++) {
        const q = [grid[i][j], grid[i][j + 1], grid[i + 1][j + 1], grid[i + 1][j]];
        faces.push(flip ? q.reverse() : q);
      }
    }
    smoothFaces(faces, color, material, crease, uvOf);
  }
  /** Caras con normales promediadas entre vecinas, salvo donde el pliegue pasa de `crease` (coseno). */
  function smoothFaces(faces, color, material, crease = 0.6, uvOf = null) {
    const key = p => `${Math.round(p[0] * 500)},${Math.round(p[1] * 500)},${Math.round(p[2] * 500)}`;
    const around = new Map();
    const normals = faces.map(([a, b, c, d]) => cross(subtract(c, a), subtract(d ?? c, b)));
    faces.forEach((face, i) => {
      const unit = normalize(normals[i]);
      for (const p of face) {
        const k = key(p);
        if (!around.has(k)) around.set(k, []);
        around.get(k).push([normals[i], unit]);
      }
    });
    faces.forEach((face, i) => {
      if (Math.hypot(...normals[i]) < 1e-9) return;
      const unit = normalize(normals[i]);
      const smooth = face.map(p => {
        const sum = [0, 0, 0];
        for (const [weighted, other] of around.get(key(p))) {
          if (dot(unit, other) < crease) continue;
          for (let axis = 0; axis < 3; axis++) sum[axis] += weighted[axis];
        }
        return normalize(sum);
      });
      quad(...face, color, material, uvOf?.(face, unit), smooth);
    });
  }
  /** Pieza torneada: perfil de [radio, altura] girado alrededor del eje y de `m`. */
  function lathe(m, profile, sides, color, material, options) {
    const grid = profile.map(([radius, y]) =>
      Array.from({ length: sides + 1 }, (_, i) => {
        const angle = ((i % sides) / sides) * Math.PI * 2;
        return transform(m, [Math.cos(angle) * radius, y, Math.sin(angle) * radius]);
      }),
    );
    surface(grid, color, material, options);
  }
  const cylinder = (m, bottom, top, h, sides, color, material) =>
    lathe(m, [[0, h], [top, h], [bottom, 0]], sides, color, material);
  /** Bola achatable con ruido para copas de árbol y rocas. */
  function blob(m, radius, color, material, { rings = 4, sides = 7, rough = 0, random = Math.random } = {}) {
    const grid = Array.from({ length: rings + 1 }, (_, i) => {
      const polar = (i / rings) * Math.PI;
      const row = Array.from({ length: sides }, (_, j) => {
        const angle = ((j + (i % 2) / 2) / sides) * Math.PI * 2;
        const r = radius * (1 + (random() - 0.5) * rough);
        return transform(m, [Math.sin(polar) * Math.cos(angle) * r, Math.cos(polar) * r, Math.sin(polar) * Math.sin(angle) * r]);
      });
      return [...row, row[0]];
    });
    surface(grid, color, material, { crease: -1 });
  }

  /**
   * Datos para la GPU, agrupados en trozos del mundo con su esfera envolvente.
   * `lightAt(p, n, material)` da la luz fija [r, g, b] que recibe cada vértice.
   */
  function build(lightAt = () => [0, 0, 0]) {
    const count = corners.length;
    const cells = new Map();
    for (let i = 0; i < count; i += 3) {
      const [x, , z] = corners[i][0];
      const key = `${Math.floor(x / CELL)},${Math.floor(z / CELL)}`;
      if (!cells.has(key)) cells.set(key, []);
      cells.get(key).push(i);
    }
    const buffer = new ArrayBuffer(count * VERTEX_BYTES);
    const floats = new Float32Array(buffer);
    const bytes = new Uint8Array(buffer);
    const signed = new Int8Array(buffer);
    const chunks = [];
    let vertex = 0;
    for (const triangles of cells.values()) {
      const [low, high] = [[1e9, 1e9, 1e9], [-1e9, -1e9, -1e9]];
      const start = vertex;
      for (const first of triangles) {
        for (let i = first; i < first + 3; i++) {
          const [p, n, uv, rgb, material] = corners[i];
          floats.set([p[0], p[1], p[2], uv[0], uv[1]], vertex * 8);
          const at = vertex * VERTEX_BYTES + 20;
          signed.set([n[0] * 127, n[1] * 127, n[2] * 127, material], at);
          bytes.set([rgb[0], rgb[1], rgb[2], 255], at + 4);
          const light = lightAt(p, n, material);
          bytes.set(light.map(v => Math.min(255, Math.sqrt(v / LIGHT_RANGE) * 255)), at + 8);
          for (let axis = 0; axis < 3; axis++) {
            low[axis] = Math.min(low[axis], p[axis]);
            high[axis] = Math.max(high[axis], p[axis]);
          }
          vertex++;
        }
      }
      const center = low.map((v, axis) => (v + high[axis]) / 2);
      chunks.push({ start, count: vertex - start, center, radius: Math.hypot(...subtract(high, center)) });
    }
    return { buffer, chunks, count };
  }

  return { triangle, quad, box, surface, smoothFaces, lathe, cylinder, blob, build, get size() { return corners.length; } };
}
