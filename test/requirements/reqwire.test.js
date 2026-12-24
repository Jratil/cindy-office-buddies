// The requirements in the logic page (src/logic.js): what the pages ask of it, over the channel and through the tool of the title-bar
// view alike, and what it finds out by itself while the office is open, within the lookups it makes anyway.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LogicPage } from '../../src/logic.js';
import { HANDED_BUDGET } from '../../src/host/handed.js';
import { buildModel } from '../../src/office/model.js';
import { groupKey, validateGroups } from '../../src/requirements/groups.js';
import { reqMemberKey, requirementView, validateRequirements } from '../../src/requirements/requirements.js';
import { reqMark } from '../../src/requirements/message.js';
import { fakeCindy } from '../helpers/targets.js';
import { byGroup, byOwner, bySession, inGroup } from '../helpers/chatrows.js';

const NOW = Date.parse('2026-12-24T09:00:00Z');
const MIN = 60000;
const ID = 'swq1kab9z0';
const TRIP = groupKey('room-1');
const iso = (ms) => new Date(ms).toISOString();
const tool = (obj) => ({ content: [{ type: 'text', text: JSON.stringify(obj) }] });

/** The logic page with a view open, over a Cindy with two buddies, one of them in a group chat, a project with a task, and one requirement. */
async function office({ kv = {}, cindyOver = {}, extra = {}, start = true } = {}) {
  const clock = { now: NOW };
  const cindy = fakeCindy({ clock, buddies: { 'bot-a': 'main-a', 'bot-b': 'main-b' }, tasks: ['t1'], projects: { '/p/app': 'app' }, ...cindyOver });
  const row = (id, over = {}) => ({ id, status: 'active', workspaceKind: 'dialogue', source: 'desktop', messageCount: 1, createdAt: iso(NOW - 60 * MIN), lastActivityAt: iso(NOW - 5 * MIN), title: `会话 ${id}`, ...over });
  const chat = (id, buddy, role, title) => row(id, { companion: { id: buddy, role }, title });
  const s = {
    clock, cindy, files: new Map(), results: [], cards: [], posts: [], phases: {}, statuses: { 'bot-a': ['idle', NOW - 60 * MIN], 'bot-b': ['idle', 0] },
    kv: { demo: false, requirements: [{ id: ID, name: '订单导出支持筛选', color: 'teal', members: [], createdAt: NOW - 30 * MIN }], ...kv },
    sessions: [chat('main-a', 'bot-a', 'canonical', '主对话'), chat('main-b', 'bot-b', 'canonical', '主对话'), chat('lane-a', 'bot-a', 'group', '群聊·阿杏 · 集合时间'), row('t1', { workspaceKind: 'project', workingDir: '/p/app' })],
    row, chat,
  };
  s.tasks = [{ id: 't1', title: '会话 t1', status: 'done', lastActivityAt: NOW - 5 * MIN }];
  cindy.say('lane-a', inGroup(NOW - 5 * MIN, '几点集合', { id: 'm-1' }));
  cindy.say('t1', bySession(NOW - 60 * MIN, '做这个', '', ''));
  const host = {
    targets: cindy.targets, tasks: cindy.tasks,
    companions: { list: async () => ({ companions: Object.entries(s.statuses).map(([id, [status, lastReplyAt]]) => ({ id, name: id === 'bot-a' ? '阿杏' : '小满', home: { isSelf: true, online: true, deviceName: 'Mac' }, status, activity: { phase: 'idle' }, interactions: [], lastReplyAt })), observedAt: clock.now }) },
    observe: { projectTasks: async ({ project }) => { if (project !== '/p/app') throw Object.assign(new Error('x'), { code: 'TARGET_UNAVAILABLE' }); return { tasks: s.tasks }; } },
    host: { call: async (server, name, args) => {
      if (name === 'list_sessions') return tool({ ok: true, sessions: s.sessions, hasMore: false });
      if (name === 'get_task_digest') return tool({ ok: true, phase: s.phases[args.session_id] || 'finished', elapsed_minutes: 1, idle_minutes: 1 });
      if (name === 'get_chat_history' && args.roles[0] === 'user') return tool({ ok: true, ...(await cindy.history(args)) });
      return tool({ ok: true, messages: [], devices: [] });
    } },
    send: async (m) => {
      if (m.type === 'tool-result') s.results.push(m);
      if (['card-update', 'card-action-ack'].includes(m.type)) s.cards.push(m);
      if (m.type !== 'fs-request') return { ok: true };
      if (m.op === 'write') s.files.set(m.path, m.content);
      return s.files.has(m.path) ? { ok: true, content: s.files.get(m.path) } : { ok: false, errorCode: 'NOT_FOUND' };
    },
    onHostMessage: () => {},
    ...extra,
  };
  const fetch = async (url, init = {}) => {
    if (init.method === 'PUT') s.kv = JSON.parse(init.body);
    const body = { '/kv': s.kv, '/app-context': { context: { uiLocale: s.locale || 'zh-CN' } }, '/agent-models': { models: [{ id: 'm1', providerId: 'p1', agent: 'claude-code', name: 'M 一号' }] } }[url];
    return { ok: true, status: 200, json: async () => structuredClone(body) };
  };
  s.p = new LogicPage(host, { postMessage: (m) => s.posts.push(m) }, { now: () => clock.now, setTimeout: () => 0, clearTimeout: () => {}, fetch, locks: null });
  s.p.running = true;
  s.p.groupChats.avail = false;
  s.poll = async (min) => {
    if (min !== undefined) clock.now = NOW + min * MIN;
    s.sessions = s.sessions.map((r) => { const said = cindy.rows.get(r.id) || []; return { ...r, messageCount: said.length, lastActivityAt: iso(Math.max(Date.parse(r.lastActivityAt), ...said.map((m) => Date.parse(m.createdAt)))) }; });
    const before = cindy.looks().length;
    await s.p.refreshCompanions();
    await s.p.pollTasks();
    await s.p.pollSessions();
    return cindy.looks().length - before;
  };
  if (start) {
    await s.p.refreshCompanions();
    await s.p.pollSessions(true);
    await s.poll();
    await s.poll();
  }
  /** As a page on the channel, or the title-bar view, asks: the same answer either way. */
  s.ask = async (type, args = {}, way = 'channel') => {
    const n = s.posts.length;
    if (way === 'channel') {
      s.p.onMessage({ type, reqId: `r${n}`, viewId: 'v1', ...args });
      for (let i = 0; i < 50 && !s.posts.slice(n).some((m) => m.reqId === `r${n}`); i++) await new Promise((r) => setImmediate(r));
      const { type: _, reqId, ...answer } = s.posts.slice(n).find((m) => m.reqId === `r${n}`);
      return answer;
    }
    await s.p.onToolCall({ tool: 'office_view', callId: `c${n}`, args: { op: type, viewId: 'v1', ...args } });
    const { result, errorCode } = s.results.at(-1);
    return result ? result.structuredContent : { ok: false, error: errorCode };
  };
  s.req = () => validateRequirements(s.kv.requirements).find((q) => q.id === ID);
  s.sends = async () => (await s.p.book.info()).get(ID)?.sends || [];
  return s;
}

