// Characters ("actors") and what they do each tick: walk to their desk when there is work, go to
// the lounge when idle or done, pick staggered random activities there, and walk around
// furniture using the shared path planner.

import { hashStr, makeRng } from './util.js';
import { PathPlanner, TileGrid, TILE_BLOCKED, TILE_FREE, findPath } from './path.js';
import { CAT_AFTER_MS, MOMENT_MS, ERRAND_MAX_MS, DROP_MS, FILE_STAYS_MS, ERRAND_MAX_STEPS, longestWaiter, momentFor, bringsFile, returnsResult, dayKey } from './cues.js';
import { lunchLeaving, lunchBack, lunchOut, lunchGroup, teaTime, LUNCH_GAP_MS, LUNCH_GAP_SPAN_MS, TEA_DRINK_MS, TEA_DRINK_SPAN_MS, TEA_FETCH_GAP_MS } from './routines.js';
import { isArrival, isNewProject, claps, CLAP_MS } from './newcomers.js';
import { GREET_MS } from './away.js';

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
// Petting the cat (Office.petCat): a click rolls it on its back for a while; a press held on it
// keeps it purring until a moment after the hold's last frame; with reduced motion it only sits
// up, pleased, for a moment.
export const PET_ROLL_MS = 2400;
export const PET_STILL_MS = 1600;
const PET_HOLD_MS = 300;
/** How long the cat eats at its bowl (Office.feedCat). */
export const CAT_EAT_MS = 6000;
/** Taking a cup out of the bag, and the courier putting the bag down (ms). */
export const TEA_PICK_MS = 1000;
export const COURIER_DROP_MS = 1200;
/**
 * The tea down on the table, whoever brought it stays by it this long, 「下午茶到啦」 over their head (render.js),
 * before they go; the first one gets up for a cup once that has been read.
 */
export const COURIER_CALL_MS = 8000;
export const TEA_CALL_READ_MS = 1500;
/**
 * Santa's sleigh: the reindeer leads the way and the sleigh comes this far behind it along the same way,
 * middle to middle (px); quicker than walking.
 */
export const SLEIGH_BEHIND = 48;
const SLEIGH_PX_PER_TICK = 9;
const SLEIGH_HALF = 22; // half the length of the longer one, side on (px)
/**
 * In front of the table it stops with its middle this far right of the table's (px), two rows below it:
 * what Santa says goes over his head (render.js), just right of the tea on the table.
 */
const SLEIGH_BERTH_PX = 34;
/** Rows below the front door it comes from, and goes to: out of the picture, the sleigh behind the reindeer too. */
const SLEIGH_FROM_ROWS = 3;
const SLEIGH_TO_ROWS = 5;
// A new colleague (newcomers.js) sits a moment at their desk once the box is down.
const UNPACK_MS = 2500;
// Two movers carrying a new project's desk in (newcomers.js): slower than walking, the second one
// this far behind the first along the way, and this long to put it down where it goes.
const MOVER_PX_PER_TICK = 5;
export const MOVER_GAP = 40;
export const PUT_DOWN_MS = 800;
// The owner walking over to whoever they answered (Office.ownerVisit).
/** The owner's pat on the shoulder and handing over the note (ms). */
export const PAT_MS = 1600;
/** How long the "!" stays over the one answered (ms), from the pat. */
export const ACK_MS = 1800;
const OWNER_MAX_STEPS = 160; // a longer way is not walked
const OWNER_LEG_MS = 45000; // one stretch of the walk taking longer than this: back in the chair
const OWNER_WAIT_MS = 6000; // waiting by someone's desk for them before the note is left there anyway
const OWNER_STOPS_MAX = 4; // answers in a row visited in turn, at most this many waiting
const OWNER_RETARGETS = 3; // times the owner turns after someone on the move
// Someone answered while standing in the line at the owner's door waits there at most this long for
// the owner to come out to them (_holdAtDoor); the pat ends it sooner.
const OWNER_HOLD_MS = 12000;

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

/** The middle of tile column or row `n`, world px. */
const centre = (n) => n * TILE + TILE / 2;
/** The open floor nearest to where `o` is (the tile it is on where that is open), else the front door. */
const openNear = (layout, o) => layout.grid.nearestFree(tileOf(o.x), tileOf(o.y), 40) || layout.entrance;

function tileOf(px) {
  return Math.floor(px / TILE);
}

const samePoint = (p, q) => Boolean(p) === Boolean(q) && (!p || (p.x === q.x && p.y === q.y));

/**
 * Whether two floor plans put every desk, stool, lounge spot, the cat's bed and bowl and the owner's
 * office with the line at its door in the same place: the same office, only stretched to another
 * window height (Office.extendFloor).
 */
