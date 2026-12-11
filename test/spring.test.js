// Spring Festival decorations (owner, 2026-12-10: 「春节装饰：和 12 月的圣诞装饰一样，到日子自动出现，也能关：
// 红灯笼、福字、春联、年货，每人一条红围巾」, 「可以和圣诞一样提前半个月左右就开始装饰」): the days (a table of New
// Year dates checked here against the sky), the switch, the scarves, and what the office draws.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SPRING_FESTIVAL, SPRING_BEFORE, SPRING_AFTER, springFestivalOf, isSpringFestival, springOn, isDecember } from '../src/util.js';
import { prefsFromStore, prefsToStore, App } from '../src/app.js';
import { MORE_ITEMS, chipTip, menuItem } from '../src/tips.js';
import { makeT } from '../src/i18n.js';
import { paintCharacter, paintCat, greyLook } from '../src/sprites.js';
import { THEMES, lookFor, companionLook, HAIR_STYLES } from '../src/palette.js';
import { Renderer, paintCustomLook, figureNeck, SCARF_NECK } from '../src/render.js';
import { PixelBuffer, CHAR_W, CHAR_H } from '../src/sprites.js';
import { SLOTS, SLOT_COUNT, STAND } from '../src/custom.js';
import { BUDDY_LOOKS, presetById } from '../src/lookpresets.js';
import { decodeLook } from '../src/customstore.js';
import { buildModel } from '../src/model.js';
import { buildLayout } from '../src/layout.js';
import { Office, TICK_MS } from '../src/behavior.js';
import { demoSnapshot } from '../src/demo.js';
import { planHelpers } from '../src/helpers.js';

const RED = '#c8202c'; // the scarf
const GOLD = '#f2c14e'; // its fringe
const colours = (buf) => {
  const out = new Set();
  for (let i = 0; i < buf.data.length; i += 4) if (buf.data[i + 3]) out.add('#' + [0, 1, 2].map((k) => buf.data[i + k].toString(16).padStart(2, '0')).join(''));
  return out;
};
const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);

// ── The days ──────────────────────────────────────────────────────────────────────────────────

// An independent check of the table: the New Year is the Beijing-time day of the second new moon
// after the December solstice (the eleventh month holds the solstice), the third in 2034 (2033 has a
// leap eleventh month). New moons and the solstice by Meeus, Astronomical Algorithms ch. 49 and 27.
const rad = (d) => (d * Math.PI) / 180;
const sin = (d) => Math.sin(rad(d));
function newMoon(k) {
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
    - 0.00024 * E * sin(2 * Mp - M) - 0.00017 * sin(Om) - 0.00007 * sin(Mp + 2 * M) + 0.00004 * sin(2 * Mp - 2 * F)
    + 0.00004 * sin(3 * M) + 0.00003 * sin(Mp + M - 2 * F) + 0.00003 * sin(2 * Mp + 2 * F) - 0.00003 * sin(Mp + M + 2 * F)
    + 0.00003 * sin(Mp - M + 2 * F) - 0.00002 * sin(Mp - M - 2 * F) - 0.00002 * sin(3 * Mp + M) + 0.00002 * sin(4 * Mp);
  const A = [[299.77 + 0.107408 * k - 0.009173 * T * T, 325], [251.88 + 0.016321 * k, 165], [251.83 + 26.651886 * k, 164], [349.42 + 36.412478 * k, 126], [84.66 + 18.206239 * k, 110], [141.74 + 53.303771 * k, 62], [207.14 + 2.453732 * k, 60], [154.84 + 7.30686 * k, 56], [34.52 + 27.261239 * k, 47], [207.19 + 0.121824 * k, 42], [291.34 + 1.844379 * k, 40], [161.72 + 24.198154 * k, 37], [239.56 + 25.513099 * k, 35], [331.55 + 3.592518 * k, 23]];
  for (const [a, c] of A) jde += (c / 1e6) * sin(a);
  return jde;
}
function decemberSolstice(y) {
  const Y = (y - 2000) / 1000;
  const jde0 = 2451900.05952 + 365242.74049 * Y - 0.06223 * Y * Y - 0.00823 * Y ** 3 + 0.00032 * Y ** 4;
  const T = (jde0 - 2451545) / 36525;
  const W = 35999.373 * T - 2.47;
  const dl = 1 + 0.0334 * Math.cos(rad(W)) + 0.0007 * Math.cos(rad(2 * W));
  const S = [[485, 324.96, 1934.136], [203, 337.23, 32964.467], [199, 342.08, 20.186], [182, 27.85, 445267.112], [156, 73.14, 45036.886], [136, 171.52, 22518.443], [77, 222.54, 65928.934], [74, 296.72, 3034.906], [70, 243.58, 9037.513], [58, 119.81, 33718.147], [52, 297.17, 150.678], [50, 21.02, 2281.226], [45, 247.54, 29929.562], [44, 325.15, 31555.956], [29, 60.93, 4443.417], [18, 155.12, 67555.328], [17, 288.79, 4562.452], [16, 198.04, 62894.029], [14, 199.76, 31436.921], [12, 95.39, 14577.848], [12, 287.11, 31931.756], [12, 320.81, 34777.259], [9, 227.73, 1222.114], [8, 15.45, 16859.074]].reduce((s, [a, b, c]) => s + a * Math.cos(rad(b + c * T)), 0);
  return jde0 + (0.00001 * S) / dl;
}
/** The Beijing-time calendar day of a moment (Julian Ephemeris Day, ΔT about 70 s), as 'YYYY-MM-DD'. */
const beijingDay = (jde) => new Date((jde - 70 / 86400 - 2440587.5) * 86400000 + 8 * 3600000).toISOString().slice(0, 10);

