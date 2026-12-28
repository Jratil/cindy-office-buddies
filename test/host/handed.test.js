// Who gave a task what it is at (host/handed.js): a buddy in a chat, or a group chat's own Cindy, sends the next thing to a
// task that is there already. Which messages say so, when they are looked at, and what the office makes of it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LogicPage } from '../../src/logic.js';
import { HANDED_AGAIN_MS, HANDED_BUDGET, HANDED_KEEP_MS, HANDED_ROWS, HANDED_SINCE_MS, HandedWork, groupMessage, handedIn, messageSender } from '../../src/host/handed.js';
import { originFromHistory } from '../../src/host/sessions.js';
import { originKey } from '../../src/host/origins.js';
import { buildModel } from '../../src/office/model.js';
import { groupKey, validateGroups } from '../../src/requirements/groups.js';
import { requirementView } from '../../src/requirements/requirements.js';
import { ROOM_ROWS, ROOMS_SINCE_MS } from '../../src/host/senders.js';
import { inGroup as askedInGroup } from '../helpers/chatrows.js';

const NOW = Date.parse('2026-12-23T09:00:00Z');
const MIN = 60000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const iso = (ms) => new Date(ms).toISOString();
const tool = (obj) => ({ content: [{ type: 'text', text: JSON.stringify(obj) }] });

// ── The marks on messages ──
const said = (ago, meta) => ({ role: 'user', content: '正文不看', createdAt: iso(NOW - ago), ...(meta ? { agentMeta: meta } : {}) });
const owner = (ago) => said(ago, { uuid: 'u' });
const byBuddy = (ago, buddy, from, more = {}) => said(ago, { origin: { kind: 'session', senderBotId: buddy, senderSessionId: from, ...more } });
const byTask = (ago, from, more = {}) => said(ago, { origin: { kind: 'session', senderSessionId: from, ...more } });
const TRIP = { groupId: 'room-1', groupName: '春游', speakerId: 'm1', speakerName: '小周', messageId: 'x1' };
const inGroup = (ago, more = {}) => said(ago, { origin: { kind: 'session', senderSessionId: '', groupRequest: TRIP, ...more } });
const found = (...messages) => handedIn({ messages });

test('the latest work from a buddy or a group, whatever the owner wrote after it; not Cindy\'s own lines, reports or receipts', () => {
  assert.deepEqual(found(byBuddy(MIN, 'bot-a', 'grp-a'), owner(HOUR)), { companionId: 'bot-a', sessionId: 'grp-a', group: null, at: NOW - MIN, last: true });
  assert.deepEqual(found(owner(MIN), byBuddy(9 * MIN, 'bot-a', 'grp-a'), byBuddy(HOUR, 'bot-b', 'im-b')), { companionId: 'bot-a', sessionId: 'grp-a', group: null, at: NOW - 9 * MIN, last: false });
  assert.equal(found(byTask(MIN, 't9'), byBuddy(HOUR, 'bot-a', 'grp-a')).last, false, 'another task wrote since');
  assert.deepEqual(found(inGroup(MIN)), { companionId: null, sessionId: '', group: { key: groupKey('room-1'), name: '春游' }, at: NOW - MIN, last: true });
  // Nobody sees these, or they give nobody anything to do: looked past, and nobody has written since for them.
  const quiet = [said(1000, { autoResume: true }), said(1000, { silentInput: true, origin: { kind: 'session', senderBotId: 'bot-b', senderSessionId: 'x' } }),
    byTask(1000, 't9', { reportOutcome: 'done' }), byTask(1000, 't9', { dispatchReceipt: { status: 'done' } }), byBuddy(1000, 'bot-b', 'im-b', { pluginReply: { id: 'p' } })];
  for (const q of quiet) assert.deepEqual(found(q, byBuddy(MIN, 'bot-a', 'grp-a')), { companionId: 'bot-a', sessionId: 'grp-a', group: null, at: NOW - MIN, last: true });
  // Nothing sent: the owner, another task, a schedule, a message without a time, or no answer to speak of.
  const none = [[], [owner(MIN)], [byTask(MIN, 't9')], [said(MIN, { origin: { kind: 'scheduler', senderBotId: 'bot-a' } })], [{ ...byBuddy(MIN, 'bot-a', 'grp-a'), createdAt: 'x' }], [null, {}, { agentMeta: 7 }]];
  for (const list of none) assert.equal(found(...list), null);
  for (const odd of [null, undefined, {}, { messages: null }]) assert.equal(handedIn(odd), null);
});

