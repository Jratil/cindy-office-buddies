// The area of whoever the pointer rests on (office/render.js hoverArea, lightArea, drawLitArea): a faint line round its block and the
// lightest wash inside, on the floor under the furniture and the people. In the new layout, whose areas have a frame each, only the area a
// menu is about or the keys are at has it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Renderer } from '../../src/office/render.js';
import { renderPhoto } from '../../src/report/photo.js';
import { Office, TICK_MS, TILE } from '../../src/office/behavior.js';
import { buildLayout } from '../../src/office/layout.js';
import { buildModel } from '../../src/office/model.js';
import { demoSnapshot } from '../../src/demo/demo.js';
import { planHelpers } from '../../src/office/helpers.js';
import { ownerQueue } from '../../src/office/myoffice.js';
import { THEMES, themeWithTokens } from '../../src/office/palette.js';
import { makeT } from '../../src/shared/i18n.js';
import { BOARD_ID } from '../../src/office/summary.js';
import { App } from '../../src/app.js';
import { openPage, stubRenderer } from '../helpers/minidom.js';
import { TestCanvas, drawOn, onClock } from './stage.js';

// ── No DOM here: canvases that remember what was drawn on them ──────────────────────────────

class FakeCanvas extends TestCanvas {
  called(op, args) {
    this.ops.push({ op, args });
  }
  set(name, value) {
    this.ops.push({ op: `${name}=`, args: [value] });
  }
}
drawOn(FakeCanvas);

// ── The office ─────────────────────────────────────────────────────────────────────────────────

const NOW = Date.parse('2026-12-18T16:40:00+08:00');
const LIGHT = THEMES.light;
const DARK = THEMES.dark;

/** The demo office a few seconds in: people at their desks, in the lounge, in the line at the owner's door. */
function demoOffice(style = 'classic', width = 60) {
  const model = buildModel(demoSnapshot(0, NOW), { now: NOW });
  const layout = buildLayout(model.teams, width, new Map(), { style, me: true });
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
// Reduced motion unless a test says otherwise: a still frame.
const stateOf = (o, extra = {}) => ({ reduced: true, office: o.office, model: o.model, tick: 40, now: o.now, bubbles: new Map(), hoverId: null, selectedId: null, xmas: false, t: makeT('zh-CN'), lang: 'zh', arrange: { on: false, sel: null, drag: null, drop: null }, helpers: o.helpers, ...extra });
function renderer(o, theme = LIGHT) {
  const r = new Renderer(new FakeCanvas());
  r.setTheme(theme);
  r.setLayout(o.layout);
  r.resize(o.layout, 1, 2);
  return r;
}
/** One more frame on a renderer, its log holding that frame only. */
function frame(r, o, extra = {}) {
  r.canvas.ops = [];
  r.draw(stateOf(o, extra));
  return r;
}
const drawn = (o, extra = {}, theme = LIGHT) => frame(renderer(o, theme), o, extra);

const zoneOf = (o, id) => {
  const e = o.model.entities.get(id);
  return o.layout.zones.find((z) => z.teamId === e.teamId);
};
const atDesk = (a) => a.mode === 'sitting' && a.target.kind === 'desk';
const inZone = (z, a) => a.x >= z.x * TILE && a.x < (z.x + z.w) * TILE && a.y >= z.y * TILE && a.y < (z.y + z.h) * TILE;
/** The first person on the floor for whom `what(actor, entity)` holds. */
function someone(o, what, who) {
  for (const a of o.office.actors.values()) {
    const e = o.model.entities.get(a.id);
    if (e && what(a, e)) return a;
  }
  return assert.fail(`the demo has nobody ${who}`);
}

// ── What was drawn in the theme's blue ──────────────────────────────────────────────────────────

const rgbOf = (hex) => {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255].join(',');
};
/**
 * Every path stroked or filled in the theme's blue: { op, at (its place in the log), alpha, width,
 * dash, transform, box (the bounds of the path: a rounded rect's own rect) }.
 */