export function sameSeats(a, b) {
  if (!a || !b || a.w !== b.w || !a.desks || !b.desks || !samePoint(a.catHome, b.catHome) || !samePoint(a.catBowl, b.catBowl)) return false;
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

/**
 * Where along a mover's way (pts, cum, len: world px) `u` px from the door is, and the way they face
 * there: along the way, or back along it when `back`.
 */
function pointAlong(m, u, back) {
  const pts = m.pts;
  if (pts.length < 2) return { x: pts[0].x, y: pts[0].y, facing: 'up' };
  let i = 1;
  while (i < pts.length - 1 && m.cum[i] < u) i++;
  const p = pts[i - 1];
  const q = pts[i];
  const seg = m.cum[i] - m.cum[i - 1] || 1;
  const k = Math.max(0, Math.min(1, (u - m.cum[i - 1]) / seg));
  const dx = (q.x - p.x) * (back ? -1 : 1);
  const dy = (q.y - p.y) * (back ? -1 : 1);
  const facing = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : dy > 0 ? 'down' : 'up';
  return { x: Math.round(p.x + (q.x - p.x) * k), y: Math.round(p.y + (q.y - p.y) * k), facing };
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
    // The office's day (routines.js): lunch at noon, afternoon tea at three. Off unless the page turns
    // it on (app.js), so an office built for a test or a comparison keeps to what it always did.
    this.routines = false;
    this.routineAt = 0; // the last tick's time: a jump means the clock moved on (a page hidden a while, a demo time)
    this.lunchNext = 0; // when the next group may set off for lunch
    this.teaDay = null; // the day the milk tea came (or would have)
    this.teaNext = 0; // when the next person may go for a cup
    this.tea = null; // the bag on the table: { day, x, y, sides, at }
    // Bringing it: { x, y, path, phase, facing, table, stand, carry, step, holds }. `sled`: Santa's sleigh
    // behind his reindeer (which is then what x, y and path are of): { x, y, facing, path }.
    this.courier = null;
    this.santa = null; // the page's: () => whether Santa brings it today (app.js, routines.js santaTea)
    this.moves = new Map(); // team id → two movers carrying its desk in (newcomers.js; movers below)
    this.cat = null;
    this._catInit(layout);
  }

  /**
   * Who stands in the line at the owner's door (layout.me.queue), in order: entity ids, as
   * myoffice.js ownerQueue gives them. As many as the line has places stand in it; the rest wait at
   * their own desks. Their status and how long they have waited stay as they are: only where they
   * stand changes. Leaving the line (no longer waiting, or the line moved on), they walk back where
   * their status says.
   */
  setQueue(ids) {
    const next = Array.isArray(ids) ? ids.slice() : [];
    // Someone the owner is coming out to keeps their place until the pat (_holdAtDoor), even when the
    // answer has them back at work already: nobody steps into it meanwhile.
    for (const a of this.actors.values()) {
      if (!a.ownerHold || a.ownerHold.slot < 0 || next.includes(a.id)) continue;
      next.splice(Math.min(a.ownerHold.slot, next.length), 0, a.id);
    }
    this.queueIds = next;
  }

  /** Someone's place in the line at the owner's door (0 is at the door), or -1. */
  queueSlot(id) {
    const line = this.layout && this.layout.me && this.layout.me.queue;
    const i = line && this.queueIds ? this.queueIds.indexOf(id) : -1;
    return i >= 0 && i < line.length ? i : -1;
  }

  /**
   * Where someone wants to be: in the line at the owner's door while waiting for them; out for lunch,
   * or off for a cup of milk tea, while free (routines.js); else as desiredPlace says.
   */
  _want(a) {
    if (a.carry === 'box' && !a.leaving) return 'desk'; // a new colleague takes their box to their desk first
    const place = desiredPlace(a.entity);
    if (place === 'rest' && a.lunch) return 'out';
    if (place === 'rest' && a.teaRun) return 'tea';
    return a.entity && a.entity.status === 'awaiting' && this.queueSlot(a.id) >= 0 ? 'queue' : place;
  }

  /**
   * The owner is back after a while away (away.js): whoever stands in the line at their door waves
   * for a moment (the waving of cues.js). Not with reduced motion. Returns how many wave.
   */
  greet(now = this.now, ms = GREET_MS) {
    if (this.reduced) return 0;
    let n = 0;
    for (const a of this.actors.values()) {
      if (a.leaving || !a.target || a.target.kind !== 'queue' || this.queueSlot(a.id) < 0) continue;
      a.greetUntil = now + ms;
      n++;
    }
    return n;
  }

  // ── The owner walks over ─────────────────────────────────────────────────────────────
  // After an answer sent from the side panel, the owner's little person gets up, walks out of their
  // office to the one answered (their desk, or wherever they are: in the line at the door, on the
  // way back to work), pats them on the shoulder and hands over a note (left on their desk when it is
  // there), walks back and sits down; over the other's head the "?" gives way to a brief "!" (ack).
  // Only a scene: the answer went when it was clicked, and a failed one is not walked. Answers in a
  // row are visited in turn before going home. Not with reduced motion. Given up (back in the chair)
  // when there is no way or a long one, when a stretch takes too long, or when the office is rebuilt
  // with the owner's office elsewhere; a new floor of the same office only re-plans the way.

  /** Walk over to `id` (an entity in the office), or add them to the walk under way. */
  ownerVisit(id, now = this.now) {
    const L = this.layout;
    if (this.reduced || !L || !L.me || !this.actors.has(id)) return false;
    const w = this.ownerWalk;
    if (w) {
      if (w.to === id || w.stops.includes(id)) return true;
      if (w.stops.length >= OWNER_STOPS_MAX) return false;
      w.stops.push(id);
      this._holdAtDoor(this.actors.get(id), now);
      if (w.phase === 'back') this._ownerNext(now); // on the way home: turn round
      return true;
    }
    this._holdAtDoor(this.actors.get(id), now);
    const seat = L.me.seat;
    this.ownerWalk = {
      id: 'me', x: seat.x * TILE + TILE / 2, y: seat.y * TILE + TILE / 2, path: null, mode: 'waiting', facing: 'down', step: 0,
      phase: 'go', to: null, stops: [id], carry: null, legAt: now, phaseAt: now, goal: null, turns: 0,
    };
    this._ownerNext(now);
    return true;
  }

  /** Whether the owner is out of their chair. */
  ownerAway() {
    return Boolean(this.ownerWalk);
  }

  /** On to the next one answered, or home when nobody is left. */
  _ownerNext(now) {
    const w = this.ownerWalk;
    if (!w) return;
    while (w.stops.length) {
      if (this._ownerGo(w.stops.shift(), now)) return;
    }
    this._ownerHome(now);
  }

  /**
   * Where to find someone answered: in the line at the owner's door while they stand in it (right
   * outside); else at their own desk, where they go back to work, even when they are out with a
   * file or on a break; without a desk, where they are headed or stand.
   */
  _placeOf(a) {
    if (a.ownerHold) return { x: a.ownerHold.x, y: a.ownerHold.y }; // waiting at the door for the owner
    if (a.target && a.target.kind === 'queue') return { x: a.target.x, y: a.target.y };
    const d = this.layout.desks.get(a.id);
    if (d) return { x: d.seat.x, y: d.seat.y };
    if (a.target && a.mode !== 'gone') return { x: a.target.x, y: a.target.y };
    return { x: tileOf(a.x), y: tileOf(a.y) };
  }

  /** Set off to `id`: beside where they are (or are headed), facing them. False when they are gone. */
  _ownerGo(id, now, turning = false) {
    const w = this.ownerWalk;
    const a = this.actors.get(id);
    if (!w || !a || a.leaving || a.mode === 'gone') return false;
    if (!turning) this._holdAtDoor(a, now); // still at the door (a later stop): wait there from now on
    const goal = this._placeOf(a);
    if (!turning) {
      w.turns = 0;
      w.legAt = now;
    }
    Object.assign(w, { phase: 'go', to: id, carry: 'note', goal, path: null, mode: 'waiting', phaseAt: now });
    const from = { x: tileOf(w.x), y: tileOf(w.y) };
    // Where to stand: open floor right beside them, out of the owner's office (not hidden behind its
    // glass front) and not someone else's place in the line, the nearest such; else the last step
    // of the way to them.
    const stand = this._besideFor(goal, from, id);
    const ask = (w.ask = {});
    this.planner.request('me', from, stand || goal, (path) => {
      if (this.ownerWalk !== w || w.ask !== ask) return;
      if (!path || path.length > OWNER_MAX_STEPS) {
        this._ownerNext(this.now); // no way there (or a very long one): the next, or home
        return;
      }
      const walk = stand ? path : path.slice(0, -1); // they stand (or sit) there: stop beside them
      const stop = walk.length ? walk[walk.length - 1] : from;
      w.face = facingToward(stop, { x: goal.x, y: goal.y, w: 1, h: 1 });
      if (!walk.length) {
        this._ownerArrived(this.now);
        return;
      }
      w.path = walk;
      w.mode = 'walking';
    });
    return true;
  }

  /** A tile to stand on beside `goal` (see _ownerGo), or null. */
  _besideFor(goal, from, id) {
    const L = this.layout;
    const grid = L.grid;
    const me = L.me;
    const inMine = (p) => Boolean(me) && p.x >= me.x && p.x < me.x + me.w && p.y >= me.y && p.y < me.y + me.h;
    const line = (me && me.queue) || [];
    const taken = (p) => line.some((q, i) => q.x === p.x && q.y === p.y && this.queueIds && this.queueIds[i] && this.queueIds[i] !== id);
    // Beside them first (seen side by side, clear of the name tags drawn under the line), then behind.
    const cands = [[1, 0], [-1, 0], [0, 1], [0, -1]]
      .map(([dx, dy]) => ({ x: goal.x + dx, y: goal.y + dy }))
      .filter((p) => grid.isFree(p.x, p.y) && !inMine(p) && !taken(p));
    cands.sort((p, q) => Math.abs(p.x - from.x) + Math.abs(p.y - from.y) - (Math.abs(q.x - from.x) + Math.abs(q.y - from.y)));
    return cands[0] || null;
  }

  /** Whether someone stands in (or right by) the line at the owner's door: within a tile of one of its places. */
  _atDoor(a) {
    const line = (this.layout && this.layout.me && this.layout.me.queue) || [];
    const x = tileOf(a.x);
    const y = tileOf(a.y);
    return line.some((q) => Math.abs(q.x - x) <= 1 && Math.abs(q.y - y) <= 1);
  }

  /**
   * Someone answered while they stand in the line at the owner's door waits right there for the owner:
   * the answer often has them back at work (their status changes) before the owner is out of the
   * office, and they walked off to their desk, an errand or the lounge with the owner sent after them,
   * or the owner went to their desk while they still stood at the door. Now they stay where they stand
   * (keeping their place in the line: setQueue) until patted, at most OWNER_HOLD_MS, then go on with
   * what their status says. Someone not at the door is met at their desk, as before.
   */
  _holdAtDoor(a, now) {
    if (!a || a.leaving || a.mode === 'gone' || a.mode === 'out' || !this._atDoor(a)) return false;
    const x = tileOf(a.x);
    const y = tileOf(a.y);
    // Their place in the line, or the place they stand on when the line has already moved on without
    // them (their new status came first): taken back, so the one behind does not step onto them.
    const line = this.layout.me.queue || [];
    const on = line.findIndex((q) => q.x === x && q.y === y);
    const slot = this.queueSlot(a.id) >= 0 ? this.queueSlot(a.id) : a.ownerHold && a.ownerHold.slot >= 0 ? a.ownerHold.slot : on;
    a.ownerHold = { until: now + OWNER_HOLD_MS, x, y, slot };
    if (slot >= 0 && this.queueSlot(a.id) !== slot) this.setQueue((this.queueIds || []).filter((q) => q !== a.id));
    if (a.mode === 'walking' || a.mode === 'waiting') {
      // Just set off (the answer changed their status): they stop where they are and decide again
      // after the pat. A path still being looked for is dropped with the target (_goto).
      this._place(a, x, y);
      a.path = null;
      a.mode = 'standing';
      if (!(a.target && a.target.kind === 'queue')) a.target = null;
    }
    return true;
  }

  /** Still waiting at the door for the owner? Past the time, or with the owner back in the chair: no longer. */
  _held(a, now) {
    if (!a.ownerHold) return false;
    if (now < a.ownerHold.until && this.ownerWalk) return true;
    a.ownerHold = null;
    // Back at work or done with the owner: out of the line now (the others step up), not at the next update.
    if (!(a.entity && a.entity.status === 'awaiting')) this.queueIds = (this.queueIds || []).filter((q) => q !== a.id);
    return false;
  }

  /** Back to the chair: to the floor beside it, then into it. */
  _ownerHome(now) {
    const w = this.ownerWalk;
    const me = this.layout && this.layout.me;
    if (!w || !me) {
      this.ownerWalk = null;
      return;
    }
    const grid = this.layout.grid;
    const seat = me.seat;
    const beside = [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([dx, dy]) => ({ x: seat.x + dx, y: seat.y + dy })).find((p) => grid.isFree(p.x, p.y));
    Object.assign(w, { phase: 'back', to: null, carry: null, goal: seat, path: null, mode: 'waiting', legAt: now, phaseAt: now });
    const from = { x: tileOf(w.x), y: tileOf(w.y) };
    if (!beside || (from.x === seat.x && from.y === seat.y)) {
      this.ownerWalk = null;
      return;
    }
    const ask = (w.ask = {});
    this.planner.request('me', from, beside, (path) => {
      if (this.ownerWalk !== w || w.ask !== ask) return;
      if (!path) {
        this.ownerWalk = null; // no way back (should not happen): in the chair at once
        return;
      }
      w.path = path.concat([{ x: seat.x, y: seat.y }]);
      w.mode = 'walking';
    });
  }

  /** Beside the one answered: pat them now when they are there, else wait a little for them. */
  _ownerArrived(now) {
    const w = this.ownerWalk;
    const a = w && this.actors.get(w.to);
    w.path = null;
    w.mode = 'standing';
    if (w.face) w.facing = w.face;
    if (!a || a.leaving) {
      this._ownerNext(now);
      return;
    }
    const near = Math.abs(a.x - w.x) <= TILE * 1.5 && Math.abs(a.y - w.y) <= TILE * 1.5;
    if (near) this._ownerPat(now);
    else {
      w.phase = 'wait';
      w.phaseAt = now;
    }
  }

  /** The pat on the shoulder and the note: a "!" over them, the note on their desk if beside it. */
  _ownerPat(now) {
    const w = this.ownerWalk;
    const a = this.actors.get(w.to);
    w.phase = 'pat';
    w.phaseAt = now;
    if (a) a.ack = { at: now, until: now + ACK_MS };
    if (a && a.ownerHold) a.ownerHold.until = now + PAT_MS; // patted: through the pat, then on with their day
    const d = this.layout.desks.get(w.to);
    const byDesk = d && Math.abs(tileOf(w.x) - d.seat.x) + Math.abs(tileOf(w.y) - d.seat.y) <= 1;
    if (byDesk) this.drops.set(w.to, { kind: 'note', at: now + DROP_MS, until: now + DROP_MS + FILE_STAYS_MS });
  }

  _ownerTick(now) {
    const w = this.ownerWalk;
    if (!w) return;
    w.step++;
    if (now - w.legAt > OWNER_LEG_MS) {
      // Something kept the owner too long (the page was hidden, no way back): in the chair again.
      this.planner.cancel('me');
      this.ownerWalk = null;
      return;
    }
    if (w.mode === 'walking') {
      // Someone who has moved on since (out of the line, back to their desk): turn after them.
      const a = w.phase === 'go' ? this.actors.get(w.to) : null;
      if (a && w.goal && w.turns < OWNER_RETARGETS && now - w.phaseAt > 1000) {
        const g = this._placeOf(a);
        if (Math.abs(g.x - w.goal.x) + Math.abs(g.y - w.goal.y) > 1) {
          w.turns++;
          this._ownerGo(w.to, now, true);
          return;
        }
      }
      this._ownerWalkStep(w, SPEED_PX_PER_TICK);
      return;
    }
    if (w.phase === 'wait') {
      const a = this.actors.get(w.to);
      const near = a && Math.abs(a.x - w.x) <= TILE * 1.5 && Math.abs(a.y - w.y) <= TILE * 1.5;
      if (near || !a || now - w.phaseAt >= OWNER_WAIT_MS) this._ownerPat(now);
      return;
    }
    if (w.phase === 'pat') {
      if (now - w.phaseAt >= DROP_MS) w.carry = null; // handed over (or put on their desk)
      if (now - w.phaseAt >= PAT_MS) this._ownerNext(now);
    }
  }

  _ownerWalkStep(w, speed) {
    let budget = speed;
    while (budget > 0 && w.path && w.path.length) {
      const next = w.path[0];
      const nx = next.x * TILE + TILE / 2;
      const ny = next.y * TILE + TILE / 2;
      const dx = nx - w.x;
      const dy = ny - w.y;
      if (Math.abs(dx) > Math.abs(dy)) w.facing = dx > 0 ? 'right' : 'left';
      else if (dy !== 0) w.facing = dy > 0 ? 'down' : 'up';
      const dist = Math.abs(dx) + Math.abs(dy);
      if (dist <= budget) {
        w.x = nx;
        w.y = ny;
        budget -= dist;
        w.path.shift();
      } else {
        w.x += Math.sign(dx) * Math.min(Math.abs(dx), budget);
        w.y += Math.sign(dy) * Math.min(Math.abs(dy), Math.max(0, budget - Math.abs(dx)));
        budget = 0;
      }
    }
    if (w.path && w.path.length) return;
    if (w.phase === 'back') this.ownerWalk = null; // in the chair: sitting again
    else this._ownerArrived(this.now);
  }

  /**
   * The owner's walk on a new floor plan: given up when the owner's office is not where it was (back
   * in the chair there); else from where they are (moved onto open floor if needed), the way under
   * way asked again when its search was dropped with the old floor or it crosses what is no longer
   * open floor.
   */
  _ownerKeep(prev, layout) {
    const w = this.ownerWalk;
    if (!w) return;
    const a = prev && prev.me;
    const b = layout && layout.me;
    if (!a || !b || a.seat.x !== b.seat.x || a.seat.y !== b.seat.y) {
      this.ownerWalk = null;
      return;
    }
    const grid = layout.grid;
    const open = (x, y) => grid.inBounds(x, y) && grid.get(x, y) !== TILE_BLOCKED;
    const tx = tileOf(w.x);
    const ty = tileOf(w.y);
    const inChair = tx === b.seat.x && ty === b.seat.y;
    const moved = !inChair && !open(tx, ty);
    if (moved) {
      const free = grid.nearestFree(tx, ty, 40);
      if (!free) {
        this.ownerWalk = null;
        return;
      }
      w.x = free.x * TILE + TILE / 2;
      w.y = free.y * TILE + TILE / 2;
    }
    const lost = moved || w.mode === 'waiting' || (w.mode === 'walking' && (!w.path || w.path.some((p) => !open(p.x, p.y) && !(p.x === b.seat.x && p.y === b.seat.y))));
    if (!lost) return;
    if (w.phase === 'back') this._ownerHome(this.now);
    else if (w.phase === 'go') {
      if (!this._ownerGo(w.to, this.now, true)) this._ownerNext(this.now);
    }
  }

  /**
   * Making way for the owner walking past (render offset, world px, or null): someone standing (in
   * the line at the door, by a desk with a file, idling on the floor) right where the owner passes
   * steps a little aside, across the owner's way. `x`, `y`: where they stand (world px).
   */
  yieldAt(x, y) {
    const w = this.ownerWalk;
    if (!w || w.mode !== 'walking') return null;
    const dx = x - w.x;
    const dy = y - w.y;
    if (Math.abs(dx) >= TILE || Math.abs(dy) >= TILE) return null;
    const vertical = w.facing === 'up' || w.facing === 'down';
    return vertical ? { x: dx >= 0 ? 9 : -9, y: 0 } : { x: 0, y: dy >= 0 ? 7 : -7 };
  }

  /** yieldAt for a person: only someone standing on the floor (not sitting, lying or walking). */
  yieldFor(a) {
    if (!a || a.leaving || (a.mode !== 'standing' && !(a.mode === 'activity' && !(a.target && a.target.sit) && a.activity !== 'nap'))) return null;
    return this.yieldAt(a.x, a.y);
  }

  /** Within the settle window (first seconds of data), changes place people directly. */
  settling() {
    return this.settleUntil == null || this.now < this.settleUntil;
  }

  /** Swap in a new layout (team set changed). Actors keep their identity and re-plan. */
  setLayout(layout) {
    const prev = this.layout;
    this.layout = layout;
    this.planner.setGrid(layout.grid);
    this.moves.clear(); // a desk being carried in is just there: the floor changed under the movers
    this._ownerKeep(prev, layout);
    this._catInit(layout, this.cat);
    this._catRelayout();
    this._routineRelayout(true);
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
      if (a.mode === 'out') {
        // Out for lunch: still out, by the new floor plan's front door.
        a.spot = null;
        this._putOut(a);
        continue;
      }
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
    this.moves.clear(); // and a desk being carried in is just there (the movers' way may be gone)
    this._catKeep(prev, layout);
    this._routineRelayout(false);
    this._ownerKeep(prev, layout);
    for (const a of this.actors.values()) {
      if (a.mode === 'gone') continue;
      if (a.mode === 'out') {
        this._putOut(a); // out for lunch: by the door where it is now
        continue;
      }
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
      if (t.kind === 'exit' || t.kind === 'out') {
        // On the way out (or out for lunch): the door is in the bottom wall, which moved.
        const exit = this._chooseTarget(a, t.kind);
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
    Object.assign(c, { home, zone, bowl: this._catBowl(layout, zone, c.bowl) });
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

  /**
   * Reconcile actors with the current model entities. `teams` (the model's): a project that shows up
   * while the office is open, its first task opened minutes ago, has its desk carried in.
   */
  sync(entities, now, teams = null) {
    this.now = now;
    // The settle window starts with the first snapshot that has anyone in it.
    if (this.settleUntil == null && entities.size) this.settleUntil = now + 6000;
    // Seen as it happens (cues.js): not what the first snapshots bring in, never with reduced motion.
    const live = !this.settling() && !this.reduced;
    const sent = []; // tasks a buddy has just sent: the buddy brings each a file
    const arrivals = []; // buddies made minutes ago, showing up now: they walk in with a box
    const seen = new Set();
    for (const e of entities.values()) {
      seen.add(e.id);
      let a = this.actors.get(e.id);
      if (!a) {
        a = this._spawn(e);
        this.actors.set(e.id, a);
        if (live && bringsFile(e)) sent.push(e);
        if (live && isArrival(e, now)) arrivals.push(a);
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
        // Out for lunch, or on the way out: back in through the front door on foot (routines.js).
        const away = a.mode === 'out' || (a.target && a.target.kind === 'out');
        if (this._held(a, now)) {
          // Answered in the line at the door and waiting there for the owner (_holdAtDoor): the new
          // status takes them where it says after the pat, not before (not even to their desk at once).
        } else if (moment === 'cheer' && a.target && (a.mode === 'sitting' || a.mode === 'activity' || a.mode === 'standing')) {
          // The stretch happens where they are; then on to the lounge (or with the result to the
          // buddy who sent the work).
          a.holdUntil = now + MOMENT_MS;
        } else if ((this.settling() || (urgent && !away && this._want(a) !== 'queue')) && !this._awaitsDesk(a)) {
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
    for (const a of arrivals) this._welcome(a, now);
    if (teams) this._noteTeams(teams, now, live);
    this.firstSync = this.settling();
  }

  // ── New colleagues and new projects (newcomers.js) ──────────────────────────────────────
  // Only what shows up while the office is open, made minutes ago: what the first snapshots bring in
  // is already in its place (the box on the newcomer's desk, the new project's desk), and with
  // reduced motion nobody walks in with anything, claps or carries.

  /** A new colleague at the door, box in hand: whoever is idle stands up and claps (where they are). */
  _welcome(a, now) {
    a.carry = 'box';
    for (const b of this.actors.values()) {
      if (b === a || b.leaving || b.carry || b.errand || b.mode === 'walking' || b.mode === 'waiting' || b.mode === 'gone' || !claps(b.entity)) continue;
      if (b.mode === 'out' || b.lunch) continue; // out for lunch (routines.js): not there to clap
      if (b.benched && !b.target) continue;
      b.moment = { kind: 'clap', at: now, until: now + CLAP_MS };
      b.holdUntil = Math.max(b.holdUntil || 0, now + CLAP_MS);
    }
  }

  /** Teams seen before; a project new to the office and made minutes ago gets its desk carried in. */
  _noteTeams(teams, now, live) {
    const known = this.knownTeams;
    this.knownTeams = new Set(teams.map((t) => t.id));
    if (!known || !live) return;
    for (const t of teams) if (!known.has(t.id) && isNewProject(t, now)) this._deliver(t.id, now);
  }

  /**
   * Two movers carry the project's (first) desk from the front door to the floor in front of it and
   * set it in its place, then walk out again. Until it is in place the desk and its chairs are not
   * drawn (render.js) and the project's people wait a little inside the door, out of the movers' way
   * and clear of the banners over it.
   */
  _deliver(teamId, now) {
    const L = this.layout;
    const ent = L.entrance;
    const desks = [...L.desks.values()].filter((d) => d.teamId === teamId).sort((p, q) => p.desk.y - q.desk.y || p.desk.x - q.desk.x);
    if (!ent || !desks.length) return;
    const d = desks[0];
    const goal = L.grid.nearestFree(d.desk.x + 1, d.facing === 'down' ? d.desk.y + 1 : d.seat.y + 1, 8);
    if (!goal) return;
    const start = { x: ent.x * TILE + TILE / 2, y: ent.y * TILE + TILE / 2 };
    const wait = L.grid.nearestFree(ent.x + 2, ent.y - 3, 6);
    const m = { teamId, desk: d, phase: 'wait', at: now, pts: [start], cum: [0], len: 0, s: 0, placed: false, wait };
    this.moves.set(teamId, m);
    this.planner.request(`move:${teamId}`, { x: ent.x, y: ent.y }, goal, (path) => {
      if (this.moves.get(teamId) !== m) return;
      if (!path) {
        this.moves.delete(teamId); // no way there: the desk is just there
        return;
      }
      for (const p of path) {
        const q = { x: p.x * TILE + TILE / 2, y: p.y * TILE + TILE / 2 };
        const last = m.pts[m.pts.length - 1];
        m.len += Math.hypot(q.x - last.x, q.y - last.y);
        m.pts.push(q);
        m.cum.push(m.len);
      }
      m.phase = 'in';
    });
  }

  /** Someone of a project whose desk is being carried in, not yet at it: they wait inside the door. */
  _awaitsDesk(a) {
    const m = this.moves.size && a.entity ? this.moves.get(a.entity.teamId) : null;
    return Boolean(m && !m.placed && a.mode !== 'sitting');
  }

  _moveTick(now) {
    if (this.reduced) {
      this.moves.clear();
      return;
    }
    for (const [id, m] of this.moves) {
      if (m.phase === 'in') {
        m.s = Math.min(m.len, m.s + MOVER_PX_PER_TICK);
        if (m.s >= m.len) {
          m.phase = 'down';
          m.at = now;
        }
      } else if (m.phase === 'down' && now - m.at >= PUT_DOWN_MS) {
        m.placed = true; // in its place: drawn as the desk it is from now on
        m.phase = 'out';
        m.at = now;
      } else if (m.phase === 'out') {
        m.s -= MOVER_PX_PER_TICK;
        if (m.s <= 0) this.moves.delete(id);
      }
    }
  }

  /**
   * The movers as they are drawn: { teamId, phase, at, desk (its desks entry), carrying, people: up
   * to two of { who (0 the one who went first, 1 the other), x, y, facing, walking } (world px, feet) }.
   * Walking out, the one who was behind leads; at the door, gone.
   */
  movers() {
    const out = [];
    for (const m of this.moves.values()) {
      const going = m.phase === 'out';
      const people = [];
      for (const who of [0, 1]) {
        const u = m.s - (who ? MOVER_GAP : 0);
        if (going && u <= 0) continue; // out of the door
        people.push({ who, ...pointAlong(m, Math.max(0, u), going), walking: m.phase === 'in' || going });
      }
      out.push({ teamId: m.teamId, phase: m.phase, at: m.at, desk: m.desk, carrying: !m.placed, people });
    }
    return out;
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
    if (place === 'exit' || place === 'out') return L.entrance ? { kind: place, x: L.entrance.x, y: L.entrance.y, facing: 'down' } : null;
    if (place === 'tea') return this._teaSpot(a) || this._restTarget(a);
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
    if (a.carry === 'box') {
      // A new colleague's box goes on their desk (render.js draws it there while it is new) and
      // they sit a moment before doing what they would.
      a.carry = null;
      if (t.kind === 'desk') a.holdUntil = Math.max(a.holdUntil || 0, this.now + UNPACK_MS);
    }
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
    } else if (t.kind === 'out') {
      a.mode = 'out'; // through the front door: out for lunch until they are back (not drawn meanwhile)
    } else if (t.kind === 'tea') {
      a.mode = 'standing'; // at the table, taking a cup out of the bag
      if (a.teaRun) a.teaRun.at = this.now;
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
    if (this.routines) this._routineTick(now);
    for (const a of this.actors.values()) {
      a.step++;
      if (a.moment && now >= a.moment.until) a.moment = null;
      if (a.cup && now >= a.cup.until) a.cup = null;
      if (a.holdUntil > now) continue; // stretching where they are after finishing (cues.js)
      if (this._held(a, now)) continue; // answered in the line at the door: waiting there for the owner
      if (a.teaRun && a.teaRun.at && now - a.teaRun.at >= TEA_PICK_MS) {
        // A cup out of the bag: back to the lounge with it, drinking there a while.
        a.teaRun = null;
        a.cup = { until: now + TEA_DRINK_MS + a.rng() * TEA_DRINK_SPAN_MS };
        a.target = null;
        continue;
      }
      if (this._awaitsDesk(a)) {
        // Their desk is still being carried in: they step inside the door and wait there.
        const w = this.moves.get(a.entity.teamId).wait;
        if (w && !a.target) this._goto(a, { kind: 'wait', x: w.x, y: w.y, facing: 'up' });
        else if (a.mode === 'walking') this._walk(a);
        continue;
      }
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
      const exitWanted = (want === 'exit' && tk === 'exit') || (want === 'out' && tk === 'out') || (want === 'tea' && tk === 'tea');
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
    if (this.moves.size) this._moveTick(now);
    this._ownerTick(now);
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
    if (a.carry !== 'box') a.carry = null; // a new colleague keeps their box (newcomers.js)
    if (all) a.errands = null;
    return null;
  }

  _freeForErrand(a) {
    const s = a.entity && a.entity.status;
    return !a.leaving && a.mode !== 'gone' && a.mode !== 'out' && !a.lunch && !a.teaRun && a.carry !== 'box' && !(a.benched && !a.target) && s !== 'awaiting' && s !== 'error' && s !== 'offline';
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
      Object.assign(prev, { home, zone, x: prev.x + dx, y: prev.y + dy, bowl: this._catBowl(layout, zone, prev.bowl) });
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
      pet: null, // being petted by the owner (petCat): { kind 'roll' | 'purr' | 'still', t0, until }
      bowl: this._catBowl(layout, zone, prev && prev.bowl),
      step: 0,
      rng: makeRng(hashStr('cat:' + home.x + ',' + home.y)),
    };
    this.cat = c;
  }

  /** The cat's bowl on this floor plan (layout.catBowl, in its lounge), as full as `old` was; or null. */
  _catBowl(layout, zone, old) {
    const b = layout && layout.catBowl;
    if (!b || !zone || b.x < zone.x || b.x >= zone.x + zone.w || b.y < zone.y || b.y >= zone.y + zone.h) return null;
    return { x: b.x, y: b.y, full: Boolean(old && old.full) };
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
        if (want.kind === 'bowl') c.noBowlUntil = this.now + 15000; // no way to its bowl: not again at once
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
    } else if (g.kind === 'bowl') {
      this._catEat(this.now);
    } else if (g.kind === 'tea') {
      c.mode = 'sit'; // beside the table, looking at the bag
      if (g.facing === 'left' || g.facing === 'right') c.facing = g.facing;
      c.until = jitter(10000, 8000);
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

  // ── Petting the cat, and its bowl ─────────────────────────────────────────────────────────
  // app.js counts the pets; render.js draws the roll, the hearts, the purring and the bowl.

  /** Whether the cat can be petted now: not while a long wait has it (on a keyboard, or on its way there). */
  catPettable() {
    const c = this.cat;
    return Boolean(c && (!c.visit || c.visit.phase === 'home'));
  }

  /**
   * The owner pets the cat: `hold` false for a click, true on every frame of a press held on it. It
   * stops where it is (strolling home from a long wait, it walks on after) and rolls on its back for
   * a moment, or lies on its back purring for as long as the hold lasts. With reduced motion it only
   * sits up, pleased, for a moment. False, and nothing happens, while a long wait has it.
   */
  petCat(now = this.now, hold = false) {
    const c = this.cat;
    if (!this.catPettable()) return false;
    if (!c.visit && c.mode === 'walk') {
      c.path = null;
      c.goal = null;
      c.mode = 'sit';
    }
    const kind = this.reduced ? 'still' : hold ? 'purr' : 'roll';
    const going = c.pet && c.pet.kind === kind && now < c.pet.until;
    const until = hold ? now + PET_HOLD_MS : now + (this.reduced ? PET_STILL_MS : PET_ROLL_MS);
    c.pet = { kind, t0: going ? c.pet.t0 : now, until: going ? Math.max(c.pet.until, until) : until };
    return true;
  }

  /** The petting is over: it goes back to what it was doing (asleep where it lay, or on with its day). */
  _catPetted(now) {
    const c = this.cat;
    c.pet = null;
    if (c.visit) return; // strolling home from a long wait: it walks on
    if (c.mode === 'eat') c.until = Math.max(c.until, now + 2000); // its food is still there
    else if (c.mode === 'sleep' || c.mode === 'petted') c.until = Math.max(c.until, now + 8000);
    else {
      c.mode = 'sit';
      c.until = now + 2000 + c.rng() * 3000;
    }
  }

  /**
   * Food in the bowl (a click on it): the cat runs over and eats as soon as it is free (a long wait
   * keeps it on that keyboard first), and the bowl is empty after. False when there is no bowl or it
   * is full already.
   */
  feedCat(now = this.now) {
    const b = this.cat && this.cat.bowl;
    if (!b || b.full) return false;
    b.full = true;
    b.filledAt = now;
    return true;
  }

  /** At its bowl: eating for a while (facing the bowl, on its left). */
  _catEat(now) {
    const c = this.cat;
    Object.assign(c, { mode: 'eat', where: 'bowl', facing: 'left', path: null, goal: null, until: now + CAT_EAT_MS });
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
    c.pet = null;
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
    c.pet = null;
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
    } else if (cur.phase === 'home' && c.path && !c.pet && this._catAlong(CAT_STROLL_PX)) {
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
    if (c.pet && now >= c.pet.until) this._catPetted(now);
    if (this._catVisitTick(now)) return;
    const b = c.bowl;
    if (this.reduced) {
      // No wandering with reduced motion: asleep in its bed; while there is food in its bowl, at the
      // bowl eating (put there, as people are put at their places), then back in its bed.
      c.path = null;
      c.goal = null;
      if (b && b.full) {
        if (c.mode !== 'eat') {
          c.x = b.x * TILE + TILE / 2;
          c.y = b.y * TILE + TILE / 2;
          this._catEat(now);
        }
        if (now < c.until) return;
        b.full = false;
      }
      c.x = c.home.x * TILE + TILE / 2;
      c.y = c.home.y * TILE + TILE / 2;
      c.mode = 'sleep';
      c.where = 'bed';
      return;
    }
    if (c.pet) return; // lying where it was, petted
    if (c.mode === 'eat') {
      if (now < c.until) return;
      if (b) b.full = false;
      c.mode = 'sit'; // licks its lips a moment, then on with its day
      c.until = now + 3000 + c.rng() * 3000;
      return;
    }
    // Food in its bowl: it runs over, even from someone petting it by its bed (who daydreams
    // meanwhile), and nothing calls it elsewhere on the way.
    const toBowl = Boolean(b && b.full && !(now < (c.noBowlUntil || 0)));
    if (toBowl && !(c.mode === 'walk' && c.goal && c.goal.kind === 'bowl')) {
      this._catGo({ kind: 'bowl', run: true }, b);
      return;
    }
    const petter = toBowl ? null : this._catPetter();
    // Afternoon tea (routines.js): the bag on the table is worth a look, once, when it lands (unless
    // someone by its bed is petting it).
    const tea = this.tea;
    if (tea && !petter && c.teaSeen !== tea.at) {
      const side = this._teaSides().find((p) => this.catPlanner.grid.get(p.x, p.y) === TILE_FREE); // in its own lounge
      if (side || !(this.courier && this.courier.holds)) c.teaSeen = tea.at; // (whoever brought it in the way: once they go)
      if (side) {
        this._catGo({ kind: 'tea', facing: side.facing }, side);
        return;
      }
    }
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
      if (this._catAlong(c.goal && c.goal.run ? CAT_RUN_PX : 3)) this._catArrive(); // half a person's pace; running to its food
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
    if (a.cup && this.now < a.cup.until) return 'milktea'; // afternoon tea (routines.js): a cup in hand
    if (a.activity === 'cat' && this.cat && (this.cat.visit || this.cat.mode === 'eat')) return 'daydream'; // the cat is out on someone's keyboard, or at its bowl
    if (a.activity !== 'chat') return a.activity;
    for (const b of this.actors.values()) {
      if (b === a || b.mode !== 'activity' || b.leaving) continue;
      if (Math.abs(b.x - a.x) <= 2 * TILE && Math.abs(b.y - a.y) <= TILE) return 'chat';
    }
    return 'daydream';
  }

  /** Actors sorted for drawing (back to front); nobody out for lunch. */
  drawOrder() {
    return [...this.actors.values()].filter((a) => !(a.benched && !a.target) && a.mode !== 'out').sort((p, q) => p.y - q.y || p.x - q.x);
  }

  // ── The office's day (routines.js) ──────────────────────────────────────────────────────
  // Lunch: from noon, whoever is free sets off through the front door in twos and threes, a group
  // every quarter to half a minute until half past; a sign on their desk says so; each group is
  // back at its own time from one o'clock. Work again (running, waiting for the owner, an error)
  // brings someone straight back on foot. Afternoon tea: at three a courier brings a bag of milk
  // tea in through the front door, puts it on the coffee table in the lounge with the cat, says it
  // is there and goes; whoever is free goes for a cup, one after another, and drinks it in the
  // lounge. In the week before Christmas Santa brings it in his sleigh. Busy people never move for
  // either. Opened (or the clock moved on: a page hidden a while, a demo
  // time) in the middle of it, the office is as it would be by then, nobody walking for it.

  _routineTick(now) {
    const jump = this.routineAt > 0 && Math.abs(now - this.routineAt) > 60000;
    this.routineAt = now;
    const direct = this.settling() || jump;
    this._lunchTick(now, direct);
    this._teaTick(now, direct);
  }

  /** Free to go to lunch or for a cup: on a break (or about to be), in the office, nothing else under way. */
  _offFree(a) {
    const e = a.entity;
    return Boolean(e) && e.kind !== 'worker' && !a.leaving && a.mode !== 'gone' && desiredPlace(e) === 'rest' && !a.errand && !(a.errands && a.errands.length) && !(a.holdUntil > this.now) && !(a.benched && !a.target) && a.carry !== 'box' && !this._awaitsDesk(a);
  }

  /** Put someone out for lunch at once, by the front door (not drawn while out). */
  _putOut(a) {
    this._endErrand(a, true);
    this._release(a);
    const t = this._chooseTarget(a, 'out');
    if (!t) {
      a.lunch = null;
      return;
    }
    this._place(a, t.x, t.y);
    a.path = null;
    a.target = t;
    this._arrive(a);
  }

  _lunchTick(now, direct) {
    const day = dayKey(now);
    // Back: their time has come, or there is work for them again (they walk straight back). Only
    // work does it: a moment held where they are (clapping for a newcomer, a stretch) does not.
    for (const a of this.actors.values()) {
      if (a.lunch && (a.lunch.day !== day || now >= a.lunch.back || a.leaving || !a.entity || desiredPlace(a.entity) !== 'rest')) {
        a.lunch = null;
        a.lunchDay = day; // one lunch a day
      }
    }
    if (direct) {
      // Opened during lunch: whoever is free is out already, until their own time to come back.
      for (const a of this.actors.values()) {
        if (a.lunch || a.lunchDay === day || a.teaRun || !this._offFree(a) || !lunchOut(now, a.id)) continue;
        a.lunch = { day, back: lunchBack(now, a.id) };
        this._putOut(a);
      }
      this.lunchNext = now;
      return;
    }
    if (!lunchLeaving(now) || now < this.lunchNext) return;
    const left = [...this.actors.values()].filter((a) => !a.lunch && a.lunchDay !== day && !a.teaRun && this._offFree(a));
    if (!left.length) return;
    const order = (a) => hashStr(`${day}|${a.id}`);
    left.sort((p, q) => order(p) - order(q) || (p.id < q.id ? -1 : 1));
    const lead = left[0];
    const back = lunchBack(now, lead.id); // a group comes back together
    for (const a of left.slice(0, lunchGroup(left.length, order(lead)))) a.lunch = { day, back };
    this.lunchNext = now + LUNCH_GAP_MS + (order(lead) % LUNCH_GAP_SPAN_MS);
  }

  _teaTick(now, direct) {
    const day = dayKey(now);
    // Work first: whoever is needed elsewhere (or the bag is gone) is not off for a cup any more.
    for (const a of this.actors.values()) if (a.teaRun && (!this.tea || a.lunch || a.leaving || desiredPlace(a.entity) !== 'rest')) a.teaRun = null;
    if (!teaTime(now)) {
      this.tea = null; // cleared away (or not yet come)
      // A courier still on the way when the page was away past half past three is gone too: left
      // there, it would walk on the spot with its bag until the next relayout or the next tea.
      this._courierGone();
      return;
    }
    if (this.teaDay !== day) {
      this.teaDay = day;
      const table = this._teaTable();
      if (!table) return;
      // At three, the courier; opened later (or with reduced motion), the bag is there already.
      if (direct || this.reduced || !this.layout.entrance) this.tea = { day, x: table.x, y: table.y, sides: table.sides, at: now };
      else this._courierIn(table, now);
    }
    this._courierTick(now);
    if (!this.tea || now < this.teaNext || !this._teaSides().length) return;
    // Whoever is free goes for a cup, one after another, until everyone has had one.
    const free = [...this.actors.values()].filter((a) => a.teaDay !== day && !a.teaRun && !a.lunch && a.mode !== 'out' && this._offFree(a));
    if (!free.length) return;
    const a = free[Math.floor(this.tea.at + this.teaNext) % free.length];
    a.teaRun = { at: 0 };
    a.teaDay = day;
    this.teaNext = now + TEA_FETCH_GAP_MS;
  }

  /**
   * The table the bag goes on: the coffee table in the lounge with the cat (else another lounge's,
   * else a high table), and the open tiles beside it, each with the way to face it. Null when none.
   */
  _teaTable() {
    const L = this.layout;
    const z = this.cat && this.cat.zone;
    const inCat = (f) => Boolean(z && f.x >= z.x && f.x < z.x + z.w && f.y >= z.y && f.y < z.y + z.h);
    const rank = (f) => (inCat(f) ? 0 : 2) + (f.type === 'coffeeTable' ? 0 : 1);
    const tables = L.furniture.filter((f) => f.type === 'coffeeTable' || f.type === 'highTable').sort((p, q) => rank(p) - rank(q) || p.y - q.y || p.x - q.x);
    for (const f of tables) {
      const sides = [[-1, 0, 'right'], [1, 0, 'left'], [0, 1, 'up'], [0, -1, 'down']]
        .map(([dx, dy, facing]) => ({ x: f.x + dx, y: f.y + dy, facing }))
        .filter((p) => L.grid.inBounds(p.x, p.y) && L.grid.get(p.x, p.y) === TILE_FREE);
      if (sides.length) return { x: f.x, y: f.y, sides };
    }
    return null;
  }

  /** The tiles beside the table to take a cup from: not where whoever brought it still stands. */
  _teaSides() {
    const held = (this.courier && this.courier.holds) || [];
    return this.tea ? this.tea.sides.filter((p) => !held.some((h) => h.x === p.x && h.y === p.y)) : [];
  }

  /** Where someone stands to take a cup: a tile beside the table (they spread round it). */
  _teaSpot(a) {
    const t = this.tea;
    if (!t || !t.sides.length) return null;
    const open = this._teaSides();
    const sides = open.length ? open : t.sides;
    const s = sides[a.seed % sides.length];
    return { kind: 'tea', x: s.x, y: s.y, facing: s.facing };
  }

  /** The courier comes in through the front door with the bag, to the table; or Santa does, in his sleigh. */
  _courierIn(table, now) {
    if (this.santa && this.santa() && this._sleighIn(table, now)) return;
    const L = this.layout;
    const stand = table.sides[0];
    const c = { x: centre(L.entrance.x), y: centre(L.entrance.y), facing: 'up', path: null, phase: 'plan', table, stand, carry: true, at: now, step: 0, holds: null };
    this.courier = c;
    this._courierGo(c, stand, 'in');
  }

  /** The courier's way to `to` (from where it is); with none, the bag is simply there and it is gone. */
  _courierGo(c, to, phase) {
    c.path = null;
    c.phase = phase === 'in' ? 'plan' : 'leave';
    this.planner.request('courier', { x: tileOf(c.x), y: tileOf(c.y) }, { x: to.x, y: to.y }, (path) => {
      if (this.courier !== c) return;
      if (!path) {
        this._courierGone(phase === 'in');
        return;
      }
      c.path = path;
      c.phase = phase;
    });
  }

  /** Gone; `left`: with no way for the courier to bring it, the tea is simply there. */
  _courierGone(left = false) {
    const c = this.courier;
    if (c && left) this._teaDown(c);
    this.courier = null;
    this.planner.avoid = null;
  }

  _teaDown(c) {
    c.carry = false;
    this.tea = { day: dayKey(this.now), x: c.table.x, y: c.table.y, sides: c.table.sides, at: this.now };
  }

  _courierTick(now) {
    const c = this.courier;
    if (!c) return;
    c.step++;
    if (c.phase === 'in' || c.phase === 'out') {
      if (!(c.sled ? this._sleighGoes(c, SLEIGH_PX_PER_TICK) : this._stepAlong(c, SPEED_PX_PER_TICK))) return;
      if (c.phase === 'out') {
        this._courierGone(); // out of the front door
        return;
      }
      Object.assign(c, { phase: 'drop', at: now });
      this._courierStands(c);
    } else if (c.phase === 'drop' && now - c.at >= COURIER_DROP_MS) {
      this._teaDown(c);
      this.teaNext = now + TEA_CALL_READ_MS;
      Object.assign(c, { phase: 'call', at: now });
      this._courierStands(c);
    } else if (c.phase === 'call' && now - c.at >= COURIER_CALL_MS) {
      c.holds = null;
      this.planner.avoid = null;
      if (!c.sled) this._courierGo(c, this.layout.entrance, 'out');
      else if (this._sleighWayOut(c)) c.phase = 'out';
      else this._courierGone();
    }
  }

  /**
   * By the table: facing it to put the tea down, then the room to say it is there. People walk round
   * them meanwhile (path.js `avoid`), and take their cups from the table's other sides.
   */
  _courierStands(c) {
    if (!c.sled) c.facing = c.phase === 'drop' ? c.stand.facing : 'down';
    c.holds = c.sled ? this._sleighTiles(c) : [{ x: c.stand.x, y: c.stand.y }];
    const w = this.layout.grid.w;
    this.planner.avoid = new Set(c.holds.map((p) => p.y * w + p.x));
  }

  // ── Santa's sleigh ────────────────────────────────────────────────────────────────────
  // The courier's job, done by two in a row: the reindeer walks the way (it is the courier's x, y and
  // path), the sleigh follows along the very tiles it went, so neither ever cuts a corner through a
  // desk. In from below the front door, parked side on in front of the table, round and out again.

  /** Santa sets off from outside the front door; false when there is no way to the table. */
  _sleighIn(table, now) {
    const e = this.layout.entrance;
    const way = this._sleighWay(table, e);
    if (!way) return false;
    const c = { facing: 'up', path: null, phase: 'in', table, stand: table.sides[0], carry: true, at: now, step: 0, holds: null, sled: null, door: e.y };
    this._sleighPut(c, { x: e.x, y: e.y + SLEIGH_FROM_ROWS }, e);
    for (let y = e.y + SLEIGH_FROM_ROWS - 1; y >= e.y; y--) c.path.push({ x: e.x, y });
    c.path.push(...way);
    this.courier = c;
    return true;
  }

  /** The reindeer put down on tile `at`, about to go towards `next`, the sleigh right behind it. */
  _sleighPut(c, at, next) {
    const dx = Math.sign(next.x - at.x);
    const dy = dx ? 0 : Math.sign(next.y - at.y) || -1;
    const facing = dx > 0 ? 'right' : dx < 0 ? 'left' : dy > 0 ? 'down' : 'up';
    Object.assign(c, { x: centre(at.x), y: centre(at.y), facing, path: [] });
    c.sled = { x: c.x - dx * SLEIGH_BEHIND, y: c.y - dy * SLEIGH_BEHIND, facing, path: [{ x: at.x, y: at.y }] };
  }

  /**
   * The reindeer's way from tile `from` to where it stands for the tea: along the open row two below the
   * table, leftwards, until the sleigh is in front of the table. The two are then side on and all there
   * to see, with the table and what is on it above them (a row nearer they would cover it). Where that
   * row is not open (a lounge arranged otherwise), to where the courier would stand. Null: no way.
   */
  _sleighWay(table, from) {
    const { grid } = this.layout;
    const go = (to) => findPath(grid, from.x, from.y, to.x, to.y);
    const row = table.y + 2;
    const turn = { x: table.x + 3, y: row };
    const stop = { x: table.x + (SLEIGH_BERTH_PX - SLEIGH_BEHIND) / TILE, y: row };
    const last = [];
    for (let x = turn.x - 1; x > stop.x; x--) last.push({ x, y: row });
    if ([turn, ...last, { x: Math.floor(stop.x), y: row }].every((p) => grid.isFree(p.x, p.y))) {
      last.push(stop);
      const way = go(turn);
      const before = way && (way.length > 1 ? way[way.length - 2] : from);
      if (way && !(before.x < turn.x && before.y === row)) return [...way, ...last];
      // Coming along the row from the left: it would have to turn back on itself. Up into the row
      // from two below instead.
      const low = { x: turn.x, y: row + 2 };
      const up = { x: turn.x, y: row + 1 };
      const round = grid.isFree(low.x, low.y) && grid.isFree(up.x, up.y) ? go(low) : null;
      if (round) return [...round, up, turn, ...last];
    }
    return go(table.sides[0]);
  }

  /** Both of them `budget` px on along the reindeer's way; true when it has got there. */
  _sleighGoes(c, budget) {
    const { sled } = c;
    const before = c.path.slice();
    const there = this._stepAlong(c, budget);
    sled.path.push(...before.slice(0, before.length - c.path.length));
    let behind = 0;
    let from = sled;
    for (const p of [...sled.path.map((n) => ({ x: centre(n.x), y: centre(n.y) })), c]) {
      behind += Math.abs(p.x - from.x) + Math.abs(p.y - from.y);
      from = p;
    }
    if (behind > SLEIGH_BEHIND) this._stepAlong(sled, behind - SLEIGH_BEHIND);
    return there;
  }

  /** The tiles the two of them stand on, and the one between the sleigh and the table. */
  _sleighTiles(c) {
    const { sled, table } = c;
    const flat = c.facing === 'left' || c.facing === 'right';
    const px = flat ? SLEIGH_HALF : 8;
    const py = flat ? 0 : SLEIGH_HALF - TILE / 2;
    const out = [];
    for (let y = tileOf(Math.min(c.y, sled.y) - py); y <= tileOf(Math.max(c.y, sled.y) + py); y++) {
      for (let x = tileOf(Math.min(c.x, sled.x) - px); x <= tileOf(Math.max(c.x, sled.x) + px); x++) out.push({ x, y });
    }
    if (out.some((p) => p.x === table.x && p.y === table.y + 2)) out.push({ x: table.x, y: table.y + 1 });
    return out;
  }

  /**
   * On its way out of the front door, from where it is: round, not back through the sleigh behind it
   * (the tiles that stands on are gone round where they can be). It turns into the very next row, on the
   * door's side: of the ways out, all as long, the one the sleigh is seen best on (further down the
   * desks' monitors hide half of it). False: no way.
   */
  _sleighWayOut(c) {
    const { grid, entrance: e } = this.layout;
    const at = { x: tileOf(c.x), y: tileOf(c.y) };
    const [bx, by] = { left: [1, 0], right: [-1, 0], up: [0, 1], down: [0, -1] }[c.facing];
    const avoid = new Set();
    for (let n = 1; n <= 3; n++) if (grid.inBounds(at.x + bx * n, at.y + by * n)) avoid.add((at.y + by * n) * grid.w + at.x + bx * n);
    const far = (p) => Math.abs(p.x - e.x) + Math.abs(p.y - e.y);
    const beside = [1, -1].map((d) => ({ x: at.x + by * d, y: at.y + bx * d })).filter((p) => grid.isFree(p.x, p.y)).sort((p, q) => far(p) - far(q))[0];
    const go = (from) => findPath(grid, from.x, from.y, e.x, e.y, avoid);
    const turned = beside && by === 0 ? go(beside) : null;
    const way = turned ? [beside, ...turned] : go(at);
    if (!way) return false;
    c.path = [at, ...way];
    for (let y = e.y + 1; y <= e.y + SLEIGH_TO_ROWS; y++) c.path.push({ x: e.x, y });
    c.door = e.y;
    return true;
  }

  /** Move along `o.path` by `budget` px, facing the way it goes; true when it has got there. */
  _stepAlong(o, budget) {
    while (budget > 0 && o.path && o.path.length) {
      const n = o.path[0];
      const nx = n.x * TILE + TILE / 2;
      const ny = n.y * TILE + TILE / 2;
      const dx = nx - o.x;
      const dy = ny - o.y;
      if (Math.abs(dx) > Math.abs(dy)) o.facing = dx > 0 ? 'right' : 'left';
      else if (dy) o.facing = dy > 0 ? 'down' : 'up';
      const dist = Math.abs(dx) + Math.abs(dy);
      if (dist <= budget) {
        o.x = nx;
        o.y = ny;
        budget -= dist;
        o.path.shift();
      } else {
        if (dx) o.x += Math.sign(dx) * Math.min(Math.abs(dx), budget);
        else o.y += Math.sign(dy) * Math.min(Math.abs(dy), budget);
        budget = 0;
      }
    }
    return Boolean(o.path) && !o.path.length;
  }

  /**
   * A new floor plan (`full`), or the same one taller: the tea goes on the table where it is now (or
   * away, with none), and whoever brings it carries on from where they are, as everyone does
   * (setLayout, extendFloor): on to the table or out, or still by the table if they were.
   */
  _routineRelayout(full) {
    const c = this.courier;
    const table = this.tea || (c && full) ? this._teaTable() : null;
    if (this.tea) this.tea = table ? { ...this.tea, x: table.x, y: table.y, sides: table.sides } : null;
    if (!c) return;
    if (full) {
      if (!table) {
        this._courierGone();
        return;
      }
      Object.assign(c, { table, stand: table.sides[0] });
    }
    if (c.sled) this._sleighRelayout(c, full);
    else this._courierRelayout(c, full);
  }

  _courierRelayout(c, full) {
    const L = this.layout;
    const standing = c.phase === 'drop' || c.phase === 'call';
    if (full) {
      const at = standing ? c.stand : openNear(L, c);
      c.x = centre(at.x);
      c.y = centre(at.y);
    }
    if (standing) this._courierStands(c);
    else if (c.phase === 'in' || c.phase === 'plan') this._courierGo(c, c.stand, 'in');
    else this._courierGo(c, L.entrance, 'out');
  }

  _sleighRelayout(c, full) {
    const L = this.layout;
    const { grid } = L;
    const e = L.entrance;
    if (c.phase === 'drop' || c.phase === 'call') {
      if (full) {
        // In front of the table where it is now: as if it had just come the whole way there.
        const way = this._sleighWay(c.table, e);
        if (!way || !way.length) {
          this._courierGone(c.carry);
          return;
        }
        this._sleighPut(c, e, way[0]);
        c.path = way;
        this._sleighGoes(c, Infinity);
      }
      this._courierStands(c);
      return;
    }
    const inside = grid.inBounds(tileOf(c.x), tileOf(c.y)) && tileOf(c.y) <= c.door; // (the door it came by)
    if (c.phase === 'in') {
      if (!inside) {
        // Still outside: in by the front door where it is now.
        if (!this._sleighIn(c.table, this.now)) this._courierGone(true);
        return;
      }
      if (!full && c.path.every((p) => grid.get(Math.round(p.x), p.y) !== TILE_BLOCKED)) return; // nothing up there changed
    } else if (!inside) {
      this._courierGone(); // through the door already
      return;
    }
    const from = openNear(L, c);
    const way = c.phase === 'in' ? this._sleighWay(c.table, from) : findPath(grid, from.x, from.y, e.x, e.y);
    if (!way) {
      this._courierGone(c.phase === 'in');
      return;
    }
    if (full) this._sleighPut(c, from, way[0] || e);
    if (c.phase === 'in') c.path = way;
    else this._sleighWayOut(c);
  }
}

