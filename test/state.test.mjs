import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { normalize, createState } from '../bridge/state.mjs';

const snapshot = JSON.parse(fs.readFileSync(new URL('./fixtures/snapshot.json', import.meta.url)));

test('normalize ordena por workspace, pestana y panel, y cuenta estados', () => {
  const v = normalize(snapshot);
  assert.deepEqual(v.agents.map((a) => a.id), ['w1:p1', 'w1:p2', 'w2:p3']);
  assert.deepEqual(v.counts, { working: 1, blocked: 1, done: 0, idle: 1, unknown: 0 });
  assert.deepEqual(v.workspaces.map((w) => [w.id, w.agent_count]), [['w1', 2], ['w2', 1]]);
  const blocked = v.agents.find((a) => a.id === 'w2:p3');
  assert.equal(blocked.seq, 7);
  assert.equal(blocked.title, 'Guia de instalacion');
  assert.equal(blocked.tab_label, 'docs');
  assert.equal(blocked.session, 'sess-3');
});

test('un estado desconocido se normaliza a unknown', () => {
  const v = normalize({ agents: [{ pane_id: 'x:p1', agent_status: 'raro', workspace_id: 'x', tab_id: 'x:t1' }] });
  assert.equal(v.agents[0].status, 'unknown');
  assert.equal(v.counts.unknown, 1);
});

test('anonymize quita titulos, rutas, etiquetas y sesiones', () => {
  const v = normalize(snapshot, { anonymize: true });
  assert.deepEqual(v.workspaces.map((w) => w.label), ['room 1', 'room 2']);
  for (const a of v.agents) {
    assert.equal(a.title, null);
    assert.equal(a.cwd, null);
    assert.equal(a.tab_label, null);
    assert.equal(a.session, null);
  }
  const text = JSON.stringify(v);
  for (const secreto of ['api-gateway', 'docs-site', '/home/dev', 'Refactor', 'sess-1']) {
    assert.equal(text.includes(secreto), false, `se filtro: ${secreto}`);
  }
});

test('applySnapshot solo emite change cuando algo cambia', () => {
  const state = createState();
  let cambios = 0;
  state.on('change', () => { cambios += 1; });
  assert.equal(state.applySnapshot(snapshot), true);
  assert.equal(state.applySnapshot(structuredClone(snapshot)), false);
  const otro = structuredClone(snapshot);
  otro.agents[1].agent_status = 'done';
  assert.equal(state.applySnapshot(otro), true);
  assert.equal(cambios, 2);
  assert.equal(state.view().counts.done, 1);
});

test('un snapshot vacio no rompe nada', () => {
  const v = normalize({});
  assert.deepEqual(v.agents, []);
  assert.deepEqual(v.workspaces, []);
});
