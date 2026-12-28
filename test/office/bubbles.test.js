// A bubble keeps clear of the workbench's handle, which lies over the office at an edge of the window (office/render.js drawTagsAndBubbles, workbench/handle.js over).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Renderer } from '../../src/office/render.js';
import { Office, TICK_MS, TILE } from '../../src/office/behavior.js';
import { buildLayout } from '../../src/office/layout.js';
import { buildModel } from '../../src/office/model.js';
import { demoSnapshot } from '../../src/demo/demo.js';
import { THEMES } from '../../src/office/palette.js';
import { makeT } from '../../src/shared/i18n.js';
import { TestCanvas, drawOn } from './stage.js';

const NOW = Date.parse('2026-11-20T10:30:00+08:00');
drawOn(TestCanvas);

/** The demo's office, everybody in it speaking in turn: `say(id, handle)` draws one bubble and returns where it is, `rest()` where all else is. */
function office(style, width, scale) {
  const model = buildModel(demoSnapshot(0, NOW), { now: NOW });
  const layout = buildLayout(model.teams, width, new Map(), { entities: model.entities, style, me: true, meet: true, corners: true });
  const o = new Office(layout, { now: NOW, seed: 7 });
  o.sync(new Map([...model.entities].filter(([, e]) => !e.quiet && e.kind !== 'worker')), NOW);
  let now = NOW;
  for (let i = 0; i < 600; i++) o.tick((now += TICK_MS));
  const r = new Renderer(new TestCanvas());
  r.setTheme(THEMES.light);
  r.setLayout(layout);
  r.resize(layout, scale, 1);
  const say = (id, handle = null) => {
    r.draw({ reduced: true, office: o, model, tick: 40, now, handle, bubbles: new Map([[id, { text: '改好了，等你看看这一版的颜色', kind: 'say', until: Infinity }]]), hoverId: null, selectedId: null, xmas: false, t: makeT('zh-CN'), lang: 'zh', arrange: { on: false, sel: null, drag: null, drop: null } });
    return r.bubbleRects.get(id);
  };
  const rest = () => JSON.stringify([[...r.tagRects], r.labelRects, r.hits, [...r.sentRects]]);
  return { say, rest, ids: [...o.actors.keys()].filter((id) => o.actors.get(id).mode !== 'out'), wide: layout.w * TILE * scale };
}

test('a bubble level with the handle goes to its right, no further; every other one, and everybody, stays where they are', () => {
  let moved = 0, level = 0, stayed = 0, aside = 0;
  for (const [style, width, scale] of [['future', 18, 1], ['future', 20, 1], ['future', 60, 1], ['classic', 20, 1], ['classic', 60, 1], ['rooms', 20, 1]]) {
    const { say, rest, ids, wide } = office(style, width, scale);
    for (const id of ids) {
      const was = say(id);
      const all = rest();
      // The handle beside it, half over it from above, and clear of it.
      for (const [y, h] of [[was.y - 40, 120], [was.y - 90, 100], [was.y - 200, 190], [was.y + was.h + 1, 90]]) {
        const handle = { x: 0, y, w: 30, h };
        const now = say(id, handle);
        const at = `${style} ${width} ${id} ${JSON.stringify([was, handle, now])}`;
        assert.equal(rest(), all, at);
        assert.deepEqual([now.w, now.h], [was.w, was.h], at);
        assert.ok(now.x + now.w <= wide - 4, `${at}: in the office`);
        const near = was.y < y + h && was.y + was.h > y;
        if (near && was.x < 34) {
          level++;
          assert.ok(now.x >= 34 || now.y >= y + h || now.y + now.h <= y, `${at}: not under it`);
          if (now.y === was.y) {
            moved++;
            assert.equal(now.x, 34, at);
          }
        } else if (!near || was.x >= 34) {
          stayed++;
          assert.deepEqual(now, was, at);
        }
      }
      // An office in the middle of a wide window is not under the handle; one that is scrolled sideways has it further in.
      assert.deepEqual(say(id, { x: -31, y: was.y, w: 30, h: was.h }), was);
      const inside = say(id, { x: was.x + was.w + 1, y: was.y - 40, w: 30, h: 120 });
      assert.deepEqual(inside, was, 'left of it');
      // At the right edge of the window it goes to its left.
      const edge = { x: wide - 30, y: was.y - 40, w: 30, h: 120, right: true };
      const right = say(id, edge);
      if (was.x + was.w <= edge.x - 4) assert.deepEqual(right, was, 'clear of it');
      else if (right.y === was.y) {
        assert.equal(right.x + right.w, edge.x - 4, `${style} ${width} ${id}`);
        aside++;
      }
    }
  }
  assert.ok(level > 5 && moved > 5 && stayed > 200 && aside > 5, JSON.stringify({ level, moved, stayed, aside }));
});
