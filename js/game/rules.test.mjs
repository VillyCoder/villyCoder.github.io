// node --test js/game/rules.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import * as rules from './rules.js';
import { CFG, CARS, RACERS } from './config.js';
import { MAPS, MAP_IDS } from './tracks.js';
import { buildTrack } from './track.js';
import { createSim } from './sim.js';
import { makeDriver, speedProfile } from './ai.js';
import { decodeReplay, makeRecorder, quantizeSteer, verifyRecord } from './replay.js';
import { submitUrl } from './records.js';
import { seededRandom } from './util.js';
import * as dmath from './dmath.js';
import { judge } from '../../herramientas/apuntar-record.mjs';
import mailbox from '../../herramientas/buzon/buzon.mjs';

const GAS = { steer: 0, gas: true, brake: false, handbrake: false, nitro: false };
const TRACKS = Object.fromEntries(MAP_IDS.map(id => [id, buildTrack(MAPS[id])]));
// Pista de pruebas llana, con una recta de kilómetro y medio: las cifras no dependen de ningún circuito.
const STRAIGHT = buildTrack({
  id: 'recta', halfWidth: 7, zones: [[0, 'street']],
  path: [[0, 0, 0, 0], [1500, 0, 0, 100], [1500, 300, 0, 100], [-200, 300, 0, 100], [-200, 0, 0, 100]],
});
const near = (actual, expected, margin, label) => assert.ok(Math.abs(actual - expected) <= margin, `${label ?? ''} ${actual} ≠ ${expected} ± ${margin}`);

/** Coche solo en la recta, ya pasada la meta. `extra` cambia su estado inicial. */
function onStraight({ car = 'kitsune', ...extra } = {}) {
  const sim = createSim(STRAIGHT, { playerDef: { car }, solo: true });
  Object.assign(sim.player, { z: 20, lap: 0, nitro: 0 }, extra);
  return sim;
}
/** Avanza `seconds` acelerando, con los mandos que se digan, y devuelve los sucesos. */
function hold(sim, seconds, input = {}) {
  for (let i = 0; i < Math.round(seconds / CFG.step); i++) sim.step({ ...GAS, ...input });
  return sim.events.splice(0);
}
/** Contrarreloj completa con piloto automático y pulso tembloroso, grabada como lo hace el juego. */
function recordRun(map, { car = 'kitsune', isPerfect = false, seed = 1 } = {}) {
  const track = TRACKS[map];
  const sim = createSim(track, { playerDef: { car }, solo: true });
  if (isPerfect) sim.perfectStart(sim.player);
  const drive = makeDriver(sim, speedProfile(track), () => 0.5);
  const rng = seededRandom(seed);
  const recorder = makeRecorder();
  while (!rules.isRaceOver(sim.player, sim.time, CFG)) {
    const wanted = drive(sim.player);
    const input = { ...wanted, steer: quantizeSteer(wanted.steer + (rng() < 0.05 ? rng() - 0.5 : 0)) };
    recorder.add(input);
    sim.step(input);
    sim.events.length = 0;
  }
  assert.ok(sim.player.finished, `${map}: el piloto automático no llega a meta`);
  return { map, car, isPerfect, time: Number(sim.player.finishTime.toFixed(3)), replay: recorder.encode() };
}
const RUNS = Object.fromEntries(MAP_IDS.map(id => [id, recordRun(id)]));

/* ---------- Velocidad y marchas ---------- */

test('cada coche alcanza su velocidad punta en 7 a 14 s y no la pasa', () => {
  for (const { id, speed } of CARS) {
    const sim = onStraight({ car: id });
    const top = CFG.maxSpeed * speed;
    while (sim.player.speed < top * 0.99 && sim.time < 20) hold(sim, CFG.step);
    assert.ok(sim.time > 7 && sim.time < 14, `${id}: ${sim.time.toFixed(1)} s`);
    hold(sim, 3);
    near(sim.player.speed, top, 0.1, id);
  }
});

