// Requirements (src/requirements/requirements.js): what is kept, the changes the page makes, and what each one lights in the office.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  REQ_MAX, REQ_DONE_MAX, REQ_NAME_MAX, REQ_MEMBERS_MAX, REQ_COLORS, REQ_HEX, reqMemberKey, cleanReqName, validateRequirements,
  nextReqColor, newReqId, applyReqOp, linkedRequirements, reqAssignable, requirementView, reqsAt, openReqs, doneReqs,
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

// ── Finished requirements ──
const done = (id, name, members, doneAt, color = 'teal') => ({ ...req(id, name, members, color), doneAt });

test('finish: out of those in progress, kept with when and what was in it; only one in progress, once', () => {
  let list = applyReqOp([], { kind: 'add', id: 'aaaa1111', name: '春节装饰', now: 5, members: ['task:a', 'session:b'] });
  list = applyReqOp(list, { kind: 'add', id: 'bbbb2222', name: '宣传片', now: 6 });
  const fin = applyReqOp(list, { kind: 'finish', id: 'aaaa1111', now: 1000 });
  assert.notEqual(fin, list);
  const q = fin.find((x) => x.id === 'aaaa1111');
  assert.equal(q.doneAt, 1000);
  assert.deepEqual(q.members, [key('task:a'), key('session:b')], 'what was in it, kept');
  assert.deepEqual(openReqs(fin).map((x) => x.id), ['bbbb2222']);
  assert.deepEqual(doneReqs(fin).map((x) => x.id), ['aaaa1111']);
  assert.equal(applyReqOp(fin, { kind: 'finish', id: 'aaaa1111', now: 2000 }), fin, 'finished already');
  assert.equal(applyReqOp(fin, { kind: 'finish', id: 'nope0000' }), fin);
  const at = applyReqOp(list, { kind: 'finish', id: 'bbbb2222' }).find((x) => x.id === 'bbbb2222').doneAt;
  assert.ok(at > 0 && Math.abs(at - Date.now()) < 5000, 'now, when not given');
});

test('a finished one is out of the office: no marks, no light, its conversations free for another', () => {
  const entities = new Map([['task:a', { id: 'task:a', kind: 'task', status: 'done' }]]);
  const list = [done('aaaa1111', '春节装饰', ['task:a'], 1000), req('bbbb2222', '宣传片')];
  const v = requirementView(list, entities);
  assert.deepEqual(v.list.map((q) => q.id), ['bbbb2222']);
  assert.ok(!v.byEntity.has('task:a'));
  assert.ok(!v.members.has('aaaa1111') && !v.counts.has('aaaa1111'));
  assert.deepEqual(reqsAt(v, 'task:a'), []);
  // Put in one in progress: the finished one keeps its record.
  const moved = applyReqOp(list, { kind: 'assign', entityId: 'task:a', id: 'bbbb2222' });
  assert.deepEqual(moved.find((q) => q.id === 'bbbb2222').members, [key('task:a')]);
  assert.deepEqual(moved.find((q) => q.id === 'aaaa1111').members, [key('task:a')]);
  // Nothing is put in a finished one, nor taken out of it.
  assert.equal(applyReqOp(list, { kind: 'assign', entityId: 'task:z', id: 'aaaa1111' }), list);
  assert.equal(applyReqOp(list, { kind: 'members', id: 'aaaa1111', want: [], listed: ['task:a'] }), list);
  assert.equal(applyReqOp(list, { kind: 'assign', entityId: 'task:a', id: null }), list, 'in none in progress: nothing to take out');
  // The colours: those in progress only.
  assert.equal(nextReqColor([done('aaaa1111', 'x', [], 1, 'teal')]), 'teal');
});

test('reopen: last of those in progress, with what was in it that no other one in progress has now; not when they are full', () => {
  let list = [done('aaaa1111', '春节装饰', ['task:a', 'task:b'], 1000, 'rose'), req('bbbb2222', '宣传片', ['task:b'])];
  const back = applyReqOp(list, { kind: 'reopen', id: 'aaaa1111' });
  assert.deepEqual(back.map((q) => q.id), ['bbbb2222', 'aaaa1111']);
  const q = back[1];
  assert.equal(q.doneAt, undefined);
  assert.equal(q.color, 'rose', 'its colour');
  assert.deepEqual(q.members, [key('task:a')], 'task:b is in another one now');
  assert.equal(applyReqOp(back, { kind: 'reopen', id: 'aaaa1111' }), back, 'in progress already');
  // In progress full: it stays finished.
  list = [done('aaaa1111', '春节装饰', [], 1000), ...Array.from({ length: REQ_MAX }, (_, i) => req('open' + String(i).padStart(4, '0'), 'n'))];
  assert.equal(applyReqOp(list, { kind: 'reopen', id: 'aaaa1111' }), list);
  // The finished do not count toward the requirements in progress.
  const many = Array.from({ length: REQ_DONE_MAX }, (_, i) => done('done' + String(i).padStart(4, '0'), 'n', [], i + 1));
  assert.equal(applyReqOp(many, { kind: 'add', id: 'cccc3333', name: '新的' }).length, REQ_DONE_MAX + 1);
});