function blue(canvas, theme) {
  const rgb = rgbOf(theme.status.running);
  const st = { strokeStyle: '', fillStyle: '', lineWidth: 1, dash: false, transform: '' };
  const out = [];
  let path = [];
  canvas.ops.forEach((o, at) => {
    if (o.op === 'beginPath') path = [];
    else if (o.op === 'moveTo') path.push(o.args.slice(0, 2));
    else if (o.op === 'arcTo') path.push(o.args.slice(0, 2), o.args.slice(2, 4));
    else if (o.op === 'setTransform') st.transform = o.args.join();
    else if (o.op === 'setLineDash') st.dash = o.args[0].length > 0;
    else if (o.op.endsWith('=')) st[o.op.slice(0, -1)] = o.args[0];
    else if ((o.op === 'stroke' || o.op === 'fill') && path.length) {
      const m = /^rgba\((\d+,\d+,\d+),([^)]+)\)$/.exec(String(o.op === 'stroke' ? st.strokeStyle : st.fillStyle));
      if (!m || m[1] !== rgb) return;
      const xs = path.map((p) => p[0]);
      const ys = path.map((p) => p[1]);
      const x = Math.min(...xs);
      const y = Math.min(...ys);
      out.push({ op: o.op, at, alpha: Number(m[2]), width: st.lineWidth, dash: st.dash, transform: st.transform, box: { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y } });
    }
  });
  return out;
}
/** The lit area's line and its name chip's ring: solid 1.5 px lines in the blue (arrange mode's are dashed or 2 px). */
const lines = (r, canvas = r.canvas) => blue(canvas, r.theme).filter((s) => s.op === 'stroke' && s.width === 1.5 && !s.dash);
const near = (p, q) => ['x', 'y', 'w', 'h'].every((k) => Math.abs(p[k] - q[k]) < 1e-6);
/** Where the line round an area goes: one pixel in from its block, as arrange mode draws it. */
const lineBox = (r, z) => {
  const b = r.blockRect(z);
  return { x: b.x + 1, y: b.y + 1, w: b.w - 2, h: b.h - 2 };
};
const ringBox = (c) => ({ x: c.x + 0.75, y: c.y + 0.75, w: c.w - 1.5, h: c.h - 1.5 });

/** Drawn with no area lit, the pointer where it is: what is drawn for it but the outline. */
function unlit(fn) {
  const area = Renderer.prototype.hoverArea;
  Renderer.prototype.hoverArea = () => null;
  try {
    return fn();
  } finally {
    Renderer.prototype.hoverArea = area;
  }
}
/** An op as text: its name and its plain arguments (a canvas or an image by its kind). */
const opText = (x) => `${x.op}(${x.args.map((v) => (v && typeof v === 'object' ? v.constructor.name : String(v))).join(',')})`;
/**
 * What a lit frame draws that the same frame with nothing lit does not: one run of ops, returned;
 * everything else must be drawn alike, in the same order.
 */
function added(lit, plain) {
  const a = lit.canvas.ops.map(opText);
  const b = plain.canvas.ops.map(opText);
  let i = 0;
  while (i < b.length && a[i] === b[i]) i++;
  const n = a.length - b.length;
  assert.ok(n > 0, 'something added');
  assert.deepEqual(a.slice(0, i).concat(a.slice(i + n)), b, 'everything else drawn alike');
  return lit.canvas.ops.slice(i, i + n);
}

// ── Which area ─────────────────────────────────────────────────────────────────────────────────

