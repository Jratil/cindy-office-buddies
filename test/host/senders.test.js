// Which conversation each task was sent from: looked up once, kept as a hash (host/origins.js), named from what the logic page
// knows (host/senders.js); team workers without a lead's name; helpers called in a buddy's chats. More work given to a task that
// is there: test/host/handed.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LogicPage } from '../../src/logic.js';
import { OriginStore, originKey } from '../../src/host/origins.js';
import { SessionTracker, workerName } from '../../src/host/sessions.js';
import { ROOMS_MAX, Senders } from '../../src/host/senders.js';
import { HandedWork } from '../../src/host/handed.js';
import { historyRecord } from '../../src/host/stats.js';
import { buildModel } from '../../src/office/model.js';
import { helpsIn } from '../../src/ui/sentlist.js';
import { makeT } from '../../src/shared/i18n.js';
import { buildLayout } from '../../src/office/layout.js';
import { requirementView } from '../../src/requirements/requirements.js';
import { groupKey, validateGroups } from '../../src/requirements/groups.js';
import { inGroup, row as chatRow } from '../helpers/chatrows.js';

const NOW = Date.parse('2026-12-23T09:00:00Z');
const MIN = 60000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const iso = (ms) => new Date(ms).toISOString();
const tool = (obj) => ({ content: [{ type: 'text', text: JSON.stringify(obj) }] });

const row = (id, over = {}) => ({ id, status: 'active', workspaceKind: 'dialogue', source: 'desktop', messageCount: 3, createdAt: iso(NOW - 3 * HOUR), lastActivityAt: iso(NOW - 5 * MIN), title: `会话 ${id}`, ...over });
const chat = (id, buddy, role, title, over = {}) => row(id, { companion: { id: buddy, role }, title, ...over });
const task = (id, over = {}) => ({ id, title: `任务 ${id}`, status: 'running', lastActivityAt: NOW - MIN, ...over });

/**
 * A Cindy with two buddies, one project and these sessions. `origins`: session id → agentMeta.origin of its first message;
 * `silent`: those with an empty history; `phases`: session id → its digest's phase; `calls`: what was asked. `devices`: other
 * computers' sessions, by device id.
 */
function cindy({ sessions = [], tasks = [], origins = {}, phases = {}, tools = {}, devices = {}, failing = new Set(), silent = new Set() } = {}) {
  const calls = [];
  const buddy = (id, name) => ({ id, name, home: { isSelf: true, online: true, deviceName: 'Mac' }, status: 'idle', activity: { phase: 'idle' }, interactions: [], lastReplyAt: 0 });
  return {
    calls,
    asked: () => calls.filter(([n, a]) => n === 'get_chat_history' && a.roles[0] === 'user' && a.order === 'asc' && a.limit === 1).map(([, a]) => a.session_ids[0]),
    companions: { list: async () => ({ companions: [buddy('bot-a', '阿杏'), buddy('bot-b', '小满')], observedAt: NOW }) },
    observe: { projectTasks: async ({ project }) => { if (project !== '/p/app') throw Object.assign(new Error('x'), { code: 'TARGET_UNAVAILABLE' }); return { tasks }; } },
    host: {
      call: async (server, name, args) => {
        calls.push([name, args]);
        if (name === 'list_history_devices') return tool({ ok: true, devices: Object.keys(devices).map((id) => ({ deviceId: id, deviceName: `电脑 ${id}`, available: true })) });
        if (name === 'list_sessions') return tool({ ok: true, sessions: args.device === 'local' ? sessions : devices[args.device] || [], hasMore: false });
        if (name === 'get_task_digest') return tool({ ok: true, phase: phases[args.session_id] || 'finished', elapsed_minutes: 1, idle_minutes: 1 });
        if (name === 'get_chat_history' && args.roles[0] === 'user') {
          if (failing.has(args.session_ids[0])) return tool({ ok: false, errorCode: 'TIMEOUT' });
          if (silent.has(args.session_ids[0])) return tool({ ok: true, messages: [] });
          return tool({ ok: true, messages: [{ role: 'user', content: '正文不看', agentMeta: { origin: origins[args.session_ids[0]] } }] });
        }
        if (name === 'get_chat_history') return tool({ ok: true, messages: tools[args.session_ids[0]] || [] });
        return tool({ ok: false, errorCode: 'NOT_FOUND' });
      },
    },
    onHostMessage: () => {},
  };
}
const project = (ids) => ids.map((id) => row(id, { workspaceKind: 'project', workingDir: '/p/app' }));

/** The logic page after `rounds` of its session poll; `clock.now` moves its time. */
async function office(fake, { rounds = 2, kv = null, clock = { now: NOW } } = {}) {
  let stored = kv;
  const fetch = kv && (async (url, init = {}) => {
    if (init.method === 'PUT') stored = JSON.parse(init.body);
    return { ok: true, status: 200, json: async () => JSON.parse(JSON.stringify(stored)) };
  });
  const p = new LogicPage(fake, { postMessage: () => {} }, { now: () => clock.now, setTimeout: () => 0, clearTimeout: () => {}, fetch, locks: null });
  p.running = true;
  p.groupChats.avail = false;
  await p.loadOrigins();
  await p.refreshCompanions();
  await p.pollSessions(true);
  await p.pollTasks();
  for (let i = 1; i < rounds; i++) await p.pollSessions();
  return Object.assign(p, { stored: () => stored });
}
const model = (p) => buildModel(p.snapshot(), { now: NOW });