test('la caja sube hasta la última marcha y reduce al frenar', () => {
  const sim = onStraight();
  hold(sim, 15);
  assert.equal(sim.player.gear, CFG.gearTop.length);
  hold(sim, 3, { brake: true });
  assert.equal(sim.player.speed, 0);
  assert.equal(sim.player.gear, 1);
});

test('sin acelerador el coche se frena solo, y frenando gira menos', () => {
  const [coasting, braking] = [onStraight({ speed: 40, gear: 5 }), onStraight({ speed: 40, gear: 5 })];
  hold(coasting, 1, { gas: false });
  hold(braking, 1, { gas: false, brake: true });
  assert.ok(coasting.player.speed < 36 && coasting.player.speed > 28, `${coasting.player.speed}`);
  assert.ok(braking.player.speed < 10);
  const turned = input => {
    const sim = onStraight({ speed: 40, gear: 5 });
    hold(sim, 0.35, { steer: 1, ...input });
    return sim.player.yaw;
  };
  assert.ok(turned({ brake: true }) < turned({}) && turned({}) < turned({ gas: false }));
});

test('marchas: la corta empuja más, la larga se ahoga', () => {
  const last = CFG.gearTop.length;
  assert.ok(rules.gearThrust(1, 0.1, CFG) > rules.gearThrust(3, 0.5, CFG));
  assert.ok(rules.gearThrust(last, 0.05, CFG) < CFG.gearAccel[last - 1]);
  assert.ok(rules.gearThrust(last, 1, CFG) > 0);
});

/* ---------- Nitro, rebufo y derrape ---------- */

test('nitro: supera la punta, se agota y no vuelve hasta soltar el botón y ganar carga', () => {
  const sim = onStraight({ speed: CFG.maxSpeed, gear: CFG.gearTop.length, nitro: 1 });
  const events = hold(sim, 2, { nitro: true });
  assert.equal(events.filter(e => e.type === 'nitro').length, 1);
  near(sim.player.speed, CFG.maxSpeed * CFG.nitroFactor, 0.1);
  near(sim.player.nitro, 1 - 2 / CFG.nitroSeconds, 0.01);
  hold(sim, 1, { nitro: true });
  near(sim.player.nitro, 0, 0.01);
  hold(sim, 4, { nitro: true });
  near(sim.player.speed, CFG.maxSpeed, 0.1);
  near(sim.player.nitro, 4 * CFG.nitroPerSecond, 0.01); // se rellena solo, pero despacio
  sim.player.nitro = 1;
  hold(sim, 0.1, { nitro: true });
  assert.equal(sim.player.isBurning, false); // sin soltar el botón no prende
  sim.player.nitro = CFG.nitroMinimum - 0.05;
  hold(sim, 0.1);
  hold(sim, 0.1, { nitro: true });
  assert.equal(sim.player.isBurning, false); // con poca carga tampoco
  sim.player.nitro = 0.5;
  hold(sim, 0.1);
  hold(sim, 0.1, { nitro: true });
  assert.equal(sim.player.isBurning, true);
});

test('salida perfecta: más nitro y un segundo de empuje', () => {
  const [plain, perfect] = [onStraight(), onStraight()];
  perfect.perfectStart(perfect.player);
  near(perfect.player.nitro, CFG.startNitro, 1e-9);
  hold(plain, 1);
  hold(perfect, 1);
  assert.ok(perfect.player.speed > plain.player.speed);
});

test('rebufo: solo detrás, cerca, alineado y rápido; también a través de la meta', () => {
  const L = 1000;
  const racer = (z, extra) => ({ ...rules.makeRacer({}, 0), z, ...extra });
  const target = (me, ...others) => rules.draftTarget(me, [me, ...others], L, CFG.maxSpeed, CFG);
  const me = racer(500, { speed: CFG.maxSpeed });
  const close = racer(500 + CFG.draftMin + 2);
  assert.equal(target(me, racer(500 + CFG.draftMax - 1), close), close);
  assert.equal(target(me, racer(500 + CFG.draftMax + 1)), null);
  assert.equal(target(me, racer(490)), null);
  assert.equal(target(me, racer(510, { x: CFG.draftWidth + 0.1 })), null);
  assert.equal(target({ ...me, speed: CFG.maxSpeed * CFG.draftMinSpeed - 1 }, close), null);
  const across = racer(5);
  assert.equal(target(racer(L - 5, { speed: CFG.maxSpeed }), across), across);
});

