import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Office, desiredPlace, sameSeats, TILE, TICK_MS } from '../../src/office/behavior.js';
import { buildLayout } from '../../src/office/layout.js';
import { buildModel } from '../../src/office/model.js';
import { demoSnapshot } from '../../src/demo/demo.js';
import { TILE_BLOCKED } from '../../src/office/path.js';

const NOW = 1_800_000_000_000;

function setup(width = 60) {
  const model = buildModel(demoSnapshot(0, NOW), { now: NOW });
  const mem = new Map();
  const layout = buildLayout(model.teams, width, mem);
  const office = new Office(layout, { now: NOW, seed: 7 });
  office.sync(model.entities, NOW);
  return { model, layout, office, mem };
}

const tileOf = (a) => ({ x: Math.floor(a.x / TILE), y: Math.floor(a.y / TILE) });

test('desired place follows status', () => {
  assert.equal(desiredPlace({ kind: 'task', status: 'running' }), 'desk');
  assert.equal(desiredPlace({ kind: 'task', status: 'awaiting' }), 'desk');
  assert.equal(desiredPlace({ kind: 'companion', status: 'offline' }), 'desk');
  assert.equal(desiredPlace({ kind: 'task', status: 'done' }), 'rest');
  assert.equal(desiredPlace({ kind: 'task', status: 'idle' }), 'rest');
  assert.equal(desiredPlace({ kind: 'worker', status: 'running' }), 'stool');
});

test('on first load everyone is already in place: workers seated, idle people in the lounge', () => {
  const { model, layout, office } = setup();
  for (const e of model.entities.values()) {
    const a = office.actors.get(e.id);
    assert.ok(a, `actor for ${e.id}`);
    const place = desiredPlace(e);
    if (place === 'desk') {
      assert.equal(a.mode, 'sitting', `${e.id} should sit`);
      assert.deepEqual(tileOf(a), layout.desks.get(e.id).seat);
    } else if (place === 'rest') {
      assert.ok(a.mode === 'activity', `${e.id} should be doing something in the lounge (${a.mode})`);
    }
  }
});

test('rest spots are never shared', () => {
  const { office } = setup();
  const taken = new Map();
  for (const a of office.actors.values()) {
    if (!a.spot) continue;
    assert.ok(!taken.has(a.spot), `spot ${a.spot} shared by ${taken.get(a.spot)} and ${a.id}`);
    taken.set(a.spot, a.id);
  }
});

test('after settling, new work makes an idle person walk back to the desk without crossing furniture', () => {
  const { model, layout, office } = setup();
  let now = NOW + 10000; // past the settle window
  office.tick(now);
  const idle = [...model.entities.values()].find((e) => e.kind === 'task' && e.status === 'idle');
  assert.ok(idle, 'demo has an idle task');
  const busy = new Map(model.entities);
  busy.set(idle.id, { ...idle, status: 'running' });
  office.sync(busy, now);
  const a = office.actors.get(idle.id);
  let walked = 0;
  for (let i = 0; i < 2000 && a.mode !== 'sitting'; i++) {
    now += TICK_MS;
    office.tick(now);
    if (a.mode === 'walking') {
      walked++;
      const t = tileOf(a);
      assert.notEqual(layout.grid.get(t.x, t.y), TILE_BLOCKED, `walked into furniture at ${t.x},${t.y}`);
    }
  }
  assert.equal(a.mode, 'sitting');
  assert.ok(walked > 0, 'should have walked, not teleported');
  assert.deepEqual(tileOf(a), layout.desks.get(idle.id).seat);
});

test('idle people change activities on their own staggered timers', () => {
  const { office } = setup();
  let now = NOW + 10000;
  const before = new Map([...office.actors.values()].filter((a) => a.mode === 'activity').map((a) => [a.id, a.activityUntil]));
  assert.ok(before.size >= 3);
  const untils = [...before.values()];
  assert.ok(new Set(untils.map((u) => Math.round(u / 1000))).size > 1, 'timers should differ');
  for (let i = 0; i < 900; i++) {
    now += TICK_MS;
    office.tick(now);
  }
  const moved = [...before.keys()].filter((id) => office.actors.get(id) && office.actors.get(id).activityUntil !== before.get(id));
  assert.ok(moved.length >= 1, 'someone picked a new activity');
});

test('people who leave the model walk out and disappear', () => {
  const { model, office } = setup();
  let now = NOW + 10000;
  office.tick(now);
  const gone = [...model.entities.keys()].find((id) => id.startsWith('task:'));
  const rest = new Map(model.entities);
  rest.delete(gone);
  office.sync(rest, now);
  for (let i = 0; i < 3000 && office.actors.has(gone); i++) {
    now += TICK_MS;
    office.tick(now);
  }
  assert.ok(!office.actors.has(gone));
});

