// The group photo, everyone looking at the camera, their names if asked (owner, 2026-12-11: 「能不能在
// 点击拍合照的时候，让大家都看向镜头呢，不然有的小伙伴是背面有的是正面。还有能不能拍的时候加个选项展示他们的名字」):
// how each pose turns to the camera, who turns (people, the owner, helpers, the line, walkers, the
// movers, the courier, the cat), what stays (hats, markers), the name plates and where they go, the
// photo window's switch, and the media library keeping one photo per shot however often it is flipped.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { cameraPose, placePlates, PLATE_H, PLATE_CHARS, Renderer } from '../src/render.js';
import { renderPhoto } from '../src/photo.js';
import { TILE, Office, TICK_MS } from '../src/behavior.js';
import { buildLayout } from '../src/layout.js';
import { buildModel } from '../src/model.js';
import { demoSnapshot } from '../src/demo.js';
import { planHelpers } from '../src/helpers.js';
import { THEMES } from '../src/palette.js';
import { makeT } from '../src/i18n.js';
import { ownerQueue } from '../src/myoffice.js';
import { photoArgs } from '../src/viewtool.js';
import { LogicPage } from '../src/logic.js';
import { encodePng } from '../src/png.js';
import { SLOTS, STAND } from '../src/custom.js';
import { PixelBuffer, CHAR_W, CHAR_H } from '../src/sprites.js';

const NOW = Date.parse('2026-12-18T16:40:00+08:00');
const zh = makeT('zh-CN');

// ── No DOM here: canvases that remember what was drawn on them ──────────────────────────────

class FakeImageData {
  constructor(data, width, height) {
    Object.assign(this, { data, width, height });
  }
}
let canvasCount = 0;
class FakeCanvas {
  constructor(width = 0, height = 0) {
    Object.assign(this, { width, height, style: {}, ops: [], n: ++canvasCount });
  }
  getContext() {
    if (!this.ctx) this.ctx = recorder(this);
    return this.ctx;
  }
}
/** A 2D context that logs every call (text is 6 px a character). */
function recorder(canvas) {
  return new Proxy({}, {
    get(t, k) {
      if (k === 'canvas') return canvas;
      if (k === 'measureText') return (s) => ({ width: String(s).length * 6 });
      if (k in t) return t[k];
      return (...a) => canvas.ops.push({ op: String(k), args: a });
    },
    set(t, k, v) {
      t[k] = v;
      return true;
    },
  });
}
globalThis.OffscreenCanvas = FakeCanvas;
globalThis.ImageData = FakeImageData;

/** The demo office as the page draws it, with the owner's office and the line at its door. */
function demoOffice(style = 'open', { xmas = true, width = 60, ticks = 40 } = {}) {
  const model = buildModel(demoSnapshot(0, NOW), { now: NOW });
  const layout = buildLayout(model.teams, width, new Map(), { entities: model.entities, style, me: true });
  const helpers = planHelpers(model.entities, layout.desks);
  const folded = new Set([...helpers.folded.values()].flat().map((w) => w.id));
  const present = new Map([...model.entities].filter(([id, e]) => !e.quiet && !folded.has(id)));
  const office = new Office(layout, { now: NOW, seed: 7 });
  office.setQueue(ownerQueue(model, present));
  office.sync(present, NOW);
  let now = NOW;
  for (let i = 0; i < ticks; i++) office.tick((now += TICK_MS));
  const from = new Renderer(new FakeCanvas());
  from.setTheme(THEMES.light);
  from.setLayout(layout);
  from.resize(layout, 1, 2);
  const state = { reduced: false, office, model, tick: 40, now, bubbles: new Map(), hoverId: null, selectedId: null, xmas, t: zh, lang: 'zh', arrange: null, helpers };
  from.draw(state);
  return { model, layout, office, from, state };
}

/** Run `fn` with Renderer.prototype[name] spied on: every call's arguments (and `this`) recorded. */
function spy(name, fn) {
  const calls = [];
  const orig = Renderer.prototype[name];
  Renderer.prototype[name] = function (...args) {
    calls.push({ self: this, args });
    return orig.apply(this, args);
  };
  try {
    fn();
  } finally {
    Renderer.prototype[name] = orig;
  }
  return calls;
}

