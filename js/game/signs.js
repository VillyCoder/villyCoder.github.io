// Atlas de rótulos: neones, escaparates y señales dibujados por código. Todos los comercios son inventados.
// El canal alfa guarda cuánto brilla cada punto.
import { seededRandom } from './util.js';

const SIZE = 2048;
const JAPANESE = '"Hiragino Kaku Gothic ProN", "Hiragino Sans", "Yu Gothic", "Noto Sans JP", "Noto Sans CJK JP", sans-serif';
const LATIN = '"Source Code Pro", monospace';
const NEONS = ['#ff2d78', '#19e3ff', '#ffd23a', '#7bff4a', '#ff7a1a', '#b06bff', '#f4f7ff', '#ff3a3a'];

// [texto, subtítulo]; los verticales van letra a letra hacia abajo
const VERTICAL = ['ラーメン', '居酒屋', 'カラオケ', '焼肉横丁', 'ゲーム', '薬局', 'ホテル月', '寿司処', '喫茶夜', '麻雀荘', '銭湯', '電脳街', '夜市場', '酒場', '古書店', '写真館'];
const HORIZONTAL = [
  ['夜走', 'NIGHT RUN'], ['電光', 'DENKO AUDIO'], ['RUST', 'cargo build'], ['拉麺', '24H'], ['VILLY', 'CODER'], ['峠茶屋', 'TOUGE CAFE'],
  ['404', 'NOT FOUND'], ['タイヤ', 'TIRE & WHEEL'], ['git push', 'ORIGIN MAIN'], ['月光', 'MOONLIGHT BAR'], ['PYTHON', '深夜食堂'], ['改造', 'TUNING GARAGE'],
];

// en Londres, fachadas de madera pintada con letras doradas
const ENGLISH = [
  ['The Old Loop', 'PUBLIC HOUSE'], ['Second Hand', 'BOOKS & MAPS'], ['Tea Room', 'OPEN LATE'], ['Fish & Chips', 'FRESHLY FRIED'], ['The Night Owl', 'COFFEE'], ['Tyres & Co.', 'MOTOR WORKS'],
  ['The Red Fork', 'DINING ROOM'], ['Clockmaker', 'REPAIRS'], ['Corner Shop', 'NEWS & MILK'], ['The Rusty Crab', 'ALES & WINES'], ['Record Store', 'BOUGHT & SOLD'], ['Flower Stall', 'EVERY DAY'],
];
const WOODS = ['#0d2a1e', '#101c33', '#3a0d14', '#14110f', '#1d3a3a'];

