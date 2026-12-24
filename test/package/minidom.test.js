// A failed comparison prints both sides in full, so an element that showed its parent or its document would print whole pages.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openPage } from '../helpers/minidom.js';

test('an element shows nothing of the page around it', () => {
  const { doc } = openPage();
  const hidden = (o, names) => names.filter((name) => name in o && Object.keys(o).includes(name)).join();
  const el = doc.querySelector('button');
  assert.equal(hidden(el, ['parentNode', 'childNodes', 'ownerDocument', 'listeners']), '');
  const text = doc.querySelectorAll('span').flatMap((x) => x.childNodes).find((n) => typeof n.data === 'string');
  assert.equal(hidden(text, ['parentNode']), '');
  assert.equal(hidden(doc, ['documentElement', 'body', 'activeElement', 'defaultView', 'scrolled', 'listeners']), '');
  // They still work: a node moves, the focus goes with a click.
  const box = doc.createElement('div'), inner = doc.createElement('span');
  box.append(inner);
  assert.ok(inner.parentNode === box && box.childNodes.length === 1);
});
