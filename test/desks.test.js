// Desks get fancier the more they are used (owner, 2026-12-11: 「桌子越用越有样子」): what a buddy's or a
// project's desk has earned (history.js: 10 tasks a pothos, 50 a second screen, 200 a trophy, 1000 a
// gold keyboard) is painted into its sprite (furniture.js), looked up for its team at draw time
// (render.js deskEarned), in both styles and themes, in the group photo too; nothing in the floor
// plan changes, nothing earned covers a screen, a status light or a name plate, and nothing moves.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { paintFurniture, T } from '../src/furniture.js';
import { PixelBuffer } from '../src/sprites.js';
import { THEMES } from '../src/palette.js';
import { DESK_TIERS, DESK_THINGS, deskTier } from '../src/history.js';
import { Renderer } from '../src/render.js';
import { renderPhoto } from '../src/photo.js';
import { Office, TICK_MS, sameSeats } from '../src/behavior.js';
import { buildLayout } from '../src/layout.js';
import { buildModel } from '../src/model.js';
import { demoSnapshot } from '../src/demo.js';
import { planHelpers } from '../src/helpers.js';
import { ownerQueue } from '../src/myoffice.js';
import { makeT } from '../src/i18n.js';
import { hashStr } from '../src/util.js';

// ── No DOM here: canvases that remember what was drawn on them ──────────────────────────────

class FakeImageData {
  constructor(data, width, height) {
    Object.assign(this, { data, width, height });
  }
}
class FakeCanvas {
  constructor(width = 0, height = 0) {
    Object.assign(this, { width, height, style: {}, ops: [], pixels: null });
  }
  getContext() {
    if (!this.ctx) this.ctx = recorder(this);
    return this.ctx;
  }
}
/** A 2D context that logs every call and property set (text is 6 px a character). */
function recorder(canvas) {
  return new Proxy({}, {
    get(t, k) {
      if (k === 'canvas') return canvas;
      if (k === 'measureText') return (s) => ({ width: String(s).length * 6 });
      if (k in t) return t[k];
      return (...a) => {
        if (k === 'putImageData') canvas.pixels = new Uint8ClampedArray(a[0].data);
        canvas.ops.push({ op: String(k), args: a });
      };
    },
    set(t, k, v) {
      t[k] = v;
      canvas.ops.push({ op: String(k) + '=', args: [v] });
      return true;
    },
  });
}
globalThis.OffscreenCanvas = FakeCanvas;
globalThis.ImageData = FakeImageData;

const THEME_LIST = [THEMES.light, THEMES.dark];
const TIERS = [0, 1, 2, 3, 4];
/** The tier at which a desk gets each thing (history.js). */
const AT = Object.fromEntries(DESK_THINGS.map((thing, i) => [thing, i + 1]));

// ── The painters ─────────────────────────────────────────────────────────────────────────────

// Two buddies on a desk with an end on each side, two on one closed up on the left (narrow windows).
const PLACES = [{ s: 1, e: 3, c: 1, v: 1981161608 }, { s: 4, e: 6, c: 4, v: 1736095391 }];
const CLOSED = [{ s: 0, e: 2, c: 0, v: 3597258894 }, { s: 3, e: 5, c: 3, v: 665675612 }];
const bench = (tiers, places = PLACES) => ({ type: 'buddyBench', x: 0, y: 0, w: places.at(-1).e + 1, h: 1, places, key: 'k', tiers });
const shared = (tier, lead, mask = '111') => ({ type: 'sharedDesk', x: 0, y: 0, w: 2 * mask.length, h: 1, seats: mask.length, mask, variant: 3073000615, tier, lead });
const desk = (tier, lead, variant = 12345) => ({ type: 'desk', x: 0, y: 0, w: 2, h: 1, facing: 'up', variant, tier, lead });
const big = (tier) => ({ type: 'bigDesk', x: 0, y: 0, w: 2, h: 1, facing: 'down', tier });

