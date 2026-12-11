// The year in review (owner, 2026-12-11: 「在「更多」里加「<year> 年度报告」：几页像素风的小报，可以前后翻：
// 这一年开了多少任务和对话；最忙的一天、最忙的一个月；最晚开工；最长的对话；最常用的伙伴和项目；最常用的模型；
// 最后一页是整间办公室的合影……整份报告能像合影一样存成图片……里面有项目名、伙伴名和对话标题，存之前要提醒」):
// which pages a year's report has (a page whose numbers are missing is left out), the words on each
// (the same words are its text for screen readers), and the pages drawn on a canvas in the office's
// pixel style: paper of whole art pixels at a whole number of device pixels each, pixel rules, pixel
// icons and pixel digits, the words in the page's font at the page's scale (crisp at any size, as on
// the office's whiteboard). The report window (app.js) shows one page at a time; to be saved, every
// page goes on one sheet (renderReportSheet), kept in Cindy's media library the way the group photo
// is. Pure, but for the drawing itself.

import { hashStr, makeRng, baseName } from './util.js';
import { CHAR_FOOT_Y } from './sprites.js';
import { photoDate } from './photo.js';

/** A page, in art pixels: a little portrait newspaper page (3:4). */
export const REPORT_PAGE_W = 168;
export const REPORT_PAGE_H = 224;
/** Sheet pixels per art pixel the saved picture is made at first; smaller when that is over what Cindy takes. */
export const REPORT_SHEET_FACTOR = 4;

// The words are written in the page's font, as render.js writes on the whiteboard (its FONT_FAMILY).
const FONT = '-apple-system, BlinkMacSystemFont, "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif';
const W = REPORT_PAGE_W;
const H = REPORT_PAGE_H;
const M = 10; // the page's margin
const CW = W - 2 * M; // the width words and pictures take
const FOOT_RULE = H - 18; // the footer's rule; nothing on a page goes below it but the footer

// The same newsprint in both themes (a newspaper is paper); the window around it follows the theme.
const PAPER = '#f5efe0';
const PAPER_EDGE = '#d6cab0';
const SPECKS = ['#ebe2cc', '#fbf8ee', '#e6dcc4'];
const INK = '#2b2a33';
const SOFT = '#6c6a73';
const FAINT = '#a8a193';
const RED = '#c4372e';
const GOLD = '#e3a72a';
const GOLD_DARK = '#a8741a';
const BLUE = '#417cdd';
const GREEN = '#1f9d55';
const WHITE = '#fffdf7';
const NIGHT = '#27314f';

// ── Pixel digits ─────────────────────────────────────────────────────────────────────────────
// Big numbers in chunky pixel digits, 5 × 7 (and a comma, a colon, a dot), like an old scoreboard;
// the chart's month numbers in tiny 3 × 5 ones. Both stay sharp at any scale.
const BIG_DIGITS = {
  0: ['.###.', '#...#', '#...#', '#...#', '#...#', '#...#', '.###.'],
  1: ['..#..', '.##..', '..#..', '..#..', '..#..', '..#..', '.###.'],
  2: ['.###.', '#...#', '....#', '...#.', '..#..', '.#...', '#####'],
  3: ['####.', '....#', '....#', '.###.', '....#', '....#', '####.'],
  4: ['...#.', '..##.', '.#.#.', '#..#.', '#####', '...#.', '...#.'],
  5: ['#####', '#....', '####.', '....#', '....#', '#...#', '.###.'],
  6: ['.###.', '#....', '#....', '####.', '#...#', '#...#', '.###.'],
  7: ['#####', '....#', '...#.', '..#..', '..#..', '.#...', '.#...'],
  8: ['.###.', '#...#', '#...#', '.###.', '#...#', '#...#', '.###.'],
  9: ['.###.', '#...#', '#...#', '.####', '....#', '....#', '.###.'],
  ',': ['..', '..', '..', '..', '..', '.#', '#.'],
  ':': ['.', '.', '#', '.', '.', '#', '.'],
  '.': ['.', '.', '.', '.', '.', '.', '#'],
};
const SMALL_DIGITS = {
  0: ['###', '#.#', '#.#', '#.#', '###'],
  1: ['.#.', '##.', '.#.', '.#.', '###'],
  2: ['##.', '..#', '.#.', '#..', '###'],
  3: ['##.', '..#', '.#.', '..#', '##.'],
  4: ['#.#', '#.#', '###', '..#', '..#'],
  5: ['###', '#..', '##.', '..#', '##.'],
  6: ['.##', '#..', '###', '#.#', '###'],
  7: ['###', '..#', '.#.', '.#.', '.#.'],
  8: ['###', '#.#', '###', '#.#', '###'],
  9: ['###', '#.#', '###', '..#', '##.'],
};

/** How wide `text` is in pixel digits at `scale` (art px), one pixel between characters. */
export function digitsWidth(text, scale = 1, small = false) {
  const set = small ? SMALL_DIGITS : BIG_DIGITS;
  const chars = Array.from(String(text)).filter((c) => set[c]);
  return chars.reduce((n, c, i) => n + set[c][0].length * scale + (i ? scale : 0), 0);
}

/** Pixel digits with their top-left at (x, y); characters the font has not are left out. */
function digits(g, text, x, y, scale, color, small = false) {
  const set = small ? SMALL_DIGITS : BIG_DIGITS;
  g.fillStyle = color;
  let at = x;
  for (const c of Array.from(String(text)).filter((ch) => set[ch])) {
    set[c].forEach((row, dy) => {
      for (let dx = 0; dx < row.length; dx++) if (row[dx] === '#') g.fillRect(at + dx * scale, y + dy * scale, scale, scale);
    });
    at += (set[c][0].length + 1) * scale;
  }
}

/** The largest scale (up to `max`) at which `text` fits `maxW` in big pixel digits; 1 at least. */
function digitScale(text, maxW, max) {
  for (let s = max; s > 1; s--) if (digitsWidth(text, s) <= maxW) return s;
  return 1;
}

// ── Numbers, dates, names ────────────────────────────────────────────────────────────────────

/** A count as written in the report: digits, grouped by threes from 10,000 on (1247, 12,470). */
export function countText(n) {
  const v = Math.max(0, Math.round(Number(n) || 0));
  return v >= 10000 ? String(v).replace(/\B(?=(\d{3})+(?!\d))/g, ',') : String(v);
}

const MONTHS_EN = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const MON_EN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const pad = (n) => String(n).padStart(2, '0');

/** "9 月 14 日" / "Sep 14" for a month (0–11) and a day. */
function dayWords(m, d, t, lang) {
  return t('report_date', { month: lang === 'en' ? MON_EN[m] : m + 1, day: d });
}

/** The weekday of a date, in words. */
function weekdayWords(y, m, d, t) {
  const names = t('report_weekdays').split('|');
  return names[new Date(y, m, d).getDay()] || '';
}

/** "12 月" / "December" for a month 1–12. */
function monthWords(month, t, lang) {
  return t('report_month', { month: lang === 'en' ? MONTHS_EN[month - 1] : month });
}

