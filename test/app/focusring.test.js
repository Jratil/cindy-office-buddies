// The ring round what has the focus: for whoever uses the keys, not after a press with the pointer (src/app.js, src/view/office.css).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { styles } from '../../scripts/build.mjs';
import { App } from '../../src/app.js';
import { THEMES } from '../../src/office/palette.js';
import { makeT } from '../../src/shared/i18n.js';
import { openPage, stubRenderer } from '../helpers/minidom.js';

test('a press with the pointer takes the ring away, a key that moves about brings it back; what is typed changes nothing', () => {
  const page = openPage();
  const app = new App({ mode: 'plugin' });
  Object.assign(app, { lang: 'zh-CN', t: makeT('zh-CN'), canvas: page.$('office'), theme: THEMES.light, renderer: stubRenderer(), sounds: { play() {}, unlock() {} }, _savePrefs: async () => {} });
  app._bindUi();
  const { classList } = page.doc.documentElement;
  const more = page.$('moreToggle');
  const key = (name) => more.dispatchEvent({ type: 'keydown', key: name, preventDefault() {}, stopPropagation() {} });
  assert.equal(classList.contains('by-pointer'), false);
  for (const name of ['Tab', 'ArrowDown', 'Enter']) {
    more.dispatchEvent({ type: 'pointerdown' });
    assert.equal(classList.contains('by-pointer'), true);
    for (const other of ['a', 'Meta', 'Shift']) key(other);
    assert.equal(classList.contains('by-pointer'), true, 'a letter, or a key held down for something else');
    key(name);
    assert.equal(classList.contains('by-pointer'), false, name);
  }
  assert.match(styles(), /\.by-pointer :focus-visible:not\(input, textarea, select, \[contenteditable\]\) \{ outline: none; \}/, 'a field still shows where one types');
});
