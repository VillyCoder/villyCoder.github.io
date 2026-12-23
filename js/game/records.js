// Récords públicos: se leen de records.json y se envían como un aviso (issue) en GitHub, a través del buzón si lo hay.
// Allí, una acción repite la carrera con estas mismas reglas y solo la apunta si el tiempo es real.
import { recordIssue } from './record-issue.js';

const REPOSITORY = 'https://github.com/VillyCoder/villyCoder.github.io';
/** Dirección del buzón (herramientas/buzon). Vacía mientras no esté en marcha: se publica con cuenta de GitHub. */
export const MAILBOX = '';
const MAX_URL = 7800; // GitHub rechaza direcciones más largas

// lo que guarda la acción no siempre vuelve a publicar la web: por eso se lee antes del repositorio
const SOURCES = ['https://raw.githubusercontent.com/VillyCoder/villyCoder.github.io/main/records.json', new URL('../../records.json', import.meta.url)];
const PATIENCE = 2500; // ms

let records = {};
/** Descarga la tabla; si no hay conexión o aún no existe, se queda vacía. */
export async function loadRecords() {
  for (const source of SOURCES) {
    try {
      const response = await fetch(source, { cache: 'no-cache', signal: AbortSignal.timeout(PATIENCE) });
      if (!response.ok) continue;
      records = await response.json();
      return;
    } catch {
      // se prueba con la siguiente; sin tabla, solo cuentan los tiempos de este navegador
    }
  }
}
/** Marcas de un circuito, de más rápida a más lenta. */
export const recordsOf = mapId => records[mapId] ?? [];

/** Página de GitHub con la marca ya escrita: solo falta pulsar «Create». Null si no cabe: haría falta cambiar de mando más de 3500 veces. */
export function submitUrl(mapId, { car, isPerfect, replay, time }) {
  const url = `${REPOSITORY}/issues/new?${new URLSearchParams(recordIssue({ map: mapId, car, isPerfect, replay }, time))}`;
  return url.length > MAX_URL ? null : url;
}

/** Manda la marca al buzón con el nombre del piloto. Lanza un error si no llega. */
export async function sendRecord(mapId, { car, isPerfect, replay }, name) {
  const response = await fetch(MAILBOX, { method: 'POST', body: JSON.stringify({ map: mapId, car, isPerfect, replay, name }) });
  if (!response.ok) throw new Error(`Buzón: ${response.status}`);
}
