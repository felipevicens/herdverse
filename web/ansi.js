// Pinta el texto con colores ANSI (SGR) que da herdr con format=ansi, para que el panel conserve los colores de la terminal.
// Solo se interpretan colores y estilos; cualquier otra secuencia se descarta. Todo va con textContent y los colores
// salen de numeros ya validados: lo que escriba un agente nunca se interpreta como HTML ni como CSS.
const DEFAULT_FG = '#d8d8d8';
const DEFAULT_BG = '#0a0a0d';

// Los 16 primeros colores los pone el tema de cada terminal; aqui, una paleta oscura legible (tipo VS Code).
const BASE = ['#1e1e1e', '#cd3131', '#0dbc79', '#e5e510', '#2472c8', '#bc3fbc', '#11a8cd', '#cccccc',
  '#666666', '#f14c4c', '#23d18b', '#f5f543', '#3b8eea', '#d670d6', '#29b8db', '#ffffff'];

export function color256(n) {
  if (n < 16) return BASE[n];
  if (n < 232) {
    const c = n - 16;
    const lvl = (v) => (v === 0 ? 0 : 55 + v * 40);
    return `rgb(${lvl(Math.floor(c / 36))},${lvl(Math.floor(c / 6) % 6)},${lvl(c % 6)})`;
  }
  const g = 8 + (n - 232) * 10;
  return `rgb(${g},${g},${g})`;
}

const byte = (v) => Math.max(0, Math.min(255, Number(v) || 0));

// Quita todas las secuencias de escape (colores, cursor, titulos) y deja el texto plano.
export function stripAnsi(text) {
  return String(text ?? '')
    .replace(/\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g, '')
    .replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, '')
    .replace(/\x1b[@-Z\\-_]/g, '');
}

function applySgr(st, params) {
  const p = params.length ? params : [0];
  for (let i = 0; i < p.length; i++) {
    const c = p[i];
    if (c === 0) { st.fg = null; st.bg = null; st.bold = st.dim = st.italic = st.underline = st.inverse = false; }
    else if (c === 1) st.bold = true;
    else if (c === 2) st.dim = true;
    else if (c === 3) st.italic = true;
    else if (c === 4) st.underline = true;
    else if (c === 7) st.inverse = true;
    else if (c === 22) st.bold = st.dim = false;
    else if (c === 23) st.italic = false;
    else if (c === 24) st.underline = false;
    else if (c === 27) st.inverse = false;
    else if (c >= 30 && c <= 37) st.fg = BASE[c - 30];
    else if (c === 39) st.fg = null;
    else if (c >= 40 && c <= 47) st.bg = BASE[c - 40];
    else if (c === 49) st.bg = null;
    else if (c >= 90 && c <= 97) st.fg = BASE[c - 90 + 8];
    else if (c >= 100 && c <= 107) st.bg = BASE[c - 100 + 8];
    else if (c === 38 || c === 48) {
      const key = c === 38 ? 'fg' : 'bg';
      if (p[i + 1] === 5) { st[key] = color256(byte(p[i + 2])); i += 2; }
      else if (p[i + 1] === 2) { st[key] = `rgb(${byte(p[i + 2])},${byte(p[i + 3])},${byte(p[i + 4])})`; i += 4; }
    }
  }
}

// Devuelve las lineas como listas de tramos { text, fg, bg, bold, dim, italic, underline } ya resueltos (inverso aplicado).
export function parseAnsi(text) {
  const st = { fg: null, bg: null, bold: false, dim: false, italic: false, underline: false, inverse: false };
  const lines = [[]];
  const push = (chunk) => {
    if (!chunk) return;
    const inv = st.inverse;
    lines.at(-1).push({
      text: chunk,
      fg: inv ? (st.bg ?? DEFAULT_BG) : st.fg,
      bg: inv ? (st.fg ?? DEFAULT_FG) : st.bg,
      bold: st.bold, dim: st.dim, italic: st.italic, underline: st.underline,
    });
  };
  const re = /\x1b\[([0-?]*)[ -/]*([@-~])|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)|\x1b[@-Z\\-_]|\r|\n/g;
  let last = 0;
  let m;
  const src = String(text ?? '');
  while ((m = re.exec(src))) {
    push(src.slice(last, m.index));
    last = re.lastIndex;
    if (m[0] === '\n') lines.push([]);
    else if (m[2] === 'm') applySgr(st, m[1] ? m[1].split(/[;:]/).map((n) => (n === '' ? 0 : Number(n))) : []);
  }
  push(src.slice(last));
  return lines;
}

// Rellena `container` con los tramos de color. Los tramos sin estilo van como texto suelto.
export function renderAnsi(container, text) {
  const frag = document.createDocumentFragment();
  const lines = parseAnsi(text);
  lines.forEach((runs, i) => {
    for (const r of runs) {
      if (!r.fg && !r.bg && !r.bold && !r.dim && !r.italic && !r.underline) { frag.append(document.createTextNode(r.text)); continue; }
      const s = document.createElement('span');
      s.textContent = r.text;
      if (r.fg) s.style.color = r.fg;
      if (r.bg) s.style.backgroundColor = r.bg;
      if (r.bold) s.style.fontWeight = 'bold';
      if (r.dim) s.style.opacity = '0.6';
      if (r.italic) s.style.fontStyle = 'italic';
      if (r.underline) s.style.textDecoration = 'underline';
      frag.append(s);
    }
    if (i < lines.length - 1) frag.append(document.createTextNode('\n'));
  });
  container.replaceChildren(frag);
}
