// Group chats (src/requirements/groups.js) and how they join the requirements' view (requirements.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GROUPS_MAX, GROUP_NAME_MAX, GROUP_BOTS_MAX, groupKey, cleanGroupName, groupFromDetail, groupsFromChats, validateGroups, withAsked, laneGroupKeys, laneName, laneTitle, sentGroupKeys, sentGroupName } from '../../src/requirements/groups.js';
import { NO_WORD_MS, REQ_COLORS, REQ_HEX, GROUP_COLOR, REST_MS, reqMemberKey, requirementView, reqsAt, reqById } from '../../src/requirements/requirements.js';

const detail = (over = {}) => ({
  group_id: '5b0c8e7e-1d2f-4c55-9a3b-0c1d2e3f4a5b',
  name: '活动报名页改版',
  topic: '',
  member_count: 6,
  self_actor_id: 'actor-me',
  members: [
    { actor_id: 'actor-me', kind: 'human', name: '我', is_self: true, is_owned: false },
    { actor_id: 'actor-a', bot_id: 'bot-apricot', kind: 'bot', name: '阿杏', is_self: false, is_owned: true },
    { actor_id: 'actor-b', bot_id: 'bot-xiaoman', kind: 'bot', name: '小满', is_self: false, is_owned: true },
    { actor_id: 'actor-c', kind: 'human', name: '同事甲', is_self: false, is_owned: false },
    { actor_id: 'actor-d', kind: 'human', name: '同事乙', is_self: false, is_owned: false },
    { actor_id: 'actor-e', kind: 'bot', name: '别人的伙伴', is_self: false, is_owned: false },
    { actor_id: 'actor-f', kind: 'assistant', name: 'Cindy', is_self: false, is_owned: false, is_group_assistant: true },
  ],
  ...over,
});

test('a group goes by a short hash of its id, never the id', () => {
  const id = '5b0c8e7e-1d2f-4c55-9a3b-0c1d2e3f4a5b';
  const k = groupKey(id);
  assert.match(k, /^g[0-9a-z]{1,7}$/);
  assert.equal(groupKey(id), k);
  assert.notEqual(groupKey(id + 'x'), k);
  assert.ok(!JSON.stringify(groupFromDetail(detail())).includes('5b0c8e7e'));
});

test('from get_group: the owner\'s buddies in it, and how many other people; the rest is left out', () => {
  const g = groupFromDetail(detail());
  assert.deepEqual(g, { key: groupKey('5b0c8e7e-1d2f-4c55-9a3b-0c1d2e3f4a5b'), name: '活动报名页改版', bots: ['bot-apricot', 'bot-xiaoman'], colleagues: 2 });
  assert.ok(!JSON.stringify(g).includes('同事'), 'no colleague by name');
  // A group with none of the owner's buddies is of no use to the office.
  assert.equal(groupFromDetail(detail({ members: detail().members.filter((m) => !m.bot_id) })), null);
  for (const odd of [null, 7, [], { name: 'x' }, { group_id: 'g' }, detail({ name: '  \n ' })]) assert.equal(groupFromDetail(odd), null, JSON.stringify(odd));
  const many = detail({ name: '名'.repeat(80), members: [...Array.from({ length: GROUP_BOTS_MAX + 9 }, (_, i) => ({ bot_id: 'b' + i, kind: 'bot' })), { bot_id: 'b1', kind: 'bot' }, { bot_id: 'x'.repeat(81), kind: 'bot' }] });
  const m = groupFromDetail(many);
  assert.equal(m.bots.length, GROUP_BOTS_MAX);
  assert.equal(new Set(m.bots).size, m.bots.length);
  assert.equal([...m.name].length, GROUP_NAME_MAX);
  assert.equal(cleanGroupName('a\u2028b\tc '), 'a b c');
});

