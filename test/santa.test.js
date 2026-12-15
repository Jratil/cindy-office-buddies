// Santa brings the afternoon tea in the week before Christmas: the art (santa.js). A reindeer and the
// sleigh it pulls, Santa in it, each from all four sides, day and night; where the renderer joins them
// and hands the sack over; and the sack he leaves on the table.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as santa from '../src/santa.js';
import {
  REINDEER_W, REINDEER_H, REINDEER_FOOT_Y, REINDEER_CENTER_X, SLEIGH_W, SLEIGH_H, SLEIGH_FOOT_Y, SLEIGH_CENTER_X,
  SANTA_SACK_W, SANTA_SACK_H, SANTA_SACK_NECK_Y,
  paintReindeer, paintSleigh, paintSantaSack, sleighHand, sleighHead, reindeerHitch, sleighHitch, harnessColour,
} from '../src/santa.js';
import { parseColor, CHAR_W, CHAR_H } from '../src/sprites.js';
import { THEMES } from '../src/palette.js';

const THEME_LIST = [THEMES.light, THEMES.dark];
const NIGHT = { ...THEMES.light, night: true }; // the same outline: only the night differs
const FACINGS = ['left', 'right', 'up', 'down'];
const FRAMES = [0, 1, 2, 3];
const POSES = [['ride', 0], ['ride', 1], ['ride', 2], ['ride', 3], ['hold', 0], ['wave', 0], ['wave', 1]];
const SACKS = [true, false];

/** Every picture of the two, each { name, b, kind, facing, pose, frame }. */
function* pictures(th) {
  for (const facing of FACINGS) {
    for (const frame of FRAMES) yield { name: `${th.name} reindeer ${facing} ${frame}`, b: paintReindeer(facing, frame, th), kind: 'reindeer', facing, frame };
    for (const [pose, frame] of POSES) for (const sack of SACKS) yield { name: `${th.name} sleigh ${facing} ${pose}${frame}${sack ? ' with the sack' : ''}`, b: paintSleigh(facing, th, { pose, frame, sack }), kind: 'sleigh', facing, pose, frame, sack };
  }
}

const at = (b, x, y) => [...b.data.subarray((y * b.w + x) * 4, (y * b.w + x) * 4 + 4)];
const opaque = (b, x, y) => at(b, x, y)[3] > 0;
const isColour = (b, x, y, c) => {
  const [r, g, bl] = parseColor(c);
  const [pr, pg, pb, pa] = at(b, x, y);
  return pa > 0 && pr === r && pg === g && pb === bl;
};
function where(b, c) {
  const out = [];
  for (let y = 0; y < b.h; y++) for (let x = 0; x < b.w; x++) if (isColour(b, x, y, c)) out.push([x, y]);
  return out;
}
const same = (a, b) => Buffer.from(a.data).equals(Buffer.from(b.data));
/** Painted at (x, y), or right next to it. */
const onOrNext = (b, { x, y }) => [0, -1, 1].some((dy) => [0, -1, 1].some((dx) => x + dx >= 0 && y + dy >= 0 && x + dx < b.w && y + dy < b.h && opaque(b, x + dx, y + dy)));
const inside = (p, w, h) => p.x >= 0 && p.y >= 0 && p.x < w && p.y < h;
const luma = ([r, g, b]) => 0.3 * r + 0.59 * g + 0.11 * b;

test('the sizes: one frame for each, the middle the same column both ways, feet and runners on the foot row', () => {
  assert.deepEqual([REINDEER_W, REINDEER_H, REINDEER_FOOT_Y, REINDEER_CENTER_X], [41, 48, 45, 20]);
  assert.deepEqual([SLEIGH_W, SLEIGH_H, SLEIGH_FOOT_Y, SLEIGH_CENTER_X], [49, 48, 45, 24]);
  assert.equal(REINDEER_W - 1 - REINDEER_CENTER_X, REINDEER_CENTER_X, 'the reindeer turned right has its middle where it was');
  assert.equal(SLEIGH_W - 1 - SLEIGH_CENTER_X, SLEIGH_CENTER_X, 'and the sleigh');
  assert.ok(SLEIGH_W > CHAR_W && SLEIGH_H > CHAR_H, 'bigger than a person (24×36)');
  for (const th of THEME_LIST) for (const { name, b, kind } of pictures(th)) {
    const [w, h, foot] = kind === 'reindeer' ? [REINDEER_W, REINDEER_H, REINDEER_FOOT_Y] : [SLEIGH_W, SLEIGH_H, SLEIGH_FOOT_Y];
    assert.deepEqual([b.w, b.h], [w, h], name);
    let lowest = -1;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (opaque(b, x, y) && !isColour(b, x, y, th.outline)) lowest = y;
    assert.equal(lowest, foot, `${name}: the lowest of it (bar its outline) on the foot row`);
    for (let x = 0; x < w; x++) if (opaque(b, x, foot + 1)) assert.ok(isColour(b, x, foot + 1, th.outline), `${name}: below it only its outline`);
  }
});

