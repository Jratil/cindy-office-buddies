// After an update with new looks: the card on which the new and the old version are tried on the spot (src/ui/trycard.js). Who gets it and how
// often, what its switches do, how it goes, and that it opens by hand. The note after any other update is in test/app/news.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { App, prefsFromStore, prefsToStore } from '../../src/app.js';
import { LOOKS_SINCE, THIS_VERSION, isLater } from '../../src/ui/changes.js';
import { TRIES } from '../../src/ui/trycard.js';
import { THEMES } from '../../src/office/palette.js';
import { STRINGS, makeT, hasString } from '../../src/shared/i18n.js';
import { openPage, stubRenderer } from '../helpers/minidom.js';

const settle = async () => { for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r)); };
const BEFORE = { version: '0.2.2', muted: true };

/** The office in Cindy's sidebar on the demo's people, with `kept` in /kv, just opened. `due(ms)`: so much time goes by. */
async function office(t, kept, { mode = 'app', hidden = false, width = 480 } = {}) {
  const page = openPage();
  t.mock.timers.enable({ apis: ['setTimeout'] });
  page.win.innerWidth = width;
  const v = { ...page, kept: structuredClone(kept), writes: 0 };
  const app = v.app = new App({ mode });
  Object.assign(app, { lang: 'zh-CN', t: makeT('zh-CN'), canvas: page.$('office'), renderer: Object.assign(stubRenderer(), { drawBrand() {} }), theme: THEMES.light, kvLocks: null, sounds: { play() {}, unlock() {} } });
  app.kvFetch = async (url, init = {}) => {
    if (init.method === 'PUT') { v.kept = JSON.parse(init.body); v.writes++; }
    return { ok: true, json: async () => structuredClone(v.kept) };
  };
  if (hidden) page.doc.visibilityState = 'hidden';
  app._loop = () => {}; // the office itself stands still
  app._bindUi();
  await app._loadPrefs();
  app.prefs.demo = true;
  app._useDemo();
  app._renderChrome();
  app._startNews();
  const box = page.$('tryCard');
  v.due = async (ms) => { t.mock.timers.tick(ms); await settle(); };
  v.up = () => !box.hidden;
  v.on = (set) => box.querySelectorAll(`[data-set="${set}"] button`).find((b) => b.getAttribute('aria-checked') === 'true')?.dataset.to;
  v.pick = async (set, to) => { page.click(box.querySelector(`[data-set="${set}"] [data-to="${to}"]`)); await settle(); };
  v.ok = async () => { page.click(box.querySelector('.primary')); await settle(); };
  v.end = () => t.mock.timers.reset();
  await settle();
  return v;
}

test('whoever comes from an older version gets it, once the office is there: the note does not come as well, the dot stays for the list', async (t) => {
  const v = await office(t, BEFORE), { $, app } = v;
  assert.deepEqual([v.up(), v.writes], [false, 0], 'not at once');
  await v.due(1500);
  assert.deepEqual([v.up(), $('news').hidden, v.kept], [true, true, { ...v.kept, version: THIS_VERSION, news: true, tries: TRIES - 1, muted: true }]);
  assert.deepEqual([$('tryTitle').textContent, $('tryText').textContent], ['大更新！！！办公室换新版了', '用不惯？点「旧版」马上换回去。']);
  assert.deepEqual($('tryCard').querySelectorAll('.try-row').map((r) => r.textContent), ['界面版本办公室怎么摆新版旧版', '伙伴弹窗点开一个人看到什么新版旧版']);
  assert.deepEqual([v.on('layout'), v.on('details'), app.selectedId, v.doc.activeElement === v.doc.body], ['new', 'new', null, true], 'both new, and it takes nothing from anybody');
  assert.match($('srLive').textContent, /办公室换新版了/);
  assert.ok($('moreToggle').classList.contains('has-news'));
  await v.due(600000);
  assert.ok(v.up(), 'it does not go by itself');
});

test('not answered it comes up again the next times, three in all; answered, whichever way, never again', async (t) => {
  let kept = BEFORE;
  for (let i = 0; i < TRIES; i++) {
    const v = await office(t, kept);
    await v.due(1500);
    assert.ok(v.up(), `time ${i + 1}`);
    kept = v.kept;
    v.end();
  }
  assert.ok(!('tries' in kept));
  const last = await office(t, kept);
  await last.due(60000);
  assert.equal(last.up(), false);
  last.end();
  const ways = { 好: (v) => v.ok(), cross: (v) => v.click(v.$('tryCard').querySelector('.icon-btn')), Escape: (v) => { v.$('tryCard').querySelector('.primary').focus(); v.press('Escape'); } };
  for (const [name, answer] of Object.entries(ways)) {
    const v = await office(t, BEFORE);
    await v.due(1500);
    await answer(v);
    await settle();
    assert.deepEqual([v.up(), 'tries' in v.kept, v.$('tryCard').innerHTML], [false, false, ''], name);
    v.end();
    const again = await office(t, v.kept);
    await again.due(60000);
    assert.deepEqual([again.up(), again.writes], [false, 0], `${name}: not again`);
    again.end();
  }
});

