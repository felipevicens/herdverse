import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createState } from '../bridge/state.mjs';
import { createBridgeServer } from '../bridge/server.mjs';
import { waitFor } from './helpers/fake-herdr.mjs';

const snapshot = JSON.parse(fs.readFileSync(new URL('./fixtures/snapshot.json', import.meta.url)));
const TOKEN = 'secreto-de-prueba';

async function boot() {
  const state = createState();
  state.applySnapshot(snapshot);
  const bridge = createBridgeServer({ state, token: TOKEN });
  const port = await bridge.listen();
  return { state, bridge, port };
}

function get(port, pathAndQuery, headers = {}) {
  return new Promise((resolve, reject) => {
    const req = http.get({ host: '127.0.0.1', port, path: pathAndQuery, headers }, (res) => {
      let body = '';
      res.on('data', (d) => { body += d; });
      res.on('end', () => resolve({ status: res.statusCode, body, headers: res.headers }));
    });
    req.on('error', reject);
  });
}

test('/state exige token', async () => {
  const { bridge, port } = await boot();
  try {
    assert.equal((await get(port, '/state')).status, 401);
    assert.equal((await get(port, '/state?token=otro')).status, 401);
    const ok = await get(port, `/state?token=${TOKEN}`);
    assert.equal(ok.status, 200);
    assert.equal(JSON.parse(ok.body).agents.length, 3);
    const porCabecera = await get(port, '/state', { 'x-herdverse-token': TOKEN });
    assert.equal(porCabecera.status, 200);
  } finally { await bridge.close(); }
});

test('rechaza un Host que no sea local (DNS rebinding)', async () => {
  const { bridge, port } = await boot();
  try {
    const r = await get(port, `/state?token=${TOKEN}`, { Host: 'evil.example.com' });
    assert.equal(r.status, 403);
  } finally { await bridge.close(); }
});

test('rechaza un Origin ajeno y no envia cabeceras CORS', async () => {
  const { bridge, port } = await boot();
  try {
    const r = await get(port, `/state?token=${TOKEN}`, { Origin: 'https://evil.example.com' });
    assert.equal(r.status, 403);
    const ok = await get(port, `/state?token=${TOKEN}`, { Origin: `http://127.0.0.1:${port}` });
    assert.equal(ok.status, 200);
    assert.equal(ok.headers['access-control-allow-origin'], undefined);
  } finally { await bridge.close(); }
});

test('solo acepta GET', async () => {
  const { bridge, port } = await boot();
  try {
    const status = await new Promise((resolve, reject) => {
      const req = http.request({ host: '127.0.0.1', port, path: `/state?token=${TOKEN}`, method: 'POST' }, (res) => { res.resume(); resolve(res.statusCode); });
      req.on('error', reject);
      req.end();
    });
    assert.equal(status, 405);
  } finally { await bridge.close(); }
});

test('sin webRoot, el resto de rutas dan 404 y no hay lectura de archivos', async () => {
  const { bridge, port } = await boot();
  try {
    assert.equal((await get(port, '/index.html')).status, 404);
    assert.equal((await get(port, '/../../etc/passwd')).status, 404);
  } finally { await bridge.close(); }
});

