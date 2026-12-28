// Where the conversation area's row goes: below the projects (the default) or above them. The menu is driven on the page's
// real markup.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { App, prefsFromStore, prefsToStore, futurePlaces } from '../../src/app.js';
import { STANDALONE_AT_IDS, STANDALONE_AT_DEFAULT, standaloneAtId } from '../../src/office/model.js';
import { buildLayout } from '../../src/office/layout.js';
import { MORE_SECTIONS, chipTip, menuItem, standaloneAtItems } from '../../src/ui/tips.js';
import { THEMES } from '../../src/office/palette.js';
import { makeT, hasString } from '../../src/shared/i18n.js';
import { openPage, stubRenderer } from '../helpers/minidom.js';

test('the places: below the projects (the default) and above them; anything else is not a place', () => {
  assert.deepEqual(STANDALONE_AT_IDS, ['below', 'above']);
  assert.equal(STANDALONE_AT_DEFAULT, 'below');
  for (const k of STANDALONE_AT_IDS) assert.equal(standaloneAtId(k), k);
  for (const odd of [undefined, null, '', 'top', 'Above', ' above', 'below ', 1, true, {}, ['above'], 'constructor', '__proto__']) {
    assert.equal(standaloneAtId(odd), null, String(odd));
  }
});

test('kept with the switches once picked, read back as picked; never picked or unknown, nothing is kept and the row is below', () => {
  assert.equal(new App({ mode: 'plugin' }).prefs.standaloneAt, null, 'a new page: not picked');
  const defaults = { xmas: true, demo: false, hideQuiet: false, order: [], lang: null, style: 'open', styleChosen: false, seen: [], keepStandalone: null, standaloneAt: null };
  const fresh = prefsFromStore({}, defaults);
  assert.equal(fresh.standaloneAt, null, 'never picked');
  assert.ok(!('standaloneAt' in prefsToStore(fresh)), 'never picked: not saved, so a later default reaches it');
  for (const k of STANDALONE_AT_IDS) {
    const saved = prefsToStore({ ...fresh, standaloneAt: k });
    assert.equal(saved.standaloneAt, k, `${k} saved (below too, once picked)`);
    const back = prefsFromStore(JSON.parse(JSON.stringify(saved)), defaults);
    assert.equal(back.standaloneAt, k, `${k} read back`);
    assert.equal(back.keepStandalone, null, 'the keep is a setting of its own');
    assert.equal(prefsToStore({ ...back, xmas: false }).standaloneAt, k, `${k} kept when another switch is saved`);
  }
  for (const odd of ['top', '', 'ABOVE', 1, true, null, { at: 'above' }, ['above']]) {
    const p = prefsFromStore({ standaloneAt: odd, xmas: false }, defaults);
    assert.equal(p.standaloneAt, null, String(odd));
    assert.ok(!('standaloneAt' in prefsToStore(p)), `${String(odd)}: dropped, not saved back`);
    assert.equal(p.xmas, false, 'the other switches are still read');
  }
  assert.ok(!('standaloneAt' in prefsToStore({ ...fresh, standaloneAt: 'left' })), 'not a place: not saved');
});

test('under More, after the conversation area\'s keep: its item shows the place and has more behind it; its list checks the place, below marked default', () => {
  assert.deepEqual(MORE_SECTIONS.find((g) => g.items.includes('standaloneAt')).items, ['quietToggle', 'deskStay', 'keepStandalone', 'standaloneAt'], 'with whose desks there are and for how long');
  const zh = makeT('zh-CN');
  const en = makeT('en');
  const shown = (it) => ({ label: it.label, role: it.role, checked: it.checked, state: it.state, more: it.more });
  assert.deepEqual(shown(menuItem('standaloneAt', {}, zh)), { label: '零散会话位置', role: 'menuitem', checked: null, state: '后面', more: true });
  assert.equal(menuItem('standaloneAt', { standaloneAt: 'above' }, zh).state, '前面');
  assert.deepEqual(shown(menuItem('standaloneAt', { standaloneAt: 'above' }, en)), { label: 'Other conversations', role: 'menuitem', checked: null, state: 'Before', more: true });
  assert.equal(menuItem('standaloneAt', { standaloneAt: 'below' }, en).state, 'After');
  assert.equal(menuItem('standaloneAt', { standaloneAt: 'nope' }, en).state, 'After', 'unknown: after them');
  const row = (x) => [x.id, x.label, x.role, x.checked, x.state, x.title];
  assert.deepEqual(standaloneAtItems('above', zh).map(row), [
    ['at:below', '项目后面（默认）', 'menuitemradio', false, '', ''],
    ['at:above', '项目前面', 'menuitemradio', true, '当前', ''],
  ]);
  assert.deepEqual(standaloneAtItems(null, zh).map(row), [
    ['at:below', '项目后面（默认）', 'menuitemradio', true, '当前', ''],
    ['at:above', '项目前面', 'menuitemradio', false, '', ''],
  ]);
  assert.deepEqual(standaloneAtItems('above', en).map(row), [
    ['at:below', 'After the projects (default)', 'menuitemradio', false, '', ''],
    ['at:above', 'Before the projects', 'menuitemradio', true, 'Current', ''],
  ]);
  assert.deepEqual(standaloneAtItems('sideways', en).map((x) => [x.id, x.checked]), [['at:below', true], ['at:above', false]], 'unknown: below');
});

