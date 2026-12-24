// The owner's group chats in the logic page (src/logic.js GroupChats): when they are read, with which of Cindy's tools, and what of them the snapshot carries for the pages (requirements/groups.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { LogicPage, HOST_TOOLS } from '../../src/logic.js';
import { GROUPS_MAX, groupFromDetail, groupsFromChats, validateGroups } from '../../src/requirements/groups.js';
import { buildModel } from '../../src/office/model.js';
import { requirementView } from '../../src/requirements/requirements.js';

const NOW = Date.parse('2026-12-20T09:00:00Z');
const SEC = 1000;
const MIN = 60 * SEC;
const iso = (ms) => new Date(ms).toISOString();
const tool = (obj) => ({ content: [{ type: 'text', text: JSON.stringify(obj) }], ...(obj.ok === false ? { isError: true } : {}) });
const failing = (code) => tool({ ok: false, errorCode: code });
// Every tool of Cindy's group chats that reads, searches or sends what is said in them.
const MESSAGE_TOOLS = ['read_group_messages', 'search_group_messages', 'list_group_threads', 'send_group_message', 'reply_group_thread', 'set_group_reaction'];

/** A group chat; `others`: how many other people are in it. */
const group = (id, name, bots, { others = 1, at = NOW - MIN, archived = false, hidden = false } = {}) => ({ id, name, bots, others, at, archived, hidden });

/** get_group's answer for `g`. */
const detail = (g) => ({
  group_id: g.id,
  name: g.name,
  topic: '',
  description: '',
  response_mode: 'mention',
  archived: false,
  self_actor_id: 'actor-me',
  member_count: 2 + g.bots.length + g.others,
  members: [
    { actor_id: 'actor-me', kind: 'human', name: '我', raw_name: '我', role: 'owner', is_self: true, is_owned: false },
    ...g.bots.map((b) => ({ actor_id: `actor-${b}`, bot_id: b, kind: 'bot', name: `伙伴 ${b}`, raw_name: b, role: 'member', is_self: false, is_owned: true })),
    ...Array.from({ length: g.others }, (_, i) => ({ actor_id: `actor-other-${i}`, kind: 'human', name: `同事${i}`, raw_name: `同事${i}`, role: 'member', is_self: false, is_owned: false })),
    { actor_id: 'actor-assistant', kind: 'assistant', name: 'Cindy', raw_name: 'Cindy', role: 'member', is_self: false, is_owned: false, is_group_assistant: true },
  ],
});

/** cindy.host.capabilities() of a Cindy that has the group chats' tools (`on` false: not available now). */
const capsWith = (on = true) => ({
  ok: true,
  features: {},
  hostTools: [
    { group: 'history', server: 'cindy_helper', available: true, tools: ['list_sessions', 'get_chat_history'] },
    { group: 'groups-read', server: 'cindy_helper', available: on, tools: ['list_groups', 'get_group', 'read_group_messages'] },
  ],
});

/**
 * A Cindy whose group chats are `fake.groups`. `caps`: what host.capabilities() answers, or a function making it; `older`: a Cindy without it.
 * `fake.answer(name, args)`: an answer of its own for a call, else nothing. `fake.calls`: every call.
 */
function cindy({ groups = [], caps = capsWith(), older = false, sessions = [], host = {} } = {}) {
  const fake = { groups, calls: [], now: NOW, answer: () => undefined };
  fake.host = {
    ...host,
    host: {
      ...(older ? {} : {
        capabilities: async () => {
          fake.calls.push(['capabilities']);
          return typeof caps === 'function' ? caps() : caps;
        },
      }),
      call: async (server, name, args) => {
        fake.calls.push([name, args, server]);
        const own = fake.answer(name, args);
        if (own) return typeof own === 'function' ? own() : own;
        if (name === 'list_groups') {
          return tool({ ok: true, self_actor_id: 'actor-me', total: fake.groups.length, groups: fake.groups.map((g) => ({ group_id: g.id, name: g.name, topic: '', description: '', response_mode: 'mention', archived: g.archived, hidden: g.hidden, public_address: null, updated_at: iso(g.at) })) });
        }
        if (name === 'get_group') {
          const g = fake.groups.find((x) => x.id === args.group_id);
          return g ? tool({ ok: true, ...detail(g) }) : failing('GROUP_NOT_FOUND');
        }
        if (name === 'list_sessions') return tool({ ok: true, sessions, hasMore: false });
        if (name === 'get_task_digest') return tool({ ok: true, phase: 'running', elapsed_minutes: 3, idle_minutes: 0 });
        if (name === 'get_chat_history') return tool({ ok: true, messages: [{ agentMeta: {} }] });
        return failing('NOT_FOUND');
      },
    },
  };
  return fake;
}

