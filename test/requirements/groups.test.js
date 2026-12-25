// Group chats (src/requirements/groups.js) and how they join the requirements' view (requirements.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GROUPS_MAX, GROUP_NAME_MAX, GROUP_BOTS_MAX, groupKey, cleanGroupName, groupFromDetail, groupsFromChats, validateGroups, withAsked, laneGroupKeys, laneName, laneTitle, sentGroupKeys, sentGroupName, withPieces } from '../../src/requirements/groups.js';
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
  assert.equal(laneTitle('群聊·阿杏 · 报名 · 第二期'), '报名 · 第二期', 'all of what comes after it');
  assert.equal(laneTitle('Group A · tables · Saturday'), 'Group A · tables · Saturday', 'somebody’s own words, not that beginning');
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

/** The id of a conversation's own piece of work in a group chat, and what is kept of some (entity id → times). */
const piece = (entity, group = 'g1') => `grp-${group}/${reqMemberKey(entity)}`;
const kept = (group, pieces, more = {}) => said(group, { ...more, pieces: Object.fromEntries(Object.entries(pieces).map(([entity, x]) => [reqMemberKey(entity), x])) });
/** How the pieces of a group chat stand: 'task:a open, …'; one that left the office goes by its key. */
const stand = (v, group = 'g1') => (v.pieces.get('grp-' + group) || []).map((p) => `${p.entity || p.id.split('/')[1]} ${p.state}`).join(', ');
const PAGE = groups([{ key: 'g1', name: '报名页', bots: ['a', 'b'], colleagues: 0 }]);

test('every conversation of a group chat stands for itself: it waits for the owner a while after the last thing in it, not while it runs, waits or failed, and whatever the others do', () => {
  const old = REST_MS * 900;
  const at = (now, chats, ...tasks) => requirementView([], new Map([buddy('a', chats), buddy('b'), ...tasks]), PAGE, now);
  for (const over of [{}, { quiet: true }]) {
    const it = [[chat('l1', '报名页', 'done', ago(old))], sentTask('t', 'a', '报名页', 'done', ago(REST_MS), over)];
    let v = at(NOW - 1, ...it);
    assert.deepEqual([stand(v), v.state.get('grp-g1'), v.next, v.turn.review], ['session:l1 review, task:t open', 'open', NOW, []], 'the group is in progress while anything of it is, and when that is over is known');
    v = at(NOW, ...it);
    assert.deepEqual([names(v.groups), v.past, stand(v), v.state.get('grp-g1'), v.next], [['报名页'], [], 'session:l1 review, task:t review', 'review', Infinity]);
    // What was sent out is kept as waiting; what was only said in the group is not.
    assert.deepEqual(v.turn, { review: [piece('task:t')], resume: [] });
    assert.deepEqual([names(at(NOW + old, ...it).groups), at(NOW + old, ...it).past], [['报名页'], []], 'however long nobody says so');
  }
  // At work, waiting for the owner or failed, however long: in progress, and time alone will not change that. The other one waits all the same.
  for (const status of ['running', 'awaiting', 'error']) {
    const v = at(NOW, [chat('l1', '报名页', status, ago(old))], sentTask('t', 'b', '报名页', 'done', ago(old)));
    assert.deepEqual([stand(v), v.state.get('grp-g1'), v.next], [`session:l1 open, task:t review`, 'open', Infinity], status);
  }
  // Of two that rest the one that is over first says when to look again.
  assert.equal(at(NOW, [chat('l1', '报名页', 'done', ago(900)), chat('l2', '报名页', 'done', ago(20))]).next, ago(900) + REST_MS);
  // Nobody knows when it was: it stays.
  assert.equal(stand(at(NOW, [{ ...chat('l1', '报名页', 'done'), lastActivityAt: undefined }])), 'session:l1 open');
});

