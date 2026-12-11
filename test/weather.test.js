// The seasons outside the north windows and the real moon (owner, 2026-12-11: 「四季天气、真实月相」):
// which season and which summer days rain (weather.js), lightning on rainy nights, the moon's phase
// against known new and full moons (sky.js), and how the window draws them: petals, leaves, rain and
// its drops, puddles, a flash, the moon's lit side; still with reduced motion, none in the rooms style,
// in the group photo too.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { seasonOf, rainyDay, weatherAt, isNight, lightningAt, nextRainyDay, nextLightning, RAIN_CHANCE, FLASH_SLOT_MS, FLASH_CHANCE, FLASH_MS } from '../src/weather.js';
import { moonPhase, overcast, skyAt, SYNODIC_DAYS } from '../src/sky.js';
import { SPRING_FESTIVAL } from '../src/util.js';
import { Renderer } from '../src/render.js';
import { Office } from '../src/behavior.js';
import { buildLayout } from '../src/layout.js';
import { buildModel } from '../src/model.js';
import { demoSnapshot } from '../src/demo.js';
import { THEMES } from '../src/palette.js';
import { makeT } from '../src/i18n.js';
import { renderPhoto } from '../src/photo.js';

const at = (y, mo, d, h = 12, mi = 0, s = 0, ms = 0) => new Date(y, mo - 1, d, h, mi, s, ms);
const DAY = 86400000;

// ── The seasons and the rain ──────────────────────────────────────────────────────────────

test('the seasons by the local date: spring March to May, summer June to August, autumn September to November', () => {
  const cases = [[2, 28, 'winter'], [3, 1, 'spring'], [5, 31, 'spring'], [6, 1, 'summer'], [8, 31, 'summer'], [9, 1, 'autumn'], [11, 30, 'autumn'], [12, 1, 'winter'], [1, 15, 'winter']];
  for (const [m, d, s] of cases) assert.equal(seasonOf(at(2027, m, d)), s, `${m}/${d}`);
});

test('rain on some summer days, decided by the date alone: the same all day, on every window, about a third of them', () => {
  let rainy = 0;
  let days = 0;
  for (const y of [2026, 2027, 2028, 2029]) {
    for (let d = at(y, 6, 1); d.getMonth() <= 7; d = new Date(d.getTime() + DAY)) {
      days++;
      const r = rainyDay(d);
      if (r) rainy++;
      assert.equal(rainyDay(at(y, d.getMonth() + 1, d.getDate(), 0, 1)), r, 'all day');
      assert.equal(rainyDay(at(y, d.getMonth() + 1, d.getDate(), 23, 59)), r);
    }
  }
  const share = rainy / days;
  assert.ok(share > RAIN_CHANCE - 0.1 && share < RAIN_CHANCE + 0.1, `share ${share.toFixed(2)}`);
  for (let m = 1; m <= 12; m++) if (m < 6 || m > 8) for (const d of [1, 10, 20]) assert.equal(rainyDay(at(2027, m, d)), false, `${m}/${d}: not summer`);
  // The two days the acceptance notes name.
  assert.equal(rainyDay(at(2027, 6, 3)), true);
  assert.equal(rainyDay(at(2027, 6, 2)), false);
  assert.deepEqual(weatherAt(at(2027, 6, 3, 15)), { season: 'summer', rain: true });
  assert.deepEqual(weatherAt(at(2027, 4, 10)), { season: 'spring', rain: false });
});

