// Code-drawn pixel sprites. Everything is painted into a PixelBuffer (plain RGBA array, testable
// without a canvas), outlined, and only then copied to an offscreen canvas in the browser.
// No image files are loaded.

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
// 24×36 frame (the art grid is 24 px per tile); feet on rows 32–33, centred between columns 11
// and 12. Faces have 2×2 eyes with a catch light, ears, a mouth and blush; hair has a highlight
// and a shadow line; clothes have a shaded side, a hem and a collar.

export const CHAR_W = 24;
export const CHAR_H = 36;
export const CHAR_FOOT_Y = 33;

const EYE = '#2a2630';
const EYE_HI = '#f4f2f7';
const BLUSH = 'rgba(240,120,120,0.42)';
const SHOE = '#2f2a30';
const SHOE_HI = '#5a525e';
const FRAME = '#3a3f58';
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
  return { ...look, skin: g(look.skin), hair: g(look.hair), clothes: g(look.clothes), trim: g(look.trim), pants: g(look.pants), grey: true };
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
}

function accessoryFront(b, look, dy) {
  switch (look.accessory) {
    case 'glasses':
      for (const x0 of [8, 12]) {
        b.rect(x0, 11 + dy, 4, 1, FRAME);
        b.rect(x0, 14 + dy, 4, 1, FRAME);
        b.rect(x0, 12 + dy, 1, 2, FRAME);
        b.rect(x0 + 3, 12 + dy, 1, 2, FRAME);
      }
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
      break;
    default:
  }
}

function santaHat(b, dy, facing, grey) {
  // Deep green with a white trim: festive without borrowing the red that means "error".
  const G = grey ? '#9a9894' : '#2f6b45';
  const Gl = grey ? '#b0aea9' : '#3f8458';
  const W = grey ? '#d6d4cf' : '#f7f4ee';
  b.rect(8, 3 + dy, 8, 3, G);
  b.rect(9, 2 + dy, 6, 1, G);
  b.rect(10, 3 + dy, 2, 1, Gl);
  if (facing === 'left') {
    b.rect(6, 1 + dy, 4, 2, G);
    b.rect(3, 0 + dy, 3, 3, W);
  } else {
    b.rect(14, 1 + dy, 4, 2, G);
    b.rect(18, 0 + dy, 3, 3, W);
  }
  b.rect(6, 6 + dy, 12, 2, W);
  b.rect(6, 7 + dy, 12, 1, grey ? '#c4c2bd' : '#e6e1d6');
}

/**
 * Paint a character. pose: 'stand' | 'walk' | 'sitBack' | 'sitFront' | 'sitSide' | 'reach' |
 * 'stretch' | 'nap' | 'chat'. facing: 'down' | 'up' | 'left' | 'right'. frame: 0..3.
 */
export function paintCharacter(look, pose, facing, frame = 0, opts = {}) {
  if (facing === 'right') {
    return paintCharacter(look, pose, 'left', frame, opts).flipX();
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
  let dy = 0;
  if (pose === 'nap') dy = 4;
  if (pose === 'sitBack' || pose === 'sitFront') dy = 1;
  if ((pose === 'walk' && (f === 1 || f === 3)) || (pose === 'stretch' && f >= 2)) dy -= 1;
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
    if (pose === 'sitSide' || pose === 'chat') {
      const lift = pose === 'chat' && f >= 2 ? -1 : 0;
      b.rect(6, 21 + dy + lift, 5, 2, body);
      b.rect(6, 22 + dy + lift, 5, 1, bodyShade);
      b.rect(4, 21 + dy + lift, 2, 2, S);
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
    if (look.accessory === 'glasses') {
      b.rect(7, 11 + dy, 4, 1, FRAME);
      b.rect(7, 14 + dy, 4, 1, FRAME);
      b.rect(10, 12 + dy, 1, 2, FRAME);
      b.rect(11, 12 + dy, 2, 1, FRAME);
    }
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
    if (opts.hat) santaHat(b, dy, 'left', opts.greyHat);
  } else if (facing === 'up') {
    // ── Back view ──
    if (pose !== 'sitBack') {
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
    if (opts.hat) santaHat(b, dy, 'up', opts.greyHat);
  } else {
    // ── Front view ──
    if (pose !== 'sitFront') {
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
    if (pose === 'nap') eyes = 'closed';
    else if (opts.blink && f === 2) eyes = 'blink';
    else if (opts.mood === 'worried') eyes = 'worried';
    face(b, S, dy, eyes, look);
    accessoryFront(b, look, dy);
    if (look.accessory === 'scarf' && T) {
      b.rect(8, 18 + dy, 8, 3, T);
      b.rect(14, 21 + dy, 2, 4, T);
      b.rect(8, 20 + dy, 8, 1, shade(T, 0.15));
    }
    if (opts.hat) santaHat(b, dy, 'down', opts.greyHat);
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

export function paintStatusIcon(kind, theme) {
  const st = theme.status;
  const ink = theme.statusInk;
  const edge = theme.night ? '#d9d9de' : '#fdfdf8';
  if (kind === 'awaiting') {
    const b = badge(st.awaiting, theme.night ? theme.outline : '#7a4e00');
    glyph(b, '?', 5, 2, ink.awaiting);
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
      R(3, 4, 7, 5, theme.night ? '#2c3a55' : '#dbe9fb'); R(4, 3, 5, 1, theme.night ? '#2c3a55' : '#dbe9fb'); R(4, 9, 5, 0);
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

// ── Canvas conversion + cache (browser only) ──────────────────────────────────────────────

export function bufferToCanvas(buf) {
  const c = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(buf.w, buf.h) : document.createElement('canvas');
  c.width = buf.w;
  c.height = buf.h;
  const ctx = c.getContext('2d');
  ctx.putImageData(new ImageData(new Uint8ClampedArray(buf.data), buf.w, buf.h), 0, 0);
  return c;
}

export class SpriteCache {
  constructor() {
    this.map = new Map();
  }
  clear() {
    this.map.clear();
  }
  get(key, make) {
    let c = this.map.get(key);
    if (!c) {
      const buf = make();
      c = buf ? bufferToCanvas(buf) : null;
      this.map.set(key, c);
      if (this.map.size > 4000) this.map.delete(this.map.keys().next().value);
    }
    return c;
  }
}
