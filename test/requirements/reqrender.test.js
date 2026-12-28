// Requirements on the floor (office/render.js reqHover, drawReqLight, drawReqMarks): the marks beside the names, and what is lit while one is pointed at.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Renderer } from '../../src/office/render.js';
import { Office, TICK_MS, TILE } from '../../src/office/behavior.js';
import { buildLayout } from '../../src/office/layout.js';
import { buildModel } from '../../src/office/model.js';
import { demoSnapshot } from '../../src/demo/demo.js';
import { planHelpers } from '../../src/office/helpers.js';
import { ownerQueue } from '../../src/office/myoffice.js';
import { THEMES, mixHex } from '../../src/office/palette.js';
import { makeT } from '../../src/shared/i18n.js';
import { applyReqOp, requirementView, REQ_HEX, GROUP_COLOR } from '../../src/requirements/requirements.js';
import { validateGroups } from '../../src/requirements/groups.js';

class FakeImageData {
  constructor(data, width, height) {
    Object.assign(this, { data, width, height });
  }
}
class FakeCanvas {
  constructor(width = 0, height = 0) {
    Object.assign(this, { width, height, style: {}, ops: [] });
  }
  getContext() {
    if (!this.ctx) this.ctx = recorder(this);
    return this.ctx;
  }
}
function recorder(canvas) {
  return new Proxy({}, {
    get(t, k) {
      if (k === 'canvas') return canvas;
      if (k === 'measureText') return (s) => ({ width: String(s).length * 6 });
      if (k in t) return t[k];
      return (...a) => canvas.ops.push({ op: String(k), args: a });
    },
    set(t, k, v) {
      t[k] = v;
      canvas.ops.push({ op: String(k) + '=', args: [v] });
      return true;
    },
  });
}
globalThis.OffscreenCanvas = FakeCanvas;
globalThis.ImageData = FakeImageData;

const NOW = Date.parse('2026-11-20T10:30:00+08:00');
const LIGHT = THEMES.light;
const DARK = THEMES.dark;

/** The demo office a few seconds in, as the page builds it. */
function demoOffice(style = 'open', width = 60) {
  const model = buildModel(demoSnapshot(0, NOW), { now: NOW });
  const layout = buildLayout(model.teams, width, new Map(), { entities: model.entities, style, me: true });
  const helpers = planHelpers(model.entities, layout.desks);
  const folded = new Set([...helpers.folded.values()].flat().map((w) => w.id));
  const present = new Map([...model.entities].filter(([id, e]) => !e.quiet && !folded.has(id)));
  const office = new Office(layout, { now: NOW, seed: 7 });
  office.setQueue(ownerQueue(model, present));
  office.sync(present, NOW);
  let now = NOW;
  for (let i = 0; i < 40; i++) office.tick((now += TICK_MS));
  return { model, layout, office, helpers, now };
}
// Three tasks in three projects; two conversations on another computer, a task, and one of a buddy's chats; the buddy's other chat in a third one.
function demoReqs(o) {
  let list = [];
  list = applyReqOp(list, { kind: 'add', id: 'reqa0001', name: '暗色主题', color: 'teal', now: 1, members: ['task:demo-t10', 'task:demo-t3', 'task:demo-t15'] });
  list = applyReqOp(list, { kind: 'add', id: 'reqb0002', name: '宣传片', color: 'rose', now: 2, members: ['session:demo-dev2::s5', 'session:demo-dev2::s8', 'task:demo-t1', 'session:demo-s7'] });
  return requirementView(list, o.model.entities);
}
const stateOf = (o, extra = {}) => ({ reduced: true, office: o.office, model: o.model, tick: 40, now: o.now, bubbles: new Map(), hoverId: null, selectedId: null, xmas: false, t: makeT('zh-CN'), lang: 'zh', arrange: { on: false, sel: null, drag: null, drop: null }, helpers: o.helpers, ...extra });
function renderer(o, theme = LIGHT, scale = 1) {
  const r = new Renderer(new FakeCanvas());
  r.setTheme(theme);
  r.setLayout(o.layout);
  r.resize(o.layout, scale, 2);
  return r;
}
/** Two frames, as the outline uses the marks of the frame before; the log holds the last. */
function drawn(o, extra = {}, theme = LIGHT, scale = 1) {
  const r = renderer(o, theme, scale);
  r.draw(stateOf(o, extra));
  r.canvas.ops = [];
  r.draw(stateOf(o, extra));
  return r;
}
const rgbOf = (hex) => {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255].join(',');
};
/** The strokes and fills in a colour: { op, at, alpha, width } (fills of an exact hex count too). */
function inColour(canvas, hex) {
  const rgb = rgbOf(hex);
  const st = { strokeStyle: '', fillStyle: '', lineWidth: 1 };
  const out = [];
  let path = [];
  canvas.ops.forEach((o, at) => {
    if (o.op === 'beginPath') path = [];
    else if (o.op === 'moveTo') path.push(o.args.slice(0, 2));
    else if (o.op === 'arcTo') path.push(o.args.slice(0, 2), o.args.slice(2, 4));
    else if (o.op.endsWith('=')) st[o.op.slice(0, -1)] = o.args[0];
    else if (o.op === 'stroke' || o.op === 'fill') {
      const style = String(o.op === 'stroke' ? st.strokeStyle : st.fillStyle);
      const m = /^rgba\((\d+,\d+,\d+),([^)]+)\)$/.exec(style);
      const xs = path.map((p) => p[0]);
      const ys = path.map((p) => p[1]);
      const box = path.length ? { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) } : null;
      if (m && m[1] === rgb) out.push({ op: o.op, at, alpha: Number(m[2]), width: st.lineWidth, box });
      else if (style.toLowerCase() === hex.toLowerCase()) out.push({ op: o.op, at, alpha: 1, width: st.lineWidth, box });
    }
  });
  return out;
}
const overlap = (p, q) => p.x < q.x + q.w && q.x < p.x + p.w && p.y < q.y + q.h && q.y < p.y + p.h;
/** Where a mark is against the name it goes with. */
function side(m, n) {
  const near = (a, b) => Math.abs(a - b) <= 2;
  if (near(m.y, n.y) && m.x >= n.x + n.w && m.x <= n.x + n.w + 3) return 'after';
  if (near(m.y, n.y) && m.x + m.w <= n.x && m.x + m.w >= n.x - 3) return 'before';
  if (m.y >= n.y + n.h && m.y <= n.y + n.h + 3 && Math.abs(m.x + m.w / 2 - (n.x + n.w / 2)) <= 2) return 'under';
  return null;
}