const groupCalls = (fake) => fake.calls.filter(([n]) => n === 'list_groups' || n === 'get_group').map(([n, a]) => (n === 'get_group' ? `get_group ${a.group_id}` : n));
const asked = (fake) => fake.calls.map(([n, a]) => (n === 'get_group' ? `get_group ${a.group_id}` : n));

const LANE_GROUP = '报名页改版';
/**
 * The office's session items: a conversation in a group for each of `lanes` (buddy ids), and an IM chat of another buddy. Those there
 * before are deleted. No message in them says which group it is in, as with an older Cindy.
 */
function onTheFloor(p, lanes) {
  p.tracker.rows.clear();
  const items = lanes.map((b, i) => ({ id: `lane-${b}-${i}`, sessionId: `lane-${b}-${i}`, kind: 'companionSide', companionId: b, groupLane: true, title: '核对名额', phase: 'running', lastActivityAt: NOW }));
  items.push({ id: 'im-1', sessionId: 'im-1', kind: 'companionSide', companionId: 'bot-im', title: '频道', phase: 'finished', lastActivityAt: NOW });
  p.sessions = { state: 'ok', items };
  p.tracker.ingest(lanes.map((b, i) => ({ id: `lane-${b}-${i}`, status: 'active', companion: { id: b, role: 'group' }, title: `群聊·伙伴 · ${LANE_GROUP}`, messageCount: 1, lastActivityAt: iso(NOW) })), { projectPaths: new Set() }, NOW);
  p.senders.renew();
  lanes.forEach((b, i) => p.senders.noteRoom(`lane-${b}-${i}`, [{ agentMeta: {} }]));
}
/** What the snapshot has while Cindy does not give the plugin its groups: the group `lanes` are at work in, as their chats' titles name it. */
const named = (lanes) => ({ state: 'ok', items: groupsFromChats(lanes.map((b) => ({ companionId: b, title: LANE_GROUP, at: NOW }))) });

/** The logic page with a view open, on `fake`'s clock. */
function office(fake, lanes = [], opts = {}) {
  const p = new LogicPage(fake.host, { postMessage: () => {} }, { now: () => fake.now, setTimeout: () => 0, clearTimeout: () => {}, ...opts });
  p.running = true;
  onTheFloor(p, lanes);
  return p;
}

/** The clock moved on to `ms` after NOW, and what is due of the group chats run: what was asked of Cindy then. */
async function at(fake, p, ms) {
  fake.now = NOW + ms;
  const before = fake.calls.length;
  await p.readGroups();
  return asked({ calls: fake.calls.slice(before) });
}

test('no buddy with a conversation in a group: nothing is asked, not even whether Cindy has group chats, and the snapshot says unknown', async () => {
  const fake = cindy({ groups: [group('g-1', '报名页', ['bot-a'])] });
  const p = office(fake, []); // only an IM chat on the floor
  for (const t of [0, 10 * MIN, 40 * MIN, 3 * 60 * MIN]) assert.deepEqual(await at(fake, p, t), []);
  assert.deepEqual(fake.calls, []);
  assert.deepEqual(p.snapshot().groups, { state: 'unknown', items: [] });
});

test('a Cindy that does not give the plugin its group chats: the groups the buddies\' chats are named after, and no group tool is called', async () => {
  // Without capabilities() at all (an older Cindy): nothing is asked.
  const old = cindy({ older: true, groups: [group('g-1', '报名页', ['bot-a'])] });
  const p0 = office(old, ['bot-a']);
  assert.deepEqual(await at(old, p0, 0), []);
  assert.deepEqual(await at(old, p0, 31 * MIN), []);
  assert.deepEqual(p0.snapshot().groups, named(['bot-a']));
  assert.deepEqual(p0.snapshot().groups.items.map((g) => [g.name, g.bots, g.colleagues]), [[LANE_GROUP, ['bot-a'], 0]], 'nobody else is known of');
  // Cindy does not know the group of tools, or has it but not now, or cannot say, or says it failed: all the same.
  const answers = [
    { ok: true, features: {}, hostTools: [{ group: 'history', server: 'cindy_helper', available: true, tools: ['list_sessions'] }] },
    capsWith(false),
    () => { throw Object.assign(new Error('HOST_NOT_READY'), { code: 'HOST_NOT_READY' }); },
    { ok: false, errorCode: 'HOST_NOT_READY' },
    { ...capsWith(true), ok: false },
    { ok: true, features: {} },
    null,
  ];
  for (const caps of answers) {
    const fake = cindy({ caps, groups: [group('g-1', '报名页', ['bot-a'])] });
    const p = office(fake, ['bot-a']);
    assert.deepEqual(p.snapshot().groups, { state: 'unknown', items: [] }, 'not before it was asked');
    assert.deepEqual(await at(fake, p, 0), ['capabilities'], JSON.stringify(caps));
    assert.deepEqual(p.snapshot().groups, named(['bot-a']));
    // Asked again only after half an hour, and still nothing else.
    assert.deepEqual(await at(fake, p, 10 * MIN), []);
    assert.deepEqual(await at(fake, p, 29 * MIN), []);
    assert.deepEqual(await at(fake, p, 30 * MIN), ['capabilities']);
    assert.deepEqual(groupCalls(fake), []);
  }
});