/** Every desk the office draws, at a tier, and the tiers at which it gains something. */
const DESKS = [
  { name: 'a buddies’ bench', make: (t) => bench([t, t]), gains: [1, 2, 3, 4] },
  { name: 'a buddies’ bench closed up on the left', make: (t) => bench([t, t], CLOSED), gains: [1, 2, 3, 4] },
  { name: 'a buddy’s desk (rooms)', make: big, gains: [1, 2, 3, 4] },
  { name: 'a project’s first bench', make: (t) => shared(t, true), gains: [1, 2, 3, 4] },
  { name: 'a project’s first bench, one place taken', make: (t) => shared(t, true, '100'), gains: [1, 2, 3, 4] },
  { name: 'a project’s first bench of one place', make: (t) => shared(t, true, '1'), gains: [1, 2, 3, 4] },
  { name: 'a project’s other bench', make: (t) => shared(t, false), gains: [AT.dualScreen, AT.goldKeyboard] },
  { name: 'a project’s first desk (rooms)', make: (t) => desk(t, true), gains: [1, 2, 3, 4] },
  { name: 'a project’s other desk (rooms)', make: (t) => desk(t, false), gains: [AT.dualScreen, AT.goldKeyboard] },
];

const pixels = (p) => Buffer.from(p.buf.data);
const anchors = (p) => {
  const { buf, ...rest } = p;
  return { w: buf.w, h: buf.h, ...rest };
};
/** The rect of pixels that differ between two sprites of the same size, or null. */
function changed(a, b) {
  let x0 = Infinity, y0 = Infinity, x1 = -1, y1 = -1;
  for (let y = 0; y < a.h; y++) for (let x = 0; x < a.w; x++) {
    const i = (y * a.w + x) * 4;
    if (a.data[i] === b.data[i] && a.data[i + 1] === b.data[i + 1] && a.data[i + 2] === b.data[i + 2] && a.data[i + 3] === b.data[i + 3]) continue;
    x0 = Math.min(x0, x);
    y0 = Math.min(y0, y);
    x1 = Math.max(x1, x);
    y1 = Math.max(y1, y);
  }
  return x1 < 0 ? null : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}
const meets = (r, q) => r.x < q.x + q.w && q.x < r.x + r.w && r.y < q.y + q.h && q.y < r.y + r.h;
/** Which pixels differ, as a set of "x,y". */
function diffSet(a, b) {
  const out = new Set();
  for (let i = 0; i < a.data.length; i += 4) {
    if (a.data[i] !== b.data[i] || a.data[i + 1] !== b.data[i + 1] || a.data[i + 2] !== b.data[i + 2] || a.data[i + 3] !== b.data[i + 3]) out.add(`${(i / 4) % a.w},${Math.floor(i / 4 / a.w)}`);
  }
  return out;
}

test('the tiers the art follows: history.js’s four things, one per tier, each on top of the ones before', () => {
  assert.deepEqual([...DESK_TIERS], [10, 50, 200, 1000]);
  assert.deepEqual([...DESK_THINGS], ['pothos', 'dualScreen', 'trophy', 'goldKeyboard']);
  assert.deepEqual([0, 9, 10, 49, 50, 199, 200, 999, 1000, 5e6].map(deskTier), [0, 0, 1, 1, 2, 2, 3, 3, 4, 4]);
});

test('every desk shows what it has earned: each tier adds its thing, the same tier always paints the same pixels, the size and anchors stay', () => {
  for (const th of THEME_LIST) {
    for (const d of DESKS) {
      const painted = TIERS.map((t) => paintFurniture(d.make(t), th));
      const base = anchors(painted[0]);
      delete base.screen2;
      for (const t of TIERS) {
        const p = painted[t];
        assert.ok(pixels(p).equals(pixels(paintFurniture(d.make(t), th))), `${th.name} ${d.name} tier ${t}: the same every time`);
        const a = anchors(p);
        delete a.screen2;
        assert.deepEqual(a, base, `${th.name} ${d.name} tier ${t}: the same size, offset and anchors`);
        if (t === 0) continue;
        const same = pixels(p).equals(pixels(painted[t - 1]));
        assert.equal(same, !d.gains.includes(t), `${th.name} ${d.name}: tier ${t} ${d.gains.includes(t) ? 'adds its thing' : 'adds nothing here'}`);
      }
      assert.ok(!pixels(painted[4]).equals(pixels(painted[0])), `${th.name} ${d.name}: tier 4 is not tier 0`);
    }
  }
});

