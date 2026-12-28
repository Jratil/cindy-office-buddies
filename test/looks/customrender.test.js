// Custom looks in the office: who wears one, in which pose, grey when offline, under the December hat; everyone else as without them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { Renderer, paintCustomLook } from '../../src/office/render.js';
import { PixelBuffer, CHAR_W, CHAR_H } from '../../src/office/sprites.js';
import { SLOTS, SLOT_COUNT, STAND, slotOf, frameFor, shifted, headDrop, STOOL_FOLD } from '../../src/looks/custom.js';
import { THEMES, greyHex, mixHex } from '../../src/office/palette.js';
import { Office, TICK_MS } from '../../src/office/behavior.js';
import { buildLayout } from '../../src/office/layout.js';
import { buildModel, AREA_LOOK } from '../../src/office/model.js';
import { blockKey } from '../../src/office/arrange.js';
import { demoSnapshot } from '../../src/demo/demo.js';
import { planHelpers } from '../../src/office/helpers.js';
import { makeT } from '../../src/shared/i18n.js';

// ── No DOM here: canvases that remember what was drawn on them ──

const hash = (s) => createHash('sha1').update(s).digest('hex').slice(0, 16);
class FakeImageData {
  constructor(data, width, height) {
    Object.assign(this, { data, width, height });
  }
}
class FakeCanvas {
  constructor(width = 0, height = 0) {
    Object.assign(this, { width, height, style: {}, ops: [], pixels: null, memo: null });
  }
  getContext() {
    if (!this.ctx) this.ctx = recorder(this);
    return this.ctx;
  }
  /** What is on it (for a drawImage of it), as a short hash. */
  sig() {
    if (!this.memo || this.memo.n !== this.ops.length) this.memo = { n: this.ops.length, sig: hash(`${this.width}x${this.height}|${this.ops.join('\n')}`) };
    return this.memo.sig;
  }
}
const arg = (v) => (v instanceof FakeCanvas ? `canvas:${v.sig()}` : v instanceof FakeImageData ? `img:${hash(Buffer.from(v.data))}` : JSON.stringify(v));
/** A picture drawn whole, from its first pixel on, is noted the short way. */
function short([from, sx, sy, sw, sh, x, y, w, h, ...more]) {
  const whole = h !== undefined && !more.length && !sx && !sy && sw === from.width && sh === from.height;
  return !whole ? null : w === sw && h === sh ? [from, x, y] : [from, x, y, w, h];
}
/** A 2D context that logs every call and property set (text is 6 px a character). */
function recorder(canvas) {
  return new Proxy({}, {
    get(t, k) {
      if (k === 'canvas') return canvas;
      if (k === 'measureText') return (s) => ({ width: String(s).length * 6 });
      if (k in t) return t[k];
      return (...a) => {
        if (k === 'putImageData') canvas.pixels = new Uint8ClampedArray(a[0].data);
        const said = (k === 'drawImage' && short(a)) || a;
        canvas.ops.push(`${String(k)}(${said.map(arg).join(',')})`);
      };
    },
    set(t, k, v) {
      t[k] = v;
      canvas.ops.push(`${String(k)}=${arg(v)}`);
      return true;
    },
  });
}
globalThis.OffscreenCanvas = FakeCanvas;
globalThis.ImageData = FakeImageData;

// ── Test pictures ──

const light = THEMES.light;
const dark = THEMES.dark;
const HEAD = { down: '#e8b48a', up: '#4a3426', left: '#dba27a' };
const LEGS = '#2f3442';
const MARK = '#00ff00'; // one pixel on the figure's left, to see mirroring
const OWN_INK = '#141414'; // a picture's own outline
const tone = (s) => '#' + [40 + s * 7, 200 - s * 5, 90 + s * 3].map((v) => v.toString(16).padStart(2, '0')).join('');

/** A standing figure, fill only, feet on row 33 like the office's people: head on rows 2–13. */
function figure(facing, body = '#3f6fd1', dx = 0, dy = 0) {
  const b = new PixelBuffer(CHAR_W, CHAR_H);
  b.rect(7, 2, 10, 12, HEAD[facing]);
  b.rect(6, 14, 12, 12, body);
  b.rect(8, 26, 3, 8, LEGS);
  b.rect(13, 26, 3, 8, LEGS);
  b.px(6, 18, MARK);
  return dx || dy ? shifted(b, dx, dy) : b;
}
const copy = (buf) => {
  const b = new PixelBuffer(buf.w, buf.h);
  b.data.set(buf.data);
  return b;
};
const withOwnOutline = (buf) => copy(buf).outline(OWN_INK);
/** A three-view look (front, back, facing left), each picture moved by (dx, dy). */
function three({ outlined = false, dx = 0, dy = 0 } = {}) {
  const frames = new Array(SLOT_COUNT).fill(null);
  for (const facing of ['down', 'up', 'left']) {
    const f = figure(facing, '#3f6fd1', dx, dy);
    frames[STAND[facing]] = outlined ? withOwnOutline(f) : f;
  }
  return { frames, outlined };
}
/** All 28 pictures, each with its own body colour, placed as looks/custom.js places them. */
function full({ outlined = false } = {}) {
  const frames = SLOTS.map((s, i) => {
    const f = figure(s.facing, tone(i), 0, s.dy);
    return outlined ? withOwnOutline(f) : f;
  });
  return { frames, outlined };
}

const hexAt = (d, i) => '#' + [d[i], d[i + 1], d[i + 2]].map((v) => v.toString(16).padStart(2, '0')).join('');
const colours = (data) => {
  const out = new Set();
  for (let i = 0; i < data.length; i += 4) if (data[i + 3]) out.add(hexAt(data, i));
  return out;
};
const same = (a, b) => Buffer.compare(Buffer.from(a), Buffer.from(b)) === 0;

