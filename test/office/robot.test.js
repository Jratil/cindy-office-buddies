// The cleaning robot (office/robot.js): its dock, its rounds, whom it keeps off, the cat on it (office/behavior.js), what a click on it does
// (app.js) and how it looks.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Office, TILE, TICK_MS, CAT_HOP_MS, CAT_RIDE_MS } from '../../src/office/behavior.js';
import { Robot, ROBOT_ID, ROUND_MS, ROUND_SPAN_MS, DOCK_MS, DOCK_SPAN_MS, SAY_MS, paintRobot, paintDock } from '../../src/office/robot.js';
import { buildLayout } from '../../src/office/layout.js';
import { placeDock } from '../../src/office/corners.js';
import { buildModel } from '../../src/office/model.js';
import { demoSnapshot } from '../../src/demo/demo.js';
import { PathPlanner, TileGrid, TILE_BLOCKED, TILE_FREE, TILE_GOAL_ONLY, findPath, within } from '../../src/office/path.js';
import { SOUND_KINDS, SoundPlayer, tonesFor } from '../../src/office/sounds.js';
import { Renderer } from '../../src/office/render.js';
import { THEMES } from '../../src/office/palette.js';
import { hasString, makeT } from '../../src/shared/i18n.js';
import { App } from '../../src/app.js';
import { TestCanvas, drawOn } from './stage.js';

const at = (h, m, s = 0) => new Date(2026, 6, 8, h, m, s).getTime();
const present = (entities) => new Map([...entities].filter(([, e]) => !e.quiet));
const tileOf = (o) => ({ x: Math.floor(o.x / TILE), y: Math.floor(o.y / TILE) });
const middle = (n) => n * TILE + TILE / 2;

/** The demo office as the page has it, settled; nobody has waited long, so that the cat has its own life. */
function setup({ start = at(10, 0), width = 60, style = 'future', extra = 0, routines = true, reduced = false } = {}) {
  const model = buildModel(demoSnapshot(0, start), { now: start });
  const mem = new Map();
  const opts = { style, me: true, meet: true, corners: true, bowl: true };
  const base = buildLayout(model.teams, width, mem, opts);
  const layout = extra ? buildLayout(model.teams, width, mem, { ...opts, minHeight: base.h + extra }) : base;
  const office = new Office(layout, { now: start, seed: 7 });
  Object.assign(office, { routines, reduced });
  const people = new Map([...present(model.entities)].map(([id, e]) => [id, { ...e, lastActivityAt: Math.max(start, e.lastActivityAt || 0) }]));
  office.sync(people, start);
  const t = { model, layout, office, people, robot: office.robot, cat: office.cat, now: start, plan: (o = {}) => buildLayout(model.teams, o.width || width, mem, { ...opts, ...o }) };
  run(t, 80);
  return t;
}
/** So many ticks, or until `each` says false. */
function run(t, ticks, each) {
  for (let i = 0; i < ticks; i++) {
    t.now += TICK_MS;
    t.office.tick(t.now);
    if (each && each(i) === false) return true;
  }
  return false;
}
/** Out of its dock now, without going for the cat. */
function out(t, chance = 0.9) {
  const { rng } = t.robot;
  t.robot.restUntil = 0;
  t.robot.rng = () => chance;
  run(t, 1);
  t.robot.rng = rng;
  assert.notEqual(t.robot.phase, 'dock');
}

// ── Its dock ────────────────────────────────────────────────────────────────────────────────

test('the dock: by an outer wall beside the lounges, clear of the corners, nobody ever walks over it, and everything is still reached', () => {
  let beside = 0;
  for (const style of ['future', 'classic', 'rooms']) for (const width of [16, 18, 22, 26, 34, 44, 60, 76, 100]) {
    const t = setup({ style, width });
    const { layout } = t;
    const d = layout.robotDock;
    const what = `${style} ${width}`;
    assert.ok(d && (d.x === 1 || d.x === layout.w - 2), what);
    assert.equal(layout.grid.get(d.x === 1 ? 2 : d.x - 1, d.y), TILE_FREE, `${what}: open floor beside it`);
    assert.ok(layout.lounges.some((z) => d.y >= z.y && d.y < z.y + z.h), `${what}: in the lounges' band`);
    for (const c of layout.corners) {
      assert.ok(!within(c, d.x, d.y) && !within(c, d.x === 1 ? 2 : d.x - 1, d.y), `${what}: not on the mat of the ${c.name}`);
      if (d.y >= c.y - 1 && d.y <= c.y + c.h) beside++;
    }
    assert.equal(layout.grid.get(d.x, d.y), TILE_GOAL_ONLY, what);
    assert.ok(layout.furniture.some((f) => f.type === 'robotDock' && f.x === d.x && f.y === d.y), what);
    for (const [id, desk] of layout.desks) assert.ok(findPath(layout.grid, layout.entrance.x, layout.entrance.y, desk.seat.x, desk.seat.y), `${what}: ${id}`);
    for (const s of [...layout.restSpots, d]) assert.ok(findPath(layout.grid, layout.entrance.x, layout.entrance.y, s.x, s.y), `${what}: ${s.id || 'the dock'}`);
    assert.deepEqual(t.plan({ minHeight: layout.h + 12 }).robotDock, d, `${what}: a taller window does not move it`);
    assert.deepEqual([t.robot.phase, tileOf(t.robot)], ['dock', d], `${what}: it is in it`);
  }
  assert.ok(beside >= 4, `${beside} times with a corner in the same band`);
});