test('every task and conversation of a requirement has a mark of its colour: beside its name tag, else under its chair', () => {
  const o = demoOffice();
  const reqs = demoReqs(o);
  const r = drawn(o, { reqs });
  const marks = r.reqChipRects;
  for (const id of ['task:demo-t10', 'task:demo-t3', 'task:demo-t15', 'session:demo-dev2::s5', 'session:demo-dev2::s8', 'task:demo-t1']) {
    assert.ok(marks.has(id), id);
  }
  assert.ok(marks.has('companion:demo-buddy-doudou'), "a buddy whose chat is in one: beside the buddy's plate");
  assert.ok(!marks.has('task:demo-t6') && !marks.has('companion:demo-buddy-apricot'), 'nobody else');
  // At this scale the name spans most of the seat. Stack the mark over it, where no area's name is in the way.
  const free = drawn(o, { reqs, areaNames: false });
  const tag = free.tagRects.get('session:demo-dev2::s8');
  const m = free.reqChipRects.get('session:demo-dev2::s8');
  assert.ok(tag, 'the demo shows that tag');
  assert.equal(m.y + m.h, tag.y - 2);
  assert.equal(m.x + m.w / 2, tag.x + tag.w / 2);
  // A busy one with no tag: under its chair, in the middle of its place.
  const d = o.layout.desks.get('task:demo-t1');
  const T = TILE * r.scale;
  const busy = marks.get('task:demo-t1');
  assert.equal(busy.y, Math.round((d.seat.y + 1) * T + 1));
  assert.ok(busy.x >= (d.desk.x) * T && busy.x < (d.desk.x + d.desk.w + 2) * T, 'by its own place');
  // The empty desk follows the same rule.
  const quiet = free.quietTagRects.get('task:demo-t15');
  assert.ok(quiet);
  const tile = free.reqChipRects.get('task:demo-t15');
  assert.equal(tile.y + tile.h, quiet.y - 2);
  assert.equal(tile.x + tile.w / 2, quiet.x + quiet.w / 2);
  // Marks cover no name and no other mark.
  const names = [...r.tagRects.values(), ...r.quietTagRects.values(), ...(r.labelRects || []), ...r.sentRects.values()];
  const list = [...marks.values()];
  list.forEach((p, i) => {
    for (const n of names) assert.ok(!overlap(p, n), `a mark over a name ${JSON.stringify([p, n])}`);
    list.slice(i + 1).forEach((q) => assert.ok(!overlap(p, q), 'two marks on each other'));
  });
  // Drawn in their colours: a square of teal for each of the three, of rose for the rest.
  assert.equal(inColour(r.canvas, REQ_HEX.teal).filter((x) => x.op === 'fill' && x.alpha === 1).length, 3);
  assert.equal(inColour(r.canvas, REQ_HEX.rose).filter((x) => x.op === 'fill' && x.alpha === 1).length, 4);
});

