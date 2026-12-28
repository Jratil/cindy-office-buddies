// The open plan's project areas in columns whose desk rows line up, and the conversations' own row below or above them (office/layout.js
// gridPlaces, gridPlan, opts.standaloneAt); the new layout's grid (lowGrid). Their other rules: open.test.js, openplan.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildLayout } from '../../src/office/layout.js';
import { UNIT_H, gridPlaces, gridPlan, lowGrid } from '../../src/office/grid.js';
import { buildModel } from '../../src/office/model.js';
import { demoSnapshot } from '../../src/demo/demo.js';
import { findPath } from '../../src/office/path.js';
import { makeRng } from '../../src/shared/util.js';

const NOW = 1_800_000_000_000;
const team = (id, kind, members, extra = {}) => ({ id, kind, title: id, members, seed: id.length * 7, ...extra });
const tasks = (key, n) => Array.from({ length: n }, (_, i) => `task:${key}${i}`);
const project = (key, n) => team(`project:/demo/${key}`, 'project', tasks(key, n), { path: `/demo/${key}` });
const chats = (n) => team('standalone', 'standalone', Array.from({ length: n }, (_, i) => `session:c${i}`));
const open = (teams, width, extra = {}) => buildLayout(teams, width, new Map(), { style: 'classic', ...extra });
const zoneOf = (L, teamId) => L.zones.find((z) => z.teamId === teamId);
const CLOSE = UNIT_H - 2; // desk rows with no name between them
const desksOf = (L, teamId) => L.furniture.filter((f) => f.type === 'sharedDesk' && f.teamId === teamId).sort((p, q) => p.y - q.y || p.x - q.x);

test('a short project goes under another short one, its desks on the line of the tall one\'s second row, nothing between them', () => {
  // Two columns (18 tiles): one row of desks, two rows, one row.
  const teams = [project('kite', 2), project('tide', 5), project('loom', 3)];
  const L = open(teams, 18);
  const [kite, tide, loom] = teams.map((t) => zoneOf(L, t.id));
  assert.equal(loom.x, kite.x, 'in the same column');
  assert.equal(loom.y, kite.y + kite.h + 1, 'right under it, a row for its name between');
  assert.ok(tide.x > kite.x, 'the tall one beside them');
  assert.equal(tide.y, kite.y, 'from the top');
  const [first, second] = desksOf(L, teams[1].id);
  assert.equal(desksOf(L, teams[2].id)[0].y, second.y, 'the same desk row across the columns');
  assert.equal(desksOf(L, teams[0].id)[0].y, first.y);
  assert.equal(second.y - first.y, UNIT_H);
  // Only floor between the first and the third: no machine, plant or anything else.
  const between = L.furniture.filter((f) => f.x >= kite.x && f.x < kite.x + kite.w && f.y >= kite.y + kite.h && f.y < loom.y);
  assert.deepEqual(between, []);
  assert.equal(Math.max(tide.y + tide.h, loom.y + loom.h) - kite.y, 2 * UNIT_H - 1, 'the grid two rows tall');
});

test('the grid fills from the top left: each area at the first place it fits, nothing left between two areas but at the end', () => {
  // A three-row area, then one-row ones: they fill the other column first, then come back under it.
  const narrow = (heights) => heights.map((rows) => ({ cols: 1, rows }));
  assert.deepEqual(gridPlaces(narrow([3, 1, 1, 1, 1]), 2).places, [{ col: 0, unit: 0 }, { col: 1, unit: 0 }, { col: 1, unit: 1 }, { col: 1, unit: 2 }, { col: 0, unit: 3 }]);
  // A two-row area that does not fit beside a one-row one waits for the next row.
  assert.deepEqual(gridPlaces(narrow([1, 1, 2]), 2).places, [{ col: 0, unit: 0 }, { col: 1, unit: 0 }, { col: 0, unit: 1 }]);
  for (const heights of [[1, 2, 1, 3, 1, 1], [4, 1, 1, 1, 1, 2, 2], [2, 2, 1, 1, 1], [1, 1, 2, 1, 2, 1, 1]]) {
    for (const cols of [2, 3, 4]) {
      const { places, tops, tall } = gridPlaces(narrow(heights), cols);
      const taken = new Set();
      const fits = (c, u, k) => Array.from({ length: k }, (_, j) => `${c},${u + j}`).every((key) => !taken.has(key));
      places.forEach((p, i) => {
        // No place before it, row by row, where it would have fitted.
        for (let u = 0; u <= p.unit; u++) {
          for (let c = 0; c < (u === p.unit ? p.col : cols); c++) assert.ok(!fits(c, u, heights[i]), `${heights} in ${cols}: area ${i} could have gone to ${c},${u}`);
        }
        assert.ok(fits(p.col, p.unit, heights[i]), `${heights} in ${cols}: area ${i} on a taken place`);
        for (let j = 0; j < heights[i]; j++) taken.add(`${p.col},${p.unit + j}`);
      });
      // A row in which an area begins leaves room for its name; the others come as close as desks can stand.
      assert.equal(tops.length, Math.max(...places.map((p, i) => p.unit + heights[i])));
      tops.forEach((y, u) => assert.equal(y, u ? tops[u - 1] + (places.some((p) => p.unit === u) ? UNIT_H : CLOSE) : 0, `${heights} in ${cols}: row ${u}`));
      assert.equal(tall, tops[tops.length - 1] + UNIT_H - 1);
    }
  }
});

