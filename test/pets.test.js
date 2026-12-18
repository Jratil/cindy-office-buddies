// Petting the cat: the day's count (cues.js), the bowl on the floor plan (layout.js), the cat petted, fed
// and eating (behavior.js), how it looks (render.js, sprites.js) and the page around it (app.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dayKey, petsToday, addPets, PETS_MAX } from '../src/cues.js';
import { Office, TILE, TICK_MS, PET_ROLL_MS, PET_STILL_MS, CAT_EAT_MS, sameSeats } from '../src/behavior.js';
import { buildLayout } from '../src/layout.js';
import { buildModel } from '../src/model.js';
import { demoSnapshot } from '../src/demo.js';
import { TILE_GOAL_ONLY, TILE_FREE, findPath } from '../src/path.js';
import { Renderer } from '../src/render.js';
import { paintCat, paintCatBowl } from '../src/sprites.js';
import { THEMES } from '../src/palette.js';
import { makeT } from '../src/i18n.js';
import { App } from '../src/app.js';

const NOW = Date.parse('2026-12-11T10:00:00+08:00');
const MIN = 60000;

const present = (entities) => new Map([...entities].filter(([, e]) => !e.quiet));
const tileOf = (a) => ({ x: Math.floor(a.x / TILE), y: Math.floor(a.y / TILE) });
function edit(entities, changes) {
  const out = new Map(entities);
  for (const [id, c] of Object.entries(changes)) out.set(id, { ...entities.get(id), ...c });
  return out;
}
function run(office, now, ticks, each) {
  for (let i = 0; i < ticks; i++) {
    now += TICK_MS;
    office.tick(now);
    if (each && each(now, i) === false) break;
  }
  return now;
}
/** The demo office as the page builds it (with the owner's office and the cat's bowl), settled. */
function setup({ style = 'open', width = 60 } = {}) {
  const model = buildModel(demoSnapshot(0, NOW), { now: NOW });
  const layout = buildLayout(model.teams, width, new Map(), { entities: model.entities, style, me: true, bowl: true });
  const office = new Office(layout, { now: NOW, seed: 7 });
  office.sync(present(model.entities), NOW);
  const now = NOW + 10000;
  office.tick(now);
  return { model, layout, office, now, c: office.cat };
}
/** Put the cat on the free tile of its lounge furthest from its bowl, sitting. */
function far(office) {
  const c = office.cat;
  const d = (t) => Math.abs(t.x - c.bowl.x) + Math.abs(t.y - c.bowl.y);
  const t = office._catTiles().sort((p, q) => d(q) - d(p))[0];
  Object.assign(c, { x: t.x * TILE + TILE / 2, y: t.y * TILE + TILE / 2, mode: 'sit', where: 'floor', path: null, goal: null, until: Infinity });
  return d(t);
}

// ── The day's count (cues.js) ───────────────────────────────────────────────────────────────

test("the day's count: the local date and a whole number; past midnight, or anything else stored, it is none", () => {
  const late = new Date(2026, 11, 11, 23, 59).getTime();
  const after = new Date(2026, 11, 12, 0, 1).getTime();
  assert.equal(dayKey(late), '2026-12-11');
  assert.equal(dayKey(after), '2026-12-12');
  assert.equal(petsToday({ day: '2026-12-11', n: 4 }, late), 4);
  assert.equal(petsToday({ day: '2026-12-11', n: 4 }, after), 0, 'a new day');
  for (const bad of [null, undefined, 5, 'x', [], { day: '2026-12-11' }, { day: '2026-12-11', n: -2 }, { day: '2026-12-11', n: 1.5 }, { day: '2026-12-11', n: '3' }, { day: 20261211, n: 3 }]) {
    assert.equal(petsToday(bad, late), 0, JSON.stringify(bad));
  }
  assert.equal(petsToday({ day: '2026-12-11', n: 1e9 }, late), PETS_MAX);
  assert.deepEqual(addPets(null, 1, late), { day: '2026-12-11', n: 1 });
  assert.deepEqual(addPets({ day: '2026-12-11', n: 4 }, 3, late), { day: '2026-12-11', n: 7 });
  assert.deepEqual(addPets({ day: '2026-12-11', n: 4 }, 1, after), { day: '2026-12-12', n: 1 }, 'yesterday is not added to');
  assert.deepEqual(addPets({ day: '2026-12-11', n: PETS_MAX }, 5, late), { day: '2026-12-11', n: PETS_MAX });
  assert.deepEqual(addPets({ day: '2026-12-11', n: 2 }, -3, late), { day: '2026-12-11', n: 2 }, 'never fewer');
  assert.deepEqual(addPets({ day: '2026-12-11', n: 2 }, 'x', late), { day: '2026-12-11', n: 2 });
});

