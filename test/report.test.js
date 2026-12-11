// The year in review (owner, 2026-12-11: 「在「更多」里加「<year> 年度报告」：几页像素风的小报，可以前后翻……
// 最后一页是整间办公室的合影……整份报告能像合影一样存成图片……存之前要提醒」): which pages a year's report has
// (a page whose numbers are missing is left out), what each says (on the page and for screen
// readers, in both languages), the pages drawn on whole device pixels, the whole report on one sheet
// under a file name the photo op takes, and the window: nothing kept by opening it, one picture kept
// the way the group photo is when the owner saves it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { reportPages, reportWords, renderReportPage, renderReportSheet, reportSheetLayout, reportSheetFactors, reportScale, reportFileName, prettyModel, countText, photoPlace, wrapText, digitsWidth, yearOver, REPORT_PAGE_W, REPORT_PAGE_H, REPORT_SHEET_FACTOR } from '../src/report.js';
import { depositLabel } from '../src/logic.js';
import { cleanReport, statsPart, reportYear } from '../src/history.js';
import { makeT, hasString } from '../src/i18n.js';
import { photoArgs, PHOTO_MAX_BYTES } from '../src/viewtool.js';
import { encodePng } from '../src/png.js';
import { Renderer } from '../src/render.js';
import { THEMES } from '../src/palette.js';
import { buildModel } from '../src/model.js';
import { buildLayout } from '../src/layout.js';
import { Office, TICK_MS } from '../src/behavior.js';
import { demoSnapshot } from '../src/demo.js';

// ── No DOM here: canvases that remember what was drawn on them (as in photo.test.js) ─────────

class FakeImageData {
  constructor(data, width, height) {
    Object.assign(this, { data, width, height });
  }
}
let canvasCount = 0;
class FakeCanvas {
  constructor(width = 0, height = 0) {
    Object.assign(this, { width, height, style: {}, ops: [], n: ++canvasCount });
  }
  getContext() {
    if (!this.ctx) this.ctx = recorder(this);
    return this.ctx;
  }
}
/** A 2D context that logs every call and property set (text is 6 px a character). */
function recorder(canvas) {
  return new Proxy({}, {
    get(t, k) {
      if (k === 'canvas') return canvas;
      if (k === 'measureText') return (s) => ({ width: Array.from(String(s)).length * 6 });
      if (k in t) return t[k];
      return (...a) => {
        canvas.ops.push({ op: String(k), args: a, state: { ...t } });
      };
    },
    set(t, k, v) {
      t[k] = v;
      canvas.ops.push({ op: String(k) + '=', args: [v] });
      return true;
    },
  });
}
globalThis.OffscreenCanvas = FakeCanvas;
globalThis.ImageData = FakeImageData;

const texts = (c) => c.ops.filter((o) => o.op === 'fillText').map((o) => o.args[0]);
const zh = makeT('zh-CN');
const en = makeT('en');

// A year of fictional numbers, through history.js as the snapshot brings them.
const RAW = {
  year: 2026,
  tasks: 640,
  chats: 286,
  days: 211,
  months: [40, 38, 61, 70, 80, 79, 90, 85, 110, 118, 133, 22],
  busiestDay: { date: '2026-10-14', n: 37 },
  busiestMonth: { month: 11, n: 133 },
  latest: { at: new Date(2026, 2, 14, 2, 47).getTime(), title: '赶在上线前修好登录页', task: true },
  longest: { at: new Date(2026, 4, 6, 15, 20).getTime(), title: 'Rewrite the kite tracker sync', n: 4210, task: true },
  first: { at: new Date(2026, 0, 2, 9, 12).getTime(), title: '新年第一件事：清理收件箱', task: false },
  buddies: [{ id: 'bot_1760000000000_a', name: '小橙', n: 300 }, { id: 'bot_1760000000001_b', name: '', n: 120 }, { id: 'cindy-default', name: 'Pebble', n: 1 }],
  projects: [{ path: '/Users/someone/Code/kite-tracker', name: 'kite-tracker', n: 250 }, { path: '/Users/someone/Code/plain-notes', name: '', n: 1 }],
  models: [{ id: 'claude-opus-4-5', n: 500 }, { id: 'gpt-5-codex', n: 200 }, { id: 'claude-3-5-sonnet-20241022', n: 50 }],
};
const REPORT = cleanReport(RAW);
const kinds = (pages) => pages.map((p) => p.kind);
const ctxFor = (pages, t, lang, extra = {}) => ({ t, lang, year: 2026, pages, count: pages.length, ...extra });
const wordsOf = (pages, kind, t, lang, extra) => {
  const i = pages.findIndex((p) => p.kind === kind);
  return reportWords(pages[i], { ...ctxFor(pages, t, lang, extra), index: i + 1 });
};

// ── Which pages ──────────────────────────────────────────────────────────────────────────────

