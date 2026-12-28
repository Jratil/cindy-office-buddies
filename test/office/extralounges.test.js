// More lounges on the floor that is over in a window taller than the office (office/lounge.js extraLounges): where they stand, who uses them
// and keeps their place while the window changes its height (office/behavior.js extendFloor), and the page (app.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildLayout } from '../../src/office/layout.js';
import { EXTRA_ROWS, LOUNGE_H_OPEN, extraLounges, isExtraSpot } from '../../src/office/lounge.js';
import { Office, TILE, TICK_MS, sameSeats } from '../../src/office/behavior.js';
import { buildModel } from '../../src/office/model.js';
import { demoSnapshot } from '../../src/demo/demo.js';
import { dropTarget } from '../../src/office/arrange.js';
import { TILE_FREE, TILE_BLOCKED, findPath, within } from '../../src/office/path.js';
import { THEMES } from '../../src/office/palette.js';
import { makeT } from '../../src/shared/i18n.js';
import { App } from '../../src/app.js';
import { openPage, stubRenderer } from '../helpers/minidom.js';

const NOW = Date.parse('2026-07-08T10:00:00+08:00');
const model = buildModel(demoSnapshot(0, NOW), { now: NOW });
const OPTS = { style: 'classic', me: true, meet: true, corners: true, bowl: true };
/** The demo office, `more` rows taller than what is in it. */
const plan = (width, more = 0, opts = {}) => {
  const mem = new Map();
  const base = buildLayout(model.teams, width, mem, { ...OPTS, ...opts });
  return more ? buildLayout(model.teams, width, mem, { ...OPTS, ...opts, minHeight: base.h + more }) : base;
};
const own = (L) => L.lounges.filter((z) => !z.extra);
const extras = (L) => L.lounges.filter((z) => z.extra);
const names = (L) => extras(L).map((z) => z.theme).join();
const mark = (L) => (/\|extra:[^|]*/.exec(L.signature) || [''])[0];
const tileOf = (a) => ({ x: Math.floor(a.x / TILE), y: Math.floor(a.y / TILE) });

// ── On the floor plan ─────────────────────────────────────────────────────────────────────

test('the games corner and the tea room, each where the office has none yet, on the floor that is over: a band for nine rows, side by side where they fit', () => {
  let bands = 0;
  for (const width of [16, 18, 22, 26, 32, 34, 44, 52, 60, 76, 100]) {
    const base = plan(width);
    assert.deepEqual([extras(base).length, base.extrasH, mark(base)], [0, base.h, ''], `${width}: a building as tall as what is in it has none`);
    const wanted = ['games', 'tea'].filter((t) => !base.lounges.some((z) => z.theme === t));
    const inner = base.w >= 26 ? base.w - 4 : base.w - 2; // a corridor along the side walls from 26 tiles on
    const across = Math.min(wanted.length, inner >= 30 ? 2 : 1);
    for (const more of [3, EXTRA_ROWS - 1, EXTRA_ROWS, 13, 2 * EXTRA_ROWS - 1, 2 * EXTRA_ROWS, 30, 60]) {
      const L = plan(width, more);
      const what = `width ${width}, ${more} rows over`;
      assert.equal(names(L), wanted.slice(0, across * Math.floor(more / EXTRA_ROWS)).join(), what);
      const rows = [...Map.groupBy(extras(L), (z) => z.y)];
      let before = base.h - 3; // the last row that is free anyway
      for (const [y, band] of rows) {
        bands++;
        assert.equal(band.length, across, what);
        for (const z of band) assert.ok(z.w % 2 === 0 && z.w >= 14 && z.w <= 20 && z.h === LOUNGE_H_OPEN, `${what}: ${z.w} × ${z.h}`);
        assert.equal(band[0].x + band.at(-1).x + band.at(-1).w, L.w, `${what}: in the middle`);
        if (band[1]) assert.ok(band[1].x - band[0].x - band[0].w >= 2, `${what}: floor between them`);
        assert.ok(y > before, `${what}: under what is above`);
        before = y + LOUNGE_H_OPEN;
        for (const row of [y - 1, before]) for (let x = 2; x < L.w - 2; x++) assert.equal(L.grid.get(x, row), TILE_FREE, `${what}: a free row above and below (${x},${row})`);
        assert.ok(before < L.h - 3, `${what}: clear of the entrance`);
      }
      // Nothing else moves for them.
      assert.ok(sameSeats(base, L), what);
      assert.deepEqual(L.zones.filter((z) => !z.extra).map((z) => [z.kind, z.x, z.y, z.w, z.h]), base.zones.map((z) => [z.kind, z.x, z.y, z.w, z.h]), what);
      assert.deepEqual([L.corners, L.catHome, L.catBowl, L.robotDock], [base.corners, base.catHome, base.catBowl, base.robotDock], what);
      assert.equal(extras(plan(width, more, { style: 'rooms' })).length, 0, `${what}: not in the rooms style`);
    }
  }
  assert.ok(bands > 40, `${bands} bands looked at`);
});

