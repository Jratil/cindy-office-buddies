// The security check before 0.1.7 (coordinator, 2026-12-11): a conversation deleted or hidden since
// the last read must not reach a saved year report; the whole read of the session list waits between
// pages, carries on from its last page after a failure and stops when it loops or keeps failing; only
// the view that kept a group photo may have it replaced (never the year report, never a picture the
// media library already had); and a throttled sound does not read /kv, a muted one does not use the
// throttle up. Each test fails with its fix taken out.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { HistoryScan, historyRecord, MAX_FAILS, PAGE_GAP_MS } from '../src/stats.js';
import { LogicPage } from '../src/logic.js';
import { viewToolArgs, runViewTool, photoArgs } from '../src/viewtool.js';
import { AppBridge, photoViaTool } from '../src/apphost.js';
import { cleanReport } from '../src/history.js';

const at = (y, m, d, h = 12, mi = 0) => new Date(y, m - 1, d, h, mi).getTime();
const iso = (ms) => new Date(ms).toISOString();
const tool = (obj) => ({ content: [{ type: 'text', text: JSON.stringify(obj) }] });
const NOW = at(2026, 12, 11, 15);

let seq = 0;
function row(o = {}) {
  seq++;
  return {
    id: o.id || `s${seq}`,
    status: o.status || 'active',
    workspaceKind: o.project ? 'project' : 'dialogue',
    workingDir: o.project || '/Users/demo/.cindy/sessions/x',
    createdAt: iso(o.at || at(2026, 3, 1)),
    lastActivityAt: iso((o.at || at(2026, 3, 1)) + 60000),
    title: o.title === undefined ? `会话 ${seq}` : o.title,
    messageCount: o.n === undefined ? 10 : o.n,
    companion: null,
    source: 'desktop',
    hiddenAt: o.hidden ? iso(at(2026, 12, 1)) : undefined,
  };
}

function scanner(call, opts = {}) {
  let t = NOW;
  const waits = [];
  const s = new HistoryScan({ call, now: () => t, wait: async (ms) => { waits.push(ms); t += ms; }, live: () => true });
  return { s, waits, tick: (ms) => { t += ms; } };
}

// ── 1. The report's titled conversations are looked at again before it is shown or saved ───────

test('verify: a titled session deleted, hidden or gone since the last read is dropped; one renamed is taken as it is now', async () => {
  const rows = {
    keep: row({ id: 'keep', at: at(2026, 3, 1, 9), title: '旧标题' }),
    del: row({ id: 'del', at: at(2026, 4, 1, 9), title: '要删的' }),
    hid: row({ id: 'hid', at: at(2026, 5, 1, 9), title: '要藏的' }),
    gone: row({ id: 'gone', at: at(2026, 6, 1, 9), title: '没了' }),
  };
  const asked = [];
  const call = async (name, args) => {
    asked.push(args);
    // As the list is now: renamed, deleted, hidden, gone altogether.
    const now = { keep: { ...rows.keep, title: '新标题' }, del: { ...rows.del, status: 'deleted' }, hid: { ...rows.hid, hiddenAt: iso(NOW) } };
    return { ok: true, sessions: Object.values(now).filter((r) => Date.parse(r.createdAt) >= Date.parse(args.from) && Date.parse(r.createdAt) < Date.parse(args.to)), hasMore: false };
  };
  const { s } = scanner(call);
  for (const r of Object.values(rows)) s.records.set(r.id, historyRecord(r));
  const list = ['keep', 'del', 'hid', 'gone'].map((id) => s.records.get(id));
  assert.equal(await s.verify(list), true);
  assert.deepEqual([...s.records.keys()], ['keep']);
  assert.equal(s.records.get('keep').title, '新标题');
  // Each looked up at its own opening time, deleted and hidden rows included.
  for (const [i, a] of asked.entries()) {
    assert.equal(a.time_field, 'created');
    assert.equal(a.include_deleted, true);
    assert.ok(Date.parse(a.from) <= list[i].at && list[i].at < Date.parse(a.to));
  }
});

