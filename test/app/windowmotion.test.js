// The 「更多」 menu and the windows it opens in motion, on the page's real markup: the elements have an animate() that notes what
// it is asked. What the windows draw inside is left out.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { App } from '../../src/app.js';
import { THEMES } from '../../src/office/palette.js';
import { makeT } from '../../src/shared/i18n.js';
import { openPage, stubRenderer } from '../helpers/minidom.js';

const WINDOWS = [
  // [the item in More, its layer, its dialog, how it closes]
  ['libraryToggle', 'galleryLayer', 'galleryDialog', '_closeGallery'],
  ['requirements', 'reqLayer', 'reqDialog', (app) => app.bench.close()],
  ['photoShot', 'photoLayer', 'photoDialog', '_closePhoto'],
  ['yearReport', 'reportLayer', 'reportDialog', '_closeReport'],
];
const MOVING = ['moreMenu', 'lookLayer', 'lookDialog', ...WINDOWS.flatMap(([, layer, dialog]) => [layer, dialog])];

/** An element's box (client px) as the page would measure it. */
const boxAt = (el, left, top, width, height) => {
  el.getBoundingClientRect = () => ({ left, top, width, height, right: left + width, bottom: top + height, x: left, y: top });
};

/** The office on demo data, its menu bound, the parts that move noting their animate() calls in `moves`. */
function office(page, { reduced = false, mode = 'plugin' } = {}) {
  const moves = [];
  for (const id of MOVING) {
    page.$(id).animate = (keyframes, timing) => {
      const a = { onfinish: null, oncancel: null, cancelled: false };
      a.cancel = () => {
        a.cancelled = true;
        queueMicrotask(() => a.oncancel && a.oncancel());
      };
      moves.push([id, keyframes, timing, a]);
      return a;
    };
  }
  const app = new App({ mode });
  app.lang = 'zh-CN';
  app.t = makeT('zh-CN');
  app.canvas = page.$('office');
  app.renderer = Object.assign(stubRenderer(), { drawBrand() {} });
  app.theme = THEMES.light;
  app.kvFetch = null;
  app._savePrefs = async () => {};
  app.sounds = { play() {}, unlock() {} };
  app.reducedMotion = reduced;
  app.prefs.demo = true;
  app._bindMenu();
  app._bindTips();
  app._bindReqs();
  app._bindLook();
  app._useDemo();
  app._renderChrome();
  app._takePhoto = () => {};
  for (const k of ['_reportRead', '_renderReport', '_renderReportPage', '_takeReportPhoto', '_checkReport']) app[k] = () => {};
  app.layout = app.layout || {};
  app.office = app.office || {};
  // More at the top right; the menu under it; each window in the middle.
  boxAt(page.$('moreToggle'), 1100, 8, 60, 28);
  boxAt(page.$('moreMenu'), 940, 42, 220, 400);
  for (const [, , dialog] of WINDOWS) boxAt(page.$(dialog), 220, 80, 760, 640);
  return { app, moves };
}
const ids = (moves) => moves.map(([id]) => id);
const shut = (app, close) => (typeof close === 'function' ? close(app) : app[close]());
const item = ($, id) => $('moreMenu').querySelectorAll('[data-item]').find((x) => x.dataset.item === id);

test('More pops out of its button: hanging from the middle of it, coming down a little', () => {
  const page = openPage();
  const { $ } = page;
  const { app, moves } = office(page);
  $('moreToggle').click();
  assert.equal(app.menuOpen, true);
  assert.deepEqual(ids(moves), ['moreMenu']);
  const [, keyframes, timing] = moves[0];
  assert.deepEqual(keyframes, [{ opacity: 0, transform: 'translate(0px, -4px) scale(.97)' }, { opacity: 1, transform: 'none' }]);
  assert.ok(timing.duration > 0 && timing.duration <= 200);
  assert.equal($('moreMenu').style.transformOrigin, '190px 0', "More's middle (1130) from the menu's left (940)");
});

