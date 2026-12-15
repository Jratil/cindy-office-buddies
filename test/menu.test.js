// The top bar keeps the search and 「更多」; the look library, hiding quiet projects and the sounds, which had a
// button of their own there, are items of the menu.
// They do what they did, by mouse and by keyboard, each says how it is set, and muted sounds can still be
// seen at a glance. Driven on the page's real markup (minidom.js); which item is in which group:
// test/tips.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { App } from '../src/app.js';
import { MORE_GROUPS } from '../src/tips.js';
import { PRESETS } from '../src/lookpresets.js';
import { THEMES } from '../src/palette.js';
import { makeT } from '../src/i18n.js';
import { setDemoClock } from '../src/democlock.js';
import { openPage, stubRenderer } from './minidom.js';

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
  assert.match($('searchTip').textContent, /搜索.*快捷键：\/ 或 (⌘K|Ctrl\+K)/, 'its tip names the keys');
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
  const code = fs.readFileSync(new URL('../src/app.js', import.meta.url), 'utf8');
  const css = fs.readFileSync(new URL('../src/view/office.css', import.meta.url), 'utf8');
  const { $ } = openPage();
  // Made by the page when it is needed: a button, and what the summaries' pages are made of (searchui.js).
  const pages = fs.readFileSync(new URL('../src/searchui.js', import.meta.url), 'utf8');
  const made = new Set(['noticeAction', ...[...pages.matchAll(/ id="([\w-]+)"/g)].map((m) => m[1])]);
  const missing = [...new Set([...code.matchAll(/\$\('([\w-]+)'\)/g)].map((m) => m[1]))].filter((id) => !made.has(id) && !$(id));
  assert.deepEqual(missing, []);
  const styled = [...new Set([...css.matchAll(/#([A-Za-z][\w-]*)/g)].map((m) => m[1]))].filter((id) => !/^([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(id));
  assert.ok(styled.includes('moreToggle'));
  assert.deepEqual(styled.filter((id) => !made.has(id) && !$(id)), []);
});

test('the menu in groups, a thin line between two: none where a group has nothing to show today', () => {
  const groups = ($) => {
    const out = [[]];
    for (const el of $('moreMenu').children) {
      if (el.getAttribute('role') === 'separator') out.push([]);
      else out.at(-1).push(el.dataset.item);
    }
    return out;
  };
  const noon = (m, d) => new Date(2026, m - 1, d, 12).getTime();
  try {
    // A day in December, one between the years, one in July without any decorations.
    for (const [at, decor] of [[noon(12, 10), ['xmasToggle']], [noon(12, 28), ['xmasToggle', 'newYearToggle']], [noon(7, 1), null]]) {
      setDemoClock(at);
      const page = openPage();
      office(page);
      page.click(page.$('moreToggle'));
      assert.deepEqual(groups(page.$), [MORE_GROUPS[0], MORE_GROUPS[1], MORE_GROUPS[2], ...(decor ? [decor] : []), MORE_GROUPS[4]], new Date(at).toDateString());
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

  test(`quiet projects hidden and shown from the menu, by ${how}: kept, followed at once, and it says how many`, () => {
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
    assert.equal(doc.activeElement, $('moreToggle'), 'focus back on 「更多」');
    click($('moreToggle'));
    const eye = item($, 'quietToggle');
    assert.deepEqual([state($, 'quietToggle'), eye.getAttribute('aria-checked')], [zh('menu_hidden', { n: app.model.hiddenTeams }), 'true']);
    assert.equal(eye.querySelector('.menu-state').getAttribute('aria-hidden'), null, 'how many is said to screen readers too');
    press('Escape');
    pick(page, 'quietToggle', how);
    assert.equal(app.prefs.hideQuiet, false);
    assert.equal(teams(), all);
    assert.equal($('quietNote').hidden, true);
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
    assert.equal(doc.activeElement, $('moreToggle'));
    click($('moreToggle'));
    assert.deepEqual([state($, 'soundToggle'), item($, 'soundToggle').getAttribute('aria-checked')], ['关', 'false']);
    const struck = item($, 'soundToggle').querySelector('svg').innerHTML;
    press('Escape');
    pick(page, 'soundToggle', how);
    assert.equal(app.prefs.muted, false);
    assert.deepEqual(app.played, ['wait']);
    assert.equal($('moreToggle').querySelector('.chip-muted'), null);
    click($('moreToggle'));
    assert.notEqual(item($, 'soundToggle').querySelector('svg').innerHTML, struck, 'its icon shows how it is set');
  });
}

test('every item is reached with the arrows, Home and End, and says what it does: in its title, or under its "?", one at a time', () => {
  const page = openPage();
  const { $, press, click, doc, fire } = page;
  const app = office(page, { lang: 'en' });
  $('moreToggle').focus();
  press('ArrowUp');
  const items = $('moreMenu').querySelectorAll('[data-item]');
  assert.equal(doc.activeElement, items.at(-1), 'the up arrow: the last');
  press('Home');
  const walked = [];
  for (let i = 0; i < items.length; i++) {
    const at = doc.activeElement;
    walked.push(at.dataset.item);
    const help = at.querySelector('.menu-help');
    const tip = help && $(at.getAttribute('aria-describedby'));
    assert.ok(help ? !tip.hidden && tip.textContent : at.title, `${at.dataset.item} explains itself`);
    const up = doc.querySelectorAll('.tip-help').filter((x) => !x.hidden);
    assert.deepEqual(up, help ? [tip] : [], `${at.dataset.item}: no other tip up`);
    press('ArrowDown');
  }
  assert.deepEqual(walked, items.map((x) => x.dataset.item));
  assert.equal(doc.activeElement, items[0], 'round to the first');
  press('End');
  assert.equal(doc.activeElement, items.at(-1));
  assert.equal(item($, 'summaries'), null);
  const help = item($, 'keepStandalone').querySelector('.menu-help');
  fire(help, 'pointerover');
  assert.equal($('keepTip').hidden, false);
  fire(help, 'pointerout');
  click(help);
  assert.equal(app.menuList, 'main');
  assert.equal($('keepTip').hidden, false);
  click(help);
  assert.equal($('keepTip').hidden, true);
  press('Escape');
  assert.ok(doc.querySelectorAll('.tip-help').every((x) => x.hidden), 'none left once it is closed');
});

test('the open menu is made again only when something in it changed, and keeps the focus where it was', async () => {
  const page = openPage();
  const { $, press, doc } = page;
  const app = office(page);
  $('moreToggle').focus();
  press('ArrowDown');
  press('ArrowDown');
  const was = doc.activeElement;
  assert.equal(was.dataset.item, 'quietToggle');
  app._renderChrome();
  assert.equal(doc.activeElement, was, 'nothing changed: the same element');
  // A look kept from a chat meanwhile: the library's count follows, the focus stays on the same item.
  await app._useLooks({}, { mine: { k: 'three' } });
  assert.equal(state($, 'libraryToggle'), zh('menu_looks', { n: PRESETS.length + 1 }));
  assert.equal(doc.activeElement.dataset.item, 'quietToggle', 'made again: the focus on the same item');
});