test('rebufo: la barra se carga, da el empujón y se vacía al salir', () => {
  const r = rules.makeRacer({}, 0);
  let fired = 0;
  for (let t = 0; t < CFG.draftCharge * 1.1; t += CFG.step) if (rules.updateDraft(r, true, CFG.step, t, CFG)) fired++;
  assert.equal(fired, 1);
  assert.ok(r.boostUntil > CFG.draftBoost && r.draft < 0.2);
  rules.updateDraft(r, false, CFG.draftDecay, 0, CFG);
  assert.equal(r.draft, 0);
});

test('derrape: entra con freno de mano y volante, cruza el coche, carga nitro y sale al enderezar', () => {
  for (const side of [-1, 1]) {
    const sim = onStraight({ speed: 45, gear: 5 });
    const started = hold(sim, 0.4, { steer: side, handbrake: true });
    assert.ok(started.some(e => e.type === 'driftStart'));
    assert.equal(Math.sign(sim.player.slip), side);
    assert.ok(Math.abs(sim.player.slip) > 0.3);
    assert.ok(sim.player.nitro > 0);
    hold(sim, 2.5);
    assert.equal(sim.player.drifting, false);
  }
  const slow = onStraight({ speed: CFG.driftMinSpeed - 3 });
  assert.ok(!hold(slow, 0.2, { steer: 1, handbrake: true }).some(e => e.type === 'driftStart'));
});

/* ---------- Choques, vueltas y meta ---------- */

test('muro: no se atraviesa, frena según el golpe y avisa', () => {
  const crash = yaw => {
    const sim = onStraight({ speed: 50, gear: 5, x: 4, yaw });
    const events = hold(sim, 0.5);
    assert.ok(sim.player.x <= STRAIGHT.wallX - CFG.carWidth / 2);
    return { speed: sim.player.speed, hit: events.find(e => e.type === 'wall') };
  };
  const [soft, hard] = [crash(0.25), crash(0.9)];
  assert.equal(hard.hit.side, 1);
  assert.ok(hard.hit.force > soft.hit.force);
  assert.ok(hard.speed < soft.speed && soft.speed < 50);
});

test('cambio: antes de subir aguanta contra el corte sin perder velocidad, y al soltar gas no se queda ahí', () => {
  const sim = onStraight({ speed: 1, gear: 1 });
  let startedAt = null;
  let speed = 0;
  for (let i = 0; i < 600 && sim.player.gear === 1; i++) {
    speed = sim.player.speed;
    sim.step(GAS);
    const isLimiting = sim.events.splice(0).some(e => e.type === 'limiter');
    if (isLimiting) startedAt = sim.time;
    if (startedAt) assert.ok(sim.player.speed >= speed);
  }
  near(sim.time - startedAt, CFG.limiterSeconds, 0.03);
  assert.equal(sim.player.limiterAt, null);
  const lifted = onStraight({ speed: CFG.maxSpeed * CFG.gearTop[1] * 1.01, gear: 2 });
  hold(lifted, 0.1);
  assert.notEqual(lifted.player.limiterAt, null);
  hold(lifted, 0.1, { gas: false });
  assert.equal(lifted.player.limiterAt, null);
});

test('muro: ir pegado con acelerador y nitro frena a un tercio, corta el nitro y deja último', () => {
  const sim = onStraight({ speed: CFG.maxSpeed, gear: CFG.gearTop.length, nitro: 1, x: 7 });
  hold(sim, 3, { steer: 1, nitro: true });
  assert.equal(sim.player.isBurning, false);
  assert.ok(sim.player.speed < CFG.maxSpeed * (CFG.wallSpeed + 0.03), `${sim.player.speed}`);
  for (const id of MAP_IDS) {
    const race = createSim(TRACKS[id], { level: 'facil', seed: 3, hasTraffic: true });
    while (!rules.isRaceOver(race.player, race.time, CFG)) {
      race.step({ ...GAS, nitro: true });
      race.events.length = 0;
    }
    assert.equal(race.standings().at(-1), race.player, id);
  }
});

