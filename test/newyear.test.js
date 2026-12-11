// New Year's Eve and Day (owner, 2026-12-11: 「跨年夜倒计时和烟花」): the days and moments (newyear.js), the
// switch, the countdown on the board and in big digits, party hats, fireworks outside the north windows
// (still with reduced motion) and the banner over the front door, in the office and in the group photo.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  isNewYearsEve, isNewYearsDay, isNewYearDays, isCountdownDays, COUNTDOWN_DAYS, newYearOn, newYearOf, msToNewYear, partyTime, countdownSecond, yearFlash,
  fireworksLevel, fireworksAt, fireworksStill, paintDigits, FW_RISE, FW_BLOOM, PARTY_FROM_HOUR, COUNTDOWN_S, YEAR_FLASH_MS,
  fireworksNoteKey,
} from '../src/newyear.js';
import { SPRING_FESTIVAL, isSpringFestival, isDecember } from '../src/util.js';
import { paintCharacter, paintPartyHat, PARTY_HAT_COUNT, greyLook } from '../src/sprites.js';
import { THEMES, lookFor, HAIR_STYLES, companionLook } from '../src/palette.js';
import { Renderer, paintCustomLook } from '../src/render.js';
import { SLOTS, SLOT_COUNT } from '../src/custom.js';
import { BUDDY_LOOKS, presetById } from '../src/lookpresets.js';
import { decodeLook } from '../src/customstore.js';
import { buildModel } from '../src/model.js';
import { buildLayout } from '../src/layout.js';
import { Office, TICK_MS } from '../src/behavior.js';
import { demoSnapshot } from '../src/demo.js';
import { planHelpers } from '../src/helpers.js';
import { makeT, hasString } from '../src/i18n.js';
import { App, prefsFromStore, prefsToStore } from '../src/app.js';
import { MORE_ITEMS, menuItem, chipTip } from '../src/tips.js';
import { renderPhoto } from '../src/photo.js';

const at = (y, mo, d, h = 0, mi = 0, s = 0, ms = 0) => new Date(y, mo - 1, d, h, mi, s, ms);
const colours = (buf) => {
  const out = new Set();
  for (let i = 0; i < buf.data.length; i += 4) if (buf.data[i + 3]) out.add('#' + [0, 1, 2].map((k) => buf.data[i + k].toString(16).padStart(2, '0')).join(''));
  return out;
};

// ── The days and the moments ──────────────────────────────────────────────────────────────

test('the days, and the year: the countdown from 25 December (seven days to go), the switch to 1 January; the year about to begin or just begun, never written in', () => {
  assert.equal(COUNTDOWN_DAYS, 7);
  for (const y of [2026, 2027, 2030, 2049]) {
    assert.equal(isNewYearsEve(at(y, 12, 31, 12)), true);
    assert.equal(isNewYearsDay(at(y + 1, 1, 1, 12)), true);
    assert.equal(newYearOf(at(y, 12, 25, 0)), y + 1);
    assert.equal(newYearOf(at(y, 12, 31, 0)), y + 1);
    assert.equal(newYearOf(at(y + 1, 1, 1, 23, 59)), y + 1);
    // 24 December, a minute before midnight: nothing yet; 25 December at midnight: seven days to go.
    assert.equal(isCountdownDays(at(y, 12, 24, 23, 59, 59)), false);
    assert.equal(msToNewYear(at(y, 12, 24, 23, 59)), null);
    assert.equal(isCountdownDays(at(y, 12, 25, 0, 0)), true);
    assert.equal(msToNewYear(at(y, 12, 25, 0, 0)), 7 * 86400000);
    assert.equal(isCountdownDays(at(y + 1, 1, 1, 0, 0)), false);
    // The switch's days: 25 December to 1 January.
    assert.equal(isNewYearDays(at(y, 12, 24, 23, 59, 59)), false);
    assert.equal(isNewYearDays(at(y, 12, 25, 0, 0)), true);
    assert.equal(isNewYearDays(at(y, 12, 30, 23, 59, 59)), true);
    assert.equal(isNewYearDays(at(y + 1, 1, 1, 23, 59, 59)), true);
    assert.equal(isNewYearDays(at(y + 1, 1, 2)), false);
    assert.equal(msToNewYear(at(y, 12, 31, 23, 0)), 3600000);
    assert.equal(msToNewYear(at(y + 1, 1, 1, 0, 0)), null);
  }
  assert.equal(newYearOn(true, at(2026, 12, 31, 20)), true);
  assert.equal(newYearOn(false, at(2026, 12, 31, 20)), false, 'the switch');
  assert.equal(newYearOn(true, at(2026, 12, 30, 20)), true, 'counting down from the 25th');
  assert.equal(newYearOn(true, at(2026, 12, 24, 20)), false);
  assert.equal(newYearOn(true, at(2027, 1, 2, 9)), false);
});

