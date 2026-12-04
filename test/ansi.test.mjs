import { test } from 'node:test';
import assert from 'node:assert/strict';
import { color256, parseAnsi, stripAnsi } from '../web/ansi.js';

const E = '\x1b';

test('stripAnsi quita colores, cursor y titulos y deja el texto', () => {
  assert.equal(stripAnsi(`${E}[0m${E}[38;5;2m●${E}[0m hola ${E}[1;31mrojo${E}[0m`), '● hola rojo');
  assert.equal(stripAnsi(`${E}]0;titulo${E}\\texto${E}[2K${E}[10;5Hfin`), 'textofin');
  assert.equal(stripAnsi(null), '');
});

test('parseAnsi reparte el texto en lineas y tramos con su color y estilo', () => {
  const lines = parseAnsi(`${E}[38;5;2mverde${E}[0m normal\n${E}[1;4mfuerte${E}[22;24m x`);
  assert.equal(lines.length, 2);
  assert.deepEqual(lines[0].map((r) => r.text), ['verde', ' normal']);
  assert.equal(lines[0][0].fg, '#0dbc79');
  assert.equal(lines[0][1].fg, null, 'tras 0 vuelve el color por defecto');
  assert.ok(lines[1][0].bold && lines[1][0].underline);
  assert.ok(!lines[1][1].bold && !lines[1][1].underline);
});

test('parseAnsi entiende 16, 256 y 24 bits, el fondo y el inverso', () => {
  const [[a, b, c, d]] = parseAnsi(`${E}[31mA${E}[0m${E}[93mB${E}[0m${E}[38;2;10;20;30;48;5;21mC${E}[0m${E}[7mD`);
  assert.equal(a.fg, '#cd3131');
  assert.equal(b.fg, '#f5f543');
  assert.equal(c.fg, 'rgb(10,20,30)');
  assert.equal(c.bg, color256(21));
  assert.equal(d.fg, '#0a0a0d', 'inverso: el fondo pasa a letra');
  assert.equal(d.bg, '#d8d8d8');
});

test('color256: cubo de color y grises', () => {
  assert.equal(color256(16), 'rgb(0,0,0)');
  assert.equal(color256(231), 'rgb(255,255,255)');
  assert.equal(color256(232), 'rgb(8,8,8)');
  assert.equal(color256(220), 'rgb(255,215,0)');
});

test('lo que no son colores se ignora y los valores raros no rompen nada', () => {
  const [[r]] = parseAnsi(`${E}[2J${E}[?25l${E}[38;5;999mX${E}[38;2;999;-5;zz mY`);
  assert.ok(r.text.startsWith('X'));
  assert.match(r.fg, /^rgb\(\d+,\d+,\d+\)$/, 'valores acotados a 0 a 255');
  assert.equal(parseAnsi('a\r\nb').length, 2);
});
