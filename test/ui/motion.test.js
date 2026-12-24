// The page's shared motion (src/ui/motion.js), on elements that note what animate() is asked.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { styles } from '../../scripts/build.mjs';
import { MOTION, EASE_OUT, canMove, originIn, windowIn, popIn, edgeIn, expandIn, stopMotion, withoutMotion, windowOut, playMotion, rowMotion, statusText } from '../../src/ui/motion.js';

/** An element at a box (client px) whose animate() calls are noted in `calls`. */
function el(box = { left: 0, top: 0, width: 100, height: 50 }) {
  const calls = [];
  return {
    calls,
    style: {},
    getBoundingClientRect: () => ({ ...box, right: box.left + box.width, bottom: box.top + box.height, x: box.left, y: box.top }),
    animate(keyframes, timing) {
      const a = { keyframes, timing, onfinish: null, oncancel: null };
      calls.push(a);
      return a;
    },
  };
}

test('presets: quick, the window the slowest and still under 300 ms; the easing slows into place', () => {
  for (const [k, v] of Object.entries(MOTION)) assert.ok(v.duration > 0 && v.duration <= 300, k);
  assert.ok(MOTION.window.duration > MOTION.veil.duration && MOTION.window.duration > MOTION.popover.duration);
  assert.equal(MOTION.window.easing, EASE_OUT);
  assert.ok(Object.isFrozen(MOTION) && Object.isFrozen(MOTION.window), 'the same for everyone');
});

test('what may move: an element that can animate, not with reduced motion', () => {
  assert.equal(canMove(el()), true);
  assert.equal(canMove(el(), true), false);
  assert.equal(canMove({ style: {} }), false, 'a page without animate()');
  assert.equal(canMove(null), false);
});

test('a window out of what opened it: the veil darkens, the dialog grows from the middle of that box', () => {
  const veil = el();
  const dialog = el({ left: 200, top: 100, width: 600, height: 400 });
  const a = windowIn(veil, dialog, { from: { left: 0, top: 300, width: 24, height: 80 } });
  assert.deepEqual(veil.calls.map((c) => c.keyframes), [[{ opacity: 0 }, { opacity: 1 }]]);
  assert.equal(veil.calls[0].timing, MOTION.veil);
  assert.equal(dialog.calls.length, 1);
  assert.equal(a, dialog.calls[0]);
  assert.deepEqual(a.keyframes, [{ opacity: 0, transform: 'scale(.84)' }, { opacity: 1, transform: 'none' }]);
  assert.equal(a.timing, MOTION.window);
  assert.equal(dialog.style.transformOrigin, '-188px 240px', "the opener's middle (12, 340) in the dialog's own terms");
  a.onfinish();
  assert.equal(dialog.style.transformOrigin, '', 'put back once it has come');
  windowIn(veil, dialog, { from: { left: 0, top: 0, width: 10, height: 10 } }).oncancel();
  assert.equal(dialog.style.transformOrigin, '', 'or once it is stopped');
  assert.equal(originIn(dialog, { left: 900, top: 20, width: 40, height: 20 }), '720px -70px', 'up and to the right of it: a menu item');
});

test('a window with no opener rises a little into place from its own middle, whatever was set before', () => {
  const dialog = el();
  dialog.style.transformOrigin = '5px 5px';
  const a = windowIn(el(), dialog);
  assert.deepEqual(a.keyframes[0], { opacity: 0, transform: 'translateY(6px) scale(.975)' });
  assert.equal(dialog.style.transformOrigin, '');
});

test('a menu or list: from a little smaller and clear, a few px toward what opened it, growing from where it hangs', () => {
  const m = el();
  const a = popIn(m, { origin: '180px 0', dy: -4 });
  assert.deepEqual(a.keyframes, [{ opacity: 0, transform: 'translate(0px, -4px) scale(.97)' }, { opacity: 1, transform: 'none' }]);
  assert.equal(a.timing, MOTION.popover);
  assert.equal(m.style.transformOrigin, '180px 0');
  const side = el();
  side.style.transformOrigin = '0 48px';
  popIn(side, { dx: -6, dy: 0 });
  assert.equal(side.style.transformOrigin, '0 48px', 'none given: the one it has');
  assert.equal(side.calls[0].keyframes[0].transform, 'translate(-6px, 0px) scale(.97)');
});

test('a tab slides in from behind the edge it hangs on', () => {
  const move = edgeIn(el());
  assert.deepEqual(move.keyframes, [{ transform: 'translateX(-100%)' }, { transform: 'none' }]);
  assert.equal(move.timing, MOTION.edge);
});

test('with reduced motion, or where nothing can animate, nothing moves and nothing is left set', () => {
  const veil = el();
  const dialog = el();
  assert.equal(windowIn(veil, dialog, { from: { left: 0, top: 0, width: 1, height: 1 }, reduced: true }), null);
  assert.equal(popIn(dialog, { origin: '1px 1px', reduced: true }), null);
  assert.equal(edgeIn(dialog, { reduced: true }), null);
  assert.equal(veil.calls.length + dialog.calls.length, 0);
  assert.equal(dialog.style.transformOrigin, undefined);
  const still = { style: {} };
  assert.equal(windowIn(el(), still, { from: { left: 0, top: 0, width: 1, height: 1 } }), null);
  assert.equal(popIn(still), null);
  assert.equal(edgeIn(still), null);
});

