// What happened while you were away. The office is looked at while it is in sight and either focused or used (pointer, keys, wheel) in the
// last minute. Back after longer than AWAY_MS, a card sums up what happened. app.js keeps the clock and draws the card.

import { formatDuration } from '../shared/util.js';
import { needsOwner } from './model.js';
import { waitedMs } from './cues.js';

/** Away at least this long (ms) before the card shows. */
export const AWAY_MS = 15 * 60000;
/** The same with demo data. */
export const AWAY_DEMO_MS = 20000;
/** In sight but neither focused nor touched for this long (ms): no longer looked at. */
export const PRESENCE_GRACE_MS = 60000;
/** The card folds away by itself after this (ms), unless the pointer or the keyboard is on it. */
export const AWAY_CARD_MS = 30000;
/** How long the line at the door waves when the owner is back (ms). */
export const GREET_MS = 3500;

/** Whether the owner is looking at the office now. */
export function present({ visible, focused, lastInputAt, now }) {
  if (!visible) return false;
  return Boolean(focused) || (Number.isFinite(lastInputAt) && now - lastInputAt < PRESENCE_GRACE_MS);
}

/**
 * When the owner last looked at the office. check() is called every second and on every input; once they are back after at least
 * `threshold` ms it returns { since, until }, else null.
 */
export class Presence {
  constructor(now) {
    this.lastPresentAt = now;
  }

  check(isPresent, now, threshold) {
    if (!isPresent) return null;
    const since = this.lastPresentAt;
    this.lastPresentAt = now;
    return now - since >= threshold ? { since, until: now } : null;
  }
}

const nameOf = (e) => (e.kind === 'companion' ? e.name : e.title) || '';
const counted = (e) => Boolean(e) && e.kind !== 'worker' && !e.quiet; // specialists help someone already counted

/**
 * What happened between `since` and `until`: done and errors [{ id, name }], waiting [{ id, name, ms }] the longest first. `before`:
 * everyone's status when the owner left (id → status); `events`: what the page saw change meanwhile ({ id, name, kind: 'done' | 'error', at
 * }). Failures count as in the top bar (needsOwner); specialists and empty desks never do.
 */
export function awaySummary({ since, until, before = new Map(), events = [], model }) {
  const done = new Map();
  const errors = new Map();
  for (const ev of events) {
    if (!ev || !(ev.at > since && ev.at <= until)) continue;
    if (ev.kind === 'done') done.set(ev.id, ev.name || '');
    else if (ev.kind === 'error') errors.set(ev.id, ev.name || '');
  }
  const entities = model && model.entities ? model.entities : new Map();
  const waiting = [];
  for (const e of entities.values()) {
    if (!counted(e)) continue;
    const was = before.get(e.id);
    const since_ = (e.lastActivityAt || 0) > since;
    if (e.status === 'done' && was !== 'done' && since_) done.set(e.id, nameOf(e));
    if (e.status === 'error' && was !== 'error' && since_ && needsOwner(e, entities)) errors.set(e.id, nameOf(e));
    if (e.status === 'awaiting' && needsOwner(e, entities)) waiting.push({ id: e.id, name: nameOf(e), ms: waitedMs(e, until) });
  }
  waiting.sort((a, b) => b.ms - a.ms || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const list = (m) => [...m].map(([id, name]) => ({ id, name }));
  const out = { since, until, done: list(done), errors: list(errors), waiting };
  out.any = Boolean(out.done.length || out.errors.length || out.waiting.length);
  return out;
}

/** How long, in words; in seconds under a minute (the demo). */
export function awayTime(ms, t, lang = 'zh') {
  const s = Math.max(0, Math.round(ms / 1000));
  return s < 60 ? t('away_seconds', { n: s }) : formatDuration(ms, lang);
}

/** The card: { title, rows: [{ key: 'done' | 'errors' | 'waiting', text, ids }] }, only the rows with someone in them. */
export function awayCard(sum, t, lang = 'zh') {
  const rows = [];
  const one = (list) => (list.length === 1 && list[0].name ? list[0].name : '');
  if (sum.done.length) rows.push({ key: 'done', ids: sum.done.map((x) => x.id), text: one(sum.done) ? t('away_done_one', { name: one(sum.done) }) : t('away_done', { n: sum.done.length }) });
  if (sum.errors.length) rows.push({ key: 'errors', ids: sum.errors.map((x) => x.id), text: one(sum.errors) ? t('away_errors_one', { name: one(sum.errors) }) : t('away_errors', { n: sum.errors.length }) });
  if (sum.waiting.length) {
    const time = awayTime(sum.waiting[0].ms, t, lang);
    rows.push({
      key: 'waiting',
      ids: sum.waiting.map((x) => x.id),
      text: one(sum.waiting) ? t('away_waiting_one', { name: one(sum.waiting), time }) : t('away_waiting', { n: sum.waiting.length, time }),
    });
  }
  return { title: t('away_title', { time: awayTime(sum.until - sum.since, t, lang) }), rows };
}
