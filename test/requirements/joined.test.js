// Which conversations go into a requirement by themselves (src/requirements/joined.js): each rule with one that goes in and one that does
// not, and all that stays where it is.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Joined, aboutReq } from '../../src/requirements/joined.js';
import { reqMemberKey, validateRequirements, applyReqOp } from '../../src/requirements/requirements.js';
import { relayMessage, reqMark, reqMessage } from '../../src/requirements/message.js';
import { byGroup, byOwner, byPlugin, bySession, inGroup, row } from '../helpers/chatrows.js';

const MIN = 60000;
const NOW = Date.parse('2026-12-24T09:00:00Z');
const at = (min) => NOW + min * MIN;
const iso = (ms) => new Date(ms).toISOString();
const A = 'aaaa1111';
const B = 'bbbb2222';
const mark = (id) => reqMessage({ id, name: '订单导出', text: '按日期筛选。' });

/**
 * Two requirements made an hour before NOW, `reqs` over their fields; `sends`: what was handed out of each; `rows`: the messages of a
 * conversation. Everything named in `items` can go in one.
 */
function setup({ reqs = {}, sends = {}, rows = {}, items = [] } = {}) {
  const s = { rows, list: validateRequirements([A, B].map((id) => ({ id, name: id, color: 'teal', members: [], createdAt: at(-60), ...reqs[id] }))), looks: [], writes: 0 };
  s.info = new Map(Object.entries(sends).map(([id, list]) => [id, { sends: list }]));
  s.joined = new Joined({
    history: async ({ session_ids: [id], from, to, limit }) => {
      s.looks.push(id);
      if (s.deaf) throw new Error('TIMEOUT');
      return { messages: (s.rows[id] || []).filter((m) => m.createdAt >= from && m.createdAt < to).sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1)).slice(0, limit) };
    },
    change: async (...ops) => {
      if (s.full) throw new Error('KV_WRITE_500');
      s.writes++;
      s.list = ops.reduce(applyReqOp, s.list);
    },
  });
  s.items = new Map(items.map((id) => [id, `task:${id}`]));
  s.settle = (budget = 9, now = at(30)) => s.joined.settle(s.items, s.list, s.info, budget, now);
  s.in = (id) => s.list.find((q) => q.id === id).members.map((k) => [...s.items].find(([, name]) => reqMemberKey(name) === k)?.[0] || k);
  return s;
}
const key = (name) => reqMemberKey(name);
/** One handed to 阿杏, in her conversation with the owner, or in the group. */
const toBuddy = (min, over = {}) => ({ key: 'k', kind: 'buddy', companionId: 'bot-a', at: at(min), sessionId: 'main-a', ...over });
const inTrip = (min, over = {}) => ({ key: 'k', kind: 'group', companionId: 'bot-a', group: { key: 'g1', name: '春游' }, at: at(min), sessionId: 'lane-a', messageId: 'm-5', ...over });

test('its number: in the first message of a conversation, or in what another one gave it to do later; a report, or the owner naming another number, is nothing', async () => {
  const s = setup({ items: ['new', 'later', 'told', 'plain'] });
  s.joined.first('new', bySession(at(1), `去做筛选\n${reqMark(A)}`, 'x9', 'bot-z'), 'x9');
  s.joined.first('plain', bySession(at(1), '去做筛选', 'x9', 'bot-z'), 'x9');
  s.joined.later('later', [byOwner(at(5), '好'), bySession(at(4), `再做一件\n${reqMark(B)}`, 'x9'), byOwner(at(2), '先看看')]);
  s.joined.later('told', [bySession(at(4), `做完了。${reqMark(B)}`, 'x9', '', { reportOutcome: 'done' }), byPlugin(at(3), mark(B))]);
  assert.equal(await s.settle(), 0);
  assert.deepEqual([s.in(A), s.in(B)], [['new'], ['later']]);
  // By the owner's own hand as well: the line is there to be taken along.
  s.items.set('own', 'session:own');
  s.joined.first('own', byOwner(at(6), `接着做 ${reqMark(A, 'en')}`), '');
  await s.settle();
  assert.deepEqual(s.in(A), ['new', 'own']);
});

