// 「便签」 in the whiteboard's details (ui/notespanel.js), driven on the page's real markup: written, ticked, taken off, moved by
// key and by dragging. How they are kept: test/office/notes.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { App } from '../../src/app.js';
import { BOARD_ID } from '../../src/office/summary.js';
import { MEET_ID } from '../../src/office/meeting.js';
import { NOTES_MAX } from '../../src/office/notes.js';
import { THEMES } from '../../src/office/palette.js';
import { makeT } from '../../src/shared/i18n.js';
import { openPage, stubRenderer } from '../helpers/minidom.js';

const MIN = 60000;

function snapshot(now, done = 1) {
  return {
    v: 1, observedAt: now,
    companions: { state: 'ok', items: [{ id: 'b1', name: '小葵', home: { isSelf: true, online: true }, interactions: [], status: 'running', activity: { phase: 'running', lastActivityAt: now } }] },
    projects: { state: 'ok', items: [{ path: '/code/kite', name: 'kite', state: 'ok', tasks: Array.from({ length: done }, (_, i) => ({ id: 'k' + i, title: '第 ' + i + ' 件', status: 'done', lastActivityAt: now - MIN })) }] },
    sessions: { state: 'ok', items: [] },
  };
}

/** The office as the full page over a /kv in memory, the whiteboard's details open. */
async function office({ stored = {}, demo = false, lang = 'zh-CN' } = {}) {
  const page = openPage();
  const { $, doc } = page;
  const app = new App({ mode: 'plugin' });
  const kv = { value: stored, puts: 0 };
  app.lang = lang;
  app.t = makeT(lang);
  app.canvas = $('office');
  app.renderer = Object.assign(stubRenderer(), { drawBrand() {}, boardBox: () => ({ x: 10, y: 10, w: 20, h: 20 }), boardAnchor: () => ({ x: 20, y: 10 }) });
  app.theme = THEMES.light;
  app.sounds = { play() {}, unlock() {} };
  app.reducedMotion = true;
  app.kvFetch = async (_, init) => {
    if (init) { kv.value = JSON.parse(init.body); kv.puts++; }
    return { ok: true, json: async () => structuredClone(kv.value) };
  };
  app.kvLocks = { request: (_, fn) => fn() };
  await app._loadPrefs();
  await app.looksLoaded;
  app.prefs.demo = demo;
  app._bindUi();
  const now = Date.now();
  app.liveSnapshot = snapshot(now);
  if (demo) app._useDemo();
  else app._ingest(app.liveSnapshot);
  app._renderChrome();
  app._select(BOARD_ID);
  const rows = () => $('noteList').children.map((li) => li.querySelector('label').textContent);
  const el = (i, role) => $('noteList').children[i].querySelector(`[data-role="${role}"]`);
  const write = (text) => { $('noteNew').focus(); page.type(text); page.press('Enter'); };
  const at = () => { const li = doc.activeElement.closest('.note'); return li ? [li.querySelector('label').textContent, doc.activeElement.dataset.role] : doc.activeElement.id; };
  /** The box ticked, or not, as a click or the space bar does it. */
  const tick = (i) => { const box = el(i, 'tick'); box.checked = !box.hasAttribute('checked'); page.fire(box, 'change'); };
  return { ...page, app, kv, rows, el, write, at, tick, now };
}

test('a line to write in: Enter or 「贴上」 sticks it on, the line is there for the next one; kept beside the other settings', async () => {
  const o = await office({ stored: { muted: true, notes: [{ id: 'note1', text: '第一张' }] } });
  const { $, app, kv, press, type, click, doc } = o;
  assert.deepEqual([$('spNotes').hidden, $('spNotesTitle').textContent, o.rows()], [false, '便签', ['第一张']]);
  assert.equal($('noteNew').getAttribute('maxlength'), '80');
  assert.match($('noteNew').getAttribute('title'), /这台电脑/);
  assert.equal($('noteAdd').hidden, true, 'nothing typed');
  o.write('  给大家  点茶 ');
  assert.deepEqual([o.rows(), $('noteNew').value, doc.activeElement.id], [['第一张', '给大家 点茶'], '', 'noteNew']);
  assert.match($('srLive').textContent, /给大家 点茶/);
  type('第三张');
  assert.equal($('noteAdd').hidden, false);
  click($('noteAdd'));
  assert.deepEqual(o.rows(), ['第一张', '给大家 点茶', '第三张']);
  o.write('   ');
  assert.equal(o.rows().length, 3, 'nothing for an empty line');
  type('半个词');
  press('Enter', { isComposing: true });
  assert.deepEqual([o.rows().length, $('noteNew').value.trim()], [3, '半个词'], 'that Enter ends a word of the input method');
  press('Escape');
  await app.notes.settled();
  assert.deepEqual([kv.value.muted, kv.value.notes.map((n) => n.text)], [true, ['第一张', '给大家 点茶', '第三张']]);
  // Text of the owner's is text.
  o.write('<b id="x">粗</b>');
  assert.equal($('x'), null);
  assert.equal(o.rows()[3], '<b id="x">粗</b>');
});

