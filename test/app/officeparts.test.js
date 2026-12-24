// 「更多」 → 「显示哪些」: the requirements at the left edge, the names of the areas and each of the four corners, on or off (ui/tips.js partsItems,
// app.js _setPart); a corner also by a right-click on it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { App, prefsFromStore, prefsToStore } from '../../src/app.js';
import { chipTip, menuItem, partsItems } from '../../src/ui/tips.js';
import { CORNER_NAMES, cornersOff } from '../../src/office/corners.js';
import { THEMES } from '../../src/office/palette.js';
import { makeT, hasString } from '../../src/shared/i18n.js';
import { openPage, stubRenderer } from '../helpers/minidom.js';

const PARTS = ['part:reqs', 'part:names', ...CORNER_NAMES.map((n) => 'part:' + n)];

/** The office on demo data with its menus bound, as the full page (nothing is saved anywhere). */
function office({ lang = 'zh-CN', style = 'open' } = {}) {
  const page = openPage();
  const app = new App({ mode: 'plugin' });
  Object.assign(app, { lang, t: makeT(lang), canvas: page.$('office'), theme: THEMES.light, kvFetch: null, saved: [], sounds: { play() {}, unlock() {} }, reducedMotion: true });
  app.renderer = Object.assign(stubRenderer(), { catAt: () => false, bowlAt: () => false });
  app._savePrefs = async (...keys) => { app.saved.push(...keys); };
  Object.assign(app.prefs, { demo: true, style });
  app._bindUi();
  app._useDemo();
  app._renderChrome();
  const item = (id) => page.$('moreMenu').querySelector(`[data-item="${id}"]`);
  const open = () => {
    page.click(page.$('moreToggle'));
    page.click(item('officeParts'));
  };
  const list = () => page.$('moreMenu').querySelectorAll('[data-item]').map((b) => [b.dataset.item, b.getAttribute('aria-checked')]);
  const there = () => app.layout.corners.map((c) => c.name).sort();
  return { app, page, item, open, list, there };
}

test('kept: only what is switched off, and only what there is; a corner that comes later is there until it is switched off', () => {
  const defaults = { order: [], areaNames: true, cornersOff: [] };
  const fresh = prefsFromStore({}, defaults);
  assert.deepEqual([fresh.areaNames, fresh.cornersOff], [true, []]);
  const stored = prefsToStore(fresh);
  assert.ok(!('areaNames' in stored) && !('cornersOff' in stored));
  const some = prefsToStore({ ...fresh, areaNames: false, cornersOff: ['post', 'gym'] });
  assert.deepEqual([some.areaNames, some.cornersOff], [false, ['gym', 'post']]);
  const back = prefsFromStore(some, defaults);
  assert.deepEqual([back.areaNames, back.cornersOff], [false, ['gym', 'post']]);
  for (const odd of [null, 'gym', { gym: true }, ['sauna', 7, null]]) assert.deepEqual(cornersOff(odd), []);
  // So is the handle of the requirements, there until it is switched off.
  assert.deepEqual([fresh.reqHandle, 'reqHandle' in stored], [true, false]);
  const none = prefsToStore({ ...fresh, reqHandle: false });
  assert.deepEqual([none.reqHandle, prefsFromStore(none, defaults).reqHandle, prefsFromStore({ reqHandle: 'no' }, defaults).reqHandle], [false, false, true]);
  assert.deepEqual([prefsFromStore({ areaNames: 0 }, defaults).areaNames, prefsFromStore({ cornersOff: ['gym', 'gym', 'x'] }, defaults).cornersOff], [true, ['gym']]);
});

