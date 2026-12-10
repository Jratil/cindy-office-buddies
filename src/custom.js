// Custom looks (owner, 2026-12-10: "用户可能是想传自己的卡通人物进来"). The owner's own character,
// redrawn by an image AI from our template, becomes a buddy's little person. The picture is read,
// cut out, shrunk and checked on this computer, in this page; only the small office frames are kept,
// never the picture. Pure: works on plain RGBA images ({ width, height, data }) so it can be tested
// without a browser.

import { PixelBuffer, CHAR_W, CHAR_H, CHAR_FOOT_Y } from './sprites.js';

// ── The 28 pictures of a person ─────────────────────────────────────────────────────────────
// In template order: four rows (front; front on the sofa and asleep; from behind; facing left).
// dy is how far the code-drawn person moves for that pose (a hop while walking, lower when
// seated); seat marks poses whose height is set by the head rather than the feet.
export const SLOTS = [
  { pose: 'walk', facing: 'down', frame: 0, dy: 0 },
  { pose: 'walk', facing: 'down', frame: 1, dy: -1 },
  { pose: 'walk', facing: 'down', frame: 2, dy: 0 },
  { pose: 'walk', facing: 'down', frame: 3, dy: -1 },
  { pose: 'sitFront', facing: 'down', frame: 0, dy: 1, seat: true },
  { pose: 'sitFront', facing: 'down', frame: 1, dy: 1, seat: true },
  { pose: 'sitFront', facing: 'down', frame: 2, dy: 1, seat: true },
  { pose: 'sitFront', facing: 'down', frame: 3, dy: 1, seat: true },
  { pose: 'sitSofa', facing: 'down', frame: 0, dy: 2, seat: true },
  { pose: 'sitSofa', facing: 'down', frame: 2, dy: 2, seat: true, gesture: true },
  { pose: 'sitSofa', facing: 'down', frame: 3, dy: 2, seat: true, gesture: true },
  { pose: 'sitSofa', facing: 'down', frame: 0, dy: 2, seat: true, eyes: 'closed' },
  { pose: 'nap', facing: 'down', frame: 0, dy: 4, seat: true },
  { pose: 'walk', facing: 'up', frame: 0, dy: 0 },
  { pose: 'walk', facing: 'up', frame: 1, dy: -1 },
  { pose: 'walk', facing: 'up', frame: 3, dy: -1 },
  { pose: 'sitBack', facing: 'up', frame: 0, dy: 1, seat: true },
  { pose: 'sitBack', facing: 'up', frame: 1, dy: 1, seat: true },
  { pose: 'sitBack', facing: 'up', frame: 3, dy: 1, seat: true },
  { pose: 'reach', facing: 'up', frame: 0, dy: 0 },
  { pose: 'walk', facing: 'left', frame: 0, dy: 0 },
  { pose: 'walk', facing: 'left', frame: 1, dy: -1 },
  { pose: 'walk', facing: 'left', frame: 3, dy: -1 },
  { pose: 'sitSide', facing: 'left', frame: 0, dy: 0, seat: true },
  { pose: 'chat', facing: 'left', frame: 0, dy: 0 },
  { pose: 'chat', facing: 'left', frame: 2, dy: 0 },
  { pose: 'kneel', facing: 'left', frame: 0, dy: 3, seat: true },
  { pose: 'kneel', facing: 'left', frame: 2, dy: 3, seat: true },
];
export const SLOT_COUNT = SLOTS.length;
/** How many pictures each template row holds. */
export const ROW_SIZES = [8, 5, 7, 8];
/** The standing picture for each direction (also the first walking step). */
export const STAND = { down: 0, up: 13, left: 20 };
/** The three-view: front, back, facing left. */
export const THREE = [STAND.down, STAND.up, STAND.left];
export const KINDS = ['three', 'full'];

/** Which of the 28 pictures shows a pose (facing 'right' is the mirror of 'left', asked as 'left'). */
export function slotOf(pose, facing, frame) {
  const f = frame & 3;
  let s;
  switch (pose) {
    case 'walk': s = facing === 'down' ? f : facing === 'up' ? [13, 14, 13, 15][f] : [20, 21, 20, 22][f]; break;
    case 'sitFront': s = 4 + f; break;
    case 'sitBack': s = [16, 17, 16, 18][f]; break;
    case 'sitSide': s = 23; break;
    case 'sitSofa': s = 8; break;
    case 'sitSofaTalk': s = [8, 8, 9, 10][f]; break;
    case 'sitSofaDoze': s = 11; break;
    case 'nap': s = 12; break;
    case 'reach': s = [19, 19, 13, 13][f]; break;
    case 'chat': s = [24, 24, 25, 25][f]; break;
    case 'kneel': s = [26, 26, 27, 27][f]; break;
    default: s = STAND[facing] ?? STAND.down;
  }
  return SLOTS[s].facing === facing ? s : STAND[facing] ?? STAND.down;
}

// ── Frames: geometry helpers ────────────────────────────────────────────────────────────────

function blank() {
  return new PixelBuffer(CHAR_W, CHAR_H);
}