test('con webRoot sirve los archivos con su tipo, incluida la fuente, y no deja salir de la carpeta', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'herdverse-web-'));
  fs.mkdirSync(path.join(dir, 'fonts'));
  fs.writeFileSync(path.join(dir, 'index.html'), '<h1>hola</h1>');
  fs.writeFileSync(path.join(dir, 'main.js'), 'export {}');
  fs.writeFileSync(path.join(dir, 'fonts', 'a.woff'), 'FAKE');
  fs.writeFileSync(path.join(path.dirname(dir), 'secreto-fuera.txt'), 'no debe salir');
  const state = createState();
  const bridge = createBridgeServer({ state, token: TOKEN, webRoot: dir });
  const port = await bridge.listen();
  try {
    const index = await get(port, '/?token=lo-que-sea');
    assert.equal(index.status, 200);
    assert.match(index.headers['content-type'], /text\/html/);
    assert.equal(index.body, '<h1>hola</h1>');
    assert.match((await get(port, '/main.js')).headers['content-type'], /text\/javascript/);
    const font = await get(port, '/fonts/a.woff');
    assert.equal(font.status, 200);
    assert.equal(font.headers['content-type'], 'font/woff');
    assert.equal((await get(port, '/no-existe.png')).status, 404);
    for (const raro of ['/../secreto-fuera.txt', '/%2e%2e/secreto-fuera.txt', '/fonts/../../secreto-fuera.txt']) {
      const r = await get(port, raro);
      assert.ok([403, 404].includes(r.status), `${raro} -> ${r.status}`);
      assert.equal(r.body.includes('no debe salir'), false);
    }
  } finally {
    await bridge.close();
    fs.rmSync(dir, { recursive: true, force: true });
    fs.rmSync(path.join(path.dirname(dir), 'secreto-fuera.txt'), { force: true });
  }
});

test('/events envia el estado al conectar y cada cambio', async () => {
  const { state, bridge, port } = await boot();
  const mensajes = [];
  const req = http.get({ host: '127.0.0.1', port, path: `/events?token=${TOKEN}` }, (res) => {
    assert.equal(res.headers['content-type'], 'text/event-stream');
    let buf = '';
    res.on('data', (d) => {
      buf += d;
      let i;
      while ((i = buf.indexOf('\n\n')) >= 0) {
        const bloque = buf.slice(0, i);
        buf = buf.slice(i + 2);
        const data = bloque.split('\n').find((l) => l.startsWith('data: '));
        if (data) mensajes.push(JSON.parse(data.slice(6)));
      }
    });
  });
  try {
    await waitFor(() => mensajes.length === 1);
    assert.equal(mensajes[0].counts.working, 1);
    const otro = structuredClone(snapshot);
    otro.agents[1].agent_status = 'done';
    state.applySnapshot(otro);
    await waitFor(() => mensajes.length === 2);
    assert.equal(mensajes[1].counts.done, 1);
  } finally { req.destroy(); await bridge.close(); }
});

// ---- lectura de pantalla y acciones ----
import { createActions } from '../bridge/actions.mjs';

function post(port, pathname, body, headers = {}) {
  return new Promise((resolve, reject) => {
    const data = typeof body === 'string' ? body : JSON.stringify(body);
    const req = http.request({
      host: '127.0.0.1', port, path: pathname, method: 'POST',
      headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(data), ...headers },
    }, (res) => {
      let out = '';
      res.on('data', (d) => { out += d; });
      res.on('end', () => resolve({ status: res.statusCode, body: out }));
    });
    req.on('error', reject);
    req.end(data);
  });
}

const BASH = fs.readFileSync(new URL('./fixtures/bash-permission.txt', import.meta.url), 'utf8');

async function bootActions({ allowRead = true, allowActions = true } = {}) {
  const state = createState();
  state.applySnapshot({ workspaces: [], tabs: [], agents: [{ pane_id: 'w1:p1', agent: 'claude', agent_status: 'blocked', state_change_seq: 3 }] });
  const keys = [];
  const request = async (method, params) => {
    if (method === 'agent.get') return { type: 'agent_info', agent: { agent: 'claude', agent_status: 'blocked', state_change_seq: 3 } };
    if (method === 'agent.read') return { type: 'pane_read', read: { text: BASH } };
    if (method === 'agent.send_keys') keys.push(params.keys);
    return { type: 'ok' };
  };
  const actions = createActions({ request, state, allowRead, allowActions });
  const bridge = createBridgeServer({ state, token: TOKEN, actions });
  const port = await bridge.listen();
  return { bridge, port, keys, origin: (p) => `http://127.0.0.1:${p}` };
}