test('the group a message names itself: a request in it, a thread of it, or the chat a buddy sent it from; no name, no group', () => {
  const group = { key: groupKey('room-1'), name: '春游' };
  const thread = messageSender(said(0, { origin: { kind: 'session', senderBotId: 'bot-a', groupThread: TRIP } }));
  assert.deepEqual(thread, { companionId: 'bot-a', sessionId: '', group });
  const lane = messageSender(said(0, { sourceGroup: { groupId: 'room-1', name: ' 春游\n' }, origin: { kind: 'session', senderBotId: 'bot-a', senderSessionId: 'grp-a' } }));
  assert.deepEqual(lane, { companionId: 'bot-a', sessionId: 'grp-a', group });
  for (const odd of [{ groupId: 'room-1' }, { groupId: 7, groupName: '春游' }, { groupId: '', groupName: '春游' }, { groupId: 'x'.repeat(201), groupName: '春游' }, { groupId: 'room-1', groupName: '\n' }, 'room-1', ['room-1']]) {
    assert.equal(messageSender(said(0, { origin: { kind: 'session', groupRequest: odd } })).group, null, JSON.stringify(odd));
    assert.equal(found(said(MIN, { origin: { kind: 'session', groupRequest: odd } })), null);
  }
  assert.ok(!JSON.stringify([thread, lane, found(inGroup(MIN))]).match(/room-1|小周|正文/), 'neither its id, nor who spoke, nor what was said');
  assert.deepEqual(originFromHistory({ messages: [inGroup(0)] }), { companionId: null, sessionId: '', group }, 'a first message too');
});

test('what a buddy is asked in a group chat, out of the words Cindy puts it in: the group, by its id, the message, its thread, who asks, and what is asked now', () => {
  const group = { key: groupKey('room-1'), name: '春游' };
  const asked = askedInGroup(NOW, '几点 <集合> & 在哪', { id: 'm-2', thread: 'm-1', before: [['m-1', '春游安排']] });
  assert.deepEqual(groupMessage(asked), { group, id: 'm-2', root: 'm-1', by: '小周', text: '几点 <集合> & 在哪' });
  assert.deepEqual(groupMessage(askedInGroup(NOW, '早', { before: [['m-0', '晚安']] })), { group, id: 'm-1', root: '', by: '小周', text: '早' });
  assert.equal(groupMessage(askedInGroup(NOW, '早', { name: 'R&D <&lt;组>' })).group.name, 'R&D <&lt;组>', 'a name as it is, for the buddy to find it by');
  assert.deepEqual(groupMessage({ ...asked, content: [{ type: 'text', text: asked.content }] }).id, 'm-2', 'in blocks as well');
  assert.equal(groupMessage({ ...asked, clientId: 'client-1' }).group, null, 'which group is nowhere else');
  // The same words from somebody who put them there, words that are something else, and none.
  for (const content of [`看看这段：${asked.content}`, asked.content.replace('currentRequest"', 'x"'), asked.content.replaceAll('{', '['), '[UI_ACTION_TRIGGER] Continue.', '几点集合', null]) assert.equal(groupMessage({ ...asked, content }), null, String(content).slice(0, 40));
  for (const odd of [null, undefined, 7, {}]) assert.equal(groupMessage(odd), null);
});

// ── When to look ──
const item = (id, over = {}) => ({ id, running: false, at: NOW - MIN, mark: 'a', ...over });
const due = (h, items, budget = 9, now = NOW) => h.due(items, budget, now).map((i) => i.id);

