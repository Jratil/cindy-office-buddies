// What happened while you were away (owner, 2026-12-11: 「你不在时发生了什么：离开办公室超过 15 分钟再回来，
// 角上弹一张小卡片……点哪一行就跳到对应的人……回来时，门口排队的人朝你挥挥手」). The page counts as
// looked at while it is in sight and either focused or used (pointer, keys, wheel) in the last
// minute: hidden (another tab, the sidebar closed, Cindy minimised), or in sight but untouched while
// the owner works elsewhere (Cindy's window behind another, or typing in Cindy's chat beside the
// sidebar) for longer than AWAY_MS counts as away. Back, the card says what was done, what failed and
// who waits for you now, and whoever stands in the line at the door waves (behavior.js greet). Pure,
// for tests; app.js keeps the clock and draws the card.

import { formatDuration } from './util.js';
import { needsOwner } from './model.js';
import { waitedMs } from './cues.js';

/** Away at least this long (ms) before the card shows. */
export const AWAY_MS = 15 * 60000;
/** With demo data, so it can be seen within a minute (owner: 「演示数据里要能在一分钟内看到」). */
export const AWAY_DEMO_MS = 20000;
/** In sight but untouched this long (ms) while not focused: no longer looked at. */
export const PRESENCE_GRACE_MS = 60000;
/** The card folds away by itself after this (ms), unless the pointer or the keyboard is on it. */
export const AWAY_CARD_MS = 30000;
/** How long the line at the door waves when the owner is back (ms). */
export const GREET_MS = 3500;

/** Whether the owner is looking at the office now (see above). */
export function present({ visible, focused, lastInputAt, now }) {
  if (!visible) return false;
  return Boolean(focused) || (Number.isFinite(lastInputAt) && now - lastInputAt < PRESENCE_GRACE_MS);
}

/**
 * Keeps when the owner last looked at the office. check(isPresent, now, threshold) is called often
 * (every second, and on the page's visibility, focus and input): while present it moves on, and when
 * the owner is present again after at least `threshold` ms it returns { since, until } — when they
 * were last there, and now; else null.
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
 * What happened between `since` and `until`: { done, errors, waiting, any }. `before`: everyone's
 * status when the owner left (id → status); `events`: what the page saw change meanwhile ({ id,
 * name, kind: 'done' | 'error', at }, while it kept getting snapshots out of sight); `model` now.
 * done / errors: [{ id, name }] who finished or failed in that time (seen changing, or done or failed
 * now and not when the owner left, with activity since); a failure counts as the top bar counts it
 * (not one someone else already shows). waiting: [{ id, name, ms }] who waits for you now, longest
 * first (the line at the door). Specialists and empty desks never count.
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

/** How long, in words: seconds under a minute (the demo's 20 s away), else as the cards say it. */
export function awayTime(ms, t, lang = 'zh') {
  const s = Math.max(0, Math.round(ms / 1000));
  return s < 60 ? t('away_seconds', { n: s }) : formatDuration(ms, lang);
}

/**
 * The card's words: { title, rows: [{ key: 'done' | 'errors' | 'waiting', text, ids }] } — only the
 * rows with someone in them; one person is named. `t` from i18n.js, `lang` 'zh' or 'en'.
 */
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