test('from a first message to the model: who sent each task, and the chat it was sent from', async () => {
  const fake = cindy({
    sessions: [
      chat('main-a', 'bot-a', 'canonical', '主对话'),
      chat('grp-a', 'bot-a', 'group', '群聊·阿杏 · 活动报名页改版'),
      chat('im-b', 'bot-b', 'channel', '订单答疑'),
      row('conv', { title: '整理需求' }),
      row('talk', { title: '读书笔记' }),
      ...project(['t-main', 't-grp', 't-im', 't-conv', 't-own', 't-task']),
    ],
    tasks: ['t-main', 't-grp', 't-im', 't-conv', 't-own', 't-task'].map((id) => task(id)),
    origins: {
      't-main': { kind: 'session', senderBotId: 'bot-a', senderSessionId: 'main-a' },
      't-grp': { kind: 'session', senderBotId: 'bot-a', senderSessionId: 'grp-a' },
      't-im': { kind: 'session', senderBotId: 'bot-b', senderSessionId: 'im-b' },
      't-conv': { kind: 'session', senderSessionId: 'conv' },
      't-task': { kind: 'session', senderSessionId: 't-own' },
      talk: { kind: 'session', senderBotId: 'bot-a', senderSessionId: 'grp-a' },
    },
    phases: { conv: 'running', talk: 'running' },
  });
  const p = await office(fake, { rounds: 4 });
  const m = model(p);
  const from = (id) => { const e = m.entities.get(id); return [e.sentBy, e.sentIn && [e.sentIn.id, e.sentIn.title, e.sentIn.group], e.delegatedById || null]; };
  assert.deepEqual(from('task:t-main'), ['companion:bot-a', null, 'bot-a'], 'the buddy\'s own conversation is no chat');
  assert.deepEqual(from('task:t-grp'), ['companion:bot-a', ['session:grp-a', '活动报名页改版', true], 'bot-a']);
  assert.deepEqual(from('task:t-im'), ['companion:bot-b', ['session:im-b', '订单答疑', false], 'bot-b']);
  assert.deepEqual(from('task:t-conv'), ['session:conv', null, null], 'a conversation of the owner\'s');
  assert.deepEqual(from('task:t-task'), ['task:t-own', null, null], 'a task');
  assert.deepEqual(from('task:t-own'), [null, null, null], 'the owner\'s own');
  assert.deepEqual(from('session:talk'), ['companion:bot-a', ['session:grp-a', '活动报名页改版', true], 'bot-a'], 'a conversation too');
  for (const e of m.entities.values()) assert.ok(e.sentBy !== undefined && e.sentIn !== undefined, `${e.id}: both there on everyone`);
  // The group is there without the permission to read groups, and has its work.
  const v = requirementView([], m.entities, validateGroups(p.snapshot().groups));
  assert.deepEqual(v.groups.map((g) => [g.name, g.colleagues]), [['活动报名页改版', 0]]);
  assert.deepEqual(v.members.get(v.groups[0].id), ['companion:bot-a', 'task:t-grp', 'session:talk']);
  // Nothing of the message but its origin goes on.
  assert.ok(!JSON.stringify(p.snapshot()).includes('正文不看'));
});

test('a first message that names no buddy: whose chat it is, the list says, as it is by now; one that says nothing goes by a buddy\'s own conversation only', async () => {
  const at = (id, over) => row(id, { workspaceKind: 'project', workingDir: '/p/app', ...over });
  const sessions = [
    chat('main-a', 'bot-a', 'canonical', '主对话'), chat('grp-a', 'bot-a', 'group', '群聊·阿杏 · 活动报名页改版'),
    at('from-main', { parentSessionId: 'main-a' }), at('beside-group', { parentSessionId: 'grp-a' }),
  ];
  const tasks = [task('from-main'), task('beside-group')];
  const origins = {};
  const p = await office(cindy({ sessions, tasks, origins }), { rounds: 2 });
  const from = (id) => { const e = model(p).entities.get(`task:${id}`); return [e.delegatedById || null, e.sentBy, e.sentIn && e.sentIn.id]; };
  assert.deepEqual(from('from-main'), ['bot-a', 'companion:bot-a', null]);
  assert.deepEqual(from('beside-group'), [null, null, null], 'next to a chat is not sent from it');
  // A chat and what was sent from it turn up in the same round; what is answered then stays.
  sessions.push(chat('im-b', 'bot-b', 'channel', '订单答疑'), at('fresh'));
  tasks.push(task('fresh'));
  origins.fresh = { kind: 'session', senderSessionId: 'im-b' };
  await p.pollTasks();
  await p.pollSessions();
  assert.deepEqual(from('fresh'), ['bot-b', 'companion:bot-b', 'session:im-b']);
});

test('kept as a hash like the task\'s own; there at once the next time, nothing asked again', async () => {
  const clock = { now: NOW };
  const parts = {
    sessions: [chat('grp-a', 'bot-a', 'group', '群聊·阿杏 · 活动报名页改版'), ...project(['t1', 't2'])],
    tasks: [task('t1'), task('t2')],
    origins: { t1: { kind: 'session', senderBotId: 'bot-a', senderSessionId: 'grp-a' } },
  };
  const first = await office(cindy(parts), { rounds: 3, kv: { xmas: true }, clock });
  await first.saveOrigins(true);
  const kept = first.stored();
  assert.equal(kept.xmas, true);
  assert.deepEqual(kept.origins.items[originKey('t1')].slice(2), [originKey('grp-a')]);
  assert.equal(kept.origins.items[originKey('t2')].length, 2, 'the owner\'s own: no conversation');
  for (const s of ['grp-a', '群聊', '活动']) assert.ok(!JSON.stringify(kept.origins).includes(s), `${s} is not kept`);
  const again = cindy(parts);
  const p = await office(again, { rounds: 3, kv: kept, clock });
  assert.deepEqual(again.asked(), []);
  assert.equal(model(p).entities.get('task:t1').sentIn.title, '活动报名页改版');
});

test('what an earlier version kept is looked up once more, after what is not known at all, within the budget; the tag stays meanwhile', async () => {
  const day = Math.floor(NOW / DAY);
  const ids = ['new1', 'old1', 'old2', 'old3', 'old4', 'old5'];
  const kv = { origins: { v: 1, buddies: ['bot-a'], items: Object.fromEntries(ids.slice(1).map((id) => [originKey(id), [1, day]])) } };
  const fake = cindy({
    sessions: [chat('grp-a', 'bot-a', 'group', '活动报名页改版'), ...project(ids)],
    // The one not known is the least recently active: the others come after it all the same.
    tasks: ids.map((id, i) => task(id, { status: 'done', lastActivityAt: id === 'new1' ? NOW - HOUR : NOW - (i + 1) * MIN })),
    origins: Object.fromEntries(ids.map((id) => [id, { kind: 'session', senderBotId: 'bot-a', senderSessionId: 'grp-a' }])),
  });
  const p = await office(fake, { rounds: 1, kv });
  const tags = () => { const m = model(p); return ids.map((id) => m.entities.get(`task:${id}`)).map((e) => [e.delegatedById || null, Boolean(e.sentIn)]); };
  assert.deepEqual(fake.asked(), []);
  assert.deepEqual(tags(), [[null, false], ...ids.slice(1).map(() => ['bot-a', false])], 'tagged at once, from where is not known yet');
  await p.pollSessions();
  assert.deepEqual(fake.asked(), ['new1', 'old1', 'old2', 'old3'], 'four a round');
  await p.pollSessions();
  await p.pollSessions();
  assert.deepEqual(fake.asked().slice(4), ['old4', 'old5'], 'each once');
  assert.deepEqual(tags(), ids.map(() => ['bot-a', true]));
  await p.saveOrigins(true);
  const back = new OriginStore();
  back.load(p.stored().origins, NOW);
  assert.ok(ids.every((id) => !back.sender(id).old && back.sender(id).key === originKey('grp-a')));
});

