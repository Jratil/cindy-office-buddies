// The owner's own office: where it stands, the line at its door, "Set as me" (kept with the looks in /kv), the owner drawn in their look.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildLayout, doorLine, ME_QUEUE_MAX } from '../../src/office/layout.js';
import { ME_W, OPEN_MIN_W } from '../../src/office/openplan.js';
import { buildModel, ME_LOOK } from '../../src/office/model.js';
import { demoSnapshot } from '../../src/demo/demo.js';
import { Office, TILE } from '../../src/office/behavior.js';
import { TILE_FREE, TILE_BLOCKED, TILE_GOAL_ONLY, TileGrid, findPath } from '../../src/office/path.js';
import { ownerQueue, OWNER_LOOK } from '../../src/office/myoffice.js';
import { saveLook, deleteLibraryLook, looksFromStore, keepLook, encodeLook } from '../../src/looks/customstore.js';
import { lookOwners, ownerNames, libraryTiles, localKvFetch } from '../../src/looks/customui.js';
import { toolKvFetch, toolLocks, VIEW_TOOL } from '../../src/host/apphost.js';
import { PRESETS, PRESET_REF } from '../../src/looks/lookpresets.js';
import { Renderer } from '../../src/office/render.js';
import { THEMES } from '../../src/office/palette.js';
import { makeT } from '../../src/shared/i18n.js';
import { SLOT_COUNT, STAND } from '../../src/looks/custom.js';
import { CHAR_W, CHAR_H } from '../../src/office/sprites.js';
import { TestCanvas, drawOn } from './stage.js';

const NOW = 1_800_000_000_000;
const WIDTHS = [16, 18, 20, 22, 24, 26, 28, 30, 34, 40, 50, 60, 70, 80, 90];

function demo(t = 0) {
  return buildModel(demoSnapshot(t, NOW), { now: NOW });
}

const tileOf = (a) => ({ x: Math.floor(a.x / TILE), y: Math.floor(a.y / TILE) });
const zoneOf = (L, kind) => L.zones.find((z) => z.kind === kind);

// ── Where the office stands ────────────────────────────────────────────────────────────────────

test('the office stands in the top row, right under the windows (open plan) or as a room at the right-hand end (rooms style), at every width', () => {
  const m = demo();
  for (const style of ['classic', 'rooms']) {
    for (const w of WIDTHS) {
      const L = buildLayout(m.teams, w, new Map(), { style, me: true });
      const me = L.me;
      assert.ok(me, `${style} ${w}: an office`);
      const z = zoneOf(L, 'me');
      assert.deepEqual([z.x, z.y, z.w, z.h], [me.x, me.y, me.w, me.h]);
      assert.equal(z.key, null, 'never dragged in arrange mode');
      // Rooms style: against the right-hand wall, inside a corridor along it when there is one.
      // Open plan: in the middle of the top row with the buddies and the board (the next test).
      const right = me.x + me.w;
      if (style === 'rooms') assert.ok(right === L.w - 1 || right === L.w - 2, `${style} ${w}: right edge ${right} of ${L.w}`);
      else assert.ok(me.x >= 1 && right <= L.w - 1, `${style} ${w}: inside the walls`);
      const top = Math.min(...L.zones.filter((q) => q.kind !== 'lounge').map((q) => q.y));
      assert.equal(me.y, top, `${style} ${w}: in the top row`);
      if (style === 'classic') assert.equal(me.y, L.northWall, 'right under the windows');
      // In the rooms style two tiles roomier than the buddies' rooms beside it when they are roomy.
      if (style === 'classic') {
        assert.deepEqual([me.w, me.h], [ME_W, 5]);
        assert.equal(ME_W, 8);
        assert.ok(L.furniture.some((f) => f.type === 'rug' && f.x <= me.desk.x && f.x + f.w >= me.desk.x + 2 && f.y === me.desk.y && f.y + f.h < me.y + me.h), `${w}: a rug under the desk, clear of the glass front`);
      } else {
        const rooms = L.zones.filter((q) => q.kind === 'room' && q.y === me.y);
        if (rooms.length && L.w >= 26) assert.equal(me.w, rooms[0].w > ME_W - 2 ? rooms[0].w + 2 : ME_W, `${w}: roomier than the rooms beside it`);
      }
      for (const q of L.zones) {
        if (q === z) continue;
        const overlap = q.x < me.x + me.w && me.x < q.x + q.w && q.y < me.y + me.h && me.y < q.y + q.h;
        assert.ok(!overlap, `${style} ${w}: overlaps ${q.kind} ${q.key}`);
      }
      assert.equal(me.door.y, me.y + me.h - 1);
      assert.equal(me.door.x, me.x + me.w / 2 - 1);
      assert.equal(me.desk.x, me.door.x);
      assert.deepEqual(me.seat, { x: me.desk.x, y: me.desk.y - 1 });
      assert.ok(L.furniture.some((f) => f.me && f.type === 'bigDesk' && f.x === me.desk.x && f.y === me.desk.y));
      assert.ok(L.furniture.some((f) => f.me && f.type === 'chair' && f.facing === 'down' && f.x === me.seat.x && f.y === me.seat.y));
      for (let x = me.x; x < me.x + me.w; x++) {
        const door = x === me.door.x || x === me.door.x + 1;
        assert.equal(L.grid.get(x, me.door.y) === TILE_BLOCKED, !door, `${style} ${w}: front at ${x}`);
      }
      for (let y = me.y; y < me.y + me.h; y++) {
        assert.equal(L.grid.get(me.x, y), TILE_BLOCKED);
        assert.equal(L.grid.get(me.x + me.w - 1, y), TILE_BLOCKED);
      }
      if (style === 'rooms') assert.ok(L.walls.some((wl) => wl.face && wl.x === me.x && wl.y === me.y), 'a wall with a plaque');
    }
  }
});

