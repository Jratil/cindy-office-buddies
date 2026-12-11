// Furniture sprites, painted in code into PixelBuffers (3/4 top-down view: we see top surfaces
// and south-facing fronts) on a 24 px-per-tile grid. Each painter returns { buf, ox, oy } where
// (ox, oy) is the offset from the footprint's top-left tile corner to the buffer's top-left
// pixel. Animated parts (screens, steam, lights) are drawn at runtime by render.js on top.

import { PixelBuffer } from './sprites.js';
import { mixHex } from './palette.js';
import { makeRng } from './util.js';
import { DESK_THINGS } from './history.js';

export const T = 24;

function sh(c, t) {
  return mixHex(c, '#000000', t);
}
function li(c, t) {
  return mixHex(c, '#ffffff', t);
}

/** Paint a small picture given as rows of characters ('.' or any character not in `ink` is clear) at (x, y). */
function drawMap(b, x, y, rows, ink) {
  rows.forEach((row, j) => {
    for (let i = 0; i < row.length; i++) if (ink[row[i]]) b.px(x + i, y + j, ink[row[i]]);
  });
}

// ── What a desk has earned ──────────────────────────────────────────────────────────────────
// (history.js; owner, 2026-12-11: 「桌子越用越有样子」) The more tasks a buddy or a project has done in
// Cindy, the more its desk has: 10 a pothos, 50 a second screen, 200 a little trophy, 1000 a gold
// keyboard, each on top of the ones before. render.js looks the tier up for the desk's team when it
// draws and passes it in (f.tier; a buddies' bench f.tiers, one per place; a project's first desk or
// bench f.lead, where its one pothos and trophy stand): a desk is painted again when it earns the
// next thing, with nothing in the floor plan changed. The things stand in the space the personal
// items had, inside the desk's own sprite, and none of them moves.

/** The tier at which a desk gets each thing (history.js DESK_THINGS, in the order they come). */
const EARNS = Object.fromEntries(DESK_THINGS.map((thing, i) => [thing, i + 1]));

/** What a desk at `tier` (0–4) has, thing by thing. */
function earned(tier) {
  const t = Number(tier) || 0;
  return { pothos: t >= EARNS.pothos, screen: t >= EARNS.dualScreen, trophy: t >= EARNS.trophy, gold: t >= EARNS.goldKeyboard };
}

/** The trophy's and the gold keyboard's gold: light, middle, deep, a little dimmer at night. */
function goldOf(th) {
  return th.night ? { hi: '#f4d77e', mid: '#d4a232', lo: '#946a16' } : { hi: '#fff0a3', mid: '#f0bc2e', lo: '#b9850e' };
}

// The trophy, 8 × 9: a cup with two loop handles on a stem and foot, on a dark plinth; light on its
// left, deep gold on its right. Short enough to stand clear of a second monitor's foot behind it.
const TROPHY_MAP = [
  '.hhhhhh.',
  'lmhmmmml',
  'l.hmmm.l',
  '.lhmmml.',
  '..hmml..',
  '...ml...',
  '...ml...',
  '..mmml..',
  '.pppppp.',
];

/** A little gold cup (200 tasks done), 8 wide, its plinth on row `by`. */
function trophy(b, x, by, th) {
  const g = goldOf(th);
  drawMap(b, x, by - TROPHY_MAP.length + 1, TROPHY_MAP, { h: g.hi, m: g.mid, l: g.lo, p: th.night ? '#3c2b1e' : '#5e4130' });
}

/**
 * A small pothos (10 tasks done) in a pot 6 px wide from `x`, its bottom row on row `by`: heart-shaped
 * leaves heaped over it, and vines trailing from under its rim down over the desk, [dx from x, rows]
 * each (dx -1: its left side, 6: its right side), a small leaf every few rows on alternate sides.
 * `pot`: a colour that stands out from the desk under it.
 */
function pothos(b, x, by, th, pot, vines) {
  const leaf = th.plant;
  const dark = th.plantDark;
  const light = li(th.plant, 0.3);
  for (const [dx, len] of vines) {
    const vx = x + dx;
    const left = dx < 3;
    const end = by - 4 + len; // the row after the vine's last
    b.rect(vx, by - 4, 1, len, dark);
    // A leaf away from the pot, then one towards it, and so on; a bigger one at the tip.
    for (let y = by - 2, k = 0; y < end - 3; y += 3, k++) b.rect((k % 2 === 0) === left ? vx - 1 : vx, y, 2, 2, k % 2 ? dark : leaf);
    b.rect(vx - 1, end - 2, 3, 2, leaf);
  }
  b.rect(x, by - 4, 6, 5, pot);
  b.rect(x - 1, by - 5, 8, 2, li(pot, 0.12)); // the rim
  b.rect(x - 1, by - 5, 8, 1, li(pot, 0.35));
  b.rect(x + 5, by - 3, 1, 4, sh(pot, 0.14));
  b.rect(x + 1, by, 4, 1, sh(pot, 0.2));
  for (const [dx, dy, c] of [[-2, -9, dark], [1, -11, leaf], [4, -9, dark], [-1, -7, leaf], [2, -8, leaf], [5, -7, leaf]]) {
    b.rect(x + dx, by + dy, 3, 2, c);
    b.px(x + dx + 1, by + dy + 2, c); // the heart's tip
    b.px(x + dx, by + dy, light);
  }
}

/** A second monitor seen from behind (50 tasks done, a buddy's desk), 9 wide from `x`: its back from row `y`, `h` rows, then its stand (3 rows). */
function monitorBack(b, x, y, h, th) {
  const body = th.night ? '#2f333b' : '#4a505c';
  b.rect(x, y, 9, h, body);
  b.rect(x, y, 9, 1, li(body, 0.28));
  b.rect(x, y + 1, 1, h - 1, li(body, 0.14));
  b.rect(x + 8, y + 1, 1, h - 1, sh(body, 0.22));
  for (let vy = y + 3; vy < y + h - 3; vy += 2) b.rect(x + 3, vy, 3, 1, sh(body, 0.18)); // vents
  b.rect(x + 3, y + h, 3, 2, th.metalDark);
  b.rect(x + 1, y + h + 2, 7, 1, sh(th.metalDark, 0.1));
}

/** Where the screen of a project's second monitor is, from the monitor's top-left corner (sideMonitor). */
const SIDE_SCREEN = { dx: 1, dy: 2, w: 6, h: 12 };

/**
 * A second monitor facing whoever works there (50 tasks done, a project's place), 8 wide from `x`:
 * a narrow upright screen in its bezel from row `y`, on a stand down to row y + 20. Its screen
 * (SIDE_SCREEN) is lit at runtime while the person it belongs to is in (render.js).
 */
function sideMonitor(b, x, y, th) {
  b.rect(x, y, 8, 16, th.screenBezel);
  b.rect(x + 1, y, 6, 1, li(th.screenBezel, 0.25));
  b.rect(x + SIDE_SCREEN.dx, y + SIDE_SCREEN.dy, SIDE_SCREEN.w, SIDE_SCREEN.h, th.screenOff);
  b.rect(x + 3, y + 16, 2, 3, th.metalDark);
  b.rect(x + 1, y + 19, 6, 2, th.metalDark);
  b.rect(x + 2, y + 19, 4, 1, li(th.metalDark, 0.22));
}

/** The runtime rect of a second monitor's screen placed at (x, y) (for the painters' anchors). */
function sideScreenAt(x, y) {
  return { x: x + SIDE_SCREEN.dx, y: y + SIDE_SCREEN.dy, w: SIDE_SCREEN.w, h: SIDE_SCREEN.h };
}

/** Where a desk's second monitor stands (sideMonitor's top-left corner): on the free end, right of the first one. */
const DESK_SIDE = { x: 38, y: 2 };

/** Desk facing up: monitor screen faces the viewer. Screen rect returned for runtime content. */
function deskUp(th, variant, tier = 0, lead = false) {
  const b = new PixelBuffer(48, 45);
  const top = th.deskTop;
  // Top surface (rows 21–32), front panel (33–40), legs.
  b.rect(0, 21, 48, 12, top);
  b.rect(0, 21, 48, 1, li(top, 0.45));
  b.rect(0, 32, 48, 1, th.deskEdge);
  b.rect(1, 33, 46, 8, th.desk);
  b.rect(1, 33, 46, 1, sh(th.desk, 0.1));
  b.rect(1, 40, 46, 1, sh(th.desk, 0.14));
  b.rect(4, 35, 14, 4, sh(th.desk, 0.06)); // drawer
  b.rect(9, 36, 4, 1, li(th.desk, 0.35));
  b.rect(3, 41, 3, 4, th.deskLeg);
  b.rect(42, 41, 3, 4, th.deskLeg);
  workPlace(b, 0, th, variant, tier, lead);
  b.outline(th.outline);
  // kb: the middle of the keyboard (where the office cat lies down on it: cues.js). screen2: the
  // second monitor's screen (50 tasks done), lit at runtime like the first.
  const screen2 = earned(tier).screen ? { screen2: sideScreenAt(DESK_SIDE.x, DESK_SIDE.y) } : {};
  return { buf: b, ox: 0, oy: 24 - 45, screen: { x: 14, y: 5, w: 20, h: 12 }, ...screen2, led: { x: 41, y: 36 }, kb: { x: 23, y: 28 } };
}

/**
 * What stands on a desk where someone works, ox px from the left of a two-tile desk whose top
 * runs over rows 21–32: the monitor (its screen at ox+14, 5, 20×12, lit at runtime), keyboard,
 * mouse and a personal item picked by `variant`; and what the project has earned (`tier`): a second
 * monitor on the right end, a gold keyboard and, on its first desk (`lead`), the project's pothos
 * where the personal item stood and its trophy at the front of the right end.
 */
function workPlace(b, ox, th, variant, tier = 0, lead = false) {
  const has = earned(tier);
  // Monitor: bezel with a lit top edge, screen, chin, stand.
  b.rect(ox + 12, 3, 24, 17, th.screenBezel);
  b.rect(ox + 13, 3, 22, 1, li(th.screenBezel, 0.25));
  b.rect(ox + 14, 5, 20, 12, th.screenOff);
  b.rect(ox + 22, 18, 4, 1, li(th.screenBezel, 0.22));
  b.rect(ox + 22, 20, 4, 3, th.metalDark);
  b.rect(ox + 17, 23, 14, 2, th.metalDark);
  b.rect(ox + 18, 23, 12, 1, li(th.metalDark, 0.22));
  if (has.screen) sideMonitor(b, ox + DESK_SIDE.x, DESK_SIDE.y, th);
  // Keyboard (two rows of keys) and mouse; the keyboard gold with light keys at 1000 tasks done.
  const g = goldOf(th);
  const kb = th.night ? '#5d6070' : '#dfe2e8';
  const key = th.night ? '#7d8194' : '#c3c8d2';
  b.rect(ox + 14, 26, 19, 5, has.gold ? g.mid : kb);
  b.rect(ox + 14, 26, 19, 1, has.gold ? g.hi : li(kb, 0.25));
  if (has.gold) b.rect(ox + 14, 30, 19, 1, g.lo);
  for (let r = 0; r < 2; r++) for (let i = 0; i < 8; i++) b.px(ox + 15 + i * 2 + r, 27 + r * 2, has.gold ? g.hi : key);
  b.rect(ox + 36, 27, 3, 4, kb);
  b.px(ox + 37, 27, key);
  // A personal item, by seed; on the project's first desk, its pothos stands there instead, a vine
  // trailing over the front.
  const r = makeRng(variant || 1);
  const item = Math.floor(r() * 4);
  if (lead && has.pothos) {
    pothos(b, ox + 3, 27, th, th.pot, [[-1, 17], [6, 7]]);
  } else if (item === 0) {
    b.rect(ox + 3, 26, 6, 5, '#e9a35e');
    b.rect(ox + 3, 26, 6, 1, li('#e9a35e', 0.3));
    b.rect(ox + 2, 20, 8, 6, th.plant);
    b.rect(ox + 4, 18, 4, 2, th.plant);
    b.rect(ox + 2, 23, 2, 2, th.plantDark);
    b.rect(ox + 7, 21, 2, 2, li(th.plant, 0.25));
  } else if (item === 1) {
    b.rect(ox + 3, 24, 6, 6, '#ffffff');
    b.rect(ox + 3, 24, 6, 1, '#d24f4f');
    b.rect(ox + 4, 25, 4, 1, '#6b4a35');
    b.rect(ox + 9, 25, 2, 3, '#ffffff');
  } else if (item === 2) {
    b.rect(ox + 2, 25, 9, 5, th.paper);
    b.rect(ox + 3, 24, 8, 1, li(th.paper, 0.2));
    b.rect(ox + 3, 26, 6, 1, th.textSoft);
    b.rect(ox + 3, 28, 4, 1, th.textSoft);
  } else {
    b.rect(ox + 3, 24, 5, 7, '#7f9cc8');
    b.rect(ox + 3, 24, 5, 1, li('#7f9cc8', 0.4));
    b.rect(ox + 7, 24, 1, 7, sh('#7f9cc8', 0.2));
  }
  // And its trophy at the front of the right end, in front of the second screen, clear of the status light below.
  if (lead && has.trophy) trophy(b, ox + 39, 32, th);
}