/** The local time of day of ms, "02:47". */
function clockText(ms) {
  const d = new Date(ms);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** A count with its unit, singular for one where the language has it (key_one). */
function counted(t, key, n) {
  return t(n === 1 ? key + '_one' : key, { n: countText(n) });
}

/**
 * A model id as people say it (the report lists ids such as claude-opus-4-5 or gpt-5-codex): Claude
 * Opus 4.5, GPT-5 Codex, Gemini 2.5 Pro; a provider prefix and a release date are left off, numbers
 * side by side become one version. Anything else is shown as it is (cut to 40 characters).
 */
export function prettyModel(id) {
  const raw = String(id || '').trim();
  let s = raw.replace(/\[[^\]]*\]$/, '');
  s = s.slice(s.lastIndexOf('/') + 1).replace(/^(?:[a-z]{2}\.)?anthropic\./i, '');
  s = s.replace(/-v\d+(?::\d+)?$/i, '').replace(/[-@]\d{8}$/, '').replace(/-\d{4}-\d{2}-\d{2}$/, '');
  const parts = s.split(/[-_\s]+/).filter(Boolean);
  const words = (list) => {
    const out = [];
    for (const p of list) {
      if (/^\d+$/.test(p) && out.length && /^\d+(\.\d+)*$/.test(out[out.length - 1])) out[out.length - 1] += '.' + p;
      else out.push(/^\d/.test(p) ? p : p.charAt(0).toUpperCase() + p.slice(1));
    }
    return out.join(' ');
  };
  const head = (parts[0] || '').toLowerCase();
  if (head === 'claude' && parts.length > 1) return `Claude ${words(parts.slice(1))}`;
  if (head === 'gpt' && parts.length > 1) return `GPT-${parts[1]}${parts.length > 2 ? ' ' + words(parts.slice(2)) : ''}`;
  if (head === 'gemini' && parts.length > 1) return `Gemini ${words(parts.slice(1))}`;
  return Array.from(s || raw).slice(0, 40).join('');
}

/**
 * Whether the report's year is over on `date` (then it is the year-end issue; before, the issue of
 * the year so far, as the More menu offers it all year). No date: taken as over.
 */
export function yearOver(year, date) {
  return !(date instanceof Date) || date.getFullYear() > year;
}

/** The saved picture's file name: "办公室年度报告-2026.png" or "office-year-2026.png". */
export function reportFileName(year, lang) {
  return `${lang === 'en' ? 'office-year' : '办公室年度报告'}-${year}.png`;
}

// ── The pages ────────────────────────────────────────────────────────────────────────────────

/**
 * The pages of a year's report, in order: [{ kind, … }]. Always the cover; then the counts (with the
 * days at work and the first thing of the year), the busiest day and month (with the months as
 * bars), the latest start, the longest conversation, the buddy, the project and the model found most
 * often, each only when its numbers are there; last the group photo, when one is taken (`photo`).
 * `report`: history.js cleanReport, or null, when the cover says why there is nothing else: the
 * numbers are still being counted (`state` 'loading') or could not be.
 */
export function reportPages(report, { year, state = 'ok', photo = false } = {}) {
  const r = report || null;
  const total = r ? r.tasks + r.chats : 0;
  const note = !r ? (state === 'loading' ? 'loading' : 'missing') : total || r.days ? null : 'empty';
  const pages = [{ kind: 'cover', year: r ? r.year : year, days: r ? r.days : 0, total, note }];
  if (r) {
    if (total > 0) pages.push({ kind: 'counts', tasks: r.tasks, chats: r.chats, days: r.days, first: r.first });
    const months = r.months.some((n) => n > 0) ? r.months.slice(0, 12) : null;
    if (r.busiestDay || r.busiestMonth) pages.push({ kind: 'busiest', day: r.busiestDay, month: r.busiestMonth, months });
    if (r.latest) pages.push({ ...r.latest, kind: 'latest' });
    if (r.longest) pages.push({ ...r.longest, kind: 'longest' });
    if (r.buddies.length) pages.push({ kind: 'buddy', top: r.buddies.slice(0, 3) });
    if (r.projects.length) pages.push({ kind: 'project', top: r.projects.slice(0, 3) });
    if (r.models.length) pages.push({ kind: 'model', top: r.models.slice(0, 3) });
  }
  if (photo) pages.push({ kind: 'photo' });
  return pages;
}

const KICKERS = { counts: 'report_k_counts', busiest: 'report_k_busiest', latest: 'report_k_latest', longest: 'report_k_longest', buddy: 'report_k_buddy', project: 'report_k_project', model: 'report_k_model', photo: 'report_k_photo' };

/** Sentences joined as the language writes them; each ends with its stop (after a closing quote too). */
function sentences(list, lang) {
  const parts = list.filter(Boolean).map((s) => String(s).trim()).filter(Boolean);
  if (lang === 'en') return parts.map((s) => (/[.!?…]$/.test(s) ? s : s + '.')).join(' ');
  return parts.map((s) => (/[。！？…]$/.test(s) ? s : s + '。')).join('');
}

/** A title as the page quotes it: 「…」 or “…”; an untitled one says so. */
function quoted(title, t) {
  return t('report_quote', { title: title || t('report_untitled') });
}

/**
 * Everything a page says, in the interface language: { kicker, headline, folio, footer, pageNo,
 * alt, … what this kind of page shows }. `alt` is the page as text for screen readers: the same
 * words, in sentences. `ctx`: { t, lang, year, index (1-based), count, pages (for the cover's list
 * of what is inside), photo ({ date } of the group photo, once taken) }.
 */