test("a buddy's mark beside its plate; with chats in two requirements, the first one's colour and a 2", () => {
  const o = demoOffice();
  let list = [];
  list = applyReqOp(list, { kind: 'add', id: 'reqa0001', name: 'A', color: 'olive', now: 1, members: ['session:demo-s7'] });
  list = applyReqOp(list, { kind: 'add', id: 'reqb0002', name: 'B', color: 'cyan', now: 2, members: ['task:demo-t2'] });
  const one = drawn(o, { reqs: requirementView(list, o.model.entities) });
  const buddy = o.model.entities.get('companion:demo-buddy-doudou');
  const zone = o.layout.zones.find((z) => z.teamId === buddy.teamId);
  const plate = one.labelRects.find((l) => l.key === zone.key);
  const m = one.reqChipRects.get(buddy.id);
  assert.ok(side(m, plate) && m.w === m.h, `one: square, beside the plate ${JSON.stringify([m, plate])}`);
  // In a wide window there is room after the plate.
  const wide = drawn(o, { reqs: requirementView(list, o.model.entities) }, LIGHT, 1.5);
  const wplate = wide.labelRects.find((l) => l.key === zone.key);
  assert.equal(side(wide.reqChipRects.get(buddy.id), wplate), 'after');
  // The same buddy with a second chat, in the second requirement: a wider mark with the count.
  const model = { ...o.model, entities: new Map(o.model.entities) };
  model.entities.set(buddy.id, { ...buddy, sideChats: [...buddy.sideChats, { id: 'session:demo-s9', title: '编的群', status: 'running' }] });
  list = applyReqOp(list, { kind: 'assign', entityId: 'session:demo-s9', id: 'reqb0002' });
  const two = drawn({ ...o, model }, { reqs: requirementView(list, model.entities) });
  const m2 = two.reqChipRects.get(buddy.id);
  assert.ok(m2.w > m2.h, 'wider, for the number');
  assert.ok(two.canvas.ops.some((x) => x.op === 'fillText' && x.args[0] === '2'), 'the count');
  assert.equal(inColour(two.canvas, REQ_HEX.olive).filter((x) => x.op === 'fill' && x.alpha === 1).length, 1, "the buddy's square: the first one's colour");
});

test('where the names of two buddies touch, the mark of one goes before its own name or under it, never over the next one', () => {
  for (const style of ['future', 'classic']) for (const width of [18, 24, 60]) {
    const o = demoOffice(style, width);
    const entities = new Map(o.model.entities);
    const buddies = [...entities.values()].filter((e) => e.kind === 'companion');
    let list = applyReqOp([], { kind: 'add', id: 'reqa0001', name: 'A', color: 'teal', now: 1, members: [] });
    buddies.forEach((e, i) => {
      const id = `session:demo-x${i}`;
      entities.set(e.id, { ...e, sideChats: [{ id, title: '编的群', status: 'running' }] });
      list = applyReqOp(list, { kind: 'assign', entityId: id, id: 'reqa0001' });
      o.layout.zones.find((z) => z.teamId === e.teamId).team.title = 'Wilhelmina the Second';
    });
    const model = { ...o.model, entities };
    const r = drawn({ ...o, model }, { reqs: requirementView(list, entities) });
    const plates = buddies.map((e) => r.labelRects.find((l) => l.key === o.layout.zones.find((z) => z.teamId === e.teamId).key));
    assert.ok(plates.some((p, i) => plates.some((q, k) => k !== i && q.y === p.y && q.x > p.x && q.x - p.x - p.w < 12)), `${style} ${width}: no room for a mark between some of them`);
    buddies.forEach((e, i) => {
      const m = r.reqChipRects.get(e.id);
      assert.ok(m, `${style} ${width}: ${i} has its mark`);
      assert.equal(plates.findIndex((p, k) => k !== i && overlap(m, p)), -1, `${style} ${width}: the mark of ${i} is on a name that is not its own`);
    });
  }
});