test('nobody else gets it: the first time here, or with this version already; nor the preview, nor when what is kept cannot be read', async (t) => {
  assert.ok(!isLater(LOOKS_SINCE, THIS_VERSION));
  for (const [kept, how] of [[{}, {}], [{ version: THIS_VERSION }, {}], [{ version: '99.0' }, {}], [BEFORE, { mode: 'standalone' }]]) {
    const v = await office(t, kept, how);
    await v.due(60000);
    assert.equal(v.up(), false, JSON.stringify([kept, how]));
    v.end();
  }
  for (const [tries, is] of [[2, 2], [TRIES, TRIES], [0, 0], [TRIES + 1, 0], [-1, 0], ['2', 0], [1.5, 0]]) assert.equal(prefsFromStore({ tries }, { order: [] }).tries, is, String(tries));
  assert.ok(!('tries' in prefsToStore(prefsFromStore({}, { order: [] }))));
});

test('it waits until somebody can see the office, with nothing over it', async (t) => {
  const v = await office(t, BEFORE, { hidden: true }), { app, doc, fire } = v;
  await v.due(60000);
  assert.deepEqual([v.up(), v.writes], [false, 0]);
  doc.visibilityState = 'visible';
  fire(doc, 'visibilitychange');
  app._openSearch();
  await v.due(9000);
  assert.deepEqual([v.up(), 'tries' in v.kept], [false, false], 'a window is open');
  app._closeSearch();
  app._openMenu('first');
  await v.due(9000);
  assert.equal(v.up(), false, 'the menu is');
  app._closeMenu(false);
  await v.due(1500);
  assert.deepEqual([v.up(), v.kept.tries], [true, TRIES - 1]);
});

test('the layout changes behind it at once and is kept; the details show somebody the way that was picked', async (t) => {
  const v = await office(t, BEFORE), { app, $ } = v;
  await v.due(1500);
  await v.pick('details', 'old');
  assert.deepEqual([v.on('details'), v.kept.details, $('sidepanel').hidden, $('sidepanel').classList.contains('is-card')], ['old', 'list', false, false]);
  const who = app.model.entities.get(app.selectedId);
  assert.ok(who.kind === 'companion' && [...app.model.entities.values()].some((x) => x.sentBy === who.id), 'a buddy with work');
  await v.pick('details', 'new');
  assert.deepEqual([v.kept.details, app.selectedId, $('sidepanel').classList.contains('is-card')], ['card', who.id, true], 'of the same one');
  await v.pick('details', 'new');
  assert.equal(v.kept.details, 'card', 'pressed again it stays');
  // For the layout the office is what there is to see.
  await v.pick('layout', 'old');
  assert.deepEqual([v.on('layout'), v.kept.style, app.selectedId, $('sidepanel').hidden, app.layout.classic, v.on('details')], ['old', 'classic', null, true, true, 'new'], 'one has nothing to do with the other');
  await v.pick('layout', 'new');
  assert.deepEqual([v.kept.style, app.layout.future], ['future', true]);
  // Changed in the menu meanwhile, it says so.
  app._toggleDetails();
  assert.equal(v.on('details'), 'old');
  await v.pick('details', 'old');
  await v.ok();
  assert.deepEqual([app.selectedId, v.kept.details], [null, 'list'], 'what it had opened goes with it, what was picked stays');
});

test('somebody the owner looks at themselves is the one shown, and stays when the card goes', async (t) => {
  const v = await office(t, BEFORE), { app } = v;
  await v.due(1500);
  app._select('task:demo-t8');
  await v.pick('details', 'old');
  assert.equal(app.selectedId, 'task:demo-t8');
  await v.ok();
  assert.equal(app.selectedId, 'task:demo-t8');
});

