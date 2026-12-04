// Estado normalizado que ve el visor. Se construye a partir del snapshot de herdr.
// Con anonymize se quitan titulos, rutas, etiquetas y sesiones antes de salir del puente.
import { EventEmitter } from 'node:events';
import { t } from '../web/i18n.js';

export const STATUSES = ['working', 'blocked', 'done', 'idle', 'unknown'];

export function normalize(snap, { anonymize = false, source = 'herdr' } = {}) {
  const tabs = new Map((snap.tabs ?? []).map((t) => [t.tab_id, t]));
  const workspaces = [...(snap.workspaces ?? [])]
    .sort((a, b) => a.number - b.number)
    .map((w) => ({
      id: w.workspace_id,
      number: w.number,
      label: anonymize ? t('hud.room', { n: w.number }) : w.label,
      agent_count: 0,
    }));
  const wsIndex = new Map(workspaces.map((w) => [w.id, w]));
  const wsNumber = (id) => wsIndex.get(id)?.number ?? Number.MAX_SAFE_INTEGER;

  const agents = (snap.agents ?? [])
    .map((a) => ({
      id: a.pane_id,
      kind: a.agent ?? 'unknown',
      status: STATUSES.includes(a.agent_status) ? a.agent_status : 'unknown',
      workspace_id: a.workspace_id,
      tab_id: a.tab_id,
      tab_label: anonymize ? null : (tabs.get(a.tab_id)?.label ?? null),
      title: anonymize ? null : (a.terminal_title_stripped ?? a.terminal_title ?? null),
      cwd: anonymize ? null : (a.cwd ?? null),
      session: anonymize ? null : (a.agent_session?.value ?? null),
      seq: a.state_change_seq ?? 0,
      focused: Boolean(a.focused),
    }))
    .sort((p, q) =>
      wsNumber(p.workspace_id) - wsNumber(q.workspace_id)
      || (tabs.get(p.tab_id)?.number ?? 0) - (tabs.get(q.tab_id)?.number ?? 0)
      || p.id.localeCompare(q.id));

  const counts = Object.fromEntries(STATUSES.map((s) => [s, 0]));
  for (const a of agents) {
    counts[a.status] += 1;
    const w = wsIndex.get(a.workspace_id);
    if (w) w.agent_count += 1;
  }

  return {
    source,
    anonymized: anonymize,
    version: snap.version ?? null,
    focused_pane_id: snap.focused_pane_id ?? null,
    workspaces,
    agents,
    counts,
  };
}

const ZERO = () => ({ up: 0, down: 0, cache: 0, cacheWrite: 0 });
const add = (t, x) => { t.up += x.up; t.down += x.down; t.cache += x.cache; t.cacheWrite += x.cacheWrite; return t; };

// Pone los tokens (si los hay) en cada agente, en la suma de su workspace y en el total.
function withTokens(view, tokens) {
  if (!tokens.size) return view;
  const ws = new Map(view.workspaces.map((w) => [w.id, { ...w, tokens: null }]));
  let total = null;
  const agents = view.agents.map((a) => {
    const t = tokens.get(a.id);
    if (!t) return { ...a, tokens: null };
    const w = ws.get(a.workspace_id);
    if (w) w.tokens = add(w.tokens ?? ZERO(), t);
    total = add(total ?? ZERO(), t);
    return { ...a, tokens: t };
  });
  return { ...view, agents, workspaces: [...ws.values()], tokens: total };
}

export function createState({ anonymize = false, source = 'herdr' } = {}) {
  const bus = new EventEmitter();
  let base = normalize({}, { anonymize, source });
  let tokens = new Map();
  let current = withTokens(base, tokens);
  let key = JSON.stringify(current);
  const refresh = () => {
    const next = withTokens(base, tokens);
    const nextKey = JSON.stringify(next);
    if (nextKey === key) return false;
    current = next;
    key = nextKey;
    bus.emit('change', current);
    return true;
  };
  return {
    on: bus.on.bind(bus),
    off: bus.off.bind(bus),
    view: () => current,
    // devuelve true si el estado visible cambio
    applySnapshot(snap) {
      base = normalize(snap, { anonymize, source });
      return refresh();
    },
    // tokens: Map(id de panel -> {up, down, cache, cacheWrite}); es el conjunto completo
    setTokens(map) {
      tokens = map;
      return refresh();
    },
  };
}
