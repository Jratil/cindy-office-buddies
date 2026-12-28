// Requirements in the page: kept in /kv and merged there, the details panel's row and menu, their page in the workbench (workbench/reqs.js), the hover card, and what the renderer is handed.
// Driven on the page's real markup (test/helpers/minidom.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { App, Bridge, reqHoverHtml } from '../../src/app.js';
import { applyReqOp, reqMemberKey, requirementView, REQ_COLORS, REQ_HEX, openReqs, doneReqs } from '../../src/requirements/requirements.js';
import { demoRequirements, relabelDemoRequirements } from '../../src/demo/demo.js';
import { MORE_ITEMS, chipTip, menuItem } from '../../src/ui/tips.js';
import { THEMES } from '../../src/office/palette.js';
import { makeT, hasString } from '../../src/shared/i18n.js';
import { buildModel } from '../../src/office/model.js';
import { KV_LOCK } from '../../src/host/kvstore.js';
import { openPage, stubRenderer } from '../helpers/minidom.js';
import { kvStore, settle } from '../helpers/reqoffice.js';
import { pixels, styleOf } from '../helpers/styles.js';

const MIN = 60000;
const zh = makeT('zh-CN');
const en = makeT('en');
const key = reqMemberKey;

/** A made-up office: a buddy with a group chat, a project with three tasks, a conversation, and one on another computer. */
function liveSnapshot(now, { chats = 1 } = {}) {
  const side = Array.from({ length: chats }, (_, i) => ({ id: 'g' + (i + 1), title: ['羽毛球群：周末约场', '读书会群', '旅行群'][i], phase: 'finished', kind: 'companionSide', companionId: 'b1', lastActivityAt: now - (8 + i) * MIN }));
  return {
    v: 1,
    observedAt: now,
    companions: { state: 'ok', items: [{ id: 'b1', name: '小葵', home: { isSelf: true, online: true }, interactions: [], status: 'idle', activity: { phase: 'idle', lastActivityAt: now - 20 * MIN } }] },
    projects: {
      state: 'ok',
      items: [{
        path: '/code/kite',
        name: 'kite-tracker',
        state: 'ok',
        tasks: [
          { id: 'k1', title: '风筝线长度计算', status: 'running', lastActivityAt: now - MIN },
          { id: 'k2', title: '尾翼配色', status: 'awaiting', lastActivityAt: now - 3 * MIN, detail: { question: '用哪种红？', waitingKind: 'question' } },
          { id: 'k3', title: '起飞时间表', status: 'done', lastActivityAt: now - 4 * MIN },
        ],
      }],
    },
    sessions: {
      state: 'ok',
      items: [
        { id: 's1', title: '读书会选书', phase: 'idle', agentKind: 'cc', lastActivityAt: now - 10 * MIN },
        { id: 'dev9::r1', sessionId: 'r1', deviceId: 'dev9', deviceName: '画室 Mac', title: '合成延时视频', phase: 'running', lastActivityAt: now - 2000 },
        ...side,
      ],
    },
  };
}

/** A stored requirement (members by entity id), made just now: nothing in it is over yet. */
const stored = (id, name, members = [], color = 'teal') => ({ id, name, color, members: members.map(key), createdAt: Date.now() });

/**
 * The office as the full page: on the made-up office, with its switches and requirements read from `kv` when given, or on demo data.
 * Every change it makes to the requirements is in app.ops.
 */
async function office(page, { lang = 'zh-CN', demo = false, kv = null, mode = 'plugin', snap = null } = {}) {
  const app = new App({ mode });
  app.lang = lang;
  app.t = makeT(lang);
  app.canvas = page.$('office');
  app.renderer = Object.assign(stubRenderer(), { drawBrand() {} });
  app.theme = THEMES.light;
  app.kvFetch = kv ? kv.fetch : null;
  app.kvLocks = kv ? kv.locks : null;
  app._savePrefs = async () => {};
  app.sounds = { play() {}, unlock() {} };
  if (kv) {
    await app._loadPrefs();
    await app.looksLoaded;
  }
  app.prefs.demo = demo;
  app.ops = [];
  const op = app._reqOp.bind(app);
  app._reqOp = (o) => {
    app.ops.push(o);
    return op(o);
  };
  app._bindMenu();
  app._bindTips();
  app._bindReqs();
  app.liveSnapshot = snap || liveSnapshot(Date.now());
  if (demo) app._useDemo();
  else app._ingest(app.liveSnapshot);
  app._renderChrome();
  if (kv) {
    // The blocks first on the floor have their order kept: written before anything here.
    await settle();
    Object.assign(kv, { gets: 0, puts: 0, locked: [] });
  }
  return app;
}

/** The details panel's rows, as dt → dd text. */
function fields($) {
  const dd = $('spFields').querySelectorAll('dd');
  return $('spFields').querySelectorAll('dt').map((x, i) => [x.textContent, dd[i].textContent]);
}
const reqButton = ($, id) => $('spFields').querySelectorAll('[data-req-for]').find((b) => b.dataset.reqFor === id) || null;
/** The menu's items: [role, checked, label, state]; a line between groups as '—'. */
const menuRows = ($) => $('reqMenu').querySelector('.menu-page').children.map((el) => (el.getAttribute('role') === 'separator' ? '—' : [el.getAttribute('role'), el.getAttribute('aria-checked'), el.querySelector('.menu-label').textContent, el.querySelector('.menu-state')?.textContent || '']));
const cardOf = ($, id) => $('reqBody').querySelectorAll('.req-card').find((c) => c.dataset.req === id) || null;
const ctl = (card, role, member) => card.querySelectorAll(`[data-role="${role}"]`).find((b) => !member || b.dataset.member === member) || null;
/** An item of the menu that is open in the window: a card's ⋯, or the page's. */
const item = ($, role, color) => $('reqDialog').querySelectorAll(`.wb-pop [data-role="${role}"]`).find((b) => !color || b.dataset.color === color) || null;
/** What the page's ⋯ says of the page. */
const about = ({ $, click, press }) => {
  click($('reqTop').querySelector('[data-role="more"]'));
  const said = $('reqDialog').querySelectorAll('.wb-pop .wb-note').map((p) => p.textContent);
  press('Escape');
  return [said[0], said.at(-1)];
};
const names = (app) => openReqs(app.reqs).map((q) => q.name); // those that are not done

// ── What is kept, and how ──

test('read back with the switches: only what is well formed; a list that is not one is none; reading writes nothing', async () => {
  const page = openPage();
  const kv = kvStore({
    xmas: false,
    requirements: [
      { ...stored('aaaa1111', '  风筝节 ', ['task:k1']), members: [key('task:k1'), 'NOT A KEY', 7] },
      { id: 'BAD!', name: 'x', members: [] },
      stored('bbbb2222', '   '),
      'junk',
      { ...stored('cccc3333', '读书会', ['task:k1', 'session:s1']), color: 'neon' },
    ],
  });
  const app = await office(page, { kv });
  assert.deepEqual(app.reqs.map((q) => [q.id, q.name, q.color, q.members]), [['aaaa1111', '风筝节', 'teal', [key('task:k1')]], ['cccc3333', '读书会', 'teal', [key('session:s1')]]]);
  assert.equal(app.prefs.xmas, false, 'the switches are read as before');
  assert.equal(kv.puts, 0);
  for (const odd of [null, 'nope', { id: 'aaaa1111', name: 'x', members: [] }, 42]) {
    const other = await office(openPage(), { kv: kvStore({ requirements: odd }) });
    assert.deepEqual(other.reqs, [], JSON.stringify(odd));
  }
  // /kv could not be read: none for now, and a change later still goes into what is stored then.
  const down = kvStore({ requirements: [stored('aaaa1111', '风筝节', ['task:k1'])] });
  down.failGet = true;
  const app2 = await office(openPage(), { kv: down });
  assert.deepEqual(app2.reqs, []);
  down.failGet = false;
  app2._reqOp({ kind: 'add', id: 'dddd4444', name: '海报', members: ['task:k2'], now: 2 });
  await app2._reqsSaved();
  assert.deepEqual(down.value.requirements.map((q) => q.id), ['aaaa1111', 'dddd4444'], 'merged, not written over');
  assert.deepEqual(names(app2), ['风筝节', '海报'], 'and what was stored is taken on');
});

