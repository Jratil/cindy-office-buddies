// A buddy's conversation in a group chat, opened in Cindy from the office. Cindy opens it for no plugin by its id, only for a link
// that the page in the sidebar follows; the full page has to do with the buddy's own chat. The real page and logic page on a made-up Cindy.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { App } from '../../src/app.js';
import { openTarget, sessionUrl } from '../../src/host/opening.js';
import { LogicPage } from '../../src/logic.js';
import { buildModel } from '../../src/office/model.js';
import { THEMES } from '../../src/office/palette.js';
import { groupsFromChats } from '../../src/requirements/groups.js';
import { openRow } from '../../src/search/searchui.js';
import { makeT } from '../../src/shared/i18n.js';
import { openPage, stubRenderer } from '../helpers/minidom.js';

const MIN = 60000;
const zh = makeT('zh-CN');
const settle = async (n = 8) => { for (let i = 0; i < n; i++) await new Promise((r) => setImmediate(r)); };
const KITES = 'session:lane-1', BOOKS = 'session:lane-2';

/** A buddy at work in two group chats, one of which sent a task out, and in one with the owner. */
function snapshot(now, { phase = 'finished', interactions } = {}) {
  const lane = (n, title, more) => ({ id: 'lane-' + n, title: '群聊·小葵 · ' + title, kind: 'companionSide', companionId: 'b1', groupLane: true, phase: 'finished', lastActivityAt: now - n * MIN, ...more });
  const lanes = [lane(1, '风筝节报名'), lane(2, '读书会选书', { phase, interactions, ...(phase === 'errored' && { errorText: '网络断开' }) })];
  return {
    v: 1, observedAt: now,
    groups: { state: 'ok', items: groupsFromChats(lanes.map((s) => ({ companionId: 'b1', title: s.title, at: s.lastActivityAt }))) },
    companions: { state: 'ok', items: [{ id: 'b1', name: '小葵', home: { isSelf: true, online: true }, interactions: [], status: 'idle', activity: { phase: 'idle', lastActivityAt: now - 20 * MIN } }] },
    projects: { state: 'ok', items: [{ path: '/code/kite', name: 'kite-tracker', state: 'ok', tasks: [{ id: 'k1', title: '风筝线长度计算', status: 'running', lastActivityAt: now - MIN, sender: { companionId: 'b1', id: 'lane-1', chat: 'group', title: '群聊·小葵 · 风筝节报名' } }] }] },
    sessions: { state: 'ok', items: lanes },
  };
}

/** What Cindy does when it is asked to open something: `v.did`. Conversations of buddies it refuses by their id. */
function cindy({ link = true } = {}) {
  const v = { did: [] };
  v.host = {
    observe: {
      openTask: async ({ taskId }) => { v.did.push('task ' + taskId); return { opened: true }; },
      openSession: async ({ sessionId }) => {
        if (/^lane-/.test(sessionId)) throw Object.assign(new Error('TARGET_UNAVAILABLE'), { code: 'TARGET_UNAVAILABLE' });
        v.did.push('session ' + sessionId);
        return { opened: true };
      },
    },
    companions: { open: async ({ companionId, interactionRef }) => { v.did.push(['buddy', companionId, interactionRef].filter(Boolean).join(' ')); return { opened: true }; } },
    send: async () => {},
  };
  v.logic = new LogicPage(v.host, { postMessage() {} }, { setTimeout: () => 0 });
  v.logic.taskGone = async () => false;
  v.bridge = { asked: [], request: async (type, { target } = {}) => { v.bridge.asked.push(target); return type === 'open' ? v.logic.open(target) : { ok: false, error: 'UNSUPPORTED' }; } };
  if (link !== null) v.bridge.openLink = async (url) => { v.did.push('link ' + url); return link; };
  return v;
}

/** The office in the sidebar, or as the `full` page, which cannot follow links. */
function office({ full = false, link = true, demo = false, ...snap } = {}) {
  const page = openPage(), app = new App({ mode: full ? 'plugin' : 'app' }), v = cindy({ link: full ? null : link });
  Object.assign(app, { lang: 'zh-CN', t: zh, canvas: page.$('office'), renderer: Object.assign(stubRenderer(), { drawBrand() {} }), theme: THEMES.light, kvFetch: null, _savePrefs: async () => {}, sounds: { play() {}, unlock() {} } });
  app.prefs.demo = demo;
  app.prefs.details = 'list'; // as a card: test/app/detailscard.test.js
  app._bindUi();
  app.bridge = demo ? null : v.bridge;
  app.liveSnapshot = snapshot(Date.now(), snap);
  app._ingest(app.liveSnapshot);
  app._renderChrome();
  const { $ } = page;
  const chat = (id) => $('spFields').querySelectorAll('[data-chat]').find((b) => b.dataset.chat === id) || null;
  const row = (id, role) => $('reqBody').querySelectorAll(`[data-role="${role}"]`).find((b) => b.dataset.member === id) || null;
  return { ...page, ...v, app, chat, row, press: async (el) => { page.click(el); await settle(); }, chats: () => $('spFields').querySelectorAll('.sp-lane') };
}

