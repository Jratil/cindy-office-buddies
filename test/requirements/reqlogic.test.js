// The requirements in the logic page (src/logic.js): what the pages ask of it, over the channel and through the tool of the title-bar
// view alike, and what it finds out by itself while the office is open, within the lookups it makes anyway.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LogicPage } from '../../src/logic.js';
import { HANDED_BUDGET, HANDED_ROWS } from '../../src/host/handed.js';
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
    clock, cindy, files: new Map(), results: [], posts: [], lookups: [], phases: {}, statuses: { 'bot-a': ['idle', NOW - 60 * MIN], 'bot-b': ['idle', 0] },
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
      if (name === 'get_chat_history' && args.roles[0] === 'user') { s.lookups.push(args); return tool({ ok: true, ...(await cindy.history(args)) }); }
      return tool({ ok: true, messages: [], devices: [] });
    } },
    send: async (m) => {
      if (m.type === 'tool-result') s.results.push(m);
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
const BUDDY = { kind: 'buddy', companionId: 'bot-a' };

test('by the channel and by the tool alike: the text kept, one handed out, and all of it told again without anything of Cindy\'s own', async () => {
  for (const way of ['channel', 'tool']) {
    const s = await office();
    assert.deepEqual(s.p.snapshot().reqs, { rev: 0, info: 0 });
    assert.deepEqual(await s.ask('req-info', {}, way), { ok: true, rev: 0, items: {}, pieces: {}, start: { model: '', permission: 'ask' } });
    assert.deepEqual(await s.ask('req-text', { id: ID, text: '按日期筛选。\r\n' }, way), { ok: true, rev: 1 });
    assert.deepEqual(await s.ask('req-send', { id: ID, name: '订单导出（改名）', say: '周五前要', to: BUDDY, again: false, known: false }, way), { ok: true, rev: 3 });
    const [a] = s.cindy.sent();
    assert.deepEqual(a.text.split('\n\n').slice(0, 3), ['【需求】订单导出（改名）', '按日期筛选。', '周五前要'], 'renamed in the page: that may not be written yet');
    const told = await s.ask('req-info', {}, way);
    assert.deepEqual(told.items[ID], { text: '按日期筛选。', textAt: NOW, sends: [{ kind: 'buddy', at: NOW, companionId: 'bot-a' }] });
    assert.deepEqual(s.p.snapshot().reqs, { rev: 1, info: 3 }, 'both parts moved on');
    assert.doesNotMatch(JSON.stringify([told, s.p.snapshot()]), /req-[0-9a-f]{8}|"main-a"|按日期筛选.*按日期筛选/);
    assert.deepEqual([s.req().since, s.kv.demo], [NOW, false], 'the rest of /kv stays');
    s.cindy.fail = { code: 'DELIVERY_REJECTED', at: 'first' };
    assert.deepEqual(await s.ask('req-send', { id: ID, name: 'x', to: { kind: 'chat', entity: 'task:t1' } }, way), { ok: false, error: 'DELIVERY_REJECTED' });
  }
});

test('what a page asks is checked first: refused, and nothing sent or written', async () => {
  const s = await office();
  const { kv } = s;
  const good = { id: ID, name: 'x', to: BUDDY };
  const bad = [
    ['req-text', { id: ID }], ['req-text', { id: 'Not One', text: 'x' }], ['req-text', { id: ID, text: 'x'.repeat(8001) }],
    ['req-send', { ...good, id: 7 }], ['req-send', { ...good, name: ' ' }], ['req-send', { ...good, to: { kind: 'buddy' } }], ['req-send', { ...good, say: ['x'] }], ['req-send', { ...good, say: 'x'.repeat(4001) }],
    ['req-send', { ...good, again: 'yes' }], ['req-send', { ...good, issue: '<b>' }], ['req-start', {}], ['req-start', { set: 'permission', permission: 'root' }],
  ];
  for (const [type, args] of bad) for (const way of ['channel', 'tool']) assert.deepEqual(await s.ask(type, args, way), { ok: false, error: 'INVALID_ARGS' }, `${type} ${JSON.stringify(args).slice(0, 60)}`);
  assert.deepEqual([s.cindy.sent().length, s.files.size, s.kv === kv], [0, 0, true]);
  assert.deepEqual(await s.ask('req-send', { ...good, id: 'gone0000' }), { ok: false, error: 'NOT_FOUND' });
  // The same function for whoever else hands one out in the logic page: a card in a conversation, say.
  assert.deepEqual(await s.p.handouts.send({ id: ID, to: BUDDY, say: '再改一下颜色', again: true, known: true }), { ok: true });
  assert.match(s.cindy.sent()[0].text, /^【需求】订单导出支持筛选 · 继续做\n\n再改一下颜色\n\n/);
});

test('what a group chat\'s pieces are called is noted while the office has them, and told to the pages; forgotten once nothing is kept of one any more', async () => {
  const piece = (entity) => `grp-${TRIP}/${reqMemberKey(entity)}`;
  const record = (...entities) => ({ id: `grp-${TRIP}`, members: [], pieces: Object.fromEntries(entities.map((x) => [reqMemberKey(x), { doneAt: NOW }])) });
  const s = await office();
  // Accepted in a page, which then has it read again.
  s.kv.requirements.push(record('task:t1', 'session:lane-a', 'task:elsewhere'));
  await s.ask('prefs');
  for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r));
  const told = async () => (await s.ask('req-info')).pieces;
  assert.deepEqual(await told(), {
    [piece('task:t1')]: { entity: 'task:t1', title: '会话 t1', group: '春游', where: 'app' },
    [piece('session:lane-a')]: { entity: 'session:lane-a', title: '集合时间', group: '春游', roomKey: TRIP, where: '阿杏', companionId: 'bot-a' },
  });
  assert.ok(s.p.snapshot().reqs.info > 0, 'the pages hear that there is something new');
  // They leave the office: still there, and in the next run too. One more is found at the next look.
  s.tasks = [];
  s.sessions = s.sessions.filter((x) => !['t1', 'lane-a'].includes(x.id));
  s.sessions.push(s.row('elsewhere', { workspaceKind: 'project', workingDir: '/p/app', title: '订大巴' }));
  s.tasks = [{ id: 'elsewhere', title: '订大巴', status: 'done', lastActivityAt: NOW }];
  await s.poll(1);
  assert.equal(Object.keys(await told()).length, 2, 'not looked for in every round');
  await s.poll(7);
  assert.deepEqual(Object.values(await told()).map((x) => x.title).sort(), ['会话 t1', '订大巴', '集合时间'].sort());
  // Not kept any more: forgotten.
  s.kv.requirements = s.kv.requirements.filter((q) => q.id === ID).concat(record('task:t1'));
  await s.poll(14);
  assert.deepEqual(Object.keys(await told()), [piece('task:t1')]);
  assert.deepEqual(Object.keys(JSON.parse(s.files.get('requirements.json')).pieces), [piece('task:t1')]);
});

