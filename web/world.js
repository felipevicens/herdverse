// El mundo: fondo ASCII punteado y animado en capas, y las salas con sus escritorios y su lounge.
// Todo se pre-renderiza una vez; por fotograma solo se desplazan las capas.
import {
  W, H, ROOM_BOTTOM, LOUNGE_TOP, LOUNGE_H, binSpot, deskPosition, doorPosition,
} from './layout.js';
import { createRng, fmtTokens, TOKEN_COLOR } from './model.js';
import { Q } from './quality.js';

// "Herdverse Mono" es la fuente empaquetada en web/fonts (DejaVu Sans Mono recortada);
// las demas solo entran si no cargara, para que el aspecto no dependa de cada maquina.
export const FONT_FAMILY = '"Herdverse Mono", "DejaVu Sans Mono", Menlo, Consolas, monospace';
export const font = (px) => `${px}px ${FONT_FAMILY}`;

const BG_COLOR = '#161616';
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((v) => (v + 0.5) / 16);
const RAMP = ' .,:;+*#';
const MOON = { x: W * 0.80, y: H * 0.17, r: 66 };
const STAR_COLORS = [[255, 255, 255], [255, 255, 255], [255, 255, 255], [255, 209, 102], [122, 215, 255], [255, 122, 182], [181, 140, 255], [93, 255, 154]];
const RIDGE_P = [7, 9, 12];
const RIDGE_SPEED = [2, 4, 7];

