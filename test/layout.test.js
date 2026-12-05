import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildLayout, assignSeats, layoutSignature } from '../src/layout.js';
import { TILE_BLOCKED, findPath } from '../src/path.js';

const team = (id, kind, members, extra = {}) => ({ id, kind, title: id, members, seed: id.length * 7, ...extra });

function sampleTeams() {
  return [
    team('companion:a', 'companion', ['companion:a', 'session:d1', 'session:d2']),
    team('companion:b', 'companion', ['companion:b']),
    team('companion:c', 'companion', ['companion:c']),
    team('project:/p1', 'project', ['task:1', 'task:2', 'task:3', 'task:4', 'task:5']),
    team('project:/p2', 'project', ['task:6']),
    team('standalone', 'standalone', ['session:s1', 'session:s2']),
    team('remote:dev', 'remote', ['session:r1']),
  ];
}

function reachableAll(layout) {
  const { grid, entrance } = layout;
  const targets = [];
  for (const [id, d] of layout.desks) {
    targets.push({ what: `seat ${id}`, ...d.seat });
    for (const s of d.stools) targets.push({ what: `stool ${id}`, ...s });
  }
  for (const s of layout.restSpots) targets.push({ what: s.id, x: s.x, y: s.y });
  for (const t of targets) {
    const p = findPath(grid, entrance.x, entrance.y, t.x, t.y);
    assert.ok(p, `unreachable: ${t.what} at ${t.x},${t.y}`);
  }
  return targets.length;
}

for (const width of [18, 26, 40, 64, 96]) {
  test(`every seat, stool and lounge spot is reachable from the entrance (width ${width})`, () => {
    const L = buildLayout(sampleTeams(), width, new Map());
    assert.ok(L.w >= 16);
    const n = reachableAll(L);
    assert.ok(n > 15);
    assert.equal(L.grid.get(L.entrance.x, L.entrance.y), 0, 'entrance tile must be free');
  });
}

test('zones never overlap and stay inside the outer walls', () => {
  for (const width of [18, 30, 70]) {
    const L = buildLayout(sampleTeams(), width, new Map());
    for (const z of L.zones) {
      assert.ok(z.x >= 1 && z.x + z.w <= L.w - 1, `zone ${z.teamId || z.kind} x-range in bounds at width ${width}`);
      assert.ok(z.y >= 2 && z.y + z.h <= L.h - 1, `zone y-range in bounds`);
    }
    for (let i = 0; i < L.zones.length; i++) for (let j = i + 1; j < L.zones.length; j++) {
      const a = L.zones[i], b = L.zones[j];
      const overlap = a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
      assert.ok(!overlap, `zones ${a.teamId || a.kind} and ${b.teamId || b.kind} overlap at width ${width}`);
    }
  }
});

test('every member has a desk; companions face down, others face up', () => {
  const L = buildLayout(sampleTeams(), 64, new Map());
  for (const t of sampleTeams()) for (const id of t.members) assert.ok(L.desks.has(id), `desk for ${id}`);
  assert.equal(L.desks.get('companion:a').facing, 'down');
  assert.equal(L.desks.get('task:1').facing, 'up');
  assert.equal(L.desks.get('session:d1').teamId, 'companion:a');
});

test('layout is deterministic and wide layouts are shorter than narrow ones', () => {
  const a = buildLayout(sampleTeams(), 64, new Map());
  const b = buildLayout(sampleTeams(), 64, new Map());
  assert.deepEqual([...a.grid.cells], [...b.grid.cells]);
  const narrow = buildLayout(sampleTeams(), 18, new Map());
  assert.ok(narrow.h > a.h);
  assert.ok(narrow.narrow);
  assert.ok(!a.narrow);
});

test('seats stay put when others come and go, and holes are reused', () => {
  const mem = new Map();
  assert.deepEqual(assignSeats(mem, 't', ['a', 'b', 'c']), ['a', 'b', 'c']);
  assert.deepEqual(assignSeats(mem, 't', ['c', 'a']), ['a', null, 'c']); // b left, nobody moves
  assert.deepEqual(assignSeats(mem, 't', ['a', 'c', 'd']), ['a', 'd', 'c']); // d takes the hole
  assert.deepEqual(assignSeats(mem, 't', ['a']), ['a']); // trailing holes trimmed
  const L1 = buildLayout([team('project:/p', 'project', ['x', 'y', 'z'])], 64, mem);
  const before = L1.desks.get('z').seat;
  const L2 = buildLayout([team('project:/p', 'project', ['z', 'x'])], 64, mem);
  assert.deepEqual(L2.desks.get('z').seat, before);
});

test('signature changes with membership and width only', () => {
  const t = sampleTeams();
  const s1 = layoutSignature(t, 64);
  assert.equal(s1, layoutSignature(sampleTeams(), 64));
  assert.notEqual(s1, layoutSignature(t, 65));
  const t2 = sampleTeams();
  t2[3].members = t2[3].members.slice(0, 4);
  assert.notEqual(s1, layoutSignature(t2, 64));
});

