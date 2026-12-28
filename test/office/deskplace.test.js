// A desk as a place of its own (office/render.js deskRect): what of it can be picked, how far it reaches, and how it is marked when it was
// picked while its owner is somewhere else.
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

drawOn(TestCanvas);
const NOW = Date.parse('2026-11-20T10:30:00+08:00');

/** The demo's office a few seconds in, everybody away from their desks but there; `draw(extra)`: a frame, and the corners of its brackets. */
function office(style) {
  const model = buildModel(demoSnapshot(0, NOW), { now: NOW });
  const layout = buildLayout(model.teams, 60, new Map(), { entities: model.entities, style, me: true });
  const o = new Office(layout, { now: NOW, seed: 7 });
  o.sync(new Map([...model.entities].filter(([, e]) => !e.quiet && e.kind !== 'worker')), NOW);
  let now = NOW;
  for (let i = 0; i < 40; i++) o.tick((now += TICK_MS));
  const r = new Renderer(new TestCanvas());
  r.setTheme(THEMES.light);
  r.setLayout(layout);
  r.resize(layout, 1, 1);
  const draw = (extra = {}) => {
    const marks = [];
    r.brackets = (...box) => marks.push(box);
    r.draw({ reduced: true, office: o, model, tick: 40, now, bubbles: new Map(), hoverId: null, selectedId: null, xmas: false, t: makeT('zh-CN'), lang: 'zh', arrange: { on: false, sel: null, drag: null, drop: null }, ...extra });
    return marks;
  };
  draw();
  // Out of the way: the desks alone are there to be picked.
  r.hits = [];
  for (const rects of [r.tagRects, r.bubbleRects, r.sentRects, r.reqChipRects]) rects?.clear();
  for (const a of o.actors.values()) a.iconRect = null;
  return { model, layout, o, r, draw };
}

for (const style of ['future', 'classic', 'rooms']) {
  test(`${style}: a desk is picked anywhere from its monitor or laptop to its chair, at whichever side that is`, () => {
    const { layout, o, r } = office(style);
    let buddies = 0;
    for (const [id, d] of layout.desks) {
      if (!o.actors.has(id)) continue;
      const box = r.deskRect(d);
      const middle = (d.desk.x + d.desk.w / 2) * TILE;
      const down = d.facing === 'down';
      buddies += down;
      for (const y of [d.seat.y + 0.5, d.desk.y + 0.2, d.desk.y + 0.5]) {
        assert.ok(y * TILE >= box.y && y * TILE < box.y + box.h, id);
        assert.deepEqual(r.hitTest(middle, y * TILE, o), { id, desk: true }, `${id} ${y - d.desk.y}`);
      }
      assert.equal(d.seat.y < d.desk.y, down, 'the chair behind it, or in front');
      assert.ok(box.x === d.desk.x * TILE && box.w === d.desk.w * TILE);
    }
    assert.equal(buddies, 4);
  });
}

test('a buddy\'s name on the front of the desk is left to its own tip; beside it the front is the desk', () => {
  const { layout, model, o, r } = office('future');
  for (const [id, d] of layout.desks) {
    if (d.facing !== 'down') continue;
    const key = layout.zones.find((z) => z.teamId === d.teamId).key;
    const plate = r.labelRects.find((l) => l.key === key);
    assert.equal(r.hitTest(plate.x + plate.w / 2, plate.y + plate.h / 2, o), null, model.entities.get(id).name);
    const box = r.deskRect(d);
    assert.ok(plate.y + plate.h <= box.y + box.h, 'the desk reaches down past it');
  }
});

test('its box takes in the whole desk with the chair; nothing for somebody without one', () => {
  const { layout, r } = office('future');
  for (const [id, d] of layout.desks) {
    const b = r.quietBox(id);
    assert.ok(b.y <= (Math.min(d.desk.y, d.seat.y) + 0.3) * TILE && b.y + b.h >= (Math.max(d.desk.y, d.seat.y) + 1) * TILE, id);
  }
  assert.equal(r.quietBox('task:nobody'), null);
});

test('picked by a desk they are not at, that desk is marked, and they are; at it, or picked themselves, only they are', () => {
  const { layout, o, r, draw } = office('future');
  const who = [...o.actors.values()].find((a) => a.mode === 'sitting' && a.entity.kind === 'task');
  const { x, y, w, h } = r.deskRect(layout.desks.get(who.id));
  const desk = [x - 2, y + 4, x + w + 1, y + h - 2, 0.9];
  const marked = (extra) => draw({ selectedId: who.id, ...extra }).some((m) => m.join() === desk.join());
  assert.equal(marked({ selectedDesk: true }), false, 'at it');
  who.mode = 'activity';
  assert.equal(marked({ selectedDesk: true }), true);
  assert.equal(marked({ selectedDesk: false }), false);
  assert.equal(draw({ selectedId: 'task:gone', selectedDesk: true }).length, 0);
});