test('rows over in a very tall window go above, between and below them, a few at a time: a little more height moves none', () => {
  const ys = (rows) => extraLounges(16, rows, []).map((z) => z.y);
  assert.deepEqual([ys(EXTRA_ROWS - 1), ys(EXTRA_ROWS), ys(2 * EXTRA_ROWS - 1)], [[], [0], [0]]);
  assert.deepEqual([ys(18), ys(29), ys(30), ys(41), ys(42)], [[0, 9], [0, 9], [4, 17], [4, 17], [8, 25]]);
  for (let rows = 0; rows < 90; rows++) for (const [inner, have] of [[14, []], [30, []], [48, ['mixed']], [90, ['main', 'games']], [90, ['main', 'games', 'tea']]]) {
    const list = extraLounges(inner, rows, have);
    assert.ok(list.every((z) => !have.includes(z.theme) && z.x >= 0 && z.x + z.w <= inner && z.y >= 0 && z.y + z.h + 1 <= rows), `${rows} rows, ${inner} wide`);
  }
});

test('their places: ids of their own, all reached from the front door; the cat has nothing there, nobody is sent to stand about in them, the plants along the walls keep off', () => {
  for (const [width, more] of [[18, 9], [18, 40], [26, 30], [44, 9], [60, 30], [100, 20]]) {
    const L = plan(width, more);
    const what = `width ${width}, ${more} rows over`;
    assert.equal(new Set(L.restSpots.map((s) => s.id)).size, L.restSpots.length, `${what}: every id once`);
    for (const z of extras(L)) {
      const spots = L.restSpots.filter((s) => within(z, s.x, s.y));
      assert.ok(spots.length >= 5, `${what}: ${spots.length} places in the ${z.theme}`);
      for (const s of spots) {
        assert.ok(s.id.startsWith(`rest:extra:${z.theme}:`) && isExtraSpot(s.id), s.id);
        assert.ok(findPath(L.grid, L.entrance.x, L.entrance.y, s.x, s.y), `${what}: ${s.id} is reached`);
      }
      for (const p of L.wanderPoints) assert.ok(!within(z, p.x, p.y), what);
      assert.ok(!within(z, L.catHome.x, L.catHome.y) && !L.furniture.some((f) => ['catBed', 'summaryBoard', 'robotDock'].includes(f.type) && within(z, f.x, f.y)), what);
    }
    for (const s of L.restSpots) if (isExtraSpot(s.id)) assert.ok(extras(L).some((z) => within(z, s.x, s.y)), s.id);
    for (let y = L.baseH - 1; y <= L.h - 5; y += 5) for (const x of [1, L.w - 2]) {
      const there = L.furniture.some((f) => f.type === 'plantTall' && !f.lounge && f.x === x && f.y === y);
      assert.equal(there, !extras(L).some((z) => within(z, x, y)), `${what}: a plant at ${x},${y}`);
    }
    const planters = L.furniture.filter((f) => f.type === 'planterDivider' && f.y >= L.baseH - 2);
    const beside = extras(L).length > 1 && extras(L)[0].y === extras(L)[1].y;
    assert.equal(planters.length, beside ? 1 : 0, `${what}: a planter between two side by side`);
    assert.equal(L.furniture.filter((f) => f.type === 'loungeRug').length, L.lounges.length, `${what}: a rug each`);
  }
});