test('every change is an op merged into what is stored inside the shared lock: other fields and other pages\' changes stay; refused, it goes with the next', async () => {
  const kv = kvStore({ xmas: false, muted: true, order: ['standalone'], requirements: [] });
  const app = await office(openPage(), { kv });
  const order = kv.value.order;
  assert.equal(app._reqOp({ kind: 'add', id: 'aaaa1111', name: '风筝节', members: ['task:k1'], now: 1 }), true);
  assert.deepEqual(names(app), ['风筝节'], 'in the page at once');
  await app._reqsSaved();
  assert.deepEqual(kv.value.requirements, app.reqs);
  assert.deepEqual([kv.value.xmas, kv.value.muted, kv.value.order], [false, true, order], 'nothing else touched');
  assert.deepEqual(kv.locked, [KV_LOCK]);
  // Another page made one meanwhile: this page's next change is merged with it, and the page takes it on.
  kv.value.requirements = applyReqOp(kv.value.requirements, { kind: 'add', id: 'bbbb2222', name: '读书会', members: ['session:s1'], now: 2 });
  app._reqOp({ kind: 'assign', entityId: 'task:k2', id: 'aaaa1111' });
  await app._reqsSaved();
  assert.deepEqual(kv.value.requirements.map((q) => [q.id, q.members]), [['aaaa1111', [key('task:k1'), key('task:k2')]], ['bbbb2222', [key('session:s1')]]]);
  assert.deepEqual(app.reqs, kv.value.requirements);
  assert.equal(app.reqView.byEntity.get('session:s1').id, 'bbbb2222', 'and shows it');
  // Nothing changed: nothing written.
  const puts = kv.puts;
  assert.equal(app._reqOp({ kind: 'assign', entityId: 'task:k2', id: 'aaaa1111' }), false);
  await app._reqsSaved();
  assert.equal(kv.puts, puts);
  // Two at once: the second waits for the first; both land.
  app._reqOp({ kind: 'rename', id: 'aaaa1111', name: '风筝节 2027' });
  app._reqOp({ kind: 'color', id: 'aaaa1111', color: 'plum' });
  await app._reqsSaved();
  assert.deepEqual([kv.value.requirements[0].name, kv.value.requirements[0].color], ['风筝节 2027', 'plum']);
  assert.equal(kv.locked.length, kv.puts, 'each write in the lock');
  // Refused: kept in the page, written with the next change.
  kv.failPut = true;
  app._reqOp({ kind: 'remove', id: 'bbbb2222' });
  await app._reqsSaved();
  assert.deepEqual(app.reqs.map((q) => q.id), ['aaaa1111'], 'kept in the page');
  assert.deepEqual(kv.value.requirements.map((q) => q.id), ['aaaa1111', 'bbbb2222'], 'not written');
  kv.failPut = false;
  app._reqOp({ kind: 'assign', entityId: 'task:k3', id: 'aaaa1111' });
  await app._reqsSaved();
  assert.deepEqual(kv.value.requirements.map((q) => [q.id, q.members.length]), [['aaaa1111', 3]], 'the earlier change went with this one');
  assert.deepEqual(app.reqUnsaved, []);
});

test('another page\'s change: heard on the channel (its request to the logic page) and read again, this page\'s changes not written yet on top; a write here tells the others', async () => {
  const Real = globalThis.BroadcastChannel;
  globalThis.BroadcastChannel = class { constructor() { this.sent = []; } postMessage(m) { this.sent.push(m); } close() {} };
  try {
    const b = new Bridge(() => {}, () => {});
    let heard = 0;
    b.onPrefs = () => heard++;
    b._onMessage({ type: 'prefs', reqId: 'v2:1', viewId: 'v2' });
    assert.equal(heard, 1, 'another page saved something');
    b._onMessage({ type: 'prefs', reqId: b.viewId + ':1', viewId: b.viewId });
    b._onMessage({ type: 'prefs', reqId: 'x' });
    b._onMessage(null);
    assert.equal(heard, 1, 'not its own, not one without a page');
  } finally {
    globalThis.BroadcastChannel = Real;
  }
  const page = openPage();
  const kv = kvStore({ requirements: [stored('aaaa1111', '风筝节', ['task:k1'])] });
  const app = await office(page, { kv });
  kv.value.requirements = applyReqOp(kv.value.requirements, { kind: 'add', id: 'eeee5555', name: '新来的', members: ['task:k3'], now: 3 });
  await app._readReqs(true);
  assert.deepEqual(names(app), ['风筝节', '新来的']);
  assert.equal(app.reqView.byEntity.get('task:k3').id, 'eeee5555', 'shown at once');
  // Back to the page (focus, or shown again): read, but not more often than every few seconds.
  const gets = kv.gets;
  page.fire(page.win, 'focus');
  await settle();
  assert.equal(kv.gets, gets, 'just read');
  app.reqReadAt = 0;
  page.fire(page.win, 'focus');
  await settle();
  assert.equal(kv.gets, gets + 1);
  // A change not written yet stays on top of what is read.
  kv.failPut = true;
  app._reqOp({ kind: 'rename', id: 'aaaa1111', name: '风筝节（改）' });
  await app._reqsSaved();
  kv.failPut = false;
  kv.value.requirements = applyReqOp(kv.value.requirements, { kind: 'color', id: 'eeee5555', color: 'olive' });
  await app._readReqs(true);
  assert.deepEqual(app.reqs.map((q) => [q.name, q.color]), [['风筝节（改）', 'teal'], ['新来的', 'olive']]);
  // A read overtaken by a change here is dropped: what it read is older.
  kv.hold = true;
  const reading = app._readReqs(true);
  app._reqOp({ kind: 'rename', id: 'aaaa1111', name: '风筝节（新）' });
  await app._reqsSaved();
  assert.equal(kv.value.requirements[0].name, '风筝节（新）');
  kv.release();
  await reading;
  assert.equal(app.reqs[0].name, '风筝节（新）', 'not the older name read before');
  // The full page tells the logic page, and so the other pages; the title-bar view's write goes through it anyway.
  for (const mode of ['plugin', 'app']) {
    const sent = [];
    const other = await office(openPage(), { kv: kvStore({}), mode });
    other.bridge = { request: (type) => sent.push(type) };
    other._reqOp({ kind: 'add', id: 'ffff6666', name: '一个', now: 1 });
    await other._reqsSaved();
    assert.deepEqual(sent, mode === 'plugin' ? ['prefs'] : [], mode);
  }
});

test('how a group chat stands is stored with the requirements: so it is after a reload, and what another window does with it is taken on', async () => {
  const kv = kvStore({ requirements: [stored('aaaa1111', '风筝节')] });
  const snap = liveSnapshot(Date.now());
  snap.sessions.items.find((s) => s.id === 'g1').groupLane = true;
  snap.groups = { state: 'ok', items: [{ key: 'ga', name: '羽毛球群', bots: ['b1'], colleagues: 0 }] };
  const shown = (app) => [names(app), app.reqView.groups.map((q) => [q.name, app.reqView.state.get(q.id)]), app.reqView.past.map((q) => q.name)];
  const app = await office(openPage(), { kv, snap });
  await app._reqsSaved();
  assert.deepEqual(shown(app), [['风筝节'], [['羽毛球群', 'review']], []], 'its conversation has rested: it waits');
  assert.deepEqual(kv.value.requirements.slice(1), [], 'a conversation in the group is not kept as waiting');
  const [{ id }] = app.reqView.pieces.get('grp-ga');
  app._reqOp({ kind: 'accept', ids: [id], now: Date.now() });
  await app._reqsSaved();
  const next = await office(openPage(), { kv, snap });
  assert.deepEqual(shown(next), [['风筝节'], [], ['羽毛球群']]);
  kv.value.requirements = applyReqOp(kv.value.requirements, { kind: 'unaccept', was: [{ id, reviewAt: Date.now() }] });
  await next._readReqs(true);
  assert.deepEqual(shown(next), [['风筝节'], [['羽毛球群', 'review']], []]);
});