test('wide enough, the buddies\' desks, a walk, the board and the office stand together in the middle of the top row; narrow, the board and the office take a row of their own', () => {
  const m = demo();
  const board = (L) => L.furniture.find((f) => f.type === 'summaryBoard');
  const rooms = (L) => L.zones.filter((z) => z.kind === 'room');
  for (const w of [36, 40, 50, 60, 70, 80, 90]) {
    const a = buildLayout(m.teams, w, new Map(), { style: 'classic' });
    const b = buildLayout(m.teams, w, new Map(), { style: 'classic', me: true });
    const top = rooms(b).filter((z) => z.y === b.me.y);
    assert.equal(top.length, rooms(a).filter((z) => z.y === rooms(a)[0].y).length, `open ${w}: the buddies' row keeps them all`);
    // The board a tile left of the glass, a row under the windows; the buddies' desks a walk left of it.
    const bd = board(b);
    assert.ok(bd && bd.me, `open ${w}: the board by the office`);
    assert.equal(bd.x + bd.w + 1, b.me.x, 'a tile between the board and the glass');
    assert.equal(bd.y, b.me.y + 1, 'a row under the windows');
    assert.deepEqual([bd.w, bd.h], [2, 1]);
    const bench = b.furniture.filter((f) => f.type === 'buddyBench' && f.y >= b.me.y && f.y < b.me.y + b.me.h);
    const benchEnd = Math.max(...bench.map((f) => f.x + f.w));
    assert.equal(bd.x - benchEnd, 2, `open ${w}: a walk between the buddies' desks and the board`);
    // The group in the middle of the row (an odd tile over may go either side).
    const left = Math.min(...bench.map((f) => f.x)) - 1;
    const right = b.w - 1 - (b.me.x + b.me.w);
    assert.ok(Math.abs(left - right) <= 2, `open ${w}: centred (${left} | ${right})`);
    // The office is a row taller than the buddies' desks: everything else that much further down, else where it was.
    const more = b.h - a.h;
    assert.ok(more === 0 || more === 1, `open ${w}: ${more} rows more`);
    const rest = (L, down = 0) => L.zones.filter((z) => z.kind !== 'room' && z.kind !== 'me').map((z) => `${z.kind}:${z.key}:${z.x},${z.y - down}`);
    assert.deepEqual(rest(b, more), rest(a), `open ${w}: everything else where it was`);
    const dx = top[0].x - rooms(a)[0].x;
    rooms(a).filter((z) => z.y === rooms(a)[0].y).forEach((z, i) => assert.deepEqual([top[i].x, top[i].y], [z.x + dx, z.y]));
    assert.equal(b.furniture.filter((f) => f.type === 'summaryBoard').length, 1);
  }
  for (const w of [16, 18, 20, 24, 28]) {
    const a = buildLayout(m.teams, w, new Map(), { style: 'classic' });
    const b = buildLayout(m.teams, w, new Map(), { style: 'classic', me: true });
    assert.ok(rooms(b)[0].y > b.me.y + b.me.h, `open ${w}: the buddies below the office's row`);
    const bd = board(b);
    assert.ok(bd && bd.me && bd.x + bd.w + 1 === b.me.x && bd.y === b.me.y + 1, `open ${w}: the board beside the office`);
    const left = bd.x - 1;
    const right = b.w - 1 - (b.me.x + b.me.w);
    assert.ok(Math.abs(left - right) <= 1, `open ${w}: the two in the middle (${left} | ${right})`);
    // The rest only moved down, all by the same rows: the office's row and the line in front of it, with
    // no free row after the line.
    const dy = rooms(b)[0].y - rooms(a)[0].y;
    assert.equal(dy, b.me.h + 1);
    assert.equal(rooms(b)[0].y, b.me.door.y + 2, `open ${w}: the buddies' row right after the line`);
    for (const [i, z] of a.zones.entries()) {
      const q = b.zones[i];
      assert.deepEqual([q.kind, q.key, q.x, q.y], [z.kind, z.key, z.x, z.y + dy], `open ${w}: ${z.kind} moved only down`);
    }
    assert.equal(b.w, a.w, 'no wider');
  }
  // In between, the office shares the buddies' row and the board stays in the lounge, rather than the
  // office leaving the row and taking everyone else down with it.
  for (const w of [30, 31, 32, 33]) {
    const b = buildLayout(m.teams, w, new Map(), { style: 'classic', me: true });
    assert.equal(rooms(b)[0].y, b.me.y, `open ${w}: in the buddies' row`);
    const bd = board(b);
    assert.ok(bd && !bd.me && b.zones.some((z) => z.kind === 'lounge' && bd.x >= z.x && bd.x < z.x + z.w), `open ${w}: the board in the lounge`);
  }
  // Rooms style, wide: in the first row of rooms, which share out the rest; nothing else moves.
  for (const w of [60, 70, 80, 90]) {
    const a = buildLayout(m.teams, w, new Map(), { style: 'rooms' });
    const b = buildLayout(m.teams, w, new Map(), { style: 'rooms', me: true });
    const rest = (L) => L.zones.filter((z) => z.kind !== 'room' && z.kind !== 'me').map((z) => `${z.kind}:${z.key}:${z.x},${z.y},${z.w},${z.h}`);
    assert.deepEqual(rest(b), rest(a), `rooms ${w}: the lounges and areas stay`);
    const rooms = b.zones.filter((z) => z.kind === 'room');
    assert.ok(rooms.every((z) => z.y === b.me.y), 'in the first row');
    assert.ok(Math.max(...rooms.map((z) => z.x + z.w)) < b.me.x, 'the rooms on its left');
  }
});