test('desk rows of one area come close together, and leave room for a name only where another area begins beside them', () => {
  // Two rows each, side by side: nothing begins in the second row.
  const both = open([project('kite', 5), project('tide', 6)], 18);
  for (const id of ['project:/demo/kite', 'project:/demo/tide']) {
    const [first, second] = desksOf(both, id);
    assert.equal(second.y - first.y, CLOSE);
    assert.equal(zoneOf(both, id).h, UNIT_H - 1 + CLOSE);
  }
  // A third one begins there: its name needs the room, and the desk rows stay on one line.
  const third = open([project('kite', 2), project('tide', 6), project('loom', 1)], 18);
  const [first, second] = desksOf(third, 'project:/demo/tide');
  assert.equal(second.y - first.y, UNIT_H);
  assert.equal(desksOf(third, 'project:/demo/loom')[0].y, second.y);
  // The conversations' own row has no other area in it.
  const talk = desksOf(open([chats(15)], 18), 'standalone').map((d) => d.y);
  assert.deepEqual(talk.map((y) => y - talk[0]), [0, 0, CLOSE, CLOSE, 2 * CLOSE]);
});

test('a tall area spreads over the free columns beside it, as far as that makes the office lower', () => {
  const shapes = (desks, fit) => gridPlan(desks, fit).shapes.map((s) => `${s.cols}x${s.rows}`).join(' ');
  // Two and four desks with room for three columns: two rows instead of four.
  assert.equal(shapes([2, 4], 3), '1x2 2x2');
  assert.deepEqual(gridPlan([2, 4], 3).places, [{ col: 0, unit: 0 }, { col: 1, unit: 0 }]);
  assert.equal(shapes([2, 4], 2), '2x1 2x2', 'three full rows, not four with one half empty');
  assert.equal(shapes([2, 4], 1), '1x2 1x4');
  assert.equal(shapes([4], 3), '2x2', 'no wider than it takes: three columns need two rows as well');
  assert.equal(shapes([4], 4), '4x1');
  assert.equal(shapes([4, 4], 4), '2x2 2x2', 'also where one of them alone would not make it lower');
  assert.equal(shapes([2, 2, 2], 3), '1x2 1x2 1x2', 'nothing is spread for nothing');
  assert.equal(shapes([1, 1, 2], 3), '1x1 1x1 1x2', 'its second row close under the first is lower than a second row with a name');
  assert.equal(shapes([1, 1, 1, 1, 2], 3), '1x1 1x1 1x1 1x1 2x1', 'two full rows rather than three');
  assert.deepEqual(gridPlan([], 3), { cols: 0, shapes: [], places: [], tops: [], tall: 0 });
  const random = makeRng(7);
  for (let k = 0; k < 300; k++) {
    const desks = Array.from({ length: 1 + Math.floor(random() * 9) }, () => 1 + Math.floor(random() ** 2 * 8));
    let before = Infinity;
    for (let fit = 1; fit <= 7; fit++) {
      const plan = gridPlan(desks, fit);
      const at = `${desks} in ${fit}`;
      const single = desks.map((rows) => ({ cols: 1, rows }));
      assert.ok(plan.tall <= before && plan.tall <= gridPlaces(single, fit).tall, `${at}: never taller for more room, nor for spreading`);
      assert.equal(Math.max(...plan.places.map((p, i) => p.col + plan.shapes[i].cols)), plan.cols, `${at}: every column is used`);
      assert.ok(plan.cols === 1 || gridPlan(desks, plan.cols - 1).tall > plan.tall, `${at}: fewer columns would do`);
      const taken = plan.places.flatMap((p, i) => Array.from({ length: plan.shapes[i].cols * plan.shapes[i].rows }, (_, n) => `${p.col + (n % plan.shapes[i].cols)},${p.unit + Math.floor(n / plan.shapes[i].cols)}`));
      assert.equal(new Set(taken).size, taken.length, `${at}: two areas on one place`);
      before = plan.tall;
      plan.shapes.forEach((s, i) => {
        assert.ok(s.cols <= fit && s.rows === Math.ceil(desks[i] / s.cols), at);
        for (let cols = 1; cols < s.cols; cols++) {
          const slimmer = plan.shapes.map((x, j) => (j === i ? { cols, rows: Math.ceil(desks[i] / cols) } : x));
          assert.ok(gridPlaces(slimmer, plan.cols).tall > plan.tall, `${at}: area ${i} is wider than it takes`);
        }
      });
    }
  }
});

