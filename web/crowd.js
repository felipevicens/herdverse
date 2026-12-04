// La multitud: una entidad por agente de herdr. Aqui vive la logica (sin DOM): a donde va
// cada uno segun su estado, entradas y salidas por la puerta, y los puntos del lounge.
import {
  SlotBook, buildLayout, deskFeet, doorPosition, poiSpots, rugBounds, overflowSpot,
} from './layout.js';

const SPEED = 70;
const ARRIVE = 2;

export class Crowd {
  constructor({ rng = Math.random } = {}) {
    this.rng = rng;
    this.entities = new Map();
    this.slots = new SlotBook();
    this.layout = buildLayout([], new Map());
    this.hiddenAgents = 0;
    this.particles = [];
    this.poiOcc = new Map();
  }

  rr(a, b) { return a + this.rng() * (b - a); }

  room(e) { return this.layout.roomsById.get(e.roomId); }

  // Recibe la vista que publica el puente ({workspaces, agents, ...}).
  sync(view) {
    const byWs = new Map();
    for (const a of view.agents) {
      if (!byWs.has(a.workspace_id)) byWs.set(a.workspace_id, []);
      byWs.get(a.workspace_id).push(a);
    }
    this.layout = buildLayout(view.workspaces, byWs);
    this.hiddenAgents = view.agents.filter((a) => !this.layout.roomsById.has(a.workspace_id)).length;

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
      poi: null,
      leaving: false,
      alpha: 0,
      door,
      slot: null,
      spot: null,
      row: 0,
    };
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
      if (e.leaving || !room) target = e.door;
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
    for (const p of this.particles) { p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 320 * dt; p.life -= dt; }
    this.particles = this.particles.filter((p) => p.life > 0);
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