test('the dock is never on the mat of a corner beside the lounge, nor right beside one: at the foot of the band, else at the other wall, else nowhere', () => {
  const lounge = { x: 9, y: 2, w: 10, h: 7 };
  const gym = { name: 'gym', x: 1, y: 3, w: 7, h: 5 };
  const dock = (taken, corners = [gym]) => {
    const grid = new TileGrid(20, 12);
    for (const x of [0, 19]) grid.fillRect(x, 0, 1, 12, TILE_BLOCKED);
    for (const [x, y, w, h] of taken) grid.fillRect(x, y, w, h, TILE_BLOCKED);
    return placeDock({ grid, lounge, corners, walls: [1, 18], block: () => {} });
  };
  assert.deepEqual(dock([]), { x: 1, y: 8 }, 'under the mat, at the foot of the band');
  assert.deepEqual(dock([[1, 8, 1, 1]]), { x: 18, y: 8 }, 'the other wall');
  assert.deepEqual(dock([[1, 8, 18, 1]]), { x: 18, y: 7 });
  assert.equal(dock([[1, 8, 18, 1], [18, 2, 1, 6]]), null, 'only the mat is left');
  assert.deepEqual(dock([[1, 8, 18, 1], [18, 2, 1, 6]], []), { x: 1, y: 7 }, 'which is floor without the corner');
  assert.equal(dock([[1, 8, 18, 1], [18, 2, 1, 6]], [{ ...gym, x: 2 }]), null, 'nor with its front on the mat');
});

// ── Its rounds ──────────────────────────────────────────────────────────────────────────────

test('a round: every few minutes, about two minutes over the floor in straight runs with turns, slowly, and home again', () => {
  const t = setup({ width: 44 });
  const { robot, layout } = t;
  const start = t.now;
  assert.ok(robot.restUntil > start && robot.restUntil < start + DOCK_MS + DOCK_SPAN_MS);
  const all = { tiles: 0, turns: 0 };
  for (let round = 0; round < 3; round++) {
    assert.ok(run(t, 60 * 8 * 7, () => robot.phase === 'dock'), 'it leaves');
    const left = t.now;
    const tiles = new Set();
    let [turns, steps, wasDir, was, homeward] = [0, 0, robot.dir, { x: robot.x, y: robot.y }, 0];
    assert.ok(run(t, 60 * 8 * 7, () => {
      if (robot.phase === 'dock') return false;
      const moved = Math.abs(robot.x - was.x) + Math.abs(robot.y - was.y);
      assert.ok(moved <= 4, 'no jumps');
      assert.ok(robot.x === was.x || robot.y === was.y, 'never aslant');
      if (moved) steps++;
      if (robot.dir !== wasDir) turns++;
      if (robot.phase === 'home' && !homeward) homeward = t.now;
      [wasDir, was] = [robot.dir, { x: robot.x, y: robot.y }];
      const at = tileOf(robot);
      tiles.add(`${at.x},${at.y}`);
    }), 'and comes home');
    assert.ok(homeward - left >= ROUND_MS && homeward - left <= ROUND_MS + ROUND_SPAN_MS + 15000, `${(homeward - left) / 1000} s out`);
    assert.ok(tiles.size > 40 && steps > 500, `${tiles.size} tiles`);
    all.tiles += tiles.size;
    all.turns += turns;
    assert.deepEqual(tileOf(robot), layout.robotDock);
    assert.ok(robot.restUntil >= t.now + DOCK_MS - TICK_MS && robot.restUntil <= t.now + DOCK_MS + DOCK_SPAN_MS, 'then it charges for a while');
  }
  const run1 = all.tiles / all.turns;
  assert.ok(run1 > 2.5 && run1 < 12, `${run1.toFixed(1)} tiles from one turn to the next: straight runs, not too long`);
});

