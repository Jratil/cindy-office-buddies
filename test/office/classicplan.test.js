// Where everything stands in the open plan (office/openplan.js) and among the desks (office/grid.js workFloor): the owner's office with the
// meeting room, the buddies, the lounges, the corners, the projects, at every width and for offices of every size.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildLayout } from '../../src/office/layout.js';
import { workFloor, gridPlan, CORNER_STEP, UNIT_H } from '../../src/office/grid.js';
import { MEET_W, MEET_W_BIG, ME_W } from '../../src/office/openplan.js';
import { CORNER_NAMES, CORNER_W, CORNER_H } from '../../src/office/corners.js';
import { TILE_BLOCKED, TILE_FREE } from '../../src/office/path.js';
import { makeRng } from '../../src/shared/util.js';

const team = (id, kind, members) => ({ id, kind, title: id, members, seed: id.length * 7, ...(kind === 'companion' ? { companionId: id } : {}) });
const list = (n, name) => Array.from({ length: n }, (_, i) => name(i));
/** An office: `own` the conversations each buddy started, `sizes` the tasks of each project, `chats` the owner's own conversations. */
const office = ({ own = [], sizes = [], chats = 0 }) => [
  ...own.map((n, b) => team(`companion:${b}`, 'companion', [`companion:${b}`, ...list(n, (i) => `session:${b}-${i}`)])),
  ...sizes.map((n, p) => team(`project:/p${p}`, 'project', list(n, (i) => `task:${p}-${i}`))),
  ...(chats ? [team('standalone', 'standalone', list(chats, (i) => `session:c${i}`))] : []),
];
const plan = (teams, width, extra = {}) => buildLayout(teams, width, new Map(), { style: 'classic', me: true, meet: true, corners: true, bowl: true, ...extra });
const apart = (p, q) => p.x + p.w <= q.x || q.x + q.w <= p.x || p.y + p.h <= q.y || q.y + q.h <= p.y;

/** The tiles somebody gets to from the front door: free ones, and seats and places beside those. */
function reached({ grid, entrance }) {
  const seen = new Uint8Array(grid.w * grid.h);
  const next = [[entrance.x, entrance.y]];
  seen[entrance.y * grid.w + entrance.x] = 1;
  while (next.length) {
    const [x, y] = next.pop();
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const i = (y + dy) * grid.w + x + dx;
      if (seen[i] || grid.get(x + dx, y + dy) === TILE_BLOCKED) continue;
      seen[i] = 1;
      if (grid.get(x + dx, y + dy) === TILE_FREE) next.push([x + dx, y + dy]);
    }
  }
  return (p) => seen[p.y * grid.w + p.x] === 1;
}

const OFFICES = {
  sidebar: { own: [3, 0, 1, 0], sizes: [6, 11] },
  many: { own: [1, 0, 2, 0, 0, 0, 1], sizes: [2, 14, 1, 5, 3, 9, 4], chats: 7 },
  alone: { own: [0], sizes: [2] },
  two: { own: [0, 5], sizes: [], chats: 2 },
  nobody: { sizes: [3, 3, 3] },
  chats: { chats: 4 },
  empty: {},
  uneven: { own: [6, 0, 1, 0], sizes: [6] },
  crowd: { own: [0, 0, 7, 1, 0, 0, 2, 5], sizes: [4, 1] },
};