test('demo data: the demo\'s own requirements, in this page only; switching the data or the language never puts one into the other', async () => {
  const page = openPage();
  const real = stored('aaaa1111', '风筝节', ['task:k1']);
  const kv = kvStore({ requirements: [real] });
  const app = await office(page, { kv });
  assert.deepEqual(names(app), ['风筝节']);
  // Demo on: its own, one of them waiting to be accepted; nothing of the real ones there.
  app._toggleDemo();
  assert.equal(app.prefs.demo, true);
  assert.deepEqual(openReqs(app.reqs).map((q) => [q.name, q.color, q.members.length, app.reqView.state.get(q.id)]), [['构建日志周报', 'cyan', 1, 'review'], ['暗色主题上线', 'teal', 3, 'open'], ['宣传视频', 'rose', 3, 'open'], ['订单导出支持筛选', 'olive', 0, 'open']]);
  // Others accepted before, dated from when the demo started; more than are listed at first.
  assert.deepEqual(doneReqs(app.reqs).slice(0, 3).map((q) => [q.name, q.color, q.members.length]), [['圣诞装饰', 'olive', 1], ['新手引导改版', 'cyan', 6], ['天气卡片性能排查', 'brown', 3]]);
  assert.ok(doneReqs(app.reqs).length > 5 && doneReqs(app.reqs).every((q) => q.doneAt > q.createdAt && q.doneAt <= Date.now()));
  assert.deepEqual(app.reqView.members.get('demodark'), ['task:demo-t10', 'task:demo-t15', 'task:demo-t3']);
  assert.deepEqual(app.reqView.members.get('demopromo'), ['task:demo-t1', 'session:demo-dev2::s5', 'session:demo-dev2::s8', 'companion:demo-buddy-apricot'], 'the buddy it was handed to as well');
  assert.ok(!JSON.stringify(app.reqs).includes('风筝节'));
  app._reqOp({ kind: 'add', id: 'dddd4444', name: '演示里新建的', members: ['task:demo-t2'] });
  for (const id of ['demodark', 'demologs', 'demoexport']) app._reqOp({ kind: 'remove', id });
  await app._reqsSaved();
  assert.equal(kv.puts, 0, 'nothing written');
  assert.deepEqual(kv.value.requirements, [real]);
  // The language: the demo's own names follow; one the owner made keeps its name.
  app._switchLang('en');
  assert.deepEqual(names(app), ['Promo video', '演示里新建的']);
  app._switchLang('zh-CN');
  assert.deepEqual(names(app), ['宣传视频', '演示里新建的']);
  assert.equal(kv.puts, 0);
  // Demo off: the real ones at once, then as stored now.
  kv.value.requirements = [real, stored('bbbb2222', '读书会', ['session:s1'])];
  app._toggleDemo();
  assert.deepEqual(names(app), ['风筝节'], 'never a demo one');
  while (app.reqReading) await settle();
  await settle();
  assert.deepEqual(names(app), ['风筝节', '读书会']);
  assert.equal(kv.puts, 0);
  // Demo on again: its own from the start (what was made in it before is gone).
  app._toggleDemo();
  assert.deepEqual(openReqs(app.reqs).map((q) => q.id), ['demologs', 'demodark', 'demopromo', 'demoexport']);
  assert.ok(!JSON.stringify(app.reqs).includes('读书会'));
});

test('the demo\'s requirements in both languages; a name the owner gave stays', () => {
  const now = Date.now();
  const z = demoRequirements('zh', now);
  const e = demoRequirements('en', now);
  assert.deepEqual(e.slice(0, 5).map((q) => q.name), ['Weekly build report', 'Dark theme launch', 'Promo video', 'Filters for the order export', 'Christmas decor']);
  assert.ok(e.every((q) => /^[\x20-\x7e]+$/.test(q.name)), 'none left in Chinese');
  assert.deepEqual(e.map(({ name, ...rest }) => rest), z.map(({ name, ...rest }) => rest), 'only the names differ');
  assert.equal(relabelDemoRequirements(z, 'zh'), z, 'nothing to change: the same list');
  assert.deepEqual(relabelDemoRequirements(z, 'en').map((q) => q.name), e.map((q) => q.name));
  const renamed = applyReqOp(z, { kind: 'rename', id: 'demodark', name: '夜间模式' });
  assert.deepEqual(relabelDemoRequirements(renamed, 'en').slice(0, 3).map((q) => q.name), ['Weekly build report', '夜间模式', 'Promo video']);
});

// ── The details panel ──

test('the details panel: a task\'s requirement first (colour, name, 「更换」), else 「归到需求…」; its menu picks, moves, takes out, and makes a new one by Enter', async () => {
  const page = openPage();
  const { $, click, press, type, doc } = page;
  const kv = kvStore({ requirements: [stored('aaaa1111', '风筝节', ['task:k1']), stored('bbbb2222', '读书会', ['session:s1'], 'rose')] });
  const app = await office(page, { kv });
  app.prefs.details = 'list'; // as a card: test/app/detailscard.test.js
  app._select('task:k1');
  assert.deepEqual(fields($)[0], ['需求', '风筝节更换'], 'the first row');
  const sq = $('spFields').querySelector('.sp-req');
  assert.equal(sq.getAttribute('style'), `--req:${REQ_HEX.teal}`);
  assert.ok(sq.querySelector('.req-swatch'));
  let b = reqButton($, 'task:k1');
  assert.deepEqual([b.tagName, b.className, b.textContent], ['BUTTON', 'req-text-btn', '更换']);
  assert.deepEqual([b.getAttribute('aria-haspopup'), b.getAttribute('aria-expanded'), b.getAttribute('aria-label')], ['menu', 'false', '更换「风筝线长度计算」的需求（现在：风筝节）']);
  // Its menu: each requirement, the current one checked; a line; a new one; none.
  click(b);
  const menu = $('reqMenu');
  assert.equal(menu.hidden, false);
  assert.deepEqual([menu.getAttribute('role'), menu.getAttribute('aria-label'), menu.className], ['menu', '「风筝线长度计算」归到哪个需求', 'menu req-menu']);
  assert.deepEqual(menuRows($), [['menuitemradio', 'true', '风筝节', '当前'], ['menuitemradio', 'false', '读书会', ''], '—', ['menuitem', null, '＋ 新建需求', ''], ['menuitem', null, '不归需求', '']]);
  assert.equal(menu.querySelectorAll('[data-req-pick]')[1].getAttribute('style'), `--req:${REQ_HEX.rose}`, 'each with its colour');
  assert.equal(doc.activeElement.dataset.reqPick, 'aaaa1111', 'focus on the one it is in');
  assert.equal(reqButton($, 'task:k1').getAttribute('aria-expanded'), 'true');
  // Like More: the arrows go round, Home and End, Esc back to the button.
  const at = () => doc.activeElement.dataset.reqPick || doc.activeElement.dataset.reqAct;
  press('ArrowDown');
  assert.equal(at(), 'bbbb2222');
  press('End');
  assert.equal(at(), 'none');
  press('ArrowDown');
  assert.equal(at(), 'aaaa1111', 'round to the first');
  press('ArrowUp');
  assert.equal(at(), 'none');
  press('Home');
  assert.equal(at(), 'aaaa1111');
  press('Escape');
  assert.equal(menu.hidden, true);
  assert.equal(doc.activeElement, reqButton($, 'task:k1'));
  assert.equal(reqButton($, 'task:k1').getAttribute('aria-expanded'), 'false');
  assert.deepEqual(app.ops, []);
  // Moved to the other one, by the keyboard alone.
  press('Enter');
  assert.equal(menu.hidden, false);
  press('ArrowDown');
  press('Enter');
  assert.equal(menu.hidden, true);
  assert.deepEqual(app.ops, [{ kind: 'assign', entityId: 'task:k1', id: 'bbbb2222' }]);
  assert.deepEqual(app.reqs.map((q) => q.members), [[], [key('session:s1'), key('task:k1')]]);
  assert.deepEqual(fields($)[0], ['需求', '读书会更换']);
  assert.equal(doc.activeElement, reqButton($, 'task:k1'));
  assert.equal($('srLive').textContent, '「风筝线长度计算」归到了需求「读书会」');
  await app._reqsSaved();
  assert.deepEqual(kv.value.requirements, app.reqs, 'saved');
  // Out of any: 「不归需求」; then the row offers 「归到需求…」, and its menu has no 「不归需求」.
  click(reqButton($, 'task:k1'));
  click(menu.querySelector('[data-req-act="none"]'));
  assert.deepEqual(app.ops.at(-1), { kind: 'assign', entityId: 'task:k1', id: null });
  assert.equal(app.reqView.byEntity.get('task:k1'), undefined);
  b = reqButton($, 'task:k1');
  assert.deepEqual([b.className, b.textContent, b.getAttribute('aria-label')], ['secondary is-small sp-req-add', '归到需求…', '把「风筝线长度计算」归到需求']);
  assert.equal($('srLive').textContent, '「风筝线长度计算」不再归在需求里');
  click(b);
  assert.deepEqual(menuRows($).map((r) => r[2] || r), ['风筝节', '读书会', '—', '＋ 新建需求']);
  assert.equal(doc.activeElement.dataset.reqPick, 'aaaa1111', 'in none: the first item');
  // A click elsewhere closes it; its button again too.
  click($('spTitle'));
  assert.equal(menu.hidden, true);
  click(reqButton($, 'task:k1'));
  click(reqButton($, 'task:k1'));
  assert.equal(menu.hidden, true);
  assert.equal(app.ops.length, 2);
  // A new one: a name field comes in; Esc or the way back gives up and is back in the list, Enter makes it with this task in it.
  click(reqButton($, 'task:k1'));
  click(menu.querySelector('[data-req-act="new"]'));
  const field = () => menu.querySelector('[data-req-form="name"]');
  assert.deepEqual([menu.getAttribute('role'), menu.getAttribute('aria-label')], ['dialog', '新建需求']);
  assert.equal(doc.activeElement, field());
  assert.deepEqual([field().getAttribute('placeholder'), field().getAttribute('maxlength'), field().getAttribute('aria-label')], ['需求名字', '40', '需求的名字']);
  const create = menu.querySelector('[data-req-form="create"]');
  assert.deepEqual([create.className, create.textContent], ['primary is-small', '建好']);
  assert.equal(menu.querySelector('.menu-back').textContent, '新建需求');
  type('风筝');
  press('Escape');
  assert.deepEqual([menu.hidden, menu.getAttribute('role'), doc.activeElement.dataset.reqAct], [false, 'menu', 'new'], 'back on the item it was behind');
  press('ArrowRight');
  assert.deepEqual([doc.activeElement, field().value], [field(), ''], 'a fresh field');
  click(menu.querySelector('.menu-back'));
  assert.equal(doc.activeElement.dataset.reqAct, 'new');
  press('Escape');
  assert.equal(menu.hidden, true);
  assert.equal(doc.activeElement, reqButton($, 'task:k1'));
  assert.equal(app.ops.length, 2, 'nothing made');
  click(reqButton($, 'task:k1'));
  click(menu.querySelector('[data-req-act="new"]'));
  assert.equal(field().value, '', 'a fresh field');
  press('Enter');
  assert.equal(menu.hidden, false, 'no name: nothing');
  type('  风筝节海报 ');
  press('Enter');
  assert.equal(menu.hidden, true);
  const made = app.ops.at(-1);
  assert.deepEqual([made.kind, made.name, made.members], ['add', '风筝节海报', ['task:k1']]);
  assert.match(made.id, /^[0-9a-z]{4,12}$/);
  assert.deepEqual(names(app), ['风筝节', '读书会', '风筝节海报']);
  assert.equal(app.reqs[2].color, 'olive', 'the colour used least');
  assert.deepEqual(fields($)[0], ['需求', '风筝节海报更换']);
  assert.equal(doc.activeElement, reqButton($, 'task:k1'));
  // 建好 does the same.
  click(reqButton($, 'task:k1'));
  click(menu.querySelector('[data-req-act="new"]'));
  type('起飞');
  click(menu.querySelector('[data-req-form="create"]'));
  assert.deepEqual(names(app), ['风筝节', '读书会', '风筝节海报', '起飞']);
  assert.equal(app.reqs[2].members.length, 0, 'moved out of the one before');
  await app._reqsSaved();
  assert.deepEqual(kv.value.requirements, app.reqs);
  // Not for a buddy as such; another person picked closes the menu.
  click(reqButton($, 'task:k1'));
  app._select('companion:b1');
  assert.equal(menu.hidden, true);
  assert.ok(!fields($).some(([k]) => k === '需求'), 'a buddy as such is in none');
});