const photo = (o, opts = {}) => renderPhoto(new FakeCanvas(), { layout: o.layout, from: o.from, state: o.from.lastState, date: new Date(NOW), factor: 1, ...opts });

// ── Poses ──────────────────────────────────────────────────────────────────────────────────────

test('turning to the camera: the back and the side turn round, walkers and reachers stand facing it, the rest stay', () => {
  const at = (pose, facing, frame = 1) => cameraPose({ pose, facing, frame });
  // Seated with the back to the camera at a desk, or sideways on a stool: round on the seat.
  for (const pose of ['sitBack', 'sitBackStretch', 'sitBackScratch']) assert.deepEqual(at(pose, 'up'), { pose: 'sitSofa', facing: 'down', frame: 0, turned: true }, pose);
  assert.deepEqual(at('sitSide', 'left'), { pose: 'sitSofa', facing: 'down', frame: 0, turned: true });
  assert.deepEqual(at('sitSide', 'right'), { pose: 'sitSofa', facing: 'down', frame: 0, turned: true });
  // Walking (any way, toward the camera too), reaching, chatting, kneeling, standing turned away: standing, facing it.
  for (const [pose, facing] of [['walk', 'up'], ['walk', 'left'], ['walk', 'down'], ['reach', 'up'], ['chat', 'right'], ['kneel', 'left'], ['stand', 'up'], ['stand', 'left']]) {
    assert.deepEqual(at(pose, facing), { pose: 'stand', facing: 'down', frame: 0, turned: false }, `${pose} ${facing}`);
  }
  // Already facing it: as they are, frame and all.
  for (const pose of ['sitFront', 'sitFrontStretch', 'sitSofa', 'sitSofaTalk', 'sitSofaDoze', 'nap', 'wave', 'clap', 'stretch', 'stand']) {
    assert.deepEqual(at(pose, 'down', 2), { pose, facing: 'down', frame: 2, turned: false }, pose);
  }
});

test('the photo has everyone facing the camera, in both styles; the office on screen does not', () => {
  for (const style of ['open', 'rooms']) {
    const o = demoOffice(style);
    // On screen: some backs (at the project desks), some sides (on stools, in the line).
    const screen = spy('charSprite', () => o.from.draw(o.state)).map((c) => c.args);
    assert.ok(screen.some(([, , facing]) => facing === 'up'), `${style}: backs on screen`);
    const shot = spy('charSprite', () => photo(o)).filter((c) => c.self !== o.from).map((c) => c.args);
    assert.ok(shot.length >= o.office.actors.size, `${style}: everyone drawn`);
    for (const [e, pose, facing] of shot) {
      assert.equal(facing, 'down', `${style}: ${e.id} ${pose}`);
      assert.ok(!['walk', 'sitBack', 'sitSide', 'reach', 'chat', 'kneel'].includes(pose), `${style}: ${e.id} ${pose}`);
    }
    // Those working at a desk with their back to the camera turned round on their chairs.
    const turned = [...o.office.actors.values()].filter((a) => a.mode === 'sitting' && a.target && a.target.kind === 'desk' && a.target.facing !== 'down' && !a.cue);
    assert.ok(turned.length >= 3, `${style}: people at project desks`);
    for (const a of turned) assert.ok(shot.some(([e, pose]) => e.id === a.entity.id && pose === 'sitSofa'), `${style}: ${a.id} turned round`);
  }
});

test('turned round, their chair is behind them: no chair back drawn over them in the photo', () => {
  for (const style of ['open', 'rooms']) {
    const o = demoOffice(style);
    const kinds = (calls) => calls.map((c) => c.args[0].type);
    const screen = kinds(spy('drawFurnitureAt', () => o.from.draw(o.state)));
    assert.ok(screen.includes(style === 'open' ? 'officeChairBack' : 'chairBack'), `${style}: on screen, the chair's back in front of them`);
    const shot = spy('drawFurnitureAt', () => photo(o)).filter((c) => c.self !== o.from).map((c) => c.args[0]);
    assert.ok(!shot.some((f) => f.type === 'officeChairBack' || f.type === 'chairBack'), `${style}: no chair back over anyone`);
    // The chair under each turned person: whole, seen from the front, behind them.
    const turned = [...o.office.actors.values()].filter((a) => a.mode === 'sitting' && a.target && a.target.kind === 'desk' && a.target.facing === 'up' && !a.cue);
    for (const a of turned) {
      const seat = o.layout.desks.get(a.id).seat;
      const chair = shot.find((f) => f.x === seat.x && f.y === seat.y && (f.type === 'officeChair' || f.type === 'chair'));
      assert.ok(chair, `${style}: ${a.id}'s chair`);
      assert.equal(chair.facing, 'down');
    }
  }
});

