// Open plan: the buddies' desks (benches of up to three, of two in the new layout) and what stands in front of each: the desks of the conversations its buddies
// started. While none of them has more than one, each sits at a small desk right in front of its buddy. Else all of the bench's sit together
// at shared desks for three, like a project's, so that the floor in front of a bench fills up before the office grows downwards.

import { SHARED_PLACE_W, DESK_CELL_H } from './grid.js';

// A tile between two buddies for a helper's stool. A desk reaches a tile past its first and its last buddy, a plant on each end; between two
// desks of the classic layout there are two tiles to walk.
export const BENCH_END = 1;
export const BENCH_AISLE = 2;
/** Rows of a buddy's own place: a free one for their head and marker, the seat, the desk. */
export const BUDDY_H = 3;

/** The indices after which a desk ends for n buddies in a row of the classic layout: as even as possible (4 → 2 + 2, 5 → 3 + 2). */
export function buddyBenchBreaks(n) {
  const out = new Set();
  const k = Math.ceil(n / 3);
  let at = 0;
  for (let g = 0; g < k - 1; g++) {
    at += Math.floor(n / k) + (g < n % k ? 1 : 0);
    out.add(at - 1);
  }
  return out;
}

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

/** A buddy's block: their place at a bench; deskFronts adds the rows in front. slots[0] is the buddy, the rest are the conversations they started. */
export const openBuddy = (slots) => ({ slots, rows: 0, w: 2, h: BUDDY_H });

/**
 * The desks of the classic layout's rows of buddies, [{ items: [block, …], close }], and who sits in front of them. Every row gets its
 * `benches`, left to right (sitInFront).
 */
export function deskFronts(rows, seats) {
  for (const r of rows) {
    const breaks = buddyBenchBreaks(r.items.length);
    r.benches = [{ items: [] }];
    r.items.forEach((b, i) => {
      r.benches.at(-1).items.push(b);
      if (breaks.has(i)) r.benches.push({ items: [] });
    });
    r.benches.forEach((bench, i) => {
      // Two desks closed up have no end on the side of the walk between them.
      bench.left = r.close && i > 0 ? 0 : BENCH_END;
      bench.right = r.close && i < r.benches.length - 1 ? 0 : BENCH_END;
      sitInFront(bench, seats);
    });
  }
}

/**
 * Who sits where in front of a buddies' desk, { items: [block, …], left, right (the tiles it reaches past its first and last buddy) };
 * `seats`: the seat memory. It gets its `front`: { rows (of desks), per (places at a shared desk; 0: small desks, one for each buddy), mixed
 * (several buddies share these desks: a tag at each place says whose it is, down into the row below), slots (who sits there, a buddy's or a
 * place's number → id or null) }. Every block gets the `rows` of its desk, and `h`, the rows of floor that takes with the buddy's place.
 */
export function sitInFront(bench, seats) {
  bench.front = frontOf(bench, seats);
  for (const b of bench.items) Object.assign(b, { rows: bench.front.rows, h: BUDDY_H + DESK_CELL_H * bench.front.rows });
}

function frontOf({ items, left, right }, seats) {
  const key = `bench:${items[0].team.id}`;
  const own = items.map((b) => b.slots.slice(1).filter(Boolean));
  const all = own.flat();
  if (own.every((ids) => ids.length < 2)) {
    seats.delete(key); // sorted by buddy again the next time they sit together
    return { rows: all.length ? 1 : 0, per: 0, mixed: false, slots: own.map((ids) => ids[0] || null) };
  }
  // Never wider than the bench, so that nothing reaches into what stands beside it: two places in front of a single buddy.
  const per = Math.min(3, Math.floor((3 * items.length - 1 + left + right) / SHARED_PLACE_W));
  const slots = assignSeats(seats, key, all);
  const rows = Math.ceil(all.length / per);
  // Closed up where that saves a row: whoever sits past the rows that are needed takes a hole.
  for (const id of slots.splice(rows * per)) if (id) slots[slots.indexOf(null)] = id;
  while (slots.at(-1) === null) slots.pop();
  return { rows, per, mixed: items.length > 1, slots };
}

/**
 * The desks in front of a bench whose blocks have their x and y: [{ x, y, seats (its places, left to right: id or null), mask (which have a
 * monitor: those with somebody, or kept for one) }].
 */
export function frontDesks({ items, left, front }) {
  // Under the bench a free row, which its front reaches into, then one for the monitors.
  const y = items[0].y + BUDDY_H + 2;
  if (!front.per) return front.slots.flatMap((id, i) => (id ? [{ x: items[i].x, y, seats: [id], mask: '1' }] : []));
  return Array.from({ length: front.rows }, (_, r) => {
    const at = Array.from({ length: front.per }, (_, i) => r * front.per + i);
    return { x: items[0].x - left, y: y + r * DESK_CELL_H, seats: at.map((i) => front.slots[i] || null), mask: at.map((i) => (i < front.slots.length ? '1' : '0')).join('') };
  });
}

/** Where one buddy's conversations (`ids`) sit at those desks, from the monitors to the chairs, side by side as one: [{ x, y, w, h }]. */
export function placesOf(desks, ids) {
  const out = [];
  for (const d of desks) {
    d.seats.forEach((id, i) => {
      if (!id || !ids.includes(id)) return;
      const x = d.x + i * SHARED_PLACE_W;
      const last = out.at(-1);
      if (last && last.y === d.y - 1 && last.x + last.w === x) last.w += SHARED_PLACE_W;
      else out.push({ x, y: d.y - 1, w: SHARED_PLACE_W, h: 3 });
    });
  }
  return out;
}
