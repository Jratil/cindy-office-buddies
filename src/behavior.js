// Characters ("actors") and what they do each tick: walk to their desk when there is work, go to
// the lounge when idle or done, pick staggered random activities there, and walk around
// furniture using the shared path planner.

import { hashStr, makeRng } from './util.js';
import { PathPlanner, TileGrid, TILE_BLOCKED, TILE_FREE } from './path.js';
import { CAT_AFTER_MS, MOMENT_MS, ERRAND_MAX_MS, DROP_MS, FILE_STAYS_MS, ERRAND_MAX_STEPS, longestWaiter, momentFor, bringsFile, returnsResult } from './cues.js';

export const TILE = 24; // world (and art) pixels per tile
export const TICK_MS = 125; // 8 fps
const SPEED_PX_PER_TICK = 6; // a quarter tile per tick → 2 tiles per second
const ERRAND_PX_PER_TICK = 10; // carrying a file, and hurrying back to work after: quicker
const ACTIVITY_MIN_MS = 25000;
const ACTIVITY_SPAN_MS = 50000;
// The cat going to a long wait's keyboard (cues.js): it runs there and strolls back.
const CAT_RUN_PX = 10;
const CAT_STROLL_PX = 4;
/** The cat's jump onto a desk, or down from it (ms). */
export const CAT_HOP_MS = 500;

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

const samePoint = (p, q) => Boolean(p) === Boolean(q) && (!p || (p.x === q.x && p.y === q.y));

/**
 * Whether two floor plans put every desk, stool, lounge spot, the cat's bed and the owner's office
 * with the line at its door in the same place: the same office, only stretched to another window
 * height (Office.extendFloor).
 */
export function sameSeats(a, b) {
  if (!a || !b || a.w !== b.w || !a.desks || !b.desks || !samePoint(a.catHome, b.catHome)) return false;
  if (a.desks.size !== b.desks.size) return false;
  for (const [id, d] of a.desks) {
    const e = b.desks.get(id);
    if (!e || !samePoint(d.seat, e.seat) || d.facing !== e.facing) return false;
    const s1 = d.stools || [];
    const s2 = e.stools || [];
    if (s1.length !== s2.length || s1.some((s, i) => !samePoint(s, s2[i]))) return false;
  }
  // The owner's office and the line at its door (layout.js placeMe), where there is one.
  if (Boolean(a.me) !== Boolean(b.me) || (a.me && !samePoint(a.me.seat, b.me.seat))) return false;
  const q1 = (a.me && a.me.queue) || [];
  const q2 = (b.me && b.me.queue) || [];
  if (q1.length !== q2.length || q1.some((q, i) => !samePoint(q, q2[i]))) return false;
  const r1 = a.restSpots || [];
  const r2 = b.restSpots || [];
  return r1.length === r2.length && r1.every((r, i) => r.id === r2[i].id && samePoint(r, r2[i]));
}