test('stool indices follow worker parents', () => {
  const entities = new Map([
    ['task:1', { id: 'task:1' }],
    ['session:w1', { id: 'session:w1', parentId: 'task:1' }],
    ['session:w2', { id: 'session:w2', parentId: 'task:1' }],
  ]);
  const L = buildLayout([team('project:/p', 'project', ['task:1'])], 64, new Map(), { entities });
  assert.equal(L.stoolIndex.get('session:w1'), 0);
  assert.equal(L.stoolIndex.get('session:w2'), 1);
  assert.equal(L.desks.get('task:1').stools.length, 2);
});

test('empty office still has a lounge and an entrance', () => {
  const L = buildLayout([], 40, new Map());
  assert.ok(L.restSpots.length > 5);
  assert.ok(L.zones.some((z) => z.kind === 'lounge'));
  reachableAll(L);
});

test('the signature ignores member order (urgency re-sorts members all the time)', () => {
  const a = [{ id: 'project:/p', members: ['task:1', 'task:2', 'task:3'], overflow: 0 }];
  const b = [{ id: 'project:/p', members: ['task:3', 'task:1', 'task:2'], overflow: 0 }];
  const c = [{ id: 'project:/p', members: ['task:3', 'task:1'], overflow: 0 }];
  assert.equal(layoutSignature(a, 40), layoutSignature(b, 40));
  assert.notEqual(layoutSignature(a, 40), layoutSignature(c, 40));
});

test('the building is as tall as what is in it: no lobby in tall windows, just a short entrance', () => {
  const teams = [
    { id: 'companion:a', kind: 'companion', title: 'A', companionId: 'a', seed: 1, members: ['companion:a'], overflow: 0 },
    { id: 'companion:b', kind: 'companion', title: 'B', companionId: 'b', seed: 2, members: ['companion:b'], overflow: 0 },
    { id: 'project:/p', kind: 'project', title: 'p', seed: 3, members: ['task:1'], overflow: 0 },
  ];
  for (const width of [16, 18, 26, 30, 45, 60]) {
    const plain = buildLayout(teams, width, new Map());
    const tall = buildLayout(teams, width, new Map(), { minH: plain.h + 12 });
    assert.equal(tall.h, plain.h, `a taller window changes nothing (width ${width})`);
    assert.equal(tall.signature, plain.signature);
    assert.equal(tall.lobby, null);
    assert.ok(!tall.zones.some((z) => z.kind === 'lobby'));
    assert.ok(!tall.furniture.some((f) => f.type === 'bench' || f.runner), 'no benches or runner');
    // By the door: a plant either side, one row in from the open row in front of the door.
    const plants = tall.furniture.filter((f) => f.entrancePlant);
    assert.equal(plants.length, 2, `two entrance plants (width ${width})`);
    for (const f of plants) {
      assert.equal(f.y, tall.h - 3);
      assert.equal(Math.abs(f.x - tall.entrance.x), 2);
    }
    reachableAll(tall);
  }
});

test('narrower windows: the lounge has a row to itself under the rooms, then one team per row', () => {
  const room = (id, seed) => ({ id: `companion:${id}`, kind: 'companion', title: id, companionId: id, seed, members: [`companion:${id}`], overflow: 0 });
  const team = (id, seed, members, quietOnly = false) => ({ id: `project:/${id}`, kind: 'project', title: id, seed, members, overflow: 0, quietOnly });
  const teams = [room('a', 1), room('b', 2), room('c', 3), team('p', 4, ['task:1']), team('q', 5, ['task:2', 'task:3']), team('z', 6, ['task:4'], true)];
  for (const width of [16, 17, 25, 26, 33, 39]) {
    const L = buildLayout(teams, width, new Map());
    const lounge = L.zones.find((z) => z.kind === 'lounge');
    const rooms = L.zones.filter((z) => z.kind === 'room');
    const tz = L.zones.filter((z) => z.kind === 'team');
    for (const r of rooms) assert.ok(r.y + r.h <= lounge.y, `rooms above the lounge (width ${width})`);
    for (const z of tz) assert.ok(z.y >= lounge.y + lounge.h, `teams below the lounge (width ${width})`);
    // One team per row, in model order (people first, empty-desk projects last).
    assert.deepEqual(tz.map((z) => z.team.id), ['project:/p', 'project:/q', 'project:/z']);
    for (let i = 1; i < tz.length; i++) assert.ok(tz[i].y >= tz[i - 1].y + tz[i - 1].h, `stacked (width ${width})`);
    reachableAll(L);
  }
  // Wide: teams with people come first and share rows; the lounge comes before empty-desk projects.
  const wide = buildLayout(teams, 60, new Map());
  const lz = wide.zones.find((z) => z.kind === 'lounge');
  const zq = wide.zones.find((z) => z.team && z.team.id === 'project:/z');
  const zp = wide.zones.find((z) => z.team && z.team.id === 'project:/p');
  assert.ok(zp.y <= lz.y);
  assert.ok(zq.y >= lz.y || zq.x > lz.x);
  reachableAll(wide);
});
