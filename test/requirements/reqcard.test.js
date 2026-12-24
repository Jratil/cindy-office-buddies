// The card at the end of a chat that asks the owner whether a requirement is done (src/requirements/reqcard.js): what Cindy lets a card have, what
// its buttons say to the plugin, and its words.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pressedReq, reqCard } from '../../src/requirements/reqcard.js';
import { REQ_COLORS } from '../../src/requirements/requirements.js';

const STATES = ['waiting', 'open', 'accepted', 'again', 'gone', 'moved'];
const NOW = Date.parse('2026-09-15T14:20:00');
const full = { id: 'k3f9x2', name: '暗色主题上线', color: 'teal', report: '四个页面都调好了。\n在设置里切到深色就能看。', line: '强调色再亮一点', at: NOW - 60000, since: NOW - 120000, now: NOW };
const card = (state, more = {}) => reqCard({ ...full, state, ...more });
const body = (html) => html.slice(html.indexOf('</style>') + 8);
const actions = (html) => [...html.matchAll(/data-ghost-action="([^"]+)"/g)].map((m) => m[1]);
/** What a person reads of it. */
const words = (html) => body(html).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();

test('it has only what Cindy leaves of a card: its elements and marks, no classes, scripts or addresses, and far under 32 KB', () => {
  const tags = ['style', 'div', 'section', 'header', 'i', 'span', 'p', 'footer', 'button'];
  const attrs = /^(?:style|aria-label|data-ghost-(?:placement|width|status|action|primary|pending-label|prompt))$/;
  for (const lang of ['zh', 'en']) {
    for (const state of STATES) {
      const { html, height } = card(state, { lang, name: '名'.repeat(40), report: '很长'.repeat(2000), line: '很长'.repeat(2000) });
      for (const [, tag, rest] of html.matchAll(/<([a-z0-9]+)([^>]*)>/g)) {
        assert.ok(tags.includes(tag), `${state}: <${tag}>`);
        for (const [, name] of rest.replace(/"[^"]*"/g, '').matchAll(/([a-z-]+)/g)) assert.match(name, attrs, `${state}: ${name}`);
      }
      const css = html.slice(0, html.indexOf('</style>'));
      assert.doesNotMatch(css, /\\|@import|url\(|!important|@keyframes/, state);
      assert.equal((css.match(/\{/g) || []).length, (css.match(/\}/g) || []).length, `${state}: the rules are whole`);
      assert.ok(Buffer.byteLength(html) < 8 * 1024 && height > 40 && height < 200, `${state}: ${Buffer.byteLength(html)} bytes, ${height} high`);
      assert.match(html, /<div data-ghost-placement="turn-end" data-ghost-width="full">/, state);
    }
  }
});

test('names and words from outside stay words', () => {
  const { html } = card('waiting', { name: '<b onclick="x()">A&B</b>', report: '</p><script>alert(1)</script>"' });
  assert.match(html, /&lt;b onclick=&quot;x\(\)&quot;&gt;A&amp;B&lt;\/b&gt;/);
  assert.doesNotMatch(body(html), /<script|<b /);
  assert.match(card('again', { line: '<i>' }).html, /「&lt;i&gt;」/);
});

test('its buttons: accept and go on while it waits or goes on, undo once it is accepted, none after that; each says which requirement', () => {
  assert.deepEqual(STATES.map((s) => actions(card(s).html)), [
    ['req:accept:k3f9x2', 'req:again:k3f9x2'], ['req:accept:k3f9x2', 'req:again:k3f9x2'], [`req:undo:k3f9x2:${(NOW - 120000).toString(36)}`], [], [], [],
  ]);
  const { html } = card('waiting');
  // On a phone Cindy draws the buttons from these: a name for each, the main one, and a box for what is still to do.
  assert.equal((html.match(/<button[^>]* aria-label="[^"]+"/g) || []).length, 2);
  assert.match(html, /<button data-ghost-action="req:accept:k3f9x2" data-ghost-primary /);
  assert.match(html, /<button data-ghost-action="req:again:k3f9x2" data-ghost-prompt="[^"]{1,128}"/);
  for (const [, label] of html.matchAll(/data-ghost-pending-label="([^"]*)"/g)) assert.ok(label && label.length <= 32);
});

test('a pressed button is read back; the buttons of other cards are not taken for it', () => {
  for (const action of actions(card('accepted').html + card('waiting').html)) assert.match(action, /^[A-Za-z0-9_:-]{1,128}$/, 'as Cindy takes them');
  assert.deepEqual(actions(card('waiting').html).map(pressedReq), [{ act: 'accept', id: 'k3f9x2', since: 0 }, { act: 'again', id: 'k3f9x2', since: 0 }]);
  assert.deepEqual(pressedReq(actions(card('accepted').html)[0]), { act: 'undo', id: 'k3f9x2', since: NOW - 120000 });
  assert.deepEqual(pressedReq(actions(card('accepted', { since: 0 }).html)[0]), { act: 'undo', id: 'k3f9x2', since: 0 });
  for (const other of ['pr:merge', 'req:delete:k3f9x2', 'req:accept:', 'req:accept:grp-g1', 'xreq:accept:k3f9x2', '', null, 7]) assert.equal(pressedReq(other), null, String(other));
});

test('what a person reads: how it stands beside the name, what was done, the owner\'s own line; in Chinese and in English', () => {
  assert.deepEqual(STATES.map((s) => words(card(s).html)), [
    '暗色主题上线 待验收 四个页面都调好了。 在设置里切到深色就能看。 验收 继续做',
    '暗色主题上线 进行中 四个页面都调好了。 在设置里切到深色就能看。 验收 继续做',
    '暗色主题上线 已验收 · 14:19 撤销',
    '暗色主题上线 已交回，继续做 「强调色再亮一点」',
    '暗色主题上线 这个需求已经删掉了',
    '暗色主题上线 最新的一张在下面',
  ]);
  const en = STATES.map((s) => words(card(s, { lang: 'en', name: 'Dark theme', report: 'All four pages.', line: 'Brighter' }).html));
  assert.deepEqual(en, [
    'Dark theme To review All four pages. Accept Keep going', 'Dark theme In progress All four pages. Accept Keep going', 'Dark theme Accepted · 14:19 Undo',
    'Dark theme Sent back to keep going “Brighter”', 'Dark theme This requirement was deleted', 'Dark theme The latest one is further down',
  ]);
  // Accepted on another day it says which; without anything said there is no empty line; a very long text is cut.
  assert.match(words(card('accepted', { at: NOW - 3 * 86400000 }).html), /已验收 · 9月12日 14:20/);
  assert.match(words(card('accepted', { at: NOW - 3 * 86400000, lang: 'en' }).html), /Accepted · Sep 12, 14:20/);
  assert.ok(!card('waiting', { report: '' }).html.includes('<p>') && !card('again', { line: '' }).html.includes('<p>'));
  assert.equal([...words(card('waiting', { report: '长'.repeat(500) }).html).match(/长+…/)[0]].length, 240);
});

test('the square before the name has the requirement\'s colour, and none when it has gone', () => {
  const squares = REQ_COLORS.map((color) => body(card('waiting', { color }).html).match(/<i style="background:(#[0-9a-f]{6})">/)?.[1]);
  assert.equal(new Set(squares).size, REQ_COLORS.length);
  assert.ok(!body(card('gone', { color: undefined }).html).includes('<i'));
});
