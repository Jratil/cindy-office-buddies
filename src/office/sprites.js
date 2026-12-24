// Code-drawn pixel sprites: painted into a PixelBuffer (a plain RGBA array, testable without a canvas), outlined, and only then copied to
// an offscreen canvas. No image files are loaded.

import { greyHex, mixHex } from './palette.js';

const COLOR_CACHE = new Map();

/** Parse #rgb, #rrggbb or rgba(r,g,b,a) into [r, g, b, a]. */
export function parseColor(c) {
  if (COLOR_CACHE.has(c)) return COLOR_CACHE.get(c);
  let out = [0, 0, 0, 0];
  if (typeof c === 'string') {
    if (c[0] === '#') {
      let h = c.slice(1);
      if (h.length === 3) h = h.split('').map((x) => x + x).join('');
      const n = parseInt(h.slice(0, 6), 16);
      const a = h.length >= 8 ? parseInt(h.slice(6, 8), 16) : 255;
      out = [(n >> 16) & 255, (n >> 8) & 255, n & 255, a];
    } else {
      const m = c.match(/rgba?\(([^)]+)\)/);
      if (m) {
        const p = m[1].split(',').map((s) => parseFloat(s));
        out = [p[0] | 0, p[1] | 0, p[2] | 0, p.length > 3 ? Math.round(p[3] * 255) : 255];
      }
    }
  }
  COLOR_CACHE.set(c, out);
  return out;
}

export class PixelBuffer {
  constructor(w, h) {
    this.w = w;
    this.h = h;
    this.data = new Uint8ClampedArray(w * h * 4);
  }
  px(x, y, color) {
    if (!color || x < 0 || y < 0 || x >= this.w || y >= this.h) return;
    const [r, g, b, a] = parseColor(color);
    const i = ((y | 0) * this.w + (x | 0)) * 4;
    const d = this.data;
    if (a >= 255 || d[i + 3] === 0) {
      d[i] = r;
      d[i + 1] = g;
      d[i + 2] = b;
      d[i + 3] = a;
    } else {
      const t = a / 255;
      d[i] = d[i] + (r - d[i]) * t;
      d[i + 1] = d[i + 1] + (g - d[i + 1]) * t;
      d[i + 2] = d[i + 2] + (b - d[i + 2]) * t;
      d[i + 3] = Math.max(d[i + 3], a);
    }
  }
  rect(x, y, w, h, color) {
    for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) this.px(i, j, color);
  }
  alpha(x, y) {
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return 0;
    return this.data[(y * this.w + x) * 4 + 3];
  }
  /** Add a 1px outline around opaque pixels (4-neighbourhood). */
  outline(color) {
    const mask = new Uint8Array(this.w * this.h);
    for (let y = 0; y < this.h; y++) for (let x = 0; x < this.w; x++) mask[y * this.w + x] = this.alpha(x, y) > 40 ? 1 : 0;
    const at = (x, y) => x >= 0 && y >= 0 && x < this.w && y < this.h && mask[y * this.w + x] === 1;
    for (let y = 0; y < this.h; y++) {
      for (let x = 0; x < this.w; x++) {
        if (mask[y * this.w + x]) continue;
        if (at(x - 1, y) || at(x + 1, y) || at(x, y - 1) || at(x, y + 1)) this.px(x, y, color);
      }
    }
    return this;
  }
  flipX() {
    const out = new PixelBuffer(this.w, this.h);
    for (let y = 0; y < this.h; y++) {
      for (let x = 0; x < this.w; x++) {
        const s = (y * this.w + x) * 4;
        const d = (y * this.w + (this.w - 1 - x)) * 4;
        for (let k = 0; k < 4; k++) out.data[d + k] = this.data[s + k];
      }
    }
    return out;
  }
  /** Bounding box of opaque pixels, or null. */
  bounds() {
    let x0 = this.w, y0 = this.h, x1 = -1, y1 = -1;
    for (let y = 0; y < this.h; y++) for (let x = 0; x < this.w; x++) if (this.alpha(x, y)) {
      if (x < x0) x0 = x;
      if (y < y0) y0 = y;
      if (x > x1) x1 = x;
      if (y > y1) y1 = y;
    }
    return x1 < 0 ? null : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
  }
}

// ── Characters ────────────────────────────────────────────────────────────────────────────
// 24×36 frame; feet on rows 32–33, centred between columns 11 and 12.

export const CHAR_W = 24;
export const CHAR_H = 36;
export const CHAR_FOOT_Y = 33;

const EYE = '#2a2630';
const EYE_HI = '#f4f2f7';
const BLUSH = 'rgba(240,120,120,0.42)';
const SHOE = '#2f2a30';
const SHOE_HI = '#5a525e';
const PHONES = '#3b3d46';

function shade(hex, t) {
  return mixHex(hex, '#000000', t);
}
function tint(hex, t) {
  return mixHex(hex, '#ffffff', t);
}

/** Apply the offline (grey) treatment to a look. */
export function greyLook(look, theme) {
  const g = (c) => (c ? greyHex(c, theme) : c);
  return { ...look, skin: g(look.skin), hair: g(look.hair), clothes: g(look.clothes), trim: g(look.trim), pants: g(look.pants), clip: g(look.clip), grey: true };
}

// Heads (rows 8–17), three views.
function headFront(b, S, dy) {
  b.rect(8, 8 + dy, 8, 1, S);
  b.rect(7, 9 + dy, 10, 8, S);
  b.rect(8, 17 + dy, 8, 1, S);
  b.rect(16, 10 + dy, 1, 6, shade(S, 0.07)); // soft shade on the right cheek
  b.rect(6, 12 + dy, 1, 2, shade(S, 0.1)); // ears
  b.rect(17, 12 + dy, 1, 2, shade(S, 0.1));
}
function headBack(b, S, dy) {
  b.rect(8, 8 + dy, 8, 1, S);
  b.rect(7, 9 + dy, 10, 8, S);
  b.rect(9, 17 + dy, 6, 1, shade(S, 0.08)); // neck
}
function headSide(b, S, dy) {
  // Facing left: face on the left, ear and the back of the head on the right.
  b.rect(8, 8 + dy, 7, 1, S);
  b.rect(7, 9 + dy, 9, 8, S);
  b.rect(8, 17 + dy, 6, 1, S);
  b.px(6, 13 + dy, S); // nose
  b.rect(11, 12 + dy, 2, 2, shade(S, 0.12)); // ear
}

function face(b, S, dy, eyes, look) {
  if (eyes === 'closed') {
    b.rect(9, 13 + dy, 2, 1, EYE);
    b.rect(13, 13 + dy, 2, 1, EYE);
  } else if (eyes === 'blink') {
    b.rect(9, 13 + dy, 2, 1, shade(S, 0.35));
    b.rect(13, 13 + dy, 2, 1, shade(S, 0.35));
  } else {
    b.rect(9, 12 + dy, 2, 2, EYE);
    b.rect(13, 12 + dy, 2, 2, EYE);
    if (!look.grey) {
      b.px(9, 12 + dy, EYE_HI);
      b.px(13, 12 + dy, EYE_HI);
    }
  }
  if (eyes === 'worried') {
    b.px(9, 10 + dy, EYE);
    b.px(14, 10 + dy, EYE);
  }
  b.rect(11, 16 + dy, 2, 1, shade(S, 0.38)); // mouth
  if (!look.grey) {
    b.rect(8, 15 + dy, 2, 1, BLUSH);
    b.rect(14, 15 + dy, 2, 1, BLUSH);
  }
}

function hairFront(b, look, dy) {
  const H = look.hair;
  const hi = tint(H, 0.22);
  const lo = shade(H, 0.18);
  const r = (x, y, w, h, c = H) => b.rect(x, y + dy, w, h, c);
  switch (look.style) {
    case 'bob':
      r(9, 6, 6, 1); r(8, 7, 8, 1); r(7, 8, 10, 2);
      r(6, 9, 2, 8); r(16, 9, 2, 8);
      r(8, 10, 3, 1); r(13, 10, 3, 1);
      r(6, 16, 2, 1, lo); r(16, 16, 2, 1, lo);
      r(10, 7, 2, 1, hi); r(9, 8, 1, 1, hi);
      break;
    case 'spiky':
      b.px(8, 5 + dy, H); b.px(10, 4 + dy, H); b.px(11, 4 + dy, H); b.px(13, 4 + dy, H); b.px(15, 5 + dy, H);
      r(8, 5, 8, 1); r(7, 6, 10, 3); r(7, 9, 2, 2); r(15, 9, 2, 2);
      r(10, 9, 1, 1); r(12, 9, 2, 1);
      r(9, 6, 2, 1, hi); r(13, 7, 2, 1, lo);
      break;
    case 'bun':
      r(10, 2, 4, 1); r(9, 3, 6, 3);
      r(10, 3, 2, 1, hi); r(9, 5, 6, 1, lo);
      r(8, 6, 8, 1); r(7, 7, 10, 2); r(7, 9, 2, 2); r(15, 9, 2, 2);
      r(9, 9, 6, 1);
      r(12, 7, 2, 1, hi);
      break;
    case 'long':
      r(9, 6, 6, 1); r(8, 7, 8, 1); r(7, 8, 10, 2);
      r(5, 9, 3, 13); r(16, 9, 3, 13);
      r(8, 10, 2, 1); r(14, 10, 2, 1);
      r(5, 21, 3, 1, lo); r(16, 21, 3, 1, lo);
      r(6, 12, 1, 6, hi);
      r(10, 7, 2, 1, hi);
      break;
    case 'cap': {
      const C = look.trim || look.clothes;
      r(8, 5, 8, 1, C); r(7, 6, 10, 3, C);
      r(10, 6, 3, 1, tint(C, 0.3));
      r(5, 9, 14, 1, shade(C, 0.25));
      r(7, 10, 1, 3); r(16, 10, 1, 3);
      break;
    }
    case 'short':
    default:
      r(9, 6, 6, 1); r(8, 7, 8, 1); r(7, 8, 10, 2);
      r(7, 10, 1, 2); r(16, 10, 1, 2);
      r(9, 10, 2, 1); r(13, 10, 1, 1);
      r(12, 7, 2, 1, hi); r(8, 9, 1, 1, lo);
  }
  hairClip(b, look, dy, 'front');
}

/**
 * Women's hair clip, on row 9 at the hairline: just below the December hat's trim, so that it still shows. A bun also gets a tie (hidden
 * under the hat).
 */
function hairClip(b, look, dy, view) {
  if (!look.clip || look.style === 'cap') return;
  const C = look.clip;
  const r = (x, y, w, h, c = C) => b.rect(x, y + dy, w, h, c);
  const hi = tint(C, 0.4);
  if (look.style === 'bun') {
    if (view === 'side') r(13, 5, 4, 1);
    else r(9, 5, 6, 1);
  }
  if (view === 'front') { r(7, 9, 3, 1); r(8, 9, 1, 1, hi); }
  else if (view === 'side') { r(11, 9, 3, 1); r(12, 9, 1, 1, hi); }
  else { r(8, 9, 3, 1); r(9, 9, 1, 1, hi); }
}