test('/state anuncia las capacidades y sin acciones no hay rutas de lectura ni de respuesta', async () => {
  const sin = await boot();
  try {
    assert.deepEqual(JSON.parse((await get(sin.port, `/state?token=${TOKEN}`)).body).caps, { read: false, actions: false, input: false, mode: false, launch: false, history: false });
    assert.equal((await get(sin.port, `/screen?pane=w1:p1&token=${TOKEN}`)).status, 404);
    assert.equal((await post(sin.port, '/actions/answer', {}, { origin: `http://127.0.0.1:${sin.port}`, 'x-herdverse-token': TOKEN })).status, 404);
  } finally { await sin.bridge.close(); }
  const con = await bootActions();
  try {
    assert.deepEqual(JSON.parse((await get(con.port, `/state?token=${TOKEN}`)).body).caps, { read: true, actions: true, input: false, mode: false, launch: false, history: false });
  } finally { await con.bridge.close(); }
});

test('/screen y /question exigen token y devuelven el texto y las opciones', async () => {
  const { bridge, port } = await bootActions();
  try {
    assert.equal((await get(port, '/screen?pane=w1:p1')).status, 401);
    const s = await get(port, `/screen?pane=w1:p1&token=${TOKEN}`);
    assert.equal(s.status, 200);
    assert.equal(JSON.parse(s.body).text, BASH);
    const q = JSON.parse((await get(port, `/question?pane=w1:p1&token=${TOKEN}`)).body);
    assert.equal(q.answerable, true);
    assert.equal(q.seq, 3);
    assert.equal((await get(port, `/screen?pane=${encodeURIComponent('../etc')}&token=${TOKEN}`)).status, 400);
    assert.equal((await get(port, `/screen?pane=w9:p9&token=${TOKEN}`)).status, 404);
  } finally { await bridge.close(); }
});

test('POST /actions/answer: protecciones del puente y envio correcto', async () => {
  const { bridge, port, keys, origin } = await bootActions();
  const ok = { origin: origin(port), 'x-herdverse-token': TOKEN };
  const body = { pane_id: 'w1:p1', seq: 3, choice: 'yes' };
  try {
    assert.equal((await post(port, '/actions/answer', body, { 'x-herdverse-token': TOKEN })).status, 403, 'sin Origin');
    assert.equal((await post(port, '/actions/answer', body, { ...ok, origin: 'https://evil.example.com' })).status, 403, 'Origin ajeno');
    assert.equal((await post(port, '/actions/answer', body, { origin: origin(port) })).status, 401, 'sin token');
    assert.equal((await post(port, `/actions/answer?token=${TOKEN}`, body, { origin: origin(port) })).status, 401, 'token por URL no vale en POST');
    assert.equal((await post(port, '/actions/answer', body, { ...ok, 'content-type': 'text/plain' })).status, 415);
    assert.equal((await post(port, '/actions/answer', 'no es json', ok)).status, 400);
    assert.equal((await post(port, '/actions/answer', { ...body, pad: 'x'.repeat(6000) }, ok)).status, 413);
    assert.equal(keys.length, 0, 'nada se envio con peticiones rechazadas');

    const done = await post(port, '/actions/answer', body, ok);
    assert.equal(done.status, 200);
    assert.deepEqual(JSON.parse(done.body), { ok: true, sent: 'Yes' });
    assert.deepEqual(keys, [['1']]);
    const stale = await post(port, '/actions/answer', { ...body, seq: 2 }, ok);
    assert.equal(stale.status, 409);
    assert.equal(keys.length, 1);
  } finally { await bridge.close(); }
});

test('con solo --allow-read se lee pero no se contesta', async () => {
  const { bridge, port, keys, origin } = await bootActions({ allowActions: false });
  try {
    assert.equal((await get(port, `/screen?pane=w1:p1&token=${TOKEN}`)).status, 200);
    const r = await post(port, '/actions/answer', { pane_id: 'w1:p1', seq: 3, choice: 'yes' }, { origin: origin(port), 'x-herdverse-token': TOKEN });
    assert.equal(r.status, 403);
    assert.equal(keys.length, 0);
  } finally { await bridge.close(); }
});

