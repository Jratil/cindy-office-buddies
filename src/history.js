// What the office knows of the past (owner, 2026-12-11: 「年度报告」 and 「桌子越用越有样子」). The
// logic page counts over Cindy's session list (stats.js) and sends the counts with every snapshot as
// `stats`; this module is what the views need of them: the desk tiers, a buddy's or a project's days
// in the office, which year's report the More menu offers, and the stats part of a snapshot, read
// defensively (a report is drawn from it, so every field is checked here once). Pure functions; safe
// in the view, the logic page and tests.
//
// The snapshot's stats part, as the logic page sends it:
//   { state: 'loading' | 'ok' | 'error' | 'denied' | 'unsupported', at (ms, when counted),
//     buddies: { [companionId]: { n, since } }, projects: { [project path]: { n, since } },
//     reports: { [year]: report } }
// n: tasks done (see stats.js for what counts), since: ms of the first day in the office. A report:
//   { year, tasks, chats, days, months: [12 numbers], busiestDay: { date: 'YYYY-MM-DD', n },
//     busiestMonth: { month: 1–12, n }, latest: { at, title, task }, longest: { at, title, n, task },
//     first: { at, title, task }, buddies: [{ id, name, n }], projects: [{ path, name, n }],
//     models: [{ id, n }] }
// tasks: project tasks opened that year, chats: every other conversation; latest: the one opened
// latest in the day (a start before 5 am counts as the night before); longest: the most messages;
// buddies / projects / models: the three found most often, most first. Any of the objects may be null.

const DAY = 24 * 3600 * 1000;

/**
 * Tasks done → what a desk has (owner, 2026-12-11): 10 a pothos, 50 a second screen, 200 a little
 * trophy, 1000 a gold keyboard. Each comes on top of the ones before.
 */
export const DESK_TIERS = Object.freeze([10, 50, 200, 1000]);
export const DESK_THINGS = Object.freeze(['pothos', 'dualScreen', 'trophy', 'goldKeyboard']);

/** How many of DESK_TIERS `n` tasks have reached: 0 (a plain desk) to 4 (everything). */
export function deskTier(n) {
  const v = Number(n);
  if (!Number.isFinite(v)) return 0;
  let tier = 0;
  for (const k of DESK_TIERS) if (v >= k) tier++;
  return tier;
}

/**
 * When a buddy came, from its id: Cindy names a buddy `bot_<the time it was made, 13 digits of ms>_…`.
 * Null for any other id (the first buddy, cindy-default, has none: stats.js then takes the day of
 * its first conversation).
 */
export function buddyIdTime(id) {
  const m = typeof id === 'string' ? id.match(/^bot_(\d{13})_/) : null;
  if (!m) return null;
  const t = Number(m[1]);
  return t >= 1e12 && t < 4e12 ? t : null;
}

/** Calendar days in the office, the first day counted as day 1 (local time): came today → 1. 0 when unknown. */
export function daysIn(since, now) {
  if (!Number.isFinite(since) || !Number.isFinite(now) || since <= 0 || since > now) return 0;
  const a = new Date(since);
  const b = new Date(now);
  const days = Math.round((Date.UTC(b.getFullYear(), b.getMonth(), b.getDate()) - Date.UTC(a.getFullYear(), a.getMonth(), a.getDate())) / DAY);
  return Math.max(1, days + 1);
}

/** Which year's report the More menu offers on `date`: this year so far; in January, last year's. */
export function reportYear(date) {
  return date.getMonth() === 0 ? date.getFullYear() - 1 : date.getFullYear();
}

const STATES = new Set(['loading', 'ok', 'error', 'denied', 'unsupported']);
const isObj = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v);
const count = (v) => (Number.isSafeInteger(v) && v >= 0 ? v : null);
const time = (v) => (Number.isFinite(v) && v > 0 ? v : null);
const text = (v, max = 80) => (typeof v === 'string' ? Array.from(v.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim()).slice(0, max).join('') : '');