/** Every pose the office shows someone in (renderer.poseOf), with each facing and frame. */
const POSES = [];
for (const f of [0, 1, 2, 3]) {
  for (const facing of ['down', 'up', 'left', 'right']) POSES.push(['walk', facing, f]);
  POSES.push(['sitFront', 'down', f], ['sitBack', 'up', f], ['sitSofaTalk', 'down', f], ['reach', 'up', f]);
  for (const side of ['left', 'right']) POSES.push(['chat', side, f], ['kneel', side, f]);
}
for (const side of ['left', 'right']) POSES.push(['sitSide', side, 0]);
for (const facing of ['down', 'up', 'left', 'right']) POSES.push(['stand', facing, 0]);
POSES.push(['sitSofa', 'down', 0], ['sitSofaDoze', 'down', 0], ['nap', 'down', 0]);

/** A buddy as the model makes them: the look they wear is their own. */
const buddy = (id, extra = {}) => ({ id: `companion:${id}`, kind: 'companion', status: 'idle', seed: 1234, open: { kind: 'companion', companionId: id }, lookKey: id, ...extra });
function renderer(theme = light, looks = null) {
  const r = new Renderer(new FakeCanvas());
  r.setTheme(theme);
  if (looks) r.setCustomLooks(looks);
  return r;
}

// ── Which picture, made how ──

test('a buddy with a custom look is drawn with the picture for each pose; other buddies stay code-drawn', () => {
  const look = full();
  const r = renderer(light, new Map([['bud-1', { rev: '1', frames: look.frames, outlined: false }]]));
  const plain = renderer(light);
  const me = buddy('bud-1');
  const other = buddy('bud-2');
  for (const [pose, facing, frame] of POSES) {
    const slot = slotOf(pose, facing === 'right' ? 'left' : facing, frame);
    const got = r.charSprite(me, pose, facing, frame, false).on.pixels;
    const want = paintCustomLook(look, slot, { mirror: facing === 'right', theme: light });
    assert.ok(same(got, want.data), `${pose} ${facing} ${frame}`);
    assert.ok(colours(got).has(tone(slot)), `${pose} ${facing} ${frame}: picture ${slot}`);
    assert.ok(same(r.charSprite(other, pose, facing, frame, false).on.pixels, plain.charSprite(other, pose, facing, frame, false).on.pixels), `${pose} ${facing} ${frame}: another buddy`);
  }
  // Only whoever wears the look's key: a task the buddy sent is code-drawn, and so is a buddy without a key.
  const task = { id: 'task:x', kind: 'task', status: 'idle', seed: 99, open: { kind: 'session', sessionId: 'bud-1', companionId: 'bud-1' }, delegatedById: 'bud-1', lookKey: 'area:p:x1' };
  const keyless = buddy('bud-1', { lookKey: undefined });
  for (const e of [task, keyless]) assert.ok(same(r.charSprite(e, 'stand', 'down', 0, false).on.pixels, plain.charSprite(e, 'stand', 'down', 0, false).on.pixels), e.id);
});

test('a three-view: the other poses are made from its standing pictures (custom.js) and outlined like the office people', () => {
  for (const theme of [light, dark]) {
    const look = three();
    for (let slot = 0; slot < SLOT_COUNT; slot++) {
      const want = copy(frameFor(look.frames, slot)).outline(theme.outline);
      assert.ok(same(paintCustomLook(look, slot, { theme }).data, want.data), `${theme.name} slot ${slot}`);
    }
  }
  const look = three();
  const top = (slot) => paintCustomLook(look, slot, { theme: light }).bounds().y;
  assert.equal(top(1), top(0) - 1, 'a walking hop is a row up');
  assert.equal(top(4), top(0) + 1, 'seated at a desk: a row lower');
  assert.ok(!colours(paintCustomLook(look, 4, { theme: light }).data).has(LEGS), 'seated: the legs are behind the desk');
});

test('facing right is the mirror of facing left', () => {
  const r = renderer(light, new Map([['bud-1', { rev: '1', ...three() }]]));
  const me = buddy('bud-1');
  for (const [pose, frame] of [['walk', 0], ['walk', 1], ['chat', 2], ['kneel', 0], ['sitSide', 0], ['stand', 0]]) {
    for (const xmas of [false, true]) {
      const left = r.charSprite(me, pose, 'left', frame, xmas).on.pixels;
      const right = r.charSprite(me, pose, 'right', frame, xmas).on.pixels;
      const flipped = new PixelBuffer(CHAR_W, CHAR_H);
      flipped.data.set(left);
      assert.ok(same(right, flipped.flipX().data), `${pose} ${frame} hat ${xmas}`);
    }
  }
  const right = r.charSprite(me, 'stand', 'right', 0, false).on.pixels;
  const at = (x, y) => hexAt(right, (y * CHAR_W + x) * 4);
  assert.equal(at(CHAR_W - 1 - 6, 18), MARK);
});

test('offline: every colour greyed as greyHex greys a look; the office outline grey as for code-drawn people, a kept outline greyed with the rest', () => {
  for (const theme of [light, dark]) {
    const r = renderer(theme, new Map([['a', { rev: '1', ...three() }], ['b', { rev: '1', ...three({ outlined: true }) }]]));
    for (const [id, outlined] of [['a', false], ['b', true]]) {
      const look = outlined ? three({ outlined: true }) : three();
      const fill = look.frames[STAND.down];
      const got = r.charSprite(buddy(id, { status: 'offline' }), 'stand', 'down', 0, false).on.pixels;
      const ink = mixHex(theme.outline, '#888888', 0.4);
      for (let i = 0; i < got.length; i += 4) {
        if (fill.data[i + 3]) assert.equal(hexAt(got, i), greyHex(hexAt(fill.data, i), theme), `${theme.name} ${id}: pixel ${i / 4}`);
        else if (got[i + 3]) {
          assert.ok(!outlined, `${theme.name}: nothing added round a picture with its own outline`);
          assert.equal(hexAt(got, i), ink);
        }
      }
      // Online it keeps its colours.
      assert.ok(colours(r.charSprite(buddy(id), 'stand', 'down', 0, false).on.pixels).has(HEAD.down));
    }
  }
});

