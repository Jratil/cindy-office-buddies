// The four corners (office/corners.js): what stands in one and who can use it, that nothing covers anything else or a face, what people do
// there (office/behavior.js), and how they look (office/cornerart.js, office/render.js). Where they stand: openplan.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildLayout } from '../../src/office/layout.js';
import { CORNER_W, CORNER_H, CORNER_NAMES, CORNER_PAD_TOP, placeCorner, acrossFrom, cornerSpot, cornersMark } from '../../src/office/corners.js';
import { Office, TILE, TICK_MS, sameSeats } from '../../src/office/behavior.js';
import { buildModel } from '../../src/office/model.js';
import { demoSnapshot } from '../../src/demo/demo.js';
import { TileGrid, TILE_FREE, TILE_GOAL_ONLY, TILE_BLOCKED, findPath, within } from '../../src/office/path.js';
import { ballAt, scoreAt, cornerPose, paintCornerMat, drawCornerMats, feetOf } from '../../src/office/cornerart.js';
import { paintFurniture, FLAT_TYPES } from '../../src/office/furniture.js';
import { paintLeisureIcon, paintCharacter, CHAR_W, CHAR_FOOT_Y } from '../../src/office/sprites.js';
import { Renderer, iconFor } from '../../src/office/render.js';
import { onlyThis } from '../../src/office/only.js';
import { THEMES, lookFor } from '../../src/office/palette.js';
import { hasString, makeT } from '../../src/shared/i18n.js';
import { TestCanvas, drawOn } from './stage.js';

const NOW = Date.parse('2026-07-08T10:00:00+08:00');
const ACTIVITIES = ['run', 'yoga', 'lift', 'water', 'pingpong', 'print', 'parcel'];
const model = buildModel(demoSnapshot(0, NOW), { now: NOW });
const plan = (width, opts = {}) => buildLayout(model.teams, width, new Map(), { style: 'classic', me: true, meet: true, corners: true, bowl: true, ...opts });
const present = () => new Map([...model.entities].filter(([, e]) => !e.quiet));
const tileOf = (a) => ({ x: Math.floor(a.x / TILE), y: Math.floor(a.y / TILE) });
const isCornerSpot = (id) => CORNER_NAMES.some((name) => String(id).startsWith(cornerSpot(name, '')));

// ── One corner ─────────────────────────────────────────────────────────────────────────────

/** A corner alone on a floor, one free tile around it; `half`: half a tile further to the left. */
function alone(name, half = false) {
  const grid = new TileGrid(CORNER_W + 2, CORNER_H + 2);
  const pieces = [];
  const spots = [];
  const block = (f) => {
    pieces.push(f);
    if (!f.walkable) for (let x = f.x; x < f.x + f.w; x++) assert.equal(grid.get(x, f.y), TILE_FREE, `${name}: ${f.type} on something else at ${x},${f.y}`);
    if (!f.walkable) grid.fillRect(f.x, f.y, f.w, f.h, f.seat ? TILE_GOAL_ONLY : TILE_BLOCKED);
  };
  return { corner: placeCorner({ grid, block, restSpots: spots, name, x: 1, y: 1, half }), grid, pieces, spots };
}
/** Every corner in both forms: [name, half]. */
const EACH = CORNER_NAMES.flatMap((name) => [[name, false], [name, true]]);

