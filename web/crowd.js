// La multitud: una entidad por agente de herdr. Aqui vive la logica (sin DOM): a donde va
// cada uno segun su estado, entradas y salidas por la puerta, y los puntos del lounge.
import {
  SlotBook, binSpot, buildLayout, deskFeet, doorPosition, poiSpots, rugBounds, overflowSpot,
} from './layout.js';

const SPEED = 70;
const ARRIVE = 2;
const TOSS_TIME = 3.4; // segundos tirando papeles a la papelera
const TOSS_EVERY = 0.32;
const PAPER_FLIGHT = 0.62;
const GRAVITY = 320;

export class Crowd {
  constructor({ rng = Math.random } = {}) {
    this.rng = rng;
    this.entities = new Map();
    this.slots = new SlotBook();
    this.layout = buildLayout([], new Map());
    this.hiddenAgents = 0;
    this.hiddenBlocked = 0;
    this.page = 0;
    this.view = null;
    this.pagerHit = null;
    this.particles = [];
    this.poiOcc = new Map();
    this.clock = 0;
    this.binHit = new Map(); // sala -> instante del ultimo papel que cayo en su papelera
  }

  rr(a, b) { return a + this.rng() * (b - a); }

  room(e) { return this.layout.roomsById.get(e.roomId); }

  // Recibe la vista que publica el puente ({workspaces, agents, ...}).
  // Cambia de pagina de salas (con vuelta al principio). Las criaturas de la pagina nueva aparecen ya en su sitio.
  turnPage(delta) {
    if (this.layout.pages <= 1) return false;
    this.page = (this.layout.page + delta + this.layout.pages) % this.layout.pages;
    if (this.view) this.sync(this.view);
    return true;
  }

  sync(view) {
    this.view = view;
    const byWs = new Map();
    for (const a of view.agents) {
      if (!byWs.has(a.workspace_id)) byWs.set(a.workspace_id, []);
      byWs.get(a.workspace_id).push(a);
    }
    const before = this.layout.page;
    this.layout = buildLayout(view.workspaces, byWs, this.page);
    this.page = this.layout.page;
    // al cambiar de pagina las criaturas de la anterior se van sin animacion y las nuevas aparecen sentadas
    const flipped = this.layout.page !== before;
    if (flipped) { this.entities.clear(); this.poiOcc.clear(); this.slots = new SlotBook(); }
    const hiddenList = view.agents.filter((a) => !this.layout.roomsById.has(a.workspace_id));
    this.hiddenAgents = hiddenList.length;
    this.hiddenBlocked = hiddenList.filter((a) => a.status === 'blocked').length;

    const seen = new Set();
    for (const room of this.layout.rooms) {
      const list = byWs.get(room.id) ?? [];
      const slots = this.slots.assign(room.id, list.map((a) => a.id), room.capacity);
      let overflow = 0;
      for (const a of list) {
        seen.add(a.id);
        let e = this.entities.get(a.id);
        if (!e) {
          e = this.spawn(a, room);
          if (flipped) this.seat(e, room, slots.get(a.id), overflow);
          this.entities.set(a.id, e);
        } else if (e.roomId !== room.id) {
          this.releasePoi(e);
          e.roomId = room.id;
        }
        e.leaving = false;
        if (e.status !== a.status) {
          e.status = a.status;
          e.stateT = 0;
          e.confetti = false;
          if (a.status !== 'idle') this.releasePoi(e);
          else e.wait = 0;
        }
        e.kind = a.kind;
        e.title = a.title;
        e.tokens = a.tokens ?? null;
        // un compact (el contador sube): va a la papelera a tirar papeles. La primera lectura solo fija el punto de partida.
        const n = a.tokens?.context?.compactions;
        if (Number.isFinite(n)) {
          if (Number.isFinite(e.compactions) && n > e.compactions && a.status !== 'unknown') this.startCompact(e);
          e.compactions = n;
        }
        e.tab_label = a.tab_label;
        e.cwd = a.cwd;
        e.seq = a.seq;
        e.focused = a.focused;
        e.slot = slots.get(a.id);
        e.spot = e.slot == null ? overflow++ : null;
        e.row = e.slot == null ? 0 : Math.floor(e.slot / room.cols);
        e.door = doorPosition(room);
      }
    }
    for (const e of this.entities.values()) {
      if (!seen.has(e.id) && !e.leaving) { e.leaving = true; this.releasePoi(e); }
    }
  }

  seat(e, room, slot, overflowIndex) {
    const p = slot != null ? deskFeet(room, slot) : overflowSpot(room, overflowIndex);
    e.x = p.x; e.y = p.y; e.tx = p.x; e.ty = p.y;
    e.alpha = 1;
    e.dir = 'down';
  }

  spawn(a, room) {
    const door = doorPosition(room);
    return {
      id: a.id,
      roomId: room.id,
      kind: a.kind,
      status: a.status,
      title: a.title,
      tokens: a.tokens ?? null,
      tab_label: a.tab_label,
      cwd: a.cwd,
      seq: a.seq,
      focused: a.focused,
      x: door.x,
      y: door.y,
      tx: door.x,
      ty: door.y,
      dir: 'up',
      walk: 0,
      moving: false,
      wait: 0,
      stateT: 0,
      still: 0,
      confetti: false,
      compact: null,
      compactions: undefined,
      poi: null,
      leaving: false,
      alpha: 0,
      door,
      slot: null,
      spot: null,
      row: 0,
    };
  }

  startCompact(e) {
    this.releasePoi(e);
    e.compact = { age: 0, t: 0, next: 0 };
  }