test('a buddies’ bench: each buddy’s place shows that buddy’s own tier, the other places as they were', () => {
  for (const th of THEME_LIST) {
    const plain = paintFurniture(bench([0, 0]), th).buf;
    for (const t of [1, 2, 3, 4]) {
      for (const [i, p] of PLACES.entries()) {
        const tiers = i === 0 ? [t, 0] : [0, t];
        const d = changed(plain, paintFurniture(bench(tiers), th).buf);
        assert.ok(d, `${th.name}: place ${i} at tier ${t} changes`);
        assert.ok(d.x >= p.s * T - 2 && d.x + d.w <= p.e * T, `${th.name}: place ${i} at tier ${t} changes within its own place: ${JSON.stringify(d)}`);
      }
    }
    // No tiers at all: the bench as it always was.
    assert.ok(pixels(paintFurniture({ ...bench([0, 0]), tiers: undefined }, th)).equals(Buffer.from(plain.data)));
  }
});

test('where each thing stands: the pothos left of the laptop or monitor, the second screen right of it, the trophy at the front of the right end, the gold keyboard where the keyboard is', () => {
  for (const th of THEME_LIST) {
    const step = (make, t) => changed(paintFurniture(make(t - 1), th).buf, paintFurniture(make(t), th).buf);
    // A buddy's place on the bench (its laptop's tile from x 24: the lid over x 38–57, rows 8–21).
    const ox = PLACES[0].c * T;
    const onBench = (t) => bench([t, 0]);
    const inside = (r, x0, x1, y0, y1, what) => assert.ok(r && r.x >= x0 && r.x + r.w <= x1 && r.y >= y0 && r.y + r.h <= y1, `${th.name} ${what}: ${JSON.stringify(r)}`);
    inside(step(onBench, AT.pothos), ox - 2, ox + 12, 0, 34, 'bench: the pothos left of the laptop, its vines down to the front edge');
    inside(step(onBench, AT.dualScreen), ox + 34, ox + 48, 0, 34, 'bench: the second screen right of the laptop');
    inside(step(onBench, AT.trophy), ox + 36, ox + 48, 20, 34, 'bench: the trophy at the front of the right end');
    inside(step(onBench, AT.goldKeyboard), ox + 12, ox + 36, 22, 25, 'bench: the gold under the lid');
    // A buddy's desk in its room.
    inside(step(big, AT.pothos), 0, 14, 0, 30, 'room: the pothos where the cup stood');
    inside(step(big, AT.dualScreen), 36, 48, 0, 18, 'room: the second screen where the lamp stood');
    inside(step(big, AT.trophy), 36, 48, 12, 23, 'room: the trophy at the front of the right end');
    inside(step(big, AT.goldKeyboard), 12, 36, 15, 18, 'room: the gold under the lid');
    // A project's first bench: the pothos at its left end, the second screen right of every
    // monitor, the trophy at its right end, gold keyboards on the pads.
    const lead = (t) => shared(t, true);
    inside(step(lead, AT.pothos), 0, 12, 0, 41, 'bench: the pothos at the left end');
    const screens = diffSet(paintFurniture(lead(1), th).buf, paintFurniture(lead(2), th).buf);
    for (const p of [0, 1, 2]) assert.ok([...screens].some((k) => { const [x] = k.split(',').map(Number); return x >= p * 48 + 38 && x < p * 48 + 48; }), `${th.name}: a second screen at place ${p}`);
    for (const k of screens) {
      const [x, y] = k.split(',').map(Number);
      assert.ok(x % 48 >= 38 && y >= 4 && y <= 26, `${th.name}: second screens right of the monitors only (${k})`);
    }
    inside(step(lead, AT.trophy), 2 * 48 + 36, 3 * 48, 24, 36, 'bench: the trophy at the right end');
    const keys = diffSet(paintFurniture(lead(3), th).buf, paintFurniture(lead(4), th).buf);
    for (const k of keys) {
      const [x, y] = k.split(',').map(Number);
      assert.ok(x % 48 >= 11 && x % 48 < 33 && y >= 29 && y <= 33, `${th.name}: gold on the keyboards only (${k})`);
    }
    // A project's first desk in the rooms style.
    inside(step((t) => desk(t, true), AT.pothos), 0, 12, 13, 41, 'desk: the pothos where the personal item stood');
    inside(step((t) => desk(t, true), AT.dualScreen), 36, 48, 0, 24, 'desk: the second screen right of the monitor');
    inside(step((t) => desk(t, true), AT.trophy), 36, 48, 22, 33, 'desk: the trophy at the front of the right end');
    inside(step((t) => desk(t, true), AT.goldKeyboard), 14, 33, 26, 31, 'desk: the gold keyboard');
  }
});

