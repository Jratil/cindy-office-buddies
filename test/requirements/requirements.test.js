// Requirements (src/requirements/requirements.js): what is kept, the changes the page makes, and what each one lights in the office.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  REQ_MAX, REQ_DONE_MAX, REQ_NAME_MAX, REQ_MEMBERS_MAX, REQ_COLORS, REQ_HEX, reqMemberKey, cleanReqName, validateRequirements,
  nextReqColor, newReqId, applyReqOp, linkedRequirements, reqAssignable, requirementView, reqsAt, openReqs, doneReqs, REST_MS, pieceOf, PIECES_MAX,
} from '../../src/requirements/requirements.js';
import { GROUPS_MAX } from '../../src/requirements/groups.js';

const key = reqMemberKey;
const req = (id, name, members = [], color = 'teal') => ({ id, name, color, members: members.map(key), createdAt: 1 });

test('a conversation or task is kept as a short hash of its id: never the id itself', () => {
  for (const id of ['task:demo-t1', 'session:abc', 'session:dev-2::s5', 'session:' + 'x'.repeat(300)]) {
    const k = key(id);
    assert.match(k, /^[0-9a-z]{1,7}$/);
    assert.equal(key(id), k, 'the same every time');
    assert.ok(!id.includes(k) || k.length < 4, 'not a piece of the id');
  }
  assert.notEqual(key('task:a'), key('task:b'));
  const list = applyReqOp([], { kind: 'add', id: 'abcd1234', name: '演示', members: ['task:kite-tracker-7', 'session:plain-notes'] });
  const text = JSON.stringify(list);
  assert.ok(!text.includes('kite') && !text.includes('plain'), text);
});

test('names: one line, trimmed, at most 40 characters, nothing else', () => {
  assert.equal(cleanReqName('  暗色主题\n上线\t '), '暗色主题 上线');
  assert.equal(cleanReqName('a\u2028b\u0000c'), 'a b c');
  assert.equal([...cleanReqName('字'.repeat(60))].length, REQ_NAME_MAX);
  assert.equal(cleanReqName('😀'.repeat(50)), '😀'.repeat(REQ_NAME_MAX), 'counted by characters, not halves of one');
  for (const odd of [null, undefined, 7, {}, [], '   ', '\n\t']) assert.equal(cleanReqName(odd), '', String(odd));
});

test('read back: only what is well formed; ids unique; a key in one requirement only; colours known; limits kept', () => {
  assert.deepEqual(validateRequirements(null), []);
  assert.deepEqual(validateRequirements({ id: 'abcd' }), []);
  const ok = req('abcd1234', '演示视频', ['task:a', 'task:b']);
  const list = validateRequirements([
    ok,
    { ...ok }, // the same id again
    { id: 'BAD!', name: 'x', members: [] },
    { id: 'efgh5678', name: '  ', members: [] }, // no name left
    { id: 'ijkl9012', name: '第二个', color: 'neon', members: [key('task:b'), key('task:c'), 'NOT A KEY', 42, key('task:c')] },
    'junk',
    null,
    [ok],
  ]);
  assert.deepEqual(list.map((q) => q.id), ['abcd1234', 'ijkl9012']);
  assert.equal(list[1].color, REQ_COLORS[0], 'an unknown colour: the first');
  assert.deepEqual(list[1].members, [key('task:c')], 'task:b stays in the first; junk and repeats dropped');
  assert.equal(list[0].createdAt, 1);
  assert.equal(validateRequirements([{ id: 'abcd', name: 'x', members: [], createdAt: -5 }])[0].createdAt, 0);
  const many = Array.from({ length: REQ_MAX + 9 }, (_, i) => ({ id: 'req' + String(i).padStart(4, '0'), name: 'n' + i, members: [] }));
  assert.equal(validateRequirements(many).length, REQ_MAX);
  const big = { id: 'bigg0000', name: 'big', members: Array.from({ length: REQ_MEMBERS_MAX + 50 }, (_, i) => key('task:' + i)) };
  assert.equal(validateRequirements([big])[0].members.length, REQ_MEMBERS_MAX);
});

