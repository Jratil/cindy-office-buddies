// When the office's little scenes play: a long wait (waving, the cat on the keyboard), someone perhaps stuck, confetti and smoke, files
// carried between desks, petting the cat.

// ── Waiting for you ─────────────────────────────────────────────────────────────────────────

/** Waiting this long for you (ms): the person stands up and waves. */
export const WAVE_AFTER_MS = 10 * 60000;
/** Waiting this long (ms): the cat lies down on their keyboard (the longest wait's). */
export const CAT_AFTER_MS = 30 * 60000;
/** At work with nothing new for this long (ms): perhaps stuck, an hourglass over their head. */
export const STUCK_AFTER_MS = 20 * 60000;

/** How long someone has been waiting for you (ms), since their last activity; 0 when not waiting or not known. */
export function waitedMs(e, now) {
  if (!e || e.status !== 'awaiting' || !(e.lastActivityAt > 0)) return 0;
  return Math.max(0, now - e.lastActivityAt);
}

export function waitedLong(e, now, ms = WAVE_AFTER_MS) {
  return e != null && e.status === 'awaiting' && e.lastActivityAt > 0 && waitedMs(e, now) >= ms;
}

/**
 * Who has waited longest for you, at least `minMs`, among those `keep` accepts; null when nobody. Equal waits: the first by id, so that the
 * choice never flickers between two.
 */
export function longestWaiter(people, now, minMs = CAT_AFTER_MS, keep = null) {
  let best = null;
  let bestMs = -1;
  for (const e of people || []) {
    if (!waitedLong(e, now, minMs) || (keep && !keep(e))) continue;
    const ms = waitedMs(e, now);
    if (ms > bestMs || (ms === bestMs && best && e.id < best.id)) {
      best = e;
      bestMs = ms;
    }
  }
  return best;
}

// ── At work, but nothing new for a long time ─────────────────────────────────────────────────
// `quietSince` is the last sign of life the logic page knows of (host/sessions.js lastMotion); without it nobody looks stuck.

/** How long someone at work has shown no sign of life (ms); 0 when not at work or not known. */
export function quietMs(e, now) {
  if (!e || e.status !== 'running' || !(e.quietSince > 0)) return 0;
  return Math.max(0, now - e.quietSince);
}

export function looksStuck(e, now) {
  return quietMs(e, now) >= STUCK_AFTER_MS;
}

/** Everyone who looks stuck, the longest quiet first: [{ e, ms }]. */
export function stuckList(people, now) {
  const out = [];
  for (const e of people || []) if (looksStuck(e, now)) out.push({ e, ms: quietMs(e, now) });
  return out.sort((a, b) => b.ms - a.ms || (a.e.id < b.e.id ? -1 : 1));
}

// ── A finish's confetti, an error's smoke ───────────────────────────────────────────────────

/** How long a stretch with confetti, or smoke and a scratch of the head, lasts (ms). */
export const MOMENT_MS = 1600;

/** What a status change plays, once: 'cheer', 'fuss' or null. Someone just back online (a computer waking up) has not finished anything. */
export function momentFor(prev, next) {
  if (!prev || prev === next || prev === 'offline') return null;
  if (next === 'done') return 'cheer';
  if (next === 'error') return 'fuss';
  return null;
}

// ── Files carried for the work a buddy sends ────────────────────────────────────────────────

/** An errand taking longer than this (ms; a long way, or a page that was hidden) is given up. */
export const ERRAND_MAX_MS = 30000;
/** Putting the file down (ms), and how long it then lies on the desk. */
export const DROP_MS = 700;
export const FILE_STAYS_MS = 6000;
/** A walk longer than this (tiles) is not worth the errand: the buddy stays put. */
export const ERRAND_MAX_STEPS = 90;

const sentWork = (e) => Boolean(e && e.delegatedById && e.kind !== 'companion' && e.kind !== 'worker');

/** A task a buddy has just sent, seen arriving: the buddy brings it a file. */
export function bringsFile(e) {
  return sentWork(e) && (e.status === 'running' || e.status === 'awaiting');
}

/** How long ago (ms) work given to someone who was there already may have been for its file still to be brought. */
export const HANDED_FRESH_MS = 3 * 60000;

/** Someone a buddy has just given more work (`before`: as they were until now): they are brought a file too. */
export function broughtMore(before, e, now) {
  return bringsFile(e) && e.handedAt > (before.handedAt || 0) && now - e.handedAt < HANDED_FRESH_MS;
}

/** A task a buddy sent that has just been done: the result is taken to the buddy's desk. */
export function returnsResult(prev, e) {
  return sentWork(e) && e.status === 'done' && momentFor(prev, e.status) === 'cheer';
}

// ── Petting the cat ──────────────────────────────────────────────────────────────────────
// Kept in /kv as { day, n }, added to inside the lock the plugin's pages share, so that two open pages add up.

export const PETS_MAX = 99999;

/** The local day `now` falls in, as 'YYYY-MM-DD'. */
export function dayKey(now) {
  const d = new Date(now);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Pets today from what is stored; another day's count, or anything odd, is 0. */
export function petsToday(stored, now) {
  const s = stored && typeof stored === 'object' && !Array.isArray(stored) ? stored : null;
  return s && s.day === dayKey(now) && Number.isInteger(s.n) && s.n > 0 ? Math.min(s.n, PETS_MAX) : 0;
}

/** What to store with `add` more pets today. */
export function addPets(stored, add, now) {
  return { day: dayKey(now), n: Math.min(PETS_MAX, petsToday(stored, now) + Math.max(0, Math.floor(Number(add) || 0))) };
}
