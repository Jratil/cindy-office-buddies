// Little scenes that tell you something without a number (owner, 2026-12-10): someone kept waiting
// stands up and waves at you, and after longer still the office cat goes and lies on their keyboard;
// work that finishes gets a stretch and a little confetti, work that fails a wisp of smoke from the
// monitor; a buddy carries a file to the desk of a task it sends, and the result is carried back to
// the buddy's desk when the task is done. The timing rules live here, pure, so they can be tested
// and used elsewhere (the queue at the owner's door goes by the same waits).

// ── Waiting for you ─────────────────────────────────────────────────────────────────────────
// The owner's two numbers ("等你超过 10 分钟…挥手；超过 30 分钟，橘猫会跑过去…时间还能再调"): change
// them here, nowhere else.

/** Waiting this long (ms) for you: the person stands up and waves. */
export const WAVE_AFTER_MS = 10 * 60000;
/** Waiting this long (ms): the cat goes and lies on their keyboard (the longest wait, when several). */
export const CAT_AFTER_MS = 30 * 60000;

/**
 * How long someone has been waiting for you (ms): while waiting (a "?" over their head), since
 * their last activity, as the hover card's "waited" says; 0 when not waiting or when unknown.
 */
export function waitedMs(e, now) {
  if (!e || e.status !== 'awaiting' || !(e.lastActivityAt > 0)) return 0;
  return Math.max(0, now - e.lastActivityAt);
}

/** Waited for you for at least `ms` (by default long enough to stand up and wave). */
export function waitedLong(e, now, ms = WAVE_AFTER_MS) {
  return e != null && e.status === 'awaiting' && e.lastActivityAt > 0 && waitedMs(e, now) >= ms;
}

/**
 * Who has waited longest for you, at least `minMs` (by default the cat's 30 minutes), among
 * `people` (entities), keeping only those `keep(e)` accepts; null when nobody. Equal waits: the
 * first by id, so the choice never flickers between two.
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

// ── A finish's confetti, an error's smoke ───────────────────────────────────────────────────

/** How long a stretch with confetti, or smoke and a scratch of the head, lasts (ms). */
export const MOMENT_MS = 1600;

/**
 * What a status change seen as it happens plays, once: 'cheer' when work is done, 'fuss' when it
 * fails; null for anything else, for no change, and for someone just back online (a computer waking
 * up has not finished anything).
 */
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

/** A task (or conversation) a buddy has just sent, seen arriving: the buddy brings it a file. */
export function bringsFile(e) {
  return sentWork(e) && (e.status === 'running' || e.status === 'awaiting');
}

/** A task a buddy sent that has just been done: whoever did it takes the result to the buddy's desk. */
export function returnsResult(prev, e) {
  return sentWork(e) && e.status === 'done' && momentFor(prev, e.status) === 'cheer';
}