test('party hats from 6 pm on the 31st to the end of the 1st; the big digits for the last ten seconds, then the year for four', () => {
  assert.equal(PARTY_FROM_HOUR, 18);
  assert.equal(partyTime(at(2026, 12, 31, 17, 59, 59)), false);
  assert.equal(partyTime(at(2026, 12, 31, 18, 0)), true);
  assert.equal(partyTime(at(2027, 1, 1, 23, 59, 59)), true);
  assert.equal(partyTime(at(2027, 1, 2, 0, 0)), false);
  assert.equal(COUNTDOWN_S, 10);
  assert.equal(countdownSecond(at(2026, 12, 31, 23, 59, 49, 999)), 0);
  assert.equal(countdownSecond(at(2026, 12, 31, 23, 59, 50)), 10);
  assert.equal(countdownSecond(at(2026, 12, 31, 23, 59, 55, 500)), 5);
  assert.equal(countdownSecond(at(2026, 12, 31, 23, 59, 59, 1)), 1);
  assert.equal(countdownSecond(at(2027, 1, 1, 0, 0)), 0);
  assert.equal(YEAR_FLASH_MS, 4000);
  assert.equal(yearFlash(at(2027, 1, 1, 0, 0, 0)), 2027);
  assert.equal(yearFlash(at(2027, 1, 1, 0, 0, 3, 999)), 2027);
  assert.equal(yearFlash(at(2027, 1, 1, 0, 0, 4)), 0);
  assert.equal(yearFlash(at(2026, 12, 31, 23, 59, 59)), 0);
});

test('fireworks: a big wave for the first 90 seconds of the year, now and then for its first hour and from 6 pm on the 1st, a few early ones', () => {
  assert.equal(fireworksLevel(at(2026, 12, 31, 23, 29, 59)), 0);
  assert.equal(fireworksLevel(at(2026, 12, 31, 23, 30)), 0.5);
  assert.equal(fireworksLevel(at(2027, 1, 1, 0, 0)), 2);
  assert.equal(fireworksLevel(at(2027, 1, 1, 0, 1, 29)), 2);
  assert.equal(fireworksLevel(at(2027, 1, 1, 0, 1, 30)), 1);
  assert.equal(fireworksLevel(at(2027, 1, 1, 0, 59, 59)), 1);
  assert.equal(fireworksLevel(at(2027, 1, 1, 1, 0)), 0);
  assert.equal(fireworksLevel(at(2027, 1, 1, 17, 59)), 0);
  assert.equal(fireworksLevel(at(2027, 1, 1, 18, 0)), 1);
  assert.equal(fireworksLevel(at(2027, 1, 2, 20, 0)), 0);
  // The same sky for the same moment; every burst in flight and on the glass.
  const t = 1_800_000_000;
  assert.deepEqual(fireworksAt(t, 1440, 2), fireworksAt(t, 1440, 2));
  const count = (w, level, secs) => {
    const seen = new Set();
    for (let s = 0; s < secs; s += 0.5) for (const b of fireworksAt(t + s, w, level)) {
      assert.ok(b.age >= 0 && b.age < FW_RISE + FW_BLOOM && b.x >= 0 && b.x < w && b.y > 0 && b.y < 0.5 && b.size >= 10, 'in flight, on the glass, in the sky');
      seen.add(b.k);
    }
    return seen.size;
  };
  const wave = count(1440, 2, 60);
  assert.ok(wave > 250 && wave < 450, `the big wave over a wide window: ${wave} a minute`);
  const evening = count(1440, 1, 120);
  assert.ok(evening > 30 && evening < 80, `now and then: ${evening} in two minutes`);
  assert.ok(count(420, 1, 60) >= 4, 'a narrow window sees some within a minute');
  assert.equal(count(1440, 0, 60), 0);
  // Reduced motion: a few bursts standing still, the same every time.
  assert.deepEqual(fireworksStill(1440, 2), fireworksStill(1440, 2));
  assert.ok(fireworksStill(1440, 2).length >= 3 && fireworksStill(420, 1).length >= 2);
  assert.deepEqual(fireworksStill(1440, 0), []);
});

