// Helpers (specialists: native sub-agents and team workers) sit on the stools beside the desk of
// the person they help. A desk has a fixed number of stools (the floor plan never grows for
// helpers); when they are full, the other helpers are not drawn and do not wait at the door: they
// fold into a "+N" badge by the last stool. Pure functions so they can be tested.

import { STATUS_PRIORITY } from './model.js';

const urgency = (e) => STATUS_PRIORITY[e.status] ?? 9;

/**
 * Who sits and who folds, desk by desk. Helpers already on a stool keep it; free stools go to the
 * helpers who came first. Returns:
 *   seated   Set of helper ids that get a stool (drawn as people)
 *   folded   Map parent id → helpers without a stool (most urgent first)
 *   byParent Map parent id → all helpers of that desk (most urgent first, then by arrival)
 */
export function planHelpers(entities, desks, prevSeated = new Set()) {
  const groups = new Map();
  for (const e of entities.values()) {
    if (e.kind !== 'worker' || !e.parentId) continue;
    if (!groups.has(e.parentId)) groups.set(e.parentId, []);
    groups.get(e.parentId).push(e);
  }
  const seated = new Set();
  const folded = new Map();
  const byParent = new Map();
  const arrival = (a, b) => (a.startedAt || 0) - (b.startedAt || 0) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  for (const [pid, list] of groups) {
    const d = desks && desks.get(pid);
    const stools = d && d.stools ? d.stools.length : 0;
    const order = list.slice().sort((a, b) => Number(prevSeated.has(b.id)) - Number(prevSeated.has(a.id)) || arrival(a, b));
    order.slice(0, stools).forEach((w) => seated.add(w.id));
    const rest = order.slice(stools).sort((a, b) => urgency(a) - urgency(b) || arrival(a, b));
    if (rest.length) folded.set(pid, rest);
    byParent.set(pid, list.slice().sort((a, b) => urgency(a) - urgency(b) || arrival(a, b)));
  }
  return { seated, folded, byParent };
}

/** The colour of a "+N" badge: 'awaiting' or 'error' when a folded helper needs the owner, else null. */
export function foldStatus(list) {
  let best = null;
  for (const w of list || []) {
    if (w.status !== 'awaiting' && w.status !== 'error') continue;
    if (best == null || STATUS_PRIORITY[w.status] < STATUS_PRIORITY[best]) best = w.status;
  }
  return best;
}