test('the pages: the cover, then each page whose numbers are there, the group photo last', () => {
  assert.deepEqual(kinds(reportPages(REPORT, { year: 2026, photo: true })), ['cover', 'counts', 'busiest', 'latest', 'longest', 'buddy', 'project', 'model', 'photo']);
  assert.deepEqual(kinds(reportPages(REPORT, { year: 2026 })), ['cover', 'counts', 'busiest', 'latest', 'longest', 'buddy', 'project', 'model'], 'no photo taken: no last page');
  const without = (patch) => kinds(reportPages(cleanReport({ ...RAW, ...patch }), { year: 2026, photo: true }));
  assert.ok(!without({ tasks: 0, chats: 0 }).includes('counts'), 'nothing opened: no counts');
  assert.ok(!without({ busiestDay: null, busiestMonth: null }).includes('busiest'));
  assert.ok(without({ busiestDay: null }).includes('busiest'), 'the month alone is still a page');
  assert.ok(!without({ latest: null }).includes('latest'));
  assert.ok(!without({ longest: { at: 1, title: 'x', n: 0 } }).includes('longest'), 'no messages counted: no page');
  assert.ok(!without({ buddies: [] }).includes('buddy'));
  assert.ok(!without({ projects: [] }).includes('project'));
  assert.ok(!without({ models: null }).includes('model'));
  assert.deepEqual(without({ months: Array(12).fill(0) }).length, 9);
  assert.equal(reportPages(cleanReport({ ...RAW, months: Array(12).fill(0) }), { year: 2026 })[2].months, null, 'no month with anything: no bars');
  // No report: the cover alone says why (still being counted, or not counted), with the photo.
  const loading = reportPages(null, { year: 2026, state: 'loading', photo: true });
  assert.deepEqual(kinds(loading), ['cover', 'photo']);
  assert.equal(loading[0].note, 'loading');
  for (const state of ['error', 'denied', 'unsupported', null]) assert.equal(reportPages(null, { year: 2026, state })[0].note, 'missing');
  // A year with nothing in it yet: the cover says so.
  const empty = reportPages(cleanReport({ year: 2027 }), { year: 2027 });
  assert.deepEqual(kinds(empty), ['cover']);
  assert.equal(empty[0].note, 'empty');
  assert.equal(reportPages(REPORT, { year: 2026 })[0].note, null);
});

test('the report the menu offers: this year, last year\'s in January; the demo has one for it', () => {
  assert.equal(reportYear(new Date(2026, 10, 20)), 2026);
  assert.equal(reportYear(new Date(2027, 0, 15)), 2026);
  for (const at of [new Date(2026, 10, 20, 10, 30), new Date(2027, 0, 15, 10)]) {
    const stats = buildModel(demoSnapshot(0, at.getTime()), { now: at.getTime() }).stats;
    const r = stats.reports.get(reportYear(at));
    assert.ok(r, String(at));
    assert.deepEqual(kinds(reportPages(r, { year: reportYear(at), photo: true })), ['cover', 'counts', 'busiest', 'latest', 'longest', 'buddy', 'project', 'model', 'photo']);
  }
});

// ── What they say ────────────────────────────────────────────────────────────────────────────