test('the banner on the 1st and the Spring Festival gate never on the same day: its days begin on 7 January at the earliest', () => {
  for (const y of Object.keys(SPRING_FESTIVAL).map(Number)) {
    assert.equal(isSpringFestival(at(y, 1, 1, 12)), false, `${y}: 1 January`);
    assert.equal(isSpringFestival(at(y - 1, 12, 31, 12)), false, `${y - 1}: 31 December`);
    for (let d = 1; d <= 6; d++) assert.equal(isSpringFestival(at(y, 1, d)), false, `${y}-01-0${d}`);
  }
  assert.equal(isSpringFestival(at(2042, 1, 7)), true, 'the earliest: 2042');
  assert.equal(isDecember(at(2027, 1, 1)), false, "and December's decorations are down by then");
});

test('the big digits: 5 × 7 each, gold with a lighter top and a darker foot, a drop shadow, one outline round them', () => {
  const one = paintDigits('7');
  assert.deepEqual([one.w, one.h], [7, 9]);
  const year = paintDigits('2027');
  assert.deepEqual([year.w, year.h], [4 * 6 - 1 + 2, 9]);
  assert.ok(['#ffd447', '#fff4c2', '#c9861a', '#2a1a12'].every((c) => colours(year).has(c)));
  const big = paintDigits('10', { scale: 3, shadow: '#7a4a12' });
  assert.deepEqual([big.w, big.h], [(2 * 6 - 1) * 3 + 3, 7 * 3 + 3]);
  assert.ok(colours(big).has('#7a4a12'));
  assert.equal(paintDigits('a1b').w, paintDigits('1').w, 'other characters are left out');
});

// ── Party hats ────────────────────────────────────────────────────────────────────────────

test('party hats: a striped cone with a pompom instead of the December hat, on everyone, in four colourings; grey when offline', () => {
  const th = THEMES.light;
  const SANTA = '#a3242c';
  const looks = [lookFor(11, 'companion', 0), lookFor(22, 'task'), lookFor(33, 'worker'), ...HAIR_STYLES.map((style) => ({ ...lookFor(44, 'session'), style }))];
  const hats = new Set();
  for (let v = 0; v < PARTY_HAT_COUNT; v++) {
    const c = colours(paintPartyHat(v, false));
    assert.ok(c.size >= 4, `colouring ${v}`);
    hats.add([...c].sort().join());
  }
  assert.equal(hats.size, PARTY_HAT_COUNT, 'four different colourings');
  for (const look of looks) for (const [pose, facing] of [['stand', 'down'], ['walk', 'left'], ['sitBack', 'up'], ['sitFront', 'down'], ['sitSofa', 'down'], ['nap', 'down']]) {
    const v = 1;
    const party = paintCharacter(look, pose, facing, 0, { hat: true, party: v, theme: th });
    const c = colours(party);
    assert.ok(c.has('#e8577a') && c.has('#f2c14e'), `${look.style} ${pose} ${facing}: the hat`);
    assert.ok(!c.has(SANTA), `${look.style} ${pose} ${facing}: instead of December's`);
    const grey = colours(paintCharacter(greyLook(look, th), pose, facing, 0, { party: v, greyHat: true, theme: th }));
    assert.ok(!grey.has('#e8577a'), 'grey when offline');
  }
  // As tall as December's hat: its top row is the same, so the markers over heads stay put.
  const top = (opts) => paintCharacter(looks[1], 'stand', 'down', 0, { theme: th, ...opts }).bounds().y;
  assert.equal(top({ party: 0 }), top({ hat: true }));
});

