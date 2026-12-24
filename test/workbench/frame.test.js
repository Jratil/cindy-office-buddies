// The window of the workbench (workbench/frame.js) in its three sizes. Driven on the page's real markup with the real service of the board on a made-up host (test/helpers/boardoffice.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { WAIT } from '../../src/multica/page.js';
import { office, connectedOffice, flush } from '../helpers/boardoffice.js';

const MIN = 60000;
const settle = async (n = 10) => { for (let i = 0; i < n; i++) await flush(); };
/** What has the focus, in a word. */
const at = (doc) => {
  const el = doc.activeElement;
  const { place, wb, mc, role } = el.dataset;
  return el.id || place || wb || mc || role || el.className || el.tagName;
};
const make = (app, n = 1) => { for (let i = 0; i < n; i++) app._reqOp({ kind: 'add', id: 'req' + String(i).padStart(4, '0'), name: '需求' + (i + 1), now: i + 1 }); };
/** The pages as the rail or the tabs list them: [key, words, its number or dot, whether it is on show]. */
const listed = ($, id) => $(id).querySelectorAll('[data-place]').map((b) => [b.dataset.place, b.querySelector('span').textContent, b.querySelector('i, .mc-n')?.textContent || '', b.getAttribute('aria-current') === 'page']);
/** A connected office with the board on, and its snapshot taken in. */
async function board(options) {
  const v = await connectedOffice(options);
  await v.state();
  v.live = async () => { v.app._onLive(v.logic.snapshot()); await settle(); };
  await v.live();
  return v;
}
/** The issue on show in the panel, by a press on its row. */
const openIssue = async (v) => { v.click(v.button('detail')); await settle(); };

// ── Sizes ──

test('the handle docks the window beside the office, which goes on; More opens it whole, over an office that waits; a button changes between the two', async () => {
  const v = await board();
  const { $, bench, app, click, doc } = v;
  const inert = () => ['topbar', 'stage', 'sidepanel', 'notice'].map((id) => Boolean($(id).inert));
  const kind = () => ['role', 'aria-modal', 'aria-label'].map((k) => $('reqDialog').getAttribute(k));
  click($('reqHandle'));
  await settle();
  assert.equal(bench.size, 'dock');
  assert.ok($('reqLayer').classList.contains('is-dock') && !$('reqLayer').classList.contains('is-full'));
  assert.deepEqual(inert(), [false, false, false, false]);
  assert.deepEqual(kind(), ['region', null, '需求和 Multica 任务']);
  assert.equal($('wbHandle').hidden, true);
  assert.deepEqual([$('wbTabs').hidden, $('wbRail').hidden, $('wbPick').hidden, $('reqTitle').hidden], [false, true, true, true]);
  assert.deepEqual([$('wbSize'), $('reqClose')].map((b) => b.getAttribute('aria-label')), ['展开', '收起']);
  // A press on the office does not close it.
  click($('stage'));
  assert.equal(bench.size, 'dock');
  click($('wbSize'));
  assert.equal(bench.size, 'full');
  assert.ok($('reqLayer').classList.contains('is-full') && !$('reqLayer').classList.contains('is-dock'));
  assert.deepEqual(inert(), [true, true, true, true]);
  assert.deepEqual(kind(), ['dialog', 'true', '需求']);
  assert.deepEqual([$('wbTabs').hidden, $('wbRail').hidden, $('wbPick').hidden, $('reqTitle').hidden], [true, false, true, false]);
  assert.deepEqual([$('wbSize'), $('reqClose')].map((b) => b.getAttribute('aria-label')), ['收回侧栏', '关闭']);
  click($('wbSize'));
  assert.equal(bench.size, 'dock');
  assert.deepEqual(inert(), [false, false, false, false]);
  click($('reqClose'));
  assert.equal(bench.size, '');
  assert.deepEqual([$('reqLayer').hidden, $('wbHandle').hidden], [true, false]);
  // More → 需求.
  click($('moreToggle'));
  click($('moreMenu').querySelector('[data-item="requirements"]'));
  await settle();
  assert.equal(bench.size, 'full');
  assert.deepEqual(inert(), [true, true, true, true]);
  click($('reqClose'));
  assert.deepEqual(inert(), [false, false, false, false]);
  assert.equal(at(doc), 'moreToggle', 'back to what opened it');
  app._paint();
});

