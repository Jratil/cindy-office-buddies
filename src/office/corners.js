// The corners: a gym, table tennis, a garden and (classic layout only) a parcel desk. In the open plan the first two are rooms with a glass
// front, and the garden is in front of the south door. How they look is in office/cornerart.js.

import { TILE_BLOCKED, TILE_FREE, TILE_GOAL_ONLY, within } from './path.js';

/** The interior tiles a corner takes (7 × 5). */
export const CORNER_W = 7;
export const CORNER_H = 5;
/** Rows of a sports room: the glass at its back, the corner in it, the glass front. */
export const SPORT_H = CORNER_H + 2;
/** Rows of the garden in front of the south door. */
export const GARDEN_YARD_H = 6;
/** The mats start this far down their first row (tiles), which is for the heads of whoever is at the back. */
export const CORNER_PAD_TOP = 0.5;

const CORNERS = {
  gym: {
    parts: [
      { type: 'treadmill', x: 0, y: 1, w: 2, user: 0 },
      { type: 'treadmill', x: 2, y: 1, w: 3, half: [2, 2], user: 1, variant: 1 },
      { type: 'weightRack', x: 5, y: 1, w: 2, half: [4, 2] },
      { type: 'gymBall', x: 3, y: 3, w: 2, half: [3, 1] },
    ],
    yoga: { x: 0, y: 3, w: 3 },
    spots: [
      { x: 1, y: 1, facing: 'left', activity: 'run' },
      { x: 3, y: 1, facing: 'left', activity: 'run' },
      { x: 1, y: 3, facing: 'down', activity: 'yoga' },
      { x: 5, y: 3, facing: 'down', activity: 'lift' },
    ],
  },
  garden: {
    parts: [
      { type: 'gardenTree', x: 0, y: 1, w: 2 },
      { type: 'gardenBench', x: 2, y: 1, w: 3, half: [2, 2], seat: true },
      { type: 'gardenPots', x: 5, y: 1, w: 2, half: [4, 3] },
      { type: 'gardenBed', x: 0, y: 3, w: 3, variant: 0 },
      { type: 'gardenBed', x: 4, y: 3, w: 3, variant: 1 },
      { type: 'wateringCan', x: 3, y: 4, w: 1, walkable: true },
    ],
    can: { x: 3, y: 4 },
    spots: [
      { x: 3, y: 3, facing: 'right', activity: 'water' },
      { x: 2, y: 1, facing: 'down', activity: 'chat', sit: true },
      { x: 4, half: 3, y: 1, facing: 'down', activity: 'daydream', sit: true },
    ],
  },
  tennis: {
    parts: [
      { type: 'sportsBag', x: 0, y: 1, w: 1 },
      { type: 'courtScreen', x: 1, y: 1, w: 5, half: [1, 4] },
      { type: 'ballBasket', x: 6, y: 1, w: 1, half: [5, 1] },
      { type: 'tennisTable', x: 1, y: 3, w: 5, half: [1, 4] },
    ],
    spots: [
      { x: 0, y: 3, facing: 'right', activity: 'pingpong' },
      { x: 6, half: 5, y: 3, facing: 'left', activity: 'pingpong' },
    ],
  },
  post: {
    parts: [
      { type: 'parcelShelf', x: 0, y: 1, w: 3 },
      { type: 'copier', x: 3, y: 1, w: 3, half: [3, 2], user: 0 },
      { type: 'parcelCart', x: 1, y: 4, w: 2 },
      { type: 'packTable', x: 3, y: 4, w: 4, half: [3, 3], user: 1 },
    ],
    spots: [
      { x: 6, half: 5, y: 1, facing: 'left', activity: 'print' },
      { x: 4, y: 3, facing: 'down', activity: 'parcel' },
    ],
  },
};
export const CORNER_NAMES = Object.freeze(Object.keys(CORNERS));
export const FUTURE_CORNER_NAMES = Object.freeze(['gym', 'tennis', 'garden']);
export const SPORTS_CORNERS = Object.freeze(['gym', 'tennis']);

