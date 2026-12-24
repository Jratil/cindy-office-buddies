// New colleagues, new projects and anniversaries. What is "new" comes from when a thing was really made (office/history.js deskFacts; a
// project's first task), never from when the office first saw it: reinstalling the plugin makes nobody new.

import { daysIn } from './history.js';

/** Made this recently (ms) and showing up while the office is open: they walk (their desk is carried) in. */
export const ARRIVAL_MS = 10 * 60000;
/** The welcome banner hangs this long after a buddy was made. */
export const WELCOME_MS = 24 * 3600000;
/** The newcomer's box stays on their desk this long after they were made. */
export const BOX_MS = 2 * 3600000;
/** How long the idle stand and clap for a new colleague. */
export const CLAP_MS = 1600;
/** The first day counts as day 1, as in the desks' "here N days". */
export const HUNDRED_DAYS = 100;

/** A time as ms from a number or an ISO string; null when it is neither. */
export function timeOf(v) {
  if (typeof v === 'number') return Number.isFinite(v) && v > 0 ? v : null;
  if (typeof v !== 'string' || !v) return null;
  const t = Date.parse(v);
  return Number.isFinite(t) && t > 0 ? t : null;
}

/**
 * The anniversary today: { kind: 'days', n: 100 } on the 100th day, { kind: 'years', n } on each whole year (for 29 February on the 28th in
 * other years), else null.
 */
export function anniversaryOf(since, now) {
  const days = daysIn(since, now);
  if (days < 2) return null;
  if (days === HUNDRED_DAYS) return { kind: 'days', n: HUNDRED_DAYS };
  const a = new Date(since);
  const b = new Date(now);
  const years = b.getFullYear() - a.getFullYear();
  if (years < 1 || b.getMonth() !== a.getMonth()) return null;
  const leapDay = a.getMonth() === 1 && a.getDate() === 29;
  const day = leapDay && new Date(b.getFullYear(), 1, 29).getMonth() !== 1 ? 28 : a.getDate();
  return b.getDate() === day ? { kind: 'years', n: years } : null;
}

export function justMade(since, now) {
  return Number.isFinite(since) && since > 0 && since <= now && now - since <= ARRIVAL_MS;
}

/** A buddy who walks in now, box in hand. */
export function isArrival(e, now) {
  return Boolean(e && e.kind === 'companion' && justMade(e.since, now));
}

/** A project whose desk is carried in now: its first task was opened a few minutes ago. */
export function isNewProject(team, now) {
  return Boolean(team && team.kind === 'project' && justMade(team.since, now));
}

export function hasBox(e, now) {
  return Boolean(e && e.kind === 'companion' && Number.isFinite(e.since) && e.since <= now && now - e.since < BOX_MS);
}

/** The names on the welcome banner now: the newest first, at most two. */
export function welcomeNames(entities, now) {
  const out = [];
  for (const e of entities || []) {
    if (e && e.kind === 'companion' && Number.isFinite(e.since) && e.since <= now && now - e.since < WELCOME_MS) out.push(e);
  }
  return out.sort((p, q) => q.since - p.since).slice(0, 2).map((e) => e.name);
}

/** Who claps for a new colleague: anyone idle or done. */
export function claps(e) {
  return Boolean(e && (e.status === 'idle' || e.status === 'done'));
}

/** What is said of a buddy's day: their 100th day, an anniversary, that they came today; '' otherwise. */
export function dayLine(e, now, t) {
  if (!e || e.kind !== 'companion') return '';
  const a = anniversaryOf(e.since, now);
  if (a) return a.kind === 'days' ? t('anniv_days', { name: e.name, n: a.n }) : t(a.n === 1 ? 'anniv_year' : 'anniv_years', { name: e.name, n: a.n });
  return daysIn(e.since, now) === 1 ? t('joined_today', { name: e.name }) : '';
}