/** A logic page whose history was read from `sessions`; `now` is the list as it is when checked. */
async function counted(sessions, now) {
  let list = sessions;
  const host = {
    host: {
      call: async (server, name, args) => {
        if (name !== 'list_sessions') return tool({ ok: true });
        const rows = list.filter((r) => (args.include_deleted || r.status !== 'deleted') && (!args.from || Date.parse(r.createdAt) >= Date.parse(args.from)) && (!args.to || Date.parse(r.createdAt) < Date.parse(args.to)));
        return tool({ ok: true, sessions: rows, hasMore: false });
      },
    },
  };
  const p = new LogicPage(host, { postMessage() {} }, { now: () => NOW, setTimeout: () => 0, clearTimeout() {} });
  p.running = true;
  await p.history.refresh();
  p.countHistory();
  list = now;
  return p;
}

test('checkReport: the longest conversation deleted since the last read leaves the report, and the next one is checked in turn', async () => {
  const sessions = [
    row({ id: 'secret', at: at(2026, 2, 1, 10), title: '机密对话', n: 900 }),
    row({ id: 'also', at: at(2026, 3, 1, 10), title: '也删了', n: 800 }),
    row({ id: 'fine', at: at(2026, 4, 1, 10), title: '普通对话', n: 700 }),
    row({ id: 'early', at: at(2026, 1, 2, 9), title: '第一件事', n: 5 }),
  ];
  // Since the last read: the two longest deleted (their activity did not move: no read of what moved sees it).
  const now = sessions.map((r) => (r.id === 'secret' || r.id === 'also' ? { ...r, status: 'deleted' } : r));
  const p = await counted(sessions, now);
  assert.equal(p.historyCounts.reports[2026].longest.title, '机密对话', 'what the last read had');
  const r = await p.checkReport(2026);
  assert.equal(r.ok, true);
  assert.equal(r.changed, true);
  assert.equal(r.report.longest.title, '普通对话', 'the next longest, itself checked');
  assert.ok(!JSON.stringify(r.report).includes('机密对话') && !JSON.stringify(r.report).includes('也删了'));
  assert.equal(p.snapshot().stats.reports[2026].longest.title, '普通对话', 'the snapshot has it too');
  // Nothing gone: unchanged.
  const again = await p.checkReport(2026);
  assert.deepEqual([again.ok, again.changed], [true, false]);
  // The list unreadable: not checked, so the view saves nothing.
  p.host.host.call = async () => tool({ ok: false, errorCode: 'HOST_NOT_READY' });
  const failed = await p.checkReport(2026);
  assert.deepEqual(failed, { ok: false, error: 'HOST_NOT_READY' });
  assert.deepEqual(await p.checkReport('2026'), { ok: false, error: 'INVALID_ARGS' });
});

test('the report check comes in from a page on the channel and from the title-bar view (office_view report-check)', async () => {
  const sessions = [row({ id: 'a', at: at(2026, 2, 1), title: '甲', n: 50 })];
  const p = await counted(sessions, sessions);
  const posts = [];
  p.ch = { postMessage: (m) => posts.push(m) };
  p.onMessage({ type: 'report-check', reqId: 'r1', viewId: 'v', year: 2026 });
  for (let i = 0; i < 20 && !posts.some((m) => m.type === 'result'); i++) await new Promise((r) => setImmediate(r));
  const res = posts.find((m) => m.type === 'result');
  assert.equal(res.reqId, 'r1');
  assert.equal(res.ok, true);
  assert.equal(res.report.longest.title, '甲');
  // office_view: the op, its year checked, answered with the report.
  assert.deepEqual(viewToolArgs({ op: 'report-check', viewId: 'v', year: 2026, extra: 1 }), { op: 'report-check', viewId: 'v', year: 2026 });
  for (const year of [1999, 2101, 2026.5, '2026', undefined]) assert.ok(viewToolArgs({ op: 'report-check', viewId: 'v', year }).error, String(year));
  const out = await runViewTool({ op: 'report-check', viewId: 'v', year: 2026 }, { checkReport: (y) => p.checkReport(y) });
  assert.equal(out.ok, true);
  assert.equal(out.result.structuredContent.report.longest.title, '甲');
  // The title-bar view's bridge asks for it by that op.
  const calls = [];
  const bridge = new AppBridge({ callServerTool: async (req) => (calls.push(req.arguments), tool({ ok: true, changed: false, report: null })) }, () => {}, () => {});
  await bridge.request('report-check', { year: 2026 });
  assert.deepEqual(calls[0], { op: 'report-check', viewId: bridge.viewId, year: 2026 });
});

