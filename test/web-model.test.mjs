import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  kindColor, hslToHex, truncate, agentName, createRng, STATUS_LABEL, STATUS_COLOR,
} from '../web/model.js';

test('los tipos conocidos tienen su color y los demas uno estable en formato hex', () => {
  assert.equal(kindColor('claude'), '#e8836a');
  assert.equal(kindColor('codex'), '#8fd6a0');
  const a = kindColor('kimi');
  assert.match(a, /^#[0-9a-f]{6}$/);
  assert.equal(kindColor('kimi'), a);
  assert.notEqual(kindColor('grok'), a);
  assert.equal(kindColor('unknown'), '#9a9a9a');
  assert.equal(kindColor(undefined), '#9a9a9a');
});

test('hslToHex convierte colores conocidos', () => {
  assert.equal(hslToHex(0, 1, 0.5), '#ff0000');
  assert.equal(hslToHex(120, 1, 0.5), '#00ff00');
  assert.equal(hslToHex(240, 1, 0.5), '#0000ff');
  assert.equal(hslToHex(0, 0, 1), '#ffffff');
});

test('truncate y agentName', () => {
  assert.equal(truncate('corto', 16), 'corto');
  assert.equal(truncate('Refactor del middleware de auth', 16), 'Refactor del mi…');
  assert.equal(truncate('Refactor del middleware de auth', 16).length, 16);
  assert.equal(agentName({ kind: 'claude', title: 'Refactor del middleware de auth' }), 'Refactor del mi…');
  assert.equal(agentName({ kind: 'claude', title: null, tab_label: 'docs' }), 'docs');
  assert.equal(agentName({ kind: 'codex', title: null, tab_label: null }), 'codex');
  assert.equal(agentName({ kind: 'codex', title: null, tab_label: '1' }), 'codex', 'una pestana numerada no es un nombre');
  assert.equal(agentName({ kind: 'codex', title: null, tab_label: '2fa' }), '2fa');
});

test('todos los estados tienen etiqueta y color', () => {
  for (const s of ['working', 'blocked', 'done', 'idle', 'unknown']) {
    assert.ok(STATUS_LABEL[s]);
    assert.match(STATUS_COLOR[s], /^#[0-9a-f]{6}$/);
  }
});

test('createRng es determinista y esta en [0, 1)', () => {
  const a = createRng(5);
  const b = createRng(5);
  for (let i = 0; i < 50; i++) {
    const v = a();
    assert.equal(v, b());
    assert.ok(v >= 0 && v < 1);
  }
  assert.notEqual(createRng(5)(), createRng(6)());
});

import { fmtTokens, tokensLine } from '../web/model.js';

test('fmtTokens da formas compactas', () => {
  assert.equal(fmtTokens(0), '0');
  assert.equal(fmtTokens(850), '850');
  assert.equal(fmtTokens(4200), '4.2k');
  assert.equal(fmtTokens(87000), '87k');
  assert.equal(fmtTokens(1_300_000), '1.30M');
  assert.equal(fmtTokens(undefined), '0');
});

test('tokensLine pinta entrada, salida y cache, o nada sin datos', () => {
  assert.equal(tokensLine({ up: 12, down: 4200, cache: 2_500_000 }), '↑12 ↓4.2k ◇2.50M');
  assert.equal(tokensLine(null), null);
});

test('seguridad: kindColor y createWorld resisten claves de prototipo y ?cell=0.3 sin colgarse', async () => {
  assert.match(kindColor('toString'), /^#[0-9a-f]{6}$/);
  assert.match(kindColor('constructor'), /^#[0-9a-f]{6}$/);
  const { createWorld } = await import('../web/world.js');
  const prevDoc = globalThis.document;
  let fills = 0;
  globalThis.document = {
    createElement: () => ({
      width: 0, height: 0,
      getContext: () => ({
        font: '', textBaseline: '', fillStyle: '',
        fillRect: () => {}, drawImage: () => {}, scale: () => {},
        fillText: () => { if (++fills > 50_000) throw new Error('infinite loop'); },
      }),
    }),
  };
  try {
    createWorld({ cell: 0.3, bg: 'toString' });
    assert.ok(fills > 0 && fills < 50_000);
  } finally {
    globalThis.document = prevDoc;
  }
});

import { contextColor, contextInfo, contextLine } from '../web/model.js';

test('contexto: porcentaje solo con limite conocido, y colores por tramos', () => {
  assert.deepEqual(contextInfo({ context: { used: 161300, window: 600000, model: 'm' } }), { used: 161300, window: 600000, pct: 27, model: 'm' });
  assert.equal(contextLine({ context: { used: 161300, window: 600000 } }), 'ctx 161k/600k · 27%');
  assert.equal(contextLine({ context: { used: 405000, window: null } }), 'ctx 405k', 'sin limite no se inventa un porcentaje');
  assert.equal(contextInfo({ up: 1 }), null);
  assert.equal(contextInfo(null), null);
  assert.equal(contextInfo({ context: { used: 5, window: 1 } }).pct, 500);
  assert.deepEqual([contextColor(10), contextColor(70), contextColor(95), contextColor(null)], ['#7ad7a0', '#ffd166', '#ff6b6b', '#9a9aa4']);
});
