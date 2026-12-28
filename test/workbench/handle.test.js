// The handle at the office's edge (workbench/handle.js) and its quick list. Driven on the page's real markup (test/helpers/minidom.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { App } from '../../src/app.js';
import { applyReqOp, requirementView } from '../../src/requirements/requirements.js';
import { THEMES } from '../../src/office/palette.js';
import { makeT } from '../../src/shared/i18n.js';
import { Renderer } from '../../src/office/render.js';
import { openPage, stubRenderer } from '../helpers/minidom.js';
import { connectedOffice, office as boardOffice, flush } from '../helpers/boardoffice.js';

const MIN = 60000;

/** A made-up office: a project with three tasks and a conversation. */
function liveSnapshot(now) {
  return {
    v: 1,
    observedAt: now,
    companions: { state: 'ok', items: [] },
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
    sessions: { state: 'ok', items: [{ id: 's1', title: '读书会选书', phase: 'idle', agentKind: 'cc', lastActivityAt: now - 10 * MIN }] },
  };
}

/** The office on the page's markup, its requirements bound; on demo data, or on the made-up office. */
function office(page, { demo = false } = {}) {
  const app = new App({ mode: 'plugin' });
  app.lang = 'zh-CN';
  app.t = makeT('zh-CN');
  app.canvas = page.$('office');
  app.renderer = Object.assign(stubRenderer(), { drawBrand() {} });
  app.theme = THEMES.light;
  app.kvFetch = null;
  app._savePrefs = async () => {};
  app.sounds = { play() {}, unlock() {} };
  app.prefs.demo = demo;
  app._bindMenu();
  app._bindTips();
  app._bindReqs();
  if (demo) app._useDemo();
  else app._ingest(liveSnapshot(Date.now()));
  app._renderChrome();
  return app;
}
/** Requirements made on the made-up office, as the window makes them. */
function make(app, n, members = []) {
  for (let i = 0; i < n; i++) app._reqOp({ kind: 'add', id: 'req' + String(i).padStart(4, '0'), name: '需求' + (i + 1), now: i + 1, members: i === 0 ? members : [] });
}
const ev = (type, extra = {}) => ({ type, pointerType: 'mouse', ...extra });
const rows = ($) => $('wbQuick').querySelectorAll('[data-req-peek]');
const issues = ($) => $('wbQuick').querySelectorAll('[data-issue-peek]');
const point = ($, extra) => $('wbHandle').dispatchEvent(ev('pointerenter', extra));
/** What has the focus, in a word. */
const at = (doc) => {
  const el = doc.activeElement;
  const { place, reqPeek, issuePeek, peekDo, peekAll } = el.dataset;
  return el.id || place || reqPeek || (issuePeek && 'issue') || peekDo || (peekAll && 'all ' + peekAll) || el.tagName;
};

test('the requirements are at the edge even before there is one: a flag, then how many are in progress behind their mark, and in orange how many wait to be accepted', () => {
  const page = openPage();
  const { $ } = page;
  const app = office(page);
  const h = $('reqHandle');
  const numbers = () => h.querySelectorAll('em, i').map((x) => [x.textContent, x.localName === 'i']);
  assert.deepEqual([$('wbHandle').hidden, h.hidden, h.getAttribute('aria-label')], [false, false, '需求，进行中 0 个']);
  assert.ok(h.querySelector('svg'));
  assert.deepEqual(numbers(), [], 'no number while there is nothing to count');
  assert.equal($('mcHandle').hidden, true, 'no board, no part for its issues');
  point($);
  assert.deepEqual([rows($).length, $('wbQuick').querySelector('.wb-none').textContent], [0, '还没有需求']);
  assert.deepEqual($('wbQuick').querySelectorAll('[data-peek-do]').map((b) => b.textContent), ['新建需求'], 'nothing to search in yet');
  app.bench.handle.hide(false);
  make(app, 2);
  assert.deepEqual([numbers(), h.getAttribute('aria-label')], [[['2', false]], '需求，进行中 2 个']);
  assert.deepEqual(h.querySelectorAll('.wb-n').map((x) => [x.children[0].className, x.children[1].textContent]), [['req-swatch', '2']], 'the mark stands before the number');
  app._reqOp({ kind: 'add', id: 'over0001', name: '起飞', now: 9, members: ['task:k3'] });
  assert.deepEqual([numbers(), h.getAttribute('aria-label')], [[['2', false], ['1', true]], '需求，待验收 1 个，进行中 2 个']);
  app._reqOp({ kind: 'accept', ids: ['req0000', 'req0001'], now: Date.now() });
  assert.deepEqual(numbers(), [['1', true]]);
  app._switchLang('en');
  assert.equal(h.getAttribute('aria-label'), 'Requirements, 1 to review, 0 in progress');
});

