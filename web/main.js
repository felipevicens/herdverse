// Arranque del visor: se conecta al puente por SSE y pinta el mundo.
// Parametros de la URL: token (obligatorio), look=agent|species, bg=still|slow|full, cell=8, seed=7, scale=1.6 (tamano de las criaturas)
import { Crowd } from './crowd.js';
import { createWorld } from './world.js';
import { drawCrowd, drawTooltip } from './agents.js';
import { drawHud, drawOverlay } from './hud.js';
import { createRng } from './model.js';
import { W, H } from './layout.js';
import { loadSprites, setScale } from './sprites.js';
import { createPanel } from './panel.js';
import { createLauncher } from './launcher.js';
import { agentName, setKindColors } from './model.js';
import { configureSpecies, configureLook } from './accessories.js';
import { pickLang, setLang, t } from './i18n.js';
import { Q } from './quality.js';

if (window.top !== window.self) throw new Error('herdverse cannot run inside a frame');

const params = new URLSearchParams(location.search);
const hashParams = new URLSearchParams(location.hash.startsWith('#') ? location.hash.slice(1) : '');
let token = hashParams.get('token') || params.get('token') || null;
const bootCode = params.get('code');
if (token || bootCode) {
  params.delete('token');
  params.delete('code');
  hashParams.delete('token');
  const qs = params.toString();
  const hs = hashParams.toString();
  history.replaceState(null, '', `${location.pathname}${qs ? `?${qs}` : ''}${hs ? `#${hs}` : ''}`);
}
if (!token && bootCode) {
  try {
    const res = await fetch('/auth/exchange', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ code: bootCode }),
    });
    if (res.ok) token = (await res.json()).token ?? null;
  } catch { /* codigo caducado o ya usado */ }
}
if (token) {
  try { sessionStorage.setItem('hv-token', token); } catch { /* sin storage */ }
} else {
  try { token = sessionStorage.getItem('hv-token'); } catch { /* sin storage */ }
}
const canvas = document.getElementById('c');
canvas.width = Math.ceil(W * Q);
canvas.height = Math.ceil(H * Q);
const ctx = canvas.getContext('2d');

// El fondo se pre-renderiza una sola vez con fillText: la fuente tiene que estar cargada antes,
// o quedaria dibujado con la de reserva. Si no carga, se sigue con las de reserva.
try {
  await document.fonts.load('12px "Herdverse Mono"', '✓●♪↑↓·…#*+.:~');
} catch {
  /* sin la fuente empaquetada se usan las del sistema */
}

// Sin los sprites (archivo ausente o bloqueado) se sigue con las criaturas dibujadas por codigo.
// Configuracion del puente (archivo herdverse.json); los parametros de la URL mandan sobre ella.
let cfg = { view: {}, species: {} };
if (token) {
  try {
    const res = await fetch('/config', { headers: { 'x-herdverse-token': token } });
    if (res.ok) cfg = { ...cfg, ...(await res.json()) };
  } catch { /* sin configuracion se usan los valores por defecto */ }
}
// idioma: ?lang, configuracion y, si no, el del navegador (que sigue el del sistema); el respaldo es el ingles
document.documentElement.lang = setLang(pickLang(params.get('lang'), cfg.lang, navigator.languages ?? navigator.language));
configureSpecies(cfg.species);
configureLook(params.get('look') || cfg.view?.look);
setKindColors(Object.fromEntries(Object.entries(cfg.species ?? {}).filter(([, s]) => s.color).map(([k, s]) => [k, s.color])));
setScale(Number(params.get('scale')) || cfg.view?.scale || 1.6);
try { await loadSprites(); } catch { /* respaldo: blob */ }

const rawCell = params.has('cell') && params.get('cell') !== '' ? Number(params.get('cell')) : NaN;
const world = createWorld({
  cell: Number.isFinite(rawCell) ? Math.min(32, Math.max(4, Math.round(rawCell))) : (cfg.view?.cell || 8),
  bg: params.get('bg') || cfg.view?.bg || 'slow',
  seed: Number(params.get('seed')) || cfg.view?.seed || 7,
});
const crowd = new Crowd({ rng: createRng(Number(params.get('seed')) || cfg.view?.seed || 7) });

