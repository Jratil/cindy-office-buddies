// Canvas renderer: cached static background (floors, walls, carpets), depth-sorted
// furniture and characters, animated screens / lamps, status icons, speech bubbles and labels.
// Pixel art is drawn at an integer device-pixel factor; labels are drawn at CSS resolution, and what
// is written in the office itself (the summary whiteboard, the Spring Festival couplets) at its scale.

import { hashStr, makeRng, truncateText } from './util.js';
import { lookFor, mixHex, greyHex } from './palette.js';
import { paintCharacter, paintStatusIcon, paintPhaseIcon, paintStuckIcon, paintFoldBadge, paintLeisureIcon, paintCat, paintCatBowl, paintTeaBag, paintSantaHat, paintPartyHat, PARTY_HAT_COUNT, paintNewYearScarf, paintPaper, paintBox, paintCake, BIRTHDAY_HAT, greyPixels, SpriteCache, PixelBuffer, greyLook, CHAR_W, CHAR_H, CHAR_FOOT_Y, bufferToCanvas } from './sprites.js';
import { paintReindeer, paintSleigh, paintSantaSack, reindeerHitch, sleighHitch, sleighHand, sleighHead, harnessColour, REINDEER_W, REINDEER_H, REINDEER_CENTER_X, REINDEER_FOOT_Y, SLEIGH_W, SLEIGH_H, SLEIGH_CENTER_X, SLEIGH_FOOT_Y, SANTA_SACK_H, SANTA_SACK_NECK_Y } from './santa.js';
import { SLOTS, SLOT_COUNT, STAND, slotOf, frameFor, headDrop } from './custom.js';
import { paintFurniture, paintWreath, paintHeldGuitar, paintLantern, paintFuSign, paintCouplet, paintPaperCut, FLAT_TYPES, BENCH_DROP } from './furniture.js';
import { waitedLong, looksStuck, MOMENT_MS, DROP_MS } from './cues.js';
import { TILE, TICK_MS, CAT_HOP_MS, MOVER_GAP, PUT_DOWN_MS } from './behavior.js';
import { dropTarget, tierOfKey } from './arrange.js';
import { foldStatus } from './helpers.js';
import { BOARD_ID } from './summary.js';
import { fireworksAt, fireworksStill, paintDigits, FW_RISE, FW_BLOOM } from './newyear.js';
import { DESK_CELL_W, LOUNGE_WALL, OUTER_WALL, WALL_FACE } from './layout.js';
import { skyAt, glassOf, overcast, moonPhase } from './sky.js';
import { lightningAt } from './weather.js';
import { ME_LOOK } from './model.js';
import { OWNER_LOOK } from './myoffice.js';
import { DESK_TIERS } from './history.js';

const SIT_UP_DY = -10; // seated (back view) characters sit up into the desk row; heads stay clear of the monitor stand
const SIT_DOWN_DY = -6; // companions seated behind their desk
const FOOT = 10; // feet sit this far below the tile centre
const FONT_FAMILY = '-apple-system, BlinkMacSystemFont, "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif';
const LABEL_FONT = `500 11px ${FONT_FAMILY}`;
const PLAQUE_FONT = `500 11px ${FONT_FAMILY}`;
const TAG_FONT = `500 11px ${FONT_FAMILY}`;
const BUBBLE_FONT = `12px ${FONT_FAMILY}`;
// Open plan: names, tags and speech bubbles a pixel smaller, their chips a little lower.
const LABEL_FONT_SM = `500 10px ${FONT_FAMILY}`;
const TAG_FONT_SM = `500 10px ${FONT_FAMILY}`;
const BUBBLE_FONT_SM = `11px ${FONT_FAMILY}`;
const BUBBLE_MAX_W = 200;
// Written in the office itself, at its scale (sizes in art px): the summary whiteboard, and at the
// Spring Festival the couplets and the fu sign, in a serif like brush writing where there is one.
// The board's writing is small: the details are a click away.
const BOARD_TITLE_FONT = `700 8px ${FONT_FAMILY}`;
const BOARD_FONT = `500 7px ${FONT_FAMILY}`;
const BOARD_VALUE_FONT = `600 7px ${FONT_FAMILY}`;
const BOARD_COUNT_FONT = `700 12px ${FONT_FAMILY}`; // New Year's Eve: the countdown, big on the board
const CJK_SERIF = '"Kaiti SC", "STKaiti", "KaiTi", "Songti SC", "STSong", "SimSun", serif';
const COUPLET_FONT = `700 8px ${CJK_SERIF}`;
// The seasons outside the north windows (weather.js): petals and leaves, and the least of the moon
// that is drawn (at the new moon, and a day either side of it, there is none to see).
const PETAL_COLOURS = ['#f7a8c4', '#f48fb1', '#fbc4d6', '#f29ab9'];
const LEAF_COLOURS = ['#e0823a', '#c9513a', '#e8b33f', '#a7683a', '#d8692f'];
const MOON_SEEN = 0.02;
const FU_FONT = `700 12px ${CJK_SERIF}`;
const FU_FONT_SM = `700 7px ${CJK_SERIF}`;
const FESTIVE_EDGE = '#f2c14e'; // the gold on red of the couplets and the fu sign
// The owner at their desk in their own office (layout.js placeMe): drawn like a buddy at work, but
// not one of the people (no card, no status of their own); they wear the look set with "Set as me"
// (ME_LOOK), else the office's plain little person (myoffice.js OWNER_LOOK).
const OWNER = Object.freeze({ id: 'me', kind: 'me', lookKey: ME_LOOK, seed: 1, status: 'running', open: null });
// The two movers who carry a new project's desk in (newcomers.js, behavior.js movers): not people of
// the office, never counted, pointed at or dressed up; blue work clothes, yellow caps and collars.
const MOVERS = [1, 2].map((seed) => Object.freeze({ id: `mover:${seed}`, kind: 'mover', seed, status: 'running', open: null }));
const MOVER_LOOKS = ['#f1c7a5', '#c98e62'].map((skin) => Object.freeze({ skin, hair: '#2b2220', style: 'cap', clothes: '#3f6ea8', trim: '#f2c14e', pants: '#2f3e57', accessory: 'none', badge: true, gender: 'm', clip: null }));
// What of a project is carried in (and not drawn until it is in its place): its desks and chairs.
const CARRIED_TYPES = new Set(['desk', 'sharedDesk', 'sharedPlace', 'chair']);

/** Backing-store budget (device pixels) for the office canvas. */
export const MAX_BACKING_PX = 16e6;

// ── The group photo: everyone looking at the camera, their names if asked ──────────────────────
// Only the photo is drawn this way (state.camera, photo.js); the office on screen stays as it is.

/** The seated poses with the back to the camera (at a desk facing its monitor). */
const SEATED_BACK = new Set(['sitBack', 'sitBackStretch', 'sitBackScratch']);
/**
 * Turned round on a chair for the photo: the rooms' chairs sit lower than the open plan's office
 * chairs (furniture.js chairEmpty and officeChair), so whoever turns round there comes down a little.
 */
const TURNED_DY = { open: 0, rooms: 4 };

/**
 * How someone poses for the group photo: facing the camera. Whoever faces it already stays as they
 * are (at a desk facing the room, on a sofa, asleep, waving, clapping); seated with the back to it
 * at a desk, or sideways on a stool, they turn round on their seat (seated facing out, hands on the
 * knees: the sofa pose); anyone else (walking, reaching for something, chatting, kneeling by the
 * cat, standing in the line) stops and stands facing it. `p`: { pose, facing, frame } as the office
 * draws them; returns the photo's, `turned` when they turned round on a seat.
 */
export function cameraPose(p) {
  if (p.facing === 'down' && p.pose !== 'walk') return { pose: p.pose, facing: 'down', frame: p.frame, turned: false };
  if (SEATED_BACK.has(p.pose) || p.pose === 'sitSide') return { pose: 'sitSofa', facing: 'down', frame: 0, turned: true };
  return { pose: 'stand', facing: 'down', frame: 0, turned: false };
}

const PLATE_FONT = `500 9px ${FONT_FAMILY}`;
export const PLATE_H = 13;
const PLATE_PAD = 5; // either side of the name
const PLATE_GAP = 2; // kept clear around a plate (from another, a face, a marker, a label)
/** A task's or conversation's title on its plate: cut to about this many (wide) characters. */
export const PLATE_CHARS = 6;

/**
 * Where each name plate of the group photo goes (pure). `people`: [{ id, w (the plate's width), cx
 * (their middle), feet (the y under their feet), top (the y over their head), left, right (their
 * sides), chest (a y beside their chest), face: { x, y, w, h } }], most important first; `blocked`:
 * rects nothing may cover (markers, area names, plaques, tags…); W × H: the photo. Tried for each, in
 * order: under the feet; over the head (right over it reads as theirs better than a plate nudged
 * under a neighbour); under the feet nudged left or right; beside the chest, right then left; then
 * the next rows, under, over and two under, straight and nudged. A spot is free when it is inside the photo, clear by
 * PLATE_GAP of every plate placed so far, of everyone else's face and of everything blocked; the
 * person's own face it only must not cover (every spot is beside it by its place). Returns
 * [{ id, x, y, w, h }] for those placed; someone with no free spot gets no plate rather than one over
 * a face or a plate.
 */
export function placePlates(people, blocked, W, H) {
  const h = PLATE_H;
  const taken = blocked.slice();
  const near = (r, q, gap) => r.x < q.x + q.w + gap && q.x < r.x + r.w + gap && r.y < q.y + q.h + gap && q.y < r.y + r.h + gap;
  const out = [];
  for (const p of people) {
    const w = p.w;
    const x = Math.round(p.cx - w / 2);
    const under = Math.round(p.feet + 1);
    const over = Math.round(p.top - h - 1);
    const spots = [
      { x, y: under },
      { x, y: over },
      { x: Math.round(p.cx - w + 8), y: under },
      { x: Math.round(p.cx - 8), y: under },
      { x: Math.round(p.right + 1), y: Math.round(p.chest - h / 2) },
      { x: Math.round(p.left - w - 1), y: Math.round(p.chest - h / 2) },
    ];
    // Still nowhere (a helper squeezed between desks): the rows under and over them, near first.
    for (const y of [under + h + 3, over - h - 3, under + 2 * (h + 3)]) for (const dx of [0, -w / 2, w / 2, -w + 8, w - 8]) spots.push({ x: Math.round(x + dx), y });
    const others = people.filter((q) => q !== p).map((q) => q.face);
    const free = (r) =>
      r.x >= 1 && r.y >= 1 && r.x + r.w <= W - 1 && r.y + r.h <= H - 1 &&
      !near(r, p.face, 0) && !others.some((q) => near(r, q, PLATE_GAP)) && !taken.some((q) => near(r, q, PLATE_GAP));
    const r = spots.map((q) => ({ ...q, w, h })).find(free);
    if (!r) continue;
    taken.push(r);
    out.push({ id: p.id, ...r });
  }
  return out;
}

/**
 * Crisp scales for a device pixel ratio: every art pixel covers a whole number of device
 * pixels (k = 1, 2, 3, …), i.e. scale = k / dpr CSS px per art px, with tiles 8–56 CSS px.
 */
export function crispScales(dpr = 1) {
  const out = [];
  for (let k = 8; k >= 1; k--) {
    const s = k / dpr;
    const tile = 24 * s;
    if (tile >= 8 && tile <= 56) out.push(s);
  }
  return out;
}

/**
 * The tile scale for a device pixel ratio. It never depends on the window: a wider window gets
 * more tiles across (more rooms side by side), never bigger pixels. Every art pixel covers a
 * whole number of device pixels, with tiles as close to 24 CSS px as that allows (24 at 1× and
 * 2×; 19.2 at 1.25×; at 1.5× 16 and 32 are equally close and the smaller is taken, so even a
 * 256 px pane fits the narrowest plan).
 */
export function baseScale(dpr = 1) {
  let best = null;
  for (const s of crispScales(dpr)) {
    const d = Math.abs(24 * s - 24);
    if (!best || d < best.d - 1e-9 || (Math.abs(d - best.d) < 1e-9 && s < best.s)) best = { s, d };
  }
  return best ? best.s : 1;
}

/**
 * Scale and width in tiles for a container. The narrowest plan is 16 tiles; a pane narrower
 * than that keeps the same tiles and scrolls sideways rather than shrinking the pixels. The width
 * is an even number of tiles (the plan is centred on the page): desks are 2 tiles wide, and an
 * even building lets every desk and every block sit exactly in the middle (layout.js).
 */
export function pickScale(cw, dpr = 1) {
  const scale = baseScale(dpr);
  const tiles = Math.max(16, Math.floor(cw / (24 * scale) + 1e-9));
  return { scale, widthTiles: tiles - (tiles % 2) };
}