test('what a page takes: a known state and items each well formed', () => {
  assert.deepEqual(validateGroups(null), { state: 'unknown', items: [] });
  assert.deepEqual(validateGroups({ state: 'weird' }), { state: 'unknown', items: [] });
  assert.equal(validateGroups({ state: 'unavailable' }).state, 'unavailable');
  for (const state of ['unavailable', 'unknown', 'weird']) {
    assert.deepEqual(validateGroups({ state, items: [{ key: 'gabc', name: '群', bots: ['b1'], colleagues: 2 }] }).items, [], `none taken with ${state}`);
  }
  const good = { key: 'gabc', name: '群', bots: ['b1'], colleagues: 2 };
  const v = validateGroups({
    state: 'ok',
    items: [
      good,
      { ...good }, // the same key again
      { key: 'G-1', name: 'x', bots: ['b1'] },
      { key: 'gdef', name: ' ', bots: ['b1'] },
      { key: 'gdee', name: 'n', bots: [] },
      { key: 'gdea', name: 'n', bots: [7, '', 'b2', 'b2'], colleagues: -3 },
      { key: 'gdeb', name: 'n', bots: ['b3'], colleagues: 1e9 },
      null,
    ],
  });
  assert.equal(v.state, 'ok');
  assert.deepEqual(v.items.map((g) => g.key), ['gabc', 'gdea', 'gdeb']);
  assert.deepEqual(v.items[1], { key: 'gdea', name: 'n', bots: ['b2'], colleagues: 0 });
  assert.equal(v.items[2].colleagues, 9999);
  const lots = validateGroups({ state: 'ok', items: Array.from({ length: GROUPS_MAX + 5 }, (_, i) => ({ key: 'g' + i, name: 'n', bots: ['b'] })) });
  assert.equal(lots.items.length, GROUPS_MAX);
});

test('which group a buddy\'s conversation goes with: its only one; of several, the one its title names; else all', () => {
  const items = [
    { key: 'g1', name: '活动报名页改版', bots: ['a', 'd'], colleagues: 2 },
    { key: 'g2', name: '家庭群', bots: ['d'], colleagues: 3 },
    { key: 'g3', name: '报名页', bots: ['d'], colleagues: 0 },
    { key: 'g4', name: 'X', bots: ['d'], colleagues: 0 },
  ];
  assert.deepEqual(laneGroupKeys('随便什么', 'a', items), ['g1'], 'in one group: that one, whatever the title');
  assert.deepEqual(laneGroupKeys('家庭群：周末聚餐', 'd', items), ['g2']);
  assert.deepEqual(laneGroupKeys('活动报名页改版：核对名额', 'd', items), ['g1'], 'the longer name, not the one inside it');
  assert.deepEqual(laneGroupKeys('报名页 的提示', 'd', items), ['g3']);
  assert.deepEqual(laneGroupKeys('核对名额', 'd', items), ['g1', 'g2', 'g3', 'g4'], 'no name in it: all of its groups');
  assert.deepEqual(laneGroupKeys('x marks', 'd', items), ['g1', 'g2', 'g3', 'g4'], 'a one-letter name is too short to tell');
  assert.deepEqual(laneGroupKeys('家庭群', 'nobody', items), []);
  assert.deepEqual(laneGroupKeys('家庭群', 'd', null), []);
});

test('a conversation that says which group it is in goes with that one: by its id, else its name, whatever its title and however many groups the buddy is in', () => {
  const items = [{ key: 'g1', name: '春游', bots: ['a'], colleagues: 0 }, { key: 'g2', name: '报名页', bots: ['a', 'b'], colleagues: 0 }];
  assert.deepEqual(laneGroupKeys('群聊·阿杏 · 报名页', 'a', items, { key: 'g1', name: '春游' }), ['g1'], 'a thread is called what it is about');
  assert.deepEqual(laneGroupKeys('集合时间', 'b', items, { key: 'g1', name: '改过名' }), ['g1'], 'nor who is known to be in it');
  assert.deepEqual(laneGroupKeys('集合时间', 'a', items, { key: 'g9', name: '春游 ' }), ['g1']);
  assert.deepEqual([laneGroupKeys('报名页', 'a', items, { key: 'g9', name: '别的群' }), laneGroupKeys('x', 'a', null, { key: 'g1', name: '春游' })], [[], []], 'in no list: with none, not with a guess');
  const lane = { key: 'g1', title: '集合时间', name: '春游' };
  assert.deepEqual([sentGroupKeys(lane, 'b', items), sentGroupName(lane, 'b', items), sentGroupName({ ...lane, key: 'g9', name: '新群' }, 'b', items)], [['g1'], '春游', '新群'], 'what was sent from one the same');
  // In the requirements' view: 'b' is in one group only, and yet this conversation is not of that one.
  const entities = new Map([buddy('b', [{ id: 'session:l', title: '集合时间', status: 'running', group: true, inGroup: { key: 'g1', name: '春游' } }])]);
  assert.deepEqual(requirementView([], entities, { state: 'ok', items }).laneGroups.get('session:l').map((g) => g.name), ['春游']);
  const q = { id: 'aaaa1111', name: '需求', color: 'rose', members: [], createdAt: 1 };
  const handed = new Map([['aaaa1111', [{ kind: 'group', companionId: 'b', group: { key: 'g1', name: '春游' }, at: 5 }]]]);
  entities.get('companion:b').sideChats[0].status = 'awaiting';
  assert.equal(requirementView([q], entities, { state: 'ok', items }, 9, handed).counts.get('aaaa1111').awaiting, 1, 'how a hand-out there stands is read off it');
});