/** The same page with everything in the menu moving too: `moves` notes the element, its frames, its timing and the animation; `shift` sets how far one has come. */
function sliding(page, opts) {
  const { app, moves } = office(page, opts);
  const menu = page.$('moreMenu');
  const shifts = new Map();
  page.win.getComputedStyle = (el) => ({ transform: shifts.has(el) ? `matrix(1, 0, 0, 1, ${shifts.get(el)}, 0)` : 'none', opacity: '1', zIndex: '31' });
  const Element = Object.getPrototypeOf(menu);
  delete menu.animate;
  Element.animate = function animate(keyframes, timing) {
    const a = { onfinish: null, oncancel: null, cancel() { a.cancelled = true; } };
    moves.push([this, keyframes, timing, a]);
    return a;
  };
  // Tall with the items, low with a list, its right edge where it was.
  menu.getBoundingClientRect = () => (app.menuList === 'main' ? { left: 940, top: 42, width: 220, height: 400, right: 1160, bottom: 442 } : { left: 900, top: 42, width: 260, height: 180, right: 1160, bottom: 222 });
  $click(page.$('moreToggle'));
  moves.length = 0;
  return { app, moves, menu, shifts, live: () => menu.querySelector('.menu-page'), pages: () => menu.querySelectorAll('.menu-page'), end: () => { delete Element.animate; } };
}
const $click = (el) => el.click();
const x = (n) => `translateX(${n}px)`;

test('the choices of an item come in from the right over the menu, which takes their size on the way and keeps its right edge; back they leave to the right', () => {
  const page = openPage();
  const { app, moves, menu, live, pages, end } = sliding(page);
  try {
    item(page.$, 'keepStandalone').click();
    const [choices, old] = pages();
    assert.equal(choices, live());
    assert.deepEqual(moves.map(([el]) => el), [choices, old, menu]);
    assert.deepEqual(moves[0][1], [{ transform: x(260) }, { transform: x(0) }]);
    assert.deepEqual(moves[1][1], [{ transform: x(0), opacity: 1 }, { transform: x(-65), opacity: 0.4 }]);
    assert.deepEqual(moves[2][1], [{ left: '940px', top: '42px', width: '220px', height: '400px' }, { left: '900px', top: '42px', width: '260px', height: '180px' }]);
    assert.ok(moves.every(([, , t]) => t.duration === moves[0][2].duration && t.duration >= 180 && t.duration <= 300), 'together, and slow enough to be seen');
    // The one that leaves is a picture: nothing in it can be reached, or be taken for an item.
    assert.deepEqual([old.inert, old.getAttribute('aria-hidden'), old.querySelectorAll('[data-item]').length, old.textContent.includes('形象库')], [true, 'true', 0, true]);
    assert.ok(menu.classList.contains('is-turning') && choices.classList.contains('is-over') && !old.classList.contains('is-over'));
    assert.deepEqual([app._menuItems().length, page.doc.activeElement.dataset.item], [5, 'keep:12h'], 'the menu is the new one at once');
    moves[2][3].onfinish();
    assert.deepEqual([pages().length, menu.classList.contains('is-turning'), choices.classList.contains('is-over'), choices.style.width], [1, false, false, '']);
    // Back: the menu under them again, they on top until they are out.
    moves.length = 0;
    menu.querySelector('.menu-back').click();
    const [main, left] = pages();
    assert.deepEqual(moves.map(([el]) => el), [left, main, menu]);
    assert.deepEqual(moves[0][1], [{ transform: x(0) }, { transform: x(260) }]);
    assert.equal(moves[0][2].fill, 'forwards', 'not back for a moment before it is taken away');
    assert.deepEqual(moves[1][1], [{ transform: x(-65), opacity: 0.4 }, { transform: x(0), opacity: 1 }]);
    assert.ok(left.classList.contains('is-over') && left.textContent.includes('12 小时'));
    assert.equal(page.doc.activeElement.dataset.item, 'keepStandalone');
  } finally {
    end();
  }
});

test('turned round on the way, both pages go back from where they are; closed on the way, nothing is left', () => {
  const page = openPage();
  const { app, moves, menu, shifts, pages, end } = sliding(page);
  try {
    item(page.$, 'officeSize').click();
    const [choices, old] = pages();
    shifts.set(choices, 100);
    shifts.set(old, -40);
    const running = moves[2][3];
    moves.length = 0;
    menu.querySelector('.menu-back').click();
    assert.ok(running.cancelled);
    assert.equal(pages().length, 2, 'the picture of the first way is gone');
    assert.deepEqual([moves[0][1][0].transform, moves[1][1][0].transform], [x(100), x(-40)]);
    shifts.clear();
    moves.length = 0;
    item(page.$, 'officeSize').click();
    app._closeMenu(false);
    assert.equal(menu.hidden, true);
    page.$('moreToggle').click();
    assert.deepEqual([pages().length, menu.classList.contains('is-turning'), app.menuList], [1, false, 'main']);
  } finally {
    end();
  }
});