/**
 * Open plan (owner, 2026-12-08: "那种才是程序员办公室的真正样式"): one bench for a row of places
 * side by side (f.seats over f.w tiles, two tiles each), drawn as a developers' bench: a deep white
 * top on graphite legs, and at every place a dark desk pad laid ready. A taken place (f.mask '1')
 * has a big monitor on a slim stand, a mechanical keyboard and mouse on the pad, and a thing or
 * two of its own (a mug, headphones, a rubber duck, a succulent, a sticky note on the monitor).
 * Its screen and status light are drawn at runtime over the place's 'sharedPlace'. What the project
 * has earned (f.tier): every taken place a second screen and then a gold keyboard; its first bench
 * (f.lead) the project's one pothos at its left end and its trophy at its right end.
 */
function sharedDesk(th, f) {
  const W = Math.max(2, f.w || 2) * T;
  const b = new PixelBuffer(W, 49);
  const top = th.deskTop;
  const leg = th.night ? '#1f2125' : '#4a4e56';
  // Top (rows 17–36), a light front panel, graphite trestle legs at the two ends.
  b.rect(0, 17, W, 20, top);
  b.rect(0, 17, W, 1, sh(top, 0.08));
  b.rect(0, 18, W, 1, li(top, 0.45));
  b.rect(0, 36, W, 1, th.deskEdge);
  b.rect(1, 37, W - 2, 4, th.night ? '#36363c' : '#e6e7ea');
  b.rect(1, 40, W - 2, 1, sh(th.night ? '#36363c' : '#e6e7ea', 0.15));
  for (const lx of [3, W - 7]) {
    b.rect(lx, 41, 4, 7, leg);
    b.rect(lx, 41, 1, 7, li(leg, 0.25));
    b.rect(lx - 2, 47, 8, 2, leg);
  }
  const seats = Math.max(1, f.seats || 1);
  const placeW = Math.max(1, Math.round((f.w || 2) / seats)) * T;
  const mask = String(f.mask || '');
  for (let p = 1; p < seats; p++) {
    const sx = p * placeW;
    b.rect(sx - 1, 19, 1, 17, sh(top, 0.08));
    b.rect(sx, 19, 1, 17, li(top, 0.5));
  }
  const rng = makeRng(f.variant || 1);
  for (let p = 0; p < seats; p++) {
    const seed = Math.floor(rng() * 1e9) + 1;
    devPlace(b, p * placeW, th, seed, mask[p] === '1', f.tier, f.lead ? { first: p === 0, last: p === seats - 1 } : null);
  }
  b.outline(th.outline);
  return { buf: b, ox: 0, oy: 24 - 49 };
}

/** Where a place's second monitor stands (sideMonitor's top-left corner): right of the first one, level with it. */
const DEV_SIDE = { x: 39, y: 5 };

/**
 * One place on a developers' bench, `ox` px from the bench's left (48 px wide, top rows 17–36), with
 * what the project has earned (`tier`, see sharedDesk); `lead` on the project's first bench: whether
 * this place is at its left end (the pothos) or its right end (the trophy).
 */
function devPlace(b, ox, th, seed, taken, tier = 0, lead = null) {
  const has = earned(tier);
  // The desk pad, laid at every place.
  const pad = th.night ? '#24262b' : '#3b3e45';
  b.rect(ox + 5, 27, 38, 9, pad);
  b.rect(ox + 4, 28, 40, 7, pad);
  b.rect(ox + 5, 27, 38, 1, li(pad, 0.18));
  // The project's pothos at the back of the bench's left end, a vine trailing over the front.
  const potted = Boolean(lead && lead.first && has.pothos);
  if (potted) pothos(b, ox + 3, 26, th, th.pot, [[-1, 18], [6, 8]]);
  if (taken) devKit(b, ox, th, seed, has, potted);
  // Its trophy at the front of the right end, in front of the second screen, clear of the status light under it.
  if (lead && lead.last && has.trophy) trophy(b, ox + 39, 35, th);
}

/**
 * What a taken place on a developers' bench has (devPlace): its monitor, keyboard and mouse, the
 * things earned (`has`), and a thing or two of its own, seeded by `seed`.
 */
function devKit(b, ox, th, seed, has, potted) {
  const r = makeRng(seed);
  // Monitor: a big screen (24×13, lit at runtime) in a thin bezel, on a slim stand.
  b.rect(ox + 10, 5, 28, 17, th.screenBezel);
  b.rect(ox + 11, 5, 26, 1, li(th.screenBezel, 0.25));
  b.rect(ox + 12, 7, 24, 13, th.screenOff);
  b.rect(ox + 23, 20, 2, 1, li(th.screenBezel, 0.3)); // the power light's place on the chin
  b.rect(ox + 22, 22, 4, 4, th.metalDark);
  b.rect(ox + 23, 22, 1, 4, li(th.metalDark, 0.25));
  b.rect(ox + 17, 25, 14, 2, th.metalDark);
  b.rect(ox + 18, 25, 12, 1, li(th.metalDark, 0.22));
  if (has.screen) sideMonitor(b, ox + DEV_SIDE.x, DEV_SIDE.y, th);
  // Mechanical keyboard: a dark case with three rows of light keycaps; the mouse beside it. At
  // 1000 tasks done, a gold case with light gold keycaps.
  const g = goldOf(th);
  const kb = '#2b2e34';
  const cap = th.night ? '#7c808a' : '#cdd0d6';
  b.rect(ox + 11, 29, 22, 5, has.gold ? g.lo : kb);
  if (has.gold) b.rect(ox + 11, 29, 22, 1, g.mid);
  for (let row = 0; row < 3; row++) for (let i = 0; i < 10; i++) b.px(ox + 12 + i * 2 + (row % 2), 30 + row, has.gold ? g.hi : cap);
  b.rect(ox + 36, 30, 3, 4, kb);
  b.px(ox + 37, 30, cap);
  // A thing or two of its own: those on the right make way for the second screen, those on the
  // left for the project's pothos (the same picks either way, so nothing else moves).
  const things = ['mug', 'headphones', 'duck', 'succulent', 'mug', 'note'];
  const first = things[Math.floor(r() * things.length)];
  const second = r() < 0.45 ? things[Math.floor(r() * things.length)] : null;
  for (const t of new Set([first, second])) {
    if (((t === 'headphones' || t === 'duck') && has.screen) || ((t === 'mug' || t === 'succulent') && potted)) continue;
    if (t === 'mug') {
      const mug = r() < 0.5 ? '#ffffff' : '#d9534f';
      b.rect(ox + 3, 22, 5, 5, mug);
      b.rect(ox + 3, 22, 5, 1, '#5b3a29'); // coffee
      b.rect(ox + 8, 23, 1, 3, mug);
    } else if (t === 'headphones') {
      b.rect(ox + 39, 20, 7, 1, '#2b2e34');
      b.rect(ox + 39, 21, 2, 4, '#2b2e34');
      b.rect(ox + 44, 21, 2, 4, '#2b2e34');
      b.rect(ox + 39, 23, 2, 2, '#5a8fd8');
      b.rect(ox + 44, 23, 2, 2, '#5a8fd8');
    } else if (t === 'duck') {
      b.rect(ox + 40, 22, 5, 4, '#f4c430');
      b.rect(ox + 42, 20, 3, 3, '#f4c430');
      b.rect(ox + 45, 21, 2, 1, '#e8772e');
      b.px(ox + 43, 21, '#2b2e34');
    } else if (t === 'succulent') {
      b.rect(ox + 3, 23, 5, 4, '#f0f0ee');
      b.rect(ox + 2, 20, 7, 3, th.plant);
      b.rect(ox + 4, 19, 3, 1, li(th.plant, 0.3));
      b.px(ox + 3, 21, th.plantDark);
      b.px(ox + 7, 21, th.plantDark);
    } else if (t === 'note') {
      b.rect(ox + 32, 6, 5, 5, '#f2d24b');
      b.rect(ox + 33, 8, 3, 1, sh('#f2d24b', 0.3));
    }
  }
}

/**
 * Open plan: a long wooden planter running down between two lounges (`h` tiles), full of leafy
 * shrubs, a divider you can see over rather than a wall. Seen from the front: the top of the box
 * with the plants all along it, and the box's front at the bottom.
 */
function planterDivider(th, h, variant) {
  const H = h * T;
  const b = new PixelBuffer(T, H + 4);
  const wood = th.wood;
  const r = makeRng(variant || 5);
  // The box: its top rim (two long sides) and, at the bottom, its front face.
  b.rect(5, 8, 14, H - 8, sh(wood, 0.25));
  b.rect(6, 8, 12, H - 16, th.night ? '#3b2f25' : '#6f5743'); // soil
  b.rect(5, 8, 1, H - 8, li(wood, 0.2));
  b.rect(18, 8, 1, H - 8, sh(wood, 0.35));
  b.rect(5, H - 8, 14, 11, wood);
  b.rect(5, H - 8, 14, 1, li(wood, 0.35));
  b.rect(5, H + 2, 14, 1, sh(wood, 0.3));
  for (let x = 8; x < 18; x += 4) b.rect(x, H - 6, 1, 7, sh(wood, 0.12));
  // Shrubs: overlapping leafy clumps all along it, a little wider than the box.
  for (let y = 4; y < H - 10; y += 6) {
    const dx = Math.floor(r() * 3) - 1;
    const c = r() < 0.5 ? th.plant : th.plantDark;
    b.rect(3 + dx, y + 2, 18, 6, c);
    b.rect(5 + dx, y, 14, 3, c);
    b.rect(7 + dx + Math.floor(r() * 6), y + 1, 3, 2, li(th.plant, 0.25));
    b.rect(4 + dx, y + 5, 3, 2, sh(c, 0.12));
  }
  b.outline(th.outline);
  return { buf: b, ox: 0, oy: -4 };
}

/**
 * Open plan (owner, 2026-12-08: "小伙伴也改成连排的吧" … "比项目里桌子长一点点宽一点点就好了", then
 * "桌面的长度和宽度再调大点，再放点绿植"): a desk for up to three buddies, seen from the front (they sit
 * behind it, facing us), a tile longer than their places at each end and deeper than a project's:
 * a warm wood top with grain (rows 6–33), a front of panels, one per buddy, under a brass line, on
 * a dark plinth; the front reaches BENCH_DROP px into the row in front. Each buddy's place
 * (f.places: its span s–e and the laptop's tile c, in tiles from the desk's left; v seeds their
 * things) has a leather pad, an open laptop seen from behind (its light drawn at runtime over the
 * 'buddyPlace') and a small thing or two; on the tile between two buddies stands a brass lamp, a
 * plant or a few books, and on each end of the desk a bigger plant. What each buddy has earned
 * (f.tiers, one for each of f.places in its order) stands on their own place (buddyThings).
 */
export const BENCH_DROP = 9;
const BENCH_H = 24 + 19 + BENCH_DROP;

function buddyBench(th, f) {
  const W = Math.max(1, f.w || 1) * T;
  const b = new PixelBuffer(W, BENCH_H);
  const top = th.woodLight;
  const front = th.wood;
  b.rect(0, 6, W, 28, top);
  b.rect(0, 6, W, 1, sh(top, 0.12));
  b.rect(0, 7, W, 1, li(top, 0.3));
  const gr = makeRng(7 + (f.w || 1));
  for (let y = 9; y < 32; y += 3) for (let x = Math.floor(gr() * 9); x < W; x += 14 + Math.floor(gr() * 12)) b.rect(x, y, 6 + Math.floor(gr() * 8), 1, sh(top, 0.07));
  b.rect(0, 33, W, 1, sh(top, 0.22));
  b.rect(0, 34, W, 13, front);
  b.rect(0, 34, W, 1, th.night ? '#9c7d45' : '#c9a35a');
  b.rect(0, 35, W, 1, sh(front, 0.2));
  const tiers = f.tiers || [];
  const places = (f.places || []).map((p, i) => ({ ...p, tier: tiers[i] || 0 })).sort((p, q) => p.s - q.s);
  for (const p of places) {
    const x0 = p.s * T + 3;
    const x1 = p.e * T - 3;
    b.rect(x0, 37, x1 - x0, 8, sh(front, 0.08));
    b.rect(x0, 37, x1 - x0, 1, sh(front, 0.2));
    b.rect(x0, 44, x1 - x0, 1, li(front, 0.15));
  }
  b.rect(1, 47, W - 2, 3, th.woodDark);
  b.rect(1, 49, W - 2, 1, sh(th.woodDark, 0.3));
  for (let i = 1; i < places.length; i++) buddyBetween(b, places[i - 1].e * T, places[i].s * T, th, places[i - 1].v + places[i].v);
  for (const p of places) if (p.c >= 0) buddyThings(b, p, th);
  // A plant on each end, two different ones; a desk closed up to its neighbour (layout.js, narrow
  // windows) has no end on that side, and no plant there.
  if (places.length) {
    const seed = places.reduce((n, p) => n + (p.v % 1000), 0);
    const left = DESK_PLANTS[seed % DESK_PLANTS.length];
    const right = DESK_PLANTS[(seed + 1 + (Math.floor(seed / 7) % (DESK_PLANTS.length - 1))) % DESK_PLANTS.length];
    const lastE = places[places.length - 1].e * T;
    if (places[0].s >= 1) deskPlant(b, left, Math.floor(places[0].s * T / 2), 31, th, -1);
    if (W - lastE >= T) deskPlant(b, right, W - Math.ceil((W - lastE) / 2), 31, th, 1);
  }
  b.outline(th.outline);
  return { buf: b, ox: 0, oy: 24 - BENCH_H + BENCH_DROP };
}

