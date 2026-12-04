// Cabecera con los recuentos por estado y avisos de conexion.
import { STATUS_COLOR, STATUS_LABEL } from './model.js';
import { W, H } from './layout.js';
import { font } from './world.js';
import { t } from './i18n.js';

export function drawHud(ctx, view, crowd) {
  const counts = view?.counts ?? { working: 0, blocked: 0, done: 0, idle: 0, unknown: 0 };
  const total = view?.agents?.length ?? 0;
  const statuses = ['working', 'blocked', 'done', 'idle'];
  if (counts.unknown > 0) statuses.push('unknown');

  ctx.textBaseline = 'middle';
  ctx.font = font(15);
  const title = `herdverse · ${total} ${t(total === 1 ? 'hud.agent' : 'hud.agents')}`;
  const segs = statuses.map((s) => ({ s, t: `● ${counts[s]} ${STATUS_LABEL[s]}` }));
  const tags = [];
  if (view?.source === 'demo') tags.push(t('hud.demo'));
  if (view?.anonymized) tags.push(t('hud.anon'));
  const pages = crowd.layout.pages;
  const urgent = crowd.hiddenBlocked > 0;
  if (crowd.hiddenAgents > 0) tags.push(t(urgent ? 'hud.hidden.blocked' : 'hud.hidden', { n: crowd.hiddenAgents, b: crowd.hiddenBlocked }));
  // paginador: ‹ 1/2 ›  (con el raton o con las flechas del teclado)
  const pageLabel = pages > 1 ? `${crowd.layout.page + 1}/${pages}` : null;

  let end = 62 + ctx.measureText(title).width + 24;
  for (const g of segs) end += ctx.measureText(g.t).width + 18;
  ctx.font = font(12);
  for (const t of tags) end += ctx.measureText(t).width + 26;
  const PW = 24;
  const labelW = pageLabel ? ctx.measureText(pageLabel).width + 16 : 0;
  if (pageLabel) end += PW * 2 + labelW + 12;
  const boxW = Math.ceil(end - 18 + 20 - 24);

  ctx.fillStyle = 'rgba(0,0,0,0.8)';
  ctx.fillRect(24, 24, boxW, 46);
  ctx.strokeStyle = '#3a3a3a'; ctx.lineWidth = 1; ctx.strokeRect(24.5, 24.5, boxW - 1, 45);
  ctx.font = font(15);
  ctx.fillStyle = '#e8836a'; ctx.fillText('♪', 38, 47);
  ctx.fillStyle = '#e6e6e6'; ctx.fillText(title, 62, 47);
  let x = 62 + ctx.measureText(title).width + 24;
  for (const g of segs) {
    ctx.fillStyle = STATUS_COLOR[g.s];
    ctx.fillText(g.t, x, 47);
    x += ctx.measureText(g.t).width + 18;
  }
  ctx.font = font(12);
  for (const t of tags) {
    const w = ctx.measureText(t).width + 14;
    const hot = urgent && t === tags[tags.length - 1] && crowd.hiddenAgents > 0;
    ctx.strokeStyle = hot ? '#ff6b6b' : '#555'; ctx.strokeRect(x + 0.5, 35.5, w, 22);
    ctx.fillStyle = hot ? '#ff6b6b' : '#b0b0b0'; ctx.fillText(t, x + 7, 47);
    x += w + 12;
  }
  crowd.pagerHit = null;
  if (pageLabel) {
    const pill = (px, w, label, color) => {
      ctx.strokeStyle = '#555'; ctx.strokeRect(px + 0.5, 35.5, w, 22);
      ctx.fillStyle = color; ctx.textAlign = 'center'; ctx.fillText(label, px + w / 2 + 0.5, 47); ctx.textAlign = 'left';
    };
    const col = urgent ? '#ff6b6b' : '#b0b0b0';
    pill(x, PW, '‹', col); pill(x + PW + 4, labelW, pageLabel, col); pill(x + PW + labelW + 8, PW, '›', col);
    crowd.pagerHit = { prev: { x, y: 35, w: PW + 1, h: 23 }, next: { x: x + PW + labelW + 8, y: 35, w: PW + 1, h: 23 } };
  }
  ctx.textBaseline = 'top';
  ctx.font = font(12);
  ctx.fillStyle = '#6a6a6a';
  ctx.fillText(t(pages > 1 ? 'hud.hint.pages' : 'hud.hint'), 24, H - 22);
}

const OVERLAY = {
  'no-token': () => [t('overlay.no-token'), t('overlay.no-token.hint')],
  connecting: () => [t('overlay.connecting')],
  lost: () => [t('overlay.lost'), t('overlay.lost.hint')],
  empty: () => [t('overlay.empty')],
};

export function drawOverlay(ctx, kind) {
  const lines = OVERLAY[kind]?.();
  if (!lines) return;
  ctx.fillStyle = 'rgba(0,0,0,0.55)'; ctx.fillRect(0, 0, W, H);
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  lines.forEach((t, i) => {
    ctx.font = font(i === 0 ? 22 : 14);
    ctx.fillStyle = i === 0 ? '#f0f0f0' : '#a0a0a0';
    ctx.fillText(t, W / 2, H / 2 - 14 + i * 30);
  });
  ctx.textAlign = 'left'; ctx.textBaseline = 'top';
}
