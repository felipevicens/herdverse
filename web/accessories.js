// Accesorios de las criaturas, dibujados a mano pixel a pixel sobre el sprite de 64x64.
// Se componen una vez al cargar (sprites.js), asi siguen el rebote y las patas del cuerpo.
// Las coordenadas son del sprite de Pixellab; este archivo no depende del navegador.
export const SIZE = 64;
const INK = [2, 1, 1, 255];

function hex(c) {
  const n = parseInt(c.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255, 255];
}

// capa vacia con operaciones de dibujo; `dir` decide el espejo del lado este/oeste
function makeLayer() {
  const px = new Map();
  const put = (x, y, c) => {
    if (x < 0 || y < 0 || x >= SIZE || y >= SIZE) return;
    px.set(y * SIZE + x, typeof c === 'string' ? hex(c) : c);
  };
  const rect = (x, y, w, h, c) => { for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) put(x + i, y + j, c); };
  const span = (y, x0, x1, c) => { for (let x = x0; x <= x1; x++) put(x, y, typeof c === 'function' ? c(x) : c); };
  // contorno oscuro de 1 px alrededor de lo dibujado (solo donde no hay nada dibujado)
  const outline = () => {
    const add = [];
    for (const k of px.keys()) {
      const x = k % SIZE; const y = (k / SIZE) | 0;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = x + dx; const ny = y + dy;
        if (nx >= 0 && ny >= 0 && nx < SIZE && ny < SIZE && !px.has(ny * SIZE + nx)) add.push([nx, ny]);
      }
    }
    for (const [x, y] of add) put(x, y, INK);
  };
  return { px, put, rect, span, outline };
}

// borde del cuerpo por direccion: cima, extremos x del cuerpo, cara (hacia donde mira) y fila de ojos
const BODY = {
  down: { top: 22, x0: 17, x1: 46, eyes: [28, 34] },
  up: { top: 21, x0: 17, x1: 46, eyes: null },
  right: { top: 19, x0: 23, x1: 42, eyes: [23, 30] },
  left: { top: 19, x0: 21, x1: 40, eyes: [23, 30] },
};

const G = { blue: '#4285f4', red: '#ea4335', yellow: '#fbbc05', green: '#34a853' };
const GOOGLE = [G.blue, G.red, G.yellow, G.green];

// ---- gorro con helice, multicolor como el logo de Google ----
function cap(L, dir) {
  const b = BODY[dir];
  const w = b.x1 - b.x0 + 1;
  const inset = [0, 0, 1, 3, 5, 8];
  const colorAt = (x) => GOOGLE[Math.min(3, Math.floor(((x - b.x0) / w) * 4))];
  inset.forEach((ins, i) => L.span(b.top - i, b.x0 + ins, b.x1 - ins, colorAt));
  // cinta del borde, un tono mas oscuro
  L.span(b.top, b.x0, b.x1, (x) => { const c = hex(colorAt(x)); return [c[0] * 0.75, c[1] * 0.75, c[2] * 0.75, 255].map(Math.round); });
  const cx = Math.round((b.x0 + b.x1) / 2);
  L.rect(cx - 1, b.top - 7, 3, 2, G.yellow);
  L.span(b.top - 8, cx - 6, cx - 1, G.red);
  L.span(b.top - 8, cx + 1, cx + 6, G.blue);
  L.put(cx, b.top - 8, G.yellow);
  L.outline();
}

// ---- gafas de sol ----
function sunglasses(L, dir) {
  const lens = '#15151f'; const glint = '#6b7fb0';
  if (dir === 'down') {
    for (const x0 of [21, 35]) {
      L.rect(x0, 28, 8, 6, lens);
      L.put(x0 + 1, 29, glint); L.put(x0 + 2, 29, glint); L.put(x0 + 1, 30, glint);
    }
    L.span(29, 29, 34, INK);
    L.span(29, 17, 20, INK); L.span(29, 43, 46, INK);
    L.outline();
  } else if (dir === 'up') {
    L.span(29, 16, 19, INK); L.span(29, 44, 47, INK);
  } else {
    const east = dir === 'right';
    const f = (x) => (east ? x : 63 - x);
    L.rect(Math.min(f(35), f(41)), 24, 7, 6, lens);
    L.put(f(36), 25, glint); L.put(f(37), 25, glint);
    for (let x = 27; x <= 34; x++) L.put(f(x), 26, INK);
    L.outline();
  }
}

