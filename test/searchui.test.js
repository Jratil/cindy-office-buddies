// The search panel: when it asks, what it shows in every state and in both languages, its keys, what a
// row opens in the full page and in the sidebar view, the summaries' setting in Search, and the demo's
// made-up data. The words and the rows: test/search.test.js. The page is driven on its real markup
// (minidom.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  NAMES_AFTER_MS, MESSAGES_AFTER_MS, TITLES_AGAIN_MS, TITLES_TRIES, MORE_ROW, SearchBox, cleanAnswer, messagesWorth, moveTo, opensSearch, searchKey, searchKeyName, openRow, openErrorText,
  searchView, searchSaid, searchListHtml, searchLinesHtml, searchFootHtml, searchBlankHtml, partsHtml, SUMMARIES_CHOICES, summariesPick, summariesNow, summariesText, summariesDays, summariesHtml,
  settingRowsHtml, rulesState, exceptGroups, exceptPageHtml, modelPageHtml, keptPageHtml, openPlugins, EXCEPT_SHOWN,
} from '../src/searchui.js';
import { RULES_MAX, DEFAULT_RULES, summaryRules } from '../src/sumsettings.js';
import { GROUP_MAX, searchBuddies, searchSessions, searchSummaries, messageRow, partsText } from '../src/search.js';
import { demoSearch, demoSummaries, demoRecap, demoSnapshot } from '../src/demo.js';
import { makeT, hasString } from '../src/i18n.js';
import { menuItem, chipTip, MORE_ITEMS } from '../src/tips.js';
import { App, prefsFromStore, prefsToStore } from '../src/app.js';
import { THEMES } from '../src/palette.js';
import { openPage, stubRenderer } from './minidom.js';

const NOW = Date.parse('2026-12-15T06:00:00Z');
const MIN = 60000;
/** A moment of December 2026 on the clock of whatever computer runs this. */
const local = (day, h = 0, m = 0) => new Date(2026, 11, day, h, m).getTime();
const zh = makeT('zh-CN');
const en = makeT('en');
const standalone = 'group:["","standalone",""]';
const chatOf = (r) => 'session:' + (r.target.deviceId ? r.target.deviceId + '::' : '') + r.target.sessionId;
/** Every project and conversation open, what was said in each as far as the search of all of them brought it (as if asked and answered). */
function unfold(S) {
  for (const r of S.rows()) if (r.kind === 'group' && !r.expanded) S.toggle(r);
  for (const r of S.rows()) {
    if (r.kind !== 'session' || r.expanded) continue;
    S.said.set(r.key, { state: 'ok', rows: S.messages.rows.filter((m) => chatOf(m) === r.key), next: null });
    S.toggle(r);
  }
}
const tick = () => new Promise((r) => setImmediate(r));

// ── A search with answers to hand ─────────────────────────────────────────────────────────────

const session = (id, title, extra = {}) => ({ id, title, at: NOW - 5 * MIN, ...extra });
const names = (q, ...sessions) => ({ ok: true, q, buddies: [], sessions: searchSessions(sessions, q), summaries: [], titles: 'ok' });
const said = (q, ...texts) => ({ ok: true, q, messages: texts.map((text, i) => messageRow({ id: `${q}${i}${text}`, role: 'assistant', at: NOW - i * MIN, text }, session('s9', '闲聊'), q)), next: null, offline: [], history: 'ok' });

/**
 * A SearchBox on a clock of its own: asked lists the questions ({ scope, q, cursor, refused, o, answer(a) }),
 * run(ms) lets time pass, at(n).answer(…) answers the nth question whenever the test likes.
 */
function box() {
  const asked = [];
  const timers = [];
  let now = 0;
  const picked = [];
  let changes = 0;
  const S = new SearchBox({
    ask: (scope, q, cursor, refused, o) => new Promise((resolve, reject) => asked.push({ scope, q, cursor, refused, o, at: now, answer: async (a) => { resolve(a); await tick(); }, fail: async () => { reject(new Error('gone')); await tick(); } })),
    changed: () => changes++,
    pick: (key) => picked.push(key),
    after: (f, ms) => { const t = { f, at: now + ms }; timers.push(t); return t; },
    cancel: (t) => { t.off = true; },
  });
  const run = async (ms) => {
    const end = now + ms;
    for (;;) {
      const next = timers.filter((t) => !t.off && !t.done && t.at <= end).sort((a, b) => a.at - b.at)[0];
      if (!next) break;
      now = next.at;
      next.done = true;
      next.f();
      await tick();
    }
    now = end;
  };
  const of = (scope) => asked.filter((a) => a.scope === scope);
  return { S, asked, run, of, picked, changes: () => changes };
}

/** A search all in: names and messages answered. */
async function searched(q, n, m) {
  const b = box();
  b.S.type(q);
  await b.run(MESSAGES_AFTER_MS);
  await b.of('names')[0].answer(n || names(q));
  if (b.of('messages')[0]) await b.of('messages')[0].answer(m || said(q));
  return b;
}

test('names are asked 80 ms after the last key, messages 350 ms after it; what is typed meanwhile starts both again, the same text does not', async () => {
  assert.deepEqual([NAMES_AFTER_MS, MESSAGES_AFTER_MS], [80, 350]);
  const { S, asked, run } = box();
  S.type('te');
  await run(79);
  assert.equal(asked.length, 0, 'not yet');
  S.type('tea');
  await run(79);
  assert.equal(asked.length, 0, 'counted from the last key');
  await run(1);
  assert.deepEqual(asked.map((a) => [a.scope, a.q]), [['names', 'tea']]);
  await run(269);
  assert.equal(asked.length, 1);
  await run(1);
  assert.deepEqual(asked.map((a) => [a.scope, a.q, a.at]), [['names', 'tea', 159], ['messages', 'tea', 429]]);
  S.type('tea ');
  S.type(' tea');
  await run(1000);
  assert.equal(asked.length, 2, 'a space at an end is the same search');
  S.type('');
  await run(1000);
  assert.equal(asked.length, 2, 'nothing typed: nothing asked');
});

test('messages only from two characters, or one Chinese, Japanese or Korean one', async () => {
  for (const q of ['ab', '茶', 'カ', 'の', '차', 'a茶', '42', 'é!']) assert.ok(messagesWorth(q), q);
  for (const q of ['', 'a', '7', 'é', 'a ', '😀', '/']) assert.ok(!messagesWorth(q), q);
  const { S, asked, run } = box();
  S.type('a');
  await run(1000);
  assert.deepEqual(asked.map((a) => a.scope), ['names']);
  await asked[0].answer(names('a', session('s1', 'alpha')));
  assert.equal(S.messages.state, 'short');
  assert.ok(S.settled(), 'nothing more to wait for');
});

test('an old answer never takes the place of a newer one, whatever order they come in; nor one that comes after the panel closed', async () => {
  const { S, run, of } = box();
  S.type('ab');
  await run(350);
  S.type('abc');
  await run(350);
  assert.equal(of('names').length, 2);
  await of('names')[1].answer(names('abc', session('new', 'abc new')));
  await of('messages')[1].answer(said('abc', 'abc said'));
  await of('names')[0].answer(names('ab', session('old', 'ab old')));
  await of('messages')[0].answer(said('ab', 'ab said'));
  assert.deepEqual(S.names.sessions.map((r) => r.key), ['session:new']);
  assert.deepEqual(S.messages.rows.map((r) => partsText(r.text)), ['abc said']);
  // Overtaken in the logic page, the older one says it failed: not this search's trouble.
  S.type('abcd');
  await run(350);
  S.type('abcde');
  await run(350);
  await of('messages')[2].answer({ ok: false, error: 'FAILED' });
  assert.equal(S.messages.state, 'loading', 'the newer one is still on its way');
  S.stop();
  await of('names')[3].answer(names('abcde', session('late', 'abcde late')));
  await of('messages')[3].answer(said('abcde', 'late'));
  assert.deepEqual(S.names.sessions.map((r) => r.key), ['session:new'], 'what was found before stays');
  assert.equal(S.messages.state, 'loading');
});

test('the rows before stay until the new names are in, then the messages of the search before go; the first row is selected', async () => {
  const b = await searched('ab', names('ab', session('s1', 'ab one'), session('s2', 'ab two')), said('ab', 'ab said'));
  const { S, run, of } = b;
  assert.deepEqual(S.keys().length, 4);
  S.move('last');
  const was = S.sel;
  S.type('abx');
  assert.equal(S.keys().length, 4, 'no flicker while typing');
  assert.equal(S.sel, was);
  await run(80);
  await of('names')[1].answer(names('abx', session('s3', 'abx')));
  assert.deepEqual(S.keys(), [standalone, 'session:s3']);
  assert.equal(S.sel, standalone, 'Enter opens the first of the new search');
  assert.equal(S.messages.state, 'waiting');
  await run(270);
  await of('messages')[1].answer(said('abx', 'abx said'));
  assert.equal(S.keys().length, 3);
  assert.equal(S.sel, standalone, 'the default selection follows the most recent chat');
  // No names at all: the first message.
  S.type('zz');
  await run(350);
  await of('names')[2].answer(names('zz'));
  assert.equal(S.sel, null);
  await of('messages')[2].answer(said('zz', 'zz said'));
  assert.equal(S.sel, standalone);
  // Messages before the names: nothing of the search before beside them.
  S.type('ab');
  await run(350);
  await of('names')[3].answer(names('ab', session('s1', 'ab one')));
  await of('messages')[3].answer(said('ab', 'ab said'));
  S.type('cd');
  await run(350);
  await of('messages')[4].answer(said('cd', 'cd said'));
  assert.deepEqual(S.rows().map((r) => r.kind), ['group', 'session'], 'the conversation found for "ab" is gone');
  await of('names')[4].answer(names('cd', session('s4', 'cd one')));
  assert.deepEqual(S.keys().length, 3);
  assert.equal(S.sel, standalone, 'most recent conversation matched by message');
});

test('what opening a row did stays on it; a trouble only until the next row is tried, or the panel closes', async () => {
  const { S } = await searched('ab', names('ab', session('s1', 'ab 1'), session('s2', 'ab 2'), session('s3', 'ab 3')));
  S.mark('session:s1', { state: 'done' });
  S.mark('session:s2', { state: 'error', code: 'ARCHIVED' });
  S.mark('session:s3', { state: 'busy' });
  assert.deepEqual([...S.opened.keys()], ['session:s1', 'session:s3'], 'one trouble at a time');
  S.mark('session:s3', { state: 'demo' });
  S.mark('session:s1', { state: 'session' });
  assert.deepEqual([...S.opened], [['session:s1', { state: 'session' }]]);
  S.mark('session:s2', { state: 'busy' });
  S.mark('session:s3', { state: 'error', code: 'x' });
  S.stop();
  assert.deepEqual([...S.opened.keys()], ['session:s1']);
});

test('Enter before the new names are in opens the first of them, not a row of the search before; typing on, or an arrow, calls it off', async () => {
  const b = await searched('ab', names('ab', session('old', 'ab')));
  const { S, run, of, picked } = b;
  assert.equal(S.enter(), standalone);
  S.type('cd');
  assert.equal(S.enter(), null, 'the list is still the one before');
  await run(80);
  await of('names')[1].answer(names('cd', session('new', 'cd')));
  assert.deepEqual(picked, [standalone]);
  S.type('ce');
  S.enter();
  S.type('cf');
  await run(80);
  await of('names')[2].answer(names('cf', session('other', 'cf')));
  assert.deepEqual(picked, [standalone], 'typed on');
  S.type('cg');
  S.enter();
  S.move('next');
  await run(80);
  await of('names')[3].answer(names('cg', session('more', 'cg')));
  assert.deepEqual(picked, [standalone], 'an arrow first');
});

test('while the session list is still being read the names are asked again every 2 s, five times at most; what is selected stays', async () => {
  assert.deepEqual([TITLES_AGAIN_MS, TITLES_TRIES], [2000, 5]);
  const { S, run, of } = box();
  S.type('ab');
  await run(80);
  const loading = (...s) => ({ ...names('ab', ...s), titles: 'loading' });
  await of('names')[0].answer(loading(session('s1', 'ab 1'), session('s2', 'ab 2')));
  S.move('next');
  S.move('next');
  assert.equal(S.sel, 'session:s2');
  for (let i = 1; i <= TITLES_TRIES; i++) {
    await run(1999);
    assert.equal(of('names').length, i);
    await run(1);
    assert.equal(of('names').length, i + 1, `asked again: ${i}`);
    assert.equal(S.names.titles, 'loading');
    await of('names')[i].answer(loading(session('s0', 'ab 0'), session('s1', 'ab 1'), session('s2', 'ab 2')));
    assert.equal(S.sel, 'session:s2', 'a title coming in above does not move it');
  }
  await run(60000);
  assert.equal(of('names').length, 1 + TITLES_TRIES, 'no more');
  assert.equal(S.names.titles, 'slow');
  // Searched again by hand, and read by now.
  S.again();
  await of('names').at(-1).answer(names('ab', session('s1', 'ab 1')));
  assert.equal(S.names.titles, 'ok');
  // An asking-again that fails takes nothing away.
  S.type('cd');
  await run(80);
  await of('names').at(-1).answer({ ...names('cd', session('s4', 'cd')), titles: 'loading' });
  await run(2000);
  await of('names').at(-1).answer({ ok: false, error: 'TIMEOUT' });
  assert.deepEqual([S.names.state, S.names.titles, S.keys()], ['ok', 'slow', [standalone, 'session:s4']]);
});

test('more of it: the next page after what there is, each message once; the first new conversation selected; a short page may have more after it', async () => {
  const q = 'ab';
  const page = (texts, next, offline = []) => ({ ...said(q, ...texts), next, offline });
  const { S, of, asked } = await searched(q, names(q), page(['ab 1', 'ab 2'], 'c1', ['旧笔记本']));
  assert.deepEqual(S.keys().slice(-1), [MORE_ROW]);
  unfold(S);
  S.move('last');
  S.more();
  S.more();
  assert.equal(of('messages').length, 2, 'one at a time');
  assert.equal(of('messages')[1].cursor, 'c1');
  assert.equal(S.messages.state, 'more');
  const second = page(['ab 2', 'ab 3'], 'c2', ['客厅的 Mac']);
  second.messages[0].key = S.messages.rows[1].key; // one that came before
  await of('messages')[1].answer(second);
  assert.deepEqual(S.messages.rows.map((r) => partsText(r.text)), ['ab 1', 'ab 2', 'ab 3']);
  assert.equal(S.sel, MORE_ROW, 'of a conversation that is there already: the way to more stays');
  assert.deepEqual(S.messages.offline, ['旧笔记本', '客厅的 Mac']);
  // A page that fails keeps what is shown, and the same page is asked again.
  S.more();
  await of('messages')[2].answer({ ok: false, error: 'TIMEOUT' });
  assert.deepEqual([S.messages.state, S.messages.rows.length, S.keys().at(-1)], ['moreFailed', 3, MORE_ROW]);
  S.retry();
  assert.equal(of('messages')[3].cursor, 'c2');
  // Pages with nothing in them and more to go: asked on by itself, three more at most.
  await of('messages')[3].answer(page([], 'c3'));
  await of('messages')[4].answer(page([], 'c4'));
  await of('messages')[5].answer(page([], 'c5'));
  await of('messages')[6].answer(page([], 'c6'));
  assert.equal(of('messages').length, 7);
  assert.equal(S.messages.state, 'ok');
  assert.ok(asked.every((a) => a.q === q));
  // The last page.
  S.more();
  await of('messages')[7].answer(page(['ab 9'], null));
  assert.notEqual(S.keys().at(-1), MORE_ROW);
  assert.equal(S.sel, S.keys().at(-1), 'nothing new, and no more: the end of the list');
});

// The search of all conversations brings the best matches, whenever they were; a conversation that is opened
// is asked by itself (logic.js searchChat).
test('a conversation that is opened: what was said in it is asked of it alone, the latest first; further back, again after a failure, once each', async () => {
  const q = '茶';
  const m = (id, ago, chat = session('x', '茶话')) => messageRow({ id, role: 'assistant', at: NOW - ago * MIN, text: '茶 ' + id }, chat, q);
  const answer = (messages, next = null) => ({ ...said(q), messages, next });
  const b = await searched(q, names(q, session('x', '茶话')), answer([m('best', 5000)]));
  const { S } = b;
  const asks = () => b.of('messages').slice(1);
  const under = () => S.keys().slice(2);
  S.days = () => 7;
  S.toggle(S.row('session:x'));
  assert.deepEqual([asks()[0].q, asks()[0].cursor, asks()[0].o], [q, null, { days: 7, timeline: false, chat: 'x' }]);
  assert.deepEqual(under(), ['older:session:x', 'open:session:x'], 'not the old one for now: it would look as if there was nothing since');
  assert.equal(S.row('older:session:x').state, 'loading');
  const day = Array.from({ length: 10 }, (_, i) => `d${i}`);
  await asks()[0].answer(answer([...day.map((id, i) => m(id, 10 + i)), m('y', 5, session('y', '别的'))], '17'));
  assert.deepEqual(under(), [...day.map((id) => `message:x:${id}`), 'older:session:x', 'open:session:x'], 'only what is of it');
  assert.equal(asks().length, 1, 'a page full of them: further back only when asked');
  // Further back: on from there, the first of them selected where the way to them was.
  S.older(S.row('older:session:x'));
  S.older(S.row('older:session:x'));
  assert.deepEqual([asks().length, asks()[1].cursor, S.row('older:session:x').state], [2, '17', 'more']);
  await asks()[1].answer({ ok: false, error: 'TIMEOUT' });
  assert.deepEqual([under().length, S.row('older:session:x').state], [12, 'failed'], 'what is there stays');
  S.older(S.row('older:session:x'));
  await asks()[2].answer(answer([m('d9', 19), m('best', 5000)]));
  assert.deepEqual(under(), [...day.map((id) => `message:x:${id}`), 'message:x:best', 'open:session:x'], 'the beginning: nothing more to ask for');
  assert.equal(S.sel, 'message:x:best');
  // Closed and opened again it is there; another search knows nothing of it.
  S.toggle(S.row('session:x'));
  S.toggle(S.row('session:x'));
  assert.equal(asks().length, 3);
  S.type('茶话');
  assert.equal(S.said.size, 0);
});

test('few in what was gone through so far: looked further back by itself a few times, with what there is on show meanwhile', async () => {
  const q = '茶';
  const m = (id, ago) => messageRow({ id, role: 'user', at: NOW - ago * MIN, text: '茶 ' + id }, session('x', '茶话'), q);
  const b = await searched(q, names(q, session('x', '茶话')));
  const { S } = b;
  const asks = () => b.of('messages').slice(1);
  S.toggle(S.row('session:x'));
  const changes = b.changes();
  for (let i = 0; i < 4; i++) {
    assert.equal(asks().length, i + 1);
    await asks()[i].answer({ ...said(q), messages: [m(`a${i}`, 10 + i), m(`b${i}`, 10.5 + i)], next: String(90 - i) });
    assert.deepEqual([S.keys().filter((k) => k.startsWith('message:')).length, S.row('older:session:x').state], [2 * (i + 1), i < 3 ? 'more' : 'ok']);
    assert.ok(b.changes() > changes + i, 'shown as it comes');
  }
  assert.deepEqual(asks().map((a) => a.cursor), [null, '90', '89', '88'], 'then only when asked');
});

test('so many messages that none has turned up yet: looked further back by itself a few times, then what is known of it and the way on', async () => {
  const q = '茶 点心';
  const m = (id, ago) => messageRow({ id, role: 'user', at: NOW - ago * MIN, text: '茶和点心 ' + id }, session('x', '茶话'), q);
  const b = await searched(q, names(q), { ...said(q), messages: [m('known', 9000)] });
  const { S } = b;
  const asks = () => b.of('messages').slice(1);
  const none = (next) => ({ ...said(q), messages: [], next });
  const under = () => S.keys().slice(2);
  S.toggle(S.row('session:x'));
  for (let i = 0; i < 4; i++) {
    assert.deepEqual([asks().length, asks()[i].cursor, under()], [i + 1, i ? String(90 - i) : null, ['older:session:x', 'open:session:x']]);
    await asks()[i].answer(none(String(89 - i)));
  }
  assert.deepEqual([asks().length, under(), S.row('older:session:x').state], [4, ['message:x:known', 'older:session:x', 'open:session:x'], 'ok']);
  S.older(S.row('older:session:x'));
  assert.equal(asks()[4].cursor, '86');
  await asks()[4].answer({ ...said(q), messages: [m('new', 8000), m('known', 9000)] });
  assert.deepEqual([under(), S.sel], [['message:x:new', 'message:x:known', 'open:session:x'], 'message:x:new']);
});

