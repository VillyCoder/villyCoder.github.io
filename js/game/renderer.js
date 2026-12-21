// Dibuja la escena: cielo, carretera en perspectiva, decorado, karts y capas de efectos.
import { CFG } from './config.js';
import { INK, PAPER, makeBackground, makeGrain } from './sprites.js';
import { lerp, reducedMotion } from './util.js';

const FULL_CIRCLE = Math.PI * 2;
const HORIZON = 0.75; // fracción de la altura que ocupa el fondo
const HIT_BURST_SECONDS = 0.4;
const HAZARD_COLORS = {
  oil: ['#16161d', '#2a2440'],
  sand: ['#e3b46c', '#cf9c52'],
  ice: ['rgba(200,235,255,.85)', 'rgba(170,215,250,.85)'],
};
const AURORA_COLORS = ['#27f795', '#4fd1c5', '#7b5cff'];
// ancho de cada pieza del decorado respecto a la carretera
const SCENERY_WIDTH = { tree: 0.7, board: 1.1, banner: 2.7, chevronL: 0.42, chevronR: 0.42 };

const CAMERA_DEPTH = 1 / Math.tan(((CFG.fieldOfView / 2) * Math.PI) / 180);
const PLAYER_Z = CFG.cameraHeight * CAMERA_DEPTH; // distancia de la cámara al jugador

/** Fotograma del kart: 0 gira a la izquierda, 1 recto, 2 a la derecha. En un trompo los recorre todos. */
function kartFrame(steer, spin, threshold) {
  if (spin) return Math.floor(spin * 2) % 3;
  if (steer > threshold) return 2;
  return steer < -threshold ? 0 : 1;
}

