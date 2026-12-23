// Prepara los bucles de sonido del juego a partir de grabaciones reales con licencia CC0 de freesound.org.
// Uso: node herramientas/sonidos.mjs <carpeta con los wav: mono, 44,1 kHz, nombre = número en freesound>
// Escribe assets/juego/sonidos.mp3 (todos los bucles seguidos) y js/game/samples.js (dónde está cada uno). Necesita ffmpeg.
//
// Motor: Mercedes 190E 2.3-16 en banco de potencia, de Chippy569 (162499, 162504, 162506, 162509, 162512).
// Petardazos: modusmogulus (797835, escape de un coche con antilag).
// Gomas: audible-edge (76804, Volvo 740 con freno de mano; 71738, Chrysler LHS en curva).
import { execFileSync } from 'node:child_process';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const RATE = 44100;
const GUARD = 0.15; // s de vuelta repetida a cada lado: el MP3 puede desplazar el principio
const folder = process.argv[2];

function readWav(id) {
  const file = readFileSync(join(folder, `${id}.wav`));
  let at = 12;
  while (file.toString('latin1', at, at + 4) !== 'data') at += 8 + file.readUInt32LE(at + 4);
  const count = Math.min(file.readUInt32LE(at + 4), file.length - at - 8) >> 1;
  return Float32Array.from({ length: count }, (_, i) => file.readInt16LE(at + 8 + i * 2) / 32768);
}
const slice = (x, from, to) => x.subarray(Math.round(from * RATE), Math.round(to * RATE));

/** Transformada de Fourier en el sitio; el tamaño tiene que ser potencia de dos. */
function fft(re, im, sign = -1) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j], re[i]];
      [im[i], im[j]] = [im[j], im[i]];
    }
  }
  for (let size = 2; size <= n; size *= 2) {
    for (let k = 0; k < size / 2; k++) {
      const [c, s] = [Math.cos((sign * 2 * Math.PI * k) / size), Math.sin((sign * 2 * Math.PI * k) / size)];
      for (let a = k; a < n; a += size) {
        const b = a + size / 2;
        const [r, q] = [re[b] * c - im[b] * s, re[b] * s + im[b] * c];
        re[b] = re[a] - r;
        im[b] = im[a] - q;
        re[a] += r;
        im[a] += q;
      }
    }
  }
}

/** Vueltas por segundo del cigüeñal en cada centésima: peine de armónicos y el camino más suave entre `low` y `high`. */
function trackRevs(x, low, high) {
  const [WINDOW, HOP] = [4096, RATE / 100];
  const steps = [];
  for (let f = low; f <= high; f *= 1.008) steps.push(f);
  const frames = Math.floor((x.length - WINDOW) / HOP);
  const back = [];
  let total = null;
  for (let t = 0; t < frames; t++) {
    const [re, im] = [new Float64Array(WINDOW * 2), new Float64Array(WINDOW * 2)];
    for (let i = 0; i < WINDOW; i++) re[i] = x[t * HOP + i] * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / WINDOW));
    fft(re, im);
    const level = f => {
      const p = (f / RATE) * WINDOW * 2;
      const at = i => Math.log(1e-4 + Math.hypot(re[i], im[i]));
      return at(p | 0) + (at((p | 0) + 1) - at(p | 0)) * (p % 1);
    };
    const cost = steps.map(f => {
      let [sum, weight] = [0, 0];
      for (let k = 1; k <= 8 && f * k < 1800; k++) {
        const w = 1 / Math.sqrt(k);
        sum += w * (level(f * k) - 0.5 * level(f * (k - 0.25)) - 0.5 * level(f * (k + 0.25)));
        weight += w;
      }
      return -sum / weight;
    });
    if (!total) {
      total = cost;
      continue;
    }
    const from = [];
    total = cost.map((c, i) => {
      let best = i;
      const price = j => total[j] + 0.06 * Math.abs(i - j);
      for (let j = Math.max(0, i - 4); j <= Math.min(steps.length - 1, i + 4); j++) if (price(j) < price(best)) best = j;
      from.push(best);
      return price(best) + c;
    });
    back.push(from);
  }
  let i = total.indexOf(Math.min(...total));
  const path = [steps[i]];
  for (const from of back.reverse()) path.unshift(steps[(i = from[i])]);
  return path.map((_, t) => {
    let [sum, weight] = [0, 0];
    for (let k = -12; k <= 12; k++) {
      if (path[t + k] === undefined) continue;
      sum += path[t + k] * (13 - Math.abs(k));
      weight += 13 - Math.abs(k);
    }
    return sum / weight;
  });
}