test('it goes into 「更多」, which says that both are in there, for a while or until something is pressed', async (t) => {
  for (const how of ['time', 'press', 'menu']) {
    const v = await office(t, BEFORE), { $, app } = v;
    await v.due(1500);
    $('tryCard').querySelector('.primary').focus();
    await v.ok();
    assert.equal(v.doc.activeElement.id, 'moreToggle', 'the focus goes along');
    await v.due(400);
    assert.deepEqual([$('tryTip').hidden, $('tryTip').textContent, $('moreToggle').classList.contains('is-news')], [false, '以后想换，都在这里', true]);
    if (how === 'time') await v.due(6000);
    else if (how === 'press') v.fire($('stage'), 'pointerdown', { button: 0 });
    else app._openMenu('first');
    assert.deepEqual([$('tryTip').hidden, $('moreToggle').classList.contains('is-news')], [true, false], how);
    v.end();
  }
});

test('by keyboard: each of the two is one stop, the arrows change it, and nothing of it reaches the office', async (t) => {
  const v = await office(t, BEFORE), { $, press, app } = v;
  await v.due(1500);
  const box = $('tryCard');
  assert.deepEqual([box.getAttribute('role'), box.querySelectorAll('[role="radiogroup"]').length, box.querySelectorAll('[role="radio"]').map((b) => b.getAttribute('tabindex'))], ['dialog', 2, ['0', '-1', '0', '-1']]);
  box.querySelector('[data-set="layout"] [data-to="new"]').focus();
  assert.equal(press('ArrowRight').defaultPrevented, true);
  await settle();
  assert.deepEqual([app.prefs.style, v.doc.activeElement.dataset.to, v.on('layout')], ['classic', 'old', 'old']);
  press('ArrowLeft');
  await settle();
  assert.deepEqual([app.prefs.style, v.doc.activeElement.dataset.to], ['future', 'new']);
});

test('from the list of what changed it opens at any time, with the focus in it; answered, nothing is written for that', async (t) => {
  const v = await office(t, { version: THIS_VERSION }), { $, click, press, app } = v;
  app._openMenu('changes');
  assert.ok(v.doc.activeElement.classList.contains('menu-back'));
  press('Tab');
  assert.equal(v.doc.activeElement.textContent, '试试新版和旧版', 'by key as well');
  click($('moreMenu').querySelector('[data-try]'));
  await settle();
  assert.deepEqual([$('moreMenu').hidden, v.up(), v.doc.activeElement.dataset.to], [true, true, 'new']);
  await v.ok();
  assert.deepEqual([v.up(), v.writes], [false, 0]);
  // 「还改了什么」 leads to that list, and the card stays.
  app._openMenu('changes');
  click($('moreMenu').querySelector('[data-try]'));
  click($('tryCard').querySelector('[data-act="changes"]'));
  assert.deepEqual([v.up(), $('moreMenu').hidden, app.menuList], [true, false, 'changes']);
});

test('in a narrow window it stands over the sheet with somebody’s details, in a wide one on the side where those are not', async (t) => {
  const size = (el, h) => Object.defineProperty(el, 'offsetHeight', { configurable: true, get: () => h });
  const v = await office(t, BEFORE), { $, app } = v;
  Object.defineProperty($('stage'), 'clientHeight', { configurable: true, get: () => 800 });
  size($('tryCard'), 220);
  size($('sidepanel'), 500);
  await v.due(1500);
  const up = () => $('tryCard').style['--try-up'] ?? $('tryCard').style.getPropertyValue('--try-up');
  assert.equal(up(), '0px');
  app._select('companion:demo-buddy-apricot');
  assert.equal(up(), '500px');
  size($('sidepanel'), 700);
  app._renderPanel();
  assert.equal(up(), '520px', 'never over the top of the office, cat and all');
  app._select(null);
  assert.equal(up(), '0px');
  v.win.innerWidth = 1200;
  app._select('companion:demo-buddy-apricot');
  $('sidepanel').classList.add('is-left');
  app.tryCard.place();
  assert.deepEqual([up(), $('tryCard').classList.contains('is-right')], ['0px', true]);
});

test('the words are there in both languages and change with the page', async (t) => {
  const keys = Object.keys(STRINGS['zh-CN'] || STRINGS.zh).filter((k) => k.startsWith('try_'));
  assert.ok(keys.length >= 8 && keys.every((k) => hasString('en', k)));
  const v = await office(t, BEFORE), { $, app } = v;
  await v.due(1500);
  await v.pick('layout', 'old');
  app._switchLang('en');
  assert.deepEqual([$('tryTitle').textContent, v.on('layout'), $('tryCard').querySelector('[data-set="layout"]').textContent], ['Big update!!! A new office', 'old', 'NewOld']);
});