function hairBack(b, look, dy) {
  const H = look.hair;
  const lo = shade(H, 0.16);
  const hi = tint(H, 0.16);
  const r = (x, y, w, h, c = H) => b.rect(x, y + dy, w, h, c);
  if (look.style === 'cap') {
    const C = look.trim || look.clothes;
    r(8, 5, 8, 1, C); r(7, 6, 10, 4, C); r(10, 6, 3, 1, tint(C, 0.25));
    r(7, 10, 10, 5); r(8, 15, 8, 1, lo);
    return;
  }
  if (look.style === 'bun') { r(10, 2, 4, 1); r(9, 3, 6, 3); r(10, 3, 2, 1, hi); }
  if (look.style === 'spiky') { b.px(8, 5 + dy, H); b.px(10, 4 + dy, H); b.px(11, 4 + dy, H); b.px(13, 4 + dy, H); b.px(15, 5 + dy, H); }
  r(9, 6, 6, 1); r(8, 7, 8, 1); r(7, 8, 10, 8);
  if (look.style === 'long') { r(6, 12, 12, 10); r(6, 21, 12, 1, lo); r(11, 13, 2, 8, lo); }
  else if (look.style === 'bob') { r(6, 10, 12, 7); r(6, 16, 12, 1, lo); }
  r(8, 15, 8, 1, lo);
  r(10, 8, 3, 1, hi);
  hairClip(b, look, dy, 'back');
}

function hairSide(b, look, dy) {
  const H = look.hair;
  const hi = tint(H, 0.2);
  const lo = shade(H, 0.16);
  const r = (x, y, w, h, c = H) => b.rect(x, y + dy, w, h, c);
  if (look.style === 'cap') {
    const C = look.trim || look.clothes;
    r(8, 5, 8, 1, C); r(7, 6, 9, 3, C); r(4, 9, 7, 1, shade(C, 0.25)); r(10, 9, 6, 1, C);
    r(13, 10, 3, 4);
    return;
  }
  if (look.style === 'bun') { r(13, 3, 4, 3); r(14, 3, 2, 1, hi); }
  if (look.style === 'spiky') { b.px(9, 5 + dy, H); b.px(11, 4 + dy, H); b.px(13, 4 + dy, H); b.px(15, 5 + dy, H); }
  r(9, 6, 6, 1); r(8, 7, 8, 1); r(7, 8, 9, 2);
  r(7, 10, 2, 1);
  r(13, 10, 3, 5);
  if (look.style === 'long') { r(13, 15, 4, 7); r(13, 21, 4, 1, lo); }
  if (look.style === 'bob') r(13, 15, 4, 2);
  r(10, 7, 2, 1, hi);
  r(14, 13, 1, 2, lo);
  hairClip(b, look, dy, 'side');
}

// <glasses> (test/looks/customrender.test.js puts these into the code it compares with)
// Thin silver frames with their corners left out, so that the eye shows inside: dark square ones run together into one dark band, like
// sunglasses.
const GLASSES = '#8c96a8';
function glassesFront(b, dy) {
  for (const x0 of [8, 12]) {
    b.rect(x0 + 1, 11 + dy, 2, 1, GLASSES);
    b.rect(x0 + 1, 14 + dy, 2, 1, GLASSES);
    b.rect(x0, 12 + dy, 1, 2, GLASSES);
    b.rect(x0 + 3, 12 + dy, 1, 2, GLASSES);
  }
}
function glassesSide(b, dy) {
  b.rect(8, 11 + dy, 2, 1, GLASSES);
  b.rect(8, 14 + dy, 2, 1, GLASSES);
  b.rect(7, 12 + dy, 1, 2, GLASSES);
  b.rect(10, 12 + dy, 1, 2, GLASSES);
  b.rect(11, 12 + dy, 2, 1, GLASSES); // the arm to the ear
}
// </glasses>

function accessoryFront(b, look, dy) {
  switch (look.accessory) {
    case 'glasses':
      glassesFront(b, dy);
      break;
    case 'headphones':
      b.rect(7, 6 + dy, 10, 1, PHONES);
      b.rect(5, 11 + dy, 2, 4, PHONES);
      b.rect(17, 11 + dy, 2, 4, PHONES);
      b.px(5, 12 + dy, '#e05a5a');
      b.px(18, 12 + dy, '#e05a5a');
      break;
    case 'visor':
      b.rect(7, 10 + dy, 10, 2, '#3cc7a6');
      b.rect(9, 10 + dy, 2, 1, '#8fe8d2');
      b.px(17, 11 + dy, '#2a9a80');
  }
}

function santaHat(b, dy, facing, grey) {
  // A deeper red than the "!" badge, always with its white trim and pompom, so that a hat never reads as an error.
  const R = grey ? '#9a9894' : '#a3242c';
  const Rhi = grey ? '#b0aea9' : '#c4434b';
  const Rsh = grey ? '#85837f' : '#771a20';
  const W = grey ? '#d6d4cf' : '#fbf8f2';
  const Wsh = grey ? '#c4c2bd' : '#e2dbcf';
  b.rect(9, 2 + dy, 6, 1, R);
  b.rect(8, 3 + dy, 8, 3, R);
  b.rect(10, 3 + dy, 2, 1, Rhi);
  b.rect(9, 4 + dy, 1, 1, Rhi);
  if (facing === 'left') {
    b.rect(8, 3 + dy, 1, 3, Rsh);
    b.rect(6, 1 + dy, 4, 2, R);
    b.rect(7, 1 + dy, 2, 1, Rhi);
    b.rect(5, 2 + dy, 1, 2, Rsh);
    b.rect(2, 2 + dy, 3, 3, W);
    b.px(2, 4 + dy, Wsh);
    b.px(4, 4 + dy, Wsh);
  } else {
    b.rect(15, 3 + dy, 1, 3, Rsh);
    b.rect(14, 1 + dy, 4, 2, R);
    b.rect(15, 1 + dy, 2, 1, Rhi);
    b.rect(18, 2 + dy, 1, 2, Rsh);
    b.rect(19, 2 + dy, 3, 3, W);
    b.px(19, 4 + dy, Wsh);
    b.px(21, 4 + dy, Wsh);
  }
  b.rect(6, 6 + dy, 12, 2, W);
  b.rect(6, 7 + dy, 12, 1, Wsh);
  b.px(7, 6 + dy, '#ffffff');
}

/** Both arms raised for a stretch, from the shoulders up and out in a V, the hands clear of the head; `full` all the way up, otherwise half way. */
function stretchArms(b, full, dy, sleeve, skin) {
  for (const [x, dir] of [[5, -1], [17, 1]]) {
    if (full) {
      b.rect(x, 15 + dy, 2, 5, sleeve);
      b.rect(x + dir, 12 + dy, 2, 3, sleeve);
      b.rect(x + 2 * dir, 9 + dy, 2, 3, sleeve);
      b.rect(x + 3 * dir, 7 + dy, 2, 2, skin);
    } else {
      b.rect(x + dir, 15 + dy, 2, 5, sleeve);
      b.rect(x + 2 * dir, 13 + dy, 2, 2, skin);
    }
  }
}

// New Year party hats, one of four colourings by the person: as tall as the December hat, so that the markers over heads sit where they do
// then.
const PARTY_HATS = [
  ['#4f7cc4', '#f2c14e', '#fbf8f2'],
  ['#e8577a', '#fbf8f2', '#f2c14e'],
  ['#3fae5c', '#f2c14e', '#ff6b6b'],
  ['#8b6cc0', '#7fdcff', '#ffd447'],
];
export const PARTY_HAT_COUNT = PARTY_HATS.length;
// A buddy's 100th day or anniversary (office/newcomers.js): a colouring of its own, so that the one whose day it is stands out on New
// Year's Eve too.
export const BIRTHDAY_HAT = 'b';
const BIRTHDAY_COLOURS = ['#f2b736', '#e8483f', '#ffffff'];

function partyHat(b, dy, variant, grey) {
  const [C, S, P] = grey ? ['#9a9894', '#c4c2bd', '#d6d4cf'] : variant === BIRTHDAY_HAT ? BIRTHDAY_COLOURS : PARTY_HATS[((variant % PARTY_HATS.length) + PARTY_HATS.length) % PARTY_HATS.length];
  const hi = tint(C, 0.3);
  // The cone, a stripe across its middle.
  b.rect(11, 2 + dy, 2, 1, C);
  b.rect(10, 3 + dy, 4, 1, S);
  b.rect(10, 4 + dy, 4, 1, C);
  b.rect(9, 5 + dy, 6, 1, C);
  b.rect(8, 6 + dy, 8, 1, S);
  b.px(10, 4 + dy, hi);
  b.px(9, 5 + dy, hi);
  // The pompom on the tip.
  b.rect(11, dy, 2, 2, P);
  b.px(11, dy, '#ffffff');
}

/** The party hat alone, where a standing code-drawn person wears it: for custom looks (office/render.js). */
export function paintPartyHat(variant, grey) {
  const b = new PixelBuffer(CHAR_W, CHAR_H);
  partyHat(b, 2, variant, grey);
  return b;
}

/**
 * The December hat alone, where a standing code-drawn person wears it: for custom looks (office/render.js), who get the very same hat moved
 * onto their own head.
 */
export function paintSantaHat(facing, grey) {
  if (facing === 'right') return paintSantaHat('left', grey).flipX();
  const b = new PixelBuffer(CHAR_W, CHAR_H);
  santaHat(b, 1, facing, grey);
  return b;
}

/**
 * The Spring Festival scarf: a band round the neck (rows 18–20 of a standing person, `dy` lower or higher with the pose) and an end hanging
 * down. Grey for someone offline. It covers the collar and a scarf of their own.
 */
function newYearScarf(b, dy, facing, grey) {
  const R = grey ? '#9a9894' : '#c8202c';
  const Rhi = grey ? '#b0aea9' : '#e0444a';
  const Rsh = grey ? '#85837f' : '#951722';
  const G = grey ? '#c4c2bd' : '#f2c14e';
  if (facing === 'left') {
    b.rect(9, 18 + dy, 7, 3, R);
    b.rect(9, 18 + dy, 7, 1, Rhi);
    b.rect(10, 20 + dy, 6, 1, Rsh);
    b.rect(7, 20 + dy, 3, 4, R);
    b.rect(7, 20 + dy, 1, 4, Rhi);
    b.rect(7, 24 + dy, 3, 1, G);
  } else if (facing === 'up') {
    b.rect(7, 17 + dy, 10, 3, R);
    b.rect(7, 17 + dy, 10, 1, Rhi);
    b.rect(7, 19 + dy, 10, 1, Rsh);
    b.rect(13, 20 + dy, 3, 3, R);
    b.rect(15, 20 + dy, 1, 3, Rsh);
    b.rect(13, 23 + dy, 3, 1, G);
  } else {
    b.rect(8, 18 + dy, 8, 3, R);
    b.rect(8, 18 + dy, 8, 1, Rhi);
    b.rect(8, 20 + dy, 8, 1, Rsh);
    b.rect(13, 21 + dy, 3, 4, R);
    b.rect(15, 21 + dy, 1, 4, Rsh);
    b.rect(13, 25 + dy, 3, 1, G);
    b.px(10, 19 + dy, G);
  }
}

/** The Spring Festival scarf alone, where a standing code-drawn person wears it: for custom looks (office/render.js). */
export function paintNewYearScarf(facing, grey) {
  if (facing === 'right') return paintNewYearScarf('left', grey).flipX();
  const b = new PixelBuffer(CHAR_W, CHAR_H);
  newYearScarf(b, 0, facing, grey);
  return b;
}

