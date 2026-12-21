// Convierte el trazado de un mapa (tracks.js) en la lista de segmentos que se dibuja y se recorre.
import { CFG } from './config.js';

const RUMBLE_LENGTH = 3; // segmentos de cada color en el piano
const PAD_LENGTH = 5; // segmentos que ocupa un pad de turbo
const HAZARD_HALF_WIDTH = 0.3;

const easeIn = (a, b, t) => a + (b - a) * t * t;
const easeInOut = (a, b, t) => a + (b - a) * (-Math.cos(t * Math.PI) / 2 + 0.5);

const makePoint = (z, y) => ({
  world: { y, z },
  camera: { x: 0, y: 0, z: 0 },
  screen: { x: 0, y: 0, w: 0, scale: 0 },
});

/** Curvas y desniveles: cada tramo entra, se mantiene y sale con suavidad. */
function buildSegments(map) {
  const segments = [];
  const lastY = () => (segments.length ? segments[segments.length - 1].p2.world.y : 0);
  const add = (curve, y) => {
    const index = segments.length;
    segments.push({
      index,
      p1: makePoint(index * CFG.segmentLength, lastY()),
      p2: makePoint((index + 1) * CFG.segmentLength, y),
      color: Math.floor(index / RUMBLE_LENGTH) % 2 ? map.dark : map.light,
      curve,
      scenery: [], // decorado fijo
      movers: [], // karts, cohetes y bugs; se rellena en cada fotograma
      boost: null, // posición x del pad de turbo
      boxes: null,
      hazard: null,
      clip: 0, // altura de pantalla que tapa el terreno de delante
    });
  };

  for (const [enter, hold, leave, curve, rise] of map.layout) {
    const startY = lastY();
    // 'home': vuelve a la altura de salida para que el circuito cierre
    const height = rise === 'home' ? -startY / CFG.segmentLength : rise;
    const endY = startY + height * CFG.segmentLength;
    const total = enter + hold + leave;
    for (let i = 0; i < enter; i++) add(easeIn(0, curve, i / enter), easeInOut(startY, endY, i / total));
    for (let i = 0; i < hold; i++) add(curve, easeInOut(startY, endY, (enter + i) / total));
    for (let i = 0; i < leave; i++) {
      add(easeInOut(curve, 0, i / leave), easeInOut(startY, endY, (enter + hold + i) / total));
    }
  }
  return segments;
}

/** Árboles, vallas y flechas repartidos con reglas fijas: el mismo mapa sale siempre igual. */
function addScenery(segments) {
  segments.forEach(({ index: i, curve, scenery }) => {
    if (i > 8 && i % 11 === 0) {
      scenery.push({ kind: 'tree', variant: (i / 11) % 4, x: (i % 22 ? -1 : 1) * (1.5 + ((i * 7) % 10) / 10) });
    }
    if (i > 8 && i % 17 === 5) {
      const variant = Math.floor((i / 17) % 4);
      scenery.push({ kind: 'tree', variant, x: (i % 34 > 17 ? 1 : -1) * (2.6 + ((i * 3) % 8) / 10) });
    }
    if (i % 95 === 40) {
      scenery.push({ kind: 'board', variant: Math.floor(i / 95) % 5, x: (i % 190 > 95 ? 1 : -1) * 1.75 });
    }
    if (Math.abs(curve) >= 4 && i % 6 === 0) {
      scenery.push(curve > 0 ? { kind: 'chevronR', x: -1.3 } : { kind: 'chevronL', x: 1.3 });
    }
  });
  segments[0].scenery.push({ kind: 'banner', x: 0 });
}

function addPickupsAndHazards(segments, map) {
  for (const at of map.boxes) {
    if (segments[at]) segments[at].boxes = [-0.55, 0, 0.55].map(x => ({ x, back: 0 }));
  }
  for (const [at, x] of map.pads) {
    for (const s of segments.slice(at, at + PAD_LENGTH)) s.boost = x;
  }
  for (const [at, x, length] of map.hazards) {
    for (const s of segments.slice(at, at + length)) s.hazard = { x, w: HAZARD_HALF_WIDTH, kind: map.hazard };
  }
}

export function buildRoad(map) {
  const segments = buildSegments(map);
  addScenery(segments);
  addPickupsAndHazards(segments, map);
  return segments;
}