/** A copy moved by (dx, dy); what falls outside is dropped. */
export function shifted(buf, dx, dy) {
  const out = blank();
  for (let y = 0; y < CHAR_H; y++) {
    const sy = y - dy;
    if (sy < 0 || sy >= CHAR_H) continue;
    for (let x = 0; x < CHAR_W; x++) {
      const sx = x - dx;
      if (sx < 0 || sx >= CHAR_W) continue;
      const s = (sy * CHAR_W + sx) * 4;
      if (!buf.data[s + 3]) continue;
      const d = (y * CHAR_W + x) * 4;
      for (let k = 0; k < 4; k++) out.data[d + k] = buf.data[s + k];
    }
  }
  return out;
}

/** Where the legs start: a quarter of the way up from the feet. */
function hipRow(b) {
  return b.y + Math.round(b.h * 0.75);
}

/** Rows from the hips down cleared (a standing picture used for sitting: the legs go behind the desk). */
function withoutLegs(buf) {
  const b = buf.bounds();
  if (!b) return buf;
  const hip = hipRow(b);
  const out = copyOf(buf);
  for (let y = hip; y < CHAR_H; y++) for (let x = 0; x < CHAR_W; x++) out.data[(y * CHAR_W + x) * 4 + 3] = 0;
  return out;
}

/**
 * Sitting down facing us without a desk in front (on the sofa, asleep, kneeling): the thighs come
 * towards us and look shorter, so n rows just under the hips go and everything above drops by n,
 * the feet staying where they were — as the code-drawn people sit lower by the pose's drop.
 */
function folded(buf, n) {
  const b = buf.bounds();
  if (!b || n <= 0) return buf;
  const hip = hipRow(b);
  const out = new PixelBuffer(CHAR_W, CHAR_H);
  for (let y = 0; y < CHAR_H; y++) {
    const from = y >= hip + n ? y : y - n; // below the cut: as is; above it: from n rows higher
    if (from < 0 || (y < hip + n && from >= hip)) continue;
    for (let x = 0; x < CHAR_W; x++) {
      const s = (from * CHAR_W + x) * 4;
      if (!buf.data[s + 3]) continue;
      const d = (y * CHAR_W + x) * 4;
      for (let k = 0; k < 4; k++) out.data[d + k] = buf.data[s + k];
    }
  }
  return out;
}

/**
 * The picture for a slot: the uploaded one, or one made from the standing picture of that direction.
 * Walking steps hop; at a desk (front or back) the legs go behind it and the person sits a little
 * lower; on the sofa, asleep or kneeling the legs fold under by the pose's drop; on a stool (a
 * specialist beside a desk, the chess board), seen from the side, they fold by STOOL_FOLD rows: the
 * stool lifts whoever sits on it, so a standing picture would perch on it a head too tall with its
 * legs dangling. Null without a standing picture.
 */
export function frameFor(frames, slot) {
  if (frames[slot]) return frames[slot];
  const s = SLOTS[slot];
  const base = frames[STAND[s.facing]];
  if (!base) return null;
  if (!s.seat) return s.dy ? shifted(base, 0, s.dy) : base;
  if (s.pose === 'sitFront' || s.pose === 'sitBack') return shifted(withoutLegs(base), 0, s.dy);
  if (s.pose === 'sitSide') return folded(base, STOOL_FOLD);
  return s.dy ? folded(base, s.dy) : base;
}

/** How far a made-up stool pose folds the legs: the 4 px a stool lifts its sitter. */
export const STOOL_FOLD = 4;

/**
 * How far the head in a slot's picture sits below the standing head: the pose's drop, except for a
 * stool pose made from a standing picture, whose folded legs bring the head STOOL_FOLD rows down
 * (things worn on the head, such as the December hat, follow this).
 */
export function headDrop(frames, slot) {
  const s = SLOTS[slot];
  return !frames[slot] && s.pose === 'sitSide' ? STOOL_FOLD : s.dy;
}

/** Top row of the head and the head's middle column (from the top quarter of the figure). */
function headOf(buf) {
  const b = buf.bounds();
  if (!b) return null;
  const rows = Math.max(2, Math.round(b.h * 0.25));
  let sx = 0;
  let n = 0;
  for (let y = b.y; y < b.y + rows; y++) for (let x = b.x; x < b.x + b.w; x++) if (buf.alpha(x, y)) { sx += x; n++; }
  return { top: b.y, cx: n ? sx / n : b.x + b.w / 2, bottom: b.y + b.h - 1 };
}

// ── Reading a picture ───────────────────────────────────────────────────────────────────────

export const MAX_SIDE = 4096; // longer pictures are refused
const WORK_SIDE = 1600; // longer ones are first shrunk to about this (plenty for 24×36 frames)
// A standing figure's size, about as tall as the code-drawn people (whose hair starts around row 5):
// without an outline, rows 4–33 and up to 22 wide (the office adds the outline, as on its own
// people); with its own outline, rows 3–34 and up to 24 wide.
const FILL_H = 30;
const FILL_W = 22;
// Clean pixel art keeps its colours (up to KEEP_COLORS); a noisy picture is cut down to MAX_COLORS.
const KEEP_COLORS = 48;
const MAX_COLORS = 40;

