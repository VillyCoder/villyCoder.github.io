// Partículas y marcas de goma: humo de derrape, agua levantada, chispas, llamas, lluvia y hojas.
// Se guardan en listas de números que el motor manda tal cual a la gráfica.
import { clamp, lerp, reducedMotion, toRgb } from './util.js';

const MAX_PARTICLES = 900;
const SPRITE_FLOATS = 12;
const MARK_FLOATS = 7;
const MAX_MARKS = 1400; // tramos de goma; al llenarse se pisan los más viejos
const RAIN_DROPS = 420;
const LEAVES = 90;

const SHAPES = { smoke: 0, glow: 1, streak: 2, leaf: 3 };
const linear = hex => toRgb(hex).map(v => (v / 255) ** 2);

export function makeEffects({ density = 1 } = {}) {
  let particles = [];
  const sprites = { data: new Float32Array((MAX_PARTICLES + RAIN_DROPS + LEAVES + 300) * SPRITE_FLOATS), count: 0 };
  const marks = { data: new Float32Array(MAX_MARKS * 6 * MARK_FLOATS), count: 0 };
  let nextMark = 0;
  const lastWheel = new Map(); // rueda → último par de puntos de su marca
  const spread = amount => (Math.random() - 0.5) * 2 * amount;

  function emit(p, options) {
    if (particles.length < MAX_PARTICLES) particles.push({ p: [...p], v: [0, 0, 0], age: 0, life: 1, size: 0.3, grow: 0, color: [1, 1, 1], alpha: 0, shape: SHAPES.glow, gravity: 0, drag: 0, stretch: 0, ...options });
  }
  function addSprite(p, size, color, alpha, motion, shape) {
    const { data, count } = sprites;
    if ((count + 1) * SPRITE_FLOATS > data.length) return;
    data.set([p[0], p[1], p[2], size, color[0], color[1], color[2], alpha, motion[0], motion[1], motion[2], shape], count * SPRITE_FLOATS);
    sprites.count++;
  }

  /** Suelta un puñado de partículas de un tipo en un punto. */
  function spawn(kind, p, { count = 1, velocity = [0, 0, 0], color, tint = [0.05, 0.05, 0.06] } = {}) {
    for (let i = 0; i < Math.ceil(count * density); i++) {
      const jitter = amount => velocity.map(v => v + spread(amount));
      if (kind === 'smoke') {
        emit(p.map(v => v + spread(0.16)), {
          v: [...jitter(1).map((v, axis) => (axis === 1 ? 0.6 + Math.random() * 0.8 : v * 0.3))],
          life: 0.9 + Math.random() * 0.8, size: 0.3, grow: 2, color: tint, alpha: 0.12, shape: SHAPES.smoke, drag: 1.4,
        });
      } else if (kind === 'spray') {
        emit(p.map(v => v + spread(0.12)), {
          v: jitter(1.1).map((v, axis) => (axis === 1 ? 1.4 + Math.random() * 1.8 : v)),
          life: 0.34 + Math.random() * 0.25, size: 0.14, grow: 2.6, color: tint, alpha: 0.13, shape: SHAPES.smoke, gravity: 5, drag: 2,
        });
      } else if (kind === 'spark') {
        emit(p, {
          v: jitter(4.5).map((v, axis) => (axis === 1 ? 1 + Math.random() * 4 : v)),
          life: 0.25 + Math.random() * 0.5, size: 0.013, color: [9, 4.2, 1.1], shape: SHAPES.streak, gravity: 15, stretch: 0.045,
        });
      } else if (kind === 'flame') {
        emit(p.map(v => v + spread(0.02)), {
          v: jitter(0.6), life: 0.05 + Math.random() * 0.06, size: 0.11 + Math.random() * 0.05, grow: 1.4,
          color: color ?? (Math.random() < 0.4 ? [3, 4, 9] : [1.2, 2.2, 9]), shape: SHAPES.glow,
        });
      } else if (kind === 'confetti') {
        const hue = linear(['#ff2d78', '#19e3ff', '#ffd23a', '#7bff4a'][i % 4]);
        emit(p.map(v => v + spread(2)), {
          v: [spread(4), 4 + Math.random() * 5, spread(4)], life: 2.4 + Math.random() * 1.4, size: 0.06, color: hue.map(v => v * 1.6), alpha: 1, shape: SHAPES.leaf, gravity: 5, drag: 1.2,
        });
      }
    }
  }

  /** Alarga la marca de una rueda hasta el punto `p`; con `strength` 0 la corta. */
  function mark(key, p, side, strength) {
    if (strength <= 0) {
      lastWheel.delete(key);
      return;
    }
    const pair = [-1, 1].map(s => [p[0] + side[0] * 0.11 * s, p[1] + 0.012, p[2] + side[1] * 0.11 * s]);
    const last = lastWheel.get(key);
    if (last && Math.hypot(p[0] - last.p[0], p[2] - last.p[2]) < 0.35) return;
    if (last) {
      const quad = [last.pair[0], last.pair[1], pair[1], last.pair[0], pair[1], pair[0]];
      const alpha = [last.strength, last.strength, strength, last.strength, strength, strength];
      quad.forEach((q, i) => marks.data.set([...q, 0.004, 0.004, 0.005, alpha[i] * 0.75], ((nextMark * 6 + i) * MARK_FLOATS)));
      nextMark = (nextMark + 1) % MAX_MARKS;
      marks.count = Math.min(MAX_MARKS * 6, Math.max(marks.count, nextMark * 6));
    }
    lastWheel.set(key, { p, pair, strength });
  }

  /* ---------- Lluvia y hojas: siempre alrededor de la cámara ---------- */
  const drops = Array.from({ length: RAIN_DROPS }, () => [Math.random(), Math.random(), Math.random()]);
  function weather(map, eye, velocity, time) {
    const around = (value, center, size) => center + ((((value * size - center) % size) + size) % size) - size / 2;
    if (map.rain) {
      const fall = [velocity[0] * -0.02 + 0.02, -0.55, velocity[2] * -0.02];
      const [tint, size] = [[0.13, 0.15, 0.2], 26];
      for (let i = 0; i < RAIN_DROPS * density; i++) {
        const [a, b, c] = drops[i];
        addSprite([around(a, eye[0], size), around(b - time * 1.1, eye[1], 14), around(c, eye[2], size)], 0.006, tint, 0, fall, SHAPES.streak);
      }
    }
    if (map.id === 'touge') {
      for (let i = 0; i < LEAVES * density; i++) {
        const [a, b, c] = drops[i];
        const sway = Math.sin(time * 1.4 + i) * 0.02;
        const p = [around(a + sway, eye[0], 34), around(b - time * 0.05, eye[1] + 2, 12), around(c + sway + time * 0.02, eye[2], 34)];
        addSprite(p, 0.05, i % 3 ? [0.2, 0.05, 0.015] : [0.26, 0.13, 0.02], 1, [0, 0, 0], SHAPES.leaf);
      }
    }
  }

  function step({ cars, traffic, map, eye, velocity, time, dt }) {
    sprites.count = 0;
    for (const c of cars) if (!c.ghost) trail(c, map, eye);
    for (const v of traffic) streetLights(v, eye);
    particles = particles.filter(q => (q.age += dt) < q.life);
    for (const q of particles) {
      const slow = Math.exp(-q.drag * dt);
      for (let axis = 0; axis < 3; axis++) {
        q.v[axis] *= slow;
        q.p[axis] += q.v[axis] * dt;
      }
      q.v[1] -= q.gravity * dt;
      const t = q.age / q.life;
      const fade = q.shape === SHAPES.smoke ? (1 - t) * Math.min(1, t * 8) : 1 - t * t;
      addSprite(q.p, q.size + q.grow * q.age, q.color.map(v => v * fade), q.alpha * fade, q.stretch ? q.v.map(v => v * q.stretch) : [0, 0, 0], q.shape);
    }
    if (!reducedMotion || !map.rain) weather(map, eye, velocity, time);
  }

  /** Lo que un coche va dejando: humo, agua, goma, llamas y el brillo de faros y pilotos. */
  function trail({ racer: r, wheels, exhausts, velocity, lamp, look, headlights, tails, brake, heading }, map, eye) {
    if (!r) return;
    const slide = r.air > 0 ? 0 : clamp((Math.abs(r.slip) - 0.12) / 0.4, 0, 1);
    const led = linear(look.led);
    const isFast = r.speed > 14;
    const tint = lamp.map((v, i) => 0.014 + Math.min(v, 2) * 0.022 + led[i] * 0.03);
    wheels.forEach(({ p, side }, i) => {
      const isRear = i > 1;
      const strength = Math.max(isRear ? slide : slide * 0.5, r.isBraking && isFast ? 0.4 : 0);
      mark(`${r.id}${i}`, p, side, r.air > 0 ? 0 : strength);
      const slowed = velocity.map(v => v * 0.32);
      if (isRear && slide > 0.1 && Math.random() < 0.35 + slide * 0.6) spawn('smoke', p, { velocity: slowed, tint });
      if (map.wet > 0.4 && r.speed > 22 && r.air === 0 && Math.random() < (isRear ? 0.55 : 0.12) * map.wet) spawn('spray', p, { velocity: velocity.map(v => v * 0.55), tint: tint.map(v => v * 0.9) });
    });
    if (r.isBurning) for (const p of exhausts) spawn('flame', p, { count: 2, velocity: velocity.map(v => v * 0.86) });
    // faros y pilotos solo deslumbran a quien los mira de frente
    const facing = p => {
      const to = eye.map((v, axis) => v - p[axis]);
      return (to[0] * Math.cos(heading) + to[2] * Math.sin(heading)) / Math.hypot(...to);
    };
    if (map.id === 'garaje') return; // aparcado y tan cerca, el resplandor taparía el coche
    for (const p of headlights) {
      const glare = clamp(facing(p) - 0.25, 0, 1) ** 1.5;
      // un poco hacia la cámara, para que la chapa no recorte el halo
      if (glare > 0) addSprite(p.map((v, axis) => v + (eye[axis] - v) * 0.12), 0.6, [1.1, 1.15, 1.25].map(v => v * glare), 0, [0, 0, 0], SHAPES.glow);
    }
    for (const p of tails) {
      const glare = clamp(-facing(p), 0, 1) * lerp(0.35, 1.6, brake);
      addSprite(p, lerp(0.3, 0.55, brake), [glare, glare * 0.03, glare * 0.02], 0, [0, 0, 0], SHAPES.glow);
    }
  }

  /** Pilotos del tráfico: puntos rojos que avisan de lejos. */
  function streetLights({ position, heading, length, brake }, eye) {
    const [c, s] = [Math.cos(heading), Math.sin(heading)];
    const isBehind = (eye[0] - position[0]) * c + (eye[2] - position[2]) * s < 0;
    if (!isBehind) return;
    const glare = lerp(2.2, 5, brake);
    for (const side of [-0.72, 0.72]) {
      const back = length / 2 + 0.05;
      addSprite([position[0] - c * back - s * side, position[1] + 0.8, position[2] - s * back + c * side], 0.6, [glare, glare * 0.03, glare * 0.02], 0, [0, 0, 0], SHAPES.glow);
    }
  }

  return {
    sprites,
    marks,
    spawn,
    step,
    clear() {
      particles = [];
      marks.count = nextMark = 0;
      marks.data.fill(0);
      lastWheel.clear();
    },
  };
}
