// The interface in Chinese and English (owner, 2026-12-07: "需要界面能切换中英文，否则发布插件后国外
// 无法使用"): both languages have every string, the English one has no Chinese left in it, and the
// language switch says what it does in each language.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeT, resolveLang, hasString, LANGS, stringKeys } from '../src/i18n.js';
import { chipTip, menuItem, MORE_ITEMS } from '../src/tips.js';
import { demoSnapshot } from '../src/demo.js';
import { firstLine } from '../src/util.js';

const CJK = /[　-〿一-鿿＀-￯]/;

test('both languages have the same strings, with the same placeholders', () => {
  assert.deepEqual(LANGS.slice().sort(), ['en', 'zh-CN']);
  const zh = stringKeys('zh-CN');
  const en = stringKeys('en');
  assert.deepEqual(zh.filter((k) => !en.includes(k)), [], 'missing in English');
  assert.deepEqual(en.filter((k) => !zh.includes(k)), [], 'missing in Chinese');
  const tz = makeT('zh-CN');
  const te = makeT('en');
  const holes = (s) => (s.match(/\{\w+\}/g) || []).sort().join(',');
  for (const k of zh) assert.equal(holes(te(k)), holes(tz(k)), `placeholders of ${k}`);
});

test('the English interface has no Chinese in it (except the name of the other language)', () => {
  const te = makeT('en');
  const left = stringKeys('en').filter((k) => k !== 'langOther' && CJK.test(te(k)));
  assert.deepEqual(left, []);
  assert.equal(te('langOther'), '中文');
});

test('the language follows Cindy until the owner picks one', () => {
  assert.equal(resolveLang('zh-CN'), 'zh-CN');
  assert.equal(resolveLang('zh-TW'), 'zh-CN');
  assert.equal(resolveLang('en-US'), 'en');
  assert.equal(resolveLang('fr-FR'), 'en');
  assert.equal(resolveLang(''), 'en');
  assert.equal(resolveLang(undefined), 'en');
});

test('the language switch has a tip in both languages: what it is, how it is set, what a click does', () => {
  assert.ok(MORE_ITEMS.includes('langToggle'), 'in the More menu');
  // In the menu: the language it is in now, and what a click does in its title.
  assert.deepEqual([menuItem('langToggle', {}, makeT('zh-CN')).label, menuItem('langToggle', {}, makeT('zh-CN')).state], ['界面语言', '中文']);
  assert.deepEqual([menuItem('langToggle', {}, makeT('en')).label, menuItem('langToggle', {}, makeT('en')).state], ['Language', 'English']);
  assert.match(menuItem('langToggle', {}, makeT('en')).title, /中文/);
  const zh = chipTip('langToggle', {}, makeT('zh-CN'));
  assert.match(zh.title, /界面语言/);
  assert.match(zh.now, /中文/);
  assert.match(zh.click, /English/);
  assert.match(zh.body, /记住/);
  const en = chipTip('langToggle', {}, makeT('en'));
  assert.match(en.title, /Language/);
  assert.match(en.now, /English/);
  assert.match(en.click, /中文/);
  assert.match(en.body, /remembered/);
  for (const k of ['lang', 'langName', 'langShort', 'langOther', 'langChanged', 'tip_lang', 'tip_now_lang', 'tip_click_lang', 'a11y_canvas', 'a11y_staff', 'a11y_summary', 'a11y_close']) {
    for (const lang of ['zh-CN', 'en']) assert.ok(hasString(lang, k), `${lang} ${k}`);
  }
});

test('the demo comes in English too: same people and states, every text translated', () => {
  const NOW = 1_800_000_000_000;
  for (const t of [0, 9000, 45000, 120000]) {
    const zh = demoSnapshot(t, NOW, 'zh');
    const en = demoSnapshot(t, NOW, 'en');
    const strip = (snap) => JSON.stringify(snap, (k, v) => (['name', 'description', 'deviceName', 'title', 'summary', 'question', 'replyText', 'text', 'label', 'header'].includes(k) ? undefined : v));
    assert.equal(strip(en), strip(zh), 'only the words differ');
    assert.ok(!CJK.test(JSON.stringify(en)), 'no Chinese left in the English demo');
    assert.deepEqual(demoSnapshot(t, NOW), zh, 'the default is Chinese');
  }
  assert.equal(demoSnapshot(0, NOW, 'en').companions.items[0].name, 'Apricot');
  assert.equal(demoSnapshot(0, NOW).companions.items[0].name, '阿杏');
});

test('a reply that starts with a heading reads "Heading: first line" in English, "标题：首行" in Chinese', () => {
  assert.equal(firstLine('## Findings\nOnly one of the three apps works offline.'), 'Findings: Only one of the three apps works offline.');
  assert.equal(firstLine('## 调研结论\n三款笔记应用里只有一款支持离线模式。'), '调研结论：三款笔记应用里只有一款支持离线模式。');
});