const luma = (r, g, b) => 0.3 * r + 0.59 * g + 0.11 * b;
const chroma = (r, g, b) => Math.max(r, g, b) - Math.min(r, g, b);
const dist2 = (d, i, c) => {
  const dr = d[i] - c[0];
  const dg = d[i + 1] - c[1];
  const db = d[i + 2] - c[2];
  return dr * dr + dg * dg + db * db;
};

/** Nearest-sample shrink by a whole number (keeps hard pixel edges). */
function shrink(img, k) {
  const w = Math.floor(img.width / k);
  const h = Math.floor(img.height / k);
  const data = new Uint8ClampedArray(w * h * 4);
  const o = Math.floor(k / 2);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const s = ((y * k + o) * img.width + x * k + o) * 4;
    const d = (y * w + x) * 4;
    data[d] = img.data[s];
    data[d + 1] = img.data[s + 1];
    data[d + 2] = img.data[s + 2];
    data[d + 3] = img.data[s + 3];
  }
  return { width: w, height: h, data };
}

/**
 * Find the background: transparent, one solid colour (a chroma key such as magenta, or white/grey),
 * or the grey-and-white checkerboard some AIs paint instead of real transparency.
 * Returns { mode: 'alpha' | 'key' | 'flood', colors } or null.
 */
function findBackground(img) {
  const { width: w, height: h, data: d } = img;
  const band = [];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (x > 1 && x < w - 2 && y > 1 && y < h - 2) {
      x = w - 3; // jump to the right band
      continue;
    }
    band.push((y * w + x) * 4);
  }
  const clear = band.filter((i) => d[i + 3] < 32).length;
  if (clear >= band.length * 0.6) return { mode: 'alpha', colors: [] };
  const bins = new Map();
  for (const i of band) {
    if (d[i + 3] < 128) continue;
    const k = ((d[i] >> 4) << 8) | ((d[i + 1] >> 4) << 4) | (d[i + 2] >> 4);
    bins.set(k, (bins.get(k) || 0) + 1);
  }
  const top = [...bins.entries()].sort((a, b) => b[1] - a[1]);
  const opaque = band.length - clear;
  if (!top.length || !opaque) return null;
  const mean = (k) => {
    const c = [((k >> 8) & 15) * 16 + 8, ((k >> 4) & 15) * 16 + 8, (k & 15) * 16 + 8];
    let r = 0, g = 0, b = 0, n = 0;
    for (const i of band) if (d[i + 3] >= 128 && dist2(d, i, c) < 40 * 40) { r += d[i]; g += d[i + 1]; b += d[i + 2]; n++; }
    return n ? [r / n, g / n, b / n] : c;
  };
  const near = (c) => band.filter((i) => d[i + 3] >= 128 && dist2(d, i, c) < 40 * 40).length / opaque;
  const k1 = mean(top[0][0]);
  if (near(k1) >= 0.6) return { mode: chroma(...k1) >= 80 ? 'key' : 'flood', colors: [k1] };
  if (top.length > 1) {
    const k2 = mean(top[1][0]);
    const grey = (c) => chroma(...c) < 30 && luma(...c) > 150;
    const both = band.filter((i) => d[i + 3] >= 128 && (dist2(d, i, k1) < 40 * 40 || dist2(d, i, k2) < 40 * 40)).length / opaque;
    if (grey(k1) && grey(k2) && both >= 0.75) return { mode: 'flood', colors: [k1, k2] };
  }
  return null;
}

/** 1 where the picture shows the character, 0 for background. */
function figureMask(img, bg) {
  const { width: w, height: h, data: d } = img;
  const n = w * h;
  const mask = new Uint8Array(n);
  if (bg.mode === 'alpha') {
    for (let p = 0; p < n; p++) mask[p] = d[p * 4 + 3] >= 128 ? 1 : 0;
    return mask;
  }
  if (bg.mode === 'key') {
    // A chroma key is nowhere in the character, so it goes everywhere (also between arm and body).
    const t = 90 * 90;
    for (let p = 0; p < n; p++) mask[p] = d[p * 4 + 3] >= 128 && dist2(d, p * 4, bg.colors[0]) >= t ? 1 : 0;
    return mask;
  }
  // White or grey: only what is joined to the edge, so a white shirt or eyes stay.
  const t = 48 * 48;
  const isBg = (p) => d[p * 4 + 3] < 128 || bg.colors.some((c) => dist2(d, p * 4, c) < t);
  mask.fill(1);
  const stack = new Int32Array(n);
  let sp = 0;
  const push = (p) => {
    if (mask[p] && isBg(p)) {
      mask[p] = 0;
      stack[sp++] = p;
    }
  };
  for (let x = 0; x < w; x++) { push(x); push((h - 1) * w + x); }
  for (let y = 0; y < h; y++) { push(y * w); push(y * w + w - 1); }
  while (sp) {
    const p = stack[--sp];
    const x = p % w;
    if (x > 0) push(p - 1);
    if (x < w - 1) push(p + 1);
    if (p >= w) push(p - w);
    if (p < n - w) push(p + w);
  }
  return mask;
}