test('a picture with its own outline gets none added (in any pose); one without gets the office outline', () => {
  const own = three({ outlined: true });
  const fill = three();
  for (let slot = 0; slot < SLOT_COUNT; slot++) {
    assert.ok(same(paintCustomLook(own, slot, { theme: dark }).data, frameFor(own.frames, slot).data), `slot ${slot}`);
    const plain = paintCustomLook(fill, slot, { theme: dark });
    assert.ok(colours(plain.data).has(dark.outline), `slot ${slot}: outlined by the office`);
  }
});

// ── The December hat ──

const HAT = new Set(['#a3242c', '#c4434b', '#771a20', '#fbf8f2', '#e2dbcf', '#ffffff']);
const GREY_HAT = new Set(['#9a9894', '#b0aea9', '#85837f', '#d6d4cf', '#c4c2bd', '#ffffff']);
const BRIM = new Set(['#fbf8f2', '#e2dbcf', '#d6d4cf', '#c4c2bd', '#ffffff']);

/** Where the hat is in a sprite: its pixels, the brim's top row and columns. */
function hatIn(buf, grey) {
  const set = grey ? GREY_HAT : HAT;
  const pixels = [];
  const brimRows = new Map();
  for (let y = 0; y < CHAR_H; y++) for (let x = 0; x < CHAR_W; x++) {
    const i = (y * CHAR_W + x) * 4;
    if (!buf.data[i + 3] || !set.has(hexAt(buf.data, i))) continue;
    pixels.push([x, y]);
    if (BRIM.has(hexAt(buf.data, i))) brimRows.set(y, [...(brimRows.get(y) || []), x]);
  }
  const brim = [...brimRows].filter(([, xs]) => xs.length >= 10).sort((p, q) => p[0] - q[0]);
  return { pixels, top: Math.min(...pixels.map((p) => p[1])), brim: brim[0] ? brim[0][0] : -1, brimXs: brim[0] ? brim[0][1] : [] };
}

test('the December hat sits on the custom head and stays in the frame with its outline, in every pose', () => {
  const looks = {
    'three-view': three(),
    'with its own outline': three({ outlined: true }),
    'full set': full(),
    'full set, own outline': full({ outlined: true }),
    'head at the very top': three({ dy: -2 }),
    'short figure': three({ dy: 8 }),
    'off to the right': three({ dx: 5 }),
    'off to the left': three({ dx: -5 }),
  };
  for (const [name, look] of Object.entries(looks)) {
    const hatTop = {};
    for (let slot = 0; slot < SLOT_COUNT; slot++) {
      for (const grey of [false, true]) for (const mirror of [false, true]) {
        const where = `${name}, slot ${slot}${grey ? ', offline' : ''}${mirror ? ', mirrored' : ''}`;
        const b = paintCustomLook(look, slot, { hat: true, grey, mirror, theme: light });
        const hat = hatIn(b, grey);
        assert.ok(hat.pixels.length > 40, `${where}: a hat`);
        for (const [x, y] of hat.pixels) assert.ok(x >= 1 && x <= CHAR_W - 2 && y >= 1 && y <= CHAR_H - 2, `${where}: hat pixel ${x},${y} leaves room for its outline`);
        // Above the brim there is only the hat and its outline: no hair over the crown.
        const ink = grey ? (look.outlined ? greyHex(light.outline, light) : mixHex(light.outline, '#888888', 0.4)) : light.outline;
        const hatSet = grey ? GREY_HAT : HAT;
        for (let y = 0; y < hat.brim; y++) for (let x = 0; x < CHAR_W; x++) {
          const i = (y * CHAR_W + x) * 4;
          if (b.data[i + 3]) assert.ok(hatSet.has(hexAt(b.data, i)) || hexAt(b.data, i) === ink, `${where}: ${x},${y} above the brim is ${hexAt(b.data, i)}`);
        }
        // Not floating: the head goes on under the brim.
        const head = grey ? greyHex(HEAD[SLOTS[slot].facing], light) : HEAD[SLOTS[slot].facing];
        const under = hat.brimXs.filter((x) => hexAt(b.data, ((hat.brim + 2) * CHAR_W + x) * 4) === head).length;
        assert.ok(under >= 4, `${where}: head under the brim (${under})`);
        // The hat has an outline (the office's), also on a picture that kept its own.
        const [tx, ty] = hat.pixels.find(([, y]) => y === hat.top);
        assert.equal(hexAt(b.data, ((ty - 1) * CHAR_W + tx) * 4), ink, `${where}: outline over the hat`);
        if (!grey && !mirror) hatTop[slot] = hat.top;
      }
    }
    // The hat moves with the head as on the code-drawn people: up a row on a hop, lower seated.
    for (let slot = 0; slot < SLOT_COUNT; slot++) {
      assert.equal(hatTop[slot] - hatTop[STAND[SLOTS[slot].facing]], headDrop(look.frames, slot), `${name}: slot ${slot} hat follows the head`);
    }
  }
});

test('a picture with its own outline keeps it under the hat: nothing changes below the brim', () => {
  const look = three({ outlined: true });
  for (const slot of [0, 13, 20, 4, 16]) {
    const plain = paintCustomLook(look, slot, { theme: light });
    const hatted = paintCustomLook(look, slot, { hat: true, theme: light });
    const below = hatIn(hatted, false).brim + 3; // the brim, its outline and a row of slack
    for (let i = below * CHAR_W * 4; i < plain.data.length; i++) assert.equal(hatted.data[i], plain.data[i], `slot ${slot}`);
  }
});