test('a buddy\'s chats: each listed one has the same control after its title, and goes in a requirement of its own', async () => {
  const page = openPage();
  const { $, click } = page;
  const kv = kvStore({ requirements: [stored('aaaa1111', '风筝节', ['task:k1'])] });
  const app = await office(page, { kv, snap: liveSnapshot(Date.now(), { chats: 2 }) });
  app.prefs.details = 'list'; // as a card: test/app/detailscard.test.js
  app._select('companion:b1');
  const chats = () => fields($).find(([k]) => k === '会话');
  assert.ok(chats(), 'the chats are listed');
  const rows = $('spFields').querySelectorAll('.sp-chats li');
  assert.deepEqual(rows.map((li) => li.querySelector('.sp-chat').textContent), ['羽毛球群：周末约场 · 做完了', '读书会群 · 做完了', '和你的对话']);
  assert.deepEqual(rows.map((li) => li.querySelector('[data-req-for]')?.dataset.reqFor), ['session:g1', 'session:g2', undefined]);
  assert.equal(rows[0].querySelector('[data-req-for]').textContent, '归到需求…');
  click(reqButton($, 'session:g2'));
  assert.equal($('reqMenu').getAttribute('aria-label'), '「读书会群」归到哪个需求');
  click($('reqMenu').querySelector('[data-req-pick="aaaa1111"]'));
  assert.deepEqual(app.ops, [{ kind: 'assign', entityId: 'session:g2', id: 'aaaa1111' }]);
  assert.deepEqual(app.reqs[0].members, [key('task:k1'), key('session:g2')]);
  assert.deepEqual(app.reqView.buddyReqs.get('companion:b1').map((q) => q.id), ['aaaa1111'], 'the buddy lights for it');
  assert.ok(!app.reqs[0].members.includes(key('companion:b1')), 'the buddy itself is not in it');
  const li = $('spFields').querySelectorAll('.sp-chats li')[1];
  assert.equal(li.querySelector('.sp-req-name').textContent, '风筝节');
  assert.equal(li.querySelector('[data-req-for]').textContent, '更换');
  assert.equal(page.doc.activeElement, reqButton($, 'session:g2'));
  assert.equal($('spFields').querySelectorAll('.sp-chats li')[0].querySelector('[data-req-for]').textContent, '归到需求…', 'the other chat as it was');
  // One menu open, another chat's button pressed: its own menu opens (the click is not lost).
  click(reqButton($, 'session:g2'));
  assert.equal(reqButton($, 'session:g2').getAttribute('aria-expanded'), 'true');
  const other = reqButton($, 'session:g1');
  click(other);
  assert.equal(other.isConnected, true, 'the panel is not made again for it');
  assert.equal(app.reqMenu.id, 'session:g1');
  assert.equal($('reqMenu').getAttribute('aria-label'), '「羽毛球群：周末约场」归到哪个需求');
  assert.deepEqual([reqButton($, 'session:g1').getAttribute('aria-expanded'), reqButton($, 'session:g2').getAttribute('aria-expanded')], ['true', 'false']);
  // The buddy leaves the office: the panel goes, and its menu with it.
  const snap = liveSnapshot(Date.now(), { chats: 2 });
  snap.companions.items = [];
  app._ingest(snap);
  assert.equal($('sidepanel').hidden, true);
  assert.equal($('reqMenu').hidden, true);
  assert.equal(app.reqMenu, null);
});

// ── The window ──