test('the owner out walking, the movers, the courier and the cat face the camera too', () => {
  const o = demoOffice('open');
  const walk = { mode: 'walking', facing: 'left', x: 20 * TILE, y: 12 * TILE, phase: 'go' };
  o.office.ownerWalk = walk;
  o.office.courier = { phase: 'in', path: [{ x: 21, y: 14 }], facing: 'up', x: 22 * TILE, y: 14 * TILE, carry: true };
  o.office.movers = () => [{ people: [{ who: 0, x: 24 * TILE, y: 16 * TILE, walking: true, facing: 'left' }, { who: 1, x: 26 * TILE, y: 16 * TILE, walking: true, facing: 'left' }], carrying: false, teamId: 'project:x' }];
  Object.assign(o.office.cat, { mode: 'walk', path: [{ x: 1, y: 1 }], where: 'floor', visit: null, facing: 'right' });
  o.from.draw(o.state);
  const seen = [];
  const sprites = spy('charSprite', () => {
    const r = spy('draw', () => photo(o)).find((c) => c.self !== o.from).self;
    seen.push(...r.cache.map.keys());
  }).map((c) => c.args);
  const of = (kind) => sprites.filter(([e]) => e.kind === kind);
  assert.deepEqual(of('me').map(([, pose, facing]) => [pose, facing]), [['stand', 'down']], 'the owner stops and faces the camera');
  assert.equal(of('mover').length, 2);
  for (const [, pose, facing] of of('mover')) assert.deepEqual([pose, facing], ['stand', 'down']);
  assert.ok(seen.some((k) => k.startsWith('courier|stand|down|')), 'the courier stands facing the camera');
  assert.ok(!seen.some((k) => k.startsWith('courier|walk')));
  assert.ok(seen.some((k) => k.startsWith('cat|sit|')), 'the cat sits up and looks');
  assert.ok(!seen.some((k) => k.startsWith('cat|walk|')));
  // Asleep, it sleeps on.
  Object.assign(o.office.cat, { mode: 'sleep', path: null });
  const asleep = [];
  spy('draw', () => photo(o)).filter((c) => c.self !== o.from).forEach((c) => asleep.push(...c.self.cache.map.keys()));
  assert.ok(asleep.some((k) => k.startsWith('cat|sleep|')));
});

test('hats, scarves, birthday hats and the markers over heads are all still there', () => {
  const o = demoOffice('open', { xmas: true });
  const birthday = [...o.office.actors.keys()][0];
  o.from.lastState = { ...o.state, spring: true, party: true, birthdays: new Set([birthday]) };
  const sprites = spy('charSprite', () => photo(o)).filter((c) => c.self !== o.from).map((c) => c.args);
  for (const [e, , , , xmas, spring, party] of sprites.filter(([e]) => e.kind !== 'mover')) {
    assert.equal(xmas, true, `${e.id}: the Christmas hat`);
    assert.equal(spring, true, `${e.id}: the scarf`);
    assert.equal(party, true, `${e.id}: the party hat`);
  }
  assert.ok(sprites.some(([e, , , , , , , bday]) => e.id === o.office.actors.get(birthday).entity.id && bday === true), 'the birthday hat');
  // Every marker the office shows over a head is drawn in the photo too.
  const onScreen = spy('drawIcon', () => o.from.draw(o.state)).length;
  const inPhoto = spy('drawIcon', () => photo(o)).filter((c) => c.self !== o.from).length;
  assert.equal(inPhoto, onScreen);
  assert.ok(inPhoto > 0);
});

