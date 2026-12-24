// The owner's notes on the whiteboard (office/notes.js): what is kept and how two windows' changes come together, and how many
// of them the board in the office shows.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Notes, applyNoteOp, cleanNote, openNotes, validateNotes, NOTES_MAX, NOTE_MAX } from '../../src/office/notes.js';
import { KV_LOCK } from '../../src/host/kvstore.js';
import { KV_BODY_MAX } from '../../src/host/apphost.js';
import { buildModel } from '../../src/office/model.js';
import { buildLayout } from '../../src/office/layout.js';
import { Office } from '../../src/office/behavior.js';
import { Renderer } from '../../src/office/render.js';
import { THEMES } from '../../src/office/palette.js';
import { demoNotes, demoSnapshot } from '../../src/demo/demo.js';
import { makeT } from '../../src/shared/i18n.js';
import { TestCanvas, drawOn } from './stage.js';

const NOON = new Date(2027, 4, 11, 12, 0).getTime();
const HOUR = 3600 * 1000;
const note = (n, more = {}) => ({ id: 'note' + n, text: '第 ' + n + ' 张', ...more });
const some = (n) => Array.from({ length: n }, (_, i) => note(i + 1));
const texts = (list) => list.map((n) => n.id.slice(4)).join('');

test('read back: a line of eighty characters at most, eight notes, each once; whatever is odd is none', () => {
  assert.equal(cleanNote('  两行\n变成 一行\t '), '两行 变成 一行');
  assert.equal([...cleanNote('🪁'.repeat(100))].length, NOTE_MAX);
  assert.equal(validateNotes(some(12), NOON).length, NOTES_MAX);
  assert.deepEqual(validateNotes([note(1), note(1), { id: 'BAD id', text: 'x' }, { id: 'note3', text: '  ' }, { id: 'note4' }, null, 7, note(5, { done: 'x', extra: 1 })], NOON), [note(1), note(5)]);
  for (const odd of [undefined, null, 'x', {}, 3]) assert.deepEqual(validateNotes(odd, NOON), []);
});

test('ticked off, a note is there for the rest of that day and gone the next', () => {
  const list = [note(1), note(2, { done: NOON })];
  assert.equal(texts(validateNotes(list, NOON + 11 * HOUR)), '12', 'eleven at night');
  assert.equal(texts(validateNotes(list, NOON + 12 * HOUR)), '1', 'midnight');
  assert.equal(texts(openNotes(list)), '1');
});

test('a change to the list: written, ticked and not, taken off, moved; the same list back when nothing changes', () => {
  const list = some(3);
  assert.deepEqual(applyNoteOp(list, { kind: 'add', id: 'note4', text: ' 第 4 张 ' }), some(4));
  for (const op of [{ kind: 'add', id: 'note9', text: ' ' }, { kind: 'add', id: 'note1', text: 'x' }, { kind: 'remove', id: 'gone' }, { kind: 'tick', id: 'note1', on: false }, { kind: 'move', id: 'note1', before: 'note2' }, { kind: 'move', id: 'note1', before: 'gone' }, { kind: 'move', id: 'note3', before: null }, { kind: 'what', id: 'note1' }]) {
    assert.ok(applyNoteOp(list, op) === list, JSON.stringify(op));
  }
  const ticked = applyNoteOp(list, { kind: 'tick', id: 'note2', on: true, now: NOON });
  assert.deepEqual(ticked[1], note(2, { done: NOON }));
  assert.deepEqual(applyNoteOp(ticked, { kind: 'tick', id: 'note2', on: false }), list);
  assert.equal(texts(applyNoteOp(list, { kind: 'remove', id: 'note2' })), '13');
  assert.equal(texts(applyNoteOp(list, { kind: 'move', id: 'note1', before: 'note3' })), '213');
  assert.equal(texts(applyNoteOp(list, { kind: 'move', id: 'note1', before: null })), '231');
  assert.equal(texts(applyNoteOp(list, { kind: 'move', id: 'note3', before: 'note1' })), '312');
});

