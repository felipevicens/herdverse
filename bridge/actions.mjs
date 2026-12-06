// Lectura de pantalla y respuesta a permisos. Todo pasa por aqui para que la seguridad
// viva en un solo sitio:
//  - nunca se envia un numero fijo: las opciones se leen de la pantalla del agente;
//  - justo antes de enviar se vuelve a comprobar que el agente sigue bloqueado y con el
//    mismo state_change_seq que vio el visor;
//  - nunca se acepta el aviso de confianza de carpeta ni "no volver a preguntar";
//  - el aviso de confianza de carpeta y el cambio de modo son acciones aparte, con su propia
//    comprobacion (se lee la pantalla antes y despues de cada tecla);
//  - solo se contesta a Claude; con otros agentes solo se puede leer o saltar al panel.

import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { stripAnsi } from '../web/ansi.js';

export class ActionError extends Error {
  constructor(status, code, message) {
    super(message);
    this.name = 'ActionError';
    this.status = status;
    this.code = code;
  }
}

export const PANE_RE = /^[\w:.-]{1,64}$/;
const MAX_LINES = 500;
const MAX_TEXT = 200_000;
const MAX_PROMPT = 800;
export const LAUNCH_KINDS = ['claude', 'codex', 'agy'];
const MAX_CWD = 1024;
const LAUNCH_GAP_MS = 2000;
const MAX_DIRS = 300;
const shellQuote = (str) => `'${str.replaceAll("'", "'\\''")}'`;
const isSafePath = (p) => typeof p === 'string' && p.startsWith('/') && p.length <= MAX_CWD && !/\p{Cc}/u.test(p);

const OPTION_RE = /^\s*(?:[❯>›]\s*)?(\d)\.\s+(.+?)\s*$/;
const FOOTER_RE = /Esc to cancel|Enter to confirm/i;
// El pie de Claude Code lleva el modo en su ultima linea con ⏵ o ⏸ ("⏸ manual mode on", "⏵⏵ accept edits on"...).
export const MODES = ['manual', 'accept-edits', 'plan', 'auto'];
const MODE_NAMES = { manual: 'manual', 'accept edits': 'accept-edits', plan: 'plan', auto: 'auto' };
const MODE_RE = /^\s*[⏵⏸]+\s*(?:(manual|plan|auto) mode on|(accept edits) on|(bypass permissions) on)/i;
// Antigravity (agy) lo lleva a la derecha de su ultima linea ("? for shortcuts   auto · modelo · high"); sin etiqueta es manual.
const AGY_MODE_RE = /^\?\s+for shortcuts\s+(?:(auto|plan|accept-edits)\s+·\s+)?\S[^·]*·/i;
// Codex solo alterna entre normal y plan: "Plan mode (shift+tab to cycle)" a la derecha de su ultima linea.
const CODEX_FOOT_RE = /^\s*←?\s*for agents\s+·\s+\?\s+for shortcuts/i;
const MODE_AGENTS = ['claude', 'agy', 'codex'];
const TRUST_RE = /trust this folder|Is this a project you created or one you trust/i;

// Ancla el pie de un aviso a las ultimas lineas no vacias del viewport y rechaza si otro pie aparece debajo.
function tailFooterIndex(lines, re, maxTrailing = 3) {
  let nonEmptyAfter = 0;
  for (let i = lines.length - 1; i >= 0; i--) {
    if (!lines[i].trim()) continue;
    if (re.test(lines[i])) return i;
    if (FOOTER_RE.test(lines[i]) || /Enter to select/i.test(lines[i])) return -1;
    if (++nonEmptyAfter > maxTrailing) return -1;
  }
  return -1;
}

