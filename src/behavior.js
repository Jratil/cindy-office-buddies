// Characters ("actors") and what they do each tick: walk to their desk when there is work, go to
// the lounge when idle or done, pick staggered random activities there, and walk around
// furniture using the shared path planner.

import { hashStr, makeRng } from './util.js';
import { PathPlanner } from './path.js';

export const TILE = 24; // world (and art) pixels per tile
export const TICK_MS = 125; // 8 fps
const SPEED_PX_PER_TICK = 6; // a quarter tile per tick → 2 tiles per second
const ACTIVITY_MIN_MS = 25000;
const ACTIVITY_SPAN_MS = 50000;

/** Where an entity wants to be, given its status. */
export function desiredPlace(entity) {
  if (!entity) return 'exit';
  if (entity.kind === 'worker') return 'stool';
  switch (entity.status) {
    case 'running':
    case 'awaiting':
    case 'error':
    case 'offline':
      return 'desk';
    default:
      return 'rest';
  }
}

function tileOf(px) {
  return Math.floor(px / TILE);
}

export class Office {
  constructor(layout, opts = {}) {
    this.layout = layout;
    this.planner = new PathPlanner(layout.grid, opts.pathBudget || 900);
    this.actors = new Map();
    this.now = opts.now || 0;
    this.rngSeed = opts.seed || 1;
    this.firstSync = true;
    this.spotOwner = new Map(); // restSpot id → actor id
    this.stoolOwner = new Map(); // `${parent entity id}#${stool index}` → actor id
  }

  /** Within the settle window (first seconds of data), changes place people directly. */
  settling() {
    return this.settleUntil == null || this.now < this.settleUntil;
  }

  /** Swap in a new layout (team set changed). Actors keep their identity and re-plan. */
  setLayout(layout) {
    this.layout = layout;
    this.planner.setGrid(layout.grid);
    this.spotOwner.clear();
    this.stoolOwner.clear();
    for (const a of this.actors.values()) a.stool = null;
    if (this.settling()) {
      for (const a of this.actors.values()) {
        a.path = null;
        a.spot = null;
        const t = this._chooseTarget(a, a.leaving ? 'exit' : desiredPlace(a.entity));
        if (t) {
          this._place(a, t.x, t.y);
          a.target = t;
          this._arrive(a);
        } else a.target = null;
      }
      return;
    }
    for (const a of this.actors.values()) {
      const keepSpot = a.target && a.target.kind === 'rest' && a.target.spotId ? a.target.spotId : null;
      a.path = null;
      a.target = null;
      a.spot = null;
      // Snap to the nearest open tile in the new floor plan.
      const tx = tileOf(a.x);
      const ty = tileOf(a.y);
      const free = layout.grid.inBounds(tx, ty) && layout.grid.get(tx, ty) !== 1 ? { x: tx, y: ty } : layout.grid.nearestFree(tx, ty, 40);
      if (free) this._place(a, free.x, free.y);
      else if (layout.entrance) this._place(a, layout.entrance.x, layout.entrance.y);
      // People in the lounge keep their spot (ids are stable across rebuilds) instead of all
      // getting up and shuffling around because a desk was added somewhere else.
      if (keepSpot && !a.leaving && desiredPlace(a.entity) === 'rest') {
        const spot = (layout.restSpots || []).find((r) => r.id === keepSpot);
        if (spot && !this.spotOwner.has(spot.id)) {
          this.spotOwner.set(spot.id, a.id);
          a.spot = spot.id;
          const until = a.activityUntil;
          this._goto(a, { kind: 'rest', x: spot.x, y: spot.y, facing: spot.facing || 'down', activity: spot.activity, spotId: spot.id });
          if (a.mode === 'activity') a.activityUntil = Math.max(until, this.now + 1000);
        }
      }
    }
  }

  _place(a, tx, ty) {
    a.x = tx * TILE + TILE / 2;
    a.y = ty * TILE + TILE / 2;
  }

