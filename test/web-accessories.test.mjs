import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ACCESSORY_NAMES, SIZE, accessoryFor, applyAccessory } from '../web/accessories.js';

// bloque opaco parecido al sprite: cuerpo de 30x22
function body() {
  const d = new Uint8ClampedArray(SIZE * SIZE * 4);
  for (let y = 22; y < 44; y++) for (let x = 17; x < 47; x++) { const i = (y * SIZE + x) * 4; d[i] = 246; d[i + 1] = 126; d[i + 2] = 64; d[i + 3] = 255; }
  return d;
}

test('cada accesorio dibuja algo en cada direccion (salvo guitarra y bigote de espaldas) y no toca la entrada', () => {
  const src = body();
  const copia = new Uint8ClampedArray(src);
  for (const name of ACCESSORY_NAMES) {
    for (const dir of ['down', 'up', 'left', 'right']) {
      const out = applyAccessory(src, dir, name);
      assert.equal(out.length, src.length);
      // la guitarra y el bigote van por delante: de espaldas no se ven
      const cambia = out.some((v, i) => v !== src[i]);
      assert.equal(cambia, !(['guitar', 'mustache'].includes(name) && dir === 'up'), `${name}/${dir}`);
    }
  }
  assert.deepEqual(src, copia);
});

test('un accesorio desconocido devuelve el sprite igual', () => {
  const src = body();
  assert.deepEqual(applyAccessory(src, 'down', 'nada'), src);
});

test('las especies conocidas tienen su accesorio y las nuevas reciben uno estable', () => {
  assert.equal(accessoryFor('gemini'), 'cap');
  assert.equal(accessoryFor('codex'), 'sunglasses');
  assert.equal(accessoryFor('inventado'), accessoryFor('inventado'));
  assert.ok(ACCESSORY_NAMES.includes(accessoryFor('inventado')));
});

import { applyEyes, eyesFor, EYE_STYLE_NAMES } from '../web/accessories.js';

test('applyEyes borra los chevrones y dibuja el estilo; chevron no toca nada', () => {
  const src = body();
  // un "chevron" cualquiera en el ojo izquierdo
  const i = (30 * SIZE + 24) * 4; src[i] = 64; src[i + 1] = 31; src[i + 2] = 20;
  assert.deepEqual(applyEyes(src, 'chevron'), src);
  const out = applyEyes(src, 'ticks');
  const px = (x, y) => [...out.slice((y * SIZE + x) * 4, (y * SIZE + x) * 4 + 3)];
  assert.deepEqual(px(25, 30), [64, 31, 20], 'barra dibujada');
  assert.deepEqual(px(27, 30), [246, 126, 64], 'resto del ojo con el color del cuerpo');
});

test('las especies conocidas tienen estilo de ojos y las nuevas uno estable', () => {
  assert.equal(eyesFor('claude'), 'chevron');
  assert.equal(eyesFor('gemini'), 'ticks');
  assert.equal(eyesFor('raro'), eyesFor('raro'));
  assert.ok(EYE_STYLE_NAMES.includes(eyesFor('raro')));
});

import { configureLook, configureSpecies, lookFor } from '../web/accessories.js';

test('lookFor: aspecto estable por agente, distinto entre agentes y fijado por la especie', () => {
  configureSpecies({}); configureLook('agent');
  const a = lookFor('w1:p1', 'claude');
  assert.deepEqual(a, lookFor('w1:p1', 'claude'), 'mismo id, mismo aspecto');
  const seen = new Set(Array.from({ length: 12 }, (_, i) => JSON.stringify(lookFor(`w1:p${i}`, 'claude'))));
  assert.ok(seen.size >= 8, 'con 12 agentes salen aspectos distintos');
  const l = lookFor('w1:p3', 'claude');
  assert.ok(l.hue >= 0 && l.hue < 360 && ACCESSORY_NAMES.includes(l.accessory) && EYE_STYLE_NAMES.includes(l.eyes));
  configureSpecies({ claude: { accessory: 'crown' } });
  assert.equal(lookFor('w1:p3', 'claude').accessory, 'crown', 'lo fijado en species.<tipo> gana');
  configureSpecies({});
  configureLook('species');
  assert.deepEqual(lookFor('w1:p3', 'claude'), { hue: null, accessory: 'scarf', eyes: 'chevron' });
  configureLook('agent');
});