/** `g` es el estado del juego (ver game.js). Devuelve la función que pinta un fotograma. */
export function makeRenderer(canvas, g, { particles, weather, hud }) {
  const ctx = canvas.getContext('2d');
  const grain = makeGrain();
  let background = null;
  let backgroundKey = '';

  function updateBackground() {
    const height = Math.round(g.height * HORIZON);
    const key = `${g.map.bg}-${height}`;
    if (key === backgroundKey) return;
    background = makeBackground(height, g.map.bg);
    backgroundKey = key;
  }

  const spinAngle = r => (g.time < r.spinUntil ? (r.spinUntil - g.time) * 14 : 0);

  /* ---------- Primitivas ---------- */
  function polygon(color, ...points) {
    ctx.fillStyle = color;
    ctx.beginPath();
    for (const [x, y] of points) ctx.lineTo(x, y);
    ctx.closePath();
    ctx.fill();
  }
  function line(x1, y1, x2, y2) {
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
  }
  function drawShadow(x, y, w) {
    ctx.fillStyle = 'rgba(0,0,0,.32)';
    ctx.beginPath();
    ctx.ellipse(x, y - w * 0.02, w * 0.48, w * 0.08, 0, 0, FULL_CIRCLE);
    ctx.fill();
  }
  /** Imagen apoyada en (x, y); `clipY` recorta lo que queda tapado por una cuesta. */
  function drawSprite(img, x, y, w, clipY, rotation = 0) {
    const h = (w * img.height) / img.width;
    const hidden = clipY ? Math.max(0, y - clipY) : 0;
    if (hidden >= h || w < 2) return;
    if (rotation) {
      ctx.save();
      ctx.translate(x, y - h / 2);
      ctx.rotate(rotation);
      ctx.drawImage(img, -w / 2, -h / 2, w, h);
      ctx.restore();
      return;
    }
    const sourceHeight = img.height - (img.height * hidden) / h;
    ctx.drawImage(img, 0, 0, img.width, sourceHeight, x - w / 2, y - h, w, h - hidden);
  }

  /* ---------- Cielo y fondo ---------- */
  function drawAurora() {
    const { width: W, height: H, time } = g;
    ctx.globalAlpha = 0.28;
    AURORA_COLORS.forEach((color, band) => {
      const top = px => H * (0.12 + band * 0.06) + Math.sin((px / W) * 6 + time * 0.3 + band) * H * 0.04;
      const bottom = px => H * (0.18 + band * 0.06) + Math.sin((px / W) * 6 + time * 0.3 + band + 0.5) * H * 0.03;
      ctx.fillStyle = color;
      ctx.beginPath();
      for (let px = 0; px <= W; px += W / 24) ctx.lineTo(px, top(px));
      for (let px = W; px >= 0; px -= W / 24) ctx.lineTo(px, bottom(px));
      ctx.fill();
    });
    ctx.globalAlpha = 1;
  }

  function drawSun() {
    const { width: W, height: H, map } = g;
    const x = W * 0.5 - g.skyOffset * W * 0.15;
    const y = H * map.sunY;
    const r = Math.min(W, H) * (map.sunStripe ? 0.2 : 0.09);

    ctx.save();
    ctx.beginPath();
    ctx.arc(x, y, r, 0, FULL_CIRCLE);
    ctx.clip();
    ctx.fillStyle = map.sun;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
    if (map.sunStripe) {
      ctx.fillStyle = map.sunStripe;
      for (let i = 0; i < 5; i++) ctx.fillRect(x - r, y + r * (0.15 + i * 0.18), r * 2, r * (0.03 + i * 0.02));
    } else if (map.aurora) {
      // de noche es una luna con dos cráteres
      ctx.fillStyle = 'rgba(120,140,180,.35)';
      ctx.beginPath();
      ctx.arc(x - r * 0.3, y - r * 0.2, r * 0.25, 0, FULL_CIRCLE);
      ctx.arc(x + r * 0.35, y + r * 0.3, r * 0.18, 0, FULL_CIRCLE);
      ctx.fill();
    }
    ctx.restore();

    ctx.strokeStyle = INK;
    ctx.lineWidth = Math.max(2, W / 400);
    ctx.beginPath();
    ctx.arc(x, y, r, 0, FULL_CIRCLE);
    ctx.stroke();
  }

  /** Repite la capa a lo ancho; `offset` es el desplazamiento del paralaje en anchos de imagen. */
  function drawLayer(img, offset) {
    const h = g.height * HORIZON;
    const w = (img.width * h) / img.height;
    let x = -((offset * w) % w);
    if (x > 0) x -= w;
    for (; x < g.width; x += w) ctx.drawImage(img, x, 0, w, h);
  }

  function drawBackground() {
    const { width: W, height: H, map } = g;
    const sky = ctx.createLinearGradient(0, 0, 0, H * 0.7);
    sky.addColorStop(0, map.sky[0]);
    sky.addColorStop(0.55, map.sky[1]);
    sky.addColorStop(1, map.sky[2]);
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, W, H);
    if (map.aurora) drawAurora();
    drawSun();
    drawLayer(background.far, g.skyOffset);
    drawLayer(background.mid, g.cityOffset);
    drawLayer(background.near, g.hillOffset);
  }

  /* ---------- Carretera ---------- */
  function project(p, cameraX, cameraY, cameraZ) {
    const { width: W, height: H } = g;
    p.camera.x = -cameraX;
    p.camera.y = p.world.y - cameraY;
    p.camera.z = p.world.z - cameraZ;
    p.screen.scale = CAMERA_DEPTH / p.camera.z;
    p.screen.x = Math.round(W / 2 + (p.screen.scale * p.camera.x * W) / 2);
    p.screen.y = Math.round(H / 2 - (p.screen.scale * p.camera.y * H) / 2);
    p.screen.w = Math.round((p.screen.scale * CFG.roadWidth * W) / 2);
  }

  /** Franja pintada sobre la carretera; x y halfWidth van en medios anchos de carretera. */
  function drawStripe(s, x, halfWidth, color) {
    const a = s.p1.screen;
    const b = s.p2.screen;
    const ax = a.x + x * a.w;
    const bx = b.x + x * b.w;
    const aw = a.w * halfWidth;
    const bw = b.w * halfWidth;
    polygon(color, [ax - aw, a.y], [ax + aw, a.y], [bx + bw, b.y], [bx - bw, b.y]);
  }

  function drawLaneMarks(a, b, color) {
    const aHalf = a.w / 72;
    const bHalf = b.w / 72;
    for (let lane = 1; lane < CFG.lanes; lane++) {
      const ax = a.x - a.w + (a.w * 2 * lane) / CFG.lanes;
      const bx = b.x - b.w + (b.w * 2 * lane) / CFG.lanes;
      polygon(color, [ax - aHalf, a.y], [ax + aHalf, a.y], [bx + bHalf, b.y], [bx - bHalf, b.y]);
    }
  }

  function drawHazard(s) {
    const { x, w, kind } = s.hazard;
    drawStripe(s, x, w, HAZARD_COLORS[kind][s.index % 2]);
    if (s.index % 3 === 0) {
      const shine = kind === 'oil' ? 'rgba(140,90,255,.55)' : 'rgba(255,255,255,.6)';
      drawStripe(s, x - w * 0.3, 0.05, shine);
    }
  }

  function drawSegment(s, fog) {
    const a = s.p1.screen; // borde cercano
    const b = s.p2.screen; // borde lejano
    const { road, grass, rumble, lane } = s.color;
    const height = a.y - b.y;
    const aEdge = a.w + a.w / 7; // carretera más piano
    const bEdge = b.w + b.w / 7;

    ctx.fillStyle = grass;
    ctx.fillRect(0, b.y, g.width, height);
    for (const side of [-1, 1]) {
      polygon(
        rumble,
        [a.x + side * aEdge, a.y],
        [a.x + side * a.w, a.y],
        [b.x + side * b.w, b.y],
        [b.x + side * bEdge, b.y],
      );
    }
    const isStartLine = s.index < 2;
    const startColor = s.index === 0 ? PAPER : INK;
    drawStripe(s, 0, 1, isStartLine ? startColor : road);
    if (lane && !isStartLine) drawLaneMarks(a, b, lane);
    if (s.hazard) drawHazard(s);
    if (s.boost != null) drawStripe(s, s.boost, 0.22, s.index % 2 ? '#ffd27a' : '#ee1f66');

    if (height > 0.5) {
      ctx.strokeStyle = INK;
      ctx.lineWidth = Math.max(1, a.w * 0.012);
      line(a.x - aEdge, a.y, b.x - bEdge, b.y);
      line(a.x + aEdge, a.y, b.x + bEdge, b.y);
    }
    if (fog > 0.01) {
      ctx.globalAlpha = fog;
      ctx.fillStyle = g.map.fog;
      ctx.fillRect(0, b.y, g.width, height);
      ctx.globalAlpha = 1;
    }
  }

  /** Proyecta y pinta la carretera de cerca a lejos; la curva se acumula segmento a segmento. */
  function drawRoad(base, basePercent, cameraZ, playerY) {
    const { segments, player, drawDistance } = g;
    const cameraX = player.x * CFG.roadWidth;
    const cameraY = playerY + CFG.cameraHeight;
    let maxY = g.height;
    let x = 0;
    let dx = -(base.curve * basePercent);
    for (let n = 0; n < drawDistance; n++) {
      const s = segments[(base.index + n) % segments.length];
      const isNextLap = s.index < base.index;
      const z = cameraZ - (isNextLap ? g.trackLength : 0);
      s.clip = maxY;
      project(s.p1, cameraX - x, cameraY, z);
      project(s.p2, cameraX - x - dx, cameraY, z);
      x += dx;
      dx += s.curve;
      const isBehind = s.p1.camera.z <= CAMERA_DEPTH;
      const isHidden = s.p2.screen.y >= s.p1.screen.y || s.p2.screen.y >= maxY;
      if (isBehind || isHidden) continue;
      drawSegment(s, Math.min(0.85, Math.pow(n / drawDistance, 2.2) * 1.1));
      maxY = s.p1.screen.y;
    }
  }

  /* ---------- Decorado, objetos y karts ---------- */
  const worldToPixels = scale => (scale * g.width * CFG.roadWidth) / 2;

  function sceneryImage({ kind, variant }) {
    if (kind === 'tree') return g.sprites.trees[variant];
    if (kind === 'board') return g.sprites.boards[variant];
    return g.sprites[kind];
  }
  function drawScenery(s) {
    const { x, y, scale } = s.p1.screen;
    const unit = worldToPixels(scale);
    for (const item of s.scenery) {
      drawSprite(sceneryImage(item), x + item.x * unit, y, unit * SCENERY_WIDTH[item.kind], s.clip);
    }
  }
  function drawBoxes(s) {
    const { x, y, scale } = s.p1.screen;
    const unit = worldToPixels(scale);
    const w = unit * 0.16;
    for (const box of s.boxes) {
      if (g.time < box.back) continue;
      const boxX = x + box.x * unit;
      const bob = Math.sin(g.time * 4 + box.x * 3) * w * 0.12;
      const tilt = reducedMotion ? 0 : Math.sin(g.time * 2 + box.x) * 0.15;
      drawShadow(boxX, y, w);
      drawSprite(g.sprites.box, boxX, y - w * 0.35 + bob, w, s.clip, tilt);
    }
  }

  /** Cono de rebufo: del rival hasta el morro del jugador. */
  function drawDraftCone(x, y, w, charge) {
    const { width: W, height: H } = g;
    const playerWidth = W * CFG.kartDrawWidth;
    ctx.save();
    ctx.globalAlpha = 0.1 + 0.25 * charge;
    const fade = ctx.createLinearGradient(0, y, 0, H);
    fade.addColorStop(0, 'rgba(159,216,255,0)');
    fade.addColorStop(1, 'rgba(159,216,255,.9)');
    polygon(
      fade,
      [x - w * 0.3, y - w * 0.15],
      [x + w * 0.3, y - w * 0.15],
      [W / 2 + playerWidth * 0.55, H],
      [W / 2 - playerWidth * 0.55, H],
    );
    ctx.globalAlpha = 0.45 + 0.4 * charge;
    ctx.strokeStyle = '#eaf6ff';
    ctx.lineWidth = Math.max(1.5, W / 600);
    ctx.setLineDash([W / 40, W / 30]);
    ctx.lineDashOffset = -g.time * W * 0.6;
    for (const f of [-0.35, 0, 0.35]) line(x + f * w * 0.5, y - w * 0.1, W / 2 + f * playerWidth, H);
    ctx.restore();
  }

  /** Estrella de golpe sobre un kart; `age` son los segundos desde el impacto. */
  function drawHitBurst(x, y, size, age) {
    const radius = size * 0.5 * (1 + age * 2);
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(age * 3);
    ctx.globalAlpha = Math.max(0, 1 - age * 2.5);
    ctx.fillStyle = '#ffd27a';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 3;
    ctx.beginPath();
    for (let i = 0; i < 16; i++) {
      const angle = (i / 16) * FULL_CIRCLE;
      const r = radius * (i % 2 ? 0.45 : 1);
      ctx.lineTo(Math.cos(angle) * r, Math.sin(angle) * r);
    }
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  function drawRival(r, x, y, unit, clip) {
    const { player, time } = g;
    const w = unit * CFG.kartDrawWidth;
    if (g.racing && player.draftTarget === r && y < clip) drawDraftCone(x, y, w, player.draft);
    const spin = spinAngle(r);
    const lift = time < r.boostUntil ? w * 0.02 : 0;
    drawShadow(x, y, w);
    drawSprite(g.karts[r.id][kartFrame(r.steer, spin, 0.3)], x, y - lift, w, clip, spin);
    if (time - r.hitAt < HIT_BURST_SECONDS) drawHitBurst(x, y - w * 0.4, w * 0.6, time - r.hitAt);
    if (w > 26 && y < clip) hud.nameTag(r, x, y - w * 0.85, w);
  }
  function drawMovers(s) {
    s.movers.sort((a, b) => b.z - a.z);
    for (const m of s.movers) {
      const percent = (m.z % CFG.segmentLength) / CFG.segmentLength;
      const unit = worldToPixels(lerp(s.p1.screen.scale, s.p2.screen.scale, percent));
      const x = lerp(s.p1.screen.x, s.p2.screen.x, percent) + m.x * unit;
      const y = lerp(s.p1.screen.y, s.p2.screen.y, percent);
      if (m.kind === 'kart') {
        drawRival(m.racer, x, y, unit, s.clip);
      } else if (m.kind === 'rocket') {
        const w = unit * 0.1;
        drawShadow(x, y, w);
        drawSprite(g.sprites.rocket, x, y - w * 0.4, w, s.clip);
      } else {
        const w = unit * 0.14;
        drawShadow(x, y, w);
        drawSprite(g.sprites.bug, x, y, w, s.clip);
      }
    }
  }

  /** Reparte karts, cohetes y bugs en el segmento que pisan. */
  function placeMovers() {
    for (const s of g.segments) s.movers.length = 0;
    const place = (kind, z, x, racer) => g.segmentAt(z).movers.push({ kind, z, x, racer });
    for (const r of g.racers) if (r !== g.player) place('kart', r.z, r.x, r);
    for (const k of g.rockets) if (k.active) place('rocket', k.progress % g.trackLength, k.x);
    for (const b of g.bugs) if (b.active) place('bug', b.z, b.x);
  }

  /** De lejos a cerca, para que lo cercano tape lo lejano. */
  function drawObjects(base) {
    const { segments } = g;
    for (let n = g.drawDistance - 1; n > 0; n--) {
      const s = segments[(base.index + n) % segments.length];
      if (!(s.p1.screen.scale > 0)) continue;
      drawScenery(s);
      if (s.boxes) drawBoxes(s);
      drawMovers(s);
    }
  }

  /** Temblor del kart, mayor cuanto más corre. */
  function engineRattle() {
    if (reducedMotion) return 0;
    const size = 1.5 * Math.random() * (g.player.speed / CFG.maxSpeed) * (g.width / 640);
    return Math.random() < 0.5 ? -size : size;
  }
  function drawPlayer(segment, percent) {
    const { width: W, height: H, player, kick } = g;
    const scale = CAMERA_DEPTH / PLAYER_Z;
    const w = worldToPixels(scale) * CFG.kartDrawWidth * (1 + kick * 0.03);
    const cameraY = lerp(segment.p1.camera.y, segment.p2.camera.y, percent);
    const y = H / 2 - (scale * cameraY * H) / 2 + engineRattle() + kick * W * 0.006;
    const spin = spinAngle(player);
    const lean = reducedMotion ? 0 : player.steer * 0.04;
    drawShadow(W / 2, y, w);
    drawSprite(g.karts[player.id][kartFrame(player.steer, spin, 0.2)], W / 2, y, w, 0, spin || lean);
  }

  /* ---------- Capas de encima ---------- */
  function drawSpeedLines(count, color) {
    const { width: W, height: H } = g;
    const size = Math.max(W, H);
    ctx.strokeStyle = color;
    ctx.lineWidth = Math.max(1.5, W / 500);
    ctx.beginPath();
    for (let i = 0; i < count; i++) {
      const angle = Math.random() * FULL_CIRCLE;
      const inner = size * (0.35 + Math.random() * 0.15);
      const outer = inner + size * 0.25;
      ctx.moveTo(W / 2 + Math.cos(angle) * inner, H / 2 + Math.sin(angle) * inner * 0.7);
      ctx.lineTo(W / 2 + Math.cos(angle) * outer, H / 2 + Math.sin(angle) * outer * 0.7);
    }
    ctx.stroke();
  }
  function drawSpeed() {
    const { player, time } = g;
    if (!g.racing || reducedMotion) return;
    if (time < player.boostUntil) drawSpeedLines(22, 'rgba(243,233,210,.55)');
    else if (player.draftTarget) drawSpeedLines(Math.round(6 + player.draft * 18), 'rgba(190,230,255,.6)');
    else if (player.speed > CFG.maxSpeed * 0.92) drawSpeedLines(6, 'rgba(243,233,210,.25)');
  }
  function drawFlash() {
    if (g.flash <= 0) return;
    ctx.fillStyle = `rgba(${g.flashColor},${Math.min(0.5, g.flash)})`;
    ctx.fillRect(0, 0, g.width, g.height);
  }
  function drawPaperGrain() {
    ctx.globalAlpha = 0.07;
    ctx.globalCompositeOperation = 'multiply';
    for (let x = 0; x < g.width; x += grain.width) {
      for (let y = 0; y < g.height; y += grain.height) ctx.drawImage(grain, x, y);
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
  }

  function applyCameraShake() {
    let x = 0;
    let y = 0;
    if (g.shake > 0) {
      const strength = (18 * g.shake * g.width) / 800;
      x = (Math.random() - 0.5) * strength;
      y = (Math.random() - 0.5) * strength;
    }
    ctx.translate(x, y - g.kick * g.height * 0.012);
  }

  return function render() {
    updateBackground();
    const { player, trackLength } = g;
    const { segmentLength } = CFG;
    const cameraZ = (((player.z - PLAYER_Z) % trackLength) + trackLength) % trackLength;
    const base = g.segmentAt(cameraZ);
    const basePercent = (cameraZ % segmentLength) / segmentLength;
    const playerSegment = g.segmentAt(player.z);
    const playerPercent = (player.z % segmentLength) / segmentLength;
    const playerY = lerp(playerSegment.p1.world.y, playerSegment.p2.world.y, playerPercent);

    ctx.save();
    applyCameraShake();
    drawBackground();
    drawRoad(base, basePercent, cameraZ, playerY);
    placeMovers();
    drawObjects(base);
    drawPlayer(playerSegment, playerPercent);
    ctx.restore();

    weather.draw();
    particles.draw();
    drawSpeed();
    drawFlash();
    drawPaperGrain();
    if (g.racing) hud.draw();
  };
}
