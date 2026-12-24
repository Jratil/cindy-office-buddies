// The glass meeting room (office/layout.js placeMeetingRoom) in pixels: its table, and at the head of the table the big display on its stand,
// seen from the side, with the light it throws on the room. World px, 24 to a tile; the carpet and the glass are the owner's office's
// (office/render.js).

import { PixelBuffer } from './sprites.js';
import { mixHex } from './palette.js';
import { makeRng } from '../shared/util.js';

const T = 24;
const darker = (c, k) => mixHex(c, '#000000', k);
const lighter = (c, k) => mixHex(c, '#ffffff', k);

/** The carpet's colour, a cool green beside the warm floor. */
export const meetCarpet = (th) => (th.night ? '#283130' : '#ccd8d3');

const TABLE_H = 40;
const TABLE_TOP = 7; // the buffer's row where the table top begins, 9 px above the table's own tile

/** The long table, `w` tiles, seen like the desks: rounded ends, papers and cups at the places, between them a telephone and a plant. */
export function meetTable(th, w) {
  const W = w * T;
  const b = new PixelBuffer(W, TABLE_H);
  const top = th.woodLight;
  // Two pedestals on wide feet, then the edge, then the top.
  for (const px of [30, W - 46]) {
    b.rect(px + 3, 28, 10, 9, th.metalDark);
    b.rect(px + 3, 28, 2, 9, lighter(th.metalDark, 0.18));
    b.rect(px - 2, 36, 20, 3, th.metalDark);
    b.rect(px - 2, 36, 20, 1, lighter(th.metalDark, 0.22));
  }
  const slab = (y, h, inset, c) => b.rect(inset, y, W - 2 * inset, h, c);
  slab(TABLE_TOP, 1, 4, top);
  slab(TABLE_TOP + 1, 1, 2, top);
  slab(TABLE_TOP + 2, 15, 1, top);
  slab(TABLE_TOP + 17, 1, 2, top);
  slab(TABLE_TOP + 18, 1, 3, top);
  slab(TABLE_TOP, 1, 4, lighter(top, 0.32));
  slab(TABLE_TOP + 19, 4, 3, th.wood);
  slab(TABLE_TOP + 19, 1, 3, darker(th.wood, 0.22));
  slab(TABLE_TOP + 22, 1, 5, darker(th.wood, 0.3));
  const r = makeRng(41);
  for (let y = TABLE_TOP + 3; y < TABLE_TOP + 17; y += 3) for (let x = 5 + Math.floor(r() * 9); x < W - 16; x += 15 + Math.floor(r() * 13)) b.rect(x, y, 6 + Math.floor(r() * 8), 1, darker(top, 0.07));
  // A place every two tiles: on the far side a paper with a pen, on the near side a cup beside the head of whoever sits there.
  const mugs = ['#ffffff', '#5a8fd8', '#d98a4b'];
  for (let i = 0; i * 2 < w; i++) {
    const cx = (2 * i + 1) * T;
    b.rect(cx - 9, TABLE_TOP + 2, 9, 5, th.paper);
    b.rect(cx - 7, TABLE_TOP + 3, 5, 1, darker(th.paper, 0.2));
    b.rect(cx - 7, TABLE_TOP + 5, 4, 1, darker(th.paper, 0.2));
    b.rect(cx + 3, TABLE_TOP + 4, 5, 1, ['#3f6fd1', '#d9534f', '#2f3138'][i % 3]);
    const mx = cx - 19;
    b.rect(mx, TABLE_TOP + 11, 5, 4, mugs[i % 3]);
    b.rect(mx, TABLE_TOP + 11, 5, 1, '#5b3a29');
    b.rect(mx + 5, TABLE_TOP + 12, 1, 2, mugs[i % 3]);
  }
  // The telephone everybody hears, its light green, between the last two places; with three of them a little plant between the first two.
  const phone = (w - 2) * T - 3;
  b.rect(phone - 6, TABLE_TOP + 6, 12, 5, '#2b2e34');
  b.rect(phone - 3, TABLE_TOP + 4, 6, 9, '#2b2e34');
  b.rect(phone - 2, TABLE_TOP + 7, 4, 3, '#4a4f58');
  b.px(phone, TABLE_TOP + 5, '#7fd08a');
  if (w > 4) {
    const px = 2 * T - 4;
    b.rect(px, TABLE_TOP + 6, 6, 5, '#f0f0ee');
    b.rect(px, TABLE_TOP + 10, 6, 1, darker('#f0f0ee', 0.15));
    b.rect(px - 2, TABLE_TOP + 1, 10, 5, th.plant);
    b.rect(px, TABLE_TOP - 1, 6, 2, th.plant);
    b.rect(px + 1, TABLE_TOP, 3, 2, lighter(th.plant, 0.3));
    b.px(px - 1, TABLE_TOP + 3, th.plantDark);
    b.px(px + 6, TABLE_TOP + 4, th.plantDark);
  }
  b.outline(th.outline);
  return { buf: b, ox: 0, oy: T - TABLE_H };
}

// ── The display ─────────────────────────────────────────────────────────────────────────────

