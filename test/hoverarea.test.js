// The area of whoever the pointer rests on (render.js hoverArea, lightArea, drawLitArea): a faint
// line in the theme's blue round the area's block, its name chip inside it, and the lightest wash
// inside, so the area's desks are told apart from the next area's; the name chip keeps its own look.
// A "+N" badge lights the area of the desk it is by; the whiteboard, someone away from their area,
// arrange mode and the group photo light none. Drawn on the floor under the furniture and the people,
// in full in the first frame, inside the canvas; the page draws that frame as the pointer arrives.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Renderer } from '../src/render.js';
import { renderPhoto } from '../src/photo.js';
import { Office, TICK_MS, TILE } from '../src/behavior.js';
import { buildLayout } from '../src/layout.js';
import { buildModel } from '../src/model.js';
import { demoSnapshot } from '../src/demo.js';
import { planHelpers } from '../src/helpers.js';
import { ownerQueue } from '../src/myoffice.js';
import { THEMES, themeWithTokens } from '../src/palette.js';
import { makeT } from '../src/i18n.js';
import { BOARD_ID } from '../src/summary.js';
import { App } from '../src/app.js';
import { openPage, stubRenderer } from './minidom.js';

// ── No DOM here: canvases that remember what was drawn on them ──────────────────────────────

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
/** A 2D context that logs every call and property set (text is 6 px a character). */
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

// ── The office ─────────────────────────────────────────────────────────────────────────────────

const NOW = Date.parse('2026-12-18T16:40:00+08:00');
const LIGHT = THEMES.light;
const DARK = THEMES.dark;

/** The demo office a few seconds in: people at their desks, in the lounge, in the line at the owner's door. */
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

/** The area someone's desk is in (their team's zone). */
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

/** The office clock standing still while `fn` runs (the window's sky follows it: render.js). */
function atFixedTime(fn) {
  const RealDate = Date;
  globalThis.Date = class extends RealDate {
    constructor(...a) {
      super(...(a.length ? a : [NOW]));
    }
    static now() {
      return NOW;
    }
  };
  try {
    return fn();
  } finally {
    globalThis.Date = RealDate;
  }
}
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

test('pointing at a project task at its desk outlines exactly that area, its name chip inside, in both styles and themes; nothing else drawn differently', () => {
  for (const style of ['open', 'rooms']) {
    const o = demoOffice(style);
    const a = someone(o, (q, e) => e.kind === 'task' && atDesk(q) && zoneOf(o, q.id).kind === 'team', 'at a project desk');
    const z = zoneOf(o, a.id);
    for (const theme of [LIGHT, DARK]) {
      const r = drawn(o, { hoverId: a.id }, theme);
      const where = `${style} ${theme.name}`;
      assert.equal(r.lit.zone, z, where);
      const box = lineBox(r, z);
      const chip = r.labelRects.find((c) => c.key === z.key);
      // One line in the blue, round the area: no other area's, nothing round its name chip.
      const ls = lines(r);
      assert.equal(ls.length, 1, where);
      assert.ok(near(ls[0].box, box), `${where}: round the area's block ${JSON.stringify(ls[0].box)}`);
      assert.ok(ls.every((s) => s.transform === [r.dpr, 0, 0, r.dpr, 0, 0].join()), `${where}: at the CSS resolution`);
      // The whole area and its name chip inside the line.
      const T = TILE * r.scale;
      assert.ok(box.x < z.x * T && box.x + box.w > (z.x + z.w) * T && box.y < z.y * T && box.y + box.h > (z.y + z.h) * T, `${where}: round every tile of the area`);
      assert.ok(box.x < chip.x && chip.x + chip.w < box.x + box.w && box.y < chip.y && chip.y + chip.h < box.y + box.h, `${where}: its name chip inside`);
      // Faint: the line at 0.35–0.45, the wash inside it at most 0.06, nothing else in the blue.
      assert.ok(ls[0].alpha >= 0.35 && ls[0].alpha <= 0.45, `${where}: the line ${ls[0].alpha}`);
      const fills = blue(r.canvas, theme).filter((s) => s.op === 'fill');
      assert.equal(fills.length, 1, `${where}: nothing else washed in the blue`);
      const [wash] = fills;
      assert.ok(near(wash.box, box) && wash.alpha > 0 && wash.alpha <= 0.06, `${where}: the wash ${wash.alpha}`);
      assert.ok(wash.at < ls[0].at, `${where}: the wash under the line`);
      // Only the outline is added: its name chip, the furniture and the people are drawn exactly as
      // with the same one pointed at and no area lit (the corner marks round them stay as they were).
      const [lit, plain] = atFixedTime(() => [drawn(o, { hoverId: a.id }, theme), unlit(() => drawn(o, { hoverId: a.id }, theme))]);
      const paints = added(lit, plain).filter((x) => /^(fill|stroke)/.test(x.op) && !x.op.endsWith('='));
      assert.deepEqual(paints.map((x) => x.op), ['fill', 'stroke'], `${where}: the wash and the line, nothing more`);
    }
  }
});