test('More → 需求, the first of all: says how many there are; opens the whole window, a card for each; Esc closes it', async () => {
  assert.equal(MORE_ITEMS[0], 'requirements');
  for (const [t, label, state, now] of [[zh, '需求', '2 个', '现在：2 个需求'], [en, 'Requirements', '2', 'Now: 2 requirements']]) {
    const it = menuItem('requirements', { reqs: 2 }, t);
    assert.deepEqual([it.label, it.role, it.checked, it.state], [label, 'menuitem', null, state]);
    const tip = chipTip('requirements', { reqs: 2 }, t);
    assert.equal(tip.now, now);
    assert.equal(it.title, [tip.body, tip.now, tip.click].join('\n'));
  }
  assert.equal(chipTip('requirements', { reqs: 1 }, en).now, 'Now: 1 requirement');
  assert.equal(menuItem('requirements', {}, zh).state, '0 个');
  const page = openPage();
  const { $, click, press, doc } = page;
  const app = await office(page, { demo: true });
  click($('moreToggle'));
  const it = $('moreMenu').querySelector('[data-item="requirements"]');
  assert.deepEqual([it.querySelector('.menu-label').textContent, it.querySelector('.menu-state').textContent], ['需求', '4 个']);
  assert.ok(it.querySelector('svg.chip-svg'), 'its own icon');
  assert.equal($('moreMenu').querySelector('[data-item]').dataset.item, 'requirements');
  click(it);
  assert.equal($('moreMenu').hidden, true);
  assert.equal($('reqLayer').hidden, false);
  assert.deepEqual(['topbar', 'stage', 'sidepanel'].map((id) => $(id).inert), [true, true, true], 'the office behind it');
  assert.equal(doc.activeElement, $('reqClose'));
  assert.deepEqual([$('reqDialog').getAttribute('role'), $('reqDialog').getAttribute('aria-modal'), $('reqDialog').className], ['dialog', 'true', 'look wb-window is-full']);
  assert.equal($('reqTitle').textContent, '需求');
  assert.deepEqual(about(page), ['写清楚要做什么，派给伙伴、群聊或会话，也可以把正在做它的会话归进来。做完的先到「待验收」，你点了「验收」才算完成。', '4 个没完成 · 演示数据，不会保存']);
  assert.equal($('reqClose').getAttribute('aria-label'), zh('a11y_close'));
  const cards = $('reqList').querySelectorAll('.req-card');
  assert.deepEqual(cards.map((c) => [c.querySelector('.req-name').textContent, c.classList.contains('is-group')]), [['暗色主题上线', false], ['宣传视频', false], ['订单导出支持筛选', false], ['活动报名页改版', true]], 'the group chats last');
  // Who of it is in the office: status dot, title, where, what it is at, 「移出」.
  const members = cards[0].querySelectorAll('.req-member');
  assert.deepEqual(members.map((m) => ['.req-member-title', '.req-member-where', '.req-state'].map((s) => m.querySelector(s).textContent)),
    [['生成颜色对比报告', 'design-tokens', '在忙'], ['暗色主题调色板', 'office-buddies', '等你'], ['截图换新', 'docs-site', '安静']]);
  assert.deepEqual(members.map((m) => m.querySelector('.req-dot').className.split(' ')[1]), app.bench.reqs.flat().filter((r) => r.req && r.req.id === 'demodark').map((r) => r.status));
  assert.deepEqual(cards[1].querySelectorAll('.req-members .req-member-where').map((w) => w.textContent), ['office-buddies', '工作室 Mac', '工作室 Mac'], 'another computer by its name');
  const out = ctl(cards[0], 'out', 'task:demo-t3');
  assert.deepEqual([out.textContent, out.getAttribute('aria-label')], ['移出', '把「暗色主题调色板」移出「暗色主题上线」']);
  const add = ctl(cards[0], 'add');
  assert.deepEqual([add.textContent, add.getAttribute('aria-label')], ['添加会话', '往「暗色主题上线」添加会话']);
  assert.equal($('reqEmpty').hidden, true);
  press('Escape');
  assert.equal($('reqLayer').hidden, true);
  assert.deepEqual(['topbar', 'stage', 'sidepanel'].map((id) => $(id).inert), [false, false, false]);
  assert.equal(doc.activeElement, $('moreToggle'));
  // In English.
  const other = openPage();
  const app2 = await office(other, { demo: true, lang: 'en' });
  app2.bench.open();
  assert.deepEqual([other.$('reqTitle').textContent, about(other)[1]], ['Requirements', '4 not done · demo data, not saved']);
  assert.deepEqual(other.$('reqList').querySelectorAll('.req-name').slice(0, 2).map((n) => n.textContent), ['Dark theme launch', 'Promo video']);
  const make = other.$('reqTop').querySelector('[data-role="new"]');
  assert.deepEqual([make.textContent, make.getAttribute('aria-label')], ['New', 'New requirement']);
  assert.deepEqual(other.$('reqBody').querySelectorAll('.req-sec-fold').map((b) => b.textContent.trim()), ['To review 4', 'In progress 6', 'Done 10'], 'every conversation of the group chats counted');
  app2.bench.close();
});

test('nothing opens over the whole window: the search refuses while it is open, and it while the search is; over the docked one it does', async () => {
  const page = openPage();
  const { $ } = page;
  const app = await office(page, { demo: true });
  app.bench.open('reqs', { whole: true });
  assert.equal(app._openSearch(), false);
  assert.equal($('searchLayer').hidden, true);
  app.bench.close();
  app.searchOpen = true;
  app.bench.open();
  assert.equal(app.bench.size, '');
  app.searchOpen = false;
  app.bench.open();
  assert.equal(app.bench.size, 'dock');
  assert.equal(app._openSearch(), true);
  assert.equal($('app').inert, true, 'the docked window behind it too: it is part of the page');
  assert.ok($('app').contains($('reqLayer')));
  app._closeSearch();
  assert.equal(app.bench.size, 'dock');
});

test('never a write that would leave /kv bigger than the title-bar view can write back: kept in the page, said; one taking some out always goes', async () => {
  const page = openPage();
  const filler = 'x'.repeat(59700);
  const kv = kvStore({ filler, requirements: [stored('aaaa1111', '风筝节', ['task:k1'])] });
  const app = await office(page, { kv });
  app._reqOp({ kind: 'add', id: 'bbbb2222', name: '一个很长的需求名字'.repeat(4), members: ['task:k2', 'task:k3', 'session:s1', 'session:g1'], now: Date.now() });
  await app._reqsSaved();
  assert.equal(kv.puts, 0, 'not written');
  assert.deepEqual(names(app).length, 2, 'kept in the page');
  assert.equal(page.$('notice').hidden, false);
  assert.equal(page.$('notice').textContent, '插件的存储满了，这次的需求改动没有保存。删掉一些需求或形象再试。');
  assert.equal(app.reqUnsaved.length, 1, 'tried again with the next change');
  // Taking some out: written, with the change before it as far as it fits.
  app._reqOp({ kind: 'remove', id: 'bbbb2222' });
  app._reqOp({ kind: 'remove', id: 'aaaa1111' });
  await app._reqsSaved();
  assert.equal(kv.puts, 1);
  assert.deepEqual(kv.value.requirements, []);
  assert.equal(kv.value.filler, filler, 'the rest as it was');
  assert.deepEqual(app.reqUnsaved, []);
});

test('the window with real data: kept on this computer; ones not in the office now counted; none at all, a line and the button', async () => {
  const page = openPage();
  const { $ } = page;
  const kv = kvStore({ requirements: [stored('aaaa1111', '风筝节', ['task:k1', 'task:gone1', 'session:gone2'])] });
  const app = await office(page, { kv });
  app.bench.open();
  await settle();
  assert.equal(about(page)[1], '1 个没完成 · 只存在这台电脑上');
  const card = cardOf($, 'aaaa1111');
  assert.equal(card.querySelectorAll('.req-member').length, 1);
  assert.equal(card.querySelector('.req-muted').textContent, '另有 2 个现在不在办公室里');
  app._reqOp({ kind: 'remove', id: 'aaaa1111' });
  assert.equal($('reqEmpty').hidden, false);
  assert.equal($('reqEmpty').textContent, '还没有需求新建需求');
  assert.equal($('reqList').children.length, 0);
  const top = $('reqTop').querySelector('[data-role="new"]');
  assert.deepEqual([top.textContent, top.getAttribute('aria-label')], ['新建', '新建需求']);
  // One with nothing in it asks what it is about.
  app._reqOp({ kind: 'add', id: 'bbbb2222', name: '空的', now: Date.now() });
  assert.deepEqual([cardOf($, 'bbbb2222').querySelector('.req-muted'), cardOf($, 'bbbb2222').querySelector('.req-text').textContent], [null, '写需求内容…']);
  app.bench.close();
});