// ── Keeping up with the owner's pictures ──

test('a new picture (another rev) shows at once; an empty or missing map means everyone is code-drawn', () => {
  const plain = renderer(light);
  const me = buddy('bud-1');
  const codeDrawn = plain.charSprite(me, 'walk', 'down', 1, true).on.pixels;
  const a = full();
  const b = three({ dx: 2 });
  const r = renderer(light);
  const sprite = () => r.charSprite(me, 'walk', 'down', 1, true).on.pixels;
  assert.ok(same(sprite(), codeDrawn));
  r.setCustomLooks(new Map([['bud-1', { rev: 'a', frames: a.frames, outlined: false }]]));
  assert.ok(same(sprite(), paintCustomLook(a, 1, { hat: true, theme: light }).data));
  r.setCustomLooks(new Map([['bud-1', { rev: 'b', frames: b.frames, outlined: false }]]));
  assert.ok(same(sprite(), paintCustomLook(b, 1, { hat: true, theme: light }).data), 'the new picture, not the cached one');
  r.setCustomLooks(new Map([['bud-1', { rev: 'b', frames: b.frames, outlined: true }]]));
  assert.ok(same(sprite(), paintCustomLook({ ...b, outlined: true }, 1, { hat: true, theme: light }).data), 'outlined or not is part of the look');
  for (const none of [new Map(), undefined, null]) {
    r.setCustomLooks(none);
    assert.ok(same(sprite(), codeDrawn), String(none));
  }
  // A look whose frames are not 28 pictures of 24×36 is left out.
  const bad = [a.frames.slice(0, 27), a.frames.map((f, i) => (i === 3 ? new PixelBuffer(20, 36) : f)), new Array(SLOT_COUNT).fill(null), 'frames'];
  for (const frames of bad) {
    r.setCustomLooks(new Map([['bud-1', { rev: 'x', frames, outlined: false }]]));
    assert.ok(same(sprite(), codeDrawn));
  }
  // Frames as plain { w, h, data } (say, read back from storage) are fine too.
  r.setCustomLooks(new Map([['bud-1', { rev: 'p', frames: a.frames.map((f) => f && { w: f.w, h: f.h, data: new Uint8ClampedArray(f.data) }), outlined: false }]]));
  assert.ok(same(sprite(), paintCustomLook(a, 1, { hat: true, theme: light }).data));
});

test('a look without a picture for a pose falls back to the code-drawn person for it', () => {
  const frames = new Array(SLOT_COUNT).fill(null);
  frames[STAND.down] = figure('down'); // a front view only
  const r = renderer(light, new Map([['bud-1', { rev: '1', frames, outlined: false }]]));
  const plain = renderer(light);
  const me = buddy('bud-1');
  assert.ok(colours(r.charSprite(me, 'sitFront', 'down', 2, false).on.pixels).has(HEAD.down));
  for (const [pose, facing] of [['walk', 'up'], ['sitBack', 'up'], ['chat', 'left'], ['kneel', 'right']]) {
    assert.ok(same(r.charSprite(me, pose, facing, 0, false).on.pixels, plain.charSprite(me, pose, facing, 0, false).on.pixels), `${pose} ${facing}`);
  }
});

// ── The buddy card's portrait ──

/** Where drawPortrait cropped the standing front sprite: [x, y] of its 20×20 art px. */
function portraitCrop(r, entity) {
  const c = new FakeCanvas(80, 80);
  r.drawPortrait(c, entity);
  const op = c.ops.find((o) => o.startsWith('drawImage('));
  const args = op.slice('drawImage('.length, -1).split(',');
  assert.deepEqual(args.slice(3, 9).map(Number), [20, 20, 0, 0, 40, 40]);
  assert.equal(args[0], `canvas:${r.charSprite(entity, 'stand', 'down', 0, false).on.sig()}`, 'the standing front sprite');
  return args.slice(1, 3).map(Number);
}

test('the portrait: the code-drawn bust as before; a custom look cropped round its own head', () => {
  const r = renderer(light, new Map([
    ['tall', { rev: '1', ...three() }],
    ['low', { rev: '1', ...three({ dy: 8 }) }],
    ['right', { rev: '1', ...three({ dx: 2 }) }],
    ['far', { rev: '1', ...three({ dx: 6 }) }],
    ['own', { rev: '1', ...three({ outlined: true }) }],
    ['area:p:low', { rev: '1', ...three({ dy: 8 }) }],
  ]));
  assert.deepEqual(portraitCrop(r, buddy('nobody')), [2, 2]);
  assert.deepEqual(portraitCrop(r, { id: 'task:t', kind: 'task', status: 'idle', seed: 5, open: { kind: 'task', taskId: 't' } }), [2, 2]);
  // Someone wearing an area's look (with no Cindy picture: only buddies have one) the same way.
  for (const kind of ['task', 'session', 'worker']) assert.deepEqual(portraitCrop(r, { id: `${kind}:t`, kind, status: 'running', seed: 5, lookKey: 'area:p:low' }), [2, 6], kind);
  // Head on rows 2–13, columns 7–16: as much room over it as the frame has, centred.
  assert.deepEqual(portraitCrop(r, buddy('tall')), [2, 0]);
  assert.deepEqual(portraitCrop(r, buddy('own')), [2, 0], 'a kept outline is not the head');
  assert.deepEqual(portraitCrop(r, buddy('low')), [2, 6], 'a lower head: the crop follows it');
  assert.deepEqual(portraitCrop(r, buddy('right')), [4, 0]);
  assert.deepEqual(portraitCrop(r, buddy('far')), [4, 0], 'never outside the sprite');
});

// ── In the office ──

