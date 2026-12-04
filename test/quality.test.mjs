import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pickQuality } from '../web/quality.js';

test('la resolucion de dibujo crece con el tamano real en pantalla y se acota entre 1 y 3', () => {
  assert.equal(pickQuality({ cssWidth: 1280 }), 1);
  assert.equal(pickQuality({ cssWidth: 1000 }), 1);
  assert.equal(pickQuality({ cssWidth: 1920 }), 1.5, 'va de medio en medio');
  assert.equal(pickQuality({ cssWidth: 2560 }), 2);
  assert.equal(pickQuality({ cssWidth: 1280, dpr: 2 }), 2);
  assert.equal(pickQuality({ cssWidth: 3840, dpr: 2 }), 3, 'tope en 3');
});

test('?q fuerza la resolucion, tambien acotada', () => {
  assert.equal(pickQuality({ cssWidth: 1920, forced: 1 }), 1);
  assert.equal(pickQuality({ cssWidth: 800, forced: 9 }), 3);
  assert.equal(pickQuality({ cssWidth: 1920, forced: 0 }), 1.5, 'valores invalidos se ignoran');
  assert.equal(pickQuality({ cssWidth: 800, forced: 1.5 }), 1.5);
  assert.equal(pickQuality({ cssWidth: 1920, forced: NaN }), 1.5);
});
