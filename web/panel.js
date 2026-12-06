// Panel tipo terminal que se superpone al mundo al hacer clic en un agente: muestra la pantalla
// y el historial reciente (si el puente se arranco con --allow-read) y, si esta bloqueado en un
// permiso de Claude, los botones para aceptar o rechazar (con --allow-actions).
// El texto de la terminal se pinta siempre con textContent: nunca se interpreta como HTML.
import { STATUS_COLOR, STATUS_LABEL, agentName, tokensLine, contextLine } from './model.js';
import { errorFrom, t } from './i18n.js';
import { renderAnsi } from './ansi.js';

const CSS = `
.hv-panel { position: fixed; left: 50%; bottom: 3vh; transform: translateX(-50%); width: min(1400px, 96vw); height: min(84vh, 880px);
  display: flex; flex-direction: column; background: #0a0a0d; border: 1px solid #3a3a44; border-radius: 6px;
  box-shadow: 0 12px 48px rgba(0,0,0,.65); font: 12px/1.45 "Herdverse Mono", "DejaVu Sans Mono", Menlo, Consolas, monospace; color: #d8d8d8; z-index: 10; }
.hv-panel[hidden] { display: none; }
.hv-panel.hv-big { width: 98vw; height: 96vh; bottom: 2vh; }
.hv-head { display: flex; align-items: center; gap: 10px; padding: 8px 12px; border-bottom: 1px solid #26262e; background: #121218; border-radius: 6px 6px 0 0; }
.hv-dot { width: 10px; height: 10px; border-radius: 50%; flex: none; }
.hv-name { font-weight: bold; color: #f0f0f0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.hv-meta { color: #8a8a94; white-space: nowrap; }
.hv-spacer { flex: 1; }
.hv-x { background: none; border: 0; color: #9a9aa4; font: inherit; font-size: 16px; cursor: pointer; padding: 0 4px; }
.hv-x:hover { color: #fff; }
.hv-big-btn { background: none; border: 0; color: #9a9aa4; font: inherit; font-size: 15px; cursor: pointer; padding: 0 4px; }
.hv-big-btn:hover { color: #fff; }
.hv-term { flex: 1; margin: 0; padding: 10px 12px; overflow: auto; white-space: pre; background: #0a0a0d; }
.hv-tabs { display: flex; gap: 2px; padding: 6px 12px 0; background: #121218; border-bottom: 1px solid #26262e; }
.hv-tab { font: inherit; padding: 4px 12px; border: 1px solid transparent; border-bottom: 0; border-radius: 4px 4px 0 0; background: none; color: #8a8a94; cursor: pointer; }
.hv-tab.on { background: #0a0a0d; border-color: #26262e; color: #f0f0f0; }
.hv-hist { flex: 1; overflow: auto; padding: 10px 12px; background: #0a0a0d; }
.hv-hist[hidden], .hv-term[hidden] { display: none; }
.hv-ev { margin: 0 0 10px; white-space: pre-wrap; word-break: break-word; }
.hv-user { color: #8fd0ff; border-left: 2px solid #3a86ff; padding-left: 8px; }
.hv-asst { color: #d8d8d8; }
.hv-tool { color: #9a9aa4; }
.hv-tool summary { cursor: pointer; }
.hv-tool .hv-name { color: #c8c8d0; font-weight: normal; }
.hv-tool.hv-bad summary { color: #ff8a8a; }
.hv-tool pre { margin: 4px 0 0 14px; color: #8a8a94; white-space: pre-wrap; }
.hv-plan { border: 1px solid #5a4a1a; background: #15120a; color: #f0dca0; padding: 8px 10px; border-radius: 4px; }
.hv-plan b, .hv-todo b { display: block; margin-bottom: 4px; color: #fbbf24; }
.hv-todo { border: 1px solid #26262e; padding: 8px 10px; border-radius: 4px; color: #c8c8d0; }
.hv-todo i { font-style: normal; display: block; }
.hv-input { display: flex; gap: 8px; align-items: center; padding: 8px 12px; border-top: 1px solid #26262e; background: #0e0e13; }
.hv-input[hidden] { display: none; }
.hv-input b { color: #8fd0ff; font-weight: normal; }
.hv-line { flex: 1; font: inherit; color: #f0f0f0; background: #0a0a0d; border: 1px solid #3a3a44; border-radius: 4px; padding: 6px 8px; outline: none; }
.hv-line:focus { border-color: #3a86ff; }
.hv-line:disabled { opacity: .5; }
.hv-modes { display: flex; align-items: center; gap: 4px; padding-right: 8px; margin-right: 4px; border-right: 1px solid #26262e; color: #8a8a94; }
.hv-modes[hidden] { display: none; }
.hv-mode { font: inherit; padding: 3px 9px; border-radius: 4px; border: 1px solid #3a3a44; background: #15151b; color: #b8b8c2; cursor: pointer; }
.hv-mode.on { border-color: #3a86ff; color: #fff; background: #1b2a44; }
.hv-mode.hv-auto.on { border-color: #d98a1a; background: #3a2a10; }
.hv-ctx { margin: 0; padding: 8px 12px; max-height: 42vh; overflow: auto; border-top: 1px solid #26262e; background: #0c0c11; color: #d8d8d8; font: 12px/1.4 "Herdverse Mono", "DejaVu Sans Mono", Menlo, Consolas, monospace; white-space: pre; }
.hv-ctx[hidden] { display: none; }
.hv-models { display: flex; flex-wrap: wrap; align-items: center; gap: 4px; padding: 6px 12px; border-top: 1px solid #26262e; background: #101016; }
.hv-models[hidden] { display: none; }
.hv-model { font: inherit; padding: 3px 9px; border-radius: 4px; border: 1px solid #3a3a44; background: #15151b; color: #d8d8d8; cursor: pointer; }
.hv-model.on { border-color: #3a86ff; color: #fff; background: #1b2a44; }
.hv-model:disabled { opacity: .5; cursor: default; }
.hv-choices { display: flex; flex-wrap: wrap; align-items: center; gap: 4px; max-width: 100%; }
.hv-choices[hidden] { display: none; }
.hv-choice { font: inherit; padding: 3px 9px; border-radius: 4px; border: 1px solid #3a86ff; background: #1b2a44; color: #fff; cursor: pointer; max-width: 28em; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.hv-choice:disabled { opacity: .5; cursor: default; }
.hv-mode:disabled { opacity: .5; cursor: default; }
.hv-trust { border-color: #b8851a; color: #f0d080; }
.hv-foot { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; padding: 8px 12px; border-top: 1px solid #26262e; background: #121218; border-radius: 0 0 6px 6px; min-height: 18px; }
.hv-btn { font: inherit; padding: 5px 12px; border-radius: 4px; border: 1px solid #4a4a56; background: #1c1c24; color: #e8e8e8; cursor: pointer; }
.hv-btn:hover:not(:disabled) { background: #2a2a36; }
.hv-btn:disabled { opacity: .45; cursor: default; }
.hv-yes { border-color: #3d8f5f; color: #8fe0b0; }
.hv-no { border-color: #9a4646; color: #f0a0a0; }
.hv-live { margin-left: 4px; }
.hv-msg { color: #9a9aa4; margin-left: auto; }
.hv-msg.hv-err { color: #ff8a8a; }
`;