test('switched off, the requirements leave the edge; the issues of the board stay there, and the keys go to them', async () => {
  const page = openPage();
  const { $ } = page;
  const app = office(page);
  make(app, 1);
  app._setPart('reqs', false);
  assert.equal($('wbHandle').hidden, true);
  app._setPart('reqs', true);
  assert.equal($('wbHandle').hidden, false);
  // With the board on.
  const v = await withIssues([['LAB-4', 'in_review']]);
  await v.app._setPart('reqs', false);
  assert.deepEqual([v.$('wbHandle').hidden, v.$('reqHandle').hidden, v.$('mcHandle').hidden], [false, true, false]);
  point(v.$);
  await settle();
  assert.deepEqual([v.$('wbQuick').querySelectorAll('section').map((x) => x.dataset.of), issues(v.$).length], [['issues'], 1]);
  assert.deepEqual(v.$('wbQuick').querySelectorAll('hr').length, 1, 'a line only between two parts');
  v.app.bench.handle.hide(true);
  assert.equal(at(v.doc), 'mcHandle', 'back on what is there');
  // More opens their page all the same, and closing it leads to what there is.
  v.app.bench.open('reqs');
  assert.equal(v.app.bench.page, 'reqs');
  v.app.bench.close(true);
  assert.equal(at(v.doc), 'mcHandle');
});

test('the office is told where the handle lies over it, for its bubbles to keep clear of it; nothing while there is none', () => {
  const page = openPage();
  const { $ } = page;
  const app = office(page);
  const told = () => { app._paint(); return app.renderer.lastState.handle; };
  $('wbHandle').getBoundingClientRect = () => ({ left: 0, top: 340, width: 30, height: 120 });
  app.canvas.getBoundingClientRect = () => ({ left: 12, top: -160, width: 900, height: 1400 }); // scrolled down
  assert.deepEqual(told(), { x: -12, y: 500, w: 30, h: 120 });
  app.bench.open();
  assert.equal(told(), null, 'its window is open');
  app.bench.close();
  assert.ok(told());
  app._setArrange(true);
  assert.equal(told(), null, 'while arranging');
});

/** As the page would measure it. */
const sized = (el, sizes) => { for (const [k, value] of Object.entries(sizes)) Object.defineProperty(el, k, { value, configurable: true }); };

/** The office with a stage of 1000 × 800, the handle 30 × 100 in it where its styles put it; `saved`: the fields of the settings written. */
function movable(page, at = null) {
  const { $ } = page;
  const app = office(page);
  const saved = [];
  app._savePrefs = async (field) => { saved.push(field); };
  app.prefs.reqHandleAt = at;
  const [box, stage] = [$('wbHandle'), $('stage')];
  stage.getBoundingClientRect = () => ({ left: 0, top: 50, width: 1000, height: 800 });
  // As in frame.css: from 8 px under the top to 8 px over the foot, in the middle until it is moved.
  box.getBoundingClientRect = () => {
    const y = box.classList.contains('is-moved') ? Number(box.style.getPropertyValue('--wb-y')) : 0.5;
    const left = box.classList.contains('is-held') ? parseFloat(box.style.left) || 0 : box.classList.contains('is-right') ? 970 : 0;
    return { left, top: 50 + 8 + (800 - 16 - 100) * y, width: 30, height: 100 };
  };
  sized($('scroller'), { offsetWidth: 1000, clientWidth: 1000 });
  app._renderChrome();
  const pointer = (type, x, y, extra = {}) => page.fire(type === 'pointerdown' ? $('reqHandle') : page.doc.body, type, { pointerType: 'mouse', pointerId: 5, button: 0, buttons: type === 'pointerup' ? 0 : 1, clientX: x, clientY: y, ...extra });
  const where = () => { const r = box.getBoundingClientRect(); return [r.left, Math.round(r.top)]; };
  return { app, box, saved, pointer, where };
}

