// The afternoon tea down on the table, whoever brought it stays by it a while and says so: behavior.js (how
// long, people and the cat keep off where they stand, a new floor plan on the way), render.js (the wave, the
// words over their head, clear of the table and of everyone else's tags and bubbles). Santa in his sleigh:
// test/santatea.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Office, TILE, TICK_MS, COURIER_DROP_MS, COURIER_CALL_MS, TEA_CALL_READ_MS } from '../src/behavior.js';
import { buildLayout } from '../src/layout.js';
import { buildModel } from '../src/model.js';
import { demoSnapshot } from '../src/demo.js';
import { Renderer } from '../src/render.js';
import { renderPhoto } from '../src/photo.js';
import { THEMES } from '../src/palette.js';
import { makeT } from '../src/i18n.js';

// ── No DOM here: a canvas that remembers the text drawn on it ───────────────────────────────

class FakeCanvas {
  constructor(width = 0, height = 0) {
    Object.assign(this, { width, height, style: {}, texts: [] });
  }
  getContext() {
    const { texts } = this;
    if (!this.ctx) this.ctx = new Proxy({ canvas: this }, { get: (t, k) => (k in t ? t[k] : k === 'measureText' ? (s) => ({ width: [...String(s)].reduce((n, ch) => n + (ch > '\u2000' ? 12 : 6.5), 0) }) : k === 'fillText' ? (text, x, y) => texts.push({ text, x, y }) : () => {}), set: (t, k, v) => ((t[k] = v), true) });
    return this.ctx;
  }
}
globalThis.OffscreenCanvas = FakeCanvas;
globalThis.ImageData = class {
  constructor(data, width, height) {
    Object.assign(this, { data, width, height });
  }
};

const at = (h, m, s = 0) => new Date(2026, 10, 18, h, m, s).getTime(); // an ordinary November day
const OPEN = at(14, 59, 50);
const present = (entities) => new Map([...entities].filter(([, e]) => !e.quiet));
const tileOf = (o) => ({ x: Math.floor(o.x / TILE), y: Math.floor(o.y / TILE) });
const key = (p) => `${p.x},${p.y}`;
const ZH = '下午茶到啦，快来拿！';

/** The demo office a minute in (everyone there already), ten seconds before three. */
function setup({ style = 'open', width = 60 } = {}) {
  const model = buildModel(demoSnapshot(60000, OPEN), { now: OPEN });
  const plan = (w, st = style, extra = {}) => buildLayout(model.teams, w, new Map(), { entities: model.entities, style: st, me: true, bowl: true, ...extra });
  const layout = plan(width);
  const office = new Office(layout, { now: OPEN, seed: 7 });
  office.routines = true;
  office.sync(present(model.entities), OPEN);
  return { model, layout, office, plan, now: OPEN };
}
/** Ticks until `stop()` says so (or at most five minutes); returns whether it did. */
function until(t, stop) {
  for (let i = 0; i < 2400; i++) {
    t.now += TICK_MS;
    t.office.tick(t.now);
    if (stop(t.office.courier)) return true;
  }
  return false;
}
const phase = (name) => (c) => Boolean(c) && c.phase === name;

function renderer(layout, scale = 1) {
  const r = new Renderer(new FakeCanvas());
  r.setTheme(THEMES.light);
  r.setLayout(layout);
  r.resize(layout, scale, 1);
  return r;
}
const frameState = (t, extra = {}) => ({ reduced: false, office: t.office, model: t.model, tick: Math.round(t.now / TICK_MS), now: t.now, bubbles: new Map(), t: makeT('zh-CN'), lang: 'zh', board: null, xmas: false, ...extra });
/** One frame: the texts drawn, and the speech bubbles' and tags' rectangles (canvas px). */
function frame(r, state) {
  const { texts } = r.canvas;
  texts.length = 0;
  const bubbles = [];
  const own = Object.prototype.hasOwnProperty.call(r, 'bubbleFrame');
  r.bubbleFrame = (rect, ax, top, accent) => bubbles.push({ ...rect, ax, top, accent });
  r.draw(state);
  if (!own) delete r.bubbleFrame;
  return { texts: texts.map((x) => x.text), drawn: texts.slice(), bubbles, tags: [...r.tagRects.values()] };
}
const overlap = (p, q) => p.x < q.x + q.w && q.x < p.x + p.w && p.y < q.y + q.h && q.y < p.y + p.h;