test('a second lookup that fails leaves the tag as it was, and is only given up for this run', async () => {
  const day = Math.floor(NOW / DAY);
  const clock = { now: NOW };
  const fake = cindy({ sessions: project(['old1']), tasks: [task('old1')], failing: new Set(['old1']) });
  const p = await office(fake, { rounds: 2, clock, kv: { origins: { v: 1, buddies: ['bot-a'], items: { [originKey('old1')]: [1, day] } } } });
  for (let i = 0; i < 5; i++) {
    clock.now += 6 * MIN;
    await p.pollSessions();
    assert.equal(p.tracker.originOf('old1'), 'bot-a');
  }
  assert.equal(fake.asked().length, 3, 'tried three times');
  p.tracker.store.touch(['old1'], clock.now + DAY);
  await p.saveOrigins(true);
  assert.deepEqual(p.stored().origins.items[originKey('old1')].slice(2), [0], 'kept as one still to be looked up');
});

/** Senders over these rows and records, with origins as they would have been looked up. */
function senders({ rows = [], tasks = [], records = [], origins = {} }) {
  const tracker = new SessionTracker();
  tracker.ingest(rows, { projectPaths: new Set(['/p/app']) }, NOW);
  for (const [id, [buddy, from]] of Object.entries(origins)) tracker.setOrigin(id, buddy, NOW, true, from);
  const history = { records: new Map(records.map(historyRecord).map((r) => [r.id, r])), recentAt: NOW };
  return Object.assign(new Senders({ tracker, projects: () => [{ tasks }], history, handed: new HandedWork(), now: () => NOW }), { tracker });
}

test('a sender is named from the latest lists, the projects or the whole session list; the title stays when it is archived', () => {
  const s = senders({
    rows: [chat('grp', 'bot-a', 'group', '群聊·阿杏 · 新名字'), chat('main', 'bot-a', 'canonical', '主对话')],
    tasks: [{ id: 'told', title: '项目里的任务' }],
    records: [chat('grp', 'bot-a', 'group', '群聊·阿杏 · 旧名字'), chat('old-im', 'bot-b', 'channel', '上个月的频道', { status: 'archived' }), row('gone', { title: '归档了的任务', status: 'archived' })],
    origins: { a: ['bot-a', 'grp'], b: ['bot-b', 'old-im'], c: [null, 'gone'], d: [null, 'told'], e: ['bot-a', 'main'], f: ['bot-a', 'nobody-knows'], g: [null, ''], h: [null, 'h'] },
  });
  assert.deepEqual(s.of('a'), { id: 'grp', title: '群聊·阿杏 · 新名字', chat: 'group', companionId: 'bot-a', pending: true });
  assert.deepEqual(s.of('b'), { id: 'old-im', title: '上个月的频道', chat: 'side', companionId: 'bot-b' });
  assert.deepEqual(s.of('c'), { id: 'gone', title: '归档了的任务', chat: '', companionId: '' });
  assert.deepEqual(s.of('d'), { id: 'told', title: '项目里的任务', chat: '', companionId: '' });
  for (const id of ['e', 'f', 'g', 'h', 'never']) assert.equal(s.of(id), null, id);
  // The sender left the office: the words stay, with nowhere to go to.
  const m = buildModel({ observedAt: NOW, projects: { state: 'ok', items: [{ path: '/p/app', name: 'app', tasks: [task('c', { sender: s.of('c') })] }] } }, { now: NOW });
  const e = m.entities.get('task:c');
  assert.deepEqual([e.sentBy, e.sentIn, e.sentFrom], [null, null, '归档了的任务']);
});

test('the groups the chats are named after where no message says which it is: of all the chats known, not only those on the floor; a deleted one is out', () => {
  const s = senders({
    rows: [chat('g1', 'bot-a', 'group', '群聊·阿杏 · 报名页'), chat('g9', 'bot-z', 'group', '群聊·小周 · 报名页', { status: 'deleted' }), chat('im', 'bot-b', 'channel', '报名页')],
    records: [chat('g2', 'bot-b', 'group', '报名页', { lastActivityAt: iso(NOW - 20 * DAY) }), chat('g9', 'bot-z', 'group', '群聊·小周 · 报名页')],
  });
  assert.deepEqual([s.groups(), s.unread(9)], [[], ['g1', 'g2']], 'not before one was read');
  for (const id of ['g1', 'g2']) s.noteRoom(id, [{ agentMeta: {} }]);
  assert.deepEqual(s.groups().map((g) => [g.name, g.bots, g.colleagues]), [['报名页', ['bot-a', 'bot-b'], 0]]);
});