test('dragged, it goes with the pointer and stays at the edge that is closer, as high as it was let go of; that is kept, and the press was no click', () => {
  const page = openPage();
  const { $, doc } = page;
  const { app, box, saved, pointer, where } = movable(page);
  const listeners = doc.listeners.length;
  assert.deepEqual([where(), box.className], [[0, 400], 'wb wb-handle']);
  // A press that hardly moves is a click.
  pointer('pointerdown', 10, 420);
  pointer('pointermove', 12, 422);
  pointer('pointerup', 12, 422);
  assert.deepEqual([app.prefs.reqHandleAt, saved, box.classList.contains('is-held'), doc.listeners.length], [null, [], false, listeners]);
  $('reqHandle').click();
  assert.equal(app.bench.size, 'dock');
  app.bench.close();
  // Up along its edge.
  point($);
  pointer('pointerdown', 10, 420);
  pointer('pointermove', 14, 300);
  assert.deepEqual([where(), box.classList.contains('is-held'), $('wbQuick').hidden], [[4, 280], true, true], 'its list is folded away meanwhile');
  point($);
  assert.equal($('wbQuick').hidden, true);
  pointer('pointermove', 30, 20);
  assert.deepEqual(where(), [20, 58], 'no higher than it can stand');
  pointer('pointermove', 30, 250);
  pointer('pointerup', 30, 250);
  $('reqHandle').click();
  assert.deepEqual([app.bench.size, where(), saved], ['', [0, 230], ['reqHandleAt']], 'the click after it opens nothing');
  assert.deepEqual([app.prefs.reqHandleAt, doc.listeners.length], [{ side: 'left', y: 0.251 }, listeners]);
  // Over to the other edge.
  pointer('pointerdown', 10, 250);
  pointer('pointermove', 600, 600);
  assert.deepEqual([where(), box.className], [[590, 580], 'wb wb-handle is-moved is-held']);
  pointer('pointerup', 600, 600);
  assert.deepEqual([app.prefs.reqHandleAt, where(), box.className], [{ side: 'right', y: 0.763 }, [970, 580], 'wb wb-handle is-moved is-right']);
  $('reqHandle').click();
  $('reqHandle').click();
  assert.equal(app.bench.size, 'dock', 'the next one opens');
  app.bench.close();
  // The next office has it there.
  const again = openPage();
  const next = movable(again, app.prefs.reqHandleAt);
  assert.deepEqual([next.where(), next.saved], [[970, 580], []]);
});

test('let go of outside the window, given up with Escape or put away meanwhile, it is back where it was', () => {
  const page = openPage();
  const { $, doc, press } = page;
  const { app, box, saved, pointer, where } = movable(page, { side: 'left', y: 0.25 });
  const listeners = doc.listeners.length;
  const start = () => { pointer('pointerdown', 10, 240); pointer('pointermove', 700, 700); assert.ok(box.classList.contains('is-held')); };
  const back = (what) => assert.deepEqual([where(), box.className, app.prefs.reqHandleAt, doc.listeners.length], [[0, 229], 'wb wb-handle is-moved', { side: 'left', y: 0.25 }, listeners], what);
  start();
  pointer('pointermove', 720, 700, { buttons: 0 });
  back('released where nobody heard of it');
  start();
  pointer('pointercancel', 720, 700);
  back('cancelled');
  $('reqHandle').focus();
  start();
  press('Escape');
  back('Escape');
  start();
  app._setArrange(true);
  app._setArrange(false);
  back('arranging began');
  pointer('pointerdown', 10, 240, { button: 2 });
  pointer('pointermove', 700, 700);
  back('the other button');
  assert.ok(saved.every((f) => f === 'reqHandleAt'));
});