test('lightning only on a rainy night: now and then, two quick pulses and a fade, the same moment everywhere', () => {
  const night = at(2027, 6, 3, 22).getTime();
  assert.equal(isNight(new Date(night)), true);
  assert.equal(isNight(at(2027, 6, 3, 15)), false);
  // An hour of a rainy night, every 10 ms: flashes of FLASH_MS, about FLASH_CHANCE of the slots.
  let flashes = 0;
  let lit = 0;
  let prev = null;
  for (let t = night; t < night + 3600000; t += 10) {
    const f = lightningAt(t);
    if (f && !prev) flashes++;
    if (f) {
      lit += 10;
      assert.ok(f.k >= 0 && f.k <= 1 && f.x >= 0 && f.x < 1);
      assert.deepEqual(lightningAt(t), f, 'the same for the same moment');
    }
    prev = f;
  }
  const slots = 3600000 / FLASH_SLOT_MS;
  assert.ok(flashes >= slots * FLASH_CHANCE * 0.5 && flashes <= slots * FLASH_CHANCE * 1.6, `${flashes} flashes in an hour`);
  assert.ok(Math.abs(lit - flashes * FLASH_MS) <= flashes * 20, 'each lasts FLASH_MS');
  // The pulses of one flash.
  let start = night;
  while (!lightningAt(start)) start += 10;
  while (lightningAt(start - 1)) start -= 1;
  const k = (ms) => (lightningAt(start + ms) || { k: 0 }).k;
  assert.equal(k(0), 1);
  assert.equal(k(80), 1);
  assert.ok(k(120) < 0.3, 'a dark gap');
  assert.ok(k(200) > 0.5 && k(200) < 1, 'the second pulse, dimmer');
  assert.ok(k(400) < k(320), 'fading');
  assert.equal(k(FLASH_MS + 5), 0);
  // None by day on a rainy day, none on a dry night.
  for (let t = at(2027, 6, 3, 14).getTime(); t < at(2027, 6, 3, 15).getTime(); t += 50) assert.equal(lightningAt(t), null);
  for (let t = at(2027, 6, 2, 22).getTime(); t < at(2027, 6, 2, 23).getTime(); t += 50) assert.equal(lightningAt(t), null);
});

// ── The moon ──────────────────────────────────────────────────────────────────────────────

// Independent: the true new moons by Meeus, Astronomical Algorithms ch. 49 (as test/spring.test.js).
const rad = (d) => (d * Math.PI) / 180;
const sin = (d) => Math.sin(rad(d));
function newMoonJde(k) {
  const T = k / 1236.85;
  let jde = 2451550.09766 + 29.530588861 * k + 0.00015437 * T * T - 0.00000015 * T ** 3 + 0.00000000073 * T ** 4;
  const E = 1 - 0.002516 * T - 0.0000074 * T * T;
  const M = 2.5534 + 29.1053567 * k - 0.0000014 * T * T - 0.00000011 * T ** 3;
  const Mp = 201.5643 + 385.81693528 * k + 0.0107582 * T * T + 0.00001238 * T ** 3 - 0.000000058 * T ** 4;
  const F = 160.7108 + 390.67050284 * k - 0.0016118 * T * T - 0.00000227 * T ** 3 + 0.000000011 * T ** 4;
  const Om = 124.7746 - 1.56375588 * k + 0.0020672 * T * T + 0.00000215 * T ** 3;
  jde += -0.4072 * sin(Mp) + 0.17241 * E * sin(M) + 0.01608 * sin(2 * Mp) + 0.01039 * sin(2 * F) + 0.00739 * E * sin(Mp - M)
    - 0.00514 * E * sin(Mp + M) + 0.00208 * E * E * sin(2 * M) - 0.00111 * sin(Mp - 2 * F) - 0.00057 * sin(Mp + 2 * F)
    + 0.00056 * E * sin(2 * Mp + M) - 0.00042 * sin(3 * Mp) + 0.00042 * E * sin(M + 2 * F) + 0.00038 * E * sin(M - 2 * F)
    - 0.00024 * E * sin(2 * Mp - M) - 0.00017 * sin(Om);
  return jde;
}
const jdeToDate = (jde) => new Date((jde - 70 / 86400 - 2440587.5) * DAY);

test('the moon at known moments: full at the lunar eclipses, new at the solar ones', () => {
  for (const iso of ['2025-03-14T06:58Z', '2025-09-07T18:11Z', '2026-03-03T11:33Z', '2026-08-28T04:13Z']) assert.ok(moonPhase(new Date(iso)).lit > 0.998, `${iso} full`);
  for (const iso of ['2024-04-08T18:17Z', '2026-02-17T12:12Z', '2026-08-12T17:46Z', '2027-08-02T10:07Z']) assert.ok(moonPhase(new Date(iso)).lit < 0.002, `${iso} new`);
});