// The report window: Save as image waits for the check, checks again right before it keeps the picture,
// and keeps nothing when the check changed the report or could not be made.
function fakePage() {
  const els = new Map();
  const el = (id) => {
    const attrs = new Map();
    const classes = new Set();
    const e = {
      id, style: {}, hidden: id === 'reportLayer' || id === 'reportUnder', disabled: false, textContent: '', isConnected: true, clientWidth: 590, clientHeight: 640, offsetWidth: 0, width: 0, height: 0,
      classList: { add: (...c) => c.forEach((x) => classes.add(x)), remove: (...c) => c.forEach((x) => classes.delete(x)), toggle: (c, on) => (on ? classes.add(c) : classes.delete(c)), contains: (c) => classes.has(c) },
      setAttribute: (k, v) => attrs.set(k, String(v)), getAttribute: (k) => (attrs.has(k) ? attrs.get(k) : null), removeAttribute: (k) => attrs.delete(k),
      focus: () => { doc.activeElement = e; }, contains: () => false, closest: () => null, getClientRects: () => [1], addEventListener() {},
      getContext: () => new Proxy({}, { get: (t, k) => (k === 'measureText' ? (s) => ({ width: String(s).length * 6 }) : k in t ? t[k] : () => {}), set: (t, k, v) => ((t[k] = v), true) }),
      toBlob: (cb) => cb(new Blob([new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])])),
    };
    return e;
  };
  const doc = {
    activeElement: null,
    body: {},
    getElementById: (id) => {
      if (!els.has(id)) els.set(id, el(id));
      return els.get(id);
    },
    createElement: (tag) => el(tag),
    addEventListener() {},
  };
  globalThis.document = doc;
  globalThis.window = { devicePixelRatio: 2 };
  globalThis.requestAnimationFrame = (cb) => setTimeout(cb, 0);
  globalThis.OffscreenCanvas = class { constructor(w, h) { return Object.assign(el('off'), { width: w, height: h }); } };
  return { $: (id) => doc.getElementById(id) };
}

async function reportApp() {
  const { App } = await import('../src/app.js');
  const app = new App({ mode: 'plugin' });
  const report = { year: 2026, tasks: 3, chats: 2, days: 4, months: [1, 1, 3, 0, 0, 0, 0, 0, 0, 0, 0, 0], busiestDay: { date: '2026-03-02', n: 2 }, busiestMonth: { month: 3, n: 3 }, latest: { at: at(2026, 3, 2, 2, 30), title: '机密对话', task: false }, longest: { at: at(2026, 3, 2, 2, 30), title: '机密对话', n: 900, task: false }, first: { at: at(2026, 1, 2), title: '第一件事', task: false }, buddies: [], projects: [], models: [] };
  app.model = { stats: { state: 'ok', reports: new Map([[2026, cleanReport(report)]]) }, teams: [], entities: new Map() };
  app._takeReportPhoto = () => {};
  return { app, report };
}

const settle = () => new Promise((r) => setTimeout(r, 60));

