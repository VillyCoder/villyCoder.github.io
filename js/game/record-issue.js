// Cómo viaja una marca: una issue de GitHub con la repetición dentro. La escriben el juego y el buzón
// (herramientas/buzon), y la lee herramientas/apuntar-record.mjs.
import { MAPS } from './tracks.js';

/** Nombre de piloto: de 2 a 16 letras, cifras, espacios o guiones, empezando por letra o cifra. */
export const isPilotName = name => typeof name === 'string' && /^[\p{L}\p{N}][\p{L}\p{N} _-]{1,15}$/u.test(name) && !name.endsWith(' ');

/** `name` solo lo rellena el buzón; en una issue enviada a mano, el nombre es el del usuario de GitHub. */
export function recordIssue({ map, car, isPerfect, replay, name }, time) {
  const body = [
    'Esta marca se comprueba sola: una acción repite la carrera y, si el coche llega a meta, la apunta en la tabla.',
    'No cambies el bloque de abajo.',
    '',
    '```json',
    JSON.stringify({ map, car, isPerfect, replay, name }),
    '```',
  ].join('\n');
  return { title: `[récord] ${MAPS[map].name}${time ? ` · ${time.toFixed(3)} s` : ''}`, body };
}