test('each page in words (on the page, and as its text for screen readers), in Chinese', () => {
  const pages = reportPages(REPORT, { year: 2026, photo: true });
  const photo = { date: new Date(2026, 11, 18, 16, 40) };
  const w = (kind) => wordsOf(pages, kind, zh, 'zh', { photo });
  const cover = w('cover');
  assert.equal(cover.masthead, '办公室小报');
  assert.equal(cover.issue, '2026 年终特刊');
  assert.equal(cover.headline, '这一年，办公室忙了 211 天');
  assert.deepEqual(cover.index.map((x) => [x.label, x.n]), [['开了多少', 2], ['最忙的日子', 3], ['夜猫子', 4], ['最长的对话', 5], ['伙伴', 6], ['项目', 7], ['模型', 8], ['合影', 9]]);
  assert.equal(cover.alt, '办公室小报，2026 年终特刊。这一年，办公室忙了 211 天。本期看点：开了多少 第 2 版、最忙的日子 第 3 版、夜猫子 第 4 版、最长的对话 第 5 版、伙伴 第 6 版、项目 第 7 版、模型 第 8 版、合影 第 9 版。');
  assert.equal(cover.pageNo, '1 / 9');
  assert.equal(cover.footer, '办公室小报 · 2026');
  assert.equal(w('counts').alt, '这一年开了 926 个任务和对话。640 个任务，286 个对话。在办公室忙了 211 天。新年第一件事：1 月 2 日 09:12，对话 「新年第一件事：清理收件箱」。');
  assert.equal(w('counts').folio, '第 2 版');
  assert.equal(w('busiest').alt, '最忙的一天：10 月 14 日，星期三，这一天开了 37 个任务和对话。最忙的一个月：11 月，这个月开了 133 个任务和对话。每个月开了多少：1 月 40、2 月 38、3 月 61、4 月 70、5 月 80、6 月 79、7 月 90、8 月 85、9 月 110、10 月 118、11 月 133、12 月 22。');
  const latest = w('latest');
  assert.equal(latest.time, '02:47');
  assert.equal(latest.date, '3 月 14 日 星期六');
  assert.equal(latest.note, '凌晨 5 点前开工的，算前一天的晚上', 'a start before 5 am says why it counts as the latest');
  assert.equal(latest.alt, '最晚开工：3 月 14 日 星期六 02:47。凌晨 5 点前开工的，算前一天的晚上。任务 「赶在上线前修好登录页」。');
  const evening = reportPages(cleanReport({ ...RAW, latest: { at: new Date(2026, 6, 1, 23, 58).getTime(), title: '', task: false } }), { year: 2026 });
  const ev = wordsOf(evening, 'latest', zh, 'zh');
  assert.deepEqual([ev.time, ev.note, ev.kind, ev.title], ['23:58', '', '对话', '「没有标题」']);
  const longest = w('longest');
  assert.deepEqual([longest.value, longest.unit, longest.per, longest.perText, longest.date], ['4210', '条消息', 100, '一个气泡 = 100 条消息', '5 月 6 日']);
  assert.equal(longest.alt, '最长的一次对话：任务 「Rewrite the kite tracker sync」。4210 条消息，5 月 6 日。');
  // Who and what came up most: a buddy without a name is "a buddy"; a project without one, its folder.
  assert.deepEqual(w('buddy').top.map((x) => [x.rank, x.name, x.value, x.unit]), [['第 1 名', '小橙', '300', '次'], ['第 2 名', '一位伙伴', '120', '次'], ['第 3 名', 'Pebble', '1', '次']]);
  assert.equal(w('buddy').alt, '最常找的伙伴：小橙，300 次。第 2 名：一位伙伴，120 次。第 3 名：Pebble，1 次。');
  assert.deepEqual(w('project').top.map((x) => [x.name, `${x.value} ${x.unit}`]), [['kite-tracker', '250 个任务'], ['plain-notes', '1 个任务']]);
  assert.deepEqual(w('model').top.map((x) => x.name), ['Claude Opus 4.5', 'GPT-5 Codex', 'Claude 3.5 Sonnet']);
  assert.equal(w('photo').caption, '2026.12.18 · 办公室全体');
  assert.equal(w('photo').alt, '全体合影：2026.12.18 · 办公室全体。全文完。');
  assert.equal(wordsOf(pages, 'photo', zh, 'zh').caption, '正在拍合影…', 'before the photo is taken');
  // The covers that stand alone.
  for (const [state, line] of [['loading', '还在翻这一年的记录，过一会儿再打开看看'], ['error', '这一年的数字没能统计出来']]) {
    const p = reportPages(null, { year: 2026, state });
    const c = reportWords(p[0], { ...ctxFor(p, zh, 'zh'), index: 1 });
    assert.equal(c.headline, line);
    assert.equal(c.index.length, 0);
    assert.equal(c.alt, `办公室小报，2026 年终特刊。${line}。`);
    // With the group photo after it: listed as what is inside, under its heading.
    const withPhoto = reportPages(null, { year: 2026, state, photo: true });
    const cp = reportWords(withPhoto[0], { ...ctxFor(withPhoto, zh, 'zh'), index: 1 });
    assert.equal(cp.alt, `办公室小报，2026 年终特刊。${line}。本期看点：合影 第 2 版。`);
    const drawn = new FakeCanvas();
    renderReportPage(drawn, withPhoto[0], { ...ctxFor(withPhoto, zh, 'zh'), index: 1, k: 2 });
    assert.ok(texts(drawn).includes('本期看点') && texts(drawn).includes('合影'));
  }
});

test('the year so far is the annual issue; once the year is over, the year-end issue', () => {
  const pages = reportPages(REPORT, { year: 2026, photo: true });
  const issue = (t, lang, date) => wordsOf(pages, 'cover', t, lang, { date }).issue;
  assert.equal(issue(zh, 'zh', new Date(2026, 10, 20)), '2026 年度特刊');
  assert.equal(issue(zh, 'zh', new Date(2027, 0, 15)), '2026 年终特刊');
  assert.equal(issue(en, 'en', new Date(2026, 10, 20)), '2026 annual issue');
  assert.equal(issue(en, 'en', new Date(2027, 0, 15)), '2026 year-end issue');
  assert.equal(yearOver(2026, new Date(2026, 11, 31, 23, 59)), false);
  assert.equal(yearOver(2026, new Date(2027, 0, 1)), true);
});