// (A time limit: a save let through while the first check is still out would leave that check hanging.)
test('the report window: Save as image waits for the check, checks again before keeping, keeps nothing when the report changed or could not be checked', { timeout: 10000 }, async () => {
  const { $ } = fakePage();
  const { app, report } = await reportApp();
  const asked = [];
  let answer = { ok: true, changed: false, report };
  let release;
  app.bridge = {
    request: (type, payload) => {
      asked.push(type);
      if (type !== 'report-check') return Promise.resolve({ ok: true, hash: 'cd'.repeat(32), fileName: payload.fileName });
      return new Promise((resolve) => { release = () => resolve(answer); });
    },
  };
  app._openReport();
  const R = app.reportUi;
  assert.deepEqual(asked, ['report-check'], 'checked as it opens');
  assert.equal(R.checking, true);
  assert.equal($('reportSave').disabled, true, 'not before the check is done');
  assert.equal($('reportState').textContent, app.t('report_checking'));
  await app._saveReport();
  assert.deepEqual(asked, ['report-check'], 'a click meanwhile keeps nothing');
  // The secret conversation was deleted: the report comes back without it, the pages follow.
  answer = { ok: true, changed: true, report: { ...report, latest: { ...report.latest, title: '普通对话' }, longest: { ...report.longest, title: '普通对话', n: 700 } } };
  release();
  await settle();
  assert.equal(R.checking, false);
  assert.equal($('reportSave').disabled, false);
  assert.equal(R.report.longest.title, '普通对话');
  // Save: checked again first; deleted meanwhile again → the pages change, nothing kept, a note.
  answer = { ok: true, changed: true, report: { ...answer.report, longest: { ...answer.report.longest, title: '另一个对话' } } };
  const saving = app._saveReport();
  assert.equal(asked.at(-1), 'report-check');
  release();
  await saving;
  assert.ok(!asked.includes('photo'), 'nothing kept: the owner has not seen these pages yet');
  assert.equal(R.report.longest.title, '另一个对话');
  assert.equal(R.note, app.t('report_changed'));
  // The list cannot be read: nothing kept either.
  answer = { ok: false, error: 'HOST_NOT_READY' };
  const failing = app._saveReport();
  release();
  await failing;
  assert.ok(!asked.includes('photo'));
  assert.equal(R.error, app.t('report_checkFailed'));
  // Checked and unchanged: kept.
  answer = { ok: true, changed: false, report: { ...answer.report } };
  answer.report = { ...report, latest: { ...report.latest, title: '普通对话' }, longest: { ...report.longest, title: '另一个对话', n: 700 } };
  const ok = app._saveReport();
  release();
  await ok;
  await settle();
  assert.equal(asked.at(-1), 'photo', 'kept once checked');
  app._closeReport();
});

// ── 2. The whole read waits between pages, carries on, stops when it loops or keeps failing ──────

test('a failed page is read again from where the read was, not from the first page', async () => {
  const rows = [1, 2, 3, 4, 5, 6].map((i) => row({ id: `r${i}`, at: at(2026, 1, i) }));
  let fail = false;
  const asked = [];
  const call = async (name, args) => {
    asked.push(args.cursor || null);
    if (fail) throw Object.assign(new Error('TIMEOUT'), { code: 'TIMEOUT' });
    const i = args.cursor ? Number(args.cursor) : 0;
    if (i === 4 && !call.failed) {
      call.failed = true;
      throw Object.assign(new Error('TIMEOUT'), { code: 'TIMEOUT' });
    }
    return { ok: true, sessions: rows.slice(i, i + 2), hasMore: i + 2 < rows.length, nextCursor: String(i + 2) };
  };
  const { s, tick } = scanner(call);
  assert.equal(await s.refresh(), false, 'the third page failed');
  assert.deepEqual(asked, [null, '2', '4']);
  tick(30000);
  assert.equal(s.due(NOW + 40000), 'full');
  assert.equal(await s.refresh(), true);
  assert.deepEqual(asked, [null, '2', '4', '4'], 'carried on from the third page');
  assert.equal(s.records.size, 6);
  assert.equal(s.partial, false);
  void fail;
});