test('muro: cuanto más fuerte el golpe, más velocidad se pierde; un roce apenas se nota', () => {
  const lost = yaw => {
    const sim = onStraight({ speed: 50, gear: 6, x: 5.6 });
    sim.player.yaw = yaw;
    for (let i = 0; i < 60; i++) {
      const before = sim.player.speed;
      sim.step(GAS);
      if (sim.events.splice(0).some(e => e.type === 'wall')) return 1 - sim.player.speed / before;
    }
    return 0;
  };
  const [soft, medium, hard] = [0.12, 0.35, 0.9].map(lost);
  assert.ok(soft < 0.05 && medium > soft && hard > medium * 2 && hard < 0.65, `${soft} ${medium} ${hard}`);
});

test('tráfico: circula, no se para en seco y frena a quien le da por detrás', () => {
  const sim = createSim(TRACKS[MAP_IDS[0]], { seed: 2, hasTraffic: true });
  assert.ok(sim.traffic.length > 8);
  assert.equal(createSim(TRACKS[MAP_IDS[0]], { hasTraffic: true, solo: true }).traffic.length, 0);
  const [v] = sim.traffic;
  Object.assign(sim.player, { lap: 0, z: v.z - 12, x: v.x, speed: 50, gear: 6 });
  const events = [];
  for (let i = 0; i < 60; i++) {
    sim.step(GAS);
    events.push(...sim.events.splice(0));
  }
  assert.ok(events.some(e => e.type === 'bump' && e.racer === sim.player && e.other === v));
  assert.ok(sim.player.speed < 40 && v.speed > v.cruise);
});

test('dificultad: a un piloto torpe no le ganan en fácil y casi siempre en insano, y los rivales usan el nitro', () => {
  const wins = { facil: 0, normal: 0, insano: 0 }; // carreras que gana un rival
  for (const level of Object.keys(wins)) {
    for (const id of MAP_IDS) {
      const sim = createSim(TRACKS[id], { level, seed: 11, hasTraffic: true });
      sim.player.auto = true;
      sim.player.precision = 0.3;
      const burned = new Set();
      while (!rules.isRaceOver(sim.player, sim.time, CFG)) {
        sim.step();
        for (const e of sim.events.splice(0)) if (e.type === 'nitro') burned.add(e.racer.id);
      }
      assert.equal(burned.size, RACERS.length, `${id} ${level}`);
      if (sim.standings()[0] !== sim.player) wins[level]++;
    }
  }
  assert.equal(wins.facil, 0);
  assert.ok(wins.normal < wins.insano && wins.insano >= 4, JSON.stringify(wins));
});

test('vueltas: cuenta cada paso por meta y se queda con el tiempo de la última', () => {
  const r = { ...rules.makeRacer({}, 0), lap: -1, z: 990 };
  const go = (distance, time) => rules.advance(r, distance, 1000, 2, time);
  go(20, 1);
  assert.deepEqual([r.lap, r.z, r.finished], [0, 10, false]);
  go(1000, 2);
  assert.deepEqual([r.lap, r.finished], [1, false]);
  go(1000, 3);
  go(500, 4); // ya ha llegado: no cambia
  assert.deepEqual([r.finished, r.finishTime], [true, 3]);
});

test('clasificación: primero los que llegan, por tiempo, y luego por distancia', () => {
  const racer = (id, extra) => ({ ...rules.makeRacer({ id }, 0), ...extra });
  const order = rules.standings([
    racer('a', { lap: 1, z: 100 }), racer('b', { z: 900 }),
    racer('c', { finished: true, finishTime: 70 }), racer('d', { finished: true, finishTime: 65 }),
  ], 1000);
  assert.deepEqual(order.map(r => r.id), ['d', 'c', 'a', 'b']);
});