const DESK_PLANTS = ['pothos', 'snake', 'monstera', 'fern'];

/**
 * A bigger plant on the end of a buddies' desk, centred on `cx`, its pot standing on row `by` at
 * the front of the top; `side` (-1 left end, 1 right end) is where a trailing one hangs down.
 */
function deskPlant(b, kind, cx, by, th, side) {
  const leaf = th.plant;
  const dark = th.plantDark;
  const light = li(th.plant, 0.3);
  if (kind === 'pothos') {
    // A white ceramic pot; heart-shaped leaves heaped over it and vines down the desk's front.
    const pot = th.night ? '#b9b4ab' : '#f1eee8';
    b.rect(cx - 5, by - 7, 10, 7, pot);
    b.rect(cx - 5, by - 7, 10, 1, li(pot, 0.4));
    b.rect(cx + 3, by - 6, 2, 6, sh(pot, 0.12));
    for (const [dx, dy, c] of [[-7, -11, dark], [-3, -14, leaf], [2, -12, dark], [-1, -10, leaf], [5, -9, leaf], [-6, -8, leaf]]) {
      b.rect(cx + dx, by + dy, 4, 3, c);
      b.rect(cx + dx + 1, by + dy + 3, 2, 1, c);
      b.px(cx + dx + 1, by + dy, light);
    }
    const vx = cx + side * 6;
    b.rect(vx, by - 6, 1, 17, dark);
    for (let y = by - 4; y < by + 12; y += 4) b.rect(side > 0 ? vx : vx - 2, y, 3, 2, (y >> 2) % 2 ? leaf : dark);
    const wx = cx + side * 2;
    b.rect(wx, by - 1, 1, 8, dark);
    b.rect(side > 0 ? wx : wx - 2, by + 4, 3, 2, leaf);
  } else if (kind === 'snake') {
    // Terracotta pot, tall upright blades, pointed, with a light side and darker bands.
    const pot = '#c46a3f';
    b.rect(cx - 4, by - 7, 9, 7, pot);
    b.rect(cx - 5, by - 8, 11, 2, li(pot, 0.15));
    b.rect(cx + 3, by - 6, 2, 6, sh(pot, 0.2));
    for (const [dx, hh] of [[-4, 12], [-2, 18], [0, 15], [2, 20], [4, 11]]) {
      const c = dx % 4 ? leaf : dark;
      const y0 = by - 8 - hh;
      b.px(cx + dx + (dx < 0 ? 1 : 0), y0, c);
      b.rect(cx + dx, y0 + 1, 2, hh - 1, c);
      b.rect(cx + dx, y0 + 2, 1, hh - 2, li(c, 0.2));
      for (let y = y0 + 4; y < by - 9; y += 4) b.px(cx + dx + 1, y, sh(c, 0.22));
    }
  } else if (kind === 'monstera') {
    // A charcoal pot, broad split leaves on stems.
    const pot = th.night ? '#3c4047' : '#4a4f57';
    b.rect(cx - 5, by - 7, 10, 7, pot);
    b.rect(cx - 5, by - 7, 10, 1, li(pot, 0.3));
    for (const [dx, dy] of [[-8, -16], [1, -20], [-2, -12], [4, -13]]) {
      b.rect(cx + Math.sign(dx) + 0, by + dy + 4, 1, -dy - 8, dark);
      b.rect(cx + dx, by + dy, 7, 5, leaf);
      b.rect(cx + dx + 1, by + dy - 1, 5, 1, leaf);
      b.rect(cx + dx + 3, by + dy, 1, 5, light);
      b.px(cx + dx, by + dy + 2, sh(leaf, 0.3));
      b.px(cx + dx + 6, by + dy + 1, sh(leaf, 0.3));
    }
  } else {
    // A woven basket with a round, bushy fern.
    const pot = '#c9a66b';
    b.rect(cx - 5, by - 7, 10, 7, pot);
    for (let y = by - 6; y < by; y += 2) b.rect(cx - 5, y, 10, 1, sh(pot, 0.18));
    b.rect(cx - 7, by - 14, 14, 7, leaf);
    b.rect(cx - 5, by - 17, 10, 3, leaf);
    b.rect(cx - 8, by - 10, 2, 3, dark);
    b.rect(cx + 6, by - 10, 2, 3, dark);
    for (const [dx, dy] of [[-5, -15], [-1, -13], [3, -15], [-4, -10], [2, -10]]) b.rect(cx + dx, by + dy, 2, 1, light);
    for (const [dx, dy] of [[-3, -12], [1, -16], [4, -11]]) b.rect(cx + dx, by + dy, 2, 1, dark);
  }
}

/**
 * One buddy's place on their desk: a leather pad, the laptop, a small thing either side; and what
 * they have earned (p.tier): a pothos where the left thing stood, its vines trailing down the desk;
 * a second monitor (its back to us, like the laptop's) where the right thing stood, the trophy in
 * front of it; and the laptop's base in gold.
 */
function buddyThings(b, p, th) {
  const ox = p.c * T;
  const has = earned(p.tier);
  const pad = th.night ? '#3b2f2a' : '#5e4636';
  b.rect(ox + 6, 21, 36, 10, pad);
  b.rect(ox + 6, 21, 36, 1, li(pad, 0.2));
  const lid = th.night ? '#8d93a3' : '#c8ccd6';
  b.rect(ox + 14, 8, 20, 14, lid);
  b.rect(ox + 14, 8, 20, 1, li(lid, 0.3));
  b.rect(ox + 33, 9, 1, 13, sh(lid, 0.1));
  laptopBase(b, ox + 12, 22, th, has.gold);
  // No trophy among the random things (books where one was): the one a buddy earns is the only one.
  const r = makeRng(p.v || 1);
  const kinds = ['mug', 'pens', 'plant', 'frame', 'globe', 'succulent', 'books', 'mug'];
  const a = kinds[Math.floor(r() * kinds.length)];
  let c = kinds[Math.floor(r() * kinds.length)];
  if (c === a) c = kinds[(kinds.indexOf(a) + 3) % kinds.length];
  if (has.pothos) pothos(b, ox + 2, 24, th, whitePot(th), [[-1, 14], [6, 9]]);
  else smallThing(b, a, ox + 3, 30, th, p.v);
  if (has.screen) monitorBack(b, ox + 37, 7, 12, th);
  else smallThing(b, c, ox + 37, 30, th, p.v + 1);
  if (has.trophy) trophy(b, ox + 38, 32, th);
}

/** A white ceramic pot, for a pothos on a wooden desk. */
function whitePot(th) {
  return th.night ? '#bdb8ae' : '#f3f0ea';
}

/**
 * A laptop's base under its lid, seen from behind (a buddy's desk), 24 px from `x`, rows y to y + 2.
 * Gold at 1000 tasks done: its keyboard faces the buddy, behind the lid, so what shows is the base
 * itself, a gold deck under the lid, lit along its top edge, its keys glinting along it.
 */
function laptopBase(b, x, y, th, gold) {
  if (!gold) {
    b.rect(x, y, 24, 3, th.night ? '#6f7584' : '#aeb3bf');
    return;
  }
  const g = goldOf(th);
  b.rect(x, y, 24, 3, g.mid);
  b.rect(x, y, 24, 1, g.hi);
  b.rect(x, y + 2, 24, 1, g.lo);
  for (let i = 1; i < 24; i += 3) b.px(x + i, y + 1, g.hi);
}

/** On the tile between two buddies: a brass lamp, a plant or a few books. */
function buddyBetween(b, x0, x1, th, seed) {
  const mid = Math.round((x0 + x1) / 2);
  const kind = ['lamp', 'plant', 'books', 'plant'][seed % 4];
  if (kind === 'lamp') {
    const brass = '#d4a94e';
    b.rect(mid - 1, 12, 2, 15, sh(brass, 0.25));
    b.rect(mid - 4, 9, 8, 3, brass);
    b.rect(mid - 3, 9, 6, 1, li(brass, 0.35));
    b.rect(mid - 3, 26, 6, 2, sh(brass, 0.3));
  } else if (kind === 'plant') {
    b.rect(mid - 4, 21, 8, 7, th.pot);
    b.rect(mid - 4, 21, 8, 1, li(th.pot, 0.25));
    for (const [dx, hh] of [[-3, 9], [-1, 13], [1, 11], [3, 8]]) {
      b.rect(mid + dx, 21 - hh, 2, hh, dx % 2 ? th.plantDark : th.plant);
      b.px(mid + dx, 21 - hh, li(th.plant, 0.3));
    }
  } else smallThing(b, 'books', mid - 4, 29, th, seed);
}

/** A small thing standing on a desk, its bottom row at `by`. */
function smallThing(b, kind, x, by, th, v = 1) {
  if (kind === 'books') {
    const cols = ['#c0504d', '#4f81bd', '#9bbb59', '#8064a2'];
    for (let i = 0; i < 3; i++) {
      const hh = 7 + ((i * 5 + v) % 3);
      const col = cols[(i + v) % cols.length];
      b.rect(x + i * 3, by - hh, 2, hh, col);
      b.rect(x + i * 3, by - hh, 2, 1, li(col, 0.3));
    }
  } else if (kind === 'plant') {
    b.rect(x, by - 5, 6, 5, th.pot);
    b.rect(x, by - 5, 6, 1, li(th.pot, 0.25));
    b.rect(x - 1, by - 10, 8, 5, th.plant);
    b.rect(x + 1, by - 12, 4, 2, th.plant);
    b.rect(x + 4, by - 9, 2, 2, li(th.plant, 0.25));
  } else if (kind === 'succulent') {
    b.rect(x, by - 4, 6, 4, '#e8e2d6');
    b.rect(x, by - 4, 6, 1, '#f7f3ea');
    b.rect(x + 1, by - 7, 4, 3, '#7fb89a');
    b.rect(x, by - 6, 2, 2, '#6aa486');
    b.rect(x + 4, by - 6, 2, 2, '#6aa486');
    b.px(x + 2, by - 8, '#9fd0b2');
  } else if (kind === 'frame') {
    b.rect(x, by - 8, 6, 8, '#3b3330');
    b.rect(x + 1, by - 7, 4, 6, '#5a4c45');
  } else if (kind === 'globe') {
    b.rect(x + 1, by - 9, 4, 1, '#5b9bd5');
    b.rect(x, by - 8, 6, 4, '#5b9bd5');
    b.rect(x + 1, by - 4, 4, 1, '#5b9bd5');
    b.rect(x + 1, by - 7, 2, 2, '#7fb069');
    b.rect(x + 2, by - 3, 2, 2, '#8a6d3b');
    b.rect(x + 1, by - 1, 4, 1, '#8a6d3b');
  } else if (kind === 'mug') {
    const c = v % 2 ? '#ffffff' : '#d9534f';
    b.rect(x, by - 5, 4, 5, c);
    b.rect(x, by - 5, 4, 1, '#5b3a29');
    b.rect(x + 4, by - 4, 1, 3, c);
  } else if (kind === 'pens') {
    b.rect(x, by - 5, 4, 5, '#6c7480');
    b.rect(x + 1, by - 8, 1, 3, '#c0504d');
    b.rect(x + 2, by - 9, 1, 4, '#4f81bd');
  }
}

/** A buddy's place on the buddies' bench: nothing of its own to paint, just where the laptop's light goes. */
function buddyPlace() {
  return { buf: new PixelBuffer(1, 1), ox: 0, oy: 24 - BENCH_H + BENCH_DROP, logo: { x: 23, y: 13 }, kb: { x: 24, y: 26 } }; // kb: in front of the laptop
}

/**
 * A place at a shared desk: nothing of its own to paint (the bench has it), just where its screen
 * and light go, and its second monitor's screen once the project has one (`tier`, devPlace).
 */
function sharedPlace(tier = 0) {
  const screen2 = earned(tier).screen ? { screen2: sideScreenAt(DEV_SIDE.x, DEV_SIDE.y) } : {};
  return { buf: new PixelBuffer(1, 1), ox: 0, oy: 24 - 49, screen: { x: 12, y: 7, w: 24, h: 13 }, ...screen2, led: { x: 41, y: 37 }, kb: { x: 22, y: 31 } };
}

/**
 * Companion desk facing down: a wider wooden desk with a laptop seen from behind, a desk lamp and a
 * cup; what the buddy has earned (`tier`) stands in their place: a pothos where the cup stood, its
 * vines trailing over the desk's front; a second monitor (its back to us) where the lamp stood, the
 * trophy in front of it; and the laptop's base in gold.
 */
