// Floor plan builder. Turns the team list into a tile map: companion rooms (enclosed, with a
// nameplate), open-plan project teams with desk rows, a shared lounge with activity stations,
// conversation / other-computer hot desks, corridors and one entrance. Output is plain data
// (zones, furniture, desks, rest spots, walkable grid) consumed by behavior.js and render.js.

import { TileGrid, TILE_BLOCKED, TILE_GOAL_ONLY, TILE_FREE } from './path.js';
import { hashStr, makeRng } from './util.js';
import { blockKey, mergeOrder } from './arrange.js';

export const DESK_CELL_W = 4; // desk (2) + stool/aisle (2)
export const DESK_CELL_H = 4; // name-tag lane, desk row, seat row, aisle row
// Open plan: a place at a shared desk is two tiles wide, places side by side; a helper's stool sits
// between two chairs.
export const SHARED_PLACE_W = 2;
// Open plan, the room between project areas: an area keeps two free tiles after its desk, the desks
// three tiles apart; when a narrower window would wrap an area onto another row, every area keeps
// one, two tiles apart, the narrowest, and areas wrap only when even that does not fit. Narrower
// still, two columns stay and the office scrolls sideways.
export const AREA_FREE = 2;
export const AREA_FREE_TIGHT = 1;
// … and with two areas or more the plan is never narrower than two of them side by side at the
// narrowest: the side walls, a tile of floor, a desk for three, two tiles, a desk and the last
// area's free tile (1 + 1 + 6 + 2 + 6 + 1 + 1). A narrower pane scrolls sideways (the canvas is as
// wide as the plan; .scroller in office.css scrolls both ways).
export const OPEN_MIN_W = 18;
const MIN_W = 16; // the narrowest plan otherwise (the rooms style, an open plan with one area)
// Open plan: the first desk row of a project area is two rows down: one row under the area's name
// chip, where the markers over the first row's heads reach, then the lane for their name tags.
// Rooms style: three (a carpet edge as well).
const SHARED_TOP = 2;
// Open plan: the project areas stand in a grid of columns, an area in one column, and every desk row
// in it is UNIT_H tiles below the one above, in the same area or in the next area down the column
// (where the two rows between are the next area's name chip and the row under it). So desk rows line
// up across the columns whatever the areas' sizes, and a short area leaves no gap beside a taller
// one: the next area fits in under it.
export const UNIT_H = DESK_CELL_H + SHARED_TOP;
export const WALL_FACE = 2; // visible height of a room's north wall, in tiles (plaque, the buddy's head and marker)
// The building's outer north wall: no windows any more, so it is a thin strip (the wall's top edge,
// and the garland in December) and everything moves up.
export const OUTER_WALL = 1;
// Open plan: the north wall is four tiles high, with a row of big windows in it (the view is
// painted by render.js from sky.js).
export const NORTH_WALL_OPEN = 4;
// The north wall is glass from one side wall to the other, in bays of about this many tiles that
// share the width evenly.
const WINDOW_W = 8;
// The owner's own office, with opts.me. Open plan: a glass cubicle right under the windows; rooms
// style: a room like a buddy's. Either stands at the right-hand end of the first row when that row is
// buddies' and it fits beside them (open plan: the buddies keep their places, or move left just enough
// to leave a walk; rooms: the rooms share out what is left), else in a row of its own on top, so the
// rest of the office moves as little as can be. Eight tiles wide: six inside (the owner's
// desk in the middle on a rug, a thing either side) and its walls; in the rooms style two tiles roomier
// than the rooms beside it when they are roomy. Whoever is waiting for the owner stands in a line from
// its door, in the row right in front of it. Open plan: the day's summary board stands beside it
// (summaryBoard below), and the buddies' desks, a walk, the board and the glass stand together in the
// middle of the top row.
export const ME_W = 8;
const ME_H_OPEN = 5; // a free row under the windows (the owner's head), the chair, the desk, a free row (the rug), the glass front with the door
const ME_H_ROOMS = 7; // the wall with the plaque (2 rows), the chair, the desk, two free rows, the wall with the door
const ME_ROOMY_EXTRA = 2; // rooms style: inside, two tiles more than a roomy buddy's room (ROOMY_INNER)
const BOARD_GAP = 1; // open plan: floor between the summary board and the owner's glass
const ME_GAP_OPEN = 2; // open plan: a walk between the buddies' desks and the glass
export const ME_QUEUE_MAX = 8; // places in the line; anyone after that waits at their own desk

// The lounge: one band across the whole building between the buddies' rooms and the project areas.
// Its furniture comes in pieces that are added while there is room, so a wider window gets a longer
// lounge with more to do. The band has its own back wall (rows 0–1) with its own wallpaper, so the
// middle tier reads apart from the rooms above and the open-plan project areas below. Wall pieces
// stand against it (row 2) and are used from the row in front (row 3); a walkway runs along row 4;
// floor pieces sit in rows 5–6; row 7 is a walkway again.
export const LOUNGE_H = 8;
export const LOUNGE_WALL = 2;
// Open plan: no back wall, just one free row where it stood (the tall pieces behind reach up into
// it); the lounge is a rug of its own on the office floor, with a planter between two lounges.
export const LOUNGE_OPEN_SHIFT = LOUNGE_WALL - 1; // rows the lounge's furniture moves up
export const LOUNGE_H_OPEN = LOUNGE_H - LOUNGE_OPEN_SHIFT;
const spot = (x, y, facing, activity) => ({ x, y, facing, activity });
const WALL_FIRST = [
  { type: 'coffeeBar', w: 3, spots: [spot(0, 3, 'up', 'coffee'), spot(2, 3, 'up', 'coffee')] },
  { type: 'fireplace', w: 3, spots: [spot(1, 3, 'up', 'fire')] },
  { type: 'bookshelf', w: 2, spots: [spot(1, 3, 'up', 'books')] },
  { type: 'arcade', w: 1, spots: [spot(0, 3, 'up', 'arcade')] },
  { type: 'recordPlayer', w: 1, spots: [spot(0, 3, 'up', 'music')] },
  { type: 'fishTank', w: 2, spots: [spot(1, 3, 'up', 'fish')] },
  { type: 'vending', w: 1, spots: [spot(0, 3, 'up', 'snack')] },
  { type: 'teaBar', w: 3, spots: [spot(0, 3, 'up', 'tea'), spot(2, 3, 'up', 'tea')] },
];
// Past the first list only plants are added (no second bookshelf or record player in one lounge).
const WALL_MORE = [{ type: 'plantTall', w: 1, spots: [] }];
// The day's summary (summary.js, drawn by render.js): a whiteboard on a stand, four tiles wide, in the
// lounge with the cat (the main one, or the only one), next to the coffee bar. It stands two rows deep,
// its feet on the row where people stand at the pieces along the back, so its face rises no higher than
// the tall pieces beside it. Second in the list, so even the narrowest lounge (12 tiles inside) has the
// coffee bar, the board and the fireplace.
const SUMMARY_BOARD = { type: 'summaryBoard', w: 4, h: 2, spots: [] };
const withBoard = (list) => [list[0], SUMMARY_BOARD, ...list.slice(1)];
const sofaSet = { name: 'sofaSet', w: 3, parts: [{ type: 'rug', x: 0, y: 5, w: 3, h: 2, flat: true }, { type: 'sofa', x: 0, y: 5, w: 3, h: 1, seat: true }, { type: 'coffeeTable', x: 1, y: 6, w: 1, h: 1 }], spots: [spot(0, 5, 'down', 'chat'), spot(1, 5, 'down', 'daydream'), spot(2, 5, 'down', 'chat')] };
const FLOOR_FIRST = [
  sofaSet,
  { name: 'catCorner', w: 2, parts: [{ type: 'catBed', x: 0, y: 6, w: 1, h: 1, walkable: true }], spots: [spot(1, 6, 'left', 'cat')], catHome: { x: 0, y: 6 } },
  { name: 'foosballSet', w: 4, parts: [{ type: 'foosball', x: 1, y: 6, w: 2, h: 1 }], spots: [spot(0, 6, 'right', 'foosball'), spot(3, 6, 'left', 'foosball')] },
  { name: 'goSet', w: 4, parts: [{ type: 'puzzleTable', x: 1, y: 5, w: 2, h: 2 }, { type: 'stool', x: 0, y: 5, w: 1, h: 1, seat: true }, { type: 'stool', x: 3, y: 6, w: 1, h: 1, seat: true }], spots: [spot(0, 5, 'right', 'chess'), spot(3, 6, 'left', 'chess')] },
  { name: 'beanBags', w: 3, parts: [{ type: 'beanBag', x: 0, y: 6, w: 1, h: 1, seat: true, variant: 0 }, { type: 'plant', x: 1, y: 6, w: 1, h: 1 }, { type: 'beanBag', x: 2, y: 6, w: 1, h: 1, seat: true, variant: 1 }], spots: [spot(0, 6, 'down', 'nap'), spot(2, 6, 'down', 'nap')] },
  { name: 'guitarCorner', w: 2, parts: [{ type: 'guitar', x: 0, y: 6, w: 1, h: 1 }], spots: [spot(1, 6, 'left', 'guitar')] },
  { name: 'highTableSet', w: 3, parts: [{ type: 'highTable', x: 1, y: 6, w: 1, h: 1 }], spots: [spot(0, 6, 'right', 'chat'), spot(2, 6, 'left', 'chat')] },
];
const FLOOR_MORE = [sofaSet, FLOOR_FIRST[4], FLOOR_FIRST[6], FLOOR_FIRST[2], FLOOR_FIRST[5]];
// Always at the right end: a big potted plant, or the Christmas tree in December.
const TREE_CORNER = { name: 'treeCorner', w: 2, parts: [{ type: 'treeSpot', x: 0, y: 5, w: 2, h: 2 }], spots: [] };

