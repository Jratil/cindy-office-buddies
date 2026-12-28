// How the corners look (office/corners.js says what stands where): their mats, their furniture, what people there have in their hands and
// what moves while somebody uses them. Painted like office/furniture.js: 24 px a tile, seen from above and in front, light from the top
// left, one outline.

import { PixelBuffer, bufferToCanvas } from './sprites.js';
import { mixHex } from './palette.js';
import { makeRng } from '../shared/util.js';
import { CORNER_PAD_TOP } from './corners.js';
import { paintDock } from './robot.js';
import { paintSeasonTree, paintParasol, paintBikes, paintSnowman } from './openart.js';

const TILE_PX = 24;
/** A mat reaches this far (px) under its last row, so that what stands in that row stands on it. */
const MAT_UNDER = 4;
const sh = (c, t) => mixHex(c, '#000000', t);
const li = (c, t) => mixHex(c, '#ffffff', t);
/** A mat's colour in the dark theme, as the lounges' rugs do it. */
const dim = (c, th) => (th.night ? mixHex(c, '#1d1b19', 0.62) : c);
/** The colour of a thing that is a little duller at night. */
const dusk = (c, th, t = 0.18) => (th.night ? sh(c, t) : c);

/** A filled rectangle with stepped corners. */
function plate(b, x, y, w, h, r, c) {
  const cut = [[], [1], [2, 1], [3, 1, 1], [4, 2, 1, 1], [5, 3, 2, 1, 1]][Math.min(5, r)];
  for (let j = 0; j < h; j++) {
    const k = cut[Math.min(j, h - 1 - j)] || 0;
    b.rect(x + k, y + j, w - 2 * k, 1, c);
  }
}

function disc(b, cx, cy, r, c) {
  for (let y = -r; y <= r; y++) for (let x = -r; x <= r; x++) if (x * x + y * y <= r * r + r * 0.6) b.px(cx + x, cy + y, c);
}

// ── Mats ────────────────────────────────────────────────────────────────────────────────

/** Each corner stands on a mat of its own, `w` × `h` px: rubber tiles, turf, a court, a rug with the edge of an airmail letter. */
export function paintCornerMat(name, w, h, th) {
  const b = new PixelBuffer(w, h);
  const r = makeRng(w * 31 + h + name.length);
  const at = (n) => Math.floor(r() * n);
  if (name === 'gym') {
    const col = dim('#b3bac6', th);
    plate(b, 0, 0, w, h, 5, sh(col, th.night ? 0.35 : 0.3));
    plate(b, 1, 1, w - 2, h - 2, 4, col);
    for (let i = 0; i < (w * h) / 34; i++) b.px(4 + at(w - 8), 4 + at(h - 8), [li(col, 0.3), sh(col, 0.14), dim('#7f9cc8', th)][i % 3]);
    // The tiles: a seam and the light on the edge beside it.
    for (let x = 22; x < w - 4; x += 24) {
      b.rect(x, 2, 1, h - 4, sh(col, 0.13));
      b.rect(x + 1, 2, 1, h - 4, li(col, th.night ? 0.05 : 0.18));
    }
    for (let y = 22; y < h - 4; y += 24) {
      b.rect(2, y, w - 4, 1, sh(col, 0.13));
      b.rect(2, y + 1, w - 4, 1, li(col, th.night ? 0.05 : 0.18));
    }
  } else if (name === 'garden') {
    // Turf in a frame of boards.
    const board = dim('#c79f70', th);
    const col = dim('#a5c78a', th);
    plate(b, 0, 0, w, h, 3, sh(board, 0.4));
    plate(b, 1, 1, w - 2, h - 2, 2, board);
    b.rect(2, 1, w - 4, 1, li(board, 0.3));
    b.rect(1, 2, 1, h - 4, li(board, 0.2));
    b.rect(4, 4, w - 8, h - 8, sh(col, 0.22));
    b.rect(5, 5, w - 9, h - 9, col);
    for (let i = 0; i < (w * h) / 46; i++) {
      const x = 6 + at(w - 13);
      const y = 7 + at(h - 14);
      b.px(x, y, i % 3 ? sh(col, 0.12) : li(col, 0.22));
      b.px(x, y - 1, i % 3 ? sh(col, 0.06) : li(col, 0.3));
    }
    for (let i = 0; i < 9; i++) {
      const x = 10 + at(w - 20);
      const y = 10 + at(h - 20);
      for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) b.px(x + dx, y + dy, li(col, th.night ? 0.45 : 0.75));
      b.px(x, y, dim('#f0c14b', th));
    }
  } else if (name === 'tennis') {
    const col = dim('#d08e80', th);
    const line = li(col, th.night ? 0.42 : 0.72);
    plate(b, 0, 0, w, h, 4, sh(col, 0.28));
    plate(b, 1, 1, w - 2, h - 2, 3, col);
    for (let y = 6; y < h - 4; y += 4) b.rect(4, y, w - 8, 1, sh(col, 0.035));
    // The court's lines, their corners open.
    b.rect(7, 5, w - 14, 2, line);
    b.rect(7, h - 7, w - 14, 2, line);
    b.rect(5, 7, 2, h - 14, line);
    b.rect(w - 7, 7, 2, h - 14, line);
  } else {
    const col = dim('#eadfc8', th);
    plate(b, 0, 0, w, h, 3, sh(col, 0.32));
    plate(b, 1, 1, w - 2, h - 2, 2, li(col, th.night ? 0.12 : 0.55));
    // Slanted red and blue dashes all round, as on an airmail letter.
    const dash = [dim('#d4666a', th), dim('#5f8acb', th)];
    const edge = 5;
    const slant = (along, across) => {
      const k = (along + across) % 24;
      return k < 7 ? dash[0] : k >= 12 && k < 19 ? dash[1] : null;
    };
    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        if (x > edge && x < w - 1 - edge && y > edge && y < h - 1 - edge) continue;
        if (!b.alpha(x, y) || (x < 3 && y < 3) || (x > w - 4 && y < 3) || (x < 3 && y > h - 4) || (x > w - 4 && y > h - 4)) continue;
        b.px(x, y, slant(x, y));
      }
    }
    b.rect(edge + 1, edge + 1, w - 2 * edge - 2, h - 2 * edge - 2, sh(col, 0.16));
    b.rect(edge + 2, edge + 2, w - 2 * edge - 4, h - 2 * edge - 4, col);
    for (let y = edge + 6; y < h - edge - 4; y += 6) for (let x = edge + 6 + ((y - edge) % 12 ? 0 : 4); x < w - edge - 4; x += 8) b.px(x, y, sh(col, 0.13));
  }
  return b;
}

/** A yoga mat on the floor, seen from above, one end still a little rolled up. */
function paintYogaMat(w, th) {
  const col = th.night ? '#64558a' : '#a08ccb';
  const b = new PixelBuffer(w, 20);
  b.rect(1, 2, w - 6, 16, col);
  b.rect(1, 2, w - 6, 1, li(col, 0.35));
  b.rect(1, 17, w - 6, 1, sh(col, 0.2));
  b.rect(4, 5, w - 13, 1, li(col, 0.22));
  b.rect(4, 14, w - 13, 1, li(col, 0.22));
  b.rect(w - 6, 1, 4, 18, sh(col, 0.12));
  b.rect(w - 6, 1, 2, 18, li(col, 0.18));
  return b.outline(th.outline);
}

/**
 * How far from its tiles a piece is drawn (px, to the right and down): seven tiles by five are too coarse for even gaps. The second
 * treadmill has a place of its own. What stands on the floor stays on tiles nobody walks over.
 */
const SHIFT = {
  treadmill: [6, 0], weightRack: [-7, 0], gymBall: [12, 8], yoga: [7, 11],
  gardenTree: [-2, -2], gardenBench: [12, -4], gardenPots: [-4, -2], gardenBed: [0, 8],
  courtScreen: [12, 0], ballBasket: [-7, 0], sportsBag: [9, 0], tennisTable: [12, 8],
  parcelShelf: [6, -3], copier: [15, -3], parcelCart: [8, -2], packTable: [8, -2],
};
const shiftOf = (f) => (f.type === 'treadmill' && f.variant === 1 ? [11, 0] : SHIFT[f.type] || [0, 0]);