// ── How it goes (behavior.js) ────────────────────────────────────────────────────────────────

test('the tea down, the courier turns to the room and stays where they are for a while, then goes', () => {
  const t = setup();
  assert.ok(until(t, phase('drop')));
  const c = t.office.courier;
  const down = t.now;
  assert.equal(t.office.tea, null, 'still putting it down');
  assert.deepEqual(tileOf(c), { x: c.stand.x, y: c.stand.y });
  assert.equal(c.facing, c.stand.facing, 'facing the table');
  assert.ok(until(t, phase('call')));
  const said = t.now;
  assert.ok(said - down >= COURIER_DROP_MS && said - down <= COURIER_DROP_MS + TICK_MS);
  assert.equal(t.office.tea.at, said, 'the bag is on the table');
  assert.equal(c.carry, false);
  assert.equal(c.facing, 'down', 'to the room');
  const here = { x: c.x, y: c.y };
  assert.ok(COURIER_CALL_MS >= 5000, 'long enough to be noticed and read');
  assert.ok(until(t, (k) => !k || k.phase !== 'call' || k.x !== here.x || k.y !== here.y));
  assert.ok(t.now - said >= COURIER_CALL_MS && t.now - said <= COURIER_CALL_MS + TICK_MS, `${t.now - said} ms by the table`);
  assert.deepEqual([c.holds, t.office.planner.avoid], [null, null], 'and that place is free again as they go');
  assert.ok(until(t, (k) => !k), 'out of the front door');
  assert.equal(t.office.planner.avoid, null, 'nothing to walk round any more');
  assert.ok(t.office.tea, 'the bag stays');
});

test('people get up for a cup once it has been read, walk round the courier and take it from another side', () => {
  for (const width of [17, 60]) {
    const t = setup({ width });
    assert.ok(until(t, phase('call')));
    const said = t.now;
    const c = t.office.courier;
    const stand = key(c.stand);
    assert.deepEqual(c.holds.map(key), [stand]);
    assert.ok(t.office.tea.sides.some((p) => key(p) === stand), 'one of the sides a cup is taken from otherwise');
    let first = 0;
    const set = new Set();
    until(t, (k) => {
      if (!k || k.phase !== 'call') return true;
      for (const a of t.office.actors.values()) {
        if (!a.teaRun) continue;
        if (!first) first = t.now;
        if (a.target && a.target.kind === 'tea') {
          assert.notEqual(key(a.target), stand, `${a.id} heads for another side`);
          if (a.path && a.path.length && !set.has(a.id)) {
            set.add(a.id);
            assert.ok(!a.path.some((p) => key(p) === stand), `${a.id} goes round`);
          }
        }
      }
      return false;
    });
    assert.ok(first - said >= TEA_CALL_READ_MS && first - said <= TEA_CALL_READ_MS + 2 * TICK_MS, `the first after ${first - said} ms`);
    assert.ok(set.size >= 2, `${width}: some on their way meanwhile (${set.size})`);
    // With the courier gone that side is a side like the others.
    until(t, (k) => !k);
    assert.deepEqual(t.office._teaSides(), t.office.tea.sides);
  }
});

test('the only open side taken by the courier: nobody sets off until they have gone', () => {
  const t = setup();
  assert.ok(until(t, phase('drop')));
  const c = t.office.courier;
  c.table = { ...c.table, sides: [c.stand] };
  assert.ok(until(t, phase('call')));
  until(t, (k) => {
    if (!k || k.phase !== 'call') return true;
    for (const a of t.office.actors.values()) assert.ok(!a.teaRun, `${a.id} waits`);
    return false;
  });
  assert.ok(until(t, () => [...t.office.actors.values()].some((a) => a.teaRun)), 'then they do');
});