function bigDesk(th, tier = 0) {
  const has = earned(tier);
  const b = new PixelBuffer(48, 39);
  const wood = th.wood;
  b.rect(0, 12, 48, 11, th.woodLight);
  b.rect(0, 12, 48, 1, li(th.woodLight, 0.3));
  for (let x = 6; x < 48; x += 11) b.rect(x, 14, 1, 7, sh(th.woodLight, 0.06));
  b.rect(0, 23, 48, 13, wood);
  b.rect(0, 23, 48, 1, sh(wood, 0.25));
  b.rect(4, 26, 17, 7, sh(wood, 0.1));
  b.rect(27, 26, 17, 7, sh(wood, 0.1));
  b.rect(11, 29, 3, 1, li(wood, 0.35));
  b.rect(34, 29, 3, 1, li(wood, 0.35));
  b.rect(2, 36, 3, 3, th.woodDark);
  b.rect(43, 36, 3, 3, th.woodDark);
  // Laptop lid (its back faces us) and base.
  const lid = th.night ? '#8d93a3' : '#c8ccd6';
  b.rect(14, 2, 20, 13, lid);
  b.rect(14, 2, 20, 1, li(lid, 0.3));
  b.rect(33, 3, 1, 12, sh(lid, 0.1));
  laptopBase(b, 12, 15, th, has.gold);
  // Desk lamp (or the second monitor) and a cup (or the pothos).
  if (has.screen) {
    monitorBack(b, 37, 1, 9, th);
  } else {
    b.rect(40, 7, 2, 8, th.metalDark);
    b.rect(37, 4, 8, 3, '#e0b04c');
    b.rect(38, 4, 6, 1, li('#e0b04c', 0.35));
    b.rect(38, 15, 6, 2, th.metalDark);
  }
  if (has.pothos) {
    pothos(b, 4, 17, th, whitePot(th), [[-1, 14], [6, 6]]);
  } else {
    b.rect(4, 13, 5, 5, th.paper);
    b.rect(4, 13, 5, 1, '#d98a4b');
    b.rect(9, 14, 2, 2, th.paper);
  }
  if (has.trophy) trophy(b, 39, 22, th);
  b.outline(th.outline);
  return { buf: b, ox: 0, oy: 24 - 39, logo: { x: 23, y: 7 }, kb: { x: 24, y: 18 } }; // kb: in front of the laptop
}

function chairEmpty(th, facing, color) {
  const c = color || th.chair;
  const b = new PixelBuffer(24, 27);
  if (facing === 'down') {
    // High-back chair seen from the front (companion side): back above the seat.
    b.rect(5, 0, 14, 15, c);
    b.rect(6, 1, 12, 13, li(c, 0.12));
    b.rect(7, 2, 10, 1, li(c, 0.3));
    b.rect(4, 15, 16, 4, sh(c, 0.15));
    b.rect(4, 15, 16, 1, li(c, 0.06));
  } else {
    // Seen from behind: backrest in front of the seat.
    b.rect(4, 13, 16, 6, sh(c, 0.15));
    b.rect(6, 3, 12, 12, c);
    b.rect(6, 3, 12, 1, li(c, 0.3));
    b.rect(17, 4, 1, 10, sh(c, 0.12));
  }
  b.rect(11, 19, 2, 5, th.metalDark);
  b.rect(6, 24, 12, 2, th.metalDark);
  b.px(6, 26, th.metalDark);
  b.px(17, 26, th.metalDark);
  b.outline(th.outline);
  return { buf: b, ox: 0, oy: -3 };
}





/**
 * Open plan: an ergonomic office chair at a developers' bench, seen from behind, the same for
 * everyone (owner, 2026-12-08: "椅子也不行"): a graphite mesh back in a dark frame, the seat
 * cushion under it, armrests, a chrome gas lift and five-star base on dark wheels.
 */
function officeChair(th) {
  const b = new PixelBuffer(24, 31);
  officeBackrest(b, th, 1, 13);
  officeSeat(b, th, 13);
  officeArms(b, th, 10);
  officeBase(b, th, 18);
  b.outline(th.outline);
  return { buf: b, ox: 0, oy: -7 };
}

/** The same chair with someone in it: a lower back and the arms in front of them, and the base. */
function officeChairBack(th) {
  const b = new PixelBuffer(24, 31);
  officeBackrest(b, th, 10, 11);
  officeArms(b, th, 15);
  officeBase(b, th, 22);
  b.outline(th.outline);
  return { buf: b, ox: 0, oy: -7 };
}

function officeBackrest(b, th, y, h) {
  const frame = th.night ? '#1d1f23' : '#2c2f35';
  const mesh = th.night ? '#3a3e46' : '#565c67';
  b.rect(7, y, 10, 1, frame);
  b.rect(6, y + 1, 12, 1, frame);
  b.rect(5, y + 2, 14, h - 2, frame);
  b.rect(6, y + 2, 12, h - 3, mesh);
  b.rect(7, y + 1, 10, 1, li(mesh, 0.25));
  for (let x = 7; x < 18; x += 2) b.rect(x, y + 3, 1, h - 5, sh(mesh, 0.14));
  b.rect(6, y + h - 4, 12, 1, li(mesh, 0.18)); // the lumbar band
}

function officeSeat(b, th, y) {
  const seat = th.night ? '#2a2d33' : '#3d4149';
  b.rect(3, y + 1, 18, 4, seat);
  b.rect(3, y + 1, 18, 1, li(seat, 0.2));
}

function officeArms(b, th, y) {
  const arm = th.night ? '#1d1f23' : '#2c2f35';
  b.rect(1, y, 4, 2, arm);
  b.rect(19, y, 4, 2, arm);
  b.rect(2, y + 2, 2, 5, arm);
  b.rect(20, y + 2, 2, 5, arm);
}

/** Gas lift from row `y`, then a five-star base on wheels (to row 30). */
function officeBase(b, th, y) {
  const chrome = th.night ? '#6b717c' : '#a3aab5';
  const wheel = th.night ? '#16181b' : '#2c2f35';
  b.rect(11, y, 2, 26 - y, chrome);
  b.rect(11, y, 1, 26 - y, li(chrome, 0.3));
  b.rect(4, 25, 16, 2, chrome);
  b.rect(4, 25, 16, 1, li(chrome, 0.3));
  b.rect(1, 26, 4, 1, chrome);
  b.rect(19, 26, 4, 1, chrome);
  for (const x of [1, 7, 14, 20]) b.rect(x, 27, 3, 2, wheel);
}

/** Just the backrest, drawn over someone sitting facing up. */
function chairBack(th, color) {
  const c = color || th.chair;
  const b = new PixelBuffer(24, 27);
  b.rect(6, 12, 12, 10, c);
  b.rect(6, 12, 12, 1, li(c, 0.3));
  b.rect(17, 13, 1, 9, sh(c, 0.12));
  b.rect(11, 22, 2, 3, th.metalDark);
  b.rect(6, 25, 12, 2, th.metalDark);
  b.outline(th.outline);
  return { buf: b, ox: 0, oy: -3 };
}

/** Companion high-back chair, drawn behind someone facing down. */
function chairHigh(th, color) {
  const c = color || th.chair;
  const b = new PixelBuffer(24, 30);
  b.rect(3, 0, 18, 19, c);
  b.rect(4, 1, 16, 17, li(c, 0.12));
  b.rect(5, 2, 14, 1, li(c, 0.3));
  b.rect(3, 19, 18, 3, sh(c, 0.2));
  b.outline(th.outline);
  return { buf: b, ox: 0, oy: -9 };
}

function stool(th) {
  const b = new PixelBuffer(24, 24);
  const seat = '#d7a85a';
  b.rect(6, 12, 12, 4, seat);
  b.rect(6, 12, 12, 1, li(seat, 0.3));
  b.rect(6, 15, 12, 1, sh(seat, 0.15));
  b.rect(7, 16, 2, 6, th.woodDark);
  b.rect(15, 16, 2, 6, th.woodDark);
  b.rect(8, 19, 8, 1, th.woodDark);
  b.outline(th.outline);
  return { buf: b, ox: 0, oy: 0 };
}

function plant(th, tall, variant) {
  const r = makeRng(variant || 3);
  const h = tall ? 45 : 30;
  const b = new PixelBuffer(24, h);
  const pot = r() < 0.5 ? th.pot : '#e8e2d6';
  b.rect(6, h - 10, 12, 9, pot);
  b.rect(5, h - 11, 14, 2, li(pot, 0.12));
  b.rect(5, h - 11, 14, 1, li(pot, 0.3));
  b.rect(7, h - 1, 10, 1, sh(pot, 0.3));
  b.rect(16, h - 9, 1, 7, sh(pot, 0.12));
  if (tall) {
    // Bamboo-like stems with paired leaves.
    for (const x of [9, 13]) {
      b.rect(x, 4, 2, h - 15, '#7aa35a');
      for (let y = 9; y < h - 12; y += 7) b.rect(x, y, 2, 1, sh('#7aa35a', 0.2));
    }
    for (let y = 5; y < h - 13; y += 6) {
      b.rect(4, y, 6, 2, th.plant);
      b.rect(5, y - 1, 3, 1, li(th.plant, 0.2));
      b.rect(15, y + 3, 6, 2, th.plantDark);
      b.rect(16, y + 2, 3, 1, th.plant);
    }
  } else {
    b.rect(4, h - 22, 16, 12, th.plant);
    b.rect(7, h - 26, 10, 5, th.plant);
    b.rect(6, h - 18, 4, 4, th.plantDark);
    b.rect(14, h - 21, 4, 3, li(th.plant, 0.22));
    b.rect(10, h - 25, 3, 2, li(th.plant, 0.3));
    b.rect(3, h - 15, 3, 3, th.plantDark);
  }
  b.outline(th.outline);
  return { buf: b, ox: 0, oy: 24 - h };
}

function bookshelf(th, wide) {
  const w = wide ? 48 : 24;
  const b = new PixelBuffer(w, 48);
  b.rect(0, 0, w, 48, th.woodDark);
  b.rect(2, 2, w - 4, 44, th.wood);
  b.rect(2, 2, w - 4, 1, li(th.wood, 0.2));
  const colors = ['#c9584d', '#4f7cc4', '#e1b54c', '#5d9c6a', '#8b6cc0', '#e4e0d6', '#3f4a5c'];
  const r = makeRng(w * 7 + 1);
  for (const sy of [4, 18, 32]) {
    let x = 3;
    while (x < w - 4) {
      const bw = 2 + Math.floor(r() * 2);
      const bh = 8 + Math.floor(r() * 4);
      const c = colors[Math.floor(r() * colors.length)];
      const lean = r() < 0.1;
      b.rect(x, sy + 12 - bh, bw, bh, c);
      b.rect(x, sy + 12 - bh, bw, 1, li(c, 0.3)); // top of the book
      if (bw > 2) b.rect(x + 1, sy + 14 - bh, 1, 2, li(c, 0.45)); // spine label
      x += bw + (lean ? 2 : r() < 0.15 ? 1 : 0);
    }
    b.rect(2, sy + 12, w - 4, 2, th.woodDark);
    b.rect(2, sy + 12, w - 4, 1, sh(th.woodDark, 0.15));
  }
  b.outline(th.outline);
  return { buf: b, ox: 0, oy: 24 - 48 };
}

function teaBar(th) {
  const b = new PixelBuffer(72, 39);
  const counter = th.night ? '#59606e' : '#e9ecef';
  b.rect(0, 12, 72, 9, counter);
  b.rect(0, 12, 72, 1, li(counter, 0.3));
  b.rect(0, 20, 72, 1, sh(counter, 0.12));
  b.rect(0, 21, 72, 18, th.woodLight);
  for (let x = 0; x < 72; x += 18) {
    b.rect(x + 2, 24, 14, 12, sh(th.woodLight, 0.08));
    b.rect(x + 8, 29, 2, 2, li(th.woodLight, 0.35));
  }
  // Kettle, teapot, cups, canister.
  b.rect(7, 3, 11, 10, '#e7e2d8');
  b.rect(8, 3, 9, 1, li('#e7e2d8', 0.4));
  b.rect(18, 6, 3, 3, '#e7e2d8');
  b.rect(9, 1, 7, 2, '#3f4a5c');
  b.rect(27, 6, 9, 7, '#5d9c6a');
  b.rect(28, 6, 7, 1, li('#5d9c6a', 0.3));
  b.rect(30, 4, 3, 2, '#3f4a5c');
  b.rect(36, 8, 2, 2, '#5d9c6a');
  b.rect(42, 9, 5, 4, '#ffffff');
  b.rect(50, 9, 5, 4, '#ffffff');
  b.rect(43, 10, 3, 1, '#b58357');
  b.rect(58, 2, 8, 11, '#c9584d');
  b.rect(58, 2, 8, 1, li('#c9584d', 0.3));
  b.rect(60, 6, 4, 3, li('#c9584d', 0.55));
  b.outline(th.outline);
  return { buf: b, ox: 0, oy: 24 - 39, steam: { x: 12, y: 0 } };
}