test('pointing at a project task at its desk outlines exactly that area, its name chip inside, in both styles and themes; so does a menu about the area in the new layout; nothing else drawn differently', () => {
  for (const style of ['future', 'classic', 'rooms']) {
    const o = demoOffice(style);
    const a = someone(o, (q, e) => e.kind === 'task' && atDesk(q) && zoneOf(o, q.id).kind === 'team', 'at a project desk');
    const z = zoneOf(o, a.id);
    const at = style === 'future' ? { area: z.teamId } : { hoverId: a.id };
    for (const theme of [LIGHT, DARK]) {
      const r = drawn(o, at, theme);
      const where = `${style} ${theme.name}`;
      assert.equal(r.lit.zone, z, where);
      const box = lineBox(r, z);
      const chip = r.labelRects.find((c) => c.key === z.key);
      const ls = lines(r);
      assert.equal(ls.length, 1, where);
      assert.ok(near(ls[0].box, box), `${where}: round the area's block ${JSON.stringify(ls[0].box)}`);
      assert.ok(ls.every((s) => s.transform === [r.dpr, 0, 0, r.dpr, 0, 0].join()), `${where}: at the CSS resolution`);
      const T = TILE * r.scale;
      // In the open plan round its desks, a plant at the end of one beside it.
      const desks = o.layout.furniture.filter((f) => f.type === 'sharedDesk' && f.teamId === z.teamId);
      const [from, to] = style !== 'rooms' ? [Math.min(...desks.map((f) => f.x)), Math.max(...desks.map((f) => f.x + f.w))] : [z.x, z.x + z.w];
      assert.ok(box.x < from * T && box.x + box.w > to * T && box.y < z.y * T && box.y + box.h > (z.y + z.h) * T, `${where}: round every desk of the area`);
      assert.ok(box.x < chip.x && chip.x + chip.w < box.x + box.w && chip.y + chip.h < box.y + box.h, `${where}: its name chip inside`);
      if (style === 'future') assert.ok(Math.abs(chip.y + chip.h / 2 - box.y) <= 2, `${where}: on the line at its head`);
      else assert.ok(box.y < chip.y, where);
      assert.ok(ls[0].alpha >= 0.35 && ls[0].alpha <= 0.45, `${where}: the line ${ls[0].alpha}`);
      const fills = blue(r.canvas, theme).filter((s) => s.op === 'fill');
      assert.equal(fills.length, 1, `${where}: nothing else washed in the blue`);
      const [wash] = fills;
      assert.ok(near(wash.box, box) && wash.alpha > 0 && wash.alpha <= 0.06, `${where}: the wash ${wash.alpha}`);
      assert.ok(wash.at < ls[0].at, `${where}: the wash under the line`);
      // Only the outline is added: the rest is drawn as with the same one pointed at and no area lit.
      const [lit, plain] = onClock(NOW, () => [drawn(o, at, theme), unlit(() => drawn(o, at, theme))]);
      const paints = added(lit, plain).filter((x) => /^(fill|stroke)/.test(x.op) && !x.op.endsWith('='));
      assert.deepEqual(paints.map((x) => x.op), ['fill', 'stroke'], `${where}: the wash and the line, nothing more`);
    }
  }
});

test('the new layout draws nothing for the area pointed at: its frame is there anyway. With the names off the area still has its own', () => {
  for (const width of [60, 20]) {
    const o = demoOffice('future', width);
    const ids = [...o.office.actors.keys(), ...[...o.model.entities.values()].filter((e) => e.quiet).map((e) => e.id), ...[...o.helpers.folded.keys()].map((pid) => 'fold:' + pid)];
    for (const theme of [LIGHT, DARK]) {
      const r = renderer(o, theme);
      let inside = 0;
      for (const hoverId of ids) for (const hoverDesk of [false, true]) {
        frame(r, o, { hoverId, hoverDesk });
        if (r.lit.zone) inside++;
        assert.deepEqual([lines(r).length, blue(r.canvas, theme).filter((s) => s.op === 'fill').length], [0, 0], `${width} ${theme.name} ${hoverId} ${hoverDesk}`);
      }
      assert.ok(inside > 20, `${inside} in an area`);
    }
    const a = someone(o, (q, e) => e.kind === 'task' && atDesk(q), 'at a project desk');
    const r = drawn(o, { hoverId: a.id, areaNames: false });
    assert.deepEqual([r.areaNames.map((x) => x.key), lines(r).length], [[zoneOf(o, a.id).key], 0]);
  }
});

test('the line is in the theme’s own blue, Cindy’s when the host gives one', () => {
  const o = demoOffice();
  const a = someone(o, (q, e) => e.kind === 'task' && atDesk(q), 'at a project desk');
  for (const theme of [LIGHT, DARK, themeWithTokens(LIGHT, { info: '#2f6bd8' }), themeWithTokens(DARK, { info: '#7aa7f5' })]) {
    const r = drawn(o, { hoverId: a.id }, theme);
    const ls = lines(r);
    assert.equal(ls.length, 1, `${theme.status.running}: the line, in that blue`);
  }
});