test('colours: six, none a status colour or the group chats\' violet; a new requirement takes one used least', () => {
  assert.equal(REQ_COLORS.length, 6);
  for (const c of REQ_COLORS) assert.match(REQ_HEX[c], /^#[0-9a-f]{6}$/);
  assert.ok(!REQ_COLORS.map((c) => REQ_HEX[c]).includes('#8a63d2'), "not the group chats' violet");
  assert.equal(nextReqColor([]), REQ_COLORS[0]);
  assert.equal(nextReqColor([req('aaaa', 'a', [], 'teal')]), 'rose');
  assert.equal(nextReqColor(REQ_COLORS.map((c, i) => req('req' + i, 'n', [], c))), REQ_COLORS[0], 'all used once: from the start again');
  assert.equal(nextReqColor([req('aaaa', 'a', [], 'rose'), req('bbbb', 'b', [], 'rose')]), 'teal');
});

test('new ids are short and readable back', () => {
  const id = newReqId(1_800_000_000_000, 0.5);
  assert.match(id, /^[0-9a-z]{4,12}$/);
  assert.deepEqual(validateRequirements([{ id, name: 'x', members: [] }]).map((q) => q.id), [id]);
  assert.notEqual(newReqId(1_800_000_000_000, 0.1), newReqId(1_800_000_000_000, 0.2));
});

test('changes: add, rename, colour, remove; nothing changed gives back the same list', () => {
  let list = [];
  list = applyReqOp(list, { kind: 'add', id: 'aaaa1111', name: ' 暗色主题上线 ', now: 5, members: ['task:a'] });
  assert.deepEqual(list, [{ id: 'aaaa1111', name: '暗色主题上线', color: 'teal', members: [key('task:a')], createdAt: 5 }]);
  const same = (op) => assert.equal(applyReqOp(list, op), list, JSON.stringify(op));
  same({ kind: 'add', id: 'aaaa1111', name: '又一个' }); // the id is taken
  same({ kind: 'add', id: 'bbbb2222', name: '   ' });
  same({ kind: 'add', id: 'BAD', name: 'x' });
  same({ kind: 'rename', id: 'aaaa1111', name: '暗色主题上线' });
  same({ kind: 'rename', id: 'nope0000', name: 'x' });
  same({ kind: 'rename', id: 'aaaa1111', name: '' });
  same({ kind: 'color', id: 'aaaa1111', color: 'teal' });
  same({ kind: 'color', id: 'aaaa1111', color: 'violet' });
  same({ kind: 'remove', id: 'nope0000' });
  same({ kind: 'what' });
  same(null);
  list = applyReqOp(list, { kind: 'add', id: 'bbbb2222', name: '宣传视频', members: ['task:a', 'task:b'] });
  assert.equal(list[1].color, 'rose');
  assert.deepEqual(list[0].members, [], 'task:a moved to the new one');
  assert.deepEqual(list[1].members, [key('task:a'), key('task:b')]);
  list = applyReqOp(list, { kind: 'rename', id: 'bbbb2222', name: '宣传片' });
  list = applyReqOp(list, { kind: 'color', id: 'bbbb2222', color: 'olive' });
  assert.deepEqual([list[1].name, list[1].color], ['宣传片', 'olive']);
  list = applyReqOp(list, { kind: 'remove', id: 'aaaa1111' });
  assert.deepEqual(list.map((q) => q.id), ['bbbb2222']);
  const full = Array.from({ length: REQ_MAX }, (_, i) => req('req' + String(i).padStart(4, '0'), 'n'));
  assert.equal(applyReqOp(full, { kind: 'add', id: 'zzzz9999', name: 'one more' }), full, 'full');
});

test('assign: into a requirement and out of any other; null takes it out; the same place changes nothing', () => {
  let list = [req('aaaa1111', 'A', ['task:a']), req('bbbb2222', 'B')];
  const moved = applyReqOp(list, { kind: 'assign', entityId: 'task:a', id: 'bbbb2222' });
  assert.deepEqual(moved.map((q) => q.members), [[], [key('task:a')]]);
  assert.equal(applyReqOp(moved, { kind: 'assign', entityId: 'task:a', id: 'bbbb2222' }), moved);
  assert.equal(applyReqOp(moved, { kind: 'assign', entityId: 'task:a', id: 'gone0000' }), moved, 'no such requirement');
  const out = applyReqOp(moved, { kind: 'assign', entityId: 'task:a', id: null });
  assert.deepEqual(out.map((q) => q.members), [[], []]);
  assert.equal(applyReqOp(out, { kind: 'assign', entityId: 'task:a', id: null }), out, 'in none already');
  assert.equal(applyReqOp(out, { kind: 'assign', entityId: '', id: 'aaaa1111' }), out);
  list = [req('aaaa1111', 'A', Array.from({ length: REQ_MEMBERS_MAX }, (_, i) => 'task:' + i))];
  assert.equal(applyReqOp(list, { kind: 'assign', entityId: 'task:new', id: 'aaaa1111' }), list, 'full');
});

test('members from the picker: the ticked ones of those listed; others listed elsewhere move; ones not listed stay', () => {
  const list = [req('aaaa1111', 'A', ['task:a', 'task:gone']), req('bbbb2222', 'B', ['task:b', 'task:c'])];
  const listed = ['task:a', 'task:b', 'task:c', 'task:d'];
  const next = applyReqOp(list, { kind: 'members', id: 'aaaa1111', want: ['task:b', 'task:d', 'task:x'], listed });
  assert.deepEqual(next[0].members, [key('task:gone'), key('task:b'), key('task:d')], 'task:a unticked; task:x was not listed');
  assert.deepEqual(next[1].members, [key('task:c')], 'task:b moved over');
  assert.equal(applyReqOp(next, { kind: 'members', id: 'aaaa1111', want: ['task:b', 'task:d'], listed }), next, 'the same ticks');
  assert.equal(applyReqOp(next, { kind: 'members', id: 'nope0000', want: [], listed }), next);
  // Room for one more only: the one that gets in leaves the other requirement; the other stays there.
  const almost = Array.from({ length: REQ_MEMBERS_MAX - 1 }, (_, i) => 'task:x' + i);
  const tight = [req('aaaa1111', 'A', almost), req('bbbb2222', 'B', ['task:p', 'task:q'])];
  const capped = applyReqOp(tight, { kind: 'members', id: 'aaaa1111', want: [...almost, 'task:p', 'task:q'], listed: [...almost, 'task:p', 'task:q'] });
  assert.equal(capped[0].members.length, REQ_MEMBERS_MAX);
  assert.ok(capped[0].members.includes(key('task:p')) && !capped[0].members.includes(key('task:q')));
  assert.deepEqual(capped[1].members, [key('task:q')], 'not left in neither');
});

test('the view: which task or conversation is in which, who to light, and how many are where', () => {
  const entities = new Map([
    ['task:a', { id: 'task:a', kind: 'task', status: 'running' }],
    ['task:b', { id: 'task:b', kind: 'task', status: 'idle', quiet: true }],
    ['session:s', { id: 'session:s', kind: 'session', status: 'awaiting' }],
    ['session:w', { id: 'session:w', kind: 'worker', status: 'running' }],
    ['companion:x', { id: 'companion:x', kind: 'companion', status: 'running', sideChats: [{ id: 'session:g1', status: 'running' }, { id: 'session:g2', status: 'error' }] }],
    ['companion:y', { id: 'companion:y', kind: 'companion', status: 'idle', sideChats: [] }],
  ]);
  const list = [req('aaaa1111', 'A', ['task:a', 'session:g1', 'session:w', 'companion:x']), req('bbbb2222', 'B', ['session:s', 'task:b', 'session:g2', 'task:gone'])];
  const v = requirementView(list, entities);
  assert.equal(v.byEntity.get('task:a').id, 'aaaa1111');
  assert.equal(v.byEntity.get('session:g1').id, 'aaaa1111', "a buddy's chat");
  assert.ok(!v.byEntity.has('session:w') && !v.byEntity.has('companion:x'), 'a specialist or a buddy as such is in none');
  assert.deepEqual(v.members.get('aaaa1111'), ['task:a', 'companion:x']);
  assert.deepEqual(v.members.get('bbbb2222'), ['task:b', 'session:s', 'companion:x']);
  assert.deepEqual(v.buddyReqs.get('companion:x').map((q) => q.id), ['aaaa1111', 'bbbb2222'], 'in list order');
  assert.deepEqual(v.counts.get('bbbb2222'), { running: 0, awaiting: 1, error: 1, done: 0, idle: 1, total: 3 }, 'the gone one not counted');
  assert.deepEqual(reqsAt(v, 'task:a').map((q) => q.id), ['aaaa1111']);
  assert.deepEqual(reqsAt(v, 'companion:x').map((q) => q.id), ['aaaa1111', 'bbbb2222']);
  assert.deepEqual(reqsAt(v, 'companion:y'), []);
  assert.deepEqual(reqsAt(v, 'session:w'), []);
  assert.deepEqual(reqsAt(null, 'task:a'), []);
  assert.ok(reqAssignable(entities.get('task:a')) && reqAssignable(entities.get('session:s')));
  assert.ok(!reqAssignable(entities.get('session:w')) && !reqAssignable(entities.get('companion:x')) && !reqAssignable(null));
  const empty = requirementView([], entities);
  assert.equal(empty.byEntity.size, 0);
});

// ── Waiting to be accepted, and done ──
const done = (id, name, members, doneAt, color = 'teal') => ({ ...req(id, name, members, color), doneAt });
const waiting = (id, name, members, reviewAt) => ({ ...req(id, name, members), reviewAt });
const ids = (list) => list.map((q) => q.id);

test('its work over it waits, still the owner\'s to accept; only accepted it is done, with what was in it; goes on after all: as it was', () => {
  let list = applyReqOp([], { kind: 'add', id: 'aaaa1111', name: '春节装饰', now: 5, members: ['task:a', 'session:b'] });
  list = applyReqOp(list, { kind: 'add', id: 'bbbb2222', name: '宣传片', now: 6 });
  const over = applyReqOp(list, { kind: 'review', ids: ['aaaa1111', 'nope0000'], now: 900 });
  assert.deepEqual([over[0].reviewAt, over[1].reviewAt, over[0].doneAt], [900, undefined, undefined]);
  assert.deepEqual([ids(openReqs(over)), doneReqs(over)], [['aaaa1111', 'bbbb2222'], []], 'not done yet: its conversations are its own');
  assert.equal(applyReqOp(over, { kind: 'review', ids: ['aaaa1111'], now: 950 }), over, 'waits already, since then');
  assert.deepEqual(applyReqOp(over, { kind: 'resume', ids: ['aaaa1111', 'bbbb2222'] }), list);
  assert.equal(applyReqOp(list, { kind: 'resume', ids: ['aaaa1111'] }), list);
  const fin = applyReqOp(over, { kind: 'accept', ids: ['aaaa1111', 'nope0000'], now: 1000.4 });
  assert.deepEqual([fin[0].doneAt, 'reviewAt' in fin[0]], [1000, false]);
  assert.deepEqual(fin[0].members, [key('task:a'), key('session:b')]);
  assert.deepEqual([ids(openReqs(fin)), ids(doneReqs(fin))], [['bbbb2222'], ['aaaa1111']]);
  assert.equal(applyReqOp(fin, { kind: 'accept', ids: ['aaaa1111'], now: 2000 }), fin, 'done already');
  assert.equal(applyReqOp(fin, { kind: 'review', ids: ['aaaa1111'], now: 2000 }), fin, 'and nothing makes it wait again by itself');
  // Several at once; at once taken back, each as it was and where it was.
  const all = applyReqOp(over, { kind: 'accept', ids: ['aaaa1111', 'bbbb2222'], now: 1000 });
  assert.equal(openReqs(all).length, 0);
  assert.deepEqual(applyReqOp(all, { kind: 'unaccept', was: [{ id: 'aaaa1111', reviewAt: 900 }, { id: 'bbbb2222', reviewAt: 0 }] }), over);
  assert.equal(applyReqOp(over, { kind: 'unaccept', was: [{ id: 'aaaa1111', reviewAt: 900 }] }), over);
  for (const odd of [undefined, 'aaaa1111', [null, 7]]) for (const kind of ['review', 'resume', 'accept']) assert.equal(applyReqOp(list, { kind, ids: odd, now: 1 }), list);
  assert.equal(applyReqOp(all, { kind: 'unaccept', was: [null, 'x'] }), all);
  assert.ok(Math.abs(applyReqOp(list, { kind: 'accept', ids: ['bbbb2222'] })[1].doneAt - Date.now()) < 5000, 'now, when not given');
});

test('there is more to do: from then on its work counts anew, whoever gets it with it; without what is in another by now; not when there is no room', () => {
  const list = [done('aaaa1111', '春节装饰', ['task:a', 'task:b'], 1000, 'rose'), req('bbbb2222', '宣传片', ['task:b'])];
  const back = applyReqOp(list, { kind: 'again', id: 'aaaa1111', now: 5000, members: ['session:new', 'task:b'] });
  assert.deepEqual(back[0], { ...req('aaaa1111', '春节装饰', ['task:a', 'session:new'], 'rose'), since: 5000 }, 'its colour kept, task:b is in another one now');
  assert.equal(back[1], list[1]);
  const wait = [waiting('aaaa1111', 'a', ['task:a'], 900)];
  assert.deepEqual(applyReqOp(wait, { kind: 'again', id: 'aaaa1111', now: 1200 }), [{ ...req('aaaa1111', 'a', ['task:a']), since: 1200 }]);
  assert.deepEqual(applyReqOp([req('aaaa1111', 'a')], { kind: 'again', id: 'aaaa1111', now: 1200, members: ['task:n'] }), [{ ...req('aaaa1111', 'a', ['task:n']), since: 1200 }], 'handed out while it is in progress');
  // No room among those not done: it stays done. One that waits has its room.
  const full = Array.from({ length: REQ_MAX }, (_, i) => req('open' + String(i).padStart(4, '0'), 'n'));
  const late = [done('aaaa1111', 'a', [], 1000), ...full];
  assert.equal(applyReqOp(late, { kind: 'again', id: 'aaaa1111', now: 5000 }), late);
  assert.equal(applyReqOp([...full.slice(1), wait[0]], { kind: 'again', id: 'aaaa1111', now: 5000 }).at(-1).since, 5000);
  // Those waiting take room, the done ones none.
  assert.equal(applyReqOp([...full.slice(1), wait[0]], { kind: 'add', id: 'cccc3333', name: '新的' }).length, REQ_MAX);
  const many = Array.from({ length: REQ_DONE_MAX }, (_, i) => done('done' + String(i).padStart(4, '0'), 'n', [], i + 1));
  assert.equal(applyReqOp(many, { kind: 'add', id: 'cccc3333', name: '新的' }).length, REQ_DONE_MAX + 1);
});

test('what came out of its work joins it: only what is in none, never one that is done, as many as there is room for', () => {
  const list = [req('aaaa1111', 'a', ['task:a']), waiting('bbbb2222', 'b', ['task:b'], 5), done('cccc3333', 'c', ['task:c'], 9)];
  const joined = applyReqOp(list, { kind: 'join', id: 'aaaa1111', members: ['task:n', 'task:b', 'task:a', 'task:c', 'task:n'] });
  assert.deepEqual(joined[0].members, [key('task:a'), key('task:n'), key('task:c')], 'one of a done one is free');
  assert.deepEqual(joined.slice(1), list.slice(1));
  assert.deepEqual(applyReqOp(list, { kind: 'join', id: 'bbbb2222', members: ['task:n'] })[1].members, [key('task:b'), key('task:n')]);
  for (const [id, members] of [['cccc3333', ['task:n']], ['aaaa1111', ['task:b']], ['aaaa1111', undefined], ['grp-g1', ['task:n']], ['nope0000', ['task:n']]]) assert.equal(applyReqOp(list, { kind: 'join', id, members }), list, id);
  const most = [req('aaaa1111', 'a', Array.from({ length: REQ_MEMBERS_MAX - 1 }, (_, i) => 'task:m' + i))];
  assert.equal(applyReqOp(most, { kind: 'join', id: 'aaaa1111', members: ['task:x', 'task:y'] })[0].members.length, REQ_MEMBERS_MAX);
});

test('what the owner took out of one does not go in by itself again, until they put it back; only of the latest it is known', () => {
  const list = [req('aaaa1111', 'a', ['task:a', 'task:b', 'task:c']), req('bbbb2222', 'b')];
  const join = (l, ...members) => applyReqOp(l, { kind: 'join', id: 'aaaa1111', members })[0].members.length;
  const out = applyReqOp(list, { kind: 'assign', entityId: 'task:a', id: null });
  assert.deepEqual([out[0].members.length, out[0].out, join(out, 'task:a'), join(out, 'task:a', 'task:n')], [2, [key('task:a')], 2, 3]);
  assert.deepEqual(validateRequirements(JSON.parse(JSON.stringify(out))), out, 'kept');
  // Unticked, or moved to another one, which is done by then.
  assert.equal(join(applyReqOp(list, { kind: 'members', id: 'aaaa1111', want: ['task:b'], listed: ['task:a', 'task:b'] }), 'task:a'), 2);
  let moved = applyReqOp(list, { kind: 'assign', entityId: 'task:a', id: 'bbbb2222' });
  assert.equal('out' in moved[1], false);
  moved = applyReqOp(moved, { kind: 'accept', ids: ['bbbb2222'], now: 9 });
  assert.equal(join(moved, 'task:a'), 2);
  // Back by the owner's word, however they say it.
  for (const op of [{ kind: 'assign', entityId: 'task:a', id: 'aaaa1111' }, { kind: 'members', id: 'aaaa1111', want: ['task:a'], listed: ['task:a'] }, { kind: 'again', id: 'aaaa1111', now: 9, members: ['task:a'] }]) {
    const back = applyReqOp(out, op)[0];
    assert.deepEqual([back.members.length, 'out' in back], [3, false], op.kind);
  }
  const many = Array.from({ length: 30 }, (_, i) => 'task:m' + i);
  const lost = applyReqOp([req('aaaa1111', 'a', many)], { kind: 'members', id: 'aaaa1111', want: [], listed: many })[0];
  assert.deepEqual([lost.out.length, lost.out[19]], [20, key('task:m29')]);
  assert.deepEqual(validateRequirements([{ ...lost, members: [key('task:m29')], out: [...lost.out, 7, 'NO', key('task:m29')] }])[0].out.length, 19);
});

test('a done one is out of the office: no marks, no light, its conversations free for another', () => {
  const entities = new Map([['task:a', { id: 'task:a', kind: 'task', status: 'done' }]]);
  const list = [done('aaaa1111', '春节装饰', ['task:a'], 1000), req('bbbb2222', '宣传片')];
  const v = requirementView(list, entities);
  assert.deepEqual(v.list.map((q) => q.id), ['bbbb2222']);
  assert.ok(!v.byEntity.has('task:a'));
  assert.ok(!v.members.has('aaaa1111') && !v.counts.has('aaaa1111') && !v.state.has('aaaa1111'));
  assert.deepEqual(reqsAt(v, 'task:a'), []);
  // Put in one that is not done: the done one keeps its record.
  const moved = applyReqOp(list, { kind: 'assign', entityId: 'task:a', id: 'bbbb2222' });
  assert.deepEqual(moved.find((q) => q.id === 'bbbb2222').members, [key('task:a')]);
  assert.deepEqual(moved.find((q) => q.id === 'aaaa1111').members, [key('task:a')]);
  // Nothing is put in a done one, nor taken out of it.
  assert.equal(applyReqOp(list, { kind: 'assign', entityId: 'task:z', id: 'aaaa1111' }), list);
  assert.equal(applyReqOp(list, { kind: 'members', id: 'aaaa1111', want: [], listed: ['task:a'] }), list);
  assert.equal(applyReqOp(list, { kind: 'assign', entityId: 'task:a', id: null }), list, 'in none: nothing to take out');
  // The colours: those not done only.
  assert.equal(nextReqColor([done('aaaa1111', 'x', [], 1, 'teal')]), 'teal');
});

test(`done ones kept: the ${REQ_DONE_MAX} accepted last; read back with their keys, which block nothing, and with their times`, () => {
  const many = Array.from({ length: REQ_DONE_MAX + 3 }, (_, i) => done('done' + String(i).padStart(4, '0'), 'n' + i, ['task:x'], 100 + i));
  const kept = validateRequirements(many);
  assert.equal(kept.length, REQ_DONE_MAX);
  assert.ok(!kept.some((q) => ['done0000', 'done0001', 'done0002'].includes(q.id)), 'the first accepted went');
  assert.deepEqual(kept.at(-1).members, [key('task:x')], 'each with its keys, the same key in many');
  // Accepting one more: the one accepted first goes.
  const fin = applyReqOp([...kept, req('aaaa1111', '最后一个')], { kind: 'accept', ids: ['aaaa1111'], now: 99999 });
  assert.equal(doneReqs(fin).length, REQ_DONE_MAX);
  assert.ok(!fin.some((q) => q.id === 'done0003'));
  assert.ok(fin.some((q) => q.id === 'aaaa1111'));
  // A key in a done one does not keep it from one that is not, and the other way round.
  const mixed = validateRequirements([done('aaaa1111', 'a', ['task:a'], 5), waiting('bbbb2222', 'b', ['task:a'], 6), req('cccc3333', 'c', ['task:a'])]);
  assert.deepEqual(mixed.map((q) => q.members.length), [1, 1, 0], 'two that are not done: the first keeps it');
  // Read back: times as they should be, done or waiting but not both, and what counts anew only from after it was made.
  const odd = validateRequirements([{ ...req('aaaa1111', 'a'), doneAt: -3, reviewAt: 'x', since: NaN }, { ...req('bbbb2222', 'b'), doneAt: 8.6, reviewAt: 7 }, { ...req('cccc3333', 'c'), createdAt: 50, since: 40, reviewAt: 60.9 }, { ...req('dddd4444', 'd'), createdAt: 50, since: 70 }]);
  assert.deepEqual(odd.map(({ doneAt, reviewAt, since }) => [doneAt, reviewAt, since]), [[undefined, undefined, undefined], [8, undefined, undefined], [undefined, 60, undefined], [undefined, undefined, 70]]);
  const full = validateRequirements([...Array.from({ length: REQ_MAX + 2 }, (_, i) => waiting('open' + String(i).padStart(4, '0'), 'n', [], 3)), done('dddd4444', 'd', [], 7)]);
  assert.equal(openReqs(full).length, REQ_MAX);
  assert.deepEqual(ids(doneReqs(full)), ['dddd4444']);
  assert.deepEqual(ids(doneReqs([done('a000', 'a', [], 5), done('b000', 'b', [], 9)])), ['b000', 'a000'], 'the last accepted first');
});

test('of the group chats only what the owner said of their pieces, or has yet to say, is in the list, by the keys of both; they are no requirements and take no room from one', () => {
  const record = (id, pieces, more = {}) => ({ id, members: [], ...more, pieces });
  const P = 'grp-g1/abc', Q = 'grp-g1/xyz';
  const full = Array.from({ length: REQ_MAX }, (_, i) => req('open' + String(i).padStart(4, '0'), 'n'));
  let list = applyReqOp(full, { kind: 'review', ids: [P], now: 40 });
  assert.deepEqual(list.at(-1), record('grp-g1', { abc: { reviewAt: 40 } }));
  assert.deepEqual([openReqs(list).length, doneReqs(list).length], [REQ_MAX, 0]);
  assert.equal(applyReqOp(list, { kind: 'review', ids: [P], now: 40 }), list, 'another page said so already');
  assert.deepEqual(applyReqOp(list, { kind: 'resume', ids: [P] }), full, 'something new in it');
  assert.equal(applyReqOp(full, { kind: 'resume', ids: [P] }), full);
  // Each for itself.
  list = applyReqOp(list, { kind: 'accept', ids: [Q], now: 50.7 });
  assert.deepEqual(list.at(-1), record('grp-g1', { abc: { reviewAt: 40 }, xyz: { doneAt: 50 } }));
  // Accepted again later: the later time. An older word of another page changes nothing.
  list = applyReqOp(list, { kind: 'accept', ids: [P, Q], now: 90 });
  assert.deepEqual(list.at(-1).pieces, { abc: { doneAt: 90 }, xyz: { doneAt: 90 } });
  for (const op of [{ kind: 'accept', ids: [P], now: 70 }, { kind: 'review', ids: [P], now: 80 }, { kind: 'resume', ids: [P] }]) assert.equal(applyReqOp(list, op), list, op.kind);
  assert.deepEqual(applyReqOp(list, { kind: 'review', ids: [P], now: 95 }).at(-1).pieces, { xyz: { doneAt: 90 }, abc: { reviewAt: 95 } }, 'more was done in it since');
  // Taken back at once, also while there is no room for a requirement: waiting since then, or as things stand.
  assert.deepEqual(applyReqOp(list, { kind: 'unaccept', was: [{ id: P, reviewAt: 40 }] }).at(-1).pieces, { xyz: { doneAt: 90 }, abc: { reviewAt: 40 } });
  assert.deepEqual(applyReqOp(list, { kind: 'unaccept', was: [{ id: P, reviewAt: 0 }, { id: Q }] }), full, 'nothing is left to keep of the group');
  // The owner asked for more: what was said before then is no matter.
  const on = applyReqOp(list, { kind: 'again', id: P, now: 100 });
  assert.deepEqual([on.length, on.at(-1).pieces], [REQ_MAX + 1, { xyz: { doneAt: 90 }, abc: { since: 100 } }]);
  assert.deepEqual(validateRequirements(JSON.parse(JSON.stringify(on))), on);
  // Nothing is said of a group as a whole any more, nor of what is no piece.
  for (const id of ['grp-g1', 'grp-g1/', 'grp-g1/a/b', 'grp-g1/ABC', 'grp-x/abc', 'aaaa1111/abc']) {
    for (const op of [{ kind: 'accept', ids: [id] }, { kind: 'review', ids: [id] }, { kind: 'again', id }]) assert.equal(applyReqOp(list, { ...op, now: 999 }), list, `${op.kind} ${id}`);
  }
  assert.deepEqual([pieceOf(P), pieceOf('grp-g1'), pieceOf('aaaa1111'), pieceOf(null)], [{ card: 'grp-g1', group: 'g1', key: 'abc' }, null, null, null]);
  // Read back: once each, one time for a piece, and only what is a key.
  const odd = [
    record('grp-g1', { abc: { doneAt: 90, reviewAt: 95, more: 1 }, 'a b': { doneAt: 9 }, toolongakey: { doneAt: 9 }, no: {}, nor: 7, xyz: { since: 3.9 } }), record('grp-g1', { abc: { doneAt: 1 } }),
    record('grp-g2', { no: { doneAt: -1 } }), { id: 'grp-g3', members: ['abc'], name: 'n', doneAt: 7, reviewAt: 9 }, record('grp-x', { abc: { doneAt: 5 } }), { id: 'grp-g4', members: [], reviewAt: 5 }, { id: 'grp-g5', pieces: [1] },
  ];
  assert.deepEqual(validateRequirements([...odd, ...full]), [record('grp-g1', { abc: { doneAt: 90 }, xyz: { since: 3 } }), { id: 'grp-g3', members: [], doneAt: 7 }, ...full], 'a group that an earlier version kept as done is still, one that waited is found out anew');
  // The board's links leave them alone.
  const link = { active: 'c', bindings: [{ id: 'l', issueId: 'i', alias: 'Work', taskId: 'desk', connectionId: 'c' }] };
  assert.deepEqual(linkedRequirements({ requirements: [record('grp-g1', { abc: { doneAt: 90 } })] }, link, 1).requirements.map((q) => q.name || q.id), ['grp-g1', 'Work']);
});

test('of the done requirements and of the group chats the last ones are kept, neither at the cost of the other; of the pieces those that something was last said of', () => {
  const record = (id, at) => ({ id, members: [], pieces: { abc: { doneAt: at } } });
  const many = [...Array.from({ length: REQ_DONE_MAX + 1 }, (_, i) => done('done' + String(i).padStart(4, '0'), 'n', [], i + 1)), ...Array.from({ length: GROUPS_MAX + 1 }, (_, i) => record('grp-g' + i, i + 1)), req('aaaa1111', 'a')];
  const kept = validateRequirements(many);
  assert.equal(kept.length, REQ_DONE_MAX + GROUPS_MAX + 1);
  assert.deepEqual(many.filter((q) => !kept.some((x) => x.id === q.id)).map((q) => q.id), ['done0000', 'grp-g0']);
  const more = applyReqOp(kept, { kind: 'accept', ids: ['grp-gnew/abc'], now: 999 });
  assert.deepEqual([more.length, more.some((q) => q.id === 'grp-g1'), more.at(-1)], [kept.length, false, record('grp-gnew', 999)]);
  // No more than PIECES_MAX of them. Those accepted longest ago stay done, by a time for their whole group.
  const all = (from, n, x = (i) => ({ doneAt: i })) => Object.fromEntries(Array.from({ length: n }, (_, i) => ['k' + (from + i), x(from + i)]));
  const list = [{ id: 'grp-g1', members: [], pieces: all(1, 3) }, { id: 'grp-g2', members: [], pieces: all(10, PIECES_MAX - 2) }];
  const [one, two] = validateRequirements(list);
  assert.deepEqual([one, Object.keys(two.pieces).length], [{ id: 'grp-g1', members: [], doneAt: 1, pieces: all(2, 2) }, PIECES_MAX - 2]);
  // One that waits, or was asked to go on, is no history: it stays, from however long ago it is.
  const waits = { id: 'grp-g1', members: [], pieces: { k: { reviewAt: 1 }, l: { since: 2 } } };
  const [first, second] = validateRequirements([waits, { id: 'grp-g2', members: [], pieces: all(10, PIECES_MAX) }]);
  assert.deepEqual([first, second.doneAt, Object.keys(second.pieces).length], [waits, 11, PIECES_MAX - 2]);
  // With nothing but those, the ones from longest ago are forgotten, and count as done by nobody's word.
  const [left] = validateRequirements([{ id: 'grp-g1', members: [], pieces: all(1, PIECES_MAX + 1, (i) => ({ reviewAt: i })) }]);
  assert.deepEqual(['doneAt' in left, 'k1' in left.pieces, Object.keys(left.pieces).length], [false, false, PIECES_MAX]);
  assert.ok(JSON.stringify(validateRequirements([{ id: 'grp-g1', members: [], pieces: all(1800000000000, PIECES_MAX) }])).length < 12000, 'a part of /kv');
});

// ── How one stands in the office ──
const NOW = 1000 * REST_MS;
const ago = (ms) => NOW - ms;
const at = (list, entities, { now = NOW, handouts = null, groups = null } = {}) => requirementView(list, new Map(entities.map((e) => [e.id, e])), groups, now, handouts);
const task = (id, status, lastActivityAt, over) => ({ id: 'task:' + id, kind: 'task', status, lastActivityAt, ...over });
const stands = (v, id = 'aaaa1111') => [v.state.get(id), v.turn.review, v.turn.resume, v.next];

test('it waits once nothing of it has gone on for a while: not while something runs, waits or failed, nor for what was over before it was made', () => {
  const q = { ...req('aaaa1111', 'a', ['task:a', 'task:b']), createdAt: ago(50 * REST_MS) };
  const a = task('a', 'done', ago(REST_MS * 3));
  assert.deepEqual(stands(at([q], [a, task('b', 'idle', ago(REST_MS))])), ['review', ['aaaa1111'], [], Infinity], 'the last thing in it counts');
  assert.deepEqual(stands(at([q], [a, task('b', 'done', ago(REST_MS - 1))])), ['open', [], [], NOW + 1], 'and when it will be time');
  assert.deepEqual(stands(at([q], [a, task('b', 'running', ago(5), { quiet: true })])), ['open', [], [], NOW - 5 + REST_MS], 'a quiet one is at rest');
  for (const status of ['running', 'awaiting', 'error']) assert.deepEqual(stands(at([q], [a, task('b', status, ago(REST_MS * 9))])), ['open', [], [], Infinity], status);
  // Nothing went on in it since it was made, or since there was more to do.
  assert.deepEqual(stands(at([{ ...q, createdAt: ago(REST_MS) }], [a])), ['open', [], [], Infinity]);
  assert.deepEqual(stands(at([{ ...q, since: ago(REST_MS * 2) }], [a])), ['open', [], [], Infinity]);
  assert.deepEqual(stands(at([q], [])), ['open', [], [], Infinity], 'nobody in the office');
  assert.equal(at([q], [a, task('b', 'idle', ago(REST_MS))]).last.get('aaaa1111'), ago(REST_MS));
  // Waiting as /kv says: also once they left the office; back by itself when something goes on.
  const w = { ...q, reviewAt: ago(REST_MS) };
  for (const there of [[], [a], [a, task('b', 'done', ago(1))]]) assert.deepEqual(stands(at([w], there)), ['review', [], [], Infinity]);
  for (const status of ['running', 'awaiting', 'error']) assert.deepEqual(stands(at([w], [a, task('b', status, ago(1))])), ['open', [], ['aaaa1111'], Infinity], status);
  // Handed in from the answer that is still being written: it waits at once, and goes on only when that takes longer.
  const b = task('b', 'running', ago(1));
  assert.deepEqual(stands(at([{ ...q, reviewAt: ago(REST_MS - 1) }], [a, b])), ['review', [], [], NOW + 1]);
  assert.deepEqual(stands(at([{ ...q, reviewAt: ago(1) }], [a, task('b', 'done', NOW)])), ['review', [], [], Infinity], 'the answer is over');
  // Several: each for itself, and the first one's time.
  const two = at([q, { ...q, id: 'bbbb2222', members: [key('task:c')] }], [task('a', 'done', ago(100)), task('c', 'done', ago(300))]);
  assert.deepEqual([[...two.state.values()], two.next], [['open', 'open'], NOW - 300 + REST_MS]);
});

test('whom it was handed to is at it until they answered: lit with it, counted as what they do, and their answer is the last thing in it', () => {
  const lane = (id, title, status, last) => ({ id: 'session:' + id, title, status, lastActivityAt: last, group: true });
  const buddy = (id, status, sideChats = []) => ({ id: 'companion:' + id, kind: 'companion', name: id, status, open: { companionId: id }, sideChats });
  const q = { ...req('aaaa1111', 'a'), createdAt: ago(REST_MS * 50), since: ago(REST_MS * 20) };
  const h = { kind: 'buddy', companionId: 'x', at: ago(REST_MS * 20) };
  const see = (entities, ...list) => at([q], entities, { handouts: new Map([['aaaa1111', list]]), groups: { items: [{ key: 'g1', name: '报名页', bots: ['x'], colleagues: 0 }] } });
  let v = see([buddy('x', 'idle')], h);
  assert.deepEqual([stands(v), v.counts.get('aaaa1111').running, v.members.get('aaaa1111')], [['open', [], [], Infinity], 1, ['companion:x']], 'not begun yet, or thinking');
  assert.deepEqual([ids(reqsAt(v, 'companion:x')), v.buddyReqs.get('companion:x')[0].id], [['aaaa1111'], 'aaaa1111']);
  v = see([buddy('x', 'awaiting')], h);
  assert.deepEqual([v.counts.get('aaaa1111').awaiting, v.counts.get('aaaa1111').running], [1, 0]);
  // In a group it is their chat there that says so, not what else they do.
  v = see([buddy('x', 'error', [lane('l', '报名页', 'awaiting', ago(1))])], { ...h, kind: 'group', group: { key: 'g1' } });
  assert.deepEqual([v.counts.get('aaaa1111').awaiting, v.counts.get('aaaa1111').error], [1, 0]);
  assert.equal(see([buddy('x', 'error')], { ...h, kind: 'group', group: { key: 'g1' } }).counts.get('aaaa1111').running, 1, 'no chat there yet');
  // Answered: what they do since is their own affair.
  v = see([buddy('x', 'running')], { ...h, endAt: ago(REST_MS) });
  assert.deepEqual([stands(v), v.members.get('aaaa1111'), v.counts.get('aaaa1111').total], [['review', ['aaaa1111'], [], Infinity], [], 0]);
  assert.deepEqual(stands(see([], { ...h, endAt: ago(9) })), ['open', [], [], NOW - 9 + REST_MS]);
  // Not in the office, it still counts; one that could not be sent does not; a conversation is counted as one of its own.
  assert.equal(see([], h).counts.get('aaaa1111').running, 1);
  for (const odd of [{ ...h, error: 'TARGET_UNAVAILABLE' }, { kind: 'chat', at: h.at }]) assert.equal(see([buddy('x', 'idle')], odd).counts.get('aaaa1111').total, 0);
});

test('only confirmed links for this connection enter the office, using aliases, not tracker metadata', () => {
  const b = { id:'queued', issueId:'remote-id', alias:'Calendar', key:'EXT-1', taskId:'local-id', connectionId:'c' };
  const data = { active:'c', bindings:[b,
    {...b,id:'second',kind:'session',taskId:'another',alias:'Plan'},
    {...b,id:'pending',pending:true,taskId:'undecided'},
    {...b,id:'other',connectionId:'a',taskId:'unrelated'},
    {id:'manual',alias:'Manual',taskId:'desk'}] };
  const patch = linkedRequirements({}, data, 1);
  assert.deepEqual(patch.requirements.map(q => q.name),['Calendar','Plan']);
  assert.deepEqual(patch.requirements.flatMap(q => q.members),[key('task:local-id'),key('session:another')]);
  assert.equal(linkedRequirements(patch, data, 2),null);
  assert.doesNotMatch(JSON.stringify(patch),/EXT-1|remote-id|local-id|another|undecided|other|unrelated|Manual/);
  const removed = {...patch, requirements:[]};
  assert.equal(linkedRequirements(removed, data, 3),null);
  const confirmed = {...data,bindings:data.bindings.map(link=>link.pending?{...link,pending:false}:link)};
  assert.deepEqual(linkedRequirements(removed,confirmed,4).requirements.flatMap(q=>q.members), [key('task:undecided')]);
  assert.deepEqual(linkedRequirements(removed,{...data, active:'a'},5).requirements.flatMap(q=>q.members), [key('task:unrelated')]);
});

test('done ones keep what was in them, full lists wait for room without replacing any group', () => {
  const b = {id:'source',issueId:'remote-id',alias:'Work',taskId:'desk',connectionId:'c'};
  const data = {active:'c',bindings:[b]};
  const full = Array.from({length: REQ_MAX}, (_,i)=>req('grp'+i,'Group '+i));
  assert.equal(linkedRequirements({requirements:full},data,1), null);
  const reused = linkedRequirements({requirements:full.slice(1)},data,2);
  assert.equal(reused.requirements.at(-1).name,'Work');
  const finished = {...req('done','Finished',['task:desk']),doneAt:1};
  const patch = linkedRequirements({requirements:[finished]}, data, 3);
  assert.equal(patch.requirements,undefined);
  assert.equal(patch.linkedRequirements.length,1);
});

test('Multica origin survives rename, acceptance, storage and more to do without changing local names', () => {
  const binding = { id:'marker', issueId:'remote', alias:'Calendar', taskId:'local', connectionId:'active' };
  const data = { active:'active', bindings:[binding] };
  const first = linkedRequirements({}, data, 1700000000000);
  assert.equal(first.requirements[0].source, 'multica');
  const { id } = first.requirements[0];
  const legacy = { ...first, requirements: [req(id, 'Calendar', ['task:local']), req('other', 'Calendar', ['task:other'])] };
  const patch = linkedRequirements(legacy, data, 1700001000000);
  assert.deepEqual(patch.requirements.map(q => q.source), ['multica', undefined]);
  assert.equal(legacy.requirements[0].source, undefined);
  assert.equal(linkedRequirements(patch, data, 1700002000000), null);
  let list = applyReqOp(patch.requirements, {kind:'rename', id, name:'Milestones'});
  list = validateRequirements(applyReqOp(list, {kind:'accept', ids:[id], now:1700003000000}));
  assert.equal(doneReqs(list)[0].source, 'multica');
  const card = applyReqOp(list, {kind:'again', id, now:1700004000000}).find(q => q.id === id);
  assert.equal(card.name, 'Milestones');
  assert.equal(card.source, 'multica');
});