/** Where a piece stands on the floor, from the left of its picture (px): [x, width]. */
const FEET = { treadmill: [4, 40], weightRack: [2, 44], gymBall: [6, 12], gardenTree: [18, 20], gardenBench: [2, 44], gardenPots: [2, 40], wateringCan: [8, 11], courtScreen: [2, 92], tennisTable: [8, 80], ballBasket: [5, 14], sportsBag: [1, 20], parcelShelf: [6, 64], copier: [2, 44], parcelCart: [2, 20], packTable: [4, 65], robotDock: [2, 20], parasol: [6, 62], bikes: [4, 66], snowman: [11, 26] };
/** The same on the floor plan (world px): { x, y (where it touches the floor), w }. */
export function feetOf(f) {
  const [x, w] = f.type === 'gardenBed' ? [f.variant === 1 ? 2 : 9, 61] : f.type === 'seasonTree' ? [24 - Math.round(18 * f.size), Math.round(36 * f.size)] : FEET[f.type];
  const [dx, dy] = shiftOf(f);
  return { x: (f.x + (f.dx || 0)) * TILE_PX + dx + x, y: (f.y + 1) * TILE_PX + dy, w };
}

/** The mats, on the office's floor before anything that stands on it (office/render.js renderBackground), and the shadows on them. */
export function drawCornerMats(g, corners, furniture, th) {
  for (const c of corners) {
    if (c.yard) continue; // the garden in front of the door has its lawn
    const top = Math.round(CORNER_PAD_TOP * TILE_PX);
    const mat = paintCornerMat(c.name, c.w * TILE_PX - 4, c.h * TILE_PX - top + MAT_UNDER, th);
    const left = (tx) => (tx + (c.dx || 0)) * TILE_PX;
    g.drawImage(bufferToCanvas(mat), left(c.x) + 2, c.y * TILE_PX + top);
    if (c.yoga) g.drawImage(bufferToCanvas(paintYogaMat(c.yoga.w * TILE_PX - 10, th)), left(c.yoga.x) + SHIFT.yoga[0], c.yoga.y * TILE_PX + SHIFT.yoga[1]);
  }
  for (const f of furniture) {
    if (!f.nook) continue;
    g.fillStyle = th.groundShadow;
    const { x, y, w } = feetOf(f);
    g.fillRect(x, y - 2, w, 3);
  }
}

// ── The gym ─────────────────────────────────────────────────────────────────────────────

/** A treadmill from the side, its front on the left; the belt and the screen move at runtime. */
function treadmill(th) {
  const b = new PixelBuffer(48, 42);
  const body = th.night ? '#aab0bb' : '#e6e9ee';
  const dark = '#34373f';
  // The deck: the far rail, the belt, the near side.
  b.rect(8, 28, 38, 2, body);
  b.rect(8, 28, 38, 1, li(body, 0.4));
  b.rect(8, 30, 38, 6, dark);
  b.rect(8, 30, 38, 1, sh(dark, 0.3));
  b.rect(8, 36, 38, 3, body);
  b.rect(8, 38, 38, 1, sh(body, 0.18));
  b.rect(20, 37, 14, 1, '#4f9daa');
  // The motor's hood in front.
  b.rect(3, 27, 9, 12, body);
  b.rect(2, 29, 1, 9, body);
  b.rect(3, 27, 9, 1, li(body, 0.45));
  b.rect(11, 28, 1, 11, sh(body, 0.12));
  b.rect(3, 38, 9, 1, sh(body, 0.18));
  b.rect(4, 39, 4, 2, dark);
  b.rect(40, 39, 4, 2, dark);
  // The post, the handrail and the console.
  b.rect(6, 12, 3, 15, th.metalDark);
  b.rect(6, 12, 1, 15, li(th.metalDark, 0.3));
  b.rect(8, 16, 11, 2, th.metalDark);
  b.rect(8, 16, 11, 1, li(th.metalDark, 0.3));
  b.rect(16, 16, 3, 2, dark);
  b.rect(3, 4, 8, 9, dark);
  b.rect(3, 4, 8, 1, li(dark, 0.3));
  b.rect(9, 5, 1, 7, '#1c2129');
  b.outline(th.outline);
  return { buf: b, ox: 0, oy: 24 - 42, belt: { x: 9, y: 31, w: 36, h: 4 }, panel: { x: 5, y: 6, w: 4, h: 4 } };
}

/** Two shelves of dumbbells seen from their ends: bright small ones over heavy black ones. */
function weightRack(th) {
  const b = new PixelBuffer(48, 36);
  const frame = th.night ? '#4b525c' : '#6c7480';
  for (const x of [2, 43]) {
    b.rect(x, 3, 3, 30, frame);
    b.rect(x, 3, 1, 30, li(frame, 0.3));
    b.rect(x - 1, 33, 5, 2, sh(frame, 0.25));
  }
  for (const y of [11, 26]) {
    b.rect(3, y, 42, 3, frame);
    b.rect(3, y, 42, 1, li(frame, 0.35));
    b.rect(3, y + 2, 42, 1, sh(frame, 0.2));
  }
  ['#c46f8f', '#4f9daa', '#d9ac3f', '#8a72b8', '#c46f8f', '#4f9daa'].forEach((c0, i) => {
    const c = dusk(c0, th);
    const x = 7 + i * 6;
    b.rect(x, 5, 5, 6, c);
    b.rect(x + 1, 4, 3, 1, c);
    b.rect(x, 5, 5, 1, li(c, 0.35));
    b.rect(x + 2, 7, 1, 2, li(c, 0.6));
    b.rect(x + 4, 6, 1, 5, sh(c, 0.18));
  });
  for (let i = 0; i < 4; i++) {
    const x = 7 + i * 9;
    b.rect(x, 18, 8, 8, '#2f3138');
    b.rect(x + 1, 17, 6, 1, '#2f3138');
    b.rect(x + 1, 17, 5, 1, '#5a5f6a');
    b.rect(x, 18, 1, 6, '#4a4d56');
    b.rect(x + 3, 21, 2, 2, '#b9bfc8');
  }
  b.outline(th.outline);
  return { buf: b, ox: 0, oy: 24 - 36 };
}

function gymBall(th) {
  const b = new PixelBuffer(24, 23);
  const c = th.night ? '#4c8a9b' : '#6db4c7';
  disc(b, 12, 11, 10, c);
  for (let y = 1; y < 23; y++) for (let x = 0; x < 24; x++) if (b.alpha(x, y) && (x - 9) ** 2 + (y - 8) ** 2 > 104) b.px(x, y, sh(c, 0.16));
  for (const y of [7, 12, 17]) for (let x = 2; x < 22; x++) if (b.alpha(x, y) && b.alpha(x, y + 1)) b.px(x, y + (x < 5 || x > 18 ? -1 : 0), sh(c, 0.1));
  b.rect(7, 4, 4, 1, li(c, 0.6));
  b.rect(6, 5, 2, 2, li(c, 0.6));
  b.outline(th.outline);
  return { buf: b, ox: 0, oy: 1 };
}

// ── The garden ──────────────────────────────────────────────────────────────────────────