/** Estira o encoge el tiempo para que un acelerón suene a vueltas fijas. */
function freeze(x, target, low, high) {
  const revs = trackRevs(x, low, high);
  const out = [];
  for (let p = 0; p < x.length - 2; ) {
    out.push(x[p | 0] + (x[(p | 0) + 1] - x[p | 0]) * (p % 1));
    const t = Math.min(revs.length - 1, Math.max(0, (p - 2048) / (RATE / 100)));
    p += target / revs[t | 0];
  }
  return Float32Array.from(out);
}

/** Bucle sin costura: busca la vuelta en que la onda se repite mejor y funde el final con el principio. */
function makeLoop(x, period, fadeSeconds) {
  const fade = Math.round(fadeSeconds * RATE);
  const longest = x.length - fade;
  let [best, bestScore] = [longest, -Infinity];
  for (let n = Math.round(longest - period * 12 * RATE); n <= longest; n++) {
    let [ab, aa, bb] = [0, 1e-9, 1e-9];
    for (let i = 0; i < fade; i += 2) {
      ab += x[i] * x[n + i];
      aa += x[i] ** 2;
      bb += x[n + i] ** 2;
    }
    if (ab / Math.sqrt(aa * bb) > bestScore) [best, bestScore] = [n, ab / Math.sqrt(aa * bb)];
  }
  const loop = x.slice(0, best);
  // dos ondas iguales se suman a partes; dos distintas, por energía
  const power = bestScore > 0.6 ? 1 : 0.5;
  for (let i = 0; i < fade; i++) loop[i] = x[i] * (i / fade) ** power + x[best + i] * (1 - i / fade) ** power;
  return { loop, score: bestScore };
}

/** Lee una onda circular entre dos muestras. */
const wrapped = (x, p) => {
  const i = Math.floor(p);
  const at = k => x[((k % x.length) + x.length) % x.length];
  return at(i) + (at(i + 1) - at(i)) * (p - i);
};
const TURNS = 2; // vueltas de cigüeñal en un ciclo de cuatro tiempos: lo que tarda en repetirse el sonido
const POINTS = 512; // muestras de un ciclo dibujado
/** Ciclo medio de un bucle, sin los agudos: sirve para ver en qué momento del giro empieza. */
function meanCycle(x, cycles) {
  const period = x.length / cycles;
  const mean = Array.from({ length: POINTS }, (_, i) => {
    let sum = 0;
    for (let c = 0; c < cycles; c++) sum += wrapped(x, (c + i / POINTS) * period);
    return sum / cycles;
  });
  return mean.map((_, i) => {
    let sum = 0;
    for (let k = -12; k <= 12; k++) sum += mean[(i + k + POINTS) % POINTS];
    return sum;
  });
}
/**
 * Bucle de motor: un número entero de ciclos, con el siseo rebajado (cada ciclo se promedia con sus vecinos: el motor
 * se repite, el ruido no), el volumen parejo y empezando en el mismo punto del giro que `reference`. Así los bucles
 * se funden sin pisarse y no se nota dónde vuelven a empezar.
 */