/** The ones switched off, kept in /kv as `cornersOff`, checked: a new one is there until it is switched off as well. */
export const cornersOff = (v) => CORNER_NAMES.filter((name) => Array.isArray(v) && v.includes(name));

/** The id of a corner's place, the same on every floor plan. */
export const cornerSpot = (name, n) => `rest:corner:${name}:${n}`;

/** The free place across the table from somebody waiting there with a bat, or null. `taken`: the ids of the places in use. */
export function acrossFrom(free, taken) {
  if (taken.has(cornerSpot('tennis', 0)) === taken.has(cornerSpot('tennis', 1))) return null;
  return free.find((s) => s.activity === 'pingpong') || null;
}

/** Puts one interior corner down (7 × 5), its top left tile at (x, y). */
export function placeCorner({ grid, block, restSpots, name, x, y, half = false }) {
  const c = CORNERS[name];
  const at = (p) => {
    if (!p) return null;
    const { half: other, ...rest } = p;
    const [tx, w] = half && other !== undefined ? [other].flat() : [p.x];
    return { ...rest, x: x + tx, y: y + p.y, ...(w && { w }), ...(half && { dx: p.x - tx - 0.5 }) };
  };
  for (const { user, ...p } of c.parts) {
    const f = { ...at(p), h: 1, variant: p.variant || 0, nook: name };
    if (user !== undefined) f.user = cornerSpot(name, user);
    block(f);
    if (f.walkable) grid.set(f.x, f.y, TILE_GOAL_ONLY);
  }
  if (c.yoga) grid.fillRect(x + c.yoga.x, y + c.yoga.y, c.yoga.w, 1, TILE_GOAL_ONLY);
  c.spots.forEach((s, n) => {
    const spot = { id: cornerSpot(name, n), ...at(s) };
    grid.set(spot.x, spot.y, TILE_GOAL_ONLY);
    restSpots.push(spot);
  });
  return { name, x, y, w: CORNER_W, h: CORNER_H, yoga: at(c.yoga), can: at(c.can), ...(half && { dx: -0.5 }) };
}

/**
 * A sports room (office/openplan.js): glass all round, with a door in its front. Only a side of its own takes a tile of it; its back is
 * its first row, its own or a line of glass that is there anyway.
 */
export function placeSportsRoom({ grid, block, restSpots }, { name, x, y, w, h, back, sides }) {
  const front = y + h - 1;
  const [left, right] = sides.map((side) => (side === 'own' ? 1 : 0));
  const inner = { x: x + left, y: y + 1, w: w - left - right, h: h - 2 };
  const door = { x: inner.x + Math.floor(inner.w / 2) - 1, y: front, w: 2 };
  grid.fillRect(x, y, w, 1, TILE_BLOCKED);
  if (left) grid.fillRect(x, y, 1, h, TILE_BLOCKED);
  if (right) grid.fillRect(x + w - 1, y, 1, h, TILE_BLOCKED);
  for (let i = x; i < x + w; i++) if (i !== door.x && i !== door.x + 1) grid.set(i, front, TILE_BLOCKED);
  // In the middle, half a tile further to the left where that is between two tiles.
  const spare = inner.w - CORNER_W;
  const corner = placeCorner({ grid, block, restSpots, name, x: inner.x + Math.ceil(spare / 2), y: inner.y, half: spare % 2 !== 0 });
  return { name, x, y, w, h, back, sides, door, corner: Object.assign(corner, { room: inner }) };
}

const inWinter = (season) => season === 'winter';
/**
 * The garden from its path outwards, the same on both sides of it unless `side` says which: [type, tiles from the path, row, w, more]. What
 * finds its place taken is left out. In winter there is snow on it, evergreens in the beds and the pots, and somebody made of snow by the door.
 */