test('the moon over five years: nothing lit at each new moon, full half a month on, waxing between, waning after', () => {
  const k0 = Math.floor((2026 - 2000) * 12.3685);
  for (let k = k0; k < k0 + 62; k++) {
    const nm = jdeToDate(newMoonJde(k)).getTime();
    assert.ok(moonPhase(new Date(nm)).lit < 0.002, `new moon ${new Date(nm).toISOString()}`);
    const full = moonPhase(new Date(nm + (SYNODIC_DAYS / 2) * DAY));
    assert.ok(full.lit > 0.98, `full ${full.lit}`);
    const first = moonPhase(new Date(nm + 7.4 * DAY));
    assert.ok(first.waxing && first.lit > 0.35 && first.lit < 0.65, `first quarter ${first.lit}`);
    const last = moonPhase(new Date(nm + 22.1 * DAY));
    assert.ok(!last.waxing && last.lit > 0.35 && last.lit < 0.65, `last quarter ${last.lit}`);
    const age = moonPhase(new Date(nm + 10 * DAY)).age;
    assert.ok(Math.abs(age - 10) < 1.2, `age ${age}`);
  }
});

test('round about the 15th of the lunar month, unseen on the 1st: the Spring Festival and the Lantern Festival', () => {
  for (const [y, [month, day]] of Object.entries(SPRING_FESTIVAL)) {
    // Noon in Beijing on the first day of the year, and on its 15th.
    const first = Date.UTC(Number(y), month - 1, day, 4);
    assert.ok(moonPhase(new Date(first)).lit < 0.05, `${y}: 初一`);
    assert.ok(moonPhase(new Date(first + 14 * DAY)).lit > 0.93, `${y}: 十五`);
  }
});

test('a rainy sky: greyer, no sun, moon or stars', () => {
  const night = skyAt(at(2026, 12, 24, 22));
  const wet = overcast(night);
  assert.ok(night.moon && night.stars > 0);
  assert.equal(wet.moon, null);
  assert.equal(wet.sun, null);
  assert.equal(wet.stars, 0);
  assert.notEqual(wet.top, night.top);
  const day = overcast(skyAt(at(2027, 6, 3, 12)));
  assert.equal(day.sun, null);
  assert.ok(day.warm <= skyAt(at(2027, 6, 3, 12)).warm);
});

// ── Drawn ─────────────────────────────────────────────────────────────────────────────────

class FakeCanvas {
  constructor(width = 0, height = 0) {
    Object.assign(this, { width, height, style: {}, ops: [] });
  }
  getContext() {
    if (!this.ctx) {
      const canvas = this;
      this.ctx = new Proxy({}, {
        get(t, k) {
          if (k === 'canvas') return canvas;
          if (k === 'measureText') return (s) => ({ width: String(s).length * 6 });
          if (k in t) return t[k];
          return (...a) => canvas.ops.push({ op: String(k), args: a, fill: t.fillStyle, alpha: t.globalAlpha ?? 1 });
        },
        set(t, k, v) {
          t[k] = v;
          return true;
        },
      });
    }
    return this.ctx;
  }
}
globalThis.OffscreenCanvas = FakeCanvas;
globalThis.ImageData = class {
  constructor(data, width, height) {
    Object.assign(this, { data, width, height });
  }
};

/** Run `fn` with the clock at `when` (the window reads the time itself). */
function onClock(when, fn) {
  const RealDate = Date;
  globalThis.Date = class extends RealDate {
    constructor(...a) {
      super(...(a.length ? a : [when]));
    }
    static now() {
      return when;
    }
  };
  try {
    return fn();
  } finally {
    globalThis.Date = RealDate;
  }
}