test('the "?" says in two short lines what it does; how it is set and what a click does, in both languages', () => {
  const zh = chipTip('standaloneAt', { standaloneAt: 'above' }, makeT('zh-CN'));
  assert.deepEqual(zh, { title: '零散会话放在哪', body: '接在所有项目后面，或者排在所有项目前面。', now: '现在：前面', click: '点开选一个位置' });
  const en = chipTip('standaloneAt', {}, makeT('en'));
  assert.deepEqual(en, { title: 'Where the other conversations go', body: 'After all the projects, or before them.', now: 'Now: After', click: 'Click to pick where' });
  assert.equal(chipTip('standaloneAt', { standaloneAt: 'below' }, makeT('zh-CN')).now, '现在：后面');
  assert.equal(chipTip('standaloneAt', { standaloneAt: 'above' }, makeT('en')).now, 'Now: Before');
  assert.ok(Array.from(zh.title + zh.body).length <= 40, 'short');
  assert.ok((en.title + en.body).length <= 120, 'short');
  for (const lang of ['zh-CN', 'en']) {
    for (const k of ['at', 'at_title', 'tip_at', 'tip_now_at', 'tip_click_at', ...STANDALONE_AT_IDS.flatMap((x) => ['at_' + x, 'atShort_' + x])]) assert.ok(hasString(lang, k), `${lang} ${k}`);
  }
});

test('the page asks for a floor plan in one place only, with all its settings: the one on screen, the arrange trial and the group photo\'s are alike', () => {
  const code = fs.readFileSync(new URL('../../src/app.js', import.meta.url), 'utf8');
  assert.equal(code.split('buildLayout(').length, 2);
  assert.ok(code.split('this._floorPlan(').length >= 4);
  const plan = (over) => Object.assign(Object.create(App.prototype), { model: { teams: [] }, prefs: { order: [], style: 'future', standaloneAt: 'above', cornersOff: [], future: futurePlaces(null), ...over } })._floorPlan(40, new Map(), 0);
  const [bottom, first, sports, classic, low] = [{ future: futurePlaces({ loungeWide: 'bottom' }) }, {}, { future: futurePlaces({ sportsWide: 'middle' }) }, { style: 'classic' }, { style: 'classic', loungeAt: 'bottom' }].map(plan);
  assert.equal(new Set([bottom, first, sports, classic, low].map((L) => L.signature)).size, 5, 'each setting is another plan');
  assert.ok([bottom, first, sports, classic, low].every((L) => L.me && L.meet && L.catBowl));
  assert.deepEqual([bottom, first, sports, classic, low].map((L) => L.corners.length), [3, 3, 3, 4, 4]);
});

// ── In the page ──

/** The office on demo data with its top bar and menu bound, as the full page (nothing is saved anywhere). */
function office(page, { lang = 'zh-CN' } = {}) {
  const app = new App({ mode: 'plugin' });
  app.lang = lang;
  app.t = makeT(lang);
  app.canvas = page.$('office');
  app.renderer = stubRenderer();
  app.theme = THEMES.light;
  app.kvFetch = null;
  app.saved = [];
  app._savePrefs = async (...keys) => { app.saved.push(...keys); };
  app.sounds = { play() {}, unlock() {} };
  app.prefs.demo = true;
  app._bindMenu();
  app._bindSearch();
  app._bindGallery();
  app._bindTips();
  app._useDemo();
  app._renderChrome();
  return app;
}

const item = ($, id) => $('moreMenu').querySelector(`[data-item="${id}"]`);
const checked = ($) => $('moreMenu').querySelectorAll('[data-item]').map((b) => [b.dataset.item, b.getAttribute('role'), b.getAttribute('aria-checked')]);
/** The areas of a floor plan and where they are. */
const plan = (L) => L.zones.map((z) => [z.kind, z.key, z.x, z.y, z.w, z.h]);

/** Opens the menu and the list of places, with the mouse or with the keyboard alone (from 「更多」, arrow by arrow). */
function openPlaces(page, how) {
  const { $, click, press, doc } = page;
  if (how === 'mouse') {
    click($('moreToggle'));
    click(item($, 'standaloneAt'));
    return;
  }
  $('moreToggle').focus();
  press('Enter');
  for (let i = 0; doc.activeElement.dataset.item !== 'standaloneAt'; i++) {
    assert.ok(i < 20, 'reached with the arrows');
    press('ArrowDown');
  }
  press('Enter');
}

/** Closes the menu, one step back at a time. */
const shut = ({ $, press }) => { while (!$('moreMenu').hidden) press('Escape'); };

