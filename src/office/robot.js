// The cleaning robot: a small round one that lives in a dock by the wall of the lounges (office/corners.js placeDock). Every few minutes,
// and once after lunch, it goes over the free floor in straight runs with turns for about two minutes, and home again. People come first:
// it keeps off them and their ways, off the chairs, the line at the owner's door and whoever brings the tea, and stops while somebody goes
// by. Now and then it picks up the cat, which rides along. Clicked, it beeps and says what it is doing.
//
// Only for the eye. It moves with the office's own tick, a step at a time without looking for a way; only to the cat and home it asks the
// people's path planner. With reduced motion it stays in its dock.

import { PixelBuffer } from './sprites.js';
import { mixHex } from './palette.js';
import { within } from './path.js';
import { todayAt } from './routines.js';
import { hashStr, makeRng } from '../shared/util.js';

export const ROBOT_ID = 'robot';
const TILE_PX = 24;
/** Its pace: a tile in a second and a half. */
const STEP_PX = 2;
/** How long it is out, and in its dock between two rounds (ms): from, and up to this much more. */
export const ROUND_MS = 110000;
export const ROUND_SPAN_MS = 20000;
export const DOCK_MS = 180000;
export const DOCK_SPAN_MS = 180000;
/** Once everybody is back from lunch it goes out, however short a time it has been at home (minutes after midnight). */
const AFTER_LUNCH = 13 * 60 + 6;
/** How often it goes for the cat first. */
const CAT_CHANCE = 0.5;
/** So many tiles ahead of somebody are theirs already: at two a second that is time enough to get out of them. */
const WAY_TILES = 7;
/** Nearer than this to somebody on the move it stands still (px). */
const NEAR_PX = 34;
/** Its words stay this long (ms). */
export const SAY_MS = 2600;
const DIRS = [[1, 0], [0, 1], [-1, 0], [0, -1]];
const FACING = ['right', 'down', 'left', 'up'];
const TURN_TICKS = 3;
const PATIENCE_TICKS = 40;
const DETOUR_MS = 8000;

const centre = (n) => n * TILE_PX + TILE_PX / 2;
const tileOf = (px) => Math.floor(px / TILE_PX);

export class Robot {
  constructor(office) {
    this.office = office;
    this.rng = makeRng(hashStr('cleaning robot'));
    this.phase = 'dock'; // 'dock' | 'fetch' (to the cat) | 'clean' | 'home'
    this.dir = 0;
    this.step = 0;
    this.sayUntil = 0;
    this._rest(office.now || 0, DOCK_MS / 3);
    this.tiles = new Set(); // the ones it is on, for people's ways to go round (office/path.js `also`)
    this.relayout(office.layout, true);
  }

  /** In this floor plan is there a dock, and with it a robot? */
  get here() {
    return Boolean(this.dock);
  }

  get facing() {
    return FACING[this.dir];
  }

  /** What it is doing, for its bubble and card (a key of shared/i18n.js). */
  words() {
    const cat = this.office.cat;
    if (cat && cat.ride) return 'robot_ride';
    return { dock: 'robot_dock', fetch: 'robot_fetch', clean: 'robot_clean', home: 'robot_home' }[this.phase];
  }

  /** Clicked. */
  beep(now) {
    this.sayUntil = now + SAY_MS;
  }

  _toDock(now) {
    this.phase = 'dock';
    this.path = null;
    this.to = null;
    this.floor = null;
    this._rest(now, DOCK_MS);
    if (this.dock) this._put(this.dock);
    this.dir = 1; // its front to the room
    this._mark();
  }

  /** In its dock from now on, for `least` and a while more; no later than after lunch. */
  _rest(now, least) {
    const lunch = todayAt(now, AFTER_LUNCH);
    this.restUntil = now + least + this.rng() * DOCK_SPAN_MS;
    if (now < lunch) this.restUntil = Math.min(this.restUntil, lunch);
  }

  _put(t) {
    this.at = { x: t.x, y: t.y };
    this.x = centre(t.x);
    this.y = centre(t.y);
  }

  /** The tiles it is on now, for the planner. */
  _mark() {
    const { planner, layout } = this.office;
    this.tiles.clear();
    if (this.phase === 'dock' || !this.at) {
      planner.also = null;
      return;
    }
    for (const t of [this.at, this.to]) if (t) this.tiles.add(t.y * layout.grid.w + t.x);
    planner.also = this.tiles;
  }