test('it stays in its dock while the office opens, without the office\'s day, and with reduced motion, where it goes back at once', () => {
  for (const o of [{ routines: false }, { reduced: true }]) {
    const t = setup(o);
    t.robot.restUntil = 0;
    run(t, 8 * 60 * 10, () => {
      assert.equal(t.robot.phase, 'dock');
      assert.equal(t.office.planner.also, null);
    });
  }
  const t = setup();
  out(t);
  run(t, 200);
  assert.notDeepEqual(tileOf(t.robot), t.layout.robotDock);
  t.office.reduced = true;
  run(t, 1);
  assert.deepEqual([t.robot.phase, tileOf(t.robot), t.office.planner.also], ['dock', t.layout.robotDock, null]);
});

test('after lunch: out once everybody is back, however short a time it was at home, and only the once', () => {
  const t = setup({ start: at(13, 4) });
  t.robot._toDock(at(13, 5));
  assert.equal(t.robot.restUntil, at(13, 6));
  assert.ok(run(t, 8 * 150, () => t.robot.phase === 'dock'));
  assert.ok(t.now >= at(13, 6) && t.now < at(13, 6, 2), new Date(t.now).toTimeString());
  for (const [when, least] of [[at(12, 50), DOCK_MS], [at(13, 6), DOCK_MS], [at(13, 7), DOCK_MS], [at(18, 0), DOCK_MS]]) {
    t.robot._toDock(when);
    assert.ok(t.robot.restUntil >= when + least, `docked at ${new Date(when).toTimeString()}: it charges first`);
  }
});

// ── People first ────────────────────────────────────────────────────────────────────────────

test('it keeps off people and their ways, seats, the line at the owner\'s door, the owner\'s office and the garden, on any floor plan', () => {
  let [walks, aside] = [0, 0];
  for (const [width, style, extra] of [[60, 'future', 0], [44, 'future', 16], [18, 'future', 8], [60, 'classic', 0], [44, 'classic', 16], [60, 'rooms', 0]]) {
    const t = setup({ width, style, extra });
    const { robot, office, layout } = t;
    const garden = layout.corners.find((c) => c.name === 'garden');
    let seed = 12345;
    const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    // Where it wanders: free floor with room to step aside.
    const floor = robot._floor();
    let room = 0;
    for (let y = 0; y < layout.h; y++) for (let x = 0; x < layout.w; x++) {
      if (!floor[y * layout.w + x]) continue;
      room++;
      assert.equal(layout.grid.get(x, y), TILE_FREE);
      assert.ok([[1, 0], [-1, 0], [0, 1], [0, -1]].filter(([dx, dy]) => layout.grid.isFree(x + dx, y + dy)).length >= 3, `${style} ${width}: no room at ${x},${y}`);
      assert.ok(!layout.me.queue.some((q) => q.x === x && q.y === y) && ![layout.me, layout.meet, garden].some((z) => z && within(z, x, y)), `${style} ${width}: not its floor at ${x},${y}`);
    }
    assert.ok(room > 100, `${room} tiles`);
    // A few stand about on that floor for a long while (the lounge full).
    const idle = [...office.actors.values()].filter((a) => a.mode === 'activity').slice(0, 3);
    idle.forEach((a, n) => {
      const d = layout.robotDock;
      const at = layout.grid.nearestFree(d.x + 3 + 4 * n, d.y + 2);
      office._release(a);
      office._place(a, at.x, at.y);
      Object.assign(a, { target: { kind: 'rest', ...at, facing: 'down', activity: 'daydream', spotId: null }, activity: 'daydream', activityUntil: Infinity });
    });
    let last = null; // where it was a tick ago, and on which tile
    run(t, 8 * 60 * 25, (i) => {
      if (i % 100 === 0) {
        // Somebody starts or stops working: people get up and walk all the time.
        const list = [...t.people.values()].filter((e) => e.kind !== 'worker');
        const e = list[Math.floor(rand() * list.length)];
        t.people.set(e.id, { ...e, status: rand() < 0.5 ? 'running' : 'idle', lastActivityAt: t.now });
        office.sync(t.people, t.now);
      }
      if (robot.phase === 'dock') {
        if (i % 400 === 0) robot.restUntil = 0;
        last = null;
        return;
      }
      const inWay = (p) => (p.path || []).slice(0, 7).concat(tileOf(p)).some((q) => last && [last.at, last.to].some((r) => r && q.x === r.x && q.y === r.y));
      const movers = [...office.actors.values()].filter((a) => a.mode === 'walking' && a.path && a.path.length);
      if (last && (robot.x !== last.x || robot.y !== last.y) && movers.some((p) => Math.abs(p.x - last.x) < 34 && Math.abs(p.y - last.y) < 34)) {
        assert.ok([...movers, office.cat].some(inWay), `${style} ${width}: on the move while somebody goes by, and not to make way`);
      }
      last = { x: robot.x, y: robot.y, at: { ...robot.at }, to: robot.to && { ...robot.to } };
      const { x, y } = tileOf(robot);
      const home = x === layout.robotDock.x && y === layout.robotDock.y;
      const what = `${style} ${width}: at ${x},${y}`;
      assert.ok(home || layout.grid.get(x, y) === TILE_FREE, what);
      assert.ok(!layout.me.queue.some((q) => q.x === x && q.y === y) && !within(layout.me, x, y) && !(layout.meet && within(layout.meet, x, y)), `${what}, the owner's or the meeting room`);
      if (garden && robot.phase === 'clean') assert.ok(!within(garden, x, y), `${what}, in the garden`);
      for (const a of office.actors.values()) {
        if (a.mode === 'out' || a.mode === 'gone' || !a.target) continue;
        const off = robot.passing(a) || { x: 0, y: 0 };
        const [dx, dy] = [Math.abs(a.x + off.x - robot.x), Math.abs(a.y + off.y - robot.y)];
        assert.ok(dx >= 14 || dy >= 10, `${what}: ${a.id} (${a.mode}) is on it`);
        if (a.mode === 'walking') walks++;
        if (off.x || off.y) aside++;
      }
    });
  }
  // Drawn aside of it only where there was no other way: hardly ever.
  assert.ok(walks > 2000 && aside <= walks / 500, `${aside} of ${walks}`);
});