test('a relayout inside the settle window places people directly at their new spots', () => {
  const { model, office, mem } = setup(60);
  const layout2 = buildLayout(model.teams, 30, mem);
  office.setLayout(layout2);
  for (const e of model.entities.values()) {
    if (desiredPlace(e) !== 'desk') continue;
    const a = office.actors.get(e.id);
    assert.equal(a.mode, 'sitting');
    assert.deepEqual(tileOf(a), layout2.desks.get(e.id).seat);
  }
});

test('reduced motion teleports instead of walking', () => {
  const { model, layout, office } = setup();
  office.reduced = true;
  let now = NOW + 10000;
  office.tick(now);
  const idle = [...model.entities.values()].find((e) => e.kind === 'task' && e.status === 'idle');
  const busy = new Map(model.entities);
  busy.set(idle.id, { ...idle, status: 'running' });
  office.sync(busy, now);
  office.tick(now + TICK_MS);
  const a = office.actors.get(idle.id);
  assert.equal(a.mode, 'sitting');
  assert.deepEqual(tileOf(a), layout.desks.get(idle.id).seat);
});

test('someone who starts waiting for the owner or hits an error appears at their desk at once', () => {
  for (const status of ['awaiting', 'error']) {
    const { model, layout, office } = setup();
    const now = NOW + 10000; // past the settle window
    office.tick(now);
    const idle = [...model.entities.values()].find((e) => e.kind === 'task' && e.status === 'idle');
    const a = office.actors.get(idle.id);
    const spotBefore = a.spot;
    assert.ok(spotBefore, 'idle person holds a lounge spot');
    const next = new Map(model.entities);
    next.set(idle.id, { ...idle, status });
    office.sync(next, now);
    assert.equal(a.mode, 'sitting', `${status}: seated without walking`);
    assert.deepEqual(tileOf(a), layout.desks.get(idle.id).seat);
    assert.ok(!office.spotOwner.has(spotBefore) || office.spotOwner.get(spotBefore) !== a.id, 'lounge spot released');
  }
});

test('specialists who arrive later get their own stools; extra ones wait off the floor without taking lounge spots', () => {
  const { model, layout, office } = setup();
  let now = NOW + 10000;
  office.tick(now);
  const parent = [...model.entities.values()].find((e) => e.kind === 'task' && e.status === 'running' && layout.desks.get(e.id).stools.length === 2 && ![...model.entities.values()].some((w) => w.parentId === e.id));
  assert.ok(parent, 'demo has a running task with two free stools');
  const next = new Map(model.entities);
  for (const n of [1, 2, 3]) next.set(`session:late${n}`, { id: `session:late${n}`, kind: 'worker', status: 'running', parentId: parent.id, teamId: parent.teamId, title: `helper ${n}` });
  const spotsBefore = office.spotOwner.size;
  office.sync(next, now);
  for (let i = 0; i < 400; i++) {
    now += TICK_MS;
    office.tick(now);
  }
  const seated = [1, 2, 3].map((n) => office.actors.get(`session:late${n}`)).filter((a) => a.mode === 'sitting');
  assert.equal(seated.length, 2, 'two stools, two seated specialists');
  const tiles = new Set(seated.map((a) => `${tileOf(a).x},${tileOf(a).y}`));
  assert.equal(tiles.size, 2, 'never two on one stool');
  const extra = [1, 2, 3].map((n) => office.actors.get(`session:late${n}`)).find((a) => a.mode !== 'sitting');
  assert.ok(extra.benched && !extra.target, 'the third waits off the floor');
  assert.ok(!extra.spot, 'without holding a lounge spot');
  assert.ok(office.spotOwner.size <= spotsBefore, 'lounge spots not eaten by specialists');
  assert.ok(![office.planner.current, ...office.planner.queue].some((r) => r && r.agentId === extra.id), 'no path requests every tick');
});

test('nobody ever holds more than one lounge spot', () => {
  const { office } = setup();
  let now = NOW + 10000;
  for (let i = 0; i < 6000; i++) {
    now += TICK_MS;
    office.tick(now);
    if (i % 500 === 0) {
      const perActor = new Map();
      for (const owner of office.spotOwner.values()) perActor.set(owner, (perActor.get(owner) || 0) + 1);
      for (const [id, n] of perActor) assert.ok(n <= 1, `${id} holds ${n} spots at tick ${i}`);
    }
  }
});

