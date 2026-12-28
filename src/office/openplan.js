// Where everything stands in the open plan; office/layout.js builds it. From the windows down, with glass between them: a row with a floor of
// its own for the buddies, the owner's office and the meeting room; the lounge; the desks, where the projects, the team at work together and
// the shared desks stand on one grid of columns, and the buddies' desks on the same ones.
//
// Wide: an aisle from the front door up to the windows; beyond it, behind glass as well, the lounge with the sports rooms at its foot, narrower
// than the work. Narrow: the lounge lies above the desks and the sports rooms under them. Each of the two can be put elsewhere, for either
// width by itself (office/lounge.js BREAK_PLACES). The width and the teams decide, never the height of the window: what that has over is ground
// in front of the door (office/corners.js placeFrontGarden), so nobody moves for it.

import { SPORTS_CORNERS, FUTURE_CORNER_NAMES, SPORT_H } from './corners.js';
import { UNIT_H, SHARED_PLACE_W, lowGrid } from './grid.js';
import { sitInFront, BENCH_END } from './benches.js';
import { BREAK_PLACES, breakKey, BANK_H, BAND_H, CAFE_H, livingRoom, waysDown } from './lounge.js';
import { pickOf } from '../shared/util.js';

// Never narrower than two project areas side by side, nor than the owner's office with the meeting room. A narrower pane scrolls sideways.
export const OPEN_MIN_W = 18;
const MIN_W = 16; // with neither
const TWO_SIDES = 40; // from this width there is a side for the breaks
const ROOMY = 58; // and from this one it is as wide as the lounge likes to be, never more than three tenths
const SIDE_W = 16;
const SIDE_W_SLIM = 11;
const SIDE_W_VAST = 24; // from twice that width
const AISLE_W = 3; // two tiles to walk, then the glass
const LANE = 2; // rows to walk along the south wall
const ROOM_MIN = 8; // a sports room with a side of its own

export const ME_W = 8;
/** A free row under the windows (the owner's head), the chair, the desk, a free row (the rug), the glass front with the door. */
export const ME_H_OPEN = 5;
/** The meeting room, which has the owner's right-hand wall as its left one; the bigger one where there is room. */
export const MEET_W = 9;
export const MEET_W_BIG = 11;
export const BOARD_W = 2; // the summary board
export const BOARD_GAP = 1; // floor between it and the owner's glass (rooms style)
const GLASS_GAP = 2; // a walk between the buddies' desks and the owner's glass
/**
 * What the row along the windows, all of it the same, and the desks stand on: kept in /kv under `future` by these names, once picked. The first
 * is theirs without a choice. 'charcoal': a carpet too; 'planks': the floor of the classic layout; 'lounge': like that.
 */
export const OFFICE_FLOORS = Object.freeze({
  floor: Object.freeze(['carpet', 'charcoal', 'stone', 'planks', 'boards', 'lounge']),
  deskFloor: Object.freeze(['stone', 'carpet', 'charcoal', 'planks', 'boards', 'lounge']),
});
/** The row along the windows is at least this tall: the glass rooms, and the row in front of them, for the line at the owner's door and to walk. */
const WINDOW_ROW_H = ME_H_OPEN + 1;

const DESK_W = 3 * SHARED_PLACE_W; // 6
const STEP = DESK_W + 2; // from one column of desks to the next, at the least …
const STEP_WIDE = DESK_W + 4; // … and where there is floor over
/** The floor changes at the foot of the glass, that far down its row. */
const FOOT_OF_GLASS = 17 / 24;

/** Whether a window `width` tiles wide has a side for the breaks. */
export const hasSide = (width) => width >= TWO_SIDES;

/** An area of desks: how many shared desks for three it needs (`rows`; openPlan says how many of them stand side by side). */
export const openArea = (slots) => ({ slots, perRow: 3, rows: Math.ceil(Math.max(1, slots.length) / 3) });

/** The building's width in tiles, walls included, for a window of `width` tiles: an even number. */
export function openWidth(width, { buddies, areas, loose, orca }, opts) {
  const two = areas.length + (loose ? 1 : 0) + (orca ? 1 : 0) >= 2 || buddies.length >= 4 || (opts.me && opts.meet);
  const w = Math.max(two ? OPEN_MIN_W : MIN_W, Math.floor(width));
  return w - (w % 2);
}

// ── The desks ───────────────────────────────────────────────────────────────────────────────

/**
 * All the desks on a floor `w` tiles wide, in the fewest columns that fill it. `blocks`: the areas in their order, each at the first place that
 * is free for it, so that a later one fills what an earlier one left. Returns { cols, step, floor (office/grid.js lowGrid), w: how wide they
 * are }.
 */