test('the New Year table: 2027 to 2050, each the Beijing day of the new moon that starts the first month', () => {
  const years = Object.keys(SPRING_FESTIVAL).map(Number);
  assert.deepEqual(years, Array.from({ length: 24 }, (_, i) => 2027 + i), 'every year from 2027, past 2040');
  for (const y of years) {
    const solstice = beijingDay(decemberSolstice(y - 1));
    let k = Math.floor((y - 1 - 2000) * 12.3685 + 11.5);
    while (beijingDay(newMoon(k)) <= solstice) k++; // the eleventh month's new moon
    const want = beijingDay(newMoon(k + (y === 2034 ? 2 : 1)));
    const { month, day } = springFestivalOf(y);
    assert.equal(`${y}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`, want, `${y}`);
  }
  // As published: the years whose new moon falls by midnight in Beijing, and 2034.
  assert.deepEqual(springFestivalOf(2027), { month: 2, day: 6 }); // the new moon at 23:56
  assert.deepEqual(springFestivalOf(2030), { month: 2, day: 3 }); // at 00:07
  assert.deepEqual(springFestivalOf(2034), { month: 2, day: 19 });
  assert.deepEqual(springFestivalOf(2040), { month: 2, day: 12 });
  assert.equal(springFestivalOf(2026), null);
  assert.equal(springFestivalOf(2051), null);
});

test('the decorations are up from 15 days before the New Year to the Lantern Festival, both days included, every year', () => {
  assert.equal(SPRING_BEFORE, 15);
  assert.equal(SPRING_AFTER, 14); // 正月十五 is 14 days after 正月初一
  for (const [y, [m, d]] of Object.entries(SPRING_FESTIVAL)) {
    const at = (n, h = 12, min = 0) => new Date(Number(y), m - 1, d + n, h, min);
    assert.equal(isSpringFestival(at(-16, 23, 59)), false, `${y}: the day before`);
    assert.equal(isSpringFestival(at(-15, 0, 0)), true, `${y}: the first day, from midnight`);
    assert.equal(isSpringFestival(at(0)), true, `${y}: the New Year`);
    assert.equal(isSpringFestival(at(14, 23, 59)), true, `${y}: the Lantern Festival, to its end`);
    assert.equal(isSpringFestival(at(15, 0, 0)), false, `${y}: the day after`);
    // Never in December, so never with the Christmas decorations; and only with the switch on.
    for (let n = -15; n <= 14; n++) assert.equal(isDecember(at(n)), false, `${y} ${n}`);
    assert.equal(springOn(true, at(0)), true);
    assert.equal(springOn(false, at(0)), false);
    assert.equal(springOn(true, at(20)), false);
  }
  // 2027: 22 January to 20 February.
  assert.equal(isSpringFestival(new Date(2027, 0, 21)), false);
  assert.equal(isSpringFestival(new Date(2027, 0, 22)), true);
  assert.equal(isSpringFestival(new Date(2027, 1, 20)), true);
  assert.equal(isSpringFestival(new Date(2027, 1, 21)), false);
  // Outside the table: none.
  assert.equal(isSpringFestival(new Date(2026, 1, 17)), false);
  assert.equal(isSpringFestival(new Date(2051, 1, 11)), false);
  assert.equal(isSpringFestival(new Date(2026, 11, 10)), false);
});