test('a chat in a group is called what the group is: without Cindy\'s 「群聊·<buddy> · 」 before it, in either language', () => {
  assert.equal(laneTitle('群聊·阿杏 · 活动报名页改版'), '活动报名页改版');
  assert.equal(laneTitle('Group chat·Apricot · Sign-up page'), 'Sign-up page');
  assert.equal(laneTitle('活动报名页改版'), '活动报名页改版', 'an older one: just the name');
  assert.equal(laneTitle('报名 · 第二期'), '报名 · 第二期', 'a name with a dot in it, and no such beginning');
  assert.equal(laneTitle('Group B'), 'Group B', 'no such part');
  assert.equal(laneTitle('群聊·阿杏 · '), '群聊·阿杏 · ', 'nothing after it: as it is');
  assert.equal(laneTitle(undefined), '');
  // Named exactly, there is no doubt which of its groups it is, however short the name.
  const items = [{ key: 'g1', name: 'X', bots: ['d'], colleagues: 0 }, { key: 'g2', name: '报名页', bots: ['d'], colleagues: 0 }, { key: 'g3', name: '活动报名页改版', bots: ['d'], colleagues: 0 }];
  assert.deepEqual(laneGroupKeys('群聊·豆豆 · x', 'd', items), ['g1']);
  assert.deepEqual(laneGroupKeys('群聊·豆豆 · 报名页', 'd', items), ['g2']);
  assert.equal(laneName('核对名额', 'd', items), '核对名额', 'which one, nobody can tell: its own title');
  assert.equal(laneName('核对名额', 'd', items.slice(0, 1)), 'X', 'in one group only: that');
  assert.equal(laneName('群聊·豆豆 · 别的', 'nobody', undefined), '别的');
});

test('a group named with the work itself: that one, by its key or else its name, whichever the buddy is in; one in no list is added by its name', () => {
  const items = [{ key: 'g1', name: '春游', bots: ['a'], colleagues: 1 }, { key: 'g2', name: 'Sign-up  page', bots: ['a', 'b'], colleagues: 0 }];
  const named = (key, title) => [sentGroupKeys({ key, title }, 'a', items), sentGroupName({ key, title }, 'a', items)];
  assert.deepEqual(named('g2', '旧名字'), [['g2'], 'Sign-up  page'], 'renamed since');
  assert.deepEqual(named('g9', 'sign-up page'), [['g2'], 'Sign-up  page']);
  assert.deepEqual(named('g9', '别的群'), [[], '别的群'], 'not the one group the buddy is in');
  assert.deepEqual([sentGroupKeys({ key: 'g1', title: 'x' }, '', null), sentGroupName({ key: 'g1', title: 'x' }, '', undefined)], [[], 'x']);
  assert.deepEqual([sentGroupKeys({ title: '春游' }, 'a', items), sentGroupName({ title: '春游' }, 'a', items)], [['g1'], '春游'], 'without a key as a chat\'s title has it');
  // Those that work came from, though none of the buddies is known to be in them.
  const part = { state: 'ok', items };
  assert.ok(withAsked(part, new Map([['g1', '春游'], ['g8', 'sign-up page']])) === part, 'both are there');
  const more = withAsked(part, new Map([['g9', '读书会']]));
  assert.deepEqual([part.items.length, more.items.length, more.items[2]], [2, 3, { key: 'g9', name: '读书会', bots: [], colleagues: 0, asked: true }]);
  assert.deepEqual(withAsked({ state: 'unavailable', items: [] }, new Map([['g9', '读书会']])).state, 'ok', 'of these at least something is known');
  assert.deepEqual(withAsked({ state: 'unknown', items: [] }, new Map()), { state: 'unknown', items: [] });
  assert.equal(withAsked({ state: 'ok', items: [] }, new Map(Array.from({ length: GROUPS_MAX + 3 }, (_, i) => [`g${i}`, `群 ${i}`]))).items.length, GROUPS_MAX);
  const taken = validateGroups(more).items;
  assert.deepEqual(taken[2], { key: 'g9', name: '读书会', bots: [], colleagues: 0 });
  const task = { id: 'task:t', kind: 'task', status: 'running', sentBy: null, sentIn: { id: 'group:g9', key: 'g9', title: '读书会', group: true } };
  const v = requirementView([], new Map([buddy('a'), ['task:t', task]]), { state: 'ok', items: taken });
  assert.deepEqual([v.groups.map((g) => g.name), v.members.get('grp-g9'), v.buddyGroups.size], [['读书会'], ['task:t'], 0], 'shown for its work alone, with no buddy lit');
});

