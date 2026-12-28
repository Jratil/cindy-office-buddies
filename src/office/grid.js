// The open plan's work floor: areas of desks in a grid of columns whose desk rows line up across the floor. In the new layout
// (office/openplan.js) every area is part of it (lowGrid). In the classic one (workFloor) the conversations have a row of their own under or
// above the projects, and the corners (office/corners.js) that found no place beside the lounges stand one under the other at the right.

import { CORNER_H } from './corners.js';

// A place at a shared desk, side by side; a helper's stool sits between two chairs.
export const SHARED_PLACE_W = 2;
// An area keeps this many free tiles after its desk, or the second when that saves a row.
export const AREA_FREE = 2;
export const AREA_FREE_TIGHT = 1;
export const DESK_CELL_H = 4; // name-tag lane, desk row, seat row, aisle row
// The rows above an area's first desk: its name chip and the markers over heads, then the lane for the name tags.
export const SHARED_TOP = 2;
// A desk row in which an area begins is this far below the one above it, in every column, so that desk rows line up across the floor. One
// in which none begins needs no names over it and comes closer: DESK_CELL_H.
export const UNIT_H = DESK_CELL_H + SHARED_TOP;
/** A corner and the free row under it: as tall as a desk row with a name. */
export const CORNER_STEP = CORNER_H + 1;

/** The first place in `taken` (rows of cells), row by row and left to right, that is free for all of a shape; takes it. */
function firstPlace(taken, shape, cols) {
  const free = (col, unit) => {
    for (let u = unit; u < unit + shape.rows; u++) for (let c = col; c < col + shape.cols; c++) if (taken[u]?.[c]) return false;
    return true;
  };
  for (let unit = 0; ; unit++) {
    for (let col = 0; col + shape.cols <= cols; col++) {
      if (!free(col, unit)) continue;
      for (let u = unit; u < unit + shape.rows; u++) for (let c = col; c < col + shape.cols; c++) (taken[u] ||= [])[c] = true;
      return { col, unit };
    }
  }
}

/**
 * Where the project areas go in a grid of `cols` columns. `shapes`: how many columns and desk rows each one takes, in order. Each gets the
 * first place that is free for all of it; the last column is taken for its first `held` rows. Returns { places: [{ col, unit }], tops: how
 * far down each row begins (tiles), tall: the height of them all }.
 */
export function gridPlaces(shapes, cols, held = 0) {
  const taken = Array.from({ length: held }, () => Array.from({ length: cols }, (_, c) => c === cols - 1));
  const places = shapes.map((s) => firstPlace(taken, s, cols));
  const rows = Math.max(0, ...places.map((p, i) => p.unit + shapes[i].rows));
  const begins = new Set(places.map((p) => p.unit));
  return { places, ...rowTops(rows, (u) => begins.has(u)) };
}

/** How far down each of `n` desk rows begins and how tall they are together. `begins(u)`: whether an area begins in row u. */
export function rowTops(n, begins) {
  const tops = [];
  for (let u = 0; u < n; u++) tops.push(u ? tops[u - 1] + (begins(u) ? UNIT_H : DESK_CELL_H) : 0);
  return { tops, tall: n ? tops[n - 1] + UNIT_H - 1 : 0 };
}

/**
 * The areas of the new layout, from their numbers of shared desks, in `cols` columns: as low as it gets. An area's desks stand one under the
 * other or spread over several columns. Once from all of them in one column each and once from all of them as wide as they get, the width of
 * one area, or of two at once, changes as long as that makes the floor lower (of many areas only one at a time: a millisecond is enough for
 * this); in the end none is wider than that takes. Returns { shapes, places, tops, tall } (gridPlaces).
 */