test('which group each of the buddies\' conversations is in: a message of each is read, once, the latest first; what the title says counts only where none says it', () => {
  const s = senders({
    rows: [chat('g1', 'bot-a', 'group', '群聊·阿杏 · 集合时间'), chat('g2', 'bot-b', 'group', '群聊·小满 · 报名页', { lastActivityAt: iso(NOW - 3 * HOUR) }), chat('g3', 'bot-b', 'group', '旧的', { lastActivityAt: iso(NOW - 4 * HOUR) }), chat('im', 'bot-b', 'channel', '频道'), chat('main', 'bot-a', 'canonical', '主对话')],
    records: [chat('older', 'bot-b', 'group', '群聊·小满 · 上周', { lastActivityAt: iso(NOW - 8 * DAY) }), chat('ancient', 'bot-a', 'group', '群聊·阿杏 · 去年', { lastActivityAt: iso(NOW - 31 * DAY) })],
    origins: { sent: ['bot-a', 'g1'] },
  });
  assert.deepEqual([s.unread(2), s.unread(9), s.unread(0)], [['g1', 'g2'], ['g1', 'g2', 'g3', 'older'], []]);
  assert.deepEqual([s.groups(), s.roomOf('g1')], [[], undefined], 'none before it is known');
  // Cindy may have put a line of its own after what the group asked.
  s.noteRoom('g1', [chatRow(NOW, '[UI_ACTION_TRIGGER] Continue.'), inGroup(NOW - 9, '几点？', { room: 'room-1', name: '春游' })]);
  s.noteRoom('g2', [inGroup(NOW, '好了吗', { room: 'room-2', name: '报名页改版' })]);
  s.noteRoom('g3', [{ agentMeta: {} }]);
  const trip = { key: groupKey('room-1'), name: '春游' };
  assert.deepEqual([s.roomOf('g1'), s.roomOf('g3'), s.unread(9)], [trip, null, ['older']]);
  assert.deepEqual(s.groups().map((g) => [g.name, g.bots]).sort(), [['报名页改版', ['bot-b']], ['旧的', ['bot-b']], ['春游', ['bot-a']]].sort());
  assert.deepEqual(s.of('sent'), { id: 'g1', title: '群聊·阿杏 · 集合时间', chat: 'group', companionId: 'bot-a', group: trip }, 'what was sent from it names the group as well');
  assert.deepEqual([s.lanesOf('bot-b', groupKey('room-2')), s.lanesOf('bot-b', 'gother'), s.lanesOf('bot-a', groupKey('room-2'))], [['g2', 'g3'], ['g3'], []], 'one that does not say may be the one');
  // Renamed: as the latest message has it. One that is no word on it changes nothing.
  s.noteRoom('g1', [inGroup(NOW + 9, '改名了', { room: 'room-1', name: '秋游' })]);
  s.noteRoom('g1', [{ agentMeta: {} }]);
  assert.equal(s.roomOf('g1').name, '秋游');
});

test('of a great many conversations in group chats the latest are looked at, and only those', () => {
  const s = senders({ rows: Array.from({ length: ROOMS_MAX + 9 }, (_, i) => chat(`g${i}`, 'bot-a', 'group', `群聊·阿杏 · 话题 ${i}`, { lastActivityAt: iso(NOW - i * MIN) })) });
  const due = s.unread(ROOMS_MAX * 2);
  assert.deepEqual([due.length, due[0], due.at(-1)], [ROOMS_MAX, 'g0', `g${ROOMS_MAX - 1}`]);
});

test('…one where nothing was said yet is read once something is; one out of reach three times stays unresolved; another computer\'s are its own', () => {
  const rows = [chat('g1', 'bot-a', 'group', '群聊·阿杏 · 春游', { messageCount: 1 }), chat('far', 'bot-a', 'group', '群聊·阿杏 · 远处', { deviceId: 'mac-2' })];
  const s = senders({ rows });
  assert.deepEqual([s.unread(9), s.unread(9, true)], [['g1'], ['mac-2::far']]);
  s.noteRoom('g1', []);
  assert.deepEqual([s.unread(9), s.roomOf('g1')], [[], undefined]);
  s.tracker.ingest([{ ...rows[0], messageCount: 2 }], { projectPaths: new Set() }, NOW);
  s.renew();
  for (let i = 0; i < 2; i++) s.noteRoom('g1', null);
  assert.deepEqual([s.unread(9), s.groups()], [['g1'], []]);
  s.noteRoom('g1', null);
  assert.deepEqual([s.unread(9), s.groups().map((g) => g.name)], [[], []]);
});

test('a team\'s workers sit with their leads from the first; opened, one leads to the conversation of its lead, as the list or its first message names it: a task, a conversation, a buddy\'s for the team or their main one', async () => {
  const lead = (role, over) => ({ orcaRole: role, ...over });
  const at = (id, over) => row(id, { workspaceKind: 'project', workingDir: '/p/app', ...over });
  const sessions = [
    chat('team-a', 'bot-a', 'collab', '比价小组', lead('lead')),
    chat('main-b', 'bot-b', 'canonical', '主对话', lead('lead')),
    row('conv', { title: '调研', ...lead('lead') }),
    at('t-lead', lead('lead')),
    row('w-task', lead('worker')), row('w-conv', lead('worker')), row('w-buddy', lead('worker')), row('w-main', lead('worker')), row('w-lost', lead('worker')),
    row('w-done', lead('worker', { lastActivityAt: iso(NOW - 31 * MIN) })),
    row('w-named', lead('worker', { parentSessionId: 'team-a' })),
  ];
  const origins = {
    'w-task': { kind: 'orca', senderSessionId: 't-lead' },
    'w-conv': { kind: 'orca', senderSessionId: 'conv' },
    'w-buddy': { kind: 'orca', senderSessionId: 'team-a' },
    'w-main': { kind: 'orca', senderSessionId: 'main-b' },
    'w-lost': { kind: 'orca', senderSessionId: 'long-gone' },
    'w-done': { kind: 'orca', senderSessionId: 't-lead' },
  };
  const fake = cindy({ sessions, tasks: [task('t-lead')], origins, phases: { ...Object.fromEntries(sessions.map((s) => [s.id, 'running'])), 'w-done': 'finished' } });
  const p = await office(fake, { rounds: 1 });
  // As the first digests come in, nobody knows yet whom they work for.
  p.tracker.origins.clear();
  p.tracker.senders.clear();
  p.tracker.store.items.clear();
  fake.calls.length = 0;
  for (const s of sessions) p.tracker.setDigest(s.id, { phase: s.id === 'w-done' ? 'finished' : 'running' }, NOW);
  p.sessions = { state: 'ok', items: p.sessionItems() };
  const workers = ['w-task', 'w-conv', 'w-buddy', 'w-main', 'w-lost', 'w-named'];
  /** The area it is in, and whose conversation opens. */
  const of = (m, id) => { const e = m.entities.get(`session:${id}`); return e && [e.teamId, e.open.taskId || e.open.companionId || e.open.sessionId]; };
  let m = model(p);
  for (const id of workers) assert.deepEqual(of(m, id), ['orca', id === 'w-named' ? 'team-a' : id], `${id}: with the team at once`);
  assert.deepEqual(m.teams.find((t) => t.kind === 'orca').members.slice(0, 3).sort(), ['session:conv', 'session:team-a', 'task:t-lead'], 'the leads first');
  for (let i = 0; i < 4; i++) await p.pollSessions();
  m = model(p);
  assert.deepEqual(workers.map((id) => of(m, id)), ['t-lead', 'conv', 'team-a', 'bot-b', 'w-lost', 'team-a'].map((to) => ['orca', to]), 'one whose lead is not in the office by itself');
  assert.equal(m.entities.get('session:w-named').open.fallbackCompanionId, 'bot-a', 'a buddy\'s conversation, with the way to the buddy');
  assert.equal(of(m, 'w-done'), undefined, 'done for half an hour');
  assert.ok(![...m.entities.values()].some((e) => e.kind === 'worker'), 'on nobody\'s stool');
  assert.equal(m.entities.get('companion:bot-b').teamId, 'companion:bot-b', 'who leads from their main conversation stays at their desk');
  assert.deepEqual([m.entities.get('session:w-main').delegatedBy, m.entities.get('session:w-task').delegatedBy], ['小满', null], 'whose tag says whose worker that is');
  const asked = fake.asked().filter((id) => id.startsWith('w-'));
  assert.deepEqual([new Set(asked).size, asked.includes('w-named')], [asked.length, false], 'each once, and not where the list says it');
});