const YARD = [
  ['snowman', 1, 1, 2, { winter: true, side: -1 }],
  ['gardenPots', 1, 1, 2],
  ['gardenBench', 5, 1, 3, { seat: true }],
  ['seasonTree', 9, 2, 2, { size: 0.58 }],
  ['gardenBed', 2, 3, 3],
  ['gardenBed', 6, 3, 3],
  ['parasol', 12, 2, 3, { winter: false, side: -1 }],
  ['gardenBed', 12, 3, 3, { winter: true, side: -1 }],
  ['gardenBed', 12, 3, 3, { side: 1 }],
  ['seasonTree', 16, 1, 2, { size: 0.5 }],
  ['bikes', 22, 1, 3, { side: -1 }],
  ['gardenBench', 19, 1, 3, { seat: true, side: 1 }],
  ['gardenBed', 19, 3, 3],
  ['seasonTree', 26, 2, 2, { size: 0.6 }],
  ['gardenPots', 30, 1, 2],
  ['gardenBed', 32, 3, 3],
  ['seasonTree', 35, 1, 2, { size: 0.5 }],
];
const YARD_W = 38; // and once more from there on, on a wide lawn
const PARK_ROWS = 5;
/** On a lawn with less than eleven tiles on each side of the path. */
const YARD_NARROW = [
  ['gardenBench', 0, 1, 3, { seat: true }],
  ['seasonTree', 4, 2, 2, { size: 0.5 }],
  ['gardenBed', 1, 3, 3],
  ['snowman', 4, 4, 2, { winter: true, side: 1 }],
  ...[{ winter: false }, { winter: true, side: -1 }].flatMap((when) => [['gardenBed', 4, 3, 3, when], ['gardenPots', 4, 3, 2, when]]),
];
const SNOWED_ON = new Set(['gardenBed', 'gardenPots', 'gardenBench']);

/**
 * The garden in front of the south door, from row `y` on: a path from the door to the gate, and on the lawns beside it (as wide as the
 * window) trees in the season's leaves, benches, beds and a watering can. `planted` false: only the lawn.
 */
