// 「更多」 → 「显示哪些」: the requirements at the left edge, the names of the areas, the area of the teams while none is at work, and each corner of
// the layout, on or off (ui/tips.js partsItems, app.js _setPart); a corner also by a right-click on it. The new layout has a gym, table tennis and
// a garden, the classic one a post corner as well, and no area without anybody.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { App, prefsFromStore, prefsToStore } from '../../src/app.js';
import { chipTip, menuItem, partsItems } from '../../src/ui/tips.js';
import { blockName } from '../../src/office/render.js';
import { CORNER_NAMES, cornersOff } from '../../src/office/corners.js';
import { THEMES } from '../../src/office/palette.js';
import { makeT, hasString } from '../../src/shared/i18n.js';
import { openPage, stubRenderer } from '../helpers/minidom.js';

/** The office on demo data with its menus bound, as the full page (nothing is saved anywhere). */
function office({ lang = 'zh-CN', style = 'future' } = {}) {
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
  // Where it was dragged to, once it was: a side and how far down.
  assert.deepEqual([fresh.reqHandleAt, 'reqHandleAt' in stored], [null, false]);
  const moved = prefsToStore({ ...fresh, reqHandleAt: { side: 'right', y: 0.12345, more: 1 } });
  assert.deepEqual([moved.reqHandleAt, prefsFromStore(moved, defaults).reqHandleAt], [{ side: 'right', y: 0.123 }, { side: 'right', y: 0.123 }]);
  for (const odd of [null, 'right', { side: 'top', y: 0.5 }, { side: 'left' }, { side: 'left', y: '0.5' }, { side: 'left', y: 1.2 }, { side: 'left', y: NaN }]) assert.equal(prefsFromStore({ reqHandleAt: odd }, defaults).reqHandleAt, null, JSON.stringify(odd));
  assert.deepEqual([prefsFromStore({ areaNames: 0 }, defaults).areaNames, prefsFromStore({ cornersOff: ['gym', 'gym', 'x'] }, defaults).cornersOff], [true, ['gym']]);
});

test('the item says how many are off, the list has a switch each: the corners of the layout, by their names there; the area of the teams counts as neither, it is only there for who asks for it', () => {
  const t = makeT('zh-CN');
  const s = { areaNames: true, cornersOff: [] };
  const state = (over) => menuItem('officeParts', { ...s, ...over }, t).state;
  assert.deepEqual([state({}), state({ orcaIdle: true }), state({ areaNames: false }), state({ reqHandle: false, areaNames: false, cornersOff: ['gym', 'tennis'] })], ['全部', '全部', '关了 1 项', '关了 4 项']);
  assert.deepEqual([state({ cornersOff: ['gym', 'post'] }), state({ future: false, cornersOff: ['gym', 'post'] })], ['关了 1 项', '关了 2 项'], 'of the corners there are');
  const list = (over) => partsItems({ ...s, ...over }, t).map((x) => [x.id || x.role, x.label, x.checked]);
  assert.deepEqual(list({ cornersOff: ['tennis'] }), [
    ['part:reqs', '需求的把手', true], ['part:names', '项目名字', true], ['part:orca', '协同作战岛（空闲时显示）', false], ['separator', undefined, undefined], ['part:gym', '健身室', true], ['part:tennis', '乒乓球室', false], ['part:garden', '门口花园', true],
  ]);
  assert.deepEqual(list({ future: false, reqHandle: false, orcaIdle: true }), [
    ['part:reqs', '需求的把手', false], ['part:names', '项目名字', true], ['separator', undefined, undefined], ['part:gym', '健身角', true], ['part:garden', '小花园', true], ['part:tennis', '乒乓球角', true], ['part:post', '快递打印角', true],
  ]);
  assert.equal(list({ orcaIdle: true })[2][2], true);
  const tip = chipTip('officeParts', s, t);
  assert.ok(menuItem('officeParts', s, t).more && tip.body && tip.now === '现在：全部');
  for (const lang of ['zh-CN', 'en']) for (const k of ['parts', 'parts_title', 'tip_parts', 'tip_click_parts', 'parts_all', 'parts_off', 'parts_off_one', 'part_reqs', 'part_names', 'part_orca', ...CORNER_NAMES.map((n) => 'part_' + n), 'part_classic_gym', 'part_classic_garden', 'part_classic_tennis', 'corner_hide', 'corner_hidden']) assert.ok(hasString(lang, k), `${lang} ${k}`);
});