export function reportWords(page, ctx) {
  const { t, lang } = ctx;
  const year = ctx.year;
  // Punctuation as each language writes it, for the sentences screen readers read.
  const en = lang === 'en';
  const colon = en ? ': ' : '：';
  const comma = en ? ', ' : '，';
  const listSep = en ? ', ' : '、';
  const w = {
    kicker: KICKERS[page.kind] ? t(KICKERS[page.kind]) : '',
    folio: t('report_folio', { n: ctx.index }),
    footer: t('report_footer', { year }),
    pageNo: `${ctx.index} / ${ctx.count}`,
  };
  const kind = (task) => t(task ? 'report_kind_task' : 'report_kind_chat');
  const when = (ms, withTime) => {
    const d = new Date(ms);
    const day = dayWords(d.getMonth(), d.getDate(), t, lang);
    return withTime ? t('report_when', { date: day, time: clockText(ms) }) : day;
  };
  switch (page.kind) {
    case 'cover': {
      w.masthead = t('report_paper');
      w.issue = t(yearOver(year, ctx.date) ? 'report_issue' : 'report_issue_sofar', { year });
      w.byline = t('report_byline');
      w.headline = page.note ? t(`report_cover_${page.note}`) : page.days ? counted(t, 'report_cover_days', page.days) : counted(t, 'report_cover_total', page.total);
      w.inside = t('report_inside');
      w.index = (ctx.pages || []).map((p, i) => ({ label: KICKERS[p.kind] ? t(KICKERS[p.kind]) : '', n: i + 1 })).filter((x) => x.label);
      const list = w.index.map((x) => `${x.label} ${t('report_folio', { n: x.n })}`).join(listSep);
      w.alt = sentences([`${w.masthead}${comma}${w.issue}`, w.headline, w.index.length ? `${w.inside}${colon}${list}` : ''], lang);
      break;
    }
    case 'counts': {
      w.headline = counted(t, 'report_h_counts', page.tasks + page.chats);
      w.big = [
        { value: countText(page.tasks), label: t(page.tasks === 1 ? 'report_tasks_one' : 'report_tasks') },
        { value: countText(page.chats), label: t(page.chats === 1 ? 'report_chats_one' : 'report_chats') },
      ];
      w.days = page.days ? counted(t, 'report_days', page.days) : '';
      w.first = page.first ? { label: t('report_first'), when: when(page.first.at, true), kind: kind(page.first.task), title: quoted(page.first.title, t) } : null;
      w.alt = sentences([
        w.headline,
        w.big.map((b) => `${b.value} ${b.label}`).join(en ? ' and ' : '，'),
        w.days,
        w.first ? `${w.first.label}${colon}${w.first.when}${comma}${w.first.kind} ${w.first.title}` : '',
      ], lang);
      break;
    }
    case 'busiest': {
      w.headline = t('report_h_busiest');
      if (page.day) {
        const [y, m, d] = page.day.date.split('-').map(Number);
        w.day = { label: t('report_busiestDay'), month: en ? MON_EN[m - 1] : t('report_month', { month: m }), d: String(d), date: dayWords(m - 1, d, t, lang), weekday: weekdayWords(y, m - 1, d, t), n: counted(t, 'report_busiestDay_n', page.day.n) };
      }
      if (page.month) w.month = { label: t('report_busiestMonth'), name: monthWords(page.month.month, t, lang), n: counted(t, 'report_busiestMonth_n', page.month.n) };
      w.chart = page.months ? t('report_months') : '';
      const each = page.months ? page.months.map((n, i) => `${monthWords(i + 1, t, lang)} ${countText(n)}`).join(listSep) : '';
      w.alt = sentences([
        w.day ? `${w.day.label}${colon}${w.day.date}${comma}${w.day.weekday}${comma}${w.day.n}` : '',
        w.month ? `${w.month.label}${colon}${w.month.name}${comma}${w.month.n}` : '',
        each ? `${w.chart}${colon}${each}` : '',
      ], lang);
      break;
    }
    case 'latest': {
      const d = new Date(page.at);
      w.headline = t('report_h_latest');
      w.time = clockText(page.at);
      w.date = t('report_dayWeek', { date: dayWords(d.getMonth(), d.getDate(), t, lang), weekday: weekdayWords(d.getFullYear(), d.getMonth(), d.getDate(), t) });
      // Before 5 am counts as the night before (history.js): said, so 02:47 reads as the latest.
      w.note = d.getHours() < 5 ? t('report_latest_note') : '';
      w.kind = kind(page.task);
      w.title = quoted(page.title, t);
      w.alt = sentences([`${w.headline}${colon}${w.date} ${w.time}`, w.note, `${w.kind} ${w.title}`], lang);
      break;
    }
    case 'longest': {
      w.headline = t('report_h_longest');
      w.value = countText(page.n);
      w.unit = t(page.n === 1 ? 'report_messages_one' : 'report_messages');
      // One bubble for this many messages: a power of ten that keeps the bubbles to five rows of twelve.
      w.per = 1;
      while (page.n / w.per > 60) w.per *= 10;
      w.perText = counted(t, 'report_bubble', w.per);
      w.kind = kind(page.task);
      w.title = quoted(page.title, t);
      w.date = when(page.at, false);
      w.alt = sentences([`${w.headline}${colon}${w.kind} ${w.title}`, `${w.value} ${w.unit}${comma}${w.date}`], lang);
      break;
    }
    case 'buddy':
    case 'project':
    case 'model': {
      w.headline = t(`report_h_${page.kind}`);
      w.top = page.top.map((x, i) => ({
        rank: t('report_rank', { n: i + 1 }),
        name: page.kind === 'buddy' ? x.name || t('report_aBuddy') : page.kind === 'project' ? x.name || baseName(x.path) || '?' : prettyModel(x.id),
        value: countText(x.n),
        unit: page.kind === 'project' ? t(x.n === 1 ? 'report_taskUnit_one' : 'report_taskUnit') : t(x.n === 1 ? 'report_timeUnit_one' : 'report_timeUnit'),
      }));
      w.alt = sentences([
        `${w.headline}${colon}${w.top[0].name}${comma}${w.top[0].value} ${w.top[0].unit}`,
        ...w.top.slice(1).map((x) => `${x.rank}${colon}${x.name}${comma}${x.value} ${x.unit}`),
      ], lang);
      break;
    }
    case 'photo': {
      w.headline = t('report_h_photo');
      const date = ctx.photo && ctx.photo.date ? photoDate(ctx.photo.date) : '';
      w.caption = date ? t('report_photo_caption', { date }) : t('report_photo_taking');
      w.end = t('report_end');
      w.alt = sentences([`${w.headline}${colon}${w.caption}`, w.end], lang);
      break;
    }
    default:
      w.headline = '';
      w.alt = '';
  }
  return w;
}

// ── Drawing ──────────────────────────────────────────────────────────────────────────────────

const fontOf = (size, weight = 500) => `${weight} ${size}px ${FONT}`;

function rect(g, x, y, w, h, color) {
  g.fillStyle = color;
  g.fillRect(x, y, w, h);
}

/** `text` cut with an ellipsis to fit `maxW` in the current font (whole code points). */
function fitText(g, text, maxW) {
  const s = String(text || '');
  if (g.measureText(s).width <= maxW) return s;
  const chars = Array.from(s);
  let n = chars.length - 1;
  while (n > 1 && g.measureText(chars.slice(0, n).join('').trimEnd() + '…').width > maxW) n--;
  return chars.slice(0, Math.max(1, n)).join('').trimEnd() + '…';
}

/**
 * Words at (x, y), y the baseline; whole art pixels, so they sit on the page's grid at any scale.
 * Cut to `maxW` with an ellipsis when given. Returns the width drawn.
 */
function say(g, text, x, y, size, { weight = 500, color = INK, align = 'left', maxW = 0 } = {}) {
  g.font = fontOf(size, weight);
  g.fillStyle = color;
  g.textAlign = align;
  g.textBaseline = 'alphabetic';
  const s = maxW ? fitText(g, text, maxW) : String(text || '');
  g.fillText(s, Math.round(x), Math.round(y));
  return g.measureText(s).width;
}