function engineLoop(x, revs, reference) {
  const { loop, score } = makeLoop(x, TURNS / revs, 0.07);
  const cycles = Math.round((loop.length / RATE) * (revs / TURNS));
  const period = loop.length / cycles;
  const clean = loop.map((v, i) => {
    let [sum, weight] = [0, 0];
    for (let k = -4; k <= 4; k++) {
      sum += (5 - Math.abs(k)) * wrapped(loop, i + k * period);
      weight += 5 - Math.abs(k);
    }
    return 0.8 * (sum / weight) + 0.2 * v;
  });
  // volumen parejo: se divide por la energía de dos ciclos alrededor
  const half = Math.round(period);
  const energy = new Float64Array(clean.length);
  let sum = 0;
  for (let k = -half; k < half; k++) sum += wrapped(clean, k) ** 2;
  for (let i = 0; i < clean.length; i++) {
    energy[i] = Math.sqrt(sum / (2 * half));
    sum += wrapped(clean, i + half) ** 2 - wrapped(clean, i - half) ** 2;
  }
  const even = clean.map((v, i) => v / energy[i]);
  let shift = 0;
  if (reference) {
    const [own, other] = [meanCycle(even, cycles), meanCycle(reference.loop, reference.cycles)];
    const match = by => own.reduce((total, _, i) => total + own[(i + by) % POINTS] * other[i], 0);
    for (let by = 1; by < POINTS; by++) if (match(by) > match(shift)) shift = by;
  }
  return { loop: even.map((_, i) => wrapped(even, i + (shift / POINTS) * period)), cycles, score, revs: Number(((cycles * TURNS * RATE) / loop.length).toFixed(4)), rms: 0.2 };
}

/** Nivel medio por tercios de octava. */
function envelope(x) {
  const size = 32768;
  const [re, im] = [new Float64Array(size), new Float64Array(size)];
  for (let i = 0; i < size; i++) re[i] = x[i % x.length];
  fft(re, im);
  return Array.from({ length: 30 }, (_, band) => {
    const [from, to] = [25 * 2 ** (band / 3), 25 * 2 ** ((band + 1) / 3)].map(f => Math.max(1, Math.round((f / RATE) * size)));
    let sum = 0;
    for (let i = from; i <= Math.max(from, to); i++) sum += re[i] ** 2 + im[i] ** 2;
    return Math.sqrt(sum) + 1e-6;
  });
}
/** Ecualiza un bucle para que su timbre quede a medio camino de otros dos: lo grabó otro micrófono. */
function matchTone(x, a, b) {
  const size = 2 ** Math.ceil(Math.log2(x.length * 3));
  const [own, first, second] = [x, a, b].map(envelope);
  const gains = own.map((v, i) => Math.min(6, Math.max(0.08, Math.sqrt(first[i] * second[i]) / v)));
  const [re, im] = [new Float64Array(size), new Float64Array(size)];
  for (let i = 0; i < size; i++) re[i] = x[i % x.length];
  fft(re, im);
  for (let i = 0; i < size; i++) {
    const f = (Math.min(i, size - i) / size) * RATE;
    const band = Math.min(29, Math.max(0, Math.log2(Math.max(f, 26) / 25) * 3 - 0.5));
    const gain = gains[band | 0] + ((gains[Math.min(29, (band | 0) + 1)] ?? 0) - gains[band | 0]) * (band % 1);
    re[i] *= gain;
    im[i] *= gain;
  }
  fft(re, im, 1);
  return Float32Array.from(re.subarray(x.length, x.length * 2), v => v / size); // la copia del centro no tiene bordes
}
function level(x, rms) {
  const now = Math.sqrt(x.reduce((sum, v) => sum + v * v, 0) / x.length);
  return x.map(v => Math.tanh((v * rms) / now));
}