test('the open plan never gets narrower than before, and the buddies keep a tile of floor on the left', () => {
  const m = demo();
  for (const w of WIDTHS) {
    const L = buildLayout(m.teams, w, new Map(), { style: 'classic', me: true });
    assert.ok(L.w >= Math.min(w - (w % 2), OPEN_MIN_W) || L.w >= 16);
    for (const z of L.zones.filter((q) => q.kind === 'room')) assert.ok(z.x >= 2, `${w}: a buddy at ${z.x}`);
  }
});

test('without opts.me nothing changes: no office, no line, the same floor plan', () => {
  const m = demo();
  for (const style of ['classic', 'rooms']) {
    const L = buildLayout(m.teams, 60, new Map(), { style });
    assert.equal(L.me, null);
    assert.ok(!L.zones.some((z) => z.kind === 'me'));
    assert.ok(!L.furniture.some((f) => f.me));
    assert.ok(!L.signature.includes('|me'));
  }
});

// ── The line at the door ───────────────────────────────────────────────────────────────────────

test('the line: from the tile in front of the door, leftwards along the row in front, on free floor, every place reachable', () => {
  const m = demo();
  for (const style of ['classic', 'rooms']) {
    for (const w of WIDTHS) {
      const L = buildLayout(m.teams, w, new Map(), { style, me: true });
      const q = L.me.queue;
      assert.ok(q.length >= 4 && q.length <= ME_QUEUE_MAX, `${style} ${w}: ${q.length} places`);
      assert.deepEqual([q[0].x, q[0].y, q[0].facing], [L.me.door.x + 1, L.me.door.y + 1, 'up'], 'the first faces the door');
      q.forEach((p, i) => {
        assert.equal(p.y, q[0].y);
        assert.equal(p.x, q[0].x - i, 'one after another, leftwards');
        if (i) assert.equal(p.facing, 'right', 'facing the one ahead');
        assert.equal(L.grid.get(p.x, p.y), TILE_FREE, `${style} ${w}: place ${i} on free floor`);
        assert.ok(findPath(L.grid, L.entrance.x, L.entrance.y, p.x, p.y), `${style} ${w}: place ${i} reachable`);
      });
      for (const [id, d] of L.desks) assert.ok(findPath(L.grid, L.entrance.x, L.entrance.y, d.seat.x, d.seat.y), `${style} ${w}: ${id}`);
      for (const s of L.restSpots) assert.ok(findPath(L.grid, L.entrance.x, L.entrance.y, s.x, s.y), `${style} ${w}: ${s.id}`);
    }
  }
});