test('someone in a custom look with only its three views faces the camera in its front picture', () => {
  const o = demoOffice('open');
  // A three-view look on everyone of one project area: its front, back and side pictures only.
  const pic = () => {
    const b = new PixelBuffer(CHAR_W, CHAR_H);
    b.rect(8, 6, 8, 28, '#3366cc');
    return b;
  };
  const frames = new Array(SLOTS.length).fill(null);
  for (const s of Object.values(STAND)) frames[s] = pic();
  const worker = [...o.office.actors.values()].find((a) => a.mode === 'sitting' && a.target && a.target.kind === 'desk' && a.target.facing === 'up' && !a.cue);
  const key = worker.entity.lookKey;
  assert.ok(key, 'a person with an area look key');
  o.from.customLooks = new Map([[key, { key: 'look-1', frames, heads: {}, outlined: false }]]);
  const asked = spy('customPose', () => photo(o)).filter((c) => c.self !== o.from && c.args[0].lookKey === key);
  assert.ok(asked.length > 0);
  for (const c of asked) assert.equal(c.args[2], 'down', 'asked for a picture facing the camera');
  const own = o.from.customPose(worker.entity, 'sitSofa', 'down', 0);
  assert.ok(own, 'the front picture stands in for the pose it does not have');
  assert.equal(SLOTS[own.slot].facing, 'down');
});

// ── Name plates ────────────────────────────────────────────────────────────────────────────────

const person = (id, cx, feet, w = 40) => ({ id, w, cx, feet, top: feet - 30, left: cx - 8, right: cx + 8, chest: feet - 10, face: { x: cx - 8, y: feet - 30, w: 16, h: 15 } });
const overlaps = (a, b, gap = 0) => a.x < b.x + b.w + gap && b.x < a.x + a.w + gap && a.y < b.y + b.h + gap && b.y < a.y + a.h + gap;

test('name plates: under the feet when there is room, else over the head, nudged, beside; never over a face or another plate', () => {
  // Alone: right under the feet, centred.
  assert.deepEqual(placePlates([person('a', 100, 100)], [], 400, 300), [{ id: 'a', x: 80, y: 101, w: 40, h: PLATE_H }]);
  // Something under the feet: over the head.
  const below = [{ x: 60, y: 100, w: 80, h: 20 }];
  assert.deepEqual(placePlates([person('a', 100, 100)], below, 400, 300), [{ id: 'a', x: 80, y: 100 - 30 - PLATE_H - 1, w: 40, h: PLATE_H }]);
  // A row of people close together, as at a shared desk: every plate clear of every face and plate.
  const row = [0, 1, 2, 3, 4].map((i) => person(`p${i}`, 60 + i * 30, 150, 52));
  const plates = placePlates(row, [], 400, 300);
  assert.ok(plates.length >= 4, 'most of a crowded row named');
  for (const p of plates) {
    for (const q of plates) if (q !== p) assert.ok(!overlaps(p, q), `${p.id} and ${q.id} apart`);
    for (const r of row) assert.ok(!overlaps(p, r.face), `${p.id} not over ${r.id}'s face`);
    assert.ok(p.x >= 1 && p.y >= 1 && p.x + p.w <= 399 && p.y + p.h <= 299, 'inside the photo');
  }
  // Nowhere to go: no plate rather than one over something.
  const walled = [{ x: 0, y: 0, w: 400, h: 300 }];
  assert.deepEqual(placePlates([person('a', 100, 100)], walled, 400, 300), []);
});

