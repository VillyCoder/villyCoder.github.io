// Lo que el juego recuerda en este navegador: el garaje y la mejor contrarreloj de cada circuito.
// Si el almacenamiento está bloqueado, se juega igual pero no se guarda nada.
import { CFG, CARS, LEDS, PAINTS, RIMS, VINYLS } from './config.js';
import { MAP_IDS } from './tracks.js';

const SETUP_KEY = 'dc-garaje-noche';
const bestKey = mapId => `dc-noche2-${mapId}`; // el número cambia con la física: las marcas viejas ya no se pueden repetir

function read(key) {
  try {
    return JSON.parse(localStorage.getItem(key));
  } catch {
    return null;
  }
}
function write(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // almacenamiento bloqueado o lleno
  }
}

/** Ajustes guardados; lo que ya no exista en el juego vuelve a su valor de fábrica. */
export function loadSetup() {
  const saved = read(SETUP_KEY) ?? {};
  const pick = (key, options, fallback = options[0]) => (options.includes(saved[key]) ? saved[key] : fallback);
  return {
    mode: pick('mode', ['carrera', 'crono']),
    map: pick('map', MAP_IDS),
    car: pick('car', CARS.map(c => c.id)),
    color: pick('color', PAINTS),
    vinyl: pick('vinyl', VINYLS, 'rayo'),
    led: pick('led', LEDS),
    rim: pick('rim', RIMS, RIMS[1]),
    level: pick('level', Object.keys(CFG.levels), 'normal'),
    traffic: pick('traffic', ['si', 'no']),
  };
}
export const saveSetup = setup => write(SETUP_KEY, setup);

/** Mejor contrarreloj del circuito: { time, car, isPerfect, replay } o null. */
export const bestRun = mapId => read(bestKey(mapId));
export function saveBestRun(mapId, run) {
  const best = bestRun(mapId);
  if (!best || run.time < best.time) write(bestKey(mapId), run);
}