/** Connected parts of the mask (8-neighbourhood): area, box and middle. */
function parts(mask, w, h) {
  const label = new Int32Array(w * h);
  const out = [];
  const stack = new Int32Array(w * h);
  for (let p0 = 0; p0 < w * h; p0++) {
    if (!mask[p0] || label[p0]) continue;
    const id = out.length + 1;
    let sp = 0;
    stack[sp++] = p0;
    label[p0] = id;
    let area = 0, x0 = w, y0 = h, x1 = -1, y1 = -1;
    while (sp) {
      const p = stack[--sp];
      const x = p % w;
      const y = (p - x) / w;
      area++;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
      for (let dy = -1; dy <= 1; dy++) {
        const yy = y + dy;
        if (yy < 0 || yy >= h) continue;
        for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx;
          if (xx < 0 || xx >= w) continue;
          const q = yy * w + xx;
          if (mask[q] && !label[q]) {
            label[q] = id;
            stack[sp++] = q;
          }
        }
      }
    }
    out.push({ id, area, x0, y0, x1, y1 });
  }
  return { label, list: out };
}

/**
 * Parts stacked right above one another with only a sliver between are one figure (a head that only
 * an outline would join to its body), then big parts are figures and small ones join the figure
 * they sit on (a loose strand, a raised hand).
 */
function figures(found) {
  const up = found.map((_, i) => i);
  const root = (i) => (up[i] === i ? i : (up[i] = root(up[i])));
  // A whole figure's height: the tallest of the big parts. A missing one-pixel row is about 3 % of
  // it; rows of figures are further apart, and two figures stacked are far taller than one.
  const largest = Math.max(0, ...found.map((p) => p.area));
  const figH = Math.max(1, ...found.filter((p) => p.area >= largest * 0.25).map((p) => p.y1 - p.y0 + 1));
  for (let i = 0; i < found.length; i++) for (let j = i + 1; j < found.length; j++) {
    const a = found[i];
    const b = found[j];
    const overlap = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0) + 1;
    const narrow = Math.min(a.x1 - a.x0, b.x1 - b.x0) + 1;
    const gap = Math.max(a.y0, b.y0) - Math.min(a.y1, b.y1) - 1;
    const span = Math.max(a.y1, b.y1) - Math.min(a.y0, b.y0) + 1;
    if (overlap >= narrow * 0.5 && gap <= Math.max(2, figH * 0.04) && span <= figH * 1.3) up[root(j)] = root(i);
  }
  const groups = new Map();
  for (let i = 0; i < found.length; i++) {
    const p = found[i];
    const g = groups.get(root(i));
    if (!g) groups.set(root(i), { ids: [p.id], area: p.area, x0: p.x0, y0: p.y0, x1: p.x1, y1: p.y1 });
    else {
      g.ids.push(p.id);
      g.area += p.area;
      g.x0 = Math.min(g.x0, p.x0);
      g.y0 = Math.min(g.y0, p.y0);
      g.x1 = Math.max(g.x1, p.x1);
      g.y1 = Math.max(g.y1, p.y1);
    }
  }
  const all = [...groups.values()];
  const big = Math.max(0, ...all.map((p) => p.area));
  const majors = all.filter((p) => p.area >= big * 0.12);
  for (const p of all) {
    if (p.area >= big * 0.12 || p.area < 4) continue;
    const cx = (p.x0 + p.x1) / 2;
    const cy = (p.y0 + p.y1) / 2;
    const host = majors.find((m) => {
      const pad = (m.y1 - m.y0 + 1) * 0.08;
      return cx >= m.x0 - pad && cx <= m.x1 + pad && cy >= m.y0 - pad && cy <= m.y1 + pad;
    });
    if (!host) continue;
    host.ids.push(...p.ids);
    host.area += p.area;
    host.x0 = Math.min(host.x0, p.x0);
    host.y0 = Math.min(host.y0, p.y0);
    host.x1 = Math.max(host.x1, p.x1);
    host.y1 = Math.max(host.y1, p.y1);
  }
  return majors;
}

/** Figures in rows (top to bottom), each row left to right. */
function inRows(figs) {
  const sorted = [...figs].sort((a, b) => a.y0 - b.y0);
  const rows = [];
  for (const f of sorted) {
    const mid = (f.y0 + f.y1) / 2;
    const row = rows.find((r) => mid >= r.y0 && mid <= r.y1);
    if (row) {
      row.items.push(f);
      row.y0 = Math.min(row.y0, f.y0);
      row.y1 = Math.max(row.y1, f.y1);
    } else rows.push({ y0: f.y0, y1: f.y1, items: [f] });
  }
  rows.sort((a, b) => a.y0 - b.y0);
  for (const r of rows) r.items.sort((a, b) => a.x0 + a.x1 - (b.x0 + b.x1));
  return rows.map((r) => r.items);
}

/**
 * Whether the figure is drawn with its own dark outline (most pixel art is): most of its edge is
 * near-black. An image AI blends that line into the background, so the pixel just inside the edge
 * counts too. Dark hair or trousers alone don't make an outline.
 */
