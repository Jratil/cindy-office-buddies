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