const CJK = /[\u2e80-\u9fff\uf900-\ufaff\uff00-\uffef\u3000-\u303f]/;
// A run of letters and digits that stays together on a line (anything but spaces and CJK characters).
const WORD = new RegExp(`[^\\s${CJK.source.slice(1, -1)}]+`, 'g');
const NO_START = /^[，。、：；！？）」』》〉,.;:!?)\]}”’…%]/; // never at the start of a line
const NO_END = /[（「『《〈(\[{“‘]$/; // never at the end of one

/**
 * Whether a line may break before chars[k]: at a space, after a hyphen, underscore or slash inside a
 * name (design-|tokens), or next to a CJK character; never before a closing mark or after an opening one.
 */
function breakable(chars, k) {
  if (k <= 0 || k >= chars.length) return true;
  const a = chars[k - 1];
  const b = chars[k];
  if (NO_START.test(b) || NO_END.test(a)) return false;
  return b === ' ' || a === ' ' || CJK.test(a) || CJK.test(b) || (/[-_/]/.test(a) && /[\p{L}\p{N}]/u.test(b));
}

/**
 * `text` in lines of at most `maxW` in the current font, at most `maxLines` of them: broken at
 * spaces and between CJK characters (a word too long for a line is cut where it must be); the last
 * line ends with an ellipsis when there was more.
 */
export function wrapText(g, text, maxW, maxLines) {
  const chars = Array.from(String(text || '').replace(/\s+/g, ' ').trim());
  const lines = [];
  let i = 0;
  while (i < chars.length && lines.length < maxLines) {
    let j = i;
    let line = '';
    while (j < chars.length && g.measureText(line + chars[j]).width <= maxW) line += chars[j++];
    if (j === i) j = i + 1;
    if (j < chars.length) {
      let k = j;
      while (k > i + 1 && !breakable(chars, k)) k--;
      if (k > i + 1 || breakable(chars, k)) j = k;
    }
    lines.push(chars.slice(i, j).join('').trim());
    i = j;
    while (chars[i] === ' ') i++;
  }
  if (i < chars.length && lines.length) {
    const last = lines[lines.length - 1];
    lines[lines.length - 1] = g.measureText(last + '…').width <= maxW ? last + '…' : fitText(g, last + chars.slice(i).join(''), maxW);
  }
  return lines;
}

/**
 * As wrapText, the lines made even: the narrowest width that takes no more lines (and cuts nothing
 * more), so a headline never leaves one character alone on its second line.
 */
function balancedLines(g, text, maxW, maxLines) {
  const lines = wrapText(g, text, maxW, maxLines);
  if (lines.length < 2 || lines[lines.length - 1].endsWith('…')) return lines;
  let lo = Math.floor(maxW / 2);
  let hi = maxW;
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2);
    const l = wrapText(g, text, mid, maxLines);
    if (l.length <= lines.length && !l[l.length - 1].endsWith('…')) hi = mid;
    else lo = mid + 1;
  }
  return wrapText(g, text, hi, maxLines);
}

/** Wrapped words drawn from baseline y down, `lh` apart (`balance`: even lines); returns the baseline of the last line. */
function sayLines(g, text, x, y, size, lh, maxW, maxLines, opts = {}) {
  g.font = fontOf(size, opts.weight || 500);
  const lines = (opts.balance ? balancedLines : wrapText)(g, text, maxW, maxLines);
  lines.forEach((l, i) => say(g, l, x, y + i * lh, size, opts));
  return y + Math.max(0, lines.length - 1) * lh;
}

/**
 * The largest size from `max` down to `min` at which `text` takes at most `maxLines` lines of
 * `maxW` with no word cut in two (a name like design-tokens rather goes smaller than breaks).
 */
function fitSize(g, text, maxW, maxLines, max, min, weight) {
  const words = String(text || '').match(WORD) || [];
  for (let size = max; size > min; size--) {
    g.font = fontOf(size, weight);
    if (words.every((x) => g.measureText(x).width <= maxW) && wrapText(g, text, maxW, maxLines + 1).length <= maxLines) return size;
  }
  return min;
}

/** A dotted rule: one pixel in two. */
function dots(g, x, y, w, color = FAINT) {
  g.fillStyle = color;
  for (let i = 0; i < w; i += 2) g.fillRect(x + i, y, 1, 1);
}

/** The paper: newsprint with a few darker and lighter specks (the same on every showing) and an edge. */
function paper(g, seed) {
  rect(g, 0, 0, W, H, PAPER);
  const rng = makeRng(hashStr('report-paper:' + seed));
  for (let i = 0; i < 150; i++) rect(g, 1 + Math.floor(rng() * (W - 2)), 1 + Math.floor(rng() * (H - 2)), 1, 1, SPECKS[i % SPECKS.length]);
  g.fillStyle = PAPER_EDGE;
  g.fillRect(0, 0, W, 1);
  g.fillRect(0, H - 1, W, 1);
  g.fillRect(0, 0, 1, H);
  g.fillRect(W - 1, 0, 1, H);
}

/** A section tag in a red box, as a newspaper heads its pages; returns its width. */
function kicker(g, text, x, y) {
  g.font = fontOf(6, 600);
  const s = fitText(g, text, 90);
  const w = Math.ceil(g.measureText(s).width) + 6;
  rect(g, x, y, w, 10, RED);
  say(g, s, x + 3, y + 7, 6, { weight: 600, color: WHITE });
  return w;
}

/** The top of every page but the cover: its tag, its number, the headline and a rule; returns where the rest starts. */
function head(g, w) {
  kicker(g, w.kicker, M, 7);
  say(g, w.folio, W - M, 14, 6, { color: SOFT, align: 'right' });
  const last = sayLines(g, w.headline, M, 31, 11, 13, CW, 2, { weight: 700, balance: true });
  rect(g, M, last + 5, CW, 1, INK);
  return last + 14;
}

/** The foot of every page: a rule, the paper's name and year, the page number. */
function foot(g, w) {
  rect(g, M, FOOT_RULE, CW, 1, FAINT);
  say(g, w.footer, M, H - 8, 6, { color: SOFT, maxW: CW - 30 });
  say(g, w.pageNo, W - M, H - 8, 6, { color: SOFT, align: 'right' });
}

/** A tag before a title: what it was (a task or a conversation), in a red outline. */
function tag(g, text, x, y) {
  g.font = fontOf(6, 600);
  const w = Math.ceil(g.measureText(text).width) + 6;
  rect(g, x, y, w, 10, RED);
  rect(g, x + 1, y + 1, w - 2, 8, PAPER);
  say(g, text, x + 3, y + 7, 6, { weight: 600, color: RED });
  return w;
}

/** A pixel firework: a dot, four arms and four corner sparks. */
function burst(g, cx, cy, color) {
  rect(g, cx, cy, 1, 1, color);
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    rect(g, cx + dx * 2, cy + dy * 2, 1, 1, color);
    rect(g, cx + dx * 3, cy + dy * 3, 1, 1, color);
  }
  for (const [dx, dy] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) rect(g, cx + dx * 2, cy + dy * 2, 1, 1, color);
}

/** A twinkle: a plus of four pixels round a bright middle. */
function twinkle(g, x, y, color) {
  rect(g, x, y - 1, 1, 3, color);
  rect(g, x - 1, y, 3, 1, color);
}

/** A crescent moon of radius r (a disc less one a little up and to the right). */
function moon(g, cx, cy, r, color) {
  g.fillStyle = color;
  for (let dy = -r; dy <= r; dy++) {
    for (let dx = -r; dx <= r; dx++) {
      const inside = dx * dx + dy * dy <= r * r + r * 0.6;
      const bite = (dx - r * 0.55) ** 2 + (dy + r * 0.35) ** 2 <= (r * 0.85) ** 2;
      if (inside && !bite) g.fillRect(cx + dx, cy + dy, 1, 1);
    }
  }
}