test('fin: al llegar el jugador se estima al resto; por tiempo límite, nadie tiene tiempo', () => {
  const player = { ...rules.makeRacer({}, 0), finished: true, finishTime: 60 };
  const slow = { ...rules.makeRacer({}, 1), lap: 1, z: 500 };
  assert.equal(rules.isRaceOver(slow, 60, CFG), false);
  assert.equal(rules.isRaceOver(slow, CFG.timeLimit, CFG), true);
  assert.equal(rules.isRaceOver(player, 60, CFG), true);
  assert.equal(rules.closeRace([slow, player], 60, 1000, 2, CFG)[0], player);
  near(slow.finishTime, 80, 1e-9); // 1500 m en 60 s: faltan 500 m, 20 s
  const late = rules.makeRacer({}, 2);
  rules.closeRace([late], CFG.timeLimit, 1000, 2, CFG);
  assert.equal(late.finishTime, null);
});

test('los rivales acaban la carrera en todos los circuitos y dificultades', () => {
  for (const id of MAP_IDS) {
    for (const level of Object.keys(CFG.levels)) {
      const sim = createSim(TRACKS[id], { level, seed: 5, hasTraffic: true });
      const rivals = sim.racers.filter(r => !r.player);
      sim.player.auto = true;
      while (sim.time < CFG.timeLimit && !rivals.every(r => r.finished)) {
        sim.step();
        sim.events.length = 0;
      }
      assert.equal(rivals.length, RACERS.length - 1);
      for (const r of rivals) assert.ok(r.finished, `${id} ${level}: ${r.id} no llega`);
    }
  }
});

/* ---------- Determinismo y repeticiones ---------- */

test('la trigonometría propia coincide con la de Math', () => {
  for (let a = -20; a <= 20; a += 0.01) {
    near(dmath.sin(a), Math.sin(a), 1e-7);
    near(dmath.cos(a), Math.cos(a), 1e-7);
    near(dmath.atan(a), Math.atan(a), 1e-7);
  }
});

test('misma semilla, misma carrera; otra semilla, otra carrera', () => {
  const race = seed => {
    const sim = createSim(TRACKS[MAP_IDS[0]], { seed, hasTraffic: true });
    sim.player.auto = true;
    for (let i = 0; i < 1500; i++) sim.step();
    return JSON.stringify(sim.racers.map(r => [r.lap, r.z, r.x, r.yaw, r.speed, r.nitro]));
  };
  assert.equal(race(3), race(3));
  assert.notEqual(race(3), race(4));
});

test('repetición: mismo tiempo exacto en cada circuito y coche', () => {
  let seed = 10;
  for (const map of MAP_IDS) {
    for (const { id: car } of CARS) {
      const run = recordRun(map, { car, isPerfect: seed % 2 === 0, seed: seed++ });
      assert.equal(verifyRecord(run), run.time, `${map} ${car}`);
      assert.ok(submitUrl(map, run), `${map} ${car}: no cabe en la dirección`);
    }
  }
});

test('repetición: guarda cualquier mando y duración, hasta la carrera más larga y nerviosa', () => {
  const total = Math.round(CFG.timeLimit / CFG.step) + 1;
  const roundTrip = inputs => {
    const recorder = makeRecorder();
    for (const input of inputs) recorder.add(input);
    assert.deepEqual(decodeReplay(recorder.encode()), inputs);
  };
  const all = [];
  for (let steer = -1; steer <= 1; steer += 0.25) {
    for (let keys = 0; keys < 16; keys++) all.push({ steer, gas: keys > 7, brake: keys % 8 > 3, handbrake: keys % 4 > 1, nitro: keys % 2 > 0 });
  }
  roundTrip(Array.from({ length: total }, (_, i) => all[i % all.length]));
  // duraciones a ambos lados de cada salto del formato
  for (const count of [1, 23, 24, 25, 48, 49, 15359, 15360, 15361, 15384, 15385, total]) {
    roundTrip(Array.from({ length: count }, () => all[7]));
  }
  // al reloj no le da tiempo a pasar del límite antes que a la grabadora
  let time = 0;
  let frames = 0;
  for (; time < CFG.timeLimit; frames++) time += CFG.step;
  assert.ok(frames <= total);
});