/** A raised bed: vegetables (variant 0) or flowers (1) in a box of boards, clear of the edge of the mat it stands at. */
const snowOf = (th) => (th.night ? '#b9c8d8' : '#f4f9fb');
/** A little evergreen for the winter, its foot at (`cx`, `base`), with snow on its boughs. */
function evergreen(b, cx, base, tall, half, th) {
  const [dark, mid, light] = th.night ? ['#123d2a', '#1a5036', '#256646'] : ['#1f6242', '#2a7a50', '#3b9463'];
  for (let y = 0; y < tall; y++) {
    const w = Math.max(0, Math.round(half * (0.2 + (0.8 * y) / tall) * (0.68 + 0.32 * ((y % 6) / 5))));
    b.rect(cx - w, base - tall + y, 2 * w + 1, 1, mid);
    b.rect(cx - w, base - tall + y, Math.ceil(w * 0.7), 1, light);
    if (w > 1) b.rect(cx + w - 1, base - tall + y, 2, 1, dark);
    if (y % 6 === 4 && w > 1) b.rect(cx - w + ((y / 6) | 0) % 3, base - tall + y - 1, Math.max(2, w), 2, snowOf(th));
  }
  b.rect(cx, base - tall, 1, 2, snowOf(th));
}
/** A bush of holly: red berries, and snow on top. */
function holly(b, cx, cy, r, th) {
  const [dark, mid] = th.night ? ['#123d2a', '#1f5a3c'] : ['#22623f', '#317f52'];
  disc(b, cx, cy, r, dark);
  disc(b, cx - 1, cy - 1, r - 1, mid);
  b.rect(cx - r + 1, cy - r, 2 * r - 2, 2, snowOf(th));
  b.rect(cx - r + 3, cy - r + 2, r - 2, 1, snowOf(th));
  const red = dusk('#d8403c', th, 0.12);
  for (const [x, y] of [[-3, 0], [2, 1], [-1, 3], [4, -1], [-5, 2]]) if (x * x + y * y < r * r) b.rect(cx + x, cy + y, 2, 2, red);
}

/** A bed: tomatoes and lettuce, or tulips and daisies. With `snow` evergreens, holly and roses of snow. */
function gardenBed(th, variant, snow) {
  const b = new PixelBuffer(72, 48);
  const x0 = variant === 1 ? 2 : 9;
  const W = 61;
  const wood = th.wood;
  const leaf = th.plant;
  const dark = th.plantDark;
  const soil = th.night ? '#3a2d22' : '#6b4f3a';
  // The box: the far board, the soil, the front of two boards between its posts.
  b.rect(x0 + 1, 24, W - 2, 3, sh(wood, 0.12));
  b.rect(x0 + 1, 24, W - 2, 1, li(wood, 0.3));
  b.rect(x0 + 2, 27, W - 4, 6, soil);
  b.rect(x0 + 2, 27, W - 4, 1, sh(soil, 0.25));
  for (let x = 5; x < W - 4; x += 7) b.rect(x0 + x, 29 + (x % 3), 2, 1, li(soil, 0.18));
  b.rect(x0 + 1, 33, W - 2, 12, wood);
  b.rect(x0 + 1, 33, W - 2, 1, li(wood, 0.35));
  b.rect(x0 + 1, 38, W - 2, 1, sh(wood, 0.28));
  b.rect(x0 + 1, 39, W - 2, 1, li(wood, 0.12));
  b.rect(x0 + 1, 44, W - 2, 1, sh(wood, 0.28));
  for (const [x, y] of [[10, 35], [38, 36], [20, 41], [47, 42]]) b.rect(x0 + x, y, 7, 1, sh(wood, 0.1));
  for (const x of [0, 28, W - 4]) {
    b.rect(x0 + x, 31, 4, 15, sh(wood, 0.16));
    b.rect(x0 + x, 31, 4, 1, li(wood, 0.3));
    b.rect(x0 + x, 32, 1, 13, li(wood, 0.12));
  }
  if (snow) {
    const white = snowOf(th);
    b.rect(x0 + 2, 27, W - 4, 6, white);
    if (variant === 1) {
      for (const [x, y, r] of [[10, 22, 7], [30, 20, 8], [51, 22, 7]]) holly(b, x0 + x, y, r, th);
      // Roses of snow between them.
      for (const [x, y] of [[19, 25], [40, 25], [22, 29], [43, 29], [5, 29], [57, 29]]) {
        b.rect(x0 + x - 1, y, 4, 2, dusk('#fbeef2', th));
        b.rect(x0 + x, y - 1, 2, 4, dusk('#fbeef2', th));
        b.rect(x0 + x, y, 2, 1, dusk('#e7b84a', th));
        b.rect(x0 + x, y + 3, 2, 1, dark);
      }
    } else {
      for (const [x, tall, half] of [[10, 25, 7], [31, 30, 8], [51, 23, 7]]) evergreen(b, x0 + x, 31, tall, half, th);
      for (const [x, y] of [[19, 27], [23, 29], [39, 28], [43, 27]]) b.rect(x0 + x, y, 4, 3, dusk('#b85a86', th)); // heather
    }
    // On the rim and the posts.
    b.rect(x0 + 1, 31, W - 2, 3, white);
    for (let x = 3; x < W - 5; x += 9) b.rect(x0 + x, 34, 4 + (x % 3), 1, white);
    for (const x of [0, 28, W - 4]) b.rect(x0 + x, 30, 4, 2, white);
  } else if (variant === 1) {
    // Tulips and daisies, no two neighbours alike.
    const heads = ['#d95f6c', '#f0c14b', '#f6f1e6', '#b07cc9', '#e88f5a', '#d95f6c', '#f0c14b', '#b07cc9', '#f6f1e6'].map((c) => dusk(c, th, 0.14));
    heads.forEach((c, i) => {
      const x = x0 + 5 + i * 6;
      const y = 13 + ((i * 5) % 4) - (i % 2) * 3;
      b.rect(x + 1, y + 4, 1, 26 - y, dark);
      b.rect(x - 1, y + 9, 2, 3, leaf);
      b.rect(x + 2, y + 11, 2, 3, leaf);
      if (i % 4 === 2) {
        b.rect(x, y, 3, 5, c);
        b.rect(x - 1, y + 1, 5, 3, c);
        b.rect(x, y + 1, 3, 3, dusk('#f0c14b', th));
        b.px(x - 1, y + 1, li(c, 0.4));
      } else {
        b.rect(x - 1, y + 1, 5, 4, c);
        b.px(x - 1, y, c);
        b.px(x + 1, y, c);
        b.px(x + 3, y, c);
        b.rect(x - 1, y + 1, 1, 3, li(c, 0.35));
        b.rect(x + 3, y + 2, 1, 3, sh(c, 0.16));
      }
    });
    for (let x = 4; x < W - 6; x += 5) b.rect(x0 + x, 27 + (x % 2), 4, 2, x % 3 ? leaf : dark);
  } else {
    // Tomatoes on canes, then two rows of lettuce.
    const red = dusk('#d9503f', th, 0.12);
    for (const [x, h] of [[8, 24], [21, 27]]) {
      b.rect(x0 + x, 29 - h, 1, h, dusk('#cfa76a', th));
      for (const [dx, dy, c] of [[-5, 7, leaf], [1, 4, dark], [-3, 12, dark], [2, 11, leaf], [-5, 17, leaf], [1, 17, dark], [-2, 2, leaf]]) {
        b.rect(x0 + x + dx, 29 - h + dy, 5, 4, c);
        b.px(x0 + x + dx, 29 - h + dy, li(c, 0.3));
      }
      for (const [dx, dy] of [[-4, 10], [3, 8], [-1, 15], [4, 15]]) {
        b.rect(x0 + x + dx, 29 - h + dy, 3, 3, red);
        b.px(x0 + x + dx, 29 - h + dy, li(red, 0.5));
      }
    }
    const lettuce = th.night ? '#7fae5c' : '#a4d275';
    for (const [x, y] of [[32, 23], [41, 23], [50, 23], [36, 27], [45, 27]]) {
      b.rect(x0 + x, y, 7, 4, lettuce);
      b.rect(x0 + x + 1, y - 1, 5, 1, lettuce);
      b.rect(x0 + x + 2, y - 1, 2, 1, li(lettuce, 0.4));
      b.rect(x0 + x, y + 3, 7, 1, sh(lettuce, 0.24));
      b.rect(x0 + x + 3, y + 1, 1, 2, sh(lettuce, 0.16));
      b.px(x0 + x, y, sh(lettuce, 0.1));
    }
  }
  b.outline(th.outline);
  return { buf: b, ox: 0, oy: 24 - 48 };
}