test('each is 7 × 5 tiles with all its things and places in it; its first row is for heads; every place is reached from outside, nobody walks across one', () => {
  const people = { gym: ['run', 'run', 'yoga', 'lift'], garden: ['water', 'chat', 'daydream'], tennis: ['pingpong', 'pingpong'], post: ['print', 'parcel'] };
  assert.deepEqual([...CORNER_NAMES], Object.keys(people));
  for (const [name, half] of EACH) {
    const { corner, grid, pieces, spots } = alone(name, half);
    assert.deepEqual([corner.name, corner.x, corner.y, corner.w, corner.h, corner.dx], [name, 1, 1, CORNER_W, CORNER_H, half ? -0.5 : undefined]);
    assert.deepEqual(spots.map((s) => [s.id, s.activity]), people[name].map((a, n) => [`rest:corner:${name}:${n}`, a]));
    for (const p of [...pieces, ...spots]) assert.ok(p.x > 0 && p.x + (p.w || 1) <= 1 + CORNER_W && p.y > corner.y && p.y < corner.y + CORNER_H, `${name}: ${p.type || p.id} in it, under its first row`);
    for (const f of pieces) assert.deepEqual([f.nook, f.h], [name, 1]);
    for (const s of spots) {
      assert.equal(grid.get(s.x, s.y), TILE_GOAL_ONLY, `${s.id}: nobody walks across it`);
      for (const [x, y] of [[0, 0], [CORNER_W + 1, 0], [0, CORNER_H + 1], [CORNER_W + 1, CORNER_H + 1]]) assert.ok(findPath(grid, x, y, s.x, s.y), `${s.id} from ${x},${y}`);
      const under = pieces.filter((f) => f.y === s.y && s.x >= f.x && s.x < f.x + f.w).map((f) => f.type);
      assert.deepEqual(under, s.activity === 'run' ? ['treadmill'] : s.sit ? ['gardenBench'] : [], `${s.id}: on nothing but what is walked or sat on`);
    }
    // What a place sets going is there, and is used from there.
    for (const f of pieces) if (f.user) assert.ok(spots.some((s) => s.id === f.user && Math.abs(s.x - f.x) <= f.w && Math.abs(s.y - f.y) <= 1), `${f.type}: ${f.user}`);
    // What stands on the floor stands on tiles nobody walks over, wherever it is drawn.
    for (const f of pieces) {
      const { x, w } = feetOf(f);
      const over = half ? 5 : 0; // px: whoever walks beside it is in the middle of their tile
      for (let t = Math.floor((x + over) / TILE); t * TILE < x + w - over; t++) assert.notEqual(grid.get(t, f.y), TILE_FREE, `${name} ${half}: ${f.type} stands on ${t},${f.y}, where people walk`);
    }
  }
  const gym = alone('gym');
  for (let x = gym.corner.yoga.x; x < gym.corner.yoga.x + gym.corner.yoga.w; x++) assert.equal(gym.grid.get(x, gym.corner.yoga.y), TILE_GOAL_ONLY, 'nobody walks over the yoga mat');
  const { corner, grid } = alone('garden');
  assert.ok(grid.isFree(corner.can.x + 1, corner.can.y) && grid.isFree(corner.can.x - 1, corner.can.y), 'the can is taken from beside it');
  assert.equal(grid.get(corner.can.x, corner.can.y), TILE_GOAL_ONLY);
});

drawOn(TestCanvas);
/** What a corner alone is drawn of, somebody in each of its places: [{ what, z, on (the pixels, y * 1000 + x), head (of a person) }]. */
function drawnOf(name, half, tick, th = THEMES.light) {
  const { pieces, spots } = alone(name, half);
  const pixels = (buf, x0, y0, rows = Infinity) => {
    const on = new Set();
    for (let y = 0; y < Math.min(buf.h, rows); y++) for (let x = 0; x < buf.w; x++) if (buf.alpha(x, y)) on.add((y0 + y) * 1000 + x0 + x);
    return on;
  };
  const r = new Renderer(new TestCanvas());
  r.setTheme(th);
  r.setLayout({ style: 'classic', zones: [], furniture: pieces, restSpots: spots });
  r.office = { yieldFor: () => null };
  return [
    ...pieces.map((f) => {
      const { buf, ox, oy } = paintFurniture(f, th);
      return { what: f.type, z: f.seat ? f.y * TILE + 4 : (f.y + 1) * TILE, on: pixels(buf, (f.x + (f.dx || 0)) * TILE + ox, f.y * TILE + oy) };
    }),
    ...spots.map((s, n) => {
      const a = { mode: 'activity', activity: s.activity, facing: s.facing, x: (s.x + 0.5) * TILE, y: (s.y + 0.5) * TILE, entity: { status: 'idle' }, target: { ...s, kind: 'rest', spotId: s.id } };
      const { pose, facing, frame } = r.poseOf(a, tick);
      const pos = r.actorPos(a);
      const buf = paintCharacter(lookFor(n * 37 + 5, 'task'), pose.startsWith('sitSofa') ? 'sitSofa' : pose, facing, frame, { theme: th });
      const [x, y] = [pos.x - CHAR_W / 2, pos.y + 10 - CHAR_FOOT_Y];
      return { what: s.id, does: s.activity, z: pos.z, person: true, on: pixels(buf, x, y), head: pixels(buf, x, y, pose === 'lotus' ? 22 : 18), top: y + buf.bounds().y, x: pos.x };
    }),
  ];
}