test('with the keys: Alt and an arrow moves it a tenth of its way, or to the other edge', () => {
  const page = openPage();
  const { $, press } = page;
  const { app } = movable(page);
  const at = () => { const { side, y } = app.prefs.reqHandleAt; return [side, y]; };
  $('reqHandle').focus();
  press('ArrowUp', { altKey: true });
  assert.deepEqual([at(), $('wbQuick').hidden], [['left', 0.4], true]);
  press('ArrowRight', { altKey: true });
  assert.deepEqual(at(), ['right', 0.4]);
  for (let i = 0; i < 8; i++) press('ArrowDown', { altKey: true });
  assert.deepEqual(at(), ['right', 1], 'no further than the foot');
  // Its list is on its other side there: the arrow towards it opens it, the one back closes it.
  press('ArrowRight');
  assert.equal($('wbQuick').hidden, true);
  press('ArrowLeft');
  assert.equal($('wbQuick').hidden, false);
  press('ArrowRight');
  assert.equal($('wbQuick').hidden, true);
});

test('at the right edge its list opens to the left of it, clear of the office\'s scrollbar and all of it in the window; the window beside the office is on that side too', () => {
  const page = openPage();
  const { $ } = page;
  const { app, box } = movable(page, { side: 'right', y: 1 });
  make(app, 2);
  sized($('scroller'), { clientWidth: 985 });
  app._renderChrome();
  assert.equal(box.style.getPropertyValue('--wb-bar'), '15px');
  const list = $('wbQuick');
  sized(list, { offsetHeight: 300 });
  point($);
  assert.deepEqual([list.className, list.style.top, list.style.transformOrigin], ['wb wb-quick is-moved is-right', '492px', 'right 250px'], 'its foot in the window');
  app.bench.handle.hide(false);
  app.prefs.reqHandleAt = { side: 'left', y: 0.5 };
  app._renderChrome();
  point($);
  assert.deepEqual([list.className, list.style.top, list.style.transformOrigin], ['wb wb-quick is-moved', '250px', 'left 150px'], 'beside it');
  const body = $('reqLayer').parentNode;
  assert.equal(body.classList.contains('is-wb-right'), false);
  app.prefs.reqHandleAt = { side: 'right', y: 0.5 };
  app._renderChrome();
  app.bench.open();
  assert.deepEqual([app.bench.size, body.classList.contains('is-wb-right')], ['dock', true]);
  app.bench.close();
  // The office hears on which side its bubbles are to keep clear of it.
  app.canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: 1000, height: 1400 });
  app._paint();
  assert.equal(app.renderer.lastState.handle.right, true);
});

test('pointed at: the list beside it, first what waits to be accepted, then a row per requirement with how it stands; it folds away a moment after the pointer leaves', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const page = openPage();
  const { $ } = page;
  const app = office(page);
  make(app, 1, ['task:k1', 'task:k2', 'task:k3']);
  app._reqOp({ kind: 'add', id: 'quiet001', name: '读书', now: Date.now(), members: ['session:s1'] });
  app._reqOp({ kind: 'add', id: 'fresh001', name: '还没动', now: Date.now() });
  app._reqOp({ kind: 'add', id: 'gone0001', name: '人不在', now: Date.now(), members: ['task:gone'] });
  app._reqOp({ kind: 'add', id: 'over0001', name: '起飞', now: 9, members: ['task:k3'] });
  const h = $('wbHandle');
  point($);
  const list = $('wbQuick');
  assert.equal(list.hidden, false);
  assert.equal($('reqHandle').getAttribute('aria-expanded'), 'true');
  assert.deepEqual(rows($).map((r) => [r.querySelector('.wb-name').textContent, r.querySelector('small').textContent, r.querySelector('small').className]), [
    ['起飞', '待验收', 'wb-hot'],
    ['需求1', '在忙 1、等你 1', ''],
    ['读书', '都没在动', ''],
    ['还没动', '还没派', ''],
    ['人不在', '现在都不在办公室里', ''],
  ]);
  assert.deepEqual(rows($).slice(0, 2).map((r) => r.getAttribute('aria-label')), ['起飞：待验收。点开看这个需求', '需求1：在忙 1、等你 1。点开看这个需求']);
  assert.equal(list.querySelector('[data-peek-all]').getAttribute('aria-label'), '全部需求');
  assert.deepEqual(list.querySelectorAll('[data-peek-do]').map((b) => b.textContent), ['搜索', '新建需求'], 'without a board both are of the requirements');
  // Left for the list: it stays; left for good: it folds away a moment later.
  h.dispatchEvent(ev('pointerleave'));
  list.dispatchEvent(ev('pointerenter'));
  t.mock.timers.tick(1000);
  assert.equal(list.hidden, false, 'reached the list in time');
  list.dispatchEvent(ev('pointerleave'));
  t.mock.timers.tick(200);
  assert.equal(list.hidden, false, 'not at once');
  t.mock.timers.tick(100);
  assert.equal(list.hidden, true);
  assert.equal($('reqHandle').getAttribute('aria-expanded'), 'false');
});