test('rooms style: a buddy\'s mark beside the plaque of its room', () => {
  const o = demoOffice('rooms');
  const list = applyReqOp([], { kind: 'add', id: 'reqa0001', name: 'A', color: 'teal', now: 1, members: ['session:demo-s7'] });
  const r = drawn(o, { reqs: requirementView(list, o.model.entities) });
  const buddy = o.model.entities.get('companion:demo-buddy-doudou');
  const zone = o.layout.zones.find((z) => z.teamId === buddy.teamId);
  const p = r.plaques.find((q) => q.key === zone.key);
  const m = r.reqChipRects.get(buddy.id);
  assert.ok(p && m);
  const s = r.scale;
  assert.equal(side(m, { x: p.x * s, y: p.y * s, w: p.w * s, h: p.h * s }), 'after');
});

test('pointing at one lights every place of its requirement in its colour, instead of the area; the rest as before', () => {
  const o = demoOffice();
  const reqs = demoReqs(o);
  for (const theme of [LIGHT, DARK]) {
    const r = drawn(o, { reqs, hoverId: 'task:demo-t10' }, theme);
    assert.equal(r.lit.zone, null, 'no area outlined');
    assert.deepEqual(r.reqLit.map((q) => q.id), ['reqa0001']);
    const colour = theme.night ? mixHex(REQ_HEX.teal, '#ffffff', 0.18) : REQ_HEX.teal;
    const lines = inColour(r.canvas, colour).filter((x) => x.op === 'stroke' && x.width === 1.5);
    assert.equal(lines.length, 3, `${theme.name}: one line round each of the three places`);
    assert.ok(lines.every((x) => x.alpha === (theme.night ? 0.75 : 0.6)));
    const washes = inColour(r.canvas, colour).filter((x) => x.op === 'fill' && x.alpha < 0.2);
    assert.equal(washes.length, 3);
    // Under the furniture and the people: before the first mark of the frame is drawn.
    const firstMark = inColour(r.canvas, colour).find((x) => x.op === 'fill' && x.alpha === 1);
    assert.ok(lines.every((x) => x.at < firstMark.at));
    // Each line round the place of its task: the desk inside it.
    const T = TILE * r.scale;
    for (const id of ['task:demo-t10', 'task:demo-t3', 'task:demo-t15']) {
      const d = o.layout.desks.get(id);
      const b = r.reqBox(id, stateOf(o, { reqs, hoverId: 'task:demo-t10' }));
      assert.ok(b.x < d.desk.x * T && b.x + b.w > (d.desk.x + d.desk.w) * T && b.y < d.desk.y * T && b.y + b.h > (d.seat.y + 1) * T, id);
    }
  }
  // Its person away (in the line at the owner's door): pointing at them lights the desks all the same.
  const away = drawn(o, { reqs, hoverId: 'task:demo-t3' });
  assert.deepEqual(away.reqLit.map((q) => q.id), ['reqa0001']);
  // Someone in no requirement, whom nobody sent and who sent nothing: their area.
  const other = drawn(o, { reqs, hoverId: 'task:demo-t2' });
  assert.deepEqual(other.reqLit, []);
  assert.ok(other.lit.zone, 'the area outline');
});