test('nothing in a corner is drawn over anything else, nobody over more than the thing they use, and nothing over a face, not even the sign over a head', () => {
  const uses = { run: 'treadmill', chat: 'gardenBench', daydream: 'gardenBench', parcel: 'packTable' };
  const overlap = (p, q) => [...p].filter((i) => q.has(i)).length;
  for (const [name, half] of EACH) for (const tick of [0, 2, 5, 9, 30, 120]) {
    const all = drawnOf(name, half, tick);
    const pieces = all.filter((d) => !d.person);
    const people = all.filter((d) => d.person);
    pieces.forEach((p, i) => pieces.slice(i + 1).forEach((q) => assert.equal(overlap(p.on, q.on), 0, `${name}: ${p.what} and ${q.what}`)));
    for (const p of people) {
      for (const q of all) {
        if (q === p) continue;
        if (q.what !== uses[p.does]) assert.equal(overlap(p.on, q.on), 0, `${name}: ${p.what} and ${q.what}`);
        else if (q.z > p.z) assert.equal(overlap(p.head, q.on), 0, `${name}: ${q.what} over the head of ${p.what}`);
      }
      // The sign over a head: 16 px wide, up to 16 high, a pixel above the hair.
      for (const q of people) if (q !== p) assert.ok(![...q.head].some((i) => Math.abs((i % 1000) - p.x + 0.5) < 9 && Math.floor(i / 1000) >= p.top - 17 && Math.floor(i / 1000) < p.top), `${name}: the sign of ${p.what} over the head of ${q.what}`);
    }
  }
});

test('all of it is on its mat: the feet of things and people clear of its edge, the heads at the back over it, and a little floor between two things side by side', () => {
  for (const [name, half] of EACH) {
    const { corner, pieces } = alone(name, half);
    const across = (d) => [Math.min(...[...d.on].map((i) => i % 1000)), Math.max(...[...d.on].map((i) => i % 1000))];
    const back = drawnOf(name, half, 5).slice(0, pieces.length).filter((_, i) => pieces[i].y === corner.y + 1).map(across).sort((p, q) => p[0] - q[0]);
    back.slice(1).forEach(([from], i) => assert.ok(from - back[i][1] >= 4, `${name}: ${from - back[i][1] - 1} px between two at the back`));
    const left = (corner.x + (corner.dx || 0)) * TILE;
    const [x0, x1] = [left + 2, left + CORNER_W * TILE - 2];
    const [y0, y1] = [(corner.y + CORNER_PAD_TOP) * TILE, (corner.y + CORNER_H) * TILE + 4];
    for (const f of pieces) {
      const { x, y, w } = feetOf(f);
      assert.ok(x >= x0 + 4 && x + w <= x1 - 4 && y > y0 && y <= y1 - 4, `${name}: ${f.type} stands ${x - x0} from the left, ${x1 - x - w} from the right, ${y1 - y} from the bottom`);
    }
    for (const p of drawnOf(name, half, 5).filter((d) => d.person)) for (const i of p.on) assert.ok(i % 1000 >= x0 && i % 1000 < x1 && Math.floor(i / 1000) < y1, `${name}: ${p.what} on the mat`);
  }
});

test('half a tile further to the left it is the same corner to the eye, and nobody has further to go from the middle of their tile to their place', () => {
  const far = (d) => Math.max(...d.map(Math.abs));
  for (const name of CORNER_NAMES) {
    const [there, here] = [false, true].map((half) => ({ ...alone(name, half), drawn: drawnOf(name, half, 5) }));
    const at = (d) => Math.min(...[...d.on].map((i) => i % 1000));
    assert.deepEqual(here.drawn.map((d) => [d.what, at(d)]), there.drawn.map((d) => [d.what, at(d) - TILE / 2]), name);
    assert.deepEqual(here.drawn.map((d) => d.z), there.drawn.map((d) => d.z), `${name}: as far in front`);
    const [steps, were] = [here, there].map(({ spots, drawn }) => drawn.filter((d) => d.person).map((d, n) => d.x - (spots[n].x + 0.5) * TILE));
    assert.ok(far(steps) <= Math.max(far(were), TILE / 2), `${name}: ${steps}, were ${were}`);
  }
});