test('nothing earned covers a screen, a status light, a laptop’s light or a buddy’s name plate, and nothing is painted outside the sprite', () => {
  // What the runtime draws over each desk (render.js drawFurniture: screens, status lights, a laptop's
  // light and its glow) and the name plate on the front of a buddies' bench (render.js drawLabels:
  // rows 34–48, at most 66 px wide, centred under each buddy).
  const keepOut = (f) => {
    const m = paintFurniture(f, THEMES.light);
    if (f.type === 'buddyBench') return f.places.flatMap((p) => [{ x: p.c * T + 22, y: 12, w: 5, h: 5 }, { x: p.c * T + T - 33, y: 34, w: 66, h: 15 }]);
    if (f.type === 'bigDesk') return [{ x: m.logo.x - 1, y: m.logo.y - 1, w: 5, h: 5 }];
    if (f.type === 'sharedDesk') return Array.from({ length: f.seats }, (_, p) => [{ x: p * 48 + 12, y: 7, w: 24, h: 13 }, { x: p * 48 + 41, y: 37, w: 3, h: 3 }]).flat();
    return [{ ...m.screen }, { x: m.led.x, y: m.led.y, w: 3, h: 3 }];
  };
  const px = PixelBuffer.prototype.px;
  let outside = [];
  PixelBuffer.prototype.px = function (x, y, c) {
    if (c && (x < 0 || y < 0 || x >= this.w || y >= this.h)) outside.push(`${x},${y}`);
    return px.call(this, x, y, c);
  };
  try {
    for (const th of THEME_LIST) {
      for (const d of DESKS) {
        outside = [];
        const plain = paintFurniture(d.make(0), th).buf;
        const before = outside.join(';'); // the wood grain runs off the end of a bench: as it always did
        const kept = keepOut(d.make(0));
        for (const t of [1, 2, 3, 4]) {
          outside = [];
          const now = paintFurniture(d.make(t), th).buf;
          assert.equal(outside.join(';'), before, `${th.name} ${d.name} tier ${t}: nothing painted outside the sprite`);
          for (const k of diffSet(plain, now)) {
            const [x, y] = k.split(',').map(Number);
            for (const r of kept) assert.ok(!meets({ x, y, w: 1, h: 1 }, r), `${th.name} ${d.name} tier ${t}: ${k} is in ${JSON.stringify(r)}`);
          }
        }
      }
    }
  } finally {
    PixelBuffer.prototype.px = px;
  }
});

test('a project’s place has its second screen’s anchor once it has one; a buddy’s place has nothing new to light', () => {
  for (const t of TIERS) {
    const place = paintFurniture({ type: 'sharedPlace', x: 0, y: 0, w: 2, h: 1, tier: t }, THEMES.light);
    const up = paintFurniture(desk(t, false), THEMES.light);
    if (t >= AT.dualScreen) {
      assert.deepEqual(place.screen2, { x: 40, y: 7, w: 6, h: 12 });
      assert.deepEqual(up.screen2, { x: 39, y: 4, w: 6, h: 12 });
    } else {
      assert.equal(place.screen2, undefined);
      assert.equal(up.screen2, undefined);
    }
    // The second screen's rect is the one painted dark on the desk (the bench and the desk).
    if (t >= AT.dualScreen) {
      for (const [sprite, r] of [[paintFurniture(shared(t, false), THEMES.light).buf, place.screen2], [up.buf, up.screen2]]) {
        const at = (x, y) => Array.from(sprite.data.slice((y * sprite.w + x) * 4, (y * sprite.w + x) * 4 + 3)).map((v) => v.toString(16).padStart(2, '0')).join('');
        for (const [x, y] of [[r.x, r.y], [r.x + r.w - 1, r.y + r.h - 1]]) assert.equal('#' + at(x, y), THEMES.light.screenOff);
      }
    }
    assert.deepEqual(Object.keys(paintFurniture({ type: 'buddyPlace', x: 0, y: 0, w: 2, h: 1, tier: t }, THEMES.light)).sort(), ['buf', 'kb', 'logo', 'ox', 'oy']);
  }
});