/** The offline (grey) treatment for a picture rather than a look: every pixel greyed as greyLook greys a colour. In place. */
export function greyPixels(buf, theme) {
  const d = buf.data;
  const memo = new Map();
  for (let i = 0; i < d.length; i += 4) {
    if (!d[i + 3]) continue;
    const c = (d[i] << 16) | (d[i + 1] << 8) | d[i + 2];
    let v = memo.get(c);
    if (v === undefined) {
      v = parseInt(greyHex('#' + (0x1000000 | c).toString(16).slice(1), theme).slice(1, 3), 16);
      memo.set(c, v);
    }
    d[i] = v;
    d[i + 1] = v;
    d[i + 2] = v;
  }
}

/**
 * Paint a character. pose: 'stand' | 'walk' | 'sitBack' | 'sitFront' | 'sitSide' | 'sitSofa' | 'reach' | 'stretch' | 'nap' | 'chat' |
 * 'kneel', in the gym 'lotus' (cross-legged on the floor) | 'press' (standing, lifting both hands), and for the office's little scenes
 * 'wave' | 'clap' | 'sitBackStretch' | 'sitFrontStretch' | 'sitBackScratch' | 'sitFrontScratch'. facing: 'down' | 'up' | 'left' | 'right'.
 * frame: 0..3.
 */
export function paintCharacter(look, pose, facing, frame = 0, opts = {}) {
  if (facing === 'right') {
    return paintCharacter(look, pose, 'left', frame, opts).flipX();
  }
  const party = opts.party != null && opts.party !== false; // a New Year party hat instead of December's
  if ((opts.hat || party) && (look.style === 'cap' || look.accessory === 'visor')) {
    look = { ...look, style: look.style === 'cap' ? 'short' : look.style, accessory: look.accessory === 'visor' ? 'none' : look.accessory };
  }
  const b = new PixelBuffer(CHAR_W, CHAR_H);
  const S = look.skin;
  const C = look.clothes;
  const P = look.pants || '#3c4252';
  const Ps = shade(P, 0.16);
  const T = look.trim;
  const coat = opts.coat; // specialists wear a light coat with a coloured collar
  const body = coat ? (look.grey ? greyHex('#f1f1ee', opts.theme) : '#f1f1ee') : C;
  const bodyShade = coat ? shade(body, 0.12) : shade(C, 0.18);
  const bodyHi = tint(body, 0.14);
  const collar = coat ? C : T;
  const f = frame & 3;
  const seatedBack = pose === 'sitBack' || pose === 'sitBackStretch' || pose === 'sitBackScratch';
  const seatedFront = pose === 'sitFront' || pose === 'sitFrontStretch' || pose === 'sitFrontScratch';
  let dy = 0;
  if (pose === 'nap') dy = 4;
  if (seatedBack || seatedFront) dy = 1;
  if (pose === 'sitSofa') dy = 2;
  if (pose === 'kneel') dy = 3;
  if (pose === 'lotus') dy = 4;
  if ((pose === 'walk' && (f === 1 || f === 3)) || (pose === 'stretch' && f >= 2)) dy -= 1;
  if ((pose === 'sitBackStretch' || pose === 'sitFrontStretch') && f === 2) dy -= 1; // a little bob at the top of the stretch
  const swing = pose === 'walk' ? [0, 1, 0, -1][f] : 0;

  const shoes = (x, y, w) => {
    b.rect(x, y, w, 2, SHOE);
    b.px(x + 1, y, SHOE_HI);
  };

  if (facing === 'left') {
    // ── Side view ──
    if (pose === 'sitSide') {
      b.rect(6, 26 + dy, 8, 3, P); // thighs
      b.rect(6, 28 + dy, 8, 1, Ps);
      b.rect(5, 29 + dy, 3, 3, P); // shins
      shoes(3, 32 + dy, 5);
    } else if (pose === 'kneel') {
      // The knee down in front, the lower leg along the floor behind.
      b.rect(7, 27 + dy, 6, 2, P);
      b.rect(6, 29 + dy, 10, 2, P);
      b.rect(6, 30 + dy, 10, 1, Ps);
      shoes(15, 29 + dy, 3);
    } else {
      const a = swing;
      b.rect(12 - a, 27 + dy, 3, 5, Ps); // back leg
      b.rect(9 + a, 27 + dy, 3, 5, P); // front leg
      shoes(11 - a, 32 + dy, 4);
      shoes(8 + a, 32 + dy, 4);
    }
    b.rect(9, 19 + dy, 7, 8, body);
    b.rect(15, 19 + dy, 1, 8, bodyShade);
    b.rect(9, 26 + dy, 7, 1, bodyShade);
    b.rect(10, 20 + dy, 1, 5, bodyHi);
    if (collar) b.rect(9, 19 + dy, 6, 1, collar);
    if (coat) b.rect(9, 21 + dy, 1, 5, shade(C, 0.05));
    if (pose === 'sitSide' || pose === 'chat' || pose === 'kneel') {
      // Kneeling, the hand reaches down to the cat and strokes it (frames 2–3 lift it a little).
      const lift = (pose === 'chat' || pose === 'kneel') && f >= 2 ? -1 : 0;
      const reach = pose === 'kneel' ? 2 : 0;
      b.rect(6, 21 + dy + lift + reach, 5, 2, body);
      b.rect(6, 22 + dy + lift + reach, 5, 1, bodyShade);
      b.rect(4, 21 + dy + lift + reach, 2, 2, S);
    } else {
      b.rect(11 + swing, 19 + dy, 3, 6, bodyShade);
      b.rect(11 + swing, 25 + dy, 3, 2, S);
    }
    headSide(b, S, dy);
    hairSide(b, look, dy);
    b.rect(8, 12 + dy, 2, 2, EYE);
    if (!look.grey) b.px(8, 12 + dy, EYE_HI);
    b.px(7, 16 + dy, shade(S, 0.38));
    if (!look.grey) b.px(8, 15 + dy, BLUSH);
    if (look.accessory === 'glasses') glassesSide(b, dy);
    if (look.accessory === 'headphones') {
      b.rect(8, 6 + dy, 8, 1, PHONES);
      b.rect(11, 11 + dy, 3, 4, PHONES);
      b.px(12, 12 + dy, '#e05a5a');
    }
    if (look.accessory === 'visor') b.rect(5, 10 + dy, 9, 2, '#3cc7a6');
    if (look.accessory === 'scarf' && T) {
      b.rect(9, 18 + dy, 7, 3, T);
      b.rect(8, 21 + dy, 2, 3, T);
    }
    if (opts.scarf) newYearScarf(b, dy, 'left', opts.greyScarf);
    if (party) partyHat(b, dy + 2, opts.party, opts.greyHat);
    else if (opts.hat) santaHat(b, dy + 1, 'left', opts.greyHat);
  } else if (facing === 'up') {
    // ── Back view ──
    if (!seatedBack) {
      const liftL = pose === 'walk' && f === 1 ? 1 : 0;
      const liftR = pose === 'walk' && f === 3 ? 1 : 0;
      b.rect(8, 27 + dy, 8, 1, P);
      b.rect(8, 28 + dy, 3, 4 - liftL, P);
      b.rect(13, 28 + dy, 3, 4 - liftR, Ps);
      shoes(7, 32 + dy - liftL, 4);
      shoes(13, 32 + dy - liftR, 4);
    }
    b.rect(7, 19 + dy, 10, 8, body);
    b.rect(16, 19 + dy, 1, 8, bodyShade);
    b.rect(7, 26 + dy, 10, 1, bodyShade);
    b.rect(7, 19 + dy, 10, 1, shade(body, 0.06));
    b.rect(11, 21 + dy, 2, 4, shade(body, 0.05)); // back seam
    if (pose === 'sitBack') {
      // Elbows out, hands on the keyboard; they move while typing.
      const tl = f === 1 ? -1 : 0;
      const tr = f === 3 ? -1 : 0;
      b.rect(5, 19 + dy + tl, 2, 5, body);
      b.rect(6, 24 + dy + tl, 2, 2, bodyShade);
      b.rect(17, 19 + dy + tr, 2, 5, body);
      b.rect(16, 24 + dy + tr, 2, 2, bodyShade);
    } else if (pose === 'sitBackStretch') {
      // Arms up in a V: frames 0 and 3 on the way, 1 and 2 all the way up.
      stretchArms(b, f === 1 || f === 2, dy, body, S);
    } else if (pose === 'sitBackScratch') {
      // One hand still on the desk, the other up at the back of the head.
      b.rect(5, 19 + dy, 2, 5, body);
      b.rect(6, 24 + dy, 2, 2, bodyShade);
      b.rect(17, 14 + dy, 2, 6, body);
      b.rect(16, 12 + dy, 2, 2, body);
    } else if (pose === 'reach') {
      const up = f < 2;
      b.rect(5, 19 + dy, 2, 6, body);
      b.rect(5, 25 + dy, 2, 2, S);
      if (up) {
        b.rect(17, 12 + dy, 2, 8, body);
        b.rect(17, 10 + dy, 2, 2, S);
      } else {
        b.rect(17, 19 + dy, 2, 6, body);
        b.rect(17, 25 + dy, 2, 2, S);
      }
    } else {
      b.rect(5, 19 + dy + swing, 2, 6, body);
      b.rect(17, 19 + dy - swing, 2, 6, body);
      b.rect(5, 25 + dy + swing, 2, 2, S);
      b.rect(17, 25 + dy - swing, 2, 2, S);
    }
    headBack(b, S, dy);
    hairBack(b, look, dy);
    if (look.style !== 'long' && look.style !== 'bob' && look.style !== 'cap') {
      b.rect(6, 12 + dy, 1, 2, shade(S, 0.1));
      b.rect(17, 12 + dy, 1, 2, shade(S, 0.1));
    }
    if (look.accessory === 'headphones') {
      b.rect(7, 6 + dy, 10, 1, PHONES);
      b.rect(5, 11 + dy, 2, 4, PHONES);
      b.rect(17, 11 + dy, 2, 4, PHONES);
    }
    if (look.accessory === 'visor') b.rect(6, 10 + dy, 12, 1, '#2a9a80');
    if (look.accessory === 'scarf' && T) b.rect(7, 17 + dy, 10, 3, T);
    if (opts.scarf) newYearScarf(b, dy, 'up', opts.greyScarf);
    if (pose === 'sitBackScratch') {
      // The scratching hand, over the hair (it moves a pixel from frame to frame).
      const k = f & 1;
      b.rect(15, 11 + dy, 2, 2, body);
      b.rect(13 + k, 9 + dy + k, 2, 2, S);
    }
    if (party) partyHat(b, dy + 2, opts.party, opts.greyHat);
    else if (opts.hat) santaHat(b, dy + 1, 'up', opts.greyHat);
  } else {
    // ── Front view ──
    if (pose === 'sitSofa') {
      // On a sofa, seen from the front: knees forward (thighs foreshortened), shins down.
      b.rect(7, 26 + dy, 10, 2, P);
      b.rect(7, 27 + dy, 10, 1, Ps);
      b.rect(8, 28 + dy, 3, 3, P);
      b.rect(13, 28 + dy, 3, 3, P);
      b.rect(10, 28 + dy, 1, 3, Ps);
      shoes(7, 31 + dy, 4);
      shoes(13, 31 + dy, 4);
    } else if (pose === 'lotus') {
      // Cross-legged: the knees out to the sides, bare feet in front.
      b.rect(5, 26 + dy, 14, 3, P);
      b.rect(3, 27 + dy, 18, 2, P);
      b.rect(4, 29 + dy, 16, 1, Ps);
      b.rect(8, 28 + dy, 3, 1, S);
      b.rect(13, 28 + dy, 3, 1, S);
      b.rect(11, 27 + dy, 2, 2, Ps);
    } else if (!seatedFront) {
      const liftL = pose === 'walk' && f === 1 ? 1 : 0;
      const liftR = pose === 'walk' && f === 3 ? 1 : 0;
      b.rect(8, 27 + dy, 8, 1, P);
      b.rect(8, 28 + dy, 3, 4 - liftL, P);
      b.rect(13, 28 + dy, 3, 4 - liftR, P);
      b.rect(15, 28 + dy, 1, 4 - liftR, Ps);
      b.rect(11, 28 + dy, 2, 1, Ps);
      shoes(7, 32 + dy - liftL, 4);
      shoes(13, 32 + dy - liftR, 4);
    }
    b.rect(10, 18 + dy, 4, 1, shade(S, 0.12)); // neck
    b.rect(7, 19 + dy, 10, 8, body);
    b.rect(16, 19 + dy, 1, 8, bodyShade);
    b.rect(7, 26 + dy, 10, 1, bodyShade);
    b.rect(8, 20 + dy, 1, 5, bodyHi);
    if (coat) {
      b.rect(11, 20 + dy, 2, 6, shade(C, 0.05)); // inner shirt down the open coat
      b.rect(9, 19 + dy, 6, 1, C);
    } else if (collar) {
      b.rect(9, 19 + dy, 6, 1, collar);
      b.rect(11, 20 + dy, 2, 1, collar);
    }
    if (look.badge && !coat) b.rect(14, 21 + dy, 2, 2, T || tint(C, 0.5));
    if (pose === 'stretch') {
      const wide = f % 2 === 1;
      const lx = wide ? 3 : 4;
      const rx = wide ? 19 : 18;
      b.rect(lx, 10 + dy, 2, 10, body);
      b.rect(rx, 10 + dy, 2, 10, body);
      b.rect(lx, 8 + dy, 2, 2, S);
      b.rect(rx, 8 + dy, 2, 2, S);
    } else if (pose === 'sitFrontStretch') {
      // Frames 0 and 3 on the way, 1 and 2 all the way up.
      stretchArms(b, f === 1 || f === 2, dy, body, S);
    } else if (pose === 'lotus') {
      // The hands on the knees on even frames, up in the air on odd ones.
      if (f & 1) stretchArms(b, true, dy, body, S);
      else for (const [x, k, h] of [[5, 4, 3], [17, 18, 19]]) {
        b.rect(x, 19 + dy, 2, 5, body);
        b.rect(k, 23 + dy, 2, 3, body);
        b.rect(h, 25 + dy, 2, 2, S);
      }
    } else if (pose === 'press') {
      // The hands by the shoulders on even frames, over the head on odd ones.
      const up = f & 1;
      for (const [x, k] of [[5, 3], [17, 19]]) {
        b.rect(x, 19 + dy, 2, up ? 1 : 4, body);
        b.rect(k, up ? 11 : 17, 2, up ? 9 : 5, body);
        b.rect(k, up ? 9 : 15, 2, 2, S);
      }
    } else if (pose === 'sitFrontScratch') {
      // A forearm on the desk, the other hand up at the head (drawn over it below).
      b.rect(5, 19 + dy, 2, 5, body);
      b.rect(6, 24 + dy, 4, 2, body);
      b.rect(9, 25 + dy, 2, 2, S);
      b.rect(17, 14 + dy, 2, 6, body);
    } else if (pose === 'wave') {
      // One arm down, the other raised (the hand, drawn over the head's edge below).
      b.rect(5, 19 + dy, 2, 6, body);
      b.rect(6, 19 + dy, 1, 6, bodyHi);
      b.rect(5, 25 + dy, 2, 2, S);
      b.rect(17, 15 + dy, 2, 5, body);
    } else if (pose === 'clap') {
      // Elbows in, the hands apart on even frames and together on odd ones.
      b.rect(5, 19 + dy, 2, 4, body);
      b.rect(17, 19 + dy, 2, 4, body);
      b.rect(6, 19 + dy, 1, 4, bodyHi);
      if (f & 1) {
        b.rect(6, 22 + dy, 4, 2, body);
        b.rect(14, 22 + dy, 4, 2, body);
        b.rect(10, 20 + dy, 2, 3, S);
        b.rect(12, 20 + dy, 2, 3, S);
        b.px(12, 20 + dy, shade(S, 0.12)); // where the palms meet
      } else {
        b.rect(6, 22 + dy, 3, 2, body);
        b.rect(15, 22 + dy, 3, 2, body);
        b.rect(8, 20 + dy, 2, 3, S);
        b.rect(14, 20 + dy, 2, 3, S);
      }
    } else if (pose === 'sitSofa') {
      // Hands on the knees; when chatting, one hand comes up now and then.
      const talk = opts.gesture && f >= 2;
      b.rect(17, 19 + dy, 2, 6, body);
      b.rect(16, 25 + dy, 2, 2, S);
      if (talk) {
        b.rect(4, 17 + dy, 2, 5, body);
        b.rect(4, 15 + dy, 2, 2, S);
      } else {
        b.rect(5, 19 + dy, 2, 6, body);
        b.rect(6, 25 + dy, 2, 2, S);
      }
    } else if (pose === 'sitFront') {
      // Forearms on the desk; one hand taps on frames 1 and 3.
      b.rect(5, 19 + dy, 2, 5, body);
      b.rect(17, 19 + dy, 2, 5, body);
      b.rect(6, 24 + dy, 4, 2, body);
      b.rect(14, 24 + dy, 4, 2, body);
      b.rect(9, 25 + dy - (f === 1 ? 1 : 0), 2, 2, S);
      b.rect(13, 25 + dy - (f === 3 ? 1 : 0), 2, 2, S);
    } else {
      b.rect(5, 19 + dy - swing, 2, 6, body);
      b.rect(17, 19 + dy + swing, 2, 6, body);
      b.rect(6, 19 + dy - swing, 1, 6, bodyHi);
      b.rect(5, 25 + dy - swing, 2, 2, S);
      b.rect(17, 25 + dy + swing, 2, 2, S);
    }
    headFront(b, S, dy);
    hairFront(b, look, dy);
    let eyes = 'open';
    if (pose === 'nap' || pose === 'lotus' || opts.eyes === 'closed') eyes = 'closed';
    else if (pose === 'sitFrontScratch') eyes = 'worried';
    else if (opts.blink && f === 2) eyes = 'blink';
    face(b, S, dy, eyes, look);
    accessoryFront(b, look, dy);
    if (look.accessory === 'scarf' && T) {
      b.rect(8, 18 + dy, 8, 3, T);
      b.rect(14, 21 + dy, 2, 4, T);
      b.rect(8, 20 + dy, 8, 1, shade(T, 0.15));
    }
    if (opts.scarf) newYearScarf(b, dy, 'down', opts.greyScarf);
    if (pose === 'wave') {
      // The forearm and hand swing out and back (frames 0/2 up, 1/3 out).
      if (f & 1) {
        b.rect(19, 11 + dy, 2, 4, body);
        b.rect(20, 9 + dy, 2, 2, S);
      } else {
        b.rect(18, 10 + dy, 2, 5, body);
        b.rect(18, 8 + dy, 2, 2, S);
      }
    } else if (pose === 'sitFrontScratch') {
      // The hand at the side of the head (it moves a pixel from frame to frame).
      const k = f & 1;
      b.rect(16, 11 + dy, 2, 3, body);
      b.rect(15 + k, 9 + dy - k, 2, 2, S);
    }
    if (party) partyHat(b, dy + 2, opts.party, opts.greyHat);
    else if (opts.hat) santaHat(b, dy + 1, 'down', opts.greyHat);
  }
  return b;
}