test('a read failing MAX_FAILS times in a row is given up: what it read counts, marked partial', async () => {
  const rows = [1, 2, 3, 4].map((i) => row({ id: `r${i}`, at: at(2026, 1, i) }));
  let calls = 0;
  const call = async (name, args) => {
    calls++;
    if (args.cursor) throw Object.assign(new Error('TIMEOUT'), { code: 'TIMEOUT' });
    return { ok: true, sessions: rows.slice(0, 2), hasMore: true, nextCursor: '2' };
  };
  const { s, tick } = scanner(call);
  let last = false;
  for (let i = 0; i < MAX_FAILS; i++) {
    last = await s.refresh();
    tick(600000);
  }
  assert.equal(last, true, 'given up: what it had counts');
  assert.equal(calls, 1 + MAX_FAILS, 'the first page once, the second MAX_FAILS times');
  assert.equal(s.partial, true);
  assert.equal(s.records.size, 2);
  assert.equal(s.reading, null);
  assert.equal(s.state, 'ok');
  // Nothing read at all: given up the same, the next read later starts afresh.
  const { s: s2, tick: tick2 } = scanner(async () => { throw Object.assign(new Error('TIMEOUT'), { code: 'TIMEOUT' }); });
  for (let i = 0; i < MAX_FAILS; i++) {
    await s2.refresh();
    tick2(600000);
  }
  assert.equal(s2.reading, null);
  assert.equal(s2.state, 'error');
});

test('a cursor that comes round again, or a page with nothing new, ends the read (partial) instead of asking again and again', async () => {
  let calls = 0;
  const loop = async () => (calls++, { ok: true, sessions: [row({ id: `x${calls}` })], hasMore: true, nextCursor: calls % 2 ? 'a' : 'b' });
  const { s } = scanner(loop);
  assert.equal(await s.refresh(), true);
  assert.equal(calls, 3, 'a, b, then a again: stop');
  assert.equal(s.partial, true);
  let n = 0;
  const same = async () => (n++, { ok: true, sessions: [row({ id: 'same' })], hasMore: true, nextCursor: `c${n}` });
  const { s: s2 } = scanner(same);
  assert.equal(await s2.refresh(), true);
  assert.equal(n, 2, 'the second page brought nothing new');
  assert.equal(s2.partial, true);
});

test('between pages it waits at least PAGE_GAP_MS on the logic page\'s own timer', async () => {
  const timers = [];
  const host = { host: { call: async (server, name, args) => tool({ ok: true, sessions: [row({ id: `p${args.cursor || 0}` })], hasMore: !args.cursor, nextCursor: '1' }) } };
  const p = new LogicPage(host, { postMessage() {} }, { now: () => NOW, setTimeout: (f, ms) => (timers.push(ms), setTimeout(f, 0)), clearTimeout() {} });
  p.running = true;
  await p.history.refresh();
  assert.ok(timers.includes(PAGE_GAP_MS), `waited ${timers.join(', ')}`);
  assert.equal(p.history.records.size, 2);
});

// ── 3. Only the view that kept a group photo may have it replaced ────────────────────────────────