export function placeFrontGarden({ grid, block, restSpots, W, y, h, door, season, planted }) {
  const path = { x: door.x - 1, w: 4 };
  grid.set(door.x, y - 1, TILE_FREE);
  grid.set(door.x + 1, y - 1, TILE_FREE);
  // A hedge all round, open at the gate.
  grid.fillRect(0, y, 1, h, TILE_BLOCKED);
  grid.fillRect(W - 1, y, 1, h, TILE_BLOCKED);
  for (let x = 0; x < W; x++) if (x < door.x || x >= door.x + 2) grid.set(x, y + h - 1, TILE_BLOCKED);
  const yard = { x: 0, y, w: W, h, path, door, season, corner: null };
  if (!planted) return yard;
  const end = path.x + path.w;
  const snow = inWinter(season);
  const spots = []; // `n` as office/cornerart.js cornerStand has them: two on each bench, one by the can
  const put = (type, from, dy, w, side, more = {}) => {
    const x = side < 0 ? path.x - from - w : end + from;
    if (x < 1 || x + w > W - 1 || y + dy >= y + h - 1) return null;
    for (let i = x; i < x + w; i++) if (grid.get(i, y + dy) !== TILE_FREE) return null;
    block({ type, x, y: y + dy, w, h: 1, variant: x % 2, nook: 'garden', ...(type === 'seasonTree' ? { season } : {}), ...(snow && SNOWED_ON.has(type) ? { snow } : {}), ...more });
    if (more.walkable) grid.set(x, y + dy, TILE_GOAL_ONLY);
    return x;
  };
  const list = path.x < 12 ? YARD_NARROW : Array.from({ length: Math.ceil(W / YARD_W) }, (_, k) => YARD.map(([type, from, ...rest]) => [type, from + k * YARD_W, ...rest])).flat();
  for (const side of [-1, 1]) {
    for (const [type, from, dy, w, { winter = snow, side: only = side, ...more } = {}] of list) {
      if (only !== side || winter !== snow) continue;
      const x = put(type, from, dy, w, side, more);
      if (x !== null && type === 'gardenBench' && from < 9) spots.push({ n: spots.length + 1, x, y: dy, facing: 'down', activity: 'chat', sit: true }, { n: spots.length + 2, x: x + 2, y: dy, facing: 'down', activity: 'daydream', sit: true });
    }
    // Further down, in a tall window, a park: single trees and a bench here and there. Nobody sits there, as it comes and goes with the
    // height.
    for (let dy = GARDEN_YARD_H + 2, row = 0; dy < h - 2; dy += PARK_ROWS, row++) {
      for (let from = 3 + ((row * 7 + (side > 0 ? 4 : 0)) % 11), n = row; from < W; from += 11, n++) {
        if (n % 4 === 2) put('gardenBench', from, dy, 3, side, { seat: true });
        else if (n % 4 !== 3) put('seasonTree', from, dy + (n % 2), 2, side, { size: [0.6, 0.5, 0.58][n % 3] });
      }
    }
  }
  // The can stands by the first bed; in winter just inside the door, for the plants in the office (office/watering.js).
  const can = snow ? { x: door.x + 4, y: y - 2 } : { x: path.x - 1, y: y + 3 };
  if (grid.get(can.x, can.y) === TILE_FREE) {
    block({ type: 'wateringCan', ...can, w: 1, h: 1, walkable: true, variant: 0, nook: 'garden' });
    grid.set(can.x, can.y, TILE_GOAL_ONLY);
  }
  if (!snow) spots.push({ n: 5, x: can.x, y: 2, facing: 'left', activity: 'water' });
  spots.forEach(({ n, ...s }) => {
    const spot = { id: cornerSpot('garden', n), ...s, y: y + s.y };
    grid.set(spot.x, spot.y, TILE_GOAL_ONLY);
    restSpots.push(spot);
  });
  yard.corner = { name: 'garden', x: 1, y, w: W - 2, h: h - 1, yoga: null, can, yard: true };
  return yard;
}

/** The corners in a floor plan's signature: with one elsewhere it is another plan. '' without any. */
export const cornersMark = (corners) => (corners.length ? `|corners:${corners.map((c) => `${c.name}${c.x}.${c.y}`).join(',')}` : '');

/**
 * The cleaning robot's dock (office/robot.js): by an outer wall at the foot of the lounge, with open floor beside it: at the first of the
 * columns `walls` where there is room; never on the mat of a corner nor in one of the sports `rooms`. A goal only the robot ever has.
 * Returns its tile, or null where there is no room.
 */
export function placeDock({ grid, lounge, corners, rooms = [], walls, block }) {
  if (!lounge) return null;
  const open = (x, y) => grid.isFree(x, y) && !corners.some((c) => within(c, x, y)) && !rooms.some((r) => within(r, x, y));
  // Whether somebody's place next to it, over it or under it, has no way to it but this tile.
  const shuts = (x, y, by) => grid.get(x, by) === TILE_GOAL_ONLY && ![[x - 1, by], [x + 1, by], [x, 2 * by - y]].some(([p, q]) => grid.isFree(p, q));
  for (let y = lounge.y + lounge.h - 1; y > lounge.y; y--) {
    for (const x of walls) {
      if (!open(x, y) || !open(x < grid.w / 2 ? x + 1 : x - 1, y) || shuts(x, y, y - 1) || shuts(x, y, y + 1)) continue;
      block({ type: 'robotDock', x, y, w: 1, h: 1, walkable: true, variant: 1, nook: 'dock' });
      grid.set(x, y, TILE_GOAL_ONLY);
      return { x, y };
    }
  }
  return null;
}
