import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createState } from '../bridge/state.mjs';
import { createTranscriptSource } from '../bridge/cost/transcripts.mjs';
import { startTokens } from '../bridge/cost/poller.mjs';

const SID = '1c200d03-9426-4d32-820a-6a5a43267166';
const msg = (id, u, extra = {}) => JSON.stringify({ type: 'assistant', message: { id, content: [{ type: 'text', text: 'SECRETO' }], usage: { input_tokens: u[0], output_tokens: u[1], cache_read_input_tokens: u[2], cache_creation_input_tokens: u[3] } }, ...extra });

function home() {
  const h = fs.mkdtempSync(path.join(os.tmpdir(), 'hv-tok-'));
  const dir = path.join(h, '.claude', 'projects', '-p');
  fs.mkdirSync(dir, { recursive: true });
  return { h, main: path.join(dir, `${SID}.jsonl`), sub: path.join(dir, SID, 'subagents') };
}
const agent = { kind: 'claude', session: SID };

test('cada mensaje cuenta una sola vez aunque aparezca repetido por bloque', async () => {
  const { h, main } = home();
  // el mismo id tres veces (como hace Claude con cada bloque) y la salida creciendo
  fs.writeFileSync(main, [msg('m1', [2, 10, 100, 50]), msg('m1', [2, 10, 100, 50]), msg('m1', [2, 40, 100, 50]), msg('m2', [1, 5, 200, 0]), '{"type":"user"}'].join('\n') + '\n');
  const t = await createTranscriptSource({ home: h }).read(agent);
  assert.deepEqual(t, { up: 3, down: 45, cache: 300, cacheWrite: 50, context: { used: 201, model: null, compactions: 0, window: null } });
});

test('suma los subagentes y lee solo lo nuevo, tambien con una linea a medias', async () => {
  const { h, main, sub } = home();
  fs.writeFileSync(main, `${msg('m1', [1, 1, 1, 1])}\n`);
  fs.mkdirSync(sub, { recursive: true });
  fs.writeFileSync(path.join(sub, 'agent-a.jsonl'), `${msg('s1', [10, 10, 10, 10])}\n`);
  const src = createTranscriptSource({ home: h });
  assert.deepEqual(await src.read(agent), { up: 11, down: 11, cache: 11, cacheWrite: 11, context: { used: 3, model: null, compactions: 0, window: null } }, 'el contexto es el de la transcripcion principal, no el de los subagentes');
  // una linea escrita a medias no se cuenta hasta que se completa
  const linea = msg('m2', [5, 5, 5, 5]);
  fs.appendFileSync(main, linea.slice(0, 30));
  assert.equal((await src.read(agent)).up, 11);
  fs.appendFileSync(main, `${linea.slice(30)}\n`);
  assert.deepEqual(await src.read(agent), { up: 16, down: 16, cache: 16, cacheWrite: 16, context: { used: 15, model: null, compactions: 0, window: null } });
  // sin cambios en disco devuelve el mismo total
  assert.deepEqual(await src.read(agent), { up: 16, down: 16, cache: 16, cacheWrite: 16, context: { used: 15, model: null, compactions: 0, window: null } });
});

test('un archivo rehecho (mas corto) se vuelve a leer entero', async () => {
  const { h, main } = home();
  fs.writeFileSync(main, `${msg('a', [100, 100, 100, 100])}\n${msg('b', [100, 100, 100, 100])}\n`);
  const src = createTranscriptSource({ home: h });
  assert.equal((await src.read(agent)).up, 200);
  fs.writeFileSync(main, `${msg('c', [7, 7, 7, 7])}\n`);
  assert.equal((await src.read(agent)).up, 7);
});

test('no devuelve nada para otros agentes ni sesiones sin transcripcion, y nunca contenido', async () => {
  const { h, main } = home();
  fs.writeFileSync(main, `${msg('m1', [1, 1, 1, 1])}\n`);
  const src = createTranscriptSource({ home: h });
  assert.equal(await src.read({ kind: 'codex', session: SID }), null);
  assert.equal(await src.read({ kind: 'claude', session: null }), null);
  assert.equal(await src.read({ kind: 'claude', session: '00000000-0000-0000-0000-000000000000' }), null);
  assert.ok(!JSON.stringify(await src.read(agent)).includes('SECRETO'));
});

