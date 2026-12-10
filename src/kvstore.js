// The plugin's one /kv object holds the page's switches and block order and the custom looks
// (written by the view) and the "who sent this task" results (written by the logic page). The host
// stores the object whole (last write wins, no merging), so every write reads the current object,
// changes only its own fields and writes it back, inside a lock all the plugin's pages share (Web
// Locks, same origin): a switch saved by the view and results saved by the logic page never
// overwrite each other. The view in Cindy's sidebar is on an origin of its own and cannot take this
// lock itself: the logic page takes it on its behalf (viewtool.js), by this same name.

export const KV_LOCK = 'office-buddies-kv';

/** The stored object ({} when there is none). Throws when it cannot be read. */
export async function readKv(fetchFn) {
  const r = await fetchFn('/kv');
  if (r && r.ok === false) throw new Error('KV_READ_' + r.status);
  const j = await r.json();
  return j && typeof j === 'object' && !Array.isArray(j) ? j : {};
}

/**
 * Change some fields of the stored object and keep all the others. `patch` holds the fields to
 * change (undefined deletes one), or is a function of the current object that returns them, or
 * null to write nothing: a choice that depends on what is stored is then made inside the lock
 * (custom looks check their room this way). Nothing is written when the current object cannot be
 * read (writing then would wipe what the other page saved); a write the host refuses throws, so
 * the caller does not take it as saved. Returns the object written (null when nothing was).
 */
export async function updateKv(patch, { fetchFn, locks = null } = {}) {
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
