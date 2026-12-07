// Canvas renderer: cached static background (floors, walls, carpets), depth-sorted
// furniture and characters, animated screens / lamps, status icons, speech bubbles and labels.
// Pixel art is drawn at an integer device-pixel factor; text is drawn at CSS resolution.

import { hashStr, makeRng, truncateText } from './util.js';
import { lookFor, mixHex } from './palette.js';
import { paintCharacter, paintStatusIcon, paintPhaseIcon, paintFoldBadge, paintLeisureIcon, paintCat, SpriteCache, PixelBuffer, greyLook, CHAR_W, CHAR_H, CHAR_FOOT_Y } from './sprites.js';
import { paintFurniture, paintWreath, paintHeldGuitar, FLAT_TYPES } from './furniture.js';
import { TILE } from './behavior.js';
import { dropTarget, tierOfKey } from './arrange.js';
import { foldStatus } from './helpers.js';
import { DESK_CELL_W, LOUNGE_WALL, OUTER_WALL } from './layout.js';

const SIT_UP_DY = -10; // seated (back view) characters sit up into the desk row; heads stay clear of the monitor stand
const SIT_DOWN_DY = -6; // companions seated behind their desk
const FOOT = 10; // feet sit this far below the tile centre
const LABEL_FONT = '500 11px -apple-system, BlinkMacSystemFont, "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif';
const PLAQUE_FONT = '500 11px -apple-system, BlinkMacSystemFont, "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif';
const TAG_FONT = '500 11px -apple-system, BlinkMacSystemFont, "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif';
const BUBBLE_FONT = '12px -apple-system, BlinkMacSystemFont, "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif';
const BUBBLE_MAX_W = 200;

/** Backing-store budget (device pixels) for the office canvas. */
export const MAX_BACKING_PX = 16e6;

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
  if (e.status === 'running' && e.phase && a.mode === 'sitting') return { kind: 'phase', phase: e.phase };
  if (a.mode === 'activity' && shown) return { kind: 'leisure', phase: shown };
  if (e.status === 'done' && now - (e.lastActivityAt || 0) < 30 * 60000) return { kind: 'done' };
  return null;
}

/** The name of a lounge: the main lounge, the games corner or the tea room. */
export function loungeKey(z) {
  return z.theme === 'games' ? 'lounge_games' : z.theme === 'tea' ? 'lounge_tea' : 'lounge';
}

