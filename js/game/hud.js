// Marcadores dibujados sobre la carrera: posición, vuelta, tacómetro, barras y avisos.
import { CFG } from './config.js';
import { standings, rpm } from './rules.js';
import { INK, PAPER } from './sprites.js';
import { clamp, formatTime, reducedMotion } from './util.js';

export const ITEM_NAMES = { rocket: 'COHETE', bug: 'BUG' };

const PANEL = 'rgba(10,10,10,.82)';
const LINE = '#353535';
const MUTED = '#8d8d8d';
const PINK = '#ee1f66';
const GREEN = '#27f795';
const YELLOW = '#ffd27a';
const DRAFT_ON = '#9fd8ff';
const DRAFT_OFF = '#5f7d91';
const FULL_CIRCLE = Math.PI * 2;

/** El negro del kart no se ve sobre los paneles oscuros: ahí se usa gris claro. */
const readableColor = r => (r.color === '#2b2b2b' ? '#d9d9d9' : r.color);

/** `g` es el estado del juego (ver game.js). */
export function makeHud(canvas, g) {
  const ctx = canvas.getContext('2d');
  const cssWidth = () => canvas.clientWidth || g.width;

  /** Píxeles de canvas por unidad de interfaz: mantiene el texto legible en cualquier tamaño. */
  const hudScale = () => (g.width / cssWidth()) * clamp(cssWidth() / 640, 0.85, 1.5);

  const setFont = (px, weight = 700) => (ctx.font = `${weight} ${px}px "Source Code Pro", monospace`);

  function text(s, x, y, px, { color = PAPER, weight = 700 } = {}) {
    setFont(px, weight);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillStyle = color;
    ctx.fillText(s, x, y);
  }
  function outlinedText(s, x, y, px, color) {
    setFont(px);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = px * 0.12;
    ctx.lineJoin = 'round';
    ctx.strokeStyle = INK;
    ctx.strokeText(s, x, y);
    ctx.fillStyle = color;
    ctx.fillText(s, x, y);
  }
  function panel(x, y, w, h, u) {
    ctx.fillStyle = PANEL;
    ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = LINE;
    ctx.lineWidth = u;
    ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
  }
  const caption = (s, x, y, u) => text(s, x, y, 10 * u, { color: MUTED, weight: 400 });

  /** Barra de diez bloques con su título. */
  function meter(x, y, label, value, color, u) {
    panel(x, y, 150 * u, 36 * u, u);
    caption(label, x + 8 * u, y + 4 * u, u);
    for (let i = 0; i < 10; i++) {
      ctx.fillStyle = value * 10 > i ? color : LINE;
      ctx.fillRect(x + 8 * u + i * 13.4 * u, y + 19 * u, 10 * u, 10 * u);
    }
  }

  /** Nombre del rival sobre su kart. */
  function nameTag(r, x, y, kartWidth) {
    const px = clamp(kartWidth * 0.06, 8, 10) * hudScale();
    setFont(px);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    const w = ctx.measureText(r.name).width;
    ctx.fillStyle = 'rgba(10,10,10,.8)';
    ctx.fillRect(x - w / 2 - 5, y - px - 4, w + 10, px + 6);
    ctx.fillStyle = readableColor(r);
    ctx.fillRect(x - w / 2 - 5, y + 1, w + 10, 2);
    ctx.fillStyle = PAPER;
    ctx.fillText(r.name, x, y);
  }

  /** Tacómetro con la marcha en el centro y la velocidad debajo. */
  function tachometer(cx, cy, radius, u) {
    const { player, time, setup } = g;
    const topSpeed = CFG.maxSpeed * player.carStats.speed;
    const revs = clamp(rpm(player.gear, player.speed / topSpeed, CFG), 0, 1.05);
    const shown = Math.min(1, revs);
    const start = Math.PI * 0.75;
    const sweep = Math.PI * 1.5;
    const needle = start + sweep * shown;
    const redLight = setup.gearbox === 'manual' && revs >= 0.99 && Math.floor(time * 16) % 2;

    const disc = (r, color) => {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, FULL_CIRCLE);
      ctx.fill();
    };
    const dialArc = (from, to, color) => {
      ctx.strokeStyle = color;
      ctx.beginPath();
      ctx.arc(cx, cy, radius * 0.8, from, to);
      ctx.stroke();
    };
    const centered = (s, dy, size, color, weight) => {
      setFont(radius * size, weight);
      ctx.fillStyle = color;
      ctx.fillText(s, cx, cy + radius * dy);
    };

    disc(radius, 'rgba(10,10,10,.85)');
    ctx.strokeStyle = LINE;
    ctx.lineWidth = u;
    ctx.stroke();

    ctx.lineWidth = radius * 0.13;
    ctx.lineCap = 'butt';
    dialArc(start, start + sweep, '#2a2a2a');
    dialArc(start + sweep * 0.85, start + sweep, PINK);
    dialArc(start, needle, revs > 0.85 ? YELLOW : PAPER);

    ctx.strokeStyle = redLight ? PINK : PAPER;
    ctx.lineWidth = Math.max(2, u * 2);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + Math.cos(needle) * radius * 0.72, cy + Math.sin(needle) * radius * 0.72);
    ctx.stroke();
    disc(radius * 0.36, '#151515');

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const justShifted = time < player.shiftCutUntil + 0.15;
    centered(String(player.gear), 0.02, 0.46, justShifted ? YELLOW : PAPER, 700);
    centered(String(Math.round(player.speed * CFG.kmh)), 0.6, 0.22, PAPER, 700);
    centered('km/h', 0.8, 0.13, MUTED, 400);
    centered(setup.gearbox === 'auto' ? 'AUTO' : 'MAN', -0.55, 0.13, MUTED, 400);
  }

  function positionList(order, x, y, u) {
    panel(x, y, 150 * u, (order.length * 16 + 10) * u, u);
    order.forEach((r, i) => {
      const rowY = y + (5 + i * 16) * u;
      ctx.fillStyle = readableColor(r);
      ctx.fillRect(x + 8 * u, rowY + 3 * u, 6 * u, 8 * u);
      const style = r.player ? { color: PAPER, weight: 700 } : { color: MUTED, weight: 400 };
      text(`${i + 1} ${r.name}`, x + 20 * u, rowY, 11 * u, style);
    });
  }

  /** En móvil solo cabe la barra de rebufo: turbo y objeto ya tienen botones grandes. */
  function narrowDraftBar(x, y, w, u) {
    const { player } = g;
    ctx.fillStyle = PANEL;
    ctx.fillRect(x, y, w, 8 * u);
    ctx.fillStyle = player.draftTarget ? DRAFT_ON : DRAFT_OFF;
    ctx.fillRect(x, y, w * player.draft, 8 * u);
    text('REBUFO', x, y - 12 * u, 9 * u, { color: player.draftTarget ? DRAFT_ON : MUTED });
  }
  function wideMeters(x, bottom, u) {
    const { player } = g;
    meter(x, bottom - 36 * u, '[REBUFO]', player.draft, player.draftTarget ? DRAFT_ON : DRAFT_OFF, u);
    meter(x, bottom - 78 * u, '[TURBO]', player.turbo, player.turbo >= 1 ? GREEN : PAPER, u);
    panel(x + 158 * u, bottom - 36 * u, 92 * u, 36 * u, u);
    caption('[OBJETO]', x + 166 * u, bottom - 32 * u, u);
    const item = player.item ? ITEM_NAMES[player.item] : '—';
    text(item, x + 166 * u, bottom - 18 * u, 14 * u, { color: player.item ? PINK : MUTED });
  }

  /** Cuenta atrás, META y avisos cortos («¡REBUFO!», «ÚLTIMA VUELTA»…). */
  function announcements(narrow, u) {
    const { width: W, height: H, mode, time, banner } = g;
    if (mode === 'count') {
      outlinedText(String(Math.ceil(g.countdown)), W / 2, H * 0.4, 120 * u, PAPER);
      return;
    }
    if (mode === 'finish') outlinedText(g.player.finished ? 'META' : 'TIEMPO', W / 2, H * 0.36, 64 * u, PAPER);
    if (time < banner.until) {
      const age = time - banner.at;
      const pop = reducedMotion ? 1 : Math.min(1, 0.6 + age * 4) * (age < 0.12 ? 1.1 : 1);
      ctx.save();
      ctx.translate(W / 2, H * 0.27);
      ctx.scale(pop, pop);
      outlinedText(banner.text, 0, 0, (narrow ? 30 : 40) * u, banner.color);
      ctx.restore();
    }
  }

  function draw() {
    const { width: W, height: H, racers, player, time } = g;
    const u = hudScale();
    const margin = 10 * u;
    const narrow = cssWidth() < 600;
    const order = standings(racers, g.trackLength);
    const position = order.indexOf(player) + 1;
    const lap = clamp(player.lap + 1, 1, CFG.laps);

    panel(margin, margin, 104 * u, 56 * u, u);
    caption('[POS]', margin + 8 * u, margin + 6 * u, u);
    const positionColor = position === 1 ? GREEN : PAPER;
    text(`${position}/${racers.length}`, margin + 8 * u, margin + 20 * u, 28 * u, { color: positionColor });

    const right = W - margin;
    panel(right - 120 * u, margin, 120 * u, 56 * u, u);
    caption(`[VUELTA ${lap}/${CFG.laps}]`, right - 112 * u, margin + 6 * u, u);
    const timeColor = CFG.timeLimit - time < 10 ? PINK : PAPER;
    text(formatTime(time), right - 112 * u, margin + 22 * u, 18 * u, { color: timeColor });

    if (!narrow) positionList(order, margin, margin + 64 * u, u);

    const radius = (narrow ? 44 : 52) * u;
    const cx = margin + radius;
    const cy = H - margin - radius;
    tachometer(cx, cy, radius, u);
    if (narrow) narrowDraftBar(margin, cy - radius - 14 * u, radius * 2, u);
    else wideMeters(cx + radius + 10 * u, H - margin, u);

    announcements(narrow, u);
  }

  return { draw, nameTag };
}
