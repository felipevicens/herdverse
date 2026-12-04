// Idiomas del visor y de la terminal. Un archivo por idioma en web/i18n/; el ingles es el de respaldo.
// Para anadir uno: crea web/i18n/<codigo>.js con las mismas claves que en.js y registralo aqui.
// Sin DOM ni Node: lo usan tanto el visor como el puente.
import en from './i18n/en.js';
import es from './i18n/es.js';

const DICTS = { en, es };
export const LANGS = Object.keys(DICTS);
export const DEFAULT_LANG = 'en';
let lang = DEFAULT_LANG;

// 'es-ES', 'es_ES.UTF-8' o 'ES' -> 'es'; null si no hay ese idioma
export function normalizeLang(code) {
  const base = String(code ?? '').toLowerCase().split(/[-_.@]/)[0];
  return LANGS.includes(base) ? base : null;
}

// El primer candidato con idioma disponible: ?lang, configuracion, idiomas del navegador (o del sistema).
export function pickLang(...candidates) {
  for (const c of candidates.flat()) {
    const found = normalizeLang(c);
    if (found) return found;
  }
  return DEFAULT_LANG;
}

// Idioma de la terminal segun las variables de entorno habituales (LC_ALL, LC_MESSAGES, LANG).
export const envLang = (env) => pickLang(env.HERDVERSE_LANG, env.LC_ALL, env.LC_MESSAGES, env.LANG);

export function setLang(code) { lang = normalizeLang(code) ?? DEFAULT_LANG; return lang; }
export const getLang = () => lang;

const fill = (text, vars) => text.replace(/\{(\w+)\}/g, (m, k) => (vars && k in vars ? String(vars[k]) : m));

// t('clave', { var }) con respaldo al ingles y, si tampoco esta, la propia clave.
export function t(key, vars) {
  return fill(DICTS[lang][key] ?? DICTS[DEFAULT_LANG][key] ?? key, vars);
}

// Texto de un fallo de peticion: se traduce por el codigo que manda el puente ({error, message}); sin codigo, el estado HTTP.
export const errorFrom = (data, status) => (data?.error ? errorText(data.error, data.message) : t('err.http', { status }));

// Mensaje de un error del puente: se traduce por su codigo y, si no hay traduccion, se usa el texto que mando el puente.
export function errorText(code, fallback) {
  const key = `err.${code}`;
  return DICTS[lang][key] ?? DICTS[DEFAULT_LANG][key] ?? fallback ?? key;
}