test('accepted, one is done until something new happens in it, and the others are what they were; the group is done once all of it is', () => {
  const at = (pieces, status, last, more = [], now = NOW) => requirementView([kept('g1', pieces)], new Map([buddy('a'), buddy('b'), sentTask('t', 'a', '报名页', status, last), ...more]), PAGE, now);
  const other = sentTask('u', 'b', '报名页', 'done', ago(REST_MS * 3));
  for (const status of ['done', 'idle', 'awaiting', 'error']) {
    const v = at({ 'task:t': { doneAt: ago(10) } }, status, ago(10));
    assert.deepEqual([v.groups, names(v.past), v.past[0].doneAt, stand(v), v.turn], [[], ['报名页'], ago(10), 'task:t done', { review: [], resume: [] }], status);
    assert.deepEqual([v.pieces.get('grp-g1')[0].doneAt, v.pieces.get('grp-g1')[0].id], [ago(10), piece('task:t')]);
    assert.equal(stand(at({ 'task:t': { doneAt: ago(10) } }, status, ago(9))), 'task:t open', `something new, ${status}`);
    const both = at({ 'task:t': { doneAt: ago(10) } }, status, ago(10), [other]);
    assert.deepEqual([names(both.groups), both.past, stand(both), both.state.get('grp-g1'), both.groups[0].doneAt], [['报名页'], [], 'task:t done, task:u review', 'review', 0]);
  }
  assert.equal(stand(at({ 'task:t': { doneAt: ago(10) } }, 'running', ago(20))), 'task:t open');
  assert.equal(stand(at({ 'task:t': { doneAt: ago(10) } }, 'done', undefined)), 'task:t done', 'nobody knows when the last of it was');
  const later = at({ 'task:t': { doneAt: ago(REST_MS * 9) } }, 'done', ago(REST_MS));
  assert.deepEqual([stand(later), later.turn.review], ['task:t review', [piece('task:t')]]);
  // Waiting as /kv says, since something over after the last thing in it; and back once somebody works on it, or more was said.
  const waits = { 'task:t': { reviewAt: ago(5) } };
  assert.deepEqual([stand(at(waits, 'done', ago(REST_MS))), at(waits, 'done', ago(REST_MS)).turn.review], ['task:t review', []]);
  assert.deepEqual([stand(at(waits, 'running', ago(9))), at(waits, 'running', ago(9)).turn.resume], ['task:t open', [piece('task:t')]]);
  assert.deepEqual([stand(at(waits, 'done', ago(1))), at(waits, 'done', ago(1)).next], ['task:t open', ago(1) + REST_MS]);
  // The word on another group is none on this one, and it is no requirement of the owner's.
  const elsewhere = requirementView([kept('g2', { 'task:t': { doneAt: NOW } })], new Map([buddy('a'), sentTask('t', 'a', '报名页', 'done', ago(REST_MS))]), PAGE, NOW);
  assert.deepEqual([names(elsewhere.groups), elsewhere.list, elsewhere.past, stand(elsewhere)], [['报名页'], [], [], 'task:t review']);
});

test('asked to go on one is in progress: what was said before does not count, and when nobody says a word in it it waits again', () => {
  const at = (since, status, last) => { const v = requirementView([kept('g1', { 'task:t': { since } })], new Map([buddy('a'), ...(status ? [sentTask('t', 'a', '报名页', status, last)] : [])]), PAGE, NOW); return [stand(v).split(' ').at(-1), v.turn.review, v.next]; };
  assert.deepEqual(at(ago(9), 'done', ago(REST_MS * 9)), ['open', [], ago(9) + NO_WORD_MS]);
  assert.deepEqual(at(ago(9), ''), ['open', [], ago(9) + NO_WORD_MS], 'not in the office');
  assert.deepEqual(at(ago(NO_WORD_MS), 'done', ago(NO_WORD_MS * 2)), ['review', [piece('task:t')], Infinity]);
  // Somebody is at it, or was: from then on as always.
  assert.deepEqual(at(ago(NO_WORD_MS), 'running', ago(NO_WORD_MS * 2)), ['open', [], Infinity]);
  assert.deepEqual(at(ago(NO_WORD_MS * 2), 'done', ago(REST_MS - 1)), ['open', [], NOW + 1]);
  assert.deepEqual(at(ago(NO_WORD_MS * 2), 'done', ago(REST_MS)), ['review', [piece('task:t')], Infinity]);
});