test('at every width, whatever is in the office: everything is there once, nothing stands on anything else, and all of it can be reached', () => {
  for (const [name, what] of Object.entries(OFFICES)) {
    const teams = office(what);
    for (const setting of [{}, { loungeAt: 'bottom' }, { standaloneAt: 'above' }]) {
      for (let width = 16; width <= 100; width += setting.loungeAt || setting.standaloneAt ? 14 : 2) {
        const at = `${name} ${width} ${JSON.stringify(setting)}`;
        const L = plan(teams, width, setting);
        assert.ok(L.w >= 18 && L.w % 2 === 0 && L.w >= Math.min(width, 18), at);
        assert.deepEqual(L.corners.map((c) => c.name).sort(), [...CORNER_NAMES].sort(), `${at}: the four corners`);
        const blocks = [...L.zones, ...L.corners];
        for (const b of blocks) assert.ok(b.x >= 1 && b.x + b.w <= L.w - 1 && b.y >= L.northWall && b.y + b.h <= L.h - 1, `${at}: ${b.kind || b.name} inside the walls`);
        blocks.forEach((p, i) => blocks.slice(i + 1).forEach((q) => assert.ok(apart(p, q), `${at}: ${p.kind || p.name} ${p.key || ''} over ${q.kind || q.name} ${q.key || ''}`)));
        // A free row under every corner, and a tile of floor between it and whatever is beside it, but for the areas' own free tiles.
        for (const c of L.corners) for (const z of L.zones) assert.ok(apart({ ...c, h: c.h + 1 }, z), `${at}: ${z.kind} ${z.key || ''} right under ${c.name}`);
        for (const c of L.corners) for (const z of L.zones.filter((q) => q.tier !== 'teams')) assert.ok(apart({ x: c.x - 1, y: c.y, w: c.w + 2, h: c.h }, z), `${at}: ${c.name} right beside ${z.kind}`);
        const there = reached(L);
        for (const p of [...L.restSpots, ...L.meet.seats, ...L.me.queue, ...[...L.desks.values()].flatMap((d) => [d.seat, ...d.stools])]) assert.ok(there(p), `${at}: nobody gets to ${p.x},${p.y} ${p.id || ''}`);
      }
    }
  }
});

test('with any of the corners switched off the others are there, nothing stands on anything else, everything is reached, and the floor is no longer for it', () => {
  const sets = Array.from({ length: 16 }, (_, bits) => CORNER_NAMES.filter((_, i) => bits & (1 << i)));
  for (const [name, what] of Object.entries(OFFICES)) {
    const teams = office(what);
    for (const width of [18, 20, 28, 40, 58, 72, 100]) {
      const height = new Map();
      for (const corners of sets) {
        const at = `${name} ${width} ${corners}`;
        const L = plan(teams, width, { corners });
        assert.deepEqual(L.corners.map((c) => c.name).sort(), corners.slice().sort(), at);
        const blocks = [...L.zones, ...L.corners];
        for (const b of blocks) assert.ok(b.x >= 1 && b.x + b.w <= L.w - 1 && b.y >= L.northWall && b.y + b.h <= L.h - 1, `${at}: inside the walls`);
        blocks.forEach((p, i) => blocks.slice(i + 1).forEach((q) => assert.ok(apart(p, q), `${at}: ${p.kind || p.name} over ${q.kind || q.name}`)));
        const there = reached(L);
        for (const p of [...L.restSpots, ...L.meet.seats, ...[...L.desks.values()].map((d) => d.seat)]) assert.ok(there(p), `${at}: nobody gets to ${p.x},${p.y}`);
        height.set(corners.length, Math.max(height.get(corners.length) || 0, L.h));
      }
      assert.ok(height.get(0) <= height.get(4), `${name} ${width}: ${[...height]}`);
      assert.deepEqual(plan(teams, width, { corners: CORNER_NAMES }).signature, plan(teams, width).signature, 'all of them by name are all of them');
      assert.deepEqual(plan(teams, width, { corners: [] }).signature, plan(teams, width, { corners: false }).signature);
    }
  }
});

test('the meeting room is right beside the owner\'s office under the windows, their glass wall shared; it never takes a row of its own', () => {
  for (const what of Object.values(OFFICES)) {
    for (let width = 16; width <= 100; width += 6) {
      const L = plan(office(what), width);
      assert.equal(L.me.y, L.northWall, 'right under the windows');
      assert.deepEqual([L.meet.x, L.meet.y, L.meet.h], [L.me.x + ME_W - 1, L.me.y, L.me.h], `width ${width}`);
      assert.ok([MEET_W, MEET_W_BIG].includes(L.meet.w));
      assert.ok(L.lounges.every((z) => z.y >= L.meet.y + L.meet.h + 1), 'the line at the owner\'s door between them and the lounge');
    }
  }
  // The buddies beside them where they fit, else right after the line in front of the door.
  const buddies = (L) => L.zones.filter((z) => z.kind === 'room');
  assert.ok(buddies(plan(office({ own: [0, 0, 0, 0] }), 40)).every((z) => z.y === 4));
  assert.ok(buddies(plan(office({ own: [0, 0, 0, 0] }), 30)).every((z) => z.y === 10));
  assert.equal(plan(office({ own: [0, 0, 0, 0] }), 60).meet.w, MEET_W_BIG, 'the bigger one where there is room');
  assert.equal(plan(office({ own: [0, 0, 0, 0] }), 18).meet.w, MEET_W);
});