export function lowGrid(desks, cols) {
  // The narrowest shape for every number of rows an area can have.
  const ways = desks.map((d) => {
    const widths = new Set(Array.from({ length: d }, (_, i) => Math.ceil(d / (d - i))).filter((w) => w <= cols));
    return [...widths].map((w) => ({ cols: w, rows: Math.ceil(d / w) }));
  });
  const planOf = (shapes) => ({ shapes, ...gridPlaces(shapes, cols) });
  /** The first plan with other shapes for some areas, starting at `from` with up to `more` of them, that `ok` takes. */
  const other = (shapes, ok, from, more) => {
    for (let i = from; i < desks.length; i++) {
      for (const way of ways[i]) {
        if (way.cols === shapes[i].cols) continue;
        const next = shapes.map((s, k) => (k === i ? way : s));
        const plan = more > 1 ? other(next, ok, i + 1, more - 1) : planOf(next);
        if (plan && ok(plan)) return plan;
      }
    }
    return null;
  };
  const lower = (plan) => {
    const ok = (p) => p.tall < plan.tall;
    const next = other(plan.shapes, ok, 0, 1) || (desks.length <= 12 ? other(plan.shapes, ok, 0, 2) : null);
    return next ? lower(next) : plan;
  };
  const [narrow, wide] = [0, -1].map((at) => lower(planOf(ways.map((w) => w.at(at)))));
  let best = wide.tall < narrow.tall ? wide : narrow;
  const across = (p) => sum(p.shapes.map((s) => s.cols));
  for (let next = best; next; next = other(best.shapes, (p) => p.tall <= best.tall && across(p) < across(best), 0, 1)) best = next;
  return best;
}

/** The lowest grid in `cols` columns for areas of that many shared desks (gridPlan). `least`: no lower than this. */
function gridOf(desks, cols, least, held = 0) {
  const wide = (i, w) => ({ cols: w, rows: Math.ceil(desks[i] / w) });
  const planOf = (shapes) => ({ shapes, ...gridPlaces(shapes, cols, held) });
  let best = planOf(desks.map((_, i) => wide(i, 1)));
  let shapes = best.shapes;
  while (best.tall > least) {
    // The tallest area that can get lower, the first of several, as much wider as one row less takes.
    const next = shapes.map((s, i) => (s.rows > 1 ? Math.ceil(desks[i] / (s.rows - 1)) : Infinity));
    const tallest = Math.max(...shapes.map((s, i) => (next[i] <= cols ? s.rows : 0)));
    if (!tallest) break;
    const at = shapes.findIndex((s, i) => s.rows === tallest && next[i] <= cols);
    shapes = shapes.map((s, i) => (i === at ? wide(i, next[i]) : s));
    const plan = planOf(shapes);
    if (plan.tall < best.tall) best = plan;
  }
  // Some were spread on the way without a use. One that gets narrower can make another one's width needless.
  for (let again = true; again;) {
    again = false;
    desks.forEach((_, i) => {
      for (let w = 1; w < best.shapes[i].cols; w++) {
        const plan = planOf(best.shapes.map((s, k) => (k === i ? wide(i, w) : s)));
        if (plan.tall <= best.tall) [best, again] = [plan, true];
      }
    });
  }
  return best;
}

const sum = (list) => list.reduce((n, d) => n + d, 0);
const NO_AREAS = { shapes: [], places: [], tops: [], tall: 0 };

/**
 * The grid of the project areas, from their numbers of shared desks, at most `fit` columns wide: as low as it gets, then with the fewest
 * columns. An area's desks stand one under the other; where that would make the grid taller, it spreads over the free columns beside it, no
 * wider than it takes. So a wide window fills to the right before the office grows downwards. Returns { cols, shapes, places, tops, tall },
 * all but `cols` as in gridPlaces.
 */
export function gridPlan(desks, fit) {
  const all = sum(desks);
  let best = all ? { ...NO_AREAS, tall: Infinity } : NO_AREAS;
  for (let cols = 1; cols <= fit; cols++) {
    const least = rowTops(Math.ceil(all / cols), () => false).tall; // without a hole, and with all of them beginning at the top
    if (least >= best.tall) continue;
    const plan = gridOf(desks, cols, least);
    if (plan.tall < best.tall) best = plan;
  }
  return { cols: Math.max(0, ...best.places.map((p, i) => p.col + best.shapes[i].cols)), ...best };
}

/**
 * The whole work floor, at most `fit` columns wide. `desks`: the shared desks of each project area; `loose`: those of the conversations
 * (0: there are none), in a row of their own under the areas or `above` them; `corners`: how many corners, each one column wide.
 *
 * The corners stand at the right from the top, one under the other beside the first desks, or in gaps between the desks, or in rows under
 * them. The lowest floor is taken, of those the one with everything as far up as can be (all desks and corners, added up), of those the one
 * with the fewest columns. In a sidebar, two columns wide, the first two corners are always beside the first desks, in sight at once.
 *
 * Returns { cols, shapes, places, tops, tall, row: { cols, rows, unit } (the conversations) or null, corners: [{ col, y }] in tiles down,
 * those at the top first }.
 */
