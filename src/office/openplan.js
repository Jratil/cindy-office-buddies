// Where everything stands in the open plan: one floor without walls, which office/layout.js then builds. From the top: under the windows the
// owner's glass office with the meeting room beside it, and the buddies' desks; the lounges; the project desks and the conversations
// (office/grid.js). The corners (office/corners.js) stand beside all of these, as far up as there is room for them, so that a small window
// shows a bit of everything. The width and the teams decide, never the height of the window.

import { CORNER_W, CORNER_H, CORNER_NAMES } from './corners.js';
import { CORNER_STEP, UNIT_H, SHARED_PLACE_W, AREA_FREE, AREA_FREE_TIGHT, workFloor } from './grid.js';
import { buddyBenchBreaks, deskFronts, BENCH_END, BENCH_AISLE } from './benches.js';
import { loungeSplit, LOUNGE_H_OPEN } from './lounge.js';

// Never narrower than two project areas side by side at the narrowest (1 + 1 + 6 + 2 + 6 + 1 + 1), nor than the owner's office with the
// meeting room. A narrower pane scrolls sideways.
export const OPEN_MIN_W = 18;
const MIN_W = 16; // with neither
const CORRIDOR_W = 26; // from this width there is a corridor along the side walls

export const ME_W = 8;
export const ME_H_OPEN = 5; // a free row under the windows (the owner's head), the chair, the desk, a free row (the rug), the glass front with the door
/** The meeting room, which has the owner's right-hand wall as its left one; the bigger one where there is room. */
export const MEET_W = 9;
export const MEET_W_BIG = 11;
export const BOARD_W = 2; // the summary board
export const BOARD_GAP = 1; // floor between it and the owner's glass
const GLASS_GAP = 2; // a walk between the buddies' desks and the glass

/**
 * How wide a row of n buddies is, their desks' ends and the walks between desks included. `close`: in a narrow window two desks lose the
 * ends that face each other before a buddy wraps onto another row.
 */
const buddiesW = (n, close) => 3 * n - 1 + 2 * BENCH_END + buddyBenchBreaks(n).size * ((close ? 0 : 2 * BENCH_END) + BENCH_AISLE - 1);

/** The rows of buddies' desks, at most `cap` wide: [{ items, close, used }]. */
function buddyRows(blocks, cap) {
  if (!blocks.length) return [];
  const most = (close) => {
    let n = 1;
    while (n < blocks.length && buddiesW(n + 1, close) <= cap) n++;
    return n;
  };
  // Shared out evenly (3 + 2, not 4 + 1), in the same order; with four buddies or more not so evenly that a row other than the last is down
  // to one desk.
  const split = (close) => {
    const per = most(close);
    const k = Math.ceil(blocks.length / per);
    const even = Array.from({ length: k }, (_, i) => Math.floor(blocks.length / k) + (i < blocks.length % k ? 1 : 0));
    const fours = Array.from({ length: k }, (_, i) => (i < k - 1 ? 4 : blocks.length - 4 * (k - 1)));
    const greedy = Array.from({ length: k }, (_, i) => (i < k - 1 ? per : blocks.length - per * (k - 1)));
    const wanted = blocks.length >= 4 && even.slice(0, -1).some((n) => n < 4) ? fours : even;
    const fits = wanted.every((n) => n > 0 && buddiesW(n, close) <= cap);
    let at = 0;
    return (k > 1 && fits ? wanted : greedy).map((n) => ({ items: blocks.slice(at, (at += n)), close }));
  };
  const twoDesks = (rows) => blocks.length < 4 || rows.slice(0, -1).every((r) => r.items.length >= 4);
  let rows = split(false);
  if (rows.length >= 2) {
    // The desks close up when that keeps two desks a row where they would not, or saves a row.
    const closed = split(true);
    const [was, now] = [twoDesks(rows), twoDesks(closed)];
    if ((now && !was) || (now === was && closed.length < rows.length)) rows = closed;
    // Only the rows that need it: a row that fits with its ends keeps them.
    for (const r of rows) if (r.close && buddiesW(r.items.length, false) <= cap) r.close = false;
  }
  for (const r of rows) r.used = buddiesW(r.items.length, r.close);
  return rows;
}

