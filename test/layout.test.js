import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildLayout, assignSeats, layoutSignature, loungeSplit, loungeStations, LOUNGE_H, LOUNGE_MAX_W, OUTER_WALL, WALL_FACE } from '../src/layout.js';
import { LEISURE } from '../src/sprites.js';
import { hasString } from '../src/i18n.js';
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
      // Under the outer north wall, one tile tall since the windows went (2026-12-07).
      assert.ok(z.y >= OUTER_WALL && z.y + z.h <= L.h - 1, `zone y-range in bounds`);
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

// Owner, 2026-12-10: 「不管有多少会话，办公室的高度都要从上面到下面铺满，现在下面是空白的看着怪怪的」. Before, the
// building was only as tall as what was in it and a taller window showed the page below.
test('the building reaches the bottom of the window: shorter, it is stretched with open floor above a short entrance', () => {
  const teams = [
    { id: 'companion:a', kind: 'companion', title: 'A', companionId: 'a', seed: 1, members: ['companion:a'], overflow: 0 },
    { id: 'companion:b', kind: 'companion', title: 'B', companionId: 'b', seed: 2, members: ['companion:b'], overflow: 0 },
    { id: 'project:/p', kind: 'project', title: 'p', seed: 3, members: ['task:1'], overflow: 0 },
  ];
  for (const style of ['open', 'rooms']) {
    for (const width of [16, 18, 26, 30, 45, 60]) {
      const what = `${style}, width ${width}`;
      const plain = buildLayout(teams, width, new Map(), { style });
      assert.equal(plain.h, plain.baseH);
      // A window no taller than what is in it changes nothing.
      const same = buildLayout(teams, width, new Map(), { style, minHeight: plain.h - 3 });
      assert.equal(same.h, plain.h, what);
      assert.equal(same.signature, plain.signature, what);
      // A taller one: the building goes down to it, the same blocks where they were.
      const tall = buildLayout(teams, width, new Map(), { style, minHeight: plain.h + 12 });
      assert.equal(tall.h, plain.h + 12, what);
      assert.equal(tall.baseH, plain.h, what);
      assert.notEqual(tall.signature, plain.signature, `a stretched building is rebuilt when the window's height changes (${what})`);
      assert.deepEqual(tall.zones.map((z) => [z.kind, z.x, z.y, z.w, z.h]), plain.zones.map((z) => [z.kind, z.x, z.y, z.w, z.h]), what);
      assert.deepEqual([...tall.desks.values()].map((d) => d.seat), [...plain.desks.values()].map((d) => d.seat), what);
      assert.equal(tall.lobby, null);
      assert.ok(!tall.zones.some((z) => z.kind === 'lobby'));
      assert.ok(!tall.furniture.some((f) => f.type === 'bench' || f.runner), 'no benches or runner');
      // The outer walls go all the way down; the rows over are open floor, with a tall plant
      // against each side wall every few rows.
      assert.ok(tall.walls.some((w) => w.bottom && w.outer && w.y === tall.h - 1), what);
      const extra = tall.furniture.filter((f) => f.stretchPlant);
      assert.ok(extra.length >= 2, `plants along the walls (${what})`);
      for (const f of extra) {
        assert.ok(f.x === 1 || f.x === tall.w - 2, `against a side wall (${what})`);
        assert.ok(f.y >= plain.h - 1 && f.y <= tall.h - 5, `in the added floor, clear of the entrance (${what})`);
      }
      for (let y = plain.h - 2; y < tall.h - 3; y++) {
        for (let x = 1; x < tall.w - 1; x++) {
          if (extra.some((f) => f.x === x && f.y === y)) continue;
          assert.notEqual(tall.grid.get(x, y), TILE_BLOCKED, `floor at ${x},${y} (${what})`);
        }
      }
      assert.ok(!buildLayout(teams, width, new Map(), { style, minHeight: plain.h + 3 }).furniture.some((f) => f.stretchPlant), `a few rows more: no plants (${what})`);
      // By the door (two tiles in the middle of the south wall): a plant either side, one row in
      // from the open row in front of the door, mirrored around the middle of the building.
      const plants = tall.furniture.filter((f) => f.entrancePlant).sort((a, b) => a.x - b.x);
      assert.equal(plants.length, 2, `two entrance plants (${what})`);
      for (const f of plants) assert.equal(f.y, tall.h - 3);
      assert.equal(tall.door.y, tall.h - 1);
      assert.equal(tall.door.w, 2);
      assert.equal(tall.door.x * 2 + 2, tall.w, `door in the middle (${what})`);
      assert.equal(plants[0].x + plants[1].x + 1, tall.w, `plants mirrored (${what})`);
      assert.equal(plants[0].x, tall.door.x - 2);
      reachableAll(tall);
    }
  }
});