test('a buddy at work in a group, and groups-read there: list_groups, then get_group for each group; the snapshot carries what groups.js makes of them', async () => {
  const g1 = group('5b0c8e7e-0000-4c55-9a3b-000000000001', '活动报名页改版', ['bot-a', 'bot-b'], { others: 2, at: NOW - MIN });
  const g2 = group('5b0c8e7e-0000-4c55-9a3b-000000000002', '家庭群', ['bot-c'], { others: 0, at: NOW - 5 * MIN });
  const g3 = group('5b0c8e7e-0000-4c55-9a3b-000000000003', '同事群', [], { others: 6, at: NOW - 2 * MIN }); // none of the buddies in it
  // Cindy leaves archived and hidden ones out of the list unless asked; should one be in it, it is not read.
  const g4 = group('5b0c8e7e-0000-4c55-9a3b-000000000004', '旧群', ['bot-a'], { archived: true, at: NOW });
  const g5 = group('5b0c8e7e-0000-4c55-9a3b-000000000005', '收起的群', ['bot-a'], { hidden: true, at: NOW });
  const fake = cindy({ groups: [g2, g4, g3, g5, g1] });
  const kv = [];
  const p = office(fake, ['bot-a'], { fetch: async (...a) => { kv.push(a); return { ok: true, status: 200, json: async () => ({}) }; } });
  assert.deepEqual(await at(fake, p, 0), ['capabilities', 'list_groups', `get_group ${g1.id}`, `get_group ${g3.id}`, `get_group ${g2.id}`], 'the most recently active first');
  // Only these two tools, of cindy_helper, with only the group's id.
  for (const [name, args, server] of fake.calls.slice(1)) {
    assert.equal(server, 'cindy_helper');
    assert.deepEqual(args, name === 'list_groups' ? {} : { group_id: args.group_id });
  }
  const groups = p.snapshot().groups;
  assert.deepEqual(groups, { state: 'ok', items: [groupFromDetail(detail(g1)), groupFromDetail(detail(g2))] });
  assert.deepEqual(groups.items[0], { key: groups.items[0].key, name: '活动报名页改版', bots: ['bot-a', 'bot-b'], colleagues: 2 });
  assert.deepEqual(validateGroups(groups), groups, 'what a page takes, as it is');
  // Neither a group's id nor anyone else's name or id gets to the pages.
  const out = JSON.stringify(p.snapshot());
  for (const s of [g1.id, g2.id, g3.id, '同事', 'actor-', '同事群']) assert.ok(!out.includes(s), s);
  // Nothing of it is written anywhere.
  assert.deepEqual(kv, []);
});

test('what was read is kept: the list again every 10 minutes, who is in a group again once that is 30 minutes old', async () => {
  const g1 = group('g-1', '报名页', ['bot-a'], { at: NOW - MIN });
  const g2 = group('g-2', '家庭群', ['bot-b'], { at: NOW - 2 * MIN });
  const fake = cindy({ groups: [g1, g2] });
  const p = office(fake, ['bot-a']);
  assert.deepEqual(await at(fake, p, 0), ['capabilities', 'list_groups', 'get_group g-1', 'get_group g-2']);
  assert.deepEqual(await at(fake, p, 5 * MIN), []);
  assert.deepEqual(await at(fake, p, 10 * MIN), ['list_groups'], 'whether Cindy has them is not asked again in the run');
  assert.deepEqual(await at(fake, p, 15 * MIN), []);
  assert.deepEqual(await at(fake, p, 20 * MIN), ['list_groups']);
  // Who is in each again, and a group not read yet first, though less recently active.
  fake.groups = [g1, g2, group('g-0', '旧的新群', ['bot-c'], { at: NOW - 10 * MIN })];
  assert.deepEqual(await at(fake, p, 30 * MIN), ['list_groups', 'get_group g-0', 'get_group g-1', 'get_group g-2']);
  // A group gone from the list is gone from the snapshot; a new one is read at the next read.
  fake.groups = [g2, group('g-3', '新群', ['bot-a'], { at: NOW + 35 * MIN })];
  assert.deepEqual(await at(fake, p, 40 * MIN), ['list_groups', 'get_group g-3']);
  assert.deepEqual(p.snapshot().groups.items.map((g) => g.name), ['新群', '家庭群']);
});