function columnsFor(blocks, w) {
  const most = Math.max(1, Math.floor((w + STEP - DESK_W) / STEP));
  const stepOf = (cols) => Math.floor((w - DESK_W) / Math.max(1, cols - 1));
  let cols = Math.min(2, most);
  while (cols < most && stepOf(cols) > STEP_WIDE) cols++;
  const step = Math.min(STEP_WIDE, Math.max(STEP, stepOf(cols)));
  return { cols, step, floor: lowGrid(blocks.map((b) => b.rows), cols), w: (cols - 1) * step + DESK_W };
}

/** Puts the desks down, from row `y` on. Returns the row under them all. */
function placeDesks(blocks, { x, step, floor }, y) {
  blocks.forEach((b, i) => {
    const { cols, rows } = floor.shapes[i];
    const { col, unit } = floor.places[i];
    const rowsAt = floor.tops.slice(unit, unit + rows).map((t) => t - floor.tops[unit]);
    Object.assign(b, { cols, rows, colW: step, w: (cols - 1) * step + DESK_W, rowsAt, h: rowsAt[rows - 1] + UNIT_H - 1, x: x + col * step, y: y + floor.tops[unit] });
  });
  return y + floor.tall + 1;
}

// ── The breaks ──────────────────────────────────────────────────────────────────────────────

/**
 * The lounge and the sports rooms across a floor `w` wide: side by side, or the rooms under the lounge. Rooms by themselves stand either
 * side of a way down, `way` where the building has one ([from, to]), else in the middle. `lined`: there is a line of glass in the row over
 * `y`, which is the back of the rooms right under it. A room's `back`: whether it has one of its own; its `sides`, left and right: glass of
 * its own ('own'), one pane with the next room ('shared'), the line of glass along the breaks ('line') or the building's wall ('outer').
 * Returns { y: the row under them and the one to walk along at their foot, ways: where one comes in from above }.
 */
function placeBreaks(out, { lounge, sports }, { x, y, w, right, way = null, lined = true }) {
  const n = sports.length;
  const side = (at) => (at === 1 || at === right ? 'outer' : 'own');
  const beside = Math.min(SIDE_W, Math.max(ROOM_MIN, Math.floor(w / 5)));
  if (lounge && n && w >= SIDE_W + 1 + n * beside) {
    const wide = w - n * beside - 1;
    out.lounges.push({ x, y, w: wide, h: BAND_H, tall: false });
    sports.forEach((name, i) => out.rooms.push({ name, x: x + w - (n - i) * beside, y: lined ? y - 1 : y, w: beside, h: SPORT_H, back: !lined, sides: [i ? 'shared' : 'own', i < n - 1 ? 'shared' : side(x + w)] }));
    return { y: y + BAND_H, ways: waysDown(wide).map(([from, to]) => [x + from, x + to]) };
  }
  let ways = null;
  if (lounge) {
    out.lounges.push({ x, y, w, h: BAND_H, tall: false });
    ways = waysDown(w).map(([from, to]) => [x + from, x + to]);
    y += BAND_H;
  }
  if (!n) return { y, ways };
  const back = lounge || !lined;
  const at = back ? y : y - 1;
  const gap = Math.max(2, Math.min(4, w - 2 * SIDE_W));
  const [from, to] = way || [x + Math.floor((w - gap) / 2), x + Math.floor((w - gap) / 2) + gap];
  sports.forEach((name, i) => {
    const wide = Math.min(SIDE_W, i ? x + w - to : from - x);
    const left = i ? to : from - wide;
    out.rooms.push({ name, x: left, y: at, w: wide, h: SPORT_H, back, sides: i ? ['own', side(left + wide)] : [side(left), 'own'] });
  });
  // A single one has a place to sit across the way.
  if (n < 2) out.lounges.push({ x: to, y, w: Math.min(SIDE_W, x + w - to), h: SPORT_H, tall: true, more: true });
  return { y: at + SPORT_H + 1, ways: ways || [[from, to]] };
}

/** Where one goes through a line of glass from `from` to `to`: every 24 tiles or so, between two of the columns of desks under it (`grid`). */
function openings(from, to, grid) {
  const n = Math.max(1, Math.round((to - from) / 24));
  const between = Array.from({ length: grid.cols - 1 }, (_, k) => grid.x + (k + 1) * grid.step - (grid.step - DESK_W) / 2);
  const out = [];
  for (let i = 0; i < n; i++) {
    const at = from + ((to - from) * (i + 0.5)) / n;
    const mid = between.reduce((best, g) => (best === null || Math.abs(g - at) < Math.abs(best - at) ? g : best), null) ?? at;
    const a = Math.max(from, Math.min(to - 4, Math.round(mid - 2)));
    if (!out.length || a > out.at(-1)[1]) out.push([a, a + 4]);
  }
  return out;
}

