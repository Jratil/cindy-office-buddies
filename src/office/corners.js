// The corners: places people like to be, each on a mat of its own (open plan). A gym, a garden, table tennis and a post corner, those of them
// that are not switched off; office/openplan.js says where. Only for the eye: what people do there is a break like one in the lounge.
//
// How they look is in office/cornerart.js.

import { TILE_GOAL_ONLY, within } from './path.js';

/** The tiles a corner takes; there is at least one free tile around it. */
export const CORNER_W = 7;
export const CORNER_H = 5;
/** The mats start this far down their first row (tiles), which is for the heads of whoever is at the back. */
export const CORNER_PAD_TOP = 0.5;

// What stands where, in tiles from the corner's top left. Seven tiles are few: a piece may be drawn some pixels beside its tiles, and with
// `w` it takes the floor of a gap too narrow to walk through (office/cornerart.js SHIFT, and PLACE for whoever is there). `user`: the number
// of the spot whose user sets a piece going. `half`: the tiles it takes instead, [x, width] or a spot's x, in a corner that is drawn half a
// tile further to the left (placeCorner), so that nothing is far from its own tiles.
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

/** The ones switched off, kept in /kv as `cornersOff`, checked: a new one is there until it is switched off as well. */
export const cornersOff = (v) => CORNER_NAMES.filter((name) => Array.isArray(v) && v.includes(name));

/** The id of a corner's place, the same on every floor plan. */
export const cornerSpot = (name, n) => `rest:corner:${name}:${n}`;

/** The free place across the table from somebody waiting there with a bat, or null. `taken`: the ids of the places in use. */
export function acrossFrom(free, taken) {
  if (taken.has(cornerSpot('tennis', 0)) === taken.has(cornerSpot('tennis', 1))) return null;
  return free.find((s) => s.activity === 'pingpong') || null;
}

/**
 * Puts one corner down, its top left tile at (x, y); `block` puts down a piece of furniture. `half`: it is drawn half a tile further to the
 * left, where the edges of its mat are those of the desks' mats in its column (office/render.js areaMats). Returns it: { name, x, y, w, h,
 * yoga (the mat on the floor), can (where the watering can stands), dx }; `dx`, there and on each piece and spot: how far to the right of
 * its tiles it is drawn (tiles), left out for 0.
 */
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
    if (f.walkable) grid.set(f.x, f.y, TILE_GOAL_ONLY); // a goal, never walked across
  }
  if (c.yoga) grid.fillRect(x + c.yoga.x, y + c.yoga.y, c.yoga.w, 1, TILE_GOAL_ONLY); // nobody walks over it
  c.spots.forEach((s, n) => {
    const spot = { id: cornerSpot(name, n), ...at(s) };
    grid.set(spot.x, spot.y, TILE_GOAL_ONLY);
    restSpots.push(spot);
  });
  return { name, x, y, w: CORNER_W, h: CORNER_H, yoga: at(c.yoga), can: at(c.can), ...(half && { dx: -0.5 }) };
}

/** The corners in a floor plan's signature: with one elsewhere it is another plan. '' without any. */
export const cornersMark = (corners) => (corners.length ? `|corners:${corners.map((c) => `${c.name}${c.x}.${c.y}`).join(',')}` : '');

/**
 * The cleaning robot's dock (office/robot.js): by an outer wall at the foot of the lounges, with open floor beside it: on the left, or on
 * the right where another room stands there; never on the mat of a corner beside the lounge. A goal only the robot ever has. Returns its
 * tile, or null where there is no room.
 */
export function placeDock({ grid, lounge, corners, block }) {
  if (!lounge) return null;
  const open = (x, y) => grid.isFree(x, y) && !corners.some((c) => within(c, x, y));
  for (let y = lounge.y + lounge.h - 1; y > lounge.y; y--) {
    for (const [x, beside] of [[1, 2], [grid.w - 2, grid.w - 3]]) {
      if (!open(x, y) || !open(beside, y)) continue;
      block({ type: 'robotDock', x, y, w: 1, h: 1, walkable: true, variant: 1, nook: 'dock' });
      grid.set(x, y, TILE_GOAL_ONLY);
      return { x, y };
    }
  }
  return null;
}
