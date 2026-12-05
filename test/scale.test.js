import { test } from 'node:test';
import assert from 'node:assert/strict';
import { crispScales, pickScale } from '../src/render.js';

test('every crisp scale puts a whole number of device pixels under each art pixel', () => {
  for (const dpr of [1, 1.25, 1.5, 2, 3]) {
    const scales = crispScales(dpr);
    assert.ok(scales.length > 0, `dpr ${dpr}`);
    for (const s of scales) {
      const k = s * dpr;
      assert.ok(Math.abs(k - Math.round(k)) < 1e-9, `dpr ${dpr} scale ${s}`);
      assert.ok(24 * s >= 8 && 24 * s <= 56, `dpr ${dpr} tile ${24 * s}`);
    }
  }
});

test('Cindy sidebar widths keep 24 px tiles instead of dropping to 12 px', () => {
  for (const dpr of [1, 2]) {
    for (const cw of [385, 400, 420]) {
      const { scale, widthTiles } = pickScale(cw, dpr);
      assert.equal(scale, 1, `cw ${cw} dpr ${dpr}`);
      assert.ok(widthTiles >= 16, `cw ${cw} dpr ${dpr}`);
    }
  }
});

test('wide windows get at least 40 tiles at a crisp scale', () => {
  for (const dpr of [1, 2]) {
    const { scale, widthTiles } = pickScale(1440, dpr);
    assert.ok(widthTiles >= 40, `dpr ${dpr}`);
    assert.equal((scale * dpr) % 1, 0, `dpr ${dpr}`);
  }
});

import { chooseWideScale, activeBottom } from '../src/layout.js';

const zone = (y, h, quietOnly = false, kind = 'team') => ({ kind, y, h, team: { quietOnly } });

test('wide windows: the biggest scale whose first screen shows everyone who is around', () => {
  // At 36 px tiles the busy part ends at row 30 (too tall for 851 px); at 24 px, row 30 fits.
  const trialAt = (w) => ({ zones: w <= 40 ? [zone(3, 27), zone(32, 9, true)] : [zone(3, 20), zone(25, 5), zone(31, 9, true)] });
  assert.deepEqual(chooseWideScale([2, 1.5, 1, 0.5], 1440, 851, trialAt, 24), { scale: 1, widthTiles: 60 });
  // A small office fits at the bigger scale: keep it big.
  const small = () => ({ zones: [zone(3, 15), zone(20, 9, true)] });
  assert.deepEqual(chooseWideScale([2, 1.5, 1, 0.5], 1440, 851, small, 24), { scale: 1.5, widthTiles: 40 });
  // Nothing fits: never smaller than 24 px tiles (scale 0.5 would be 12 px).
  const huge = () => ({ zones: [zone(3, 200)] });
  assert.deepEqual(chooseWideScale([2, 1.5, 1, 0.5], 1440, 851, huge, 24), { scale: 1, widthTiles: 60 });
});

test('empty-desk projects and the lobby do not count toward what must fit', () => {
  assert.equal(activeBottom({ zones: [zone(3, 10), zone(15, 30, true), zone(14, 6, false, 'lobby'), { kind: 'lounge', y: 13, h: 7 }] }), 20);
});
