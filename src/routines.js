// The office's day (owner, 2026-12-11: 「午饭和下午茶：中午 12 点，空闲的人三三两两、错开时间从大门出去吃饭，1 点左右
// 陆续回来（不要一起回来）；不在的人桌上立个「午饭中」的小牌子。下午 3 点，外卖员从大门拎一袋奶茶进来，放在休息区的桌子
// 上就走，空闲的人过去拿一杯，喝的时候头上冒小图标（杯子、笑脸这种，不要对话）。正在干活、等你、出错的人不动；出去吃饭的人
// 如果有了新状态（running/awaiting/error），直接走回来」): what the local clock says. Pure: behavior.js moves people
// and the courier by it (Office.routines), render.js draws the signs, the bag and the cups. The time is read only
// through Date, so a page that sets the clock (a demo time) moves the office's day with it.

import { hashStr } from './util.js';
import { dayKey } from './cues.js';

/** Lunch: people set off from noon until half past, a few at a time, and are back from one o'clock. */
export const LUNCH_AT = 12 * 60; // minutes after local midnight
export const LUNCH_LEAVE_MIN = 30;
export const LUNCH_BACK_AT = 13 * 60;
/** Between one group setting off for lunch and the next (ms): from, and up to this much more. */
export const LUNCH_GAP_MS = 15000;
export const LUNCH_GAP_SPAN_MS = 15000;
/** Back from lunch: one of this many times LUNCH_BACK_STEP_MS apart from one o'clock, give or take 15 s. */
export const LUNCH_BACK_SLOTS = 6;
export const LUNCH_BACK_STEP_MS = 40000;
/** Afternoon tea: the courier comes at three; the bag stays on the table half an hour. */
export const TEA_AT = 15 * 60;
export const TEA_MIN = 30;
/** How long a cup of milk tea lasts (ms): from, and up to this much more. */
export const TEA_DRINK_MS = 90000;
export const TEA_DRINK_SPAN_MS = 60000;
/** One more person goes for a cup every so often (ms), not all at once. */
export const TEA_FETCH_GAP_MS = 2500;

/** `now`'s day at `minutes` after local midnight (ms). */
export function todayAt(now, minutes) {
  const d = new Date(now);
  d.setHours(Math.floor(minutes / 60), minutes % 60, 0, 0);
  return d.getTime();
}

/** Whether people set off for lunch at `now`: from noon until half past. */
export function lunchLeaving(now) {
  const from = todayAt(now, LUNCH_AT);
  return now >= from && now < from + LUNCH_LEAVE_MIN * 60000;
}

/**
 * When someone is back from lunch (ms): `key` is who sets the time, the first of a group that set
 * off together (they come back together), or someone on their own. From one o'clock, groups one
 * after another rather than all at once (the last some four minutes after).
 */
export function lunchBack(now, key) {
  const h = hashStr(`lunch|${dayKey(now)}|${key}`);
  return todayAt(now, LUNCH_BACK_AT) + (h % LUNCH_BACK_SLOTS) * LUNCH_BACK_STEP_MS + ((h >>> 8) % 16) * 1000;
}

/** Whether someone free at `now` is out for lunch, had they gone with the others: from noon until they are back. */
export function lunchOut(now, key) {
  return now >= todayAt(now, LUNCH_AT) && now < lunchBack(now, key);
}

/** How many set off together, of `left` still to go: two or three ("三三两两"); the last one, two or three go together. */
export function lunchGroup(left, seed) {
  if (left <= 3) return Math.max(0, left);
  if (left === 4) return 2;
  return seed % 2 ? 3 : 2;
}

/** Whether `now` is afternoon tea: from three until the bag is cleared away half an hour later. */
export function teaTime(now) {
  const from = todayAt(now, TEA_AT);
  return now >= from && now < from + TEA_MIN * 60000;
}

/** When the bag is cleared away (ms), on `now`'s day. */
export function teaOver(now) {
  return todayAt(now, TEA_AT) + TEA_MIN * 60000;
}