  /** A new floor plan (`full`), or the same one taller: it goes on where it is, unless that is no floor any more. */
  relayout(layout, full) {
    const now = this.office.now || 0;
    this.dock = layout.robotDock || null;
    this.floor = null;
    if (full || this.phase === 'dock' || !this.at || !layout.grid.isFree(this.at.x, this.at.y) || (this.to && !layout.grid.isFree(this.to.x, this.to.y))) {
      const rest = this.restUntil;
      this._toDock(now);
      if (rest > now) this.restUntil = rest;
      return;
    }
    if (this.phase !== 'clean') this._ask(this.phase === 'home' ? this.dock : null); // its search went with the old floor
    this._mark();
  }

  tick(now) {
    const o = this.office;
    if (!this.dock) return;
    if (o.reduced || !o.routines) {
      if (this.phase !== 'dock') this._toDock(now);
      return;
    }
    if (this.phase === 'dock') {
      if (now >= this.restUntil && !o.settling()) this._leave(now);
      return;
    }
    this.step++;
    if (this.turning > 0) {
      this.turning--;
      return;
    }
    const cat = o.cat;
    if (cat && cat.ride && (cat.pet || cat.ride.phase !== 'on')) return; // petted on its back, or the cat is just jumping
    this._look();
    if (this.to) {
      this._roll();
      return;
    }
    if (this.phase === 'clean' && now >= this.until) this._goHome();
    if (this.phase === 'clean') this._wander();
    else this._follow(now);
  }

  _leave(now) {
    this.until = now + ROUND_MS + this.rng() * ROUND_SPAN_MS;
    this.floor = null;
    this.phase = 'clean';
    this.run = 0;
    this.path = null;
    this.waited = 0;
    if (this.rng() < CAT_CHANCE && this.office.catCanRide()) {
      this.phase = 'fetch';
      this._ask(null);
    }
    this._mark();
  }

  _goHome() {
    this.phase = 'home';
    this._ask(this.dock);
  }

  /** The way to `goal`, or to a tile beside the cat: one search at a time through the people's planner. */
  _ask(goal) {
    const o = this.office;
    const { grid } = o.layout;
    let to = goal;
    if (!to && o.cat) {
      const [cx, cy] = [tileOf(o.cat.x), tileOf(o.cat.y)];
      const beside = DIRS.map(([dx, dy]) => ({ x: cx + dx, y: cy + dy })).filter((t) => grid.isFree(t.x, t.y));
      to = beside.sort((p, q) => this._far(p) - this._far(q))[0];
    }
    this.path = null;
    this.waited = 0;
    if (!to) {
      this.phase = 'clean';
      return;
    }
    const phase = this.phase;
    const ask = (this.ask = {});
    o.planner.request(ROBOT_ID, this.to || this.at, to, (path) => {
      if (this.ask !== ask || this.phase !== phase) return;
      if (path) this.path = path;
      else if (phase === 'home') this._toDock(o.now); // no way back: it is simply there
      else this.phase = 'clean';
    }, this._floor() && this.not);
  }

  _far(t) {
    return Math.abs(t.x - this.at.x) + Math.abs(t.y - this.at.y);
  }

  // ── Whose floor it is ────────────────────────────────────────────────────────────────

  /**
   * Floor it may wander over (1 for each tile of it): free, open on three sides (somebody going by takes two of them, it leaves by the
   * other), and none of `not`: the owner's office and the line at its door, the meeting room, the garden.
   */
  _floor() {
    if (this.floor) return this.floor;
    const L = this.office.layout;
    const { grid } = L;
    const rooms = [L.me, L.meet, ...(L.sportsRooms || []), (L.corners || []).find((c) => c.name === 'garden')].filter(Boolean);
    const indoorBottom = L.indoorBottom != null ? L.indoorBottom : grid.h - 1;
    const line = (L.me && L.me.queue) || [];
    this.not = new Set(line.map((q) => q.y * grid.w + q.x));
    const free = new Uint8Array(grid.w * grid.h);
    for (let y = 0; y < grid.h; y++) for (let x = 0; x < grid.w; x++) {
      const i = y * grid.w + x;
      if (y >= indoorBottom || rooms.some((z) => within(z, x, y))) this.not.add(i);
      else if (grid.isFree(x, y) && !this.not.has(i)) free[i] = 1;
    }
    const { w } = grid; // the outer walls keep the four neighbours of a free tile inside
    const floor = free.map((f, i) => (f && free[i - 1] + free[i + 1] + free[i - w] + free[i + w] >= 3 ? 1 : 0));
    this.floor = floor;
    this.been = new Uint8Array(free.length);
    return floor;
  }

