// node --test js/game/rules.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { standings, advance, rollItem, applyHit, racerAhead, isRaceOver, closeRace, makeRacer, rpm, autoGear, shiftGear, gearThrust, draftTarget, updateDraft, hazardAt } from './rules.js';
import { CFG, CARS, RACERS } from './config.js';
import { MAPS, MAP_IDS } from './tracks.js';

const L = 1000;
const r = (id, lap, z, extra = {}) => ({ ...makeRacer({ id, name: id }, 0, CFG), lap, z, ...extra });

test('orden: llegados por tiempo y luego por distancia', () => {
  const a = r('a', 2, 100), b = r('b', 1, 900), c = r('c', 0, 0, { finished: true, finishTime: 70 });
  const d = r('d', 0, 0, { finished: true, finishTime: 65 });
  assert.deepEqual(standings([a, b, c, d], L).map(x => x.id), ['d', 'c', 'a', 'b']);
});

test('advance cuenta vueltas y marca la llegada', () => {
  const k = r('k', 0, 900);
  advance(k, 200, L, 3, 10);
  assert.equal(k.lap, 1); assert.equal(k.z, 100); assert.equal(k.finished, false);
  advance(k, 1000, L, 3, 20);
  advance(k, 950, L, 3, 30);
  assert.equal(k.finished, true); assert.equal(k.finishTime, 30);
  advance(k, 500, L, 3, 40); // ya llegado: no cambia
  assert.equal(k.finishTime, 30);
});

test('objetos: el líder suele recibir bug y el último cohete', () => {
  assert.equal(rollItem(0, 6, () => 0.3), 'bug');      // pRocket 0.25
  assert.equal(rollItem(5, 6, () => 0.7), 'rocket');   // pRocket 0.75
  assert.equal(rollItem(0, 6, () => 0.1), 'rocket');
});

test('golpe: trompo una vez y no se acumula', () => {
  const k = r('k', 0, 0, { speed: 1000 });
  assert.equal(applyHit(k, 5, CFG), true);
  assert.equal(k.speed, 1000 * CFG.hitSpeedFactor);
  assert.equal(applyHit(k, 5.1, CFG), false);
  assert.equal(applyHit(k, 5 + CFG.spinSeconds + 0.01, CFG), true);
});

test('cohete apunta al de delante; el primero no tiene objetivo', () => {
  const a = r('a', 1, 0), b = r('b', 0, 500);
  assert.equal(racerAhead([a, b], b, L), a);
  assert.equal(racerAhead([a, b], a, L), null);
});

test('fin: por llegada o por tiempo; estimación de tiempos', () => {
  const p = r('p', 0, 0);
  assert.equal(isRaceOver(p, 10, CFG), false);
  assert.equal(isRaceOver(p, CFG.timeLimit, CFG), true);
  p.finished = true; p.finishTime = 60;
  assert.equal(isRaceOver(p, 60, CFG), true);
  const slow = r('s', 2, 500); // 2500 de 3000 en 60 s
  const order = closeRace([p, slow], 60, L, 3, CFG);
  assert.equal(order[0], p);
  assert.ok(slow.estimated && slow.finishTime > 60);
  const t = r('t', 1, 0);
  closeRace([t], CFG.timeLimit, L, 3, CFG);
  assert.equal(t.finishTime, null);
});

test('marchas: el automático sube en el corte y baja al frenar', () => {
  assert.equal(autoGear(1, 0.05, CFG), 1);
  assert.equal(autoGear(1, CFG.gearTop[0] * 0.96, CFG), 2);
  assert.equal(autoGear(5, 1, CFG), 5);                         // no hay sexta
  assert.equal(autoGear(3, 0.1, CFG), 2);                       // frena fuerte: reduce
  let g = 1; for (let v = 0; v <= 1; v += 0.01) g = autoGear(g, v, CFG);
  assert.equal(g, 5);                                           // acelerando de 0 a tope llega a 5.ª
  assert.equal(shiftGear(5, 1, CFG), 5); assert.equal(shiftGear(1, -1, CFG), 1); assert.equal(shiftGear(2, 1, CFG), 3);
});

test('marchas: limitador en manual y menos empuje con marcha larga', () => {
  assert.equal(gearThrust(1, CFG.gearTop[0], CFG), 0);          // en el corte no empuja
  assert.ok(gearThrust(1, 0.1, CFG) > gearThrust(3, 0.5, CFG)); // la corta empuja más
  assert.ok(gearThrust(5, 0.05, CFG) < CFG.gearAccel[4]);       // 5.ª parado: se ahoga
  assert.ok(gearThrust(5, 0.9, CFG) > 0);                       // la última sí llega al tope
  assert.ok(rpm(2, 0.3, CFG) > rpm(3, 0.3, CFG));
});

test('rebufo: solo detrás, dentro del cono y rápido; al llenarse empuja', () => {
  const L2 = 100000;
  const me = r('me', 0, 1000, { speed: CFG.maxSpeed * 0.8, x: 0 });
  const ahead = r('a', 0, 2000, { x: 0.1 });
  const side = r('s', 0, 1500, { x: 0.9 });
  const behind = r('b', 0, 500, { x: 0 });
  assert.equal(draftTarget(me, [me, ahead, side, behind], L2, CFG.maxSpeed, CFG), ahead);
  assert.equal(draftTarget({ ...me, speed: 100 }, [me, ahead], L2, CFG.maxSpeed, CFG), null);
  const wrap = r('w', 0, 500, { x: 0 }); const meEnd = r('m', 0, L2 - 300, { speed: CFG.maxSpeed, x: 0 });
  assert.equal(draftTarget(meEnd, [meEnd, wrap], L2, CFG.maxSpeed, CFG), wrap); // cruza la meta
  me.draft = 0; let fired = false;
  for (let t = 0; t < CFG.draftCharge + 0.1; t += 0.05) fired = updateDraft(me, true, 0.05, t, CFG) || fired;
  assert.ok(fired && me.boostUntil > 0 && me.draft < 1);
  me.draft = 0.5; updateDraft(me, false, 1, 0, CFG); assert.equal(me.draft, 0);
});

test('mapas: tres, distintos, con peligro propio y datos válidos', () => {
  assert.equal(MAP_IDS.length, 3);
  const hz = new Set(MAP_IDS.map(id => MAPS[id].hazard));
  assert.equal(hz.size, 3);
  for (const id of MAP_IDS) {
    const m = MAPS[id];
    assert.ok(CFG.hazards[m.hazard], id);
    assert.ok(m.layout.length > 8 && m.boxes.length >= 3 && m.hazards.length >= 3, id);
    const segs = m.layout.reduce((n, [a, b, c]) => n + a + b + c, 0);
    assert.ok(segs > 800 && segs < 1300, `${id}: ${segs} segmentos`);
  }
  const seg = { hazard: { x: 0.3, w: 0.25, kind: 'ice' } };
  assert.equal(hazardAt(seg, 0.4, CFG), CFG.hazards.ice);
  assert.equal(hazardAt(seg, -0.4, CFG), null);
  assert.equal(hazardAt({}, 0, CFG), null);
});

test('coches: todos los de la IA existen y las estadísticas son razonables', () => {
  const ids = new Set(CARS.map(c => c.id));
  for (const d of RACERS) assert.ok(ids.has(d.car), d.id);
  for (const c of CARS) for (const k of ['speed', 'accel', 'steer', 'grip']) assert.ok(c[k] >= 0.8 && c[k] <= 1.25, c.id + k);
});