test('a group photo is let go only for the view that kept it; never the year report, never a picture the library already had', async () => {
  const sent = [];
  let n = 0;
  let dedup = false;
  const H = (k) => k.toString(16).padStart(2, '0').repeat(32);
  const host = { send: async (m) => (sent.push(m), m.kind === 'deposit_media' ? { ok: true, url: `cindy-media://blobs/${H(++n)}.png`, hash: H(n), deduplicated: dedup } : {}) };
  const p = new LogicPage(host, { postMessage() {} }, { now: () => NOW, setTimeout: () => 0, clearTimeout() {} });
  const png = 'iVBORw0KGgo' + 'A'.repeat(21);
  const released = () => sent.filter((m) => m.kind === 'release_media').map((m) => m.hash);
  await p.photo(png, '办公室合影-2026-12-11.png', undefined, 'view-a'); // 1, view a's
  await p.photo(png, '办公室合影-2026-12-11.png', H(1), 'view-b'); // 2: another view asks to replace a's
  assert.deepEqual(released(), [], "another view's photo stays");
  await p.photo(png, '办公室年度报告-2026.png', undefined, 'view-a'); // 3: the year report
  await p.photo(png, '办公室合影-2026-12-11.png', H(3), 'view-a'); // 4: replacing the report
  assert.deepEqual(released(), [], 'the year report is never let go');
  dedup = true;
  await p.photo(png, '办公室合影-2026-12-11.png', undefined, 'view-a'); // 5: the library had these bytes
  dedup = false;
  await p.photo(png, '办公室合影-2026-12-11.png', H(5), 'view-a'); // 6
  assert.deepEqual(released(), [], 'a picture the library already had stays (it may be another of the plugin)');
  await p.photo(png, '办公室合影-2026-12-11.png', H(1), 'view-a'); // 7: a's own
  assert.deepEqual(released(), [H(1)]);
  // No word on deduplication (an older Cindy): not remembered either.
  sent.length = 0;
  host.send = async (m) => (sent.push(m), m.kind === 'deposit_media' ? { ok: true, url: `cindy-media://blobs/${H(++n)}.png`, hash: H(n) } : {});
  await p.photo(png, '办公室合影-2026-12-11.png', undefined, 'view-a');
  await p.photo(png, '办公室合影-2026-12-11.png', H(n), 'view-a');
  assert.deepEqual(released(), []);
  // The view's id comes through office_view and the channel.
  const png2 = 'iVBORw0KGgo' + 'A'.repeat(21);
  assert.equal(photoArgs({ data: png2, fileName: 'x.png', viewId: 'v1' }).viewId, 'v1');
  let got = null;
  await runViewTool({ op: 'photo', data: png2, fileName: 'x.png', viewId: 'v1' }, { photo: async (...a) => ((got = a), { hash: H(1), url: 'cindy-media://blobs/x.png', fileName: 'x.png' }) });
  assert.deepEqual(got, [png2, 'x.png', undefined, 'v1']);
  const tc = [];
  await photoViaTool({ callServerTool: async (req) => (tc.push(req.arguments), { structuredContent: { hash: H(1), fileName: 'x.png' }, content: [] }) }, png2, 'x.png', H(2), 'view-z');
  assert.equal(tc[0].viewId, 'view-z');
  const posted = [];
  const q = new LogicPage(host, { postMessage: (m) => posted.push(m) }, { now: () => NOW, setTimeout: () => 0, clearTimeout() {} });
  let seen = null;
  q.photo = async (...a) => ((seen = a), { hash: H(1), fileName: 'x.png' });
  q.onMessage({ type: 'photo', reqId: 'r', viewId: 'page-1', data: png2, fileName: 'x.png' });
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(seen, [png2, 'x.png', undefined, 'page-1']);
});

// ── 4. A sound: the throttle first, then the mute switch, the throttle used only when it plays ─────

test('sound: a throttled one reads nothing from /kv; a muted one does not use the throttle up', async () => {
  let reads = 0;
  let muted = false;
  const fetch = async () => (reads++, { ok: true, status: 200, json: async () => ({ muted }) });
  let now = NOW;
  const p = new LogicPage({}, { postMessage() {} }, { now: () => now, setTimeout: () => 0, clearTimeout() {}, fetch, locks: null });
  assert.deepEqual(await p.sound('wait'), { ok: true, play: true });
  assert.equal(reads, 1);
  assert.deepEqual(await p.sound('wait'), { ok: true, play: false }, 'throttled');
  assert.equal(reads, 1, 'no /kv read for a sound that would not play anyway');
  now += 60000;
  muted = true;
  assert.deepEqual(await p.sound('done'), { ok: true, play: false, muted: true });
  muted = false;
  assert.deepEqual(await p.sound('done'), { ok: true, play: true }, 'the muted one did not use the throttle up');
});