test('every kind of area: the conversations, another computer, a buddy, a conversation a buddy started, a helper on a stool, an empty desk, someone out for lunch', () => {
  const o = demoOffice();
  const cases = [
    ['a conversation at its desk', (a, e) => e.teamId === 'standalone' && atDesk(a), 'standalone'],
    ['a task on another computer', (a, e) => zoneOf(o, a.id).kind === 'remote' && atDesk(a), 'remote'],
    ['a buddy at their desk', (a, e) => e.kind === 'companion' && atDesk(a), 'room'],
    ['a conversation a buddy started', (a, e) => e.kind === 'session' && e.delegatedById && !e.orcaRole && atDesk(a), 'standalone'],
    ['somebody of a team at work together', (a, e) => Boolean(e.orcaRole) && atDesk(a), 'orca'],
    // Beside the buddy's own place, as their helpers sit: their buddy's area all the same.
    ['a helper on a stool by a buddy', (a, e) => e.kind === 'worker' && e.parentId.startsWith('companion:') && a.mode === 'sitting', 'room'],
    ['a helper on a stool at a project desk', (a, e) => e.kind === 'worker' && e.parentId.startsWith('task:') && a.mode === 'sitting', 'team'],
  ];
  for (const [who, what, kind] of cases) {
    const a = someone(o, what, who);
    const z = zoneOf(o, a.id);
    assert.equal(z.kind, kind, who);
    const r = drawn(o, { hoverId: a.id });
    assert.equal(r.lit.zone, z, who);
    assert.ok(near(lines(r)[0].box, lineBox(r, z)), `${who}: round ${z.key}`);
    // Nothing round its name (a buddy's is the plate on the front of their desk).
    const chip = r.labelRects.find((c) => c.key === z.key);
    assert.ok(chip && !lines(r).some((s) => near(s.box, ringBox(chip))), `${who}: its name as it was`);
  }
  const quiet = [...o.model.entities.values()].find((e) => e.quiet && o.layout.desks.has(e.id));
  assert.equal(drawn(o, { hoverId: quiet.id }).lit.zone, zoneOf(o, quiet.id), 'an empty desk');
  // Out for lunch: not drawn; the pointer is on their desk, with the sign on it.
  const lunch = someone(o, (a, e) => e.kind === 'task' && atDesk(a), 'at a project desk');
  const door = o.layout.entrance;
  Object.assign(lunch, { mode: 'out', x: door.x * TILE + TILE / 2, y: door.y * TILE + TILE / 2 });
  assert.ok(!inZone(zoneOf(o, lunch.id), lunch));
  assert.equal(drawn(o, { hoverId: lunch.id }).lit.zone, zoneOf(o, lunch.id), 'out for lunch');
});

test('a “+N” badge lights the area of the desk it is by, also while whoever sits there is away', () => {
  const o = demoOffice();
  const [pid] = o.helpers.folded.keys();
  assert.ok(pid, 'the demo folds helpers into a badge');
  const z = zoneOf(o, pid);
  let r = drawn(o, { hoverId: 'fold:' + pid });
  assert.equal(r.lit.zone, z);
  assert.ok(near(lines(r)[0].box, lineBox(r, z)));
  // The one the badge's helpers help gets up and walks into the lounge: the badge stays by the desk.
  const lounge = o.layout.zones.find((q) => q.kind === 'lounge');
  Object.assign(o.office.actors.get(pid), { mode: 'walking', x: (lounge.x + 2) * TILE + TILE / 2, y: (lounge.y + 2) * TILE + TILE / 2 });
  r = drawn(o, { hoverId: 'fold:' + pid });
  assert.equal(r.lit.zone, z, 'the badge');
  assert.equal(drawn(o, { hoverId: pid }).lit.zone, null, 'themselves, over in the lounge');
});

