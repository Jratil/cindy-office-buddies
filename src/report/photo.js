// The office group photo: the whole floor plan, not only the part the window shows, drawn by the office's own renderer at a whole number of
// photo pixels per art pixel; with what the office always shows but no speech bubbles (they quote replies), pointer or arrange marks; the
// date in the bottom-right corner in a film camera's orange digits. The logic page keeps it in Cindy's media library.

import { Renderer, MAX_BACKING_PX } from '../office/render.js';
import { TILE } from '../office/behavior.js';
import { dayKey } from '../office/cues.js';
import { PixelBuffer, bufferToCanvas } from '../office/sprites.js';
import { encodePng } from '../shared/png.js';

/** Photo pixels per art pixel: two, so it stays sharp on any screen; one for a very large office. */
export const PHOTO_FACTOR = 2;

/** Photo pixels per art pixel for this floor plan, within the canvas budget the office itself keeps (MAX_BACKING_PX). */
export function photoFactor(layout) {
  const k = PHOTO_FACTOR;
  return layout.w * TILE * k * (layout.h * TILE * k) <= MAX_BACKING_PX ? k : 1;
}

const pad = (n) => String(n).padStart(2, '0');

/** "2026.12.18" (local time). */
export function photoDate(d) {
  return `${d.getFullYear()}.${pad(d.getMonth() + 1)}.${pad(d.getDate())}`;
}

/** "办公室合影-2026-12-18.png" or "office-photo-2026-12-18.png". */
export function photoFileName(d, lang) {
  return `${lang === 'en' ? 'office-photo' : '办公室合影'}-${dayKey(d)}.png`;
}

// ── The date stamp ──────────────────────────────────────────────────────────────────────────
// Seven-segment digits as a film camera prints them, 5 × 9 pixels each:
//  aaa
// f   b
//  ggg
// e   c
//  ddd
const SEGMENTS = {
  a: [[1, 0], [2, 0], [3, 0]],
  b: [[4, 1], [4, 2], [4, 3]],
  c: [[4, 5], [4, 6], [4, 7]],
  d: [[1, 8], [2, 8], [3, 8]],
  e: [[0, 5], [0, 6], [0, 7]],
  f: [[0, 1], [0, 2], [0, 3]],
  g: [[1, 4], [2, 4], [3, 4]],
};
export const STAMP_DIGITS = ['abcdef', 'bc', 'abged', 'abgcd', 'fgbc', 'afgcd', 'afgedc', 'abc', 'abcdefg', 'abcdfg'];
const DIGIT_W = 5;
const DIGIT_H = 9;
const STAMP_GAP = 2; // between two characters
export const STAMP_INK = '#ffa133';
const STAMP_EDGE = 'rgba(46, 24, 8, 0.85)';
/** Art pixels per stamp pixel. */
export const STAMP_SCALE = 2;

/**
 * The date stamp (digits and dots; anything else is left out) with a dark edge all round, so that it reads on a light floor and a dark one
 * alike. One pixel per stamp pixel.
 */
export function paintStamp(text) {
  const chars = Array.from(String(text)).filter((c) => /[0-9.]/.test(c));
  const widthOf = (c) => (c === '.' ? 1 : DIGIT_W);
  const inner = chars.reduce((n, c, i) => n + widthOf(c) + (i ? STAMP_GAP : 0), 0);
  const b = new PixelBuffer(inner + 2, DIGIT_H + 2);
  let x = 1;
  for (const [i, c] of chars.entries()) {
    if (i) x += STAMP_GAP;
    if (c === '.') b.px(x, DIGIT_H, STAMP_INK);
    else for (const seg of STAMP_DIGITS[Number(c)]) for (const [dx, dy] of SEGMENTS[seg]) b.px(x + dx, 1 + dy, STAMP_INK);
    x += widthOf(c);
  }
  return b.outline(STAMP_EDGE);
}

/** Where the stamp goes (art px). */
export function stampPlace(layout, stamp) {
  const w = stamp.w * STAMP_SCALE;
  const h = stamp.h * STAMP_SCALE;
  return { x: layout.w * TILE - 12 - w, y: layout.h * TILE - 8 - h, w, h };
}

// ── The photo ───────────────────────────────────────────────────────────────────────────────

/**
 * Draw the photo on `canvas` (sized here); returns { w, h, factor }. `from`: the renderer showing the office now, for its colours and the
 * looks people wear (already read); `state`: what Renderer.draw takes, as the office was last drawn; `names`: a name plate by each person.
 * The photo's corridors are opaque, also where the office is drawn over a wallpaper.
 */
export function renderPhoto(canvas, { layout, from, state, date, factor = photoFactor(layout), names = false }) {
  const r = new Renderer(canvas);
  r.setTheme(from.theme);
  r.setLayout(layout);
  r.customLooks = from.customLooks;
  r.resize(layout, 1, factor);
  r.draw({ ...state, bubbles: new Map(), hoverId: null, selectedId: null, arrange: null, camera: true, names: Boolean(names) });
  const stamp = paintStamp(photoDate(date));
  const at = stampPlace(layout, stamp);
  const ctx = canvas.getContext('2d');
  ctx.setTransform(r.dpr, 0, 0, r.dpr, 0, 0);
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(bufferToCanvas(stamp), at.x, at.y, at.w, at.h);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  return { w: canvas.width, h: canvas.height, factor: r.dpr };
}

/** The photo as PNG bytes: the browser's own encoder where there is one, else shared/png.js. */
export async function photoPng(canvas) {
  if (typeof canvas.toBlob === 'function') {
    const blob = await new Promise((resolve) => {
      try {
        canvas.toBlob(resolve, 'image/png');
      } catch (_) {
        resolve(null);
      }
    });
    if (blob) return new Uint8Array(await blob.arrayBuffer());
  }
  const d = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height);
  return encodePng(canvas.width, canvas.height, d.data);
}