test('a conversation that cannot be asked shows what the search of all of them found in it, and says it is not all; an answer that comes too late is dropped', async () => {
  const q = '茶';
  const far = session('r', '茶', { deviceId: 'mac' });
  const found = messageRow({ id: 'm', role: 'user', at: NOW, text: '茶' }, far, q);
  const b = await searched(q, names(q), { ...said(q), messages: [found] });
  b.S.toggle(b.S.row('session:mac::r'));
  assert.equal(b.of('messages')[1].o.chat, 'mac::r');
  await b.of('messages')[1].fail();
  assert.deepEqual(b.S.keys().slice(2), ['message:mac::r:m', 'older:session:mac::r', 'open:session:mac::r']);
  const el = openPage().doc.createElement('div');
  const line = (t = zh) => { el.innerHTML = searchListHtml(searchView(b.S, { t }), { t, lang: 'zh', now: NOW }); return el.querySelector('.search-older').textContent; };
  assert.deepEqual([line(), line(en)], ['这个会话里没找全，再试一次', "Couldn't look through all of it. Try again"]);
  b.S.toggle(b.S.row('session:mac::r'));
  assert.equal(b.of('messages').length, 2, 'closed: not asked again');
  b.S.toggle(b.S.row('session:mac::r'));
  assert.equal(line(), '正在找这个会话里的消息…');
  const late = b.of('messages')[2];
  b.S.type('茶水');
  await late.answer({ ...said(q), messages: [found] });
  assert.equal(b.S.said.size, 0);
  // Nothing typed, or too little to go through messages for: a conversation shows its stages and no more.
  const w = box();
  w.S.again();
  await w.of('names')[0].answer({ ...names(''), sessions: searchSessions([session('x', 'x')], '', 5, { browse: true }) });
  w.S.toggle(w.S.row('session:x'));
  assert.deepEqual([w.of('messages').length, w.S.keys().at(-1)], [0, 'open:session:x']);
});

test('nothing in the first pages but more to look through: a button for it, not "nothing found"', async () => {
  const none = (next) => ({ ...said('ab'), next });
  const { S, of } = await searched('ab', names('ab'), none('c1'));
  for (let i = 1; i <= 3; i++) await of('messages')[i].answer(none(`c${i + 1}`));
  assert.ok(S.settled());
  assert.deepEqual(S.keys(), [], 'no row to land on');
  const view = searchView(S, { t: zh });
  assert.deepEqual(view.lines.map((l) => [l.text, l.button && l.button.act]), [['消息里没找到', 'more']]);
  S.more();
  await of('messages')[4].answer(said('ab', 'ab at last'));
  assert.equal(S.keys().length, 2);
});

test('try again: after a refusal the question says so (the logic page asks Cindy again only then); after a failure of the names both are asked', async () => {
  const b = await searched('ab', names('ab', session('s1', 'ab')), { ok: false, error: 'PERMISSION_DENIED' });
  assert.equal(b.S.messages.state, 'failed');
  b.S.retry();
  assert.deepEqual(b.of('messages')[1].refused, true);
  assert.equal(b.of('names').length, 1, 'the names are fine');
  await b.of('messages')[1].answer({ ok: false, error: 'TIMEOUT' });
  b.S.retry();
  assert.equal(b.of('messages')[2].refused, false, 'not refused this time');
  await b.of('messages')[2].answer(said('ab', 'ab'));
  assert.equal(b.S.messages.state, 'ok');
  const f = box();
  f.S.type('ab');
  await f.run(350);
  await f.of('names')[0].fail();
  await f.of('messages')[0].answer({ ok: false, error: 'odd <b>' });
  assert.deepEqual([f.S.names.error, f.S.messages.error], ['FAILED', 'FAILED'], 'anything but a code is FAILED');
  f.S.retry();
  assert.deepEqual([f.of('names').length, f.of('messages').length], [2, 2]);
});

// ── What it shows ─────────────────────────────────────────────────────────────────────────────

const many = (n, word) => Array.from({ length: n }, (_, i) => session(`m${i}`, `${word} ${i}`));
const lines = (view) => view.lines.map((l) => l.text);
const foot = (view) => view.foot.map((l) => l.text);

test('buddies have their own section, standalone chats count once per conversation, more pages are global', async () => {
  const q = '茶';
  const answer = {
    ok: true, q, titles: 'ok',
    buddies: searchBuddies([{ id: 'b1', name: '茶茶', description: '' }], q),
    sessions: searchSessions(many(40, '茶'), q),
    summaries: searchSummaries([{ ...session('s1', '下午'), summary: '点了茶', keywords: [] }], q),
  };
  const { S } = await searched(q, answer, { ...said(q, '喝茶'), next: 'c' });
  const view = searchView(S, { t: zh });
  assert.deepEqual(view.groups.map((g) => [g.id, g.title, g.count]), [['buddies', '伙伴', '1'], ['project1', '独立对话', `${GROUP_MAX.sessions + 2} 个会话`]]);
  assert.equal(view.more, 'more');
  assert.deepEqual(searchView(S, { t: en, lang: 'en' }).groups.map((g) => g.title), ['Buddies', 'Conversations']);
  assert.equal(searchSaid(S, view, { t: zh }), '找到 1 个伙伴、14 个会话、1 条总结');
  assert.equal(searchSaid(S, view, { t: en, lang: 'en' }), 'Found 1 buddy, 14 conversations, 1 summary');
});

test('projects and their chats by activity, a title once, AI summary inline, each hit still opens its own message', async () => {
  const chat = (id, project, at) => session(id, '茶 ' + id, { at, place: { project } });
  const a = chat('a', 'one', 15), b = chat('b', 'two', 20), c = chat('c', 'one', 30);
  const n = names('茶', a, b);
  n.summaries = searchSummaries([{ ...a, summary: '沏茶' }, { ...b, summary: '点心', keywords: ['茶'] }], '茶');
  const m = { ...said('茶'), messages: [
    messageRow({ id: 'older', text: '茶盏', at: 2 }, c, '茶'),
    messageRow({ id: 'b1', text: '茶叶', at: 19 }, b, '茶'),
    messageRow({ id: 'newer', text: '茶水', at: 5 }, c, '茶'),
  ] };
  const { S } = await searched('茶', n, m);
  unfold(S);
  const view = searchView(S, { t: zh });
  assert.deepEqual(view.groups.map((g) => [g.title, g.count]), [['one', '2 个会话'], ['two', '1 个会话']]);
  assert.deepEqual(S.rows().filter((r) => r.kind !== 'group').map((r) => r.key), ['session:c', 'message:c:newer', 'message:c:older', 'open:session:c', 'session:a', 'summary:a', 'open:session:a', 'session:b', 'summary:b', 'message:b:b1', 'open:session:b']);
  assert.equal(S.row('session:c').at, 30, 'last activity is distinct from the times of matching messages');
  assert.deepEqual(S.row('session:c').target, { kind: 'session', sessionId: 'c' });
  assert.equal(S.row('message:c:older').target.message.id, 'older');
  const el = openPage().doc.createElement('div');
  el.innerHTML = searchListHtml(view, { t: zh, lang: 'zh', now: NOW });
  assert.deepEqual(el.querySelectorAll('.search-title').map((r) => r.textContent), ['茶 c', '茶 a', '茶 b']);
  assert.deepEqual(el.querySelectorAll('.search-summary').map((r) => r.textContent), ['AI 总结沏茶', 'AI 总结点心 茶']);
  assert.deepEqual(el.querySelectorAll('.search-summary mark').map((r) => r.textContent), ['茶', '茶']);
  assert.deepEqual(el.querySelectorAll('[data-key]').map((r) => r.dataset.key), S.keys());
  assert.equal(searchSaid(S, view, { t: zh }), '找到 3 个会话、2 条总结');
});

test('messages can change project order without changing the conversation the owner chose', async () => {
  const { S, run, of } = box();
  S.type('茶');
  await run(350);
  await of('names')[0].answer(names('茶', session('a', '茶', { place: { project: 'project' } })));
  S.move('last');
  await of('messages')[0].answer(said('茶', '点茶'));
  assert.deepEqual(S.rows().map((r) => r.kind), ['group', 'session', 'group', 'session']);
  assert.equal(S.enter(), 'session:a');
});

test('a later page can move a project up, even with the same names and ids on different computers', async () => {
  const s = session('same', '茶', { at: 10, place: { project: 'app' } });
  const remote = { ...s, deviceId: 'far', place: { project: 'app', device: 'Mac' }, at: 20 };
  const m = (id, at, chat) => messageRow({ id, at, text: '茶' }, chat, '茶');
  const { S, of } = await searched('茶', names('茶', s), { ...said('茶'), messages: [m('x', 15, remote)], next: 'c1' });
  const projects = () => searchView(S, { t: zh }).groups.map((g) => g.title);
  assert.deepEqual(projects(), ['app · Mac', 'app']);
  S.move('last');
  S.more();
  await of('messages')[1].answer({ ...said('茶'), messages: [m('x', 35, { ...s, at: undefined }), m('y', 40, { ...s, at: undefined })] });
  assert.deepEqual(projects(), ['app', 'app · Mac']);
  assert.equal(S.sel, 'session:far::same', 'both were there before: the end of the list');
  unfold(S);
  assert.deepEqual(S.rows().filter((r) => !['group', 'open'].includes(r.kind)).map((r) => r.key), ['session:same', 'message:same:y', 'message:same:x', 'session:far::same', 'message:far::same:x']);
  assert.equal(S.row('session:far::same').target.deviceId, 'far');
});

test('expand a single conversation with the keyboard, open a hidden hit, then fold without losing focus', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const page = openPage();
  const { $, press, type, click } = page;
  const messages = said('茶', '茶叶', '茶水', '茶杯', '茶壶');
  const app = office(page, { mode: 'app', answers: (op, p) => op === 'search' ? p.scope === 'names' ? names('茶') : messages : demoAnswers(op, p) });
  const links = [];
  app.bridge.openLink = async (url) => { links.push(url); return true; };
  press('/');
  type('茶');
  await settle(t);
  assert.equal($('searchList').querySelector('.search-head').getAttribute('aria-expanded'), 'true');
  assert.deepEqual(keysOf($), [standalone, 'session:s9']);
  press('ArrowDown');
  press('Enter');
  assert.ok($('searchList').textContent.includes('正在找这个会话里的消息'));
  const glides = [];
  const { _glideRows } = app;
  app._glideRows = function (change) { glides.push(keysOf($).length); return _glideRows.call(this, change); };
  await settle(t, 8);
  assert.deepEqual(glides, [4], 'what comes in lets the others glide, as opening it does');
  assert.equal($('searchList').querySelectorAll('.search-message').length, 4);
  assert.deepEqual(app.asked.at(-1), ['search', { q: '茶', scope: 'messages', chat: 's9' }]);
  for (let i = 0; i < 3; i++) press('ArrowDown');
  assert.deepEqual(selected($), [messages.messages[2].key]);
  press('Enter');
  await settle(t, 8);
  assert.deepEqual(links, [link]);
  assert.equal(app.asked.find(([name]) => name === 'link')[1].target.message.id, messages.messages[2].target.message.id);
  click($('searchList').querySelector('.search-session'));
  assert.deepEqual(keysOf($), [standalone, 'session:s9']);
  assert.deepEqual(selected($), ['session:s9']);
  click($('searchList').querySelector('.search-head'));
  assert.deepEqual(keysOf($), [standalone]);
  assert.equal(page.doc.activeElement, $('searchInput'));
});