test('a part opening in place grows down from nothing to its height as it clears, nothing of it showing outside meanwhile', () => {
  const part = el({ left: 0, top: 0, width: 300, height: 180.4 });
  part.style.overflow = 'auto';
  const a = expandIn(part);
  assert.deepEqual(a.keyframes, [{ height: '0px', opacity: 0 }, { height: '180px', opacity: 1 }]);
  assert.equal(a.timing, MOTION.expand);
  assert.equal(part.style.overflow, 'clip', 'while it grows');
  a.onfinish();
  assert.equal(part.style.overflow, 'auto', 'as it was, once grown');
  const plain = el({ left: 0, top: 0, width: 300, height: 40 });
  expandIn(plain).oncancel();
  assert.equal(plain.style.overflow, '', 'or stopped');
  // Nothing to grow, or nothing may move: nothing happens.
  const flat = el({ left: 0, top: 0, width: 300, height: 0 });
  assert.equal(expandIn(flat), null);
  assert.equal(flat.calls.length, 0);
  const still = el();
  assert.equal(expandIn(still, { reduced: true }), null);
  assert.equal(still.style.overflow, undefined);
});

test('enter, return and reflow timings stay paired', () => {
  const pairs = [['window', 'windowOut', 200, 120], ['veil', 'veilOut', 140, 100],
    ['search', 'searchOut', 160, 100], ['popover', 'popoverOut', 130, 90],
    ['edge', 'edgeOut', 150, 100], ['expand', 'collapse', 170, 120], ['tip', 'tipOut', 100, 70]];
  for (const [a, b, enter, leave] of pairs) {
    assert.deepEqual([MOTION[a].duration, MOTION[b].duration], [enter, leave], a);
  }
  assert.equal(MOTION.tab.duration, 140);
  assert.equal(MOTION.move.duration, 160);
  assert.equal(MOTION.collapse.easing, MOTION.tab.easing);
});

test('a late cancel from the previous window cannot reset a new origin', () => {
  const dialog = el();
  const layer = el();
  layer.contains = (node) => node === dialog;
  const grow = windowIn(layer, dialog);
  windowOut(layer, dialog);
  const next = windowIn(layer, dialog, { from: { left: 0, top: 0, width: 24, height: 24 } });
  grow.oncancel();
  assert.equal(dialog.style.transformOrigin, '12px 12px');
  next.onfinish();
  assert.equal(dialog.style.transformOrigin, '');
  stopMotion(layer);
});

test('stopping the owner also removes displaced children and runs each cleanup once', () => {
  const layer = el();
  const owner = el();
  const child = el();
  owner.closest = () => layer;
  let n = 0;
  const move = playMotion(child, [{ opacity: 1 }, { opacity: 0 }], MOTION.fadeOut, { owner, done: () => n++ });
  stopMotion(layer);
  move.oncancel();
  move.onfinish();
  assert.equal(n, 1);
});

test('changing the source clears in-flight motion and suppresses old visuals through nested renders', () => {
  const box = el();
  const note = el();
  expandIn(box);
  assert.equal(box.style.overflow, 'clip');
  withoutMotion(() => {
    assert.equal(box.style.overflow, '');
    withoutMotion(() => assert.equal(popIn(box), null));
    statusText(note, 'updated', false);
    assert.equal(note.textContent, 'updated');
    assert.equal(note.calls.length, 0);
  });
  assert.equal(canMove(box), true);
  assert.throws(() => withoutMotion(() => { throw new Error('render'); }), /render/);
  assert.equal(canMove(box), true);
});

test('a runtime that rejects keyframes still releases temporary layout styles', () => {
  const box = el();
  box.animate = () => { throw new TypeError('unsupported'); };
  assert.equal(expandIn(box), null);
  assert.equal(box.style.overflow, '');
  assert.equal(windowIn(null, box, { from: { left: 0, top: 0, width: 20, height: 10 } }), null);
  assert.equal(box.style.transformOrigin, '');
});

test('a row that goes leaves a picture of itself, but not one that is folded away: the rows below come into its very place', () => {
  for (const [kind, pictures] of [['list', 1], ['fold', 0]]) {
    let made = 0;
    // Only the host of a picture is made here: the picture itself needs a real page, and without one there is none.
    const doc = { defaultView: { getComputedStyle: () => ({ opacity: '1' }) }, createElement: () => { made++; return { classList: { add() {} }, setAttribute() {}, append() {}, remove() {}, style: {} }; } };
    const row = (key, top) => ({ ...el({ left: 0, top, width: 300, height: 40 }), key, isConnected: true, ownerDocument: doc, getClientRects: () => [1], closest: () => null, matches: () => false });
    let rows = [row('head', 0), row('card', 50), row('below', 100)];
    const root = { ...el({ left: 0, top: 0, width: 300, height: 400 }), id: 'list', isConnected: true, ownerDocument: doc, scrollTop: 0, getClientRects: () => [1], closest: () => null, querySelectorAll: () => rows };
    const move = rowMotion(root, '.row', (x) => x.key, false, kind);
    const below = row('below', 50);
    rows = [rows[0], below];
    move();
    assert.equal(made, pictures, kind);
    assert.deepEqual(below.calls.map((c) => c.keyframes[0].transform), ['translate(0px,50px)'], 'what is below moves up');
  }
});

test('a row of a list keeps no bullet in its picture, which lies outside of the list', () => {
  assert.match(styles(), /\.co-copy \{[^}]*list-style: none/);
});