test('without Cindy\'s list the groups are those the chats are named after: one a name, its buddies, no colleagues, the latest 40', () => {
  const chats = [
    { companionId: 'b', title: '群聊·小满 · 报名页', at: 5 },
    { companionId: 'a', title: '报名页', at: 9 },
    { companionId: 'a', title: '群聊·阿杏 ·  报名页 ', at: 1 },
    { companionId: 'd', title: 'Group·Bean · Family', at: 2 },
    { companionId: 'a', title: 'group·x', at: 2 },
    { companionId: '', title: '没有伙伴', at: 9 }, { companionId: 'a', title: ' ', at: 9 }, { companionId: 'a', title: null, at: 9 },
  ];
  const groups = groupsFromChats(chats);
  assert.deepEqual(groups.map((g) => [g.name, g.bots, g.colleagues]).sort(), [['Family', ['d'], 0], ['group·x', ['a'], 0], ['报名页', ['a', 'b'], 0]]);
  assert.deepEqual(validateGroups({ state: 'ok', items: groups }).items, groups, 'as the pages take them');
  // The same list whoever wrote last: a new message is no news.
  assert.deepEqual(groupsFromChats(chats.map((c, i) => ({ ...c, at: 10 - i }))), groups);
  const many = groupsFromChats(Array.from({ length: GROUPS_MAX + 9 }, (_, i) => ({ companionId: 'a', title: `群 ${i}`, at: i })));
  assert.equal(many.length, GROUPS_MAX);
  assert.ok(!many.some((g) => g.name === '群 0') && many.some((g) => g.name === `群 ${GROUPS_MAX + 8}`));
});

test('the groups by what the chats say of them: one for each id, by the name it had last; a title only stands for those that do not say, and goes with the group of that name', () => {
  const trip = (name = '春游') => ({ key: 'g1', name });
  const groups = groupsFromChats([
    { companionId: 'a', title: '群聊·阿杏 · 集合时间', at: 5, group: trip() }, { companionId: 'b', title: '群聊·小满 · 订大巴', at: 9, group: trip('秋游') }, { companionId: 'a', title: '报名页', at: 9, group: trip() },
    { companionId: 'c', title: '秋游', at: 99, group: null }, { companionId: 'c', title: '家庭群', at: 1, group: null }, { companionId: 'd', title: 'x', at: 1, group: { key: 'g3', name: '秋游' } },
  ]);
  assert.deepEqual(groups.map((g) => [g.key, g.name, g.bots]).filter(([k]) => ['g1', 'g3'].includes(k)), [['g1', '秋游', ['a', 'b', 'c']], ['g3', '秋游', ['d']]]);
  assert.deepEqual(groups.filter((g) => !['g1', 'g3'].includes(g.key)).map((g) => [g.name, g.bots]), [['家庭群', ['c']]], 'and no group for a topic');
});

test('what a buddy sent from a chat in a group is the group\'s: counted, lit with its buddies, there even when the chat itself has gone; in a requirement of the owner\'s it is that one\'s', () => {
  const sent = (id, by, title, over = {}) => [id, { id, kind: 'task', status: 'running', sentBy: `companion:${by}`, sentIn: { id: 'session:x', title, group: true }, ...over }];
  const entities = new Map([
    buddy('a', [{ id: 'session:l1', title: '报名页', status: 'done', group: true }]),
    buddy('b'),
    sent('task:t1', 'a', '报名页'),
    sent('task:t2', 'b', '报名页', { status: 'awaiting' }),
    sent('task:t3', 'b', '报名页', { status: 'done', quiet: true }),
    sent('task:t4', 'a', '家庭群'),
    sent('task:t5', 'a', '频道', { sentIn: { id: 'session:y', title: '报名页', group: false } }),
    ['task:own', { id: 'task:own', kind: 'task', status: 'running', sentBy: null, sentIn: null }],
  ]);
  const gs = groups([{ key: 'g1', name: '报名页', bots: ['a', 'b'], colleagues: 0 }, { key: 'g2', name: '家庭群', bots: ['a'], colleagues: 0 }]);
  const v = requirementView([], entities, gs);
  assert.deepEqual(v.members.get('grp-g1'), ['companion:a', 'companion:b', 'task:t1', 'task:t2', 'task:t3'], 'the buddies first');
  assert.deepEqual(v.counts.get('grp-g1'), { running: 1, awaiting: 1, error: 0, done: 1, idle: 1, total: 4 }, 'an empty desk counts as quiet');
  assert.deepEqual(v.members.get('grp-g2'), ['companion:a', 'task:t4'], 'shown for its work alone');
  assert.deepEqual(reqsAt(v, 'task:t2').map((q) => q.key), ['g1']);
  assert.deepEqual([reqsAt(v, 'task:t5'), reqsAt(v, 'task:own')], [[], []], 'an IM chat is no group');
  assert.ok(!v.byEntity.has('task:t1'));
  const list = [{ id: 'aaaa1111', name: '需求', color: 'rose', members: [reqMemberKey('task:t1')], createdAt: 1 }];
  const w = requirementView(list, entities, gs);
  assert.deepEqual(reqsAt(w, 'task:t1').map((q) => q.id), ['aaaa1111']);
  assert.ok(!w.members.get('grp-g1').includes('task:t1') && !w.laneGroups.has('task:t1'));
  assert.equal(w.counts.get('grp-g1').running, 0);
  // From a chat that could be in either of the buddy's groups: with both.
  const both = requirementView([], new Map([buddy('a'), sent('task:t6', 'a', '核对名额')]), gs);
  assert.deepEqual(reqsAt(both, 'task:t6').map((q) => q.key).sort(), ['g1', 'g2']);
  assert.deepEqual([...both.counts.values()].map((c) => c.total), [1, 1]);
});

