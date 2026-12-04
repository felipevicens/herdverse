// Historial de una sesion de Claude, leido de su transcripcion (~/.claude/projects/*/<sesion>.jsonl).
// Esto es leer conversaciones enteras: solo se activa con --allow-history, nunca con --anonymize,
// y se devuelve una version recortada: sin "thinking", sin imagenes, resultados de herramientas
// cortos. El id de sesion viene de herdr y se valida como UUID antes de tocar el disco.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ActionError, PANE_RE } from './actions.mjs';

export const SESSION_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TAIL_BYTES = 3_000_000;
const MAX_TEXT = 4000;
const MAX_PLAN = 12000;
const MAX_RESULT = 500;
const MAX_EVENTS = 400;

// texto que Claude Code inyecta en los mensajes de usuario y que no escribio nadie
const INJECTED = /^\s*<(system-reminder|command-|local-command|task-notification|user-prompt-submit-hook|ide_)/;
const clip = (s, n) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
const oneLine = (s, n = 200) => clip(String(s ?? '').replace(/\s+/g, ' ').trim(), n);

// Localiza <home>/.claude/projects/<carpeta>/<sesion>.jsonl sin construir rutas con texto ajeno.
export function findTranscript(sessionId, { home = os.homedir() } = {}) {
  if (typeof sessionId !== 'string' || !SESSION_RE.test(sessionId)) return null;
  const root = path.join(home, '.claude', 'projects');
  let dirs;
  try { dirs = fs.readdirSync(root, { withFileTypes: true }); } catch { return null; }
  for (const d of dirs) {
    if (!d.isDirectory()) continue;
    const file = path.join(root, d.name, `${sessionId}.jsonl`);
    if (fs.existsSync(file)) return file;
  }
  return null;
}

// Ultimos bytes del archivo como lineas completas (la primera se descarta si estaba cortada).
export function readTail(file, bytes = TAIL_BYTES) {
  const fd = fs.openSync(file, 'r');
  try {
    const size = fs.fstatSync(fd).size;
    const start = Math.max(0, size - bytes);
    const buf = Buffer.alloc(size - start);
    fs.readSync(fd, buf, 0, buf.length, start);
    const lines = buf.toString('utf8').split('\n');
    if (start > 0) lines.shift();
    return lines.filter(Boolean);
  } finally { fs.closeSync(fd); }
}

function toolSummary(name, input = {}) {
  const i = input && typeof input === 'object' ? input : {};
  if (name === 'Bash') return oneLine(i.command);
  if (['Read', 'Edit', 'Write', 'NotebookEdit'].includes(name)) return oneLine(i.file_path ?? i.notebook_path);
  if (name === 'Agent' || name === 'Task') return oneLine(i.description ?? i.prompt);
  if (name === 'Grep' || name === 'Glob') return oneLine(i.pattern);
  if (name === 'WebFetch' || name === 'WebSearch') return oneLine(i.url ?? i.query);
  return oneLine(Object.keys(i).slice(0, 4).join(', '));
}

const resultText = (c) => {
  if (typeof c === 'string') return c;
  if (Array.isArray(c)) return c.filter((b) => b?.type === 'text').map((b) => b.text).join('\n');
  return '';
};

// Convierte lineas JSONL en eventos para el visor. Las lineas rotas o de otros tipos se ignoran.
export function parseTranscript(lines, { limit = 200 } = {}) {
  const events = [];
  const tools = new Map(); // tool_use_id -> evento, para pegarle su resultado
  for (const line of lines) {
    let o;
    try { o = JSON.parse(line); } catch { continue; }
    if ((o.type !== 'user' && o.type !== 'assistant') || o.isSidechain) continue;
    const content = o.message?.content;
    const ts = o.timestamp ?? null;
    const blocks = typeof content === 'string' ? [{ type: 'text', text: content }] : Array.isArray(content) ? content : [];
    for (const b of blocks) {
      if (!b || typeof b !== 'object') continue;
      if (b.type === 'text' && typeof b.text === 'string' && b.text.trim() && !(o.type === 'user' && INJECTED.test(b.text))) {
        events.push({ k: o.type, ts, text: clip(b.text.trim(), MAX_TEXT) });
      } else if (b.type === 'tool_use') {
        let ev;
        if (b.name === 'ExitPlanMode' && typeof b.input?.plan === 'string') ev = { k: 'plan', ts, text: clip(b.input.plan, MAX_PLAN) };
        else if (b.name === 'TodoWrite' && Array.isArray(b.input?.todos)) {
          ev = { k: 'todo', ts, items: b.input.todos.slice(0, 40).map((t) => ({ text: oneLine(t?.content), status: t?.status === 'completed' || t?.status === 'in_progress' ? t.status : 'pending' })) };
        } else ev = { k: 'tool', ts, name: String(b.name ?? ''), summary: toolSummary(b.name, b.input) };
        events.push(ev);
        if (ev.k === 'tool' && b.id) tools.set(b.id, ev);
      } else if (b.type === 'tool_result') {
        const ev = tools.get(b.tool_use_id);
        if (ev) { ev.result = clip(resultText(b.content), MAX_RESULT); if (b.is_error) ev.error = true; }
      }
    }
  }
  const n = Math.min(MAX_EVENTS, Math.max(1, Math.floor(Number(limit)) || 200));
  return events.slice(-n);
}

// load(agent) -> eventos; por defecto lee la transcripcion del disco, el demo pone la suya.
export function createHistory({ state, allow = false, home = os.homedir(), load = null }) {
  return {
    async read(paneId, limit = 200) {
      if (!allow) throw new ActionError(403, 'history_disabled', 'history is turned off (use --allow-history)');
      if (typeof paneId !== 'string' || !PANE_RE.test(paneId)) throw new ActionError(400, 'bad_pane', 'pane_id is not valid');
      const agent = state.view().agents.find((a) => a.id === paneId);
      if (!agent) throw new ActionError(404, 'unknown_pane', 'agente desconocido');
      if (load) return { pane_id: paneId, events: (await load(agent)).slice(-MAX_EVENTS) };
      if (agent.kind !== 'claude') throw new ActionError(422, 'not_claude', 'history only exists for Claude');
      const file = findTranscript(agent.session, { home });
      if (!file) throw new ActionError(404, 'no_transcript', 'the transcript of this session was not found');
      return { pane_id: paneId, events: parseTranscript(readTail(file), { limit }) };
    },
  };
}
