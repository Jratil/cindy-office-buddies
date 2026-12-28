// Long runs and odd data: the sprite cache and the decoded portraits stay within their size, sprites share a few canvases, a courier does
// not stay behind when the page was away past tea time, very long names are cut like titles.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PixelBuffer, SpriteCache } from '../../src/office/sprites.js';
import { PORTRAITS_KEPT, Renderer } from '../../src/office/render.js';
import { THEMES } from '../../src/office/palette.js';
import { Office, TICK_MS } from '../../src/office/behavior.js';
import { buildLayout } from '../../src/office/layout.js';
import { buildModel, NAME_MAX } from '../../src/office/model.js';
import { demoSnapshot } from '../../src/demo/demo.js';

class FakeCanvas {
  constructor(width = 0, height = 0) {
    Object.assign(this, { width, height, style: {} });
  }
  getContext() {
    const canvas = this;
    return new Proxy({}, {
      get(t, k) {
        if (k === 'canvas') return canvas;
        if (k === 'measureText') return (s) => ({ width: String(s).length * 6 });
        if (k === 'createImageData') return (w, h) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) });
        if (k in t) return t[k];
        return () => {};
      },
      set(t, k, v) {
        t[k] = v;
        return true;
      },
    });
  }
}
globalThis.document = globalThis.document || { createElement: () => new FakeCanvas() };
globalThis.ImageData = globalThis.ImageData || class { constructor(data, w, h) { Object.assign(this, { data, width: w, height: h }); } };

test('the sprite cache stays within its size: with too many all go, and what is asked for is painted again', () => {
  const c = new SpriteCache(10);
  for (let i = 0; i < 50; i++) {
    c.entry('e' + i, () => ({ i }));
    assert.ok(c.map.size <= 10);
  }
  assert.deepEqual(c.entry('e49', () => ({ i: -1 })), { i: 49 }, 'kept: made once');
  assert.equal(c.entry('e0', () => ({ i: 0, again: true })).again, true);
  let asked = 0;
  for (let i = 0; i < 3; i++) assert.equal(c.get('nothing', () => { asked++; return null; }), null);
  assert.equal(asked, 1, 'that there is nothing to paint is kept too');
});

test("a page meeting new desks for days: the furniture's sprites stay within the cache's size", () => {
  const r = new Renderer(new FakeCanvas());
  r.setTheme(THEMES.light);
  r.cache.max = 40;
  for (let i = 0; i < 400; i++) {
    const { meta, sprite } = r.furnitureSprite({ type: 'desk', facing: 'up', variant: 1000 + i });
    assert.ok(meta && sprite, 'drawn');
    assert.ok(meta.buf && meta.buf.w > 0 && !meta.buf.data, 'the size is kept, the pixels only in the sprite');
    assert.ok(r.cache.map.size <= 40, `${r.cache.map.size} entries`);
  }
});

test('sprites share sheets, each in a place of its own with a pixel between, and go there before a frame, not in it', () => {
  const c = new SpriteCache(), drawn = [];
  const ctx = { drawImage: (...a) => drawn.push(a) };
  const sizes = [...Array.from({ length: 400 }, () => [24, 36]), [168, 52], [96, 72], [24, 31], [16, 16], [6, 6], [512, 20], [600, 40]];
  const all = sizes.map(([w, h], i) => c.get('s' + i, () => new PixelBuffer(w, h)));
  assert.equal(new Set(all.map((s) => s.on)).size, all.length, 'painted in the middle of a frame: on their own for now');
  c.pack();
  const sheets = [...new Set(all.map((s) => s.on))], big = all.at(-1);
  assert.deepEqual([sheets.length, big.on.width, big.x], [3, 600, 0], 'two sheets, and one larger than a sheet by itself');
  for (const on of sheets.slice(0, 2)) {
    const there = all.filter((s) => s.on === on);
    for (const s of there) assert.ok(s.x >= 0 && s.y >= 0 && s.x + s.width <= on.width && s.y + s.height <= on.height, `${s.width}×${s.height} at ${s.x},${s.y}`);
    const near = (a, b) => a.x <= b.x + b.width && b.x <= a.x + a.width && a.y <= b.y + b.height && b.y <= a.y + a.height;
    assert.equal(there.filter((a, i) => there.some((b, j) => j > i && near(a, b))).length, 0, 'none on or right beside another');
  }
  all[7].draw(ctx, 100, 200);
  all[7].draw(ctx, 0, 0, 48, 72);
  const from = [all[7].on, all[7].x, all[7].y, 24, 36];
  assert.deepEqual(drawn.map((a) => a.slice(1)), [[...from.slice(1), 100, 200, 24, 36], [...from.slice(1), 0, 0, 48, 72]]);
  const at = all.map((s) => `${s.x},${s.y}`).join();
  const late = c.get('late', () => new PixelBuffer(24, 36));
  c.pack();
  assert.deepEqual([all.map((s) => `${s.x},${s.y}`).join() === at, late.on === all[399].on], [true, true]);
});

