// The owner's own office (owner, 2026-12-10: 「你自己也坐进办公室：加一间你自己的办公室，用形象库里的一个
// 形象当你。谁在等你，谁就走到你门口排队，先等的排前面，点队伍里的人就打开他的详情」): who stands in the
// line at its door and in what order, and how the owner looks until they pick a look of their own in
// the look library ("Set as me": kept with everyone's looks under model.js ME_LOOK). The office is
// part of the floor plan (layout.js placeMe), behavior.js walks the line (Office.setQueue) and
// render.js draws the owner at their desk. Pure, for tests.

import { needsOwner } from './model.js';

/**
 * The owner as the office draws them before they pick a look: a plain little person in a white
 * shirt and dark trousers, short dark hair, nothing else (a sprites.js paintCharacter look).
 */
export const OWNER_LOOK = Object.freeze({
  skin: '#f6d7bf',
  hair: '#2b2525',
  style: 'short',
  clothes: '#eeebe4',
  trim: '#9aa3ad',
  pants: '#3c4252',
  accessory: 'none',
  badge: false,
  gender: 'm',
  clip: null,
});

/**
 * Who is waiting for the owner, in the order they line up at the door: the people the "waiting for
 * you" count counts (status awaiting: a question or a confirmation for the owner, and not a request
 * someone else already shows, model.js needsOwner), who has waited longest first, then by id, so
 * the order never flips back and forth. How long someone has waited is counted from lastActivityAt,
 * the last thing they did before asking (the hover card's "waiting N min" too); someone without one
 * queues last. `present`: only these ids (people the office draws: not an empty desk, not a helper
 * folded into a "+N" badge). Returns entity ids.
 */
export function ownerQueue(model, present = null) {
  if (!model || !model.entities) return [];
  const since = (e) => (Number.isFinite(e.lastActivityAt) && e.lastActivityAt > 0 ? e.lastActivityAt : Infinity);
  const list = [];
  for (const e of model.entities.values()) {
    if (e.status !== 'awaiting' || e.quiet || !needsOwner(e, model.entities)) continue;
    if (present && !present.has(e.id)) continue;
    list.push(e);
  }
  list.sort((a, b) => since(a) - since(b) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return list.map((e) => e.id);
}