test('looked at first: what has just got to work, then what never was, the latest first, then what was said in since; a few a round', () => {
  const h = new HandedWork();
  const old = item('old', { at: NOW - HANDED_SINCE_MS - 1 });
  const items = [item('quiet', { at: NOW - HOUR }), item('fresh'), old, item('busy', { running: true, at: NOW - 2 * DAY })];
  assert.deepEqual(due(h, items), ['busy', 'fresh', 'quiet'], 'at work however long ago it was spoken to; the rest within a day');
  assert.deepEqual(due(h, items, 2), ['busy', 'fresh']);
  for (const i of items) h.note(i, null, NOW);
  assert.deepEqual(due(h, items, 9, NOW + DAY / 4), [], 'nothing said: not again');
  // Said something in: once a minute at most, the one looked at longest ago first.
  h.note(items[0], null, NOW - 5 * MIN);
  const moved = items.map((i) => ({ ...i, at: NOW, mark: 'b' }));
  assert.deepEqual(due(h, moved, 9, NOW + HANDED_AGAIN_MS - 1), ['quiet']);
  assert.deepEqual(due(h, moved, 9, NOW + HANDED_AGAIN_MS), ['quiet', 'fresh', 'old', 'busy']);
  // Got to work again: at once, before the others. One that has been at work all along waits its minute.
  assert.deepEqual(due(h, [{ ...moved[1], running: true }, moved[3]], 9, NOW + 1000), ['fresh']);
  h.note({ ...moved[1], running: true }, null, NOW + 1000);
  assert.deepEqual(due(h, [{ ...moved[1], running: true, mark: 'c' }], 9, NOW + 2000), []);
  assert.deepEqual(due(h, [{ ...moved[1], mark: 'd' }], 9, NOW + 3000), [], 'done');
  assert.deepEqual(due(h, [{ ...moved[1], running: true, mark: 'e' }], 9, NOW + 4000), ['fresh'], 'and at work once more');
});

test('work given counts a day as the latest word, six hours once somebody else wrote; a failed look keeps what is known and is tried again', () => {
  const h = new HandedWork();
  const at = NOW - HOUR;
  h.note(item('t'), { companionId: 'bot-a', sessionId: 'grp-a', group: null, at, last: true }, NOW);
  assert.equal(h.of('t', at + HANDED_SINCE_MS).companionId, 'bot-a');
  assert.equal(h.of('t', at + HANDED_SINCE_MS + 1), null);
  h.note(item('t'), { companionId: 'bot-a', sessionId: 'grp-a', group: null, at, last: false }, NOW);
  assert.equal(h.of('t', at + HANDED_KEEP_MS).companionId, 'bot-a');
  assert.equal(h.of('t', at + HANDED_KEEP_MS + 1), null);
  h.note(item('t', { mark: 'b' }), undefined, NOW + MIN);
  assert.equal(h.of('t', NOW).companionId, 'bot-a');
  assert.deepEqual(due(h, [item('t', { mark: 'b' })], 9, NOW + MIN + HANDED_AGAIN_MS - 1), []);
  assert.deepEqual(due(h, [item('t', { mark: 'b' })], 9, NOW + MIN + HANDED_AGAIN_MS), ['t'], 'though nothing was said since');
  h.note(item('new'), undefined, NOW);
  assert.equal(h.of('new', NOW), null);
  h.keep(new Set(['new']));
  assert.equal(h.of('t', NOW), null, 'gone from the office');
  assert.equal(h.of('never', NOW), null);
});

// ── The office ──
const row = (id, over = {}) => ({ id, status: 'active', workspaceKind: 'dialogue', source: 'desktop', messageCount: 3, createdAt: iso(NOW - 3 * HOUR), lastActivityAt: iso(NOW - 5 * MIN), title: `会话 ${id}`, ...over });
const chat = (id, buddy, role, title) => row(id, { companion: { id: buddy, role }, title });
const at = (id, over = {}) => row(id, { workspaceKind: 'project', workingDir: '/p/app', ...over });
const task = (id, over = {}) => ({ id, title: `任务 ${id}`, status: 'running', lastActivityAt: NOW - MIN, ...over });

/**
 * The logic page over a Cindy with two buddies and one project; `messages`: session id → its user messages, the latest first. In a
 * buddy's conversation in a group there is one that says which group that is: the one it is named after.
 */