function hasOutline(img, label, fig) {
  const { width: w, height: h, data: d } = img;
  const ids = new Set(fig.ids);
  const inside = (x, y) => x >= 0 && y >= 0 && x < w && y < h && ids.has(label[y * w + x]);
  const black = (x, y) => {
    const i = (y * w + x) * 4;
    return luma(d[i], d[i + 1], d[i + 2]) < 60 && chroma(d[i], d[i + 1], d[i + 2]) < 60;
  };
  let edge = 0;
  let dark = 0;
  for (let y = fig.y0; y <= fig.y1; y++) for (let x = fig.x0; x <= fig.x1; x++) {
    if (!inside(x, y)) continue;
    const n = [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]];
    const outs = n.filter(([a, b]) => !inside(a, b));
    if (!outs.length) continue;
    edge++;
    if (black(x, y)) {
      dark++;
      continue;
    }
    // One step inward, away from the outside neighbour(s).
    if (outs.some(([a, b]) => inside(2 * x - a, 2 * y - b) && black(2 * x - a, 2 * y - b))) dark++;
  }
  return edge > 0 && dark / edge >= 0.6;
}

/**
 * Shrink one figure to tw × th art pixels. Each art pixel takes the colour most of its area shows
 * (not the average, which would blur an outline into the fill) and is kept when at least half of
 * it is figure.
 */
function sample(img, label, fig, tw, th) {
  const { width: w, data: d } = img;
  const ids = new Set(fig.ids);
  const bw = fig.x1 - fig.x0 + 1;
  const bh = fig.y1 - fig.y0 + 1;
  const out = new PixelBuffer(tw, th);
  const sx = bw / tw;
  const sy = bh / th;
  const n = Math.max(1, Math.min(8, Math.round(Math.max(sx, sy))));
  for (let ty = 0; ty < th; ty++) for (let tx = 0; tx < tw; tx++) {
    const votes = new Map();
    let hit = 0;
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const x = Math.min(fig.x1, Math.floor(fig.x0 + (tx + (i + 0.5) / n) * sx));
      const y = Math.min(fig.y1, Math.floor(fig.y0 + (ty + (j + 0.5) / n) * sy));
      const p = y * w + x;
      if (!ids.has(label[p])) continue;
      hit++;
      const q = p * 4;
      const k = ((d[q] >> 4) << 8) | ((d[q + 1] >> 4) << 4) | (d[q + 2] >> 4);
      const v = votes.get(k) || { n: 0, r: 0, g: 0, b: 0 };
      v.n++;
      v.r += d[q];
      v.g += d[q + 1];
      v.b += d[q + 2];
      votes.set(k, v);
    }
    if (hit * 2 < n * n) continue;
    let best = null;
    for (const v of votes.values()) if (!best || v.n > best.n) best = v;
    const o = (ty * tw + tx) * 4;
    out.data[o] = Math.round(best.r / best.n);
    out.data[o + 1] = Math.round(best.g / best.n);
    out.data[o + 2] = Math.round(best.b / best.n);
    out.data[o + 3] = 255;
  }
  return out;
}

/** A copy of any size of buffer. */
function copyOf(buf) {
  const out = new PixelBuffer(buf.w, buf.h);
  out.data.set(buf.data);
  return out;
}

/**
 * Keep the picture's own outline whole. Shrinking leaves a fill colour on the edge here and there,
 * which reads as a gap in the line; those edge pixels take the outline's colour. (The outline is
 * kept rather than replaced by the office's: narrow gaps such as between the legs are all outline,
 * and dark hair would go with it.)
 */
function closeOutline(buf) {
  const d = buf.data;
  const dark = (i) => luma(d[i], d[i + 1], d[i + 2]) < 90 && chroma(d[i], d[i + 1], d[i + 2]) < 80;
  const edge = [];
  const votes = new Map();
  for (let y = 0; y < buf.h; y++) for (let x = 0; x < buf.w; x++) {
    if (!buf.alpha(x, y)) continue;
    if (buf.alpha(x - 1, y) && buf.alpha(x + 1, y) && buf.alpha(x, y - 1) && buf.alpha(x, y + 1)) continue;
    const i = (y * buf.w + x) * 4;
    edge.push(i);
    if (dark(i)) {
      const c = (d[i] << 16) | (d[i + 1] << 8) | d[i + 2];
      votes.set(c, (votes.get(c) || 0) + 1);
    }
  }
  let ink = -1;
  let most = 0;
  for (const [c, n] of votes) if (n > most) { most = n; ink = c; }
  if (ink < 0) return buf;
  for (const i of edge) {
    if (dark(i)) continue;
    d[i] = ink >> 16;
    d[i + 1] = (ink >> 8) & 255;
    d[i + 2] = ink & 255;
  }
  return buf;
}

/** Into a 24×36 frame with its top-left at (x, y); returns whether anything fell outside. */
function place(fig, x, y) {
  const out = blank();
  let clipped = false;
  for (let j = 0; j < fig.h; j++) for (let i = 0; i < fig.w; i++) {
    const s = (j * fig.w + i) * 4;
    if (!fig.data[s + 3]) continue;
    const X = x + i;
    const Y = y + j;
    if (X < 0 || Y < 0 || X >= CHAR_W || Y >= CHAR_H) {
      clipped = true;
      continue;
    }
    const o = (Y * CHAR_W + X) * 4;
    for (let k = 0; k < 4; k++) out.data[o + k] = fig.data[s + k];
  }
  return { buf: out, clipped };
}