// ── The bowl on the floor plan (layout.js) ──────────────────────────────────────────────────

test('the bowl: by the cat\'s bed in its lounge, a goal nobody walks across, only when asked for; a taller window keeps it', () => {
  const model = buildModel(demoSnapshot(0, NOW), { now: NOW });
  for (const style of ['open', 'rooms']) {
    for (const width of [24, 40, 60, 90]) {
      const what = `${style} ${width}`;
      const opts = { entities: model.entities, style, me: true };
      const plain = buildLayout(model.teams, width, new Map(), opts);
      const L = buildLayout(model.teams, width, new Map(), { ...opts, bowl: true });
      assert.equal(plain.catBowl, null, what);
      const b = L.catBowl;
      assert.ok(b, `${what}: a bowl`);
      assert.equal(Math.abs(b.x - L.catHome.x) + Math.abs(b.y - L.catHome.y), 1, `${what}: beside the bed`);
      const zone = L.lounges.find((z) => L.catHome.x >= z.x && L.catHome.x < z.x + z.w && L.catHome.y >= z.y && L.catHome.y < z.y + z.h);
      assert.ok(b.x >= zone.x && b.x < zone.x + zone.w && b.y >= zone.y && b.y < zone.y + zone.h, `${what}: in its lounge`);
      assert.equal(L.grid.get(b.x, b.y), TILE_GOAL_ONLY, `${what}: nobody walks across it`);
      assert.equal(plain.grid.get(b.x, b.y), TILE_FREE);
      assert.ok(!L.restSpots.some((s) => s.x === b.x && s.y === b.y), `${what}: not where anyone takes a break`);
      let changed = 0;
      for (let y = 0; y < L.h; y++) for (let x = 0; x < L.w; x++) if (L.grid.get(x, y) !== plain.grid.get(x, y)) changed++;
      assert.equal(changed, 1, `${what}: nothing else on the floor changed`);
      // Everyone still gets to every place in the lounges from the front door.
      for (const s of L.restSpots) assert.ok(findPath(L.grid, L.entrance.x, L.entrance.y, s.x, s.y), `${what}: ${s.id} reachable`);
      // The window taller: the same office, the bowl where it was; the height mark stays last.
      const tall = buildLayout(model.teams, width, new Map(), { ...opts, bowl: true, minHeight: L.h + 7 });
      assert.deepEqual(tall.catBowl, b, what);
      assert.ok(sameSeats(L, tall), what);
      assert.match(L.signature, /\|bowl$/, what);
      assert.match(tall.signature, /\|bowl\|h\d+$/, what);
      assert.ok(!sameSeats(plain, L), `${what}: with a bowl is another floor plan`);
    }
  }
});

// ── Petted (behavior.js) ────────────────────────────────────────────────────────────────────

