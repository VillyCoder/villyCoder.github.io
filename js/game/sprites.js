// Arte procedural de papel recortado: se dibuja una vez en canvas y se reutiliza cada fotograma.
import { clamp } from './util.js';

export const INK = '#141414';
export const PAPER = '#f3e9d2';

/** Contexto 2D de un canvas nuevo fuera de pantalla; la imagen es su propiedad `canvas`. */
function makeContext(w, h) {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  return canvas.getContext('2d');
}

const toRgb = hex => {
  const n = parseInt(hex.slice(1), 16);
  return [n >> 16, (n >> 8) & 255, n & 255];
};
/** Aclara (amount > 0) u oscurece (amount < 0) un color; amount va de -1 a 1. */
function shade(hex, amount) {
  const channels = toRgb(hex).map(v => clamp(Math.round(v + (amount < 0 ? v : 255 - v) * amount), 0, 255));
  return `rgb(${channels.join(',')})`;
}
/** Tinta o papel: lo que se lea mejor sobre ese color. */
function onColor(hex) {
  const [r, g, b] = toRgb(hex);
  return r * 0.3 + g * 0.59 + b * 0.11 > 140 ? INK : PAPER;
}

/** Silueta de la imagen en un solo color. */
function tint(image, color) {
  const ctx = makeContext(image.width, image.height);
  ctx.drawImage(image, 0, 0);
  ctx.globalCompositeOperation = 'source-in';
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, image.width, image.height);
  return ctx.canvas;
}

/** Recorte de papel: margen crema alrededor de la silueta y sombra desplazada. */
function paperize(image, border = 4, shadowOffset = 6) {
  const COPIES = 20; // copias en círculo que engordan la silueta
  const margin = border + shadowOffset + 2;
  const width = image.width + margin * 2;
  const height = image.height + margin * 2;
  const outline = makeContext(width, height);
  for (let i = 0; i < COPIES; i++) {
    const angle = (i / COPIES) * Math.PI * 2;
    outline.drawImage(image, margin + Math.cos(angle) * border, margin + Math.sin(angle) * border);
  }
  const ctx = makeContext(width, height);
  ctx.globalAlpha = 0.32;
  ctx.drawImage(tint(outline.canvas, '#000'), shadowOffset * 0.6, shadowOffset);
  ctx.globalAlpha = 1;
  ctx.drawImage(tint(outline.canvas, PAPER), 0, 0);
  ctx.drawImage(image, margin, margin);
  return ctx.canvas;
}

/** Prepara el trazo de tinta que llevan todas las piezas. */
function ink(ctx, width) {
  ctx.lineWidth = width;
  ctx.strokeStyle = INK;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
}
function outline(ctx, width) {
  ink(ctx, width);
  ctx.stroke();
}
/** Rellena la figura actual y la contornea en tinta. */
function paint(ctx, color, width) {
  ctx.fillStyle = color;
  ctx.fill();
  outline(ctx, width);
}
function inkedRect(ctx, color, left, top, w, h, width = 3) {
  ctx.fillStyle = color;
  ctx.fillRect(left, top, w, h);
  ink(ctx, width);
  ctx.strokeRect(left, top, w, h);
}
function roundedRect(ctx, left, top, w, h, radius) {
  ctx.beginPath();
  ctx.roundRect(left, top, w, h, radius);
}
function circle(ctx, cx, cy, radius) {
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
}
function line(ctx, x1, y1, x2, y2) {
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();
}
/** Polígono cerrado a partir de sus vértices. */
function polygon(ctx, ...points) {
  ctx.beginPath();
  for (const [px, py] of points) ctx.lineTo(px, py);
  ctx.closePath();
}