function office({ sessions, tasks = [], messages = {}, phases = {}, kv = null }) {
  const calls = [];
  const clock = { now: NOW };
  const failing = new Set();
  const buddy = (id, name) => ({ id, name, home: { isSelf: true, online: true, deviceName: 'Mac' }, status: 'idle', activity: { phase: 'idle' }, interactions: [], lastReplyAt: 0 });
  const host = {
    companions: { list: async () => ({ companions: [buddy('bot-a', '阿杏'), buddy('bot-b', '小满')], observedAt: clock.now }) },
    observe: { projectTasks: async ({ project }) => { if (project !== '/p/app') throw Object.assign(new Error('x'), { code: 'TARGET_UNAVAILABLE' }); return { tasks }; } },
    host: {
      call: async (server, name, args) => {
        calls.push([name, args]);
        if (name === 'list_history_devices') return tool({ ok: true, devices: [] });
        if (name === 'list_sessions') return tool({ ok: true, sessions, hasMore: false });
        if (name === 'get_task_digest') return tool({ ok: true, phase: phases[args.session_id] || 'finished', elapsed_minutes: 1, idle_minutes: 1 });
        if (name === 'get_chat_history' && args.roles[0] === 'user') {
          const id = args.session_ids[0];
          if (failing.has(id)) return tool({ ok: false, errorCode: 'TIMEOUT' });
          const { title = '' } = sessions.find((s) => s.id === id && s.companion && s.companion.role === 'group') || {};
          const name = title.split(' · ').pop();
          const list = (messages[id] || (name ? [askedInGroup(NOW - HOUR, '看一下', { room: name === '春游' ? 'room-1' : `room-${name}`, name })] : [])).filter((m) => !args.from || m.createdAt >= args.from);
          return tool({ ok: true, messages: (args.order === 'asc' ? list.slice().reverse() : list).slice(0, args.limit) });
        }
        if (name === 'get_chat_history') return tool({ ok: true, messages: [] });
        return tool({ ok: false, errorCode: 'NOT_FOUND' });
      },
    },
    onHostMessage: () => {},
  };
  let stored = kv;
  const fetch = kv && (async (url, init = {}) => {
    if (init.method === 'PUT') stored = JSON.parse(init.body);
    return { ok: true, status: 200, json: async () => structuredClone(stored) };
  });
  const p = new LogicPage(host, { postMessage: () => {} }, { now: () => clock.now, setTimeout: () => 0, clearTimeout: () => {}, fetch, locks: null });
  p.running = true;
  p.groupChats.avail = false;
  const poll = async (rounds = 1) => { for (let i = 0; i < rounds; i++) { await p.pollTasks(); await p.pollSessions(); } };
  const start = async () => { await p.loadOrigins(); await p.refreshCompanions(); await p.pollSessions(true); await poll(3); };
  const person = (id) => buildModel(p.snapshot(), { now: clock.now }).entities.get(id);
  const from = (id) => { const e = person(id); return [e.sentBy, e.sentIn && e.sentIn.title, e.delegatedBy || null]; };
  const looks = () => calls.filter(([n, a]) => n === 'get_chat_history' && a.roles[0] === 'user' && a.order === 'desc' && a.limit !== ROOM_ROWS).map(([, a]) => a);
  const groups = () => {
    const snap = p.snapshot();
    const v = requirementView([], buildModel(snap, { now: clock.now }).entities, validateGroups(snap.groups), clock.now);
    return Object.fromEntries(v.groups.map((g) => [g.name, v.members.get(g.id)]));
  };
  return { p, clock, failing, calls, poll, start, person, from, looks, groups, stored: () => stored };
}

const CHATS = [chat('main-a', 'bot-a', 'canonical', '主对话'), chat('grp-a', 'bot-a', 'group', '群聊·阿杏 · 活动报名页改版'), chat('im-b', 'bot-b', 'channel', '订单答疑')];

test('a buddy in a group chat gives work to a task of the owner\'s: it is in the group, tagged, and goes back to its own after a while', async () => {
  const messages = { own: [owner(2 * HOUR)] };
  const sessions = [...CHATS, at('own')];
  const tasks = [task('own')];
  const o = office({ sessions, tasks, messages });
  await o.start();
  assert.deepEqual(o.from('task:own'), [null, null, null]);
  assert.deepEqual(o.groups(), { 活动报名页改版: ['companion:bot-a'] });
  // The next thing comes from the group.
  o.clock.now += 5 * MIN;
  const given = byBuddy(-5 * MIN, 'bot-a', 'grp-a');
  messages.own.unshift(given);
  sessions[3] = at('own', { messageCount: 4, lastActivityAt: iso(o.clock.now) });
  await o.poll();
  assert.deepEqual(o.from('task:own'), ['companion:bot-a', '活动报名页改版', '阿杏']);
  assert.equal(o.person('task:own').handedAt, Date.parse(given.createdAt));
  assert.deepEqual(o.groups(), { 活动报名页改版: ['companion:bot-a', 'task:own'] });
  // The owner goes on writing there: still the group's, for six hours.
  messages.own.unshift(owner(-6 * MIN), owner(-6 * MIN));
  sessions[3] = at('own', { messageCount: 7, lastActivityAt: iso(o.clock.now + MIN) });
  o.clock.now += 2 * MIN;
  await o.poll();
  assert.deepEqual(o.from('task:own'), ['companion:bot-a', '活动报名页改版', '阿杏']);
  o.clock.now = Date.parse(given.createdAt) + HANDED_KEEP_MS + 1;
  tasks[0] = task('own', { lastActivityAt: o.clock.now - MIN });
  await o.p.pollTasks();
  assert.deepEqual(o.from('task:own'), [null, null, null]);
  assert.equal(o.person('task:own').handedAt, 0);
  assert.ok(!JSON.stringify(o.p.snapshot()).includes('正文不看'));
});

