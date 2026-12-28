// The two layouts under 「更多」 → 「界面版本」 (app.js _own): where each has its breaks, and which of its corners are off, is its own.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { App, prefsFromStore, prefsToStore, futurePlaces } from '../../src/app.js';
import { makeT, hasString } from '../../src/shared/i18n.js';
import { OFFICE_FLOORS } from '../../src/office/openplan.js';
import { TILE } from '../../src/office/behavior.js';
import { THEMES } from '../../src/office/palette.js';
import { demoSnapshot } from '../../src/demo/demo.js';
import { floorItems, menuItem, chipTip } from '../../src/ui/tips.js';
import { openPage } from '../helpers/minidom.js';
import { styleOf } from '../helpers/styles.js';

const NOW = Date.parse('2026-12-10T10:00:00+08:00');

/** The page on the demo office with these preferences in the store; what is written there is in `store`. */
function page(stored) {
  const dom = openPage();
  const app = new App({ mode: 'plugin' });
  const renderer = { setLayout() {}, setTheme() {}, resize() {}, draw() {}, invalidate() {}, areaNames: [], restRects: [], tagRects: new Map() };
  Object.assign(app, { lang: 'zh-CN', t: makeT('zh-CN'), canvas: dom.$('office'), renderer, theme: THEMES.light, _resize() {}, _paint() {}, _viewAnchor: () => null });
  app.prefs = prefsFromStore(stored, app.prefs);
  app.viewport = { cw: 60 * TILE, ch: 40 * TILE, dpr: 1 };
  app.fillCh = 40 * TILE;
  const store = {};
  app._savePrefs = async (...keys) => { for (const k of keys) store[k] = prefsToStore(app.prefs)[k]; };
  app._ingest(demoSnapshot(0, NOW));
  const seen = () => ({ lounge: app._breaksAt().loungeAt, corners: app.layout.corners.map((c) => c.name).sort() });
  return { app, store, seen, $: dom.$ };
}

test('what an earlier version kept is about its own floor: the new layout starts as it is meant, the classic one is as it was', () => {
  const { app, seen } = page({ style: 'open', loungeAt: 'bottom', cornersOff: ['garden', 'post'] });
  assert.deepEqual(seen(), { lounge: 'side', corners: ['garden', 'gym', 'tennis'] });
  app._toggleStyle();
  assert.deepEqual(seen(), { lounge: 'bottom', corners: ['gym', 'tennis'] });
});

test('the bar has a line of its own above the office in both of them: it covers nothing of the windows', () => {
  const { app, $ } = page({});
  const bar = $('topbar');
  const all = $('app').children;
  assert.ok(all.indexOf(bar) === 0 && all.indexOf($('stage').parentNode) > 0, 'the office comes after it in the page');
  for (const style of ['future', 'classic']) {
    assert.equal(app.prefs.style, style);
    app._fitTopbar();
    const css = [bar, $('stage').parentNode].map((el) => styleOf(el));
    assert.deepEqual([css[0].position, css[0]['margin-bottom'], css[1]['margin-top']], [undefined, undefined, undefined], style);
    app._toggleStyle();
  }
});

test('what is picked in one layout is kept for that one', async () => {
  const { app, store, seen } = page({ loungeAt: 'bottom', cornersOff: ['gym'] });
  await app._setBreaksAt('loungeWide', 'middle');
  await app._setBreaksAt('loungeNarrow', 'side'); // there is none
  await app._setBreaksAt('sportsNarrow', 'middle');
  await app._setPart('tennis', false);
  assert.deepEqual(store, { future: { loungeWide: 'middle', sportsNarrow: 'middle', cornersOff: ['tennis'] } });
  app._toggleStyle();
  assert.deepEqual(seen(), { lounge: 'bottom', corners: ['garden', 'post', 'tennis'] });
  await app._setBreaksAt('loungeAt', 'middle');
  await app._setPart('gym', true);
  assert.deepEqual([store.loungeAt, store.cornersOff, store.future.loungeWide], ['middle', undefined, 'middle']);
  assert.equal(app.layout.corners.length, 4);
  app._toggleStyle();
  assert.deepEqual(seen(), { lounge: 'middle', corners: ['garden', 'gym'] });
});

