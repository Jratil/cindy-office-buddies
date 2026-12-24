// The plugin's one /kv object: the pages' switches, the order of the blocks, the looks, the requirements, and who sent
// which task. The host stores it whole and the last write wins, so every write reads it, changes its own fields and writes
// it back, inside a lock the plugin's pages share (Web Locks). The title-bar view, on an origin of its own, has the logic
// page take that lock (host/viewtool.js).

import { isObj } from '../shared/util.js';

export const KV_LOCK = 'office-buddies-kv';

/** The stored object ({} when there is none). Throws when it cannot be read. */
export async function readKv(fetchFn) {
  const r = await fetchFn('/kv');
  if (r && r.ok === false) throw new Error('KV_READ_' + r.status);
  const j = await r.json();
  return isObj(j) ? j : {};
}

/**
 * Changes some fields of the stored object and keeps the others. `patch`: the fields (undefined deletes one), or a function of
 * the current object that returns them, or null to write nothing. When the current object cannot be read nothing is written
 * either: that would wipe it. A write the host refuses throws. Returns the object written, or null.
 */
export async function updateKv(patch, { fetchFn, locks = null }) {
  const run = async () => {
    const cur = await readKv(fetchFn);
    const fields = typeof patch === 'function' ? patch(cur) : patch;
    if (!fields) return null;
    const next = { ...cur };
    for (const [k, v] of Object.entries(fields)) {
      if (v === undefined) delete next[k];
      else next[k] = v;
    }
    const r = await fetchFn('/kv', { method: 'PUT', body: JSON.stringify(next) });
    if (r && r.ok === false) throw new Error('KV_WRITE_' + r.status);
    return next;
  };
  if (locks && typeof locks.request === 'function') return locks.request(KV_LOCK, run);
  return run();
}

/** Web Locks when the page has them (the plugin's pages share one origin). */
export function pageLocks() {
  return typeof navigator !== 'undefined' && navigator.locks && typeof navigator.locks.request === 'function' ? navigator.locks : null;
}