test('an office is drawn from sheets from its second frame on', () => {
  const now = Date.now(), model = buildModel(demoSnapshot(0, now), { now });
  const layout = buildLayout(model.teams, 52, new Map(), { style: 'future', me: true, bowl: true });
  const office = new Office(layout, { now, seed: 7 });
  office.sync(new Map([...model.entities].filter(([, e]) => !e.quiet)), now);
  const r = new Renderer(new FakeCanvas());
  r.setTheme(THEMES.light);
  r.setLayout(layout);
  r.resize(layout, 1, 2);
  const canvases = () => new Set([...r.cache.map.values()].map((v) => (v?.sprite || v)?.on).filter(Boolean)).size;
  const frame = () => r.draw({ office, model, tick: 0, now, bubbles: new Map(), t: (k) => k, lang: 'zh' });
  frame();
  const first = canvases();
  frame();
  assert.ok(first > 50 && canvases() <= 4, `${first} canvases, then ${canvases()}`);
  r.setTheme(THEMES.dark);
  assert.equal(r.cache.map.size, 0, 'another theme paints all anew');
});

test("buddies' pictures: decoded once each, and the oldest let go when they keep changing", (t) => {
  let decoded = 0;
  globalThis.Image = class { constructor() { decoded++; this.complete = true; this.naturalWidth = 40; } };
  t.after(() => { delete globalThis.Image; });
  const r = new Renderer(new FakeCanvas()), canvas = new FakeCanvas();
  r.setTheme(THEMES.light);
  const show = (i) => r.drawPortrait(canvas, { seed: 'b', kind: 'companion', avatar: { src: 'data:image/png;base64,' + i } });
  for (let i = 0; i < PORTRAITS_KEPT + 20; i++) for (let again = 0; again < 3; again++) show(i);
  assert.deepEqual([decoded, r.portraitImages.size], [PORTRAITS_KEPT + 20, PORTRAITS_KEPT]);
  show(PORTRAITS_KEPT + 19);
  assert.equal(decoded, PORTRAITS_KEPT + 20);
  show(0);
  assert.deepEqual([decoded, r.portraitImages.size], [PORTRAITS_KEPT + 21, PORTRAITS_KEPT]);
});

test('a courier on its way when tea time ended (the page away past half past three) is gone', () => {
  const at = (h, m) => new Date(2026, 11, 11, h, m).getTime();
  const model = buildModel(demoSnapshot(0, at(14, 59)), { now: at(14, 59) });
  const layout = buildLayout(model.teams, 60, new Map(), { style: 'future', me: true, bowl: true });
  const office = new Office(layout, { now: at(14, 59), seed: 7 });
  office.routines = true;
  office.sync(new Map([...model.entities].filter(([, e]) => !e.quiet)), at(14, 59));
  let now = at(14, 59);
  while (now < at(15, 0) + 3000) {
    now += TICK_MS;
    office.tick(now);
  }
  assert.ok(office.courier, 'the courier is walking in with the bag');
  // The page is hidden until 15:31.
  office.tick(at(15, 31));
  office.tick(at(15, 31) + TICK_MS);
  assert.equal(office.courier, null);
});

test('very long buddy names are cut like titles', () => {
  const long = '名'.repeat(5000);
  const m = buildModel({ observedAt: 1, companions: { state: 'ok', items: [{ id: 'bot_1_aaaaaa', name: long, status: 'idle', activity: {} }] } });
  const e = m.entities.get('companion:bot_1_aaaaaa');
  assert.ok(Array.from(e.name).length <= NAME_MAX);
  assert.equal(e.name, e.title);
  assert.ok(Array.from(m.teams[0].title).length <= NAME_MAX);
});
