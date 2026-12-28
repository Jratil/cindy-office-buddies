import { test } from 'node:test';
import assert from 'node:assert/strict';
import { crispScales, pickScale, baseScale } from '../../src/office/render.js';
import { buildLayout } from '../../src/office/layout.js';
import { buildModel } from '../../src/office/model.js';
import { demoSnapshot } from '../../src/demo/demo.js';

// A wider window re-wraps the office (more rooms side by side), it never zooms it.

test('every crisp scale puts a whole number of device pixels under each art pixel', () => {
  for (const dpr of [1, 1.25, 1.5, 2, 3]) {
    const scales = crispScales(dpr);
    assert.ok(scales.length > 0, `dpr ${dpr}`);
    for (const s of scales) {
      const k = s * dpr;
      assert.ok(Math.abs(k - Math.round(k)) < 1e-9, `dpr ${dpr} scale ${s}`);
    }
  }
});

test('one tile size per screen: 24 CSS px at 1x and 2x, the closest crisp size otherwise', () => {
  const tile = (dpr) => 24 * baseScale(dpr);
  assert.equal(tile(1), 24);
  assert.equal(tile(2), 24);
  assert.equal(tile(3), 24);
  assert.ok(Math.abs(tile(1.25) - 19.2) < 1e-9);
  assert.ok(Math.abs(tile(1.5) - 16) < 1e-9); // 16 and 32 are equally close: the smaller one
  for (const dpr of [1, 1.25, 1.5, 2]) {
    const k = baseScale(dpr) * dpr;
    assert.ok(Math.abs(k - Math.round(k)) < 1e-9, `dpr ${dpr}`);
  }
});

test('Cindy sidebar widths keep 24 px tiles; a pane narrower than 16 tiles keeps them too', () => {
  for (const dpr of [1, 2]) {
    for (const cw of [385, 400, 420]) {
      const { scale, widthTiles } = pickScale(cw, dpr);
      assert.equal(scale, 1, `cw ${cw} dpr ${dpr}`);
      assert.ok(widthTiles >= 16, `cw ${cw} dpr ${dpr}`);
    }
    assert.deepEqual(pickScale(300, dpr), { scale: 1, widthTiles: 16 }); // scrolls sideways
  }
});

test('widening the window re-wraps the office: more tiles across, never fewer; rows never grow; tiles never change size', () => {
  const now = Date.parse('2026-12-05T15:00:00+08:00');
  const demo = buildModel(demoSnapshot(60000, now), { now });
  const small = { teams: demo.teams.filter((t) => t.kind === 'companion').slice(0, 3), entities: demo.entities };
  const offices = [
    ['demo office, rooms', { ...demo, style: 'rooms' }],
    ['three buddy rooms', { ...small, style: 'rooms' }],
    ['demo office, own order', { ...demo, style: 'rooms', order: ['c:x'] }],
    // Open plan: the project areas close up before they wrap, and stay two across.
    ['demo office, open plan', { ...demo, style: 'classic' }],
    ['three buddies, open plan', { ...small, style: 'classic' }],
  ];
  // The open plan's grid of project areas is one row, the conversations' another.
  const rowsOf = (L) => new Set(L.zones.map((z) => (L.style === 'open' && z.tier === 'teams' ? Boolean(z.fixed) : z.y))).size;
  for (const [name, m] of offices) {
    for (const dpr of [1, 1.25, 1.5, 2]) {
      const cache = new Map();
      const layoutAt = (w) => {
        if (!cache.has(w)) cache.set(w, buildLayout(m.teams, w, new Map(), { order: m.order, style: m.style }));
        return cache.get(w);
      };
      let prev = null;
      for (let cw = 360; cw <= 2560; cw += 1) {
        const pick = pickScale(cw, dpr);
        const L = layoutAt(pick.widthTiles);
        const cur = { cw, tile: 24 * pick.scale, across: L.w, rows: rowsOf(L) };
        if (prev) {
          const where = `${name}, dpr ${dpr}, ${prev.cw}->${cw}px`;
          assert.equal(cur.tile, prev.tile, `tile size jumped: ${where}`);
          assert.ok(cur.across >= prev.across, `fewer tiles across: ${where}`);
          assert.ok(cur.rows <= prev.rows, `more rows (${prev.rows}->${cur.rows}): ${where}`);
        }
        prev = cur;
      }
    }
  }
});