test('a custom look wears the party hat on its own head, in the frame, every pose; a buddy look as high as the buddy\'s', async () => {
  const d = await decodeLook(presetById('raincoat').look);
  const rain = { frames: d.frames, outlined: d.outlined, heads: {} };
  for (let s = 0; s < SLOT_COUNT; s++) {
    const on = paintCustomLook(rain, s, { theme: THEMES.light, party: 2 });
    const off = paintCustomLook(rain, s, { theme: THEMES.light });
    assert.ok(colours(on).has('#3fae5c') && !colours(off).has('#3fae5c'), `raincoat slot ${s}`);
    const b = on.bounds();
    assert.ok(b.y >= 0 && b.y + b.h <= 36, `slot ${s}: in the frame`);
  }
  // The buddies' own looks wear it exactly where the buddies do, in every pose.
  for (const b of BUDDY_LOOKS) {
    const look = await decodeLook(presetById(b.id).look);
    const worn = { frames: look.frames, outlined: look.outlined, heads: {} };
    const buddy = companionLook(b.buddy[0], b.buddy[1]);
    for (let s = 0; s < SLOT_COUNT; s++) {
      const sl = SLOTS[s];
      const code = paintCharacter(buddy, sl.pose, sl.facing, sl.frame, { gesture: sl.gesture, eyes: sl.eyes, theme: THEMES.light, party: 3 }).outline(THEMES.light.outline);
      const mine = paintCustomLook(worn, s, { theme: THEMES.light, party: 3 });
      // A code-drawn person takes a cap off for a hat; a picture keeps what it shows, the hat goes on top.
      if (b.id === 'buddy-cap') assert.ok(colours(mine).has('#8b6cc0') && mine.bounds().y >= 0, `${b.id} slot ${s}: the hat on the cap`);
      else assert.equal(Buffer.compare(Buffer.from(mine.data), Buffer.from(code.data)), 0, `${b.id} slot ${s} (${sl.pose} ${sl.facing})`);
    }
  }
});

// ── In the office ─────────────────────────────────────────────────────────────────────────

class FakeImageData {
  constructor(data, width, height) {
    Object.assign(this, { data, width, height });
  }
}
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
          canvas.ops.push([`${String(k)}=`, v instanceof FakeCanvas ? 'canvas' : v]);
          return true;
        },
      });
    }
    return this.ctx;
  }
}
globalThis.OffscreenCanvas = FakeCanvas;
globalThis.ImageData = FakeImageData;

const EVE = at(2026, 12, 31, 20).getTime();
function officeOf(style, now) {
  const model = buildModel(demoSnapshot(0, now), { now });
  const layout = buildLayout(model.teams, 60, new Map(), { entities: model.entities, style, me: true });
  const office = new Office(layout, { now, seed: 7 });
  office.sync(model.entities, now);
  let t = now;
  for (let i = 0; i < 10; i++) office.tick((t += TICK_MS));
  return { model, layout, office, helpers: planHelpers(model.entities, layout.desks), now: t };
}
function draw(o, extra, when = o.now) {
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
    const canvas = new FakeCanvas();
    const r = new Renderer(canvas);
    r.setTheme(THEMES.dark);
    r.setLayout(o.layout);
    r.resize(o.layout, 1, 2);
    const state = { reduced: false, office: o.office, model: o.model, tick: 40, now: when, bubbles: new Map(), hoverId: null, selectedId: null, xmas: true, t: makeT('zh-CN'), lang: 'zh', arrange: { on: false }, helpers: o.helpers, ...extra };
    r.draw(state);
    return { canvas, r, state };
  } finally {
    globalThis.Date = RealDate;
  }
}
const clipRects = (ops) => {
  // The rects added to the path right before the clip: the panes the fireworks are drawn in.
  const i = ops.findIndex((op) => op[0] === 'clip');
  const out = [];
  for (let k = i - 1; k >= 0 && ops[k][0] === 'rect'; k--) out.unshift(ops[k].slice(1));
  return out;
};