test('el estado pone los tokens en cada agente, en su workspace y en el total', () => {
  const state = createState();
  state.applySnapshot({
    workspaces: [{ workspace_id: 'w1', number: 1, label: 'a' }, { workspace_id: 'w2', number: 2, label: 'b' }], tabs: [],
    agents: [
      { pane_id: 'p1', agent: 'claude', agent_status: 'idle', workspace_id: 'w1' },
      { pane_id: 'p2', agent: 'claude', agent_status: 'idle', workspace_id: 'w1' },
      { pane_id: 'p3', agent: 'codex', agent_status: 'idle', workspace_id: 'w2' },
    ],
  });
  assert.equal(state.view().tokens, undefined);
  let changes = 0; state.on('change', () => { changes += 1; });
  const t = (n) => ({ up: n, down: n * 2, cache: n * 3, cacheWrite: 0 });
  assert.equal(state.setTokens(new Map([['p1', t(1)], ['p2', t(2)]])), true);
  const v = state.view();
  assert.deepEqual(v.agents.find((a) => a.id === 'p1').tokens, t(1));
  assert.equal(v.agents.find((a) => a.id === 'p3').tokens, null);
  assert.equal(v.workspaces[0].tokens.up, 3);
  assert.equal(v.workspaces[1].tokens, null);
  assert.equal(v.tokens.cache, 9);
  assert.equal(state.setTokens(new Map([['p1', t(1)], ['p2', t(2)]])), false, 'sin cambios no emite');
  assert.equal(changes, 1);
  // un nuevo snapshot conserva los tokens
  state.applySnapshot({ workspaces: [{ workspace_id: 'w1', number: 1, label: 'a' }], tabs: [], agents: [{ pane_id: 'p1', agent: 'claude', agent_status: 'working', workspace_id: 'w1' }] });
  assert.equal(state.view().agents[0].tokens.up, 1);
});

test('el sondeo pasa los totales de la fuente al estado y para al detenerlo', async () => {
  const state = createState();
  state.applySnapshot({ workspaces: [], tabs: [], agents: [{ pane_id: 'p1', agent: 'claude', agent_status: 'idle', agent_session: { value: SID } }] });
  let n = 0;
  const source = { read: async () => ({ up: ++n, down: 0, cache: 0, cacheWrite: 0 }) };
  const poll = startTokens({ state, source, intervalMs: 10 });
  await new Promise((r) => setTimeout(r, 80));
  poll.stop();
  const seen = n;
  assert.ok(state.view().agents[0].tokens.up >= 2, 'se actualiza varias veces');
  await new Promise((r) => setTimeout(r, 50));
  assert.equal(n, seen, 'tras stop no sigue');
});

test('el contexto es lo enviado en la ultima respuesta y el limite sale del autocompact de Claude o de la configuracion', async () => {
  const { h, main } = home();
  const withModel = (id, u, model) => JSON.stringify({ type: 'assistant', message: { id, model, content: [], usage: { input_tokens: u[0], output_tokens: u[1], cache_read_input_tokens: u[2], cache_creation_input_tokens: u[3] } } });
  fs.writeFileSync(main, [withModel('a', [4, 9, 100_000, 2000], 'claude-sonnet-5-5'), withModel('b', [4, 9, 161_000, 300], 'claude-sonnet-5-5')].join('\n') + '\n');
  const read = (opts, cwd) => createTranscriptSource({ home: h, ...opts }).read({ ...agent, cwd }).then((t) => t.context);
  assert.deepEqual(await read({}), { used: 161_304, model: 'claude-sonnet-5-5', compactions: 0, window: null }, 'sin ajuste ni configuracion no se inventa un limite');
  fs.mkdirSync(path.join(h, '.claude'), { recursive: true });
  fs.writeFileSync(path.join(h, '.claude', 'settings.json'), JSON.stringify({ autoCompactWindow: 600000 }));
  assert.equal((await read({})).window, 600_000, 'autoCompactWindow del usuario');
  const proj = path.join(h, 'proyecto');
  fs.mkdirSync(path.join(proj, '.claude'), { recursive: true });
  fs.writeFileSync(path.join(proj, '.claude', 'settings.json'), JSON.stringify({ autoCompactWindow: 400000 }));
  assert.equal((await read({}, proj)).window, 400_000, 'el del proyecto manda sobre el del usuario');
  fs.writeFileSync(path.join(proj, '.claude', 'settings.local.json'), JSON.stringify({ autoCompactWindow: 300000 }));
  assert.equal((await read({}, proj)).window, 300_000, 'y el local sobre el del proyecto');
  fs.writeFileSync(path.join(proj, '.claude', 'settings.local.json'), '{no es json');
  assert.equal((await read({}, proj)).window, 400_000, 'un archivo roto se salta');
  assert.equal((await read({ windows: { 'claude-sonnet-5-5': 1_000_000 } }, proj)).window, 1_000_000, 'contextWindow[modelo] de herdverse manda');
  fs.writeFileSync(path.join(h, '.claude', 'settings.json'), JSON.stringify({ autoCompactWindow: 'mucho' }));
  assert.equal((await read({ windows: { default: 200_000 } })).window, 200_000, 'default de herdverse si no hay ajuste valido');
});

