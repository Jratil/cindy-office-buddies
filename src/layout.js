// Floor plan builder. Turns the team list into a tile map: companion rooms (enclosed, with a
// nameplate), open-plan project teams with desk rows, a shared lounge with activity stations,
// conversation / other-computer hot desks, corridors and one entrance. Output is plain data
// (zones, furniture, desks, rest spots, walkable grid) consumed by behavior.js and render.js.

import { TileGrid, TILE_BLOCKED, TILE_GOAL_ONLY, TILE_FREE } from './path.js';
import { hashStr, makeRng } from './util.js';
import { blockKey, mergeOrder } from './arrange.js';

export const DESK_CELL_W = 4; // desk (2) + stool/aisle (2)
export const DESK_CELL_H = 4; // name-tag lane, desk row, seat row, aisle row
export const WALL_FACE = 2; // visible height of a room's north wall, in tiles (plaque, the buddy's head and marker)
// The building's outer north wall: no windows any more (owner, 2026-12-07: "把办公室的窗户去了吧"),
// so it is a thin strip (the wall's top edge, and the garland in December) and everything moves up.
export const OUTER_WALL = 1;

// The lounge (owner's layout, 2026-12-07): one band across the whole building between the buddies'
// rooms and the project areas. Its furniture comes in pieces that are added while there is room,
// so a wider window gets a longer lounge with more to do. The band has its own back wall (rows 0–1)
// with its own wallpaper, so the middle tier reads apart from the rooms above and the open-plan
// project areas below. Wall pieces stand against it (row 2) and are used from the row in front
// (row 3); a walkway runs along row 4; floor pieces sit in rows 5–6; row 7 is a walkway again.
export const LOUNGE_H = 8;
export const LOUNGE_WALL = 2;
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

