// Fixes from the robustness check before 0.1.7 (2026-12-11): the sprite cache stays within its size
// (the furniture's painted metadata used to be kept outside it, growing as new desks came); a
// courier still walking in when the page was away past tea time does not stay behind walking on the
// spot; very long buddy names are cut like titles.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SpriteCache } from '../src/sprites.js';
import { Renderer } from '../src/render.js';
import { THEMES } from '../src/palette.js';
import { Office, TICK_MS } from '../src/behavior.js';
import { buildLayout } from '../src/layout.js';
import { buildModel, NAME_MAX } from '../src/model.js';
import { demoSnapshot } from '../src/demo.js';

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

test('the sprite cache stays within its size, canvases and entries alike', () => {
  const c = new SpriteCache(10);
  for (let i = 0; i < 50; i++) c.entry('e' + i, () => ({ i }));
  assert.equal(c.map.size, 10);
  assert.deepEqual(c.entry('e49', () => ({ i: -1 })), { i: 49 }, 'kept: made once');
  assert.equal(c.entry('e0', () => ({ i: 0, again: true })).again, true, 'the oldest went first');
  assert.equal(c.map.size, 10);
});

test("a page meeting new desks for days: the furniture's sprites stay within the cache's size", () => {
  const r = new Renderer(new FakeCanvas());
  r.setTheme(THEMES.light);
  r.cache.max = 40;
  for (let i = 0; i < 400; i++) {
    const { meta, canvas } = r.furnitureSprite({ type: 'desk', facing: 'up', variant: 1000 + i });
    assert.ok(meta && canvas, 'drawn');
    assert.ok(meta.buf && meta.buf.w > 0 && !meta.buf.data, 'the size is kept, the pixels only in the canvas');
  }
  assert.ok(r.cache.map.size <= 40, `${r.cache.map.size} entries`);
});

test('a courier on its way when tea time ended (the page away past half past three) is gone', () => {
  const at = (h, m) => new Date(2026, 11, 11, h, m).getTime();
  const model = buildModel(demoSnapshot(0, at(14, 59)), { now: at(14, 59) });
  const layout = buildLayout(model.teams, 60, new Map(), { entities: model.entities, style: 'open', me: true, bowl: true });
  const office = new Office(layout, { now: at(14, 59), seed: 7 });
  office.routines = true;
  office.sync(new Map([...model.entities].filter(([, e]) => !e.quiet)), at(14, 59));
  let now = at(14, 59);
  while (now < at(15, 0) + 3000) {
    now += TICK_MS;
    office.tick(now);
  }
  assert.ok(office.courier, 'the courier is walking in with the bag');
  // The page is hidden until 15:31: the next tick comes after tea time.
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