function scene(style = 'open') {
  const NOW = at(2027, 6, 3, 15).getTime();
  const model = buildModel(demoSnapshot(0, NOW), { now: NOW });
  const layout = buildLayout(model.teams, 60, new Map(), { entities: model.entities, style, me: true });
  const office = new Office(layout, { now: NOW, seed: 7 });
  office.sync(model.entities, NOW);
  const fresh = () => {
    const canvas = new FakeCanvas();
    const r = new Renderer(canvas);
    r.setTheme(THEMES.light);
    r.setLayout(layout);
    r.resize(layout, 1, 1);
    return { canvas, r };
  };
  const draw = (when, over = {}, renderer = null) => onClock(when, () => {
    const { canvas, r } = renderer || fresh();
    canvas.ops = [];
    r.draw({ reduced: false, office, model, tick: 8, now: when, bubbles: new Map(), hoverId: null, selectedId: null, xmas: false, t: makeT('zh-CN'), lang: 'zh', arrange: { on: false }, helpers: null, weather: weatherAt(new Date(when)), ...over });
    return { ops: canvas.ops, r, canvas };
  });
  return { layout, office, model, fresh, draw };
}

/** What one frame draws in the panes after the window (the clip), up to its restore: [ops]. */
function inPanes(ops) {
  const out = [];
  let on = false;
  for (const o of ops) {
    if (o.op === 'clip') on = true;
    else if (o.op === 'restore' && on) {
      on = false;
      continue;
    }
    if (on && o.op === 'fillRect') out.push(o);
  }
  return out;
}
const PETALS = new Set(['#f7a8c4', '#f48fb1', '#fbc4d6', '#f29ab9']);
const LEAVES = new Set(['#e0823a', '#c9513a', '#e8b33f', '#a7683a', '#d8692f']);

test('spring petals and autumn leaves drift past the glass, in its panes, moving; still with reduced motion', () => {
  const s = scene();
  for (const [when, colours, name] of [[at(2027, 4, 10, 14).getTime(), PETALS, 'petals'], [at(2027, 10, 20, 15).getTime(), LEAVES, 'leaves']]) {
    const frame = s.draw(when);
    const bits = inPanes(frame.ops).filter((o) => colours.has(o.fill));
    assert.ok(bits.length > 40, `${name}: ${bits.length}`);
    // Clipped to the panes of the glass and nothing else (the mullions and the transom in front).
    const panes = frame.r.viewPanes.panes;
    const clip = frame.ops.findIndex((o) => o.op === 'clip');
    assert.deepEqual(frame.ops.slice(0, clip).filter((o) => o.op === 'rect').slice(-panes.length).map((o) => o.args), panes.map((p) => [p.x, p.y, p.w, p.h]));
    const later = inPanes(s.draw(when + 2000).ops).filter((o) => colours.has(o.fill));
    const moved = later.filter((o, i) => bits[i] && (o.args[0] !== bits[i].args[0] || o.args[1] !== bits[i].args[1])).length;
    assert.ok(moved > later.length * 0.7, `${name} move`);
    assert.equal(inPanes(s.draw(when, { reduced: true }).ops).filter((o) => colours.has(o.fill)).length, 0, `${name}: none drift with reduced motion`);
  }
});

test('a rainy day: rain beyond the glass, drops on it, puddles in the street; drops still and no rain with reduced motion; a dry day has none', () => {
  const s = scene();
  const wet = at(2027, 6, 3, 15).getTime();
  const streaks = (ops) => inPanes(ops).filter((o) => o.fill === '#d6e0ec');
  const drops = (ops) => inPanes(ops).filter((o) => o.fill === '#f2f7fc');
  const frame = s.draw(wet);
  assert.ok(streaks(frame.ops).length > 100, 'rain');
  assert.ok(drops(frame.ops).length > 10, 'drops on the glass');
  const still = s.draw(wet, { reduced: true });
  assert.equal(streaks(still.ops).length, 0, 'no rain falling with reduced motion');
  assert.ok(drops(still.ops).length > 10);
  const key = (o) => o.args.join(',');
  assert.deepEqual(drops(s.draw(wet + 5000, { reduced: true }).ops).map(key), drops(still.ops).map(key), 'and they stay put');
  assert.equal(streaks(s.draw(at(2027, 6, 2, 15).getTime()).ops).length, 0, 'a dry day');
  // Puddles: the window of a rainy day differs from a dry one's at the street (cached layer, its own canvas).
  const layer = (when, weather) => onClock(when, () => {
    const { r } = s.fresh();
    const c = r.windowLayer(false, false, weather);
    const street = c.ops.filter((o) => o.op === 'fillRect' && o.args[1] >= r.viewPanes.bottom - 3 && o.args[1] < r.viewPanes.bottom);
    return { street: street.length, puddles: street.filter((o) => o.args[1] === r.viewPanes.bottom - 2 && o.alpha === 0.75 && o.args[2] >= 7).length };
  });
  const rainy = layer(wet, { season: 'summer', rain: true });
  const dry = layer(wet, { season: 'summer', rain: false });
  assert.ok(rainy.street > dry.street + 10, 'a wet street');
  assert.ok(rainy.puddles >= 5 && dry.puddles === 0, `puddles shining in it (${rainy.puddles})`);
});