// 2026-12-05, owner's request: in the sidebar two one-desk projects could only be stacked, never
// put side by side, because narrow windows gave every block other than a room a row of its own.
// That rule (tested here before) is gone: blocks share a row whenever they fit, at every width.
// Owner's layout (2026-12-07): buddy rooms on top, the lounge in the middle, project areas below.
// Rewritten from the earlier "narrow windows" test, where the lounge was one block among the
// others and could share a row with project areas: now it has a row of its own.
test('three tiers: rooms on top, the lounge in the middle, project areas below; blocks share a row within a tier whenever they fit', () => {
  const room = (id, seed) => ({ id: `companion:${id}`, kind: 'companion', title: id, companionId: id, seed, members: [`companion:${id}`], overflow: 0 });
  const team = (id, seed, members, quietOnly = false) => ({ id: `project:/${id}`, kind: 'project', title: id, seed, members, overflow: 0, quietOnly });
  const teams = [room('a', 1), room('b', 2), room('c', 3), team('p', 4, ['task:1']), team('r', 5, ['task:5']), team('q', 6, ['task:2', 'task:3']), team('z', 7, ['task:4'], true)];
  const rowsOf = (L) => {
    const byY = new Map();
    for (const z of L.zones.filter((q) => q.key || q.kind === 'lounge')) byY.set(z.y, (byY.get(z.y) || []).concat([z]));
    return [...byY.entries()].sort((a, b) => a[0] - b[0]).map(([, zs]) => zs.sort((a, b) => a.x - b.x).map((z) => (z.team ? z.team.id : 'lounge')));
  };
  for (const width of [16, 17, 25, 26, 33, 39, 48, 60, 74, 100, 130]) {
    const L = buildLayout(teams, width, new Map());
    const rows = rowsOf(L);
    const li = rows.findIndex((r) => r.includes('lounge'));
    assert.ok(li > 0, `the lounge row comes after the rooms (width ${width})`);
    assert.ok(rows[li].every((k) => k === 'lounge'), `the lounge row holds only lounges (width ${width})`);
    assert.ok(rows.slice(0, li).flat().every((k) => k.startsWith('companion:')), `only rooms above the lounge (width ${width})`);
    assert.ok(rows.slice(li + 1).flat().every((k) => k.startsWith('project:')), `only project areas below the lounge (width ${width})`);
    assert.equal(rows.filter((r) => r.includes('lounge')).length, 1, 'one lounge row');
    // Reading order within each tier is the automatic order.
    assert.deepEqual(rows.flat().filter((k) => k !== 'lounge'), ['companion:a', 'companion:b', 'companion:c', 'project:/p', 'project:/r', 'project:/q', 'project:/z'], `order (width ${width})`);
    // Every zone says which tier it is in.
    for (const z of L.zones.filter((q) => q.key || q.kind === 'lounge')) assert.equal(z.tier, z.kind === 'room' ? 'rooms' : z.kind === 'lounge' ? 'lounge' : 'teams');
    reachableAll(L);
  }
  // The sidebar (16 tiles): the two one-desk projects side by side; the wider project on its own.
  assert.deepEqual(rowsOf(buildLayout(teams, 17, new Map())), [['companion:a', 'companion:b'], ['companion:c'], ['lounge'], ['project:/p', 'project:/r'], ['project:/q'], ['project:/z']]);
  // A bit wider (26 tiles): the rooms in one row, the lounge alone, the projects two by two.
  assert.deepEqual(rowsOf(buildLayout(teams, 26, new Map())), [['companion:a', 'companion:b', 'companion:c'], ['lounge'], ['project:/p', 'project:/r'], ['project:/q', 'project:/z']]);
});