test('the line is in the theme’s own blue, Cindy’s when the host gives one', () => {
  const o = demoOffice('open');
  const a = someone(o, (q, e) => e.kind === 'task' && atDesk(q), 'at a project desk');
  for (const theme of [LIGHT, DARK, themeWithTokens(LIGHT, { info: '#2f6bd8' }), themeWithTokens(DARK, { info: '#7aa7f5' })]) {
    const r = drawn(o, { hoverId: a.id }, theme);
    const ls = lines(r);
    assert.equal(ls.length, 1, `${theme.status.running}: the line, in that blue`);
  }
});

test('every kind of area: the conversations, another computer, a buddy, a conversation a buddy started, a helper on a stool, an empty desk, someone out for lunch', () => {
  const o = demoOffice('open');
  const cases = [
    ['a conversation at its desk', (a, e) => e.teamId === 'standalone' && atDesk(a), 'standalone'],
    ['a task on another computer', (a, e) => zoneOf(o, a.id).kind === 'remote' && atDesk(a), 'remote'],
    ['a buddy at their desk', (a, e) => e.kind === 'companion' && atDesk(a), 'room'],
    ['a conversation a buddy started', (a, e) => e.kind === 'session' && e.delegatedById && atDesk(a), 'room'],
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
    // Its name (a buddy's is the plate on the front of their desk) as always: nothing round it.
    const chip = r.labelRects.find((c) => c.key === z.key);
    assert.ok(chip && !lines(r).some((s) => near(s.box, ringBox(chip))), `${who}: its name as it was`);
  }
  // An empty desk: nobody at it, the pointer on the desk.
  const quiet = [...o.model.entities.values()].find((e) => e.quiet && o.layout.desks.has(e.id));
  assert.equal(drawn(o, { hoverId: quiet.id }).lit.zone, zoneOf(o, quiet.id), 'an empty desk');
  // Out for lunch: gone through the front door (behavior.js), not drawn; the pointer is on their desk
  // with the sign on it.
  const lunch = someone(o, (a, e) => e.kind === 'task' && atDesk(a), 'at a project desk');
  const door = o.layout.entrance;
  Object.assign(lunch, { mode: 'out', x: door.x * TILE + TILE / 2, y: door.y * TILE + TILE / 2 });
  assert.ok(!inZone(zoneOf(o, lunch.id), lunch));
  assert.equal(drawn(o, { hoverId: lunch.id }).lit.zone, zoneOf(o, lunch.id), 'out for lunch');
});

test('a “+N” badge lights the area of the desk it is by, also while whoever sits there is away', () => {
  const o = demoOffice('open');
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
  const o = demoOffice('open');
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
  // Pointed at as well as selected: lit, as anyone pointed at.
  assert.equal(drawn(o, { hoverId: seated.id, selectedId: seated.id }).lit.zone, zoneOf(o, seated.id));
  // The pointer on the empty desk of someone in the lounge, not on them: their desk's area.
  const away = someone(o, (a, e) => e.kind === 'task' && lounges.some((z) => inZone(z, a)), 'from a project in the lounge');
  const theirs = drawn(o, { hoverId: away.id, hoverDesk: true });
  assert.equal(theirs.lit.zone, zoneOf(o, away.id));
  assert.equal(lines(theirs).length, 1, 'the line round it');
  assert.equal(drawn(o, { hoverId: away.id }).lit.zone, null, 'on them in the lounge: none');
});