test('the cat has its look at the bag from a side the courier is not on', () => {
  const t = setup();
  assert.ok(until(t, phase('call')));
  const stand = key(t.office.courier.stand);
  assert.ok(until(t, () => t.office.cat.goal && t.office.cat.goal.kind === 'tea'));
  assert.equal(t.office.courier.phase, 'call', 'while they are still there');
  assert.equal(t.office.cat.teaSeen, t.office.tea.at);
  const path = t.office.cat.path || [];
  const to = path.length ? path[path.length - 1] : tileOf(t.office.cat);
  assert.notEqual(key(to), stand);
  // Every side taken: it waits for them to go, and still comes.
  const w = setup();
  assert.ok(until(w, phase('drop')));
  w.office.courier.table = { ...w.office.courier.table, sides: [w.office.courier.stand] };
  assert.ok(until(w, phase('call')));
  for (let i = 0; i < 20; i++) w.office.tick((w.now += TICK_MS));
  assert.notEqual(w.office.cat.teaSeen, w.office.tea.at);
  assert.ok(until(w, () => w.office.cat.teaSeen === w.office.tea.at));
  assert.ok(!w.office.courier || !w.office.courier.holds);
});

test('a new floor plan on the way: the courier carries on from where they are, to the table and out of the door where they are now', () => {
  // On the way in.
  const t = setup();
  assert.ok(until(t, (c) => c && c.phase === 'in' && c.y < (t.layout.entrance.y - 6) * TILE));
  const wide = t.plan(84);
  t.office.setLayout(wide);
  const c = t.office.courier;
  assert.ok(c, 'still coming');
  assert.equal(wide.grid.get(tileOf(c).x, tileOf(c).y), 0, 'on open floor');
  assert.equal(t.office.tea, null, 'the bag still in hand');
  const table = wide.furniture.find((f) => f.x === c.table.x && f.y === c.table.y);
  assert.equal(table && table.type, 'coffeeTable', 'to the new plan\'s table');
  assert.ok(until(t, phase('call')));
  assert.deepEqual([t.office.tea.x, t.office.tea.y], [table.x, table.y]);
  // By the table, saying so: by the table where it is now, as long as it would have been.
  const said = t.office.courier.at;
  const rooms = t.plan(60, 'rooms');
  t.office.setLayout(rooms);
  const d = t.office.courier;
  assert.equal(d.phase, 'call');
  assert.deepEqual(tileOf(d), { x: d.stand.x, y: d.stand.y });
  assert.deepEqual([t.office.tea.x, t.office.tea.y], [d.table.x, d.table.y]);
  assert.equal(Math.abs(d.stand.x - t.office.tea.x) + Math.abs(d.stand.y - t.office.tea.y), 1, 'beside the bag');
  assert.deepEqual([...t.office.planner.avoid], [d.stand.y * rooms.grid.w + d.stand.x], 'walked round there');
  assert.ok(until(t, (k) => !k || k.phase !== 'call'));
  assert.ok(Math.abs(t.now - said - COURIER_CALL_MS) <= TICK_MS);
  // On the way out.
  assert.ok(until(t, phase('out')));
  for (let i = 0; i < 16; i++) t.office.tick((t.now += TICK_MS));
  const back = t.plan(60);
  t.office.setLayout(back);
  let last = null;
  assert.ok(until(t, (k) => {
    if (k) last = tileOf(k);
    return !k;
  }));
  assert.deepEqual(last, back.entrance, 'out by the door where it is now');
  // No table to put it on any more: nobody, and no bag.
  const n = setup();
  assert.ok(until(n, phase('in')));
  const bare = n.plan(84);
  bare.furniture = bare.furniture.filter((f) => f.type !== 'coffeeTable' && f.type !== 'highTable');
  n.office.setLayout(bare);
  assert.deepEqual([n.office.courier, n.office.tea, n.office.planner.avoid], [null, null, null]);
});

test('a taller window while the courier is by the table: they stay, and are still walked round', () => {
  const t = setup();
  assert.ok(until(t, phase('call')));
  const c = t.office.courier;
  const here = { x: c.x, y: c.y };
  const tall = t.plan(60, 'open', { minHeight: t.layout.h + 6 });
  t.office.extendFloor(tall);
  assert.equal(t.office.courier, c);
  assert.deepEqual({ x: c.x, y: c.y, phase: c.phase }, { ...here, phase: 'call' });
  assert.deepEqual([...t.office.planner.avoid], [c.stand.y * tall.grid.w + c.stand.x]);
});

test('tea time over while the courier is still there (the page away): gone, nothing left to walk round', () => {
  const t = setup();
  assert.ok(until(t, phase('call')));
  t.office.tick(at(15, 31));
  assert.deepEqual([t.office.courier, t.office.tea, t.office.planner.avoid], [null, null, null]);
});