test('a chat of a buddy’s knows its own conversation, and the buddy which chat an error comes from', () => {
  const model = buildModel(snapshot(Date.now(), { phase: 'errored' }), { now: Date.now() }), buddy = model.entities.get('companion:b1');
  assert.deepEqual(buddy.sideChats.map((c) => [c.id, c.open.sessionId, c.open.fallbackCompanionId]), [[BOOKS, 'lane-2', 'b1'], [KITES, 'lane-1', 'b1']]);
  assert.deepEqual([buddy.status, buddy.viaId], ['error', BOOKS]);
});

test('the logic page says when only a link leads there, and opens the buddy instead where the page has none', async () => {
  const { logic, did, host } = cindy(), target = { kind: 'session', sessionId: 'lane-1', fallbackCompanionId: 'b1' };
  assert.deepEqual(await logic.open({ ...target, byLink: true }), { ok: false, error: 'BY_LINK' });
  assert.deepEqual(did, [], 'nothing opened meanwhile');
  assert.deepEqual(await logic.open(target), { ok: true, fallback: 'companion' });
  assert.deepEqual(did, ['buddy b1']);
  // A Cindy that opens it by its id needs no link.
  host.observe.openSession = async () => ({ opened: true });
  assert.deepEqual(await logic.open({ ...target, byLink: true }), { ok: true });
});

test('one way to open for the whole page: by its id, else by its link, else the buddy', async () => {
  const lane = { kind: 'session', sessionId: 'lane-1', fallbackCompanionId: 'b1' };
  let v = cindy();
  assert.deepEqual(await openTarget(v.bridge, lane), { ok: true });
  assert.deepEqual(v.did, ['link cindy://session/lane-1']);
  assert.ok(!('byLink' in lane), 'the target stays as it was');
  for (const link of [false, { isError: true }]) {
    v = cindy({ link });
    assert.deepEqual(await openTarget(v.bridge, lane), { ok: true, fallback: 'companion' });
    assert.deepEqual(v.did, ['link cindy://session/lane-1', 'buddy b1']);
  }
  v = cindy({ link: null });
  assert.deepEqual(await openTarget(v.bridge, lane), { ok: true, fallback: 'companion' });
  assert.deepEqual(v.did, ['buddy b1']);
  // Anything that is not a buddy's opens as ever, and nothing is said of links.
  v = cindy();
  for (const target of [{ kind: 'task', taskId: 'k1' }, { kind: 'session', sessionId: 's1' }, { kind: 'companion', companionId: 'b1' }]) assert.deepEqual(await openTarget(v.bridge, target), { ok: true });
  assert.deepEqual(v.did, ['task k1', 'session s1', 'buddy b1']);
  assert.ok(v.bridge.asked.every((x) => !('byLink' in x)));
  assert.equal(sessionUrl({ sessionId: 'a b', deviceId: 'dev-2' }), 'cindy://session/a%20b?device=dev-2');
  assert.deepEqual([sessionUrl({ kind: 'companion', companionId: 'b1' }), sessionUrl(null)], ['', '']);
});

test('from a requirement’s row the details come up on that chat, and their button opens it, not the buddy’s chat with the owner', async () => {
  const { app, $, press, row, chat, chats, did, doc } = office();
  app.bench.open('reqs');
  await press(row(BOOKS, 'member'));
  await press(row(BOOKS, 'desk'));
  assert.equal(app.selectedId, 'companion:b1');
  assert.equal($('spOpen').textContent, '打开群聊会话');
  assert.equal(chat(BOOKS).getAttribute('aria-current'), 'true');
  assert.equal(chat(KITES).hasAttribute('aria-current'), false);
  assert.ok(chats()[0].classList.contains('is-picked') && chats()[0].contains(chat(BOOKS)), 'at the top of the list');
  assert.ok(doc.scrolled.includes(chats()[0]), 'and in sight');
  await press($('spOpen'));
  assert.deepEqual(did, ['link cindy://session/lane-2']);
  assert.equal($('spError').hidden, true);
  // It stays on that chat as things go on, until someone is picked as such.
  app._ingest(snapshot(Date.now()));
  assert.equal($('spOpen').textContent, '打开群聊会话');
  app._select('companion:b1');
  assert.equal($('spOpen').textContent, '在 Cindy 里打开');
  await press($('spOpen'));
  assert.equal(did.at(-1), 'buddy b1');
});