test('a page narrower than 900 px has one size, which covers it; widened again, the window is back beside the office', async () => {
  const v = await board({ width: 899 });
  const { $, bench, win, click, doc } = v;
  const wide = (w) => { win.innerWidth = w; for (const l of win.listeners.filter((x) => x.type === 'resize')) l.fn({ type: 'resize' }); };
  v.app._resize = () => {};
  win.addEventListener('resize', () => bench.fit());
  click($('mcHandle'));
  await settle();
  assert.equal(bench.size, 'full');
  assert.equal($('wbSize').hidden, true, 'nothing to change to');
  assert.equal($('stage').inert, true);
  const { panel } = bench.visit;
  wide(900);
  assert.deepEqual([bench.size, $('stage').inert, $('wbSize').hidden], ['dock', false, false]);
  wide(620);
  assert.deepEqual([bench.size, $('wbRail').hidden, $('wbPick').hidden, $('reqTitle').hidden], ['full', true, false, true]);
  assert.ok($('reqLayer').contains(doc.activeElement), 'the focus is in the window that covers the page');
  wide(800);
  assert.deepEqual([bench.size, $('wbRail').hidden, $('wbPick').hidden], ['full', false, true]);
  wide(1280);
  assert.equal(bench.size, 'dock');
  assert.equal(bench.visit.panel, panel);
  assert.deepEqual(v.reads, ['multica/list'], 'nothing is read again');
  // Chosen whole, it stays so at any width.
  click($('wbSize'));
  wide(700);
  wide(1000);
  assert.equal(bench.size, 'full');
  bench.close();
  wide(1100);
  assert.equal(bench.size, '');
});

test('what is open, typed and on its way stays through every size, in the same elements, and nothing is asked again', async () => {
  const v = await board();
  const { $, bench, host, click, put, button, calls } = v;
  await v.board();
  await openIssue(v);
  const root = $('reqMulticaBody');
  click(button('links'));
  click(button('link'));
  const draft = root.querySelector('[data-field="draft"]');
  put(draft, '写到一半');
  let finish;
  host.node.request = async ({ method }) => { v.reads.push(method); return new Promise((resolve) => { finish = resolve; }); };
  const asked = calls.length;
  const same = (when) => {
    assert.ok(draft.isConnected && draft.value === '写到一半', when);
    assert.equal(calls.length - asked, 0, when);
  };
  click($('wbSize'));
  same('whole');
  click($('wbSize'));
  same('docked again');
  click($('reqClose'));
  assert.equal(bench.size, '');
  assert.ok(draft.isConnected && draft.value === '写到一半', 'folded away');
  bench.open('reqs');
  bench.go('issues');
  await settle();
  assert.ok(draft.isConnected && draft.value === '写到一半', 'behind the requirements and back');
  bench.sizeTo('full');
  click($('reqClose'));
  assert.equal(bench.size, '');
  assert.ok(draft.isConnected && draft.value === '写到一半', 'closed: what is typed holds it');
  bench.open('issues');
  assert.equal(finish, undefined, 'the board was not read again');
  assert.deepEqual(v.reads, ['multica/list', 'multica/detail']);
});

test('a change on its way goes on while the window is folded away, and holds its page meanwhile', async () => {
  const v = await board();
  const { $, bench, logic, click, place } = v;
  const run = logic.multica.run.bind(logic.multica);
  await v.board();
  await openIssue(v);
  const { panel } = bench.visit;
  let finish;
  logic.multica.run = (op, ...rest) => (op === 'edit' ? new Promise((resolve) => { finish = resolve; }) : run(op, ...rest));
  let took = null;
  panel.run('edit', { connectionId: v.c.id, issueId: v.row.id, field: 'status', value: 'done' }, (a) => { took = a.ok; });
  await settle();
  assert.ok(finish);
  click(place('issues'));
  assert.equal(panel.busy?.op, 'edit', 'its own tab does not end it');
  assert.equal(bench.go('cli'), false, 'nor does another page');
  assert.equal(panel.place, 'issues');
  click($('reqClose'));
  assert.equal(bench.visit.panel, panel, 'folded, it is still there');
  bench.open('reqs', { whole: true });
  click($('reqClose'));
  assert.equal(bench.visit.panel, panel, 'closed too, while the change is on its way');
  finish({ ok: true });
  await settle();
  assert.equal(took, true);
  bench.open('reqs', { whole: true });
  click($('reqClose'));
  assert.equal(bench.visit, null, 'then nothing keeps it');
});

