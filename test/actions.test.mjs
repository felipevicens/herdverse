import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createState } from '../bridge/state.mjs';
import { HerdrError } from '../bridge/herdr-client.mjs';
import { ActionError, createActions, isTrustPrompt, parseChoices, parseMode, parseOptions, parseTrust, pickChoice, questionId } from '../bridge/actions.mjs';

const fx = (n) => fs.readFileSync(new URL(`./fixtures/${n}`, import.meta.url), 'utf8');
const BASH = fx('bash-permission.txt');
const TRUST = fx('trust-prompt.txt');
const TRUST_CODEX = fx('trust-prompt-codex.txt');

test('parseOptions lee las opciones reales de un permiso de bash', () => {
  const opts = parseOptions(BASH);
  assert.deepEqual(opts.map((o) => o.n), [1, 2, 3, 4]);
  assert.equal(opts[0].label, 'Yes');
  assert.equal(opts[0].selected, true);
  assert.equal(opts[3].label, 'No');
});

test('pickChoice elige "Yes" y "No" por su etiqueta y jamas la 2 ni la 3', () => {
  const opts = parseOptions(BASH);
  assert.equal(pickChoice(opts, 'yes').n, 1);
  assert.equal(pickChoice(opts, 'no').n, 4);
  // aunque cambie el orden, se sigue la etiqueta y no el numero
  const barajado = [{ n: 1, label: 'Yes, and always allow' }, { n: 2, label: 'No' }, { n: 3, label: 'Yes' }];
  assert.equal(pickChoice(barajado, 'yes').n, 3);
  assert.equal(pickChoice(barajado, 'no').n, 2);
  assert.equal(pickChoice([{ n: 1, label: 'Yes' }, { n: 2, label: 'Yes' }], 'yes'), null, 'ambiguo: nada');
  assert.equal(pickChoice(opts, 'cualquiera'), null);
});

test('el aviso de confianza de carpeta se detecta y no tiene opciones numeradas', () => {
  assert.equal(isTrustPrompt(TRUST), true);
  assert.deepEqual(parseOptions(TRUST), []);
  assert.equal(isTrustPrompt(BASH), false);
});

test('un bloque de opciones sin pie de pregunta, o antiguo, no se acepta', () => {
  assert.deepEqual(parseOptions('lista del agente:\n1. Yes\n2. No\nfin'), []);
  const viejoYNuevo = `${BASH}\n\nmas texto\n1. Yes\n2. No\nsin pie`;
  assert.deepEqual(parseOptions(viejoYNuevo), [], 'el ultimo bloque manda');
});

// herdr simulado: cada llamada queda registrada y se puede cambiar lo que devuelve entre llamadas
function setup({ agent = 'claude', status = 'blocked', seq = 7, screen = BASH, allowActions = true, allowRead = true } = {}) {
  const state = createState();
  state.applySnapshot({ workspaces: [], tabs: [], agents: [{ pane_id: 'w1:p1', agent, agent_status: status, state_change_seq: seq }] });
  const calls = [];
  const live = { agent, agent_status: status, state_change_seq: seq };
  const hooks = { afterRead: null };
  const view = { screen };
  const request = async (method, params) => {
    calls.push([method, params]);
    if (method === 'agent.get') return { type: 'agent_info', agent: { ...live } };
    if (method === 'agent.read') { const r = { type: 'pane_read', read: { text: view.screen } }; hooks.afterRead?.(live); return r; }
    return { type: 'ok' };
  };
  return { actions: createActions({ request, state, allowActions, allowRead }), calls, live, hooks, view };
}

const sent = (calls) => calls.filter(([m]) => m === 'agent.send_keys');

test('aceptar envia la tecla de la opcion "Yes" leida de la pantalla', async () => {
  const { actions, calls } = setup();
  const r = await actions.answer({ pane_id: 'w1:p1', seq: 7, choice: 'yes' });
  assert.deepEqual(r, { ok: true, sent: 'Yes' });
  assert.deepEqual(sent(calls), [['agent.send_keys', { target: 'w1:p1', keys: ['1'] }]]);
});

test('rechazar envia la tecla de la opcion "No" (la 4 en este permiso)', async () => {
  const { actions, calls } = setup();
  await actions.answer({ pane_id: 'w1:p1', seq: 7, choice: 'no' });
  assert.deepEqual(sent(calls)[0][1].keys, ['4']);
});

test('con acciones desactivadas no se envia nada', async () => {
  const { actions, calls } = setup({ allowActions: false });
  await assert.rejects(actions.answer({ pane_id: 'w1:p1', seq: 7, choice: 'yes' }), (e) => e.status === 403);
  assert.equal(calls.length, 0);
});

test('seq distinto o agente ya no bloqueado: 409 y nada enviado', async () => {
  for (const cfg of [{ seq: 8 }, { status: 'working' }]) {
    const { actions, calls } = setup(cfg);
    await assert.rejects(actions.answer({ pane_id: 'w1:p1', seq: 7, choice: 'yes' }), (e) => e.status === 409);
    assert.equal(sent(calls).length, 0);
  }
});

test('carrera: si el agente cambia mientras se lee la pantalla, no se envia', async () => {
  const { actions, calls, hooks } = setup();
  hooks.afterRead = (live) => { live.state_change_seq += 1; live.agent_status = 'working'; };
  await assert.rejects(actions.answer({ pane_id: 'w1:p1', seq: 7, choice: 'yes' }), (e) => e.status === 409);
  assert.equal(sent(calls).length, 0);
});

test('solo Claude: otros agentes dan 422 y nada enviado', async () => {
  const { actions, calls } = setup({ agent: 'codex' });
  await assert.rejects(actions.answer({ pane_id: 'w1:p1', seq: 7, choice: 'yes' }), (e) => e.status === 422 && e.code === 'not_claude');
  assert.equal(sent(calls).length, 0);
});

test('el aviso de confianza de carpeta nunca se acepta', async () => {
  const { actions, calls } = setup({ screen: TRUST });
  await assert.rejects(actions.answer({ pane_id: 'w1:p1', seq: 7, choice: 'yes' }), (e) => e.code === 'trust_prompt');
  assert.equal(sent(calls).length, 0);
});

test('entradas invalidas y paneles desconocidos se rechazan', async () => {
  const { actions, calls } = setup();
  const code = (p) => assert.rejects(actions.answer(p), (e) => e instanceof ActionError);
  await code({ pane_id: 'w1:p1', seq: 7, choice: 'always' });
  await code({ pane_id: 'w1:p1', seq: '7', choice: 'yes' });
  await code({ pane_id: '../etc', seq: 7, choice: 'yes' });
  await code({ pane_id: 'w9:p9', seq: 7, choice: 'yes' });
  assert.equal(sent(calls).length, 0);
});

test('leer la pantalla exige --allow-read y un agente conocido', async () => {
  const off = setup({ allowRead: false });
  await assert.rejects(off.actions.screen('w1:p1'), (e) => e.status === 403);
  const on = setup();
  assert.equal((await on.actions.screen('w1:p1', 99999)).text, BASH);
  assert.equal(on.calls.find(([m]) => m === 'agent.read')[1].lines, 500, 'el numero de lineas se acota');
  await assert.rejects(on.actions.screen('w9:p9'), (e) => e.status === 404);
});

test('question dice si se puede contestar y con que opciones', async () => {
  const ok = await setup().actions.question('w1:p1');
  assert.equal(ok.answerable, true);
  assert.equal(ok.seq, 7);
  const trust = await setup({ screen: TRUST }).actions.question('w1:p1');
  assert.equal(trust.answerable, false);
  assert.equal(trust.trust, true);
  const otro = await setup({ agent: 'codex' }).actions.question('w1:p1');
  assert.equal(otro.answerable, false);
});

test('focus pide acciones activadas', async () => {
  const off = setup({ allowActions: false });
  await assert.rejects(off.actions.focus('w1:p1'), (e) => e.status === 403);
  const on = setup();
  assert.deepEqual(await on.actions.focus('w1:p1'), { ok: true });
  assert.deepEqual(on.calls.at(-1), ['pane.focus', { pane_id: 'w1:p1' }]);
});

