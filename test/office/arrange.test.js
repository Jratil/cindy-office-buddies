import { test } from 'node:test';
import assert from 'node:assert/strict';
import { blockKey, validateOrder, mergeOrder, rememberOrder, moveBy, moveNextTo, moveInTier, tierPosition, tierOfKey, dropTarget, rowOutcome, MAX_ORDER } from '../../src/office/arrange.js';
import { buildLayout, layoutSignature } from '../../src/office/layout.js';

const team = (id, kind, members, extra = {}) => ({ id, kind, title: id, members, seed: id.length * 7, ...extra });

function sampleTeams() {
  return [
    team('companion:a', 'companion', ['companion:a', 'session:d1'], { companionId: 'a' }),
    team('companion:b', 'companion', ['companion:b'], { companionId: 'b' }),
    team('project:/Users/someone/Code/p1', 'project', ['task:1', 'task:2', 'task:3'], { path: '/Users/someone/Code/p1' }),
    team('project:/Users/someone/Code/p2', 'project', ['task:4'], { path: '/Users/someone/Code/p2' }),
    team('standalone', 'standalone', ['session:s1']),
    team('remote:dev', 'remote', ['session:r1'], { deviceId: 'dev' }),
  ];
}

test('block keys are short hashes: no paths, names or raw ids are stored', () => {
  const keys = sampleTeams().map(blockKey);
  assert.equal(new Set(keys).size, keys.length);
  for (const k of keys) {
    assert.ok(k.length <= 16, k);
    assert.ok(!/Users|someone|Code|p1|dev/.test(k), `key leaks its source: ${k}`);
  }
  assert.equal(blockKey(team('standalone', 'standalone', [])), 'standalone');
  assert.match(blockKey(sampleTeams()[2]), /^p:[0-9a-z]+$/);
  assert.equal(blockKey(sampleTeams()[2]), blockKey({ kind: 'project', path: '/Users/someone/Code/p1' }));
  assert.equal(blockKey(null), '');
  assert.equal(blockKey({ kind: 'nonsense' }), '');
});

test('a saved order is checked on load: only short well-formed string keys, no repeats, at most 100', () => {
  assert.deepEqual(validateOrder(null), []);
  assert.deepEqual(validateOrder('standalone'), []);
  assert.deepEqual(validateOrder({ 0: 'standalone' }), []);
  assert.deepEqual(validateOrder(['lounge', 'c:abc', 'c:abc', 7, null, {}, ['p:1']]), ['c:abc']);
  assert.deepEqual(validateOrder(['p:/Users/x', 'c:ABC', 'x:abc', 'c:', 'c:123456789', '<img>', 'standalone']), ['standalone']);
  const many = Array.from({ length: 300 }, (_, i) => 'p:' + i.toString(36));
  assert.equal(validateOrder(many).length, MAX_ORDER);
});

test("the owner's order wins over the automatic one; newcomers go next to their automatic neighbour", () => {
  const auto = ['c:a', 'c:b', 'p:9', 'p:1', 'p:2'];
  assert.deepEqual(mergeOrder(auto, []), auto);
  assert.deepEqual(mergeOrder(auto, undefined), auto);
  assert.deepEqual(mergeOrder(auto, ['p:2', 'c:a', 'c:b', 'p:1', 'p:9']), ['p:2', 'c:a', 'c:b', 'p:1', 'p:9']);
  // A new project goes right after its automatic predecessor.
  assert.deepEqual(mergeOrder(['c:a', 'c:b', 'p:9', 'p:1', 'p:3', 'p:2'], ['p:2', 'c:a', 'c:b', 'p:1', 'p:9']), ['p:2', 'c:a', 'c:b', 'p:1', 'p:3', 'p:9']);
  // A newcomer with none placed before it goes before the next placed one.
  assert.deepEqual(mergeOrder(['c:new', 'c:a', 'p:9'], ['p:9', 'c:a']), ['p:9', 'c:new', 'c:a']);
  // Saved keys that are not on the floor right now are skipped.
  assert.deepEqual(mergeOrder(['c:a', 'p:9'], ['p:gone', 'p:9', 'c:a']), ['p:9', 'c:a']);
});