test('switched one after another with the list open: the office follows at once, and each is saved by itself', () => {
  const { app, page, open, list, item, there } = office();
  const { $, click, press, doc } = page;
  const desks = [...app.layout.desks.keys()];
  open();
  assert.equal(app.menuList, 'parts');
  assert.deepEqual(list(), [['part:reqs', 'true'], ['part:names', 'true'], ['part:orca', 'false'], ['part:gym', 'true'], ['part:tennis', 'true'], ['part:garden', 'true']]);
  click(item('part:gym'));
  assert.equal($('moreMenu').hidden, false, 'the list stays');
  assert.deepEqual(there(), ['garden', 'tennis']);
  assert.equal(doc.activeElement.dataset.item, 'part:gym', 'and the focus');
  assert.deepEqual([...app.layout.desks.keys()], desks, 'everybody has their desk');
  const plan = app.layout;
  click(item('part:names'));
  assert.equal(app.layout, plan, 'the names move nothing');
  assert.equal(app.renderer.lastState.areaNames, false);
  for (const id of ['part:garden', 'part:tennis']) click(item(id));
  // The requirements at the edge: gone from there at once, and nothing else with them.
  assert.equal($('wbHandle').hidden, false);
  const hall = app.layout;
  click(item('part:reqs'));
  assert.deepEqual([$('wbHandle').hidden, app.layout === hall], [true, true]);
  assert.deepEqual([there(), list().map(([, on]) => on)], [[], Array(6).fill('false')]);
  assert.deepEqual(app.saved, ['future', 'areaNames', 'future', 'future', 'reqHandle']);
  // Back by the keyboard: it is the first of the list.
  press('Enter');
  assert.deepEqual([$('wbHandle').hidden, app.prefs.reqHandle], [false, true]);
  press('ArrowUp');
  assert.ok(doc.activeElement.classList.contains('menu-back'));
  for (const key of ['ArrowUp', 'ArrowUp', 'Enter']) press(key);
  assert.deepEqual([there(), app.prefs.future.cornersOff, app.prefs.cornersOff], [['tennis'], ['gym', 'garden'], []]);
  press('Escape');
  assert.equal(item('officeParts').querySelector('.menu-state').textContent, '关了 3 项', 'one step back');
  press('Escape');
  assert.equal($('moreMenu').hidden, true);
  // A new snapshot keeps them away.
  app._ingest(app._demoNow(Date.now()));
  assert.deepEqual(there(), ['tennis']);
  // The classic layout has its own (test/app/layouts.test.js).
  app._toggleStyle();
  assert.deepEqual(there(), ['garden', 'gym', 'post', 'tennis']);
});

test('the area of the teams: not there while none is at work, unless it is switched on; then it is empty, says so, and nobody can be looked at in it', () => {
  const { app, page, open, item } = office();
  app.prefs.demo = false;
  const now = Date.now();
  const snap = { v: 1, observedAt: now, companions: { state: 'ok', items: [] }, projects: { state: 'ok', items: [] }, sessions: { state: 'ok', items: [{ id: 's1', title: '自己聊的', phase: 'idle', kind: 'dialogue', lastActivityAt: now }] } };
  app._ingest(snap);
  const area = () => app.layout.zones.find((z) => z.kind === 'orca');
  assert.ok(!area());
  open();
  page.click(item('part:orca'));
  assert.deepEqual([app.saved, app.prefs.orcaIdle, area().team.members.length, blockName(area(), app.t)], [['orcaIdle'], true, 0, '协同作战岛 · 暂无协同']);
  assert.ok(app.layout.desks.has('session:s1'));
  // Not in the classic layout, whose list has no switch for it.
  app._toggleStyle();
  assert.ok(!area());
  app._toggleStyle();
  app.saved.length = 1; // without the two layouts
  // By its floor: nobody there to look at alone, nor to give a look.
  const z = area();
  app.officeMenu.open(app.officeMenu.under((z.x + 0.5) * 24 * app.scale, (z.y + 0.5) * 24 * app.scale));
  assert.deepEqual([page.$('officeMenu').getAttribute('aria-label'), page.$('officeMenu').querySelectorAll('.menu-label').map((x) => x.textContent)], ['协同作战岛', ['整理布局']]);
  app.officeMenu.close();
  // One that comes has that area; switched off again it goes with the last of them.
  const mate = { id: 'w1', kind: 'orca', orcaRole: 'worker', title: '前端', phase: 'running', lastActivityAt: now };
  app._ingest({ ...snap, sessions: { state: 'ok', items: [...snap.sessions.items, mate] } });
  assert.deepEqual([area().team.members, blockName(area(), app.t)], [['session:w1'], '协同作战岛']);
  open();
  page.click(item('part:orca'));
  assert.equal(area().team.members.length, 1);
  app._ingest(snap);
  assert.deepEqual([Boolean(area()), app.saved], [false, ['orcaIdle', 'orcaIdle']]);
  // Kept as it is set, off for who never touched it.
  const defaults = { order: [], orcaIdle: false };
  assert.deepEqual([{}, { orcaIdle: true }, { orcaIdle: 'yes' }].map((v) => prefsToStore(prefsFromStore(v, defaults)).orcaIdle), [false, true, false]);
});

