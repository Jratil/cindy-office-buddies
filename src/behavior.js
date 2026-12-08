// Characters ("actors") and what they do each tick: walk to their desk when there is work, go to
// the lounge when idle or done, pick staggered random activities there, and walk around
// furniture using the shared path planner.

import { hashStr, makeRng } from './util.js';
import { PathPlanner, TileGrid, TILE_BLOCKED } from './path.js';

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
    this.cat = null;
    this._catInit(layout);
  }

  /** Within the settle window (first seconds of data), changes place people directly. */
  settling() {
    return this.settleUntil == null || this.now < this.settleUntil;
  }

  /** Swap in a new layout (team set changed). Actors keep their identity and re-plan. */
  setLayout(layout) {
    this.layout = layout;
    this.planner.setGrid(layout.grid);
    this._catInit(layout, this.cat);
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
          this._goto(a, { kind: 'rest', x: spot.x, y: spot.y, facing: spot.facing || 'down', activity: spot.activity, spotId: spot.id, sit: Boolean(spot.sit) });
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
      return { kind: 'stool', x: s.x, y: s.y, facing: s.facing || 'up', half: Boolean(s.half) };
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
      return { kind: 'rest', x: s.x, y: s.y, facing: s.facing || 'down', activity: s.activity, spotId: s.id, sit: Boolean(s.sit) };
    }
    // Lounge full: mill around on a free floor tile.
    const pts = L.wanderPoints || [];
    if (pts.length) {
      const p = pts[Math.floor(a.rng() * pts.length)];
      return { kind: 'rest', x: p.x, y: p.y, facing: 'down', activity: 'daydream', spotId: null };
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
    this._catTick(now);
  }

  // ── The office cat ─────────────────────────────────────────────────────────────────────
  // Purely decorative: not an entity, never counted or announced. It lives in the lounge with the
  // cat bed: sleeps there, naps on a free sofa seat, wanders, rubs against people taking a break,
  // and comes back to its bed to be petted when someone sits down by it. With reduced motion it
  // just sleeps in its bed.

  _catInit(layout, prev = null) {
    const home = layout && layout.catHome;
    if (!home) {
      this.cat = null;
      return;
    }
    const zone = (layout.lounges || []).find((z) => home.x >= z.x && home.x < z.x + z.w && home.y >= z.y && home.y < z.y + z.h) || layout.lounge;
    // The cat plans its own walks on a copy of the floor where everything outside its lounge is a
    // wall, so it never takes a short cut through a corridor or another area.
    const grid = new TileGrid(layout.grid.w, layout.grid.h);
    grid.fillRect(0, 0, grid.w, grid.h, TILE_BLOCKED);
    if (zone) for (let y = zone.y; y < zone.y + zone.h; y++) for (let x = zone.x; x < zone.x + zone.w; x++) grid.set(x, y, layout.grid.get(x, y));
    this.catPlanner = new PathPlanner(grid, 300);
    if (prev && prev.zone && zone && prev.zone.w === zone.w && prev.zone.theme === zone.theme && prev.zone.h === zone.h) {
      // Same lounge, maybe moved (a desk added elsewhere): the cat stays where it was in it.
      const dx = (zone.x - prev.zone.x) * TILE;
      const dy = (zone.y - prev.zone.y) * TILE;
      Object.assign(prev, { home, zone, x: prev.x + dx, y: prev.y + dy });
      if (prev.mode === 'walk') {
        prev.mode = 'sit';
        prev.path = null;
        prev.goal = null;
        prev.until = this.now + 1500;
      }
      this.cat = prev;
      return;
    }
    const c = {
      home,
      zone,
      x: home.x * TILE + TILE / 2,
      y: home.y * TILE + TILE / 2,
      mode: 'sleep',
      where: 'bed', // 'bed' | 'sofa' | 'floor'
      facing: 'left',
      until: this.now + 30000 + (hashStr('cat') % 30000),
      path: null,
      goal: null,
      seat: null,
      meowUntil: prev ? prev.meowUntil : 0,
      step: 0,
      rng: makeRng(hashStr('cat:' + home.x + ',' + home.y)),
    };
    this.cat = c;
  }

  /** Free floor tiles in the cat's lounge (the cat goes anywhere people can walk). */
  _catTiles() {
    const c = this.cat;
    const L = this.layout;
    const out = [];
    const z = c.zone;
    if (!z) return out;
    for (let y = z.y; y < z.y + z.h; y++) for (let x = z.x; x < z.x + z.w; x++) if (L.grid.get(x, y) === 0) out.push({ x, y });
    return out;
  }

  _catGo(goal, tile) {
    const c = this.cat;
    const from = { x: tileOf(c.x), y: tileOf(c.y) };
    c.goal = goal;
    c.mode = 'walk';
    c.path = null;
    c.where = 'floor';
    if (from.x === tile.x && from.y === tile.y) {
      this._catArrive();
      return;
    }
    const want = goal;
    this.catPlanner.request('cat', from, tile, (path) => {
      if (!this.cat || this.cat !== c || c.goal !== want || c.mode !== 'walk') return;
      if (!path) {
        c.mode = 'sit';
        c.until = this.now + 4000;
        return;
      }
      c.path = path;
    });
  }

  _catArrive() {
    const c = this.cat;
    const g = c.goal || {};
    c.path = null;
    c.goal = null;
    const jitter = (min, span) => this.now + min + c.rng() * span;
    if (g.kind === 'bed') {
      c.where = 'bed';
      c.mode = 'sleep';
      c.until = jitter(40000, 50000);
    } else if (g.kind === 'sofa') {
      c.where = 'sofa';
      c.seat = g.spotId;
      c.mode = 'sleep';
      c.until = jitter(30000, 40000);
    } else if (g.kind === 'rub') {
      c.mode = 'rub';
      c.facing = g.facing;
      c.until = jitter(5000, 4000);
    } else {
      c.mode = 'sit';
      c.facing = c.rng() < 0.5 ? 'left' : 'right';
      c.until = jitter(5000, 9000);
    }
  }

  /** Who is petting the cat right now (someone at the lounge's cat spot), if anyone. */
  _catPetter() {
    for (const a of this.actors.values()) if (a.mode === 'activity' && a.activity === 'cat' && !a.leaving) return a;
    return null;
  }

  _catNext() {
    const c = this.cat;
    const L = this.layout;
    const r = c.rng();
    const z = c.zone;
    const inLounge = (a) => z && a.x >= z.x * TILE && a.x < (z.x + z.w) * TILE && a.y >= z.y * TILE && a.y < (z.y + z.h) * TILE;
    if (r < 0.22) return this._catGo({ kind: 'bed' }, c.home);
    if (r < 0.37) {
      // A free sofa seat in its lounge.
      const seats = (L.restSpots || []).filter((s) => s.sit && !this.spotOwner.has(s.id) && z && s.x >= z.x && s.x < z.x + z.w && s.y >= z.y && s.y < z.y + z.h);
      if (seats.length) {
        const s = seats[Math.floor(c.rng() * seats.length)];
        return this._catGo({ kind: 'sofa', spotId: s.id }, { x: s.x, y: s.y });
      }
    }
    if (r < 0.62) {
      // Rub against someone taking a break in this lounge.
      const people = [...this.actors.values()].filter((a) => a.mode === 'activity' && inLounge(a));
      if (people.length) {
        const a = people[Math.floor(c.rng() * people.length)];
        const ax = tileOf(a.x);
        const ay = tileOf(a.y);
        const ok = (x, y) => L.grid.get(x, y) === 0 && x >= z.x && x < z.x + z.w && y >= z.y && y < z.y + z.h;
        for (const [dx, facing] of [[-1, 'right'], [1, 'left']]) {
          if (ok(ax + dx, ay)) return this._catGo({ kind: 'rub', facing }, { x: ax + dx, y: ay });
        }
        if (ok(ax, ay + 1)) return this._catGo({ kind: 'rub', facing: 'left' }, { x: ax, y: ay + 1 });
      }
    }
    const tiles = this._catTiles();
    if (tiles.length) return this._catGo({ kind: 'floor' }, tiles[Math.floor(c.rng() * tiles.length)]);
    return this._catGo({ kind: 'bed' }, c.home);
  }

  /** Clicked: a meow, and the cat stops for a moment to look up. */
  catMeow(now = this.now) {
    const c = this.cat;
    if (!c) return false;
    c.meowUntil = now + 1600;
    if (c.mode === 'walk' || c.mode === 'sit') {
      c.mode = 'sit';
      c.path = null;
      c.goal = null;
      c.until = Math.max(c.until, now + 2500);
    }
    return true;
  }

  _catTick(now) {
    const c = this.cat;
    if (!c) return;
    c.step++;
    this.catPlanner.tick();
    if (this.reduced) {
      // No wandering with reduced motion: asleep in its bed.
      c.x = c.home.x * TILE + TILE / 2;
      c.y = c.home.y * TILE + TILE / 2;
      c.mode = 'sleep';
      c.where = 'bed';
      c.path = null;
      return;
    }
    const petter = this._catPetter();
    if (petter) {
      // Someone sat down by the bed: come back and be petted.
      if (c.where === 'bed' && c.mode !== 'walk') {
        c.mode = 'petted';
        c.facing = petter.x > c.x ? 'right' : 'left';
        c.until = now + 1000;
        return;
      }
      if (!(c.mode === 'walk' && c.goal && c.goal.kind === 'bed')) this._catGo({ kind: 'bed' }, c.home);
    } else if (c.mode === 'petted') {
      c.mode = 'sleep';
      c.until = now + 20000 + c.rng() * 20000;
    }
    // A person wants the sofa seat the cat is napping on: it hops off.
    if (c.where === 'sofa' && c.seat && this.spotOwner.has(c.seat)) {
      c.where = 'floor';
      c.seat = null;
      this._catNext();
      return;
    }
    if (c.mode === 'walk') {
      if (!c.path) return; // waiting for the planner
      let budget = 3; // half a person's pace
      while (budget > 0 && c.path.length) {
        const n = c.path[0];
        const nx = n.x * TILE + TILE / 2;
        const ny = n.y * TILE + TILE / 2;
        const dx = nx - c.x;
        const dy = ny - c.y;
        if (dx) c.facing = dx > 0 ? 'right' : 'left';
        const dist = Math.abs(dx) + Math.abs(dy);
        if (dist <= budget) {
          c.x = nx;
          c.y = ny;
          budget -= dist;
          c.path.shift();
        } else {
          if (dx) c.x += Math.sign(dx) * Math.min(Math.abs(dx), budget);
          else c.y += Math.sign(dy) * Math.min(Math.abs(dy), budget);
          budget = 0;
        }
      }
      if (!c.path.length) this._catArrive();
      return;
    }
    if (now >= c.until && c.mode !== 'petted') this._catNext();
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

  /**
   * What someone on a break is seen doing (icon, pose, hover card). Chatting needs someone to chat
   * with: alone on a chat spot, they are daydreaming instead.
   */
  shownActivity(a) {
    if (!a || a.mode !== 'activity' || !a.activity) return null;
    if (a.activity !== 'chat') return a.activity;
    for (const b of this.actors.values()) {
      if (b === a || b.mode !== 'activity' || b.leaving) continue;
      if (Math.abs(b.x - a.x) <= 2 * TILE && Math.abs(b.y - a.y) <= TILE) return 'chat';
    }
    return 'daydream';
  }

  /** Actors sorted for drawing (back to front). */
  drawOrder() {
    return [...this.actors.values()].filter((a) => !(a.benched && !a.target)).sort((p, q) => p.y - q.y || p.x - q.x);
  }
}