test('in somebody\'s way it gets out of it in time; they never wait for it', () => {
  const t = setup({ width: 44, extra: 20, style: 'classic' }); // which has open floor from wall to wall there
  const { robot, office, layout } = t;
  out(t);
  // On the open floor above the entrance, right in the middle of somebody's straight way along it.
  const y = layout.h - 5;
  const [x0, x1] = [4, layout.w - 5];
  for (let x = x0; x <= x1; x++) assert.equal(layout.grid.get(x, y), TILE_FREE);
  const a = [...office.actors.values()].find((p) => p.mode === 'activity');
  for (const start of [12, 17, 22]) {
    Object.assign(robot, { phase: 'clean', until: Infinity, path: null, to: null, run: 5, dir: 0, turning: 0 });
    robot._put({ x: start, y });
    office._release(a);
    office._place(a, x0, y);
    const way = Array.from({ length: x1 - x0 }, (_, i) => ({ x: x0 + 1 + i, y }));
    Object.assign(a, { mode: 'walking', path: way, target: { kind: 'rest', x: x1, y, activity: 'daydream', spotId: null }, activityUntil: Infinity });
    let ticks = 0;
    run(t, 400, () => {
      if (a.mode !== 'walking') return false;
      ticks++;
      const [dx, dy] = [Math.abs(a.x - robot.x), Math.abs(a.y - robot.y)];
      assert.ok(dx >= 15 || dy >= 15, `${dx},${dy}`);
      if (Math.abs(a.x - middle(start)) < 4) assert.notEqual(robot.y, middle(y), 'off that row by now');
    });
    assert.ok(ticks <= (x1 - x0) * 4 + 2, `${ticks} ticks for ${x1 - x0} tiles: straight there`);
  }
});

test('head on with somebody who has just set off a few tiles away: it hurries out of their way', () => {
  const t = setup({ width: 44, extra: 20, style: 'classic' });
  const { robot, office, layout } = t;
  out(t);
  const y = layout.h - 5;
  const a = [...office.actors.values()].find((p) => p.mode === 'activity');
  office._release(a);
  // It is rolling towards them, both of its tiles on their way.
  Object.assign(robot, { phase: 'clean', until: Infinity, path: null, run: 5, dir: 2, turning: 0 });
  robot._put({ x: 20, y });
  robot.to = { x: 19, y };
  office._place(a, 20 - 6, y);
  Object.assign(a, { mode: 'walking', path: Array.from({ length: 16 }, (_, i) => ({ x: 15 + i, y })), target: { kind: 'rest', x: 30, y, activity: 'daydream', spotId: null }, activityUntil: Infinity });
  run(t, 200, () => {
    assert.equal(robot.passing(a), null, `${Math.abs(a.x - robot.x)},${Math.abs(a.y - robot.y)}`);
    return a.mode === 'walking';
  });
});

test('somewhere narrow, or out of its dock, it takes any way on rather than stand there', () => {
  const t = setup({ width: 44 });
  const { robot, layout } = t;
  out(t);
  Object.assign(robot, { phase: 'clean', until: Infinity, path: null, to: null, run: 0, turning: 0, floor: new Uint8Array(layout.w * layout.h), been: new Uint8Array(layout.w * layout.h), not: new Set() });
  robot._put({ x: 20, y: layout.h - 5 });
  const start = { x: robot.x, y: robot.y };
  assert.ok(run(t, 60, () => robot.x === start.x && robot.y === start.y), 'it moves on');
});