// Owner, 2026-12-07: "平台太宽的话休息区可以分为两块甚至 3 块".
test('the lounge tier: one lounge in narrow windows, two side by side in wide ones, three in very wide ones', () => {
  assert.deepEqual(loungeSplit(14).themes, ['mixed']);
  assert.deepEqual(loungeSplit(32).themes, ['mixed']);
  assert.deepEqual(loungeSplit(34).themes, ['main', 'games']);
  assert.deepEqual(loungeSplit(56).themes, ['main', 'games']);
  assert.deepEqual(loungeSplit(60).themes, ['games', 'main', 'tea']);
  for (let inner = 14; inner <= 160; inner += 2) {
    const sp = loungeSplit(inner);
    assert.equal(sp.w % 2, 0, `even lounge width at ${inner}`);
    assert.ok(sp.w * sp.k + (sp.k - 1) <= inner, `lounges fit at ${inner}`);
    if (sp.k > 1) assert.ok(sp.w <= LOUNGE_MAX_W && sp.w >= 16, `lounge width ${sp.w} at ${inner}`);
  }
  const teams = sampleTeams();
  for (const width of [16, 26, 40, 60, 80, 100, 140]) {
    const L = buildLayout(teams, width, new Map());
    const lounges = L.zones.filter((z) => z.kind === 'lounge');
    assert.ok(lounges.length >= 1 && lounges.length <= 3);
    assert.deepEqual(L.lounges.map((z) => z.y), lounges.map(() => lounges[0].y), 'side by side, in one row');
    for (const z of lounges) {
      assert.equal(z.h, LOUNGE_H);
      assert.equal(z.key, null, 'a lounge is not a block the owner can move');
      // Its own back wall, with the end columns left open to walk past.
      const wall = L.walls.find((w) => w.lounge && w.y === z.y && w.x === z.x + 1);
      assert.ok(wall && wall.w === z.w - 2 && wall.face, `back wall (width ${width})`);
      assert.notEqual(L.grid.get(z.x, z.y), 1, 'left end open');
      assert.notEqual(L.grid.get(z.x + z.w - 1, z.y), 1, 'right end open');
    }
    // The main lounge (the one with the cat bed and the tree corner) is always there, once.
    const main = lounges.filter((z) => z.theme === 'main' || z.theme === 'mixed');
    assert.equal(main.length, 1);
    assert.equal(L.lounge, main[0]);
    assert.ok(L.catHome && L.catHome.x >= main[0].x && L.catHome.x < main[0].x + main[0].w, 'the cat lives in the main lounge');
    assert.equal(L.furniture.filter((f) => f.type === 'catBed').length, 1, 'one cat bed');
    assert.equal(L.furniture.filter((f) => f.type === 'treeSpot').length, 1, 'one tree corner');
    reachableAll(L);
  }
  // Narrow: one lounge across the inside; 60 tiles: two; 100 tiles: three, the main one in the middle.
  assert.equal(buildLayout(teams, 16, new Map()).lounges.length, 1);
  assert.equal(buildLayout(teams, 60, new Map()).lounges.length, 2);
  const wide = buildLayout(teams, 100, new Map());
  assert.deepEqual(wide.lounges.slice().sort((a, b) => a.x - b.x).map((z) => z.theme), ['games', 'main', 'tea']);
});

test('lounge spots: every activity has an icon and words in Chinese and English; sofa seats are seats', () => {
  const seen = new Set();
  for (const theme of ['mixed', 'main', 'games', 'tea']) {
    for (const w of [14, 16, 22, 26, 32]) {
      const plan = loungeStations(w, theme);
      for (const st of plan.stations) {
        assert.ok(!st.type || st.x >= 1 && st.x + st.w <= w - 1, `${theme} ${w}: ${st.type} inside the free end columns`);
        for (const sp of st.spots) {
          seen.add(sp.activity);
          assert.ok(LEISURE.includes(sp.activity), `${sp.activity} has an icon`);
          assert.ok(sp.x >= 1 && sp.x <= w - 2, `${theme} ${w}: spot inside`);
        }
      }
      if (theme === 'main' || theme === 'mixed') assert.ok(plan.catHome, `${theme} ${w}: cat corner`);
      else assert.equal(plan.catHome, null);
    }
  }
  for (const a of LEISURE) for (const lang of ['zh-CN', 'en']) assert.ok(hasString(lang, 'activity_' + a), `${lang} activity_${a}`);
  for (const k of ['on_break', 'lounge_games', 'lounge_tea', 'cat_meow', 'tier_rooms', 'tier_teams', 'arrangeBlocked_rooms', 'arrangeBlocked_teams']) for (const lang of ['zh-CN', 'en']) assert.ok(hasString(lang, k), `${lang} ${k}`);
  for (const a of ['coffee', 'fire', 'books', 'arcade', 'chat', 'daydream', 'cat', 'chess', 'nap', 'guitar', 'foosball']) assert.ok(seen.has(a), `some lounge has ${a}`);
  const L = buildLayout(sampleTeams(), 26, new Map());
  const sofas = L.furniture.filter((f) => f.type === 'sofa');
  assert.ok(sofas.length >= 1);
  for (const f of sofas) {
    const seats = L.restSpots.filter((r) => r.y === f.y && r.x >= f.x && r.x < f.x + f.w);
    assert.equal(seats.length, f.w, 'one seat per sofa tile');
    assert.ok(seats.every((r) => r.sit), 'sofa spots are seats');
  }
  assert.ok(L.restSpots.filter((r) => !r.sit).every((r) => !L.furniture.some((f) => f.type === 'sofa' && r.y === f.y && r.x >= f.x && r.x < f.x + f.w)));
});

