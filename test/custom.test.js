import test from 'node:test';
import assert from 'node:assert/strict';
import { paintCharacter, PixelBuffer, CHAR_W, CHAR_H, CHAR_FOOT_Y } from '../src/sprites.js';
import { lookFor, THEMES } from '../src/palette.js';
import { SLOTS, SLOT_COUNT, ROW_SIZES, STAND, THREE, slotOf, frameFor, convertPicture, templateSheet, KEY_COLOR, TEMPLATE_GAP, STOOL_FOLD } from '../src/custom.js';

const theme = THEMES.light;
const OUTLINE = theme.outline;
const looks = [lookFor(12345, 'companion', 1), lookFor(999, 'companion', 0), lookFor(4242, 'companion', 3), lookFor(77, 'companion', 5)];
const optsOf = (slot) => ({ theme, blink: true, gesture: slot.gesture, eyes: slot.eyes });
const fill = (look, s) => paintCharacter(look, SLOTS[s].pose, SLOTS[s].facing, SLOTS[s].frame, optsOf(SLOTS[s]));
const outlined = (look, s) => fill(look, s).outline(OUTLINE);
const same = (a, b) => a.w === b.w && a.h === b.h && Buffer.compare(Buffer.from(a.data), Buffer.from(b.data)) === 0;

/** Pixels inside the opaque box, as a string (so two frames placed differently can be compared). */
function cropKey(buf) {
  const b = buf.bounds();
  if (!b) return '';
  let s = `${b.w}x${b.h}:`;
  for (let y = b.y; y < b.y + b.h; y++) for (let x = b.x; x < b.x + b.w; x++) {
    const i = (y * buf.w + x) * 4;
    s += buf.data[i + 3] ? buf.data.slice(i, i + 3).join(',') + ';' : '.;';
  }
  return s;
}

/**
 * A picture as an image AI might send it: the given frames side by side (rows of frames), each art
 * pixel k×k, a gap between figures, on a background ('key' magenta, 'white', 'checker', 'alpha').
 */
function picture(rows, k, bg = 'key', gap = 6) {
  const cols = Math.max(...rows.map((r) => r.length));
  const cw = (CHAR_W + gap) * k;
  const ch = (CHAR_H + gap) * k;
  const m = 6; // margin round the picture
  const W = (cols - 1) * cw + CHAR_W * k + 2 * m * k;
  const H = (rows.length - 1) * ch + CHAR_H * k + 2 * m * k;
  const data = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = (y * W + x) * 4;
    let c = [255, 0, 255, 255];
    if (bg === 'white') c = [255, 255, 255, 255];
    if (bg === 'checker') c = (Math.floor(x / 16) + Math.floor(y / 16)) % 2 ? [204, 204, 204, 255] : [255, 255, 255, 255];
    if (bg === 'alpha') c = [0, 0, 0, 0];
    data.set(c, i);
  }
  rows.forEach((row, ry) => row.forEach((buf, cx) => {
    if (!buf) return;
    for (let y = 0; y < CHAR_H; y++) for (let x = 0; x < CHAR_W; x++) {
      const s = (y * CHAR_W + x) * 4;
      if (buf.data[s + 3] < 128) continue;
      for (let dy = 0; dy < k; dy++) for (let dx = 0; dx < k; dx++) {
        const X = m * k + cx * cw + x * k + dx;
        const Y = m * k + ry * ch + y * k + dy;
        data.set([buf.data[s], buf.data[s + 1], buf.data[s + 2], 255], (Y * W + X) * 4);
      }
    }
  }));
  return { width: W, height: H, data };
}

const threeOf = (look) => [THREE.map((s) => outlined(look, s))];
const fullOf = (look) => {
  const rows = [];
  let s = 0;
  for (const n of ROW_SIZES) {
    rows.push(Array.from({ length: n }, (_, i) => outlined(look, s + i)));
    s += n;
  }
  return rows;
};

