// Settings under More: how big the office is drawn (office/render.js sizeScale; a pinch and the + and - keys too), how long someone stays at
// their desk when done (office/model.js DESK_STAY), and where the lounge and, in the new layout, the sports rooms stand (office/lounge.js
// LOUNGE_CLASSIC_PLACES, BREAK_PLACES).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { App, prefsFromStore, prefsToStore } from '../../src/app.js';
import { sizeScale, pickScale, crispScales, baseScale } from '../../src/office/render.js';
import { OFFICE_SIZES, officeSizeId } from '../../src/office/layout.js';
import { DESK_STAY_IDS } from '../../src/office/model.js';
import { LOUNGE_CLASSIC_PLACES, BREAK_PLACES } from '../../src/office/lounge.js';
import { TILE } from '../../src/office/behavior.js';
import { menuItem, sizeItems, breakItems, chipTip } from '../../src/ui/tips.js';
import { makeT, hasString } from '../../src/shared/i18n.js';
import { THEMES } from '../../src/office/palette.js';
import { openPage, stubRenderer } from '../helpers/minidom.js';

test('the sizes are crisp scales: about half as big and half as big again; a screen without one has fewer sizes', () => {
  assert.deepEqual(OFFICE_SIZES.map((s) => sizeScale(s, 2)), [0.5, 1, 1.5]);
  assert.deepEqual(OFFICE_SIZES.map((s) => sizeScale(s, 1)), [null, 1, 2], 'an ordinary screen has no smaller one');
  for (const dpr of [1, 1.25, 1.5, 1.75, 2, 2.5, 3]) {
    const base = baseScale(dpr);
    for (const size of OFFICE_SIZES) {
      const s = sizeScale(size, dpr);
      if (s === null) continue;
      assert.ok(crispScales(dpr).includes(s), `${size} at ${dpr}`);
      if (size === 'small') assert.ok(s < base);
      if (size === 'large') assert.ok(s > base);
    }
    assert.equal(sizeScale('normal', dpr), base);
    assert.deepEqual(pickScale(900, dpr, 'normal'), pickScale(900, dpr), 'nothing picked is the usual size');
  }
  assert.deepEqual(pickScale(420, 2, 'small'), { scale: 0.5, widthTiles: 34 }, 'twice as many tiles across');
  assert.deepEqual(pickScale(420, 1, 'small'), pickScale(420, 1), 'where the screen has it');
  assert.equal(officeSizeId('huge'), null);
});

test('each is saved once picked, and only a value there is', () => {
  const defaults = { order: [], loungeAt: null, size: null };
  const fresh = prefsFromStore(null, defaults);
  assert.deepEqual([fresh.loungeAt, fresh.size, ...Object.keys(BREAK_PLACES).map((key) => fresh.future[key])], Array(6).fill(null));
  assert.deepEqual(['loungeAt', 'future', 'size'].filter((k) => k in prefsToStore(fresh)), []);
  // What the new layout has where is kept in one piece, apart from the classic one's (test/app/layouts.test.js).
  for (const [key, values, own] of [['size', OFFICE_SIZES], ['loungeAt', LOUNGE_CLASSIC_PLACES], ...Object.entries(BREAK_PLACES).map(([k, places]) => [k, places, true])]) {
    const put = (v) => (own ? { future: { ...fresh.future, [key]: v } } : { [key]: v });
    const got = (stored) => { const p = prefsFromStore(stored, defaults); return (own ? p.future : p)[key]; };
    for (const v of values) assert.equal(got(prefsToStore({ ...fresh, ...put(v) })), v, `${key} ${v}`);
    for (const odd of ['xl', 'roof', '', 7, null, ['side']]) assert.equal(got(put(odd)), null, `${key} ${odd}`);
  }
});