test('each page in words in English: singular where there is one, quotes and dates as English writes them', () => {
  const pages = reportPages(REPORT, { year: 2026, photo: true });
  const w = (kind) => wordsOf(pages, kind, en, 'en', { photo: { date: new Date(2026, 11, 18) } });
  assert.equal(w('cover').alt, 'Office Gazette, 2026 year-end issue. The office was busy on 211 days this year. In this issue: The numbers Page 2, Busiest times Page 3, Night owl Page 4, Longest chat Page 5, Buddies Page 6, Projects Page 7, Models Page 8, Group photo Page 9.');
  assert.equal(w('counts').alt, '926 tasks and conversations this year. 640 tasks and 286 conversations. Busy on 211 days. First of the year: Jan 2, 09:12, Chat “新年第一件事：清理收件箱”.');
  assert.equal(w('busiest').day.date, 'Oct 14');
  assert.equal(w('busiest').day.weekday, 'Wednesday');
  assert.equal(w('busiest').month.name, 'November');
  assert.equal(w('latest').date, 'Saturday, Mar 14');
  assert.equal(w('latest').note, 'A start before 5 am counts as the night before');
  assert.equal(w('longest').perText, 'One bubble = 100 messages');
  assert.deepEqual(w('buddy').top.map((x) => [x.rank, x.name, `${x.value} ${x.unit}`]), [['No. 1', '小橙', '300 times'], ['No. 2', 'A buddy', '120 times'], ['No. 3', 'Pebble', '1 time']]);
  assert.deepEqual(w('project').top.map((x) => `${x.value} ${x.unit}`), ['250 tasks', '1 task']);
  assert.equal(w('photo').caption, 'The whole office, 2026.12.18');
  const one = cleanReport({ ...RAW, tasks: 1, chats: 0, days: 1, longest: { at: 1, title: 'a', n: 1, task: false } });
  const p1 = reportPages(one, { year: 2026 });
  assert.equal(wordsOf(p1, 'cover', en, 'en').headline, 'The office was busy on 1 day this year');
  assert.equal(wordsOf(p1, 'counts', en, 'en').headline, '1 task or conversation this year');
  assert.deepEqual(wordsOf(p1, 'counts', en, 'en').big.map((b) => b.label), ['task', 'conversations']);
  assert.deepEqual([wordsOf(p1, 'longest', en, 'en').unit, wordsOf(p1, 'longest', en, 'en').per], ['message', 1]);
});

test('every report_ string the pages and the window use is there in both languages', () => {
  const src = ['../src/report.js', '../src/app.js', '../src/tips.js'].map((f) => fs.readFileSync(new URL(f, import.meta.url), 'utf8')).join('\n');
  const keys = new Set(src.match(/report_[A-Za-z_]+/g).filter((k) => !/_$/.test(k)));
  // Made from a kind or a note, and the singulars.
  for (const k of ['counts', 'busiest', 'latest', 'longest', 'buddy', 'project', 'model', 'photo']) keys.add(`report_k_${k}`);
  for (const k of ['buddy', 'project', 'model']) keys.add(`report_h_${k}`);
  for (const k of ['loading', 'missing', 'empty']) keys.add(`report_cover_${k}`);
  for (const k of ['report_cover_days', 'report_cover_total', 'report_h_counts', 'report_days', 'report_busiestDay_n', 'report_busiestMonth_n', 'report_bubble', 'report_tasks', 'report_chats', 'report_messages', 'report_timeUnit', 'report_taskUnit', 'report_meta']) keys.add(`${k}_one`);
  for (const k of keys) for (const lang of ['zh-CN', 'en']) assert.ok(hasString(lang, k), `${lang} ${k}`);
  assert.ok(keys.size > 60, `${keys.size} keys`);
});

test('model ids as people say them; counts, file names', () => {
  const cases = {
    'claude-opus-4-5': 'Claude Opus 4.5',
    'claude-sonnet-4-5-20250929': 'Claude Sonnet 4.5',
    'claude-3-5-sonnet-20241022': 'Claude 3.5 Sonnet',
    'claude-haiku-4-5@20251001': 'Claude Haiku 4.5',
    'claude-opus-4-5[1m]': 'Claude Opus 4.5',
    'anthropic/claude-opus-4-1': 'Claude Opus 4.1',
    'us.anthropic.claude-sonnet-4-20250514-v1:0': 'Claude Sonnet 4',
    'gpt-5-codex': 'GPT-5 Codex',
    'gpt-5.1-codex-max': 'GPT-5.1 Codex Max',
    'gpt-4o-mini': 'GPT-4o Mini',
    'gemini-2.5-pro': 'Gemini 2.5 Pro',
    o3: 'o3',
    'kimi-k2': 'kimi-k2',
  };
  for (const [id, name] of Object.entries(cases)) assert.equal(prettyModel(id), name, id);
  assert.equal(prettyModel('x'.repeat(90)).length, 40);
  assert.deepEqual([countText(0), countText(1247), countText(12470), countText(1234567), countText(-3), countText('x')], ['0', '1247', '12,470', '1,234,567', '0', '0']);
  assert.equal(reportFileName(2026, 'zh'), '办公室年度报告-2026.png');
  assert.equal(reportFileName(2026, 'en'), 'office-year-2026.png');
  // Kept through the group photo's own way in (office_view's photo op, or the channel): the name passes.
  for (const lang of ['zh', 'en']) assert.ok(!photoArgs({ data: 'iVBORw0KGgoA', fileName: reportFileName(2026, lang) }).error, lang);
});

test('words wrap at spaces and between CJK characters, never before a closing mark, and end in an ellipsis when cut', () => {
  const g = new FakeCanvas().getContext('2d'); // 6 px a character
  assert.deepEqual(wrapText(g, 'Rewrite the kite tracker sync', 60, 4), ['Rewrite', 'the kite', 'tracker', 'sync']);
  assert.deepEqual(wrapText(g, 'Rewrite the kite tracker sync', 60, 3), ['Rewrite', 'the kite', 'tracker…']);
  assert.deepEqual(wrapText(g, 'Rewrite the kite tracker sync', 60, 2), ['Rewrite', 'the kite…']);
  assert.deepEqual(wrapText(g, '新年第一件事，清理收件箱', 36, 3), ['新年第一件', '事，清理收件', '箱'], 'the comma stays with what comes before it');
  assert.deepEqual(wrapText(g, 'design-tokens', 48, 2), ['design-', 'tokens'], 'a name breaks after its hyphen');
  assert.deepEqual(wrapText(g, 'abcdefghijklmnop', 30, 2), ['abcde', 'fghi…'], 'a word longer than a line is cut where it must be');
  assert.deepEqual(wrapText(g, '', 30, 2), []);
});