test('the 28 slots are every different picture the office draws of a person', () => {
  assert.equal(SLOT_COUNT, 28);
  assert.equal(ROW_SIZES.reduce((a, b) => a + b, 0), 28);
  // Every pose the renderer asks for (poseOf), painted the way charSprite paints it, is exactly the
  // picture of the slot slotOf names; and the 28 slots are all different.
  const asked = [];
  for (const f of [0, 1, 2, 3]) {
    for (const facing of ['down', 'up', 'left']) asked.push(['walk', facing, f]);
    asked.push(['sitFront', 'down', f], ['sitBack', 'up', f], ['sitSide', 'left', f], ['sitSofaTalk', 'down', f], ['reach', 'up', f], ['chat', 'left', f], ['kneel', 'left', f]);
  }
  asked.push(['sitSofa', 'down', 0], ['sitSofaDoze', 'down', 0], ['nap', 'down', 0], ['stand', 'down', 0], ['stand', 'up', 0], ['stand', 'left', 0]);
  for (const look of looks) {
    for (const [pose, facing, frame] of asked) {
      const opts = { theme, blink: true };
      let p = pose;
      if (pose === 'sitSofaTalk') { p = 'sitSofa'; opts.gesture = true; }
      if (pose === 'sitSofaDoze') { p = 'sitSofa'; opts.eyes = 'closed'; }
      const want = paintCharacter(look, p, facing, frame, opts);
      const s = slotOf(pose, facing, frame);
      assert.ok(same(want, fill(look, s)), `${pose} ${facing} ${frame} → slot ${s}`);
    }
  }
  const keys = new Set(SLOTS.map((_, s) => Buffer.from(fill(looks[0], s).data).toString('base64')));
  assert.equal(keys.size, 28);
});

test('slotOf: the three standing slots, and a direction a pose does not have falls back to standing', () => {
  assert.deepEqual(THREE, [STAND.down, STAND.up, STAND.left]);
  assert.equal(slotOf('stand', 'down', 0), 0);
  assert.equal(slotOf('stand', 'up', 0), 13);
  assert.equal(slotOf('stand', 'left', 0), 20);
  assert.equal(slotOf('sitFront', 'up', 1), STAND.up);
  assert.equal(slotOf('kneel', 'down', 0), STAND.down);
  assert.equal(slotOf('unknown', 'left', 2), STAND.left);
});

test('a three-view drawn 8× on magenta comes back as the same people, feet on the floor line', () => {
  for (const look of looks) {
    const res = convertPicture(picture(threeOf(look), 8), 'three');
    assert.ok(res.ok, JSON.stringify(res.errors));
    assert.deepEqual(res.errors, []);
    assert.equal(res.outlined, true);
    for (const s of THREE) {
      const got = res.frames[s];
      assert.equal(cropKey(got), cropKey(outlined(look, s)), `slot ${s}`);
      const b = got.bounds();
      assert.equal(b.y + b.h - 1, CHAR_FOOT_Y + 1); // its own outline under the shoes, like the office's
      assert.ok(Math.abs(b.x + b.w / 2 - CHAR_W / 2) <= 1);
    }
    for (let s = 0; s < SLOT_COUNT; s++) if (!THREE.includes(s)) assert.equal(res.frames[s], null);
  }
});

test('any background the AI may use: transparent, white (a white shirt stays), or a fake checkerboard', () => {
  const look = { ...looks[0], clothes: '#ffffff' };
  for (const bg of ['alpha', 'white', 'checker']) {
    const res = convertPicture(picture(threeOf(look), 6, bg), 'three');
    assert.ok(res.ok, bg + ' ' + JSON.stringify(res.errors));
    for (const s of THREE) assert.equal(cropKey(res.frames[s]), cropKey(outlined(look, s)), `${bg} slot ${s}`);
  }
});

test('a picture without an outline comes back as fill only, for the office to outline', () => {
  const look = looks[1];
  const res = convertPicture(picture([THREE.map((s) => fill(look, s))], 6), 'three');
  assert.ok(res.ok, JSON.stringify(res.errors));
  assert.equal(res.outlined, false);
  for (const s of THREE) {
    assert.equal(cropKey(res.frames[s]), cropKey(fill(look, s)), `slot ${s}`);
    const b = res.frames[s].bounds();
    assert.equal(b.y + b.h - 1, CHAR_FOOT_Y);
  }
});

test('a picture at the office size itself (1 px per art pixel) works too', () => {
  const res = convertPicture(picture(threeOf(looks[2]), 1, 'key', 4), 'three');
  assert.ok(res.ok, JSON.stringify(res.errors));
  for (const s of THREE) assert.equal(cropKey(res.frames[s]), cropKey(outlined(looks[2], s)));
});

test('the full set: 28 figures in rows of 8, 5, 7 and 8, each in its slot, standing ones on the floor line', () => {
  const look = looks[1];
  const res = convertPicture(picture(fullOf(look), 4), 'full');
  assert.ok(res.ok, JSON.stringify(res.errors));
  for (let s = 0; s < SLOT_COUNT; s++) assert.equal(cropKey(res.frames[s]), cropKey(outlined(look, s)), `slot ${s}`);
  for (const s of THREE) {
    const b = res.frames[s].bounds();
    assert.equal(b.y + b.h - 1, CHAR_FOOT_Y + 1);
  }
  // A walking step hops like the code-drawn one, and a seated pose sits as low as the code-drawn one.
  const top = (buf) => buf.bounds().y;
  assert.equal(top(res.frames[1]) - top(res.frames[0]), top(outlined(look, 1)) - top(outlined(look, 0)));
  assert.equal(top(res.frames[4]) - top(res.frames[0]), top(outlined(look, 4)) - top(outlined(look, 0)));
});

