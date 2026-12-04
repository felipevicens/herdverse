// Boton "+ Sesion" y su ventanita: abre una sesion nueva de Claude, Codex o agy en una carpeta (con --allow-launch).
// La ruta se escribe a mano (las carpetas de los agentes que ya ves salen como sugerencia). Todo texto va con textContent.
import { errorFrom, t } from './i18n.js';

const CSS = `
.hv-launch-btn { position: fixed; left: 12px; bottom: 12px; z-index: 9; font: 12px "Herdverse Mono", "DejaVu Sans Mono", Menlo, Consolas, monospace;
  padding: 6px 12px; border-radius: 4px; border: 1px solid #3a86ff; background: #1b2a44; color: #fff; cursor: pointer; }
.hv-launch-btn[hidden], .hv-launch[hidden] { display: none; }
.hv-launch { position: fixed; left: 12px; bottom: 52px; z-index: 11; width: min(620px, 94vw); max-height: 90vh; overflow: auto; padding: 12px; display: flex; flex-direction: column; gap: 8px;
  background: #0a0a0d; border: 1px solid #3a3a44; border-radius: 6px; box-shadow: 0 12px 48px rgba(0,0,0,.65); color: #d8d8d8;
  font: 12px/1.45 "Herdverse Mono", "DejaVu Sans Mono", Menlo, Consolas, monospace; }
.hv-launch label { color: #9a9aa4; }
.hv-launch input, .hv-launch select { font: inherit; padding: 5px 8px; border-radius: 4px; border: 1px solid #3a3a44; background: #15151b; color: #e8e8e8; }
.hv-launch .row { display: flex; gap: 8px; align-items: center; }
.hv-launch .row input { flex: 1; }
.hv-launch button.go { font: inherit; padding: 5px 12px; border-radius: 4px; border: 1px solid #3d8f5f; background: #1c1c24; color: #8fe0b0; cursor: pointer; }
.hv-launch button:disabled { opacity: .5; cursor: default; }
.hv-tree { max-height: 38vh; overflow: auto; border: 1px solid #26262e; border-radius: 4px; background: #0e0e13; padding: 4px 0; }
.hv-tree .n { display: flex; align-items: center; gap: 4px; padding: 1px 8px; cursor: pointer; white-space: nowrap; }
.hv-tree .n:hover { background: #1b1b24; }
.hv-tree .n.sel { background: #1b2a44; color: #fff; }
.hv-tree .c { width: 1.2em; text-align: center; color: #8a8a94; flex: none; }
.hv-tree .kids { padding-left: 1.2em; }
.hv-tree .note { padding: 1px 8px 1px 2.4em; color: #8a8a94; }
.hv-launch .chips { display: flex; flex-wrap: wrap; gap: 4px; }
.hv-launch .chip { font: inherit; padding: 1px 8px; border-radius: 10px; border: 1px solid #3a3a44; background: #15151b; color: #b8b8c2; cursor: pointer; max-width: 22em; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.hv-launch .opt { color: #9a9aa4; display: flex; align-items: center; gap: 6px; }
.hv-launch .msg { color: #9a9aa4; min-height: 1.4em; }
.hv-launch .msg.err { color: #ff8a8a; }
`;
const KINDS = [['claude', 'Claude'], ['codex', 'Codex'], ['agy', 'agy (Antigravity)']];