// ── The switch ────────────────────────────────────────────────────────────────────────────────

test('the switch is saved with the others and read back, on by default; it is in More only in its days', () => {
  const defaults = { xmas: true, spring: true, demo: false, hideQuiet: false, order: [], lang: null, style: 'open', styleChosen: false, seen: [] };
  const fresh = prefsFromStore({}, defaults);
  assert.equal(fresh.spring, true, 'on by default');
  assert.equal(prefsToStore(fresh).spring, true, 'saved like December\'s');
  const off = prefsFromStore(JSON.parse(JSON.stringify(prefsToStore({ ...fresh, spring: false }))), defaults);
  assert.equal(off.spring, false, 'off read back');
  assert.equal(off.xmas, true, 'the other switches as they were');
  assert.equal(prefsToStore({ ...off, xmas: false }).spring, false, 'kept when another switch is saved');
  for (const odd of ['false', 0, null, {}, [true]]) assert.equal(prefsFromStore({ spring: odd }, defaults).spring, true, String(odd));
  // In the More menu after December's and the New Year's (the holidays in the order of the year),
  // saying how it is set and what it hangs up.
  assert.deepEqual(['xmasToggle', 'newYearToggle', 'springToggle'].map((id) => MORE_ITEMS.indexOf(id) - MORE_ITEMS.indexOf('xmasToggle')), [0, 1, 2]);
  const zh = makeT('zh-CN');
  const en = makeT('en');
  assert.deepEqual([menuItem('springToggle', { spring: true }, zh).role, menuItem('springToggle', { spring: true }, zh).checked, menuItem('springToggle', { spring: true }, zh).state], ['menuitemcheckbox', true, '开']);
  assert.equal(menuItem('springToggle', { spring: false }, en).state, 'Off');
  assert.equal(menuItem('springToggle', { spring: true }, zh).label, '春节装饰');
  assert.match(chipTip('springToggle', { spring: true }, zh).body, /灯笼.*春联.*福.*年货.*围巾.*元宵/);
  assert.match(chipTip('springToggle', { spring: true }, en).body, /lanterns.*couplets.*fu.*scarf.*Lantern Festival/);
  assert.match(chipTip('springToggle', { spring: false }, zh).click, /打开/);
  // The menu has it only in the days (as December's only in December).
  const app = new App({ mode: 'standalone' });
  const RealDate = Date;
  const on = (when, fn) => {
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
  };
  assert.equal(on(new RealDate(2027, 1, 1, 15).getTime(), () => app._menuHas('springToggle')), true);
  assert.equal(on(new RealDate(2027, 1, 1, 15).getTime(), () => app._menuHas('xmasToggle')), false);
  assert.equal(on(new RealDate(2026, 11, 10, 15).getTime(), () => app._menuHas('springToggle')), false);
  assert.equal(on(new RealDate(2027, 2, 10, 15).getTime(), () => app._menuHas('springToggle')), false);
  app.prefs.spring = false;
  assert.equal(on(new RealDate(2027, 1, 1, 15).getTime(), () => app._springOn()), false, 'switched off: nothing');
  app.prefs.spring = true;
  assert.equal(on(new RealDate(2027, 1, 1, 15).getTime(), () => app._springOn()), true);
});