test('the line stops where the floor does: at furniture, a seat or the wall, and after ME_QUEUE_MAX places', () => {
  const g = new TileGrid(14, 6);
  g.fillRect(0, 0, 1, 6, TILE_BLOCKED); // the west wall
  const door = { x: 9, y: 2 };
  assert.deepEqual(doorLine(g, door).map((p) => [p.x, p.y, p.facing]), [[10, 3, 'up'], [9, 3, 'right'], [8, 3, 'right'], [7, 3, 'right'], [6, 3, 'right'], [5, 3, 'right'], [4, 3, 'right'], [3, 3, 'right']]);
  assert.deepEqual(doorLine(g, { x: 3, y: 2 }).map((p) => p.x), [4, 3, 2, 1], 'up to the wall');
  g.set(7, 3, TILE_BLOCKED);
  assert.deepEqual(doorLine(g, door).map((p) => p.x), [10, 9, 8], 'up to the furniture');
  g.set(9, 3, TILE_GOAL_ONLY);
  assert.deepEqual(doorLine(g, door).map((p) => p.x), [10], 'nobody stands on a seat');
  g.set(10, 3, TILE_BLOCKED);
  assert.deepEqual(doorLine(g, door), [], 'no room at the door: no line');
});

const ent = (id, over = {}) => ({ id, kind: 'task', status: 'awaiting', lastActivityAt: NOW - 60000, interactions: [], ...over });
const modelOf = (list) => ({ entities: new Map(list.map((e) => [e.id, e])) });

test('who lines up: everyone the "waiting for you" count counts, who waited longest first, then by id', () => {
  const list = [
    ent('task:b', { lastActivityAt: NOW - 5 * 60000 }),
    ent('task:a', { lastActivityAt: NOW - 5 * 60000 }),
    ent('task:c', { lastActivityAt: NOW - 30 * 60000 }),
    ent('task:d', { lastActivityAt: 0 }), // unknown: last
    ent('task:running', { status: 'running' }),
    ent('task:error', { status: 'error' }),
    ent('task:quiet', { quiet: true }),
    ent('companion:x', { kind: 'companion', coveredBy: ['task:a'] }), // their request is task:a's
    ent('task:parent', { lastActivityAt: NOW - 2 * 60000 }),
    ent('session:helper', { kind: 'worker', parentId: 'task:parent' }), // the desk they help shows it
    ent('session:helper2', { kind: 'worker', parentId: 'task:running', lastActivityAt: NOW - 90000 }),
  ];
  assert.deepEqual(ownerQueue(modelOf(list)), ['task:c', 'task:a', 'task:b', 'task:parent', 'session:helper2', 'task:d']);
  assert.deepEqual(ownerQueue(modelOf(list), new Set(['task:b', 'task:d'])), ['task:b', 'task:d']);
  assert.deepEqual(ownerQueue(null), []);
  const m = demo();
  assert.equal(ownerQueue(m).length, m.counts.waiting);
  assert.ok(m.counts.waiting >= 3, 'a few people in the line in the preview');
});

function officeWith(m, w = 60, style = 'classic', now = NOW) {
  const layout = buildLayout(m.teams, w, new Map(), { style, me: true });
  const office = new Office(layout, { now, seed: 7 });
  office.reduced = false;
  office.setQueue(ownerQueue(m));
  office.sync(m.entities, now);
  return { layout, office };
}