// Wide windows (owner, 2026-12-07: "平台太宽的话休息区可以分为两块甚至 3 块"): instead of one very
// long band, the lounge tier holds two or three lounges side by side, each with its own wall and
// its own feel. The main lounge (fireplace, sofa, the cat, the Christmas tree) is always there;
// the games corner and the tea room join it as the window widens.
const LOUNGE_SPLIT2 = 34; // inside width (tiles) from which the tier holds two lounges
const LOUNGE_SPLIT3 = 60; // … and three
export const LOUNGE_MAX_W = 32; // a lounge never gets wider than this; extra room goes to the gaps
const wallPiece = (type) => WALL_FIRST.concat(WALL_MORE).find((p) => p.type === type);
const floorPiece = (name) => FLOOR_FIRST.find((p) => p.name === name);
const LOUNGE_THEMES = {
  // One lounge (narrow windows): a bit of everything, the favourites first.
  mixed: { wall: [WALL_FIRST, WALL_MORE], floor: [FLOOR_FIRST, FLOOR_MORE], tree: true },
  main: {
    wall: [['coffeeBar', 'fireplace', 'bookshelf', 'recordPlayer', 'plantTall', 'teaBar'].map(wallPiece), WALL_MORE],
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
export function loungeStations(w, theme = 'mixed') {
  const th = LOUNGE_THEMES[theme] || LOUNGE_THEMES.mixed;
  const inner = w - 2; // a free column at each end to walk around
  const stations = [];
  const wall = fillRow(inner, th.wall[0], th.wall[1]);
  for (const { p, x } of spread(wall.pieces, inner, wall.used)) {
    stations.push({ type: p.type, x: 1 + x, y: LOUNGE_WALL, w: p.w, h: 1, spots: p.spots.map((s) => ({ ...s, x: 1 + x + s.x })) });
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

function deskTeamBlock(team, slots, maxInnerW) {
  const n = Math.max(1, slots.length);
  const perRow = Math.max(1, Math.min(4, Math.floor((maxInnerW - 2) / DESK_CELL_W), n));
  const rows = Math.ceil(n / perRow);
  // Every desk row has a lane above it for the status marker and name tag of whoever sits there.
  // Two free tiles either side of the desks (the right ones are the last desk's stools), so the
  // desks sit in the middle of the carpet: an even width, 4 tiles per desk + 2.
  return { team, slots, perRow, rows, w: 2 + perRow * DESK_CELL_W, h: 2 + rows * DESK_CELL_H, contentH: 2 + rows * DESK_CELL_H };
}

function companionRoomBlock(team, slots, maxInnerW, compact) {
  // slots[0] is the companion; the rest are delegated tasks at small desks.
  const extra = Math.max(0, slots.length - 1);
  const base = compact ? COMPACT_INNER : ROOMY_INNER;
  const perRow = Math.max(1, Math.min(3, Math.floor((maxInnerW - 2) / DESK_CELL_W) || 1));
  const rows = extra ? Math.ceil(extra / perRow) : 0;
  // Inside widths are even (4, 6, 8, …) so the buddy's desk and the delegated desks are centred.
  const innerW = Math.max(base, extra ? Math.min(extra, perRow) * DESK_CELL_W : base);
  const innerH = (compact ? 3 : 4) + rows * DESK_CELL_H;
  // Room rectangle includes walls: 1 left, 1 right, WALL_FACE top, 1 bottom.
  return { team, slots, perRow, rows, innerW, innerH, compact, w: innerW + 2, h: innerH + WALL_FACE + 1 };
}

/**
 * Build the floor plan.
 * @param teams model teams (ordered)
 * @param widthTiles available width in tiles (the canvas width / tile / scale)
 * @param seatMemory Map teamId → seat slot array, mutated to keep seats stable
 */
export function buildLayout(teams, widthTiles, seatMemory = new Map(), opts = {}) {
  // An even number of tiles across (pickScale already asks for one): blocks are even too, so each
  // row can be centred exactly, with no half-tile offset.
  const W0 = Math.max(16, Math.floor(widthTiles));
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
    if (team.kind === 'companion') blocks.push({ kind: 'room', key, ...companionRoomBlock(team, slots, packW, true) });
    else blocks.push({ kind: 'desks', key, ...deskTeamBlock(team, slots, packW) });
  }
  // Three tiers (owner's layout, 2026-12-07): the buddies' rooms on top, the lounge across the
  // whole building in the middle, project areas (and conversations, other computers) below. The
  // owner's saved order applies within each tier; the lounge is fixed.
  const order = mergeOrder(blocks.map((b) => b.key), opts.order);
  const rank = new Map(order.map((k, i) => [k, i]));
  blocks.sort((a, b) => (rank.get(a.key) ?? 1e9) - (rank.get(b.key) ?? 1e9));
  const roomBlocks = blocks.filter((b) => b.kind === 'room');
  const teamBlocks = blocks.filter((b) => b.kind !== 'room');

  // Shelf-pack each tier into rows, left to right, in order: a block goes into the current row
  // when it fits there, else it starts the next row.
  const widthOf = (items, cap) => items.reduce((n, b) => n + Math.min(b.w, cap), 0) + Math.max(0, items.length - 1);
  const pack = (list) => {
    const out = [];
    let row = null;
    for (const b of list) {
      const bw = Math.min(b.w, packW);
      if (!row || row.used + (row.items.length ? 1 : 0) + bw > packW) {
        row = { items: [], used: 0, h: 0 };
        out.push(row);
      }
      if (row.items.length) row.used += 1; // 1-tile gap between blocks
      row.used += bw;
      row.items.push(b);
    }
    return out;
  };
  const roomRows = pack(roomBlocks);
  const teamRows = pack(teamBlocks);
  // Room rows share the rooms out evenly (five rooms in two rows: 3 + 2, not 4 + 1), so no room
  // is left on its own and every row can spend its spare width alike. Same rows, same order.
  if (roomRows.length >= 2) {
    const items = roomRows.flatMap((r) => r.items);
    const base = Math.floor(items.length / roomRows.length);
    const extra = items.length % roomRows.length;
    const split = [];
    let at = 0;
    for (let n = 0; n < roomRows.length; n++) {
      const c = base + (n < extra ? 1 : 0);
      split.push(items.slice(at, at + c));
      at += c;
    }
    if (split.every((list) => list.length && widthOf(list, packW) <= packW)) roomRows.forEach((r, n) => (r.items = split[n]));
  }
  // Project rows avoid a lonely last row: pull the previous row's last block down while it fits
  // and evens out.
  while (teamRows.length >= 2) {
    const last = teamRows[teamRows.length - 1];
    const prev = teamRows[teamRows.length - 2];
    if (prev.items.length < 2 || last.items.length >= prev.items.length - 1) break;
    const mover = prev.items[prev.items.length - 1];
    if (widthOf([mover, ...last.items], packW) > packW) break;
    prev.items.pop();
    last.items.unshift(mover);
  }
  // Spare width, row by row: roomier rooms (all rooms of a row or none, so a row reads as one
  // style), and a corridor along the outer walls when every row still fits with it. None of this
  // changes which block is in which row. The lounge always takes the whole width inside.
  const roomCost = (b) => Math.max(0, ROOMY_INNER - b.innerW);
  const wantOf = (r) => widthOf(r.items, packW) + r.items.reduce((n, b) => n + (b.kind === 'room' ? roomCost(b) : 0), 0);
  const margin = !narrow && roomRows.concat(teamRows).every((r) => wantOf(r) <= W - 4) ? 1 : 0;
  const innerMax = W - 2 - 2 * margin; // inside outer walls
  for (const r of roomRows) {
    const spare = innerMax - widthOf(r.items, innerMax);
    // Sidebar widths keep compact rooms (as before), so the lounge and projects are not pushed down.
    const rooms = narrow ? [] : r.items;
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
  const loungeBlocks = split.themes.map((theme) => ({ kind: 'lounge', key: null, theme, w: split.w, h: LOUNGE_H }));
  blocks.push(...loungeBlocks);
  const rows = [...roomRows, { items: loungeBlocks, used: 0, h: LOUNGE_H, lounge: true }, ...teamRows];
  for (const r of rows) {
    r.used = widthOf(r.items, innerMax);
    r.h = Math.max(...r.items.map((b) => b.h));
  }

  // Place rows: outer wall face on top, corridor of 2 tiles between rows. Spare width is shared
  // out as wider gaps (up to 3 tiles each), and open zones (teams, lounge) stretch to the row
  // height so rows read as one band instead of scattered cards.
  // The building is as tall as what is in it: a window taller than that shows the page below
  // (no corridors stretched or lobby grown to fill it). By the door there is always just a short
  // entrance: one row with a plant either side of the door, then the open row in front of it.
  // An open area (a project, the lounge, …) in the first row needs a floor tile above it for its
  // name chip, which would otherwise sit on the outer wall.
  const chipRoom = rows.length && rows[0].items.some((b) => b.kind !== 'room') ? 1 : 0;
  const topY = OUTER_WALL + Math.max(margin, chipRoom); // first floor row under the outer north wall
  const gapAdd = 0;
  const lobbyH = 1;
  let y = topY;
  for (const r of rows) {
    const spare = innerMax - r.used;
    const gaps = r.items.length - 1;
    const extraGap = gaps > 0 ? Math.min(3, Math.floor(spare / gaps)) : 0;
    let used = r.used + extraGap * gaps;
    // Blocks and the building are even, so only an odd number of gaps can leave one tile over;
    // it goes to the middle gap, which keeps the row centred and symmetric.
    const midGap = (innerMax - used) % 2 && gaps % 2 ? (gaps - 1) / 2 : -1;
    if (midGap >= 0) used += 1;
    let x = 1 + margin + Math.floor((innerMax - used) / 2);
    for (const [i, b] of r.items.entries()) {
      b.x = x;
      b.y = y;
      x += Math.min(b.w, innerMax) + 1 + extraGap + (i === midGap ? 1 : 0);
      b.slack = r.h - b.h; // free tiles under the block, filled with decor later
      if (b.kind === 'room' && b.h < r.h) {
        b.innerH += r.h - b.h; // rooms in a row share one height
        b.h = r.h;
        b.slack = 0;
      }
    }
    r.y = y;
    y += r.h + 2 + gapAdd;
  }
  const lastBottom = y - 2 - gapAdd; // first row under the last band
  const H = lastBottom + margin + lobbyH + 2; // + margin + entrance plants + entrance row + bottom wall
  const baseH = H;
  const grid = new TileGrid(W, H);
  const furniture = [];
  const zones = [];
  const desks = new Map();
  const stoolIndex = new Map();
  const stoolTaken = new Set(); // "x,y" of stools already given to a desk
  let catHome = null; // the cat's bed in the lounge (placeLounge)
  const restSpots = [];
  const walls = []; // wall rects for rendering {x,y,w,h,face:boolean}

  // Outer walls.
  grid.fillRect(0, 0, W, OUTER_WALL, TILE_BLOCKED);
  walls.push({ x: 0, y: 0, w: W, h: OUTER_WALL, face: true, outer: true });
  grid.fillRect(0, 0, 1, H, TILE_BLOCKED);
  grid.fillRect(W - 1, 0, 1, H, TILE_BLOCKED);
  grid.fillRect(0, H - 1, W, 1, TILE_BLOCKED);
  walls.push({ x: 0, y: OUTER_WALL, w: 1, h: H - OUTER_WALL, face: false, outer: true });
  walls.push({ x: W - 1, y: OUTER_WALL, w: 1, h: H - OUTER_WALL, face: false, outer: true });
  walls.push({ x: 0, y: H - 1, w: W, h: 1, face: false, outer: true, bottom: true });
  // The front door: two tiles in the middle of the (even) south wall.
  const door = { x: W / 2 - 1, y: H - 1, w: 2 };
  const entrance = { x: W / 2, y: H - 2 };
  grid.set(door.x, door.y, TILE_BLOCKED);
  grid.set(door.x + 1, door.y, TILE_BLOCKED);

  // Windows on the outer north wall, evenly spaced and centred as a group (a window may start on a
  // half tile; they are only painted). Skipped behind rooms is fine; rooms have their own wall.
  const windows = []; // none any more (owner, 2026-12-07); kept so older callers still find a list

  const rng = makeRng(hashStr('layout:' + teams.map((t) => t.id).join('|')));

  for (const b of blocks) {
    if (b.kind === 'room') placeRoom(b);
    else if (b.kind === 'desks') placeDeskTeam(b);
    else placeLounge(b);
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
      block({ type: opts2.big ? 'bigDesk' : 'desk', x, y, w: 2, h: 1, teamId, owner: entityId, facing });
      const seat = { x, y: y + 1 };
      grid.set(seat.x, seat.y, TILE_GOAL_ONLY);
      furniture.push({ type: 'chair', x: seat.x, y: seat.y, w: 1, h: 1, walkable: true, facing, owner: entityId });
      const stools = [];
      for (const s of [{ x: x + 2, y: y + 1, facing: 'left' }, { x: x + 3, y: y + 1, facing: 'left' }, { x: x - 1, y: y + 1, facing: 'right' }]) {
        if (stools.length >= 2 || grid.get(s.x, s.y) !== TILE_FREE || stoolTaken.has(`${s.x},${s.y}`)) continue;
        stoolTaken.add(`${s.x},${s.y}`);
        stools.push(s);
      }
      desks.set(entityId, { teamId, seat, facing, desk: { x, y, w: 2, h: 1 }, stools });
    } else {
      // Facing down: seat above the desk (companion "boss desk").
      const seat = { x, y };
      grid.set(seat.x, seat.y, TILE_GOAL_ONLY);
      furniture.push({ type: 'chair', x: seat.x, y: seat.y, w: 1, h: 1, walkable: true, facing, owner: entityId });
      block({ type: opts2.big ? 'bigDesk' : 'desk', x, y: y + 1, w: 2, h: 1, teamId, owner: entityId, facing });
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
    zones.push({ kind: 'room', key: b.key, tier: 'rooms', teamId: team.id, team, x, y, w, h, inner: { x: x + 1, y: y + WALL_FACE, w: b.innerW, h: b.innerH } });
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
    const ix = x + 1;
    const iy = y + WALL_FACE;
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
    if (b.compact) {
      // Compact cubicle: the one personal piece stands in the bottom-left corner, clear of the
      // window and the name plaque on the wall; the right-hand column is the way to the buddy's
      // stool (one stool, on the right).
      block({ type: decor[first], x: ix, y: iy + 2, w: 1, h: 1, teamId: team.id, variant: team.seed });
    } else {
      block({ type: decor[first], x: ix, y: bottom, w: 1, h: 1, teamId: team.id, variant: team.seed });
      block({ type: decor[second], x: ix + b.innerW - 1, y: bottom, w: 1, h: 1, teamId: team.id, variant: team.seed + 1 });
    }
    if (companionId) addDesk(companionId, team.id, cx, iy, { facing: 'down', big: true, rightStoolOnly: b.compact });
    if (!b.compact) furniture.push({ type: 'rug', x: ix + (b.innerW - 4) / 2, y: iy + 2, w: 4, h: 2, walkable: true, teamId: team.id, variant: team.seed % 4 });
    furniture.push({ type: 'wallArt', x: x + w - 3, y, w: 1, h: WALL_FACE, walkable: true, teamId: team.id, variant: team.seed % 5 });
    // Delegated tasks: small desks below, the grid of desks centred in the room.
    const cols = Math.min(Math.max(1, b.slots.length - 1), b.perRow);
    const left = ix + (b.innerW - (cols * DESK_CELL_W - 2)) / 2;
    for (let i = 1; i < b.slots.length; i++) {
      const k = i - 1;
      const col = k % b.perRow;
      const rr = Math.floor(k / b.perRow);
      const dx = left + col * DESK_CELL_W;
      const dy = iy + (b.compact ? 3 : 4) + 1 + rr * DESK_CELL_H;
      if (b.slots[i]) addDesk(b.slots[i], team.id, dx, dy, { facing: 'up' });
      else block({ type: 'desk', x: dx, y: dy, w: 2, h: 1, teamId: team.id, owner: null, facing: 'up' });
    }
  }

  function placeDeskTeam(b) {
    const { team, x, y, w, h } = b;
    zones.push({ kind: team.kind === 'project' ? 'team' : team.kind, key: b.key, tier: 'teams', teamId: team.id, team, x, y, w, h, overflow: team.overflow || 0 });
    furniture.push({ type: 'carpet', x, y, w, h, walkable: true, teamId: team.id, variant: team.kind === 'project' ? (team.seed % 5) : team.kind === 'remote' ? 5 : 6 });
    // Two potted trees in the top corners of every work area, small ones too (owner, 2026-12-07:
    // "平常时加两颗树之类的，圣诞时就换成圣诞树"). The top row is free (the desks' name tags float
    // over the rows below it); the trees are short enough to stay under the area's name chip.
    for (const tx of [x, x + w - 1]) block({ type: 'pottedTree', x: tx, y, w: 1, h: 1, teamId: team.id, variant: team.seed + tx, corner: true });
    b.slots.forEach((id, i) => {
      const col = i % b.perRow;
      const rr = Math.floor(i / b.perRow);
      const dx = x + 2 + col * DESK_CELL_W; // two free tiles either side of the desks
      const dy = y + 3 + rr * DESK_CELL_H;
      if (id) addDesk(id, team.id, dx, dy, { facing: 'up' });
      else block({ type: 'desk', x: dx, y: dy, w: 2, h: 1, teamId: team.id, owner: null, facing: 'up' });
    });
  }

  function placeLounge(b) {
    const { x, y } = b;
    // Fixed in the middle tier: no key, so it cannot be dragged (arrange.js).
    zones.push({ kind: 'lounge', key: null, tier: 'lounge', theme: b.theme || 'mixed', x, y, w: b.w, h: b.h });
    // Its own back wall, drawn with the lounge's wallpaper (render.js). The end columns stay open:
    // in narrow windows the lounge runs from outer wall to outer wall, and people still have to
    // get past it to the rooms above.
    walls.push({ x: x + 1, y, w: b.w - 2, h: LOUNGE_WALL, face: true, lounge: true });
    grid.fillRect(x + 1, y, b.w - 2, LOUNGE_WALL, TILE_BLOCKED);
    furniture.push({ type: 'loungeFloor', x, y: y + LOUNGE_WALL, w: b.w, h: b.h - LOUNGE_WALL, walkable: true });
    const plan = loungeStations(b.w, b.theme);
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

  // The entrance: a plant either side of the door, one row in from the open row in front of it.
  const lobby = null;
  for (const side of [-1, 1]) {
    const px = side < 0 ? door.x - 2 : door.x + door.w + 1;
    const py = H - 3;
    if (px < 2 || px > W - 3 || grid.get(px, py) !== TILE_FREE) continue;
    if (furniture.some((f) => f.type === 'roomDoor' && f.x === px && f.y === py - 1)) continue; // keep a room's way out
    block({ type: 'plant', x: px, y: py, w: 1, h: 1, decor: true, entrancePlant: true, variant: px * 7 + py });
  }

  // Fill the slack under shorter blocks with a small decor strip so rows read as one band. The
  // strip mirrors around the middle of the block: tall plants at the ends, a whiteboard in the
  // middle, a plant and a water cooler between them on wide blocks.
  for (const b of blocks) {
    if (!b.slack || b.slack < 2 || b.kind === 'room') continue;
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
    furniture,
    desks,
    stoolIndex,
    restSpots,
    wanderPoints,
    entrance,
    door,
    narrow,
    signature: layoutSignature(teams, W, order),
    order: roomBlocks.concat(teamBlocks).map((b) => b.key), // block keys as drawn (arrange.js): rooms, then project areas
    rowCount: rows.length,
    catHome, // the cat's bed in the lounge
    lounge: zones.find((z) => z.kind === 'lounge' && (z.theme === 'main' || z.theme === 'mixed')) || null, // the one with the cat and the tree
    lounges: zones.filter((z) => z.kind === 'lounge'),
    lobby, // always null now: kept for callers that check it
    baseH, // the height (the floor plan depends only on the teams and the width)
  };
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