test('blocks away for now keep their place; the list is capped, oldest away blocks dropped first', () => {
  // p:2 is hidden (quiet) meanwhile.
  const saved = ['c:a', 'p:2', 'p:9', 'p:1'];
  const now = rememberOrder(['p:9', 'c:a', 'p:1'], saved);
  assert.deepEqual(now, ['p:9', 'c:a', 'p:2', 'p:1']);
  assert.deepEqual(mergeOrder(['c:a', 'p:9', 'p:1', 'p:2'], now), ['p:9', 'c:a', 'p:2', 'p:1']);
  // An away block that led the list stays at the front.
  assert.deepEqual(rememberOrder(['b', 'a'], ['x', 'a', 'b']), ['x', 'b', 'a']);
  // Cap: what is on the floor always stays; away blocks beyond the cap go from the end.
  const away = Array.from({ length: MAX_ORDER + 10 }, (_, i) => 'p:' + i);
  assert.deepEqual(rememberOrder(['c:b', 'c:a'], ['c:b', 'c:a', ...away]), ['c:b', 'c:a', ...away.slice(0, MAX_ORDER - 2)]);
  assert.equal(rememberOrder(away, []).length, MAX_ORDER);
});

test('moving with the keyboard and by drag and drop', () => {
  const o = ['a', 'b', 'c', 'd'];
  assert.deepEqual(moveBy(o, 'b', 1), ['a', 'c', 'b', 'd']);
  assert.deepEqual(moveBy(o, 'b', -1), ['b', 'a', 'c', 'd']);
  assert.deepEqual(moveBy(o, 'b', -9), ['b', 'a', 'c', 'd']);
  assert.deepEqual(moveBy(o, 'b', 9), ['a', 'c', 'd', 'b']);
  assert.deepEqual(moveBy(o, 'zz', 1), o);
  assert.deepEqual(moveNextTo(o, 'a', 'c', true), ['b', 'c', 'a', 'd']);
  assert.deepEqual(moveNextTo(o, 'd', 'a', false), ['d', 'a', 'b', 'c']);
  assert.deepEqual(moveNextTo(o, 'b', 'b', true), o);
  assert.deepEqual(moveNextTo(o, 'b', 'nope', true), o);
  assert.deepEqual(o, ['a', 'b', 'c', 'd']); // never changed in place
});

test('drop target: the left or right half of the block under the pointer (or the nearest one)', () => {
  const zones = [
    { key: 'a', x: 2, y: 3, w: 8, h: 6 },
    { key: 'b', x: 12, y: 3, w: 8, h: 6 },
    { key: 'c', x: 2, y: 11, w: 18, h: 6 }, // alone in its row: still left / right
    { kind: 'me', x: 0, y: 20, w: 20, h: 2 }, // no key: never a target
  ];
  assert.deepEqual(dropTarget(zones, 13, 5, 'c'), { key: 'b', after: false });
  assert.deepEqual(dropTarget(zones, 19, 5, 'c'), { key: 'b', after: true });
  assert.deepEqual(dropTarget(zones, 5, 12, 'a'), { key: 'c', after: false });
  assert.deepEqual(dropTarget(zones, 15, 16, 'a'), { key: 'c', after: true });
  assert.equal(dropTarget(zones, 4, 5, 'a'), null); // over itself
  assert.equal(dropTarget(zones, 11.5, 5, 'c').key, 'b'); // in the gap, closer to b
  assert.equal(dropTarget(zones, 10, 21, 'a').key, 'c'); // below everything: the nearest block
  assert.equal(dropTarget([], 1, 1, 'a'), null);
});

test('two one-desk projects dropped side by side share a row in the sidebar; the page can tell', () => {
  const teams = [
    team('companion:a', 'companion', ['companion:a'], { companionId: 'a' }),
    team('project:/Users/someone/Code/one', 'project', ['task:1'], { path: '/Users/someone/Code/one' }),
    team('project:/Users/someone/Code/big', 'project', ['task:2', 'task:3', 'task:4', 'task:5', 'task:6', 'task:7'], { path: '/Users/someone/Code/big' }),
    team('project:/Users/someone/Code/two', 'project', ['task:8'], { path: '/Users/someone/Code/two' }),
  ];
  const [, one, big, two] = teams.map(blockKey);
  const auto = buildLayout(teams, 17, new Map());
  assert.equal(rowOutcome(auto.zones, two, one), 'below'); // the big project sits between them
  const order = moveNextTo(auto.order, two, one, true);
  const L = buildLayout(teams, 17, new Map(), { order });
  assert.equal(rowOutcome(L.zones, two, one), 'same');
  const zo = L.zones.find((z) => z.key === one);
  const zt = L.zones.find((z) => z.key === two);
  assert.ok(zt.x > zo.x);
  // It goes to the row above the big project, which fills its own.
  const L2 = buildLayout(teams, 17, new Map(), { order: moveNextTo(auto.order, two, big, false) });
  assert.equal(rowOutcome(L2.zones, two, big), 'above');
  assert.equal(rowOutcome(L2.zones, 'nope', big), null);
});