// ── Red scarves ───────────────────────────────────────────────────────────────────────────────

test('everyone wears a red scarf with a gold fringe in every view and pose; grey when offline; none otherwise', () => {
  const th = THEMES.light;
  const looks = [lookFor(11, 'companion', 0), lookFor(22, 'task'), lookFor(33, 'worker'), lookFor(44, 'session'), ...HAIR_STYLES.map((style) => ({ ...lookFor(55, 'task'), style }))];
  const poses = [['stand', 'down'], ['walk', 'left'], ['walk', 'up'], ['sitBack', 'up'], ['sitFront', 'down'], ['sitSide', 'left'], ['sitSofa', 'down'], ['nap', 'down'], ['kneel', 'left'], ['chat', 'right'], ['reach', 'up']];
  for (const look of looks) {
    for (const [pose, facing] of poses) {
      const on = colours(paintCharacter(look, pose, facing, 0, { scarf: true, theme: th }));
      const off = colours(paintCharacter(look, pose, facing, 0, { theme: th }));
      assert.ok(on.has(RED) && on.has(GOLD), `${look.style} ${pose} ${facing}: red with gold`);
      assert.ok(!off.has(RED), `${look.style} ${pose} ${facing}: no scarf when off`);
      const grey = colours(paintCharacter(greyLook(look, th), pose, facing, 0, { scarf: true, greyScarf: true, theme: th }));
      assert.ok(!grey.has(RED) && !grey.has(GOLD), `${pose} ${facing}: grey when offline`);
    }
  }
  // With the December hat too (never at once by the dates, but each stays whole if both were on).
  const both = colours(paintCharacter(looks[0], 'stand', 'down', 0, { scarf: true, hat: true, theme: th }));
  assert.ok(both.has(RED) && both.has('#a3242c'), 'scarf and hat');
  // Not the error sign's red.
  assert.notEqual(RED, THEMES.light.status.error);
  assert.notEqual(RED, THEMES.dark.status.error);
});

test('the neck a custom figure is given: where the code-drawn people wear their scarf', () => {
  for (const style of HAIR_STYLES) for (const accessory of ['none', 'glasses', 'headphones', 'visor']) {
    const look = { ...lookFor(5, 'task'), style, accessory };
    const n = figureNeck(paintCharacter(look, 'stand', 'down', 0, { theme: THEMES.light }));
    assert.equal(n.row, SCARF_NECK.down.row, `${style} ${accessory}`);
  }
  // A figure without a narrow neck: where the head meets the body.
  const b = new PixelBuffer(CHAR_W, CHAR_H);
  b.rect(7, 2, 10, 12, '#e8b48a');
  b.rect(6, 14, 12, 12, '#3f6fd1');
  b.rect(8, 26, 3, 8, '#2f3442');
  b.rect(13, 26, 3, 8, '#2f3442');
  assert.equal(figureNeck(b).row, 13);
  assert.equal(figureNeck(new PixelBuffer(CHAR_W, CHAR_H)), null);
});