test('a conversation that leads a team is still who it was: sent by a buddy from a group chat it has their tag, and is among the group\'s work', async () => {
  const sessions = [chat('grp-a', 'bot-a', 'group', '群聊·阿杏 · 活动报名页改版'), row('talk', { orcaRole: 'lead', title: '核对名额' }), row('own', { orcaRole: 'lead', title: '自己开的' }), ...['talk', 'own'].map((lead) => row(`w-${lead}`, { orcaRole: 'worker', parentSessionId: lead }))];
  const p = await office(cindy({ sessions, origins: { talk: { kind: 'session', senderBotId: 'bot-a', senderSessionId: 'grp-a' } }, phases: Object.fromEntries(sessions.slice(1).map((s) => [s.id, 'running'])) }), { rounds: 3 });
  const m = model(p);
  const e = (id) => m.entities.get(`session:${id}`);
  assert.deepEqual([e('talk').teamId, e('talk').orcaRole, e('talk').delegatedBy, e('talk').sentBy, e('talk').sentIn.id], ['orca', 'lead', '阿杏', 'companion:bot-a', 'session:grp-a']);
  assert.deepEqual([e('own').teamId, e('own').delegatedBy, e('own').sentBy], ['orca', null, null]);
  const v = requirementView([], m.entities, validateGroups(p.snapshot().groups));
  assert.deepEqual(v.members.get(v.groups[0].id), ['companion:bot-a', 'session:talk']);
});

/** A worker the owner added to a project's task: the list names no lead, only its first message does, once the lead has written. */
const worker = (id, role, over = {}) => row(id, { orcaRole: 'worker', workspaceKind: 'project', workingDir: '/p/app', companion: null, messageCount: 0, title: `Worker · ${role} · ${id}`, ...over });
const LED = { kind: 'orca', senderSessionId: 't-lead', senderLabel: 'Lead' };
/** Who is where: [kind, the area, whose conversation opens]; undefined for whoever is not in the office. */
const at = (m, id) => { const e = m.entities.get(`session:${id}`); return e && [e.kind, e.teamId, e.open.taskId || e.open.sessionId]; };
const BY_ITSELF = (id) => ['session', 'orca', id];
const BY_LEAD = ['session', 'orca', 't-lead'];
const LEAD = { ...project(['t-lead'])[0], orcaRole: 'lead' };

test('two workers added to a project\'s task sit with it in the team\'s area, by what they do; before anything is said there that is no answer: once their first message is there they lead to that task', async () => {
  const [w1, w2] = [worker('w1', '前端'), worker('w2', '测试', { workingDir: '/p/app/.cindy-worktrees/w2' })];
  const silent = new Set(['w1', 'w2']);
  const fake = cindy({ sessions: [LEAD, w1, w2], tasks: [task('t-lead'), task('t-own')], origins: { w1: LED, w2: LED }, phases: { 't-lead': 'running', w1: 'running', w2: 'waiting-permission' }, silent });
  const clock = { now: NOW };
  const p = await office(fake, { rounds: 3, kv: {}, clock });
  const asked = () => fake.asked().filter((id) => id.startsWith('w'));
  assert.deepEqual(asked(), [], 'no message counted: nothing to ask for');
  let m = model(p);
  assert.deepEqual([at(m, 'w1'), at(m, 'w2')], [BY_ITSELF('w1'), BY_ITSELF('w2')]);
  assert.deepEqual(m.teams.filter((t) => t.kind !== 'companion').map((t) => [t.id, t.members]), [['orca', ['task:t-lead', 'session:w2', 'session:w1']], ['project:/p/app', ['task:t-own']]], 'the lead first, no longer at its project\'s desk');
  // Whatever folder it works in, a worktree that Cindy has as a project too, say.
  p.folders.learn('/p/app/.cindy-worktrees/w2', true);
  p.sessions = { state: 'ok', items: p.sessionItems() };
  assert.deepEqual(at(model(p), 'w2'), BY_ITSELF('w2'));
  // Counted, but not to be read yet: asked once, and not again before something more is said.
  w1.messageCount = w2.messageCount = 1;
  for (let i = 0; i < 3; i++) { clock.now += 10000; await p.pollSessions(); }
  assert.deepEqual(asked().sort(), ['w1', 'w2'], 'once each');
  for (const id of ['w1', 'w2']) {
    assert.equal(p.tracker.originKnown(id), false);
    assert.equal(p.tracker.originFails.has(id), false, 'no failure either');
    assert.equal(p.tracker.store.get(id).known, false, 'nor kept');
  }
  assert.deepEqual([at(model(p), 'w1'), at(model(p), 'w2')], [BY_ITSELF('w1'), BY_ITSELF('w2')]);
  silent.clear();
  w1.messageCount = w2.messageCount = 2;
  clock.now += 10000;
  await p.pollSessions();
  m = model(p);
  assert.deepEqual([at(m, 'w1'), at(m, 'w2')], [BY_LEAD, BY_LEAD]);
  assert.deepEqual(['w1', 'w2'].map((id) => m.entities.get(`session:${id}`).title), ['前端', '测试'], 'by what they do');
  const n = asked().length;
  for (let i = 0; i < 3; i++) await p.pollSessions();
  assert.equal(asked().length, n, 'known: never asked again');
  await p.saveOrigins(true);
  assert.equal(new OriginStore().load(p.stored().origins, NOW) >= 2, true);
  assert.equal(p.tracker.store.sender('w1').key, originKey('t-lead'), 'and kept');
});