function vending(th) {
  const b = new PixelBuffer(24, 45);
  const body = '#4f7cc4';
  b.rect(1, 0, 22, 45, body);
  b.rect(1, 0, 22, 1, li(body, 0.35));
  b.rect(21, 1, 2, 44, sh(body, 0.15));
  b.rect(4, 4, 12, 24, th.night ? '#cfe6ff' : '#eaf4ff');
  const snacks = ['#e1b54c', '#c9584d', '#5d9c6a', '#8b6cc0'];
  for (let row = 0; row < 5; row++) {
    for (let i = 0; i < 3; i++) b.rect(5 + i * 4 + (row % 2), 5 + row * 5, 2, 3, snacks[(row + i) % 4]);
    b.rect(4, 8 + row * 5, 12, 1, li('#9fb6d8', 0.2));
  }
  b.rect(18, 8, 3, 6, '#2f3440');
  b.px(19, 10, '#e1b54c');
  b.rect(4, 33, 12, 6, '#2f3440');
  b.rect(5, 34, 10, 1, '#4a5162');
  b.outline(th.outline);
  return { buf: b, ox: 0, oy: 24 - 45, glow: { x: 4, y: 4, w: 12, h: 24 } };
}

function arcade(th) {
  const b = new PixelBuffer(24, 45);
  const body = '#8b6cc0';
  b.rect(1, 0, 22, 45, body);
  b.rect(1, 0, 22, 5, '#e1b54c');
  b.rect(2, 1, 20, 1, li('#e1b54c', 0.35));
  b.rect(4, 7, 16, 12, '#141822');
  b.rect(1, 22, 22, 6, sh(body, 0.2));
  b.rect(6, 22, 2, 3, '#2f3440');
  b.rect(5, 21, 4, 2, '#e05a5a');
  b.rect(13, 24, 2, 2, '#e1b54c');
  b.rect(17, 24, 2, 2, '#5d9c6a');
  b.rect(3, 30, 18, 15, sh(body, 0.1));
  b.rect(9, 34, 6, 3, '#2f3440');
  b.rect(21, 6, 1, 39, sh(body, 0.15));
  b.outline(th.outline);
  return { buf: b, ox: 0, oy: 24 - 45, screen: { x: 4, y: 7, w: 16, h: 12 } };
}

function goTable(th) {
  const b = new PixelBuffer(48, 45);
  b.rect(3, 6, 42, 27, th.woodLight);
  b.rect(3, 6, 42, 1, li(th.woodLight, 0.3));
  b.rect(3, 33, 42, 6, th.wood);
  b.rect(3, 33, 42, 1, sh(th.wood, 0.15));
  b.rect(6, 39, 3, 6, th.woodDark);
  b.rect(39, 39, 3, 6, th.woodDark);
  // Board, grid and stones.
  b.rect(10, 9, 28, 21, '#e6c27a');
  b.rect(10, 9, 28, 1, li('#e6c27a', 0.3));
  for (let i = 0; i < 6; i++) {
    b.rect(12, 11 + i * 3 + (i > 2 ? 1 : 0), 24, 1, '#a07a3a');
    b.rect(12 + i * 5 - (i > 2 ? 1 : 0), 11, 1, 17, '#a07a3a');
  }
  const stones = [[17, 14, '#1f1f24'], [23, 19, '#f6f3ea'], [29, 14, '#1f1f24'], [17, 24, '#f6f3ea'], [23, 11, '#1f1f24'], [29, 24, '#1f1f24']];
  for (const [x, y, c] of stones) {
    b.rect(x - 1, y - 1, 3, 3, c);
    b.px(x - 1, y - 1, c === '#1f1f24' ? '#4a4a52' : '#ffffff');
  }
  b.outline(th.outline);
  return { buf: b, ox: 0, oy: 48 - 45 };
}

function beanBag(th, variant) {
  const colors = ['#e07b5f', '#5b8bd6', '#e1b54c', '#58a17a'];
  const c = colors[(variant || 0) % colors.length];
  const b = new PixelBuffer(24, 21);
  b.rect(3, 6, 18, 13, c);
  b.rect(5, 3, 14, 4, c);
  b.rect(6, 6, 9, 3, li(c, 0.25));
  b.rect(7, 5, 5, 1, li(c, 0.4));
  b.rect(3, 18, 18, 1, sh(c, 0.25));
  b.rect(18, 8, 2, 9, sh(c, 0.12));
  b.outline(th.outline);
  return { buf: b, ox: 0, oy: 3 };
}

function yogaMat(th) {
  const b = new PixelBuffer(48, 15);
  const m = '#7cc4b5';
  b.rect(1, 4, 39, 9, m);
  b.rect(40, 3, 6, 10, sh(m, 0.15));
  b.rect(41, 4, 4, 1, li(m, 0.2));
  b.rect(1, 4, 39, 1, li(m, 0.3));
  for (let x = 5; x < 38; x += 6) b.rect(x, 7, 2, 3, li(m, 0.15));
  b.outline(th.outline);
  return { buf: b, ox: 0, oy: 9 };
}

function highTable(th) {
  const b = new PixelBuffer(24, 36);
  b.rect(2, 3, 20, 7, th.woodLight);
  b.rect(2, 3, 20, 1, li(th.woodLight, 0.3));
  b.rect(2, 10, 20, 2, th.woodDark);
  b.rect(11, 12, 3, 19, th.metalDark);
  b.rect(12, 12, 1, 19, li(th.metalDark, 0.2));
  b.rect(6, 31, 12, 3, th.metalDark);
  b.rect(14, 0, 5, 4, '#ffffff');
  b.rect(15, 1, 3, 1, '#b58357');
  b.outline(th.outline);
  return { buf: b, ox: 0, oy: 24 - 36 };
}

function lamp(th) {
  const b = new PixelBuffer(24, 45);
  const shadeC = '#f1d18a';
  b.rect(6, 2, 12, 9, shadeC);
  b.rect(5, 9, 14, 2, shadeC);
  b.rect(7, 2, 10, 1, li(shadeC, 0.45));
  b.rect(16, 3, 2, 7, sh(shadeC, 0.12));
  b.rect(11, 11, 2, 28, th.metalDark);
  b.rect(11, 11, 1, 28, li(th.metalDark, 0.2));
  b.rect(6, 39, 12, 3, th.metalDark);
  b.outline(th.outline);
  return { buf: b, ox: 0, oy: 24 - 45, glow: { x: 12, y: 6 } };
}

/** Lobby bench: two tiles of wooden slats on dark legs (no back, so it reads from any side). */
function bench(th) {
  const b = new PixelBuffer(48, 30);
  const wood = th.woodLight;
  b.rect(2, 9, 44, 9, wood);
  for (const y of [11, 14]) b.rect(2, y, 44, 1, sh(wood, 0.12));
  b.rect(2, 9, 44, 1, li(wood, 0.35));
  b.rect(2, 18, 44, 3, th.woodDark);
  for (const x of [5, 40]) b.rect(x, 21, 3, 8, th.metalDark);
  b.outline(th.outline);
  return { buf: b, ox: 0, oy: 24 - 30 };
}

function cabinet(th) {
  const b = new PixelBuffer(24, 33);
  const body = th.night ? '#5b6170' : '#d9dde3';
  b.rect(2, 0, 20, 33, body);
  b.rect(2, 0, 20, 1, li(body, 0.3));
  b.rect(20, 1, 2, 32, sh(body, 0.1));
  for (const y of [4, 15, 26]) {
    b.rect(3, y, 17, 1, sh(body, 0.15));
    b.rect(9, y + 4, 6, 2, th.metalDark);
    b.rect(10, y + 4, 4, 1, li(th.metalDark, 0.3));
  }
  b.rect(5, 0, 6, 2, '#e1b54c');
  b.outline(th.outline);
  return { buf: b, ox: 0, oy: 24 - 33 };
}

function teamSign(th, variant, remote) {
  const b = new PixelBuffer(48, 33);
  const board = remote ? '#5f7d9c' : th.wood;
  b.rect(2, 0, 44, 16, board);
  b.rect(2, 0, 44, 1, li(board, 0.3));
  b.rect(3, 3, 40, 10, li(board, 0.12));
  b.rect(8, 16, 3, 17, th.woodDark);
  b.rect(37, 16, 3, 17, th.woodDark);
  if (remote) {
    b.rect(17, 4, 14, 8, '#cfe6ff');
    b.rect(14, 12, 20, 2, '#e7e9ee');
  } else {
    const dots = ['#c9584d', '#e1b54c', '#5d9c6a', '#4f7cc4', '#8b6cc0'];
    b.rect(19, 6, 10, 5, dots[(variant || 0) % dots.length]);
  }
  b.outline(th.outline);
  return { buf: b, ox: 0, oy: 24 - 33 };
}

function whiteboard(th) {
  const b = new PixelBuffer(48, 42);
  b.rect(3, 0, 42, 26, th.metal);
  b.rect(5, 2, 38, 22, th.night ? '#d8dbe2' : '#fbfbf8');
  // Marker strokes, a little chart and sticky notes.
  b.rect(9, 6, 14, 1, '#4f7cc4');
  b.rect(9, 10, 19, 1, '#7a8291');
  b.rect(9, 14, 11, 1, '#7a8291');
  b.rect(9, 18, 2, 3, '#5d9c6a');
  b.rect(12, 16, 2, 5, '#5d9c6a');
  b.rect(15, 17, 2, 4, '#5d9c6a');
  b.rect(31, 5, 6, 6, '#f2d36b');
  b.rect(31, 5, 6, 1, sh('#f2d36b', 0.1));
  b.rect(33, 14, 6, 6, '#9fd3b0');
  b.rect(6, 26, 36, 2, th.metalDark);
  b.rect(8, 28, 2, 13, th.metalDark);
  b.rect(38, 28, 2, 13, th.metalDark);
  b.outline(th.outline);
  return { buf: b, ox: 0, oy: 24 - 42 };
}

function waterCooler(th) {
  const b = new PixelBuffer(24, 42);
  b.rect(6, 0, 12, 13, '#a9d4ef');
  b.rect(7, 1, 4, 9, '#d6ecfa');
  b.rect(6, 12, 12, 1, sh('#a9d4ef', 0.2));
  const body = th.night ? '#c9ccd4' : '#e9ebef';
  b.rect(5, 13, 14, 27, body);
  b.rect(5, 13, 14, 1, th.night ? '#e0e2e8' : '#ffffff');
  b.rect(17, 14, 2, 26, sh(body, 0.1));
  b.rect(7, 19, 3, 3, '#5b8bd6');
  b.rect(14, 19, 3, 3, '#e07b5f');
  b.rect(8, 24, 8, 2, sh(body, 0.2));
  b.rect(6, 39, 12, 2, th.metalDark);
  b.outline(th.outline);
  return { buf: b, ox: 0, oy: 24 - 42 };
}

/** Christmas tree (1×1 footprint, tall). Lights twinkle at runtime. */
function xmasTree(th) {
  const b = new PixelBuffer(30, 51);
  const g = '#2f7a4a';
  for (let row = 0; row < 3; row++) {
    const top = 6 + row * 12;
    for (let y = 0; y < 15; y++) {
      const half = 3 + y * 0.72 + row * 2.2;
      b.rect(Math.round(15 - half), top + y, Math.round(half * 2), 1, y % 4 === 3 ? li(g, 0.12) : g);
    }
    b.rect(Math.round(15 - (3 + 14 * 0.72 + row * 2.2)), top + 14, Math.round((3 + 14 * 0.72 + row * 2.2) * 2), 1, sh(g, 0.2));
  }
  b.rect(12, 42, 6, 4, th.woodDark);
  b.rect(8, 45, 14, 6, '#c9584d');
  b.rect(8, 45, 14, 1, li('#c9584d', 0.3));
  b.rect(13, 1, 4, 5, '#f2cf4a');
  b.rect(11, 3, 8, 1, '#f2cf4a');
  b.px(14, 2, '#fff3b0');
  b.outline(th.outline);
  return { buf: b, ox: -3, oy: 24 - 51 };
}

function presents(th) {
  const b = new PixelBuffer(24, 18);
  b.rect(2, 6, 11, 11, '#c9584d');
  b.rect(2, 6, 11, 1, li('#c9584d', 0.3));
  b.rect(6, 6, 2, 11, '#f2cf4a');
  b.rect(14, 9, 9, 8, '#4f7cc4');
  b.rect(14, 9, 9, 1, li('#4f7cc4', 0.3));
  b.rect(17, 9, 2, 8, '#f6f3ea');
  b.rect(4, 3, 3, 3, '#f2cf4a');
  b.rect(8, 3, 3, 3, '#f2cf4a');
  b.outline(th.outline);
  return { buf: b, ox: 0, oy: 6 };
}


// ── Lounge pieces (owner's request, 2026-12-07: "休息区可以多放点小玩意") ──────────────────────