test('folded away the panel is kept for the next time, for five minutes; with something typed in it for as long as it takes', async (t) => {
  const v = await board();
  const { bench, logic, click, put, button, $ } = v;
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
  const later = async (ms) => {
    t.mock.timers.setTime(Date.now() + ms);
    logic.views.set('window', { visible: true, lastSeen: Date.now() });
    await v.live();
  };
  await v.board();
  const first = bench.visit;
  bench.close(true);
  await later(4 * MIN);
  assert.equal(bench.visit, first);
  await v.board();
  assert.equal(bench.visit, first, 'the same one');
  bench.close(true);
  await later(6 * MIN);
  assert.equal(bench.visit, null, 'let go with the next snapshot, by no timer of its own');
  assert.equal($('reqMulticaBody').textContent, '');
  assert.equal(logic.mcRouter.pages.size, 0);
  await v.board();
  click(button('links'));
  click(button('link'));
  put($('reqMulticaBody').querySelector('[data-field="draft"]'), '写到一半');
  const second = bench.visit;
  bench.close(true);
  await later(60 * MIN);
  assert.equal(bench.visit, second);
});

// ── Pages ──

test('the pages: the requirements and the issues without a connection, the CLI\'s with one; the one on show marked, numbers on them', async () => {
  const none = office();
  none.bench.open();
  assert.deepEqual(listed(none.$, 'wbTabs'), [['reqs', '需求', '', true], ['issues', '任务', '', false]]);
  assert.equal(none.$('wbTabs').querySelector('.wb-others'), null, 'no others');
  const v = await board();
  const { $, bench, click, place } = v;
  v.row.status = 'in_review';
  make(v.app, 2);
  bench.open();
  await settle();
  // (The numbers a link lacks are read, once, for its card.)
  assert.deepEqual(v.reads.filter((method) => method !== 'multica/detail'), [], 'that there is a CLI page is known without a command');
  assert.deepEqual(listed($, 'wbTabs'), [['reqs', '需求', '3', true], ['issues', '任务', '', false]]);
  const known = bench.visit.panel.places().map((x) => x.key);
  assert.ok(known[0] === 'issues' && known.at(-1) === 'cli' && known.length > 2, 'those that most programs have, until it is asked');
  const shown = [bench.visit.panel.shown];
  for (const page of ['issues', 'reqs', 'issues']) {
    click(place(page));
    await settle();
    shown.push(bench.visit.panel.shown);
  }
  assert.deepEqual(shown, [false, true, false, true], 'behind another page it is told so, and starts nothing');
  assert.deepEqual(listed($, 'wbTabs'), [['reqs', '需求', '3', false], ['issues', '任务', '1', true]]);
  assert.equal($('wbTabs').querySelector('[data-place="issues"]').getAttribute('aria-label'), '任务，1 个等你');
  click($('wbSize'));
  assert.deepEqual(listed($, 'wbRail'), [['reqs', '需求', '', false], ['issues', '任务', '1', true], ['cli', '命令行', '', false]]);
  const space = $('wbRail').querySelector('.wb-space');
  assert.deepEqual([space.textContent, space.getAttribute('aria-label')], ['L', 'Lab，设置']);
  click(space);
  assert.equal(bench.visit.panel.page, 'settings', 'the mark of the workspace opens the connections');
  assert.equal(bench.visit.panel.place, 'issues');
});