test('the desks of a spread area go left to right, then the next row, on the lines of the others; every place can be reached', () => {
  const teams = [project('kite', 5), project('tide', 10), chats(8)];
  const L = open(teams, 40);
  const [kite, tide] = teams.map((t) => zoneOf(L, t.id));
  const [near, far] = [desksOf(L, teams[0].id), desksOf(L, teams[1].id)];
  assert.deepEqual(far.map((d) => [d.x - tide.x, d.y - tide.y]), [[0, 2], [kite.w + 1, 2], [0, 2 + CLOSE], [kite.w + 1, 2 + CLOSE]], 'four desks, two and two');
  assert.deepEqual(far.map((d) => d.mask), ['111', '111', '111', '100']);
  const first = L.desks.get('task:tide3').desk;
  assert.deepEqual([first.x, first.y], [far[1].x, far[1].y], 'the fourth task sits at the desk to the right, not at the one below');
  assert.deepEqual([near[0].y, near[1].y], [far[0].y, far[2].y], 'the desk rows line up');
  assert.deepEqual([tide.x, tide.y, tide.w, tide.h], [kite.x + kite.w + 1, kite.y, 2 * kite.w + 1, kite.h], 'one block right beside its neighbour, as tall');
  for (const [id, d] of L.desks) for (const to of [d.seat, ...d.stools]) assert.ok(findPath(L.grid, L.entrance.x, L.entrance.y, to.x, to.y), id);
  // One column less: each goes over both, one above the other.
  const slim = open(teams, 24);
  assert.deepEqual(teams.slice(0, 2).map((t) => new Set(desksOf(slim, t.id).map((d) => d.x)).size), [2, 2]);
  assert.equal(zoneOf(slim, teams[1].id).y, zoneOf(slim, teams[0].id).y + UNIT_H);
});

test('an area over several columns always has a plant or a cooler, at the end of its first row', () => {
  for (let k = 0; k < 40; k++) {
    const teams = [project('kite', 5), project(`tide${k}`, 10)];
    const L = open(teams, 40);
    const zone = zoneOf(L, teams[1].id);
    const [mark, ...more] = L.furniture.filter((f) => f.lounge === 'pantry' && f.teamId === zone.teamId);
    assert.deepEqual([mark?.x, mark?.y, more.length], [zone.x + zone.w - 1, zone.y + 2, 0], teams[1].id);
    assert.ok(desksOf(L, zone.teamId).some((d) => d.y === mark.y && mark.x - (d.x + d.w) < 3 && mark.x >= d.x + d.w), 'beside a desk, not alone on the floor');
  }
});