export function workFloor({ desks, loose = 0, above = false, corners = 0 }, fit) {
  if (!corners) return floorOf({ desks, loose, above, corners }, fit, 0, gridPlan(desks, fit));
  let best = null;
  const nobody = !desks.length && !loose;
  for (let cols = 1; cols <= fit; cols++) {
    // In a single column the desks would all be under them. In a sidebar the first two are beside the first desks, whatever that takes.
    const least = fit === 2 && cols === 2 ? Math.min(2, corners) : 0;
    for (let stack = cols > 1 || nobody ? corners : 0; stack >= least; stack--) {
      const plan = floorOf({ desks, loose, above, corners }, cols, stack);
      const down = downOf(plan, desks);
      if (!best || (least && best.plan.cols < 2) || plan.tall < best.plan.tall || (plan.tall === best.plan.tall && down < best.down)) best = { plan, down };
    }
  }
  return best.plan;
}

/** How far down everything on a floor is: the first rows of all desks and corners, added up. */
function downOf({ shapes, places, tops, row, corners }, desks) {
  const block = ({ unit }, cols, n) => sum(Array.from({ length: n }, (_, k) => tops[unit + Math.floor(k / cols)]));
  return sum(places.map((p, i) => block(p, shapes[i].cols, desks[i]))) + (row ? block(row, row.cols, row.rows * row.cols) : 0) + sum(corners.map((c) => c.y));
}

/** One way to do it: `cols` columns, `stack` corners at the top of the last one. `grid`: the areas' own plan where nothing is in their way. */
function floorOf({ desks, loose, above, corners }, cols, stack, grid = null) {
  const under = stack * CORNER_STEP; // where the floor under the stack begins (tiles)
  for (let held = stack; ; held++) {
    // `held`: the desk rows the stack takes. The conversations' row is one column narrower beside it.
    const rowAt = (unit) => {
      const w = Math.min(held > unit ? cols - 1 : cols, loose);
      return { unit, cols: w, rows: Math.ceil(loose / w) };
    };
    let row = loose && above ? rowAt(0) : null;
    const from = row ? row.rows : 0;
    const left = Math.max(0, held - from);
    const areas = grid || (desks.length ? gridOf(desks, cols, rowTops(Math.ceil((sum(desks) + left) / cols), () => false).tall, left) : NO_AREAS);
    const places = areas.places.map((p) => ({ col: p.col, unit: p.unit + from }));
    let n = from + areas.tops.length;
    if (loose && !above) {
      row = rowAt(n);
      n += row.rows;
    }
    const begins = new Set(places.map((p) => p.unit));
    if (row) begins.add(row.unit);
    const { tops, tall } = rowTops(n, (u) => begins.has(u));
    const blocks = places.map((p, i) => ({ ...p, ...areas.shapes[i] })).concat(row ? [{ col: 0, ...row }] : []);
    // Whatever is under the stack has to be clear of it.
    const next = Math.min(...blocks.filter((b) => b.col + b.cols === cols).map((b) => b.unit));
    if (held < 2 * stack && next < n && tops[next] < under) continue; // twice as many rows are always far enough down
    const plan = { cols: grid ? Math.max(areas.cols, row ? row.cols : 0) : cols, shapes: areas.shapes, places, tops, tall, row };
    return addCorners(plan, blocks, corners, stack);
  }
}

/** The corners of a floor whose desks stand: `stack` at the top of the last column, each of the others at the highest place left, from the left. */
function addCorners(plan, blocks, corners, stack) {
  const { cols, tops } = plan;
  // What is taken in each column, in tiles down: [from, to], the free row under it included.
  const taken = Array.from({ length: cols }, (_, c) => blocks.filter((b) => c >= b.col && c < b.col + b.cols).map((b) => [tops[b.unit], tops[b.unit + b.rows - 1] + UNIT_H]));
  const fits = (y, list) => !list.some(([from, to]) => from < y + CORNER_STEP && y < to);
  const highest = (list) => Math.min(...[0, ...list.map(([, to]) => to)].filter((y) => fits(y, list)));
  const out = [];
  while (out.length < corners) {
    const free = taken.map(highest);
    const y = out.length < stack ? out.length * CORNER_STEP : Math.min(...free);
    const col = out.length < stack ? cols - 1 : free.indexOf(y);
    taken[col].push([y, y + CORNER_STEP]);
    out.push({ col, y });
  }
  return { ...plan, corners: out, tall: Math.max(plan.tall, ...out.map((c) => c.y + CORNER_H)) };
}
