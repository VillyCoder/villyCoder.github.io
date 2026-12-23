// Pinta la carrocería: color, vinilo, dorsal, patrocinadores y juntas de la chapa. La pintura se proyecta
// desde el lado, desde arriba, de frente y por detrás; herramientas/coches.py usa estas mismas vistas.
import { seededRandom, shade } from './util.js';

/** Vistas de la pintura dentro de una textura de 1024 × 1344, a 222 píxeles por metro. */
const VIEWS = {
  width: 1024,
  height: 1344,
  left: [0, 0, 1024, 304],
  right: [0, 304, 1024, 304],
  top: [0, 608, 1024, 432],
  front: [0, 1040, 432, 304],
  rear: [512, 1040, 432, 304],
};
const PX = 222;
const css = rgb => `rgb(${rgb.join(',')})`;
const isDark = hex => shade(hex, 0).reduce((a, b) => a + b) < 330;

/* ---------- Vinilos: se dibujan sobre el lateral con el morro a la izquierda, en metros ---------- */
const VINYLS = {
  ninguno() {},
  llamas(ctx, c) {
    for (const [color, y0, size] of [[c.accent, 0.3, 1], [css(shade(c.accent, 0.45)), 0.34, 0.72]]) {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.moveTo(0, y0 - 0.2);
      for (let i = 0; i < 7; i++) {
        const y = y0 + i * 0.09;
        const reach = (1.5 + 1.5 * Math.abs(Math.sin(i * 2.1 + 0.6))) * size;
        ctx.bezierCurveTo(reach * 0.4, y - 0.1, reach * 0.7, y + 0.1, reach, y + 0.02);
        ctx.bezierCurveTo(reach * 0.75, y + 0.13, reach * 0.4, y + 0.02, 0.5 * size, y + 0.08);
      }
      ctx.lineTo(0, 1.4);
      ctx.fill();
    }
  },
  olas(ctx, c) {
    const tones = [c.accent, css(shade(c.color, -0.35)), css(shade(c.accent, -0.25))];
    for (let i = 0; i < 26; i++) {
      const [x, y, r] = [1.7 + (i % 9) * 0.34 + (Math.floor(i / 9) % 2) * 0.17, 0.16 + Math.floor(i / 9) * 0.15, 0.2];
      for (let ring = 0; ring < 4; ring++) {
        ctx.fillStyle = ring % 2 ? c.color : tones[i % 3];
        ctx.beginPath();
        ctx.arc(x, y, r * (1 - ring * 0.24), 0, 7);
        ctx.fill();
      }
    }
    ctx.fillStyle = c.accent;
    ctx.beginPath();
    ctx.moveTo(0.2, 0.62);
    ctx.bezierCurveTo(1.4, 0.4, 2.2, 0.95, 4.7, 0.66);
    ctx.lineTo(4.7, 0.72);
    ctx.bezierCurveTo(2.2, 1.02, 1.4, 0.5, 0.2, 0.66);
    ctx.fill();
  },
  rayo(ctx, c) {
    for (const [color, offset, thick] of [[css(shade(c.color, -0.5)), 0.09, 0.2], [c.accent, 0, 0.17]]) {
      ctx.fillStyle = color;
      ctx.beginPath();
      const edge = [[0.2, 0.56], [1.55, 0.74], [1.4, 0.5], [2.9, 0.68], [2.7, 0.42], [4.7, 0.78]];
      edge.forEach(([x, y]) => ctx.lineTo(x, y - offset));
      [...edge].reverse().forEach(([x, y], i) => ctx.lineTo(x - 0.05, y - offset - thick * Math.min(1, 0.25 + i * 0.25)));
      ctx.fill();
    }
  },
  circuito(ctx, c) {
    const random = seededRandom(41);
    ctx.strokeStyle = ctx.fillStyle = c.accent;
    ctx.lineWidth = 0.018;
    for (let i = 0; i < 30; i++) {
      let [x, y] = [0.9 + random() * 3.6, 0.2 + Math.floor(random() * 10) * 0.065];
      ctx.beginPath();
      ctx.moveTo(x, y);
      for (let k = 0; k < 3; k++) {
        x += 0.16 + random() * 0.3;
        ctx.lineTo(x, y);
        const bend = (random() < 0.5 ? -1 : 1) * 0.065;
        [x, y] = [x + 0.065, y + bend];
        ctx.lineTo(x, y);
      }
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(x, y, 0.028, 0, 7);
      ctx.fill();
    }
  },
  sakura(ctx, c) {
    const random = seededRandom(7);
    for (let i = 0; i < 46; i++) {
      const t = random();
      const [x, y, r] = [1.1 + t * 3.5, 0.2 + random() * 0.65, 0.03 + t * 0.1 * random() + 0.02];
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(random() * 6);
      ctx.fillStyle = i % 3 ? c.accent : css(shade(c.accent, 0.5));
      for (let k = 0; k < 5; k++) {
        ctx.rotate((Math.PI * 2) / 5);
        ctx.beginPath();
        ctx.ellipse(r * 0.7, 0, r * 0.62, r * 0.4, 0, 0, 7);
        ctx.fill();
      }
      ctx.restore();
    }
  },
  rayas(ctx, c) {
    ctx.fillStyle = c.accent;
    for (let i = 0; i < 5; i++) {
      const [x, w] = [2.55 + i * 0.26, 0.17 - i * 0.028];
      ctx.beginPath();
      for (const [px, py] of [[x, 0.1], [x + w, 0.1], [x + w + 0.55, 1.2], [x + 0.55, 1.2]]) ctx.lineTo(px, py);
      ctx.fill();
    }
    ctx.fillRect(0, 0.27, 5, 0.03);
  },
};

