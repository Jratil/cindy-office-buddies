// The owner's own office: who stands in the line at its door, and how the owner looks until they pick a look (kept under office/model.js
// ME_LOOK).

import { needsOwner } from './model.js';

/** The owner before they pick a look: white shirt, dark trousers, short dark hair (a look for office/sprites.js paintCharacter). */
export const OWNER_LOOK = Object.freeze({
  skin: '#f6d7bf',
  hair: '#2b2525',
  style: 'short',
  clothes: '#eeebe4',
  trim: '#9aa3ad',
  pants: '#3c4252',
  accessory: 'none',
  badge: false,
  clip: null,
});

/**
 * Who lines up at the owner's door, as ids: the people the "waiting for you" count counts, who has waited longest first, then by id, so
 * that the order never flips back and forth. `present`: only these ids (not an empty desk, not a folded helper).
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