test('six requirements at most in the list, all of them behind 「全部」, which says how many when there are more', () => {
  const page = openPage();
  const { $ } = page;
  const app = office(page);
  const all = () => $('wbQuick').querySelector('[data-peek-all="reqs"]').textContent;
  make(app, 6);
  point($);
  assert.deepEqual([rows($).length, all()], [6, '全部']);
  make(app, 9);
  assert.deepEqual([rows($).length, all()], [6, '全部 9']);
  $('wbQuick').querySelector('[data-peek-all="reqs"]').click();
  assert.equal(app.bench.page, 'reqs');
  assert.equal($('reqList').children.length, 9);
});

test('a row pointed at or focused lights its requirement in the office; nothing once off it or folded away', () => {
  const page = openPage();
  const { $ } = page;
  const app = office(page);
  make(app, 2, ['task:k1']);
  point($);
  const [first, second] = rows($);
  const lit = () => app.renderer.lastState.reqPreview;
  second.dispatchEvent(ev('pointerover'));
  assert.equal(lit(), 'req0001');
  first.dispatchEvent(ev('pointerover'));
  assert.equal(lit(), 'req0000');
  $('wbQuick').querySelector('h4').dispatchEvent(ev('pointerover'));
  assert.equal(lit(), null, 'off the rows');
  first.dispatchEvent({ type: 'focusin' });
  assert.equal(lit(), 'req0000');
  app.bench.handle.hide(false);
  assert.equal(lit(), null, 'folded away: no light');
});

test('the renderer lights the requirement of the row pointed at, whoever the pointer was on before', () => {
  const r = new Renderer({ getContext: () => ({}) });
  const list = applyReqOp([], { kind: 'add', id: 'reqa0001', name: 'A', color: 'teal', now: 1, members: ['task:k1'] });
  const reqs = requirementView(list, new Map([['task:k1', { id: 'task:k1', kind: 'task', status: 'running' }]]));
  assert.deepEqual(r.reqHover({ reqs, reqPreview: 'reqa0001' }).map((q) => q.id), ['reqa0001']);
  assert.deepEqual(r.reqHover({ reqs, reqPreview: 'gone0000' }), []);
  r.camera = true;
  assert.deepEqual(r.reqHover({ reqs, reqPreview: 'reqa0001' }), [], 'not in the group photo');
  r.camera = false;
  assert.deepEqual(r.reqHover({ reqs, reqPreview: 'reqa0001', arrange: { on: true } }), [], 'nor in arrange mode');
});

test('a row clicked opens the window at its requirement; the handle or 「全部」 opens the page; the handle waits while it is open', () => {
  const page = openPage();
  const { $, doc } = page;
  const app = office(page);
  make(app, 3);
  const h = $('reqHandle');
  point($);
  rows($)[2].click();
  assert.equal(app.bench.size, 'dock');
  assert.equal($('wbQuick').hidden, true, 'the list folds away');
  assert.equal($('wbHandle').hidden, true, 'the handle waits while the window is open');
  const card = $('reqList').children.find((li) => li.dataset.req === 'req0002');
  assert.ok(card.classList.contains('is-sought'));
  assert.ok(doc.activeElement === card, 'that card, for the keyboard too');
  assert.ok(doc.scrolled.includes(card), 'in sight');
  app.bench.close();
  assert.equal($('wbHandle').hidden, false);
  // The handle itself, clicked with a mouse: the page, the focus on its tab.
  h.dispatchEvent(ev('pointerdown'));
  h.click();
  assert.equal(app.bench.size, 'dock');
  assert.equal(at(doc), 'reqClose', 'without a board there are no tabs to go to');
  app.bench.close();
  point($);
  $('wbQuick').querySelector('[data-peek-all]').click();
  assert.equal(app.bench.size, 'dock');
});

