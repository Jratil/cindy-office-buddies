// Canvas renderer: cached static background (floors, walls, round windows, carpets), depth-sorted
// furniture and characters, animated screens / lamps, status icons, speech bubbles and labels.
// Pixel art is drawn at an integer device-pixel factor; text is drawn at CSS resolution.

import { hashStr, makeRng, truncateText } from './util.js';
import { lookFor, mixHex } from './palette.js';
import { paintCharacter, paintStatusIcon, paintPhaseIcon, SpriteCache, PixelBuffer, greyLook, CHAR_W, CHAR_H, CHAR_FOOT_Y } from './sprites.js';
import { paintFurniture, FLAT_TYPES } from './furniture.js';
import { TILE } from './behavior.js';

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

/** Choose a crisp pixel scale for the container width (scale × dpr is a whole number). */
export function pickScale(cw, dpr = 1) {
  // Sidebars: 16 tiles is the narrow layout's minimum, so a ~385 px sidebar keeps 24 px tiles.
  const minTiles = cw >= 1000 ? 40 : cw >= 640 ? 28 : 16;
  const candidates = crispScales(dpr);
  for (const s of candidates) {
    const w = Math.floor(cw / (24 * s));
    if (w >= minTiles) return { scale: s, widthTiles: w };
  }
  const s = candidates[candidates.length - 1] || 1;
  return { scale: s, widthTiles: Math.max(16, Math.floor(cw / (24 * s))) };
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
    const hat = Boolean(xmas && entity.kind === 'companion'); // festive hats for buddies only
    const key = `c|${entity.seed}|${entity.kind}|${this.companionIndex.get(entity.open && entity.open.companionId) ?? ''}|${pose}|${facing}|${frame}|${grey ? 1 : 0}|${hat ? 1 : 0}|${th.name}`;
    return this.cache.get(key, () => {
      let look = this.lookOf(entity);
      if (grey) look = greyLook(look, th);
      const buf = paintCharacter(look, pose, facing, frame, { hat, coat, theme: th, blink: true, greyHat: grey });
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
    return this.cache.get(`i|${kind}|${phase || ''}|${th.name}`, () => (kind === 'phase' ? paintPhaseIcon(phase, th) : paintStatusIcon(kind, th)));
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
        this.parquet(g, x, y, w, h);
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
    for (const wl of L.walls) this.wall(g, wl);
    // Round windows on the outer north wall, and one per companion room.
    for (const win of L.windows) this.moonWindow(g, (win.x + 1.5) * TILE, TILE * 1.05, 15, xmas);
    for (const z of L.zones) {
      if (z.kind !== 'room') continue;
      this.moonWindow(g, (z.x + 1.6) * TILE, (z.y + 1.05) * TILE, 12, xmas);
      const art = L.furniture.find((f) => f.type === 'wallArt' && f.teamId === z.teamId);
      if (art && z.w >= 12) this.scroll(g, (z.x + 3) * TILE + 3, z.y * TILE + 9, art.variant || 0);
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
        pxCircle(g, cx, cy, 22, 'rgba(255, 205, 130, 0.05)');
        pxCircle(g, cx, cy, 15, 'rgba(255, 205, 130, 0.06)');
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
    const e = L.door;
    g.fillStyle = th.corridor;
    g.fillRect((e.x - 1) * TILE, e.y * TILE, TILE * 3, TILE);
    g.fillStyle = th.night ? '#5a4a3a' : '#c9a77c';
    g.fillRect((e.x - 1) * TILE + 4, e.y * TILE + 3, TILE * 3 - 8, 15);
    g.fillStyle = mixHex(th.night ? '#5a4a3a' : '#c9a77c', '#000000', 0.15);
    for (let i = 0; i < 8; i++) g.fillRect((e.x - 1) * TILE + 7 + i * 8, e.y * TILE + 6, 4, 9);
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

  wall(g, wl) {
    const th = this.theme;
    const x = wl.x * TILE;
    const y = wl.y * TILE;
    const w = wl.w * TILE;
    const h = wl.h * TILE;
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

  moonWindow(g, cx0, cy0, r, xmas) {
    const th = this.theme;
    const cx = Math.round(cx0);
    const cy = Math.round(cy0);
    pxCircle(g, cx, cy, r + 2, mixHex(th.windowFrame, '#000000', 0.18));
    pxCircle(g, cx, cy, r + 1, th.windowFrame);
    // Sky, one row at a time (pixel gradient), clipped to the circle.
    for (let dy = -r; dy <= r; dy++) {
      const dx = Math.floor(Math.sqrt(r * r - dy * dy) + 0.35);
      const t = (dy + r) / (2 * r);
      g.fillStyle = mixHex(th.sky[0], th.sky[1], Math.round(t * 4) / 4);
      g.fillRect(cx - dx, cy + dy, dx * 2 + 1, 1);
    }
    const P = (dx, dy, c) => {
      if (!inCircle(dx, dy, r)) return;
      g.fillStyle = c;
      g.fillRect(cx + dx, cy + dy, 1, 1);
    };
    const rng = makeRng(hashStr(`${cx},${cy}`));
    if (th.night) {
      for (let i = 0; i < 9; i++) P(Math.floor((rng() - 0.5) * 2 * r), Math.floor((rng() - 0.7) * r * 1.4), th.skyDetail);
      const mr = Math.max(2, Math.round(r * 0.3));
      const mx = Math.round(r * 0.35);
      const my = -Math.round(r * 0.35);
      for (let dy = -mr; dy <= mr; dy++) for (let dx = -mr; dx <= mr; dx++) if (inCircle(dx, dy, mr)) P(mx + dx, my + dy, th.skyDetail);
    } else {
      for (let i = 0; i < 9; i++) P(-Math.round(r * 0.6) + i, -Math.round(r * 0.3), th.skyDetail);
      for (let i = 0; i < 6; i++) P(-Math.round(r * 0.5) + i, -Math.round(r * 0.3) - 1, th.skyDetail);
      for (let i = 0; i < 5; i++) P(Math.round(r * 0.1) + i, Math.round(r * 0.15), th.skyDetail);
    }
    // Bamboo silhouettes.
    const bam = th.night ? '#2a3a55' : '#8fbf8c';
    for (let dy = -r; dy <= r; dy++) {
      P(-Math.round(r * 0.5), dy, bam);
      P(Math.round(r * 0.55), dy, bam);
    }
    for (let i = 1; i <= 4; i++) {
      P(-Math.round(r * 0.5) - i, Math.round(r * 0.1), bam);
      P(Math.round(r * 0.55) + i, -Math.round(r * 0.2), bam);
      P(-Math.round(r * 0.5) + i, -Math.round(r * 0.45), bam);
    }
    for (let dy = -r; dy <= r; dy += 5) {
      P(-Math.round(r * 0.5), dy, mixHex(bam, '#000000', 0.2));
      P(Math.round(r * 0.55), dy + 2, mixHex(bam, '#000000', 0.2));
    }
    if (xmas) {
      for (let i = 0; i < 15; i++) P(Math.floor((rng() - 0.5) * 2 * r), Math.floor((rng() - 0.5) * 2 * r), '#ffffff');
      for (let dy = r - 3; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) P(dx, dy, dy === r - 3 ? '#e4e8ee' : '#f4f6f8');
    }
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

    const items = [];
    const seated = new Map(); // seat key → actor
    for (const a of office.actors.values()) {
      if (a.mode === 'sitting' && a.target) seated.set(`${a.target.x},${a.target.y}`, a);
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
      items.push({ z: (f.y + f.h) * TILE, draw: () => this.drawFurniture(f, owner, office, tick) });
    }
    // Stools by desks that have specialists.
    for (const [id, d] of L.desks) {
      d.stools.forEach((s, i) => {
        const used = [...office.actors.values()].some((a) => a.target && a.target.kind === 'stool' && a.target.x === s.x && a.target.y === s.y && a.mode === 'sitting');
        if (used || this.hasWorkerFor(model, id, i)) items.push({ z: (s.y + 1) * TILE - 6, draw: () => this.drawFurnitureAt({ type: 'stool', x: s.x, y: s.y, w: 1, h: 1 }, 0) });
      });
    }
    // Christmas tree in the lounge.
    if (xmas) {
      const lz = L.zones.find((z) => z.kind === 'lounge');
      if (lz) {
        const tx = lz.x + lz.w - 1;
        const ty = lz.y + lz.h - 2;
        items.push({ z: (ty + 1) * TILE, draw: () => this.drawTree(tx, ty, tick) });
        items.push({ z: (ty + 2) * TILE - 1, draw: () => this.drawFurnitureAt({ type: 'presents', x: tx - 1, y: ty + 1, w: 1, h: 1 }, 0) });
      }
    }
    // Characters.
    this.hits = [];
    for (const a of office.actors.values()) {
      const e = a.entity;
      if (!e) continue;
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
      if (!a.entity || a.mode === 'gone') continue;
      overlays.push(a);
    }
    overlays.sort((p, q) => p.y - q.y);
    for (const a of overlays) {
      a.iconRect = null;
      this.drawIcon(a, tick, state.now);
    }
    this.drawPlaques(state);
    if (xmas) this.drawLights();

    // Text layer at CSS resolution.
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    this.drawLabels(state);
    this.drawTagsAndBubbles(state);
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
    const placed = this.drawFurnitureAt({ ...f, variant: f.variant || (f.owner ? hashStr(f.owner) : f.x * 31 + f.y) }, 0);
    if (!placed) return;
    const { meta, x, y } = placed;
    const ctx = this.ctx;
    const th = this.theme;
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
      const cols = ['#e05a5a', '#e1b54c', '#5d9c6a', '#4f7cc4'];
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

  drawTree(tx, ty, tick) {
    const placed = this.drawFurnitureAt({ type: 'xmasTree', x: tx, y: ty, w: 1, h: 1 }, 0);
    if (!placed) return;
    const ctx = this.ctx;
    const spots = [[15, 12], [12, 18], [18, 22], [9, 28], [21, 31], [14, 26], [12, 36], [20, 38], [7, 40], [24, 41], [16, 33], [10, 23]];
    spots.forEach(([sx, sy], i) => {
      ctx.fillStyle = (i + (tick >> 4)) % 5 === 0 ? '#fff6d8' : i % 3 === 0 ? '#f6b7a8' : '#f3d88f';
      ctx.fillRect(placed.x + sx, placed.y + sy, 2, 2);
    });
  }

  drawLights() {
    // Warm-white string lights, steady (no blinking, no status colours).
    const L = this.layout;
    const ctx = this.ctx;
    const y = 2 * TILE - 9;
    for (let x = 9, i = 0; x < L.w * TILE - 9; x += 13, i++) {
      ctx.fillStyle = this.theme.night ? 'rgba(255,255,255,0.16)' : 'rgba(40,40,40,0.25)';
      ctx.fillRect(x, y - 1 + (i % 2), 13, 1);
      ctx.fillStyle = this.theme.night ? '#ffe7b0' : '#f3d88f';
      ctx.fillRect(x + 5, y + (i % 2), 3, 3);
      ctx.fillStyle = this.theme.night ? '#fff6dc' : '#fbe9b8';
      ctx.fillRect(x + 5, y + (i % 2), 1, 1);
      if (this.theme.night) {
        ctx.fillStyle = 'rgba(255, 220, 150, 0.16)';
        ctx.fillRect(x + 4, y + (i % 2) - 1, 5, 5);
      }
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
    } else if (a.mode === 'activity' && a.activity === 'nap') {
      y -= 4;
      z = a.y + 13;
    }
    return { x: Math.round(x), y: Math.round(y), z };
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
      switch (a.activity) {
        case 'nap':
          return { pose: 'nap', facing: 'down', frame: 0 };
        case 'stretch':
          return { pose: 'stretch', facing: 'down', frame: slow };
        case 'chat':
        case 'puzzle':
          return a.facing === 'up' ? { pose: 'reach', facing: 'up', frame: slow } : { pose: 'chat', facing: a.facing === 'right' ? 'right' : 'left', frame: slow };
        default:
          return { pose: 'reach', facing: 'up', frame: slow };
      }
    }
    return { pose: 'stand', facing: a.facing || 'down', frame: 0 };
  }

  drawActor(a, pos, state) {
    const ctx = this.ctx;
    const { tick, xmas } = state;
    const e = a.entity;
    const { pose, facing, frame } = this.poseOf(a, tick);
    const sprite = this.charSprite(e, pose, facing, frame, xmas);
    const sx = pos.x - CHAR_W / 2;
    const sy = pos.y + FOOT - CHAR_FOOT_Y;
    const selected = state.selectedId === a.id;
    const hovered = state.hoverId === a.id;
    if (a.mode !== 'sitting') {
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
    ctx.globalAlpha = 1;
    if ((selected || hovered) && a.mode === 'sitting') {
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

  /** Recently finished or unread work still earns a check mark; older "done" stays quiet. */
  showsDone(e, now) {
    if (e.status !== 'done') return false;
    if (e.unread) return true;
    return now - (e.lastActivityAt || 0) < 30 * 60000;
  }

  drawIcon(a, tick, now) {
    const e = a.entity;
    const ctx = this.ctx;
    const x = a.screenX;
    if (x == null || a.mode === 'walking' || a.mode === 'waiting') return;
    const top = this.headTop(a);
    let icon = null;
    let bob = 0;
    if (e.status === 'awaiting') {
      icon = this.icon('awaiting');
      bob = tick % 8 < 4 ? 0 : -1;
    } else if (e.status === 'error') {
      icon = this.icon('error');
      bob = tick % 4 < 2 ? 0 : 1;
    } else if (this.showsDone(e, now)) {
      icon = this.icon('done');
    } else if (e.status === 'offline') {
      const c = this.icon('offline');
      if (c) {
        ctx.drawImage(c, Math.round(x - c.width / 2), Math.round(top - c.height - 2));
        a.iconRect = { x: Math.round(x - c.width / 2), y: Math.round(top - c.height - 2), w: c.width, h: c.height };
      }
      return;
    } else if (e.status === 'running' && e.phase && a.mode === 'sitting') {
      icon = this.icon('phase', e.phase);
      bob = tick % 16 < 8 ? 0 : -1;
    }
    if (!icon) return;
    const ix = Math.round(x - icon.width / 2);
    const iy = Math.round(top - icon.height - 1 + bob);
    ctx.drawImage(icon, ix, iy);
    a.iconRect = { x: ix, y: iy, w: icon.width, h: icon.height };
    if (e.status === 'done' && e.unread) {
      const dot = this.icon('unread');
      if (dot) ctx.drawImage(dot, ix + icon.width - 3, iy - 3);
    }
  }

  // ── Text layer (CSS px) ────────────────────────────────────────────────────────────────
  /** Room plaques are part of the world: pixel wood frame, text drawn crisp on top. */
  drawPlaques(state) {
    const L = this.layout;
    const ctx = this.ctx;
    const s = this.scale;
    const th = this.theme;
    this.plaques = [];
    ctx.font = PLAQUE_FONT;
    for (const z of L.zones) {
      if (z.kind !== 'room') continue;
      const name = truncateText(z.team.title, z.w >= 9 ? 8 : 5);
      const textW = ctx.measureText(name).width / s; // world px
      const w = Math.ceil(textW) + 21;
      const h = 16;
      const cx = Math.round((z.x + z.w - (z.w >= 9 ? 2.6 : 1.9)) * TILE);
      const x = Math.round(cx - w / 2);
      const y = Math.round(z.y * TILE + 15);
      pxRoundRect(ctx, x, y, w, h, 1, th.night ? '#3e3024' : '#7b5d40');
      pxRoundRect(ctx, x + 1, y + 1, w - 2, h - 2, 1, th.night ? '#56432f' : '#9c7a55');
      ctx.fillStyle = th.night ? '#6a543d' : '#b28c64';
      ctx.fillRect(x + 2, y + 1, w - 4, 1);
      ctx.fillStyle = th.night ? '#2e241b' : '#6a4f36';
      ctx.fillRect(x + 2, y + h - 2, w - 4, 1);
      ctx.fillStyle = th.night ? '#8a7356' : '#d9b78b';
      ctx.fillRect(x + 2, y + 2, 1, 1);
      ctx.fillRect(x + w - 3, y + 2, 1, 1);
      // The buddy's own status, as a small lamp on the plaque.
      const comp = state.model && state.model.entities.get(`companion:${z.team.companionId}`);
      const dot = comp ? this.statusColor(comp, state.reduced ? 0 : state.tick) || (comp.status === 'offline' ? th.status.offline : null) : null;
      if (dot) {
        ctx.fillStyle = th.outline;
        ctx.fillRect(x + 4, y + 4, 8, 8);
        ctx.fillStyle = dot;
        ctx.fillRect(x + 5, y + 5, 6, 6);
        ctx.fillStyle = mixHex(dot, '#ffffff', 0.4);
        ctx.fillRect(x + 5, y + 5, 2, 1);
      }
      if (state.xmas) {
        ctx.fillStyle = '#2f6b45';
        ctx.fillRect(x - 4, y + 3, 4, 10);
        ctx.fillRect(x + w, y + 3, 4, 10);
        ctx.fillStyle = '#c9584d';
        ctx.fillRect(x - 3, y + 5, 2, 2);
        ctx.fillRect(x + w + 1, y + 9, 2, 2);
      }
      this.plaques.push({ name, x, y, w, h, dot: Boolean(dot) });
    }
  }

  drawLabels(state) {
    const L = this.layout;
    const ctx = this.ctx;
    const s = this.scale;
    const th = this.theme;
    const t = state.t;
    this.labelRects = [];
    ctx.textBaseline = 'middle';
    // Plaque text.
    ctx.font = PLAQUE_FONT;
    ctx.fillStyle = '#fbf3e4';
    ctx.textAlign = 'center';
    for (const p of this.plaques || []) {
      const shift = p.dot ? 5 : 0;
      ctx.fillText(p.name, (p.x + p.w / 2 + shift) * s, (p.y + p.h / 2) * s + 0.5);
    }
    // Zone labels: Cindy-style chips (elevated surface, hairline border, colour only in the dot).
    ctx.font = LABEL_FONT;
    ctx.textAlign = 'left';
    for (const z of L.zones) {
      if (z.kind === 'room' || z.kind === 'lobby') continue;
      let text = '';
      if (z.kind === 'lounge') text = t('lounge');
      else if (z.kind === 'team') text = z.team.title;
      else if (z.kind === 'standalone') text = t('team_standalone');
      else if (z.kind === 'remote') text = t('team_remote', { name: z.team.title });
      if (!text) continue;
      text = truncateText(text, 22);
      const extra = z.overflow ? ' ' + t('more', { n: z.overflow }) : '';
      const tw = ctx.measureText(text + extra).width;
      const dot = null; // dots are reserved for status
      const dotW = dot ? 12 : 0;
      const h = 20;
      const w = Math.ceil(tw) + 16 + dotW;
      let x = z.x * TILE * s + 4 * s;
      if (z.kind === 'lounge') x = (z.x + z.w) * TILE * s - w - 4;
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
      this.labelRects.push({ x, y, w, h });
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
      const full = e.kind === 'companion' ? e.name : truncateText(e.title || state.t('untitled'), 9);
      if (!full) continue;
      const h = 18;
      const iconTop = a.iconRect ? a.iconRect.y : this.headTop(a);
      // Try the full tag, then a shorter one, above the marker; then beside it with a leader.
      let r = null;
      let side = false;
      let name = full;
      for (const candidate of [full, truncateText(full, 5)]) {
        const w = Math.ceil(ctx.measureText(candidate).width) + 20;
        const x = clampX(Math.round(a.screenX * s - w / 2), w);
        const y = Math.round(iconTop * s - h - 2);
        for (const rr of [{ x, y, w, h }, { x, y: y - h - 3, w, h }]) {
          if (free(rr)) {
            r = rr;
            name = candidate;
            break;
          }
        }
        if (r) break;
      }
      if (!r) {
        name = truncateText(full, 5);
        const w = Math.ceil(ctx.measureText(name).width) + 20;
        r = { x: clampX(Math.round(a.screenX * s + 15 * s), w), y: Math.round(this.headTop(a) * s), w, h };
        side = true;
        if (!free(r)) {
          // The pointed-at person is named no matter what: right above their marker.
          if (a.id !== state.hoverId && a.id !== state.selectedId) continue;
          r = { x: clampX(Math.round(a.screenX * s - w / 2), w), y: Math.round(iconTop * s - h - 2), w, h };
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
      for (const candidate of [truncateText(e.title || state.t('untitled'), 9), truncateText(e.title || state.t('untitled'), 5)]) {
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
      const lines = this.wrap(b.text, BUBBLE_MAX_W - 24, 2);
      const w = Math.min(BUBBLE_MAX_W, Math.ceil(Math.max(...lines.map((l) => ctx.measureText(l).width))) + 24);
      const h = lines.length * 17 + 12;
      const ax = a.screenX * s;
      const tag = this.tagRects.get(a.id);
      const anchorTop = tag ? tag.y : (a.iconRect ? a.iconRect.y : this.headTop(a)) * s;
      const x = clampX(Math.round(ax - w / 2), w);
      const y0 = Math.round(anchorTop - h - 7);
      const bottom = this.layout.h * TILE * s - 2;
      // Stay close to the speaker: right above, else right below the feet, else one more step up
      // (with 24 px tiles that step usually lands beyond the team's label, far from the speaker);
      // last resort: just on top of things. A bubble asked for by a click never drifts away.
      const spots = [y0, Math.round((a.screenY + 33) * s), y0 - h - 6]
        .map((y) => ({ x, y, w, h }))
        .filter((r) => r.y > 2 && r.y + r.h <= bottom);
      let placed = spots.find((r) => free(r) && clearOfPeople(r, a.id)) || spots.find(free) || null;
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