// marcas de recambios inventadas
const SPONSORS = ['KUROGANE', 'NIGHT RUN', 'OCTANO 98', 'BORROW TURBO', 'GIT PUSH', 'TAIYA', 'DENKO', 'MOONLIGHT'];

/** `body` son los datos del modelo: ejes de las ruedas y juntas de la chapa. */
export function paintLivery(look, body, scale = 1) {
  const canvas = document.createElement('canvas');
  canvas.width = VIEWS.width * scale;
  canvas.height = VIEWS.height * scale;
  const color = canvas.getContext('2d');
  color.fillStyle = look.color;
  color.fillRect(0, 0, canvas.width, canvas.height);
  const center = VIEWS.width / 2 / PX; // metros desde el borde de la vista hasta x = 0
  const accent = look.accent ?? (isDark(look.color) ? '#e9e6de' : '#16171b');
  const palette = { color: look.color, accent };
  const ink = isDark(look.color) ? '#f4f2ec' : '#101114';
  const random = seededRandom(look.number * 13 + 5);

  /** Dibuja en una vista, en metros, con y hacia arriba en las verticales. */
  function inView(name, draw) {
    const [left, top, w, h] = VIEWS[name];
    color.save();
    color.scale(scale, scale);
    color.beginPath();
    color.rect(left, top, w, h);
    color.clip();
    const [x, y] = [(left + w / 2) * scale, (top + (name === 'top' ? h / 2 : h)) * scale];
    if (name === 'top') color.setTransform(-PX * scale, 0, 0, PX * scale, x, y); // (x, z)
    else if (name === 'front' || name === 'rear') color.setTransform(PX * scale, 0, 0, -PX * scale, x, y); // (z, y)
    else color.setTransform(-PX * scale, 0, 0, -PX * scale, x, y); // (x, y)
    draw(color);
    color.restore();
  }
  function write(view, text, x, y, size, fill, { flipX = false, italic = true } = {}) {
    inView(view, ctx => {
      ctx.translate(x, y);
      ctx.scale(flipX ? -size / 100 : size / 100, (view === 'top' ? size : -size) / 100);
      ctx.font = `${italic ? 'italic ' : ''}900 100px "Arial Black", Impact, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = fill;
      ctx.strokeStyle = fill === ink && isDark(ink) ? '#f4f2ec' : '#101114'; // filo contrario: se lee sobre cualquier vinilo
      ctx.lineWidth = 16;
      ctx.lineJoin = 'round';
      ctx.strokeText(text, 0, 0);
      ctx.fillText(text, 0, 0);
    });
  }

  for (const side of ['left', 'right']) {
    inView(side, ctx => {
      ctx.transform(-1, 0, 0, 1, center, 0); // los vinilos se dibujan de morro a cola
      (VINYLS[look.vinyl] ?? VINYLS.ninguno)(ctx, palette);
    });
    // la vista izquierda se ve desde fuera con el morro a la izquierda: hay que dar la vuelta al texto
    const flipX = side === 'left';
    if (look.vinyl !== 'ninguno') {
      write(side, String(look.number), 0.12, 0.56, 0.3, ink, { flipX });
      SPONSORS.sort(() => random() - 0.5).slice(0, 4).forEach((name, i) => write(side, name, body.front - 0.86 - i * 0.02, 0.36 + i * 0.062, 0.05, ink, { flipX }));
      write(side, look.name.toUpperCase(), (body.front + body.rear) / 2 - 0.1, 0.27, 0.085, ink, { flipX });
    }
    // polvo y agua de la calle en los bajos
    inView(side, ctx => {
      const dirt = ctx.createLinearGradient(0, 0.12, 0, 0.5);
      dirt.addColorStop(0, 'rgba(12,11,10,.6)');
      dirt.addColorStop(1, 'rgba(12,11,10,0)');
      ctx.fillStyle = dirt;
      ctx.fillRect(-3, 0, 6, 0.5);
    });
  }
  // cada vinilo sigue por el capó y el techo a su manera
  inView('top', ctx => {
    ctx.fillStyle = accent;
    if (look.vinyl === 'rayo') for (const z of [-0.26, 0.1]) ctx.fillRect(-3, z, 6, 0.16);
    else if (look.vinyl === 'rayas') ctx.fillRect(-3, 0.14, 6, 0.3);
    else if (look.vinyl === 'llamas' || look.vinyl === 'circuito') {
      for (const s of [-1, 1]) {
        ctx.beginPath();
        for (const [x, z] of [[2.3, 0.2], [0.9, 0.62], [1.2, 0.36], [0.5, 0.42], [1.3, 0.12], [2.3, 0.02]]) ctx.lineTo(x, z * s);
        ctx.fill();
      }
    } else if (look.vinyl === 'olas' || look.vinyl === 'sakura') {
      ctx.beginPath();
      for (const [x, z] of [[2.3, 0.9], [2.3, -0.2], [0.7, 0.35], [-0.6, 0.9]]) ctx.lineTo(x, z);
      ctx.fill();
    }
  });
  if (look.vinyl !== 'ninguno') write('top', String(look.number), 1.3, -0.4, 0.34, ink, { flipX: true });

  // juntas entre chapas: una raya oscura con un filo de luz al lado
  for (const [view, lines] of Object.entries(body.juntas)) {
    inView(view, ctx => {
      ctx.lineJoin = ctx.lineCap = 'round';
      for (const [style, width, offset] of [['rgba(255,255,255,.16)', 0.006, 0.006], ['rgba(0,0,0,.82)', 0.0085, 0]]) {
        ctx.strokeStyle = style;
        ctx.lineWidth = width;
        for (const points of lines) {
          ctx.beginPath();
          for (const [a, b] of points) ctx.lineTo(a + offset, b - offset);
          ctx.stroke();
        }
      }
    });
  }
  return canvas;
}

/** Matrícula con aire japonés; nada que exista. */
export function paintPlate(look) {
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = [256, 128];
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#eceadd';
  ctx.fillRect(0, 0, 256, 128);
  ctx.strokeStyle = ctx.fillStyle = '#1d5a3c';
  ctx.lineWidth = 5;
  ctx.strokeRect(6, 6, 244, 116);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '700 26px "Hiragino Sans", "Yu Gothic", sans-serif';
  ctx.fillText(`夜走 ${300 + look.number}`, 128, 30);
  ctx.font = '700 66px "Source Code Pro", monospace';
  ctx.fillText(`${String(look.number).padStart(2, '0')}-${String((look.number * 37) % 90 + 10)}`, 128, 82);
  return canvas;
}