/** A project's area: how many shared desks for three it needs (`rows`; openPlan says how many of them stand side by side). */
export const openArea = (slots) => ({ slots, perRow: 3, rows: Math.ceil(Math.max(1, slots.length) / 3) });

/** How many corners stand beside the lounges, for an inside width: the lounges keep at least 14 tiles, and with three corners 32. */
const besideLounge = (inner) => (inner < 22 ? 0 : inner < 30 ? 1 : inner < 56 ? 2 : inner < 64 ? 3 : 4);

// Which corner stands where, the first that is left: the garden by the windows, the lively ones by the lounge.
const NAMES = {
  top: ['garden', 'post', 'tennis', 'gym'],
  lounge: ['gym', 'tennis', 'garden', 'post'],
  buddies: ['gym', 'tennis', 'post', 'garden'],
  floor: CORNER_NAMES,
};

/** The building's width in tiles, walls included, for a window of `width` tiles: an even number. */
export function openWidth(width, { buddies, areas, loose }, opts) {
  const two = areas.length + (loose ? 1 : 0) >= 2 || buddies.length >= 4 || (opts.me && opts.meet);
  const w = Math.max(two ? OPEN_MIN_W : MIN_W, Math.floor(width));
  return w - (w % 2);
}

/**
 * Puts everything in its place in a building `W` tiles wide with a north wall of `wall` rows. The blocks (office/layout.js) get their x and
 * y, an area also its columns and desk rows. `buddies` and `areas` are in their order, `loose` is the conversations' block or null, `seats`
 * the seat memory; opts as buildLayout's.
 *
 * Returns { margin (a corridor along the side walls: 1 or 0), top (the first row of floor), rows (of buddies: [{ items, close, x, y }]), me: { x, y, w, h, board } and
 * meet: { x, y, w, h } or null, lounges: [{ theme, x, y, w, h }], corners: [{ name, x, y, half (placeCorner) }], low (the lounges are by the front door),
 * last (they are the last of all), end (the first row below it all) }.
 */