/* ---------- Coches: cuatro modelos vistos desde atrás, en un lienzo de 170 × 120 ---------- */
// steer: -1 gira a la izquierda, 0 recto, 1 a la derecha
function wheels(ctx, steer, y = 58, h = 44, w = 34, inset = 10) {
  for (const side of [inset, 170 - inset - w]) {
    const x = side + steer * 2;
    roundedRect(ctx, x, y, w, h, 8);
    paint(ctx, '#1b1b1f', 3.5);
    ctx.strokeStyle = '#3d3d46';
    ctx.lineWidth = 3;
    for (let i = 0; i < 4; i++) {
      const treadY = y + 8 + (i * (h - 12)) / 3.5;
      line(ctx, x + 6, treadY, x + w - 6, treadY);
    }
  }
}
function helmet(ctx, hx, hy, r, color, visorColor) {
  circle(ctx, hx, hy, r);
  paint(ctx, color, 3.5);
  ctx.strokeStyle = visorColor;
  ctx.lineWidth = 5;
  line(ctx, hx - r, hy - 4, hx + r, hy - 4);
  circle(ctx, hx - r * 0.38, hy - r * 0.5, r * 0.2);
  ctx.fillStyle = '#fff';
  ctx.fill();
}
function lights(ctx, y, left = 40, right = 118) {
  ctx.fillStyle = '#ff4d4d';
  ctx.fillRect(left, y, 12, 6);
  ctx.fillRect(right, y, 12, 6);
}
function exhaust(ctx, y, left = 62, right = 108) {
  for (const x of [left, right]) {
    circle(ctx, x, y, 6);
    paint(ctx, '#5b5b66', 2.5);
  }
}
/** Nombre del piloto en los coches donde no cabe entero. */
const shortName = (text, max) => (text === 'VILLYCODER' ? 'VILLY' : text.slice(0, max));
function label(ctx, text, y, color, size = 11) {
  ctx.font = `700 ${size}px "Source Code Pro", monospace`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = onColor(color);
  ctx.fillText(text, 85, y);
}

/** Pinta zonas de la carrocería sin salirse de la figura actual y la contornea. */
function paintBody(ctx, color, drawDetails) {
  ctx.fillStyle = color;
  ctx.fill();
  ctx.save();
  ctx.clip();
  ctx.fillStyle = shade(color, -0.35);
  drawDetails();
  ctx.restore();
  outline(ctx, 3.5);
}