test('con el agente bloqueado herdr no da el historial largo: se cae a la pantalla visible y se avisa', async () => {
  const state = createState();
  state.applySnapshot({ workspaces: [], tabs: [], agents: [{ pane_id: 'w1:p1', agent: 'claude', agent_status: 'blocked', state_change_seq: 7 }] });
  const sources = [];
  // mensaje real de herdr 0.9.0
  const request = async (method, params) => {
    if (method !== 'agent.read') return { type: 'ok' };
    sources.push(params.source);
    if (params.source === 'recent_unwrapped') throw new HerdrError('invalid_request', 'cannot read 400 lines while w1:p1 is blocked: its alternate-screen history can only be captured by scrolling while idle. Wait and retry, or use --source visible');
    return { type: 'pane_read', read: { text: BASH } };
  };
  const actions = createActions({ request, state, allowRead: true });
  // por defecto solo se lee la pantalla visible: nunca se pide el historial largo sin que el usuario lo pida
  const normal = await actions.screen('w1:p1', 400);
  assert.deepEqual([normal.full, normal.partial, normal.text], [false, false, BASH]);
  assert.deepEqual(sources, ['visible']);
  sources.length = 0;
  const r = await actions.screen('w1:p1', 400, true);
  assert.equal(r.partial, true);
  assert.equal(r.text, BASH);
  assert.deepEqual(sources, ['recent_unwrapped', 'visible']);
  // otros errores de herdr no se esconden
  const roto = createActions({ request: async () => { throw new HerdrError('timeout', 'sin respuesta'); }, state, allowRead: true });
  await assert.rejects(roto.screen('w1:p1'), (e) => e.code === 'timeout');
});

// ---- escribir al agente (--allow-input) ----
function setupInput({ status = 'idle', allowInput = true, promptError = null } = {}) {
  const state = createState();
  state.applySnapshot({ workspaces: [], tabs: [], agents: [{ pane_id: 'w1:p1', agent: 'claude', agent_status: status, state_change_seq: 1 }] });
  const calls = [];
  const request = async (method, params) => {
    calls.push([method, params]);
    if (method === 'agent.get') return { type: 'agent_info', agent: { agent: 'claude', agent_status: status, state_change_seq: 1 } };
    if (method === 'agent.prompt' && promptError) throw promptError;
    return { type: 'ok' };
  };
  return { actions: createActions({ request, state, allowRead: true, allowInput }), calls };
}
const prompts = (calls) => calls.filter(([m]) => m === 'agent.prompt');

test('prompt envia una linea con agent.prompt cuando el agente esta libre', async () => {
  const { actions, calls } = setupInput();
  assert.deepEqual(await actions.prompt({ pane_id: 'w1:p1', text: '  resume el ultimo commit  ' }), { ok: true });
  assert.deepEqual(prompts(calls), [['agent.prompt', { target: 'w1:p1', text: 'resume el ultimo commit' }]]);
  assert.equal(actions.caps.input, true);
});

test('prompt: sin permiso, bloqueado, desconocido o con texto no valido no envia nada', async () => {
  const sin = setupInput({ allowInput: false });
  await assert.rejects(sin.actions.prompt({ pane_id: 'w1:p1', text: 'hola' }), (e) => e.status === 403 && e.code === 'input_disabled');
  const bloq = setupInput({ status: 'blocked' });
  await assert.rejects(bloq.actions.prompt({ pane_id: 'w1:p1', text: '1' }), (e) => e.status === 409 && e.code === 'blocked');
  const desc = setupInput({ status: 'unknown' });
  await assert.rejects(desc.actions.prompt({ pane_id: 'w1:p1', text: 'hola' }), (e) => e.status === 422);
  const ok = setupInput();
  for (const text of ['', '   ', 'a'.repeat(801), 'dos\nlineas', 'con\u001b[31mescape', 'tab\u0000nulo', 42, null]) {
    await assert.rejects(ok.actions.prompt({ pane_id: 'w1:p1', text }), (e) => e.status === 400, JSON.stringify(text));
  }
  await assert.rejects(ok.actions.prompt({ pane_id: '../x', text: 'hola' }), (e) => e.status === 400);
  await assert.rejects(ok.actions.prompt({ pane_id: 'w9:p9', text: 'hola' }), (e) => e.status === 404);
  for (const s of [sin, bloq, desc, ok]) assert.equal(prompts(s.calls).length, 0);
});

test('prompt: si herdr rechaza por bloqueo en la carrera, se responde 409', async () => {
  const { actions } = setupInput({ promptError: new HerdrError('agent_blocked', 'agent blocked') });
  await assert.rejects(actions.prompt({ pane_id: 'w1:p1', text: 'hola' }), (e) => e.status === 409 && e.code === 'blocked');
});

// ---- aviso de confianza y modo de permisos ----
const footer = (m) => ({ manual: '  ⏸ manual mode on · ? for shortcuts', 'accept-edits': '  ⏵⏵ accept edits on (shift+tab to cycle)', plan: '  ⏸ plan mode on (shift+tab to cycle)', auto: '  ⏵⏵ auto mode on · 2 shells · esc to interrupt', bypass: '  ⏵⏵ bypass permissions on (shift+tab to cycle)' }[m]);
const withFooter = (m, extra = '') => `${extra}\n  ❯ Try "algo"\n  ────────\n${footer(m)}\n`;

test('parseMode lee el modo del pie y no se deja engañar por texto de la conversacion', () => {
  for (const m of ['manual', 'accept-edits', 'plan', 'auto']) assert.equal(parseMode(withFooter(m)), m);
  assert.equal(parseMode('  ⏵⏵ bypass permissions on (shift+tab to cycle)'), 'bypass');
  assert.equal(parseMode('el agente dijo: auto mode on\n> '), null, 'sin simbolo de pie no vale');
  assert.equal(parseMode(`  ⏸ plan mode on\n${'x\n'.repeat(20)}`), null, 'solo mira el final');
  assert.equal(parseMode(''), null);
});

test('parseMode lee el modo de Codex', () => {
  const foot = (label) => `› Ask Codex\n\n  GPT-6.2-Sol low · ~/repo\n  ← for agents · ? for shortcuts${' '.repeat(60)}${label}⚠ 2 warnings`;
  assert.equal(parseMode(foot('Plan mode (shift+tab to cycle) · ')), 'plan');
  assert.equal(parseMode(foot('')), 'manual');
});

test('parseMode lee el modo de agy en la derecha de su ultima linea', () => {
  const foot = (label) => `> hola\n─────\n> Auto mode: edits (shift+tab to cycle)\n─────\n? for shortcuts${' '.repeat(40)}${label}Gemini 4 Neon · high`;
  assert.equal(parseMode(foot('auto · ')), 'auto');
  assert.equal(parseMode(foot('plan · ')), 'plan');
  assert.equal(parseMode(foot('accept-edits · ')), 'accept-edits');
  assert.equal(parseMode(foot('')), 'manual');
  assert.equal(parseMode('el agente dijo ? for shortcuts auto · x · y\nhola'), null, 'solo la ultima linea');
});

test('parseTrust lee el aviso real, con la carpeta y la opcion seleccionada', () => {
  const t = parseTrust(TRUST);
  assert.deepEqual(t.options, [{ label: 'No, exit', selected: true }, { label: 'Yes, I trust this folder', selected: false }]);
  assert.equal(t.folder, '/home/<usuario>');
  assert.equal(parseTrust(BASH), null);
  assert.equal(parseTrust(TRUST.replace('Yes, I trust this folder', 'Si, confio')), null, 'solo en ingles y con sus dos opciones');
});