test('new ways of people go round it where there is room', () => {
  const grid = new TileGrid(20, 5);
  const planner = new PathPlanner(grid, 5000);
  const way = () => {
    let got = null;
    planner.request('a', { x: 1, y: 2 }, { x: 18, y: 2 }, (p) => (got = p));
    planner.tick();
    return got;
  };
  assert.ok(way().some((p) => p.x === 9 && p.y === 2), 'straight on without it');
  planner.also = new Set([2 * 20 + 9]);
  planner.request('robot', { x: 1, y: 2 }, { x: 18, y: 2 }, (p) => assert.ok(p.some((q) => q.x === 9 && q.y === 2)), new Set([3]));
  planner.tick(); // somebody who has tiles of their own to go round
  assert.ok(!way().some((p) => p.x === 9 && p.y === 2), 'round it');
  for (const y of [0, 1, 3, 4]) grid.set(9, y, TILE_BLOCKED);
  assert.ok(way().some((p) => p.x === 9 && p.y === 2), 'no room: through, and it makes way');
  const t = setup({ width: 44 });
  out(t);
  run(t, 60);
  const { at: here } = t.robot;
  assert.ok(t.office.planner.also.has(here.y * t.layout.grid.w + here.x), 'it tells the planner where it is');
});

test('too close to somebody all the same (a narrow place): they are drawn a little to the side of it', () => {
  const t = setup();
  out(t);
  const { robot } = t;
  for (const [dx, dy, facing] of [[0, 0, 'down'], [4, 3, 'up'], [-6, 2, 'down'], [2, 5, 'left'], [0, -3, 'right']]) {
    const a = { mode: 'walking', facing, x: robot.x + dx, y: robot.y + dy };
    const off = robot.passing(a);
    assert.ok(Math.abs(dx + off.x) >= 15 || Math.abs(dy + off.y) >= 11, `${dx},${dy} ${facing}`);
  }
  assert.equal(robot.passing({ mode: 'walking', facing: 'up', x: robot.x + 16, y: robot.y }), null, 'beside it');
  assert.equal(robot.passing({ mode: 'sitting', facing: 'up', x: robot.x, y: robot.y }), null);
});

test('a taller or shorter window: it goes on where it is, or from its dock when that floor is gone; another floor plan: from the dock', () => {
  const t = setup({ width: 44, extra: 9 });
  const { robot, office } = t;
  out(t);
  run(t, 300);
  const here = { x: robot.x, y: robot.y };
  office.extendFloor(t.plan({ minHeight: t.layout.h + 3 }));
  assert.deepEqual([robot.phase, robot.x, robot.y], ['clean', here.x, here.y]);
  Object.assign(robot, { to: null, path: null });
  robot._put({ x: 20, y: office.layout.h - 5 });
  office.extendFloor(t.plan({}));
  assert.deepEqual([robot.phase, tileOf(robot)], ['dock', office.layout.robotDock]);
  out(t);
  assert.ok(run(t, 8 * 200, () => robot.phase !== 'home'));
  office.extendFloor(t.plan({ minHeight: office.layout.h + 4 }));
  assert.ok(run(t, 8 * 200, () => robot.phase !== 'dock'), 'its way home is asked for again');
  out(t);
  run(t, 100);
  office.setLayout(t.plan({ width: 60 }));
  assert.deepEqual([robot.phase, tileOf(robot)], ['dock', office.layout.robotDock]);
});

// ── The cat ─────────────────────────────────────────────────────────────────────────────────

/** The robot has picked up the cat; nobody is petting it. */
function riding(t = setup({ width: 44 })) {
  t.office._catPetter = () => null;
  t.cat.mode = 'sit';
  out(t, 0.1); // the chance is taken: for the cat first
  assert.equal(t.robot.phase, 'fetch');
  assert.equal(t.robot.words(), 'robot_fetch');
  t.cat.until = Infinity; // it waits where it is
  assert.ok(run(t, 1500, () => !t.cat.ride), 'it jumps on');
  assert.ok(Math.abs(t.cat.x - t.robot.x) + Math.abs(t.cat.y - t.robot.y) <= TILE * 1.5, 'from right beside it');
  const still = { x: t.robot.x, y: t.robot.y };
  assert.ok(run(t, 20, () => t.cat.ride.phase === 'hop' && (assert.deepEqual({ x: t.robot.x, y: t.robot.y }, still, 'the robot holds still for it'), true)));
  assert.equal(t.cat.ride.phase, 'on');
  return t;
}

