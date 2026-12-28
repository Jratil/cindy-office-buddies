// The workbench in motion: the page has its new layout before anything moves, and each part moves only as it changes, never again while it stays.
// Driven on the page's real markup (test/helpers/minidom.js), whose elements note what animate() is asked.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { App } from '../../src/app.js';
import { THEMES } from '../../src/office/palette.js';
import { makeT } from '../../src/shared/i18n.js';
import { openPage, stubRenderer } from '../helpers/minidom.js';

const MIN = 60000;

/** A made-up office: a project with two tasks. */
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
          { id: 'k2', title: '尾翼配色', status: 'done', lastActivityAt: now - 3 * MIN },
        ],
      }],
    },
    sessions: { state: 'ok', items: [] },
  };
}

/** The office on the page's markup, its requirements bound. Each animate() call is noted in `moves` as [element id, keyframes, timing, animation, the window's size as the page had it by then]. */
function office(page, { reduced = false, width = 1200 } = {}) {
  const moves = [];
  page.win.innerWidth = width;
  for (const id of ['wbHandle', 'wbQuick', 'reqLayer', 'reqDialog']) {
    const el = page.$(id);
    el.animate = (keyframes, timing) => {
      const a = { onfinish: null, oncancel: null, cancelled: false };
      // As a page does it: the cancel event comes a moment after cancel().
      a.cancel = () => {
        a.cancelled = true;
        queueMicrotask(() => a.oncancel && a.oncancel());
      };
      moves.push([id, keyframes, timing, a, page.$('reqLayer').hidden ? '' : page.$('reqLayer').className.match(/is-(\w+)/)[1]]);
      return a;
    };
  }
  const app = new App({ mode: 'plugin' });
  app.lang = 'zh-CN';
  app.t = makeT('zh-CN');
  app.canvas = page.$('office');
  app.renderer = Object.assign(stubRenderer(), { drawBrand() {} });
  app.theme = THEMES.light;
  app.kvFetch = null;
  app._savePrefs = async () => {};
  app.sounds = { play() {}, unlock() {} };
  app.reducedMotion = reduced;
  app._bindMenu();
  app._bindTips();
  app._bindReqs();
  app._ingest(liveSnapshot(Date.now()));
  app._renderChrome();
  return { app, moves };
}
const make = (app, id, name, members = []) => app._reqOp({ kind: 'add', id, name, now: 1, members });
const ev = (type, extra = {}) => ({ type, pointerType: 'mouse', ...extra });
const ids = (moves) => moves.map(([id]) => id);
/** An element's box (client px) as the page would measure it. */
const boxAt = (el, left, top, width, height) => {
  el.getBoundingClientRect = () => ({ left, top, width, height, right: left + width, bottom: top + height, x: left, y: top });
};

test('the handle slides in from the edge as it shows, not again while it stays; again when it comes back', () => {
  const page = openPage();
  const { $ } = page;
  const { app, moves } = office(page);
  assert.equal($('wbHandle').hidden, false);
  assert.deepEqual(ids(moves), ['wbHandle']);
  const [, keyframes, timing] = moves[0];
  assert.deepEqual(keyframes, [{ transform: 'translateX(-100%)' }, { transform: 'none' }], 'from behind the edge');
  assert.ok(timing.duration > 0 && timing.duration <= 250, 'quick');
  make(app, 'reqa0001', '暗色主题', ['task:k1']);
  make(app, 'reqb0002', '宣传片');
  app._renderChrome();
  assert.deepEqual(ids(moves), ['wbHandle'], 'shown already: still');
  // Away while the window is open; back when it closes.
  app.bench.open();
  assert.equal($('wbHandle').hidden, true);
  app.bench.close();
  assert.deepEqual(ids(moves).filter((id) => id === 'wbHandle'), ['wbHandle', 'wbHandle']);
});

test('at the right edge they come from there: the handle, its list, the docked window; moved, the handle glides to its new place', () => {
  const page = openPage();
  const { $ } = page;
  const { app, moves } = office(page);
  app.prefs.reqHandleAt = { side: 'right', y: 0.5 };
  app._setPart('reqs', false);
  moves.length = 0;
  app._setPart('reqs', true);
  assert.deepEqual([ids(moves), moves[0][1][0]], [['wbHandle'], { transform: 'translateX(100%)' }]);
  moves.length = 0;
  app.bench.handle.show();
  assert.match(moves[0][1][0].transform, /^translate\(\d+px, 0px\)/);
  app.bench.handle.hide(false);
  moves.length = 0;
  app.bench.open();
  assert.deepEqual([ids(moves), moves[0][1][0]], [['reqLayer'], { transform: 'translateX(100%)' }]);
  app.bench.close();
  moves.length = 0;
  boxAt($('wbHandle'), 0, 300, 30, 100);
  app.bench.handle.put({ side: 'left', y: 0.2 }, { left: 640, top: 180 });
  assert.deepEqual(moves.map(([id, frames]) => [id, frames]), [['wbHandle', [{ transform: 'translate(640px, -120px)' }, { transform: 'none' }]]]);
});