test('the last buddy with a conversation in a group gone: the snapshot says unknown and nothing is asked; one back: the groups read before, at once', async () => {
  const fake = cindy({ groups: [group('g-1', '报名页', ['bot-a'])] });
  const p = office(fake, ['bot-a']);
  await at(fake, p, 0);
  const read = p.snapshot().groups;
  assert.equal(read.items.length, 1);
  onTheFloor(p, []);
  assert.deepEqual(p.snapshot().groups, { state: 'unknown', items: [] });
  assert.deepEqual(await at(fake, p, 12 * MIN), [], 'not read while nobody is in a group');
  onTheFloor(p, ['bot-a']);
  assert.deepEqual(p.snapshot().groups, read, 'kept in memory meanwhile');
  assert.deepEqual(await at(fake, p, 13 * MIN), ['list_groups'], 'and read again now, being due');
});

test('a buddy at work in a group none of the groups read has (a group just made): read sooner, but not within 2 minutes of the last read, and once for that buddy', async () => {
  const fake = cindy({ groups: [group('g-1', '报名页', ['bot-a'])] });
  const p = office(fake, ['bot-a']);
  await at(fake, p, 0);
  // A new group, and a buddy at work in it a minute later.
  fake.groups = [group('g-2', '新项目群', ['bot-n'], { at: NOW + MIN }), ...fake.groups];
  onTheFloor(p, ['bot-a', 'bot-n']);
  assert.deepEqual(await at(fake, p, MIN), [], 'not within 2 minutes of the last read');
  assert.deepEqual(await at(fake, p, 2 * MIN), ['list_groups', 'get_group g-2'], 'the group read before is not read again');
  assert.deepEqual(p.snapshot().groups.items.map((g) => g.name), ['新项目群', '报名页']);
  // A buddy at work in a group that is not to be found (archived since, say): looked for once, not every 2 minutes.
  onTheFloor(p, ['bot-a', 'bot-n', 'bot-z']);
  assert.deepEqual(await at(fake, p, 3 * MIN), []);
  assert.deepEqual(await at(fake, p, 4 * MIN), ['list_groups']);
  assert.deepEqual(await at(fake, p, 6 * MIN), []);
  assert.deepEqual(await at(fake, p, 9 * MIN), []);
  assert.deepEqual(await at(fake, p, 14 * MIN), ['list_groups'], 'then with the list every 10 minutes');
  // A buddy found in a group already read is no reason to read sooner, though it may be at work in a new one.
  fake.groups = [group('g-3', '又一个群', ['bot-a'], { at: NOW + 15 * MIN }), ...fake.groups];
  assert.deepEqual(await at(fake, p, 17 * MIN), []);
  assert.deepEqual(await at(fake, p, 24 * MIN), ['list_groups', 'get_group g-3']);
});

test('at most 8 get_group in a read, the most recently active first, the rest 15 seconds later; 40 groups at most', async () => {
  const many = Array.from({ length: GROUPS_MAX + 5 }, (_, i) => group(`g-${String(i).padStart(2, '0')}`, `群${i}`, ['bot-a'], { at: NOW - (i + 1) * MIN }));
  const fake = cindy({ groups: many.slice().reverse() });
  const p = office(fake, ['bot-a']);
  const reads = [await at(fake, p, 0)];
  assert.deepEqual(await at(fake, p, 10 * SEC), [], 'not before the 15 seconds');
  for (let t = 15 * SEC; t <= 90 * SEC; t += 15 * SEC) reads.push(await at(fake, p, t));
  assert.deepEqual(reads.map((r) => r.filter((n) => n.startsWith('get_group')).length), [8, 8, 8, 8, 8, 0, 0]);
  assert.ok(reads.slice(1, 5).every((r) => r[0] === 'list_groups'), 'each read lists the groups first');
  const got = reads.flat().filter((n) => n.startsWith('get_group')).map((n) => n.slice(10));
  assert.deepEqual(got, many.slice(0, GROUPS_MAX).map((g) => g.id), 'each once, the most recently active first, none past the first 40');
  assert.equal(p.snapshot().groups.items.length, GROUPS_MAX);
  assert.deepEqual(await at(fake, p, 75 * SEC + 10 * MIN), ['list_groups'], 'then every 10 minutes');
});