test('an issue of the board keeps its title to itself: not noted for a piece, and in an agent\'s answer only that one is without, also while no page of the office is open', async () => {
  const store = new Map();
  const fs = async ({ op, path, content }) => {
    if (op === 'write') store.set(path, content);
    return store.has(path) ? { ok: true, content: store.get(path) } : { ok: false, errorCode: 'NOT_FOUND' };
  };
  const s = await office({ extra: { fs } });
  const { office: look } = s.p.reqDeps();
  assert.ok(!s.p.multica.data, 'nobody has read yet which are the board\'s');
  assert.equal((await look()).entities.get('task:t1').hideInPhoto, undefined, 'read before anything is told');
  s.p.multica.protectedIds.add('t1');
  assert.equal((await look()).entities.get('task:t1').hideInPhoto, true);
  const ids = ['task:t1', 'session:lane-a'].map((x) => `grp-${TRIP}/${reqMemberKey(x)}`);
  assert.deepEqual([...s.p.piecesNow(ids).keys()], [ids[1]]);
});

test('a Cindy that sends nothing for a plugin: the page is told that there is no start; a file out of reach is an error, not an empty one', async () => {
  const s = await office({ extra: { targets: undefined } });
  assert.equal((await s.ask('req-info')).start, null);
  assert.deepEqual(await s.ask('req-send', { id: ID, name: 'x', to: BUDDY }), { ok: false, error: 'UNSUPPORTED_CAPABILITY' });
  const t = await office({ extra: { send: async () => ({ ok: false, errorCode: 'BUSY' }) } });
  assert.deepEqual(await t.ask('req-info'), { ok: false, error: 'BUSY' });
});