/** Picks one of the places in that list, which stays with it marked. */
function pickPlace(page, id, how) {
  const { $, click, press, doc } = page;
  openPlaces(page, how);
  if (how === 'mouse') return click(item($, id));
  for (let i = 0; doc.activeElement.dataset.item !== id; i++) {
    assert.ok(i < 3, `${id} is reached with the arrows`);
    press('ArrowDown');
  }
  press('Enter');
}

for (const how of ['mouse', 'keyboard']) {
  test(`a place picked under More, by ${how}: a new floor plan at once, built with it, and only that field saved; the place it has, picked again, moves nothing`, () => {
    const page = openPage();
    const { $, click, press, doc } = page;
    const app = office(page);
    const first = { layout: app.layout, office: app.office };
    click($('moreToggle'));
    assert.equal(item($, 'standaloneAt').querySelector('.menu-state').textContent, '后面');
    press('Escape');
    // Its list opens in the same place, the place set checked and focused.
    openPlaces(page, how);
    assert.equal(app.menuList, 'at');
    assert.deepEqual(checked($), [['at:below', 'menuitemradio', 'true'], ['at:above', 'menuitemradio', 'false']]);
    assert.equal(doc.activeElement.dataset.item, 'at:below');
    shut(page);
    assert.equal(app.prefs.standaloneAt, null, 'only looked: nothing picked');
    assert.deepEqual(app.saved, []);

    pickPlace(page, 'at:above', how);
    assert.equal(app.prefs.standaloneAt, 'above');
    assert.deepEqual(app.saved, ['standaloneAt'], 'only that field');
    assert.deepEqual([$('moreMenu').hidden, doc.activeElement.dataset.item, item($, 'at:above').getAttribute('aria-checked')], [false, 'at:above', 'true'], 'the list stays, the focus on the one picked');
    shut(page);
    assert.equal(doc.activeElement, $('moreToggle'), 'focus back on 「更多」');
    // Built anew whatever the floor plan's signature says, everyone placed afresh as with the style switch.
    assert.notEqual(app.layout, first.layout, 'a new floor plan at once');
    assert.notEqual(app.office, first.office, 'a fresh office');
    const opts = { entities: app.model.entities, order: app._order(), style: app.prefs.style, me: true, meet: true, corners: true, bowl: true, minHeight: app._heightTiles(app.scale) };
    assert.deepEqual(plan(app.layout), plan(buildLayout(app.model.teams, app.widthTiles, new Map(), { ...opts, standaloneAt: 'above' })));
    click($('moreToggle'));
    assert.equal(item($, 'standaloneAt').querySelector('.menu-state').textContent, '前面');
    press('Escape');
    openPlaces(page, how);
    assert.deepEqual(checked($), [['at:below', 'menuitemradio', 'false'], ['at:above', 'menuitemradio', 'true']]);
    assert.equal(doc.activeElement.dataset.item, 'at:above');
    shut(page);

    const placed = { layout: app.layout, office: app.office };
    pickPlace(page, 'at:above', how);
    shut(page);
    assert.equal(app.layout, placed.layout, 'the same place again: nothing moves');
    assert.equal(app.office, placed.office);
    assert.deepEqual(app.saved, ['standaloneAt', 'standaloneAt']);

    pickPlace(page, 'at:below', how);
    assert.equal(app.prefs.standaloneAt, 'below');
    assert.notEqual(app.layout, placed.layout, 'back below: built anew');
    assert.deepEqual(plan(app.layout), plan(buildLayout(app.model.teams, app.widthTiles, new Map(), { ...opts, standaloneAt: 'below' })));
  });
}

test('not a place (an id that is not one): nothing changes, nothing is saved', async () => {
  const page = openPage();
  const app = office(page);
  const before = app.layout;
  await app._setStandaloneAt('sideways');
  await app._setStandaloneAt(undefined);
  assert.equal(app.prefs.standaloneAt, null);
  assert.equal(app.layout, before);
  assert.deepEqual(app.saved, []);
});

test('in both layouts: the item is there, and the place goes into the classic one\'s floor plan too', () => {
  const page = openPage();
  const { $, click, press } = page;
  const app = office(page, { lang: 'en' });
  app._toggleStyle();
  assert.equal(app.prefs.style, 'classic');
  app.saved.length = 0;
  click($('moreToggle'));
  assert.equal(item($, 'standaloneAt').querySelector('.menu-label').textContent, 'Other conversations');
  assert.equal(item($, 'standaloneAt').querySelector('.menu-state').textContent, 'After');
  press('Escape');
  pickPlace(page, 'at:above', 'mouse');
  assert.equal(app.prefs.style, 'classic', 'the layout stays');
  assert.deepEqual(app.saved, ['standaloneAt']);
  const opts = { entities: app.model.entities, order: app._order(), style: 'classic', standaloneAt: 'above', me: true, meet: true, corners: true, bowl: true, minHeight: app._heightTiles(app.scale) };
  assert.deepEqual(plan(app.layout), plan(buildLayout(app.model.teams, app.widthTiles, new Map(), opts)));
});