export function openPlan(W, wall, { buddies, areas, loose }, opts, seats) {
  const margin = W >= CORRIDOR_W ? 1 : 0;
  const inner = W - 2 - 2 * margin;
  const x0 = 1 + margin;
  const walk = margin ? 0 : 1; // without a corridor the desks keep a tile of floor from the wall
  const places = []; // of the corners: { at, x, y, near (a lounge or a buddy's desk is on its left, with but a tile of floor between them) }
  const wanted = opts.corners === true ? CORNER_NAMES : opts.corners || [];
  let left = wanted.length;
  /** How many of the corners that are left fit into a rectangle, `across` side by side, and how wide they are then. */
  const fit = (w, h) => {
    const cols = Math.floor((w + 1) / (CORNER_W + 1));
    const n = Math.max(0, Math.min(left, cols * Math.floor((h + 1) / CORNER_STEP)));
    const across = Math.min(n, cols);
    return { n, across, w: n ? across * (CORNER_W + 1) - 1 : 0 };
  };
  const put = (at, { n, across }, x, y, near = false) => {
    for (let i = 0; i < n; i++) places.push({ at, x: x + (i % across) * (CORNER_W + 1), y: y + Math.floor(i / across) * CORNER_STEP, near });
    left -= n;
  };

  const rows = buddyRows(buddies, W - 4);
  deskFronts(rows, seats);
  const lounge = loungeBand(inner, left);
  left -= lounge.corners;

  // Under the windows: the glass rooms, with the first buddies beside them where those fit.
  const first = rows[0];
  const glass = opts.me ? ME_W + (opts.meet ? MEET_W - 1 : 0) : 0;
  const shares = Boolean(glass && first && walk + first.used + GLASS_GAP + glass <= inner);
  // Desks and glass stand right under the windows; the names of anything else need a row.
  const top = wall + (glass || first ? 0 : 1);
  let y = top;
  let me = null;
  let meet = null;
  const glassAt = (x, big) => {
    me = { x, y, w: ME_W, h: ME_H_OPEN, board: false };
    if (opts.meet) meet = { x: x + ME_W - 1, y, w: big ? MEET_W_BIG : MEET_W, h: ME_H_OPEN };
  };
  if (glass) {
    let spare = inner - glass - (shares ? walk + first.used + GLASS_GAP : 0);
    const take = (w, wanted = true) => wanted && spare >= w && ((spare -= w), true);
    // What there is room for beside them, the first things first: a corner, the summary board (else it stands in the lounge), another corner,
    // a bigger meeting room.
    const ends = [take(CORNER_W + 1, left > 0)];
    const board = take(BOARD_W + BOARD_GAP);
    ends.push(take(CORNER_W + 1, left > 1 && ends[0]));
    const big = take(MEET_W_BIG - MEET_W, Boolean(opts.meet));
    const n = ends.filter(Boolean).length;
    left -= n;
    // The floor that is over is shared out between them and the walls.
    const gap = Math.floor(spare / (n + 2));
    let x = x0 + Math.floor((spare - n * gap) / 2);
    const corner = () => {
      places.push({ at: 'top', x, y });
      x += CORNER_W + 1 + gap;
    };
    if (ends[0]) corner();
    if (shares) {
      first.x = x + walk;
      x = first.x + first.used + GLASS_GAP;
    }
    if (board) x += BOARD_W + BOARD_GAP;
    glassAt(x, big);
    me.board = board;
    x += ME_W + (meet ? meet.w - 1 : 0) + 1 + gap;
    if (ends[1]) corner();
    if (!shares) y += ME_H_OPEN + 1; // and the line at the owner's door in front of it
  }

  rows.forEach((r, i) => {
    r.y = y;
    r.h = Math.max(...r.items.map((b) => b.h));
    const desks = r.items.some((b) => b.rows > 0); // the row ends with chairs, not with the fronts of desks
    const more = i < rows.length - 1;
    const tags = r.benches.some((b) => b.front.mixed); // under the last chairs, down into the next row
    const gap = more ? (desks && !tags ? 0 : 1) : desks ? 1 : 2;
    if (shares && i === 0) {
      r.h = Math.max(r.h, ME_H_OPEN + 1 - gap); // the glass, and the line in front of it
      // Under those, where the desks in front of the buddies go on further down.
      const x = me.x - (me.board ? BOARD_W + BOARD_GAP : 0);
      const w = me.x + me.w + (meet ? meet.w - 1 : 0) - x;
      const some = fit(w, r.h - ME_H_OPEN - 1);
      put('buddies', some, x + Math.floor((w - some.w) / 2), y + ME_H_OPEN + 1);
    } else {
      const some = fit(inner - walk - r.used - 1, Math.max(r.h, CORNER_H));
      const all = r.used + (some.n ? some.w + 1 : 0);
      r.x = x0 + Math.max(some.n ? walk : 0, Math.floor((inner - all) / 2));
      put('buddies', some, r.x + r.used + 1, y, true);
      if (some.n) r.h = Math.max(r.h, CORNER_H + 1 - gap);
    }
    // The buddies, left to right: a tile between two at a desk, a walk between two desks.
    const ends = buddyBenchBreaks(r.items.length);
    let x = r.x + BENCH_END;
    r.items.forEach((b, k) => {
      Object.assign(b, { x, y });
      x += b.w + 1 + (ends.has(k) ? (r.close ? 0 : 2 * BENCH_END) + BENCH_AISLE - 1 : 0);
    });
    // Under a desk with less in front of it than another one of its row has.
    const from = r.benches.map((b) => b.items[0].x - b.left);
    const to = r.benches.map((b) => b.items.at(-1).x + 2 + b.right);
    r.benches.forEach((b, k) => {
      const x1 = k ? to[k - 1] + 1 : from[0];
      const x2 = k < from.length - 1 ? from[k + 1] - 1 : to[k] + 1;
      const free = y + b.items[0].h + 1;
      const some = fit(x2 - x1, y + r.h + Math.min(gap, 1) - 1 - free);
      put('buddies', some, Math.min(from[k], x2 - some.w), free);
    });
    y += r.h + gap;
  });

  // The project desks, the areas a little closer together where that makes the floor lower.
  const above = opts.standaloneAt === 'above';
  const floorFor = (free) => {
    const w = 3 * SHARED_PLACE_W + free;
    const plan = workFloor({ desks: areas.map((b) => b.rows), loose: loose ? loose.rows : 0, above, corners: left }, Math.max(1, Math.floor((W - 2) / (w + 1))));
    return { w, ...plan };
  };
  let floor = null;
  if (areas.length || loose || left) {
    floor = floorFor(AREA_FREE);
    const tight = floorFor(AREA_FREE_TIGHT);
    if (tight.tall < floor.tall) floor = tight;
  }

  const low = opts.loungeAt === 'bottom';
  const lounges = [];
  const placeBand = () => {
    const band = lounge.items;
    const used = band.reduce((n, b) => n + b.w, 0) + band.length - 1;
    const more = band.length > 1 ? Math.min(3, Math.floor((inner - used) / (band.length - 1))) : 0;
    let x = x0 + Math.floor((inner - used - more * (band.length - 1)) / 2);
    band.forEach((b, i) => {
      if (b.theme) lounges.push({ ...b, x, y, h: LOUNGE_H_OPEN });
      else places.push({ at: 'lounge', x, y: y + 1, near: !more && Boolean(band[i - 1]?.theme) });
      x += b.w + 1 + more;
    });
    y += LOUNGE_H_OPEN + 2;
  };
  const columns = new Set(); // where those of the project desks begin
  const placeFloor = () => {
    const step = floor.w + 1;
    // An odd tile over goes to the left: the right has the last area's free tiles anyway.
    const from = x0 + Math.ceil((inner - (floor.cols * step - 1)) / 2);
    const own = left ? 0 : 1; // without a corner among them the areas and the conversations are each in the middle of the columns
    const middle = (cols) => own * Math.floor((floor.cols - cols) / 2);
    const used = Math.max(0, ...floor.places.map((p, i) => p.col + floor.shapes[i].cols));
    const settle = (b, { cols, rows: n }, { col, unit }) => {
      const rowsAt = floor.tops.slice(unit, unit + n).map((t) => t - floor.tops[unit]);
      Object.assign(b, { cols, rows: n, colW: step, w: cols * step - 1, rowsAt, h: rowsAt[n - 1] + UNIT_H - 1, x: from + col * step, y: y + floor.tops[unit] });
    };
    areas.forEach((b, i) => settle(b, floor.shapes[i], { col: middle(used) + floor.places[i].col, unit: floor.places[i].unit }));
    if (loose) settle(Object.assign(loose, { band: true }), floor.row, { col: middle(floor.row.cols), unit: floor.row.unit });
    for (const c of floor.corners) places.push({ at: 'floor', x: from + c.col * step, y: y + c.y });
    for (let c = 0; c < floor.cols; c++) columns.add(from + c * step);
    y += floor.tall + 2;
  };
  if (!low) placeBand();
  if (floor) placeFloor();
  if (low) placeBand();

  // In line with the mats of a column of desks, half a tile further to the left (office/corners.js placeCorner), where that is not too close to
  // what is there: among the desks always, elsewhere those that happen to stand over one.
  for (const p of places) {
    const beside = places.find((q) => q.y === p.y && q.x === p.x - CORNER_W - 1);
    p.half = p.at === 'floor' || (columns.has(p.x) && !p.near && !(beside && !beside.half));
  }

  // Each corner's place gets the first name of its list that no other has.
  const free = new Set(wanted);
  const corners = [];
  for (const at of ['top', 'lounge', 'buddies', 'floor']) {
    for (const p of places.filter((q) => q.at === at)) {
      const name = NAMES[at].find((n) => free.has(n));
      free.delete(name);
      corners.push({ name, x: p.x, y: p.y, half: p.half });
    }
  }
  return { margin, top, rows, me, meet, lounges, corners, low, last: low || !floor, end: y - 2 };
}

/** The lounges and the corners beside them, left to right, for an inside width: { corners: how many, items: [{ theme, w } or { w }] }. */
function loungeBand(inner, left) {
  const corners = Math.min(left, besideLounge(inner));
  const { w, themes } = loungeSplit(inner - corners * (CORNER_W + 1), corners ? 30 : undefined); // between corners two small ones look better than one long one
  const some = (n) => Array.from({ length: n }, () => ({ w: CORNER_W }));
  return { corners, items: [...some(Math.floor(corners / 2)), ...themes.map((theme) => ({ theme, w })), ...some(Math.ceil(corners / 2))] };
}
