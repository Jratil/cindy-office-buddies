// Furniture sprites, painted in code into PixelBuffers (3/4 top-down view: we see top surfaces
// and south-facing fronts) on a 24 px-per-tile grid. Each painter returns { buf, ox, oy } where
// (ox, oy) is the offset from the footprint's top-left tile corner to the buffer's top-left
// pixel. Animated parts (screens, steam, lights) are drawn at runtime by render.js on top.

import { PixelBuffer } from './sprites.js';
import { mixHex } from './palette.js';
import { makeRng } from './util.js';

export const T = 24;

function sh(c, t) {
  return mixHex(c, '#000000', t);
}
function li(c, t) {
  return mixHex(c, '#ffffff', t);
}

/** Desk facing up: monitor screen faces the viewer. Screen rect returned for runtime content. */
function deskUp(th, variant) {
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
  // Monitor: bezel with a lit top edge, screen, chin, stand.
  b.rect(12, 3, 24, 17, th.screenBezel);
  b.rect(13, 3, 22, 1, li(th.screenBezel, 0.25));
  b.rect(14, 5, 20, 12, th.screenOff);
  b.rect(22, 18, 4, 1, li(th.screenBezel, 0.22));
  b.rect(22, 20, 4, 3, th.metalDark);
  b.rect(17, 23, 14, 2, th.metalDark);
  b.rect(18, 23, 12, 1, li(th.metalDark, 0.22));
  // Keyboard (two rows of keys) and mouse.
  const kb = th.night ? '#5d6070' : '#dfe2e8';
  const key = th.night ? '#7d8194' : '#c3c8d2';
  b.rect(14, 26, 19, 5, kb);
  b.rect(14, 26, 19, 1, li(kb, 0.25));
  for (let r = 0; r < 2; r++) for (let i = 0; i < 8; i++) b.px(15 + i * 2 + r, 27 + r * 2, key);
  b.rect(36, 27, 3, 4, kb);
  b.px(37, 27, key);
  // A personal item, by seed.
  const r = makeRng(variant || 1);
  const item = Math.floor(r() * 4);
  if (item === 0) {
    b.rect(3, 26, 6, 5, '#e9a35e');
    b.rect(3, 26, 6, 1, li('#e9a35e', 0.3));
    b.rect(2, 20, 8, 6, th.plant);
    b.rect(4, 18, 4, 2, th.plant);
    b.rect(2, 23, 2, 2, th.plantDark);
    b.rect(7, 21, 2, 2, li(th.plant, 0.25));
  } else if (item === 1) {
    b.rect(3, 24, 6, 6, '#ffffff');
    b.rect(3, 24, 6, 1, '#d24f4f');
    b.rect(4, 25, 4, 1, '#6b4a35');
    b.rect(9, 25, 2, 3, '#ffffff');
  } else if (item === 2) {
    b.rect(2, 25, 9, 5, th.paper);
    b.rect(3, 24, 8, 1, li(th.paper, 0.2));
    b.rect(3, 26, 6, 1, th.textSoft);
    b.rect(3, 28, 4, 1, th.textSoft);
  } else {
    b.rect(3, 24, 5, 7, '#7f9cc8');
    b.rect(3, 24, 5, 1, li('#7f9cc8', 0.4));
    b.rect(7, 24, 1, 7, sh('#7f9cc8', 0.2));
  }
  b.outline(th.outline);
  return { buf: b, ox: 0, oy: 24 - 45, screen: { x: 14, y: 5, w: 20, h: 12 }, led: { x: 41, y: 36 } };
}

/** Companion desk facing down: a wider wooden desk with a laptop seen from behind. */
function bigDesk(th) {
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
  b.rect(12, 15, 24, 3, th.night ? '#6f7584' : '#aeb3bf');
  // Desk lamp and a cup.
  b.rect(40, 7, 2, 8, th.metalDark);
  b.rect(37, 4, 8, 3, '#e0b04c');
  b.rect(38, 4, 6, 1, li('#e0b04c', 0.35));
  b.rect(38, 15, 6, 2, th.metalDark);
  b.rect(4, 13, 5, 5, th.paper);
  b.rect(4, 13, 5, 1, '#d98a4b');
  b.rect(9, 14, 2, 2, th.paper);
  b.outline(th.outline);
  return { buf: b, ox: 0, oy: 24 - 39, logo: { x: 23, y: 7 } };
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

/**
 * Paint a furniture item. Returns { buf, ox, oy, ...anchors } or null for flat items drawn in
 * the background layer (carpets, rugs, floors, doors, wall art).
 */
export function paintFurniture(f, th) {
  switch (f.type) {
    case 'desk':
      return deskUp(th, f.variant);
    case 'bigDesk':
      return f.facing === 'down' ? bigDesk(th) : deskUp(th, f.variant);
    case 'chair':
      return chairEmpty(th, f.facing, f.color);
    case 'chairBack':
      return chairBack(th, f.color);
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
    case 'presents':
      return presents(th);
    default:
      return null;
  }
}

/** Furniture types that are flat and belong to the static background. */
export const FLAT_TYPES = new Set(['carpet', 'rug', 'loungeFloor', 'roomDoor', 'nameplate', 'wallArt']);