// ── Drawn and said (render.js) ───────────────────────────────────────────────────────────────

test('said over their head while they stay, waving, in both languages; not before, not after, not in the group photo', () => {
  const t = setup();
  const r = renderer(t.layout);
  const says = (extra) => frame(r, frameState(t, extra)).texts.join('');
  const keys = () => {
    const seen = [];
    const get = r.cache.get.bind(r.cache);
    r.cache.get = (k, make) => (seen.push(k), get(k, make));
    r.draw(frameState(t));
    delete r.cache.get;
    return seen.filter((k) => k.startsWith('courier|')).map((k) => k.split('|').slice(1, 3).join(' '));
  };
  const words = /下午茶到啦/;
  assert.ok(until(t, phase('in')));
  assert.doesNotMatch(says(), words);
  assert.ok(until(t, phase('drop')));
  assert.doesNotMatch(says(), words, 'the bag first');
  assert.ok(until(t, phase('call')));
  assert.match(says(), new RegExp(ZH));
  assert.match(says({ t: makeT('en'), lang: 'en' }), /Tea's here!/);
  assert.deepEqual(keys(), ['wave down'], 'waving to the room');
  // The group photo: standing, facing the camera, nothing said.
  const canvas = new FakeCanvas();
  const orig = Renderer.prototype.draw;
  const texts = [];
  Renderer.prototype.draw = function (...a) {
    orig.apply(this, a);
    if (this !== r) texts.push(...this.canvas.texts.map((x) => x.text));
  };
  try {
    r.draw(frameState(t));
    renderPhoto(canvas, { layout: t.layout, from: r, state: r.lastState, date: new Date(t.now), factor: 1 });
  } finally {
    Renderer.prototype.draw = orig;
  }
  assert.doesNotMatch(texts.join(''), words);
  assert.ok(until(t, phase('out')));
  assert.doesNotMatch(says(), words, 'on the way out nothing more');
});

test('the words: right over their head, nothing of anyone else\'s over them, the courier or the table with the tea', () => {
  for (const [width, scale] of [[17, 1], [60, 1], [60, 2], [60, 3]]) {
    const t = setup({ width });
    const r = renderer(t.layout, scale);
    assert.ok(until(t, phase('call')));
    const c = t.office.courier;
    // Everyone around has something to say too.
    const bubbles = new Map([...t.office.actors.values()].map((a) => [a.id, { text: '做完了：图标切图导出好了，按尺寸放进了 icons 文件夹', kind: 'done', until: Infinity }]));
    let where = null;
    until(t, (k) => {
      if (!k || k.phase !== 'call') return true;
      const f = frame(r, frameState(t, { bubbles }));
      const mine = f.bubbles[0];
      assert.equal(mine.accent, null);
      assert.ok(f.drawn.some((x) => ZH.startsWith(x.text) && x.x > mine.x && x.x < mine.x + mine.w), 'the first bubble is theirs');
      assert.equal(mine.ax, c.x * scale, 'its tail over their head');
      assert.ok(mine.ax >= mine.x + 12 && mine.ax <= mine.x + mine.w - 12);
      const head = (c.y - 18) * scale;
      assert.ok(mine.y + mine.h < head && mine.y + mine.h > head - 16, `${width}@${scale}: just above them`);
      assert.ok(mine.x >= 0 && mine.x + mine.w <= t.layout.w * TILE * scale, 'all in the picture');
      if (where) assert.deepEqual([mine.x, mine.y], where, 'it stays put');
      where = [mine.x, mine.y];
      const table = { x: (t.office.tea.x * TILE + 4) * scale, y: (t.office.tea.y * TILE - 6) * scale, w: 16 * scale, h: 28 * scale };
      const body = { x: (c.x - 7) * scale, y: (c.y - 16) * scale, w: 14 * scale, h: 24 * scale };
      assert.ok(!overlap(mine, table), 'the table in view');
      for (const other of [...f.bubbles.slice(1), ...f.tags]) for (const [what, box] of [['the words', mine], ['the courier', body], ['the table', table]]) assert.ok(!overlap(other, box), `${width}@${scale}: something over ${what}`);
      return false;
    });
    assert.ok(where);
  }
});