test('the outlines are in line beside and under each other, however long the names and tags there are; a buddy\'s goes with their part of the desk', () => {
  for (const style of ['future', 'classic']) for (const [width, scale] of [[20, 1], [60, 1], [40, 1.5]]) {
    const o = demoOffice(style, width);
    const ids = [...o.layout.desks.keys()];
    const list = applyReqOp([], { kind: 'add', id: 'reqa0001', name: 'A', color: 'teal', now: 1, members: ids.filter((id) => !id.startsWith('companion:')) });
    const reqs = requirementView(list, o.model.entities);
    const r = drawn(o, { reqs, reqPreview: 'reqa0001' }, LIGHT, scale);
    assert.ok(r.quietTagRects.size + r.sentRects.size >= 4, 'names and tags are there');
    const T = TILE * scale;
    const boxes = r.placeBoxes(ids, stateOf(o, { reqs }));
    assert.equal(boxes.flatMap((b) => b.ids).length, ids.length);
    for (const b of boxes) {
      const at = `${style} ${width} ${b.ids}`;
      const ds = b.ids.map((id) => o.layout.desks.get(id));
      if (ds[0].facing === 'down') {
        const bench = o.layout.furniture.find((f) => f.type === 'buddyBench' && f.y === ds[0].desk.y && ds[0].desk.x >= f.x && ds[0].desk.x < f.x + f.w);
        assert.deepEqual([b.x, b.x + b.w], [Math.max(1, bench.x * T - 4), (bench.x + bench.w) * T + 4], `${at}: all of its buddies, all of the desk`);
        continue;
      }
      assert.equal(b.x, ds[0].desk.x * T - 4, at);
      assert.equal(b.x + b.w, (ds.at(-1).desk.x + 2) * T + 4, at);
      assert.deepEqual([b.y, b.h], [(ds[0].desk.y - 1) * T - 4, 3 * T + 18], at);
    }
    // One of two at a desk: up to halfway to the other.
    const [bench] = o.layout.furniture.filter((f) => f.type === 'buddyBench' && f.places.length > 1);
    const first = ids.find((id) => o.layout.desks.get(id).facing === 'down' && o.layout.desks.get(id).desk.x === bench.x + bench.places[0].s && o.layout.desks.get(id).desk.y === bench.y);
    const half = r.reqBox(first, stateOf(o, { reqs }));
    assert.equal(half.x + half.w, (bench.x + (bench.places[0].e + bench.places[1].s) / 2) * T, `${style} ${width}`);
  }
});

test('a buddy in two requirements lights both, each in its colour, the second line just inside the first round the buddy', () => {
  const o = demoOffice();
  const buddy = o.model.entities.get('companion:demo-buddy-doudou');
  const model = { ...o.model, entities: new Map(o.model.entities) };
  model.entities.set(buddy.id, { ...buddy, sideChats: [...buddy.sideChats, { id: 'session:demo-s9', title: '编的群', status: 'running' }] });
  let list = applyReqOp([], { kind: 'add', id: 'reqa0001', name: 'A', color: 'olive', now: 1, members: ['session:demo-s7', 'task:demo-t2'] });
  list = applyReqOp(list, { kind: 'add', id: 'reqb0002', name: 'B', color: 'cyan', now: 2, members: ['session:demo-s9', 'task:demo-t11'] });
  const oo = { ...o, model };
  const r = drawn(oo, { reqs: requirementView(list, model.entities), hoverId: buddy.id });
  assert.deepEqual(r.reqLit.map((q) => q.id), ['reqa0001', 'reqb0002']);
  const olive = inColour(r.canvas, REQ_HEX.olive).filter((x) => x.op === 'stroke' && x.width === 1.5);
  const cyan = inColour(r.canvas, REQ_HEX.cyan).filter((x) => x.op === 'stroke' && x.width === 1.5);
  assert.equal(olive.length, 2);
  assert.equal(cyan.length, 2);
  // Round the buddy, in both: the second line 3 px inside the first all round.
  const round = r.reqBox(buddy.id, stateOf(oo, { reqs: requirementView(list, model.entities), hoverId: buddy.id }));
  const near = (b) => Math.abs(b.x - (round.x + 1)) < 4 && Math.abs(b.y - (round.y + 1)) < 4;
  const first = olive.find((x) => near(x.box));
  const second = cyan.find((x) => near(x.box));
  assert.ok(first && second, 'both round the buddy');
  assert.deepEqual([second.box.x - first.box.x, second.box.y - first.box.y, first.box.w - second.box.w, first.box.h - second.box.h], [3, 3, 6, 6]);
});

test('a mark goes before or under its name when the room after it is taken, and along the row under a chair', () => {
  const o = demoOffice();
  const list = applyReqOp([], { kind: 'add', id: 'reqa0001', name: 'A', color: 'teal', now: 1, members: ['session:demo-s7', 'task:demo-t1'] });
  const reqs = requirementView(list, o.model.entities);
  const r = drawn(o, { reqs }, LIGHT, 1.5);
  const buddy = o.model.entities.get('companion:demo-buddy-doudou');
  const free = r.reqChipRects.get(buddy.id);
  const under = r.reqChipRects.get('task:demo-t1');
  // The same frame's marks again, with something in the way of each one's first place.
  const state = stateOf(o, { reqs });
  r.drawReqMarks(state, [{ ...free }, { ...under }]);
  const moved = r.reqChipRects.get(buddy.id);
  const zone = o.layout.zones.find((z) => z.teamId === buddy.teamId);
  const plate = r.labelRects.find((l) => l.key === zone.key);
  assert.ok(!overlap(moved, free), 'out of the way');
  assert.ok(['before', 'under'].includes(side(moved, plate)), JSON.stringify([moved, plate]));
  const along = r.reqChipRects.get('task:demo-t1');
  assert.ok(!overlap(along, under) && along.y === under.y, 'along the row, at the same height');
});