test('wherever the pointer rests, the area lit is the area of that person’s own desk, never the lounge or the owner’s office, its line inside the canvas', () => {
  for (const style of ['open', 'rooms']) {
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
        // At a desk or on a stool, at an empty desk or by a badge: lit; in the lounge, never.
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
  const o = demoOffice('open');
  const a = someone(o, (q, e) => e.kind === 'task' && atDesk(q), 'at a project desk');
  const z = zoneOf(o, a.id);
  const W = o.layout.w * TILE;
  const H = o.layout.h * TILE;
  // The line is worked out from the area's place, wherever the floor plan puts it: top left, bottom right.
  for (const [x, y] of [[0, 0], [o.layout.w - z.w, o.layout.h - z.h]]) {
    Object.assign(z, { x, y });
    const r = drawn(o, { hoverId: a.id });
    const [line] = lines(r);
    assert.ok(line, `${x},${y}`);
    const b = line.box;
    assert.ok(b.x - 0.75 >= 0 && b.y - 0.75 >= 0 && b.x + b.w + 0.75 <= W && b.y + b.h + 0.75 <= H, `${x},${y}: ${JSON.stringify(b)}`);
    assert.ok(b.w > z.w * TILE - 8 && b.h > z.h * TILE - 8, `${x},${y}: still round the area`);
  }
});

// ── How it is drawn ──────────────────────────────────────────────────────────────────────────

test('the line goes on the floor: over the floor and the windows, under the furniture and the people, so it never crosses a face, a marker, a name or a bubble', () => {
  const o = demoOffice('open');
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
  // The pointed-at person, their marker and their bubble all come after it.
  assert.ok(r.hits.some((h) => h.id === a.id));
  assert.ok(r.bubbleRects.has(a.id), 'their bubble is drawn');
  // Back at the art scale for the furniture and the people.
  const k = r.scale * r.dpr;
  assert.deepEqual(ops.slice(line.at).find((x) => x.op === 'setTransform').args, [k, 0, 0, k, 0, 0]);
});

test('the outline is there in full in the first frame, with reduced motion or without, follows the pointer and goes when it leaves', () => {
  const o = demoOffice('open');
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
  const a = someone(o, (q, e) => e.kind === 'session' && e.delegatedById && atDesk(q), 'a conversation a buddy started, at its desk');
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
    // Nobody pointed at: every plaque wood, that one too.
    const plain = drawn(o, {}, theme);
    assert.equal(plain.plaques.length, r.plaques.length);
    for (const p of plain.plaques) assert.equal(frameOf(plain, p), wood, `${theme.name}: ${p.name}`);
  }
});

test('never in the group photo, which the year in review shows too, whoever the office was pointing at', () => {
  for (const style of ['open', 'rooms']) {
    const o = demoOffice(style);
    const a = someone(o, (q, e) => e.kind === 'task' && atDesk(q), 'at a project desk');
    const from = drawn(o, { hoverId: a.id });
    assert.equal(lines(from).length, 1, `${style}: lit on screen`);
    // The photo is drawn from the office's last frame (app.js _photoBytes, _reportPhoto: renderPhoto).
    const canvas = new FakeCanvas();
    renderPhoto(canvas, { layout: o.layout, from, state: from.lastState, date: new Date(2026, 11, 18) });
    assert.deepEqual(lines(from, canvas), [], `${style}: no line in the photo`);
    assert.deepEqual(blue(canvas, from.theme).filter((s) => s.op === 'fill'), [], `${style}: no wash in the photo`);
    // Drawn for the camera with someone still pointed at: nothing lit all the same.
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
  // A frame drawn as the pointer arrives, not with the next tick: once per change, none for a move
  // that changes nothing, and once as it leaves the canvas.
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