test('a touch on the handle shows the list first; the next one opens the window', () => {
  const page = openPage();
  const { $ } = page;
  const app = office(page);
  make(app, 1);
  const h = $('reqHandle');
  point($, { pointerType: 'touch' });
  assert.equal($('wbQuick').hidden, true, 'no pointing on a touch screen');
  h.dispatchEvent(ev('pointerdown', { pointerType: 'touch', bubbles: true }));
  h.click();
  assert.equal($('wbQuick').hidden, false);
  assert.equal(app.bench.size, '');
  // A tap elsewhere folds it away, one in the list does not.
  const kept = page.doc.listeners.length;
  page.fire($('wbQuick').querySelector('h4'), 'pointerdown', { pointerType: 'touch' });
  assert.equal($('wbQuick').hidden, false);
  page.fire($('stage'), 'pointerdown', { pointerType: 'touch' });
  assert.equal($('wbQuick').hidden, true);
  assert.equal(page.doc.listeners.length, kept - 1);
  h.dispatchEvent(ev('pointerdown', { pointerType: 'touch', bubbles: true }));
  h.click();
  h.dispatchEvent(ev('pointerdown', { pointerType: 'touch', bubbles: true }));
  h.click();
  assert.equal(app.bench.size, 'dock');
});

test('the keyboard: an arrow on the handle opens the list on its first (or last) row; arrows go round; Escape goes back to the handle', () => {
  const page = openPage();
  const { $, doc, press } = page;
  const app = office(page);
  make(app, 2);
  $('reqHandle').focus();
  press('ArrowRight');
  assert.equal($('wbQuick').hidden, false);
  const seen = [at(doc)];
  for (let i = 0; i < 5; i++) {
    press('ArrowDown');
    seen.push(at(doc));
  }
  assert.deepEqual(seen, ['req0000', 'req0001', 'find', 'new', 'all reqs', 'req0000'], 'the rows, the foot, then 「全部」, and round to the start');
  press('End');
  assert.equal(at(doc), 'all reqs');
  press('Escape');
  assert.equal($('wbQuick').hidden, true);
  assert.equal(at(doc), 'reqHandle', 'back on the handle');
  press('ArrowUp');
  assert.equal(at(doc), 'all reqs', 'up: the last one');
});

test('the foot: 「搜索」 opens the page in its filter, 「新建需求」 with the name asked for', () => {
  const page = openPage();
  const { $, doc } = page;
  const app = office(page);
  make(app, 1);
  point($);
  $('wbQuick').querySelector('[data-peek-do="find"]').click();
  assert.equal(doc.activeElement.dataset.role, 'find');
  app.bench.close();
  point($);
  $('wbQuick').querySelector('[data-peek-do="new"]').click();
  assert.equal(doc.activeElement.dataset.role, 'form-name');
});

test('arrange mode puts the handle away (and its list); on demo data it counts the demo\'s and what goes on in its two group chats', () => {
  const page = openPage();
  const { $ } = page;
  const app = office(page);
  make(app, 1);
  point($);
  app._setArrange(true);
  assert.equal($('wbHandle').hidden, true);
  assert.equal($('wbQuick').hidden, true);
  app._setArrange(false);
  assert.equal($('wbHandle').hidden, false);
  const demoPage = openPage();
  office(demoPage, { demo: true });
  assert.equal(demoPage.$('reqHandle').getAttribute('aria-label'), '需求，待验收 4 个，进行中 6 个');
  assert.equal(demoPage.$('mcHandle').hidden, true, 'the demo has no board');
});

// ── The board's part ──

