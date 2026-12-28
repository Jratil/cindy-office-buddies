// The top bar and the 「更多」 menu, driven on the page's real markup by mouse and by keyboard. Which item is in which group:
// test/ui/tips.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { App } from '../../src/app.js';
import { MORE_SECTIONS, chipTip } from '../../src/ui/tips.js';
import { PRESETS } from '../../src/looks/lookpresets.js';
import { THEMES } from '../../src/office/palette.js';
import { makeT } from '../../src/shared/i18n.js';
import { setDemoClock } from '../../src/demo/democlock.js';
import { openPage, stubRenderer } from '../helpers/minidom.js';
import { findKeyName } from '../../src/multica/page.js';

const zh = makeT('zh-CN');
const en = makeT('en');

/** The office on demo data with its top bar and menu bound, as the full page (nothing is saved anywhere). */
function office(page, { mode = 'plugin', lang = 'zh-CN' } = {}) {
  const app = new App({ mode });
  app.lang = lang;
  app.t = makeT(lang);
  app.canvas = page.$('office');
  app.renderer = stubRenderer();
  app.theme = THEMES.light;
  app.kvFetch = null;
  app.saved = [];
  app._savePrefs = async (...keys) => { app.saved.push(...keys); };
  app.played = [];
  app.sounds = { play: (kind) => app.played.push(kind), unlock() {} };
  app.prefs.demo = true;
  app._bindMenu();
  app._bindSearch();
  app._bindGallery();
  app._bindTips();
  app._useDemo();
  app._renderChrome();
  return app;
}

const bar = ($) => $('tools').children.map((b) => b.id);
const item = ($, id) => $('moreMenu').querySelector(`[data-item="${id}"]`);
const state = ($, id) => item($, id).querySelector('.menu-state').textContent;

test('the top bar has the search and 「更多」, and no other button', () => {
  const page = openPage();
  const { $ } = page;
  assert.deepEqual(bar($), ['searchToggle', 'moreToggle'], 'in the markup');
  office(page);
  assert.deepEqual(bar($), ['searchToggle', 'moreToggle'], 'and once drawn');
  assert.deepEqual($('tools').querySelectorAll('button').length, 2);
  assert.deepEqual([$('searchToggle').textContent, $('moreToggle').textContent], ['搜索', '更多']);
  assert.ok($('searchToggle').querySelector('svg') && $('searchToggle').getAttribute('aria-describedby') === 'searchTip');
  assert.ok($('searchTip').textContent.includes(`快捷键：/ 或 ${findKeyName()}`), 'its tip names the keys, as the board does');
  for (const gone of ['libraryToggle', 'quietToggle', 'soundToggle', 'libraryTip', 'quietTip', 'soundTip']) assert.equal($(gone), null, gone);
  const other = openPage();
  office(other, { lang: 'en' });
  assert.deepEqual([other.$('searchToggle').textContent, other.$('moreToggle').textContent], ['Search', 'More']);
});

test('the two buttons keep their words while there is room for them: they go first, then the counters get a line of their own', () => {
  const page = openPage();
  const { $, win } = page;
  const app = office(page);
  // How wide everything is: the title, the counters, the buttons with and without their words.
  const wraps = (width) => {
    win.innerWidth = width;
    const at = (top) => ({ top, left: 0, right: 0, bottom: top, width: 0, height: 0 });
    page.doc.querySelector('.brand').getBoundingClientRect = () => at(0);
    $('tools').getBoundingClientRect = () => at(172 + 480 + ($('topbar').classList.contains('is-tight') ? 66 : 142) > width ? 40 : 0);
    app._fitTopbar();
    return ['is-tight', 'is-split'].filter((c) => $('topbar').classList.contains(c));
  };
  assert.deepEqual([1200, 800, 794, 793, 718, 717, 700, 640, 320].map((w) => [w, ...wraps(w)]), [[1200], [800], [794], [793, 'is-tight'], [718, 'is-tight'], [717, 'is-split'], [700, 'is-split'], [640], [320]]);
  wraps(1200);
  assert.deepEqual([$('searchToggle').getAttribute('aria-label'), $('searchToggle').querySelector('.chip-label').textContent], ['搜索', '搜索'], 'screen readers hear it either way');
});