test('a custom look wears the very same scarf at its own neck: the buddies\' looks exactly as the buddies, every pose, light and dark, mirrored', async () => {
  for (const b of BUDDY_LOOKS) {
    const d = await decodeLook(presetById(b.id).look);
    const look = { frames: d.frames, outlined: d.outlined, heads: {} };
    const buddy = companionLook(b.buddy[0], b.buddy[1]);
    for (const theme of [THEMES.light, THEMES.dark]) {
      for (let s = 0; s < SLOT_COUNT; s++) {
        const sl = SLOTS[s];
        const code = paintCharacter(buddy, sl.pose, sl.facing, sl.frame, { gesture: sl.gesture, eyes: sl.eyes, theme, scarf: true }).outline(theme.outline);
        assert.ok(same(paintCustomLook(look, s, { theme, scarf: true }).data, code.data), `${b.id} ${theme.name} slot ${s} (${sl.pose} ${sl.facing})`);
      }
      const right = paintCustomLook(look, 20, { mirror: true, theme, scarf: true });
      assert.ok(same(right.data, paintCharacter(buddy, 'walk', 'right', 0, { theme, scarf: true }).outline(theme.outline).data), `${b.id} ${theme.name} facing right`);
      // Offline: the grey scarf.
      const grey = colours(paintCustomLook(look, 0, { theme, scarf: true, grey: true }));
      assert.ok(!grey.has(RED), `${b.id} offline`);
    }
  }
  // 雨衣女孩 (drawn by hand, a raincoat): a scarf in every pose, inside the picture.
  const d = await decodeLook(presetById('raincoat').look);
  const rain = { frames: d.frames, outlined: d.outlined, heads: {} };
  for (let s = 0; s < SLOT_COUNT; s++) {
    const on = paintCustomLook(rain, s, { theme: THEMES.light, scarf: true });
    const off = paintCustomLook(rain, s, { theme: THEMES.light });
    assert.ok(colours(on).has(RED) && !colours(off).has(RED), `raincoat slot ${s}`);
    const bb = on.bounds();
    assert.ok(bb.x >= 0 && bb.y >= 0 && bb.x + bb.w <= CHAR_W && bb.y + bb.h <= CHAR_H);
  }
});

test('a picture that kept its own outline gets the office\'s round the scarf where it stands out', () => {
  const INK = '#141414';
  const frames = new Array(SLOT_COUNT).fill(null);
  for (const facing of ['down', 'up', 'left']) {
    const b = new PixelBuffer(CHAR_W, CHAR_H);
    b.rect(8, 6, 8, 11, '#e8b48a'); // head
    b.rect(10, 17, 4, 2, '#e8b48a'); // a thin neck
    b.rect(9, 19, 6, 8, '#3f6fd1'); // and a slim body, narrower than the scarf
    b.rect(9, 27, 2, 6, '#2f3442');
    b.rect(13, 27, 2, 6, '#2f3442');
    frames[STAND[facing]] = b.outline(INK);
  }
  const look = { frames, outlined: true, heads: {} };
  const th = THEMES.light;
  const worn = paintCustomLook(look, 0, { theme: th, scarf: true });
  const at = (x, y) => '#' + [0, 1, 2].map((k) => worn.data[(y * CHAR_W + x) * 4 + k].toString(16).padStart(2, '0')).join('');
  // The scarf is wider than the neck: the office's outline where it sticks out past the figure.
  let red = 0;
  let inked = 0;
  for (let y = 0; y < CHAR_H; y++) for (let x = 0; x < CHAR_W; x++) {
    if (at(x, y) !== RED) continue;
    red++;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const i = ((y + dy) * CHAR_W + x + dx) * 4;
      if (worn.data[i + 3] && at(x + dx, y + dy) === th.outline) inked++;
    }
  }
  assert.ok(red > 10, 'the scarf is on');
  assert.ok(inked > 0, 'outlined where it stands out');
});

test('the cat wears the Spring Festival\'s scarf: red with gold, not December\'s white', () => {
  const th = THEMES.light;
  for (const pose of ['walk', 'sit', 'sleep']) {
    const spring = colours(paintCat(pose, 'left', 0, th, { scarf: 'spring' }));
    const xmas = colours(paintCat(pose, 'left', 0, th, { scarf: true }));
    assert.ok(spring.has(RED) && spring.has(GOLD), `${pose}: red and gold`);
    assert.ok(xmas.has('#a3242c') && xmas.has('#fbf8f2') && !xmas.has(GOLD), `${pose}: December as it was`);
  }
});

// ── In the office ─────────────────────────────────────────────────────────────────────────────

/** A canvas that keeps a list of what was drawn on it (no DOM in these tests). */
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
          return (...a) => canvas.ops.push([String(k), ...a.map((v) => (v instanceof FakeCanvas ? 'canvas' : v))]);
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
class FakeImageData {
  constructor(data, width, height) {
    Object.assign(this, { data, width, height });
  }
}

const NOW = new Date(2027, 1, 1, 15).getTime();