test('the item says how many are off, the list has a switch each; the corners only in the open plan', () => {
  const t = makeT('zh-CN');
  const s = { open: true, areaNames: true, cornersOff: [] };
  const state = (over) => menuItem('officeParts', { ...s, ...over }, t).state;
  assert.deepEqual([state({}), state({ areaNames: false }), state({ areaNames: false, cornersOff: ['gym', 'post'] })], ['全部', '关了 1 项', '关了 3 项']);
  assert.deepEqual([state({ open: false, cornersOff: ['gym'] }), state({ open: false, areaNames: false })], ['全部', '关了 1 项']);
  assert.deepEqual([state({ reqHandle: false }), state({ reqHandle: false, open: false, cornersOff: ['gym'] })], ['关了 1 项', '关了 1 项']);
  assert.deepEqual(partsItems({ ...s, cornersOff: ['tennis'] }, t).map((x) => [x.id || x.role, x.label, x.checked]), [
    ['part:reqs', '需求（左边缘）', true], ['part:names', '项目名字', true], ['separator', undefined, undefined], ['part:gym', '健身角', true], ['part:garden', '小花园', true], ['part:tennis', '乒乓球台', false], ['part:post', '收发角', true],
  ]);
  assert.deepEqual(partsItems({ ...s, open: false, reqHandle: false }, t).map((x) => [x.id, x.checked]), [['part:reqs', false], ['part:names', true]], 'no line without corners');
  const tip = chipTip('officeParts', s, t);
  assert.ok(menuItem('officeParts', s, t).more && tip.body && tip.now === '现在：全部');
  for (const lang of ['zh-CN', 'en']) for (const k of ['parts', 'parts_title', 'tip_parts', 'tip_click_parts', 'parts_all', 'parts_off', 'parts_off_one', 'part_reqs', 'part_names', ...CORNER_NAMES.map((n) => 'part_' + n), 'corner_hide', 'corner_hidden']) assert.ok(hasString(lang, k), `${lang} ${k}`);
});

test('switched one after another with the list open: the office follows at once, and each is saved by itself', () => {
  const { app, page, open, list, item, there } = office();
  const { $, click, press, doc } = page;
  const desks = [...app.layout.desks.keys()];
  open();
  assert.equal(app.menuList, 'parts');
  assert.deepEqual(list(), PARTS.map((id) => [id, 'true']));
  click(item('part:gym'));
  assert.equal($('moreMenu').hidden, false, 'the list stays');
  assert.deepEqual(there(), ['garden', 'post', 'tennis']);
  assert.equal(doc.activeElement.dataset.item, 'part:gym', 'and the focus');
  assert.deepEqual([...app.layout.desks.keys()], desks, 'everybody has their desk');
  const plan = app.layout;
  click(item('part:names'));
  assert.equal(app.layout, plan, 'the names move nothing');
  assert.equal(app.renderer.lastState.areaNames, false);
  for (const id of ['part:garden', 'part:tennis', 'part:post']) click(item(id));
  // The requirements at the edge: gone from there at once, and nothing else with them.
  assert.equal($('wbHandle').hidden, false);
  const hall = app.layout;
  click(item('part:reqs'));
  assert.deepEqual([$('wbHandle').hidden, app.layout === hall], [true, true]);
  assert.deepEqual([there(), list()], [[], PARTS.map((id) => [id, 'false'])]);
  assert.deepEqual(app.saved, ['cornersOff', 'areaNames', 'cornersOff', 'cornersOff', 'cornersOff', 'reqHandle']);
  // Back by the keyboard: it is the first of the list.
  press('Enter');
  assert.deepEqual([$('wbHandle').hidden, app.prefs.reqHandle], [false, true]);
  press('ArrowUp');
  assert.ok(doc.activeElement.classList.contains('menu-back'));
  for (const key of ['ArrowUp', 'ArrowUp', 'Enter']) press(key);
  assert.deepEqual([there(), app.prefs.cornersOff], [['tennis'], ['gym', 'garden', 'post']]);
  press('Escape');
  assert.equal(item('officeParts').querySelector('.menu-state').textContent, '关了 4 项', 'one step back');
  press('Escape');
  assert.equal($('moreMenu').hidden, true);
  // A new snapshot keeps them away.
  app._ingest(app._demoNow(Date.now()));
  assert.deepEqual(there(), ['tennis']);
});