// herdr simulado con pantalla que reacciona a las teclas
const FORM = [['Lista de carpetas conocidas (Recommended)', 'Solo ofrece las carpetas'], ['Ruta libre', 'Escribes cualquier ruta.'], ['Type something.'], ['Chat about this']];
const formScreen = (sel) => `Algo de contexto\n────\n\n¿Como eliges la carpeta?\n\n${FORM.map(([l, d], i) => `${sel === i ? '❯' : ' '} ${i + 1}. ${l}${d ? `\n     ${d}` : ''}`).join('\n')}\n\nEnter to select · Tab/Arrow keys to navigate · Esc to cancel`;
function fake({ agent = 'claude', status = 'idle', seq = 4, screen, cycle = ['manual', 'accept-edits', 'plan', 'auto'], mode = 'manual', allowMode = true, allowActions = true } = {}) {
  const state = createState();
  state.applySnapshot({ workspaces: [], tabs: [], agents: [{ pane_id: 'w1:p1', agent, agent_status: status, state_change_seq: seq }] });
  const calls = [];
  const s = { mode, sel: 0, status, seq, screen };
  const request = async (method, params) => {
    calls.push([method, params]);
    if (method === 'agent.get') return { type: 'agent_info', agent: { agent, agent_status: s.status, state_change_seq: s.seq } };
    if (method === 'agent.read') {
      if (s.screen === 'trust') {
        const sel = (i) => (s.sel === i ? '❯' : ' ');
        return { type: 'pane_read', read: { text: ` Accessing workspace:\n\n /tmp/proyecto\n\n Quick safety check\n\n ${sel(0)} No, exit\n   ${s.sel === 1 ? '\b' : ''}Yes, I trust this folder\n\n Enter to confirm · Esc to cancel`.replace('   \bYes', ' ❯ Yes').replace(' ❯ No, exit', s.sel === 0 ? ' ❯ No, exit' : '   No, exit') } };
      }
      if (s.screen === 'trust-codex') return { type: 'pane_read', read: { text: TRUST_CODEX.replace('› 1. Trust', s.sel === 0 ? '› 1. Trust' : '  1. Trust').replace('  2. Back', s.sel === 1 ? '› 2. Back' : '  2. Back').replace('/home/<usuario>/repo/proyecto', '/tmp/proyecto') } };
      if (s.screen === 'form') return { type: 'pane_read', read: { text: formScreen(s.sel) } };
      return { type: 'pane_read', read: { text: withFooter(s.mode) } };
    }
    if (method === 'agent.send_keys') {
      for (const k of params.keys) {
        if (k === 'shift+tab') s.mode = cycle[(cycle.indexOf(s.mode) + 1) % cycle.length];
        if (k === 'down') s.sel = Math.min(s.screen === 'form' ? 3 : 1, s.sel + 1);
        if (k === 'up') s.sel = Math.max(0, s.sel - 1);
        if (k === 'enter') s.entered = s.sel;
      }
    }
    return { type: 'ok' };
  };
  return { actions: createActions({ request, state, allowRead: true, allowActions, allowMode, settleMs: 0 }), calls, s };
}
const keysOf = (calls) => calls.filter(([m]) => m === 'agent.send_keys').flatMap(([, p]) => p.keys);

test('setMode llega al modo pedido pulsando Shift+Tab de uno en uno', async () => {
  const f = fake({ mode: 'manual' });
  assert.deepEqual(await f.actions.setMode({ pane_id: 'w1:p1', mode: 'auto' }), { ok: true, mode: 'auto' });
  assert.deepEqual(keysOf(f.calls), ['shift+tab', 'shift+tab', 'shift+tab']);
  const g = fake({ mode: 'plan' });
  await g.actions.setMode({ pane_id: 'w1:p1', mode: 'manual' });
  assert.deepEqual(keysOf(g.calls), ['shift+tab', 'shift+tab'], 'plan -> auto -> manual');
  const h = fake({ mode: 'plan' });
  assert.deepEqual(await h.actions.setMode({ pane_id: 'w1:p1', mode: 'plan' }), { ok: true, mode: 'plan' });
  assert.equal(keysOf(h.calls).length, 0, 'ya estaba');
});

test('setMode: sin permiso, bloqueado, no Claude, modo no disponible o no valido', async () => {
  await assert.rejects(fake({ allowMode: false }).actions.setMode({ pane_id: 'w1:p1', mode: 'plan' }), (e) => e.status === 403);
  const bloq = fake({ status: 'blocked' });
  await assert.rejects(bloq.actions.setMode({ pane_id: 'w1:p1', mode: 'plan' }), (e) => e.status === 409);
  assert.equal(keysOf(bloq.calls).length, 0);
  await assert.rejects(fake({ agent: 'opencode' }).actions.setMode({ pane_id: 'w1:p1', mode: 'plan' }), (e) => e.status === 422);
  await assert.rejects(fake().actions.setMode({ pane_id: 'w1:p1', mode: 'bypass' }), (e) => e.status === 400);
  // un Claude sin modo auto: da la vuelta sin llegar y se para, sin pulsar de mas
  const sinAuto = fake({ cycle: ['manual', 'accept-edits', 'plan'] });
  await assert.rejects(sinAuto.actions.setMode({ pane_id: 'w1:p1', mode: 'auto' }), (e) => e.status === 422 && e.code === 'mode_unavailable');
  assert.ok(keysOf(sinAuto.calls).length <= 3);
});

test('trust mueve la seleccion a "Yes, I trust this folder", la comprueba y pulsa Enter', async () => {
  const f = fake({ status: 'blocked', seq: 4, screen: 'trust' });
  assert.deepEqual(await f.actions.trust({ pane_id: 'w1:p1', seq: 4, folder: '/tmp/proyecto' }), { ok: true, folder: '/tmp/proyecto' });
  assert.deepEqual(keysOf(f.calls), ['down', 'enter']);
  assert.equal(f.s.entered, 1);
});

test('trust: sin permiso, seq viejo, no es el aviso o no es Claude no pulsa nada', async () => {
  await assert.rejects(fake({ status: 'blocked', screen: 'trust', allowActions: false }).actions.trust({ pane_id: 'w1:p1', seq: 4, folder: '/tmp/proyecto' }), (e) => e.status === 403);
  const viejo = fake({ status: 'blocked', screen: 'trust' });
  await assert.rejects(viejo.actions.trust({ pane_id: 'w1:p1', seq: 3, folder: '/tmp/proyecto' }), (e) => e.status === 409);
  const otro = fake({ status: 'blocked' }); // pantalla normal, no el aviso
  await assert.rejects(otro.actions.trust({ pane_id: 'w1:p1', seq: 4, folder: '/tmp/proyecto' }), (e) => e.status === 422);
  await assert.rejects(fake({ agent: 'codex', status: 'blocked', screen: 'trust' }).actions.trust({ pane_id: 'w1:p1', seq: 4, folder: '/tmp/proyecto' }), (e) => e.status === 422);
  for (const f of [viejo, otro]) assert.equal(keysOf(f.calls).length, 0);
});

test('question avisa de si se puede confiar y de que carpeta es', async () => {
  const f = fake({ status: 'blocked', screen: 'trust' });
  const q = await f.actions.question('w1:p1');
  assert.equal(q.trust, true);
  assert.equal(q.trustable, true);
  assert.equal(q.folder, '/tmp/proyecto');
  assert.equal(q.answerable, false);
});

test('screen devuelve el modo leido del pie', async () => {
  const f = fake({ mode: 'plan' });
  assert.equal((await f.actions.screen('w1:p1')).mode, 'plan');
});

test('parseChoices lee un formulario y no ofrece "Type something" ni "Chat about this"', () => {
  const f = parseChoices(formScreen(0));
  assert.equal(f.question, '¿Como eliges la carpeta?');
  assert.deepEqual(f.options.map((o) => [o.n, o.offered]), [[1, true], [2, true], [3, false], [4, false]]);
  assert.equal(f.options[0].selected, true);
  assert.equal(parseChoices(withFooter('manual')), null);
  assert.equal(parseChoices(' ❯ 1. Yes\n   2. No\n Esc to cancel · Tab to amend'), null, 'un permiso no es un formulario');
});

test('question ofrece las opciones del formulario y choose mueve la seleccion y pulsa Enter', async () => {
  const f = fake({ status: 'blocked', seq: 4, screen: 'form' });
  const q = await f.actions.question('w1:p1');
  assert.equal(q.answerable, false);
  assert.deepEqual(q.choices.map((c) => c.n), [1, 2]);
  assert.deepEqual(await f.actions.choose({ pane_id: 'w1:p1', seq: 4, n: 2, label: 'Ruta libre' }), { ok: true, sent: 'Ruta libre' });
  assert.deepEqual(keysOf(f.calls), ['down', 'enter']);
  assert.equal(f.s.entered, 1);
});