test('every state in words, in both languages', async () => {
  const off = summariesNow(null, null);
  const on = { mode: '7d', state: 'idle', done: 12, left: 0 };
  // Nothing typed: what can be searched (summaries too once they are on), and the keys.
  const blank = box().S;
  const b = searchView(blank, { t: zh, summaries: off });
  assert.match(b.blank.text, /伙伴的名字、会话的标题，还有会话里说过的话/);
  assert.deepEqual(b.blank.keys.map(([k]) => k), ['↑ ↓', 'Enter', 'Esc', '/']);
  assert.match(searchView(blank, { t: zh, summaries: on }).blank.text, /总结/);
  assert.deepEqual([b.groups, b.lines], [[], []]);
  // The messages on their way: the names are there, and a quiet line.
  const w = box();
  w.S.type('ab');
  await w.run(80);
  await w.of('names')[0].answer(names('ab', session('s1', 'ab')));
  let v = searchView(w.S, { t: zh });
  assert.deepEqual([v.groups.length, lines(v)], [1, ['正在搜消息…']]);
  assert.equal(v.lines[0].tone, 'busy');
  assert.equal(searchSaid(w.S, v, { t: zh }), '', 'said once it is all in');

  const state = async (n, m) => (await searched('ab', n, m)).S;
  const one = names('ab', session('s1', 'ab'));
  const cases = [
    [await state(names('ab'), said('ab')), ['没找到「ab」'], ['Nothing found for “ab”']],
    [await state(one, said('ab')), ['消息里没找到'], ['Nothing in the messages']],
    [await state({ ...one, titles: 'loading' }, said('ab', 'ab')), ['还在读会话列表，读完会自动补上'], ['Still reading the list of conversations; more titles may turn up']],
    [await state(one, { ok: false, error: 'PERMISSION_DENIED' }), [/没有查看历史的权限.*插件详情页/], [/isn't allowed to read your history/], 'retry'],
    [await state(one, { ok: false, error: 'UNSUPPORTED' }), ['这个版本的 Cindy 还不能搜消息'], ["This version of Cindy can't search messages yet"], null],
    [await state(one, { ok: false, error: 'TIMEOUT' }), ['等太久了，没搜完'], ['The search took too long'], 'retry'],
    [await state(one, { ok: false, error: 'HOST_NOT_READY' }), ['没搜成'], ["The search didn't go through"], 'retry'],
    [await state({ ok: false, error: 'FAILED' }, { ok: false, error: 'FAILED' }), ['没搜成'], ["The search didn't go through"], 'retry'], // the same trouble twice: said once
    [await state(names('ab'), { ok: false, error: 'UNSUPPORTED' }), ['名字和标题里没找到「ab」', '这个版本的 Cindy 还不能搜消息'], ['No name or title has “ab”', "This version of Cindy can't search messages yet"]],
    [await state(one, { ...said('ab', 'ab'), offline: ['旧笔记本'] }), ['旧笔记本 没连上，没搜到它的消息'], ["旧笔记本 isn't connected, so its messages weren't searched"]],
    [await state(one, { ...said('ab', 'ab'), offline: ['旧笔记本', '客厅的 Mac'] }), ['旧笔记本、客厅的 Mac 没连上，没搜到它们的消息'], ["旧笔记本, 客厅的 Mac aren't connected, so their messages weren't searched"]],
  ];
  for (const [S, inZh, inEn, act] of cases) {
    for (const [t, lang, want] of [[zh, 'zh', inZh], [en, 'en', inEn]]) {
      const view = searchView(S, { t, lang });
      assert.equal(view.lines.length, want.length, lines(view).join(' | '));
      want.forEach((x, i) => (x instanceof RegExp ? assert.match(lines(view)[i], x) : assert.equal(lines(view)[i], x)));
      if (act !== undefined) assert.equal(view.lines[0].button && view.lines[0].button.act, act, lines(view)[0]);
    }
  }
  const short = box();
  short.S.type('a');
  await short.run(80);
  await short.of('names')[0].answer(names('a', session('s1', 'a')));
  v = searchView(short.S, { t: zh });
  assert.deepEqual(lines(v), ['再打一个字，也会搜消息']);
  // The session list read too slowly: says so, and a button searches again.
  const slow = cases[2][0];
  slow.names.titles = 'slow';
  v = searchView(slow, { t: zh });
  assert.deepEqual([lines(v), v.lines[0].button], [['会话列表还没读完，标题可能没搜全'], { act: 'again', text: '再搜一次' }]);
  // Screen readers hear what went wrong with how many were found.
  assert.equal(searchSaid(cases[5][0], searchView(cases[5][0], { t: zh }), { t: zh }), '找到 1 个会话。等太久了，没搜完');
  assert.equal(searchSaid(cases[0][0], searchView(cases[0][0], { t: zh }), { t: zh }), '没找到「ab」');
});

test('the foot: summaries off and where to turn them on; how far they are; held up, and why; the full page says what a message opens', async () => {
  const { S } = await searched('ab', names('ab', session('s1', 'ab')), said('ab', 'ab'));
  const at = (summaries, more = {}) => searchView(S, { t: zh, summaries, ...more });
  const off = at({ mode: 'off', state: 'off', done: 0, left: 0 });
  assert.deepEqual(foot(off), []);
  assert.deepEqual(foot(at(undefined)), foot(off), 'not known: as off');
  const now = local(15, 16, 20);
  const says = (o) => foot(at({ mode: '7d', done: 12, left: 3, ...o }, { now }))[0];
  assert.equal(says({ state: 'idle', left: 0 }), '都总结好了');
  assert.equal(says({ state: 'working', at: local(11, 9) }), '总结到 12 月 11 日');
  assert.equal(says({ state: 'working', at: local(14, 9) }), '总结到昨天');
  assert.equal(says({ state: 'working' }), '总结还剩 3 个会话', 'which day is not known');
  assert.equal(says({ state: 'idle', until: local(15, 16, 55), cap: [40, 'hour'] }), '总结 16:55 继续');
  assert.equal(says({ state: 'idle', until: local(16, 9, 5) }), '总结明天 09:05 继续');
  assert.equal(says({ state: 'idle' }), '总结稍后继续', 'not working now, and nobody said until when');
  assert.equal(says({ state: 'idle', done: 0, left: 0 }), '还没有总结');
  assert.equal(says({ state: null, done: 0, left: 0 }), undefined, 'on, and nothing known yet: nothing said');
  // A button to the choices, with the days in small: one block each, thirty as a bar; not when there is nothing to count.
  const view = at({ mode: '7d', state: 'working', done: 12, left: 3, days: '0001111', at: local(11, 9) }, { now });
  assert.deepEqual([view.foot[0].tone, view.foot[0].button, view.foot[0].days.map((d) => d.state).join(' ')], ['quiet', null, 'todo todo now done done done done']);
  const el = openPage().doc.createElement('div');
  const show = (v, open) => { el.innerHTML = searchFootHtml(v.foot, { t: zh, open }); return el.querySelector('button'); };
  const button = show(view);
  assert.deepEqual([button.dataset.act, button.getAttribute('aria-expanded'), button.textContent], ['summaries', 'false', '总结到 12 月 11 日']);
  assert.deepEqual(button.querySelectorAll('rect').map((r) => r.className), ['is-todo', 'is-todo', 'is-now', 'is-done', 'is-done', 'is-done', 'is-done']);
  assert.equal(show(view, true).getAttribute('aria-expanded'), 'true');
  const month = show(at({ mode: '30d', state: 'idle', done: 2, left: 9, days: '0'.repeat(20) + '1'.repeat(10) }, { now }));
  assert.deepEqual(month.querySelectorAll('rect').map((r) => [r.className, r.getAttribute('x'), r.getAttribute('width')]), [['is-todo', '0', '30'], ['is-done', '30', '15']]);
  assert.equal(show(at({ mode: '7d', state: 'idle', done: 0, left: 0, days: '1111111' }, { now })).querySelectorAll('svg').length, 0);
  const noModel = at({ mode: '30d', state: 'no-model', done: 0, left: 9 });
  assert.match(foot(noModel)[0], /快捷模型.*Cindy 的设置里选/);
  assert.deepEqual([noModel.foot[0].tone, noModel.foot[0].button.act], ['warn', 'resume']);
  assert.equal(show(noModel).textContent, '重试', 'in words, as before, with the button to try again');
  assert.equal(says({ state: 'error' }), '刚才没写成，过一会儿会再试');
  assert.equal(says({ state: 'error', until: local(15, 16, 35) }), '刚才没写成，16:35 再试');
  assert.deepEqual(foot(at({ mode: '7d', state: 'unsupported', done: 0, left: 0 })), ['这个版本的 Cindy 还不能写总结']);
  assert.deepEqual(foot(at({ mode: 'off', state: 'unsupported', done: 0, left: 0 })), ['这个版本的 Cindy 还不能写总结']);
  // The full page, with messages to click: it opens the conversation, the sidebar view goes to the message.
  const page = at({ mode: '7d', state: 'idle', done: 1, left: 0 }, { page: true });
  assert.match(foot(page)[0], /这里打开会话.*右上角.*阶段总结/);
  const { S: bare } = await searched('ab', names('ab', session('s1', 'ab')));
  assert.equal(foot(searchView(bare, { t: zh, page: true, summaries: null })).length, 0, 'no messages: not said');
  for (const lang of ['zh-CN', 'en']) for (const s of ['idle', 'working', 'no-model', 'unsupported', 'error']) for (const brief of [false, true]) for (const more of [{}, { at: NOW }, { title: 'x' }, { at: NOW, title: 'x' }, { until: NOW + MIN }, { until: NOW + MIN, cap: [2, 'day'] }, { left: 0 }, { done: 0, left: 0 }]) {
    const { text } = summariesText({ mode: '7d', state: s, done: 1, left: 1, ...more }, makeT(lang), { lang: lang.slice(0, 2), now: NOW, brief });
    assert.ok(text && !/summaries_|undefined|[{}]/.test(text), `${lang} ${s}: ${text}`);
  }
});

test('above the choices: how many conversations are done and left, a bar for each day, and what is going on, in both languages', () => {
  const now = local(15, 16, 20);
  const el = openPage().doc.createElement('div');
  const show = (o, lang = 'zh') => {
    el.innerHTML = summariesHtml(summariesNow({ mode: '7d', state: 'working', done: 27, left: 14, days: '0001111', ...o }, null), { t: lang === 'en' ? en : zh, lang, now });
    return el;
  };
  const text = (sel) => el.querySelectorAll(sel).map((x) => x.textContent);
  const line = (o, lang) => { show(o, lang); return text('.sum-line')[0]; };

  show({ at: local(11, 17), title: '给小猫起名字' });
  assert.deepEqual(text('.sum-count b, .sum-count span'), ['已总结 27 个会话', '还剩 14 个']);
  assert.deepEqual(text('.sum-days span'), ['9 日', '10 日', '11 日', '12 日', '13 日', '14 日', '今天']);
  assert.deepEqual(el.querySelectorAll('.sum-days span').map((x) => x.className), ['is-todo', 'is-todo', 'is-now', 'is-done', 'is-done', 'is-done', 'is-done']);
  const days = el.querySelector('.sum-days');
  assert.equal(days.getAttribute('role'), 'img');
  assert.equal(days.getAttribute('aria-label'), '12 月 12 日到今天：已总结；12 月 11 日：正在总结；12 月 9 日到 12 月 10 日：还没总结');
  assert.ok(/is-busy/.test(days.className));
  assert.deepEqual(text('.sum-line'), ['正在总结 12 月 11 日的「给小猫起名字」']);
  show({ at: local(11, 17), title: '给小猫起名字' }, 'en');
  assert.deepEqual(text('.sum-count b, .sum-count span'), ['27 chats summarised', '14 to go']);
  assert.deepEqual(text('.sum-days span'), ['12/9', '12/10', '12/11', '12/12', '12/13', '12/14', 'Today']);
  assert.equal(el.querySelector('.sum-days').getAttribute('aria-label'), 'Dec 12 to today: summarised; Dec 11: being summarised; Dec 9 to Dec 10: not yet');
  assert.deepEqual(text('.sum-line'), ['Summarising Dec 11: “给小猫起名字”']);

  // Everything it may be at.
  for (const [o, inZh, inEn, cls] of [
    [{ at: local(14, 8), title: '挑咖啡机' }, '正在总结昨天的「挑咖啡机」', 'Summarising yesterday: “挑咖啡机”', 'is-busy'],
    [{ at: local(15, 8) }, '正在总结今天的会话', 'Summarising today', 'is-busy'],
    [{ title: '挑咖啡机', left: 0 }, '正在总结「挑咖啡机」', 'Summarising “挑咖啡机”', 'is-busy'],
    [{}, '正在总结', 'Summarising', 'is-busy'],
    [{ state: 'idle', until: local(15, 16, 55), cap: [40, 'hour'] }, '每小时最多总结 40 次，16:55 继续', 'At most 40 an hour; resumes at 16:55', 'is-wait'],
    [{ state: 'idle', until: local(16, 9, 12), cap: [150, 'day'] }, '每天最多总结 150 次，明天 09:12 继续', 'At most 150 a day; resumes tomorrow at 09:12', 'is-wait'],
    [{ state: 'idle', until: local(17, 9, 12) }, '剩下的 12 月 17 日 09:12 继续', 'The rest resumes Dec 17 at 09:12', 'is-wait'],
    [{ state: 'idle' }, '剩下的稍后继续', 'The rest follows later', 'is-wait'],
    [{ state: 'idle', left: 0, days: '1111111' }, '都总结好了，有新内容会自动总结', 'All summarised; new messages follow by themselves', 'is-all'],
    [{ state: 'idle', done: 0, left: 0, days: '1111111' }, '这几天还没有可以总结的会话', 'Nothing to summarise in these days yet', 'is-wait'],
    [{ state: 'unsupported' }, '这个版本的 Cindy 还不能写总结', "This version of Cindy can't write summaries yet", 'is-warn'],
  ]) {
    assert.equal(line(o), inZh);
    assert.ok(el.querySelector('.sum-line').className.includes(cls), inZh);
    assert.equal(el.querySelectorAll('.sum-line button').length, 0);
    assert.equal(line(o, 'en'), inEn);
  }
  // Held up: why, and a button to try again.
  for (const state of ['no-model', 'error']) {
    assert.match(line({ state }), /重试$/);
    assert.equal(el.querySelector('.sum-line button').dataset.act, 'resume');
  }
  // Counted by one; nothing counted, no bars; three days; thirty with only the ends named.
  show({ done: 1, left: 0, state: 'idle', days: undefined }, 'en');
  assert.deepEqual([text('.sum-count b, .sum-count span'), text('.sum-days')], [['1 chat summarised'], []]);
  show({ done: 0, left: 0, state: 'idle', days: '1111111' });
  assert.deepEqual([text('.sum-count'), text('.sum-days')], [[], []]);
  show({ mode: '3d', days: '001', at: local(14, 9) });
  assert.deepEqual(text('.sum-days span'), ['13 日', '14 日', '今天']);
  show({ mode: '30d', days: '0'.repeat(17) + '1'.repeat(13), at: local(2, 9) });
  assert.equal(el.querySelectorAll('.sum-days span').length, 30);
  assert.equal(text('.sum-days span').join(''), '');
  assert.deepEqual(text('.sum-ends span'), ['11 月 16 日', '今天']);
  assert.equal(el.querySelectorAll('.sum-days .is-now').length, 1);
  // Off, or nothing known: nothing.
  for (const o of [{ mode: 'off', state: 'off' }, { state: 'odd' }]) assert.equal(show(o).children.length, 0);
});

test('odd values in how the summaries stand are left out, and a title is never markup', () => {
  const now = local(15, 16, 20);
  const base = { mode: '7d', state: 'idle', done: 2, left: 1 };
  for (const odd of [
    { days: '111' }, { days: '11111110' }, { days: '0001x11' }, { days: 1111111 }, { days: null },
    { at: 'x' }, { at: -5 }, { at: NaN }, { at: 9e15 }, { until: Infinity }, { until: 0 }, { title: 5 }, { title: '  ' },
    { cap: [40, 'hour'] }, // no word of until when
    { mode: '7d', junk: 1 },
  ]) assert.deepEqual(summariesNow({ ...base, ...odd }, '7d'), base, JSON.stringify(odd));
  for (const cap of [40, [], [0, 'hour'], [40], [40, 'week'], ['40', 'hour'], [4.5, 'day']]) assert.deepEqual(summariesNow({ ...base, until: now, cap }, '7d'), { ...base, until: now }, JSON.stringify(cap));
  assert.deepEqual(summariesNow({ ...base, left: 0, at: now, until: now, cap: [40, 'hour'] }, '7d'), { ...base, left: 0 }, 'none left: nothing to wait for');
  assert.deepEqual(summariesNow({ ...base, until: now, cap: [40, 'hour'], at: now, days: '0011111', title: ' 一\n二 ' }, '7d'), { ...base, until: now, cap: [40, 'hour'], at: now, days: '0011111', title: '一 二' });
  assert.equal(Array.from(summariesNow({ ...base, title: '长'.repeat(500) }, '7d').title).length, 80);
  assert.deepEqual(summariesDays({ mode: '7d' }, now), []);
  const d = summariesDays(summariesNow({ ...base, days: '0000011', at: local(1, 1) }, '7d'), now);
  assert.deepEqual(d.map((x) => x.state), ['todo', 'todo', 'todo', 'todo', 'todo', 'done', 'done'], 'a day outside the window is none of them');
  assert.deepEqual(d.map((x) => x.at), [9, 10, 11, 12, 13, 14, 15].map((x) => local(x)));
  const el = openPage().doc.createElement('div');
  el.innerHTML = summariesHtml(summariesNow({ ...base, state: 'working', title: '<img src=x onerror=alert(1)>"' }, '7d'), { t: zh, now });
  assert.equal(el.querySelectorAll('img').length, 0);
  assert.equal(el.querySelector('.sum-line').textContent, '正在总结「<img src=x onerror=alert(1)>"」');
});

test('a stage says from when to when it went on; in a conversation the stages stand first, then what was said; the timeline keeps them where they began', async () => {
  const now = local(15, 16, 20);
  const chat = session('x', '茶', { at: local(15, 15) });
  const stage = (id, at, until) => ({ ...searchSummaries([{ ...chat, stageTitle: '泡茶' + id, summary: '茶', anchor: { id, role: 'user', at } }], '茶')[0], ...(until === undefined ? {} : { until }) });
  const m = (id, at) => messageRow({ id, text: '茶', role: 'assistant', at }, chat, '茶');
  const cases = [
    [local(15, 13, 39), local(15, 14, 30), '今天 13:39–14:30', '13:39–14:30', 'Today 13:39–14:30'],
    [local(15, 13, 39), undefined, '今天 13:39', '13:39', 'Today 13:39'],
    [local(15, 13, 39), local(15, 13, 39) + 20000, '今天 13:39', '13:39', 'Today 13:39'],
    [local(14, 22), local(15, 1, 10), '昨天 22:00–01:10', '22:00–01:10', 'Yesterday 22:00–01:10'],
    [local(11, 17, 47), local(11, 18), '12 月 11 日 17:47–18:00', '17:47–18:00', 'Dec 11 17:47–18:00'],
    [local(11, 17, 47), local(14, 9), '12 月 11 日 – 昨天', '17:47 – 昨天', 'Dec 11 – Yesterday'],
  ];
  for (const [from, to, want, short, inEn] of cases) {
    const n = { ...names('茶', chat), summaries: [stage('s', from, to)] };
    const { S } = await searched('茶', n, said('茶'));
    unfold(S);
    const el = openPage().doc.createElement('div');
    const time = (view, t, lang) => { el.innerHTML = searchListHtml(view, { t, lang, now }); return el.querySelector('.is-summary .search-time'); };
    assert.equal(time(searchView(S, { t: zh, now }), zh, 'zh').textContent, want);
    assert.match(el.querySelector('.is-summary .search-time').title, to - from >= MIN ? /^2026-12-\d\d \d\d:\d\d – 2026-12-\d\d \d\d:\d\d$/ : /^2026-12-\d\d \d\d:\d\d$/);
    assert.equal(time(searchView(S, { t: en, lang: 'en', now }), en, 'en').textContent, inEn);
    S.timeline = true;
    assert.equal(time(searchView(S, { t: zh, now }), zh, 'zh').textContent, short);
  }
  // Two stages and what was said in them.
  const rows = [stage('a', local(15, 13), local(15, 14, 30)), stage('b', local(15, 9), local(15, 10))];
  const { S } = await searched('茶', { ...names('茶', chat), summaries: rows }, { ...said('茶'), messages: [m('b1', local(15, 9, 30)), m('a2', local(15, 14, 30)), m('between', local(15, 11)), m('a1', local(15, 13, 5))] });
  unfold(S);
  assert.deepEqual(S.keys().slice(2, -1), ['summary:x:a', 'summary:x:b', 'message:x:a2', 'message:x:a1', 'message:x:between', 'message:x:b1']);
  // Read before the stage ended, the list of conversations does not make it older than that.
  const { S: late } = await searched('茶', { ...names('茶', { ...chat, at: local(15, 13, 30) }), summaries: [{ ...rows[0], sessionAt: local(15, 13, 30) }] }, { ...said('茶'), messages: [] });
  assert.equal(late.row('session:x').at, local(15, 14, 30));
  // Days and order of the timeline: by the start, also of one that went on past midnight.
  S.timeline = true;
  S.names.summaries = [stage('long', local(14, 8), local(15, 12)), stage('late', local(14, 9), local(14, 9, 30)), stage('today', local(15, 8), local(15, 9))];
  assert.deepEqual(S.groups().map((g) => [g.at, g.rows.map((r) => r.target.message.id)]), [[local(15), ['today']], [local(14), ['late', 'long']]]);
  // An end that is none is left out.
  for (const until of ['x', 0, local(15, 12), null]) assert.equal(cleanAnswer('names', { ok: true, summaries: [stage('s', local(15, 13), until)] }).summaries[0].until, undefined);
});

test('in a conversation a line says where its messages are no longer summarised: still to come, or before the days picked', async () => {
  const now = local(15, 16, 20);
  const chat = session('x', '茶', { at: local(15, 15) }), other = session('y', '茶话', { at: local(12, 9) });
  const m = (id, at, of = chat) => messageRow({ id, text: '茶', role: 'assistant', at }, of, '茶');
  const stage = searchSummaries([{ ...chat, stageTitle: '泡茶', summary: '茶', anchor: { id: 's', role: 'user', at: local(15, 13) } }], '茶');
  const messages = [m('new', local(15, 14)), m('s1', local(11, 9)), m('s2', local(10, 9)), m('o1', local(2, 9)), m('o2', local(1, 9)),
    m('y1', local(12, 9), other), m('y2', local(3, 9), other)];
  const missing = { x: [[local(5), local(11, 12)], [0, local(4)]], y: [[0, local(12, 12)]] };
  const { S } = await searched('茶', { ...names('茶', chat, other), summaries: stage }, { ...said('茶'), messages, missing });
  unfold(S);
  const sum = { mode: '7d', state: 'working', done: 1, left: 2 };
  const el = openPage().doc.createElement('div');
  const show = (summaries, t = zh, lang = 'zh') => {
    el.innerHTML = searchListHtml(searchView(S, { t, lang, summaries, now }), { t, lang, now });
    return el.querySelectorAll('.search-edge').map((x) => x.textContent);
  };
  assert.deepEqual(show(sum), ['更早的还没总结，正在往前补', '更早的不在最近 7 天内，没有总结', '这些还没总结，正在往前补', '更早的不在最近 7 天内，没有总结']);
  // Not a row: no key, not counted, and it stands right above the first such message.
  const order = el.querySelectorAll('[data-key], .search-edge').map((x) => x.dataset.key || '—');
  assert.deepEqual(order.slice(order.indexOf('session:x') + 1, order.indexOf('session:x') + 9), ['summary:x:s', 'message:x:new', '—', 'message:x:s1', 'message:x:s2', '—', 'message:x:o1', 'message:x:o2']);
  assert.ok(el.querySelectorAll('.search-edge').every((x) => x.getAttribute('role') === 'presentation' && !x.id));
  assert.deepEqual(el.querySelectorAll('[role="treeitem"]').map((x) => x.id), S.keys().map((_, i) => `searchRow${i}`));
  // When it goes on, as far as that is known; the days picked.
  assert.equal(show({ ...sum, state: 'idle', until: local(15, 16, 55) })[0], '更早的还没总结，16:55 继续');
  assert.equal(show({ ...sum, state: 'idle' })[0], '更早的还没总结');
  assert.deepEqual(show({ ...sum, mode: '3d' }), ['更早的不在最近 3 天内，没有总结'], 'all of the other one is from before them');
  assert.deepEqual(show(sum, en, 'en').slice(0, 3), ['Older ones are not summarised yet; working back to them', 'Older ones are outside the last 7 days, so not summarised', 'These are not summarised yet; working back to them']);
  assert.deepEqual(show({ mode: 'off', state: 'off', done: 0, left: 0 }), [], 'off: nobody expects any');
  assert.deepEqual(show(null), []);
  // Only old ones: nothing is missing there, so no line above them.
  const { S: old } = await searched('茶', names('茶', chat), { ...said('茶'), messages: [m('o1', local(2, 9)), m('o2', local(1, 9))], missing });
  unfold(old);
  el.innerHTML = searchListHtml(searchView(old, { t: zh, summaries: sum, now }), { t: zh, lang: 'zh', now });
  assert.equal(el.querySelectorAll('.search-edge').length, 0);
  // Of another computer nothing is known, whatever its ids are.
  const { S: far } = await searched('茶', names('茶', chat), { ...said('茶'), messages: messages.slice(0, 3).map((r) => ({ ...r, target: { ...r.target, deviceId: 'far' } })), missing });
  unfold(far);
  el.innerHTML = searchListHtml(searchView(far, { t: zh, summaries: sum, now }), { t: zh, lang: 'zh', now });
  assert.equal(el.querySelectorAll('.search-edge').length, 0);
  // Anything odd in it is nothing.
  for (const odd of [null, 5, 'x', [], { x: 5 }, { x: ['a', [1], [2, 1], ['1', 2], [1, NaN], null] }]) {
    for (const scope of ['names', 'messages']) assert.deepEqual([...cleanAnswer(scope, { ok: true, missing: odd }).missing.values()].flat(), []);
  }
});

test('the line follows the summaries while the search is open: what is missing is asked for anew with the names', async () => {
  const now = local(15, 16, 20);
  const chat = session('x', '茶', { at: local(15, 15) });
  const m = (id, at, of = chat) => messageRow({ id, text: '茶', role: 'assistant', at }, of, '茶');
  const stage = searchSummaries([{ ...chat, stageTitle: '泡茶', summary: '茶', anchor: { id: 's', role: 'user', at: local(15, 13) } }], '茶');
  const found = { ...names('茶', chat), summaries: stage };
  const b = await searched('茶', found, { ...said('茶'), messages: [m('a', local(12, 9)), m('b', local(10, 9)), { ...m('c', local(10, 9)), key: 'far', target: { kind: 'session', sessionId: 'z', deviceId: 'far' } }], missing: { x: [[0, local(12, 12)]] } });
  unfold(b.S);
  const above = () => searchView(b.S, { t: zh, now, summaries: { mode: '7d', state: 'working', done: 1, left: 1 } }).groups.flatMap((g) => g.rows).filter((r) => r.edge).map((r) => r.key);
  assert.deepEqual(above(), ['message:x:a']);
  // Another stage was written: the names are asked again, with the conversations of this computer in the list.
  b.S.refreshNames();
  assert.deepEqual(b.asked.at(-1).o.chats, ['x']);
  await b.asked.at(-1).answer({ ...found, missing: { x: [[0, local(11)]] } });
  assert.deepEqual(above(), ['message:x:b'], 'further down');
  // All of it is: not a word about it any more.
  b.S.refreshNames();
  await b.asked.at(-1).answer(found);
  assert.deepEqual(above(), []);
});

test('the end of the timeline says down to which day it is summarised, while some of the days shown are not', async () => {
  const now = local(15, 16, 20);
  const b = box();
  b.S.filter(true, 7);
  await b.asked[0].answer({ ...names(''), summaries: searchSummaries([{ ...session('x', '茶'), summary: '茶', anchor: { id: '1', role: 'user', at: local(15, 9) } }], '', 10, { browse: true, timeline: true }) });
  const says = (days, more = {}, t = zh, lang = 'zh') => searchView(b.S, { t, lang, now, summaries: { mode: '7d', state: 'working', done: 1, left: 2, days, ...more } }).lines.filter((l) => l.id === 'unsummed').map((l) => l.text);
  assert.deepEqual(says('0001111'), ['目前总结到 12 月 11 日，更早的还没总结']);
  assert.deepEqual(says('0001111', {}, en, 'en'), ['Summarised back to Dec 11 so far; nothing older yet']);
  assert.deepEqual(says('1111101'), ['目前总结到昨天，更早的还没总结']);
  assert.deepEqual(says('1111110'), [], 'only what was said today is still to come');
  assert.deepEqual(says('1111111'), []);
  assert.deepEqual(says(undefined), []);
  b.S.range = 3;
  assert.deepEqual(says('0001111'), [], 'none of the days shown');
  assert.deepEqual(says('0000011'), ['目前总结到 12 月 13 日，更早的还没总结']);
  b.S.range = 0;
  assert.deepEqual(says('0111111'), ['目前总结到 12 月 9 日，更早的还没总结']);
  b.S.names.nextNames = 'more';
  assert.deepEqual(says('0001111'), [], 'not the end yet');
  b.S.names.nextNames = null;
  b.S.timeline = false;
  assert.deepEqual(says('0001111'), [], 'a list of projects has the line in each conversation');
});

test('a row as HTML: title and words escaped and marked, who wrote it, when, where; archived ones say so; nothing from outside is ever markup', async () => {
  const { doc } = openPage();
  const evil = '<img src=x onerror=alert(1)><b>茶</b>"\'&amp;';
  const place = { project: '<i>proj</i>', device: '"><script>alert(2)</script>', buddy: "阿<杏>' onclick='x" };
  const ses = { id: 'x"><img src=y>', title: evil, at: NOW - 3 * 86400000, place };
  const q = '茶';
  const n = { ok: true, q, titles: 'ok', buddies: searchBuddies([{ id: 'b"1', name: `茶${evil}`, description: evil, deviceName: evil }], q), sessions: searchSessions([ses], q), summaries: searchSummaries([{ ...ses, summary: `总结 ${evil}`, keywords: [] }], q) };
  n.sessions[0].target.archived = true;
  const m = said(q);
  m.messages = [
    messageRow({ id: '"m1', role: 'assistant', at: NOW - 2 * MIN, text: `回 ${evil}` }, ses, q),
    messageRow({ id: 'm2', role: 'user', at: NOW - 60 * MIN, text: '喝茶' }, session('s2', ''), q),
    messageRow({ id: 'm3', role: 'assistant', at: undefined, text: '茶' }, session('s3', '茶话会', { place: { project: 'office' } }), q),
  ];
  const { S } = await searched(q, n, m);
  unfold(S);
  S.mark('session:x"><img src=y>', { state: 'error', code: evil });
  const html = searchListHtml(searchView(S, { t: zh }), { t: zh, lang: 'zh', now: NOW, portrait: () => true });
  const list = doc.createElement('div');
  list.innerHTML = html;
  // Only what the panel itself draws: no element, and no attribute, made of what came from outside.
  const tags = new Set(list.querySelectorAll('*').map((e) => e.tagName));
  assert.deepEqual([...tags].filter((x) => !['DIV', 'SPAN', 'MARK', 'SVG', 'PATH', 'CIRCLE', 'CANVAS'].includes(x)), []);
  for (const e of list.querySelectorAll('*')) for (const k of e.attrs.keys()) assert.ok(/^(class|role|id|data-key|data-portrait|aria-[a-z]+|title|viewbox|d|cx|cy|r)$/.test(k), `attribute ${k}`);
  const rows = list.querySelectorAll('[role="treeitem"]');
  assert.equal(rows.length, 15);
  assert.deepEqual(rows.map((r) => r.id), rows.map((_, i) => `searchRow${i}`));
  assert.deepEqual(rows.map((r) => r.dataset.key), S.keys(), 'the keys come back as they were');
  const byKey = (key) => rows.find((r) => r.dataset.key === key);
  const head = byKey('session:' + ses.id);
  assert.ok(head.querySelector('.search-title').textContent.includes('<img src=x onerror=alert(1)><b>茶</b>'), 'shown as it is written');
  assert.equal(head.querySelector('.search-title mark').textContent, '茶');
  assert.equal(byKey('buddy:b"1').querySelector('canvas').dataset.portrait, 'b"1', 'a buddy by their portrait');
  assert.ok(list.querySelectorAll('.search-name').some((el) => el.textContent === place.project + ' · ' + place.device));
  assert.equal(head.querySelector('.search-place').textContent, '已归档');
  assert.equal(head.querySelector('.search-time').textContent, new Date(NOW - 2 * MIN).toTimeString().slice(0, 5), 'even when the message is newer than the session list');
  assert.match(head.querySelector('.search-time').title, /^\d{4}-\d\d-\d\d \d\d:\d\d$/);
  assert.ok(head.querySelector('.search-note').textContent.includes(evil), 'an odd error code too');
  const reply = byKey(m.messages[0].key);
  assert.ok(reply.querySelector('.search-text').textContent.startsWith("阿<杏>' onclick='x：回 <img"), 'the buddy by name');
  assert.equal(reply.getAttribute('aria-describedby'), head.querySelector('.search-title').id);
  assert.ok(byKey('message:s2:m2').querySelector('.search-text').textContent.startsWith('你：'));
  assert.equal(byKey('session:s2').querySelector('.search-title').textContent, '未命名任务', 'no title');
  assert.ok(byKey('message:s3:m3').querySelector('.search-text').textContent.startsWith('回复：'));
  assert.equal(byKey('message:s3:m3').querySelector('.search-time'), null, 'no time known');
  assert.equal(list.querySelectorAll('[aria-level="1"]').length, 4);
  assert.equal(head.getAttribute('aria-expanded'), 'true');
  const lineHtml = searchLinesHtml([{ id: 'none', text: evil, tone: 'none', button: { act: 'retry', text: '重试' } }]);
  list.innerHTML = lineHtml;
  assert.equal(list.querySelector('img'), null);
  assert.equal(list.querySelector('span').textContent, evil);
  assert.equal(partsHtml([{ t: '<a>' }, { t: '茶"', hit: true }]), '&lt;a&gt;<mark>茶&quot;</mark>');
  assert.match(searchBlankHtml({ text: '<x>', keys: [['/', '<y>']] }), /^<p class="search-hint">&lt;x&gt;<\/p>.*<kbd>\/<\/kbd>&lt;y&gt;/);
});

test('what matched is always among the first lines of a row: a long lead-in is cut at its start, by the width of its letters', async () => {
  const { doc } = openPage();
  const shown = async (text, q) => {
    const { S } = await searched(q, names(q), said(q, text));
    unfold(S);
    const el = doc.createElement('div');
    el.innerHTML = searchListHtml(searchView(S, { t: zh }), { t: zh, lang: 'zh', now: NOW });
    const all = el.querySelector('.search-text').textContent.replace('回复：', '');
    return { all, before: all.slice(0, all.indexOf(q)), text: el.querySelector('mark').textContent };
  };
  const cn = await shown(`${'前面说了很多话'.repeat(20)}这里`, '这里');
  assert.equal(cn.text, '这里');
  assert.ok(cn.before.startsWith('…') && Array.from(cn.before).length === 41, `${cn.before.length}: forty Chinese characters before it`);
  const latin = await shown(`${'words before it '.repeat(20)}here`, 'here');
  assert.equal(latin.before.length, 81, 'or eighty letters');
  assert.deepEqual((await shown('😀'.repeat(60) + '这里', '这里')).before, `…${'😀'.repeat(40)}`, 'never half a character');
  assert.equal((await shown('就在这里，后面还有', '这里')).all, '就在这里，后面还有', 'a short one is left as it is');
});

test('an answer is checked: rows without a key or a target, doubles and odd fields are left out', () => {
  const good = searchSessions([session('s1', 'ab')], 'ab')[0];
  const a = cleanAnswer('names', { ok: true, buddies: 'x', sessions: [good, good, null, { key: 'k' }, { target: good.target }, { ...good, key: 'odd', at: 'x', title: [{ t: 5 }, null, { t: 'ok', hit: 'yes' }], place: 7, text: 'x' }], titles: 'whatever' });
  assert.deepEqual(a.sessions.map((r) => r.key), ['session:s1', 'odd']);
  assert.deepEqual(a.sessions[1], { kind: 'session', key: 'odd', title: [{ t: 'ok' }], text: [], place: { project: '', device: '', buddy: '' }, target: good.target });
  assert.deepEqual([a.buddies, a.summaries, a.titles], [[], [], 'ok']);
  const m = cleanAnswer('messages', { ok: true, messages: [{ ...good, role: 'system' }], next: 7, offline: ['a', 'a', '', 3, ' b '] });
  assert.deepEqual([m.messages[0].role, m.messages[0].kind, m.next, m.offline], ['assistant', 'message', null, ['a', 'b']]);
  for (const bad of [null, undefined, 'x', [], {}, { ok: 'yes' }]) assert.deepEqual(cleanAnswer('names', bad), { ok: false, error: 'FAILED' });
  assert.equal(cleanAnswer('messages', { ok: false, error: 'TIMEOUT' }).error, 'TIMEOUT');
});

// ── Keys ──────────────────────────────────────────────────────────────────────────────────────

test('keys: / opens it outside a text field, Cmd+K and Ctrl+K anywhere; in the box the arrows, Home, End, Enter and Esc are its own, but not while a Chinese word is being typed', () => {
  const at = (tagName, type) => ({ tagName, type });
  const press = (key, more = {}) => ({ key, target: at('BODY'), ...more });
  assert.ok(opensSearch(press('/')));
  assert.ok(opensSearch(press('/', { target: at('CANVAS') })));
  assert.ok(opensSearch(press('/', { target: at('INPUT', 'checkbox') })));
  for (const el of [at('INPUT', 'text'), at('INPUT', ''), at('INPUT', 'search'), at('TEXTAREA'), at('SELECT'), { tagName: 'DIV', isContentEditable: true }]) assert.ok(!opensSearch(press('/', { target: el })), el.tagName);
  assert.ok(opensSearch(press('k', { metaKey: true })));
  assert.ok(opensSearch(press('K', { ctrlKey: true, target: at('TEXTAREA') })));
  for (const no of [press('k'), press('k', { metaKey: true, shiftKey: true }), press('k', { metaKey: true, altKey: true }), press('/', { metaKey: true }), press('/', { altKey: true }), press('/', { isComposing: true }), press('/', { keyCode: 229 }), press('/', { defaultPrevented: true }), press('?')]) assert.ok(!opensSearch(no), JSON.stringify(no));
  assert.deepEqual(['ArrowDown', 'ArrowUp', 'Home', 'End', 'Enter', 'Escape', 'a', 'Tab', 'ArrowLeft'].map((key) => searchKey({ key })), ['next', 'prev', 'first', 'last', 'open', 'close', null, null, null]);
  for (const key of ['ArrowDown', 'Enter', 'Escape', 'Home']) assert.equal(searchKey({ key, isComposing: true }), null, `${key}: the input method's`);
  assert.equal(searchKey({ key: 'Enter', keyCode: 229 }), null);
  assert.equal(searchKey({ key: 'ArrowDown', shiftKey: true }), null, 'selecting text');
  assert.deepEqual([searchKeyName('MacIntel'), searchKeyName('Win32'), searchKeyName('')], ['⌘K', 'Ctrl+K', 'Ctrl+K']);
  const keys = ['a', 'b', 'c'];
  assert.deepEqual(['next', 'prev', 'first', 'last'].map((h) => moveTo(keys, 'b', h)), ['c', 'a', 'a', 'c']);
  assert.deepEqual([moveTo(keys, 'c', 'next'), moveTo(keys, 'a', 'prev'), moveTo(keys, null, 'next'), moveTo(keys, 'gone', 'prev'), moveTo([], 'a', 'next')], ['c', 'a', 'a', 'c', null]);
});

// ── Opening a row ─────────────────────────────────────────────────────────────────────────────

const message = messageRow({ id: 'm1', role: 'user', at: NOW, text: '茶' }, session('s1', '茶', { deviceId: 'dev2', place: { device: '工作室 Mac' } }), '茶');
const link = 'cindy://session/s1?message=c1&device=dev2';

/** A bridge that answers `link` and `open` as told; with openLink, the title-bar view's. */
function bridge({ open = { ok: true }, url = { ok: true, url: link, message: true }, openLink }) {
  const calls = [];
  const b = {
    calls,
    request: async (type, payload) => {
      calls.push([type, payload.target]);
      const a = type === 'link' ? url : open;
      if (a instanceof Error) throw a;
      return a;
    },
  };
  if (openLink !== undefined) b.openLink = async (u) => { calls.push(['openLink', u]); if (openLink instanceof Error) throw openLink; return openLink; };
  return b;
}

test('a message in the sidebar view: its link, followed; whole target passed on; when either fails, its conversation', async () => {
  let b = bridge({ openLink: true });
  assert.deepEqual(await openRow(message, b), { state: 'done' });
  assert.deepEqual(b.calls, [['link', message.target], ['openLink', link]]);
  assert.deepEqual(message.target, { kind: 'session', sessionId: 's1', deviceId: 'dev2', message: { id: 'm1', at: NOW, role: 'user' } });
  // Whatever says the link was not followed, and whatever does not give one: the conversation, and it says only that.
  for (const how of [{ openLink: false }, { openLink: { isError: true } }, { openLink: new Error('no') }, { openLink: true, url: { ok: false, error: 'FAILED' } }, { openLink: true, url: new Error('gone') }, { openLink: true, url: { ok: true, url: 'https://example.com/' } }, { openLink: true, url: { ok: true, url: 'javascript:alert(1)' } }]) {
    b = bridge(how);
    assert.deepEqual(await openRow(message, b), { state: 'session' }, JSON.stringify(how));
    assert.deepEqual(b.calls.at(-1), ['open', message.target]);
    assert.ok(!b.calls.some((c) => c[0] === 'openLink' && !String(c[1]).startsWith('cindy://session/')), 'only Cindy\'s own links');
  }
  // Followed all the same when it answers nothing; a link without the message opens the conversation only.
  assert.deepEqual(await openRow(message, bridge({ openLink: {} })), { state: 'done' });
  for (const url of [{ ok: true, url: link, message: false }, { ok: true, url: 'cindy://session/s1?device=dev2' }]) assert.deepEqual(await openRow(message, bridge({ openLink: true, url })), { state: 'session' });
});

test('in the full page, and any other row anywhere: the office\'s own open, with the row\'s target; what went wrong in the office\'s words', async () => {
  let b = bridge({});
  assert.deepEqual(await openRow(message, b), { state: 'done' });
  assert.deepEqual(b.calls, [['open', message.target]], 'no link is asked for');
  const rows = [searchBuddies([{ id: 'b1', name: '茶' }], '茶')[0], searchSessions([session('s1', '茶')], '茶')[0], searchSummaries([{ ...session('s2', '茶'), summary: '茶', keywords: [] }], '茶')[0]];
  for (const row of rows) {
    b = bridge({ openLink: true });
    assert.deepEqual(await openRow(row, b), { state: 'done' });
    assert.deepEqual(b.calls, [['open', row.target]], row.kind);
  }
  assert.deepEqual(await openRow(message, bridge({ open: { ok: false, error: 'ARCHIVED' } })), { state: 'error', code: 'ARCHIVED' });
  assert.deepEqual(await openRow(message, bridge({ open: new Error('gone') })), { state: 'error', code: 'gone' });
  assert.equal(openErrorText('ARCHIVED', message, zh), zh('openArchived'));
  assert.equal(openErrorText('PERMISSION_DENIED', message, zh), zh('permissionDenied'));
  assert.equal(openErrorText('UNSUPPORTED_CAPABILITY', message, zh), zh('unsupported'));
  assert.equal(openErrorText('REMOTE_DEVICE_OFFLINE', message, zh), '没能打开：工作室 Mac · 离线');
  assert.equal(openErrorText('REMOTE_UNAVAILABLE', { place: {} }, en), 'Could not open: Offline');
  assert.equal(openErrorText('TARGET_UNAVAILABLE', message, zh), '这个会话现在打不开，可能已经删掉了。');
  assert.equal(openErrorText('TIMEOUT', message, zh), '没能打开：等太久了');
  assert.equal(openErrorText('HOST_NOT_READY', message, zh), '没能打开：HOST_NOT_READY', 'as the office says it now');
});

// ── In the page ───────────────────────────────────────────────────────────────────────────────

/** The office on demo data, its menu and its search bound to the page's real markup (`whole`: everything, as the page itself does it). */
function office(page, { mode = 'standalone', answers = null, whole = false } = {}) {
  const app = new App({ mode });
  app.canvas = page.$('office');
  app.renderer = stubRenderer();
  app.theme = THEMES.light;
  app.kvFetch = null;
  app._savePrefs = async (...keys) => { app.savedKeys = (app.savedKeys || []).concat([keys]); };
  app.prefs.demo = true;
  if (answers) {
    app.prefs.demo = false;
    app.asked = [];
    app.bridge = { request: async (type, payload) => { app.asked.push([type, payload]); return answers(type, payload); }, _hello() {}, stop() {} };
  }
  if (whole) app._bindUi();
  else {
    app._bindMenu();
    app._bindSearch();
    app._bindGallery();
    app._bindTips();
  }
  const snap = demoSnapshot(5000, Date.now());
  if (answers) app.liveSnapshot = snap;
  app.demoStart = Date.now() - 5000;
  app._ingest(answers ? snap : app._demoNow(Date.now()));
  app._renderChrome();
  return app;
}
const demoAnswers = (type, p) => (type === 'search' ? demoSearch(p.q, p.scope, 'zh', { cursor: p.cursor, age: 5000, chat: p.chat }) : type === 'link' ? { ok: true, url: link, message: true } : { ok: true });
const settle = async (t, ms = 400) => { for (let i = 0; i < 8; i++) { t.mock.timers.tick(ms / 8); await tick(); } };
const keysOf = ($) => $('searchList').querySelectorAll('[role="treeitem"]').map((r) => r.dataset.key);
const selected = ($) => $('searchList').querySelectorAll('[aria-selected="true"]').map((r) => r.dataset.key);

test('the page: opened with its button or /, the office behind inert, focus in the box; typed into, moved through, closed, focus back where it was', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const page = openPage();
  const { $, click, press, type, doc } = page;
  const app = office(page);
  click($('searchToggle'));
  assert.equal($('searchLayer').hidden, false);
  assert.equal($('app').inert, true);
  assert.equal(doc.activeElement, $('searchInput'));
  assert.equal($('searchInput').getAttribute('placeholder'), zh('search_box'));
  assert.equal($('searchBlank').hidden, true);
  assert.equal($('searchInput').getAttribute('aria-expanded'), 'false');
  type('设计');
  await settle(t, 80);
  assert.equal($('searchBlank').hidden, true);
  assert.equal(keysOf($).length, 4);
  assert.ok($('searchLines').textContent.includes('正在搜消息…'));
  await settle(t);
  assert.deepEqual(selected($), ['buddies']);
  assert.equal($('searchInput').getAttribute('aria-activedescendant'), 'searchRow0');
  assert.equal($('searchInput').getAttribute('aria-expanded'), 'true');
  assert.equal($('searchLive').textContent, '找到 1 个伙伴、1 个会话');
  assert.ok(app.renderer.portraits.includes('companion:demo-buddy-apricot'));
  press('End');
  assert.deepEqual(selected($), ['session:demo-t11']);
  press('Enter');
  await tick();
  press('ArrowDown');
  assert.deepEqual(selected($), ['message:demo-t11:demo-m5']);
  assert.equal($('searchInput').getAttribute('aria-activedescendant'), 'searchRow4');
  assert.equal(doc.scrolled.at(-1).dataset.key, 'message:demo-t11:demo-m5');
  press('Home');
  assert.deepEqual(selected($), ['buddies']);
  press('End');
  assert.equal($('searchInput').value, '设计');
  // In the demo nothing opens: the row says so, as the side panel does.
  press('Enter');
  await tick();
  assert.equal($('searchList').querySelector('.search-note').textContent, zh('demoNoOpen'));
  assert.equal($('searchLayer').hidden, false);
  press('Escape');
  assert.equal($('searchLayer').hidden, true);
  assert.equal($('app').inert, false);
  assert.equal(doc.activeElement, $('searchToggle'));
  // From the office itself with /, and back to it; the last search is there, selected, and looked for again.
  $('office').focus();
  press('/');
  assert.equal($('searchLayer').hidden, false);
  assert.equal($('searchInput').value, '设计');
  assert.deepEqual($('searchInput').selected, [0, 2]);
  assert.equal($('searchList').querySelector('.search-note'), null, 'the note went with the closing');
  type('茶');
  assert.equal($('searchInput').value, '茶', 'typing replaces it');
  await settle(t);
  unfold(app.search);
  assert.ok(keysOf($).includes('session:demo-p1'));
  assert.equal(keysOf($).at(-1), MORE_ROW);
  const shown = keysOf($).length;
  click($('searchList').querySelector(`[data-key="${MORE_ROW}"]`));
  await settle(t);
  assert.ok(keysOf($).length > shown, 'more messages');
  assert.equal(doc.activeElement, $('searchInput'), 'a click leaves the focus in the box');
  // A click beside the window closes it; one in it does not, nor does letting go beside it after
  // selecting what was typed.
  click($('searchBody'));
  assert.equal($('searchLayer').hidden, false);
  page.fire($('searchInput'), 'pointerdown');
  page.fire($('searchLayer'), 'click', { detail: 1 });
  assert.equal($('searchLayer').hidden, false);
  click($('searchLayer'));
  assert.equal($('searchLayer').hidden, true);
  assert.equal(doc.activeElement, $('office'));
  press('k', { ctrl: true });
  assert.equal($('searchLayer').hidden, false);
  click($('searchClose'));
  assert.equal($('searchLayer').hidden, true);
});

test('the page: a Chinese word counts once it is done; another window open keeps its keys; Tab goes round inside', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const page = openPage();
  const { $, press, fire, put, doc } = page;
  const app = office(page);
  press('/');
  put($('searchInput'), "she'ji", { isComposing: true });
  await settle(t);
  assert.equal(app.search.q, '', 'still being put together');
  press('Enter', { isComposing: true });
  press('Escape', { isComposing: true });
  assert.equal($('searchLayer').hidden, false, 'its Enter and Esc are the input method\'s');
  $('searchInput').value = '设计';
  fire($('searchInput'), 'compositionend');
  assert.equal(app.search.q, '设计');
  const stops = [];
  for (let i = 0; i < 12; i++) {
    // The browser's own Tab, where the window leaves it to it: the next control.
    const all = $('searchDialog').querySelectorAll('button, input').filter((e) => e.shows);
    if (!press('Tab').defaultPrevented) all[all.indexOf(doc.activeElement) + 1].focus();
    stops.push(doc.activeElement.id || doc.activeElement.dataset.act);
  }
  assert.ok(stops.includes('searchInput') && stops.includes('searchClose') && stops.includes('searchSummaries'), stops.join());
  assert.ok(stops.every((id) => ['searchInput', 'searchClose', 'searchSummaries', 'searchClear', 'searchByTime', 'searchByProject', 'searchRange', 'searchFold'].includes(id)), stops.join());
  $('searchInput').focus();
  press('Escape');
  app._openGallery();
  press('/');
  press('k', { meta: true });
  assert.equal($('searchLayer').hidden, true, 'the look library keeps its keys');
});