// ---- bufanda de rayas con cola ----
function scarf(L, dir, rowSpans) {
  const a = '#2a9d8f'; const c = '#f4efe1'; const dark = '#1f7a6f';
  const stripe = (x) => (Math.floor(x / 3) % 2 ? c : a);
  const rows = dir === 'down' ? [36, 37, 38, 39] : dir === 'up' ? [35, 36, 37, 38] : [37, 38, 39, 40];
  for (const y of rows) {
    const [x0, x1] = rowSpans[y];
    L.span(y, x0 + 1, x1 - 1, stripe);
  }
  const tail = (x0, y0, w, h) => {
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) L.put(x0 + i, y0 + j, j === h - 1 ? dark : (i + j) % 2 ? c : a);
  };
  if (dir === 'down') tail(38, 40, 4, 4);
  else if (dir === 'up') tail(22, 39, 4, 4);
  else if (dir === 'right') { tail(17, 39, 5, 6); L.outline(); }
  else { tail(42, 39, 5, 6); L.outline(); }
}

// ---- guitarra: horizontal ante el cuerpo, con el mastil hacia un lado ----
const GUITAR_BODY = [
  [34, 33, 40], [35, 31, 42], [36, 31, 42], [37, 32, 41],
  [38, 34, 39], [39, 34, 39],
  [40, 30, 43], [41, 28, 44], [42, 28, 44], [43, 29, 43],
];

function guitar(L, dir) {
  // se sujeta por delante: de espaldas no se ve
  if (dir === 'up') return;
  const wood = '#b8661f'; const light = '#e3a24f'; const neck = '#6b3d12'; const fret = '#e8d8a8';
  // el mastil apunta a la izquierda de la imagen; mirando al este se espeja
  const flip = dir === 'right';
  const m = (x) => (flip ? 63 - x : x);
  const put = (x, y, c) => L.put(m(x), y, c);
  for (const [y, x0, x1] of GUITAR_BODY) for (let x = x0; x <= x1; x++) put(x, y, wood);
  for (let x = 31; x <= 36; x++) put(x, 35, light);
  for (let x = 29; x <= 33; x++) put(x, 41, light);
  // boca y puente
  for (const [x, y] of [[36, 40], [37, 40], [35, 41], [36, 41], [37, 41], [38, 41], [36, 42], [37, 42]]) put(x, y, INK);
  for (let x = 39; x <= 42; x++) put(x, 42, neck);
  // mastil con trastes y clavijero
  for (let x = 12; x <= 33; x++) { put(x, 38, neck); put(x, 39, neck); }
  for (let x = 14; x <= 30; x += 4) put(x, 38, fret);
  for (let y = 35; y <= 42; y++) for (let x = 7; x <= 11; x++) put(x, y, neck);
  for (const y of [36, 38, 40]) put(6, y, fret);
  L.outline();
}

// ---- maracas ----
function maracas(L, dir) {
  const wood = '#a8662a'; const dot = '#fbbc05';
  const one = (cx, hy, color) => {
    for (let y = hy + 6; y <= hy + 11; y++) { L.put(cx, y, wood); L.put(cx + 1, y, wood); }
    const rows = [[1, 4], [0, 5], [0, 5], [0, 5], [0, 5], [1, 4]];
    rows.forEach(([a, b], j) => L.span(hy + j, cx - 2 + a, cx - 2 + b, color));
    L.put(cx - 1, hy + 1, dot); L.put(cx + 1, hy + 2, dot); L.put(cx, hy + 4, dot); L.put(cx + 2, hy + 4, dot);
  };
  if (dir === 'down' || dir === 'up') {
    one(11, 22, '#e63946');
    one(51, 22, '#3a86ff');
  } else {
    one(dir === 'right' ? 25 : 36, 22, '#e63946');
  }
  L.outline();
}

// ---- auriculares ----
function headphones(L, dir) {
  const band = '#2f2f3a'; const hi = '#6a6a7c'; const cup = '#3a86ff'; const cupd = '#2a62c0';
  if (dir === 'down' || dir === 'up') {
    L.span(19, 24, 39, band); L.span(20, 19, 44, band); L.span(21, 16, 47, band);
    L.span(19, 27, 36, hi);
    for (let y = 22; y <= 25; y++) { L.rect(15, y, 2, 1, band); L.rect(47, y, 2, 1, band); }
    L.rect(12, 26, 5, 8, cup); L.rect(47, 26, 5, 8, cup);
    L.rect(12, 26, 1, 8, cupd); L.rect(51, 26, 1, 8, cupd);
  } else {
    const f = dir === 'right' ? (x) => x : (x) => 63 - x;
    const R = (x, y, w, h, c) => { for (let i = 0; i < w; i++) for (let j = 0; j < h; j++) L.put(f(x + i), y + j, c); };
    R(24, 13, 14, 2, band); R(26, 12, 8, 1, hi);
    R(30, 15, 2, 10, band);
    R(28, 25, 6, 8, cup); R(28, 25, 1, 8, cupd);
  }
  L.outline();
}