test('no trophy on a desk that has not earned one: the random things on a buddy’s desk never include it', () => {
  // Gold appears with the trophy (tier 3) and not before, whatever a buddy's random things are.
  const gold = (buf, th) => {
    const tones = th.night ? ['f4d77e', 'd4a232', '946a16'] : ['fff0a3', 'f0bc2e', 'b9850e'];
    let n = 0;
    for (let i = 0; i < buf.data.length; i += 4) if (buf.data[i + 3] && tones.includes([0, 1, 2].map((k) => buf.data[i + k].toString(16).padStart(2, '0')).join(''))) n++;
    return n;
  };
  for (const th of THEME_LIST) {
    for (let v = 1; v < 400; v += 7) {
      const places = [{ s: 1, e: 3, c: 1, v: v * 7919 }, { s: 4, e: 6, c: 4, v: v * 104729 + 3 }];
      for (const t of [0, 1, 2]) assert.equal(gold(paintFurniture(bench([t, t], places), th).buf, th), 0, `${th.name} v ${v} tier ${t}: no gold`);
      const g3 = gold(paintFurniture(bench([3, 3], places), th).buf, th);
      assert.ok(g3 > 0 && gold(paintFurniture(bench([4, 4], places), th).buf, th) > g3, `${th.name} v ${v}: a trophy at 3, more gold at 4`);
    }
    for (const d of DESKS.filter((q) => q.gains.includes(AT.trophy))) {
      assert.equal(gold(paintFurniture(d.make(AT.trophy - 1), th).buf, th), 0, `${th.name} ${d.name}: no gold before the trophy`);
      assert.ok(gold(paintFurniture(d.make(AT.trophy), th).buf, th) > 0, `${th.name} ${d.name}: the trophy`);
    }
  }
});

// ── In the office ──────────────────────────────────────────────────────────────────────────────

const NOW = Date.parse('2026-12-18T16:40:00+08:00');

/** The demo office as the page draws it (its desks have earned every tier: demo.js DEMO_DESKS); `stats: false` without the counts. */
function demoOffice(style = 'open', { stats = true, width = 60 } = {}) {
  const snap = demoSnapshot(0, NOW);
  if (!stats) delete snap.stats;
  const model = buildModel(snap, { now: NOW });
  const layout = buildLayout(model.teams, width, new Map(), { entities: model.entities, style, me: true });
  const helpers = planHelpers(model.entities, layout.desks);
  const folded = new Set([...helpers.folded.values()].flat().map((w) => w.id));
  const present = new Map([...model.entities].filter(([id, e]) => !e.quiet && !folded.has(id)));
  const office = new Office(layout, { now: NOW, seed: 7 });
  office.setQueue(ownerQueue(model, present));
  office.sync(present, NOW);
  let now = NOW;
  for (let i = 0; i < 40; i++) office.tick((now += TICK_MS));
  return { model, layout, office, helpers, now };
}
const stateOf = (o, extra = {}) => ({ reduced: false, office: o.office, model: o.model, tick: 40, now: o.now, bubbles: new Map(), hoverId: null, selectedId: null, xmas: false, t: makeT('zh-CN'), lang: 'zh', arrange: { on: false, sel: null, drag: null, drop: null }, helpers: o.helpers, ...extra });
function drawn(o, theme = THEMES.light, extra = {}) {
  const r = new Renderer(new FakeCanvas());
  r.setTheme(theme);
  r.setLayout(o.layout);
  r.resize(o.layout, 1, 2);
  r.draw(stateOf(o, extra));
  return r;
}
const tierOf = (model, id) => {
  const t = model.teams.find((q) => q.id === id);
  return t && t.desk ? t.desk.tier : 0;
};