test('the photo with names: a plate by each person (the buddies at their own desks have theirs on the desk), clear of faces, markers and names', () => {
  for (const style of ['open', 'rooms']) {
    const o = demoOffice(style);
    const r = spy('draw', () => photo(o, { names: true })).find((c) => c.self !== o.from).self;
    const plates = r.plates;
    const texts = plates.map((p) => p.text);
    assert.ok(texts.includes('我'), `${style}: the owner's plate`);
    // Tasks and conversations by their titles, cut short.
    for (const p of plates) assert.ok(Array.from(p.text).length <= Math.max(PLATE_CHARS * 2, 8) + 1, `${style}: ${p.text} short`);
    const people = [...o.office.actors.values()].filter((a) => a.entity && a.mode !== 'out' && !(a.benched && !a.target));
    const named = (a) => style === 'open' && a.entity.kind === 'companion' && a.mode === 'sitting' && a.target && a.target.kind === 'desk';
    const due = people.filter((a) => !named(a));
    assert.equal(plates.length, due.length + 1, `${style}: a plate for everyone (and the owner)`);
    for (const a of people.filter(named)) assert.ok(!plates.some((p) => p.id === a.id), `${style}: ${a.id}'s name is on their desk already`);
    // A buddy away from their own desk has their own name on their plate.
    for (const a of people.filter((x) => x.entity.kind === 'companion' && !named(x))) {
      const p = plates.find((q) => q.id === a.id);
      if (p) assert.ok(a.entity.name.startsWith(p.text.replace(/…$/, '')), `${style}: ${a.entity.name}`);
    }
    // Clear of each other, of every face, of every marker and of the names the office shows.
    const faces = r.platePeople.map((p) => p.face);
    for (const p of plates) {
      for (const q of plates) if (q !== p) assert.ok(!overlaps(p, q), `${style}: ${p.text} / ${q.text}`);
      for (const f of faces) assert.ok(!overlaps(p, f), `${style}: ${p.text} over a face`);
      for (const a of o.office.actors.values()) if (a.iconRect) assert.ok(!overlaps(p, a.iconRect), `${style}: ${p.text} over a marker`);
      for (const l of r.labelRects || []) assert.ok(!overlaps(p, l), `${style}: ${p.text} over ${l.full}`);
    }
    // An empty desk's dimmed title (a quiet task) never lands on a plate.
    for (const q of (r.quietTagRects || new Map()).values()) for (const p of plates) assert.ok(!overlaps(p, q), `${style}: a quiet desk's tag over ${p.text}`);
    // The status tags give way to the plates (one name each); without names they are there as on screen.
    assert.equal(r.tagRects.size, 0, `${style}: no status tags beside the plates`);
    const plain = spy('draw', () => photo(o)).find((c) => c.self !== o.from).self;
    assert.ok(plain.tagRects.size > 0, `${style}: the status tags in a photo without names`);
    assert.equal(plain.plates, undefined);
  }
});

test('in English the owner is "Me"', () => {
  const o = demoOffice('open');
  o.from.lastState = { ...o.state, t: makeT('en'), lang: 'en' };
  const r = spy('draw', () => photo(o, { names: true })).find((c) => c.self !== o.from).self;
  assert.ok(r.plates.some((p) => p.text === 'Me'));
});

// ── The photo window's switch, and one photo per shot ───────────────────────────────────────

/** Just enough of a page for the photo window: elements by id, canvases that encode to a PNG. */
function fakePage() {
  const els = new Map();
  const png = encodePng(1, 1, new Uint8Array([200, 180, 140, 255]));
  const canvas = () => Object.assign(new FakeCanvas(), { toBlob: (cb) => png.then((b) => cb(new Blob([b]))) });
  const el = (id) => {
    const e = { style: {} };
    const attrs = new Map();
    const classes = new Set();
    return Object.assign(e, {
      id, hidden: id === 'photoLayer', disabled: false, checked: false, textContent: '', isConnected: true, scrollTop: 0,
      classList: { add: (c) => classes.add(c), remove: (c) => classes.delete(c), toggle: (c, on) => (on ? classes.add(c) : classes.delete(c)), contains: (c) => classes.has(c) },
      setAttribute: (k, v) => attrs.set(k, String(v)), getAttribute: (k) => (attrs.has(k) ? attrs.get(k) : null), removeAttribute: (k) => attrs.delete(k),
      focus: () => { doc.activeElement = e; }, contains: () => false, getClientRects: () => [1], addEventListener() {},
    });
  };
  const doc = {
    activeElement: null,
    body: {},
    getElementById: (id) => {
      if (!els.has(id)) els.set(id, el(id));
      return els.get(id);
    },
    createElement: (tag) => (tag === 'canvas' ? canvas() : el(tag)),
    addEventListener() {},
  };
  globalThis.document = doc;
  globalThis.window = { devicePixelRatio: 2 };
  globalThis.requestAnimationFrame = (cb) => setTimeout(cb, 0);
  return { $: (id) => doc.getElementById(id) };
}

async function demoApp(mode) {
  const { App } = await import('../src/app.js');
  const at = new Date(2026, 10, 20, 10, 30).getTime();
  const app = new App({ mode });
  app.model = buildModel(demoSnapshot(0, at), { now: at });
  app.widthTiles = 60;
  app.layout = buildLayout(app.model.teams, 60, app.seatMemory, { entities: app.model.entities, style: 'open', me: true });
  app.office = new Office(app.layout, { now: at, seed: 7 });
  app.office.sync(new Map([...app.model.entities].filter(([, e]) => !e.quiet)), at);
  app.office.tick(at + TICK_MS);
  app.renderer = new Renderer(new FakeCanvas());
  app.renderer.setTheme(THEMES.light);
  app.renderer.setLayout(app.layout);
  app.renderer.resize(app.layout, 1, 2);
  app._paint(at);
  app._savePrefs = async () => { app.savedPrefs = (app.savedPrefs || 0) + 1; };
  return app;
}