test('cualquier bajada del contexto se cuenta como compact', async () => {
  const { h, main: file } = home();
  const line = (id, n) => `${JSON.stringify({ type: 'assistant', message: { id, model: 'm', usage: { input_tokens: n, output_tokens: 1 } } })}\n`;
  const src = createTranscriptSource({ home: h });
  fs.writeFileSync(file, line('a', 30_000) + line('b', 90_000));
  assert.equal((await src.read(agent)).context.compactions, 0);
  fs.appendFileSync(file, line('c', 12_000));
  assert.equal((await src.read(agent)).context.compactions, 1, 'de 90k a 12k es un compact');
  fs.appendFileSync(file, line('d', 15_000) + line('e', 18_000));
  assert.equal((await src.read(agent)).context.compactions, 1, 'crecer despues no cuenta');
  fs.appendFileSync(file, line('f', 5_000) + line('g', 5_000));
  assert.equal((await src.read(agent)).context.compactions, 2, 'la caida cuenta aunque el contexto sea pequeno');
  fs.appendFileSync(file, line('h', 5_000));
  assert.equal((await src.read(agent)).context.compactions, 2, 'mismo valor no es bajada');
});

test('un compact se cuenta al instante con la linea compact_boundary, sin esperar a la siguiente respuesta ni contarlo dos veces', async () => {
  const { h, main: file } = home();
  const line = (id, n) => `${JSON.stringify({ type: 'assistant', message: { id, model: 'm', usage: { input_tokens: n, output_tokens: 1 } } })}\n`;
  const boundary = (trigger, post) => `${JSON.stringify({ type: 'system', subtype: 'compact_boundary', compactMetadata: { trigger, preTokens: 90_000, postTokens: post } })}\n`;
  const src = createTranscriptSource({ home: h });
  fs.writeFileSync(file, line('a', 30_000) + line('b', 90_000));
  assert.equal((await src.read(agent)).context.compactions, 0);
  fs.appendFileSync(file, boundary('manual', 12_000));
  const t = await src.read(agent);
  assert.equal(t.context.compactions, 1, 'se ve antes de que el agente conteste');
  assert.equal(t.context.used, 12_000, 'y el contexto ya baja');
  fs.appendFileSync(file, line('c', 14_000));
  assert.equal((await src.read(agent)).context.compactions, 1, 'la respuesta que baja por ese compact no cuenta otra vez');
  fs.appendFileSync(file, line('d', 20_000) + line('e', 6_000));
  assert.equal((await src.read(agent)).context.compactions, 2, 'una bajada posterior sin linea sigue contando');
  fs.appendFileSync(file, boundary('auto', 5_000));
  assert.equal((await src.read(agent)).context.compactions, 3, 'tambien el automatico');
  // una linea que solo menciona la palabra no es un compact
  fs.appendFileSync(file, `${JSON.stringify({ type: 'user', message: { content: 'compact_boundary' } })}\n`);
  assert.equal((await src.read(agent)).context.compactions, 3);
});

test('un /clear (sesion nueva en el mismo panel) suma al contador de compacts, incluso antes de que la sesion nueva tenga transcripcion', async () => {
  const state = createState();
  const snap = (session) => ({ workspaces: [], tabs: [], agents: [{ pane_id: 'p1', agent: 'claude', agent_status: 'idle', agent_session: { value: session } }] });
  state.applySnapshot(snap('s1'));
  const reads = [];
  const source = { read: async (a) => { reads.push(a.session); return a.session === 's1' ? { up: 1, down: 1, cache: 1, cacheWrite: 0, context: { used: 50_000, model: 'm', window: 600_000, compactions: 2 } } : null; } };
  const poll = startTokens({ state, source, intervalMs: 1_000_000 });
  await poll.tick();
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(state.view().agents[0].tokens.context.compactions, 2);
  state.applySnapshot(snap('s2'));
  await poll.tick();
  await new Promise((r) => setTimeout(r, 5));
  const ctx = state.view().agents[0].tokens.context;
  assert.equal(ctx.compactions, 3, 'los 2 de antes mas el clear: el contador del panel nunca baja');
  assert.equal(ctx.used, 0);
  poll.stop();
});

test('los mensajes de error sinteticos y las respuestas sin uso no cuentan como una bajada del contexto', async () => {
  const { h, main: file } = home();
  const line = (id, n, extra = {}, model = 'm') => `${JSON.stringify({ type: 'assistant', ...extra, message: { id, model, usage: { input_tokens: n, output_tokens: 0 } } })}\n`;
  const src = createTranscriptSource({ home: h });
  fs.writeFileSync(file, line('a', 80_000) + line('e', 0, { isApiErrorMessage: true }, '<synthetic>') + line('b', 0) + line('c', 85_000));
  const t = await src.read(agent);
  assert.equal(t.context.compactions, 0);
  assert.equal(t.context.used, 85_000);
});
