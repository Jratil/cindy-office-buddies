// Snow past the north windows: when it snows, and the flakes only in the panes, moving; none with reduced motion, out of winter or without
// windows.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isWinter } from '../../../src/shared/util.js';
import { Renderer } from '../../../src/office/render.js';
import { Office } from '../../../src/office/behavior.js';
import { buildLayout } from '../../../src/office/layout.js';
import { buildModel } from '../../../src/office/model.js';
import { demoSnapshot } from '../../../src/demo/demo.js';
import { THEMES } from '../../../src/office/palette.js';
import { makeT } from '../../../src/shared/i18n.js';
import { TestCanvas, drawOn } from '../stage.js';

const NOW = 1_800_000_000_000;

class FakeCanvas extends TestCanvas {
  called(op, args, now) {
    this.ops.push({ op, args, fill: now.fillStyle, alpha: now.globalAlpha });
  }
}
drawOn(FakeCanvas);

function scene(style = 'future') {
  const model = buildModel(demoSnapshot(0, NOW), { now: NOW });
  const layout = buildLayout(model.teams, 60, new Map(), { style, me: true });
  const office = new Office(layout, { now: NOW, seed: 7 });
  office.sync(model.entities, NOW);
  const canvas = new FakeCanvas();
  const r = new Renderer(canvas);
  r.setTheme(THEMES.light);
  r.setLayout(layout);
  r.resize(layout, 1, 1);
  const draw = (over = {}) => {
    canvas.ops = [];
    r.draw({ reduced: false, office, model, tick: 8, now: NOW, bubbles: new Map(), hoverId: null, selectedId: null, xmas: false, t: makeT('zh-CN'), lang: 'zh', arrange: { on: false }, helpers: null, ...over });
    return canvas.ops;
  };
  return { r, layout, draw };
}

/** The flakes of one frame: the white 1- and 2-pixel squares drawn while the panes are the clip. */
function flakesOf(ops) {
  const at = ops.findIndex((o) => o.op === 'clip');
  if (at < 0) return [];
  const out = [];
  for (const o of ops.slice(at + 1)) {
    if (o.op === 'restore') break;
    if (o.op === 'fillRect' && o.fill === '#ffffff' && o.args[2] === o.args[3] && o.args[2] <= 2) out.push({ x: o.args[0], y: o.args[1], s: o.args[2] });
  }
  return out;
}

test('winter is December to February by the local date', () => {
  const months = [...Array(12).keys()].filter((m) => isWinter(new Date(2026, m, 15)));
  assert.deepEqual(months, [0, 1, 11]);
});

test('in winter snow falls past the windows, only in the panes of the glass, and it moves', () => {
  const { r, draw } = scene();
  const ops = draw({ snow: true });
  const flakes = flakesOf(ops);
  assert.ok(flakes.length > 50, `some snow (${flakes.length} flakes)`);
  const panes = r.viewPanes.panes;
  assert.ok(panes.length >= 4);
  const at = ops.findIndex((o) => o.op === 'clip');
  const rects = ops.slice(0, at).filter((o) => o.op === 'rect').slice(-panes.length).map((o) => o.args);
  assert.deepEqual(rects, panes.map((p) => [p.x, p.y, p.w, p.h]));
  for (const [i, p] of panes.entries()) {
    assert.ok(p.w > 0 && p.h > 0);
    assert.ok(p.y >= r.viewPanes.top && p.y + p.h <= r.viewPanes.bottom);
    for (const q of panes.slice(i + 1)) assert.ok(!(p.x < q.x + q.w && q.x < p.x + p.w && p.y < q.y + q.h && q.y < p.y + p.h), 'panes apart');
  }
  assert.ok(flakes.some((f) => f.s === 2) && flakes.some((f) => f.s === 1));
  const later = flakesOf(draw({ snow: true, now: NOW + 3000 }));
  const moved = later.filter((f, i) => flakes[i] && (f.x !== flakes[i].x || f.y !== flakes[i].y)).length;
  assert.ok(moved > later.length * 0.8, `${moved} of ${later.length} moved`);
});

test('no falling snow with reduced motion, out of winter, or without windows (rooms style)', () => {
  const { draw } = scene();
  assert.equal(flakesOf(draw({ snow: true, reduced: true })).length, 0, 'reduced motion');
  assert.equal(flakesOf(draw({ snow: false })).length, 0, 'not winter');
  const rooms = scene('rooms');
  assert.equal(rooms.layout.windows.length, 0);
  assert.equal(flakesOf(rooms.draw({ snow: true })).length, 0, 'rooms style: no windows');
});