test('a click: it rolls on its back where it is for a while, then goes on; a hold: it purrs until a moment after', () => {
  const { office, c } = setup();
  office._catPetter = () => null; // nobody on a break sits down by its bed meanwhile (that calls it back to its bed)
  let now = NOW + 10000;
  now = run(office, now, 3000, () => !(c.mode === 'walk' && c.path && c.path.length > 1));
  assert.equal(c.mode, 'walk', 'out for a stroll');
  const at = { x: c.x, y: c.y };
  assert.equal(office.catPettable(), true);
  assert.equal(office.petCat(now), true);
  assert.deepEqual([c.pet.kind, c.pet.until - now, c.path], ['roll', PET_ROLL_MS, null], 'it stops');
  now = run(office, now, Math.floor(PET_ROLL_MS / TICK_MS) - 1);
  assert.deepEqual({ x: c.x, y: c.y }, at, 'and lies where it was');
  assert.ok(c.pet);
  now = run(office, now, 2);
  assert.equal(c.pet, null, 'over');
  assert.equal(c.mode, 'sit', 'it sits a moment, then on with its day');
  // Held: one petting however long, purring; let go, a moment later it is over.
  const t0 = now;
  for (let i = 0; i < 30; i++) {
    office.petCat(now, true);
    now = run(office, now, 1);
  }
  assert.deepEqual([c.pet.kind, c.pet.t0], ['purr', t0]);
  assert.deepEqual({ x: c.x, y: c.y }, at);
  assert.ok(c.pet, 'let go: not over at once');
  now = run(office, now, 2);
  assert.equal(c.pet, null, 'but a moment later');
  // Asleep in its bed: petted, it sleeps on after.
  Object.assign(c, { x: c.home.x * TILE + TILE / 2, y: c.home.y * TILE + TILE / 2, mode: 'sleep', where: 'bed', until: now + 60000 });
  office.petCat(now);
  now = run(office, now, Math.ceil(PET_ROLL_MS / TICK_MS) + 1);
  assert.deepEqual([c.pet, c.mode, c.where], [null, 'sleep', 'bed']);
  // Reduced motion: no roll, a moment sitting up pleased; held, the same.
  office.reduced = true;
  office.petCat(now);
  assert.deepEqual([c.pet.kind, c.pet.until - now], ['still', PET_STILL_MS]);
  office.petCat(now + 100, true);
  assert.equal(c.pet.kind, 'still');
});

test('while a long wait has it, no petting (a click picks that person); strolling home after, it stops to be petted and walks on', () => {
  const { model, office, c } = setup();
  let now = NOW + 10000;
  const id = 'task:demo-t3';
  office.petCat(now);
  office.sync(present(edit(model.entities, { [id]: { status: 'awaiting', lastActivityAt: now - 31 * MIN } })), now);
  now = run(office, now, 1);
  assert.equal(c.pet, null, 'off to the keyboard: the petting is over');
  now = run(office, now, 900, () => !(c.visit && c.visit.phase === 'on'));
  assert.equal(c.visit.phase, 'on');
  assert.equal(office.catPettable(), false);
  assert.equal(office.petCat(now), false);
  assert.equal(office.petCat(now, true), false);
  assert.equal(c.pet, null);
  office.sync(present(edit(model.entities, { [id]: { status: 'running' } })), now);
  now = run(office, now, 600, () => !(c.visit && c.visit.phase === 'home' && c.path && c.path.length > 3));
  assert.equal(c.visit.phase, 'home');
  assert.equal(office.petCat(now), true);
  const at = { x: c.x, y: c.y };
  now = run(office, now, 10);
  assert.deepEqual({ x: c.x, y: c.y }, at, 'it stops to be petted');
  assert.equal(c.visit && c.visit.phase, 'home');
  now = run(office, now, 3000, () => c.visit != null);
  assert.equal(c.visit, null);
  assert.deepEqual(tileOf(c), c.home, 'and gets home');
});