/** A lemon tree in half a barrel. */
function gardenTree(th) {
  const b = new PixelBuffer(48, 62);
  const wood = th.wood;
  const leaf = th.plant;
  const dark = th.plantDark;
  b.rect(14, 47, 20, 13, wood);
  b.rect(13, 47, 22, 9, wood);
  b.rect(13, 46, 22, 2, li(wood, 0.25));
  b.rect(15, 47, 18, 1, th.night ? '#33271d' : '#5e4633');
  for (const x of [18, 23, 28]) b.rect(x, 49, 1, 11, sh(wood, 0.16));
  for (const y of [50, 56]) b.rect(13 + (y > 55 ? 1 : 0), y, y > 55 ? 20 : 22, 2, th.metalDark);
  b.rect(33, 48, 1, 11, sh(wood, 0.28));
  b.rect(22, 30, 4, 17, th.woodDark);
  b.rect(22, 30, 1, 17, li(th.woodDark, 0.25));
  b.rect(19, 32, 3, 2, th.woodDark);
  b.rect(26, 34, 3, 2, th.woodDark);
  for (const [cx, cy, r] of [[24, 14, 11], [13, 21, 8], [35, 21, 8], [24, 25, 9]]) disc(b, cx, cy, r, leaf);
  // Shade under each clump, light on its top left.
  const inside = (x, y) => b.alpha(x, y) && y < 34;
  for (const [cx, cy, r] of [[24, 25, 9], [35, 21, 8], [13, 21, 8], [24, 14, 11]]) {
    for (let y = -r; y <= r; y++) for (let x = -r; x <= r; x++) {
      const d = x * x + y * y;
      if (d <= r * r + r * 0.6 && (x + 3) ** 2 + (y + 4) ** 2 > (r + 0.5) ** 2 && inside(cx + x, cy + y)) b.px(cx + x, cy + y, dark);
    }
  }
  const hi = li(leaf, 0.28);
  for (const [x, y] of [[18, 7], [23, 5], [15, 11], [21, 11], [27, 9], [9, 17], [13, 16], [31, 17], [36, 16], [20, 21], [26, 20]]) {
    b.rect(x, y, 3, 1, hi);
    b.px(x, y + 1, hi);
  }
  const lemon = dusk('#f2cd4e', th, 0.12);
  for (const [x, y] of [[12, 22], [20, 15], [30, 13], [36, 24], [25, 27], [17, 28]]) {
    b.rect(x, y, 3, 4, lemon);
    b.rect(x + 1, y + 4, 1, 1, lemon);
    b.px(x, y, li(lemon, 0.6));
    b.rect(x + 2, y + 1, 1, 3, sh(lemon, 0.18));
  }
  b.outline(th.outline);
  return { buf: b, ox: 4, oy: 24 - 62, lights: [[21, 9], [28, 13], [16, 17], [9, 20], [23, 20], [33, 18], [39, 22], [13, 25], [30, 26], [21, 30]] };
}

function gardenBench(th, snow) {
  const b = new PixelBuffer(48, 32);
  const wood = th.woodLight;
  const iron = th.night ? '#3f4650' : '#4e5662';
  for (const x of [3, 42]) {
    b.rect(x, 2, 3, 28, iron);
    b.rect(x, 2, 1, 28, li(iron, 0.25));
    b.rect(x - 1, 29, 5, 2, iron);
    b.rect(x - 1, 11, 5, 2, li(iron, 0.15));
  }
  for (const y of [2, 7]) {
    b.rect(1, y, 46, 4, wood);
    b.rect(1, y, 46, 1, li(wood, 0.35));
    b.rect(1, y + 3, 46, 1, sh(wood, 0.2));
  }
  for (const y of [14, 18]) {
    b.rect(1, y, 46, 4, li(wood, 0.08));
    b.rect(1, y, 46, 1, li(wood, 0.4));
  }
  b.rect(1, 21, 46, 2, sh(wood, 0.25));
  if (snow) {
    // Along the back; the seat is swept but for its ends.
    b.rect(1, 1, 46, 2, snowOf(th));
    for (const [x, w] of [[4, 6], [17, 9], [33, 5]]) b.rect(x, 3, w, 1, snowOf(th));
    for (const x of [1, 41]) b.rect(x, 13, 6, 2, snowOf(th));
  }
  b.outline(th.outline);
  return { buf: b, ox: 0, oy: 24 - 32 };
}

/** Pots of different heights: a sunflower, lavender, a round cactus. With `snow` a fir, heather, holly. */
function gardenPots(th, snow) {
  const b = new PixelBuffer(48, 54);
  const leaf = th.plant;
  const dark = th.plantDark;
  const pot = (x, y, w, h, c) => {
    b.rect(x + 1, y + 2, w - 2, h - 2, c);
    b.rect(x, y, w, 3, li(c, 0.14));
    b.rect(x, y, w, 1, li(c, 0.38));
    b.rect(x + w - 2, y + 3, 1, h - 4, sh(c, 0.16));
    b.rect(x + 1, y + h - 1, w - 2, 1, sh(c, 0.28));
  };
  if (snow) {
    evergreen(b, 9, 43, 34, 8, th);
    pot(2, 41, 14, 12, th.pot);
    const pink = dusk('#c9628f', th);
    for (const [x, y] of [[19, 34], [22, 31], [25, 33], [28, 32]]) {
      b.rect(x, y, 3, 43 - y, pink);
      b.rect(x, y, 1, 43 - y, li(pink, 0.3));
      b.rect(x, y - 1, 3, 1, snowOf(th));
    }
    b.rect(19, 39, 12, 4, leaf);
    pot(19, 43, 12, 10, '#e8e2d6');
    holly(b, 39, 38, 6, th);
    pot(34, 45, 11, 8, th.pot);
    for (const [x, y, w] of [[2, 41, 5], [24, 43, 6], [36, 45, 6]]) b.rect(x, y, w, 2, snowOf(th));
    b.outline(th.outline);
    return { buf: b, ox: -1, oy: 24 - 54 };
  }
  // The sunflower.
  const gold = dusk('#f0b93a', th, 0.12);
  b.rect(8, 15, 2, 26, dark);
  b.rect(2, 26, 6, 4, leaf);
  b.rect(3, 25, 4, 1, li(leaf, 0.25));
  b.rect(10, 31, 6, 4, leaf);
  b.rect(11, 30, 4, 1, li(leaf, 0.25));
  disc(b, 9, 10, 7, gold);
  for (const [x, y] of [[1, 6], [1, 13], [17, 6], [17, 13], [5, 2], [13, 2], [5, 18], [13, 18]]) b.rect(x, y, 1, 1, gold);
  for (const [x, y] of [[4, 6], [8, 3], [13, 4], [3, 11]]) b.rect(x, y, 2, 1, li(gold, 0.45));
  disc(b, 9, 10, 3, '#6b4128');
  b.rect(8, 8, 2, 1, '#8f5c39');
  b.px(11, 11, '#8f5c39');
  pot(2, 41, 14, 12, th.pot);
  // Lavender: a bush of spikes, the gaps between them in shade.
  const lilac = dusk('#a98ad6', th);
  const deep = sh(lilac, 0.3);
  b.rect(19, 33, 12, 5, deep);
  b.rect(19, 38, 12, 5, leaf);
  for (const [x, y] of [[19, 28], [22, 25], [25, 27], [28, 26]]) {
    b.rect(x, y, 2, 38 - y, lilac);
    b.rect(x + 2, y + 3, 1, 35 - y, deep);
    b.px(x, y, li(lilac, 0.45));
    b.px(x, y + 3, li(lilac, 0.45));
    b.px(x, y + 6, li(lilac, 0.3));
    b.rect(x, 39, 1, 4, dark);
  }
  pot(19, 43, 12, 10, '#e8e2d6');
  // The cactus, a flower on it.
  disc(b, 39, 40, 4, leaf);
  b.rect(35, 38, 9, 7, leaf);
  for (const x of [37, 40]) b.rect(x, 37, 1, 8, dark);
  b.rect(35, 38, 1, 5, li(leaf, 0.25));
  b.rect(38, 33, 3, 3, dusk('#e8839c', th));
  b.px(39, 34, dusk('#f0c14b', th));
  pot(34, 45, 11, 8, th.pot);
  b.outline(th.outline);
  return { buf: b, ox: -1, oy: 24 - 54 };
}