/** Run the office until everyone stopped walking (or `ms` passed). */
function runUntilStill(office, from, ms = 60000) {
  let now = from;
  for (let i = 0; i < ms / 125; i++) {
    now += 125;
    office.tick(now);
    if (![...office.actors.values()].some((a) => a.mode === 'walking' || a.mode === 'waiting')) break;
  }
  return now;
}

test('on first load the people waiting already stand in the line, in order; the others where they were', () => {
  const m = demo();
  for (const style of ['classic', 'rooms']) {
    const { layout, office } = officeWith(m, 60, style);
    const ids = ownerQueue(m);
    ids.forEach((id, i) => {
      const a = office.actors.get(id);
      const p = layout.me.queue[i];
      assert.deepEqual(tileOf(a), { x: p.x, y: p.y }, `${style}: ${id} at place ${i}`);
      assert.equal(a.mode, 'standing');
      assert.equal(a.facing, p.facing);
      assert.equal(a.entity.status, 'awaiting', 'still waiting');
    });
    for (const e of m.entities.values()) {
      if (ids.includes(e.id) || e.status !== 'running' || e.kind === 'worker') continue;
      assert.deepEqual(tileOf(office.actors.get(e.id)), layout.desks.get(e.id).seat, `${e.id} at their desk`);
    }
  }
});

test('someone who starts waiting gets up and walks to the end of the line; when the wait is over they walk back to their desk and the line steps up', () => {
  const m0 = demo();
  const { layout, office } = officeWith(m0);
  let now = runUntilStill(office, NOW + 10000); // past the settle window
  const id = [...m0.entities.values()].find((e) => e.kind === 'task' && e.status === 'running').id;
  const e1 = { ...m0.entities.get(id), status: 'awaiting', lastActivityAt: now };
  const m1 = { ...m0, entities: new Map(m0.entities).set(id, e1) };
  const before = ownerQueue(m0).length;
  office.setQueue(ownerQueue(m1));
  office.sync(m1.entities, now);
  const a = office.actors.get(id);
  assert.deepEqual(tileOf(a), layout.desks.get(id).seat, 'still at the desk when it starts');
  office.tick((now += 125));
  assert.ok(a.mode === 'walking' || a.mode === 'waiting', 'walking to the line');
  now = runUntilStill(office, now);
  const p = layout.me.queue[before];
  assert.deepEqual(tileOf(a), { x: p.x, y: p.y }, 'last in the line (waited the shortest)');
  assert.equal(a.facing, 'right');
  assert.strictEqual(a.entity, e1, 'status and time as the model has them');
  // The first in the line is answered: back to work at the desk; everyone behind steps up one place.
  const first = ownerQueue(m1)[0];
  const e2 = { ...m1.entities.get(first), status: 'running' };
  const m2 = { ...m1, entities: new Map(m1.entities).set(first, e2) };
  office.setQueue(ownerQueue(m2));
  office.sync(m2.entities, now);
  now = runUntilStill(office, now);
  const back = office.actors.get(first);
  const d = layout.desks.get(first);
  if (d) assert.deepEqual(tileOf(back), d.seat, 'back at the desk');
  ownerQueue(m2).forEach((qid, i) => assert.deepEqual(tileOf(office.actors.get(qid)), { x: layout.me.queue[i].x, y: layout.me.queue[i].y }, `${qid} stepped up to place ${i}`));
});

test('more people waiting than the line has places: the rest wait at their own desks', () => {
  const m0 = demo();
  const L0 = buildLayout(m0.teams, 60, new Map(), { style: 'classic', me: true });
  const running = [...m0.entities.values()].filter((e) => e.status === 'running' && e.kind === 'task');
  const entities = new Map(m0.entities);
  running.forEach((e, i) => entities.set(e.id, { ...e, status: 'awaiting', lastActivityAt: NOW - (i + 1) * 1000 }));
  const m = { ...m0, entities };
  const ids = ownerQueue({ entities });
  assert.ok(ids.length > L0.me.queue.length || L0.me.queue.length === ME_QUEUE_MAX);
  const { layout, office } = officeWith(m);
  ids.forEach((id, i) => {
    const a = office.actors.get(id);
    if (i < layout.me.queue.length) assert.equal(a.target.kind, 'queue', `${id} in the line`);
    else assert.deepEqual(tileOf(a), layout.desks.get(id).seat, `${id} at the desk`);
  });
});