test('the pages of what the program has stand in the rail in their groups, and open there; the command page is at its foot', async () => {
  const v = await board();
  const { $, bench, click, place } = v;
  v.program.areas = ['agents', 'squads', 'automations'];
  bench.open('issues');
  await settle();
  click($('wbSize'));
  const rail = () => [...$('wbRail').children].map((el) => el.dataset.place || el.dataset.wb || el.tagName);
  assert.deepEqual(rail(), ['space', 'reqs', 'issues', 'HR', 'agents', 'automations', 'SPAN', 'cli']);
  click(place('automations'));
  await settle();
  assert.deepEqual([bench.visit.panel.place, place('automations').getAttribute('aria-current'), place('issues').getAttribute('aria-current')], ['automations', 'page', null]);
});

test('the inbox stands above the issues and the docs with the team, both by their names, once the program has them', async () => {
  const v = await board();
  const { $, bench, click, place } = v;
  v.program.areas = ['agents', 'squads', 'inbox', 'docs'];
  bench.open('issues');
  await settle();
  click($('wbSize'));
  assert.deepEqual([...$('wbRail').children].map((el) => el.dataset.place || el.dataset.wb || el.tagName), ['space', 'reqs', 'inbox', 'issues', 'HR', 'agents', 'docs', 'SPAN', 'cli']);
  assert.deepEqual(['inbox', 'docs'].map((key) => [place(key).textContent, place(key).querySelectorAll('svg path').length]), [['收件箱', 1], ['知识库', 1]]);
  click(place('docs'));
  await settle();
  assert.equal(bench.visit.panel.place, 'docs');
});

test('docked, the arrow has the other pages; one of them on show is a third tab', async () => {
  const v = await board();
  const { $, bench, click, press, doc } = v;
  bench.open('issues');
  await settle();
  const others = () => $('wbTabs').querySelector('.wb-others');
  assert.deepEqual([others().getAttribute('aria-label'), others().getAttribute('aria-haspopup'), others().getAttribute('aria-expanded')], ['其他页面', 'menu', 'false']);
  click(others());
  assert.equal(others().getAttribute('aria-expanded'), 'true');
  const menu = () => $('reqDialog').querySelector('.wb-pop');
  assert.deepEqual(menu().querySelectorAll('[role="menuitem"]').map((b) => b.dataset.place), ['cli']);
  assert.equal(at(doc), 'cli');
  press('Escape');
  assert.equal(menu(), null);
  assert.equal(at(doc), 'pages', 'back on the arrow');
  assert.equal(bench.size, 'dock');
  press('Enter');
  press('Enter');
  await settle();
  assert.equal(menu(), null);
  assert.deepEqual(listed($, 'wbTabs').map(([key, , , on]) => [key, on]), [['reqs', false], ['issues', false], ['cli', true]]);
  assert.deepEqual([...$('wbTabs').querySelectorAll('[data-place]')].map((b) => [b.textContent, b.getAttribute('aria-label')]), [['', '需求'], ['', '任务'], ['命令行', null]], 'the two keep their icons and names');
  assert.equal(bench.visit.panel.place, 'cli');
  assert.equal(at(doc), 'cli', 'the focus on the tab of the page');
  click($('wbTabs').querySelector('[data-place="issues"]'));
  assert.deepEqual(listed($, 'wbTabs').map(([key]) => key), ['reqs', 'issues']);
});

test('in a narrow window the title is a button with every page', async () => {
  const v = await board({ width: 420 });
  const { $, bench, click, press, doc } = v;
  bench.open('issues');
  await settle();
  const pick = $('wbPick');
  assert.deepEqual([pick.hidden, pick.textContent, pick.getAttribute('aria-haspopup')], [false, '任务', 'menu']);
  assert.deepEqual([$('wbTabs').hidden, $('wbRail').hidden, $('reqTitle').hidden], [true, true, true]);
  click(pick);
  const items = () => $('reqDialog').querySelectorAll('.wb-pop [role="menuitem"]');
  assert.deepEqual(items().map((b) => [b.dataset.place, b.getAttribute('aria-current')]), [['reqs', null], ['issues', 'page'], ['cli', null]]);
  assert.equal(at(doc), 'issues', 'on the page on show');
  press('ArrowUp');
  press('Enter');
  assert.equal(bench.page, 'reqs');
  assert.equal(pick.textContent, '需求');
  assert.equal($('reqDialog').querySelector('.wb-pop'), null);
  assert.equal(at(doc), 'wbPick');
});