test('fireworks outside the north windows: in the panes of the glass, in front of nothing, behind the snow; standing still with reduced motion; none in the rooms style', () => {
  const MID = at(2027, 1, 1, 0, 0, 30).getTime();
  const o = officeOf('open', MID);
  const plain = draw(o, {}, MID);
  const fw = draw(o, { fireworks: 2, snow: true }, MID);
  assert.ok(fw.canvas.ops.length > plain.canvas.ops.length + 50, 'bursts drawn');
  const panes = fw.r.viewPanes.panes.map((p) => [p.x, p.y, p.w, p.h]);
  assert.deepEqual(clipRects(fw.canvas.ops), panes, 'clipped to the glass');
  // Behind the snow: the fireworks' clip comes first, the snow's after it.
  assert.equal(fw.canvas.ops.filter((op) => op[0] === 'clip').length >= 2, true);
  // Moving: another moment, another sky; reduced motion: the same bursts at every moment.
  const later = draw(o, { fireworks: 2 }, MID + 700);
  const same = (a, b) => JSON.stringify(a.canvas.ops.slice(0, 400)) === JSON.stringify(b.canvas.ops.slice(0, 400));
  assert.ok(!same(draw(o, { fireworks: 2 }, MID), later), 'they move');
  assert.ok(same(draw(o, { fireworks: 2, reduced: true }, MID), draw(o, { fireworks: 2, reduced: true }, MID + 4000)), 'still with reduced motion');
  // The rooms style has no windows: no fireworks.
  const rooms = officeOf('rooms', MID);
  assert.equal(JSON.stringify(draw(rooms, { fireworks: 2 }, MID).canvas.ops), JSON.stringify(draw(rooms, {}, MID).canvas.ops));
});

test('the banner over the front door on the 1st, the year in gold digits, in both styles; the board counting down on the 31st', () => {
  for (const style of ['open', 'rooms']) {
    const o = officeOf(style, EVE);
    const { r, canvas } = draw(o, { banner: 2027 });
    assert.ok(r.cache.map.has('nyYear|2027'), `${style}: the year painted`);
    const d = o.layout.door;
    const fills = canvas.ops.filter((op) => op[0] === 'fillRect' && op[1] >= (d.x - 1) * 24 && op[1] < (d.x + d.w + 1) * 24 && op[2] >= (d.y - 2) * 24 && op[2] < (d.y + 1) * 24);
    assert.ok(fills.length > 20, `${style}: the banner at the door`);
    const none = draw(o, {});
    assert.ok(!none.r.cache.map.has('nyYear|2027'), `${style}: none on other days`);
    // The board counting down.
    const board = { title: '今日小结', counts: [{ label: '做完', value: '4', tone: 'done' }, { label: '出错', value: '2', tone: 'error' }], lines: [{ label: '最忙', value: 'x' }, { label: '等最久', value: 'y' }], countdown: { title: '离 2027 年还有', big: '3 小时 59 分', foot: '今天做完 4 · 出错 2' } };
    const drawn = draw(o, { board }).canvas.ops.filter((op) => op[0] === 'fillText').map((op) => op[1]);
    for (const s of ['离 2027 年还有', '3 小时 59 分', '今天做完 4 · 出错 2']) assert.ok(drawn.includes(s), `${style}: ${s}`);
    assert.ok(!drawn.includes('最忙'), `${style}: written over`);
  }
});

test('the people in the office wear party hats when the page says so, December hats otherwise; the markers sit above either', () => {
  const o = officeOf('open', EVE);
  const a = [...o.office.actors.values()].find((x) => x.mode === 'sitting' && x.target && x.target.facing !== 'up');
  const plain = draw(o, {});
  const party = draw(o, { party: true });
  assert.ok(plain.r.cache.map.size !== party.r.cache.map.size || [...party.r.cache.map.keys()].some((k) => k.includes('|p')), 'party sprites');
  if (a && a.iconRect) {
    const first = plain.r.hits.find((h) => h.id === a.id);
    const second = party.r.hits.find((h) => h.id === a.id);
    assert.deepEqual(first, second, 'the same place and hit box');
  }
});

test('the owner walking over to someone they answered wears the party hat too', () => {
  const o = officeOf('open', EVE);
  const canvas = new FakeCanvas();
  const r = new Renderer(canvas);
  r.setTheme(THEMES.dark);
  r.setLayout(o.layout);
  r.resize(o.layout, 1, 2);
  const walk = { x: 100, y: 100, facing: 'down', mode: 'walking' };
  r.drawOwnerWalk(walk, { tick: 3, reduced: false, xmas: true, party: true });
  assert.ok([...r.cache.map.keys()].some((k) => k.startsWith('c|1|me|') && k.includes('|p')), 'a party hat on the owner out of their chair');
});

