import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hexToHue, retintPixels } from '../web/sprites.js';

test('hexToHue da el matiz de los colores de especie', () => {
  assert.equal(hexToHue('#ff0000'), 0);
  assert.equal(hexToHue('#00ff00'), 120);
  assert.equal(hexToHue('#0000ff'), 240);
  assert.equal(hexToHue('#808080'), 0);
});

test('retintPixels cambia el cuerpo pero no el contorno, los ojos ni lo transparente', () => {
  // naranja del cuerpo, negro del contorno, marron oscuro de los ojos, transparente
  const px = new Uint8ClampedArray([246, 126, 64, 255, 2, 1, 1, 255, 64, 31, 20, 255, 246, 126, 64, 0]);
  const out = retintPixels(px, 240);
  assert.ok(out[2] > out[0], 'el cuerpo pasa a azul');
  assert.deepEqual([...out.slice(4, 12)], [2, 1, 1, 255, 64, 31, 20, 255]);
  assert.deepEqual([...out.slice(12, 16)], [246, 126, 64, 0]);
});