test('the cat: the robot comes for it, it sits on it while that cleans, and jumps off again after a while', () => {
  const t = riding();
  const { robot, cat, office } = t;
  const since = t.now;
  const been = new Set();
  assert.equal(robot.words(), 'robot_ride');
  assert.ok(run(t, 8 * 60, () => {
    if (cat.ride.phase !== 'on') return false;
    assert.deepEqual({ x: cat.x, y: cat.y }, { x: robot.x, y: robot.y });
    been.add(`${tileOf(cat).x},${tileOf(cat).y}`);
  }));
  assert.ok(t.now - since >= CAT_RIDE_MS && been.size > 6, `${(t.now - since) / 1000} s over ${been.size} tiles`);
  assert.ok(run(t, CAT_HOP_MS / TICK_MS + 2, () => Boolean(cat.ride)));
  assert.notEqual(office.layout.grid.get(tileOf(cat).x, tileOf(cat).y), TILE_BLOCKED, 'down on the floor');
  assert.ok(run(t, 8 * 90, () => !within(cat.zone, tileOf(cat).x, tileOf(cat).y) || cat.visit != null), 'and it is home again');
});

test('petted on the robot: the robot stands, the cat rolls over and stays on; food, a long wait or the dock get it down', () => {
  const t = riding();
  const { robot, cat, office } = t;
  run(t, 30);
  assert.equal(office.catPettable(), true);
  assert.equal(office.petCat(t.now), true);
  run(t, 1);
  const here = { x: robot.x, y: robot.y };
  assert.ok(run(t, 60, () => {
    if (cat.pet) assert.deepEqual({ x: robot.x, y: robot.y }, here);
    return Boolean(cat.pet);
  }));
  assert.deepEqual([cat.ride.phase, cat.mode], ['on', 'ride'], 'still on it');
  office.catMeow(t.now);
  assert.equal(cat.ride.phase, 'on');
  assert.equal(office.feedCat(), true);
  assert.ok(run(t, 20, () => Boolean(cat.ride)), 'down for its food');
  assert.ok(run(t, 8 * 120, () => cat.mode !== 'eat'), 'and it gets to its bowl');
  assert.equal(office.catCanRide(), false, 'not while it eats');

  const w = riding();
  const id = [...w.office.actors.values()].find((a) => a.entity.status === 'running' && w.layout.desks.has(a.id)).id;
  w.people.set(id, { ...w.people.get(id), status: 'awaiting', lastActivityAt: w.now - 31 * 60000 });
  w.office.sync(w.people, w.now);
  assert.ok(run(w, 20, () => Boolean(w.cat.ride)));
  assert.ok(run(w, 1500, () => !(w.cat.visit && w.cat.visit.phase === 'on' && w.cat.visit.id === id)), 'on the keyboard of whoever has waited long');

  const d = riding();
  d.cat.ride.until = Infinity;
  d.robot.until = 0;
  assert.ok(run(d, 8 * 240, () => d.robot.phase !== 'dock'));
  assert.ok(run(d, 20, () => Boolean(d.cat.ride)), 'the ride ends at the dock');
});

test('the robot goes for the cat only while that is free: not while it is petted, fed, or wanted by a long wait', () => {
  const t = setup({ width: 44 });
  const { office, cat } = t;
  office._catPetter = () => null;
  cat.mode = 'sit';
  assert.equal(office.catCanRide(), true);
  cat.bowl.full = true;
  assert.equal(office.catCanRide(), false, 'food in its bowl');
  cat.bowl.full = false;
  office._catPetter = () => ({});
  assert.equal(office.catCanRide(), false, 'somebody by its bed');
  office._catPetter = () => null;
  office.petCat(t.now);
  assert.equal(office.catCanRide(), false, 'petted');
  cat.pet = null;
  office.catWaiter = () => ({ id: 'x' });
  assert.equal(office.catCanRide(), false, 'somebody has waited long');
  delete office.catWaiter;
  assert.equal(office.catBoards(t.now), false, 'and it does not jump from afar');
  assert.equal(cat.ride ?? null, null);
});

test('a new floor plan or reduced motion in the middle of a ride: the cat is in its bed', () => {
  const t = riding();
  t.office.setLayout(t.plan({ width: 60 }));
  assert.equal(t.office.cat.ride ?? null, null);
  assert.deepEqual([t.office.cat.where, tileOf(t.office.cat)], ['bed', t.office.cat.home]);
  const r = riding();
  r.office.reduced = true;
  run(r, 12);
  assert.deepEqual([r.cat.ride, r.cat.where, tileOf(r.cat)], [null, 'bed', r.cat.home]);
});