/**
 * Fewer colours, so the frames stay crisp pixel art and small to keep. Clean pixel art (up to
 * KEEP_COLORS colours) is left alone. Otherwise shades an image AI scatters around one colour (a few
 * steps apart) become that colour, and if many colours are still left, they are
 * grouped (k-means, seeded from the most used colour and then whichever colour is furthest from the
 * chosen ones, weighed by use), which keeps a small but distinct patch such as blue jeans next to a
 * green backpack, a tongue or the glint in an eye.
 */
function reduceColors(frames, max = MAX_COLORS) {
  const counts = new Map();
  for (const f of frames) {
    if (!f) continue;
    for (let i = 0; i < f.data.length; i += 4) {
      if (!f.data[i + 3]) continue;
      const c = (f.data[i] << 16) | (f.data[i + 1] << 8) | f.data[i + 2];
      counts.set(c, (counts.get(c) || 0) + 1);
    }
  }
  const before = counts.size;
  if (before <= KEEP_COLORS) return { palette: [...counts.keys()].map((c) => [c >> 16, (c >> 8) & 255, c & 255]), before };
  const rgb = (c) => [c >> 16, (c >> 8) & 255, c & 255];
  const d2 = (a, b) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;
  // Snap near-identical shades to the most used one.
  const reps = [];
  const map = new Map();
  for (const [c, n] of [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0])) {
    const col = rgb(c);
    const rep = reps.find((r) => d2(r.col, col) <= 25);
    if (rep) {
      rep.n += n;
      map.set(c, rep);
    } else {
      const r = { col, n };
      reps.push(r);
      map.set(c, r);
    }
  }
  let palette = reps.map((r) => r.col);
  if (reps.length > KEEP_COLORS) {
    // Seeds: the most used, then the furthest (by distance² × use) from those chosen so far.
    const centres = [reps[0].col.slice()];
    const near = reps.map((r) => d2(r.col, centres[0]));
    while (centres.length < max) {
      let best = -1;
      let score = 0;
      reps.forEach((r, i) => {
        const v = near[i] * r.n;
        if (v > score) { score = v; best = i; }
      });
      if (best < 0) break;
      centres.push(reps[best].col.slice());
      reps.forEach((r, i) => { near[i] = Math.min(near[i], d2(r.col, centres[centres.length - 1])); });
    }
    for (let round = 0; round < 6; round++) {
      const sum = centres.map(() => [0, 0, 0, 0]);
      for (const r of reps) {
        let k = 0;
        let bd = Infinity;
        centres.forEach((c, i) => { const v = d2(c, r.col); if (v < bd) { bd = v; k = i; } });
        r.k = k;
        sum[k][0] += r.col[0] * r.n;
        sum[k][1] += r.col[1] * r.n;
        sum[k][2] += r.col[2] * r.n;
        sum[k][3] += r.n;
      }
      sum.forEach((t, i) => { if (t[3]) centres[i] = [Math.round(t[0] / t[3]), Math.round(t[1] / t[3]), Math.round(t[2] / t[3])]; });
    }
    for (const r of reps) {
      let k = 0;
      let bd = Infinity;
      centres.forEach((c, i) => { const v = d2(c, r.col); if (v < bd) { bd = v; k = i; } });
      r.col = centres[k];
    }
    palette = centres;
  }
  for (const f of frames) {
    if (!f) continue;
    for (let i = 0; i < f.data.length; i += 4) {
      if (!f.data[i + 3]) continue;
      const col = map.get((f.data[i] << 16) | (f.data[i + 1] << 8) | f.data[i + 2]).col;
      f.data[i] = col[0];
      f.data[i + 1] = col[1];
      f.data[i + 2] = col[2];
    }
  }
  return { palette, before };
}

/**
 * The size of the picture's square pixels when it is clean pixel art (nearly every run of one colour,
 * across and down, is a multiple of it), else 1.
 */
function pixelSize(img, label, figs) {
  const { width: w, data: d } = img;
  const runs = new Map(); // run length → pixels in runs of that length
  let total = 0;
  const add = (n) => {
    runs.set(n, (runs.get(n) || 0) + n);
    total += n;
  };
  const colour = (p, ids) => (ids.has(label[p]) ? (d[p * 4] << 16) | (d[p * 4 + 1] << 8) | d[p * 4 + 2] : -1);
  for (const f of figs) {
    const ids = new Set(f.ids);
    for (let y = f.y0; y <= f.y1; y++) {
      let prev = -2;
      let n = 0;
      for (let x = f.x0; x <= f.x1; x++) {
        const c = colour(y * w + x, ids);
        if (c === prev) n++;
        else {
          if (prev >= 0) add(n);
          prev = c;
          n = 1;
        }
      }
      if (prev >= 0) add(n);
    }
    for (let x = f.x0; x <= f.x1; x++) {
      let prev = -2;
      let n = 0;
      for (let y = f.y0; y <= f.y1; y++) {
        const c = colour(y * w + x, ids);
        if (c === prev) n++;
        else {
          if (prev >= 0) add(n);
          prev = c;
          n = 1;
        }
      }
      if (prev >= 0) add(n);
    }
  }
  for (let k = 32; k >= 2; k--) {
    let ok = 0;
    for (const [n, px] of runs) if (n % k === 0) ok += px;
    if (total && ok >= total * 0.97) return k;
  }
  return 1;
}