function officeOf(style) {
  const model = buildModel(demoSnapshot(0, NOW), { now: NOW });
  const layout = buildLayout(model.teams, 60, new Map(), { entities: model.entities, style });
  const helpers = planHelpers(model.entities, layout.desks);
  const office = new Office(layout, { now: NOW, seed: 7 });
  office.sync(model.entities, NOW);
  let now = NOW;
  for (let i = 0; i < 20; i++) office.tick((now += TICK_MS));
  return { model, layout, helpers, office, now };
}

function drawn(o, style, { spring = false, xmas = false } = {}) {
  globalThis.OffscreenCanvas = FakeCanvas;
  globalThis.ImageData = FakeImageData;
  const canvas = new FakeCanvas();
  const r = new Renderer(canvas);
  r.setTheme(THEMES.light);
  r.setLayout(o.layout);
  r.resize(o.layout, 1, 2);
  const types = [];
  const at = r.drawFurnitureAt.bind(r);
  r.drawFurnitureAt = (f, dx) => {
    types.push(f.type);
    return at(f, dx);
  };
  const RealDate = Date;
  globalThis.Date = class extends RealDate {
    constructor(...a) {
      super(...(a.length ? a : [NOW]));
    }
    static now() {
      return NOW;
    }
  };
  try {
    r.draw({ reduced: false, office: o.office, model: o.model, tick: 40, now: o.now, bubbles: new Map(), hoverId: null, selectedId: null, xmas, spring, t: makeT('zh-CN'), lang: 'zh', arrange: { on: false, sel: null, drag: null, drop: null }, helpers: o.helpers });
  } finally {
    globalThis.Date = RealDate;
  }
  const text = canvas.ops.filter((op) => op[0] === 'fillText').map((op) => op[1]).join('');
  return { canvas, r, types, text };
}

test('in the office, both styles: lanterns, couplets and the fu sign at the door, the New Year table where the big tree stands, kumquats by the door; nothing of it otherwise', () => {
  for (const style of ['open', 'rooms']) {
    const o = officeOf(style);
    const on = drawn(o, style, { spring: true });
    const off = drawn(o, style);
    // The front door: its couplets, the banner and the fu sign (upside down), written out.
    for (const ch of '春回大地福满人间万象更新') assert.ok(on.text.includes(ch), `${style}: ${ch}`);
    assert.ok(!/[春福]/.test(off.text), `${style}: no couplets when off`);
    // The New Year table in the main lounge's corner, kumquats either side of the front door.
    assert.ok(on.types.includes('newYearTable') && !on.types.includes('treeSpot'), `${style}: the New Year table`);
    assert.equal(on.types.filter((t) => t === 'kumquat').length, 2, `${style}: two kumquat trees`);
    assert.ok(off.types.includes('treeSpot') && !off.types.includes('newYearTable') && !off.types.includes('kumquat'), `${style}: the potted plant as ever`);
    // More is drawn: the lanterns and the rest.
    assert.ok(on.canvas.ops.length > off.canvas.ops.length + 20, `${style}: lanterns and all`);
    // In December the tree, not the table (the two never meet by the dates; the tree wins).
    const both = drawn(o, style, { spring: true, xmas: true });
    assert.ok(both.types.includes('bigTree') && !both.types.includes('newYearTable'), `${style}: December's tree`);
  }
});

test('the people in the office wear their scarf only at the Spring Festival (it is part of how they are drawn)', () => {
  const o = officeOf('open');
  globalThis.OffscreenCanvas = FakeCanvas;
  globalThis.ImageData = FakeImageData;
  const r = new Renderer(new FakeCanvas());
  r.setTheme(THEMES.light);
  r.setLayout(o.layout);
  const e = o.model.entities.get('companion:demo-buddy-apricot');
  const pixels = (spring) => {
    let buf = null;
    const make = r.cache.get.bind(r.cache);
    r.cache.get = (key, fn) => {
      buf = fn();
      return make(key, () => buf);
    };
    r.charSprite(e, 'stand', 'down', 0, false, spring);
    r.cache.get = make;
    return buf;
  };
  assert.ok(colours(pixels(true)).has(RED));
  assert.ok(!colours(pixels(false)).has(RED));
});