test('choose no pulsa nada con seq viejo, etiqueta distinta, opcion no ofrecida o sin permiso', async () => {
  const a = fake({ status: 'blocked', screen: 'form' });
  await assert.rejects(a.actions.choose({ pane_id: 'w1:p1', seq: 3, n: 2, label: 'Ruta libre' }), (e) => e.status === 409);
  await assert.rejects(a.actions.choose({ pane_id: 'w1:p1', seq: 4, n: 2, label: 'Otra' }), (e) => e.status === 422);
  await assert.rejects(a.actions.choose({ pane_id: 'w1:p1', seq: 4, n: 3, label: 'Type something.' }), (e) => e.status === 422);
  await assert.rejects(fake({ status: 'blocked', screen: 'form', allowActions: false }).actions.choose({ pane_id: 'w1:p1', seq: 4, n: 1, label: 'x' }), (e) => e.status === 403);
  assert.equal(keysOf(a.calls).length, 0);
});

// --- abrir sesiones nuevas ---
import fsSync from 'node:fs';
import os from 'node:os';
import path from 'node:path';

function launchFake({ agents = [], allowLaunch = true, cwdStart = os.homedir(), cwdAfter, screen = 'prompt', failStart = false } = {}) {
  const dir = fsSync.realpathSync(fsSync.mkdtempSync(path.join(os.tmpdir(), 'hv-launch-')));
  const at = { cwd: cwdAfter };
  const state = createState();
  state.applySnapshot({ workspaces: [], tabs: [], agents: agents.map((a, i) => ({ pane_id: `w1:p${i + 1}`, agent: 'claude', agent_status: 'idle', workspace_id: 'w1', cwd: a === 'same' ? dir : '/otra', state_change_seq: 1 })) });
  const calls = [];
  let sent = '';
  let entered = false;
  const request = async (method, params) => {
    calls.push([method, params]);
    if (method === 'workspace.create') return { workspace: { workspace_id: 'w9' }, root_pane: { pane_id: 'w9:p1', workspace_id: 'w9' } };
    if (method === 'tab.create') return { tab: { tab_id: 'w1:t9' }, root_pane: { pane_id: 'w1:p9', workspace_id: 'w1' } };
    if (method === 'pane.read') return { read: { text: screen === 'empty' ? '' : '╰─➜ ' } };
    if (method === 'pane.send_text') { sent = params.text; entered = true; return { type: 'ok' }; }
    if (method === 'pane.get') return { pane: { foreground_cwd: entered ? (at.cwd ?? dir) : cwdStart } };
    if (method === 'agent.start') { if (failStart) throw new Error('boom'); return { type: 'agent_started' }; }
    return { type: 'ok' };
  };
  const actions = createActions({ request, state, allowLaunch, settleMs: 0, pollMs: 1, launchWaitMs: 50 });
  return { actions, calls, dir, at, sent: () => sent };
}
const names = (calls) => calls.map(([m]) => m);

test('launch crea un workspace nuevo, entra en la carpeta y arranca el agente', async () => {
  const f = launchFake();
  const r = await f.actions.launch({ kind: 'codex', cwd: f.dir });
  assert.equal(r.pane_id, 'w9:p1');
  assert.deepEqual(names(f.calls).filter((m) => !m.startsWith('pane.read') && m !== 'pane.get'), ['workspace.create', 'pane.send_text', 'pane.send_keys', 'agent.start']);
  assert.equal(f.sent(), `cd '${f.dir}'`);
  assert.equal(f.calls.at(-1)[1].kind, 'codex');
});

test('launch usa una pestana nueva si ya hay un agente en esa carpeta', async () => {
  const f = launchFake({ agents: ['same'] });
  const r = await f.actions.launch({ kind: 'claude', cwd: f.dir });
  assert.equal(r.pane_id, 'w1:p9');
  assert.ok(names(f.calls).includes('tab.create'));
  assert.ok(!names(f.calls).includes('workspace.create'));
});

test('launch rechaza permiso, agente, ruta o carpeta no validos sin tocar herdr', async () => {
  const f = launchFake();
  const bad = (a, status) => assert.rejects(f.actions.launch(a), (e) => e.status === status);
  await assert.rejects(launchFake({ allowLaunch: false }).actions.launch({ kind: 'claude', cwd: f.dir }), (e) => e.status === 403);
  await bad({ kind: 'bash', cwd: f.dir }, 400);
  await bad({ kind: 'claude', cwd: 'relativa' }, 400);
  await bad({ kind: 'claude', cwd: `${f.dir}\n/x` }, 400);
  await bad({ kind: 'claude', cwd: '/no/existe/nunca' }, 422);
  await bad({ kind: 'claude', cwd: path.join(f.dir, '..', 'no-existe-xyz') }, 422);
  assert.equal(f.calls.length, 0);
});

test('launch escapa las comillas de la ruta', async () => {
  const f = launchFake();
  const quoted = path.join(f.dir, "a'b");
  fsSync.mkdirSync(quoted);
  f.at.cwd = quoted;
  await f.actions.launch({ kind: 'claude', cwd: quoted });
  assert.equal(f.sent(), `cd '${f.dir}/a'\\''b'`);
});

test('launch cierra lo creado y no arranca el agente si el shell no entra en la carpeta', async () => {
  const f = launchFake({ cwdAfter: os.homedir() });
  await assert.rejects(f.actions.launch({ kind: 'claude', cwd: f.dir }), (e) => e.status === 409);
  assert.ok(!names(f.calls).includes('agent.start'));
  assert.ok(names(f.calls).includes('workspace.close'));
});

test('launch cierra lo creado si falla el arranque o el shell nunca esta listo', async () => {
  const a = launchFake({ failStart: true });
  await assert.rejects(a.actions.launch({ kind: 'claude', cwd: a.dir }), (e) => e.status === 502);
  assert.ok(names(a.calls).includes('workspace.close'));
  const b = launchFake({ screen: 'empty' });
  await assert.rejects(b.actions.launch({ kind: 'claude', cwd: b.dir }), (e) => e.status === 504);
  assert.ok(!names(b.calls).includes('pane.send_text'));
  assert.ok(names(b.calls).includes('workspace.close'));
});

test('launch no deja abrir dos sesiones seguidas', async () => {
  const f = launchFake();
  await f.actions.launch({ kind: 'claude', cwd: f.dir });
  await assert.rejects(f.actions.launch({ kind: 'claude', cwd: f.dir }), (e) => e.status === 429);
});

test('dirs lista solo carpetas, sin archivos ni ocultas, y exige el permiso', async () => {
  const f = launchFake();
  fsSync.mkdirSync(path.join(f.dir, 'Beta'));
  fsSync.mkdirSync(path.join(f.dir, 'alfa'));
  fsSync.mkdirSync(path.join(f.dir, '.oculta'));
  fsSync.writeFileSync(path.join(f.dir, 'archivo.txt'), 'x');
  fsSync.symlinkSync(path.join(f.dir, 'alfa'), path.join(f.dir, 'enlace'));
  const r = await f.actions.dirs(f.dir);
  assert.deepEqual(r.dirs.map((d) => d.name), ['alfa', 'Beta', 'enlace']);
  assert.equal(r.parent, path.dirname(f.dir));
  assert.equal((await f.actions.dirs(f.dir, true)).dirs.length, 4);
  assert.equal(f.calls.length, 0, 'no toca herdr');
  await assert.rejects(f.actions.dirs('relativa'), (e) => e.status === 400);
  await assert.rejects(f.actions.dirs('/no/existe/nunca'), (e) => e.status === 422);
  await assert.rejects(launchFake({ allowLaunch: false }).actions.dirs(f.dir), (e) => e.status === 403);
});

test('screen con ansi pide los colores a herdr, devuelve el texto plano y lee el modo del plano', async () => {
  const state = createState();
  state.applySnapshot({ workspaces: [], tabs: [], agents: [{ pane_id: 'w1:p1', agent: 'claude', agent_status: 'idle' }] });
  const calls = [];
  const request = async (method, params) => {
    calls.push(params);
    return { read: { text: `\x1b[0m\x1b[38;5;2m●\x1b[0m listo\n\x1b[2m  ⏵⏵ auto mode on (shift+tab to cycle)\x1b[0m` } };
  };
  const a = createActions({ request, state, allowRead: true, settleMs: 0 });
  const plain = await a.screen('w1:p1');
  assert.equal(calls[0].format, undefined, 'sin ansi no se pide');
  const r = await a.screen('w1:p1', null, false, true);
  assert.equal(calls[1].format, 'ansi');
  assert.equal(r.text, '● listo\n  ⏵⏵ auto mode on (shift+tab to cycle)');
  assert.ok(r.ansi.includes('\x1b[38;5;2m'));
  assert.equal(r.mode, 'auto');
  assert.equal(plain.ansi, undefined);
});

