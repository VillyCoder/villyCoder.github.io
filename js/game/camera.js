// Cámara: persigue al jugador, va en el capó o pegada al parachoques, y rueda planos en la salida,
// la meta y los menús.
import { CFG } from './config.js';
import { clamp, lerp, reducedMotion } from './util.js';

const BASE_FOV = 1.02; // rad, en vertical
const MIN_HORIZONTAL_FOV = 0.8; // en móvil vertical se abre hasta ver los dos lados de la pista
const VIEWS = {
  persecucion: { distance: 6, height: 2.05, look: 1 },
  lejos: { distance: 7.4, height: 2.5, look: 1 },
  capo: { distance: -0.35, height: 1.16, look: 0.98 },
  parachoques: { distance: -2.1, height: 0.56, look: 0.62 },
};
const NAMES = Object.keys(VIEWS);
// planos del garaje según la sección abierta; `along` y `up`, el punto del coche al que se mira
const SHOTS = {
  car: { around: 2.5, distance: 6.1, lift: 1.05, along: 0, up: 0.42, fov: 0.8 },
  map: { around: 2.9, distance: 8.6, lift: 2.3, along: 0, up: 0.5, fov: 0.9 },
  race: { around: 3.0, distance: 6.6, lift: 0.7, along: 0, up: 0.6, fov: 0.8 },
  color: { around: 2.05, distance: 5.9, lift: 1.5, along: 0, up: 0.4, fov: 0.8 },
  vinyl: { around: 1.6, distance: 5.8, lift: 0.95, along: 0, up: 0.38, fov: 0.8 },
  rim: { around: 1.95, distance: 2.5, lift: 0.5, along: 1.25, up: 0.2, fov: 0.8 },
  led: { around: 0.72, distance: 5.6, lift: 0.42, along: 0, up: 0.4, fov: 0.8 },
};
const SHOT_KEYS = Object.keys(SHOTS.car);

