import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { normalize } from '../bridge/state.mjs';
import { Crowd } from '../web/crowd.js';
import { createRng } from '../web/model.js';
import { binSpot, deskFeet, doorPosition, poiSpots, rugBounds, LOUNGE_TOP } from '../web/layout.js';

const base = JSON.parse(fs.readFileSync(new URL('./fixtures/snapshot.json', import.meta.url)));

function view(mutate = (s) => s) { return normalize(mutate(structuredClone(base))); }
function run(crowd, seconds, dt = 0.05) { for (let t = 0; t < seconds; t += dt) crowd.update(dt); }
const near = (a, b, eps = 2.5) => Math.hypot(a.x - b.x, a.y - b.y) <= eps;

function agentSnap(id, ws, status, extra = {}) {
  return {
    agent: 'claude', agent_status: status, pane_id: id, tab_id: `${ws}:t1`, workspace_id: ws,
    terminal_title_stripped: `tarea ${id}`, state_change_seq: 1, ...extra,
  };
}
function manySnap(list) {
  const wsIds = [...new Set(list.map((a) => a.workspace_id))];
  return {
    workspaces: wsIds.map((id, i) => ({ workspace_id: id, label: id, number: i + 1 })),
    tabs: wsIds.map((id, i) => ({ tab_id: `${id}:t1`, workspace_id: id, label: 't', number: 1 })),
    agents: list,
  };
}

test('los agentes nacen en la puerta de su sala, invisibles, y se hacen visibles', () => {
  const crowd = new Crowd({ rng: createRng(1) });
  crowd.sync(view());
  assert.equal(crowd.entities.size, 3);
  for (const e of crowd.entities.values()) {
    const room = crowd.layout.roomsById.get(e.roomId);
    assert.deepEqual({ x: e.x, y: e.y }, doorPosition(room));
    assert.equal(e.alpha, 0);
  }
  run(crowd, 0.5);
  for (const e of crowd.entities.values()) assert.equal(e.alpha, 1);
});

test('un agente trabajando o bloqueado va a su escritorio y se queda quieto', () => {
  const crowd = new Crowd({ rng: createRng(1) });
  crowd.sync(view());
  run(crowd, 12);
  const working = crowd.entities.get('w1:p1');
  const blocked = crowd.entities.get('w2:p3');
  for (const e of [working, blocked]) {
    const room = crowd.layout.roomsById.get(e.roomId);
    assert.ok(near(e, deskFeet(room, e.slot)), `${e.id} deberia estar en su escritorio`);
    assert.equal(e.moving, false);
  }
  assert.equal(working.status, 'working');
  assert.equal(blocked.status, 'blocked');
});

test('un agente libre pasea por el lounge: nunca sale de su sala ni sube a los escritorios', () => {
  const crowd = new Crowd({ rng: createRng(3) });
  crowd.sync(view());
  for (let t = 0; t < 120; t += 0.05) {
    crowd.update(0.05);
    const e = crowd.entities.get('w1:p2');
    const room = crowd.layout.roomsById.get(e.roomId);
    assert.ok(e.x >= room.x - 1 && e.x <= room.x + room.w + 1);
    if (t > 8) assert.ok(e.y >= LOUNGE_TOP + 30, `y=${e.y} en t=${t}`);
  }
});

test('el agente libre usa los puntos de interes y no comparte uno con otro', () => {
  const snap = manySnap(Array.from({ length: 3 }, (_, i) => agentSnap(`w1:p${i}`, 'w1', 'idle')));
  const crowd = new Crowd({ rng: createRng(5) });
  crowd.sync(normalize(snap));
  const seen = new Set();
  for (let t = 0; t < 200; t += 0.05) {
    crowd.update(0.05);
    const taken = [...crowd.entities.values()].filter((e) => e.poi).map((e) => e.poi.key);
    assert.equal(new Set(taken).size, taken.length, 'dos agentes en el mismo punto');
    taken.forEach((k) => seen.add(k.split(':')[1]));
  }
  assert.ok(seen.size >= 2, `solo uso ${[...seen]}`);
});

