// The office's day by the local clock: lunch and afternoon tea. The time is read only through Date, so a demo time moves the office's day
// with it.

import { hashStr, xmasOn } from '../shared/util.js';
import { dayKey } from './cues.js';

/** Lunch, in minutes after local midnight: people set off from noon until half past, a few at a time, and are back from one o'clock. */
const LUNCH_AT = 12 * 60;
const LUNCH_LEAVE_MIN = 30;
const LUNCH_BACK_AT = 13 * 60;
/** Between one group setting off for lunch and the next (ms): from, and up to this much more. */
export const LUNCH_GAP_MS = 15000;
export const LUNCH_GAP_SPAN_MS = 15000;
/** Back from lunch in one of this many steps from one o'clock, give or take 15 s. */
export const LUNCH_BACK_SLOTS = 6;
export const LUNCH_BACK_STEP_MS = 40000;
/** Afternoon tea: the courier comes at three; the bag stays on the table half an hour. */
const TEA_AT = 15 * 60;
const TEA_MIN = 30;
/** How long a cup of milk tea lasts (ms): from, and up to this much more. */
export const TEA_DRINK_MS = 60000;
export const TEA_DRINK_SPAN_MS = 60000;
/** How many of the free people get a cup, those already served included. */
export const teaCount = free => Math.round(free * 0.7);
/** One more person goes for a cup every so often (ms). */
export const TEA_FETCH_GAP_MS = 2500;

/** `now`'s day at `minutes` after local midnight (ms). */
export function todayAt(now, minutes) {
  const d = new Date(now);
  d.setHours(Math.floor(minutes / 60), minutes % 60, 0, 0);
  return d.getTime();
}

export function lunchLeaving(now) {
  const from = todayAt(now, LUNCH_AT);
  return now >= from && now < from + LUNCH_LEAVE_MIN * 60000;
}

/** When someone is back from lunch (ms). `key`: who sets the time, the first of a group that set off together, as they come back together. */
export function lunchBack(now, key) {
  const h = hashStr(`lunch|${dayKey(now)}|${key}`);
  return todayAt(now, LUNCH_BACK_AT) + (h % LUNCH_BACK_SLOTS) * LUNCH_BACK_STEP_MS + ((h >>> 8) % 16) * 1000;
}

/** Whether someone free at `now` would be out for lunch: from noon until they are back. */
export function lunchOut(now, key) {
  return now >= todayAt(now, LUNCH_AT) && now < lunchBack(now, key);
}

/** How many set off together, of `left` still to go: two or three, and nobody is left to go alone. */
export function lunchGroup(left, seed) {
  if (left <= 3) return Math.max(0, left);
  if (left === 4) return 2;
  return seed % 2 ? 3 : 2;
}

export function teaTime(now) {
  const from = todayAt(now, TEA_AT);
  return now >= from && now < from + TEA_MIN * 60000;
}

/**
 * Santa brings the tea from 18 to 25 December, and only while the Christmas decorations are on. The rest of December the courier comes, in
 * a Santa hat.
 */
export const SANTA_TEA_FROM = 18;
export const SANTA_TEA_TO = 25;
export function santaWeek(date = new Date()) {
  return date.getMonth() === 11 && date.getDate() >= SANTA_TEA_FROM && date.getDate() <= SANTA_TEA_TO;
}
export function santaTea(pref, date = new Date()) {
  return xmasOn(pref, date) && santaWeek(date);
}