test('/config exige token y entrega solo la parte publica', async () => {
  const state = createState();
  const bridge = createBridgeServer({ state, token: TOKEN, config: { view: { scale: 1.2 }, species: {}, panelLines: 50 } });
  const port = await bridge.listen();
  try {
    assert.equal((await get(port, '/config')).status, 401);
    const ok = JSON.parse((await get(port, '/config', { 'x-herdverse-token': TOKEN })).body);
    assert.deepEqual(ok, { view: { scale: 1.2 }, species: {}, panelLines: 50 });
  } finally { await bridge.close(); }
});

test('/history: 404 si esta apagado; con token devuelve eventos; el id de panel se valida', async () => {
  const state = createState();
  state.applySnapshot({ workspaces: [], tabs: [], agents: [{ pane_id: 'w1:p1', agent: 'claude', agent_status: 'idle', state_change_seq: 1, agent_session: { value: 'x' } }] });
  const apagado = createBridgeServer({ state, token: TOKEN });
  const p0 = await apagado.listen();
  try { assert.equal((await get(p0, `/history?pane=w1:p1&token=${TOKEN}`)).status, 404); } finally { await apagado.close(); }

  const { createHistory } = await import('../bridge/history.mjs');
  const history = createHistory({ state, allow: true, load: async () => [{ k: 'user', text: 'hola' }] });
  const bridge = createBridgeServer({ state, token: TOKEN, history });
  const port = await bridge.listen();
  try {
    assert.equal(JSON.parse((await get(port, `/state?token=${TOKEN}`)).body).caps.history, true);
    assert.equal((await get(port, '/history?pane=w1:p1')).status, 401);
    const ok = JSON.parse((await get(port, `/history?pane=w1:p1&token=${TOKEN}`)).body);
    assert.deepEqual(ok.events, [{ k: 'user', text: 'hola' }]);
    assert.equal((await get(port, `/history?pane=${encodeURIComponent('../x')}&token=${TOKEN}`)).status, 400);
    assert.equal((await get(port, `/history?pane=w9:p9&token=${TOKEN}`)).status, 404);
  } finally { await bridge.close(); }
});

test('POST /actions/prompt: mismas protecciones que las demas acciones y envia la linea', async () => {
  const state = createState();
  state.applySnapshot({ workspaces: [], tabs: [], agents: [{ pane_id: 'w1:p1', agent: 'claude', agent_status: 'idle', state_change_seq: 1 }] });
  const sent = [];
  const request = async (method, params) => {
    if (method === 'agent.get') return { type: 'agent_info', agent: { agent: 'claude', agent_status: 'idle', state_change_seq: 1 } };
    if (method === 'agent.prompt') sent.push(params.text);
    return { type: 'ok' };
  };
  const bridge = createBridgeServer({ state, token: TOKEN, actions: createActions({ request, state, allowRead: true, allowInput: true }) });
  const port = await bridge.listen();
  const ok = { origin: `http://127.0.0.1:${port}`, 'x-herdverse-token': TOKEN };
  const body = { pane_id: 'w1:p1', text: 'hola agente' };
  try {
    assert.equal((await post(port, '/actions/prompt', body, { 'x-herdverse-token': TOKEN })).status, 403, 'sin Origin');
    assert.equal((await post(port, '/actions/prompt', body, { origin: ok.origin })).status, 401, 'sin token');
    assert.equal((await post(port, '/actions/prompt', body, { ...ok, 'content-type': 'text/plain' })).status, 415);
    assert.equal((await post(port, '/actions/prompt', { ...body, pad: 'x'.repeat(6000) }, ok)).status, 413);
    assert.equal(sent.length, 0);
    assert.equal((await post(port, '/actions/prompt', body, ok)).status, 200);
    assert.deepEqual(sent, ['hola agente']);
  } finally { await bridge.close(); }
});