/** A watering can, its spout on the left; `tip`: leaning over to pour. */
export function paintCan(th, tip = false) {
  const b = new PixelBuffer(18, 15);
  const c = th.night ? '#4d8390' : '#66a7b5';
  if (tip) {
    // Leaning to the left, the rose low.
    b.rect(8, 3, 8, 7, c);
    b.rect(7, 4, 9, 5, c);
    b.rect(8, 3, 8, 1, li(c, 0.4));
    b.rect(14, 4, 1, 6, sh(c, 0.16));
    b.rect(5, 6, 3, 2, c);
    b.rect(3, 8, 3, 2, c);
    b.rect(1, 9, 3, 3, sh(c, 0.25));
    b.rect(11, 1, 5, 1, sh(c, 0.25));
    b.rect(15, 1, 2, 4, sh(c, 0.25));
    return b.outline(th.outline);
  }
  b.rect(7, 5, 8, 8, c);
  b.rect(7, 5, 8, 1, li(c, 0.45));
  b.rect(7, 6, 1, 6, li(c, 0.2));
  b.rect(13, 6, 2, 7, sh(c, 0.16));
  b.rect(7, 12, 8, 1, sh(c, 0.28));
  b.rect(5, 8, 2, 3, c);
  b.rect(3, 5, 2, 4, c);
  b.rect(1, 3, 3, 2, sh(c, 0.25));
  b.rect(8, 2, 6, 1, sh(c, 0.25)); // the handle over it
  b.rect(7, 3, 1, 2, sh(c, 0.25));
  b.rect(14, 3, 2, 2, sh(c, 0.25));
  return b.outline(th.outline);
}

function wateringCan(th) {
  const b = new PixelBuffer(24, 16);
  const can = paintCan(th);
  for (let y = 0; y < can.h; y++) for (let x = 0; x < can.w; x++) {
    const i = (y * can.w + x) * 4;
    if (can.data[i + 3]) b.data.set(can.data.subarray(i, i + 4), ((y + 1) * b.w + x + 3) * 4);
  }
  return { buf: b, ox: 0, oy: 6 };
}

// ── Table tennis ────────────────────────────────────────────────────────────────────────

/** The table, its net from front to back across the middle; the ball flies at runtime. */
function tennisTable(th) {
  const b = new PixelBuffer(96, 46);
  const top = th.night ? '#2f5c8f' : '#3f7cbd';
  const line = th.night ? '#c3d0de' : '#f4f8fc';
  const leg = th.night ? '#23262c' : '#3a3e47';
  for (const x of [11, 82]) {
    b.rect(x, 31, 3, 13, leg);
    b.rect(x, 31, 1, 13, li(leg, 0.25));
    b.rect(x - 3, 43, 9, 2, leg);
  }
  b.rect(14, 37, 68, 2, sh(leg, 0.1));
  b.rect(1, 7, 94, 22, top);
  b.rect(1, 7, 94, 1, line);
  b.rect(1, 28, 94, 1, line);
  b.rect(1, 7, 1, 22, line);
  b.rect(94, 7, 1, 22, line);
  b.rect(2, 8, 92, 1, li(top, 0.18));
  b.rect(2, 17, 92, 1, mixHex(top, line, 0.62));
  b.rect(1, 29, 94, 3, sh(top, 0.35));
  b.rect(1, 29, 94, 1, sh(top, 0.2));
  // The net, seen along its length: up from the far edge to the near one.
  b.rect(46, 1, 4, 27, mixHex(top, '#e6ebf1', 0.72));
  for (let y = 3; y < 28; y += 2) b.rect(47, y, 2, 1, mixHex(top, '#e6ebf1', 0.4));
  b.rect(46, 0, 4, 2, '#ffffff');
  b.rect(46, 26, 4, 5, leg);
  b.outline(th.outline);
  return { buf: b, ox: 0, oy: 24 - 46, play: { x: 48, y: 18 } };
}

/** A low blue screen behind the table, as wide as it, as round a court, with the score in the middle. */
function courtScreen(th) {
  const W = 96;
  const b = new PixelBuffer(W, 24);
  const c = th.night ? '#3b5878' : '#7ba3cf';
  for (const [x, x1] of [[0, W / 2], [W / 2, W]]) {
    b.rect(x + 1, 6, x1 - x - 2, 15, c);
    b.rect(x + 1, 6, x1 - x - 2, 1, li(c, 0.45));
    b.rect(x + 1, 18, x1 - x - 2, 3, sh(c, 0.16));
    b.rect(x + 1, 9, x1 - x - 2, 2, li(c, 0.22));
    for (const lx of [x + 4, x1 - 7]) b.rect(lx, 21, 3, 2, th.metalDark);
  }
  // Two flip cards.
  const mid = W / 2;
  b.rect(mid - 12, 1, 24, 14, th.night ? '#23262c' : '#343841');
  b.rect(mid - 12, 1, 24, 1, '#6a7180');
  for (const [x, col] of [[mid - 10, '#d9626b'], [mid + 1, '#4f86cc']]) {
    b.rect(x, 3, 9, 10, dusk(col, th));
    b.rect(x, 3, 9, 1, li(col, 0.35));
  }
  b.outline(th.outline);
  return { buf: b, ox: 0, oy: 0, score: [{ x: mid - 7, y: 5 }, { x: mid + 4, y: 5 }] };
}

/** A basket of balls on legs. */
function ballBasket(th) {
  const b = new PixelBuffer(24, 30);
  const wire = th.night ? '#59606c' : '#7c8593';
  for (const x of [6, 16]) b.rect(x, 18, 2, 11, wire);
  b.rect(6, 24, 12, 1, wire);
  b.rect(4, 9, 16, 10, sh(wire, 0.25));
  for (const [x, y, c] of [[5, 6, '#fbfaf6'], [9, 5, '#f0a04b'], [13, 6, '#fbfaf6'], [16, 7, '#f0a04b'], [7, 8, '#f0a04b'], [11, 8, '#fbfaf6'], [15, 9, '#fbfaf6'], [5, 10, '#fbfaf6'], [9, 10, '#fbfaf6']]) {
    const k = dusk(c, th, 0.12);
    b.rect(x, y, 3, 3, k);
    b.px(x + 2, y + 2, sh(k, 0.2));
  }
  b.rect(3, 10, 18, 1, li(wire, 0.35));
  for (let x = 4; x < 20; x += 3) b.rect(x, 11, 1, 8, wire);
  b.rect(4, 14, 16, 1, wire);
  b.rect(4, 18, 16, 1, wire);
  b.outline(th.outline);
  return { buf: b, ox: 0, oy: 24 - 30 };
}

/** A sports bag, a towel over it and a bottle beside it. */
function sportsBag(th) {
  const b = new PixelBuffer(24, 20);
  const c = dusk('#4a6f9c', th);
  const cap = dusk('#e2914c', th);
  b.rect(6, 4, 7, 1, sh(c, 0.35)); // the handles
  b.rect(5, 5, 1, 3, sh(c, 0.35));
  b.rect(13, 5, 1, 3, sh(c, 0.35));
  plate(b, 1, 7, 17, 11, 3, c);
  b.rect(3, 7, 13, 1, li(c, 0.35));
  b.rect(1, 15, 17, 2, sh(c, 0.2));
  b.rect(4, 11, 2, 3, li(c, 0.5));
  const towel = dusk('#f4efe4', th, 0.12);
  b.rect(8, 6, 6, 9, towel);
  b.rect(8, 6, 6, 1, li(towel, 0.5));
  b.rect(8, 12, 6, 1, dusk('#d9626b', th));
  b.rect(20, 10, 3, 8, th.night ? '#7fb2c4' : '#a9d6e4');
  b.rect(20, 10, 1, 7, '#e6f5fa');
  b.rect(20, 8, 3, 2, cap);
  b.outline(th.outline);
  return { buf: b, ox: 0, oy: 24 - 19 };
}

// ── The post corner ─────────────────────────────────────────────────────────────────────

const KRAFT = ['#cfa06a', '#bd8b54', '#dcb585'];