const SHAPES = {
  formula(ctx, body, detail, helmetColor, steer, text) {
    wheels(ctx, steer);
    polygon(ctx, [36, 100], [134, 100], [124, 54], [46, 54]);
    paintBody(ctx, body, () => {
      ctx.fillRect(30, 82, 110, 20);
      ctx.fillStyle = detail;
      ctx.fillRect(78, 54, 14, 46);
    });
    helmet(ctx, 85 + steer * 6, 44, 19, helmetColor, body);
    roundedRect(ctx, 18, 20, 134, 14, 4);
    paint(ctx, detail, 3.5);
    ctx.fillStyle = INK;
    ctx.fillRect(48, 34, 6, 20);
    ctx.fillRect(116, 34, 6, 20);
    label(ctx, text, 27.5, detail);
    exhaust(ctx, 94);
    lights(ctx, 64);
  },
  flecha(ctx, body, detail, helmetColor, steer, text) {
    wheels(ctx, steer, 64, 38, 36, 8);
    polygon(ctx, [24, 102], [146, 102], [112, 66], [58, 66]);
    paintBody(ctx, body, () => {
      ctx.fillRect(20, 88, 130, 16);
      ctx.fillStyle = detail;
      polygon(ctx, [60, 102], [74, 66], [80, 66], [68, 102]);
      ctx.fill();
      polygon(ctx, [110, 102], [96, 66], [90, 66], [102, 102]);
      ctx.fill();
    });
    helmet(ctx, 85 + steer * 5, 58, 15, helmetColor, body);
    ctx.fillStyle = INK;
    ctx.fillRect(42, 16, 6, 52);
    ctx.fillRect(122, 16, 6, 52);
    roundedRect(ctx, 6, 6, 158, 16, 3);
    paint(ctx, detail, 3.5);
    label(ctx, text, 14, detail);
    exhaust(ctx, 96, 72, 98);
    lights(ctx, 76, 32, 126);
  },
  bloque(ctx, body, detail, helmetColor, steer, text) {
    wheels(ctx, steer, 62, 42, 30, 6);
    roundedRect(ctx, 20, 30, 130, 72, 10);
    paintBody(ctx, body, () => {
      ctx.fillRect(20, 84, 130, 20);
      ctx.fillStyle = detail;
      ctx.fillRect(20, 62, 130, 8);
    });
    roundedRect(ctx, 40, 38, 90, 22, 5);
    paint(ctx, '#1c2430', 3);
    ctx.save();
    roundedRect(ctx, 40, 38, 90, 22, 5);
    ctx.clip();
    helmet(ctx, 85 + steer * 5, 56, 14, helmetColor, body);
    ctx.restore();
    ctx.fillStyle = 'rgba(255,255,255,.35)';
    ctx.fillRect(46, 41, 22, 4);
    roundedRect(ctx, 56, 18, 58, 12, 3);
    paint(ctx, detail, 3);
    label(ctx, shortName(text, 7), 24, detail);
    lights(ctx, 74, 26, 132);
    exhaust(ctx, 94, 58, 112);
  },
  burbuja(ctx, body, detail, helmetColor, steer, text) {
    wheels(ctx, steer, 66, 36, 32, 12);
    ctx.beginPath();
    ctx.ellipse(85, 82, 62, 26, 0, 0, Math.PI * 2);
    paintBody(ctx, body, () => {
      ctx.fillRect(20, 90, 130, 30);
      ctx.fillStyle = detail;
      ctx.fillRect(20, 72, 130, 7);
    });
    helmet(ctx, 85 + steer * 6, 50, 17, helmetColor, body);
    ctx.beginPath();
    ctx.arc(85 + steer * 3, 56, 30, Math.PI, 0);
    ctx.closePath();
    paint(ctx, 'rgba(190,230,255,.35)', 3);
    ctx.beginPath();
    ctx.arc(85 + steer * 3, 56, 24, Math.PI * 1.15, Math.PI * 1.45);
    ctx.strokeStyle = 'rgba(255,255,255,.8)';
    ctx.lineWidth = 3;
    ctx.stroke();
    roundedRect(ctx, 52, 92, 66, 13, 3);
    paint(ctx, detail, 2.5);
    label(ctx, shortName(text, 8), 98.5, detail, 10);
    lights(ctx, 80, 34, 124);
  },
};

function drawKart(shape, color, detail, helmetColor, steer, text) {
  const ctx = makeContext(170, 120);
  ctx.translate(85, 60);
  ctx.rotate(steer * 0.05);
  ctx.translate(-85, -60);
  SHAPES[shape](ctx, color, detail, helmetColor, steer, text);
  return paperize(ctx.canvas);
}

/** Tres fotogramas (gira izquierda, recto, derecha) para un piloto. */
export function makeKart(def) {
  const text = def.name.toUpperCase().slice(0, 10);
  return [-1, 0, 1].map(s => drawKart(def.car, def.color, def.detail, def.helmet, s, text));
}

/* ---------- Decorado ---------- */
function roundTree(fill) {
  const ctx = makeContext(140, 170);
  inkedRect(ctx, '#5a3b22', 62, 110, 16, 56);
  const blobs = [
    [70, 60, 46],
    [40, 88, 32],
    [100, 88, 32],
    [70, 100, 34],
  ];
  ctx.fillStyle = fill;
  ctx.beginPath();
  for (const [bx, by, br] of blobs) {
    ctx.moveTo(bx + br, by);
    ctx.arc(bx, by, br, 0, Math.PI * 2);
  }
  ctx.fill();
  ink(ctx, 3.5);
  for (const [bx, by, br] of blobs) {
    circle(ctx, bx, by, br);
    ctx.stroke();
  }
  ctx.fillStyle = fill;
  ctx.beginPath();
  for (const [bx, by, br] of blobs) {
    ctx.moveTo(bx + br - 3, by);
    ctx.arc(bx, by, br - 3, 0, Math.PI * 2);
  }
  ctx.fill();
  ctx.fillStyle = shade(fill, 0.25);
  circle(ctx, 58, 46, 14);
  ctx.fill();
  return paperize(ctx.canvas);
}