test('switching a corner off leaves whoever is selected selected, and the desk in the middle of the view where it is', () => {
  const { app, page, open, item } = office({ style: 'classic' });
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

for (const [style, garden, gym, rest] of [['future', '门口花园', '健身室', ['乒乓球室 true']], ['classic', '小花园', '健身角', ['乒乓球角 true', '快递打印角 true']]]) {
  test(`a right-click on a corner puts it away, by its name in the ${style} layout, with a word on where to have it back; the list is there as well`, () => {
    const { app, page, there } = office({ style });
    const { $, fire } = page;
    const said = [];
    app._flashNotice = (text) => said.push(text);
    const all = there();
    const middle = (name) => { const c = app.layout.corners.find((x) => x.name === name); return [(c.x + 3.5) * 24 * app.scale, (c.y + 2.5) * 24 * app.scale]; };
    const at = app.officeMenu.under(...middle('garden'));
    assert.deepEqual([at.kind, at.name], ['corner', 'garden']);
    const rows = () => $('officeMenu').querySelectorAll('[data-do]');
    const menu = () => rows().map((b) => b.querySelector('.menu-label').textContent);
    app.officeMenu.open(at);
    assert.deepEqual([$('officeMenu').getAttribute('aria-label'), menu()], [garden, [`不显示${garden}`, '显示哪些']]);
    fire(rows()[0], 'click', { detail: 1 });
    assert.deepEqual(there(), all.filter((name) => name !== 'garden'));
    assert.deepEqual([app.saved, said], [[style === 'future' ? 'future' : 'cornersOff'], [`${garden}收起来了，在「更多」→「显示哪些」里可以再打开`]]);
    app.officeMenu.open(app.officeMenu.under(...middle('gym')));
    // The list comes in there: one switched on again, and it stays for the next.
    fire(rows()[1], 'click', { detail: 1 });
    const switches = () => rows().map((b) => [b.querySelector('.menu-label').textContent, b.getAttribute('role'), b.getAttribute('aria-checked')]);
    assert.deepEqual([$('moreMenu').hidden, $('officeMenu').querySelector('.menu-back').textContent], [true, '显示哪些']);
    assert.deepEqual(switches().map(([name, , on]) => `${name} ${on}`).sort(), ['需求的把手 true', '项目名字 true', ...(style === 'future' ? ['协同作战岛（空闲时显示） false'] : []), `${gym} true`, `${garden} false`, ...rest].sort());
    assert.ok(switches().every(([, role]) => role === 'menuitemcheckbox'));
    const i = switches().findIndex(([name]) => name === garden);
    fire(rows()[i], 'click', { detail: 1 });
    assert.deepEqual([there(), switches()[i][2], $('officeLayer').hidden], [all, 'true', false]);
    app.officeMenu.close();
    // Someone standing there is somebody, not the corner.
    const spot = middle('gym');
    app.renderer.hitTest = () => ({ id: [...app.office.actors.keys()][0] });
    assert.equal(app.officeMenu.under(...spot).kind, 'person');
  });
}

test('a corner that is drawn beside its tiles (office/corners.js placeCorner) is found where it is seen', () => {
  const { app } = office({ style: 'classic' });
  app._viewport = () => ({ cw: 480, ch: 600, dpr: 1 });
  app._ingest(app.snapshot);
  const shifted = app.layout.corners.find((x) => x.dx);
  const left = (shifted.x + shifted.dx) * 24;
  const kinds = [-4, 4, 7 * 24 - 4, 7 * 24 + 4].map((px) => app.officeMenu.under((left + px) * app.scale, (shifted.y + 2.5) * 24 * app.scale).kind);
  assert.deepEqual(kinds, ['floor', 'corner', 'corner', 'floor']);
});

test('two layouts to choose from, the new one unless the classic one was picked: a room for each buddy, or the open plan by its name of then, is no choice any more', () => {
  const defaults = { order: [], style: 'future', styleChosen: false };
  const kept = (style) => { const p = prefsFromStore({ style }, defaults); return [p.style, p.styleChosen, prefsToStore(p).style]; };
  assert.deepEqual([undefined, 'rooms', 'open', 'classic', 'future'].map(kept), [['future', false, undefined], ['future', false, undefined], ['future', false, undefined], ['classic', true, 'classic'], ['future', true, 'future']]);
  const { app, open, list, there } = office({ style: 'classic' });
  assert.deepEqual(there(), CORNER_NAMES.slice().sort());
  open();
  assert.deepEqual(list(), ['part:reqs', 'part:names', ...CORNER_NAMES.map((n) => 'part:' + n)].map((id) => [id, 'true']), 'no area without anybody there');
  app._toggleStyle();
  assert.deepEqual([app.prefs.style, there(), list().length], ['future', ['garden', 'gym', 'tennis'], 6]);
});