test('someone who comes back before reaching the door stays', () => {
  const { model, office } = setup();
  let now = NOW + 10000;
  office.tick(now);
  const id = [...model.entities.keys()].find((k) => k.startsWith('task:'));
  const without = new Map(model.entities);
  without.delete(id);
  office.sync(without, now);
  now += TICK_MS;
  office.tick(now);
  office.sync(model.entities, now);
  for (let i = 0; i < 3000; i++) {
    now += TICK_MS;
    office.tick(now);
  }
  assert.ok(office.actors.has(id), 'still in the office');
  assert.ok(!office.actors.get(id).leaving);
});

test('a rebuild after settling keeps people in the lounge on their spots', () => {
  const { model, office, mem } = setup(60);
  let now = NOW + 10000;
  office.tick(now);
  const before = new Map([...office.actors.values()].filter((a) => a.mode === 'activity' && a.spot).map((a) => [a.id, a.spot]));
  assert.ok(before.size >= 3);
  const teams = model.teams.map((t) => (t.kind === 'project' ? { ...t, members: t.members.concat('task:new-one') } : t));
  const entities = new Map(model.entities);
  const proj = teams.find((t) => t.kind === 'project');
  entities.set('task:new-one', { id: 'task:new-one', kind: 'task', status: 'running', teamId: proj.id, title: 'new' });
  const layout2 = buildLayout(teams, 60, mem);
  office.setLayout(layout2);
  office.sync(entities, now);
  let same = 0;
  for (const [id, spot] of before) if (office.actors.get(id).spot === spot) same++;
  assert.equal(same, before.size, 'everyone in the lounge kept their spot');
});

// ── The building stretched to the window's height ────────────────────────────────────────────
// A new height must not rebuild the floor and get everyone up: the office would flicker.

function stretched(model, mem, minHeight, style) {
  return buildLayout(model.teams, 60, mem, { minHeight, style });
}

test('a taller or shorter window is the same office: desks, stools, lounge spots and the cat bed stay put', () => {
  for (const style of ['open', 'rooms']) {
    const model = buildModel(demoSnapshot(0, NOW), { now: NOW });
    const mem = new Map();
    const base = stretched(model, mem, 0, style);
    for (const extra of [1, 7, 20]) {
      const tall = stretched(model, mem, base.h + extra, style);
      assert.equal(tall.h, base.h + extra);
      assert.ok(sameSeats(base, tall), `${style} +${extra}`);
      assert.ok(sameSeats(tall, stretched(model, mem, base.h + extra + 3, style)));
    }
    assert.ok(!sameSeats(base, buildLayout(model.teams, 30, mem, { style })));
    // With the owner's office (and the line at its door) too, at every width.
    for (const w of [16, 20, 26, 30, 40, 60, 90]) {
      const meMem = new Map();
      const me = buildLayout(model.teams, w, meMem, { style, me: true });
      const meTall = buildLayout(model.teams, w, meMem, { style, me: true, minHeight: me.h + 8 });
      assert.ok(me.me && me.me.queue.length, `${style} ${w}: an office with a line`);
      assert.equal(meTall.h, me.h + 8);
      assert.ok(sameSeats(me, meTall), `${style} ${w}: the same office, only taller`);
      assert.ok(!sameSeats(me, base), 'with and without the owner\'s office differ');
    }
  }
});

test('stretching the floor keeps everyone sitting or on a break where they are, and nobody gets stuck', () => {
  const { model, office, mem, layout } = setup(60);
  let now = NOW + 10000;
  office.tick(now);
  const before = new Map([...office.actors.values()].map((a) => [a.id, { x: a.x, y: a.y, mode: a.mode, target: a.target, spot: a.spot }]));
  const cat = office.cat && { x: office.cat.x, y: office.cat.y, mode: office.cat.mode };
  const tall = buildLayout(model.teams, 60, mem, { minHeight: layout.h + 9 });
  assert.ok(tall.h > layout.h);
  office.extendFloor(tall);
  assert.equal(office.layout, tall);
  for (const a of office.actors.values()) {
    const b = before.get(a.id);
    if (b.mode !== 'sitting' && b.mode !== 'activity') continue;
    assert.deepEqual({ x: a.x, y: a.y, mode: a.mode, spot: a.spot }, { x: b.x, y: b.y, mode: b.mode, spot: b.spot }, a.id);
    assert.equal(a.target, b.target, a.id);
  }
  if (cat) assert.deepEqual({ x: office.cat.x, y: office.cat.y, mode: office.cat.mode }, cat);
  office.extendFloor(layout);
  for (const a of office.actors.values()) {
    const b = before.get(a.id);
    if (b.mode === 'sitting' || b.mode === 'activity') assert.deepEqual({ x: a.x, y: a.y, mode: a.mode }, { x: b.x, y: b.y, mode: b.mode }, a.id);
  }
  // Someone sent to the lounge gets there on the new floor (no search lost with the old one).
  const worker = [...office.actors.values()].find((a) => a.mode === 'sitting' && a.entity.kind !== 'worker');
  const entities = new Map(model.entities);
  entities.set(worker.id, { ...worker.entity, status: 'idle' });
  office.sync(entities, now);
  now += TICK_MS;
  office.tick(now); // the search for the way to the lounge is queued
  office.extendFloor(tall);
  for (let i = 0; i < 400 && office.actors.get(worker.id).mode !== 'activity'; i++) {
    now += TICK_MS;
    office.tick(now);
  }
  assert.equal(office.actors.get(worker.id).mode, 'activity');
});

