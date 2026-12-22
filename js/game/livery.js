// Pinta la carrocería: color, vinilo, dorsal, cristales, faros y juntas de la chapa, sobre las vistas de carbody.js.
// La máscara guarda qué es cristal (rojo), qué da luz (verde) y qué es piloto trasero (azul).
import { VIEWS, profileOf } from './carbody.js';
import { lerp, seededRandom, shade } from './util.js';

const { scale: PX } = VIEWS;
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

export function paintLivery(look, shape, scale = 1) {
  const p = profileOf(shape);
  const { nose, tail } = p;
  const center = VIEWS.width / 2 / PX; // metros desde el borde de la vista hasta x = 0
  const make = () => {
    const canvas = document.createElement('canvas');
    canvas.width = VIEWS.width * scale;
    canvas.height = VIEWS.height * scale;
    return [canvas, canvas.getContext('2d')];
  };
  const [paint, color] = make();
  const [mask, light] = make();
  color.fillStyle = look.color;
  color.fillRect(0, 0, paint.width, paint.height);
  light.fillStyle = '#000';
  light.fillRect(0, 0, mask.width, mask.height);
  const accent = look.accent ?? (isDark(look.color) ? '#f2f0ea' : '#14161c');
  const palette = { color: look.color, accent };
  const shadow = 'rgba(0,0,0,.62)';

  /** Dibuja en una vista, en metros, con y hacia arriba en las verticales. */
  function inView(ctx, name, draw) {
    const [left, top, w, h] = VIEWS[name];
    ctx.save();
    ctx.scale(scale, scale);
    ctx.beginPath();
    ctx.rect(left, top, w, h);
    ctx.clip();
    if (name === 'top') ctx.setTransform(-PX * scale, 0, 0, PX * scale, (left + w / 2) * scale, (top + h / 2) * scale); // (x, z)
    else if (name === 'front' || name === 'rear') ctx.setTransform(PX * scale, 0, 0, -PX * scale, (left + w / 2) * scale, (top + h) * scale); // (z, y)
    else ctx.setTransform(-PX * scale, 0, 0, -PX * scale, (left + w / 2) * scale, (top + h) * scale); // (x, y)
    draw(ctx);
    ctx.restore();
  }
  const polygon = (ctx, points, fill) => {
    ctx.fillStyle = fill;
    ctx.beginPath();
    points.forEach(([x, y]) => ctx.lineTo(x, y));
    ctx.closePath();
    ctx.fill();
  };
  const line = (ctx, points, style = shadow, width = 0.011) => {
    ctx.strokeStyle = style;
    ctx.lineWidth = width;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    points.forEach(([x, y]) => ctx.lineTo(x, y));
    ctx.stroke();
  };
  /** Cristal: negro en la pintura y rojo en la máscara. */
  const glass = (view, points) => {
    inView(color, view, ctx => polygon(ctx, points, '#050608'));
    inView(light, view, ctx => polygon(ctx, points, '#ff0000'));
  };
  const lamp = (view, points, tint, channel) => {
    inView(color, view, ctx => polygon(ctx, points, tint));
    inView(light, view, ctx => polygon(ctx, points, channel));
  };
  const disc = (y, z, r, steps = 20) => Array.from({ length: steps }, (_, i) => [z + Math.cos((i / steps) * 6.2832) * r, y + Math.sin((i / steps) * 6.2832) * r]);

  /* ---------- Vinilo, dorsal y textos ---------- */
  for (const side of ['left', 'right']) {
    inView(color, side, ctx => {
      ctx.save();
      ctx.transform(-1, 0, 0, 1, center, 0); // los vinilos se dibujan de morro a cola
      (VINYLS[look.vinyl] ?? VINYLS.ninguno)(ctx, palette);
      ctx.restore();
      // degradado oscuro hacia los bajos: da volumen y disimula el barro
      const gradient = ctx.createLinearGradient(0, 0.15, 0, 0.5);
      gradient.addColorStop(0, 'rgba(0,0,0,.55)');
      gradient.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = gradient;
      ctx.fillRect(-3, 0, 6, 0.5);
    });
  }
  inView(color, 'top', ctx => {
    if (look.vinyl === 'ninguno') return;
    ctx.fillStyle = accent;
    // franjas centrales de morro a cola
    for (const z of [-0.2, 0.06]) ctx.fillRect(-3, z, 6, 0.14);
  });
  const write = (view, text, x, y, size, fill, { flipX = false, spin = 0, weight = 900 } = {}) =>
    inView(color, view, ctx => {
      ctx.translate(x, y);
      ctx.scale(flipX ? -1 : 1, view === 'top' ? 1 : -1);
      ctx.rotate(spin);
      ctx.font = `italic ${weight} 100px "Arial Black", Impact, sans-serif`;
      ctx.scale(size / 100, size / 100);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = fill;
      ctx.fillText(text, 0, 0);
    });
  const ink = isDark(look.color) ? '#ffffff' : '#0b0c10';
  // la vista derecha se ve desde fuera con el morro a la derecha: hay que dar la vuelta al texto
  for (const [view, flipX] of [['left', true], ['right', false]]) {
    inView(color, view, ctx => {
      ctx.fillStyle = '#f6f4ee';
      ctx.beginPath();
      ctx.arc(-0.05, 0.53, 0.19, 0, 7);
      ctx.fill();
    });
    write(view, String(look.number), -0.05, 0.53, 0.25, '#0b0c10', { flipX });
    write(view, look.name.toUpperCase(), (shape.front + shape.rear) / 2, 0.245, 0.095, ink, { flipX });
  }
  write('top', String(look.number), 1.35, 0.42, 0.34, ink, { flipX: true, spin: 0 });

  /* ---------- Cristales ---------- */
  const [glassFront, roofFront, roofRear, glassRear] = shape.cabin;
  const beltAt = x => p.deck(x) + 0.035;
  const window = (from, to) => {
    const steps = 12;
    const top = Array.from({ length: steps + 1 }, (_, i) => {
      const x = lerp(from, to, i / steps);
      return [x, Math.max(beltAt(x), p.roofLine(x) - 0.105)];
    });
    return [...top, [to, beltAt(to)], [from, beltAt(from)]];
  };
  const pillar = lerp(roofFront, roofRear, 0.62);
  for (const side of ['left', 'right']) {
    glass(side, window(glassFront - 0.2, pillar + 0.03));
    glass(side, window(pillar - 0.03, lerp(roofRear, glassRear, shape.wing === 'rally' ? 0.45 : 0.55)));
  }
  const windshield = [[glassFront - 0.05, 0.66], [roofFront + 0.05, 0.5], [roofFront + 0.05, -0.5], [glassFront - 0.05, -0.66]];
  const rearGlass = [[roofRear - 0.07, 0.48], [glassRear + 0.13, 0.6], [glassRear + 0.13, -0.6], [roofRear - 0.07, -0.48]];
  glass('top', windshield);
  glass('top', rearGlass);
  // banda del parabrisas
  inView(color, 'top', ctx => polygon(ctx, [[roofFront + 0.15, 0.52], [roofFront + 0.03, 0.5], [roofFront + 0.03, -0.5], [roofFront + 0.15, -0.52]], look.led));

  /* ---------- Juntas de la chapa ---------- */
  for (const side of ['left', 'right']) {
    inView(color, side, ctx => {
      const [doorFront, doorRear] = [glassFront - 0.12, pillar - 0.04];
      line(ctx, [[doorFront, beltAt(doorFront)], [doorFront + 0.02, 0.4], [doorFront - 0.06, 0.25], [doorRear, 0.25], [doorRear - 0.07, 0.55], [doorRear, beltAt(doorRear)]]);
      line(ctx, [[doorRear + 0.24, 0.72], [doorRear + 0.08, 0.72]], 'rgba(0,0,0,.75)', 0.034);
      line(ctx, [[nose - 0.42, 0.2], [nose - 0.36, 0.66]]);
      line(ctx, [[tail + 0.4, 0.25], [tail + 0.34, 0.84]]);
      // salida de aire tras la rueda delantera
      polygon(ctx, [[shape.front - 0.46, 0.62], [shape.front - 0.66, 0.6], [shape.front - 0.6, 0.45], [shape.front - 0.47, 0.44]], '#08090b');
    });
  }
  inView(color, 'top', ctx => {
    for (const s of [-1, 1]) {
      line(ctx, [[glassFront + 0.03, s * 0.72], [nose - 0.5, s * 0.7], [nose - 0.22, s * 0.56]]);
      line(ctx, [[glassRear - 0.03, s * 0.66], [tail + 0.12, s * 0.66]]);
      if (shape.hoodVent) polygon(ctx, [[1.25, s * 0.2], [0.98, s * 0.17], [0.98, s * 0.42], [1.18, s * 0.45]], '#0a0b0d');
    }
    line(ctx, [[nose - 0.22, 0.56], [nose - 0.22, -0.56]]);
    line(ctx, [[glassFront + 0.03, 0.72], [glassFront + 0.03, -0.72]], '#08090b', 0.05);
  });

  /* ---------- Frontal ---------- */
  inView(color, 'front', ctx => {
    polygon(ctx, [[-0.5, 0.42], [0.5, 0.42], [0.42, 0.2], [-0.42, 0.2]], '#050507');
    for (const s of [-1, 1]) polygon(ctx, [[s * 0.58, 0.4], [s * 0.8, 0.44], [s * 0.76, 0.24], [s * 0.62, 0.22]], '#050507');
    // intercooler detrás de la boca y rejilla superior
    for (let y = 0.235; y < 0.39; y += 0.026) line(ctx, [[-0.4, y], [0.4, y]], '#7c828c', 0.009);
    polygon(ctx, [[-0.34, 0.565], [0.34, 0.565], [0.3, 0.5], [-0.3, 0.5]], '#08080a');
  });
  const HEADLIGHTS = {
    finos: [[0.42, 0.55], [0.84, 0.63], [0.86, 0.56], [0.46, 0.485]],
    cuadrados: [[0.46, 0.63], [0.84, 0.64], [0.83, 0.5], [0.44, 0.5]],
    rasgados: [[0.4, 0.61], [0.86, 0.69], [0.85, 0.57], [0.5, 0.53]],
  }[shape.lights];
  for (const s of [-1, 1]) {
    const flip = points => points.map(([z, y]) => [z * s, y]);
    lamp('front', flip(HEADLIGHTS), '#20242c', '#ff0000');
    for (const z of [0.56, 0.72]) lamp('front', disc(0.572 + (z - 0.56) * 0.2, z * s, 0.047), '#f4f8ff', '#00ff00');
    // ceja de luz diurna
    lamp('front', flip([[0.46, 0.495], [0.83, 0.545], [0.83, 0.53], [0.47, 0.48]]), '#dfeaff', '#00c000');
  }
  for (const side of ['left', 'right']) {
    lamp(side, [[nose - 0.02, 0.6], [nose - 0.3, 0.67], [nose - 0.27, 0.56], [nose - 0.02, 0.52]], '#dfe8ff', '#30a000');
    lamp(side, [[tail + 0.02, 0.8], [tail + 0.24, 0.81], [tail + 0.2, 0.71], [tail + 0.02, 0.68]], '#5a0508', '#0000ff');
  }

  /* ---------- Trasera ---------- */
  inView(color, 'rear', ctx => {
    polygon(ctx, [[-0.86, 0.84], [0.86, 0.84], [0.84, 0.64], [-0.84, 0.64]], '#0c0c10');
    polygon(ctx, [[-0.7, 0.3], [0.7, 0.3], [0.76, 0.16], [-0.76, 0.16]], '#070709');
    // matrícula
    ctx.fillStyle = '#f4f3ea';
    ctx.fillRect(-0.2, 0.42, 0.4, 0.17);
    line(ctx, [[-0.78, 0.36], [0.78, 0.36]]);
  });
  write('rear', String(look.number).padStart(2, '0') + '-' + look.id.slice(0, 2).toUpperCase(), 0, 0.5, 0.11, '#0b6a3c');
  const tails = {
    redondos: [0.44, 0.68].map(z => disc(0.745, z, 0.082)),
    cuatro: [0.42, 0.7].map(z => disc(0.755, z, 0.105)),
    bloques: [[[0.42, 0.81], [0.85, 0.81], [0.83, 0.69], [0.5, 0.67]]],
    barra: [[[0, 0.79], [0.8, 0.79], [0.8, 0.7], [0, 0.7]]],
  }[shape.tail];
  for (const s of [-1, 1]) {
    for (const points of tails) lamp('rear', points.map(([z, y]) => [z * s, y]), '#8a0a10', '#0000ff');
    if (shape.tail === 'cuatro' || shape.tail === 'redondos') {
      for (const z of shape.tail === 'cuatro' ? [0.42, 0.7] : [0.44, 0.68]) {
        const hole = disc(shape.tail === 'cuatro' ? 0.755 : 0.745, z * s, 0.042);
        inView(color, 'rear', ctx => polygon(ctx, hole, '#2a0406'));
        inView(light, 'rear', ctx => polygon(ctx, hole, '#000040'));
      }
    }
  }
  return { paint, mask };
}