export function makeSigns(map) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = SIZE;
  const ctx = canvas.getContext('2d');
  const random = seededRandom(23);
  const pick = list => list[Math.floor(random() * list.length)];
  const regions = {};
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  /** Reserva un hueco del atlas y lo pinta con `glow` de brillo de base. */
  function add(name, x, y, w, h, draw) {
    ctx.save();
    ctx.translate(x, y);
    ctx.beginPath();
    ctx.rect(0, 0, w, h);
    ctx.clip();
    draw(w, h);
    ctx.restore();
    regions[name] = [(x + 2) / SIZE, (y + 2) / SIZE, (x + w - 2) / SIZE, (y + h - 2) / SIZE];
  }
  /** Texto de neón: tubo claro con halo de color. */
  function neon(text, x, y, size, color, font = JAPANESE, maxWidth = 1e4) {
    ctx.font = `900 ${size}px ${font}`;
    const fit = Math.min(1, maxWidth / ctx.measureText(text).width);
    ctx.font = `900 ${size * fit}px ${font}`;
    ctx.shadowColor = color;
    ctx.shadowBlur = size * 0.35;
    ctx.fillStyle = color;
    ctx.fillText(text, x, y);
    ctx.shadowBlur = size * 0.12;
    ctx.fillText(text, x, y);
    ctx.shadowBlur = 0;
    ctx.globalAlpha = 0.55;
    ctx.fillStyle = '#fff';
    ctx.fillText(text, x, y);
    ctx.globalAlpha = 1;
  }

  // rótulos verticales de 128 × 512
  VERTICAL.forEach((text, i) => {
    add(`v${i}`, i * 128, 0, 128, 512, (w, h) => {
      const color = NEONS[i % NEONS.length];
      const isSolid = i % 3 === 0;
      ctx.fillStyle = isSolid ? color : '#0b0a12';
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = isSolid ? '#fff' : color;
      ctx.lineWidth = 7;
      ctx.strokeRect(8, 8, w - 16, h - 16);
      const step = (h - 40) / text.length;
      [...text].forEach((letter, k) => {
        const y = 20 + step * (k + 0.5);
        if (isSolid) {
          ctx.font = `900 ${Math.min(96, step * 0.86)}px ${JAPANESE}`;
          ctx.fillStyle = '#fff';
          ctx.fillText(letter, w / 2, y);
        } else neon(letter, w / 2, y, Math.min(96, step * 0.86), color);
      });
    });
  });
  // rótulos horizontales de 512 × 192
  const isLondon = map.id === 'londres';
  (isLondon ? ENGLISH : HORIZONTAL).forEach(([title, subtitle], i) => {
    add(`h${i}`, (i % 4) * 512, 512 + Math.floor(i / 4) * 192, 512, 192, (w, h) => {
      if (isLondon) {
        ctx.fillStyle = WOODS[i % WOODS.length];
        ctx.fillRect(0, 0, w, h);
        ctx.strokeStyle = ctx.fillStyle = '#d9b36a';
        ctx.lineWidth = 3;
        ctx.strokeRect(12, 12, w - 24, h - 24);
        ctx.font = '700 84px Georgia, "Times New Roman", serif';
        ctx.fillText(title, w / 2, 84, w - 60);
        ctx.font = '400 28px Georgia, "Times New Roman", serif';
        ctx.fillText(subtitle.split('').join(' '), w / 2, 148, w - 80);
        return;
      }
      const color = NEONS[(i * 3 + 1) % NEONS.length];
      const isSolid = i % 4 === 1;
      ctx.fillStyle = isSolid ? '#f4f0e6' : '#090910';
      ctx.fillRect(0, 0, w, h);
      if (isSolid) {
        ctx.fillStyle = color;
        ctx.fillRect(0, h - 46, w, 46);
        ctx.fillStyle = '#17171c';
        ctx.font = `900 100px ${JAPANESE}`;
        ctx.fillText(title, w / 2, 76, w - 40);
        ctx.font = `700 30px ${LATIN}`;
        ctx.fillStyle = '#fff';
        ctx.fillText(subtitle, w / 2, h - 22);
      } else {
        ctx.strokeStyle = color;
        ctx.lineWidth = 6;
        ctx.strokeRect(9, 9, w - 18, h - 18);
        neon(title, w / 2, 78, 104, color, JAPANESE, w - 60);
        neon(subtitle, w / 2, 150, 30, NEONS[(i + 4) % NEONS.length], LATIN, w - 60);
      }
    });
  });
  // locales de 512 × 192 vistos desde la calle: tiendas, tabernas, recreativos y persianas echadas
  const people = (ctx, w, count) => {
    ctx.fillStyle = 'rgba(10,10,18,.9)';
    for (let k = 0; k < count; k++) {
      const x = 40 + random() * (w - 80);
      ctx.beginPath();
      ctx.arc(x, 80, 14, 0, 7);
      ctx.roundRect(x - 20, 94, 40, 110, 13);
      ctx.fill();
    }
  };
  const frame = (ctx, w, h, step) => {
    ctx.fillStyle = '#101017';
    for (let x = 0; x <= w; x += step) ctx.fillRect(x - 4, 0, 8, h);
    ctx.fillRect(0, h - 12, w, 12);
    ctx.fillRect(0, 30, w, 6);
  };
  const SHOPS = [
    // tienda abierta toda la noche
    (w, h) => {
      ctx.fillStyle = '#dfeaf6';
      ctx.fillRect(0, 0, w, h);
      for (let row = 0; row < 3; row++) {
        for (let x = 6; x < w * 0.68; x += 9 + random() * 8) {
          ctx.fillStyle = pick(['#d8143c', '#1546d6', '#f5b50a', '#0f9d7a', '#f4f4f4', '#ff6a13', '#33333c']);
          ctx.fillRect(x, 62 + row * 42 - random() * 12, 7, 24);
        }
        ctx.fillStyle = 'rgba(40,40,60,.7)';
        ctx.fillRect(0, 86 + row * 42, w * 0.68, 5);
      }
      people(ctx, w, 2);
      frame(ctx, w, h, 170);
    },
    // taberna con cortinas de tela
    (w, h) => {
      ctx.fillStyle = '#e0852c';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#ffcf86';
      for (let x = 30; x < w; x += 96) ctx.fillRect(x, 78, 58, 60);
      people(ctx, w, 4);
      for (let i = 0; i < 6; i++) {
        ctx.fillStyle = i % 2 ? '#8f1620' : '#a51c28';
        ctx.fillRect(12 + i * 82, 34, 78, 52);
        ctx.fillStyle = '#fff';
        ctx.font = `900 34px ${JAPANESE}`;
        ctx.fillText('営業中大衆酒'[i], 51 + i * 82, 60);
      }
      ctx.fillStyle = '#2b170c';
      ctx.fillRect(0, h - 48, w, 48);
      frame(ctx, w, h, 256);
    },
    // recreativos
    (w, h) => {
      ctx.fillStyle = '#2a0c3e';
      ctx.fillRect(0, 0, w, h);
      for (let x = 14; x < w; x += 62) {
        ctx.fillStyle = pick(NEONS);
        ctx.fillRect(x, 66, 44, 34);
        ctx.fillStyle = '#0d0716';
        ctx.fillRect(x + 4, 70, 36, 26);
        ctx.fillStyle = pick(NEONS);
        ctx.fillRect(x + 12, 76, 20, 12);
        ctx.fillStyle = '#14101f';
        ctx.fillRect(x, 100, 44, 80);
      }
      people(ctx, w, 2);
      ctx.fillStyle = '#ff5fb0';
      for (let x = 8; x < w; x += 18) ctx.fillRect(x, 12, 9, 9);
      frame(ctx, w, h, 512);
    },
    // persiana echada con grafiti
    (w, h) => {
      ctx.fillStyle = '#23252c';
      ctx.fillRect(0, 0, w, h);
      ctx.font = 'italic 900 92px "Arial Black", Impact, sans-serif';
      ctx.lineJoin = 'round';
      ctx.lineWidth = 16;
      const [text, color] = pick([['SUDO', '#19a8c8'], ['NULL', '#c81e62'], ['0xFF', '#5fae2a']]);
      ctx.strokeStyle = '#0a0a0f';
      ctx.strokeText(text, w / 2, h / 2 + 10);
      ctx.fillStyle = color;
      ctx.fillText(text, w / 2, h / 2 + 10);
      ctx.fillStyle = 'rgba(0,0,0,.4)';
      for (let y = 0; y < h; y += 9) ctx.fillRect(0, y, w, 3);
      frame(ctx, w, h, 256);
    },
  ];
  SHOPS.forEach((draw, i) => add(`shop${i}`, i * 512, 1088, 512, 192, draw));
  // máquinas expendedoras, de 128 × 256
  for (let i = 0; i < 4; i++) {
    add(`vending${i}`, i * 128, 1280, 128, 256, (w, h) => {
      ctx.fillStyle = ['#d8143c', '#f0f2f7', '#1546d6', '#0f9d7a'][i];
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#eef6ff';
      ctx.fillRect(10, 22, w - 20, 132);
      for (let row = 0; row < 3; row++) {
        for (let x = 16; x < w - 20; x += 14) {
          ctx.fillStyle = pick(NEONS);
          ctx.fillRect(x, 32 + row * 42, 9, 26);
          ctx.fillStyle = '#1b1b24';
          ctx.fillRect(x, 62 + row * 42, 9, 3);
        }
      }
      ctx.fillStyle = '#14141a';
      ctx.fillRect(18, 200, w - 36, 34);
    });
  }
  // flechas de curva y señales
  const arrow = direction => (w, h) => {
    ctx.fillStyle = '#0c0c10';
    ctx.fillRect(0, 0, w, h);
    ctx.translate(w / 2, h / 2);
    ctx.scale(direction, 1);
    ctx.shadowColor = '#ff8a1a';
    ctx.shadowBlur = 16;
    ctx.fillStyle = '#ffb02a';
    for (const x of [-92, -14]) {
      ctx.beginPath();
      for (const [px, py] of [[x, -92], [x + 44, -92], [x + 100, 0], [x + 44, 92], [x, 92], [x + 56, 0]]) ctx.lineTo(px, py);
      ctx.fill();
    }
  };
  add('arrowL', 512, 1280, 256, 256, arrow(-1));
  add('arrowR', 768, 1280, 256, 256, arrow(1));
  // panel verde de autopista
  add('highway', 1024, 1280, 640, 256, (w, h) => {
    ctx.fillStyle = '#0a5a3c';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 7;
    ctx.strokeRect(10, 10, w - 20, h - 20);
    ctx.fillStyle = '#fff';
    ctx.font = `800 78px ${JAPANESE}`;
    ctx.fillText('環状線', w * 0.36, 88);
    ctx.font = `700 40px ${LATIN}`;
    ctx.fillText('Loop C-7', w * 0.36, 176);
    ctx.font = `700 120px ${LATIN}`;
    ctx.fillText('↑', w * 0.82, 120);
  });
  // arco de salida: 1024 × 160
  add('start', 0, 1536, 1024, 160, (w, h) => {
    ctx.fillStyle = '#07070c';
    ctx.fillRect(0, 0, w, h);
    neon(map.kanji, w * 0.22, h / 2, 96, '#ff2d78', JAPANESE, w * 0.36);
    neon('DEV CIRCUIT', w * 0.68, h / 2, 74, '#19e3ff', LATIN, w * 0.55);
  });
  // mural de pared del garaje, 512 × 340: letras con relieve, goterones y salpicaduras
  add('mural', 1536, 1700, 512, 340, (w, h) => {
    ctx.fillStyle = '#4a4a48';
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 26; i++) {
      ctx.fillStyle = pick(['rgba(200,255,46,.5)', 'rgba(255,106,19,.55)', 'rgba(20,150,170,.6)', 'rgba(20,20,22,.5)']);
      ctx.beginPath();
      ctx.ellipse(random() * w, h * (0.25 + random() * 0.5), 30 + random() * 90, 20 + random() * 50, random() * 3, 0, 7);
      ctx.fill();
    }
    ctx.save();
    ctx.translate(w / 2, h * 0.5);
    ctx.transform(1, -0.07, -0.2, 1, 0, 0);
    ctx.font = `900 200px ${JAPANESE}`;
    ctx.lineJoin = 'round';
    for (const [dx, width, color] of [[14, 44, '#0c0c0e'], [7, 30, '#ff5a10'], [0, 16, '#f4f2ea'], [0, 0, '#101114']]) {
      ctx.strokeStyle = ctx.fillStyle = color;
      ctx.lineWidth = width;
      if (width) ctx.strokeText('夜走', dx, dx);
      ctx.fillText('夜走', dx, dx);
    }
    ctx.restore();
    ctx.fillStyle = '#c8ff2e';
    ctx.font = `italic 900 40px ${LATIN}`;
    ctx.fillText('DEV CIRCUIT CREW', w * 0.52, h * 0.92);
    for (let i = 0; i < 22; i++) {
      const [x, y] = [w * (0.12 + random() * 0.76), h * (0.55 + random() * 0.2)];
      ctx.fillStyle = pick(['#ff5a10', '#f4f2ea', '#0c0c0e', '#c8ff2e']);
      ctx.fillRect(x, y, 2 + random() * 3, 20 + random() * 70);
    }
    for (let i = 0; i < 160; i++) {
      ctx.beginPath();
      ctx.arc(random() * w, random() * h, random() * 3.4, 0, 7);
      ctx.fill();
      if (i % 30 === 0) ctx.fillStyle = pick(['#c8ff2e', '#0c0c0e', '#ff5a10']);
    }
  });
  // pantallas gigantes de 512 × 288
  ['#ff2d78', '#19e3ff', '#7b3cff'].forEach((color, i) => {
    add(`screen${i}`, i * 512, 1700, 512, 288, (w, h) => {
      const sky = ctx.createLinearGradient(0, 0, w, h);
      sky.addColorStop(0, color);
      sky.addColorStop(1, '#0a0618');
      ctx.fillStyle = sky;
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = 'rgba(255,255,255,.9)';
      ctx.beginPath();
      ctx.arc(w * 0.72, h * 0.42, 66, 0, 7);
      ctx.fill();
      ctx.fillStyle = 'rgba(10,6,24,.9)';
      ctx.beginPath();
      for (const [x, y] of [[0, 1], [0, 0.78], [0.2, 0.55], [0.34, 0.7], [0.56, 0.4], [0.8, 0.72], [1, 0.6], [1, 1]]) ctx.lineTo(x * w, y * h);
      ctx.fill();
      neon(['夜の速さ', '限界突破', '未来都市'][i], w * 0.36, h * 0.24, 62, '#ffffff', JAPANESE, w * 0.6);
      ctx.fillStyle = 'rgba(0,0,0,.16)';
      for (let y = 0; y < h; y += 4) ctx.fillRect(0, y, w, 1.6);
    });
  });
  return { canvas, regions };
}