test('the lounge stands between the buddies and the projects at every width; set to the bottom, after the projects', () => {
  for (const name of ['sidebar', 'many']) {
    for (let width = 18; width <= 90; width += 4) {
      const parts = (L) => [L.zones.filter((z) => z.kind === 'room'), L.lounges, L.zones.filter((z) => z.tier === 'teams')].map((zs) => [Math.min(...zs.map((z) => z.y)), Math.max(...zs.map((z) => z.y + z.h))]);
      const [buddies, lounge, desks] = parts(plan(office(OFFICES[name]), width));
      assert.ok(buddies[1] <= lounge[0] && lounge[1] <= desks[0], `${name} ${width}: in the middle`);
      const [, last, first] = parts(plan(office(OFFICES[name]), width, { loungeAt: 'bottom' }));
      assert.ok(first[1] <= last[0], `${name} ${width}: at the bottom`);
    }
  }
});

test('a sidebar shows a bit of everything: beside the first project desks the corners, one under the other from the top', () => {
  for (const what of [{ own: [0, 0, 0, 0], sizes: [6, 11] }, { own: [0, 0, 0], sizes: [4, 3, 8], chats: 2 }, { own: [0, 0, 0, 0], sizes: [12] }]) {
    for (const width of [18, 20]) {
      const L = plan(office(what), width);
      const areas = L.zones.filter((z) => z.tier === 'teams');
      const top = Math.min(...areas.map((z) => z.y));
      const [first, second] = [...L.corners].sort((p, q) => p.y - q.y || p.x - q.x);
      assert.deepEqual([first.y, second.y, first.x], [top, top + CORNER_STEP, second.x], `width ${width}: ${JSON.stringify(what)}`);
      assert.ok(areas.every((z) => z.y > second.y + CORNER_H || z.x + z.w <= first.x), 'right of the desks');
      // In a sidebar about 900 px high: 38 rows.
      assert.ok(second.y + second.h <= 38 && L.lounges[0].y + L.lounges[0].h <= 25, `width ${width}: two corners and the lounge in the first view`);
    }
  }
});

test('the floor in front of the buddies fills up too: under the desk with less in front of it, and under the glass rooms', () => {
  // In a sidebar two desks of two, side by side: many conversations in front of one of them.
  const beside = (own) => {
    const L = plan(office({ own, sizes: [6, 11] }), 18);
    return L.corners.filter((c) => c.y < L.lounges[0].y).map((c) => [c.name, c.x, c.y]);
  };
  assert.deepEqual(beside([5, 2, 0, 0]), [['gym', 10, 14], ['tennis', 10, 20]], 'two under the right one, a free row under its front');
  assert.deepEqual(beside([5, 2, 0, 1]), [['gym', 10, 18]], 'one where a conversation sits in front of it as well');
  assert.deepEqual(beside([0, 0, 5, 2]).map(([, x]) => x), [2, 2], 'or under the left one');
  assert.deepEqual(beside([3, 0, 0, 0]), [], 'not where it would make the row longer');
  // With tags under the last chairs a row stays free before the next buddies; without, they sit right under the chairs.
  const next = (own) => {
    const L = plan(office({ own }), 18);
    const rows = [...new Set(L.zones.filter((z) => z.kind === 'room').map((z) => z.y))];
    return rows[1] - Math.max(...[...L.desks.values()].filter((d) => d.facing === 'up' && d.seat.y < rows[1]).map((d) => d.seat.y));
  };
  assert.deepEqual([next([3, 0, 0, 0, 0, 0]), next([1, 1, 0, 0, 0, 0])], [2, 1]);
  // Beside the owner's office the row goes on under that.
  const L = plan(office({ own: [6, 2, 0, 0], sizes: [6] }), 40);
  const under = L.corners.filter((c) => c.y === L.me.y + L.me.h + 1);
  assert.equal(under.length, 2);
  assert.ok(under.every((c) => c.x >= L.me.x && c.x + c.w <= L.meet.x + L.meet.w));
});