// ── Icons (status / phase), drawn above heads ─────────────────────────────────────────────

/** A rounded speech badge with a tail; returns a buffer 16×19. */
function badge(fill, edge) {
  const b = new PixelBuffer(16, 19);
  b.rect(2, 0, 12, 15, fill);
  b.rect(1, 1, 14, 13, fill);
  b.rect(0, 2, 16, 11, fill);
  b.rect(2, 1, 12, 1, tint(fill, 0.25)); // top shine
  b.rect(6, 15, 4, 1, fill);
  b.rect(7, 16, 2, 1, fill);
  b.outline(edge);
  return b;
}

const GLYPHS = {
  // 6×10 glyphs (# = ink), two-pixel strokes so they stay legible
  '?': ['.####.', '##..##', '....##', '...##.', '..##..', '..##..', '......', '..##..', '..##..', '......'],
  '!': ['..##..', '..##..', '..##..', '..##..', '..##..', '..##..', '......', '..##..', '..##..', '......'],
};

// 6×9 digits and plus for the "+N" helper badge, same two-pixel strokes.
const DIGITS = {
  '+': ['......', '......', '..##..', '..##..', '######', '######', '..##..', '..##..', '......'],
  0: ['.####.', '##..##', '##..##', '##..##', '##..##', '##..##', '##..##', '##..##', '.####.'],
  1: ['..##..', '.###..', '####..', '..##..', '..##..', '..##..', '..##..', '..##..', '######'],
  2: ['.####.', '##..##', '....##', '....##', '...##.', '..##..', '.##...', '##....', '######'],
  3: ['.####.', '##..##', '....##', '....##', '..###.', '....##', '....##', '##..##', '.####.'],
  4: ['...##.', '..###.', '.####.', '##.##.', '##.##.', '######', '...##.', '...##.', '...##.'],
  5: ['######', '##....', '##....', '#####.', '....##', '....##', '....##', '##..##', '.####.'],
  6: ['..###.', '.##...', '##....', '#####.', '##..##', '##..##', '##..##', '##..##', '.####.'],
  7: ['######', '....##', '....##', '...##.', '...##.', '..##..', '..##..', '.##...', '.##...'],
  8: ['.####.', '##..##', '##..##', '##..##', '.####.', '##..##', '##..##', '##..##', '.####.'],
  9: ['.####.', '##..##', '##..##', '##..##', '.#####', '....##', '....##', '...##.', '.###..'],
};

function glyph(b, name, x, y, color) {
  const g = GLYPHS[name];
  g.forEach((row, j) => [...row].forEach((ch, i) => { if (ch === '#') b.px(x + i, y + j, color); }));
}

/** Re-centre a buffer on a canvas 2px larger and add a light "sticker" ring around the outline. */
function sticker(buf, color) {
  const out = new PixelBuffer(buf.w + 2, buf.h + 2);
  for (let y = 0; y < buf.h; y++) for (let x = 0; x < buf.w; x++) {
    const i = (y * buf.w + x) * 4;
    if (!buf.data[i + 3]) continue;
    const j = ((y + 1) * out.w + (x + 1)) * 4;
    for (let k = 0; k < 4; k++) out.data[j + k] = buf.data[i + k];
  }
  return out.outline(color);
}