test('food in the bowl: the cat runs over, eats a while and leaves it empty; a full bowl takes no more', () => {
  const { office, c } = setup();
  let now = NOW + 10000;
  const b = c.bowl;
  assert.deepEqual(b, { x: office.layout.catBowl.x, y: office.layout.catBowl.y, full: false });
  assert.ok(far(office) >= 3);
  assert.equal(office.feedCat(now), true);
  assert.equal(office.feedCat(now), false, 'full already');
  let px = c.x;
  let py = c.y;
  let fastest = 0;
  now = run(office, now, 400, () => {
    fastest = Math.max(fastest, Math.abs(c.x - px) + Math.abs(c.y - py));
    px = c.x;
    py = c.y;
    return c.mode !== 'eat';
  });
  assert.ok(fastest > 3, `it runs (${fastest} px a tick)`);
  assert.deepEqual([c.mode, c.where, c.facing], ['eat', 'bowl', 'left']);
  assert.deepEqual(tileOf(c), { x: b.x, y: b.y }, 'at its bowl');
  assert.equal(b.full, true, 'eating');
  now = run(office, now, Math.floor(CAT_EAT_MS / TICK_MS) - 1);
  assert.equal(b.full, true);
  now = run(office, now, 2, () => b.full); // the tick it finishes: someone by its bed may call it the next
  assert.deepEqual([b.full, c.mode], [false, 'sit'], 'all gone');
  now = run(office, now, 200);
  assert.notEqual(c.mode, 'eat', 'an empty bowl does not keep it');
  // Petted while it eats: it goes back to its food after.
  office.feedCat(now);
  now = run(office, now, 400, () => c.mode !== 'eat');
  office.petCat(now);
  now = run(office, now, Math.ceil(PET_ROLL_MS / TICK_MS) + 1);
  assert.deepEqual([c.mode, b.full], ['eat', true], 'its food is still there');
  now = run(office, now, 400, () => b.full);
  assert.equal(b.full, false);
});

test('a long wait first: the bowl stays full until the cat is home again; with reduced motion it is at the bowl at once', () => {
  const { model, office, c } = setup();
  let now = NOW + 10000;
  const id = 'task:demo-t3';
  office.sync(present(edit(model.entities, { [id]: { status: 'awaiting', lastActivityAt: now - 31 * MIN } })), now);
  now = run(office, now, 900, () => !(c.visit && c.visit.phase === 'on'));
  office.feedCat(now);
  now = run(office, now, 200);
  assert.deepEqual([c.visit.phase, c.bowl.full], ['on', true], 'still on the keyboard');
  office.sync(present(edit(model.entities, { [id]: { status: 'running' } })), now);
  now = run(office, now, 3000, () => c.mode !== 'eat');
  assert.equal(c.mode, 'eat', 'home, then to its food');
  // Reduced motion: never on the way anywhere; at the bowl while it eats, then in its bed.
  const r = setup();
  r.office.reduced = true;
  now = r.now;
  far(r.office);
  r.office.feedCat(now);
  now = run(r.office, now, 1);
  assert.deepEqual([r.c.mode, tileOf(r.c)], ['eat', { x: r.c.bowl.x, y: r.c.bowl.y }]);
  now = run(r.office, now, Math.floor(CAT_EAT_MS / TICK_MS) + 1, () => {
    assert.notEqual(r.c.mode, 'walk');
  });
  assert.deepEqual([r.c.bowl.full, r.c.mode, r.c.where, tileOf(r.c)], [false, 'sleep', 'bed', r.c.home]);
});

test('a new floor plan, or a taller window, keeps a full bowl full', () => {
  const { model, layout, office, c } = setup();
  far(office);
  office.feedCat(NOW + 10000);
  const tall = buildLayout(model.teams, 60, new Map(), { entities: model.entities, style: 'open', me: true, bowl: true, minHeight: layout.h + 9 });
  office.extendFloor(tall);
  assert.deepEqual(c.bowl, { x: tall.catBowl.x, y: tall.catBowl.y, full: true });
  const wide = buildLayout(model.teams, 90, new Map(), { entities: model.entities, style: 'open', me: true, bowl: true });
  office.setLayout(wide);
  assert.deepEqual(office.cat.bowl, { x: wide.catBowl.x, y: wide.catBowl.y, full: true });
  // No bowl on the floor plan: none.
  office.setLayout(buildLayout(model.teams, 60, new Map(), { entities: model.entities, style: 'open', me: true }));
  assert.equal(office.cat.bowl, null);
  assert.equal(office.feedCat(NOW), false);
});