/* ---------- Los bucles ---------- */
const swept = (id, from, to, revs, low, high) => freeze(slice(readWav(id), from, to), revs, low, high);
const high = engineLoop(readWav(162512), 103.5);
const lowTake = readWav(162509);
const middle = engineLoop(matchTone(swept(162499, 2.1, 3.35, 73, 55, 105), makeLoop(lowTake, TURNS / 43, 0.07).loop, high.loop), 73, high);
const low = engineLoop(lowTake, 43, middle);
const LOOPS = {
  idle: engineLoop(readWav(162506), 21.5, low),
  low,
  middle,
  high,
  coastLow: engineLoop(swept(162504, 5.7, 7.2, 68, 55, 85), 68, middle),
  coastHigh: engineLoop(swept(162504, 0.35, 1.7, 103, 85, 118), 103, high),
  squeal: { ...makeLoop(slice(readWav(76804), 8.3, 9.75), 0.02, 0.3), rms: 0.2 },
  scrub: { ...makeLoop(slice(readWav(71738), 11.05, 12.05), 0.02, 0.25), rms: 0.2 },
};

// un chasquido en CLICK: cada navegador descodifica el MP3 con su propio retraso, y así el juego puede medirlo
const [LEAD, CLICK] = [0.2, 0.05];
const lead = new Float32Array(LEAD * RATE);
lead[CLICK * RATE] = 0.9;
const pieces = [lead];
const places = {};
let clock = LEAD;
for (const [name, { loop, revs, score, rms }] of Object.entries(LOOPS)) {
  const guard = Math.round(GUARD * RATE);
  const even = level(loop, rms);
  const padded = Float32Array.from({ length: even.length + guard * 2 }, (_, i) => even[(i - guard + even.length * 4) % even.length]);
  pieces.push(padded);
  places[name] = { start: Number((clock + GUARD).toFixed(5)), length: Number((even.length / RATE).toFixed(6)), ...(revs && { revs }) };
  clock += padded.length / RATE;
  console.log(name, `${(even.length / RATE).toFixed(2)} s`, `costura ${score.toFixed(2)}`);
}
// petardazos sueltos: el golpe y su cola, del más seco al más largo
const POPS = [[1.58, 0.14], [5.284, 0.16], [2.183, 0.19], [6.741, 0.15], [1.776, 0.19], [1.225, 0.17]];
const antilag = readWav(797835);
const pops = POPS.map(([peak, length]) => {
  const x = slice(antilag, peak - 0.008, peak - 0.008 + length);
  const top = x.reduce((max, v) => Math.max(max, Math.abs(v)), 0);
  const fadeIn = 0.004 * RATE;
  const fadeOut = 0.6 * x.length;
  const pop = x.map((v, i) => (v / top) * 0.85 * Math.min(1, i / fadeIn) * Math.min(1, (x.length - i) / fadeOut) ** 2);
  const start = Number((clock + 0.05).toFixed(5));
  pieces.push(new Float32Array(0.05 * RATE), pop, new Float32Array(0.05 * RATE));
  clock += pop.length / RATE + 0.1;
  return `{ start: ${start}, length: ${(pop.length / RATE).toFixed(3)} }`;
});
const samples = Int16Array.from(pieces.flatMap(piece => [...piece]), v => Math.max(-1, Math.min(1, v)) * 32000);
const raw = join(tmpdir(), 'dev-circuit-sonidos.raw');
writeFileSync(raw, Buffer.from(samples.buffer));
execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 's16le', '-ar', RATE, '-ac', 1, '-i', raw, '-b:a', '96k', '-map_metadata', '-1', new URL('../assets/juego/sonidos.mp3', import.meta.url).pathname]);
rmSync(raw);
writeFileSync(new URL('../js/game/samples.js', import.meta.url), `// Lo escribe herramientas/sonidos.mjs: dónde está cada bucle dentro de assets/juego/sonidos.mp3, en segundos.
// \`revs\`: vueltas por segundo del motor en la grabación. CLICK: dónde está el chasquido que marca el principio.
export const CLICK = ${CLICK};
export const SAMPLES = {
${Object.entries(places).map(([name, p]) => `  ${name}: { ${Object.entries(p).map(([k, v]) => `${k}: ${v}`).join(', ')} },`).join('\n')}
};
/** Petardazos del escape, de un solo golpe. */
export const POPS = [
${pops.map(p => `  ${p},`).join('\n')}
];
`);