test('lightning on a rainy night lights the panes for a moment, a thin bolt in its brightest part; never with reduced motion', () => {
  const s = scene();
  let t = at(2027, 6, 3, 22).getTime();
  while (!(lightningAt(t) && lightningAt(t).k === 1)) t += 10;
  const flash = (ops) => inPanes(ops).filter((o) => o.fill === '#dfe7ff');
  const bolt = (ops) => inPanes(ops).filter((o) => o.fill === '#f4f7ff');
  const lit = s.draw(t);
  assert.ok(flash(lit.ops).length >= lit.r.viewPanes.panes.length, 'every pane lit');
  assert.ok(flash(lit.ops).every((o) => o.alpha <= 0.3), 'restrained');
  assert.ok(bolt(lit.ops).length >= 3, 'a bolt');
  assert.equal(flash(s.draw(t, { reduced: true }).ops).length, 0, 'reduced motion');
  assert.equal(flash(s.draw(t + 3000).ops).length + bolt(s.draw(t + 3000).ops).length, 0, 'gone a moment later');
});

test("the moon as it is that night: full and round, half lit on the right waxing and on the left waning, none at the new moon", () => {
  const s = scene();
  const moonRows = (when) => onClock(when, () => {
    const { r } = s.fresh();
    const ops = r.windowLayer(false, true, weatherAt(new Date(when))).ops;
    const lit = ops.filter((o) => o.op === 'fillRect' && o.fill === '#f3f0dc' && o.alpha === 1 && o.args[3] === 1);
    // Its faint dark side: the whole disc, row by row (the widest row gives its middle).
    const disc = ops.filter((o) => o.op === 'fillRect' && o.alpha > 0.15 && o.alpha < 0.2 && o.args[3] === 1);
    return { lit, disc };
  });
  const middle = (disc) => {
    const widest = disc.reduce((a, b) => (b.args[2] > a.args[2] ? b : a));
    return widest.args[0] + widest.args[2] / 2;
  };
  const full = moonRows(at(2026, 12, 24, 22).getTime());
  assert.ok(full.lit.length >= 10, 'a full moon');
  const mid = middle(full.disc);
  const span = (rows) => [Math.min(...rows.map((o) => o.args[0])), Math.max(...rows.map((o) => o.args[0] + o.args[2]))];
  const [a, b] = span(full.lit.slice(0, 11));
  assert.ok(a < mid - 3 && b > mid + 3, 'lit across');
  const wax = moonRows(at(2026, 12, 17, 22, 30).getTime());
  const wm = middle(wax.disc);
  assert.ok(wax.lit.length && wax.lit.slice(0, 11).every((o) => o.args[0] >= wm - 1.5), 'waxing: lit on the right');
  const wane = moonRows(at(2026, 12, 30, 23, 30).getTime());
  const nm = middle(wane.disc);
  assert.ok(wane.lit.length && wane.lit.slice(0, 11).every((o) => o.args[0] + o.args[2] <= nm + 1.5), 'waning: lit on the left');
  const none = moonRows(at(2027, 1, 7, 22).getTime());
  assert.equal(none.lit.length + none.disc.length, 0, 'the new moon is not to be seen');
  // A rainy night hides it behind the clouds.
  const cloudy = onClock(at(2027, 7, 18, 22).getTime(), () => s.fresh().r.windowLayer(false, false, { season: 'summer', rain: true }).ops);
  assert.equal(cloudy.filter((o) => o.fill === '#f3f0dc').length, 0, 'behind rain clouds (a full moon that night)');
});