export function makeCamera() {
  let current = 0;
  let heading = null;
  let fov = BASE_FOV;
  let roll = 0;
  let height = 0;
  let shake = 0;
  let orbit = 0;
  let push = 0; // retroceso de la cámara al acelerar con nitro
  let wobbleTime = 0;
  let shot = { ...SHOTS.car }; // plano del garaje, a medio camino hacia el que toca

  const angleTo = (from, to) => {
    const d = to - from;
    return d - Math.PI * 2 * Math.round(d / (Math.PI * 2));
  };

  /** `mode` es race, count, finish, menu o garage; `lookBack` mira hacia atrás mientras se mantiene. */
  function step({ sim, focus, mode, section, countdown, aspect, lookBack, dt }) {
    const { track } = sim;
    const s = track.sampleAt(focus.z, {});
    const position = [s.x + s.rx * focus.x, focus.y, s.z + s.rz * focus.x];
    const speed = focus.speed / CFG.maxSpeed;
    const isBoosting = focus.isBurning || sim.time < focus.boostUntil;
    const motion = reducedMotion ? 0 : 1;
    const view = VIEWS[NAMES[current]];
    const isOnboard = view.distance < 0;
    const wanted = s.heading + focus.yaw + focus.slip * (isOnboard ? 1 : 0.42);
    if (heading === null) {
      heading = wanted;
      height = focus.y;
    }
    heading += angleTo(heading, wanted) * Math.min(1, dt * (isOnboard ? 22 : 7.5));
    height += (focus.y - height) * Math.min(1, dt * 16);
    height = clamp(height, focus.y - 1.2, focus.y + 0.8);
    push += (motion * (isBoosting ? 1.1 : 0) - push) * Math.min(1, dt * 3);
    fov += (BASE_FOV + motion * (speed * speed * 0.2 + (isBoosting ? 0.2 : 0)) - fov) * Math.min(1, dt * 4);
    roll += (motion * (focus.steer * 0.02 + focus.slip * 0.06 + s.bank * 0.4) - roll) * Math.min(1, dt * 5);
    shake = Math.max(0, shake - dt * 1.8);
    wobbleTime += dt;

    let distance = view.distance + (isOnboard ? 0 : push * 0.75 + speed * 0.35);
    let lift = view.height;
    let around = lookBack ? Math.PI : 0;
    let lens = fov;
    let aimUp = null; // altura a la que mira en el garaje
    if (mode === 'count') {
      const t = clamp((countdown - 0.5) / (CFG.countdown - 0.5), 0, 1);
      const ease = t * t * (3 - 2 * t);
      around = ease * 2.5;
      distance = lerp(view.distance, 6.4, ease);
      lift = lerp(view.height, 0.7, ease);
    } else if (mode === 'finish') {
      orbit += dt * 0.55;
      around = 2.2 + orbit;
      [distance, lift] = [5.6, 0.95];
    } else if (mode === 'menu') {
      // plano rasante de tres cuartos que se mece muy despacio delante del coche
      orbit += dt * 0.1;
      around = Math.sin(orbit) * 0.4 + 2.45;
      [distance, lift] = [6.4, 0.95];
    } else if (mode === 'garage') {
      orbit += dt * 0.35 * motion;
      for (const key of SHOT_KEYS) shot[key] += (SHOTS[section][key] - shot[key]) * Math.min(1, dt * 3.2);
      around = shot.around + Math.sin(orbit) * 0.16;
      ({ distance, lift } = shot);
      // en vertical el coche tiene que caber a lo ancho y quedar por encima del menú
      if (aspect < 1) distance *= 1.15;
      aimUp = shot.up - (aspect < 1 ? 0.75 : 0);
      lens = shot.fov;
    } else orbit = 0;

    const direction = heading + around;
    const [dx, dz] = [Math.cos(direction), Math.sin(direction)];
    const isOrbiting = mode !== 'race' && Math.abs(around) > 0.02;
    // temblor: golpes y el traqueteo propio de ir muy rápido
    const rattle = motion * (shake * shake * 0.3 + speed ** 4 * 0.006 + (isBoosting ? 0.008 : 0));
    const wobble = k => (Math.sin(wobbleTime * (31 + k * 7)) + Math.sin(wobbleTime * (47 + k * 5) + k)) * rattle;
    let eye = [position[0] - dx * distance, height + lift, position[2] - dz * distance];
    // que no atraviese la valla en curva
    const nearest = track.sampleAt(focus.z - Math.cos(around) * distance, {});
    const side = (eye[0] - nearest.x) * nearest.rx + (eye[2] - nearest.z) * nearest.rz;
    const over = Math.abs(side) - (track.wallX - 0.5);
    if (over > 0) eye = [eye[0] - nearest.rx * Math.sign(side) * over, eye[1], eye[2] - nearest.rz * Math.sign(side) * over];
    const ahead = isOrbiting ? 0 : 9;
    const slope = s.slope * Math.cos(around);
    const target = [position[0] + dx * ahead, height + (aimUp ?? (isOrbiting ? 0.62 : view.look)) + slope * ahead * 0.75, position[2] + dz * ahead];
    if (mode === 'menu' && aspect > 1) { // el coche, a la derecha del rótulo
      target[0] += dz * 1.7;
      target[2] -= dx * 1.7;
    }
    if (mode === 'garage') {
      for (const point of [target, eye]) {
        point[0] += Math.cos(heading) * shot.along;
        point[2] += Math.sin(heading) * shot.along;
      }
    }
    const verticalFov = Math.max(lens, 2 * Math.atan(Math.tan((MIN_HORIZONTAL_FOV + lens - BASE_FOV) / 2) / aspect));
    return {
      eye: eye.map((v, i) => v + wobble(i)),
      target: target.map((v, i) => v + wobble(i + 1) * 0.6),
      fov: Math.min(verticalFov, 1.7),
      roll: isOrbiting || lookBack ? 0 : roll,
      isHidden: view.distance < -1 && mode === 'race', // desde el parachoques no se ve el propio coche
    };
  }

  return {
    step,
    /** Pasa a la siguiente vista. */
    next: () => (current = (current + 1) % NAMES.length),
    shake(amount) {
      if (!reducedMotion) shake = Math.max(shake, amount);
    },
    reset() {
      heading = null;
      fov = BASE_FOV;
      roll = shake = push = 0;
    },
  };
}
