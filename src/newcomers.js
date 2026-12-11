// New colleagues and their anniversaries (owner, 2026-12-11: 「新同事入职、入职纪念日」): a buddy just made
// in Cindy walks in at the front door with a cardboard box, takes it to their desk and puts it down
// while whoever is idle stands up and claps, and a banner welcomes them at the door for a day; a new
// project's desk is carried in by two movers; on a buddy's 100th day, and every whole year, a cake
// on their desk and a birthday hat. What "new" is comes from when a thing was really made, never
// from when the office first saw it, so reinstalling the plugin or opening the office again does
// not make anyone new: a buddy came when their desk says (history.js deskFacts: the time in their id,
// else their first conversation), a project when its first task was opened. The rules live here,
// pure, so they can be tested.

import { daysIn } from './history.js';

/** Made this recently (ms) and showing up while the office is open: they walk (their desk is carried) in. */
export const ARRIVAL_MS = 10 * 60000;
/** The welcome banner hangs this long after a buddy was made. */
export const WELCOME_MS = 24 * 3600000;
/** The newcomer's box stays on their desk this long after they were made (then it is unpacked). */
export const BOX_MS = 2 * 3600000;
/** How long the idle stand and clap for a new colleague. */
export const CLAP_MS = 1600;
/** The 100th day (the first day counted as day 1, as the desks' "here N days" count them). */
export const HUNDRED_DAYS = 100;

/** A time as ms: a number, or an ISO string; null when it is neither. */
export function timeOf(v) {
  if (typeof v === 'number') return Number.isFinite(v) && v > 0 ? v : null;
  if (typeof v !== 'string' || !v) return null;
  const t = Date.parse(v);
  return Number.isFinite(t) && t > 0 ? t : null;
}

/**
 * The anniversary today, if any: { kind: 'days', n: 100 } on the 100th day (history.js daysIn: the
 * day the desk says "here 100 days"), { kind: 'years', n } on each whole year (the same month and
 * day; one made on 29 February has it on the 28th in other years); null on every other day, and
 * when the day they came is unknown.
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

/** Made within ARRIVAL_MS before `now`. */
export function justMade(since, now) {
  return Number.isFinite(since) && since > 0 && since <= now && now - since <= ARRIVAL_MS;
}

/** A buddy who walks in now, box in hand (when they show up while the office is open). */
export function isArrival(e, now) {
  return Boolean(e && e.kind === 'companion' && justMade(e.since, now));
}

/** A project whose desk is carried in now (when it shows up while the office is open): its first task was opened a few minutes ago. */
export function isNewProject(team, now) {
  return Boolean(team && team.kind === 'project' && justMade(team.since, now));
}

/** A newcomer's box is still on their desk (made less than BOX_MS ago). */
export function hasBox(e, now) {
  return Boolean(e && e.kind === 'companion' && Number.isFinite(e.since) && e.since <= now && now - e.since < BOX_MS);
}

/** The buddies welcomed at the door now (made within WELCOME_MS), the newest first, at most two names. */
export function welcomeNames(entities, now) {
  const out = [];
  for (const e of entities || []) {
    if (e && e.kind === 'companion' && Number.isFinite(e.since) && e.since <= now && now - e.since < WELCOME_MS) out.push(e);
  }
  return out.sort((p, q) => q.since - p.since).slice(0, 2).map((e) => e.name);
}

/**
 * Who stands up and claps for a new colleague: anyone idle (on a break, or done and sitting about);
 * not those working, waiting for the owner, stuck on an error, or away.
 */
export function claps(e) {
  return Boolean(e && (e.status === 'idle' || e.status === 'done'));
}

/** What is said of a buddy's day (`t`: the page's words): their 100th day or an anniversary, or that they came today; '' otherwise. */
export function dayLine(e, now, t) {
  if (!e || e.kind !== 'companion') return '';
  const a = anniversaryOf(e.since, now);
  if (a) return a.kind === 'days' ? t('anniv_days', { name: e.name, n: a.n }) : t(a.n === 1 ? 'anniv_year' : 'anniv_years', { name: e.name, n: a.n });
  return daysIn(e.since, now) === 1 ? t('joined_today', { name: e.name }) : '';
}