test('what a buddy\'s chat in the group sent out stands for it, wherever that is sorted; the chat is there by itself while somebody is at it and for what is said after all of that was accepted', () => {
  const lane = (status, at) => buddy('a', [chat('l1', '报名页', status, at)]);
  const from = (id, status, at) => sentTask(id, 'a', '报名页', status, at, { sentIn: { id: 'session:l1', title: '报名页', group: true, key: 'g1' } });
  const at = (list, ...them) => requirementView(list, new Map(them), PAGE, NOW);
  const quiet = lane('done', ago(REST_MS * 2));
  const task = from('t', 'done', ago(REST_MS * 3));
  assert.equal(stand(at([], quiet, task)), 'task:t review', 'one thing to accept');
  assert.equal(stand(at([], quiet, from('t', 'running', ago(0)))), 'task:t open', 'and none while that is at work');
  for (const status of ['running', 'awaiting', 'error']) assert.equal(stand(at([], lane(status, ago(5)), task)), 'session:l1 open, task:t review', status);
  // Accepted after the last word in the chat: that was accepted with it. What is said there from then on is new, unless something else it sent out goes on.
  const done = kept('g1', { 'task:t': { doneAt: ago(REST_MS * 2) } });
  assert.equal(stand(at([done], quiet, task)), 'task:t done');
  assert.equal(stand(at([done], lane('done', ago(REST_MS)), task)), 'session:l1 review, task:t done');
  assert.equal(stand(at([done], lane('done', ago(REST_MS)), task, from('u', 'running', ago(0)))), 'task:t done, task:u open');
  // What the owner said of the chat itself holds.
  assert.equal(stand(at([kept('g1', { 'session:l1': { doneAt: ago(1) } })], quiet, task)), 'session:l1 done, task:t review');
  // Put in a requirement, it stands for the chat from there, also once that was accepted.
  const req = { id: 'aaaa1111', name: '需求', color: 'rose', members: [reqMemberKey('task:t')], createdAt: 1 };
  assert.deepEqual([stand(at([req], quiet, task)), at([req], quiet, task).groups], ['', []]);
  assert.deepEqual([stand(at([{ ...req, doneAt: ago(5) }], quiet, task)), at([{ ...req, doneAt: ago(5) }], quiet, task).groups], ['', []], 'accepted with the requirement, not once more');
  assert.equal(stand(at([{ ...req, doneAt: ago(REST_MS * 5) }], quiet, task)), 'task:t review', 'it went on since');
  // From the group itself, or from a chat that is somewhere else: nothing here that it could stand for.
  assert.equal(stand(at([], quiet, sentTask('v', 'a', '报名页', 'done', ago(REST_MS)))), 'session:l1 review, task:v review');
});

test('one that something is kept of stays on the list when it left the office, as long as its group\'s name is known; not one that is in a requirement by now', () => {
  const office = new Map([buddy('a')]);
  const list = [kept('g1', { 'task:t': { reviewAt: ago(5) }, 'task:u': { doneAt: ago(9) } }), kept('g9', { 'task:x': { reviewAt: ago(5) } })];
  const v = requirementView(list, office, PAGE, NOW);
  assert.deepEqual([names(v.groups), v.state.get('grp-g1'), v.counts.get('grp-g1').total, v.members.get('grp-g1')], [['报名页'], 'review', 0, ['companion:a']]);
  assert.deepEqual(v.pieces.get('grp-g1').map(({ id, entity, state, doneAt }) => [id, entity, state, doneAt]), [[piece('task:t'), '', 'review', 0], [piece('task:u'), '', 'done', ago(9)]]);
  // By what was noted of it the group is known also when nobody of it is here.
  const noted = new Map([[piece('task:x', 'g9'), { entity: 'task:x', title: '集合时间', group: '春游' }]]);
  assert.deepEqual(names(requirementView(list, office, withPieces(PAGE, noted), NOW).groups).sort(), ['报名页', '春游'].sort());
  assert.deepEqual([withPieces(PAGE, new Map()), withPieces(PAGE, new Map([[piece('task:t'), { group: '旧名字' }]]))], [PAGE, PAGE]);
  assert.deepEqual(withPieces(null, noted).items, [{ key: 'g9', name: '春游', bots: [], colleagues: 0 }]);
  const req = { id: 'aaaa1111', name: '需求', color: 'rose', members: [reqMemberKey('task:t')], createdAt: 1 };
  assert.equal(stand(requirementView([req, ...list], office, PAGE, NOW)), `${reqMemberKey('task:u')} done`);
  assert.equal(stand(requirementView([{ ...req, doneAt: ago(1) }, ...list], office, PAGE, NOW)), `${reqMemberKey('task:u')} done`);
});

test('a group chat that was accepted as a whole, as an earlier version kept it: what was over by then is done, and what went on since is not', () => {
  const list = [said('g1', { doneAt: ago(REST_MS * 4) })];
  const v = requirementView(list, new Map([buddy('a'), sentTask('t', 'a', '报名页', 'done', ago(REST_MS * 5)), sentTask('u', 'a', '报名页', 'done', ago(REST_MS * 3))]), PAGE, NOW);
  assert.deepEqual([stand(v), v.turn.review], ['task:t done, task:u review', [piece('task:u')]]);
  // The owner's word on one of them goes before that.
  const back = requirementView([{ ...list[0], ...kept('g1', { 'task:t': { reviewAt: ago(1) } }, { doneAt: ago(REST_MS * 4) }) }], new Map([buddy('a'), sentTask('t', 'a', '报名页', 'done', ago(REST_MS * 5))]), PAGE, NOW);
  assert.equal(stand(back), 'task:t review');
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
