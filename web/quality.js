// Resolucion de dibujo: el mundo se piensa en 1280x720, pero el lienzo y las capas pre-renderizadas
// se crean a Q veces ese tamano para que el texto no salga borroso en pantallas grandes o de alta densidad.
// Se fija al cargar (las capas se pre-renderizan una vez); ?q=1..3 lo fuerza. Va de medio en medio (1, 1.5, 2...)
// para que una pantalla de 1920 px no pague el coste de dibujar a 2560.
const snap = (v) => Math.min(3, Math.max(1, Math.ceil(v * 2 - 0.1) / 2));
export function pickQuality({ cssWidth, dpr = 1, forced = NaN }) {
  if (Number.isFinite(forced) && forced >= 1) return snap(forced);
  return snap((cssWidth * dpr) / 1280);
}

const wide = typeof window === 'undefined' ? 1280 : Math.min(window.innerWidth, (window.innerHeight * 16) / 9);
export const Q = pickQuality({
  cssWidth: wide,
  dpr: typeof window === 'undefined' ? 1 : window.devicePixelRatio || 1,
  forced: typeof location === 'undefined' ? NaN : Number(new URLSearchParams(location.search).get('q')),
});