// ── Drawing ──────────────────────────────────────────────────────────────────────────────────

/** A photo and a figure as the window has them (canvases of their own). */
const PHOTO = { canvas: new FakeCanvas(2880, 1632), w: 2880, h: 1632, date: new Date(2026, 11, 18, 16, 40) };
const FIGURE = new FakeCanvas(24, 36);

test('a page is drawn on whole device pixels: the canvas sized to the page, every shape and every word on the grid, its words on it', () => {
  const pages = reportPages(REPORT, { year: 2026, photo: true });
  for (const k of [1, 2, 3, 5]) {
    pages.forEach((page, i) => {
      const c = new FakeCanvas();
      const w = renderReportPage(c, page, { ...ctxFor(pages, zh, 'zh'), index: i + 1, k, photo: PHOTO, figure: FIGURE });
      assert.deepEqual([c.width, c.height], [REPORT_PAGE_W * k, REPORT_PAGE_H * k], `${page.kind} at ${k}`);
      const tf = c.ops.filter((o) => o.op === 'setTransform');
      assert.deepEqual(tf[0].args, [k, 0, 0, k, 0, 0]);
      assert.deepEqual(tf.at(-1).args, [1, 0, 0, 1, 0, 0]);
      for (const o of c.ops.filter((x) => x.op === 'fillRect')) {
        assert.ok(o.args.every((v) => Math.abs(v * k - Math.round(v * k)) < 1e-6), `${page.kind} at ${k}: fillRect(${o.args}) off the device grid`);
      }
      for (const o of c.ops.filter((x) => x.op === 'fillText')) assert.ok(Number.isInteger(o.args[1]) && Number.isInteger(o.args[2]), `${page.kind}: "${o.args[0]}" at ${o.args[1]},${o.args[2]}`);
      const said = texts(c).join('\n');
      assert.ok(said.includes(w.footer) && said.includes(w.pageNo), `${page.kind}: the foot`);
      if (page.kind !== 'cover') assert.ok(said.includes(w.kicker), `${page.kind}: its tag`);
      assert.equal(c.ops.filter((o) => o.op === 'imageSmoothingEnabled=')[0].args[0], false, 'sharp pixels');
    });
  }
  const at = (kind) => {
    const c = new FakeCanvas();
    const i = pages.findIndex((p) => p.kind === kind);
    renderReportPage(c, pages[i], { ...ctxFor(pages, zh, 'zh'), index: i + 1, k: 4, photo: PHOTO, figure: FIGURE });
    return c;
  };
  assert.ok(texts(at('cover')).includes('办公室小报'));
  assert.ok(texts(at('cover')).includes('本期看点'));
  assert.ok(texts(at('busiest')).includes('10 月 14 日'));
  assert.ok(texts(at('latest')).some((s) => s.includes('赶在上线前修好登录页')));
  assert.ok(texts(at('buddy')).includes('小橙'));
  assert.ok(texts(at('model')).some((s) => s.startsWith('Claude')));
  // The buddy's own figure, twice its size, sharp; the photo, shrunk into its print smoothly.
  const fig = at('buddy').ops.find((o) => o.op === 'drawImage' && o.args[0] === FIGURE);
  assert.deepEqual(fig.args.slice(3), [48, 72]);
  assert.equal(fig.state.imageSmoothingEnabled, false);
  const shot = at('photo').ops.find((o) => o.op === 'drawImage' && o.args[0] === PHOTO.canvas);
  assert.equal(shot.state.imageSmoothingEnabled, true, 'shrunk: smoothed');
  assert.ok(shot.args[3] <= REPORT_PAGE_W - 20 && Math.abs(shot.args[3] / shot.args[4] - 2880 / 1632) < 0.02, 'whole, in proportion');
  // Without a figure (the buddy has left the office), a cup; before the photo is taken, a word saying so.
  const noFig = new FakeCanvas();
  renderReportPage(noFig, pages[5], { ...ctxFor(pages, zh, 'zh'), index: 6, k: 2, photo: null, figure: null });
  assert.ok(!noFig.ops.some((o) => o.op === 'drawImage'));
  const noPhoto = new FakeCanvas();
  renderReportPage(noPhoto, pages[8], { ...ctxFor(pages, zh, 'zh'), index: 9, k: 2, photo: null });
  assert.ok(texts(noPhoto).includes('正在拍合影…'));
});