test('a helper who joins the line gives back the stool, and gets one again after', () => {
  const m0 = demo();
  const { layout, office } = officeWith(m0);
  let now = runUntilStill(office, NOW + 10000);
  // One with no other helper beside the same desk (else that one may take the stool meanwhile).
  const helpers = (pid) => [...m0.entities.values()].filter((e) => e.parentId === pid).length;
  const w = [...m0.entities.values()].find((e) => e.kind === 'worker' && helpers(e.parentId) === 1 && m0.entities.get(e.parentId).status !== 'awaiting' && office.actors.get(e.id) && office.actors.get(e.id).stool);
  assert.ok(w, 'a seated helper');
  const parent = m0.entities.get(w.parentId);
  const ew = { ...w, status: 'awaiting', lastActivityAt: now };
  const m1 = { ...m0, entities: new Map(m0.entities).set(w.id, ew) };
  assert.ok(parent.status !== 'awaiting');
  office.setQueue(ownerQueue(m1));
  office.sync(m1.entities, now);
  now = runUntilStill(office, now);
  const a = office.actors.get(w.id);
  assert.equal(a.target.kind, 'queue');
  assert.equal(a.stool, null, 'stool given back');
  const m2 = { ...m0, entities: new Map(m0.entities).set(w.id, { ...w }) };
  office.setQueue(ownerQueue(m2));
  office.sync(m2.entities, now);
  now = runUntilStill(office, now);
  assert.equal(a.target.kind, 'stool', 'back on a stool');
  assert.ok(layout.desks.get(w.parentId).stools.some((s) => s.x === a.target.x && s.y === a.target.y));
});

// ── "Set as me" ──────────────────────────────────────────────────────────────────────────────

/** /kv in memory: one object, PUT replaces it. */
function kv(initial = {}) {
  const s = { obj: initial };
  s.fetchFn = async (url, init) => {
    if (init && init.method === 'PUT') {
      s.obj = JSON.parse(init.body);
      return { ok: true, status: 204 };
    }
    return { ok: true, status: 200, json: async () => JSON.parse(JSON.stringify(s.obj)) };
  };
  return s;
}

test('"Set as me" keeps the look with everyone\'s under ME_LOOK, read back as any look; "Not me" takes it off', async () => {
  const store = kv({ xmas: false, origins: { k: 'c1' } });
  const preset = PRESET_REF + PRESETS[0].id;
  const r = await saveLook(ME_LOOK, { ref: preset }, { fetchFn: store.fetchFn });
  assert.equal(r.ok, true);
  assert.deepEqual(store.obj.looks, { [ME_LOOK]: preset });
  assert.equal(store.obj.xmas, false, 'the switches kept');
  assert.deepEqual(store.obj.origins, { k: 'c1' }, "the logic page's fields kept");
  assert.deepEqual(looksFromStore(store.obj).assign, { [ME_LOOK]: preset });
  const off = await saveLook(ME_LOOK, null, { fetchFn: store.fetchFn });
  assert.equal(off.ok, true);
  assert.equal(store.obj.looks, undefined, 'nothing worn: the field goes');
  // ME_LOOK is no buddy's or area's key.
  assert.ok(!ME_LOOK.startsWith('area:'));
  for (const e of demo().entities.values()) assert.notEqual(e.lookKey, ME_LOOK);
});