test("'auto' reads three figures as a three-view and 28 as the full set", () => {
  const look = looks[2];
  const a = convertPicture(picture(threeOf(look), 5), 'auto');
  assert.ok(a.ok, JSON.stringify(a.errors));
  assert.equal(a.kind, 'three');
  const b = convertPicture(picture(fullOf(look), 3), 'auto');
  assert.ok(b.ok, JSON.stringify(b.errors));
  assert.equal(b.kind, 'full');
  assert.ok(b.frames.every(Boolean));
});

test('wrong counts are refused with what was found', () => {
  const look = looks[0];
  const two = convertPicture(picture([THREE.slice(0, 2).map((s) => outlined(look, s))], 6), 'three');
  assert.equal(two.ok, false);
  assert.deepEqual(two.errors, [{ code: 'count', want: 3, found: 2 }]);
  assert.ok(two.frames.every((f) => f === null));
  const rows = fullOf(look);
  rows[1] = rows[1].slice(0, 4);
  const short = convertPicture(picture(rows, 3), 'full');
  assert.equal(short.ok, false);
  assert.deepEqual(short.errors, [{ code: 'rows', want: ROW_SIZES, found: [8, 4, 7, 8] }]);
  // Figures that touch count as one.
  const touching = convertPicture(picture(threeOf(look), 6, 'key', -10), 'three');
  assert.equal(touching.ok, false);
  assert.equal(touching.errors[0].code, 'count');
});

test('extra figures beyond three: the three biggest are used, and the user is told', () => {
  const look = looks[3];
  const dot = new PixelBuffer(CHAR_W, CHAR_H);
  dot.rect(10, 20, 6, 8, '#3355aa');
  const res = convertPicture(picture([[...THREE.map((s) => outlined(look, s)), dot]], 6), 'three');
  assert.ok(res.ok, JSON.stringify(res.errors));
  assert.deepEqual(res.warnings.find((w) => w.code === 'extra'), { code: 'extra', ignored: 1 });
  for (const s of THREE) assert.equal(cropKey(res.frames[s]), cropKey(outlined(look, s)));
});

test('no background, too small, too big, unreadable, unknown kind', () => {
  const noise = { width: 64, height: 64, data: new Uint8ClampedArray(64 * 64 * 4).map((_, i) => (i % 4 === 3 ? 255 : (i * 7919) % 251)) };
  assert.deepEqual(convertPicture(noise, 'three').errors, [{ code: 'background' }]);
  const tiny = new PixelBuffer(CHAR_W, CHAR_H);
  tiny.rect(8, 20, 6, 10, '#3355aa');
  assert.deepEqual(convertPicture(picture([[tiny, tiny, tiny]], 1), 'three').errors, [{ code: 'tiny' }]);
  assert.equal(convertPicture({ width: 5000, height: 10, data: new Uint8ClampedArray(5000 * 10 * 4) }, 'three').errors[0].code, 'tooBig');
  assert.deepEqual(convertPicture(null, 'three').errors, [{ code: 'unreadable' }]);
  assert.deepEqual(convertPicture(picture(threeOf(looks[0]), 2), 'nine').errors, [{ code: 'kind' }]);
});

test('views drawn at different sizes are each scaled to the same height, with a warning', () => {
  const look = looks[0];
  const big = outlined(look, STAND.up);
  // The back view painted twice as large as the others, in its own picture strip.
  const a = picture([[outlined(look, STAND.down)]], 6);
  const b = picture([[big]], 12);
  const c = picture([[outlined(look, STAND.left)]], 6);
  const H = Math.max(a.height, b.height, c.height);
  const W = a.width + b.width + c.width;
  const data = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) data.set([255, 0, 255, 255], (y * W + x) * 4);
  let ox = 0;
  for (const p of [a, b, c]) {
    for (let y = 0; y < p.height; y++) for (let x = 0; x < p.width; x++) data.set(p.data.slice((y * p.width + x) * 4, (y * p.width + x) * 4 + 4), (y * W + ox + x) * 4);
    ox += p.width;
  }
  const res = convertPicture({ width: W, height: H, data }, 'three');
  assert.ok(res.ok, JSON.stringify(res.errors));
  assert.ok(res.warnings.some((w) => w.code === 'heights'));
  // Each scaled to the office's height (32 rows with the outline), so the three match.
  const heights = THREE.map((s) => res.frames[s].bounds().h);
  assert.ok(Math.max(...heights) - Math.min(...heights) <= 1, heights.join());
  assert.ok(heights.every((h) => h >= 31 && h <= 32), heights.join());
});