test('in an office a corner is drawn as a whole half a tile to the left: its mat, all that stands on it and whoever is there', () => {
  /** Where things are drawn in an office `width` tiles wide, from the left of each corner's tiles: { name: { mat, the pieces, the people } }. */
  const drawn = (width) => {
    const L = plan(width);
    const r = new Renderer(new TestCanvas());
    r.setTheme(THEMES.light);
    r.setLayout(L);
    r.office = { yieldFor: () => null };
    const mats = [];
    drawCornerMats({ drawImage: (_, x) => mats.push(x), fillRect() {} }, L.corners, [], THEMES.light);
    const at = [];
    r.drawFurnitureAt = (f, dx) => { at.push([`${f.type} ${f.variant}`, f.x * TILE + dx]); return null; };
    return Object.fromEntries(L.corners.map((c) => {
      const mat = mats.shift();
      const yoga = c.yoga ? [mats.shift()] : [];
      at.length = 0;
      for (const f of L.furniture) if (f.nook === c.name) r.drawFurniture(f, null, { watering: { canOut: false } }, 0);
      const people = L.restSpots.filter((s) => s.id.startsWith(cornerSpot(c.name, ''))).map((s) => r.actorPos({ mode: 'activity', activity: s.activity, facing: s.facing, x: (s.x + 0.5) * TILE, y: (s.y + 0.5) * TILE, target: { ...s, kind: 'rest', spotId: s.id } }).x);
      return [c.name, { dx: c.dx, all: [mat, ...yoga, ...at.map(([, x]) => x), ...people].map((x) => x - c.x * TILE), what: at.map(([w]) => w.split(' ')[0]) }];
    }));
  };
  const seen = new Set();
  const were = {};
  for (const width of [18, 20, 24, 30, 40, 48, 60]) {
    for (const [name, { dx, all, what }] of Object.entries(drawn(width))) {
      const is = JSON.stringify([what, all.map((x) => x - (dx || 0) * TILE)]);
      assert.equal(is, (were[name] ||= is), `${name} at width ${width}`);
      seen.add(`${name} ${dx || 0}`);
    }
  }
  assert.ok([...seen].filter((s) => s.endsWith('-0.5')).length >= 3 && [...seen].filter((s) => s.endsWith(' 0')).length >= 2, [...seen].join());
});

// ── In the office ───────────────────────────────────────────────────────────────────────────

test('all four are in every open office, at any width and height, at the same places however tall the window; none in the rooms style, nor unasked', () => {
  for (const width of [16, 18, 22, 26, 34, 44, 60, 90]) {
    const L = plan(width);
    assert.deepEqual(L.corners.map((c) => c.name).sort(), [...CORNER_NAMES].sort(), `width ${width}`);
    assert.equal(new Set(L.restSpots.map((s) => s.id)).size, L.restSpots.length, 'every id once');
    const spots = L.restSpots.filter((s) => isCornerSpot(s.id));
    assert.equal(spots.length, 11);
    for (const s of spots) {
      assert.ok(L.corners.some((c) => s.id.startsWith(cornerSpot(c.name, '')) && within(c, s.x, s.y)), s.id);
      assert.ok(findPath(L.grid, L.entrance.x, L.entrance.y, s.x, s.y), `${s.id} is reached at width ${width}`);
    }
    for (const p of L.wanderPoints) assert.ok(!L.corners.some((c) => within(c, p.x, p.y)), 'nobody is sent to stand about in one');
    for (const f of L.furniture) if (!f.nook) assert.ok(!L.corners.some((c) => within(c, f.x, f.y)), `width ${width}: a ${f.type} on a mat`);
    for (const more of [4, 9, 40]) {
      const tall = plan(width, { minHeight: L.h + more });
      assert.deepEqual([tall.corners, tall.restSpots.filter((s) => isCornerSpot(s.id))], [L.corners, spots], `width ${width}, ${more} rows more`);
      assert.ok(sameSeats(L, tall));
    }
  }
  assert.equal(plan(44, { style: 'rooms' }).corners.length + plan(44, { corners: false }).corners.length, 0);
});