test('nothing lit for no one, for the selected one alone, the whiteboard, someone in the lounge or in the line at the owner’s door, someone gone, nor in arrange mode', () => {
  const o = demoOffice();
  const seated = someone(o, (a, e) => e.kind === 'task' && atDesk(a), 'at a project desk');
  const lounges = o.layout.zones.filter((z) => z.kind === 'lounge');
  const resting = someone(o, (a) => lounges.some((z) => inZone(z, a)), 'in the lounge');
  const queued = someone(o, (a) => a.target && a.target.kind === 'queue', 'in the line at the owner’s door');
  const cases = [
    ['no one pointed at', {}],
    ['the selected one, not pointed at', { selectedId: seated.id }],
    ['the whiteboard', { hoverId: BOARD_ID }],
    ['someone in the lounge', { hoverId: resting.id }],
    ['someone in the line at the owner’s door', { hoverId: queued.id }],
    ['someone no longer in the office', { hoverId: 'task:test-gone' }],
    ['arrange mode, which outlines every block itself', { hoverId: seated.id, arrange: { on: true, sel: null, drag: null, drop: null } }],
  ];
  for (const [why, extra] of cases) {
    const r = drawn(o, extra);
    assert.equal(r.lit.zone, null, why);
    assert.deepEqual(lines(r), [], why);
    assert.deepEqual(blue(r.canvas, r.theme).filter((s) => s.op === 'fill'), [], `${why}: no wash`);
  }
  // Arrange mode draws its own dashed outlines round every block instead.
  assert.ok(blue(drawn(o, cases.at(-1)[1]).canvas, LIGHT).some((s) => s.op === 'stroke' && s.dash));
  assert.equal(drawn(o, { hoverId: seated.id, selectedId: seated.id }).lit.zone, zoneOf(o, seated.id));
  // The pointer on the empty desk of someone in the lounge, not on them: their desk's area.
  const away = someone(o, (a, e) => e.kind === 'task' && lounges.some((z) => inZone(z, a)), 'from a project in the lounge');
  const theirs = drawn(o, { hoverId: away.id, hoverDesk: true });
  assert.equal(theirs.lit.zone, zoneOf(o, away.id));
  assert.equal(lines(theirs).length, 1, 'the line round it');
  assert.equal(drawn(o, { hoverId: away.id }).lit.zone, null, 'on them in the lounge: none');
});

test('wherever the pointer rests, the area lit is the area of that person’s own desk, never the lounge or the owner’s office, its line inside the canvas', () => {
  for (const style of ['classic', 'rooms']) {
    for (const width of [60, 18]) {
      const o = demoOffice(style, width);
      const L = o.layout;
      const W = L.w * TILE;
      const H = L.h * TILE;
      const r = renderer(o);
      const ids = [...o.office.actors.keys(), ...[...o.model.entities.values()].filter((e) => e.quiet).map((e) => e.id), ...[...o.helpers.folded.keys()].map((pid) => 'fold:' + pid)];
      let lit = 0;
      for (const id of ids) {
        frame(r, o, { hoverId: id });
        const owner = id.startsWith('fold:') ? id.slice(5) : id;
        const a = o.office.actors.get(id);
        const where = `${style} ${width} ${id}`;
        if (!a || a.mode === 'sitting') assert.ok(r.lit.zone, `${where}: lit`);
        if (a && L.zones.some((z) => z.kind === 'lounge' && inZone(z, a))) assert.equal(r.lit.zone, null, `${where}: in the lounge`);
        if (!r.lit.zone) {
          assert.deepEqual(lines(r), [], where);
          continue;
        }
        lit++;
        assert.ok(r.lit.zone.kind !== 'lounge' && r.lit.zone.kind !== 'me', `${where}: ${r.lit.zone.kind}`);
        assert.equal(r.lit.zone.teamId, o.model.entities.get(owner).teamId, where);
        const line = lines(r)[0];
        assert.ok(line.box.x - 0.75 >= 0 && line.box.y - 0.75 >= 0 && line.box.x + line.box.w + 0.75 <= W && line.box.y + line.box.h + 0.75 <= H, `${where}: inside the canvas ${JSON.stringify(line.box)}`);
      }
      assert.ok(lit >= 10, `${style} ${width}: ${lit} lit`);
    }
  }
});

test('an area at the very edge of the canvas keeps its line inside it', () => {
  const o = demoOffice();
  const a = someone(o, (q, e) => e.kind === 'task' && atDesk(q), 'at a project desk');
  const z = zoneOf(o, a.id);
  const W = o.layout.w * TILE;
  const H = o.layout.h * TILE;
  for (const [x, y] of [[0, 0], [o.layout.w - z.w, o.layout.h - z.h]]) {
    Object.assign(z, { x, y });
    const r = drawn(o, { hoverId: a.id });
    const [line] = lines(r);
    assert.ok(line, `${x},${y}`);
    const b = line.box;
    assert.ok(b.x - 0.75 >= 0 && b.y - 0.75 >= 0 && b.x + b.w + 0.75 <= W && b.y + b.h + 0.75 <= H, `${x},${y}: ${JSON.stringify(b)}`);
    assert.ok(b.w > r.mats.get(z.key).w - 8 && b.h > z.h * TILE - 8, `${x},${y}: still round the area`);
  }
});