test('frameFor: a three-view gives every pose — a hop when walking, lower and without legs when seated', () => {
  const look = looks[0];
  const res = convertPicture(picture(threeOf(look), 4), 'three');
  assert.ok(res.ok);
  for (let s = 0; s < SLOT_COUNT; s++) assert.ok(frameFor(res.frames, s), `slot ${s}`);
  const stand = res.frames[STAND.down].bounds();
  const hop = frameFor(res.frames, 1).bounds();
  assert.equal(hop.y, stand.y - 1);
  assert.equal(hop.h, stand.h);
  const seated = frameFor(res.frames, 4).bounds();
  assert.equal(seated.y, stand.y + 1);
  assert.ok(seated.h < stand.h * 0.8);
  // On the sofa, asleep or kneeling the legs fold: the head drops by the pose's drop, the feet stay.
  for (const s of [8, 11, 12, 26]) {
    const f = frameFor(res.frames, s === 26 ? 26 : s).bounds();
    const base = res.frames[SLOTS[s].facing === 'left' ? STAND.left : STAND.down].bounds();
    assert.equal(f.y, base.y + SLOTS[s].dy, `slot ${s} head`);
    assert.equal(f.y + f.h, base.y + base.h, `slot ${s} feet`);
  }
  // On a stool, seen from the side, the legs fold by the stool's lift: the head drops, the feet stay.
  const stool = frameFor(res.frames, 23).bounds();
  const side = res.frames[STAND.left].bounds();
  assert.equal(stool.y, side.y + STOOL_FOLD);
  assert.equal(stool.y + stool.h, side.y + side.h);
  // Without the standing picture of that direction there is nothing to make it from.
  const none = new Array(SLOT_COUNT).fill(null);
  assert.equal(frameFor(none, 4), null);
});

test('the template: the buddy in its poses on magenta, rows of 8, 5, 7 and 8 (or the three views)', () => {
  const look = looks[0];
  const three = templateSheet(paintCharacter, look, 'three', OUTLINE);
  assert.equal(three.w, TEMPLATE_GAP + 3 * (CHAR_W + TEMPLATE_GAP));
  assert.equal(three.h, TEMPLATE_GAP + CHAR_H + TEMPLATE_GAP);
  const full = templateSheet(paintCharacter, look, 'full', OUTLINE);
  assert.equal(full.w, TEMPLATE_GAP + 8 * (CHAR_W + TEMPLATE_GAP));
  assert.equal(full.h, TEMPLATE_GAP + 4 * (CHAR_H + TEMPLATE_GAP));
  const key = [255, 0, 255, 255];
  assert.deepEqual([...full.data.slice(0, 4)], key);
  assert.equal(KEY_COLOR, '#ff00ff');
  // Its own pictures go through the converter unchanged (what we ask the AI for is what we read).
  const scaled = (sheet, k) => {
    const data = new Uint8ClampedArray(sheet.w * k * sheet.h * k * 4);
    for (let y = 0; y < sheet.h * k; y++) for (let x = 0; x < sheet.w * k; x++) {
      const s = (Math.floor(y / k) * sheet.w + Math.floor(x / k)) * 4;
      data.set(sheet.data.slice(s, s + 4), (y * sheet.w * k + x) * 4);
    }
    return { width: sheet.w * k, height: sheet.h * k, data };
  };
  const res = convertPicture(scaled(full, 8), 'full');
  assert.ok(res.ok, JSON.stringify(res.errors));
  for (let s = 0; s < SLOT_COUNT; s++) {
    const want = paintCharacter(look, SLOTS[s].pose, SLOTS[s].facing, SLOTS[s].frame, { theme, gesture: SLOTS[s].gesture, eyes: SLOTS[s].eyes }).outline(OUTLINE);
    assert.equal(cropKey(res.frames[s]), cropKey(want), `slot ${s}`);
  }
});

/**
 * A picture the way an image AI draws pixel art: pixels a little off the grid (a scale that is not
 * a whole number), a few steps of colour noise, and the outline blended into the magenta.
 */
