import { test } from 'node:test';
import assert from 'node:assert/strict';
import { historyRecord, buddyOf, deskCounts, yearReport, lateness, HistoryScan, FULL_SCAN_MS, RECENT_SCAN_MS, MAX_PAGES, PAGE_GAP_MS, MAX_FAILS } from '../../src/host/stats.js';
import { DESK_TIERS, deskTier, buddyIdTime, daysIn, reportYear, statsPart, deskFacts, cleanReport } from '../../src/office/history.js';
import { LogicPage } from '../../src/logic.js';
import { buildModel } from '../../src/office/model.js';
import { demoSnapshot } from '../../src/demo/demo.js';

// Local times, as the report counts them.
const at = (y, m, d, h = 12, mi = 0) => new Date(y, m - 1, d, h, mi).getTime();
const iso = (ms) => new Date(ms).toISOString();
const tool = (obj) => ({ content: [{ type: 'text', text: JSON.stringify(obj) }] });

let seq = 0;
/** A session row as list_sessions gives it (only the fields the counts read, plus some they must not). */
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
    model: o.model,
    messageCount: o.n === undefined ? 10 : o.n,
    companion: o.buddy ? { id: o.buddy, role: o.role || 'canonical' } : null,
    parentSessionId: o.parent,
    source: o.source || 'desktop',
    hiddenAt: o.hidden ? iso(at(2026, 3, 2)) : undefined,
    sessionUrl: 'cindy://session/x',
  };
}
const records = (rows) => new Map(rows.map(historyRecord).filter(Boolean).map((r) => [r.id, r]));

test('desk tiers: 10 a pothos, 50 a second screen, 200 a trophy, 1000 a gold keyboard, each on top of the last', () => {
  assert.deepEqual(DESK_TIERS, [10, 50, 200, 1000]);
  assert.deepEqual([0, 9, 10, 49, 50, 199, 200, 999, 1000, 5000].map(deskTier), [0, 0, 1, 1, 2, 2, 3, 3, 4, 4]);
  assert.equal(deskTier(null), 0);
  assert.equal(deskTier('x'), 0);
});

test("a buddy's first day is in its id; days count the first day as day 1", () => {
  const made = Date.UTC(2026, 10, 18, 9, 30);
  assert.equal(buddyIdTime(`bot_${made}_k3x9`), made);
  assert.equal(buddyIdTime('cindy-default'), null);
  assert.equal(buddyIdTime('bot_123_x'), null);
  assert.equal(buddyIdTime(`xbot_${made}_k`), null);
  assert.equal(daysIn(at(2026, 12, 11, 9), at(2026, 12, 11, 23)), 1);
  assert.equal(daysIn(at(2026, 12, 1, 23, 50), at(2026, 12, 23, 0, 10)), 23);
  assert.equal(daysIn(at(2025, 12, 31, 12), at(2026, 1, 1, 12)), 2);
  assert.equal(daysIn(null, at(2026, 1, 1)), 0);
  assert.equal(daysIn(at(2026, 2, 1), at(2026, 1, 1)), 0, 'not yet come');
});

test('the More menu offers this year, and in January last year', () => {
  assert.equal(reportYear(new Date(2026, 0, 31, 23)), 2025);
  assert.equal(reportYear(new Date(2026, 1, 1, 0)), 2026);
  assert.equal(reportYear(new Date(2026, 11, 31, 23)), 2026);
});