test('the sidebar view goes through results with the window open and marks each; the full page closes it once the conversation is open, and has it all again next time', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  for (const mode of ['app', 'plugin']) {
    const page = openPage();
    const { $, click, press, type } = page;
    const app = office(page, { mode, answers: demoAnswers });
    const links = [];
    if (mode === 'app') app.bridge.openLink = async (url) => { links.push(url); return true; };
    press('/');
    type('设计');
    await settle(t);
    assert.deepEqual(app.asked.filter((a) => a[0] === 'search').map((a) => a[1]), [{ q: '', scope: 'names', days: 7 }, { q: '设计', scope: 'names' }, { q: '设计', scope: 'messages' }]);
    unfold(app.search);
    const note = mode === 'plugin';
    assert.equal($('searchFoot').textContent.includes('这里打开会话'), note, `${mode}: what a message opens`);
    press('End');
    press('ArrowUp');
    press('Enter');
    await settle(t, 8);
    const asked = app.asked.map((a) => a[0]).filter((x) => x !== 'search' && x !== 'sound');
    if (mode === 'app') {
      assert.deepEqual(asked, ['link']);
      assert.deepEqual(links, [link]);
      assert.equal($('searchLayer').hidden, false, 'still open for the next one');
      click($('searchList').querySelector('[data-key="open:session:demo-t11"]'));
      await settle(t, 8);
      assert.equal($('searchList').querySelectorAll('.search-note').length, 2);
      assert.deepEqual([...new Set($('searchList').querySelectorAll('.search-note').map((n) => n.textContent))], ['已打开']);
      assert.equal($('searchLive').textContent, '已打开');
      // One that does not open says why in its row; the ones opened stay marked.
      app.bridge.request = async () => ({ ok: false, error: 'ARCHIVED' });
      click($('searchList').querySelector('[data-key^="buddy:"]'));
      await settle(t, 8);
      assert.deepEqual($('searchList').querySelectorAll('.search-note').map((n) => n.className), ['search-note is-error', 'search-note is-done', 'search-note is-done']);
      assert.equal($('searchLive').textContent, zh('openArchived'));
    } else {
      assert.deepEqual(asked, ['open']);
      assert.deepEqual(app.asked.at(-1)[1].target.message.role, 'assistant');
      assert.equal($('searchLayer').hidden, true, 'the conversation takes the office\'s place');
      press('/');
      await settle(t);
      assert.equal($('searchInput').value, '设计');
      assert.match($('searchLive').textContent, /^找到 /, 'said again to screen readers');
      assert.equal($('searchList').querySelector('.search-session').getAttribute('aria-expanded'), 'false', 'a new visit starts with sessions collapsed');
      unfold(app.search);
      assert.equal($('searchList').querySelector('[data-key^="message:"] .search-note').textContent, '已打开');
    }
  }
});