test('si un agente deja de estar libre, libera su punto del lounge', () => {
  const crowd = new Crowd({ rng: createRng(5) });
  const idle = () => normalize(manySnap([agentSnap('w1:p0', 'w1', 'idle')]));
  crowd.sync(idle());
  let e;
  for (let t = 0; t < 60 && !(e = [...crowd.entities.values()].find((x) => x.poi)); t += 0.05) crowd.update(0.05);
  assert.ok(e, 'deberia haber elegido un punto');
  assert.equal(crowd.poiOcc.size, 1);
  crowd.sync(normalize(manySnap([agentSnap('w1:p0', 'w1', 'working')])));
  assert.equal(crowd.poiOcc.size, 0);
  assert.equal(e.poi, null);
  assert.equal(e.stateT, 0);
});

test('al pasar a terminado hay confeti una sola vez; otro cambio vuelve a permitirlo', () => {
  const crowd = new Crowd({ rng: createRng(1) });
  const snap = (status) => normalize(manySnap([agentSnap('w1:p0', 'w1', status)]));
  crowd.sync(snap('working'));
  run(crowd, 10);
  const e = crowd.entities.get('w1:p0');
  assert.equal(crowd.particles.length, 0, 'trabajando no hay confeti');

  crowd.sync(snap('done'));
  assert.equal(e.stateT, 0);
  assert.equal(e.confetti, false);
  crowd.update(0.05);
  assert.equal(e.confetti, true, 'ya esta en su mesa: celebra al instante');
  assert.equal(crowd.particles.length, 36);
  run(crowd, 0.5);
  assert.equal(crowd.particles.length > 0 && crowd.particles.length <= 36, true, 'no se repite mientras sigue terminado');

  run(crowd, 6);
  assert.equal(crowd.particles.length, 0, 'el confeti termina desapareciendo');

  crowd.sync(snap('working'));
  crowd.sync(snap('done'));
  crowd.update(0.05);
  assert.equal(crowd.particles.length, 36, 'un nuevo terminado vuelve a celebrar');
});

test('un agente que desaparece sale por la puerta y se elimina', () => {
  const crowd = new Crowd({ rng: createRng(1) });
  crowd.sync(view());
  run(crowd, 12);
  const next = view((s) => { s.agents = s.agents.filter((a) => a.pane_id !== 'w1:p1'); return s; });
  crowd.sync(next);
  const e = crowd.entities.get('w1:p1');
  assert.equal(e.leaving, true);
  run(crowd, 0.1);
  assert.ok(crowd.entities.has('w1:p1'), 'aun esta caminando hacia la puerta');
  run(crowd, 12);
  assert.equal(crowd.entities.has('w1:p1'), false);
  assert.equal(crowd.entities.size, 2);
});

test('si vuelve antes de irse, deja de salir', () => {
  const crowd = new Crowd({ rng: createRng(1) });
  crowd.sync(view());
  run(crowd, 12);
  crowd.sync(view((s) => { s.agents = s.agents.filter((a) => a.pane_id !== 'w1:p1'); return s; }));
  run(crowd, 0.2);
  crowd.sync(view());
  assert.equal(crowd.entities.get('w1:p1').leaving, false);
  run(crowd, 10);
  assert.ok(crowd.entities.has('w1:p1'));
});

test('el puesto de un agente es estable aunque otros entren y salgan', () => {
  const crowd = new Crowd({ rng: createRng(1) });
  crowd.sync(view());
  const slotOf = (id) => crowd.entities.get(id).slot;
  const before = { p1: slotOf('w1:p1'), p2: slotOf('w1:p2') };
  const more = view((s) => { s.agents.push(agentSnap('w1:p9', 'w1', 'working')); return s; });
  crowd.sync(more);
  assert.equal(slotOf('w1:p1'), before.p1);
  assert.equal(slotOf('w1:p2'), before.p2);
  assert.ok(![before.p1, before.p2].includes(slotOf('w1:p9')));
});