function makeCanvas(w, h) {
  const c = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(w, h) : document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

// ── Pixel-exact shape helpers (integer coordinates, no anti-aliasing) ───────────────────────
const CORNER_INSETS = { 1: [1], 2: [1, 0], 3: [2, 1, 0], 4: [3, 1, 1, 0], 5: [3, 2, 1, 1, 0] };

/** Filled rectangle with stepped (pixel) rounded corners. */
export function pxRoundRect(g, x, y, w, h, r, fill) {
  const ins = CORNER_INSETS[Math.min(5, Math.max(0, r | 0))] || [];
  g.fillStyle = fill;
  for (let i = 0; i < h; i++) {
    const k = i < ins.length ? ins[i] : h - 1 - i < ins.length ? ins[h - 1 - i] : 0;
    g.fillRect(x + k, y + i, w - 2 * k, 1);
  }
}

/** Filled pixel circle (scanlines). */
export function pxCircle(g, cx, cy, r, fill) {
  g.fillStyle = fill;
  for (let dy = -r; dy <= r; dy++) {
    const dx = Math.floor(Math.sqrt(r * r - dy * dy) + 0.35);
    g.fillRect(cx - dx, cy + dy, dx * 2 + 1, 1);
  }
}

/** Whether (dx, dy) lies inside a pixel circle of radius r (matches pxCircle). */
function inCircle(dx, dy, r) {
  if (Math.abs(dy) > r) return false;
  return Math.abs(dx) <= Math.floor(Math.sqrt(r * r - dy * dy) + 0.35);
}

/** Small pixel ellipse (shadows, selection rings). */
/** Pixel ellipse outline (1 px), for a ring at someone's feet. */
export function pxRing(g, cx, cy, rx, ry, fill) {
  g.fillStyle = fill;
  const inside = (x, y) => (x * x) / (rx * rx) + (y * y) / (ry * ry) <= 1;
  for (let y = -ry; y <= ry; y++) {
    for (let x = -rx; x <= rx; x++) {
      if (!inside(x, y)) continue;
      if (!inside(x - 1, y) || !inside(x + 1, y) || !inside(x, y - 1) || !inside(x, y + 1)) g.fillRect(Math.round(cx + x), Math.round(cy + y), 1, 1);
    }
  }
}

/** A pixel line from one point to another, both ends included, whole pixels (world px). */
export function pxLine(g, x0, y0, x1, y1, fill) {
  const n = Math.max(Math.abs(Math.round(x1) - Math.round(x0)), Math.abs(Math.round(y1) - Math.round(y0)));
  g.fillStyle = fill;
  for (let i = 0; i <= n; i++) g.fillRect(Math.round(x0 + ((x1 - x0) * i) / (n || 1)), Math.round(y0 + ((y1 - y0) * i) / (n || 1)), 1, 1);
}

export function pxEllipse(g, cx, cy, rx, ry, fill) {
  g.fillStyle = fill;
  for (let dy = -ry; dy <= ry; dy++) {
    const dx = Math.round(rx * Math.sqrt(Math.max(0, 1 - (dy * dy) / ((ry + 0.5) * (ry + 0.5)))));
    g.fillRect(Math.round(cx - dx), Math.round(cy + dy), dx * 2, 1);
  }
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/** `text` cut with an ellipsis to fit `maxW` px in the current font (whole code points). */
function fitText(ctx, text, maxW) {
  if (ctx.measureText(text).width <= maxW) return text;
  const chars = Array.from(text);
  let lo = 1;
  let hi = chars.length - 1;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (ctx.measureText(chars.slice(0, mid).join('') + '…').width <= maxW) lo = mid;
    else hi = mid - 1;
  }
  return chars.slice(0, Math.max(1, lo)).join('') + '…';
}

/**
 * Cut a name to the width of `n` Chinese characters (11 px text), not to `n` characters, so an
 * English name gets as much room as a Chinese one ("Apricot", not "Apri…").
 */
function fitChars(ctx, text, n) {
  return fitText(ctx, String(text || ''), n * 11.5);
}

/** '#rrggbb' with an alpha, as rgba(). */
function withAlpha(hex, a) {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || ''));
  if (!m) return `rgba(65,124,221,${a})`;
  const n = parseInt(m[1], 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

/**
 * Whether a task shows the "X派" tag: a task a buddy sent, sitting in a project area (in a buddy's
 * room it is plain whose it is). The owner's own tasks never do.
 */
export function showsSentTag(e, zone) {
  return Boolean(e && e.kind !== 'companion' && e.delegatedById && e.delegatedBy && zone && zone.kind === 'team');
}

/**
 * Which icon goes over someone's head: { kind, phase } or null. Waiting "?" and error "!" come
 * first, then unread work's check, offline, the work icon at a desk, what they are doing on a break
 * in the lounge, and last a recent check for finished work.
 */
export function iconFor(a, now, shown = a && a.activity) {
  const e = a && a.entity;
  if (!e || a.mode === 'walking' || a.mode === 'waiting') return null;
  if (e.status === 'awaiting') return { kind: 'awaiting' };
  if (e.status === 'error') return { kind: 'error' };
  if (e.status === 'done' && e.unread) return { kind: 'done' };
  if (e.status === 'offline') return { kind: 'offline' };
  // Nothing new for a long time (cues.js): an hourglass instead of what they were doing.
  if (e.status === 'running' && a.mode === 'sitting' && looksStuck(e, now)) return { kind: 'stuck' };
  if (e.status === 'running' && e.phase && a.mode === 'sitting') return { kind: 'phase', phase: e.phase };
  if (a.mode === 'activity' && shown) return { kind: 'leisure', phase: shown };
  if (e.status === 'done' && now - (e.lastActivityAt || 0) < 30 * 60000) return { kind: 'done' };
  return null;
}

// ── Little scenes (cues.js) ─────────────────────────────────────────────────────────────────

/** The courier who brings the milk tea at three (routines.js): an orange jacket, a navy cap. Nobody in the office. */
const COURIER_LOOK = { ...lookFor(hashStr('courier'), 'task'), style: 'cap', gender: 'm', clip: null, clothes: '#e8893a', trim: '#2f3b55', accessory: 'none', badge: false };

/** Where people work (furniture with an owner): the cat lies on its keyboard, files go on it. */
const DESK_KINDS = new Set(['desk', 'sharedPlace', 'bigDesk', 'buddyPlace']);

/**
 * The little scene someone is in now (cues.js), or null: 'wave' (kept waiting long: up on their
 * feet waving at you, wherever they are), 'cheer' (just done: a stretch) or 'fuss' (just failed: a
 * scratch of the head), with `at`, when that moment began. Not on the move, nor carrying a file,
 * nor on a sofa or asleep.
 */
export function cueOf(a, now) {
  const e = a && a.entity;
  if (!e || a.leaving || a.carry || a.mode === 'walking' || a.mode === 'waiting' || a.mode === 'gone') return null;
  if (a.moment && now < a.moment.until) return { kind: a.moment.kind, at: a.moment.at };
  if (a.greetUntil && now < a.greetUntil) return { kind: 'wave', at: 0 }; // the owner is back: a wave from the line (away.js)
  const lounging = a.mode === 'activity' && ((a.target && a.target.sit) || a.activity === 'nap');
  return !lounging && waitedLong(e, now) ? { kind: 'wave', at: 0 } : null;
}

/** The name of a lounge: the main lounge, the games corner or the tea room. */
export function loungeKey(z) {
  return z.theme === 'games' ? 'lounge_games' : z.theme === 'tea' ? 'lounge_tea' : 'lounge';
}

/** What a block is called on screen (its name chip, plaque or the lounge). */
export function blockName(z, t) {
  if (!z) return '';
  if (z.kind === 'lounge') return t(loungeKey(z));
  if (z.kind === 'room') return t(z.open ? 'team_companion_open' : 'team_companion', { name: z.team.title }); // open plan: a desk, not a room
  if (z.kind === 'standalone') return t('team_standalone');
  if (z.kind === 'remote') return t('team_remote', { name: z.team.title });
  return z.team ? z.team.title : '';
}

// ── Custom looks: the owner's own character (custom.js) on a buddy, or on everyone in an area ──

/**
 * A look's frames as 28 pictures of 24×36 (null where not given), or null when they are not that
 * (say, a look kept by another version of the plugin): whoever would wear it stays code-drawn.
 */
function customFrames(frames) {
  if (!Array.isArray(frames) || frames.length !== SLOT_COUNT) return null;
  const out = [];
  for (const f of frames) {
    if (!f) {
      out.push(null);
      continue;
    }
    if (f.w !== CHAR_W || f.h !== CHAR_H || !f.data || f.data.length !== CHAR_W * CHAR_H * 4) return null;
    if (f instanceof PixelBuffer) out.push(f);
    else {
      const b = new PixelBuffer(CHAR_W, CHAR_H);
      b.data.set(f.data);
      out.push(b);
    }
  }
  return out.some(Boolean) ? out : null;
}

/** Whether frameFor has a picture for the slot: its own, or the standing one it is made from. */
function hasPicture(frames, slot) {
  return Boolean(frames[slot] || frames[STAND[SLOTS[slot].facing]]);
}

/**
 * Where a custom figure's head is: the top row of its fill (under the picture's own outline when
 * it kept one) and its middle column (from the figure's top quarter, as custom.js lines poses up).
 */
function customHead(buf, outlined) {
  const b = buf && buf.bounds();
  if (!b) return null;
  const rows = Math.max(2, Math.round(b.h * 0.25));
  let sx = 0;
  let n = 0;
  for (let y = b.y; y < b.y + rows; y++) for (let x = b.x; x < b.x + b.w; x++) if (buf.alpha(x, y)) { sx += x; n++; }
  return { top: b.y + (outlined ? 1 : 0), cx: n ? sx / n : b.x + (b.w - 1) / 2 };
}

/** The head of a look's standing picture facing that way (worked out once per look). */
function lookHead(look, facing) {
  if (!(facing in look.heads)) look.heads[facing] = customHead(look.frames[STAND[facing]], look.outlined);
  return look.heads[facing];
}

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

/**
 * The December hat on a custom figure (b: the slot's picture, being painted): the code-drawn
 * people's hat, moved over this head's middle. Their head starts on row 6 and the hat's tip is on
 * row 2; a custom figure is taller (its head usually starts on row 2), so its hat goes no higher
 * and covers more of the head: it then stays in the frame, outline and all, on a walking hop (a
 * row up) too. The hat moves with the pose as theirs does (seated: lower). Above the brim there is
 * only the hat: no hair over the crown, nor a cut-off line of the head's own outline beside it.
 * A picture that kept its own outline gets the office's round the hat only.
 */
function wearHat(b, look, slot, grey, ink) {
  const s = SLOTS[slot];
  const stand = look.frames[STAND[s.facing]];
  const head = customHead(stand || b, look.outlined);
  if (!head) return;
  const hat = paintSantaHat(s.facing, grey);
  const hb = hat.bounds();
  const tip = Math.max(hb.y, head.top - 4) + (stand ? headDrop(look.frames, slot) : 0);
  const dy = clamp(tip - hb.y, 1 - hb.y, CHAR_H - 2 - (hb.y + hb.h - 1));
  const dx = clamp(Math.round(head.cx - 11.5), 1 - hb.x, CHAR_W - 2 - (hb.x + hb.w - 1));
  const brim = hb.y + hb.h - 2 + dy; // the brim's top row
  b.data.fill(0, 0, brim * CHAR_W * 4);
  const onHat = new Uint8Array(CHAR_W * CHAR_H);
  for (let y = hb.y; y < hb.y + hb.h; y++) for (let x = hb.x; x < hb.x + hb.w; x++) {
    const i = (y * CHAR_W + x) * 4;
    if (!hat.data[i + 3]) continue;
    const p = (y + dy) * CHAR_W + x + dx;
    b.data.set(hat.data.subarray(i, i + 4), p * 4);
    onHat[p] = 1;
  }
  if (!look.outlined) return; // outlined with the rest of the figure
  const opaque = (x, y) => b.alpha(x, y) > 40;
  const hatAt = (x, y) => x >= 0 && y >= 0 && x < CHAR_W && y < CHAR_H && onHat[y * CHAR_W + x] === 1;
  const edge = [];
  for (let y = 0; y < CHAR_H; y++) for (let x = 0; x < CHAR_W; x++) {
    if (opaque(x, y)) continue;
    const near = (f) => f(x - 1, y) || f(x + 1, y) || f(x, y - 1) || f(x, y + 1);
    if (near(hatAt) || (y < brim && near(opaque))) edge.push([x, y]);
  }
  for (const [x, y] of edge) b.px(x, y, ink);
}

/**
 * The New Year party hat on a custom figure: the code-drawn people's hat (sprites.js), placed as the
 * December hat is (wearHat): where they wear it, or lower with a lower head, never higher (a custom
 * figure is usually taller and its hat then sits further down its head), as far down as the pose
 * brings the head (headDrop). Unlike December's it is a narrow cone, so the hair round it stays. A
 * picture that kept its own outline gets the office's round the hat.
 */
function wearPartyHat(b, look, slot, grey, ink, variant) {
  const s = SLOTS[slot];
  const stand = look.frames[STAND[s.facing]];
  const head = customHead(stand || b, look.outlined);
  if (!head) return;
  const hat = paintPartyHat(variant, grey);
  const hb = hat.bounds();
  const tip = Math.max(hb.y, head.top - 4) + (stand ? headDrop(look.frames, slot) : 0);
  const dy = clamp(tip - hb.y, 1 - hb.y, CHAR_H - 2 - (hb.y + hb.h - 1));
  const dx = clamp(Math.round(head.cx - 11.5), 1 - hb.x, CHAR_W - 2 - (hb.x + hb.w - 1));
  const onHat = new Uint8Array(CHAR_W * CHAR_H);
  for (let y = hb.y; y < hb.y + hb.h; y++) for (let x = hb.x; x < hb.x + hb.w; x++) {
    const i = (y * CHAR_W + x) * 4;
    if (!hat.data[i + 3]) continue;
    const p = (y + dy) * CHAR_W + x + dx;
    b.data.set(hat.data.subarray(i, i + 4), p * 4);
    onHat[p] = 1;
  }
  if (!look.outlined) return; // outlined with the rest of the figure
  const hatAt = (x, y) => x >= 0 && y >= 0 && x < CHAR_W && y < CHAR_H && onHat[y * CHAR_W + x] === 1;
  const edge = [];
  for (let y = 0; y < CHAR_H; y++) for (let x = 0; x < CHAR_W; x++) {
    if (b.alpha(x, y) > 40) continue;
    if (hatAt(x - 1, y) || hatAt(x + 1, y) || hatAt(x, y - 1) || hatAt(x, y + 1)) edge.push([x, y]);
  }
  for (const [x, y] of edge) b.px(x, y, ink);
}

/**
 * Where the neck is on a standing front picture: the narrowest row (fewest pixels; the lowest of
 * equally narrow ones) from a third to a little over half of the way from the top of the head to
 * the feet, rows with none skipped: on chibi figures the narrow neck between the big head and the
 * shoulders, or where a head meets a body without one. { row, bottom (the feet's last row) }. On the
 * code-drawn people facing us it is SCARF_NECK.down.row, the row their scarf starts on.
 */
export function figureNeck(buf, outlined = false) {
  const b = buf && buf.bounds();
  const head = buf && customHead(buf, outlined);
  if (!b || !head) return null;
  const h = b.y + b.h - head.top;
  let best = null;
  for (let y = head.top + Math.round(h * 0.3); y <= Math.min(b.y + b.h - 1, head.top + Math.round(h * 0.55)); y++) {
    let n = 0;
    for (let x = 0; x < CHAR_W; x++) if (buf.alpha(x, y) > 40) n++;
    if (n && (!best || n <= best.n)) best = { y, n };
  }
  return { row: best ? best.y : head.top + Math.round(h * 0.43), bottom: b.y + b.h - 1 };
}

/**
 * The code-drawn people's neck where their scarf goes (sprites.js newYearScarf), standing: the row
 * it starts on, and across, the middle of that row (front, back) or its front end (facing left).
 */
export const SCARF_NECK = { down: { row: 18, x: 11.5 }, up: { row: 17, x: 11.5 }, left: { row: 17, x: 8 } };

/** The middle of a row's pixels, or with `front` its left end (the outline left out); null when empty. */
function rowAnchor(buf, y, front, outlined) {
  let n = 0;
  let sum = 0;
  let first = -1;
  for (let x = 0; x < CHAR_W; x++) {
    if (buf.alpha(x, y) <= 40) continue;
    n++;
    sum += x;
    if (first < 0) first = x;
  }
  if (!n) return null;
  return front ? first + (outlined ? 1 : 0) : sum / n;
}

/**
 * The neck of a look's standing picture facing that way (worked out once per look): its row found
 * on the front picture, the clearest (hair hides a neck from behind), and as far above the feet in
 * the other views as on the code-drawn people (the top of the head is not the same in every view: a
 * bun, say); across, from that row of the view's own picture (a bun or long hair would pull the
 * middle of the head backwards). { row, x }.
 */
function lookNeck(look, facing) {
  if (!look.necks) look.necks = {};
  if (!(facing in look.necks)) {
    const own = look.frames[STAND[facing]];
    const front = look.frames[STAND.down] ? figureNeck(look.frames[STAND.down], look.outlined) : null;
    const head = own && customHead(own, look.outlined);
    const b = own && own.bounds();
    let neck = null;
    if (own && head && b) {
      const ref = SCARF_NECK[facing];
      const row = front ? b.y + b.h - 1 - (front.bottom - front.row) + ref.row - SCARF_NECK.down.row : figureNeck(own, look.outlined).row;
      const x = rowAnchor(own, row, facing === 'left', look.outlined);
      neck = { row, x: x == null ? head.cx - 11.5 + ref.x : x };
    }
    look.necks[facing] = neck;
  }
  return look.necks[facing];
}

/**
 * The Spring Festival scarf on a custom figure (b: the slot's picture, being painted): the code-drawn
 * people's scarf, moved from their neck to this figure's (figureNeck on its standing picture), as far
 * down as the pose brings the head (headDrop, as for the December hat). A picture that kept its own
 * outline gets the office's round the scarf where the scarf stands out from the figure.
 */
function wearScarf(b, look, slot, grey, ink) {
  const s = SLOTS[slot];
  const stand = look.frames[STAND[s.facing]];
  const ref = SCARF_NECK[s.facing];
  // Without a standing picture this way (a full sheet that left it out), the slot's own picture.
  const found = stand ? null : figureNeck(b, look.outlined);
  const neck = stand ? lookNeck(look, s.facing) : found && { row: found.row + ref.row - SCARF_NECK.down.row, x: rowAnchor(b, found.row, s.facing === 'left', look.outlined) ?? ref.x };
  if (!neck) return;
  const scarf = paintNewYearScarf(s.facing, grey);
  const sb = scarf.bounds();
  const dy = clamp(neck.row - ref.row + (stand ? headDrop(look.frames, slot) : 0), 1 - sb.y, CHAR_H - 2 - (sb.y + sb.h - 1));
  const dx = clamp(Math.round(neck.x - ref.x), 1 - sb.x, CHAR_W - 2 - (sb.x + sb.w - 1));
  const onScarf = new Uint8Array(CHAR_W * CHAR_H);
  for (let y = sb.y; y < sb.y + sb.h; y++) for (let x = sb.x; x < sb.x + sb.w; x++) {
    const i = (y * CHAR_W + x) * 4;
    if (!scarf.data[i + 3]) continue;
    const p = (y + dy) * CHAR_W + x + dx;
    b.data.set(scarf.data.subarray(i, i + 4), p * 4);
    onScarf[p] = 1;
  }
  if (!look.outlined) return; // outlined with the rest of the figure
  const edge = [];
  for (let y = 0; y < CHAR_H; y++) for (let x = 0; x < CHAR_W; x++) {
    if (b.alpha(x, y) > 40) continue;
    const at = (xx, yy) => xx >= 0 && yy >= 0 && xx < CHAR_W && yy < CHAR_H && onScarf[yy * CHAR_W + xx] === 1;
    if (at(x - 1, y) || at(x + 1, y) || at(x, y - 1) || at(x, y + 1)) edge.push([x, y]);
  }
  for (const [x, y] of edge) b.px(x, y, ink);
}

/**
 * A custom look in one pose: the slot's picture (custom.js frameFor), grey when offline like the
 * code-drawn people, the December hat on its head and the Spring Festival scarf round its neck,
 * outlined as the office's people unless the picture kept its own outline, mirrored for facing
 * right. Null without a picture for the slot. look: { frames, outlined }.
 */
export function paintCustomLook(look, slot, { mirror = false, grey = false, hat = false, party = null, scarf = false, theme }) {
  const fill = frameFor(look.frames, slot);
  if (!fill) return null;
  const b = new PixelBuffer(CHAR_W, CHAR_H);
  b.data.set(fill.data);
  if (grey) greyPixels(b, theme);
  // Offline: the office's grey outline, or round the hat of a picture that kept its own outline,
  // the office's outline greyed as that one is.
  const ink = !grey ? theme.outline : look.outlined ? greyHex(theme.outline, theme) : mixHex(theme.outline, '#888888', 0.4);
  if (scarf) wearScarf(b, look, slot, grey, ink);
  if (party != null) wearPartyHat(b, look, slot, grey, ink, party); // New Year: instead of December's
  else if (hat) wearHat(b, look, slot, grey, ink);
  if (!look.outlined) b.outline(ink);
  return mirror ? b.flipX() : b;
}

export class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.cache = new SpriteCache();
    this.theme = null;
    this.layout = null;
    this.scale = 2;
    this.dpr = 1;
    this.bg = null;
    this.bgKey = '';
    this.companionIndex = new Map();
    this.customLooks = new Map(); // look key (model.js lookKey) → custom look (setCustomLooks)
    this.portraitImages = new Map();
    this.hits = [];
    // The area the pointer is in (lightArea), outlined as soon as the pointer is on it.
    this.lit = { zone: null };
  }

  setTheme(theme) {
    this.theme = theme;
    this.cache.clear();
    this.bg = null;
  }

  setLayout(layout) {
    this.layout = layout;
    this.bg = null;
    this.companionIndex = new Map();
    let i = 0;
    for (const z of layout.zones) if (z.kind === 'room') this.companionIndex.set(z.team.companionId, i++);
  }

  invalidate() {
    this.bg = null;
  }

  setWallpaper(on) {
    if (Boolean(on) !== Boolean(this.wallpaper)) {
      this.wallpaper = Boolean(on);
      this.bg = null;
    }
  }

  resize(layout, scale, dpr) {
    this.layout = layout;
    this.scale = scale;
    const cssW = layout.w * TILE * scale;
    const cssH = layout.h * TILE * scale;
    // Very large offices would need a huge backing store: drop to the largest pixel ratio that
    // fits the budget while keeping whole device pixels per art pixel.
    const fits = (d) => cssW * cssH * d * d <= MAX_BACKING_PX;
    if (!fits(dpr)) {
      let d = 1 / scale;
      for (let k = Math.floor(scale * dpr); k >= 1; k--) {
        if (fits(k / scale)) {
          d = k / scale;
          break;
        }
      }
      dpr = d;
    }
    this.dpr = dpr;
    const bw = Math.round(cssW * dpr);
    const bh = Math.round(cssH * dpr);
    // A new backing size blanks the canvas: the caller draws again at once (returns true).
    let blanked = false;
    if (this.canvas.width !== bw || this.canvas.height !== bh) {
      this.canvas.width = bw;
      this.canvas.height = bh;
      blanked = true;
    }
    this.canvas.style.width = cssW + 'px';
    this.canvas.style.height = cssH + 'px';
    return blanked;
  }

  // ── Looks ──────────────────────────────────────────────────────────────────────────────
  lookOf(entity) {
    if (entity.kind === 'me') return OWNER_LOOK;
    if (entity.kind === 'mover') return MOVER_LOOKS[(entity.seed - 1) % MOVER_LOOKS.length];
    if (entity.kind === 'companion') {
      const idx = this.companionIndex.has(entity.open && entity.open.companionId) ? this.companionIndex.get(entity.open.companionId) : (entity.seed % 6);
      return lookFor(entity.seed, 'companion', idx);
    }
    return lookFor(entity.seed, entity.kind);
  }

  /**
   * The owner's own characters (custom.js): Map<look key, { rev, frames, outlined }>. The keys are
   * the model's look keys (model.js lookKeyOf): a buddy's companion id, or 'area:' and the key of an
   * area (a project, the standalone conversations, another computer, a buddy's own conversations),
   * worn by everyone sitting there. frames as convertPicture makes them (28 pictures of 24×36, null
   * where not given; outlined: they kept the picture's own outline). Whoever wears a look is drawn
   * with it wherever they are drawn; its key and rev are in the sprite keys, so a new picture shows
   * at once. Empty or missing: everyone is code-drawn.
   */
  setCustomLooks(map) {
    const next = new Map();
    for (const [key, look] of map instanceof Map ? map : []) {
      const frames = customFrames(look && look.frames);
      if (!key || !frames) continue;
      const rev = String(look.rev ?? '');
      const outlined = Boolean(look.outlined);
      next.set(key, { key: JSON.stringify([key, rev, outlined]), frames, outlined, heads: {} });
    }
    this.customLooks = next;
  }

  /**
   * Which picture of someone's custom look shows a pose ({ look, slot, mirror }); null: code-drawn.
   * Everyone of every kind wears the look under their own lookKey and no other: a buddy's look never
   * reaches the buddy's conversations or the specialists helping the buddy (they sit in the buddy's
   * area, 'area:c:…'), nor that area's look the buddy; a task a buddy sent into a project and the
   * specialists on its stools wear the project's. No lookKey (not from the model): code-drawn.
   */
  customPose(entity, pose, facing, frame) {
    if (!this.customLooks.size || !entity || !entity.lookKey) return null;
    const look = this.customLooks.get(entity.lookKey);
    if (!look) return null;
    const slot = slotOf(pose, facing === 'right' ? 'left' : facing, frame);
    return hasPicture(look.frames, slot) ? { look, slot, mirror: facing === 'right' } : null;
  }

  charSprite(entity, pose, facing, frame, xmas, spring, newYear, birthday = false) {
    const th = this.theme;
    const grey = entity.status === 'offline';
    const coat = entity.kind === 'worker';
    const hat = Boolean(xmas); // December: a red Santa hat for everyone
    const scarf = Boolean(spring); // the Spring Festival: a red scarf for everyone
    // A custom look as it is, on whoever wears it: no specialist's coat over the owner's character.
    // Its sprites are shared by everyone wearing it (the look's key names it, not the person).
    const own = this.customPose(entity, pose, facing, frame);
    // New Year's Eve and Day: a party hat instead, its colours by the person (by the look for a
    // custom one, whose sprites everyone wearing it shares). Their 100th day or anniversary
    // (newcomers.js): a gold birthday hat, over any other.
    const party = birthday ? BIRTHDAY_HAT : newYear ? hashStr(own ? own.look.key : `${entity.seed}`) % PARTY_HAT_COUNT : null;
    if (own) {
      const ownKey = `u|${own.look.key}|${own.slot}|${own.mirror ? 1 : 0}|${grey ? 1 : 0}|${hat ? 1 : 0}|${scarf ? 1 : 0}${party != null ? `|p${party}` : ''}|${th.name}`;
      return this.cache.get(ownKey, () => paintCustomLook(own.look, own.slot, { mirror: own.mirror, grey, hat, party, scarf, theme: th }));
    }
    const key = `c|${entity.seed}|${entity.kind}|${this.companionIndex.get(entity.open && entity.open.companionId) ?? ''}|${pose}|${facing}|${frame}|${grey ? 1 : 0}|${hat ? 1 : 0}|${scarf ? 1 : 0}${party != null ? `|p${party}` : ''}|${th.name}`;
    return this.cache.get(key, () => {
      let look = this.lookOf(entity);
      if (grey) look = greyLook(look, th);
      // Sofa variants: 'sitSofaTalk' (a hand comes up now and then), 'sitSofaDoze' (eyes shut).
      const opts = { hat, coat, theme: th, blink: true, greyHat: grey, scarf, greyScarf: grey, party };
      let p = pose;
      if (pose === 'sitSofaTalk') { p = 'sitSofa'; opts.gesture = true; }
      if (pose === 'sitSofaDoze') { p = 'sitSofa'; opts.eyes = 'closed'; }
      const buf = paintCharacter(look, p, facing, frame, opts);
      return buf.outline(grey ? mixHex(th.outline, '#888888', 0.4) : th.outline);
    });
  }

  furnitureSprite(f) {
    const th = this.theme;
    // A shared desk (open plan) is painted whole: its length and taken places are part of it.
    const shape = f.type === 'sharedDesk' ? `|${f.w}|${f.seats || 1}|${f.mask || ''}` : f.type === 'planterDivider' ? `|${f.h}` : f.type === 'buddyBench' ? `|${f.w}|${f.key || ''}` : '';
    // So is what a desk has earned (deskEarned): it is painted again when it earns the next thing.
    const earned = f.tiers ? `|t${f.tiers.join('')}` : f.tier ? `|t${f.tier}${f.lead ? 'L' : ''}` : '';
    const key = `f|${f.type}|${f.facing || ''}|${f.variant || 0}|${f.color || ''}${shape}${earned}|${th.name}`;
    // One entry, the canvas and what was painted on it, inside the cache's size limit: the painted
    // metadata used to be kept beside it outside the limit, so a page open for days, meeting new
    // desks (a key per desk owner), grew without end.
    return this.cache.entry(key, () => {
      const painted = paintFurniture(f, th);
      if (!painted) return { meta: null, canvas: null };
      // The pixels themselves stay only in the canvas; the metadata keeps the size (meta.buf.w, .h).
      const { buf, ...meta } = painted;
      return { meta: { ...meta, buf: buf ? { w: buf.w, h: buf.h } : null }, canvas: buf ? bufferToCanvas(buf) : null };
    });
  }

  /**
   * Team id → { tier, kind } for the buddies and projects whose desks have earned something
   * (history.js deskTier, carried by the model as team.desk). Read once per model: every snapshot
   * makes a new one, so a desk shows a new thing as soon as it is earned, the floor plan unchanged.
   */
  deskTiers(model) {
    if (this.tiersOf && this.tiersOf.model === model) return this.tiersOf.map;
    const map = new Map();
    for (const t of (model && model.teams) || []) {
      if (t.kind !== 'companion' && t.kind !== 'project') continue;
      const tier = Math.max(0, Math.min(DESK_TIERS.length, Math.floor(Number(t.desk && t.desk.tier) || 0)));
      if (tier) map.set(t.id, { tier, kind: t.kind });
    }
    this.tiersOf = { model, map };
    return map;
  }

  /**
   * What a piece of furniture shows of what its team has earned (furniture.js paints it): { tier }
   * on a buddy's own desk (rooms style) and on a project's places, plus `lead` on a project's desks
   * and benches, true on its first one (leadDesks), where its pothos and trophy stand; { tiers } on
   * a buddies' bench, one for each place on it. Null for anything else, or nothing earned: the
   * sprite as it always was. A buddy's own conversations sit in its area at desks of their own,
   * which stay plain: what a buddy has earned is on its own desk.
   */
  deskEarned(f) {
    const tiers = this.earnedTiers;
    if (!tiers || !tiers.size) return null;
    const of = (id, kind) => {
      const e = id ? tiers.get(id) : null;
      return e && e.kind === kind ? e.tier : 0;
    };
    if (f.type === 'buddyBench') {
      const list = (f.places || []).map((p) => of(p.teamId, 'companion'));
      return list.some(Boolean) ? { tiers: list } : null;
    }
    if (f.type === 'bigDesk') {
      const tier = of(f.teamId, 'companion');
      return tier ? { tier } : null;
    }
    if (f.type !== 'sharedDesk' && f.type !== 'desk' && f.type !== 'sharedPlace') return null;
    const tier = of(f.teamId, 'project');
    if (!tier) return null;
    return f.type === 'sharedPlace' ? { tier } : { tier, lead: this.leadDesks().has(f) };
  }

  /** The first desk or bench of each area (top, then left): a project's pothos and trophy stand on it. Once per floor plan. */
  leadDesks() {
    const L = this.layout;
    if (this.leadsOf && this.leadsOf.layout === L) return this.leadsOf.set;
    const first = new Map();
    for (const f of L.furniture) {
      if ((f.type !== 'sharedDesk' && f.type !== 'desk') || !f.teamId) continue;
      const g = first.get(f.teamId);
      if (!g || f.y < g.y || (f.y === g.y && f.x < g.x)) first.set(f.teamId, f);
    }
    this.leadsOf = { layout: L, set: new Set(first.values()) };
    return this.leadsOf.set;
  }

  icon(kind, phase) {
    const th = this.theme;
    return this.cache.get(`i|${kind}|${phase || ''}|${th.name}`, () => (kind === 'phase' ? paintPhaseIcon(phase, th) : kind === 'leisure' ? paintLeisureIcon(phase, th) : kind === 'stuck' ? paintStuckIcon(phase, th) : paintStatusIcon(kind, th)));
  }

  // ── Background ─────────────────────────────────────────────────────────────────────────
  renderBackground(xmas) {
    const L = this.layout;
    const th = this.theme;
    const W = L.w * TILE;
    const H = L.h * TILE;
    const c = makeCanvas(W, H);
    const g = c.getContext('2d');
    g.imageSmoothingEnabled = false;
    const rng = makeRng(hashStr('bg:' + L.signature));
    // Corridor: the page surface (so the office blends into Cindy), translucent over a wallpaper.
    g.globalAlpha = this.wallpaper ? 0.7 : 1;
    g.fillStyle = th.corridor;
    g.fillRect(0, 0, W, H);
    g.globalAlpha = 1;
    const speck = th.night
      ? [mixHex(th.corridor, '#ffffff', 0.06), mixHex(th.corridor, '#000000', 0.2), mixHex(th.corridor, '#ffffff', 0.04)]
      : [mixHex(th.corridor, '#000000', 0.06), mixHex(th.corridor, '#ffffff', 0.25), mixHex(th.corridor, th.status.running, 0.12)];
    for (let i = 0; i < (W * H) / (th.night ? 140 : 60); i++) {
      g.fillStyle = speck[i % 3];
      g.fillRect(Math.floor(rng() * W), Math.floor(rng() * H), 1, 1);
    }
    // Open plan: the whole building is one office with a wood floor, instead of corridors in the
    // page's colour between separate rooms.
    const open = L.style === 'open';
    const north = (L.northWall || OUTER_WALL) * TILE;
    if (open) this.officeFloor(g, TILE, north, W - 2 * TILE, H - north - TILE);
    // Zones.
    for (const z of L.zones) {
      const x = z.x * TILE;
      const y = z.y * TILE;
      const w = z.w * TILE;
      const h = z.h * TILE;
      if (z.kind === 'lounge') {
        // Open plan: no floor of its own, a rug instead (below).
        if (!open) this.parquet(g, x + TILE, y + LOUNGE_WALL * TILE, w - 2 * TILE, h - LOUNGE_WALL * TILE);
      } else if (z.kind === 'lobby') {
        this.lobbyFloor(g, x, y, w, h);
      } else if (z.kind === 'me') {
        this.meFloor(g, z); // the owner's office: its floor, and its glass sides in the open plan
      } else if (z.kind === 'room' && z.open) {
        // Open plan: a buddy's desk stands straight on the office floor.
      } else if (z.kind === 'room') {
        const inner = z.inner;
        const tint = mixHex(th.floor, lookFor(z.team.seed, 'companion', this.companionIndex.get(z.team.companionId) || 0).clothes, th.night ? 0.1 : 0.07);
        g.fillStyle = tint;
        g.fillRect(inner.x * TILE, inner.y * TILE, inner.w * TILE, inner.h * TILE);
        g.fillStyle = mixHex(tint, '#000000', 0.04);
        for (let yy = inner.y * TILE; yy < (inner.y + inner.h) * TILE; yy += 8) g.fillRect(inner.x * TILE, yy, inner.w * TILE, 1);
      } else if (!open) {
        // Project areas: a carpet each. Open plan: none, the desks stand on the office floor under
        // their name chip.
        const ci = z.kind === 'team' ? (z.team.seed % 5) : z.kind === 'remote' ? 5 : 6;
        const col = th.carpets[ci % th.carpets.length];
        const edge = mixHex(col, th.night ? '#000000' : '#000000', th.night ? 0.3 : 0.16);
        pxRoundRect(g, x + 3, y + 9, w - 6, h - 12, 5, edge);
        pxRoundRect(g, x + 4, y + 10, w - 8, h - 14, 4, col);
        g.fillStyle = mixHex(col, '#ffffff', th.night ? 0.06 : 0.22);
        g.fillRect(x + 8, y + 11, w - 16, 1);
        g.fillStyle = mixHex(col, '#000000', th.night ? 0.08 : 0.05);
        for (let yy = y + 14; yy < y + h - 7; yy += 3) for (let xx = x + 8 + ((yy / 3) % 2) * 2; xx < x + w - 8; xx += 4) g.fillRect(xx, yy, 1, 1);
      }
    }
    // Open plan: each lounge's own rug, under the small rugs of its sofas.
    for (const f of L.furniture) if (f.type === 'loungeRug') this.loungeRug(g, f);
    // Rugs.
    for (const f of L.furniture) {
      if (f.type !== 'rug') continue;
      const col = th.rugs[(f.variant || 0) % th.rugs.length];
      const rx = f.x * TILE + 3;
      const ry = f.y * TILE + 3;
      const rw = f.w * TILE - 6;
      const rh = f.h * TILE - 6;
      pxRoundRect(g, rx, ry, rw, rh, 5, mixHex(col, '#000000', 0.12));
      pxRoundRect(g, rx + 1, ry + 1, rw - 2, rh - 2, 4, col);
      g.fillStyle = mixHex(col, '#ffffff', 0.35);
      for (let i = rx + 7; i < rx + rw - 7; i += 3) {
        g.fillRect(i, ry + 4, 2, 1);
        g.fillRect(i, ry + rh - 5, 2, 1);
      }
      for (let j = ry + 7; j < ry + rh - 7; j += 3) {
        g.fillRect(rx + 4, j, 1, 2);
        g.fillRect(rx + rw - 5, j, 1, 2);
      }
      g.fillStyle = mixHex(col, '#000000', 0.06);
      for (let j = ry + 8; j < ry + rh - 8; j += 4) g.fillRect(rx + 8, j, rw - 16, 1);
    }
    // Walls.
    for (const wl of L.walls) this.wall(g, wl, xmas);
    // No windows: the outer wall is a thin strip and the rooms' walls keep their plaque (and a
    // scroll on wide rooms).
    this.bulbs = [];
    for (const z of L.zones) {
      if (z.kind !== 'room') continue;
      const art = L.furniture.find((f) => f.type === 'wallArt' && f.teamId === z.teamId);
      if (art && z.w >= 12) this.scroll(g, (z.x + z.w - 4) * TILE + 3, z.y * TILE + 9, art.variant || 0); // right: the plaque is on the left
    }
    // Grounding: a soft 2px shadow under every standing piece of furniture.
    g.fillStyle = th.groundShadow;
    for (const f of L.furniture) {
      if (FLAT_TYPES.has(f.type) || f.type === 'chair' || f.type === 'loungeFloor' || f.type === 'carpet' || f.type === 'rug') continue;
      if (f.type === 'sharedPlace' || f.type === 'buddyPlace') continue; // a place at a shared desk: the desk has the shadow
      g.fillRect(f.x * TILE + 2, (f.y + f.h) * TILE - 2 + (f.type === 'buddyBench' ? BENCH_DROP - 1 : 0), f.w * TILE - 4, 3);
    }
    // Night: warm pools of light under floor lamps (stepped rings, no blur).
    if (th.night) {
      for (const f of L.furniture) {
        if (f.type !== 'lamp') continue;
        const cx = f.x * TILE + 12;
        const cy = (f.y + 1) * TILE + 3;
        const room = L.zones.find((z) => z.kind === 'room' && f.x >= z.x && f.x < z.x + z.w && f.y >= z.y && f.y < z.y + z.h);
        g.save();
        if (room) {
          g.beginPath();
          g.rect(room.inner.x * TILE, room.inner.y * TILE, room.inner.w * TILE, room.inner.h * TILE);
          g.clip();
        }
        pxCircle(g, cx, cy, 22, 'rgba(255, 205, 130, 0.03)');
        pxCircle(g, cx, cy, 15, 'rgba(255, 205, 130, 0.04)');
        g.restore();
      }
    }
    // Door mats and entrance.
    for (const f of L.furniture) {
      if (f.type !== 'roomDoor') continue;
      g.fillStyle = th.floor;
      g.fillRect(f.x * TILE, f.y * TILE, TILE, TILE);
      g.fillStyle = mixHex(th.wood, th.floor, 0.35);
      g.fillRect(f.x * TILE + 3, f.y * TILE + 6, TILE - 6, 12);
    }
    if (xmas) this.decorate(g);
    // The front door with a tile of wall cut away either side, and a mat with centred stripes.
    const e = L.door;
    const span = ((e.w || 1) + 2) * TILE;
    const x0 = (e.x - 1) * TILE;
    g.fillStyle = th.corridor;
    g.fillRect(x0, e.y * TILE, span, TILE);
    g.fillStyle = th.night ? '#5a4a3a' : '#c9a77c';
    g.fillRect(x0 + 4, e.y * TILE + 3, span - 8, 15);
    g.fillStyle = mixHex(th.night ? '#5a4a3a' : '#c9a77c', '#000000', 0.15);
    const stripes = Math.floor((span - 14) / 8);
    const sx = x0 + 4 + Math.floor((span - 8 - (stripes * 8 - 4)) / 2);
    for (let i = 0; i < stripes; i++) g.fillRect(sx + i * 8, e.y * TILE + 6, 4, 9);
    return c;
  }

  /** Lobby: large pale stone tiles with thin grout, a quiet floor by the front door. */
  lobbyFloor(g, x, y, w, h) {
    const th = this.theme;
    const base = th.night ? mixHex(th.corridor, '#ffffff', 0.03) : mixHex(th.corridor, '#000000', 0.018);
    const alt = th.night ? mixHex(th.corridor, '#ffffff', 0.05) : mixHex(th.corridor, '#000000', 0.032);
    const grout = th.night ? mixHex(th.corridor, '#000000', 0.18) : mixHex(th.corridor, '#000000', 0.06);
    g.save();
    g.globalAlpha = this.wallpaper ? 0.85 : 1;
    const step = TILE * 2;
    for (let yy = y; yy < y + h; yy += step) {
      for (let xx = x; xx < x + w; xx += step) {
        g.fillStyle = ((xx - x) / step + (yy - y) / step) % 2 ? alt : base;
        g.fillRect(xx, yy, Math.min(step, x + w - xx), Math.min(step, y + h - yy));
      }
    }
    g.fillStyle = grout;
    for (let yy = y; yy < y + h; yy += step) g.fillRect(x, yy, w, 1);
    for (let xx = x; xx < x + w; xx += step) g.fillRect(xx, y, 1, h);
    g.restore();
  }

  /** Open plan: pale wood planks across the whole office (8 px boards, staggered joints). */
  officeFloor(g, x, y, w, h) {
    const th = this.theme;
    const base = th.night ? '#262421' : '#ece5da';
    const alt = th.night ? '#2a2723' : '#e6ded1';
    const seam = th.night ? '#1d1b19' : '#dcd2c3';
    const joint = th.night ? '#1f1d1a' : '#d6cbba';
    g.fillStyle = base;
    g.fillRect(x, y, w, h);
    for (let row = 0, yy = y; yy < y + h; row++, yy += 8) {
      const bh = Math.min(8, y + h - yy);
      // Board lengths 48–96 px, offset row by row so the joints never line up.
      let xx = x - ((row * 37) % 48);
      let k = row * 3;
      while (xx < x + w) {
        const len = 48 + ((k * 29) % 3) * 24;
        const x0 = Math.max(x, xx);
        const x1 = Math.min(x + w, xx + len);
        if (k % 4 === 1 && x1 > x0) {
          g.fillStyle = alt;
          g.fillRect(x0, yy, x1 - x0, bh);
        }
        if (xx + len < x + w && xx + len > x) {
          g.fillStyle = joint;
          g.fillRect(xx + len, yy + 1, 1, bh - 1);
        }
        xx += len;
        k++;
      }
      g.fillStyle = seam;
      g.fillRect(x, yy, w, 1);
    }
  }

  parquet(g, x, y, w, h) {
    const th = this.theme;
    g.fillStyle = th.loungeFloor;
    g.fillRect(x, y, w, h);
    g.fillStyle = th.loungeFloorAlt;
    for (let yy = 0; yy < h; yy += 8) {
      for (let xx = 0; xx < w; xx += 8) {
        if (((xx + yy) / 8) % 2 === 0) {
          for (let k = 0; k < 8; k += 2) g.fillRect(x + xx, y + yy + k, 8, 1);
        } else {
          for (let k = 0; k < 8; k += 2) g.fillRect(x + xx + k, y + yy, 1, 8);
        }
      }
    }
    g.strokeStyle = mixHex(th.loungeFloor, '#000000', 0.12);
    g.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
  }

  wall(g, wl, xmas) {
    const th = this.theme;
    const x = wl.x * TILE;
    const y = wl.y * TILE;
    const w = wl.w * TILE;
    const h = wl.h * TILE;
    if (wl.face && wl.lounge) {
      if (this.layout.style === 'open') this.loungeDivider(g, x, y, w, h);
      else this.loungeWall(g, x, y, w, h, xmas);
      return;
    }
    if (wl.face) {
      g.fillStyle = th.wallFace;
      g.fillRect(x, y, w, h);
      g.fillStyle = th.wallFaceShade;
      for (let xx = x + 36; xx < x + w; xx += 48) g.fillRect(xx, y + 8, 1, h - 14);
      g.fillStyle = mixHex(th.wallFace, '#ffffff', 0.35);
      for (let xx = x + 37; xx < x + w; xx += 48) g.fillRect(xx, y + 8, 1, h - 14);
      g.fillStyle = th.wallTop;
      g.fillRect(x, y, w, 6);
      g.fillStyle = mixHex(th.wallTop, '#ffffff', 0.25);
      g.fillRect(x, y, w, 1);
      g.fillStyle = th.wallTrim;
      g.fillRect(x, y + 6, w, 1);
      g.fillStyle = th.wallBase;
      g.fillRect(x, y + h - 6, w, 6);
      g.fillStyle = mixHex(th.wallBase, '#ffffff', 0.2);
      g.fillRect(x, y + h - 6, w, 1);
      g.fillStyle = mixHex(th.wallBase, '#000000', 0.15);
      g.fillRect(x, y + h - 1, w, 1);
    } else if (wl.bottom) {
      g.fillStyle = th.wallTop;
      g.fillRect(x, y + 7, w, 9);
      g.fillStyle = mixHex(th.wallTop, '#ffffff', 0.25);
      g.fillRect(x, y + 7, w, 1);
      g.fillStyle = th.wallTrim;
      g.fillRect(x, y + 16, w, 1);
    } else {
      g.fillStyle = th.wallTop;
      g.fillRect(x + 7, y, 9, h);
      g.fillStyle = mixHex(th.wallTop, '#ffffff', 0.25);
      g.fillRect(x + 7, y, 1, h);
      g.fillStyle = th.wallTrim;
      g.fillRect(x + 16, y, 1, h);
    }
  }

  /**
   * Open plan: the north wall is glass from one side wall to the other, drawn in our own way: bays
   * (layout.js) between slim light piers, thin mullions and a transom in each, one long wooden sill
   * with a pot here and there; outside, a business district under a sky by the local clock (sky.js:
   * dawn, day, sunset, night), the sun or the moon on its arc across the whole glass wall, drifting
   * clouds, stars at night, offices lighting up after dusk. The city is laid out from the wall's
   * left end with fixed seeds, so it stays put while the window is resized (a wider one shows more
   * of it). Cached and repainted every 2 minutes; snow on the roofs and the sill in December, and in
   * winter (December to February) on the roofs and along the street below too, with snow falling
   * past the glass (drawSnow, every frame, in the panes this records). The seasons (weather.js,
   * `weather`): grey rain clouds, a wet street and puddles on a rainy summer day, fallen leaves in
   * autumn, petals on the sill in spring (what drifts and falls past the glass: drawWeather, every
   * frame). The moon as it really is that night (sky.js moonPhase): a crescent, half, full, nothing
   * at the new moon.
   */
  windowLayer(xmas, winter = false, weather = null) {
    const L = this.layout;
    const th = this.theme;
    const now = new Date();
    const minute = now.getHours() * 60 + now.getMinutes();
    const season = weather ? weather.season : '';
    const rain = Boolean(weather && weather.rain);
    const key = `${L.signature}|${th.name}|${xmas ? 1 : 0}|${winter ? 1 : 0}|${season}|${rain ? 1 : 0}|${now.getMonth()}|${Math.floor(minute / 2)}`;
    if (this.viewCache && this.viewCache.key === key) return this.viewCache.canvas;
    const snowy = xmas || winter; // snow lying on the roofs outside
    const W = L.w * TILE;
    const H = (L.northWall || OUTER_WALL) * TILE;
    const c = makeCanvas(W, H);
    const g = c.getContext('2d');
    g.imageSmoothingEnabled = false;
    const sky = rain ? overcast(skyAt(now)) : skyAt(now);
    const moon = moonPhase(now);
    // The scenery is laid out once across the whole wall from its left end: a business district up
    // close, a back row of hazy towers and glass towers in front, some taller than the window.
    // Heights are fractions of the glass's height. Fixed seeds, one for each kind of thing: the
    // same city at every width.
    const far = [];
    const farRng = makeRng(hashStr('view:far'));
    for (let x = -20; x < W + 20; ) {
      const w = 14 + Math.floor(farRng() * 20);
      far.push({ x, w, h: 0.45 + farRng() * 0.35, top: Math.floor(farRng() * 4), seed: Math.floor(farRng() * 1e6) });
      x += w + 1 + Math.floor(farRng() * 4);
    }
    const near = [];
    const nearRng = makeRng(hashStr('view:near'));
    for (let x = -30; x < W + 30; ) {
      const w = 16 + Math.floor(nearRng() * 22);
      const tall = nearRng() < 0.2; // now and then one runs past the top of the window
      near.push({ x, w, h: tall ? 1.02 + nearRng() * 0.2 : 0.45 + nearRng() * 0.45, top: Math.floor(nearRng() * 5), seed: Math.floor(nearRng() * 1e6), tone: nearRng(), warm: nearRng() < 0.6 });
      x += w + 4 + Math.floor(nearRng() * 12);
    }
    const SPAN = 4096; // stars and clouds over a fixed stretch of sky, drawn where the wall reaches
    const starRng = makeRng(hashStr('view:stars'));
    const stars = [];
    for (let i = 0; i < SPAN / 9; i++) stars.push({ x: Math.floor(starRng() * SPAN), y: starRng(), b: starRng() });
    const cloudRng = makeRng(hashStr('view:clouds'));
    const clouds = [];
    for (let i = 0; i < SPAN / 110; i++) clouds.push({ x: cloudRng() * (SPAN + 120), y: cloudRng(), w: 14 + Math.floor(cloudRng() * 18) });
    const drift = minute * 0.35;
    // The glass wall: its bays (layout.js) share the wall evenly; light piers 8 px wide between two,
    // the frame at the two ends as wide as it was round a window.
    const gy = 13;
    const gh = H - 29;
    const bottom = gy + gh;
    const bays = L.windows.map((win, i) => {
      const px = Math.round(win.x * TILE);
      const pe = Math.round((i < L.windows.length - 1 ? L.windows[i + 1].x : win.x + win.w) * TILE); // bays meet exactly
      return { i, px, pe, gx: px + (i === 0 ? 7 : 4), ge: pe - (i === L.windows.length - 1 ? 7 : 4) };
    });
    // The sun and the moon cross the whole glass wall, so rising and setting show at its two ends.
    const spanX0 = bays[0].gx;
    const spanX1 = bays[bays.length - 1].ge;
    const across = (f) => spanX0 + (spanX1 - spanX0) * (0.03 + 0.94 * f);
    // The sun's side of every tower catches its light (east in the morning, west after noon).
    const sunRight = Boolean(sky.sun && sky.sun.x >= 0.5);
    const sunLit = sky.sun && sky.warm > 0.05 ? sky.warm : 0;
    const frame = th.night ? '#77726b' : '#f6f3ec';
    const frameEdge = th.night ? '#3d3a35' : '#bdb6aa';
    // The moon rides high in the band above the transom; it crosses the open sky between the towers
    // that reach up there and the piers, passing behind them in a moment instead of minutes, so its
    // shape is seen whenever it is up (where across the wall: the night so far, over those stretches).
    const moonX = (() => {
      const lo = spanX0 + 6;
      const hi = spanX1 - 6;
      const cover = near.filter((t) => bottom - t.h * gh - 8 < gy + 12).map((t) => [t.x - 6, t.x + t.w + 6]);
      for (const bay of bays.slice(1)) cover.push([bay.px - 10, bay.px + 10]);
      cover.sort((a, b) => a[0] - b[0]);
      const open = [];
      let x = lo;
      for (const [a, b] of cover) {
        if (a > x) open.push([x, Math.min(a, hi)]);
        x = Math.max(x, b);
        if (x >= hi) break;
      }
      if (x < hi) open.push([x, hi]);
      const total = open.reduce((n, [a, b]) => n + Math.max(0, b - a), 0);
      return (f) => {
        if (total < 12) return across(f);
        let left = f * total;
        for (const [a, b] of open) {
          if (left <= b - a) return a + left;
          left -= b - a;
        }
        return hi;
      };
    })();
    const glass = []; // the panes, for the snow falling past them (drawSnow)
    for (const bay of bays) {
      const gx = bay.gx;
      const gw = bay.ge - bay.gx;
      g.save();
      g.beginPath();
      g.rect(gx, gy, gw, gh);
      g.clip();
      // Sky: two-pixel bands from top to horizon.
      for (let yy = gy; yy < bottom; yy += 2) {
        g.fillStyle = mixHex(sky.top, sky.bottom, (yy - gy) / gh);
        g.fillRect(gx, yy, gw, 2);
      }
      if (sky.stars > 0.05) {
        for (const st of stars) {
          if (st.x < gx || st.x >= gx + gw) continue;
          g.globalAlpha = sky.stars * (0.4 + st.b * 0.6);
          g.fillStyle = st.b > 0.85 ? '#ffffff' : '#cfd8ff';
          g.fillRect(st.x, gy + Math.floor(st.y * gh * 0.55), 1, 1);
        }
        g.globalAlpha = 1;
      }
      const disc = (cx, cy, r, col) => {
        g.fillStyle = col;
        for (let dy = -r; dy <= r; dy++) {
          const half = Math.floor(Math.sqrt(r * r - dy * dy));
          g.fillRect(Math.round(cx - half), Math.round(cy + dy), half * 2 + 1, 1);
        }
      };
      const arcY = (alt) => bottom - 13 - alt * (gh - 22);
      for (const cl of clouds) {
        const x = ((cl.x + drift) % (SPAN + 120)) - 60;
        if (x + cl.w < gx || x > gx + gw) continue;
        const y = gy + 3 + Math.floor(cl.y * gh * 0.35);
        g.fillStyle = sky.cloud;
        g.globalAlpha = sky.phase === 'night' ? 0.55 : 0.9;
        g.fillRect(Math.round(x), y + 2, cl.w, 3);
        g.fillRect(Math.round(x + 3), y, Math.floor(cl.w * 0.5), 3);
        g.fillRect(Math.round(x + cl.w * 0.45), y + 1, Math.floor(cl.w * 0.4), 2);
        g.globalAlpha = 1;
      }
      // The towers further off: hazy, a few small lights after dark.
      const snow = '#f4f7fb';
      for (const t of far) {
        if (t.x + t.w < gx || t.x > gx + gw) continue;
        const top = Math.round(bottom - t.h * gh);
        g.fillStyle = sky.far;
        g.fillRect(t.x, top, t.w, bottom - top);
        if (t.top === 1) g.fillRect(t.x + Math.floor(t.w / 2), top - 6, 1, 6);
        if (t.top === 2) g.fillRect(t.x + 3, top - 3, t.w - 6, 3);
        if (sunLit) {
          g.globalAlpha = sunLit * 0.5;
          g.fillStyle = sky.glow;
          g.fillRect(sunRight ? t.x + t.w - 2 : t.x, top, 2, bottom - top);
          g.globalAlpha = 1;
        }
        if (snowy && t.top !== 1) {
          g.fillStyle = snow;
          g.fillRect(t.x, top, t.w, 1);
        }
        if (sky.lit > 0.05) {
          const fr = makeRng(t.seed);
          for (let yy = top + 3; yy < bottom; yy += 3) for (let xx = t.x + 2; xx < t.x + t.w - 1; xx += 3) {
            if (fr() < sky.lit * 0.45) {
              g.fillStyle = '#ffd98e';
              g.fillRect(xx, yy, 1, 1);
            }
          }
        }
      }
      // The sun or the moon, in front of the hazy towers, behind the ones up close.
      if (sky.sun) {
        const sx = across(sky.sun.x);
        const sy = arcY(sky.sun.alt);
        const low = sky.sun.alt < 0.25;
        g.globalAlpha = 0.25;
        disc(sx, sy, low ? 10 : 8, low ? '#ffc27a' : '#fff6d8');
        g.globalAlpha = 1;
        disc(sx, sy, low ? 6 : 5, low ? '#ff9a4a' : '#fff1b8');
      }
      if (sky.moon && moon.lit >= MOON_SEEN) {
        // Rising from the towers, it rides most of the night in the band above the transom, where
        // only the tallest towers reach, so its shape can be seen.
        const R = 5;
        const mx = Math.round(moonX(sky.moon.x));
        const my = Math.round(bottom - 13 - Math.min(1, sky.moon.alt / 0.85) * (bottom - 19 - gy));
        const here = mixHex(sky.top, sky.bottom, Math.max(0, Math.min(1, (my - gy) / gh)));
        // A soft halo round a moon more than half full; its dark side faintly (earthshine), so a
        // crescent still reads as a round moon.
        if (moon.lit > 0.6) {
          g.globalAlpha = 0.08 + 0.12 * moon.lit;
          disc(mx, my, R + 3, '#f3f0dc');
        }
        g.globalAlpha = 0.18;
        disc(mx, my, R, mixHex(here, '#ffffff', 0.3));
        g.globalAlpha = 1;
        // The lit part, row by row from the terminator (half an ellipse) to the bright limb: on the
        // right while waxing, on the left while waning.
        const c = 2 * moon.lit - 1;
        g.fillStyle = '#f3f0dc';
        for (let dy = -R; dy <= R; dy++) {
          const half = Math.sqrt(R * R - dy * dy) + 0.5;
          const x0 = Math.round(mx + (moon.waxing ? -c * half : -half));
          const x1 = Math.round(mx + (moon.waxing ? half : c * half));
          if (x1 > x0) g.fillRect(x0, my + dy, x1 - x0, 1);
        }
        // Two darker seas on a moon nearly full.
        if (moon.lit > 0.85) {
          g.fillStyle = '#d8d3bb';
          g.fillRect(mx - 2, my - 2, 2, 2);
          g.fillRect(mx + 1, my + 1, 2, 1);
        }
      }
      // The towers up close: glass curtain walls, a crown each, offices lighting up after dusk.
      for (const t of near) {
        if (t.x + t.w < gx || t.x > gx + gw) continue;
        const top = Math.round(bottom - t.h * gh);
        const base = mixHex(glassOf(sky, Math.floor(t.seed / 7)), '#000000', t.tone * 0.15);
        const h = bottom - top;
        // Smooth glass, no panes: lighter where it catches the sky towards the top, darker towards
        // the street; one or two diagonal reflections; some towers with faint vertical fins or a
        // darker spine.
        for (let yy = top; yy < bottom; yy += 2) {
          const f = (yy - top) / Math.max(1, h);
          g.fillStyle = mixHex(mixHex(base, sky.sheen, 0.4 * (1 - f) * (1 - f)), '#000000', 0.16 * f);
          g.fillRect(t.x, yy, t.w, 2);
        }
        const kind = t.seed % 3; // 0: plain glass, 1: vertical fins, 2: a spine down the middle
        if (kind === 1) {
          g.globalAlpha = 0.18;
          g.fillStyle = mixHex(base, '#000000', 0.4);
          for (let xx = t.x + 5; xx < t.x + t.w - 3; xx += 7) g.fillRect(xx, top + 2, 1, h - 2);
          g.globalAlpha = 1;
        } else if (kind === 2) {
          g.globalAlpha = 0.25;
          g.fillStyle = mixHex(base, '#000000', 0.35);
          g.fillRect(t.x + Math.floor(t.w / 2) - 1, top + 2, 3, h - 2);
          g.globalAlpha = 1;
        }
        // Reflections: a wide soft streak and a thin bright one, slanting the same way; late in the
        // day they catch the sun's colour.
        const slant = 0.55;
        const r0 = Math.floor(t.w * (0.1 + t.tone * 0.5));
        const night = sky.phase === 'night';
        g.fillStyle = night ? '#ffffff' : sky.glow;
        for (let i = 0; i < h; i++) {
          // Once across the tower, centred on its middle floors.
          const off = r0 + Math.floor((i - h / 2) * slant);
          g.globalAlpha = night ? 0.05 : 0.12 + 0.1 * sky.warm;
          const wx = Math.max(t.x + 1, t.x + off);
          const wide = Math.min(t.x + t.w - 1, t.x + off + Math.floor(t.w * 0.3)) - wx;
          if (wide > 0) g.fillRect(wx, top + i, wide, 1);
          const tx = t.x + off + Math.floor(t.w * 0.45);
          g.globalAlpha = night ? 0.08 : 0.22 + 0.25 * sky.warm;
          if (tx > t.x && tx < t.x + t.w - 2) g.fillRect(tx, top + i, 2, 1);
        }
        g.globalAlpha = 1;
        // The sun's side catches its light, brightest at the edge (screened, so the glass gets
        // brighter and warmer instead of greyer).
        if (sunLit) {
          const bw = Math.min(6, Math.max(2, Math.round(t.w * 0.18)));
          g.globalCompositeOperation = 'screen';
          g.fillStyle = sky.glow;
          for (let i = 0; i < bw; i++) {
            g.globalAlpha = Math.min(1, sunLit * (1.1 - (0.9 * i) / bw));
            g.fillRect(sunRight ? t.x + t.w - 1 - i : t.x + i, top, 1, h);
          }
          g.globalAlpha = 1;
          g.globalCompositeOperation = 'source-over';
        }
        // By day a cloud drifts across the glass, faintly.
        if (sky.phase !== 'night' && h > 20) {
          const cy = top + 6 + Math.floor(t.tone * Math.max(1, h * 0.3));
          const cxc = t.x + 3 + Math.floor(((t.seed % 97) / 97) * Math.max(1, t.w - 14));
          g.globalAlpha = 0.14;
          g.fillStyle = sky.cloud;
          g.fillRect(cxc, cy + 2, 11, 3);
          g.fillRect(cxc + 3, cy, 6, 3);
          g.globalAlpha = 1;
        }
        // Edges: light on the sun's side (the left at night), shade on the other.
        g.fillStyle = sunLit ? mixHex(sky.glow, '#ffffff', 0.3) : mixHex(base, '#ffffff', 0.22);
        g.fillRect(sunRight ? t.x + t.w - 1 : t.x, top, 1, h);
        g.fillStyle = mixHex(base, '#000000', 0.4);
        g.fillRect(sunRight ? t.x : t.x + t.w - 1, top, 1, h);
        // After dusk, lit floors glow through the glass as long bands.
        if (sky.lit > 0.02) {
          const wr = makeRng(t.seed);
          const light = t.warm ? '#ffe2a0' : '#dfe9ff';
          for (let yy = top + 3; yy < bottom - 1; yy += 4) {
            if (wr() >= sky.lit) continue;
            const a = Math.floor(wr() * t.w * 0.5);
            const b = a + Math.max(4, Math.floor(t.w * (0.4 + wr() * 0.6)));
            g.globalAlpha = 0.85;
            g.fillStyle = light;
            g.fillRect(t.x + 1 + a, yy, Math.min(b, t.w - 2) - a, 2);
          }
          g.globalAlpha = 1;
        }
        // The crown.
        const cx = t.x + Math.floor(t.w / 2);
        g.fillStyle = mixHex(base, '#000000', 0.1);
        if (t.top === 0) {
          g.fillRect(t.x + 3, top - 3, Math.max(4, Math.floor(t.w / 3)), 3);
          g.fillRect(cx, top - 10, 1, 7);
          if (sky.phase !== 'day') {
            g.fillStyle = '#ff5a4f';
            g.fillRect(cx, top - 11, 1, 1);
          }
        } else if (t.top === 1) {
          g.fillRect(t.x + 3, top - 4, t.w - 6, 4);
          g.fillRect(t.x + 6, top - 7, t.w - 12, 3);
        } else if (t.top === 2) {
          for (let i = 0; i < 8; i++) g.fillRect(t.x + Math.floor((t.w * i) / 8), top - 8 + i, t.w - Math.floor((t.w * i) / 8), 1);
        } else if (t.top === 3) {
          for (let i = 0; i < 12; i++) g.fillRect(cx - Math.floor(i / 4), top - 12 + i, 1 + 2 * Math.floor(i / 4), 1);
        } else {
          g.fillStyle = mixHex(base, '#ffffff', 0.25);
          g.fillRect(t.x, top, t.w, 2);
        }
        if (snowy && t.top !== 3) {
          g.fillStyle = snow;
          g.fillRect(t.top === 1 ? t.x + 6 : t.x + 1, top - (t.top === 1 ? 7 : t.top === 0 ? 3 : t.top === 2 ? 8 : 0), t.top === 1 ? t.w - 12 : t.top === 0 ? Math.max(4, Math.floor(t.w / 3)) + 2 : t.top === 2 ? 3 : t.w - 2, 1);
        }
      }
      // Winter: snow lying along the street below, a little uneven.
      if (winter) {
        g.fillStyle = snow;
        for (let x = gx; x < gx + gw; x += 2) {
          const d = 2 + (hashStr('drift:' + Math.floor(x / 2)) % 3 === 0 ? 1 : 0);
          g.fillRect(x, bottom - d, 2, d);
        }
      }
      // A rainy day: low grey cloud along the top, the street dark and wet with puddles shining in it
      // (the sky's light by day, the city's after dark).
      if (rain) {
        g.fillStyle = mixHex(sky.top, '#000000', 0.12);
        for (let x = gx - (gx % 6); x < gx + gw; x += 6) {
          const d = 3 + (hashStr('rainCloud:' + x) % 7);
          g.globalAlpha = 0.55;
          g.fillRect(x, gy, 6, d);
        }
        g.globalAlpha = 0.45;
        g.fillStyle = mixHex(sky.far, '#000000', 0.4);
        g.fillRect(gx, bottom - 3, gw, 3);
        for (let x = gx - (gx % 24); x < gx + gw; x += 24) {
          const pr = makeRng(hashStr('puddle:' + x));
          if (pr() < 0.4) continue;
          const px = x + Math.floor(pr() * 10);
          const pw = 7 + Math.floor(pr() * 10);
          g.globalAlpha = 0.75;
          g.fillStyle = sky.phase === 'night' ? (pr() < 0.5 ? '#ffd98e' : '#9fb4d6') : mixHex(sky.bottom, '#ffffff', 0.35);
          g.fillRect(px, bottom - 2, pw, 1);
          g.globalAlpha = 0.45;
          g.fillRect(px + 2, bottom - 1, Math.max(2, pw - 4), 1);
        }
        g.globalAlpha = 1;
      }
      // Autumn: fallen leaves along the street.
      if (season === 'autumn') {
        for (let x = gx; x < gx + gw; x += 3) {
          const lr = makeRng(hashStr('fallen:' + Math.floor(x / 3)));
          if (lr() < 0.45) continue;
          g.fillStyle = LEAF_COLOURS[Math.floor(lr() * LEAF_COLOURS.length)];
          g.fillRect(x, bottom - 1 - Math.floor(lr() * 2), lr() < 0.4 ? 2 : 1, 1);
        }
      }
      // A glint on the glass; in the dark theme the room's lights dim the view a little.
      if (th.night) {
        g.globalAlpha = 0.18;
        g.fillStyle = '#000000';
        g.fillRect(gx, gy, gw, gh);
      } else {
        g.globalAlpha = 0.35;
        g.fillStyle = '#ffffff';
        for (let i = 0; i < 9; i++) {
          g.fillRect(gx + 5 + i, gy + gh - 5 - i, 1, 1);
          g.fillRect(gx + 9 + i, gy + gh - 5 - i, 1, 1);
        }
      }
      g.globalAlpha = 1;
      g.restore();
      // Thin mullions, about every 60 px, and the transom near the top.
      const panes = Math.max(2, Math.round(gw / 60));
      let px0 = gx;
      for (let i = 1; i <= panes; i++) {
        const px1 = i < panes ? gx + Math.round((gw * i) / panes) - 1 : gx + gw;
        glass.push({ x: px0, y: gy, w: px1 - px0, h: 12 }, { x: px0, y: gy + 15, w: px1 - px0, h: gh - 15 });
        px0 = px1 + 3;
      }
      for (let i = 1; i < panes; i++) {
        const mx = gx + Math.round((gw * i) / panes) - 1;
        g.fillStyle = frame;
        g.fillRect(mx, gy, 2, gh);
        g.fillStyle = frameEdge;
        g.fillRect(mx + 2, gy, 1, gh);
      }
      g.fillStyle = frame;
      g.fillRect(gx, gy + 12, gw, 2);
      g.fillStyle = frameEdge;
      g.fillRect(gx, gy + 14, gw, 1);
    }
    // The frame round the whole glass wall, and a pier between two bays.
    const fx0 = bays[0].px + 3;
    const fx1 = bays[bays.length - 1].pe - 3;
    g.fillStyle = frameEdge;
    g.fillRect(fx0, gy - 4, fx1 - fx0, 1);
    g.fillRect(fx0, gy - 4, 1, gh + 8);
    g.fillRect(fx1 - 1, gy - 4, 1, gh + 8);
    g.fillStyle = frame;
    g.fillRect(fx0 + 1, gy - 3, fx1 - fx0 - 2, 3);
    g.fillRect(fx0 + 1, gy - 3, 3, gh + 7);
    g.fillRect(fx1 - 4, gy - 3, 3, gh + 7);
    g.fillRect(fx0 + 1, bottom, fx1 - fx0 - 2, 3);
    for (const bay of bays.slice(1)) {
      const b = bay.px;
      g.fillStyle = frameEdge;
      g.fillRect(b - 4, gy, 1, gh);
      g.fillRect(b + 3, gy, 1, gh);
      g.fillStyle = frame;
      g.fillRect(b - 3, gy, 6, gh);
      g.fillStyle = mixHex(frame, '#ffffff', 0.5);
      g.fillRect(b - 2, gy, 1, gh);
    }
    // One long wooden sill under it all.
    const sx0 = bays[0].px + 1;
    const sx1 = bays[bays.length - 1].pe - 1;
    const sillY = bottom + 3;
    g.fillStyle = th.woodLight;
    g.fillRect(sx0, sillY, sx1 - sx0, 3);
    g.fillStyle = mixHex(th.woodLight, '#ffffff', 0.3);
    g.fillRect(sx0, sillY, sx1 - sx0, 1);
    g.fillStyle = th.wood;
    g.fillRect(sx0 + 1, sillY + 3, sx1 - sx0 - 2, 3);
    g.fillStyle = th.groundShadow;
    g.fillRect(sx0 + 2, sillY + 6, sx1 - sx0 - 4, 2);
    if (xmas) {
      g.fillStyle = '#f4f7fb';
      g.fillRect(sx0 + 1, sillY - 1, sx1 - sx0 - 2, 1);
    }
    // Spring: a few petals blown onto the sill; autumn: a leaf or two.
    if (season === 'spring' || season === 'autumn') {
      const cols = season === 'spring' ? PETAL_COLOURS : LEAF_COLOURS;
      for (let x = sx0 + 4; x < sx1 - 4; x += 5) {
        const pr = makeRng(hashStr(`sill-${season}:` + Math.floor(x / 5)));
        if (pr() < (season === 'spring' ? 0.8 : 0.88)) continue;
        g.fillStyle = cols[Math.floor(pr() * cols.length)];
        g.fillRect(x + Math.floor(pr() * 4), sillY, 2, 1);
      }
    }
    // A pot here and there on the sill, each at its own place on the wall (they stay put too),
    // none in front of a pier.
    for (let k = 0; k * 40 < W; k++) {
      const pr = makeRng(hashStr('sill:' + k));
      if (pr() > 0.3) continue;
      const x = k * 40 + 6 + Math.floor(pr() * 28);
      if (x < sx0 + 8 || x + 5 > sx1 - 8 || bays.some((bay) => bay.i > 0 && Math.abs(x + 2 - bay.px) < 9)) continue;
      g.fillStyle = pr() < 0.5 ? th.pot : '#e8e2d6';
      g.fillRect(x, sillY - 4, 5, 4);
      g.fillStyle = pr() < 0.5 ? th.plant : '#6aa36b';
      g.fillRect(x, sillY - 8, 5, 4);
      g.fillRect(x + 1, sillY - 10, 3, 2);
    }
    this.viewCache = { key, canvas: c };
    this.viewPanes = { panes: glass, top: gy, bottom, w: W };
    return c;
  }

  /**
   * Winter: snow falling past the north windows, drawn every frame in the panes of the glass
   * (windowLayer), so the mullions and the transom stay in front of it. Two layers: far flakes a
   * pixel, slow and pale; near ones two pixels, quicker; all drifting a little to the left with a sway
   * of their own. The same flakes at every frame for a moment (`now`), laid out over the whole wall
   * from its left end like the city.
   */
  drawSnow(now) {
    const v = this.viewPanes;
    if (!v || !v.panes.length) return;
    if (!this.flakes || this.flakes.w !== v.w) {
      const rng = makeRng(hashStr('view:snow'));
      const list = [];
      const n = Math.round((v.w * (v.bottom - v.top)) / 380); // light snow
      for (let i = 0; i < n; i++) {
        const near = rng() < 0.35;
        list.push({ x: rng() * v.w, y: rng(), near, speed: near ? 9 + rng() * 6 : 4 + rng() * 3, sway: 0.6 + rng() * 1.8, freq: 0.25 + rng() * 0.5, phase: rng() * Math.PI * 2 });
      }
      this.flakes = { w: v.w, list };
    }
    const ctx = this.ctx;
    const t = now / 1000;
    const h = v.bottom - v.top;
    ctx.save();
    ctx.beginPath();
    for (const p of v.panes) ctx.rect(p.x, p.y, p.w, p.h);
    ctx.clip();
    const night = this.theme.night;
    for (const f of this.flakes.list) {
      const y = v.top + ((((f.y * h + t * f.speed) % h) + h) % h);
      const drift = -t * (f.near ? 2.2 : 1.2) + Math.sin(t * f.freq * Math.PI * 2 + f.phase) * f.sway;
      const x = (((f.x + drift) % v.w) + v.w) % v.w;
      ctx.globalAlpha = f.near ? 0.95 : night ? 0.7 : 0.6;
      ctx.fillStyle = '#ffffff';
      const s = f.near ? 2 : 1;
      ctx.fillRect(Math.round(x), Math.round(y), s, s);
    }
    ctx.globalAlpha = 1;
    ctx.restore();
  }

  /**
   * The seasons past the north windows (weather.js), drawn every frame in the panes of the glass
   * like the snow: in spring petals drifting down on the wind, turning over; in autumn leaves, fewer
   * and quicker, tumbling; on a rainy summer day thin rain falling beyond the glass and drops on it,
   * now and then one running down, and on a rainy night, about once a minute and a half, lightning:
   * the sky in the panes lit for a moment and a thin bolt over the towers (the office itself does
   * not flash). Laid out over the whole wall from its left end, the same for the same moment. With
   * reduced motion nothing drifts, falls or flashes: only the drops on the glass, still (and what
   * lies on the street and the sill, drawn with the window).
   */
  drawWeather(now, weather, reduced) {
    const v = this.viewPanes;
    if (!v || !v.panes.length || !weather) return;
    const kind = weather.rain ? 'rain' : weather.season === 'spring' ? 'petals' : weather.season === 'autumn' ? 'leaves' : null;
    if (!kind || (reduced && kind !== 'rain')) return;
    const h = v.bottom - v.top;
    if (!this.drift || this.drift.w !== v.w || this.drift.h !== h || this.drift.kind !== kind) {
      const rng = makeRng(hashStr('view:' + kind));
      const list = [];
      const n = Math.round((v.w * h) / (kind === 'rain' ? 240 : kind === 'petals' ? 520 : 1000));
      for (let i = 0; i < n; i++) {
        const near = rng() < 0.4;
        list.push({ x: rng() * v.w, y: rng(), near, c: Math.floor(rng() * 5), speed: kind === 'rain' ? 150 + rng() * 80 : kind === 'petals' ? (near ? 7 : 4) + rng() * 4 : (near ? 13 : 8) + rng() * 5, sway: 1.5 + rng() * 3, freq: 0.2 + rng() * 0.4, phase: rng() * Math.PI * 2, len: 3 + Math.floor(rng() * 3) });
      }
      // Drops on the glass: still ones, and every so often one running down.
      const drops = [];
      if (kind === 'rain') {
        for (let i = 0; i < Math.round((v.w * h) / 900); i++) drops.push({ x: Math.floor(rng() * v.w), y: rng(), run: rng() < 0.3, every: 6 + rng() * 10, at: rng() * 16, big: rng() < 0.35 });
      }
      this.drift = { w: v.w, h, kind, list, drops };
    }
    const ctx = this.ctx;
    const t = now / 1000;
    const night = this.theme.night;
    ctx.save();
    ctx.beginPath();
    for (const p of v.panes) ctx.rect(p.x, p.y, p.w, p.h);
    ctx.clip();
    const wrap = (x, m) => ((x % m) + m) % m;
    if (kind === 'rain') {
      if (!reduced) {
        // The rain beyond the glass, slanting a little with the wind.
        ctx.fillStyle = night ? '#8fa3bd' : '#d6e0ec';
        for (const f of this.drift.list) {
          const fall = f.y * h + t * f.speed;
          const y = v.top + wrap(fall, h);
          const x = wrap(f.x - fall * 0.18, v.w);
          ctx.globalAlpha = f.near ? 0.45 : 0.25;
          ctx.fillRect(Math.round(x), Math.round(y), 1, f.len - 1);
          ctx.fillRect(Math.round(x) - 1, Math.round(y) + f.len - 1, 1, 2);
        }
        // Lightning on a rainy night, the panes lit for a moment, a thin bolt in the brightest of it.
        const flash = lightningAt(now);
        if (flash) {
          ctx.globalAlpha = 0.28 * flash.k;
          ctx.fillStyle = '#dfe7ff';
          for (const p of v.panes) ctx.fillRect(p.x, p.y, p.w, p.h);
          if (flash.k > 0.5) {
            const br = makeRng(flash.seed);
            let x = Math.round(flash.x * v.w);
            let y = v.top;
            const end = v.top + h * (0.2 + br() * 0.15); // high in the sky, over most of the towers
            ctx.globalAlpha = flash.k;
            ctx.fillStyle = '#f4f7ff';
            while (y < end) {
              const seg = 3 + Math.floor(br() * 4);
              ctx.fillRect(x, y, 1, seg);
              y += seg;
              x += Math.floor(br() * 5) - 2;
            }
          }
        }
      }
      // Drops on the glass (in front of everything outside): a dot with a light rim; now and then
      // one runs down, a faint trail behind it. With reduced motion they stay where they are.
      for (const d of this.drift.drops) {
        let y = v.top + d.y * h;
        let trail = 0;
        if (d.run && !reduced) {
          const k = wrap(t + d.at, d.every) / d.every;
          y = v.top + wrap(d.y * h + k * h * 0.6, h);
          trail = Math.min(8, Math.round(k * 40));
        }
        ctx.globalAlpha = night ? 0.35 : 0.5;
        ctx.fillStyle = night ? '#9fb2cc' : '#f2f7fc';
        if (trail) ctx.fillRect(d.x, Math.round(y) - trail, 1, trail);
        ctx.globalAlpha = night ? 0.55 : 0.75;
        ctx.fillRect(d.x, Math.round(y), d.big ? 2 : 1, d.big ? 2 : 1);
      }
    } else {
      const cols = kind === 'petals' ? PETAL_COLOURS : LEAF_COLOURS;
      const wind = kind === 'petals' ? 5 : 7; // drifting to the right as they fall
      for (const f of this.drift.list) {
        const fall = f.y * h + t * f.speed;
        const y = v.top + wrap(fall, h);
        const x = wrap(f.x + t * wind * (f.near ? 1.4 : 1) + Math.sin(t * f.freq * Math.PI * 2 + f.phase) * f.sway, v.w);
        const turn = Math.sin(t * (f.freq * 3 + 0.5) * Math.PI * 2 + f.phase); // turning over as it goes
        ctx.globalAlpha = f.near ? 0.95 : night ? 0.6 : 0.7;
        ctx.fillStyle = cols[f.c % cols.length];
        const X = Math.round(x);
        const Y = Math.round(y);
        if (!f.near) ctx.fillRect(X, Y, 1, 1);
        else if (kind === 'petals') {
          // A petal: two pixels and a third as it turns face on, the lighter tip catching the light.
          ctx.fillRect(X, Y, turn > 0 ? 2 : 1, turn > 0 ? 1 : 2);
          if (Math.abs(turn) < 0.6) {
            ctx.fillStyle = '#fde6ee';
            ctx.fillRect(X + 1, Y + 1, 1, 1);
          }
        }
        else {
          ctx.fillRect(X, Y, 2, Math.abs(turn) > 0.5 ? 2 : 1);
          ctx.fillStyle = cols[(f.c + 3) % cols.length];
          ctx.fillRect(X + (turn > 0 ? 1 : 0), Y, 1, 1);
        }
      }
    }
    ctx.globalAlpha = 1;
    ctx.restore();
  }

  /**
   * Open plan: instead of a wall, the lounge has a low wood divider along its back (counter
   * height), the office floor showing above it; its pieces stand against it as before.
   */
  /**
   * Open plan: a lounge's rug, everything in the lounge standing on it, its own colour and weave
   * for each kind of lounge (the main lounge warm with diamonds, the games corner blue checks, the
   * tea room a tatami green), with a border.
   */
  loungeRug(g, f) {
    const th = this.theme;
    const LOOK = {
      main: { col: '#d8a688', weave: 'diamonds' },
      games: { col: '#93a9cf', weave: 'checks' },
      tea: { col: '#b7c8a0', weave: 'tatami' },
      mixed: { col: '#d9c19a', weave: 'dots' },
    };
    const look = LOOK[f.lounge] || LOOK.mixed;
    const col = th.night ? mixHex(look.col, '#1d1b19', 0.62) : look.col;
    const pad = f.padTop ? Math.round(f.padTop * TILE) : 2;
    const x = f.x * TILE + 2;
    const y = f.y * TILE + pad;
    const w = f.w * TILE - 4;
    const h = f.h * TILE - pad - 2;
    pxRoundRect(g, x, y, w, h, 6, mixHex(col, '#000000', th.night ? 0.3 : 0.18));
    pxRoundRect(g, x + 1, y + 1, w - 2, h - 2, 5, col);
    // A border band just inside the edge.
    const band = mixHex(col, '#ffffff', th.night ? 0.12 : 0.38);
    g.fillStyle = band;
    g.fillRect(x + 6, y + 5, w - 12, 2);
    g.fillRect(x + 6, y + h - 7, w - 12, 2);
    g.fillRect(x + 5, y + 6, 2, h - 12);
    g.fillRect(x + w - 7, y + 6, 2, h - 12);
    // The weave inside the border.
    g.fillStyle = mixHex(col, '#000000', th.night ? 0.12 : 0.08);
    const ix = x + 10;
    const iy = y + 10;
    const iw = w - 20;
    const ih = h - 20;
    if (look.weave === 'tatami') {
      for (let yy = iy; yy < iy + ih; yy += 4) g.fillRect(ix, yy, iw, 1);
      g.fillStyle = mixHex(col, '#000000', th.night ? 0.2 : 0.16);
      for (let xx = ix + 46; xx < ix + iw - 4; xx += 48) g.fillRect(xx, iy, 2, ih);
    } else if (look.weave === 'checks') {
      for (let yy = iy; yy + 6 <= iy + ih; yy += 6) for (let xx = ix + (((yy - iy) / 6) % 2) * 6; xx + 6 <= ix + iw; xx += 12) g.fillRect(xx, yy, 6, 6);
    } else if (look.weave === 'diamonds') {
      for (let yy = iy + 2; yy < iy + ih - 2; yy += 10) {
        for (let xx = ix + 4 + (((yy - iy - 2) / 10) % 2) * 6; xx < ix + iw - 4; xx += 12) {
          g.fillRect(xx, yy - 2, 1, 1);
          g.fillRect(xx - 1, yy - 1, 3, 1);
          g.fillRect(xx - 2, yy, 5, 1);
          g.fillRect(xx - 1, yy + 1, 3, 1);
          g.fillRect(xx, yy + 2, 1, 1);
        }
      }
    } else {
      for (let yy = iy; yy < iy + ih; yy += 4) for (let xx = ix + ((yy - iy) % 8 ? 2 : 0); xx < ix + iw; xx += 4) g.fillRect(xx, yy, 1, 1);
    }
  }

  loungeDivider(g, x, y, w, h) {
    const th = this.theme;
    const wood = th.night ? '#4d3c2e' : '#c9a37a';
    const top = y + h - 22;
    g.fillStyle = th.groundShadow;
    g.fillRect(x + 2, y + h, w - 4, 2);
    g.fillStyle = mixHex(wood, '#000000', th.night ? 0.3 : 0.22);
    g.fillRect(x, top, w, 22);
    g.fillStyle = wood;
    g.fillRect(x + 1, top + 3, w - 2, 18);
    g.fillStyle = mixHex(wood, '#ffffff', 0.3);
    g.fillRect(x, top, w, 3);
    g.fillStyle = mixHex(wood, '#ffffff', 0.5);
    g.fillRect(x + 1, top, w - 2, 1);
    g.fillStyle = mixHex(wood, '#000000', 0.14);
    for (let xx = x + 12; xx < x + w - 4; xx += 24) g.fillRect(xx, top + 6, 1, 12);
  }

  /**
   * The lounge's back wall: warm striped wallpaper over a wood wainscot, unlike the plain walls of
   * the rooms and the open project floor, so the middle tier reads as its own place.
   */
  loungeWall(g, x, y, w, h, xmas) {
    const th = this.theme;
    const paper = th.night ? '#3b3029' : '#f2e6d3';
    const stripe = th.night ? '#362c25' : '#eadcc5';
    const wains = th.night ? '#4d3c2e' : '#c9a37a';
    g.fillStyle = th.wallTop;
    g.fillRect(x, y, w, 6);
    g.fillStyle = mixHex(th.wallTop, '#ffffff', 0.25);
    g.fillRect(x, y, w, 1);
    g.fillStyle = th.wallTrim;
    g.fillRect(x, y + 6, w, 1);
    g.fillStyle = paper;
    g.fillRect(x, y + 7, w, h - 7);
    g.fillStyle = stripe;
    for (let xx = x + 3; xx < x + w; xx += 8) g.fillRect(xx, y + 7, 3, h - 23);
    const wy = y + h - 16;
    g.fillStyle = wains;
    g.fillRect(x, wy, w, 16);
    g.fillStyle = mixHex(wains, '#ffffff', 0.28);
    g.fillRect(x, wy, w, 1);
    g.fillStyle = mixHex(wains, '#000000', 0.2);
    g.fillRect(x, wy + 2, w, 1);
    g.fillStyle = mixHex(wains, '#000000', 0.12);
    for (let xx = x + 12; xx < x + w - 4; xx += 24) g.fillRect(xx, wy + 5, 1, 8);
    g.fillStyle = mixHex(wains, '#000000', 0.28);
    g.fillRect(x, y + h - 1, w, 1);
    // Posts at both ends: an alcove rather than a stripe.
    g.fillStyle = th.wallTop;
    g.fillRect(x, y, 4, h);
    g.fillRect(x + w - 4, y, 4, h);
    g.fillStyle = th.wallTrim;
    g.fillRect(x + 4, y + 7, 1, h - 7);
    g.fillRect(x + w - 5, y + 7, 1, h - 7);
    if (xmas) {
      // Bunting: red, green and white flags hanging in swags across the wallpaper.
      const cols = th.night ? ['#a63a40', '#3f8f57', '#a9a296'] : ['#b3363d', '#3f9a5a', '#fbf8f2'];
      const edge = th.night ? '#2a221d' : '#cdbb9c';
      const y0 = y + 11;
      const sag = (xx) => Math.round(Math.sin((((xx - x - 8) % 48) / 48) * Math.PI) * 5);
      g.fillStyle = th.night ? 'rgba(255,255,255,0.25)' : 'rgba(60,50,40,0.35)';
      for (let xx = x + 8; xx < x + w - 8; xx++) g.fillRect(xx, y0 + sag(xx), 1, 1);
      let i = 0;
      for (let xx = x + 13; xx < x + w - 14; xx += 12, i++) {
        const top = y0 + sag(xx + 3) + 1;
        const c = cols[i % cols.length];
        if (i % cols.length === 2) {
          g.fillStyle = edge;
          for (let k = 0; k < 7; k++) g.fillRect(xx - 1 + Math.floor(k / 2), top + k - 1, 9 - 2 * Math.floor(k / 2), 1);
        }
        g.fillStyle = c;
        for (let k = 0; k < 6; k++) g.fillRect(xx + Math.floor(k / 2), top + k, 7 - 2 * Math.floor(k / 2), 1);
      }
    }
  }

  /**
   * December decorations baked into the background: a garland with string lights along the outer
   * north wall and each room's wall, and wreaths either side of each room's door. The bulbs are
   * remembered so a few can dim and brighten each frame (drawTwinkle).
   */
  decorate(g) {
    const L = this.layout;
    const th = this.theme;
    this.roofSnow(g);
    // Open plan: along the top of the taller north wall, above the windows' glass.
    this.garland(g, 6, L.w * TILE - 6, L.windows && L.windows.length ? 2 : OUTER_WALL * TILE - 16);
    for (const z of L.zones) {
      if (z.kind !== 'room' || z.open) continue; // open plan: no wall to hang a garland on
      this.garland(g, z.x * TILE + 4, (z.x + z.w) * TILE - 4, z.y * TILE + 8);
      const doors = L.furniture.filter((f) => f.type === 'roomDoor' && f.x >= z.x && f.x < z.x + z.w && f.y >= z.y && f.y < z.y + z.h);
      if (!doors.length) continue;
      const left = Math.min(...doors.map((f) => f.x));
      const right = Math.max(...doors.map((f) => f.x)) + 1;
      const dy = doors[0].y * TILE + 2;
      const wr = this.cache.get(`wreath|${th.name}`, () => paintWreath(th));
      if (wr) {
        g.drawImage(wr, left * TILE - wr.width - 1, dy);
        g.drawImage(wr, right * TILE + 1, dy);
      }
    }
    // The owner's room (rooms style): a garland on its wall and wreaths by its door, as a buddy's.
    const mz = L.me && !L.me.open ? L.zones.find((z) => z.kind === 'me') : null;
    if (mz) {
      this.garland(g, mz.x * TILE + 4, (mz.x + mz.w) * TILE - 4, mz.y * TILE + 8);
      const wr = this.cache.get(`wreath|${th.name}`, () => paintWreath(th));
      if (wr) {
        g.drawImage(wr, L.me.door.x * TILE - wr.width - 1, L.me.door.y * TILE + 2);
        g.drawImage(wr, (L.me.door.x + L.me.door.w) * TILE + 1, L.me.door.y * TILE + 2);
      }
    }
    // Open plan: no lounge wall to hang lights on.
    if (L.style !== 'open') for (const z of L.lounges || []) this.lightString(g, (z.x + 1) * TILE + 6, (z.x + z.w - 1) * TILE - 6, z.y * TILE + 7, false);
  }

  /** A swag of fir garland with red bows, and string lights along it. */
  garland(g, x0, x1, y) {
    const th = this.theme;
    const fir = th.night ? '#2f6a44' : '#3a7d50';
    const firHi = th.night ? '#3f8257' : '#52976a';
    const span = 48;
    for (let x = x0; x < x1; x++) {
      const t = ((x - x0) % span) / span;
      const dip = Math.round(Math.sin(t * Math.PI) * 4);
      g.fillStyle = fir;
      g.fillRect(x, y + dip, 1, 3);
      if ((x * 7) % 5 === 0) {
        g.fillStyle = firHi;
        g.fillRect(x, y + dip, 1, 1);
      }
    }
    for (let x = x0; x <= x1; x += span) {
      g.fillStyle = '#a3242c';
      g.fillRect(x - 2, y - 1, 5, 3);
      g.fillRect(x - 1, y + 2, 1, 3);
      g.fillRect(x + 1, y + 2, 1, 3);
      g.fillStyle = '#c4434b';
      g.fillRect(x - 1, y - 1, 1, 1);
    }
    this.lightString(g, x0, x1, y + 1, true);
  }

  /** Coloured bulbs along a wire (baked; a few twinkle per frame). */
  lightString(g, x0, x1, y, onGarland) {
    const th = this.theme;
    const cols = ['#c9464b', '#3fae5c', '#f2c14e', '#5b9cf0', '#fff1d0'];
    const span = onGarland ? 48 : 32;
    if (!onGarland) {
      g.fillStyle = th.night ? 'rgba(255,255,255,0.22)' : 'rgba(50,45,40,0.32)';
      for (let x = x0; x < x1; x++) g.fillRect(x, y + Math.round(Math.sin((((x - x0) % span) / span) * Math.PI) * 3), 1, 1);
    }
    const step = onGarland ? 12 : 8;
    let i = Math.floor(x0 / step);
    for (let x = x0 + step / 2; x < x1 - 2; x += step, i++) {
      const t = ((x - x0) % span) / span;
      const by = y + Math.round(Math.sin(t * Math.PI) * (onGarland ? 4 : 3)) + (onGarland ? 2 : 1);
      const c = cols[i % cols.length];
      if (th.night) {
        g.fillStyle = withAlpha(c, 0.35);
        g.fillRect(x - 1, by, 4, 3);
        g.fillRect(x, by - 1, 2, 5);
      }
      g.fillStyle = c;
      g.fillRect(x, by, 2, 3);
      g.fillStyle = mixHex(c, '#ffffff', 0.55);
      g.fillRect(x, by, 1, 1);
      this.bulbs.push({ x, y: by, c, i });
    }
  }

  /**
   * December: snow lying along the top of the building's outer walls (the windows and the snow
   * falling in them are gone). Static: nothing moves, with or without reduced motion.
   */
  roofSnow(g) {
    const L = this.layout;
    const W = L.w * TILE;
    const H = L.h * TILE;
    const snow = this.theme.night ? '#dfe5ee' : '#fbfcfe';
    const shade = this.theme.night ? '#9aa7b8' : '#d3dce8';
    // North wall: a drift along its top edge, thicker here and there, with a soft shadow, and
    // small icicles hanging from its lower edge.
    for (let x = 0; x < W; x++) {
      const h = 3 + ((x * 7) % 13 < 4 ? 1 : 0) + (Math.sin(x / 11) > 0.55 ? 1 : 0) + (Math.sin(x / 5.3 + 1) > 0.85 ? 1 : 0);
      g.fillStyle = snow;
      g.fillRect(x, 0, 1, h);
      g.fillStyle = shade;
      g.fillRect(x, h, 1, 1);
    }
    const ice = this.theme.night ? '#c9d6e6' : '#e4eef8';
    const iceEdge = this.theme.night ? '#7f93ab' : '#b7c9dc';
    const base = (this.layout.northWall || OUTER_WALL) * TILE;
    for (let x = 17, i = 0; x < W - 12; x += 23 + ((i * 5) % 9), i++) {
      const len = 3 + ((i * 7) % 4);
      g.fillStyle = iceEdge;
      g.fillRect(x - 1, base, 4, 1);
      g.fillRect(x - 1, base + 1, 1, len - 1);
      g.fillRect(x + 2, base + 1, 1, len - 2);
      g.fillStyle = ice;
      g.fillRect(x, base, 2, len);
      g.fillRect(x, base + len, 1, 1);
    }
    // Side and south walls: a thinner line of snow on their tops (the strip seen from above),
    // dimmer at night so the building's edges do not glare.
    const sideSnow = this.theme.night ? '#aab5c4' : snow;
    const strip = (x, y, w, h) => {
      g.fillStyle = sideSnow;
      g.fillRect(x, y, w, h);
      g.fillStyle = shade;
      if (w > h) g.fillRect(x, y + h, w, 1);
      else g.fillRect(x + w, y, 1, h);
    };
    strip(8, base, 3, H - base - TILE + 8);
    strip(W - TILE + 8, base, 3, H - base - TILE + 8);
    strip(0, H - TILE + 7, W, 2);
  }

  scroll(g, x, y, variant) {
    const th = this.theme;
    g.fillStyle = th.woodDark;
    g.fillRect(x - 2, y, 19, 3);
    g.fillStyle = th.night ? '#d9d2c0' : '#f7f1e3';
    g.fillRect(x, y + 3, 15, 26);
    g.fillStyle = th.night ? '#c9c2b0' : '#ebe3d1';
    g.fillRect(x, y + 3, 15, 1);
    g.fillRect(x + 14, y + 4, 1, 25);
    g.fillStyle = th.woodDark;
    g.fillRect(x - 2, y + 29, 19, 3);
    g.fillStyle = th.night ? '#59606e' : '#7d8794';
    const v = variant % 3;
    if (v === 0) {
      // Mountains over water.
      g.fillRect(x + 2, y + 19, 11, 1);
      g.fillRect(x + 4, y + 16, 3, 3);
      g.fillRect(x + 5, y + 14, 1, 2);
      g.fillRect(x + 8, y + 12, 3, 7);
      g.fillRect(x + 9, y + 10, 1, 2);
      g.fillRect(x + 3, y + 22, 4, 1);
      g.fillRect(x + 8, y + 24, 5, 1);
    } else if (v === 1) {
      // A brush-stroke character-like mark.
      g.fillRect(x + 7, y + 7, 1, 14);
      g.fillRect(x + 3, y + 10, 9, 1);
      g.fillRect(x + 4, y + 16, 7, 1);
      g.fillRect(x + 5, y + 19, 1, 4);
      g.fillRect(x + 10, y + 19, 1, 4);
    } else {
      // Red sun and a branch.
      g.beginPath();
      g.arc(x + 7.5, y + 12, 3.5, 0, Math.PI * 2);
      g.fillStyle = '#d9584d';
      g.fill();
      g.fillStyle = th.night ? '#59606e' : '#7d8794';
      g.fillRect(x + 2, y + 20, 9, 1);
      g.fillRect(x + 6, y + 18, 1, 2);
      g.fillRect(x + 9, y + 21, 2, 1);
    }
  }

  // ── Frame ──────────────────────────────────────────────────────────────────────────────
  draw(state) {
    const L = this.layout;
    const th = this.theme;
    if (!L || !th) return;
    this.lastState = state; // what the office looked like last: the group photo draws the same (photo.js)
    this.bearer = null; // whoever brings the afternoon tea, once drawn: where they are and what they say
    // The group photo: everyone facing the camera (cameraPose), names on plates when asked.
    this.camera = Boolean(state.camera);
    this.platePeople = this.camera && state.names ? [] : null;
    // The area of whoever the pointer rests on: outlined under its desks and its people.
    this.lightArea(state);
    const { office, model, xmas } = state;
    const tick = state.reduced ? 0 : state.tick;
    const ctx = this.ctx;
    const k = this.scale * this.dpr;
    const bgKey = `${L.signature}|${th.name}|${th.corridor}|${xmas ? 1 : 0}|${this.wallpaper ? 1 : 0}`;
    if (!this.bg || this.bgKey !== bgKey) {
      this.bg = this.renderBackground(xmas);
      this.bgKey = bgKey;
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    ctx.imageSmoothingEnabled = false;
    ctx.setTransform(k, 0, 0, k, 0, 0);
    ctx.drawImage(this.bg, 0, 0);
    // Open plan: the north windows, their view following the clock (repainted every 2 minutes).
    if (L.windows && L.windows.length) {
      ctx.drawImage(this.windowLayer(xmas, Boolean(state.snow), state.weather || null), 0, 0);
      // New Year: fireworks in the sky, far beyond the snow falling past the glass.
      if (state.fireworks) this.drawFireworks(state.now || Date.now(), state.fireworks, state.reduced);
      if (state.snow && !state.reduced) this.drawSnow(state.now || Date.now());
      // The other seasons: petals, leaves or rain past the glass, now and then lightning.
      if (state.weather) this.drawWeather(state.now || Date.now(), state.weather, state.reduced);
    }
    // December: bulbs dimming belong to the walls, under everything else (a status sign or a
    // plaque in front of a garland is never painted over).
    if (xmas) this.drawTwinkle(state.reduced ? -1 : tick);
    // The Spring Festival: lanterns, couplets and the fu sign belong to the walls and doors too.
    this.spring = Boolean(state.spring);
    if (this.spring) this.drawSpring();
    // New Year's Day: the banner with the new year over the front door (state.banner: the year).
    if (state.banner) this.drawNewYearBanner(state.banner);
    // A buddy made in the last day (newcomers.js): welcomed at the front door, above the New Year's
    // banner or the Spring Festival gate when one is there.
    if (state.welcome && state.welcome.length) this.drawWelcomeBanner(state.welcome, Boolean(state.banner) || this.spring);

    const items = [];
    const seated = new Map(); // seat key → actor
    this.xmas = Boolean(xmas);
    // The day's summary for the lounge's whiteboard (app.js: summary.js in words); none, no board.
    this.board = state.board || null;
    this.boardRect = null;
    this.office = office;
    this.guitarsPlayed = new Set(); // "x,y" of guitar stands whose guitar someone is playing
    for (const a of office.actors.values()) {
      a.cue = cueOf(a, state.now);
      // Up from a desk to wave at you (or to clap for a new colleague): the chair is empty behind them
      // (a buddy stands behind theirs).
      const up = a.cue && (a.cue.kind === 'wave' || a.cue.kind === 'clap') && a.target && a.target.kind === 'desk' && a.target.facing !== 'down';
      if (a.mode === 'sitting' && a.target && !up) seated.set(`${a.target.x},${a.target.y}`, a);
      if (a.mode === 'activity' && a.activity === 'guitar' && a.target) this.guitarsPlayed.add(`${a.target.x - 1},${a.target.y}`);
    }
    const entities = model ? model.entities : new Map();
    // What the desks have earned, for their sprites (deskEarned).
    this.earnedTiers = this.deskTiers(model);
    // Quiet tasks: a desk with nobody at it (selectable by clicking the desk or its name tag).
    this.quietIds = new Set();
    for (const e of entities.values()) if (e.quiet && L.desks.has(e.id)) this.quietIds.add(e.id);
    // A new project's desk being carried in (behavior.js movers): its desks and chairs are not there
    // until the movers have put it in its place.
    const movers = office.movers ? office.movers() : [];
    const coming = new Set(movers.filter((m) => m.carrying).map((m) => m.teamId));
    const teamOf = (f) => f.teamId || (f.owner && L.desks.has(f.owner) ? L.desks.get(f.owner).teamId : null);
    // Furniture.
    for (const f of L.furniture) {
      if (FLAT_TYPES.has(f.type)) continue;
      if (coming.size && CARRIED_TYPES.has(f.type) && coming.has(teamOf(f))) continue;
      if (f.type === 'chair') {
        // The owner's chair is empty only while they are out (walking over to someone they answered).
        const sitter = seated.get(`${f.x},${f.y}`) || (f.me && !office.ownerWalk ? OWNER : null);
        const color = this.chairColor(f);
        if (sitter && f.facing === 'up' && this.camera) {
          // The group photo: turned round on the chair to face the camera, its back now behind them
          // (an office chair looks the same from either side; the rooms' chair from the front).
          items.push({ z: f.y * TILE + 1, draw: () => this.drawFurnitureAt({ ...f, type: f.shared ? 'officeChair' : 'chair', facing: 'down', color }, TILE / 2) });
        } else if (sitter && f.facing === 'up') {
          // Open plan: an office chair at a shared desk (its own sprites; the rooms keep theirs).
          items.push({ z: (f.y + 1) * TILE + 0.5, draw: () => this.drawFurnitureAt({ ...f, type: f.shared ? 'officeChairBack' : 'chairBack', color }, TILE / 2) });
        } else if (sitter && f.facing === 'down') {
          items.push({ z: f.y * TILE + 1, draw: () => this.drawFurnitureAt({ ...f, type: 'chairHigh', color }, TILE / 2) });
        } else {
          items.push({ z: (f.y + 1) * TILE - 4, draw: () => this.drawFurnitureAt({ ...f, type: f.shared ? 'officeChair' : 'chair', color }, TILE / 2) });
        }
        continue;
      }
      const owner = f.owner ? entities.get(f.owner) : f.me && f.type === 'bigDesk' ? OWNER : null; // the owner's laptop is on
      // A sofa (and a stool) is drawn behind the people sitting on it.
      // The buddies' bench goes under the lights of their places on it (same row).
      const z = f.type === 'sofa' ? f.y * TILE + 4 : f.type === 'stool' ? (f.y + 1) * TILE - 6 : f.type === 'buddyBench' ? (f.y + f.h) * TILE - 1 : (f.y + f.h) * TILE;
      items.push({ z, draw: () => this.drawFurniture(f, owner, office, tick) });
    }
    // Stools by desks that have specialists.
    for (const [id, d] of L.desks) {
      d.stools.forEach((s, i) => {
        const used = [...office.actors.values()].some((a) => a.target && a.target.kind === 'stool' && a.target.x === s.x && a.target.y === s.y && a.mode === 'sitting');
        if (used || this.hasWorkerFor(model, id, i)) items.push({ z: (s.y + 1) * TILE - 6, draw: () => this.drawFurnitureAt({ type: 'stool', x: s.x, y: s.y, w: 1, h: 1 }, s.half ? TILE / 2 : 0) });
      });
    }
    // The owner in their own office, and its glass front (open plan) in front of their desk.
    const me = L.me;
    if (me) {
      const out = office.ownerWalk; // out of the chair, walking over to someone they answered
      if (out) items.push({ z: out.y + FOOT, draw: () => this.drawOwnerWalk(out, state) });
      else items.push({ z: (me.seat.y + 1) * TILE - 1, draw: () => this.drawOwner(me, state) });
      if (me.open) items.push({ z: (me.door.y + 1) * TILE, draw: () => this.meGlassFront(me) });
    }
    // The office cat (decorative; not a person, never counted).
    const cat = office.cat;
    if (cat) items.push({ z: this.catZ(cat), draw: () => this.drawCat(cat, state) });
    // Its bowl, in front of it while it eats (its head down in the bowl).
    this.bowlRect = null;
    const bowl = cat && cat.bowl;
    if (bowl) items.push({ z: (bowl.y + 1) * TILE - 6, draw: () => this.drawCatBowl(bowl) });
    // A file just put down on a desk (cues.js), on the desk, under whoever sits in front of it.
    for (const [id, d] of office.drops || []) {
      if (d.at > state.now) continue; // still in the hand of whoever brings it
      const spot = this.deskSpots(id);
      if (spot) items.push({ z: spot.z + 0.5, draw: () => this.drawPaper(d.kind, spot.file.x, spot.file.y, Math.min(1, Math.max(0, (d.until - state.now) / 500))) });
    }
    // Afternoon tea (behavior.js, routines.js): the bag on the table, and the courier bringing it.
    const tea = office.tea;
    if (tea) items.push({ z: (tea.y + 1) * TILE + 0.5, draw: () => this.drawTeaBag(tea.x * TILE + 12, tea.y * TILE + 9, Boolean(state.santa)) });
    const courier = office.courier;
    if (courier && courier.sled && state.santa) {
      items.push({ z: courier.y + FOOT, draw: () => this.drawReindeer(courier, state) });
      items.push({ z: courier.sled.y + FOOT + 0.1, draw: () => this.drawSleigh(courier, state) });
    } else if (courier) items.push({ z: courier.y + FOOT, draw: () => this.drawCourier(courier, state) });
    // A new colleague's box on their desk (once they have put it down), and a cake on the desk of
    // whoever has their 100th day or an anniversary (newcomers.js).
    for (const id of state.boxes || []) {
      const a = office.actors.get(id);
      const spot = a && a.carry === 'box' ? null : this.deskSpots(id);
      if (spot) items.push({ z: spot.z + 0.4, draw: () => this.drawDeskThing('box', spot, 0) });
    }
    for (const id of state.birthdays || []) {
      const spot = this.deskSpots(id);
      if (spot) items.push({ z: spot.z + 0.4, draw: () => this.drawDeskThing('cake', spot, state.reduced ? 0 : tick) });
    }
    // Movers carrying a new project's desk in.
    for (const m of movers) items.push({ z: Math.max(...m.people.map((p) => p.y), 0) + FOOT + 0.5, draw: () => this.drawMovers(m, state) });
    // Characters.
    this.hits = [];
    for (const a of office.actors.values()) {
      const e = a.entity;
      if (a.mode === 'out') {
        // Out for lunch: not in the office (nothing of theirs to point at, tag or bubble).
        a.screenX = a.screenY = a.headY = null;
        a.spriteRect = a.iconRect = null;
        continue;
      }
      if (!e || (a.benched && !a.target)) continue; // a helper with no stool is not drawn anywhere
      const pos = this.actorPos(a);
      items.push({ z: pos.z, draw: () => this.drawActor(a, pos, state) });
    }
    // The lit area's outline and wash go on the floor, before the furniture and the people: whoever
    // stands on the line or sits by it is drawn over it, so it never crosses a face, the wash tints
    // the floor and not them, and the markers over heads, the name chips and the bubbles come later
    // still. The line runs just outside the area, where its own furniture does not reach, so it
    // stays in sight.
    if (this.lit.zone) {
      ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      this.drawLitArea();
      ctx.setTransform(k, 0, 0, k, 0, 0);
    }
    items.sort((p, q) => p.z - q.z);
    for (const it of items) it.draw();
    // The pointed-at or selected empty desk gets the same corner brackets as a seated person; so
    // does the whiteboard.
    for (const id of [state.hoverId, state.selectedId]) {
      const r = id === BOARD_ID ? this.boardRect : null;
      if (r) this.brackets(r.x - 2, r.y - 2, r.x + r.w + 1, r.y + r.h + 1, id === state.selectedId ? 0.9 : 0.75);
      if (!id || !this.quietIds.has(id)) continue;
      const d = L.desks.get(id);
      this.brackets(d.desk.x * TILE - 2, (d.desk.y - 1) * TILE + 4, (d.desk.x + d.desk.w) * TILE + 1, (d.seat.y + 1) * TILE - 2, id === state.selectedId ? 0.9 : 0.75);
    }

    // Overlays (icons above heads), drawn on top in pixel space.
    const overlays = [];
    for (const a of office.actors.values()) {
      if (!a.entity || a.mode === 'gone' || a.mode === 'out' || (a.benched && !a.target)) continue;
      overlays.push(a);
    }
    overlays.sort((p, q) => p.y - q.y);
    // Room plaques first (frame, then the name at screen resolution), so the markers above heads
    // are drawn over them: in compact rooms a waiting buddy's "?" sits where the plaque starts.
    this.drawPlaques(state);
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    this.drawPlaqueText();
    ctx.setTransform(k, 0, 0, k, 0, 0);
    for (const a of overlays) this.drawSmoke(a, state.now);
    for (const a of overlays) {
      a.iconRect = null;
      this.drawIcon(a, tick, state.now, xmas || state.party || Boolean(state.birthdays && state.birthdays.has(a.id))); // a hat on: the marker sits higher
    }
    for (const a of overlays) this.drawConfetti(a, state.now);
    for (const a of overlays) this.drawStuckSweat(a, state);
    if (cat) this.drawCatHearts(cat, tick, state);
    this.drawFolds(state);

    // Text layer at CSS resolution.
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    this.drawLabels(state);
    this.drawSentTags(state);
    this.drawLunchSigns(state);
    this.plateRects = this.platePeople ? this.drawNamePlates(state) : null;
    this.drawTagsAndBubbles(state);
    if (cat) this.drawMeow(cat, state);
    if (state.arrange && state.arrange.on) this.drawArrange(state);
  }

  chairColor(f) {
    const L = this.layout;
    const d = f.owner ? L.desks.get(f.owner) : null;
    // An empty chair at a shared desk (open plan) takes its project's colour too.
    const teamId = d ? d.teamId : f.teamId;
    if (!teamId) return this.theme.chair;
    const team = L.zones.find((z) => z.teamId === teamId);
    if (!team || team.kind === 'room') return this.theme.night ? '#5a4c62' : '#7a6a86';
    const palette = ['#5f7fa8', '#a8775f', '#6f9a72', '#9a6f8f', '#7a76b0', '#5f9a9a', '#9a915f'];
    return palette[(team.team.seed || 0) % palette.length];
  }

  /**
   * Helpers without a stool: a "+N" badge beside the head of whoever sits on the last stool (on
   * the outer side), or beside the desk when it has no stool. Amber or red when one of them is
   * waiting for the owner or hit an error. Hover and click use foldRects (world px).
   */
  drawFolds(state) {
    const L = this.layout;
    const ctx = this.ctx;
    this.foldRects = new Map();
    const folded = state.helpers && state.helpers.folded;
    if (!folded) return;
    for (const [pid, list] of folded) {
      const d = L.desks.get(pid);
      if (!d || !list.length) continue;
      const status = foldStatus(list);
      const badge = this.cache.get(`fold|${list.length}|${status || ''}|${this.theme.name}`, () => paintFoldBadge(list.length, status, this.theme));
      if (!badge) continue;
      const s = d.stools.length ? d.stools[d.stools.length - 1] : null;
      let x;
      let y;
      if (s && s.half) {
        // At a shared desk the heads either side are a neighbour's: at the helper's feet, clear
        // of the name tags of the row behind.
        x = s.x * TILE + TILE - badge.width / 2;
        y = (s.y + 1) * TILE - 6;
      } else if (s) {
        const outside = s.x >= d.desk.x + d.desk.w; // the stool is to the right of the desk
        const cx = s.x * TILE + TILE / 2;
        x = outside ? cx + 5 : cx - 5 - badge.width;
        y = s.y * TILE - 16;
      } else {
        x = (d.desk.x + d.desk.w) * TILE + 1;
        y = d.desk.y * TILE - badge.height - 2;
      }
      x = Math.round(Math.max(1, Math.min(L.w * TILE - badge.width - 1, x)));
      y = Math.round(Math.max(1, y));
      ctx.drawImage(badge, x, y);
      const r = { x, y, w: badge.width, h: badge.height };
      this.foldRects.set(pid, r);
      const marked = state.hoverId === 'fold:' + pid || list.some((w) => w.id === state.selectedId || w.id === state.hoverId);
      if (marked) this.brackets(x - 2, y - 2, x + badge.width + 1, y + badge.height + 1, 0.85);
    }
  }

  /** A "+N" badge (canvas CSS px) and where its tip points, for the hover card and scrolling. */
  foldBox(pid) {
    const r = this.foldRects && this.foldRects.get(pid);
    if (!r) return null;
    const s = this.scale;
    return { x: r.x * s, y: r.y * s, w: r.w * s, h: r.h * s };
  }

  foldAnchor(pid) {
    const b = this.foldBox(pid);
    return b ? { x: b.x + b.w / 2, y: b.y } : null;
  }

  hasWorkerFor(model, deskOwnerId, index) {
    if (!model) return false;
    let n = 0;
    for (const e of model.entities.values()) if (e.parentId === deskOwnerId) n++;
    return n > index;
  }

  drawFurnitureAt(f, dx) {
    const { meta, canvas } = this.furnitureSprite(f);
    if (!canvas) return null;
    const x = f.x * TILE + meta.ox + (dx || 0);
    const y = f.y * TILE + meta.oy;
    this.ctx.drawImage(canvas, x, y);
    return { meta, x, y };
  }

  drawFurniture(f, owner, office, tick) {
    let type = f.type;
    if (type === 'summaryBoard') return this.drawSummaryBoard(f);
    // The Spring Festival: the New Year table where the big tree stands in December, kumquat trees
    // by the front door.
    if (this.spring && !this.xmas) {
      if (type === 'treeSpot') type = 'newYearTable';
      else if (type === 'plant' && f.entrancePlant) type = 'kumquat';
    }
    if (this.xmas) {
      if (type === 'treeSpot') return this.drawBigTree(f, tick);
      // Little trees in the project areas' corners and along the games corner's and tea room's
      // walls; poinsettias where nobody sits in the main lounge and by the front door. The two
      // trees in each work area become little Christmas trees.
      if (f.corner && type === 'pottedTree') type = 'miniTree';
      else if (type === 'plantTall' && f.lounge) type = f.lounge !== 'main' && f.lounge !== 'mixed' && f.firstPlant ? 'miniTree' : 'poinsettia';
      else if (type === 'plant' && f.entrancePlant) type = 'poinsettia';
    }
    if (type === 'guitar' && this.guitarsPlayed && this.guitarsPlayed.has(`${f.x},${f.y}`)) type = 'guitarStand';
    const placed = this.drawFurnitureAt({ ...f, type, variant: f.variant || (f.owner ? hashStr(f.owner) : f.x * 31 + f.y), ...this.deskEarned(f) }, 0);
    if (!placed) return;
    const { meta, x, y } = placed;
    const ctx = this.ctx;
    const th = this.theme;
    if (f.lounge) this.drawLoungeBits(f, meta, x, y, tick);
    // A quiet desk: screen off, lamp off — whoever sat here went home.
    if (owner && owner.quiet) return;
    if (meta.screen && (f.type === 'desk' || f.type === 'bigDesk' || f.type === 'sharedPlace')) this.drawScreen(x + meta.screen.x, y + meta.screen.y, meta.screen.w, meta.screen.h, owner, office, tick);
    if (meta.screen2 && owner && owner.status !== 'offline') this.drawSideScreen(x + meta.screen2.x, y + meta.screen2.y, meta.screen2.w, meta.screen2.h);
    if (meta.led && owner) {
      const c = this.statusColor(owner, tick);
      if (c) {
        ctx.fillStyle = c;
        ctx.fillRect(x + meta.led.x, y + meta.led.y, 3, 3);
      }
    }
    if (meta.logo && owner) {
      const c = this.statusColor(owner, tick) || (th.night ? '#8d93a3' : '#aab0bc');
      ctx.fillStyle = c;
      ctx.fillRect(x + meta.logo.x, y + meta.logo.y, 3, 3);
      if (owner.status === 'running' || owner.status === 'awaiting' || owner.status === 'error') {
        ctx.globalAlpha = 0.35;
        ctx.fillRect(x + meta.logo.x - 1, y + meta.logo.y - 1, 5, 5);
        ctx.globalAlpha = 1;
      }
    }
    if (f.type === 'teaBar' && meta.steam && tick % 6 < 4) {
      ctx.fillStyle = th.night ? 'rgba(255,255,255,0.35)' : 'rgba(255,255,255,0.9)';
      const s = (tick >> 1) % 3;
      ctx.fillRect(x + meta.steam.x + (s === 1 ? 1 : 0), y + meta.steam.y - s, 1, 3);
      ctx.fillRect(x + meta.steam.x + 3, y + meta.steam.y - ((s + 1) % 3), 1, 3);
      ctx.fillRect(x + meta.steam.x + 1, y + meta.steam.y - 3 - s, 1, 2);
    }
    if (f.type === 'arcade' && meta.screen) {
      const cols = ['#c77dbb', '#7fc4c0', '#e7d27a', '#9b8fd0'];
      ctx.fillStyle = cols[(tick >> 2) % 4];
      ctx.fillRect(x + meta.screen.x + 2 + ((tick >> 1) % 10), y + meta.screen.y + 4, 3, 3);
      ctx.fillStyle = '#f6f3ea';
      ctx.fillRect(x + meta.screen.x + 1, y + meta.screen.y + 9, meta.screen.w - 2, 1);
      ctx.fillStyle = '#5d9c6a';
      ctx.fillRect(x + meta.screen.x + 3, y + meta.screen.y + 10, 2, 1);
    }
    if (f.type === 'lamp' && th.night && meta.glow) {
      ctx.fillStyle = 'rgba(255, 222, 160, 0.35)';
      ctx.fillRect(x + 6, y + 3, 12, 7);
    }

    if (f.type === 'vending' && th.night && meta.glow) {
      ctx.fillStyle = 'rgba(180, 215, 255, 0.10)';
      ctx.fillRect(x - 4, y + meta.glow.y + meta.glow.h, meta.glow.w + 20, 15);
    }
  }

  statusColor(e, tick) {
    const st = this.theme.status;
    switch (e.status) {
      case 'running':
        // Cindy's sidebar orange, breathing (never used for the amber "?" marker's shape).
        return tick % 12 < 8 ? st.live || st.running : mixHex(st.live || st.running, '#000000', 0.35);
      case 'awaiting':
        return tick % 8 < 5 ? st.awaiting : mixHex(st.awaiting, '#000000', 0.4);
      case 'error':
        return tick % 4 < 2 ? st.error : mixHex(st.error, '#000000', 0.45);
      case 'done':
        return st.done;
      default:
        return null;
    }
  }

  drawScreen(x, y, w, h, owner, office, tick) {
    const ctx = this.ctx;
    const th = this.theme;
    if (!owner || owner.status === 'offline') return;
    const st = th.status;
    const actor = office.actors.get(owner.id);
    const atDesk = actor && actor.mode === 'sitting' && actor.target && actor.target.kind === 'desk';
    if (owner.status === 'awaiting') {
      ctx.fillStyle = tick % 8 < 5 ? mixHex(st.awaiting, '#000000', 0.1) : mixHex(st.awaiting, '#000000', 0.4);
      ctx.fillRect(x, y, w, h);
      ctx.fillStyle = mixHex(st.awaiting, '#ffffff', 0.35);
      ctx.fillRect(x + 1, y + 1, w - 2, 1);
      return;
    }
    if (owner.status === 'error') {
      ctx.fillStyle = tick % 4 < 2 ? st.error : mixHex(st.error, '#000000', 0.45);
      ctx.fillRect(x, y, w, h);
      ctx.fillStyle = mixHex(st.error, '#ffffff', 0.3);
      ctx.fillRect(x + 1, y + 1, w - 2, 1);
      return;
    }
    if (owner.status === 'done') {
      // Done is the quietest attention state: a dark screen with a small check.
      ctx.fillStyle = th.night ? '#121722' : '#2a3140';
      ctx.fillRect(x, y, w, h);
      ctx.fillStyle = st.done;
      const cx = x + Math.floor(w / 2) - 4;
      const cy = y + Math.floor(h / 2);
      for (const [dx, dy] of [[0, 0], [1, 1], [2, 2], [3, 1], [4, 0], [5, -1], [6, -2], [7, -3]]) ctx.fillRect(cx + dx, cy + dy, 1, 2);
      return;
    }
    if (owner.status === 'running' && atDesk) {
      ctx.fillStyle = th.night ? '#16202e' : '#1d2433';
      ctx.fillRect(x, y, w, h);
      const phase = owner.phase;
      if (phase === 'testing') {
        const p = tick % 24;
        ctx.fillStyle = '#57c37f';
        ctx.fillRect(x + 2, y + 3, Math.min(w - 4, Math.floor((p / 24) * (w - 4)) + 1), 3);
        ctx.fillStyle = '#e0b04c';
        ctx.fillRect(x + 2, y + 8, Math.min(w - 4, ((p * 3) % (w - 4)) + 1), 1);
        return;
      }
      if (phase === 'reading-web') {
        ctx.fillStyle = '#e9f2ff';
        ctx.fillRect(x + 1, y + 1, w - 2, h - 2);
        ctx.fillStyle = st.running;
        ctx.fillRect(x + 1, y + 1, w - 2, 2);
        ctx.fillStyle = '#9aa6b8';
        ctx.fillRect(x + 3, y + 5 + ((tick >> 2) % 2), w - 9, 1);
        ctx.fillRect(x + 3, y + 8, w - 6, 1);
        ctx.fillRect(x + 3, y + 10, w - 11, 1);
        return;
      }
      if (phase === 'thinking') {
        ctx.fillStyle = '#7aa7e8';
        const d = (tick >> 1) % 4;
        for (let i = 0; i < 3; i++) if (i < d) ctx.fillRect(x + 4 + i * 5, y + Math.floor(h / 2) - 1, 2, 2);
        return;
      }
      // Code / text lines that grow and scroll.
      const colors = ['#7aa7e8', '#e0b04c', '#9ad1a8', '#d58ac0'];
      for (let i = 0; i < 4; i++) {
        const len = 3 + ((tick + i * 5 + owner.seed) % (w - 6));
        ctx.fillStyle = colors[(i + (tick >> 3)) % colors.length];
        ctx.fillRect(x + 2 + (i % 2) * 2, y + 2 + i * 3, Math.min(len, w - 5), 1);
      }
      return;
    }
    // Away from the desk (idle, or walking): a calm screensaver.
    ctx.fillStyle = th.night ? '#121722' : '#2a3140';
    ctx.fillRect(x, y, w, h);
    ctx.fillStyle = th.night ? '#3d4b66' : '#5c6b86';
    const sx = (tick >> 2) % (w - 3);
    ctx.fillRect(x + 1 + sx, y + 1 + ((tick >> 3) % (h - 3)), 2, 2);
  }

  /**
   * A project's second screen (furniture.js sideMonitor, 50 tasks done) while whoever works there is
   * in: a page of notes, a heading and a few lines, on a dark screen. It never changes: the first
   * screen says how the work goes, this one is the desk's (and nothing moves in reduced motion).
   */
  drawSideScreen(x, y, w, h) {
    const ctx = this.ctx;
    const th = this.theme;
    ctx.fillStyle = th.night ? '#16202e' : '#1d2433';
    ctx.fillRect(x, y, w, h);
    const soft = th.night ? '#6f7a8d' : '#9aa6b8';
    for (const [dx, dy, len, c] of [[1, 1, 4, '#7aa7e8'], [1, 3, 3, soft], [1, 5, 4, soft], [2, 7, 3, '#9ad1a8'], [1, 9, 3, soft]]) {
      if (dy >= h - 1) break;
      ctx.fillStyle = c;
      ctx.fillRect(x + dx, y + dy, Math.min(len, w - dx - 1), 1);
    }
  }

  /** December: the big tree with presents in the lounge corner; lights twinkle, the star glows. */
  drawBigTree(f, tick) {
    const ctx = this.ctx;
    const tree = this.drawFurnitureAt({ ...f, type: 'bigTree' }, 0);
    if (tree && tree.meta.lights) {
      tree.meta.lights.forEach(([lx, ly], i) => {
        if ((i + (tick >> 3)) % 4) return;
        ctx.fillStyle = '#fff6d0';
        ctx.fillRect(tree.x + lx - 1, tree.y + ly - 1, 2, 2);
      });
      const st = tree.meta.star;
      ctx.fillStyle = (tick >> 3) % 2 ? '#fffbe6' : '#ffe680';
      ctx.fillRect(tree.x + st.x - 1, tree.y + st.y - 1, 2, 2);
      if (this.theme.night) {
        ctx.fillStyle = 'rgba(255, 226, 140, 0.22)';
        for (let k = -4; k <= 4; k++) ctx.fillRect(tree.x + st.x - (4 - Math.abs(k)), tree.y + st.y + k, (4 - Math.abs(k)) * 2 + 1, 1);
      }
    }
    this.drawFurnitureAt({ ...f, type: 'presentsPile' }, 0);
  }

  /**
   * The day's summary whiteboard: the board, then what is written on it in the page's font at the
   * office's scale (crisp at any pixel ratio): the title underlined, today's done and errors side by
   * side, who was busiest and who has waited longest, a long name cut short. The words come ready from
   * the page (this.board: { title, counts: [{ label, value, tone }] ×2, lines: [{ label, value }] ×2 });
   * without them there is no board. Where it is drawn is kept for clicks (hitTest) and the hover card.
   */
  drawSummaryBoard(f) {
    const b = this.board;
    if (!b) return;
    const placed = this.drawFurnitureAt(f, 0);
    if (!placed) return;
    const { meta, x, y } = placed;
    const ctx = this.ctx;
    this.boardRect = { x, y, w: meta.buf.w, h: meta.buf.h };
    const fx = x + meta.face.x + 4;
    const fw = meta.face.w - 8;
    const top = y + meta.face.y;
    const ink = '#2b2d35';
    const soft = '#666a74';
    const tone = { done: '#1b7a44', error: '#c42a3a', stuck: '#a5621a', pets: '#c2507a' };
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    if (b.countdown) return this.drawCountdownBoard(b.countdown, fx, fw, top);
    ctx.font = BOARD_TITLE_FONT;
    const title = fitText(ctx, String(b.title || ''), fw - (meta.note ? meta.note.w + 6 : 0));
    ctx.fillStyle = '#2f5fb8';
    ctx.fillText(title, fx, top + 7);
    ctx.fillRect(fx, top + 12, Math.min(fw, Math.ceil(ctx.measureText(title).width)), 1);
    // The counts, two to a row, each in half of the board: done and errors; then perhaps stuck and
    // the cat petted today, the rows a little closer so the two lines below still fit.
    const counts = (b.counts || []).slice(0, 4);
    const step = counts.length > 2 ? 8.5 : 9.5;
    const first = counts.length > 2 ? 19.5 : 21;
    counts.forEach((c, i) => {
      const cx = fx + ((i % 2) * fw) / 2;
      const cy = top + first + Math.floor(i / 2) * step;
      // The label takes what its number leaves of the half ("可能卡住" fits beside a digit or two).
      ctx.font = BOARD_VALUE_FONT;
      const vw = Math.ceil(ctx.measureText(String(c.value ?? '')).width);
      ctx.font = BOARD_FONT;
      ctx.fillStyle = soft;
      const label = fitText(ctx, String(c.label || ''), fw / 2 - Math.max(9, vw) - 5);
      ctx.fillText(label, cx, cy);
      const lw = ctx.measureText(label).width + 3;
      ctx.font = BOARD_VALUE_FONT;
      ctx.fillStyle = tone[c.tone] || soft;
      ctx.fillText(fitText(ctx, String(c.value ?? ''), fw / 2 - lw - 2), cx + lw, cy);
    });
    // Busiest, waited longest: the label, then the name cut to what is left of the line.
    const linesAt = first + Math.ceil(counts.length / 2) * step;
    (b.lines || []).slice(0, 2).forEach((l, i) => {
      const ly = top + linesAt + i * step;
      ctx.font = BOARD_FONT;
      ctx.fillStyle = soft;
      const label = fitText(ctx, String(l.label || ''), fw / 2);
      ctx.fillText(label, fx, ly);
      const lw = ctx.measureText(label).width + 3;
      ctx.font = BOARD_VALUE_FONT;
      ctx.fillStyle = ink;
      ctx.fillText(fitText(ctx, String(l.value ?? ''), fw - lw), fx + lw, ly);
    });
  }

  /**
   * New Year's Eve: the same board, written over as a countdown: what it counts to (「离 2027 年还有」),
   * how long is left in big red figures, today's done and errors small at the foot, a few confetti
   * dots. The words come ready from the page (app.js: { title, big, foot }); clicking it still
   * opens the day.
   */
  drawCountdownBoard(c, fx, fw, top) {
    const ctx = this.ctx;
    ctx.font = BOARD_TITLE_FONT;
    ctx.fillStyle = '#2f5fb8';
    const title = fitText(ctx, String(c.title || ''), fw - 12);
    ctx.fillText(title, fx, top + 7);
    ctx.fillRect(fx, top + 12, Math.min(fw, Math.ceil(ctx.measureText(title).width)), 1);
    ctx.textAlign = 'center';
    // With a second line at the foot (perhaps stuck and the cat petted today, §30), all a little higher.
    const two = Boolean(c.foot2);
    ctx.font = BOARD_COUNT_FONT;
    ctx.fillStyle = '#c42a3a';
    ctx.fillText(fitText(ctx, String(c.big || ''), fw), fx + fw / 2, top + (two ? 23 : 25));
    ctx.font = BOARD_FONT;
    ctx.fillStyle = '#666a74';
    ctx.fillText(fitText(ctx, String(c.foot || ''), fw), fx + fw / 2, top + (two ? 36 : 40));
    if (two) ctx.fillText(fitText(ctx, String(c.foot2), fw), fx + fw / 2, top + 45);
    ctx.textAlign = 'left';
    for (const [dx, dy, col] of [[-1, 18, '#ff5a5f'], [fw - 2, 17, '#ffd447'], [2, 34, '#5ad1ff'], [fw - 5, 33, '#7dff8a'], [fw / 2 - 30, 16, '#ff7ad9'], [fw / 2 + (two ? 31 : 28), two ? 30 : 34, '#b48cff']]) {
      ctx.fillStyle = col;
      ctx.fillRect(Math.round(fx + dx), Math.round(top + dy), 2, 2);
    }
  }

  /**
   * New Year: fireworks in the sky outside the north windows, drawn every frame in the panes of the
   * glass (windowLayer's viewPanes, as the snow is, which falls in front of them): a rocket climbing
   * from the street with a short trail, then a ring of sparks in one or two colours that opens fast,
   * droops and fades, with a flash at its heart as it bursts. newyear.js says when, where and how
   * many. Reduced motion: a few bursts standing still at full bloom, nothing climbing, falling or
   * flashing.
   */
  drawFireworks(now, level, reduced) {
    const v = this.viewPanes;
    if (!v || !v.panes.length) return;
    const list = reduced ? fireworksStill(v.w, level) : fireworksAt(now / 1000, v.w, level);
    if (!list.length) return;
    const ctx = this.ctx;
    const h = v.bottom - v.top;
    ctx.save();
    ctx.beginPath();
    for (const p of v.panes) ctx.rect(p.x, p.y, p.w, p.h);
    ctx.clip();
    for (const b of list) {
      const bx = Math.round(b.x);
      const by = Math.round(v.top + b.y * h);
      if (b.age < FW_RISE) {
        const u = b.age / FW_RISE;
        const y = Math.round(v.bottom - (v.bottom - by) * (1 - (1 - u) * (1 - u)));
        ctx.globalAlpha = 0.45;
        ctx.fillStyle = b.colour;
        ctx.fillRect(bx, y + 1, 1, 3);
        ctx.globalAlpha = 1;
        ctx.fillStyle = '#fff8e0';
        ctx.fillRect(bx, y, 1, 1);
        continue;
      }
      const u = (b.age - FW_RISE) / FW_BLOOM; // 0 as it bursts → 1 gone
      const r = b.size * (1 - Math.pow(1 - Math.min(1, u * 1.8), 3));
      const drop = 7 * u * u;
      const s = u < 0.65 ? 2 : 1;
      const fade = u < 0.6 ? 1 : Math.max(0, 1 - (u - 0.6) / 0.4);
      // A soft glow lighting the sky round it as it opens (a still burst keeps a faint one).
      const glow = reduced ? 0.08 : u < 0.3 ? 0.16 * (1 - u / 0.3) : 0;
      if (glow > 0) {
        ctx.globalAlpha = glow;
        pxCircle(ctx, bx, by, Math.round(r * 1.15) + 2, b.colour);
      }
      ctx.globalAlpha = fade;
      for (let i = 0; i < b.sparks; i++) {
        const a = b.spin + (i / b.sparks) * Math.PI * 2;
        ctx.fillStyle = b.colour;
        ctx.fillRect(Math.round(bx + Math.cos(a) * r), Math.round(by + Math.sin(a) * r * 0.85 + drop), s, s);
        // An inner ring in the second colour, turned half a step, and the trails back to the heart.
        if (u < 0.7) {
          ctx.fillStyle = b.colour2;
          const a2 = a + Math.PI / b.sparks;
          ctx.fillRect(Math.round(bx + Math.cos(a2) * r * 0.55), Math.round(by + Math.sin(a2) * r * 0.47 + drop * 0.8), 1, 1);
        }
        if (u < 0.45) {
          ctx.fillStyle = b.colour;
          ctx.fillRect(Math.round(bx + Math.cos(a) * r * 0.78), Math.round(by + Math.sin(a) * r * 0.66 + drop * 0.9), 1, 1);
        }
      }
      if (u < 0.12 && !reduced) {
        ctx.globalAlpha = 1;
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(bx - 1, by - 1, 3, 3);
      }
    }
    ctx.globalAlpha = 1;
    ctx.restore();
  }

  /**
   * New Year's Day: over the front door, where the Spring Festival's gate stands in its days (never
   * the same day: they begin on 7 January at the earliest, newyear.test.js), two slim poles and a red
   * banner between them with the new year in gold digits and a star either side, a string of little
   * flags above it.
   */
  drawNewYearBanner(year) {
    const d = this.layout.door;
    if (!d) return;
    const th = this.theme;
    const ctx = this.ctx;
    const gx0 = (d.x - 1) * TILE;
    const gx1 = (d.x + d.w + 1) * TILE;
    const top = (d.y - 1) * TILE - 6;
    const base = d.y * TILE + 17; // the foot of the wall strip
    const red = th.night ? '#c9232c' : '#d4252f';
    for (const px of [gx0 + 2, gx1 - 5]) {
      ctx.fillStyle = th.outline;
      ctx.fillRect(px - 1, top - 6, 5, base - top + 6);
      ctx.fillStyle = th.night ? '#b8953f' : '#d9b04a';
      ctx.fillRect(px, top - 5, 3, base - top + 4);
      ctx.fillStyle = FESTIVE_EDGE;
      ctx.fillRect(px, top - 7, 3, 2);
    }
    // Little flags on a string from pole to pole.
    const flags = ['#ff5a5f', '#ffd447', '#5ad1ff', '#7dff8a', '#ff7ad9'];
    ctx.fillStyle = th.night ? 'rgba(255,255,255,0.4)' : 'rgba(60,50,40,0.5)';
    ctx.fillRect(gx0 + 5, top - 4, gx1 - gx0 - 10, 1);
    for (let x = gx0 + 9, i = 0; x < gx1 - 10; x += 8, i++) {
      ctx.fillStyle = flags[i % flags.length];
      ctx.fillRect(x, top - 3, 5, 1);
      ctx.fillRect(x + 1, top - 2, 3, 1);
      ctx.fillRect(x + 2, top - 1, 1, 1);
    }
    // The banner, its gold hems, the year and two stars.
    const bx = gx0 + 6;
    const bw = gx1 - gx0 - 12;
    const bh = 22;
    ctx.fillStyle = th.outline;
    ctx.fillRect(bx - 1, top, bw + 2, bh + 2);
    ctx.fillStyle = red;
    ctx.fillRect(bx, top + 1, bw, bh);
    ctx.fillStyle = FESTIVE_EDGE;
    ctx.fillRect(bx, top + 1, bw, 1);
    ctx.fillRect(bx, top + bh, bw, 1);
    const digits = this.cache.get(`nyYear|${year}`, () => paintDigits(String(year)));
    if (digits) ctx.drawImage(digits, Math.round(bx + (bw - digits.width * 2) / 2), top + 3, digits.width * 2, digits.height * 2);
    for (const sx of [bx + 5, bx + bw - 10]) {
      ctx.fillStyle = FESTIVE_EDGE;
      ctx.fillRect(sx + 2, top + 8, 1, 5);
      ctx.fillRect(sx, top + 10, 5, 1);
      ctx.fillRect(sx + 1, top + 9, 3, 3);
    }
  }

  /**
   * The Spring Festival on the walls and at the doors, drawn every frame over the background and the
   * window, under everything that stands in the office: red lanterns along the north wall (open
   * plan: in front of the glass, one at every pier and one near each end, a paper-cut in the middle
   * of each bay; rooms style: a string along the thin outer wall, over each buddy's plaque and along
   * each lounge's wall); at the front door a gate, couplets on its posts and the banner across the
   * top, the fu sign upside down in the middle (福到了) and a lantern either side; in the rooms style
   * small couplets either side of each room's door and a fu sign in the doorway. The year goods and
   * the scarves are drawn with the furniture and the people.
   */
  drawSpring() {
    const L = this.layout;
    const th = this.theme;
    const ctx = this.ctx;
    const big = this.cache.get(`lantern|1|${th.name}`, () => paintLantern(th, true));
    const small = this.cache.get(`lantern|0|${th.name}`, () => paintLantern(th, false));
    const cordCol = th.night ? '#a8987f' : '#6b5d4f';
    const hang = (sprite, cx, y0, y1) => {
      // A cord from y0 down to the lantern's top at y1; at night a warm glow round it.
      ctx.fillStyle = cordCol;
      ctx.fillRect(cx, y0, 1, Math.max(0, y1 - y0));
      if (th.night) {
        pxCircle(ctx, cx, y1 + (sprite.height >> 1), Math.round(sprite.width * 0.9), 'rgba(255, 96, 64, 0.09)');
        pxCircle(ctx, cx, y1 + (sprite.height >> 1), Math.round(sprite.width * 0.6), 'rgba(255, 150, 96, 0.10)');
      }
      ctx.drawImage(sprite, cx - (sprite.width >> 1), y1);
    };
    const open = L.style === 'open';
    if (L.windows && L.windows.length) {
      // The glass wall (render.js windowLayer: the glass from y 13, its frame's top edge at 9).
      const bays = L.windows.map((w, i) => ({ px: Math.round(w.x * TILE), pe: Math.round((i < L.windows.length - 1 ? L.windows[i + 1].x : w.x + w.w) * TILE) }));
      const cut = this.cache.get(`papercut|${th.name}`, () => paintPaperCut(th));
      for (const b of bays) ctx.drawImage(cut, Math.round((b.px + b.pe) / 2) - 9, 44);
      for (const cx of [bays[0].px + 20, ...bays.slice(1).map((b) => b.px), bays[bays.length - 1].pe - 20]) hang(big, cx, 9, 13);
    } else {
      // The thin outer wall: a red cord along it, small lanterns along the cord.
      ctx.fillStyle = '#b3262e';
      ctx.fillRect(6, 7, L.w * TILE - 12, 1);
      for (let x = 30; x < L.w * TILE - 24; x += 36) hang(small, x, 8, 8);
    }
    const couplets = [];
    if (!open) {
      for (const z of L.zones) {
        if (z.kind !== 'room') continue;
        // A string across the top of the room's wall, over its plaque (which starts 15 px down).
        ctx.fillStyle = '#b3262e';
        ctx.fillRect(z.x * TILE + 4, z.y * TILE + 2, z.w * TILE - 8, 1);
        for (let x = z.x * TILE + 14; x < (z.x + z.w) * TILE - 8; x += 28) hang(small, x, z.y * TILE + 3, z.y * TILE + 3);
        const doors = L.furniture.filter((f) => f.type === 'roomDoor' && f.x >= z.x && f.x < z.x + z.w && f.y >= z.y && f.y < z.y + z.h);
        if (!doors.length) continue;
        const left = Math.min(...doors.map((f) => f.x)) * TILE;
        const right = (Math.max(...doors.map((f) => f.x)) + 1) * TILE;
        const dy = doors[0].y * TILE;
        const strip = this.cache.get(`couplet|6|18|m|${th.name}`, () => paintCouplet(th, 6, 18, true));
        ctx.drawImage(strip, left - strip.width - 1, dy - 1);
        ctx.drawImage(strip, right + 1, dy - 1);
        couplets.push({ fu: { cx: (left + right) / 2, y: dy + 2, size: 11 } });
      }
      for (const z of L.lounges || []) {
        // Along the lounge's wall, where December's bunting hangs.
        const x0 = (z.x + 1) * TILE + 6;
        const x1 = (z.x + z.w - 1) * TILE - 6;
        ctx.fillStyle = '#b3262e';
        ctx.fillRect(x0, z.y * TILE + 9, x1 - x0, 1);
        for (let x = x0 + 14; x < x1 - 8; x += 32) hang(small, x, z.y * TILE + 10, z.y * TILE + 10);
      }
    }
    // The front door: two posts with couplets from the wall up to a beam across the row in front of
    // the door, the banner on the beam, the fu sign and a lantern either side hanging from it.
    const d = L.door;
    if (d) {
      const gx0 = (d.x - 1) * TILE;
      const gx1 = (d.x + d.w + 1) * TILE;
      const beamY = (d.y - 1) * TILE - 10;
      const postTop = beamY + 12;
      const postH = d.y * TILE + 17 - postTop;
      const wood = th.night ? '#4a2a22' : '#6e3a2c';
      const post = this.cache.get(`couplet|10|${postH}|${th.name}`, () => paintCouplet(th, 10, postH, false));
      ctx.drawImage(post, gx0, postTop);
      ctx.drawImage(post, gx1 - 10, postTop);
      ctx.fillStyle = th.outline;
      ctx.fillRect(gx0 - 1, beamY - 1, gx1 - gx0 + 2, 14);
      ctx.fillStyle = wood;
      ctx.fillRect(gx0, beamY, gx1 - gx0, 12);
      ctx.fillStyle = mixHex(wood, '#ffffff', 0.25);
      ctx.fillRect(gx0, beamY, gx1 - gx0, 1);
      const cx = (gx0 + gx1) / 2;
      ctx.fillStyle = FESTIVE_EDGE;
      ctx.fillRect(cx - 23, beamY + 1, 46, 10);
      ctx.fillStyle = th.night ? '#c9232c' : '#d4252f';
      ctx.fillRect(cx - 22, beamY + 2, 44, 8);
      hang(big, gx0 + 22, postTop, postTop + 2);
      hang(big, gx1 - 22, postTop, postTop + 2);
      couplets.push({
        right: { x: gx1 - 5, y: postTop + 6, text: '春回大地' },
        left: { x: gx0 + 5, y: postTop + 6, text: '福满人间' },
        banner: { x: cx, y: beamY + 6, text: '万象更新' },
        fu: { cx, y: postTop + 3, size: 19, cord: postTop },
      });
    }
    // The fu signs, and every character: in the page's font at the office's scale (crisp).
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const c of couplets) {
      ctx.fillStyle = '#1f1410';
      ctx.font = COUPLET_FONT;
      for (const side of [c.right, c.left]) if (side) [...side.text].forEach((ch, i) => ctx.fillText(ch, side.x, side.y + i * 9 + 0.5));
      if (c.banner) [...c.banner.text].forEach((ch, i) => ctx.fillText(ch, c.banner.x + (i - 1.5) * 10, c.banner.y + 0.5));
      const fu = c.fu;
      const sign = this.cache.get(`fu|${fu.size}|${th.name}`, () => paintFuSign(th, fu.size));
      if (fu.cord != null) {
        ctx.fillStyle = cordCol;
        ctx.fillRect(Math.round(fu.cx), fu.cord, 1, fu.y - fu.cord);
      }
      const sx = Math.round(fu.cx - sign.width / 2);
      ctx.drawImage(sign, sx, fu.y);
      // Upside down: the luck has arrived (倒 sounds like 到).
      ctx.save();
      ctx.translate(sx + sign.width / 2, fu.y + sign.height / 2);
      ctx.rotate(Math.PI);
      ctx.fillStyle = FESTIVE_EDGE;
      ctx.font = fu.size >= 19 ? FU_FONT : FU_FONT_SM;
      ctx.fillText('福', 0, 0.5);
      ctx.restore();
    }
    ctx.textAlign = 'left';
  }

  /** Steam over cups, the fire, fish in the tank, a spinning record; stockings in December. */
  drawLoungeBits(f, meta, x, y, tick) {
    const ctx = this.ctx;
    const th = this.theme;
    const steam = (sx, sy, k) => {
      if ((tick + k * 3) % 6 >= 4) return;
      ctx.fillStyle = th.night ? 'rgba(255,255,255,0.35)' : 'rgba(255,255,255,0.9)';
      const s = ((tick >> 1) + k) % 3;
      ctx.fillRect(sx + (s === 1 ? 1 : 0), sy - s - 2, 1, 3);
      ctx.fillRect(sx + 2, sy - ((s + 1) % 3) - 3, 1, 2);
    };
    if (f.type === 'coffeeBar') {
      if (meta.steam) steam(x + meta.steam.x + 1, y + meta.steam.y, 0);
      if (meta.steam2) steam(x + meta.steam2.x + 1, y + meta.steam2.y, 1);
      if (this.xmas) {
        // Two candy canes standing in a mug on the counter.
        const mx = x + 44;
        const my = y + 9;
        ctx.fillStyle = th.outline;
        ctx.fillRect(mx - 1, my + 4, 8, 7);
        ctx.fillStyle = '#7d8696';
        ctx.fillRect(mx, my + 5, 6, 5);
        ctx.fillStyle = mixHex('#7d8696', '#ffffff', 0.3);
        ctx.fillRect(mx, my + 5, 6, 1);
        for (const [cx, hookRight] of [[mx + 1, false], [mx + 3, true]]) {
          ctx.fillStyle = th.outline;
          ctx.fillRect(cx - 1, my - 4, 4, 9);
          ctx.fillRect(hookRight ? cx : cx - 3, my - 6, 5, 3);
          ctx.fillStyle = '#fbf8f2';
          ctx.fillRect(cx, my - 3, 2, 8);
          ctx.fillRect(hookRight ? cx + 1 : cx - 2, my - 5, 3, 1);
          ctx.fillRect(hookRight ? cx + 3 : cx - 2, my - 4, 1, 1);
          ctx.fillStyle = '#b3333a';
          for (let k = 0; k < 8; k += 3) ctx.fillRect(cx, my - 3 + k, 2, 1);
          ctx.fillRect(hookRight ? cx + 2 : cx - 1, my - 5, 1, 1);
        }
      }
    } else if (f.type === 'fireplace' && meta.fire) {
      const { x: fx, y: fy, w: fw, h: fh } = meta.fire;
      const cols = ['#e0532f', '#f08a2c', '#f6b23a', '#fbe07a'];
      for (let i = 0; i < fw; i += 2) {
        const hgt = Math.max(2, Math.round(fh * (0.45 + 0.4 * Math.abs(Math.sin((i + tick * 1.7) * 0.55)) + 0.15 * Math.sin(i * 1.3 + tick))));
        for (let k = 0; k < 4; k++) {
          const hh = Math.round(hgt * (1 - k * 0.24));
          if (hh <= 0) continue;
          ctx.fillStyle = cols[k];
          ctx.fillRect(x + fx + i + (k > 1 ? 0 : 0), y + fy + fh - hh, 2, hh);
        }
      }
      if (th.night) {
        // A warm pool of light on the floor in front of the fire (stepped, no blur).
        const flick = (tick >> 2) % 3 === 0 ? 1 : 0;
        ctx.globalAlpha = 0.07;
        pxEllipse(ctx, x + 36, y + 58, 40 + flick, 12, '#ffa04a');
        ctx.globalAlpha = 0.08;
        pxEllipse(ctx, x + 36, y + 56, 26, 8, '#ffb460');
        ctx.globalAlpha = 1;
      }
      if (this.xmas && meta.mantel) {
        // A garland along the mantel and three stockings hanging from it.
        ctx.fillStyle = th.night ? '#2f6a44' : '#3a7d50';
        ctx.fillRect(x + meta.mantel.x + 2, y + meta.mantel.y, meta.mantel.w - 4, 2);
        ctx.fillStyle = '#b3333a';
        for (let k = meta.mantel.x + 6; k < meta.mantel.x + meta.mantel.w - 4; k += 9) ctx.fillRect(x + k, y + meta.mantel.y, 2, 2);
        const socks = ['#a3242c', '#2f7a4a', '#a3242c'];
        [14, 33, 52].forEach((sx, i) => {
          const X = x + sx;
          const Y = y + meta.mantel.y + 1;
          ctx.fillStyle = th.outline;
          ctx.fillRect(X - 1, Y, 8, 12);
          ctx.fillRect(X + 2, Y + 8, 7, 5);
          ctx.fillStyle = socks[i];
          ctx.fillRect(X, Y + 3, 6, 8);
          ctx.fillRect(X + 3, Y + 8, 5, 4);
          ctx.fillStyle = '#fbf8f2';
          ctx.fillRect(X, Y + 1, 6, 2);
          ctx.fillRect(X + 6, Y + 10, 2, 2);
        });
      }
    } else if (f.type === 'fishTank' && meta.water) {
      const w = meta.water;
      const fish = [['#f08a2c', 1, 0], ['#f2cf4a', 2, 6], ['#e8607a', 1, 11]];
      fish.forEach(([c, sp, oy], i) => {
        const span = w.w + 6;
        const p = (tick * sp + i * 23 + f.x * 7) % (span * 2);
        const right = p < span;
        const fx = right ? p - 3 : span * 2 - p - 3;
        const fy = w.y + 2 + oy + (((tick >> 2) + i) % 2);
        if (fx < 0 || fx > w.w - 4) return;
        ctx.fillStyle = c;
        ctx.fillRect(x + w.x + fx, y + fy, 3, 2);
        ctx.fillRect(x + w.x + fx + (right ? -1 : 3), y + fy, 1, 2);
      });
      ctx.fillStyle = 'rgba(255,255,255,0.75)';
      const by = (tick >> 1) % w.h;
      ctx.fillRect(x + w.x + w.w - 8, y + w.y + w.h - by, 1, 1);
    } else if (f.type === 'recordPlayer' && meta.platter) {
      const ring = [[-3, 0], [-2, -1], [0, -1], [2, -1], [3, 0], [2, 1], [0, 1], [-2, 1]];
      const [dx, dy] = ring[(tick >> 1) % ring.length];
      ctx.fillStyle = 'rgba(255,255,255,0.55)';
      ctx.fillRect(x + meta.platter.x + dx, y + meta.platter.y + dy, 1, 1);
    }
  }

  /** December: a few bulbs dim and brighten again (slow; steady with reduced motion). */
  drawTwinkle(tick) {
    if (tick < 0 || !this.bulbs) return;
    const ctx = this.ctx;
    for (const b of this.bulbs) {
      if ((b.i * 7 + (tick >> 3)) % 5) continue;
      ctx.fillStyle = mixHex(b.c, '#000000', 0.45);
      ctx.fillRect(b.x, b.y, 2, 3);
    }
  }



  /** Where an actor is drawn: feet position in world px plus its depth key. */
  actorPos(a) {
    const L = this.layout;
    if (a.cue && (a.cue.kind === 'wave' || a.cue.kind === 'clap') && a.mode === 'sitting' && a.target) return this.standPos(a);
    let x = a.x;
    let y = a.y;
    let z = a.y + FOOT;
    if (a.mode === 'sitting' && a.target) {
      if (a.target.kind === 'desk') {
        const d = L.desks.get(a.id);
        if (d) {
          x = d.desk.x * TILE + TILE;
          if (d.facing === 'up') {
            y = d.seat.y * TILE + TILE / 2 + SIT_UP_DY + (this.camera ? TURNED_DY[L.style === 'rooms' ? 'rooms' : 'open'] : 0);
            z = (d.seat.y + 1) * TILE;
          } else {
            y = d.seat.y * TILE + TILE / 2 + SIT_DOWN_DY;
            z = (d.seat.y + 1) * TILE - 1;
          }
        }
      } else if (a.target.kind === 'stool') {
        // A stool between two chairs at a shared desk stands half a tile right of its tile.
        if (a.target.half) x = a.target.x * TILE + TILE;
        y = a.target.y * TILE + TILE / 2 - 4;
        z = (a.target.y + 1) * TILE - 3;
      }
    } else if (a.mode === 'activity' && a.target && a.target.sit) {
      y -= 1; // on the sofa cushion, in front of its back
    } else if (a.mode === 'activity' && a.activity === 'nap') {
      y -= 4;
      z = a.y + 13;
    }
    // Making way for the owner walking past (behavior.js yieldFor): a little aside, same depth.
    const off = this.office && typeof this.office.yieldFor === 'function' ? this.office.yieldFor(a) : null;
    if (off) {
      x += off.x;
      y += off.y;
    }
    return { x: Math.round(x), y: Math.round(y), z };
  }

  /**
   * Where someone who got up from their seat to wave at you (or to clap) stands, facing you: in front of their
   * chair, behind their own desk (a buddy), or by their stool. Feet and depth as actorPos.
   */
  standPos(a) {
    const t = a.target;
    const d = t.kind === 'desk' ? this.layout.desks.get(a.id) : null;
    if (d && d.facing === 'down') return { x: d.desk.x * TILE + TILE, y: d.seat.y * TILE + TILE / 2 - 2, z: (d.seat.y + 1) * TILE - 1 };
    const x = d ? d.desk.x * TILE + TILE : t.x * TILE + (t.half ? TILE : TILE / 2);
    const y = (d ? d.seat.y : t.y) * TILE + TILE / 2 + 3;
    return { x, y, z: y + FOOT };
  }

  /** Whether someone is drawn with a custom picture in this pose (custom.js), not code-drawn. */
  wearsLook(e, p) {
    return Boolean(this.customPose(e, p.pose, p.facing, p.frame));
  }

  /**
   * The pose for a scene (cueOf) over the one poseOf gives: { pose, facing, frame, stand, dx, dy,
   * marks }. `stand`: up from their seat (standPos). A custom look has no pictures for these
   * (custom.js keeps the template's 28): it keeps a picture it has and moves instead (dx/dy) — a hop
   * while waving, rising for the stretch, a wiggle when it failed — with `marks` drawn by its head.
   * Null: the usual pose.
   */
  cuePose(a, cue, base, tick, now) {
    const sitting = a.mode === 'sitting' && a.target;
    const desk = sitting && a.target.kind === 'desk' ? (a.target.facing === 'down' ? 'down' : 'up') : null;
    const own = this.wearsLook(a.entity, base);
    if (cue.kind === 'wave') {
      const beat = Math.floor(tick / 3);
      if (own) return { pose: 'stand', facing: 'down', frame: 0, stand: Boolean(sitting), dy: beat & 1 ? -2 : 0, marks: 'wave', beat };
      return { pose: 'wave', facing: 'down', frame: beat & 3, stand: Boolean(sitting) };
    }
    if (cue.kind === 'clap') {
      // Up on their feet, facing the room, clapping for a new colleague (newcomers.js); a custom
      // look bobs with each clap, little lines either side of it.
      const beat = tick >> 1;
      if (own) return { pose: 'stand', facing: 'down', frame: 0, stand: Boolean(sitting), dy: beat & 1 ? -1 : 0, marks: 'clap', beat };
      return { pose: 'clap', facing: 'down', frame: beat & 1, stand: Boolean(sitting) };
    }
    const p = clamp((now - cue.at) / MOMENT_MS, 0, 1);
    if (cue.kind === 'cheer') {
      // Arms going up, up (a little bob), coming down; a custom look rises and settles.
      const frame = p < 0.2 ? 0 : p < 0.8 ? 1 + (Math.floor(p * 10) & 1) : 3;
      const rise = p >= 0.2 && p < 0.8 ? -2 : 0;
      if (desk) return own ? { ...base, frame: 0, dy: rise } : { pose: desk === 'up' ? 'sitBackStretch' : 'sitFrontStretch', facing: desk, frame };
      const standing = a.mode === 'standing' || (a.mode === 'activity' && !(a.target && a.target.sit) && a.activity !== 'nap');
      if (!standing || sitting) return null;
      return own ? { pose: 'stand', facing: 'down', frame: 0, dy: rise } : { pose: 'stretch', facing: 'down', frame };
    }
    if (cue.kind !== 'fuss' || !desk) return null;
    const k = (tick >> 1) & 1;
    if (own) return { ...base, frame: 0, dx: k ? 1 : -1, marks: 'sweat' };
    return { pose: desk === 'up' ? 'sitBackScratch' : 'sitFrontScratch', facing: desk, frame: k };
  }

  /** What someone on a break is seen doing (chatting alone reads as daydreaming). */
  shown(a) {
    return this.office && this.office.shownActivity ? this.office.shownActivity(a) : a.activity;
  }

  poseOf(a, tick) {
    const e = a.entity;
    const slow = Math.floor(tick / 5) % 4;
    if (a.mode === 'walking') return { pose: 'walk', facing: a.facing, frame: tick % 4 };
    if (a.mode === 'sitting') {
      const facing = a.target ? a.target.facing || a.facing : a.facing;
      const working = e.status === 'running';
      const frame = working ? tick % 4 : e.status === 'error' ? (Math.floor(tick / 3) % 2) * 2 : 0;
      if (a.target && a.target.kind === 'stool') return { pose: 'sitSide', facing: facing === 'right' ? 'right' : 'left', frame: working ? slow : 0 };
      if (facing === 'down') return { pose: 'sitFront', facing: 'down', frame };
      return { pose: 'sitBack', facing: 'up', frame };
    }
    if (a.mode === 'activity') {
      const side = a.facing === 'right' ? 'right' : 'left';
      const act = this.shown(a);
      if (a.target && a.target.sit) {
        if (act === 'chat') return { pose: 'sitSofaTalk', facing: 'down', frame: slow };
        return { pose: act === 'daydream' && slow === 3 ? 'sitSofaDoze' : 'sitSofa', facing: 'down', frame: 0 };
      }
      switch (act) {
        case 'nap':
          return { pose: 'nap', facing: 'down', frame: 0 };
        case 'chat':
          return a.facing === 'up' ? { pose: 'reach', facing: 'up', frame: slow } : { pose: 'chat', facing: side, frame: slow };
        case 'foosball':
          return { pose: 'chat', facing: side, frame: (tick >> 1) % 4 }; // hands on the rods, busy
        case 'chess':
          return { pose: 'sitSide', facing: side, frame: 0 }; // on a stool at the board
        case 'cat':
          return { pose: 'kneel', facing: side, frame: slow }; // kneeling by the cat bed, a hand on the cat
        case 'guitar':
        case 'daydream':
        case 'milktea': // a cup in hand, facing the room
          return { pose: 'stand', facing: 'down', frame: 0 };
        case 'fish':
        case 'fire':
          return { pose: 'stand', facing: 'up', frame: 0 };
        case 'arcade':
          return { pose: 'reach', facing: 'up', frame: (tick >> 1) % 4 };
        default: // coffee, tea, books, music, snack
          return { pose: 'reach', facing: 'up', frame: slow };
      }
    }
    return { pose: 'stand', facing: a.facing || 'down', frame: 0 };
  }

  drawActor(a, pos, state) {
    const ctx = this.ctx;
    const { xmas } = state;
    const tick = state.reduced ? 0 : state.tick; // reduced motion: no typing, strumming or button mashing
    const e = a.entity;
    const base = this.poseOf(a, tick);
    const scene = a.cue ? this.cuePose(a, a.cue, base, tick, state.now) : null; // waving, a stretch, a scratch (cues.js)
    // The group photo: facing the camera (cameraPose), the rest of the scene (a hop, marks) kept.
    const { pose, facing, frame } = this.camera ? cameraPose(scene || base) : scene || base;
    const birthday = Boolean(state.birthdays && state.birthdays.has(e.id)); // newcomers.js
    const sprite = this.charSprite(e, pose, facing, frame, xmas, state.spring, state.party, birthday);
    const top = this.headRow(e, pose, facing, frame, xmas || state.party || birthday); // any hat: the marker over it
    const sx = pos.x - CHAR_W / 2 + ((scene && scene.dx) || 0);
    const sy = pos.y + FOOT - CHAR_FOOT_Y + ((scene && scene.dy) || 0);
    const selected = state.selectedId === a.id;
    const hovered = state.hoverId === a.id;
    const seated = (a.mode === 'sitting' && !(scene && scene.stand)) || (a.mode === 'activity' && a.target && a.target.sit); // at a desk, on a stool or on a sofa
    if (!seated) {
      // Pixel shadow; the pointed-at or selected person stands in a clear ring of neutral ink.
      if (selected || hovered) {
        ctx.globalAlpha = selected ? 0.3 + (state.reduced ? 0 : 0.1 * Math.sin(tick / 2)) : 0.22;
        pxEllipse(ctx, pos.x, pos.y + FOOT, 11, 3, this.theme.selection);
        ctx.globalAlpha = 0.9;
        pxRing(ctx, pos.x, pos.y + FOOT, 13, 4, this.theme.selection);
        ctx.globalAlpha = 1;
      } else {
        pxEllipse(ctx, pos.x, pos.y + FOOT, 7, 2, this.theme.shadow);
      }
    }
    if (a.leaving || (state.now - a.bornAt < 600 && !a.target)) ctx.globalAlpha = 0.6;
    if (sprite) ctx.drawImage(sprite, sx, sy);
    if (a.mode === 'activity' && a.activity === 'guitar') {
      const g = this.cache.get(`heldGuitar|${this.theme.name}`, () => paintHeldGuitar(this.theme));
      if (g) ctx.drawImage(g, pos.x - 8, sy + 19);
    }
    if (a.carry) this.drawCarried(a, pos, sy, facing, state.now);
    if (scene && scene.marks) this.drawMarks(scene, pos.x, sy + top, tick);
    ctx.globalAlpha = 1;
    if ((selected || hovered) && seated) {
      // Pixel corner brackets around a seated person.
      this.brackets(sx + 2, sy + Math.min(4, top - 1), sx + CHAR_W - 3, sy + CHAR_H - 6, selected ? 0.9 : 0.75);
    }
    // Hit box (world px), topmost wins when tested in reverse; a taller custom figure's head too.
    const hitTop = Math.min(3, top);
    this.hits.push({ id: a.id, x: sx + 4, y: sy + hitTop, w: CHAR_W - 8, h: CHAR_H - 2 - hitTop, z: pos.z });
    const rectTop = Math.min(2, top);
    a.spriteRect = { x: sx + 3, y: sy + rectTop, w: CHAR_W - 6, h: CHAR_H - 1 - rectTop };
    a.screenX = pos.x;
    a.screenY = sy + 5;
    a.headY = sy + top;
    // A buddy at their own desk in the open plan has their name on its front plate already.
    const named = this.layout.style === 'open' && e.kind === 'companion' && a.mode === 'sitting' && a.target && a.target.kind === 'desk';
    if (this.platePeople && !named) this.platePeople.push(this.platePerson(a.id, e, pos.x, sy, top, pose));
  }

  /**
   * Someone as the name plates see them (placePlates), from where their sprite is drawn (world px):
   * their face (the head's rows from `top`, clear of the hair's edge), their sides, their chest and
   * under their feet (a seated pose's shoes are lower).
   */
  platePerson(id, entity, cx, sy, top, pose) {
    const t = Math.max(0, top);
    const feet = sy + CHAR_FOOT_Y + (pose === 'sitSofa' || pose === 'sitSofaTalk' || pose === 'sitSofaDoze' ? 2 : 1);
    return { id, entity, cx, top: sy + t, feet, left: cx - 8, right: cx + 8, chest: sy + 24, face: { x: cx - 8, y: sy + t, w: 16, h: 15 } };
  }

  /**
   * The row of someone's sprite where the room over their head starts (their marker, tag and bubble
   * go above it): 5 for the code-drawn people, just over their hair; drawIcon allows for their
   * December hat. A custom figure's head is where its standing picture has it, usually higher (the
   * figure is taller); in December its hat is where theirs is, or lower with a lower head.
   */
  headRow(entity, pose, facing, frame, xmas) {
    const own = this.customPose(entity, pose, facing, frame);
    const head = own && lookHead(own.look, SLOTS[own.slot].facing);
    if (!head) return 5;
    // A stool pose made from a standing picture folds the legs, bringing the head lower than the
    // pose's own drop: the marker comes down with it rather than floating over a gap.
    const fold = headDrop(own.look.frames, own.slot) - SLOTS[own.slot].dy;
    return (xmas ? Math.max(5, head.top - 1) : head.top - 1) + fold;
  }

  /** Four pixel corner brackets (world px, inclusive corners). */
  brackets(x0, y0, x1, y1, alpha) {
    const ctx = this.ctx;
    ctx.fillStyle = this.theme.selection;
    ctx.globalAlpha = alpha;
    for (const [cx, cy, dx, dy] of [[x0, y0, 1, 1], [x1, y0, -1, 1], [x0, y1, 1, -1], [x1, y1, -1, -1]]) {
      ctx.fillRect(Math.min(cx, cx + dx * 3), cy, 4, 1);
      ctx.fillRect(cx, Math.min(cy, cy + dy * 3), 1, 4);
    }
    ctx.globalAlpha = 1;
  }

  /** World-space top of the area above someone's head (above the monitor for desk workers). */
  headTop(a) {
    if (a.mode === 'sitting' && a.target && a.target.kind === 'desk' && a.target.facing === 'up') {
      const d = this.layout.desks.get(a.id);
      if (d) return d.desk.y * TILE - 19;
    }
    return a.headY ?? a.screenY;
  }

  /**
   * The icon over someone's head. Priority: waiting "?" and error "!" first, then unread work's
   * check, then what they are working on (at a desk) or what they are doing on a break (in the
   * lounge). In December everyone wears a hat, so icons sit a little higher and never touch it.
   */
  drawIcon(a, tick, now, xmas) {
    const ctx = this.ctx;
    const x = a.screenX;
    if (x != null && a.ack && now < a.ack.until) {
      // Just answered, the owner beside them (behavior.js ownerVisit): a brief "!" — got it.
      const icon = this.icon('ack');
      if (!icon) return;
      const ix = Math.round(x - icon.width / 2);
      const iy = Math.round(this.headTop(a) - icon.height - 1 + (tick % 4 < 2 ? 0 : -1));
      ctx.drawImage(icon, ix, iy);
      a.iconRect = { x: ix, y: iy, w: icon.width, h: icon.height };
      return;
    }
    const which = x == null ? null : iconFor(a, now, this.shown(a));
    if (!which) return;
    const atDeskUp = a.mode === 'sitting' && a.target && a.target.kind === 'desk' && a.target.facing === 'up';
    const top = this.headTop(a) - (xmas && !atDeskUp ? 3 : 0);
    // The hourglass turns over and over: the sand runs down, it goes on its side, and again.
    // Milk tea (routines.js): the cup, and now and then a smile (with reduced motion, one or the other).
    const sip = which.phase === 'milktea' && ((tick >> 4) + (a.seed & 7)) % 4 === 3;
    const icon = which.kind === 'stuck' ? this.icon('stuck', [0, 1, 2, 2, 3][(tick >> 2) % 5]) : this.icon(which.kind, sip ? 'smile' : which.phase);
    if (!icon) return;
    if (which.kind === 'offline') {
      const ox = Math.round(x - icon.width / 2);
      const oy = Math.round(top - icon.height - 2);
      ctx.drawImage(icon, ox, oy);
      a.iconRect = { x: ox, y: oy, w: icon.width, h: icon.height };
      return;
    }
    let bob = 0;
    if (which.kind === 'awaiting') bob = tick % 8 < 4 ? 0 : -1;
    else if (which.kind === 'error') bob = tick % 4 < 2 ? 0 : 1;
    else if (which.kind === 'phase') bob = tick % 16 < 8 ? 0 : -1;
    else if (which.kind === 'leisure') bob = (tick + (a.seed & 15)) % 24 < 12 ? 0 : -1;
    const ix = Math.round(x - icon.width / 2);
    const iy = Math.round(top - icon.height - 1 + bob);
    ctx.drawImage(icon, ix, iy);
    a.iconRect = { x: ix, y: iy, w: icon.width, h: icon.height };
    if (a.entity.status === 'done' && a.entity.unread) {
      const dot = this.icon('unread');
      if (dot) ctx.drawImage(dot, ix + icon.width - 3, iy - 3);
    }
  }

  /**
   * Perhaps stuck (cues.js): beads of sweat by the head, one on each side by turns, each sliding
   * down and gone (still, one bead, with reduced motion). Anyone in this scene, whatever they wear.
   */
  drawStuckSweat(a, state) {
    if (a.screenX == null || a.mode === 'walking' || a.mode === 'waiting' || !looksStuck(a.entity, state.now)) return;
    const ctx = this.ctx;
    const tick = state.reduced ? 4 : state.tick;
    const top = a.headY ?? a.screenY;
    for (const [side, offset] of [[1, 0], [-1, 6]]) {
      const k = (tick + offset) % 12; // 1.5 s a bead: it forms, slides 4 px, fades
      if (k > 9 || (state.reduced && side < 0)) continue;
      const sx = Math.round(a.screenX + side * 8 - (side < 0 ? 1 : 0));
      const sy = Math.round(top + 3 + Math.min(4, k >> 1));
      ctx.globalAlpha = k > 7 ? 0.5 : 1;
      ctx.fillStyle = this.theme.outline;
      ctx.fillRect(sx, sy - 1, 1, 1);
      ctx.fillRect(sx - 1, sy, 3, 3);
      ctx.fillRect(sx - 2, sy + 1, 5, 2);
      ctx.fillStyle = '#7cc0ee';
      ctx.fillRect(sx, sy, 1, 1);
      ctx.fillRect(sx - 1, sy + 1, 3, 2);
      ctx.fillStyle = '#d8eefc';
      ctx.fillRect(sx - 1, sy + 1, 1, 1);
    }
    ctx.globalAlpha = 1;
  }

  // ── Little scenes: things on desks, in hands and in the air (cues.js) ─────────────────────

  /**
   * Places on someone's desk (world px): `kb` the middle of its keyboard (the cat lies there), `file`
   * where a file put down on it goes (beside the keyboard), `smoke` the top corner of the monitor or
   * the laptop's lid, `z` the desk's depth. Null without a desk of their own.
   */
  deskSpots(id) {
    const L = this.layout;
    const f = L && L.furniture.find((q) => q.owner === id && DESK_KINDS.has(q.type));
    if (!f) return null;
    const { meta } = this.furnitureSprite({ type: f.type, facing: f.facing });
    if (!meta || !meta.kb) return null;
    const x0 = f.x * TILE + meta.ox;
    const y0 = f.y * TILE + meta.oy;
    const up = f.facing !== 'down';
    const smoke = meta.screen ? { x: x0 + meta.screen.x + meta.screen.w - 3, y: y0 + meta.screen.y - 3 } : meta.logo ? { x: x0 + meta.logo.x + 8, y: y0 + meta.logo.y - 7 } : null;
    return { kb: { x: x0 + meta.kb.x, y: y0 + meta.kb.y }, file: { x: x0 + meta.kb.x + (up ? 16 : 15), y: y0 + meta.kb.y - (up ? 5 : 3) }, smoke, z: (f.y + f.h) * TILE };
  }

  // ── The office's day (behavior.js routines, routines.js) ──────────────────────────────────

  /**
   * The bag of milk tea, its bottom middle at (x, y), world px; `sack`: Santa's red sack with the cups in
   * it instead (routines.js santaTea).
   */
  drawTeaBag(x, y, sack = false) {
    const bag = sack ? this.cache.get(`santasack|${this.theme.name}`, () => paintSantaSack(this.theme)) : this.cache.get(`teabag|${this.theme.name}`, () => paintTeaBag(this.theme));
    if (bag) this.ctx.drawImage(bag, Math.round(x - bag.width / 2), Math.round(y - bag.height));
  }

  /**
   * The courier who brings the milk tea: an orange jacket and a navy cap (December's hat, the Spring
   * Festival's scarf, like everyone), walking, putting the bag on the table, or waving to the room to
   * say it is there (teaCall); the bag in hand until then.
   */
  drawCourier(c, state) {
    const tick = state.reduced ? 0 : state.tick;
    // The group photo: stops where they are and faces the camera, bag in hand.
    const walking = !this.camera && (c.phase === 'in' || c.phase === 'out') && c.path && c.path.length;
    const side = c.facing === 'left' || c.facing === 'right';
    const calling = !this.camera && c.phase === 'call';
    const pose = this.camera ? 'stand' : walking ? 'walk' : calling ? 'wave' : c.phase === 'drop' ? (side ? 'chat' : c.facing === 'up' ? 'reach' : 'stand') : 'stand';
    const facing = this.camera ? 'down' : c.facing || 'down';
    const frame = walking ? tick % 4 : calling ? Math.floor(tick / 3) & 3 : 0;
    const hat = Boolean(state.xmas);
    const scarf = Boolean(state.spring);
    const th = this.theme;
    const key = `courier|${pose}|${facing}|${frame}|${hat ? 1 : 0}|${scarf ? 1 : 0}|${th.name}`;
    const sprite = this.cache.get(key, () => paintCharacter(COURIER_LOOK, pose, facing, frame, { hat, scarf, theme: th, blink: true }).outline(th.outline));
    if (!sprite) return;
    // Standing still (putting the bag down, waiting for its way): it makes way for the owner walking
    // past, as everyone does (behavior.js yieldAt).
    const off = !walking && this.office && typeof this.office.yieldAt === 'function' ? this.office.yieldAt(c.x, c.y) : null;
    const cx = c.x + (off ? off.x : 0);
    const cy = c.y + (off ? off.y : 0);
    const sx = Math.round(cx - CHAR_W / 2);
    const sy = Math.round(cy + FOOT - CHAR_FOOT_Y);
    pxEllipse(this.ctx, cx, cy + FOOT, 7, 2, th.shadow);
    this.ctx.drawImage(sprite, sx, sy);
    this.bears(c, state, { x: cx, y: sy + 5 }, [{ x: sx + 4, y: sy + 3, w: CHAR_W - 8, h: CHAR_H - 5 }]);
    if (c.carry) {
      // In hand; put down over a second onto the table, in a little arc.
      let x = cx + (facing === 'left' ? -8 : facing === 'right' ? 8 : facing === 'up' ? 9 : -1);
      let y = sy + 29;
      if (c.phase === 'drop' && c.table) {
        const k = clamp((state.now - c.at) / 1000, 0, 1);
        const tx = c.table.x * TILE + 12;
        const ty = c.table.y * TILE + 9;
        x += (tx - x) * k;
        y += (ty - y) * k - Math.sin(Math.PI * k) * 6;
      }
      this.drawTeaBag(x, y);
    }
  }

  // In the week before Christmas (routines.js santaTea) Santa brings it, in a sleigh behind his reindeer,
  // the milk tea in his sack. Two sprites (santa.js), each where behavior.js has it and facing the way it
  // goes, so they round a corner one after the other; the harness joins them.

  /** The reindeer's trot, 0 (standing) by the table and in the group photo. */
  sleighStep(c, state) {
    return this.camera || state.reduced || (c.phase !== 'in' && c.phase !== 'out') ? 0 : state.tick % 4;
  }

  drawReindeer(c, state) {
    const th = this.theme;
    const frame = this.sleighStep(c, state);
    const sprite = this.cache.get(`reindeer|${c.facing}|${frame}|${th.name}`, () => paintReindeer(c.facing, frame, th));
    const side = c.facing === 'left' ? 1 : c.facing === 'right' ? -1 : 0;
    pxEllipse(this.ctx, c.x + 3 * side, c.y + FOOT, side ? 15 : 9, side ? 2 : 3, th.shadow);
    if (c.sled.y + 0.1 < c.y) this.drawHarness(c, frame); // the sleigh behind it (further up): the harness goes under it
    if (sprite) this.ctx.drawImage(sprite, Math.round(c.x - REINDEER_CENTER_X), Math.round(c.y + FOOT - REINDEER_FOOT_Y));
  }

  drawHarness(c, frame) {
    const { sled } = c;
    const from = { x: Math.round(c.x - REINDEER_CENTER_X), y: Math.round(c.y + FOOT - REINDEER_FOOT_Y) };
    const to = { x: Math.round(sled.x - SLEIGH_CENTER_X), y: Math.round(sled.y + FOOT - SLEIGH_FOOT_Y) };
    const ends = sleighHitch(sled.facing);
    reindeerHitch(c.facing, frame).forEach((p, i) => pxLine(this.ctx, from.x + p.x, from.y + p.y, to.x + ends[i].x, to.y + ends[i].y, harnessColour(this.theme)));
  }

  /**
   * Santa in his sleigh: the reins in his hands on the way; by the table he turns to the room, hands the
   * sack over onto it in an arc, and waves with a word that the tea is there (teaCall). In the group
   * photo he turns to the camera wherever he is.
   */
  drawSleigh(c, state) {
    const th = this.theme;
    const { sled } = c;
    const ride = this.sleighStep(c, state);
    const pose = this.camera || c.phase === 'call' ? 'wave' : c.phase === 'drop' ? 'hold' : 'ride';
    const frame = pose === 'ride' ? ride : pose === 'wave' && !this.camera && !state.reduced ? (state.tick >> 2) & 1 : 0;
    const handing = c.carry && c.phase === 'drop' && !this.camera;
    const sack = c.carry && !handing;
    const sprite = this.cache.get(`sleigh|${sled.facing}|${pose}|${frame}|${sack ? 1 : 0}|${th.name}`, () => paintSleigh(sled.facing, th, { pose, frame, sack }));
    const sx = Math.round(sled.x - SLEIGH_CENTER_X);
    const sy = Math.round(sled.y + FOOT - SLEIGH_FOOT_Y);
    const side = sled.facing === 'left' ? 1 : sled.facing === 'right' ? -1 : 0;
    pxEllipse(this.ctx, sled.x + 2 * side, sled.y + FOOT, side ? 19 : 15, side ? 2 : 3, th.shadow);
    if (c.sled.y + 0.1 >= c.y) this.drawHarness(c, ride);
    if (sprite) this.ctx.drawImage(sprite, sx, sy);
    const head = sleighHead(sled.facing);
    this.bears(c, state, { x: sx + head.x, y: sy + head.y }, [
      { x: sx, y: sy + head.y, w: SLEIGH_W, h: SLEIGH_H - head.y },
      { x: Math.round(c.x - REINDEER_CENTER_X), y: Math.round(c.y + FOOT - REINDEER_FOOT_Y), w: REINDEER_W, h: REINDEER_H },
    ]);
    if (!handing) return;
    const hand = sleighHand(sled.facing);
    const x = sx + hand.x;
    const y = sy + hand.y + SANTA_SACK_H - SANTA_SACK_NECK_Y;
    // Held out a moment, then over to the side and up onto the table (not up past his face).
    const k = clamp((state.now - c.at - 250) / 750, 0, 1);
    const tx = c.table.x * TILE + 12;
    const ty = c.table.y * TILE + 9;
    this.drawTeaBag(x + (tx - x) * (1 - (1 - k) * (1 - k)), y + (ty - y) * k * k, true);
  }

  /**
   * Whoever brings the tea, for the text drawn over everything (drawTagsAndBubbles): where they are,
   * which tags and bubbles keep clear of (by the table, of the table too), and, once it is down, over
   * which point their word that it is there goes. `head`, `boxes`: world px.
   */
  bears(c, state, head, boxes) {
    const standing = c.phase === 'drop' || c.phase === 'call';
    if (standing && c.table) boxes.push({ x: c.table.x * TILE + 3, y: c.table.y * TILE - 8, w: TILE - 6, h: TILE + 6 }); // the table with the tea on it
    const santa = Boolean(c.sled && state.santa);
    this.bearer = { head, boxes, standing, santa, at: c.at, says: c.phase === 'call' && !this.camera ? state.t(santa ? 'tea_here_santa' : 'tea_here') : null };
  }

  /**
   * Out for lunch: a little sign, 「午饭中」, from when they set off until they are back in (text layer,
   * CSS px). It stands on their empty chair at the edge of the desk, where they would sit: the desk
   * itself is full of what it has earned (a second screen, a pothos, a trophy, a gold keyboard; §32),
   * which it must not cover. Over a place at a shared desk it keeps to that place.
   */
  drawLunchSigns(state) {
    const office = state.office;
    const L = this.layout;
    if (!office || !L) return;
    const out = [...office.actors.values()].filter((a) => a.lunch && L.desks.has(a.id));
    if (!out.length) return;
    const ctx = this.ctx;
    const s = this.scale;
    const th = this.theme;
    const text = state.t('lunch_sign');
    ctx.font = this.smallType ? TAG_FONT_SM : TAG_FONT;
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'center';
    const h = this.smallType ? 15 : 16;
    const w = Math.ceil(ctx.measureText(text).width) + 12;
    this.lunchRects = new Map();
    for (const a of out) {
      // Where they sit (as actorPos puts them): below a desk they face up to, above one they face out from.
      const d = L.desks.get(a.id);
      const cx = Math.round((d.desk.x * TILE + TILE) * s);
      const foot = Math.round((d.seat.y * TILE + (d.facing === 'down' ? 13 : 15)) * s);
      const x = Math.max(2, Math.min(L.w * TILE * s - w - 2, cx - Math.round(w / 2)));
      const y = foot - h - 3;
      // A card on two little feet, square-cornered like the office's own things.
      ctx.fillStyle = th.outline;
      ctx.fillRect(x + 4, y + h, 2, 3);
      ctx.fillRect(x + w - 6, y + h, 2, 3);
      ctx.fillRect(x - 1, y - 1, w + 2, h + 2);
      ctx.fillStyle = th.night ? '#f1e9dc' : '#fffaf0';
      ctx.fillRect(x, y, w, h);
      ctx.fillStyle = '#2b2d35';
      ctx.fillText(text, x + w / 2, y + h / 2 + 0.5);
      this.lunchRects.set(a.id, { x, y, w, h });
    }
    ctx.textAlign = 'left';
  }

  /** A sheet of paper ('file' or 'result') centred on (x, y), world px. */
  drawPaper(kind, x, y, alpha = 1) {
    const p = this.cache.get(`paper|${kind}|${this.theme.name}`, () => paintPaper(kind, this.theme));
    if (!p || alpha <= 0) return;
    const ctx = this.ctx;
    const was = ctx.globalAlpha;
    ctx.globalAlpha = was * alpha;
    ctx.drawImage(p, Math.round(x - p.width / 2), Math.round(y - p.height / 2));
    ctx.globalAlpha = was;
  }

  /**
   * The file someone carries (behavior.js errands): held in front of them, under an arm from behind;
   * while they put it down, it goes over to its place on the desk in a little arc.
   */
  drawCarried(a, pos, sy, facing, now) {
    if (a.carry === 'box') {
      // A new colleague's box, held in front with both hands (beside them, seen from behind).
      const box = this.cache.get(`box|${this.theme.name}`, () => paintBox(this.theme));
      const bx = pos.x + (facing === 'left' ? -9 : facing === 'right' ? 9 : facing === 'up' ? 8 : 0);
      if (box) this.ctx.drawImage(box, Math.round(bx - box.width / 2), sy + 18);
      return;
    }
    const er = a.errand;
    let x = pos.x + (facing === 'left' ? -8 : facing === 'right' ? 8 : facing === 'up' ? 9 : -1);
    let y = sy + 23;
    if (er && er.phase === 'drop') {
      const spot = this.deskSpots(er.to);
      const k = clamp((now - er.dropAt) / DROP_MS, 0, 1);
      if (spot) {
        x += (spot.file.x - x) * k;
        y += (spot.file.y - y) * k - Math.sin(Math.PI * k) * 6;
      }
    }
    this.drawPaper(a.carry, x, y);
  }

  /**
   * A new colleague's box, or a cake for a 100th day or an anniversary (newcomers.js), on someone's
   * desk: the box where a file goes (beside the keyboard); the cake in front of the laptop, its plate
   * on the front of the desk, clear of what the desk has earned either side (history.js: a pothos
   * on the left, a second screen and a trophy on the right). The candle flickers by `tick` (0: still).
   */
  drawDeskThing(kind, spot, tick) {
    const th = this.theme;
    if (kind === 'box') {
      const box = this.cache.get(`box|${th.name}`, () => paintBox(th));
      if (box) this.ctx.drawImage(box, Math.round(spot.file.x - box.width / 2), Math.round(spot.file.y - box.height + 5));
      return;
    }
    const f = (tick >> 1) & 1;
    const cake = this.cache.get(`cake|${f}|${th.name}`, () => paintCake(th, f));
    if (cake) this.ctx.drawImage(cake, Math.round(spot.kb.x - cake.width / 2), Math.round(spot.kb.y - 6));
  }

  /**
   * Two movers carrying a new project's desk in (behavior.js movers): the desk between them at their
   * hands' height; putting it down, it goes over to its place in a little arc; then they walk out
   * empty-handed. The one further back is drawn first, then the desk, then the one in front.
   */
  drawMovers(m, state) {
    const ctx = this.ctx;
    const tick = state.reduced ? 0 : state.tick;
    const people = m.people.slice().sort((p, q) => p.y - q.y);
    const draw = (p) => {
      pxEllipse(ctx, p.x, p.y + FOOT, 7, 2, this.theme.shadow);
      // The group photo: both stop with the desk between them and face the camera.
      const walking = p.walking && !this.camera;
      const sprite = this.charSprite(MOVERS[p.who], walking ? 'walk' : 'stand', this.camera ? 'down' : p.facing, walking ? tick % 4 : 0, false, false, false);
      if (sprite) ctx.drawImage(sprite, p.x - CHAR_W / 2, p.y + FOOT - CHAR_FOOT_Y);
    };
    if (people.length) draw(people[0]);
    if (m.carrying && people.length) {
      const d = m.desk;
      const L = this.layout;
      const own = L.furniture.find((f) => f.owner && f.type !== 'chair' && L.desks.get(f.owner) === d);
      // The desk as it will stand: a place at a shared desk (open plan) is carried as a plain desk of
      // that kind; in the rooms a desk of its own.
      const f = own && own.type === 'sharedPlace' ? { type: 'sharedDesk', w: 2, h: 1, seats: 1, mask: '0', variant: 1, facing: 'up' } : { type: 'desk', w: 2, h: 1, facing: 'up', owner: null };
      const { meta, canvas } = this.furnitureSprite(f);
      if (canvas) {
        const mx = people.reduce((t, p) => t + p.x, 0) / people.length;
        const my = people.reduce((t, p) => t + p.y, 0) / people.length;
        let cx = mx;
        let bottom = my + FOOT - 12; // the desk's bottom edge at their hands
        if (m.phase === 'down') {
          const k = clamp((state.now - m.at) / PUT_DOWN_MS, 0, 1);
          const tx = d.desk.x * TILE + TILE;
          const ty = (d.desk.y + 1) * TILE;
          cx += (tx - cx) * k;
          bottom += (ty - bottom) * k - Math.sin(Math.PI * k) * 4;
        }
        ctx.drawImage(canvas, Math.round(cx - TILE + meta.ox), Math.round(bottom - TILE + meta.oy));
      }
    }
    if (people.length > 1) draw(people[1]);
  }

  /**
   * The welcome for a buddy made in the last day (newcomers.js; state.welcome: its words, as the page
   * says them), a cloth banner over the front door on two cords, with bunting along its top; above
   * the New Year's banner or the Spring Festival gate when one of them is there (`lift`). A name too
   * long for it is cut short.
   */
  drawWelcomeBanner(text, lift) {
    const d = this.layout.door;
    if (!d || !text) return;
    const th = this.theme;
    const ctx = this.ctx;
    const bx = (d.x - 1) * TILE + 6;
    const bw = (d.w + 2) * TILE - 12;
    const bh = 13;
    const top = (d.y - 1) * TILE - (lift ? 31 : 2);
    const cloth = th.night ? '#efe2c6' : '#fff6e3';
    const hem = '#ef7aa1';
    // The cords up to the wall, then the banner, its hems and the bunting.
    ctx.fillStyle = th.night ? 'rgba(255,255,255,0.45)' : 'rgba(60,50,40,0.55)';
    ctx.fillRect(bx + 3, top - 6, 1, 6);
    ctx.fillRect(bx + bw - 4, top - 6, 1, 6);
    ctx.fillStyle = th.outline;
    ctx.fillRect(bx - 1, top - 1, bw + 2, bh + 2);
    ctx.fillStyle = cloth;
    ctx.fillRect(bx, top, bw, bh);
    ctx.fillStyle = hem;
    ctx.fillRect(bx, top, bw, 1);
    ctx.fillRect(bx, top + bh - 1, bw, 1);
    const flags = ['#ffd447', '#5ad1ff', '#7dff8a', '#ff7ad9'];
    for (let x = bx + 4, i = 0; x < bx + bw - 6; x += 7, i++) {
      ctx.fillStyle = flags[i % flags.length];
      ctx.fillRect(x, top + 1, 3, 1);
      ctx.fillRect(x + 1, top + 2, 1, 1);
    }
    // The words, in the page's font at the office's scale (crisp), as large as fit.
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#5a3524';
    let words = String(text);
    let size = 8;
    ctx.font = `700 ${size}px ${FONT_FAMILY}`;
    while (ctx.measureText(words).width > bw - 8 && size > 6) ctx.font = `700 ${--size}px ${FONT_FAMILY}`;
    while (ctx.measureText(words).width > bw - 8 && words.length > 2) words = words.slice(0, -2) + '…';
    ctx.fillText(words, bx + bw / 2, top + bh / 2 + 0.5);
  }

  /**
   * What a custom look does by its head instead of a picture it does not have: lines either side
   * of it, by turns, while waving at you; a drop of sweat when its work failed. (x, top): the middle
   * of the figure and the top of its head, world px.
   */
  drawMarks(scene, x, top, tick) {
    const ctx = this.ctx;
    const th = this.theme;
    if (scene.marks === 'wave') {
      // Three little strokes fanning out from the top of the head (up, up and out, out).
      const right = scene.beat & 1;
      ctx.fillStyle = th.outline;
      for (const [dx, dy, w, h] of [[9, -2, 1, 2], [11, 0, 1, 1], [12, -1, 1, 1], [12, 3, 2, 1]]) {
        ctx.fillRect(right ? x + dx : x - dx - w + 1, top + dy, w, h);
      }
      return;
    }
    if (scene.marks === 'clap') {
      // Two short strokes either side of the figure at chest height, on every other beat.
      if (!(scene.beat & 1)) return;
      ctx.fillStyle = th.outline;
      for (const [dx, dy, w, h] of [[9, 12, 2, 1], [10, 10, 1, 1], [10, 14, 1, 1]]) {
        ctx.fillRect(x + dx, top + dy, w, h);
        ctx.fillRect(x - dx - w + 1, top + dy, w, h);
      }
      return;
    }
    if (scene.marks === 'sweat') {
      const dy = (tick >> 2) & 1;
      const sx = x + 8;
      const sy = top + 2 + dy;
      ctx.fillStyle = th.outline;
      ctx.fillRect(sx, sy - 1, 1, 1);
      ctx.fillRect(sx - 1, sy, 3, 3);
      ctx.fillRect(sx - 2, sy + 1, 5, 2);
      ctx.fillStyle = '#7cc0ee';
      ctx.fillRect(sx, sy, 1, 1);
      ctx.fillRect(sx - 1, sy + 1, 3, 2);
      ctx.fillStyle = '#d8eefc';
      ctx.fillRect(sx - 1, sy + 1, 1, 1);
    }
  }

  /** Just failed: a wisp of smoke rising off their monitor (or laptop), gone within MOMENT_MS. */
  drawSmoke(a, now) {
    const m = a.moment;
    if (!m || m.kind !== 'fuss' || now >= m.until) return;
    const spot = this.deskSpots(a.id);
    if (!spot || !spot.smoke) return;
    const ctx = this.ctx;
    const t = now - m.at;
    const grey = this.theme.night ? '#b3b7bf' : '#7f838c';
    for (let i = 0; i < 6; i++) {
      const k = (t - i * 150) / 850;
      if (k < 0 || k > 1) continue;
      const x = spot.smoke.x + k * 7 + Math.sin(k * 7 + i * 1.7) * 1.5;
      const y = spot.smoke.y - k * 16;
      ctx.globalAlpha = 0.9 * (1 - k * k);
      pxCircle(ctx, Math.round(x), Math.round(y), k < 0.25 ? 1 : k < 0.6 ? 2 : 3, grey);
    }
    ctx.globalAlpha = 1;
  }

  /**
   * Just done: a little burst of confetti off their head, up and out in a third of a second, then
   * fluttering down, gone within MOMENT_MS.
   */
  drawConfetti(a, now) {
    const m = a.moment;
    if (!m || m.kind !== 'cheer' || now >= m.until || a.screenX == null) return;
    const ctx = this.ctx;
    // Never before it began: a frame's clock can be a few ms behind the snapshot that set it off
    // (the demo's comes in the same frame), and a negative time picked no piece and broke the frame.
    const t = Math.max(0, (now - m.at) / 1000);
    const end = MOMENT_MS / 1000;
    const x0 = a.screenX;
    const y0 = (a.headY ?? a.screenY) - 1;
    const colors = ['#f2b84b', '#e8607a', '#5aa9e6', '#6cc58a', '#b48ee0', '#f08a4b'];
    const burst = Math.min(1, t / 0.3);
    const up = Math.sin((burst * Math.PI) / 2);
    ctx.globalAlpha = t > end - 0.4 ? Math.max(0, (end - t) / 0.4) : 1;
    for (let i = 0; i < 12; i++) {
      const side = (i / 11) * 2 - 1; // -1 … 1 across the burst
      const lift = 14 + ((i * 5 + (a.seed & 7)) % 9) - Math.abs(side) * 5;
      const fall = Math.max(0, t - 0.3) * (7 + ((i * 3 + (a.seed >> 3)) % 6));
      const sway = t > 0.3 ? Math.sin(t * 7 + i * 1.3) * 1.5 : 0;
      const x = Math.round(x0 + side * (4 + 11 * up) + sway);
      const y = Math.round(y0 - lift * up + fall);
      ctx.fillStyle = colors[i % colors.length];
      const [w, h] = [[2, 1], [1, 2], [2, 2]][(i + Math.floor(t * 8)) % 3]; // a piece turning over
      ctx.fillRect(x, y, w, h);
    }
    ctx.globalAlpha = 1;
  }

  // ── The cat ──────────────────────────────────────────────────────────────────────────────
  /** On someone's keyboard, or jumping up to it or down from it (behavior.js c.visit). */
  catOnDesk(c) {
    const v = c.visit;
    return v && (v.phase === 'on' || v.phase === 'hop' || v.phase === 'down') ? this.deskSpots(v.id) : null;
  }

  catZ(c) {
    const desk = this.catOnDesk(c);
    if (desk) return desk.z + 1;
    if (c.where === 'bed' && c.mode !== 'walk') return (c.home.y + 1) * TILE + 1;
    if (c.where === 'sofa' && c.mode !== 'walk') return Math.floor(c.y / TILE) * TILE + 6;
    return c.y + 4;
  }

  drawCat(c, state) {
    const ctx = this.ctx;
    const tick = state.reduced ? 0 : state.tick;
    const desk = this.catOnDesk(c);
    if (desk) return this.drawCatOnDesk(c, desk, state, tick);
    // Petted by the owner (behavior.js petCat): on its back, the paws kicking after a click, lying
    // still and breathing while a press is held; with reduced motion sitting up, pleased.
    const pet = c.pet && state.now < c.pet.until ? c.pet : null;
    let pose = 'sit';
    let frame = 0;
    let bob = 0;
    if (pet && pet.kind !== 'still') {
      pose = 'belly';
      if (pet.kind === 'roll') frame = (tick >> 1) & 1;
      else bob = (tick >> 2) & 1; // purring: its breath
    } else if (pet) {
      pose = 'sit';
    } else if (this.camera && c.mode !== 'sleep') {
      // The group photo: it sits up and looks at the camera too (asleep, it sleeps on).
      pose = 'sit';
    } else if (c.mode === 'walk' && c.path) {
      pose = 'walk';
      frame = (tick >> 1) & 1;
    } else if (c.mode === 'eat') {
      pose = 'eat';
      frame = (tick >> 2) & 1; // a bite now and then
    } else if (c.mode === 'sleep') {
      pose = 'sleep';
      frame = (tick >> 3) & 1; // breathing
    } else {
      frame = (tick >> 3) % 3 === 0 ? 1 : 0; // tail swish
    }
    const happy = Boolean(pet) || c.mode === 'petted' || c.mode === 'rub' || state.now < c.meowUntil;
    const facing = c.mode === 'eat' || (state.now < c.meowUntil && c.mode !== 'sleep' && !pet) ? 'left' : c.facing;
    const scarf = this.xmas || (this.spring ? 'spring' : false); // December's scarf, or the Spring Festival's
    const key = `cat|${pose}|${facing}|${frame}|${scarf}|${happy ? 1 : 0}|${this.theme.name}`;
    const sprite = this.cache.get(key, () => paintCat(pose, facing, frame, this.theme, { scarf, happy }));
    if (!sprite) return;
    let x = Math.round(c.x - 9);
    let y = Math.round(c.y - 7);
    const lying = pose === 'sleep' || pose === 'belly';
    if (c.where === 'bed' && c.mode !== 'walk') {
      x = c.home.x * TILE + 3;
      y = c.home.y * TILE + (lying ? 6 : 3);
    } else if (c.where === 'sofa' && c.mode !== 'walk') {
      y = Math.floor(c.y / TILE) * TILE - 2;
    } else {
      if (c.where === 'bowl' && c.bowl && c.mode !== 'walk') {
        // At its bowl (drawn at the middle of its tile): eating, its head in it; else beside it.
        // Nobody walks across the bowl's tile, so it never has to make way there.
        x = c.bowl.x * TILE + (pose === 'eat' ? 8 : 14);
        y = c.bowl.y * TILE + 6;
      } else {
        // On the floor: it makes way for the owner walking past, as people do (behavior.js yieldAt).
        const off = c.mode !== 'walk' && this.office && typeof this.office.yieldAt === 'function' ? this.office.yieldAt(c.x, c.y) : null;
        if (off) {
          x += off.x;
          y += off.y;
        }
      }
      ctx.fillStyle = this.theme.shadow;
      ctx.fillRect(x + 3, y + 11, 12, 2);
    }
    ctx.drawImage(sprite, x, y - bob);
    this.catRect = { x: x + 1, y: y + 2, w: 16, h: 11 };
  }

  /** The cat's bowl (behavior.js feedCat): empty, or heaped with food until the cat has eaten. */
  drawCatBowl(b) {
    const sprite = this.cache.get(`catbowl|${b.full ? 1 : 0}|${this.theme.name}`, () => paintCatBowl(b.full, this.theme));
    if (!sprite) return;
    const x = b.x * TILE + 6;
    const y = b.y * TILE + 11;
    this.ctx.fillStyle = this.theme.shadow;
    this.ctx.fillRect(x + 2, y + 7, 8, 1);
    this.ctx.drawImage(sprite, x, y);
    this.bowlRect = { x: x - 1, y: y - 2, w: 14, h: 12 };
  }

  /** Is the cat's bowl under this point (world px)? */
  bowlAt(wx, wy) {
    const r = this.bowlRect;
    return Boolean(r && wx >= r.x && wx <= r.x + r.w && wy >= r.y && wy <= r.y + r.h);
  }

  /**
   * The cat on a long wait's keyboard: curled up on it, breathing; or in the air between it and the
   * floor beside the chair, jumping up or down (a short arc over CAT_HOP_MS).
   */
  drawCatOnDesk(c, desk, state, tick) {
    const v = c.visit;
    let cx = desk.kb.x;
    let cy = desk.kb.y;
    let pose = 'sleep';
    let frame = (tick >> 3) & 1;
    let facing = 'left';
    if (v.phase !== 'on' && v.base) {
      const p = clamp((state.now - v.t0) / CAT_HOP_MS, 0, 1);
      const k = v.phase === 'hop' ? p : 1 - p;
      const bx = v.base.x * TILE + TILE / 2;
      const by = v.base.y * TILE + TILE / 2 - 1;
      cx = bx + (desk.kb.x - bx) * k;
      cy = by + (desk.kb.y - by) * k - Math.sin(Math.PI * k) * 10;
      pose = 'walk';
      frame = 1;
      facing = (desk.kb.x < bx) === (v.phase === 'hop') ? 'left' : 'right';
    }
    const happy = state.now < c.meowUntil;
    const key = `cat|${pose}|${facing}|${frame}|${this.xmas ? 1 : 0}|${happy ? 1 : 0}|${this.theme.name}`;
    const sprite = this.cache.get(key, () => paintCat(pose, facing, frame, this.theme, { scarf: this.xmas, happy }));
    if (!sprite) return;
    const x = Math.round(cx - 9);
    const y = Math.round(cy - 7);
    this.ctx.drawImage(sprite, x, y);
    this.catRect = { x: x + 1, y: y + 2, w: 16, h: 11 };
  }

  /**
   * Little hearts over the cat: one, pink, while someone taking a break pets it or it rubs against
   * them; small red ones rising off its belly when the owner pets it (a few after a click, one now
   * and then while a press is held, with purring marks at its sides). None with reduced motion.
   */
  drawCatHearts(c, tick, state) {
    if (!this.catRect || (state && state.reduced)) return;
    const r = this.catRect;
    const pet = state && c.pet && state.now < c.pet.until ? c.pet : null;
    if (pet && pet.kind === 'roll') {
      // Three, one after another, each rising 9 px from just above it and fading at the top.
      const step = Math.floor((state.now - pet.t0) / TICK_MS);
      [[5, 0], [11, 4], [0, 8]].forEach(([dx, start]) => {
        const k = step - start;
        if (k >= 0 && k < 10) this.heart(r.x + dx, r.y - 6 - k, '#e0344a', k > 7 ? 0.5 : 1);
      });
      return;
    }
    if (pet && pet.kind === 'purr') {
      const k = tick % 12;
      this.heart(r.x + 6, r.y - 6 - (k >> 1), '#e0344a', k > 8 ? 0.5 : 1);
      // Purring: two short strokes either side of it, trembling.
      const ctx = this.ctx;
      const j = tick & 1;
      const marks = [[r.x - 5, r.y + 1 + j], [r.x - 6, r.y + 4 - j], [r.x + r.w + 2, r.y + 1 - j + 1], [r.x + r.w + 3, r.y + 4 + j - 1]];
      ctx.fillStyle = this.theme.outline;
      for (const [x, y] of marks) ctx.fillRect(x - 1, y - 1, 5, 3);
      ctx.fillStyle = this.theme.night ? '#f3e7d3' : '#fbf4e8';
      for (const [x, y] of marks) ctx.fillRect(x, y, 3, 1);
      return;
    }
    if (!(c.mode === 'petted' || c.mode === 'rub')) return;
    const k = tick % 16;
    this.heart(r.x + (c.facing === 'right' ? 11 : 3), r.y - 3 - (k >> 2), '#d98ca0', k > 11 ? 0.5 : 1);
  }

  /** A 5×5 pixel heart with its outline, top-left at (hx, hy). */
  heart(hx, hy, color, alpha = 1) {
    const ctx = this.ctx;
    ctx.globalAlpha = alpha;
    ctx.fillStyle = this.theme.outline;
    ctx.fillRect(hx - 1, hy - 1, 7, 6);
    ctx.fillStyle = color;
    ctx.fillRect(hx, hy, 2, 2);
    ctx.fillRect(hx + 3, hy, 2, 2);
    ctx.fillRect(hx, hy + 1, 5, 2);
    ctx.fillRect(hx + 1, hy + 3, 3, 1);
    ctx.fillRect(hx + 2, hy + 4, 1, 1);
    ctx.globalAlpha = 1;
  }

  /** The open plan's smaller type (see LABEL_FONT_SM). */
  get smallType() {
    return Boolean(this.layout && this.layout.style === 'open');
  }

  /** "Meow" for a moment after a click; "purr" while petted at length, or pleased with reduced motion (text layer). */
  drawMeow(c, state) {
    if (!this.catRect) return;
    const pet = c.pet && state.now < c.pet.until ? c.pet : null;
    const purr = pet && (pet.kind === 'purr' || pet.kind === 'still');
    if (!purr && !(state.now < c.meowUntil)) return;
    const ctx = this.ctx;
    const s = this.scale;
    const text = state.t(purr ? 'cat_purr' : 'cat_meow');
    ctx.font = this.smallType ? BUBBLE_FONT_SM : BUBBLE_FONT;
    const w = Math.ceil(ctx.measureText(text).width) + 14;
    const h = this.smallType ? 20 : 22;
    const x = Math.round((this.catRect.x + this.catRect.w / 2) * s - w / 2);
    const y = Math.round(this.catRect.y * s - h - 6);
    this.chip(x, y, w, h, 11);
    ctx.fillStyle = this.theme.bubbleText;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, x + w / 2, y + h / 2 + 0.5);
    ctx.textAlign = 'left';
  }

  /** Is the cat under this point (world px), give or take `m`? */
  catAt(wx, wy, m = 2) {
    const r = this.catRect;
    return Boolean(r && wx >= r.x - m && wx <= r.x + r.w + m && wy >= r.y - m && wy <= r.y + r.h + m);
  }

  // ── Text layer (CSS px) ────────────────────────────────────────────────────────────────
  /** Room plaques are part of the world: pixel wood frame, text drawn crisp on top. */
  /**
   * Room plaques: on the left of the wall, where the rooms once had a window. The buddy
   * sits in the middle and their helpers on the right, so the name gets the space up to the
   * buddy's head marker and no marker ever lands on it. The buddy's status lamp is at the
   * plaque's right end; when the buddy is at the desk it may tuck under the head marker, which
   * says the same thing.
   */
  drawPlaques(state) {
    const L = this.layout;
    const ctx = this.ctx;
    const s = this.scale;
    const th = this.theme;
    this.plaques = [];
    ctx.font = PLAQUE_FONT;
    for (const z of L.zones) {
      if (z.kind !== 'room' || z.open) continue; // open plan: a name chip instead (drawLabels)
      const comp = state.model && state.model.entities.get(`companion:${z.team.companionId}`);
      const dot = comp ? this.statusColor(comp, state.reduced ? 0 : state.tick) || (comp.status === 'offline' ? th.status.offline : null) : null;
      const x = Math.round(z.x * TILE + 10);
      const y = Math.round(z.y * TILE + 15);
      // While the buddy sits at the desk, the name stops short of their head marker (about 20 px
      // wide, in the middle of the room); when they are away, it may use the whole wall.
      const a = comp && state.office ? state.office.actors.get(comp.id) : null;
      const atDesk = Boolean(a && a.mode === 'sitting' && a.target && a.target.kind === 'desk');
      const limit = atDesk ? (z.x + z.w / 2) * TILE - 11 : (z.x + z.w - 1) * TILE - 4;
      const name = fitText(ctx, z.team.title || '', Math.max(14, limit - (x + 6) - (atDesk ? 0 : dot ? 11 : 0)) * s);
      const textW = Math.ceil(ctx.measureText(name).width / s); // world px
      const lampW = dot ? 11 : 0;
      const w = textW + 12 + lampW;
      const h = 16;
      pxRoundRect(ctx, x, y, w, h, 1, th.night ? '#3e3024' : '#7b5d40');
      pxRoundRect(ctx, x + 1, y + 1, w - 2, h - 2, 1, th.night ? '#56432f' : '#9c7a55');
      ctx.fillStyle = th.night ? '#6a543d' : '#b28c64';
      ctx.fillRect(x + 2, y + 1, w - 4, 1);
      ctx.fillStyle = th.night ? '#2e241b' : '#6a4f36';
      ctx.fillRect(x + 2, y + h - 2, w - 4, 1);
      ctx.fillStyle = th.night ? '#8a7356' : '#d9b78b';
      ctx.fillRect(x + 2, y + 2, 1, 1);
      ctx.fillRect(x + w - 3, y + 2, 1, 1);
      if (dot) {
        const lx = x + w - 13;
        ctx.fillStyle = th.outline;
        ctx.fillRect(lx, y + 4, 8, 8);
        ctx.fillStyle = dot;
        ctx.fillRect(lx + 1, y + 5, 6, 6);
        ctx.fillStyle = mixHex(dot, '#ffffff', 0.4);
        ctx.fillRect(lx + 1, y + 5, 2, 1);
      }
      if (state.xmas) {
        ctx.fillStyle = '#2f6b45';
        ctx.fillRect(x - 4, y + 3, 4, 10);
        ctx.fillRect(x + w, y + 3, 4, 10);
        ctx.fillStyle = '#c9584d';
        ctx.fillRect(x - 3, y + 5, 2, 2);
        ctx.fillRect(x + w + 1, y + 9, 2, 2);
      }
      this.plaques.push({ name, x, y, w, h, dot: Boolean(dot), tx: x + 6 + textW / 2 });
    }
    this.mePlaque(state);
  }

  // ── The owner's office (layout.js placeMe) ──────────────────────────────────────────────────

  /** The owner at their desk, typing like a buddy at work (no typing with reduced motion). */
  /**
   * The owner out of their chair (behavior.js ownerVisit): walking with the note in hand, patting the
   * one answered on the shoulder (a raised hand toward them; facing up, a reach), or waiting beside
   * them. Not a person of the office: no card, no hit box.
   */
  drawOwnerWalk(w, state) {
    const ctx = this.ctx;
    const tick = state.reduced ? 0 : state.tick;
    const slow = Math.floor(tick / 3) % 4;
    let p = { pose: 'stand', facing: w.facing || 'down', frame: 0, dy: 0 };
    if (this.camera) p = { pose: 'stand', facing: 'down', frame: 0, dy: 0 }; // the group photo: stops and faces the camera
    else if (w.mode === 'walking') p = { pose: 'walk', facing: w.facing, frame: tick % 4, dy: 0 };
    else if (w.phase === 'pat') {
      if (w.facing === 'up') p = { pose: 'reach', facing: 'up', frame: slow, dy: 0 };
      else if (w.facing === 'down') p = { pose: 'stand', facing: 'down', frame: 0, dy: (tick >> 1) & 1 ? -1 : 0 };
      else p = { pose: 'chat', facing: w.facing, frame: slow, dy: 0 };
    }
    // The same hat and scarf as at their desk (New Year's party hat, December's, the Spring Festival's scarf).
    const sprite = this.charSprite(OWNER, p.pose, p.facing, p.frame, state.xmas, state.spring, state.party);
    const x = Math.round(w.x);
    const y = Math.round(w.y);
    pxEllipse(ctx, x, y + FOOT, 7, 2, this.theme.shadow);
    const sy = y + FOOT - CHAR_FOOT_Y + p.dy;
    if (sprite) ctx.drawImage(sprite, x - CHAR_W / 2, sy);
    if (w.carry) this.drawPaper(w.carry, x + (p.facing === 'left' ? -8 : p.facing === 'right' ? 8 : p.facing === 'up' ? 9 : -1), sy + 23);
    if (this.platePeople) this.platePeople.push(this.platePerson('me', OWNER, x, sy, this.headRow(OWNER, p.pose, p.facing, p.frame, state.xmas || state.party), p.pose));
  }

  drawOwner(me, state) {
    const tick = state.reduced ? 0 : state.tick;
    const sprite = this.charSprite(OWNER, 'sitFront', 'down', tick % 4, state.xmas, state.spring, state.party);
    if (!sprite) return;
    const x = me.desk.x * TILE + TILE; // the middle of the two-tile desk, as for a buddy
    const y = me.seat.y * TILE + TILE / 2 + SIT_DOWN_DY;
    this.ctx.drawImage(sprite, x - CHAR_W / 2, y + FOOT - CHAR_FOOT_Y);
    // Behind the desk: their plate goes over the desk's front, not over their legs (hidden anyway).
    if (this.platePeople) this.platePeople.push({ ...this.platePerson('me', OWNER, x, y + FOOT - CHAR_FOOT_Y, this.headRow(OWNER, 'sitFront', 'down', 0, state.xmas || state.party), 'sitFront'), feet: (me.desk.y + 1) * TILE - 6 });
  }

  /** Colours of the owner's glass office (open plan): aluminium frames and a light tint of glass. */
  meGlassColors() {
    const th = this.theme;
    return th.night
      ? { frame: '#5f6672', frameHi: '#7b8390', frameLo: '#454b55', glass: 'rgba(130, 170, 215, 0.16)', glint: 'rgba(255, 255, 255, 0.16)' }
      : { frame: '#a6aeb8', frameHi: '#c9cfd6', frameLo: '#8a929d', glass: 'rgba(160, 200, 228, 0.36)', glint: 'rgba(255, 255, 255, 0.6)' };
  }

  /**
   * The owner's office floor (background). Rooms style: a warm tint, like a buddy's room has its
   * own. Open plan: a soft carpet inside the glass, and the glass sides seen from above, thin
   * strips of glass in aluminium from the windows down to the front.
   */
  meFloor(g, z) {
    const th = this.theme;
    const inner = z.inner;
    if (!z.open) {
      const tint = mixHex(th.floor, '#b98a5a', th.night ? 0.1 : 0.08);
      g.fillStyle = tint;
      g.fillRect(inner.x * TILE, inner.y * TILE, inner.w * TILE, inner.h * TILE);
      g.fillStyle = mixHex(tint, '#000000', 0.04);
      for (let yy = inner.y * TILE; yy < (inner.y + inner.h) * TILE; yy += 8) g.fillRect(inner.x * TILE, yy, inner.w * TILE, 1);
      return;
    }
    const col = th.night ? '#2c3038' : '#d9dde2';
    const x0 = z.x * TILE + 14;
    const x1 = (z.x + z.w) * TILE - 14;
    const y0 = z.y * TILE;
    const y1 = (z.y + z.h - 1) * TILE + 12;
    g.fillStyle = col;
    g.fillRect(x0, y0, x1 - x0, y1 - y0);
    g.fillStyle = mixHex(col, '#000000', th.night ? 0.12 : 0.05);
    for (let yy = y0 + 3; yy < y1; yy += 4) for (let xx = x0 + 2 + ((yy >> 2) % 2) * 2; xx < x1 - 1; xx += 4) g.fillRect(xx, yy, 1, 1);
    const c = this.meGlassColors();
    for (const side of [z.x, z.x + z.w - 1]) {
      const sx = side * TILE + 9;
      const top = y0;
      const bottom = (z.y + z.h - 1) * TILE + 17;
      g.fillStyle = c.glass;
      g.fillRect(sx + 1, top, 4, bottom - top);
      g.fillStyle = c.frame;
      g.fillRect(sx, top, 1, bottom - top);
      g.fillRect(sx + 5, top, 1, bottom - top);
      g.fillStyle = c.glint;
      for (let yy = top + 6; yy < bottom - 4; yy += 22) g.fillRect(sx + 2, yy, 1, 7);
      g.fillStyle = c.frameLo;
      for (let yy = top + TILE; yy < bottom - 4; yy += 2 * TILE) g.fillRect(sx, yy, 6, 2); // posts
    }
  }

  /**
   * The glass front of the owner's office (open plan), drawn over their desk and under whoever
   * waits in front of it: two panes either side of an open doorway, a rail along the top and a
   * sill along the bottom, posts at the door and the corners, a glint on each pane.
   */
  meGlassFront(me) {
    const ctx = this.ctx;
    const c = this.meGlassColors();
    const top = me.door.y * TILE - 8;
    const sill = me.door.y * TILE + 15;
    const left = me.x * TILE + 9;
    const right = (me.x + me.w - 1) * TILE + 15;
    const doorL = me.door.x * TILE - 1;
    const doorR = (me.door.x + me.door.w) * TILE + 1;
    for (const [a, b] of [[left, doorL], [doorR, right]]) {
      ctx.fillStyle = c.glass;
      ctx.fillRect(a, top + 2, b - a, sill - top - 2);
      ctx.fillStyle = c.glint;
      ctx.fillRect(a + 5, top + 5, 1, 9);
      ctx.fillRect(a + 7, top + 4, 1, 5);
      ctx.fillStyle = c.frame;
      ctx.fillRect(a, top, b - a, 2); // top rail
      ctx.fillStyle = c.frameHi;
      ctx.fillRect(a, top, b - a, 1);
      ctx.fillStyle = c.frameLo;
      ctx.fillRect(a, sill, b - a, 3); // sill
      ctx.fillStyle = c.frame;
      for (const px of [a, b - 2]) ctx.fillRect(px, top, 2, sill - top + 3); // posts
    }
    // Over the doorway: the transom bar between the door posts.
    ctx.fillStyle = c.frame;
    ctx.fillRect(doorL, top, doorR - doorL, 2);
    ctx.fillStyle = c.frameHi;
    ctx.fillRect(doorL, top, doorR - doorL, 1);
  }

  /**
   * The owner's office says whose it is, as a plaque, drawn before the markers over heads (so the
   * "?" of whoever waits at its door shows over it) and kept clear by name tags and bubbles. Rooms
   * style: a wooden plaque on its wall, like a buddy's. Open plan: a slate sign on the glass right of
   * the doorway, like a door sign: the line runs left from the door, so the "?" over the heads of
   * those waiting leave it readable.
   */
  mePlaque(state) {
    const me = this.layout.me;
    if (!me || !state.t) return;
    const ctx = this.ctx;
    const s = this.scale;
    const th = this.theme;
    ctx.font = PLAQUE_FONT;
    // Open plan: from the tile right of the door to the glass at the right-hand side.
    const signL = (me.door.x + 2) * TILE;
    const room = me.open ? (me.x + me.w) * TILE - 6 - signL : (me.w - 1) * TILE - 20;
    const name = fitText(ctx, state.t('me_office'), room * s);
    const textW = Math.ceil(ctx.measureText(name).width / s);
    const w = textW + 12;
    const h = me.open ? 14 : 16;
    const x = Math.round(me.open ? signL + (room - w) / 2 : me.x * TILE + 10);
    const y = Math.round(me.open ? me.door.y * TILE - 9 : me.y * TILE + 15);
    if (me.open) {
      const c = this.meGlassColors();
      pxRoundRect(ctx, x, y, w, h, 1, c.frameLo);
      pxRoundRect(ctx, x + 1, y + 1, w - 2, h - 2, 1, th.night ? '#2b313b' : '#3f4756');
      ctx.fillStyle = th.night ? '#3b4350' : '#56607a';
      ctx.fillRect(x + 2, y + 1, w - 4, 1);
    } else {
      pxRoundRect(ctx, x, y, w, h, 1, th.night ? '#3e3024' : '#7b5d40');
      pxRoundRect(ctx, x + 1, y + 1, w - 2, h - 2, 1, th.night ? '#56432f' : '#9c7a55');
      ctx.fillStyle = th.night ? '#6a543d' : '#b28c64';
      ctx.fillRect(x + 2, y + 1, w - 4, 1);
      ctx.fillStyle = th.night ? '#2e241b' : '#6a4f36';
      ctx.fillRect(x + 2, y + h - 2, w - 4, 1);
      if (state.xmas) {
        ctx.fillStyle = '#2f6b45';
        ctx.fillRect(x - 4, y + 3, 4, 10);
        ctx.fillRect(x + w, y + 3, 4, 10);
        ctx.fillStyle = '#c9584d';
        ctx.fillRect(x - 3, y + 5, 2, 2);
        ctx.fillRect(x + w + 1, y + 9, 2, 2);
      }
    }
    this.plaques.push({ name, x, y, w, h, dot: false, tx: x + 6 + textW / 2 });
  }

  /**
   * The owner's office as an obstacle for name tags and bubbles (canvas CSS px): from just above its
   * top to its front, so nothing covers the owner at their desk.
   */
  meBox() {
    const me = this.layout.me;
    if (!me) return null;
    const s = this.scale;
    const top = me.open ? me.y * TILE - 4 : me.y * TILE;
    return { x: me.x * TILE * s, y: top * s, w: me.w * TILE * s, h: ((me.door.y + 1) * TILE - 6 - top) * s };
  }

  /** The names on the room plaques (screen resolution; called with the CSS transform set). */
  drawPlaqueText() {
    const ctx = this.ctx;
    const s = this.scale;
    ctx.font = PLAQUE_FONT;
    ctx.fillStyle = '#fbf3e4';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const p of this.plaques || []) ctx.fillText(p.name, p.tx * s, (p.y + p.h / 2) * s + 0.5);
    ctx.textAlign = 'left';
  }

  drawLabels(state) {
    const L = this.layout;
    const ctx = this.ctx;
    const s = this.scale;
    const th = this.theme;
    const t = state.t;
    this.labelRects = [];
    // Santa's sleigh going by under an area's name (the few seconds it passes): the name steps back, faint,
    // rather than cover him.
    const sleigh = this.bearer && this.bearer.santa ? this.bearer.boxes.slice(0, 2) : [];
    const passing = (x, y, w, h) => sleigh.some((b) => x < (b.x + b.w - 5) * s && (b.x + 5) * s < x + w && y < (b.y + b.h - 5) * s && (b.y + 5) * s < y + h);
    ctx.textBaseline = 'middle';
    // Zone labels: Cindy-style chips (elevated surface, hairline border, colour only in the dot).
    ctx.font = this.smallType ? LABEL_FONT_SM : LABEL_FONT;
    ctx.textAlign = 'left';
    for (const z of L.zones) {
      if ((z.kind === 'room' && !z.open) || z.kind === 'lobby') continue;
      if (z.kind === 'lounge' && L.style === 'open') continue; // open plan: no names on the lounges
      let text = '';
      // Open plan: a buddy's name chip sits above their area like a project's, with their status in
      // the dot (what the plaque's lamp showed).
      const buddy = z.kind === 'room' ? state.model && state.model.entities.get(`companion:${z.team.companionId}`) : null;
      if (z.kind === 'room') text = z.team.title;
      else if (z.kind === 'lounge') text = t(loungeKey(z));
      else if (z.kind === 'team') text = z.team.title;
      else if (z.kind === 'standalone') text = t('team_standalone');
      else if (z.kind === 'remote') text = t('team_remote', { name: z.team.title });
      if (!text) continue;
      // The chip stays inside its block, so names of blocks side by side never overlap: a name
      // that does not fit is cut with an ellipsis, and the full name shows on hover (app.js).
      const full = text;
      const extra = z.overflow ? ' ' + t('more', { n: z.overflow }) : '';
      // Dots are reserved for status: only a buddy's chip has one.
      const dot = buddy ? this.statusColor(buddy, state.reduced ? 0 : state.tick) || (buddy.status === 'offline' ? th.status.offline : th.textSoft) : null;
      const dotW = dot ? 12 : 0;
      let h = this.smallType ? 18 : 20;
      let x = z.x * TILE * s + 4 * s;
      let y = z.y * TILE * s - h - 4;
      let room = z.w * TILE * s - 8 - 16 - dotW - (extra ? ctx.measureText(extra).width : 0);
      // Open plan: a buddy's name is a plate on the front of their desk, right under them, as wide as their place and the tiles either side allow; a
      // longer name is cut (the full name on hover).
      let plate = null;
      if (z.kind === 'room' && z.open) {
        const own = [...L.desks.values()].find((d) => d.teamId === z.teamId && d.facing === 'down');
        if (own) {
          plate = own;
          room = (3 * TILE - 6) * s - 16 - dotW;
        }
      }
      text = fitText(ctx, full, room);
      const tw = ctx.measureText(text + extra).width;
      const w = Math.ceil(tw) + 16 + dotW;
      if (plate) {
        // A smaller plate on the desk's front panel (furniture.js buddyBench: rows 37–44).
        h = 15;
        x = Math.round((plate.desk.x + plate.desk.w / 2) * TILE * s - w / 2);
        y = Math.round((plate.desk.y * TILE + 22) * s - h / 2);
        // Kept on the desk where it has no end on that side (closed up to the next desk, layout.js).
        const bench = L.furniture.find((f) => f.type === 'buddyBench' && f.y === plate.desk.y && plate.desk.x >= f.x && plate.desk.x < f.x + f.w);
        if (bench) x = Math.max(Math.round((bench.x * TILE + 3) * s), Math.min(x, Math.round(((bench.x + bench.w) * TILE - 3) * s) - w));
      }
      const faint = passing(x, y, w, h);
      if (faint) ctx.globalAlpha = 0.25;
      this.chip(x, y, w, h, plate ? 6 : 8);
      if (dot) {
        ctx.fillStyle = dot;
        ctx.beginPath();
        ctx.arc(x + 12, y + h / 2, 3.5, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = th.label;
      ctx.fillText(text, x + 8 + dotW, y + h / 2 + 0.5);
      if (extra) {
        ctx.fillStyle = th.textSoft;
        ctx.fillText(extra, x + 8 + dotW + ctx.measureText(text).width, y + h / 2 + 0.5);
      }
      if (faint) ctx.globalAlpha = 1;
      this.labelRects.push({ x, y, w, h, full: full + extra, cut: text !== full, key: z.key });
    }
  }

  /** The zone name chip under a point (canvas CSS px), with its full text: for the hover tip. */
  labelAt(cssX, cssY) {
    for (const r of this.labelRects || []) if (cssX >= r.x && cssX < r.x + r.w && cssY >= r.y && cssY < r.y + r.h) return r;
    return null;
  }

  /**
   * Project tasks a buddy sent: a small tag in the aisle under the chair, "阿杏派", with a dot and
   * a border in that buddy's colour (the colour their room floor is tinted with). It stays inside
   * the desk's 4-tile cell, so neighbours never overlap: a long name is cut ("一个很长的…派"), at
   * worst to its first character. The owner's own tasks get no tag. Hover shows the full card.
   */
  drawSentTags(state) {
    const L = this.layout;
    const ctx = this.ctx;
    const s = this.scale;
    const th = this.theme;
    const t = state.t;
    this.sentRects = new Map();
    const entities = state.model ? state.model.entities : null;
    if (!entities) return;
    ctx.font = this.smallType ? TAG_FONT_SM : TAG_FONT;
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    const tagged = [...L.desks].filter(([id, d]) => {
      const e = entities.get(id);
      return e && e.delegatedById && showsSentTag(e, L.zones.find((z) => z.teamId === d.teamId));
    });
    for (const [id, d] of tagged) {
      const e = entities.get(id);
      const room = L.zones.find((z) => z.kind === 'room' && z.team.companionId === e.delegatedById);
      const color = room ? lookFor(room.team.seed, 'companion', this.companionIndex.get(e.delegatedById) || 0).clothes : th.textSoft;
      const h = this.smallType ? 15 : 16;
      // A place at a shared desk is narrower: its tag may still take a desk's width when the
      // places either side have none.
      const crowded = d.cellW && tagged.some(([oid, od]) => oid !== id && od.desk.y === d.desk.y && Math.abs(od.desk.x - d.desk.x) < DESK_CELL_W);
      const maxW = ((crowded ? d.cellW : DESK_CELL_W) * TILE - 6) * s;
      const fit = (name) => t('sentTag', { name });
      let text = fit(e.delegatedBy);
      const room4 = (txt) => Math.ceil(ctx.measureText(txt).width) + 24;
      if (room4(text) > maxW) {
        const chars = Array.from(e.delegatedBy);
        let n = chars.length - 1;
        while (n > 1 && room4(fit(chars.slice(0, n).join('') + '…')) > maxW) n--;
        text = n > 1 ? fit(chars.slice(0, n).join('') + '…') : fit(chars[0] || '?');
      }
      const w = Math.min(maxW, room4(text));
      const cx = (d.desk.x + d.desk.w / 2) * TILE * s;
      const x = Math.round(Math.max(2, Math.min(L.w * TILE * s - w - 2, cx - w / 2)));
      const y = Math.round(((d.seat.y + 1) * TILE + 3) * s);
      ctx.globalAlpha = e.quiet ? 0.62 : 1;
      ctx.fillStyle = th.labelBg;
      roundRect(ctx, x, y, w, h, 8);
      ctx.fill();
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.25;
      roundRect(ctx, x + 0.75, y + 0.75, w - 1.5, h - 1.5, 7.5);
      ctx.stroke();
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(x + 9, y + h / 2, 3.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = th.label;
      ctx.fillText(text, x + 16, y + h / 2 + 0.5);
      ctx.globalAlpha = 1;
      this.sentRects.set(id, { x, y, w, h });
    }
  }

  chip(x, y, w, h, r) {
    const ctx = this.ctx;
    const th = this.theme;
    ctx.fillStyle = th.labelBg;
    roundRect(ctx, x, y, w, h, r);
    ctx.fill();
    ctx.strokeStyle = th.labelEdge;
    ctx.lineWidth = 1;
    roundRect(ctx, x + 0.5, y + 0.5, w - 1, h - 1, r);
    ctx.stroke();
  }

  /**
   * The group photo with names (photo.js, the photo window's switch): a small plate by each person
   * — a buddy's name, a task's or conversation's title cut short (PLATE_CHARS), the owner's 「我」 /
   * "Me" — placed by placePlates clear of each other, of every face, of the markers over heads and
   * of the names, plaques and tags the office shows. Text layer (CSS px). Returns the plates' rects.
   */
  drawNamePlates(state) {
    const ctx = this.ctx;
    const s = this.scale;
    const th = this.theme;
    const t = state.t;
    ctx.font = PLATE_FONT;
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    const rank = (e) => (e.kind === 'me' ? 0 : e.kind === 'companion' ? 1 : e.kind === 'worker' ? 3 : 2);
    const people = this.platePeople
      .map((p) => {
        const e = p.entity;
        const raw = e.kind === 'me' ? t('photo_me') : e.kind === 'companion' ? e.name : e.title || e.subagentType || t(e.kind === 'worker' ? 'kind_worker' : 'untitled');
        const text = fitText(ctx, String(raw || ''), (e.kind === 'companion' || e.kind === 'me' ? 8 : PLATE_CHARS) * 10);
        if (!text) return null;
        const w = Math.ceil(ctx.measureText(text).width) + 2 * PLATE_PAD;
        const at = (v) => Math.round(v * s);
        return {
          id: p.id, text, rank: rank(e), w, cx: p.cx * s, feet: at(p.feet), top: at(p.top), left: at(p.left), right: at(p.right), chest: at(p.chest),
          face: { x: at(p.face.x), y: at(p.face.y), w: at(p.face.w), h: at(p.face.h) },
        };
      })
      .filter(Boolean)
      .sort((p, q) => p.rank - q.rank || p.top - q.top || p.cx - q.cx);
    // What the office shows that a plate must not cover: the area names and plaques, the "X派" tags,
    // the "+N" badges and every marker over a head.
    const blocked = (this.labelRects || []).slice();
    for (const p of this.plaques || []) blocked.push({ x: p.x * s - 2, y: p.y * s - 2, w: p.w * s + 4, h: p.h * s + 4 });
    for (const r of (this.sentRects || new Map()).values()) blocked.push(r);
    for (const pid of (this.foldRects || new Map()).keys()) blocked.push(this.foldBox(pid));
    for (const a of state.office.actors.values()) if (a.iconRect) blocked.push({ x: a.iconRect.x * s, y: a.iconRect.y * s, w: a.iconRect.w * s, h: a.iconRect.h * s });
    const plates = placePlates(people, blocked, this.layout.w * TILE * s, this.layout.h * TILE * s);
    const textOf = new Map(people.map((p) => [p.id, p.text]));
    for (const r of plates) {
      this.chip(r.x, r.y, r.w, r.h, 6);
      ctx.fillStyle = th.label;
      ctx.fillText(textOf.get(r.id), r.x + PLATE_PAD, r.y + r.h / 2 + 0.5);
    }
    this.plates = plates.map((r) => ({ ...r, text: textOf.get(r.id) })); // for tests
    return plates;
  }

  /** Who needs attention, as persistent name tags; then speech bubbles, avoiding everything. */
  drawTagsAndBubbles(state) {
    const { office, bubbles, now } = state;
    const ctx = this.ctx;
    const s = this.scale;
    const th = this.theme;
    const taken = (this.labelRects || []).slice();
    for (const p of this.plaques || []) taken.push({ x: p.x * s - 2, y: p.y * s - 2, w: p.w * s + 4, h: p.h * s + 4 });
    // Open plan: a "+N" badge sits at a helper's feet, right where the next row's tags go, and a
    // tag may go under a chair, where the "X派" tags are.
    if (this.layout.style === 'open') {
      for (const pid of (this.foldRects || new Map()).keys()) taken.push(this.foldBox(pid));
      for (const r of (this.sentRects || new Map()).values()) taken.push(r);
      // No tag or bubble on a buddies' desk (top and front, furniture.js buddyBench): the desks
      // their conversations sit at are close in front of them.
      for (const f of this.layout.furniture) if (f.type === 'buddyBench') taken.push({ x: f.x * TILE * s, y: (f.y * TILE - 13) * s, w: f.w * TILE * s, h: 43 * s });
      // Nor on a desk in front of a buddy, from its monitor to its chair (a row of buddies may sit
      // right under it in a narrow window).
      const buddyTeams = new Set(this.layout.zones.filter((z) => z.kind === 'room').map((z) => z.teamId));
      for (const d of this.layout.desks.values()) {
        if (d.facing === 'up' && buddyTeams.has(d.teamId)) taken.push({ x: d.desk.x * TILE * s, y: (d.desk.y * TILE - 25) * s, w: d.desk.w * TILE * s, h: (25 + 2 * TILE) * s });
      }
    }
    // Nothing over the owner at their desk in their own office.
    const meBox = this.meBox();
    if (meBox) taken.push(meBox);
    // The group photo's name plates (drawNamePlates) take their places first.
    for (const r of this.plateRects || []) taken.push(r);
    const apart = (r, list) => !list.some((q) => r.x < q.x + q.w + 3 && q.x < r.x + r.w + 3 && r.y < q.y + q.h + 3 && q.y < r.y + r.h + 3);
    const free = (r) => apart(r, taken);
    const clampX = (x, w) => Math.max(4, Math.min(this.layout.w * TILE * s - w - 4, x));
    // People (sprites) are soft obstacles: bubbles try not to cover anyone.
    const people = (this.hits || []).map((h) => ({ x: h.x * s, y: h.y * s, w: h.w * s, h: h.h * s, id: h.id }));
    const clearOfPeople = (r, self) => !people.some((q) => q.id !== self && r.x < q.x + q.w && q.x < r.x + r.w && r.y < q.y + q.h && q.y < r.y + r.h);
    // Whoever brings the afternoon tea: a person on the way, and by the table nothing goes over them.
    const bearer = this.bearer;
    const bearerBoxes = (bearer ? bearer.boxes : []).map((b) => ({ x: b.x * s, y: b.y * s, w: b.w * s, h: b.h * s, id: 'bearer' }));
    (bearer && bearer.standing ? taken : people).push(...bearerBoxes);
    // Icons above heads count as occupied space.
    for (const a of office.actors.values()) if (a.iconRect && (a.entity.status === 'awaiting' || a.entity.status === 'error' || a.entity.status === 'done')) taken.push({ x: a.iconRect.x * s, y: a.iconRect.y * s, w: a.iconRect.w * s, h: a.iconRect.h * s });
    // 1. Name tags.
    const prio = { error: 0, awaiting: 1, done: 2 };
    const tagged = [...office.actors.values()]
      // People on the move carry no tag: a tag drifting across another team reads as that team's.
      // The person under the pointer (or selected) always gets one, even while walking.
      .filter((a) => {
        if (!a.entity || a.screenX == null) return false;
        if (this.plateRects) return false; // the photo with names: everyone has a plate instead
        if (state.hoverId === a.id || state.selectedId === a.id) return true;
        if (a.mode === 'walking' || a.mode === 'waiting') return false;
        const e = a.entity;
        return e.status === 'error' || e.status === 'awaiting' || (e.status === 'done' && (e.unread || now - (e.lastActivityAt || 0) < 10 * 60000));
      })
      .sort((p, q) => {
        const pin = (a) => (a.id === state.hoverId ? 0 : a.id === state.selectedId ? 1 : 2);
        return pin(p) - pin(q) || (prio[p.entity.status] ?? 3) - (prio[q.entity.status] ?? 3);
      });
    ctx.font = this.smallType ? TAG_FONT_SM : TAG_FONT;
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    this.tagRects = new Map();
    for (const a of tagged) {
      const e = a.entity;
      const full = e.kind === 'companion' ? e.name : fitChars(ctx, e.title || state.t('untitled'), 9);
      if (!full) continue;
      const h = this.smallType ? 16 : 18;
      const iconTop = a.iconRect ? a.iconRect.y : this.headTop(a);
      // Try the full tag, then a shorter one, above the marker; then beside it with a leader.
      let r = null;
      let side = false;
      let name = full;
      // In the lounge a tag sits right above its person or not at all: drifting tags there end up
      // next to someone else (the hover card still names anyone).
      const onBreak = a.mode === 'activity';
      const pinned = state.hoverId === a.id || state.selectedId === a.id;
      // Open plan, at a shared desk: the project's name is just above the first row's markers, so
      // a tag that cannot go above its marker goes under the chair, in the aisle (under the "X派"
      // tag when there is one), instead of out to the side over a neighbour's monitor. The same at
      // a desk in front of a buddy, whose own desk is just above.
      const sd = !onBreak && a.mode === 'sitting' && a.target && a.target.kind === 'desk' ? this.layout.desks.get(a.id) : null;
      // In the line at the owner's door the office is right above them: under their feet instead.
      const inLine = a.mode === 'standing' && a.target && a.target.kind === 'queue';
      const under = inLine ? Math.round(((a.target.y + 1) * TILE + 1) * s) : sd && (sd.cellW || (this.layout.style === 'open' && sd.facing === 'up')) ? Math.round(((sd.seat.y + 1) * TILE + 3) * s) : null;
      for (const candidate of [full, fitChars(ctx, full, 5)]) {
        const w = Math.ceil(ctx.measureText(candidate).width) + 20;
        const x = clampX(Math.round(a.screenX * s - w / 2), w);
        // 4 px above the marker: clear of the person's own icon (free() keeps a 3 px margin).
        const y = Math.round(iconTop * s - h - 4);
        const spots = onBreak ? [{ x, y, w, h }] : [{ x, y, w, h }, { x, y: y - h - 3, w, h }];
        if (under != null) spots.push({ x, y: under, w, h }, { x, y: under + h + 3, w, h });
        for (const rr of spots) {
          // Under the chair is the next row's floor, where someone may sit (a row of buddies).
          const belowChair = under != null && rr.y >= under;
          if (free(rr) && (!onBreak || pinned || clearOfPeople(rr, a.id)) && (!belowChair || clearOfPeople(rr, a.id))) {
            r = rr;
            name = candidate;
            break;
          }
        }
        if (r) break;
      }
      if (!r && onBreak && !pinned) continue;
      if (!r) {
        name = fitChars(ctx, full, 5);
        const w = Math.ceil(ctx.measureText(name).width) + 20;
        r = { x: clampX(Math.round(a.screenX * s + 15 * s), w), y: Math.round(this.headTop(a) * s), w, h };
        side = true;
        if (!free(r)) {
          // The pointed-at person is named no matter what: right above their marker.
          if (a.id !== state.hoverId && a.id !== state.selectedId) continue;
          r = { x: clampX(Math.round(a.screenX * s - w / 2), w), y: Math.round(iconTop * s - h - 4), w, h };
          side = false;
        }
      }
      taken.push(r);
      this.tagRects.set(a.id, r);
      if (side) {
        // A short leader line ties a side-placed tag to its owner.
        ctx.strokeStyle = th.labelEdge;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(r.x + 0.5, r.y + h / 2);
        ctx.lineTo(Math.round(a.screenX * s) + 0.5, Math.round((a.screenY + 2) * s));
        ctx.stroke();
      }
      this.chip(r.x, r.y, r.w, r.h, 9);
      ctx.fillStyle = e.status === 'error' || e.status === 'awaiting' || e.status === 'done' ? th.status[e.status] : th.textSoft;
      ctx.beginPath();
      ctx.arc(r.x + 10, r.y + h / 2, 3.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = th.label;
      ctx.fillText(name, r.x + 17, r.y + h / 2 + 0.5);
    }
    // 1b. Empty desks (quiet tasks): a dimmed name tag right above the monitor, only where it fits
    //     (bubbles may cover it). The pointed-at or selected one is named no matter what.
    this.quietTagRects = new Map();
    const entities = state.model ? state.model.entities : new Map();
    const quietTaken = [];
    const clearQ = (r) => !quietTaken.some((q) => r.x < q.x + q.w + 3 && q.x < r.x + r.w + 3 && r.y < q.y + q.h + 3 && q.y < r.y + r.h + 3);
    const quietIds = [...(this.quietIds || [])].sort((p, q) => {
      const pin = (id) => (id === state.hoverId || id === state.selectedId ? 0 : 1);
      return pin(p) - pin(q) || (entities.get(q).lastActivityAt || 0) - (entities.get(p).lastActivityAt || 0);
    });
    for (const id of quietIds) {
      const e = entities.get(id);
      const d = this.layout.desks.get(id);
      if (!e || !d) continue;
      const pinned = id === state.hoverId || id === state.selectedId;
      const h = this.smallType ? 16 : 18;
      const cx = (d.desk.x + d.desk.w / 2) * TILE * s;
      const y = Math.round((d.desk.y * TILE - 19) * s - h - 2);
      let r = null;
      let name = '';
      for (const candidate of [fitChars(ctx, e.title || state.t('untitled'), 9), fitChars(ctx, e.title || state.t('untitled'), 5)]) {
        const w = Math.ceil(ctx.measureText(candidate).width) + 20;
        const rr = { x: clampX(Math.round(cx - w / 2), w), y, w, h };
        if (pinned || (free(rr) && clearQ(rr))) {
          r = rr;
          name = candidate;
          break;
        }
      }
      if (!r) continue;
      quietTaken.push(r);
      if (pinned) taken.push(r);
      this.quietTagRects.set(id, r);
      ctx.globalAlpha = pinned ? 1 : 0.62;
      this.chip(r.x, r.y, r.w, r.h, 9);
      ctx.globalAlpha = 1;
      ctx.strokeStyle = th.textSoft;
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      ctx.arc(r.x + 10, r.y + h / 2, 3, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = pinned ? th.label : th.textSoft;
      ctx.fillText(name, r.x + 17, r.y + h / 2 + 0.5);
    }
    // 2. Speech bubbles.
    this.bubbleRects = new Map();
    const list = [];
    for (const [id, b] of bubbles) {
      const a = office.actors.get(id);
      if (!a || a.screenX == null) continue;
      list.push({ a, b });
    }
    const bprio = { awaiting: 0, error: 1, say: 2, done: 3 };
    list.sort((p, q) => (bprio[p.b.kind] ?? 5) - (bprio[q.b.kind] ?? 5));
    ctx.font = this.smallType ? BUBBLE_FONT_SM : BUBBLE_FONT;
    const lineH = this.smallType ? 15 : 17;
    const padY = this.smallType ? 5 : 6;
    if (bearer && bearer.says) {
      // 「下午茶到啦」, the few seconds they stay by the table: always shown, right over their head, out to one
      // side of it where the table with the tea on it or a tag is in the way (with something everywhere,
      // only clear of the table), and then just there until they go.
      const lines = this.wrap(bearer.says, (this.layout.narrow ? 172 : BUBBLE_MAX_W) - 24, 2);
      const w = Math.ceil(Math.max(...lines.map((l) => ctx.measureText(l).width))) + 24;
      const h = lines.length * lineH + 2 * padY;
      const ax = bearer.head.x * s;
      const top = bearer.head.y * s;
      const spots = [ax - w / 2, ax - 13, ax - w + 13].map((x) => ({ x: clampX(Math.round(x), w), y: Math.max(2, Math.round(top - h - 7)), w, h }));
      const clear = spots.map((r) => apart(r, bearerBoxes));
      let i = this.saidAt && this.saidAt.at === bearer.at ? this.saidAt.i : -1;
      if (!clear[i]) i = spots.findIndex(free);
      if (i < 0) i = Math.max(0, clear.indexOf(true));
      this.saidAt = { at: bearer.at, i };
      taken.push(spots[i]);
      this.bubbleFrame(spots[i], ax, top, null);
      ctx.fillStyle = th.bubbleText;
      lines.forEach((l, n) => ctx.fillText(l, spots[i].x + 12, spots[i].y + padY + lineH / 2 + 0.5 + n * lineH));
    }
    for (const { a, b } of list) {
      // The narrow sidebar gets one-line bubbles: two lines there cover half the width and outshout
      // the "?" and "!" signs (the whole reply is in the hover card and the side panel).
      const maxW = this.layout.narrow ? 172 : BUBBLE_MAX_W;
      const lines = this.wrap(b.text, maxW - 24, this.layout.narrow ? 1 : 2);
      const w = Math.min(maxW, Math.ceil(Math.max(...lines.map((l) => ctx.measureText(l).width))) + 24);
      const h = lines.length * lineH + 2 * padY;
      const ax = a.screenX * s;
      const tag = this.tagRects.get(a.id);
      const anchorTop = tag ? tag.y : (a.iconRect ? a.iconRect.y : this.headTop(a)) * s;
      // Someone in a lounge keeps their bubble inside that lounge, so it never points elsewhere.
      const lz = a.mode === 'activity' ? (this.layout.lounges || []).find((z) => a.x >= z.x * TILE && a.x < (z.x + z.w) * TILE && a.y >= z.y * TILE && a.y < (z.y + z.h) * TILE) : null;
      const x = lz && w <= lz.w * TILE * s - 8 ? Math.max(lz.x * TILE * s + 4, Math.min((lz.x + lz.w) * TILE * s - w - 4, Math.round(ax - w / 2))) : clampX(Math.round(ax - w / 2), w);
      const y0 = Math.round(anchorTop - h - 7);
      const bottom = this.layout.h * TILE * s - 2;
      // Stay close to the speaker: right above, else right below the feet, else one more step up
      // (with 24 px tiles that step usually lands beyond the team's label, far from the speaker);
      // last resort: just on top of things. A bubble asked for by a click never drifts away. The
      // rotating "done" bubbles are only shown right above or below their speaker, over nobody
      // (the ✓ and the hover card carry the reply otherwise).
      const auto = b.kind === 'done';
      // A buddy at their desk in the open plan: right below its front too (the feet are behind the
      // desk), where nothing sits, when the floor above them is taken (a row of buddies right under
      // the desks in front of the row above).
      const own = this.layout.style === 'open' && a.mode === 'sitting' && a.target && a.target.kind === 'desk' ? this.layout.desks.get(a.id) : null;
      const belowDesk = own && own.facing === 'down' ? [Math.round(((own.desk.y + 1) * TILE + BENCH_DROP + 3) * s)] : [];
      const spots = (auto ? [y0, Math.round((a.screenY + 33) * s), ...belowDesk] : [y0, Math.round((a.screenY + 33) * s), ...belowDesk, y0 - h - 6])
        .map((y) => ({ x, y, w, h }))
        .filter((r) => r.y > 2 && r.y + r.h <= bottom);
      let placed = spots.find((r) => free(r) && clearOfPeople(r, a.id)) || (auto ? null : spots.find(free)) || null;
      if (!placed) {
        if (b.kind !== 'say' && b.kind !== 'awaiting' && b.kind !== 'error') continue;
        placed = { x, y: Math.max(2, y0), w, h };
      }
      taken.push(placed);
      this.bubbleRects.set(a.id, placed);
      const edge = b.kind === 'awaiting' ? th.status.awaiting : b.kind === 'error' ? th.status.error : b.kind === 'done' ? th.status.done : null;
      this.bubbleFrame(placed, ax, anchorTop, edge);
      ctx.fillStyle = th.bubbleText;
      lines.forEach((l, i) => ctx.fillText(l, placed.x + 12, placed.y + padY + lineH / 2 + 0.5 + i * lineH));
    }
  }

  /** Cindy-like bubble: elevated surface, hairline border, a status accent bar, small tail. */
  bubbleFrame(r, ax, anchorTop, accent) {
    const ctx = this.ctx;
    const th = this.theme;
    const below = r.y > anchorTop;
    const tx = Math.max(r.x + 12, Math.min(r.x + r.w - 12, ax));
    ctx.fillStyle = th.bubble;
    roundRect(ctx, r.x, r.y, r.w, r.h, 12);
    ctx.fill();
    ctx.beginPath();
    if (below) {
      ctx.moveTo(tx - 5, r.y + 1);
      ctx.lineTo(tx, r.y - 5);
      ctx.lineTo(tx + 5, r.y + 1);
    } else {
      ctx.moveTo(tx - 5, r.y + r.h - 1);
      ctx.lineTo(tx, r.y + r.h + 5);
      ctx.lineTo(tx + 5, r.y + r.h - 1);
    }
    ctx.fill();
    ctx.strokeStyle = th.labelEdge;
    ctx.lineWidth = 1;
    roundRect(ctx, r.x + 0.5, r.y + 0.5, r.w - 1, r.h - 1, 12);
    ctx.stroke();
    if (accent) {
      ctx.fillStyle = accent;
      roundRect(ctx, r.x + 4, r.y + 6, 3, r.h - 12, 1.5);
      ctx.fill();
    }
  }

  /** Wrap text into lines: CJK may break anywhere, Latin words stay whole when possible. */
  wrap(text, maxW, maxLines) {
    const ctx = this.ctx;
    const tokens = String(text || '').match(/[A-Za-z0-9_'"().,:;!?/@#%&*+=<>\-]+\s*|\s+|./gu) || [];
    const lines = [];
    let cur = '';
    const push = () => {
      lines.push(cur.replace(/\s+$/, ''));
      cur = '';
    };
    for (const tok of tokens) {
      if (ctx.measureText(cur + tok).width <= maxW) {
        cur += tok;
        continue;
      }
      if (cur) push();
      if (lines.length === maxLines) break;
      // A single token wider than a line (long URL / identifier): split it by characters.
      let piece = tok.replace(/^\s+/, '');
      while (ctx.measureText(piece).width > maxW && lines.length < maxLines) {
        let cut = Array.from(piece);
        let n = cut.length;
        while (n > 1 && ctx.measureText(cut.slice(0, n).join('')).width > maxW) n--;
        cur = cut.slice(0, n).join('');
        push();
        piece = cut.slice(n).join('');
      }
      if (lines.length === maxLines) break;
      cur = piece;
    }
    if (cur && lines.length < maxLines) push();
    const consumed = lines.join('').replace(/\s+/g, '').length;
    const total = String(text || '').replace(/\s+/g, '').length;
    if (lines.length && consumed < total) {
      let last = Array.from(lines[lines.length - 1]);
      while (last.length > 1 && ctx.measureText(last.join('') + '…').width > maxW) last.pop();
      lines[lines.length - 1] = last.join('').replace(/\s+$/, '') + '…';
    }
    return lines.length ? lines : [''];
  }

  // ── The area the pointer is in ─────────────────────────────────────────────────────────
  /**
   * The area of whoever the pointer rests on (state.hoverId), so its desks can be told apart from
   * the next area's: the zone of their team (their project, the conversations, their computer, their
   * buddy) while they sit at their desk or on a stool there, or are anywhere in that area; an empty
   * desk's (nobody there, out for lunch, or away in the lounge: the page says the pointer is on the
   * desk, state.hoverDesk, hitTest's `desk`); for a "+N" badge, the area of the desk it is by. Null
   * for anything else: the whiteboard; someone away from their area (in the lounge, in the line at
   * the owner's door, on their way somewhere: the pointer is on them there, not on their area); the
   * lounge and the owner's own office, which are no team's; arrange mode, which outlines every block
   * itself; the group photo, which has no pointer.
   */
  hoverArea(state) {
    const id = state.hoverId;
    if (!id || this.camera || (state.arrange && state.arrange.on) || !state.model) return null;
    const fold = typeof id === 'string' && id.startsWith('fold:') ? id.slice(5) : null;
    const e = state.model.entities.get(fold || id);
    const z = e && e.teamId ? this.layout.zones.find((q) => q.teamId === e.teamId) : null;
    if (!z || fold) return z || null;
    const a = state.office && state.office.actors.get(id);
    // Seated is at a desk or on a stool of their own area, even a stool just outside its block (a
    // helper beside a buddy's place in the open plan).
    if (!a || a.mode === 'out' || a.mode === 'sitting' || state.hoverDesk) return z;
    const inside = a.x >= z.x * TILE && a.x < (z.x + z.w) * TILE && a.y >= z.y * TILE && a.y < (z.y + z.h) * TILE;
    return inside ? z : null;
  }

  /**
   * Which area is lit this frame (this.lit, for drawLitArea): the pointer's (hoverArea), outlined in
   * full at once rather than faded in, so it is there as the pointer arrives (the page draws a frame
   * right away when the pointer moves onto someone: app.js _onHover); none when it is on no one's area.
   */
  lightArea(state) {
    this.lit.zone = this.hoverArea(state);
  }

  /**
   * The lit area's outline: a thin line of the theme's blue, faint, round the block as arrange mode
   * frames it (blockRect: the area and the name chip above it) with its rounded corners, and the
   * lightest wash of the same blue inside; the name chip keeps its own look. Canvas CSS px (called
   * with the CSS transform set); the line stays inside the canvas when an area is at its edge.
   */
  drawLitArea() {
    const { zone } = this.lit;
    if (!zone) return;
    const ctx = this.ctx;
    const th = this.theme;
    const L = this.layout;
    const r = this.blockRect(zone);
    const x0 = Math.max(1, r.x + 1);
    const y0 = Math.max(1, r.y + 1);
    const x1 = Math.min(L.w * TILE * this.scale - 1, r.x + r.w - 1);
    const y1 = Math.min(L.h * TILE * this.scale - 1, r.y + r.h - 1);
    const blue = th.status.running;
    roundRect(ctx, x0, y0, x1 - x0, y1 - y0, 8);
    ctx.fillStyle = withAlpha(blue, th.night ? 0.06 : 0.05);
    ctx.fill();
    ctx.strokeStyle = withAlpha(blue, th.night ? 0.45 : 0.4);
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }

  // ── Arrange mode ───────────────────────────────────────────────────────────────────────
  /** A block's outline (canvas CSS px): the room, or the open area with its name chip above. */
  blockRect(z) {
    const T = TILE * this.scale;
    const top = z.kind === 'room' ? z.y * T : z.y * T - 26;
    return { x: z.x * T - 3, y: top - 3, w: z.w * T + 6, h: (z.y + z.h) * T - top + 6 };
  }

  /** The key of the block under a point (canvas CSS px), or null in a corridor (or on the conversations' fixed row). */
  blockAt(cssX, cssY) {
    const L = this.layout;
    if (!L) return null;
    for (const z of L.zones) {
      if (!z.key || z.fixed) continue;
      const r = this.blockRect(z);
      if (cssX >= r.x && cssX < r.x + r.w && cssY >= r.y && cssY < r.y + r.h) return z.key;
    }
    return null;
  }

  /** Where the dragged block would land for a point (canvas CSS px); see dropTarget. */
  dropAt(cssX, cssY, dragKey) {
    const L = this.layout;
    if (!L) return null;
    const T = TILE * this.scale;
    return dropTarget(L.zones, cssX / T, cssY / T, dragKey);
  }

  /** The drop line: in the gap beside the target block, or above / below a block alone in its row. */
  dropBar(drop) {
    const L = this.layout;
    const z = L && L.zones.find((q) => q.key === drop.key);
    if (!z) return null;
    const r = this.blockRect(z);
    const cw = L.w * TILE * this.scale;
    const ch = L.h * TILE * this.scale;
    const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
    if (drop.axis === 'x') {
      const row = L.zones.filter((q) => q.key && q !== z && q.y === z.y);
      let x;
      if (drop.after) {
        const next = row.filter((q) => q.x > z.x).sort((a, b) => a.x - b.x)[0];
        x = next ? (r.x + r.w + this.blockRect(next).x) / 2 : r.x + r.w + 4;
      } else {
        const prev = row.filter((q) => q.x < z.x).sort((a, b) => b.x - a.x)[0];
        const pr = prev ? this.blockRect(prev) : null;
        x = pr ? (pr.x + pr.w + r.x) / 2 : r.x - 4;
      }
      return { x: clamp(Math.round(x) - 2, 2, cw - 6), y: r.y, w: 4, h: r.h };
    }
    // Another row: a line along the whole row, above or below it.
    const mates = L.zones.filter((q) => q.key && q.y === z.y).map((q) => this.blockRect(q));
    const left = Math.min(...mates.map((m) => m.x));
    const right = Math.max(...mates.map((m) => m.x + m.w));
    const top = Math.min(...mates.map((m) => m.y));
    const bottom = Math.max(...mates.map((m) => m.y + m.h));
    const y = drop.after ? bottom + 5 : top - 5;
    return { x: left, y: clamp(Math.round(y) - 2, 2, ch - 6), w: right - left, h: 4 };
  }

  /** Outlines of the blocks you can move, the picked one, the drop line and the dragged name. */
  drawArrange(state) {
    const L = this.layout;
    const ctx = this.ctx;
    const th = this.theme;
    const A = state.arrange;
    const blue = th.status.running;
    const drag = A.drag && A.drag.moved ? A.drag : null;
    ctx.save();
    for (const z of L.zones) {
      if (!z.key || z.fixed) continue; // the conversations' row stays where its setting puts it
      const r = this.blockRect(z);
      const lifted = Boolean(drag && z.key === drag.key);
      const picked = z.key === A.sel;
      if (lifted) {
        ctx.fillStyle = th.night ? 'rgba(0,0,0,0.5)' : 'rgba(255,255,255,0.6)';
        roundRect(ctx, r.x, r.y, r.w, r.h, 8);
        ctx.fill();
      } else if (picked) {
        ctx.fillStyle = withAlpha(blue, 0.1);
        roundRect(ctx, r.x, r.y, r.w, r.h, 8);
        ctx.fill();
      }
      ctx.setLineDash(picked && !lifted ? [] : [6, 4]);
      ctx.lineWidth = picked || lifted ? 2 : 1.5;
      ctx.strokeStyle = picked || lifted ? blue : withAlpha(blue, 0.6);
      roundRect(ctx, r.x + 1, r.y + 1, r.w - 2, r.h - 2, 8);
      ctx.stroke();
    }
    ctx.setLineDash([]);
    if (drag) {
      // While dragging, the other tier and the lounge are veiled: a block moves only within its own.
      const tier = tierOfKey(drag.key);
      ctx.fillStyle = th.night ? 'rgba(24,24,24,0.55)' : 'rgba(242,242,237,0.6)';
      for (const z of L.zones) {
        if (!z.fixed && (z.key ? tierOfKey(z.key) === tier : z.kind !== 'lounge')) continue;
        const r = z.key ? this.blockRect(z) : { x: z.x * TILE * this.scale - 3, y: z.y * TILE * this.scale - 29, w: z.w * TILE * this.scale + 6, h: (z.h * TILE) * this.scale + 32 };
        roundRect(ctx, r.x, r.y, r.w, r.h, 8);
        ctx.fill();
      }
    }
    if (drag && A.drop && A.drop.blocked) {
      // Over the other tier: say so next to the pointer; dropping here changes nothing.
      const text = state.t('arrangeBlocked_' + A.drop.tier);
      ctx.font = LABEL_FONT;
      ctx.textBaseline = 'middle';
      ctx.textAlign = 'left';
      const w = Math.ceil(ctx.measureText(text).width) + 36;
      const h = 24;
      const cw = L.w * TILE * this.scale;
      const x = Math.max(2, Math.min(cw - w - 2, drag.x - w / 2));
      const y = Math.max(2, drag.y - h - 14);
      ctx.fillStyle = th.labelBg;
      roundRect(ctx, x, y, w, h, 12);
      ctx.fill();
      ctx.strokeStyle = th.status.error;
      ctx.lineWidth = 1.5;
      roundRect(ctx, x + 0.75, y + 0.75, w - 1.5, h - 1.5, 12);
      ctx.stroke();
      // A small "no entry" sign.
      ctx.beginPath();
      ctx.arc(x + 14, y + h / 2, 6, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(x + 9.8, y + h / 2 + 4.2);
      ctx.lineTo(x + 18.2, y + h / 2 - 4.2);
      ctx.stroke();
      ctx.fillStyle = th.label;
      ctx.fillText(text, x + 26, y + h / 2 + 0.5);
    }
    const bar = drag && A.drop && !A.drop.blocked ? this.dropBar(A.drop) : null;
    if (bar) {
      ctx.fillStyle = blue;
      roundRect(ctx, bar.x, bar.y, bar.w, bar.h, 2);
      ctx.fill();
      const ends = bar.w < bar.h ? [[bar.x + 2, bar.y], [bar.x + 2, bar.y + bar.h]] : [[bar.x, bar.y + 2], [bar.x + bar.w, bar.y + 2]];
      for (const [ex, ey] of ends) {
        ctx.beginPath();
        ctx.arc(ex, ey, 4.5, 0, Math.PI * 2);
        ctx.fill();
      }
      // Say where it lands: in the same row as the block it is dropped next to, or another row.
      const said = A.drop.row === 'same' ? state.t('arrangeSameRow') : A.drop.row === 'above' ? state.t('arrangeRowAbove') : A.drop.row === 'below' ? state.t('arrangeRowBelow') : '';
      if (said) {
        ctx.font = LABEL_FONT;
        ctx.textBaseline = 'middle';
        ctx.textAlign = 'left';
        const cwid = Math.ceil(ctx.measureText(said).width) + 18;
        const chh = 20;
        const canvasW = L.w * TILE * this.scale;
        const cxm = bar.w < bar.h ? bar.x + bar.w / 2 : bar.x + bar.w / 2;
        const cx0 = Math.max(2, Math.min(canvasW - cwid - 2, Math.round(cxm - cwid / 2)));
        const cy0 = Math.max(2, bar.w < bar.h ? bar.y - chh - 6 : bar.y - chh - 5);
        ctx.fillStyle = blue;
        roundRect(ctx, cx0, cy0, cwid, chh, 10);
        ctx.fill();
        ctx.fillStyle = '#ffffff';
        ctx.fillText(said, cx0 + 9, cy0 + chh / 2 + 0.5);
      }
    }
    if (drag) {
      const z = L.zones.find((q) => q.key === drag.key);
      const text = z ? truncateText(blockName(z, state.t), 22) : '';
      if (text) {
        ctx.font = LABEL_FONT;
        ctx.textBaseline = 'middle';
        ctx.textAlign = 'left';
        const w = Math.ceil(ctx.measureText(text).width) + 18;
        const h = 22;
        const cw = L.w * TILE * this.scale;
        const x = Math.max(2, Math.min(cw - w - 2, drag.x + 14));
        const y = Math.max(2, drag.y + 10);
        ctx.fillStyle = th.labelBg;
        roundRect(ctx, x, y, w, h, 8);
        ctx.fill();
        ctx.strokeStyle = blue;
        ctx.lineWidth = 1.5;
        roundRect(ctx, x + 0.75, y + 0.75, w - 1.5, h - 1.5, 8);
        ctx.stroke();
        ctx.fillStyle = th.label;
        ctx.fillText(text, x + 9, y + h / 2 + 0.5);
      }
    }
    ctx.restore();
  }

  // ── Hit testing and coordinates ────────────────────────────────────────────────────────
  hitTest(cssX, cssY, office) {
    const wx = cssX / this.scale;
    const wy = cssY / this.scale;
    const inside = (r, x, y) => r && x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h;
    const live = (id) => !office || office.actors.has(id);
    // What is drawn on top wins: bubbles, then name tags, then status icons, then people.
    for (const [id, r] of this.bubbleRects || []) if (inside(r, cssX, cssY) && live(id)) return { id };
    for (const [id, r] of this.tagRects || []) if (inside(r, cssX, cssY) && live(id)) return { id };
    for (const [id, r] of this.quietTagRects || []) if (inside(r, cssX, cssY) && this.quietIds && this.quietIds.has(id)) return { id, desk: true };
    for (const [pid, r] of this.foldRects || []) if (inside(r, wx, wy)) return { id: 'fold:' + pid, fold: pid };
    for (const [id, r] of this.sentRects || []) if (inside(r, cssX, cssY) && (live(id) || (this.quietIds && this.quietIds.has(id)))) return { id, desk: true };
    if (office) for (const a of office.actors.values()) if (a.iconRect && inside(a.iconRect, wx, wy)) return { id: a.id };
    // The cat lying on a long wait's keyboard stands for them: a click on it picks them (cues.js).
    const visit = office && office.cat && office.cat.visit;
    if (visit && visit.phase === 'on' && this.catAt(wx, wy) && live(visit.id)) return { id: visit.id };
    const sorted = this.hits.slice().sort((p, q) => q.z - p.z);
    for (const h of sorted) if (wx >= h.x && wx < h.x + h.w && wy >= h.y && wy < h.y + h.h) return { id: h.id };
    // The whiteboard, behind anyone standing in front of it.
    if (inside(this.boardRect, wx, wy)) return { id: BOARD_ID, board: true };
    // Clicking a desk selects its owner, even when they are away in the lounge.
    const L = this.layout;
    if (!L) return null;
    for (const [id, d] of L.desks) {
      const r = d.desk;
      const top = (r.y - 1) * TILE;
      // Down to the chair, so an empty desk can be picked by its chair too.
      if (wx >= r.x * TILE && wx < (r.x + r.w) * TILE && wy >= top && wy < (d.seat.y + 1) * TILE) {
        if (office && office.actors.has(id)) return { id, desk: true };
        if (this.quietIds && this.quietIds.has(id)) return { id, desk: true };
      }
    }
    return null;
  }

  /** The whiteboard (canvas CSS px), for the hover card and scrolling to it; null when it is not drawn. */
  boardBox() {
    const r = this.boardRect;
    if (!r) return null;
    const s = this.scale;
    return { x: r.x * s, y: r.y * s, w: r.w * s, h: r.h * s };
  }

  /** Where the hover card points at the whiteboard: the middle of its top edge (canvas CSS px). */
  boardAnchor() {
    const b = this.boardBox();
    return b ? { x: b.x + b.w / 2, y: b.y + 4 * this.scale } : null;
  }

  /** An empty desk with its chair and dimmed name tag (canvas CSS px), for the hover card. */
  quietBox(id) {
    const d = this.layout && this.layout.desks.get(id);
    if (!d) return null;
    const s = this.scale;
    let x0 = d.desk.x * TILE * s;
    let y0 = ((d.desk.y - 1) * TILE + 4) * s;
    let x1 = (d.desk.x + d.desk.w) * TILE * s;
    let y1 = (d.seat.y + 1) * TILE * s;
    const tag = this.quietTagRects && this.quietTagRects.get(id);
    if (tag) {
      x0 = Math.min(x0, tag.x);
      y0 = Math.min(y0, tag.y);
      x1 = Math.max(x1, tag.x + tag.w);
      y1 = Math.max(y1, tag.y + tag.h);
    }
    return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
  }

  /** Where the hover card points at an empty desk: its chair (canvas CSS px). */
  quietAnchor(id) {
    const d = this.layout && this.layout.desks.get(id);
    if (!d) return null;
    return { x: (d.desk.x + d.desk.w / 2) * TILE * this.scale, y: (d.seat.y + 0.5) * TILE * this.scale };
  }

  /** Where someone is drawn, with the marker over their head and their name tag (canvas CSS px). */
  personRect(a) {
    const s = this.scale;
    const r = a.spriteRect;
    if (!r || a.screenX == null) return null;
    let x0 = r.x * s;
    let y0 = r.y * s;
    let x1 = (r.x + r.w) * s;
    let y1 = (r.y + r.h) * s;
    const add = (q, k) => {
      if (!q) return;
      x0 = Math.min(x0, q.x * k);
      y0 = Math.min(y0, q.y * k);
      x1 = Math.max(x1, (q.x + q.w) * k);
      y1 = Math.max(y1, (q.y + q.h) * k);
    };
    add(a.iconRect, s);
    add(this.tagRects && this.tagRects.get(a.id), 1);
    return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
  }

  screenPos(actor) {
    const x = actor.screenX != null ? actor.screenX : actor.x;
    const y = actor.screenY != null ? actor.screenY : actor.y - 14;
    return { x: x * this.scale, y: y * this.scale };
  }

  // ── Small canvases outside the office ──────────────────────────────────────────────────
  /** Top-bar mark: a tiny studio (round window, desk, glowing screen), 20×20 art px so it maps
   *  to whole device pixels at its 20 CSS px size. */
  drawBrand(canvas) {
    if (!this.theme) return;
    const th = this.theme;
    const N = 20;
    const b = new PixelBuffer(N, N);
    b.rect(1, 2, 18, 15, th.wallFace);
    b.rect(1, 2, 18, 3, th.wallTop);
    b.rect(1, 5, 18, 1, th.wallTrim);
    // Round window with sky and a bamboo stem.
    b.rect(6, 6, 6, 6, th.sky[0]);
    b.rect(5, 7, 8, 4, th.sky[0]);
    b.rect(7, 5, 4, 8, th.sky[0]);
    b.rect(6, 10, 6, 2, th.sky[1]);
    b.rect(8, 6, 1, 6, th.night ? '#2a3a55' : '#7aa35a');
    // Desk with a glowing screen and a plant.
    b.rect(1, 15, 18, 2, th.wood);
    b.rect(1, 15, 18, 1, mixHex(th.wood, '#ffffff', 0.25));
    b.rect(12, 10, 6, 5, th.screenBezel);
    b.rect(13, 11, 4, 3, th.status.running);
    b.rect(13, 11, 2, 1, mixHex(th.status.running, '#ffffff', 0.45));
    b.rect(3, 12, 3, 3, th.plant);
    b.rect(3, 14, 3, 1, th.pot);
    b.outline(th.outline);
    const ctx = canvas.getContext('2d');
    canvas.width = N;
    canvas.height = N;
    ctx.clearRect(0, 0, N, N);
    ctx.putImageData(new ImageData(new Uint8ClampedArray(b.data), N, N), 0, 0);
  }

  /** The side panel's picture for the summary: a little whiteboard (20 × 20 art px, as a portrait). */
  drawBoardPortrait(canvas) {
    if (!canvas || !this.theme) return;
    const th = this.theme;
    const b = new PixelBuffer(20, 20);
    b.rect(1, 2, 18, 12, '#c9ced6');
    b.rect(2, 3, 16, 10, '#fbfbf8');
    b.rect(4, 5, 7, 1, '#2f5fb8');
    b.rect(4, 8, 5, 1, '#666a74');
    b.rect(10, 8, 2, 1, '#1b7a44');
    b.rect(4, 10, 8, 1, '#666a74');
    b.rect(13, 10, 2, 1, '#c42a3a');
    b.rect(14, 4, 3, 3, '#f2d36b');
    for (const x of [4, 14]) b.rect(x, 14, 2, 4, '#8a919c');
    b.rect(2, 17, 16, 1, '#8a919c');
    b.outline(th.outline);
    const ctx = canvas.getContext('2d');
    const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
    const zoom = Math.max(1, Math.round(2 * dpr));
    const size = 20 * zoom;
    if (canvas.width !== size) {
      canvas.width = size;
      canvas.height = size;
    }
    ctx.clearRect(0, 0, size, size);
    ctx.imageSmoothingEnabled = false;
    const img = this.cache.get(`boardPortrait|${th.name}`, () => b);
    if (img) ctx.drawImage(img, 0, 0, 20, 20, 0, 0, size, size);
  }

  drawPortrait(canvas, entity, actor) {
    if (!canvas || !this.theme || !entity) return;
    const ctx = canvas.getContext('2d');
    // Backing store at the real device resolution of the 40 CSS px portrait, so the pixel bust
    // is scaled by a whole number (20 art px → 40 × dpr device px).
    const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
    const zoom = Math.max(1, Math.round(2 * dpr));
    const size = 20 * zoom;
    if (canvas.width !== size) {
      canvas.width = size;
      canvas.height = size;
    }
    ctx.clearRect(0, 0, size, size);
    // Only inline images: a portrait must never make the page fetch an address.
    const av = entity.avatar && typeof entity.avatar.src === 'string' && /^data:image\/(png|jpeg|webp);base64,/.test(entity.avatar.src) ? entity.avatar.src : null;
    if (av) {
      let img = this.portraitImages.get(av);
      if (!img) {
        img = new Image();
        img.onload = () => this.drawPortrait(canvas, entity, actor);
        img.src = av;
        this.portraitImages.set(av, img);
      }
      if (img.complete && img.naturalWidth) {
        ctx.imageSmoothingEnabled = true;
        ctx.drawImage(img, 0, 0, size, size);
        return;
      }
    }
    const sprite = this.charSprite(entity, 'stand', 'down', 0, false);
    if (!sprite) return;
    ctx.imageSmoothingEnabled = false;
    // Head-and-shoulders crop (20×20 art px), scaled by a whole number.
    const at = this.portraitCrop(entity);
    ctx.drawImage(sprite, at.x, at.y, 20, 20, 0, 0, size, size);
  }

  /**
   * Where the portrait's 20×20 crop of the standing front sprite starts: (2, 2) for the code-drawn
   * people; round the head of a custom look's front picture, with as much room over the head as
   * theirs (their head starts on row 6), as far as the frame allows.
   */
  portraitCrop(entity) {
    const own = this.customPose(entity, 'stand', 'down', 0);
    const head = own && lookHead(own.look, 'down');
    if (!head) return { x: 2, y: 2 };
    return { x: clamp(Math.round(head.cx + 0.5 - 10), 0, CHAR_W - 20), y: clamp(head.top - 4, 0, CHAR_H - 20) };
  }
}