test('the words are in the owner\'s language: the pages\' switch, else Cindy\'s', async () => {
  const head = async (over, locale) => {
    const s = await office({ kv: over, start: false });
    s.locale = locale;
    await s.ask('req-send', { id: ID, name: 'x', to: BUDDY });
    return s.cindy.sent()[0].text.slice(0, 5);
  };
  assert.deepEqual([await head({ lang: 'en' }, 'zh-CN'), await head({ lang: 'zh-CN' }, 'en-US'), await head({}, 'zh-TW'), await head({}, 'de')], ['[Requ', '【需求】x', '【需求】x', '[Requ']);
});

test('the model and the permission of new conversations: picked in Cindy\'s window, full access only once its box was agreed to; kept beside the rest', async () => {
  const route = { agentKind: 'cc', providerId: 'p1', model: 'm1', effort: 'high', fastMode: false };
  const asked = [];
  let answer = { ok: true, route };
  let agreed = { ok: true, confirmed: false };
  const s = await office({ extra: { pickModel: async (o) => { asked.push(o); return typeof answer === 'function' ? answer(o) : answer; }, confirm: async (o) => { asked.push(o); return agreed; } } });
  assert.deepEqual(await s.ask('req-start', { set: 'model' }), { ok: true, start: { model: 'M 一号', permission: 'ask' } });
  assert.deepEqual([asked.pop(), s.kv.reqStart, s.kv.demo], [{ allowRemote: false }, { route, name: 'M 一号' }, false]);
  answer = { ok: false, errorCode: 'CANCELLED' };
  assert.deepEqual(await s.ask('req-start', { set: 'model' }, 'tool'), { ok: false, error: 'CANCELLED' });
  assert.deepEqual(asked.pop(), { allowRemote: false, initial: route }, 'it begins with the one chosen');
  // One that Cindy no longer has cannot be begun with.
  answer = ({ initial }) => (initial ? { ok: false, errorCode: 'INVALID_REQUEST' } : { ok: true, route: { ...route, model: 'm2' } });
  assert.deepEqual((await s.ask('req-start', { set: 'model' })).start.model, 'm2', 'no name known: its id');
  answer = { ok: true, route: { ...route, agentDeviceId: 'mac-2' } };
  assert.deepEqual(await s.ask('req-start', { set: 'model' }), { ok: false, error: 'ROUTE_UNAVAILABLE' });
  asked.length = 0;
  assert.deepEqual((await s.ask('req-start', { set: 'permission', permission: 'auto' })).start, { model: 'm2', permission: 'auto' });
  assert.equal(asked.length, 0, 'no box for less than all');
  assert.deepEqual(await s.ask('req-start', { set: 'permission', permission: 'bypassPermissions' }), { ok: false, error: 'CANCELLED' });
  assert.deepEqual([asked[0].danger, asked[0].confirmText.length <= 12, asked[0].body.length <= 300, s.kv.reqStart.permission], [true, true, true, 'auto']);
  agreed = { ok: false, errorCode: 'BUSY' };
  assert.deepEqual(await s.ask('req-start', { set: 'permission', permission: 'bypassPermissions' }), { ok: false, error: 'BUSY' });
  agreed = { ok: true, confirmed: true };
  assert.equal((await s.ask('req-start', { set: 'permission', permission: 'bypassPermissions' })).start.permission, 'bypassPermissions');
  await s.ask('req-send', { id: ID, name: 'x', to: { kind: 'new', project: '/p/app' } });
  const [a] = s.cindy.sent();
  assert.deepEqual([a.route.model, a.permissionMode], ['m2', 'bypassPermissions']);
  assert.deepEqual(s.req().members, [reqMemberKey('task:new-1')]);
});

