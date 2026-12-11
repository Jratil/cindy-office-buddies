// The order of the office's blocks (buddy rooms, project areas, the conversation area, other
// computers): kept once they are on the floor, newcomers at the end (keepOrder), and the owner's
// own arrangement when they move something. The floor plan still wraps by window width; only the
// order is kept. Since the three-tier layout (owner, 2026-12-07) a block moves only within its
// own tier: buddy rooms on top, project areas below; the lounge in the middle is fixed. Pure
// functions so they can be tested.
//
// Block keys never contain local paths or raw ids: rooms, projects and other computers are
// stored as short hashes, so the saved order says nothing about the machine it came from.

import { hashStr } from './util.js';

export const MAX_ORDER = 100; // saved keys, including blocks that are away for now
const KEY_RE = /^(?:[cpr]:[0-9a-z]{1,8}|lounge|standalone)$/;

const h = (s) => (hashStr(String(s)) >>> 0).toString(36);

/** The stable key of a team's block (or 'lounge'). */
export function blockKey(team) {
  if (team === 'lounge') return 'lounge';
  if (!team) return '';
  if (team.kind === 'companion') return 'c:' + h(team.companionId || team.id);
  if (team.kind === 'project') return 'p:' + h(team.path || team.id);
  if (team.kind === 'remote') return 'r:' + h(team.deviceId || team.id);
  if (team.kind === 'standalone') return 'standalone';
  return '';
}

/** A saved order as loaded from storage: only well-formed keys, no repeats, bounded. */
export function validateOrder(x) {
  if (!Array.isArray(x)) return [];
  const out = [];
  const seen = new Set();
  for (const k of x) {
    if (typeof k !== 'string' || k.length > 16 || !KEY_RE.test(k) || seen.has(k)) continue;
    if (k === 'lounge') continue; // saved before the lounge was fixed in the middle tier (2026-12-07)
    seen.add(k);
    out.push(k);
    if (out.length >= MAX_ORDER) break;
  }
  return out;
}

/**
 * The order to draw: blocks the owner placed keep the owner's order (it beats the automatic one,
 * so a quiet project can stay on top); a block the owner never placed goes next to its neighbour
 * in the automatic order, without moving the ones already placed. Keys of blocks that are away
 * are skipped here and kept in the saved list.
 */
export function mergeOrder(auto, saved) {
  if (!saved || !saved.length) return auto.slice();
  const present = new Set(auto);
  const out = saved.filter((k) => present.has(k));
  const placed = new Set(out);
  for (let i = 0; i < auto.length; i++) {
    const k = auto[i];
    if (placed.has(k)) continue;
    let at = -1;
    for (let j = i - 1; j >= 0 && at < 0; j--) {
      const p = out.indexOf(auto[j]);
      if (p >= 0) at = p + 1;
    }
    if (at < 0) {
      for (let j = i + 1; j < auto.length && at < 0; j++) {
        const p = out.indexOf(auto[j]);
        if (p >= 0) at = p;
      }
    }
    out.splice(at < 0 ? out.length : at, 0, k);
    placed.add(k);
  }
  return out;
}

/**
 * The order kept once blocks are on the floor (owner, 2026-12-11: 「其他项目固定后或者手动调整布局后顺序
 * 不能变了」, 「加进来的对话应该排到右边或者下面开始排，而不是挤占其他项目」): the remembered order with
 * every block never seen before added at the end, in the order `present` lists them, so a newcomer
 * lands after the others of its tier (to the right in the last row, or a new row below) and nothing
 * already placed moves, whoever is busy or quiet. `present`: the keys of the blocks on the floor now,
 * in the automatic order. The same array back when nothing is new. Beyond `max` keys, the oldest
 * blocks that are away go first.
 */
export function keepOrder(saved, present, max = MAX_ORDER) {
  const list = Array.isArray(saved) ? saved : [];
  const have = new Set(list);
  const fresh = [];
  for (const k of present || []) {
    if (!k || k === 'lounge' || have.has(k)) continue;
    have.add(k);
    fresh.push(k);
  }
  if (!fresh.length) return list;
  const out = list.concat(fresh);
  const here = new Set(present);
  for (let i = 0; out.length > max && i < out.length; ) {
    if (here.has(out[i])) i++;
    else out.splice(i, 1);
  }
  const capped = out.slice(0, max);
  // Over the cap the newest blocks are cut again each time: the same contents are no change.
  if (capped.length === list.length && capped.every((k, i) => k === list[i])) return list;
  return capped;
}

/**
 * The list to save after the owner moved something: the new order of what is on the floor, with
 * the blocks that are away (a quiet project hidden for now, a computer that is off) kept right
 * after the block they used to follow, so they come back to their place. At most MAX_ORDER keys;
 * the oldest away blocks go first.
 */
