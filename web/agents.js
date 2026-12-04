// Dibujo de las criaturas, sus globos, etiquetas y el cuadro de informacion al pasar el raton.
import { STATUS_COLOR, STATUS_LABEL, kindColor, kindLabelColor, isRainbowKind, hslToHex, agentName, tokensLine, TOKEN_COLOR, contextInfo, contextColor, contextLine } from './model.js';
import { font } from './world.js';
import { drawSprite, spritesReady } from './sprites.js';

// Texto multicolor: cada letra un matiz, que va girando despacio. Centrado en x.
function fillRainbow(ctx, text, x, y, time) {
  const widths = [...text].map((ch) => ctx.measureText(ch).width);
  let cx = x - widths.reduce((a, b) => a + b, 0) / 2;
  const align = ctx.textAlign;
  ctx.textAlign = 'left';
  [...text].forEach((ch, i) => {
    ctx.fillStyle = hslToHex((time * 60 + i * 55) % 360, 0.85, 0.62);
    ctx.fillText(ch, cx, y);
    cx += widths[i];
  });
  ctx.textAlign = align;
}

function shade(hex, k) {
  const n = parseInt(hex.slice(1), 16);
  const f = (v) => Math.max(0, Math.min(255, Math.round(v * k)));
  return `rgb(${f(n >> 16)},${f((n >> 8) & 255)},${f(n & 255)})`;
}

// criaturita dibujada por codigo; Pixellab la sustituira en la fase de arte
function drawBlob(ctx, color, x, y, dir, frame, pose) {
  const dark = shade(color, 0.7);
  x = Math.round(x); y = Math.round(y);
  const lift = frame === 0 ? 3 : 0; const lift2 = frame === 2 ? 3 : 0;
  ctx.fillStyle = dark;
  ctx.fillRect(x - 10, y - 5 - lift, 6, 5 + lift);
  ctx.fillRect(x + 4, y - 5 - lift2, 6, 5 + lift2);
  ctx.fillStyle = color;
  ctx.fillRect(x - 14, y - 28, 28, 24);
  ctx.fillRect(x - 10, y - 32, 20, 4);
  const armUp = pose === 'wave' || pose === 'cheer';
  ctx.fillRect(x - 20, armUp ? y - 42 : y - 22, 6, armUp ? 18 : 10);
  ctx.fillRect(x + 14, pose === 'cheer' ? y - 42 : y - 22, 6, pose === 'cheer' ? 18 : 10);
  if (pose === 'type') {
    ctx.fillStyle = dark;
    ctx.fillRect(x - 16, y - 30, 6, 4);
    ctx.fillRect(x + 10, y - 30, 6, 4);
  }
  if (dir !== 'up') {
    ctx.fillStyle = '#1b1b1b';
    const sh = dir === 'left' ? -4 : dir === 'right' ? 4 : 0;
    ctx.fillRect(x - 8 + sh, y - 23, 4, 7);
    ctx.fillRect(x + 4 + sh, y - 23, 4, 7);
  } else {
    ctx.fillStyle = dark;
    ctx.fillRect(x - 14, y - 10, 28, 4);
  }
}

// desfase estable por agente para que no parpadeen ni respiren todos a la vez
function phaseOf(id) {
  let h = 0;
  for (const c of String(id)) h = (h * 31 + c.charCodeAt(0)) % 997;
  return (h / 997) * 4.2;
}

function poseOf(e, time) {
  let dir = e.dir; let frame = 1; let yoff = 0; let pose = 'idle';
  if (e.compact && !e.moving) { dir = 'right'; yoff = Math.floor(time * 9) % 2 ? -3 : 0; }
  else if (e.moving) { frame = [0, 1, 2, 1][Math.floor(e.walk * 8) % 4]; pose = 'walk'; }
  else if (e.status === 'working') { dir = 'up'; yoff = Math.floor(time * 6) % 2; pose = 'type'; }
  else if (e.status === 'blocked') { dir = 'down'; frame = Math.floor(time * 2.5) % 2 ? 0 : 2; pose = 'wave'; }
  else if (e.status === 'done') { dir = 'down'; yoff = e.stateT < 2 ? -Math.abs(Math.sin(time * 6)) * 8 : 0; pose = 'cheer'; }
  else if (e.status === 'unknown') { dir = 'down'; }
  else if (e.poi) {
    dir = e.poi.dir;
    if (e.poi.act === 'play') { pose = 'type'; yoff = Math.floor(time * 8) % 2; }
  }
  return { dir, frame, yoff, pose };
}