  /**
   * Who is about, once a tick: `ways` holds the tiles people stand on and are about to step on; `near`: somebody on the move is right here.
   * The set is the same one every time.
   */
  _look() {
    const o = this.office;
    const w = o.layout.grid.w;
    const ways = (this.ways ||= new Set());
    ways.clear();
    this.near = false;
    const add = (x, y) => ways.add(Math.floor(y) * w + Math.floor(x));
    const mover = (m) => {
      add(m.x / TILE_PX, m.y / TILE_PX);
      if (!m.path || !m.path.length) return;
      for (let i = 0; i < m.path.length && i < WAY_TILES; i++) add(m.path[i].x, m.path[i].y);
      if (Math.abs(m.x - this.x) < NEAR_PX && Math.abs(m.y - this.y) < NEAR_PX) this.near = true;
    };
    for (const a of o.actors.values()) if (a.mode !== 'gone' && a.mode !== 'out' && a.target) mover(a);
    if (o.ownerWalk) mover(o.ownerWalk);
    const c = o.courier;
    if (c) {
      mover(c);
      if (c.sled) mover(c.sled);
      for (const p of c.holds || []) add(p.x, p.y);
    }
    if (o.tea) for (const p of o.tea.sides) add(p.x, p.y);
    if (o.moves.size) for (const m of o.movers()) for (const p of m.people) for (const [dx, dy] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) add(p.x / TILE_PX + dx, p.y / TILE_PX + dy);
    if (o.cat && !o.cat.ride) add(o.cat.x / TILE_PX, o.cat.y / TILE_PX);
  }

  _taken(t) {
    return this.ways.has(t.y * this.office.layout.grid.w + t.x);
  }

  // ── On its way ───────────────────────────────────────────────────────────────────────

  /** Towards the next tile, twice as fast out of somebody's way; it stands still while somebody goes by and it is not in their way. */
  _roll() {
    const [here, there] = [this._taken(this.at), this._taken(this.to)];
    if (there && !here) {
      if (this.path) this.path.unshift(this.to);
      [this.at, this.to] = [this.to, this.at]; // somebody comes that way: back
      this.dir = (this.dir + 2) % 4;
      this.run = 0;
      this._mark();
    } else if (this.near && !(here && !there)) return;
    const [tx, ty] = [centre(this.to.x), centre(this.to.y)];
    const dx = tx - this.x;
    const dy = ty - this.y;
    const pace = here || there ? 2 * STEP_PX : STEP_PX;
    if (Math.abs(dx) + Math.abs(dy) > pace) {
      if (dx) this.x += Math.sign(dx) * Math.min(pace, Math.abs(dx));
      else this.y += Math.sign(dy) * pace;
      return;
    }
    this._put(this.to);
    this.to = null;
    if (this.been) this.been[this.at.y * this.office.layout.grid.w + this.at.x]++;
    this._mark();
  }

  _go(dir, quick = false) {
    if (dir !== this.dir) {
      this.dir = dir;
      if (!quick) this.turning = TURN_TICKS;
    }
    this.to = { x: this.at.x + DIRS[dir][0], y: this.at.y + DIRS[dir][1] };
    this._mark();
  }

  /** Straight on, or a turn: towards the longest run of floor it has not been on, and never into anybody's way. */
  _wander() {
    const { grid } = this.office.layout;
    const floor = this._floor();
    // `any`: also where it would not go of itself, out of its dock or from beside the cat.
    const ahead = (d, any) => {
      const [x, y] = [this.at.x + DIRS[d][0], this.at.y + DIRS[d][1]];
      const i = y * grid.w + x;
      return (floor[i] === 1 || (any && grid.isFree(x, y) && !this.not.has(i))) && !this.ways.has(i);
    };
    const aside = this._taken(this.at);
    if (this.near && !aside) return; // people first
    if (!aside && this.run > 0 && ahead(this.dir, false)) {
      this.run--;
      this._go(this.dir);
      return;
    }
    let best = -1;
    let most = -1;
    const any = !DIRS.some((_, d) => ahead(d, false));
    for (let d = 0; d < 4; d++) {
      if (!ahead(d, any)) continue;
      let score = this.rng() * 1.5 - (d === (this.dir + 2) % 4 ? 4 : d === this.dir ? 2.5 : 0); // rather round a corner than on or back
      for (let n = 1; n <= 6; n++) {
        const x = this.at.x + DIRS[d][0] * n;
        const y = this.at.y + DIRS[d][1] * n;
        if (!grid.inBounds(x, y) || floor[y * grid.w + x] !== 1) break;
        score += this.been[y * grid.w + x] ? 0.2 : 1;
      }
      if (best < 0 || score > most) [best, most] = [d, score];
    }
    if (best < 0) return; // people all round it
    this.run = 2 + Math.floor(this.rng() * 7);
    this._go(best, aside);
  }

