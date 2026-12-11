// Snow past the north windows in winter (owner, 2026-12-11: 「外面窗外加点雪吧，冬天下点雪好点」): when it
// snows, that the flakes fall only in the panes of the glass (the mullions and the transom in front of
// them), that they move, and that there are none with reduced motion, out of winter or without windows.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isWinter } from '../src/util.js';
import { Renderer } from '../src/render.js';
import { Office } from '../src/behavior.js';
import { buildLayout } from '../src/layout.js';
import { buildModel } from '../src/model.js';
import { demoSnapshot } from '../src/demo.js';
import { THEMES } from '../src/palette.js';
import { makeT } from '../src/i18n.js';

const NOW = 1_800_000_000_000;

// No DOM here: canvases that log what is drawn on them.
class FakeCanvas {
  constructor(width = 0, height = 0) {
    Object.assign(this, { width, height, style: {}, ops: [] });
  }
  getContext() {
    if (!this.ctx) {
      const canvas = this;
      this.ctx = new Proxy({}, {
        get(t, k) {
          if (k === 'canvas') return canvas;
          if (k === 'measureText') return (s) => ({ width: String(s).length * 6 });
          if (k in t) return t[k];
          return (...a) => canvas.ops.push({ op: String(k), args: a, fill: t.fillStyle, alpha: t.globalAlpha });
        },
        set(t, k, v) {
          t[k] = v;
          return true;
        },
      });
    }
    return this.ctx;
  }
}
globalThis.OffscreenCanvas = FakeCanvas;
globalThis.ImageData = class {
  constructor(data, width, height) {
    Object.assign(this, { data, width, height });
  }
};

function scene(style = 'open') {
  const model = buildModel(demoSnapshot(0, NOW), { now: NOW });
  const layout = buildLayout(model.teams, 60, new Map(), { entities: model.entities, style, me: true });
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
  // The clip is the panes and nothing else.
  const at = ops.findIndex((o) => o.op === 'clip');
  const rects = ops.slice(0, at).filter((o) => o.op === 'rect').slice(-panes.length).map((o) => o.args);
  assert.deepEqual(rects, panes.map((p) => [p.x, p.y, p.w, p.h]));
  // The panes stay clear of the mullions and the transom: none overlap, all inside the glass.
  for (const [i, p] of panes.entries()) {
    assert.ok(p.w > 0 && p.h > 0);
    assert.ok(p.y >= r.viewPanes.top && p.y + p.h <= r.viewPanes.bottom);
    for (const q of panes.slice(i + 1)) assert.ok(!(p.x < q.x + q.w && q.x < p.x + p.w && p.y < q.y + q.h && q.y < p.y + p.h), 'panes apart');
  }
  // Near flakes (2 px) and far ones (1 px); a moment later they have moved.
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