test('their items say what is set and have more behind them; their lists mark it, and only sizes this screen has are listed', () => {
  const t = makeT('zh-CN');
  assert.deepEqual([menuItem('officeSize', {}, t).state, menuItem('officeSize', { size: 'large' }, t).state], ['标准', '大']);
  const state = (id, s) => [menuItem(id, s, t).state, chipTip(id, s, t).now];
  for (const id of ['loungeAt', 'sportsAt']) assert.deepEqual(['middle', 'side', 'bottom'].map((at) => state(id, { [id]: at })), [['中间', '现在：中间'], ['右侧', '现在：右侧'], ['最下面', '现在：最下面']]);
  for (const id of ['officeSize', 'loungeAt', 'sportsAt']) assert.ok(menuItem(id, {}, t).more && chipTip(id, {}, t).body);
  assert.deepEqual(sizeItems(['normal', 'large'], 'small', t).map((x) => [x.id, x.checked]), [['size:normal', true], ['size:large', false]]);
  const places = BREAK_PLACES.loungeWide.flatMap((x) => ['place_' + x, 'placeShort_' + x]);
  for (const lang of ['zh-CN', 'en']) for (const k of [...OFFICE_SIZES.flatMap((x) => ['size_' + x, 'sizeShort_' + x]), ...places]) assert.ok(hasString(lang, k), `${lang} ${k}`);
});

test('where the lounge and the sports rooms stand is listed for narrow windows and for wide ones, what is set marked in both; only that of the window as it is is the current one', () => {
  const t = makeT('zh-CN');
  const own = { loungeNarrow: null, loungeWide: null, sportsNarrow: 'middle', sportsWide: 'bottom' };
  const seen = (what, wide, over = {}) => breakItems(what, { future: true, wide, own: { ...own, ...over } }, t).map((x) => (x.role === 'menuitemradio' ? [x.id, x.label, x.state] : x.role === 'heading' ? x.label : '—'));
  assert.deepEqual(seen('lounge', false), ['窄屏', ['loungeNarrow:middle', '中间，项目工位上面（默认）', '当前'], ['loungeNarrow:bottom', '最下面', ''], '—', '宽屏', ['loungeWide:side', '右侧（默认）', '已选'], ['loungeWide:middle', '中间，项目工位上面', ''], ['loungeWide:bottom', '最下面', '']]);
  assert.deepEqual(seen('lounge', true, { loungeNarrow: 'bottom', loungeWide: 'middle' }).filter((x) => x[2]), [['loungeNarrow:bottom', '最下面', '已选'], ['loungeWide:middle', '中间，项目工位上面', '当前']].flatMap((x, i) => (i ? ['—', '宽屏', x] : ['窄屏', x])).filter((x) => x[2]));
  assert.deepEqual(seen('sports', false), ['窄屏', ['sportsNarrow:bottom', '最下面（默认）', ''], ['sportsNarrow:middle', '中间，项目工位上面', '当前'], '—', '宽屏', ['sportsWide:side', '右侧（默认）', ''], ['sportsWide:middle', '中间，项目工位上面', ''], ['sportsWide:bottom', '最下面', '已选']]);
  // Read out, an entry says which windows it is about; the one that is set is checked, whatever the window is like now.
  for (const wide of [false, true]) {
    const items = breakItems('lounge', { future: true, wide, own }, t).filter((x) => x.id);
    assert.deepEqual(items.filter((x) => x.checked).map((x) => [x.name, Boolean(x.aside)]), [['窄屏 · 中间，项目工位上面（默认）', wide], ['宽屏 · 右侧（默认）', !wide]]);
  }
  // The classic layout has one place for every width, in the words it always had.
  assert.deepEqual([null, 'middle', 'bottom'].map((loungeAt) => breakItems('lounge', { future: false, wide: true, own: { loungeAt } }, t).map((x) => [x.id, x.label, x.checked])), [true, true, false].map((middle) => [['loungeAt:middle', '中间，项目工位上面（默认）', middle], ['loungeAt:bottom', '最下面', !middle]]));
  // The one there is as long as nothing is picked says so, in both languages.
  for (const [lang, word] of [['zh-CN', '（默认）'], ['en', ' (default)']]) {
    const marked = (what) => breakItems(what, { future: true, wide: true, own: {} }, makeT(lang)).filter((x) => x.label?.endsWith(word));
    assert.deepEqual(['lounge', 'sports'].flatMap(marked).map((x) => [x.id, x.checked]), [['loungeNarrow:middle', true], ['loungeWide:side', true], ['sportsNarrow:bottom', true], ['sportsWide:side', true]], lang);
  }
});

/** The office on demo data on a screen of `dpr`, its menu bound; nothing is saved anywhere. */
function office(page, dpr = 2) {
  globalThis.window.devicePixelRatio = dpr;
  const app = new App({ mode: 'plugin' });
  app.lang = 'zh-CN';
  app.t = makeT('zh-CN');
  app.canvas = page.$('office');
  app.renderer = stubRenderer();
  app.theme = THEMES.light;
  app.kvFetch = null;
  app.saved = [];
  app._savePrefs = async (...keys) => { app.saved.push(...keys); };
  app.sounds = { play() {}, unlock() {} };
  app.prefs.demo = true;
  app._bindMenu();
  app._useDemo();
  app._renderChrome();
  return app;
}
const item = (page, id) => page.$('moreMenu').querySelector(`[data-item="${id}"]`);