test('what is typed, and the focus, stay while the office goes on; Esc clears the line, then goes back to the office', async () => {
  const o = await office({ stored: { notes: [{ id: 'note1', text: '第一张' }] } });
  const { $, app, press, type, doc } = o;
  $('noteNew').focus();
  type('写到一半');
  app._ingest(snapshot(o.now, 3));
  assert.match($('spStatus').textContent, /3/, 'the numbers above moved on');
  assert.deepEqual([$('noteNew').value, doc.activeElement.id], ['写到一半', 'noteNew']);
  o.el(0, 'off').focus();
  app._ingest(snapshot(o.now, 4));
  assert.deepEqual(o.at(), ['第一张', 'off']);
  $('noteNew').focus();
  press('Escape');
  assert.deepEqual([$('noteNew').value, app.selectedId, doc.activeElement.id], ['', BOARD_ID, 'noteNew']);
  press('Escape');
  assert.deepEqual([doc.activeElement.id, app.selectedId], ['office', BOARD_ID]);
  // On anybody else's details, or the meeting room's, there is none of it; back on the board all of it.
  for (const id of ['companion:b1', MEET_ID]) {
    app._select(id);
    assert.deepEqual([app.selectedId, $('sidepanel').hidden, $('spNotes').hidden], [id, false, true]);
    app._select(BOARD_ID);
    assert.deepEqual([$('spNotes').hidden, o.rows()], [false, ['第一张']], id);
  }
});

test('ticked, a note is struck through and off the board in the office; the cross takes one off and goes on to the next', async () => {
  const o = await office({ stored: { notes: ['一', '二', '三'].map((text, i) => ({ id: 'note' + i, text })) } });
  const { $, app, click } = o;
  assert.equal(app.boardView.notes, 3);
  o.tick(1);
  assert.deepEqual([o.rows(), $('noteList').children.map((li) => li.classList.contains('is-done')), app.boardView.notes], [['一', '二', '三'], [false, true, false], 2]);
  assert.match($('noteList').children[1].querySelector('label').getAttribute('title'), /明天/);
  o.tick(1);
  assert.equal(app.boardView.notes, 3);
  click(o.el(1, 'off'));
  assert.deepEqual([o.rows(), o.at()], [['一', '三'], ['三', 'off']]);
  click(o.el(1, 'off'));
  assert.deepEqual([o.rows(), o.at()], [['一'], ['一', 'off']]);
  click(o.el(0, 'off'));
  assert.deepEqual([$('noteList').hidden, o.at(), app.boardView.notes], [true, 'noteNew', 0]);
  await app.notes.settled();
  assert.equal('notes' in o.kv.value, false);
});

test('eight at most: the line says so and takes no more, until one is ticked', async () => {
  const o = await office();
  const { $ } = o;
  for (let i = 1; i <= NOTES_MAX; i++) o.write('第' + i);
  assert.deepEqual([o.rows().length, $('noteNew').disabled, /8/.test($('noteNew').getAttribute('placeholder'))], [8, true, true]);
  assert.deepEqual(o.at(), ['第1', 'tick'], 'the focus on what makes room again');
  o.tick(3);
  assert.equal($('noteNew').disabled, false);
  o.write('第九');
  assert.deepEqual([o.rows().length, o.rows().includes('第4'), o.rows().at(-1)], [8, false, '第九'], 'in its place');
});

test('Alt and the arrows move the one with the focus, which keeps it', async () => {
  const o = await office({ stored: { notes: ['一', '二', '三'].map((text, i) => ({ id: 'note' + i, text })) } });
  const { press, app } = o;
  o.el(0, 'tick').focus();
  assert.equal(press('ArrowDown', { alt: true }).defaultPrevented, true);
  assert.deepEqual([o.rows(), o.at()], [['二', '一', '三'], ['一', 'tick']]);
  press('ArrowDown', { alt: true });
  press('ArrowDown', { alt: true });
  assert.deepEqual([o.rows(), o.at()], [['二', '三', '一'], ['一', 'tick']], 'no further than the last');
  press('ArrowUp', { alt: true });
  assert.deepEqual(o.rows(), ['二', '一', '三']);
  assert.match(o.$('srLive').textContent, /第 2 张，共 3 张/);
  press('ArrowUp');
  assert.deepEqual(o.rows(), ['二', '一', '三'], 'the arrows alone move nothing');
  await app.notes.settled();
  assert.deepEqual(o.kv.value.notes.map((n) => n.text), ['二', '一', '三']);
});