test('a "+N" badge lights the requirement of the desk it is by', () => {
  const o = demoOffice();
  const [pid] = o.helpers.folded.keys();
  assert.ok(pid, 'the demo folds helpers into a badge');
  const list = applyReqOp([], { kind: 'add', id: 'reqa0001', name: 'A', color: 'teal', now: 1, members: [pid] });
  const r = drawn(o, { reqs: requirementView(list, o.model.entities), hoverId: 'fold:' + pid });
  assert.deepEqual(r.reqLit.map((q) => q.id), ['reqa0001']);
});

test('none of it in the group photo, and no lighting in arrange mode', () => {
  const o = demoOffice();
  const reqs = demoReqs(o);
  const photo = drawn(o, { reqs, hoverId: 'task:demo-t10', camera: true });
  assert.equal(photo.reqChipRects.size, 0);
  assert.deepEqual(photo.reqLit, []);
  assert.deepEqual(inColour(photo.canvas, REQ_HEX.teal), []);
  const arranging = drawn(o, { reqs, hoverId: 'task:demo-t10', arrange: { on: true, sel: null, drag: null, drop: null } });
  assert.deepEqual(arranging.reqLit, []);
  assert.equal(inColour(arranging.canvas, REQ_HEX.teal).filter((x) => x.op === 'stroke' && x.width === 1.5).length, 0);
});

test('with no requirements (or none given), every frame is drawn exactly as before', () => {
  const o = demoOffice();
  const text = (r) => r.canvas.ops.map((x) => `${x.op}(${x.args.map((v) => (v && typeof v === 'object' ? v.constructor.name : String(v))).join(',')})`);
  for (const hoverId of [null, 'task:demo-t10']) {
    const base = text(drawn(o, { hoverId }));
    assert.deepEqual(text(drawn(o, { hoverId, reqs: null })), base);
    assert.deepEqual(text(drawn(o, { hoverId, reqs: requirementView([], o.model.entities) })), base, 'an empty list');
    // Requirements whose members are all gone from the office: no mark, no light.
    const gone = applyReqOp([], { kind: 'add', id: 'reqa0001', name: 'A', color: 'teal', now: 1, members: ['task:not-here'] });
    assert.deepEqual(text(drawn(o, { hoverId, reqs: requirementView(gone, o.model.entities) })), base, 'nobody of it here');
  }
});

// ── Group chats: violet, with two little people ──
const VIOLET = REQ_HEX[GROUP_COLOR];
/** The demo's group chats as the page takes them; `more`: buddies added to the first group. */
function demoGroups(more = []) {
  const g = validateGroups(demoSnapshot(0, NOW).groups);
  return { ...g, items: g.items.map((x, i) => (i === 0 ? { ...x, bots: [...x.bots, ...more] } : x)) };
}
/** The pixels filled in a colour (fillRect): { x, y, w, h, alpha }. */
function pixelsIn(canvas, hex) {
  const rgb = rgbOf(hex);
  let fill = '';
  const out = [];
  for (const o of canvas.ops) {
    if (o.op === 'fillStyle=') fill = String(o.args[0]);
    else if (o.op === 'fillRect') {
      const m = /^rgba\((\d+,\d+,\d+),([^)]+)\)$/.exec(fill);
      const [x, y, w, h] = o.args;
      if (fill.toLowerCase() === hex.toLowerCase()) out.push({ x, y, w, h, alpha: 1 });
      else if (m && m[1] === rgb) out.push({ x, y, w, h, alpha: Number(m[2]) });
    }
  }
  return out;
}
const inside = (p, r) => p.x >= r.x && p.y >= r.y && p.x + p.w <= r.x + r.w && p.y + p.h <= r.y + r.h;