test('wider windows give the lounge tier more spots (never fewer for the same split)', () => {
  const teams = sampleTeams();
  let prev = null;
  for (let width = 16; width <= 140; width += 2) {
    const L = buildLayout(teams, width, new Map());
    const n = L.restSpots.length;
    const k = L.lounges.length;
    if (prev && prev.k === k) assert.ok(n >= prev.n, `width ${width}: ${n} spots < ${prev.n}`);
    // Splitting into two or three lounges costs a few spots right at the switch (each lounge keeps
    // its end columns open), never more than a handful.
    if (prev && k > prev.k) assert.ok(n >= prev.n - 4, `width ${width}: splitting the lounge keeps about as many spots (${n} vs ${prev.n})`);
    prev = { n, k };
  }
  const spots = (w) => buildLayout(teams, w, new Map()).restSpots.length;
  assert.ok(spots(60) > spots(36) && spots(100) > spots(60), 'much wider windows have many more places to take a break');
});

test('rows that hold only rooms share them out evenly (no room left alone under a full row)', () => {
  const rooms = ['a', 'b', 'c', 'd', 'e', 'f', 'g'].map((n) => team('companion:' + n, 'companion', ['companion:' + n], { companionId: n }));
  for (const W of [16, 18, 22, 30, 37, 39, 48]) {
    const L = buildLayout([...rooms, team('project:/p', 'project', ['task:1'])], W, new Map());
    const rows = new Map();
    for (const z of L.zones.filter((q) => q.key)) rows.set(z.y, (rows.get(z.y) || []).concat([z.kind]));
    const counts = [...rows.values()].filter((kinds) => kinds.every((k) => k === 'room')).map((kinds) => kinds.length);
    assert.ok(Math.max(...counts) - Math.min(...counts) <= 1, `W ${W}: rooms per room-only row ${counts}`);
  }
});