test('from the hand-out to its end: read, a task opened for it goes in, answered; all within the lookups of a round, and seen by the pages', async () => {
  const s = await office();
  await s.ask('req-send', { id: ID, name: 'x', to: BUDDY });
  s.statuses['bot-a'] = ['running', NOW - 60 * MIN];
  assert.ok((await s.poll(1)) <= 4 + HANDED_BUDGET);
  const [{ seenAt }] = await s.sends();
  assert.equal(seenAt, NOW);
  // 阿杏 opens a task for it, and one that the owner asked for a while later.
  s.sessions.push(s.row('t2', { workspaceKind: 'project', workingDir: '/p/app', createdAt: iso(NOW + 2 * MIN) }));
  s.tasks.push({ id: 't2', title: '改列表页', status: 'running', lastActivityAt: NOW + 2 * MIN });
  s.cindy.say('t2', bySession(NOW + 2 * MIN, '改列表页', 'main-a', 'bot-a'));
  const { info } = s.p.snapshot().reqs;
  for (const min of [3, 4, 5]) await s.poll(min);
  assert.deepEqual(s.req().members, [reqMemberKey('task:t2')]);
  s.statuses['bot-a'] = ['awaiting', NOW + 6 * MIN];
  await s.poll(6);
  assert.equal((await s.sends())[0].endAt, undefined, 'said something, and waits for the owner');
  s.statuses['bot-a'][0] = 'done';
  await s.poll(7);
  assert.equal((await s.sends())[0].endAt, NOW + 6 * MIN);
  const snap = s.p.snapshot();
  assert.ok(snap.reqs.info > info && snap.reqs.rev > 1);
  assert.doesNotMatch(JSON.stringify(snap), /做完后|需求编号|订单导出/, 'no word of any message is in it');
  const { items } = await s.ask('req-info');
  const v = requirementView(validateRequirements(s.kv.requirements), buildModel(snap, { now: s.clock.now }).entities, validateGroups(snap.groups), s.clock.now, new Map(Object.entries(items).map(([id, x]) => [id, x.sends])));
  assert.deepEqual([v.byEntity.get('task:t2').id, v.state.get(ID), v.counts.get(ID).running], [ID, 'open', 1]);
});

test('a group chat goes by its id, whatever its conversations are called; handed out there it is found by what the buddy is asked', async () => {
  const s = await office();
  let snap = s.p.snapshot();
  assert.deepEqual(snap.sessions.items.find((x) => x.id === 'lane-a').group, { key: TRIP, name: '春游' });
  assert.deepEqual(snap.groups, { state: 'ok', items: [{ key: TRIP, name: '春游', bots: ['bot-a'], colleagues: 0 }] }, 'not 「集合时间」, the title');
  assert.equal(s.cindy.looks().filter((id) => id === 'lane-a').length, 1, 'read once');
  assert.deepEqual(await s.ask('req-send', { id: ID, name: 'x', to: { kind: 'group', companionId: 'bot-a', group: { key: TRIP, name: '春游' } } }), { ok: true, rev: 2 });
  s.cindy.say('lane-a', inGroup(NOW + 30000, `@阿杏 ${reqMark(ID)}`, { id: 'm-7', before: [['m-1', '几点集合']] }));
  await s.poll(1);
  const [send] = await s.sends();
  assert.deepEqual([send.seenAt - NOW, send.messageId, send.sessionId], [30000, 'm-7', 'lane-a']);
  // The thread below it is a conversation of its own, and so is what the group's own Cindy is given for it.
  s.sessions.push(s.chat('lane-t', 'bot-a', 'group', '群聊·阿杏 · 列宽'), s.row('cindy-1', { createdAt: iso(NOW + 2 * MIN) }));
  s.cindy.say('lane-t', inGroup(NOW + 2 * MIN, '列宽也调一下', { id: 'm-9', thread: 'm-7' }));
  s.cindy.say('cindy-1', byGroup(NOW + 2 * MIN, '出个英文版', { id: 'm-10', thread: 'm-7' }));
  for (const min of [3, 4, 5]) await s.poll(min);
  assert.deepEqual(s.req().members.toSorted(), ['session:lane-t', 'session:cindy-1'].map(reqMemberKey).toSorted());
  snap = s.p.snapshot();
  const v = requirementView(validateRequirements(s.kv.requirements), buildModel(snap, { now: s.clock.now }).entities, validateGroups(snap.groups), s.clock.now, new Map([[ID, [send]]]));
  assert.deepEqual([v.byEntity.get('session:lane-t').id, v.laneGroups.get('session:lane-a').map((g) => g.name)], [ID, ['春游']], 'the one the whole group goes on in stays the group\'s');
  assert.doesNotMatch(JSON.stringify(snap), /room-1|m-7|需求编号/);
});