function pine(fill, snow) {
  const ctx = makeContext(110, 190);
  inkedRect(ctx, '#4a3020', 48, 150, 14, 36);
  for (let i = 0; i < 3; i++) {
    const y = 20 + i * 42;
    const w = 34 + i * 14;
    polygon(ctx, [55, y], [55 + w, y + 70], [55 - w, y + 70]);
    paint(ctx, i % 2 ? shade(fill, -0.12) : fill, 3.5);
    if (snow) {
      ctx.beginPath();
      ctx.moveTo(55, y);
      ctx.lineTo(55 + w * 0.45, y + 32);
      ctx.quadraticCurveTo(55, y + 24, 55 - w * 0.45, y + 32);
      ctx.closePath();
      paint(ctx, '#fbfdff', 2.5);
    }
  }
  return paperize(ctx.canvas);
}

function cactus() {
  const ctx = makeContext(120, 180);
  const green = '#4f9a5a';
  const arm = (x, y, w, h) => {
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + w, y);
    ctx.lineTo(x + w, y - h);
    ctx.lineWidth = 18;
    ctx.strokeStyle = INK;
    ctx.lineCap = 'round';
    ctx.stroke();
    ctx.lineWidth = 12;
    ctx.strokeStyle = green;
    ctx.stroke();
  };
  arm(60, 100, -30, 40);
  arm(60, 80, 28, 34);
  roundedRect(ctx, 46, 20, 28, 156, 14);
  paint(ctx, green, 3.5);
  ctx.strokeStyle = shade(green, -0.3);
  ctx.lineWidth = 2;
  line(ctx, 60, 30, 60, 170);
  circle(ctx, 60, 22, 6);
  paint(ctx, '#ee1f66', 2);
  return paperize(ctx.canvas);
}

function rock(fill) {
  const ctx = makeContext(150, 100);
  polygon(ctx, [10, 96], [24, 40], [60, 14], [104, 22], [138, 60], [144, 96]);
  paint(ctx, fill, 3.5);
  ctx.beginPath();
  ctx.moveTo(60, 14);
  ctx.lineTo(70, 60);
  ctx.lineTo(138, 60);
  ctx.strokeStyle = shade(fill, -0.3);
  ctx.lineWidth = 3;
  ctx.stroke();
  return paperize(ctx.canvas);
}

function snowman() {
  const ctx = makeContext(110, 160);
  for (const [cy, r] of [
    [118, 36],
    [66, 26],
    [26, 18],
  ]) {
    circle(ctx, 55, cy, r);
    paint(ctx, '#fbfdff', 3.5);
  }
  ctx.fillStyle = INK;
  for (const eyeX of [49, 61]) {
    circle(ctx, eyeX, 22, 2.5);
    ctx.fill();
  }
  ctx.fillStyle = '#ff8a3d';
  polygon(ctx, [55, 27], [72, 30], [55, 32]);
  ctx.fill();
  inkedRect(ctx, '#ee1f66', 36, 40, 38, 8, 2.5);
  return paperize(ctx.canvas);
}

function lamp() {
  const ctx = makeContext(80, 200);
  inkedRect(ctx, '#3a3a40', 36, 30, 8, 166);
  roundedRect(ctx, 22, 10, 36, 26, 6);
  paint(ctx, '#ffd27a', 3);
  return paperize(ctx.canvas);
}