test('the same for a project\'s task and a conversation with an empty history: not kept as nobody\'s, asked again once they have moved; one in no list after five minutes', async () => {
  const conv = row('conv', { messageCount: 0 });
  const [t1] = project(['t1']);
  const silent = new Set(['t1', 'conv', 't-far']);
  const by = { kind: 'session', senderBotId: 'bot-a', senderSessionId: '' };
  const fake = cindy({ sessions: [t1, conv], tasks: [task('t1'), task('t-far')], origins: { t1: by, conv: by, 't-far': by }, silent });
  const clock = { now: NOW };
  const p = await office(fake, { rounds: 2, kv: {}, clock });
  assert.deepEqual(fake.asked().sort(), ['t-far', 't1'], 'the conversation counts no message');
  assert.deepEqual(['t1', 'conv', 't-far'].map((id) => p.tracker.store.get(id).known), [false, false, false]);
  silent.clear();
  clock.now += 60000;
  await p.pollSessions();
  assert.equal(fake.asked().length, 2, 'nothing moved');
  conv.messageCount = 1;
  t1.lastActivityAt = iso(NOW + 50000);
  await p.pollSessions();
  assert.deepEqual(['t1', 'conv', 't-far'].map((id) => p.tracker.originOf(id)), ['bot-a', 'bot-a', null]);
  clock.now += 5 * MIN;
  await p.pollSessions();
  assert.equal(p.tracker.originOf('t-far'), 'bot-a');
});

test('a worker kept as sent by nobody is asked about once more in a run, within the budget; only a first message that names no lead settles it', async () => {
  const names = ['w1', 'w2', 'w3', 'w4', 'w5'];
  const kept = new OriginStore();
  for (const id of [...names, 't-old']) kept.set(id, null, NOW);
  const sessions = [LEAD, ...project(['t-old']), ...names.map((id) => worker(id, '前端', { messageCount: 4 }))];
  const origins = { w1: LED, w2: LED, w3: LED, w4: LED, w5: { kind: 'user' } };
  const fake = cindy({ sessions, tasks: [task('t-lead'), task('t-old')], origins, phases: Object.fromEntries(sessions.map((s) => [s.id, 'running'])) });
  const p = await office(fake, { rounds: 1, kv: { origins: kept.toJSON() } });
  assert.equal(fake.asked().length, 4, 'as many as there are in a round');
  for (let i = 0; i < 4; i++) await p.pollSessions();
  assert.deepEqual(fake.asked().slice().sort(), ['t-lead', ...names].sort(), 'each once; a task kept as nobody\'s stays so');
  const m = model(p);
  for (const id of names.slice(0, 4)) assert.deepEqual(at(m, id), BY_LEAD, id);
  assert.deepEqual(at(m, 'w5'), BY_ITSELF('w5'), 'nobody\'s after all');
  await p.saveOrigins(true);
  fake.calls.length = 0;
  const next = await office(fake, { rounds: 3, kv: p.stored() });
  assert.deepEqual(fake.asked(), ['w5'], 'put right for the next time');
  assert.deepEqual(at(model(next), 'w1'), BY_LEAD);
});

test('a worker whose lead is not in the office, or cannot be found out, is with the team all the same: while it is at work, waits or failed, and half an hour after', async () => {
  const gone = { kind: 'orca', senderSessionId: 'long-gone' };
  const phases = { busy: 'running', asks: 'waiting-answer', failed: 'errored', rest: 'finished', named: 'running', broken: 'running', still: 'finished', loose: 'running', 'by-chat': 'running', 't-lead': 'running' };
  const long = { lastActivityAt: iso(NOW - 3 * HOUR) };
  const sessions = [
    LEAD,
    ...['busy', 'asks', 'failed', 'broken', 'by-chat'].map((id) => worker(id, '前端', { messageCount: 3, ...long })),
    worker('rest', '前端', { messageCount: 3, lastActivityAt: iso(NOW - 30 * MIN) }), worker('still', '前端', { messageCount: 3, lastActivityAt: iso(NOW - 30 * MIN - 1) }),
    chat('gone-chat', 'bot-gone', 'collab', '没人的', { orcaRole: 'lead' }),
    worker('named', '前端', { messageCount: 3, parentSessionId: 'long-gone' }),
    row('loose', { orcaRole: 'worker', title: 'Worker · 调研' }),
  ];
  const fake = cindy({ sessions, tasks: [task('t-lead')], origins: { busy: gone, asks: gone, failed: gone, rest: gone, loose: gone, 'by-chat': { kind: 'orca', senderSessionId: 'gone-chat' } }, phases, failing: new Set(['broken', 'still']) });
  const p = await office(fake, { rounds: 4 });
  const m = model(p);
  for (const id of ['busy', 'asks', 'failed', 'broken', 'rest', 'named', 'loose']) assert.deepEqual(at(m, id), BY_ITSELF(id), id);
  assert.deepEqual(at(m, 'by-chat'), BY_ITSELF('gone-chat'), 'the conversation of a buddy who is gone is there while it lasts');
  assert.equal(at(m, 'still'), undefined, 'a moment longer: gone');
  assert.deepEqual(m.teams.filter((t) => t.kind !== 'companion').map((t) => [t.id, t.members.length]), [['orca', 10]], 'nobody at a desk of the project, nor with the conversations');
  assert.equal(m.entities.get('session:loose').title, '调研');
});