const call = async (s, tool, args, session, callId = 'call-1') => {
  await s.p.onToolCall({ tool, callId, args: { ...args, ...(session === undefined ? {} : { session_context: { session_id: session, workdir: '/p/app' } }) } });
  const r = s.results.at(-1);
  return r.ok ? r.result : `${r.errorCode} ${r.message}`;
};
const press = async (s, actionId, sessionId, prompt) => {
  s.p.onHostMessage({ type: 'event', name: 'card-action', callId: 'call-1', actionId, sessionId, prompt, userActionToken: 'tok', clickId: 'click-1' });
  for (let i = 0; i < 80; i++) await new Promise((r) => setImmediate(r));
};

test('the whole way of one: written down in a task, handed in, its card, accepted by a word, taken back, and on by the card', async () => {
  const s = await office();
  s.cindy.say('t1', byOwner(NOW, '记个需求：换图标'));
  const made = await call(s, 'requirement_update', { action: 'create', name: '换图标', content: '用新的那个' }, 't1');
  assert.equal(made.this_conversation_joined, true, JSON.stringify(made));
  const q = () => validateRequirements(s.kv.requirements).find((x) => x.id === made.id);
  assert.deepEqual(q().members, [reqMemberKey('task:t1')]);
  s.clock.now += MIN;
  const told = await call(s, 'requirement_update', { action: 'report', summary: '换好了' }, 't1');
  assert.equal(told.state, 'review', JSON.stringify(told));
  assert.deepEqual([s.cards.length, s.cards[0].type, s.cards[0].callId], [1, 'card-update', 'call-1']);
  s.clock.now += MIN;
  assert.match(await call(s, 'requirement_update', { action: 'accept', owner_said: '可以，标成完成吧' }, 't1', 'call-2'), /^NOT_SAID/);
  s.cindy.say('t1', byOwner(s.clock.now, '可以，标成完成吧'));
  s.clock.now += 1000;
  assert.equal((await call(s, 'requirement_update', { action: 'accept', owner_said: '可以，标成完成吧' }, 't1', 'call-2')).state, 'done');
  assert.ok(q().doneAt);
  const [undo] = s.cards.at(-1).html.match(/req:undo:[^"]+/);
  await press(s, undo, 't1');
  assert.deepEqual([q().doneAt, q().reviewAt], [undefined, NOW + MIN]);
  s.clock.now += MIN;
  await press(s, `req:again:${made.id}`, 't1', '再亮一点');
  const sent = s.cindy.sent();
  assert.deepEqual([sent.length, sent[0].target], [1, { kind: 'task', id: 't1' }]);
  assert.match(sent[0].text, /继续做[\s\S]*再亮一点/);
  assert.equal(q().reviewAt, undefined);
  assert.match(s.cards.at(-1).html, /已交回/);
});

test('the other tools do not see what Cindy adds, and a conversation that has only just begun is known', async () => {
  const s = await office();
  const off = await call(s, 'multica_read', { action: 'status' }, undefined);
  assert.deepEqual(await call(s, 'multica_read', { action: 'status' }, 't1'), off);
  assert.doesNotMatch(JSON.stringify(off), /session_context/);
  assert.match(JSON.stringify(await call(s, 'set_look', { target: '没有这个人' }, 't1')), /./);
  s.sessions.push(s.row('t9', { lastActivityAt: iso(NOW), createdAt: iso(NOW) }));
  s.cindy.say('t9', byOwner(NOW, '记个需求：换图标'));
  const made = await call(s, 'requirement_update', { action: 'create', name: '换图标' }, 't9');
  assert.equal(made.this_conversation_joined, true, JSON.stringify(made));
  // With no office open it is read now.
  const shut = await office({ start: false });
  shut.p.running = false;
  shut.cindy.say('t1', byOwner(NOW, '有哪些需求'));
  const list = await call(shut, 'requirement_read', { action: 'list' }, 't1');
  assert.deepEqual(list.requirements.map((x) => x.name), ['订单导出支持筛选'], JSON.stringify(list));
});

test('in a group: handed there, read and handed in by a guest\'s turn, and accepted by the owner\'s word there', async () => {
  const s = await office();
  const r = await s.ask('req-send', { id: ID, name: '订单导出支持筛选', say: '', to: { kind: 'group', companionId: 'bot-a', group: { key: TRIP, name: '春游' } }, again: false, known: false });
  assert.equal(r.ok, true, JSON.stringify(r));
  s.clock.now += MIN;
  s.cindy.say('lane-a', inGroup(s.clock.now, `【需求】订单导出支持筛选\n${reqMark(ID, 'zh')}`, { id: 'm-5' }));
  await s.poll(2); await s.poll(3);
  s.cindy.say('lane-a', inGroup(s.clock.now, '进展怎样', { id: 'm-6', guest: true }));
  s.clock.now += 1000;
  assert.match(await call(s, 'requirement_read', { action: 'list' }, 'lane-a'), /^NOT_THE_OWNER/);
  const one = await call(s, 'requirement_read', { action: 'get' }, 'lane-a');
  assert.deepEqual([one.id, one.handed_to[0].to], [ID, '阿杏 · 群聊「春游」'], JSON.stringify(one));
  assert.equal((await call(s, 'requirement_update', { action: 'report', summary: '做好了' }, 'lane-a')).state, 'review');
  assert.equal(s.cards.length, 0);
  assert.match(await call(s, 'requirement_update', { action: 'accept', owner_said: '进展怎样' }, 'lane-a'), /^NOT_THE_OWNER/);
  s.clock.now += MIN;
  s.cindy.say('lane-a', inGroup(s.clock.now, '@阿杏 可以，标成完成吧', { id: 'm-7' }));
  s.clock.now += 1000;
  const done = await call(s, 'requirement_update', { action: 'accept', owner_said: '@阿杏 可以，标成完成吧' }, 'lane-a');
  assert.equal(done.state, 'done', JSON.stringify(done));
  assert.ok(s.req().doneAt);
});
