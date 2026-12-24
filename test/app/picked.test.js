// Whoever is picked on the office stays where it was picked: the sheet of a narrow page comes up over nothing that matters (app.js _keepInSight),
// and a desk is a desk also while its owner is somewhere else.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { App } from '../../src/app.js';
import { makeT } from '../../src/shared/i18n.js';
import { THEMES } from '../../src/office/palette.js';
import { openPage, stubRenderer } from '../helpers/minidom.js';

const DESK = { x: 40, y: 300, w: 60, h: 90 };
const PERSON = { x: 200, y: 1500, w: 30, h: 40 }; // on a break, far down

/**
 * The demo's office in a page of `width`, 800 px of it on show, with a sheet of 500 px once somebody is picked. `click(hit)` presses what
 * the renderer says is there; `went`: where the office was sent to.
 */
function office({ width = 480, scrollTop = 0 } = {}) {
  const page = openPage();
  const { $ } = page;
  page.win.innerWidth = width;
  const app = new App({ mode: 'plugin' });
  const went = [];
  Object.assign(app, { lang: 'zh-CN', t: makeT('zh-CN'), canvas: $('office'), theme: THEMES.light, kvFetch: null });
  app.renderer = Object.assign(stubRenderer(), { quietBox: () => DESK, quietAnchor: () => ({ x: 70, y: 380 }), personRect: () => PERSON, screenPos: () => ({ x: 215, y: 1510 }), catAt: () => false, bowlAt: () => false });
  app.prefs.demo = true;
  app._useDemo();
  const sc = $('scroller');
  Object.defineProperty(sc, 'clientHeight', { value: 800 });
  Object.defineProperty($('sidepanel'), 'offsetHeight', { value: 500 });
  sc.scrollTop = scrollTop;
  sc.scrollTo = (to) => { went.push(to.top); sc.scrollTop = to.top; };
  const who = [...app.office.actors.values()].find((a) => a.entity.kind === 'task' && app.layout.desks.has(a.id));
  who.mode = 'activity';
  const click = (hit) => {
    app.renderer.hitTest = () => hit;
    app._onClick({ clientX: 5, clientY: 5 });
    return went.splice(0);
  };
  return { app, page, $, sc, who, went, click, id: who.id };
}

test('a desk picked while its owner is somewhere else: the desk stays in sight above the sheet, moved no more than it needs', () => {
  // Under where the sheet comes: up just as far as its lower edge and a little room need (300 px are left of the office).
  const o = office();
  assert.deepEqual(o.click({ id: o.id, desk: true }), [300 + 90 + 24 - 300]);
  assert.equal(o.app.selectedId, o.id);
  assert.equal(o.$('sheetSpacer').style.height, '500px', 'so that the last rows can stand above it too');
  // In sight already, or only just not at the top.
  assert.deepEqual(office({ scrollTop: 200 }).click({ id: o.id, desk: true }), []);
  assert.deepEqual(office({ scrollTop: 290 }).click({ id: o.id, desk: true }), [300 - 24]);
  // Picked at themselves: where they are.
  assert.deepEqual(office({ scrollTop: 1300 }).click({ id: o.id }), []);
  assert.deepEqual(office({ scrollTop: 1000 }).click({ id: o.id }), [1500 + 40 + 24 - 300]);
  // At their desk they are the desk.
  const at = office({ scrollTop: 1300 });
  at.who.mode = 'sitting';
  assert.deepEqual(at.click({ id: at.id, desk: true }), []);
});

test('higher than what is left of the office, its top is in sight; near the edge the room around it shrinks', () => {
  const o = office();
  o.app.renderer.quietBox = () => ({ ...DESK, h: 400 });
  assert.deepEqual(o.click({ id: o.id, desk: true }), [300]);
  const p = office();
  p.app.renderer.quietBox = () => ({ ...DESK, h: 280 });
  assert.deepEqual(p.click({ id: p.id, desk: true }), [300 + 280 + 10 - 300]);
  const q = office({ scrollTop: 40 });
  q.app.renderer.quietBox = () => ({ ...DESK, y: 10 });
  assert.deepEqual(q.click({ id: q.id, desk: true }), [0], 'never above the office');
});