/**
 * The "+N" badge for helpers who did not get a stool: neutral, or amber / red when one of them waits for the owner or hit an error, so that
 * they are never hidden. N is capped at 99.
 */
export function paintFoldBadge(n, status, theme) {
  const st = theme.status;
  const ink = theme.statusInk;
  const chars = ['+', ...String(Math.max(1, Math.min(99, Math.floor(n) || 1)))];
  const w = chars.length * 6 + (chars.length - 1) + 6;
  const h = 13;
  const fill = status === 'awaiting' ? st.awaiting : status === 'error' ? st.error : theme.night ? '#3b3b44' : '#fdfdf8';
  const fg = status === 'awaiting' ? ink.awaiting : status === 'error' ? ink.error : theme.night ? '#ececf1' : '#3b3a42';
  const edge = status === 'awaiting' ? (theme.night ? theme.outline : '#7a4e00') : status === 'error' ? theme.outline : theme.night ? '#0c0c10' : '#8f8b84';
  const b = new PixelBuffer(w, h);
  b.rect(1, 0, w - 2, h, fill);
  b.rect(0, 1, w, h - 2, fill);
  b.rect(1, 1, w - 2, 1, tint(fill, status ? 0.25 : 0)); // top shine
  chars.forEach((ch, i) => {
    const g = DIGITS[ch];
    g.forEach((row, j) => [...row].forEach((c, k) => { if (c === '#') b.px(3 + i * 7 + k, 2 + j, fg); }));
  });
  b.outline(edge);
  return sticker(b, theme.night ? '#d9d9de' : '#fdfdf8');
}

export function paintStatusIcon(kind, theme) {
  const st = theme.status;
  const ink = theme.statusInk;
  const edge = theme.night ? '#d9d9de' : '#fdfdf8';
  if (kind === 'awaiting') {
    const b = badge(st.awaiting, theme.night ? theme.outline : '#7a4e00');
    glyph(b, '?', 5, 2, ink.awaiting);
    return sticker(b, edge);
  }
  if (kind === 'ack') {
    // The owner just answered them: the "?" bubble's shape in blue, with a "!".
    const b = badge(st.running, theme.night ? theme.outline : '#1d3f7a');
    glyph(b, '!', 5, 2, ink.running);
    return sticker(b, edge);
  }
  if (kind === 'error') {
    // Diamond warning sign, 18 px wide so the 2-px "!" sits exactly in the middle.
    const b = new PixelBuffer(18, 18);
    for (let y = 0; y < 18; y++) {
      const hw = y < 9 ? y + 1 : 18 - y;
      b.rect(9 - hw, y, hw * 2, 1, st.error);
    }
    for (let y = 2; y < 9; y++) b.px(9 - y + 1, y, tint(st.error, 0.22)); // upper-left shine
    glyph(b, '!', 6, 4, ink.error);
    b.outline(theme.outline);
    return sticker(b, edge);
  }
  if (kind === 'done') {
    // A free-standing check (no badge): a different silhouette from the ? bubble.
    const b = new PixelBuffer(14, 12);
    const c = st.done;
    const pts = [[1, 6], [2, 7], [3, 8], [4, 9], [5, 8], [6, 7], [7, 6], [8, 5], [9, 4], [10, 3], [11, 2], [12, 1]];
    for (const [x, y] of pts) {
      b.px(x, y, c);
      b.px(x, y + 1, c);
      b.px(x + 1, y + 1, shade(c, 0.12));
    }
    b.outline(theme.outline);
    return b;
  }
  if (kind === 'offline') {
    // An unplugged plug: offline, not asleep.
    const b = new PixelBuffer(19, 10);
    const g = theme.night ? '#8a8894' : '#8f8d88';
    const gl = theme.night ? '#a3a1ad' : '#a9a7a2';
    b.rect(0, 4, 4, 2, g); // cable
    b.rect(4, 1, 6, 8, g); // plug body
    b.rect(5, 2, 4, 1, gl);
    b.rect(10, 2, 3, 1, g); // pins
    b.rect(10, 6, 3, 1, g);
    b.rect(16, 1, 3, 8, g); // socket, apart from the plug
    b.rect(17, 3, 1, 1, theme.night ? '#3a3a42' : '#6c6a66');
    b.rect(17, 6, 1, 1, theme.night ? '#3a3a42' : '#6c6a66');
    b.outline(theme.night ? '#0c0c10' : '#ffffff');
    return b;
  }
  if (kind === 'unread') {
    const b = new PixelBuffer(6, 6);
    b.rect(1, 0, 4, 6, '#417cdd');
    b.rect(0, 1, 6, 4, '#417cdd');
    b.px(1, 1, '#8fb4ef');
    b.outline(theme.night ? '#0c0c10' : '#ffffff');
    return b;
  }
  return null;
}

/** 16×16 phase pictograms shown above working characters. */
export function paintPhaseIcon(phase, theme) {
  const b = new PixelBuffer(16, 16);
  const ink = theme.night ? '#e9e6f0' : '#4a4852';
  const paper = theme.night ? '#e9e6dc' : '#f6f4ee';
  const bg = theme.night ? '#2b2b31' : '#f3f1ea'; // only for "holes" inside a pictogram
  const run = theme.status.running;
  const runHi = tint(run, 0.45);
  const P = (x, y, c = ink) => b.px(x, y, c);
  const R = (x, y, w, h, c = ink) => b.rect(x, y, w, h, c);
  switch (phase) {
    case 'thinking': // thought cloud with three dots and two trailing puffs
      R(4, 2, 8, 1, bg); R(2, 3, 12, 6, bg); R(3, 9, 10, 1, bg); R(1, 4, 14, 4, bg);
      R(4, 5, 2, 2, run); R(7, 5, 2, 2, run); R(10, 5, 2, 2, run);
      R(3, 11, 2, 2, bg); R(1, 14, 1, 1, bg);
      break;
    case 'replying': // pencil writing a line
      for (let i = 0; i < 8; i++) { P(4 + i, 11 - i, run); P(5 + i, 11 - i, run); }
      P(12, 3, runHi); P(13, 2, runHi);
      P(3, 12); P(3, 13); P(4, 12);
      R(7, 13, 7, 1);
      break;
    case 'reading-file': // document with a folded corner
      R(4, 2, 8, 12, paper);
      R(10, 2, 2, 2, bg); P(10, 3, ink); P(11, 4, ink);
      R(4, 2, 6, 2, run);
      R(5, 6, 6, 1); R(5, 8, 6, 1); R(5, 10, 4, 1); R(5, 12, 5, 1);
      break;
    case 'saving-file': // page with a pencil over it
      R(2, 4, 8, 10, paper);
      R(3, 6, 5, 1); R(3, 8, 5, 1); R(3, 10, 3, 1);
      for (let i = 0; i < 6; i++) { P(8 + i, 11 - i, run); P(9 + i, 11 - i, run); }
      P(7, 12, ink);
      break;
    case 'searching':
    case 'searching-files': // magnifier (glass, ring, handle)
      R(4, 2, 5, 1); R(4, 9, 5, 1); R(2, 4, 1, 5); R(10, 4, 1, 5);
      P(3, 3); P(9, 3); P(3, 9); P(9, 9);
      R(3, 4, 7, 5, theme.night ? '#2c3a55' : '#dbe9fb'); R(4, 3, 5, 1, theme.night ? '#2c3a55' : '#dbe9fb');
      P(4, 4, '#ffffff');
      for (let i = 0; i < 4; i++) { P(10 + i, 10 + i, run); P(11 + i, 10 + i, run); }
      if (phase === 'searching-files') { R(11, 1, 4, 4, paper); R(11, 1, 4, 1, run); }
      break;
    case 'reading-web': { // globe with meridians
      const g = theme.night ? '#bcd3fb' : '#e3edfd';
      R(5, 2, 6, 12, run); R(3, 4, 10, 8, run); R(4, 3, 8, 10, run);
      R(7, 2, 2, 12, g); R(3, 7, 10, 2, g);
      P(5, 4, g); P(10, 4, g); P(5, 11, g); P(10, 11, g);
      break;
    }
    case 'testing': // flask with liquid and bubbles (ink + running blue, never the status green)
      R(6, 1, 4, 1); R(7, 2, 2, 4);
      R(5, 6, 6, 1, run); R(4, 7, 8, 2, run); R(3, 9, 10, 4, run); R(4, 13, 8, 1, run);
      P(5, 10, bg); P(8, 11, bg); P(10, 9, bg); P(6, 7, runHi);
      break;
    case 'checking': // checklist: two ticked boxes and an empty one
      for (const y of [2, 7]) {
        R(2, y, 4, 4, run);
        P(3, y + 2, '#ffffff'); P(4, y + 3, '#ffffff'); P(5, y + 1, '#ffffff');
        R(8, y + 1, 6, 1); R(8, y + 3, 4, 1);
      }
      R(2, 12, 4, 1); R(2, 15, 4, 1); R(2, 12, 1, 4); R(5, 12, 1, 4);
      R(8, 13, 5, 1);
      break;
    case 'compacting': // a stack of pages pressed down (ink + blue, not the waiting amber)
      R(7, 0, 2, 3, run); R(5, 2, 6, 1, run); R(6, 3, 4, 1, run);
      R(2, 6, 12, 1); R(2, 9, 12, 1); R(2, 12, 12, 1);
      R(1, 6, 1, 8); R(14, 6, 1, 8); R(1, 14, 14, 1);
      break;
    case 'processing':
    default: { // gear with eight teeth
      R(4, 4, 8, 8); R(5, 3, 6, 10); R(3, 5, 10, 6);
      R(7, 1, 2, 2); R(7, 13, 2, 2); R(1, 7, 2, 2); R(13, 7, 2, 2);
      R(3, 3, 2, 2); R(11, 3, 2, 2); R(3, 11, 2, 2); R(11, 11, 2, 2);
      R(6, 6, 4, 4, run); R(7, 5, 2, 6, run); R(5, 7, 6, 2, run);
      R(7, 7, 2, 2, bg);
    }
  }
  b.outline(theme.outline);
  return b;
}