  releasePoi(e) {
    if (e.poi && this.poiOcc.get(e.poi.key) === e.id) this.poiOcc.delete(e.poi.key);
    e.poi = null;
  }

  chooseLoungeTarget(e, room) {
    this.releasePoi(e);
    const free = poiSpots(room).filter((s) => !this.poiOcc.has(`${room.id}:${s.id}`));
    if (free.length && this.rng() < 0.7) {
      const s = free[Math.floor(this.rng() * free.length)];
      const key = `${room.id}:${s.id}`;
      this.poiOcc.set(key, e.id);
      e.poi = { key, id: s.id, act: s.act, dir: s.dir };
      e.tx = s.x;
      e.ty = s.y;
      e.wait = this.rr(5, 10);
    } else {
      const b = rugBounds(room);
      e.tx = this.rr(b.x0, b.x1);
      e.ty = this.rr(b.y0, b.y1);
      e.wait = this.rr(1, 4);
    }
  }

  wanderTarget(e, room, dt) {
    if (e.poi) {
      const spot = poiSpots(room).find((s) => s.id === e.poi.id);
      if (spot) { e.tx = spot.x; e.ty = spot.y; }
    }
    if (!e.moving) {
      e.wait -= dt;
      if (e.wait <= 0) this.chooseLoungeTarget(e, room);
    }
    return { x: e.tx, y: e.ty };
  }

  update(dt) {
    for (const e of [...this.entities.values()]) {
      e.stateT += dt;
      const room = this.room(e);
      let target;
      if (e.compact && (e.leaving || !room)) e.compact = null;
      if (e.leaving || !room) target = e.door;
      else if (e.compact) { const bin = binSpot(room); target = { x: bin.standX, y: bin.y }; }
      else if (e.status === 'idle') target = this.wanderTarget(e, room, dt);
      else target = e.slot != null ? deskFeet(room, e.slot) : overflowSpot(room, e.spot ?? 0);

      const dx = target.x - e.x;
      const dy = target.y - e.y;
      const dist = Math.hypot(dx, dy);
      if (dist > ARRIVE) {
        const step = Math.min(dist, SPEED * dt);
        e.x += (dx / dist) * step;
        e.y += (dy / dist) * step;
        e.dir = Math.abs(dx) > Math.abs(dy) ? (dx < 0 ? 'left' : 'right') : (dy < 0 ? 'up' : 'down');
        e.walk += dt;
        e.moving = true;
        e.still = 0;
      } else {
        e.moving = false;
        e.still += dt;
      }

      if (e.compact) this.toss(e, room, dt);

      if (e.leaving && !e.moving) e.alpha -= dt * 3;
      else e.alpha = Math.min(1, e.alpha + dt * 3);
      if (e.leaving && e.alpha <= 0) {
        this.releasePoi(e);
        this.entities.delete(e.id);
        continue;
      }

      if (e.status === 'done' && !e.moving && !e.confetti && !e.leaving) {
        e.confetti = true;
        const colors = ['#5dff9a', '#ffd166', '#ff7ab6', '#7ad7ff'];
        for (let i = 0; i < 36; i++) {
          this.particles.push({
            x: e.x, y: e.y - 70, vx: this.rr(-90, 90), vy: this.rr(-190, -60), life: this.rr(1.2, 2.2), c: colors[i % 4],
          });
        }
      }
    }
    this.clock += dt;
    for (const p of this.particles) { p.x += p.vx * dt; p.y += p.vy * dt; p.vy += GRAVITY * dt; p.life -= dt; }
    for (const p of this.particles) if (p.paper && p.life <= 0) this.binHit.set(p.room, this.clock);
    this.particles = this.particles.filter((p) => p.life > 0);
  }

  // Ya junto a la papelera, de espaldas, lanza un papel cada poco hasta acabar (o se rinde si no llega).
  toss(e, room, dt) {
    const k = e.compact;
    k.age += dt;
    if (!e.moving) {
      e.dir = 'right';
      k.t += dt;
      k.next -= dt;
      if (k.next <= 0 && k.t < TOSS_TIME) {
        k.next = TOSS_EVERY;
        const bin = binSpot(room);
        const sx = e.x + 10; const sy = e.y - 40;
        const tx = bin.x + this.rr(-3, 3); const ty = bin.top + 4;
        this.particles.push({
          x: sx, y: sy, vx: (tx - sx) / PAPER_FLIGHT, vy: (ty - sy - 0.5 * GRAVITY * PAPER_FLIGHT ** 2) / PAPER_FLIGHT,
          life: PAPER_FLIGHT, c: '#f4f1e6', s: 7, paper: true, room: room.id,
        });
      }
    }
    if (k.t >= TOSS_TIME || k.age > 12) e.compact = null;
  }

  deskOccupant(roomId, slot) {
    for (const e of this.entities.values()) if (e.roomId === roomId && e.slot === slot && !e.leaving) return e;
    return null;
  }

  poiOccupant(roomId, poiId) {
    const id = this.poiOcc.get(`${roomId}:${poiId}`);
    return id ? this.entities.get(id) ?? null : null;
  }

  entityAt(x, y) {
    let best = null;
    for (const e of this.entities.values()) {
      if (e.alpha < 0.3) continue;
      if (Math.abs(x - e.x) < 30 && y > e.y - 70 && y < e.y + 12 && (!best || e.y > best.y)) best = e;
    }
    return best;
  }

  sorted() { return [...this.entities.values()].sort((p, q) => p.y - q.y); }
}
