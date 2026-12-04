import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createState } from '../bridge/state.mjs';
import { createHistory, findTranscript, parseTranscript, readTail } from '../bridge/history.mjs';

const SID = '1c200d03-9426-4d32-820a-6a5a43267166';
const j = (o) => JSON.stringify(o);

// lineas con la forma real de una transcripcion de Claude
const LINES = [
  j({ type: 'mode', mode: 'x' }),
  j({ type: 'user', timestamp: 't1', message: { role: 'user', content: 'Arregla el login' } }),
  j({ type: 'user', timestamp: 't1', message: { role: 'user', content: '<system-reminder>ruido</system-reminder>' } }),
  j({ type: 'assistant', timestamp: 't2', message: { role: 'assistant', content: [
    { type: 'thinking', thinking: 'pensamiento privado' },
    { type: 'text', text: 'Voy a mirar el codigo.' },
    { type: 'tool_use', id: 'tu1', name: 'Bash', input: { command: 'npm   test\n-- --run' } },
  ] } }),
  j({ type: 'user', timestamp: 't3', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'tu1', content: 'x'.repeat(2000), is_error: true }] } }),
  j({ type: 'assistant', timestamp: 't4', message: { role: 'assistant', content: [
    { type: 'tool_use', id: 'tu2', name: 'ExitPlanMode', input: { plan: '## Plan\n1. Uno' } },
    { type: 'tool_use', id: 'tu3', name: 'TodoWrite', input: { todos: [{ content: 'A', status: 'completed' }, { content: 'B', status: 'raro' }] } },
  ] } }),
  j({ type: 'assistant', isSidechain: true, message: { role: 'assistant', content: [{ type: 'text', text: 'de un subagente' }] } }),
  '{ linea rota',
  j({ type: 'api-request-blob', message: { content: [{ type: 'text', text: 'interno' }] } }),
];

test('parseTranscript extrae lo util y descarta thinking, ruido interno, subagentes y lineas rotas', () => {
  const ev = parseTranscript(LINES);
  assert.deepEqual(ev.map((e) => e.k), ['user', 'assistant', 'tool', 'plan', 'todo']);
  assert.equal(ev[0].text, 'Arregla el login');
  const tool = ev[2];
  assert.equal(tool.name, 'Bash');
  assert.equal(tool.summary, 'npm test -- --run', 'el comando se aplana a una linea');
  assert.equal(tool.error, true);
  assert.ok(tool.result.length <= 500, 'el resultado se recorta');
  assert.equal(ev[3].text, '## Plan\n1. Uno');
  assert.deepEqual(ev[4].items, [{ text: 'A', status: 'completed' }, { text: 'B', status: 'pending' }]);
  assert.ok(!JSON.stringify(ev).includes('pensamiento privado'));
  assert.ok(!JSON.stringify(ev).includes('subagente'));
});

test('parseTranscript respeta el limite quedandose con lo mas reciente', () => {
  const muchas = Array.from({ length: 50 }, (_, i) => j({ type: 'user', message: { content: `m${i}` } }));
  const ev = parseTranscript(muchas, { limit: 5 });
  assert.deepEqual(ev.map((e) => e.text), ['m45', 'm46', 'm47', 'm48', 'm49']);
});

test('findTranscript solo acepta UUID y no sale de ~/.claude/projects', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'hv-home-'));
  fs.mkdirSync(path.join(home, '.claude', 'projects', '-p'), { recursive: true });
  fs.writeFileSync(path.join(home, '.claude', 'projects', '-p', `${SID}.jsonl`), LINES.join('\n'));
  fs.writeFileSync(path.join(home, 'secreto.jsonl'), 'no');
  assert.equal(findTranscript(SID, { home }), path.join(home, '.claude', 'projects', '-p', `${SID}.jsonl`));
  for (const raro of ['../../secreto', '..%2f..%2fsecreto', 'a/b', '', null, undefined, SID + 'x']) assert.equal(findTranscript(raro, { home }), null);
  assert.equal(findTranscript('00000000-0000-0000-0000-000000000000', { home }), null);
});

test('readTail lee solo el final y descarta la linea cortada', () => {
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'hv-tail-')), 't.jsonl');
  fs.writeFileSync(f, Array.from({ length: 100 }, (_, i) => `linea-${String(i).padStart(3, '0')}`).join('\n'));
  const lines = readTail(f, 100);
  assert.ok(lines.length < 100 && lines.at(-1) === 'linea-099');
  assert.ok(lines.every((l) => /^linea-\d{3}$/.test(l)), 'ninguna linea queda cortada');
});

function stateWith(agent) {
  const state = createState();
  state.applySnapshot({ workspaces: [], tabs: [], agents: [agent] });
  return state;
}

test('createHistory: apagado = 403; con permiso lee la transcripcion de la sesion del agente', async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'hv-home-'));
  fs.mkdirSync(path.join(home, '.claude', 'projects', '-p'), { recursive: true });
  fs.writeFileSync(path.join(home, '.claude', 'projects', '-p', `${SID}.jsonl`), LINES.join('\n'));
  const state = stateWith({ pane_id: 'w1:p1', agent: 'claude', agent_status: 'idle', agent_session: { value: SID } });
  await assert.rejects(createHistory({ state, allow: false, home }).read('w1:p1'), (e) => e.status === 403);
  const h = createHistory({ state, allow: true, home });
  const r = await h.read('w1:p1');
  assert.equal(r.events[0].text, 'Arregla el login');
  await assert.rejects(h.read('w9:p9'), (e) => e.status === 404);
  await assert.rejects(h.read('../x'), (e) => e.status === 400);
});

test('createHistory: otros agentes, sesion desconocida o anonimizada no leen nada', async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'hv-home-'));
  const codex = createHistory({ state: stateWith({ pane_id: 'w1:p1', agent: 'codex', agent_status: 'idle', agent_session: { value: SID } }), allow: true, home });
  await assert.rejects(codex.read('w1:p1'), (e) => e.code === 'not_claude');
  const sinArchivo = createHistory({ state: stateWith({ pane_id: 'w1:p1', agent: 'claude', agent_status: 'idle', agent_session: { value: SID } }), allow: true, home });
  await assert.rejects(sinArchivo.read('w1:p1'), (e) => e.code === 'no_transcript');
  const anon = createState({ anonymize: true });
  anon.applySnapshot({ workspaces: [], tabs: [], agents: [{ pane_id: 'w1:p1', agent: 'claude', agent_status: 'idle', agent_session: { value: SID } }] });
  await assert.rejects(createHistory({ state: anon, allow: true, home }).read('w1:p1'), (e) => e.code === 'no_transcript', 'anonimo: no hay id de sesion');
});