/** A folder (the project used most). */
function folderIcon(g, x, y, s = 1) {
  const r = (a, b, c, d, col) => rect(g, x + a * s, y + b * s, c * s, d * s, col);
  r(0, 1, 7, 3, INK);
  r(1, 2, 5, 2, GOLD);
  r(0, 3, 16, 11, INK);
  r(1, 4, 14, 9, GOLD);
  r(1, 4, 14, 1, '#f3c95c');
  r(3, 7, 7, 1, GOLD_DARK);
}

/** A chip with its pins (the model used most). */
function chipIcon(g, x, y, s = 1) {
  const r = (a, b, c, d, col) => rect(g, x + a * s, y + b * s, c * s, d * s, col);
  for (let i = 0; i < 4; i++) {
    r(3 + i * 3, 0, 1, 2, SOFT);
    r(3 + i * 3, 14, 1, 2, SOFT);
    r(0, 3 + i * 3, 2, 1, SOFT);
    r(14, 3 + i * 3, 2, 1, SOFT);
  }
  r(2, 2, 12, 12, INK);
  r(3, 3, 10, 10, '#5b6474');
  r(5, 5, 6, 6, BLUE);
  r(5, 5, 6, 1, '#7fa6ea');
}

/** A gold cup (the buddy page when the buddy is not in the office to be drawn). */
function trophyIcon(g, x, y, s = 1) {
  const r = (a, b, c, d, col) => rect(g, x + a * s, y + b * s, c * s, d * s, col);
  r(2, 0, 12, 9, INK);
  r(3, 1, 10, 7, GOLD);
  r(0, 2, 3, 4, INK);
  r(13, 2, 3, 4, INK);
  r(1, 3, 2, 2, PAPER);
  r(13, 3, 2, 2, PAPER);
  r(4, 8, 8, 2, INK);
  r(6, 9, 4, 3, INK);
  r(7, 9, 2, 3, GOLD_DARK);
  r(4, 12, 8, 3, INK);
  r(5, 13, 6, 1, GOLD);
  r(5, 2, 2, 4, '#f6d27a');
}

/** A podium block with a pixel "1" on it, for whoever comes first. */
function podium(g, x, y, w) {
  rect(g, x, y, w, 15, INK);
  rect(g, x + 1, y + 1, w - 2, 13, GOLD);
  rect(g, x + 1, y + 1, w - 2, 1, '#f6d27a');
  rect(g, x + 1, y + 12, w - 2, 2, GOLD_DARK);
  digits(g, '1', x + Math.round((w - 6) / 2), y + 3, 2, INK, true);
}

// The pages, one painter each: (g, page, words, ctx).

function paintCover(g, page, w) {
  say(g, w.issue, M, 14, 6, { color: SOFT, maxW: CW - 40 });
  say(g, w.folio, W - M, 14, 6, { color: SOFT, align: 'right' });
  // The masthead, as large as it fits.
  let size = 19;
  g.font = fontOf(size, 800);
  const mw = g.measureText(w.masthead).width;
  if (mw > CW) size = Math.max(11, Math.floor((size * CW) / mw));
  say(g, w.masthead, W / 2, 37, size, { weight: 800, align: 'center', maxW: CW });
  rect(g, M, 42, CW, 2, INK);
  rect(g, M, 45, CW, 1, INK);
  say(g, w.byline, W / 2, 55, 6, { color: SOFT, align: 'center', maxW: CW });
  rect(g, M, 59, CW, 1, FAINT);
  // The year in big digits, printed a little off in red as cheap colour printing does, with fireworks.
  const year = String(page.year);
  const yw = digitsWidth(year, 4);
  const yx = Math.round((W - yw) / 2);
  digits(g, year, yx + 2, 70, 4, RED);
  digits(g, year, yx, 68, 4, INK);
  burst(g, yx - 14, 72, RED);
  burst(g, yx + yw + 12, 70, GOLD);
  burst(g, yx + yw + 7, 91, BLUE);
  burst(g, yx - 9, 93, GREEN);
  const last = sayLines(g, w.headline, W / 2, 116, 11, 13, CW - 8, 2, { weight: 700, align: 'center', balance: true });
  rect(g, M + 24, last + 7, CW - 48, 1, FAINT);
  if (!w.index.length) return;
  // What is inside: each page's tag and number, in two columns with dotted leaders, in the middle
  // of the room left above the foot.
  const rows = Math.ceil(w.index.length / 2);
  const room = FOOT_RULE - 4 - (last + 8);
  const top = last + 8 + Math.max(6, Math.floor((room - (14 + rows * 11)) / 2));
  say(g, w.inside, M, top + 8, 7, { weight: 700, color: RED });
  const colW = (CW - 8) / 2;
  w.index.forEach((x, i) => {
    const col = i < rows ? 0 : 1;
    const row = col ? i - rows : i;
    const cx = Math.round(M + col * (colW + 8));
    const cy = top + 21 + row * 11;
    const num = String(x.n);
    const lw = say(g, x.label, cx, cy, 7, { maxW: colW - 14 });
    dots(g, Math.ceil(cx + lw + 3), cy - 1, Math.max(0, Math.floor(colW - lw - 12)));
    say(g, num, cx + colW, cy, 7, { weight: 700, align: 'right' });
  });
}

function paintCounts(g, page, w) {
  let y = head(g, w);
  // Tasks and conversations side by side in big digits, the same size for both, a gap between them.
  const colW = Math.floor((CW - 8) / 2);
  const s = Math.min(...w.big.map((b) => digitScale(b.value, colW - 6, 4)));
  w.big.forEach((b, i) => {
    const cx = M + i * (colW + 8);
    const dw = digitsWidth(b.value, s);
    digits(g, b.value, cx + Math.round((colW - dw) / 2), y + 4, s, i ? BLUE : RED);
    say(g, b.label, cx + colW / 2, y + 4 + 7 * s + 12, 8, { weight: 600, color: SOFT, align: 'center', maxW: colW });
  });
  for (let k = y + 2; k < y + 7 * s + 18; k += 2) rect(g, W / 2, k, 1, 1, FAINT);
  // How the year splits between the two, as one bar in their colours.
  const by = y + 7 * s + 22;
  const total = page.tasks + page.chats;
  const red = total ? Math.round(((CW - 2) * page.tasks) / total) : 0;
  rect(g, M, by, CW, 6, INK);
  rect(g, M + 1, by + 1, red, 4, RED);
  rect(g, M + 1 + red, by + 1, CW - 2 - red, 4, BLUE);
  rect(g, M + 1, by + 1, CW - 2, 1, 'rgba(255, 255, 255, 0.28)');
  y = by + 14;
  if (w.days) {
    rect(g, M, y, CW, 1, FAINT);
    // A little calendar page, then the days at work.
    rect(g, M, y + 8, 11, 11, INK);
    rect(g, M + 1, y + 9, 9, 9, WHITE);
    rect(g, M + 1, y + 9, 9, 3, RED);
    for (const [dx, dy] of [[2, 13], [5, 13], [2, 15], [5, 15]]) rect(g, M + dx, y + dy, 2, 1, SOFT);
    say(g, w.days, M + 16, y + 17, 9, { weight: 700, maxW: CW - 16 });
    y += 26;
  }
  if (w.first) {
    dots(g, M, y, CW);
    say(g, w.first.label, M, y + 12, 7, { weight: 700, color: RED, maxW: CW / 2 });
    say(g, `${w.first.when} · ${w.first.kind}`, W - M, y + 12, 6, { color: SOFT, align: 'right', maxW: CW / 2 });
    sayLines(g, w.first.title, M, y + 26, 10, 13, CW, Math.max(1, Math.min(3, Math.floor((FOOT_RULE - 6 - (y + 26)) / 13) + 1)), { weight: 600 });
  }
}