test('a full board takes no more, but in the place of the one ticked off first', () => {
  const full = some(NOTES_MAX);
  const ninth = { kind: 'add', id: 'note9', text: '九' };
  assert.ok(applyNoteOp(full, ninth) === full);
  const ticked = full.map((n, i) => (i === 2 ? { ...n, done: NOON } : i === 5 ? { ...n, done: NOON - HOUR } : n));
  assert.equal(texts(applyNoteOp(ticked, ninth)), '12345789');
});

/** /kv in memory with the pages' lock; `hold`: writes wait until go() is called. */
function kvStore(value = {}) {
  const box = { value, puts: 0, locked: [], refuse: false, hold: false, go: () => {} };
  box.fetchFn = async (_, init) => {
    if (!init) return { ok: true, json: async () => structuredClone(box.value) };
    if (box.hold) await new Promise((r) => { box.go = r; });
    if (box.refuse) return { ok: false, status: 500 };
    box.puts++;
    box.value = JSON.parse(init.body);
    return { ok: true };
  };
  box.locks = { request: (name, fn) => { box.locked.push(name); return fn(); } };
  return box;
}

/** A window's notes over that store. */
function pageOf(kv, more = {}) {
  const said = [];
  const host = { demo: false, now: NOON, kv: kv && { fetchFn: kv.fetchFn, locks: kv.locks }, changed: () => said.push('changed'), saved: () => said.push('saved'), full: () => said.push('full'), ...more };
  return Object.assign(new Notes(host), { host, said });
}
const add = (n) => ({ kind: 'add', ...note(n) });

test('kept beside the other settings under the pages\' lock: a change shows at once, two windows\' changes both land, and nobody else\'s field is touched', async () => {
  const kv = kvStore({ muted: true, notes: [note(1)] });
  const a = pageOf(kv);
  a.take(kv.value.notes);
  assert.equal(a.change(add(2)), true);
  assert.equal(texts(a.list), '12', 'in the page at once');
  assert.deepEqual(a.said, ['changed', 'changed'], 'read, then written: not kept yet');
  kv.value.notes = [note(1), note(7)]; // another window's, meanwhile
  await a.settled();
  assert.equal(texts(kv.value.notes), '172');
  assert.equal(texts(a.list), '172', 'taken on here');
  assert.deepEqual([kv.value.muted, kv.locked, a.said.includes('saved')], [true, [KV_LOCK], true]);
  assert.equal(a.change({ kind: 'remove', id: 'gone' }), false);
  await a.settled();
  assert.equal(kv.puts, 1, 'nothing changed, nothing written');
  // Two changes while a write is on its way: one more write takes both.
  kv.hold = true;
  a.change(add(3));
  await new Promise((r) => setImmediate(r));
  a.change(add(4));
  a.change({ kind: 'tick', id: 'note1', on: true, now: NOON });
  kv.hold = false;
  kv.go();
  await a.settled();
  assert.equal(kv.puts, 3);
  assert.deepEqual([texts(kv.value.notes), kv.value.notes[0].done], ['17234', NOON]);
  // The last one off: no field is left behind.
  for (const n of a.list) a.change({ kind: 'remove', id: n.id });
  await a.settled();
  assert.equal('notes' in kv.value, false);
});

test('yesterday\'s ticked ones leave what is stored with the next write', async () => {
  const kv = kvStore({ notes: [note(1, { done: NOON - 24 * HOUR }), note(2)] });
  const a = pageOf(kv);
  a.take(kv.value.notes);
  assert.equal(texts(a.list), '2');
  a.change(add(3));
  await a.settled();
  assert.equal(texts(kv.value.notes), '23');
});

test('refused, a change stays in the page and goes with the next one; a read from before a change is dropped', async () => {
  const kv = kvStore({});
  const a = pageOf(kv);
  kv.refuse = true;
  a.change(add(1));
  await a.settled();
  assert.deepEqual([texts(a.list), 'notes' in kv.value, a.said.includes('saved')], ['1', false, false]);
  a.take([note(5)]); // what another window has stored: this page's own on top
  assert.equal(texts(a.list), '51');
  kv.refuse = false;
  const seq = a.seq; // a read begins …
  a.change(add(2));
  await a.settled();
  a.take([], seq); // … and ends after the change
  assert.equal(texts(a.list), '12');
  assert.equal(texts(kv.value.notes), '12');
});