test('a buddy\'s conversation in a group: the one for the thread below the message that was posted; not the one all of the group goes on in', async () => {
  const s = setup({ sends: { [A]: [inTrip(0)] }, items: ['lane-a', 'thread', 'other'] });
  s.joined.lane('lane-a', [inGroup(at(1), `@阿杏 ${mark(A)}`, { id: 'm-5' })]);
  s.joined.lane('thread', [inGroup(at(3), '列宽也调一下', { id: 'm-8', thread: 'm-5', before: [['m-5', mark(A)]] })]);
  s.joined.lane('other', [inGroup(at(3), '几点集合', { id: 'm-9', thread: 'm-2', before: [['m-2', '春游安排']] })]);
  await s.settle();
  assert.deepEqual([s.in(A), s.in(B)], [['thread'], []]);
  // Where every message is a topic of its own, that is the conversation the message itself is in.
  const topics = setup({ sends: { [A]: [inTrip(0)] }, items: ['lane-a'] });
  topics.joined.lane('lane-a', [inGroup(at(1), mark(A), { id: 'm-5', thread: 'm-5' })]);
  await topics.settle();
  assert.deepEqual(topics.in(A), ['lane-a']);
});

test('opened from the conversation it was put in, before the owner said something else there; what others report in between ends nothing', async () => {
  const rows = { 'main-a': [
    byOwner(at(-5), '早'), byPlugin(at(0), mark(A), '怎么交付'),
    bySession(at(4), '子任务做完了', 't9', '', { reportOutcome: 'done' }), row(at(5), '[UI_ACTION_TRIGGER] Continue.'), row(at(6), '定时提醒', { origin: { kind: 'scheduler' } }), byPlugin(at(7), '别的插件说的', '', 'another'),
    byOwner(at(10), '帮我订个会议室'),
  ] };
  const s = setup({ sends: { [A]: [toBuddy(0)] }, rows, items: ['before', 'soon', 'mid', 'after', 'stranger'] });
  for (const [id, min, from] of [['before', -1, 'main-a'], ['soon', 1, 'main-a'], ['mid', 8, 'main-a'], ['after', 11, 'main-a'], ['stranger', 2, 'main-b']]) s.joined.first(id, bySession(at(min), '去做', from, 'bot-a'), from);
  assert.equal(await s.settle(), 3, 'one look for each that may be, none for the others');
  assert.deepEqual([s.in(A), s.in(B)], [['soon', 'mid'], []]);
  assert.deepEqual(await s.settle(), 0, 'each looked into once');
});

test('two handed to the same buddy one after the other: each has what was opened for it', async () => {
  const rows = { 'main-a': [byPlugin(at(0), mark(A)), byPlugin(at(10), mark(B))] };
  const s = setup({ sends: { [A]: [toBuddy(0)], [B]: [toBuddy(10)] }, rows, items: ['one', 'two'] });
  s.joined.first('two', bySession(at(12), '做二', 'main-a', 'bot-a'), 'main-a');
  s.joined.first('one', bySession(at(2), '做一', 'main-a', 'bot-a'), 'main-a');
  await s.settle();
  assert.deepEqual([s.in(A), s.in(B)], [['one'], ['two']]);
});

test('opened from the buddy\'s conversation in the group while they were at it: not once somebody asked for something else there, though that quotes the number', async () => {
  const rows = { 'lane-a': [inGroup(at(1), mark(A), { id: 'm-5' }), inGroup(at(6), '再看看天气', { id: 'm-6', before: [['m-5', mark(A)]], guest: true })] };
  const s = setup({ sends: { [A]: [inTrip(0)] }, rows, items: ['work', 'weather'] });
  s.joined.first('work', bySession(at(3), '改列表页', 'lane-a', 'bot-a'), 'lane-a');
  s.joined.first('weather', bySession(at(7), '查天气', 'lane-a', 'bot-a'), 'lane-a');
  await s.settle();
  assert.deepEqual(s.in(A), ['work']);
});