  /** Reconcile actors with the current model entities. */
  sync(entities, now) {
    this.now = now;
    // The settle window starts with the first snapshot that has anyone in it.
    if (this.settleUntil == null && entities.size) this.settleUntil = now + 6000;
    const seen = new Set();
    for (const e of entities.values()) {
      seen.add(e.id);
      let a = this.actors.get(e.id);
      if (!a) {
        a = this._spawn(e);
        this.actors.set(e.id, a);
      }
      if (a.leaving) {
        // Back before reaching the door: stay.
        a.leaving = false;
        a.target = null;
      }
      const prevStatus = a.entity ? a.entity.status : null;
      a.entity = e;
      if (prevStatus && prevStatus !== e.status) {
        a.changedAt = now;
        const urgent = e.status === 'awaiting' || e.status === 'error';
        if (this.settling() || urgent) {
          // Someone who needs the owner appears at their own desk at once, instead of walking
          // across other teams with a "?" or "!" over their head.
          this._release(a);
          const t = this._chooseTarget(a, desiredPlace(e));
          if (t) {
            this._place(a, t.x, t.y);
            a.target = t;
            this._arrive(a);
          }
        } else {
          a.target = null; // re-decide next tick: walk there
        }
      }
    }
    for (const [id, a] of this.actors) {
      if (!seen.has(id) && !a.leaving) {
        a.leaving = true;
        a.target = null;
        this._releaseStool(a);
        a.entity = { ...a.entity, status: 'idle' };
      }
    }
    this.firstSync = this.settling();
  }

  _spawn(e) {
    const seed = hashStr(e.id);
    const a = {
      id: e.id,
      entity: e,
      seed,
      rng: makeRng(seed ^ this.rngSeed),
      x: 0,
      y: 0,
      path: null,
      target: null,
      mode: 'standing',
      facing: 'down',
      spot: null,
      activity: null,
      activityUntil: 0,
      step: 0,
      leaving: false,
      changedAt: this.now,
      bornAt: this.now,
    };
    const place = desiredPlace(e);
    const L = this.layout;
    if (this.firstSync || !L.entrance) {
      // Initial load: everyone is already where they belong.
      const t = this._chooseTarget(a, place);
      if (t) {
        this._place(a, t.x, t.y);
        a.target = t;
        this._arrive(a);
        return a;
      }
    }
    const ent = L.entrance || { x: 1, y: 1 };
    this._place(a, ent.x, ent.y);
    return a;
  }

  _deskFor(a) {
    const L = this.layout;
    if (a.entity.kind === 'worker') {
      const d = L.desks.get(a.entity.parentId);
      const stools = (d && d.stools) || [];
      // Keep the stool already held; otherwise take the first free one beside the parent.
      let idx = a.stool && a.stool.parent === a.entity.parentId && this.stoolOwner.get(`${a.stool.parent}#${a.stool.idx}`) === a.id ? a.stool.idx : -1;
      if (idx < 0 || idx >= stools.length) {
        this._releaseStool(a);
        idx = stools.findIndex((_, i) => !this.stoolOwner.has(`${a.entity.parentId}#${i}`));
        if (idx < 0) return null;
        this.stoolOwner.set(`${a.entity.parentId}#${idx}`, a.id);
        a.stool = { parent: a.entity.parentId, idx };
      }
      const s = stools[idx];
      return { kind: 'stool', x: s.x, y: s.y, facing: s.facing || 'up' };
    }
    const d = L.desks.get(a.id);
    return d ? { kind: 'desk', x: d.seat.x, y: d.seat.y, facing: d.facing } : null;
  }

  _releaseStool(a) {
    if (a.stool && this.stoolOwner.get(`${a.stool.parent}#${a.stool.idx}`) === a.id) this.stoolOwner.delete(`${a.stool.parent}#${a.stool.idx}`);
    a.stool = null;
  }

  _chooseTarget(a, place) {
    const L = this.layout;
    if (place === 'stool') {
      // No free stool: the specialist waits off the floor instead of taking a lounge spot.
      const t = this._deskFor(a);
      a.benched = !t;
      return t;
    }
    if (place === 'desk') return this._deskFor(a) || this._restTarget(a);
    if (place === 'exit') return L.entrance ? { kind: 'exit', x: L.entrance.x, y: L.entrance.y, facing: 'down' } : null;
    return this._restTarget(a);
  }

  _restTarget(a) {
    const L = this.layout;
    // Moving on: give the current spot back first so nobody holds two.
    this._release(a);
    const spots = L.restSpots || [];
    const free = spots.filter((s) => !this.spotOwner.has(s.id) || this.spotOwner.get(s.id) === a.id);
    // Avoid repeating the last activity when there is a choice.
    const fresh = free.filter((s) => s.activity !== a.lastActivity);
    const pool = fresh.length ? fresh : free;
    if (pool.length) {
      const s = pool[Math.floor(a.rng() * pool.length)];
      this.spotOwner.set(s.id, a.id);
      a.spot = s.id;
      return { kind: 'rest', x: s.x, y: s.y, facing: s.facing || 'down', activity: s.activity, spotId: s.id };
    }
    // Lounge full: mill around on a free floor tile.
    const pts = L.wanderPoints || [];
    if (pts.length) {
      const p = pts[Math.floor(a.rng() * pts.length)];
      return { kind: 'rest', x: p.x, y: p.y, facing: 'down', activity: 'chat', spotId: null };
    }
    return null;
  }

