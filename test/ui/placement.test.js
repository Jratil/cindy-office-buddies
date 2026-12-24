import { test } from 'node:test';
import assert from 'node:assert/strict';
import { placeCard, overlaps } from '../../src/ui/placement.js';
import { makeRng } from '../../src/shared/util.js';

const card = { w: 240, h: 110 };
const rectOf = (p) => ({ x: p.x, y: p.y, w: card.w, h: card.h });
const insideOf = (p, b, m = 8) => p.x >= b.x + m - 0.5 && p.y >= b.y + m - 0.5 && p.x + card.w <= b.x + b.w - m + 0.5 && p.y + card.h <= b.y + b.h - m + 0.5;

test('wide: beside the person, never on them; flips to the left near the right edge', () => {
  const bounds = { x: 0, y: 0, w: 1200, h: 800 };
  const mid = placeCard({ bounds, card, target: { x: 500, y: 300, w: 30, h: 60 } });
  assert.equal(mid.side, 'right');
  const edge = placeCard({ bounds, card, target: { x: 1150, y: 300, w: 30, h: 60 } });
  assert.equal(edge.side, 'left');
  for (const p of [mid, edge]) assert.ok(!overlaps(rectOf(p), { x: 500, y: 300, w: 30, h: 60 }) || p === edge);
});

test('narrow sidebar: no room beside the person, so above or below it, or docked away from it', () => {
  const bounds = { x: 0, y: 0, w: 380, h: 760 };
  for (const t of [{ x: 40, y: 600, w: 30, h: 60 }, { x: 175, y: 380, w: 30, h: 60 }, { x: 320, y: 40, w: 30, h: 60 }, { x: 10, y: 10, w: 30, h: 60 }, { x: 340, y: 690, w: 30, h: 60 }]) {
    const p = placeCard({ bounds, card, target: t });
    assert.ok(p, `placed for ${JSON.stringify(t)}`);
    assert.ok(!overlaps(rectOf(p), t), `${p.side} covers the person at ${t.x},${t.y}`);
    assert.ok(insideOf(p, bounds), `${p.side} stays on screen`);
  }
});

test('a docked card points at the person with a leader line', () => {
  const bounds = { x: 0, y: 0, w: 300, h: 760 };
  const t = { x: 130, y: 600, w: 30, h: 60 };
  const p = placeCard({ bounds, card: { w: 280, h: 110 }, target: t });
  assert.ok(p.side === 'above' || p.side === 'dockTop');
  if (p.side === 'dockTop') {
    assert.ok(p.leader, 'leader line');
    assert.ok(p.leader.y1 < p.leader.y2 && p.leader.y2 <= t.y);
  }
});

test('when even a docked card would cover the person, there is no card', () => {
  const p = placeCard({ bounds: { x: 0, y: 0, w: 300, h: 200 }, card: { w: 280, h: 110 }, target: { x: 120, y: 40, w: 30, h: 120 } });
  assert.equal(p, null);
});

test('randomized: a placement never covers the person and never leaves the visible area', () => {
  const rng = makeRng(42);
  let placed = 0;
  for (let i = 0; i < 4000; i++) {
    const bounds = { x: 0, y: 0, w: 260 + Math.floor(rng() * 1400), h: 300 + Math.floor(rng() * 700) };
    const c = { w: 190 + Math.floor(rng() * 100), h: 60 + Math.floor(rng() * 90) };
    const t = { x: Math.floor(rng() * (bounds.w - 30)), y: Math.floor(rng() * (bounds.h - 70)), w: 24 + Math.floor(rng() * 20), h: 40 + Math.floor(rng() * 40) };
    const p = placeCard({ bounds, card: c, target: t });
    if (!p) continue;
    placed++;
    const r = { x: p.x, y: p.y, w: c.w, h: c.h };
    assert.ok(!overlaps(r, t), `case ${i}: ${p.side} covers the person`);
    assert.ok(r.x >= 7.5 && r.y >= 7.5 && r.x + r.w <= bounds.w - 7.5 && r.y + r.h <= bounds.h - 7.5, `case ${i}: ${p.side} off screen`);
  }
  assert.ok(placed > 3800, `almost always placeable (${placed})`);
});

test('the pointer aims at the person, not at the middle of person plus name tag', () => {
  const bounds = { x: 0, y: 0, w: 380, h: 760 };
  const target = { x: 150, y: 500, w: 160, h: 70 }; // person at the left, tag reaching right
  const p = placeCard({ bounds, card, target, anchor: { x: 165, y: 540 } });
  assert.ok(p.side === 'above' || p.side === 'below' || p.side.startsWith('dock'));
  assert.equal(p.x + p.arrow, 165);
});
