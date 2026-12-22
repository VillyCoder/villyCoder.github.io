// Carrocerías: cada modelo es una lista de medidas a lo largo del coche que se convierte en chapa curva.
// En metros: x hacia el morro, y hacia arriba, z a la derecha. La pintura se proyecta desde el lado,
// desde arriba, de frente y por detrás; livery.js dibuja sobre esas mismas vistas.
import { makeMesh, place } from './mesh.js';
import { clamp, lerp, smoothstep } from './util.js';

/** Materiales que entiende el sombreador de coches (ver shaders.js). */
const M = { paint: 0, trim: 1, rubber: 2, rim: 3, led: 4, disc: 5, chrome: 6 };

export const WHEEL = { radius: 0.335, width: 0.255, arch: 0.385 };

/** Vistas de la pintura dentro de una textura de 1024 × 1344, a 222 píxeles por metro. */
export const VIEWS = {
  scale: 222,
  width: 1024,
  height: 1344,
  left: [0, 0, 1024, 304],
  right: [0, 304, 1024, 304],
  top: [0, 608, 1024, 432],
  front: [0, 1040, 432, 304],
  rear: [512, 1040, 432, 304],
};
const HALF = { x: 1024 / 444, z: 432 / 444 }; // media vista, en metros

// Cada fila de `body`: x, bajo, semiancho, hombro y capó. `cabin`: base del parabrisas, techo delante,
// techo detrás y base de la luneta. Los nombres de los modelos son inventados.
export const SHAPES = {
  kitsune: {
    front: 1.3, rear: -1.24, track: 0.8, inner: 0.5, flare: 0.05,
    body: [
      [2.2, 0.27, 0.6, 0.5, 0.52], [2.13, 0.2, 0.76, 0.56, 0.6], [1.95, 0.17, 0.86, 0.61, 0.68], [1.6, 0.17, 0.91, 0.68, 0.76], [1.1, 0.17, 0.91, 0.73, 0.82],
      [0.6, 0.17, 0.88, 0.75, 0.87], [0, 0.17, 0.87, 0.77, 0.88], [-0.7, 0.17, 0.89, 0.8, 0.9], [-1.25, 0.18, 0.935, 0.84, 0.92], [-1.8, 0.22, 0.91, 0.84, 0.92],
      [-2.1, 0.22, 0.84, 0.82, 0.89], [-2.2, 0.25, 0.76, 0.76, 0.8],
    ],
    cabin: [0.82, 0.02, -0.55, -1.72], roof: 1.24, belt: 0.72, roofWidth: 0.53, belly: 0.86,
    boxy: 0, lights: 'finos', tail: 'redondos', wing: 'gt', scoop: false, hoodVent: true,
  },
  raijin: {
    front: 1.36, rear: -1.33, track: 0.82, inner: 0.5, flare: 0.055,
    body: [
      [2.26, 0.26, 0.72, 0.55, 0.57], [2.2, 0.19, 0.84, 0.62, 0.66], [2.0, 0.16, 0.91, 0.68, 0.75], [1.6, 0.16, 0.945, 0.75, 0.83], [1.1, 0.16, 0.93, 0.79, 0.88],
      [0.6, 0.16, 0.9, 0.8, 0.92], [0, 0.16, 0.89, 0.82, 0.93], [-0.7, 0.16, 0.91, 0.84, 0.95], [-1.3, 0.17, 0.955, 0.88, 0.98], [-1.85, 0.2, 0.94, 0.89, 0.99],
      [-2.15, 0.21, 0.89, 0.88, 0.97], [-2.24, 0.24, 0.82, 0.82, 0.88],
    ],
    cabin: [0.86, 0.1, -0.72, -1.62], roof: 1.33, belt: 0.75, roofWidth: 0.56, belly: 0.87,
    boxy: 0.35, lights: 'cuadrados', tail: 'cuatro', wing: 'alto', scoop: false, hoodVent: true,
  },
  hayabi: {
    front: 1.3, rear: -1.27, track: 0.79, inner: 0.49, flare: 0.05,
    body: [
      [2.2, 0.28, 0.7, 0.58, 0.6], [2.13, 0.21, 0.81, 0.66, 0.69], [1.95, 0.18, 0.88, 0.72, 0.78], [1.6, 0.18, 0.915, 0.78, 0.86], [1.1, 0.18, 0.905, 0.82, 0.91],
      [0.6, 0.18, 0.88, 0.84, 0.95], [0, 0.18, 0.875, 0.86, 0.96], [-0.7, 0.18, 0.88, 0.88, 0.98], [-1.27, 0.19, 0.92, 0.91, 1.0], [-1.8, 0.22, 0.9, 0.92, 1.01],
      [-2.1, 0.22, 0.85, 0.91, 0.99], [-2.2, 0.25, 0.78, 0.84, 0.9],
    ],
    cabin: [0.95, 0.22, -0.78, -1.5], roof: 1.42, belt: 0.74, roofWidth: 0.56, belly: 0.88,
    boxy: 0.6, lights: 'rasgados', tail: 'bloques', wing: 'rally', scoop: true, hoodVent: false,
  },
  onibi: {
    front: 1.22, rear: -1.2, track: 0.75, inner: 0.46, flare: 0.075,
    body: [
      [2.12, 0.28, 0.72, 0.56, 0.58], [2.08, 0.2, 0.8, 0.64, 0.67], [1.9, 0.18, 0.835, 0.7, 0.75], [1.5, 0.18, 0.84, 0.76, 0.82], [1.0, 0.18, 0.84, 0.79, 0.86],
      [0.6, 0.18, 0.835, 0.8, 0.88], [0, 0.18, 0.835, 0.81, 0.89], [-0.7, 0.18, 0.835, 0.83, 0.9], [-1.2, 0.19, 0.84, 0.85, 0.92], [-1.75, 0.22, 0.83, 0.86, 0.93],
      [-2.0, 0.22, 0.8, 0.86, 0.92], [-2.08, 0.25, 0.74, 0.78, 0.84],
    ],
    cabin: [0.72, 0.1, -0.7, -1.78], roof: 1.31, belt: 0.72, roofWidth: 0.55, belly: 0.9,
    lights: 'cuadrados', tail: 'barra', boxy: 1, wing: 'cola', scoop: false, hoodVent: false,
  },
};