test('two AI stages of a single chat open their own requests and disappear when another view turns summaries off', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const page = openPage();
  const { $, click, press, type } = page;
  const chat = session('c', '设计周报');
  const stages = ['封面插图', '表格排版'].map((summary, i) => ({
    ...chat, summary, anchor: { id: 'u' + i, role: 'user', at: NOW - (10 - i) * MIN },
  }));
  const app = office(page, { mode: 'app', answers: (op, args) => {
    if (op === 'link') return { ok: true, url: 'cindy://session/c?message=' + args.target.message.id, message: true };
    return args.scope === 'names' ? { ...names(args.q, chat), summaries: searchSummaries(stages, args.q) } : said(args.q);
  } });
  const snapshot = (mode, summaryRevision) => ({ ...demoSnapshot(5000, NOW), summaries: { mode, state: 'idle' }, summaryRevision });
  app._onLive(snapshot('7d', 1));
  const links = [];
  app.bridge.openLink = async (url) => { links.push(url); return true; };
  press('/');
  type('周报');
  await settle(t);
  assert.equal($('searchList').querySelector('.search-stage-count').textContent, '2 段');
  click($('searchList').querySelector('.search-session'));
  assert.deepEqual($('searchList').querySelectorAll('.search-bodytext').map((x) => x.textContent), ['表格排版', '封面插图']);
  for (const id of ['u1', 'u0']) {
    click($('searchList').querySelector('[data-key="summary:c:' + id + '"]'));
    await settle(t, 8);
  }
  assert.deepEqual(links, ['cindy://session/c?message=u1', 'cindy://session/c?message=u0']);
  app._onLive(snapshot('off', 2));
  await settle(t);
  assert.equal($('searchList').querySelector('.search-summary'), null);
  assert.equal($('searchInput').value, '周报');
  assert.equal(app.asked.filter(([op, a]) => op === 'search' && a.scope === 'messages' && !a.chat).length, 1);
});

test('the page asks for the names again, with the conversations it shows messages of, when a summary was written or a conversation is through', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const page = openPage();
  const app = office(page, { mode: 'app', answers: (op, args) => (args.scope === 'names' ? names(args.q, session('s9', '闲聊')) : said(args.q, '周报写好了')) });
  const snapshot = (summaryRevision, left) => ({ ...demoSnapshot(5000, NOW), summaries: { mode: '7d', state: 'working', done: 1, left }, summaryRevision });
  app._onLive(snapshot(1, 2));
  page.press('/');
  page.type('周报');
  await settle(t);
  const asks = () => app.asked.filter(([op, a]) => op === 'search' && a.scope === 'names').map(([, a]) => a.chats);
  const was = asks().length;
  for (const next of [snapshot(2, 2), snapshot(2, 1), snapshot(2, 1)]) {
    app._onLive(next);
    await settle(t);
  }
  assert.deepEqual(asks().slice(was), [['s9'], ['s9']], 'not when nothing moved on');
  assert.equal(app.asked.filter(([op, a]) => op === 'search' && a.scope === 'messages').length, 1, 'what was said is not searched again');
});

test('while a row is being opened it says so, and another click asks nothing more; the pointer selects the row it passes', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const page = openPage();
  const { $, click, press, type, fire } = page;
  let opened = null;
  const app = office(page, { mode: 'app', answers: (type_, p) => (type_ === 'open' ? new Promise((r) => { opened = r; }) : demoAnswers(type_, p)) });
  press('/');
  type('设计');
  await settle(t);
  unfold(app.search);
  const row = () => $('searchList').querySelector('[data-key="open:session:demo-t11"]');
  fire(row(), 'pointermove');
  assert.deepEqual(selected($), ['open:session:demo-t11']);
  assert.equal($('searchInput').getAttribute('aria-activedescendant'), row().id);
  click(row());
  await settle(t, 8);
  assert.equal(row().querySelector('.search-note').textContent, '正在打开…');
  click(row());
  press('Enter');
  await settle(t, 8);
  assert.equal(app.asked.filter((a) => a[0] === 'open').length, 1);
  opened({ ok: true });
  await settle(t, 8);
  assert.equal(row().querySelector('.search-note').textContent, '已打开');
});

test('the foot follows the summaries as they are written, while the window is open; held up, its button has the logic page go on', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const page = openPage();
  const { $, click, press, doc } = page;
  const app = office(page, { mode: 'app', answers: demoAnswers });
  app.prefs.summaries = '7d';
  press('/');
  const says = (summaries) => {
    app._ingest({ ...demoSnapshot(5000, Date.now()), summaries });
    return $('searchFoot').textContent;
  };
  assert.equal(says({ mode: '7d', state: 'working', done: 1, left: 2 }), '总结还剩 2 个会话');
  assert.equal(says({ mode: '7d', state: 'working', done: 2, left: 1 }), '总结还剩 1 个会话');
  assert.match(says({ mode: '7d', state: 'no-model', done: 2, left: 1 }), /快捷模型.*重试$/);
  app.asked.length = 0;
  click($('searchFoot').querySelector('[data-act="resume"]'));
  assert.deepEqual(app.asked.map((a) => a[0]), ['retry']);
  assert.equal(doc.activeElement, $('searchInput'));
  assert.equal(says({ mode: 'off', state: 'off', done: 0, left: 0 }), '', 'turned off in another page');
});

test('the foot opens the choices right above it, with how far the summaries are, which moves on while they are open; again, Escape or the list closes them', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const page = openPage();
  const { $, click, press, doc } = page;
  const app = office(page, { mode: 'app', answers: demoAnswers });
  app.prefs.summaries = '7d';
  const is = (summaries) => app._ingest({ ...demoSnapshot(5000, Date.now()), summaries: { mode: '7d', state: 'working', done: 1, left: 2, days: '0000011', ...summaries } });
  press('/');
  is({});
  const foot = () => $('searchFoot').querySelector('[data-act="summaries"]');
  click(foot());
  assert.equal($('searchSettings').hidden, false);
  assert.ok($('searchSettings').classList.contains('is-foot'));
  assert.equal(foot().getAttribute('aria-expanded'), 'true');
  assert.equal(doc.activeElement.dataset.mode, '7d');
  assert.equal($('searchProgress').hidden, false);
  assert.ok($('searchProgress').textContent.includes('已总结 1 个会话'));
  is({ done: 2, left: 1 });
  assert.ok($('searchProgress').textContent.includes('已总结 2 个会话'), 'while it is open');
  assert.equal(foot().getAttribute('aria-expanded'), 'true', 'made again, still open');
  assert.equal($('searchSettings').hidden, false);
  click(foot());
  assert.equal($('searchSettings').hidden, true);
  assert.equal(foot().getAttribute('aria-expanded'), 'false');
  // From beside the search field it hangs under that.
  click($('searchSummaries'));
  assert.ok(!$('searchSettings').classList.contains('is-foot'));
  press('Escape');
  assert.equal($('searchSettings').hidden, true);
  assert.equal(app.searchOpen, true);
  // Held up: 「重试」 above the choices leaves them open where they are, to see what comes of it.
  for (const atFoot of [true, false]) {
    is({});
    click(atFoot ? foot() : $('searchSummaries'));
    is({ state: 'error' });
    app.asked.length = 0;
    click($('searchProgress').querySelector('[data-act="resume"]'));
    assert.deepEqual(app.asked.map((a) => a[0]), ['retry']);
    assert.equal($('searchSettings').hidden, false);
    assert.equal($('searchSettings').classList.contains('is-foot'), atFoot);
    assert.equal(doc.activeElement.dataset.mode, '7d');
    press('Escape');
  }
  // Off: the note first, no progress.
  is({ mode: 'off', state: 'off', done: 0, left: 0 });
  assert.equal($('searchProgress').hidden, true);
  assert.ok(!$('searchSettings').classList.contains('is-on'));
  assert.ok(!foot());
});

test('the full page leaves the focus alone once Cindy has it: what is typed next belongs to the conversation opened', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const page = openPage();
  const { $, press, type, doc } = page;
  office(page, { mode: 'plugin', answers: (type_, p) => { if (type_ === 'open') doc.hasFocus = () => false; return demoAnswers(type_, p); } });
  $('office').focus();
  press('/');
  type('设计');
  await settle(t);
  press('ArrowDown');
  press('Enter');
  await settle(t, 8);
  assert.equal($('searchLayer').hidden, true);
  assert.notEqual(doc.activeElement, $('office'), 'nothing in the page is focused after it');
});

test('refused: 「重试」 has the logic page ask Cindy again, then searches again', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const page = openPage();
  const { $, click, press, type, doc } = page;
  let allowed = false;
  const app = office(page, { mode: 'plugin', answers: (type_, p) => { if (type_ === 'retry') allowed = true; return type_ === 'search' && p.scope === 'messages' && !allowed ? { ok: false, error: 'PERMISSION_DENIED' } : demoAnswers(type_, p); } });
  press('/');
  type('设计');
  await settle(t);
  const before = app.asked.length;
  click($('searchLines').querySelector('[data-act="retry"]'));
  await settle(t);
  assert.deepEqual(app.asked.slice(before).map((a) => a[0]), ['retry', 'search']);
  unfold(app.search);
  assert.ok(keysOf($).some((k) => k.startsWith('message:')));
  assert.equal(doc.activeElement, $('searchInput'));
});

test('real data swapped for demo data, or back: nothing searched or found before stays, on show or for the next time', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const page = openPage();
  const { $, press, type } = page;
  const app = office(page, { mode: 'plugin', answers: (type_, p) => (type_ === 'search' && p.scope === 'names' ? names(p.q, session('secret', '生日惊喜计划')) : type_ === 'search' ? said(p.q, '生日惊喜订好了') : { ok: true }) });
  press('/');
  type('惊喜');
  await settle(t);
  unfold(app.search);
  assert.ok($('searchList').textContent.includes('生日惊喜计划'));
  app._toggleDemo();
  assert.equal($('searchLayer').hidden, true);
  assert.equal($('searchInput').value, '');
  assert.ok(!$('searchDialog').textContent.includes('惊喜'));
  press('/');
  await settle(t);
  assert.ok(!$('searchDialog').textContent.includes('惊喜'), 'nor when opened again');
  assert.equal(app.search.q, '');
});

// ── Summaries: the setting ────────────────────────────────────────────────────────────────────

test('summaries: off by default, kept as the other choices are, only when on; settings are only in Search', () => {
  assert.deepEqual(SUMMARIES_CHOICES, ['off', '3d', '7d', '30d']);
  const defaults = { xmas: true, demo: false, hideQuiet: false, order: [], lang: null, style: 'open', styleChosen: false, seen: [], keepStandalone: null, summaries: null };
  assert.equal(prefsFromStore({}, defaults).summaries, null);
  assert.ok(!('summaries' in prefsToStore(defaults)), 'off: no field, so the logic page deletes what it wrote');
  for (const k of ['3d', '7d', '30d']) {
    const saved = prefsToStore({ ...defaults, summaries: k });
    assert.equal(saved.summaries, k);
    assert.equal(prefsFromStore(JSON.parse(JSON.stringify(saved)), defaults).summaries, k);
  }
  for (const odd of ['off', '', '90d', '1d', 3, 7, true, null, {}, ['7d'], 'constructor']) assert.equal(summariesPick(odd), null, String(odd));
  assert.ok(!MORE_ITEMS.includes('summaries'));
  assert.equal(menuItem('summaries', {}, zh), null);
  assert.match(zh('summaries_note'), /发给模型.*额度.*这台电脑.*30 天.*关掉也不删.*只补缺的/);
  assert.match(en('summaries_note'), /sent to a model.*quota.*on this computer for 30 days, also after “Off”.*only what is missing/);
  // The owner's own rules and what is left out: kept only when there are any, and nothing odd comes in.
  assert.deepEqual([prefsFromStore({}, defaults).summaryRules, prefsFromStore({}, defaults).summaryExcept], [{ text: '', since: 0 }, []]);
  for (const none of [{}, { summaryRules: { text: '', since: 0 }, summaryExcept: [] }, { summaryRules: { text: DEFAULT_RULES } }]) {
    const saved = prefsToStore({ ...defaults, ...none });
    assert.ok(!('summaryRules' in saved) && !('summaryExcept' in saved), JSON.stringify(none));
  }
  const own = prefsToStore({ ...defaults, summaryRules: { text: ' 写短点。 ', since: 5 }, summaryExcept: ['s', 'p:abc', 's', 7, 'x:1'] });
  assert.deepEqual([own.summaryRules, own.summaryExcept], [{ text: '写短点。', since: 5 }, ['s', 'p:abc']]);
  assert.deepEqual(prefsToStore({ ...defaults, summaryRules: { text: '写短点。', since: 0 } }).summaryRules, { text: '写短点。' });
  assert.deepEqual(prefsToStore({ ...defaults, summaryRules: { text: '', since: 5 } }).summaryRules, { text: '', since: 5 }, 'the office\'s own rules, and everything to be written anew');
  const read = prefsFromStore(JSON.parse(JSON.stringify(own)), defaults);
  assert.deepEqual([read.summaryRules, read.summaryExcept], [own.summaryRules, own.summaryExcept]);
});

test('how the summaries stand: as the snapshot says; just picked here, that until the snapshot follows; nothing in the snapshot, no word of how far they are', () => {
  const working = { mode: '7d', state: 'working', done: 3, left: 4 };
  assert.deepEqual(summariesNow(working, '7d'), working);
  assert.deepEqual(summariesNow(undefined, null), { mode: 'off', state: null, done: 0, left: 0 });
  assert.deepEqual(summariesNow(undefined, '30d'), { mode: '30d', state: null, done: 0, left: 0 });
  assert.deepEqual(summariesNow(working, '30d', true), { mode: '30d', state: null, done: 0, left: 0 }, 'picked a moment ago');
  assert.deepEqual(summariesNow(working, null, false), working, 'changed in another page since');
  assert.deepEqual(summariesNow({ mode: '7d', state: 'odd', done: -1, left: 'x' }, '7d'), { mode: '7d', state: null, done: 0, left: 0 });
  for (const junk of ['x', [], { mode: 'always' }, 7]) assert.equal(summariesNow(junk, null).mode, 'off');
  // How many there are is told whatever is picked: they are not gone with it.
  assert.deepEqual(summariesNow({ mode: 'off', state: 'off', done: 0, left: 0, kept: 55 }, null), { mode: 'off', state: 'off', done: 0, left: 0, kept: 55 });
  assert.deepEqual(summariesNow({ ...working, kept: 55 }, null, true), { mode: 'off', state: null, done: 0, left: 0, kept: 55 }, 'just turned off');
  for (const kept of [0, -1, '5', 1.5, null]) assert.ok(!('kept' in summariesNow({ ...working, kept }, '7d')), String(kept));
});

test('picking a choice: kept and followed at once, saved as the one field, the full page tells the logic page; the demo\'s summaries follow it too', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  for (const mode of ['plugin', 'app', 'standalone']) {
    const page = openPage();
    const { $, click, press, doc } = page;
    const app = office(page, { mode, answers: mode === 'standalone' ? null : demoAnswers });
    press('/');
    click($('searchSummaries'));
    assert.equal($('searchLayer').hidden, false);
    assert.equal($('moreMenu').hidden, true);
    assert.equal($('searchPrivacy').textContent, zh('summaries_note'));
    assert.equal(doc.activeElement.dataset.mode, 'off');
    click($('searchModes').querySelector('[data-mode="7d"]'));
    await settle(t, 8);
    assert.equal(app.prefs.summaries, '7d');
    assert.deepEqual(app.savedKeys, [['summaries']], 'only that field');
    assert.deepEqual((app.asked || []).map((a) => a[0]).filter((x) => x === 'prefs'), mode === 'plugin' ? ['prefs'] : [], mode);
    assert.equal(app._summaries().mode, '7d');
    assert.ok($('searchSummaries').textContent.includes('7 天'));
    // The list stays open, the focus on what was picked: what comes of it is said there.
    assert.equal($('searchSettings').hidden, false);
    assert.equal(doc.activeElement.dataset.mode, '7d');
    assert.deepEqual($('searchModes').querySelectorAll('button').map((b) => [b.textContent, b.getAttribute('aria-label'), b.getAttribute('aria-pressed')]), [['不总结', '不总结（默认）', 'false'], ['3 天', '最近 3 天', 'false'], ['7 天', '最近 7 天', 'true'], ['30 天', '最近 30 天', 'false']]);
    assert.deepEqual([0, 1, 2, 3].filter((i) => $('searchModes').classList.contains('at-' + i)), [2]);
    click($('searchModes').querySelector('[data-mode="7d"]'));
    assert.equal(app.savedKeys.length, 1, 'picked already');
    if (mode === 'standalone') {
      assert.equal($('searchFoot').textContent, '都总结好了');
      assert.ok($('searchProgress').textContent.includes('已总结 10 个会话'));
      assert.equal($('searchProgress').querySelectorAll('.is-done').length, 7);
    }
    assert.equal($('searchRows').hidden, false);
    // Off at once, whatever there is: nothing is lost by it.
    click($('searchModes').querySelector('[data-mode="off"]'));
    assert.deepEqual([app.prefs.summaries, $('searchPage').hidden], [null, true]);
    await settle(t, 8);
    assert.deepEqual(app.savedKeys, [['summaries'], ['summaries']]);
    assert.deepEqual([$('searchRows').hidden, $('sumMain').hidden, doc.activeElement.dataset.mode], [true, false, 'off'], 'off: nothing to set');
    await app._setSummaries('90d');
    assert.equal(app.savedKeys.length, 2, 'not a choice: nothing');
  }
});

