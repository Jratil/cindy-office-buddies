// What the team's area and the shared desks are for: behind the "?" at their names (office/render.js drawHelp, app.js _labelHover).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { App } from '../../src/app.js';
import { makeT, hasString } from '../../src/shared/i18n.js';
import { areaHelp } from '../../src/ui/tips.js';
import { AREAS_EXPLAINED } from '../../src/office/model.js';
import { THEMES } from '../../src/office/palette.js';
import { openPage, stubRenderer } from '../helpers/minidom.js';

/** The demo office; whatever is at a point: a name (`name`), a "?" (`help`, `near`: only for a finger). */
function office() {
  const page = openPage();
  const app = new App({ mode: 'plugin' });
  const at = { name: null, help: null, near: null };
  const box = { x: 40, y: 40, w: 90, h: 18 };
  const rect = (kind) => (kind ? { ...box, key: app.layout.zones.find((z) => z.kind === kind).key, full: kind } : null);
  const renderer = Object.assign(stubRenderer(), { catAt: () => false, bowlAt: () => false, labelAt: () => rect(at.name), helpAt: (x, y, slack = 0) => { const r = rect(at.help || (slack ? at.near : null)); return r && { ...r, full: undefined }; } });
  Object.assign(app, { lang: 'zh-CN', t: makeT('zh-CN'), canvas: page.$('office'), renderer, theme: THEMES.light, kvFetch: null, _savePrefs: async () => {} });
  app.prefs.demo = true;
  app._useDemo();
  const tip = page.$('labelTip');
  const shown = () => (tip.hidden ? null : tip.querySelectorAll('div').length ? tip.querySelectorAll('div').map((d) => d.textContent) : [tip.textContent]);
  const ev = { clientX: 50, clientY: 50 };
  return { app, at, shown, hover: () => app._onHover(ev), press: (pointerType) => app._onClick({ ...ev, pointerType }) };
}

test('pointed at, the name of the shared desks or of the team at work says who sits there; the name of a project says nothing more', () => {
  const { app, at, shown, hover } = office();
  for (const kind of AREAS_EXPLAINED) {
    at.name = kind;
    hover();
    assert.deepEqual(shown(), [kind, areaHelp(kind, app.t)]);
    assert.equal(app.canvas.style.cursor, 'default');
    at.help = kind;
    hover();
    assert.equal(app.canvas.style.cursor, 'help');
    at.help = null;
  }
  at.name = null;
  hover();
  assert.equal(shown(), null);
  for (const kind of ['project', 'remote', 'companion', undefined]) assert.equal(areaHelp(kind, app.t), '', String(kind));
  for (const lang of ['zh-CN', 'en']) for (const kind of AREAS_EXPLAINED) assert.ok(hasString(lang, 'area_help_' + kind));
});

test('a finger on the "?", or a little beside it, has it said; the next press elsewhere takes it away', () => {
  const { app, at, shown, press } = office();
  at.near = 'standalone';
  press('mouse');
  assert.equal(shown(), null, 'beside it with the mouse is beside it');
  press('touch');
  assert.deepEqual(shown(), ['零散会话', areaHelp('standalone', app.t)]);
  at.near = null;
  press('touch');
  assert.equal(shown(), null);
  assert.equal(app.selectedId, null, 'nobody is picked with it');
});
