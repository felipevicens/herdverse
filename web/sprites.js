// Sprites de las criaturas (Pixellab, 64x64) y su animacion por codigo: rebote al andar,
// patas alternas, respiracion y parpadeo. Si un sprite no carga, agents.js dibuja el blob de reserva.
import { kindColor, hasKindColor } from './model.js';
import { applyAccessory, applyEyes, lookFor } from './accessories.js';

export const SIZE = 64;
// Con escala no entera algunos pixeles salen de 1 px y otros de 2; se redondea todo para evitar costuras.
let scale = 1.6;
export function setScale(v) { if (v > 0.5 && v <= 4) scale = v; }
// fila del sprite donde empiezan las patas; por encima es el cuerpo
export const LEG_Y = 44;
const SHEETS = { down: 'rot-south', up: 'rot-north', left: 'rot-west', right: 'rot-east' };
const BASE = 'sprites/claude/';
// matiz del sprite original (naranja); las demas especies se recolorean a partir de el
const SOURCE_HUE = 20;

export function hexToHue(hex) {
  const n = parseInt(hex.slice(1), 16);
  const r = (n >> 16) / 255; const g = ((n >> 8) & 255) / 255; const b = (n & 255) / 255;
  const max = Math.max(r, g, b); const min = Math.min(r, g, b);
  if (max === min) return 0;
  const d = max - min;
  let h;
  if (max === r) h = ((g - b) / d) % 6;
  else if (max === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  return Math.round((h * 60 + 360) % 360);
}

function rgbToHsl(r, g, b) {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b); const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h;
  if (max === r) h = ((g - b) / d) % 6;
  else if (max === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  return [(h * 60 + 360) % 360, s, l];
}

function hslToRgb(h, s, l) {
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = l - c / 2;
  const [r, g, b] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
  return [Math.round((r + m) * 255), Math.round((g + m) * 255), Math.round((b + m) * 255)];
}

// Cambia el matiz del cuerpo (saturado y claro). El contorno y los ojos, oscuros, no se tocan.
export function retintPixels(data, hue) {
  const out = new Uint8ClampedArray(data);
  const delta = hue - SOURCE_HUE;
  for (let i = 0; i < out.length; i += 4) {
    if (out[i + 3] === 0) continue;
    const [h, s, l] = rgbToHsl(out[i], out[i + 1], out[i + 2]);
    if (s < 0.35 || l < 0.25) continue;
    const [r, g, b] = hslToRgb((h + delta + 360) % 360, s, l);
    out[i] = r; out[i + 1] = g; out[i + 2] = b;
  }
  return out;
}

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`no carga ${src}`));
    img.src = src;
  });
}

let originals = null;
const tinted = new Map();

export async function loadSprites() {
  const entries = Object.entries({ ...SHEETS, blink: 'rot-south-blink' });
  const imgs = await Promise.all(entries.map(([, f]) => loadImage(`${BASE}${f}.png`)));
  originals = Object.fromEntries(entries.map(([k], i) => [k, imgs[i]]));
}

export function spritesReady() { return originals !== null; }

// Un juego de sprites por aspecto (color, accesorio, ojos). Sin color de agente, la especie decide
// y Claude es el original sin recolorear. Un color fijado en species.<tipo> gana sobre el del agente.
function spriteSet(kind, id) {
  const look = lookFor(id, kind);
  const fixed = hasKindColor(kind);
  const hue = fixed || look.hue === null
    ? (kind === 'claude' && !fixed ? null : hexToHue(kindColor(kind)))
    : look.hue;
  const acc = look.accessory;
  const eyes = look.eyes;
  const key = `${hue}|${acc}|${eyes}`;
  if (tinted.has(key)) return tinted.get(key);
  const set = {};
  for (const [k, img] of Object.entries(originals)) {
    const c = document.createElement('canvas');
    c.width = SIZE; c.height = SIZE;
    const cx = c.getContext('2d');
    cx.drawImage(img, 0, 0);
    const d = cx.getImageData(0, 0, SIZE, SIZE);
    let data = hue === null ? d.data : retintPixels(d.data, hue);
    if (k === 'down') data = applyEyes(data, eyes);
    data = applyAccessory(data, k === 'blink' ? 'down' : k, acc);
    d.data.set(data);
    cx.putImageData(d, 0, 0);
    set[k] = c;
  }
  tinted.set(key, set);
  return set;
}

// Dibuja la criatura con los pies en (x, y). walkPhase solo cuenta si va andando;
// blink solo se ve de frente (de espaldas y de perfil no hay ojos que cerrar).
export function drawSprite(ctx, kind, x, y, { id, dir, moving, walk, time, phase, shake = 0 }) {
  const set = spriteSet(kind, id);
  const sheet = set[dir] ?? set.down;
  const blinking = dir === 'down' && !moving && (time + phase) % 4.2 < 0.15;
  const img = blinking ? set.blink : sheet;
  const s = scale;
  ctx.imageSmoothingEnabled = false;

  // rebote y squash al andar; al reposo una respiracion lenta de 1 px
  let lift = 0; let squash = 0; let legL = 0; let legR = 0;
  if (moving) {
    const t = walk * 8;
    lift = Math.abs(Math.sin(t * Math.PI / 2)) * 2;
    squash = Math.cos(t * Math.PI) * 0.5;
    const step = Math.sin(t * Math.PI / 2 * 1);
    legL = step > 0 ? 2 : 0;
    legR = step > 0 ? 0 : 2;
  } else {
    squash = Math.sin(time * 2 + phase) * 0.5;
  }
  const bodyH = LEG_Y;
  const half = SIZE / 2;
  const legH = SIZE - bodyH;
  const sq = Math.round(squash);
  // los pies del sprite estan en la fila 50
  const dx = Math.round(x - half * s + shake);
  const top = Math.round(y - 50 * s - lift * s);
  const width = Math.round(SIZE * s);
  const mid = dx + Math.round(half * s);
  const split = Math.round(top + bodyH * s);
  ctx.drawImage(img, 0, 0, SIZE, bodyH, dx, top + sq, width, split - top - sq);
  const legTop = (lift2) => split - Math.round(lift2 * s);
  const legBottom = Math.round(top + SIZE * s);
  ctx.drawImage(img, 0, bodyH, half, legH, dx, legTop(legL), mid - dx, legBottom - split);
  ctx.drawImage(img, half, bodyH, half, legH, mid, legTop(legR), dx + width - mid, legBottom - split);
}
