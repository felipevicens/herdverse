// Helpers puros del visor: etiquetas, colores y azar con semilla. Sin DOM.
import { t } from './i18n.js';

// Las etiquetas se leen al usarlas, asi siguen el idioma elegido al arrancar el visor.
export const STATUS_LABEL = {
  get working() { return t('status.working'); },
  get blocked() { return t('status.blocked'); },
  get done() { return t('status.done'); },
  get idle() { return t('status.idle'); },
  get unknown() { return t('status.unknown'); },
};

export const STATUS_COLOR = {
  working: '#4da6ff',
  blocked: '#ff5252',
  done: '#5dff9a',
  idle: '#9a9a9a',
  unknown: '#777777',
};

const KIND_COLORS = {
  claude: '#e8836a',
  codex: '#8fd6a0',
  gemini: '#b58cff',
  opencode: '#ffd166',
};

// Color del texto con el tipo de agente (bajo la criatura). agy no lleva uno fijo: se pinta multicolor.
const KIND_LABEL_COLORS = { claude: '#f08c2e', codex: '#4a9bf5' };
export const kindLabelColor = (kind) => (Object.hasOwn(KIND_LABEL_COLORS, kind) ? KIND_LABEL_COLORS[kind] : null);
export const isRainbowKind = (kind) => kind === 'agy';

export function hslToHex(h, s, l) {
  const k = (n) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  const hex = (x) => Math.round(255 * x).toString(16).padStart(2, '0');
  return `#${hex(f(0))}${hex(f(8))}${hex(f(4))}`;
}

// Colores puestos desde la configuracion (tienen prioridad sobre los de abajo).
const colorOverrides = {};
export function setKindColors(map = {}) {
  for (const k of Object.keys(colorOverrides)) delete colorOverrides[k];
  Object.assign(colorOverrides, map);
}
export const hasKindColor = (kind) => Object.hasOwn(colorOverrides, kind);

// Cada tipo de agente conocido tiene su color; los demas reciben uno estable por nombre.
export function kindColor(kind) {
  if (Object.hasOwn(colorOverrides, kind)) return colorOverrides[kind];
  if (Object.hasOwn(KIND_COLORS, kind)) return KIND_COLORS[kind];
  if (!kind || kind === 'unknown') return '#9a9a9a';
  let hash = 0;
  for (const ch of kind) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  return hslToHex(hash % 360, 0.55, 0.65);
}

export function truncate(text, max) {
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

// Nombre visible bajo la criatura: tarea o pestana si se conocen; si no, el tipo de agente.
// herdr numera las pestanas sin nombre ("1", "2"), y eso no dice nada: se ignora.
export function agentName(agent) {
  const tab = /^\d+$/.test(agent.tab_label ?? '') ? null : agent.tab_label;
  const raw = agent.title || tab;
  return raw ? truncate(raw, 16) : agent.kind;
}

export function createRng(seed) {
  let a = seed | 0;
  return () => {
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Tokens compactos: 850, 4.2k, 87k, 1.30M
export function fmtTokens(n) {
  const v = Math.max(0, Math.round(n ?? 0));
  if (v < 1000) return String(v);
  if (v < 10000) return `${(v / 1000).toFixed(1)}k`;
  if (v < 1e6) return `${Math.round(v / 1000)}k`;
  return `${(v / 1e6).toFixed(2)}M`;
}

export const TOKEN_COLOR = { up: '#7ad7ff', down: '#ffd166', cache: '#b58cff' };

// Contexto del agente (lo que lleva enviado el modelo): { used, window, pct } o null. Sin limite conocido no hay porcentaje.
export function contextInfo(tokens) {
  const c = tokens?.context;
  if (!c?.used) return null;
  const pct = c.window ? Math.min(999, Math.round((c.used / c.window) * 100)) : null;
  return { used: c.used, window: c.window ?? null, pct, model: c.model ?? null };
}
export const contextColor = (pct) => (pct === null ? '#9a9aa4' : pct < 60 ? '#7ad7a0' : pct < 85 ? '#ffd166' : '#ff6b6b');
export function contextLine(tokens) {
  const c = contextInfo(tokens);
  if (!c) return null;
  return c.pct === null ? `ctx ${fmtTokens(c.used)}` : `ctx ${fmtTokens(c.used)}/${fmtTokens(c.window)} · ${c.pct}%`;
}

// "↑1.2k ↓87k ◇4.30M" o null si no hay datos
export function tokensLine(t) {
  return t ? `↑${fmtTokens(t.up)} ↓${fmtTokens(t.down)} ◇${fmtTokens(t.cache)}` : null;
}