// Three buddies: a and b in the office, c away from it.
const buddy = (cid, sideChats = [], status = 'idle') => [`companion:${cid}`, { id: `companion:${cid}`, kind: 'companion', status, open: { kind: 'companion', companionId: cid }, sideChats }];
const groups = (items) => validateGroups({ state: 'ok', items });

test('a group chat is shown once one of its buddies has a conversation in it, and lights all its buddies', () => {
  const entities = new Map([
    buddy('a', [{ id: 'session:l1', title: '表单提示', status: 'running', group: true }]),
    buddy('b'),
    buddy('d', [{ id: 'session:im', title: '家庭群：聚餐', status: 'done', group: false }]),
    ['task:t', { id: 'task:t', kind: 'task', status: 'running' }],
  ]);
  const gs = groups([
    { key: 'g1', name: '报名页', bots: ['a', 'b', 'c'], colleagues: 2 },
    { key: 'g2', name: '家庭群', bots: ['d'], colleagues: 3 },
  ]);
  const v = requirementView([], entities, gs);
  assert.deepEqual(v.groups.map((q) => q.id), ['grp-g1'], 'the family group: no conversation of it (an IM chat is not one)');
  const q = v.groups[0];
  assert.deepEqual({ auto: q.auto, name: q.name, color: q.color, colleagues: q.colleagues }, { auto: true, name: '报名页', color: GROUP_COLOR, colleagues: 2 });
  assert.deepEqual(v.members.get('grp-g1'), ['companion:a', 'companion:b'], 'every buddy of it in the office, with a conversation in it or not');
  assert.deepEqual(v.counts.get('grp-g1'), { running: 1, awaiting: 0, error: 0, done: 0, idle: 0, total: 1 }, 'its conversations');
  assert.deepEqual(v.laneGroups.get('session:l1').map((x) => x.id), ['grp-g1']);
  assert.ok(!v.byEntity.has('session:l1'), 'in no requirement of the owner\'s');
  assert.deepEqual(v.buddyReqs.get('companion:a').map((x) => x.id), ['grp-g1'], 'the mark: on the one at work in it');
  assert.ok(!v.buddyReqs.has('companion:b'), 'no mark on one with no conversation in it now');
  assert.deepEqual(reqsAt(v, 'companion:b').map((x) => x.id), ['grp-g1'], 'but pointing at it lights the group');
  assert.deepEqual(reqsAt(v, 'companion:d'), []);
  assert.equal(reqById(v, 'grp-g1'), q);
  assert.equal(reqById(v, 'grp-g2'), null);
  assert.equal(REQ_HEX[GROUP_COLOR], '#8a63d2');
  assert.ok(!REQ_COLORS.includes(GROUP_COLOR), 'not a colour a requirement can take');
});