test('a worker by a lead that comes later in the list: by the lead all the same', () => {
  const w = { id: 'w', sessionId: 'w', kind: 'worker', role: 'worker', parentId: 'conv', project: '/p/app', phase: 'running', lastActivityAt: NOW };
  const conv = { id: 'conv', sessionId: 'conv', kind: 'dialogue', phase: 'running', lastActivityAt: NOW };
  const m = buildModel({ observedAt: NOW, sessions: { state: 'ok', items: [w, conv] } }, { now: NOW });
  const { kind, teamId, parentId } = m.entities.get('session:w');
  assert.deepEqual([kind, teamId, parentId], ['worker', 'standalone', 'session:conv']);
});

test('a conversation without a message that only the week\'s list has is there as before: nobody sent it', () => {
  const tracker = new SessionTracker();
  const ctx = { projectPaths: new Set(), discoveryReady: true };
  tracker.ingest([row('now')], ctx, NOW);
  tracker.standaloneKeepMs = 7 * DAY;
  tracker.ingestWide([row('empty', { messageCount: 0, lastActivityAt: iso(NOW - 3 * DAY) }), row('unasked', { lastActivityAt: iso(NOW - 3 * DAY) })], ctx, NOW);
  for (const id of ['empty', 'unasked']) tracker.setDigest(id, { phase: 'idle' }, NOW);
  assert.deepEqual(tracker.visibleItems(NOW).map((i) => i.id), ['empty'], 'one with messages waits until it was asked about');
});

test('a worker of a project where nobody else is, or all is quiet: the project is there for it', async () => {
  const quiet = task('t-quiet', { status: 'idle', lastActivityAt: NOW - 2 * DAY });
  const item = { id: 'w', sessionId: 'w', kind: 'worker', project: '/p/app', phase: 'running', title: '前端', lastActivityAt: NOW };
  const build = (tasks, opts) => buildModel({ observedAt: NOW, projects: { state: 'ok', items: [{ path: '/p/app', name: '小程序', tasks }] }, sessions: { state: 'ok', items: [item] } }, { now: NOW, ...opts });
  let m = build([]);
  assert.deepEqual(m.teams.map((t) => [t.id, t.title, t.members]), [['project:/p/app', '小程序', ['session:w']]]);
  m = build([quiet]);
  assert.deepEqual([m.teams[0].members, m.teams[0].quietOnly], [['session:w', 'task:t-quiet'], false], 'people before the empty desks');
  assert.equal(build([quiet], { hideQuiet: true }).hiddenTeams, 0, 'not hidden: someone is at work there');
  assert.equal(buildModel({ projects: { state: 'ok', items: [{ path: '/p/app', name: '小程序', tasks: [quiet] }] } }, { now: NOW, hideQuiet: true }).hiddenTeams, 1);
});

test('one desk for a worker that Cindy lists as a project\'s task as well, also when the project has no desk left for it', () => {
  const w = { id: 'w', sessionId: 'w', kind: 'worker', project: '/p', phase: 'running', lastActivityAt: NOW };
  const build = (tasks) => buildModel({ observedAt: NOW, projects: { state: 'ok', items: [{ path: '/p', name: 'p', tasks }] }, sessions: { state: 'ok', items: [w] } }, { now: NOW });
  assert.deepEqual([...build([task('w')]).entities.keys()], ['task:w']);
  // Thirteen at work, the worker the one longest without news: it is counted once.
  const many = Array.from({ length: 12 }, (_, i) => task(`t${i}`, { lastActivityAt: NOW - i * MIN }));
  let m = build([...many, task('w', { lastActivityAt: NOW - HOUR })]);
  assert.deepEqual([m.teams[0].members.length, m.teams[0].overflow, m.entities.has('session:w')], [12, 1, false]);
  // Not listed: whoever is needed least has no desk then, and of those the one longest without news.
  m = build(many);
  assert.deepEqual(['session:w', 'task:t10', 'task:t11'].map((id) => m.entities.has(id)), [true, true, false]);
  m = build([...many.slice(0, 11), task('asks', { status: 'awaiting', lastActivityAt: NOW - 3 * HOUR })]);
  assert.deepEqual(['session:w', 'task:asks', 'task:t10'].map((id) => m.entities.has(id)), [true, true, false]);
  // An empty desk goes before that of anybody who is there.
  const quiet = (id, days) => task(id, { status: 'done', lastActivityAt: NOW - days * DAY });
  m = build([...many.slice(0, 9), task('rests', { status: 'idle', lastActivityAt: NOW - HOUR }), quiet('q1', 2), quiet('q2', 3), quiet('q3', 4)]);
  assert.deepEqual([m.teams[0].members.length, m.teams[0].overflow], [12, 2]);
  assert.deepEqual(['session:w', 'task:rests', 'task:q1', 'task:q2', 'task:q3'].map((id) => m.entities.has(id)), [true, true, true, false, false]);
});

test('a team with more people than its area has desks: the leads keep theirs, then whoever needs the owner or is at work; the others are behind the "+N" of the area', async () => {
  const names = Array.from({ length: 14 }, (_, i) => `w${i}`);
  const phases = Object.fromEntries([...names.map((id, i) => [id, i < 2 ? 'finished' : 'running']), ['w9', 'waiting-answer'], ['t-lead', 'running'], ['conv', 'finished']]);
  const sessions = [LEAD, row('conv', { orcaRole: 'lead', title: '调研' }), ...names.map((id, i) => worker(id, `角色 ${id}`, { messageCount: 3, lastActivityAt: iso(NOW - (i + 1) * MIN) }))];
  const p = await office(cindy({ sessions, tasks: [task('t-lead')], origins: { ...Object.fromEntries(names.map((id) => [id, LED])), w5: { ...LED, senderSessionId: 'conv' } }, phases }), { rounds: 8 });
  const m = model(p);
  const team = m.teams.find((t) => t.kind === 'orca');
  assert.deepEqual([team.members.length, team.members.slice(0, 3)], [12, ['task:t-lead', 'session:conv', 'session:w9']]);
  assert.deepEqual(team.rest.map((e) => [e.id, e.title, e.open.taskId]), [['session:w0', '角色 w0', 't-lead'], ['session:w1', '角色 w1', 't-lead'], ['session:w12', '角色 w12', 't-lead'], ['session:w13', '角色 w13', 't-lead']]);
  // Everybody else has a desk, whatever the office looks like; a helper of the lead's still has a stool by it.
  for (const style of ['future', 'classic', 'rooms']) {
    const layout = buildLayout(m.teams, 60, new Map(), { style, me: true });
    assert.deepEqual([team.members.filter((id) => !layout.desks.has(id)).length, layout.desks.get('task:t-lead').stools.length > 0], [0, true], style);
  }
});

