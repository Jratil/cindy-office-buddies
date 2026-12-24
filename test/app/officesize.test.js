// Two settings under More: how big the office is drawn (office/render.js sizeScale; a pinch and the + and - keys too) and where the lounge
// stands (office/lounge.js LOUNGE_PLACES).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { App, prefsFromStore, prefsToStore } from '../../src/app.js';
import { sizeScale, pickScale, crispScales, baseScale } from '../../src/office/render.js';
import { OFFICE_SIZES, officeSizeId } from '../../src/office/layout.js';
import { LOUNGE_PLACES } from '../../src/office/lounge.js';
import { TILE } from '../../src/office/behavior.js';
import { menuItem, sizeItems, loungeItems, chipTip } from '../../src/ui/tips.js';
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

test('both are saved once picked, and only a value there is', () => {
  const defaults = { order: [], loungeAt: null, size: null };
  const fresh = prefsFromStore(null, defaults);
  assert.deepEqual([fresh.loungeAt, fresh.size], [null, null]);
  assert.ok(!('loungeAt' in prefsToStore(fresh)) && !('size' in prefsToStore(fresh)));
  for (const size of OFFICE_SIZES) assert.equal(prefsFromStore(prefsToStore({ ...fresh, size }), defaults).size, size);
  for (const loungeAt of LOUNGE_PLACES) assert.equal(prefsFromStore(prefsToStore({ ...fresh, loungeAt }), defaults).loungeAt, loungeAt);
  assert.deepEqual([prefsFromStore({ size: 'xl', loungeAt: 'roof' }, defaults).size, prefsFromStore({ size: 'xl', loungeAt: 'roof' }, defaults).loungeAt], [null, null]);
});

test('their items say what is set and have more behind them; their lists mark it, and only sizes this screen has are listed', () => {
  const t = makeT('zh-CN');
  assert.deepEqual([menuItem('officeSize', {}, t).state, menuItem('officeSize', { size: 'large' }, t).state], ['标准', '大']);
  assert.deepEqual([menuItem('loungeAt', {}, t).state, menuItem('loungeAt', { loungeAt: 'bottom' }, t).state], ['中间', '最下面']);
  for (const id of ['officeSize', 'loungeAt']) assert.ok(menuItem(id, {}, t).more && chipTip(id, {}, t).body);
  assert.deepEqual(sizeItems(['normal', 'large'], 'small', t).map((x) => [x.id, x.checked]), [['size:normal', true], ['size:large', false]]);
  assert.deepEqual(loungeItems('middle', t).map((x) => [x.id, x.checked]), [['lounge:middle', true], ['lounge:bottom', false]]);
  for (const lang of ['zh-CN', 'en']) for (const k of [...OFFICE_SIZES.flatMap((x) => ['size_' + x, 'sizeShort_' + x]), ...LOUNGE_PLACES.flatMap((x) => ['loungeAt_' + x, 'loungeShort_' + x])]) assert.ok(hasString(lang, k), `${lang} ${k}`);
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
  pick('lounge:bottom');
  assert.ok(y(app.layout) > y(was) || was.lounges[0].y > was.zones.filter((z) => z.tier === 'teams').at(-1).y);
  assert.ok(app.layout.zones.filter((z) => z.tier === 'teams').every((z) => z.y < y(app.layout)));
  const now = app.layout;
  pick('lounge:bottom');
  assert.equal(app.layout, now);
  pick('lounge:middle');
  assert.ok(app.layout.zones.filter((z) => z.tier === 'teams').every((z) => z.y > y(app.layout)));
  assert.deepEqual(app.saved, ['loungeAt', 'loungeAt', 'loungeAt']);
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