test('right after a hand-out the next beat of the office looks again, not only when it is due', async () => {
  const s = await office();
  let polls = 0;
  s.p.pollSessions = async () => { polls++; };
  s.p.last = { tasks: NOW, sessions: NOW, companions: NOW, remote: NOW, shared: NOW };
  await s.p.pump();
  assert.equal(polls, 0);
  await s.ask('req-send', { id: ID, name: 'x', to: BUDDY });
  await s.p.pump();
  assert.equal(polls, 1);
});

test('given something to do for it later on, a task that was there goes in; not when the owner only speaks of it, and a worker of a team never by itself', async () => {
  const s = await office({ start: false });
  const project = { workspaceKind: 'project', workingDir: '/p/app' };
  s.sessions.push(s.row('t3', project), s.row('w1', { ...project, orcaRole: 'worker' }), s.row('w2', { orcaRole: 'worker' }));
  s.tasks.push({ id: 't3', title: '会话 t3', status: 'running', lastActivityAt: NOW }, { id: 'w1', title: '队员', status: 'running', lastActivityAt: NOW });
  for (const id of ['w1', 'w2']) s.cindy.say(id, bySession(NOW, `查一下\n${reqMark(ID)}`, 't1'));
  s.cindy.say('t3', byOwner(NOW - MIN, '先看看'));
  for (let min = 0; min < 4; min++) await s.poll(min);
  assert.deepEqual(s.req().members, []);
  s.cindy.say('t1', bySession(NOW + 5 * MIN, `导出也改一下\n${reqMark(ID)}`, 'main-a', 'bot-a'));
  s.cindy.say('t3', byOwner(NOW + 5 * MIN, `和这个有关吗？${reqMark(ID)}`));
  for (let min = 5; min < 10; min++) await s.poll(min);
  assert.deepEqual(s.req().members, [reqMemberKey('task:t1')]);
});

test('what was opened for it and leads a team by now goes in all the same, a conversation as well as a project\'s task, under the id the office has them by; none of their workers', async () => {
  const s = await office({ start: false });
  const project = { workspaceKind: 'project', workingDir: '/p/app' };
  s.sessions.push(s.row('t3', { ...project, orcaRole: 'lead' }), s.row('c3', { orcaRole: 'lead' }), s.row('w3', { ...project, orcaRole: 'worker' }), ...['t3', 'c3'].map((lead) => s.row(`w-${lead}`, { orcaRole: 'worker', parentSessionId: lead })), s.chat('team', 'bot-b', 'collab', '比价小组'));
  s.tasks.push({ id: 't3', title: '会话 t3', status: 'running', lastActivityAt: NOW });
  for (const id of ['t3', 'c3', 'w3']) {
    s.phases[id] = 'running';
    s.cindy.say(id, bySession(NOW, `导出英文版\n${reqMark(ID)}`, 'main-a', 'bot-a'));
  }
  for (let min = 0; min < 4; min++) await s.poll(min);
  assert.deepEqual(s.req().members.toSorted(), ['task:t3', 'session:c3'].map(reqMemberKey).toSorted());
  const { teams, entities } = buildModel(s.p.snapshot(), { now: s.clock.now });
  assert.deepEqual(teams.find((t) => t.kind === 'orca').members.toSorted(), ['session:c3', 'session:team', 'session:w-c3', 'session:w-t3', 'session:w3', 'task:t3'], 'where they sit together');
  assert.equal(requirementView(validateRequirements(s.kv.requirements), entities, null, s.clock.now).counts.get(ID).running, 2);
  // What a buddy opened for a team goes in when it is asked for there (requirements/reqtools.js); a worker cannot.
  const { who } = s.p.reqDeps();
  assert.deepEqual([(await who('team')).entity, (await who('w3')).entity], ['session:team', '']);
});

test('opened for a requirement that was done by then, it goes in once that goes on; not when it was put away meanwhile', async () => {
  const s = await office({ start: false, kv: { requirements: [{ id: ID, name: '订单导出支持筛选', color: 'teal', members: [], createdAt: NOW - 30 * MIN, doneAt: NOW - 9 * MIN }] } });
  for (const id of ['c1', 'c2']) {
    s.sessions.push(s.row(id));
    s.cindy.say(id, bySession(NOW - 5 * MIN, `导出英文版\n${reqMark(ID)}`, 'main-b', 'bot-b'));
  }
  for (let min = 0; min < 4; min++) await s.poll(min);
  assert.deepEqual(s.req().members, []);
  s.sessions.at(-1).status = 'archived';
  await s.poll(4);
  await s.ask('req-send', { id: ID, name: 'x', to: BUDDY, again: true });
  await s.poll(5);
  assert.deepEqual(s.req().members, [reqMemberKey('session:c1')]);
});