/** Perhaps stuck: an hourglass, frames 0–2 upright, the sand running, 3 on its side, being turned. Tan sand, not the waiting amber. */
export function paintStuckIcon(frame, theme) {
  const f = ((frame | 0) % 4 + 4) % 4;
  const b = new PixelBuffer(16, 16);
  const ink = theme.night ? '#e9e6f0' : '#4a4852';
  const cap = theme.night ? '#b78452' : '#8f5f37';
  const glass = theme.night ? '#cfdbe6' : '#eaf2f8';
  const sand = '#c9a26b';
  const R = (x, y, w, h, c) => b.rect(x, y, w, h, c);
  // The glass: two bulbs and the neck, each row's span (x0, x1) from the top bulb down.
  const rows = [[4, 11], [4, 11], [5, 10], [6, 9], [7, 8], [7, 8], [6, 9], [5, 10], [4, 11], [4, 11]];
  rows.forEach(([x0, x1], i) => R(x0, 3 + i, x1 - x0 + 1, 1, glass));
  // Sand: the top bulb empties as the bottom one fills (rows from the top: 3–6 top, 9–12 bottom).
  const top = [4, 2, 1, 1][f];
  const bottom = [1, 2, 4, 4][f];
  for (let i = 0; i < top; i++) {
    const [x0, x1] = rows[3 - i];
    R(x0, 6 - i, x1 - x0 + 1, 1, sand);
  }
  for (let i = 0; i < bottom; i++) {
    const [x0, x1] = rows[9 - i];
    R(x0, 12 - i, x1 - x0 + 1, 1, sand);
  }
  if (f < 2) R(7, 7, 1, 2, sand); // the stream through the neck
  R(2, 1, 12, 2, cap);
  R(2, 13, 12, 2, cap);
  R(3, 1, 10, 1, tint(cap, 0.3));
  R(3, 3, 1, 10, ink); // the posts either side
  R(12, 3, 1, 10, ink);
  b.outline(theme.outline);
  if (f < 3) return b;
  // On its side, half way through being turned over.
  const side = new PixelBuffer(16, 16);
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
    const i = (y * 16 + x) * 4;
    if (!b.data[i + 3]) continue;
    const j = (x * 16 + (15 - y)) * 4;
    for (let k = 0; k < 4; k++) side.data[j + k] = b.data[i + k];
  }
  return side;
}

// ── Leisure icons (what someone in the lounge is doing) ──────────────────────────────────────

/**
 * 16×16 pictograms above people in the lounge, in the style of the work icons. None has a status colour's shape: no amber bubble, no red
 * diamond, no green check.
 */
export function paintLeisureIcon(activity, theme) {
  const b = new PixelBuffer(16, 16);
  const night = theme.night;
  // No amber, red, green or blue, which mean waiting, error, done and working; dimmer in the dark theme so that white shapes do not glare.
  const ink = night ? '#3a3842' : '#5a5862'; // marks drawn on the light fills: dark in both themes
  const paper = night ? '#cfcbc2' : '#fbfaf6';
  const soft = night ? '#8e8b98' : '#b4b1bb';
  const brown = night ? '#8c6c52' : '#9c7656';
  const mauve = night ? '#8a7aa6' : '#9a86b4';
  const teal = night ? '#64898a' : '#6f9a98';
  const rose = night ? '#ad8090' : '#c48e9e';
  const slate = night ? '#727a89' : '#7d8696';
  const sand = night ? '#bba27c' : '#d6bd8f';
  const P = (x, y, c = ink) => b.px(x, y, c);
  const R = (x, y, w, h, c = ink) => b.rect(x, y, w, h, c);
  const disc = (cx, cy, r, c) => {
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) if ((x + 0.5 - cx) ** 2 + (y + 0.5 - cy) ** 2 <= r * r) P(x, y, c);
  };
  switch (activity) {
    case 'coffee': { // a white mug of coffee with steam
      P(6, 1, soft); P(5, 2, soft); P(6, 3, soft); P(9, 1, soft); P(8, 2, soft); P(9, 3, soft);
      R(2, 5, 9, 9, paper); R(3, 6, 7, 2, brown); R(3, 6, 2, 1, tint(brown, 0.25));
      R(2, 13, 9, 1, shade(paper, 0.14)); R(9, 8, 1, 5, shade(paper, 0.08));
      R(11, 7, 2, 1, paper); R(13, 8, 1, 3, paper); R(11, 11, 2, 1, paper);
      break;
    }
    case 'tea': { // a round teapot
      P(7, 0, soft); P(8, 1, soft); P(7, 2, soft);
      R(6, 3, 4, 1, teal); R(7, 2, 2, 1, shade(teal, 0.2));
      disc(8, 9, 5.2, teal);
      R(5, 6, 3, 1, tint(teal, 0.35));
      R(13, 6, 1, 2, teal); R(14, 5, 1, 2, teal); R(12, 8, 1, 2, teal);
      R(1, 7, 2, 1, teal); R(1, 8, 1, 3, teal); R(2, 11, 1, 1, teal);
      R(4, 14, 8, 1, shade(teal, 0.25));
      break;
    }
    case 'fire': { // a flame with a second tongue over two crossed logs (peach, not the waiting amber)
      const flame = night ? '#bf9a84' : '#efbfa0';
      const core = night ? '#e2d6c4' : '#fdf4e6';
      R(7, 1, 1, 1, flame); R(6, 2, 2, 1, flame); R(6, 3, 3, 1, flame); R(11, 3, 1, 1, flame);
      R(5, 4, 4, 1, flame); R(10, 4, 2, 1, flame); R(5, 5, 7, 1, flame); R(4, 6, 8, 1, flame);
      R(3, 7, 10, 4, flame); R(4, 11, 8, 1, flame);
      R(6, 7, 4, 4, core); R(7, 6, 2, 1, core); R(6, 5, 1, 1, core);
      R(2, 12, 12, 1, brown); R(3, 13, 10, 1, shade(brown, 0.2)); R(2, 14, 3, 1, shade(brown, 0.3)); R(11, 14, 3, 1, shade(brown, 0.3));
      R(5, 12, 1, 2, tint(brown, 0.3)); R(10, 12, 1, 2, tint(brown, 0.3));
      break;
    }
    case 'books': { // a closed book with a coloured cover
      R(2, 2, 11, 12, mauve); R(2, 2, 11, 1, tint(mauve, 0.3));
      R(13, 3, 1, 11, paper); R(3, 14, 11, 1, paper); R(13, 14, 1, 1, shade(paper, 0.15));
      R(2, 2, 2, 12, shade(mauve, 0.25));
      R(6, 5, 5, 1, tint(mauve, 0.5)); R(6, 7, 4, 1, tint(mauve, 0.5));
      break;
    }
    case 'arcade': { // a game pad
      R(2, 5, 12, 6, slate); R(1, 6, 14, 5, slate); R(1, 10, 4, 3, slate); R(11, 10, 4, 3, slate);
      R(2, 5, 12, 1, tint(slate, 0.3));
      R(4, 7, 1, 3, paper); R(3, 8, 3, 1, paper);
      P(11, 7, paper); P(12, 8, paper); P(10, 8, paper); P(11, 9, paper);
      break;
    }
    case 'music': { // two beamed notes
      R(6, 2, 7, 2, mauve); R(6, 4, 1, 7, mauve); R(12, 4, 1, 6, mauve);
      R(3, 10, 4, 3, mauve); R(2, 11, 1, 1, mauve); R(9, 9, 4, 3, mauve); R(8, 10, 1, 1, mauve);
      R(7, 2, 5, 1, tint(mauve, 0.35));
      break;
    }
    case 'fish': { // a fish and a bubble
      R(3, 6, 8, 5, rose); R(4, 5, 6, 7, rose); R(2, 7, 1, 3, rose);
      R(11, 7, 1, 3, rose); R(12, 6, 1, 5, rose); R(13, 5, 1, 7, rose);
      R(5, 10, 4, 1, tint(rose, 0.45)); R(7, 7, 1, 3, shade(rose, 0.18));
      P(4, 7, ink);
      R(2, 1, 2, 2, paper); P(5, 3, paper);
      break;
    }
    case 'snack': { // a doughnut
      for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
        const d = Math.hypot(x + 0.5 - 8, y + 0.5 - 8.5);
        if (d > 6.4 || d < 2.3) continue;
        P(x, y, y < 9 || (x % 4 === 1 && y < 11) ? rose : sand);
      }
      P(5, 5, paper); P(9, 4, mauve); P(11, 7, paper); P(4, 8, mauve);
      break;
    }
    case 'chat': { // two speech bubbles facing each other (no dots: that is the thinking sign)
      const back = night ? '#a7a29a' : '#ddd8ce';
      R(6, 1, 9, 6, back); R(7, 0, 7, 1, back); P(12, 7, back); P(13, 8, back);
      R(1, 6, 10, 6, paper); R(2, 5, 8, 1, paper); R(2, 12, 8, 1, paper); P(3, 13, paper); P(2, 14, paper);
      break;
    }
    case 'daydream': { // a blank face: miles away
      disc(8, 8, 6.4, paper);
      P(5, 7, ink); P(10, 7, ink);
      R(6, 11, 4, 1, ink);
      R(3, 5, 3, 1, soft); R(10, 5, 3, 1, soft);
      break;
    }
    case 'cat': { // a happy cat face (eyes shut)
      R(3, 6, 10, 7, sand); R(4, 5, 8, 9, sand); R(2, 7, 12, 5, sand);
      R(3, 2, 2, 4, sand); R(11, 2, 2, 4, sand); P(4, 3, rose); P(11, 3, rose);
      R(6, 10, 4, 3, paper);
      P(5, 8, ink); P(6, 7, ink); P(7, 8, ink); P(9, 8, ink); P(10, 7, ink); P(11, 8, ink);
      P(8, 10, rose);
      break;
    }
    case 'foosball': { // a football
      disc(8, 8, 6.6, paper);
      R(7, 6, 3, 3, ink); P(8, 5, ink); P(6, 7, ink); P(10, 7, ink);
      R(2, 5, 2, 2, ink); R(12, 5, 2, 2, ink); R(3, 11, 2, 2, ink); R(11, 11, 2, 2, ink); R(7, 13, 2, 1, ink); R(7, 2, 2, 1, ink);
      break;
    }
    case 'chess': { // a go board seen from above with a black and a white stone on it
      R(1, 3, 14, 11, sand); R(1, 3, 14, 1, tint(sand, 0.35)); R(1, 13, 14, 1, shade(sand, 0.2));
      for (const y of [5, 8, 11]) R(2, y, 12, 1, shade(sand, 0.32));
      for (const x of [4, 8, 12]) R(x, 4, 1, 9, shade(sand, 0.32));
      R(3, 4, 3, 3, ink); R(7, 7, 3, 3, paper); R(11, 10, 3, 3, ink);
      break;
    }
    case 'milktea': { // afternoon tea (office/routines.js): a cup of milk tea with pearls, a domed lid and a straw
      const tea = night ? '#b39a7a' : '#d9bf98';
      R(10, 0, 1, 2, soft); R(9, 2, 1, 2, soft); // the straw
      R(5, 3, 6, 1, paper); R(4, 4, 8, 1, paper); // the lid
      R(3, 5, 10, 1, shade(paper, 0.12));
      R(4, 6, 8, 3, tea); R(4, 9, 8, 2, tea); R(5, 11, 6, 3, tea); R(5, 14, 6, 1, shade(tea, 0.2));
      R(4, 6, 1, 5, tint(tea, 0.35)); // the light on the cup
      P(6, 12, ink); P(8, 13, ink); P(9, 11, ink); P(7, 10, ink); P(10, 12, ink); // pearls
      break;
    }
    case 'smile': { // a happy face, warm (not the white one miles away), eyes shut, a big smile: a sip of milk tea
      disc(8, 8, 6.4, night ? '#c9b79a' : '#f7e4c6');
      P(4, 7, ink); P(5, 6, ink); P(6, 7, ink); P(9, 7, ink); P(10, 6, ink); P(11, 7, ink);
      P(4, 10, ink); P(5, 11, ink); R(6, 12, 4, 1, ink); P(10, 11, ink); P(11, 10, ink);
      R(6, 11, 4, 1, rose);
      P(3, 9, rose); P(12, 9, rose);
      break;
    }
    case 'run': { // a running shoe, its sole light, and the wind behind it
      R(4, 3, 4, 2, teal); R(4, 5, 5, 2, teal); R(4, 7, 8, 2, teal); R(4, 9, 11, 2, teal);
      R(4, 3, 4, 1, tint(teal, 0.35)); R(9, 6, 1, 1, paper); R(10, 7, 1, 1, paper); R(12, 8, 1, 1, paper);
      R(5, 8, 5, 1, tint(teal, 0.45));
      R(3, 11, 12, 2, paper); R(4, 13, 10, 1, shade(paper, 0.2));
      R(0, 5, 2, 1, soft); R(0, 8, 3, 1, soft); R(0, 11, 2, 1, soft);
      break;
    }
    case 'yoga': { // somebody cross-legged, the arms out to the knees
      R(6, 1, 4, 3, mauve); R(7, 0, 2, 5, mauve); R(6, 1, 2, 1, tint(mauve, 0.4));
      R(6, 5, 4, 6, mauve); R(6, 5, 1, 5, tint(mauve, 0.3));
      for (const [x, y] of [[4, 5], [3, 7], [1, 9]]) { R(x, y, 2, 2, mauve); R(14 - x, y, 2, 2, mauve); }
      R(3, 11, 10, 1, mauve); R(1, 12, 14, 2, mauve); R(1, 12, 14, 1, tint(mauve, 0.2)); R(3, 14, 10, 1, shade(mauve, 0.25));
      break;
    }
    case 'lift': { // a dumbbell
      R(6, 7, 4, 2, soft);
      R(3, 3, 3, 10, slate); R(1, 5, 2, 6, slate); R(10, 3, 3, 10, slate); R(13, 5, 2, 6, slate);
      R(3, 3, 1, 10, tint(slate, 0.35)); R(10, 3, 1, 10, tint(slate, 0.35)); R(1, 5, 1, 6, tint(slate, 0.35));
      R(3, 12, 3, 1, shade(slate, 0.25)); R(10, 12, 3, 1, shade(slate, 0.25));
      break;
    }
    case 'water': { // a watering can and drops from its rose
      R(7, 6, 7, 8, teal); R(7, 6, 7, 1, tint(teal, 0.4)); R(7, 13, 7, 1, shade(teal, 0.25)); R(7, 7, 1, 6, tint(teal, 0.2));
      R(5, 9, 2, 3, teal); R(4, 7, 2, 3, teal); R(2, 5, 3, 2, shade(teal, 0.2));
      R(8, 2, 5, 1, slate); R(7, 3, 1, 3, slate); R(13, 3, 1, 3, slate);
      P(1, 8, soft); P(3, 9, soft); P(2, 11, soft); P(1, 13, soft);
      break;
    }
    case 'pingpong': { // a bat and a ball
      disc(6.5, 6.5, 5.2, rose); R(4, 3, 3, 1, tint(rose, 0.4)); R(3, 4, 1, 2, tint(rose, 0.4));
      R(9, 10, 2, 1, brown); R(9, 11, 3, 1, brown); R(10, 12, 3, 1, brown); R(11, 13, 3, 1, brown); R(12, 14, 2, 1, brown);
      R(8, 9, 3, 1, shade(rose, 0.25));
      R(12, 2, 3, 3, paper); P(14, 4, shade(paper, 0.2));
      break;
    }
    case 'print': { // a printer, a sheet going in and one coming out
      R(4, 1, 8, 5, paper); R(4, 1, 8, 1, shade(paper, 0.08));
      R(1, 6, 14, 6, slate); R(1, 6, 14, 1, tint(slate, 0.35)); P(12, 8, paper);
      R(4, 10, 8, 5, paper); R(4, 10, 8, 1, shade(slate, 0.35));
      R(5, 12, 6, 1, soft); R(5, 14, 4, 1, soft);
      break;
    }
    case 'parcel': { // a parcel, a string round it
      R(2, 4, 12, 10, sand); R(2, 4, 12, 3, tint(sand, 0.3)); R(2, 7, 12, 1, shade(sand, 0.2)); R(2, 13, 12, 1, shade(sand, 0.25));
      R(7, 4, 2, 10, brown); R(5, 2, 2, 2, brown); R(9, 2, 2, 2, brown); R(7, 3, 2, 1, brown);
      R(3, 10, 3, 2, paper);
      break;
    }
    case 'nap': { // Zz
      const z = night ? '#8484a6' : '#8f8fb3';
      R(2, 7, 7, 2, z); R(6, 9, 2, 1, z); R(5, 10, 2, 1, z); R(4, 11, 2, 1, z); R(3, 12, 2, 1, z); R(2, 13, 7, 2, z);
      R(10, 1, 5, 1, z); P(13, 2, z); P(12, 3, z); P(11, 4, z); R(10, 5, 5, 1, z);
      break;
    }
    case 'guitar':
    default: { // a guitar
      R(2, 9, 6, 5, brown); R(3, 8, 4, 7, brown); R(1, 10, 8, 3, brown); R(4, 7, 3, 1, brown);
      P(4, 11, shade(brown, 0.5)); P(5, 11, shade(brown, 0.5)); P(4, 10, shade(brown, 0.5));
      for (let i = 0; i < 6; i++) { P(7 + i, 8 - i, shade(brown, 0.3)); P(8 + i, 8 - i, shade(brown, 0.3)); }
      R(13, 1, 2, 2, shade(brown, 0.45));
      R(2, 9, 2, 1, tint(brown, 0.3));
    }
  }
  b.outline(theme.outline);
  // A soft halo, so an icon over a busy background (the fire, a shelf) still reads.
  return sticker(b, night ? '#34343b' : '#fdfdf8');
}