test('someone on the way out heads for the door where it is now, at the bottom of the stretched floor', () => {
  const { model, office, mem, layout } = setup(60);
  let now = NOW + 10000;
  office.tick(now);
  const gone = [...model.entities.keys()].find((id) => id.startsWith('task:'));
  const rest = new Map(model.entities);
  rest.delete(gone);
  office.sync(rest, now);
  now += TICK_MS;
  office.tick(now);
  assert.equal(office.actors.get(gone).target.kind, 'exit');
  const tall = buildLayout(model.teams, 60, mem, { minHeight: layout.h + 9 });
  office.extendFloor(tall);
  assert.deepEqual({ x: office.actors.get(gone).target.x, y: office.actors.get(gone).target.y }, tall.entrance);
  for (let i = 0; i < 3000 && office.actors.has(gone); i++) {
    now += TICK_MS;
    office.tick(now);
  }
  assert.ok(!office.actors.has(gone));
});

test('shrinking the floor moves whoever stood on the part that went to open floor, and they carry on', () => {
  const { model, office, mem, layout } = setup(60);
  let now = NOW + 10000;
  office.tick(now);
  const tall = buildLayout(model.teams, 60, mem, { minHeight: layout.h + 12 });
  office.extendFloor(tall);
  const a = [...office.actors.values()].find((x) => x.mode === 'sitting' && x.entity.kind !== 'worker');
  const desk = a.target;
  office._place(a, tall.entrance.x, tall.h - 4);
  office._goto(a, desk);
  now += TICK_MS;
  office.tick(now);
  office.extendFloor(layout);
  const here = tileOf(a);
  assert.ok(layout.grid.inBounds(here.x, here.y) && layout.grid.get(here.x, here.y) !== TILE_BLOCKED, 'on open floor');
  for (let i = 0; i < 400 && a.mode !== 'sitting'; i++) {
    now += TICK_MS;
    office.tick(now);
  }
  assert.equal(a.mode, 'sitting');
  assert.deepEqual(tileOf(a), { x: desk.x, y: desk.y });
});

test('anything more than the height changed: extendFloor rebuilds as setLayout does', () => {
  const { model, office, mem } = setup(60);
  const narrow = buildLayout(model.teams, 30, mem);
  office.extendFloor(narrow);
  assert.equal(office.layout, narrow);
  for (const e of model.entities.values()) {
    if (desiredPlace(e) !== 'desk') continue;
    const a = office.actors.get(e.id);
    assert.equal(a.mode, 'sitting');
    assert.deepEqual(tileOf(a), narrow.desks.get(e.id).seat);
  }
});

test('breaks are mostly taken in the part of the office on screen, elsewhere too, and there when nothing is free in sight', () => {
  const model = buildModel(demoSnapshot(0, NOW), { now: NOW });
  const layout = buildLayout(model.teams, 18, new Map(), { style: 'open', me: true, meet: true, corners: true });
  const office = new Office(layout, { now: NOW, seed: 7 });
  const [someone] = [...model.entities.values()].filter((e) => e.status === 'idle');
  office.sync(new Map([[someone.id, someone]]), NOW);
  const a = office.actors.get(someone.id);
  const rows = layout.restSpots.map((s) => s.y).sort((p, q) => p - q);
  const last = rows[Math.floor(rows.length / 3)]; // about a third of the places are in sight
  const share = () => Array.from({ length: 400 }, () => office._restTarget(a)).filter((t) => t.y <= last).length / 400;
  const before = share();
  office.inSight = (p) => p.y <= last;
  const now = share();
  assert.ok(before < 0.6 && now > 0.75 && now < 0.95, `${before} of them without a window, ${now} with one`);
  for (const s of layout.restSpots) if (s.y <= last) office.spotOwner.set(s.id, 'somebody else');
  const t = office._restTarget(a);
  assert.ok(t.spotId && t.y > last);
});