test('what is asked: the latest user messages of the last day, a few of this computer\'s tasks and conversations a round', async () => {
  const ids = ['t1', 't2', 't3', 't4', 't5'];
  const team = row('worker', { orcaRole: 'worker' }); // its lead writes to it all the time
  const o = office({ sessions: [...CHATS, ...ids.map((id) => at(id)), row('talk'), team, at('week', { lastActivityAt: iso(NOW - 3 * DAY) })], tasks: [...ids.map((id) => task(id)), task('week', { status: 'done', lastActivityAt: NOW - 3 * DAY })], phases: { talk: 'running', worker: 'running' } });
  await o.p.refreshCompanions();
  await o.p.pollSessions(true);
  await o.p.pollTasks();
  const before = o.looks().length;
  await o.p.pollSessions();
  assert.equal(o.looks().length - before, HANDED_BUDGET);
  await o.poll(4);
  assert.deepEqual(o.looks().map((a) => a.session_ids[0]).sort(), [...ids, 'talk'].sort(), 'each once; neither the buddies\' own chats nor what was quiet for days');
  for (const a of o.looks()) assert.deepEqual({ ...a, session_ids: 0 }, { session_ids: 0, roles: ['user'], from: iso(NOW - HANDED_SINCE_MS), order: 'desc', limit: HANDED_ROWS, include_rewound: false, include_full_history: false });
  // One that cannot be read is asked again a minute later, and holds nobody up.
  o.failing.add('t1');
  const looks = o.looks().length;
  o.p.tracker.rows.get('t1').mc = 99;
  o.clock.now += HANDED_AGAIN_MS;
  await o.p.readHandedWork();
  await o.p.readHandedWork();
  assert.equal(o.looks().length, looks + 1);
  o.clock.now += HANDED_AGAIN_MS;
  await o.p.readHandedWork();
  assert.equal(o.looks().length, looks + 2);
});

test('a buddy\'s own conversation gives work: only the buddy is named; who gave it last stands for who opened it, also at a shared desk and in a team', async () => {
  const messages = {
    opened: [byBuddy(MIN, 'bot-b', 'main-b'), byBuddy(HOUR, 'bot-a', 'grp-a')],
    talk: [byBuddy(MIN, 'bot-b', 'im-b'), byBuddy(HOUR, 'bot-a', 'grp-a')],
    lone: [byBuddy(MIN, 'bot-b', 'im-b'), owner(HOUR)],
    lead: [byBuddy(MIN, 'bot-b', 'im-b'), byBuddy(HOUR, 'bot-a', 'grp-a')],
    self: [byBuddy(MIN, 'bot-a', 'self'), owner(HOUR)],
  };
  const o = office({ sessions: [...CHATS, chat('main-b', 'bot-b', 'canonical', '主对话'), at('opened'), at('self'), row('talk'), row('lone'), row('lead', { orcaRole: 'lead' }), row('hand', { orcaRole: 'worker', parentSessionId: 'lead' })], tasks: [task('opened'), task('self')], messages, phases: { talk: 'running', lone: 'running', lead: 'running', hand: 'running' } });
  await o.start();
  await o.poll(3);
  assert.deepEqual(o.from('task:opened'), ['companion:bot-b', null, '小满'], 'no longer the one who opened it, nor their group');
  assert.deepEqual(o.from('task:self'), ['companion:bot-a', null, '阿杏'], 'its own chat is no place to come from');
  // Conversations stay where they sit, whoever opened them: at the shared desks, or with their team.
  for (const [id, area] of [['talk', 'standalone'], ['lone', 'standalone'], ['lead', 'orca']]) assert.deepEqual([o.person(`session:${id}`).teamId, o.from(`session:${id}`)], [area, ['companion:bot-b', '订单答疑', '小满']], id);
});