test('a conversation the owner put in a requirement is there, not with its group; one in no group goes nowhere', () => {
  const entities = new Map([
    buddy('a', [{ id: 'session:l1', title: '一', status: 'running', group: true }, { id: 'session:l2', title: '二', status: 'error', group: true }]),
    buddy('z', [{ id: 'session:l3', title: '三', status: 'running', group: true }]),
  ]);
  const gs = groups([{ key: 'g1', name: '群', bots: ['a'], colleagues: 0 }]);
  const mine = [{ id: 'aaaa1111', name: '需求', color: 'rose', members: [reqMemberKey('session:l1')], createdAt: 1 }];
  const v = requirementView(mine, entities, gs);
  assert.equal(v.byEntity.get('session:l1').id, 'aaaa1111');
  assert.ok(!v.laneGroups.has('session:l1'));
  assert.deepEqual(v.laneGroups.get('session:l2').map((x) => x.id), ['grp-g1']);
  assert.deepEqual(v.counts.get('grp-g1'), { running: 0, awaiting: 0, error: 1, done: 0, idle: 0, total: 1 });
  assert.deepEqual(v.buddyReqs.get('companion:a').map((x) => x.id), ['aaaa1111', 'grp-g1'], 'the owner\'s first, then the groups');
  assert.ok(!v.laneGroups.has('session:l3'), 'z is in no group read');
  assert.ok(!v.buddyReqs.has('companion:z'));
  // All of a buddy's conversations in a group put in requirements: the group is not shown.
  const all = [{ ...mine[0], members: [reqMemberKey('session:l1'), reqMemberKey('session:l2')] }];
  assert.deepEqual(requirementView(all, entities, gs).groups, []);
});

test('a buddy in several groups: each group its conversations go with, the groups by name', () => {
  const entities = new Map([
    buddy('d', [
      { id: 'session:f', title: '家庭群：聚餐', status: 'done', group: true },
      { id: 'session:x', title: '核对名额', status: 'running', group: true },
    ]),
    buddy('a'),
  ]);
  const gs = groups([
    { key: 'g2', name: '家庭群', bots: ['d'], colleagues: 3 },
    { key: 'g1', name: '报名页', bots: ['a', 'd'], colleagues: 2 },
  ]);
  const v = requirementView([], entities, gs);
  assert.deepEqual(v.groups.map((q) => q.name), ['报名页', '家庭群'].sort((p, q) => p.localeCompare(q)));
  assert.deepEqual(v.laneGroups.get('session:f').map((q) => q.key), ['g2']);
  assert.deepEqual(v.laneGroups.get('session:x').map((q) => q.key).sort(), ['g1', 'g2'], 'no telling which: both');
  assert.equal(v.buddyReqs.get('companion:d').length, 2, 'each group once');
  assert.deepEqual(v.buddyReqs.get('companion:d').map((q) => q.id), v.groups.map((q) => q.id), 'in the groups\' order');
  assert.deepEqual(v.members.get('grp-g1'), ['companion:d', 'companion:a'], 'office order');
  assert.deepEqual(v.counts.get('grp-g2'), { running: 1, awaiting: 0, error: 0, done: 1, idle: 0, total: 2 });
});

test('without group chats read the view is as before', () => {
  const entities = new Map([buddy('a', [{ id: 'session:l1', title: '一', status: 'running', group: true }])]);
  for (const gs of [undefined, null, validateGroups({ state: 'unavailable' })]) {
    const v = requirementView([], entities, gs);
    assert.deepEqual(v.groups, []);
    assert.equal(v.laneGroups.size + v.buddyReqs.size + v.buddyGroups.size + v.members.size + v.counts.size, 0);
    assert.deepEqual(reqsAt(v, 'companion:a'), []);
  }
});

// ── Waiting to be accepted, and done ──

const NOW = 1000 * REST_MS;
const ago = (ms) => NOW - ms;
const chat = (id, title, status, at) => ({ id: 'session:' + id, title, status, lastActivityAt: at, group: true });
const sentTask = (id, by, title, status, at, over = {}) => ['task:' + id, { id: 'task:' + id, kind: 'task', status, lastActivityAt: at, sentBy: `companion:${by}`, sentIn: { id: 'session:x', title, group: true }, ...over }];
const names = (list) => list.map((q) => q.name);
const said = (id, times) => ({ id: 'grp-' + id, members: [], ...times });