test('each chat in the details opens itself: the group chats, one gone quiet since that work came from, and the one with the owner', async () => {
  const { app, press, chat, chats, did } = office();
  app._select('companion:b1');
  assert.deepEqual(chats().map((li) => li.querySelector('.sp-go').textContent), ['群聊「风筝节报名」', '群聊「读书会选书」', '和你的对话']);
  for (const id of [KITES, BOOKS, 'own']) await press(chat(id));
  assert.deepEqual(did, ['link cindy://session/lane-1', 'link cindy://session/lane-2', 'buddy b1']);
  // Its conversation has left the office, the task it sent is still at work.
  const snap = snapshot(Date.now());
  snap.sessions.items.shift();
  app._ingest(snap);
  assert.ok(chat(KITES));
  await press(chat(KITES));
  assert.equal(did.at(-1), 'link cindy://session/lane-1');
});

test('the arrow at the end of a row goes straight to Cindy and leaves the office as it is', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { app, press, row, did, $ } = office();
  app.bench.open('reqs');
  assert.equal(row(KITES, 'open'), null, 'the task it sent out stands for it');
  assert.equal(row(BOOKS, 'open').getAttribute('aria-label'), '在 Cindy 里打开「读书会选书」');
  await press(row(BOOKS, 'open'));
  await press(row('task:k1', 'open'));
  assert.deepEqual(did, ['link cindy://session/lane-2', 'task k1']);
  assert.equal(app.selectedId, null);
  // What there is to say stands where one pressed.
  app.bridge.request = async () => ({ ok: false, error: 'REMOTE_UNAVAILABLE' });
  await press(row('task:k1', 'open'));
  assert.match($('reqDialog').textContent, /没能打开：REMOTE_UNAVAILABLE/);
  assert.equal($('spError').hidden, true);
});

test('the double click and the menu on a person mean the person, whatever chat the details are on', async () => {
  const { app, did } = office();
  app._select('companion:b1', true, KITES);
  await app._openPerson('companion:b1');
  assert.deepEqual(did, ['buddy b1']);
});

test('an error or a nameless request in a group chat is opened there; a request that can be gone to by its name as before', async () => {
  let o = office({ phase: 'errored' });
  o.app._select('companion:b1');
  assert.equal(o.$('spOpen').textContent, '打开群聊会话');
  await o.press(o.$('spOpen'));
  assert.deepEqual(o.did, ['link cindy://session/lane-2']);
  o = office({ phase: 'waiting-answer', interactions: [{ ref: null, kind: 'question', title: '选哪本？' }] });
  o.app._select('companion:b1');
  await o.press(o.$('spOpen'));
  assert.deepEqual(o.did, ['link cindy://session/lane-2']);
  o = office({ phase: 'waiting-answer', interactions: [{ ref: 'ask-7', kind: 'question', title: '选哪本？' }] });
  o.app._select('companion:b1');
  assert.equal(o.$('spOpen').textContent, '在 Cindy 里打开');
  await o.press(o.$('spOpen'));
  assert.deepEqual(o.did, ['buddy b1 ask-7']);
});

test('where no link can be followed the buddy’s chat opens and the details say so, and how to get there', async () => {
  const full = office({ full: true });
  full.app._select('companion:b1', true, KITES);
  await full.press(full.$('spOpen'));
  assert.deepEqual(full.did, ['buddy b1']);
  assert.match(full.$('spError').textContent, /整页里进不了这个会话，先打开了和小葵的对话。点窗口右上角的图标/);
  assert.ok(full.$('spError').classList.contains('is-note') && !full.$('spError').hidden);
  await full.press(full.chat('own'));
  assert.ok(full.$('spError').hidden && !full.$('spError').classList.contains('is-note'), 'gone with the next one that opens');
  const old = office({ link: false });
  old.app._select('companion:b1', true, KITES);
  await old.press(old.$('spOpen'));
  assert.equal(old.$('spError').textContent, '没能进入这个会话，先打开了和小葵的对话。');
  const demo = office({ demo: true });
  demo.app._select('companion:b1', true, KITES);
  await demo.press(demo.$('spOpen'));
  assert.equal(demo.$('spError').textContent, zh('demoNoOpen'));
});

test('a row of the search that is a buddy’s conversation goes there too, and says when only the buddy opened', async () => {
  const row = { kind: 'session', key: 'k', title: [], place: { buddy: '小葵' }, target: { kind: 'session', sessionId: 'lane-1', fallbackCompanionId: 'b1' } };
  let v = cindy();
  assert.deepEqual(await openRow(row, v.bridge), { state: 'done' });
  assert.deepEqual(v.did, ['link cindy://session/lane-1']);
  v = cindy({ link: null });
  assert.deepEqual(await openRow(row, v.bridge), { state: 'buddy' });
});