// ── How it is drawn ──────────────────────────────────────────────────────────────────────────

test('the line goes on the floor: over the floor and the windows, under the furniture and the people, so it never crosses a face, a marker, a name or a bubble', () => {
  const o = demoOffice();
  const a = someone(o, (q, e) => e.kind === 'task' && atDesk(q), 'at a project desk');
  const r = renderer(o);
  const steps = ['drawFurniture', 'drawFurnitureAt', 'drawActor', 'drawIcon', 'drawPlaques', 'drawLabels', 'drawTagsAndBubbles'];
  for (const name of steps) {
    const fn = r[name];
    r[name] = function (...args) {
      this.canvas.ops.push({ op: `<${name}>`, args: [] });
      return fn.apply(this, args);
    };
  }
  frame(r, o, { hoverId: a.id, bubbles: new Map([[a.id, { text: '改好了', kind: 'say', until: Infinity }]]) });
  const ops = r.canvas.ops;
  const [line] = lines(r);
  const first = (op) => ops.findIndex((x) => x.op === op);
  const images = ops.map((x, i) => (x.op === 'drawImage' ? i : -1)).filter((i) => i >= 0);
  assert.ok(images[0] < line.at && images[1] < line.at, 'over the floor and the north windows');
  for (const name of steps) assert.ok(first(`<${name}>`) > line.at, `before ${name}`);
  assert.ok(r.hits.some((h) => h.id === a.id));
  assert.ok(r.bubbleRects.has(a.id), 'their bubble is drawn');
  const k = r.scale * r.dpr;
  assert.deepEqual(ops.slice(line.at).find((x) => x.op === 'setTransform').args, [k, 0, 0, k, 0, 0]);
});

test('the outline is there in full in the first frame, with reduced motion or without, follows the pointer and goes when it leaves', () => {
  const o = demoOffice();
  const tasks = [...o.office.actors.values()].filter((a) => o.model.entities.get(a.id).kind === 'task' && atDesk(a)).map((a) => a.id);
  const teamOf = (id) => o.model.entities.get(id).teamId;
  const a1 = tasks[0];
  const b1 = tasks.find((id) => teamOf(id) !== teamOf(a1)); // another area
  assert.ok(a1 && b1, 'two at desks in two areas');
  const r = renderer(o);
  // The line in a frame `ms` on, the same renderer from frame to frame as on screen.
  const at = (hoverId, ms, reduced = false) => {
    frame(r, o, { hoverId, now: o.now + ms, reduced });
    return lines(r);
  };
  const [first] = at(a1, 0);
  assert.ok(first && first.alpha >= 0.35, 'all of it in the first frame');
  assert.equal(at(a1, 0, true)[0].alpha, first.alpha, 'reduced motion: the same');
  assert.equal(at(a1, 60)[0].alpha, first.alpha, 'and no stronger later');
  const [other] = at(b1, 70);
  assert.equal(other.alpha, first.alpha, 'another area: all of it at once too');
  assert.ok(!near(other.box, first.box), 'round that area');
  assert.deepEqual(at(null, 80), [], 'gone when the pointer leaves');
  assert.equal(at(a1, 90)[0].alpha, first.alpha, 'back on it: at once');
});

test('rooms style: a buddy’s room is outlined round its walls; every plaque stays wood, that room’s too', () => {
  const o = demoOffice('rooms');
  const a = someone(o, (q, e) => e.kind === 'companion' && atDesk(q), 'a buddy at their desk');
  const z = zoneOf(o, a.id);
  assert.equal(z.kind, 'room');
  // A plaque's frame: the colour of the top row of its outer rect (pxRoundRect, the corners cut).
  const frameOf = (r, p) => {
    let fill = null;
    for (const x of r.canvas.ops) {
      if (x.op === 'fillStyle=') fill = x.args[0];
      if (x.op === 'fillRect' && x.args.join() === [p.x + 1, p.y, p.w - 2, 1].join()) return fill;
    }
    return null;
  };
  for (const theme of [LIGHT, DARK]) {
    const r = drawn(o, { hoverId: a.id }, theme);
    const ls = lines(r);
    assert.equal(ls.length, 1, `${theme.name}: the room's name is on its plaque, not a chip`);
    const T = TILE * r.scale;
    const box = ls[0].box;
    assert.ok(near(box, lineBox(r, z)));
    assert.ok(box.x < z.x * T && box.y < z.y * T && box.x + box.w > (z.x + z.w) * T && box.y + box.h > (z.y + z.h) * T, `${theme.name}: round its walls`);
    const wood = theme.night ? '#3e3024' : '#7b5d40';
    const plaque = r.plaques.find((p) => p.x === Math.round(z.x * TILE + 10) && p.y === Math.round(z.y * TILE + 15));
    assert.ok(plaque, `${theme.name}: the room's plaque`);
    for (const p of r.plaques) assert.equal(frameOf(r, p), wood, `${theme.name}: ${p.name} as it was`);
    const plain = drawn(o, {}, theme);
    assert.equal(plain.plaques.length, r.plaques.length);
    for (const p of plain.plaques) assert.equal(frameOf(plain, p), wood, `${theme.name}: ${p.name}`);
  }
});