/** A parcel from the front, its top as a strip above it: tape down the middle, a label. */
function parcel(b, x, y, w, h, c, th, label = true) {
  const k = dusk(c, th);
  const tape = dusk('#eadbb9', th);
  b.rect(x, y, w, h, k);
  b.rect(x, y, w, 2, li(k, 0.25));
  b.rect(x, y + 2, w, 1, sh(k, 0.16));
  b.rect(x + w - 1, y + 2, 1, h - 2, sh(k, 0.18));
  const mid = x + Math.floor(w / 2) - 1;
  b.rect(mid, y, 2, Math.min(h, 5), tape);
  if (label && w > 8 && h > 7) {
    b.rect(x + 2, y + h - 5, 5, 3, dusk('#fbfaf5', th, 0.12));
    b.rect(x + 3, y + h - 4, 3, 1, '#8a8f99');
  }
}

function parcelShelf(th) {
  const b = new PixelBuffer(72, 56);
  const post = th.night ? '#4b525c' : '#76808d';
  const board = th.night ? '#5d6570' : '#a5aebb';
  // Back wall of the rack in shade, then what stands on each board.
  b.rect(8, 3, 60, 48, th.night ? '#23252a' : '#5d636e');
  const rows = [
    [18, [[10, 7, 13, 11, 0], [24, 10, 9, 8, 2], [34, 5, 17, 13, 1], [53, 9, 12, 9, 0]]],
    [34, [[10, 22, 19, 12, 1], [30, 25, 10, 9, 0], [41, 23, 9, 11, 2], [51, 24, 14, 10, 0]]],
    [50, [[10, 37, 14, 13, 2], [25, 39, 16, 11, 0], [43, 36, 21, 14, 1]]],
  ];
  for (const [y, list] of rows) {
    for (const [x, py, w, h, c] of list) parcel(b, x, py, w, h, KRAFT[c], th);
    b.rect(7, y, 62, 2, board);
    b.rect(7, y, 62, 1, li(board, 0.35));
  }
  // One of them in blue paper with a red string.
  b.rect(24, 10, 9, 8, dusk('#6d95cc', th));
  b.rect(24, 10, 9, 2, li('#6d95cc', 0.25));
  b.rect(28, 10, 1, 8, dusk('#d9626b', th));
  b.rect(24, 14, 9, 1, dusk('#d9626b', th));
  for (const x of [6, 67]) {
    b.rect(x, 1, 3, 54, post);
    b.rect(x, 1, 1, 54, li(post, 0.35));
  }
  b.rect(6, 1, 64, 2, post);
  b.rect(6, 1, 64, 1, li(post, 0.4));
  b.outline(th.outline);
  return { buf: b, ox: 0, oy: 24 - 56 };
}

/** The office printer: its panel on the right, a sheet coming out in the middle (at runtime), two drawers of paper. */
function copier(th) {
  const b = new PixelBuffer(48, 48);
  const body = th.night ? '#a9aeb8' : '#e8eaee';
  const dark = th.night ? '#3a3f48' : '#555c67';
  b.rect(4, 11, 40, 35, body);
  b.rect(4, 11, 1, 35, li(body, 0.4));
  b.rect(41, 11, 3, 35, sh(body, 0.12));
  // The scanner's lid and the panel beside it.
  b.rect(4, 4, 29, 7, dark);
  b.rect(4, 4, 29, 1, li(dark, 0.35));
  b.rect(6, 2, 25, 2, li(dark, 0.18));
  b.rect(33, 6, 12, 7, li(dark, 0.12));
  b.rect(33, 6, 12, 1, li(dark, 0.45));
  b.rect(35, 8, 6, 3, '#1d2433');
  b.px(42, 8, '#5d9c6a');
  b.px(42, 10, '#d9626b');
  // Where the sheets come out.
  b.rect(8, 15, 30, 9, '#24272e');
  b.rect(8, 22, 30, 2, sh(body, 0.2));
  b.rect(8, 24, 30, 1, li(body, 0.4));
  for (const y of [28, 36]) {
    b.rect(6, y, 34, 7, sh(body, 0.05));
    b.rect(6, y, 34, 1, li(body, 0.4));
    b.rect(6, y + 6, 34, 1, sh(body, 0.2));
    b.rect(17, y + 2, 12, 2, sh(body, 0.32));
    b.rect(8, y + 2, 5, 2, dusk('#6d95cc', th));
  }
  b.rect(6, 45, 5, 2, '#24272e');
  b.rect(35, 45, 5, 2, '#24272e');
  b.outline(th.outline);
  return { buf: b, ox: 0, oy: 24 - 48, panel: { x: 35, y: 8, w: 6, h: 3 }, slot: { x: 9, y: 16, w: 28, h: 6 } };
}

/** The table a parcel is opened on, the box on it open towards whoever stands behind. */
function packTable(th) {
  const b = new PixelBuffer(72, 48);
  const top = th.woodLight;
  for (const x of [5, 64]) {
    b.rect(x, 33, 3, 14, th.woodDark);
    b.rect(x, 33, 1, 14, li(th.woodDark, 0.25));
  }
  b.rect(2, 18, 68, 12, top);
  b.rect(2, 18, 68, 1, li(top, 0.4));
  for (const [x, y] of [[8, 21], [54, 26], [12, 27], [50, 22]]) b.rect(x, y, 9, 1, sh(top, 0.08));
  b.rect(2, 30, 68, 4, th.wood);
  b.rect(2, 30, 68, 1, sh(th.wood, 0.2));
  // Tape on its roll, scissors, a knife.
  b.rect(7, 20, 7, 6, dusk('#d9ac3f', th));
  b.rect(9, 22, 3, 2, sh(top, 0.35));
  b.rect(7, 20, 7, 1, li('#d9ac3f', 0.4));
  b.rect(14, 24, 3, 1, dusk('#eadbb9', th));
  b.rect(57, 24, 7, 1, '#c9ced6');
  b.rect(57, 26, 7, 1, '#c9ced6');
  b.rect(63, 23, 3, 2, dusk('#d9626b', th));
  b.rect(63, 26, 3, 2, dusk('#d9626b', th));
  // The open box: flaps out to either side, paper in it.
  const k = dusk(KRAFT[0], th);
  b.rect(26, 14, 20, 13, k);
  b.rect(26, 14, 20, 1, sh(k, 0.35));
  b.rect(26, 26, 20, 1, sh(k, 0.2));
  b.rect(45, 15, 1, 12, sh(k, 0.18));
  b.rect(21, 13, 5, 3, li(k, 0.2));
  b.rect(20, 15, 5, 2, li(k, 0.2));
  b.rect(46, 13, 5, 3, li(k, 0.12));
  b.rect(47, 15, 5, 2, li(k, 0.12));
  b.rect(35, 15, 2, 4, dusk('#eadbb9', th));
  b.rect(29, 21, 6, 4, dusk('#fbfaf5', th, 0.12));
  b.rect(30, 22, 4, 1, '#8a8f99');
  b.rect(30, 24, 3, 1, '#8a8f99');
  b.outline(th.outline);
  return { buf: b, ox: 0, oy: 24 - 48, box: { x: 36, y: 14 } };
}

/** A hand truck with three parcels on it. */
function parcelCart(th) {
  const b = new PixelBuffer(24, 46);
  const c = th.night ? '#9a4a4e' : '#cf6166';
  b.rect(5, 2, 2, 38, c);
  b.rect(17, 2, 2, 38, c);
  b.rect(5, 2, 14, 2, c);
  b.rect(5, 2, 14, 1, li(c, 0.35));
  b.rect(5, 2, 1, 38, li(c, 0.3));
  for (const y of [8, 14]) b.rect(7, y, 10, 1, sh(c, 0.15));
  parcel(b, 7, 12, 10, 8, KRAFT[2], th, false);
  parcel(b, 5, 20, 14, 9, KRAFT[1], th);
  parcel(b, 3, 29, 18, 12, KRAFT[0], th);
  b.rect(2, 41, 20, 2, sh(c, 0.2));
  for (const x of [3, 17]) {
    b.rect(x, 41, 4, 4, '#2c2f35');
    b.px(x + 1, 42, '#8a919c');
  }
  b.outline(th.outline);
  return { buf: b, ox: 0, oy: 24 - 46 };
}

