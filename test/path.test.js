import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TileGrid, TILE_BLOCKED, TILE_GOAL_ONLY, findPath, createSearch, PathPlanner } from '../src/path.js';

function gridFrom(rows) {
  const g = new TileGrid(rows[0].length, rows.length);
  rows.forEach((row, y) => [...row].forEach((ch, x) => {
    if (ch === '#') g.set(x, y, TILE_BLOCKED);
    if (ch === 's') g.set(x, y, TILE_GOAL_ONLY);
  }));
  return g;
}

function assertContiguous(path, sx, sy) {
  let px = sx, py = sy;
  for (const p of path) {
    assert.equal(Math.abs(p.x - px) + Math.abs(p.y - py), 1, `step ${px},${py} -> ${p.x},${p.y}`);
    px = p.x; py = p.y;
  }
}

test('finds a shortest path around furniture', () => {
  const g = gridFrom([
    '.....',
    '.###.',
    '.....',
  ]);
  const p = findPath(g, 0, 1, 4, 1);
  assert.ok(p);
  assert.equal(p.length, 6); // around the block: up/down 1, across 4, back 1
  assertContiguous(p, 0, 1);
  for (const t of p) assert.notEqual(g.get(t.x, t.y), TILE_BLOCKED);
});

test('returns null when unreachable and [] when already there', () => {
  const g = gridFrom([
    '..#..',
    '..#..',
    '..#..',
  ]);
  assert.equal(findPath(g, 0, 0, 4, 0), null);
  assert.deepEqual(findPath(g, 1, 1, 1, 1), []);
  assert.equal(findPath(g, 0, 0, 2, 0), null); // goal blocked
  assert.equal(findPath(g, 0, 0, 9, 9), null); // out of bounds
});

test('goal-only tiles (seats) are never walked through but can be targets', () => {
  const g = gridFrom([
    '.s.',
    '...',
  ]);
  const through = findPath(g, 0, 0, 2, 0);
  assert.ok(through);
  assert.ok(!through.some((t) => t.x === 1 && t.y === 0), 'should detour around the seat');
  const toSeat = findPath(g, 0, 0, 1, 0);
  assert.deepEqual(toSeat, [{ x: 1, y: 0 }]);
  // Starting on a seat is allowed.
  assert.ok(findPath(g, 1, 0, 1, 1));
});

test('incremental search can pause and resume with the same result', () => {
  const rows = [];
  for (let y = 0; y < 30; y++) rows.push(y % 4 === 2 ? '#'.repeat(29) + '.' : '.'.repeat(30));
  const g = gridFrom(rows);
  const full = findPath(g, 0, 0, 0, 29);
  const s = createSearch(g, 0, 0, 0, 29);
  let ticks = 0;
  while (s.step(25) === 'running') ticks++;
  assert.ok(ticks > 3, 'should need several slices');
  assert.equal(s.state, 'found');
  assert.equal(s.path.length, full.length);
  assertContiguous(s.path, 0, 0);
});

test('planner spreads work across ticks and respects the budget', () => {
  const g = new TileGrid(60, 40);
  const planner = new PathPlanner(g, 50);
  const results = {};
  for (let i = 0; i < 5; i++) planner.request('a' + i, { x: 0, y: i }, { x: 59, y: 39 - i }, (p) => { results['a' + i] = p; });
  let ticks = 0;
  while (Object.keys(results).length < 5 && ticks < 10000) {
    const used = planner.tick();
    assert.ok(used <= 50 + 1);
    ticks++;
  }
  assert.equal(Object.keys(results).length, 5);
  assert.ok(ticks > 5);
  for (let i = 0; i < 5; i++) assert.equal(results['a' + i].length, 59 + Math.abs(39 - i - i));
});

test('planner re-request replaces the pending one; setGrid drops pending searches silently', () => {
  const g = new TileGrid(10, 10);
  const planner = new PathPlanner(g, 1000);
  const calls = [];
  planner.request('x', { x: 0, y: 0 }, { x: 9, y: 9 }, (p) => calls.push(['first', p && p.length]));
  planner.request('x', { x: 0, y: 0 }, { x: 1, y: 0 }, (p) => calls.push(['second', p && p.length]));
  planner.tick();
  assert.deepEqual(calls, [['second', 1]]);
  planner.request('y', { x: 0, y: 0 }, { x: 9, y: 9 }, (p) => calls.push(['y', p]));
  assert.ok(planner.pending('y'));
  planner.setGrid(new TileGrid(5, 5));
  planner.tick();
  // No "no path" callback: that used to make waiting people hop to their old target.
  assert.equal(calls.length, 1);
  assert.ok(!planner.pending('y'));
});

test('tiles to keep off (avoid): gone round where there is a way round, walked over where there is none', () => {
  const g = gridFrom([
    '.......',
    '.......',
    '.......',
  ]);
  const at = (x, y) => y * 7 + x;
  const avoid = new Set([at(3, 0), at(3, 1)]);
  const round = findPath(g, 0, 1, 6, 1, avoid);
  assertContiguous(round, 0, 1);
  assert.ok(!round.some((p) => avoid.has(at(p.x, p.y))), 'round it');
  assert.equal(round.length, 8, 'and no further than it takes');
  assert.equal(findPath(g, 0, 1, 6, 1).length, 6, 'straight through without');
  const wall = new Set([at(3, 0), at(3, 1), at(3, 2)]);
  assert.equal(findPath(g, 0, 1, 6, 1, wall).length, 6, 'no way round: through, never no way at all');
  // A goal on such a tile is still reached.
  assert.deepEqual(findPath(g, 2, 1, 3, 1, avoid), [{ x: 3, y: 1 }]);
  // The planner's searches keep off them while they are set; a new grid forgets them (its tiles are others).
  const planner = new PathPlanner(g, 1000);
  const got = [];
  planner.avoid = avoid;
  planner.request('a', { x: 0, y: 1 }, { x: 6, y: 1 }, (p) => got.push(p.length));
  planner.tick();
  planner.setGrid(g);
  assert.equal(planner.avoid, null);
  planner.request('a', { x: 0, y: 1 }, { x: 6, y: 1 }, (p) => got.push(p.length));
  planner.tick();
  assert.deepEqual(got, [8, 6]);
});

test('nearestFree finds the closest open tile', () => {
  const g = gridFrom([
    '###',
    '###',
    '##.',
  ]);
  assert.deepEqual(g.nearestFree(0, 0), { x: 2, y: 2 });
  assert.deepEqual(g.nearestFree(2, 2), { x: 2, y: 2 });
});