// ---- gorro de fiesta ----
function party(L, dir) {
  const b = BODY[dir];
  const pink = '#ff5fa2'; const cyan = '#38bdf8'; const pom = '#fde047';
  const cx = Math.round((b.x0 + b.x1) / 2);
  const cone = 11;
  for (let i = 0; i < cone; i++) {
    const half = Math.max(0, Math.round(5 * (1 - i / cone)));
    L.span(b.top - 1 - i, cx - half, cx + half, (x) => ((x + i) % 4 < 2 ? pink : cyan));
  }
  L.rect(cx - 1, b.top - cone - 2, 3, 3, pom);
  L.outline();
}

// ---- corona ----
function crown(L, dir) {
  const b = BODY[dir];
  const gold = '#fbbf24'; const dk = '#b8860b'; const lt = '#fde68a';
  const n = dir === 'down' || dir === 'up' ? 5 : 3;
  const x0 = b.x0 + 1; const x1 = b.x1 - 1;
  L.span(b.top - 1, x0, x1, gold); L.span(b.top, x0, x1, dk);
  const step = (x1 - x0 - 1) / (n - 1);
  for (let i = 0; i < n; i++) {
    const x = Math.round(x0 + i * step);
    const mid = i === (n - 1) / 2;
    const h = mid ? 5 : 3;
    for (let j = 0; j < h; j++) { L.put(x, b.top - 2 - j, gold); L.put(x + 1, b.top - 2 - j, gold); }
    L.put(x, b.top - 1 - h, lt);
  }
  const cx = Math.round((x0 + x1) / 2);
  L.put(cx, b.top - 1, '#e63946'); L.put(cx + 1, b.top - 1, '#e63946');
  if (n === 5) { L.put(x0 + 3, b.top - 1, '#3a86ff'); L.put(x1 - 3, b.top - 1, '#3a86ff'); }
  L.outline();
}

// ---- sombrero de mago con estrellas ----
function wizard(L, dir) {
  const b = BODY[dir];
  const blue = '#3a3fa0'; const dark = '#262a78'; const star = '#fbbf24';
  const w = b.x1 - b.x0 + 1;
  L.span(b.top, b.x0 - 3, b.x1 + 3, dark);
  L.span(b.top - 1, b.x0 - 2, b.x1 + 2, blue);
  const cone = 13;
  for (let i = 0; i < cone; i++) {
    const half = Math.max(1, Math.round(((w - 6) / 2) * (1 - i / cone)));
    const cx = Math.round((b.x0 + b.x1) / 2) + (i > 8 ? Math.floor((i - 8) / 2) : 0);
    L.span(b.top - 2 - i, cx - half, cx + half, i % 2 ? blue : blue);
  }
  const cx = Math.round((b.x0 + b.x1) / 2);
  L.put(cx - 3, b.top - 5, star); L.put(cx + 2, b.top - 8, star); L.put(cx, b.top - 3, star); L.put(cx - 1, b.top - 10, star);
  L.outline();
}

// ---- bigote ----
function mustache(L, dir) {
  if (dir === 'up') return;
  const c = '#3b2314';
  if (dir === 'down') {
    L.span(36, 26, 37, c); L.span(35, 27, 36, c); L.span(37, 29, 34, c);
    L.put(26, 35, c); L.put(37, 35, c);
  } else {
    const f = dir === 'right' ? (x) => x : (x) => 63 - x;
    for (const [x, y] of [[37, 33], [38, 33], [39, 33], [40, 33], [41, 33], [42, 33], [37, 34], [38, 34], [39, 34], [40, 34], [41, 34], [42, 34], [43, 33]]) L.put(f(x), y, c);
  }
}

export const ACCESSORIES = { cap, sunglasses, scarf, guitar, maracas, headphones, party, crown, wizard, mustache };
export const ACCESSORY_NAMES = Object.keys(ACCESSORIES);

// Compone el accesorio sobre los pixeles RGBA del sprite (64x64) y devuelve una copia.
export function applyAccessory(data, dir, name) {
  const draw = Object.hasOwn(ACCESSORIES, name) ? ACCESSORIES[name] : null;
  const out = new Uint8ClampedArray(data);
  if (!draw) return out;
  const rowSpans = {};
  for (let y = 0; y < SIZE; y++) {
    let x0 = -1; let x1 = -1;
    for (let x = 0; x < SIZE; x++) if (data[(y * SIZE + x) * 4 + 3] > 0) { if (x0 < 0) x0 = x; x1 = x; }
    if (x0 >= 0) rowSpans[y] = [x0, x1];
  }
  const L = makeLayer();
  draw(L, dir, rowSpans);
  for (const [k, c] of L.px) {
    out[k * 4] = c[0]; out[k * 4 + 1] = c[1]; out[k * 4 + 2] = c[2]; out[k * 4 + 3] = 255;
  }
  return out;
}