function hash(x, y) {
  let h = Math.imul(x, 374761393) + Math.imul(y, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}

// ruido periodico en x: una capa de ancho W enlaza consigo misma sin costuras
function vnoiseP(x, y, P) {
  const xi = Math.floor(x); const yi = Math.floor(y); const xf = x - xi; const yf = y - yi;
  const s = (t) => t * t * (3 - 2 * t);
  const x0 = ((xi % P) + P) % P; const x1 = (x0 + 1) % P;
  const a = hash(x0, yi); const b = hash(x1, yi); const c = hash(x0, yi + 1); const d = hash(x1, yi + 1);
  const u = s(xf); const v = s(yf);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

const BG_SPEEDS = Object.assign(Object.create(null), { still: 0, slow: 1, full: 3 });

export function createWorld({ cell = 8, bg = 'slow', seed = 7 } = {}) {
  const safeCell = Number.isFinite(cell) ? Math.min(32, Math.max(4, Math.round(cell))) : 8;
  const rng = createRng(seed);
  const rr = (a, b) => a + rng() * (b - a);
  const CH = Math.max(1, Math.round(safeCell * 1.25));
  const COLS = Math.ceil(W / safeCell);
  const ROWS = Math.ceil(H / CH);
  const speed = Object.hasOwn(BG_SPEEDS, bg) ? BG_SPEEDS[bg] : 1;
  cell = safeCell;

  function newLayer() {
    const c = document.createElement('canvas');
    c.width = Math.ceil(W * Q); c.height = Math.ceil(H * Q);
    const g = c.getContext('2d');
    g.scale(Q, Q);
    g.font = font(cell + 2);
    g.textBaseline = 'top';
    return { c, g };
  }
  function putCell(g, r, c, b) {
    if (b <= BAYER[(r % 4) * 4 + (c % 4)] * 0.85) return;
    const idx = Math.min(RAMP.length - 1, Math.floor(b * RAMP.length * 1.5));
    if (idx === 0) return;
    g.fillStyle = `rgba(232,232,232,${0.3 + Math.min(b, 1) * 0.7})`;
    g.fillText(RAMP[idx], c * cell, r * CH);
  }

  const sky = newLayer();
  sky.g.fillStyle = BG_COLOR; sky.g.fillRect(0, 0, W, H);
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      const x = c * cell; const y = r * CH;
      let b = Math.max(0, 0.14 * (1 - (y / H) * 1.5));
      const d = Math.hypot(x - MOON.x, y - MOON.y);
      if (d < MOON.r) b = Math.max(b, 0.95 - d / 400);
      putCell(sky.g, r, c, b);
    }
  }

  const ridges = RIDGE_P.map((P, l) => {
    const L = newLayer();
    for (let c = 0; c < COLS; c++) {
      const x = c * cell;
      const top = H * (0.47 + l * 0.04) - vnoiseP((x * P) / W, l * 7, P) * (105 - l * 20);
      L.g.fillStyle = BG_COLOR;
      L.g.fillRect(x, Math.floor(top), cell, H - Math.floor(top));
      for (let r = Math.floor(top / CH); r < ROWS; r++) {
        const depth = r * CH - top;
        if (depth > 18) break;
        if (depth > -CH) putCell(L.g, r, c, 0.85 - l * 0.12 - Math.max(0, depth) * 0.03);
      }
    }
    return L;
  });

  const ground = newLayer();
  for (let r = Math.floor((H * 0.80) / CH); r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) putCell(ground.g, r, c, 0.12 + vnoiseP((c * cell * 91) / W, (r * CH) / 14, 91) * 0.38);
  }

  const stars = [];
  while (stars.length < 70) {
    const x = rr(10, W - 10); const y = rr(8, H * 0.34);
    if (Math.hypot(x - MOON.x, y - MOON.y) > 110) {
      stars.push({ x, y, ph: rr(0, 6.28), sp: rr(0.8, 2.2), col: STAR_COLORS[Math.floor(rng() * STAR_COLORS.length)] });
    }
  }
  const halo = [];
  for (let i = 0; i < 120; i++) {
    const ang = rr(0, 6.28); const rad = rr(MOON.r + 8, MOON.r + 34);
    halo.push({ x: MOON.x + Math.cos(ang) * rad, y: MOON.y + Math.sin(ang) * rad, ph: rr(0, 6.28) });
  }
  const clouds = [];
  for (let i = 0; i < 5; i++) {
    const wc = Math.floor(rr(14, 26)); const hc = Math.floor(rr(3, 5)); const cells = [];
    for (let r = 0; r < hc; r++) {
      for (let c = 0; c < wc; c++) {
        const ex = (c - wc / 2) / (wc / 2); const ey = (r - hc / 2) / (hc / 2);
        if (ex * ex + ey * ey < 1 - rng() * 0.35) cells.push({ dx: c * cell, dy: r * CH, ch: '~-=~'[Math.floor(rng() * 4)] });
      }
    }
    clouds.push({ x0: rr(0, W), y: rr(90, 235), sp: rr(5, 14), cells });
  }

  function drawBackground(ctx, time) {
    const t = speed === 0 ? 0 : time;
    ctx.drawImage(sky.c, 0, 0, W, H);
    ctx.font = font(cell + 4);
    ctx.textBaseline = 'top';
    for (const s of stars) {
      const v = 0.5 + 0.5 * Math.sin(t * s.sp + s.ph);
      const ch = v > 0.8 ? '*' : v > 0.5 ? '+' : v > 0.25 ? '.' : '';
      if (!ch) continue;
      ctx.fillStyle = `rgba(${s.col[0]},${s.col[1]},${s.col[2]},${0.3 + 0.65 * v})`;
      ctx.fillText(ch, s.x, s.y);
    }
    for (const h of halo) {
      ctx.fillStyle = `rgba(232,232,232,${0.1 + 0.22 * (0.5 + 0.5 * Math.sin(t * 0.8 + h.ph))})`;
      ctx.fillText('.', h.x, h.y);
    }
    ctx.fillStyle = 'rgba(232,232,232,0.2)';
    for (const cl of clouds) {
      const x0 = ((cl.x0 + t * cl.sp * speed) % (W + 400)) - 200;
      for (const k of cl.cells) ctx.fillText(k.ch, x0 + k.dx, cl.y + k.dy);
    }
    ridges.forEach((L, i) => {
      const ox = -((t * RIDGE_SPEED[i] * speed) % W);
      ctx.drawImage(L.c, ox, 0, W, H); ctx.drawImage(L.c, ox + W, 0, W, H);
    });
    const gx = -((t * 12 * speed) % W);
    ctx.drawImage(ground.c, gx, 0, W, H); ctx.drawImage(ground.c, gx + W, 0, W, H);
  }

  // lounge pre-renderizado por ancho de sala (alfombra, sofa, recreativa, cafetera, planta)
  const loungeCache = new Map();
  function loungeArt(w) {
    if (loungeCache.has(w)) return loungeCache.get(w);
    const c = document.createElement('canvas');
    c.width = Math.ceil(w * Q); c.height = Math.ceil(LOUNGE_H * Q);
    const g = c.getContext('2d');
    g.scale(Q, Q);
    g.font = font(11); g.textBaseline = 'top';
    const cx = w / 2; const cy = 66; const rx = Math.min(105, w * 0.28); const ry = 30;
    for (let gy = cy - ry; gy <= cy + ry; gy += 9) {
      for (let gx = Math.round(cx - rx); gx <= cx + rx; gx += 7) {
        const e = ((gx - cx) / rx) ** 2 + ((gy - cy) / ry) ** 2;
        if (e > 1) continue;
        g.fillStyle = e > 0.78 ? 'rgba(210,210,210,0.8)' : 'rgba(210,210,210,0.42)';
        g.fillText(e > 0.78 ? '+' : ((gx + gy) % 2 ? '.' : ':'), gx, gy);
      }
    }
    g.fillStyle = '#3d3d44'; g.fillRect(24, 22, 92, 30);
    g.fillStyle = '#50505a'; g.fillRect(24, 36, 92, 18);
    g.fillStyle = '#2f2f36'; g.fillRect(18, 28, 10, 28); g.fillRect(112, 28, 10, 28);
    g.fillStyle = '#6a6a76'; g.fillRect(24, 22, 92, 3);
    g.fillStyle = '#61616c'; g.fillRect(70, 38, 2, 14);
    const bx = w - 130;
    g.fillStyle = '#35353c'; g.fillRect(bx, 10, 26, 44);
    g.fillStyle = '#55555f'; g.fillRect(bx, 10, 26, 3);
    g.fillStyle = '#25252b'; g.fillRect(bx + 3, 14, 20, 16); g.fillRect(bx + 3, 34, 20, 8);
    g.fillStyle = '#9a9a9a'; g.fillRect(bx + 7, 37, 3, 3); g.fillRect(bx + 15, 37, 3, 3);
    const kx = w - 80;
    g.fillStyle = '#4a4a4a'; g.fillRect(kx, 14, 26, 40);
    g.fillStyle = '#6a6a6a'; g.fillRect(kx, 14, 26, 3);
    g.fillStyle = '#2a2a2a'; g.fillRect(kx + 4, 20, 18, 12);
    g.fillStyle = '#1b1b1b'; g.fillRect(kx + 8, 38, 10, 12);
    g.fillStyle = '#d9d9d9'; g.fillRect(kx + 10, 44, 6, 6);
    const px = w - 42;
    g.fillStyle = '#4a4a4a'; g.fillRect(px, 44, 16, 12);
    g.fillStyle = '#5f7f66'; g.fillRect(px + 2, 30, 4, 16); g.fillRect(px + 8, 24, 4, 22); g.fillRect(px + 12, 32, 4, 14);
    g.fillStyle = '#7a9a80'; g.fillRect(px + 8, 24, 4, 4);
    loungeCache.set(w, c);
    return c;
  }

  function drawLoungeLive(ctx, room, crowd, time) {
    const arcade = crowd.poiOccupant(room.id, 'arcade');
    const coffee = crowd.poiOccupant(room.id, 'coffee');
    const ax = room.x + room.w - 130 + 3; const ay = LOUNGE_TOP + 14;
    if (arcade && !arcade.moving) {
      ctx.fillStyle = `hsl(${(time * 180) % 360},90%,55%)`;
      ctx.fillRect(ax, ay, 20, 16);
      ctx.fillStyle = '#101010';
      ctx.fillRect(ax + 3 + (Math.floor(time * 7) % 12), ay + 5, 4, 4);
    } else {
      ctx.fillStyle = Math.floor(time) % 2 ? '#2a3a55' : '#25252b';
      ctx.fillRect(ax, ay, 20, 16);
    }
    // papelera: se sacude cuando cae un papel y los deja asomando unos segundos
    const bin = binSpot(room);
    const since = crowd.clock - (crowd.binHit.get(room.id) ?? -99);
    const shake = since < 0.25 ? (Math.floor(since * 40) % 2 ? 1 : -1) : 0;
    const bt = bin.top;
    if (since < 6) {
      ctx.fillStyle = '#f4f1e6';
      ctx.fillRect(bin.x - 6 + shake, bt - 5, 5, 4); ctx.fillRect(bin.x + 1 + shake, bt - 6, 5, 5);
      ctx.fillStyle = '#cfcab8'; ctx.fillRect(bin.x - 3 + shake, bt - 3, 4, 2);
    }
    ctx.fillStyle = '#4a4a52'; ctx.fillRect(bin.x - 8 + shake, bt, 16, 20);
    ctx.fillStyle = '#3a3a42'; ctx.fillRect(bin.x - 5 + shake, bt + 3, 2, 14); ctx.fillRect(bin.x - 1 + shake, bt + 3, 2, 14); ctx.fillRect(bin.x + 3 + shake, bt + 3, 2, 14);
    ctx.fillStyle = '#6a6a76'; ctx.fillRect(bin.x - 10 + shake, bt - 2, 20, 3);
    if (coffee && !coffee.moving) {
      ctx.font = font(12);
      for (let k = 0; k < 3; k++) {
        const rise = (time * 14 + k * 8) % 22;
        ctx.fillStyle = `rgba(220,220,220,${0.6 * (1 - rise / 22)})`;
        ctx.fillText('~', room.x + room.w - 80 + 9 + Math.sin(time * 3 + k) * 3, LOUNGE_TOP + 8 - rise);
      }
    }
  }

  function drawDesk(ctx, room, slot, crowd, time) {
    const { x, y } = deskPosition(room, slot);
    const occ = crowd.deskOccupant(room.id, slot);
    ctx.fillStyle = '#3a3a3a'; ctx.fillRect(x - 32, y, 64, 8);
    ctx.fillStyle = '#555'; ctx.fillRect(x - 32, y, 64, 2);
    ctx.fillStyle = '#222'; ctx.fillRect(x - 19, y - 28, 38, 24);
    ctx.strokeStyle = '#777'; ctx.lineWidth = 1; ctx.strokeRect(x - 19.5, y - 28.5, 39, 25);
    ctx.fillStyle = '#2d2d2d'; ctx.fillRect(x - 3, y - 4, 6, 4);
    const there = occ && !occ.moving;
    if (there && occ.status === 'working') {
      ctx.fillStyle = `rgba(77,166,255,${0.78 + 0.22 * Math.sin(time * 9 + slot)})`;
      ctx.fillRect(x - 16, y - 25, 32, 18);
      ctx.fillStyle = 'rgba(255,255,255,0.55)';
      for (let k = 0; k < 4; k++) ctx.fillRect(x - 13, y - 22 + k * 4, 8 + ((k * 7 + Math.floor(time * 3)) % 14), 2);
    } else if (there && occ.status === 'blocked') {
      ctx.fillStyle = 'rgba(255,82,82,0.55)'; ctx.fillRect(x - 16, y - 25, 32, 18);
    } else {
      ctx.fillStyle = '#1b1b1b'; ctx.fillRect(x - 16, y - 25, 32, 18);
    }
  }

  function drawRoom(ctx, room, crowd, time) {
    ctx.fillStyle = 'rgba(14,14,14,0.93)';
    ctx.fillRect(room.x, room.y, room.w, room.h);
    ctx.setLineDash([3, 5]);
    ctx.strokeStyle = '#6e6e6e';
    ctx.lineWidth = 2;
    ctx.strokeRect(room.x, room.y, room.w, room.h);
    ctx.setLineDash([]);
    const door = doorPosition(room);
    ctx.fillStyle = '#2c2c2c'; ctx.fillRect(door.x - 16, ROOM_BOTTOM - 2, 32, 5);
    for (let s = 0; s < room.capacity; s++) drawDesk(ctx, room, s, crowd, time);
    ctx.drawImage(loungeArt(room.w), room.x, LOUNGE_TOP, room.w, LOUNGE_H);
    drawLoungeLive(ctx, room, crowd, time);

    const inRoom = [...crowd.entities.values()].filter((e) => e.roomId === room.id && !e.leaving);
    const parts = [{ t: room.label, f: font(14), c: '#d8d8d8' }, { t: `· ${inRoom.length}`, f: font(12), c: '#8a8a8a' }];
    // total de tokens de la sala (solo si hay datos): ↑ entrada ↓ salida ◇ lectura de cache
    const sum = inRoom.reduce((t, e) => (e.tokens ? { up: t.up + e.tokens.up, down: t.down + e.tokens.down, cache: t.cache + e.tokens.cache } : t), { up: 0, down: 0, cache: 0 });
    if (inRoom.some((e) => e.tokens)) {
      parts.push({ t: `↑${fmtTokens(sum.up)}`, f: font(12), c: TOKEN_COLOR.up });
      parts.push({ t: `↓${fmtTokens(sum.down)}`, f: font(12), c: TOKEN_COLOR.down });
      parts.push({ t: `◇${fmtTokens(sum.cache)}`, f: font(12), c: TOKEN_COLOR.cache });
    }
    // la cabecera tiene que caber en la sala: primero se quitan los tokens (de la lectura de cache hacia atras),
    // y si aun asi no cabe, el nombre se recorta con puntos suspensivos
    const fit = room.w - 22;
    const measure = () => {
      let sum = 10;
      for (const p of parts) { ctx.font = p.f; p.w = ctx.measureText(p.t).width; sum += p.w + 8; }
      return sum;
    };
    let w = measure();
    while (w > fit && parts.length > 2) { parts.pop(); w = measure(); }
    const name = parts[0];
    while (w > fit && name.t.length > 1) { name.t = `${name.t.slice(0, -2)}…`; w = measure(); }
    ctx.fillStyle = BG_COLOR;
    ctx.fillRect(room.x + 14, room.y - 7, w, 22);
    ctx.textBaseline = 'middle';
    let tx = room.x + 24;
    for (const p of parts) { ctx.font = p.f; ctx.fillStyle = p.c; ctx.fillText(p.t, tx, room.y + 4); tx += p.w + 8; }
    ctx.textBaseline = 'top';
  }

  return { drawBackground, drawRoom };
}
