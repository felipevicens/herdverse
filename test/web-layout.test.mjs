import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  W, ROOM_BOTTOM, LOUNGE_TOP, MAX_ROOMS, roomWidth, columnsFor, buildLayout, deskPosition, deskFeet,
  doorPosition, poiSpots, rugBounds, overflowSpot, SlotBook,
} from '../web/layout.js';

const ws = (n) => Array.from({ length: n }, (_, i) => ({ id: `w${i + 1}`, label: `sala-${i + 1}` }));
const agents = (counts) => new Map(counts.map((c, i) => [`w${i + 1}`, Array.from({ length: c }, (_, k) => ({ id: `w${i + 1}:p${k}` }))]));

test('el ancho de sala y las columnas dependen del numero de salas', () => {
  assert.equal(roomWidth(1), 380);
  assert.equal(roomWidth(3), 380);
  assert.equal(roomWidth(4), 282);
  assert.equal(columnsFor(380), 3);
  assert.equal(columnsFor(282), 2);
  assert.equal(columnsFor(100), 1);
});

test('una sala se centra y las tres salas reproducen el prototipo', () => {
  const one = buildLayout(ws(1), agents([2]));
  assert.equal(one.rooms[0].x, (W - 380) / 2);
  assert.equal(one.h, 320);
  assert.equal(one.y, ROOM_BOTTOM - 320);

  const three = buildLayout(ws(3), agents([1, 1, 1]));
  assert.deepEqual(three.rooms.map((r) => r.x), [60, 450, 840]);
  assert.equal(three.rooms[0].y, 330);
  const d = deskPosition(three.rooms[0], 0);
  assert.deepEqual([d.x, d.y], [125, 430]);
  assert.deepEqual(deskFeet(three.rooms[0], 0), { x: 125, y: 484 });
});

test('las salas no se solapan ni se salen del lienzo con 1 a 4 salas', () => {
  for (let n = 1; n <= MAX_ROOMS; n++) {
    const { rooms } = buildLayout(ws(n), agents(Array(n).fill(1)));
    assert.equal(rooms.length, n);
    assert.ok(rooms[0].x >= 0);
    const last = rooms[n - 1];
    assert.ok(last.x + last.w <= W);
    for (let i = 1; i < n; i++) assert.ok(rooms[i].x >= rooms[i - 1].x + rooms[i - 1].w);
  }
});

test('mas de 4 workspaces: solo se muestran 4 y se cuenta el resto', () => {
  const l = buildLayout(ws(6), agents([1, 1, 1, 1, 1, 1]));
  assert.equal(l.rooms.length, 4);
  assert.equal(l.hidden, 2);
  assert.equal(l.roomsById.has('w5'), false);
});

test('si hay mas agentes que escritorios en una fila, la sala crece a dos filas', () => {
  const l = buildLayout(ws(1), agents([4]));
  assert.equal(l.rows, 2);
  assert.equal(l.rooms[0].capacity, 6);
  assert.equal(l.h, 520);
  const room = l.rooms[0];
  const a = deskPosition(room, 0);
  const b = deskPosition(room, 3);
  assert.equal(a.x, b.x);
  assert.equal(b.row, 1);
  assert.equal(b.y - a.y, 200);
  // la segunda fila queda justo donde estaba la unica fila del caso normal
  assert.equal(deskFeet(room, 3).y, 484);
});

test('el numero de filas se limita a 2 (el resto queda de pie en el lounge)', () => {
  const l = buildLayout(ws(1), agents([20]));
  assert.equal(l.rows, 2);
  assert.equal(l.rooms[0].capacity, 6);
});

test('no hay workspaces: sin salas, sin romper', () => {
  const l = buildLayout([], new Map());
  assert.equal(l.rooms.length, 0);
  assert.equal(l.hidden, 0);
});

test('puerta, puntos de interes y alfombra caen dentro de la sala', () => {
  const room = buildLayout(ws(3), agents([1, 1, 1])).rooms[1];
  const door = doorPosition(room);
  assert.ok(door.x > room.x && door.x < room.x + room.w);
  assert.ok(door.y < ROOM_BOTTOM && door.y > LOUNGE_TOP);
  const spots = poiSpots(room);
  assert.deepEqual(spots.map((s) => s.id), ['sofa', 'arcade', 'coffee']);
  for (const s of spots) {
    assert.ok(s.x > room.x && s.x < room.x + room.w);
    assert.ok(s.y > LOUNGE_TOP && s.y < ROOM_BOTTOM);
  }
  const b = rugBounds(room);
  assert.ok(b.x0 < b.x1 && b.y0 < b.y1);
  assert.ok(b.x0 >= room.x && b.x1 <= room.x + room.w);
  for (let k = 0; k < 8; k++) {
    const o = overflowSpot(room, k);
    assert.ok(o.x >= room.x && o.x <= room.x + room.w);
  }
});

test('SlotBook conserva los puestos, libera los de quien se va y rellena huecos', () => {
  const book = new SlotBook();
  let m = book.assign('w1', ['a', 'b', 'c'], 3);
  assert.deepEqual([...m], [['a', 0], ['b', 1], ['c', 2]]);
  m = book.assign('w1', ['a', 'c'], 3);
  assert.equal(m.get('a'), 0);
  assert.equal(m.get('c'), 2);
  m = book.assign('w1', ['a', 'c', 'd'], 3);
  assert.equal(m.get('d'), 1);
  assert.equal(m.get('c'), 2);
});

test('SlotBook: sin hueco el agente queda sin puesto y lo recibe cuando se libera', () => {
  const book = new SlotBook();
  let m = book.assign('w1', ['a', 'b', 'c'], 2);
  assert.equal(m.get('c'), null);
  m = book.assign('w1', ['b', 'c'], 2);
  assert.equal(m.get('b'), 1);
  assert.equal(m.get('c'), 0);
});

test('SlotBook: si baja la capacidad, los puestos fuera de rango se reasignan', () => {
  const book = new SlotBook();
  book.assign('w1', ['a', 'b', 'c', 'd'], 4);
  const m = book.assign('w1', ['a', 'b', 'c', 'd'], 2);
  assert.deepEqual([m.get('a'), m.get('b'), m.get('c'), m.get('d')], [0, 1, null, null]);
});

test('las salas se reparten en paginas de MAX_ROOMS y la pagina se acota', () => {
  const list = ws(6);
  const a = agents([1, 1, 1, 1, 1, 1]);
  const p0 = buildLayout(list, a, 0);
  assert.deepEqual([p0.page, p0.pages, p0.rooms.map((r) => r.id)], [0, 2, ['w1', 'w2', 'w3', 'w4']]);
  const p1 = buildLayout(list, a, 1);
  assert.deepEqual([p1.page, p1.pages, p1.rooms.map((r) => r.id), p1.hidden], [1, 2, ['w5', 'w6'], 4]);
  assert.equal(buildLayout(list, a, 9).page, 1, 'una pagina que no existe se queda en la ultima');
  assert.equal(buildLayout(list, a, -3).page, 0);
  assert.equal(buildLayout(list, a, NaN).page, 0);
  assert.equal(buildLayout(ws(4), agents([1, 1, 1, 1])).pages, 1, 'con 4 salas no hay paginador');
  assert.equal(buildLayout([], new Map()).pages, 1);
});