function drawAgent(ctx, e, time, hover) {
  const { dir, frame, yoff, pose } = poseOf(e, time);
  const ghost = e.status === 'unknown';
  const x = e.x; const y = e.y;
  const atSpot = !e.moving && (e.status === 'blocked' || e.status === 'done');
  ctx.globalAlpha = e.alpha * (ghost ? 0.45 : 1);

  if (atSpot) {
    const c = STATUS_COLOR[e.status];
    const pulse = 1 + 0.12 * Math.sin(time * 5);
    ctx.strokeStyle = c; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.ellipse(x, y + 3, 34 * pulse, 11 * pulse, 0, 0, Math.PI * 2); ctx.stroke();
  }
  if (hover || e.focused) {
    ctx.strokeStyle = e.focused ? '#e8e8e8' : '#8a8a8a'; ctx.lineWidth = 1;
    ctx.setLineDash([2, 3]);
    ctx.beginPath(); ctx.ellipse(x, y + 3, 26, 9, 0, 0, Math.PI * 2); ctx.stroke();
    ctx.setLineDash([]);
  }
  ctx.fillStyle = 'rgba(0,0,0,0.5)';
  ctx.beginPath(); ctx.ellipse(x, y + 2, 18, 6, 0, 0, Math.PI * 2); ctx.fill();
  if (spritesReady() && !ghost) {
    const shake = pose === 'wave' ? Math.round(Math.sin(time * 28) * 1.5) : 0;
    drawSprite(ctx, e.kind, x, y + yoff, { id: e.id, dir, moving: e.moving, walk: e.walk, time, phase: phaseOf(e.id), shake });
  } else {
    drawBlob(ctx, ghost ? '#b8b8b8' : kindColor(e.kind), x, y + yoff, dir, frame, pose);
  }

  if (atSpot) {
    const bob = Math.sin(time * 5) * 3;
    const c = STATUS_COLOR[e.status];
    ctx.fillStyle = '#101010'; ctx.strokeStyle = c; ctx.lineWidth = 2;
    ctx.fillRect(x - 15, y - 132 + bob, 30, 24); ctx.strokeRect(x - 15, y - 132 + bob, 30, 24);
    ctx.fillStyle = c; ctx.font = font(20);
    ctx.textAlign = 'center';
    ctx.fillText(e.status === 'blocked' ? '!' : '✓', x, y - 130 + bob);
    ctx.textAlign = 'left';
  }
  if (ghost) {
    ctx.fillStyle = '#d0d0d0'; ctx.font = font(18); ctx.textAlign = 'center';
    ctx.fillText('?', x, y - 70 - Math.sin(time * 3) * 3);
    ctx.textAlign = 'left';
  }
  if (!e.moving && e.status === 'idle' && ((!e.poi && e.still > 3) || (e.poi && e.poi.act === 'sit' && e.still > 1.2))) {
    ctx.fillStyle = '#9a9a9a'; ctx.font = font(14);
    ctx.fillText('z', x + 14, y - 62 - (time * 8 % 10));
    ctx.font = font(18);
    ctx.fillText('Z', x + 22, y - 76 - (time * 8 % 10));
  }

  ctx.textAlign = 'center';
  ctx.font = font(12); ctx.fillStyle = '#e6e6e6';
  ctx.fillText(agentName(e), x, y + 20);
  ctx.font = font(11); ctx.fillStyle = STATUS_COLOR[e.status];
  ctx.fillText(STATUS_LABEL[e.status], x, y + 33);
  ctx.font = font(10);
  if (isRainbowKind(e.kind) && !ghost) fillRainbow(ctx, e.kind, x, y + 45, time);
  else { ctx.fillStyle = (!ghost && kindLabelColor(e.kind)) || '#7d7d7d'; ctx.fillText(e.kind, x, y + 45); }
  // barra fina de contexto entre los pies y el nombre (mas abajo pisaba el nombre de la criatura de al lado): solo si se conoce el limite
  const cx = ghost ? null : contextInfo(e.tokens);
  if (cx?.pct !== null && cx) {
    ctx.fillStyle = '#2a2a30'; ctx.fillRect(Math.round(x - 20), y + 13, 40, 3);
    ctx.fillStyle = contextColor(cx.pct); ctx.fillRect(Math.round(x - 20), y + 13, Math.max(1, Math.round(40 * Math.min(1, cx.used / cx.window))), 3);
  }
  ctx.textAlign = 'left';
  ctx.globalAlpha = 1;
}

export function drawCrowd(ctx, crowd, time, hoverId = null) {
  ctx.textBaseline = 'top';
  for (const e of crowd.sorted()) drawAgent(ctx, e, time, e.id === hoverId);
  for (const p of crowd.particles) {
    ctx.fillStyle = p.c; ctx.globalAlpha = Math.min(1, p.life);
    ctx.fillRect(Math.round(p.x), Math.round(p.y), p.s ?? 5, p.s ?? 5);
  }
  ctx.globalAlpha = 1;
}

export function drawTooltip(ctx, e, mouse, width, height) {
  const lines = [
    [e.title || e.tab_label || e.kind, '#f0f0f0'],
    [`${e.kind} · ${STATUS_LABEL[e.status]}`, STATUS_COLOR[e.status]],
  ];
  const tok = tokensLine(e.tokens);
  if (tok) lines.push([tok, TOKEN_COLOR.cache]);
  const ctxLine = contextLine(e.tokens);
  if (ctxLine) lines.push([ctxLine, contextColor(contextInfo(e.tokens).pct)]);
  if (e.cwd) lines.push([e.cwd, '#8a8a8a']);
  ctx.font = font(12);
  const w = Math.min(360, Math.max(...lines.map(([t]) => ctx.measureText(t).width)) + 20);
  const h = lines.length * 17 + 12;
  const x = Math.min(width - w - 8, mouse.x + 16);
  const y = Math.min(height - h - 8, Math.max(8, mouse.y - h - 8));
  ctx.fillStyle = 'rgba(8,8,8,0.92)'; ctx.fillRect(x, y, w, h);
  ctx.strokeStyle = '#4a4a4a'; ctx.lineWidth = 1; ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
  ctx.textBaseline = 'top';
  lines.forEach(([t, c], i) => {
    ctx.fillStyle = c;
    let text = t;
    while (text.length > 4 && ctx.measureText(text).width > w - 20) text = `${text.slice(0, -2)}…`;
    ctx.fillText(text, x + 10, y + 7 + i * 17);
  });
}