/** A connected office whose board has these issues of the owner's: [key, status]. */
async function withIssues(list) {
  const v = await connectedOffice();
  const id = (i) => String(i).padStart(8, '0') + '-3333-4333-8333-333333333333';
  v.issues = list.map(([key, status], i) => ({ ...v.row, id: id(i), key, title: '任务 ' + key, status }));
  v.kept.bindings = [];
  v.c.capabilities.create = true;
  v.host.node.request = async ({ method }) => {
    v.reads.push(method);
    if (v.fails) return { ok: false, error: 'TIMEOUT' };
    return { ok: true, result: { ok: true, items: v.issues, hasMore: false, nextOffset: v.issues.length } };
  };
  await v.save();
  v.live = async () => { v.app._onLive(v.logic.snapshot()); for (let i = 0; i < 6; i++) await flush(); };
  await v.state();
  await v.live();
  return v;
}
const settle = async () => { for (let i = 0; i < 12; i++) await flush(); };

test('with the board on: a part for its issues, first those that wait, then those being worked on, four at most', async () => {
  const v = await withIssues([['LAB-1', 'todo'], ['LAB-2', 'in_progress'], ['LAB-3', 'blocked'], ['LAB-4', 'in_review'], ['LAB-5', 'in_progress'], ['LAB-6', 'in_progress'], ['LAB-7', 'done']]);
  const { $, app } = v;
  assert.equal($('wbHandle').hidden, false, 'there without a requirement');
  assert.equal($('mcHandle').hidden, false);
  assert.equal($('mcHandle').getAttribute('aria-label'), '任务', 'nothing known of them, nothing said');
  assert.deepEqual(v.reads, [], 'and nothing read while nobody looks');
  point($);
  assert.match($('wbQuick').textContent, /正在读取…/);
  await settle();
  assert.deepEqual(v.reads, ['multica/list']);
  assert.deepEqual(issues($).map((b) => b.querySelector('code').textContent), ['LAB-4', 'LAB-3', 'LAB-2', 'LAB-5']);
  assert.deepEqual(issues($).map((b) => b.querySelector('small').textContent), ['待验收', '阻塞', '进行中', '进行中']);
  assert.equal(issues($)[0].getAttribute('aria-label'), 'LAB-4 任务 LAB-4：待验收。点开看这个任务');
  assert.equal($('mcHandle').querySelector('i').textContent, '2');
  assert.equal($('mcHandle').getAttribute('aria-label'), '任务，2 个等你');
  assert.deepEqual($('wbQuick').querySelectorAll('[data-peek-do]').map((b) => b.textContent), ['搜索', '新建任务']);
  assert.equal(v.logic.mcRouter.pages.size, 0, 'the line to the board is closed again');
  // Again within five minutes: what is known is shown, nothing is asked.
  const asked = v.calls.length;
  app.bench.handle.hide(false);
  point($);
  await settle();
  assert.equal(issues($).length, 4);
  assert.deepEqual([v.reads, v.calls.length], [['multica/list'], asked]);
});

test('what is known of the issues is read again once it is old, and a read that failed is not tried at every opening', async (t) => {
  const v = await withIssues([['LAB-4', 'in_review']]);
  const { $, app } = v;
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
  const again = async () => {
    v.logic.views.set('window', { visible: true, lastSeen: Date.now() });
    app.bench.handle.hide(false);
    point($);
    await settle();
  };
  await again();
  assert.equal(v.reads.length, 1);
  t.mock.timers.setTime(Date.now() + 6 * MIN);
  v.fails = true;
  await again();
  assert.equal(v.reads.length, 2);
  assert.equal(issues($).length, 1, 'what was known stays');
  await again();
  assert.equal(v.reads.length, 2);
  v.fails = false;
  t.mock.timers.setTime(Date.now() + 6 * MIN);
  await again();
  assert.equal(v.reads.length, 3);
});