test('whoever sits down by the cat\'s bed meanwhile is daydreaming, not petting it', () => {
  const t = riding();
  const a = [...t.office.actors.values()].find((x) => x.mode === 'activity');
  Object.assign(a, { activity: 'cat', cup: null });
  assert.equal(t.office.shownActivity(a), 'daydream');
  t.cat.ride = null;
  assert.equal(t.office.shownActivity(a), 'cat');
});

// ── A click on it, and the pointer over it ─────────────────────────────────────────────────

drawOn(TestCanvas);
function drawing(t, theme = 'light') {
  const r = new Renderer(new TestCanvas());
  r.setTheme(THEMES[theme]);
  r.setLayout(t.layout);
  r.resize(t.layout, 1, 1);
  const texts = [];
  r.canvas.called = (op, args) => op === 'fillText' && texts.push(args[0]);
  const draw = (extra = {}) => {
    texts.length = 0;
    r.draw({ reduced: false, office: t.office, model: t.model, tick: 3, now: t.now, bubbles: new Map(), t: makeT('zh-CN'), lang: 'zh', board: null, ...extra });
    return texts.slice();
  };
  return { r, draw };
}

test('a click on it: a quiet beep, unless the sounds are off, and a moment\'s bubble that says what it does; nothing is selected', () => {
  const t = setup();
  const { r, draw } = drawing(t);
  const app = new App({ mode: 'standalone' });
  Object.assign(app, { model: t.model, office: t.office, scale: 1, renderer: r, canvas: { getBoundingClientRect: () => ({ left: 0, top: 0 }), style: {} } });
  app._paintSoon = app._paint = () => {};
  const picked = [];
  app._select = (id) => picked.push(id);
  const played = [];
  app.sounds = { play: (k) => played.push(k) };
  const realNow = Date.now;
  Date.now = () => t.now;
  try {
    for (const [phase, zh, en] of [['dock', '在充电', 'Charging'], ['clean', '在扫地', 'Cleaning the floor'], ['home', '回去充电', 'Going home to charge']]) {
      t.robot.phase = phase;
      draw();
      const ev = { clientX: t.robot.x, clientY: t.robot.y + 3 };
      assert.deepEqual(r.hitTest(ev.clientX, ev.clientY, t.office), { id: ROBOT_ID, robot: true });
      played.length = 0;
      app.prefs.muted = false;
      app._onClick(ev);
      assert.deepEqual(played, ['beep'], phase);
      assert.ok(draw().includes(zh) && draw({ t: makeT('en'), lang: 'en' }).includes(en), phase);
      t.now += SAY_MS + 1;
      assert.ok(!draw().includes(zh), 'gone after a moment');
      app.prefs.muted = true;
      app._onClick(ev);
      assert.deepEqual(played, ['beep'], 'muted: no beep');
      assert.ok(draw().includes(zh), 'but it still says it');
      t.now += SAY_MS + 1;
    }
    assert.deepEqual(picked, []);
  } finally {
    Date.now = realNow;
  }
  for (const k of ['robot', 'robot_clean', 'robot_fetch', 'robot_ride', 'robot_home', 'robot_dock']) for (const lang of ['zh-CN', 'en']) assert.ok(hasString(lang, k), `${lang} ${k}`);
});

test('the office\'s menu and the double click know nobody there: a right-click on it is about the floor or the area it is on', () => {
  const t = setup();
  const { r, draw } = drawing(t);
  const app = new App({ mode: 'standalone' });
  Object.assign(app, { model: t.model, office: t.office, layout: t.layout, scale: 1, renderer: r, canvas: { getBoundingClientRect: () => ({ left: 0, top: 0 }), style: {} } });
  const about = () => {
    draw();
    const [x, y] = [t.robot.x, t.robot.y + 3];
    assert.equal(r.hitTest(x, y, t.office).id, ROBOT_ID);
    assert.equal(app.officeMenu.picked({ clientX: x, clientY: y }), null);
    return app.officeMenu.under(x, y);
  };
  assert.equal(about().kind, 'floor');
  const z = t.layout.zones.find((q) => q.team && q.team.kind === 'project');
  const spot = [...Array(z.w * z.h).keys()].map((i) => ({ x: z.x + (i % z.w), y: z.y + Math.floor(i / z.w) })).find((q) => t.layout.grid.isFree(q.x, q.y) && ![...t.office.actors.values()].some((a) => Math.hypot(a.x - middle(q.x), a.y - middle(q.y)) < 60));
  Object.assign(t.robot, { phase: 'clean', to: null, path: null });
  t.robot._put(spot);
  const { kind, team } = about();
  assert.deepEqual([kind, team], ['area', z.teamId]);
});

