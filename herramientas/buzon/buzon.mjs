// Buzón de récords: un Worker de Cloudflare que recibe la marca con el nombre del piloto y la deja como issue en
// GitHub, para que publicar no exija tener cuenta. No comprueba el tiempo: eso lo hace la acción al leer la issue.
// Cómo se pone en marcha: README.md, apartado «Récords».
import { isPilotName, recordIssue } from '../../js/game/record-issue.js';
import { MAPS } from '../../js/game/tracks.js';

const SITE = 'https://villycoder.github.io';
const ISSUES = 'https://api.github.com/repos/VillyCoder/villyCoder.github.io/issues';
const MAX_BODY = 40_000; // letras: la repetición más larga y poco más

/** La marca que trae la petición, solo con los campos conocidos, o null. */
function parseRun(text) {
  if (text.length > MAX_BODY) return null;
  try {
    const { map, car, isPerfect, replay, name } = JSON.parse(text);
    const isValid = Object.hasOwn(MAPS, map) && isPilotName(name) && /^[a-z]{1,20}$/.test(car) && /^[\w-]+$/.test(replay);
    return isValid ? { map, car, isPerfect: isPerfect === true, replay, name } : null;
  } catch {
    return null;
  }
}

export default {
  async fetch(request, env) {
    const answer = status => new Response(null, { status, headers: { 'access-control-allow-origin': SITE, 'access-control-allow-headers': 'content-type' } });
    if (request.headers.get('origin') !== SITE) return answer(403);
    if (request.method === 'OPTIONS') return answer(204);
    if (request.method !== 'POST') return answer(405);
    const { success } = await env.LIMIT.limit({ key: request.headers.get('cf-connecting-ip') ?? '' });
    if (!success) return answer(429);
    const run = parseRun(await request.text());
    if (!run) return answer(400);
    const response = await fetch(ISSUES, {
      method: 'POST',
      headers: { authorization: `Bearer ${env.GITHUB_TOKEN}`, accept: 'application/vnd.github+json', 'user-agent': 'dev-circuit' },
      body: JSON.stringify(recordIssue(run)),
    });
    return answer(response.ok ? 201 : 502);
  },
};