// ── How it looks (render.js, sprites.js) ────────────────────────────────────────────────────

class FakeCanvas {
  constructor(width = 0, height = 0) {
    Object.assign(this, { width, height, style: {} });
  }
  getContext() {
    if (!this.ctx) this.ctx = new Proxy({ canvas: this }, { get: (t, k) => (k in t ? t[k] : k === 'measureText' ? (s) => ({ width: String(s).length * 6 }) : () => {}), set: (t, k, v) => ((t[k] = v), true) });
    return this.ctx;
  }
}
globalThis.OffscreenCanvas = FakeCanvas;
globalThis.ImageData = class {
  constructor(data, width, height) {
    Object.assign(this, { data, width, height });
  }
};
/** A context that notes every rectangle filled (with its colour) and every text written. */
function spyCtx() {
  const rects = [];
  const texts = [];
  const ctx = new Proxy({}, {
    get: (t, k) => (k === 'fillRect' ? (...a) => rects.push([t.fillStyle, ...a]) : k === 'fillText' ? (s) => texts.push(s) : k === 'measureText' ? (s) => ({ width: String(s).length * 6 }) : k in t ? t[k] : () => {}),
    set: (t, k, v) => ((t[k] = v), true),
  });
  return { ctx, rects, texts };
}
const RED = '#e0344a';

test('drawn: on its back when petted, its head in its bowl while it eats, sitting up pleased with reduced motion', () => {
  const { office, c } = setup();
  const r = new Renderer(new FakeCanvas());
  r.setTheme(THEMES.light);
  const keys = [];
  const get = r.cache.get.bind(r.cache);
  r.cache.get = (k, make) => {
    keys.push(k);
    return get(k, make);
  };
  const now = NOW + 20000;
  const state = (extra = {}) => ({ reduced: false, tick: 3, now, t: makeT('zh-CN'), ...extra });
  c.pet = { kind: 'roll', t0: now - 500, until: now + 1900 };
  r.drawCat(c, state());
  assert.match(keys.at(-1), /^cat\|belly\|\w+\|1\|false\|1\|/, 'on its back, paws kicking, eyes shut');
  c.pet = { kind: 'purr', t0: now - 2000, until: now + 300 };
  r.drawCat(c, state());
  assert.match(keys.at(-1), /^cat\|belly\|\w+\|0\|false\|1\|/, 'lying still, purring');
  c.pet = null;
  Object.assign(c, { mode: 'eat', where: 'bowl', facing: 'left', x: c.bowl.x * TILE + 12, y: c.bowl.y * TILE + 12 });
  r.drawCat(c, state());
  assert.match(keys.at(-1), /^cat\|eat\|left\|/);
  // Its head over the middle of the bowl (drawn at +6 of the tile, 12 wide; the cat's muzzle is at +1…4 of it).
  assert.ok(Math.abs(r.catRect.x - 1 + 2 - (c.bowl.x * TILE + 12)) <= 2, `head over the bowl (${r.catRect.x})`);
  Object.assign(c, { mode: 'sleep', where: 'bed', pet: { kind: 'still', t0: now, until: now + PET_STILL_MS } });
  r.drawCat(c, state({ reduced: true }));
  assert.match(keys.at(-1), /^cat\|sit\|\w+\|0\|false\|1\|/, 'sitting up, eyes shut, still');
  // The new frames, with the December and Spring Festival scarves.
  for (const pose of ['belly', 'eat']) {
    for (const frame of [0, 1]) {
      const plain = paintCat(pose, 'left', frame, THEMES.light, {});
      const scarf = paintCat(pose, 'left', frame, THEMES.night || THEMES.dark || THEMES.light, { scarf: 'spring' });
      assert.ok(plain.data.some((v, i) => i % 4 === 3 && v), `${pose}${frame}`);
      assert.ok(scarf.data.some((v, i) => i % 4 === 0 && v === 0xc8 && scarf.data[i + 1] === 0x20), `${pose}${frame}: the scarf shows`);
    }
  }
  assert.notDeepEqual([...paintCat('belly', 'left', 0, THEMES.light).data], [...paintCat('sleep', 'left', 0, THEMES.light).data]);
});