test('behind a card\'s ⋯: edited, recoloured, deleted in two steps, by mouse and by the keyboard; a member taken out', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const page = openPage();
  const { $, click, press, doc } = page;
  const app = await office(page, { demo: true });
  app.bench.open();
  const dark = () => cardOf($, 'demodark');
  const more = (card) => click(ctl(card, 'menu'));
  const start = app.ops.length;
  const ops = () => app.ops.slice(start);
  more(dark());
  assert.equal(ctl(dark(), 'menu').getAttribute('aria-label'), '「暗色主题上线」：更多');
  assert.equal(ctl(dark(), 'menu').getAttribute('aria-expanded'), 'true');
  assert.equal(doc.activeElement, item($, 'only'), 'its first item');
  assert.equal(item($, 'edit').textContent, '编辑');
  press('Escape');
  assert.equal(item($, 'edit'), null);
  assert.equal(doc.activeElement, ctl(dark(), 'menu'), 'Esc: back on ⋯');
  assert.equal($('reqLayer').hidden, false);
  // Colour: the six in the same menu, the one it has checked; the arrows go round; one picked is a colour op.
  assert.equal(dark().getAttribute('style'), `--req:${REQ_HEX.teal}`);
  more(dark());
  const colors = () => $('reqDialog').querySelectorAll('.wb-pop [data-role="pick-color"]');
  assert.deepEqual(colors().map((c) => [c.dataset.color, c.getAttribute('aria-checked'), c.getAttribute('aria-label')]), [['teal', 'true', '青绿'], ['rose', 'false', '玫红'], ['olive', 'false', '橄榄绿'], ['cyan', 'false', '湖蓝'], ['brown', 'false', '棕色'], ['plum', 'false', '梅紫']]);
  assert.equal($('reqDialog').querySelector('.wb-colors').getAttribute('aria-label'), '选颜色');
  press('ArrowRight');
  assert.equal(doc.activeElement, item($, 'edit'));
  press('ArrowRight');
  assert.equal(doc.activeElement.dataset.color, 'teal');
  press('ArrowRight');
  assert.equal(doc.activeElement.dataset.color, 'rose');
  for (let i = 0; i < 4; i++) press('ArrowLeft');
  assert.equal(doc.activeElement.dataset.role, 'delete', 'round to the last');
  press('Escape');
  assert.deepEqual(ops(), [], 'Esc: no change');
  more(dark());
  click($('reqTitle'));
  assert.equal(item($, 'edit'), null, 'a click elsewhere closes it');
  more(dark());
  press('End');
  press('ArrowUp');
  press('ArrowUp');
  press('Enter');
  assert.deepEqual(ops(), [{ kind: 'color', id: 'demodark', color: 'plum' }]);
  assert.equal(item($, 'edit'), null);
  assert.equal(doc.activeElement, ctl(dark(), 'menu'));
  assert.equal(dark().getAttribute('style'), `--req:${REQ_HEX.plum}`);
  // Out: one member taken out (an assign to none), the focus on the next one's 「移出」.
  click(ctl(dark(), 'out', 'task:demo-t3'));
  assert.deepEqual(app.ops.at(-1), { kind: 'assign', entityId: 'task:demo-t3', id: null });
  assert.deepEqual(dark().querySelectorAll('.req-member-title').map((x) => x.textContent), ['生成颜色对比报告', '截图换新']);
  assert.equal(doc.activeElement, ctl(dark(), 'out', 'task:demo-t15'));
  assert.equal($('reqNote').textContent, '「暗色主题调色板」移出了「暗色主题上线」');
  // 「确认删除」 for a moment, then back; pressed again in time, the requirement goes.
  const promo = () => cardOf($, 'demopromo');
  const del = () => item($, 'delete');
  more(promo());
  assert.deepEqual([del().textContent, del().getAttribute('aria-label')], ['删除', '删除「宣传视频」']);
  click(del());
  assert.deepEqual([del().textContent, del().getAttribute('aria-label'), del().classList.contains('is-asked')], ['确认删除', '确认删除「宣传视频」（里面的会话不受影响）', true]);
  assert.equal(doc.activeElement, del(), 'the focus stays on it');
  const before = app.ops.length;
  t.mock.timers.tick(4000);
  assert.equal(del().textContent, '删除', 'not pressed again: back');
  assert.equal(app.ops.length, before);
  click(del());
  press('Escape');
  assert.equal(del(), null, 'Esc takes it back');
  assert.equal($('reqLayer').hidden, false);
  more(promo());
  assert.equal(del().textContent, '删除');
  click(del());
  click(del());
  assert.deepEqual(app.ops.at(-1), { kind: 'remove', id: 'demopromo' });
  assert.equal(promo(), null);
  assert.equal(doc.activeElement, ctl(cardOf($, 'demoexport'), 'menu'), 'the focus on the next card');
  assert.equal($('reqNote').textContent, '删掉了需求「宣传视频」');
});

test('the filter on the page: requirements by name, conversations by title and place; Esc empties it, a new one too; a card being changed stays', async () => {
  const page = openPage();
  const { $, click, press, type, doc } = page;
  const app = await office(page, { demo: true });
  app.bench.open();
  const shown = () => $('reqBody').querySelectorAll('.req-card').map((c) => [c.dataset.req, c.querySelectorAll('.req-member').length]);
  const all = shown();
  const find = () => $('reqTop').querySelector('[data-role="find"]');
  // In a narrow bar in a box under it, over the page.
  const out = () => $('reqTop').classList.contains('mc-find-out');
  assert.equal(out(), false);
  press('f', { meta: true });
  assert.equal(doc.activeElement === find(), true, '⌘F in the window');
  assert.equal(out(), true);
  type('调色');
  assert.deepEqual(shown(), [['demodark', 1]], 'the one conversation of it');
  assert.equal($('reqList').querySelector('.req-member-title').textContent, '暗色主题调色板');
  assert.equal($('reqList').querySelector('.req-muted'), null, 'the others are no reason to say that they are gone');
  press('Escape');
  assert.deepEqual([shown(), out()], [all, false]);
  assert.equal($('reqLayer').hidden, false);
  // The button opens it and closes it, its keys as well, and so does 「取消」.
  const role = (r) => $('reqTop').querySelector(`[data-role="${r}"]`);
  click(role('find-open'));
  type('调');
  click(role('find-open'));
  assert.deepEqual([shown(), out(), find().value, doc.activeElement.dataset.role], [all, false, '', 'find-open']);
  press('f', { ctrl: true });
  type('调');
  press('f', { ctrl: true });
  assert.deepEqual([out(), find().value], [false, '']);
  click(role('find-open'));
  type('调');
  click(role('find-end'));
  assert.deepEqual([shown(), out()], [all, false]);
  // Begun in the field itself, as in a wide bar: erased again, it is there for other words.
  click(find());
  type('调');
  find().select();
  page.put(find(), '');
  assert.deepEqual([shown(), out()], [all, true]);
  click(role('find-end'));
  click(role('find-open'));
  type('宣传');
  assert.deepEqual(shown(), [['demopromo', all.find(([id]) => id === 'demopromo')[1]]], 'found by its name: all of it');
  click($('reqTop').querySelector('[data-role="clear"]'));
  assert.deepEqual([shown(), find().value], [all, '']);
  type('没有这个');
  assert.equal($('reqEmpty').textContent, '没有对得上的会话');
  // By what it is about, and by whom it was handed to.
  for (const [words, id] of [['竖版', 'demopromo'], ['豆豆', 'demologs']]) {
    find().select();
    page.put(find(), words);
    assert.equal(shown()[0][0], id, words);
  }
  click($('reqTop').querySelector('[data-role="new"]'));
  type('旅行');
  press('Enter');
  assert.deepEqual([find().value, out()], ['', false]);
  assert.equal(shown().length, all.length + 1);
  click(ctl(cardOf($, 'demodark'), 'add'));
  click(role('find-open'));
  type('宣传');
  assert.deepEqual(shown().map(([id]) => id), ['demodark', 'demopromo'], 'conversations are being picked for the first');
});

test('the search of a narrow window floats over the page: nothing under it moves before there are words, what was found starts below its box, and afterwards the page is where it was', async () => {
  const page = openPage();
  const { $, click, press, type } = page;
  const app = await office(page, { demo: true });
  app.bench.open();
  const body = $('reqBody');
  const role = (r) => $('reqTop').querySelector(`[data-role="${r}"]`);
  const field = role('find');
  const narrow = (rule) => rule.includes('mcbar');
  // All that the stylesheet has for the page, what stands in it and what it stands in, but for where a focus is brought to.
  const parts = () => body.children.filter((el) => !el.hidden).flatMap((el) => [el, ...el.children, ...el.children.flatMap((x) => x.children)]);
  const look = () => [body, ...parts(), body.parentNode, $('reqTop').parentNode].map((el) => {
    const { 'scroll-padding-top': _, ...rest } = styleOf(el, narrow);
    for (const [name, value] of Object.entries(rest)) if (value.includes('var(--find')) rest[name] = pixels(el, value);
    return rest;
  });
  const px = (el, ...names) => { const style = styleOf(el, narrow); return names.reduce((sum, name) => sum + pixels(el, style[name]), 0); };
  // As high as the stylesheet has it, which is what the search goes by.
  const box = $('reqTop').querySelector('.mc-find-box');
  $('reqTop').classList.add('mc-find-out');
  const high = px(box, 'padding-top', 'padding-bottom', 'border-top-width', 'border-bottom-width') + px(box.children[0], 'height');
  $('reqTop').classList.remove('mc-find-out');
  Object.defineProperty(box, 'offsetHeight', { value: high });
  const foot = () => parseFloat($('reqTop').style['--find-y']) + high;
  const first = () => {
    const top = body.children.find((el) => !el.hidden);
    return px(body, 'margin-top', 'border-top-width', 'padding-top') + px(top, 'margin-top');
  };
  const before = look();
  assert.equal(first(), 16);
  const still = (what, at = 90) => {
    assert.deepEqual(look(), before, what);
    assert.equal(body.scrollTop, at, `${what}: scrolled as far`);
  };
  body.scrollTop = 90;
  click(role('find-open'));
  still('opened');
  assert.ok(first() < foot(), 'it lies over the first card until then');
  assert.ok(px(body, 'scroll-padding-top') >= foot(), 'what the focus goes to is brought from under it');
  type('  ');
  still('no words yet');
  type('调');
  assert.ok(first() >= foot() + 8, `the first card at ${first()}, the box down to ${foot()}`);
  assert.equal(body.scrollTop, 0, 'and in sight');
  body.scrollTop = 40;
  type('色');
  assert.equal(body.scrollTop, 0, 'other words, another first card');
  body.scrollTop = 40;
  type(' ');
  app.bench.draw('sync');
  assert.equal(body.scrollTop, 40, 'the same words: left alone');
  field.select();
  page.put(field, '');
  still('erased');
  assert.equal($('reqTop').classList.contains('mc-find-out'), true);
  type('没有这个');
  assert.ok(first() >= foot() + 8, 'nothing found: that is to be read as well');
  click(role('clear'));
  still('cleared');
  for (const [how, close] of [['「取消」', () => click(role('find-end'))], ['Escape', () => press('Escape')], ['its keys', () => press('f', { meta: true })], ['its button', () => click(role('find-open'))]]) {
    if (!$('reqTop').classList.contains('mc-find-out')) click(role('find-open'));
    type('调');
    close();
    assert.equal($('reqTop').classList.contains('mc-find-out'), false, how);
    still(how);
  }
  // A wide bar has the field in it: there is no box to keep clear of.
  role('find-open').getClientRects = () => [];
  click(field);
  type('调');
  assert.equal(first(), 16);
});