/** Which way someone on tile `t` faces to look at a desk (a rectangle of tiles). */
function facingToward(t, desk) {
  const dy = desk.y + desk.h / 2 - (t.y + 0.5);
  const dx = desk.x + desk.w / 2 - (t.x + 0.5);
  if (Math.abs(dy) >= 0.5) return dy < 0 ? 'up' : 'down';
  return dx < 0 ? 'left' : 'right';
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
    this.drops = new Map(); // desk owner id → a file just put down on that desk: { kind, at, until }
    this.cat = null;
    this._catInit(layout);
  }

  /**
   * Who stands in the line at the owner's door (layout.me.queue; owner, 2026-12-10: 「谁在等你，谁就走到
   * 你门口排队，先等的排前面」), in order: entity ids, as myoffice.js ownerQueue gives them. As many as
   * the line has places stand in it; the rest wait at their own desks. Their status and how long they
   * have waited stay as they are: only where they stand changes. Leaving the line (no longer waiting,
   * or the line moved on), they walk back where their status says.
   */
  setQueue(ids) {
    this.queueIds = Array.isArray(ids) ? ids.slice() : [];
  }

  /** Someone's place in the line at the owner's door (0 is at the door), or -1. */
  queueSlot(id) {
    const line = this.layout && this.layout.me && this.layout.me.queue;
    const i = line && this.queueIds ? this.queueIds.indexOf(id) : -1;
    return i >= 0 && i < line.length ? i : -1;
  }

  /** Where someone wants to be: in the line at the owner's door while waiting for them, else as desiredPlace says. */
  _want(a) {
    return a.entity && a.entity.status === 'awaiting' && this.queueSlot(a.id) >= 0 ? 'queue' : desiredPlace(a.entity);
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
    this._catRelayout();
    this.spotOwner.clear();
    this.stoolOwner.clear();
    for (const a of this.actors.values()) {
      a.stool = null;
      this._endErrand(a, true); // its way there was on the old floor plan
      a.holdUntil = 0;
    }
    if (this.settling()) {
      for (const a of this.actors.values()) {
        a.path = null;
        a.spot = null;
        const t = this._chooseTarget(a, a.leaving ? 'exit' : this._want(a));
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

  /**
   * The same office stretched to another window height (sameSeats): swap the floor plan in without
   * getting anyone up. Desks, stools, lounge spots and the cat's corner are where they were, so
   * whoever sits, rests or walks on open floor carries on. Only the bottom changed, the door with
   * it: someone headed out, standing where a new plant went, or with a way across a tile that is
   * no longer open floor plans again from where they are. Anything more changed: setLayout.
   */
  extendFloor(layout) {
    if (!sameSeats(this.layout, layout)) return this.setLayout(layout);
    const prev = this.layout;
    const grid = layout.grid;
    const open = (x, y) => grid.inBounds(x, y) && grid.get(x, y) !== TILE_BLOCKED;
    this.layout = layout;
    this.planner.setGrid(grid); // drops the searches under way: those people ask again below
    this._catKeep(prev, layout);
    for (const a of this.actors.values()) {
      if (a.mode === 'gone') continue;
      const tx = tileOf(a.x);
      const ty = tileOf(a.y);
      const moved = !open(tx, ty);
      if (moved) {
        const free = grid.nearestFree(tx, ty, 40) || layout.entrance;
        if (free) this._place(a, free.x, free.y);
        a.path = null;
      }
      const t = a.target;
      if (!t) continue; // tick picks one
      if (a.errand && a.errand.phase === 'go') {
        // Off with a file: on a way still open it carries on; else that errand is dropped, as on a
        // new floor plan (while its search is under way its target is only where it set off from).
        if (!moved && a.mode === 'walking' && a.path && a.path.every((p) => open(p.x, p.y)) && open(t.x, t.y)) continue;
        this._endErrand(a);
        continue; // tick picks what is next
      }
      if (t.kind === 'exit') {
        // On the way out: the door is in the bottom wall, which moved.
        const exit = this._chooseTarget(a, 'exit');
        if (exit) this._goto(a, exit);
        else {
          a.path = null;
          a.target = null;
        }
        continue;
      }
      const onTheWay = a.mode === 'walking' || a.mode === 'waiting';
      if (!onTheWay && !moved) continue; // sitting or on a break where they were
      if (!open(t.x, t.y)) {
        this._release(a);
        a.path = null;
        a.target = null;
        continue;
      }
      if (moved || a.mode === 'waiting' || !a.path || a.path.some((p) => !open(p.x, p.y))) this._goto(a, t);
    }
  }

  /**
   * extendFloor for the cat: its lounge did not move, so it carries on unless its corner changed.
   * Out to a long wait or on its way home it walks on the people's floor plan: a search that was
   * under way (dropped with the old floor) or a way across what is no longer open floor is asked again.
   */
  _catKeep(prev, layout) {
    const c = this.cat;
    const home = layout.catHome;
    const zone = c && home ? (layout.lounges || []).find((z) => home.x >= z.x && home.x < z.x + z.w && home.y >= z.y && home.y < z.y + z.h) || layout.lounge : null;
    let same = Boolean(c && zone && c.zone && zone.x === c.zone.x && zone.y === c.zone.y && zone.w === c.zone.w && zone.h === c.zone.h);
    for (let y = zone ? zone.y : 0; same && y < zone.y + zone.h; y++) {
      for (let x = zone.x; x < zone.x + zone.w; x++) {
        if (prev.grid.get(x, y) !== layout.grid.get(x, y)) {
          same = false;
          break;
        }
      }
    }
    if (!same) {
      this._catInit(layout, c);
      this._catRelayout();
      return;
    }
    Object.assign(c, { home, zone });
    const grid = layout.grid;
    const open = (x, y) => grid.inBounds(x, y) && grid.get(x, y) !== TILE_BLOCKED;
    const tx = tileOf(c.x);
    const ty = tileOf(c.y);
    const moved = !open(tx, ty);
    if (moved) {
      const free = grid.nearestFree(tx, ty, 40);
      if (free) {
        c.x = free.x * TILE + TILE / 2;
        c.y = free.y * TILE + TILE / 2;
      }
    }
    const v = c.visit;
    if (!v) return; // its usual life in the lounge, on its own floor plan
    const lost = moved || !c.path || c.path.some((p) => !open(p.x, p.y));
    if (v.phase === 'plan' || (v.phase === 'go' && lost)) this._catVisit(v.id, this.now);
    else if (v.phase === 'home' && lost) this._catHome(this.now);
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
    // Seen as it happens (cues.js): not what the first snapshots bring in, never with reduced motion.
    const live = !this.settling() && !this.reduced;
    const sent = []; // tasks a buddy has just sent: the buddy brings each a file
    const seen = new Set();
    for (const e of entities.values()) {
      seen.add(e.id);
      let a = this.actors.get(e.id);
      if (!a) {
        a = this._spawn(e);
        this.actors.set(e.id, a);
        if (live && bringsFile(e)) sent.push(e);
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
        // Done: a stretch and a little confetti; an error: smoke from the monitor. Once, briefly.
        const moment = live ? momentFor(prevStatus, e.status) : null;
        a.moment = moment ? { kind: moment, at: now, until: now + MOMENT_MS } : null;
        a.holdUntil = 0;
        if (urgent) this._endErrand(a, true); // needed at the desk: no errands now
        if (live && returnsResult(prevStatus, e)) this._queueErrand(a, { kind: 'result', to: `companion:${e.delegatedById}` }, now);
        // (Someone joining the line at the owner's door gets up and walks there, below.)
        if (moment === 'cheer' && a.target && (a.mode === 'sitting' || a.mode === 'activity' || a.mode === 'standing')) {
          // The stretch happens where they are; then on to the lounge (or with the result to the
          // buddy who sent the work).
          a.holdUntil = now + MOMENT_MS;
        } else if (this.settling() || (urgent && this._want(a) !== 'queue')) {
          // Someone who needs the owner appears at their own desk at once, instead of walking
          // across other teams with a "?" or "!" over their head.
          this._release(a);
          const t = this._chooseTarget(a, this._want(a));
          if (t) {
            this._place(a, t.x, t.y);
            a.target = t;
            this._arrive(a);
          }
        } else if (!a.errand) {
          a.target = null; // re-decide next tick: walk there (after an errand under way, when it is over)
        }
      }
    }
    for (const [id, a] of this.actors) {
      if (!seen.has(id) && !a.leaving) {
        a.leaving = true;
        this._endErrand(a, true);
        a.target = null;
        this._releaseStool(a);
        a.entity = { ...a.entity, status: 'idle' };
      }
    }
    // A buddy brings the work it has just sent a file, if it was in the office before (not someone
    // arriving with it, as when the demo is switched on).
    for (const e of sent) {
      const buddy = this.actors.get(`companion:${e.delegatedById}`);
      if (buddy && buddy.bornAt < now && !buddy.leaving) this._queueErrand(buddy, { kind: 'file', to: e.id }, now);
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
    const place = this._want(a);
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
    if (place === 'queue') {
      // Their place in the line at the owner's door: whatever spot or stool they had is free meanwhile.
      const slot = this.queueSlot(a.id);
      const spot = slot >= 0 ? L.me.queue[slot] : null;
      if (!spot) return this._deskFor(a) || this._restTarget(a);
      this._release(a);
      this._releaseStool(a);
      return { kind: 'queue', x: spot.x, y: spot.y, facing: spot.facing || 'up', slot };
    }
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
    a.hurry = false;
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
    } else if (t.kind === 'errand') {
      // Beside the desk with the file: put it down (cues.js DROP_MS), then the errand is over.
      a.mode = 'standing';
      if (a.errand) {
        a.errand.phase = 'drop';
        a.errand.dropAt = this.now;
      }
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
      if (a.moment && now >= a.moment.until) a.moment = null;
      if (a.holdUntil > now) continue; // stretching where they are after finishing (cues.js)
      if ((a.errand || (a.errands && a.errands.length)) && !a.leaving && this._errandTick(a, now)) continue;
      const want = a.leaving ? 'exit' : this._want(a);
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
      // In the line, at their own place in it (someone ahead left: step up).
      const queueWanted = want === 'queue' && tk === 'queue' && a.target.slot === this.queueSlot(a.id);
      if (!atDeskWanted && !restWanted && !exitWanted && !queueWanted) {
        const t = this._chooseTarget(a, want);
        if (t) this._goto(a, t);
        continue;
      }
      if (a.mode === 'walking') this._walk(a, a.hurry ? ERRAND_PX_PER_TICK : SPEED_PX_PER_TICK);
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
    for (const [id, d] of this.drops) if (now >= d.until) this.drops.delete(id);
    this._catTick(now);
  }

  // ── Errands: a file for the work a buddy sends, the result back (cues.js) ───────────────────
  // The buddy walks over with a file to the desk of a task it has just sent, puts it down and goes
  // back; whoever finishes a buddy's task takes the result to the buddy's desk, then goes on to the
  // lounge. Given up when there is no way there, when it takes too long, or when they are needed at
  // their own desk (a "?" or "!"): a small scene never keeps anyone from what they would be doing.

  _queueErrand(a, job, now) {
    if (!a.errands) a.errands = [];
    if (a.errands.length < 3) a.errands.push({ ...job, at: now });
  }

  /** Drop the errand under way (and with `all`, the ones waiting); returns null. */
  _endErrand(a, all = false) {
    if (a.errand && a.target && a.target.kind === 'errand') {
      a.target = null;
      a.path = null;
    }
    a.errand = null;
    a.carry = null;
    if (all) a.errands = null;
    return null;
  }

  _freeForErrand(a) {
    const s = a.entity && a.entity.status;
    return !a.leaving && a.mode !== 'gone' && !(a.benched && !a.target) && s !== 'awaiting' && s !== 'error' && s !== 'offline';
  }

  /** True while an errand moves them this tick (the usual rules wait). */
  _errandTick(a, now) {
    let er = a.errand;
    if (er && (now - er.startedAt > ERRAND_MAX_MS || !this.layout.desks.has(er.to))) er = this._endErrand(a);
    if (!er) {
      // What has waited too long (the page was hidden, they were busy) is dropped.
      while (a.errands && a.errands.length && now - a.errands[0].at > ERRAND_MAX_MS) a.errands.shift();
      if (!a.errands || !a.errands.length || !this._freeForErrand(a)) return false;
      er = this._startErrand(a, a.errands.shift(), now);
      if (!er) return false;
    }
    if (er.phase === 'go') {
      if (!a.target) {
        this._endErrand(a); // lost its way (nothing should do this): back to the usual rules
        return false;
      }
      if (a.mode === 'walking') this._walk(a, ERRAND_PX_PER_TICK);
      return true;
    }
    if (er.phase === 'drop' && now - er.dropAt >= DROP_MS) {
      this.drops.set(er.to, { kind: er.kind, at: now, until: now + FILE_STAYS_MS });
      this._endErrand(a);
      a.target = null; // and back to whatever they would be doing
      a.hurry = er.kind === 'file'; // a buddy hurries back to work (whoever brought a result takes a break)
      return false;
    }
    return true;
  }

  /** Set off with a file to the desk of `job.to`: to the tile beside its chair, facing the desk. */
  _startErrand(a, job, now) {
    const d = this.layout.desks.get(job.to);
    if (!d || job.to === a.id) return null;
    const from = { x: tileOf(a.x), y: tileOf(a.y) };
    const er = { ...job, phase: 'go', startedAt: now };
    this._release(a); // a lounge spot is given back: they are off
    a.errand = er;
    a.carry = job.kind;
    a.path = null;
    a.mode = 'waiting';
    a.target = { kind: 'errand', x: from.x, y: from.y, facing: a.facing };
    this.planner.request(a.id, from, d.seat, (path) => {
      const cur = this.actors.get(a.id);
      if (!cur || cur.errand !== er) return;
      if (!path || path.length > ERRAND_MAX_STEPS) {
        this._endErrand(cur); // no way there (or a very long one): skipped
        return;
      }
      const walk = path.slice(0, -1); // the chair is someone's: stop beside it
      const stop = walk.length ? walk[walk.length - 1] : from;
      cur.target = { kind: 'errand', x: stop.x, y: stop.y, facing: facingToward(stop, d.desk) };
      if (!walk.length) {
        this._arrive(cur);
        return;
      }
      cur.path = walk;
      cur.mode = 'walking';
    });
    return er;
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

  /** Clicked: a meow, and the cat stops for a moment to look up (not on its way to a long wait). */
  catMeow(now = this.now) {
    const c = this.cat;
    if (!c) return false;
    c.meowUntil = now + 1600;
    if (!c.visit && (c.mode === 'walk' || c.mode === 'sit')) {
      c.mode = 'sit';
      c.path = null;
      c.goal = null;
      c.until = Math.max(c.until, now + 2500);
    }
    return true;
  }

  // ── The cat and a long wait (cues.js) ─────────────────────────────────────────────────────
  // Someone has waited half an hour for the owner: the cat leaves its lounge, runs over and lies down
  // on their keyboard (the longest wait, when several), whether or not they are at their desk; when
  // that wait is over it hops down and strolls home to its usual life. When the office opens (and
  // with reduced motion) it is simply there already. c.visit: { id, phase, base, t0, next }, phase
  // 'plan' (waiting for a path) → 'go' → 'hop' (onto the desk) → 'on' → 'down' → 'home'.

  /** Whose keyboard the cat belongs on now (an entity), or null. */
  catWaiter(now = this.now) {
    const people = [];
    for (const a of this.actors.values()) if (!a.leaving && a.entity) people.push(a.entity);
    return longestWaiter(people, now, CAT_AFTER_MS, (e) => this.layout.desks.has(e.id));
  }

  /** A free floor tile beside a desk's chair, for the cat to jump up from (or the chair's own). */
  _beside(seat) {
    for (const [dx, dy] of [[0, 1], [1, 0], [-1, 0], [0, -1]]) if (this.layout.grid.get(seat.x + dx, seat.y + dy) === TILE_FREE) return { x: seat.x + dx, y: seat.y + dy };
    return { x: seat.x, y: seat.y };
  }

  /** Put the cat on `id`'s keyboard at once (first load, reduced motion, a rebuilt floor plan). */
  _catOnDesk(id, now) {
    const c = this.cat;
    const d = this.layout.desks.get(id);
    if (!d) return false;
    const base = this._beside(d.seat);
    c.visit = { id, phase: 'on', base, t0: now };
    c.x = base.x * TILE + TILE / 2;
    c.y = base.y * TILE + TILE / 2;
    Object.assign(c, { mode: 'visit', where: 'desk', path: null, goal: null, seat: null });
    return true;
  }

  /** Off to `id`'s keyboard from wherever the cat is. */
  _catVisit(id, now) {
    const c = this.cat;
    const d = this.layout.desks.get(id);
    if (!d) return;
    if (this.settling() || this.reduced) {
      this._catOnDesk(id, now);
      return;
    }
    const from = { x: tileOf(c.x), y: tileOf(c.y) };
    const v = { id, phase: 'plan', base: null, t0: now };
    c.visit = v;
    Object.assign(c, { mode: 'walk', where: 'floor', path: null, goal: null, seat: null });
    // On the people's floor plan: the cat leaves its lounge for this.
    this.planner.request('cat', from, d.seat, (path) => {
      if (this.cat !== c || c.visit !== v) return;
      if (!path) {
        // No way there: it stays home, and does not ask again for a while.
        c.visit = null;
        c.noWay = { id, until: this.now + 60000 };
        Object.assign(c, { mode: 'sit', until: this.now + 4000 });
        return;
      }
      c.path = path.slice(0, -1); // to beside the chair, then a jump onto the desk
      v.base = c.path.length ? c.path[c.path.length - 1] : from;
      v.phase = 'go';
    });
  }

  /** The wait is over: down from the desk, and home to its bed. */
  _catHome(now) {
    const c = this.cat;
    const v = c.visit;
    if (v && (v.phase === 'on' || v.phase === 'hop') && !this.reduced) {
      Object.assign(v, { phase: 'down', t0: now, next: null });
      return;
    }
    const back = { id: null, phase: 'home', base: null, t0: now };
    c.visit = back;
    Object.assign(c, { mode: 'walk', where: 'floor', path: null, goal: null });
    const settle = () => {
      c.visit = null;
      c.x = c.home.x * TILE + TILE / 2;
      c.y = c.home.y * TILE + TILE / 2;
      Object.assign(c, { mode: 'sleep', where: 'bed', path: null, until: now + 20000 + c.rng() * 20000 });
    };
    if (this.reduced) return settle();
    this.planner.request('cat', { x: tileOf(c.x), y: tileOf(c.y) }, c.home, (path) => {
      if (this.cat !== c || c.visit !== back) return;
      if (!path) settle();
      else c.path = path;
    });
  }

  /** Move the cat along its path by `budget` px; true when it has got there. */
  _catAlong(budget) {
    const c = this.cat;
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
    return !c.path.length;
  }

  /** True while a long wait has the cat (its usual life is on hold). */
  _catVisitTick(now) {
    const c = this.cat;
    const who = this.catWaiter(now);
    const want = who && !(c.noWay && c.noWay.id === who.id && now < c.noWay.until) ? who.id : null;
    const v = c.visit;
    // Where it belongs has changed: someone else has waited longer, or the wait is over.
    if (!v || v.phase === 'home') {
      if (want) this._catVisit(want, now);
    } else if (v.phase === 'down') {
      v.next = want;
    } else if (v.id !== want) {
      if ((v.phase === 'on' || v.phase === 'hop') && !this.reduced) Object.assign(v, { phase: 'down', t0: now, next: want });
      else if (want) this._catVisit(want, now);
      else this._catHome(now);
    }
    const cur = c.visit;
    if (!cur) return false;
    if (cur.phase === 'go') {
      if (this._catAlong(CAT_RUN_PX)) Object.assign(cur, { phase: 'hop', t0: now });
    } else if (cur.phase === 'hop') {
      if (now - cur.t0 >= CAT_HOP_MS) {
        cur.phase = 'on';
        Object.assign(c, { mode: 'visit', where: 'desk' });
      }
    } else if (cur.phase === 'down') {
      if (now - cur.t0 >= CAT_HOP_MS) {
        c.where = 'floor';
        if (cur.next) this._catVisit(cur.next, now);
        else this._catHome(now);
      }
    } else if (cur.phase === 'home' && c.path && this._catAlong(CAT_STROLL_PX)) {
      c.visit = null;
      Object.assign(c, { mode: 'sleep', where: 'bed', until: now + 20000 + c.rng() * 20000 });
    }
    return true;
  }

  /** A new floor plan: the cat stays on the keyboard it was on, if that desk is still there; else home. */
  _catRelayout() {
    const c = this.cat;
    const v = c && c.visit;
    if (!v) return;
    c.visit = null;
    if (v.phase === 'on' && this.layout.desks.has(v.id) && this._catOnDesk(v.id, this.now)) return;
    c.x = c.home.x * TILE + TILE / 2;
    c.y = c.home.y * TILE + TILE / 2;
    Object.assign(c, { mode: 'sleep', where: 'bed', path: null, goal: null, until: this.now + 20000 });
  }

  _catTick(now) {
    const c = this.cat;
    if (!c) return;
    c.step++;
    this.catPlanner.tick();
    if (this._catVisitTick(now)) return;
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
      if (this._catAlong(3)) this._catArrive(); // half a person's pace
      return;
    }
    if (now >= c.until && c.mode !== 'petted') this._catNext();
  }

  _walk(a, speed = SPEED_PX_PER_TICK) {
    let budget = speed;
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
    if (a.activity === 'cat' && this.cat && this.cat.visit) return 'daydream'; // the cat is out on someone's keyboard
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

