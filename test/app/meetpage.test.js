// The meeting room on the page: selected like the whiteboard, its panel's buttons, what is said over the room, and the note that a meeting is
// on where the view does not reach.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { App } from '../../src/app.js';
import { TICK_MS } from '../../src/office/behavior.js';
import { MEET_ID } from '../../src/office/meeting.js';
import { BOARD_ID } from '../../src/office/summary.js';
import { makeT } from '../../src/shared/i18n.js';
import { THEMES } from '../../src/office/palette.js';
import { openPage, stubRenderer } from '../helpers/minidom.js';

/** The office on demo data, everybody in their place. */
function office(page) {
  globalThis.window.devicePixelRatio = 2;
  const app = new App({ mode: 'plugin' });
  app.lang = 'zh-CN';
  app.t = makeT('zh-CN');
  app.canvas = page.$('office');
  app.renderer = stubRenderer();
  app.theme = THEMES.light;
  app.kvFetch = null;
  app._savePrefs = async () => {};
  app.sounds = { play() {}, unlock() {} };
  app.prefs.demo = true;
  app.prefs.details = 'list'; // as a card: test/app/detailscard.test.js
  app._useDemo();
  let now = Date.now();
  const step = (ms) => {
    for (const end = now + ms; now < end;) {
      now += TICK_MS;
      app.tick++;
      app._step(now);
    }
  };
  step(7000);
  return { app, step, at: () => now };
}

test('the room is reached with Tab and by a click; its panel names it and offers no task to open', () => {
  const page = openPage();
  const { app } = office(page);
  const { $ } = page;
  assert.ok(app._navOrder().includes(MEET_ID));
  app.renderer.hitTest = () => ({ id: MEET_ID, meet: true });
  app._onClick({ clientX: 5, clientY: 5 });
  assert.equal(app.selectedId, MEET_ID);
  assert.equal($('sidepanel').hidden, false);
  assert.equal($('spTitle').textContent, '会议室');
  for (const id of ['spOpen', 'spLook', 'spNote', 'spError']) assert.equal($(id).hidden, true, id);
  assert.ok($('spFields').classList.contains('is-stacked'));
  app._select(BOARD_ID);
  assert.ok(!$('spFields').classList.contains('is-stacked'), 'only there');
  // Pointed at, it has a card of its own.
  app._select(null);
  app._setHover(MEET_ID);
  assert.ok($('hovercard').innerHTML.includes('会议室'));
});

test('a crew called from the panel: the panel follows the meeting; what is said goes over the speaker as it is their turn', async () => {
  const page = openPage();
  const { app, step } = office(page);
  const { $ } = page;
  app._select(MEET_ID);
  const crew = app.meetRoom.crews().find((c) => app.office.meetings.wouldCome(c).length >= 3);
  const button = $('spFields').querySelectorAll('[data-meet]').find((b) => b.dataset.meet === crew.id);
  await app._meetAct(button);
  assert.equal(app.meetRoom.current.crew.id, crew.id);
  assert.match($('spStatus').innerHTML, /开会中/);
  while (app.meetRoom.current.phase === 'gather') step(TICK_MS);
  const first = app.meetRoom.current.speaker;
  assert.equal(app.bubbles.get(first).kind, 'say');
  assert.ok($('spSay').textContent.includes(app._nameOf(app.model.entities.get(first))));
  step(5000 + 2 * TICK_MS);
  const second = app.meetRoom.current.speaker;
  assert.notEqual(second, first);
  assert.ok(!app.bubbles.has(first) || app.bubbles.get(first).kind !== 'say', 'one at a time');
  while (app.meetRoom.current) step(TICK_MS);
  assert.match($('spStatus').innerHTML, /空着/);
  assert.ok($('spFields').innerHTML.includes('data-meet-copy'));
});

test('a meeting out of sight is told of, unless somebody out there needs the owner; a click goes to the room', () => {
  const page = openPage();
  const { app, at } = office(page);
  const { $ } = page;
  const sc = $('scroller');
  sc.scrollTop = 0;
  Object.defineProperty(sc, 'clientHeight', { value: 500 });
  const quiet = () => { for (const e of app.model.entities.values()) if (e.status === 'awaiting' || e.status === 'error') e.status = 'idle'; };
  quiet();
  app.renderer.meetBox = () => ({ x: 20, y: 900, w: 200, h: 160 });
  app._updateOffscreen();
  assert.equal($('offscreen').hidden, true, 'nobody meets');
  const crew = app.meetRoom.crews().find((c) => app.office.meetings.wouldCome(c).length >= 2);
  app.meetRoom.call(crew.id, at());
  app._updateOffscreen();
  assert.equal($('offscreen').hidden, false);
  assert.ok($('offscreen').innerHTML.startsWith('↓') && $('offscreen').innerHTML.includes('在开会'));
  assert.equal($('offscreen').dataset.target, MEET_ID);
  sc.scrollTop = 800;
  app._updateOffscreen();
  assert.equal($('offscreen').hidden, true, 'in sight');
  sc.scrollTop = 1200;
  app._updateOffscreen();
  assert.ok($('offscreen').innerHTML.startsWith('↑') && $('offscreen').classList.contains('is-up'));
  // Somebody waiting below comes first.
  const e = [...app.model.entities.values()].find((x) => x.kind === 'task' && app.office.actors.has(x.id));
  e.status = 'awaiting';
  app.office.actors.get(e.id).screenY = 5000;
  app._updateOffscreen();
  assert.equal($('offscreen').dataset.target, e.id);
});