test('a look the owner wears cannot be deleted; the library says "me" among those wearing it', async () => {
  const store = kv({});
  const frames = Array.from({ length: SLOT_COUNT }, () => null);
  const pic = { w: CHAR_W, h: CHAR_H, data: new Uint8ClampedArray(CHAR_W * CHAR_H * 4) };
  for (let y = 4; y < 33; y++) for (let x = 8; x < 16; x++) pic.data.set([40, 120, 200, 255], (y * CHAR_W + x) * 4);
  for (const s of Object.values(STAND)) frames[s] = pic;
  const look = await encodeLook(frames, 'three');
  const kept = await keepLook({ look, name: 'Me myself' }, { fetchFn: store.fetchFn });
  assert.equal(kept.ok, true);
  assert.equal((await saveLook(ME_LOOK, { ref: kept.ref }, { fetchFn: store.fetchFn })).ok, true);
  const id = kept.ref.slice(2);
  const del = await deleteLibraryLook(id, { fetchFn: store.fetchFn });
  assert.deepEqual([del.ok, del.code, del.targets], [false, 'inUse', [ME_LOOK]]);
  const state = looksFromStore(store.obj);
  const zh = makeT('zh-CN');
  const en = makeT('en');
  const tile = libraryTiles(state, null, zh, 'zh-CN').find((x) => x.ref === kept.ref);
  assert.deepEqual(tile.users, [ME_LOOK]);
  assert.deepEqual(lookOwners([ME_LOOK], demo()), [{ key: ME_LOOK, scope: 'me', name: '' }]);
  assert.equal(ownerNames([ME_LOOK], demo(), zh, 'zh'), '我');
  assert.equal(ownerNames([ME_LOOK, 'demo-buddy-apricot'], demo(), en, 'en'), 'me and Apricot'.replace('Apricot', '阿杏'));
  assert.equal(zh('custom_lib_usedBy', { who: ownerNames([ME_LOOK], demo(), zh, 'zh') }), '在用：我');
});

test('"Set as me" from the title-bar view goes through office_view: inside the lock, read, write, let go', async () => {
  const state = { stored: JSON.stringify({ lang: 'en' }), held: null, ops: [] };
  const ok = (data) => ({ structuredContent: data, content: [{ type: 'text', text: JSON.stringify(data) }] });
  const app = {
    async callServerTool(params) {
      assert.equal(params.name, VIEW_TOOL);
      const a = params.arguments;
      state.ops.push(a.op);
      if (a.op === 'lock') return ok({ token: (state.held = 'tok') });
      if (a.op === 'unlock') {
        state.held = null;
        return ok({});
      }
      if (a.op === 'kv-get') return ok({ status: 200, value: JSON.parse(state.stored) });
      if (a.op === 'kv-put') {
        assert.equal(state.held, 'tok', 'written inside the lock');
        state.stored = a.body;
        return ok({ status: 204 });
      }
      throw new Error('unexpected ' + a.op);
    },
  };
  const preset = PRESET_REF + PRESETS[1].id;
  const r = await saveLook(ME_LOOK, { ref: preset }, { fetchFn: toolKvFetch(app), locks: toolLocks(app) });
  assert.equal(r.ok, true);
  assert.deepEqual(state.ops, ['lock', 'kv-get', 'kv-put', 'unlock']);
  assert.deepEqual(JSON.parse(state.stored), { lang: 'en', looks: { [ME_LOOK]: preset } });
});

test('in the preview without Cindy, "Set as me" is kept in the page\'s own storage', async () => {
  const mem = new Map();
  const storage = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)) };
  const fetchFn = localKvFetch(storage, 'office-buddies-looks');
  const preset = PRESET_REF + PRESETS[0].id;
  assert.equal((await saveLook(ME_LOOK, { ref: preset }, { fetchFn })).ok, true);
  assert.deepEqual(JSON.parse(mem.get('office-buddies-looks')).looks, { [ME_LOOK]: preset });
});

// ── The owner, drawn ────────────────────────────────────────────────────────────────────────────

test('the owner is drawn at their desk: the plain little person until a look is set as theirs, then that look', () => {
  const r = new Renderer({ getContext: () => ({}), width: 0, height: 0, style: {} });
  r.setTheme(THEMES.light);
  const me = { kind: 'me', lookKey: ME_LOOK, seed: 1, status: 'running' };
  assert.equal(r.lookOf(me), OWNER_LOOK);
  assert.equal(r.customPose(me, 'sitFront', 'down', 0), null, 'nobody set: code-drawn');
  const frames = Array.from({ length: SLOT_COUNT }, () => null);
  const pic = { w: CHAR_W, h: CHAR_H, data: new Uint8ClampedArray(CHAR_W * CHAR_H * 4).fill(255) };
  for (const s of Object.values(STAND)) frames[s] = pic;
  r.setCustomLooks(new Map([[ME_LOOK, { rev: 'r1', frames, outlined: false }]]));
  assert.ok(r.customPose(me, 'stand', 'down', 0), 'in the look set as theirs');
  assert.deepEqual([OWNER_LOOK.style, OWNER_LOOK.accessory, OWNER_LOOK.badge], ['short', 'none', false]);
});