test('its hover card is one line, by it; somebody standing in front of it, or the cat on it, goes first', () => {
  const t = setup();
  const { r, draw } = drawing(t);
  draw();
  const app = new App({ mode: 'standalone' });
  Object.assign(app, { model: t.model, office: t.office, renderer: r });
  const card = { hidden: true };
  const real = globalThis.document;
  globalThis.document = { getElementById: (id) => (id === 'hovercard' ? card : null) };
  try {
    app._positionHover = () => {};
    app._setHover(ROBOT_ID);
  } finally {
    globalThis.document = real;
  }
  assert.equal(card.hidden, false);
  assert.equal(card.innerHTML, '<div class="hc-line">扫地机器人 · 在充电</div>');
  const { box } = app._focusOf(ROBOT_ID);
  assert.ok(t.robot.x > box.x && t.robot.x < box.x + box.w && t.robot.y > box.y && t.robot.y < box.y + box.h);
  const p = { x: t.robot.x, y: t.robot.y + 3 };
  r.catRect = { x: p.x - 4, y: p.y - 4, w: 8, h: 8 };
  assert.equal(r.hitTest(p.x, p.y, t.office), null, 'the cat is petted');
  r.catRect = null;
  const [id] = t.office.actors.keys();
  r.hits.push({ id, x: p.x - 4, y: p.y - 4, w: 8, h: 8, z: 1 });
  assert.equal(r.hitTest(p.x, p.y, t.office).id, id);
});

test('the beep is one of the office\'s own sounds, softer than those that call; nothing that happens plays it', () => {
  const notes = tonesFor('beep');
  assert.ok(notes.length && notes.every((n) => n.soft && n.type === 'triangle' && n.at + n.len <= 0.3));
  assert.ok(!SOUND_KINDS.includes('beep'));
  const peaks = [];
  const param = { setValueAtTime() {}, exponentialRampToValueAtTime: (v) => peaks.push(v) };
  const node = () => ({ frequency: param, gain: param, connect() {}, start() {}, stop() {} });
  class Context { constructor() { Object.assign(this, { state: 'running', currentTime: 0, createOscillator: node, createGain: node }); } }
  const loudest = (kind) => {
    peaks.length = 0;
    assert.equal(new SoundPlayer({ AudioContext: Context }).play(kind), true);
    return Math.max(...peaks);
  };
  assert.ok(loudest('beep') < loudest('wait') && loudest('beep') < loudest('done') && loudest('beep') < loudest('error'));
});

// ── How it looks ────────────────────────────────────────────────────────────────────────────

test('drawn: four ways it can face, its brush turning while it moves, still in its dock; the cat on its lid; nothing moves with reduced motion', () => {
  for (const name of ['light', 'dark']) {
    const all = ['left', 'right', 'up', 'down'].map((f) => Buffer.from(paintRobot(f, 0, THEMES[name]).data).toString('base64'));
    assert.equal(new Set(all).size, 4, name);
    const b = paintRobot('down', 0, THEMES[name]).bounds();
    assert.ok(b.w <= TILE && b.h < TILE, `${name}: smaller than a tile`);
    assert.ok(paintDock(THEMES[name]).buf.bounds().h > b.h);
  }
  const t = riding();
  const { r, draw } = drawing(t);
  const keys = [];
  const get = r.cache.get.bind(r.cache);
  r.cache.get = (k, make) => (keys.push(k), get(k, make));
  run(t, 20);
  draw();
  assert.ok(keys.some((k) => /^robot\|(left|right|up|down)\|[01]\|light$/.test(k)));
  assert.ok(keys.some((k) => /^cat\|sit\|/.test(k)));
  const { catRect: c, robotRect: b } = r;
  assert.ok(c.x >= b.x - 2 && c.x + c.w <= b.x + b.w + 2, 'the cat is over it');
  assert.ok(c.y + c.h > b.y && c.y + c.h < b.y + b.h, 'sitting on its lid');
  assert.ok(r.catZ(t.cat) > t.robot.y + 9, 'in front of it');
  const u = setup();
  const d = drawing(u);
  keys.length = 0;
  const seen = [];
  d.r.cache.get = (k, make) => {
    if (k.startsWith('robot|')) seen.push(k);
    return Reflect.apply(Object.getPrototypeOf(d.r.cache).get, d.r.cache, [k, make]);
  };
  for (const tick of [3, 4, 5, 40]) d.draw({ tick, reduced: true });
  assert.equal(new Set(seen).size, 1);
});

test('a floor plan without a lounge has no dock and no robot, and nothing breaks', () => {
  const layout = buildLayout([], 40, new Map(), { style: 'future' });
  const bare = { ...layout, robotDock: null };
  const office = new Office(bare, { now: at(10, 0) });
  office.routines = true;
  for (let i = 0; i < 20000; i++) office.tick(at(10, 0) + i * TICK_MS);
  assert.equal(office.robot.here, false);
  assert.ok(new Robot(office));
});