/**
 * Turn a picture into office frames. kind 'three': three standing figures in a row (front, back,
 * facing left). kind 'full': the 28 pictures in the template's four rows (8, 5, 7 and 8). kind
 * 'auto': whichever the picture is (20 or more figures: the full set); the result's kind says which.
 * Returns { ok, kind, outlined, frames (28, null where not given), errors, warnings }: errors stop
 * saving, warnings are worth a look in the preview. Each error/warning is { code, ...details }.
 * outlined: the picture has its own dark outline, kept in the frames (the office then adds none);
 * otherwise the frames are fill only and the office outlines them like its own people.
 */
export function convertPicture(img, kind) {
  const errors = [];
  const warnings = [];
  const frames = new Array(SLOT_COUNT).fill(null);
  let outlined = false;
  const done = () => ({ ok: errors.length === 0, kind, outlined, frames: errors.length ? new Array(SLOT_COUNT).fill(null) : frames, errors, warnings });
  if (!KINDS.includes(kind) && kind !== 'auto') {
    errors.push({ code: 'kind' });
    return done();
  }
  if (!img || !img.width || !img.height || !img.data || img.data.length < img.width * img.height * 4) {
    errors.push({ code: 'unreadable' });
    return done();
  }
  if (img.width > MAX_SIDE || img.height > MAX_SIDE) {
    errors.push({ code: 'tooBig', width: img.width, height: img.height, max: MAX_SIDE });
    return done();
  }
  const longest = Math.max(img.width, img.height);
  const work = longest > WORK_SIDE ? shrink(img, Math.ceil(longest / WORK_SIDE)) : img;
  const bg = findBackground(work);
  if (!bg) {
    errors.push({ code: 'background' });
    return done();
  }
  const mask = figureMask(work, bg);
  const { label, list } = parts(mask, work.width, work.height);
  const figs = figures(list);
  // 'auto': the picture says which it is (the user need not match the switch to what they upload).
  if (kind === 'auto') kind = figs.length >= 20 ? 'full' : 'three';
  const minH = 16;
  let chosen; // figure per slot
  if (kind === 'three') {
    if (figs.length < 3) {
      errors.push({ code: 'count', want: 3, found: figs.length });
      return done();
    }
    let use = figs;
    if (figs.length > 3) {
      use = [...figs].sort((a, b) => b.area - a.area).slice(0, 3);
      warnings.push({ code: 'extra', ignored: figs.length - 3 });
    }
    use = [...use].sort((a, b) => a.x0 + a.x1 - (b.x0 + b.x1));
    chosen = new Map(THREE.map((s, i) => [s, use[i]]));
  } else {
    const rows = inRows(figs);
    const counts = rows.map((r) => r.length);
    if (rows.length !== ROW_SIZES.length || counts.some((n, i) => n !== ROW_SIZES[i])) {
      errors.push({ code: 'rows', want: ROW_SIZES, found: counts });
      return done();
    }
    chosen = new Map();
    let s = 0;
    for (const r of rows) for (const f of r) chosen.set(s++, f);
  }
  for (const f of chosen.values()) {
    if (f.y1 - f.y0 + 1 < minH) {
      errors.push({ code: 'tiny' });
      return done();
    }
  }
  const touching = [...chosen.values()].some((f) => f.x0 === 0 || f.y0 === 0 || f.x1 === work.width - 1 || f.y1 === work.height - 1);
  if (touching) warnings.push({ code: 'edge' });
  outlined = hasOutline(work, label, chosen.get(STAND.down));
  const targetH = outlined ? FILL_H + 2 : FILL_H;
  const targetW = outlined ? FILL_W + 2 : FILL_W;
  const maxH = outlined ? CHAR_H - 1 : CHAR_H - 3;
  const floor = outlined ? CHAR_FOOT_Y + 1 : CHAR_FOOT_Y; // bottom row of a standing figure
  // How big an art pixel is. Clean pixel art drawn at a whole-number size is read pixel for pixel
  // when it fits the frame; anything else is scaled so the standing figures are as tall as the
  // office's people. One scale for the whole set keeps the poses' sizes; when the three standing
  // views clearly differ in height (an AI slip), a three-view scales each to the same height.
  const standH = THREE.map((s) => chosen.get(s).y1 - chosen.get(s).y0 + 1);
  const uneven = Math.max(...standH) > Math.min(...standH) * 1.15;
  if (uneven) warnings.push({ code: 'heights' });
  const k = pixelSize(work, label, [...chosen.values()]);
  const fits = (scale) => [...chosen.values()].every((f) => (f.x1 - f.x0 + 1) / scale <= targetW && (f.y1 - f.y0 + 1) / scale <= maxH);
  const native = k > 1 || standH.every((h) => h <= maxH) ? k : 0;
  const sheetScale = native && !uneven && fits(native) ? native : [...standH].sort((a, b) => a - b)[1] / targetH;
  const shrunk = [];
  const sampled = new Map();
  for (const [s, f] of chosen) {
    const bw = f.x1 - f.x0 + 1;
    const bh = f.y1 - f.y0 + 1;
    let scale = kind === 'three' && uneven ? bh / targetH : sheetScale;
    if (bw / scale > targetW || bh / scale > maxH) {
      scale = Math.max(bw / targetW, bh / maxH);
      if (kind === 'full') shrunk.push(s);
    }
    const tw = Math.max(1, Math.round(bw / scale));
    const th = Math.max(1, Math.round(bh / scale));
    let buf = sample(work, label, f, tw, th);
    if (outlined) buf = closeOutline(buf);
    sampled.set(s, buf);
  }
  if (shrunk.length) warnings.push({ code: 'shrunk', slots: shrunk });
  const { before } = reduceColors([...sampled.values()]);
  // AI pixel art carries a hundred or so shades of noise per figure; an ordinary drawing or photo
  // has far more.
  if (before > 400 * chosen.size) warnings.push({ code: 'notPixel', colors: before });
  // Standing and walking figures stand on the floor line; seated ones keep their head where the
  // standing figure's head is, moved by the pose's own drop. Every figure of a direction keeps its
  // head over the same column as the standing one.
  const ref = {};
  const clipped = [];
  for (const facing of ['down', 'up', 'left']) {
    const s = STAND[facing];
    const b = sampled.get(s);
    const bb = b.bounds();
    const x = Math.round(CHAR_W / 2 - (bb.x + bb.w / 2));
    const y = floor - (bb.y + bb.h - 1);
    const { buf, clipped: c } = place(b, x, y);
    frames[s] = buf;
    if (c) clipped.push(s);
    ref[facing] = headOf(buf);
  }
  for (const [s, b] of sampled) {
    if (THREE.includes(s)) continue;
    const slot = SLOTS[s];
    const r = ref[slot.facing];
    const head = headOf(b);
    if (!head || !r) continue;
    const x = Math.round(r.cx - head.cx);
    const y = slot.seat ? r.top + slot.dy - head.top : floor + slot.dy - head.bottom;
    const { buf, clipped: c } = place(b, x, y);
    frames[s] = buf;
    if (c && (x < 0 || y < 0 || x + b.w > CHAR_W || y + b.h > CHAR_H + (slot.seat ? 2 : 0))) clipped.push(s);
  }
  if (clipped.length) warnings.push({ code: 'clipped', slots: clipped });
  return done();
}