/** What a block is called on screen (its name chip, plaque or the lounge). */
export function blockName(z, t) {
  if (!z) return '';
  if (z.kind === 'lounge') return t(loungeKey(z));
  if (z.kind === 'room') return t('team_companion', { name: z.team.title });
  if (z.kind === 'standalone') return t('team_standalone');
  if (z.kind === 'remote') return t('team_remote', { name: z.team.title });
  return z.team ? z.team.title : '';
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
    this.portraitImages = new Map();
    this.hits = [];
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
    if (this.canvas.width !== bw || this.canvas.height !== bh) {
      this.canvas.width = bw;
      this.canvas.height = bh;
    }
    this.canvas.style.width = cssW + 'px';
    this.canvas.style.height = cssH + 'px';
  }

  // ── Looks ──────────────────────────────────────────────────────────────────────────────
  lookOf(entity) {
    if (entity.kind === 'companion') {
      const idx = this.companionIndex.has(entity.open && entity.open.companionId) ? this.companionIndex.get(entity.open.companionId) : (entity.seed % 6);
      return lookFor(entity.seed, 'companion', idx);
    }
    return lookFor(entity.seed, entity.kind);
  }

  charSprite(entity, pose, facing, frame, xmas) {
    const th = this.theme;
    const grey = entity.status === 'offline';
    const coat = entity.kind === 'worker';
    const hat = Boolean(xmas); // December: a red Santa hat for everyone (owner, 2026-12-07)
    const key = `c|${entity.seed}|${entity.kind}|${this.companionIndex.get(entity.open && entity.open.companionId) ?? ''}|${pose}|${facing}|${frame}|${grey ? 1 : 0}|${hat ? 1 : 0}|${th.name}`;
    return this.cache.get(key, () => {
      let look = this.lookOf(entity);
      if (grey) look = greyLook(look, th);
      // Sofa variants: 'sitSofaTalk' (a hand comes up now and then), 'sitSofaDoze' (eyes shut).
      const opts = { hat, coat, theme: th, blink: true, greyHat: grey };
      let p = pose;
      if (pose === 'sitSofaTalk') { p = 'sitSofa'; opts.gesture = true; }
      if (pose === 'sitSofaDoze') { p = 'sitSofa'; opts.eyes = 'closed'; }
      const buf = paintCharacter(look, p, facing, frame, opts);
      return buf.outline(grey ? mixHex(th.outline, '#888888', 0.4) : th.outline);
    });
  }

  furnitureSprite(f) {
    const th = this.theme;
    const key = `f|${f.type}|${f.facing || ''}|${f.variant || 0}|${f.color || ''}|${th.name}`;
    let entry = this.cache.map.get(key + '|meta');
    if (!entry) {
      const painted = paintFurniture(f, th);
      entry = painted ? { meta: painted, canvas: this.cache.get(key, () => painted.buf) } : { meta: null, canvas: null };
      this.cache.map.set(key + '|meta', entry);
    }
    return entry;
  }

  icon(kind, phase) {
    const th = this.theme;
    return this.cache.get(`i|${kind}|${phase || ''}|${th.name}`, () => (kind === 'phase' ? paintPhaseIcon(phase, th) : kind === 'leisure' ? paintLeisureIcon(phase, th) : paintStatusIcon(kind, th)));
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
    // Zones.
    for (const z of L.zones) {
      const x = z.x * TILE;
      const y = z.y * TILE;
      const w = z.w * TILE;
      const h = z.h * TILE;
      if (z.kind === 'lounge') {
        this.parquet(g, x + TILE, y + LOUNGE_WALL * TILE, w - 2 * TILE, h - LOUNGE_WALL * TILE);
      } else if (z.kind === 'lobby') {
        this.lobbyFloor(g, x, y, w, h);
      } else if (z.kind === 'room') {
        const inner = z.inner;
        const tint = mixHex(th.floor, lookFor(z.team.seed, 'companion', this.companionIndex.get(z.team.companionId) || 0).clothes, th.night ? 0.1 : 0.07);
        g.fillStyle = tint;
        g.fillRect(inner.x * TILE, inner.y * TILE, inner.w * TILE, inner.h * TILE);
        g.fillStyle = mixHex(tint, '#000000', 0.04);
        for (let yy = inner.y * TILE; yy < (inner.y + inner.h) * TILE; yy += 8) g.fillRect(inner.x * TILE, yy, inner.w * TILE, 1);
      } else {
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
    // No windows (owner, 2026-12-07: "把办公室的窗户去了吧"): the outer wall is a thin strip and the
    // rooms' walls keep their plaque (and a scroll on wide rooms).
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
      g.fillRect(f.x * TILE + 2, (f.y + f.h) * TILE - 2, f.w * TILE - 4, 3);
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
      this.loungeWall(g, x, y, w, h, xmas);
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
    this.garland(g, 6, L.w * TILE - 6, OUTER_WALL * TILE - 16);
    for (const z of L.zones) {
      if (z.kind !== 'room') continue;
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
    for (const z of L.lounges || []) this.lightString(g, (z.x + 1) * TILE + 6, (z.x + z.w - 1) * TILE - 6, z.y * TILE + 7, false);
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
    const base = OUTER_WALL * TILE;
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
    strip(8, OUTER_WALL * TILE, 3, H - OUTER_WALL * TILE - TILE + 8);
    strip(W - TILE + 8, OUTER_WALL * TILE, 3, H - OUTER_WALL * TILE - TILE + 8);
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
    // December: bulbs dimming belong to the walls, under everything else (a status sign or a
    // plaque in front of a garland is never painted over).
    if (xmas) this.drawTwinkle(state.reduced ? -1 : tick);

    const items = [];
    const seated = new Map(); // seat key → actor
    this.xmas = Boolean(xmas);
    this.office = office;
    this.guitarsPlayed = new Set(); // "x,y" of guitar stands whose guitar someone is playing
    for (const a of office.actors.values()) {
      if (a.mode === 'sitting' && a.target) seated.set(`${a.target.x},${a.target.y}`, a);
      if (a.mode === 'activity' && a.activity === 'guitar' && a.target) this.guitarsPlayed.add(`${a.target.x - 1},${a.target.y}`);
    }
    const entities = model ? model.entities : new Map();
    // Quiet tasks: a desk with nobody at it (selectable by clicking the desk or its name tag).
    this.quietIds = new Set();
    for (const e of entities.values()) if (e.quiet && L.desks.has(e.id)) this.quietIds.add(e.id);
    // Furniture.
    for (const f of L.furniture) {
      if (FLAT_TYPES.has(f.type)) continue;
      if (f.type === 'chair') {
        const sitter = seated.get(`${f.x},${f.y}`);
        const color = this.chairColor(f);
        if (sitter && f.facing === 'up') {
          items.push({ z: (f.y + 1) * TILE + 0.5, draw: () => this.drawFurnitureAt({ ...f, type: 'chairBack', color }, TILE / 2) });
        } else if (sitter && f.facing === 'down') {
          items.push({ z: f.y * TILE + 1, draw: () => this.drawFurnitureAt({ ...f, type: 'chairHigh', color }, TILE / 2) });
        } else {
          items.push({ z: (f.y + 1) * TILE - 4, draw: () => this.drawFurnitureAt({ ...f, color }, TILE / 2) });
        }
        continue;
      }
      const owner = f.owner ? entities.get(f.owner) : null;
      // A sofa (and a stool) is drawn behind the people sitting on it.
      const z = f.type === 'sofa' ? f.y * TILE + 4 : f.type === 'stool' ? (f.y + 1) * TILE - 6 : (f.y + f.h) * TILE;
      items.push({ z, draw: () => this.drawFurniture(f, owner, office, tick) });
    }
    // Stools by desks that have specialists.
    for (const [id, d] of L.desks) {
      d.stools.forEach((s, i) => {
        const used = [...office.actors.values()].some((a) => a.target && a.target.kind === 'stool' && a.target.x === s.x && a.target.y === s.y && a.mode === 'sitting');
        if (used || this.hasWorkerFor(model, id, i)) items.push({ z: (s.y + 1) * TILE - 6, draw: () => this.drawFurnitureAt({ type: 'stool', x: s.x, y: s.y, w: 1, h: 1 }, 0) });
      });
    }
    // The office cat (decorative; not a person, never counted).
    const cat = office.cat;
    if (cat) items.push({ z: this.catZ(cat), draw: () => this.drawCat(cat, state) });
    // Characters.
    this.hits = [];
    for (const a of office.actors.values()) {
      const e = a.entity;
      if (!e || (a.benched && !a.target)) continue; // a helper with no stool is not drawn anywhere
      const pos = this.actorPos(a);
      items.push({ z: pos.z, draw: () => this.drawActor(a, pos, state) });
    }
    items.sort((p, q) => p.z - q.z);
    for (const it of items) it.draw();
    // The pointed-at or selected empty desk gets the same corner brackets as a seated person.
    for (const id of [state.hoverId, state.selectedId]) {
      if (!id || !this.quietIds.has(id)) continue;
      const d = L.desks.get(id);
      this.brackets(d.desk.x * TILE - 2, (d.desk.y - 1) * TILE + 4, (d.desk.x + d.desk.w) * TILE + 1, (d.seat.y + 1) * TILE - 2, id === state.selectedId ? 0.9 : 0.75);
    }

    // Overlays (icons above heads), drawn on top in pixel space.
    const overlays = [];
    for (const a of office.actors.values()) {
      if (!a.entity || a.mode === 'gone' || (a.benched && !a.target)) continue;
      overlays.push(a);
    }
    overlays.sort((p, q) => p.y - q.y);
    // Room plaques first (frame, then the name at screen resolution), so the markers above heads
    // are drawn over them: in compact rooms a waiting buddy's "?" sits where the plaque starts.
    this.drawPlaques(state);
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    this.drawPlaqueText();
    ctx.setTransform(k, 0, 0, k, 0, 0);
    for (const a of overlays) {
      a.iconRect = null;
      this.drawIcon(a, tick, state.now, xmas);
    }
    if (cat) this.drawCatHearts(cat, tick);
    this.drawFolds(state);

    // Text layer at CSS resolution.
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    this.drawLabels(state);
    this.drawSentTags(state);
    this.drawTagsAndBubbles(state);
    if (cat) this.drawMeow(cat, state);
    if (state.arrange && state.arrange.on) this.drawArrange(state);
  }

  chairColor(f) {
    const L = this.layout;
    const d = f.owner ? L.desks.get(f.owner) : null;
    if (!d) return this.theme.chair;
    const team = L.zones.find((z) => z.teamId === d.teamId);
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
      if (s) {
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
    if (this.xmas) {
      if (type === 'treeSpot') return this.drawBigTree(f, tick);
      // Little trees in the project areas' corners and along the games corner's and tea room's
      // walls; poinsettias where nobody sits in the main lounge and by the front door.
      // The two trees in each work area become little Christmas trees (owner, 2026-12-07).
      if (f.corner && type === 'pottedTree') type = 'miniTree';
      else if (type === 'plantTall' && f.lounge) type = f.lounge !== 'main' && f.lounge !== 'mixed' && f.firstPlant ? 'miniTree' : 'poinsettia';
      else if (type === 'plant' && f.entrancePlant) type = 'poinsettia';
    }
    if (type === 'guitar' && this.guitarsPlayed && this.guitarsPlayed.has(`${f.x},${f.y}`)) type = 'guitarStand';
    const placed = this.drawFurnitureAt({ ...f, type, variant: f.variant || (f.owner ? hashStr(f.owner) : f.x * 31 + f.y) }, 0);
    if (!placed) return;
    const { meta, x, y } = placed;
    const ctx = this.ctx;
    const th = this.theme;
    if (f.lounge) this.drawLoungeBits(f, meta, x, y, tick);
    // A quiet desk: screen off, lamp off — whoever sat here went home.
    if (owner && owner.quiet) return;
    if (meta.screen && (f.type === 'desk' || f.type === 'bigDesk')) this.drawScreen(x + meta.screen.x, y + meta.screen.y, meta.screen.w, meta.screen.h, owner, office, tick);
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
    let x = a.x;
    let y = a.y;
    let z = a.y + FOOT;
    if (a.mode === 'sitting' && a.target) {
      if (a.target.kind === 'desk') {
        const d = L.desks.get(a.id);
        if (d) {
          x = d.desk.x * TILE + TILE;
          if (d.facing === 'up') {
            y = d.seat.y * TILE + TILE / 2 + SIT_UP_DY;
            z = (d.seat.y + 1) * TILE;
          } else {
            y = d.seat.y * TILE + TILE / 2 + SIT_DOWN_DY;
            z = (d.seat.y + 1) * TILE - 1;
          }
        }
      } else if (a.target.kind === 'stool') {
        y = a.target.y * TILE + TILE / 2 - 4;
        z = (a.target.y + 1) * TILE - 3;
      }
    } else if (a.mode === 'activity' && a.target && a.target.sit) {
      y -= 1; // on the sofa cushion, in front of its back
    } else if (a.mode === 'activity' && a.activity === 'nap') {
      y -= 4;
      z = a.y + 13;
    }
    return { x: Math.round(x), y: Math.round(y), z };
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
    const { pose, facing, frame } = this.poseOf(a, tick);
    const sprite = this.charSprite(e, pose, facing, frame, xmas);
    const sx = pos.x - CHAR_W / 2;
    const sy = pos.y + FOOT - CHAR_FOOT_Y;
    const selected = state.selectedId === a.id;
    const hovered = state.hoverId === a.id;
    const seated = a.mode === 'sitting' || (a.mode === 'activity' && a.target && a.target.sit); // at a desk, on a stool or on a sofa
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
    ctx.globalAlpha = 1;
    if ((selected || hovered) && seated) {
      // Pixel corner brackets around a seated person.
      this.brackets(sx + 2, sy + 4, sx + CHAR_W - 3, sy + CHAR_H - 6, selected ? 0.9 : 0.75);
    }
    // Hit box (world px), topmost wins when tested in reverse.
    this.hits.push({ id: a.id, x: sx + 4, y: sy + 3, w: CHAR_W - 8, h: CHAR_H - 5, z: pos.z });
    a.spriteRect = { x: sx + 3, y: sy + 2, w: CHAR_W - 6, h: CHAR_H - 3 };
    a.screenX = pos.x;
    a.screenY = sy + 5;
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
    return a.screenY;
  }

  /**
   * The icon over someone's head. Priority: waiting "?" and error "!" first, then unread work's
   * check, then what they are working on (at a desk) or what they are doing on a break (in the
   * lounge). In December everyone wears a hat, so icons sit a little higher and never touch it.
   */
  drawIcon(a, tick, now, xmas) {
    const ctx = this.ctx;
    const x = a.screenX;
    const which = x == null ? null : iconFor(a, now, this.shown(a));
    if (!which) return;
    const atDeskUp = a.mode === 'sitting' && a.target && a.target.kind === 'desk' && a.target.facing === 'up';
    const top = this.headTop(a) - (xmas && !atDeskUp ? 3 : 0);
    const icon = this.icon(which.kind, which.phase);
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

  // ── The cat ──────────────────────────────────────────────────────────────────────────────
  catZ(c) {
    if (c.where === 'bed' && c.mode !== 'walk') return (c.home.y + 1) * TILE + 1;
    if (c.where === 'sofa' && c.mode !== 'walk') return Math.floor(c.y / TILE) * TILE + 6;
    return c.y + 4;
  }

  drawCat(c, state) {
    const ctx = this.ctx;
    const tick = state.reduced ? 0 : state.tick;
    let pose = 'sit';
    let frame = 0;
    if (c.mode === 'walk' && c.path) {
      pose = 'walk';
      frame = (tick >> 1) & 1;
    } else if (c.mode === 'sleep') {
      pose = 'sleep';
      frame = (tick >> 3) & 1; // breathing
    } else {
      frame = (tick >> 3) % 3 === 0 ? 1 : 0; // tail swish
    }
    const happy = c.mode === 'petted' || c.mode === 'rub' || state.now < c.meowUntil;
    const facing = state.now < c.meowUntil && c.mode !== 'sleep' ? 'left' : c.facing;
    const key = `cat|${pose}|${facing}|${frame}|${this.xmas ? 1 : 0}|${happy ? 1 : 0}|${this.theme.name}`;
    const sprite = this.cache.get(key, () => paintCat(pose, facing, frame, this.theme, { scarf: this.xmas, happy }));
    if (!sprite) return;
    let x = Math.round(c.x - 9);
    let y = Math.round(c.y - 7);
    if (c.where === 'bed' && c.mode !== 'walk') {
      x = c.home.x * TILE + 3;
      y = c.home.y * TILE + (pose === 'sleep' ? 6 : 3);
    } else if (c.where === 'sofa' && c.mode !== 'walk') {
      y = Math.floor(c.y / TILE) * TILE - 2;
    } else {
      ctx.fillStyle = this.theme.shadow;
      ctx.fillRect(x + 3, y + 11, 12, 2);
    }
    ctx.drawImage(sprite, x, y);
    this.catRect = { x: x + 1, y: y + 2, w: 16, h: 11 };
  }

  /** Little hearts over the cat while it is being petted or rubbing against someone. */
  drawCatHearts(c, tick) {
    if (!(c.mode === 'petted' || c.mode === 'rub') || !this.catRect) return;
    const ctx = this.ctx;
    const r = this.catRect;
    const k = tick % 16;
    const hx = r.x + (c.facing === 'right' ? 11 : 3);
    const hy = r.y - 3 - (k >> 2);
    ctx.globalAlpha = k > 11 ? 0.5 : 1;
    ctx.fillStyle = this.theme.outline;
    ctx.fillRect(hx - 1, hy - 1, 7, 6);
    ctx.fillStyle = '#d98ca0';
    ctx.fillRect(hx, hy, 2, 2);
    ctx.fillRect(hx + 3, hy, 2, 2);
    ctx.fillRect(hx, hy + 1, 5, 2);
    ctx.fillRect(hx + 1, hy + 3, 3, 1);
    ctx.fillRect(hx + 2, hy + 4, 1, 1);
    ctx.globalAlpha = 1;
  }

  /** "Meow" for a moment after a click (text layer). */
  drawMeow(c, state) {
    if (!(state.now < c.meowUntil) || !this.catRect) return;
    const ctx = this.ctx;
    const s = this.scale;
    const text = state.t('cat_meow');
    ctx.font = BUBBLE_FONT;
    const w = Math.ceil(ctx.measureText(text).width) + 14;
    const h = 22;
    const x = Math.round((this.catRect.x + this.catRect.w / 2) * s - w / 2);
    const y = Math.round(this.catRect.y * s - h - 6);
    this.chip(x, y, w, h, 11);
    ctx.fillStyle = this.theme.bubbleText;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, x + w / 2, y + h / 2 + 0.5);
    ctx.textAlign = 'left';
  }

  /** Is the cat under this point (world px)? */
  catAt(wx, wy) {
    const r = this.catRect;
    return Boolean(r && wx >= r.x - 2 && wx <= r.x + r.w + 2 && wy >= r.y - 2 && wy <= r.y + r.h + 2);
  }

  // ── Text layer (CSS px) ────────────────────────────────────────────────────────────────
  /** Room plaques are part of the world: pixel wood frame, text drawn crisp on top. */
  /**
   * Room plaques: on the left of the wall, where the window used to be (2026-12-07). The buddy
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
      if (z.kind !== 'room') continue;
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
    ctx.textBaseline = 'middle';
    // Zone labels: Cindy-style chips (elevated surface, hairline border, colour only in the dot).
    ctx.font = LABEL_FONT;
    ctx.textAlign = 'left';
    for (const z of L.zones) {
      if (z.kind === 'room' || z.kind === 'lobby') continue;
      let text = '';
      if (z.kind === 'lounge') text = t(loungeKey(z));
      else if (z.kind === 'team') text = z.team.title;
      else if (z.kind === 'standalone') text = t('team_standalone');
      else if (z.kind === 'remote') text = t('team_remote', { name: z.team.title });
      if (!text) continue;
      // The chip stays inside its block, so names of blocks side by side never overlap: a name
      // that does not fit is cut with an ellipsis, and the full name shows on hover (app.js).
      const full = text;
      const extra = z.overflow ? ' ' + t('more', { n: z.overflow }) : '';
      const dot = null; // dots are reserved for status
      const dotW = dot ? 12 : 0;
      const room = z.w * TILE * s - 8 - 16 - dotW - (extra ? ctx.measureText(extra).width : 0);
      text = fitText(ctx, full, room);
      const tw = ctx.measureText(text + extra).width;
      const h = 20;
      const w = Math.ceil(tw) + 16 + dotW;
      let x = z.x * TILE * s + 4 * s;
      const y = z.y * TILE * s - h - 4;
      this.chip(x, y, w, h, 8);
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
    ctx.font = TAG_FONT;
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    for (const [id, d] of L.desks) {
      const e = entities.get(id);
      if (!e || !e.delegatedById) continue;
      const zone = L.zones.find((z) => z.teamId === d.teamId);
      if (!showsSentTag(e, zone)) continue;
      const room = L.zones.find((z) => z.kind === 'room' && z.team.companionId === e.delegatedById);
      const color = room ? lookFor(room.team.seed, 'companion', this.companionIndex.get(e.delegatedById) || 0).clothes : th.textSoft;
      const h = 16;
      const maxW = (DESK_CELL_W * TILE - 6) * s;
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

  /** Who needs attention, as persistent name tags; then speech bubbles, avoiding everything. */
  drawTagsAndBubbles(state) {
    const { office, bubbles, now } = state;
    const ctx = this.ctx;
    const s = this.scale;
    const th = this.theme;
    const taken = (this.labelRects || []).slice();
    for (const p of this.plaques || []) taken.push({ x: p.x * s - 2, y: p.y * s - 2, w: p.w * s + 4, h: p.h * s + 4 });
    const free = (r) => !taken.some((q) => r.x < q.x + q.w + 3 && q.x < r.x + r.w + 3 && r.y < q.y + q.h + 3 && q.y < r.y + r.h + 3);
    const clampX = (x, w) => Math.max(4, Math.min(this.layout.w * TILE * s - w - 4, x));
    // People (sprites) are soft obstacles: bubbles try not to cover anyone.
    const people = (this.hits || []).map((h) => ({ x: h.x * s, y: h.y * s, w: h.w * s, h: h.h * s, id: h.id }));
    const clearOfPeople = (r, self) => !people.some((q) => q.id !== self && r.x < q.x + q.w && q.x < r.x + r.w && r.y < q.y + q.h && q.y < r.y + r.h);
    // Icons above heads count as occupied space.
    for (const a of office.actors.values()) if (a.iconRect && (a.entity.status === 'awaiting' || a.entity.status === 'error' || a.entity.status === 'done')) taken.push({ x: a.iconRect.x * s, y: a.iconRect.y * s, w: a.iconRect.w * s, h: a.iconRect.h * s });
    // 1. Name tags.
    const prio = { error: 0, awaiting: 1, done: 2 };
    const tagged = [...office.actors.values()]
      // People on the move carry no tag: a tag drifting across another team reads as that team's.
      // The person under the pointer (or selected) always gets one, even while walking.
      .filter((a) => {
        if (!a.entity || a.screenX == null) return false;
        if (state.hoverId === a.id || state.selectedId === a.id) return true;
        if (a.mode === 'walking' || a.mode === 'waiting') return false;
        const e = a.entity;
        return e.status === 'error' || e.status === 'awaiting' || (e.status === 'done' && (e.unread || now - (e.lastActivityAt || 0) < 10 * 60000));
      })
      .sort((p, q) => {
        const pin = (a) => (a.id === state.hoverId ? 0 : a.id === state.selectedId ? 1 : 2);
        return pin(p) - pin(q) || (prio[p.entity.status] ?? 3) - (prio[q.entity.status] ?? 3);
      });
    ctx.font = TAG_FONT;
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    this.tagRects = new Map();
    for (const a of tagged) {
      const e = a.entity;
      const full = e.kind === 'companion' ? e.name : fitChars(ctx, e.title || state.t('untitled'), 9);
      if (!full) continue;
      const h = 18;
      const iconTop = a.iconRect ? a.iconRect.y : this.headTop(a);
      // Try the full tag, then a shorter one, above the marker; then beside it with a leader.
      let r = null;
      let side = false;
      let name = full;
      // In the lounge a tag sits right above its person or not at all: drifting tags there end up
      // next to someone else (the hover card still names anyone).
      const onBreak = a.mode === 'activity';
      const pinned = state.hoverId === a.id || state.selectedId === a.id;
      for (const candidate of [full, fitChars(ctx, full, 5)]) {
        const w = Math.ceil(ctx.measureText(candidate).width) + 20;
        const x = clampX(Math.round(a.screenX * s - w / 2), w);
        // 4 px above the marker: clear of the person's own icon (free() keeps a 3 px margin).
        const y = Math.round(iconTop * s - h - 4);
        for (const rr of onBreak ? [{ x, y, w, h }] : [{ x, y, w, h }, { x, y: y - h - 3, w, h }]) {
          if (free(rr) && (!onBreak || pinned || clearOfPeople(rr, a.id))) {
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
      const h = 18;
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
    ctx.font = BUBBLE_FONT;
    for (const { a, b } of list) {
      // The narrow sidebar gets one-line bubbles: two lines there cover half the width and outshout
      // the "?" and "!" signs (the whole reply is in the hover card and the side panel).
      const maxW = this.layout.narrow ? 172 : BUBBLE_MAX_W;
      const lines = this.wrap(b.text, maxW - 24, this.layout.narrow ? 1 : 2);
      const w = Math.min(maxW, Math.ceil(Math.max(...lines.map((l) => ctx.measureText(l).width))) + 24);
      const h = lines.length * 17 + 12;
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
      const spots = (auto ? [y0, Math.round((a.screenY + 33) * s)] : [y0, Math.round((a.screenY + 33) * s), y0 - h - 6])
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
      lines.forEach((l, i) => ctx.fillText(l, placed.x + 12, placed.y + 6 + 8.5 + i * 17));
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

  // ── Arrange mode ───────────────────────────────────────────────────────────────────────
  /** A block's outline (canvas CSS px): the room, or the open area with its name chip above. */
  blockRect(z) {
    const T = TILE * this.scale;
    const top = z.kind === 'room' ? z.y * T : z.y * T - 26;
    return { x: z.x * T - 3, y: top - 3, w: z.w * T + 6, h: (z.y + z.h) * T - top + 6 };
  }

  /** The key of the block under a point (canvas CSS px), or null in a corridor. */
  blockAt(cssX, cssY) {
    const L = this.layout;
    if (!L) return null;
    for (const z of L.zones) {
      if (!z.key) continue;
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
      if (!z.key) continue;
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
        if (z.key ? tierOfKey(z.key) === tier : z.kind !== 'lounge') continue;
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
    const sorted = this.hits.slice().sort((p, q) => q.z - p.z);
    for (const h of sorted) if (wx >= h.x && wx < h.x + h.w && wy >= h.y && wy < h.y + h.h) return { id: h.id };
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
    ctx.drawImage(sprite, 2, 2, 20, 20, 0, 0, size, size);
  }
}