test('red hearts off its belly after a click, one at a time with purring strokes while held; none with reduced motion', () => {
  const { office, c } = setup();
  far(office); // sitting, not being petted by its bed (its own pink hearts then)
  const r = new Renderer(new FakeCanvas());
  r.setTheme(THEMES.light);
  r.catRect = { x: 100, y: 100, w: 16, h: 11 };
  const now = NOW + 20000;
  const hearts = (pet, extra = {}) => {
    const s = spyCtx();
    r.ctx = s.ctx;
    c.pet = pet;
    r.drawCatHearts(c, extra.reduced ? 0 : 5, { reduced: false, now, ...extra });
    return { n: s.rects.filter((x) => x[0] === RED).length / 5, all: s.rects };
  };
  assert.equal(hearts({ kind: 'roll', t0: now - 2 * TICK_MS, until: now + 2000 }).n, 1, 'the first one');
  assert.equal(hearts({ kind: 'roll', t0: now - 9 * TICK_MS, until: now + 1000 }).n, 3, 'then three');
  const first = hearts({ kind: 'roll', t0: now, until: now + PET_ROLL_MS });
  assert.ok(first.all.filter((x) => x[0] === RED).every((x) => x[2] + x[4] <= r.catRect.y), 'above it, not on it');
  const purr = hearts({ kind: 'purr', t0: now - 3000, until: now + 300 });
  assert.equal(purr.n, 1);
  assert.ok(purr.all.filter((x) => x[0] !== RED && x[0] !== r.theme.outline).length >= 4, 'purring strokes either side');
  assert.equal(hearts({ kind: 'roll', t0: now - 9 * TICK_MS, until: now + 1000 }, { reduced: true }).all.length, 0, 'reduced motion: nothing');
  assert.equal(hearts({ kind: 'roll', t0: now - 3000, until: now - 1 }).all.length, 0, 'over');
  assert.equal(hearts(null).all.length, 0);
});

test('a chip: 呼噜呼噜 while petted at length or pleased (reduced motion), 喵 after a click while it is busy', () => {
  const { c } = setup();
  const r = new Renderer(new FakeCanvas());
  r.setTheme(THEMES.light);
  r.scale = 2;
  r.catRect = { x: 100, y: 100, w: 16, h: 11 };
  const now = NOW + 20000;
  for (const [lang, purr, meow] of [['zh-CN', '呼噜呼噜', makeT('zh-CN')('cat_meow')], ['en', 'Purr…', makeT('en')('cat_meow')]]) {
    const say = (pet, meowUntil = 0) => {
      const s = spyCtx();
      r.ctx = s.ctx;
      Object.assign(c, { pet, meowUntil });
      r.drawMeow(c, { now, t: makeT(lang) });
      return s.texts;
    };
    assert.deepEqual(say({ kind: 'purr', t0: now - 1000, until: now + 300 }), [purr], lang);
    assert.deepEqual(say({ kind: 'still', t0: now, until: now + PET_STILL_MS }), [purr], lang);
    assert.deepEqual(say({ kind: 'roll', t0: now, until: now + PET_ROLL_MS }), [], `${lang}: the hearts say it`);
    assert.deepEqual(say(null, now + 1000), [meow], lang);
    assert.deepEqual(say(null), [], lang);
  }
});