/** Where one comes into a lounge from its left: up to three rows wherever nothing stands in its first two columns. [[from, to]] */
function waysIn(z) {
  const { parts, spots } = livingRoom(z);
  const taken = new Set();
  for (const p of [...parts, ...spots]) if (p.x < 2) for (let y = p.y; y < p.y + (p.h || 1); y++) taken.add(y);
  const out = [];
  for (let y = 0; y < z.h; y++) {
    let to = y;
    while (to < z.h && !taken.has(to)) to++;
    if (to - y >= 2) out.push([z.y + Math.max(y, Math.floor((y + to - 3) / 2)), z.y + Math.min(to, Math.floor((y + to - 3) / 2) + 3)]);
    y = to;
  }
  return out;
}

/** So many of `n` columns of buddies are left of the walk in the middle, where the day's summary stands. */
const leftOfBoard = (n) => Math.max(1, Math.floor(n / 2));

/**
 * The rows of buddies from `y` on, each right under the desks of the one before: its own first row, free for the heads, is the walk between
 * them. Two sit at a desk, on the columns of the desks further down (`x`, `step`, `cols`): as wide as those, and a tile more on the side
 * away from the walk in the middle. `near`: so many columns there are beside the glass rooms, down to row `under` (0: none, the buddies are
 * under them). Returns [{ y, h, benches: [{ items, left, right, front }] (office/benches.js) }].
 */
function seatBuddies(buddies, { x, step, cols }, { y, near, under }, seats) {
  const rows = [];
  const middle = leftOfBoard(near || cols);
  for (let at = 0; at < buddies.length;) {
    const benches = [];
    for (let k = 0; k < (y < under ? near : cols) && at < buddies.length; k++, at += 2) {
      const items = buddies.slice(at, at + 2);
      const right = k >= middle;
      // Where the columns are close, the two desks at the walk in the middle have no end there: one walks past the board on both sides.
      const ends = step < STEP_WIDE && (right ? k === middle : k === middle - 1 && items.length > 1);
      const bench = { items, left: right && ends ? 0 : BENCH_END, right: !right && ends ? 0 : BENCH_END };
      sitInFront(bench, seats);
      items.forEach((b, i) => Object.assign(b, { x: x + k * step + (right ? BENCH_END : 0) + i * 3, y }));
      benches.push(bench);
    }
    const h = Math.max(...benches.flatMap((b) => b.items.map((q) => q.h)));
    rows.push({ y, h, benches });
    y += h;
  }
  return rows;
}

/**
 * The row along the windows, from (`x0`, `y0`) on and `w` tiles wide: the glass rooms, and the buddies on the columns of `grid`. Beside the
 * glass rooms, on their left, where that takes no more floor: the first row right at the windows, in line with the owner's own desk, and only
 * what is left over goes on under the glass rooms. Else all of them under those. In the walk in the middle of their last row, in front of
 * everybody, stands the day's summary. Returns { rows, me, meet, plants, boardAt, y: the row under it }.
 */