test('switching a corner off leaves whoever is selected selected, and the desk in the middle of the view where it is', () => {
  const { app, page, open, item } = office();
  const sc = page.$('scroller');
  app._viewport = () => ({ cw: 480, ch: 600, dpr: 1 }); // a sidebar: the areas stand beside the corners
  app._ingest(app.snapshot);
  const id = [...app.layout.desks.keys()].filter((k) => k.startsWith('task:')).at(-1);
  app._select(id);
  const y = (who) => app.layout.desks.get(who).desk.y * 24 * app.scale;
  sc.scrollTop = y(id) - 300; // in the middle of a view of 600
  let moved = 0;
  open();
  for (const name of CORNER_NAMES) {
    const held = app._viewAnchor();
    const was = y(held.id);
    page.click(item('part:' + name));
    assert.equal(app.selectedId, id);
    assert.equal(y(held.id) - sc.scrollTop, held.y, name);
    moved += y(held.id) !== was;
  }
  assert.ok(moved, 'though the desks moved up');
});

test('a right-click on a corner puts it away, with a word on where to have it back; the list is there as well', () => {
  const { app, page, there } = office();
  const { $, fire } = page;
  const said = [];
  app._flashNotice = (text) => said.push(text);
  const c = app.layout.corners.find((x) => x.name === 'garden');
  const at = app.officeMenu.under((c.x + 3.5) * 24 * app.scale, (c.y + 2.5) * 24 * app.scale);
  assert.deepEqual([at.kind, at.name], ['corner', 'garden']);
  const rows = () => $('officeMenu').querySelectorAll('[data-do]');
  const menu = () => rows().map((b) => b.querySelector('.menu-label').textContent);
  app.officeMenu.open(at);
  assert.deepEqual([$('officeMenu').getAttribute('aria-label'), menu()], ['小花园', ['不显示小花园', '显示哪些']]);
  fire(rows()[0], 'click', { detail: 1 });
  assert.deepEqual(there(), ['gym', 'post', 'tennis']);
  assert.deepEqual([app.saved, said], [['cornersOff'], ['小花园收起来了，在「更多」→「显示哪些」里可以再打开']]);
  const gym = app.layout.corners.find((x) => x.name === 'gym');
  app.officeMenu.open(app.officeMenu.under((gym.x + 3.5) * 24 * app.scale, (gym.y + 2.5) * 24 * app.scale));
  // The list comes in there: one switched on again, and it stays for the next.
  fire(rows()[1], 'click', { detail: 1 });
  const switches = () => rows().map((b) => [b.querySelector('.menu-label').textContent, b.getAttribute('role'), b.getAttribute('aria-checked')]);
  assert.deepEqual([$('moreMenu').hidden, $('officeMenu').querySelector('.menu-back').textContent, switches().map(([name, , on]) => `${name} ${on}`)], [true, '显示哪些', ['需求（左边缘） true', '项目名字 true', '健身角 true', '小花园 false', '乒乓球台 true', '收发角 true']]);
  assert.ok(switches().every(([, role]) => role === 'menuitemcheckbox'));
  fire(rows()[3], 'click', { detail: 1 });
  assert.deepEqual([there(), switches()[3][2], $('officeLayer').hidden], [['garden', 'gym', 'post', 'tennis'], 'true', false]);
  app.officeMenu.close();
  // One that is drawn beside its tiles (office/corners.js placeCorner) is found where it is seen.
  app._viewport = () => ({ cw: 480, ch: 600, dpr: 1 });
  app._ingest(app.snapshot);
  const shifted = app.layout.corners.find((x) => x.dx);
  const left = (shifted.x + shifted.dx) * 24;
  const kinds = [-4, 4, 7 * 24 - 4, 7 * 24 + 4].map((px) => app.officeMenu.under((left + px) * app.scale, (shifted.y + 2.5) * 24 * app.scale).kind);
  assert.deepEqual(kinds, ['floor', 'corner', 'corner', 'floor']);
  // Someone standing there is somebody, not the corner.
  app.renderer.hitTest = () => ({ id: [...app.office.actors.keys()][0] });
  assert.equal(app.officeMenu.under((gym.x + 3.5) * 24, (gym.y + 2.5) * 24).kind, 'person');
});

test('the rooms style has the requirements and the names to switch, and no corners', () => {
  const { open, list, there } = office({ style: 'rooms' });
  assert.deepEqual(there(), []);
  open();
  assert.deepEqual(list(), [['part:reqs', 'true'], ['part:names', 'true']]);
});