const NOW = Date.parse('2026-12-10T15:00:00+08:00');

/** The demo office, a few seconds in. `earned: false`: without the snapshot's stats, so no desk shows anything earned. */
function office(style, ticks = 40, { earned = true } = {}) {
  const snap = demoSnapshot(0, NOW);
  if (!earned) delete snap.stats;
  const model = buildModel(snap, { now: NOW });
  const layout = buildLayout(model.teams, 60, new Map(), { entities: model.entities, style });
  const helpers = planHelpers(model.entities, layout.desks);
  const folded = new Set([...helpers.folded.values()].flat().map((w) => w.id));
  const present = new Map([...model.entities].filter(([id, e]) => !e.quiet && !folded.has(id)));
  const off = new Office(layout, { now: NOW, seed: 7 });
  off.sync(present, NOW);
  let now = NOW;
  for (let i = 0; i < ticks; i++) off.tick((now += TICK_MS));
  return { model, layout, office: off, helpers, now };
}

function stateOf(o, { xmas = false, hoverId = null, selectedId = null, bubbles = new Map() } = {}) {
  return { reduced: false, office: o.office, model: o.model, tick: 40, now: o.now, bubbles, hoverId, selectedId, xmas, t: makeT('zh-CN'), lang: 'zh', arrange: { on: false, sel: null, drag: null, drop: null }, helpers: o.helpers };
}

/** A renderer of `mod` (this code or the base's) that has drawn the state once; returns its canvas. */
function drawWith(mod, o, theme, state, looks) {
  const canvas = new FakeCanvas();
  const r = new mod.Renderer(canvas);
  r.setTheme(theme);
  r.setLayout(o.layout);
  r.resize(o.layout, 1, 2);
  if (looks) r.setCustomLooks(looks);
  r.draw(state);
  return { canvas, r };
}

/** Drawn with nobody's area lit by the pointer (what lights one: test/office/hoverarea.test.js). */
function unlit(fn) {
  const area = Renderer.prototype.hoverArea;
  Renderer.prototype.hoverArea = () => null;
  try {
    return fn();
  } finally {
    Renderer.prototype.hoverArea = area;
  }
}

/** The office clock stands still (the window's sky follows it). */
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

/** Whether a marker is clear of the head it belongs to: `air` px above it, or beside it at the buddies' desks of the new layout. */
const clears = (r, a, xmas, air) => (r.atBench(a) ? a.iconRect.x >= a.screenX + (xmas ? 11 : 10) && a.iconRect.y >= a.headY : a.iconRect.y + a.iconRect.h <= a.headY - air);

test('markers, tags and the hit box go over a custom head (taller than the code-drawn people)', () => {
  for (const style of ['future', 'classic', 'rooms']) {
    const o = office(style);
    const id = 'companion:demo-buddy-apricot';
    const a = o.office.actors.get(id);
    const looks = new Map([['demo-buddy-apricot', { rev: '1', ...three() }]]);
    for (const xmas of [false, true]) {
      const { r } = atFixedTime(() => drawWith({ Renderer }, o, light, stateOf(o, { xmas }), looks));
      const sy = a.screenY - 5;
      // Head fill from row 2, its outline on row 1, the marker above it; in December the hat and the marker are where the code-drawn people's are.
      assert.equal(a.headY - sy, xmas ? 5 : 1, `${style} xmas ${xmas}`);
      const hit = r.hits.find((h) => h.id === id);
      assert.equal(hit.y, sy + (xmas ? 3 : 1), 'from the top of the head (under a hat: as for everyone)');
      assert.equal(hit.y + hit.h, sy + CHAR_H - 2, 'the bottom of the hit box stays');
      if (a.iconRect && !(a.target && a.target.facing === 'up')) assert.ok(clears(r, a, xmas, xmas ? 4 : 1), `${style}: the marker clears the head`);
      // Someone code-drawn keeps theirs.
      const other = o.office.actors.get('companion:demo-buddy-xiaoman');
      assert.equal(other.headY, other.screenY);
    }
  }
});

// ── Areas ──

/** The demo's people, each with the look key the model gives them, and the look key of an area. */
function demoModel(change = (snap) => snap) {
  const model = buildModel(change(demoSnapshot(0, NOW)), { now: NOW });
  const areaKey = (teamId) => AREA_LOOK + blockKey(model.teams.find((t) => t.id === teamId));
  return { model, areaKey, get: (id) => model.entities.get(id) };
}

/** Whether someone is drawn with a look in every pose, December or not. */
function wears(r, e, look) {
  return POSES.every(([pose, facing, frame]) => [false, true].every((xmas) => {
    const want = paintCustomLook(look, slotOf(pose, facing === 'right' ? 'left' : facing, frame), { mirror: facing === 'right', grey: e.status === 'offline', hat: xmas, theme: light });
    return same(r.charSprite(e, pose, facing, frame, xmas).on.pixels, want.data);
  }));
}

/** Whether someone is drawn in every pose as a renderer without custom looks draws them. */
function drawnAsBefore(r, e) {
  const plain = renderer(light);
  return POSES.every(([pose, facing, frame]) => same(r.charSprite(e, pose, facing, frame, false).on.pixels, plain.charSprite(e, pose, facing, frame, false).on.pixels));
}

