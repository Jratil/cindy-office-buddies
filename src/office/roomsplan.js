// Where everything stands in the rooms style: a walled room for each buddy, the lounges in a band of their own, the project areas on carpets
// below, in rows that each hold as many blocks as fit. office/layout.js builds it; the open plan has office/openplan.js.

import { DESK_CELL_H } from './grid.js';
import { loungeSplit, LOUNGE_H } from './lounge.js';

export const DESK_CELL_W = 4; // desk (2) + stool/aisle (2)
export const WALL_FACE = 2; // visible height of a room's north wall, in tiles
const MIN_W = 16;
const WIDE = 26; // narrower than this are sidebar widths: no corridor along the outer walls, compact rooms

const ROOMY_INNER = 6; // a room's inside width when there is room for a rug and two pieces
const COMPACT_INNER = 4; // … and at its smallest: the buddy's desk with a stool either side
export const ME_W_ROOMS = 8;
const ME_H_ROOMS = 7; // the wall with the plaque (2 rows), the chair, the desk, two free rows, the wall with the door
const ME_ROOMY_EXTRA = 2; // two tiles more inside than a roomy buddy's room (ROOMY_INNER)

/** The building's width in tiles, walls included, for a window of `width` tiles. Desks are two tiles wide, so every block and the building
 * are an even number of tiles wide: a desk can then sit exactly in the middle of its area, and a block in the middle of its row. */
export function roomsWidth(width) {
  const w = Math.max(MIN_W, Math.floor(width));
  return w - (w % 2);
}

/** The size of a project's area. */
export function deskArea(slots, maxInnerW) {
  const n = Math.max(1, slots.length);
  const fit = Math.max(1, Math.min(4, Math.floor((maxInnerW - 2) / DESK_CELL_W)));
  const perRow = Math.max(1, Math.min(fit, n));
  const rows = Math.ceil(n / perRow);
  // A lane above every desk row for the marker and name tag of whoever sits there; two free tiles either side of the desks (on the right,
  // the last desk's stools).
  return { slots, perRow, rows, w: 2 + perRow * DESK_CELL_W, h: 2 + rows * DESK_CELL_H };
}

/** The size of a buddy's room, compact: slots[0] is the buddy; the rest are the conversations they started, at small desks. */
export function buddyRoom(slots, maxInnerW) {
  const extra = Math.max(0, slots.length - 1);
  const perRow = Math.max(1, Math.min(3, Math.floor((maxInnerW - 2) / DESK_CELL_W) || 1));
  const rows = extra ? Math.ceil(extra / perRow) : 0;
  // Even inside widths, so that the desks are centred.
  const innerW = Math.max(COMPACT_INNER, extra ? Math.min(extra, perRow) * DESK_CELL_W : COMPACT_INNER);
  const innerH = 3 + rows * DESK_CELL_H;
  // The rectangle includes walls: 1 left, 1 right, WALL_FACE on top, 1 at the bottom.
  return { slots, perRow, rows, innerW, innerH, compact: true, w: innerW + 2, h: innerH + WALL_FACE + 1 };
}

/**
 * Puts everything in its place in a building `W` tiles wide with a north wall of `wall` rows. The blocks get their x and y, and `slack`: the
 * free tiles under one that is lower than its row. `buddies` and `areas` are in their order, `loose` is the conversations' block or null;
 * opts as buildLayout's. Returns { margin, inner, top (the first row of floor), me: { x, y, w, h } or null, lounges: [{ theme, x, y, w, h }],
 * low, last, end } as openPlan.
 */