test('the photo in its print: shrunk smoothly into the page, or enlarged by whole device pixels and kept sharp', () => {
  const big = photoPlace({ w: 2880, h: 1632 }, 140, 120, 5);
  assert.equal(big.smooth, true);
  assert.ok(Math.abs(big.w - 140) < 1e-9 && big.h < 120);
  const small = photoPlace({ w: 384, h: 900 }, 140, 120, 5);
  assert.equal(small.smooth, true, 'taller than the box: shrunk');
  const tiny = photoPlace({ w: 200, h: 150 }, 140, 120, 4);
  assert.deepEqual(tiny, { w: 100, h: 75, smooth: false }, 'two device pixels per photo pixel');
});

test('the page in the window: the largest whole number of device pixels per art pixel that fits, readable before it fits', () => {
  // A 1440 × 900 window at 2×: the stage about 590 × 640 CSS px.
  assert.equal(reportScale(590, 640, 2), 5);
  // Cindy's sidebar (420 px) at 2× and at 1×.
  assert.equal(reportScale(372, 560, 2), 4);
  assert.equal(reportScale(372, 560, 1), 2);
  // Never more than 3 CSS px per art pixel.
  assert.equal(reportScale(3000, 3000, 1), 3);
  assert.equal(reportScale(3000, 3000, 2), 6);
  // Too short to fit at a readable size: the width decides, the stage scrolls.
  assert.equal(reportScale(372, 200, 2), 3);
  assert.equal(reportScale(0, 0, 2), 1);
  for (const [w, h, d] of [[590, 640, 2], [372, 560, 1.5], [800, 900, 1.25]]) {
    const k = reportScale(w, h, d);
    assert.ok(Number.isInteger(k) && k >= 1);
    assert.ok((REPORT_PAGE_W * k) / d <= w + 1e-9 && (REPORT_PAGE_H * k) / d <= h + 1e-9, `${w}×${h}@${d}`);
  }
});

test('the whole report on one sheet: the pages three to a row in reading order, each drawn whole at the sheet\'s scale', () => {
  assert.equal(REPORT_SHEET_FACTOR, 4);
  assert.deepEqual(reportSheetFactors(), [4, 3, 2, 1]);
  const grid = (n) => [reportSheetLayout(n).cols, reportSheetLayout(n).rows];
  assert.deepEqual([1, 2, 3, 4, 5, 6, 7, 8, 9].map(grid), [[1, 1], [2, 1], [3, 1], [2, 2], [3, 2], [3, 2], [3, 3], [3, 3], [3, 3]]);
  const L = reportSheetLayout(9);
  assert.deepEqual([L.w, L.h], [2 * 12 + 3 * REPORT_PAGE_W + 2 * 8, 2 * 12 + 22 + 3 * REPORT_PAGE_H + 2 * 8]);
  for (let i = 1; i < 9; i++) {
    const [a, b] = [L.at[i - 1], L.at[i]];
    assert.ok(b.y > a.y || b.x >= a.x + REPORT_PAGE_W, 'in reading order, apart');
  }
  const pages = reportPages(REPORT, { year: 2026, photo: true });
  const c = new FakeCanvas();
  const size = renderReportSheet(c, pages, { t: zh, lang: 'zh', year: 2026, date: new Date(2026, 11, 18), photo: PHOTO, figure: FIGURE, factor: 3 });
  assert.deepEqual(size, { w: L.w * 3, h: L.h * 3, factor: 3, cols: 3, rows: 3 });
  assert.deepEqual([c.width, c.height], [L.w * 3, L.h * 3]);
  const placed = c.ops.filter((o) => o.op === 'setTransform' && o.args[4] !== 0).map((o) => o.args);
  assert.deepEqual(placed, L.at.map(({ x, y }) => [3, 0, 0, 3, 3 * x, 3 * y]), 'each page at its place');
  const said = texts(c);
  assert.ok(said.includes('2026 年度报告'), 'the title strip');
  assert.ok(said.includes('办公室小报 · 2026.12.18'));
  for (let i = 1; i <= 9; i++) assert.ok(said.includes(`${i} / 9`), `page ${i}`);
  assert.ok(c.ops.some((o) => o.op === 'drawImage' && o.args[0] === PHOTO.canvas), 'the photo page with its photo');
});

// ── The window ───────────────────────────────────────────────────────────────────────────────

/** Just enough of a page for the report window: elements by id, canvases that can be drawn on and encoded. */
function fakePage() {
  const els = new Map();
  const png = encodePng(1, 1, new Uint8Array([200, 180, 140, 255]));
  const canvas = () => Object.assign(new FakeCanvas(), { toBlob: (cb) => png.then((b) => cb(new Blob([b]))) });
  const el = (id) => {
    const e = id === 'reportPage' || id === 'reportUnder' ? canvas() : { style: {} };
    const classes = new Set(id === 'reportSaved' ? ['is-empty'] : []);
    const attrs = new Map();
    return Object.assign(e, {
      id, hidden: id === 'reportLayer' || id === 'reportUnder', disabled: false, textContent: '', isConnected: true, clientWidth: 590, clientHeight: 640, offsetWidth: 0,
      classList: { add: (...c) => c.forEach((x) => classes.add(x)), remove: (...c) => c.forEach((x) => classes.delete(x)), toggle: (c, on) => (on ? classes.add(c) : classes.delete(c)), contains: (c) => classes.has(c) },
      setAttribute: (k, v) => attrs.set(k, String(v)), getAttribute: (k) => (attrs.has(k) ? attrs.get(k) : null), removeAttribute: (k) => attrs.delete(k),
      focus: () => { doc.activeElement = e; }, contains: () => false, closest: () => null, getClientRects: () => [1], addEventListener() {},
    });
  };
  const doc = {
    activeElement: null,
    body: {},
    getElementById: (id) => {
      if (!els.has(id)) els.set(id, el(id));
      return els.get(id);
    },
    createElement: (tag) => (tag === 'canvas' ? canvas() : el(tag)),
    addEventListener() {},
  };
  globalThis.document = doc;
  globalThis.window = { devicePixelRatio: 2 };
  globalThis.requestAnimationFrame = (cb) => setTimeout(cb, 0);
  return { doc, $: (id) => doc.getElementById(id) };
}