test('dragged to another place; let go where it was, or taken away by the browser, it stays; the click a drag ends with ticks nothing', async () => {
  const o = await office({ stored: { notes: ['一', '二', '三', '四'].map((text, i) => ({ id: 'note' + i, text })) } });
  const { $, app, fire } = o;
  const list = $('noteList');
  // Rows of 30 with 4 between them.
  const lay = () => list.children.forEach((li, i) => { Object.defineProperty(li, 'offsetTop', { value: i * 34, configurable: true }); Object.defineProperty(li, 'offsetHeight', { value: 30, configurable: true }); });
  const drag = (i, dy, { on = 'label span', type = 'mouse', end = 'pointerup' } = {}) => {
    lay();
    const li = list.children[i];
    const from = on ? li.querySelector(on) : li;
    const ev = (kind, y) => fire(from, kind, { button: 0, pointerId: 5, pointerType: type, clientX: 50, clientY: y });
    ev('pointerdown', 100);
    ev('pointermove', 100 + Math.sign(dy) * 2);
    ev('pointermove', 100 + dy);
    const seen = list.children.map((x) => x.style.transform || '');
    ev(end, 100 + dy);
    return seen;
  };
  assert.deepEqual(drag(0, 75), ['translateY(75px)', 'translateY(-34px)', 'translateY(-34px)', ''], 'the others make room');
  assert.deepEqual(o.rows(), ['二', '三', '一', '四']);
  const click = fire(list.children[2].querySelector('label'), 'click', { detail: 1 });
  assert.equal(click.defaultPrevented, true);
  assert.equal(fire(list.children[2].querySelector('label'), 'click', { detail: 1 }).defaultPrevented, false, 'the next one is a click');
  drag(3, -80);
  assert.deepEqual(o.rows(), ['二', '四', '三', '一']);
  drag(1, 10);
  drag(0, 90, { end: 'pointercancel' });
  drag(0, 3);
  drag(0, 90, { on: 'button' });
  drag(0, 90, { type: 'touch' });
  assert.deepEqual(o.rows(), ['二', '四', '三', '一'], 'a finger on the words scrolls the panel');
  assert.ok(list.children.every((li) => !li.style.transform && !li.classList.contains('is-lifted')));
  drag(0, 40, { type: 'touch', on: '.note-grip' });
  assert.deepEqual(o.rows(), ['四', '二', '三', '一'], 'at its grip it is taken');
  // Something new meanwhile does not pull the row out of the hand.
  await app.notes.settled();
  lay();
  const span = list.children[0].querySelector('label span');
  fire(span, 'pointerdown', { button: 0, pointerId: 6, pointerType: 'mouse', clientY: 0 });
  fire(span, 'pointermove', { pointerId: 6, clientY: 50 });
  app.notes.take([...app.notes.kept, { id: 'note9', text: '别处写的' }]);
  assert.equal(list.children.length, 4);
  fire(span, 'pointerup', { pointerId: 6, clientY: 50 });
  assert.equal(list.children.length, 5);
});

test('another window\'s notes show here when what is stored is read again; on the board\'s card and for screen readers the open ones', async () => {
  const o = await office({ stored: { notes: [{ id: 'note1', text: '第一张' }] } });
  const { $, app, kv } = o;
  kv.value.notes = [{ id: 'note1', text: '第一张', done: Date.now() }, { id: 'note2', text: '别处写的' }];
  await app._readReqs(true);
  assert.deepEqual(o.rows(), ['第一张', '别处写的']);
  app._select(null);
  app._pointTo(BOARD_ID);
  assert.deepEqual($('hovercard').querySelectorAll('.hc-notes li').map((x) => x.textContent), ['别处写的']);
  assert.match($('srList').children[0].textContent, /便签：别处写的。/);
  app._pointTo(null);
  app.notes.change({ kind: 'remove', id: 'note2' });
  app._pointTo(BOARD_ID);
  assert.equal($('hovercard').querySelector('.hc-notes'), null);
});

test('the demo\'s two are not kept, and the owner\'s never show with them; half a line typed does not cross over', async () => {
  const o = await office({ stored: { notes: [{ id: 'note1', text: '自己的' }] } });
  const { $, app, kv, type } = o;
  const puts = kv.puts;
  $('noteNew').focus();
  type('写到一半');
  app._savePrefs = async () => {};
  app._toggleDemo();
  app._select(BOARD_ID);
  assert.deepEqual([o.rows().length, o.rows().includes('自己的'), $('noteNew').value], [2, false, '']);
  assert.match($('noteNew').getAttribute('title'), /演示/);
  o.write('演示里写的');
  app._switchLang('en');
  assert.equal(o.rows()[2], '演示里写的');
  assert.ok(!/[一-鿿]/.test(o.rows()[0] + o.rows()[1]));
  await app.notes.settled();
  assert.deepEqual([kv.puts, kv.value.notes.length], [puts, 1]);
  app._toggleDemo();
  app._select(BOARD_ID);
  assert.deepEqual(o.rows(), ['自己的']);
});
