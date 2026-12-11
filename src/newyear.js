// New Year's Eve and New Year's Day (owner, 2026-12-11: 「跨年夜倒计时和烟花」): from 25 December the
// whiteboard counts down to the new year (owner, the same day: 「跨年倒计时从前 7 天开始展示，不然别人不知道」),
// and the last ten seconds are read out in big digits in the middle of the office; at midnight a big wave of fireworks goes up outside the north windows, and a
// few more now and then on the evening of 1 January, so they can be seen without being there at
// midnight; everyone wears a party hat from the evening of the 31st to the end of the 1st; on the 1st
// a banner with the new year hangs over the front door. All by the local clock, the year being the
// date's own. Pure, apart from painting the big digits into a PixelBuffer.

import { hashStr, makeRng } from './util.js';
import { PixelBuffer } from './sprites.js';

export const PARTY_FROM_HOUR = 18; // party hats from 6 pm on the 31st (「31 日傍晚起」)
export const COUNTDOWN_S = 10; // the big digits: the last ten seconds of the year
export const YEAR_FLASH_MS = 4000; // then the new year, big, for its first four seconds
export const COUNTDOWN_DAYS = 7; // the whiteboard counts down from 25 December: seven days to go

/** 31 December, by the local date. */
export function isNewYearsEve(d) {
  return d.getMonth() === 11 && d.getDate() === 31;
}

/** 1 January, by the local date. */
export function isNewYearsDay(d) {
  return d.getMonth() === 0 && d.getDate() === 1;
}

/** 25 to 31 December, by the local date: the whiteboard counts down to the new year. */
export function isCountdownDays(d) {
  return d.getMonth() === 11 && d.getDate() > 31 - COUNTDOWN_DAYS;
}

/** The days of the New Year decorations, 25 December to 1 January (their switch is in More only then). */
export function isNewYearDays(d) {
  return isCountdownDays(d) || isNewYearsDay(d);
}

/** The New Year decorations: on those days and only while the owner's switch is on. */
export function newYearOn(pref, d = new Date()) {
  return Boolean(pref) && isNewYearDays(d);
}

/** The year about to begin (in December) or just begun (in January); never written into the code. */
export function newYearOf(d) {
  return d.getMonth() === 11 ? d.getFullYear() + 1 : d.getFullYear();
}

/** Milliseconds to the local midnight that starts the new year, from 25 to 31 December; null on any other day. */
export function msToNewYear(d) {
  if (!isCountdownDays(d)) return null;
  return new Date(d.getFullYear() + 1, 0, 1).getTime() - d.getTime();
}

/**
 * The line in the whiteboard's panel while it counts down (owner, 2026-12-11: 「跨年倒计时开始显示时，
 * 点击白板后的页面有行小字提示跨年烟花秀」): when the fireworks show is, the i18n key of the line, or ''
 * outside the countdown's days and with the New Year decorations off. The rooms style has no windows:
 * its line says the show is outside the open plan's windows.
 */
export function fireworksNoteKey(d, on, style) {
  if (!on || !isCountdownDays(d)) return '';
  return style === 'rooms' ? 'ny_note_rooms' : 'ny_note';
}

/** Party hats: from 6 pm on the 31st to the end of the 1st. */
export function partyTime(d) {
  return (isNewYearsEve(d) && d.getHours() >= PARTY_FROM_HOUR) || isNewYearsDay(d);
}

/** The number read out big in the last ten seconds of the year (10 … 1); 0 at any other time. */
export function countdownSecond(d) {
  const ms = msToNewYear(d);
  return ms != null && ms > 0 && ms <= COUNTDOWN_S * 1000 ? Math.ceil(ms / 1000) : 0;
}

/** The new year itself, big, in its first four seconds (2027); 0 at any other time. */
export function yearFlash(d) {
  if (!isNewYearsDay(d)) return 0;
  const since = d.getTime() - new Date(d.getFullYear(), 0, 1).getTime();
  return since >= 0 && since < YEAR_FLASH_MS ? d.getFullYear() : 0;
}

/**
 * How busy the sky is with fireworks: 2, the big wave of the first 90 seconds of the year; 1, now and
 * then for the rest of its first hour and from 6 pm on the 1st; 0.5, a few early ones in the last
 * half hour of the old year; 0, none.
 */
export function fireworksLevel(d) {
  if (isNewYearsDay(d)) {
    const s = d.getHours() * 3600 + d.getMinutes() * 60 + d.getSeconds();
    if (s < 90) return 2;
    if (s < 3600 || d.getHours() >= PARTY_FROM_HOUR) return 1;
    return 0;
  }
  return isNewYearsEve(d) && d.getHours() === 23 && d.getMinutes() >= 30 ? 0.5 : 0;
}

// ── Fireworks ───────────────────────────────────────────────────────────────────────────────

export const FW_RISE = 0.6; // seconds a rocket climbs
export const FW_BLOOM = 1.7; // seconds its burst lasts
const FW_SLOT = 0.1; // seconds: each slot may send up one rocket
const FW_RATE = { 2: 4, 1: 0.3, 0.5: 0.12 }; // rockets a second over 1000 px of glass
export const FW_COLOURS = ['#ff5a5f', '#ffd447', '#5ad1ff', '#ff7ad9', '#7dff8a', '#fff4d6', '#ffa94d', '#b48cff'];