test('never in the group photo, which the year in review shows too, whoever the office was pointing at', () => {
  for (const style of ['future', 'classic', 'rooms']) {
    const o = demoOffice(style);
    const a = someone(o, (q, e) => e.kind === 'task' && atDesk(q), 'at a project desk');
    const from = drawn(o, { hoverId: a.id, ...(style === 'future' ? { area: zoneOf(o, a.id).teamId } : {}) });
    assert.equal(lines(from).length, 1, `${style}: lit on screen`);
    const canvas = new FakeCanvas();
    renderPhoto(canvas, { layout: o.layout, from, state: from.lastState, date: new Date(2026, 11, 18) });
    assert.deepEqual(lines(from, canvas), [], `${style}: no line in the photo`);
    assert.deepEqual(blue(canvas, from.theme).filter((s) => s.op === 'fill'), [], `${style}: no wash in the photo`);
    const r = drawn(o, { hoverId: a.id, camera: true });
    assert.equal(r.lit.zone, null, style);
    assert.deepEqual(lines(r), [], style);
  }
});

// ── In the page ───────────────────────────────────────────────────────────────────────────────

test('the page says when the pointer is on someone\'s desk rather than on them, forgets it when the pointer moves on, and draws each change at once', () => {
  const page = openPage();
  const app = new App({ mode: 'plugin' });
  Object.assign(app, { lang: 'zh-CN', t: makeT('zh-CN'), canvas: page.$('office'), renderer: stubRenderer(), theme: THEMES.light, kvFetch: null });
  app._savePrefs = async () => {};
  app.sounds = { play() {}, unlock() {} };
  app.prefs.demo = true;
  app._useDemo();
  const id = [...app.model.entities.keys()].find((k) => k.startsWith('task:'));
  let hit = { id, desk: true };
  Object.assign(app.renderer, { hitTest: () => hit, catAt: () => false, bowlAt: () => false });
  const move = () => {
    app._onHover({ clientX: 40, clientY: 40 });
    app._paint();
    const st = app.renderer.lastState;
    return [st.hoverId, st.hoverDesk];
  };
  assert.deepEqual(move(), [id, true], 'on the desk');
  hit = { id }; // from the desk onto them: the same one pointed at
  assert.deepEqual(move(), [id, false], 'on them');
  hit = { id, desk: true };
  assert.deepEqual(move(), [id, true]);
  hit = null;
  assert.deepEqual(move(), [null, false], 'on nothing');
  // A frame as the pointer arrives, not with the next tick: once per change, none for a move that changes nothing.
  let frames = 0;
  const draw = app.renderer.draw;
  app.renderer.draw = function (st) {
    frames++;
    return draw.call(this, st);
  };
  const point = (h) => {
    hit = h;
    app._onHover({ clientX: 40, clientY: 40 });
    return frames;
  };
  assert.equal(point({ id }), 1, 'onto them');
  assert.equal(app.renderer.lastState.hoverId, id);
  assert.equal(point({ id }), 1, 'still on them: nothing drawn');
  assert.equal(point({ id, desk: true }), 2, 'onto their desk');
  app._pointTo(null); // off the canvas (mouseleave)
  assert.equal(frames, 3);
  assert.equal(app.renderer.lastState.hoverId, null);
  app._pointTo(null);
  assert.equal(frames, 3, 'already off');
});