/** A sheet carried between desks, 9×10: 'file' a page of text, 'result' the same with a green tick, 'note' a small yellow sticky. */
export function paintPaper(kind, theme) {
  const b = new PixelBuffer(9, 10);
  const paper = theme.night ? '#e4e1d8' : '#fbfaf5';
  b.rect(1, 1, 6, 8, paper);
  b.rect(7, 2, 1, 7, paper);
  b.px(6, 1, shade(paper, 0.18)); // the turned-down corner
  b.px(7, 2, shade(paper, 0.1));
  if (kind === 'note') {
    // The owner's note to someone they answered (office/behavior.js ownerVisit).
    const n = new PixelBuffer(9, 9);
    const yel = theme.night ? '#e3c95a' : '#f6dc6b';
    n.rect(1, 1, 7, 7, yel);
    n.rect(1, 1, 7, 1, shade(yel, 0.12)); // the sticky strip
    n.px(7, 7, shade(yel, 0.22)); // a lifted corner
    n.rect(2, 3, 4, 1, '#8a7a3a');
    n.rect(2, 5, 3, 1, '#8a7a3a');
    return n.outline(theme.outline);
  }
  if (kind === 'result') {
    for (const [x, y] of [[2, 5], [3, 6], [4, 5], [5, 4], [6, 3]]) b.px(x, y, '#3f9a5c');
    b.px(3, 7, '#3f9a5c');
  } else {
    b.rect(2, 3, 3, 1, '#98a2b3');
    b.rect(2, 5, 5, 1, '#98a2b3');
    b.rect(2, 7, 4, 1, '#98a2b3');
  }
  return b.outline(theme.outline);
}

/** A newcomer's cardboard box, 13×12, a plant poking out of it. */
export function paintBox(theme) {
  const b = new PixelBuffer(13, 12);
  const card = theme.night ? '#b98a57' : '#d2a26a';
  const dark = shade(card, 0.2);
  const tape = theme.night ? '#d9cfb8' : '#efe6cf';
  // The plant's leaves over the top edge.
  b.rect(8, 0, 2, 1, '#4f9a55');
  b.rect(7, 1, 4, 1, '#62b067');
  b.px(9, 2, '#3f7f45');
  // The box: front and top, a strip of tape down the middle.
  b.rect(1, 3, 11, 2, tint(card, 0.12));
  b.rect(1, 5, 11, 6, card);
  b.rect(1, 5, 11, 1, dark);
  b.rect(11, 5, 1, 6, dark);
  b.rect(6, 3, 1, 2, tape);
  b.rect(6, 5, 1, 3, tape);
  b.rect(3, 8, 3, 1, dark); // a handle slot
  return b.outline(theme.outline);
}

/** The cake on a buddy's 100th day or anniversary, 11×13; the candle's flame flickers by frame, 0 is the still one. */
export function paintCake(theme, frame = 0) {
  const b = new PixelBuffer(11, 13);
  const sponge = '#f6d29b';
  const icing = '#fbf3f6';
  const berry = '#e8483f';
  // The flame and the candle.
  const lean = frame & 1;
  b.rect(5 + lean, 0, 1, 1, '#ffe27a');
  b.rect(5, 1, 1, 2, '#ffb43d');
  b.px(5, 2, '#ff7a2f');
  b.rect(5, 3, 1, 3, '#7fb7f0');
  b.px(5, 4, '#ffffff');
  // The top layer, a berry either side of the candle.
  b.rect(2, 6, 7, 1, icing);
  b.rect(2, 7, 7, 2, sponge);
  b.px(3, 7, icing);
  b.px(7, 7, icing);
  b.px(3, 6, berry);
  b.px(7, 6, berry);
  // The bottom layer, wider, and the plate.
  b.rect(1, 9, 9, 1, icing);
  b.rect(1, 10, 9, 1, sponge);
  b.px(4, 10, '#e9b26f');
  b.rect(0, 11, 11, 1, theme.night ? '#c9ccd2' : '#e7e9ee');
  return b.outline(theme.outline);
}

// ── The office cat (original design: a ginger-and-white cat) ───────────────────────────────