test('opened from a conversation of the requirement, and from that one in turn; not what was opened before the requirement was made', async () => {
  const s = setup({ reqs: { [A]: { members: [key('task:lead')], createdAt: at(0) } }, items: ['old', 'child', 'grandchild', 'lead'] });
  s.joined.first('grandchild', bySession(at(5), '再拆一件', 'child'), 'child');
  s.joined.first('old', bySession(at(-3), '早就开的', 'lead'), 'lead');
  s.joined.first('child', bySession(at(2), '拆一件', 'lead'), 'lead');
  assert.equal(await s.settle(), 0);
  assert.deepEqual(s.in(A), ['lead', 'child', 'grandchild']);
  // By when it was opened, not by when its first message came: a folder may have been made for it first.
  const slow = setup({ reqs: { [A]: { members: [key('session:lead')], createdAt: at(0) } }, items: ['lead', 'slow'] });
  slow.joined.first('slow', bySession(at(2), '拆一件', 'lead'), 'lead', at(-1));
  await slow.settle();
  assert.equal(slow.in(A).includes('slow'), false);
});

test('what the group\'s own Cindy is given: by the message it came from, or the thread below that one; its words quote others', async () => {
  const s = setup({ sends: { [A]: [inTrip(0)] }, items: ['same', 'thread', 'other'] });
  s.joined.first('same', byGroup(at(2), '@Cindy 一起看看', { id: 'm-5' }), '');
  s.joined.first('thread', byGroup(at(3), '也做个英文版', { id: 'm-9', thread: 'm-5' }), '');
  s.joined.first('other', byGroup(at(3), `订大巴\n\n群里其他人说：\n${mark(A)}`, { id: 'm-7' }), '');
  await s.settle();
  assert.deepEqual(s.in(A), ['same', 'thread']);
  // The message is only known a while later: then it goes in.
  const late = setup({ sends: { [A]: [inTrip(0, { messageId: undefined })] }, items: ['same'] });
  late.joined.first('same', byGroup(at(2), '看看', { id: 'm-5' }), '');
  await late.settle();
  assert.deepEqual(late.in(A), []);
  late.info.get(A).sends[0].messageId = 'm-5';
  await late.settle();
  assert.deepEqual(late.in(A), ['same']);
});

test('one that is in another requirement stays there; one that is done takes nothing; what is not of the office is nobody\'s', async () => {
  const s = setup({ reqs: { [A]: { members: [key('task:taken')] }, [B]: { doneAt: at(-1) } }, items: ['taken', 'late'] });
  s.joined.first('taken', bySession(at(1), reqMark(B), 'x'), 'x');
  s.joined.first('late', bySession(at(1), reqMark(B), 'x'), 'x');
  s.joined.first('worker', bySession(at(1), reqMark(A), 'x'), 'x');
  await s.settle();
  assert.deepEqual([s.in(A), s.in(B)], [['taken'], []]);
  // Taken up again: what was opened for it meanwhile goes in; the other one was the owner's to say.
  s.list = applyReqOp(s.list, { kind: 'again', id: B, now: at(2) });
  s.list = applyReqOp(s.list, { kind: 'assign', entityId: 'task:taken', id: null });
  await s.settle();
  assert.deepEqual([s.in(A), s.in(B)], [[], ['late']]);
});