  _release(a) {
    if (a.spot && this.spotOwner.get(a.spot) === a.id) this.spotOwner.delete(a.spot);
    a.spot = null;
  }

  _arrive(a) {
    const t = a.target;
    a.path = null;
    a.facing = t.facing || 'down';
    if (t.kind === 'desk' || t.kind === 'stool') {
      a.mode = 'sitting';
      a.activity = null;
    } else if (t.kind === 'rest') {
      a.mode = 'activity';
      a.activity = t.activity || 'chat';
      a.lastActivity = a.activity;
      a.activityUntil = this.now + ACTIVITY_MIN_MS + a.rng() * ACTIVITY_SPAN_MS;
    } else if (t.kind === 'exit') {
      a.mode = 'gone';
    } else {
      a.mode = 'standing';
    }
  }

  _goto(a, target) {
    this._releaseIfLeavingSpot(a, target);
    a.target = target;
    const from = { x: tileOf(a.x), y: tileOf(a.y) };
    if (from.x === target.x && from.y === target.y) {
      this._arrive(a);
      return;
    }
    a.mode = 'waiting';
    const id = a.id;
    if (this.reduced) {
      this._place(a, target.x, target.y);
      this._arrive(a);
      return;
    }
    this.planner.request(id, from, { x: target.x, y: target.y }, (path) => {
      const cur = this.actors.get(id);
      if (!cur || cur.target !== target) return;
      if (!path) {
        // Unreachable (should not happen with a connected floor plan): hop there.
        this._place(cur, target.x, target.y);
        this._arrive(cur);
        return;
      }
      cur.path = path;
      cur.mode = 'walking';
    });
  }

  _releaseIfLeavingSpot(a, target) {
    if (a.spot && (!target || target.spotId !== a.spot)) this._release(a);
  }

  /** Advance one tick (125 ms of simulated time). */
  tick(now) {
    this.now = now;
    this.planner.tick();
    for (const a of this.actors.values()) {
      a.step++;
      const want = a.leaving ? 'exit' : desiredPlace(a.entity);
      // Decide a target when needed.
      if (!a.target) {
        const t = this._chooseTarget(a, want);
        if (t) this._goto(a, t);
        continue;
      }
      const tk = a.target.kind;
      const atDeskWanted = (want === 'desk' && tk === 'desk') || (want === 'stool' && tk === 'stool');
      const restWanted = want === 'rest' && tk === 'rest';
      const exitWanted = want === 'exit' && tk === 'exit';
      if (!atDeskWanted && !restWanted && !exitWanted) {
        const t = this._chooseTarget(a, want);
        if (t) this._goto(a, t);
        continue;
      }
      if (a.mode === 'walking') this._walk(a);
      else if (a.mode === 'activity' && now >= a.activityUntil) {
        // Staggered: each actor's timer is independent and jittered.
        const t = this._restTarget(a);
        if (t) this._goto(a, t);
        else a.activityUntil = now + ACTIVITY_MIN_MS;
      }
    }
    for (const [id, a] of this.actors) if (a.mode === 'gone') {
      this._release(a);
      this._releaseStool(a);
      this.actors.delete(id);
    }
  }

  _walk(a) {
    let budget = SPEED_PX_PER_TICK;
    while (budget > 0 && a.path && a.path.length) {
      const next = a.path[0];
      const nx = next.x * TILE + TILE / 2;
      const ny = next.y * TILE + TILE / 2;
      const dx = nx - a.x;
      const dy = ny - a.y;
      const dist = Math.abs(dx) + Math.abs(dy);
      if (Math.abs(dx) > Math.abs(dy)) a.facing = dx > 0 ? 'right' : 'left';
      else if (dy !== 0) a.facing = dy > 0 ? 'down' : 'up';
      if (dist <= budget) {
        a.x = nx;
        a.y = ny;
        budget -= dist;
        a.path.shift();
      } else {
        a.x += Math.sign(dx) * Math.min(Math.abs(dx), budget);
        a.y += Math.sign(dy) * Math.min(Math.abs(dy), Math.max(0, budget - Math.abs(dx)));
        budget = 0;
      }
    }
    if (!a.path || !a.path.length) this._arrive(a);
  }

  /** Actors sorted for drawing (back to front). */
  drawOrder() {
    return [...this.actors.values()].filter((a) => !(a.benched && !a.target)).sort((p, q) => p.y - q.y || p.x - q.x);
  }
}