test('no room in the plugin\'s storage: said once, kept in the page; taking one off always goes', async () => {
  const kv = kvStore({ looks: 'x'.repeat(KV_BODY_MAX - 60), notes: [note(1)] });
  const a = pageOf(kv);
  a.take(kv.value.notes);
  a.change(add(2));
  await a.settled();
  assert.deepEqual([a.said.filter((x) => x === 'full').length, texts(a.list), texts(kv.value.notes)], [1, '12', '1']);
  a.unsaved = [];
  a.change({ kind: 'remove', id: 'note1' });
  await a.settled();
  assert.equal('notes' in kv.value, false);
});

test('the demo has two of its own, in the page only, and in both languages', async () => {
  const kv = kvStore({ notes: [note(1)] });
  const a = pageOf(kv);
  a.take(kv.value.notes);
  a.host.demo = true;
  a.demo = demoNotes('zh');
  assert.equal(a.list.length, 2);
  assert.deepEqual(validateNotes(a.demo, NOON), a.demo, 'well formed');
  a.change(add(2));
  a.change({ kind: 'tick', id: a.demo[0].id, on: true, now: NOON });
  await a.settled();
  assert.deepEqual([a.open.length, a.unsaved.length, kv.puts, a.said.includes('saved')], [2, 0, 0, false]);
  const en = demoNotes('en', a.demo);
  assert.deepEqual([en.length, en[0].done, en[2].text, /[一-鿿]/.test(en[0].text + en[1].text)], [3, NOON, '第 2 张', false]);
  a.host.demo = false;
  assert.equal(texts(a.list), '1', 'the owner\'s are as they were');
  // Nowhere to keep them (the preview on a given snapshot): in the page.
  const b = pageOf(null);
  b.change(add(3));
  assert.deepEqual([texts(b.list), b.unsaved.length], ['3', 0]);
});

// ── On the board in the office ──

class Canvas extends TestCanvas {
  called(op, args) { this.ops.push({ op, args }); }
}
drawOn(Canvas);

test('the board shows one for each open note, two at most, and none in the group photo; what else is on it stays', () => {
  const model = buildModel(demoSnapshot(0, NOON), { now: NOON });
  const layout = buildLayout(model.teams, 46, new Map(), { entities: model.entities, me: true });
  const office = new Office(layout, { now: NOON, seed: 7 });
  const drawn = (notes, more = {}) => {
    const r = new Renderer(new Canvas());
    r.setTheme(THEMES.light);
    r.setLayout(layout);
    r.resize(layout, 1, 1);
    const board = { title: '今日小结', done: 12, errors: 3, notes, ...more.board };
    const kinds = new Set();
    const get = r.cache.get.bind(r.cache);
    r.cache.get = (key, make) => {
      if (key.startsWith('note|')) kinds.add(key);
      return get(key, make);
    };
    r.draw({ reduced: true, office, model, tick: 1, now: NOON, bubbles: new Map(), t: makeT('zh-CN'), lang: 'zh', arrange: { on: false }, board, camera: more.camera });
    const text = r.canvas.ops.filter((o) => o.op === 'fillText').map((o) => o.args[0]);
    return [kinds.size, ['今日小结', '12', '3', '离 2027', '3 天'].filter((s) => text.includes(s))];
  };
  const day = ['今日小结', '12', '3'];
  assert.deepEqual([0, 1, 2, 8].map((n) => drawn(n)), [[0, day], [1, day], [2, day], [2, day]]);
  assert.equal(drawn(8, { camera: true })[0], 0);
  assert.deepEqual(drawn(8, { board: { countdown: { title: '离 2027', big: '3 天' } } }), [2, ['离 2027', '3 天']], 'counting down, in place of the numbers');
});