test('the arrows move along the rail and the tabs, round at the ends; a press opens the page, and the focus stays there', async () => {
  const v = await board();
  const { $, bench, press, doc } = v;
  bench.open('reqs', { whole: true });
  await settle();
  assert.equal(at(doc), 'reqs');
  press('ArrowDown');
  assert.equal(at(doc), 'issues');
  press('End');
  assert.equal(at(doc), 'cli');
  press('ArrowDown');
  assert.equal(at(doc), 'space', 'round to the start');
  press('Home');
  press('ArrowDown');
  press('ArrowDown');
  press('Enter');
  await settle();
  assert.equal(bench.page, 'board');
  assert.equal(at(doc), 'issues');
  $('wbSize').click();
  bench.land(true);
  assert.equal(at(doc), 'issues');
  press('ArrowLeft');
  assert.equal(at(doc), 'reqs');
});

// ── The focus and Esc ──

test('the focus: on the page\'s tab when it opens, on the same control or the page\'s entry in another size, on the handle\'s part when it folds', async () => {
  const v = await board();
  const { $, bench, click, doc } = v;
  $('mcHandle').focus();
  v.press('Enter');
  await settle();
  assert.equal(at(doc), 'issues');
  v.button('list-scope')?.focus();
  const field = v.$('reqMulticaBar').querySelector('[data-field="query"]');
  field.focus();
  bench.sizeTo('full');
  assert.equal(doc.activeElement, field, 'a field keeps it');
  bench.sizeTo('dock');
  $('wbTabs').querySelector('[data-place="reqs"]').focus();
  bench.sizeTo('full');
  assert.equal(at(doc), 'issues', 'the tabs are gone: the entry of the page on show, in the rail');
  bench.close(true);
  assert.equal(at(doc), 'mcHandle');
  click($('reqHandle'));
  click($('reqClose'));
  assert.equal(at(doc), 'reqHandle');
  // Folded while the focus is in the office, it stays there.
  click($('reqHandle'));
  $('moreToggle').focus();
  bench.close(true);
  assert.equal(at(doc), 'moreToggle');
});

test('an answer that comes while someone is at work elsewhere is drawn without taking the focus; what was asked for by name gets it', async () => {
  const v = await board();
  const { $, bench, host, row, doc, click, button } = v;
  const answer = host.node.request;
  let finish;
  host.node.request = (r) => new Promise((resolve) => { finish = () => resolve(answer(r)); });
  bench.open('issues');
  await new Promise((resolve) => setTimeout(resolve, WAIT.showAfter + 30));
  assert.ok(button('stop'), 'it takes a while');
  assert.equal(at(doc), 'issues', 'on its tab meanwhile');
  $('moreToggle').focus();
  finish();
  await settle();
  assert.ok(button('detail'), 'the list is there');
  assert.equal(at(doc), 'moreToggle');
  click(button('detail'));
  await settle();
  finish();
  await settle();
  assert.ok($('reqMulticaBody').contains(doc.activeElement), 'asked for in the panel, it is in the panel');
  bench.close();
  bench.open('issues', { id: row.id });
  await settle();
  finish();
  await settle();
  assert.match(doc.activeElement.className, /mc-title/, 'the issue from the quick list');
});