test('the bowl: drawn full or empty where the floor plan has it, and found under the pointer', () => {
  const r = new Renderer(new FakeCanvas());
  r.setTheme(THEMES.light);
  const full = paintCatBowl(true, THEMES.light);
  const empty = paintCatBowl(false, THEMES.light);
  assert.deepEqual([full.w, full.h], [12, 8]);
  assert.notDeepEqual([...full.data], [...empty.data], 'food shows');
  r.drawCatBowl({ x: 3, y: 4, full: true });
  const mid = { x: 3 * TILE + 12, y: 4 * TILE + 15 };
  assert.equal(r.bowlAt(mid.x, mid.y), true);
  assert.equal(r.bowlAt(mid.x + 20, mid.y), false);
  assert.equal(r.bowlAt(mid.x, mid.y - 16), false);
});

// ── The page (app.js) ───────────────────────────────────────────────────────────────────────

/** A page around the demo office, its pointer and drawing stubbed: `over` is what is under the pointer. */
function page() {
  const { model, office, c } = setup();
  const app = new App({ mode: 'standalone' });
  app.model = model;
  app.office = office;
  app.scale = 1;
  app.canvas = { getBoundingClientRect: () => ({ left: 0, top: 0 }), style: {}, setPointerCapture() {}, focus() {} };
  const over = { cat: true, bowl: false, hit: null };
  app.renderer = { hitTest: () => over.hit, catAt: () => over.cat, bowlAt: () => over.bowl };
  app._paintSoon = () => {};
  app._select = (id) => (app.selectedId = id);
  app._bubble = () => {};
  return { app, office, c, over };
}
const ev = (extra = {}) => ({ button: 0, pointerId: 1, clientX: 5, clientY: 5, preventDefault() {}, ...extra });

test('the page: a press pets it once (the click after it not again), a hold keeps petting it; the board counts at once', () => {
  const { app, office, c } = page();
  const realNow = Date.now;
  let clock = NOW + 10000;
  Date.now = () => clock;
  try {
    app._onPointerDown(ev());
    assert.deepEqual([c.pet && c.pet.kind, app._petsToday(clock)], ['roll', 1]);
    app._petHold(clock + 200);
    assert.equal(c.pet.kind, 'roll', 'not held long enough yet');
    clock += 500;
    app._petHold(clock);
    assert.equal(c.pet.kind, 'purr', 'held: purring');
    app._onPointerUp(ev());
    app._onClick(ev());
    assert.equal(app._petsToday(clock), 1, 'the click ending the press is not another pet');
    assert.deepEqual(app.boardView.counts[3], { label: '撸猫', value: '1', tone: 'pets' });
    // A click with no press before it (a script, the keyboard): one more.
    clock += 3000;
    app._onClick(ev());
    assert.equal(app._petsToday(clock), 2);
    assert.match(app._boardSay(), /撸猫 2 次/);
    // Off the cat, the hold ends.
    app._onPointerDown(ev());
    assert.ok(app.petPress);
    app.renderer.catAt = () => false;
    app._onPointerMove(ev({ clientX: 80 }));
    assert.equal(app.petPress, null);
    app.renderer.catAt = () => true;
    // On someone's keyboard: a click does not pet it (a meow; the renderer picks the person when it is on it).
    c.visit = { id: 'task:x', phase: 'go', base: null, t0: clock };
    const before = app._petsToday(clock);
    app._onPointerDown(ev());
    assert.equal(app.petPress, null);
    app._onClick(ev());
    assert.equal(app._petsToday(clock), before);
    assert.ok(c.meowUntil > clock, 'a meow instead');
    c.visit = null;
    clearTimeout(app.petsTimer);
    // A click on the empty bowl fills it.
    app.renderer.catAt = () => false;
    app.renderer.bowlAt = () => true;
    app._onClick(ev());
    assert.equal(office.cat.bowl.full, true);
  } finally {
    Date.now = realNow;
    clearTimeout(app.petsTimer);
  }
});