let view = null;
const caps = () => view?.caps ?? { read: false, actions: false, input: false, mode: false, history: false, launch: false };
const panel = createPanel({ token, getAgent: (id) => view?.agents.find((a) => a.id === id) ?? null, getCaps: caps });
const launcher = createLauncher({ token, getView: () => view, getCaps: caps });

// Avisos: el titulo de la pestana cuenta los bloqueados y, si el usuario lo permitio, sale una
// notificacion cuando un agente nuevo se bloquea.
const blockedBefore = new Set();
function announce(v) {
  const blocked = v.agents.filter((a) => a.status === 'blocked');
  document.title = blocked.length ? `(${blocked.length}) herdverse` : 'herdverse';
  for (const a of blocked) {
    if (!blockedBefore.has(a.id) && 'Notification' in window && Notification.permission === 'granted' && document.hidden) {
      new Notification(t('notify.title', { name: agentName(a) }), { body: t('notify.body', { kind: a.kind }) });
    }
  }
  blockedBefore.clear();
  for (const a of blocked) blockedBefore.add(a.id);
}
let conn = token ? 'connecting' : 'no-token';
let mouse = null;
let hoverId = null;

if (token) {
  const connectEvents = async () => {
    try {
      const res = await fetch('/events', { headers: { 'x-herdverse-token': token } });
      if (!res.ok || !res.body) throw new Error('sse');
      const reader = res.body.getReader();
      const dec = new TextDecoder();
      let buf = '';
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        let idx;
        while ((idx = buf.indexOf('\n\n')) >= 0) {
          const block = buf.slice(0, idx);
          buf = buf.slice(idx + 2);
          const data = block.split('\n').find((l) => l.startsWith('data: '));
          if (!data) continue;
          view = JSON.parse(data.slice(6));
          announce(view);
          launcher.sync();
          crowd.sync(view);
          conn = 'live';
        }
      }
    } catch { /* reconexion automatica */ }
    conn = 'lost';
    setTimeout(connectEvents, 1500);
  };
  connectEvents();
}

canvas.addEventListener('mousemove', (ev) => {
  const r = canvas.getBoundingClientRect();
  mouse = { x: ((ev.clientX - r.left) * W) / r.width, y: ((ev.clientY - r.top) * H) / r.height };
  hoverId = crowd.entityAt(mouse.x, mouse.y)?.id ?? null;
  canvas.style.cursor = hoverId && (caps().read || caps().history) ? 'pointer' : 'default';
});
const inPill = (r, p) => r && p && p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h;
window.addEventListener('keydown', (ev) => {
  if (ev.altKey || ev.ctrlKey || ev.metaKey || panel.isOpen()) return;
  if (/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName ?? '')) return;
  if (ev.key === 'ArrowRight' && crowd.turnPage(1)) { hoverId = null; ev.preventDefault(); }
  else if (ev.key === 'ArrowLeft' && crowd.turnPage(-1)) { hoverId = null; ev.preventDefault(); }
});
canvas.addEventListener('click', () => {
  const hit = crowd.pagerHit;
  if (mouse && hit && (inPill(hit.prev, mouse) || inPill(hit.next, mouse))) {
    crowd.turnPage(inPill(hit.next, mouse) ? 1 : -1);
    hoverId = null;
    return;
  }
  // la primera interaccion es el momento de pedir permiso para avisar (los navegadores lo exigen)
  if ('Notification' in window && Notification.permission === 'default') Notification.requestPermission();
  const e = mouse && crowd.entityAt(mouse.x, mouse.y);
  if (e) panel.open(e.id);
  else if (panel.isOpen()) panel.close();
});
canvas.addEventListener('mouseleave', () => { mouse = null; hoverId = null; });

let last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  const time = now / 1000;
  crowd.update(dt);
  ctx.setTransform(Q, 0, 0, Q, 0, 0);

  world.drawBackground(ctx, time);
  for (const room of crowd.layout.rooms) world.drawRoom(ctx, room, crowd, time);
  drawCrowd(ctx, crowd, time, hoverId);
  drawHud(ctx, view, crowd);
  if (hoverId && mouse) {
    const e = crowd.entities.get(hoverId);
    if (e) drawTooltip(ctx, e, mouse, W, H);
  }
  if (conn !== 'live') drawOverlay(ctx, conn);
  else if (view && view.workspaces.length === 0) drawOverlay(ctx, 'empty');
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// para las pruebas automaticas y la depuracion
window.__herdverse = { crowd, view: () => view, conn: () => conn };