function counts(raw) {
  const out = new Map();
  if (!isObj(raw)) return out;
  for (const [key, v] of Object.entries(raw)) {
    if (!key || key.length > 600 || !isObj(v)) continue;
    const n = count(v.n);
    const since = time(v.since);
    if (n !== null || since !== null) out.set(key, { n, since });
  }
  return out;
}

/** A report from the snapshot, every field checked (see the top); null when it is not one. */
export function cleanReport(r) {
  if (!isObj(r) || !Number.isSafeInteger(r.year)) return null;
  const at = (o) => (isObj(o) && time(o.at) !== null ? o : null);
  // The three most found: buddies and projects with a name to show, models by their id alone.
  const top = (list, key, named) =>
    (Array.isArray(list) ? list : [])
      .filter((x) => isObj(x) && count(x.n) && typeof x[key] === 'string' && x[key])
      .slice(0, 3)
      .map((x) => (named ? { [key]: text(x[key], 600), name: text(x.name, 60), n: x.n } : { [key]: text(x[key], 600), n: x.n }));
  const months = Array.from({ length: 12 }, (_, i) => (Array.isArray(r.months) ? count(r.months[i]) || 0 : 0));
  const day = isObj(r.busiestDay) && /^\d{4}-\d{2}-\d{2}$/.test(r.busiestDay.date) && count(r.busiestDay.n) ? { date: r.busiestDay.date, n: r.busiestDay.n } : null;
  const month = isObj(r.busiestMonth) && Number.isSafeInteger(r.busiestMonth.month) && r.busiestMonth.month >= 1 && r.busiestMonth.month <= 12 && count(r.busiestMonth.n) ? { month: r.busiestMonth.month, n: r.busiestMonth.n } : null;
  const latest = at(r.latest);
  const longest = at(r.longest) && count(r.longest.n) ? r.longest : null;
  const first = at(r.first);
  return {
    year: r.year,
    tasks: count(r.tasks) || 0,
    chats: count(r.chats) || 0,
    days: count(r.days) || 0,
    months,
    busiestDay: day,
    busiestMonth: month,
    latest: latest ? { at: latest.at, title: text(latest.title), task: latest.task === true } : null,
    longest: longest ? { at: longest.at, title: text(longest.title), n: longest.n, task: longest.task === true } : null,
    first: first ? { at: first.at, title: text(first.title), task: first.task === true } : null,
    buddies: top(r.buddies, 'id', true),
    projects: top(r.projects, 'path', true),
    models: top(r.models, 'id', false),
  };
}

/**
 * The stats part of a snapshot, checked: { state, at, buddies: Map, projects: Map, reports: Map
 * year → report }, or null when the snapshot has none (an older logic page).
 */
export function statsPart(raw) {
  if (!isObj(raw)) return null;
  const reports = new Map();
  if (isObj(raw.reports)) {
    for (const [y, r] of Object.entries(raw.reports)) {
      const clean = /^\d{4}$/.test(y) ? cleanReport(r) : null;
      if (clean && clean.year === Number(y)) reports.set(clean.year, clean);
    }
  }
  return {
    state: STATES.has(raw.state) ? raw.state : 'error',
    at: time(raw.at) || 0,
    buddies: counts(raw.buddies),
    projects: counts(raw.projects),
    reports,
  };
}

/**
 * What a team's desk has: { n (tasks done, null while not counted yet), since (ms of its first day,
 * null when unknown), tier (deskTier) }, or null when nothing is known. A buddy's first day is the
 * one in its id (buddyIdTime) when there is one, else the counted one; a project's, the day of its
 * first task. `stats`: statsPart(); `kind`: 'buddy' (key: companion id) or 'project' (key: its path).
 */
export function deskFacts(stats, kind, key) {
  const row = stats ? (kind === 'buddy' ? stats.buddies : stats.projects).get(key) : null;
  const n = row ? row.n : null;
  const since = (kind === 'buddy' ? buddyIdTime(key) : null) || (row ? row.since : null);
  if (n === null && since === null) return null;
  return { n, since, tier: deskTier(n || 0) };
}