// Accesorio de cada especie conocida; las demas reciben uno estable segun su nombre.
const BY_KIND = { claude: 'scarf', codex: 'sunglasses', gemini: 'cap', opencode: 'guitar' };

// Cambios que llegan de la configuracion: {tipo: {accessory, eyes}}.
let speciesOverrides = {};
export function configureSpecies(species = {}) { speciesOverrides = species; }

export function accessoryFor(kind) {
  if (Object.hasOwn(speciesOverrides, kind) && speciesOverrides[kind]?.accessory) return speciesOverrides[kind].accessory;
  if (Object.hasOwn(BY_KIND, kind)) return BY_KIND[kind];
  let h = 0;
  for (const c of String(kind)) h = (h * 31 + c.charCodeAt(0)) % 9973;
  return ACCESSORY_NAMES[h % ACCESSORY_NAMES.length];
}

// ---- ojos: se repintan sobre el sprite de frente (los chevrones `> <` son los originales) ----
const EYE = [64, 31, 20, 255];
const EYE_STYLES = {
  chevron: null, // los del sprite, sin tocar
  ticks: (put) => { for (let y = 28; y <= 33; y++) for (const x of [24, 25, 38, 39]) put(x, y); },
  dots: (put) => { for (let y = 30; y <= 32; y++) for (const x of [24, 25, 26, 37, 38, 39]) put(x, y); },
  caret: (put) => {
    for (const ox of [0, 13]) for (const [x, y] of [[23, 33], [24, 32], [25, 31], [26, 32], [27, 33], [24, 33], [25, 32], [26, 33]]) put(x + ox, y);
  },
};
export const EYE_STYLE_NAMES = Object.keys(EYE_STYLES);

// Borra los chevrones y dibuja el estilo pedido; `data` es el sprite de frente.
export function applyEyes(data, style) {
  const out = new Uint8ClampedArray(data);
  const draw = Object.hasOwn(EYE_STYLES, style) ? EYE_STYLES[style] : null;
  if (!draw) return out;
  // color del cuerpo entre los dos ojos
  const ref = (31 * SIZE + 30) * 4;
  const body = [data[ref], data[ref + 1], data[ref + 2], data[ref + 3]];
  const set = (x, y, c) => { const i = (y * SIZE + x) * 4; out[i] = c[0]; out[i + 1] = c[1]; out[i + 2] = c[2]; out[i + 3] = c[3]; };
  for (let y = 28; y <= 34; y++) for (let x = 23; x <= 41; x++) if (x < 28 || x > 35) set(x, y, body);
  draw((x, y) => set(x, y, EYE));
  return out;
}

const EYES_BY_KIND = { claude: 'chevron', codex: 'ticks', gemini: 'ticks', opencode: 'ticks' };

export function eyesFor(kind) {
  if (Object.hasOwn(speciesOverrides, kind) && speciesOverrides[kind]?.eyes) return speciesOverrides[kind].eyes;
  if (Object.hasOwn(EYES_BY_KIND, kind)) return EYES_BY_KIND[kind];
  let h = 0;
  for (const c of String(kind)) h = (h * 17 + c.charCodeAt(0)) % 9973;
  return EYE_STYLE_NAMES[h % EYE_STYLE_NAMES.length];
}

// ---- aspecto por agente: cada panel recibe un color, un accesorio y unos ojos estables segun su id ----
// Modo 'agent' (por defecto): al azar pero siempre igual para el mismo id; lo que se fije en
// species.<tipo> gana. Modo 'species': todos los agentes de un tipo son iguales.
let lookMode = 'agent';
export const LOOK_MODES = ['agent', 'species'];
export function configureLook(mode) { lookMode = LOOK_MODES.includes(mode) ? mode : 'agent'; }

function mix(str) {
  let h = 2166136261;
  for (const c of String(str)) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); }
  h ^= h >>> 15; h = Math.imul(h, 2246822507); h ^= h >>> 13; h = Math.imul(h, 3266489909); h ^= h >>> 16;
  return h >>> 0;
}

// hue es null cuando el color lo decide la especie.
export function lookFor(id, kind) {
  if (lookMode !== 'agent' || !id) return { hue: null, accessory: accessoryFor(kind), eyes: eyesFor(kind) };
  const spec = Object.hasOwn(speciesOverrides, kind) ? speciesOverrides[kind] : {};
  return {
    hue: mix(`${id}:hue`) % 360,
    accessory: spec.accessory ?? ACCESSORY_NAMES[mix(`${id}:acc`) % ACCESSORY_NAMES.length],
    eyes: spec.eyes ?? EYE_STYLE_NAMES[mix(`${id}:eyes`) % EYE_STYLE_NAMES.length],
  };
}