test('a row counts unless deleted or hidden; archived ones count; worktrees fold into the project', () => {
  assert.equal(historyRecord(row({ status: 'deleted' })), null);
  assert.equal(historyRecord(row({ hidden: true })), null);
  assert.equal(historyRecord({ id: 'x', createdAt: 'nope' }), null);
  assert.equal(historyRecord(null), null);
  const r = historyRecord(row({ status: 'archived', project: '/Users/demo/Code/app/.cindy-worktrees/calm-fox', model: 'claude-opus-4-5', n: 42, title: '  修好\n登录页  ' }));
  assert.equal(r.task, true);
  assert.equal(r.root, '/Users/demo/Code/app');
  assert.equal(r.model, 'claude-opus-4-5');
  assert.equal(r.n, 42);
  assert.equal(r.title, '修好 登录页');
  assert.equal(r.auto, false);
  // What the counts and the search keep: no folder of a conversation, no link, no other field.
  assert.deepEqual(Object.keys(r).sort(), ['at', 'auto', 'buddy', 'chat', 'id', 'last', 'model', 'n', 'opens', 'parent', 'root', 'task', 'title']);
  const chat = historyRecord(row({}));
  assert.equal(chat.task, false);
  assert.equal(chat.root, '');
  const long = historyRecord(row({ title: '长'.repeat(200) }));
  assert.equal(Array.from(long.title).length, 80);
  // A buddy's own: its conversations, and the tasks in its own workspace.
  assert.equal(historyRecord(row({ buddy: 'bot_1', role: 'channel' })).buddy, 'bot_1');
  // And which of its conversations it is; one in a team is the buddy's, but none of its chats: it sits with the team.
  assert.deepEqual(['canonical', 'group', 'channel', 'thread', 'collab'].map((role) => historyRecord(row({ buddy: 'bot_1', role })).chat), ['main', 'group', 'side', 'side', '']);
  assert.equal(historyRecord(row({ buddy: 'bot_1', role: 'collab' })).buddy, 'bot_1');
  assert.equal(r.chat, '');
  assert.equal(historyRecord(row({ project: '/Users/demo/.cindy/bots/bot_7/workspace' })).buddy, 'bot_7');
  // Opened by a schedule or a routine: nobody started it.
  assert.equal(historyRecord(row({ source: 'scheduler' })).auto, true);
  assert.equal(historyRecord(row({ buddy: 'bot_1', role: 'routine' })).auto, true);
});

test('a task counts for the buddy whose session it came from, or who the office learned sent it', () => {
  const rs = records([
    row({ id: 'main', buddy: 'bot_a' }),
    row({ id: 'sent', project: '/p/app', parent: 'main' }),
    row({ id: 'helper', project: '/p/app', parent: 'sent' }),
    row({ id: 'learned', project: '/p/app' }),
    row({ id: 'mine', project: '/p/app' }),
  ]);
  const originOf = (id) => (id === 'learned' ? 'bot_b' : null);
  assert.equal(buddyOf(rs.get('sent'), rs, originOf), 'bot_a');
  assert.equal(buddyOf(rs.get('helper'), rs, originOf), 'bot_a');
  assert.equal(buddyOf(rs.get('learned'), rs, originOf), 'bot_b');
  assert.equal(buddyOf(rs.get('mine'), rs, originOf), '');
  assert.equal(buddyOf(rs.get('mine'), rs), '');
});

test('desk counts: every buddy and project with how many and since when', () => {
  const rs = records([
    row({ id: 'm', buddy: 'bot_a', at: at(2025, 6, 1) }),
    row({ buddy: 'bot_a', role: 'channel', at: at(2026, 1, 5) }),
    row({ project: '/p/app', parent: 'm', at: at(2025, 7, 1) }),
    row({ project: '/p/app/.worktrees/w', at: at(2025, 5, 20) }),
    row({ project: '/p/app', status: 'archived', at: at(2026, 2, 1) }),
    row({ project: '/Users/demo/.cindy/bots/bot_a/workspace', at: at(2026, 2, 2) }),
    row({ project: '/p/site', at: at(2026, 3, 3) }),
    row({ project: '/p/site', status: 'deleted', at: at(2026, 3, 4) }),
  ]);
  const { buddies, projects } = deskCounts(rs);
  assert.deepEqual(buddies.get('bot_a'), { n: 4, since: at(2025, 6, 1) }, 'its chats, the task it sent, its workspace task');
  assert.deepEqual(projects.get('/p/app'), { n: 3, since: at(2025, 5, 20) }, 'worktree and archived included');
  assert.deepEqual(projects.get('/p/site'), { n: 1, since: at(2026, 3, 3) }, 'deleted left out');
  assert.equal(projects.has('/Users/demo/.cindy/bots/bot_a/workspace'), false, "a buddy's workspace is not a project");
});

