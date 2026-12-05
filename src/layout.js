// Floor plan builder. Turns the team list into a tile map: companion rooms (enclosed, with a
// nameplate), open-plan project teams with desk rows, a shared lounge with activity stations,
// conversation / other-computer hot desks, corridors and one entrance. Output is plain data
// (zones, furniture, desks, rest spots, walkable grid) consumed by behavior.js and render.js.

import { TileGrid, TILE_BLOCKED, TILE_GOAL_ONLY, TILE_FREE } from './path.js';
import { hashStr, makeRng } from './util.js';

export const DESK_CELL_W = 4; // desk (2) + stool/aisle (2)
export const DESK_CELL_H = 4; // name-tag lane, desk row, seat row, aisle row
export const WALL_FACE = 2; // visible height of a north wall, in tiles

/** Lounge stations: footprint relative to the lounge origin, with the spots characters use. */
const LOUNGE_STATIONS_WIDE = [
  { type: 'teaBar', x: 1, y: 0, w: 3, h: 1, spots: [{ x: 1, y: 1, facing: 'up', activity: 'tea' }, { x: 3, y: 1, facing: 'up', activity: 'tea' }] },
  { type: 'vending', x: 5, y: 0, w: 1, h: 1, spots: [{ x: 5, y: 1, facing: 'up', activity: 'vending' }] },
  { type: 'bookshelf', x: 7, y: 0, w: 2, h: 1, spots: [{ x: 8, y: 1, facing: 'up', activity: 'books' }] },
  { type: 'arcade', x: 10, y: 0, w: 1, h: 1, spots: [{ x: 10, y: 1, facing: 'up', activity: 'arcade' }] },
  { type: 'plant', x: 12, y: 0, w: 1, h: 1, spots: [{ x: 13, y: 1, facing: 'left', activity: 'plants' }] },
  { type: 'puzzleTable', x: 2, y: 3, w: 2, h: 2, spots: [{ x: 1, y: 3, facing: 'right', activity: 'puzzle' }, { x: 4, y: 4, facing: 'left', activity: 'puzzle' }, { x: 2, y: 5, facing: 'up', activity: 'puzzle' }] },
  { type: 'beanBag', x: 7, y: 3, w: 1, h: 1, seat: true, spots: [{ x: 7, y: 3, facing: 'down', activity: 'nap' }] },
  { type: 'beanBag', x: 9, y: 3, w: 1, h: 1, seat: true, spots: [{ x: 9, y: 3, facing: 'down', activity: 'nap' }] },
  { type: 'yogaMat', x: 11, y: 4, w: 2, h: 1, seat: true, spots: [{ x: 11, y: 4, facing: 'down', activity: 'stretch' }] },
  { type: 'highTable', x: 7, y: 5, w: 1, h: 1, spots: [{ x: 6, y: 5, facing: 'right', activity: 'chat' }, { x: 8, y: 5, facing: 'left', activity: 'chat' }] },
];
export const LOUNGE_WIDE = { w: 14, h: 7 };

const LOUNGE_STATIONS_NARROW = [
  { type: 'teaBar', x: 1, y: 0, w: 3, h: 1, spots: [{ x: 1, y: 1, facing: 'up', activity: 'tea' }, { x: 3, y: 1, facing: 'up', activity: 'tea' }] },
  { type: 'bookshelf', x: 5, y: 0, w: 2, h: 1, spots: [{ x: 6, y: 1, facing: 'up', activity: 'books' }] },
  { type: 'arcade', x: 8, y: 0, w: 1, h: 1, spots: [{ x: 8, y: 1, facing: 'up', activity: 'arcade' }] },
  { type: 'beanBag', x: 1, y: 3, w: 1, h: 1, seat: true, spots: [{ x: 1, y: 3, facing: 'down', activity: 'nap' }] },
  { type: 'puzzleTable', x: 4, y: 3, w: 2, h: 2, spots: [{ x: 3, y: 3, facing: 'right', activity: 'puzzle' }, { x: 6, y: 4, facing: 'left', activity: 'puzzle' }] },
  { type: 'plant', x: 8, y: 3, w: 1, h: 1, spots: [{ x: 9, y: 3, facing: 'left', activity: 'plants' }] },
  { type: 'highTable', x: 2, y: 5, w: 1, h: 1, spots: [{ x: 1, y: 5, facing: 'right', activity: 'chat' }, { x: 3, y: 5, facing: 'left', activity: 'chat' }] },
];
export const LOUNGE_NARROW = { w: 10, h: 7 };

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
  const perRow = Math.max(1, Math.min(4, Math.floor((maxInnerW - 1) / DESK_CELL_W), n));
  const rows = Math.ceil(n / perRow);
  // Every desk row has a lane above it for the status marker and name tag of whoever sits there.
  return { team, slots, perRow, rows, w: 1 + perRow * DESK_CELL_W, h: 2 + rows * DESK_CELL_H, contentH: 2 + rows * DESK_CELL_H };
}