test('Esc closes from the inside out: a menu, what is open on the page, then the window; the whole one goes back beside the office from where it came', async () => {
  const v = await board();
  const { $, bench, click, press, button } = v;
  click($('mcHandle'));
  await settle();
  await openIssue(v);
  assert.ok(bench.visit.panel.detail);
  click($('wbSize'));
  click(button('detail-more'));
  assert.ok($('reqMulticaBody').querySelector('.mc-pop'));
  press('Escape');
  assert.equal($('reqMulticaBody').querySelector('.mc-pop'), null);
  assert.deepEqual([bench.size, Boolean(bench.visit.panel.detail)], ['full', true]);
  press('Escape');
  assert.deepEqual([bench.size, Boolean(bench.visit.panel.detail)], ['full', false]);
  press('Escape');
  assert.equal(bench.size, 'dock', 'it stood there before 「展开」');
  press('Escape');
  assert.equal(bench.size, '');
  assert.ok(bench.visit, 'folded, not ended');
  bench.open('issues', { whole: true });
  await settle();
  press('Escape');
  assert.equal(bench.size, '', 'opened whole, it closes');
  assert.equal(bench.visit, null);
});

test('beside the office Esc and Tab are the office\'s when the focus is there; over it both are the window\'s', async () => {
  const v = await board();
  const { $, bench, app, press, doc, fire } = v;
  bench.open('reqs');
  await settle();
  $('moreToggle').focus();
  press('Escape');
  assert.equal(bench.size, 'dock');
  let tab = fire(doc.activeElement, 'keydown', { key: 'Tab' });
  assert.equal(tab.defaultPrevented, false);
  const all = $('reqDialog').querySelectorAll('button');
  all.at(-1).focus();
  tab = fire(doc.activeElement, 'keydown', { key: 'Tab' });
  assert.equal(tab.defaultPrevented, false, 'the docked window lets the focus out');
  doc.body.focus?.();
  bench.sizeTo('full');
  let trapped = null;
  app._lookTrap = (ev, root) => { trapped = root.id; };
  fire(doc.activeElement, 'keydown', { key: 'Tab' });
  assert.equal(trapped, 'reqDialog');
});

test('⌘F, ⌘K and / belong to the window when the focus is in it: its search; else to the office\'s, which opens over the docked window', async () => {
  const v = await board();
  const { $, bench, app, press, doc } = v;
  app._bindSearch();
  await v.board();
  press('f', { ctrl: true });
  assert.equal(doc.activeElement.dataset.field, 'query');
  assert.equal(app.searchOpen, false);
  press('Escape');
  press('k', { meta: true });
  assert.equal(doc.activeElement.dataset.field, 'query');
  bench.go('reqs');
  press('f', { meta: true });
  assert.equal(doc.activeElement.dataset.role, 'find');
  press('Escape');
  doc.focusOn(null);
  press('f', { meta: true });
  assert.deepEqual([doc.activeElement.dataset.role, app.searchOpen], ['find', false], 'with the focus nowhere as well');
  press('Escape');
  doc.focusOn(null);
  press('/');
  assert.equal(app.searchOpen, true, 'which is the office\'s');
  press('Escape');
  $('moreToggle').focus();
  press('f', { meta: true });
  assert.equal(app.searchOpen, true);
  assert.equal($('app').inert, true);
  press('Escape');
  assert.deepEqual([app.searchOpen, bench.size], [false, 'dock'], 'Esc closes the search alone');
  assert.equal(at(doc), 'moreToggle');
});

test('an issue opened from its requirement leads back to the card, in every size', async () => {
  const v = await board();
  const { $, bench, click, press, doc } = v;
  for (const whole of [false, true]) {
    bench.open('reqs', { whole });
    await settle();
    const chip = $('reqList').querySelector('.wb-link');
    assert.deepEqual([chip.textContent, chip.getAttribute('aria-label')], ['LAB-7', '打开任务 LAB-7']);
    click(chip);
    await settle();
    assert.match($('reqMulticaBody').textContent, /Confidential body/);
    press('Escape');
    assert.equal(bench.page, 'reqs');
    assert.equal(at(doc), 'board-issue');
    bench.close();
  }
});

test('an issue picked from the quick list opens over the list it is in; a linked one that the list lacks by its link', async () => {
  const v = await board();
  const { $, bench, button, host, row, press } = v;
  bench.open('issues', { id: row.id });
  await settle();
  assert.match($('reqMulticaBody').textContent, /Confidential body/);
  assert.deepEqual(v.reads, ['multica/list', 'multica/detail']);
  press('Escape');
  assert.ok(button('detail'), 'the list, on the way back');
  bench.close();
  // Its page of the list is another one now.
  const answer = host.node.request;
  host.node.request = async (r) => (r.method === 'multica/list' ? { ok: true, result: { ok: true, items: [], hasMore: true, nextOffset: 1 } } : answer(r));
  v.logic.multica.clearReads();
  bench.open('issues', { id: row.id });
  await settle();
  assert.match($('reqMulticaBody').textContent, /Confidential body/);
});