// Wide windows: instead of one very long band, the lounge tier holds two or three lounges side by
// side, each with its own wall and its own feel. The main lounge (fireplace, sofa, the cat, the
// Christmas tree) is always there; the games corner and the tea room join it as the window widens.
const LOUNGE_SPLIT2 = 34; // inside width (tiles) from which the tier holds two lounges
const LOUNGE_SPLIT3 = 60; // … and three
export const LOUNGE_MAX_W = 32; // a lounge never gets wider than this; extra room goes to the gaps
const wallPiece = (type) => WALL_FIRST.concat(WALL_MORE).find((p) => p.type === type);
const floorPiece = (name) => FLOOR_FIRST.find((p) => p.name === name);
const LOUNGE_THEMES = {
  // One lounge (narrow windows): a bit of everything, the favourites first.
  mixed: { wall: [withBoard(WALL_FIRST), WALL_MORE], floor: [FLOOR_FIRST, FLOOR_MORE], tree: true },
  main: {
    wall: [withBoard(['coffeeBar', 'fireplace', 'bookshelf', 'recordPlayer', 'plantTall', 'teaBar'].map(wallPiece)), WALL_MORE],
    floor: [['sofaSet', 'catCorner', 'beanBags', 'highTableSet'].map(floorPiece), [sofaSet, floorPiece('beanBags'), floorPiece('highTableSet')]],
    tree: true,
  },
  games: {
    wall: [['arcade', 'vending', 'fishTank', 'arcade', 'plantTall'].map(wallPiece), WALL_MORE],
    floor: [['foosballSet', 'guitarCorner', 'beanBags', 'highTableSet'].map(floorPiece), [floorPiece('goSet'), floorPiece('beanBags'), floorPiece('highTableSet')]],
    tree: false,
  },
  tea: {
    wall: [['teaBar', 'bookshelf', 'fishTank', 'plantTall'].map(wallPiece), WALL_MORE],
    floor: [['goSet', 'sofaSet', 'beanBags', 'guitarCorner'].map(floorPiece), [floorPiece('goSet'), floorPiece('beanBags')]],
    tree: false,
  },
};

/** How the lounge tier is split for an inside width: { k lounges, w each, themes left to right }. */
export function loungeSplit(innerMax) {
  const k = innerMax >= LOUNGE_SPLIT3 ? 3 : innerMax >= LOUNGE_SPLIT2 ? 2 : 1;
  if (k === 1) return { k, w: innerMax, themes: ['mixed'] };
  let w = Math.min(LOUNGE_MAX_W, Math.floor((innerMax - 2 * (k - 1)) / k));
  w -= w % 2;
  return { k, w, themes: k === 2 ? ['main', 'games'] : ['games', 'main', 'tea'] };
}

/**
 * Pick pieces from `first`, then from `more` (at most `passes` times round), while they fit in
 * `w` with 1-tile gaps. Very wide lounges get more room between pieces rather than a long run of
 * the same few things.
 */
function fillRow(w, first, more, reserved = 0, passes = 1) {
  const out = [];
  let used = reserved;
  const list = (i) => (i < first.length ? first[i] : more[(i - first.length) % more.length]);
  for (let i = 0; i < first.length + more.length * passes; i++) {
    const p = list(i);
    if (used + (out.length || reserved ? 1 : 0) + p.w > w) {
      if (i < first.length) continue; // a smaller piece further down the list may still fit
      break;
    }
    used += (out.length || reserved ? 1 : 0) + p.w;
    out.push(p);
  }
  return { pieces: out, used };
}

/** Spread pieces across `w`: 1-tile gaps, then up to 4 more tiles per gap, centred. */
function spread(pieces, w, used) {
  const gaps = pieces.length + 1;
  const extra = Math.min(4, Math.floor((w - used) / gaps));
  let x = Math.floor((w - (used + extra * (pieces.length - 1))) / 2);
  const out = [];
  for (const p of pieces) {
    out.push({ p, x });
    x += p.w + 1 + extra;
  }
  return out;
}

/**
 * A lounge `w` tiles wide: stations { type, x, y, w, h, seat, walkable, variant, spots } relative
 * to the lounge, and where the cat sleeps (null when this lounge has no cat corner).
 */
export function loungeStations(w, theme = 'mixed', opts = {}) {
  const th = LOUNGE_THEMES[theme] || LOUNGE_THEMES.mixed;
  const inner = w - 2; // a free column at each end to walk around
  const stations = [];
  // opts.board false: the summary board stands elsewhere (beside the owner's office, open plan).
  const wallFirst = opts.board === false ? th.wall[0].filter((p) => p !== SUMMARY_BOARD) : th.wall[0];
  const wall = fillRow(inner, wallFirst, th.wall[1]);
  for (const { p, x } of spread(wall.pieces, inner, wall.used)) {
    stations.push({ type: p.type, x: 1 + x, y: LOUNGE_WALL, w: p.w, h: p.h || 1, spots: p.spots.map((s) => ({ ...s, x: 1 + x + s.x })) });
  }
  const corner = th.tree ? TREE_CORNER : null;
  const floor = fillRow(inner, th.floor[0], th.floor[1], corner ? corner.w : 0, 2);
  let catHome = null;
  spread(corner ? floor.pieces.concat([corner]) : floor.pieces, inner, floor.used).forEach(({ p, x }, i) => {
    // Every other group sits one row lower, so the floor is not a single line-up (the tree corner
    // keeps its place).
    const dy = p !== corner && i % 2 === 1 ? 1 : 0;
    for (const part of p.parts) stations.push({ ...part, x: 1 + x + part.x, y: part.y + dy, spots: [] });
    if (p.spots.length) stations.push({ type: null, spots: p.spots.map((s) => ({ ...s, x: 1 + x + s.x, y: s.y + dy })) });
    if (p.catHome && !catHome) catHome = { x: 1 + x + p.catHome.x, y: p.catHome.y + dy };
  });
  return { stations, catHome };
}

const ROOMY_INNER = 6; // a room's inside width when there is room for a rug and two pieces
const COMPACT_INNER = 4; // a room's inside width at its smallest: the buddy's desk with a stool either side
// Open plan: buddies sit at desks of up to three, a buddy's place two tiles with one tile between
// two buddies for a helper's stool (three buddies: an eight-tile desk, a project's is six), two
// tiles to walk between two desks. A row of n buddies makes ceil(n / 3) desks, as even as can be (4
// → 2 + 2, 5 → 3 + 2). Returns the indices after which a desk ends.
export function buddyBenchBreaks(n) {
  const k = Math.ceil(n / 3);
  const out = new Set();
  let at = 0;
  for (let g = 0; g < k - 1; g++) {
    at += Math.floor(n / k) + (g < n % k ? 1 : 0);
    out.add(at - 1);
  }
  return out;
}

// Open plan: a buddies' desk also reaches a tile past its first and its last buddy, a plant on each
// end, and two desks keep two tiles between their ends to walk through.
export const BENCH_END = 1;
export const BENCH_AISLE = 2;
// Narrow windows: like the project areas, desks close up before a buddy wraps onto another row: two desks side by side lose the ends that face
// each other (and the plants on them), only the two tiles to walk through stay between them; and
// with four buddies or more every row but the last keeps two desks side by side. Two desks of two
// closed up take 14 tiles, so OPEN_MIN_W holds them too.

/**
 * Tiles a row of n buddies' desks takes beyond their places and the tiles between two buddies;
 * `close`: the desks closed up (no ends between two desks).
 */
function benchExtra(n, close = false) {
  return n ? 2 * BENCH_END + buddyBenchBreaks(n).size * ((close ? 0 : 2 * BENCH_END) + BENCH_AISLE - 1) : 0;
}

// Centring: desks are 2 tiles wide, so every block is an even number of tiles wide and so is the
// building (see buildLayout); then a desk can sit exactly in the middle of its area, and every
// block exactly in the middle of its row.

/** Keep each entity on the same desk across rebuilds; reuse holes before growing. */
export function assignSeats(memory, teamId, memberIds) {
  const prev = memory.get(teamId) || [];
  const want = new Set(memberIds);
  const slots = prev.map((id) => (want.has(id) ? id : null));
  const placed = new Set(slots.filter(Boolean));
  for (const id of memberIds) {
    if (placed.has(id)) continue;
    const hole = slots.indexOf(null);
    if (hole >= 0) slots[hole] = id;
    else slots.push(id);
    placed.add(id);
  }
  while (slots.length && slots[slots.length - 1] === null) slots.pop();
  memory.set(teamId, slots);
  return slots;
}

function deskTeamBlock(team, slots, maxInnerW, open = false) {
  const n = Math.max(1, slots.length);
  if (open) {
    // Open plan: a row is one shared desk for three, places side by side, so an area is narrow and a
    // wide window fits more of them. Every area is as wide, so that they line up in columns: the desk,
    // flush left under the project's name, and two free tiles after it (one when the areas are packed
    // tight: buildLayout).
    const perRow = Math.max(1, Math.min(3, Math.floor((maxInnerW - 2) / SHARED_PLACE_W)));
    const rows = Math.ceil(n / perRow);
    // Desk rows UNIT_H apart, the area ending with the last one's aisle row: rows of the grid's units.
    const h = SHARED_TOP - 1 + DESK_CELL_H + (rows - 1) * UNIT_H;
    return { team, slots, perRow, rows, pitch: UNIT_H, w: perRow * SHARED_PLACE_W + AREA_FREE, h, contentH: h };
  }
  const fit = Math.max(1, Math.min(4, Math.floor((maxInnerW - 2) / DESK_CELL_W)));
  const perRow = Math.max(1, Math.min(fit, n));
  const rows = Math.ceil(n / perRow);
  // Every desk row has a lane above it for the status marker and name tag of whoever sits there.
  // Two free tiles either side of the desks (the right ones are the last desk's stools), so the
  // desks sit in the middle of the carpet: an even width, 4 tiles per desk + 2.
  return { team, slots, perRow, rows, w: 2 + perRow * DESK_CELL_W, h: 2 + rows * DESK_CELL_H, contentH: 2 + rows * DESK_CELL_H };
}

