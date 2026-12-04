import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createState } from '../bridge/state.mjs';
import { startLive } from '../bridge/live.mjs';
import { startDemo } from '../bridge/demo.mjs';
import { startFakeHerdr, waitFor } from './helpers/fake-herdr.mjs';

const snapshot = JSON.parse(fs.readFileSync(new URL('./fixtures/snapshot.json', import.meta.url)));

test('live carga el snapshot y se suscribe por cada panel con agente', async () => {
  const fake = await startFakeHerdr({ snapshot });
  const state = createState();
  const live = startLive(state, { socket: fake.sock, pollMs: 60000, debounceMs: 10, fallback: async () => { throw new Error('sin cli'); } });
  try {
    await live.ready;
    assert.equal(state.view().agents.length, 3, 'ready se resuelve con el primer snapshot ya cargado');
    await waitFor(() => fake.requests.filter((r) => r.method === 'events.subscribe').length >= 2);
    const porPanel = fake.requests
      .filter((r) => r.method === 'events.subscribe')
      .flatMap((r) => r.params.subscriptions)
      .filter((s) => s.type === 'pane.agent_status_changed');
    assert.deepEqual(porPanel.map((s) => s.pane_id).sort(), ['w1:p1', 'w1:p2', 'w2:p3']);
  } finally { live.stop(); await fake.close(); }
});

test('live refresca el estado cuando llega un evento', async () => {
  const fake = await startFakeHerdr({ snapshot });
  const state = createState();
  const live = startLive(state, { socket: fake.sock, pollMs: 60000, debounceMs: 10, fallback: async () => { throw new Error('sin cli'); } });
  try {
    await waitFor(() => state.view().agents.length === 3);
    await waitFor(() => fake.subscriberCount() >= 2);
    const otro = structuredClone(snapshot);
    otro.agents[2].agent_status = 'done';
    fake.setSnapshot(otro);
    fake.emit('pane_agent_status_changed', { pane_id: 'w1:p2', workspace_id: 'w1', agent_status: 'done' });
    await waitFor(() => state.view().counts.done === 1);
  } finally { live.stop(); await fake.close(); }
});

test('live reporta el error y no rompe si herdr no esta', async () => {
  const state = createState();
  const errores = [];
  const live = startLive(state, {
    socket: '/tmp/no-existe-herdr.sock',
    pollMs: 30,
    debounceMs: 5,
    onError: (e) => errores.push(e.code),
    fallback: async () => { throw new Error('sin cli'); },
  });
  try {
    await waitFor(() => errores.includes('ENOENT'));
    assert.equal(state.view().agents.length, 0);
  } finally { live.stop(); }
});

test('live usa el respaldo de la CLI cuando el socket falla', async () => {
  const state = createState();
  const live = startLive(state, {
    socket: '/tmp/no-existe-herdr.sock', pollMs: 60000, debounceMs: 5, fallback: async () => snapshot,
  });
  try {
    await waitFor(() => state.view().agents.length === 3);
  } finally { live.stop(); }
});

test('demo genera agentes y pasa por varios estados', async () => {
  const state = createState({ source: 'demo' });
  const vistos = new Set();
  state.on('change', (v) => v.agents.forEach((a) => vistos.add(a.status)));
  const demo = startDemo(state, { seed: 7, tickMs: 5, speed: 400 });
  try {
    assert.equal(state.view().agents.length, 8);
    await waitFor(() => ['working', 'blocked', 'done', 'idle'].every((s) => vistos.has(s)), { timeout: 4000 });
  } finally { demo.stop(); }
});

test('demo con la misma semilla arranca igual', () => {
  const a = createState({ source: 'demo' });
  const b = createState({ source: 'demo' });
  const da = startDemo(a, { seed: 3, tickMs: 100000 });
  const db = startDemo(b, { seed: 3, tickMs: 100000 });
  da.stop(); db.stop();
  assert.deepEqual(a.view(), b.view());
});