test('with a corner elsewhere it is another floor plan: another signature, other seats', () => {
  const [a, b] = [plan(44), plan(44)];
  assert.equal(a.signature, b.signature);
  assert.ok(a.signature.includes(cornersMark(a.corners)));
  assert.notEqual(plan(44, { corners: false }).signature, a.signature);
  const moved = a.corners.map((c) => (c.name === 'post' ? { ...c, x: c.x + 1 } : c));
  assert.notEqual(cornersMark(moved), cornersMark(a.corners));
  assert.notEqual(cornersMark(a.corners.map((c) => (c.name === 'post' ? { ...c, y: c.y + 1 } : c))), cornersMark(a.corners));
  assert.ok(sameSeats(a, b));
  assert.ok(!sameSeats(a, { ...b, restSpots: b.restSpots.map((s) => (s.id === cornerSpot('post', 0) ? { ...s, x: s.x + 1 } : s)) }), 'whoever is there would have to get up');
});

/** The demo office, settled. */
function setup(width = 60) {
  const layout = plan(width);
  const office = new Office(layout, { now: NOW, seed: 7 });
  office.sync(present(), NOW);
  office.tick(NOW + 10000);
  return { layout, office, now: NOW + 10000 };
}
/** Someone on a break put at a place at once. */
function put(office, id, a = [...office.actors.values()].find((x) => x.mode === 'activity' && !isCornerSpot(x.spot))) {
  const s = office.layout.restSpots.find((r) => r.id === id);
  office._release(a);
  office.spotOwner.set(id, a.id);
  Object.assign(a, { spot: id, target: { kind: 'rest', x: s.x, y: s.y, facing: s.facing, activity: s.activity, spotId: s.id, sit: Boolean(s.sit) } });
  office._place(a, s.x, s.y);
  office._arrive(a);
  return a;
}
/** Nobody at the corners: whoever is there takes a break somewhere else. */
function clear(office) {
  for (const a of office.actors.values()) if (isCornerSpot(a.spot)) put(office, office.layout.restSpots.find((s) => !isCornerSpot(s.id) && !office.spotOwner.has(s.id)).id, a);
}

test('people take a break there as in the lounge', () => {
  const { office } = setup();
  let now = NOW + 10000;
  const seen = new Set();
  for (let i = 0; i < 8 * 60 * 40; i++) {
    now += TICK_MS;
    office.tick(now);
    for (const a of office.actors.values()) {
      if (a.mode !== 'activity' || !isCornerSpot(a.spot)) continue;
      seen.add(a.activity);
      assert.equal(a.entity.status === 'running' || a.entity.status === 'awaiting', false, 'only whoever is free');
      assert.deepEqual(iconFor(a, now), a.entity.status === 'done' && a.entity.unread ? { kind: 'done' } : { kind: 'leisure', phase: a.activity }, 'a status sign goes before it');
    }
  }
  assert.ok(ACTIVITIES.filter((x) => seen.has(x)).length >= 5, [...seen].join(', '));
});

test('a whole new floor plan: whoever was at a corner keeps their place, wherever that is now', () => {
  const { office } = setup();
  const a = put(office, cornerSpot('gym', 2));
  office.setLayout(plan(44));
  let now = NOW + 10000;
  for (let i = 0; i < 400 && a.mode !== 'activity'; i++) office.tick((now += TICK_MS));
  assert.equal(a.spot, cornerSpot('gym', 2));
  const s = office.layout.restSpots.find((r) => r.id === a.spot);
  assert.deepEqual(tileOf(a), { x: s.x, y: s.y });
});

// ── Table tennis ────────────────────────────────────────────────────────────────────────────