// 2026-12-05, owner's request: "these two offices' backgrounds are not centred, and the desk in the
// middle is not centred either". Desks are 2 tiles wide, so areas, rooms and the building are an
// even number of tiles wide; desks then sit exactly in the middle of their carpet or room, and each
// row exactly in the middle of the building.
test('desks sit in the middle of their area or room, and every row in the middle of the building', async () => {
  const { buildModel } = await import('../src/model.js');
  const { demoSnapshot } = await import('../src/demo.js');
  const now = Date.parse('2026-12-05T15:00:00+08:00');
  const demo = buildModel(demoSnapshot(60000, now), { now });
  const delegated = [
    team('companion:x', 'companion', ['companion:x', 'session:x1'], { companionId: 'x' }),
    team('companion:y', 'companion', ['companion:y', 'session:y1', 'session:y2', 'session:y3'], { companionId: 'y' }),
    team('project:/one', 'project', ['task:o1']),
    team('project:/two', 'project', ['task:t1', 'task:t2']),
    team('project:/many', 'project', ['task:m1', 'task:m2', 'task:m3', 'task:m4', 'task:m5', 'task:m6']),
  ];
  for (const [name, teams, entities] of [['demo', demo.teams, demo.entities], ['sample', sampleTeams(), null], ['delegated', delegated, null]]) {
    for (let W = 16; W <= 100; W += 1) {
      const L = buildLayout(teams, W, new Map(), entities ? { entities } : {});
      const at = `${name}, width ${W}`;
      assert.equal(L.w % 2, 0, `even building: ${at}`);
      // Rows: equal space between the outer walls and the first / last block.
      const rows = new Map();
      for (const z of L.zones.filter((q) => q.key)) rows.set(z.y, (rows.get(z.y) || []).concat([z]));
      for (const zs of rows.values()) {
        const lo = Math.min(...zs.map((z) => z.x));
        const hi = Math.max(...zs.map((z) => z.x + z.w));
        assert.equal(lo - 1, L.w - 1 - hi, `row centred: ${at} (${zs.map((z) => z.kind).join(',')})`);
      }
      for (const z of L.zones.filter((q) => q.teamId)) {
        const desks = [...L.desks.values()].filter((d) => d.teamId === z.teamId);
        if (z.kind === 'room') {
          const boss = desks.find((d) => d.facing === 'down');
          const inner = z.inner;
          if (boss) assert.equal(boss.desk.x - inner.x, inner.x + inner.w - boss.desk.x - boss.desk.w, `buddy desk centred: ${at} ${z.teamId}`);
          const small = desks.filter((d) => d.facing === 'up');
          if (small.length) {
            const a = Math.min(...small.map((d) => d.desk.x));
            const b = Math.max(...small.map((d) => d.desk.x + 2));
            const fullRow = small.filter((d) => d.desk.y === small[0].desk.y);
            if (fullRow.length === small.length || fullRow.length > 1) assert.equal(a - inner.x, inner.x + inner.w - b, `delegated desks centred: ${at} ${z.teamId}`);
          }
          // The doorway is in the middle of the south wall.
          const doors = L.furniture.filter((f) => f.type === 'roomDoor' && f.teamId === z.teamId).map((f) => f.x);
          assert.equal(Math.min(...doors) - z.x, z.x + z.w - Math.max(...doors) - 1, `door centred: ${at} ${z.teamId}`);
        } else if (desks.length) {
          // Open areas: the first desk row is full (later rows fill from the left).
          const top = Math.min(...desks.map((d) => d.desk.y));
          const first = desks.filter((d) => d.desk.y === top);
          const a = Math.min(...first.map((d) => d.desk.x));
          const b = Math.max(...first.map((d) => d.desk.x + 2));
          assert.equal(a - z.x, z.x + z.w - b, `desks centred on the carpet: ${at} ${z.teamId}`);
        }
      }
    }
  }
});

test('lounge spot ids are unique across all lounges', () => {
  for (const width of [16, 40, 60, 100]) {
    const L = buildLayout(sampleTeams(), width, new Map());
    const ids = L.restSpots.map((s) => s.id);
    assert.equal(new Set(ids).size, ids.length, `width ${width}`);
  }
});

// Owner, 2026-12-07: "把办公室的窗户去了吧，不需要做一个这个窗户".
test('no windows: the outer north wall is one tile, so everything below moves up a tile', () => {
  assert.equal(OUTER_WALL, 1);
  for (const width of [16, 18, 26, 40, 60, 100]) {
    const L = buildLayout(sampleTeams(), width, new Map());
    assert.deepEqual(L.windows, [], 'no windows');
    const outer = L.walls.find((w) => w.outer && w.face);
    assert.equal(outer.h, OUTER_WALL, `outer wall height (width ${width})`);
    for (let x = 0; x < L.w; x++) assert.equal(L.grid.get(x, 0), 1, 'the wall row is solid');
    // The first row starts right under it (or one corridor row lower, when a corridor runs along
    // the outer walls); in the sidebar there is no corridor.
    const top = Math.min(...L.zones.map((z) => z.y));
    assert.ok(top === OUTER_WALL || top === OUTER_WALL + 1, `first row (width ${width})`);
    if (L.narrow) assert.equal(top, OUTER_WALL);
    reachableAll(L);
  }
});

test('rooms keep their two-tile wall: a waiting buddy in the first row still has room for the marker and the name tag', () => {
  // The buddy sits right under the room's wall; their marker (about 20 px) and name tag (18 px +
  // gaps) go above the head. With a one-tile room wall they would be pushed off the top of the page.
  for (const width of [16, 18, 26, 40, 60]) {
    const L = buildLayout(sampleTeams(), width, new Map());
    const rooms = L.zones.filter((z) => z.kind === 'room');
    const firstRow = Math.min(...rooms.map((z) => z.y));
    for (const z of rooms.filter((r) => r.y === firstRow)) {
      assert.equal(z.inner.y - z.y, WALL_FACE, 'room wall height');
      const d = L.desks.get(z.team.members[0]);
      const head = d.seat.y * 24 - 12; // top of the head, as drawn
      assert.ok(head - 3 - 20 - 26 >= 0, `marker and tag fit above ${z.team.id} at width ${width}`);
    }
  }
});