function billboard(text, sub, accent) {
  const ctx = makeContext(260, 170);
  inkedRect(ctx, '#3a3a40', 40, 100, 12, 66);
  inkedRect(ctx, '#3a3a40', 208, 100, 12, 66);
  roundedRect(ctx, 6, 6, 248, 104, 6);
  paint(ctx, '#151515', 4);
  ctx.fillStyle = accent;
  ctx.fillRect(6, 92, 248, 6);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '700 34px "Source Code Pro", monospace';
  ctx.fillStyle = PAPER;
  ctx.fillText(text, 130, 46);
  ctx.font = '400 15px "Source Code Pro", monospace';
  ctx.fillStyle = '#8d8d8d';
  ctx.fillText(sub, 130, 76);
  return paperize(ctx.canvas);
}

function chevron(dir, color) {
  const ctx = makeContext(120, 140);
  inkedRect(ctx, '#3a3a40', 54, 80, 12, 58);
  roundedRect(ctx, 6, 6, 108, 80, 6);
  paint(ctx, PAPER, 4);
  ctx.fillStyle = color;
  ctx.save();
  ctx.translate(60, 46);
  ctx.scale(dir, 1);
  for (const off of [-22, 6]) {
    polygon(ctx, [off, -26], [off + 20, 0], [off, 26], [off + 12, 0]);
    ctx.fill();
  }
  ctx.restore();
  return paperize(ctx.canvas);
}

function itemBox() {
  const ctx = makeContext(96, 96);
  roundedRect(ctx, 8, 8, 80, 80, 10);
  paint(ctx, '#ee1f66', 4);
  ctx.fillStyle = shade('#ee1f66', 0.35);
  ctx.fillRect(14, 14, 68, 10);
  ctx.font = '700 54px "Source Code Pro", monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineWidth = 6;
  ctx.strokeStyle = INK;
  ctx.strokeText('?', 48, 52);
  ctx.fillStyle = PAPER;
  ctx.fillText('?', 48, 52);
  return paperize(ctx.canvas);
}

function rocket() {
  const ctx = makeContext(80, 110);
  ctx.beginPath();
  ctx.moveTo(40, 6);
  ctx.quadraticCurveTo(66, 30, 60, 80);
  ctx.lineTo(20, 80);
  ctx.quadraticCurveTo(14, 30, 40, 6);
  paint(ctx, PAPER, 3.5);
  circle(ctx, 40, 42, 10);
  paint(ctx, '#ee1f66', 3);
  for (const s of [-1, 1]) {
    polygon(ctx, [40 + s * 18, 60], [40 + s * 32, 96], [40 + s * 16, 84]);
    paint(ctx, '#ee1f66', 3);
  }
  return paperize(ctx.canvas, 3, 4);
}

function bug() {
  const ctx = makeContext(110, 80);
  ink(ctx, 4);
  for (let i = 0; i < 3; i++) {
    for (const side of [-1, 1]) line(ctx, 55 + side * 20, 38 + i * 10, 55 + side * 44, 30 + i * 16);
  }
  ctx.beginPath();
  ctx.ellipse(55, 44, 30, 26, 0, 0, Math.PI * 2);
  ctx.fillStyle = '#27f795';
  ctx.fill();
  ctx.stroke();
  line(ctx, 55, 18, 55, 70);
  circle(ctx, 55, 18, 12);
  ctx.fillStyle = INK;
  ctx.fill();
  for (const [dx, dy] of [
    [-14, 38],
    [12, 50],
    [-10, 56],
    [14, 34],
  ]) {
    circle(ctx, 55 + dx, dy, 4);
    ctx.fill();
  }
  return paperize(ctx.canvas, 3, 4);
}

function banner() {
  const ctx = makeContext(520, 200);
  for (const px of [14, 490]) {
    inkedRect(ctx, '#3a3a40', px, 40, 16, 158);
  }
  roundedRect(ctx, 6, 10, 508, 62, 6);
  paint(ctx, '#151515', 4);
  for (let i = 0; i < 26; i++) {
    ctx.fillStyle = i % 2 ? PAPER : INK;
    ctx.fillRect(10 + i * 19.2, 60, 19.2, 8);
  }
  ctx.font = '700 30px "Source Code Pro", monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = PAPER;
  ctx.fillText('DEV  CIRCUIT', 260, 36);
  return paperize(ctx.canvas);
}