test('nothing cut off: no picture touches the edge of its frame, and all are outlined with the theme', () => {
  for (const th of THEME_LIST) for (const { name, b } of pictures(th)) {
    for (let x = 0; x < b.w; x++) assert.ok(!opaque(b, x, 0) && !opaque(b, x, b.h - 1), `${name}: column ${x} at the top or the bottom`);
    for (let y = 0; y < b.h; y++) assert.ok(!opaque(b, 0, y) && !opaque(b, b.w - 1, y), `${name}: row ${y} at a side`);
    assert.ok(where(b, th.outline).length > 20, `${name}: outlined`);
  }
});

test('facing right is the mirror of facing left, every frame, pose and sack, day and night', () => {
  for (const th of THEME_LIST) {
    for (const f of FRAMES) assert.ok(same(paintReindeer('right', f, th), paintReindeer('left', f, th).flipX()), `${th.name} reindeer ${f}`);
    for (const [pose, frame] of POSES) for (const sack of SACKS) {
      const o = { pose, frame, sack };
      assert.ok(same(paintSleigh('right', th, o), paintSleigh('left', th, o).flipX()), `${th.name} sleigh ${pose}${frame} ${sack}`);
    }
  }
});

test('the four facings differ; so do the frames of the trot, and Santa’s bob with it; ride, hold and the two waves', () => {
  const th = THEMES.light;
  const allDiffer = (name, pics) => {
    for (let i = 0; i < pics.length; i++) for (let j = i + 1; j < pics.length; j++) assert.ok(!same(pics[i], pics[j]), `${name}: ${i} and ${j}`);
  };
  allDiffer('reindeer facings', FACINGS.map((f) => paintReindeer(f, 0, th)));
  allDiffer('sleigh facings', FACINGS.map((f) => paintSleigh(f, th)));
  for (const facing of FACINGS) {
    allDiffer(`reindeer ${facing}, the trot`, FRAMES.map((f) => paintReindeer(facing, f, th)));
    allDiffer(`sleigh ${facing}, the poses`, [['ride', 0], ['hold', 0], ['wave', 0], ['wave', 1]].map(([pose, frame]) => paintSleigh(facing, th, { pose, frame })));
    const ride = FRAMES.map((frame) => paintSleigh(facing, th, { frame }));
    allDiffer(`sleigh ${facing}, riding`, [ride[0], ride[1], ride[2]]);
    assert.ok(same(paintSleigh(facing, th), ride[0]), 'riding, frame 0, the sack in: the default');
  }
  // Standing (frame 0), all four hooves down; frame numbers wrap round, as the courier's do (tick % 4).
  const hooves = [];
  const b = paintReindeer('left', 0, th);
  for (let x = 0; x < b.w; x++) if (opaque(b, x, REINDEER_FOOT_Y) && !isColour(b, x, REINDEER_FOOT_Y, th.outline)) hooves.push(x);
  assert.equal(hooves.filter((x, i) => i === 0 || hooves[i - 1] !== x - 1).length, 4, `four hooves down: ${hooves}`);
  assert.ok(same(paintReindeer('up', 6, th), paintReindeer('up', 2, th)));
});

