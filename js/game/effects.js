// Efectos que flotan sobre la escena: partículas (humo, chispas, confeti…) y el tiempo de cada mapa.
import { CFG } from './config.js';
import { PAPER } from './sprites.js';
import { reducedMotion } from './util.js';

const MAX_PARTICLES = 260;
const MAX_FLAKES = 70;
const DUST_FLAKES = 25;
const CONFETTI_COLORS = ['#ee1f66', PAPER, '#27f795', '#4f7cf7', '#ffd27a'];

// speed y size: [mínimo, variación aleatoria]
const KINDS = {
  confetti: { life: 2.2, speed: [120, 220], size: [5, 5] },
  spark: { life: 0.45, speed: [260, 300], size: [2, 0], color: '#fff3c4' },
  smoke: { life: 0.9, speed: [20, 30], size: [10, 10], color: '#c9c4bd' },
  flame: { life: 0.35, speed: [60, 60], size: [6, 6] },
  dust: { life: 0.6, speed: [40, 60], size: [8, 8], color: '#cdb89a' },
  ring: { life: 0.45, speed: [0, 0], size: [10, 0], color: PAPER },
};
const vary = ([min, extra]) => min + Math.random() * extra;

/** `g` es el estado del juego (ver game.js). */
export function makeParticles(ctx, g) {
  const particles = Array.from({ length: MAX_PARTICLES }, () => ({ life: 0 }));

  function verticalSpeed(kind, sin, speed) {
    if (kind === 'confetti') return -Math.abs(sin * speed) - 120;
    if (kind === 'flame') return 90 + Math.random() * 60;
    if (kind === 'smoke') return -30 - Math.random() * 30;
    return sin * speed - 40;
  }
  function defaultColor(kind, i) {
    if (kind === 'confetti') return CONFETTI_COLORS[i % CONFETTI_COLORS.length];
    if (kind === 'flame') return Math.random() < 0.5 ? '#ffd27a' : '#ee1f66';
    return KINDS[kind].color;
  }

  /** Lanza `count` partículas en (x, y); si no quedan libres, las que sobran se pierden. */
  function spawn(kind, x, y, count, { spread = 0, color } = {}) {
    const { life, speed: speedRange, size } = KINDS[kind];
    for (let i = 0; i < count; i++) {
      const p = particles.find(q => q.life <= 0);
      if (!p) return;
      const angle = Math.random() * Math.PI * 2;
      const speed = vary(speedRange);
      p.kind = kind;
      p.x = x + spread * (Math.random() - 0.5);
      p.y = y;
      p.life = p.maxLife = life;
      p.vx = Math.cos(angle) * speed;
      p.vy = verticalSpeed(kind, Math.sin(angle), speed);
      p.size = vary(size) * Math.max(1, g.width / 800);
      p.color = color || defaultColor(kind, i);
    }
  }

  function step(dt) {
    for (const p of particles) {
      if (p.life <= 0) continue;
      p.life -= dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      if (p.kind === 'confetti') p.vy += 260 * dt;
      else if (p.kind === 'flame') p.size *= 0.95;
    }
  }

  function drawOne(p, left) {
    ctx.fillStyle = ctx.strokeStyle = p.color;
    if (p.kind === 'confetti') {
      ctx.fillRect(p.x, p.y, p.size, p.size * 0.6);
      return;
    }
    ctx.beginPath();
    if (p.kind === 'spark') {
      ctx.lineWidth = 3;
      ctx.moveTo(p.x, p.y);
      ctx.lineTo(p.x - p.vx * 0.04, p.y - p.vy * 0.04);
      ctx.stroke();
    } else if (p.kind === 'ring') {
      ctx.lineWidth = Math.max(2, g.width / 300) * left;
      ctx.ellipse(p.x, p.y, (1 - left) * g.width * 0.35, (1 - left) * g.width * 0.08, 0, 0, Math.PI * 2);
      ctx.stroke();
    } else {
      const grows = p.kind === 'dust' || p.kind === 'smoke';
      ctx.arc(p.x, p.y, p.size * (grows ? 2 - left : left), 0, Math.PI * 2);
      ctx.fill();
    }
  }
  function draw() {
    for (const p of particles) {
      if (p.life <= 0) continue;
      const left = p.life / p.maxLife;
      ctx.globalAlpha = Math.min(1, left * 1.4) * (p.kind === 'smoke' ? 0.55 : 1);
      drawOne(p, left);
    }
    ctx.globalAlpha = 1;
  }

  const clear = () => particles.forEach(p => (p.life = 0));

  return { spawn, step, draw, clear };
}

/** Nieve o polvo en suspensión, según el mapa. */
export function makeWeather(ctx, g) {
  const flakes = Array.from({ length: MAX_FLAKES }, () => ({
    x: Math.random(),
    y: Math.random(),
    size: 0.5 + Math.random(),
    phase: Math.random() * 6,
  }));
  const isActive = () => !reducedMotion && g.map.weather;

  function step(dt, curve) {
    if (!isActive()) return;
    const speed = g.player.speed / CFG.maxSpeed;
    const drift = g.player.steer + curve * 0.1;
    for (const f of flakes) {
      if (g.map.weather === 'snow') {
        f.y += dt * (0.12 + f.size * 0.1 + speed * 0.25);
        f.x += dt * (Math.sin(g.time + f.phase) * 0.03 - drift * 0.08 * speed);
      } else {
        f.x += dt * (0.25 + speed * 0.6) * f.size;
        f.y += dt * 0.02;
      }
      if (f.y > 1) {
        f.y = 0;
        f.x = Math.random();
      }
      if (f.x > 1) f.x = 0;
      if (f.x < 0) f.x = 1;
    }
  }

  function draw() {
    if (!isActive()) return;
    const { width: W, height: H } = g;
    if (g.map.weather === 'snow') {
      ctx.fillStyle = 'rgba(255,255,255,.85)';
      for (const f of flakes) {
        ctx.beginPath();
        ctx.arc(f.x * W, f.y * H, (f.size * W) / 400, 0, Math.PI * 2);
        ctx.fill();
      }
    } else {
      ctx.fillStyle = 'rgba(230,190,130,.5)';
      for (const f of flakes.slice(0, DUST_FLAKES)) {
        ctx.fillRect(f.x * W, f.y * H * 0.8 + H * 0.2, (f.size * W) / 160, (f.size * W) / 600);
      }
    }
  }

  return { step, draw };
}