test('POST /actions/mode y /actions/trust: mismas protecciones y llegan a su accion', async () => {
  const state = createState();
  state.applySnapshot({ workspaces: [], tabs: [], agents: [{ pane_id: 'w1:p1', agent: 'claude', agent_status: 'idle', state_change_seq: 1 }] });
  let mode = 'manual';
  const order = ['manual', 'accept-edits', 'plan', 'auto'];
  const label = { manual: '⏸ manual mode on', 'accept-edits': '⏵⏵ accept edits on', plan: '⏸ plan mode on', auto: '⏵⏵ auto mode on' };
  const request = async (method, params) => {
    if (method === 'agent.get') return { type: 'agent_info', agent: { agent: 'claude', agent_status: 'idle', state_change_seq: 1 } };
    if (method === 'agent.read') return { type: 'pane_read', read: { text: `\n  ${label[mode]}\n` } };
    if (method === 'agent.send_keys' && params.keys[0] === 'shift+tab') mode = order[(order.indexOf(mode) + 1) % 4];
    return { type: 'ok' };
  };
  const actions = createActions({ request, state, allowRead: true, allowActions: true, allowMode: true, settleMs: 0 });
  const bridge = createBridgeServer({ state, token: TOKEN, actions });
  const port = await bridge.listen();
  const ok = { origin: `http://127.0.0.1:${port}`, 'x-herdverse-token': TOKEN };
  try {
    assert.deepEqual(JSON.parse((await get(port, `/state?token=${TOKEN}`)).body).caps, { read: true, actions: true, input: false, mode: true, launch: false, history: false });
    for (const route of ['/actions/mode', '/actions/trust']) {
      assert.equal((await post(port, route, {}, { 'x-herdverse-token': TOKEN })).status, 403, `${route} sin Origin`);
      assert.equal((await post(port, route, {}, { origin: ok.origin })).status, 401, `${route} sin token`);
    }
    assert.equal((await post(port, '/actions/mode', { pane_id: 'w1:p1', mode: 'plan' }, ok)).status, 200);
    assert.equal(mode, 'plan');
    assert.equal((await post(port, '/actions/mode', { pane_id: 'w1:p1', mode: 'bypass' }, ok)).status, 400);
    assert.equal((await post(port, '/actions/trust', { pane_id: 'w1:p1', seq: 1 }, ok)).status, 409, 'no esta bloqueado');
  } finally { await bridge.close(); }
});

test('POST /actions/launch: mismas protecciones y llega a su accion', async () => {
  const calls = [];
  const actions = { caps: { read: false, actions: false, input: false, mode: false, launch: true }, launch: async (b) => { calls.push(b); return { ok: true }; } };
  const bridge = createBridgeServer({ state: createState(), token: TOKEN, actions });
  const port = await bridge.listen();
  const ok = { origin: `http://127.0.0.1:${port}`, 'x-herdverse-token': TOKEN };
  try {
    assert.equal((await post(port, '/actions/launch', {}, { 'x-herdverse-token': TOKEN })).status, 403, 'sin Origin');
    assert.equal((await post(port, '/actions/launch', {}, { origin: ok.origin })).status, 401, 'sin token');
    assert.equal((await post(port, '/actions/launch', { kind: 'claude', cwd: '/tmp' }, ok)).status, 200);
    assert.deepEqual(calls, [{ kind: 'claude', cwd: '/tmp' }]);
  } finally { await bridge.close(); }
});

test('POST /actions/models y /actions/model llegan a sus acciones con las mismas protecciones', async () => {
  const calls = [];
  const actions = { caps: { read: true, actions: false, input: false, mode: true, launch: false }, models: async (b) => { calls.push(['models', b]); return { ok: true, models: [] }; }, setModel: async (b) => { calls.push(['setModel', b]); return { ok: true }; } };
  const bridge = createBridgeServer({ state: createState(), token: TOKEN, actions });
  const port = await bridge.listen();
  const ok = { origin: `http://127.0.0.1:${port}`, 'x-herdverse-token': TOKEN };
  try {
    for (const route of ['/actions/models', '/actions/model']) {
      assert.equal((await post(port, route, {}, { 'x-herdverse-token': TOKEN })).status, 403, `${route} sin Origin`);
      assert.equal((await post(port, route, {}, { origin: ok.origin })).status, 401, `${route} sin token`);
    }
    assert.equal((await post(port, '/actions/models', { pane_id: 'w1:p1' }, ok)).status, 200);
    assert.equal((await post(port, '/actions/model', { pane_id: 'w1:p1', label: 'Opus 5.5' }, ok)).status, 200);
    assert.deepEqual(calls, [['models', { pane_id: 'w1:p1' }], ['setModel', { pane_id: 'w1:p1', label: 'Opus 5.5' }]]);
  } finally { await bridge.close(); }
});