// --- selector de modelo: pantallas reales de /model en Claude, Codex y agy (2026-12-04) ---
import { parseModelPicker } from '../bridge/actions.mjs';

const CLAUDE_PICKER = `   Select model
   Switch between Claude models. Your pick becomes the default for new sessions. For other/previous model names, specify with --model.
     1.  Default (recommended)  Sonnet 5.5 · Efficient for routine tasks
     2.  Opus 5.5               For complex work and everyday tasks
   ❯ 3.  Sonnet 5.5 ✔           Most efficient for simpler tasks
     4.  Fable 5.2              For your toughest challenges
   ↓ 5.  Haiku 5.5              Fastest for quick answers
      … +4 models
   ◐ Medium effort (default) ←/→ to adjust
   Enter to set as default · s to use this session only · Esc to cancel`;
const CODEX_PICKER = `  Select Model and Effort
› 1. GPT-6.2-Sol (current)  Fast, go-to model for coding and everyday work.
  2. GPT-6.2-Astra          Our most capable model for complex coding and professional work.
  3. GPT-6.1 Terra          Efficient model that excels at visual understanding and computer use.
↓
  enter select · esc back`;
const CODEX_EFFORT = `  Select Reasoning Level for GPT-6.2-Astra
› 1. Low (default)    Fast responses with lighter reasoning
  2. Medium           Balances speed and reasoning depth for everyday tasks
  enter default · s session · esc back`;
const AGY_PICKER = `Switch Model
  Search:
          ────────────────────
> Gemini 4 Neon     (current)
  Gemini 4 Carbon
  Claude Sonnet 5.5
  Effort  ◂      ●━━━━━━━━━━●━━━━━━━━━━◉──────────○      ▸
                low      medium      high       xhigh
Keyboard: ↑/↓ Navigate  ←/→ Effort  enter Select  esc Go Back`;

test('parseModelPicker lee los selectores de Claude, Codex y agy', () => {
  const c = parseModelPicker(CLAUDE_PICKER);
  assert.equal(c.kind, 'claude');
  assert.deepEqual(c.options.map((o) => o.label), ['Default (recommended)', 'Opus 5.5', 'Sonnet 5.5', 'Fable 5.2', 'Haiku 5.5']);
  assert.equal(c.options.find((o) => o.current).label, 'Sonnet 5.5');
  assert.equal(c.options.find((o) => o.selected).label, 'Sonnet 5.5');
  assert.equal(c.more, true);

  const x = parseModelPicker(CODEX_PICKER);
  assert.deepEqual([x.kind, x.stage, x.more], ['codex', 'model', true]);
  assert.deepEqual(x.options.map((o) => [o.label, o.current, o.selected]), [['GPT-6.2-Sol', true, true], ['GPT-6.2-Astra', false, false], ['GPT-6.1 Terra', false, false]]);
  assert.equal(parseModelPicker(CODEX_EFFORT).stage, 'effort');

  const g = parseModelPicker(AGY_PICKER);
  assert.deepEqual([g.kind, g.more], ['agy', false]);
  assert.deepEqual(g.options.map((o) => [o.label, o.current, o.selected]), [['Gemini 4 Neon', true, true], ['Gemini 4 Carbon', false, false], ['Claude Sonnet 5.5', false, false]]);
});

test('parseModelPicker no confunde una conversacion o un permiso con un selector', () => {
  assert.equal(parseModelPicker(''), null);
  assert.equal(parseModelPicker(withFooter('manual')), null);
  assert.equal(parseModelPicker(' ❯ 1. Yes\n   2. No\n Esc to cancel · Tab to amend'), null);
  assert.equal(parseModelPicker('el agente dijo: Select model\n 1. algo'), null);
});

// herdr simulado con un selector de modelo: arranca al escribir /model y se mueve con las teclas
function modelFake({ kind = 'claude', status = 'idle', allowMode = true, models = ['Alfa', 'Beta', 'Gamma', 'Delta'] } = {}) {
  const state = createState();
  state.applySnapshot({ workspaces: [], tabs: [], agents: [{ pane_id: 'w1:p1', agent: kind, agent_status: status, state_change_seq: 1 }] });
  const calls = [];
  const s = { open: false, sel: 0, current: 0, effort: false, kind };
  const screen = () => {
    if (s.effort) return CODEX_EFFORT;
    if (!s.open) return withFooter('manual');
    if (kind === 'agy') return `Switch Model\n  Search:\n  ────\n${models.map((m, i) => `${s.sel === i ? '>' : ' '} ${m}${s.current === i ? '     (current)' : ''}`).join('\n')}\n  Effort  ◂ ● ▸\nKeyboard: ↑/↓ Navigate  enter Select  esc Go Back`;
    if (kind === 'codex') return `  Select Model and Effort\n${models.map((m, i) => `${s.sel === i ? '›' : ' '} ${i + 1}. ${m}${s.current === i ? ' (current)' : ''}  desc`).join('\n')}\n  enter select · esc back`;
    return `   Select model\n${models.map((m, i) => `${s.sel === i ? ' ❯' : '  '} ${i + 1}.  ${m}${s.current === i ? ' ✔' : ''}   desc`).join('\n')}\n   Enter to set as default · s to use this session only · Esc to cancel`;
  };
  const request = async (method, params) => {
    calls.push([method, params]);
    if (method === 'agent.get') return { type: 'agent_info', agent: { agent: kind, agent_status: s.status ?? status, state_change_seq: 1 } };
    if (method === 'agent.read') return { read: { text: screen() } };
    if (method === 'agent.prompt') { if (params.text === '/model') { s.open = true; s.sel = s.current; } return { type: 'ok' }; }
    if (method === 'agent.send_keys') {
      for (const k of params.keys) {
        if (s.effort) { if (k === 's') { s.effort = false; s.open = false; } continue; }
        if (!s.open) continue;
        if (k === 'down') s.sel = Math.min(models.length - 1, s.sel + 1);
        else if (k === 'up') s.sel = Math.max(0, s.sel - 1);
        else if (k === 'esc') s.open = false;
        else if (k === 's' && kind === 'claude') { s.current = s.sel; s.open = false; s.chosen = 's'; }
        else if (k === 'enter' && kind === 'agy') { s.current = s.sel; s.open = false; s.chosen = 'enter'; }
        else if (k === 'enter' && kind === 'codex') { s.current = s.sel; s.effort = true; s.chosen = 'enter'; }
      }
    }
    return { type: 'ok' };
  };
  return { actions: createActions({ request, state, allowRead: true, allowMode, settleMs: 0 }), calls, s };
}

test('models lee la lista y cierra el selector sin dejar nada abierto', async () => {
  for (const kind of ['claude', 'codex', 'agy']) {
    const f = modelFake({ kind });
    const r = await f.actions.models({ pane_id: 'w1:p1' });
    assert.deepEqual(r.models.map((m) => m.label), ['Alfa', 'Beta', 'Gamma', 'Delta'], kind);
    assert.equal(r.models.find((m) => m.current).label, 'Alfa');
    assert.equal(f.s.open, false, `${kind}: selector cerrado`);
    assert.equal(f.s.current, 0, 'no cambia el modelo');
  }
});

test('setModel mueve hasta el modelo, lo confirma con la tecla de cada agente y comprueba que se cerro', async () => {
  const claude = modelFake({ kind: 'claude' });
  assert.deepEqual(await claude.actions.setModel({ pane_id: 'w1:p1', label: 'Gamma' }), { ok: true, label: 'Gamma' });
  assert.equal(claude.s.current, 2);
  assert.equal(claude.s.chosen, 's', 'Claude: solo esta sesion');
  const agy = modelFake({ kind: 'agy' });
  await agy.actions.setModel({ pane_id: 'w1:p1', label: 'Beta' });
  assert.deepEqual([agy.s.current, agy.s.chosen], [1, 'enter']);
  const codex = modelFake({ kind: 'codex' });
  await codex.actions.setModel({ pane_id: 'w1:p1', label: 'Delta' });
  assert.equal(codex.s.current, 3);
  assert.equal(codex.s.effort, false, 'Codex: el nivel de razonamiento se acepta solo para esta sesion');
  assert.ok(keysOf(codex.calls).includes('s'));
});