test('the signature: one that comes or goes is another mark, another height with the same ones is not; the least height with them', () => {
  const [plain, one, same, two] = [0, 9, 13, 18].map((more) => plan(18, more));
  assert.equal(mark(plain), '');
  assert.match(mark(one), /^\|extra:games\d+$/);
  assert.equal(mark(same), mark(one));
  assert.match(mark(two), /^\|extra:games\d+,tea\d+$/);
  assert.notEqual(one.signature, same.signature, 'the height is still in it');
  assert.deepEqual([same.restSpots, extras(same)], [one.restSpots, extras(one)]);
  for (const width of [18, 26, 44, 60]) for (const more of [9, 12, 18, 20, 27, 35, 44, 60]) {
    const L = plan(width, more);
    assert.ok(extras(L).length, `width ${width}`);
    const least = plan(width, L.extrasH - L.baseH);
    assert.ok(least.h === L.extrasH && least.h <= L.h, `${width} +${more}`);
    assert.deepEqual(extras(least), extras(L), `${width} +${more}: the same ones in the same places`);
    assert.notDeepEqual(extras(plan(width, L.extrasH - L.baseH - 1)), extras(L), `${width} +${more}: and no lower`);
  }
});

test('a project dragged between two rows of desks is not refused because there is a lounge further down', () => {
  const L = plan(30, 30);
  const [main, under] = [own(L)[0], extras(L)[0]];
  const projects = L.zones.filter((z) => z.kind === 'team').sort((p, q) => p.y - q.y || p.x - q.x);
  const key = projects[0].key;
  let looked = 0;
  for (let y = projects[0].y; y < under.y; y++) for (let x = 1; x < L.w - 1; x++) {
    if (L.zones.some((z) => within(z, x, y))) continue;
    looked++;
    assert.ok(!dropTarget(L.zones, x, y, key)?.blocked, `${x},${y}`);
  }
  assert.ok(looked > 50 && main.y < projects[0].y);
  assert.deepEqual(dropTarget(L.zones, main.x + 1, main.y + 3, key), { blocked: true, tier: 'lounge' }, 'on the lounge it is');
});

// ── Who is there while the window changes its height ────────────────────────────────────────

/** The demo office, `more` rows taller than what is in it, settled. */
function setup(more, width = 44) {
  const layout = plan(width, more);
  const office = new Office(layout, { now: NOW, seed: 7 });
  office.sync(new Map([...model.entities].filter(([, e]) => !e.quiet)), NOW);
  office.tick(NOW + 10000);
  return { layout, office, now: NOW + 10000 };
}
const spotIn = (L, theme, find = () => true) => L.restSpots.find((s) => s.id.startsWith(`rest:extra:${theme}:`) && find(s));
/** Someone on a break put at a place at once. */
function put(office, s, a = [...office.actors.values()].find((x) => x.mode === 'activity' && !isExtraSpot(x.spot))) {
  office._release(a);
  office.spotOwner.set(s.id, a.id);
  Object.assign(a, { spot: s.id, target: { kind: 'rest', x: s.x, y: s.y, facing: s.facing, activity: s.activity, spotId: s.id, sit: Boolean(s.sit) } });
  office._place(a, s.x, s.y);
  office._arrive(a);
  return a;
}
const stateOf = (office) => new Map([...office.actors.values()].map((a) => [a.id, { x: a.x, y: a.y, mode: a.mode, spot: a.spot, target: a.target }]));

test('another height with the same ones gets nobody up; one that goes sends off only those who were there, and the cat stays where it is', () => {
  const { office, layout } = setup(9);
  const two = [put(office, spotIn(layout, 'games')), put(office, spotIn(layout, 'tea', (s) => s.sit))];
  const { cat } = office;
  const zone = cat.zone;
  let before = stateOf(office);
  office.extendFloor(plan(44, 13));
  for (const [id, b] of before) {
    const a = office.actors.get(id);
    if (b.mode === 'sitting' || b.mode === 'activity') assert.ok(a.target === b.target && a.x === b.x && a.y === b.y && a.mode === b.mode && a.spot === b.spot, id);
  }
  before = stateOf(office);
  const bare = plan(44);
  office.extendFloor(bare);
  let now = NOW + 10000;
  for (const [id, b] of before) {
    const a = office.actors.get(id);
    if (isExtraSpot(b.spot)) {
      assert.equal(a.target, null, `${id}: their lounge is gone`);
      const at = tileOf(a);
      assert.notEqual(bare.grid.get(at.x, at.y), TILE_BLOCKED, 'on the floor that is left');
    } else if (b.mode === 'sitting' || b.mode === 'activity') assert.ok(a.target === b.target && a.x === b.x && a.y === b.y, `${id} stays`);
  }
  assert.ok(![...office.spotOwner.keys()].some(isExtraSpot), 'their places are free again');
  assert.ok(office.cat === cat && within(zone, tileOf(cat).x, tileOf(cat).y) && !cat.zone.extra);
  const found = new Set();
  for (let i = 0; i < 400; i++) {
    office.tick((now += TICK_MS));
    for (const a of two) if (a.mode === 'activity') found.add(a.id);
  }
  assert.equal(found.size, 2, 'both found another place');
  // And back again: nobody gets up for it.
  before = stateOf(office);
  office.extendFloor(plan(44, 9));
  for (const [id, b] of before) if (b.mode === 'sitting' || b.mode === 'activity') assert.ok(office.actors.get(id).target === b.target, id);
});