test('a conversation leads to its desk: beside the docked window, or with the whole one out of the way; a buddy\'s chat to the buddy', async () => {
  const page = openPage();
  const { $, click } = page;
  const kv = kvStore({ requirements: [stored('aaaa1111', '风筝节', ['task:k1', 'session:g1'])] });
  const app = await office(page, { kv });
  app.bench.open();
  await settle();
  const desk = (id) => ctl(cardOf($, 'aaaa1111'), 'desk', id);
  for (const id of ['task:k1', 'session:g1']) click(ctl(cardOf($, 'aaaa1111'), 'member', id));
  assert.equal(app.selectedId, null, 'opening the row goes nowhere');
  click(desk('task:k1'));
  assert.deepEqual([app.selectedId, app.bench.size], ['task:k1', 'dock']);
  click($('wbSize'));
  assert.equal(app.bench.size, 'full');
  click(desk('session:g1'));
  assert.deepEqual([app.selectedId, app.bench.size], ['companion:b1', 'dock'], 'beside the office again');
  page.win.innerWidth = 800;
  app.bench.fit();
  assert.equal(app.bench.size, 'full');
  click(desk('task:k1'));
  assert.deepEqual([app.selectedId, app.bench.size], ['task:k1', ''], 'no room beside it: folded away');
});

test('beside the office a card pointed at lights its desks; in the whole window it does not', async () => {
  const page = openPage();
  const { $ } = page;
  const app = await office(page, { demo: true });
  const lit = () => app.renderer.lastState.reqPreview;
  const over = (id) => cardOf($, id).querySelector('.req-name').dispatchEvent({ type: 'pointerover', bubbles: true });
  app.bench.open();
  over('demodark');
  assert.equal(lit(), 'demodark');
  $('reqBody').dispatchEvent({ type: 'pointerleave' });
  assert.equal(lit(), null);
  over('demopromo');
  app.bench.close();
  app._paint();
  assert.equal(lit(), null, 'not once it is folded away');
  app.bench.open('reqs', { whole: true });
  over('demodark');
  assert.equal(lit(), null);
});

test('「＋ 添加会话」: what the office has, by area, to tick; a filter by title; one in another requirement says which and moves when ticked; 完成 is one members op', async () => {
  const page = openPage();
  const { $, click, press, type, fire, doc } = page;
  const kv = kvStore({ requirements: [stored('aaaa1111', '风筝节', ['task:k1']), stored('bbbb2222', '读书会', ['session:s1', 'task:gone'], 'rose')] });
  const app = await office(page, { kv });
  app.bench.open();
  await settle();
  const card = () => cardOf($, 'aaaa1111');
  const open = () => {
    click(ctl(card(), 'add'));
    assert.equal(doc.activeElement, ctl(card(), 'search'));
  };
  const rows = () => card().querySelectorAll('.req-pick-group').map((g) => [g.querySelector('.req-pick-where').textContent, g.querySelectorAll('.req-pick-row').map((r) => r.querySelector('.req-pick-title').textContent + (r.querySelector('input').hasAttribute('checked') ? ' ✓' : ''))]);
  const box = (id) => card().querySelectorAll('[data-role="tick"]').find((b) => b.dataset.member === id);
  const tick = (id, on) => {
    box(id).checked = on;
    fire(box(id), 'change');
  };
  open();
  const s = ctl(card(), 'search');
  assert.deepEqual([s.getAttribute('type'), s.getAttribute('placeholder'), s.getAttribute('aria-label')], ['search', '按标题筛选', '按标题筛选会话']);
  assert.equal(card().querySelector('.req-picker').getAttribute('aria-label'), '放进「风筝节」的会话');
  assert.deepEqual(rows(), [
    ['小葵', ['羽毛球群：周末约场']],
    ['kite-tracker', ['尾翼配色', '风筝线长度计算 ✓', '起飞时间表']],
    ['零散会话', ['读书会选书']],
    ['画室 Mac（其他电脑）', ['合成延时视频']],
  ]);
  // One in another requirement says which, after its title.
  const other = box('session:s1').parentNode.querySelector('.req-pick-other');
  assert.equal(other.getAttribute('style'), `--req:${REQ_HEX.rose}`);
  assert.equal(other.textContent, '现在在「读书会」读书会');
  assert.equal(other.querySelector('.sr-only').textContent, '现在在「读书会」');
  assert.equal(box('task:k1').parentNode.querySelector('.req-pick-other'), null, 'not for its own');
  // The filter, as it is typed; Esc in it empties it first.
  type('风筝');
  assert.deepEqual(rows(), [['kite-tracker', ['风筝线长度计算 ✓']]]);
  assert.equal(doc.activeElement, ctl(card(), 'search'), 'the field stays as it is');
  type('不在这里');
  assert.equal(card().querySelector('.req-picker-rows').textContent, '没有对得上的会话');
  press('Escape');
  assert.equal(ctl(card(), 'search').value, '');
  assert.equal(rows().length, 4);
  // 取消 forgets the ticks.
  tick('session:s1', true);
  click(ctl(card(), 'pick-cancel'));
  assert.equal(card().querySelector('.req-picker'), null);
  assert.equal(doc.activeElement, ctl(card(), 'add'));
  assert.deepEqual(app.ops, []);
  // Ticked: the chat and the other requirement's conversation; the task unticked; a filter hides some meanwhile.
  open();
  assert.equal(box('session:s1').hasAttribute('checked'), false, 'from what it has again');
  tick('session:s1', true);
  tick('session:g1', true);
  tick('task:k1', false);
  type('读书');
  assert.deepEqual(rows(), [['零散会话', ['读书会选书 ✓']]]);
  click(ctl(card(), 'pick-done'));
  assert.equal(app.ops.length, 1, 'one op');
  assert.deepEqual(app.ops[0], {
    kind: 'members',
    id: 'aaaa1111',
    want: ['session:g1', 'session:s1'],
    listed: ['session:g1', 'task:k2', 'task:k1', 'task:k3', 'session:s1', 'session:dev9::r1'],
  });
  assert.deepEqual(app.reqs.map((q) => q.members), [[key('session:g1'), key('session:s1')], [key('task:gone')]], 'moved out of the other; the one not in the office stays');
  assert.equal(card().querySelector('.req-picker'), null);
  assert.equal(doc.activeElement, ctl(card(), 'add'));
  assert.equal($('reqNote').textContent, '「风筝节」里现在有 2 个会话');
  assert.deepEqual(card().querySelectorAll('.req-member-title').map((x) => x.textContent), ['羽毛球群：周末约场', '读书会选书']);
  assert.deepEqual(card().querySelectorAll('.req-member-where').map((x) => x.textContent), ['小葵', '零散会话'], 'a buddy\'s chat by the buddy');
  await app._reqsSaved();
  assert.equal(kv.puts, 1, 'one write');
  assert.deepEqual(kv.value.requirements, app.reqs);
  await settle(); // the picker opened again reads what is stored first
  // Taken out while the picker is open (or by another page): 完成 does not put it back.
  open();
  assert.equal(box('session:s1').hasAttribute('checked'), true);
  click(ctl(card(), 'out', 'session:s1'));
  assert.equal(box('session:s1').hasAttribute('checked'), false, 'its box follows');
  tick('task:k3', true);
  click(ctl(card(), 'pick-done'));
  assert.deepEqual(app.ops.at(-1).want, ['session:g1', 'task:k3']);
  assert.deepEqual(app.reqs[0].members, [key('session:g1'), key('task:k3')]);
  // Esc with nothing typed closes the picker, then the window.
  open();
  press('Escape');
  assert.equal(card().querySelector('.req-picker'), null);
  press('Escape');
  assert.equal($('reqLayer').hidden, true);
  assert.equal(app.ops.length, 3);
});