test('those that wait further down in a long list are asked for by themselves, where the program can be', async () => {
  for (const [filters, reads, rows, marks] of [
    [['status'], [0, 'in_review,blocked'], ['LAB-1', 'LAB-90', 'LAB-2'], ['2', '任务，2 个等你']],
    [undefined, [0], ['LAB-1', 'LAB-2'], ['1+', '任务，1+ 个等你']],
  ]) {
    const v = await withIssues([['LAB-1', 'in_review'], ['LAB-2', 'in_progress']]), { $ } = v;
    const far = { ...v.issues[0], id: '99999999-3333-4333-8333-333333333333', key: 'LAB-90', status: 'blocked' };
    let go;
    v.host.node.request = async ({ params: { offset, status } }) => {
      v.reads.push(status?.join() ?? offset);
      if (status) await new Promise((resolve) => { go = resolve; });
      return { ok: true, result: { ok: true, filters, ...(status ? { items: [v.issues[0], far], hasMore: false, nextOffset: 2 } : { items: v.issues, hasMore: true, nextOffset: 2, total: 60 }) } };
    };
    point($);
    await settle();
    assert.deepEqual([v.reads, issues($).map((b) => b.querySelector('code').textContent)], [reads, ['LAB-1', 'LAB-2']], 'what is known is on show before that');
    assert.doesNotMatch($('wbQuick').textContent, /正在读取/);
    go?.();
    await settle();
    assert.deepEqual(issues($).map((b) => b.querySelector('code').textContent), rows);
    assert.deepEqual([$('mcHandle').querySelector('i').textContent, $('mcHandle').getAttribute('aria-label')], marks);
    assert.match($('wbQuick').textContent, /任务\s*60/);
    assert.equal(v.logic.mcRouter.pages.size, 0, 'the line to the board is closed again');
  }
});

test('no request while the page is hidden, and one for the numbers when the board has moved on', async () => {
  const v = await withIssues([['LAB-4', 'in_review']]);
  const { calls, doc, logic } = v;
  const asked = () => calls.filter((op) => op === 'glance').length;
  const before = asked();
  assert.equal(before, 1, 'once as the board was seen to be on');
  await v.live();
  assert.equal(asked(), before, 'a snapshot like the last one asks nothing');
  doc.visibilityState = 'hidden';
  logic.boardRevision++;
  await v.live();
  assert.equal(asked(), before);
  doc.visibilityState = 'visible';
  await v.live();
  assert.equal(asked(), before + 1);
  assert.deepEqual(v.reads, []);
});

test('an issue pointed at lights its desk; a click opens the window at it, 「新建任务」 a new one', async () => {
  const v = await connectedOffice();
  const { $, app, bench, logic } = v;
  await v.state();
  const tasks = [{ id: 'desk-abcd', title: 'Desk', status: 'running', lastActivityAt: Date.now() }];
  app._onLive({ ...logic.snapshot(), projects: { state: 'ok', items: [{ path: '/sample', name: 'sample', state: 'ok', tasks }] } });
  await settle();
  point($);
  await settle();
  const [row] = issues($);
  assert.equal(row.querySelector('small').textContent, '工作中', 'what goes on at its desk, though the board has it still to do');
  row.dispatchEvent(ev('pointerover'));
  assert.equal(app.renderer.lastState.hoverId, 'task:desk-abcd');
  assert.equal(app.renderer.lastState.hoverDesk, true);
  // The desk quiet, one still to do is none that is being worked on.
  tasks[0].status = 'done';
  app._onLive({ ...logic.snapshot(), projects: { state: 'ok', items: [{ path: '/sample', name: 'sample', state: 'ok', tasks }] } });
  assert.equal(issues($).length, 0);
  v.row.status = 'in_progress';
  logic.multica.syncRecentRows({ ...v.row });
  await bench.look();
  const [now] = issues($);
  assert.equal(now.querySelector('small').textContent, '进行中');
  now.click();
  assert.equal(app.renderer.lastState.hoverId, null);
  await settle();
  assert.equal(bench.size, 'dock');
  assert.equal(bench.visit.panel.place, 'issues');
  assert.match($('reqMulticaBody').textContent, /Confidential body/);
  assert.deepEqual(v.reads, ['multica/list', 'multica/detail'], 'the list from the memory of the logic page');
  assert.ok(bench.visit.panel.board.rows, 'and the list is there on the way back');
});

test('the handle opens the issues; without a connection they lead to its setup, and the list says that nothing was read', async () => {
  const { $, app, bench, logic, button } = boardOffice();
  await logic.multica.run('toggle', { enabled: true }, { viewId: 'office', live: () => true });
  app._onLive(logic.snapshot());
  await settle();
  assert.equal($('mcHandle').hidden, false);
  point($);
  await settle();
  assert.match($('wbQuick').textContent, /还没有读到任务/);
  $('mcHandle').click();
  await settle();
  assert.equal(bench.page, 'board');
  assert.ok(button('pick') || button('connect'), 'a way to connect');
});