/* ---------- Fondos por mapa: capas que se repiten con paralaje ---------- */
const BACKGROUND_WIDTH = 1600;

/** Azar con semilla: el fondo de cada mapa sale siempre igual. */
function seededRandom(seed) {
  return () => (seed = (seed * 16807) % 2147483647) / 2147483647;
}

function makeLayer(height, draw) {
  const ctx = makeContext(BACKGROUND_WIDTH, height);
  draw(ctx);
  return ctx.canvas;
}

/** Perfil de terreno de lado a lado; `heightAt(x)` da la altura del borde. */
function terrain(ctx, step, heightAt, color) {
  const { width, height } = ctx.canvas;
  ctx.beginPath();
  ctx.moveTo(0, height);
  for (let x = 0; x <= width; x += step) ctx.lineTo(x, heightAt(x));
  ctx.lineTo(width, height);
  ctx.closePath();
  paint(ctx, color, 3);
}

/** Cordillera; con `snow`, los picos llevan nieve. */
function ridge(ctx, { base, size, step, phase, color, snow = false }) {
  const heightAt = x =>
    base - size * (0.45 + 0.55 * Math.abs(Math.sin(x * 0.004 + phase) * Math.cos(x * 0.0017 + phase)));
  terrain(ctx, step, heightAt, color);
  if (!snow) return;
  const lastPeak = Math.floor(ctx.canvas.width / step) * step;
  for (let x = step; x < lastPeak; x += step) {
    const y = heightAt(x);
    if (y >= heightAt(x - step) || y >= heightAt(x + step)) continue;
    polygon(
      ctx,
      [x, y],
      [x + step * 0.45, y + 22],
      [x + step * 0.15, y + 16],
      [x - step * 0.1, y + 24],
      [x - step * 0.45, y + 20],
    );
    paint(ctx, '#f4f8ff', 2);
  }
}

function mesas(ctx, h, random) {
  const base = h * 0.66;
  let x = 0;
  while (x < BACKGROUND_WIDTH) {
    const w = 120 + random() * 180;
    const top = base - h * (0.12 + random() * 0.16);
    polygon(ctx, [x, base], [x + 18, top], [x + w - 18, top], [x + w, base]);
    paint(ctx, '#c4572a', 3);
    ctx.strokeStyle = 'rgba(20,20,20,.25)';
    ctx.lineWidth = 2;
    for (let i = 1; i < 4; i++) {
      const y = top + ((base - top) * i) / 4;
      line(ctx, x + 10, y, x + w - 10, y);
    }
    x += w + 40 + random() * 160;
  }
}

function snowyForest(ctx, h, random) {
  const base = h * 0.7;
  for (let x = 0; x < BACKGROUND_WIDTH; x += 22 + random() * 18) {
    const treeHeight = h * (0.04 + random() * 0.05);
    polygon(ctx, [x, base + 4], [x + 10, base - treeHeight], [x + 20, base + 4]);
    paint(ctx, '#1f3a3a', 2);
  }
  ctx.fillStyle = '#e8eef6';
  ctx.fillRect(0, base + 2, BACKGROUND_WIDTH, h);
  ink(ctx, 3);
  line(ctx, 0, base + 2, BACKGROUND_WIDTH, base + 2);
}

function skyline(ctx, h, random) {
  const base = h * 0.66;
  let x = 0;
  while (x < BACKGROUND_WIDTH) {
    const w = 40 + random() * 70;
    const top = base - h * (0.08 + random() * 0.2);
    inkedRect(ctx, '#231833', x, top, w, base - top + h, 2.5);
    ctx.fillStyle = '#ffd27a';
    for (let windowY = top + 8; windowY < base - 6; windowY += 12) {
      for (let windowX = x + 6; windowX < x + w - 8; windowX += 12) {
        if (random() < 0.35) ctx.fillRect(windowX, windowY, 5, 6);
      }
    }
    x += w + 4 + random() * 30;
  }
}