/** A piece of a corner's furniture as paintFurniture gives them (office/furniture.js), or null for a type that is none. */
export function paintCornerPiece(f, th) {
  const piece = paintPiece(f, th);
  if (!piece) return null;
  const [dx, dy] = shiftOf(f);
  return { ...piece, ox: piece.ox + dx, oy: piece.oy + dy };
}

function paintPiece(f, th) {
  switch (f.type) {
    case 'treadmill':
      return treadmill(th);
    case 'weightRack':
      return weightRack(th);
    case 'gymBall':
      return gymBall(th);
    case 'gardenBed':
      return gardenBed(th, f.variant, f.snow);
    case 'gardenTree':
      return gardenTree(th);
    case 'seasonTree':
      return paintSeasonTree(f.season, f.size, th);
    case 'parasol':
      return paintParasol(th);
    case 'bikes':
      return paintBikes(th);
    case 'snowman':
      return paintSnowman(th);
    case 'gardenBench':
      return gardenBench(th, f.snow);
    case 'gardenPots':
      return gardenPots(th, f.snow);
    case 'wateringCan':
      return wateringCan(th);
    case 'tennisTable':
      return tennisTable(th);
    case 'courtScreen':
      return courtScreen(th);
    case 'ballBasket':
      return ballBasket(th);
    case 'sportsBag':
      return sportsBag(th);
    case 'parcelShelf':
      return parcelShelf(th);
    case 'copier':
      return copier(th);
    case 'packTable':
      return packTable(th);
    case 'parcelCart':
      return parcelCart(th);
    case 'robotDock':
      return paintDock(th);
    default:
      return null;
  }
}

// ── What moves, and what people have in their hands ──────────────────────────────────────

const PLACE = {
  // On the belt near the console, on the mat, in front of the dumbbells.
  'rest:corner:gym:0': { x: 1, y: -6, z: 13 },
  'rest:corner:gym:1': { x: 6, y: -6, z: 13 },
  'rest:corner:gym:2': { x: 0, y: 6, z: 10 },
  'rest:corner:gym:3': { x: 4, y: 8, z: 10 },
  // Between the beds, an arm over one; side by side on the bench.
  'rest:corner:garden:0': { x: 0, y: -6, z: 13 },
  'rest:corner:garden:1': { x: 12, y: -5, z: 10 },
  'rest:corner:garden:2': { x: -12, y: -5, z: 10 },
  // In the garden in front of the door: on its other bench, by its can.
  'rest:corner:garden:3': { x: 12, y: -5, z: 10 },
  'rest:corner:garden:4': { x: -12, y: -5, z: 10 },
  'rest:corner:garden:5': { x: 0, y: -6, z: 13 },
  // Close to the table.
  'rest:corner:tennis:0': { x: 14, y: 6, z: 13 },
  'rest:corner:tennis:1': { x: -14, y: 6, z: 13 },
  // By the printer's panel; behind the table.
  'rest:corner:post:0': { x: -12, y: -4, z: 10 },
  'rest:corner:post:1': { x: 8, y: -3, z: 10 },
  chore: { x: 0, y: -6, z: 13 }, // watering a plant at the end of a desk row, the can over its pot (office/watering.js)
};

/** How far from the middle of its tile somebody at a corner's place (its id, or 'chore') stands, and their depth (px); null: right on it. */
export const cornerStand = (place) => PLACE[place] || null;

const LIGHTS = ['#e8574f', '#5b8bd6', '#f0c14b', '#9a7fd0'];
/** Ticks a ball takes from one end of the table to the other. */
const RALLY = 8;
/** Watering: ticks pouring, of this many. */
const POUR = 26;
const POUR_OF = 38;
/** Opening a parcel: ticks rummaging in the box, then showing what was in it. */
const UNPACK_OF = 56;
const UNPACK_SHOW = 26;

/** The pose of someone at a corner's place (office/render.js poseOf), or null for one of the lounge's activities. `tick` 0: still. */
export function cornerPose(activity, facing, tick, place) {
  // Whoever stands between the garden's beds waters one a few times, then the other.
  const turned = place === 'rest:corner:garden:0' && Math.floor(tick / (3 * POUR_OF)) % 2 === 1;
  const side = (facing === 'right') !== turned ? 'right' : 'left';
  switch (activity) {
    case 'run':
      return { pose: 'walk', facing: side, frame: tick % 4 };
    case 'yoga':
      return { pose: 'lotus', facing: 'down', frame: Math.floor(tick / 28) % 2 };
    case 'lift':
      return { pose: 'press', facing: 'down', frame: tick % 14 < 7 ? 0 : 1 };
    case 'water':
      return { pose: 'chat', facing: side, frame: 0 };
    case 'pingpong':
      return { pose: 'chat', facing: side, frame: 0 };
    case 'print':
      return { pose: 'chat', facing: side, frame: Math.floor(tick / 6) % 4 };
    case 'parcel':
      return { pose: 'clap', facing: 'down', frame: tick % UNPACK_OF < UNPACK_SHOW ? 1 : (tick >> 2) & 1 };
    default:
      return null;
  }
}

/** Where the ball is: 0 at the left player to 1 at the right one, and its height over the table (px). */
export function ballAt(tick) {
  const t = tick % (2 * RALLY);
  const k = (t % RALLY) / RALLY;
  // Off the bat, over the net, down once on the other half, up to the other bat.
  const h = k < 0.7 ? 10 * (1 - k / 0.7) + 34 * (k / 0.7) * (1 - k / 0.7) : 10 * Math.sin((((k - 0.7) / 0.3) * Math.PI) / 2);
  return { x: t < RALLY ? k : 1 - k, h };
}

/** The score while two play, a point every few seconds, to eleven and over again: [left, right]. */
export function scoreAt(tick) {
  const n = Math.floor(tick / 48) % 20;
  return [Math.ceil(n * 0.55), n - Math.ceil(n * 0.55)];
}

/** Whether there are two at the table: then the ball goes. */
const playing = (r) => r.usingSpot('rest:corner:tennis:0') && r.usingSpot('rest:corner:tennis:1');

// 3 × 5 digits for the flip cards.
const DIGITS = {
  0: [7, 5, 5, 5, 7], 1: [2, 6, 2, 2, 7], 2: [7, 1, 7, 4, 7], 3: [7, 1, 7, 1, 7], 4: [5, 5, 7, 1, 1],
  5: [7, 4, 7, 1, 7], 6: [7, 4, 7, 5, 7], 7: [7, 1, 1, 2, 2], 8: [7, 5, 7, 5, 7], 9: [7, 5, 7, 1, 7],
};

function number(ctx, n, cx, y) {
  const text = String(n);
  let x = cx - Math.floor((text.length * 4 - 1) / 2);
  for (const d of text) {
    DIGITS[d].forEach((bits, j) => {
      for (let i = 0; i < 3; i++) if (bits & (4 >> i)) ctx.fillRect(x + i, y + j, 1, 1);
    });
    x += 4;
  }
}

/** What came out of the parcels, one after the other: a mug, a plant, a duck, a book. */
function paintGift(kind, th) {
  const b = new PixelBuffer(11, 12);
  if (kind === 0) {
    b.rect(2, 4, 6, 7, dusk('#f6f1e6', th, 0.1));
    b.rect(8, 6, 2, 3, dusk('#f6f1e6', th, 0.1));
    b.rect(2, 7, 6, 2, dusk('#d9626b', th));
  } else if (kind === 1) {
    b.rect(3, 7, 5, 4, th.pot);
    b.rect(2, 3, 7, 4, th.plant);
    b.rect(4, 1, 3, 2, th.plant);
    b.px(3, 3, li(th.plant, 0.35));
    b.px(6, 5, th.plantDark);
  } else if (kind === 2) {
    b.rect(2, 6, 7, 5, dusk('#f4c430', th, 0.1));
    b.rect(5, 2, 4, 4, dusk('#f4c430', th, 0.1));
    b.rect(9, 4, 1, 1, '#e8772e');
    b.px(7, 3, '#2b2e34');
  } else {
    b.rect(2, 2, 7, 9, dusk('#5f8acb', th));
    b.rect(2, 2, 1, 9, sh('#5f8acb', 0.25));
    b.rect(4, 4, 4, 1, li('#5f8acb', 0.6));
    b.rect(4, 6, 3, 1, li('#5f8acb', 0.6));
  }
  return b.outline(th.outline);
}