test('a wide window has the corners beside the lounge, the owner\'s office and the buddies, and all of a small office in one view', () => {
  const L = plan(office({ own: [1, 0, 1, 0], sizes: [6, 11] }), 52);
  const at = Object.fromEntries(L.corners.map((c) => [c.name, c]));
  assert.equal(at.garden.y, L.northWall, 'the garden by the windows');
  for (const name of ['gym', 'tennis']) assert.equal(at[name].y, L.lounges[0].y + 1, `${name} beside the lounge`);
  assert.ok(at.gym.x < L.lounges[0].x && at.tennis.x > L.lounges.at(-1).x, 'one at either end');
  assert.ok(L.baseH <= 34, `${L.baseH} rows`);
  // More of them beside the lounges the wider it gets.
  const beside = (width) => {
    const M = plan(office(OFFICES.sidebar), width);
    return M.corners.filter((c) => c.y === M.lounges[0].y + 1).length;
  };
  assert.deepEqual([18, 24, 26, 34, 52, 60, 68, 90].map(beside), [0, 1, 1, 2, 2, 3, 4, 4]);
});

test('where things stand depends on the width and the teams, never on the height of the window', () => {
  for (const width of [18, 30, 52, 80]) {
    const [low, high] = [0, 120].map((minHeight) => plan(office(OFFICES.sidebar), width, { minHeight }));
    assert.ok(high.h === 120 && low.h < 90);
    const places = (L) => JSON.stringify([L.corners, L.me, L.meet, L.zones.filter((z) => z.kind !== 'lounge').map((z) => [z.kind, z.x, z.y, z.w, z.h]), L.lounges[0].x, L.lounges[0].y]);
    assert.ok(places(low) === places(high), `width ${width}`);
  }
});

// ── The work floor ─────────────────────────────────────────────────────────────────────────────

/** What takes which cells of a floor: the areas, the conversations and the corners, in tiles (a column is one wide here). */
function blocksOf(floor) {
  const bottom = (unit, rows) => floor.tops[unit + rows - 1] + UNIT_H - 1;
  return [
    ...floor.places.map((p, i) => ({ what: `area ${i}`, x: p.col, y: floor.tops[p.unit], w: floor.shapes[i].cols, h: bottom(p.unit, floor.shapes[i].rows) - floor.tops[p.unit] })),
    ...(floor.row ? [{ what: 'conversations', x: 0, y: floor.tops[floor.row.unit], w: floor.row.cols, h: bottom(floor.row.unit, floor.row.rows) - floor.tops[floor.row.unit] }] : []),
    ...floor.corners.map((c, i) => ({ what: `corner ${i}`, x: c.col, y: c.y, w: 1, h: CORNER_H })),
  ];
}

test('the work floor without corners: the grid of the areas, the conversations under it in as many columns as fit', () => {
  const floor = workFloor({ desks: [2, 4], loose: 5 }, 3);
  const grid = gridPlan([2, 4], 3);
  assert.deepEqual([floor.shapes, floor.places], [grid.shapes, grid.places]);
  assert.deepEqual(floor.row, { unit: 2, cols: 3, rows: 2 });
  assert.deepEqual([floor.cols, floor.corners.length], [3, 0]);
  assert.deepEqual(workFloor({ desks: [2, 4], loose: 1, above: true }, 3).row, { unit: 0, cols: 1, rows: 1 });
});

