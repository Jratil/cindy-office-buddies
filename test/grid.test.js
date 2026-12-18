// The project areas in a grid of columns whose desk rows line up, and the standalone conversations in a
// row of their own below the projects or above them (src/layout.js gridPlaces, gridColumns, opts.standaloneAt).
// The open plan's other rules: test/open.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildLayout, UNIT_H, gridPlaces } from '../src/layout.js';
import { buildModel } from '../src/model.js';
import { demoSnapshot } from '../src/demo.js';
import { findPath } from '../src/path.js';

const NOW = 1_800_000_000_000;
const team = (id, kind, members, extra = {}) => ({ id, kind, title: id, members, seed: id.length * 7, ...extra });
const tasks = (key, n) => Array.from({ length: n }, (_, i) => `task:${key}${i}`);
const project = (key, n) => team(`project:/demo/${key}`, 'project', tasks(key, n), { path: `/demo/${key}` });
const chats = (n) => team('standalone', 'standalone', Array.from({ length: n }, (_, i) => `session:c${i}`));
const open = (teams, width, extra = {}) => buildLayout(teams, width, new Map(), { style: 'open', ...extra });
const zoneOf = (L, teamId) => L.zones.find((z) => z.teamId === teamId);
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
  assert.deepEqual(gridPlaces([3, 1, 1, 1, 1], 2), { places: [{ col: 0, unit: 0 }, { col: 1, unit: 0 }, { col: 1, unit: 1 }, { col: 1, unit: 2 }, { col: 0, unit: 3 }], units: 4 });
  // A two-row area that does not fit beside a one-row one waits for the next row.
  assert.deepEqual(gridPlaces([1, 1, 2], 2).places, [{ col: 0, unit: 0 }, { col: 1, unit: 0 }, { col: 0, unit: 1 }]);
  for (const heights of [[1, 2, 1, 3, 1, 1], [4, 1, 1, 1, 1, 2, 2], [2, 2, 1, 1, 1], [1, 1, 2, 1, 2, 1, 1]]) {
    for (const cols of [2, 3, 4]) {
      const { places, units } = gridPlaces(heights, cols);
      const taken = new Set();
      const fits = (c, u, k) => Array.from({ length: k }, (_, j) => `${c},${u + j}`).every((key) => !taken.has(key));
      places.forEach((p, i) => {
        // No place before it, row by row and left to right, where it would have fitted.
        for (let u = 0; u <= p.unit; u++) {
          for (let c = 0; c < (u === p.unit ? p.col : cols); c++) assert.ok(!fits(c, u, heights[i]), `${heights} in ${cols}: area ${i} could have gone to ${c},${u}`);
        }
        assert.ok(fits(p.col, p.unit, heights[i]), `${heights} in ${cols}: area ${i} on a taken place`);
        for (let j = 0; j < heights[i]; j++) taken.add(`${p.col},${p.unit + j}`);
      });
      assert.equal(units, Math.max(...places.map((p, i) => p.unit + heights[i])));
    }
  }
});

test('the conversations are a row of their own under the projects, one row apart, on the same columns, left to right', () => {
  const teams = [project('kite', 3), project('tide', 1), project('loom', 2), chats(5)];
  const L = open(teams, 40);
  const band = zoneOf(L, 'standalone');
  const areas = L.zones.filter((z) => z.tier === 'teams' && !z.band);
  assert.ok(band.band && band.fixed && band.kind === 'standalone');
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
  const areas = above.zones.filter((z) => z.tier === 'teams' && !z.band);
  assert.equal(band.y, zoneOf(below, 'project:/demo/kite').y, 'where the projects began');
  assert.ok(band.y >= lounge.y + lounge.h);
  assert.equal(Math.min(...areas.map((z) => z.y)), band.y + band.h + 1);
  assert.notEqual(above.signature, below.signature, 'another floor plan');
  assert.equal(open(teams, 40, { standaloneAt: 'below' }).signature, below.signature, 'below is the default');
  assert.equal(open(teams, 40, { standaloneAt: 'sideways' }).signature, below.signature, 'and anything else means it');
  // With no conversations the setting changes nothing.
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
  // The projects and the conversations share one set of columns: every desk's x is on it.
  for (const L of [narrow, wide]) {
    const xs = L.furniture.filter((f) => f.type === 'sharedDesk').map((f) => f.x);
    const x0 = Math.min(...xs);
    const pitch = zoneOf(L, 'project:/demo/kite').w + 1;
    for (const x of xs) assert.equal((x - x0) % pitch, 0, `${L.w} tiles: a desk off the columns at ${x}`);
  }
  const memory = new Map();
  const first = buildLayout([twelve], 40, memory, { style: 'open' });
  const seat = (L, id) => L.desks.get(id).seat;
  const kept = buildLayout([{ ...twelve, members: twelve.members.filter((id) => id !== 'session:c3') }], 40, memory, { style: 'open' });
  for (const id of ['session:c0', 'session:c7', 'session:c11']) assert.deepEqual(seat(kept, id), seat(first, id), id);
});

test('rooms style: the conversations alone in a row too, under the project areas or above them', () => {
  const teams = [team('companion:a', 'companion', ['companion:a']), project('kite', 2), project('tide', 1), chats(2), project('loom', 1)];
  for (const width of [24, 40, 64]) {
    const below = buildLayout(teams, width, new Map());
    const above = buildLayout(teams, width, new Map(), { standaloneAt: 'above' });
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
      for (const style of ['open', 'rooms']) {
        const L = buildLayout(model.teams, width, new Map(), { entities: model.entities, style, standaloneAt, me: true, bowl: true });
        for (const [id, d] of L.desks) {
          assert.ok(findPath(L.grid, L.entrance.x, L.entrance.y, d.seat.x, d.seat.y), `${style} ${width} ${standaloneAt}: ${id}`);
          for (const s of d.stools) assert.ok(findPath(L.grid, L.entrance.x, L.entrance.y, s.x, s.y), `${style} ${width} ${standaloneAt}: ${id}'s stool`);
        }
        // Zones never overlap.
        const zs = L.zones.filter((z) => z.kind !== 'lobby');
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