  /** Along the way it asked for: to the cat, or home. */
  _follow(now) {
    if (!this.path) return; // still being looked for
    if (this.phase === 'fetch' && this.office.catBoards(now)) {
      this.phase = 'clean';
      this.path = null;
      this.run = 0;
      return;
    }
    const next = this.path[0];
    if (!next) {
      if (this.phase === 'home') this._toDock(now);
      else this.phase = 'clean'; // the cat has gone elsewhere
      return;
    }
    if (this._taken(next) || this.near) {
      // Somebody is there: it waits, and cleans elsewhere for a while when that takes long.
      if (this._taken(this.at)) this._sidestep(next);
      else if (++this.waited > PATIENCE_TICKS) Object.assign(this, { phase: 'clean', until: now + DETOUR_MS, path: null, run: 0 });
      return;
    }
    this.waited = 0;
    const d = DIRS.findIndex(([dx, dy]) => this.at.x + dx === next.x && this.at.y + dy === next.y);
    if (d < 0) {
      this._ask(this.phase === 'home' ? this.dock : null); // off its way
      return;
    }
    this.path.shift();
    this._go(d);
  }

  /** Out of somebody's way, then on from there. */
  _sidestep(next) {
    const { grid } = this.office.layout;
    const d = DIRS.findIndex(([dx, dy]) => {
      const t = { x: this.at.x + dx, y: this.at.y + dy };
      return !(t.x === next.x && t.y === next.y) && grid.isFree(t.x, t.y) && !this._taken(t);
    });
    if (d < 0) return;
    this.path.unshift({ x: this.at.x, y: this.at.y });
    this._go(d, true);
  }

  /**
   * Somebody walking right by it goes a little round it: how far aside they are drawn (px), or null. Their ways go round it, and it gets out
   * of them, so that this is for the last step of a narrow place.
   */
  passing(a) {
    if (this.phase === 'dock' || a.mode !== 'walking') return null;
    const dx = a.x - this.x;
    const dy = a.y - this.y;
    if (Math.abs(dx) >= 15 || Math.abs(dy) >= 11) return null;
    if (a.facing === 'up' || a.facing === 'down') return { x: (dx >= 0 ? 15 : -15) - dx, y: 0 };
    return { x: 0, y: (dy >= 0 ? 11 : -11) - dy };
  }
}

// ── How it looks ────────────────────────────────────────────────────────────────────────

const sh = (c, t) => mixHex(c, '#000000', t);
const li = (c, t) => mixHex(c, '#ffffff', t);

function oval(b, cx, cy, rx, ry, c) {
  for (let y = -ry; y <= ry; y++) {
    const half = Math.round(rx * Math.sqrt(Math.max(0, 1 - (y * y) / ((ry + 0.5) * (ry + 0.5)))));
    if (half > 0) b.rect(cx - half, cy + y, half * 2, 1, c);
  }
}