test('a group whose members cannot be read is left out until a later read; the others are read; one read before stays as it was', async () => {
  const fake = cindy({ groups: [group('g-1', '报名页', ['bot-a'], { at: NOW - MIN }), group('g-2', '家庭群', ['bot-b'], { at: NOW - 2 * MIN })] });
  let broken = true;
  fake.answer = (name, args) => (broken && name === 'get_group' && args.group_id === 'g-1' ? failing('GROUP_NOT_FOUND') : undefined);
  const p = office(fake, ['bot-b']);
  assert.deepEqual(await at(fake, p, 0), ['capabilities', 'list_groups', 'get_group g-1', 'get_group g-2']);
  assert.deepEqual(p.snapshot().groups, { state: 'ok', items: [groupFromDetail(detail(fake.groups[1]))] });
  assert.deepEqual(await at(fake, p, 15 * SEC), [], 'not asked about again right away');
  broken = false;
  assert.deepEqual(await at(fake, p, 10 * MIN), ['list_groups', 'get_group g-1']);
  assert.deepEqual(p.snapshot().groups.items.map((g) => g.name), ['报名页', '家庭群']);
  // Read again after 30 minutes, it fails: what was read of it stays.
  broken = true;
  assert.deepEqual(await at(fake, p, 40 * MIN), ['list_groups', 'get_group g-1', 'get_group g-2']);
  assert.deepEqual(p.snapshot().groups.items.map((g) => g.name), ['报名页', '家庭群']);
});

test('Cindy not signed in, or its group chats not ready: the groups read stay (none: unavailable), tried again in 5 minutes', async () => {
  const fake = cindy({ groups: [group('g-1', '报名页', ['bot-a'])] });
  let out = true;
  fake.answer = (name) => (out && name === 'list_groups' ? failing('CHAT_UNAVAILABLE') : undefined);
  const p = office(fake, ['bot-a']);
  assert.deepEqual(await at(fake, p, 0), ['capabilities', 'list_groups']);
  assert.deepEqual(p.snapshot().groups, { state: 'unavailable', items: [] });
  assert.deepEqual(await at(fake, p, 4 * MIN), []);
  out = false;
  assert.deepEqual(await at(fake, p, 5 * MIN), ['list_groups', 'get_group g-1']);
  const read = p.snapshot().groups;
  assert.equal(read.state, 'ok');
  out = true;
  assert.deepEqual(await at(fake, p, 15 * MIN), ['list_groups']);
  assert.deepEqual(p.snapshot().groups, read, 'the groups read stay');
  assert.deepEqual(await at(fake, p, 19 * MIN), []);
  assert.deepEqual(await at(fake, p, 20 * MIN), ['list_groups']);
});

test('refused, or the tools not there: all that was read forgotten, only the chats\' own names left, nothing asked for 30 minutes but then whether Cindy has them', async () => {
  for (const code of ['PERMISSION_DENIED', 'UNSUPPORTED_CAPABILITY', 'UNKNOWN_TOOL', 'TOOL_NOT_ALLOWED']) {
    const fake = cindy({ groups: [group('g-1', '报名页', ['bot-a'])] });
    let refuse = false;
    let slow = false;
    fake.answer = (name) => (refuse && name === 'list_groups' ? failing(code) : slow ? failing('TIMEOUT') : undefined);
    const p = office(fake, ['bot-a']);
    await at(fake, p, 0);
    assert.equal(p.snapshot().groups.items.length, 1);
    refuse = true;
    assert.deepEqual(await at(fake, p, 10 * MIN), ['list_groups'], code);
    assert.deepEqual(p.snapshot().groups, named(['bot-a']), code);
    assert.deepEqual(await at(fake, p, 20 * MIN), [], code);
    assert.deepEqual(await at(fake, p, 39 * MIN), [], code);
    // Half an hour on: whether Cindy has them, then a read, which does not get through: nothing from before comes back.
    refuse = false;
    slow = true;
    assert.deepEqual(await at(fake, p, 40 * MIN), ['capabilities', 'list_groups'], code);
    assert.deepEqual(p.snapshot().groups, { state: 'unknown', items: [] }, code);
  }
  // The same from get_group: the read stops there.
  const fake = cindy({ groups: [group('g-1', '报名页', ['bot-a'], { at: NOW - MIN }), group('g-2', '家庭群', ['bot-b'], { at: NOW - 2 * MIN })] });
  fake.answer = (name) => (name === 'get_group' ? failing('PERMISSION_DENIED') : undefined);
  const p = office(fake, ['bot-a']);
  assert.deepEqual(await at(fake, p, 0), ['capabilities', 'list_groups', 'get_group g-1']);
  assert.deepEqual(p.snapshot().groups, named(['bot-a']));
});