const settle = () => new Promise((r) => setTimeout(r, 120));
const HASH = (n) => n.toString(16).padStart(2, '0').repeat(32);

test('the switch: both photos taken in the same instant; flipping it shows the other, which takes the kept one\'s place', async () => {
  const { $ } = fakePage();
  const app = await demoApp('plugin');
  const asked = [];
  app.bridge = { request: async (type, payload) => (asked.push({ type, payload }), { ok: true, hash: HASH(asked.length), fileName: payload.fileName }) };
  // The photo is taken a moment after the window opens: watch the drawing until then.
  const draws = [];
  const draw = Renderer.prototype.draw;
  Renderer.prototype.draw = function (...args) {
    draws.push({ self: this, args });
    return draw.apply(this, args);
  };
  try {
    app._openPhoto();
    await settle();
  } finally {
    Renderer.prototype.draw = draw;
  }
  const P = app.photoUi;
  assert.ok(P.shots && P.shots.plain && P.shots.names, 'both taken');
  // Drawn once each, back to back, from the same moment of the office (one state).
  const photoDraws = draws.filter((c) => c.self !== app.renderer);
  assert.equal(photoDraws.length, 2);
  assert.equal(photoDraws[0].args[0].office, photoDraws[1].args[0].office);
  assert.deepEqual(photoDraws.map((c) => c.args[0].names), [false, true]);
  assert.equal(photoDraws[0].args[0].tick, photoDraws[1].args[0].tick);
  // Off by default: the plain one shown and kept.
  assert.equal($('photoNamesToggle').checked, false);
  assert.equal($('photoNamesLabel').textContent, '显示名字');
  assert.equal(asked.length, 1);
  assert.equal(asked[0].payload.data, P.shots.plain.b64);
  assert.equal(asked[0].payload.replaces, undefined);
  assert.deepEqual(P.kept, { view: 'plain', hash: HASH(1), link: null });
  assert.equal($('photoImg').getAttribute('src'), `/media/${HASH(1)}.png`);
  assert.equal($('photoNames').textContent, zh('photo_names'), 'the names warning stays');
  // On: the photo with names on show at once, kept in place of the first one, the choice remembered.
  app._setPhotoNames(true);
  assert.equal(app.prefs.photoNames, true);
  assert.equal(app.savedPrefs, 1);
  assert.equal($('photoImg').getAttribute('src'), `data:image/png;base64,${P.shots.names.b64}`, 'shown before it is kept');
  await settle();
  assert.equal(asked.length, 2);
  assert.equal(asked[1].payload.data, P.shots.names.b64);
  assert.equal(asked[1].payload.replaces, HASH(1), 'the one kept before goes');
  assert.deepEqual(P.kept, { view: 'names', hash: HASH(2), link: null });
  assert.equal($('photoImg').getAttribute('src'), `/media/${HASH(2)}.png`);
  assert.equal($('photoFrame').getAttribute('href'), `/preview/${HASH(2)}.png`);
  assert.equal($('photoState').textContent, `${zh('photo_saved_page')} ${zh('photo_keptOne')}`);
  // Flipped off and on again while the first flip is still being kept: one keep at a time, and the
  // one on show at the end (with names) is the one kept.
  app._setPhotoNames(false);
  app._setPhotoNames(true);
  await settle();
  await settle();
  assert.equal(P.kept.view, 'names');
  assert.equal(asked.at(-1).payload.data, P.shots.names.b64);
  for (let i = 1; i < asked.length; i++) assert.equal(asked[i].payload.replaces, HASH(i), 'each replaces the one kept before it');
  assert.ok(asked.length <= 5);
  // The next photo starts the way the switch was left.
  app._closePhoto();
  app._setPhotoNames(true);
  app._openPhoto();
  await settle();
  assert.equal(app.photoUi.view, 'names');
  assert.equal($('photoNamesToggle').checked, true);
  assert.equal(asked.at(-1).payload.data, app.photoUi.shots.names.b64);
  assert.equal(asked.at(-1).payload.replaces, undefined, 'a new shot keeps its own photo');
  app._closePhoto();
});