function aiLike(rows, scale, seed = 1) {
  let r = seed;
  const rnd = () => ((r = (r * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
  const cols = Math.max(...rows.map((x) => x.length));
  const m = 8;
  const W = Math.round((cols * (CHAR_W + 6) + 2 * m) * scale);
  const H = Math.round((rows.length * (CHAR_H + 6) + 2 * m) * scale);
  const data = new Uint8ClampedArray(W * H * 4);
  const art = (X, Y) => {
    const ax = X / scale - m;
    const ay = Y / scale - m;
    const cx = Math.floor(ax / (CHAR_W + 6));
    const cy = Math.floor(ay / (CHAR_H + 6));
    const buf = rows[cy] && rows[cy][cx];
    if (!buf) return null;
    const x = Math.floor(ax - cx * (CHAR_W + 6));
    const y = Math.floor(ay - cy * (CHAR_H + 6));
    if (x < 0 || y < 0 || x >= CHAR_W || y >= CHAR_H) return null;
    const i = (y * CHAR_W + x) * 4;
    return buf.data[i + 3] >= 128 ? [buf.data[i], buf.data[i + 1], buf.data[i + 2]] : null;
  };
  for (let Y = 0; Y < H; Y++) for (let X = 0; X < W; X++) {
    const c = art(X, Y);
    const o = (Y * W + X) * 4;
    if (!c) {
      data.set([255, 0, 255, 255], o);
      continue;
    }
    const edge = !art(X - 1, Y) || !art(X + 1, Y) || !art(X, Y - 1) || !art(X, Y + 1);
    const n = () => Math.round((rnd() - 0.5) * 8);
    const px = c.map((v) => v + n());
    data.set(edge ? [Math.round((px[0] + 255) / 2), Math.round(px[1] / 2), Math.round((px[2] + 255) / 2), 255] : [...px, 255], o);
  }
  return { width: W, height: H, data };
}

/** Share of opaque pixels two frames have in common, after lining up their boxes' bottom middles. */
function overlap(a, b) {
  const ba = a.bounds();
  const bb = b.bounds();
  const dx = Math.round(bb.x + bb.w / 2 - (ba.x + ba.w / 2));
  const dy = bb.y + bb.h - (ba.y + ba.h);
  let both = 0;
  let either = 0;
  for (let y = 0; y < CHAR_H; y++) for (let x = 0; x < CHAR_W; x++) {
    const p = a.alpha(x, y) > 0;
    const q = b.alpha(x + dx, y + dy) > 0;
    if (p && q) both++;
    if (p || q) either++;
  }
  return both / either;
}

test('an AI-style picture (off-grid pixels, colour noise, outline blended into the magenta) still reads right', () => {
  for (const [look, scale] of [[looks[0], 6.37], [looks[3], 9.1]]) {
    const res = convertPicture(aiLike(threeOf(look), scale, 7), 'auto');
    assert.ok(res.ok, JSON.stringify(res.errors));
    assert.equal(res.kind, 'three');
    assert.equal(res.outlined, true);
    // Off the grid there is no telling the artist's pixel size, so the figures come out about as
    // tall as the office's people (32 rows with the outline), all three alike.
    const heights = THREE.map((s) => res.frames[s].bounds().h);
    assert.ok(Math.max(...heights) - Math.min(...heights) <= 1, heights.join());
    for (const s of THREE) {
      const got = res.frames[s];
      const b = got.bounds();
      assert.equal(b.y + b.h - 1, CHAR_FOOT_Y + 1, `slot ${s} on the floor line`);
      assert.ok(b.h >= 31 && b.h <= 33, `slot ${s} height ${b.h}`);
      assert.ok(overlap(got, outlined(look, s)) >= 0.75, `slot ${s} shape ${overlap(got, outlined(look, s)).toFixed(2)}`);
    }
    // The clothes keep their colour (no blending into a neighbour such as the hair or the trousers).
    const clothes = parseInt(look.clothes.slice(1), 16);
    const target = [clothes >> 16, (clothes >> 8) & 255, clothes & 255];
    const f = res.frames[STAND.down];
    let close = 0;
    for (let i = 0; i < f.data.length; i += 4) {
      if (!f.data[i + 3]) continue;
      if ((f.data[i] - target[0]) ** 2 + (f.data[i + 1] - target[1]) ** 2 + (f.data[i + 2] - target[2]) ** 2 < 24 ** 2) close++;
    }
    assert.ok(close >= 20, `clothes colour kept on ${close} px`);
  }
  const full = convertPicture(aiLike(fullOf(looks[1]), 4.6, 3), 'auto');
  assert.ok(full.ok, JSON.stringify(full.errors));
  assert.equal(full.kind, 'full');
  assert.ok(full.frames.every(Boolean));
});