test('the tea sack in the back or not: they differ only where the sack is, and the presents stay', () => {
  for (const th of THEME_LIST) for (const facing of FACINGS) for (const [pose, frame] of POSES) {
    const name = `${th.name} ${facing} ${pose}${frame}`;
    const withIt = paintSleigh(facing, th, { pose, frame, sack: true });
    const without = paintSleigh(facing, th, { pose, frame, sack: false });
    let [x0, y0, x1, y1] = [Infinity, Infinity, -1, -1];
    for (let y = 0; y < SLEIGH_H; y++) for (let x = 0; x < SLEIGH_W; x++) if (at(withIt, x, y).join() !== at(without, x, y).join()) [x0, y0, x1, y1] = [Math.min(x0, x), Math.min(y0, y), Math.max(x1, x), Math.max(y1, y)];
    assert.ok(x1 >= 0, `${name}: the sack shows`);
    assert.ok(x1 - x0 < SANTA_SACK_W && y1 - y0 < SANTA_SACK_H, `${name}: only where it is (${x0}–${x1}, ${y0}–${y1})`);
    const lid = th.night ? '#d8d4cb' : '#fbfaf6';
    assert.ok(where(withIt, lid).some(([x, y]) => x >= x0 && x <= x1 && y >= y0 && y <= y1), `${name}: its cups`);
    // Nothing else on the sleigh is green or blue.
    const hue = (f) => { let n = 0; for (let y = 0; y < SLEIGH_H; y++) for (let x = 0; x < SLEIGH_W; x++) { const [r, g, b, a] = at(without, x, y); if (a && f(r, g, b)) n++; } return n; };
    const green = hue((r, g, b) => g > r + 20 && g > b + 10);
    const blue = hue((r, g, b) => b > r + 30 && b > g + 10);
    assert.ok(green && blue, `${name}: a green and a blue present left`);
  }
});

test('the points for the renderer: on the sprites, mirrored facing right; the reindeer’s with its bob', () => {
  const mirror = (p, w) => ({ x: w - 1 - p.x, y: p.y });
  for (const th of THEME_LIST) for (const facing of FACINGS) {
    for (const f of FRAMES) {
      const b = paintReindeer(facing, f, th);
      const ends = reindeerHitch(facing, f);
      assert.equal(ends.length, 2);
      for (const p of ends) assert.ok(inside(p, REINDEER_W, REINDEER_H) && onOrNext(b, p), `${facing} ${f}: hitched to the reindeer at ${p.x},${p.y}`);
      assert.deepEqual(ends.map((p) => p.y), reindeerHitch(facing, 0).map((p) => p.y - (f & 1)), `${facing} ${f}: up with its body`);
    }
    const ends = sleighHitch(facing);
    assert.equal(ends.length, 2);
    for (const [pose, frame] of POSES) {
      const b = paintSleigh(facing, th, { pose, frame, sack: false });
      for (const p of ends) assert.ok(inside(p, SLEIGH_W, SLEIGH_H) && onOrNext(b, p), `${facing} ${pose}: hitched to the sleigh at ${p.x},${p.y}`);
      // The top middle of his hat: red there, nothing of the hat above.
      const head = sleighHead(facing);
      const up = pose === 'ride' && frame & 1 ? 1 : 0;
      assert.ok(['#a3242c', '#c4434b', '#771a20'].some((c) => isColour(b, head.x, head.y - up, c)), `${facing} ${pose}${frame}: on his hat`);
      assert.ok(isColour(b, head.x, head.y - up - 1, th.outline), `${facing} ${pose}${frame}: its very top`);
    }
    // Holding the sack: his gloves round the point, and the sack hung there clear of the floor.
    const hand = sleighHand(facing);
    const b = paintSleigh(facing, th, { pose: 'hold', sack: false });
    assert.ok(inside(hand, SLEIGH_W, SLEIGH_H) && onOrNext(b, hand), `${facing}: in his hands`);
    const gloves = where(b, '#3a3338').filter(([, y]) => Math.abs(y - hand.y) <= 1).map(([x]) => x - hand.x);
    const near = [gloves.some((d) => d < 0 && d >= -8), gloves.some((d) => d > 0 && d <= 8)];
    assert.ok(facing === 'down' ? near[0] && near[1] : near[0] || near[1], `${facing}: his hands round it (one may be behind the dash or a present)`);
    assert.ok(hand.y + SANTA_SACK_H - SANTA_SACK_NECK_Y < SLEIGH_FOOT_Y);
  }
  for (const f of FRAMES) assert.deepEqual(reindeerHitch('right', f), reindeerHitch('left', f).map((p) => mirror(p, REINDEER_W)));
  assert.deepEqual(sleighHitch('right'), sleighHitch('left').map((p) => mirror(p, SLEIGH_W)));
  assert.deepEqual(sleighHand('right'), mirror(sleighHand('left'), SLEIGH_W));
  assert.deepEqual(sleighHead('right'), mirror(sleighHead('left'), SLEIGH_W));
  assert.deepEqual(reindeerHitch('left'), reindeerHitch('left', 0), 'without a frame: standing');
});

