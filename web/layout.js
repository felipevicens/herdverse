// Geometria del mundo. Funciones puras (sin DOM) para poder probarlas con node --test.
export const W = 1280;
export const H = 720;
export const ROOM_BOTTOM = 650;
export const LOUNGE_H = 105;
export const LOUNGE_TOP = ROOM_BOTTOM - 115;
export const MAX_ROOMS = 4;
export const MARGIN = 60;
export const GAP = 10;
export const MAX_ROOM_W = 380;
export const DESK_PITCH = 125;
export const DESK_OFFSET = 100;
export const ROW_H = 200;
export const ROOM_MIN_H = 320;
export const MAX_ROWS = 2;

export const roomWidth = (n) => Math.min(MAX_ROOM_W, Math.floor((W - 2 * MARGIN - (n - 1) * GAP) / n));
export const columnsFor = (w) => Math.max(1, Math.floor((w + 5) / DESK_PITCH));

// workspaces: [{id, label}], agentsByWs: Map(workspaceId -> agentes)
// page: de MAX_ROOMS en MAX_ROOMS workspaces; si la pagina no existe (ya no hay tantas), se queda en la ultima
export function buildLayout(workspaces, agentsByWs, page = 0) {
  const pages = Math.max(1, Math.ceil(workspaces.length / MAX_ROOMS));
  const current = Math.min(pages - 1, Math.max(0, Math.trunc(page) || 0));
  const shown = workspaces.slice(current * MAX_ROOMS, (current + 1) * MAX_ROOMS);
  const n = Math.max(1, shown.length);
  const w = roomWidth(n);
  const cols = columnsFor(w);
  const most = Math.max(0, ...shown.map((ws) => agentsByWs.get(ws.id)?.length ?? 0));
  const rows = Math.min(MAX_ROWS, Math.max(1, Math.ceil(most / cols)));
  const h = ROOM_MIN_H + (rows - 1) * ROW_H;
  const y = ROOM_BOTTOM - h;
  const total = n * w + (n - 1) * GAP;
  const x0 = Math.round((W - total) / 2);
  const rooms = shown.map((ws, i) => ({
    id: ws.id,
    label: ws.label,
    x: x0 + i * (w + GAP),
    y,
    w,
    h,
    cols,
    rows,
    capacity: cols * rows,
  }));
  return {
    rooms,
    roomsById: new Map(rooms.map((r) => [r.id, r])),
    hidden: workspaces.length - shown.length,
    page: current,
    pages,
    cols,
    rows,
    w,
    h,
    y,
  };
}

export function deskPosition(room, slot) {
  const col = slot % room.cols;
  const row = Math.floor(slot / room.cols);
  return {
    x: room.x + (room.w - room.cols * DESK_PITCH) / 2 + DESK_PITCH / 2 + col * DESK_PITCH,
    y: room.y + DESK_OFFSET + row * ROW_H,
    row,
  };
}

export function deskFeet(room, slot) {
  const d = deskPosition(room, slot);
  return { x: d.x, y: d.y + 54 };
}

export const doorPosition = (room) => ({ x: room.x + room.w / 2, y: ROOM_BOTTOM - 8 });

export function poiSpots(room) {
  return [
    { id: 'sofa', act: 'sit', dir: 'down', x: room.x + 70, y: LOUNGE_TOP + 60 },
    { id: 'arcade', act: 'play', dir: 'up', x: room.x + room.w - 117, y: LOUNGE_TOP + 63 },
    { id: 'coffee', act: 'coffee', dir: 'up', x: room.x + room.w - 67, y: LOUNGE_TOP + 63 },
  ];
}

// Papelera del lounge, entre el sofa y la recreativa: `x` es su centro, `top` su borde de arriba (donde caen los
// papeles) y `standX`,`y` el sitio de quien los tira, a su izquierda para que no la tape.
export function binSpot(room) {
  const x = room.x + Math.round((122 + room.w - 130) / 2);
  return { x, y: LOUNGE_TOP + 66, top: LOUNGE_TOP + 34, standX: x - 26 };
}

export function rugBounds(room) {
  return { x0: room.x + 95, x1: room.x + room.w - 95, y0: LOUNGE_TOP + 51, y1: LOUNGE_TOP + 95 };
}

// agentes sin escritorio libre: se quedan de pie al fondo del lounge
export function overflowSpot(room, k) {
  const perRow = 3;
  const step = (room.w - 80) / (perRow - 1);
  return { x: room.x + 40 + (k % perRow) * step, y: LOUNGE_TOP + 78 + Math.floor(k / perRow) * 18 };
}

// Reparte los escritorios de cada sala y los mantiene estables: quien ya tenia puesto lo
// conserva, quien llega coge el primero libre y quien se va lo libera.
export class SlotBook {
  constructor() { this.byRoom = new Map(); }

  assign(roomId, ids, capacity) {
    const prev = this.byRoom.get(roomId) ?? new Map();
    const next = new Map();
    const taken = new Set();
    for (const id of ids) {
      const s = prev.get(id);
      if (s != null && s < capacity && !taken.has(s)) { next.set(id, s); taken.add(s); }
    }
    for (const id of ids) {
      if (next.has(id)) continue;
      let s = 0;
      while (s < capacity && taken.has(s)) s += 1;
      if (s < capacity) { next.set(id, s); taken.add(s); } else next.set(id, null);
    }
    this.byRoom.set(roomId, next);
    return next;
  }
}