test('any other failure: what there is stays, and it is tried again after 1, 2, 4, 8, then every 10 minutes', async () => {
  const fake = cindy({ groups: [group('g-1', '报名页', ['bot-a'])] });
  let slow = false;
  fake.answer = (name) => (slow && name === 'list_groups' ? failing('TIMEOUT') : undefined);
  const p = office(fake, ['bot-a']);
  await at(fake, p, 0);
  const read = p.snapshot().groups;
  slow = true;
  const tries = [];
  for (let t = 10 * MIN; t <= 60 * MIN; t += 30 * SEC) if ((await at(fake, p, t)).length) tries.push(t / MIN);
  assert.deepEqual(tries, [10, 11, 13, 17, 25, 35, 45, 55]);
  assert.deepEqual(p.snapshot().groups, read, 'what was read stays');
  slow = false;
  assert.deepEqual(await at(fake, p, 65 * MIN), ['list_groups', 'get_group g-1'], 'and it is back to every 10 minutes');
  assert.deepEqual(await at(fake, p, 74 * MIN), []);
  assert.deepEqual(await at(fake, p, 75 * MIN), ['list_groups']);
  // A failure after that starts over at 1 minute.
  slow = true;
  assert.deepEqual(await at(fake, p, 85 * MIN), ['list_groups']);
  assert.deepEqual(await at(fake, p, 86 * MIN), ['list_groups']);
});

test('a list_groups answer with no list is a failed read; groups listed without an id, or twice, are left out', async () => {
  const fake = cindy({ groups: [group('g-1', '报名页', ['bot-a'])] });
  const p = office(fake, ['bot-a']);
  await at(fake, p, 0);
  const read = p.snapshot().groups;
  fake.answer = (name) => (name === 'list_groups' ? tool({ ok: true, total: 0 }) : undefined);
  assert.deepEqual(await at(fake, p, 10 * MIN), ['list_groups']);
  assert.deepEqual(p.snapshot().groups, read, 'what was read stays');
  assert.deepEqual(await at(fake, p, 10 * MIN + 59 * SEC), []);
  const odd = [null, 7, { name: '无编号' }, { group_id: '', name: '空' }, { group_id: 'x'.repeat(201), name: '太长' }, { group_id: 'g-1', name: '报名页', updated_at: iso(NOW) }, { group_id: 'g-1', name: '又一次' }, { group_id: 'g-2', name: '时间不明', updated_at: 'yesterday' }];
  fake.answer = (name) => (name === 'list_groups' ? tool({ ok: true, groups: odd }) : undefined);
  fake.groups.push(group('g-2', '时间不明', ['bot-b']));
  assert.deepEqual(await at(fake, p, 11 * MIN), ['list_groups', 'get_group g-2']);
  assert.deepEqual(p.snapshot().groups.items.map((g) => g.name), ['报名页', '时间不明']);
});

test('a get_group that times out stops the read there, instead of holding the office\'s line for each of the others', async () => {
  const fake = cindy({ groups: [group('g-1', '报名页', ['bot-a'], { at: NOW - MIN }), group('g-2', '家庭群', ['bot-b'], { at: NOW - 2 * MIN })] });
  let slow = true;
  fake.answer = (name) => (slow && name === 'get_group' ? failing('TIMEOUT') : undefined);
  const p = office(fake, ['bot-a']);
  assert.deepEqual(await at(fake, p, 0), ['capabilities', 'list_groups', 'get_group g-1']);
  assert.deepEqual(p.snapshot().groups, { state: 'ok', items: [] }, 'the list was read');
  slow = false;
  assert.deepEqual(await at(fake, p, 30 * SEC), []);
  assert.deepEqual(await at(fake, p, MIN), ['list_groups', 'get_group g-1', 'get_group g-2']);
  assert.equal(p.snapshot().groups.items.length, 2);
});