test('no weather in the rooms style (no windows), and the group photo has the weather of the moment', () => {
  const rooms = scene('rooms');
  const when = at(2027, 6, 3, 15).getTime();
  assert.equal(rooms.layout.windows.length, 0);
  const ops = rooms.draw(when).ops;
  assert.equal(ops.filter((o) => o.op === 'fillRect' && (o.fill === '#d6e0ec' || o.fill === '#f2f7fc' || PETALS.has(o.fill))).length, 0);
  const s = scene();
  const spring = at(2027, 4, 10, 14).getTime();
  const { r } = s.draw(spring);
  const photo = onClock(spring, () => {
    const c = new FakeCanvas();
    renderPhoto(c, { layout: s.layout, from: r, state: r.lastState, date: new Date(spring) });
    return c.ops;
  });
  assert.ok(photo.filter((o) => o.op === 'fillRect' && PETALS.has(o.fill)).length > 40, 'petals in the photo');
});

test('the page tells the office the weather of the moment with every frame', async () => {
  const { App } = await import('../src/app.js');
  const seen = [];
  const ctx = {
    office: {}, renderer: { draw: (st) => seen.push(st) }, reducedMotion: false, model: null, tick: 0, bubbles: new Map(), hoverId: null, selectedId: null,
    _xmasOn: () => false, _springOn: () => false, _newYearState: () => ({}), _newcomerState: () => ({}), t: makeT('zh-CN'), _l: () => 'zh', arrange: null, helpers: null,
  };
  for (const [when, want] of [[at(2027, 6, 3, 15), { season: 'summer', rain: true }], [at(2027, 6, 2, 15), { season: 'summer', rain: false }], [at(2027, 4, 10, 14), { season: 'spring', rain: false }], [at(2027, 10, 20), { season: 'autumn', rain: false }], [at(2027, 1, 20), { season: 'winter', rain: false }]]) {
    onClock(when.getTime(), () => App.prototype._paint.call(ctx, when.getTime()));
    assert.deepEqual(seen.at(-1).weather, want, when.toDateString());
  }
});

test('for the demo clock: the next rainy day, the next flash of lightning, and the full-moon evening it picks is a real full moon', async () => {
  const { demoTimeAt } = await import('../src/democlock.js');
  // The next rainy day: a summer day that rains, none before it.
  for (const from of [at(2026, 12, 11), at(2027, 7, 15, 16), at(2027, 8, 31, 23), at(2028, 6, 1)]) {
    const day = nextRainyDay(from.getTime());
    assert.ok(day && rainyDay(new Date(day)), from.toDateString());
    assert.equal(new Date(day).getHours(), 0);
    for (let t = new Date(from.getFullYear(), from.getMonth(), from.getDate()).getTime(); t < day; t += DAY) assert.equal(rainyDay(new Date(t + 12 * 3600000)), false);
  }
  // The next flash: lightning then, none between.
  const from = at(2027, 6, 3, 21).getTime();
  const flash = nextLightning(from);
  assert.ok(flash >= from && lightningAt(flash) && lightningAt(flash).k === 1);
  for (let t = from; t < flash; t += 10) assert.equal(lightningAt(t), null);
  assert.equal(nextLightning(at(2027, 6, 2, 21).getTime(), 3600000), null, 'a dry night');
  // The demo's full-moon evening (a mean full moon, democlock.js) is round by the real phase too.
  let now = at(2026, 12, 11, 15).getTime();
  for (let i = 0; i < 25; i++) {
    const t = demoTimeAt('fullMoon', now);
    assert.ok(moonPhase(new Date(t)).lit > 0.98, new Date(t).toDateString());
    now = t + 2 * DAY;
  }
});