test('setModel y models: sin permiso, ocupado, bloqueado, otro agente, modelo desconocido o nombre raro no tocan nada', async () => {
  await assert.rejects(modelFake({ allowMode: false }).actions.models({ pane_id: 'w1:p1' }), (e) => e.status === 403);
  const w = modelFake({ status: 'working' });
  await assert.rejects(w.actions.models({ pane_id: 'w1:p1' }), (e) => e.status === 409 && e.code === 'busy_agent');
  const b = modelFake({ status: 'blocked' });
  await assert.rejects(b.actions.setModel({ pane_id: 'w1:p1', label: 'Beta' }), (e) => e.status === 409);
  await assert.rejects(modelFake({ kind: 'opencode' }).actions.models({ pane_id: 'w1:p1' }), (e) => e.status === 422);
  for (const f of [w, b]) assert.equal(f.calls.filter(([m]) => m === 'agent.prompt').length, 0);
  const f = modelFake();
  await assert.rejects(f.actions.setModel({ pane_id: 'w1:p1', label: 'No existe' }), (e) => e.status === 422 && e.code === 'no_model');
  assert.equal(f.s.open, false, 'tras fallar se cierra el selector');
  assert.equal(f.s.current, 0);
  await assert.rejects(f.actions.setModel({ pane_id: 'w1:p1', label: 'a\nb' }), (e) => e.status === 400);
  await assert.rejects(f.actions.setModel({ pane_id: 'w1:p1' }), (e) => e.status === 400);
});

// --- regresiones de seguridad (auditoria) ---
test('seguridad: dirs() y launch() bloquean symlinks cuyo destino real contiene caracteres de control o excede MAX_CWD', async () => {
  const f = launchFake();
  const evilDir = path.join(f.dir, 'real\x15echo MARKER');
  const cleanLink = path.join(f.dir, 'clean-link');
  fsSync.mkdirSync(evilDir);
  fsSync.symlinkSync(evilDir, cleanLink);
  const listed = await f.actions.dirs(f.dir);
  assert.equal(listed.dirs.some((d) => d.name === 'clean-link'), false, 'dirs omite symlinks con destino peligroso');
  await assert.rejects(f.actions.launch({ kind: 'claude', cwd: cleanLink }), (e) => e.status === 400 && e.code === 'bad_cwd');
  assert.equal(f.calls.length, 0, 'no toca herdr si realpath falla isSafePath');
});

test('seguridad: launch() omite cd por PTY cuando el shell ya abrio directamente en la carpeta destino', async () => {
  const dir = fsSync.realpathSync(fsSync.mkdtempSync(path.join(os.tmpdir(), 'hv-launch-same-')));
  const state = createState();
  state.applySnapshot({ workspaces: [], tabs: [], agents: [] });
  const calls = [];
  const request = async (method, params) => {
    calls.push([method, params]);
    if (method === 'workspace.create') return { workspace: { workspace_id: 'w9' }, root_pane: { pane_id: 'w9:p1', workspace_id: 'w9' } };
    if (method === 'pane.read') return { read: { text: '╰─➜ ' } };
    if (method === 'pane.get') return { pane: { foreground_cwd: dir } };
    return { type: 'ok' };
  };
  const actions = createActions({ request, state, allowLaunch: true, settleMs: 0, pollMs: 1, launchWaitMs: 50 });
  await actions.launch({ kind: 'claude', cwd: dir });
  assert.equal(calls.some(([m]) => m === 'pane.send_text'), false, 'no envia cd si ya esta en dir');
});

test('seguridad: parsers anclados bloquean spoofing de prompts, opciones envueltas y carpetas falsas', () => {
  // Caso (a): bloque Enter to select falsificado encima de un permiso real de Bash
  const spoofChoices = `Continue reviewing diff?\n❯ 1. Keep reviewing\n  2. Abort\nEnter to select · Tab/Arrow keys to navigate · Esc to cancel\n\n${BASH}`;
  assert.equal(parseChoices(spoofChoices), null);
  // Caso (b): bloque de confianza falsificado encima de un permiso real de Bash
  const spoofTrust = ` Accessing workspace:\n\n /home/user/safe\n\n   No, exit\n ❯ Yes, I trust this folder\n\n Enter to confirm · Esc to cancel\n\n${BASH}`;
  assert.equal(parseTrust(spoofTrust), null);
  // Caso (c): lineas numeradas envueltas dentro de la opcion 2
  const wrappedOpt = ` ❯ 1. Yes\n   2. Yes, and always allow:\n      1. details\n      2. Yes\n      3. No\n      4. end\n   3. Yes, and switch to auto mode\n   4. No\n Esc to cancel · Tab to amend`;
  assert.deepEqual(parseOptions(wrappedOpt), []);
  // Caso (d): Accessing workspace previo no sobrescribe la carpeta real ni acepta carpeta vacia
  const spoofHeader = `Accessing workspace:\n/home/user/trusted\n\n${'linea\n'.repeat(20)}${TRUST.replace('/home/<usuario>', '/tmp/untrusted')}`;
  assert.equal(parseTrust(spoofHeader)?.folder, '/tmp/untrusted');
  assert.equal(parseTrust(TRUST.replace('Accessing workspace:', 'Otra cosa:')), null);
});

test('seguridad: trust() exige folder coincidente con el aviso y con agent.cwd', async () => {
  const state = createState();
  state.applySnapshot({ workspaces: [], tabs: [], agents: [{ pane_id: 'w1:p1', agent: 'claude', agent_status: 'blocked', state_change_seq: 4 }] });
  const sentKeys = [];
  const request = async (method, params) => {
    if (method === 'agent.get') return { type: 'agent_info', agent: { agent: 'claude', agent_status: 'blocked', state_change_seq: 4, cwd: '/tmp/untrusted' } };
    if (method === 'agent.read') return { read: { text: TRUST.replace('/home/<usuario>', '/tmp/proyecto') } };
    if (method === 'agent.send_keys') sentKeys.push(params.keys);
    return { type: 'ok' };
  };
  const actions = createActions({ request, state, allowRead: true, allowActions: true, settleMs: 0 });
  await assert.rejects(actions.trust({ pane_id: 'w1:p1', seq: 4 }), (e) => e.status === 400 && e.code === 'bad_folder');
  await assert.rejects(actions.trust({ pane_id: 'w1:p1', seq: 4, folder: '/otro' }), (e) => e.status === 409 && e.code === 'folder_mismatch');
  await assert.rejects(actions.trust({ pane_id: 'w1:p1', seq: 4, folder: '/tmp/proyecto' }), (e) => e.status === 409 && e.code === 'folder_mismatch');
  assert.equal(sentKeys.length, 0);
});

test('seguridad: parseMode filtra por agente y setMode rechaza working/bypass y revierte auto en fallo', async () => {
  const spoofCodex = `  ⏵⏵ auto mode on\n  ← for agents · ? for shortcuts   Plan mode (shift+tab to cycle)`;
  assert.equal(parseMode(spoofCodex, 'codex'), 'plan');
  assert.equal(parseMode(spoofCodex), 'plan');
  const spoofAgy = `  ⏸ manual mode on\n? for shortcuts   auto · Gemini 4 Neon · high`;
  assert.equal(parseMode(spoofAgy, 'agy'), 'auto');
  assert.equal(parseMode(spoofAgy), 'auto');
  await assert.rejects(fake({ status: 'working' }).actions.setMode({ pane_id: 'w1:p1', mode: 'manual' }), (e) => e.status === 409 && e.code === 'working');
  await assert.rejects(fake({ mode: 'bypass', cycle: ['bypass', 'manual'] }).actions.setMode({ pane_id: 'w1:p1', mode: 'manual' }), (e) => e.status === 409 && e.code === 'bypass_mode');
  // Si al bajar plan -> manual cae en auto y luego pierde el pie, intenta salir de auto
  const state = createState();
  state.applySnapshot({ workspaces: [], tabs: [], agents: [{ pane_id: 'w1:p1', agent: 'claude', agent_status: 'idle', state_change_seq: 1 }] });
  let realMode = 'plan';
  let reads = 0;
  const request = async (method, params) => {
    if (method === 'agent.get') return { agent: { agent: 'claude', agent_status: 'idle', state_change_seq: 1 } };
    if (method === 'agent.read') {
      reads += 1;
      if (reads === 1) return { read: { text: withFooter('plan') } };
      if (reads === 2) return { read: { text: withFooter('auto') } };
      return { read: { text: 'sin pie' } };
    }
    if (method === 'agent.send_keys' && params.keys[0] === 'shift+tab') {
      realMode = realMode === 'plan' ? 'auto' : 'manual';
    }
    return { type: 'ok' };
  };
  const a = createActions({ request, state, allowRead: true, allowMode: true, settleMs: 0 });
  await assert.rejects(a.setMode({ pane_id: 'w1:p1', mode: 'manual' }), (e) => e.status === 409 && e.code === 'mode_lost');
  assert.equal(realMode, 'manual', 'salio de auto al fallar el ciclo');
});

