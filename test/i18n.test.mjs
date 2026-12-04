import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import en from '../web/i18n/en.js';
import es from '../web/i18n/es.js';
import { LANGS, envLang, errorFrom, getLang, normalizeLang, pickLang, setLang, t } from '../web/i18n.js';

const vars = (s) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join();

test('todos los idiomas tienen exactamente las mismas claves y las mismas variables', () => {
  assert.deepEqual(Object.keys(es).sort(), Object.keys(en).sort());
  for (const k of Object.keys(en)) {
    assert.ok(es[k].trim(), `${k} vacio en es`);
    assert.equal(vars(es[k]), vars(en[k]), `variables de ${k}`);
  }
});

test('cada codigo de error del puente tiene traduccion', () => {
  const src = ['actions', 'history', 'server'].map((f) => fs.readFileSync(new URL(`../bridge/${f}.mjs`, import.meta.url), 'utf8')).join('\n');
  const codes = new Set([...src.matchAll(/ActionError\(\d+, '([a-z_]+)'/g)].map((m) => m[1]));
  codes.add('herdr');
  for (const c of codes) assert.ok(en[`err.${c}`] && es[`err.${c}`], `falta err.${c}`);
});

test('los idiomas se reconocen por su codigo, region o variable de entorno', () => {
  assert.equal(normalizeLang('es-ES'), 'es');
  assert.equal(normalizeLang('ES_mx.UTF-8'), 'es');
  assert.equal(normalizeLang('fr'), null);
  assert.equal(normalizeLang(undefined), null);
  assert.equal(pickLang('fr', ['de-DE', 'es-AR', 'en']), 'es', 'el primero que tenemos');
  assert.equal(pickLang(null, undefined, ['fr']), 'en', 'respaldo en ingles');
  assert.equal(envLang({ LANG: 'es_ES.UTF-8' }), 'es');
  assert.equal(envLang({ LC_ALL: 'en_US.UTF-8', LANG: 'es_ES.UTF-8' }), 'en', 'LC_ALL manda sobre LANG');
  assert.equal(envLang({ HERDVERSE_LANG: 'es', LANG: 'en_US' }), 'es');
  assert.equal(envLang({}), 'en');
  assert.deepEqual(LANGS.sort(), ['en', 'es']);
});

test('t cambia con el idioma, rellena variables y cae al ingles o a la clave', () => {
  try {
    setLang('en');
    assert.equal(t('hud.hidden', { n: 3 }), '+3 in hidden rooms');
    setLang('es');
    assert.equal(t('hud.hidden', { n: 3 }), '+3 en salas ocultas');
    assert.equal(t('no.existe'), 'no.existe');
    assert.equal(t('panel.option.tip', { n: 2 }), 'Envía la opción 2: {label}', 'una variable que falta se queda tal cual');
    assert.equal(getLang(), 'es');
    assert.equal(setLang('fr'), 'en');
  } finally { setLang('en'); }
});

test('errorFrom traduce por codigo, y sin codigo usa el estado HTTP', () => {
  try {
    setLang('es');
    assert.equal(errorFrom({ error: 'stale', message: 'x' }, 409), es['err.stale']);
    assert.equal(errorFrom({ error: 'raro', message: 'texto del puente' }, 400), 'texto del puente');
    assert.equal(errorFrom({}, 401), 'error 401');
  } finally { setLang('en'); }
});
