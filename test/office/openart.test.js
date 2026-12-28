// How the open plan is drawn (office/openart.js, office/render.js): the floors, glass and garden in the background, the glass in front of
// whoever stands behind it, one tag for the line at the owner's door.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildLayout } from '../../src/office/layout.js';
import { buildModel } from '../../src/office/model.js';
import { Office, TILE, TICK_MS } from '../../src/office/behavior.js';
import { Renderer } from '../../src/office/render.js';
import { ownerQueue } from '../../src/office/myoffice.js';
import { paintSeasonTree, paintParasol, paintBikes, paintGlassRun, paintFloors, paintPlanks, floorColour, frameColours } from '../../src/office/openart.js';
import { OFFICE_FLOORS } from '../../src/office/openplan.js';
import { demoSnapshot } from '../../src/demo/demo.js';
import { THEMES } from '../../src/office/palette.js';
import { makeT } from '../../src/shared/i18n.js';
import { TestCanvas, drawOn } from './stage.js';

const NOW = Date.parse('2026-10-14T10:20:00+08:00');

class Canvas extends TestCanvas {
  rects = 0;
  odd = [];
  texts = [];
  called(op, args, now) {
    if (op === 'fillText') this.texts.push(args[0]);
    if (op !== 'fillRect') return;
    this.rects++;
    if (this.odd.length < 3 && (!args.every(Number.isFinite) || !/^(#[0-9a-f]{3,8}|rgba?\([\d., ]+\)|transparent)$/i.test(String(now.fillStyle)))) this.odd.push(`${now.fillStyle} ${args}`);
  }
}
drawOn(Canvas);

/** The demo office as the page has it, the line at the owner's door as long as `waiting`; `buddies`: so many, at work or stopped by an error. */
function office({ width = 60, season = 'autumn', waiting = Infinity, buddies = 0, ...floors } = {}) {
  const snap = demoSnapshot(0, NOW);
  const { items } = snap.companions;
  if (buddies) {
    snap.companions.items = Array.from({ length: buddies }, (_, i) => {
      const status = i % 2 ? 'error' : 'running';
      return { ...items[0], id: `b${i}`, name: `伙伴 ${i}`, interactions: [], status, activity: { phase: status, workingPhase: 'testing', lastActivityAt: NOW - 3000 } };
    });
  }
  const model = buildModel(snap, { now: NOW });
  const layout = buildLayout(model.teams, width, new Map(), { style: 'future', me: true, meet: true, corners: true, bowl: true, season, ...floors });
  const floor = new Office(layout, { now: NOW, seed: 7 });
  const line = ownerQueue(model).slice(0, waiting);
  floor.setQueue(line);
  const present = new Map([...model.entities].filter(([id, e]) => !e.quiet && (e.status !== 'awaiting' || line.includes(id))));
  floor.sync(present, NOW);
  floor.tick(NOW + TICK_MS);
  return { model, layout, office: floor, line };
}
function renderer(o, theme = 'light') {
  const r = new Renderer(new Canvas());
  r.setTheme(THEMES[theme]);
  r.setLayout(o.layout);
  r.resize(o.layout, 1, 2);
  return r;
}
const state = (o, extra = {}) => ({ reduced: true, office: o.office, model: o.model, tick: 40, now: NOW, bubbles: new Map(), hoverId: null, selectedId: null, xmas: false, t: makeT('zh-CN'), lang: 'zh', arrange: { on: false }, ...extra });

test('the background in every season, by day and by night, at every shape of the office: whole colours and places only, and not too much of it', () => {
  for (const theme of ['light', 'dark']) for (const season of ['spring', 'summer', 'autumn', 'winter']) {
    for (const width of season === 'autumn' ? [18, 30, 46, 60, 120] : [60]) {
      const o = office({ width, season });
      const r = renderer(o, theme);
      const bg = r.renderBackground(false);
      const at = `${theme} ${season} ${width}`;
      assert.deepEqual(bg.odd, [], at);
      assert.ok(bg.rects > 5000 && bg.rects < 2200 * o.layout.w, `${at}: ${bg.rects}`);
    }
  }
});

// ── The floors ──────────────────────────────────────────────────────────────────────────────

/** What `paint` lays on a floor: [colour, x, y, w, h] each. */
function laid(paint) {
  const out = [];
  paint({ fillStyle: '', fillRect(...a) { out.push([this.fillStyle, ...a].join()); } });
  return out;
}
const pick = (deskFloor, floor = deskFloor) => ({ floor, deskFloor });

test('every floor there is to pick, in both parts of the office, by day and by night: whole colours and places only', () => {
  for (const theme of ['light', 'dark']) for (const width of [20, 60]) for (const kind of OFFICE_FLOORS.floor) {
    const o = office({ width, ...pick(kind) });
    const bg = renderer(o, theme).renderBackground(false);
    assert.deepEqual(bg.odd, [], `${theme} ${width} ${kind}`);
    assert.ok(bg.rects < 40 * o.layout.w * o.layout.h, `${theme} ${width} ${kind}: ${bg.rects}`);
  }
});

test('two floors meet in a rail; the same one in both parts goes on without', () => {
  const RAIL = '#c4bbab';
  const rails = (floors, extra) => laid((g) => paintFloors(g, office({ width: 60, ...floors, ...extra }).layout, THEMES.light)).filter((x) => x.startsWith(RAIL)).length;
  for (const kind of OFFICE_FLOORS.floor) {
    // The breaks at the side: their rail is the only one left.
    assert.equal(rails(pick(kind), { loungeAt: 'side' }), 1, kind);
    const other = OFFICE_FLOORS.floor.find((x) => x !== kind);
    assert.equal(rails(pick(kind, other), { loungeAt: 'side' }), 3, `${kind} beside ${other}`);
  }
  // It is one floor, not two that look alike: every plank of the row along the windows lies on one of those under it.
  const L = office({ width: 60, ...pick('planks'), loungeAt: 'side' }).layout;
  const [all, , row] = L.floors;
  assert.deepEqual([row.kind, row.x, row.y], [all.kind, all.x, all.y]);
  const seams = (f) => laid((g) => paintFloors(g, { ...L, floors: [f] }, THEMES.light)).filter((x) => x.startsWith('#d6cbba') && !x.startsWith(RAIL));
  const under = new Set(seams({ ...all, w: L.w - 2 }));
  assert.ok(seams(row).length > 100 && seams(row).filter((x) => !under.has(x)).length <= Math.ceil(row.h * 3), 'but where one is cut at its edge');
});

test('the charcoal carpet is plain, squares of two shades and nothing on them; the blue-grey one has a pile', () => {
  for (const th of [THEMES.light, THEMES.dark]) {
    const shades = (kind) => {
      const { layout: L } = office(pick(kind));
      return new Set(laid((g) => paintFloors(g, { ...L, floors: L.floors.slice(0, 1) }, th)).map((x) => x.split(',')[0])).size;
    };
    assert.deepEqual([shades('charcoal'), shades('carpet')], [2, 4], th.name);
  }
});

test('the planks are the floor of the classic layout', () => {
  for (const th of [THEMES.light, THEMES.dark]) {
    const L = buildLayout(buildModel(demoSnapshot(0, NOW), { now: NOW }).teams, 60, new Map(), { style: 'classic', me: true, meet: true });
    const [x, y, w, h] = [TILE, L.northWall * TILE, (L.w - 2) * TILE, (L.indoorBottom - L.northWall) * TILE];
    const planks = laid((g) => paintPlanks(g, x, y, w, h, th));
    assert.ok(planks.length > 1000);
    const r = new Renderer(new Canvas());
    r.setTheme(th);
    r.setLayout(L);
    r.resize(L, 1, 2);
    const drawn = [];
    const called = Canvas.prototype.called;
    Canvas.prototype.called = function (op, args, now) {
      if (op === 'fillRect') drawn.push([now.fillStyle, ...args].join());
      return called.call(this, op, args, now);
    };
    try {
      r.renderBackground(false);
    } finally {
      Canvas.prototype.called = called;
    }
    const at = drawn.indexOf(planks[0]);
    assert.ok(at >= 0 && planks.every((p, i) => drawn[at + i] === p), th.name);
  }
});

test('the frame of an area stands out from any floor, by day and by night, and its name is printed on the colour of that floor', () => {
  const light = (hex) => {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b + 0.05;
  };
  for (const th of [THEMES.light, THEMES.dark]) for (const kind of OFFICE_FLOORS.deskFloor) {
    const o = office(pick(kind, 'carpet'));
    const floor = floorColour(o.layout, th);
    for (const area of ['team', 'remote', 'orca', 'standalone']) for (const line of frameColours(area, o.layout, th)) {
      const [a, b] = [light(line), light(floor)].sort((p, q) => q - p);
      assert.ok(a / b >= 1.7, `${th.name} ${kind} ${area}: ${line} on ${floor} is ${(a / b).toFixed(2)}`);
    }
    const r = renderer(o, th.name);
    const patches = [];
    r.ctx.fillRect = function (...a) { if (a[3] === 16) patches.push(this.fillStyle); };
    r.draw(state(o));
    assert.ok(patches.filter((c) => c === floor).length >= r.areaNames.length && r.areaNames.length > 3, `${th.name} ${kind}`);
  }
});

test('the background is painted once, not with every frame', () => {
  const o = office();
  const r = renderer(o);
  let n = 0;
  const real = r.renderBackground.bind(r);
  r.renderBackground = (...a) => (n++, real(...a));
  for (let i = 0; i < 5; i++) r.draw(state(o, { tick: i }));
  assert.ok(n <= 1, `${n} times`);
});

test('a line of glass is in front of whoever stands behind it and behind whoever stands before it', () => {
  const o = office();
  const r = renderer(o);
  const run = o.layout.glass.find((g) => g.y !== undefined);
  const [a, b] = [...o.office.actors.values()].filter((p) => p.mode === 'activity');
  const [from] = run.gaps[0];
  const put = (p, y) => Object.assign(p, { mode: 'walking', target: null, x: (from - 2.5) * TILE, y: (y + 0.5) * TILE });
  put(a, run.y - 1);
  put(b, run.y + 1);
  const order = [];
  for (const [name, id] of [['drawActor', (x) => x.id], ['glassAcross', () => 'glass']]) {
    const real = r[name].bind(r);
    r[name] = (...args) => (order.push(id(args[0])), real(...args));
  }
  r.draw(state(o));
  assert.ok(order.indexOf(a.id) >= 0 && order.indexOf(a.id) < order.indexOf('glass') && order.indexOf('glass') < order.lastIndexOf(b.id), order.filter((x) => [a.id, b.id, 'glass'].includes(x)).join());
  const panes = [...r.cache.map.keys()].filter((k) => k.startsWith('glass|')).map((k) => Number(k.split('|')[1]));
  const open = run.gaps.reduce((n, [p, q]) => n + q - p, 0);
  assert.equal(panes.length > 1 && new Set(panes).size === panes.length && panes.every((w) => w <= (run.x1 - run.x0 - open) * TILE + 16), true, 'a picture for each length');
});

test('two and more in the line at the owner\'s door have one tag, which says how many and stands for the first; one alone has its own', () => {
  const words = (r, o, extra) => {
    r.canvas.texts = [];
    r.draw(state(o, extra));
    return r.canvas.texts;
  };
  const o = office();
  const r = renderer(o);
  const inLine = o.line.map((id) => o.office.actors.get(id)).filter((a) => a.mode === 'standing');
  assert.ok(inLine.length > 2);
  const said = makeT('zh-CN')('waitingMany', { n: inLine.length });
  assert.equal(words(r, o).filter((x) => x === said).length, 1);
  const tags = inLine.filter((a) => r.tagRects.has(a.id));
  assert.deepEqual(tags.map((a) => a.id), [o.line[0]]);
  const tag = r.tagRects.get(o.line[0]);
  const { me } = o.layout;
  assert.ok(tag.x >= (me.door.x + 2) * TILE && tag.y > me.door.y * TILE, 'right of the door, beside the line');
  assert.deepEqual(r.hitTest(tag.x + 4, tag.y + 4, o.office), { id: o.line[0] });
  // Pointed at, somebody further back says who they are as well.
  const third = o.model.entities.get(o.line[2]);
  assert.ok(words(r, o, { hoverId: third.id }).some((x) => x.length > 2 && third.title.startsWith(x.replace('…', ''))));
  assert.ok(r.tagRects.has(third.id));
  assert.equal(makeT('en')('waitingMany', { n: 3 }), '3 waiting for you');

  const one = office({ waiting: 1 });
  const alone = renderer(one);
  assert.ok(!words(alone, one).includes(makeT('zh-CN')('waitingMany', { n: 1 })));
  const own = alone.tagRects.get(one.line[0]);
  assert.ok(own.x > one.office.actors.get(one.line[0]).screenX + 8 && own.y > one.layout.me.door.y * TILE, 'beside them, where nobody stands');
});

test('the signs on the glass say all of their names in both languages, at every width: a long one goes on the wider pane beside the door', () => {
  for (const lang of ['zh-CN', 'en']) for (const width of [16, 18, 24, 36, 40, 60, 90]) {
    const t = makeT(lang);
    const o = office({ width });
    const r = renderer(o);
    r.draw(state(o, { t, lang: lang === 'en' ? 'en' : 'zh' }));
    const { sportsRooms } = o.layout;
    assert.deepEqual(r.plaques.map((p) => p.name), [...sportsRooms.map((x) => t(`part_${x.name}`)), t('me_office'), t('meet_room')], `${lang} ${width}`);
    sportsRooms.forEach(({ door }, i) => {
      const { x, w } = r.plaques[i];
      assert.ok(x + w <= door.x * TILE || x >= (door.x + 2) * TILE, `${lang} ${width}: beside the door`);
    });
  }
});

test('in a narrow window the buddies sit right under the line at the owner\'s door: its tag is over none of their heads', () => {
  for (const waiting of [1, Infinity]) for (const xmas of [false, true]) {
    const o = office({ width: 20, buddies: 9, waiting });
    const r = renderer(o);
    r.draw(state(o, { xmas }));
    const tag = r.tagRects.get(o.line[0]);
    const under = [...o.office.actors.values()].filter((a) => a.mode === 'sitting' && a.screenX + 7 > tag.x && a.screenX - 7 < tag.x + tag.w && a.headY > tag.y - 30 && a.headY < tag.y + 60);
    assert.ok(under.length >= 1 && under.every((a) => a.headY >= tag.y + tag.h - 1), `${waiting} ${xmas}: ${under.map((a) => a.headY)} under ${tag.y + tag.h}`);
  }
});

test('rows of buddies are close: a marker stands beside its head instead of over it, on nobody\'s name, and whoever is pointed at has their name on the desk only', () => {
  for (const width of [20, 60]) for (const xmas of [false, true]) {
    const o = office({ width, buddies: 9 });
    const r = renderer(o);
    r.draw(state(o, { xmas, hoverId: 'companion:b7', selectedId: 'companion:b2' }));
    const seated = [...o.office.actors.values()].filter((a) => a.entity.kind === 'companion' && a.mode === 'sitting');
    assert.equal(seated.length, 9);
    for (const a of seated) {
      const q = a.iconRect;
      const at = `${width} ${xmas} ${a.id}`;
      assert.ok(q.x >= a.screenX + (xmas ? 11 : 10) && q.y >= a.headY, at);
      assert.ok(!r.labelRects.some((l) => q.x < l.x + l.w && l.x < q.x + q.w && q.y < l.y + l.h && l.y < q.y + q.h), `${at}: on a name`);
      assert.ok(!r.tagRects.has(a.id), at);
    }
  }
});

test('what stands in the garden: a tree for every season in every size, a parasol, bicycles; glass of any length', () => {
  const filled = (b) => { let n = 0; for (let i = 3; i < b.data.length; i += 4) if (b.data[i]) n++; return n / (b.w * b.h); };
  for (const theme of [THEMES.light, THEMES.dark]) {
    for (const season of ['spring', 'summer', 'autumn', 'winter']) for (const size of [0.5, 0.58, 0.6]) {
      const { buf, ox, oy, lights } = paintSeasonTree(season, size, theme);
      assert.ok(filled(buf) > 0.25 && buf.h > 70 && buf.h < 130, `${season} ${size}`);
      assert.ok(Number.isInteger(ox) && oy === TILE - buf.h + 4, 'it stands on its row');
      assert.equal(Boolean(lights), season === 'winter', 'December\'s lights hang in the fir');
      if (lights) assert.ok(lights.every(([x, y]) => x > 0 && x < buf.w && y > 0 && y < buf.h));
    }
    for (const paint of [paintParasol, paintBikes]) assert.ok(filled(paint(theme).buf) > 0.1);
    for (const w of [24, 100, 936]) assert.deepEqual([paintGlassRun(w, theme).w, paintGlassRun(w, theme).h], [w, 26]);
  }
});