function paintBusiest(g, page, w) {
  let y = head(g, w);
  if (w.day) {
    // A tear-off calendar page: the month on its red band, the day in big digits.
    const cx = M + 1;
    rect(g, cx + 2, y + 2, 44, 46, 'rgba(43, 42, 51, 0.18)');
    rect(g, cx, y, 44, 46, INK);
    rect(g, cx + 1, y + 1, 42, 44, WHITE);
    rect(g, cx + 1, y + 1, 42, 11, RED);
    for (const rx of [cx + 10, cx + 31]) rect(g, rx, y - 2, 3, 5, INK);
    say(g, w.day.month, cx + 22, y + 9, 6, { weight: 700, color: WHITE, align: 'center', maxW: 40 });
    const ds = digitScale(w.day.d, 38, 4);
    const dw = digitsWidth(w.day.d, ds);
    digits(g, w.day.d, cx + Math.round((44 - dw) / 2), y + 16 + Math.round((28 - 7 * ds) / 2), ds, INK);
    const tx = M + 54;
    const tw = CW - 54;
    say(g, w.day.label, tx, y + 7, 7, { weight: 700, color: RED, maxW: tw });
    say(g, w.day.date, tx, y + 21, 11, { weight: 700, maxW: tw });
    say(g, w.day.weekday, tx, y + 31, 7, { color: SOFT, maxW: tw });
    sayLines(g, w.day.n, tx, y + 42, 7, 9, tw, 2);
    y += 58;
  }
  if (w.month) {
    dots(g, M, y, CW);
    say(g, w.month.label, M, y + 12, 7, { weight: 700, color: RED, maxW: CW });
    const nw = say(g, w.month.name, M, y + 27, 12, { weight: 700, maxW: CW / 2 });
    say(g, w.month.n, M + nw + 6, y + 27, 7, { color: SOFT, maxW: CW - nw - 6 });
    y += 36;
  }
  if (!page.months) return;
  // The year month by month: twelve bars on a baseline, the busiest red, its count over it.
  const base = FOOT_RULE - 12;
  say(g, w.chart, M, y + 8, 6, { weight: 600, color: SOFT });
  const top = y + 14;
  const maxH = Math.max(8, base - top - 1);
  const most = Math.max(...page.months, 1);
  const peak = page.month ? page.month.month - 1 : page.months.indexOf(most);
  const bw = 9;
  const gap = 3;
  const x0 = M + Math.floor((CW - (12 * bw + 11 * gap)) / 2);
  page.months.forEach((n, i) => {
    const h = n ? Math.max(1, Math.round((n / most) * (maxH - 7))) : 0;
    const bx = x0 + i * (bw + gap);
    if (h) {
      rect(g, bx, base - h, bw, h, i === peak ? RED : '#8f8878');
      rect(g, bx, base - h, bw, 1, i === peak ? '#e0645a' : '#aaa393');
    }
    const label = String(i + 1);
    digits(g, label, bx + Math.round((bw - digitsWidth(label, 1, true)) / 2), base + 3, 1, i === peak ? RED : SOFT, true);
    if (i === peak && n) {
      const v = String(n);
      digits(g, v, bx + Math.round((bw - digitsWidth(v, 1, true)) / 2), base - h - 7, 1, RED, true);
    }
  });
  rect(g, M, base, CW, 1, INK);
}

/** The tag and the quoted title from baseline y, in as many lines as there is room for. */
function titleBlock(g, w, y, maxLines = 3) {
  tag(g, w.kind, M, y);
  const room = Math.floor((FOOT_RULE - 8 - (y + 24)) / 12) + 1;
  return sayLines(g, w.title, M, y + 24, 9, 12, CW, Math.max(1, Math.min(maxLines, room)), { weight: 600 });
}

function paintLatest(g, page, w) {
  let y = head(g, w);
  // A night sky with the moon, and the time in warm lamp-yellow digits.
  const bh = 52;
  rect(g, M, y, CW, bh, NIGHT);
  rect(g, M, y, CW, 1, '#3a4670');
  const rng = makeRng(hashStr('report-stars:' + w.time));
  for (let i = 0; i < 14; i++) rect(g, M + 3 + Math.floor(rng() * (CW - 6)), y + 3 + Math.floor(rng() * (bh - 6)), 1, 1, i % 4 ? '#8d98c2' : '#ffffff');
  twinkle(g, M + 40, y + 9, '#ffffff');
  twinkle(g, W - M - 9, y + 41, '#dfe6ff');
  moon(g, M + 16, y + 18, 9, '#f3d97a');
  const s = digitScale(w.time, CW - 44, 4);
  const tw = digitsWidth(w.time, s);
  const tx = M + 34 + Math.round((CW - 34 - tw) / 2);
  digits(g, w.time, tx + 1, y + Math.round((bh - 7 * s) / 2) + 1, s, '#8a5a12');
  digits(g, w.time, tx, y + Math.round((bh - 7 * s) / 2), s, '#ffd25c');
  y += bh;
  say(g, w.date, W / 2, y + 14, 9, { weight: 700, align: 'center', maxW: CW });
  if (w.note) say(g, w.note, W / 2, y + 24, 6, { color: SOFT, align: 'center', maxW: CW });
  y += w.note ? 32 : 24;
  dots(g, M, y, CW);
  // The desk in the corner below, when the title's last line leaves room for it (its lamp starts two rows down).
  const last = titleBlock(g, w, y + 8);
  if (last + 2 <= FOOT_RULE - 29) nightDesk(g, W - M - 48, FOOT_RULE - 29);
}

/** A desk at night (the latest start): a lamp and its light, a laptop still on, a mug with steam. 50 × 26. */
function nightDesk(g, x, y) {
  for (let i = 0; i < 13; i++) rect(g, x + 8 - Math.floor(i / 2), y + 9 + i, 6 + i, 1, 'rgba(255, 214, 102, 0.22)');
  rect(g, x + 7, y + 4, 9, 5, INK);
  rect(g, x + 8, y + 5, 7, 3, GOLD);
  rect(g, x + 4, y + 2, 4, 1, INK);
  rect(g, x + 3, y + 3, 1, 19, INK);
  rect(g, x + 4, y + 3, 3, 1, INK);
  rect(g, x, y + 21, 8, 2, INK);
  rect(g, x + 17, y + 6, 18, 13, INK);
  rect(g, x + 18, y + 7, 16, 11, '#cfe0ff');
  rect(g, x + 20, y + 9, 9, 1, BLUE);
  rect(g, x + 20, y + 11, 6, 1, SOFT);
  rect(g, x + 20, y + 13, 10, 1, BLUE);
  rect(g, x + 20, y + 15, 4, 1, SOFT);
  rect(g, x + 14, y + 19, 24, 2, '#9aa3ad');
  rect(g, x + 14, y + 21, 24, 1, INK);
  rect(g, x + 39, y + 14, 6, 8, INK);
  rect(g, x + 40, y + 15, 4, 6, WHITE);
  rect(g, x + 40, y + 15, 4, 1, '#8a5a3c');
  rect(g, x + 45, y + 16, 2, 1, INK);
  rect(g, x + 46, y + 17, 1, 2, INK);
  rect(g, x + 45, y + 19, 2, 1, INK);
  for (const [dx, dy] of [[41, 12], [42, 11], [41, 10], [43, 9]]) rect(g, x + dx, y + dy, 1, 1, FAINT);
  rect(g, x - 2, y + 23, 52, 2, '#8a5a3c');
  rect(g, x - 2, y + 25, 52, 1, '#6b4429');
}

