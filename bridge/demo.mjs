// Agentes simulados con la misma forma que un snapshot real. Sirve para grabar el
// video y para ensenar el visor sin exponer datos reales. Los textos siguen el idioma de la terminal (web/i18n/).
import { t } from '../web/i18n.js';

const SPEC = [
  { name: 'Ada', kind: 'claude', ws: 0, title: 'demo.title.0' },
  { name: 'Linus', kind: 'codex', ws: 0, title: 'demo.title.1' },
  { name: 'Grace', kind: 'gemini', ws: 0, title: 'demo.title.2' },
  { name: 'Turing', kind: 'claude', ws: 1, title: 'demo.title.3' },
  { name: 'Hopper', kind: 'claude', ws: 1, title: 'demo.title.4' },
  { name: 'Ritchie', kind: 'opencode', ws: 1, title: 'demo.title.5' },
  { name: 'Kay', kind: 'codex', ws: 2, title: 'demo.title.6' },
  { name: 'Margaret', kind: 'claude', ws: 2, title: 'demo.title.7' },
];
const WORKSPACES = ['frontend', 'backend', 'security'];

function mulberry32(a) {
  return () => {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function buildDemoSnapshot(agents) {
  return {
    version: 'demo',
    focused_pane_id: null,
    workspaces: WORKSPACES.map((label, i) => ({ workspace_id: `demo:w${i}`, label, number: i + 1 })),
    tabs: WORKSPACES.map((label, i) => ({ tab_id: `demo:w${i}:t1`, workspace_id: `demo:w${i}`, label: 'main', number: 1 })),
    agents: agents.map((a) => ({
      agent: a.kind,
      agent_status: a.status,
      pane_id: `demo:p${a.index}`,
      tab_id: `demo:w${a.ws}:t1`,
      workspace_id: `demo:w${a.ws}`,
      cwd: `/demo/${WORKSPACES[a.ws]}`,
      terminal_title_stripped: t(a.title),
      agent_session: { value: `demo-${a.index}` },
      state_change_seq: a.seq,
      focused: false,
    })),
  };
}

// Pantalla simulada de cada agente: un poco de historia con un plan y, si esta bloqueado, un permiso.
const MODE_FOOT = {
  manual: '  ⏸ manual mode on · ? for shortcuts',
  'accept-edits': '  ⏵⏵ accept edits on (shift+tab to cycle)',
  plan: '  ⏸ plan mode on (shift+tab to cycle)',
  auto: '  ⏵⏵ auto mode on (shift+tab to cycle)',
};
const MODE_CYCLE = ['manual', 'accept-edits', 'plan', 'auto'];

// Con format=ansi herdr devuelve colores; el demo los imita para que el panel se vea como una terminal de verdad.
const sgr = (code, text) => `\x1b[${code}m${text}\x1b[0m`;
export function colorize(text) {
  return text.split('\n').map((l) => {
    if (/^● Plan/.test(l)) return sgr('1;38;5;3', l);
    if (l.startsWith('●')) return sgr('38;5;2', '●') + l.slice(1);
    if (l.startsWith('✻')) return sgr('38;5;208', l);
    if (l.trimStart().startsWith('⎿')) return sgr('2', l);
    if (/^\s*[⏵⏸]/.test(l) || /Esc to cancel/.test(l)) return sgr('2', l);
    if (l.startsWith('> ')) return sgr('1;38;5;12', '>') + l.slice(1);
    if (/^\s*❯ /.test(l)) return sgr('1;38;5;6', l);
    if (/^\s*Bash command|Do you want to proceed/.test(l)) return sgr('1', l);
    return l;
  }).join('\n');
}

// Selector /model simulado (con el formato del de Claude, que es el que lee el puente en el demo).
export const DEMO_MODELS = ['Default (recommended)', 'Opus 5.5', 'Sonnet 5.5', 'Haiku 5.5'];
function demoPicker(a) {
  const rows = DEMO_MODELS.map((m, i) => `${a.picker === i ? ' ❯' : '  '} ${i + 1}.  ${m}${(a.model ?? 'Sonnet 5.5') === m ? ' ✔' : ''}          Simulated model`);
  return ['', '   Select model', ...rows, '', '   Enter to set as default · s to use this session only · Esc to cancel'].join('\n');
}

function demoContext(a) {
  const used = 40000 + a.index * 61000;
  const pct = Math.round((used / 600000) * 100);
  const cells = Array.from({ length: 80 }, (_, i) => (i < Math.round((used / 600000) * 80) ? '▣' : '□'));
  const rows = [0, 1, 2, 3, 4].map((r) => `  ${cells.slice(r * 16, r * 16 + 16).join(' ')}`);
  return ['', '  ⎿  Context Usage', ...rows, `     Sonnet 5.5 · ${Math.round(used / 1000)}k/600k tokens (${pct}%)`, '     System prompt: 2.9k tokens', '     Messages: ' + Math.round(used / 1000) + 'k tokens', '', '──────────────────────────────────────────────────────────────', '> '].join('\n');
}

export function demoScreen(a) {
  if (a.picker != null) return demoPicker(a);
  if (a.showContext) return demoContext(a);
  const history = [
    `> ${t(a.title)}`,
    '',
    `● ${t('demo.screen.look')}`,
    `  ${t('demo.screen.reading')}`,
    '',
    '● Plan',
    `  1. ${t('demo.plan.1')}`,
    `  2. ${t('demo.plan.2')}`,
    `  3. ${t('demo.plan.3')}`,
    '',
    '● Edit(src/index.ts)',
    `  ⎿  ${t('demo.screen.edited')}`,
    '',
  ];
  if (a.status === 'blocked' && a.kind === 'claude') {
    return [...history, ' Bash command (unsandboxed)', '', `   ${t('demo.screen.runTests')}`, '   npm test -- --run', '',
      ' Do you want to proceed?', ' ❯ 1. Yes', '   2. Yes, and always allow npm test from this project',
      '   3. Yes, and switch to auto mode', '   4. No', '', ' Esc to cancel · Tab to amend'].join('\n');
  }
  if (a.status === 'blocked') return [...history, t('demo.screen.waiting', { kind: a.kind })].join('\n');
  const foot = a.kind === 'claude' ? ['', MODE_FOOT[a.mode ?? 'manual']] : [];
  if (a.status === 'done') return [...history, `● ${t('demo.screen.done')}`, ...foot].join('\n');
  if (a.status === 'working') return [...history, `✻ ${t('demo.screen.working')}`, ...foot].join('\n');
  return [...history, '> ', ...foot].join('\n');
}

// Historial simulado con la misma forma que devuelve bridge/history.mjs.
export function demoHistory(a) {
  const ts = '2026-12-04T10:00:00.000Z';
  const events = [
    { k: 'user', ts, text: t(a.title) },
    { k: 'assistant', ts, text: t('demo.hist.look') },
    { k: 'tool', ts, name: 'Read', summary: 'src/index.ts', result: 'export function main() {\n  // ...\n}' },
    { k: 'tool', ts, name: 'Bash', summary: 'git log --oneline -5', result: 'a1b2c3d fix: retry backoff\n9f8e7d6 feat: queue worker' },
    { k: 'plan', ts, text: `## Plan\n\n1. ${t('demo.plan.1')}\n2. ${t('demo.plan.2')}\n3. ${t('demo.plan.3')}\n4. ${t('demo.plan.4')}` },
    { k: 'todo', ts, items: [{ text: t('demo.plan.1'), status: 'completed' }, { text: t('demo.plan.2'), status: 'in_progress' }, { text: t('demo.plan.3'), status: 'pending' }] },
    { k: 'tool', ts, name: 'Edit', summary: 'src/index.ts', result: 'Updated 1 file, +12 -3' },
    { k: 'tool', ts, name: 'Bash', summary: 'npm test -- --run', result: '2 failing', error: true },
    { k: 'assistant', ts, text: t('demo.hist.fix') },
  ];
  return a.status === 'idle' ? events.slice(0, 5) : events;
}

export function startDemo(state, { seed = 7, tickMs = 250, speed = 1 } = {}) {
  const rand = mulberry32(seed);
  const rr = (lo, hi) => lo + rand() * (hi - lo);
  const initial = ['idle', 'idle', 'working', 'working', 'blocked', 'done'];
  const agents = SPEC.map((s, index) => ({
    ...s,
    index,
    status: initial[Math.floor(rand() * initial.length)],
    timer: rr(3, 12),
    seq: 1,
    tok: { up: Math.round(rr(1, 40)), down: Math.round(rr(2000, 90000)), cache: Math.round(rr(2e5, 6e6)), cacheWrite: Math.round(rr(5e4, 4e5)) },
  }));

  const next = (a) => {
    const r = rand();
    if (a.status === 'working') return r < 0.25 ? 'blocked' : r < 0.85 ? 'done' : 'idle';
    if (a.status === 'blocked') return 'working';
    if (a.status === 'done') return 'idle';
    return 'working';
  };
  const duration = { working: [6, 12], blocked: [7, 12], done: [5, 7], idle: [7, 15] };

  const tick = () => {
    for (const a of agents) {
      if (a.status === 'working') {
        // un agente trabajando va gastando tokens
        a.tok.up += Math.round(rr(0, 2)); a.tok.down += Math.round(rr(40, 400)); a.tok.cache += Math.round(rr(4e3, 6e4)); a.tok.cacheWrite += Math.round(rr(0, 2e3));
      }
      a.timer -= (tickMs / 1000) * speed;
      if (a.timer <= 0) {
        // de vez en cuando un agente que trabaja compacta su contexto y sigue trabajando
        if (a.status === 'working' && rand() < 0.2) { a.compactions = (a.compactions ?? 0) + 1; a.timer = rr(...duration.working); continue; }
        a.status = next(a);
        a.seq += 1;
        a.timer = rr(...duration[a.status]);
      }
    }
    state.applySnapshot(buildDemoSnapshot(agents));
  };

  tick();
  const handle = setInterval(tick, tickMs);

  // herdr simulado: mismas llamadas y misma forma de respuesta que el socket real, asi el
  // visor, la lectura de pantalla y las respuestas usan el mismo codigo en demo y en directo.
  const byPane = (target) => {
    const a = agents.find((x) => `demo:p${x.index}` === target);
    if (!a) throw new Error(`panel desconocido: ${target}`);
    return a;
  };
  const request = async (method, params = {}) => {
    if (method === 'agent.get') {
      const a = byPane(params.target);
      return { type: 'agent_info', agent: { agent: a.kind, agent_status: a.status, state_change_seq: a.seq, pane_id: params.target } };
    }
    if (method === 'agent.read') {
      const a = byPane(params.target);
      const screen = demoScreen(a);
      const lines = (params.format === 'ansi' ? colorize(screen) : screen).split('\n');
      return { type: 'pane_read', read: { pane_id: params.target, source: params.source, text: lines.slice(-(params.lines || 200)).join('\n') } };
    }
    if (method === 'agent.send_keys') {
      const a = byPane(params.target);
      const key = params.keys?.[0];
      if (a.picker != null) {
        if (key === 'down') a.picker = Math.min(DEMO_MODELS.length - 1, a.picker + 1);
        else if (key === 'up') a.picker = Math.max(0, a.picker - 1);
        else if (key === 's' || key === 'enter') { a.model = DEMO_MODELS[a.picker]; a.picker = null; }
        else if (key === 'esc') a.picker = null;
        return { type: 'ok' };
      }
      if (key === 'shift+tab' && a.kind === 'claude') a.mode = MODE_CYCLE[(MODE_CYCLE.indexOf(a.mode ?? 'manual') + 1) % MODE_CYCLE.length];
      if (a.status === 'blocked' && (key === '1' || key === '4')) {
        a.status = key === '1' ? 'working' : 'idle';
        a.seq += 1;
        a.timer = rr(...duration[a.status]);
        state.applySnapshot(buildDemoSnapshot(agents));
      }
      return { type: 'ok' };
    }
    if (method === 'agent.prompt') {
      const a = byPane(params.target);
      if (a.status === 'blocked') throw Object.assign(new Error('agent_blocked'), { code: 'agent_blocked' });
      a.showContext = params.text === '/context';
      if (params.text === '/context') return { type: 'ok' };
      if (params.text === '/model') { a.picker = Math.max(0, DEMO_MODELS.indexOf(a.model ?? 'Sonnet 5.5')); return { type: 'ok' }; }
      a.status = 'working';
      a.seq += 1;
      a.timer = rr(...duration.working);
      state.applySnapshot(buildDemoSnapshot(agents));
      return { type: 'ok' };
    }
    if (method === 'pane.focus') { byPane(params.pane_id); return { type: 'ok' }; }
    throw new Error(`demo: metodo no soportado ${method}`);
  };
  const history = async (view) => demoHistory(agents.find((x) => `demo:p${x.index}` === view.id) ?? { title: view.title, status: 'idle' });
  // misma interfaz que la fuente real (CostSource)
  const tokens = { read: async (v) => { const a = agents.find((x) => `demo:p${x.index}` === v.id); return a ? { ...a.tok, context: { used: Math.min(590000, 40000 + a.index * 61000 + Math.round(a.tok.down * 1.5)), window: 600000, model: 'demo', compactions: a.compactions ?? 0 } } : null; } };
  return { ready: Promise.resolve(), stop: () => clearInterval(handle), request, history, tokens };
}