export function rememberOrder(current, oldSaved, max = MAX_ORDER) {
  const present = new Set(current);
  const out = current.slice();
  let prev = null;
  for (const k of oldSaved || []) {
    if (present.has(k)) {
      prev = k;
      continue;
    }
    if (out.includes(k)) continue;
    const at = prev ? out.indexOf(prev) + 1 : 0;
    out.splice(at, 0, k);
    prev = k;
  }
  while (out.length > max) {
    let i = out.length - 1;
    while (i >= 0 && present.has(out[i])) i--;
    if (i < 0) break;
    out.splice(i, 1);
  }
  return out.slice(0, max);
}

/** The tier of a block key: 'rooms' (buddy rooms, on top), 'teams' (everything below) or 'lounge'. */
export function tierOfKey(key) {
  if (key === 'lounge') return 'lounge';
  return typeof key === 'string' && key.startsWith('c:') ? 'rooms' : 'teams';
}

/** Where a block stands within its tier: { pos (1-based), n }. */
export function tierPosition(order, key) {
  const tier = tierOfKey(key);
  const list = (order || []).filter((k) => tierOfKey(k) === tier);
  return { pos: list.indexOf(key) + 1, n: list.length, tier };
}

/**
 * Move one key by `delta` places among the blocks of its own tier (keyboard: arrow keys, Home and
 * End). Blocks of the other tier keep their places in the list.
 */
export function moveInTier(order, key, delta) {
  const tier = tierOfKey(key);
  const at = [];
  order.forEach((k, i) => {
    if (tierOfKey(k) === tier) at.push(i);
  });
  const moved = moveBy(at.map((i) => order[i]), key, delta);
  const out = order.slice();
  at.forEach((i, j) => (out[i] = moved[j]));
  return out;
}

/** Move one key by `delta` places (keyboard: arrow keys). */
export function moveBy(order, key, delta) {
  const i = order.indexOf(key);
  if (i < 0 || !delta) return order.slice();
  const j = Math.max(0, Math.min(order.length - 1, i + delta));
  const out = order.slice();
  out.splice(i, 1);
  out.splice(j, 0, key);
  return out;
}

/** Move `key` right before (or after) `target` (drag and drop). */
export function moveNextTo(order, key, target, after) {
  if (key === target || !order.includes(key) || !order.includes(target)) return order.slice();
  const out = order.filter((k) => k !== key);
  const t = out.indexOf(target);
  out.splice(after ? t + 1 : t, 0, key);
  return out;
}

/**
 * Where a dragged block would land, for a point in tiles: next to the block under the point, or
 * the nearest block when the point is in a corridor; the left or right half of that block decides
 * before / after. Whether that puts it in the same row is up to the floor plan (blocks share a row
 * when they fit); the page works that out and says so. Null over the dragged block itself.
 * Over a block of the other tier, or over the lounge, nothing can land: { blocked, tier } says
 * which tier the point is in, so the page can say why. Returns { key, after }.
 */
export function dropTarget(zones, tx, ty, dragKey) {
  const tier = tierOfKey(dragKey);
  const all = (zones || []).filter((z) => z.key || z.kind === 'lounge');
  if (!all.length) return null;
  const tierOfZone = (z) => (z.key ? tierOfKey(z.key) : 'lounge');
  const inside = all.find((b) => tx >= b.x && tx < b.x + b.w && ty >= b.y && ty < b.y + b.h);
  if (inside && tierOfZone(inside) !== tier) return { blocked: true, tier: tierOfZone(inside) };
  if (!inside) {
    // In a corridor: refused only within another tier's band (from its top row to its bottom row).
    for (const t of ['rooms', 'lounge', 'teams']) {
      if (t === tier) continue;
      const band = all.filter((z) => tierOfZone(z) === t);
      if (!band.length) continue;
      const top = Math.min(...band.map((z) => z.y));
      const bottom = Math.max(...band.map((z) => z.y + z.h));
      if (ty >= top && ty < bottom) return { blocked: true, tier: t };
    }
  }
  let z = inside;
  if (!z) {
    let best = Infinity;
    for (const b of all) {
      if (tierOfZone(b) !== tier) continue;
      const dx = tx < b.x ? b.x - tx : tx > b.x + b.w ? tx - b.x - b.w : 0;
      const dy = ty < b.y ? b.y - ty : ty > b.y + b.h ? ty - b.y - b.h : 0;
      const d = dx * dx + dy * dy;
      if (d < best) {
        best = d;
        z = b;
      }
    }
  }
  if (!z || z.key === dragKey) return null;
  return { key: z.key, after: tx >= z.x + z.w / 2 };
}

/**
 * Which row a moved block ends up in, relative to the block it was dropped next to, from the
 * zones of the floor plan built with the new order: 'same', 'above' or 'below'.
 */
export function rowOutcome(zones, key, target) {
  const a = (zones || []).find((z) => z.key === key);
  const b = (zones || []).find((z) => z.key === target);
  if (!a || !b) return null;
  return a.y === b.y ? 'same' : a.y < b.y ? 'above' : 'below';
}