function companionRoomBlock(team, slots, maxInnerW, compact, open = false) {
  // slots[0] is the companion; the rest are delegated tasks at small desks.
  const extra = Math.max(0, slots.length - 1);
  const base = compact ? COMPACT_INNER : ROOMY_INNER;
  const perRow = Math.max(1, Math.min(3, Math.floor((maxInnerW - 2) / DESK_CELL_W) || 1));
  const rows = extra ? Math.ceil(extra / perRow) : 0;
  if (open) {
    // Open plan: just the buddy's place on a buddies' desk (two tiles; see buddyBenchBreaks): a
    // free row on top for the buddy's head and marker, the seat and the desk; the conversations
    // they started at desks in a column in front of them, two rows from the buddy's desk (the
    // first desk's monitor reaches up into the second), and the area ends with the last one's chair.
    const innerH = 2 + extra * DESK_CELL_H;
    return { team, slots, perRow: 1, rows: extra, innerW: 2, innerH, compact: true, open: true, w: 2, h: innerH + 1 };
  }
  // Inside widths are even (4, 6, 8, …) so the buddy's desk and the delegated desks are centred.
  const innerW = Math.max(base, extra ? Math.min(extra, perRow) * DESK_CELL_W : base);
  const innerH = (compact ? 3 : 4) + rows * DESK_CELL_H;
  // Room rectangle includes walls: 1 left, 1 right, WALL_FACE top, 1 bottom.
  return { team, slots, perRow, rows, innerW, innerH, compact, w: innerW + 2, h: innerH + WALL_FACE + 1 };
}

/**
 * Open plan: where the project areas go in a grid of `cols` columns, `heights` their desk rows (units)
 * in order. Each takes the first place, unit row by unit row and left to right, where it has that many
 * units free in one column: an area that fits under a shorter one goes there, so nothing is left
 * between two areas. Returns { places: [{ col, unit }], units (the grid's height) }.
 */
export function gridPlaces(heights, cols) {
  const taken = Array.from({ length: Math.max(1, cols) }, () => []);
  const places = [];
  let units = 0;
  for (const k of heights) {
    let at = null;
    for (let u = 0; !at; u++) {
      for (let c = 0; c < taken.length && !at; c++) {
        let free = true;
        for (let j = 0; j < k && free; j++) if (taken[c][u + j]) free = false;
        if (free) at = { col: c, unit: u };
      }
    }
    for (let j = 0; j < k; j++) taken[at.col][at.unit + j] = true;
    places.push(at);
    units = Math.max(units, at.unit + k);
  }
  return { places, units };
}

/**
 * Open plan: how many columns the grid of project areas takes, at most `fit`: the fewest that keep it
 * as short as it can be, so the areas stand close together and the last unit row is not left with one
 * area while the rows above have room to share (five areas in three columns, not four and one).
 */
export function gridColumns(heights, fit) {
  if (!heights.length) return 0;
  const max = Math.max(1, Math.min(fit, heights.length));
  const units = [];
  for (let c = 1; c <= max; c++) units.push(gridPlaces(heights, c).units);
  const best = Math.min(...units);
  return units.indexOf(best) + 1;
}

/**
 * The office style from a stored value: 'rooms' (a room for each buddy) when that is what the owner
 * picked; anything else, nothing saved yet included, is 'open', the open plan: the default since 0.1.4.
 */
export function officeStyle(x) {
  return x === 'rooms' ? 'rooms' : 'open';
}

/**
 * Build the floor plan.
 * @param teams model teams (ordered)
 * @param widthTiles available width in tiles (the canvas width / tile / scale)
 * @param seatMemory Map teamId → seat slot array, mutated to keep seats stable
 * @param opts.minHeight the window's height in tiles: a building shorter than that is stretched
 *   down to it (more floor above the south wall), so the office always reaches the bottom
 */
