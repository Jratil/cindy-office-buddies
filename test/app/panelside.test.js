// The side panel leaves whoever it is about in sight: on the right, or on the left where they are under it (app.js _sidePanel).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { App } from '../../src/app.js';
import { makeT } from '../../src/shared/i18n.js';
import { THEMES } from '../../src/office/palette.js';
import { openPage, stubRenderer } from '../helpers/minidom.js';

/** The office on demo data in a stage of `width`; `put(x)`: where the next one selected stands. */
function office(width) {
  const page = openPage();
  const app = new App({ mode: 'plugin' });
  app.lang = 'zh-CN';
  app.t = makeT('zh-CN');
  app.canvas = page.$('office');
  app.renderer = stubRenderer();
  app.theme = THEMES.light;
  app.kvFetch = null;
  app.prefs.demo = true;
  app._useDemo();
  const stage = page.$('stage');
  Object.defineProperty(stage, 'clientWidth', { value: width });
  stage.getBoundingClientRect = () => ({ left: 0, top: 0, width, height: 800 });
  app.canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width, height: 1600 });
  const ids = [...app.office.actors.keys()];
  let k = 0;
  const select = (x) => {
    app._focusOf = () => ({ box: { x, y: 100, w: 20, h: 30 }, anchor: { x: x + 10, y: 110 } });
    app._select(ids[k++ % ids.length]);
    return page.$('sidepanel').classList.contains('is-left') ? 'left' : 'right';
  };
  return { app, page, select };
}

test('on the right; on the left for somebody at the right-hand side; it changes sides only when it has to', () => {
  const { app, select } = office(1200);
  assert.equal(select(200), 'right');
  assert.equal(select(1000), 'left');
  assert.equal(select(600), 'left', 'clear of it: the panel stays where it is');
  assert.equal(select(300), 'right');
  assert.equal(select(860), 'left', 'just under its edge');
  app._select(null);
  app.page = null;
  assert.equal(select(600), 'right', 'opened anew: on the right again');
});

test('with no room for both sides it stays on the right, and the same one selected again moves nothing', () => {
  const narrow = office(660);
  assert.equal(narrow.select(500), 'right');
  const { app, page, select } = office(1200);
  select(1000);
  const id = app.selectedId;
  app._focusOf = () => ({ box: { x: 100, y: 100, w: 20, h: 30 }, anchor: { x: 110, y: 110 } });
  app._renderPanel(); // they walked to the other side meanwhile
  assert.equal(app.selectedId, id);
  assert.ok(page.$('sidepanel').classList.contains('is-left'), 'it does not follow them about');
});