test('a group chat waits for the owner a while after the last thing in it, a chat or what was sent from one; not while something of it runs, waits or failed; never done by itself', () => {
  const gs = groups([{ key: 'g1', name: '报名页', bots: ['a', 'b'], colleagues: 0 }]);
  const old = REST_MS * 900;
  const at = (now, chats, ...tasks) => requirementView([], new Map([buddy('a', chats), buddy('b'), ...tasks]), gs, now);
  // The last thing in it counts, whichever it is: here the task, quiet by now or not.
  for (const over of [{}, { quiet: true }]) {
    const it = [[chat('l1', '报名页', 'done', ago(old))], sentTask('t', 'a', '报名页', 'done', ago(REST_MS), over)];
    let v = at(NOW - 1, ...it);
    assert.deepEqual([names(v.groups), v.past, v.state.get('grp-g1'), v.next], [['报名页'], [], 'open', NOW], 'and when that is, is known');
    assert.equal(v.last.get('grp-g1'), ago(REST_MS));
    v = at(NOW, ...it);
    assert.deepEqual([names(v.groups), v.past, v.state.get('grp-g1'), v.turn, v.next], [['报名页'], [], 'review', { review: ['grp-g1'], resume: [] }, Infinity]);
    assert.deepEqual([names(at(NOW + old, ...it).groups), at(NOW + old, ...it).past], [['报名页'], []], 'however long nobody says so');
  }
  const chatLast = at(NOW, [chat('l1', '报名页', 'idle', ago(5))], sentTask('t', 'a', '报名页', 'done', ago(old)));
  assert.deepEqual([chatLast.state.get('grp-g1'), chatLast.next], ['open', NOW - 5 + REST_MS]);
  // At work, waiting for the owner or failed, however long: in progress, and time alone will not change that.
  for (const status of ['running', 'awaiting', 'error']) {
    for (const v of [at(NOW, [chat('l1', '报名页', status, ago(old))]), at(NOW, [chat('l1', '报名页', 'done', ago(old))], sentTask('t', 'b', '报名页', status, ago(old)))]) {
      assert.deepEqual([v.state.get('grp-g1'), v.turn.review, v.next], ['open', [], Infinity], status);
    }
  }
  // Of two that rest the one that is over first says when to look again.
  const both = groups([{ key: 'g1', name: '报名页', bots: ['a'], colleagues: 0 }, { key: 'g2', name: '家庭群', bots: ['b'], colleagues: 0 }]);
  const two = requirementView([], new Map([buddy('a', [chat('l1', '报名页', 'done', ago(900))]), buddy('b', [chat('l2', '家庭群', 'done', ago(20))])]), both, NOW);
  assert.equal(two.next, ago(900) + REST_MS);
  // Nobody knows when it was: it stays.
  assert.equal(at(NOW, [{ ...chat('l1', '报名页', 'done'), lastActivityAt: undefined }]).state.get('grp-g1'), 'open');
});

test('accepted it is done until something new happens in it; then it is in progress, and waits once more', () => {
  const gs = groups([{ key: 'g1', name: '报名页', bots: ['a'], colleagues: 0 }]);
  const at = (times, status, last, now = NOW) => requirementView([said('g1', times)], new Map([buddy('a', [chat('l1', '报名页', status, last)])]), gs, now);
  for (const status of ['done', 'idle', 'awaiting', 'error']) {
    const v = at({ doneAt: ago(10) }, status, ago(10));
    assert.deepEqual([v.groups, names(v.past), v.past[0].doneAt, v.turn], [[], ['报名页'], ago(10), { review: [], resume: [] }], status);
    assert.deepEqual([names(at({ doneAt: ago(10) }, status, ago(9)).groups), at({ doneAt: ago(10) }, status, ago(9)).past], [['报名页'], []], `something new, ${status}`);
  }
  assert.equal(at({ doneAt: ago(10) }, 'running', ago(20)).state.get('grp-g1'), 'open');
  assert.deepEqual(names(at({ doneAt: ago(10) }, 'done', undefined).past), ['报名页'], 'nobody knows when the last of it was');
  const later = at({ doneAt: ago(REST_MS * 9) }, 'done', ago(REST_MS));
  assert.deepEqual([later.state.get('grp-g1'), later.turn.review], ['review', ['grp-g1']]);
  // Waiting as /kv says, since something over after the last thing in it; and back once somebody works on it.
  assert.deepEqual([at({ reviewAt: ago(5) }, 'done', ago(REST_MS)).state.get('grp-g1'), at({ reviewAt: ago(5) }, 'done', ago(REST_MS)).turn.review], ['review', []]);
  assert.deepEqual([at({ reviewAt: ago(5) }, 'running', ago(1)).state.get('grp-g1'), at({ reviewAt: ago(5) }, 'running', ago(9)).turn.resume], ['open', ['grp-g1']]);
  assert.deepEqual([at({ reviewAt: ago(5) }, 'done', ago(1)).state.get('grp-g1'), at({ reviewAt: ago(5) }, 'done', ago(1)).next], ['open', ago(1) + REST_MS], 'more was said since');
  // The word on another group is none on this one, and it is no requirement of the owner's.
  const other = requirementView([said('g2', { doneAt: NOW })], new Map([buddy('a', [chat('l1', '报名页', 'done', ago(10))])]), gs, NOW);
  assert.deepEqual([names(other.groups), other.list, other.past], [['报名页'], [], []]);
});