function coffeeBar(th) {
  const b = new PixelBuffer(72, 40);
  const top = th.night ? '#6a6460' : '#efe9df';
  const front = th.wood;
  b.rect(0, 13, 72, 8, top);
  b.rect(0, 13, 72, 1, li(top, 0.35));
  b.rect(0, 20, 72, 1, sh(top, 0.15));
  b.rect(0, 21, 72, 19, front);
  b.rect(0, 21, 72, 1, sh(front, 0.12));
  for (let x = 2; x < 70; x += 23) {
    b.rect(x, 24, 20, 13, sh(front, 0.08));
    b.rect(x + 9, 29, 2, 3, li(front, 0.3));
  }
  // Espresso machine: steel body, panel lights, two group heads with cups underneath.
  const steel = '#c3c9d1';
  b.rect(5, 0, 26, 15, steel);
  b.rect(5, 0, 26, 1, li(steel, 0.45));
  b.rect(29, 1, 2, 14, sh(steel, 0.18));
  b.rect(8, 3, 20, 3, sh(steel, 0.28));
  b.px(10, 4, '#e05a5a');
  b.px(12, 4, '#5d9c6a');
  b.rect(10, 7, 4, 3, '#3a3d44');
  b.rect(22, 7, 4, 3, '#3a3d44');
  b.rect(10, 11, 4, 3, '#ffffff');
  b.rect(22, 11, 4, 3, '#ffffff');
  b.rect(11, 12, 2, 1, '#7a4a2a');
  b.rect(23, 12, 2, 1, '#7a4a2a');
  // Grinder with beans, a stack of cups, a cookie jar.
  b.rect(36, 1, 7, 6, '#e3d9c8');
  b.rect(37, 2, 5, 4, '#6b3f22');
  b.rect(35, 7, 9, 7, '#2f3138');
  b.rect(36, 8, 2, 4, '#4a4d56');
  b.rect(49, 9, 7, 5, '#ffffff');
  b.rect(50, 6, 5, 3, '#f1ede6');
  b.rect(51, 4, 3, 2, '#ffffff');
  b.rect(60, 4, 8, 10, th.night ? '#9fb7bf' : '#d5e8ee');
  b.rect(61, 3, 6, 1, '#8a6a4a');
  b.rect(61, 8, 2, 2, '#c58b4a');
  b.rect(64, 10, 2, 2, '#c58b4a');
  b.rect(62, 11, 2, 2, '#a96f38');
  b.outline(th.outline);
  return { buf: b, ox: 0, oy: 24 - 40, steam: { x: 12, y: 8 }, steam2: { x: 24, y: 8 } };
}

function fireplace(th) {
  const b = new PixelBuffer(72, 50);
  const stone = th.night ? '#6e6a70' : '#cfc7bb';
  const brick = th.night ? '#7d4f45' : '#b9674f';
  b.rect(14, 0, 44, 16, stone);
  b.rect(14, 0, 44, 1, li(stone, 0.3));
  for (let y = 4; y < 16; y += 5) b.rect(15, y, 42, 1, sh(stone, 0.1));
  b.rect(8, 19, 56, 27, brick);
  for (let y = 21; y < 46; y += 4) {
    b.rect(8, y, 56, 1, sh(brick, 0.22));
    for (let x = 8 + ((y >> 2) % 2) * 5; x < 64; x += 10) b.rect(x, y - 3, 1, 3, sh(brick, 0.22));
  }
  b.rect(4, 15, 64, 5, th.woodDark);
  b.rect(4, 15, 64, 1, li(th.woodDark, 0.35));
  b.rect(4, 19, 64, 1, sh(th.woodDark, 0.25));
  b.rect(20, 26, 32, 18, '#1d1a1a');
  b.rect(21, 27, 30, 1, '#2c2624');
  b.rect(23, 40, 26, 3, '#4a3426');
  b.rect(26, 38, 20, 2, '#5c4130');
  b.rect(4, 44, 64, 6, stone);
  b.rect(4, 44, 64, 1, li(stone, 0.25));
  // Two candles and a little clock on the mantel.
  b.rect(10, 9, 3, 6, '#f6efe0');
  b.px(11, 8, '#f2b84a');
  b.rect(59, 9, 3, 6, '#f6efe0');
  b.px(60, 8, '#f2b84a');
  b.rect(32, 9, 8, 6, th.woodLight);
  b.rect(34, 10, 4, 4, '#f6f3ea');
  b.px(36, 11, '#3a3d44');
  b.px(36, 12, '#3a3d44');
  b.outline(th.outline);
  return { buf: b, ox: 0, oy: 24 - 50, fire: { x: 22, y: 28, w: 28, h: 12 }, mantel: { x: 4, y: 19, w: 64 } };
}

function recordPlayer(th) {
  const b = new PixelBuffer(24, 36);
  b.rect(1, 16, 22, 20, th.woodLight);
  b.rect(1, 16, 22, 1, li(th.woodLight, 0.3));
  b.rect(3, 19, 18, 13, sh(th.woodLight, 0.1));
  // Record sleeves standing in the cabinet.
  const sleeves = ['#d9534f', '#4f7cc4', '#e1b54c', '#5d9c6a', '#8b6cc0'];
  sleeves.forEach((c, i) => b.rect(4 + i * 3, 20, 2, 11, c));
  b.rect(2, 33, 3, 3, th.woodDark);
  b.rect(19, 33, 3, 3, th.woodDark);
  // Deck with the platter and tone arm.
  b.rect(0, 8, 24, 8, '#3a3537');
  b.rect(0, 8, 24, 1, li('#3a3537', 0.25));
  b.rect(3, 9, 13, 6, '#141418');
  b.rect(4, 10, 11, 4, '#232328');
  b.rect(8, 11, 3, 2, '#d9534f');
  b.rect(18, 9, 2, 2, '#c9ced6');
  b.rect(16, 11, 2, 1, '#c9ced6');
  b.rect(14, 12, 2, 1, '#c9ced6');
  // A record leaning against it.
  b.rect(17, 1, 6, 7, '#1d1d22');
  b.rect(19, 3, 2, 3, '#e1b54c');
  b.outline(th.outline);
  return { buf: b, ox: 0, oy: 24 - 36, platter: { x: 9, y: 12 } };
}

function fishTank(th) {
  const b = new PixelBuffer(48, 44);
  b.rect(2, 28, 44, 16, th.woodDark);
  b.rect(2, 28, 44, 1, li(th.woodDark, 0.25));
  b.rect(5, 31, 18, 10, sh(th.woodDark, 0.12));
  b.rect(25, 31, 18, 10, sh(th.woodDark, 0.12));
  b.rect(1, 0, 46, 28, '#2a2f38');
  const water = th.night ? '#2f6f8f' : '#86cce8';
  b.rect(3, 3, 42, 23, water);
  b.rect(3, 3, 42, 2, li(water, 0.25));
  b.rect(3, 21, 42, 5, '#e6d3a3');
  b.rect(3, 21, 42, 1, sh('#e6d3a3', 0.1));
  // Weeds, a rock, a little castle.
  for (const [x, hgt] of [[6, 12], [9, 8], [39, 13], [42, 9]]) for (let y = 0; y < hgt; y++) b.px(x + ((y >> 1) % 2), 21 - y, '#4f9d58');
  b.rect(27, 17, 6, 4, '#8b8f99');
  b.rect(28, 16, 4, 1, li('#8b8f99', 0.2));
  b.rect(15, 14, 7, 7, '#c9a27a');
  b.rect(15, 12, 2, 2, '#c9a27a');
  b.rect(20, 12, 2, 2, '#c9a27a');
  b.rect(17, 17, 3, 4, '#5a4636');
  b.outline(th.outline);
  return { buf: b, ox: 0, oy: 24 - 44, water: { x: 3, y: 5, w: 42, h: 15 } };
}

function sofa(th, variant) {
  const colors = ['#5b7fb3', '#b0654f', '#6d9a6a', '#8a6bb0'];
  const c = colors[(variant || 0) % colors.length];
  const b = new PixelBuffer(72, 32);
  b.rect(5, 0, 62, 13, sh(c, 0.06));
  b.rect(5, 0, 62, 1, li(c, 0.3));
  b.rect(26, 2, 1, 10, sh(c, 0.25));
  b.rect(46, 2, 1, 10, sh(c, 0.25));
  b.rect(0, 5, 8, 22, c);
  b.rect(64, 5, 8, 22, c);
  b.rect(0, 5, 8, 1, li(c, 0.3));
  b.rect(64, 5, 8, 1, li(c, 0.3));
  b.rect(6, 13, 60, 9, li(c, 0.1));
  b.rect(6, 13, 60, 1, li(c, 0.3));
  b.rect(26, 13, 1, 9, sh(c, 0.18));
  b.rect(46, 13, 1, 9, sh(c, 0.18));
  b.rect(4, 22, 64, 6, sh(c, 0.18));
  b.rect(6, 28, 3, 4, th.woodDark);
  b.rect(63, 28, 3, 4, th.woodDark);
  // A cushion and a folded throw.
  b.rect(9, 6, 9, 7, '#e8d9b8');
  b.rect(10, 7, 7, 1, li('#e8d9b8', 0.4));
  b.rect(52, 14, 11, 4, '#e2a65a');
  b.outline(th.outline);
  return { buf: b, ox: 0, oy: 24 - 32, sofa: true };
}

function coffeeTable(th) {
  const b = new PixelBuffer(24, 17);
  b.rect(2, 3, 20, 7, th.woodLight);
  b.rect(3, 2, 18, 1, th.woodLight);
  b.rect(2, 3, 20, 1, li(th.woodLight, 0.35));
  b.rect(2, 10, 20, 3, th.wood);
  b.rect(4, 13, 2, 4, th.woodDark);
  b.rect(18, 13, 2, 4, th.woodDark);
  b.rect(6, 4, 4, 4, '#ffffff');
  b.rect(7, 5, 2, 1, '#7a4a2a');
  b.rect(13, 5, 6, 3, '#e8e2d6');
  b.px(14, 6, '#c58b4a');
  b.px(16, 6, '#c58b4a');
  b.outline(th.outline);
  return { buf: b, ox: 0, oy: 7 };
}

function catBed(th) {
  const b = new PixelBuffer(24, 13);
  const rim = th.night ? '#5d6b82' : '#6e7f99'; // slate blue: the cat's red scarf must not vanish into it
  b.rect(3, 2, 18, 10, rim);
  b.rect(1, 4, 22, 6, rim);
  b.rect(3, 2, 18, 1, li(rim, 0.3));
  b.rect(5, 4, 14, 6, '#f1e4cf');
  b.rect(4, 5, 16, 4, '#f1e4cf');
  b.rect(6, 5, 12, 1, li('#f1e4cf', 0.4));
  b.outline(th.outline);
  return { buf: b, ox: 0, oy: 9, low: true };
}

function foosball(th) {
  const b = new PixelBuffer(48, 34);
  b.rect(2, 4, 44, 17, th.wood);
  b.rect(2, 4, 44, 1, li(th.wood, 0.3));
  b.rect(4, 6, 40, 13, '#4f9d58');
  b.rect(4, 6, 40, 1, li('#4f9d58', 0.25));
  b.rect(23, 6, 1, 13, '#e9f2e6');
  b.rect(4, 11, 2, 3, '#e9f2e6');
  b.rect(42, 11, 2, 3, '#e9f2e6');
  for (const [y, col, xs] of [[8, '#d9534f', [10, 30]], [12, '#4f7cc4', [14, 24, 34]], [16, '#d9534f', [18, 38]]]) {
    b.rect(0, y, 48, 1, '#c9ced6');
    for (const x of xs) b.rect(x, y - 1, 2, 3, col);
  }
  b.px(22, 13, '#ffffff');
  b.rect(2, 21, 44, 4, sh(th.wood, 0.15));
  b.rect(4, 25, 3, 9, th.woodDark);
  b.rect(41, 25, 3, 9, th.woodDark);
  b.outline(th.outline);
  return { buf: b, ox: 0, oy: 24 - 34 };
}

function guitar(th) {
  const b = new PixelBuffer(24, 40);
  b.rect(7, 36, 10, 2, '#2f3138');
  b.rect(11, 30, 2, 7, '#2f3138');
  const body = '#c98a4a';
  b.rect(6, 22, 12, 12, body);
  b.rect(7, 16, 10, 7, body);
  b.rect(5, 25, 14, 7, body);
  b.rect(7, 16, 10, 1, li(body, 0.3));
  b.rect(10, 22, 4, 4, '#3b2a1e');
  b.rect(9, 30, 6, 1, '#3b2a1e');
  b.rect(11, 2, 2, 17, '#5a3b26');
  b.rect(10, 0, 4, 3, '#3b2a1e');
  b.px(9, 1, '#e1b54c');
  b.px(14, 1, '#e1b54c');
  b.outline(th.outline);
  return { buf: b, ox: 0, oy: 24 - 40 };
}