// Huella de la pregunta activa: el bloque entre la ultima linea separadora (─ o ━) y su pie, sin la marca de
// seleccion ni espacios repetidos. Con las integraciones de herdr el seq no cambia entre dos permisos seguidos
// (aceptas una edicion y Claude pide un comando al instante), asi que el seq solo no distingue una pregunta de otra.
export function questionId(text) {
  const lines = String(text ?? '').split('\n');
  let footer = tailFooterIndex(lines, FOOTER_RE, 3);
  if (footer < 0) footer = tailFooterIndex(lines, /Enter to select/i, 3);
  if (footer < 0) return null;
  let start = Math.max(0, footer - 40);
  for (let i = footer - 1; i >= start; i--) {
    if (/^\s*[─━]{20,}\s*$/.test(lines[i])) { start = i + 1; break; }
  }
  const body = lines.slice(start, footer + 1)
    .map((l) => l.replace(/^\s*[❯>›]\s*/, '').replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .join('\n');
  return createHash('sha256').update(body).digest('hex').slice(0, 16);
}

// Devuelve el bloque de opciones numeradas (1., 2., ...) anclado al pie activo de una pregunta de Claude.
// Rechaza bloques sin pie al final, numeracion rota/envuelta o sin exactamente una opcion seleccionada.
export function parseOptions(text) {
  const lines = String(text ?? '').split('\n');
  const footer = tailFooterIndex(lines, FOOTER_RE, 3);
  if (footer < 0 || /Enter to select/i.test(lines[footer])) return [];
  const start = Math.max(0, footer - 30);
  let block = [];
  let broken = false;
  let sinceLast = Infinity;
  for (let i = start; i < footer; i++) {
    const line = lines[i];
    const m = OPTION_RE.exec(line);
    if (m) {
      const n = Number(m[1]);
      if (n === 1) {
        block = [{ n, label: m[2], selected: /^\s*[❯>›]/.test(line) }];
        broken = false;
      } else if (!broken && n === block.length + 1) {
        block.push({ n, label: m[2], selected: /^\s*[❯>›]/.test(line) });
      } else {
        block = [];
        broken = true;
      }
      sinceLast = 0;
      continue;
    }
    sinceLast += 1;
  }
  if (broken || block.length < 2 || sinceLast > 6) return [];
  if (block.filter((o) => o.selected).length !== 1) return [];
  return block;
}

// Formulario de opciones propias de Claude (AskUserQuestion): su pie dice "Enter to select". No es un permiso:
// cada opcion es una respuesta que elige el usuario. "Type something" y "Chat about this" no se ofrecen.
const NOT_OFFERED = /^(?:Type something\.?|Chat about this)$/i;
export function parseChoices(text) {
  const lines = String(text ?? '').split('\n');
  const footer = tailFooterIndex(lines, /Enter to select/i, 3);
  if (footer < 0) return null;
  const start = Math.max(0, footer - 30);
  let block = [];
  let broken = false;
  let first = -1;
  for (let i = start; i < footer; i++) {
    const m = OPTION_RE.exec(lines[i]);
    if (!m) continue;
    const n = Number(m[1]);
    if (n === 1) {
      block = [{ n, label: m[2], selected: /^\s*[❯>›]/.test(lines[i]), offered: !NOT_OFFERED.test(m[2]) }];
      broken = false;
      first = i;
    } else if (!broken && n === block.length + 1) {
      block.push({ n, label: m[2], selected: /^\s*[❯>›]/.test(lines[i]), offered: !NOT_OFFERED.test(m[2]) });
    } else {
      block = [];
      broken = true;
    }
  }
  if (broken || block.length < 2 || block.filter((o) => o.selected).length !== 1) return null;
  let q = first - 1;
  while (q >= 0 && !lines[q].trim()) q--;
  return { question: q >= 0 ? lines[q].trim().slice(0, 300) : '', options: block };
}

// Modo de permisos que muestra el pie de la pantalla (Claude, agy o Codex), o null si no se ve. 'bypass' existe pero no se ofrece.
export function parseMode(text, agent = null) {
  const lines = String(text ?? '').split('\n').filter((l) => l.trim());
  const tail = lines.at(-1) ?? '';
  if (agent === 'agy') {
    const m = AGY_MODE_RE.exec(tail);
    return m ? (m[1]?.toLowerCase() ?? 'manual') : null;
  }
  if (agent === 'codex') {
    return CODEX_FOOT_RE.test(tail) ? (/Plan mode \(shift\+tab/i.test(tail) ? 'plan' : 'manual') : null;
  }
  if (agent === null) {
    const agy = AGY_MODE_RE.exec(tail);
    if (agy) return agy[1]?.toLowerCase() ?? 'manual';
    if (CODEX_FOOT_RE.test(tail)) return /Plan mode \(shift\+tab/i.test(tail) ? 'plan' : 'manual';
  }
  if (agent === 'claude' || agent === null) {
    const recent = lines.slice(-3);
    for (let i = recent.length - 1; i >= 0; i--) {
      const m = MODE_RE.exec(recent[i]);
      if (m) return m[3] ? 'bypass' : MODE_NAMES[(m[1] ?? m[2]).toLowerCase()];
    }
  }
  return null;
}

// El aviso de confianza se elige con las flechas y Enter. Solo se reconoce en ingles, anclado al pie del viewport,
// con la cabecera de su agente y una carpeta no vacia. Cada agente tiene su texto: Claude lo trae sin numeros;
// Codex ("Folder access", opciones "1. Trust and continue" y "2. Back to Agent Command Center") las numera.
const TRUST_PROFILES = {
  claude: { labels: ['No, exit', 'Yes, I trust this folder'], accept: 1, footer: /Enter to confirm/i, header: /Accessing workspace/i, numbered: false },
  codex: { labels: ['Trust and continue', 'Back to Agent Command Center'], accept: 0, footer: /enter continue/i, header: /^\s*Folder access\s*$/i, numbered: true },
};
export const TRUST_AGENTS = Object.keys(TRUST_PROFILES);
export function parseTrust(text, agent = 'claude') {
  const prof = Object.hasOwn(TRUST_PROFILES, agent) ? TRUST_PROFILES[agent] : null;
  if (!prof) return null;
  const lines = String(text ?? '').split('\n');
  const footer = tailFooterIndex(lines, prof.footer, 3);
  if (footer < 0) return null;
  const options = [];
  let optStart = footer;
  for (let i = footer - 1; i >= Math.max(0, footer - 8) && options.length < prof.labels.length; i--) {
    if (!lines[i].trim()) continue;
    const m = /^\s*([❯>›])?\s*(?:\d+\.\s*)?(.+?)\s*$/.exec(lines[i]);
    if (!m || !prof.labels.includes(m[2])) break;
    if (prof.numbered !== /^\s*[❯>›]?\s*\d+\./.test(lines[i])) break;
    options.unshift({ label: m[2], selected: Boolean(m[1]) });
    optStart = i;
  }
  if (options.length !== prof.labels.length || options.filter((o) => o.selected).length !== 1) return null;
  if (options.some((o, i) => o.label !== prof.labels[i])) return null;
  const headerStart = Math.max(0, optStart - 15);
  let at = -1;
  for (let i = optStart - 1; i >= headerStart; i--) {
    if (prof.header.test(lines[i])) { at = i; break; }
  }
  if (at < 0) return null;
  const folder = (lines.slice(at + 1, optStart).find((l) => l.trim()) ?? '').trim().slice(0, 300);
  if (!folder) return null;
  return { options, folder, accept: prof.labels[prof.accept] };
}

export function isTrustPrompt(text) {
  return TRUST_RE.test(String(text ?? ''));
}

// Claude avisa antes de cambiar de modelo en una conversacion ya cacheada ("Switch model?"): hay que releer todo el
// historial, asi que es mas lento y gasta mas tokens. Dos opciones: "Yes, switch to X" y "No, go back".
export function parseModelSwitchConfirm(text) {
  const lines = String(text ?? '').split('\n');
  const nonEmpty = lines.map((l, i) => [l, i]).filter(([l]) => l.trim()).slice(-12); // solo la parte activa del final de la pantalla
  const head = nonEmpty.findLast(([l]) => /^\s*Switch model\?\s*$/.test(l));
  if (!head) return null;
  const options = [];
  for (const [line, idx] of nonEmpty) {
    if (idx <= head[1]) continue;
    const m = /^\s*(?:([❯>›])\s*)?(\d+)\.\s+(.+?)\s*$/.exec(line);
    if (m) options.push({ label: m[3].trim(), selected: Boolean(m[1]) });
  }
  const yes = options.findIndex((o) => /^Yes, switch to .+/.test(o.label));
  const no = options.findIndex((o) => /^No, go back$/.test(o.label));
  return yes >= 0 && no >= 0 && options.length === 2 && options.filter((o) => o.selected).length === 1 ? { options, yes, no, target: options[yes].label.replace(/^Yes, switch to /, '') } : null;
}

// Selector de /model en Claude, Codex y agy (anclado al pie activo del viewport).
export function parseModelPicker(text) {
  const lines = String(text ?? '').split('\n');
  let footer = tailFooterIndex(lines, /Enter to set as default\s+·\s+s to use this session only\s+·\s+Esc to cancel/i, 2);
  if (footer >= 0) {
    let head = -1;
    for (let i = footer - 1; i >= Math.max(0, footer - 25); i--) {
      if (/^\s*Select model\s*$/i.test(lines[i])) { head = i; break; }
    }
    if (head < 0) return null;
    const section = lines.slice(head + 1, footer);
    const options = [];
    for (const line of section) {
      const m = /^\s*(?:([❯>›])\s*)?(?:↓\s*)?(\d+)\.\s+(.+?)\s*$/.exec(line);
      if (!m) continue;
      const selected = Boolean(m[1]);
      const rawName = m[3].split(/\s{2,}/)[0].trim();
      const current = /✔/.test(rawName);
      const label = rawName.replace(/\s*✔\s*$/, '').trim();
      if (label) options.push({ label, current, selected });
    }
    if (!options.length || options.filter((o) => o.selected).length !== 1) return null;
    const more = section.some((l) => /…\s*\+\d+\s+models|^\s*↓\s*\d+\./i.test(l));
    return { kind: 'claude', options, more };
  }

  footer = tailFooterIndex(lines, /enter default\s+·\s+s session\s+·\s+esc back/i, 2);
  if (footer >= 0) {
    let head = -1;
    for (let i = footer - 1; i >= Math.max(0, footer - 20); i--) {
      if (/Select Reasoning Level for/i.test(lines[i])) { head = i; break; }
    }
    if (head < 0) return null;
    const section = lines.slice(head + 1, footer);
    const options = [];
    for (const line of section) {
      const m = /^\s*(?:([❯>›])\s*)?(\d+)\.\s+(.+?)\s*$/.exec(line);
      if (!m) continue;
      const rawName = m[3].split(/\s{2,}/)[0].trim();
      options.push({ label: rawName, current: /\(default\)/i.test(rawName), selected: Boolean(m[1]) });
    }
    if (!options.length || options.filter((o) => o.selected).length !== 1) return null;
    return { kind: 'codex', stage: 'effort', options, more: false };
  }

  footer = tailFooterIndex(lines, /enter select\s+·\s+esc back/i, 2);
  if (footer >= 0) {
    let head = -1;
    for (let i = footer - 1; i >= Math.max(0, footer - 25); i--) {
      if (/Select Model and Effort/i.test(lines[i])) { head = i; break; }
    }
    if (head < 0) return null;
    const section = lines.slice(head + 1, footer);
    const options = [];
    for (const line of section) {
      const m = /^\s*(?:([❯>›])\s*)?(\d+)\.\s+(.+?)\s*$/.exec(line);
      if (!m) continue;
      const rawName = m[3].split(/\s{2,}/)[0].trim();
      const current = /\(current\)\s*$/i.test(rawName);
      const label = rawName.replace(/\s*\(current\)\s*$/i, '').trim();
      if (label) options.push({ label, current, selected: Boolean(m[1]) });
    }
    if (!options.length || options.filter((o) => o.selected).length !== 1) return null;
    const more = section.some((l) => /^\s*↓\s*$/.test(l));
    return { kind: 'codex', stage: 'model', options, more };
  }

  footer = tailFooterIndex(lines, /Keyboard:\s*↑\/↓ Navigate\s+.*enter Select\s+esc Go Back/i, 2);
  if (footer >= 0) {
    let head = -1;
    for (let i = footer - 1; i >= Math.max(0, footer - 30); i--) {
      if (/^\s*Switch Model\s*$/i.test(lines[i])) { head = i; break; }
    }
    if (head < 0) return null;
    let sep = -1;
    for (let i = head + 1; i < footer; i++) {
      if (/─{4,}/.test(lines[i])) { sep = i; break; }
    }
    if (sep < 0) return null;
    const options = [];
    for (let i = sep + 1; i < footer; i++) {
      const line = lines[i];
      if (/^\s*Effort\b/i.test(line)) break;
      if (!line.trim()) continue;
      const m = /^\s*(>)?\s*(.+?)\s*$/.exec(line);
      if (!m) continue;
      const rawName = m[2];
      const current = /\(current\)\s*$/i.test(rawName);
      const label = rawName.replace(/\s*\(current\)\s*$/i, '').trim();
      if (label) options.push({ label, current, selected: Boolean(m[1]) });
    }
    if (!options.length || options.filter((o) => o.selected).length !== 1) return null;
    return { kind: 'agy', options, more: false };
  }

  return null;
}

// 'yes' es la opcion cuya etiqueta es exactamente "Yes"; 'no' la que empieza por "No".
// Si hay duda (ninguna o varias), no se elige ninguna.
export function pickChoice(options, choice) {
  const match = choice === 'yes' ? (o) => o.label === 'Yes' : choice === 'no' ? (o) => /^No\b/.test(o.label) : () => false;
  const found = options.filter(match);
  return found.length === 1 ? found[0] : null;
}

function assertPane(paneId) {
  if (typeof paneId !== 'string' || !PANE_RE.test(paneId)) throw new ActionError(400, 'bad_pane', 'pane_id is not valid');
}

// request(method, params) habla con herdr (o con el demo). state es el estado normalizado.
export function createActions({ request, state, allowRead = false, allowActions = false, allowInput = false, allowMode = false, allowLaunch = false, defaultLines = 200, settleMs = 300, pollMs = 250, launchWaitMs = 15000 }) {
  const caps = { read: allowRead, actions: allowActions, input: allowInput, mode: allowMode, launch: allowLaunch };
  let launching = false;
  let lastLaunch = 0;
  const busyPanes = new Set();
  // ultima pregunta contestada por panel: { seq, qid }. Sin qid (clientes antiguos) basta el seq, como antes.
  const consumed = new Map();
  const wasAnswered = (paneId, seq, qid) => {
    const c = consumed.get(paneId);
    return Boolean(c) && c.seq === seq && (!c.qid || !qid || c.qid === qid);
  };
  const checkQid = (qid) => {
    if (qid !== undefined && qid !== null && (typeof qid !== 'string' || !/^[0-9a-f]{16}$/.test(qid))) throw new ActionError(400, 'bad_qid', 'qid is not valid');
  };
  // el visor manda la huella de la pregunta que vio; si en pantalla hay otra (aunque el seq sea el mismo), no se envia nada
  const sameQuestion = (qid, text) => {
    if (qid && questionId(text) !== qid) throw new ActionError(409, 'stale', 'the question on screen changed');
  };
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const withPaneLock = async (paneId, fn) => {
    if (busyPanes.has(paneId)) throw new ActionError(409, 'pane_busy', 'another action is already running on this pane');
    busyPanes.add(paneId);
    try { return await fn(); } finally { busyPanes.delete(paneId); }
  };

  const knownPane = (paneId) => {
    assertPane(paneId);
    const found = state.view().agents.find((a) => a.id === paneId);
    if (!found) throw new ActionError(404, 'unknown_pane', 'unknown agent');
    return found;
  };

  const info = async (paneId) => {
    const r = await request('agent.get', { target: paneId });
    return r?.agent ?? {};
  };

  // `ansi` pide el texto con sus colores (SGR); el resto del puente trabaja siempre con el texto plano.
  const visible = async (paneId, source, lines, ansi = false) => {
    const r = await request('agent.read', { target: paneId, source, lines, ...(ansi ? { format: 'ansi' } : {}) });
    return String(r?.read?.text ?? '').slice(-MAX_TEXT);
  };
  const shown = (raw, ansi) => (ansi ? { text: stripAnsi(raw), ansi: raw } : { text: raw });

  return {
    caps,

    // Por defecto lee solo la pantalla visible: es instantaneo y no toca al agente. El historial largo
    // (`full`) obliga a herdr a recorrer la pantalla alternativa del agente DESPLAZANDOLA, y se nota en su
    // terminal (1 a 2 s de scroll arriba y abajo por lectura). Por eso solo se pide si el usuario lo pide, una vez.
    async screen(paneId, lines = null, full = false, ansi = false) {
      if (!allowRead) throw new ActionError(403, 'read_disabled', 'screen reading is turned off (use --allow-read)');
      const agent = knownPane(paneId);
      const n = Math.min(MAX_LINES, Math.max(1, Math.floor(Number(lines)) || defaultLines));
      // Con el agente bloqueado herdr no da el historial largo (la pantalla alternativa solo se
      // puede recorrer cuando esta libre) y pide `visible`: se cae a eso y se avisa con `partial`.
      if (!full) {
        const view = shown(await visible(paneId, 'visible', n, ansi), ansi);
        return { pane_id: paneId, ...view, partial: false, full: false, mode: parseMode(view.text, agent.kind) };
      }
      return withPaneLock(paneId, async () => {
        try {
          const view = shown(await visible(paneId, 'recent_unwrapped', n, ansi), ansi);
          return { pane_id: paneId, ...view, partial: false, full: true, mode: parseMode(view.text, agent.kind) };
        } catch (err) {
          if (!/--source visible|alternate-screen/i.test(err?.message ?? '')) throw err;
          const view = shown(await visible(paneId, 'visible', n, ansi), ansi);
          return { pane_id: paneId, ...view, partial: true, full: true, mode: parseMode(view.text, agent.kind) };
        }
      });
    },

    // Lo que se puede contestar ahora mismo y con que etiquetas (para pintar los botones).
    async question(paneId) {
      if (!allowRead) throw new ActionError(403, 'read_disabled', 'screen reading is turned off (use --allow-read)');
      knownPane(paneId);
      const a = await info(paneId);
      const text = await visible(paneId, 'visible', 80);
      const options = parseOptions(text);
      const trustInfo = parseTrust(text, a.agent);
      const trust = Boolean(trustInfo) || isTrustPrompt(text);
      const answerable = a.agent === 'claude' && a.agent_status === 'blocked' && !trust
        && pickChoice(options, 'yes') && pickChoice(options, 'no');
      const form = a.agent === 'claude' && a.agent_status === 'blocked' && !trust ? parseChoices(text) : null;
      return { pane_id: paneId, seq: a.state_change_seq ?? 0, agent: a.agent, status: a.agent_status, answerable: Boolean(answerable), choices: form ? form.options.filter((o) => o.offered).map((o) => ({ n: o.n, label: o.label })) : null, ask: form?.question ?? null, qid: questionId(text), trust, folder: trustInfo?.folder ?? null, trustable: Boolean(trustInfo) && TRUST_AGENTS.includes(a.agent) && a.agent_status === 'blocked', options, text };
    },

    async answer({ pane_id: paneId, seq, qid, choice } = {}) {
      if (!allowActions) throw new ActionError(403, 'actions_disabled', 'actions are turned off (use --allow-actions)');
      knownPane(paneId);
      if (!Number.isInteger(seq)) throw new ActionError(400, 'bad_seq', 'seq is not valid');
      checkQid(qid);
      if (choice !== 'yes' && choice !== 'no') throw new ActionError(400, 'bad_choice', 'choice must be yes or no');

      return withPaneLock(paneId, async () => {
        if (wasAnswered(paneId, seq, qid)) throw new ActionError(409, 'stale', 'that question was already answered');
        const stale = (a) => a.agent_status !== 'blocked' || a.state_change_seq !== seq;
        const first = await info(paneId);
        if (first.agent !== 'claude') throw new ActionError(422, 'not_claude', 'only Claude can be answered from the viewer');
        if (stale(first)) throw new ActionError(409, 'stale', 'the agent is no longer on that question');

        const text = await visible(paneId, 'visible', 80);
        if (isTrustPrompt(text)) throw new ActionError(422, 'trust_prompt', 'the folder trust prompt can only be answered in the herdr pane');
        sameQuestion(qid, text);
        const option = pickChoice(parseOptions(text), choice);
        if (!option) throw new ActionError(422, 'no_option', 'the question is not recognized; answer it in the herdr pane');

        // ultima comprobacion pegada al envio: si algo cambio mientras se leia, no se manda nada
        if (stale(await info(paneId))) throw new ActionError(409, 'stale', 'the agent changed while the screen was being read');
        if (qid) sameQuestion(qid, await visible(paneId, 'visible', 80));
        consumed.set(paneId, { seq, qid: questionId(text) });
        await request('agent.send_keys', { target: paneId, keys: [String(option.n)] });
        return { ok: true, sent: option.label };
      });
    },

    // Elige una opcion de un formulario de Claude: mueve la seleccion con las flechas, comprueba en pantalla
    // que quedo en la opcion pedida (misma etiqueta) y solo entonces pulsa Enter.
    async choose({ pane_id: paneId, seq, qid, n, label } = {}) {
      if (!allowActions) throw new ActionError(403, 'actions_disabled', 'actions are turned off (use --allow-actions)');
      knownPane(paneId);
      if (!Number.isInteger(seq)) throw new ActionError(400, 'bad_seq', 'seq is not valid');
      checkQid(qid);
      if (!Number.isInteger(n) || n < 1 || n > 9 || typeof label !== 'string') throw new ActionError(400, 'bad_choice', 'n and label are not valid');

      return withPaneLock(paneId, async () => {
        if (wasAnswered(paneId, seq, qid)) throw new ActionError(409, 'stale', 'that question was already answered');
        const stale = (a) => a.agent_status !== 'blocked' || a.state_change_seq !== seq;
        const first = await info(paneId);
        if (first.agent !== 'claude') throw new ActionError(422, 'not_claude', 'only Claude can be answered from the viewer');
        if (stale(first)) throw new ActionError(409, 'stale', 'the agent is no longer on that question');
        const text = await visible(paneId, 'visible', 80);
        if (isTrustPrompt(text)) throw new ActionError(422, 'trust_prompt', 'the folder trust prompt is a separate action');
        sameQuestion(qid, text);
        const before = parseChoices(text);
        const target = before?.options.findIndex((o) => o.n === n && o.label === label && o.offered) ?? -1;
        if (target < 0) throw new ActionError(422, 'no_option', 'the option is not recognized on screen; answer it in the herdr pane');
        const from = before.options.findIndex((o) => o.selected);
        if (from !== target) {
          const keys = Array.from({ length: Math.abs(target - from) }, () => (target > from ? 'down' : 'up'));
          await request('agent.send_keys', { target: paneId, keys });
          await sleep(settleMs);
          const after = parseChoices(await visible(paneId, 'visible', 80));
          if (after?.options.findIndex((o) => o.selected) !== target) throw new ActionError(409, 'selection', 'the option could not be selected; answer it in the herdr pane');
        }
        if (stale(await info(paneId))) throw new ActionError(409, 'stale', 'the agent changed while the screen was being read');
        if (qid) sameQuestion(qid, await visible(paneId, 'visible', 80));
        consumed.set(paneId, { seq, qid: questionId(text) });
        await request('agent.send_keys', { target: paneId, keys: ['enter'] });
        return { ok: true, sent: label };
      });
    },

    // Muestra el /context del propio agente (Claude y agy): escribe el comando, espera a que la pantalla deje de cambiar
    // y devuelve solo el bloque "Context Usage", con colores y en texto plano. Es una linea escrita en el agente, asi que
    // va con --allow-input y solo con el agente libre; el comando queda en su historial, como /model.
    async context({ pane_id: paneId } = {}) {
      if (!allowInput) throw new ActionError(403, 'input_disabled', 'typing is turned off (use --allow-input)');
      knownPane(paneId);
      return withPaneLock(paneId, async () => {
        const a = await info(paneId);
        if (!['claude', 'agy'].includes(a.agent)) throw new ActionError(422, 'not_claude', 'the context view is only available for Claude and Antigravity (agy)');
        if (a.agent_status === 'blocked') throw new ActionError(409, 'blocked', 'the agent is waiting for an answer: answer it first');
        if (a.agent_status === 'working') throw new ActionError(409, 'busy_agent', 'the agent is working: ask for the context when it is free');
        if (!['idle', 'done'].includes(a.agent_status)) throw new ActionError(422, 'not_ready', 'the agent in this pane is not recognized');
        try {
          await request('agent.prompt', { target: paneId, text: '/context' });
        } catch (err) {
          if (err?.code === 'agent_blocked') throw new ActionError(409, 'blocked', 'the agent is waiting for an answer: answer it first');
          throw err;
        }
        let prev = null;
        for (let t = 0; t < 30; t++) {
          await sleep(settleMs);
          const raw = await visible(paneId, 'visible', 120, true);
          // se trabaja linea a linea sobre el texto con colores y se quita el color de cada una: asi el texto plano y el
          // coloreado salen siempre del mismo trozo, aunque alguna secuencia rara traiga saltos de linea
          const rawLines = raw.split('\n');
          const plainLines = rawLines.map((l) => stripAnsi(l));
          const at = plainLines.findLastIndex((l) => /\bContext Usage\b/.test(l));
          if (at >= 0 && raw === prev) {
            let end = plainLines.findIndex((l, i) => i > at + 2 && /^[\s─━-]{20,}$/.test(l));
            if (end < 0) end = plainLines.length;
            return { ok: true, text: plainLines.slice(at, end).join('\n').trimEnd(), ansi: rawLines.slice(at, end).join('\n').trimEnd() };
          }
          prev = raw;
        }
        throw new ActionError(409, 'no_context', 'the agent did not show its context');
      });
    },

    // Escribe una linea al agente (como si la tecleases y pulsases Enter). Es la accion mas delicada:
    // el texto lo ejecuta un agente con tus permisos. Solo una linea, nada de caracteres de control,
    // y nunca con el agente bloqueado en una pregunta (ahi el texto iria a la pregunta, no a un prompt).
    async prompt({ pane_id: paneId, text } = {}) {
      if (!allowInput) throw new ActionError(403, 'input_disabled', 'typing is turned off (use --allow-input)');
      knownPane(paneId);
      if (typeof text !== 'string') throw new ActionError(400, 'bad_text', 'text must be a string');
      const line = text.trim();
      if (!line || line.length > MAX_PROMPT) throw new ActionError(400, 'bad_text', `the text must be 1 to ${MAX_PROMPT} characters`);
      if (/[\p{Cc}\p{Zl}\p{Zp}\p{Cf}]/u.test(line)) throw new ActionError(400, 'bad_text', 'one line only, without control characters');
      return withPaneLock(paneId, async () => {
        const a = await info(paneId);
        if (a.agent_status === 'blocked') throw new ActionError(409, 'blocked', 'the agent is waiting for an answer: answer it first');
        if (!['idle', 'working', 'done'].includes(a.agent_status)) throw new ActionError(422, 'not_ready', 'the agent in this pane is not recognized');
        try {
          await request('agent.prompt', { target: paneId, text: line });
        } catch (err) {
          if (err?.code === 'agent_blocked') throw new ActionError(409, 'blocked', 'the agent is waiting for an answer: answer it first');
          throw err;
        }
        return { ok: true };
      });
    },

    // Acepta el aviso de confianza de carpeta ("Yes, I trust this folder"). Comprueba la carpeta confirmada
    // frente al aviso activo y al cwd real del agente, mueve la seleccion con las flechas, verifica y pulsa Enter.
    async trust({ pane_id: paneId, seq, qid, folder } = {}) {
      if (!allowActions) throw new ActionError(403, 'actions_disabled', 'actions are turned off (use --allow-actions)');
      knownPane(paneId);
      if (!Number.isInteger(seq)) throw new ActionError(400, 'bad_seq', 'seq is not valid');
      checkQid(qid);
      return withPaneLock(paneId, async () => {
        if (wasAnswered(paneId, seq, qid)) throw new ActionError(409, 'stale', 'that question was already answered');
        const stale = (a) => a.agent_status !== 'blocked' || a.state_change_seq !== seq;
        const first = await info(paneId);
        if (!TRUST_AGENTS.includes(first.agent)) throw new ActionError(422, 'not_claude', 'only Claude and Codex trust prompts can be answered from the viewer');
        if (stale(first)) throw new ActionError(409, 'stale', 'the agent is no longer on that question');
        if (typeof folder !== 'string' || !folder.trim()) throw new ActionError(400, 'bad_folder', 'folder confirmation is required');
        const shown = await visible(paneId, 'visible', 80);
        sameQuestion(qid, shown);
        const before = parseTrust(shown, first.agent);
        if (!before) throw new ActionError(422, 'no_trust_prompt', 'the trust prompt is not recognized; answer it in the herdr pane');
        if (before.folder !== folder.trim()) throw new ActionError(409, 'folder_mismatch', 'the prompt folder does not match the confirmed folder');
        if (typeof first.cwd === 'string' && first.cwd.trim()) {
          const [cwdReal, promptReal] = await Promise.all([
            fs.realpath(first.cwd).catch(() => path.resolve(first.cwd)),
            fs.realpath(before.folder).catch(() => path.resolve(before.folder)),
          ]);
          if (cwdReal !== promptReal) throw new ActionError(409, 'folder_mismatch', 'the prompt folder does not match the agent workspace');
        }
        const target = before.options.findIndex((o) => o.label === before.accept);
        const from = before.options.findIndex((o) => o.selected);
        if (from !== target) {
          const keys = Array.from({ length: Math.abs(target - from) }, () => (target > from ? 'down' : 'up'));
          await request('agent.send_keys', { target: paneId, keys });
          await sleep(settleMs);
          const after = parseTrust(await visible(paneId, 'visible', 80), first.agent);
          if (after?.options.findIndex((o) => o.selected) !== target) throw new ActionError(409, 'selection', 'the option could not be selected; answer it in the herdr pane');
        }
        if (stale(await info(paneId))) throw new ActionError(409, 'stale', 'the agent changed while the screen was being read');
        if (qid) sameQuestion(qid, await visible(paneId, 'visible', 80));
        consumed.set(paneId, { seq, qid: questionId(shown) });
        await request('agent.send_keys', { target: paneId, keys: ['enter'] });
        return { ok: true, folder: before.folder };
      });
    },

    // Cambia el modo de permisos de Claude/agy/Codex con Shift+Tab. Es un ciclo, asi que se pulsa de uno en uno,
    // se lee el pie especifico del agente tras cada pulsacion y se evita dejar al agente atrapado en 'auto'.
    async setMode({ pane_id: paneId, mode } = {}) {
      if (!allowMode) throw new ActionError(403, 'mode_disabled', 'mode switching is turned off (use --allow-mode)');
      knownPane(paneId);
      if (!MODES.includes(mode)) throw new ActionError(400, 'bad_mode', `mode must be ${MODES.join(', ')}`);
      return withPaneLock(paneId, async () => {
        const ready = async () => {
          const a = await info(paneId);
          if (!MODE_AGENTS.includes(a.agent)) throw new ActionError(422, 'not_claude', 'the mode can only be changed in Claude, Antigravity (agy) and Codex');
          if (a.agent_status === 'blocked') throw new ActionError(409, 'blocked', 'the agent is waiting for an answer: answer it first');
          if (a.agent_status === 'working') throw new ActionError(409, 'working', 'wait until the agent finishes working before switching mode');
          if (!['idle', 'done'].includes(a.agent_status)) throw new ActionError(422, 'not_ready', 'the agent in this pane is not recognized');
          return a.agent;
        };
        const agent = await ready();
        const read = async () => parseMode(await visible(paneId, 'visible', 40), agent);
        const start = await read();
        if (!start) throw new ActionError(422, 'no_mode', 'the mode is not visible on the agent screen');
        if (start === 'bypass') throw new ActionError(409, 'bypass_mode', 'cannot switch mode from bypass permissions via viewer');
        if (start === mode) return { ok: true, mode };
        let current = start;
        const leaveAuto = async () => {
          if (current === 'auto' && mode !== 'auto') {
            await request('agent.send_keys', { target: paneId, keys: ['shift+tab'] }).catch(() => {});
          }
        };
        try {
          for (let i = 0; i < MODES.length + 1; i++) {
            await ready();
            await request('agent.send_keys', { target: paneId, keys: ['shift+tab'] });
            let next = current;
            for (let t = 0; t < 8 && next === current; t++) { await sleep(settleMs); next = await read(); }
            if (!next) throw new ActionError(409, 'mode_lost', 'the mode is no longer visible on the screen');
            current = next;
            if (next === mode) return { ok: true, mode };
            if (next === start) break; // dio la vuelta sin encontrar el modo
          }
          throw new ActionError(422, 'mode_unavailable', `could not reach mode ${mode} (it is not available in this agent)`);
        } catch (err) {
          await leaveAuto();
          throw err;
        }
      });
    },

    // Subcarpetas de una carpeta (solo nombres de carpetas, nunca archivos ni su contenido), para el arbol del
    // selector. Sin ruta, la carpeta personal. Va con el mismo permiso que abrir sesiones.
    async dirs(dirPath, hidden = false) {
      if (!allowLaunch) throw new ActionError(403, 'launch_disabled', 'opening sessions is turned off (use --allow-launch)');
      const raw = dirPath || os.homedir();
      if (!isSafePath(raw)) throw new ActionError(400, 'bad_cwd', 'path must be a one-line absolute path');
      let dir;
      let entries;
      try {
        dir = await fs.realpath(raw);
        if (!isSafePath(dir)) throw new Error('unsafe resolved path');
        entries = await fs.readdir(dir, { withFileTypes: true });
      } catch {
        throw new ActionError(422, 'bad_cwd', 'that folder cannot be read');
      }
      const found = [];
      for (const e of entries) {
        if (!hidden && e.name.startsWith('.')) continue;
        const full = path.join(dir, e.name);
        const target = await fs.realpath(full).catch(() => null);
        if (!target || !isSafePath(target)) continue;
        const isDir = e.isDirectory() || (e.isSymbolicLink() && (await fs.stat(target).then((st) => st.isDirectory(), () => false)));
        if (isDir) found.push({ name: e.name, path: full });
      }
      found.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
      return { path: dir, parent: dir === '/' ? null : path.dirname(dir), home: os.homedir(), dirs: found.slice(0, MAX_DIRS), truncated: found.length > MAX_DIRS };
    },

    // Abre una sesion nueva: pestana en el workspace que ya tiene esa carpeta (o workspace nuevo), espera al
    // prompt del shell, entra en la carpeta solo si aun no esta en ella, comprueba que de verdad esta ahi y solo entonces arranca el agente.
    // Si algo falla despues de crear el panel, se cierra lo creado: nunca queda un agente en otra carpeta.
    async launch({ kind, cwd } = {}) {
      if (!allowLaunch) throw new ActionError(403, 'launch_disabled', 'opening sessions is turned off (use --allow-launch)');
      if (!LAUNCH_KINDS.includes(kind)) throw new ActionError(400, 'bad_kind', `kind must be ${LAUNCH_KINDS.join(', ')}`);
      if (!isSafePath(cwd)) throw new ActionError(400, 'bad_cwd', 'cwd must be a one-line absolute path');
      let dir;
      try {
        dir = await fs.realpath(cwd);
        if (!(await fs.stat(dir)).isDirectory()) throw new Error('no es carpeta');
      } catch {
        throw new ActionError(422, 'bad_cwd', 'that folder does not exist');
      }
      if (!isSafePath(dir)) throw new ActionError(400, 'bad_cwd', 'resolved folder path is not valid');
      if (launching) throw new ActionError(429, 'busy', 'a session is already being opened');
      if (Date.now() - lastLaunch < LAUNCH_GAP_MS) throw new ActionError(429, 'too_fast', 'wait a couple of seconds between sessions');
      launching = true;
      lastLaunch = Date.now();
      let created = null; // { tab_id } o { workspace_id } para deshacer
      try {
        const known = state.view().agents.find((a) => a.cwd === dir && a.workspace_id);
        const res = known
          ? await request('tab.create', { workspace_id: known.workspace_id, cwd: dir, focus: false })
          : await request('workspace.create', { cwd: dir, focus: false });
        const pane = res?.root_pane?.pane_id;
        if (!pane) throw new ActionError(502, 'no_pane', 'herdr did not return the new pane');
        created = known ? { tab_id: res.tab?.tab_id } : { workspace_id: res.workspace?.workspace_id };
        const undo = () => (created.tab_id ? request('tab.close', { tab_id: created.tab_id }) : created.workspace_id ? request('workspace.close', { workspace_id: created.workspace_id }) : Promise.resolve()).catch(() => {});

        try {
          // el shell tarda en arrancar (y a veces te lleva a ~): se espera a que la pantalla deje de cambiar
          let prev = null;
          let still = 0;
          const t0 = Date.now();
          while (still < 2) {
            if (Date.now() - t0 > launchWaitMs) throw new ActionError(504, 'shell_timeout', 'the shell did not start in time');
            await sleep(pollMs);
            const text = String((await request('pane.read', { pane_id: pane, source: 'visible' }))?.read?.text ?? '');
            still = text.trim() && text === prev ? still + 1 : 0;
            prev = text;
          }
          const inDir = async () => {
            const at = (await request('pane.get', { pane_id: pane }))?.pane?.foreground_cwd;
            return typeof at === 'string' && (await fs.realpath(at).catch(() => null)) === dir;
          };
          // Si herdr ya creo el panel en la carpeta no se escribe nada en el PTY, pero se vigila unos segundos: algunos
          // shells (el del perfil de quien probo esto) te llevan a ~ cuando terminan de arrancar. Si se sale de la
          // carpeta, entonces si se manda el cd, se reintenta y se vuelve a comprobar antes de arrancar el agente.
          let ok = await inDir();
          for (let i = 0; i < 24 && ok; i++) {
            await sleep(pollMs);
            ok = await inDir();
          }
          for (let attempt = 0; attempt < 3 && !ok; attempt++) {
            await request('pane.send_text', { pane_id: pane, text: `cd ${shellQuote(dir)}` });
            await request('pane.send_keys', { pane_id: pane, keys: ['enter'] });
            for (let i = 0; i < 12 && !ok; i++) {
              await sleep(pollMs);
              ok = await inDir();
            }
          }
          if (!ok) throw new ActionError(409, 'cwd_mismatch', 'the shell did not enter that folder: the agent was not started');
          await request('agent.start', { name: (dir.split('/').filter(Boolean).pop() || 'sesion').slice(0, 40), kind, pane_id: pane, timeout_ms: 30000 });
        } catch (err) {
          await undo();
          if (err instanceof ActionError) throw err;
          throw new ActionError(502, 'launch_failed', `could not start ${kind}: ${err?.message ?? err}`);
        }
        return { ok: true, pane_id: pane, workspace_id: res.root_pane.workspace_id ?? null, kind, cwd: dir };
      } finally {
        launching = false;
      }
    },

    // Cierra el panel del agente (el proceso termina y se pierde lo que no este guardado). Es el reverso de abrir una
    // sesion y va con el mismo permiso. La confirmacion la pide el visor; aqui solo se comprueba el permiso y que el panel exista.
    async close({ pane_id: paneId } = {}) {
      if (!allowLaunch) throw new ActionError(403, 'launch_disabled', 'opening and closing sessions is turned off (use --allow-launch)');
      knownPane(paneId);
      await request('pane.close', { pane_id: paneId });
      return { ok: true };
    },

    async focus(paneId) {
      if (!allowActions) throw new ActionError(403, 'actions_disabled', 'actions are turned off (use --allow-actions)');
      knownPane(paneId);
      await request('pane.focus', { pane_id: paneId });
      return { ok: true };
    },

    // Lee los modelos disponibles abriendo /model en el agente libre y cierra el selector al terminar.
    async models({ pane_id: paneId } = {}) {
      if (!allowMode) throw new ActionError(403, 'mode_disabled', 'mode switching is turned off (use --allow-mode)');
      knownPane(paneId);
      return withPaneLock(paneId, async () => {
        const a = await info(paneId);
        if (!MODE_AGENTS.includes(a.agent)) throw new ActionError(422, 'not_claude', 'models can only be changed in Claude, Antigravity (agy) and Codex');
        if (a.agent_status === 'blocked') throw new ActionError(409, 'blocked', 'the agent is waiting for an answer: answer it first');
        if (a.agent_status === 'working') throw new ActionError(409, 'busy_agent', 'the agent is working: change the model when it is free');
        if (!['idle', 'done'].includes(a.agent_status)) throw new ActionError(422, 'not_ready', 'the agent in this pane is not recognized');
        const readPicker = async () => {
          const p = parseModelPicker(await visible(paneId, 'visible', 60));
          return p && p.kind === a.agent && p.stage !== 'effort' ? p : null;
        };
        await request('agent.prompt', { target: paneId, text: '/model' });
        let picker = null;
        for (let t = 0; t < 10 && !picker; t++) { await sleep(settleMs); picker = await readPicker(); }
        try {
          if (!picker) throw new ActionError(409, 'no_picker', 'the model selector did not open');
          return { ok: true, models: picker.options.map(({ label, current }) => ({ label, current })), more: picker.more };
        } finally {
          await request('agent.send_keys', { target: paneId, keys: ['esc'] }).catch(() => {});
          for (let t = 0; t < 6; t++) {
            await sleep(settleMs);
            if (!parseModelPicker(await visible(paneId, 'visible', 60).catch(() => ''))) break;
          }
        }
      });
    },

    // Cambia el modelo abriendo /model, navegando con flechas hasta la etiqueta exacta y confirmando solo para esta sesion (Claude/Codex).
    async setModel({ pane_id: paneId, label, confirm_cache: confirmCache = false } = {}) {
      if (!allowMode) throw new ActionError(403, 'mode_disabled', 'mode switching is turned off (use --allow-mode)');
      knownPane(paneId);
      if (typeof label !== 'string' || !label.trim() || label.length > 120 || /[\p{Cc}\p{Zl}\p{Zp}\p{Cf}]/u.test(label)) {
        throw new ActionError(400, 'bad_model', 'model label is not valid');
      }
      const targetLabel = label.trim();
      return withPaneLock(paneId, async () => {
        const a = await info(paneId);
        if (!MODE_AGENTS.includes(a.agent)) throw new ActionError(422, 'not_claude', 'models can only be changed in Claude, Antigravity (agy) and Codex');
        if (a.agent_status === 'blocked') throw new ActionError(409, 'blocked', 'the agent is waiting for an answer: answer it first');
        if (a.agent_status === 'working') throw new ActionError(409, 'busy_agent', 'the agent is working: change the model when it is free');
        if (!['idle', 'done'].includes(a.agent_status)) throw new ActionError(422, 'not_ready', 'the agent in this pane is not recognized');
        const readAnyPicker = async () => {
          const p = parseModelPicker(await visible(paneId, 'visible', 60));
          return p && p.kind === a.agent ? p : null;
        };
        await request('agent.prompt', { target: paneId, text: '/model' });
        let picker = null;
        for (let t = 0; t < 10 && !picker; t++) {
          await sleep(settleMs);
          const p = await readAnyPicker();
          if (p && p.stage !== 'effort') picker = p;
        }
        let closed = false;
        try {
          if (!picker) throw new ActionError(409, 'no_picker', 'the model selector did not open');
          const targetIdx = picker.options.findIndex((o) => o.label === targetLabel);
          if (targetIdx < 0) throw new ActionError(422, 'no_model', 'the agent does not offer that model');
          const fromIdx = picker.options.findIndex((o) => o.selected);
          if (fromIdx !== targetIdx) {
            const keys = Array.from({ length: Math.abs(targetIdx - fromIdx) }, () => (targetIdx > fromIdx ? 'down' : 'up'));
            await request('agent.send_keys', { target: paneId, keys });
            await sleep(settleMs);
            const after = await readAnyPicker();
            if (!after || after.options.findIndex((o) => o.selected) !== targetIdx || after.options[targetIdx]?.label !== targetLabel) {
              throw new ActionError(409, 'picker_lost', 'the model selector changed before confirmation');
            }
          }
          if (a.agent === 'claude') {
            await request('agent.send_keys', { target: paneId, keys: ['s'] });
          } else if (a.agent === 'agy') {
            await request('agent.send_keys', { target: paneId, keys: ['enter'] });
          } else {
            await request('agent.send_keys', { target: paneId, keys: ['enter'] });
            let effort = null;
            for (let t = 0; t < 8 && !effort; t++) {
              await sleep(settleMs);
              const p = await readAnyPicker();
              if (p?.stage === 'effort') effort = p;
            }
            if (!effort) throw new ActionError(409, 'model_failed', 'Codex effort picker did not open');
            await request('agent.send_keys', { target: paneId, keys: ['s'] });
          }
          let warned = false;
          for (let t = 0; t < 14 && !closed; t++) {
            await sleep(settleMs);
            const text = await visible(paneId, 'visible', 60);
            const warn = parseModelSwitchConfirm(text);
            if (warn) {
              if (warned) continue; // ya se contesto: se espera a que desaparezca
              warned = true;
              // el aviso solo se acepta si es del modelo que se pidio y si el usuario ya sabe lo que cuesta
              if (confirmCache && warn.target === targetLabel) {
                const from = warn.options.findIndex((o) => o.selected);
                if (from !== warn.yes) await request('agent.send_keys', { target: paneId, keys: [warn.yes > from ? 'down' : 'up'] });
                await sleep(settleMs);
                const check = parseModelSwitchConfirm(await visible(paneId, 'visible', 60));
                if (check?.options.findIndex((o) => o.selected) !== check?.yes) throw new ActionError(409, 'selection', 'the option could not be selected; answer it in the herdr pane');
                await request('agent.send_keys', { target: paneId, keys: ['enter'] });
              } else {
                // "No, go back" vuelve al selector de /model (Claude no sale al prompt): se cierra tambien, pero
                // solo se pulsa Esc mientras haya un aviso o un selector a la vista; en un prompt vacio abriria el rebobinado
                await request('agent.send_keys', { target: paneId, keys: ['esc'] });
                for (let k = 0; k < 4 && !closed; k++) {
                  await sleep(settleMs);
                  const seen = await visible(paneId, 'visible', 60);
                  if (parseModelSwitchConfirm(seen) || parseModelPicker(seen)) await request('agent.send_keys', { target: paneId, keys: ['esc'] });
                  else closed = true;
                }
                throw new ActionError(409, 'cache_warning', 'this conversation is cached for the current model: switching re-reads the full history');
              }
              continue;
            }
            if (!parseModelPicker(text) || parseModelPicker(text)?.kind !== a.agent) closed = true;
          }
          if (!closed) throw new ActionError(409, 'model_failed', 'the model selector did not close after confirmation');
          return { ok: true, label: targetLabel };
        } finally {
          if (!closed) {
            await request('agent.send_keys', { target: paneId, keys: ['esc'] }).catch(() => {});
            await sleep(settleMs);
            if (await readAnyPicker().catch(() => null)) {
              await request('agent.send_keys', { target: paneId, keys: ['esc'] }).catch(() => {});
            }
          }
        }
      });
    },
  };
}