test('one after another with the sheet up; nothing moves on a wide page, nor when the picking ends', () => {
  const o = office();
  o.click({ id: o.id, desk: true });
  const other = [...o.app.office.actors.values()].find((a) => a.id !== o.id && a.entity.kind === 'task' && o.app.layout.desks.has(a.id));
  other.mode = 'activity';
  o.app.renderer.quietBox = () => ({ ...DESK, y: 700 });
  assert.deepEqual(o.click({ id: other.id, desk: true }), [700 + 90 + 24 - 300]);
  assert.deepEqual([o.click(null), o.app.selectedId, o.app.selectedDesk], [[], null, false]);
  assert.equal(o.$('sheetSpacer').style.height, '0px');
  const wide = office({ width: 1200 });
  assert.deepEqual(wide.click({ id: wide.id, desk: true }), []);
});

test('named in a list, it is themselves the office goes to; from the menu on their desk it stays there', () => {
  const o = office();
  const frame = [];
  globalThis.requestAnimationFrame = (f) => frame.push(f);
  o.app._select(o.id, true);
  for (const f of frame) f(); // the sheet is up by then
  assert.deepEqual([o.went.splice(0), o.app.selectedDesk], [[1510 - 300 / 2], false]);
  // The menu: its details, and opening them in Cindy.
  for (const act of ['details', 'open']) {
    const m = office({ scrollTop: 100 });
    m.app._openSelected = () => {};
    m.app.renderer.hitTest = () => ({ id: m.id, desk: true });
    const at = m.app.officeMenu.under(5, 5);
    m.app.officeMenu.open(at);
    m.app.officeMenu.rows.find((r) => r.id === act).run(m.app, at);
    assert.deepEqual([m.app.selectedId, m.app.selectedDesk, m.went], [m.id, true, [114]], act);
  }
});

test('a buddy by their name plate: picked, and the pointer says so; the name of an area picks nobody', () => {
  const o = office();
  const buddy = o.app.layout.zones.find((z) => o.app.model.entities.has(z.teamId));
  const area = o.app.layout.zones.find((z) => z.key && z.team && z.team.kind === 'project');
  const over = (key) => {
    o.app.renderer.hitTest = () => null;
    o.app.renderer.labelAt = () => ({ key, x: 0, y: 0, w: 9, h: 9, full: 'x' });
    o.app._onHover({ clientX: 5, clientY: 5 });
    return o.app.canvas.style.cursor;
  };
  assert.equal(over(buddy.key), 'pointer');
  o.click(null);
  assert.deepEqual([o.app.selectedId, o.app.selectedDesk], [buddy.teamId, true]);
  assert.equal(over(area.key), 'default');
  o.click(null);
  assert.equal(o.app.selectedId, null);
});

test('the side panel leaves the desk that was picked free, and the card stands by a desk whose owner is out of sight', () => {
  const o = office({ width: 1200 });
  const stage = o.$('stage');
  Object.defineProperty(stage, 'clientWidth', { value: 1200 });
  const seen = [];
  const focusOf = o.app._focusOf.bind(o.app);
  o.app._focusOf = (id, desk) => { const f = focusOf(id, desk); seen.push(f.box); return f; };
  o.click({ id: o.id, desk: true });
  assert.ok(seen.length && seen.every((b) => b === DESK));
  // Pointed at: by them as long as they can be seen, else by the desk the pointer is on.
  const box = (scrollTop, desk) => {
    o.app._select(null);
    o.app._setHover(null);
    o.sc.scrollTop = scrollTop;
    seen.length = 0;
    o.app._setHover(o.id, desk);
    return seen.at(-1);
  };
  assert.equal(box(0, true), DESK);
  assert.equal(box(1000, true), PERSON);
  assert.equal(box(0, false), PERSON);
});