test("the count is kept: added to what is stored under the shared lock (another office's pets too), read back on opening", async (t) => {
  // The count goes by the real clock (democlock.js realNow): held at NOW, whatever day this runs.
  const clock = Date.now;
  Date.now = () => NOW;
  t.after(() => {
    Date.now = clock;
  });
  const { app: demo } = page();
  const app = new App({ mode: 'plugin' });
  app.model = demo.model;
  app.prefs.demo = false;
  const day = dayKey(NOW);
  let stored = { xmas: false, order: ['p:abc'], pets: { day, n: 5 } };
  let fail = false;
  let puts = 0;
  const kvFetch = async (url, init) => {
    assert.equal(url, '/kv');
    if (!init) return { ok: true, json: async () => JSON.parse(JSON.stringify(stored)) };
    puts++;
    if (fail) return { ok: false, status: 500 };
    stored = JSON.parse(init.body);
    return { ok: true };
  };
  const locked = [];
  app.kvFetch = kvFetch;
  app.kvLocks = { request: async (name, fn) => (locked.push(name), fn()) };
  app.pets = { day, n: 0 };
  app._notePet(NOW);
  app._notePet(NOW);
  clearTimeout(app.petsTimer);
  assert.equal(app.petsPending, 2);
  await app._savePets();
  assert.deepEqual(stored, { xmas: false, order: ['p:abc'], pets: { day, n: 7 } }, 'the other fields as they were');
  assert.deepEqual(locked, ['office-buddies-kv']);
  assert.deepEqual([app.pets, app.petsPending], [{ day, n: 7 }, 0], "what is stored now, the other office's five too");
  // Not written: kept for the next time.
  fail = true;
  app._notePet(NOW);
  clearTimeout(app.petsTimer);
  await app._savePets();
  assert.equal(app.petsPending, 1);
  fail = false;
  await app._savePets();
  assert.deepEqual(stored.pets, { day, n: 8 });
  // Yesterday's count stored: today's starts again.
  stored.pets = { day: '2026-12-10', n: 40 };
  app._notePet(NOW);
  clearTimeout(app.petsTimer);
  await app._savePets();
  assert.deepEqual(stored.pets, { day, n: 1 });
  // Opening the office: the stored count.
  const again = new App({ mode: 'plugin' });
  again.kvFetch = kvFetch;
  again._loadLooks = async () => {};
  stored.pets = { day, n: 12 };
  stored.demo = false;
  await again._loadPrefs();
  assert.equal(again._petsToday(NOW), 12);
  // The demo office (demo data on, its clock perhaps on another day): counted, never stored; the
  // real count is back as soon as the demo is off.
  const before = puts;
  app.prefs.demo = true;
  const eve = new Date(2026, 11, 31, 23, 50).getTime();
  app._notePet(eve);
  app._notePet(eve);
  assert.equal(app._petsToday(eve), 2, 'the demo office counts its own');
  await app._savePets();
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(puts, before, 'nothing written');
  assert.deepEqual(stored.pets, { day, n: 12 }, 'the stored count untouched');
  app.prefs.demo = false;
  assert.equal(app._petsToday(NOW), app.pets && app.pets.day === day ? app.pets.n : 0, 'the real count again');
  // The preview (always the demo office): page memory only, nothing in this page's storage.
  const mem = {};
  globalThis.localStorage = { getItem: (k) => (k in mem ? mem[k] : null), setItem: (k, v) => (mem[k] = String(v)) };
  try {
    const prev = new App({ mode: 'standalone' });
    prev._loadLooks = async () => {};
    prev.model = app.model;
    await prev._loadPrefs();
    assert.equal(prev._petsToday(NOW), 0);
    prev._notePet(NOW);
    assert.equal(prev._petsToday(NOW), 1);
    await prev._savePets();
    assert.deepEqual(Object.keys(mem).filter((k) => /pet/.test(k)), [], 'not kept in the preview either');
  } finally {
    delete globalThis.localStorage;
  }
});