test(`finished ones kept: the ${REQ_DONE_MAX} finished last; read back with their keys, which block nothing`, () => {
  const many = Array.from({ length: REQ_DONE_MAX + 3 }, (_, i) => done('done' + String(i).padStart(4, '0'), 'n' + i, ['task:x'], 100 + i));
  const kept = validateRequirements(many);
  assert.equal(kept.length, REQ_DONE_MAX);
  assert.ok(!kept.some((q) => ['done0000', 'done0001', 'done0002'].includes(q.id)), 'the first finished went');
  assert.deepEqual(kept.at(-1).members, [key('task:x')], 'each with its keys, the same key in many');
  // Finishing one more: the one finished first goes.
  const list = [...kept, req('aaaa1111', '最后一个')];
  const fin = applyReqOp(list, { kind: 'finish', id: 'aaaa1111', now: 99999 });
  assert.equal(doneReqs(fin).length, REQ_DONE_MAX);
  assert.ok(!fin.some((q) => q.id === 'done0003'));
  assert.ok(fin.some((q) => q.id === 'aaaa1111'));
  // A key in a finished one does not keep it from one in progress, and the other way round.
  const mixed = validateRequirements([done('aaaa1111', 'a', ['task:a'], 5), req('bbbb2222', 'b', ['task:a']), req('cccc3333', 'c', ['task:a'])]);
  assert.deepEqual(mixed.map((q) => q.members.length), [1, 1, 0], 'two in progress: the first keeps it');
  // Read back: a bad doneAt is no finish; REQ_MAX counts those in progress only.
  assert.equal(validateRequirements([{ ...req('aaaa1111', 'a'), doneAt: -3 }])[0].doneAt, undefined);
  const full = validateRequirements([...Array.from({ length: REQ_MAX + 2 }, (_, i) => req('open' + String(i).padStart(4, '0'), 'n')), done('dddd4444', 'd', [], 7)]);
  assert.equal(openReqs(full).length, REQ_MAX);
  assert.deepEqual(doneReqs(full).map((q) => q.id), ['dddd4444']);
  assert.deepEqual(doneReqs([done('a000', 'a', [], 5), done('b000', 'b', [], 9)]).map((q) => q.id), ['b000', 'a000'], 'the last finished first');
});

test('a group chat put away by hand is kept in the same list, by its key and when; it is no requirement and takes no room from one', () => {
  const mark = (id, doneAt) => ({ id, members: [], doneAt });
  const full = Array.from({ length: REQ_MAX }, (_, i) => req('open' + String(i).padStart(4, '0'), 'n'));
  let list = applyReqOp(full, { kind: 'finish', id: 'grp-g1', now: 50.7 });
  assert.deepEqual(list.at(-1), mark('grp-g1', 50));
  assert.deepEqual([openReqs(list).length, doneReqs(list).length], [REQ_MAX, 0]);
  // Put away again later: the later time. An older word of another page changes nothing.
  list = applyReqOp(list, { kind: 'finish', id: 'grp-g1', now: 90 });
  assert.deepEqual(list.filter((q) => q.id === 'grp-g1'), [mark('grp-g1', 90)]);
  assert.equal(applyReqOp(list, { kind: 'finish', id: 'grp-g1', now: 70 }), list);
  // Taken back, also while the requirements in progress are full.
  assert.deepEqual(applyReqOp(list, { kind: 'reopen', id: 'grp-g1' }), full);
  assert.equal(applyReqOp(full, { kind: 'reopen', id: 'grp-g1' }), full);
  assert.ok(Math.abs(applyReqOp([], { kind: 'finish', id: 'grp-g1' })[0].doneAt - Date.now()) < 5000, 'now, when not given');
  // Read back: once each, with a time, and only what is a group chat's key.
  const odd = [mark('grp-g1', 90), mark('grp-g1', 95), { id: 'grp-g2' }, mark('grp-g2', 5), mark('grp-x', 5), mark('grp-g123456789', 5), { ...mark('grp-g3', 7), members: ['abc'], name: 'n', more: 1 }];
  assert.deepEqual(validateRequirements([...odd, ...full]), [mark('grp-g1', 90), mark('grp-g2', 5), mark('grp-g3', 7), ...full]);
  // Of the finished requirements and of these the last ones are kept, neither at the cost of the other.
  const many = [...Array.from({ length: REQ_DONE_MAX + 1 }, (_, i) => done('done' + String(i).padStart(4, '0'), 'n', [], i + 1)), ...Array.from({ length: GROUPS_MAX + 1 }, (_, i) => mark('grp-g' + i, i + 1)), req('aaaa1111', 'a')];
  const kept = validateRequirements(many);
  assert.equal(kept.length, REQ_DONE_MAX + GROUPS_MAX + 1);
  assert.deepEqual(many.filter((q) => !kept.some((x) => x.id === q.id)).map((q) => q.id), ['done0000', 'grp-g0']);
  const more = applyReqOp(kept, { kind: 'finish', id: 'grp-gnew', now: 999 });
  assert.deepEqual([more.length, more.some((q) => q.id === 'grp-g1'), more.at(-1)], [kept.length, false, mark('grp-gnew', 999)]);
  // The board's links leave them alone.
  const link = { active: 'c', bindings: [{ id: 'l', issueId: 'i', alias: 'Work', taskId: 'desk', connectionId: 'c' }] };
  assert.deepEqual(linkedRequirements({ requirements: [mark('grp-g1', 90)] }, link, 1).requirements.map((q) => q.name || q.id), ['grp-g1', 'Work']);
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

test('completed memberships stay finished, full lists wait for room without replacing any group', () => {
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

test('Multica origin survives rename, finish, storage and reopening without changing local names', () => {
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
  list = validateRequirements(applyReqOp(list, {kind:'finish', id, now:1700003000000}));
  assert.equal(doneReqs(list)[0].source, 'multica');
  const card = applyReqOp(list, {kind:'reopen', id}).find(q => q.id === id);
  assert.equal(card.name, 'Milestones');
  assert.equal(card.source, 'multica');
});
