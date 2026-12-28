// After an update: who is told, the note under 「更多」, the dot that stays until it was read, and the list of what changed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { App, prefsFromStore, prefsToStore } from '../../src/app.js';
import { CHANGES, THIS_VERSION, isLater, isVersion, newsNames, updatedFrom } from '../../src/ui/changes.js';
import { makeT } from '../../src/shared/i18n.js';
import { THEMES } from '../../src/office/palette.js';
import { openPage, stubRenderer } from '../helpers/minidom.js';

const manifest = JSON.parse(fs.readFileSync(new URL('../../plugin/ghost.json', import.meta.url), 'utf8'));
const settle = async () => { for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r)); };

/** The office in Cindy's sidebar with `kept` in /kv, just opened; `broken`: the first reading fails. `due(ms)`: so much time goes by. */
async function office(t, kept, { mode = 'app', lang = 'zh-CN', hidden = false, broken = false } = {}) {
  const page = openPage();
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const v = { ...page, kept: structuredClone(kept), writes: 0 };
  const app = v.app = new App({ mode });
  app.lang = lang;
  app.t = makeT(lang);
  app.canvas = page.$('office');
  app.renderer = stubRenderer();
  app.theme = THEMES.light;
  app.kvLocks = null;
  const write = (text) => { v.kept = JSON.parse(text); v.writes++; };
  if (mode === 'standalone') {
    globalThis.localStorage = { getItem: () => JSON.stringify(v.kept), setItem: (key, text) => write(text) };
    t.after(() => { delete globalThis.localStorage; });
  }
  app.kvFetch = mode === 'standalone' ? null : async (url, init = {}) => {
    if (broken) {
      broken = false;
      throw new Error('not there');
    }
    if (init.method === 'PUT') write(init.body);
    return { ok: true, json: async () => structuredClone(v.kept) };
  };
  if (hidden) page.doc.visibilityState = 'hidden';
  app._bindMenu();
  app._bindNews();
  app._bindTips();
  await app._loadPrefs();
  app.prefs.demo = true;
  app._useDemo();
  app._renderChrome();
  app._trySoon = () => app._newsSoon(); // an update with new looks has a card instead: test/app/trycard.test.js
  app._startNews();
  v.due = async (ms) => { t.mock.timers.tick(ms); await settle(); };
  v.up = () => !page.$('news').hidden;
  v.dot = () => page.$('moreToggle').classList.contains('has-news');
  await settle();
  return v;
}
const OLD = { seen: ['openPlan'], muted: true }; // what 0.1.9 left
const LAST = { version: '0.1.0', muted: true }; // a later one, whichever this is

test('the versions, part by part', () => {
  for (const [a, b] of [['0.2.0', '0.1.9'], ['0.1.10', '0.1.9'], ['0.1.8.1', '0.1.8'], ['1.0', '0.9.9.9'], ['0.2.0.1', '0.2']]) assert.deepEqual([isLater(a, b), isLater(b, a)], [true, false], `${a} after ${b}`);
  assert.equal(isLater('0.2', '0.2.0'), false, 'the same one');
  for (const odd of [undefined, null, 1, '', '1', 'v0.2.0', '0.2.0-beta', '0.2.0.1.1', '0..1', ['0.2.0']]) assert.equal(isVersion(odd), false, String(odd));
});

test('who is told: whoever ran an earlier version here; not the first time, not twice, not after going back', () => {
  assert.equal(updatedFrom({}), null, 'the first time');
  assert.equal(updatedFrom({ origins: { v: 2 } }), null, 'nor when the logic page was quicker to keep something');
  assert.equal(updatedFrom(OLD), '0.1.9', 'the versions before did not note which they were');
  assert.equal(updatedFrom({ version: '0.1.0' }), '0.1.0');
  assert.equal(updatedFrom({ ...OLD, version: THIS_VERSION }), null);
  assert.equal(updatedFrom({ ...OLD, version: '99.0' }), null);
  for (const odd of ['x', 3, null, {}]) assert.equal(updatedFrom({ version: odd, seen: odd }), null, String(odd));
});

test('kept: the version told last and whether it was read, nothing before that', () => {
  const defaults = { xmas: true, version: null, news: false };
  const fresh = prefsFromStore({}, defaults);
  assert.deepEqual([fresh.version, fresh.news], [null, false]);
  assert.ok(!('version' in prefsToStore(fresh)) && !('news' in prefsToStore(fresh)));
  const kept = prefsToStore({ ...fresh, version: '0.2.0', news: true });
  assert.deepEqual([kept.version, kept.news], ['0.2.0', true]);
  const odd = prefsFromStore({ version: '<b>', news: 'yes' }, defaults);
  assert.deepEqual([odd.version, odd.news], [null, false]);
});

