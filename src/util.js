// Small shared helpers: hashing, seeded randomness, text trimming, time formatting.
// Pure functions only; safe to use from the view, the logic page and tests.

/** FNV-1a 32-bit hash of a string; stable seed source for per-id variation. */
export function hashStr(str) {
  let h = 0x811c9dc5;
  const s = String(str);
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** Deterministic PRNG (mulberry32). Returns a function producing floats in [0, 1). */
export function makeRng(seed) {
  let a = seed >>> 0;
  return function next() {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

/** Pick an element using a [0,1) random value. */
export function pickWith(list, r) {
  if (!list.length) return undefined;
  return list[Math.min(list.length - 1, Math.floor(r * list.length))];
}

/** Truncate by user-perceived characters (code points), adding an ellipsis. */
export function truncateText(str, max) {
  const chars = Array.from(String(str == null ? '' : str));
  if (chars.length <= max) return chars.join('');
  return chars.slice(0, Math.max(1, max - 1)).join('').replace(/\s+$/, '') + '…';
}

const MD_LINE_NOISE = /^(\s*(#{1,6}|>|[-*+]|\d+[.)])\s+)+/;

/**
 * First meaningful line of a reply: skips blank lines, code fences, horizontal rules and table
 * separators, strips common Markdown decoration, then truncates.
 */
export function firstLine(text, max = 60) {
  if (typeof text !== 'string' || !text) return '';
  const lines = text.split(/\r?\n/);
  let inFence = false;
  let heading = '';
  for (const raw of lines) {
    const line = raw.trim();
    if (/^(```|~~~)/.test(line)) { inFence = !inFence; continue; }
    if (inFence || !line) continue;
    if (/^([-*_]\s*){3,}$/.test(line)) continue;
    if (/^\|?\s*:?-{2,}/.test(line)) continue;
    const isHeading = /^#{1,6}\s+/.test(line);
    let clean = line
      .replace(MD_LINE_NOISE, '')
      .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
      .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
      .replace(/(\*\*|__|`)/g, '')
      .replace(/^\|\s*|\s*\|$/g, '')
      .replace(/\s*\|\s*/g, ' · ')
      .replace(/\s+/g, ' ')
      .trim();
    if (!clean) continue;
    // "## 调研结论" + "三款笔记应用…" reads better as "调研结论：三款笔记应用…".
    if (isHeading && !heading) {
      heading = clean.replace(/[：:]$/, '');
      continue;
    }
    // A Chinese heading takes a full-width colon, any other an ASCII one ("Findings: Only one…").
    if (heading) clean = /[\u3000-\u9fff\uff00-\uffef]$/.test(heading) ? `${heading}：${clean}` : `${heading}: ${clean}`;
    return truncateText(clean, max);
  }
  return heading ? truncateText(heading, max) : '';
}

/** Human duration like "3 分钟" / "1 小时 5 分钟" / "3 min". */
export function formatDuration(ms, lang = 'zh') {
  if (!(ms >= 0)) return '';
  const min = Math.floor(ms / 60000);
  const zh = lang !== 'en';
  if (min < 1) return zh ? '不到 1 分钟' : 'under a minute';
  if (min < 60) return zh ? `${min} 分钟` : `${min} min`;
  const h = Math.floor(min / 60);
  const m = min % 60;
  if (h < 24) {
    if (zh) return m ? `${h} 小时 ${m} 分钟` : `${h} 小时`;
    return m ? `${h} h ${m} min` : `${h} h`;
  }
  const d = Math.floor(h / 24);
  return zh ? `${d} 天` : `${d} d`;
}

/** Relative time like "刚刚" / "5 分钟前" / "2 h ago". */
export function formatAgo(ts, now, lang = 'zh') {
  if (!ts) return '';
  const diff = Math.max(0, now - ts);
  const zh = lang !== 'en';
  if (diff < 60000) return zh ? '刚刚' : 'just now';
  const d = formatDuration(diff, lang);
  return zh ? `${d}前` : `${d} ago`;
}

/** Last path segment, used as a fallback team name for project directories. */
export function baseName(path) {
  if (typeof path !== 'string' || !path) return '';
  const parts = path.replace(/[\\/]+$/, '').split(/[\\/]/);
  return parts[parts.length - 1] || path;
}

/** December decorations: only in December (local time) and only while the owner's switch is on. */
export function isDecember(d) {
  return d.getMonth() === 11;
}
export function xmasOn(pref, date = new Date()) {
  return Boolean(pref) && isDecember(date);
}

/**
 * Winter by the local date, December to February (the sky is a northern one, sky.js): snow falls
 * past the north windows and lies on the roofs outside (owner, 2026-12-11: 「外面窗外加点雪吧，冬天下点
 * 雪好点」). Weather, not a decoration: no switch.
 */
export function isWinter(d = new Date()) {
  const m = d.getMonth();
  return m === 11 || m === 0 || m === 1;
}

// Spring Festival decorations (owner, 2026-12-10: 「春节装饰：和 12 月的圣诞装饰一样，到日子自动出现，也能关」,
// 「可以和圣诞一样提前半个月左右就开始装饰」): up from 15 days before the New Year (正月初一) until the
// Lantern Festival (正月十五, 14 days after it), both days included, by the local date. The New Year
// moves with the moon, so its dates are a table: the Beijing-time day of the new moon that starts the
// first month, worked out with Meeus's new-moon and solstice formulas (Astronomical Algorithms ch. 27
// and 49) and checked against published lists. 2034 is the 2033 leap eleventh month's year: the third
// new moon after the solstice, not the second. ICU's Chinese calendar (Intl) is not used: it puts
// 2027 and 2030 a day out, their new moons falling a few minutes either side of midnight in Beijing.
export const SPRING_FESTIVAL = {
  2027: [2, 6], 2028: [1, 26], 2029: [2, 13], 2030: [2, 3], 2031: [1, 23], 2032: [2, 11],
  2033: [1, 31], 2034: [2, 19], 2035: [2, 8], 2036: [1, 28], 2037: [2, 15], 2038: [2, 4],
  2039: [1, 24], 2040: [2, 12], 2041: [2, 1], 2042: [1, 22], 2043: [2, 10], 2044: [1, 30],
  2045: [2, 17], 2046: [2, 6], 2047: [1, 26], 2048: [2, 14], 2049: [2, 2], 2050: [1, 23],
};
export const SPRING_BEFORE = 15; // days before the New Year the decorations go up
export const SPRING_AFTER = 14; // days after it they stay up: the Lantern Festival is the last

/** A local date as a day count (calendar days, so a change of clocks in between does not matter). */
function dayNumber(y, m, d) {
  return Math.round(Date.UTC(y, m - 1, d) / 86400000);
}

/** The New Year (正月初一) of a year: { month (1–12), day }, or null for a year not in the table. */
export function springFestivalOf(year) {
  const at = SPRING_FESTIVAL[year];
  return at ? { month: at[0], day: at[1] } : null;
}

/**
 * Whether a local date falls in the Spring Festival decorations' days. The days start in January at
 * the earliest and end by early March, so only that year's New Year matters; outside the table
 * (before 2027, after 2050) there are none.
 */
export function isSpringFestival(d) {
  const at = SPRING_FESTIVAL[d.getFullYear()];
  if (!at) return false;
  const day = dayNumber(d.getFullYear(), d.getMonth() + 1, d.getDate());
  const ny = dayNumber(d.getFullYear(), at[0], at[1]);
  return day >= ny - SPRING_BEFORE && day <= ny + SPRING_AFTER;
}

/** Spring Festival decorations: in their days (local time) and only while the owner's switch is on. */
export function springOn(pref, date = new Date()) {
  return Boolean(pref) && isSpringFestival(date);
}
