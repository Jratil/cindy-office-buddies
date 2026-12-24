// What a group chat said that somebody is at (host/asked.js): found by who gave the work and when, in the conversation of the buddy who passed it on or
// in the task that the group itself gave it to, with the message to open it at. And how the pages ask for it: on the channel, and by the view's tool.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ASKED_MAX, askedOf } from '../../src/host/asked.js';
import { AppBridge } from '../../src/host/apphost.js';
import { runViewTool, viewToolArgs } from '../../src/host/viewtool.js';
import { LogicPage } from '../../src/logic.js';
import { groupKey } from '../../src/requirements/groups.js';
import { byGroup, byOwner, bySession, inGroup, row } from '../helpers/chatrows.js';

const MIN = 60000, SEC = 1000;
const NOW = Date.parse('2026-12-24T09:00:00Z');
const group = { key: groupKey('room-1'), name: '春游' };

/** What a buddy says in answer to `m`: the lines of one turn, the last of which ends it unless they are still `busy`. */
const answers = (m, at, texts, { busy = false } = {}) => texts.map((text, i) => row(at + i * SEC, text, { replyToClientId: m.clientId, botGroupLane: true, ...(!busy && i === texts.length - 1 ? { turnCompleted: true } : {}) }, { role: 'assistant' }));

/** Conversations (id → rows) read as Cindy reads them, and each reading noted. `from`: host/senders.js of, by session. */
function talks(conversations, from = {}, lanes = ['lane']) {
  const v = { reads: [] };
  v.deps = {
    now: () => NOW, sender: (id) => from[id] || null, lane: (id) => lanes.includes(id),
    read: async (id, { roles, order, limit, from: since = 0, to = Infinity }) => {
      v.reads.push([id, roles[0], limit]);
      const rows = (conversations[id] || []).filter((m) => roles.includes(m.role) && Date.parse(m.createdAt) >= since && Date.parse(m.createdAt) < to).sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));
      return (order === 'desc' ? rows.reverse() : rows).slice(0, limit);
    },
  };
  return v;
}

test('a task a buddy opened from a group chat: what they were asked there before that, and the end of what they answered', async () => {
  const before = inGroup(NOW - 50 * MIN, '订大巴', { id: 'm-1' });
  const asked = inGroup(NOW - 30 * MIN, '@小葵 查一下 <周六> 的天气', { id: 'm-2', before: [['m-1', '订大巴']] });
  const later = inGroup(NOW - 5 * MIN, '几点集合？', { id: 'm-3' });
  const said = answers(asked, NOW - 30 * MIN + SEC, ['我先看看。', '派给一个任务去查。', '查天气的任务开好了。']);
  const v = talks({
    lane: [before, ...answers(before, NOW - 49 * MIN, ['订好了。']), asked, ...said, later, ...answers(later, NOW - 4 * MIN, ['八点。'])],
    task: [bySession(NOW - 30 * MIN + 2 * SEC, '查周六的天气', 'lane', 'b1'), byOwner(NOW - 3 * MIN, '风大不大')],
  }, { task: { id: 'lane', title: '春游', chat: 'group', companionId: 'b1', group } });
  assert.deepEqual(await askedOf('task', v.deps), { by: '小周', text: '@小葵 查一下 <周六> 的天气', at: NOW - 30 * MIN, group, id: 'lane', message: said[2].clientId, itself: false });
  assert.deepEqual(v.reads.map(([id, role]) => `${id} ${role}`), ['task user', 'lane user', 'lane assistant'], 'three small looks');
  assert.ok(v.reads.every(([, , limit]) => limit <= 30));
});