test('however much there is to look at, one round makes a few lookups for all of it: who sent what, which group it is, whether it was read, what came of it', async () => {
  const s = await office({ start: false });
  const project = { workspaceKind: 'project', workingDir: '/p/app' };
  const fill = (n, make) => Array.from({ length: n }, (_, i) => make(i));
  s.sessions.push(...fill(12, (i) => s.chat(`lane-${i}`, 'bot-b', 'group', `群聊·小满 · 话题 ${i}`)), ...fill(6, (i) => s.row(`c${i}`)), s.row('t2', { ...project, createdAt: iso(NOW + 30000) }));
  s.tasks.push({ id: 't2', title: '改列表页', status: 'running', lastActivityAt: NOW + 30000 });
  for (let i = 0; i < 12; i++) s.cindy.say(`lane-${i}`, inGroup(NOW - 9 * MIN, '早', { room: `hall-${i}`, name: `群 ${i}` }));
  await s.ask('req-send', { id: ID, name: 'x', to: BUDDY });
  s.cindy.say('t2', bySession(NOW + 30000, '改列表页', 'main-a', 'bot-a'));
  const rounds = [];
  for (let min = 1; min <= 9; min++) {
    s.lookups.length = 0;
    await s.poll(min);
    rounds.push([s.lookups.filter((a) => a.limit !== HANDED_ROWS).length, s.lookups.filter((a) => a.limit === HANDED_ROWS).length]);
  }
  assert.ok(rounds.slice(0, 4).every(([n]) => n === 4) && rounds.every(([n, handed]) => n <= 4 && handed <= HANDED_BUDGET), rounds.join(' | '));
  assert.deepEqual([(await s.sends())[0].seenAt, s.req().members, s.p.snapshot().groups.items.length], [NOW, [reqMemberKey('task:t2')], 13], 'and it gets to everything');
});

test('a conversation it was put in has answered once that is known since then: what was known of it before does not count', async () => {
  const s = await office({ start: false, cindyOver: { tasks: ['t1', 'z1'] } });
  const others = Array.from({ length: 12 }, (_, i) => `c${i}`);
  s.sessions = [...others, 'z1'].map((id) => s.row(id));
  for (const id of [...others, 'z1']) s.cindy.say(id, byOwner(NOW - 9 * MIN, '做一下'));
  for (let i = 0; i < 4; i++) await s.poll();
  assert.equal(s.p.talkNow('z1').rests, true);
  s.clock.now = NOW + MIN;
  await s.ask('req-send', { id: ID, name: 'x', to: { kind: 'chat', entity: 'session:z1' } });
  // At work on it; there is so much news that this is only found out in the third round.
  s.phases.z1 = 'running';
  for (const id of others) s.cindy.say(id, byOwner(NOW + MIN, '再改改'));
  const end = async (min) => { await s.poll(min); return (await s.sends())[0].endAt; };
  s.sessions.at(-1).lastActivityAt = iso(NOW + 1.5 * MIN);
  assert.deepEqual([await end(2), await end(3), s.p.talkNow('z1').rests, await end(4), s.p.talkNow('z1').rests], [undefined, undefined, undefined, undefined, false]);
  s.phases.z1 = 'finished';
  s.sessions.at(-1).lastActivityAt = iso(NOW + 5 * MIN);
  assert.equal(await end(5) || await end(6), NOW + 5 * MIN);
});

test('nobody but the owner\'s click sends: polling, reading and joining never do', async () => {
  const s = await office();
  await s.ask('req-send', { id: ID, name: 'x', to: BUDDY });
  s.cindy.receipts.values().next().value.terminal = true;
  s.cindy.rows.delete('main-a');
  for (let min = 1; min < 30; min++) await s.poll(min);
  assert.deepEqual([s.cindy.sent().length, s.cindy.calls.filter(([n]) => n === 'cancel').length], [1, 0]);
});
