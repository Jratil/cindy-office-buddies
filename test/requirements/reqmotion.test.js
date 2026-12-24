// The requirements' page in motion: the window that asks for whom goes on like the office's menu, from page to page and from tab to tab, and a
// card takes the size of its form. The elements have an animate() that notes what it is asked.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { styles } from '../../scripts/build.mjs';
import { reqOffice, stored } from '../helpers/reqoffice.js';

const TABS = ['buddy', 'group', 'chat'];
const TALL = { buddy: 200, group: 260, chat: 420, projects: 180 }; // the window with each of its pages, its lower edge at 600
const box = (left, top, width, height) => ({ left, top, width, height, right: left + width, bottom: top + height, x: left, y: top });
const x = (n) => `translateX(${n}px)`;

/** The page with one requirement, everything in it moving. `of(el)`: what an element was last asked to do. */
async function moving(t, { reduced = false } = {}) {
  const v = await reqOffice({ list: [stored('aaaa1111', '风筝节')], items: { aaaa1111: { text: '放三天', sends: [] } } });
  const { $, app, win, click, ctl, card } = v;
  app.bench.open('reqs');
  const Element = Object.getPrototypeOf($('reqBody'));
  const rect = Element.getBoundingClientRect;
  const moves = [];
  win.getComputedStyle = () => ({ transform: 'none', opacity: '1', zIndex: 'auto' });
  Element.animate = function animate(frames, timing) {
    const a = { onfinish: null, oncancel: null, cancel() {} };
    moves.push([this, frames, timing, a]);
    return a;
  };
  const pop = () => $('reqDialog').querySelector('.req-pop');
  Element.getBoundingClientRect = function measured() {
    if (this.dataset?.tab) return box(30 + TABS.indexOf(this.dataset.tab) * 90, 40, 90, 28);
    if (this !== pop()) return rect.call(this);
    const page = v.item('who-back') ? 'projects' : TABS.find((k) => v.item('who-tab', { tab: k }).getAttribute('aria-pressed') === 'true');
    return box(20, 600 - TALL[page], 300, TALL[page]);
  };
  t.after(() => { delete Element.animate; Element.getBoundingClientRect = rect; });
  click(ctl(card('aaaa1111'), 'send'));
  app.reducedMotion = reduced;
  moves.length = 0;
  return { ...v, moves, pop, of: (el) => moves.findLast(([y]) => y === el) || [], tab: (k) => click(v.item('who-tab', { tab: k })) };
}

test('on to the projects a page comes over from the right while the window takes its size, and back it leaves to there', async (t) => {
  const v = await moving(t);
  const { moves, pop, of, click } = v;
  v.tab('chat');
  pop().querySelector('.req-pop-list').scrollTop = 60;
  moves.length = 0;
  click(v.item('who-projects'));
  let [page, old] = pop().querySelectorAll('.menu-page');
  assert.deepEqual([of(page)[1], of(old)[1].map((k) => k.transform)], [[{ transform: x(300) }, { transform: x(0) }], [x(0), x(-75)]]);
  assert.deepEqual(of(pop())[1], [{ left: '20px', top: '180px', width: '300px', height: '420px' }, { left: '20px', top: '420px', width: '300px', height: '180px' }]);
  assert.deepEqual([page.querySelectorAll('[data-role="to"]').length, old.inert, old.querySelector('.req-pop-list').scrollTop], [2, true, 60], 'the new one is there at once; what leaves stays where it was scrolled to');
  assert.ok(page.style.height, 'its list is not squeezed on the way');
  of(pop())[3].onfinish();
  assert.deepEqual([pop().querySelectorAll('.menu-page').length, page.style.height, pop().classList.contains('is-turning')], [1, '', false]);
  moves.length = 0;
  click(v.item('who-back'));
  [page, old] = pop().querySelectorAll('.menu-page');
  assert.deepEqual([of(old)[1], of(page)[1].map((k) => k.transform)], [[{ transform: x(0) }, { transform: x(300) }], [x(-75), x(0)]]);
});