test('the year report: counts, busiest day and month, latest start, longest, top three', () => {
  const rs = records([
    // Last year and next year: not in it.
    row({ at: at(2025, 12, 31, 23, 59), title: '去年' }),
    row({ at: at(2027, 1, 1, 0, 0), title: '明年' }),
    row({ id: 'first', at: at(2026, 1, 2, 9, 12), title: '新年第一件事', model: 'claude-opus-4-5' }),
    row({ at: at(2026, 3, 14, 23, 0), project: '/p/app', title: '十一点', model: 'claude-opus-4-5' }),
    row({ at: at(2026, 3, 15, 2, 47), project: '/p/app', title: '凌晨两点', model: 'gpt-5-codex', n: 5 }),
    row({ at: at(2026, 3, 15, 4, 30), source: 'scheduler', title: '定时的' }),
    row({ at: at(2026, 3, 15, 10), project: '/p/site', title: '最长的', n: 900 }),
    row({ at: at(2026, 3, 16, 10), buddy: 'bot_a', title: '聊天', n: 900 }),
    row({ at: at(2026, 7, 1, 10), buddy: 'bot_b', title: '七月' }),
    row({ at: at(2026, 7, 2, 10), buddy: 'bot_b', title: '七月二' }),
  ]);
  const r = yearReport(rs, 2026, { nameOf: (id) => ({ bot_a: '阿杏', bot_b: '小满' })[id] });
  assert.equal(r.year, 2026);
  assert.equal(r.tasks, 3);
  assert.equal(r.chats, 5);
  assert.equal(r.days, 6);
  assert.deepEqual(r.months, [1, 0, 5, 0, 0, 0, 2, 0, 0, 0, 0, 0]);
  assert.deepEqual(r.busiestDay, { date: '2026-03-15', n: 3 });
  assert.deepEqual(r.busiestMonth, { month: 3, n: 5 });
  // 02:47 is a later start than 23:00; what a schedule opened at 04:30 is no one's start.
  assert.deepEqual(r.latest, { at: at(2026, 3, 15, 2, 47), title: '凌晨两点', task: true });
  // The most messages; on a tie, the later one.
  assert.deepEqual(r.longest, { at: at(2026, 3, 16, 10), title: '聊天', task: false, n: 900 });
  assert.deepEqual(r.first, { at: at(2026, 1, 2, 9, 12), title: '新年第一件事', task: false });
  assert.deepEqual(r.buddies, [{ id: 'bot_b', name: '小满', n: 2 }, { id: 'bot_a', name: '阿杏', n: 1 }]);
  assert.deepEqual(r.projects, [{ path: '/p/app', name: 'app', n: 2 }, { path: '/p/site', name: 'site', n: 1 }]);
  assert.deepEqual(r.models, [{ id: 'claude-opus-4-5', n: 2 }, { id: 'gpt-5-codex', n: 1 }]);
  assert.equal(yearReport(rs, 2024), null, 'nothing that year');
  // The report the views get is the same after checking (office/history.js cleanReport).
  assert.deepEqual(cleanReport(r), r);
});

test('lateness: before 5 am is the night before', () => {
  assert.ok(lateness(at(2026, 1, 1, 4, 59)) > lateness(at(2026, 1, 1, 23, 59)));
  assert.ok(lateness(at(2026, 1, 1, 5, 0)) < lateness(at(2026, 1, 1, 6, 0)));
});

test('busiest day and month: on a tie, the earlier one', () => {
  const rows = [at(2026, 4, 9), at(2026, 4, 9, 13), at(2026, 2, 3), at(2026, 2, 3, 14)].map((t) => row({ at: t }));
  const r = yearReport(records(rows), 2026);
  assert.deepEqual(r.busiestDay, { date: '2026-02-03', n: 2 });
  assert.deepEqual(r.busiestMonth, { month: 2, n: 2 });
});