test('only list_groups and get_group: no tool of a group\'s messages is allowed, and a refused one never reaches the host', async () => {
  assert.deepEqual(HOST_TOOLS.filter((t) => /group/.test(t)), ['list_groups', 'get_group']);
  for (const t of MESSAGE_TOOLS) assert.ok(!HOST_TOOLS.includes(t), t);
  const fake = cindy({ groups: [group('g-1', '报名页', ['bot-a'])] });
  const p = office(fake, ['bot-a']);
  for (const t of [...MESSAGE_TOOLS, 'list_groups_v2', 'groups']) {
    await assert.rejects(p.call(t, { group_id: 'g-1', text: 'x' }), (e) => e.code === 'TOOL_NOT_ALLOWED', t);
    await assert.rejects(p.remoteCall(t, { group_id: 'g-1' }), (e) => e.code === 'TOOL_NOT_ALLOWED', t);
  }
  assert.deepEqual(fake.calls, [], 'nothing reached the host');
  // However the reads go, nothing else is called.
  fake.answer = (name, args) => (name === 'get_group' && args.group_id === 'g-1' && fake.now > NOW + 20 * MIN ? failing('NOT_A_GROUP') : undefined);
  for (let t = 0; t <= 3 * 60 * MIN; t += 7 * MIN) await at(fake, p, t);
  assert.ok(fake.calls.length > 10);
  assert.deepEqual([...new Set(fake.calls.map(([n]) => n))].sort(), ['capabilities', 'get_group', 'list_groups']);
  // And no code has one of those tools' names in a string, as a call would.
  const dir = path.join(import.meta.dirname, '..', '..', 'src');
  for (const f of fs.readdirSync(dir, { recursive: true }).map((x) => x.replaceAll('\\', '/')).filter((x) => x.endsWith('.js'))) {
    const code = fs.readFileSync(path.join(dir, f), 'utf8');
    for (const t of MESSAGE_TOOLS) assert.doesNotMatch(code, new RegExp(`['"]${t}['"]`), `${f}: ${t}`);
  }
});

test("the group chats' calls are always timed out, the first too; the history tools' first call still is not", async () => {
  const fake = cindy({ groups: [group('g-1', '报名页', ['bot-a'])] });
  const timers = [];
  const timed = () => timers.filter((ms) => ms === 20000).length;
  const opts = { setTimeout: (f, ms) => { timers.push(ms); return timers.length; } };
  const p = office(fake, ['bot-a'], opts);
  await p.groupCall('list_groups', {});
  assert.equal(timed(), 1, 'the first of them: a call that never answered would hold up the line');
  await p.groupCall('get_group', { group_id: 'g-1' });
  assert.equal(timed(), 2);
  timers.length = 0;
  await p.call('list_sessions', {});
  assert.equal(timed(), 0, "the history tools' first call (Cindy may hold it to ask), a group chats' call answered before it notwithstanding");
  await p.call('list_sessions', {});
  assert.equal(timed(), 1);
  // A read goes through them: capabilities(), list_groups and get_group, each timed.
  const q = office(fake, ['bot-a'], opts);
  timers.length = 0;
  assert.deepEqual(await at(fake, q, 0), ['capabilities', 'list_groups', 'get_group g-1']);
  assert.equal(timed(), 3);
});

test('asked again in each run of the office; what is answered after a run ended is dropped', async () => {
  const fake = cindy({ groups: [group('g-1', '报名页', ['bot-a'])] });
  const p = office(fake);
  p.running = false;
  const open = async () => {
    p.ensureRunning(); // a view says hello
    await p.booting;
    onTheFloor(p, ['bot-a']);
  };
  await open();
  assert.deepEqual(await at(fake, p, 0), ['capabilities', 'list_groups', 'get_group g-1']);
  p.maybeStop(); // no view left
  assert.equal(p.running, false);
  assert.deepEqual(await at(fake, p, 15 * MIN), [], 'nothing while the office is closed');
  await open();
  assert.deepEqual(await at(fake, p, 16 * MIN), ['capabilities', 'list_groups'], 'who is in the group was read 16 minutes ago');
  // A read under way when the office closes: its answer changes nothing, and no get_group follows it.
  const before = p.snapshot().groups;
  // The next call of that tool is held until released; the ones after it are answered at once.
  let release = null;
  const hold = (tool) => {
    fake.answer = (name) => {
      if (name !== tool || release) return undefined;
      return () => new Promise((r) => { release = r; });
    };
  };
  hold('list_groups');
  fake.now = NOW + 30 * MIN;
  const reading = p.readGroups();
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(groupCalls(fake).slice(-1), ['list_groups']);
  p.maybeStop();
  release(tool({ ok: true, groups: [{ group_id: 'g-2', name: '新群', archived: false, hidden: false, updated_at: iso(NOW + 29 * MIN) }] }));
  release = null;
  await reading;
  assert.deepEqual(groupCalls(fake).slice(-1), ['list_groups'], 'no get_group after it');
  assert.deepEqual(p.snapshot().groups, before);
  // The same while a get_group is under way: its answer is not kept, and the next group is not asked about.
  fake.groups = [group('g-3', '三群', ['bot-a'], { at: NOW + 40 * MIN }), group('g-4', '四群', ['bot-a'], { at: NOW + 39 * MIN })];
  hold('get_group');
  await open();
  fake.now = NOW + 45 * MIN;
  const again = p.readGroups();
  for (let i = 0; i < 3; i++) await new Promise((r) => setImmediate(r));
  assert.deepEqual(groupCalls(fake).slice(-2), ['list_groups', 'get_group g-3']);
  p.maybeStop();
  release(tool({ ok: true, ...detail(fake.groups[0]) }));
  await again;
  assert.deepEqual(groupCalls(fake).slice(-1), ['get_group g-3'], 'g-4 is not asked about');
  assert.deepEqual(p.snapshot().groups, before);
});