// ── Template ────────────────────────────────────────────────────────────────────────────────

export const KEY_COLOR = '#ff00ff';
/** Space around and between the template's figures, in art pixels. */
export const TEMPLATE_GAP = 6;

/** Which slots a template shows, row by row: the three views, or the 28 poses in their four rows. */
function templateRows(kind) {
  if (kind === 'three') return [THREE];
  const rows = [];
  let s = 0;
  for (const n of ROW_SIZES) {
    rows.push(Array.from({ length: n }, (_, i) => s + i));
    s += n;
  }
  return rows;
}

/** A template from a picture per slot (24×36, outlined), on magenta with room between figures. */
function drawTemplate(kind, pictureOf) {
  const rows = templateRows(kind);
  const G = TEMPLATE_GAP;
  const cols = Math.max(...rows.map((r) => r.length));
  const out = new PixelBuffer(G + cols * (CHAR_W + G), G + rows.length * (CHAR_H + G));
  out.rect(0, 0, out.w, out.h, KEY_COLOR);
  rows.forEach((row, ry) => row.forEach((s, cx) => {
    const buf = pictureOf(s);
    if (!buf) return;
    for (let y = 0; y < CHAR_H; y++) for (let x = 0; x < CHAR_W; x++) {
      const i = (y * CHAR_W + x) * 4;
      if (buf.data[i + 3] < 128) continue;
      const o = ((G + ry * (CHAR_H + G) + y) * out.w + G + cx * (CHAR_W + G) + x) * 4;
      out.data[o] = buf.data[i];
      out.data[o + 1] = buf.data[i + 1];
      out.data[o + 2] = buf.data[i + 2];
      out.data[o + 3] = 255;
    }
  }));
  return out;
}

/**
 * A template drawn with the office's own code-drawn person in the 3 or 28 poses, one art pixel each
 * (the page shows it larger). paint(look, pose, facing, frame, opts) is sprites.paintCharacter
 * (passed in, so this file stays free of the drawing code).
 */
export function templateSheet(paint, look, kind, outlineColor) {
  return drawTemplate(kind, (s) => {
    const slot = SLOTS[s];
    return paint(look, slot.pose, slot.facing, slot.frame, { gesture: slot.gesture, eyes: slot.eyes }).outline(outlineColor);
  });
}

/**
 * The template the image AI copies, drawn from a look's own pictures (owner, 2026-12-10: the template
 * shows 雨衣女孩, lookpresets.js): frames as a saved look has them; poses it lacks are made as in the
 * office (frameFor); outlined unless the pictures carry their own outline.
 */
export function templateFromFrames(frames, outlined, kind, outlineColor) {
  return drawTemplate(kind, (s) => {
    const f = frameFor(frames, s);
    if (!f) return null;
    const b = new PixelBuffer(CHAR_W, CHAR_H);
    b.data.set(f.data);
    return outlined ? b : b.outline(outlineColor);
  });
}