test('repetición: rechaza basura y datos trucados sin lanzar errores', () => {
  const good = RUNS[MAP_IDS[0]];
  const bad = extra => assert.equal(verifyRecord({ ...good, ...extra }), null, JSON.stringify(extra)?.slice(0, 80));
  for (const map of ['nada', '__proto__', 'constructor', [good.map], null, 3]) bad({ map });
  for (const car of ['nada', [good.car], null]) bad({ car });
  for (const replay of ['', 'A', 'AAA', '__AA', 'A A ', 'AA\n', 'ññ', 'A'.repeat(1e6), '_'.repeat(1000), {}, [good.replay], null, 7]) bad({ replay });
  bad({ replay: `AA${'__'.repeat(10)}` }); // más fotogramas que el tiempo límite
  bad({ replay: good.replay.slice(0, good.replay.length >> 1) }); // sin llegar a meta
});

test('repetición: tocar los mandos cambia el tiempo que sale', () => {
  const good = RUNS[MAP_IDS[0]];
  const recorder = makeRecorder();
  decodeReplay(good.replay).forEach((input, i) => recorder.add(i > 300 && i < 420 ? { ...input, brake: true } : input));
  assert.notEqual(verifyRecord({ ...good, replay: recorder.encode() }), good.time);
});

/* ---------- Tabla de récords ---------- */

const MAP = MAP_IDS[0];
const RUN = RUNS[MAP];
/** Issue tal como llega de GitHub (con saltos \r\n) a partir de la dirección que abre el juego. */
function issueFrom(run, login = 'piloto-1') {
  const { searchParams } = new URL(submitUrl(run.map, run));
  return { number: 1, title: searchParams.get('title'), body: searchParams.get('body').replaceAll('\n', '\r\n'), user: { login }, created_at: '2026-01-02T03:04:05Z' };
}
const entry = (name, time) => ({ name, time, car: 'kitsune', isPerfect: false, replay: name, date: '2026-01-01T00:00:00Z' });

test('récords: apunta la marca con el tiempo de la repetición, no con el declarado', () => {
  const issue = issueFrom({ ...RUN, time: 1 });
  const { map, time, ...rest } = RUN;
  issue.body = issue.body.replace('{"map"', '{"time":1,"name":"otro","map"');
  assert.deepEqual(judge(issue, {}).records, { [map]: [{ name: 'piloto-1', time, ...rest, date: issue.created_at }] });
});

test('récords: el nombre del piloto solo se cree si lo trae el buzón', async () => {
  const { map, time, ...rest } = RUN;
  let sent;
  const github = globalThis.fetch;
  globalThis.fetch = async (url, options) => ((sent = { url, ...JSON.parse(options.body), key: options.headers.authorization }), new Response('{}', { status: 201 }));
  const post = (body, { origin = 'https://villycoder.github.io', method = 'POST', isFree = true } = {}) =>
    mailbox.fetch(new Request('https://buzon.test', { method, headers: { origin }, body: method === 'POST' ? body : undefined }), { GITHUB_TOKEN: 'prueba', LIMIT: { limit: async () => ({ success: isFree }) } });
  try {
    const good = JSON.stringify({ ...RUN, name: 'Lucía 7', extra: 'x' });
    assert.equal((await post(good)).status, 201);
    assert.equal(sent.key, 'Bearer prueba');
    const issue = { title: sent.title, body: sent.body, user: { login: 'VillyCoder' }, created_at: '2026-01-02T03:04:05Z' };
    assert.deepEqual(judge({ ...issue, author_association: 'OWNER' }, {}).records, { [map]: [{ name: 'Lucía 7', time, ...rest, date: issue.created_at }] });
    assert.equal(judge({ ...issue, user: { login: 'otro' }, author_association: 'NONE' }, {}).records[map][0].name, 'otro');

    sent = null;
    assert.equal((await post(good, { origin: 'https://otra.web' })).status, 403);
    assert.equal((await post(good, { method: 'GET' })).status, 405);
    assert.equal((await post(good, { method: 'OPTIONS' })).status, 204);
    assert.equal((await post(good, { isFree: false })).status, 429);
    const names = ['', 'a', ' ana', 'ana ', 'x'.repeat(17), '<b>ana</b>', '@ana', 'a\nb', null, 7, ['ana']];
    for (const bad of [...names.map(name => ({ ...RUN, name })), { ...RUN, name: 'Ana', map: 'constructor' }, { ...RUN, name: 'Ana', replay: '```' }, { ...RUN, name: 'Ana', car: 'a\n' }, null]) {
      assert.equal((await post(JSON.stringify(bad))).status, 400, JSON.stringify(bad)?.slice(0, 60));
    }
    assert.equal((await post('{')).status, 400);
    assert.equal((await post('x'.repeat(50_000))).status, 400);
    assert.equal(sent, null);
  } finally {
    globalThis.fetch = github;
  }
});