// ── Summaries: their rules, what they leave out, their model ──────────────────────────────────

const plugins = 'cindy://settings-link/ghosts?device=abc_123';
/** Open the search and the summaries' list on a page of the office whose summaries are on. */
function settings(t, { mode = 'plugin', answers = demoAnswers, summaries = {}, prefs = {}, demo = false } = {}) {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const page = openPage();
  const app = office(page, { mode, answers: demo ? null : answers });
  Object.assign(app.prefs, { summaries: '7d' }, prefs);
  app._ingest(demo ? app._demoNow(Date.now()) : { ...demoSnapshot(5000, Date.now()), summaries: { mode: '7d', state: 'idle', done: 4, left: 0, days: '1111111', ...summaries } });
  page.press('/');
  page.click(page.$('searchSummaries'));
  const { $ } = page;
  const rows = () => $('searchRows').querySelectorAll('.sum-value').map((x) => x.textContent);
  const go = (to) => page.click($('searchSettings').querySelector(`[data-page="${to}"]`));
  return { ...page, app, rows, go };
}

test('under the choices: how the rules are set, how many are left out, and the model, each with a page of its own; Escape goes back one step', (t) => {
  const { $, app, rows, go, press, doc, click } = settings(t, { summaries: { model: 'openai/gpt-5-mini' } });
  assert.deepEqual(rows(), ['默认', '无', 'gpt-5-mini']);
  for (const [props, inZh, inEn] of [
    [{}, ['默认', '无', '跟随 Cindy'], ['Default', 'None', "Cindy's"]],
    [{ rules: '写短点', except: ['s', 'p:a'], model: 'made-up' }, ['自定义', '2 个', 'made-up'], ['Your own', '2', 'made-up']],
    [{ draft: true, model: 'a/b/c' }, ['还没保存', '无', 'b/c'], ['Not saved yet', 'None', 'b/c']],
    [{ model: 'a/b', kept: 55 }, ['默认', '无', 'b', '55 段'], ['Default', 'None', 'b', '55']],
    [{ off: true, rules: '写短点', except: ['s'], model: 'a/b', kept: 55 }, ['55 段'], ['55']],
    [{ off: true, rules: '写短点', except: ['s'], model: 'a/b' }, [], []],
  ]) for (const [tr, want] of [[zh, inZh], [en, inEn]]) {
    const el = doc.createElement('div');
    el.innerHTML = settingRowsHtml(props, { t: tr });
    assert.deepEqual(el.querySelectorAll('.sum-value').map((x) => x.textContent), want);
  }
  for (const [page, title] of [['rules', '总结规则'], ['except', '排除'], ['model', '模型']]) {
    go(page);
    assert.equal($('sumMain').hidden, true);
    assert.equal($('searchPage').hidden, false);
    assert.equal($('sumPageTitle').textContent, title);
    assert.ok(doc.activeElement.classList.contains('sum-back'), 'the focus on the way back');
    if (page === 'rules') go('main');
    else press('Escape');
    assert.equal($('searchPage').hidden, true);
    assert.equal($('sumMain').hidden, false);
    assert.equal(doc.activeElement.dataset.page, page, 'and then where it came from');
  }
  press('Escape');
  assert.equal($('searchSettings').hidden, true);
  assert.equal(app.searchOpen, true);
  press('Escape');
  assert.equal(app.searchOpen, false);
  // Closed on a page, it opens on the choices again.
  press('/');
  click($('searchSummaries'));
  go('model');
  click($('searchBody'));
  assert.equal($('searchSettings').hidden, true);
  click($('searchSummaries'));
  assert.equal($('sumMain').hidden, false);
  assert.ok(!$('searchSettings').classList.contains('is-page'));
});

test('the rules as they are typed: how long, others or the same, whether what there is is written anew, worth saving or not', () => {
  const own = summaryRules({ text: '写短点。' });
  const none = summaryRules(null);
  const st = (o, stored = none) => { const { count, over, changed, again, save } = rulesState(o, stored); return [count, over, changed, again, save]; };
  assert.deepEqual(st({ text: '写短点。' }, own), [4, false, false, false, false], 'as they are');
  assert.deepEqual(st({ text: '  写短点。\n' }, own).slice(2), [false, false, false], 'blanks around them are nothing');
  assert.deepEqual(st({ text: '写长点。' }, own), [4, false, true, false, true], 'others: what there is stays, as it was paid for,');
  assert.deepEqual(st({ text: '写长点。', again: true }, own), [4, false, true, true, true], 'unless it is wanted anew too');
  assert.deepEqual(st({ text: '写短点。', again: true }, own), [4, false, false, true, true], 'the same rules, everything anew');
  assert.deepEqual(st({ text: DEFAULT_RULES }).slice(2), [false, false, false], 'the office\'s own');
  assert.deepEqual(st({ text: '' }).slice(2), [false, false, false]);
  assert.deepEqual(st({ text: '' }, own).slice(2), [true, false, true], 'emptied: the office\'s own again');
  assert.deepEqual(st({ text: '字'.repeat(RULES_MAX) }), [RULES_MAX, false, true, false, true]);
  assert.deepEqual(st({ text: '字'.repeat(RULES_MAX + 1), again: true }), [RULES_MAX + 1, true, true, true, false], 'too long: not cut behind the owner\'s back');
  assert.equal(st({ text: '😀'.repeat(RULES_MAX) })[1], false, 'characters, not their halves');
});

test('the rules\' page: what is in force, typed over, kept while the list is closed, saved with a word on what there is, called off, back to the office\'s own', async (t) => {
  const { $, app, rows, go, press, type, click, doc, fire, put } = settings(t);
  const text = () => $('rulesText').value;
  const write = (v) => { $('rulesText').focus(); $('rulesText').select(); if (v) put($('rulesText'), v); else { $('rulesText').value = ''; fire($('rulesText'), 'input'); } };
  const tick = (on) => { $('rulesAgain').checked = on; fire($('rulesAgain'), 'change'); };
  const act = (what) => click($('searchPage').querySelector(`[data-rules="${what}"]`));
  go('rules');
  assert.equal(text(), DEFAULT_RULES, 'the office\'s own are there to start from');
  assert.equal($('rulesCount').textContent, `${Array.from(DEFAULT_RULES).length} / ${RULES_MAX}`);
  assert.deepEqual([$('rulesSave').disabled, $('rulesReset').disabled, Boolean($('rulesAgain').checked)], [true, true, false]);
  assert.equal($('rulesWhich').textContent, '现在是默认规则');
  // Typed over: worth saving, for what comes; what there is only when ticked. A slash is a slash here.
  write('写短点');
  type('/。');
  assert.equal(text(), '写短点/。');
  assert.deepEqual([$('rulesSave').disabled, $('rulesReset').disabled, $('rulesAgain').checked], [false, false, false]);
  assert.equal($('rulesWhich').textContent, '和默认规则不同');
  // Closed by a click beside it, with the rules not saved: they are there again.
  click($('searchBody'));
  app._ingest(app.snapshot);
  click($('searchSummaries'));
  assert.deepEqual(rows(), ['还没保存', '无', '跟随 Cindy']);
  go('rules');
  assert.equal(text(), '写短点/。');
  app._ingest(app.snapshot);
  assert.equal(text(), '写短点/。', 'a snapshot coming in meanwhile changes nothing');
  // Called off.
  act('cancel');
  assert.deepEqual(rows(), ['默认', '无', '跟随 Cindy']);
  assert.equal(app.savedKeys, undefined);
  go('rules');
  assert.equal(text(), DEFAULT_RULES);
  write('随便');
  act('cancel');
  go('rules');
  assert.equal(text(), DEFAULT_RULES, 'also when nothing came in between');
  // Too long is said, and not saved.
  write('字'.repeat(RULES_MAX + 1));
  assert.ok($('rulesCount').classList.contains('is-over'));
  assert.equal($('rulesSave').disabled, true);
  // Saved, with everything there is to be written by them: ticked, and it stays so while they are typed.
  write('  写短点');
  tick(true);
  write('  写短点。 ');
  assert.equal($('rulesAgain').checked, true);
  const before = Date.now();
  act('save');
  await settle(t, 8);
  assert.deepEqual(app.savedKeys, [['summaryRules']], 'only that field');
  assert.equal(app.prefs.summaryRules.text, '写短点。');
  assert.ok(app.prefs.summaryRules.since >= before);
  assert.deepEqual(app.asked.map((a) => a[0]).filter((x) => x === 'prefs'), ['prefs'], 'the full page tells the logic page');
  assert.deepEqual([rows()[0], doc.activeElement.dataset.page], ['自定义', 'rules']);
  // Only what comes: when it was last asked for everything stays.
  const { since } = app.prefs.summaryRules;
  go('rules');
  assert.equal(text(), '写短点。');
  write('写长点。');
  assert.equal($('rulesAgain').checked, false, 'asked each time');
  act('save');
  assert.deepEqual(app.prefs.summaryRules, { text: '写长点。', since });
  // The same rules, everything anew.
  go('rules');
  assert.equal($('rulesSave').disabled, true);
  tick(true);
  assert.equal($('rulesSave').disabled, false);
  act('cancel');
  assert.deepEqual(app.prefs.summaryRules, { text: '写长点。', since });
  // Back to the office's own: no text is kept. An empty box is the same, and can be filled with them again.
  go('rules');
  write('');
  assert.deepEqual([$('rulesWhich').textContent, $('rulesReset').disabled], ['现在是默认规则', false]);
  act('reset');
  assert.equal(text(), DEFAULT_RULES);
  assert.deepEqual([$('rulesReset').disabled, $('rulesSave').disabled], [true, false]);
  act('save');
  assert.equal(app.prefs.summaryRules.text, '');
  assert.equal(rows()[0], '默认');
  // Escape while a Chinese word is being put together is the input method's.
  go('rules');
  $('rulesText').focus();
  fire($('rulesText'), 'compositionstart');
  press('Escape', { isComposing: true, keyCode: 229 });
  fire($('rulesText'), 'compositionend');
  assert.equal($('searchPage').hidden, false);
  press('Escape');
  assert.equal($('searchPage').hidden, true);
});

test('Escape held in the rules: the input method\'s while a word is being put together, else it goes back', (t) => {
  const { $, app, go, fire } = settings(t, { mode: 'app' });
  app._bindHeldEscape();
  const key = (type, init = {}) => fire($('rulesText').shows ? $('rulesText') : globalThis.document.activeElement, type, { key: 'Escape', ...init });
  go('rules');
  $('rulesText').focus();
  key('keydown', { isComposing: true, keyCode: 229 });
  key('keydown', { repeat: true });
  key('keyup');
  assert.equal($('searchPage').hidden, false, 'one press, and it was the input method\'s');
  key('keydown', { repeat: true });
  assert.equal($('searchPage').hidden, true);
  assert.equal($('searchSettings').hidden, false);
  assert.equal(app.searchOpen, true);
  key('keydown', { repeat: true });
  assert.equal($('searchSettings').hidden, false, 'one step for each press, however long');
});

test('what can be left out: projects, buddies, and the standalone conversations together or one by one, this computer\'s only, the latest first', () => {
  const row = (id, over = {}) => ({ kind: 'session', key: 'session:' + id, title: [{ t: '题 ' + id }], text: [], at: NOW - 10 * MIN, place: { project: '', device: '', buddy: '' }, target: { kind: 'session', sessionId: id }, ...over });
  const place = (p) => ({ project: '', device: '', buddy: '', ...p });
  const rows = [
    row('old', { at: NOW - 3 * 86400000 }), row('new'), row('bare', { title: [], at: undefined }),
    row('a1', { place: place({ project: '画画' }), projectKey: 'k1' }), row('a2', { place: place({ project: '画画' }), projectKey: 'k1', at: NOW }), row('a3', { place: place({ project: '画画' }), projectKey: 'k2' }),
    row('b1', { place: place({ buddy: '小满' }), target: { kind: 'session', sessionId: 'b1', fallbackCompanionId: 'bot_1' } }),
    row('far', { place: place({ project: '远方' }), target: { kind: 'session', sessionId: 'far', deviceId: 'mac' } }),
    { ...row('x'), kind: 'buddy' },
  ];
  const g = exceptGroups(rows);
  assert.deepEqual(g.projects.map((x) => [x.key, x.name, x.n]), [['p:k1', '画画', 2], ['p:k2', '画画', 1]], 'two projects of one name are two');
  assert.notEqual(g.projects[0].group.key, g.projects[1].group.key);
  assert.deepEqual(g.buddies.map((x) => [x.key, x.name, x.n]), [['b:bot_1', '小满', 1]]);
  assert.deepEqual(g.chats.map((x) => [x.key, x.name]), [['c:new', '题 new'], ['c:old', '题 old'], ['c:bare', '']]);
  const el = openPage().doc.createElement('div');
  const show = (except, list = { state: 'ok', rows, more: false }, o = {}) => {
    el.innerHTML = exceptPageHtml(list, except, { t: zh, lang: 'zh', now: NOW, ...o });
    return el.querySelectorAll('[role="switch"]').map((b) => [b.dataset.except || b.dataset.list, b.querySelector('.except-name').textContent, b.querySelector('.except-n').textContent, b.getAttribute('aria-checked'), b.disabled]);
  };
  const day = new Date(NOW - 3 * 86400000);
  assert.deepEqual(show([]), [
    ['p:k1', '画画', '2 个会话', 'true', false], ['p:k2', '画画', '1 个会话', 'true', false],
    ['s', '全部独立对话', '3 个会话', 'true', false], ['c:new', '题 new', '今天', 'true', false], ['c:old', '题 old', `${day.getMonth() + 1} 月 ${day.getDate()} 日`, 'true', false], ['c:bare', '未命名任务', '', 'true', false],
    ['b:bot_1', '小满', '1 个会话', 'true', false],
  ]);
  assert.deepEqual(el.querySelectorAll('h4').map((x) => x.textContent), ['项目', '独立对话', '伙伴']);
  assert.equal(el.querySelectorAll('.px-icon').length, 4, 'each kind with its picture, the single ones under theirs');
  assert.deepEqual(show(['p:k2', 'c:old']).filter((x) => x[3] === 'false').map((x) => x[0]), ['p:k2', 'c:old']);
  // All standalone ones off: the single ones are too, and cannot be had by themselves.
  assert.deepEqual(show(['s']).filter((x) => x[3] === 'false').map((x) => [x[0], x[4]]), [['s', false], ['c:new', true], ['c:old', true], ['c:bare', true]]);
  // Left out, with nothing of late: one switch for them, as long as the whole list is there to tell.
  assert.deepEqual(show(['p:gone', 'c:gone']).at(-1), ['rest', '其他 2 个', '最近 30 天没有会话', 'false', false]);
  assert.ok(!show(['p:gone'], { state: 'ok', rows, more: true }).some((x) => x[0] === 'rest'));
  assert.ok(el.textContent.includes('还在读会话列表'));
  // So many single ones at first.
  const many = Array.from({ length: EXCEPT_SHOWN + 5 }, (_, i) => row('m' + i, { at: NOW - i * MIN }));
  assert.equal(show([], { state: 'ok', rows: many, more: false }).length, EXCEPT_SHOWN + 1);
  assert.equal(el.querySelector('[data-list="more"]').textContent, '再看一些');
  assert.equal(show([], { state: 'ok', rows: many, more: false }, { shown: 2 * EXCEPT_SHOWN }).length, EXCEPT_SHOWN + 6);
  assert.equal(el.querySelectorAll('[data-list="more"]').length, 0);
  // On its way, none, not to be had.
  assert.deepEqual([show([], { state: 'loading', rows: [] }), el.querySelector('.search-line').textContent], [[], '正在读取会话…']);
  assert.deepEqual([show([], { state: 'ok', rows: [] }), el.querySelector('.search-line').textContent], [[], '最近 30 天没有会话']);
  assert.deepEqual([show([], { state: 'failed', rows: [] }), el.querySelector('.search-line').textContent], [[], '没读到会话列表 重试']);
  assert.deepEqual(show(['s'], { state: 'ok', rows: [] }).map((x) => x[0]), ['s'], 'left out, none there: it can still be had again');
  // Names from outside are never markup.
  show([], { state: 'ok', rows: [row('<b>"x', { title: [{ t: '<img src=x>' }] })] });
  assert.equal(el.querySelectorAll('img, b').length, 0);
});

test('a switch counts at once: saved as the one field, the logic page told; what it stands on stays in focus; Show more, the rest, trying again', async (t) => {
  const asked = [];
  let fail = false, loading = true;
  const list = Array.from({ length: 130 }, (_, i) => session('c' + i, '闲聊 ' + i, { at: NOW - i * MIN }));
  const answers = (op, a) => {
    if (op !== 'search') return { ok: true };
    if (a.scope !== 'names' || a.days !== 30) return demoAnswers(op, a);
    asked.push(a);
    if (fail) return { ok: false, error: 'TIMEOUT' };
    const from = Number(a.cursor || 0);
    const sessions = searchSessions(from ? list : [session('p', '画', { at: NOW, place: { project: '画画' } }), session('far', '远', { deviceId: 'mac' }), ...list], '', 40, { browse: true, offset: from });
    return { ok: true, q: '', buddies: [], summaries: [], sessions, titles: loading ? 'loading' : 'ok', ...(from + 40 < list.length ? { nextNames: String(from + 40) } : {}) };
  };
  const { $, app, rows, go, click, press, doc } = settings(t, { answers });
  const on = (key) => $('searchPage').querySelector(`[data-except="${key}"]`);
  go('except');
  assert.ok($('searchPage').textContent.includes('正在读取会话'));
  await settle(t, 8);
  assert.ok(asked.length >= 3 && asked.every((a) => a.q === '' && a.days === 30), 'page after page, a blank search of the last 30 days');
  assert.ok(on('p:画画') && !on('p:远方') && !on('c:far'));
  assert.ok($('searchPage').textContent.includes('还在读会话列表'));
  loading = false;
  await settle(t, TITLES_AGAIN_MS);
  assert.ok(!$('searchPage').textContent.includes('还在读会话列表'), 'read again once the list is there');
  // Off, on: at once, each time.
  click(on('p:画画'));
  await settle(t, 8);
  assert.deepEqual(app.prefs.summaryExcept, ['p:画画']);
  assert.deepEqual([app.savedKeys, app.asked.map((a) => a[0]).filter((x) => x === 'prefs')], [[['summaryExcept']], ['prefs']]);
  assert.equal(on('p:画画').getAttribute('aria-checked'), 'false');
  assert.equal(doc.activeElement.dataset.except, 'p:画画');
  press(' ');
  assert.deepEqual(app.prefs.summaryExcept, []);
  click(on('s'));
  assert.equal(on('c:c1').disabled, true);
  click(on('s'));
  click(on('c:c1'));
  assert.deepEqual(app.prefs.summaryExcept, ['c:c1']);
  // The next ones, and the focus on the first of them.
  const shown = $('searchPage').querySelectorAll('.is-chat').length;
  click($('searchPage').querySelector('[data-list="more"]'));
  assert.equal($('searchPage').querySelectorAll('.is-chat').length, Math.min(shown + EXCEPT_SHOWN, 130));
  assert.equal(doc.activeElement.dataset.except, $('searchPage').querySelectorAll('.is-chat')[shown].dataset.except);
  // Those nobody heard of lately go together.
  app._setExcept(['c:c1', 'p:gone', 'b:gone']);
  click($('searchPage').querySelector('[data-list="rest"]'));
  assert.deepEqual(app.prefs.summaryExcept, ['c:c1']);
  assert.ok(doc.activeElement.classList.contains('sum-back'), 'the switch is gone: the focus is not');
  go('main');
  assert.equal(rows()[1], '1 个');
  // Not to be had: what was read before stays; without any it is said, and tried again.
  fail = true;
  go('except');
  await settle(t, 8);
  assert.ok(on('p:画画') && !$('searchPage').textContent.includes('没读到会话列表'));
  go('main');
  app.exceptList = null;
  go('except');
  await settle(t, 8);
  assert.ok($('searchPage').textContent.includes('没读到会话列表'));
  fail = false;
  click($('searchPage').querySelector('[data-list="retry"]'));
  await settle(t, 8);
  assert.ok(on('p:画画'));
  // Closed while the list is still being read there: not asked for again.
  go('main');
  loading = true;
  go('except');
  await settle(t, 8);
  const { length } = asked;
  click($('searchBody'));
  await settle(t, 5 * TITLES_AGAIN_MS);
  assert.equal(asked.length, length);
  // Opened again, it is read before anyone goes there; off, there is nothing to leave out.
  click($('searchSummaries'));
  await settle(t, 8);
  assert.ok(asked.length > length);
  go('except');
  assert.ok(on('p:画画'), 'there at once');
  click($('searchBody'));
  app.prefs.summaries = null;
  app._ingest({ ...app.snapshot, summaries: { mode: 'off', state: 'off', done: 0, left: 0 } });
  const had = asked.length;
  click($('searchSummaries'));
  await settle(t, 8);
  assert.equal(asked.length, had);
});