function paintLongest(g, page, w) {
  let y = head(g, w);
  const s = digitScale(w.value, CW - 8, 4);
  const dw = digitsWidth(w.value, s);
  const dx = M + Math.round((CW - dw) / 2);
  digits(g, w.value, dx + 2, y + 2, s, '#9fb7e8');
  digits(g, w.value, dx, y, s, INK);
  say(g, w.unit, W / 2, y + 7 * s + 13, 9, { weight: 600, color: SOFT, align: 'center', maxW: CW });
  y += 7 * s + 20;
  // The conversation as speech bubbles, each standing for w.per messages: yours and the AI's as a
  // chat goes (now one, now the other, the same on every showing), not in tidy columns.
  const n = Math.max(1, Math.round(page.n / w.per));
  const perRow = 12;
  const rows = Math.ceil(n / perRow);
  const rng = makeRng(hashStr('report-chat:' + page.n));
  let mine = true;
  for (let i = 0; i < n; i++) {
    const row = Math.floor(i / perRow);
    const inRow = row < rows - 1 ? perRow : n - row * perRow;
    miniBubble(g, M + Math.round((CW - (inRow * 12 - 5)) / 2) + (i % perRow) * 12, y + row * 8, mine);
    if (rng() < 0.6) mine = !mine;
  }
  say(g, w.perText, W / 2, y + rows * 8 + 7, 6, { color: SOFT, align: 'center', maxW: CW });
  y += rows * 8 + 14;
  dots(g, M, y, CW);
  say(g, w.date, W - M, y + 15, 7, { color: SOFT, align: 'right', maxW: CW / 2 });
  titleBlock(g, w, y + 8, 3);
}

/** A speech bubble 7 × 6: yours (grey, its tail on the right) or the AI's (blue, tail on the left). */
function miniBubble(g, x, y, mine) {
  const c = mine ? '#a39b8a' : BLUE;
  rect(g, x + 1, y, 5, 5, c);
  rect(g, x, y + 1, 7, 3, c);
  rect(g, mine ? x + 5 : x + 1, y + 5, 1, 1, c);
}

/** The buddy, project or model found most often: their picture on a podium, the name, the count, then the next two. */
function paintTop(g, page, w, ctx) {
  let y = head(g, w);
  const first = w.top[0];
  // The picture: the buddy's own figure where it can be drawn (twice its size), else an icon.
  const px = M + 1;
  const pw = 50;
  const podiumY = y + 74;
  podium(g, px, podiumY, pw);
  if (page.kind === 'buddy' && ctx.figure) {
    // Feet (the sprite's row CHAR_FOOT_Y) on the podium's top edge.
    g.imageSmoothingEnabled = false;
    g.drawImage(ctx.figure, px + Math.round((pw - 48) / 2), podiumY - (CHAR_FOOT_Y + 1) * 2, 48, 72);
  } else {
    // An icon three times its size, standing on the podium: [painter, its height in icon pixels].
    const [icon, ih] = page.kind === 'project' ? [folderIcon, 14] : page.kind === 'model' ? [chipIcon, 16] : [trophyIcon, 15];
    icon(g, px + 1, podiumY - 1 - ih * 3, 3);
  }
  // Beside it: first place, the name, and the count in big digits.
  const tx = M + 60;
  const tw = CW - 60;
  say(g, first.rank, tx, y + 10, 7, { weight: 700, color: RED, maxW: tw });
  const size = fitSize(g, first.name, tw, 2, 13, 9, 800);
  const last = sayLines(g, first.name, tx, y + 26, size, size + 2, tw, 2, { weight: 800 });
  const s = digitScale(first.value, tw - 24, 3);
  digits(g, first.value, tx, last + 10, s, BLUE);
  say(g, first.unit, tx + digitsWidth(first.value, s) + 4, last + 10 + 7 * s, 8, { weight: 600, color: SOFT, maxW: tw - digitsWidth(first.value, s) - 4 });
  y = podiumY + 24;
  // The next two, a line each: place, name, count, dotted between.
  for (const x of w.top.slice(1)) {
    dots(g, M, y, CW);
    const rw = say(g, x.rank, M, y + 13, 7, { weight: 700, color: SOFT });
    const count = `${x.value} ${x.unit}`;
    g.font = fontOf(7, 500);
    const cw = Math.ceil(g.measureText(count).width);
    const nameW = CW - rw - cw - 14;
    say(g, x.name, M + rw + 6, y + 13, fitSize(g, x.name, nameW, 1, 9, 7, 700), { weight: 700, maxW: nameW });
    say(g, count, W - M, y + 13, 7, { color: SOFT, align: 'right' });
    y += 20;
  }
}

function paintPhoto(g, page, w, ctx) {
  const y = head(g, w);
  const endY = FOOT_RULE - 7; // the end mark's baseline, at the foot of the page
  const room = endY - 14 - y; // for the print and its caption, which go in the middle of it
  const photo = ctx.photo;
  if (!photo || !photo.canvas || !(photo.w > 0) || !(photo.h > 0)) {
    // Not taken yet (it is taken just after the window opens): an empty print.
    rect(g, M + 20, y + 16, CW - 40, room - 32, '#e7dfcb');
    say(g, w.caption, W / 2, y + room / 2 + 2, 7, { color: SOFT, align: 'center', maxW: CW - 48 });
  } else {
    // Everything on whole device pixels, so the print's edges stay sharp at any scale.
    const k = ctx.k || 1;
    const snap = (v) => Math.round(v * k) / k;
    const at = photoPlace(photo, CW - 8, room - 14 - 8, k);
    at.w = snap(at.w);
    at.h = snap(at.h);
    const fw = at.w + 8;
    const fh = at.h + 8;
    const fx = snap(M + (CW - fw) / 2);
    const fy = snap(y + Math.max(0, (room - (fh + 14)) / 2));
    // A print with a white border and a soft shadow, the photo inside it, its caption under it.
    rect(g, fx + 2, fy + 2, fw, fh, 'rgba(43, 42, 51, 0.2)');
    rect(g, fx, fy, fw, fh, '#ffffff');
    rect(g, fx, fy, fw, 1, '#e4dccb');
    g.imageSmoothingEnabled = at.smooth;
    if (at.smooth) g.imageSmoothingQuality = 'high';
    g.drawImage(photo.canvas, fx + 4, fy + 4, at.w, at.h);
    g.imageSmoothingEnabled = false;
    say(g, w.caption, W / 2, Math.round(fy + fh + 11), 6, { color: SOFT, align: 'center', maxW: CW });
  }
  // The end of the paper, between two little rules.
  g.font = fontOf(7, 700);
  const ew = Math.ceil(g.measureText(w.end).width);
  rect(g, Math.round(W / 2 - ew / 2 - 16), endY - 3, 10, 1, RED);
  rect(g, Math.round(W / 2 + ew / 2 + 6), endY - 3, 10, 1, RED);
  say(g, w.end, W / 2, endY, 7, { weight: 700, color: RED, align: 'center' });
}