function windowRow(buddies, opts, { x0, y0, w, two, grid }, seats) {
  const { x, step, cols } = grid;
  const n = buddies.length;
  const pairs = Math.ceil(n / 2);
  const glassW = (meetW) => (opts.me ? ME_W + (opts.meet ? meetW - 1 : 0) : 0);
  // Where the glass rooms begin beside so many desks: a walk after the last one, which may be one buddy's; after a single desk there is the
  // board in that walk.
  const after = (near) => (near > 1 ? x + (near - 1) * step + DESK_W + BENCH_END + GLASS_GAP - (near === pairs && n % 2 ? 3 : 0) : x + STEP_WIDE);
  const under = y0 + (opts.me ? ME_H_OPEN : 0); // the first row in front of the glass rooms
  const seated = (near) => seatBuddies(buddies, grid, { y: near ? y0 : under, near, under: near ? under : 0 }, seats);
  // The last of them; without any the row for the line at the owner's door and one for the board. Then a row to walk.
  const lastOf = (rows) => rows.at(-1) || (opts.me ? { y: under, h: 2 } : { y: y0 - 1, h: 0 });
  const endOf = (rows) => Math.max(y0 + (opts.me ? WINDOW_ROW_H : 0), lastOf(rows).y + lastOf(rows).h + 1);
  const big = w >= ME_W + MEET_W_BIG - 1 + (two ? GLASS_GAP : 0) ? MEET_W_BIG : MEET_W;
  let way = { near: 0, meetW: big, end: endOf(seated(0)) };
  // The bigger meeting room beside them, or the smaller one where that is lower.
  for (const meetW of two && opts.me ? [big, MEET_W] : []) {
    let near = Math.min(cols, pairs);
    while (near && after(near) + glassW(meetW) >= x0 + w) near--;
    if (!near || near < Math.min(2, pairs)) continue;
    const end = endOf(seated(near));
    if (end < way.end || (end === way.end && !way.near)) way = { near, meetW, end };
  }
  const { near, meetW, end } = way;
  const rows = seated(near);
  const meX = near ? after(near) : two ? x : x0 + Math.floor((w - glassW(meetW)) / 2);
  const me = opts.me ? { x: meX, y: y0, w: ME_W, h: ME_H_OPEN } : null;
  const meet = me && opts.meet ? { x: meX + ME_W - 1, y: y0, w: meetW, h: ME_H_OPEN } : null;
  const last = lastOf(rows);
  const boardAt = me && {
    x: x + (leftOfBoard(near || cols) - 1) * step + DESK_W + Math.floor(((near === 1 ? STEP_WIDE : step) - DESK_W - BOARD_W) / 2),
    y: Math.max(last.y + last.h - 1, near ? under - 1 : 0), // beside the glass rooms no further back than their front
  };
  // Where it goes on for longer something green stands at the windows.
  const plants = [];
  if (two && me) for (let at = me.x + glassW(meetW) + 3; at < x0 + w - 3; at += 5) plants.push({ x: at, y: y0 });
  return { rows, me, meet, plants, boardAt, y: end };
}

/**
 * The side for the breaks, `w` tiles wide from (`x`, `y`) down to `end`, the first row under it: the lounge, or only a café where the lounge
 * is elsewhere, and the sports rooms at its foot, on a slim side one under the other. The glass along it is left of `x`, the building's wall
 * right of it: they are the rooms' sides as well.
 */
function placeSide(out, { lounge, sports }, { x, y, w, end }) {
  const n = sports.length;
  const slim = w === SIDE_W_SLIM;
  const tall = roomsTall(n, slim);
  const spare = end - LANE - y - tall; // rows beside the rooms'
  // The rooms stay in the first view: on a side that goes on for longer there is more to sit on under them.
  const over = tall && spare > BANK_H + 14 ? spare - (BANK_H + 7) : 0;
  const roomsY = y + spare - over;
  const places = [{ x, y, w, h: spare - over, tall: true, ...(lounge ? {} : { cafe: true }) }];
  sports.forEach((name, i) => {
    if (slim) out.rooms.push({ name, x, y: roomsY + i * (SPORT_H + 1), w, h: SPORT_H, back: true, sides: ['line', 'outer'] });
    else out.rooms.push({ name, x: x + (i * w) / n, y: roomsY, w: w / n, h: SPORT_H, back: true, sides: [i ? 'shared' : 'line', i < n - 1 ? 'shared' : 'outer'] });
  });
  const lanes = slim && n > 1 ? [roomsY + SPORT_H] : []; // in front of the upper room's door
  if (over) {
    lanes.push(roomsY + tall);
    places.push({ x, y: roomsY + tall + 1, w, h: over - 1, tall: true, more: true });
  }
  out.lounges.push(...places);
  out.glass.push({ x: x - 1, y0: y, y1: end - LANE, gaps: [...places.flatMap(waysIn), ...lanes.map((row) => [row, row + 1])] });
}
/** Rows `n` sports rooms take on a side; one under the other with a row to walk between them. */
const roomsTall = (n, slim) => (!n ? 0 : slim ? (SPORT_H + 1) * n - 1 : SPORT_H);

/**
 * Everything in a building `W` tiles wide with a north wall of `wall` rows. `seats`: the seat memory. Gives every block of `buddies`,
 * `orca`, `areas` and `loose` its place and returns
 *   rows          the rows of buddies
 *   me, meet      the glass rooms, or null
 *   boardAt       where the day's summary stands, or null
 *   plants        at the windows: [{ x, y }]
 *   lounges       [{ x, y, w, h, tall: down one side, else across }], the lounge itself first
 *   rooms         the sports rooms: [{ name, x, y, w, h, back, sides }] (placeBreaks)
 *   glass         lines nobody walks through but where they are open: { y, x0, x1, gaps } across, { x, y0, y1, gaps } down
 *   floors        what the floor is made of, from the bottom up, that of the desks first: [{ kind, x, y, w, h }]
 *   south         the south wall's row; doorX: the front door's left tile; yard: whether there is a garden in front of it
 */