test('the work floor with corners, two columns: they stand beside the desks from the top, and more desks go on under them', () => {
  const floor = workFloor({ desks: [2, 4], corners: 4 }, 2);
  assert.deepEqual(floor.corners, [0, 1, 2, 3].map((k) => ({ col: 1, y: k * CORNER_STEP })));
  assert.deepEqual(floor.places, [{ col: 0, unit: 0 }, { col: 0, unit: 2 }]);
  const long = workFloor({ desks: [2, 4, 3, 3, 5], corners: 4 }, 2);
  assert.deepEqual(long.corners.slice(0, 2), [{ col: 1, y: 0 }, { col: 1, y: CORNER_STEP }]);
  assert.ok(blocksOf(long).some((b) => b.what.startsWith('area') && b.x + b.w === 2 && b.y >= 2 * CORNER_STEP), 'an area under them');
  // Little work: they do not make the floor taller than it has to be.
  assert.equal(workFloor({ desks: [1], corners: 4 }, 2).tall, 3 * CORNER_STEP - 1, 'five things in two columns: three rows');
  assert.deepEqual(workFloor({ desks: [], corners: 1 }, 5), { ...workFloor({ desks: [], corners: 1 }, 5), cols: 1, corners: [{ col: 0, y: 0 }], tall: CORNER_H });
});

test('three columns and more: a corner does not push desks down where it can stand under them just as well', () => {
  const floor = workFloor({ desks: [2, 4], corners: 1 }, 3);
  assert.deepEqual([floor.places, floor.corners], [[{ col: 0, unit: 0 }, { col: 1, unit: 0 }], [{ col: 0, y: 10 }]]);
  // With a column to spare it is beside the first desks.
  assert.deepEqual(workFloor({ desks: [2, 4], corners: 1 }, 4).corners, [{ col: 3, y: 0 }]);
});

test('any work floor: all corners, nothing over anything else, a free row under each, no taller than corners in rows of their own would make it', () => {
  const random = makeRng(11);
  for (let k = 0; k < 400; k++) {
    const some = { desks: Array.from({ length: Math.floor(random() * 8) }, () => 1 + Math.floor(random() ** 2 * 7)), loose: random() < 0.5 ? 0 : 1 + Math.floor(random() * 5), above: random() < 0.5, corners: 1 + Math.floor(random() * 4) };
    for (const fit of [1, 2, 3, 5]) {
      const floor = workFloor(some, fit);
      const at = `${JSON.stringify(some)} in ${fit}`;
      assert.equal(floor.corners.length, some.corners, at);
      const blocks = blocksOf(floor);
      blocks.forEach((p, i) => blocks.slice(i + 1).forEach((q) => assert.ok(apart({ ...p, h: p.h + 1 }, { ...q, h: q.h + 1 }), `${at}: ${p.what} over ${q.what}`)));
      assert.ok(blocks.every((b) => b.x >= 0 && b.x + b.w <= floor.cols && floor.cols <= fit), at);
      assert.equal(floor.tall, Math.max(...blocks.map((b) => b.y + b.h)), `${at}: as tall as what is on it`);
      // Two columns wide, the first two beside the first desks come before that.
      const bare = workFloor({ ...some, corners: 0 }, fit).tall;
      if (fit !== 2) assert.ok(floor.tall <= bare + 1 + Math.ceil(some.corners / fit) * CORNER_STEP, `${at}: ${floor.tall} rows, ${bare} without them`);
      else assert.deepEqual(floor.corners.slice(0, 2).map((c) => [c.col, c.y]), [[1, 0], [1, CORNER_STEP]].slice(0, some.corners), at);
    }
  }
});

test('corners stay clear of the project desks: the mat is one column wide, the desks beside it keep their free tiles', () => {
  for (const width of [18, 24, 30, 52]) {
    const L = plan(office(OFFICES.many), width);
    for (const c of L.corners) {
      assert.deepEqual([c.w, c.h], [CORNER_W, CORNER_H]);
      const desks = L.furniture.filter((f) => f.type === 'sharedDesk' || f.type === 'buddyBench');
      for (const d of desks) assert.ok(apart({ x: c.x - 1, y: c.y, w: c.w + 1, h: c.h }, { x: d.x, y: d.y, w: d.w, h: 2 }), `width ${width}: ${c.name} by a desk at ${d.x},${d.y}`);
    }
  }
});