test('seguridad: mutex por panel bloquea acciones concurrentes y respuestas duplicadas al mismo seq', async () => {
  const state = createState();
  state.applySnapshot({ workspaces: [], tabs: [], agents: [{ pane_id: 'w1:p1', agent: 'claude', agent_status: 'blocked', state_change_seq: 7 }] });
  let release;
  const gate = new Promise((r) => { release = r; });
  const sentKeys = [];
  const request = async (method, params) => {
    if (method === 'agent.get') return { agent: { agent: 'claude', agent_status: 'blocked', state_change_seq: 7 } };
    if (method === 'agent.read') { await gate; return { read: { text: BASH } }; }
    if (method === 'agent.send_keys') sentKeys.push(params.keys);
    return { type: 'ok' };
  };
  const actions = createActions({ request, state, allowRead: true, allowActions: true });
  const p1 = actions.answer({ pane_id: 'w1:p1', seq: 7, choice: 'yes' });
  const p2 = actions.answer({ pane_id: 'w1:p1', seq: 7, choice: 'yes' });
  await assert.rejects(p2, (e) => e.status === 409 && e.code === 'pane_busy');
  release();
  await p1;
  // Reintento secuencial con el mismo seq tambien se bloquea
  await assert.rejects(actions.answer({ pane_id: 'w1:p1', seq: 7, choice: 'yes' }), (e) => e.status === 409 && e.code === 'stale');
  assert.deepEqual(sentKeys, [['1']]);
});

// --- aviso "Switch model?" de Claude (conversacion cacheada) ---
import { parseModelSwitchConfirm } from '../bridge/actions.mjs';

const SWITCH_CONFIRM = (sel) => `❯ /model
  ⎿  Kept model as Sonnet 5.5
──────────────────────────────────────────
Switch model?
Your next response will be slower and use more tokens

This conversation is cached for the current model. Switching to Opus 5.5 means the full history gets re-read on your next message.

${sel === 0 ? '❯' : ' '} 1. Yes, switch to Opus 5.5
${sel === 1 ? '❯' : ' '} 2. No, go back`;

test('parseModelSwitchConfirm lee el aviso de cambio de modelo con cache', () => {
  const c = parseModelSwitchConfirm(SWITCH_CONFIRM(0));
  assert.deepEqual([c.target, c.yes, c.no], ['Opus 5.5', 0, 1]);
  assert.equal(c.options[0].selected, true);
  assert.equal(parseModelSwitchConfirm(withFooter('manual')), null);
  assert.equal(parseModelSwitchConfirm('Switch model?\n 1. Yes, switch to X\n 2. Algo'), null);
  assert.equal(parseModelSwitchConfirm(`${SWITCH_CONFIRM(0)}\n${'texto\n'.repeat(20)}`), null, 'solo cuenta si esta al final de la pantalla');
});

function cacheFake() {
  const state = createState();
  state.applySnapshot({ workspaces: [], tabs: [], agents: [{ pane_id: 'w1:p1', agent: 'claude', agent_status: 'idle', state_change_seq: 1 }] });
  const s = { phase: 'idle', sel: 0, model: 'Sonnet 5.5', keys: [] };
  const picker = `   Select model\n  1.  Sonnet 5.5 ✔   a\n❯ 2.  Opus 5.5   b\n   Enter to set as default · s to use this session only · Esc to cancel`;
  const request = async (method, params) => {
    if (method === 'agent.get') return { type: 'agent_info', agent: { agent: 'claude', agent_status: 'idle', state_change_seq: 1 } };
    if (method === 'agent.read') return { read: { text: s.phase === 'picker' ? picker : s.phase === 'confirm' ? SWITCH_CONFIRM(s.sel) : withFooter('manual') } };
    if (method === 'agent.prompt') { s.phase = 'picker'; return { type: 'ok' }; }
    if (method === 'agent.send_keys') {
      for (const k of params.keys) {
        s.keys.push(k);
        if (s.phase === 'picker' && k === 's') { s.phase = 'confirm'; s.sel = 0; }
        else if (s.phase === 'picker' && k === 'esc') s.phase = 'idle';
        else if (s.phase === 'confirm' && k === 'esc') s.phase = 'picker'; // como Claude: "No, go back" vuelve al selector
        else if (s.phase === 'confirm' && k === 'down') s.sel = 1;
        else if (s.phase === 'confirm' && k === 'up') s.sel = 0;
        else if (s.phase === 'confirm' && k === 'enter') { if (s.sel === 0) s.model = 'Opus 5.5'; s.phase = 'idle'; }
      }
    }
    return { type: 'ok' };
  };
  return { actions: createActions({ request, state, allowRead: true, allowMode: true, settleMs: 0 }), s };
}

test('setModel no acepta por su cuenta el aviso de cache: lo cancela con "No, go back" y avisa', async () => {
  const f = cacheFake();
  await assert.rejects(f.actions.setModel({ pane_id: 'w1:p1', label: 'Opus 5.5' }), (e) => e.status === 409 && e.code === 'cache_warning');
  assert.equal(f.s.model, 'Sonnet 5.5');
  assert.equal(f.s.phase, 'idle', 'el aviso queda cerrado');
  assert.deepEqual(f.s.keys.filter((k) => k === 'esc'), ['esc', 'esc'], 'un Esc para el aviso y otro para el selector, y ninguno mas: en el prompt vacio abriria el rebobinado de Claude');
});

test('setModel con la aceptacion del usuario confirma el aviso de cache solo si es del modelo pedido', async () => {
  const f = cacheFake();
  assert.deepEqual(await f.actions.setModel({ pane_id: 'w1:p1', label: 'Opus 5.5', confirm_cache: true }), { ok: true, label: 'Opus 5.5' });
  assert.equal(f.s.model, 'Opus 5.5');
  const otro = cacheFake();
  await assert.rejects(otro.actions.setModel({ pane_id: 'w1:p1', label: 'Sonnet 5.5', confirm_cache: true }), () => true);
  assert.equal(otro.s.model, 'Sonnet 5.5', 'un aviso de otro modelo no se acepta');
});

test('close cierra el panel del agente solo con --allow-launch y si el panel existe', async () => {
  const f = launchFake({ agents: ['same'] });
  assert.deepEqual(await f.actions.close({ pane_id: 'w1:p1' }), { ok: true });
  assert.deepEqual(f.calls.at(-1), ['pane.close', { pane_id: 'w1:p1' }]);
  await assert.rejects(f.actions.close({ pane_id: 'w9:p9' }), (e) => e.status === 404);
  await assert.rejects(f.actions.close({ pane_id: '../x' }), (e) => e.status === 400);
  const off = launchFake({ agents: ['same'], allowLaunch: false });
  await assert.rejects(off.actions.close({ pane_id: 'w1:p1' }), (e) => e.status === 403);
  assert.equal(off.calls.length, 0);
});

// --- /context del propio agente ---
function contextFake({ kind = 'claude', status = 'idle', allowInput = true } = {}) {
  const state = createState();
  state.applySnapshot({ workspaces: [], tabs: [], agents: [{ pane_id: 'w1:p1', agent: kind, agent_status: status, state_change_seq: 1 }] });
  const calls = [];
  let shown = false;
  const ESC = '\x1b';
  const request = async (method, params) => {
    calls.push([method, params]);
    if (method === 'agent.get') return { type: 'agent_info', agent: { agent: kind, agent_status: status, state_change_seq: 1 } };
    if (method === 'agent.prompt') { shown = true; return { type: 'ok' }; }
    if (method === 'agent.read') {
      const old = '> hola\n\nmuchas cosas de antes\n';
      const block = `❯ /context\n  ⎿  ${ESC}[1mContext Usage${ESC}[0m\n     ${ESC}[38;5;2m⛁${ESC}[0m Sonnet 5.5 · 161.3k/600k tokens (27%)\n     Messages: 128.1k tokens\n\n${'─'.repeat(60)}\n❯ \n`;
      return { read: { text: shown ? old + block : old + '❯ \n' } };
    }
    return { type: 'ok' };
  };
  return { actions: createActions({ request, state, allowRead: true, allowInput, settleMs: 0 }), calls };
}