test('table tennis: whoever looks for a place joins somebody waiting there with a bat, every other time; else it is a place like the others', () => {
  const free = [{ id: 'rest:main:0:0', activity: 'coffee' }, { id: cornerSpot('tennis', 1), activity: 'pingpong' }];
  assert.equal(acrossFrom(free, new Map([[cornerSpot('tennis', 0), 'a']])), free[1]);
  assert.equal(acrossFrom(free, new Map()), null, 'nobody there');
  assert.equal(acrossFrom(free.slice(0, 1), new Map([[cornerSpot('tennis', 0), 'a'], [cornerSpot('tennis', 1), 'b']])), null, 'two there');
  const { office } = setup();
  office.spotOwner.clear();
  office.spotOwner.set(cornerSpot('tennis', 0), 'somebody');
  let joined = 0;
  for (let i = 0; i < 200; i++) {
    const a = { id: 'x' + i, rng: Math.random, spot: null };
    const t = office._restTarget(a);
    joined += t.spotId === cornerSpot('tennis', 1);
    office._release(a);
  }
  assert.ok(joined > 60 && joined < 150, `${joined} of 200`);
});

test('the ball: from bat to bat over the net, down once on the other half; the score goes up a point at a time', () => {
  const xs = [];
  for (let t = 0; t < 16; t++) {
    const { x, h } = ballAt(t);
    xs.push(x);
    assert.ok(x >= 0 && x <= 1 && h >= 0 && h < 20, `${t}: ${x} ${h}`);
    if (x === 0.5) assert.ok(h > 7, 'over the net');
  }
  assert.deepEqual([xs[0], xs[8], ballAt(16).x], [0, 1, 0], 'there and back in two seconds');
  assert.ok(Math.min(...Array.from({ length: 8 }, (_, t) => ballAt(t).h)) < 3, 'it bounces');
  let last = [0, 0];
  for (let t = 0; t < 48 * 20; t++) {
    const now = scoreAt(t);
    const up = now[0] - last[0] + (now[1] - last[1]);
    assert.ok(up === 0 || up === 1, `${last} → ${now}`);
    assert.ok(now[0] <= 11 && now[1] <= 11);
    last = now;
  }
});

// ── How it looks ────────────────────────────────────────────────────────────────────────────

test('what people do there: a pose, a sign over the head and words in both languages for each', () => {
  const L = plan(60);
  const guitar = Buffer.from(paintLeisureIcon('guitar', THEMES.light).data).toString('base64');
  const seen = new Set(L.restSpots.filter((s) => isCornerSpot(s.id)).map((s) => s.activity));
  for (const a of ACTIVITIES) assert.ok(seen.has(a), a);
  for (const a of seen) {
    for (const lang of ['zh-CN', 'en']) assert.ok(hasString(lang, 'activity_' + a), `${lang} ${a}`);
    assert.notEqual(Buffer.from(paintLeisureIcon(a, THEMES.light).data).toString('base64'), guitar, `${a} has a sign`);
    if (ACTIVITIES.includes(a)) assert.ok(cornerPose(a, 'left', 5).pose, a);
    else assert.equal(cornerPose(a, 'left', 5), null, `${a}: the lounge's pose`);
  }
  // Between the garden's beds they water one, then the other; a plant at a desk is always on the same side.
  const sides = (place) => new Set(Array.from({ length: 400 }, (_, t) => cornerPose('water', 'right', t, place).facing));
  assert.deepEqual([[...sides(cornerSpot('garden', 0))], [...sides('chore')], cornerPose('water', 'right', 0, cornerSpot('garden', 0)).facing], [['right', 'left'], ['right'], 'right']);
  assert.deepEqual([0, 1, 2, 3].map((t) => cornerPose('run', 'left', t)), [0, 1, 2, 3].map((frame) => ({ pose: 'walk', facing: 'left', frame })), 'a runner walks on the spot');
});

test('every piece is painted in both themes, in the corner it stands in', () => {
  const L = plan(60);
  const pieces = L.furniture.filter((f) => f.nook);
  assert.ok(pieces.length >= 15);
  for (const name of ['light', 'dark']) {
    const th = THEMES[name];
    for (const f of pieces) {
      assert.ok(!FLAT_TYPES.has(f.type));
      const p = paintFurniture(f, th);
      assert.ok(p && p.buf, `${f.type} has a picture`);
      const b = p.buf.bounds();
      assert.ok(b.h > 8 && b.y + b.h + p.oy <= TILE + 9, `${name} ${f.type}: on the floor`);
      const c = L.corners.find((q) => q.name === f.nook);
      if (c) assert.ok(f.x * TILE + b.x + p.ox >= c.x * TILE && f.x * TILE + b.x + b.w + p.ox <= (c.x + c.w) * TILE, `${name} ${f.type}`);
    }
    for (const c of L.corners) {
      const mat = paintCornerMat(c.name, c.w * TILE - 4, 112, th);
      assert.ok(mat.data.filter((v, i) => i % 4 === 3 && v).length > mat.w * mat.h * 0.98, `${name} ${c.name}: a mat`);
    }
  }
});