test('with reduced motion the choices are simply there, and the menu again', () => {
  const page = openPage();
  const { app, moves, menu, pages, end } = sliding(page, { reduced: true });
  try {
    item(page.$, 'officeSize').click();
    assert.deepEqual([app.menuList, moves.length, pages().length, menu.classList.contains('is-turning')], ['size', 0, 1, false]);
    menu.querySelector('.menu-back').click();
    assert.deepEqual([app.menuList, moves.length, pages().length], ['main', 0, 1]);
  } finally {
    end();
  }
});

test('each window More opens grows out of the item picked while the veil darkens; a switch in it moves nothing', () => {
  for (const [id, layer, dialog, close] of WINDOWS) {
    const page = openPage();
    const { $ } = page;
    const { app, moves } = office(page);
    $('moreToggle').click();
    const picked = item($, id);
    assert.ok(picked, id);
    boxAt(picked, 950, 200, 200, 32);
    moves.length = 0;
    picked.click();
    assert.equal($(layer).hidden, false, id);
    assert.deepEqual(ids(moves), [layer, dialog], `${id}: the veil, then the window`);
    assert.deepEqual(moves[0][1], [{ opacity: 0 }, { opacity: 1 }]);
    assert.deepEqual(moves[1][1], [{ opacity: 0, transform: 'scale(.84)' }, { opacity: 1, transform: 'none' }]);
    // Out of the item's middle (1050, 216), in the window's own terms.
    assert.equal($(dialog).style.transformOrigin, '830px 136px', id);
    moves[1][3].onfinish();
    assert.equal($(dialog).style.transformOrigin, '', `${id}: put back once it has come`);
    shut(app, close);
    assert.equal($(layer).hidden, true, id);
  }
  // A switch (the sounds) opens nothing: only the menu moved.
  const page = openPage();
  const { $ } = page;
  const { moves } = office(page);
  $('moreToggle').click();
  item($, 'soundToggle').click();
  assert.deepEqual(ids(moves), ['moreMenu']);
});

test('closed while it still grows, a window stops there at once; opened again it comes again', () => {
  for (const [id, layer, dialog, close] of WINDOWS) {
    const page = openPage();
    const { $ } = page;
    const { app, moves } = office(page);
    $('moreToggle').click();
    boxAt(item($, id), 950, 200, 200, 32);
    item($, id).click();
    const grow = moves.find(([x]) => x === dialog)[3];
    shut(app, close);
    assert.equal(grow.cancelled, true, id);
    assert.equal($(dialog).style.transformOrigin, '', `${id}: nothing left set`);
    moves.length = 0;
    $('moreToggle').click();
    item($, id).click();
    assert.deepEqual(ids(moves).filter((x) => x === layer || x === dialog), [layer, dialog], `${id}: again`);
  }
});

test('the custom look window grows out of 「换形象」, the button that opened it', () => {
  const page = openPage();
  const { $ } = page;
  // Looks are put on outside the demo in Cindy; the page by itself has them on its demo too.
  const { app, moves } = office(page, { mode: 'standalone' });
  app._renderLook = () => {};
  app._select('companion:demo-buddy-apricot');
  const btn = $('spLook');
  assert.ok(btn && !btn.hidden, '「换形象」 in the panel');
  boxAt(btn, 1000, 500, 80, 28);
  boxAt($('lookDialog'), 220, 60, 760, 680);
  moves.length = 0;
  btn.click();
  assert.equal(app.lookOpen, true);
  assert.deepEqual(ids(moves), ['lookLayer', 'lookDialog']);
  assert.equal($('lookDialog').style.transformOrigin, '820px 454px');
  app._closeLook();
  assert.equal($('lookDialog').style.transformOrigin, '');
});

test('with reduced motion nothing moves: the menu and every window simply show', () => {
  for (const [id, layer, , close] of WINDOWS) {
    const page = openPage();
    const { $ } = page;
    const { app, moves } = office(page, { reduced: true });
    $('moreToggle').click();
    item($, id).click();
    assert.equal($(layer).hidden, false, id);
    assert.deepEqual(moves, [], id);
    shut(app, close);
  }
});