test('the list: this version first, each part a few words and a sentence, as many in one language as in the other', () => {
  assert.equal(THIS_VERSION, CHANGES[0].version);
  assert.ok(CHANGES.length <= 3, 'older ones go');
  for (const [i, c] of CHANGES.entries()) {
    assert.ok(isVersion(c.version) && (!i || isLater(CHANGES[i - 1].version, c.version)), c.version);
    assert.equal(c.zh.length, c.en.length);
    assert.ok(c.zh.length >= 1 && c.zh.length <= 8);
    for (const [name, text] of c.zh) assert.ok(Array.from(name).length <= 12 && Array.from(text).length <= 60 && /。$/.test(text), name);
    for (const [name, text] of c.en) assert.ok(name.length <= 28 && text.length <= 180 && /\.$/.test(text), name);
  }
  const list = [{ version: '0.4', zh: [['丁', '。']] }, { version: '0.3', zh: [['丙', '。'], ['乙', '。']] }, { version: '0.2', zh: [['甲', '。']] }];
  assert.deepEqual(newsNames('0.2', 'zh', list), ['丁', '丙', '乙'], 'whoever skipped a version hears of both');
});

test('released, the list is of the version in the manifest', () => {
  if (/^开发预览/.test(manifest.releaseNotes)) assert.ok(isLater(THIS_VERSION, manifest.version), 'on the way: a later one');
  else assert.equal(THIS_VERSION, manifest.version);
});

test('after an update a note names what changed, once; it goes by itself, the dot stays until the list was opened', async (t) => {
  for (const kept of [OLD, LAST]) {
    const v = await office(t, kept), { $, click } = v;
    assert.deepEqual([v.up(), v.dot(), v.writes], [false, false, 0], 'not at once');
    await v.due(1500);
    assert.deepEqual([v.up(), v.dot(), v.kept.version, v.kept.news], [true, true, THIS_VERSION, true]);
    assert.equal(v.kept.muted, true, 'the rest is left as it was');
    assert.equal($('newsTitle').textContent, `更新到 ${THIS_VERSION} 了`);
    assert.equal($('newsBody').textContent, newsNames('0.1.9', 'zh').join(' · '));
    assert.deepEqual([$('newsOk').textContent, $('newsMore').textContent], ['知道了', '看看']);
    assert.match($('moreToggle').getAttribute('aria-label'), /^更多 · .*有更新说明$/);
    await v.due(20000);
    assert.deepEqual([v.up(), v.dot(), v.kept.news], [false, true, true]);
    click($('moreToggle'));
    const first = $('moreMenu').querySelector('[data-item]');
    assert.deepEqual([first.dataset.item, first.querySelector('.menu-state').textContent, first.classList.contains('is-fresh')], ['changes', '新', true]);
    click(first);
    await settle();
    assert.deepEqual([v.dot(), 'news' in v.kept, v.kept.version], [false, false, THIS_VERSION]);
    t.mock.timers.reset();

    const again = await office(t, v.kept);
    await again.due(60000);
    assert.deepEqual([again.up(), again.dot(), again.writes], [false, false, 0], 'never again');
    t.mock.timers.reset();
  }
});

test('not read, the dot is there again the next time, without the note', async (t) => {
  const v = await office(t, { version: THIS_VERSION, news: true });
  await v.due(60000);
  assert.deepEqual([v.up(), v.dot(), v.writes], [false, true, 0]);
});

test('the first time here nothing is new: the version is noted and that is all', async (t) => {
  const v = await office(t, {});
  assert.deepEqual([v.kept, v.writes], [{ version: THIS_VERSION }, 1]);
  await v.due(60000);
  assert.deepEqual([v.up(), v.dot()], [false, false]);
});

test('nothing in the preview, and nothing when what is kept cannot be read: that would be written over', async (t) => {
  for (const how of [{ mode: 'standalone' }, { broken: true }]) {
    for (const kept of [OLD, {}]) {
      const v = await office(t, kept, how);
      await v.due(60000);
      assert.deepEqual([v.up(), v.dot(), v.writes], [false, false, 0], JSON.stringify(how));
      t.mock.timers.reset();
    }
  }
});

test('answered with 「知道了」 the dot goes too; a click elsewhere or Escape only puts the note away', async (t) => {
  const ways = { 知道了: (v) => v.click(v.$('newsOk')), elsewhere: (v) => v.fire(v.$('stage'), 'pointerdown', { button: 0 }), Escape: (v) => v.press('Escape') };
  for (const [name, away] of Object.entries(ways)) {
    const v = await office(t, OLD);
    await v.due(1500);
    away(v);
    await settle();
    assert.deepEqual([v.up(), v.dot(), Boolean(v.kept.news)], [false, name !== '知道了', name !== '知道了'], name);
    t.mock.timers.reset();
  }
});