/** The demo office as the page has it, drawn once (so the photo can be taken). */
async function demoApp(mode, at = new Date(2026, 10, 20, 10, 30).getTime()) {
  const { App } = await import('../src/app.js');
  const app = new App({ mode });
  app.model = buildModel(demoSnapshot(0, at), { now: at });
  app.widthTiles = 60;
  app.layout = buildLayout(app.model.teams, 60, app.seatMemory, { entities: app.model.entities, style: 'open', me: true });
  app.office = new Office(app.layout, { now: at, seed: 7 });
  app.office.sync(new Map([...app.model.entities].filter(([, e]) => !e.quiet)), at);
  app.office.tick(at + TICK_MS);
  app.renderer = new Renderer(new FakeCanvas());
  app.renderer.setTheme(THEMES.light);
  app.renderer.setLayout(app.layout);
  app.renderer.resize(app.layout, 1, 2);
  app._paint(at);
  return app;
}

const settle = () => new Promise((r) => setTimeout(r, 150));

test('the window: nothing is kept by opening it or turning its pages; Save as image keeps one picture the way the group photo is', async () => {
  const { $ } = fakePage();
  const app = await demoApp('plugin');
  const asked = [];
  // The logic page: the report as it stands when its titled conversations are checked (unchanged here),
  // and the picture kept.
  app.bridge = { request: async (type, payload, timeout) => (asked.push({ type, payload, timeout }), type === 'report-check' ? { ok: true, changed: false, report: app.model.stats.reports.get(payload.year) } : { ok: true, hash: 'ab'.repeat(32), fileName: payload.fileName }) };
  const kept = () => asked.filter((a) => a.type === 'photo');
  app._openReport();
  const R = app.reportUi;
  assert.equal(app.reportOpen, true);
  assert.equal($('reportLayer').hidden, false);
  assert.equal($('app').inert, true);
  assert.equal(R.year, 2026);
  assert.deepEqual(kinds(R.pages), ['cover', 'counts', 'busiest', 'latest', 'longest', 'buddy', 'project', 'model', 'photo']);
  assert.ok(R.figure, 'the buddy found most often is in the office: their figure');
  assert.equal($('reportTitle').textContent, '2026 年度报告');
  assert.equal($('reportCount').textContent, '1 / 9');
  assert.equal($('reportPrev').getAttribute('aria-disabled'), 'true');
  assert.equal($('reportNames').textContent, zh('report_names'), 'the names warning, before anything is saved');
  assert.equal($('reportSave').hidden, false);
  // Opened while 2026 is still going: the issue of the year so far.
  assert.match($('reportText').textContent, /^办公室小报，2026 年度特刊。/, 'the page as words for screen readers');
  assert.equal($('reportMeta').textContent, '办公室小报 · 年度特刊 · 共 9 版');
  // A whole number of device pixels per art pixel: 590 × 640 CSS px of stage at 2×.
  assert.equal($('reportPage').width, REPORT_PAGE_W * 5);
  assert.equal($('reportPage').style.width, `${(REPORT_PAGE_W * 5) / 2}px`);
  await settle();
  assert.ok(R.photo && R.photo.canvas && R.photo.w > 0, 'the group photo, taken as it opened');
  assert.equal(R.photoPending, false);
  // Turning the pages: forward, to the end, back; each said for screen readers.
  app._reportFlip(1);
  assert.equal($('reportCount').textContent, '2 / 9');
  assert.match($('reportLive').textContent, /^第 2 版，共 9 版。这一年开了/);
  app._reportGo(99);
  assert.equal(R.at, 8);
  assert.equal($('reportNext').getAttribute('aria-disabled'), 'true');
  app._reportFlip(-1);
  assert.equal(R.at, 7);
  assert.deepEqual(kept(), [], 'opening and reading keep nothing');
  assert.deepEqual(asked.map((a) => [a.type, a.payload.year]), [['report-check', 2026]], 'checked as it opened');
  // Save as image: checked again, then every page on one sheet, through the photo's own way in.
  await app._saveReport();
  assert.deepEqual(asked.map((a) => a.type), ['report-check', 'report-check', 'photo']);
  assert.equal(kept().length, 1);
  const pic = kept()[0];
  assert.equal(pic.timeout, 60000);
  assert.equal(pic.payload.fileName, '办公室年度报告-2026.png');
  assert.ok(!photoArgs(pic.payload).error, 'what the logic page takes');
  assert.ok(Math.round((pic.payload.data.length * 3) / 4) <= PHOTO_MAX_BYTES);
  assert.deepEqual(R.saved, { hash: 'ab'.repeat(32), link: null });
  assert.equal($('reportImg').getAttribute('src'), `/media/${'ab'.repeat(32)}.png`, 'shown from the media library');
  assert.equal($('reportFrame').getAttribute('href'), `/preview/${'ab'.repeat(32)}.png`, "a click opens Cindy's viewer");
  assert.equal($('reportOpen').hidden, false);
  assert.equal($('reportSave').hidden, true, 'kept once');
  assert.equal($('reportState').textContent, zh('report_saved_page'));
  await app._saveReport();
  assert.equal(kept().length, 1, 'not kept twice');
  app._closeReport();
  assert.equal(app.reportOpen, false);
  assert.equal($('reportLayer').hidden, true);
  assert.equal($('app').inert, false);
  assert.equal($('reportPage').width, 0, 'the pages go with the window');
});