test('the conversations are a row of their own under the projects, one row apart, on the same columns, left to right', () => {
  const teams = [project('kite', 3), project('tide', 1), project('loom', 2), chats(5)];
  const L = open(teams, 40);
  const band = zoneOf(L, 'standalone');
  const areas = L.zones.filter((z) => z.tier === 'teams' && !z.fixed);
  assert.ok(band.fixed && band.kind === 'standalone');
  assert.equal(band.y, Math.max(...areas.map((z) => z.y + z.h)) + 1, 'one row (its name) after the last project');
  const columns = new Set(areas.map((z) => z.x));
  const desks = desksOf(L, 'standalone');
  assert.deepEqual(desks.map((d) => [d.x, d.y, d.mask]), [[band.x, band.y + 2, '111'], [band.x + areas[0].w + 1, band.y + 2, '110']], 'three and two, side by side');
  for (const d of desks) assert.ok(columns.has(d.x), 'on a column of the grid');
  assert.equal(band.w, 2 * areas[0].w + 1, 'as wide as its two desks');
  // Not among the blocks that can be moved; its place is its own setting.
  assert.ok(!L.order.includes('standalone'));
});

test('set above, the conversations come right after the lounge and the projects one row after them', () => {
  const teams = [project('kite', 3), project('tide', 4), chats(2)];
  const below = open(teams, 40);
  const above = open(teams, 40, { standaloneAt: 'above' });
  const lounge = above.zones.find((z) => z.kind === 'lounge');
  const band = zoneOf(above, 'standalone');
  const areas = above.zones.filter((z) => z.tier === 'teams' && !z.fixed);
  assert.equal(band.y, zoneOf(below, 'project:/demo/kite').y, 'where the projects began');
  assert.ok(band.y >= lounge.y + lounge.h);
  assert.equal(Math.min(...areas.map((z) => z.y)), band.y + band.h + 1);
  assert.notEqual(above.signature, below.signature, 'another floor plan');
  assert.equal(open(teams, 40, { standaloneAt: 'below' }).signature, below.signature, 'below is the default');
  assert.equal(open(teams, 40, { standaloneAt: 'sideways' }).signature, below.signature, 'and anything else means it');
  const none = teams.slice(0, 2);
  assert.equal(open(none, 40, { standaloneAt: 'above' }).signature, open(none, 40).signature);
});

test('many conversations take as many columns as fit, then another row; their seats stay when one leaves', () => {
  const twelve = chats(12);
  const narrow = open([project('kite', 1), project('tide', 1), twelve], 18);
  const wide = open([project('kite', 1), project('tide', 1), twelve], 60);
  const rows = (L) => [...new Set(desksOf(L, 'standalone').map((d) => d.y))].length;
  assert.equal(desksOf(narrow, 'standalone').length, 4);
  assert.equal(rows(narrow), 2, 'two columns: two rows of two desks');
  assert.equal(rows(wide), 1, 'room for four: one row');
  // One set of columns for the projects and the conversations: every desk's x is on it.
  for (const L of [narrow, wide]) {
    const xs = L.furniture.filter((f) => f.type === 'sharedDesk').map((f) => f.x);
    const x0 = Math.min(...xs);
    const pitch = zoneOf(L, 'project:/demo/kite').w + 1;
    for (const x of xs) assert.equal((x - x0) % pitch, 0, `${L.w} tiles: a desk off the columns at ${x}`);
  }
  const memory = new Map();
  const first = buildLayout([twelve], 40, memory, { style: 'classic' });
  const seat = (L, id) => L.desks.get(id).seat;
  const kept = buildLayout([{ ...twelve, members: twelve.members.filter((id) => id !== 'session:c3') }], 40, memory, { style: 'classic' });
  for (const id of ['session:c0', 'session:c7', 'session:c11']) assert.deepEqual(seat(kept, id), seat(first, id), id);
});

test('rooms style: the conversations alone in a row too, under the project areas or above them', () => {
  const teams = [team('companion:a', 'companion', ['companion:a']), project('kite', 2), project('tide', 1), chats(2), project('loom', 1)];
  for (const width of [24, 40, 64]) {
    const below = buildLayout(teams, width, new Map(), { style: 'rooms' });
    const above = buildLayout(teams, width, new Map(), { style: 'rooms', standaloneAt: 'above' });
    const areas = (L) => L.zones.filter((z) => z.tier === 'teams' && z.teamId !== 'standalone');
    const b = zoneOf(below, 'standalone');
    const a = zoneOf(above, 'standalone');
    assert.ok(areas(below).every((z) => z.y + z.h < b.y), `${width}: under all of them`);
    assert.ok(areas(above).every((z) => z.y > a.y + a.h), `${width}: over all of them`);
    assert.ok(!below.zones.some((z) => z !== b && z.tier === 'teams' && z.y === b.y), `${width}: alone in its row`);
    assert.ok(b.fixed && !below.order.includes('standalone'));
  }
});

