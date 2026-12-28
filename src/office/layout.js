// Floor plan builder: turns the team list into a tile map, plain data for office/behavior.js and office/render.js (zones, furniture, desks,
// rest spots, walkable grid). 'future' is the open plan with the work on one side and the breaks on the other (office/openplan.js); 'classic'
// the one before it, one floor with the lounges on rugs (office/classicplan.js); 'rooms' has a walled room for each buddy.

import { TileGrid, TILE_BLOCKED, TILE_GOAL_ONLY, TILE_FREE, within } from './path.js';
import { hashStr, makeRng } from '../shared/util.js';
import { blockKey, mergeOrder } from './arrange.js';
import { placeCorner, placeSportsRoom, placeFrontGarden, placeDock, cornersMark, GARDEN_YARD_H } from './corners.js';
import { SHARED_PLACE_W, SHARED_TOP, DESK_CELL_H } from './grid.js';
import { LOUNGE_WALL, LOUNGE_OPEN_SHIFT, SUMMARY_BOARD, loungeStations, livingRoom, extraLounges, extrasMark, extrasHeight } from './lounge.js';
import { assignSeats, openBuddy, frontDesks, placesOf, BUDDY_H } from './benches.js';
import { openWidth, openPlan, openArea, BOARD_GAP, ME_W } from './openplan.js';
import { classicWidth, classicPlan } from './classicplan.js';
import { roomsWidth, roomsPlan, buddyRoom, deskArea, DESK_CELL_W, WALL_FACE } from './roomsplan.js';

// The building's outer north wall in the rooms style: a thin strip, without windows.
export const OUTER_WALL = 1;
// Open plan: a row of big windows fills it.
export const NORTH_WALL_OPEN = 4;
// The north wall is glass in bays of about this many tiles, which share the width evenly.
const WINDOW_W = 8;
export const ME_QUEUE_MAX = 8; // places in the line at the owner's door; anyone after that waits at their own desk

/** How big the office is drawn, kept in /kv as `size` (office/render.js pickScale). Null for anything else. */
export const OFFICE_SIZES = Object.freeze(['small', 'normal', 'large']);
export const officeSizeId = (v) => (OFFICE_SIZES.includes(v) ? v : null);

/** The office's layout from a stored value: 'classic' when that is what the owner picked, else the new one. */
export function officeStyle(x) {
  return x === 'classic' ? 'classic' : 'future';
}

/**
 * Build the floor plan.
 * @param teams model teams (ordered)
 * @param widthTiles available width in tiles
 * @param seatMemory Map teamId → seat slot array, mutated to keep seats stable
 * @param opts style ('future' | 'classic' | 'rooms'), order (saved block keys), standaloneAt ('above', else below), loungeAt, sportsAt,
 * me (with the owner's office), meet (with the meeting room), corners (all of them, or the names of those there are), bowl (with the cat's
 * bowl), minHeight (the window's height in tiles: a shorter office is stretched down to it), season (of the garden,
 * office/seasons/weather.js), floor and deskFloor (office/openplan.js OFFICE_FLOORS)
 */