test('top three: most first, ties in a fixed order, three at most', () => {
  const rows = [];
  for (const [m, k] of [['m-c', 2], ['m-a', 2], ['m-d', 1], ['m-b', 3]]) for (let i = 0; i < k; i++) rows.push(row({ model: m, at: at(2026, 5, 1 + i) }));
  assert.deepEqual(yearReport(records(rows), 2026).models.map((x) => x.id), ['m-b', 'm-a', 'm-c']);
});

test('stats part from a snapshot: checked, kept small, and what a desk has', () => {
  assert.equal(statsPart(null), null);
  const s = statsPart({
    state: 'ok',
    at: 5,
    buddies: { bot_a: { n: 60, since: 3 }, bad: 'x', neg: { n: -1 } },
    projects: { '/p/app': { n: 1000, since: 1 } },
    reports: { 2026: { year: 2026, tasks: 3, chats: 'x', months: [1, -2], buddies: [{ id: 'bot_a', name: '阿杏', n: 2 }, { id: 'x' }], latest: { at: 'no' } }, 1999: { year: 2000 }, x: {} },
  });
  assert.equal(s.state, 'ok');
  assert.deepEqual(s.buddies.get('bot_a'), { n: 60, since: 3 });
  assert.equal(s.buddies.has('bad'), false);
  assert.equal(s.buddies.has('neg'), false);
  assert.deepEqual([...s.reports.keys()], [2026]);
  const r = s.reports.get(2026);
  assert.equal(r.chats, 0);
  assert.deepEqual(r.months, [1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
  assert.deepEqual(r.buddies, [{ id: 'bot_a', name: '阿杏', n: 2 }]);
  assert.equal(r.latest, null);
  assert.equal(statsPart({ state: 'weird' }).state, 'error');
  // A buddy's first day: its id's when it has one, else the counted one; a project's: its first task.
  const made = Date.UTC(2026, 0, 1);
  const s2 = statsPart({ state: 'ok', buddies: { [`bot_${made}_x`]: { n: 12, since: made + 1e9 }, 'cindy-default': { n: 300, since: 77 } }, projects: { '/p': { n: 9, since: 88 } } });
  assert.deepEqual(deskFacts(s2, 'buddy', `bot_${made}_x`), { n: 12, since: made, tier: 1 });
  assert.deepEqual(deskFacts(s2, 'buddy', 'cindy-default'), { n: 300, since: 77, tier: 3 });
  assert.deepEqual(deskFacts(s2, 'project', '/p'), { n: 9, since: 88, tier: 0 });
  assert.deepEqual(deskFacts(null, 'buddy', `bot_${made}_y`), { n: null, since: made, tier: 0 }, 'before the counts: the days only');
  assert.equal(deskFacts(null, 'project', '/p'), null);
});

test("the model gives each buddy's and project's team what its desk has (demo: every tier somewhere)", () => {
  const now = at(2026, 11, 20, 10, 30);
  const m = buildModel(demoSnapshot(5000, now), { now });
  const tiers = Object.fromEntries(m.teams.filter((t) => t.desk).map((t) => [t.title, t.desk.tier]));
  assert.deepEqual(tiers, { 阿杏: 4, 小满: 3, 豆豆: 2, 老周: 1, 'design-tokens': 4, 'office-buddies': 3, 'weather-app': 2, 'docs-site': 0 });
  const zhou = m.teams.find((t) => t.title === '老周');
  assert.equal(daysIn(zhou.desk.since, now), 23);
  assert.equal(zhou.desk.n, 12);
  assert.ok(m.stats.reports.get(2026), 'the demo has a report for the year');
  // In January the demo's report is last year's, the whole year.
  const jan = buildModel(demoSnapshot(5000, at(2027, 1, 15, 10)), { now: at(2027, 1, 15, 10) });
  const r = jan.stats.reports.get(2026);
  assert.ok(r);
  assert.ok(r.months.every((n) => n > 0));
  assert.equal(r.tasks + r.chats, r.months.reduce((a, b) => a + b, 0));
});

// ── Reading the list ──

/** A list_sessions over `rows`, `per` rows a page, created newest first (with the args it was asked). */
function fakeList(rows, per = 2) {
  const asked = [];
  const call = async (tool, args) => {
    asked.push({ tool, args });
    const list = rows.filter((r) => args.include_deleted || r.status !== 'deleted');
    const from = args.from ? Date.parse(args.from) : 0;
    const field = args.time_field === 'activity' ? 'lastActivityAt' : 'createdAt';
    const picked = list.filter((r) => Date.parse(r[field]) >= from).sort((a, b) => Date.parse(b[field]) - Date.parse(a[field]));
    const start = args.cursor ? Number(args.cursor) : 0;
    const page = picked.slice(start, start + per);
    const more = start + per < picked.length;
    return { ok: true, sessions: page, hasMore: more, nextCursor: more ? String(start + per) : null };
  };
  return { call, asked };
}

function scanner(call, opts = {}) {
  let t = opts.now || at(2026, 12, 11, 10);
  const waits = [];
  const s = new HistoryScan({
    call: opts.slow ? async (tool, args) => { t += opts.slow; return call(tool, args); } : call,
    now: () => t,
    wait: async (ms) => { waits.push(ms); t += ms; },
    live: opts.live || (() => true),
  });
  return { s, waits, tick: (ms) => { t += ms; }, now: () => t };
}

test('the whole list is read a page at a time, the cursor followed, waiting between pages', async () => {
  const rows = [1, 2, 3, 4, 5].map((i) => row({ id: `r${i}`, at: at(2026, 1, i) }));
  const { call, asked } = fakeList(rows, 2);
  const { s, waits } = scanner(call);
  assert.equal(s.due(at(2026, 12, 11, 10)), 'full');
  assert.equal(await s.refresh(), true);
  assert.equal(asked.length, 3);
  assert.deepEqual(asked[0].args, { device: 'local', time_field: 'created', order: 'desc', limit: 1000, include_deleted: false });
  assert.equal(asked[1].args.cursor, '2');
  assert.deepEqual(waits, [PAGE_GAP_MS, PAGE_GAP_MS], 'between pages (not before the first), at least PAGE_GAP_MS');
  // A slow host: as long as the last page took.
  const { call: call2 } = fakeList(rows, 2);
  const slow = scanner(call2, { slow: 900 });
  await slow.s.refresh();
  assert.deepEqual(slow.waits, [900, 900]);
  assert.equal(s.records.size, 5);
  assert.equal(s.state, 'ok');
  assert.equal(s.partial, false);
  assert.ok(asked.every((a) => a.tool === 'list_sessions'), 'nothing but the session list');
});

test('in between, only what moved: new and changed sessions come in, deleted ones go', async () => {
  const rows = [row({ id: 'a', at: at(2026, 12, 1), n: 5 }), row({ id: 'b', at: at(2026, 12, 2) })];
  const { call, asked } = fakeList(rows, 10);
  const { s, tick, now } = scanner(call);
  await s.refresh();
  assert.equal(s.due(now()), null, 'nothing due right after');
  tick(RECENT_SCAN_MS);
  assert.equal(s.due(now()), 'recent');
  // Since then: a grew, b was deleted, c is new.
  rows[0].messageCount = 50;
  rows[0].lastActivityAt = iso(now() - 1000);
  rows[1].status = 'deleted';
  rows[1].lastActivityAt = iso(now() - 1000);
  rows.push(row({ id: 'c', at: now() - 2000 }));
  assert.equal(await s.refresh(), true);
  const last = asked[asked.length - 1].args;
  assert.equal(last.time_field, 'activity');
  assert.equal(last.include_deleted, true);
  assert.equal(Date.parse(last.from), now() - RECENT_SCAN_MS - 60000, 'a minute of overlap');
  assert.equal(s.records.get('a').n, 50);
  assert.equal(s.records.has('b'), false);
  assert.ok(s.records.has('c'));
  tick(FULL_SCAN_MS);
  assert.equal(s.due(now()), 'full', 'read whole again every few hours');
});

test('the whole list read again drops what was deleted meanwhile', async () => {
  const rows = [row({ id: 'a', at: at(2026, 12, 1) }), row({ id: 'b', at: at(2026, 12, 2) })];
  const { call } = fakeList(rows, 10);
  const { s, tick, now } = scanner(call);
  await s.refresh();
  assert.equal(s.records.size, 2);
  rows[1].status = 'deleted'; // deleted without new activity: only the next whole read sees it
  tick(FULL_SCAN_MS);
  assert.equal(s.due(now()), 'full');
  await s.refresh();
  assert.deepEqual([...s.records.keys()], ['a']);
});

test('a failed read keeps what was counted and tries again later; a refusal stops it', async () => {
  let fail = null;
  const { call } = fakeList([row({ id: 'a' })]);
  const flaky = async (tool, args) => {
    if (fail) throw Object.assign(new Error(fail), { code: fail });
    return call(tool, args);
  };
  const { s, tick, now } = scanner(flaky);
  fail = 'TIMEOUT';
  assert.equal(await s.refresh(), false);
  assert.equal(s.state, 'error');
  assert.equal(s.due(now()), null, 'waits before trying again');
  tick(30000);
  fail = null;
  assert.equal(await s.refresh(), true);
  assert.equal(s.records.size, 1);
  tick(RECENT_SCAN_MS);
  fail = 'TIMEOUT';
  await s.refresh();
  assert.equal(s.state, 'ok', 'a later failure keeps the counts');
  assert.equal(s.records.size, 1);
  tick(10 * 60000);
  fail = 'PERMISSION_DENIED';
  await s.refresh();
  assert.equal(s.state, 'denied');
  tick(FULL_SCAN_MS);
  assert.equal(s.due(now()), null, 'not asked again after a refusal');
});

test('a read stops when the logic page stops, and at MAX_PAGES (partial)', async () => {
  const rows = [1, 2, 3, 4].map((i) => row({ id: `r${i}`, at: at(2026, 2, i) }));
  let live = true;
  const { call, asked } = fakeList(rows, 1);
  let closing = true;
  const stopping = async (tool, args) => {
    const r = await call(tool, args);
    if (closing) live = false; // the office closed during the first page
    closing = false;
    return r;
  };
  const { s } = scanner(stopping, { live: () => live });
  assert.equal(await s.refresh(), false);
  assert.equal(asked.length, 1);
  assert.equal(s.records.size, 0, 'half a read changes nothing');
  assert.equal(s.fullAt, 0);
  // It carries on from where it was once the page runs again.
  live = true;
  assert.equal(await s.refresh(), true);
  assert.deepEqual(asked.slice(1).map((a) => a.args.cursor), ['1', '2', '3'], 'from the page after the last it got');
  assert.equal(s.records.size, 4);
  // A list longer than MAX_PAGES pages: read that far, marked partial.
  let pages = 0;
  const endless = async () => (pages++, { ok: true, sessions: [row({ id: `e${pages}` })], hasMore: true, nextCursor: `c${pages}` });
  const { s: s2 } = scanner(endless);
  assert.equal(await s2.refresh(), true);
  assert.equal(pages, MAX_PAGES);
  assert.equal(s2.partial, true);
});

test('the logic page reads the history after the office is up and sends the counts with the snapshot', async () => {
  const NOW = at(2026, 12, 4, 12);
  const sessions = [
    { id: 'main1', status: 'active', companion: { id: 'bot1', role: 'canonical' }, workspaceKind: 'dialogue', messageCount: 9, createdAt: iso(at(2026, 5, 1)), lastActivityAt: iso(NOW - 1000), title: '主对话', model: 'claude-opus-4-5' },
    { id: 'task1', status: 'active', workspaceKind: 'project', workingDir: '/p/app', messageCount: 50, createdAt: iso(at(2026, 6, 1, 1, 30)), lastActivityAt: iso(NOW - 2000), title: '任务', model: 'claude-opus-4-5' },
    { id: 'task2', status: 'archived', workspaceKind: 'project', workingDir: '/p/app/.cindy-worktrees/x', parentSessionId: 'main1', messageCount: 5, createdAt: iso(at(2025, 6, 1)), lastActivityAt: iso(NOW - 3000), title: '委派' },
    { id: 'other', status: 'active', workspaceKind: 'project', workingDir: '/p/zzz', messageCount: 5, createdAt: iso(at(2026, 6, 2)), lastActivityAt: iso(NOW - 3000), title: '别处' },
  ];
  const calls = [];
  const host = {
    companions: {
      list: async () => ({ companions: [{ id: 'bot1', name: '阿杏', home: { isSelf: true, online: true }, status: 'idle', activity: {}, interactions: [] }], observedAt: NOW }),
      watch: async () => ({ subscriptionId: 's' }),
      unwatch: async () => ({}),
    },
    observe: { projectTasks: async ({ project }) => { if (project !== '/p/app') throw Object.assign(new Error('TARGET_UNAVAILABLE'), { code: 'TARGET_UNAVAILABLE' }); return { tasks: [] }; } },
    host: {
      call: async (server, name, args) => {
        calls.push([name, args]);
        // The whole list comes a session a page (the cursor followed); the office's own reads at once.
        if (name === 'list_sessions' && args.time_field === 'created') {
          const i = args.cursor ? Number(args.cursor) : 0;
          return tool({ ok: true, sessions: sessions.slice(i, i + 1), hasMore: i + 1 < sessions.length, nextCursor: String(i + 1) });
        }
        if (name === 'list_sessions') return tool({ ok: true, sessions: sessions.filter((s) => s.status === 'active'), hasMore: false });
        return tool({ ok: true, messages: [] });
      },
    },
    onHostMessage: () => {},
  };
  // Short timers run (the waits between pages, the broadcast); the page's own loops (1.5 s and up) do not.
  const p = new LogicPage(host, { postMessage: () => {} }, { now: () => NOW, setTimeout: (f, ms) => (ms < 1000 ? setTimeout(f, 0) : 0), clearTimeout: () => {} });
  p.onMessage({ type: 'hello', viewId: 'v', visible: true });
  await p.booting;
  assert.equal(p.snapshot().stats.state, 'loading', 'not read yet');
  assert.equal(calls.filter(([n, a]) => n === 'list_sessions' && a.time_field === 'created').length, 0, 'the office comes first');
  await p.pump();
  await p.refreshHistory(); // (pump started it; this waits for nothing new)
  // The pages are paced by short timers: wait on the clock, not a fixed number of turns, which a fast machine finishes
  // before the timers have fired.
  for (let i = 0; i < 400 && !p.historyCounts; i++) await new Promise((r) => setTimeout(r, 2));
  assert.equal(calls.filter(([n, a]) => n === 'list_sessions' && a.time_field === 'created').length, 4, 'four pages');
  const st = p.snapshot().stats;
  assert.equal(st.state, 'ok');
  assert.deepEqual(st.buddies, { bot1: { n: 2, since: at(2025, 6, 1) } }, 'its chat and the archived task it sent');
  assert.deepEqual(Object.keys(st.projects), ['/p/app'], 'only the projects the office shows');
  assert.deepEqual(st.projects['/p/app'], { n: 2, since: at(2025, 6, 1) });
  assert.equal(st.reports[2026].tasks, 2);
  assert.equal(st.reports[2026].chats, 1);
  assert.deepEqual(st.reports[2026].buddies, [{ id: 'bot1', name: '阿杏', n: 1 }]);
  assert.equal(st.reports[2026].latest.title, '任务', '01:30 is the latest start');
  assert.equal(st.reports[2025].tasks, 1);
  // The model reads it back as the views do.
  const m = buildModel(p.snapshot(), { now: NOW });
  assert.equal(m.teams.find((t) => t.kind === 'companion').desk.tier, 0);
  assert.equal(m.stats.reports.get(2026).tasks, 2);
  // Only read-only history tools.
  for (const [n] of calls) assert.ok(['list_sessions', 'get_task_digest', 'get_chat_history', 'list_history_devices'].includes(n), n);
});