test('「看看」 opens the list at once, with the way back to the menu; the entry keeps its place while that is open', async (t) => {
  const v = await office(t, OLD), { $, click, press, doc } = v;
  await v.due(1500);
  click($('newsMore'));
  await settle();
  const menu = $('moreMenu'), page = () => menu.querySelector('.menu-page');
  assert.deepEqual([v.up(), menu.hidden, menu.getAttribute('role'), v.dot(), Boolean(v.kept.news)], [false, false, 'dialog', false, false]);
  assert.equal(page().querySelector('.menu-head').textContent, '更新了什么');
  assert.equal(page().querySelector('.menu-help'), null, 'it says all there is to say');
  assert.deepEqual(page().querySelectorAll('h3').map((x) => x.textContent), CHANGES.map((c) => (c.big ? `${c.version} 大更新！！！` : c.version)));
  assert.deepEqual(page().querySelectorAll('dt').map((x) => x.textContent), CHANGES.flatMap((c) => c.zh.map(([name]) => name)));
  assert.deepEqual(page().querySelectorAll('dd').map((x) => x.textContent), CHANGES.flatMap((c) => c.zh.map(([, text]) => text)));
  assert.ok(doc.activeElement.classList.contains('menu-back'));
  for (const key of ['ArrowDown', 'ArrowUp', 'PageDown', 'End', 'ArrowRight']) assert.equal(press(key).defaultPrevented, false, `${key} is the browser's: it scrolls`);
  press('Escape');
  assert.deepEqual([menu.hidden, menu.getAttribute('role'), doc.activeElement.dataset.item], [false, 'menu', 'changes'], 'back to the menu, on the entry');
  assert.equal(page().querySelector('[data-item]').dataset.item, 'changes', 'where it was');
  assert.equal(page().querySelector('[data-item="changes"] .menu-state').textContent, THIS_VERSION, 'read by now');
  press('Escape');
  click($('moreToggle'));
  assert.equal(page().querySelectorAll('[data-item]').at(-1).dataset.item, 'changes', 'the last one from now on');
});

test('the note waits until somebody can see it, and does not go from under the pointer or the focus', async (t) => {
  const v = await office(t, OLD, { hidden: true }), { $, doc, fire } = v;
  await v.due(60000);
  assert.deepEqual([v.up(), v.writes], [false, 0]);
  doc.visibilityState = 'visible';
  fire(doc, 'visibilitychange');
  await v.due(1500);
  assert.equal(v.up(), true);
  $('newsMore').focus();
  await v.due(24000);
  assert.equal(v.up(), true, 'the focus is in it');
  doc.focusOn(null);
  doc.visibilityState = 'hidden';
  await v.due(10000);
  assert.equal(v.up(), true, 'nobody looks');
  doc.visibilityState = 'visible';
  await v.due(5000);
  assert.equal(v.up(), false);
});

test('with the menu or a window open there is no note: the dot is enough', async (t) => {
  for (const what of ['the menu', 'a window']) {
    const v = await office(t, OLD), { $, click } = v;
    if (what === 'the menu') click($('moreToggle'));
    else v.app.galleryOpen = true;
    await v.due(1500);
    assert.deepEqual([v.up(), v.dot(), v.kept.news], [false, true, true], what);
    t.mock.timers.reset();
  }
});

test('read in another page of the plugin, the dot goes here as well', async (t) => {
  const v = await office(t, OLD);
  await v.due(1500);
  v.app.prefs.demo = false;
  v.kept = { ...v.kept, version: '0.1.0', news: undefined };
  await v.app._readReqs(true);
  assert.equal(v.dot(), true, 'an older page wrote that: it says nothing about this version');
  v.kept = { ...v.kept, version: THIS_VERSION };
  const { writes } = v;
  await v.app._readReqs(true);
  await settle();
  assert.deepEqual([v.dot(), v.writes], [false, writes]);
});

test('in English, and in the other language as soon as that is chosen', async (t) => {
  const v = await office(t, OLD, { lang: 'en' }), { $ } = v;
  await v.due(1500);
  assert.deepEqual([$('newsTitle').textContent, $('newsBody').textContent, $('newsOk').textContent, $('newsMore').textContent],
    [`Updated to ${THIS_VERSION}`, newsNames('0.1.9', 'en').join(' · '), 'Got it', 'Show me']);
  v.app.lang = 'zh-CN';
  v.app.t = makeT('zh-CN');
  v.app._renderChrome();
  assert.equal($('newsBody').textContent, newsNames('0.1.9', 'zh').join(' · '));
});