const BACKGROUNDS = {
  city: h => {
    const random = seededRandom(28);
    const hillAt = x => h * 0.7 - h * 0.05 * (1 + Math.sin(x * 0.008)) - h * 0.03 * Math.sin(x * 0.021);
    return {
      far: makeLayer(h, ctx => {
        ridge(ctx, { base: h * 0.62, size: h * 0.32, step: 80, phase: 0.3, color: '#4a2f5e' });
        ridge(ctx, { base: h * 0.62, size: h * 0.22, step: 60, phase: 2.1, color: '#38244a' });
      }),
      mid: makeLayer(h, ctx => skyline(ctx, h, random)),
      near: makeLayer(h, ctx => terrain(ctx, 20, hillAt, '#2f5a45')),
    };
  },
  canyon: h => {
    const random = seededRandom(42);
    const duneAt = x => h * 0.7 - h * 0.04 * (1 + Math.sin(x * 0.006)) - h * 0.02 * Math.sin(x * 0.03);
    return {
      far: makeLayer(h, ctx => ridge(ctx, { base: h * 0.62, size: h * 0.18, step: 120, phase: 1.3, color: '#e9a46a' })),
      mid: makeLayer(h, ctx => mesas(ctx, h, random)),
      near: makeLayer(h, ctx => terrain(ctx, 20, duneAt, '#e0a75e')),
    };
  },
  peaks: h => {
    const random = seededRandom(35);
    return {
      far: makeLayer(h, ctx =>
        ridge(ctx, { base: h * 0.6, size: h * 0.36, step: 90, phase: 0.7, color: '#5d74a6', snow: true }),
      ),
      mid: makeLayer(h, ctx =>
        ridge(ctx, { base: h * 0.66, size: h * 0.22, step: 70, phase: 2.6, color: '#3c5180', snow: true }),
      ),
      near: makeLayer(h, ctx => snowyForest(ctx, h, random)),
    };
  },
};

/** Las tres capas del fondo (lejana, media y cercana) para un canvas de esa altura. */
export const makeBackground = (height, kind) => BACKGROUNDS[kind](height);

/** Grano de papel: ruido suave que se pinta encima de todo con poca opacidad. */
export function makeGrain() {
  const SIZE = 160;
  const random = seededRandom(3);
  const ctx = makeContext(SIZE, SIZE);
  const image = ctx.createImageData(SIZE, SIZE);
  for (let i = 0; i < image.data.length; i += 4) {
    const gray = 120 + random() * 135;
    image.data.set([gray, gray, gray, 255], i);
  }
  ctx.putImageData(image, 0, 0);
  return ctx.canvas;
}

/* ---------- Juego de sprites de un mapa ---------- */
const DECO = {
  trees: {
    color: '#ee1f66',
    trees: () => [roundTree('#5f9b55'), roundTree('#7aa84f'), pine('#3f7a52'), pine('#4f8f5c')],
  },
  cactus: {
    color: '#c4572a',
    trees: () => [cactus(), cactus(), rock('#d27d45'), rock('#b5633a')],
  },
  snow: {
    color: '#4f7cf7',
    trees: () => [pine('#2f6b55', true), pine('#3b7a62', true), snowman(), lamp()],
  },
};

/** Sprites comunes más los árboles y flechas propios de cada decorado. */
export function makeSprites(deco) {
  const { color, trees } = DECO[deco];
  return {
    box: itemBox(),
    rocket: rocket(),
    bug: bug(),
    banner: banner(),
    boards: [
      billboard('RUST', 'cargo build --release', '#c4572a'),
      billboard('VILLY', 'coder', '#ee1f66'),
      billboard('git push', 'origin main', '#27f795'),
      billboard('PYTHON', 'import playwright', '#ffd27a'),
      billboard('npm run', 'dev', '#4f7cf7'),
    ],
    trees: trees(),
    chevronL: chevron(-1, color),
    chevronR: chevron(1, color),
  };
}