test('from tab to tab the light goes over, and the list comes from the side of its tab; the one that is on does nothing', async (t) => {
  const v = await moving(t);
  const { moves, pop, of } = v;
  const list = () => pop().querySelector('.req-pop-list');
  const on = () => pop().querySelector('[data-role="who-tab"][aria-pressed="true"]');
  v.tab('buddy');
  assert.equal(moves.length, 0);
  v.tab('chat');
  assert.deepEqual([of(list())[1][0].transform, of(on())[1][0].transform, of(on())[2].pseudoElement], [x(14), x(-180), '::before']);
  assert.deepEqual(of(pop())[1].map((k) => [k.top, k.height]), [['400px', '200px'], ['180px', '420px']]);
  const old = pop().children[1];
  assert.deepEqual([old.style.position, of(old)[1][1].transform], ['absolute', x(-14)], 'what was there goes to the other side, in the window itself');
  of(old)[3].onfinish();
  assert.equal(pop().children.length, 1);
  v.tab('group');
  assert.deepEqual([of(list())[1][0].transform, of(on())[1][0].transform], [x(-14), x(90)]);
  // It is the light that is drawn below the words of all tabs.
  assert.match(styles(), /\.req-pop \.mc-seg button\[aria-pressed="true"\]::before \{[^}]*z-index: -1/);
});

test('a card takes the height of its form, its name and text there all the time; the form of a new one grows down', async (t) => {
  const v = await moving(t);
  const { $, of, click, ctl, card, moves } = v;
  const li = card('aaaa1111');
  li.getBoundingClientRect = () => box(0, 0, 400, li.children[1].hidden ? 90 : 150);
  click(ctl(li, 'edit'));
  assert.deepEqual([of(li)[1], li.style.overflow], [[{ height: '90px' }, { height: '150px' }], 'clip']);
  assert.ok(of(li.querySelector('.req-form .req-form-foot'))[1] && !of(li.querySelector('.req-form'))[1]);
  of(li)[3].onfinish();
  assert.ok(!li.style.overflow);
  click(ctl(li, 'cancel-edit'));
  assert.deepEqual(of(li)[1], [{ height: '150px' }, { height: '90px' }]);
  moves.length = 0;
  click($('reqTop').querySelector('[data-role="new"]'));
  assert.deepEqual(of($('reqNew'))[1].map((k) => k.opacity), [0, 1]);
});

test('with reduced motion the pages, the tabs and the forms are simply there', async (t) => {
  const v = await moving(t, { reduced: true });
  const { moves, pop, click, ctl, card } = v;
  v.tab('chat');
  click(v.item('who-projects'));
  click(v.item('who-back'));
  v.tab('group');
  click(v.item('who-help'));
  assert.deepEqual([pop().children.length, Boolean(pop().querySelector('.req-pop-help'))], [1, true]);
  click(ctl(card('aaaa1111'), 'edit'));
  assert.equal(moves.length, 0);
});

test('a conversation that opens in its card pushes those below it down with the card’s edge, and back up when it closes', async (t) => {
  const v = await reqOffice({ list: [stored('aaaa1111', '风筝节', ['task:k1', 'task:k2'])] });
  const { $, app, win, click, ctl, card } = v;
  app.bench.open('reqs');
  const Element = Object.getPrototypeOf($('reqBody'));
  const rect = Element.getBoundingClientRect;
  const moves = [];
  win.getComputedStyle = () => ({ transform: 'none', opacity: '1', zIndex: 'auto' });
  Element.animate = function animate(frames, timing) { moves.push([this, frames, timing]); return { cancel() {} }; };
  const rows = () => card('aaaa1111').querySelectorAll('.req-member');
  const open = () => Boolean(card('aaaa1111').querySelector('.req-inside'));
  Element.getBoundingClientRect = function measured() {
    if (this === card('aaaa1111')) return box(20, 100, 400, open() ? 240 : 140);
    const at = rows().indexOf(this);
    if (at >= 0) return box(30, 140 + at * 30 + (at && open() ? 100 : 0), 380, at || !open() ? 30 : 130);
    return this === $('reqBody') ? box(0, 0, 440, 800) : box(0, 0, 0, 0);
  };
  t.after(() => { delete Element.animate; Element.getBoundingClientRect = rect; });
  Object.defineProperty(card('aaaa1111'), 'offsetHeight', { get: () => (open() ? 240 : 140), configurable: true });
  app.reducedMotion = false;
  for (const [from, to] of [[140, 240], [240, 140]]) {
    moves.length = 0;
    click(ctl(card('aaaa1111'), 'member', 'task:k1'));
    const of = (el) => moves.findLast(([y]) => y === el) || [];
    const [edge, below] = [of(card('aaaa1111')), of(rows()[1])];
    assert.deepEqual(edge[1], [{ height: `${from}px` }, { height: `${to}px` }]);
    assert.deepEqual(below[1], [{ transform: `translate(0px,${from - to}px)` }, { transform: 'none' }]);
    assert.equal(below[2], edge[2], 'in step: nothing of what opens is seen below them');
    assert.equal(of(rows()[0]).length, 0, 'it stays where it is');
  }
});