test('a switch turns where it is, so that it is seen to move: its row is not made anew', async (t) => {
  const { $, app, go, click } = settings(t, { demo: true });
  await settle(t, 8);
  go('except');
  const on = (key) => $('searchPage').querySelector(`[data-except="${key}"]`);
  const [all, one, project] = [on('s'), $('searchPage').querySelector('.is-chat'), on('p:office-buddies')];
  $('exceptList').scrollTop = 40;
  click(all);
  assert.deepEqual([all.getAttribute('aria-checked'), one.getAttribute('aria-checked'), one.disabled, project.getAttribute('aria-checked')], ['false', 'false', true, 'true']);
  assert.ok(on('s') === all && $('searchPage').querySelector('.is-chat') === one && $('exceptList').scrollTop === 40);
  click(all);
  assert.deepEqual([all.getAttribute('aria-checked'), one.getAttribute('aria-checked'), one.disabled], ['true', 'true', false]);
  // With something else in the list as well, it is made anew, and right.
  app.exceptList = { ...app.exceptList, rows: app.exceptList.rows.filter((r) => !r.place.project) };
  app._setExcept(['s']);
  assert.ok(on('s') !== all);
  assert.equal(on('s').getAttribute('aria-checked'), 'false');
});

/**
 * Motion for the summaries' list: its parts can be animated, and it has the sizes a browser gives it. What was
 * asked to move is in `moves` ({ id, frames, timing, over }); finish() lets all of it come to its end.
 */
function motion(t, $) {
  const moves = [];
  const list = $('searchSettings');
  const sizes = { main: [304, 376], rules: [376, 466], except: [376, 480], model: [376, 260], kept: [376, 130] };
  const now = () => (list.seen || sizes[$('sumMain').hidden ? ({ 总结规则: 'rules', 排除: 'except', 模型: 'model', 已有总结: 'kept' })[$('sumPageTitle').textContent] : 'main']);
  Object.defineProperties(list, { offsetWidth: { get: () => now()[0] }, offsetHeight: { get: () => now()[1] } });
  for (const el of [list, $('sumMain'), $('searchPage'), ...$('sumMain').children]) {
    el.animate = (frames, timing) => {
      const m = { id: el.id, frames, timing, over: '' };
      m.finished = new Promise((resolve, reject) => { m.finish = () => { m.over = m.over || 'finished'; resolve(); }; m.stop = reject; });
      m.cancel = () => { if (!m.over) { m.over = 'cancelled'; m.stop(new Error('AbortError')); } };
      moves.push(m);
      return m;
    };
  }
  const { getComputedStyle } = globalThis;
  globalThis.getComputedStyle = () => ({ transform: 'matrix(1, 0, 0, 1, 188, 0)' });
  t.after(() => { globalThis.getComputedStyle = getComputedStyle; });
  return { moves, sizes, at: (w, h) => { list.seen = w && [w, h]; }, finish: async () => { for (const m of moves) if (!m.over) m.finish(); await tick(); } };
}

test('from one page of the list to another in one movement: its size, the choices and the page go together, and nothing is left of it after', async (t) => {
  const { $, app, go, press, doc } = settings(t, { summaries: { kept: 61 } });
  await settle(t, 8);
  const { moves, at, finish } = motion(t, $);
  const list = $('searchSettings');
  const [main, page] = [$('sumMain'), $('searchPage')];
  const clean = () => assert.deepEqual([list.classList.contains('is-moving'), ...[main, page].flatMap((v) => [v.inert, v.classList.contains('is-leaving'), v.style.width || '', v.style.top || ''])], [false, false, false, '', '', false, false, '', '']);
  app._ingest(app.snapshot);
  assert.equal(moves.length, 0, 'nothing new: nothing moves');

  go('except');
  assert.deepEqual(moves.map((m) => [m.id, m.frames]), [
    ['searchSettings', [{ width: '304px', height: '376px' }, { width: '376px', height: '480px' }]],
    ['sumMain', [{ transform: 'none' }, { transform: 'translateX(-30%)' }]],
    ['searchPage', [{ transform: 'translateX(100%)' }, { transform: 'none' }]],
  ]);
  assert.ok(moves.every((m) => m.timing === moves[0].timing) && moves[0].timing.duration >= 400, 'all at one pace, and not in a hurry');
  // The old one is there to be seen, out of reach; the new one is where everything happens.
  assert.deepEqual([main.hidden, main.inert, main.classList.contains('is-leaving'), page.hidden, page.inert, list.classList.contains('is-moving')], [true, true, true, false, false, true]);
  assert.ok(doc.activeElement.classList.contains('sum-back'));
  await finish();
  clean();
  assert.ok(moves.every((m) => m.over === 'finished'));

  // Back, and to a page again before it is there: on from where it is, not from the start.
  moves.length = 0;
  press('Escape');
  assert.deepEqual(moves.map((m) => [m.id, m.frames[0], m.frames.at(-1)]), [
    ['searchSettings', { width: '376px', height: '480px' }, { width: '304px', height: '376px' }],
    ['searchPage', { transform: 'none' }, { transform: 'translateX(100%)' }],
    ['sumMain', { transform: 'translateX(-30%)' }, { transform: 'none' }],
  ]);
  at(340, 430);
  const back = moves.splice(0);
  app._ingest(app.snapshot);
  assert.deepEqual([moves.length, back.every((m) => !m.over)], [0, true], 'a snapshot with nothing new leaves it alone');
  $('searchRows').querySelector('[data-page="rules"]').click();
  at(null);
  assert.ok(back.every((m) => m.over === 'cancelled'));
  const half = { transform: 'matrix(1, 0, 0, 1, 188, 0)' };
  assert.deepEqual(moves.map((m) => [m.id, m.frames[0]]), [['searchSettings', { width: '340px', height: '430px' }], ['sumMain', half], ['searchPage', half]]);
  await finish();
  clean();
  assert.equal($('sumPageTitle').textContent, '总结规则');

  // Closed on the way, or with no motion wanted: where it goes, at once.
  moves.length = 0;
  press('Escape');
  app._searchSettings(false);
  clean();
  assert.ok(moves.every((m) => m.over === 'cancelled'));
  moves.length = 0;
  app._searchSettings(true);
  app.reducedMotion = true;
  go('model');
  assert.deepEqual([moves.length, main.hidden, page.hidden], [0, true, false]);
  clean();
});

test('the same list with more or less in it grows or shrinks too: what comes in late, and the choice of days', async (t) => {
  let give = null;
  const { $, app, go, click } = settings(t, { answers: (op, a) => (op === 'search' && a.scope === 'names' && a.days === 30 ? new Promise((r) => { give = () => r(demoAnswers(op, a)); }) : demoAnswers(op, a)) });
  await tick();
  const { moves, sizes, at, finish } = motion(t, $);
  sizes.except = [376, 400];
  go('except');
  await finish();
  // The list comes when the page is there already.
  moves.length = 0;
  const { _renderSum } = app;
  app._renderSum = function () { sizes.except = [376, 480]; return _renderSum.call(this); };
  give();
  await settle(t, 8);
  assert.deepEqual(moves.map((m) => [m.id, m.frames.map((f) => f.height)]), [['searchSettings', ['400px', '480px']]]);
  await finish();
  go('main');
  await finish();
  // Off: the list shrinks, what stays goes to its new place, what would cross the choices appears in its own.
  moves.length = 0;
  const tops = { searchProgress: 12, searchModes: 100, searchRows: 150, searchPrivacy: 300 };
  for (const b of $('sumMain').children) b.getBoundingClientRect = () => ({ top: tops[b.id] });
  const { _setSummaries } = app;
  app._setSummaries = function (id) {
    const done = _setSummaries.call(this, id);
    Object.assign(tops, { searchModes: 80, searchPrivacy: 12 });
    sizes.main = [304, 172];
    return done;
  };
  click($('searchModes').querySelector('[data-mode="off"]'));
  assert.deepEqual(moves.map((m) => [m.id, m.frames]), [
    ['searchSettings', [{ width: '304px', height: '376px' }, { width: '304px', height: '172px' }]],
    ['searchModes', [{ transform: 'translateY(20px)' }, { transform: 'none' }]],
    ['searchPrivacy', [{ opacity: 0 }, { opacity: 1 }]],
  ]);
  // What comes on the way changes where it goes, from where it is.
  at(304, 300);
  const first = moves.splice(0);
  const { _renderSearchSetting } = app;
  app._renderSearchSetting = function () { _renderSearchSetting.call(this); $('searchPrivacy').textContent = '别的'; at(null); sizes.main = [304, 200]; };
  app._renderSearchFoot();
  assert.ok(first.every((m) => m.over === 'cancelled'));
  assert.deepEqual(moves[0].frames, [{ width: '304px', height: '300px' }, { width: '304px', height: '200px' }]);
  assert.notEqual(moves[0].timing.easing, first[0].timing.easing, 'it is moving already: no new start');
});

test('the demo leaves out its own things, shows what comes of it, and stores none of it', async (t) => {
  const { $, app, rows, go, click } = settings(t, { demo: true, mode: 'standalone' });
  app.prefs.summaryExcept = ['p:the-owners'];
  go('except');
  await settle(t, 8);
  const names = $('searchPage').querySelectorAll('.except-name').map((x) => x.textContent);
  assert.ok(names.includes('office-buddies') && names.includes('小满') && names.includes('全部独立对话'), names.join(' '));
  const done = () => app._summaries().done;
  const was = done();
  click($('searchPage').querySelector('[data-except="p:office-buddies"]'));
  await settle(t, 8);
  assert.deepEqual([app.demoExcept, app.prefs.summaryExcept, app.savedKeys], [['p:office-buddies'], ['p:the-owners'], undefined]);
  assert.ok(done() < was);
  assert.ok(!app.search.names.summaries.some((r) => r.place.project === 'office-buddies'), 'and the search has none of its summaries');
  go('main');
  assert.equal(rows()[1], '1 个');
});

test('the model: which one it is, where another is picked; the way there only where the page can follow it', async (t) => {
  const el = openPage().doc.createElement('div');
  const show = (o, tr = zh) => { el.innerHTML = modelPageHtml(o, { t: tr }); return el.textContent; };
  assert.match(show({ model: 'openai/gpt-5-mini' }), /正在用gpt-5-miniopenai.*「跟随系统辅助模型」.*「插件」.*「模型与任务」里选「模型」.*下一次总结/);
  assert.equal(el.querySelectorAll('[data-model]').length, 0);
  assert.match(show({}), /正在用系统辅助模型/);
  assert.match(show({ open: true }, en), /Follow system auxiliary model.*Plugins.*Model & sessions.*“Model”.*Open the plugin page/);
  show({ model: '<b>x</b>/<i>y</i>' });
  assert.equal(el.querySelectorAll('i').length, 0);
  // What the snapshot says of both, checked.
  const base = { mode: '7d', state: 'idle', done: 1, left: 0 };
  assert.deepEqual(summariesNow({ ...base, model: ' openai/gpt ', plugins }, '7d'), { ...base, model: 'openai/gpt', plugins });
  for (const odd of [{ model: 5 }, { model: ' ' }, { plugins: 'https://example.com' }, { plugins: 'cindy://settings-link/ghosts?device=<a>' }, { plugins: 'cindy://session/x' }, { plugins: 7 }]) assert.deepEqual(summariesNow({ ...base, ...odd }, '7d'), base, JSON.stringify(odd));
  assert.deepEqual(summariesNow({ ...base, model: 'a/b', plugins }, '30d', true), { mode: '30d', state: null, done: 0, left: 0, model: 'a/b', plugins }, 'whatever days were picked just now');
  // Followed only to that page; whatever goes wrong is no more than a no.
  const went = [];
  assert.equal(await openPlugins(plugins, { openLink: async (url) => { went.push(url); } }), true);
  for (const link of ['cindy://session/x', '', undefined, 'https://example.com']) assert.equal(await openPlugins(link, { openLink: async (url) => { went.push(url); } }), false);
  assert.deepEqual(went, [plugins]);
  for (const openLink of [async () => false, async () => ({ isError: true }), async () => { throw new Error('x'); }]) assert.equal(await openPlugins(plugins, { openLink }), false);

  const { $, app, go, click } = settings(t, { mode: 'app', summaries: { model: 'openai/gpt-5-mini', plugins } });
  go('model');
  assert.equal($('searchPage').querySelectorAll('[data-model]').length, 0, 'the full page has no way there');
  let ok = false;
  app.bridge.openLink = async (url) => { went.push(url); return ok; };
  app._ingest(app.snapshot);
  click($('searchPage').querySelector('[data-model="open"]'));
  await tick();
  assert.equal($('modelSaid').textContent, '没能打开，请照上面的步骤去找。');
  ok = true;
  click($('searchPage').querySelector('[data-model="open"]'));
  await tick();
  assert.deepEqual([went.length, $('modelSaid').textContent], [3, '']);
});

test('the summaries there are: how many and how long they stay, also while it is off; deleted only here, asked first, then all of them and stopped', async (t) => {
  const el = openPage().doc.createElement('div');
  const show = (o, tr = zh) => { el.innerHTML = keptPageHtml(o, { t: tr }); return [el.querySelector('.sum-about').textContent, ...el.querySelectorAll('[data-kept]').map((b) => `${b.dataset.kept}: ${b.textContent}`)]; };
  assert.deepEqual(show({ n: 55 }), ['一共 55 段，只存在这台电脑上，保留 30 天。关掉总结、换天数、排除项目都不会删掉它们，再打开时只补缺的。', 'ask: 全部删除…']);
  assert.deepEqual([show({ n: 1 }, en)[0].slice(0, 10), show({ n: 2 }, en)[0].slice(0, 12)], ['1 summary,', '2 summaries,']);
  assert.deepEqual(show({ n: 55, sure: true }), ['删掉就找不回来了，总结也会停下。以后再打开会从头写，要再用一遍模型。', 'no: 取消', 'yes: 停止并全部删除']);
  assert.deepEqual(show({ n: 55, sure: true, off: true }).slice(1), ['no: 取消', 'yes: 全部删除'], 'stopped already');

  const { $, app, rows, go, press, click, doc } = settings(t, { summaries: { kept: 55 }, prefs: { summaryRules: { text: '写短点。', since: 0 } } });
  const now = (summaries) => app._ingest({ ...app.snapshot, summaries: { ...app.snapshot.summaries, ...summaries } });
  const act = (what) => click($('searchPage').querySelector(`[data-kept="${what}"]`));
  const buttons = () => $('searchPage').querySelectorAll('[data-kept]').map((b) => b.dataset.kept);
  assert.equal(rows()[3], '55 段');
  go('kept');
  assert.equal($('sumPageTitle').textContent, '已有总结');
  now({ kept: 56 });
  assert.match($('searchPage').textContent, /一共 56 段/, 'one more meanwhile');
  assert.ok(doc.activeElement.classList.contains('sum-back'), 'and the focus stays where it was');
  act('ask');
  assert.deepEqual([buttons(), doc.activeElement.dataset.kept], [['no', 'yes'], 'no'], 'the harmless one is under the finger');
  now({ kept: 57, model: 'a/b' });
  assert.equal(doc.activeElement.dataset.kept, 'no');
  act('no');
  assert.deepEqual([buttons(), doc.activeElement.dataset.kept], [['ask'], 'ask']);
  act('ask');
  press('Escape');
  assert.equal(doc.activeElement.dataset.page, 'kept');
  go('kept');
  assert.deepEqual(buttons(), ['ask'], 'asked again each time');
  assert.equal(app.savedKeys, undefined, 'nothing has happened so far');
  act('ask');
  const before = Date.now();
  act('yes');
  await settle(t, 8);
  assert.deepEqual(app.savedKeys, [['summaries', 'summaryRules']], 'in one go: none is written in between');
  assert.deepEqual([app.prefs.summaries, app.prefs.summaryRules.text, app.prefs.summaryRules.since >= before], [null, '写短点。', true]);
  assert.deepEqual(app.asked.map((a) => a[0]).filter((x) => x === 'prefs'), ['prefs']);
  assert.deepEqual([$('sumMain').hidden, doc.activeElement.dataset.mode], [false, 'off']);
  // As the logic page says it from then on: none, or while it is off some of an earlier time.
  now({ mode: 'off', state: 'off', done: 0, left: 0, kept: 0 });
  assert.equal($('searchRows').hidden, true);
  now({ kept: 3 });
  assert.deepEqual(rows(), ['3 段']);
  // Later than the last time, also when the clock was set back since.
  const since = Date.now() + 86400000;
  app.prefs.summaryRules = { text: '', since };
  go('kept');
  act('ask');
  act('yes');
  assert.deepEqual(app.prefs.summaryRules, { text: '', since: since + 1 });
});

test('opened, the list has the rules and what is left out as they are stored now, unless they were changed here meanwhile', async (t) => {
  const { $, app, rows, go, click, press } = settings(t);
  let stored = { summaryRules: { text: '别处改的。' }, summaryExcept: ['s', 'p:x'] };
  let answer = null;
  app.kvFetch = async () => ({ ok: true, json: () => (answer ? new Promise((r) => { answer = () => r(stored); }) : Promise.resolve(stored)) });
  press('Escape');
  click($('searchSummaries'));
  await settle(t, 8);
  assert.deepEqual(rows(), ['自定义', '2 个', '跟随 Cindy']);
  go('rules');
  assert.equal($('rulesText').value, '别处改的。');
  press('Escape');
  // A switch while it is still being read: what was done here counts.
  press('Escape');
  stored = { summaryExcept: ['p:late'] };
  answer = () => {};
  click($('searchSummaries'));
  await tick();
  app._setExcept(['p:here']);
  answer();
  await settle(t, 8);
  assert.deepEqual(app.prefs.summaryExcept, ['p:here']);
  // Not to be read: what is known stays.
  app.kvFetch = async () => { throw new Error('gone'); };
  press('Escape');
  click($('searchSummaries'));
  await settle(t, 8);
  assert.deepEqual(app.prefs.summaryExcept, ['p:here']);
});

