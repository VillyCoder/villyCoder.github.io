// Récords públicos sin servidor: se leen de records.json y se envían como un aviso (issue) en GitHub.
// Allí, una acción repite la carrera con estas mismas reglas y solo la apunta si el tiempo es real.
import { MAPS } from './tracks.js';

const REPOSITORY = 'https://github.com/VillyCoder/villyCoder.github.io';
const MAX_URL = 7800; // GitHub rechaza direcciones más largas

let records = {};
/** Descarga la tabla; si no hay conexión o aún no existe, se queda vacía. */
export async function loadRecords() {
  try {
    const response = await fetch(new URL('../../records.json', import.meta.url), { cache: 'no-cache' });
    if (response.ok) records = await response.json();
  } catch {
    // sin tabla: solo cuentan los tiempos de este navegador
  }
}
/** Marcas de un circuito, de más rápida a más lenta. */
export const recordsOf = mapId => records[mapId] ?? [];

/** Página de GitHub con la marca ya escrita: solo falta pulsar «Create». Null si no cabe. */
export function submitUrl(mapId, run) {
  const { car, gearbox, isPerfect, replay } = run;
  const body = [
    'Esta marca se comprueba sola: una acción repite la carrera y, si el tiempo es real, la apunta en la tabla.',
    'No cambies el bloque de abajo.',
    '',
    '```json',
    JSON.stringify({ map: mapId, car, gearbox, isPerfect, replay }),
    '```',
  ].join('\n');
  const query = new URLSearchParams({ title: `[récord] ${MAPS[mapId].name} · ${run.time.toFixed(3)} s`, body });
  const url = `${REPOSITORY}/issues/new?${query}`;
  return url.length > MAX_URL ? null : url;
}
