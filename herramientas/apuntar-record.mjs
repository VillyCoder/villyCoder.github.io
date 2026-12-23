// Apunta en records.json la marca que llega en una issue «[récord] …». Lo ejecuta .github/workflows/record.yml.
// En local solo dice lo que haría: GITHUB_EVENT_PATH=evento.json node herramientas/apuntar-record.mjs
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { MAPS } from '../js/game/tracks.js';
import { isPilotName } from '../js/game/record-issue.js';
import { MAX_REPLAY_LENGTH, verifyRecord } from '../js/game/replay.js';
import { formatTime } from '../js/game/util.js';

const MAX_BODY = MAX_REPLAY_LENGTH + 2000; // letras: la repetición más larga y el texto que la acompaña
const TOP = 10;
const RECORDS_FILE = new URL('../records.json', import.meta.url);

/** La marca que trae el cuerpo de la issue, o null. Solo se copian los campos conocidos. */
function parseRun(body) {
  if (typeof body !== 'string' || body.length > MAX_BODY) return null;
  const block = body.match(/^```json\r?\n(.+)\r?\n```/m);
  try {
    const { map, car, isPerfect, replay, name } = JSON.parse(block[1]);
    return { map, car, isPerfect: isPerfect === true, replay, name };
  } catch {
    return null;
  }
}

/**
 * Decide qué hacer con una issue, sin tocar nada. Todo lo que trae se trata como hostil: el mensaje nunca
 * repite su texto y el tiempo sale de volver a correr la carrera.
 * Devuelve { message, records, commit }; sin `records` no hay nada que guardar. Null si no es una marca.
 */
export function judge(issue, records) {
  if (!String(issue?.title).startsWith('[récord]')) return null;
  const run = parseRun(issue.body);
  // el buzón escribe con la cuenta del dueño del repositorio y trae el nombre del piloto dentro; a los demás no se les cree
  const isFromMailbox = issue.author_association === 'OWNER' && isPilotName(run?.name);
  const name = isFromMailbox ? run.name : issue.user?.login;
  if (!isFromMailbox && (typeof name !== 'string' || !/^[a-z\d-]{1,39}$/i.test(name))) return { message: 'No se apunta: solo valen marcas de cuentas personales de GitHub.' };
  if (!run) return { message: 'No se apunta: el bloque de datos falta, está cambiado o es demasiado largo.' };
  const time = verifyRecord(run);
  if (time === null) return { message: 'No se apunta: al repetir la carrera con la versión actual del juego, el coche no llega a meta.' };

  const { map, car, isPerfect, replay } = run;
  const track = MAPS[map].name;
  const table = records[map] ?? [];
  // las repeticiones son públicas: retocar un fotograma que no cambia nada da el mismo tiempo exacto con el mismo coche
  if (table.some(r => r.name !== name && (r.replay === replay || (r.time === time && r.car === car)))) return { message: 'No se apunta: esta repetición ya la envió otra persona.' };
  const previous = table.find(r => r.name === name);
  if (previous && previous.time <= time) {
    return { message: `Comprobado: ${formatTime(time)} en ${track}, pero no mejora tu marca de ${formatTime(previous.time)}.` };
  }
  const entry = { name, time, car, isPerfect, replay, date: issue.created_at };
  // la ordenación es estable: a igual tiempo, queda delante quien llegó antes
  const updated = [...table.filter(r => r !== previous), entry].sort((a, b) => a.time - b.time).slice(0, TOP);
  const place = updated.indexOf(entry) + 1;
  if (!place) return { message: `Comprobado: ${formatTime(time)} en ${track}, pero no entra entre los ${TOP} mejores.` };
  return {
    message: `Récord apuntado: ${formatTime(time)} en ${track}, puesto ${place}. Saldrá en el juego en unos minutos.`,
    commit: `Récord de ${name} en ${track}: ${formatTime(time)}`,
    records: { ...records, [map]: updated },
  };
}

function main() {
  const { issue } = JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH, 'utf8'));
  const result = judge(issue, JSON.parse(readFileSync(RECORDS_FILE, 'utf8')));
  if (!result) return;
  console.log(result.message);
  if (!process.env.GITHUB_ACTIONS) return;

  // sin shell de por medio: cada argumento llega tal cual al programa
  const run = (program, ...args) => execFileSync(program, args, { stdio: 'inherit' });
  if (result.records) {
    writeFileSync(RECORDS_FILE, JSON.stringify(result.records, null, 1) + '\n');
    run('git', 'config', 'user.name', 'github-actions[bot]');
    run('git', 'config', 'user.email', '41898282+github-actions[bot]@users.noreply.github.com');
    run('git', 'commit', '-m', result.commit, '--', 'records.json');
    run('git', 'pull', '--rebase'); // por si alguien ha subido otra cosa mientras tanto
    run('git', 'push');
  }
  run('gh', 'issue', 'close', String(Number(issue.number)), '--comment', result.message);
}
if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) main();