test('the demo’s desks: what each buddy’s and project’s desk shows, its first bench or desk with the pothos and trophy, the rest plain', () => {
  for (const style of ['open', 'rooms']) {
    const o = demoOffice(style);
    const r = drawn(o);
    const L = o.layout;
    const tiers = new Set(o.model.teams.filter((t) => t.desk).map((t) => t.desk.tier));
    assert.deepEqual([...tiers].sort(), [0, 1, 2, 3, 4], 'demo.js: every tier on some desk');
    const seen = { buddies: new Set(), leads: new Map() };
    for (const f of L.furniture) {
      const e = r.deskEarned(f);
      const team = o.model.teams.find((t) => t.id === f.teamId);
      if (f.type === 'buddyBench') {
        assert.equal(style, 'open');
        assert.deepEqual(e.tiers, f.places.map((p) => tierOf(o.model, p.teamId)), 'each place its own buddy’s tier');
        for (const p of f.places) seen.buddies.add(p.teamId);
      } else if (f.type === 'bigDesk') {
        if (f.me) assert.equal(e, null, 'the owner’s own desk stays as it is');
        else {
          assert.equal(style, 'rooms');
          assert.deepEqual(e, { tier: tierOf(o.model, f.teamId) });
          seen.buddies.add(f.teamId);
        }
      } else if (['sharedDesk', 'desk', 'sharedPlace'].includes(f.type)) {
        const t = team && team.kind === 'project' ? tierOf(o.model, f.teamId) : 0;
        if (!t) {
          assert.equal(e, null, `${style} ${f.type} of ${f.teamId}: plain (a buddy’s own conversations, the other areas, nothing earned)`);
          continue;
        }
        if (f.type === 'sharedPlace') {
          assert.deepEqual(e, { tier: t });
          continue;
        }
        assert.equal(e.tier, t);
        if (e.lead) {
          assert.ok(!seen.leads.has(f.teamId), `${f.teamId}: one first desk`);
          seen.leads.set(f.teamId, f);
        }
      } else assert.equal(e, null, `${f.type}: nothing earned`);
    }
    // Every buddy's own desk shows its tier; every project with one has one first desk, top left.
    for (const t of o.model.teams.filter((q) => q.kind === 'companion')) assert.ok(seen.buddies.has(t.id), `${style} ${t.id}`);
    for (const t of o.model.teams.filter((q) => q.kind === 'project' && tierOf(o.model, q.id))) {
      const first = seen.leads.get(t.id);
      assert.ok(first, `${style} ${t.id}: a first desk`);
      for (const f of L.furniture) if (f.teamId === t.id && f.type === first.type) assert.ok(f.y > first.y || (f.y === first.y && f.x >= first.x), `${style} ${t.id}: the first is the top-left one`);
    }
    for (const t of o.model.teams.filter((q) => q.kind === 'project' && !tierOf(o.model, q.id))) assert.ok(!seen.leads.has(t.id), `${style} ${t.id}: nothing earned, no pothos or trophy`);
    // Without the counts (an older logic page): every desk as it always was.
    const plain = demoOffice(style, { stats: false });
    const rp = drawn(plain);
    for (const f of plain.layout.furniture) assert.equal(rp.deskEarned(f), null);
  }
});

test('the tier is in every desk sprite’s cache key: a desk is painted again when it earns the next thing, and only then', () => {
  const r = new Renderer(new FakeCanvas());
  r.setTheme(THEMES.light);
  const keys = () => new Set([...r.cache.map.keys()].filter((k) => !k.endsWith('|meta')));
  const cases = [
    [shared(2, false), shared(3, false), '|t2|', '|t3|'],
    [shared(3, false), shared(3, true), '|t3|', '|t3L|'],
    [desk(1, false), desk(4, false), '|t1|', '|t4|'],
    [big(2), big(3), '|t2|', '|t3|'],
    [bench([4, 3]), bench([4, 4]), '|t43|', '|t44|'],
    [{ type: 'sharedPlace', x: 0, y: 0, w: 2, h: 1, tier: 1 }, { type: 'sharedPlace', x: 0, y: 0, w: 2, h: 1, tier: 2 }, '|t1|', '|t2|'],
  ];
  for (const [a, b, ka, kb] of cases) {
    const first = r.furnitureSprite(a);
    assert.equal(r.furnitureSprite({ ...a }), first, `${a.type}: the same tier, the same sprite`);
    const second = r.furnitureSprite(b);
    assert.notEqual(second.meta, first.meta, `${a.type}: another tier, another sprite`);
    assert.ok([...keys()].some((k) => k.startsWith(`f|${a.type}|`) && k.includes(ka)), `${a.type}: ${ka} in its key`);
    assert.ok([...keys()].some((k) => k.startsWith(`f|${b.type}|`) && k.includes(kb)), `${b.type}: ${kb} in its key`);
  }
  // Nothing earned: the key as it always was.
  r.furnitureSprite(shared(0, false));
  r.furnitureSprite(big(0));
  r.furnitureSprite(bench(undefined));
  r.furnitureSprite(desk(0, true));
  for (const k of ['f|sharedDesk||3073000615||6|3|111|light', 'f|bigDesk|down|0||light', 'f|buddyBench||0||7|k|light', 'f|desk|up|12345||light']) assert.ok(keys().has(k), k);
});