export function roomsPlan(W, wall, { buddies: rooms, orca = null, areas, loose }, opts) {
  const narrow = W < WIDE;
  const cap = W - 2;
  const widthOf = (items, max) => items.reduce((n, b) => n + Math.min(b.w, max), 0) + Math.max(0, items.length - 1);
  // Rows are worked out with one width and compact rooms, so that a wider window can only mean as many rows or fewer. Spare room left in a
  // row is used afterwards. A block goes into the current row when it fits there, else it starts the next one.
  const pack = (list) => {
    const out = [];
    for (const b of list) {
      const row = out.at(-1);
      if (row && widthOf([...row.items, b], cap) <= cap) row.items.push(b);
      else out.push({ items: [b] });
    }
    return out;
  };
  // Room rows share the rooms out evenly (3 + 2, not 4 + 1), in the same order.
  const roomRows = pack(rooms);
  if (roomRows.length >= 2) {
    let at = 0;
    const split = roomRows.map((_, n) => rooms.slice(at, (at += Math.floor(rooms.length / roomRows.length) + (n < rooms.length % roomRows.length ? 1 : 0))));
    if (split.every((list) => list.length && widthOf(list, cap) <= cap)) roomRows.forEach((r, n) => (r.items = split[n]));
  }
  // No lonely last row: the previous row's last block comes down while it fits and evens out.
  const areaRows = pack(areas);
  while (areaRows.length >= 2) {
    const last = areaRows[areaRows.length - 1];
    const prev = areaRows[areaRows.length - 2];
    if (prev.items.length < 2 || last.items.length >= prev.items.length - 1) break;
    const mover = prev.items[prev.items.length - 1];
    if (widthOf([mover, ...last.items], cap) > cap) break;
    prev.items.pop();
    last.items.unshift(mover);
  }
  // The Orca island and conversations each have a row of their own.
  const orcaRow = orca ? [{ items: [orca] }] : [];
  const looseRow = loose ? [{ items: [loose] }] : [];
  const teamRows = opts.standaloneAt === 'above' ? [...orcaRow, ...looseRow, ...areaRows] : [...orcaRow, ...areaRows, ...looseRow];
  // Spare width: roomier rooms (all rooms of a row or none, so that it reads as one style), and a corridor along the outer walls when every
  // row still fits with it. Neither changes which block is in which row.
  const cost = (r) => r.items.reduce((n, b) => n + (b.kind === 'room' ? Math.max(0, ROOMY_INNER - b.innerW) : 0), 0);
  const margin = !narrow && roomRows.concat(teamRows).every((r) => widthOf(r.items, cap) + cost(r) <= W - 4) ? 1 : 0;
  const inner = W - 2 - 2 * margin; // inside outer walls
  // The owner's room keeps its place in the first row when it fits there beside compact rooms; those grow only when it can grow with them.
  const meFirst = opts.me && roomRows.length && widthOf(roomRows[0].items, inner) + 1 + ME_W_ROOMS <= inner;
  for (const r of narrow ? [] : roomRows) {
    const spare = inner - widthOf(r.items, inner) - (meFirst && r === roomRows[0] ? ROOMY_INNER + ME_ROOMY_EXTRA + 3 : 0);
    if (spare < cost(r)) continue;
    for (const b of r.items) {
      b.compact = false;
      b.innerW = Math.max(b.innerW, ROOMY_INNER);
      b.innerH = 4 + b.rows * DESK_CELL_H;
      b.w = b.innerW + 2;
      b.h = b.innerH + WALL_FACE + 1;
    }
  }
  const split = loungeSplit(inner);
  const lounges = split.themes.map((theme) => ({ theme, w: split.w, h: LOUNGE_H }));
  const low = opts.loungeAt === 'bottom';
  const rows = low ? [...roomRows, ...teamRows, { items: lounges }] : [...roomRows, { items: lounges }, ...teamRows];
  for (const r of rows) {
    r.used = widthOf(r.items, inner);
    r.h = Math.max(...r.items.map((b) => b.h));
  }
  // The owner's room is not a block of the row: the row's own widths, gaps and order stay as they are. As roomy as the buddies' rooms beside
  // it, compact at a sidebar's width.
  let me = null;
  // An open area in the first row needs a floor tile above it for its name chip.
  const top = wall + Math.max(margin, opts.me || roomRows.length ? 0 : 1);
  let y = top;
  let shares = false;
  if (opts.me) {
    const roomy = !narrow && !(roomRows.length && meFirst && roomRows[0].items[0].compact);
    const w = roomy ? ROOMY_INNER + ME_ROOMY_EXTRA + 2 : ME_W_ROOMS;
    me = { x: 1 + margin + inner - w, y, w, h: ME_H_ROOMS + (roomy ? 1 : 0) }; // against the right-hand wall (inside a corridor along it)
    shares = roomRows.length > 0 && rows[0].used <= inner - 1 - w;
    if (!shares) y += me.h + 2; // a row of its own, and the corridor between rows of rooms
  }
  // Two tiles between rows, spare width shared out as wider gaps (up to 3 tiles each).
  rows.forEach((r, i) => {
    const w = i === 0 && shares ? inner - me.w - 1 : inner;
    const gaps = r.items.length - 1;
    const wider = gaps > 0 ? Math.min(3, Math.floor((w - r.used) / gaps)) : 0;
    let used = r.used + wider * gaps;
    // Blocks and the building are even, so only an odd number of gaps can leave one tile over: it goes to the middle gap, which keeps the
    // row symmetric.
    const middle = (w - used) % 2 && gaps % 2 ? (gaps - 1) / 2 : -1;
    if (middle >= 0) used += 1;
    let x = 1 + margin + Math.floor((w - used) / 2);
    r.items.forEach((b, k) => {
      Object.assign(b, { x, y, slack: r.h - b.h });
      x += Math.min(b.w, inner) + 1 + wider + (k === middle ? 1 : 0);
      if (b.kind !== 'room') return;
      b.innerH += b.slack; // rooms in a row share one height
      b.h = r.h;
      b.slack = 0;
    });
    if (i === 0 && shares) me.h = r.h;
    y += r.h + 2;
  });
  return { margin, inner, top, me, lounges, low, last: low || !teamRows.length, end: y - 2 };
}