test('one goes and its floor stays: nobody is left sitting on a sofa that is not there', () => {
  const [both, one] = [plan(18, 2 * EXTRA_ROWS), plan(18, 2 * EXTRA_ROWS - 1)];
  assert.deepEqual([names(both), names(one)], ['games,tea', 'games']);
  const office = new Office(both, { now: NOW, seed: 7 });
  office.sync(new Map([...model.entities].filter(([, e]) => !e.quiet)), NOW);
  office.tick(NOW + 10000);
  const [sits, plays, stays] = [spotIn(both, 'tea', (s) => s.sit), spotIn(both, 'tea', (s) => s.activity === 'chess'), spotIn(both, 'games')].map((s) => put(office, s));
  assert.notEqual(one.grid.get(tileOf(plays).x, tileOf(plays).y), TILE_BLOCKED, 'there is still floor there');
  const at = stays.target;
  office.extendFloor(one);
  assert.deepEqual([sits.target, plays.target, stays.target === at], [null, null, true]);
});

test('on the way to one that goes: they turn to another place', () => {
  const { office, layout } = setup(9);
  const a = [...office.actors.values()].find((x) => x.mode === 'activity');
  const s = spotIn(layout, 'tea');
  office._release(a);
  office.spotOwner.set(s.id, a.id);
  a.spot = s.id;
  office._goto(a, { kind: 'rest', x: s.x, y: s.y, facing: s.facing, activity: s.activity, spotId: s.id, sit: false });
  let now = NOW + 10000;
  for (let i = 0; i < 4; i++) office.tick((now += TICK_MS));
  assert.equal(a.mode, 'walking');
  office.extendFloor(plan(44));
  assert.equal(a.target, null);
  for (let i = 0; i < 400 && a.mode !== 'activity'; i++) office.tick((now += TICK_MS));
  assert.ok(a.mode === 'activity' && !isExtraSpot(a.spot));
});

test('the page: a taller or shorter window stretches the office, with or without more lounges; everyone sitting stays', () => {
  const page = openPage();
  const app = new App({ mode: 'plugin' });
  Object.assign(app, { lang: 'zh-CN', t: makeT('zh-CN'), canvas: page.$('office'), renderer: stubRenderer(), theme: THEMES.light });
  app.prefs.style = 'classic';
  const ingest = (rows) => {
    app.viewport = { cw: 60 * TILE, ch: rows * TILE, dpr: 1 };
    app.fillCh = rows * TILE;
    app._resize = () => {};
    app._ingest(demoSnapshot(0, NOW));
  };
  ingest(0);
  const { baseH } = app.layout;
  app.office.settleUntil = 0;
  const calls = [];
  for (const k of ['setLayout', 'extendFloor']) {
    const real = app.office[k].bind(app.office);
    app.office[k] = (...args) => (calls.push(k), real(...args));
  }
  const all = plan(60, EXTRA_ROWS).lounges.filter((z) => z.extra).map((z) => z.theme).join();
  assert.ok(all);
  for (const [more, there] of [[3, ''], [EXTRA_ROWS, all], [EXTRA_ROWS + 3, all], [2, '']]) {
    const targets = new Map([...app.office.actors.values()].filter((a) => a.mode === 'sitting').map((a) => [a.id, a.target]));
    calls.length = 0;
    ingest(baseH + more);
    assert.equal(app.layout.h, baseH + more);
    assert.equal(names(app.layout), there, `${more} rows over`);
    assert.equal(app.layout.corners.length, 4);
    assert.deepEqual(calls, ['extendFloor'], `${more} rows over: only the floor changed`);
    for (const [id, t] of targets) assert.ok(app.office.actors.get(id).target === t, `${id} is not asked to sit down again`);
  }
});