test('an area look is worn by everyone sitting in the area, of every kind and in every pose; everyone else as before', () => {
  const { model, areaKey } = demoModel();
  // A project (its tasks, and the specialists helping one of them, who wear the look and not their coat), the standalone conversations and another computer's.
  const byArea = new Map([
    ['project:/Users/demo/Code/office-buddies', { rev: '1', ...full() }],
    ['standalone', { rev: '1', ...three() }],
    ['remote:demo-dev2', { rev: '1', ...three({ outlined: true }) }],
  ]);
  const r = renderer(light, new Map([...byArea].map(([teamId, look]) => [areaKey(teamId), look])));
  const seen = new Set();
  for (const e of model.entities.values()) {
    const look = e.kind !== 'companion' && byArea.get(e.lookTeam || e.teamId);
    if (look) seen.add(`${e.kind} in ${e.teamId.split(':')[0]}`);
    assert.ok(look ? wears(r, e, look) : drawnAsBefore(r, e), `${e.id}: ${look ? 'the look' : 'as before'}`);
  }
  for (const k of ['task in project', 'worker in project', 'session in standalone', 'session in remote']) assert.ok(seen.has(k), `${k}: ${[...seen]}`);
});

test("a buddy's look stays on the buddy; the look of the buddy's area goes on their helpers, the tasks of their own workspace and the conversations they started, though those sit at the shared desks", () => {
  const { areaKey, get } = demoModel((snap) => ({ ...snap, projects: { ...snap.projects, items: [...snap.projects.items, { path: '/bots/demo-buddy-apricot/workspace', name: 'workspace', tasks: [{ id: 'test-room', title: '给书架排序', status: 'running', lastActivityAt: NOW }] }] } }));
  const me = get('companion:demo-buddy-apricot');
  const own = get('task:test-room');
  const helper = get('session:demo-w4'); // a specialist helping the buddy, on a stool by them
  const sent = get('session:demo-s3'); // a conversation the buddy started
  assert.deepEqual([own.teamId === me.teamId, helper.kind, helper.parentId === me.id, sent.delegatedById, sent.teamId], [true, 'worker', true, 'demo-buddy-apricot', 'standalone']);
  const mine = { rev: '1', ...full() };
  const area = { rev: '1', ...three({ dx: 2 }) };
  const areaOfMine = areaKey(me.teamId); // 'area:c:…'
  let r = renderer(light, new Map([[me.lookKey, mine]]));
  assert.ok(wears(r, me, mine));
  for (const e of [own, helper, sent]) assert.ok(drawnAsBefore(r, e), `${e.id}: not the buddy's own look`);
  r = renderer(light, new Map([[areaOfMine, area]]));
  assert.ok(drawnAsBefore(r, me), "the buddy's area's look is not the buddy's");
  for (const e of [own, helper, sent]) assert.ok(wears(r, e, area), e.id);
  const shared = { rev: '1', ...three({ dy: 3 }) };
  r = renderer(light, new Map([[me.lookKey, mine], [areaOfMine, area], [areaKey('standalone'), shared]]));
  assert.ok(wears(r, me, mine));
  for (const e of [own, helper, sent]) assert.ok(wears(r, e, area), `${e.id}: not the look of the shared desks`);
  assert.ok(wears(r, get('session:demo-s1'), shared));
});

test("a task a buddy sent into a project wears the project's look, not the buddy's, and so do the specialists helping it", () => {
  // One more specialist, helping the task the demo's buddy sent into a project.
  const { areaKey, get } = demoModel((snap) => ({ ...snap, sessions: { ...snap.sessions, items: [...snap.sessions.items, { id: 'test-w9', role: 'worker', parentId: 'demo-t11', title: '对比色板', phase: 'running', lastActivityAt: NOW - 3000 }] } }));
  const task = get('task:demo-t11');
  const helper = get('session:test-w9');
  const sender = get(`companion:${task.delegatedById}`);
  assert.ok(sender && task.teamId.startsWith('project:'));
  assert.equal(helper.parentId, task.id);
  const buddyLooks = [[sender.lookKey, { rev: '1', ...full() }], [areaKey(sender.teamId), { rev: '1', ...three({ dx: -2 }) }]];
  const project = { rev: '1', ...three({ dy: 3 }) };
  let r = renderer(light, new Map(buddyLooks));
  for (const e of [task, helper]) assert.ok(drawnAsBefore(r, e), `${e.id}: none of the buddy's looks`);
  r = renderer(light, new Map([...buddyLooks, [areaKey(task.teamId), project]]));
  for (const e of [task, helper]) assert.ok(wears(r, e, project), e.id);
  assert.ok(wears(r, sender, buddyLooks[0][1]), 'the buddy keeps their own');
});

test('an area look: a new picture (another rev) shows at once, each area its own, and without it the office people are back', () => {
  const { areaKey, get } = demoModel();
  const helper = get('session:demo-w1'); // a specialist on a stool
  const chat = get('session:demo-s1'); // a standalone conversation
  const a = full();
  const b = three({ dx: 2 });
  const want = (look) => paintCustomLook(look, slotOf('sitSide', 'left', 0), { mirror: true, hat: true, theme: light }).data;
  const r = renderer(light);
  const sprite = (e = helper) => r.charSprite(e, 'sitSide', 'right', 0, true).on.pixels;
  const codeDrawn = renderer(light).charSprite(helper, 'sitSide', 'right', 0, true).on.pixels;
  assert.ok(same(sprite(), codeDrawn));
  r.setCustomLooks(new Map([[helper.lookKey, { rev: 'a', ...a }]]));
  assert.ok(same(sprite(), want(a)));
  r.setCustomLooks(new Map([[helper.lookKey, { rev: 'b', ...b }]]));
  assert.ok(same(sprite(), want(b)), 'the new picture, not the cached one');
  // Two areas whose looks have the same rev: the look's key is in the sprite keys too.
  r.setCustomLooks(new Map([[helper.lookKey, { rev: 'c', ...a }], [areaKey('standalone'), { rev: 'c', ...b }]]));
  assert.ok(same(sprite(), want(a)));
  assert.ok(same(sprite(chat), want(b)));
  // A look for another area only: this specialist is the office's own again.
  r.setCustomLooks(new Map([[areaKey('standalone'), { rev: 'c', ...b }]]));
  assert.ok(same(sprite(), codeDrawn));
  r.setCustomLooks(new Map());
  assert.ok(same(sprite(), codeDrawn));
});