/** The lounge's right-hand corner: a big potted plant (the Christmas tree stands here in December). */
function treeSpot(th) {
  const b = new PixelBuffer(48, 56);
  const pot = '#c27b5a';
  b.rect(16, 42, 16, 12, pot);
  b.rect(15, 41, 18, 3, li(pot, 0.15));
  b.rect(16, 52, 16, 2, sh(pot, 0.25));
  const leaf = th.plant;
  const dark = th.plantDark;
  const leaves = [[24, 6], [16, 12], [31, 12], [12, 20], [24, 18], [35, 21], [17, 28], [30, 29], [23, 33]];
  for (const [x, y] of leaves) {
    b.rect(x - 4, y - 3, 9, 7, dark);
    b.rect(x - 3, y - 4, 7, 7, leaf);
    b.px(x - 1, y - 2, li(leaf, 0.35));
  }
  b.rect(23, 30, 2, 12, '#6b4a2f');
  b.rect(3, 44, 9, 8, pot);
  b.rect(4, 38, 7, 7, leaf);
  b.rect(5, 37, 5, 2, li(leaf, 0.2));
  b.outline(th.outline);
  return { buf: b, ox: 0, oy: 48 - 56 };
}

/** December: the big tree for the lounge corner (lights and the star twinkle at draw time). */
function bigTree(th) {
  const b = new PixelBuffer(56, 74);
  const g = th.night ? '#2c6e45' : '#2f7a4a';
  const tiers = [[12, 14, 5], [22, 16, 9], [32, 18, 13], [44, 20, 17]];
  for (const [top, hgt, base] of tiers) {
    for (let y = 0; y < hgt; y++) {
      const half = Math.round(3 + (y / hgt) * (base + 7));
      b.rect(28 - half, top + y, half * 2, 1, y % 5 === 4 ? li(g, 0.12) : g);
    }
    const half = base + 10;
    b.rect(28 - half, top + hgt - 1, half * 2, 1, sh(g, 0.22));
  }
  // Gold garland swags.
  for (const [y0, w0] of [[24, 12], [36, 17], [49, 22]]) for (let i = -w0; i <= w0; i++) b.px(28 + i, y0 + Math.round((i * i) / (w0 * 3)), '#e8c35a');
  // Ornaments (fixed colours; the twinkle is drawn on top).
  const orn = [[22, 20, '#b8433f'], [33, 26, '#4f7cc4'], [19, 33, '#e8c35a'], [36, 38, '#b8433f'], [26, 42, '#8b6cc0'], [15, 50, '#4f7cc4'], [40, 52, '#e8c35a'], [28, 56, '#b8433f'], [21, 60, '#e8c35a'], [36, 61, '#4f7cc4']];
  for (const [x, y, c] of orn) {
    b.rect(x, y, 3, 3, c);
    b.px(x, y, li(c, 0.5));
  }
  b.rect(25, 64, 6, 6, th.woodDark);
  b.rect(24, 3, 8, 7, '#f2cf4a');
  b.rect(26, 1, 4, 11, '#f2cf4a');
  b.rect(22, 5, 12, 3, '#f2cf4a');
  b.px(27, 4, '#fff6c9');
  b.outline(th.outline);
  return { buf: b, ox: -4, oy: 48 - 74, star: { x: 28, y: 5 }, lights: orn.map(([x, y]) => [x + 1, y + 1]) };
}

function presentsPile(th) {
  const b = new PixelBuffer(56, 22);
  const boxes = [[2, 8, 14, 13, '#b3363d', '#f2cf4a'], [14, 4, 12, 17, '#4f7cc4', '#f6f3ea'], [27, 10, 12, 11, '#5d9c6a', '#b3363d'], [39, 6, 14, 15, '#e8c35a', '#b3363d']];
  for (const [x, y, w, h, c, ribbon] of boxes) {
    b.rect(x, y, w, h, c);
    b.rect(x, y, w, 1, li(c, 0.3));
    b.rect(x + Math.floor(w / 2) - 1, y, 2, h, ribbon);
    b.rect(x, y + Math.floor(h / 2), w, 1, ribbon);
    b.rect(x + Math.floor(w / 2) - 3, y - 2, 2, 2, ribbon);
    b.rect(x + Math.floor(w / 2) + 1, y - 2, 2, 2, ribbon);
  }
  b.outline(th.outline);
  return { buf: b, ox: -4, oy: 48 - 22 + 4 };
}

function poinsettia(th) {
  const b = new PixelBuffer(24, 26);
  b.rect(6, 17, 12, 8, '#c9a227');
  b.rect(5, 16, 14, 2, li('#c9a227', 0.25));
  b.rect(6, 23, 12, 2, sh('#c9a227', 0.25));
  const leaf = '#3f8a4f';
  for (const [x, y] of [[4, 11], [16, 10], [10, 14]]) b.rect(x, y, 5, 4, leaf);
  const red = '#b3333a';
  for (const [x, y] of [[9, 2], [3, 6], [15, 6], [6, 10], [13, 10], [10, 7]]) {
    b.rect(x, y, 5, 4, red);
    b.px(x + 1, y, li(red, 0.3));
  }
  b.rect(11, 8, 2, 2, '#f2cf4a');
  b.outline(th.outline);
  return { buf: b, ox: 0, oy: 24 - 26 };
}

/** A small potted tree with a round crown: two of them stand in every work area (owner, 2026-12-07). */
function pottedTree(th, variant) {
  const b = new PixelBuffer(24, 32);
  const r = makeRng((variant || 7) * 31);
  const pot = r() < 0.5 ? th.pot : '#e8e2d6';
  b.rect(8, 24, 8, 7, pot);
  b.rect(7, 23, 10, 2, li(pot, 0.15));
  b.rect(7, 23, 10, 1, li(pot, 0.3));
  b.rect(9, 30, 6, 1, sh(pot, 0.3));
  b.rect(14, 25, 1, 5, sh(pot, 0.12));
  b.rect(11, 14, 2, 9, th.woodDark);
  b.rect(11, 14, 1, 9, li(th.woodDark, 0.2));
  const leaf = th.plant;
  const dark = th.plantDark;
  const lite = li(th.plant, 0.25);
  for (const [cx, cy, rr] of [[12, 8, 7], [7, 11, 4], [17, 11, 4], [12, 4, 4]]) {
    for (let y = -rr; y <= rr; y++) for (let x = -rr; x <= rr; x++) if (x * x + y * y <= rr * rr) b.px(cx + x, cy + y, y > rr / 3 ? dark : leaf);
  }
  for (const [x, y] of [[8, 4], [14, 3], [10, 8], [16, 7], [5, 10], [12, 11]]) b.rect(x, y, 2, 1, lite);
  b.outline(th.outline);
  return { buf: b, ox: 0, oy: 24 - 32 };
}

/** December: a little potted fir, the size of a desk plant. */
function miniTree(th) {
  const b = new PixelBuffer(24, 32);
  const g = th.night ? '#2c6e45' : '#2f7a4a';
  for (const [top, half0, rows] of [[4, 1, 6], [9, 2, 7], [15, 3, 8]]) {
    for (let y = 0; y < rows; y++) {
      const half = half0 + Math.round((y / rows) * 5);
      b.rect(12 - half, top + y, half * 2, 1, y === rows - 1 ? sh(g, 0.18) : g);
    }
  }
  b.rect(11, 1, 2, 3, '#f2cf4a');
  b.rect(10, 2, 4, 1, '#f2cf4a');
  for (const [x, y, c] of [[9, 11, '#b8433f'], [14, 14, '#e8c35a'], [8, 19, '#4f7cc4'], [15, 20, '#b8433f'], [11, 17, '#e8c35a']]) b.rect(x, y, 2, 2, c);
  b.rect(9, 23, 6, 2, th.woodDark);
  b.rect(8, 25, 8, 6, th.pot);
  b.rect(8, 25, 8, 1, li(th.pot, 0.25));
  b.rect(8, 30, 8, 1, sh(th.pot, 0.2));
  b.outline(th.outline);
  return { buf: b, ox: 0, oy: 24 - 32 };
}

/** The guitar's stand when someone has the guitar in their hands. */
function guitarStand(th) {
  const b = new PixelBuffer(24, 40);
  const wood = th.night ? '#6e5540' : '#8a6a4a';
  b.rect(7, 36, 10, 2, wood);
  b.rect(11, 27, 2, 10, wood);
  b.rect(8, 27, 8, 1, wood);
  b.rect(8, 24, 1, 3, wood);
  b.rect(15, 24, 1, 3, wood);
  b.rect(7, 36, 10, 1, li(wood, 0.25));
  b.outline(th.outline);
  return { buf: b, ox: 0, oy: 24 - 40 };
}

/** A guitar held across someone's body (drawn over the character). */
export function paintHeldGuitar(th) {
  const b = new PixelBuffer(18, 12);
  const body = '#c98a4a';
  b.rect(1, 4, 7, 6, body);
  b.rect(2, 3, 5, 8, body);
  b.rect(0, 5, 9, 4, body);
  b.rect(2, 4, 2, 1, li(body, 0.35));
  b.rect(3, 6, 2, 2, '#3b2a1e');
  for (let i = 0; i < 9; i++) {
    b.px(8 + i, 5 - Math.floor(i / 2), '#5a3b26');
    b.px(8 + i, 6 - Math.floor(i / 2), '#6b4a2f');
  }
  b.rect(15, 0, 3, 2, '#3b2a1e');
  b.outline(th.outline);
  return b;
}

/** A door wreath: a ring of fir with berries and a red bow (December). */
export function paintWreath(th) {
  const b = new PixelBuffer(13, 15);
  const fir = th.night ? '#2f6a44' : '#3a7d50';
  const hi = th.night ? '#438a5c' : '#5aa070';
  for (let y = 0; y < 13; y++) for (let x = 0; x < 13; x++) {
    const d = Math.hypot(x - 6, y - 6);
    if (d <= 6.2 && d >= 3.2) b.px(x, y, (x * 3 + y * 5) % 7 === 0 ? hi : fir);
  }
  for (const [x, y] of [[2, 4], [9, 2], [10, 8], [4, 10]]) b.px(x, y, '#c4434b');
  b.rect(4, 10, 5, 3, '#a3242c');
  b.rect(3, 11, 2, 2, '#a3242c');
  b.rect(8, 11, 2, 2, '#a3242c');
  b.rect(5, 13, 1, 2, '#a3242c');
  b.rect(7, 13, 1, 2, '#a3242c');
  b.px(6, 11, '#c4434b');
  b.outline(th.outline);
  return b;
}

// ── The day's summary board (owner, 2026-12-10: 「在休息区立一块白板」) ─────────────────────────

/**
 * A whiteboard on a wheeled stand, four tiles wide and two rows deep (layout.js): an aluminium frame
 * round a white face, a marker tray under it, short legs on wheels. The writing (render.js) goes in
 * `face`; a magnet and a sticky note keep to the corners out of its way.
 */
function summaryBoard(th) {
  const W = 96;
  const H = 72;
  const b = new PixelBuffer(W, H);
  const frame = th.night ? '#9ea4ae' : '#c9ced6';
  const face = th.night ? '#d9dce3' : '#fbfbf8';
  const metal = th.night ? '#5d636d' : '#8a919c';
  // Legs (two posts), a bar between them, feet on wheels.
  for (const lx of [12, 80]) {
    b.rect(lx, 56, 4, 11, metal);
    b.rect(lx, 56, 1, 11, li(metal, 0.3));
    b.rect(lx - 6, 66, 16, 3, metal);
    b.rect(lx - 6, 66, 16, 1, li(metal, 0.25));
    b.rect(lx - 6, 69, 3, 3, th.outline);
    b.rect(lx + 7, 69, 3, 3, th.outline);
  }
  b.rect(16, 60, 64, 2, sh(metal, 0.1));
  // The board: frame, face, a soft shine across the top of the face.
  b.rect(1, 0, W - 2, 55, frame);
  b.rect(1, 0, W - 2, 1, li(frame, 0.5));
  b.rect(W - 3, 1, 2, 54, sh(frame, 0.15));
  b.rect(1, 54, W - 2, 1, sh(frame, 0.2));
  b.rect(3, 3, W - 6, 50, face);
  b.rect(3, 3, W - 6, 1, sh(face, 0.06));
  b.rect(5, 5, 30, 1, li(face, 0.6));
  // Marker tray with three markers and an eraser.
  b.rect(6, 55, W - 12, 3, frame);
  b.rect(6, 55, W - 12, 1, li(frame, 0.4));
  for (const [mx, c] of [[14, '#3f6fd1'], [22, '#d23f45'], [30, '#2f3138']]) {
    b.rect(mx, 53, 6, 2, c);
    b.px(mx + 5, 53, li(c, 0.5));
  }
  b.rect(66, 52, 12, 3, '#2f3138');
  b.rect(66, 52, 12, 1, '#e9e4da');
  // A red magnet top left, a sticky note in the top right corner.
  b.rect(5, 4, 3, 3, '#d23f45');
  b.px(5, 4, li('#d23f45', 0.5));
  b.rect(W - 12, 4, 7, 7, '#f2d36b');
  b.rect(W - 12, 10, 7, 1, sh('#f2d36b', 0.15));
  b.rect(W - 11, 6, 4, 1, sh('#f2d36b', 0.35));
  b.rect(W - 11, 8, 3, 1, sh('#f2d36b', 0.35));
  b.outline(th.outline);
  return { buf: b, ox: 0, oy: 48 - H, face: { x: 3, y: 3, w: W - 6, h: 50 }, note: { x: W - 12, w: 7 } };
}