const CAT_FRAMES = {
  // f fur, s stripe, w white, e eye, k closed eye, n nose, p inner ear, . clear. Facing left; 18×13.
  walk0: [
    '...............f..',
    '.f...f.........f..',
    '.pf.fp.........f..',
    '.fffff........f...',
    'feffefsfsfs..ff...',
    'fwwnwffsfsfsfff...',
    '.wwwffffffffff....',
    '..wffffffffffw....',
    '...ff.ff..ff.ff...',
    '...ff.ff..ff.ff...',
    '...ww.ww..ww.ww...',
    '..................',
    '..................',
  ],
  walk1: [
    '................f.',
    '.f...f.........f..',
    '.pf.fp.........f..',
    '.fffff........f...',
    'feffefsfsfs..ff...',
    'fwwnwffsfsfsfff...',
    '.wwwffffffffff....',
    '..wffffffffffw....',
    '....fff....fff....',
    '....fff....fff....',
    '....ww......ww....',
    '..................',
    '..................',
  ],
  sit0: [
    '..................',
    '....f...f.........',
    '....pf.fp.........',
    '....fffff.........',
    '...fefffef........',
    '...ffwnwff........',
    '....fwwwf.........',
    '....fwwwfs........',
    '...ffwwwffs.......',
    '...ffwwwfff...ff..',
    '...fffffffffffff..',
    '...wwfffffww......',
    '..................',
  ],
  sit1: [
    '..................',
    '....f...f.........',
    '....pf.fp.........',
    '....fffff.........',
    '...fefffef........',
    '...ffwnwff........',
    '....fwwwf.........',
    '....fwwwfs........',
    '...ffwwwffs...f...',
    '...ffwwwfff...f...',
    '...ffffffffffff...',
    '...wwfffffww......',
    '..................',
  ],
  // Curled up asleep: head tucked on the left (ears, shut eyes), tail wrapped round the front.
  sleep0: [
    '..................',
    '..................',
    '..................',
    '.f...f............',
    '.pf.fp..sfsfs.....',
    '.fffffsfsfsfsff...',
    'fkffkffffffffff...',
    'fwwnwfffffffffff..',
    '.wwwffffffffffff..',
    '..fffffffffffff...',
    '..wwsfsfsfsfsff...',
    '...ffffffffff.....',
    '..................',
  ],
  sleep1: [
    '..................',
    '..................',
    '..................',
    '..................',
    '.f...f..sfsfs.....',
    '.pf.fpsfsfsfsff...',
    'fkffkffffffffff...',
    'fwwnwfffffffffff..',
    '.wwwffffffffffff..',
    '..fffffffffffff...',
    '..wwsfsfsfsfsff...',
    '...ffffffffff.....',
    '..................',
  ],
  // Rolled on its back (petted, office/behavior.js petCat): the head on its side on the left, the white
  // belly up, four paws in the air (frame 1: a kick), the striped back and the tail on the floor.
  belly0: [
    '..................',
    '..................',
    '..................',
    '.......ww.....ww..',
    '.f...f..ff...ff...',
    '.pf.fp...ff.ff....',
    '.fffffwwwwwwwwf...',
    'feffefwwwwwwwwwf..',
    'fwwnwfffffffffff..',
    '.wwwffsfsfsfsfsff.',
    '....fffffffffffff.',
    '................ff',
    '..................',
  ],
  belly1: [
    '..................',
    '..................',
    '..............ww..',
    '.......ww.....ff..',
    '.f...f..ff...ff...',
    '.pf.fp...ff.ff....',
    '.fffffwwwwwwwwf...',
    'feffefwwwwwwwwwf..',
    'fwwnwfffffffffff..',
    '.wwwffsfsfsfsfsfff',
    '....ffffffffffff.f',
    '..................',
    '..................',
  ],
  // Eating at its bowl (office/behavior.js feedCat): standing, the head down in the bowl on its left
  // (frame 1: a bite, the head a little lower), the tail up.
  eat0: [
    '................f.',
    '...............f..',
    '...............f..',
    '..............f...',
    '.....sfsfsfs.ff...',
    '.f...ffsfsfsfff...',
    '.pf.fpffffffffw...',
    '.ffffffffffffw....',
    'feffefff..ff.ff...',
    'fwwnwff...ff.ff...',
    '.www.ff...ff.ff...',
    '.....ww...ww.ww...',
    '..................',
  ],
  eat1: [
    '................f.',
    '...............f..',
    '...............f..',
    '..............f...',
    '.....sfsfsfs.ff...',
    '.....ffsfsfsfff...',
    '.f...fffffffffw...',
    '.pf.fpfffffffw....',
    '.fffffff..ff.ff...',
    'feffeff...ff.ff...',
    'fwwnwff...ff.ff...',
    '.www.ww...ww.ww...',
    '..................',
  ],
};

/**
 * The cat: pose 'walk' | 'sit' | 'sleep' | 'belly' | 'eat', facing 'left' | 'right', frame 0/1. opts.scarf: true for the December one,
 * 'spring' for the Spring Festival one; opts.happy: eyes shut.
 */
export function paintCat(pose, facing, frame, theme, opts = {}) {
  const art = CAT_FRAMES[(CAT_FRAMES[pose + '0'] ? pose : 'sit') + (frame & 1)];
  const night = theme.night;
  const C = {
    f: night ? '#d8924f' : '#e8a35a',
    s: night ? '#b06d33' : '#c97c3a',
    w: night ? '#e9e2d6' : '#fbf4e8',
    e: '#2b2525',
    k: '#6b4a3a', // closed eye
    n: '#e07a9a',
    p: '#f2a7b5',
  };
  const b = new PixelBuffer(18, 13);
  art.forEach((row, y) => [...row].forEach((ch, x) => { if (C[ch]) b.px(x, y, opts.happy && ch === 'e' ? C.k : C[ch]); }));
  if (opts.scarf) {
    // A band at the neck and a short dangling end; at the Spring Festival red and gold, like everyone's.
    const spring = opts.scarf === 'spring';
    const red = spring ? '#c8202c' : '#a3242c';
    const end = spring ? '#f2c14e' : '#fbf8f2';
    if (pose === 'walk') { b.rect(1, 6, 5, 2, red); b.rect(3, 8, 2, 2, red); b.px(4, 9, end); }
    else if (pose === 'sit') { b.rect(4, 6, 6, 2, red); b.rect(8, 8, 2, 2, red); b.px(8, 9, end); }
    else if (pose === 'eat') { b.rect(5, 5, 2, 4, red); b.rect(7, 8, 1, 2, red); b.px(7, 9, end); }
    else if (pose === 'belly') { b.rect(5, 6, 2, 4, red); b.px(4, 9, red); b.px(4, 10, end); }
    else { b.rect(2, 9, 4, 2, red); b.px(5, 10, end); }
  }
  b.outline(theme.outline);
  return facing === 'right' ? b.flipX() : b;
}

/** The bag of milk tea the courier brings, 12×13: kraft paper, two cups standing in it. */
export function paintTeaBag(theme) {
  const night = theme.night;
  const kraft = night ? '#a8865a' : '#caa16b';
  const lid = night ? '#d8d4cb' : '#fbfaf6';
  const tea = night ? '#b39a7a' : '#d9bf98';
  const straw = night ? '#8e8b98' : '#9a96a3';
  const b = new PixelBuffer(12, 13);
  b.rect(4, 1, 1, 2, straw);
  b.rect(8, 1, 1, 2, straw);
  b.rect(3, 3, 3, 1, lid);
  b.rect(7, 3, 3, 1, lid);
  b.rect(3, 4, 6, 1, tea);
  b.px(9, 4, tea);
  b.rect(2, 5, 8, 1, tint(kraft, 0.2)); // the bag's top, folded over
  b.rect(2, 6, 8, 6, kraft);
  b.rect(2, 6, 8, 1, shade(kraft, 0.18));
  b.rect(4, 8, 4, 2, lid); // a plain label
  b.rect(9, 7, 1, 5, shade(kraft, 0.12));
  return b.outline(theme.outline);
}

/** The cat's bowl in the lounge, 12×8, empty or heaped with kibble. */
export function paintCatBowl(full, theme) {
  const night = theme.night;
  const red = night ? '#c0585e' : '#de6a6f';
  const light = night ? '#d8797e' : '#f29498';
  const dark = night ? '#8f3c41' : '#b34a50';
  const inside = night ? '#4a3032' : '#6e4245';
  const kib = night ? '#9a6234' : '#b5743c';
  const kibLight = night ? '#c08a52' : '#dca066';
  const b = new PixelBuffer(12, 8);
  b.rect(3, 2, 6, 1, red); // the back of the rim
  b.rect(2, 3, 8, 1, inside);
  b.px(1, 3, red);
  b.px(10, 3, red);
  b.rect(1, 4, 10, 1, light); // the front of the rim
  b.rect(1, 5, 10, 1, red);
  b.rect(2, 6, 8, 1, dark); // its foot
  if (full) {
    b.rect(5, 1, 2, 1, kib);
    b.rect(3, 2, 6, 1, kib);
    b.rect(2, 3, 8, 1, kib);
    for (const [x, y] of [[5, 1], [4, 2], [7, 2], [3, 3], [6, 3], [9, 3]]) b.px(x, y, kibLight);
  }
  b.outline(theme.outline);
  return b;
}

// ── Canvas conversion + cache (browser only) ──────────────────────────────────────────────

export function makeCanvas(w, h) {
  const c = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(w, h) : document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

export function bufferToCanvas(buf) {
  const c = makeCanvas(buf.w, buf.h);
  const ctx = c.getContext('2d');
  ctx.putImageData(new ImageData(new Uint8ClampedArray(buf.data), buf.w, buf.h), 0, 0);
  return c;
}

/** So many small pictures are kept: a page left open for days keeps meeting new poses, people and desks. */
const SPRITE_CACHE_MAX = 4000;
/** The sides of a sheet (px); some 260 poses of people fit on one. */
const SHEET = 512;
/** So much taller than the picture a row of a sheet may be. */
const ROW_SPARE = 6;

/** A small picture: the part of the canvas `on` that starts at `x`, `y`. */
class Sprite {
  constructor(buf) {
    Object.assign(this, { on: bufferToCanvas(buf), x: 0, y: 0, width: buf.w, height: buf.h });
  }
  draw(ctx, x, y, w = this.width, h = this.height) {
    ctx.drawImage(this.on, this.x, this.y, this.width, this.height, x, y, w, h);
  }
}

/**
 * The small pictures the office is put together from, each painted once and kept under a key. They share sheets: a canvas of its own costs
 * the page some 25 KB beside its pixels, and the graphics process a surface.
 */
export class SpriteCache {
  constructor(max = SPRITE_CACHE_MAX) {
    this.max = max;
    this.clear();
  }
  clear() {
    this.map = new Map();
    this.loose = []; // painted since the last pack(), each still on a canvas of its own
    this.sheet = null; // the one with room: { canvas, ctx, y (free from there down), rows: [{ y, h, x (free from there on) }] }
  }
  /** Any value under a key, made once. When there are too many all of them go: what is still wanted is painted again. */
  entry(key, make) {
    let e = this.map.get(key);
    if (e === undefined) {
      if (this.map.size >= this.max) this.clear();
      e = make();
      this.map.set(key, e);
    }
    return e;
  }
  /** The picture under a key; null when `make` paints none. */
  get(key, make) {
    return this.entry(key, () => this.picture(make()));
  }
  /** What was painted (a PixelBuffer, or null) as a Sprite. The next pack() puts it on a sheet. */
  picture(buf) {
    if (!buf) return null;
    const s = new Sprite(buf);
    this.loose.push(s);
    return s;
  }
  /**
   * Puts what was painted since the last time on a sheet. Called before a frame, for all of it at once: a sheet painted on in the middle of
   * a frame that draws from it is copied by the browser each time.
   */
  pack() {
    for (const s of this.loose) {
      const at = this._room(s.width, s.height);
      if (!at) continue; // larger than a sheet: it stays on its own canvas
      this.sheet.ctx.drawImage(s.on, at.x, at.y);
      Object.assign(s, at, { on: this.sheet.canvas });
    }
    this.loose.length = 0;
  }
  /** Where a picture goes: in a row of about its height with room left, a pixel apart from the next. Null for one larger than a sheet. */
  _room(w, h) {
    if (w > SHEET || h > SHEET) return null;
    let row = this.sheet?.rows.find((r) => r.h >= h && r.h <= h + ROW_SPARE && r.x + w <= SHEET);
    if (!row) {
      if (!this.sheet || this.sheet.y + h > SHEET) {
        const canvas = makeCanvas(SHEET, SHEET);
        this.sheet = { canvas, ctx: canvas.getContext('2d'), y: 0, rows: [] };
      }
      row = { y: this.sheet.y, h, x: 0 };
      this.sheet.rows.push(row);
      this.sheet.y += h + 1;
    }
    const at = { x: row.x, y: row.y };
    row.x += w + 1;
    return at;
  }
}