test('the title-bar view saves the photo on show as a file', async () => {
  fakePage();
  const app = await demoApp('app');
  const calls = [];
  app.host = {
    callServerTool: async ({ arguments: a }) => {
      calls.push(a);
      const hash = HASH(calls.length);
      return { content: [{ type: 'text', text: JSON.stringify({ hash, fileName: a.fileName }) }, { type: 'resource_link', uri: `cindy-media://blobs/${hash}.png`, name: a.fileName, mimeType: 'image/png' }], structuredContent: { hash, fileName: a.fileName } };
    },
    downloadFile: async (req) => (calls.push({ download: req }), {}),
  };
  app.bridge = { viewId: 'title-bar-view' };
  app._openPhoto();
  await settle();
  app._setPhotoNames(true);
  await settle();
  assert.equal(calls[0].viewId, 'title-bar-view', "the view's own id: only it may have its photo replaced");
  assert.equal(calls[1].replaces, HASH(1));
  await app._savePhoto();
  const saved = calls.find((c) => c.download).download.contents[0];
  assert.equal(saved.uri, `cindy-media://blobs/${HASH(2)}.png`, 'the one with names, as kept');
  app._closePhoto();
});

test('the logic page lets go only a photo it kept itself, after the new one is kept', async () => {
  const sent = [];
  let n = 0;
  const host = { send: async (m) => (sent.push(m), m.kind === 'deposit_media' ? { ok: true, url: `cindy-media://blobs/${HASH(++n)}.png`, hash: HASH(n), deduplicated: false } : {}) };
  const p = new LogicPage(host, { postMessage() {} }, { now: () => NOW, setTimeout: () => 0, clearTimeout() {} });
  const png = 'iVBORw0KGgo' + 'A'.repeat(21);
  const a = await p.photo(png, 'x.png', undefined, 'view-1');
  assert.equal(a.hash, HASH(1));
  const b = await p.photo(png, 'x.png', HASH(1), 'view-1');
  assert.equal(b.hash, HASH(2));
  assert.deepEqual(sent.filter((m) => m.kind === 'release_media').map((m) => m.hash), [HASH(1)], 'the replaced one goes');
  assert.ok(sent.findIndex((m) => m.kind === 'release_media') > sent.findIndex((m, i) => i > 0 && m.kind === 'deposit_media'), 'after the new one is kept');
  // Not one it kept (anything else in the owner's library), or the very one just kept: never let go.
  await p.photo(png, 'x.png', HASH(77), 'view-1');
  await p.photo(png, 'x.png', HASH(1), 'view-1');
  assert.equal(sent.filter((m) => m.kind === 'release_media').length, 1);
  // The way in checks it: 64 hex digits or nothing.
  assert.equal(photoArgs({ data: png, fileName: 'x.png', replaces: HASH(3) }).replaces, HASH(3));
  assert.ok(photoArgs({ data: png, fileName: 'x.png', replaces: '../x' }).error);
  assert.ok(photoArgs({ data: png, fileName: 'x.png', replaces: 5 }).error);
  assert.equal('replaces' in photoArgs({ data: png, fileName: 'x.png' }), false);
  // The manifest says what office_view takes.
  const manifest = JSON.parse(fs.readFileSync(new URL('../plugin/ghost.json', import.meta.url), 'utf8'));
  const view = manifest.tools.find((t) => t.name === 'office_view');
  assert.deepEqual(view.parameters.properties.replaces, { type: 'string', maxLength: 64 });
});

test('the switch is remembered with the other switches (in /kv), off until picked', async () => {
  const { prefsFromStore, prefsToStore } = await import('../src/app.js');
  const defaults = { photoNames: false, order: [] };
  assert.equal(prefsFromStore({}, defaults).photoNames, false);
  assert.equal(prefsFromStore({ photoNames: true }, defaults).photoNames, true);
  assert.equal(prefsFromStore({ photoNames: 'yes' }, defaults).photoNames, false, 'only true or false');
  assert.equal(prefsToStore({ ...defaults, photoNames: true }).photoNames, true);
  assert.equal(prefsToStore({ ...defaults, photoNames: false }).photoNames, false);
});