/** Curva suave (Hermite) por los puntos de una columna de la tabla. */
function sampler(rows, column) {
  return x => {
    let i = rows.findIndex((row, k) => k < rows.length - 1 && x >= rows[k + 1][0]);
    if (i < 0) i = rows.length - 2;
    const at = k => rows[clamp(k, 0, rows.length - 1)];
    const [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    const width = c[0] - b[0];
    const t = clamp((x - b[0]) / width, 0, 1);
    const slope = (p, q) => (p === q ? 0 : ((q[column] - p[column]) / (q[0] - p[0])) * width);
    const [m0, m1] = [slope(a, c), slope(b, d)];
    const [t2, t3] = [t * t, t * t * t];
    return b[column] * (2 * t3 - 3 * t2 + 1) + m0 * (t3 - 2 * t2 + t) + c[column] * (3 * t2 - 2 * t3) + m1 * (t3 - t2);
  };
}

/** Perfiles de un modelo como funciones de x; también los usa la pintura para colocar ventanas y faros. */
export function profileOf(shape) {
  const { body, cabin, roof, front, rear } = shape;
  const [base, width, shoulder, deck] = [1, 2, 3, 4].map(column => sampler(body, column));
  const bulge = x => Math.exp(-(((x - front) / 0.42) ** 2)) + Math.exp(-(((x - rear) / 0.46) ** 2));
  const [glassFront, roofFront, roofRear, glassRear] = cabin;
  const roofLine = x => {
    const arch = roof - 0.035 * ((x - (roofFront + roofRear) / 2) / 0.6) ** 2;
    if (x > roofFront) return lerp(deck(x) - 0.02, arch, 1 - ((x - roofFront) / (glassFront - roofFront)) ** 1.25);
    if (x < roofRear) return lerp(deck(x) - 0.02, arch, 1 - ((roofRear - x) / (roofRear - glassRear)) ** 1.35);
    return arch;
  };
  return { base, width, shoulder: x => shoulder(x) + bulge(x) * 0.035, deck, bulge, roofLine, nose: body[0][0], tail: body.at(-1)[0] };
}

/** Coordenadas de textura de una cara según hacia dónde mira. */
function projectPaint(face, [nx, ny, nz]) {
  const toUv = ([left, top, w, h], a, b) => [(left + 2 + a * (w - 4)) / VIEWS.width, (top + 2 + b * (h - 4)) / VIEWS.height];
  const along = x => 0.5 - x / (HALF.x * 2); // el morro, a la izquierda de la vista
  const upright = y => 1 - (y * VIEWS.scale) / 304;
  const [ax, ay, az] = [Math.abs(nx), Math.abs(ny), Math.abs(nz)];
  if (ay > az * 0.95 && ay > ax * 0.6) return face.map(([x, , z]) => toUv(VIEWS.top, along(x), 0.5 + z / (HALF.z * 2)));
  if (ax > az * 1.1) return face.map(([, y, z]) => toUv(nx > 0 ? VIEWS.front : VIEWS.rear, 0.5 + z / (HALF.z * 2), upright(y)));
  return face.map(([x, y]) => toUv(nz > 0 ? VIEWS.right : VIEWS.left, along(x), upright(y)));
}

export function buildCar(car) {
  const shape = SHAPES[car];
  const p = profileOf(shape);
  const mesh = makeMesh();
  const { front, rear, cabin } = shape;
  const paint = grid => mesh.surface(grid, '#ffffff', M.paint, { crease: 0.72, uvOf: projectPaint, flip: true });
  const both = draw => [-1, 1].forEach(draw);

  /* ---------- Cuerpo ---------- */
  const stations = [];
  for (let x = p.nose; x > p.tail + 0.001; x -= x > p.nose - 0.35 || x < p.tail + 0.4 ? 0.035 : 0.075) stations.push(x);
  stations.push(p.tail);
  function section(x) {
    const [y0, w, ys, yd] = [p.base(x), p.width(x), p.shoulder(x), p.deck(x)];
    const crease = lerp(y0, ys, 0.62);
    const flare = p.bulge(x) * shape.flare;
    const half = [
      [y0, w * 0.86], [y0 + 0.035, w * shape.belly + 0.055], [lerp(y0, crease, 0.35), w * 0.965 + flare * 0.7], [crease - 0.05, w * 0.985 + flare],
      [crease, w + flare], [lerp(crease, ys, 0.55), w * 0.978 + flare * 0.9], [ys - 0.035, w * lerp(0.945, 0.972, shape.boxy) + flare * 0.6], [ys, w * lerp(0.9, 0.95, shape.boxy) + flare * 0.3],
      [lerp(ys, yd, lerp(0.42, 0.62, shape.boxy)), w * lerp(0.8, 0.87, shape.boxy)], [lerp(ys, yd, lerp(0.8, 0.9, shape.boxy)), w * 0.55], [yd - 0.004, w * 0.28], [yd, 0],
    ];
    const at = side => ([y, z]) => [x, y, z * side];
    return [...half.map(at(-1)), ...half.slice(0, -1).reverse().map(at(1))];
  }
  const rings = stations.map(section);
  paint(rings);
  // tapas de morro y cola, un poco abombadas
  const cap = (ring, bulgeOut) =>
    ring.slice(0, 12).map((left, i) => {
      const right = ring[ring.length - 1 - i];
      return Array.from({ length: 9 }, (_, k) => {
        const t = k / 8;
        return [left[0] + bulgeOut * (1 - (2 * t - 1) ** 2) * (i > 0 && i < 10 ? 1 : 0.4), left[1], lerp(left[2], right[2], t)];
      });
    });
  paint(cap(rings[0], 0.05));
  paint(cap(rings.at(-1), -0.045).map(row => row.reverse()));
  // fondo oscuro y huecos de las ruedas
  mesh.box(place(0, 0.15, 0), p.nose - p.tail - 0.5, 0.42, shape.inner * 2, '#08080a', M.trim);

  /* ---------- Cabina ---------- */
  const [glassFront, , , glassRear] = cabin;
  const cabinStations = Array.from({ length: 41 }, (_, i) => lerp(glassFront, glassRear, i / 40));
  paint(
    cabinStations.map(x => {
      const low = p.deck(x) - 0.07;
      const top = p.roofLine(x);
      const h = top - low;
      const fade = smoothstep(0, 0.35, h); // en los extremos el cristal baja hasta el capó
      const [wide, narrow] = [shape.belt, lerp(shape.belt * 0.92, shape.roofWidth, fade)];
      const half = [
        [low, wide], [low + h * 0.3, lerp(wide, narrow, 0.24)], [low + h * 0.62, lerp(wide, narrow, 0.6)], [low + h * 0.86, narrow + 0.02],
        [low + h * 0.955, narrow * 0.93], [low + h * 0.99, narrow * 0.72], [top + 0.006, narrow * 0.38], [top + 0.012, 0],
      ];
      return [...half.map(([y, z]) => [x, y, -z]), ...half.slice(0, -1).reverse().map(([y, z]) => [x, y, z])];
    }),
  );

  /* ---------- Aletines ---------- */
  for (const x of [front, rear]) {
    both(side => {
      const arcs = Array.from({ length: 19 }, (_, i) => {
        const angle = lerp(-0.12, Math.PI + 0.12, i / 18);
        const [c, s] = [Math.cos(angle), Math.sin(angle)];
        const outer = p.width(x) + shape.flare;
        // sección del aletín: de dentro del paso de rueda hacia la chapa
        return [[WHEEL.arch - 0.012, outer - 0.16], [WHEEL.arch - 0.006, outer + 0.012], [WHEEL.arch + 0.035, outer + 0.02], [WHEEL.arch + 0.08, outer - 0.022]].map(
          ([r, z]) => [x + c * r, WHEEL.radius + s * r, side * z],
        );
      });
      mesh.surface(arcs, '#ffffff', M.paint, { crease: 0.4, uvOf: projectPaint, flip: side > 0 });
    });
  }

  /* ---------- Kit aerodinámico ---------- */
  const carbon = '#15161a';
  // labio delantero en flecha y taloneras
  const lip = (y, grow) =>
    Array.from({ length: 13 }, (_, i) => {
      const z = lerp(-1, 1, i / 12);
      return [p.nose + 0.07 + grow - 0.3 * Math.abs(z) ** 3, y, z * (p.width(p.nose - 0.3) + 0.02)];
    });
  const back = y => lip(y, 0).map(([, , z]) => [p.nose - 0.5, y, z]);
  mesh.surface([back(0.135), lip(0.135, 0), lip(0.165, 0), back(0.19)], carbon, M.trim, { crease: 0.9, flip: true });
  both(side => {
    mesh.box(place((front + rear) / 2, 0.13, side * (p.width(0) - 0.02)), front - rear - WHEEL.arch * 2 - 0.02, 0.075, 0.16, carbon, M.trim);
    mesh.box(place((front + rear) / 2, 0.112, side * (p.width(0) + 0.05)), front - rear - WHEEL.arch * 2 - 0.1, 0.022, 0.03, '#ffffff', M.led);
    // retrovisores
    mesh.box(place(glassFront - 0.26, p.deck(glassFront) + 0.075, side * (shape.belt + 0.13), { heading: side * 0.15 }), 0.11, 0.105, 0.2, '#ffffff', M.trim);
    mesh.box(place(glassFront - 0.24, p.deck(glassFront) + 0.06, side * (shape.belt + 0.02)), 0.05, 0.03, 0.14, carbon, M.trim);
    // escapes
    mesh.lathe(place(p.tail - 0.02, 0.255, side * 0.5, { pitch: Math.PI / 2 }), [[0.034, 0.12], [0.044, 0.01], [0.05, 0], [0.05, 0.2]], 14, '#ffffff', M.chrome);
    mesh.lathe(place(p.tail + 0.01, 0.255, side * 0.5, { pitch: Math.PI / 2 }), [[0, 0.02], [0.044, 0.02]], 10, '#020202', M.rubber);
  });
  mesh.box(place((front + rear) / 2 - 0.02, 0.105, 0), front - rear + 0.5, 0.02, 0.05, '#ffffff', M.led);
  // difusor
  mesh.box(place(p.tail + 0.2, 0.16, 0, { pitch: -0.24 }), 0.4, 0.05, 1.36, carbon, M.trim);
  for (let i = -2; i <= 2; i++) mesh.box(place(p.tail + 0.12, 0.115, i * 0.22), 0.26, 0.13, 0.018, carbon, M.trim);
  if (shape.scoop) mesh.box(place(1.18, p.deck(1.18) - 0.03, 0, { pitch: -0.1 }), 0.46, 0.1, 0.56, '#ffffff', M.trim);

  buildWing(mesh, shape, p, carbon);
  return { mesh, shape };
}

function buildWing(mesh, { wing }, p, carbon) {
  const deck = p.deck(p.tail + 0.35);
  /** Alerón con perfil de ala. */
  const blade = (x, y, chord, half, angle) => {
    const outline = [[0.5, 0], [0.3, 0.028], [0, 0.036], [-0.3, 0.02], [-0.5, 0.006], [-0.5, -0.004], [0, -0.008], [0.3, -0.012], [0.5, 0]];
    const [c, s] = [Math.cos(angle), Math.sin(angle)];
    mesh.surface(
      outline.map(([a, b]) => [-half, 0, half].map(z => [x + a * chord * c - b * s, y + a * chord * s + b * c, z])),
      carbon, M.trim, { crease: 0.5 },
    );
  };
  if (wing === 'cola') {
    mesh.box(place(p.tail + 0.13, p.deck(p.tail + 0.13) - 0.02, 0, { pitch: -0.42 }), 0.26, 0.045, 1.42, carbon, M.trim);
    return;
  }
  const [height, half, chord] = { gt: [0.36, 0.86, 0.32], alto: [0.27, 0.84, 0.28], rally: [0.31, 0.8, 0.34] }[wing];
  const x = p.tail + 0.2;
  blade(x, deck + height, chord, half, -0.13);
  for (const side of [-1, 1]) {
    mesh.box(place(x + 0.02, deck + height - 0.11, side * half), chord + 0.06, 0.19, 0.016, carbon, M.trim);
    mesh.box(place(x + 0.06, deck - 0.04, side * half * (wing === 'gt' ? 0.5 : 0.86), { pitch: 0.12 }), 0.13, height + 0.03, 0.022, carbon, M.trim);
  }
}

/** Rueda con el centro en el origen; la cara buena mira a +z. */
buildCar.wheel = () => {
  const mesh = makeMesh();
  const { radius: r, width: w } = WHEEL;
  // el torneado gira sobre y; se tumba para que gire sobre z
  const flat = place(0, 0, 0);
  const lying = new Float32Array([...flat.slice(0, 4), 0, 0, 1, 0, 0, -1, 0, 0, 0, 0, 0, 1]);
  const lathe = (profile, color, material, sides = 28) => mesh.lathe(lying, profile, sides, color, material, { crease: 0.5 });
  const h = w / 2;
  lathe([[r * 0.7, h - 0.006], [r * 0.76, h], [r * 0.93, h - 0.012], [r, h - 0.04], [r, -h + 0.04], [r * 0.93, -h + 0.012], [r * 0.7, -h]], '#101012', M.rubber);
  // garganta de la llanta: labio y pozo hacia dentro
  lathe([[r * 0.7, h - 0.01], [r * 0.725, h + 0.004], [r * 0.745, h - 0.004]], '#ffffff', M.rim);
  lathe([[r * 0.66, -h * 0.5], [r * 0.67, h * 0.4], [r * 0.7, h - 0.01]], '#ffffff', M.rim);
  lathe([[0, -h * 0.05], [r * 0.6, -h * 0.05]], '#ffffff', M.disc, 24);
  lathe([[r * 0.6, -h * 0.2], [r * 0.68, -h * 0.2]], '#050506', M.rubber, 24);
  lathe([[0, h - 0.018], [r * 0.09, h - 0.022], [r * 0.15, h - 0.05], [r * 0.17, h - 0.1]], '#ffffff', M.rim, 14);
  // seis pares de radios
  const SPOKES = 6;
  for (let i = 0; i < SPOKES * 2; i++) {
    const angle = (Math.floor(i / 2) / SPOKES) * Math.PI * 2 + (i % 2 ? 0.17 : -0.17);
    const [c, s] = [Math.cos(angle), Math.sin(angle)];
    const point = (along, across, z) => [c * along - s * across, s * along + c * across, z];
    const [a, b] = [r * 0.12, r * 0.69];
    const [za, zb] = [h - 0.05, h - 0.022];
    const [wa, wb] = [0.017, 0.013];
    mesh.quad(point(a, -wa, za), point(b, -wb, zb), point(b, wb, zb), point(a, wa, za), '#ffffff', M.rim);
    for (const side of [-1, 1]) {
      const q = [point(a, side * wa, za), point(b, side * wb, zb), point(b, side * (wb + 0.004), zb - 0.05), point(a, side * (wa + 0.004), za - 0.05)];
      mesh.quad(...(side < 0 ? [...q].reverse() : q), '#ffffff', M.rim);
    }
  }
  return mesh;
};