// ── What it costs ──

test('nothing is left behind: no listener on the page, no element, no line to the board, no timer', async () => {
  const v = await board();
  const { $, bench, app, doc, win, logic, click, press } = v;
  const count = () => [doc.listeners.length, win.listeners.length, $('reqDialog').querySelectorAll('.req-card, .wb-pop, .mc-pop').length, $('reqMulticaBody').children.length, $('reqTop').children.length, $('reqMulticaBar').children.length];
  const kept = new Set();
  const { setTimeout: set, setInterval: every } = globalThis;
  globalThis.setInterval = (...a) => { kept.add('interval'); return every(...a); };
  try {
    make(app, 3);
    const before = count();
    for (let i = 0; i < 3; i++) {
      click($('reqHandle'));
      await settle();
      click($('reqList').querySelector('[data-role="menu"]'));
      click($('wbTabs').querySelector('[data-place="issues"]'));
      await settle();
      await openIssue(v);
      click($('wbSize'));
      click($('reqClose'));
      await settle();
    }
    assert.deepEqual(count(), before);
    assert.equal(logic.mcRouter.pages.size, 0);
    assert.deepEqual([bench.visit, bench.link, bench.menu.el], [null, null, null]);
    assert.equal(kept.size, 0);
  } finally {
    globalThis.setInterval = every;
    globalThis.setTimeout = set;
  }
  press('Escape');
});

test('a card has no listener of its own, and a snapshot like the last one makes nothing again', async () => {
  const v = await board();
  const { $, bench, app, logic } = v;
  make(app, 5);
  bench.open('reqs', { whole: true });
  await settle();
  const own = $('reqList').querySelectorAll('*').filter((el) => el.listeners.length);
  assert.equal(own.length, 0);
  const before = $('reqDialog').querySelectorAll('*');
  app._onLive(logic.snapshot());
  await settle();
  const after = $('reqDialog').querySelectorAll('*');
  assert.equal(after.length, before.length);
  assert.ok(after.every((el, i) => el === before[i]), 'the same elements');
});

test('where the rows are is measured only when one of them changes, not with every snapshot', async () => {
  const v = await board({ reduced: false });
  const { $, bench, app, logic, win } = v;
  win.getComputedStyle = () => ({ opacity: '1', zIndex: 'auto' });
  $('reqBody').animate = () => ({});
  make(app, 5);
  bench.open('reqs');
  await settle();
  let measured = 0;
  for (const li of $('reqList').children) {
    const box = li.getBoundingClientRect.bind(li);
    li.getBoundingClientRect = () => { measured++; return box(); };
  }
  app._onLive(logic.snapshot());
  await settle();
  assert.equal(measured, 0);
  app._reqOp({ kind: 'rename', id: 'req0002', name: '改了' });
  assert.ok(measured > 0);
});

test('the numbers are asked for one at a time, and once more for a change that came meanwhile', async () => {
  const v = await board();
  const { bench, calls } = v;
  const asked = () => calls.filter((op) => op === 'glance').length;
  const before = asked();
  bench.look();
  bench.look();
  bench.look();
  await settle();
  assert.equal(asked() - before, 2);
  assert.deepEqual([bench.asking, bench.link], [null, null]);
});

test('the board hears nothing from an office where it is off, whatever is opened', async () => {
  const v = office();
  const { $, bench, app, logic, calls, click } = v;
  make(app, 2);
  click($('reqHandle'));
  click($('wbSize'));
  click($('reqClose'));
  app._onLive(logic.snapshot());
  await settle();
  bench.handle.show(true);
  await settle();
  assert.deepEqual(calls, []);
  assert.equal($('mcHandle').hidden, true);
});