test('markers, tags, the hit box and the portrait go over a custom head on everyone wearing an area look', () => {
  for (const style of ['future', 'classic', 'rooms']) {
    const o = office(style);
    // Every area has a look (a buddy's own conversations' too); the buddies have none.
    const looks = new Map(o.model.teams.map((t) => [AREA_LOOK + blockKey(t), { rev: '1', ...three() }]));
    const seen = new Set();
    for (const xmas of [false, true]) {
      const st = stateOf(o, { xmas });
      const { r } = atFixedTime(() => drawWith({ Renderer }, o, light, st, looks));
      for (const a of o.office.actors.values()) {
        const hit = r.hits.find((h) => h.id === a.id);
        if (!hit) continue; // not drawn (a helper without a stool)
        const sy = a.screenY - 5;
        if (a.entity.kind === 'companion') {
          assert.equal(a.headY, a.screenY, `${a.id}: code-drawn`);
          continue;
        }
        const where = `${style} ${a.id} (${a.mode}${a.target ? ' at a ' + a.target.kind : ''}) xmas ${xmas}`;
        // The head as on a buddy wearing their own, and the hit box from it. On a stool the legs are folded and the head comes down with them.
        const fold = r.poseOf(a, st.reduced ? 0 : st.tick).pose === 'sitSide' ? STOOL_FOLD : 0;
        assert.equal(a.headY - sy, (xmas ? 5 : 1) + fold, where);
        assert.equal(hit.y, sy + Math.min(3, (xmas ? 5 : 1) + fold), where); // the hit box reaches up to row 3 at most
        assert.equal(hit.y + hit.h, sy + CHAR_H - 2, where);
        const deskUp = a.target && a.target.kind === 'desk' && a.target.facing === 'up'; // marker over the monitor
        if (a.iconRect && !deskUp) assert.ok(clears(r, a, xmas, xmas ? 3 : 0), `${where}: the marker clears the head`);
        seen.add(a.mode === 'sitting' ? `${a.entity.kind} at a ${a.target.kind}` : a.entity.kind);
      }
      if (!xmas) for (const id of ['task:demo-t1', 'session:demo-s1', 'session:demo-dev2::s5', 'session:demo-w1']) assert.deepEqual(portraitCrop(r, o.model.entities.get(id)), [2, 0], `${style} ${id}: the portrait`);
    }
    for (const k of ['task at a desk', 'session at a desk', 'worker at a stool', 'task']) assert.ok(seen.has(k), `${style} ${k}: ${[...seen]}`);
  }
});

// ── Everyone else as in 2450c41, from before custom looks were drawn ──

const ROOT = path.resolve(import.meta.dirname, '..', '..');
let base = null;
let baseWhy = '';
const baseDir = fs.mkdtempSync(path.join(os.tmpdir(), 'office-base-'));
// The glasses were redrawn since: the base gets today's.
function withTodaysGlasses(file) {
  const now = fs.readFileSync(path.join(ROOT, 'src', 'office', 'sprites.js'), 'utf8');
  const glasses = now.slice(now.indexOf('// <glasses>'), now.indexOf('// </glasses>') + '// </glasses>'.length);
  let text = fs.readFileSync(file, 'utf8');
  const swap = (from, to) => {
    if (!text.includes(from)) throw new Error(`base sprites.js: not found: ${from.slice(0, 60)}`);
    text = text.replace(from, to);
  };
  swap("const FRAME = '#3a3f58';\n", '');
  swap(`    case 'glasses':
      for (const x0 of [8, 12]) {
        b.rect(x0, 11 + dy, 4, 1, FRAME);
        b.rect(x0, 14 + dy, 4, 1, FRAME);
        b.rect(x0, 12 + dy, 1, 2, FRAME);
        b.rect(x0 + 3, 12 + dy, 1, 2, FRAME);
      }
      break;`, `    case 'glasses':
      glassesFront(b, dy);
      break;`);
  swap(`    if (look.accessory === 'glasses') {
      b.rect(7, 11 + dy, 4, 1, FRAME);
      b.rect(7, 14 + dy, 4, 1, FRAME);
      b.rect(10, 12 + dy, 1, 2, FRAME);
      b.rect(11, 12 + dy, 2, 1, FRAME);
    }`, "    if (look.accessory === 'glasses') glassesSide(b, dy);");
  swap('function accessoryFront(', `${glasses}\n\nfunction accessoryFront(`);
  fs.writeFileSync(file, text);
}
// The base put a trophy on some desks at random, today one is earned: books in its place.
function withTodaysDeskThings(file) {
  const from = "const kinds = ['mug', 'pens', 'plant', 'frame', 'globe', 'succulent', 'trophy', 'mug'];";
  const text = fs.readFileSync(file, 'utf8');
  if (!text.includes(from)) throw new Error('base furniture.js: the things on a buddy desk not found');
  fs.writeFileSync(file, text.replace(from, from.replace("'trophy'", "'books'")));
}
// The "X派" tags hang on the foot of the chair now, under the markers over the heads behind (test/office/benches.test.js).
function withTodaysTags(file) {
  let text = fs.readFileSync(file, 'utf8');
  for (const [from, to] of [
    ['    this.drawLabels(state);\n    this.drawSentTags(state);\n', '    this.drawLabels(state);\n'],
    ['    this.drawPlaqueText();\n', '    this.drawPlaqueText();\n    this.drawSentTags(state);\n'],
    ['((d.seat.y + 1) * TILE + 3) * s)', '((d.seat.y + 1) * TILE - 6) * s)'],
  ]) {
    if (text.split(from).length !== 2) throw new Error(`base render.js: not found once: ${from}`);
    text = text.replace(from, to);
  }
  fs.writeFileSync(file, text);
}
try {
  execFileSync('sh', ['-c', 'git archive 2450c41 src | tar -x -C "$0"', baseDir], { cwd: ROOT, stdio: 'pipe' });
  withTodaysGlasses(path.join(baseDir, 'src', 'sprites.js'));
  withTodaysDeskThings(path.join(baseDir, 'src', 'furniture.js'));
  withTodaysTags(path.join(baseDir, 'src', 'render.js'));
  base = await import(pathToFileURL(path.join(baseDir, 'src', 'render.js')).href);
} catch (e) {
  baseWhy = `base commit not available (${String(e.message).split('\n')[0]})`;
} finally {
  fs.rmSync(baseDir, { recursive: true, force: true }); // its modules are loaded by now
}