// The lounge has its fixed place and is not in the order; the owner's order applies within each tier.
test('layout follows the saved order within each tier, and the signature changes with it', () => {
  const teams = sampleTeams();
  const auto = buildLayout(teams, 64, new Map(), { style: 'rooms' });
  const keys = auto.order;
  // The conversations' place is a setting of its own (opts.standaloneAt).
  assert.equal(keys.length, teams.length - 1);
  assert.ok(!keys.includes('standalone'));
  const reversed = keys.slice().reverse();
  const L = buildLayout(teams, 64, new Map(), { style: 'rooms', order: reversed });
  // The drawn order, which the page walks and saves: rooms first, then the rest (a saved list that mixes the tiers is grouped).
  assert.deepEqual(L.order, reversed.filter((k) => tierOfKey(k) === 'rooms').concat(reversed.filter((k) => tierOfKey(k) === 'teams')));
  assert.notEqual(L.signature, auto.signature);
  const drawn = (tier) => L.zones.filter((z) => z.key && !z.fixed && z.tier === tier).sort((p, q) => p.y - q.y || p.x - q.x).map((z) => z.key);
  assert.deepEqual(drawn('rooms'), reversed.filter((k) => tierOfKey(k) === 'rooms'));
  assert.deepEqual(drawn('teams'), reversed.filter((k) => tierOfKey(k) === 'teams'));
  const lounge = L.zones.find((z) => z.kind === 'lounge');
  assert.ok(L.zones.filter((z) => z.tier === 'rooms').every((z) => z.y + z.h <= lounge.y));
  assert.ok(L.zones.filter((z) => z.tier === 'teams').every((z) => z.y >= lounge.y + lounge.h));
  assert.notEqual(layoutSignature(teams, 64, reversed), layoutSignature(teams, 64, keys));
  assert.equal(layoutSignature(teams, 64, []), layoutSignature(teams, 64));
});

test('a block moves only within its own tier: drops on the other tier or the lounge change nothing', () => {
  const teams = sampleTeams();
  const L = buildLayout(teams, 64, new Map());
  const room = L.zones.find((z) => z.tier === 'rooms');
  const otherRoom = L.zones.find((z) => z.tier === 'rooms' && z !== room);
  const proj = L.zones.find((z) => z.tier === 'teams');
  const lounge = L.zones.find((z) => z.kind === 'lounge');
  const mid = (z) => [z.x + z.w / 2 + 0.25, z.y + z.h / 2];
  assert.deepEqual(dropTarget(L.zones, ...mid(proj), room.key), { blocked: true, tier: 'teams' });
  assert.deepEqual(dropTarget(L.zones, ...mid(lounge), room.key), { blocked: true, tier: 'lounge' });
  assert.deepEqual(dropTarget(L.zones, ...mid(room), proj.key), { blocked: true, tier: 'rooms' });
  assert.equal(dropTarget(L.zones, ...mid(otherRoom), room.key).key, otherRoom.key);
  const order = ['c:1', 'p:1', 'c:2', 'p:2', 'c:3', 'standalone'];
  assert.deepEqual(moveInTier(order, 'c:3', -1), ['c:1', 'p:1', 'c:3', 'p:2', 'c:2', 'standalone']);
  assert.deepEqual(moveInTier(order, 'p:1', 1), ['c:1', 'p:2', 'c:2', 'p:1', 'c:3', 'standalone']);
  assert.deepEqual(moveInTier(order, 'standalone', -99), ['c:1', 'standalone', 'c:2', 'p:1', 'c:3', 'p:2']);
  assert.deepEqual(moveInTier(order, 'c:1', 99), ['c:2', 'p:1', 'c:3', 'p:2', 'c:1', 'standalone']);
  assert.deepEqual(tierPosition(order, 'c:2'), { pos: 2, n: 3, tier: 'rooms' });
  assert.deepEqual(tierPosition(order, 'standalone'), { pos: 3, n: 3, tier: 'teams' });
  assert.equal(tierOfKey('r:abc'), 'teams');
});

test('re-arranging blocks never moves anyone to another seat within their team', () => {
  const teams = sampleTeams();
  const mem = new Map();
  const before = buildLayout(teams, 64, mem);
  const seatsBefore = JSON.stringify([...mem.entries()]);
  const order = before.order.slice().reverse();
  const after = buildLayout(teams, 64, mem, { order });
  assert.equal(JSON.stringify([...mem.entries()]), seatsBefore);
  const offset = (L, id) => {
    const d = L.desks.get(id);
    const z = L.zones.find((q) => q.teamId === d.teamId);
    return [d.seat.x - z.x, d.seat.y - z.y];
  };
  for (const id of before.desks.keys()) assert.deepEqual(offset(after, id), offset(before, id), id);
});