test('a worker is called by its role, else its label; a title somebody gave it stays', () => {
  assert.equal(workerName('Worker · 前端 · web-1'), '前端');
  assert.equal(workerName('Worker · 校对'), '校对', 'role and label the same');
  assert.equal(workerName('Worker ·  · web-1'), 'web-1');
  for (const own of ['修复登录', 'Worker', 'Worker · ', 'Workers · 一 · 二', '前端 · 样式', '']) assert.equal(workerName(own), own);
});

test('a worker that is a project\'s task has its desk there, not a stool as well', () => {
  const m = buildModel({
    observedAt: NOW,
    projects: { state: 'ok', items: [{ path: '/p', name: 'p', tasks: [task('lead'), task('w')] }] },
    sessions: { state: 'ok', items: [{ id: 'w', sessionId: 'w', kind: 'worker', role: 'worker', parentId: 'lead', phase: 'running', lastActivityAt: NOW }, { id: 'sub:lead:1', sessionId: 'lead', kind: 'specialist', role: 'worker', parentId: 'lead', phase: 'running', lastActivityAt: NOW }] },
  }, { now: NOW });
  assert.deepEqual([...m.entities.keys()].sort(), ['session:sub:lead:1', 'task:lead', 'task:w']);
});

test('sub-agents are looked for in a buddy\'s chats at work too, two parents a round; they sit by the buddy and know the chat', async () => {
  const call = (id) => [{ role: 'tool_use', toolUseId: `u-${id}`, createdAt: iso(NOW - 1000), content: { toolName: 'Agent', input: { description: `帮手 ${id}` } } }];
  const sessions = [
    chat('grp-a', 'bot-a', 'group', '群聊·阿杏 · 活动报名页改版'),
    chat('im-a', 'bot-a', 'channel', '订单答疑'),
    chat('th-b', 'bot-b', 'thread', '另起的话题'),
    chat('quiet', 'bot-b', 'group', '群聊·小满 · 活动报名页改版'),
    chat('orphan', 'bot-gone', 'group', '群聊·谁 · 别的群'),
  ];
  const fake = cindy({ sessions, phases: { 'grp-a': 'running', 'im-a': 'running', 'th-b': 'running', orphan: 'running' }, tools: Object.fromEntries(sessions.map((s) => [s.id, call(s.id)])) });
  const p = await office(fake, { rounds: 1 });
  const looked = () => fake.calls.filter(([n, a]) => n === 'get_chat_history' && a.roles[0] === 'tool_use').map(([, a]) => a.session_ids[0]);
  const before = looked().length;
  await p.pollSessions();
  assert.equal(looked().length - before, 2, 'within the budget there is');
  for (let i = 0; i < 3; i++) await p.pollSessions();
  assert.deepEqual([...new Set(looked())].sort(), ['grp-a', 'im-a', 'th-b'], 'neither a quiet chat nor one of nobody here');
  const helpers = [...model(p).entities.values()].filter((e) => e.kind === 'worker').map((e) => [e.title, e.parentId, e.helpsIn.id, e.helpsIn.title, e.helpsIn.group]).sort();
  assert.deepEqual(helpers, [
    ['帮手 grp-a', 'companion:bot-a', 'session:grp-a', '活动报名页改版', true],
    ['帮手 im-a', 'companion:bot-a', 'session:im-a', '订单答疑', false],
    ['帮手 th-b', 'companion:bot-b', 'session:th-b', '另起的话题', false],
  ]);
  // Its messages say which group that is: the details name the group, whatever the conversation is called.
  p.senders.noteRoom('grp-a', [inGroup(NOW, '帮忙看看', { room: 'room-1', name: '春游' })]);
  await p.pollSessions();
  const said = [...model(p).entities.values()].filter((e) => e.kind === 'worker').map((e) => helpsIn(e, makeT('zh-CN'), null));
  assert.ok(said.some((words) => words.includes('春游')) && !said.some((words) => words.includes('报名页')), said.join());
});

test('on another computer: ids in an origin are that computer\'s own, one is asked about at a time, and it stays with its computer', async () => {
  const far = [
    { ...chat('chat9', 'bot-a', 'group', '群聊·阿杏 · 远处的群') },
    row('conv9', { title: '远处的对话' }), row('sent9', { title: '派到远处的' }), row('made9', { title: '远处任务开的' }), row('w9', { orcaRole: 'worker', title: '远处的队员' }),
  ];
  const fake = cindy({
    sessions: [row('conv9', { title: '同名的本机会话' })],
    devices: { dev2: far },
    origins: {
      'dev2::sent9': { kind: 'session', senderBotId: 'bot-a', senderSessionId: 'chat9' },
      'dev2::made9': { kind: 'session', senderSessionId: 'conv9' },
      'dev2::w9': { kind: 'orca', senderSessionId: 'conv9' },
    },
    phases: { 'dev2::chat9': 'running', 'dev2::conv9': 'running', 'dev2::sent9': 'running', 'dev2::made9': 'running', 'dev2::w9': 'running', conv9: 'running' },
  });
  const clock = { now: NOW };
  const p = await office(fake, { rounds: 2, clock });
  fake.calls.length = 0;
  await p.pollRemote();
  assert.equal(fake.asked().length, 1, 'one a round');
  for (let i = 0; i < 8; i++) {
    clock.now += 16000;
    await p.pollRemote();
  }
  assert.equal(new Set(fake.asked()).size, fake.asked().length, 'each once');
  assert.ok(fake.asked().every((id) => id.startsWith('dev2::')));
  const m = model(p);
  const e = (id) => m.entities.get(`session:dev2::${id}`);
  assert.deepEqual([e('sent9').sentBy, e('sent9').sentIn, e('sent9').teamId], ['companion:bot-a', { id: 'session:dev2::chat9', title: '远处的群', group: true }, 'remote:dev2']);
  assert.equal(e('made9').sentBy, 'session:dev2::conv9', 'not this computer\'s conversation of the same id');
  assert.deepEqual([e('w9').teamId, e('w9').open.sessionId, e('w9').open.deviceId], ['orca', 'conv9', 'dev2'], 'a team\'s worker leads to that one as well');
});