test('one still being answered opens at the last line so far; without an answer the conversation opens as it is', async () => {
  const asked = inGroup(NOW - 2 * MIN, '报名表发一下');
  const said = answers(asked, NOW - MIN, ['在找。', '还差两个人。'], { busy: true });
  const from = { task: { id: 'lane', chat: 'group', companionId: 'b1' } };
  const task = [bySession(NOW - MIN, '整理报名表', 'lane', 'b1')];
  assert.equal((await askedOf('task', talks({ lane: [asked, ...said], task }, from).deps)).message, said[1].clientId);
  const other = inGroup(NOW - 9 * MIN, '早', { id: 'm-0' });
  const got = await askedOf('task', talks({ lane: [other, ...answers(other, NOW - 8 * MIN, ['早！']), asked], task }, from).deps);
  assert.deepEqual([got.text, got.message], ['报名表发一下', ''], 'nothing of another turn');
  // Lines that Cindy writes there itself are no message of the group's.
  const own = Array.from({ length: 3 }, (_, i) => row(NOW - 90 * SEC + i, '[UI_ACTION_TRIGGER] Continue.'));
  assert.equal((await askedOf('task', talks({ lane: [asked, ...own], task }, from).deps)).text, '报名表发一下');
  assert.equal(await askedOf('task', talks({ lane: own, task }, from).deps), null);
});

test('work that came later counts, not what the task was opened for', async () => {
  const first = inGroup(NOW - 90 * MIN, '列物资', { id: 'm-1' }), second = inGroup(NOW - 20 * MIN, '再加上雨衣', { id: 'm-2' });
  const given = bySession(NOW - 20 * MIN + 500, '加上雨衣', 'lane', 'b1');
  const v = talks({
    lane: [first, ...answers(first, NOW - 89 * MIN, ['好。']), second, ...answers(second, NOW - 19 * MIN, ['加了。'])],
    task: [bySession(NOW - 89 * MIN, '列物资', 'lane', 'b1'), given, byOwner(NOW - MIN, '几件？')],
  }, { task: { id: 'lane', chat: 'group', companionId: 'b1', group, handed: true, at: NOW - 20 * MIN + 500 } });
  assert.deepEqual([(await askedOf('task', v.deps)).text, v.reads[0]], ['再加上雨衣', ['task', 'user', 1]]);
});

test('what the group itself gave a task stands there as it was said; without what Cindy put with it', async () => {
  const m = byGroup(NOW - 10 * MIN, '@Cindy 集合时间改到八点\n\n话题里其他人说的\n小周：太早了', { id: 'm-7', thread: 'm-5' });
  m.agentMeta.autoReviewUserText = { kind: 'agent-request', request: { delegatedText: '@Cindy 集合时间改到八点' } };
  const from = { task: { id: '', title: '', chat: '', companionId: '', group } };
  assert.deepEqual(await askedOf('task', talks({ task: [m] }, from).deps), { by: '小周', text: '@Cindy 集合时间改到八点', at: NOW - 10 * MIN, group, id: 'task', message: m.clientId, itself: true });
  // An older Cindy does not say which words were said: all of them, then.
  delete m.agentMeta.autoReviewUserText;
  assert.ok((await askedOf('task', talks({ task: [m] }, from).deps)).text.includes('太早了'));
  const long = byGroup(NOW, '长'.repeat(ASKED_MAX + 50));
  assert.equal((await askedOf('task', talks({ task: [long] }, from).deps)).text.length, ASKED_MAX);
});

test('a buddy’s conversation in the group: the last thing they were asked; and whoever is at nothing from a group is not looked into', async () => {
  const a = inGroup(NOW - 9 * MIN, '早', { id: 'm-1' }), b = inGroup(NOW, '几点集合？', { id: 'm-2', guest: true });
  const got = await askedOf('lane', talks({ lane: [a, b] }).deps);
  assert.deepEqual([got.text, got.id, got.message, got.itself], ['几点集合？', 'lane', '', false], 'said this very moment');
  const v = talks({ task: [byOwner(NOW - MIN, '量线')], sent: [bySession(NOW - MIN, '量线', 'other')] }, { sent: { id: 'other', title: '别的任务', chat: '', companionId: '' } });
  assert.deepEqual([await askedOf('task', v.deps), v.reads.length], [null, 0]);
  assert.equal(await askedOf('sent', v.deps), null);
  assert.equal(await askedOf('sent', talks({}, { sent: { id: 'lane', chat: 'group' } }).deps), null, 'nothing said there');
});