test('con mas agentes que escritorios, los sobrantes se quedan de pie en el lounge', () => {
  const list = Array.from({ length: 9 }, (_, i) => agentSnap(`w1:p${i}`, 'w1', 'working'));
  const crowd = new Crowd({ rng: createRng(1) });
  crowd.sync(normalize(manySnap(list)));
  assert.equal(crowd.layout.rows, 2);
  const standing = [...crowd.entities.values()].filter((e) => e.slot == null);
  assert.equal(standing.length, 3);
  assert.deepEqual(standing.map((e) => e.spot).sort(), [0, 1, 2]);
  run(crowd, 15);
  for (const e of standing) assert.ok(e.y >= LOUNGE_TOP, `${e.id} debe estar en el lounge`);
});

test('los workspaces ocultos (mas de 4) no dibujan agentes y se cuentan', () => {
  const list = Array.from({ length: 6 }, (_, i) => agentSnap(`w${i + 1}:p1`, `w${i + 1}`, 'working'));
  const crowd = new Crowd({ rng: createRng(1) });
  crowd.sync(normalize(manySnap(list)));
  assert.equal(crowd.layout.rooms.length, 4);
  assert.equal(crowd.entities.size, 4);
  assert.equal(crowd.hiddenAgents, 2);
});

test('un agente que cambia de workspace pasa a la otra sala', () => {
  const crowd = new Crowd({ rng: createRng(1) });
  crowd.sync(view());
  run(crowd, 12);
  crowd.sync(view((s) => { s.agents.find((a) => a.pane_id === 'w1:p1').workspace_id = 'w2'; return s; }));
  const e = crowd.entities.get('w1:p1');
  assert.equal(e.roomId, 'w2');
  run(crowd, 15);
  assert.ok(near(e, deskFeet(crowd.layout.roomsById.get('w2'), e.slot)));
});

test('un estado desconocido se queda en el escritorio y la ocupacion de escritorios es consultable', () => {
  const crowd = new Crowd({ rng: createRng(1) });
  crowd.sync(normalize(manySnap([agentSnap('w1:p0', 'w1', 'unknown')])));
  run(crowd, 12);
  const e = crowd.entities.get('w1:p0');
  assert.ok(near(e, deskFeet(crowd.layout.roomsById.get('w1'), e.slot)));
  assert.equal(crowd.deskOccupant('w1', e.slot), e);
  assert.equal(crowd.deskOccupant('w1', 5), null);
});

test('entityAt encuentra al agente bajo el cursor', () => {
  const crowd = new Crowd({ rng: createRng(1) });
  crowd.sync(view());
  run(crowd, 12);
  const e = crowd.entities.get('w1:p1');
  assert.equal(crowd.entityAt(e.x, e.y - 20), e);
  assert.equal(crowd.entityAt(5, 5), null);
});

test('sin workspaces no hay entidades ni fallos', () => {
  const crowd = new Crowd({ rng: createRng(1) });
  crowd.sync(normalize({}));
  run(crowd, 1);
  assert.equal(crowd.entities.size, 0);
  assert.equal(crowd.layout.rooms.length, 0);
});

test('los puntos del lounge de poiSpots coinciden con donde se quedan', () => {
  const crowd = new Crowd({ rng: createRng(5) });
  crowd.sync(normalize(manySnap([agentSnap('w1:p0', 'w1', 'idle')])));
  const room = crowd.layout.rooms[0];
  const spots = poiSpots(room);
  const rug = rugBounds(room);
  let ok = false;
  for (let t = 0; t < 60 && !ok; t += 0.05) {
    crowd.update(0.05);
    const e = crowd.entities.get('w1:p0');
    if (e.poi && !e.moving) ok = spots.some((s) => s.id === e.poi.id && near(e, s));
  }
  assert.ok(ok, 'deberia llegar a un punto de interes');
  assert.ok(rug.y0 > LOUNGE_TOP);
});