function burst(r, age, x, level, k) {
  const colour = FW_COLOURS[Math.floor(r() * FW_COLOURS.length)];
  const two = r() < 0.4;
  return {
    age,
    x,
    y: 0.12 + r() * 0.34, // where it bursts, as a share of the glass from its top: in the sky over the towers
    size: 10 + Math.floor(r() * (level >= 2 ? 13 : 9)), // its radius in art px
    sparks: 16 + Math.floor(r() * 11),
    colour,
    colour2: two ? FW_COLOURS[Math.floor(r() * FW_COLOURS.length)] : colour,
    spin: r() * Math.PI,
    k,
  };
}

/**
 * The fireworks in the sky at `t` (seconds) over glass `w` px wide at `level` (fireworksLevel): each
 * { age (seconds since its rocket went up), x, y (share of the glass height), size, sparks, colour,
 * colour2, spin, k }. A tenth of a second at a time may send up a rocket, decided from that slot's
 * number alone, so every frame and every window agree; a narrow window sees fewer, not none.
 */
export function fireworksAt(t, w, level) {
  const rate = FW_RATE[level] || 0;
  if (!rate || !(w > 0)) return [];
  const p = rate * FW_SLOT * Math.min(1.5, Math.max(0.5, w / 1000));
  const life = FW_RISE + FW_BLOOM;
  const out = [];
  for (let k = Math.floor((t - life) / FW_SLOT); k <= Math.floor(t / FW_SLOT); k++) {
    const r = makeRng(hashStr('fw:' + k));
    if (r() >= p) continue;
    const age = t - (k + r()) * FW_SLOT;
    if (age < 0 || age >= life) continue;
    out.push(burst(r, age, r() * w, level, k));
  }
  return out;
}

/**
 * Reduced motion: the same sky with a few bursts standing still at full bloom, spread over the glass
 * (more for the big wave), the same at every frame: nothing climbs, falls or flashes.
 */
export function fireworksStill(w, level) {
  if (!FW_RATE[level] || !(w > 0)) return [];
  const n = Math.max(level >= 2 ? 3 : 2, Math.round(w / (level >= 2 ? 260 : 480)));
  return Array.from({ length: n }, (_, i) => {
    const r = makeRng(hashStr('fw-still:' + i));
    return burst(r, FW_RISE + FW_BLOOM * 0.35, ((i + 0.25 + r() * 0.5) * w) / n, level, -1 - i);
  });
}

// ── Big digits ──────────────────────────────────────────────────────────────────────────────

// 5 × 7 digits, '#' ink.
const DIGITS = {
  0: ['.###.', '#...#', '#...#', '#...#', '#...#', '#...#', '.###.'],
  1: ['..#..', '.##..', '..#..', '..#..', '..#..', '..#..', '.###.'],
  2: ['.###.', '#...#', '....#', '...#.', '..#..', '.#...', '#####'],
  3: ['####.', '....#', '....#', '.###.', '....#', '....#', '####.'],
  4: ['...#.', '..##.', '.#.#.', '#..#.', '#####', '...#.', '...#.'],
  5: ['#####', '#....', '####.', '....#', '....#', '#...#', '.###.'],
  6: ['..##.', '.#...', '#....', '####.', '#...#', '#...#', '.###.'],
  7: ['#####', '....#', '...#.', '..#..', '.#...', '.#...', '.#...'],
  8: ['.###.', '#...#', '#...#', '.###.', '#...#', '#...#', '.###.'],
  9: ['.###.', '#...#', '#...#', '.####', '....#', '...#.', '.##..'],
};

/**
 * Digits as pixel art (the countdown, the year on the banner): 5 × 7 each, a pixel apart, every font
 * pixel a `scale` × `scale` block, in `fill` with a lighter top and a darker bottom, an optional drop
 * shadow a pixel down and right, and a one-pixel outline round it all (thin next to the strokes once
 * scaled up). Other characters are left out.
 */
export function paintDigits(text, { fill = '#ffd447', light = '#fff4c2', dark = '#c9861a', shadow = null, outline = '#2a1a12', scale = 1 } = {}) {
  const chars = [...String(text)].filter((c) => DIGITS[c]);
  const k = Math.max(1, Math.floor(scale));
  const off = shadow ? 1 : 0;
  const b = new PixelBuffer(Math.max(1, chars.length * 6 - 1) * k + 2 + off, 7 * k + 2 + off);
  const each = (fn) => chars.forEach((c, i) => DIGITS[c].forEach((row, y) => {
    for (let x = 0; x < 5; x++) if (row[x] === '#') fn(1 + (i * 6 + x) * k, 1 + y * k, y);
  }));
  if (shadow) each((x, y) => b.rect(x + 1, y + 1, k, k, shadow));
  each((x, y, row) => b.rect(x, y, k, k, row === 0 ? light : row === 6 ? dark : fill));
  return b.outline(outline);
}