test('taken out again by the owner it stays out, however often its messages are read; new work with a number puts it in', async () => {
  const s = setup({ items: ['x'] });
  const messages = [bySession(at(1), reqMark(A), 'lead')];
  s.joined.first('x', messages[0], 'lead');
  s.joined.later('x', messages);
  await s.settle();
  assert.deepEqual(s.in(A), ['x']);
  s.list = applyReqOp(s.list, { kind: 'assign', entityId: 'task:x', id: null });
  s.joined.later('x', messages);
  await s.settle();
  assert.deepEqual(s.in(A), []);
  messages.unshift(bySession(at(9), `还有一件\n${reqMark(B)}`, 'lead'));
  s.joined.later('x', messages);
  await s.settle();
  assert.deepEqual([s.in(A), s.in(B)], [[], ['x']]);
});

test('a few looks a round, the rest in the next; one that fails is tried three times; a write that fails loses nothing', async () => {
  const rows = { 'main-a': [byPlugin(at(0), mark(A))] };
  const ids = ['a1', 'a2', 'a3', 'a4', 'a5'];
  const s = setup({ sends: { [A]: [toBuddy(0)] }, rows, items: ids });
  for (const [i, id] of ids.entries()) s.joined.first(id, bySession(at(1 + i), '做', 'main-a', 'bot-a'), 'main-a');
  assert.equal(await s.settle(2), 2);
  assert.deepEqual([s.in(A), s.joined.due(at(30))], [['a1', 'a2'], true]);
  assert.equal(await s.settle(0), 0);
  assert.equal(await s.settle(2), 2);
  s.full = true;
  await assert.rejects(s.settle(2), /KV_WRITE/);
  s.full = false;
  assert.equal(await s.settle(2), 0, 'what it was at is known already');
  assert.deepEqual([s.in(A), s.joined.due(at(40))], [ids, false]);
  const deaf = setup({ sends: { [A]: [toBuddy(0)] }, rows, items: ['x'] });
  deaf.deaf = true;
  deaf.joined.first('x', bySession(at(1), '做', 'main-a', 'bot-a'), 'main-a');
  for (let i = 0; i < 5; i++) await deaf.settle();
  assert.deepEqual([deaf.looks.length, deaf.in(A)], [3, []]);
});

test('nothing noted, nothing to do; else at once when there is news, and every minute as the owner changes the requirements; what left the office is forgotten', async () => {
  const s = setup({ items: ['x', 'y'] });
  assert.equal(s.joined.due(NOW), false);
  s.joined.first('y', byOwner(at(1), '自己开的'), '');
  assert.equal(s.joined.due(NOW), false, 'nothing in it to go by');
  s.joined.first('x', bySession(at(1), '去做', 'lead'), 'lead');
  assert.equal(s.joined.due(NOW), true);
  await s.settle(9, at(30));
  assert.deepEqual([s.joined.due(at(30) + 59000), s.joined.due(at(31))], [false, true]);
  s.list = applyReqOp(s.list, { kind: 'assign', entityId: 'task:lead', id: A });
  await s.settle(9, at(31));
  assert.deepEqual(s.in(A).length, 2, 'the owner put the one it was opened from into it');
  s.joined.first('gone', bySession(at(1), '去做', 'lead'), 'lead');
  s.joined.keep(s.items);
  assert.equal(s.joined.due(at(90)), false);
});

test('what is noted has no word of what was said', () => {
  const s = setup({ items: ['x'] });
  s.joined.first('x', bySession(at(1), `机密的话 ${reqMark(A)}`, 'lead'), 'lead');
  s.joined.later('x', [bySession(at(2), `更机密的话 ${reqMark(B)}`, 'lead')]);
  s.joined.lane('x', [inGroup(at(3), '群里的话', { thread: 'm-1', before: [['m-1', '以前的话']] })]);
  assert.doesNotMatch(JSON.stringify([...s.joined.notes]), /话/);
  // Asked to post it in a group, the number is in the request as well; its text is the plugin's own.
  assert.deepEqual(aboutReq(byPlugin(at(1), relayMessage({ group: '春游', message: mark(A) }).text)), { req: A, id: '', root: '' });
  assert.equal(iso(NOW).length, 24);
});