test('the group photo has the party hats and the banner, as the office was last drawn', () => {
  const o = officeOf('open', EVE);
  const { r } = draw(o, { party: true, banner: 2027 });
  const photo = new FakeCanvas();
  renderPhoto(photo, { layout: o.layout, from: r, state: r.lastState, date: new Date(2027, 0, 1) });
  const fills = photo.ops.filter((op) => op[0] === 'drawImage').length;
  const plain = draw(o, {});
  const photo2 = new FakeCanvas();
  renderPhoto(photo2, { layout: o.layout, from: plain.r, state: plain.r.lastState, date: new Date(2027, 0, 1) });
  assert.ok(fills > photo2.ops.filter((op) => op[0] === 'drawImage').length, 'the banner\'s year is drawn in the photo too');
  assert.equal(r.lastState.party, true);
});

// ── The page ──────────────────────────────────────────────────────────────────────────────

function onDate(when, fn) {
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

test('the page: the switch (saved, on by default, in More from 25 December to 1 January), the board counting down in words, hats, fireworks and the banner by the clock', () => {
  const defaults = { xmas: true, spring: true, newYear: true, demo: false, hideQuiet: false, order: [], lang: null, style: 'open', styleChosen: false, seen: [] };
  assert.equal(prefsFromStore({}, defaults).newYear, true);
  assert.equal(prefsToStore(prefsFromStore({ newYear: false }, defaults)).newYear, false);
  assert.equal(prefsFromStore({ newYear: 'no' }, defaults).newYear, true);
  assert.deepEqual(['xmasToggle', 'newYearToggle', 'springToggle'].map((id) => MORE_ITEMS.indexOf(id) - MORE_ITEMS.indexOf('xmasToggle')), [0, 1, 2]);
  const zh = makeT('zh-CN');
  assert.equal(menuItem('newYearToggle', { newYear: true }, zh).label, '跨年装饰');
  assert.match(chipTip('newYearToggle', { newYear: true }, zh).body, /倒计时.*烟花.*派对帽.*横幅/);
  assert.match(chipTip('newYearToggle', { newYear: true }, makeT('en')).body, /counts down.*fireworks.*party hats.*banner/);

  const app = new App({ mode: 'standalone' });
  app.model = buildModel(demoSnapshot(0, EVE), { now: EVE });
  const t = (when) => onDate(when, () => {
    app._updateSummary(when);
    return { has: app._menuHas('newYearToggle'), state: app._newYearState(when), say: app._countdownSay(new Date(when)) };
  });
  const eve = t(at(2026, 12, 31, 20, 0, 30).getTime());
  assert.equal(eve.has, true);
  assert.deepEqual(eve.state.board.countdown, {
    title: '离 2027 年还有',
    big: '3 小时 59 分',
    foot: `今天做完 ${app.boardView.counts[0].value} · 出错 ${app.boardView.counts[1].value}`,
    // Perhaps stuck and the cat petted today keep a line of their own that day (§30).
    foot2: `卡住 ${app.boardView.counts[2].value} · 撸猫 ${app.boardView.counts[3].value}`,
  });
  assert.deepEqual([eve.state.party, eve.state.fireworks, eve.state.banner], [true, 0, 0]);
  assert.equal(eve.say, '离 2027 年还有 3 小时 59 分。');
  assert.equal(eve.state.board.title, app.boardView.title, 'the day is still there for the panel');
  const minute = t(at(2026, 12, 31, 23, 59, 12).getTime());
  assert.equal(minute.state.board.countdown.big, '48 秒');
  assert.equal(t(at(2026, 12, 31, 23, 10).getTime()).state.board.countdown.big, '50 分钟');
  const afternoon = t(at(2026, 12, 31, 15).getTime());
  assert.equal(afternoon.state.party, false, 'hats from 6 pm');
  const day = t(at(2027, 1, 1, 20).getTime());
  assert.deepEqual([day.has, day.state.party, day.state.fireworks, day.state.banner, Boolean(day.state.board.countdown)], [true, true, 1, 2027, false]);
  const midnight = t(at(2027, 1, 1, 0, 0, 20).getTime());
  assert.equal(midnight.state.fireworks, 2);
  const after = t(at(2027, 1, 2, 20).getTime());
  assert.deepEqual([after.has, after.state.party, after.state.fireworks, after.state.banner], [false, false, 0, 0]);
  // From 25 December (owner, 2026-12-11: 「跨年倒计时从前 7 天开始展示」): days and hours while more than a
  // day is left; the switch in More from then; hats, fireworks and the banner as before.
  const before = t(at(2026, 12, 24, 23, 59).getTime());
  assert.deepEqual([before.has, Boolean(before.state.board && before.state.board.countdown), before.say], [false, false, '']);
  const first = t(at(2026, 12, 25, 0, 0).getTime());
  assert.deepEqual([first.has, first.state.board.countdown.title, first.state.board.countdown.big], [true, '离 2027 年还有', '7 天']);
  assert.equal(first.say, '离 2027 年还有 7 天。');
  const days = t(at(2026, 12, 25, 18, 30).getTime());
  assert.equal(days.state.board.countdown.big, '6 天 5 小时');
  assert.deepEqual([days.state.party, days.state.fireworks, days.state.banner], [false, 0, 0], 'no hats, fireworks or banner yet');
  assert.equal(t(at(2026, 12, 27, 15).getTime()).state.board.countdown.big, '4 天 9 小时');
  assert.equal(t(at(2026, 12, 30, 23, 0).getTime()).state.board.countdown.big, '1 天 1 小时');
  assert.equal(t(at(2026, 12, 31, 0, 0).getTime()).state.board.countdown.big, '24 小时 0 分', 'the 31st: hours and minutes');
  assert.equal(t(at(2026, 12, 31, 0, 0).getTime()).has, true);
  // Switched off: none of it, the board as on any day.
  app.prefs.newYear = false;
  const off = t(at(2026, 12, 31, 23, 59, 55).getTime());
  assert.deepEqual([off.state.party, off.state.fireworks, off.state.banner, Boolean(off.state.board.countdown), off.say], [false, 0, 0, false, '']);
  app.prefs.newYear = true;
  // English.
  app.lang = 'en';
  app.t = makeT('en');
  const en = t(at(2030, 12, 31, 21, 30).getTime());
  assert.deepEqual([en.state.board.countdown.title, en.state.board.countdown.big], ['Until 2031', '2 h 30 min']);
  assert.equal(en.say, '2 h 30 min until 2031.');
  assert.equal(t(at(2030, 12, 27, 15).getTime()).state.board.countdown.big, '4 days 9 h');
  assert.equal(t(at(2030, 12, 30, 23, 0).getTime()).state.board.countdown.big, '1 day 1 h');
  assert.equal(t(at(2030, 12, 25, 0, 0).getTime()).say, '7 days until 2031.');
});

test('while the board counts down, its panel has a line saying when the fireworks show is; the rooms style says where to see it', () => {
  // Owner, 2026-12-11: 「跨年倒计时开始显示时，点击白板后的页面有行小字提示跨年烟花秀」.
  for (const [d, on, style, want] of [
    [new Date(2026, 11, 24, 23, 59, 59), true, 'open', ''],
    [new Date(2026, 11, 25, 0, 0, 0), true, 'open', 'ny_note'],
    [new Date(2026, 11, 31, 23, 59, 55), true, 'open', 'ny_note'],
    [new Date(2027, 0, 1, 0, 0, 1), true, 'open', ''],
    [new Date(2026, 11, 27, 15), false, 'open', ''],
    [new Date(2026, 11, 27, 15), true, 'rooms', 'ny_note_rooms'],
  ]) assert.equal(fireworksNoteKey(d, on, style), want, `${d.toString()} ${on} ${style}`);
  for (const lang of ['zh-CN', 'en']) for (const k of ['ny_note', 'ny_note_rooms']) assert.ok(hasString(lang, k), `${lang} ${k}`);
  assert.match(makeT('zh-CN')('ny_note'), /跨年烟花秀[\s\S]*23:59:50[\s\S]*零点窗外放烟花/);
  assert.match(makeT('zh-CN')('ny_note_rooms'), /开放式办公室/);
});