test('a new snapshot with a higher count shows the next thing at once, the floor plan unchanged', () => {
  const path = '/Users/demo/Code/docs-site';
  const id = 'project:' + path;
  const at = (n) => {
    const snap = demoSnapshot(0, NOW);
    snap.stats.projects[path] = { n, since: NOW - 12 * 864e5 };
    return buildModel(snap, { now: NOW });
  };
  const o = { ...demoOffice('open'), model: at(DESK_TIERS[0] - 1) };
  const r = drawn(o);
  const benchOf = (L) => L.furniture.find((f) => f.type === 'sharedDesk' && f.teamId === id);
  assert.equal(r.deskEarned(benchOf(o.layout)), null, 'one task short of the pothos: nothing yet');
  // One more task done: the next snapshot's model (the layout is kept: its signature is the same).
  const model = at(DESK_TIERS[0]);
  const again = buildLayout(model.teams, 60, new Map(), { entities: model.entities, style: 'open', me: true });
  assert.equal(again.signature, o.layout.signature);
  r.draw(stateOf({ ...o, model }));
  assert.deepEqual(r.deskEarned(benchOf(o.layout)), { tier: 1, lead: true });
  assert.ok([...r.cache.map.keys()].some((k) => k.startsWith('f|sharedDesk|') && k.includes('|t1L|')), 'its bench painted with the pothos');
});

test('the floor plan is the same whatever the desks have earned: grid, seats, desks, furniture, signature', () => {
  for (const style of ['open', 'rooms']) {
    for (const width of [60, 18]) {
      const a = demoOffice(style, { width }).layout;
      const b = demoOffice(style, { width, stats: false }).layout;
      assert.equal(a.signature, b.signature, `${style} ${width}`);
      assert.ok(Buffer.from(a.grid.cells).equals(Buffer.from(b.grid.cells)), `${style} ${width}: the grid`);
      assert.deepEqual(JSON.stringify(a.furniture), JSON.stringify(b.furniture), `${style} ${width}: the furniture`);
      assert.deepEqual([...a.desks], [...b.desks], `${style} ${width}: the desks`);
      assert.ok(sameSeats(a, b), `${style} ${width}: the same seats`);
      // A buddies' bench knows whose places it has; its key (its shape) does not.
      for (const f of a.furniture.filter((q) => q.type === 'buddyBench')) {
        for (const p of f.places) assert.ok(a.zones.some((z) => z.teamId === p.teamId && z.kind === 'room' && z.x === f.x + p.s), `${style} ${width}: ${p.teamId}`);
        assert.equal(f.key, f.places.map((p) => `${p.s}.${p.e}.${p.c}.${p.v}`).join(','));
      }
    }
  }
});