test('récords: diez por circuito, ordenados y uno por persona, sin tocar los demás ni la tabla recibida', () => {
  const others = Array.from({ length: 10 }, (_, i) => ({ ...entry(`p${i}`, RUN.time - 5 + i), car: 'otro' })); // un empate con el mismo coche se toma por copia
  const before = { [MAP]: others, otro: [entry('x', 1)] };
  const copy = structuredClone(before);
  const { records, message } = judge(issueFrom(RUN), before);
  assert.deepEqual(before, copy);
  assert.deepEqual(records.otro, before.otro);
  assert.deepEqual(records[MAP].map(r => r.name), ['p0', 'p1', 'p2', 'p3', 'p4', 'p5', 'piloto-1', 'p6', 'p7', 'p8']); // en el empate, antes quien ya estaba
  assert.match(message, /puesto 7/);

  const improved = judge(issueFrom(RUN, 'p9'), before).records[MAP];
  assert.equal(improved.length, 10);
  assert.equal(improved.filter(r => r.name === 'p9').length, 1);
});

test('récords: no guarda una marca que no mejora, no entra o es copiada', () => {
  const rejected = (table, reason) => {
    const { records, message } = judge(issueFrom(RUN), { [MAP]: table });
    assert.equal(records, undefined);
    assert.match(message, reason);
  };
  rejected([entry('piloto-1', RUN.time)], /no mejora/);
  rejected(Array.from({ length: 10 }, (_, i) => entry(`p${i}`, 1)), /no entra/);
  rejected([{ ...entry('dueña', RUN.time), replay: RUN.replay }], /otra persona/);
  rejected([{ ...entry('dueña', RUN.time), car: RUN.car, replay: 'retocada' }], /otra persona/);
});

test('récords: entrada hostil', () => {
  const issue = issueFrom(RUN);
  assert.equal(judge({ ...issue, title: 'Una duda' }, {}), null);
  assert.equal(judge(undefined, {}), null);
  const block = value => `\`\`\`json\n${typeof value === 'string' ? value : JSON.stringify(value)}\n\`\`\``;
  const bodies = [
    null, '', 'hola', '`'.repeat(30000), '```json\n'.repeat(3000), 'x'.repeat(1e6), issue.body + ' '.repeat(40000),
    block('{'), block('null'), block('[]'), block('"a"'), block('{"__proto__":{"map":1}}'),
    block({ ...RUN, map: '__proto__' }), block({ ...RUN, map: '$(id)' }), block({ ...RUN, replay: '`id`' }),
    block({ ...RUN, replay: { length: 2 } }), block({ ...RUN, car: '../x' }),
  ];
  for (const body of bodies) {
    const result = judge({ ...issue, body }, {});
    assert.equal(result.records, undefined);
    assert.match(result.message, /^No se apunta: [^$`]+\.$/); // una frase nuestra, sin eco de lo recibido
  }
  // la misma carrera con relleno detrás de la meta sería una copia disfrazada
  for (const extra of ['AA', 'AAAA', RUN.replay.slice(-2)]) assert.equal(judge(issueFrom({ ...RUN, replay: RUN.replay + extra }), {}).records, undefined);
  for (const login of [undefined, '', 'a b', '$(id)', '-'.repeat(40), 'bot[bot]']) {
    assert.equal(judge({ ...issue, user: { login } }, {}).records, undefined);
  }
});