// ── The hover card and the renderer ──

test('the hover card: under a thin line, each requirement in its colour and the others of it in the office; nothing else changes', async () => {
  const page = openPage();
  const { $ } = page;
  const kv = kvStore({ requirements: [stored('aaaa1111', '风筝节', ['task:k1', 'task:k2', 'session:s1', 'session:g1']), stored('bbbb2222', '读书会', ['session:dev9::r1'], 'rose')] });
  const app = await office(page, { kv });
  const card = (id) => {
    app._setHover(null);
    app._setHover(id);
    return $('hovercard');
  };
  let c = card('task:k1');
  const part = c.querySelector('.hc-reqs');
  assert.ok(part, 'the last part');
  assert.equal(c.children.at(-1), part);
  assert.deepEqual(part.querySelectorAll('.hc-req').map((r) => [r.getAttribute('style'), r.querySelector('.hc-req-name').textContent, r.querySelector('.hc-meta').textContent]), [[`--req:${REQ_HEX.teal}`, '需求「风筝节」', '和 小葵、尾翼配色、读书会选书 一起']]);
  assert.ok(part.querySelector('.hc-req-name .req-swatch'));
  // The rest of the card is what it is without any.
  const full = app._cardHtml(app.model.entities.get('task:k1'));
  const view = app.reqView;
  app.reqView = null;
  const plain = app._cardHtml(app.model.entities.get('task:k1'));
  app.reqView = view;
  assert.equal(full, plain + full.slice(full.indexOf('<div class="hc-reqs">')));
  assert.ok(!plain.includes('hc-reqs'));
  // A buddy: the requirements of its chats; the buddy is not among the others.
  c = card('companion:b1');
  assert.deepEqual(c.querySelectorAll('.hc-req').map((r) => [r.querySelector('.hc-req-name').textContent, r.querySelector('.hc-meta').textContent]), [['需求「风筝节」', '和 尾翼配色、风筝线长度计算、读书会选书 一起']]);
  // The only one of it in the office: no line about others.
  c = card('session:dev9::r1');
  assert.deepEqual(c.querySelectorAll('.hc-req').map((r) => [r.querySelector('.hc-req-name').textContent, r.querySelector('.hc-meta')]), [['需求「读书会」', null]]);
  // In none: no part.
  assert.equal(card('task:k3').querySelector('.hc-reqs'), null);
  // More than three others: three by name, then how many in all.
  app._reqOp({ kind: 'assign', entityId: 'task:k3', id: 'aaaa1111' });
  assert.equal(card('task:k1').querySelector('.hc-req .hc-meta').textContent, '和 小葵、尾翼配色、起飞时间表 等 4 个一起');
  app.lang = 'en';
  app.t = en;
  assert.equal(card('task:k1').querySelector('.hc-req .hc-meta').textContent, 'With 4 others, including 小葵, 尾翼配色 and 起飞时间表');
  assert.equal(card('session:dev9::r1').querySelector('.hc-req-name').textContent, 'Requirement "读书会"');
});

test('the hover card names two requirements at most, then how many more', () => {
  const now = Date.now();
  const model = buildModel(liveSnapshot(now, { chats: 3 }), { now });
  const list = [stored('aaaa1111', '一', ['session:g1']), stored('bbbb2222', '二', ['session:g2'], 'rose'), stored('cccc3333', '三', ['session:g3', 'task:k1'], 'olive')];
  const view = requirementView(list, model.entities);
  const page = openPage();
  const el = page.doc.createElement('div');
  el.innerHTML = reqHoverHtml(view, model, 'companion:b1', zh, 'zh');
  assert.deepEqual(el.querySelectorAll('.hc-req-name').map((x) => x.textContent), ['需求「一」', '需求「二」']);
  assert.equal(el.querySelector('.hc-reqs').children.at(-1).textContent, '还有 1 个需求');
  el.innerHTML = reqHoverHtml(view, model, 'companion:b1', en, 'en');
  assert.equal(el.querySelector('.hc-reqs').children.at(-1).textContent, '1 more requirement');
  assert.equal(reqHoverHtml(view, model, 'task:k2', zh, 'zh'), '', 'in none');
  assert.equal(reqHoverHtml(null, model, 'task:k1', zh, 'zh'), '');
  // A name with markup in it stays words.
  const odd = requirementView([stored('dddd4444', '<b>x</b>', ['task:k2'])], model.entities);
  el.innerHTML = reqHoverHtml(odd, model, 'task:k2', zh, 'zh');
  assert.equal(el.querySelector('b'), null);
  assert.equal(el.querySelector('.hc-req-name').textContent, '需求「<b>x</b>」');
});

test('the renderer is handed the requirements with every frame: the view made when the model or the list changes, not per frame; none without a model', async () => {
  assert.equal(new App({ mode: 'plugin' }).reqView, null);
  const page = openPage();
  const kv = kvStore({ requirements: [stored('aaaa1111', '风筝节', ['task:k1', 'session:g1'])] });
  const app = await office(page, { kv });
  app._paint();
  const first = app.renderer.lastState.reqs;
  assert.equal(first, app.reqView);
  assert.deepEqual(first.members.get('aaaa1111'), ['companion:b1', 'task:k1']);
  assert.equal(first.byEntity.get('session:g1').id, 'aaaa1111');
  app._paint();
  app._paint();
  assert.equal(app.renderer.lastState.reqs, first, 'the same view, frame after frame');
  app._ingest(liveSnapshot(Date.now()));
  app._paint();
  const second = app.renderer.lastState.reqs;
  assert.notEqual(second, first, 'a new model: made again');
  app._reqOp({ kind: 'assign', entityId: 'task:k2', id: 'aaaa1111' });
  const third = app.renderer.lastState.reqs;
  assert.notEqual(third, second, 'a change: drawn at once, with a new view');
  assert.deepEqual(third.members.get('aaaa1111'), ['companion:b1', 'task:k2', 'task:k1']);
  // The demo's in the demo.
  app._toggleDemo();
  app._paint();
  assert.deepEqual(app.renderer.lastState.reqs.list.map((q) => q.id), ['demologs', 'demodark', 'demopromo', 'demoexport']);
});

test('every word of it in both languages', () => {
  const page = fs.readdirSync(new URL('../../src/workbench/', import.meta.url)).filter((f) => f.endsWith('.js')).map((f) => fs.readFileSync(new URL(`../../src/workbench/${f}`, import.meta.url), 'utf8')).join('\n');
  const named = [...new Set([...page.matchAll(/['"`]((?:reqs|wb|only)_\w+)/g)].map((m) => m[1]))];
  const ends = { reqs_color_: REQ_COLORS, reqs_n_: ['running', 'awaiting', 'error'], reqs_is_: ['running', 'awaiting', 'error', 'done', 'idle', 'offline'], reqs_part_: ['review', 'open', 'done'],
    reqs_who_: ['title', 'buddy', 'group', 'chat'], reqs_may_: ['ask', 'auto', 'bypassPermissions'], reqs_mayBe_: ['ask', 'auto', 'bypassPermissions'], wb_allOf_: ['reqs', 'issues'] };
  const keys = named.flatMap((k) => (k.endsWith('_') ? ends[k].map((x) => k + x) : [k]));
  assert.ok(keys.length > 120);
  for (const lang of ['zh-CN', 'en']) for (const k of keys) assert.ok(hasString(lang, k) || hasString(lang, k + '_one'), `${lang} ${k}`);
  assert.deepEqual(['reqs_assign', 'reqs_change', 'reqs_newMenu', 'reqs_none', 'reqs_namePlaceholder', 'reqs_create', 'reqs_cancel', 'reqs_done', 'reqs_remove', 'reqs_delete', 'reqs_confirm', 'reqs_add'].map((k) => en(k)),
    ['Add to a requirement…', 'Change', '+ New requirement…', 'Not in a requirement', 'Name', 'Create', 'Cancel', 'OK', 'Remove', 'Delete', 'Confirm delete', 'Add conversations']);
  assert.deepEqual(['review', 'open', 'done'].map((k) => [zh('reqs_part_' + k), en('reqs_part_' + k)]), [['待验收', 'To review'], ['进行中', 'In progress'], ['已完成', 'Done']]);
  assert.equal(en('reqs_gone', { n: 3 }), '3 more not in the office now');
});