test('hover shows the list instantly; a keyboard opening grows out beside the handle once', () => {
  const page = openPage();
  const { $ } = page;
  const { app, moves } = office(page);
  const { handle } = app.bench;
  make(app, 'reqa0001', '暗色主题', ['task:k1']);
  moves.length = 0;
  $('wbHandle').dispatchEvent(ev('pointerenter'));
  assert.equal($('wbQuick').hidden, false);
  assert.deepEqual(moves, [], 'hover is immediate');
  handle.hide(false);
  $('reqHandle').focus();
  page.press('ArrowDown');
  assert.deepEqual(ids(moves), ['wbQuick']);
  const [, keyframes, timing] = moves[0];
  assert.equal(keyframes[0].opacity, 0);
  assert.match(keyframes[0].transform, /^translate\(-\d+px, 0px\) scale\(0?\.9\d\)$/, 'from just beside the handle, a little smaller');
  assert.deepEqual(keyframes[1], { opacity: 1, transform: 'none' });
  assert.ok(timing.duration > 0 && timing.duration <= 200);
  $('wbHandle').dispatchEvent(ev('pointerenter'));
  handle.show();
  assert.deepEqual(ids(moves), ['wbQuick'], 'open already: still');
  handle.hide(false);
  handle.show();
  assert.deepEqual(ids(moves), ['wbQuick', 'wbQuick'], 'opened again');
});

test('the docked window slides in from the edge the handle was at, the office laid out beside it already', () => {
  const page = openPage();
  const { $ } = page;
  const { app, moves } = office(page);
  make(app, 'reqa0001', '暗色主题', ['task:k1']);
  for (const open of [
    () => $('reqHandle').click(),
    () => { app.bench.handle.show(true); $('wbQuick').querySelector('[data-req-peek="reqa0001"]').click(); },
    () => { app.bench.handle.show(true); $('wbQuick').querySelector('[data-peek-all]').click(); },
  ]) {
    moves.length = 0;
    open();
    assert.deepEqual(ids(moves), ['reqLayer'], 'one movement, no veil');
    const [, keyframes, timing, , size] = moves[0];
    assert.deepEqual(keyframes, [{ transform: 'translateX(-100%)' }, { transform: 'none' }]);
    assert.ok(timing.duration > 0 && timing.duration <= 250, 'quick');
    assert.equal(size, 'dock', 'it has its place before it moves');
    app.bench.close();
  }
});

test('where there is no room beside the office the window grows out of the handle while the veil darkens; with no opener it rises into place', () => {
  const page = openPage();
  const { $ } = page;
  const { app, moves } = office(page, { width: 899 });
  make(app, 'reqa0001', '暗色主题', ['task:k1']);
  boxAt($('reqHandle'), 0, 300, 24, 80);
  boxAt($('reqDialog'), 200, 100, 760, 600);
  moves.length = 0;
  $('reqHandle').click();
  assert.equal(app.bench.size, 'full');
  assert.deepEqual(ids(moves), ['reqLayer', 'reqDialog']);
  const veil = moves[0];
  assert.deepEqual(veil[1], [{ opacity: 0 }, { opacity: 1 }]);
  const [, keyframes, timing, grow] = moves[1];
  assert.deepEqual(keyframes[0], { opacity: 0, transform: 'scale(.84)' });
  assert.deepEqual(keyframes[1], { opacity: 1, transform: 'none' });
  assert.ok(timing.duration > veil[2].duration && timing.duration <= 300, 'the window a little longer than the veil, and quick');
  // Out of the handle's middle (12, 340), in the dialog's own terms: left of it and partway down.
  assert.equal($('reqDialog').style.transformOrigin, '-188px 240px');
  grow.onfinish();
  assert.equal($('reqDialog').style.transformOrigin, '', 'put back once it has grown');
  app.bench.close();

  // From a row of the list: the same, the card scrolled to before it moves.
  app.bench.handle.show(true);
  moves.length = 0;
  page.doc.scrolled.length = 0;
  $('wbQuick').querySelector('[data-req-peek="reqa0001"]').click();
  assert.deepEqual(ids(moves), ['reqLayer', 'reqDialog']);
  assert.ok(page.doc.scrolled.some((el) => el.dataset.req === 'reqa0001'), 'its card in sight');
  app.bench.close();

  // With no opener: it rises a little into place, from its own middle.
  moves.length = 0;
  app.bench.open('reqs', { whole: true });
  assert.deepEqual(ids(moves), ['reqLayer', 'reqDialog']);
  assert.deepEqual(moves[1][1][0], { opacity: 0, transform: 'translateY(6px) scale(.975)' });
  assert.equal($('reqDialog').style.transformOrigin, '');
});