test('seguridad: rutas GET malformadas devuelven 400 sin tumbar el servidor y se envian cabeceras de seguridad', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'herdverse-sec-'));
  fs.writeFileSync(path.join(dir, 'index.html'), '<h1>ok</h1>');
  const outside = path.join(path.dirname(dir), 'fuera-symlink.txt');
  fs.writeFileSync(outside, 'secreto');
  fs.symlinkSync(outside, path.join(dir, 'escape.txt'));
  const bridge = createBridgeServer({ state: createState(), token: TOKEN, webRoot: dir });
  const port = await bridge.listen();
  try {
    for (const bad of ['/%c0', '/%00', '//127.0.0.1:99999/']) {
      const r = await get(port, bad);
      assert.equal(r.status, 400, `${bad} -> ${r.status}`);
    }
    const esc = await get(port, '/escape.txt');
    assert.equal(esc.status, 403);
    assert.equal(esc.body.includes('secreto'), false);
    const home = await get(port, '/');
    assert.equal(home.status, 200);
    assert.equal(home.headers['x-frame-options'], 'DENY');
    assert.equal(home.headers['x-content-type-options'], 'nosniff');
    assert.equal(home.headers['referrer-policy'], 'no-referrer');
    assert.match(home.headers['content-security-policy'] ?? '', /frame-ancestors 'none'/);
  } finally {
    await bridge.close();
    fs.rmSync(dir, { recursive: true, force: true });
    fs.rmSync(outside, { force: true });
  }
});

test('seguridad: POST /auth/exchange canjea el codigo de un solo uso, /dirs exige cabecera y JSON null da 400', async () => {
  const actions = { caps: { read: true, actions: true, input: false, mode: false, launch: true }, dirs: async () => ({ dirs: [] }), answer: async () => ({ ok: true }) };
  const bridge = createBridgeServer({ state: createState(), token: TOKEN, actions });
  const port = await bridge.listen();
  const origin = `http://127.0.0.1:${port}`;
  try {
    const code = bridge.issueBootstrapCode();
    assert.equal((await post(port, '/auth/exchange', { code }, {})).status, 403, 'sin Origin');
    const first = await post(port, '/auth/exchange', { code }, { origin });
    assert.equal(first.status, 200);
    assert.deepEqual(JSON.parse(first.body), { token: TOKEN });
    const replay = await post(port, '/auth/exchange', { code }, { origin });
    assert.equal(replay.status, 401, 'codigo de un solo uso');

    assert.equal((await get(port, `/dirs?token=${TOKEN}`)).status, 401, '/dirs no acepta token por URL');
    assert.equal((await get(port, '/dirs', { 'x-herdverse-token': TOKEN })).status, 200);

    const nullBody = await post(port, '/actions/answer', 'null', { origin, 'x-herdverse-token': TOKEN });
    assert.equal(nullBody.status, 400);
  } finally { await bridge.close(); }
});

test('POST /actions/close: mismas protecciones y llega a su accion', async () => {
  const calls = [];
  const actions = { caps: { read: true, actions: false, input: false, mode: false, launch: true }, close: async (b) => { calls.push(b); return { ok: true }; } };
  const bridge = createBridgeServer({ state: createState(), token: TOKEN, actions });
  const port = await bridge.listen();
  const ok = { origin: `http://127.0.0.1:${port}`, 'x-herdverse-token': TOKEN };
  try {
    assert.equal((await post(port, '/actions/close', {}, { 'x-herdverse-token': TOKEN })).status, 403, 'sin Origin');
    assert.equal((await post(port, '/actions/close', {}, { origin: ok.origin })).status, 401, 'sin token');
    assert.equal((await post(port, '/actions/close', { pane_id: 'w1:p1' }, ok)).status, 200);
    assert.deepEqual(calls, [{ pane_id: 'w1:p1' }]);
  } finally { await bridge.close(); }
});