test('a size picked under More: another floor plan at once with everybody in their place, the desk in view stays in view, only that is saved', () => {
  const page = openPage();
  const app = office(page);
  const first = { layout: app.layout, office: app.office };
  assert.equal(app.scale, 1);
  const sc = page.$('scroller');
  sc.scrollTop = 600;
  const held = app._viewAnchor();
  page.click(page.$('moreToggle'));
  page.click(item(page, 'officeSize'));
  assert.deepEqual(['small', 'normal', 'large'].map((s) => Boolean(item(page, `size:${s}`))), [true, true, true]);
  page.click(item(page, 'size:small'));
  assert.equal(app.scale, 0.5);
  assert.ok(app.layout.w > first.layout.w && app.office !== first.office);
  assert.deepEqual(app.saved, ['size']);
  assert.equal(Math.round(app.layout.desks.get(held.id).desk.y * TILE * 0.5 - sc.scrollTop), Math.round(held.y));
  assert.ok([...app.office.actors.values()].filter((a) => a.mode === 'walking').length === 0, 'nobody walks across the floor for it');
  assert.deepEqual([page.$('moreMenu').hidden, item(page, 'size:small').getAttribute('aria-checked'), item(page, 'size:normal').getAttribute('aria-checked')], [false, 'true', 'false'], 'the list stays and marks it');
  page.click(item(page, 'size:small'));
  assert.deepEqual(app.saved, ['size'], 'the same again: nothing to save');
});

test('an ordinary screen lists no small size, and keeps the usual one where small was picked on another', () => {
  const page = openPage();
  const app = office(page, 1);
  app.prefs.size = 'small';
  app._ingest(app.snapshot);
  assert.equal(app.scale, 1);
  app._renderChrome();
  page.click(page.$('moreToggle'));
  assert.equal(item(page, 'officeSize').querySelector('.menu-state').textContent, '标准');
  page.click(item(page, 'officeSize'));
  assert.equal(item(page, 'size:small'), null);
  assert.equal(item(page, 'size:normal').getAttribute('aria-checked'), 'true');
});

test('+ and - go a size up and down and stop at the ends, 0 is the usual one; with Cmd or Ctrl they are the browser\'s', () => {
  const app = office(openPage());
  const key = (k, extra = {}) => {
    let kept = true;
    app._onKey({ key: k, preventDefault: () => (kept = false), ...extra });
    return [app.prefs.size, kept];
  };
  assert.deepEqual(key('-', { metaKey: true }), [null, true]);
  assert.deepEqual(key('-'), ['small', false]);
  assert.deepEqual(key('-'), ['small', false]);
  assert.deepEqual(key('+'), ['normal', false]);
  assert.deepEqual(key('='), ['large', false]);
  assert.deepEqual(key('+'), ['large', false]);
  assert.deepEqual(key('0'), ['normal', false]);
});

test('how long they stay at the desk when done is picked under More, five minutes unless it is; it counts at once and is kept', () => {
  const page = openPage();
  const app = office(page);
  assert.equal(app.office.stayMs, 5 * 60000);
  page.click(page.$('moreToggle'));
  assert.equal(item(page, 'deskStay').querySelector('.menu-state').textContent, '5 分钟');
  page.click(item(page, 'deskStay'));
  assert.deepEqual(app._menuItems().slice(1).map((x) => [x.dataset.item, x.getAttribute('aria-checked')]), [['stay:now', 'false'], ['stay:5m', 'true'], ['stay:10m', 'false'], ['stay:30m', 'false'], ['stay:1h', 'false']]);
  const was = app.office;
  page.click(item(page, 'stay:1h'));
  assert.deepEqual([app.office === was, app.office.stayMs, app.saved], [true, 60 * 60000, ['deskStay']]);
  page.click(item(page, 'stay:now'));
  assert.equal(app.office.stayMs, 0);
  // Another floor plan, or the other layout: the same people, the same time.
  app._toggleStyle();
  assert.deepEqual([app.office === was, app.office.stayMs, app._menuHas('deskStay')], [false, 0, true]);
  app._setDeskStay('2h');
  assert.equal(app.prefs.deskStay, 'now', 'no such choice');
  const defaults = { order: [], deskStay: null };
  assert.deepEqual([{ deskStay: '30m' }, { deskStay: '2h' }, {}].map((s) => prefsToStore(prefsFromStore(s, defaults)).deskStay), ['30m', undefined, undefined]);
  for (const lang of ['zh-CN', 'en']) for (const id of DESK_STAY_IDS) assert.ok(hasString(lang, `stay_${id}`) && hasString(lang, `stayShort_${id}`), `${lang} ${id}`);
});