test('the card a row opens at is scrolled to before the window moves, not while it is scaled down', () => {
  for (const width of [1200, 899]) {
    const page = openPage();
    const { $ } = page;
    const { app } = office(page, { width });
    make(app, 'reqa0001', '暗色主题', ['task:k1']);
    const order = [];
    const scrolled = [];
    scrolled.push = (...els) => {
      order.push('scroll');
      return Array.prototype.push.apply(scrolled, els);
    };
    page.doc.scrolled = scrolled;
    for (const id of ['reqLayer', 'reqDialog']) {
      $(id).animate = () => {
        order.push('move');
        return { onfinish: null, oncancel: null };
      };
    }
    app.bench.handle.show(true);
    $('wbQuick').querySelector('[data-req-peek="reqa0001"]').click();
    assert.deepEqual([...new Set(order)], ['scroll', 'move'], String(width));
  }
});

test('closed while it still grows: it stops there, and the next one opened with no opener grows from its own middle', () => {
  const page = openPage();
  const { $ } = page;
  const { app, moves } = office(page, { width: 899 });
  make(app, 'reqa0001', '暗色主题', ['task:k1']);
  boxAt($('reqHandle'), 0, 300, 24, 80);
  boxAt($('reqDialog'), 200, 100, 760, 600);
  moves.length = 0;
  $('reqHandle').click();
  const grow = moves.find(([id]) => id === 'reqDialog')[3];
  assert.equal($('reqDialog').style.transformOrigin, '-188px 240px');
  app.bench.close();
  assert.equal(grow.cancelled, true);
  assert.equal($('reqDialog').style.transformOrigin, '');
  app.bench.open();
  assert.equal($('reqDialog').style.transformOrigin, '', 'with no opener: from its own middle');
});

test('「展开」 is one movement out of the place beside the office, stopped when the window closes', () => {
  const page = openPage();
  const { $, win } = page;
  win.getComputedStyle = () => ({ opacity: '1', zIndex: 'auto' });
  const { app, moves } = office(page);
  make(app, 'reqa0001', '暗色主题', ['task:k1']);
  const dialog = $('reqDialog');
  dialog.getBoundingClientRect = () => (dialog.classList.contains('is-dock') ?
    { left: 10, top: 59, width: 394, height: 781 } : { left: 80, top: 30, width: 1040, height: 740 });
  $('reqHandle').click();
  moves.length = 0;
  $('wbSize').click();
  assert.equal(app.bench.size, 'full');
  assert.deepEqual(ids(moves), ['reqLayer', 'reqDialog'], 'the veil, then the window');
  const [, keyframes, timing, grow, size] = moves[1];
  assert.equal(size, 'full', 'the page has its new layout before anything moves');
  assert.deepEqual(keyframes, [
    { opacity: .7, transform: 'translate(-70px,29px)', clipPath: 'inset(0 646px -41px 0 round 14px)' },
    { opacity: 1, transform: 'none', clipPath: 'inset(0 round 14px)' },
  ], 'from the docked window\'s place and size');
  assert.ok(timing.duration > 0 && timing.duration <= 250);
  app.bench.close();
  assert.equal(grow.cancelled, true);
});

test('with reduced motion none of it moves: the handle, its list and the window simply show, in every size', () => {
  const page = openPage();
  const { $ } = page;
  const { app, moves } = office(page, { reduced: true });
  make(app, 'reqa0001', '暗色主题', ['task:k1']);
  $('wbHandle').dispatchEvent(ev('pointerenter'));
  assert.equal($('wbQuick').hidden, false);
  $('reqHandle').click();
  assert.equal(app.bench.size, 'dock');
  $('wbSize').click();
  assert.equal(app.bench.size, 'full');
  $('wbSize').click();
  assert.equal(app.bench.size, 'dock');
  app.bench.close();
  assert.equal($('wbHandle').hidden, false);
  assert.deepEqual(moves, []);
  assert.equal($('reqDialog').style.transformOrigin || '', '');
});