test('what conversations stand under has a picture in pixels, of one colour wherever it is shown', async () => {
  const place = (p) => ({ place: p });
  const chats = [session('a', '茶 a', { ...place({ project: '画画' }), projectKey: 'k1' }), session('b', '茶 b', { ...place({ buddy: '小满' }), buddyId: 'bot_1' }), session('c', '茶 c')];
  const n = names('茶', ...chats);
  n.buddies = searchBuddies([{ id: 'bot_1', name: '茶小满' }], '茶');
  n.summaries = searchSummaries(chats.map((s, i) => ({ ...s, stageTitle: '茶', summary: '茶', anchor: { id: 'u' + i, role: 'user', at: NOW - (i + 5) * MIN } })), '茶');
  const { S } = await searched('茶', n);
  unfold(S);
  const el = openPage().doc.createElement('div');
  const show = () => { el.innerHTML = searchListHtml(searchView(S, { t: zh }), { t: zh, lang: 'zh', now: NOW }); };
  const look = (svg) => [svg.className.match(/tone-\d/)[0], svg.querySelectorAll('path').map((p) => p.className + p.getAttribute('d').length).join(' ')];
  show();
  const head = (name) => look(el.querySelectorAll('.search-head').find((h) => h.querySelector('.search-name').textContent === name).querySelector('svg'));
  const project = head('画画'), buddy = head('小满'), standalone = head('独立对话');
  assert.equal(new Set([project, buddy, standalone].map((x) => x[1])).size, 3, 'three pictures');
  assert.equal(head('伙伴')[1], buddy[1]);
  assert.deepEqual(look(el.querySelector('.search-buddy').querySelector('svg')), buddy, 'a buddy without a portrait here');
  // In the timeline each row has its own kind's.
  S.timeline = true;
  show();
  assert.deepEqual(el.querySelectorAll('.search-source').map((x) => look(x.querySelector('svg'))), [project, buddy, standalone]);
  // And among what can be left out.
  el.innerHTML = exceptPageHtml({ state: 'ok', rows: cleanAnswer('names', n).sessions }, [], { t: zh, now: NOW });
  assert.deepEqual(el.querySelectorAll('.px-icon').map(look), [project, standalone, buddy]);
  // Many projects are not all of one colour.
  el.innerHTML = exceptPageHtml({ state: 'ok', rows: cleanAnswer('names', names('茶', ...Array.from({ length: 12 }, (_, i) => session('p' + i, '茶', place({ project: '项目 ' + i }))))).sessions }, [], { t: zh, now: NOW });
  assert.ok(new Set(el.querySelectorAll('.px-icon').map((x) => look(x)[0])).size >= 3);
  // The four tones, whole pixels only.
  for (const p of el.querySelectorAll('.px-icon path')) {
    assert.match(p.className, /^px-[etps]$/);
    assert.match(p.getAttribute('d'), /^(M\d+ \d+h\d+v1h-\d+z)+$/);
  }
});

test('the side panel shows what a task or conversation is about, whatever it is doing; a buddy\'s "doing now" stays as it was', () => {
  const page = openPage();
  const { $ } = page;
  const app = office(page);
  const fields = (id, change) => {
    const e = app.model.entities.get(id);
    Object.assign(e, change);
    app._select(id);
    const dd = $('spFields').querySelectorAll('dd').map((x) => x.textContent);
    const out = {};
    $('spFields').querySelectorAll('dt').forEach((x, i) => { out[x.textContent] = [out[x.textContent], dd[i]].filter(Boolean).join(' | '); });
    return out;
  };
  for (const status of ['running', 'done', 'idle', 'awaiting', 'error']) {
    const f = fields('task:demo-t2', { status, summary: '正在改测试', recap: { text: '把寻路分摊到多帧 <b>', made: Date.now() - 5 * MIN } });
    assert.equal(f['总结'], '把寻路分摊到多帧 <b> 5 分钟前写的', status);
    assert.equal(f['在做'] !== undefined && f['在做'].includes('正在改测试'), status === 'running', `${status}: summary is what it does now`);
  }
  assert.equal($('spFields').querySelector('b'), null, 'never markup');
  assert.equal(fields('session:demo-s2', { recap: { text: '翻好了', made: 0 } })['总结'], '翻好了', 'when it was made is not known: not said');
  for (const none of [undefined, null, {}, { text: ' ' }, { text: 5 }, '翻好了']) assert.equal(fields('session:demo-s2', { recap: none })['总结'], undefined);
  assert.equal(fields('companion:demo-buddy-apricot', { recap: { text: 'x', made: 1 } })['总结'], undefined, 'not a buddy');
  // The demo has its own while the choice is on.
  app.prefs.summaries = '7d';
  assert.match(fields('session:demo-s2', { recap: undefined })['总结'], /^把产品说明翻成英文.*查看全部阶段（1）$/);
});

// ── The demo ──────────────────────────────────────────────────────────────────────────────────

const CJK = /[　-〿一-鿿＀-￯]/;

test('the demo is searched like the real office: its people and conversations, older ones too, made-up messages and summaries, in both languages', () => {
  const at = { now: NOW };
  const design = demoSearch('设计', 'names', 'zh', at);
  assert.deepEqual([design.buddies.map((r) => r.key), design.sessions.map((r) => r.key), design.summaries.map((r) => r.key)], [['buddy:demo-buddy-apricot'], ['session:demo-t11'], ['summary:demo-t11:stage-3']]);
  assert.equal(demoSearch('设计', 'messages', 'zh', at).messages.length, 1, 'something of every kind');
  assert.equal(demoSearch('茶', 'names', 'zh', at).sessions[0].key, 'session:demo-p1', 'a conversation no longer on the floor');
  // Everything in an answer is as the panel takes it.
  for (const [q, lang] of [['茶', 'zh'], ['照片', 'zh'], ['tea', 'en'], ['photo', 'en'], ['a', 'en']]) {
    const n = demoSearch(q, 'names', lang, at);
    const m = demoSearch(q, 'messages', lang, at);
    const c = cleanAnswer('names', n);
    for (const g of ['buddies', 'sessions', 'summaries']) assert.equal(c[g].length, n[g].length, `${q} ${g}`);
    assert.equal(cleanAnswer('messages', m).messages.length, m.messages.length, q);
    for (const r of m.messages) assert.ok(r.target.kind === 'session' && r.target.message.id && r.at <= NOW && partsText(r.title));
  }
  // English: the same, with no Chinese left anywhere.
  for (const q of ['tea', 'photo', 'design', 'weather', 'a', 'the']) for (const scope of ['names', 'messages']) assert.ok(!CJK.test(JSON.stringify(demoSearch(q, scope, 'en', at))), `${q} ${scope}`);
  // Messages a few at a time, the latest first, each once.
  const first = demoSearch('茶', 'messages', 'zh', at);
  const second = demoSearch('茶', 'messages', 'zh', { ...at, cursor: first.next });
  assert.equal(second.next, null);
  const all = first.messages.concat(second.messages);
  assert.ok(second.messages.length && new Set(all.map((r) => r.key)).size === all.length);
  assert.deepEqual(all.map((r) => r.at), all.map((r) => r.at).sort((a, b) => b - a));
  assert.deepEqual(first.offline, ['旧笔记本'], 'the old laptop is off, as in the office');
  // The newcomer is found once she is in.
  assert.equal(demoSearch('小柚', 'names', 'zh', at).buddies.length, 0);
  assert.equal(demoSearch('小柚', 'names', 'zh', { ...at, age: 20000 }).buddies.length, 1);
  // Summaries follow the choice under More.
  const found = (summaries) => demoSearch('咖啡机', 'names', 'zh', { ...at, summaries }).summaries.length;
  assert.deepEqual([found(undefined), found('30d'), found('7d'), found('3d'), found('off')], [1, 1, 0, 0, 0]);
  assert.deepEqual(demoSummaries('off'), { mode: 'off', state: 'off', done: 0, left: 0 });
  const counts = ['3d', '7d', '30d'].map((k) => demoSummaries(k).done);
  assert.ok(counts[0] > 0 && counts[0] < counts[1] && counts[1] < counts[2], counts.join(' '));
  assert.deepEqual(['3d', '7d', '30d'].map((k) => demoSummaries(k).days), ['1'.repeat(3), '1'.repeat(7), '1'.repeat(30)], 'all written');
  // Stages go on for a while: none past now, or past its conversation.
  const stages = demoSearch('', 'names', 'zh', { ...at, days: 30 }).summaries;
  assert.ok(stages.filter((r) => r.until > r.at + 5 * MIN).length >= 8);
  for (const r of stages) assert.ok((r.until || r.at) <= NOW, r.key);
  assert.equal(stages.find((r) => /雪橇/.test(partsText(r.stageTitle))).until, NOW - 44 * MIN);
  assert.ok(demoRecap('demo-t1', 'en', NOW).text && !CJK.test(demoRecap('demo-t1', 'en', NOW).text));
  assert.equal(demoRecap('demo-t9'), null);
  assert.deepEqual(demoSearch('x', 'everything'), { ok: false, error: 'INVALID_ARGS' });
  assert.deepEqual(demoSearch('  ', 'messages').messages, []);
});

test('reduced motion: nothing moves, the breathing dots (::before) neither', () => {
  const css = fs.readFileSync(new URL('../src/view/office.css', import.meta.url), 'utf8');
  const rule = css.slice(css.lastIndexOf('@media (prefers-reduced-motion: reduce)'));
  assert.match(rule, /\*:not\(\.theme-probe\), \*::before, \*::after \{ transition: none !important; animation: none !important; \}/);
});

test('every word of the panel is there in both languages', () => {
  const view = ['search', 'search_box', 'search_list', 'search_hint', 'search_hintSum', 'search_keyMove', 'search_keyOpen', 'search_keyClose', 'search_keySlash', 'search_says', 'search_you', 'search_reply', 'search_archived', 'search_more', 'search_moreBusy', 'search_moreFailed', 'search_busy', 'search_short', 'search_noMessages', 'search_none', 'search_noneNames', 'search_titles', 'search_titlesSlow', 'search_again', 'search_offline', 'search_offline_one', 'search_denied', 'search_unsupported', 'search_failed', 'search_slow', 'search_retry', 'search_found', 'search_opening', 'search_opened', 'search_openedChat', 'search_gone', 'search_tookLong', 'search_pageNote', 'tip_search', 'tip_now_search', 'tip_click_search', 'summaries', 'summaries_note', 'field_summary', 'summary_made'];
  view.push('search_g_buddies', 'search_ai', 'search_openChat');
  for (const g of ['buddies', 'sessions', 'summaries']) view.push(`search_n_${g}`, `search_n_${g}_one`);
  for (const lang of ['zh-CN', 'en']) for (const k of view) assert.ok(hasString(lang, k), `${lang} ${k}`);
});

test('timeline lists all stages without a query, interleaves tasks by their start and never queries raw messages', async () => {
  const q = '';
  const { S, asked } = box();
  const stages = [
    { ...session('x', 'A', { at: NOW }), stageTitle: '任务甲', summary: '一', anchor: { id: '1', role: 'user', at: NOW - 86400000 } },
    { ...session('x', 'A', { at: NOW }), stageTitle: '任务乙', summary: '二', anchor: { id: '2', role: 'user', at: NOW } },
    { ...session('y', 'B', { at: NOW - MIN }), stageTitle: '任务丙', summary: '三', anchor: { id: '3', role: 'user', at: NOW - 5 * MIN } },
  ];
  const output = searchSummaries(stages, q, 10, { browse: true, timeline: true });
  const page = (rows, nextNames) => ({ ...names(q), summaries: rows, nextNames });
  S.filter(true, 7);
  await asked[0].answer(page(output.slice(0, 2), 'next'));
  S.moreNames();
  await asked[1].answer(page(output.slice(2)));
  assert.deepEqual(S.keys(), ['summary:x:2', 'summary:y:3', 'summary:x:1']);
  S.refreshNames();
  await asked[2].answer(page(output.slice(0, 2), 'next'));
  await asked[3].answer(page(output.slice(2)));
  assert.equal(S.groups().length, 2);
  assert.equal(S.rows().length, 3, 'background updates retain already visible pages');
  assert.ok(asked.every((a) => a.scope === 'names'));
  const view = searchView(S, { t: zh, summaries: { mode: '7d', state: 'idle', done: 2, left: 0 } });
  assert.equal(view.groups.reduce((n, g) => n + g.total, 0), 3);
  const el = openPage().doc.createElement('div');
  el.innerHTML = searchListHtml(view, { t: zh, lang: 'zh', now: NOW });
  assert.deepEqual(el.querySelectorAll('.search-task').map((r) => r.textContent), ['任务乙', '任务丙', '任务甲']);
  assert.deepEqual(el.querySelectorAll('.search-time').map((r) => r.textContent), output.map((r) => new Date(r.at).toTimeString().slice(0, 5)));
  assert.ok(el.querySelector('.search-date').textContent.includes('今天'));
});

test('projects are open by default; a conversation shows its stages, then what was said, each the latest first', async () => {
  const chat = session('x', '茶');
  const anchor = { id: 'u', role: 'user', at: NOW - 10 * MIN };
  const m = (id, ago) => messageRow({ id, text: '茶', role: 'assistant', at: NOW - ago * MIN }, chat, '茶');
  const { S } = await searched('茶', { ...names('茶', chat), summaries: searchSummaries([{ ...chat, summary: '下午茶', anchor }], '茶') }, { ...said('茶'), messages: [m('b', 20), m('a', 5)] });
  assert.deepEqual(S.keys(), [standalone, 'session:x']);
  unfold(S);
  assert.deepEqual(S.keys().slice(2, -1), ['summary:x:u', 'message:x:a', 'message:x:b']);
  S.toggleAll();
  assert.deepEqual(S.keys(), [standalone]);
  S.toggleAll();
  assert.equal(S.row('summary:x:u').target.message.id, 'u');
});

test('in Cindy\'s window a short Escape never arrives (Cindy keeps it), held it does; the keys that open the search close it too', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  const page = openPage();
  const { $, click, doc, win, fire, type, press } = page;
  office(page, { mode: 'app', answers: demoAnswers, whole: true });
  const hold = (n = 3, o = {}) => { for (let i = 0; i < n; i++) fire(doc.activeElement, 'keydown', { key: 'Escape', repeat: true, ...o }); };
  const held = (...a) => { hold(...a); fire(doc.activeElement, 'keyup', { key: 'Escape' }); };
  const open = () => !$('searchLayer').hidden;
  click($('searchToggle'));
  type('设计');
  await settle(t);
  // What a page in Cindy's window gets of a press: nothing of a short one, of a long one the repeats and the release.
  const arrived = []; // at everything else that listens
  win.addEventListener('keydown', (ev) => { if (ev.key === 'Escape') arrived.push(Boolean(ev.repeat)); }, true);
  click($('searchRange'));
  held();
  assert.deepEqual([$('searchDates').hidden, open()], [true, true], 'one step for one press');
  assert.deepEqual(arrived, [false, true, true], 'the first as a press, instead of itself');
  held();
  assert.equal(open(), false);
  assert.equal($('app').inert, false);
  // The same keys again: what is open in it first, then the window.
  press('k', { meta: true });
  assert.deepEqual([open(), $('searchInput').value], [true, '设计']);
  click($('searchSummaries'));
  press('k', { meta: true });
  assert.deepEqual([$('searchSettings').hidden, open()], [true, true]);
  press('k', { ctrl: true });
  assert.equal(open(), false);
  // The other key that opens it only goes to the field, from a button in the window.
  press('k', { meta: true });
  $('searchRange').focus();
  press('/');
  assert.deepEqual([open(), doc.activeElement.id], [true, 'searchInput']);
  // Held while Chinese is being put together, it is the input method's.
  held(3, { isComposing: true });
  held(3, { keyCode: 229 });
  assert.equal(open(), true);
  // Let go of somewhere else: the next time it counts again.
  click($('searchRange'));
  hold();
  assert.deepEqual([$('searchDates').hidden, open()], [true, true]);
  fire(win, 'blur');
  held();
  assert.equal(open(), false);
  // Said where it is looked for.
  click($('searchToggle'));
  assert.match($('searchClose').title, /^关闭（(?:⌘K|Ctrl\+K)，或按住 Esc）$/);
  assert.match(searchView(new SearchBox({ ask: () => {}, changed() {} }), { t: zh, closeKey: '⌘K' }).blank.keys.join(' '), /⌘K,关闭/);
  // Where Escape does arrive, it is pressed once.
  press('Escape');
  fire(doc.activeElement, 'keydown', { key: 'Escape', repeat: true });
  assert.equal(open(), false);
  // In the full page every press arrives as it is: one held since before it was open closes nothing.
  const full = openPage();
  office(full, { mode: 'plugin', answers: demoAnswers, whole: true });
  full.click(full.$('searchToggle'));
  for (let i = 0; i < 3; i++) full.fire(full.doc.activeElement, 'keydown', { key: 'Escape', repeat: true });
  assert.equal(full.$('searchLayer').hidden, false);
});

test('in the page: further back in a conversation with a click; what comes in glides into place, unless motion is reduced; the demo has all of it too', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const day = Array.from({ length: 10 }, (_, i) => `a${i}`);
  const m = (id, ago) => messageRow({ id, role: 'user', at: NOW - ago * MIN, text: '茶 ' + id }, session('x', '茶话'), '茶');
  const answers = (type, p) => {
    if (type !== 'search') return { ok: true };
    if (p.scope === 'names') return names('茶', session('x', '茶话'), session('y', '茶点'));
    return { ...said('茶'), messages: !p.chat ? [m('a0', 5)] : p.cursor ? [m('c', 60)] : day.map((id, i) => m(id, 5 + i)), next: p.chat && !p.cursor ? '17' : null };
  };
  for (const reducedMotion of [false, true]) {
    const page = openPage();
    const { $, click, type } = page;
    const app = office(page, { answers });
    app.reducedMotion = reducedMotion;
    // Where each row is, and what is set going.
    const moves = [];
    const keys = () => keysOf($);
    const proto = Object.getPrototypeOf($('searchList'));
    const was = proto.getBoundingClientRect;
    proto.animate = function animate(frames) { if (this.dataset.key) moves.push([this.dataset.key, frames[0].transform, frames[0].opacity]); return { cancel() {} }; };
    proto.getBoundingClientRect = function rect() { const y = this.dataset.key ? keys().indexOf(this.dataset.key) * 10 : 0; return { left: 0, top: y, right: 10, bottom: y + 10, width: 10, height: 10 }; };
    try {
      click($('searchToggle'));
      type('茶');
      await settle(t);
      click($('searchList').querySelector('[data-key="session:x"]'));
      moves.length = 0;
      await settle(t);
      const rows = day.map((id) => `message:x:${id}`);
      assert.deepEqual(keys(), [standalone, 'session:x', ...rows, 'older:session:x', 'open:session:x', 'session:y']);
      assert.deepEqual(moves, reducedMotion ? [] : [...rows.map((key) => [key, 'translateY(-5px)', 0]), ...['older:session:x', 'open:session:x', 'session:y'].map((key) => [key, 'translateY(-100px)', undefined])]);
      click($('searchList').querySelector('.search-older'));
      await settle(t);
      assert.deepEqual(app.asked.filter(([, p]) => p && p.chat).map(([, p]) => [p.chat, p.cursor]), [['x', undefined], ['x', '17']]);
      assert.deepEqual([keys().slice(2, -1), selected($)], [[...rows, 'message:x:c', 'open:session:x'], ['message:x:c']]);
    } finally {
      proto.getBoundingClientRect = was;
      delete proto.animate;
    }
  }
  // The demo: each conversation has what was said in it, though a page of all of them has only some.
  const page = openPage();
  const app = office(page);
  page.click(page.$('searchToggle'));
  page.type('的');
  await settle(t);
  for (let i = 0; app.search.hasMore() && i < 9; i++) {
    app.search.more();
    await settle(t);
  }
  const S = app.search;
  const chats = S.rows().filter((r) => r.kind === 'session').map((r) => r.key);
  assert.ok(chats.length > 3);
  const asked = [];
  const ask = app._searchAsk.bind(app);
  app._searchAsk = (...a) => { asked.push(a[4].chat); return ask(...a); };
  for (const key of chats) S.toggle(S.row(key));
  await settle(t);
  assert.deepEqual(asked.map((id) => 'session:' + id), chats, 'each asked once, of itself alone');
  for (const key of chats) {
    const all = demoSearch('的', 'messages', 'zh', { chat: key.slice('session:'.length), now: NOW }).messages.map((r) => r.key);
    assert.deepEqual(S.said.get(key).rows.map((r) => r.key), all, key);
  }
});

test('Escape is handled once per press and cancelling Chinese composition never closes the search', () => {
  for (const mode of ['app', 'plugin']) {
    const page = openPage();
    const { $, click, doc, fire, press } = page;
    const app = office(page, { mode, answers: demoAnswers });
    const release = () => fire(doc.activeElement, 'keyup', { key: 'Escape' });
    click($('searchToggle'));
    if (mode === 'plugin') assert.equal($('searchClose').title, '关闭（Esc）');
    click($('searchSummaries'));
    press('Escape');
    press('Escape', { repeat: true });
    release();
    assert.equal($('searchSettings').hidden, true);
    assert.equal(app.searchOpen, true);
    fire($('searchInput'), 'compositionstart');
    press('Escape', { keyCode: 229, isComposing: true });
    fire($('searchInput'), 'compositionend');
    release();
    assert.equal(app.searchOpen, true);
    press('Escape');
    release();
    assert.equal(app.searchOpen, false);
  }
});