export function createPanel({ token, getAgent, getCaps }) {
  const style = document.createElement('style');
  style.textContent = CSS;
  document.head.appendChild(style);

  const root = document.createElement('div');
  root.className = 'hv-panel';
  root.hidden = true;
  const head = document.createElement('div'); head.className = 'hv-head';
  const dot = document.createElement('span'); dot.className = 'hv-dot';
  const name = document.createElement('span'); name.className = 'hv-name';
  const meta = document.createElement('span'); meta.className = 'hv-meta';
  const spacer = document.createElement('span'); spacer.className = 'hv-spacer';
  const x = document.createElement('button'); x.className = 'hv-x'; x.textContent = '✕'; x.title = t('panel.close');
  const grow = document.createElement('button'); grow.className = 'hv-big-btn'; grow.textContent = '⤢'; grow.title = t('panel.enlarge');
  head.append(dot, name, meta, spacer, grow, x);
  const tabs = document.createElement('div'); tabs.className = 'hv-tabs';
  const tabTerm = document.createElement('button'); tabTerm.className = 'hv-tab'; tabTerm.textContent = t('panel.terminal');
  const tabHist = document.createElement('button'); tabHist.className = 'hv-tab'; tabHist.textContent = t('panel.history');
  tabs.append(tabTerm, tabHist);
  const term = document.createElement('pre'); term.className = 'hv-term';
  const hist = document.createElement('div'); hist.className = 'hv-hist'; hist.hidden = true;
  const foot = document.createElement('div'); foot.className = 'hv-foot';
  const yes = button(t('panel.yes'), 'hv-yes');
  const no = button(t('panel.no'), 'hv-no');
  const trustBtn = button(t('panel.trust'), 'hv-trust');
  const go = button(t('panel.go'), '');
  const more = button(t('panel.more'), 'hv-live');
  more.title = t('panel.more.tip');
  const modes = document.createElement('div'); modes.className = 'hv-modes'; modes.hidden = true;
  modes.append(document.createTextNode(t('panel.mode')));
  const MODE_IDS = ['manual', 'accept-edits', 'plan', 'auto'];
  const modeBtns = MODE_IDS.map((id) => {
    const b = button(t(`mode.${id}`), `hv-mode${id === 'auto' ? ' hv-auto' : ''}`); b.title = t(`mode.${id}.tip`); b.dataset.mode = id; modes.append(b); return b;
  });
  const modelBtn = button(t('panel.model'), 'hv-mode'); modelBtn.title = t('panel.model.tip'); modelBtn.hidden = true;
  const ctxBtn = button(t('panel.context'), 'hv-mode'); ctxBtn.title = t('panel.context.tip'); ctxBtn.hidden = true;
  const ctxBox = document.createElement('pre'); ctxBox.className = 'hv-ctx'; ctxBox.hidden = true;
  const modelsBox = document.createElement('div'); modelsBox.className = 'hv-models'; modelsBox.hidden = true;
  const choicesBox = document.createElement('div'); choicesBox.className = 'hv-choices'; choicesBox.hidden = true;
  const closeBtn = button(t('panel.closeAgent'), 'hv-no'); closeBtn.title = t('panel.closeAgent.tip'); closeBtn.hidden = true;
  const msg = document.createElement('span'); msg.className = 'hv-msg';
  foot.append(modes, modelBtn, ctxBtn, choicesBox, yes, no, trustBtn, go, more, closeBtn, msg);
  const inputRow = document.createElement('div'); inputRow.className = 'hv-input'; inputRow.hidden = true;
  const line = document.createElement('input'); line.className = 'hv-line'; line.type = 'text'; line.maxLength = 800; line.autocomplete = 'off'; line.spellcheck = false;
  const sendBtn = button(t('panel.send'), '');
  inputRow.append(Object.assign(document.createElement('b'), { textContent: '>' }), line, sendBtn);
  root.append(head, tabs, term, hist, inputRow, modelsBox, ctxBox, foot);
  document.body.appendChild(root);

  function button(label, cls) {
    const b = document.createElement('button');
    b.className = `hv-btn ${cls}`.trim();
    b.textContent = label;
    return b;
  }

  let current = null;
  let timer = null;
  let question = null; // ultima pregunta leida: el seq enviado es el de lo que el usuario vio
  let busy = false;
  let tab = 'terminal';
  let lastHist = '';
  let lastScreen = ''; // ultimo texto pintado en la terminal (con sus colores): solo se repinta si cambia
  let partial = false; // true cuando herdr solo da la pantalla visible (agente bloqueado)
  let live = true; // false mientras se muestra el historial largo cargado a mano (no se refresca solo)
  let curMode = null; // modo de permisos de Claude, leido del pie de la pantalla

  const api = async (path, { method = 'GET', body } = {}) => {
    const res = await fetch(path, {
      method,
      headers: { 'x-herdverse-token': token, ...(body ? { 'content-type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw Object.assign(new Error(errorFrom(data, res.status)), { code: data.error });
    return data;
  };

  // los mensajes duran unos segundos para que el refresco no los borre antes de leerlos
  let msgUntil = 0;
  const say = (text, err = false) => {
    msg.textContent = text;
    msg.className = `hv-msg${err ? ' hv-err' : ''}`;
    msgUntil = text ? Date.now() + 4000 : 0;
  };

  function setTab(name) {
    tab = name;
    term.hidden = name !== 'terminal';
    hist.hidden = name !== 'history';
    tabTerm.classList.toggle('on', name === 'terminal');
    tabHist.classList.toggle('on', name === 'history');
  }

  function paintTabs() {
    const c = getCaps();
    tabTerm.hidden = !c.read;
    tabHist.hidden = !c.history;
    tabs.hidden = !(c.read && c.history); // con una sola vista no hacen falta pestañas
  }

  // Las pantallas de los agentes tienen lineas de ~190 columnas: partirlas descuadra los marcos y los
  // separadores. Se reduce la letra para que quepa el ancho (hasta 10 px); si aun asi no cabe, hay scroll.
  const CHAR_W = 0.602; // ancho de un caracter de la fuente, en em
  function fitTerm(text) {
    const cols = Math.max(1, ...String(text).split('\n').map((l) => l.length));
    const avail = term.clientWidth - 26;
    const size = Math.min(13, Math.max(10, Math.floor((avail / (cols * CHAR_W)) * 10) / 10));
    term.style.fontSize = `${size}px`;
  }

  const el = (tag, cls, text) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  };

  // Todo con textContent: el contenido de una conversacion nunca se interpreta como HTML.
  function renderHistory(events) {
    const stick = hist.scrollHeight - hist.scrollTop - hist.clientHeight < 40;
    const frag = document.createDocumentFragment();
    if (!events.length) frag.append(el('div', 'hv-ev hv-tool', t('panel.hist.empty')));
    for (const ev of events) {
      if (ev.k === 'user') frag.append(el('div', 'hv-ev hv-user', ev.text));
      else if (ev.k === 'assistant') frag.append(el('div', 'hv-ev hv-asst', ev.text));
      else if (ev.k === 'plan') {
        const d = el('div', 'hv-ev hv-plan'); d.append(el('b', '', t('panel.hist.plan')), document.createTextNode(ev.text)); frag.append(d);
      } else if (ev.k === 'todo') {
        const d = el('div', 'hv-ev hv-todo'); d.append(el('b', '', t('panel.hist.tasks')));
        for (const it of ev.items) d.append(el('i', '', `${it.status === 'completed' ? '☑' : it.status === 'in_progress' ? '◐' : '☐'} ${it.text}`));
        frag.append(d);
      } else if (ev.k === 'tool') {
        const d = el('details', `hv-ev hv-tool${ev.error ? ' hv-bad' : ''}`);
        const sum = el('summary'); sum.append(el('span', 'hv-name', ev.name), document.createTextNode(ev.summary ? `  ${ev.summary}` : ''));
        d.append(sum);
        if (ev.result) d.append(el('pre', '', ev.result));
        frag.append(d);
      }
    }
    hist.replaceChildren(frag);
    if (stick) hist.scrollTop = hist.scrollHeight;
  }

  function paintHead() {
    const a = getAgent(current);
    if (!a) { say(t('panel.gone'), true); return null; }
    dot.style.background = STATUS_COLOR[a.status];
    name.textContent = agentName(a);
    meta.textContent = `${a.kind} · ${STATUS_LABEL[a.status]}${a.cwd ? ` · ${a.cwd}` : ''}${a.tokens ? ` · ${tokensLine(a.tokens)}` : ''}${contextLine(a.tokens) ? ` · ${contextLine(a.tokens)}` : ''}${partial ? ` · ${t('panel.partial')}` : ''}`;
    return a;
  }

  function paintButtons(a) {
    const caps = getCaps();
    // escribir al agente: solo si no esta esperando una respuesta (ahi mandarian los botones)
    const typing = caps.input && a && ['idle', 'working', 'done'].includes(a.status);
    inputRow.hidden = !caps.input;
    line.disabled = !typing || busy;
    sendBtn.disabled = !typing || busy;
    line.placeholder = !a ? '' : typing ? t('panel.type.ok') : t('panel.type.blocked');
    const visibleLive = tab === 'terminal' && live;
    const canAnswer = visibleLive && caps.actions && question?.answerable && a?.status === 'blocked';
    const claudeBlocked = visibleLive && caps.actions && a?.status === 'blocked' && a.kind === 'claude';
    const choices = claudeBlocked && !question?.trust ? question?.choices : null;
    const key = choices ? JSON.stringify(choices) : '';
    if (choicesBox.dataset.key !== key) {
      choicesBox.dataset.key = key;
      choicesBox.replaceChildren(...(choices ?? []).map((c) => {
        const b = button(`${c.n}. ${c.label}`, 'hv-choice'); b.title = c.label; b.dataset.n = c.n; b.dataset.label = c.label;
        b.addEventListener('click', () => act('/actions/choose', { pane_id: current, seq: question.seq, qid: question.qid, n: c.n, label: c.label }, (r) => t('panel.msg.sentLabel', { label: r.sent })));
        return b;
      }));
    }
    choicesBox.hidden = !choices?.length;
    for (const b of choicesBox.children) b.disabled = busy;
    yes.hidden = no.hidden = !claudeBlocked || Boolean(question?.trust) || Boolean(choices?.length);
    const trustBlocked = visibleLive && caps.actions && a?.status === 'blocked' && ['claude', 'codex'].includes(a.kind);
    trustBtn.hidden = !(trustBlocked && question?.trustable && question?.folder);
    trustBtn.disabled = busy;
    // el modo solo se ve (y se cambia) en la vista de terminal en vivo, con el agente libre
    const showModes = visibleLive && caps.mode && ['claude', 'agy', 'codex'].includes(a?.kind) && curMode !== null;
    modes.hidden = !showModes;
    for (const b of modeBtns) {
      b.hidden = a?.kind === 'codex' && !['manual', 'plan'].includes(b.dataset.mode); // Codex solo tiene normal y plan
      b.classList.toggle('on', b.dataset.mode === curMode);
      b.disabled = busy || a?.status === 'blocked' || a?.status === 'working' || curMode === 'bypass';
    }
    // el modelo se cambia desde el /model del propio agente: solo con el agente libre y en la vista de terminal en vivo
    const canModel = visibleLive && caps.mode && ['claude', 'agy', 'codex'].includes(a?.kind) && a?.status !== 'blocked';
    modelBtn.hidden = !canModel;
    modelBtn.disabled = busy || a?.status === 'working';
    if (!canModel || a?.status === 'working') modelsBox.hidden = true;
    for (const b of modelsBox.children) b.disabled = busy;
    closeBtn.hidden = !(caps.launch && a); // cerrar y abrir sesiones comparten permiso (--allow-launch)
    closeBtn.disabled = busy;
    // /context: una linea escrita en el agente (--allow-input), solo con el agente libre y en la vista de terminal
    const canCtx = caps.input && ['claude', 'agy'].includes(a?.kind) && tab === 'terminal' && a?.status !== 'blocked';
    ctxBtn.hidden = !canCtx;
    ctxBtn.disabled = busy || a?.status === 'working';
    if (!canCtx || a?.status === 'working') ctxBox.hidden = true;
    yes.disabled = no.disabled = !canAnswer || busy;
    go.hidden = !caps.actions;
    more.hidden = !caps.read || tab !== 'terminal';
    more.disabled = busy;
    go.disabled = busy;
    if (!yes.hidden) {
      const y = question?.options?.find((o) => o.label === 'Yes');
      const n = question?.options?.find((o) => /^No\b/.test(o.label));
      yes.title = y ? t('panel.option.tip', { n: y.n, label: y.label }) : t('panel.question.unknown');
      no.title = n ? t('panel.option.tip', { n: n.n, label: n.label }) : t('panel.question.unknown');
    }
  }

  async function refresh() {
    if (!current || document.hidden) return; // con la pestana oculta no se pregunta a herdr
    const id = current;
    const a = paintHead();
    let screen = null;
    try {
      if (tab === 'history') {
        const h = await api(`/history?pane=${encodeURIComponent(id)}&limit=200`);
        if (id !== current) return;
        partial = false;
        const key = JSON.stringify(h.events);
        if (key !== lastHist) { lastHist = key; renderHistory(h.events); }
      } else {
        screen = live ? await api(`/screen?pane=${encodeURIComponent(id)}&ansi=1`) : null;
        if (id !== current) return;
        if (screen) partial = Boolean(screen.partial);
        if (screen) curMode = screen.mode ?? null;
        if (screen && lastScreen !== (screen.ansi ?? screen.text)) {
          const stick = term.scrollHeight - term.scrollTop - term.clientHeight < 40;
          lastScreen = screen.ansi ?? screen.text;
          renderAnsi(term, lastScreen);
          fitTerm(screen.text);
          if (stick) term.scrollTop = term.scrollHeight;
        }
      }
      if (Date.now() > msgUntil) say('');
    } catch (err) {
      say(err.message, true);
    }
    // la pregunta solo se consulta y vincula cuando el usuario esta viendo la terminal en vivo
    try {
      question = tab === 'terminal' && live && a?.status === 'blocked' && getCaps().actions ? await api(`/question?pane=${encodeURIComponent(id)}`) : null;
      if (id === current && question?.text && (!screen || screen.text !== question.text)) {
        lastScreen = question.text;
        term.textContent = question.text;
        fitTerm(question.text);
        term.scrollTop = term.scrollHeight;
      }
    } catch (err) {
      question = null;
      say(err.message, true);
    }
    if (id !== current) return;
    paintHead();
    paintButtons(getAgent(id));
    // si esta bloqueado y no se puede contestar desde aqui, se explica por que (en vez de dejar los botones apagados sin mas)
    const cur = getAgent(id);
    if (question && cur?.status === 'blocked' && (cur.kind === 'claude' || (cur.kind === 'codex' && question.trust)) && !question.answerable && !question.choices?.length && Date.now() > msgUntil) {
      say(t(question.trust ? (question.trustable ? 'panel.msg.trustHere' : 'panel.msg.trustPane') : 'panel.msg.unknownQuestion'), true);
      msgUntil = 0;
    }
  }

  async function send(choice) {
    if (!question || busy) return;
    busy = true;
    paintButtons(getAgent(current));
    try {
      const r = await api('/actions/answer', { method: 'POST', body: { pane_id: current, seq: question.seq, qid: question.qid, choice } });
      say(t('panel.msg.sentLabel', { label: r.sent }));
    } catch (err) {
      say(err.message, true);
    }
    busy = false;
    question = null;
    setTimeout(refresh, 400);
  }

  // Claude avisa si la conversacion esta cacheada (cambiar de modelo la relee entera y gasta mas): el puente
  // no acepta ese aviso por su cuenta, se pregunta aqui y se repite el cambio ya con la aceptacion del usuario.
  async function switchModel(label, confirmCache = false) {
    if (busy) return;
    busy = true;
    paintButtons(getAgent(current));
    try {
      const r = await api('/actions/model', { method: 'POST', body: { pane_id: current, label, ...(confirmCache ? { confirm_cache: true } : {}) } });
      say(t('panel.msg.model', { label: r.label ?? label }));
    } catch (err) {
      if (err.code === 'cache_warning' && !confirmCache && window.confirm(t('panel.confirm.cache', { label }))) {
        busy = false;
        return switchModel(label, true);
      }
      say(err.message, true);
    }
    busy = false;
    question = null;
    setTimeout(refresh, 400);
    return undefined;
  }

  async function act(path, body, ok) {
    if (busy) return;
    busy = true;
    paintButtons(getAgent(current));
    try {
      const r = await api(path, { method: 'POST', body });
      say(ok(r));
    } catch (err) {
      say(err.message, true);
    }
    busy = false;
    question = null;
    setTimeout(refresh, 400);
  }
  ctxBtn.addEventListener('click', async () => {
    if (!ctxBox.hidden) { ctxBox.hidden = true; return; }
    if (busy) return;
    busy = true;
    paintButtons(getAgent(current));
    say(t('panel.context.loading'));
    try {
      const r = await api('/actions/context', { method: 'POST', body: { pane_id: current } });
      renderAnsi(ctxBox, r.ansi ?? r.text);
      ctxBox.hidden = false;
      modelsBox.hidden = true;
      say('');
    } catch (err) {
      say(err.message, true);
    }
    busy = false;
    paintButtons(getAgent(current));
  });
  modelBtn.addEventListener('click', async () => {
    if (!modelsBox.hidden) { modelsBox.hidden = true; return; }
    if (busy) return;
    busy = true;
    paintButtons(getAgent(current));
    say(t('panel.model.loading'));
    try {
      const r = await api('/actions/models', { method: 'POST', body: { pane_id: current } });
      modelsBox.replaceChildren(...r.models.map((m) => {
        const b = button(m.label, `hv-model${m.current ? ' on' : ''}`); b.title = m.label;
        b.addEventListener('click', () => {
          modelsBox.hidden = true;
          if (m.current) return;
          if (getAgent(current)?.kind === 'agy' && !window.confirm(t('panel.confirm.agy'))) return;
          say(t('panel.model.setting'));
          switchModel(m.label);
        });
        return b;
      }));
      modelsBox.hidden = false;
      say('');
    } catch (err) {
      say(err.message, true);
    }
    busy = false;
    paintButtons(getAgent(current));
  });
  closeBtn.addEventListener('click', async () => {
    const a = getAgent(current);
    if (!a || busy) return;
    const warn = a.status === 'working' ? t('panel.confirm.closeWorking') : '';
    if (!window.confirm(t('panel.confirm.close', { name: agentName(a), kind: a.kind, cwd: a.cwd || '' }) + warn)) return;
    busy = true;
    paintButtons(a);
    const id = current;
    try {
      await api('/actions/close', { method: 'POST', body: { pane_id: id } });
      busy = false;
      close();
      return;
    } catch (err) {
      say(err.message, true);
    }
    busy = false;
    paintButtons(getAgent(current));
  });
  trustBtn.addEventListener('click', () => {
    if (!question?.trustable || !question.folder) return;
    const safeFolder = String(question.folder).replace(/[\p{Cc}\p{Cf}]/gu, '');
    if (!safeFolder || !window.confirm(t('panel.confirm.trust', { folder: safeFolder, agent: ({ claude: 'Claude', codex: 'Codex' })[getAgent(current)?.kind] ?? '' }))) return;
    act('/actions/trust', { pane_id: current, seq: question.seq, qid: question.qid, folder: question.folder }, (r) => t('panel.msg.trusted', { folder: r.folder || '' }));
  });
  for (const b of modeBtns) {
    b.addEventListener('click', () => {
      const mode = b.dataset.mode;
      if (mode === curMode) return;
      if (mode === 'auto' && !window.confirm(t('panel.confirm.auto'))) return;
      act('/actions/mode', { pane_id: current, mode }, (r) => { curMode = r.mode; return t('panel.msg.mode', { mode: b.textContent }); });
    });
  }

  async function sendLine() {
    const text = line.value.trim();
    if (!text || busy) return;
    busy = true;
    paintButtons(getAgent(current));
    try {
      await api('/actions/prompt', { method: 'POST', body: { pane_id: current, text } });
      line.value = '';
      say(t('panel.msg.sent'));
    } catch (err) {
      say(err.message, true);
    }
    busy = false;
    paintButtons(getAgent(current));
    line.focus();
    setTimeout(refresh, 600);
  }
  sendBtn.addEventListener('click', sendLine);
  line.addEventListener('keydown', (ev) => { if (ev.key === 'Enter' && !ev.isComposing) { ev.preventDefault(); sendLine(); } });
  // las teclas escritas en la linea no deben cerrar el panel (Esc solo sale de la linea)
  line.addEventListener('keydown', (ev) => { if (ev.key === 'Escape') { ev.stopPropagation(); line.blur(); } });

  // El historial largo se pide una sola vez (herdr tiene que desplazar la pantalla del agente para leerlo).
  more.addEventListener('click', async () => {
    if (busy) return;
    if (!live) { live = true; more.textContent = t('panel.more'); refresh(); return; }
    more.disabled = true;
    try {
      const s = await api(`/screen?pane=${encodeURIComponent(current)}&full=1&ansi=1`);
      partial = Boolean(s.partial);
      lastScreen = s.ansi ?? s.text;
      renderAnsi(term, lastScreen);
      fitTerm(s.text);
      term.scrollTop = 0;
      live = false;
      question = null;
      more.textContent = t('panel.live');
    } catch (err) { say(err.message, true); }
    more.disabled = busy;
    paintHead();
    paintButtons(getAgent(current));
  });

  tabTerm.addEventListener('click', () => { setTab('terminal'); refresh(); });
  tabHist.addEventListener('click', () => { setTab('history'); refresh(); });
  yes.addEventListener('click', () => send('yes'));
  no.addEventListener('click', () => send('no'));
  go.addEventListener('click', async () => {
    try { await api('/actions/focus', { method: 'POST', body: { pane_id: current } }); say(t('panel.msg.focus')); } catch (err) { say(err.message, true); }
  });

  function close() {
    root.hidden = true;
    modelsBox.hidden = true;
    ctxBox.hidden = true;
    current = null;
    question = null;
    clearInterval(timer);
    timer = null;
  }
  x.addEventListener('click', close);
  grow.addEventListener('click', () => { root.classList.toggle('hv-big'); fitTerm(term.textContent); });
  window.addEventListener('keydown', (ev) => { if (ev.key === 'Escape' && current) close(); });
  // un clic fuera del panel lo cierra; el lienzo se encarga aparte (un clic en otra criatura cambia de panel)
  document.addEventListener('mousedown', (ev) => {
    if (current && !root.contains(ev.target) && ev.target.tagName !== 'CANVAS') close();
  });

  return {
    isOpen: () => current !== null,
    // devuelve false si no hay permiso de lectura: el visor sigue como antes
    open(id) {
      const c = getCaps();
      if (!(c.read || c.history) || !getAgent(id)) return false;
      current = id;
      question = null;
      lastScreen = ''; term.textContent = t('panel.loading');
      lastHist = '';
      line.value = '';
      hist.replaceChildren();
      live = true; more.textContent = t('panel.more');
      setTab(c.read ? 'terminal' : 'history');
      paintTabs();
      partial = false;
      curMode = null;
      modelsBox.hidden = true;
      ctxBox.hidden = true;
      yes.hidden = no.hidden = go.hidden = trustBtn.hidden = true; modes.hidden = true; // los botones salen cuando se sabe la pregunta
      say('');
      root.hidden = false;
      clearInterval(timer);
      timer = setInterval(refresh, 1500);
      refresh();
      return true;
    },
    close,
  };
}