/** The robot, 20 × 15, from above and in front: its bumper and its brush on the side it goes to. `frame` 0/1: the brush turning. */
export function paintRobot(facing, frame, th) {
  if (facing === 'right') return paintRobot('left', frame, th).flipX();
  const b = new PixelBuffer(20, 15);
  const top = th.night ? '#c3c8d1' : '#f4f5f8';
  const side = th.night ? '#6d747f' : '#a9b0bb';
  const dark = '#343841';
  const hair = th.night ? '#8a919c' : '#6c7480';
  // The brush, half under it.
  const k = frame & 1;
  if (facing === 'left') {
    b.rect(k ? 1 : 2, k ? 10 : 11, 3, 1, hair);
    b.rect(k ? 2 : 1, k ? 12 : 10, 1, 1, hair);
  } else if (facing === 'down') {
    b.rect(k ? 2 : 3, 12, 3, 1, hair);
    b.rect(k ? 4 : 2, 13, 1, 1, hair);
  }
  oval(b, 10, 9, 8, 4, side);
  oval(b, 10, 8, 8, 4, side);
  oval(b, 10, 6, 8, 4, top);
  for (let x = 3; x < 17; x++) if (b.alpha(x, 2)) b.px(x, 2, li(top, 0.6));
  // The bumper in front.
  if (facing === 'left') {
    for (let y = 4; y < 12; y++) for (let x = 1; x < 5; x++) if (b.alpha(x, y) && (x < 3 || y > 8)) b.px(x, y, dark);
  } else if (facing === 'down') {
    for (let y = 9; y < 14; y++) for (let x = 4; x < 16; x++) if (b.alpha(x, y)) b.px(x, y, y < 11 && (x < 5 || x > 14) ? side : dark);
  } else {
    for (let x = 5; x < 15; x++) if (b.alpha(x, 2)) b.px(x, 2, dark);
    b.rect(4, 3, 2, 1, dark);
    b.rect(14, 3, 2, 1, dark);
  }
  // The turret with its lens, and the seam of the lid round it.
  oval(b, 10, 6, 5, 2, sh(top, 0.07));
  oval(b, 10, 6, 4, 2, top);
  b.rect(8, 4, 4, 3, sh(top, 0.3));
  b.rect(8, 4, 4, 1, li(top, 0.2));
  b.rect(8, 6, 4, 1, dark);
  return b.outline(th.outline);
}

/** Where its light is on that picture, from the top left: on the lid, towards the back. */
const LIGHT = { left: { x: 14, y: 6 }, right: { x: 5, y: 6 }, down: { x: 9, y: 8 }, up: { x: 9, y: 8 } };

/** Its dock: a low station with a light, and the plate it rolls onto. */
export function paintDock(th) {
  const b = new PixelBuffer(24, 32);
  const body = th.night ? '#aab0bb' : '#e4e7ec';
  const plate = th.night ? '#3a3e47' : '#5b626e';
  b.rect(3, 20, 18, 9, plate);
  b.rect(4, 29, 16, 1, plate);
  b.rect(3, 20, 18, 1, li(plate, 0.25));
  b.rect(5, 6, 14, 15, body);
  b.rect(6, 5, 12, 1, body);
  b.rect(6, 5, 12, 1, li(body, 0.5));
  b.rect(5, 6, 1, 14, li(body, 0.4));
  b.rect(18, 6, 1, 15, sh(body, 0.16));
  b.rect(7, 9, 10, 4, '#2f343d');
  b.rect(7, 9, 10, 1, '#4a515d');
  b.rect(7, 16, 10, 5, sh(body, 0.3));
  b.outline(th.outline);
  return { buf: b, ox: 0, oy: 24 - 32, led: { x: 10, y: 11, w: 4, h: 1 } };
}

/** Draws the robot where it is; `r`: the renderer, which keeps its place for the pointer (robotRect). */
export function drawRobot(r, robot, state) {
  const { ctx, theme: th } = r;
  const tick = state.reduced ? 0 : state.tick;
  const out = robot.phase !== 'dock';
  const frame = out && !state.reduced && robot.to ? (robot.step >> 1) & 1 : 0;
  const facing = robot.facing;
  const sprite = r.cache.get(`robot|${facing}|${frame}|${th.name}`, () => paintRobot(facing, frame, th));
  if (!sprite) return;
  const x = Math.round(robot.x) - 10;
  const y = Math.round(robot.y) - 3;
  if (out) {
    ctx.fillStyle = th.shadow;
    ctx.fillRect(x + 4, y + 13, 12, 2);
  }
  sprite.draw(ctx, x, y);
  // Its light: blue at work, green in the dock, breathing slowly there.
  const at = LIGHT[facing];
  ctx.fillStyle = '#23272f';
  ctx.fillRect(x + at.x, y + at.y, 2, 2);
  ctx.globalAlpha = (out ? tick % 8 >= 5 : (tick >> 4) % 2 === 1) ? 0.6 : 1;
  ctx.fillStyle = out ? th.status.running : th.status.done;
  ctx.fillRect(x + at.x, y + at.y, 2, 2);
  ctx.globalAlpha = 1;
  r.robotRect = { x: x + 1, y: y + 1, w: 18, h: 13 };
}