export function buildLayout(teams, widthTiles, seatMemory = new Map(), opts = {}) {
  // Office style: opts.style 'open' is the open plan (one floor: buddies at desks under a glass
  // north wall, the lounges on rugs, project desks in aligned columns), anything else the rooms
  // (each buddy in a walled room), the floor plan as it always was. The app passes the owner's style
  // through officeStyle(), whose default is the open plan.
  const open = opts.style === 'open';
  // An even number of tiles across (pickScale already asks for one): blocks are even too, so each
  // row can be centred exactly, with no half-tile offset. Open plan: wide enough for two project
  // areas side by side whenever there are two, and for two buddies' desks whenever there are
  // four buddies (OPEN_MIN_W).
  const areaCount = teams.filter((t) => t.kind !== 'companion').length;
  const buddyCount = teams.length - areaCount;
  const W0 = Math.max(open && (areaCount >= 2 || buddyCount >= 4) ? OPEN_MIN_W : MIN_W, Math.floor(widthTiles));
  const W = W0 - (W0 % 2);
  const narrow = W < 26; // sidebar widths: no corridor along the outer walls, compact rooms
  // Blocks share a row whenever they fit, at every width (two one-desk projects side by side in
  // the sidebar); rooms, the lounge and project areas each keep to their own tier.
  // Rows are worked out with one width (inside the outer walls) and the compact sizes of rooms
  // and the lounge, so a wider window can only mean as many rows or fewer. Spare room left in a
  // row is used afterwards: roomier rooms, the big lounge, a corridor along the outer walls.
  const packW = W - 2;
  const blocks = [];
  for (const team of teams) {
    const slots = assignSeats(seatMemory, team.id, team.members);
    const key = blockKey(team);
    if (team.kind === 'companion') blocks.push({ kind: 'room', key, ...companionRoomBlock(team, slots, packW, true, open) });
    else blocks.push({ kind: 'desks', key, ...deskTeamBlock(team, slots, packW, open) });
  }
  // Three tiers: the buddies' rooms on top, the lounge across the whole building in the middle,
  // project areas (and conversations, other computers) below. The owner's saved order applies
  // within each tier; the lounge is fixed.
  const order = mergeOrder(blocks.map((b) => b.key), opts.order);
  const rank = new Map(order.map((k, i) => [k, i]));
  blocks.sort((a, b) => (rank.get(a.key) ?? 1e9) - (rank.get(b.key) ?? 1e9));
  const roomBlocks = blocks.filter((b) => b.kind === 'room');
  const teamBlocks = blocks.filter((b) => b.kind !== 'room');
  // The standalone conversations are no project: a row of their own under the project areas, or above
  // them (opts.standaloneAt), never among them. Its place is that setting's, not the order's (fixed).
  const standaloneAt = opts.standaloneAt === 'above' ? 'above' : 'below';
  const loose = teamBlocks.find((b) => b.team.kind === 'standalone') || null;
  const areaBlocks = teamBlocks.filter((b) => b !== loose);
  if (loose) loose.fixed = true;

  // Shelf-pack each tier into rows, left to right, in order: a block goes into the current row
  // when it fits there, else it starts the next row.
  // Open plan: a row of buddies also has their desks' ends and the walks between desks (benchExtra;
  // `close`: the desks closed up).
  const widthOf = (items, cap, desks = false, close = false) => items.reduce((n, b) => n + Math.min(b.w, cap), 0) + Math.max(0, items.length - 1) + (desks ? benchExtra(items.length, close) : 0);
  // Open plan: nothing in a row touches the side walls: a row of buddies' desks keeps a tile of
  // floor at each end, the grid of project areas a tile on its left (on its right, the last area's
  // free tiles after its desk).
  const roomCap = open ? packW - 2 : packW;
  const teamCap = open ? packW - 1 : packW;
  const pack = (list, cap, desks = false, close = false) => {
    const out = [];
    let row = null;
    for (const b of list) {
      const bw = Math.min(b.w, cap);
      if (!row || (desks ? widthOf([...row.items, b], cap, true, close) : row.used + (row.items.length ? 1 : 0) + bw) > cap) {
        row = { items: [], used: 0, h: 0 };
        out.push(row);
      }
      if (row.items.length) row.used += 1; // 1-tile gap between blocks
      row.used += bw;
      row.items.push(b);
    }
    return out;
  };
  // Room rows share the rooms out evenly (five rooms in two rows: 3 + 2, not 4 + 1), so no room is
  // left on its own and every row can spend its spare width alike. Same rows, same order. Open
  // plan, four buddies or more: not so evenly that a row other than the last is down to one desk:
  // four a row then (two desks of two), the rest last.
  const packRooms = (close) => {
    const rows = pack(roomBlocks, roomCap, open, close);
    if (rows.length >= 2) {
      const items = rows.flatMap((r) => r.items);
      const base = Math.floor(items.length / rows.length);
      const extra = items.length % rows.length;
      let split = [];
      let at = 0;
      for (let n = 0; n < rows.length; n++) {
        const c = base + (n < extra ? 1 : 0);
        split.push(items.slice(at, at + c));
        at += c;
      }
      if (open && items.length >= 4 && split.slice(0, -1).some((list) => list.length < 4)) {
        split = rows.map((_, n) => items.slice(4 * n, n < rows.length - 1 ? 4 * n + 4 : items.length));
      }
      if (split.every((list) => list.length && widthOf(list, roomCap, open, close) <= roomCap)) rows.forEach((r, n) => (r.items = split[n]));
    }
    for (const r of rows) r.close = close;
    return rows;
  };
  // Every row of buddies but the last has two desks or more (four buddies or more in all).
  const twoDesks = (rows) => roomBlocks.length < 4 || rows.slice(0, -1).every((r) => r.items.length >= 4);
  let roomRows = packRooms(false);
  if (open && roomRows.length >= 2) {
    // The desks close up when that keeps two desks a row where they would not, or saves a row.
    const closed = packRooms(true);
    const [was, now] = [twoDesks(roomRows), twoDesks(closed)];
    if ((now && !was) || (now === was && closed.length < roomRows.length)) roomRows = closed;
    // Only the rows that need it: a row that fits with its ends keeps them.
    for (const r of roomRows) if (r.close && widthOf(r.items, roomCap, true) <= roomCap) r.close = false;
  }
  // Project rows avoid a lonely last row: pull the previous row's last block down while it fits
  // and evens out.
  const packTeams = () => {
    const out = pack(areaBlocks, teamCap);
    while (out.length >= 2) {
      const last = out[out.length - 1];
      const prev = out[out.length - 2];
      if (prev.items.length < 2 || last.items.length >= prev.items.length - 1) break;
      const mover = prev.items[prev.items.length - 1];
      if (widthOf([mover, ...last.items], teamCap) > teamCap) break;
      prev.items.pop();
      last.items.unshift(mover);
    }
    return out;
  };
  let teamRows = open ? [] : packTeams();
  // Open plan: the project areas in a grid of columns (gridPlaces), all as wide, the conversations'
  // row on the same columns. They close up to the narrowest room between them (AREA_FREE_TIGHT) when
  // that makes the grid shorter; otherwise they keep their room.
  let areaGrid = null;
  if (open && teamBlocks.length) {
    const heights = areaBlocks.map((b) => b.rows);
    const plan = (w) => {
      const fit = Math.max(1, Math.floor((teamCap + 1) / (w + 1)));
      const cols = gridColumns(heights, fit);
      return { w, fit, cols, ...gridPlaces(heights, cols) };
    };
    areaGrid = plan(teamBlocks[0].w);
    if (areaBlocks.length) {
      const tight = plan(areaGrid.w - (AREA_FREE - AREA_FREE_TIGHT));
      if (tight.units < areaGrid.units) areaGrid = tight;
    }
    for (const b of teamBlocks) b.w = areaGrid.w;
    if (loose) {
      // As many columns as its desks need, as many as fit; then another row of them.
      const cells = Math.ceil(Math.max(1, loose.slots.length) / loose.perRow);
      loose.band = true;
      loose.cols = Math.max(1, Math.min(areaGrid.fit, cells));
      loose.rows = Math.ceil(cells / loose.cols);
      loose.colW = areaGrid.w + 1;
      loose.w = loose.cols * loose.colW - 1;
      loose.h = SHARED_TOP - 1 + DESK_CELL_H + (loose.rows - 1) * UNIT_H;
    }
    // One set of columns for both, centred in the building (lattice): the grid and the row each in the
    // middle of it, on its columns.
    areaGrid.lattice = Math.max(areaGrid.cols, loose ? loose.cols : 0);
    const width = (cols) => cols * (areaGrid.w + 1) - 1;
    const gridRow = areaBlocks.length ? { items: areaBlocks, grid: true, used: width(areaGrid.cols), width: width(areaGrid.cols), h: areaGrid.units * UNIT_H - 1 } : null;
    const looseRow = loose ? { items: [loose], band: true, used: loose.w, width: loose.w, h: loose.h } : null;
    teamRows = (standaloneAt === 'above' ? [looseRow, gridRow] : [gridRow, looseRow]).filter(Boolean);
  } else if (loose) {
    // Rooms style: the conversations' area alone in a row, below the projects or above them.
    const row = { items: [loose], used: 0, h: 0 };
    teamRows = standaloneAt === 'above' ? [row, ...teamRows] : [...teamRows, row];
  }
  // Spare width, row by row: roomier rooms (all rooms of a row or none, so a row reads as one
  // style), and a corridor along the outer walls when every row still fits with it. None of this
  // changes which block is in which row. The lounge always takes the whole width inside.
  const roomCost = (b) => (open ? 0 : Math.max(0, ROOMY_INNER - b.innerW)); // open plan: desks stay compact
  const wantOf = (r) => (r.width !== undefined ? r.width : widthOf(r.items, packW, open && r.items[0].kind === 'room', r.close) + r.items.reduce((n, b) => n + (b.kind === 'room' ? roomCost(b) : 0), 0));
  const margin = !narrow && roomRows.concat(teamRows).every((r) => wantOf(r) <= W - 4) ? 1 : 0;
  const innerMax = W - 2 - 2 * margin; // inside outer walls
  // Rooms style: the owner's room keeps its place in the first row of rooms when it fits there
  // with them compact; those rooms grow only when it can grow with them (a roomy room beside them),
  // rather than pushing it onto a row of its own (and everything else down).
  const meRoomFirst = opts.me && !open && roomRows.length && widthOf(roomRows[0].items, innerMax) + 1 + ME_W <= innerMax;
  for (const r of roomRows) {
    const spare = innerMax - widthOf(r.items, innerMax) - (meRoomFirst && r === roomRows[0] ? ROOMY_INNER + ME_ROOMY_EXTRA + 3 : 0);
    // Sidebar widths keep compact rooms (as before), so the lounge and projects are not pushed down.
    const rooms = narrow || open ? [] : r.items;
    if (rooms.length && spare >= rooms.reduce((n, b) => n + roomCost(b), 0)) {
      for (const b of rooms) {
        b.compact = false;
        b.innerW = Math.max(b.innerW, ROOMY_INNER);
        b.innerH = 4 + b.rows * DESK_CELL_H;
        b.w = b.innerW + 2;
        b.h = b.innerH + WALL_FACE + 1;
      }
    }
  }
  const split = loungeSplit(innerMax);
  const loungeH = open ? LOUNGE_H_OPEN : LOUNGE_H;
  const loungeBlocks = split.themes.map((theme) => ({ kind: 'lounge', key: null, theme, w: split.w, h: loungeH }));
  blocks.push(...loungeBlocks);
  const rows = [...roomRows, { items: loungeBlocks, used: 0, h: loungeH, lounge: true }, ...teamRows];
  for (const r of rows) {
    if (r.width !== undefined) continue; // the open plan's grid and conversations' row: worked out above
    r.used = widthOf(r.items, innerMax, open && !r.lounge && r.items[0].kind === 'room', r.close);
    r.h = Math.max(...r.items.map((b) => b.h));
  }
  // The owner's office (ME_W): at the right-hand end of the first row when that row is buddies' and
  // it fits there, else in a row of its own on top. Not a block of the row: the row's own widths,
  // gaps and order stay as they are.
  let me = null;
  if (opts.me) {
    const first = rows[0];
    const firstRooms = Boolean(first && !first.lounge && first.items[0].kind === 'room');
    // Rooms style: as roomy as the buddies' rooms beside it (with a rug), compact when they are or
    // at a sidebar's width.
    const roomy = !open && !narrow && !(firstRooms && meRoomFirst && first.items[0].compact);
    const w = roomy ? ROOMY_INNER + ME_ROOMY_EXTRA + 2 : ME_W;
    me = { kind: 'me', key: null, w, h: open ? ME_H_OPEN : ME_H_ROOMS + (roomy ? 1 : 0) };
    // Open plan: with no corridor along the walls, the buddies' row keeps its tile of floor on the left.
    const room = innerMax - (open ? ME_GAP_OPEN + (margin ? 0 : 1) : 1) - w;
    me.shares = firstRooms && first.used <= room;
    // Open plan: the summary board beside the glass, on its left, where it fits too; sharing the
    // buddies' row it may not (then it stays in the lounge, rather than the glass leaving the row
    // and moving everyone else down).
    const side = SUMMARY_BOARD.w + BOARD_GAP;
    me.board = open && (me.shares ? first.used <= room - side : w + side <= innerMax);
    if (!me.shares) rows.unshift({ items: [me], used: w + (me.board ? side : 0), h: me.h, me: true });
  }

  // Place rows: outer wall face on top, corridor of 2 tiles between rows. Spare width is shared out
  // as wider gaps (up to 3 tiles each), and open zones (teams, lounge) stretch to the row height so
  // rows read as one band instead of scattered cards. The building is as tall as what is in it, and
  // at least as tall as the window: the rows over become open floor between the last band and the
  // entrance, no corridor stretched. By the door there is always just a short entrance: one row
  // with a plant either side of the door, then the open row in front of it. An open area (a
  // project, the lounge, …) in the first row needs a floor tile above it for its name chip, which
  // would otherwise sit on the outer wall.
  const chipRoom = rows.length && rows[0].items.some((b) => (b.kind !== 'room' && b.kind !== 'me') || open) ? 1 : 0; // open plan: buddies have a name chip too
  // Open plan: project areas (all the same width) sit on fixed columns, centred as one grid, so
  // the areas and their desks line up from row to row, and the conversations' row with them.
  const teamW = areaGrid ? areaGrid.w : 0;
  // An odd tile over goes to the left: the right has the last area's free tiles anyway (teamCap).
  const gridX0 = areaGrid ? 1 + margin + Math.ceil((innerMax - (areaGrid.lattice * teamW + areaGrid.lattice - 1)) / 2) : 0;
  const colX = (col) => gridX0 + col * (teamW + 1);
  const northWall = open ? NORTH_WALL_OPEN : OUTER_WALL;
  // Open plan: the buddies' desks stand right under the windows: the free top row of their areas is
  // all the room they need above them (their names are on the desks), so no corridor along the
  // wall.
  const buddiesFirst = open && (rows[0].me || rows[0].items[0].kind === 'room'); // the owner's glass office too
  const topY = northWall + (buddiesFirst ? 0 : Math.max(margin, chipRoom)); // first floor row under the outer north wall
  const gapAdd = 0;
  const lobbyH = 1;
  let y = topY;
  const meX = me ? 1 + margin + innerMax - me.w : 0; // the owner's office: against the right-hand wall (inside a corridor along it)
  for (const [ri, r] of rows.entries()) {
    if (r.me) {
      // The owner's office in a row of its own: the line at its door in the row in front of it.
      // Open plan: the board beside it, the two in the middle, and the buddies' row right after the
      // line, their own free top row under it; rooms style: one more row, the corridor between rows
      // of rooms.
      me.x = open ? 1 + margin + Math.floor((innerMax - r.used) / 2) + r.used - me.w : meX;
      me.y = y;
      r.y = y;
      y += r.h + (open ? 1 : 2) + gapAdd;
      continue;
    }
    // The owner's office at the end of this row: rooms share out the rest of it (rowW).
    const withMe = ri === 0 && me && me.shares;
    const rowW = withMe && !open ? innerMax - me.w - 1 : innerMax;
    const spare = rowW - r.used;
    const gaps = r.items.length - 1;
    // Open plan: the buddies' desks stay together (one tile apart, centred), not spread out.
    const tight = open && r.items[0].kind === 'room';
    const extraGap = gaps > 0 && !tight ? Math.min(3, Math.floor(spare / gaps)) : 0;
    let used = r.used + extraGap * gaps;
    // Blocks and the building are even, so only an odd number of gaps can leave one tile over;
    // it goes to the middle gap, which keeps the row centred and symmetric.
    // (Not in a row of buddies' desks in the open plan: the buddies on a desk stay a tile apart.)
    const midGap = !tight && (rowW - used) % 2 && gaps % 2 ? (gaps - 1) / 2 : -1;
    if (midGap >= 0) used += 1;
    let x = 1 + margin + Math.floor((rowW - used) / 2) + (tight ? BENCH_END : 0); // buddies: after the first desk's end
    // Open plan: the buddies' desks, a walk, the board and the owner's glass, centred together.
    let meAt = meX;
    if (withMe && open) {
      const group = used + ME_GAP_OPEN + (me.board ? SUMMARY_BOARD.w + BOARD_GAP : 0) + me.w;
      const x0 = 1 + margin + Math.max(margin ? 0 : 1, Math.floor((innerMax - group) / 2));
      x = x0 + (tight ? BENCH_END : 0);
      meAt = x0 + group - me.w;
    }
    const deskEnds = tight ? buddyBenchBreaks(r.items.length) : new Set();
    for (const [i, b] of r.items.entries()) {
      if (r.grid || r.band) {
        // Open plan: each area on its column and unit row, in the middle of the columns' lattice; the
        // conversations' row likewise. Nothing under an area: the next one in its column is right there.
        const at = r.grid ? areaGrid.places[i] : { col: 0, unit: 0 };
        const off = Math.floor((areaGrid.lattice - (r.grid ? areaGrid.cols : b.cols)) / 2);
        b.x = colX(off + at.col);
        b.y = y + at.unit * UNIT_H;
        b.slack = 0;
        continue;
      }
      b.x = x;
      b.y = y;
      x += Math.min(b.w, innerMax) + 1 + extraGap + (i === midGap ? 1 : 0) + (deskEnds.has(i) ? (r.close ? 0 : 2 * BENCH_END) + BENCH_AISLE - 1 : 0);
      b.slack = r.h - b.h; // free tiles under the block, filled with decor later
      if (b.kind === 'room' && b.h < r.h && !open) {
        b.innerH += r.h - b.h; // rooms in a row share one height
        b.h = r.h;
        b.slack = 0;
      }
    }
    r.y = y;
    // Open plan: one tile between two rows of buddies' desks, and two before the lounges, so the
    // desks' fronts stay well clear of the lounges; one when the row ends with the chairs of
    // conversations a buddy started, the lounge's own free top row being floor too, and none before
    // another row of buddies (in a narrow window: their own free top row is right under it, and a
    // marker over the head of a buddy right below may reach the bottom of that chair).
    const deskBelow = tight && r.items.some((b) => b.rows > 0);
    const nextRooms = rows[ri + 1] && rows[ri + 1].items[0].kind === 'room';
    const nextLounge = rows[ri + 1] && rows[ri + 1].lounge;
    // Open plan: one row between two rows of project areas, for the names of the row below; the
    // aisle behind the chairs above is free floor too.
    const teamsToTeams = open && !r.lounge && r.items[0].kind !== 'room' && rows[ri + 1] && !rows[ri + 1].lounge && rows[ri + 1].items[0].kind !== 'room';
    const gap = tight && nextRooms ? (deskBelow ? 0 : 1) : tight && nextLounge ? (deskBelow ? 1 : 2) : teamsToTeams ? 1 : 2;
    if (withMe) {
      me.x = meAt;
      me.y = y;
      // Open plan: the glass and the line in front of its door reach into the free rows below the
      // buddies' desks; the row grows only when those are too few. Rooms: as tall as the row.
      if (open) r.h = Math.max(r.h, me.h + 1 - gap);
      else me.h = r.h;
    }
    y += r.h + gap + gapAdd;
  }
  const lastBottom = y - 2 - gapAdd; // first row under the last band
  const baseH = lastBottom + margin + lobbyH + 2; // + margin + entrance plants + entrance row + bottom wall
  const H = Math.max(baseH, Math.floor(Number(opts.minHeight) || 0));
  const grid = new TileGrid(W, H);
  const furniture = [];
  const zones = [];
  const desks = new Map();
  const stoolIndex = new Map();
  const stoolTaken = new Set(); // "x,y" of stools already given to a desk
  const recentAmenities = []; // open plan: the last kinds put in project areas (placeAmenities)
  let catHome = null; // the cat's bed in the lounge (placeLounge)
  const restSpots = [];
  const walls = []; // wall rects for rendering {x,y,w,h,face:boolean}

  // Outer walls.
  grid.fillRect(0, 0, W, northWall, TILE_BLOCKED);
  walls.push({ x: 0, y: 0, w: W, h: northWall, face: true, outer: true });
  grid.fillRect(0, 0, 1, H, TILE_BLOCKED);
  grid.fillRect(W - 1, 0, 1, H, TILE_BLOCKED);
  grid.fillRect(0, H - 1, W, 1, TILE_BLOCKED);
  walls.push({ x: 0, y: northWall, w: 1, h: H - northWall, face: false, outer: true });
  walls.push({ x: W - 1, y: northWall, w: 1, h: H - northWall, face: false, outer: true });
  walls.push({ x: 0, y: H - 1, w: W, h: 1, face: false, outer: true, bottom: true });
  // The front door: two tiles in the middle of the (even) south wall.
  const door = { x: W / 2 - 1, y: H - 1, w: 2 };
  const entrance = { x: W / 2, y: H - 2 };
  grid.set(door.x, door.y, TILE_BLOCKED);
  grid.set(door.x + 1, door.y, TILE_BLOCKED);

  // The windows in the outer north wall. Rooms style: none any more. Open plan: glass from one side
  // wall to the other, in bays sharing the width evenly (a bay may start part way into a tile; they
  // are only painted), so resizing only makes them narrower or wider, one more or fewer now and
  // then.
  const windows = [];
  if (open) {
    const span = W - 2; // inside the side walls
    const n = Math.max(1, Math.round(span / WINDOW_W));
    for (let i = 0; i < n; i++) {
      const x0 = 1 + (span * i) / n;
      windows.push({ x: x0, y: 0, w: 1 + (span * (i + 1)) / n - x0, h: northWall });
    }
  }

  const rng = makeRng(hashStr('layout:' + teams.map((t) => t.id).join('|')));

  for (const b of blocks) {
    if (b.kind === 'room') placeRoom(b);
    else if (b.kind === 'desks') placeDeskTeam(b);
    else placeLounge(b);
  }
  if (open) placeLoungeDividers();
  if (open) placeBuddyBenches();
  const meOffice = me ? placeMe(me) : null;
  // The cat's bowl, with opts.bowl: on the floor just above its bed (or beside it), a goal only the
  // cat ever has, so nobody walks across it. Where the cat's bed is decides where it is: a taller
  // window never moves it (sameSeats). render.js draws it, full or empty (behavior.js keeps which).
  let catBowl = null;
  if (opts.bowl && catHome) {
    for (const [dx, dy] of [[0, -1], [-1, 0], [0, 1]]) {
      const x = catHome.x + dx;
      const y = catHome.y + dy;
      if (grid.inBounds(x, y) && grid.get(x, y) === TILE_FREE && !restSpots.some((s) => s.x === x && s.y === y)) {
        catBowl = { x, y };
        grid.set(x, y, TILE_GOAL_ONLY);
        break;
      }
    }
  }

  function block(f) {
    furniture.push(f);
    if (!f.walkable) grid.fillRect(f.x, f.y, f.w, f.h, f.seat ? TILE_GOAL_ONLY : TILE_BLOCKED);
  }

  function addDesk(entityId, teamId, x, y, opts2 = {}) {
    // Desk occupies (x, y) and (x+1, y); seat below the left tile; stools to the right (or one on
    // the left when the right side is a wall, as in the smallest rooms).
    const facing = opts2.facing || 'up';
    if (facing === 'up') {
      // A place at a shared desk (open plan): the desk is drawn whole, this only carries the
      // screen and status light of whoever works here.
      const dev = opts2.shared || opts2.dev; // open plan: a developer's place, its own desk art
      block({ type: dev ? 'sharedPlace' : opts2.big ? 'bigDesk' : 'desk', x, y, w: 2, h: 1, teamId, owner: entityId, facing });
      const seat = { x, y: y + 1 };
      grid.set(seat.x, seat.y, TILE_GOAL_ONLY);
      furniture.push({ type: 'chair', x: seat.x, y: seat.y, w: 1, h: 1, walkable: true, facing, owner: entityId, ...(dev ? { shared: true } : {}) });
      const stools = [];
      // At a shared desk the next place starts two tiles on: one stool, in the gap between this
      // chair and the next (drawn half a tile right of its tile), facing this person.
      const candidates = opts2.shared
        ? [{ x: x + 1, y: y + 1, facing: 'left', half: true }]
        : opts2.oneStool // a desk in a buddy's column: its stool in the tile beside it
          ? [{ x: x + 2, y: y + 1, facing: 'left' }]
          : [{ x: x + 2, y: y + 1, facing: 'left' }, { x: x + 3, y: y + 1, facing: 'left' }, { x: x - 1, y: y + 1, facing: 'right' }];
      for (const s of candidates) {
        if (stools.length >= 2 || grid.get(s.x, s.y) !== TILE_FREE || stoolTaken.has(`${s.x},${s.y}`)) continue;
        stoolTaken.add(`${s.x},${s.y}`);
        stools.push(s);
      }
      desks.set(entityId, opts2.shared ? { teamId, seat, facing, desk: { x, y, w: 2, h: 1 }, stools, cellW: SHARED_PLACE_W } : { teamId, seat, facing, desk: { x, y, w: 2, h: 1 }, stools });
    } else {
      // Facing down: seat above the desk (companion "boss desk").
      const seat = { x, y };
      grid.set(seat.x, seat.y, TILE_GOAL_ONLY);
      furniture.push({ type: 'chair', x: seat.x, y: seat.y, w: 1, h: 1, walkable: true, facing, owner: entityId });
      // Open plan: a place on the buddies' bench (drawn whole; this carries the laptop's light).
      block({ type: opts2.bench ? 'buddyPlace' : opts2.big ? 'bigDesk' : 'desk', x, y: y + 1, w: 2, h: 1, teamId, owner: entityId, facing });
      // Specialists perch beside the companion, facing in.
      const stools = [];
      for (const s of [{ x: x + 2, y, facing: 'left' }, { x: x - 1, y, facing: 'right' }]) {
        if (opts2.rightStoolOnly && s.x < x) continue;
        if (grid.get(s.x, s.y) !== TILE_FREE || stoolTaken.has(`${s.x},${s.y}`)) continue;
        stoolTaken.add(`${s.x},${s.y}`);
        stools.push(s);
      }
      desks.set(entityId, { teamId, seat, facing, desk: { x, y: y + 1, w: 2, h: 1 }, stools });
    }
  }

  function placeRoom(b) {
    const { team, x, y, w, h } = b;
    zones.push({ kind: 'room', key: b.key, tier: 'rooms', teamId: team.id, team, x, y, w, h, inner: { x: x + (open ? 0 : 1), y: y + (open ? 1 : WALL_FACE), w: b.innerW, h: b.innerH }, ...(open ? { open: true } : {}) });
    if (open) {
      // Open plan: no walls, door, partition or rug, just the buddy's own desk on the office floor
      // with a piece or two beside it. The top two rows stay free: the name chip, the buddy's head
      // and marker.
    } else {
      // Walls: north face, west, east, south with a door gap.
      grid.fillRect(x, y, w, WALL_FACE, TILE_BLOCKED);
      walls.push({ x, y, w, h: WALL_FACE, face: true, teamId: team.id });
      grid.fillRect(x, y, 1, h, TILE_BLOCKED);
      grid.fillRect(x + w - 1, y, 1, h, TILE_BLOCKED);
      walls.push({ x, y: y + WALL_FACE, w: 1, h: h - WALL_FACE, face: false });
      walls.push({ x: x + w - 1, y: y + WALL_FACE, w: 1, h: h - WALL_FACE, face: false });
      // A two-tile doorway in the middle of the south wall (rooms are an even number of tiles wide).
      const doorX = x + w / 2 - 1;
      for (let i = x; i < x + w; i++) if (i !== doorX && i !== doorX + 1) grid.set(i, y + h - 1, TILE_BLOCKED);
      walls.push({ x, y: y + h - 1, w: doorX - x, h: 1, face: false, bottom: true });
      walls.push({ x: doorX + 2, y: y + h - 1, w: x + w - doorX - 2, h: 1, face: false, bottom: true });
      for (const dxd of [doorX, doorX + 1]) furniture.push({ type: 'roomDoor', x: dxd, y: y + h - 1, w: 1, h: 1, walkable: true, teamId: team.id });
      furniture.push({ type: 'nameplate', x: doorX - 1, y: y + h - 1, w: 1, h: 1, walkable: true, teamId: team.id, text: team.title });
    }
    const ix = open ? x : x + 1; // open plan: the area is just the buddy's place
    const iy = y + (open ? 1 : WALL_FACE); // open plan: one free row on top, no wall
    // Companion boss desk, facing the door, in the middle near the top.
    const cx = ix + (b.innerW - 2) / 2;
    const companionId = b.slots[0];
    // Personal touches seeded by companion id (two different pieces), placed before the desk so
    // the specialist stools beside the companion only use free tiles.
    const r = makeRng(team.seed || 1);
    const decor = ['bookshelfSmall', 'plantTall', 'lamp', 'cabinet'];
    const first = Math.floor(r() * decor.length);
    const second = (first + 1 + Math.floor(r() * (decor.length - 1))) % decor.length;
    const bottom = iy + 3; // last floor row above the delegated desks (roomy rooms)
    if (open) {
      // The buddy's things stand on the buddies' bench (placeBuddyBenches, render.js), not the floor.
    } else if (b.compact) {
      // Compact cubicle: the one personal piece stands in the bottom-left corner, clear of the
      // window and the name plaque on the wall; the right-hand column is the way to the buddy's
      // stool (one stool, on the right).
      block({ type: decor[first], x: ix, y: iy + 2, w: 1, h: 1, teamId: team.id, variant: team.seed });
    } else {
      block({ type: decor[first], x: ix, y: bottom, w: 1, h: 1, teamId: team.id, variant: team.seed });
      block({ type: decor[second], x: ix + b.innerW - 1, y: bottom, w: 1, h: 1, teamId: team.id, variant: team.seed + 1 });
    }
    if (companionId) addDesk(companionId, team.id, cx, iy, { facing: 'down', big: true, bench: open, rightStoolOnly: b.compact && !open });
    if (!b.compact && !open) furniture.push({ type: 'rug', x: ix + (b.innerW - 4) / 2, y: iy + 2, w: 4, h: 2, walkable: true, teamId: team.id, variant: team.seed % 4 });
    if (!open) furniture.push({ type: 'wallArt', x: x + w - 3, y, w: 1, h: WALL_FACE, walkable: true, teamId: team.id, variant: team.seed % 5 });
    // Delegated tasks: small desks below, the grid of desks centred in the room.
    const cols = Math.min(Math.max(1, b.slots.length - 1), b.perRow);
    const left = ix + (b.innerW - (cols * DESK_CELL_W - 2)) / 2;
    for (let i = 1; i < b.slots.length; i++) {
      const k = i - 1;
      const col = k % b.perRow;
      const rr = Math.floor(k / b.perRow);
      const dx = left + col * DESK_CELL_W;
      const dy = open ? iy + 4 + rr * DESK_CELL_H : iy + (b.compact ? 3 : 4) + 1 + rr * DESK_CELL_H;
      if (open) {
        // A developer's desk of its own, like the project benches' places, with its office chair.
        block({ type: 'sharedDesk', x: dx, y: dy, w: 2, h: 1, teamId: team.id, seats: 1, mask: '1', variant: hashStr(`sharedDesk:${team.id}:${i}`) || 1 });
        if (b.slots[i]) addDesk(b.slots[i], team.id, dx, dy, { facing: 'up', dev: true, oneStool: true });
        else block({ type: 'chair', x: dx, y: dy + 1, w: 1, h: 1, facing: 'up', owner: null, teamId: team.id, shared: true });
      } else if (b.slots[i]) addDesk(b.slots[i], team.id, dx, dy, { facing: 'up' });
      else block({ type: 'desk', x: dx, y: dy, w: 2, h: 1, teamId: team.id, owner: null, facing: 'up' });
    }
  }

  function placeDeskTeam(b) {
    const { team, x, y, w, h } = b;
    // The conversations' area stays where the setting puts it (opts.standaloneAt): fixed, it is not
    // moved with the others in arrange mode.
    zones.push({ kind: team.kind === 'project' ? 'team' : team.kind, key: b.key, tier: 'teams', teamId: team.id, team, x, y, w, h, overflow: team.overflow || 0, ...(b.fixed ? { fixed: true } : {}), ...(b.band ? { band: true } : {}) });
    if (!open) furniture.push({ type: 'carpet', x, y, w, h, walkable: true, teamId: team.id, variant: team.kind === 'project' ? (team.seed % 5) : team.kind === 'remote' ? 5 : 6 });
    // Two potted trees in the top corners of every work area, small ones too. The top row is free
    // (the desks' name tags float over the rows below it); the trees are short enough to stay under
    // the area's name chip.
    if (!open) for (const tx of [x, x + w - 1]) block({ type: 'pottedTree', x: tx, y, w: 1, h: 1, teamId: team.id, variant: team.seed + tx, corner: true });
    if (open) {
      placeSharedDesks(b);
      if (!b.band) placeAmenities(b);
      return;
    }
    b.slots.forEach((id, i) => {
      const col = i % b.perRow;
      const rr = Math.floor(i / b.perRow);
      const dx = x + 2 + col * DESK_CELL_W; // two free tiles either side of the desks
      const dy = y + 3 + rr * DESK_CELL_H;
      if (id) addDesk(id, team.id, dx, dy, { facing: 'up' });
      else block({ type: 'desk', x: dx, y: dy, w: 2, h: 1, teamId: team.id, owner: null, facing: 'up' });
    });
  }

  /**
   * Open plan: each row of a project is one shared desk for three, places side by side (two tiles
   * each), flush left under the project's name, two free tiles after it (one when packed tight,
   * AREA_FREE_TIGHT), the rows UNIT_H apart. Places with a task (or kept for one) get a monitor; every
   * place has a chair, empty where nobody works yet; a helper sits on a stool between two chairs. The
   * conversations' row (b.cols) has one such desk on each of its columns, filled left to right, then
   * the next row of them.
   */
  function placeSharedDesks(b) {
    const { team, x, y } = b;
    const deskW = b.perRow * SHARED_PLACE_W;
    const cols = b.cols || 1;
    const desksN = cols > 1 ? Math.ceil(Math.max(1, b.slots.length) / b.perRow) : b.rows;
    const at = (k) => ({ x: x + (k % cols) * (b.colW || 0), y: y + SHARED_TOP + Math.floor(k / cols) * (b.pitch || DESK_CELL_H) });
    // The desks first: drawn before the screens and lights of the places on them.
    for (let k = 0; k < desksN; k++) {
      let mask = '';
      for (let col = 0; col < b.perRow; col++) mask += k * b.perRow + col < b.slots.length ? '1' : '0';
      block({ type: 'sharedDesk', ...at(k), w: deskW, h: 1, teamId: team.id, seats: b.perRow, mask, variant: hashStr(`sharedDesk:${team.id}:${k}`) || 1 });
    }
    for (let i = 0; i < desksN * b.perRow; i++) {
      const d = at(Math.floor(i / b.perRow));
      const dx = d.x + (i % b.perRow) * SHARED_PLACE_W;
      const dy = d.y;
      const id = b.slots[i];
      if (id) addDesk(id, team.id, dx, dy, { facing: 'up', shared: true });
      else block({ type: 'chair', x: dx, y: dy + 1, w: 1, h: 1, facing: 'up', owner: null, teamId: team.id, shared: true });
    }
  }

  /**
   * Open plan: most of the time one small thing at the end of one of a project's shared desks, on the
   * area's own last tile: a plant, or a water cooler, which is a rest spot too, so people on a break
   * use it (never where a specialist's stool goes). Nothing bigger and no machines: those are in the
   * lounges, and the desk rows stay rows. Seeded by the project, so things stay where they are.
   */
  function placeAmenities(b) {
    const { team, x, y, w } = b;
    const ar = makeRng(hashStr(`amenity:${team.id}`));
    const KINDS = [
      { type: 'plant', w: 1 },
      { type: 'plantTall', w: 1 },
      { type: 'plant', w: 1 },
      { type: 'waterCooler', w: 1, activity: 'tea' },
    ];
    // Not what the last two areas got: neighbours differ (a run of water coolers looks set out).
    const pick = (list = KINDS) => {
      let i = Math.floor(ar() * list.length);
      for (let n = 0; n < list.length && recentAmenities.includes(list[i].type); n++) i = (i + 1) % list.length;
      return list[i];
    };
    let k = 0;
    const place = (kind, ax, ay) => {
      for (let i = 0; i < kind.w; i++) if (grid.get(ax + i, ay) !== TILE_FREE) return false;
      const spots = kind.activity ? (kind.w === 3 ? [ax, ax + 2] : [ax]) : [];
      if (spots.some((sx) => grid.get(sx, ay + 1) !== TILE_FREE || stoolTaken.has(`${sx},${ay + 1}`))) return false;
      block({ type: kind.type, x: ax, y: ay, w: kind.w, h: 1, teamId: team.id, amenity: true, lounge: 'pantry', variant: ax * 7 + ay });
      recentAmenities.push(kind.type);
      if (recentAmenities.length > 2) recentAmenities.shift();
      spots.forEach((sx, i) => {
        grid.set(sx, ay + 1, TILE_GOAL_ONLY);
        restSpots.push({ id: `rest:amenity:${team.id}:${k}:${i}`, x: sx, y: ay + 1, facing: 'up', activity: kind.activity, station: 2000 + k });
      });
      k++;
      return true;
    };
    // At the end of one of the shared desks, most of the time: on the area's last tile, clear of
    // the stool beside the desk's last place (so not when the areas are packed tight: the stool
    // reaches into their one free tile).
    const deskW = b.perRow * SHARED_PLACE_W;
    if (w - deskW >= 2 && ar() < 0.8) {
      const ey = y + SHARED_TOP + Math.floor(ar() * b.rows) * (b.pitch || DESK_CELL_H);
      const ex = x + w - 1;
      const kind = pick();
      // A water cooler needs a free tile in front of it: else a plant.
      if (!place(kind, ex, ey)) place(pick(KINDS.filter((q) => !q.activity)), ex, ey);
    }
  }

  function placeLounge(b) {
    const { x } = b;
    // Open plan: everything one row up from where it stands against the wall in the rooms style.
    const y = open ? b.y - LOUNGE_OPEN_SHIFT : b.y;
    // Fixed in the middle tier: no key, so it cannot be dragged (arrange.js).
    zones.push({ kind: 'lounge', key: null, tier: 'lounge', theme: b.theme || 'mixed', x, y: b.y, w: b.w, h: b.h });
    if (open) {
      // No wall and no floor of its own: one rug for the whole lounge, a different one for each
      // kind of lounge, with everything on it, the pieces at the back too. It starts half a tile
      // above them, its two end columns left as floor.
      furniture.push({ type: 'loungeRug', x: x + 1, y: b.y, w: b.w - 2, h: b.h, padTop: 0.5, walkable: true, lounge: b.theme || 'mixed' }); // padTop in tiles
    } else {
      // Its own back wall, drawn with the lounge's wallpaper (render.js). The end columns stay open:
      // in narrow windows the lounge runs from outer wall to outer wall, and people still have to
      // get past it to the rooms above.
      walls.push({ x: x + 1, y, w: b.w - 2, h: LOUNGE_WALL, face: true, lounge: true });
      grid.fillRect(x + 1, y, b.w - 2, LOUNGE_WALL, TILE_BLOCKED);
      furniture.push({ type: 'loungeFloor', x, y: y + LOUNGE_WALL, w: b.w, h: b.h - LOUNGE_WALL, walkable: true });
    }
    const plan = loungeStations(b.w, b.theme, { board: !(me && me.board) });
    let plants = 0;
    plan.stations.forEach((s, si) => {
      if (s.type) {
        // `lounge` is the lounge's theme ('main', 'games', 'tea' or 'mixed'): December swaps differ.
        const f = { type: s.type, x: x + s.x, y: y + s.y, w: s.w, h: s.h, seat: Boolean(s.seat), station: si, variant: s.variant || 0, lounge: b.theme || 'mixed' };
        if (s.type === 'plantTall' && plants++ === 0) f.firstPlant = true; // December: the side lounges' little tree
        if (s.flat) {
          f.walkable = true;
          f.variant = (x + s.x) * 7 + s.y;
          furniture.push(f); // a rug: drawn on the floor, walked over
        } else if (s.walkable) {
          f.walkable = true;
          furniture.push(f);
          grid.set(f.x, f.y, TILE_GOAL_ONLY); // the cat's bed: a goal, never walked through
        } else block(f);
      }
      s.spots.forEach((p, pi) => {
        // Ids are unique across lounges and stable across rebuilds (people keep their spot).
        const spot = { id: `rest:${b.theme || 'mixed'}:${si}:${pi}`, x: x + p.x, y: y + p.y, facing: p.facing, activity: p.activity, station: si };
        if (s.type === null && plan.stations.some((q) => q.type === 'sofa' && q.seat && p.y === q.y && p.x >= q.x && p.x < q.x + q.w)) spot.sit = true;
        if (grid.get(spot.x, spot.y) === TILE_FREE) grid.set(spot.x, spot.y, TILE_GOAL_ONLY);
        restSpots.push(spot);
      });
    });
    if (plan.catHome && !catHome) catHome = { x: x + plan.catHome.x, y: y + plan.catHome.y };
  }

  /**
   * Open plan: buddies sit behind wooden desks of up to three (buddyBenchBreaks), each desk from a
   * tile before its first buddy's place to a tile after its last one's (a plant on each end), a tile
   * between two buddies (a helper's stool behind it) and two tiles to walk between two desks. The desks stand on the buddies' desk row; their places on them carry
   * the laptops' lights. render.js paints each desk and the buddies' things on it.
   */
  function placeBuddyBenches() {
    const byRow = new Map();
    for (const z of zones) {
      if (z.kind !== 'room' || !z.open) continue;
      if (!byRow.has(z.y)) byRow.set(z.y, []);
      byRow.get(z.y).push(z);
    }
    for (const [zy, list] of byRow) {
      list.sort((p, q) => p.x - q.x);
      // Buddies a tile apart share a desk; further apart, there is a walk between two desks.
      const groups = [];
      for (const z of list) {
        const g = groups[groups.length - 1];
        if (g && z.x - (g[g.length - 1].x + g[g.length - 1].w) === 1) g.push(z);
        else groups.push([z]);
      }
      // Two desks closed up (only the walk between them, no ends): neither has an end on that side.
      const edge = (g) => ({ x0: g[0].x, x1: g[g.length - 1].x + g[g.length - 1].w });
      const closeTo = (a, b) => a && b && edge(b).x0 - edge(a).x1 < 2 * BENCH_END + BENCH_AISLE;
      for (const [gi, g] of groups.entries()) {
        const x0 = edge(g).x0 - (closeTo(groups[gi - 1], g) ? 0 : BENCH_END);
        const x1 = edge(g).x1 + (closeTo(g, groups[gi + 1]) ? 0 : BENCH_END);
        // teamId: whose place it is, for what the buddy's desk has earned (render.js deskEarned); not
        // in the key, which is the desk's shape.
        const places = g.map((z) => {
          const own = [...desks.values()].find((d) => d.teamId === z.teamId && d.facing === 'down');
          return { s: z.x - x0, e: z.x + z.w - x0, c: own ? own.desk.x - x0 : -1, v: z.team.seed || 1, teamId: z.teamId };
        });
        block({ type: 'buddyBench', x: x0, y: zy + 2, w: x1 - x0, h: 1, places, key: places.map((p) => `${p.s}.${p.e}.${p.c}.${p.v}`).join(',') });
      }
    }
  }

  /**
   * Open plan: between two lounges side by side, a long planter with greenery across the rows of
   * their furniture, so each lounge reads as its own corner; the rows above and below it, and
   * the lounges' end columns, stay free to walk through.
   */
  function placeLoungeDividers() {
    const lz = zones.filter((z) => z.kind === 'lounge').sort((p, q) => p.x - q.x);
    for (let i = 1; i < lz.length; i++) {
      const left = lz[i - 1];
      const right = lz[i];
      const gap = right.x - (left.x + left.w);
      if (gap < 1) continue;
      block({ type: 'planterDivider', x: left.x + left.w + Math.floor((gap - 1) / 2), y: left.y + 1, w: 1, h: left.h - 2, variant: i * 31 + left.x });
    }
  }

  /**
   * The owner's office (ME_W). Open plan: glass on three sides, the windows the fourth (render.js
   * paints the glass); rooms style: walls like a buddy's room, a plaque on its wall. The owner's
   * wooden desk faces the door in the middle of the front, the chair behind it, a tall plant and a
   * bookshelf in the corners. The owner is not one of the people (behavior.js): render.js draws them
   * in that chair. Returns { x, y, w, h, open, seat, desk, door, queue } for the rest; the line at
   * the door is filled in at the end, once everything else stands.
   */
  function placeMe(m) {
    const { x, y, w, h } = m;
    const doorX = x + w / 2 - 1; // two tiles in the middle of the front
    const front = y + h - 1;
    const inner = open ? { x: x + 1, y, w: w - 2, h: h - 1 } : { x: x + 1, y: y + WALL_FACE, w: w - 2, h: h - WALL_FACE - 1 };
    zones.push({ kind: 'me', key: null, tier: 'me', x, y, w, h, inner, ...(open ? { open: true } : {}) });
    grid.fillRect(x, y, 1, h, TILE_BLOCKED);
    grid.fillRect(x + w - 1, y, 1, h, TILE_BLOCKED);
    for (let i = x; i < x + w; i++) if (i !== doorX && i !== doorX + 1) grid.set(i, front, TILE_BLOCKED);
    if (!open) {
      grid.fillRect(x, y, w, WALL_FACE, TILE_BLOCKED);
      walls.push({ x, y, w, h: WALL_FACE, face: true, me: true });
      walls.push({ x, y: y + WALL_FACE, w: 1, h: h - WALL_FACE, face: false });
      walls.push({ x: x + w - 1, y: y + WALL_FACE, w: 1, h: h - WALL_FACE, face: false });
      walls.push({ x, y: front, w: doorX - x, h: 1, face: false, bottom: true });
      walls.push({ x: doorX + 2, y: front, w: x + w - doorX - 2, h: 1, face: false, bottom: true });
      for (const dx of [doorX, doorX + 1]) furniture.push({ type: 'roomDoor', x: dx, y: front, w: 1, h: 1, walkable: true, me: true });
    }
    // Open plan: the top row stays free for the owner's head; rooms: the chair under the wall, as a buddy's.
    const seat = { x: doorX, y: open ? y + 1 : inner.y };
    grid.set(seat.x, seat.y, TILE_BLOCKED);
    furniture.push({ type: 'chair', x: seat.x, y: seat.y, w: 1, h: 1, walkable: true, facing: 'down', owner: null, me: true });
    block({ type: 'bigDesk', x: seat.x, y: seat.y + 1, w: 2, h: 1, facing: 'down', owner: null, me: true });
    // A roomy room has a rug in front of the desk, as a buddy's; the open plan's glass office has
    // the desk on one, reaching into the free row in front of it.
    if (!open && w > ME_W) furniture.push({ type: 'rug', x: x + (w - 4) / 2, y: inner.y + 2, w: 4, h: 2, walkable: true, variant: 1 });
    if (open) furniture.push({ type: 'rug', x: x + (w - 4) / 2, y: seat.y + 1, w: 4, h: 2, walkable: true, variant: 1 });
    // Open plan: the day's summary board beside the glass, on its left, a row under the windows so
    // its face (a tile taller than its two rows) keeps clear of them.
    if (m.board) block({ ...SUMMARY_BOARD, x: x - BOARD_GAP - SUMMARY_BOARD.w, y: y + 1, me: true, variant: 0 });
    // Open plan: by the windows, either side of the owner; rooms: in the front corners, clear of the plaque.
    const thingsY = open ? seat.y : front - 1;
    block({ type: 'plantTall', x: inner.x, y: thingsY, w: 1, h: 1, me: true, variant: 3 });
    block({ type: 'bookshelfSmall', x: inner.x + inner.w - 1, y: thingsY, w: 1, h: 1, me: true, variant: 5 });
    return { x, y, w, h, open, seat, desk: { x: seat.x, y: seat.y + 1, w: 2, h: 1 }, door: { x: doorX, y: front, w: 2 }, queue: [] };
  }

  // The entrance: a plant either side of the door, one row in from the open row in front of it.
  const lobby = null;
  for (const side of [-1, 1]) {
    const px = side < 0 ? door.x - 2 : door.x + door.w + 1;
    const py = H - 3;
    if (px < 2 || px > W - 3 || grid.get(px, py) !== TILE_FREE) continue;
    if (furniture.some((f) => f.type === 'roomDoor' && f.x === px && f.y === py - 1)) continue; // keep a room's way out
    block({ type: 'plant', x: px, y: py, w: 1, h: 1, decor: true, entrancePlant: true, variant: px * 7 + py });
  }

  // The floor added to reach the bottom of the window: a tall plant against each side wall every
  // few rows, so a long empty floor still reads as an office (none near the entrance).
  for (let py = baseH - 1; py <= H - 5; py += 5) {
    for (const px of [1, W - 2]) {
      if (grid.get(px, py) !== TILE_FREE) continue;
      block({ type: 'plantTall', x: px, y: py, w: 1, h: 1, decor: true, stretchPlant: true, variant: px * 7 + py });
    }
  }

  // Fill the slack under shorter blocks with a small decor strip so rows read as one band. The
  // strip mirrors around the middle of the block: tall plants at the ends, a whiteboard in the
  // middle, a plant and a water cooler between them on wide blocks.
  for (const b of blocks) {
    if (!b.slack || b.slack < 2 || b.kind === 'room' || open) continue; // open plan: placeAmenities instead
    const y0 = b.y + b.h + Math.floor((b.slack - 1) / 2);
    const span = Math.min(b.w, innerMax); // even, like every block
    const plan = [];
    if (span >= 4) plan.push({ type: 'whiteboard', x: span / 2 - 1, w: 2 });
    if (span >= 6) plan.push({ type: 'plantTall', x: 1, w: 1 }, { type: 'plantTall', x: span - 2, w: 1 });
    if (span >= 12) {
      const q = Math.floor(span / 4);
      plan.push({ type: 'plant', x: q, w: 1 }, { type: 'waterCooler', x: span - 1 - q, w: 1 });
    }
    for (const it of plan) {
      const x = b.x + it.x;
      let ok = true;
      for (let k = 0; k < it.w; k++) if (grid.get(x + k, y0) !== TILE_FREE) ok = false;
      if (ok) block({ type: it.type, x, y: y0, w: it.w, h: 1, decor: true, variant: x * 7 + y0 });
    }
  }

  // The line at the owner's door (placeMe), now that everything else stands.
  if (meOffice) meOffice.queue = doorLine(grid, meOffice.door);

  // Stools: number each worker by parent to pick a stool.
  if (opts.entities) {
    const byParent = new Map();
    for (const e of opts.entities.values()) {
      if (!e.parentId) continue;
      const n = byParent.get(e.parentId) || 0;
      stoolIndex.set(e.id, n);
      byParent.set(e.parentId, n + 1);
    }
  }

  // Wander points: free corridor tiles.
  const wanderPoints = [];
  for (let ty = topY; ty < H - 1; ty++) {
    for (let tx = 1; tx < W - 1; tx++) {
      if (grid.get(tx, ty) !== TILE_FREE) continue;
      const inZone = zones.some((z) => z.kind !== 'lobby' && tx >= z.x && tx < z.x + z.w && ty >= z.y && ty < z.y + z.h);
      if (!inZone && rng() < 0.08) wanderPoints.push({ x: tx, y: ty });
    }
  }

  return {
    w: W,
    h: H,
    grid,
    zones,
    walls,
    windows,
    northWall,
    furniture,
    desks,
    stoolIndex,
    restSpots,
    wanderPoints,
    entrance,
    door,
    narrow,
    // With the owner's office, and a stretched building changing with the window's height (that
    // mark last: app.js strips it to tell a new height from a new office).
    signature: layoutSignature(teams, W, order) + (open ? '|open' : '') + (loose && standaloneAt === 'above' ? '|above' : '') + (meOffice ? '|me' : '') + (catBowl ? '|bowl' : '') + (H > baseH ? `|h${H}` : ''),
    style: open ? 'open' : 'rooms',
    me: meOffice, // the owner's office and the line at its door (placeMe), or null without opts.me
    order: roomBlocks.concat(areaBlocks).map((b) => b.key), // block keys as drawn (arrange.js): rooms, then project areas (not the conversations' fixed row)
    rowCount: rows.length,
    catHome, // the cat's bed in the lounge
    catBowl, // its bowl, a tile by the bed (null without opts.bowl)
    lounge: zones.find((z) => z.kind === 'lounge' && (z.theme === 'main' || z.theme === 'mixed')) || null, // the one with the cat and the tree
    lounges: zones.filter((z) => z.kind === 'lounge'),
    lobby, // always null now: kept for callers that check it
    baseH, // the height of what is in it (h is more when stretched to the window)
  };
}

/**
 * The line at the owner's door (buildLayout's placeMe; `door` { x, y }, its left tile): the first place
 * in front of the door's right half, facing it, then leftwards along that row, each facing the one
 * ahead, as far as the floor is free, `max` places at most. [{ x, y, facing }]
 */
export function doorLine(grid, door, max = ME_QUEUE_MAX) {
  const out = [];
  const y = door.y + 1;
  for (let x = door.x + 1; x >= 1 && out.length < max; x--) {
    if (grid.get(x, y) !== TILE_FREE) break;
    out.push({ x, y, facing: out.length ? 'right' : 'up' });
  }
  return out;
}

/**
 * Changes whenever a rebuild is needed: width, team set, team membership or the owner's order of
 * blocks (arrange.js). Member order follows urgency and recent activity, so it changes all the
 * time; seats are remembered per id, so only the set matters (a companion room's first member is
 * the companion and never moves).
 */
export function layoutSignature(teams, widthTiles, order = []) {
  const base = Math.floor(widthTiles) + '|' + teams.map((t) => `${t.id}:${t.overflow || 0}:${t.members.slice().sort().join(',')}`).join(';');
  return order && order.length ? base + '|o' + order.join(',') : base;
}