/**
 * Where the photo goes in a box of boxW × boxH art px at k device px per art px: { w, h } in art px
 * and whether it is smoothed. Bigger than the box, it is scaled down to fit, smoothed (pixel art
 * shrunk without smoothing would lose whole rows); smaller, it is scaled up by the largest whole
 * number of device pixels per photo pixel that fits, sharp.
 */
export function photoPlace(photo, boxW, boxH, k) {
  const fit = Math.min((boxW * k) / photo.w, (boxH * k) / photo.h);
  if (fit >= 1) {
    const up = Math.floor(fit + 1e-9);
    return { w: (photo.w * up) / k, h: (photo.h * up) / k, smooth: false };
  }
  return { w: (photo.w * fit) / k, h: (photo.h * fit) / k, smooth: true };
}

const PAINT = { cover: paintCover, counts: paintCounts, busiest: paintBusiest, latest: paintLatest, longest: paintLongest, buddy: paintTop, project: paintTop, model: paintTop, photo: paintPhoto };

/**
 * Draw one page with its top-left at the origin of `g`'s current transform (art px; the transform
 * holds the device pixels per art pixel, `ctx.k`). `ctx` as reportWords takes it, and: figure (the
 * buddy's sprite, for the buddy page, or null), photo ({ canvas, w, h, date } of the group photo, or
 * null while it is being taken).
 */
export function drawReportPage(g, page, ctx) {
  const w = reportWords(page, ctx);
  g.imageSmoothingEnabled = false;
  paper(g, `${page.kind}:${ctx.index}`);
  (PAINT[page.kind] || (() => {}))(g, page, w, ctx);
  foot(g, w);
  return w;
}

/**
 * One page on `canvas`, sized here: REPORT_PAGE_W × REPORT_PAGE_H art px at `k` device px each.
 * Returns the page's words (reportWords).
 */
export function renderReportPage(canvas, page, ctx) {
  const k = Math.max(1, Math.floor(ctx.k || 1));
  if (canvas.width !== W * k) canvas.width = W * k;
  if (canvas.height !== H * k) canvas.height = H * k;
  const g = canvas.getContext('2d');
  g.setTransform(k, 0, 0, k, 0, 0);
  const words = drawReportPage(g, page, { ...ctx, k });
  g.setTransform(1, 0, 0, 1, 0, 0);
  return words;
}

/**
 * Device pixels per art pixel for a page shown in a box of boxW × boxH CSS px: the largest whole
 * number at which the page fits, at most 3 CSS px per art px. When fitting the height would make it
 * smaller than 1.5 CSS px per art px (the small words would be hard to read), it fits the width only
 * and the box scrolls.
 */
export function reportScale(boxW, boxH, dpr = 1) {
  const fitW = Math.floor((Math.max(0, boxW) * dpr) / W + 1e-9);
  const fitH = Math.floor((Math.max(0, boxH) * dpr) / H + 1e-9);
  const cap = Math.max(1, Math.floor(3 * dpr + 1e-9));
  let k = Math.min(fitW, fitH);
  const readable = Math.ceil(1.5 * dpr - 1e-9);
  if (k < readable) k = Math.min(fitW, readable);
  return Math.max(1, Math.min(k, cap));
}

// ── The sheet (the whole report as one picture) ──────────────────────────────────────────────

const SHEET_MARGIN = 12;
const SHEET_GAP = 8;
const SHEET_HEAD = 22;

/**
 * Where the pages go on the saved sheet: { cols, rows, w, h (art px), at: [{ x, y }] }. Up to three
 * pages in a row, four as two by two, more three to a row; a title strip over them.
 */
export function reportSheetLayout(n) {
  const count = Math.max(1, n);
  const cols = count <= 3 ? count : count === 4 ? 2 : 3;
  const rows = Math.ceil(count / cols);
  const at = Array.from({ length: n }, (_, i) => ({
    x: SHEET_MARGIN + (i % cols) * (W + SHEET_GAP),
    y: SHEET_MARGIN + SHEET_HEAD + Math.floor(i / cols) * (H + SHEET_GAP),
  }));
  return { cols, rows, w: 2 * SHEET_MARGIN + cols * W + (cols - 1) * SHEET_GAP, h: 2 * SHEET_MARGIN + SHEET_HEAD + rows * H + (rows - 1) * SHEET_GAP, at };
}

/** The sheet factors to try, largest first: REPORT_SHEET_FACTOR down to 1. */
export function reportSheetFactors(want = REPORT_SHEET_FACTOR) {
  const out = [];
  for (let f = Math.max(1, Math.floor(want)); f >= 1; f--) out.push(f);
  return out;
}

/**
 * Every page on one sheet, on `canvas` (sized here) at `ctx.factor` sheet pixels per art pixel: a
 * title strip (the report's title, the date it was made), then the pages in reading order, each with
 * a shadow. Returns { w, h, factor, cols, rows }.
 */
export function renderReportSheet(canvas, pages, ctx) {
  const F = Math.max(1, Math.floor(ctx.factor || 1));
  const L = reportSheetLayout(pages.length);
  canvas.width = L.w * F;
  canvas.height = L.h * F;
  const g = canvas.getContext('2d');
  g.setTransform(F, 0, 0, F, 0, 0);
  g.imageSmoothingEnabled = false;
  rect(g, 0, 0, L.w, L.h, '#d9d1bf');
  const rng = makeRng(hashStr('report-sheet'));
  for (let i = 0; i < (L.w * L.h) / 400; i++) rect(g, Math.floor(rng() * L.w), Math.floor(rng() * L.h), 1, 1, i % 2 ? '#d1c8b4' : '#e0d9c8');
  say(g, ctx.t('report_title', { year: ctx.year }), SHEET_MARGIN, SHEET_MARGIN + 12, 11, { weight: 800, maxW: L.w / 2 });
  say(g, `${ctx.t('report_paper')} · ${ctx.date ? photoDate(ctx.date) : ''}`, L.w - SHEET_MARGIN, SHEET_MARGIN + 12, 7, { color: SOFT, align: 'right', maxW: L.w / 2 });
  pages.forEach((page, i) => {
    const { x, y } = L.at[i];
    g.setTransform(F, 0, 0, F, 0, 0);
    rect(g, x + 2, y + 2, W, H, 'rgba(43, 42, 51, 0.22)');
    g.setTransform(F, 0, 0, F, F * x, F * y);
    drawReportPage(g, page, { ...ctx, k: F, index: i + 1, count: pages.length, pages });
  });
  g.setTransform(1, 0, 0, 1, 0, 0);
  return { w: canvas.width, h: canvas.height, factor: F, cols: L.cols, rows: L.rows };
}