test('asked to go on it is in progress: what was said before does not count, and when nobody says a word there it waits again', () => {
  const gs = groups([{ key: 'g1', name: '报名页', bots: ['a'], colleagues: 0 }]);
  const at = (since, status, last) => { const v = requirementView([said('g1', { since })], new Map([buddy('a', status ? [chat('l1', '报名页', status, last)] : [])]), gs, NOW); return [v.state.get('grp-g1'), v.turn.review, v.next]; };
  const none = [ago(9), 'done', ago(REST_MS * 9)];
  assert.deepEqual(at(...none), ['open', [], ago(9) + NO_WORD_MS]);
  assert.deepEqual(at(ago(9), ''), ['open', [], ago(9) + NO_WORD_MS], 'nobody of it in the office');
  assert.deepEqual(at(ago(NO_WORD_MS), 'done', ago(NO_WORD_MS * 2)), ['review', ['grp-g1'], Infinity]);
  // Somebody is at it, or was: from then on as always.
  assert.deepEqual(at(ago(NO_WORD_MS), 'running', ago(NO_WORD_MS * 2)), ['open', [], Infinity]);
  assert.deepEqual(at(ago(NO_WORD_MS * 2), 'done', ago(REST_MS - 1)), ['open', [], NOW + 1]);
  assert.deepEqual(at(ago(NO_WORD_MS * 2), 'done', ago(REST_MS)), ['review', ['grp-g1'], Infinity]);
});

test('one the owner has yet to accept is there as well when nothing of it is in the office any more, as long as its name is known', () => {
  const gs = groups([{ key: 'g1', name: '报名页', bots: ['a'], colleagues: 0 }]);
  const v = requirementView([said('g1', { reviewAt: ago(5) }), said('g9', { reviewAt: ago(5) })], new Map([buddy('a')]), gs, NOW);
  assert.deepEqual([names(v.groups), v.state.get('grp-g1'), v.counts.get('grp-g1').total, v.members.get('grp-g1')], [['报名页'], 'review', 0, ['companion:a']]);
  assert.deepEqual(names(requirementView([said('g1', { doneAt: ago(5) })], new Map(), gs, NOW).past), ['报名页']);
});

test('a done group chat: out of its buddies\' marks and light, still there for its own things; the last one first', () => {
  const entities = new Map([
    buddy('a', [chat('l1', '报名页', 'running', ago(1)), chat('l2', '家庭群', 'done', ago(REST_MS * 3)), chat('l3', '核对', 'done', ago(REST_MS * 5))]),
    buddy('b', [chat('l4', '读书会', 'done', ago(REST_MS * 2))]),
    sentTask('t', 'a', '家庭群', 'done', ago(REST_MS * 4), { quiet: true }),
  ]);
  const gs = groups([{ key: 'g2', name: '家庭群', bots: ['a'], colleagues: 0 }, { key: 'g1', name: '报名页', bots: ['a', 'b'], colleagues: 0 }, { key: 'g3', name: '读书会', bots: ['b'], colleagues: 0 }]);
  const v = requirementView([said('g2', { doneAt: ago(30) }), said('g3', { doneAt: ago(20) })], entities, gs, NOW);
  assert.deepEqual([names(v.groups), names(v.past)], [['报名页'], ['读书会', '家庭群']]);
  // A buddy: only what is not done.
  assert.deepEqual(names(v.buddyReqs.get('companion:a')), ['报名页']);
  assert.ok(!v.buddyReqs.has('companion:b'), 'only in a done one: no mark');
  assert.deepEqual([names(v.buddyGroups.get('companion:a')), names(v.buddyGroups.get('companion:b'))], [['报名页'], ['报名页']]);
  assert.deepEqual(names(reqsAt(v, 'companion:a')), ['报名页']);
  // Its own things still say where they are from, and light the rest of it.
  assert.deepEqual([names(reqsAt(v, 'task:t')), names(v.laneGroups.get('session:l2'))], [['家庭群'], ['家庭群']]);
  assert.deepEqual([v.members.get('grp-g2'), v.counts.get('grp-g2').total], [['companion:a', 'task:t'], 3]);
  assert.equal(reqById(v, 'grp-g2'), v.past[1]);
  // With no telling which group it is, the one that is not done comes first.
  assert.deepEqual(names(v.laneGroups.get('session:l3')), ['报名页', '家庭群']);
});