// ── Spring Festival (owner, 2026-12-10: 「红灯笼、福字、春联、年货，每人一条红围巾」) ──────────────

const LANTERN_RED = '#d4252f';
const FESTIVE_GOLD = '#f2c14e';

/**
 * The New Year table, where the big tree stands in December (the lounge's corner, two by two): a
 * low lacquered table under a red runner with a round candy box (攒盒), a plate of mandarins piled
 * up and a fan of red envelopes.
 */
function newYearTable(th) {
  const b = new PixelBuffer(48, 50);
  const lacquer = th.night ? '#5e2a24' : '#7d3328';
  const runner = th.night ? '#a8242c' : LANTERN_RED;
  const gold = th.night ? '#d9a93f' : FESTIVE_GOLD;
  const red = th.night ? '#b3222b' : '#c8202c';
  // Table: top (seen from above), front apron, legs.
  b.rect(3, 22, 42, 14, lacquer);
  b.rect(3, 22, 42, 1, li(lacquer, 0.3));
  b.rect(3, 36, 42, 5, sh(lacquer, 0.2));
  for (const lx of [5, 40]) b.rect(lx, 41, 3, 8, sh(lacquer, 0.3));
  // The runner across the top and down the front, a gold hem with tassels.
  b.rect(14, 22, 20, 14, runner);
  b.rect(14, 36, 20, 7, runner);
  b.rect(14, 42, 20, 1, gold);
  for (const tx of [15, 19, 23, 27, 31]) b.px(tx, 43, gold);
  b.rect(14, 22, 1, 21, li(runner, 0.2));
  // Candy box (攒盒), lid off: a round red lacquer box with a gold rim, its side below, sweets inside.
  const ellipse = (cx, cy, rx, ry, c) => {
    for (let y = -ry; y <= ry; y++) {
      const half = Math.round(rx * Math.sqrt(Math.max(0, 1 - (y * y) / (ry * ry + 0.5))));
      b.rect(cx - half, cy + y, half * 2 + 1, 1, c);
    }
  };
  b.rect(4, 26, 17, 4, sh(red, 0.25));
  b.rect(4, 29, 17, 1, gold);
  ellipse(12, 25, 8, 4, gold);
  ellipse(12, 25, 7, 3, sh(red, 0.35));
  for (const [x, y, c] of [[8, 24, '#f2cf4a'], [11, 23, '#5d9c6a'], [14, 24, '#e8607a'], [10, 26, '#f6f3ea'], [15, 26, '#f08a2c'], [7, 26, '#8b6cc0']]) b.rect(x, y, 2, 2, c);
  // A plate of mandarins piled three, two and one, each with its own shade so they read apart.
  ellipse(36, 32, 9, 2, th.night ? '#c9ccd4' : '#f3f1ea');
  const orange = th.night ? '#d9822a' : '#f39a2b';
  const mandarin = (x, y) => {
    b.rect(x, y, 5, 5, orange);
    b.rect(x, y + 4, 5, 1, sh(orange, 0.3));
    b.rect(x + 4, y, 1, 5, sh(orange, 0.3));
    b.px(x + 1, y + 1, li(orange, 0.5));
  };
  for (const [x, y] of [[29, 27], [34, 27], [39, 27], [31, 23], [36, 23], [34, 19]]) mandarin(x, y);
  b.rect(36, 17, 2, 2, '#4f9a55');
  // Red envelopes fanned out on the runner, a gold mark on each.
  for (const [x, y] of [[18, 31], [21, 32], [24, 33]]) {
    b.rect(x, y, 5, 7, red);
    b.rect(x, y, 5, 1, li(red, 0.35));
    b.px(x + 2, y + 3, gold);
  }
  b.outline(th.outline);
  return { buf: b, ox: 0, oy: 48 - 50 };
}

/**
 * A red lantern (灯笼): a round red body with darker ribs, gold caps, a tassel. `big`: 13 × 22, for the
 * glass wall, the outer wall and the front door; else 7 × 12, for strings along a room's wall.
 */
export function paintLantern(th, big) {
  const w = big ? 13 : 7;
  const r = Math.floor(w / 2);
  const ry = big ? 6 : 3;
  const h = big ? 22 : 12;
  const b = new PixelBuffer(w, h);
  const red = th.night ? '#e0333b' : LANTERN_RED;
  const gold = FESTIVE_GOLD;
  const top = big ? 2 : 1;
  for (let y = 0; y <= ry * 2; y++) {
    const dy = y - ry;
    const half = Math.round(r * Math.sqrt(Math.max(0, 1 - (dy * dy) / ((ry + 0.6) * (ry + 0.6)))));
    if (half <= 0) continue;
    b.rect(r - half, top + y, half * 2 + 1, 1, red);
    b.px(r - half, top + y, li(red, 0.25));
    b.px(r + half, top + y, sh(red, 0.3));
  }
  if (big) {
    for (const x of [r - 3, r, r + 3]) b.rect(x, top + 1, 1, ry * 2 - 1, sh(red, 0.18));
    b.rect(r - 4, top + 2, 1, 3, li(red, 0.5));
  } else b.rect(r, top + 1, 1, ry * 2 - 1, sh(red, 0.18));
  const cap = big ? 5 : 3;
  b.rect(r - (cap >> 1), top - (big ? 2 : 1), cap, big ? 2 : 1, gold);
  b.rect(r - (cap >> 1), top + ry * 2 + 1, cap, 1, gold);
  // The tassel.
  const ty = top + ry * 2 + 2;
  b.rect(r, ty, 1, h - ty, gold);
  if (big) {
    b.rect(r - 1, ty + 2, 3, h - ty - 2, red);
    b.rect(r - 1, h - 1, 3, 1, gold);
  }
  b.outline(th.outline);
  return b;
}

/** The fu sign (福): a red square on its corner with a gold edge, `size` across (odd); the character itself is written by render.js. */
export function paintFuSign(th, size = 15) {
  const n = size - (size % 2 ? 0 : 1);
  const c = (n - 1) / 2;
  const b = new PixelBuffer(n, n);
  const red = th.night ? '#c9232c' : LANTERN_RED;
  for (let y = 0; y < n; y++) {
    const half = c - Math.abs(y - c);
    b.rect(c - half, y, half * 2 + 1, 1, FESTIVE_GOLD);
    if (half >= 1) b.rect(c - half + 1, y, half * 2 - 1, 1, red);
  }
  return b;
}

/**
 * A round red paper-cut (窗花) for the glass, 19 × 19: a disk with a scalloped rim, a ring of small
 * holes and a flower cut out in the middle.
 */
export function paintPaperCut(th) {
  const b = new PixelBuffer(19, 19);
  const red = th.night ? '#c9232c' : '#d8303a';
  for (let y = 0; y < 19; y++) for (let x = 0; x < 19; x++) {
    const dx = x - 9;
    const dy = y - 9;
    const d = Math.hypot(dx, dy);
    const ang = Math.atan2(dy, dx);
    if (d > 8.4 + 0.9 * Math.cos(ang * 12)) continue; // the scalloped rim
    const flower = d < 4.6 && Math.cos(ang * 5) > 0.2 && d > 1.4; // five petals
    const holes = d > 5.6 && d < 6.9 && Math.cos(ang * 10) > 0.6; // a ring of small holes
    if (flower || holes) continue;
    b.px(x, y, red);
  }
  return b;
}

/** A kumquat tree (年桔) in a red pot, by the front door at the Spring Festival. */
function kumquat(th) {
  const b = new PixelBuffer(24, 32);
  const pot = th.night ? '#9e2a2c' : '#c8343a';
  b.rect(7, 23, 10, 8, pot);
  b.rect(6, 22, 12, 2, li(pot, 0.2));
  b.rect(8, 30, 8, 1, sh(pot, 0.3));
  b.rect(10, 25, 4, 3, FESTIVE_GOLD);
  b.rect(11, 16, 2, 6, th.woodDark);
  for (const [cx, cy, r] of [[12, 9, 7], [6, 12, 4], [18, 12, 4]]) {
    for (let y = -r; y <= r; y++) for (let x = -r; x <= r; x++) if (x * x + y * y <= r * r) b.px(cx + x, cy + y, y > r / 3 ? th.plantDark : th.plant);
  }
  const orange = th.night ? '#e08a2a' : '#f6a12c';
  for (const [x, y] of [[8, 5], [14, 4], [11, 9], [16, 9], [5, 11], [19, 13], [9, 13], [14, 14]]) {
    b.rect(x, y, 2, 2, orange);
    b.px(x, y, li(orange, 0.5));
  }
  b.rect(15, 18, 3, 4, '#c8202c'); // a red envelope hung on a branch
  b.px(16, 19, FESTIVE_GOLD);
  b.outline(th.outline);
  return { buf: b, ox: 0, oy: 24 - 32 };
}

/** A couplet (春联) strip, w × h, red paper with a thin gold edge; its characters (render.js) or, when small, gold marks. */
export function paintCouplet(th, w, h, marks) {
  const b = new PixelBuffer(w, h);
  const red = th.night ? '#c9232c' : LANTERN_RED;
  b.rect(0, 0, w, h, FESTIVE_GOLD);
  b.rect(1, 1, w - 2, h - 2, red);
  if (marks) for (let y = 3; y + 3 <= h - 2; y += 5) {
    b.rect(Math.floor(w / 2) - 1, y, 3, 1, '#2a1a12');
    b.rect(Math.floor(w / 2), y + 1, 1, 2, '#2a1a12');
  }
  b.outline(th.outline);
  return b;
}

/**
 * Paint a furniture item. Returns { buf, ox, oy, ...anchors } or null for flat items drawn in
 * the background layer (carpets, rugs, floors, doors, wall art). A desk's sprite also shows what
 * its team has earned (f.tier, f.tiers, f.lead: see "What a desk has earned" above); its size and
 * anchors stay the same at every tier, but for a project's second screen (screen2).
 */
export function paintFurniture(f, th) {
  switch (f.type) {
    case 'desk':
      return deskUp(th, f.variant, f.tier, f.lead);
    case 'sharedDesk':
      return sharedDesk(th, f);
    case 'buddyBench':
      return buddyBench(th, f);
    case 'buddyPlace':
      return buddyPlace();
    case 'planterDivider':
      return planterDivider(th, f.h || 1, f.variant);
    case 'sharedPlace':
      return sharedPlace(f.tier);
    case 'bigDesk':
      return f.facing === 'down' ? bigDesk(th, f.tier) : deskUp(th, f.variant, f.tier, f.lead);
    case 'chair':
      return chairEmpty(th, f.facing, f.color);
    case 'chairBack':
      return chairBack(th, f.color);
    case 'officeChair':
      return officeChair(th);
    case 'officeChairBack':
      return officeChairBack(th);
    case 'chairHigh':
      return chairHigh(th, f.color);
    case 'stool':
      return stool(th);
    case 'plant':
      return plant(th, false, f.variant);
    case 'plantTall':
      return plant(th, true, f.variant);
    case 'bookshelf':
      return bookshelf(th, true);
    case 'bookshelfSmall':
      return bookshelf(th, false);
    case 'teaBar':
      return teaBar(th);
    case 'vending':
      return vending(th);
    case 'arcade':
      return arcade(th);
    case 'puzzleTable':
      return goTable(th);
    case 'beanBag':
      return beanBag(th, f.variant);
    case 'yogaMat':
      return yogaMat(th);
    case 'highTable':
      return highTable(th);
    case 'lamp':
      return lamp(th);
    case 'cabinet':
      return cabinet(th);
    case 'bench':
      return bench(th);
    case 'teamSign':
      return teamSign(th, f.variant, false);
    case 'remoteSign':
      return teamSign(th, f.variant, true);
    case 'whiteboard':
      return whiteboard(th);
    case 'waterCooler':
      return waterCooler(th);
    case 'xmasTree':
      return xmasTree(th);
    case 'coffeeBar':
      return coffeeBar(th);
    case 'fireplace':
      return fireplace(th);
    case 'recordPlayer':
      return recordPlayer(th);
    case 'fishTank':
      return fishTank(th);
    case 'sofa':
      return sofa(th, f.variant);
    case 'coffeeTable':
      return coffeeTable(th);
    case 'catBed':
      return catBed(th);
    case 'foosball':
      return foosball(th);
    case 'guitar':
      return guitar(th);
    case 'guitarStand':
      return guitarStand(th);
    case 'miniTree':
      return miniTree(th);
    case 'pottedTree':
      return pottedTree(th, f.variant);
    case 'treeSpot':
      return treeSpot(th);
    case 'bigTree':
      return bigTree(th);
    case 'presentsPile':
      return presentsPile(th);
    case 'poinsettia':
      return poinsettia(th);
    case 'presents':
      return presents(th);
    case 'summaryBoard':
      return summaryBoard(th);
    case 'newYearTable':
      return newYearTable(th);
    case 'kumquat':
      return kumquat(th);
    default:
      return null;
  }
}

/** Furniture types that are flat and belong to the static background. */
export const FLAT_TYPES = new Set(['carpet', 'rug', 'loungeFloor', 'loungeRug', 'roomDoor', 'nameplate', 'wallArt']);
