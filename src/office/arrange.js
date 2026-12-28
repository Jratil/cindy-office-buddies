// The order of the office's blocks (buddies, project areas, other computers), by their keys. A block moves only within its own tier: the
// buddies on top, the project areas below, the lounge between them fixed. Keys are short hashes, so a saved order says nothing about the
// machine it came from.

import { hashStr } from '../shared/util.js';

export const MAX_ORDER = 100; // including blocks that are away for now
const KEY_RE = /^(?:[cpr]:[0-9a-z]{1,8}|standalone|orca)$/;

const h = (s) => (hashStr(String(s)) >>> 0).toString(36);

/** The stable key of a team's block; '' for none. */
export function blockKey(team) {
  if (!team) return '';
  if (team.kind === 'companion') return 'c:' + h(team.companionId || team.id);
  if (team.kind === 'project') return 'p:' + h(team.path || team.id);
  if (team.kind === 'remote') return 'r:' + h(team.deviceId || team.id);
  if (team.kind === 'standalone') return 'standalone';
  if (team.kind === 'orca') return 'orca';
  return '';
}

/** A saved order as read from storage: only well-formed keys, no repeats, bounded. */
export function validateOrder(x) {
  if (!Array.isArray(x)) return [];
  const out = [];
  const seen = new Set();
  for (const k of x) {
    if (typeof k !== 'string' || k.length > 16 || !KEY_RE.test(k) || seen.has(k)) continue;
    seen.add(k);
    out.push(k);
    if (out.length >= MAX_ORDER) break;
  }
  return out;
}

/**
 * The order to draw: blocks the saved order knows keep it; one it does not know goes next to its neighbour in the automatic order. Keys of
 * blocks that are away are skipped here and stay in the saved list.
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
 * The saved order with every block never seen before added at the end, in the order `present` lists them (the automatic one), so that
 * nothing already placed moves. The same array back when nothing is new. Beyond MAX_ORDER the oldest blocks that are away go first.
 */
export function keepOrder(saved, present) {
  const list = Array.isArray(saved) ? saved : [];
  const have = new Set(list);
  const fresh = [];
  for (const k of present || []) {
    if (!k || have.has(k)) continue;
    have.add(k);
    fresh.push(k);
  }
  if (!fresh.length) return list;
  const out = list.concat(fresh);
  const here = new Set(present);
  for (let i = 0; out.length > MAX_ORDER && i < out.length; ) {
    if (here.has(out[i])) i++;
    else out.splice(i, 1);
  }
  const capped = out.slice(0, MAX_ORDER);
  // Over the cap the newest blocks are cut again each time: the same contents are no change.
  if (capped.length === list.length && capped.every((k, i) => k === list[i])) return list;
  return capped;
}

/**
 * The list to save after the owner moved something: `current`, with the blocks that are away kept right after the one they used to follow,
 * so that they come back to their place. Beyond MAX_ORDER the oldest of those go first.
 */
export function rememberOrder(current, oldSaved) {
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
  while (out.length > MAX_ORDER) {
    let i = out.length - 1;
    while (i >= 0 && present.has(out[i])) i--;
    if (i < 0) break;
    out.splice(i, 1);
  }
  return out.slice(0, MAX_ORDER);
}

/** The tier of a block key: 'rooms' (the buddies) or 'teams'. */
export function tierOfKey(key) {
  return typeof key === 'string' && key.startsWith('c:') ? 'rooms' : 'teams';
}

/** Where a block stands within its tier; `pos` counts from 1. */
export function tierPosition(order, key) {
  const tier = tierOfKey(key);
  const list = (order || []).filter((k) => tierOfKey(k) === tier);
  return { pos: list.indexOf(key) + 1, n: list.length, tier };
}

/** One key moved by `delta` places among the blocks of its own tier; the other tier keeps its places. */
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

export function moveBy(order, key, delta) {
  const i = order.indexOf(key);
  if (i < 0 || !delta) return order.slice();
  const j = Math.max(0, Math.min(order.length - 1, i + delta));
  const out = order.slice();
  out.splice(i, 1);
  out.splice(j, 0, key);
  return out;
}

/** `key` moved right before (or after) `target`. */
export function moveNextTo(order, key, target, after) {
  if (key === target || !order.includes(key) || !order.includes(target)) return order.slice();
  const out = order.filter((k) => k !== key);
  const t = out.indexOf(target);
  out.splice(after ? t + 1 : t, 0, key);
  return out;
}

/**
 * Where a dragged block would land for a point in tiles: { key, after }, next to the block under the point (a buddy also has the desks in
 * front, `also`: office/benches.js), or to the nearest one in a corridor; the half of that block the point is in decides before or after.
 * Null over the dragged block itself. Over another tier, the shared desks (`fixed`) or the collab island (`orca`) nothing can land:
 * { blocked, tier }, so that the page can say why.
 */
export function dropTarget(zones, tx, ty, dragKey) {
  const tier = tierOfKey(dragKey);
  const all = (zones || []).filter((z) => z.key || (z.kind === 'lounge' && !z.extra));
  if (!all.length) return null;
  const tierOfZone = (z) => (z.fixed ? (z.kind === 'orca' ? 'orca' : 'fixed') : z.key ? tierOfKey(z.key) : 'lounge');
  const on = (r) => tx >= r.x && tx < r.x + r.w && ty >= r.y && ty < r.y + r.h;
  const inside = all.find((z) => on(z) || (z.also || []).some(on));
  if (inside && tierOfZone(inside) !== tier) return { blocked: true, tier: tierOfZone(inside) };
  if (!inside) {
    // In a corridor: refused only within another tier's band.
    for (const t of ['rooms', 'lounge', 'teams']) {
      if (t === tier) continue;
      const band = all.filter((z) => tierOfZone(z) === t).flatMap((z) => [z, ...(z.also || [])]);
      if (!band.length) continue;
      const top = Math.min(...band.map((z) => z.y));
      const bottom = Math.max(...band.map((z) => z.y + z.h));
      if (ty < top || ty >= bottom) continue;
      // The lounge can stand beside the desks: then only on its own side.
      if (t === 'lounge' && (tx < Math.min(...band.map((z) => z.x)) - 1 || tx >= Math.max(...band.map((z) => z.x + z.w)) + 1)) continue;
      return { blocked: true, tier: t };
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

/** Which row a moved block is in, seen from the one it was dropped next to: 'same', 'above' or 'below' (zones of the new plan). */
export function rowOutcome(zones, key, target) {
  const a = (zones || []).find((z) => z.key === key);
  const b = (zones || []).find((z) => z.key === target);
  if (!a || !b) return null;
  return a.y === b.y ? 'same' : a.y < b.y ? 'above' : 'below';
}