test('night: a darker reindeer, sleigh, sack and presents, the harness too; Santa’s hat colours and the red nose stay', () => {
  for (const facing of ['left', 'up', 'down']) {
    const day = paintReindeer(facing, 0, THEMES.light);
    const night = paintReindeer(facing, 0, NIGHT);
    assert.ok(!same(day, night), `${facing}: the reindeer`);
    const [x, y] = { left: [24, 30], up: [18, 34], down: [14, 32] }[facing];
    assert.ok(luma(at(night, x, y)) < luma(at(day, x, y)), `${facing}: its coat darker`);
    for (const b of [day, night]) if (facing !== 'up') assert.ok(where(b, '#e0393e').length >= 3, `${facing}: the nose as red`);
    const dayS = paintSleigh(facing, THEMES.light, { pose: 'hold' });
    const nightS = paintSleigh(facing, NIGHT, { pose: 'hold' });
    const [sx, sy] = { left: [20, 37], up: [24, 39], down: [24, 40] }[facing];
    assert.ok(luma(at(nightS, sx, sy)) < luma(at(dayS, sx, sy)), `${facing}: the sleigh darker`);
    for (const c of ['#a3242c', '#c4434b', '#771a20', '#fbf8f2', '#e2dbcf']) for (const b of [dayS, nightS, paintSleigh(facing, THEMES.dark)]) assert.ok(where(b, c).length, `${facing}: Santa wears ${c}, like everyone's hat`);
    // Night changes the sack and the presents in the back, and nothing on Santa.
    assert.ok(!same(paintSleigh(facing, THEMES.light, { sack: false }), paintSleigh(facing, NIGHT, { sack: false })), `${facing}: the presents and the sleigh`);
  }
  assert.ok(!same(paintSantaSack(NIGHT), paintSantaSack(THEMES.light)), 'the sack');
  assert.match(harnessColour(THEMES.light), /^#[0-9a-f]{6}$/);
  assert.notEqual(harnessColour(NIGHT), harnessColour(THEMES.light));
  for (const th of [THEMES.light, NIGHT]) assert.ok(where(paintReindeer('left', 0, th), harnessColour(th)).length > 20, 'the lines go on in the colour of its harness');
});

test('the sack: within 16×16, its bottom row used (the anchor is its bottom middle), the gold string on its neck, two cups', () => {
  assert.deepEqual([SANTA_SACK_W, SANTA_SACK_H, SANTA_SACK_NECK_Y], [14, 15, 6]);
  for (const th of THEME_LIST) {
    const b = paintSantaSack(th);
    assert.deepEqual([b.w, b.h], [SANTA_SACK_W, SANTA_SACK_H]);
    const box = b.bounds();
    assert.equal(box.y + box.h, b.h, 'its bottom row is used');
    assert.ok(where(b, th.outline).length, 'outlined');
    const gold = th.night ? '#d9ab45' : '#f2c14e';
    const neck = where(b, gold).filter(([, y]) => y === SANTA_SACK_NECK_Y).map(([x]) => x);
    assert.ok(neck.length >= 4, `the gold string on row ${SANTA_SACK_NECK_Y}`);
    assert.equal((neck[0] + neck[neck.length - 1]) / 2, (b.w - 1) / 2, 'in the middle');
    const lid = th.night ? '#d8d4cb' : '#fbfaf6';
    const lids = where(b, lid).filter(([, y]) => y === 3).map(([x]) => x);
    assert.equal(lids.filter((x, i) => i === 0 || lids[i - 1] !== x - 1).length, 2, 'two cups');
  }
});

test('nobody rides the reindeer any more', () => {
  for (const n of ['paintSantaRider', 'santaHand', 'SANTA_W', 'SANTA_H', 'SANTA_FOOT_Y', 'SANTA_CENTER_X']) assert.ok(!(n in santa), n);
});