test('un compact manda al agente a la papelera, tira papeles que caen dentro y vuelve a su puesto', () => {
  const crowd = new Crowd({ rng: createRng(5) });
  const withCompactions = (n) => { const v = view(); v.agents.find((a) => a.id === 'w1:p1').tokens = { context: { used: 1, window: 2, compactions: n } }; return v; };
  crowd.sync(withCompactions(2));
  run(crowd, 12);
  const e = crowd.entities.get('w1:p1');
  const room = crowd.layout.roomsById.get(e.roomId);
  assert.equal(e.compact, null, 'la primera lectura solo fija el punto de partida');
  crowd.sync(withCompactions(2));
  assert.equal(e.compact, null, 'sin cambio en el contador no hay animacion');
  crowd.sync(withCompactions(3));
  assert.ok(e.compact, 'el contador sube: empieza la animacion');
  let papers = 0;
  for (let t = 0; t < 7; t += 0.05) { crowd.update(0.05); papers = Math.max(papers, crowd.particles.filter((p) => p.paper).length); }
  assert.ok(papers >= 1, 'salen papeles');
  assert.ok(crowd.binHit.has(room.id), 'algun papel cayo en la papelera');
  assert.equal(e.compact, null, 'la animacion termina');
  run(crowd, 8);
  assert.ok(near(e, deskFeet(room, e.slot)), 'vuelve a su escritorio');
  const bin = binSpot(room);
  assert.ok(bin.x > room.x && bin.x < room.x + room.w && bin.standX > room.x && bin.y > bin.top, 'la papelera cae dentro de la sala');
});

test('paginar cambia de salas: las criaturas nuevas aparecen sentadas y las de la pagina anterior desaparecen', () => {
  const list = [1, 2, 3, 4, 5, 6].map((n) => agentSnap(`p${n}`, `w${n}`, n === 6 ? 'blocked' : 'idle'));
  const crowd = new Crowd({ rng: createRng(3) });
  crowd.sync(normalize(manySnap(list)));
  assert.equal(crowd.layout.pages, 2);
  assert.equal(crowd.entities.size, 4);
  assert.equal(crowd.hiddenAgents, 2);
  assert.equal(crowd.hiddenBlocked, 1, 'el bloqueado esta en una pagina oculta');
  assert.equal(crowd.turnPage(1), true);
  assert.equal(crowd.layout.page, 1);
  assert.deepEqual([...crowd.entities.keys()].sort(), ['p5', 'p6'].map((id) => crowd.entities.get(id).id).sort());
  for (const e of crowd.entities.values()) {
    assert.equal(e.alpha, 1, 'visibles al momento');
    assert.ok(near(e, deskFeet(crowd.room(e), e.slot)), 'ya en su puesto');
  }
  assert.equal(crowd.hiddenBlocked, 0);
  crowd.turnPage(1);
  assert.equal(crowd.layout.page, 0, 'da la vuelta');
});

test('si desaparecen workspaces y la pagina ya no existe, se vuelve a la ultima', () => {
  const six = [1, 2, 3, 4, 5, 6].map((n) => agentSnap(`p${n}`, `w${n}`, 'idle'));
  const crowd = new Crowd({ rng: createRng(3) });
  crowd.sync(normalize(manySnap(six)));
  crowd.turnPage(1);
  crowd.sync(normalize(manySnap(six.slice(0, 3))));
  assert.equal(crowd.layout.page, 0);
  assert.equal(crowd.entities.size, 3);
  assert.equal(crowd.turnPage(1), false, 'con una sola pagina no hay a donde ir');
});