/** Everything drawn on the office's canvas in one frame, as short strings. */
function frame(r, office, tick, extra = {}) {
  const ops = [];
  r.canvas.called = (op, args, now) => {
    if (op === 'fillRect') ops.push(`${now.fillStyle} ${args.join()}`);
    else if (op === 'drawImage') ops.push(`image ${args.slice(1).join()}`);
  };
  r.draw({ reduced: false, office, model, tick, now: NOW + 20000, bubbles: new Map(), t: makeT('zh-CN'), lang: 'zh', board: null, ...extra });
  r.canvas.called = () => {};
  return ops;
}
function renderer(layout, theme = 'light') {
  const r = new Renderer(new TestCanvas());
  r.setTheme(THEMES[theme]);
  r.setLayout(layout);
  r.resize(layout, 1, 1);
  return r;
}

test('drawn: the belt and the ball move while they are used, two at the table for the ball; nothing of it with reduced motion', () => {
  const { office, layout } = setup();
  clear(office);
  const r = renderer(layout);
  const table = layout.furniture.find((f) => f.type === 'tennisTable');
  const over = (list, f, c) => list.filter((op) => op.startsWith(c + ' ')).filter((op) => {
    const [x, y] = op.slice(c.length + 1).split(',').map(Number);
    return x >= f.x * TILE - 8 && x < (f.x + f.w) * TILE + 8 && y >= (f.y - 2) * TILE && y < (f.y + 1) * TILE;
  });
  frame(r, office, 3);
  const mill = layout.furniture.find((f) => f.type === 'treadmill');
  const belt = '#5a5f6b';
  assert.deepEqual(over(frame(r, office, 3), mill, belt), [], 'the belt stands while nobody is on it');
  put(office, cornerSpot('gym', 0));
  const [t1, t2] = [3, 4].map((t) => over(frame(r, office, t), mill, belt).join('; '));
  assert.ok(t1 && t2 && t1 !== t2, 'it runs');
  const ball = (list) => over(list, table, '#ffffff').filter((op) => op.endsWith(',2,2'));
  put(office, cornerSpot('tennis', 0));
  assert.equal(ball(frame(r, office, 3)).length, 0, 'one alone waits');
  put(office, cornerSpot('tennis', 1));
  const [b1, b2] = [3, 5].map((t) => ball(frame(r, office, t)).join());
  assert.ok(b1 && b2 && b1 !== b2, `the ball goes: ${b1} → ${b2}`);
  // The first of these may paint sprites that are put on a sheet before the next one.
  const still = [2, 3, 4, 9, 30].map((t) => frame(r, office, t, { reduced: true }).join('\n')).slice(1);
  assert.equal(new Set(still).size, 1, 'reduced motion: every frame the same');
  assert.notEqual(frame(r, office, 30).join('\n'), still[0]);
});

test('the garden\'s bench is drawn behind whoever sits on it', () => {
  const { office, layout } = setup();
  const seats = layout.restSpots.filter((s) => s.id.startsWith('rest:corner:garden:') && s.sit);
  const [a, b] = seats.map((s) => put(office, s.id));
  const r = renderer(layout);
  const order = [];
  for (const [name, key] of [['drawActor', (x) => x.id], ['drawFurniture', (f) => f.type]]) {
    const own = r[name].bind(r);
    r[name] = (...args) => (order.push(key(...args)), own(...args));
  }
  frame(r, office, 3);
  const [bench, them] = [order.indexOf('gardenBench'), order.indexOf(a.id)];
  assert.ok(bench >= 0 && bench < them, `${bench} ${them}`);
  // Side by side on it: both within its width, their feet where it stands.
  const f = layout.furniture.find((q) => q.type === 'gardenBench');
  const { buf, ox, oy } = paintFurniture(f, THEMES.light);
  const [x0, y1] = [f.x * TILE + ox, f.y * TILE + oy + buf.h];
  const [p, q] = [a, b].map((who) => r.actorPos(who));
  assert.deepEqual([q.x - p.x, p.y === q.y], [CHAR_W, true]);
  assert.ok(p.x - 9 >= x0 && q.x + 9 <= x0 + buf.w, `${p.x} and ${q.x} on ${x0} to ${x0 + buf.w}`);
  assert.ok(Math.abs(p.y + 12 - y1) <= 1, `feet at ${p.y + 12}, the bench's at ${y1}`);
});

