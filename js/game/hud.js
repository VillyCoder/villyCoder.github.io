// Marcador: velocímetro con nitro, posición, tiempos, minimapa, derrape, carteles y nombres de los rivales.
import { CFG } from './config.js';
import * as rules from './rules.js';
import { clamp, formatTime, lerp } from './util.js';

const FONT = '"Barlow Condensed", "Arial Narrow", sans-serif';
const FONT_SCALE = 1.22; // es una letra estrecha: a igual cuerpo se lee más pequeña
const WHITE = '#f4f7ff';
const DIM = 'rgba(244,247,255,.72)';
const PANEL = 'rgba(6,7,14,.55)';
const CYAN = '#19e3ff';
const LIME = '#c8ff2e';
const AMBER = '#ffd23a';
const SLANT = -0.16; // inclinación de números y paneles

export function makeHud(canvas) {
  const ctx = canvas.getContext('2d');
  let mapCache = null;
  let shownPosition = 0;
  let positionChangedAt = -9;

  function text(value, x, y, size, color = WHITE, { align = 'left', weight = 900, slant = SLANT, glow = null, hasShadow = true } = {}) {
    ctx.save();
    ctx.translate(x, y);
    ctx.font = `${slant ? 'italic ' : ''}${weight} ${size * FONT_SCALE}px ${FONT}`;
    ctx.textAlign = align;
    ctx.textBaseline = 'alphabetic';
    if (glow) {
      ctx.shadowColor = glow;
      ctx.shadowBlur = size * 0.4;
    } else if (hasShadow) {
      ctx.shadowColor = 'rgba(0,0,0,.8)';
      ctx.shadowBlur = size * 0.14;
    }
    ctx.fillStyle = color;
    ctx.fillText(value, 0, 0);
    ctx.restore();
  }
  function panel(x, y, w, h) {
    ctx.save();
    ctx.translate(x, y);
    ctx.transform(1, 0, SLANT, 1, 0, 0);
    ctx.fillStyle = PANEL;
    ctx.fillRect(0, 0, w, h);
    ctx.restore();
  }
  function arc(x, y, r, from, to, width, color) {
    ctx.beginPath();
    ctx.arc(x, y, r, from, to);
    ctx.lineWidth = width;
    ctx.strokeStyle = color;
    ctx.stroke();
  }

  /** Velocímetro: vueltas por dentro, nitro por fuera. */
  function drawGauge(player, x, y, r, now) {
    const [start, end] = [Math.PI * 0.75, Math.PI * 2.1];
    const at = t => lerp(start, end, t);
    const topSpeed = CFG.maxSpeed * player.stats.speed;
    const isLimiting = player.limiterAt !== null;
    // contra el corte, la aguja rebota
    const bounce = isLimiting ? 0.035 * Math.abs(Math.sin(now * 50)) : 0;
    const rpm = (clamp(rules.rpm(player.gear, player.speed / topSpeed, CFG), 0, isLimiting ? 1 : 1.05) - bounce) / 1.1;
    const isRedline = rpm > 0.84;
    // aviso de cambio: el rojo parpadea justo antes de que entre la siguiente marcha
    const isWarning = player.gear < CFG.gearTop.length && player.throttle > 0 && (isLimiting || rpm * 1.1 > CFG.warnRpm);
    const red = isWarning && Math.floor(now * 26) % 2 ? '#ffd9de' : '#ff2a48';
    const shade = ctx.createRadialGradient(x, y, r * 0.2, x, y, r * 1.25);
    shade.addColorStop(0, 'rgba(6,7,14,.72)');
    shade.addColorStop(0.8, 'rgba(6,7,14,.5)');
    shade.addColorStop(1, 'rgba(6,7,14,0)');
    ctx.fillStyle = shade;
    ctx.beginPath();
    ctx.arc(x, y, r * 1.25, 0, 7);
    ctx.fill();
    ctx.lineCap = 'butt';
    arc(x, y, r * 0.84, at(0), at(0.8), r * 0.05, 'rgba(244,247,255,.22)');
    arc(x, y, r * 0.84, at(0.8), at(1), r * 0.05, 'rgba(255,45,72,.75)');
    for (let i = 0; i <= 9; i++) {
      const a = at((i / 9) * 0.97);
      const [c, s] = [Math.cos(a), Math.sin(a)];
      ctx.beginPath();
      ctx.moveTo(x + c * r * 0.78, y + s * r * 0.78);
      ctx.lineTo(x + c * r * 0.89, y + s * r * 0.89);
      ctx.lineWidth = r * 0.018;
      ctx.strokeStyle = i > 7 ? '#ff4058' : WHITE;
      ctx.stroke();
    }
    ctx.save();
    ctx.shadowColor = isRedline ? '#ff2a48' : CYAN;
    ctx.shadowBlur = r * (isWarning ? 0.3 : 0.12);
    arc(x, y, r * 0.84, at(0), at(rpm), r * 0.05, isRedline ? red : CYAN);
    const needle = at(rpm);
    ctx.beginPath();
    ctx.moveTo(x + Math.cos(needle) * r * 0.72, y + Math.sin(needle) * r * 0.72);
    ctx.lineTo(x + Math.cos(needle) * r * 0.9, y + Math.sin(needle) * r * 0.9);
    ctx.lineWidth = r * 0.03;
    ctx.strokeStyle = WHITE;
    ctx.stroke();
    // nitro
    arc(x, y, r * 1.02, at(0), at(1), r * 0.075, 'rgba(244,247,255,.14)');
    const color = player.isBurning ? '#9fe9ff' : player.isNitroReady && player.nitro >= CFG.nitroMinimum ? '#2f8dff' : '#7d8794';
    ctx.shadowColor = color;
    ctx.shadowBlur = r * (player.isBurning ? 0.3 : 0.1);
    // sin carga para prender, en gris
    if (player.nitro > 0.005) arc(x, y, r * 1.02, at(0), at(player.nitro), r * 0.075, color);
    ctx.restore();
    text(Math.round(player.speed * CFG.kmh), x + r * 0.34, y + r * 0.18, r * 0.52, WHITE, { align: 'right', glow: player.isBurning ? '#2f8dff' : null });
    text('km/h', x + r * 0.32, y + r * 0.38, r * 0.14, DIM, { align: 'right' });
    text(player.gear, x + r * 0.62, y + r * 0.18, r * 0.36, isRedline ? red : AMBER, { align: 'center' });
    text('NITRO', x + r * 0.5, y + r * 0.92, r * 0.13, player.isBurning && Math.floor(now * 12) % 2 ? WHITE : '#6fb4ff', { align: 'center' });
  }

  /** Trazado del minimapa, dibujado una vez por circuito y tamaño. */
  function mapShape(track, size) {
    if (mapCache?.track === track && mapCache.size === size) return mapCache;
    const [xs, zs] = [track.samples.map(s => s.x), track.samples.map(s => s.z)];
    const [left, right, top, bottom] = [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)];
    const scale = size / Math.max(right - left, bottom - top);
    const at = (x, z) => [(x - (left + right) / 2) * scale, (z - (top + bottom) / 2) * scale];
    const path = new Path2D();
    track.samples.forEach((s, i) => path[i ? 'lineTo' : 'moveTo'](...at(s.x, s.z)));
    path.closePath();
    return (mapCache = { track, size, at, path });
  }
  function drawMap({ track, racers }, ghost, cx, cy, size) {
    const { at, path } = mapShape(track, size);
    ctx.save();
    ctx.translate(cx, cy);
    ctx.lineJoin = 'round';
    const shade = ctx.createRadialGradient(0, 0, size * 0.3, 0, 0, size * 0.75);
    shade.addColorStop(0, 'rgba(6,7,14,.6)');
    shade.addColorStop(1, 'rgba(6,7,14,0)');
    ctx.fillStyle = shade;
    ctx.fillRect(-size, -size, size * 2, size * 2);
    for (const [width, color] of [[0.075, 'rgba(6,7,14,.7)'], [0.04, 'rgba(244,247,255,.85)']]) {
      ctx.lineWidth = size * width;
      ctx.strokeStyle = color;
      ctx.stroke(path);
    }
    const s = {};
    const dots = [...racers, ...(ghost ? [{ ...ghost, color: CYAN }] : [])].sort((a, b) => Number(Boolean(a.player)) - Number(Boolean(b.player)));
    for (const r of dots) {
      track.sampleAt(r.z, s);
      const [x, y] = at(s.x, s.z);
      const isPlayer = r === racers.find(q => q.player);
      ctx.beginPath();
      ctx.arc(x, y, size * (isPlayer ? 0.05 : 0.036), 0, 7);
      ctx.fillStyle = isPlayer ? LIME : r.led ?? r.color;
      ctx.fill();
      ctx.lineWidth = size * 0.012;
      ctx.strokeStyle = isPlayer ? '#fff' : '#05060c';
      ctx.stroke();
    }
    ctx.restore();
  }

  function drawStandings(order, player, u, x, y, trackLength) {
    const mine = rules.progress(player, trackLength);
    order.forEach((r, i) => {
      const top = y + i * 25 * u;
      const isPlayer = r === player;
      ctx.save();
      ctx.translate(x, top);
      ctx.transform(1, 0, SLANT, 1, 0, 0);
      ctx.fillStyle = isPlayer ? LIME : PANEL;
      ctx.fillRect(0, -17 * u, 208 * u, 22 * u);
      ctx.fillStyle = r.led ?? r.color;
      ctx.fillRect(0, -17 * u, 4 * u, 22 * u);
      ctx.restore();
      text(`${i + 1}`, x + 13 * u, top, 14 * u, isPlayer ? '#0b0c0e' : DIM, { hasShadow: !isPlayer });
      text(r.name, x + 31 * u, top, 14 * u, isPlayer ? '#0b0c0e' : WHITE, { hasShadow: !isPlayer });
      if (!isPlayer) {
        const gap = Math.round(rules.progress(r, trackLength) - mine);
        text(r.finished ? 'META' : `${gap > 0 ? '+' : ''}${gap} m`, x + 200 * u, top, 12 * u, DIM, { align: 'right', weight: 700 });
      }
    });
  }

  function drawNames({ racers, player, track }, project, u) {
    const placed = []; // de cerca a lejos: si dos nombres se pisan, manda el más cercano
    const ahead = racers.map(r => ({ r, gap: track.gap(r.z, player.z) })).filter(({ r, gap }) => r !== player && gap > 3 && gap < 90);
    for (const { r, gap } of ahead.sort((a, b) => a.gap - b.gap)) {
      const point = project(r);
      if (!point) continue;
      const [x, y] = [point.x * canvas.width, point.y * canvas.height];
      if (placed.some(other => Math.abs(other - x) < 74 * u)) continue;
      placed.push(x);
      ctx.globalAlpha = clamp((90 - gap) / 30, 0, 1);
      text(r.name, x, y - 8 * u, 13 * u, WHITE, { align: 'center' });
      ctx.fillStyle = r.led;
      ctx.beginPath();
      ctx.moveTo(x - 5 * u, y - 3 * u);
      ctx.lineTo(x + 5 * u, y - 3 * u);
      ctx.lineTo(x, y + 4 * u);
      ctx.fill();
      ctx.globalAlpha = 1;
      if (player.draftTarget === r) {
        // corchete de rebufo: se cierra según se carga
        const [w, h] = [lerp(90, 46, player.draft) * u, 16 * u];
        ctx.strokeStyle = CYAN;
        ctx.lineWidth = 2.5 * u;
        for (const side of [-1, 1]) {
          ctx.beginPath();
          ctx.moveTo(x + side * (w - 8 * u), y + 8 * u);
          ctx.lineTo(x + side * w, y + 8 * u);
          ctx.lineTo(x + side * w, y + 8 * u + h);
          ctx.lineTo(x + side * (w - 8 * u), y + 8 * u + h);
          ctx.stroke();
        }
      }
    }
  }

  function drawCenter({ player }, { mode, countdown, banner, now }, w, h, u) {
    if (mode === 'count') {
      const count = Math.ceil(countdown);
      const t = 1 - (countdown - Math.floor(countdown));
      ctx.globalAlpha = clamp(1.6 - t * 1.4, 0, 1);
      text(count, w / 2, h * 0.46, lerp(230, 150, Math.min(1, t * 3)) * u, WHITE, { align: 'center', glow: LIME });
      ctx.globalAlpha = 1;
      // semáforo
      for (let i = 0; i < 3; i++) {
        ctx.beginPath();
        ctx.arc(w / 2 + (i - 1) * 46 * u, h * 0.16, 15 * u, 0, 7);
        ctx.fillStyle = i < 4 - count ? '#ff2a3c' : 'rgba(255,42,60,.16)';
        ctx.shadowColor = '#ff2a3c';
        ctx.shadowBlur = i < 4 - count ? 24 * u : 0;
        ctx.fill();
        ctx.shadowBlur = 0;
      }
      text('Pisa el acelerador justo antes del verde: salida perfecta', w / 2, h * 0.22 + 14 * u, 14 * u, DIM, { align: 'center', slant: 0 });
    }
    if (now < banner.until) {
      const age = now - banner.at;
      const pop = 1 + 0.5 * Math.max(0, 1 - age * 7);
      ctx.globalAlpha = clamp((banner.until - now) * 4, 0, 1);
      text(banner.text, w / 2, h * 0.3, 44 * u * pop, WHITE, { align: 'center', glow: banner.color });
      ctx.globalAlpha = 1;
    }
    if (player.drifting && Math.abs(player.slip) > 0.2 && player.driftScore > 8) {
      const angle = Math.round((Math.abs(player.slip) * 180) / Math.PI);
      text(Math.round(player.driftScore * 10).toLocaleString('es-ES'), w / 2, h * 0.17, 46 * u, WHITE, { align: 'center', glow: AMBER });
      text(`DERRAPE ${angle}°`, w / 2, h * 0.17 + 22 * u, 15 * u, AMBER, { align: 'center' });
    }
  }

  /** Aviso de curva cerrada: una flecha por cada 35 grados que va a girar la pista, del lado hacia el que gira. */
  function drawTurn({ player, track }, w, h, u) {
    const ahead = player.z + Math.max(18, player.speed * 0.7);
    const change = track.sampleAt(ahead + 60).heading - track.sampleAt(ahead).heading;
    const turn = Math.atan2(Math.sin(change), Math.cos(change));
    if (Math.abs(turn) < 0.6) return;
    const side = Math.sign(turn);
    const count = Math.min(3, Math.floor(Math.abs(turn) / 0.6));
    ctx.save();
    ctx.lineWidth = 8 * u;
    ctx.lineJoin = 'miter';
    ctx.strokeStyle = count > 2 ? '#ff4058' : AMBER;
    ctx.shadowColor = 'rgba(0,0,0,.8)';
    ctx.shadowBlur = 6 * u;
    for (let i = 0; i < count; i++) {
      const x = w / 2 + side * (w * 0.2 + i * 22 * u);
      ctx.beginPath();
      ctx.moveTo(x, h * 0.34 - 18 * u);
      ctx.lineTo(x + side * 15 * u, h * 0.34);
      ctx.lineTo(x, h * 0.34 + 18 * u);
      ctx.stroke();
    }
    ctx.restore();
  }

  function draw(state) {
    const { sim, ghost, project, touch, now, reference } = state;
    const { width: w, height: h } = canvas;
    const { player, track, racers } = sim;
    const isTall = h > w;
    const u = clamp(isTall ? w / 520 : Math.min(w / 1280, h / 640), 0.45, 3);
    ctx.clearRect(0, 0, w, h);
    drawNames(sim, project, u);
    drawCenter(sim, state, w, h, u);
    if (state.mode === 'race') drawTurn(sim, w, h, u);

    const pad = 22 * u;
    const order = sim.standings();
    const time = player.finishTime ?? sim.time;
    if (racers.length > 1) {
      const position = order.indexOf(player) + 1;
      if (position !== shownPosition) {
        shownPosition = position;
        positionChangedAt = now;
      }
      const pop = 1 + 0.35 * Math.max(0, 1 - (now - positionChangedAt) * 4);
      text(position, pad + 34 * u, pad + 52 * u, 66 * u * pop, WHITE, { align: 'center', glow: position === 1 ? AMBER : LIME });
      text(`/${racers.length}`, pad + 60 * u, pad + 52 * u, 26 * u, DIM);
      if (!isTall) drawStandings(order, player, u, pad, pad + 86 * u, track.length);
    } else {
      text('CONTRARRELOJ', pad, pad + 20 * u, 17 * u, AMBER);
      if (reference) text(`${reference.label} ${formatTime(reference.time)}`, pad, pad + 42 * u, 14 * u, DIM);
      if (ghost) {
        const gap = Math.round(rules.progress(player, track.length) - rules.progress(ghost, track.length));
        text(`${gap >= 0 ? '+' : ''}${gap} m`, pad, pad + 72 * u, 26 * u, gap >= 0 ? '#27f795' : '#ff5f6e');
      }
    }
    const right = w - pad;
    panel(right - 186 * u, pad - 4 * u, 190 * u, 58 * u);
    text(formatTime(time), right - 8 * u, pad + 22 * u, 25 * u, WHITE, { align: 'right' });
    text(`VUELTA ${clamp(player.lap + 1, 1, CFG.laps)}/${CFG.laps}`, right - 12 * u, pad + 44 * u, 15 * u, DIM, { align: 'right' });

    // con pantalla táctil, los botones ocupan la esquina derecha
    const r = (touch ? 74 : 118) * u;
    if (touch) drawGauge(player, isTall ? w * 0.36 : w / 2, h - r * 1.1, r, now);
    else drawGauge(player, w - r * 1.35, h - r * 1.18, r, now);
    const size = (touch ? 92 : 150) * u;
    if (touch) drawMap(sim, ghost, right - size * 0.6, pad + 76 * u + size * 0.5, size);
    else drawMap(sim, ghost, pad + size * 0.6, h - pad - size * 0.55, size);
  }

  return { draw, clear: () => ctx.clearRect(0, 0, canvas.width, canvas.height) };
}