const SHOW_W = 24;
const SHOW_H = 50;
/** How far from its two tiles it is drawn (px, to the right and down): against the glass, and clear of the tree behind it. */
export const DISPLAY_SHIFT = [8, 6];
const SHOW_AT = { x: DISPLAY_SHIFT[0], y: 2 * T + DISPLAY_SHIFT[1] - SHOW_H };
const LIT = { x: 2, y: 3, w: 2, h: 27 }; // its lit side, in its own picture
const REACH = 46; // how far its light goes
const SPREAD = 7; // and how much higher and lower than itself by then

/** The display on a stand with wheels, seen from the side: its picture faces the table, so all there is to see of that is light (meetLight). */
export function meetDisplay(th) {
  const b = new PixelBuffer(SHOW_W, SHOW_H);
  const rim = th.night ? '#2a2e38' : '#3a404c';
  const post = th.metalDark;
  const pale = lighter(post, 0.32);
  // The foot on its wheels, the post, the shelf, and the two arms that hold the display.
  b.rect(1, 44, 21, 3, post);
  b.rect(1, 44, 21, 1, pale);
  for (const x of [1, 18]) {
    b.rect(x, 47, 4, 2, '#2b2e34');
    b.px(x + 1, 47, '#8a919c');
  }
  b.rect(12, 6, 3, 38, post);
  b.rect(12, 6, 1, 38, pale);
  b.rect(6, 36, 13, 2, post);
  b.rect(6, 36, 13, 1, pale);
  for (const [y, h] of [[11, 5], [23, 3]]) {
    b.rect(8, y, 4, h, darker(post, 0.15));
    b.rect(8, y, 4, 1, lighter(post, 0.16));
  }
  // The display with a camera on top.
  b.rect(4, 2, 4, 30, rim);
  b.rect(3, 2, 5, 1, lighter(rim, 0.35));
  b.rect(7, 3, 1, 28, darker(rim, 0.25));
  b.rect(3, LIT.y + LIT.h, 4, 1, darker(rim, 0.3));
  b.rect(LIT.x, LIT.y, LIT.w, LIT.h, th.screenOff);
  b.rect(4, 1, 3, 1, '#2b2e34');
  b.outline(th.outline);
  for (let y = LIT.y; y < LIT.y + LIT.h; y++) b.data[(y * SHOW_W + LIT.x - 1) * 4 + 3] = 0; // no line between the picture and its light
  return { buf: b, ox: SHOW_AT.x, oy: SHOW_AT.y };
}

/** The light in front of the picture, weaker and wider the further it goes. */
function beam(colour, strong) {
  const b = new PixelBuffer(REACH, LIT.h + 2 * SPREAD);
  const [red, green, blue] = [1, 3, 5].map((i) => parseInt(colour.slice(i, i + 2), 16));
  for (let i = 0; i < REACH; i++) {
    const far = (i & ~1) / REACH;
    const more = Math.round(SPREAD * far);
    b.rect(REACH - 1 - i, SPREAD - more, 1, LIT.h + 2 * more, `rgba(${red}, ${green}, ${blue}, ${(strong * (1 - far)).toFixed(3)})`);
  }
  return b;
}

const QUIET = '#6aa6ff';

/**
 * The light of the display in room `m`, for the renderer `r`: [{ z, draw }], the beam on the floor under everybody, and the lit side of the
 * display. `colour`: the crew's who meets, brighter then and moving with what is shown (`tick`, null with reduced motion); null, a quiet blue.
 */
export function meetLight(r, m, colour, tick) {
  const { ctx, theme: th } = r;
  const x = m.display.x * T + SHOW_AT.x + LIT.x;
  const y = m.display.y * T + SHOW_AT.y + LIT.y;
  const light = colour ? lighter(colour, 0.25) : QUIET;
  const strong = (colour ? 0.3 : 0.18) * (th.night ? 1.25 : 1);
  const now = colour && tick !== null ? [1, 0.8, 0.92, 0.72][(tick >> 3) % 4] : 1;
  return [
    { z: m.y * T - 1, draw() {
      const was = ctx.globalAlpha;
      ctx.globalAlpha = was * now;
      r.cache.get(`meetBeam|${light}|${th.name}`, () => beam(light, strong)).draw(ctx, x - 1 - REACH, y - SPREAD);
      ctx.globalAlpha = was;
    } },
    { z: (m.display.y + m.display.h) * T + 0.1, draw() {
      ctx.fillStyle = lighter(light, 0.55);
      ctx.fillRect(x - 1, y, 2, LIT.h);
      ctx.fillStyle = light;
      ctx.fillRect(x + 1, y, 1, LIT.h);
    } },
  ];
}

/** The room as a small picture: the table from above with its chairs, 20 px square. */
export function meetPortrait(th) {
  const b = new PixelBuffer(20, 20);
  const chair = '#565c67';
  for (const x of [3, 8, 13]) {
    b.rect(x, 3, 4, 3, chair);
    b.rect(x, 14, 4, 3, chair);
  }
  b.rect(1, 7, 18, 6, th.woodLight);
  b.rect(1, 12, 18, 1, th.wood);
  b.rect(4, 9, 3, 2, th.paper);
  b.rect(12, 9, 3, 2, th.paper);
  b.rect(9, 8, 2, 2, th.plant);
  b.outline(th.outline);
  return b;
}