test('the views get a snapshot when what it says of the group chats changes, and only then', async () => {
  const g1 = group('g-1', '报名页', ['bot-a']);
  const fake = cindy({ groups: [g1] });
  const p = office(fake, ['bot-a']);
  let sent = 0;
  p.broadcastSoon = () => { sent++; };
  await at(fake, p, 0);
  assert.equal(sent, 1, 'the group read');
  await at(fake, p, 5 * MIN);
  await at(fake, p, 10 * MIN); // read again, the same
  assert.equal(sent, 1);
  fake.groups = [{ ...g1, others: 4 }];
  await at(fake, p, 40 * MIN); // who is in it changed
  assert.equal(sent, 2);
  onTheFloor(p, []);
  await p.readGroups();
  assert.equal(sent, 3, 'nobody in a group any more: unknown');
  await p.readGroups();
  assert.equal(sent, 3);
});

test('from the session list to the office: a buddy\'s conversation in a group chat goes with its group', async () => {
  const sessions = [
    { id: 'main-a', status: 'active', companion: { id: 'bot-a', role: 'canonical' }, workspaceKind: 'dialogue', messageCount: 9, lastActivityAt: iso(NOW - 60 * MIN), title: '主对话' },
    { id: 'lane-1', status: 'active', companion: { id: 'bot-a', role: 'group' }, workspaceKind: 'dialogue', messageCount: 4, lastActivityAt: iso(NOW - 2000), title: '核对名额' },
    { id: 'im-1', status: 'active', companion: { id: 'bot-b', role: 'im' }, workspaceKind: 'dialogue', messageCount: 3, lastActivityAt: iso(NOW - 3000), title: '频道里' },
  ];
  const buddy = (id, name) => ({ id, name, home: { isSelf: true, online: true, deviceName: 'Mac' }, status: 'running', activity: { phase: 'running' }, interactions: [], lastReplyAt: 0 });
  const g1 = group('5b0c8e7e-0000-4c55-9a3b-0000000000aa', '活动报名页改版', ['bot-a', 'bot-b'], { others: 2 });
  const fake = cindy({
    groups: [g1],
    sessions,
    host: { companions: { list: async () => ({ companions: [buddy('bot-a', '阿杏'), buddy('bot-b', '小满')], observedAt: NOW }) }, onHostMessage: () => {} },
  });
  const p = new LogicPage(fake.host, { postMessage: () => {} }, { now: () => fake.now, setTimeout: () => 0, clearTimeout: () => {} });
  p.onMessage({ type: 'hello', viewId: 'v1', visible: true });
  await p.booting;
  assert.deepEqual(p.snapshot().sessions.items.filter((s) => s.groupLane).map((s) => s.id), ['lane-1']);
  assert.ok(!groupCalls(fake).length, 'nothing read before the heartbeat');
  fake.now = NOW + 2 * SEC;
  p.onMessage({ type: 'hello', viewId: 'v1', visible: true }); // the page's heartbeat: what is due runs
  for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r));
  assert.deepEqual(groupCalls(fake), ['list_groups', `get_group ${g1.id}`]);
  const snap = p.snapshot();
  assert.equal(snap.groups.state, 'ok');
  const model = buildModel(snap, { now: fake.now });
  const view = requirementView([], model.entities, validateGroups(snap.groups));
  assert.deepEqual(view.groups.map((q) => [q.name, q.colleagues]), [['活动报名页改版', 2]]);
  assert.deepEqual(view.laneGroups.get('session:lane-1').map((q) => q.name), ['活动报名页改版']);
  assert.ok(!view.laneGroups.has('session:im-1'), 'an IM chat is no group\'s');
  assert.deepEqual(view.members.get(view.groups[0].id), ['companion:bot-a', 'companion:bot-b'], 'both buddies of it light up');
});