/** A bat held upright, 8 × 12, its red side to the front. */
function paintBat(th) {
  const b = new PixelBuffer(8, 12);
  const red = dusk('#c94a50', th, 0.12);
  b.rect(2, 1, 4, 6, red);
  b.rect(1, 2, 6, 4, red);
  b.rect(2, 1, 3, 1, li(red, 0.35));
  b.rect(1, 2, 1, 3, li(red, 0.25));
  b.rect(3, 7, 2, 4, dusk('#d3a468', th));
  return b.outline(th.outline);
}

/** A small dumbbell seen from the side, 8 × 7. */
function paintDumbbell(th) {
  const b = new PixelBuffer(8, 7);
  const c = th.night ? '#4f9daa' : '#4a98a8';
  b.rect(3, 3, 2, 1, '#c3c9d1');
  for (const x of [1, 5]) {
    b.rect(x, 1, 2, 5, c);
    b.rect(x, 1, 2, 1, li(c, 0.4));
  }
  return b.outline(th.outline);
}

/**
 * What moves on a corner's piece while it is used: the treadmill's belt and screen, a sheet out of the printer, the ball and the score, a
 * parcel's contents. `r`: the renderer (its ctx, theme, cache and usingSpot); (x, y): the piece's top left (world px). With reduced motion
 * `tick` is 0 and all stands still.
 */
export function drawCornerBits(r, f, meta, x, y, tick) {
  const { ctx, theme: th, usingSpot: using } = r;
  if (f.type === 'robotDock') {
    // Green while it charges, slowly breathing; blue while it is out.
    const inside = r.office.robot.phase === 'dock';
    ctx.globalAlpha = inside && (tick >> 4) % 2 === 0 ? 1 : 0.6;
    ctx.fillStyle = inside ? th.status.done : th.status.running;
    ctx.fillRect(x + meta.led.x, y + meta.led.y, meta.led.w, meta.led.h);
    ctx.globalAlpha = 1;
    return;
  }
  if (f.type === 'gardenTree' || f.type === 'seasonTree') {
    // December: small lights in it, a few of them dimmer by turns.
    if (r.xmas) (meta.lights || []).forEach(([lx, ly], i) => {
      ctx.globalAlpha = (i + (tick >> 3)) % 3 ? 1 : 0.45;
      ctx.fillStyle = LIGHTS[i % LIGHTS.length];
      ctx.fillRect(x + lx, y + ly, 2, 2);
    });
    ctx.globalAlpha = 1;
  } else if (f.type === 'treadmill') {
    if (!using(f.user)) return;
    const { belt, panel } = meta;
    ctx.fillStyle = '#5a5f6b';
    for (let i = 8 - ((tick * 3) % 9) - 8 + 9; i < belt.w; i += 9) ctx.fillRect(x + belt.x + belt.w - 1 - i, y + belt.y, 2, belt.h);
    ctx.fillStyle = '#7fd6c4';
    ctx.fillRect(x + panel.x, y + panel.y, panel.w, panel.h);
    ctx.fillStyle = '#1d4d4a';
    ctx.fillRect(x + panel.x + (tick >> 1) % panel.w, y + panel.y + 1, 1, 2);
  } else if (f.type === 'copier') {
    if (!using(f.user)) return;
    const { panel, slot } = meta;
    ctx.fillStyle = '#8fc4ee';
    ctx.fillRect(x + panel.x, y + panel.y, panel.w, panel.h);
    // A sheet slides out, lies on the others for a moment, and the next one comes.
    const k = tick % 28;
    const w = Math.min(slot.w - 4, 4 + k * 2);
    ctx.fillStyle = th.night ? '#b9b7b0' : '#d9d7d0';
    ctx.fillRect(x + slot.x + 2, y + slot.y + 4, slot.w - 4, 2);
    ctx.fillStyle = th.night ? '#e4e1d8' : '#ffffff';
    ctx.fillRect(x + slot.x + 2, y + slot.y + 2, w, 3);
    ctx.fillStyle = '#9aa3b2';
    if (w > 10) ctx.fillRect(x + slot.x + 5, y + slot.y + 3, w - 8, 1);
  } else if (f.type === 'courtScreen') {
    const [a, b] = playing(r) ? scoreAt(tick) : [0, 0];
    ctx.fillStyle = '#ffffff';
    number(ctx, a, x + meta.score[0].x, y + meta.score[0].y);
    number(ctx, b, x + meta.score[1].x, y + meta.score[1].y);
  } else if (f.type === 'tennisTable') {
    if (!playing(r)) return;
    const at = ballAt(tick);
    const bx = Math.round(x - 6 + at.x * 106);
    const by = y + meta.play.y;
    if (bx > x + 2 && bx < x + 92) {
      ctx.fillStyle = 'rgba(10, 20, 40, 0.35)';
      ctx.fillRect(bx, by + 2, 2, 1);
    }
    const top = Math.round(by - at.h);
    ctx.fillStyle = th.outline;
    ctx.fillRect(bx - 1, top, 4, 2);
    ctx.fillRect(bx, top - 1, 2, 4);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(bx, top, 2, 2);
  } else if (f.type === 'packTable') {
    if (!using(f.user)) return;
    const k = tick % UNPACK_OF;
    if (k >= UNPACK_SHOW) return;
    const gift = r.cache.get(`gift|${Math.floor(tick / UNPACK_OF) % 4}|${th.name}`, () => paintGift(Math.floor(tick / UNPACK_OF) % 4, th));
    if (gift) gift.draw(ctx, x + meta.box.x - 5, y + meta.box.y - 8 - Math.min(3, k) + (k > UNPACK_SHOW - 3 ? k - UNPACK_SHOW + 3 : 0));
  }
}

/** What someone has in their hands, over their sprite: (x: the middle of it, sy: its top row, world px). */
export function drawCornerHands(r, activity, facing, x, sy, tick) {
  const { ctx, theme: th } = r;
  const right = facing === 'right';
  if (activity === 'lift') {
    const d = r.cache.get(`dumbbell|${th.name}`, () => paintDumbbell(th));
    const up = tick % 14 >= 7;
    if (d) for (const s of [-1, 1]) d.draw(ctx, x + s * 10 - 4, sy + (up ? 5 : 12));
  } else if (activity === 'pingpong') {
    const bat = r.cache.get(`bat|${th.name}`, () => paintBat(th));
    if (!bat) return;
    // A swing as the ball gets there.
    const t = tick % (2 * RALLY);
    const near = playing(r) && (right ? t <= 1 || t === 2 * RALLY - 1 : Math.abs(t - RALLY) <= 1);
    bat.draw(ctx, x + (right ? 1 : -1) * (near ? 13 : 11) - 4, sy + (near ? 12 : 14));
  } else if (activity === 'water') {
    const pouring = tick % POUR_OF < POUR;
    drawCan(r, x + (right ? 1 : -1) * 11, sy + 22, right, pouring, tick);
  }
}

/** The watering can in someone's hand at (x, y), the spout away from them; pouring it leans over and drops fall from it. */
export function drawCan(r, x, y, right, pouring, tick) {
  const { ctx, theme: th } = r;
  const can = r.cache.get(`can|${pouring ? 1 : 0}|${right ? 1 : 0}|${th.name}`, () => {
    const b = paintCan(th, pouring);
    return right ? b.flipX() : b;
  });
  if (!can) return;
  const cx = Math.round(x + (right ? 1 : -1) * 3 - can.width / 2);
  can.draw(ctx, cx, Math.round(y - 5));
  if (!pouring) return;
  const rose = right ? cx + can.width - 3 : cx + 1;
  for (let i = 0; i < 4; i++) {
    const k = (tick * 2 + i * 3) % 8;
    ctx.fillStyle = i % 2 ? '#8cc8ea' : '#c4e6f8';
    ctx.fillRect(rose + ((i * 2) % 3) - (right ? 0 : 1), Math.round(y + 7 + k), 1, 2);
  }
}