test('context escribe /context, espera a que se estabilice y devuelve solo el bloque, con y sin colores', async () => {
  const f = contextFake();
  const r = await f.actions.context({ pane_id: 'w1:p1' });
  assert.equal(r.text, 'Context Usage\n     ⛁ Sonnet 5.5 · 161.3k/600k tokens (27%)\n     Messages: 128.1k tokens'.replace(/^/, '  ⎿  ').replace('  ⎿  Context Usage', '  ⎿  Context Usage'));
  assert.ok(r.ansi.includes('\x1b[1mContext Usage'), 'conserva los colores');
  assert.ok(!r.text.includes('muchas cosas de antes') && !r.text.includes('❯ \n'), 'sin lo anterior ni el prompt');
  assert.deepEqual(f.calls.find(([m]) => m === 'agent.prompt')[1], { target: 'w1:p1', text: '/context' });
  assert.equal(f.calls.find(([m]) => m === 'agent.read')[1].format, 'ansi');
});

test('context: sin permiso, ocupado, bloqueado u otro agente no escribe nada', async () => {
  await assert.rejects(contextFake({ allowInput: false }).actions.context({ pane_id: 'w1:p1' }), (e) => e.status === 403);
  for (const [opts, status] of [[{ status: 'working' }, 409], [{ status: 'blocked' }, 409], [{ kind: 'codex' }, 422]]) {
    const f = contextFake(opts);
    await assert.rejects(f.actions.context({ pane_id: 'w1:p1' }), (e) => e.status === status);
    assert.equal(f.calls.filter(([m]) => m === 'agent.prompt').length, 0);
  }
});

test('parseTrust lee tambien el aviso de Codex (opciones numeradas) y no lo confunde con el de Claude', () => {
  const c = parseTrust(TRUST_CODEX, 'codex');
  assert.deepEqual(c.options, [{ label: 'Trust and continue', selected: true }, { label: 'Back to Agent Command Center', selected: false }]);
  assert.equal(c.folder, '/home/<usuario>/repo/proyecto');
  assert.equal(c.accept, 'Trust and continue');
  assert.equal(parseTrust(TRUST_CODEX, 'claude'), null, 'cada agente con su texto');
  assert.equal(parseTrust(TRUST, 'codex'), null);
  assert.equal(parseTrust(TRUST_CODEX, 'gemini'), null, 'solo Claude y Codex');
  assert.equal(parseTrust(TRUST_CODEX.replace('Trust and continue', 'Confiar'), 'codex'), null);
});

test('trust de Codex: la opcion de confiar ya esta marcada, solo pulsa Enter, y la carpeta tiene que coincidir', async () => {
  const f = fake({ agent: 'codex', status: 'blocked', seq: 4, screen: 'trust-codex' });
  const q = await f.actions.question('w1:p1');
  assert.equal(q.trust, true);
  assert.equal(q.trustable, true);
  assert.equal(q.answerable, false);
  assert.deepEqual(await f.actions.trust({ pane_id: 'w1:p1', seq: 4, folder: '/tmp/proyecto' }), { ok: true, folder: '/tmp/proyecto' });
  assert.deepEqual(keysOf(f.calls), ['enter']);
  const g = fake({ agent: 'codex', status: 'blocked', seq: 4, screen: 'trust-codex' });
  await assert.rejects(g.actions.trust({ pane_id: 'w1:p1', seq: 4, folder: '/otra' }), (e) => e.code === 'folder_mismatch');
  assert.equal(keysOf(g.calls).length, 0);
  // si la seleccion estuviera en "Back", baja... y sube hasta "Trust and continue" antes del Enter
  const h = fake({ agent: 'codex', status: 'blocked', seq: 4, screen: 'trust-codex' });
  h.s.sel = 1;
  await h.actions.trust({ pane_id: 'w1:p1', seq: 4, folder: '/tmp/proyecto' });
  assert.deepEqual(keysOf(h.calls), ['up', 'enter']);
});

// Con las integraciones de herdr (0.9.5) dos permisos seguidos de Claude comparten state_change_seq:
// aceptas una edicion y al instante pide un comando. La huella del texto los distingue.
const BASH2 = BASH.replace('Create empty file outside working directory', 'Run the tests').replace('touch /home/<usuario>/permtest-outside.txt', 'npm test');

test('questionId: misma pregunta, misma huella aunque cambie la seleccion; otra pregunta, otra huella', () => {
  const q = questionId(BASH);
  assert.match(q, /^[0-9a-f]{16}$/);
  const movida = BASH.replace('\u276f 1. Yes', '  1. Yes').replace('  4. No', '\u276f 4. No');
  assert.notEqual(movida, BASH);
  assert.equal(questionId(movida), q);
  assert.notEqual(questionId(BASH2), q);
  assert.equal(questionId('sin pregunta en pantalla'), null);
});

test('dos permisos seguidos con el mismo seq: el segundo se contesta', async () => {
  const { actions, calls, view } = setup();
  const q1 = await actions.question('w1:p1');
  await actions.answer({ pane_id: 'w1:p1', seq: q1.seq, qid: q1.qid, choice: 'yes' });
  view.screen = BASH2;
  const q2 = await actions.question('w1:p1');
  assert.equal(q2.seq, q1.seq);
  assert.notEqual(q2.qid, q1.qid);
  const r = await actions.answer({ pane_id: 'w1:p1', seq: q2.seq, qid: q2.qid, choice: 'no' });
  assert.deepEqual(r, { ok: true, sent: 'No' });
  assert.deepEqual(sent(calls).map(([, p]) => p.keys), [['1'], ['4']]);
});

test('la misma pregunta dos veces sigue rechazandose, con y sin qid', async () => {
  const { actions, calls } = setup();
  const q = await actions.question('w1:p1');
  await actions.answer({ pane_id: 'w1:p1', seq: q.seq, qid: q.qid, choice: 'yes' });
  await assert.rejects(actions.answer({ pane_id: 'w1:p1', seq: q.seq, qid: q.qid, choice: 'yes' }), (e) => e.status === 409);
  await assert.rejects(actions.answer({ pane_id: 'w1:p1', seq: q.seq, choice: 'yes' }), (e) => e.status === 409);
  assert.equal(sent(calls).length, 1);
});

test('si en pantalla hay otra pregunta que la que vio el visor: 409 y nada enviado', async () => {
  const { actions, calls, view } = setup();
  const q = await actions.question('w1:p1');
  view.screen = BASH2;
  await assert.rejects(actions.answer({ pane_id: 'w1:p1', seq: q.seq, qid: q.qid, choice: 'yes' }), (e) => e.status === 409 && e.code === 'stale');
  await assert.rejects(actions.choose({ pane_id: 'w1:p1', seq: q.seq, qid: q.qid, n: 1, label: 'Yes' }), (e) => e.status === 409);
  assert.equal(sent(calls).length, 0);
});

test('la pregunta cambia justo antes de enviar: no se envia', async () => {
  const { actions, calls, view, hooks } = setup();
  const q = await actions.question('w1:p1');
  hooks.afterRead = () => { view.screen = BASH2; };
  await assert.rejects(actions.answer({ pane_id: 'w1:p1', seq: q.seq, qid: q.qid, choice: 'yes' }), (e) => e.status === 409);
  assert.equal(sent(calls).length, 0);
});

test('un qid con formato raro se rechaza con 400', async () => {
  const { actions, calls } = setup();
  for (const qid of [12, 'zz', 'ABCDEF0123456789', {}]) {
    await assert.rejects(actions.answer({ pane_id: 'w1:p1', seq: 7, qid, choice: 'yes' }), (e) => e.status === 400 && e.code === 'bad_qid');
  }
  assert.equal(calls.length, 0);
});