test('one project looked at alone: the corners and the robot stay as they are; whoever else is there fades with all they hold, and has no sign over the head', () => {
  const { office, layout, now } = setup();
  const what = { kind: 'area', id: model.teams.find((t) => t.kind === 'project').id };
  const only = onlyThis(what, model, null, now);
  const idle = [...office.actors.values()].filter((a) => a.mode === 'activity' && a.entity.status !== 'error');
  const others = idle.filter((a) => !only.ids.has(a.id)).slice(0, 3);
  assert.equal(others.length, 3);
  // Each with something in their hands: a dumbbell, a bat, the can.
  const places = [cornerSpot('gym', 3), cornerSpot('tennis', 0), cornerSpot('garden', 0)];
  clear(office);
  others.forEach((a, i) => put(office, places[i], a));
  assert.deepEqual(others.map((a) => a.activity), ['lift', 'pingpong', 'water']);
  const seen = (extra) => {
    const r = renderer(layout);
    const strong = new Map();
    let who = null;
    for (const [name, key] of [['drawActor', (a) => a.id], ['drawFurniture', (f) => f]]) {
      const own = r[name].bind(r);
      r[name] = (...args) => {
        who = key(...args);
        own(...args);
        who = null;
      };
    }
    r.canvas.called = (op, args, set) => {
      if (op === 'drawImage' && who) strong.set(who, [...(strong.get(who) || []), set.globalAlpha ?? 1]);
      else if (op === 'drawImage' && r.robotRect === null && args[5] === Math.round(office.robot.x) - 10 && args[6] === Math.round(office.robot.y) - 3) strong.set('robot', [set.globalAlpha ?? 1]);
    };
    r.draw({ reduced: false, office, model, tick: 3, now, bubbles: new Map(), t: makeT('zh-CN'), lang: 'zh', board: null, ...extra });
    return strong;
  };
  const [plain, alone] = [seen({}), seen({ only })];
  for (const a of others) {
    assert.ok(plain.get(a.id).length >= 2 && plain.get(a.id).every((v) => v === 1), `${a.activity}: them and what they hold`);
    assert.deepEqual(alone.get(a.id), plain.get(a.id).map(() => 0.33), a.activity);
    assert.equal(a.iconRect, null, `${a.activity}: no sign`);
  }
  const pieces = layout.furniture.filter((f) => f.nook && plain.has(f));
  assert.ok(pieces.length > 10 && pieces.every((f) => alone.get(f).every((v) => v === 1)));
  assert.deepEqual([plain.get('robot'), alone.get('robot')], [[1], [1]]);
});

test('December: lights in the garden\'s tree', () => {
  const { office, layout } = setup();
  const r = renderer(layout);
  const tree = layout.furniture.find((f) => f.type === 'gardenTree');
  const lights = (extra) => frame(r, office, 3, extra).filter((op) => /^#e8574f .*,2,2$/.test(op)).map((op) => op.split(' ')[1].split(',').map(Number)).filter(([x, y]) => x >= tree.x * TILE && x < (tree.x + 2) * TILE + 8 && y < (tree.y + 1) * TILE);
  assert.equal(lights({}).length, 0);
  assert.ok(lights({ xmas: true }).length >= 2);
});

test('the mats go into the background, painted once, and the pieces a few times each', () => {
  const { office, layout } = setup();
  const r = renderer(layout);
  let painted = 0;
  const real = r.renderBackground.bind(r);
  r.renderBackground = (x) => (painted++, real(x));
  for (let t = 0; t < 5; t++) frame(r, office, t);
  assert.equal(painted, 1);
  const kept = r.cache.map.size;
  for (let t = 5; t < 400; t++) frame(r, office, t);
  assert.ok(r.cache.map.size - kept < 60, 'and their pieces a few times each, then kept');
});