test('a pinch is one size, however long it goes on; scrolling is left alone', () => {
  const app = office(openPage());
  const real = performance.now;
  let clock = 1000;
  performance.now = () => clock;
  try {
    const wheel = (deltaY, ctrlKey = true) => {
      let stopped = false;
      app._onPinch({ deltaY, ctrlKey, preventDefault: () => (stopped = true) });
      clock += 16;
      return stopped;
    };
    assert.equal(wheel(40, false), false, 'a scroll scrolls');
    assert.equal(app.prefs.size, null);
    assert.equal(wheel(4), true, 'the page itself does not zoom');
    assert.equal(app.prefs.size, null, 'not at the first touch');
    for (let i = 0; i < 20; i++) wheel(6);
    assert.equal(app.prefs.size, 'small', 'together: smaller, once');
    clock += 400;
    for (let i = 0; i < 20; i++) wheel(-6);
    assert.equal(app.prefs.size, 'normal', 'apart: bigger, once');
  } finally {
    performance.now = real;
  }
});

test('the lounge picked to the bottom goes there at once; the place it has moves nothing', () => {
  const page = openPage();
  const app = office(page);
  const y = (L) => L.lounges[0].y;
  const was = app.layout;
  page.click(page.$('moreToggle'));
  page.click(item(page, 'loungeAt'));
  const pick = (id) => page.click(item(page, id));
  pick('loungeNarrow:bottom');
  assert.ok(y(app.layout) > y(was) || was.lounges[0].y > was.zones.filter((z) => z.tier === 'teams').at(-1).y);
  assert.ok(app.layout.zones.filter((z) => z.tier === 'teams').every((z) => z.y < y(app.layout)));
  const now = app.layout;
  pick('loungeNarrow:bottom');
  assert.equal(app.layout, now);
  pick('loungeNarrow:middle');
  assert.ok(app.layout.zones.filter((z) => z.tier === 'teams').every((z) => z.y > y(app.layout)));
  assert.deepEqual(app.saved, ['future', 'future', 'future']);
});

test('the classic layout: the lounge in the middle until it is picked to the bottom; picked where it stands, nothing moves', () => {
  const page = openPage();
  const app = office(page);
  app._toggleStyle();
  const was = app.layout;
  const teams = (L) => L.zones.filter((z) => z.tier === 'teams');
  assert.ok(teams(was).every((z) => z.y > was.lounges[0].y));
  page.click(page.$('moreToggle'));
  page.click(item(page, 'loungeAt'));
  assert.deepEqual(app._menuItems().slice(1).map((x) => x.dataset.item), ['loungeAt:middle', 'loungeAt:bottom']);
  page.click(item(page, 'loungeAt:middle'));
  assert.ok(app.layout === was);
  page.click(item(page, 'loungeAt:bottom'));
  assert.ok(teams(app.layout).every((z) => z.y < app.layout.lounges[0].y));
});

test('the sports rooms by themselves: beside the desks, above them or under them, at once; the place they have moves nothing', () => {
  const page = openPage();
  const app = office(page);
  app._viewport = () => ({ cw: 1440, ch: 900, dpr: 2 }); // wide enough for a side of their own
  app._freshOffice();
  app._ingest(app.snapshot);
  const where = () => {
    const L = app.layout;
    const desks = L.zones.filter((z) => z.tier === 'teams');
    const rooms = L.sportsRooms;
    assert.deepEqual(rooms.map((r) => r.name), ['gym', 'tennis']);
    if (rooms.every((r) => r.y >= Math.max(...desks.map((z) => z.y + z.h)))) return 'under';
    if (rooms.every((r) => r.y + r.h <= Math.min(...desks.map((z) => z.y)))) return 'above';
    return rooms.every((r) => r.x >= Math.max(...desks.map((z) => z.x + z.w))) ? 'beside' : '';
  };
  page.click(page.$('moreToggle'));
  page.click(item(page, 'sportsAt'));
  assert.equal(where(), 'beside');
  const was = app.layout;
  const pick = (id) => { page.click(item(page, id)); return where(); };
  assert.deepEqual([pick('sportsWide:side'), app.layout === was], ['beside', true]);
  assert.deepEqual([pick('sportsWide:middle'), pick('sportsWide:bottom'), pick('sportsWide:side')], ['above', 'under', 'beside']);
  assert.deepEqual([item(page, 'sportsWide:side').getAttribute('aria-checked'), app.saved], ['true', Array(4).fill('future')]);
});