test('nothing in the page\'s code or stylesheet points at an element that is not there', () => {
  const code = fs.readFileSync(new URL('../../src/app.js', import.meta.url), 'utf8');
  const css = fs.readFileSync(new URL('../../src/view/office.css', import.meta.url), 'utf8');
  const { $ } = openPage();
  // Made by the page when it is needed.
  const pages = fs.readFileSync(new URL('../../src/search/searchui.js', import.meta.url), 'utf8');
  const made = new Set(['noticeAction', ...[...pages.matchAll(/ id="([\w-]+)"/g)].map((m) => m[1])]);
  const missing = [...new Set([...code.matchAll(/\$\('([\w-]+)'\)/g)].map((m) => m[1]))].filter((id) => !made.has(id) && !$(id));
  assert.deepEqual(missing, []);
  const styled = [...new Set([...css.matchAll(/#([A-Za-z][\w-]*)/g)].map((m) => m[1]))].filter((id) => !/^([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(id));
  assert.ok(styled.includes('moreToggle'));
  assert.deepEqual(styled.filter((id) => !made.has(id) && !$(id)), []);
});

test('the menu in groups, each under its name, a thin line between two: none where a group has nothing to show today, nor what the classic layout has no use for', () => {
  const groups = ($) => {
    const out = [[]];
    for (const el of $('moreMenu').querySelector('.menu-page').children) {
      if (el.getAttribute('role') === 'separator') out.push([]);
      else out.at(-1).push(el.classList.contains('menu-cat') ? `# ${el.textContent}` : el.dataset.item);
    }
    return out;
  };
  const [work, layout, sessions, , prefs] = MORE_SECTIONS.map((s) => [`# ${zh(s.key)}`, ...s.items]);
  const noon = (m, d) => new Date(2026, m - 1, d, 12).getTime();
  try {
    // Before Christmas, the last day of its decorations, the first without them, and a day in July without any.
    for (const [at, decor] of [[noon(12, 10), ['xmasToggle']], [noon(12, 27), ['xmasToggle', 'newYearToggle']], [noon(12, 28), ['newYearToggle']], [noon(7, 1), null]]) {
      setDemoClock(at);
      const page = openPage();
      const app = office(page);
      page.click(page.$('moreToggle'));
      const season = decor ? [['# 节日装扮', ...decor]] : [];
      assert.deepEqual(groups(page.$), [work, layout, sessions, ...season, prefs], new Date(at).toDateString());
      // Its corners stand where there is room: no place to pick for the sports rooms. And it has the one floor.
      app._toggleStyle();
      assert.deepEqual(groups(page.$), [work, layout.filter((id) => id !== 'sportsAt' && id !== 'floors'), sessions, ...season, prefs], 'classic');
    }
  } finally {
    setDemoClock(null);
  }
});

/** Opens the menu and picks an item, with the mouse or with the keyboard alone (from 「更多」, arrow by arrow). */
function pick(page, id, how) {
  const { $, click, press, doc } = page;
  if (how === 'mouse') {
    click($('moreToggle'));
    click(item($, id));
    return;
  }
  $('moreToggle').focus();
  press('Enter');
  assert.equal($('moreMenu').hidden, false, 'Enter on 「更多」 opens it');
  for (let i = 0; doc.activeElement.dataset.item !== id; i++) {
    assert.ok(i < 20, `${id} is reached with the arrows`);
    press('ArrowDown');
  }
  press('Enter');
}

for (const how of ['mouse', 'keyboard']) {
  test(`the look library from the menu, by ${how}: it opens, and focus goes back to 「更多」 when it closes`, () => {
    const page = openPage();
    const { $, click, press, doc } = page;
    office(page);
    click($('moreToggle'));
    assert.equal(item($, 'libraryToggle').querySelector('.menu-label').textContent, '形象库');
    assert.equal(state($, 'libraryToggle'), zh('menu_looks', { n: PRESETS.length }), 'how many looks there are');
    press('Escape');
    for (const close of [() => press('Escape'), () => click($('galleryClose'))]) {
      pick(page, 'libraryToggle', how);
      assert.equal($('moreMenu').hidden, true, 'the menu closes');
      assert.equal($('galleryLayer').hidden, false, 'the library is open');
      assert.equal($('app').inert, true);
      assert.ok($('galleryDialog').contains(doc.activeElement));
      close();
      assert.equal($('galleryLayer').hidden, true);
      assert.equal(doc.activeElement, $('moreToggle'));
    }
  });

  test(`quiet projects hidden and shown from the menu, by ${how}: kept, followed at once, and it says how many; the menu stays`, () => {
    const page = openPage();
    const { $, click, press, doc } = page;
    const app = office(page);
    const teams = () => app.model.teams.length;
    const all = teams();
    click($('moreToggle'));
    assert.deepEqual([state($, 'quietToggle'), item($, 'quietToggle').getAttribute('aria-checked')], ['关', 'false']);
    press('Escape');
    pick(page, 'quietToggle', how);
    assert.equal(app.prefs.hideQuiet, true);
    assert.deepEqual(app.saved, ['hideQuiet'], 'only that switch is saved');
    assert.ok(teams() < all, 'the office follows');
    assert.equal($('quietNote').hidden, false, 'said under the top bar too');
    assert.deepEqual([$('moreMenu').hidden, doc.activeElement.dataset.item], [false, 'quietToggle'], 'the menu stays, with the focus on the switch');
    const eye = item($, 'quietToggle');
    assert.deepEqual([state($, 'quietToggle'), eye.getAttribute('aria-checked')], [zh('menu_hidden', { n: app.model.hiddenTeams }), 'true']);
    assert.equal(eye.querySelector('.menu-state').getAttribute('aria-hidden'), null, 'how many is said to screen readers too');
    if (how === 'mouse') click(eye);
    else press('Enter');
    assert.equal(app.prefs.hideQuiet, false);
    assert.equal(teams(), all);
    assert.equal($('quietNote').hidden, true);
    press('Escape');
    assert.deepEqual([$('moreMenu').hidden, doc.activeElement], [true, $('moreToggle')], 'closed, the focus back on 「更多」');
  });

  test(`sounds muted and back from the menu, by ${how}: kept, said, a ding once they are back; muted, 「更多」 shows it at a glance`, () => {
    const page = openPage();
    const { $, click, press, doc } = page;
    const app = office(page);
    assert.equal($('moreToggle').querySelector('.chip-muted'), null);
    assert.equal($('moreToggle').getAttribute('aria-label'), '更多');
    pick(page, 'soundToggle', how);
    assert.equal(app.prefs.muted, true);
    assert.deepEqual(app.saved, ['muted']);
    assert.equal($('srLive').textContent, zh('said_muted'));
    assert.deepEqual(app.played, []);
    // The small struck-out speaker on 「更多」, and in its name for who does not see it.
    assert.ok($('moreToggle').querySelector('.chip-muted svg'));
    assert.equal($('moreToggle').getAttribute('aria-label'), '更多 · 提示音已静音');
    assert.equal($('moreToggle').textContent, '更多', 'no more words than before');
    assert.deepEqual([state($, 'soundToggle'), item($, 'soundToggle').getAttribute('aria-checked'), doc.activeElement.dataset.item], ['关', 'false', 'soundToggle']);
    const struck = item($, 'soundToggle').querySelector('svg').innerHTML;
    if (how === 'mouse') click(item($, 'soundToggle'));
    else press('Enter');
    assert.equal(app.prefs.muted, false);
    assert.deepEqual(app.played, ['wait']);
    assert.equal($('moreToggle').querySelector('.chip-muted'), null);
    assert.notEqual(item($, 'soundToggle').querySelector('svg').innerHTML, struck, 'its icon shows how it is set');
  });
}

test('every item is reached with the arrows, Home and End, and says what it does in its title', () => {
  const page = openPage();
  const { $, press, doc } = page;
  office(page, { lang: 'en' });
  $('moreToggle').focus();
  press('ArrowUp');
  const items = $('moreMenu').querySelectorAll('[data-item]');
  assert.equal(doc.activeElement, items.at(-1), 'the up arrow: the last');
  press('Home');
  const walked = [];
  for (let i = 0; i < items.length; i++) {
    const at = doc.activeElement;
    walked.push(at.dataset.item);
    assert.ok(at.title, `${at.dataset.item} explains itself`);
    press('ArrowDown');
  }
  assert.deepEqual(walked, items.map((x) => x.dataset.item));
  assert.equal(doc.activeElement, items[0], 'round to the first');
  press('End');
  assert.equal(doc.activeElement, items.at(-1));
  assert.equal(item($, 'summaries'), null);
  assert.equal($('moreMenu').querySelector('.menu-help'), null, 'no "?" among them');
});

/** The items with choices behind them, and what the list of each is called in the page. */
const LISTS = [['officeSize', 'size'], ['officeParts', 'parts'], ['loungeAt', 'lounge'], ['sportsAt', 'sports'], ['floors', 'floor'], ['deskStay', 'stay'], ['keepStandalone', 'keep'], ['standaloneAt', 'at'], ['demoTime', 'time']];

test('what has choices behind it says so; they come in under a head with its name and the way back: by a click, Enter or the right arrow, and back by a click, Escape or the left one', () => {
  const page = openPage();
  const { $, press, click, doc, fire } = page;
  const app = office(page);
  click($('moreToggle'));
  const ways = $('moreMenu').querySelectorAll('[data-item]').filter((b) => b.querySelector('.menu-more'));
  assert.deepEqual(ways.map((b) => b.dataset.item).sort(), [...LISTS.map(([id]) => id), 'changes'].sort()); // what is new: test/app/news.test.js
  assert.ok(ways.every((b) => b.getAttribute('aria-haspopup') === 'menu'));
  const on = { click: (id) => click(item($, id)), Enter: (id) => { item($, id).focus(); press('Enter'); }, ArrowRight: (id) => { item($, id).focus(); press('ArrowRight'); } };
  const off = { click: () => click($('moreMenu').querySelector('.menu-back')), Escape: () => press('Escape'), ArrowLeft: () => press('ArrowLeft') };
  for (const [id, list] of LISTS) {
    const label = item($, id).querySelector('.menu-label').textContent;
    for (const [i, how] of Object.keys(on).entries()) {
      on[how](id);
      const page1 = $('moreMenu').querySelector('.menu-page');
      const [head, ...rows] = page1.children;
      assert.deepEqual([app.menuList, head.querySelector('.menu-label').textContent], [list, label], `${id} by ${how}`);
      assert.ok(rows.length && rows.filter((x) => x.dataset.item).every((x) => ['menuitemradio', 'menuitemcheckbox'].includes(x.getAttribute('role'))), `${id}: its choices`);
      assert.equal(page1.querySelectorAll('[data-item]').some((x) => x.dataset.item === 'libraryToggle'), false, 'in the place of the menu');
      const set = rows.find((x) => x.getAttribute('role') === 'menuitemradio' && x.getAttribute('aria-checked') === 'true') || rows[0];
      assert.equal(doc.activeElement, set, `${id}: the focus on the one that is set`);
      // The way back is a row like the others for the arrows.
      press('Home');
      assert.ok(doc.activeElement.classList.contains('menu-back'));
      off[Object.keys(off)[i]]();
      assert.deepEqual([app.menuList, $('moreMenu').hidden, doc.activeElement.dataset.item], ['main', false, id], `${id}: back on it`);
    }
  }
  item($, 'photoShot').focus();
  press('ArrowRight');
  press('ArrowLeft');
  assert.deepEqual([app.menuList, doc.activeElement.dataset.item], ['main', 'photoShot'], 'nothing further in, nothing to go back to');
  press('Escape');
  assert.equal($('moreMenu').hidden, true);
  // In a short window the menu is scrolled: the list begins at its top, back the menu is where it was. No list is narrower than the menu.
  click($('moreToggle'));
  const menu = $('moreMenu');
  menu.scrollTop = 120;
  click(item($, 'demoTime'));
  assert.deepEqual([menu.scrollTop, menu.style.minWidth], [0, menu.offsetWidth + 'px']);
  menu.scrollTop = 40;
  press('Escape');
  assert.deepEqual([menu.scrollTop, menu.style.minWidth], [120, '']);
  // Closed from a list by a click elsewhere it opens at the beginning again.
  click(item($, 'officeSize'));
  fire($('stage'), 'pointerdown', { button: 0 });
  assert.equal($('moreMenu').hidden, true);
  click($('moreToggle'));
  assert.deepEqual([app.menuList, menu.style.minWidth], ['main', '']);
});

test('the "?" beside the head of a list says what the choices are about: over it, by a tap, or with the focus on its row; one tip, gone with the list', () => {
  const page = openPage();
  const { $, press, click, fire } = page;
  const app = office(page, { lang: 'en' });
  const tip = $('menuTip');
  for (const [id] of LISTS) {
    click($('moreToggle'));
    click(item($, id));
    const help = $('moreMenu').querySelector('.menu-help');
    const back = $('moreMenu').querySelector('.menu-back');
    assert.deepEqual([tip.hidden, back.getAttribute('aria-describedby')], [true, 'menuTip'], id);
    fire(help, 'pointerover');
    const said = [tip.querySelector('.tip-title').textContent, tip.querySelector('.tip-body').textContent];
    const { title, body } = chipTip(id, app._tipState(), en);
    assert.deepEqual([tip.hidden, said], [false, [title, body]], id);
    fire(help, 'pointerout');
    assert.equal(tip.hidden, true);
    click(help);
    assert.equal(tip.hidden, false, 'a tap shows it, and goes nowhere');
    assert.ok($('moreMenu').querySelector('.menu-help'));
    click(help);
    assert.equal(tip.hidden, true, 'another hides it');
    press('Home');
    assert.equal(tip.hidden, false, 'by the keyboard on the way back');
    press('ArrowDown');
    assert.equal(tip.hidden, true);
    click(help);
    press('Escape');
    assert.equal(tip.hidden, true, 'gone with the list');
    click(item($, id));
    assert.equal(tip.hidden, true, 'and not up at once in the next one');
    press('Escape');
    press('Escape');
  }
});

test('the open menu is made again only when something in it changed, and keeps the focus where it was', async () => {
  const page = openPage();
  const { $, press, doc } = page;
  const app = office(page);
  $('moreToggle').focus();
  for (let i = 0; i < 3; i++) press('ArrowDown');
  const was = doc.activeElement;
  assert.equal(was.dataset.item, 'arrangeToggle');
  app._renderChrome();
  assert.equal(doc.activeElement, was, 'nothing changed: the same element');
  // A look kept from a chat meanwhile: the library's count follows, the focus stays on the same item.
  await app._useLooks({}, { mine: { k: 'three' } });
  assert.equal(state($, 'libraryToggle'), zh('menu_looks', { n: PRESETS.length + 1 }));
  assert.equal(doc.activeElement.dataset.item, 'arrangeToggle', 'made again: the focus on the same item');
});