export function createLauncher({ token, getView, getCaps }) {
  const style = document.createElement('style');
  style.textContent = CSS;
  document.head.appendChild(style);

  const btn = document.createElement('button');
  btn.className = 'hv-launch-btn'; btn.textContent = t('launch.button'); btn.title = t('launch.tip'); btn.hidden = true;
  const box = document.createElement('div'); box.className = 'hv-launch'; box.hidden = true;
  const kind = document.createElement('select');
  for (const [v, l] of KINDS) kind.append(new Option(l, v));
  const dir = document.createElement('input'); dir.placeholder = t('launch.placeholder'); dir.spellcheck = false;
  const chips = document.createElement('div'); chips.className = 'chips';
  const tree = document.createElement('div'); tree.className = 'hv-tree';
  const hiddenBox = document.createElement('input'); hiddenBox.type = 'checkbox';
  const optLabel = document.createElement('label'); optLabel.className = 'opt'; optLabel.append(hiddenBox, document.createTextNode(t('launch.hidden')));
  const go = document.createElement('button'); go.className = 'go'; go.textContent = t('launch.open');
  const msg = document.createElement('div'); msg.className = 'msg';
  const l1 = document.createElement('label'); l1.textContent = t('launch.agent');
  const l2 = document.createElement('label'); l2.textContent = t('launch.folder');
  const r1 = document.createElement('div'); r1.className = 'row'; r1.append(kind);
  const r2 = document.createElement('div'); r2.className = 'row'; r2.append(dir, go);
  const l3 = document.createElement('label'); l3.textContent = t('launch.recent');
  box.append(l1, r1, l2, r2, l3, chips, tree, optLabel, msg);
  document.body.append(btn, box);

  let busy = false;
  const say = (t, err = false) => { msg.textContent = t; msg.classList.toggle('err', err); };
  const choose = (p) => { dir.value = p; for (const n of tree.querySelectorAll('.n')) n.classList.toggle('sel', n.dataset.path === p); };
  const suggestions = () => {
    const seen = [...new Set((getView()?.agents ?? []).map((a) => a.cwd).filter(Boolean))];
    l3.hidden = chips.hidden = !seen.length;
    chips.replaceChildren(...seen.map((c) => {
      const b = document.createElement('button'); b.className = 'chip'; b.textContent = c; b.title = c;
      b.addEventListener('click', () => choose(c));
      return b;
    }));
  };

  // Arbol de carpetas: cada nivel se pide al puente al abrirlo (solo nombres de carpetas).
  const getDirs = async (p) => {
    const q = new URLSearchParams({ ...(p ? { path: p } : {}), ...(hiddenBox.checked ? { hidden: '1' } : {}) });
    const res = await fetch(`/dirs?${q}`, { headers: { 'x-herdverse-token': token } });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(errorFrom(data, res.status));
    return data;
  };
  function node(name, p, open = false) {
    const wrap = document.createElement('div');
    const row = document.createElement('div'); row.className = 'n'; row.dataset.path = p;
    const caret = document.createElement('span'); caret.className = 'c'; caret.textContent = '▸';
    const label = document.createElement('span'); label.textContent = name;
    row.append(caret, label);
    const kids = document.createElement('div'); kids.className = 'kids'; kids.hidden = true;
    wrap.append(row, kids);
    let loaded = false;
    async function toggle(force) {
      const show = force ?? kids.hidden;
      kids.hidden = !show;
      caret.textContent = show ? '▾' : '▸';
      if (show && !loaded) {
        loaded = true;
        try {
          const r = await getDirs(p);
          if (!r.dirs.length) { const n = document.createElement('div'); n.className = 'note'; n.textContent = t('launch.empty'); kids.append(n); }
          for (const d of r.dirs) kids.append(node(d.name, d.path));
          if (r.truncated) { const n = document.createElement('div'); n.className = 'note'; n.textContent = t('launch.more'); kids.append(n); }
        } catch (err) { loaded = false; const n = document.createElement('div'); n.className = 'note'; n.textContent = err.message; kids.replaceChildren(n); }
      }
    }
    caret.addEventListener('click', (ev) => { ev.stopPropagation(); toggle(); });
    row.addEventListener('click', () => choose(p));
    row.addEventListener('dblclick', () => toggle());
    if (open) toggle(true);
    return wrap;
  }
  async function loadTree() {
    tree.replaceChildren();
    try {
      const r = await getDirs(null);
      tree.append(node('~', r.path, true));
    } catch (err) { const n = document.createElement('div'); n.className = 'note'; n.textContent = err.message; tree.append(n); }
  }
  hiddenBox.addEventListener('change', loadTree);

  btn.addEventListener('click', () => { box.hidden = !box.hidden; if (!box.hidden) { suggestions(); dir.focus(); if (!tree.firstChild) loadTree(); } });
  document.addEventListener('mousedown', (ev) => { if (!box.hidden && !box.contains(ev.target) && ev.target !== btn) box.hidden = true; });
  window.addEventListener('keydown', (ev) => { if (ev.key === 'Escape' && !box.hidden) box.hidden = true; });

  async function open() {
    const cwd = dir.value.trim();
    if (busy || !cwd) return;
    busy = true; go.disabled = true; say(t('launch.opening'));
    try {
      const res = await fetch('/actions/launch', {
        method: 'POST',
        headers: { 'x-herdverse-token': token, 'content-type': 'application/json' },
        body: JSON.stringify({ kind: kind.value, cwd }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(errorFrom(data, res.status));
      say(t('launch.opened', { cwd: data.cwd }));
    } catch (err) {
      say(err.message, true);
    }
    busy = false; go.disabled = false;
  }
  go.addEventListener('click', open);
  dir.addEventListener('keydown', (ev) => { if (ev.key === 'Enter' && !ev.isComposing) { ev.preventDefault(); open(); } });

  return { sync() { btn.hidden = !getCaps().launch; if (btn.hidden) box.hidden = true; } };
}