test('a narrow window and a wide one have the lounge each where it was picked for them; what is picked for the other one moves nothing now', () => {
  const page = openPage();
  const app = office(page);
  let cw = 480;
  app._viewport = () => ({ cw, ch: 900, dpr: 2 });
  const at = (width) => {
    cw = width;
    app._resize(true);
    app._ingest(app.snapshot);
    const L = app.layout;
    const desks = L.zones.filter((z) => z.tier === 'teams');
    const main = L.lounges[0];
    if (main.x >= Math.max(...desks.map((z) => z.x + z.w))) return 'side';
    return main.y + main.h <= Math.min(...desks.map((z) => z.y)) ? 'middle' : 'bottom';
  };
  const lounges = () => app.layout.lounges.length;
  assert.deepEqual([480, 940, 960, 1440, 480].map(at), ['middle', 'middle', 'side', 'side', 'middle'], 'nothing picked');
  at(1440);
  assert.equal(lounges(), 1, 'one lounge, not another one above the desks');
  at(480);
  page.click(page.$('moreToggle'));
  page.click(item(page, 'loungeAt'));
  const was = app.layout;
  page.click(item(page, 'loungeWide:middle'));
  assert.ok(app.layout === was, 'about wide windows, and this is a narrow one');
  const states = () => app._menuItems().map((x) => x.querySelector('.menu-state')?.textContent).filter(Boolean);
  assert.deepEqual([app._tipState().loungeAt, states(), page.doc.activeElement.dataset.item], ['middle', ['当前', '已选'], 'loungeWide:middle']);
  page.click(item(page, 'loungeNarrow:bottom'));
  assert.deepEqual([480, 1440, 480].map(at), ['bottom', 'middle', 'bottom']);
  at(1440);
  app._renderChrome();
  assert.deepEqual([states(), app._tipState().loungeAt], [['已选', '当前'], 'middle']);
  page.press('Escape');
  assert.equal(item(page, 'loungeAt').querySelector('.menu-state').textContent, '中间');
  page.click(item(page, 'loungeAt'));
  assert.equal(page.doc.activeElement.dataset.item, 'loungeWide:middle', 'the focus is on what is set for this window');
});

test('a pane a little narrower than the office cuts both side walls alike; one narrower still draws it small, unless a size was picked', () => {
  const page = openPage();
  const at = (cw, dpr = 2, size = null) => {
    const app = office(page, dpr);
    app.prefs.size = size;
    app._viewport = () => ({ cw, ch: 800, dpr });
    app._freshOffice();
    app._resize(true);
    app._ingest(app.snapshot);
    return { scale: app.scale, w: app.layout.w, trimmed: page.$('scroller').classList.contains('is-trimmed'), left: app.canvas.style.marginLeft, now: app._sizeNow() };
  };
  assert.deepEqual(at(440), { scale: 1, w: 18, trimmed: false, left: '', now: 'normal' });
  assert.deepEqual(at(420), { scale: 1, w: 18, trimmed: true, left: '-6px', now: 'normal' });
  assert.deepEqual(at(384), { scale: 1, w: 18, trimmed: true, left: '-24px', now: 'normal' }, 'only wall is cut');
  const slim = at(360);
  assert.deepEqual([slim.scale, slim.trimmed, slim.now], [0.5, false, 'small']);
  assert.deepEqual(at(360, 2, 'normal'), { scale: 1, w: 18, trimmed: false, left: '', now: 'normal' }, 'picked: it stays, and scrolls sideways');
  assert.deepEqual(at(360, 1), { scale: 1, w: 18, trimmed: false, left: '', now: 'normal' }, 'an ordinary screen has no smaller size');
});