test('the floors of the new layout, along the windows and under the desks: under 「更多」, each kept with it, at once and with everybody where they are', async () => {
  const { app, store } = page({});
  const kinds = () => app.layout.floors.map((f) => f.kind);
  const seats = () => JSON.stringify([...app.layout.desks].map(([id, d]) => [id, d.seat]));
  const was = seats();
  const t = makeT('zh-CN');
  const word = () => [menuItem('floors', app._tipState(), t).state, chipTip('floors', app._tipState(), t).now];
  assert.deepEqual([kinds(), word()], [['stone', 'oak', 'carpet'], ['灰蓝地毯 · 石材', '现在：灰蓝地毯 · 石材']]);
  await app._setFloor('floor', 'boards');
  assert.deepEqual([kinds(), store.future, seats() === was], [['stone', 'oak', 'boards'], { floor: 'boards' }, true]);
  await app._setFloor('deskFloor', 'planks');
  assert.deepEqual([kinds(), store.future, seats() === was], [['planks', 'oak', 'boards'], { floor: 'boards', deskFloor: 'planks' }, true]);
  await app._setFloor('deskFloor', 'lava');
  await app._setFloor('floor', 'planks');
  assert.deepEqual([kinds(), word()], [['planks', 'oak', 'planks'], ['浅色木板', '现在：浅色木板']], 'the same in both is said once');
  await app._setFloor('floor', 'lounge');
  assert.deepEqual([kinds(), word()[0]], [['planks', 'oak', 'oak'], '同休息区 · 浅色木板']);
  // Both are listed, each under its name, with the one there is without a choice first.
  const list = (own) => floorItems({ own }, t).map((x) => (x.id ? `${x.id} ${x.label}${x.state}` : x.label || '—'));
  assert.deepEqual(list({ deskFloor: 'planks' }), ['伙伴区和办公室', 'floor:carpet 灰蓝地毯（默认）当前', 'floor:charcoal 浅炭灰地毯', 'floor:stone 浅色石材', 'floor:planks 浅色木地板', 'floor:boards 长条木地板', 'floor:lounge 和休息区一样', '—',
    '会话区', 'deskFloor:stone 浅色石材（默认）', 'deskFloor:carpet 灰蓝地毯', 'deskFloor:charcoal 浅炭灰地毯', 'deskFloor:planks 浅色木地板当前', 'deskFloor:boards 长条木地板', 'deskFloor:lounge 和休息区一样']);
  assert.equal(floorItems({ own: {} }, t).find((x) => x.id === 'deskFloor:stone').name, '会话区 · 浅色石材（默认）');
  for (const lang of ['zh-CN', 'en']) for (const [key, ids] of Object.entries(OFFICE_FLOORS)) for (const k of [`floorOf_${key}`, ...ids.flatMap((id) => [`floor_${id}`, `floorShort_${id}`])]) assert.ok(hasString(lang, k), `${lang} ${k}`);
  // Picked in the menu.
  app._menuPick('deskFloor:carpet');
  assert.deepEqual([kinds()[0], app.prefs.future.deskFloor], ['carpet', 'carpet']);
  assert.ok(app._menuHas('floors'));
  app._toggleStyle();
  assert.deepEqual([app._menuHas('floors'), app.layout.floors.length], [false, 0], 'the classic layout has the one floor');
});

test('nothing is kept that was not picked, and nothing odd is taken', () => {
  assert.ok(!('future' in prefsToStore(prefsFromStore({}, { order: [] }))));
  const nothing = { loungeNarrow: null, loungeWide: null, sportsNarrow: null, sportsWide: null, floor: null, deskFloor: null, cornersOff: [] };
  for (const odd of [null, 'side', ['side'], { loungeNarrow: 'side', loungeWide: 'roof', sportsWide: 1, loungeAt: 'bottom', floor: 'lava', deskFloor: ['stone'], cornersOff: 'gym' }]) assert.deepEqual(futurePlaces(odd), nothing);
  const some = { loungeNarrow: 'bottom', sportsWide: 'middle', floor: 'boards', deskFloor: 'planks', cornersOff: ['garden'] };
  assert.deepEqual(prefsToStore(prefsFromStore({ future: some }, { order: [] })).future, some);
});
