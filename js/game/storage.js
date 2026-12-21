// Lo que el juego recuerda en localStorage: el garaje y el mejor tiempo de cada mapa.
// Si el navegador bloquea el almacenamiento, se juega igual pero no se guarda nada.
import { CARS, BODY_COLORS, DETAIL_COLORS } from './config.js';
import { MAP_IDS } from './tracks.js';

const SETUP_KEY = 'dc-garage';
const bestKey = mapId => `dc-best-${mapId}`;

function read(key) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
function write(key, value) {
  try {
    localStorage.setItem(key, value);
  } catch {
    // almacenamiento bloqueado o lleno
  }
}

/** Descarta valores guardados que ya no existan en el juego. */
function sanitize(s) {
  return {
    car: CARS.some(c => c.id === s.car) ? s.car : 'formula',
    color: BODY_COLORS.includes(s.color) ? s.color : BODY_COLORS[0],
    detail: DETAIL_COLORS.includes(s.detail) ? s.detail : DETAIL_COLORS[0],
    map: MAP_IDS.includes(s.map) ? s.map : MAP_IDS[0],
    gearbox: s.gearbox === 'manual' ? 'manual' : 'auto',
  };
}

export function loadSetup() {
  try {
    return sanitize(JSON.parse(read(SETUP_KEY)) || {});
  } catch {
    return sanitize({});
  }
}
export const saveSetup = setup => write(SETUP_KEY, JSON.stringify(setup));

/** Mejor tiempo del mapa en segundos, o null si aún no hay. */
export const bestTime = mapId => Number(read(bestKey(mapId))) || null;
export function saveBestTime(mapId, seconds) {
  const best = bestTime(mapId);
  if (!best || seconds < best) write(bestKey(mapId), seconds.toFixed(2));
}