test('work the group\'s own Cindy does: the task is in the group, with no buddy in it, by the name Cindy gives; later requests too', async () => {
  const messages = {
    asked: [owner(MIN), inGroup(3 * DAY)],
    later: [inGroup(2 * MIN), owner(HOUR)],
    of: [said(HOUR, { sourceGroup: { groupId: 'room-1', name: '春游' }, origin: { kind: 'session', senderSessionId: 'asked' } })],
  };
  const parts = { sessions: [at('asked'), at('later'), at('of')], tasks: [task('asked'), task('later'), task('of')], messages, kv: {} };
  const o = office(parts);
  await o.start();
  assert.deepEqual(o.groups(), { 春游: ['task:asked', 'task:later', 'task:of'] });
  assert.deepEqual(o.p.snapshot().groups.items, [{ key: groupKey('room-1'), name: '春游', bots: [], colleagues: 0, asked: true }]);
  assert.deepEqual(o.from('task:asked'), [null, '春游', null]);
  assert.deepEqual(o.from('task:of'), ['task:asked', '春游', null], 'a task that one sent on, in the same group');
  assert.ok(o.person('task:later').handedAt && !o.person('task:asked').handedAt);
  // Nothing of it is stored: who sent it is looked up anew the next time, and the name is there again.
  await o.p.saveOrigins(true);
  assert.ok(!JSON.stringify(o.stored()).match(/春游|room-1/));
  assert.equal(o.stored().origins.items[originKey('asked')], undefined);
  const again = office({ ...parts, kv: o.stored() });
  await again.start();
  assert.deepEqual(again.groups(), { 春游: ['task:asked', 'task:later', 'task:of'] });
  // A buddy has a chat in a group of that name: the same group, not a second one.
  const both = office({ ...parts, sessions: [...parts.sessions, chat('grp-b', 'bot-b', 'group', '群聊·小满 · 春游')] });
  await both.start();
  assert.deepEqual(both.groups(), { 春游: ['companion:bot-b', 'task:asked', 'task:later', 'task:of'] });
});

test('the group chats are read for a buddy whose conversation in one has left the floor too, and for work on the floor: not once both are gone', async () => {
  const messages = { own: [byBuddy(MIN, 'bot-a', 'grp-a')] };
  const sessions = [chat('grp-a', 'bot-a', 'group', '群聊·阿杏 · 春游'), at('own')];
  sessions[0].lastActivityAt = iso(NOW - 20 * HOUR); // its chat has left the floor
  const o = office({ sessions, tasks: [task('own')], messages });
  const lanes = [];
  o.p.groupChats.tick = async (l) => lanes.push([...l]);
  await o.start();
  o.p.snapshot();
  await o.p.readGroups();
  assert.deepEqual(lanes.pop(), ['bot-a']);
  assert.deepEqual(o.groups(), { 春游: ['companion:bot-a', 'task:own'] });
  messages.own = [owner(MIN)];
  o.p.handed.looks.clear();
  o.p.tracker.setOrigin('own', null, NOW);
  await o.poll();
  o.p.snapshot();
  await o.p.readGroups();
  assert.deepEqual(lanes.pop(), ['bot-a'], 'a requirement can still be handed out there');
  o.clock.now += ROOMS_SINCE_MS;
  o.p.snapshot();
  await o.p.readGroups();
  assert.deepEqual(lanes.pop(), []);
});

test('opening requests identify one thread across buddies after timers and reports have buried the request', async () => {
  const lane = (id, bot, title) => chat(id, bot, 'group', '群聊·伙伴 · ' + title);
  const history = (thread, room = 'work') => [
    said(MIN, { origin: { kind: 'scheduler' } }), byTask(2 * MIN, 'abc', { dispatchReceipt: {} }),
    byTask(3 * MIN, 'xyz', { reportOutcome: 'done' }),
    askedInGroup(NOW - HOUR, 'private text', { room, name: '活动组', thread }),
  ];
  const o = office({
    sessions: [lane('l1', 'bot-a', '节目和安排'), lane('l2', 'bot-b', '晚会流程'), lane('l3', 'bot-a', '晚会流程')],
    messages: { l1: history('root-one'), l2: history('root-one'), l3: history('root-two') },
  });
  await o.start();
  const [a, b, c] = ['l1','l2','l3'].map(id => o.p.senders.roomOf(id));
  assert.equal(a.key, groupKey('work'));
  assert.ok(a.thread && a.thread === b.thread && a.thread !== c.thread);
  assert.equal(o.p.senders.groups().length, 1);
  assert.doesNotMatch(JSON.stringify([a,b,c]), /root-one|root-two|private text/);
  const source = messageSender(inGroup(MIN, { groupRequest: { ...TRIP, groupId:'work', threadRootId:'root-one' } }));
  assert.equal(source.group.thread, a.thread);
});