test('a buddy at work in a group chat has its mark: two little people in violet; one in two groups a 2', () => {
  const o = demoOffice();
  const r = drawn(o, { reqs: requirementView([], o.model.entities, demoGroups(), NOW) });
  const marks = r.reqChipRects;
  for (const id of ['companion:demo-buddy-apricot', 'companion:demo-buddy-xiaoman', 'companion:demo-buddy-doudou']) assert.ok(marks.has(id), id);
  assert.ok(!marks.has('companion:demo-buddy-zhou'), 'in no group');
  assert.equal(marks.size, 3, 'nothing else');
  const px = pixelsIn(r.canvas, VIOLET);
  for (const id of ['companion:demo-buddy-apricot', 'companion:demo-buddy-xiaoman']) {
    const m = marks.get(id);
    const mine = px.filter((p) => inside(p, m));
    // Two heads and two pairs of shoulders: the one in front solid, the one behind lighter.
    assert.equal(mine.filter((p) => p.alpha === 1).length, 2, id);
    assert.equal(mine.filter((p) => p.alpha === 0.55).length, 2, id);
    assert.equal(m.w, m.h, 'one group: a square');
  }
  const d = marks.get('companion:demo-buddy-doudou');
  assert.equal(d.w, d.h + 9, 'room for the count');
  const counts = r.canvas.ops.filter((x) => x.op === 'fillText' && x.args[0] === '2');
  assert.ok(counts.some((x) => x.args[1] > d.x && x.args[1] < d.x + d.w), 'a 2 in it');
  // The same marks at night, the violet a little lighter.
  const n = drawn(o, { reqs: requirementView([], o.model.entities, demoGroups(), NOW) }, DARK);
  assert.equal(pixelsIn(n.canvas, VIOLET).length, 0);
  assert.ok(pixelsIn(n.canvas, mixHex(VIOLET, '#ffffff', 0.18)).length >= 12);
});

test('pointing at a buddy in a group chat lights every buddy of it in violet, one with no conversation in it too', () => {
  const o = demoOffice();
  const groups = demoGroups(['demo-buddy-zhou']);
  const reqs = requirementView([], o.model.entities, groups, NOW);
  const r = drawn(o, { reqs, hoverId: 'companion:demo-buddy-apricot' });
  assert.deepEqual(r.reqLit.map((q) => q.id), ['grp-gdemo1']);
  assert.equal(r.lit.zone, null, 'not the area');
  const lines = inColour(r.canvas, VIOLET).filter((x) => x.op === 'stroke' && x.width === 1.5);
  assert.equal(lines.length, 4, 'four buddies at two desks, and the three tasks sent from the group, two of them side by side');
  assert.ok(!r.reqChipRects.has('companion:demo-buddy-zhou'), 'no mark on the one with no conversation in it');
  const z = drawn(o, { reqs, hoverId: 'companion:demo-buddy-zhou' });
  assert.deepEqual(z.reqLit.map((q) => q.id), ['grp-gdemo1'], 'yet pointing at it lights the group');
  // 豆豆, in two: both, the family group's line round 豆豆 alone, the second just inside the first.
  const d = drawn(o, { reqs, hoverId: 'companion:demo-buddy-doudou' });
  assert.equal(d.reqLit.length, 2);
  assert.equal(inColour(d.canvas, VIOLET).filter((x) => x.op === 'stroke' && x.width === 1.5).length, 5);
});

test("a row of the handle's list pointed at lights its group; none of it in the group photo or in arrange mode", () => {
  const o = demoOffice();
  const reqs = requirementView([], o.model.entities, demoGroups(), NOW);
  const r = drawn(o, { reqs, reqPreview: 'grp-gdemo1' });
  assert.deepEqual(r.reqLit.map((q) => q.id), ['grp-gdemo1']);
  assert.equal(inColour(r.canvas, VIOLET).filter((x) => x.op === 'stroke' && x.width === 1.5).length, 4, 'three buddies at two desks and three tasks, two of them side by side');
  assert.deepEqual(drawn(o, { reqs, reqPreview: 'grp-nothere' }).reqLit, []);
  const arranging = drawn(o, { reqs, hoverId: 'companion:demo-buddy-apricot', arrange: { on: true, sel: null, drag: null, drop: null } });
  assert.deepEqual(arranging.reqLit, []);
  const photo = drawn(o, { reqs, hoverId: 'companion:demo-buddy-apricot', camera: true });
  assert.equal(photo.reqChipRects.size, 0);
  assert.deepEqual(photo.reqLit, []);
  assert.deepEqual(pixelsIn(photo.canvas, VIOLET), []);
  assert.deepEqual(inColour(photo.canvas, VIOLET), []);
});