/** The logic page that knows a buddy's conversation in a group and a task sent from it, here or on another computer. */
function logic(conversations, { fail = null, away = '' } = {}) {
  const calls = [], posts = [], results = new Map();
  const host = {
    host: { call: async (_, name, args) => {
      calls.push([name, args]);
      if (fail) throw fail;
      const t = (v) => (v ? Date.parse(v) : null);
      const rows = (conversations[args.session_ids[0]] || []).filter((m) => m.role === args.roles[0] && (!args.from || Date.parse(m.createdAt) >= t(args.from)) && (!args.to || Date.parse(m.createdAt) < t(args.to)));
      return { content: [{ type: 'text', text: JSON.stringify({ ok: true, messages: (args.order === 'desc' ? rows.reverse() : rows).slice(0, args.limit) }) }] };
    } },
    send: async (m) => { if (m.type === 'tool-result') results.set(m.callId, m); return { ok: true }; },
    onHostMessage: () => {},
  };
  const p = new LogicPage(host, { postMessage: (m) => posts.push(m) }, { now: () => NOW, setTimeout: () => 0, clearTimeout: () => {} });
  const lane = away + 'lane', task = away + 'task';
  p.tracker.rows.set(lane, { row: { id: lane, title: '群聊·小葵 · 春游', companion: { id: 'b1', role: 'group' }, ...(away ? { deviceId: away.slice(0, -2) } : {}) } });
  p.tracker.setOrigin(task, 'b1', NOW, true, lane, null);
  return { p, calls, posts, results };
}
const asked = inGroup(NOW - 30 * MIN, '查天气'), [end] = answers(asked, NOW - 29 * MIN, ['在查了。']);
const opened = bySession(NOW - 29 * MIN, '查周六的天气', 'lane', 'b1');

test('the page asks on the channel and by the view’s tool, and gets the link to it with the way for a page that follows none', async () => {
  const { p, calls, posts, results } = logic({ lane: [asked, end], task: [opened] });
  const open = { kind: 'session', sessionId: 'lane', fallbackCompanionId: 'b1' };
  const said = { by: '小周', text: '查天气', at: NOW - 30 * MIN, group, itself: false, url: `cindy://session/lane?message=${end.clientId}`, open };
  assert.deepEqual(await p.asked('task'), { ok: true, asked: said });
  assert.ok(calls.every(([name, a]) => name === 'get_chat_history' && a.session_ids.length === 1 && a.include_rewound === false && a.limit <= 30));
  p.onMessage({ type: 'asked', reqId: 'r1', viewId: 'window', id: 'task' });
  p.onMessage({ type: 'asked', reqId: 'r2', viewId: 'window', id: '' });
  for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r));
  assert.deepEqual([posts.find((m) => m.reqId === 'r1').asked, posts.find((m) => m.reqId === 'r2').error], [said, 'INVALID_ARGS']);
  const view = new AppBridge({ callServerTool: async ({ name, arguments: args }) => {
    await p.onToolCall({ tool: name, callId: 'c1', args });
    return results.get('c1').result;
  } }, () => {}, () => {}, { viewId: 'window', setTimeout: () => 0, clearTimeout: () => {} });
  assert.deepEqual((await view.request('asked', { id: 'task', other: 1 })).asked, said);
  for (const id of ['', 'a b', 'x'.repeat(400), 7, undefined]) assert.ok(viewToolArgs({ op: 'asked', viewId: 'window', id }).error, String(id).slice(0, 10));
  assert.equal((await runViewTool({ op: 'asked', viewId: 'window' }, {})).errorCode, 'INVALID_ARGS');
});

test('on another computer the link says which; what cannot be read is no answer, and nothing found is one', async () => {
  const away = 'dev-2::';
  const far = logic({ [away + 'lane']: [asked, end], [away + 'task']: [opened] }, { away });
  const { asked: got } = await far.p.asked(away + 'task');
  assert.deepEqual([got.url, got.open], [`cindy://session/lane?message=${end.clientId}&device=dev-2`, { kind: 'session', sessionId: 'lane', deviceId: 'dev-2', fallbackCompanionId: 'b1' }]);
  assert.deepEqual(await logic({}, { fail: Object.assign(new Error('x'), { code: 'PERMISSION_DENIED' }) }).p.asked('task'), { ok: false, error: 'PERMISSION_DENIED' });
  assert.deepEqual(await logic({ lane: [], task: [opened] }).p.asked('task'), { ok: true, asked: null });
  assert.deepEqual(await logic({}).p.asked('nobody'), { ok: true, asked: null });
});