test('a project’s second screen shows a still page of notes while its person is in, dark when they went home or are offline', () => {
  for (const theme of THEME_LIST) {
    const o = demoOffice('rooms');
    const L = o.layout;
    // The desks of a project with a second screen: who sits at each, and where their second screen is.
    const project = o.model.teams.filter((t) => t.kind === 'project' && tierOf(o.model, t.id) >= AT.dualScreen).sort((a, b) => b.members.length - a.members.length)[0];
    const desks = L.furniture.filter((f) => f.type === 'desk' && f.teamId === project.id && f.owner);
    assert.ok(desks.length >= 2);
    // One of them offline (their computer asleep): their screens are dark.
    const away = desks.map((f) => o.model.entities.get(f.owner)).find((e) => !e.quiet);
    away.status = 'offline';
    const rectOf = (f, r) => {
      const { meta } = r.furnitureSprite({ ...f, variant: 1, ...r.deskEarned(f) });
      return { x: f.x * T + meta.ox + meta.screen2.x, y: f.y * T + meta.oy + meta.screen2.y, w: meta.screen2.w, h: meta.screen2.h };
    };
    const fillsIn = (r, rect) => {
      const out = [];
      let style = null;
      for (const op of r.canvas.ops) {
        if (op.op === 'fillStyle=') style = op.args[0];
        if (op.op === 'fillRect' && meets({ x: op.args[0], y: op.args[1], w: op.args[2], h: op.args[3] }, rect) && op.args[0] >= rect.x && op.args[1] >= rect.y) out.push(`${style}:${op.args.join(',')}`);
      }
      return out;
    };
    const at = (tick, reduced = false) => {
      const r = new Renderer(new FakeCanvas());
      r.setTheme(theme);
      r.setLayout(L);
      r.resize(L, 1, 2);
      r.draw(stateOf(o, { tick, reduced }));
      return r;
    };
    const r0 = at(0);
    const r1 = at(17);
    const r2 = at(29, true);
    let lit = 0;
    for (const f of desks) {
      const e = o.model.entities.get(f.owner);
      const rect = rectOf(f, r0);
      const ops = fillsIn(r0, rect);
      if (e.quiet || e.status === 'offline') assert.equal(ops.length, 0, `${f.owner}: dark`);
      else {
        lit++;
        assert.ok(ops.length >= 3, `${f.owner}: a page of notes`);
        assert.deepEqual(fillsIn(r1, rect), ops, `${f.owner}: the same at another tick`);
        assert.deepEqual(fillsIn(r2, rect), ops, `${f.owner}: the same in reduced motion`);
      }
    }
    assert.ok(lit >= 1 && lit < desks.length, `${theme.name}: some lit, some dark (${lit} of ${desks.length})`);
  }
});

test('the group photo shows what the desks have earned, as the office does', () => {
  for (const style of ['open', 'rooms']) {
    const o = demoOffice(style);
    const from = drawn(o);
    const asked = [];
    const sprite = Renderer.prototype.furnitureSprite;
    Renderer.prototype.furnitureSprite = function (f) {
      if (this !== from) asked.push(f);
      return sprite.call(this, f);
    };
    const canvas = new FakeCanvas();
    try {
      renderPhoto(canvas, { layout: o.layout, from, state: from.lastState, date: new Date(2026, 11, 18) });
    } finally {
      Renderer.prototype.furnitureSprite = sprite;
    }
    // Every desk of every buddy and project with something earned is painted with it in the photo.
    for (const t of o.model.teams.filter((q) => q.desk && q.desk.tier)) {
      const hit = asked.filter((f) => (f.teamId === t.id && f.tier === t.desk.tier) || (f.places && f.places.some((p, i) => p.teamId === t.id && f.tiers && f.tiers[i] === t.desk.tier)));
      assert.ok(hit.length, `${style}: ${t.id} at tier ${t.desk.tier} in the photo`);
    }
    // And the very pixels: the first desk of the project that has earned the most, as paintFurniture
    // paints it (with the variant the office gives it, render.js drawFurniture), is in the photo.
    const best = o.model.teams.filter((t) => t.kind === 'project').sort((a, b) => tierOf(o.model, b.id) - tierOf(o.model, a.id))[0];
    const tier = tierOf(o.model, best.id);
    assert.ok(tier >= AT.trophy && asked.some((f) => f.teamId === best.id && f.lead && f.tier === tier), `${style}: ${best.id}’s pothos and trophy in the photo`);
    const type = style === 'open' ? 'sharedDesk' : 'desk';
    const first = from.leadDesks();
    const f = o.layout.furniture.find((q) => q.type === type && q.teamId === best.id && first.has(q));
    const want = paintFurniture({ ...f, variant: f.variant || (f.owner ? hashStr(f.owner) : f.x * 31 + f.y), tier, lead: true }, THEMES.light).buf;
    const pictures = canvas.ops.filter((op) => op.op === 'drawImage' && op.args[0] instanceof FakeCanvas).map((op) => op.args[0]);
    const match = (c) => c.pixels && c.width === want.w && c.height === want.h && Buffer.from(c.pixels).equals(Buffer.from(want.data));
    assert.ok(pictures.some(match), `${style}: ${best.id}’s first desk, tier ${tier}, in the photo`);
  }
});