test('group chats read but none reached by a conversation: every frame drawn exactly as before', () => {
  const o = demoOffice();
  o.model.entities.get('task:demo-t9').sentIn = null; // the one the group itself gave out
  const text = (r) => r.canvas.ops.map((x) => `${x.op}(${x.args.map((v) => (v && typeof v === 'object' ? v.constructor.name : String(v))).join(',')})`);
  const quiet = { ...demoGroups(), items: demoGroups().items.map((g) => ({ ...g, bots: ['someone-else'] })) };
  for (const hoverId of [null, 'companion:demo-buddy-zhou']) { // one who sent nothing out
    const base = text(drawn(o, { hoverId }));
    assert.deepEqual(text(drawn(o, { hoverId, reqs: requirementView([], o.model.entities, quiet) })), base);
    assert.deepEqual(text(drawn(o, { hoverId, reqs: requirementView([], o.model.entities, validateGroups({ state: 'unavailable' })) })), base);
  }
});

test('a task with no name tag but an "X派" tag under its chair: the mark goes beside that tag, never over it', () => {
  const o = demoOffice();
  // demo-t11, sent by a buddy, at work with no name tag by its desk: the mark would go under the chair, where the "X派" tag is, and a long name makes that tag wider than the mark can step aside from.
  const e = o.model.entities.get('task:demo-t11');
  const model = { ...o.model, entities: new Map(o.model.entities) };
  model.entities.set(e.id, { ...e, delegatedBy: '一位名字很长很长的伙伴' });
  const oo = { ...o, model };
  const list = applyReqOp([], { kind: 'add', id: 'reqs0001', name: 'S', color: 'teal', now: 1, members: ['task:demo-t11'] });
  for (const theme of [LIGHT, DARK]) {
    const r = drawn(oo, { reqs: requirementView(list, model.entities) }, theme);
    const tag = r.sentRects.get('task:demo-t11');
    const mark = r.reqChipRects.get('task:demo-t11');
    assert.ok(tag && mark, 'both drawn');
    assert.equal(r.reqTagNear('task:demo-t11', oo.layout.desks.get('task:demo-t11')), null, 'no name tag by the desk');
    assert.ok(!overlap(mark, tag), `the mark ${JSON.stringify(mark)} clear of the tag ${JSON.stringify(tag)}`);
    assert.ok(side(mark, tag), 'beside it: after, before or under');
    assert.equal(mark.h, Math.round(tag.h), 'as tall as the tag');
  }
});

test('shared desks keep every requirement tile inside its own seat and route the hit to its owner', () => {
  const o = demoOffice();
  const ids = ['task:demo-t10', 'task:demo-t11', 'task:demo-t9'];
  const quiet = o.model.entities.get(ids[0]);
  quiet.quiet = true;
  quiet.title = 'Studio group';
  o.office.actors.delete(quiet.id);
  const list = applyReqOp([], { kind: 'add', id: 'reqa0001', name: 'A', color: 'teal', now: 1, members: ids });
  const reqs = requirementView(list, o.model.entities);
  for (const scale of [0.5, 0.75, 1, 1.5, 2]) {
    for (const theme of [LIGHT, DARK]) {
      const r = drawn(o, { reqs, hoverId: quiet.id }, theme, scale);
      if (scale === 0.5) { // drawn small there is no room for them under the chairs
        assert.equal(r.reqChipRects.size, 0);
        continue;
      }
      const seen = [];
      for (const id of ids) {
        const d = o.layout.desks.get(id).desk;
        const m = r.reqChipRects.get(id);
        assert.ok(m, id + ' at ' + scale);
        assert.ok(m.x >= d.x * TILE * scale && m.x + m.w <= (d.x + d.w) * TILE * scale);
        assert.ok(!seen.some(q => overlap(q, m)));
        seen.push(m);
        assert.equal(r.hitTest(m.x + m.w / 2, m.y + m.h / 2, o.office).id, id);
      }
    }
  }
});

test('a mark by a desk is the desk: what is picked there is not looked for where its owner is', () => {
  const o = demoOffice();
  const list = applyReqOp([], { kind: 'add', id: 'reqt0001', name: 'T', color: 'teal', now: 1, members: ['task:demo-t10'] });
  const r = drawn(o, { reqs: requirementView(list, o.model.entities) });
  const m = r.reqChipRects.get('task:demo-t10');
  assert.deepEqual(r.hitTest(m.x + m.w / 2, m.y + m.h / 2, o.office), { id: 'task:demo-t10', desk: true });
});