test('several who start waiting at once share one bubble over the longest wait ("3 个人在等你"); one alone says what they ask', async () => {
  const { App } = await import('../../src/app.js');
  const MIN = 60000;
  const app = new App({ mode: 'standalone' });
  const base = demo();
  app._noteChanges(base, NOW); // what everyone is doing now (no bubbles for the first look)
  app.primed = true;
  const running = [...base.entities.values()].filter((e) => (e.kind === 'task' || e.kind === 'session') && e.status !== 'awaiting' && !e.quiet).map((e) => e.id);
  assert.ok(running.length >= 5);
  const waitingFrom = new Map();
  const model = (set) => ({ ...base, entities: new Map([...base.entities].map(([id, e]) => [id, set.has(id) ? { ...e, status: 'awaiting', lastActivityAt: waitingFrom.get(id), interactions: [{ ref: null, kind: 'question', title: '要不要继续？' }] } : e])) });
  const waitBubbles = () => [...app.bubbles.entries()].filter(([, b]) => b.kind === 'awaiting');
  // Three at once: one bubble, over whoever has waited longest of them.
  running.slice(0, 3).forEach((id, i) => waitingFrom.set(id, NOW - (5 - i) * MIN));
  let now = NOW + 1000;
  app._noteChanges(model(new Set(running.slice(0, 3))), now);
  let up = waitBubbles();
  assert.equal(up.length, 1);
  assert.equal(up[0][0], running[0], 'over the longest wait');
  assert.equal(up[0][1].text, '3 个人在等你');
  waitingFrom.set(running[3], NOW);
  now += 2000;
  app._noteChanges(model(new Set(running.slice(0, 4))), now);
  up = waitBubbles();
  assert.equal(up.length, 1);
  assert.equal(up[0][1].text, '4 个人在等你');
  assert.deepEqual(new Set(up[0][1].group), new Set(running.slice(0, 4)));
  // Later, one alone: their own bubble, saying what they ask.
  for (const [id, b] of app.bubbles) if (b.kind === 'awaiting') app.bubbles.delete(id); // the 7 s are over
  waitingFrom.set(running[4], NOW + 20000);
  now += 20000;
  app._noteChanges(model(new Set(running.slice(0, 5))), now);
  up = waitBubbles();
  assert.equal(up.length, 1);
  assert.equal(up[0][0], running[4]);
  assert.ok(!/个人在等你/.test(up[0][1].text) && up[0][1].text.length > 0);
  app.lang = 'en';
  app.t = makeT('en');
  app.bubbles.clear();
  app.lastStatus.clear();
  app._noteChanges(base, now);
  app._noteChanges(model(new Set(running.slice(0, 2))), now + 1000);
  assert.equal(waitBubbles()[0][1].text, '2 waiting for you');
});

test('in a sidebar a row of buddies is right under the line: whoever has waited longest still has their name, on the free floor beside them', () => {
  drawOn(TestCanvas);
  const m = demo();
  const layout = buildLayout(m.teams, 18, new Map(), { style: 'classic', me: true, meet: true, corners: true });
  const office = new Office(layout, { now: NOW, seed: 7 });
  const line = ownerQueue(m);
  assert.ok(line.length >= 2);
  office.setQueue(line);
  office.sync(m.entities, NOW, m.teams);
  office.tick(NOW + 125);
  const r = new Renderer(new TestCanvas());
  r.setTheme(THEMES.light);
  r.setModel?.(m);
  r.setLayout(layout);
  r.resize(layout, 1, 1);
  r.draw({ reduced: false, office, model: m, tick: 3, now: NOW, bubbles: new Map(), hoverId: null, selectedId: null, t: makeT('zh-CN'), lang: 'zh', helpers: null });
  const [first] = line;
  const tag = r.tagRects.get(first);
  const own = r.hits.find((h) => h.id === first);
  assert.ok(tag && tag.x >= own.x + own.w / 2 && tag.y >= own.y && tag.y + tag.h <= (layout.me.queue[0].y + 1) * TILE + 1, 'right of them, in their row');
  assert.ok(r.hits.every((h) => h.id === first || tag.x >= h.x + h.w || tag.x + tag.w <= h.x || tag.y >= h.y + h.h || tag.y + tag.h <= h.y), 'over nobody');
});