export function buildLayout(teams, widthTiles, seatMemory = new Map(), opts = {}) {
  const rooms = opts.style === 'rooms';
  const classic = opts.style === 'classic';
  const open = !rooms;
  const future = open && !classic;
  // Three tiers: the buddies, the lounge, the project areas (and other computers). The saved order applies within each tier. The standalone
  // conversations have a row of their own, below the project areas or above them: the setting's place, not the order's (fixed).
  const order = mergeOrder(teams.map(blockKey), opts.order);
  const rank = new Map(order.map((k, i) => [k, i]));
  const sorted = teams.map((team) => ({ team, key: blockKey(team), kind: team.kind === 'companion' ? 'room' : 'desks' })).sort((a, b) => (rank.get(a.key) ?? 1e9) - (rank.get(b.key) ?? 1e9));
  const parts = {
    buddies: sorted.filter((b) => b.kind === 'room'),
    orca: sorted.find((b) => b.team.kind === 'orca') || null,
    areas: sorted.filter((b) => b.kind !== 'room' && b.team.kind !== 'standalone' && b.team.kind !== 'orca'),
    loose: sorted.find((b) => b.team.kind === 'standalone') || null,
  };
  if (parts.loose) parts.loose.fixed = true;
  if (parts.orca) parts.orca.fixed = true;
  const W = future ? openWidth(widthTiles, parts, opts) : classic ? classicWidth(widthTiles, parts, opts) : roomsWidth(widthTiles);
  for (const b of sorted) {
    const slots = assignSeats(seatMemory, b.team.id, b.team.members);
    if (open) Object.assign(b, b.kind === 'room' ? openBuddy(slots) : openArea(slots));
    else Object.assign(b, b.kind === 'room' ? buddyRoom(slots, W - 2) : deskArea(slots, W - 2));
  }
  const northWall = open ? NORTH_WALL_OPEN : OUTER_WALL;
  const plan = (future ? openPlan : classic ? classicPlan : roomsPlan)(W, northWall, parts, opts, seatMemory);
  const { me, meet: meetBlock = null, low, inner } = plan;
  const blocks = future ? sorted : sorted.concat(plan.lounges.map((z) => ({ ...z, kind: 'lounge', key: null })));
  // Down to the last band, + margin + entrance plants + entrance row + south wall; under a lounge by the door two rows more: whoever brings
  // the tea stops in the first and leaves along the second. The building is at least as tall as the window: the rows over become open floor
  // above the entrance. In the open plan the garden is under the building, and it alone grows with the window.
  const least = Math.floor(Number(opts.minHeight) || 0);
  const baseIndoorH = future ? plan.south + 1 : plan.end + plan.margin + 3 + (plan.last ? 2 : 0);
  const indoorH = future ? baseIndoorH : Math.max(baseIndoorH, least);
  const baseH = baseIndoorH + (future && plan.yard ? GARDEN_YARD_H : 0);
  const H = Math.max(baseH, least);
  const southWallY = indoorH - 1;
  const grid = new TileGrid(W, H);
  const furniture = [];
  const zones = [];
  const desks = new Map();
  const stoolTaken = new Set(); // "x,y" of stools already given to a desk
  const recentAmenities = []; // classic layout: the last kinds put in project areas (placeAmenities)
  let catHome = null; // the cat's bed in the lounge (placeLounge)
  let bowlAt = null; // and where its bowl stands from there, in the open plan (placeLivingRoom)
  const restSpots = [];
  const walls = []; // wall rects for rendering {x,y,w,h,face:boolean}

  grid.fillRect(0, 0, W, northWall, TILE_BLOCKED);
  walls.push({ x: 0, y: 0, w: W, h: northWall, face: true });
  grid.fillRect(0, 0, 1, indoorH, TILE_BLOCKED);
  grid.fillRect(W - 1, 0, 1, indoorH, TILE_BLOCKED);
  grid.fillRect(0, southWallY, W, 1, TILE_BLOCKED);
  walls.push({ x: 0, y: northWall, w: 1, h: indoorH - northWall, face: false });
  walls.push({ x: W - 1, y: northWall, w: 1, h: indoorH - northWall, face: false });
  walls.push({ x: 0, y: southWallY, w: W, h: 1, face: false, bottom: true });
  // The front door: two tiles in the south wall.
  const door = { x: future ? plan.doorX : W / 2 - 1, y: southWallY, w: 2 };
  const entrance = { x: door.x + 1, y: H - 2 };

  // Open plan: windows from one side wall to the other. A bay may start part way into a tile (they are only painted).
  const windows = [];
  if (open) {
    const span = W - 2; // inside the side walls
    const n = Math.max(1, Math.round(span / WINDOW_W));
    for (let i = 0; i < n; i++) {
      const x0 = 1 + (span * i) / n;
      windows.push({ x: x0, w: 1 + (span * (i + 1)) / n - x0 });
    }
  }

  const rng = makeRng(hashStr('layout:' + teams.map((t) => t.id).join('|')));

  for (const b of blocks) {
    if (b.kind === 'room') placeRoom(b);
    else if (b.kind === 'desks') placeDeskTeam(b);
    else if (b.kind === 'lounge') placeLounge(b);
  }
  const meet = meetBlock ? placeMeetingRoom(meetBlock) : null;
  if (future) {
    for (const line of plan.glass) placeGlass(line);
    plan.lounges.forEach(placeLivingRoom);
  } else if (open) placeLoungeDividers(plan.lounges);
  if (open) placeBuddyBenches();
  const meOffice = me ? placeMe(me) : null;
  if (future) {
    if (plan.boardAt) block({ ...SUMMARY_BOARD, ...plan.boardAt, h: 1, me: true, variant: 0 });
    plan.plants.forEach((p, i) => block({ type: i % 2 ? 'pottedTree' : 'plantTall', ...p, w: 1, h: 1, variant: p.x * 7 }));
  }
  // The cat's bowl on the floor beside its bed, a goal only the cat ever has, so that nobody walks across it. A taller window never moves
  // it (sameSeats).
  let catBowl = null;
  if (opts.bowl && catHome) {
    for (const [dx, dy] of bowlAt ? [bowlAt] : [[0, -1], [-1, 0], [0, 1]]) {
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

  /** A line of glass (office/openplan.js): nobody walks through it but where it is open. */
  function placeGlass({ x, y, x0, x1, y0, y1, gaps }) {
    const across = y !== undefined;
    for (let at = across ? x0 : y0; at < (across ? x1 : y1); at++) {
      if (!gaps.some(([from, to]) => at >= from && at < to)) grid.set(across ? at : x, across ? y : at, TILE_BLOCKED);
    }
  }

  /** A lounge of the open plan, on the floor as it is (office/lounge.js livingRoom); the first one has the cat. */
  function placeLivingRoom(z, n) {
    zones.push({ kind: 'lounge', key: null, tier: 'lounge', theme: 'main', x: z.x, y: z.y, w: z.w, h: z.h, open: true });
    const { parts, spots, rugs, cat, bowl } = livingRoom(z);
    const at = (p) => ({ ...p, x: z.x + p.x, y: z.y + p.y });
    for (const r of rugs) furniture.push({ type: 'rug', ...at(r), walkable: true, lounge: 'main' });
    for (const f of parts) block({ ...at(f), lounge: 'main' });
    if (cat && !catHome) {
      catHome = at(cat);
      bowlAt = [bowl.x - cat.x, bowl.y - cat.y];
      block({ type: 'catBed', ...catHome, w: 1, h: 1, walkable: true, lounge: 'main' });
      grid.set(catHome.x, catHome.y, TILE_GOAL_ONLY);
    }
    for (const p of spots) {
      const spot = { ...at(p), id: `rest:main${n || ''}:${p.id}` };
      if (grid.get(spot.x, spot.y) === TILE_FREE) grid.set(spot.x, spot.y, TILE_GOAL_ONLY);
      restSpots.push(spot);
    }
  }

  function addDesk(entityId, teamId, x, y, { facing, shared, dev, bench, mixed, rightStoolOnly }) {
    // The desk is on (x, y) and (x + 1, y), the seat below its left tile; stools to the right, or one on the left when the right side is a
    // wall.
    if (facing === 'up') {
      // A place at a shared desk: the desk is drawn whole, this only carries the screen and status light of whoever works here.
      const place = shared || dev; // a developer's place, its own desk art
      block({ type: place ? 'sharedPlace' : 'desk', x, y, w: 2, h: 1, teamId, owner: entityId, facing });
      const seat = { x, y: y + 1 };
      grid.set(seat.x, seat.y, TILE_GOAL_ONLY);
      furniture.push({ type: 'chair', x: seat.x, y: seat.y, w: 1, h: 1, walkable: true, facing, owner: entityId, ...(place ? { shared: true } : {}) });
      const stools = [];
      // At a shared desk: one stool in the gap between this chair and the next, drawn half a tile right of its tile.
      const candidates = shared
        ? [{ x: x + 1, y: y + 1, facing: 'left', half: true }]
        : dev // a desk in a buddy's column: its stool in the tile beside it
          ? [{ x: x + 2, y: y + 1, facing: 'left' }]
          : [{ x: x + 2, y: y + 1, facing: 'left' }, { x: x + 3, y: y + 1, facing: 'left' }, { x: x - 1, y: y + 1, facing: 'right' }];
      for (const s of candidates) {
        if (stools.length >= 2 || grid.get(s.x, s.y) !== TILE_FREE || stoolTaken.has(`${s.x},${s.y}`)) continue;
        stoolTaken.add(`${s.x},${s.y}`);
        stools.push(s);
      }
      desks.set(entityId, { teamId, seat, facing, desk: { x, y, w: 2, h: 1 }, stools, ...(shared ? { cellW: SHARED_PLACE_W } : {}), ...(mixed ? { mixed: true } : {}) });
    } else {
      const seat = { x, y };
      grid.set(seat.x, seat.y, TILE_GOAL_ONLY);
      furniture.push({ type: 'chair', x: seat.x, y: seat.y, w: 1, h: 1, walkable: true, facing, owner: entityId });
      // Open plan: a place on the buddies' bench (drawn whole; this carries the laptop's light).
      block({ type: bench ? 'buddyPlace' : 'bigDesk', x, y: y + 1, w: 2, h: 1, teamId, owner: entityId, facing });
      // Specialists perch beside the companion, facing in.
      const stools = [];
      for (const s of [{ x: x + 2, y, facing: 'left' }, { x: x - 1, y, facing: 'right' }]) {
        if (rightStoolOnly && s.x < x) continue;
        if (grid.get(s.x, s.y) !== TILE_FREE || stoolTaken.has(`${s.x},${s.y}`)) continue;
        stoolTaken.add(`${s.x},${s.y}`);
        stools.push(s);
      }
      desks.set(entityId, { teamId, seat, facing, desk: { x, y: y + 1, w: 2, h: 1 }, stools });
    }
  }

  function placeRoom(b) {
    const { team, x, y, w, h } = b;
    if (open) {
      // Just the buddy's own place: the desk it is at and those in front of it are placed together (placeBuddyBenches).
      zones.push({ kind: 'room', key: b.key, tier: 'rooms', teamId: team.id, team, x, y, w, h: BUDDY_H, open: true });
      if (b.slots[0]) addDesk(b.slots[0], team.id, x, y + 1, { facing: 'down', bench: true });
      return;
    }
    zones.push({ kind: 'room', key: b.key, tier: 'rooms', teamId: team.id, team, x, y, w, h, inner: { x: x + 1, y: y + WALL_FACE, w: b.innerW, h: b.innerH } });
    grid.fillRect(x, y, w, WALL_FACE, TILE_BLOCKED);
    walls.push({ x, y, w, h: WALL_FACE, face: true });
    grid.fillRect(x, y, 1, h, TILE_BLOCKED);
    grid.fillRect(x + w - 1, y, 1, h, TILE_BLOCKED);
    walls.push({ x, y: y + WALL_FACE, w: 1, h: h - WALL_FACE, face: false });
    walls.push({ x: x + w - 1, y: y + WALL_FACE, w: 1, h: h - WALL_FACE, face: false });
    const doorX = x + w / 2 - 1;
    for (let i = x; i < x + w; i++) if (i !== doorX && i !== doorX + 1) grid.set(i, y + h - 1, TILE_BLOCKED);
    walls.push({ x, y: y + h - 1, w: doorX - x, h: 1, face: false, bottom: true });
    walls.push({ x: doorX + 2, y: y + h - 1, w: x + w - doorX - 2, h: 1, face: false, bottom: true });
    for (const dxd of [doorX, doorX + 1]) furniture.push({ type: 'roomDoor', x: dxd, y: y + h - 1, w: 1, h: 1, walkable: true, teamId: team.id });
    const ix = x + 1;
    const iy = y + WALL_FACE;
    // The companion's desk, facing the door, in the middle near the top.
    const cx = ix + (b.innerW - 2) / 2;
    const companionId = b.slots[0];
    // Two different personal pieces seeded by companion, placed before the desk so that the stools beside it only use free tiles.
    const r = makeRng(team.seed || 1);
    const decor = ['bookshelfSmall', 'plantTall', 'lamp', 'cabinet'];
    const first = Math.floor(r() * decor.length);
    const second = (first + 1 + Math.floor(r() * (decor.length - 1))) % decor.length;
    const bottom = iy + 3; // last floor row above the delegated desks
    if (b.compact) {
      // Compact: one piece in the bottom-left corner, clear of the plaque; the right-hand column is the way to the buddy's stool.
      block({ type: decor[first], x: ix, y: iy + 2, w: 1, h: 1, teamId: team.id, variant: team.seed });
    } else {
      block({ type: decor[first], x: ix, y: bottom, w: 1, h: 1, teamId: team.id, variant: team.seed });
      block({ type: decor[second], x: ix + b.innerW - 1, y: bottom, w: 1, h: 1, teamId: team.id, variant: team.seed + 1 });
    }
    if (companionId) addDesk(companionId, team.id, cx, iy, { facing: 'down', rightStoolOnly: b.compact });
    if (!b.compact) furniture.push({ type: 'rug', x: ix + (b.innerW - 4) / 2, y: iy + 2, w: 4, h: 2, walkable: true, teamId: team.id, variant: team.seed % 4 });
    furniture.push({ type: 'wallArt', x: x + w - 3, y, w: 1, h: WALL_FACE, walkable: true, teamId: team.id, variant: team.seed % 5 });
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
    // The conversations' area and that of the team at work together are fixed: not moved with the others in arrange mode.
    const kind = team.kind === 'project' ? 'team' : team.kind;
    zones.push({ kind, key: b.key, tier: 'teams', teamId: team.id, team, x, y, w, h, overflow: team.overflow || 0, ...(b.fixed ? { fixed: true } : {}) });
    // Two potted trees in the top corners, short enough to stay under the area's name chip.
    if (!open) for (const tx of [x, x + w - 1]) block({ type: 'pottedTree', x: tx, y, w: 1, h: 1, teamId: team.id, variant: team.seed + tx, corner: true });
    if (open) {
      placeSharedDesks(b);
      if (classic && !b.band) placeAmenities(b);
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
    if (!b.slots.length && team.kind === 'orca') {
      block({ type: 'desk', x: x + 2, y: y + 3, w: 2, h: 1, teamId: team.id, owner: null, facing: 'up' });
    }
  }

  /**
   * Open plan: an area has shared desks for three, one on each of its columns, filled left to right, then the next row of them. Places
   * with a task (or kept for one) get a monitor; every place has a chair.
   */
  function placeSharedDesks(b) {
    const { team, x, y } = b;
    const deskW = b.perRow * SHARED_PLACE_W;
    const desksN = Math.ceil(Math.max(1, b.slots.length) / b.perRow);
    const at = (k) => ({ x: x + (k % b.cols) * b.colW, y: y + SHARED_TOP + b.rowsAt[Math.floor(k / b.cols)] });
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
   * Open plan: most of the time one small thing at the end of one of an area's shared desks: a plant, or a water cooler, which is a rest
   * spot too. Nothing bigger: the desk rows stay rows. Seeded by the project, so that things stay where they are.
   */
  function placeAmenities(b) {
    const { team, x, y, w } = b;
    const ar = makeRng(hashStr(`amenity:${team.id}`));
    const PLANTS = ['plant', 'plantTall', 'plant'];
    // Not what the last two areas got: a run of water coolers looks set out.
    const pick = (types) => {
      let i = Math.floor(ar() * types.length);
      for (let n = 0; n < types.length && recentAmenities.includes(types[i]); n++) i = (i + 1) % types.length;
      return types[i];
    };
    const place = (type, ax, ay) => {
      const cooler = type === 'waterCooler';
      if (grid.get(ax, ay) !== TILE_FREE || (cooler && (grid.get(ax, ay + 1) !== TILE_FREE || stoolTaken.has(`${ax},${ay + 1}`)))) return false;
      block({ type, x: ax, y: ay, w: 1, h: 1, teamId: team.id, lounge: 'pantry', variant: ax * 7 + ay });
      recentAmenities.push(type);
      if (recentAmenities.length > 2) recentAmenities.shift();
      if (cooler) {
        grid.set(ax, ay + 1, TILE_GOAL_ONLY);
        restSpots.push({ id: `rest:amenity:${team.id}:0:0`, x: ax, y: ay + 1, facing: 'up', activity: 'tea' });
      }
      return true;
    };
    // On the area's last tile, beside its mat (office/render.js areaMats) and clear of the stool beside the desk's last place: not when the
    // areas are packed tight, as the stool then reaches into their one free tile. An area over several columns always has one, in its first row.
    const wide = b.cols > 1;
    if (b.colW - 1 - b.perRow * SHARED_PLACE_W >= 2 && (ar() < 0.8 || wide)) {
      const ey = y + SHARED_TOP + b.rowsAt[wide ? 0 : Math.floor(ar() * b.rows)];
      const ex = x + w - 1;
      // A water cooler needs a free tile in front of it: else a plant.
      if (!place(pick([...PLANTS, 'waterCooler']), ex, ey)) place(pick(PLANTS), ex, ey);
    }
  }

  function placeLounge(b) {
    const { x } = b;
    // Open plan: everything one row up from where it stands in the rooms style.
    const y = open ? b.y - LOUNGE_OPEN_SHIFT : b.y;
    // No key: it cannot be dragged (office/arrange.js).
    zones.push({ kind: 'lounge', key: null, tier: 'lounge', theme: b.theme, x, y: b.y, w: b.w, h: b.h, ...(b.extra ? { extra: true } : {}) });
    if (open) {
      // One rug for the whole lounge, from half a tile above the pieces at the back, its two end columns left as floor.
      furniture.push({ type: 'loungeRug', x: x + 1, y: b.y, w: b.w - 2, h: b.h, padTop: 0.5, walkable: true, lounge: b.theme }); // padTop in tiles
    } else {
      // Its own back wall. The end columns stay open: in narrow windows the lounge runs from outer wall to outer wall, and people still
      // have to get past it.
      walls.push({ x: x + 1, y, w: b.w - 2, h: LOUNGE_WALL, face: true, lounge: true });
      grid.fillRect(x + 1, y, b.w - 2, LOUNGE_WALL, TILE_BLOCKED);
    }
    const plan = loungeStations(b.w, b.theme, { board: !(me && me.board) });
    let plants = 0;
    plan.stations.forEach((s, si) => {
      if (s.type) {
        // `lounge`: the lounge's theme, as December's swaps differ.
        const f = { type: s.type, x: x + s.x, y: y + s.y, w: s.w, h: s.h, seat: Boolean(s.seat), variant: s.variant || 0, lounge: b.theme };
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
        const spot = { id: `rest:${b.extra ? 'extra:' : ''}${b.theme}:${si}:${pi}`, x: x + p.x, y: y + p.y, facing: p.facing, activity: p.activity };
        if (s.type === null && plan.stations.some((q) => q.type === 'sofa' && q.seat && p.y === q.y && p.x >= q.x && p.x < q.x + q.w)) spot.sit = true;
        if (grid.get(spot.x, spot.y) === TILE_FREE) grid.set(spot.x, spot.y, TILE_GOAL_ONLY);
        restSpots.push(spot);
      });
    });
    if (plan.catHome && !catHome) catHome = { x: x + plan.catHome.x, y: y + plan.catHome.y };
  }

  /** Open plan: the buddies' desks, the places on them carrying the laptops' lights, and those of the conversations they started (office/benches.js). */
  function placeBuddyBenches() {
    for (const bench of plan.rows.flatMap((r) => r.benches)) {
      const { items, left, right, front } = bench;
      const x0 = items[0].x - left;
      const x1 = items.at(-1).x + items.at(-1).w + right;
      // teamId: for what the buddy's desk has earned (office/render.js deskEarned); not in the key, which is the desk's shape.
      const places = items.map((b) => ({ s: b.x - x0, e: b.x + b.w - x0, c: b.slots[0] ? b.x - x0 : -1, v: b.team.seed || 1, teamId: b.team.id }));
      block({ type: 'buddyBench', x: x0, y: items[0].y + BUDDY_H - 1, w: x1 - x0, h: 1, places, key: places.map((p) => `${p.s}.${p.e}.${p.c}.${p.v}`).join(',') });
      const teamOf = (id) => items.find((b) => b.slots.includes(id)).team.id;
      const shared = front.per > 0;
      const inFront = frontDesks(bench);
      inFront.forEach(({ x, y, seats, mask }, k) => {
        // people: whoever has a place here (office/only.js). The desk is no buddy's alone and has no teamId, an empty chair one for its colour.
        const people = seats.filter(Boolean);
        const seed = shared ? `sharedDesk:bench:${items[0].team.id}:${k}` : `sharedDesk:${teamOf(people[0])}:1`;
        block({ type: 'sharedDesk', x, y, w: seats.length * SHARED_PLACE_W, h: 1, seats: seats.length, mask, people, variant: hashStr(seed) || 1 });
        seats.forEach((id, i) => {
          const at = x + i * SHARED_PLACE_W;
          if (id) addDesk(id, teamOf(id), at, y, { facing: 'up', shared, dev: !shared, mixed: front.mixed });
          else block({ type: 'chair', x: at, y: y + 1, w: 1, h: 1, facing: 'up', owner: null, teamId: items[0].team.id, shared: true, people });
        });
      });
      // A buddy's area is its own place, and the places of its conversations as well.
      for (const b of items) zones.find((z) => z.teamId === b.team.id).also = placesOf(inFront, b.slots.slice(1));
    }
  }

  /** Open plan: a long planter between two lounges side by side; the rows above and below it stay free to walk through. */
  function placeLoungeDividers(list) {
    const lz = list.slice().sort((p, q) => p.x - q.x);
    for (let i = 1; i < lz.length; i++) {
      const left = lz[i - 1];
      const right = lz[i];
      const gap = right.x - (left.x + left.w);
      if (gap < 1) continue;
      block({ type: 'planterDivider', x: left.x + left.w + Math.floor((gap - 1) / 2), y: left.y + 1, w: 1, h: left.h - 2, variant: i * 31 + left.x });
    }
  }

  /**
   * The meeting room (MEET_W, or MEET_W_BIG): `x` is the owner's right-hand wall, which it shares; its zone begins beside that. From the
   * back: a free row under the windows (the heads, and the way along the chairs), the chairs that face you, the table, the chairs with their
   * backs to you, the glass front. The door is at its right-hand end, open floor behind it; the display stands beside the way in, against the
   * glass at the head of the table. In front of the bigger table only the two ends have a chair: nobody could get to one between them.
   * seats: those facing you first, left to right.
   */
  function placeMeetingRoom({ x, y, w, h }) {
    const front = y + h - 1;
    const door = { x: x + w - 3, y: front, w: 2 };
    zones.push({ kind: 'meet', key: null, tier: 'me', x: x + 1, y, w: w - 1, h });
    grid.fillRect(x, y, 1, h, TILE_BLOCKED);
    grid.fillRect(x + w - 1, y, 1, h, TILE_BLOCKED);
    for (let i = x; i < x + w; i++) if (i !== door.x && i !== door.x + 1) grid.set(i, front, TILE_BLOCKED);
    const table = { x: x + 2, y: y + 2, w: w - 5, h: 1 };
    block({ type: 'meetTable', ...table, meet: true });
    const seats = [];
    for (const facing of ['down', 'up']) {
      for (let sx = table.x; sx < table.x + table.w; sx += 2) {
        if (facing === 'up' && sx > table.x && sx < table.x + table.w - 2) continue;
        const seat = { x: sx, y: facing === 'down' ? table.y - 1 : table.y + 1, facing };
        seats.push(seat);
        grid.set(seat.x, seat.y, TILE_GOAL_ONLY);
        furniture.push({ type: 'chair', ...seat, w: 1, h: 1, walkable: true, owner: null, shared: true, meet: true });
      }
    }
    // Along the glass on the right, where nobody walks: a tree by the windows, the display in front of it.
    block({ type: 'pottedTree', x: x + w - 2, y, w: 1, h: 1, meet: true, variant: 3 });
    const display = { x: x + w - 2, y: y + 1, w: 1, h: 2 };
    block({ type: 'meetDisplay', ...display, meet: true });
    return { x, y, w, h, table, seats, door, display };
  }

  /**
   * The owner's office (ME_W): glass on three sides (open plan) or walls like a buddy's room, the desk facing the door in the middle of the
   * front. The owner is not one of the people: office/render.js draws them in that chair. The line at the door (queue) is filled in once
   * everything else stands.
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
      walls.push({ x, y, w, h: WALL_FACE, face: true });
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
    // Rooms: a rug in front of the desk when there is room; open plan: the desk on one.
    if (!open && w > ME_W) furniture.push({ type: 'rug', x: x + (w - 4) / 2, y: inner.y + 2, w: 4, h: 2, walkable: true, variant: 1 });
    if (open) furniture.push({ type: 'rug', x: x + (w - 4) / 2, y: seat.y + 1, w: 4, h: 2, walkable: true, variant: 1 });
    // Open plan: the summary board on the glass's left, a row under the windows, so that its face, taller than its row, keeps clear of them.
    if (m.board) block({ ...SUMMARY_BOARD, x: x - BOARD_GAP - SUMMARY_BOARD.w, y: y + 1, h: 1, me: true, variant: 0 });
    // Open plan: by the windows, either side of the owner; rooms: in the front corners, clear of the plaque.
    const thingsY = open ? seat.y : front - 1;
    block({ type: 'plantTall', x: inner.x, y: thingsY, w: 1, h: 1, me: true, variant: 3 });
    block({ type: 'bookshelfSmall', x: inner.x + inner.w - 1, y: thingsY, w: 1, h: 1, me: true, variant: 5 });
    return { x, y, w, h, open, seat, desk: { x: seat.x, y: seat.y + 1, w: 2, h: 1 }, door: { x: doorX, y: front, w: 2 }, queue: [] };
  }

  // The entrance: a plant either side of the door, elsewhere than in the open plan one row in from the open row in front of it.
  for (const side of [-1, 1]) {
    const px = side < 0 ? door.x - 2 : door.x + door.w + 1;
    const py = southWallY - (future ? 1 : 2);
    if (px < 2 || px > W - 3 || grid.get(px, py) !== TILE_FREE) continue;
    if (furniture.some((f) => f.type === 'roomDoor' && f.x === px && f.y === py - 1)) continue; // keep a room's way out
    block({ type: 'plant', x: px, y: py, w: 1, h: 1, entrancePlant: true, variant: px * 7 + py });
  }

  const corners = (plan.corners || []).map((c) => placeCorner({ grid, block, restSpots, ...c }));
  const sportsRooms = future ? plan.rooms.map((r) => placeSportsRoom({ grid, block, restSpots }, r)) : [];
  corners.push(...sportsRooms.map((r) => r.corner));
  const frontGarden = H > indoorH && future ? placeFrontGarden({ grid, block, restSpots, W, y: indoorH, h: H - indoorH, door, season: opts.season || 'summer', planted: plan.yard }) : null;
  if (frontGarden && frontGarden.corner) corners.push(frontGarden.corner);
  const lounge = zones.find((z) => z.kind === 'lounge');
  // In the open plan at a wall the lounge has.
  const outer = [1, W - 2].filter((x) => !future || within(lounge, x, lounge.y));
  const robotDock = placeDock({ grid, lounge, corners, rooms: sportsRooms, walls: outer, block });

  // The floor added to reach the bottom of the window: more lounges in the classic layout (office/lounge.js), and a tall plant against each
  // side wall every few rows where nothing else stands, none near the entrance.
  const extras = !open || future ? [] : extraLounges(W - 2 - 2 * plan.margin, indoorH - baseIndoorH, plan.lounges.map((z) => z.theme)).map((z) => ({ ...z, x: 1 + plan.margin + z.x, y: baseIndoorH - 2 + z.y, extra: true }));
  extras.forEach(placeLounge);
  if (extras.length > 1 && extras[0].y === extras[1].y) placeLoungeDividers(extras);
  for (let py = baseIndoorH - 1; !future && py <= southWallY - 4; py += 5) {
    for (const px of [1, W - 2]) {
      if (grid.get(px, py) !== TILE_FREE || extras.some((z) => within(z, px, py))) continue;
      block({ type: 'plantTall', x: px, y: py, w: 1, h: 1, variant: px * 7 + py });
    }
  }

  // Rooms style: a small strip of decor under a shorter block, mirrored around its middle, so that rows read as one band.
  for (const b of blocks) {
    if (!b.slack || b.slack < 2 || b.kind === 'room' || open) continue; // open plan: placeAmenities instead
    const y0 = b.y + b.h + Math.floor((b.slack - 1) / 2);
    const span = Math.min(b.w, inner); // even, like every block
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
      if (ok) block({ type: it.type, x, y: y0, w: it.w, h: 1, variant: x * 7 + y0 });
    }
  }

  // The line at the owner's door (placeMe), now that everything else stands.
  if (meOffice) meOffice.queue = doorLine(grid, meOffice.door);

  const wanderPoints = [];
  const areas = zones.flatMap((z) => [z, ...(z.also || [])]);
  for (let ty = plan.top; ty < southWallY; ty++) {
    for (let tx = 1; tx < W - 1; tx++) {
      if (grid.get(tx, ty) !== TILE_FREE) continue;
      const inZone = areas.some((r) => within(r, tx, ty));
      if (!inZone && rng() < 0.08 && !corners.some((c) => within(c, tx, ty)) && !sportsRooms.some((r) => within(r, tx, ty))) wanderPoints.push({ x: tx, y: ty });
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
    indoorBottom: southWallY,
    furniture,
    desks,
    restSpots,
    wanderPoints,
    entrance,
    door,
    narrow: W < 26,
    // The mark of a stretched building is last: app.js strips it to tell a new height from a new office.
    signature: layoutSignature(teams, W, order) + (future ? '|future' : classic ? '|classic' : '') + (parts.orca ? '|orca' : '') + (parts.loose && opts.standaloneAt === 'above' ? '|above' : '') + (low ? '|low' : '') + (future && opts.loungeAt ? '|lg:' + opts.loungeAt : '') + (future && opts.sportsAt ? '|sp:' + opts.sportsAt : '') + (future && opts.floor ? '|fl:' + opts.floor : '') + (future && opts.deskFloor ? '|df:' + opts.deskFloor : '') + (meet ? '|meet' : '') + (meOffice ? '|me' : '') + (catBowl ? '|bowl' : '') + (frontGarden && frontGarden.corner ? `|${frontGarden.season}` : '') + cornersMark(corners) + extrasMark(extras) + (H > baseH ? `|h${H}` : ''),
    style: open ? 'open' : 'rooms',
    classic,
    future,
    me: meOffice, // the owner's office and the line at its door (placeMe), or null without opts.me
    meet, // the meeting room { x, y, w, h, table, seats, door, display } (placeMeetingRoom), or null without opts.meet
    sportsRooms, // the open plan's rooms for the gym and table tennis (office/corners.js placeSportsRoom)
    frontGarden, // what is in front of the south door (office/corners.js placeFrontGarden), or null
    order: parts.buddies.concat(parts.areas).map((b) => b.key), // block keys as drawn (office/arrange.js): rooms, then project areas
    catHome, // the cat's bed in the lounge
    catBowl, // its bowl, a tile by the bed (null without opts.bowl)
    lounges: zones.filter((z) => z.kind === 'lounge'),
    glass: plan.glass || [], // the open plan's lines of glass, and what its floors are made of (office/openplan.js)
    floors: plan.floors || [],
    baseH, // the height of what is in it (h is more when stretched to the window)
    robotDock, // where the cleaning robot lives (office/robot.js)
    corners, // the gym, the garden, table tennis, the post (office/corners.js)
    extrasH: extrasHeight(baseH, extras), // the least height with the lounges that stand on the floor below baseH (they are in `lounges` too)
  };
}

/**
 * The line at the owner's door (`door`: its left tile): the first place in front of the door's right half, then leftwards along that row,
 * each facing the one ahead, as far as the floor is free. [{ x, y, facing }]
 */
export function doorLine(grid, door) {
  const out = [];
  const y = door.y + 1;
  for (let x = door.x + 1; x >= 1 && out.length < ME_QUEUE_MAX; x--) {
    if (grid.get(x, y) !== TILE_FREE) break;
    out.push({ x, y, facing: out.length ? 'right' : 'up' });
  }
  return out;
}

/**
 * Changes whenever a rebuild is needed. Members are sorted: their order follows urgency and recent activity, so it changes all the time,
 * and seats are remembered per id.
 */
export function layoutSignature(teams, widthTiles, order = []) {
  const base = Math.floor(widthTiles) + '|' + teams.map((t) => `${t.id}:${t.overflow || 0}:${t.members.slice().sort().join(',')}`).join(';');
  return order && order.length ? base + '|o' + order.join(',') : base;
}