test('the window in the title-bar view keeps it through office_view and offers Cindy\'s save dialog; the preview only shows it', async () => {
  const { $ } = fakePage();
  const app = await demoApp('app');
  const calls = [];
  const downloads = [];
  app.host = {
    async callServerTool(params) {
      calls.push(params);
      return { structuredContent: { hash: 'cd'.repeat(32), fileName: params.arguments.fileName }, content: [{ type: 'text', text: '{}' }, { type: 'resource_link', uri: `cindy-media://blobs/${'cd'.repeat(32)}.png`, name: 'x.png', mimeType: 'image/png' }] };
    },
    async downloadFile(p) {
      downloads.push(p);
      return {};
    },
  };
  app.lang = 'en';
  app.t = en;
  app._openReport();
  await settle();
  assert.deepEqual(calls, [], 'nothing kept by opening');
  assert.equal($('reportSaveFile').hidden, true);
  await app._saveReport();
  assert.equal(calls.length, 1);
  assert.equal(calls[0].arguments.op, 'photo');
  assert.equal(calls[0].arguments.fileName, 'office-year-2026.png');
  assert.equal($('reportSaveFile').hidden, false, 'Save as… once made');
  assert.match($('reportImg').getAttribute('src'), /^data:image\/png;base64,/, 'shown from what was made (the view cannot reach /media)');
  assert.equal($('reportFrame').getAttribute('href'), null);
  await app._saveReportFile();
  assert.equal(downloads.length, 1);
  assert.equal(downloads[0].contents[0].name, 'office-year-2026.png');
  assert.equal($('reportState').textContent, `${en('report_saved_app')} ${en('photo_savedFile')}`);
  app._closeReport();

  const preview = await demoApp('standalone');
  preview.bridge = { request: async () => assert.fail('the preview keeps nothing') };
  preview._openReport();
  await settle();
  await preview._saveReport();
  assert.ok(preview.reportUi.src.startsWith('data:image/png;base64,'));
  assert.equal(preview.reportUi.saved, null);
  assert.equal($('reportState').textContent, zh('report_preview'));
  assert.equal($('reportSave').hidden, true);
  preview._closeReport();
});

test('opened before this year\'s numbers are in: the cover says so, and the pages come when they do', async () => {
  const { $ } = fakePage();
  const app = await demoApp('plugin');
  const counted = app.model.stats;
  app.model.stats = statsPart({ state: 'loading', at: 1 });
  app._openReport();
  await settle();
  assert.deepEqual(kinds(app.reportUi.pages), ['cover', 'photo']);
  assert.match($('reportText').textContent, /还在翻这一年的记录/);
  app.model.stats = counted;
  app._reportRefresh();
  assert.deepEqual(kinds(app.reportUi.pages), ['cover', 'counts', 'busiest', 'latest', 'longest', 'buddy', 'project', 'model', 'photo']);
  assert.match($('reportText').textContent, /这一年，办公室忙了/);
  app._closeReport();
});

test('the pixel digits: five wide, one pixel apart; a comma and a colon narrower', () => {
  assert.equal(digitsWidth('2026', 1), 4 * 5 + 3);
  assert.equal(digitsWidth('2026', 4), (4 * 5 + 3) * 4);
  assert.equal(digitsWidth('12,470', 1), 5 * 5 + 2 + 5);
  assert.equal(digitsWidth('02:47', 2), (4 * 5 + 1 + 4) * 2);
  assert.equal(digitsWidth('12', 1, true), 3 + 1 + 3);
  assert.equal(digitsWidth('x', 3), 0);
});

test('a saved report is labelled as the year in review in the media library, a photo as a group photo', () => {
  for (const lang of ['zh', 'en']) assert.equal(depositLabel(reportFileName(2026, lang)), 'year in review');
  assert.equal(depositLabel('办公室合影-2026-12-18.png'), 'group photo');
  assert.equal(depositLabel('office-photo-2026-12-18.png'), 'group photo');
  assert.equal(depositLabel(undefined), 'group photo');
});