function companionRoomBlock(team, slots, maxInnerW, compact) {
  // slots[0] is the companion; the rest are delegated tasks at small desks.
  const extra = Math.max(0, slots.length - 1);
  const base = compact ? 5 : 7;
  const perRow = Math.max(1, Math.min(3, Math.floor((maxInnerW - 3) / DESK_CELL_W) || 1));
  const rows = extra ? Math.ceil(extra / perRow) : 0;
  const innerW = Math.max(base, extra ? Math.min(extra, perRow) * DESK_CELL_W + 1 : base);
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
  const W = Math.max(16, Math.floor(widthTiles));
  const narrow = W < 26; // sidebar widths: compact rooms, no outer margin
  // Narrow and middling windows (under 40 tiles): the lounge gets a row of its own right under
  // the rooms, and teams stack below it one per row, so a tall window fills up with real teams.
  const stacked = W < 40;
  const margin = narrow ? 0 : 1;
  const innerMax = W - 2 - 2 * margin; // inside outer walls
  const lounge = narrow ? LOUNGE_NARROW : LOUNGE_WIDE;
  const blocks = [];
  for (const team of teams) {
    const slots = assignSeats(seatMemory, team.id, team.members);
    if (team.kind === 'companion') blocks.push({ kind: 'room', ...companionRoomBlock(team, slots, innerMax, narrow) });
    else blocks.push({ kind: 'desks', ...deskTeamBlock(team, slots, innerMax) });
  }
  // Wide: the lounge follows the teams where people are working (so the desks where people wait
  // for you come first) and comes before projects where nobody is around (only empty desks).
  // Stacked (narrower) windows: right after the rooms.
  const firstQuiet = blocks.findIndex((b) => b.team && b.team.quietOnly);
  const firstTeam = blocks.findIndex((b) => b.kind !== 'room');
  const loungeAt = stacked ? firstTeam : firstQuiet;
  const loungeBlock = { kind: 'lounge', w: lounge.w, h: lounge.h };
  if (loungeAt < 0) blocks.push(loungeBlock);
  else blocks.splice(loungeAt, 0, loungeBlock);

  // Shelf-pack blocks into rows, left to right (stacked windows: rooms side by side, everything
  // else in a row of its own).
  const rows = [];
  let row = null;
  for (const b of blocks) {
    const bw = Math.min(b.w, innerMax);
    const solo = stacked && b.kind !== 'room';
    if (!row || row.solo || solo || row.used + (row.items.length ? 1 : 0) + bw > innerMax) {
      row = { items: [], used: 0, h: 0, solo };
      rows.push(row);
    }
    if (row.items.length) row.used += 1; // 1-tile gap between blocks
    b.x = row.used;
    row.used += bw;
    row.h = Math.max(row.h, b.h);
    row.items.push(b);
  }
  // Avoid a lonely last row: pull the previous row's last block down while it fits and evens out.
  const widthOf = (items) => items.reduce((n, b) => n + Math.min(b.w, innerMax), 0) + Math.max(0, items.length - 1);
  while (rows.length >= 2) {
    const last = rows[rows.length - 1];
    const prev = rows[rows.length - 2];
    if (prev.solo || last.solo || prev.items.length < 2 || last.items.length >= prev.items.length - 1) break;
    const mover = prev.items[prev.items.length - 1];
    if (mover.kind === 'room' || widthOf([mover, ...last.items]) > innerMax) break;
    prev.items.pop();
    last.items.unshift(mover);
  }
  for (const r of rows) {
    r.used = widthOf(r.items);
    r.h = Math.max(...r.items.map((b) => b.h));
  }

  // Place rows: outer wall face on top, corridor of 2 tiles between rows. Spare width is shared
  // out as wider gaps (up to 3 tiles each), and open zones (teams, lounge) stretch to the row
  // height so rows read as one band instead of scattered cards.
  // The building is as tall as what is in it: a window taller than that shows the page below
  // (no corridors stretched or lobby grown to fill it). By the door there is always just a short
  // entrance: one row with a plant either side of the door, then the open row in front of it.
  const topY = WALL_FACE + margin; // first floor row under the outer north wall
  const gapAdd = 0;
  const lobbyH = 1;
  let y = topY;
  for (const r of rows) {
    const spare = innerMax - r.used;
    const gaps = r.items.length - 1;
    const extraGap = gaps > 0 ? Math.min(3, Math.floor(spare / gaps)) : 0;
    const used = r.used + extraGap * gaps;
    let x = 1 + margin + Math.floor((innerMax - used) / 2);
    for (const b of r.items) {
      b.x = x;
      b.y = y;
      x += Math.min(b.w, innerMax) + 1 + extraGap;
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
  const restSpots = [];
  const walls = []; // wall rects for rendering {x,y,w,h,face:boolean}

  // Outer walls.
  grid.fillRect(0, 0, W, WALL_FACE, TILE_BLOCKED);
  walls.push({ x: 0, y: 0, w: W, h: WALL_FACE, face: true, outer: true });
  grid.fillRect(0, 0, 1, H, TILE_BLOCKED);
  grid.fillRect(W - 1, 0, 1, H, TILE_BLOCKED);
  grid.fillRect(0, H - 1, W, 1, TILE_BLOCKED);
  walls.push({ x: 0, y: WALL_FACE, w: 1, h: H - WALL_FACE, face: false, outer: true });
  walls.push({ x: W - 1, y: WALL_FACE, w: 1, h: H - WALL_FACE, face: false, outer: true });
  walls.push({ x: 0, y: H - 1, w: W, h: 1, face: false, outer: true, bottom: true });
  const entrance = { x: Math.floor(W / 2), y: H - 2 };
  const door = { x: entrance.x, y: H - 1 };
  grid.set(door.x, door.y, TILE_BLOCKED);

  // Windows on the outer north wall, evenly spaced (skipped behind rooms is fine; rooms have their own wall).
  const windows = [];
  for (let wx = 3; wx + 2 < W - 2; wx += 7) windows.push({ x: wx, y: 0, w: 3 });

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
    // Desk occupies (x, y) and (x+1, y); seat below the left tile; stools to the right.
    const facing = opts2.facing || 'up';
    if (facing === 'up') {
      block({ type: opts2.big ? 'bigDesk' : 'desk', x, y, w: 2, h: 1, teamId, owner: entityId, facing });
      const seat = { x, y: y + 1 };
      grid.set(seat.x, seat.y, TILE_GOAL_ONLY);
      furniture.push({ type: 'chair', x: seat.x, y: seat.y, w: 1, h: 1, walkable: true, facing, owner: entityId });
      const stools = [];
      for (let i = 0; i < 2; i++) {
        const s = { x: x + 2 + i, y: y + 1, facing: 'left' };
        if (grid.get(s.x, s.y) !== TILE_FREE) continue;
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
        if (grid.get(s.x, s.y) === TILE_FREE) stools.push(s);
      }
      desks.set(entityId, { teamId, seat, facing, desk: { x, y: y + 1, w: 2, h: 1 }, stools });
    }
  }

  function placeRoom(b) {
    const { team, x, y, w, h } = b;
    zones.push({ kind: 'room', teamId: team.id, team, x, y, w, h, inner: { x: x + 1, y: y + WALL_FACE, w: b.innerW, h: b.innerH } });
    // Walls: north face, west, east, south with a door gap.
    grid.fillRect(x, y, w, WALL_FACE, TILE_BLOCKED);
    walls.push({ x, y, w, h: WALL_FACE, face: true, teamId: team.id });
    grid.fillRect(x, y, 1, h, TILE_BLOCKED);
    grid.fillRect(x + w - 1, y, 1, h, TILE_BLOCKED);
    walls.push({ x, y: y + WALL_FACE, w: 1, h: h - WALL_FACE, face: false });
    walls.push({ x: x + w - 1, y: y + WALL_FACE, w: 1, h: h - WALL_FACE, face: false });
    const doorX = x + Math.floor(w / 2);
    for (let i = x; i < x + w; i++) if (i !== doorX) grid.set(i, y + h - 1, TILE_BLOCKED);
    walls.push({ x, y: y + h - 1, w: doorX - x, h: 1, face: false, bottom: true });
    walls.push({ x: doorX + 1, y: y + h - 1, w: x + w - doorX - 1, h: 1, face: false, bottom: true });
    furniture.push({ type: 'roomDoor', x: doorX, y: y + h - 1, w: 1, h: 1, walkable: true, teamId: team.id });
    furniture.push({ type: 'nameplate', x: doorX - 1, y: y + h - 1, w: 1, h: 1, walkable: true, teamId: team.id, text: team.title });
    const ix = x + 1;
    const iy = y + WALL_FACE;
    // Companion boss desk, facing the door, centred near the top.
    const cx = ix + Math.floor((b.innerW - 2) / 2);
    const companionId = b.slots[0];
    // Personal touches seeded by companion id (two different pieces), placed before the desk so
    // the specialist stools beside the companion only use free tiles.
    const r = makeRng(team.seed || 1);
    const decor = ['bookshelfSmall', 'plantTall', 'lamp', 'cabinet'];
    const first = Math.floor(r() * decor.length);
    const second = (first + 1 + Math.floor(r() * (decor.length - 1))) % decor.length;
    const bottom = iy + (b.compact ? 2 : 3); // last floor row above the delegated desks
    // Compact cubicles keep the left column open so the stool beside the buddy stays reachable.
    block({ type: decor[first], x: b.compact ? ix + b.innerW - 1 : ix, y: bottom, w: 1, h: 1, teamId: team.id, variant: team.seed });
    if (!b.compact) block({ type: decor[second], x: ix + b.innerW - 1, y: bottom, w: 1, h: 1, teamId: team.id, variant: team.seed + 1 });
    if (companionId) addDesk(companionId, team.id, cx, iy, { facing: 'down', big: true });
    if (!b.compact) furniture.push({ type: 'rug', x: cx - 1, y: iy + 2, w: 4, h: 2, walkable: true, teamId: team.id, variant: team.seed % 4 });
    furniture.push({ type: 'wallArt', x: x + w - 3, y, w: 1, h: WALL_FACE, walkable: true, teamId: team.id, variant: team.seed % 5 });
    // Delegated tasks: small desks below.
    for (let i = 1; i < b.slots.length; i++) {
      const k = i - 1;
      const col = k % b.perRow;
      const rr = Math.floor(k / b.perRow);
      const dx = ix + 1 + col * DESK_CELL_W;
      const dy = iy + (b.compact ? 3 : 4) + 1 + rr * DESK_CELL_H;
      if (b.slots[i]) addDesk(b.slots[i], team.id, dx, dy, { facing: 'up' });
      else block({ type: 'desk', x: dx, y: dy, w: 2, h: 1, teamId: team.id, owner: null, facing: 'up' });
    }
  }

  function placeDeskTeam(b) {
    const { team, x, y, w, h } = b;
    zones.push({ kind: team.kind === 'project' ? 'team' : team.kind, teamId: team.id, team, x, y, w, h, overflow: team.overflow || 0 });
    furniture.push({ type: 'carpet', x, y, w, h, walkable: true, teamId: team.id, variant: team.kind === 'project' ? (team.seed % 5) : team.kind === 'remote' ? 5 : 6 });
    if (w >= 9) block({ type: team.kind === 'project' ? 'plant' : 'plantTall', x: x + w - 1, y, w: 1, h: 1, teamId: team.id, variant: team.seed });
    b.slots.forEach((id, i) => {
      const col = i % b.perRow;
      const rr = Math.floor(i / b.perRow);
      const dx = x + 1 + col * DESK_CELL_W;
      const dy = y + 3 + rr * DESK_CELL_H;
      if (id) addDesk(id, team.id, dx, dy, { facing: 'up' });
      else block({ type: 'desk', x: dx, y: dy, w: 2, h: 1, teamId: team.id, owner: null, facing: 'up' });
    });
  }

  function placeLounge(b) {
    const { x, y } = b;
    zones.push({ kind: 'lounge', x, y, w: b.w, h: b.h });
    furniture.push({ type: 'loungeFloor', x, y, w: b.w, h: b.h, walkable: true });
    const stations = narrow ? LOUNGE_STATIONS_NARROW : LOUNGE_STATIONS_WIDE;
    stations.forEach((s, si) => {
      const f = { type: s.type, x: x + s.x, y: y + s.y, w: s.w, h: s.h, seat: Boolean(s.seat), station: si };
      block(f);
      s.spots.forEach((p, pi) => {
        const spot = { id: `rest:${si}:${pi}`, x: x + p.x, y: y + p.y, facing: p.facing, activity: p.activity, station: si };
        if (grid.get(spot.x, spot.y) === TILE_FREE) grid.set(spot.x, spot.y, TILE_GOAL_ONLY);
        restSpots.push(spot);
      });
    });
  }

  // The entrance: a plant either side of the door, one row in from the open row in front of it.
  const lobby = null;
  for (const side of [-1, 1]) {
    const px = entrance.x + side * 2;
    const py = H - 3;
    if (px < 2 || px > W - 3 || grid.get(px, py) !== TILE_FREE) continue;
    if (furniture.some((f) => f.type === 'roomDoor' && f.x === px && f.y === py - 1)) continue; // keep a room's way out
    block({ type: 'plant', x: px, y: py, w: 1, h: 1, decor: true, entrancePlant: true, variant: px * 7 + py });
  }

  // Fill the slack under shorter blocks with a small decor strip so rows read as one band.
  for (const b of blocks) {
    if (!b.slack || b.slack < 2 || b.kind === 'room') continue;
    const y0 = b.y + b.h + Math.floor((b.slack - 1) / 2);
    const items = ['plantTall', 'whiteboard', 'plant', 'waterCooler', 'plantTall'];
    const span = Math.min(b.w, innerMax);
    const step = Math.max(2, Math.floor(span / items.length));
    let i = 0;
    for (let x = b.x + 1; x < b.x + span - 1 && i < items.length; x += step, i++) {
      const type = items[i];
      const w = type === 'whiteboard' ? 2 : 1;
      if (x + w > b.x + span) break;
      let ok = true;
      for (let k = 0; k < w; k++) if (grid.get(x + k, y0) !== TILE_FREE) ok = false;
      if (!ok) continue;
      block({ type, x, y: y0, w, h: 1, decor: true, variant: x * 7 + y0 });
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
    signature: layoutSignature(teams, W),
    lobby, // always null now: kept for callers that check it
    baseH, // the height (the floor plan depends only on the teams and the width)
  };
}

/** Bottom row (tiles) of everything where people are or can be: all but empty-desk projects. */
export function activeBottom(layout) {
  let bottom = 0;
  for (const z of layout.zones) {
    if (z.kind === 'lobby' || (z.team && z.team.quietOnly)) continue;
    bottom = Math.max(bottom, z.y + z.h);
  }
  return bottom;
}

/**
 * Wide windows: the biggest scale (from `scales`, largest first) at which the first screen
 * (`ch` CSS px tall) shows everything but the empty-desk projects; failing that, the smallest
 * scale whose tiles are still at least 24 CSS px (as big as in the sidebar). Only scales that
 * keep the wide arrangement (26+ tiles across) count. `trialAt(widthTiles)` builds a layout;
 * `tile` is art px per tile. Returns { scale, widthTiles } or null.
 */
export function chooseWideScale(scales, cw, ch, trialAt, tile = 24) {
  let fallback = null;
  for (const s of scales) {
    if (tile * s < 24 - 1e-9) continue;
    const w = Math.floor(cw / (tile * s));
    if (w < 26) continue;
    fallback = { scale: s, widthTiles: w };
    if (activeBottom(trialAt(w)) * tile * s <= ch) return fallback;
  }
  return fallback;
}

/**
 * Changes whenever a rebuild is needed: width, team set or team membership. Member order follows
 * urgency and recent activity, so it changes all the time; seats are remembered per id, so only
 * the set matters (a companion room's first member is the companion and never moves).
 */
export function layoutSignature(teams, widthTiles) {
  return Math.floor(widthTiles) + '|' + teams.map((t) => `${t.id}:${t.overflow || 0}:${t.members.slice().sort().join(',')}`).join(';');
}