test('code-drawn people: every sprite byte for byte as before custom looks', { skip: base ? false : baseWhy }, () => {
  const o = office('rooms', 0);
  // This renderer has custom looks as well: for a buddy who is not here, for areas where nobody sits, and for another computer's area, left out here.
  const remote = AREA_LOOK + blockKey(o.model.teams.find((t) => t.kind === 'remote'));
  const looks = new Map(['someone-else', 'area:p:0', 'area:c:0', 'area:r:0', remote].map((k) => [k, { rev: '1', ...full() }]));
  const entities = [...o.model.entities.values()].filter((e) => ['companion', 'task', 'worker', 'session'].includes(e.kind) && !looks.has(e.lookKey));
  entities.push(buddy('not-in-a-room', { seed: 4321 }));
  assert.ok(['worker', 'session', 'task'].every((k) => entities.some((e) => e.kind === k)) && entities.filter((e) => e.kind === 'companion').length >= 4);
  assert.ok(o.model.entities.has('session:demo-dev2::s5') && !entities.some((e) => e.id === 'session:demo-dev2::s5'));
  for (const theme of [light, dark]) {
    const old = new base.Renderer(new FakeCanvas());
    const now = new Renderer(new FakeCanvas());
    for (const r of [old, now]) {
      r.setTheme(theme);
      r.setLayout(o.layout);
    }
    now.setCustomLooks(looks);
    for (const e of entities) for (const status of [e.status, 'offline']) {
      const who = { ...e, status };
      for (const [pose, facing, frame] of POSES) for (const xmas of [false, true]) {
        const a = old.charSprite(who, pose, facing, frame, xmas).pixels; // a canvas of its own then
        const b = now.charSprite(who, pose, facing, frame, xmas).on.pixels;
        assert.ok(same(a, b), `${theme.name} ${e.id} ${status} ${pose} ${facing} ${frame} xmas ${xmas}`);
      }
    }
  }
});

test('the whole office draws exactly as before custom looks when nobody has one, the open plan of then and rooms', { skip: base ? false : baseWhy }, () => {
  for (const style of ['classic', 'rooms']) {
    // Nothing earned yet: test/office/desks.test.js.
    const o = office(style, 40, { earned: false });
    // Not there then: the cleaning robot and its dock (test/office/robot.test.js).
    o.layout.furniture = o.layout.furniture.filter((f) => f.type !== 'robotDock');
    o.office.robot.dock = null;
    // Nor a tag on what a group chat itself gave out (test/office/sentwork.test.js).
    o.model.entities.get('task:demo-t9').sentIn = null;
    // Nor one at the shared desks and in a team, of who a buddy sent there (test/office/model.test.js).
    for (const e of o.model.entities.values()) if (['standalone', 'orca'].includes(e.teamId)) e.delegatedById = null;
    const ids = [...o.office.actors.keys()];
    const seated = [...o.office.actors.values()].find((a) => a.mode === 'sitting');
    const bubbles = new Map([['companion:demo-buddy-xiaoman', { text: '调研结论写好了', until: o.now + 5000, kind: 'say' }]]);
    // What the page reads back after a frame: where people are, their hit boxes and markers.
    const geometry = (r) => JSON.stringify({ hits: r.hits, actors: [...o.office.actors.values()].map((a) => [a.id, a.screenX, a.screenY, a.spriteRect, a.iconRect]), tags: [...r.tagRects], bubbles: [...r.bubbleRects] });
    // Nor the mats of the areas with their names on them, in the stead of the chips above the desks (test/office/areanames.test.js).
    const nameless = (mod) => ({ Renderer: class extends mod.Renderer { areaMat() {} drawAreaNames() { this.areaNames = []; } drawLabels() { this.labelRects = []; } } });
    for (const theme of [light, dark]) for (const xmas of [false, true]) {
      const state = () => stateOf(o, { xmas, hoverId: ids[3], selectedId: seated && seated.id, bubbles });
      const old = atFixedTime(() => drawWith(nameless(base), o, theme, state()));
      const before = old.canvas.ops;
      const was = geometry(old.r);
      assert.ok(before.length > 500 && old.r.hits.length > 10, `the office was drawn: ${before.length}`);
      // No looks, or looks only for a buddy and areas that are not here.
      for (const looks of [null, new Map(), new Map(['nobody-here', 'area:p:0', 'area:c:0', 'area:r:0'].map((k) => [k, { rev: '1', ...three() }]))]) {
        const now = atFixedTime(() => unlit(() => drawWith(nameless({ Renderer }), o, theme, state(), looks)));
        const after = now.canvas.ops;
        assert.equal(after.length, before.length, `${style} ${theme.name} xmas ${xmas}`);
        const i = after.findIndex((op, k) => op !== before[k]);
        assert.equal(i, -1, `${style} ${theme.name} xmas ${xmas}: first difference at ${i}: ${before[i]} → ${after[i]}`);
        assert.equal(geometry(now.r), was, `${style} ${theme.name} xmas ${xmas}: positions and hit boxes`);
      }
    }
  }
});