export function openPlan(W, wall, parts, opts, seats) {
  const { buddies, orca = null, areas, loose } = parts;
  const x0 = 1;
  const inner = W - 2;
  const top = wall;
  const two = hasSide(W);
  const wanted = opts.corners === true ? FUTURE_CORNER_NAMES : opts.corners || [];
  const sports = SPORTS_CORNERS.filter((n) => wanted.includes(n));
  const yard = wanted.includes('garden');
  const work = Boolean(orca || areas.length || loose);

  // The breaks: down the side, above the desks or under them.
  const [loungeAt, sportsAt] = ['lounge', 'sports'].map((what) => pickOf(BREAK_PLACES[breakKey(what, two)], opts[what + 'At']));
  const [side, middle, bottom] = ['side', 'middle', 'bottom'].map((at) => ({ lounge: loungeAt === at, sports: sportsAt === at ? sports : [] }));
  const has = (b) => b.lounge || b.sports.length > 0;

  const sideW = !has(side) ? 0 : W < ROOMY || !side.lounge ? SIDE_W_SLIM : W < 2 * ROOMY ? SIDE_W : SIDE_W_VAST;
  const sideX = x0 + inner - sideW;
  const aisle = sideW ? sideX - AISLE_W : null;
  const w = aisle ? aisle - x0 : inner; // the side for the work
  const sideH = sideW ? (side.lounge ? BANK_H : CAFE_H) + roomsTall(side.sports.length, sideW === SIDE_W_SLIM) + LANE : 0;
  const out = { lounges: [], rooms: [], glass: [], floors: [] };

  // ── The work ──
  // The team at work together and the conversations are areas like the projects, after them all or before them.
  const others = [orca, loose].filter(Boolean);
  const blocks = opts.standaloneAt === 'above' ? [...others, ...areas] : [...areas, ...others];
  const grid = columnsFor(blocks, w - 2);
  grid.x = x0 + Math.floor((w - grid.w) / 2);
  const { rows, me, meet, plants, boardAt, y: under } = windowRow(buddies, opts, { x0, y0: top, w, two, grid }, seats);
  const strip = under > top; // there is something along the windows
  const line = (y, gaps = openings(x0, x0 + w, grid)) => out.glass.push({ y, x0, x1: x0 + w, gaps });
  let y = strip ? under + 1 : under;
  if (has(middle)) {
    const across = placeBreaks(out, middle, { x: x0, y, w, right: x0 + inner, lined: strip });
    if (strip) line(under, across.ways);
    y = across.y;
    if (work) line(y);
    y += 1;
  } else if (strip && work) line(under);
  const deskTop = y;
  if (work) y = placeDesks(blocks, grid, y + 1);

  // ── The breaks beside it and under it ──
  const end = Math.max(y + 1, top + sideH); // the first row under the work and the side
  if (sideW) placeSide(out, side, { x: sideX, y: top, w: sideW, end });
  let south = end;
  const alone = !strip && !work && !sideW; // there is nothing above it
  if (has(bottom)) {
    const across = placeBreaks(out, bottom, { x: x0, y: alone ? end : end + 1, w: inner, right: x0 + inner, way: aisle && [aisle, aisle + AISLE_W], lined: !alone });
    if (!alone) out.glass.push({ y: end, x0, x1: x0 + inner, gaps: across.ways });
    south = across.y + LANE - 1;
  }

  // ── What the floors are made of ──
  const floor = (kind, x, from, wide, to) => out.floors.push({ kind, x, y: from, w: wide, h: to - from });
  const picked = (key) => pickOf(OFFICE_FLOORS[key], opts[key]).replace('lounge', 'oak');
  floor(picked('deskFloor'), x0, top, inner, south);
  if (sideW) floor('oak', sideX, top, sideW, end);
  if (has(middle)) floor('oak', x0, top, w, work ? deskTop - 1 + FOOT_OF_GLASS : deskTop);
  if (strip) floor(picked('floor'), x0, top, w, under + (work || has(middle) ? FOOT_OF_GLASS : 0));
  if (has(bottom)) floor('oak', x0, alone ? top : end + FOOT_OF_GLASS, inner, south);

  const main = (z) => (z.more || z.cafe ? 1 : 0);
  return {
    top,
    rows,
    me,
    meet,
    plants,
    boardAt,
    ...out,
    lounges: out.lounges.sort((a, b) => main(a) - main(b)),
    south,
    doorX: aisle || W / 2 - 1,
    yard,
  };
}