test('on the demo office, at every width and either way round: people reach their desks and stools', () => {
  const model = buildModel(demoSnapshot(0, NOW), { now: NOW });
  for (const standaloneAt of ['below', 'above']) {
    for (const width of [16, 18, 26, 34, 40, 60, 84]) {
      for (const style of ['classic', 'rooms']) {
        const L = buildLayout(model.teams, width, new Map(), { style, standaloneAt, me: true, bowl: true });
        for (const [id, d] of L.desks) {
          assert.ok(findPath(L.grid, L.entrance.x, L.entrance.y, d.seat.x, d.seat.y), `${style} ${width} ${standaloneAt}: ${id}`);
          for (const s of d.stools) assert.ok(findPath(L.grid, L.entrance.x, L.entrance.y, s.x, s.y), `${style} ${width} ${standaloneAt}: ${id}'s stool`);
        }
        const zs = L.zones;
        for (let i = 0; i < zs.length; i++) {
          for (let j = i + 1; j < zs.length; j++) {
            const p = zs[i];
            const q = zs[j];
            assert.ok(p.x + p.w <= q.x || q.x + q.w <= p.x || p.y + p.h <= q.y || q.y + q.h <= p.y, `${style} ${width} ${standaloneAt}: ${p.kind} and ${q.kind} overlap`);
          }
        }
      }
    }
  }
});

test('the new layout\'s grid: areas spread over the columns beside them wherever that makes the floor lower, whichever of them it is', () => {
  const shapes = (desks, cols) => lowGrid(desks, cols).shapes.map((s) => `${s.cols}x${s.rows}`).join(' ');
  assert.equal(shapes([1, 1, 3], 2), '1x1 1x1 2x2', 'nine conversations under two small areas: six and three');
  assert.equal(shapes([1, 1, 1, 3, 1, 1, 3], 2), '1x1 1x1 1x1 1x3 1x1 1x1 2x2', 'only the last one, not the one like it');
  assert.equal(shapes([3, 3], 2), '1x3 1x3', 'side by side: nothing gained by width');
  assert.deepEqual([shapes([4], 3), shapes([2, 1], 4), shapes([1, 1, 1, 1, 1], 4)], ['2x2', '2x1 1x1', '1x1 1x1 1x1 1x1 1x1']);
  assert.deepEqual(lowGrid([1, 1, 1, 1, 1], 4).places.map((p) => [p.col, p.unit]), [[0, 0], [1, 0], [2, 0], [3, 0], [0, 1]], 'to the right first');
  assert.deepEqual([lowGrid([], 3).places, lowGrid([], 3).tall], [[], 0]);
  // Against the lowest there is: every way to widen any of them.
  const lowest = (desks, cols, at = 0, list = []) => {
    if (at === desks.length) return gridPlaces(list, cols).tall;
    return Math.min(...Array.from({ length: Math.min(cols, desks[at]) }, (_, i) => lowest(desks, cols, at + 1, [...list, { cols: i + 1, rows: Math.ceil(desks[at] / (i + 1)) }])));
  };
  const rng = makeRng(5);
  let over = 0;
  for (let k = 0; k < 150; k++) {
    const desks = Array.from({ length: 2 + Math.floor(rng() * 5) }, () => 1 + Math.floor(rng() * 4));
    const cols = 2 + (k % 3);
    const plan = lowGrid(desks, cols);
    assert.deepEqual(plan.shapes.map((s, i) => s.cols * s.rows >= desks[i] && s.cols * (s.rows - 1) < desks[i]), desks.map(() => true), desks.join());
    assert.ok(plan.tall <= gridPlan(desks, cols).tall, `${desks} in ${cols}: no taller than the classic one's`);
    const more = plan.tall - lowest(desks, cols);
    assert.ok(more >= 0 && more <= 2, `${desks} in ${cols}: ${more}`);
    if (more) over++;
  }
  assert.ok(over <= 5, `${over} of 150 a little taller`);
});