test('a hidden block keeps its place in the saved order and returns there', () => {
  const teams = sampleTeams();
  const keyOf = (i) => blockKey(teams[i]);
  const firstTeam = (L) => L.order.find((k) => tierOfKey(k) === 'teams');
  const first = buildLayout(teams, 64, new Map());
  const saved = rememberOrder(moveNextTo(first.order, keyOf(3), firstTeam(first), false), []);
  assert.equal(firstTeam(buildLayout(teams, 64, new Map(), { order: saved })), keyOf(3));
  // Hidden now (quiet): moving another block keeps its place in the list.
  const without = teams.filter((_, i) => i !== 3);
  const L = buildLayout(without, 64, new Map(), { order: saved });
  assert.ok(!L.order.includes(keyOf(3)));
  const remote = blockKey(teams[5]);
  const moved = rememberOrder(moveInTier(L.order, remote, -1), saved);
  assert.notDeepEqual(moveInTier(L.order, remote, -1), L.order, 'something really moved');
  assert.equal(moved.find((k) => tierOfKey(k) === 'teams'), keyOf(3));
  assert.equal(firstTeam(buildLayout(teams, 64, new Map(), { order: moved })), keyOf(3));
});

test('a drop in an empty corner of its own band lands next to the nearest block of that band', () => {
  const teams = sampleTeams();
  const L = buildLayout(teams, 100, new Map(), { style: 'rooms' });
  const rooms = L.zones.filter((z) => z.tier === 'rooms').sort((a, b) => a.x - b.x);
  const projects = L.zones.filter((z) => z.tier === 'teams');
  const lounge = L.zones.find((z) => z.kind === 'lounge');
  // Far left of the room row, where nothing is: next to the first room, not refused.
  const r0 = rooms[0];
  const drop = dropTarget(L.zones, 2, r0.y + r0.h / 2, rooms[rooms.length - 1].key);
  assert.equal(drop && drop.key, r0.key);
  // A project dragged to the empty end of the room row: refused, it is the rooms' band.
  assert.deepEqual(dropTarget(L.zones, 2, r0.y + r0.h / 2, projects[0].key), { blocked: true, tier: 'rooms' });
  // In the gap between two lounges: refused (the lounge band).
  assert.deepEqual(dropTarget(L.zones, lounge.x + lounge.w + 1, lounge.y + 3, r0.key), { blocked: true, tier: 'lounge' });
});

test('a lounge that stands beside the desks is in the way of a drop only on its own side', () => {
  const L = buildLayout(sampleTeams(), 64, new Map(), { me: true, meet: true, loungeAt: 'side' });
  const lounge = L.zones.find((z) => z.kind === 'lounge');
  const projects = L.zones.filter((z) => z.tier === 'teams' && !z.fixed).sort((a, b) => a.y - b.y || a.x - b.x);
  const [first, second] = projects;
  assert.ok(first.y === second.y && first.y > lounge.y && first.y < lounge.y + lounge.h, 'the desks in the rows of the lounge');
  const between = dropTarget(L.zones, first.x + first.w + 0.6, first.y + 2.5, projects.at(-1).key);
  assert.equal(between.key, first.key, 'between two projects: next to the nearer one');
  for (const x of [lounge.x - 0.5, lounge.x + 3]) assert.deepEqual(dropTarget(L.zones, x, first.y + 2.5, first.key), { blocked: true, tier: 'lounge' }, `${x}`);
});

test('nothing lands on the areas that are not dragged, and the words then are about that area; over another band they are about the block that is dragged', async () => {
  const teams = [...sampleTeams(), team('orca', 'orca', ['session:w1', 'session:w2'])];
  for (const style of ['future', 'classic']) {
    const L = buildLayout(teams, 64, new Map(), { me: true, meet: true, style });
    const at = (kind) => { const z = L.zones.find((x) => x.kind === kind); return [z.x + z.w / 2, z.y + z.h / 2]; };
    const project = L.zones.find((z) => z.key?.startsWith('p:')).key;
    assert.deepEqual([dropTarget(L.zones, ...at('standalone'), project), dropTarget(L.zones, ...at('orca'), project)], [{ blocked: true, tier: 'fixed' }, { blocked: true, tier: 'orca' }], style);
  }
  const { App } = await import('../../src/app.js');
  const said = (tier, key) => App.prototype._dropFor.call({ renderer: { dropAt: () => ({ blocked: true, tier }) } }, key, { x: 0, y: 0 });
  assert.deepEqual(['fixed', 'orca', 'lounge', 'rooms'].map((tier) => said(tier, 'p:1').tier), ['fixed', 'orca', 'teams', 'teams']);
  assert.equal(said('teams', 'c:1').tier, 'rooms');
});
