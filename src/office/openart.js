// How the open plan looks (office/openplan.js says what is where): its floors, the glass and the sports rooms, the south wall, the garden in
// the season it is, and the light of the day or the night over the floors. All of it goes into the background, painted once. Like the
// furniture: 24 px a tile, light from the top left, no blur; soft light is a few flat steps.

import { mixHex } from './palette.js';
import { makeRng, hashStr } from '../shared/util.js';
import { PixelBuffer } from './sprites.js';

const T = 24;
const dk = (c, t) => mixHex(c, '#000000', t);
const lt = (c, t) => mixHex(c, '#ffffff', t);

const DAY = {
  night: false,
  shadow: 'rgba(58,44,24,',
  stone: '#efeae2', stoneAlt: '#ebe5db', joint: '#dfd7ca', flecks: ['#d8cfc0', '#cdc7bc', '#e7d1c1', '#c9d5d4', '#f8f5ef'],
  boards: '#dab98b', boardAlt: '#d3b081', boardHi: '#e0c297', boardSeam: '#c29b6b', boardJoint: '#b58c5c',
  planks: '#ece5da', plankAlt: '#e6ded1', plankSeam: '#dcd2c3', plankJoint: '#d6cbba',
  carpet: '#c5cfd9', carpetAlt: '#bfcad5', carpetLo: '#b3bfcb', carpetHi: '#d0d9e1',
  charcoal: '#d5d6d8', charcoalAlt: '#cfd0d2',
  oak: '#e4d0ae', oakAlt: '#e0caa6', oakHi: '#e8d6b7', oakSeam: '#d8c199',
  trim: '#c4bbab',
  wall: '#d6cfc2', wallHi: '#efeae0', wallLo: '#a79e8d',
  paver: '#ddd6ca', paverAlt: '#e5dfd4', paverLo: '#c4bbab', kerb: '#a89f8f',
  hedge: '#6f9a58', hedgeHi: '#89b26e', hedgeLo: '#547a43', soil: '#8a7355', leaf: ['#1f6242', '#2a7a50', '#3b9463', '#66b57d'],
};
const NIGHT = {
  night: true,
  shadow: 'rgba(0,0,0,',
  stone: '#25252a', stoneAlt: '#28282e', joint: '#1c1c21', flecks: ['#33333a', '#3a352f', '#2d3940', '#403740', '#303036'],
  boards: '#4b3727', boardAlt: '#453223', boardHi: '#543f2d', boardSeam: '#35261a', boardJoint: '#2c1f15',
  planks: '#262421', plankAlt: '#2a2723', plankSeam: '#1d1b19', plankJoint: '#1f1d1a',
  carpet: '#2b323c', carpetAlt: '#2f3641', carpetLo: '#232932', carpetHi: '#363e4a',
  charcoal: '#2d2e31', charcoalAlt: '#313236',
  oak: '#362a1f', oakAlt: '#33281d', oakHi: '#3a2d22', oakSeam: '#2b2017',
  trim: '#3a393f',
  wall: '#4a4850', wallHi: '#5d5b64', wallLo: '#302f35',
  paver: '#35343a', paverAlt: '#3a393f', paverLo: '#27262b', kerb: '#1e1d22',
  hedge: '#294329', hedgeHi: '#365636', hedgeLo: '#1b2e1c', soil: '#33291d', leaf: ['#123d2a', '#1a5036', '#256646', '#3f8a60'],
};
// The lawn, and the same under snow.
const LAWN = { day: ['#aecb8f', '#a7c587', '#c0d9a2', '#94b476'], night: ['#263a28', '#233625', '#304831', '#1c2c1e'] };
const SNOW = { day: ['#e9eff2', '#e2eaee', '#ffffff', '#cad6dc'], night: ['#34414d', '#303c48', '#4d5d6b', '#263039'] };
const colours = (th) => (th.night ? NIGHT : DAY);
/** The colour of the floor the desks stand on, which the names of the areas are printed on. */
export const floorColour = (L, th) => colours(th)[L.floors[0].kind];
// The frame of an area of desks by its kind, by day and by night, on a pale floor; on the others it is stronger by so much.
const FRAMES = { orca: ['#9682c8', '#7f6cb8'], standalone: ['#8da5b8', '#566d80'], others: ['#b7ab98', '#5c5449'] };
const FRAME_MORE = { boards: 0.3, oak: 0.2, carpet: 0.2, charcoal: 0.2 };
/** The colours of the dashed frame of an area on that floor: [the line, its corners]. */
export function frameColours(kind, L, th) {
  const ink = th.night ? '#ffffff' : '#000000';
  const line = mixHex((FRAMES[kind] || FRAMES.others)[th.night ? 1 : 0], ink, FRAME_MORE[L.floors[0].kind] || 0);
  return [line, mixHex(line, ink, 0.16)];
}

/** The glass of the rooms and of the lines between the parts of the office: aluminium frames and a light tint. */
export const glassColours = (th) =>
  th.night
    ? { frame: '#5f6672', frameHi: '#7b8390', frameLo: '#454b55', glass: 'rgba(130, 170, 215, 0.16)', glint: 'rgba(255, 255, 255, 0.16)' }
    : { frame: '#a6aeb8', frameHi: '#c9cfd6', frameLo: '#8a929d', glass: 'rgba(160, 200, 228, 0.36)', glint: 'rgba(255, 255, 255, 0.6)' };

const rect = (g, x, y, w, h, c) => {
  g.fillStyle = c;
  g.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
};
/** A filled ellipse without soft edges. */
function oval(g, cx, cy, rx, ry, c) {
  g.fillStyle = c;
  for (let y = -Math.floor(ry); y <= ry; y++) {
    const half = Math.floor(rx * Math.sqrt(Math.max(0, 1 - (y * y) / (ry * ry + 0.01))));
    if (half > 0) g.fillRect(Math.round(cx - half), Math.round(cy + y), half * 2, 1);
  }
}
/** Light that falls on the floor: flat steps, each a little smaller. `a`: how bright in the middle. */
function pool(g, cx, cy, rx, ry, rgb, a) {
  for (let i = 0; i < 10; i++) oval(g, cx, cy, rx * (1 - i / 10), ry * (1 - i / 10), `rgba(${rgb},${a / 10})`);
}

// ── Floors ──────────────────────────────────────────────────────────────────────────────────

/** Terrazzo in slabs of two tiles. */
function stone(g, x, y, w, h, P) {
  rect(g, x, y, w, h, P.stone);
  for (let yy = 0; yy < h; yy += 48) for (let xx = 0; xx < w; xx += 48) if (((xx + yy) / 48) % 2) rect(g, x + xx, y + yy, Math.min(48, w - xx), Math.min(48, h - yy), P.stoneAlt);
  const r = makeRng(hashStr(`terrazzo:${w}x${h}`));
  for (let i = 0; i < (w * h) / 95; i++) {
    const fx = x + Math.floor(r() * (w - 2));
    const fy = y + Math.floor(r() * (h - 2));
    rect(g, fx, fy, i % 3 ? 1 : 2, i % 7 ? 1 : 2, P.flecks[Math.floor(r() * P.flecks.length)]);
  }
  for (let xx = 48; xx < w; xx += 48) rect(g, x + xx, y, 1, h, P.joint);
  for (let yy = 48; yy < h; yy += 48) rect(g, x, y + yy, w, 1, P.joint);
}

/** Parquet: squares of three boards, laid across each other. */
function oak(g, x, y, w, h, P) {
  const r = makeRng(hashStr(`oak:${w}`));
  for (let yy = 0; yy < h; yy += T) {
    for (let xx = 0; xx < w; xx += T) {
      const across = ((xx + yy) / T) % 2 === 0;
      for (let k = 0; k < 3; k++) {
        const c = [P.oak, P.oakAlt, P.oakHi, P.oak][Math.floor(r() * 4)];
        const [dx, dy] = across ? [0, k * 8] : [k * 8, 0];
        const bw = Math.min(across ? T : 8, w - xx - dx);
        const bh = Math.min(across ? 8 : T, h - yy - dy);
        if (bw <= 0 || bh <= 0) continue;
        rect(g, x + xx + dx, y + yy + dy, bw, bh, c);
        rect(g, x + xx + dx, y + yy + dy, across ? bw : 1, across ? 1 : bh, P.oakSeam);
      }
    }
  }
}

/** Long boards of three shades. */
function boards(g, x, y, w, h, P) {
  rect(g, x, y, w, h, P.boards);
  for (let row = 0; row * 8 < h; row++) {
    const yy = y + row * 8;
    const bh = Math.min(8, h - row * 8);
    for (let xx = x - ((row * 53) % 72), k = row * 5; xx < x + w; k++) {
      const len = 72 + ((k * 31) % 4) * T;
      const a = Math.max(x, xx);
      const b = Math.min(x + w, xx + len);
      if (b > a && k % 3) rect(g, a, yy, b - a, bh, k % 3 === 1 ? P.boardAlt : P.boardHi);
      xx += len;
      if (xx < x + w) rect(g, xx, yy, 1, bh, P.boardJoint);
    }
    rect(g, x, yy, w, 1, P.boardSeam);
  }
}

/** Pale planks, 8 px wide and 48 to 96 long, each row begun a little further along so that the joints never line up. */
function planks(g, x, y, w, h, P) {
  rect(g, x, y, w, h, P.planks);
  for (let row = 0; row * 8 < h; row++) {
    const yy = y + row * 8;
    const bh = Math.min(8, h - row * 8);
    for (let xx = x - ((row * 37) % 48), k = row * 3; xx < x + w; k++) {
      const len = 48 + ((k * 29) % 3) * T;
      const a = Math.max(x, xx);
      const b = Math.min(x + w, xx + len);
      if (b > a && k % 4 === 1) rect(g, a, yy, b - a, bh, P.plankAlt);
      xx += len;
      if (xx > x && xx < x + w) rect(g, xx, yy + 1, 1, bh - 1, P.plankJoint);
    }
    rect(g, x, yy, w, 1, P.plankSeam);
  }
}
/** The floor of the classic layout. */
export const paintPlanks = (g, x, y, w, h, th) => planks(g, x, y, w, h, colours(th));

/** Carpet in squares of a tile; `name`: which colours of the palette. One with colours for its pile has that laid across from square to square. */
const carpetOf = (name) => (g, x, y, w, h, P) => {
  const [alt, lo, hi] = ['Alt', 'Lo', 'Hi'].map((k) => P[name + k]);
  rect(g, x, y, w, h, P[name]);
  for (let yy = 0; yy < h; yy += T) {
    for (let xx = 0; xx < w; xx += T) {
      const odd = ((xx + yy) / T) % 2;
      const [cw, ch] = [Math.min(T, w - xx), Math.min(T, h - yy)];
      if (odd) rect(g, x + xx, y + yy, cw, ch, alt);
      if (!lo) continue;
      for (let i = 3; i < T; i += 6) for (let j = 2 + (i % 4); j < T - 1; j += 5) if ((odd ? j : i) < cw && (odd ? i : j) < ch) rect(g, x + xx + (odd ? j : i), y + yy + (odd ? i : j), odd ? 2 : 1, odd ? 1 : 2, (i + j) % 3 ? lo : hi);
    }
  }
};
const FLOORS = { stone, oak, boards, planks, carpet: carpetOf('carpet'), charcoal: carpetOf('charcoal') };

/**
 * The floors, before anything on them. They reach the outer walls, whose tiles are only partly wall, and meet in a thin rail, but where the same
 * floor just goes on: laid from the same corner, they are one.
 */
export function paintFloors(g, L, th) {
  const P = colours(th);
  const ends = (f, tx, ty) => {
    const next = L.floors.findLast((q) => q !== f && tx >= q.x && tx < q.x + q.w && ty >= q.y && ty < q.y + q.h);
    return !next || next.kind !== f.kind || next.x !== f.x || next.y !== f.y;
  };
  L.floors.forEach((f, i) => {
    const { kind, x, y, w, h } = f;
    const a = x === 1 ? T - 8 : x * T;
    const b = x + w === L.w - 1 ? (L.w - 1) * T + 8 : (x + w) * T;
    const top = Math.round(y * T);
    const bottom = Math.round((y + h) * T) + (y + h === L.indoorBottom ? 8 : 0);
    FLOORS[kind](g, a, top, b - a, bottom - top, P);
    if (!i) return;
    if (x > 1) rect(g, a - 1, top, 2, bottom - top, P.trim);
    if (y > L.northWall) rect(g, a, top - 1, b - a, 2, P.trim);
    if (x + w < L.w - 1 && ends(f, x + w, y)) rect(g, b - 1, top, 2, bottom - top, P.trim);
    if (y + h < L.indoorBottom && ends(f, x, y + h)) rect(g, a, bottom - 1, b - a, 2, P.trim);
  });
}

// ── Glass ───────────────────────────────────────────────────────────────────────────────────

/** A pane that runs down the page, seen from above: `x` is its left edge (px). */
export function glassDown(g, x, top, bottom, th) {
  const c = glassColours(th);
  rect(g, x + 1, top, 4, bottom - top, c.glass);
  rect(g, x, top, 1, bottom - top, c.frame);
  rect(g, x + 5, top, 1, bottom - top, c.frame);
  for (let y = top + 6; y < bottom - 4; y += 22) rect(g, x + 2, y, 1, 7, c.glint);
  for (let y = top + T; y < bottom - 4; y += 2 * T) rect(g, x, y, 6, 2, c.frameLo); // posts
}

/** The lines of glass that run down the page; those across it stand in front of people (office/render.js glassAcross). */
export function paintGlassDown(g, L, th) {
  const c = glassColours(th);
  for (const { x, y0, y1, gaps } of L.glass) {
    if (x === undefined) continue;
    let from = y0;
    for (const [a, b] of [...gaps, [y1, y1]].sort((p, q) => p[0] - q[0])) {
      if (a > from) {
        rect(g, x * T + 21, from * T, 4, (a - from) * T, `${colours(th).shadow}0.08)`);
        glassDown(g, x * T + 15, from * T, a * T, th);
        rect(g, x * T + 14, a * T - 3, 8, 3, c.frameLo);
        if (from > y0) rect(g, x * T + 14, from * T, 8, 3, c.frameLo);
      }
      from = Math.max(from, b);
    }
  }
}

/** A run of glass across the page, `w` px wide, with a post every two tiles. */
export function paintGlassRun(w, th) {
  const c = glassColours(th);
  const b = new PixelBuffer(w, 26);
  b.rect(0, 2, w, 21, c.glass);
  for (let x = 0; x < w; x += 48) {
    b.rect(x + 7, 5, 1, 9, c.glint);
    b.rect(x + 9, 4, 1, 5, c.glint);
  }
  b.rect(0, 0, w, 2, c.frame);
  b.rect(0, 0, w, 1, c.frameHi);
  b.rect(0, 23, w, 3, c.frameLo);
  for (let x = 0; x < w - 8; x += 48) b.rect(x, 0, 2, 26, c.frame);
  b.rect(w - 2, 0, 2, 26, c.frame);
  return b;
}

// ── The sports rooms and the south wall ─────────────────────────────────────────────────────

/** Where a sports room begins and ends (world px), by what is at its sides (office/openplan.js placeBreaks): [left, right]. */
export function roomSides({ x, w, sides: [left, right] }) {
  return [x * T + { own: 0, outer: -8, line: -3, shared: 0 }[left], (x + w) * T + { own: 0, outer: 8, shared: 0 }[right]];
}

/** A sports room (office/corners.js placeSportsRoom): its floor from the glass at its back to that at its front, and the glass at its sides. */
function sportsRoom(g, r, th, P) {
  const [left, right] = r.sides;
  const [x0, x1] = roomSides(r);
  const y0 = r.y * T + 17;
  const foot = (r.y + r.h - 1) * T + 17;
  const floor = r.name === 'gym' ? (P.night ? '#4c4f54' : '#aab2bf') : P.night ? '#573b36' : '#c98678';
  rect(g, x0, y0, x1 - x0, foot - y0, floor);
  if (left === 'own') glassDown(g, x0, y0 - 8, foot, th);
  if (left === 'shared') glassDown(g, x0 - 3, y0 - 8, foot, th);
  if (right === 'own') glassDown(g, x1 - 6, y0 - 8, foot, th);
}

/** The rooms, over the floors and the rugs, before the walls and the furniture. The glass across them is with the people (office/render.js). */
export function paintSportsRooms(g, L, th) {
  for (const r of L.sportsRooms) sportsRoom(g, r, th, colours(th));
}

/** A trough of evergreens along the south wall. */
function trough(g, x, y, w, P, k) {
  rect(g, x + 2, y + 13, w, 3, `${P.shadow}0.16)`);
  rect(g, x, y + 5, w, 9, P.night ? '#4b4035' : '#b79a74');
  rect(g, x, y + 5, w, 2, P.night ? '#5e5143' : '#cbb08a');
  rect(g, x, y + 13, w, 1, P.night ? '#2f2820' : '#8f7552');
  for (let i = 4; i < w - 2; i += 7) {
    oval(g, x + i + 1, y + 2, 5, 5, P.hedgeLo);
    oval(g, x + i, y, 5, 5, P.hedge);
    oval(g, x + i - 1, y - 2, 3, 2, P.hedgeHi);
    if ((i + k) % 3 === 0) rect(g, x + i, y - 3, 2, 2, P.night ? '#a7788c' : ['#f3a7bb', '#fbe08a', '#ffffff'][((i + k) % 9) / 3]);
  }
}

/** The south wall: glass between low posts, with evergreens along it where nobody walks in. */
export function paintSouthWall(g, L, th) {
  const P = colours(th);
  const y = L.indoorBottom * T;
  const [x0, x1] = [7, L.w * T - 7];
  rect(g, x0, y + 1, x1 - x0, 4, P.wallHi);
  rect(g, x0, y + 5, x1 - x0, 9, P.wall);
  rect(g, x0 + 9, y + 6, x1 - x0 - 18, 6, glassColours(th).glass);
  for (let x = x0 + 9; x < x1 - 8; x += 48) {
    rect(g, x, y + 4, 3, 11, P.wallHi);
    rect(g, x + 3, y + 4, 1, 11, P.wallLo);
  }
  rect(g, x0, y + 14, x1 - x0, 3, P.wallLo);
  // From the door outwards, past the plant beside it.
  for (let i = 0; i * 5 < L.w; i++) {
    for (const x of [L.door.x - 6 - i * 5, L.door.x + 5 + i * 5]) if (x >= 1 && x + 3 <= L.w - 1) trough(g, x * T + 3, y - 14, 66, P, i);
  }
}

// ── The garden ──────────────────────────────────────────────────────────────────────────────

/** What is in front of the south door (office/corners.js placeFrontGarden): the lawn, the path to the gate and the hedge. */
export function paintGarden(g, { x, y, w, h, path, season }, th) {
  const P = colours(th);
  const snow = season === 'winter';
  const [lawn, alt, hi, lo] = (snow ? SNOW : LAWN)[P.night ? 'night' : 'day'];
  const [x0, y0, W, H] = [x, y, w, h].map((n) => n * T);
  rect(g, x0, y0, W, H, lawn);
  for (let xx = 0; xx < W; xx += 72) rect(g, x0 + xx, y0, Math.min(36, W - xx), H, alt);
  const r = makeRng(hashStr('lawn'));
  for (let i = 0; i < (W * H) / 110; i++) {
    const gx = x0 + Math.floor(r() * (W - 3));
    const gy = y0 + 2 + Math.floor(r() * (H - 5));
    rect(g, gx, gy, 1, 2, i % 3 ? lo : hi);
    rect(g, gx + 1, gy + 1, 1, 1, lo);
  }
  for (let i = 0; i < (W * H) / 5200; i++) {
    const gx = x0 + 20 + Math.floor(r() * (W - 40));
    const gy = y0 + 12 + Math.floor(r() * (H - 40));
    if (snow) {
      oval(g, gx, gy + 1, 16, 4, lo);
      oval(g, gx - 1, gy, 15, 3, hi);
      continue;
    }
    const c = P.night ? '#98a4c4' : ['#ffffff', '#fbe38a', '#f3b9cf'][i % 3];
    rect(g, gx - 1, gy, 3, 1, c);
    rect(g, gx, gy - 1, 1, 3, c);
    rect(g, gx, gy, 1, 1, '#e8a93e');
  }
  // The house's shadow, and the path.
  rect(g, x0 + 6, y0 - 6, W - 12, 11, `${P.shadow}0.16)`);
  rect(g, x0 + 6, y0 + 5, W - 12, 5, `${P.shadow}0.08)`);
  const [px, pw] = [path.x * T, path.w * T];
  const top = y0 - 7;
  rect(g, px - 3, top, pw + 6, H + 7, lo);
  rect(g, px, top, pw, H + 7, P.paver);
  for (let row = 0, yy = top; yy < y0 + H; row++, yy += 18) {
    const bh = Math.min(18, y0 + H - yy);
    for (let xx = px - (row % 2) * 16, k = 0; xx < px + pw; xx += 32, k++) {
      const [a, b] = [Math.max(px, xx), Math.min(px + pw, xx + 32)];
      if ((k * 7 + row * 3) % 5 < 2) rect(g, a, yy, b - a, bh, P.paverAlt);
      if (xx > px) rect(g, xx, yy, 1, bh, P.paverLo);
    }
    rect(g, px, yy, pw, 1, P.paverLo);
  }
  rect(g, px, top, 2, H + 7, P.kerb);
  rect(g, px + pw - 2, top, 2, H + 7, P.kerb);
  // The hedge, open at the gate between two posts.
  const hy = y0 + H - 20;
  for (const [a, b] of [[x0, px - 10], [px + pw + 10, x0 + W]]) {
    rect(g, a, hy + 3, b - a, 13, P.hedgeLo);
    rect(g, a, hy + 1, b - a, 11, P.hedge);
    for (let i = a; i < b; i += 9) {
      oval(g, i + 5, hy + 3, 6, 4, P.hedgeHi);
      rect(g, i + 2, hy + 9, 3, 1, P.hedgeLo);
      rect(g, i + 6, hy + 6, 2, 1, P.hedgeLo);
      if (snow) {
        oval(g, i + 5, hy + 1, 6, 3, hi);
        rect(g, i, hy + 2, 9, 1, hi);
      }
    }
    rect(g, a, hy + 16, b - a, 2, `${P.shadow}0.20)`);
  }
  for (const gx of [px - 10, px + pw + 1]) {
    rect(g, gx, hy - 10, 9, 29, P.wallLo);
    rect(g, gx + 1, hy - 10, 7, 27, P.wall);
    rect(g, gx, hy - 12, 9, 4, P.wallHi);
  }
}

// ── The light ───────────────────────────────────────────────────────────────────────────────

/** By day the panes of the windows lie on the floor below them, slanting, and fade. */
function sunlight(g, L) {
  const y0 = L.northWall * T;
  const reach = 8 * T;
  g.save();
  g.beginPath();
  g.rect(T - 8, y0, (L.w - 2) * T + 16, reach);
  g.clip();
  for (const win of L.windows) {
    const panes = Math.max(2, Math.round((win.w * T) / 64));
    const pw = (win.w * T) / panes;
    for (let k = 0; k < panes; k++) {
      for (let y = 0; y < reach; y += 2) {
        const a = 0.25 * (1 - y / reach) ** 1.3;
        if (a >= 0.02) rect(g, win.x * T + k * pw + 9 + y * 0.62, y0 + y, pw - 15, 2, `rgba(255,250,228,${a.toFixed(3)})`);
      }
    }
  }
  g.restore();
}

/** By night a lamp over every desk, brighter where somebody works, warm rooms and the fire. */
function lamps(g, L) {
  const warm = '255,206,130';
  const cool = '120,190,235';
  for (const f of L.furniture) {
    const cx = (f.x + f.w / 2) * T;
    const cy = (f.y + (f.h || 1)) * T;
    if (f.type === 'sharedDesk') {
      const busy = /1/.test(f.mask || '');
      pool(g, cx, cy + 10, f.w * T * 0.74, 50, warm, busy ? 0.3 : 0.12);
      if (busy) pool(g, cx, cy + 6, f.w * T * 0.4, 20, cool, 0.1);
    } else if (f.type === 'buddyBench') pool(g, cx, cy, f.w * T * 0.64, 52, warm, 0.25);
    else if (f.type === 'fireplace') pool(g, cx, cy + 14, 104, 58, '255,150,70', 0.27);
    else if (f.type === 'sofa' || f.type === 'coffeeBar' || f.type === 'teaBar') pool(g, cx, cy + 8, 74, 38, warm, 0.15);
    else if (f.type === 'tennisTable' || f.type === 'treadmill') pool(g, cx, cy, 66, 36, '235,240,255', 0.09);
    else if (f.type === 'gardenBench') pool(g, cx, cy, 52, 28, warm, 0.2);
  }
  if (L.me) pool(g, (L.me.x + 4) * T, (L.me.y + 3) * T, 88, 56, warm, 0.2);
  if (L.meet) pool(g, (L.meet.x + 4.5) * T, (L.meet.y + 3) * T, 92, 52, cool, 0.13);
  if (L.frontGarden) for (const x of [L.frontGarden.path.x, L.frontGarden.path.x + L.frontGarden.path.w]) pool(g, x * T, L.frontGarden.y * T + 18, 60, 36, warm, 0.35);
}

/** Over the floors and the walls, under the furniture. */
export function paintLight(g, L, th) {
  if (th.night) lamps(g, L);
  else sunlight(g, L);
}

// ── What stands in the garden ───────────────────────────────────────────────────────────────

/** A tree: a fir under snow in winter, else a broad one in the leaves of the season. `z`: its size, 1 is a tree of five tiles. */
export function paintSeasonTree(season, z, th) {
  const P = colours(th);
  return season === 'winter' ? firTree(P, th, z) : broadTree(season, P, th, z);
}

const standing = (b, th, cx) => ({ buf: b.outline(th.outline), ox: T - cx - 1, oy: T - b.h + 4 });

function firTree(P, th, z) {
  const k = (n) => Math.round(n * z);
  const [W, H] = [k(132), k(170) + 6];
  const cx = Math.round(W / 2);
  const b = new PixelBuffer(W, H);
  const r = makeRng(24);
  const [d, m, l, h] = P.leaf;
  b.rect(cx - k(6), H - k(26), k(12), k(26) - 6, P.soil);
  b.rect(cx - k(6), H - k(26), k(4), k(26) - 6, lt(P.soil, 0.18));
  const tiers = [[22, 60, 50], [58, 47, 46], [92, 34, 42], [122, 21, 36]].map(([y, half, tall]) => [H - k(y), k(half), k(tall)]);
  for (const [base, half, tall] of tiers) {
    for (let y = 0; y < tall; y++) {
      const f = y / tall;
      const w = Math.round(half * (0.16 + 0.84 * f ** 0.9));
      for (let x = -w; x <= w; x++) {
        const edge = Math.abs(x) / w;
        // The hem of a tier: boughs of different length.
        const hem = 5 * z * Math.abs(Math.sin((x + base) / 6.2)) + 3 * z * Math.abs(Math.sin(x / 3.1));
        if (y > tall - 9 * z + hem * (1 - edge * 0.4)) continue;
        const n = r();
        b.px(cx + x, base - tall + y, f > 0.82 || edge > 0.86 ? d : x < -w * 0.25 && f < 0.6 ? (n < 0.3 ? h : l) : n < 0.16 ? d : n < 0.62 ? m : l);
      }
    }
    for (let x = 8 - half; x < half - 8; x++) if ((x * 7) % 5 < 3) b.px(cx + x, base - 3 + Math.round(2 * Math.sin(x / 5)), dk(d, 0.25));
  }
  for (const [base, half] of tiers) {
    for (let x = 4 - half; x < half - 4; x += 2 + Math.floor(r() * 7)) {
      const y = base - k(12) - Math.floor(r() * k(14));
      if (b.alpha(cx + x, y)) b.rect(cx + x, y, 3 + Math.floor(r() * 4), 1 + Math.floor(r() * 2), P.night ? '#b9c8d8' : '#f5fafc');
    }
  }
  // Where December's lights hang.
  const lights = tiers.flatMap(([base, half, tall], i) => Array.from({ length: 5 - i }, (_, n) => [cx - Math.round(half * 0.6) + Math.round((half * 1.2 * n) / (4 - i)), base - Math.round(tall * 0.3) - (n % 2) * k(9)]));
  return { ...standing(b, th, cx), lights };
}

const LEAVES = {
  spring: ['#d9799c', '#ee9bb8', '#f7b9cd', '#fde0e8'],
  summer: ['#3d7a41', '#55984f', '#74b361', '#a0cf7c'],
  autumn: ['#a8482a', '#cf6a2f', '#e79642', '#f3c468'],
};
function broadTree(season, P, th, z) {
  const k = (n) => Math.round(n * z);
  const [W, H] = [k(156), k(176)];
  const cx = Math.round(W / 2);
  const b = new PixelBuffer(W, H);
  const r = makeRng(7);
  const leaf = LEAVES[season].map((c) => (P.night ? mixHex(c, '#10141c', 0.5) : c));
  const bark = P.night ? '#4a3527' : '#8a6243';
  for (let y = 0; y < k(70); y++) {
    const w = k(6) + Math.round((y / k(70)) ** 3 * k(7)) + (y < 12 ? 1 : 0);
    const x = cx - w + Math.round(2 * Math.sin(y / 14));
    b.rect(x, H - k(78) + y, w * 2, 1, bark);
    b.rect(x, H - k(78) + y, Math.max(1, k(3)), 1, lt(bark, 0.2));
    b.rect(x + 2 * w - k(4), H - k(78) + y, k(4), 1, dk(bark, 0.22));
  }
  for (const side of [-1, 1]) for (let i = 0; i < k(34); i++) b.rect(cx + side * i - 2, H - k(74) - Math.round(i * 0.9), Math.max(1, k(5) - Math.floor(i / 9)), k(4), dk(bark, side > 0 ? 0.14 : 0));
  const blob = (x, y, rx, ry, c) => {
    for (let j = -ry; j <= ry; j++) for (let i = -rx; i <= rx; i++) if ((i / rx) ** 2 + (j / ry) ** 2 < 1 - 0.16 * r()) b.px(x + i, y + j, c);
  };
  // Puffs of leaves in four shades, each a little smaller and further to the light.
  const puffs = [[-46, 74, 28, 20], [46, 76, 28, 20], [-26, 48, 32, 25], [28, 50, 32, 25], [0, 84, 38, 21], [0, 34, 30, 24], [-56, 56, 18, 15], [57, 58, 17, 15]].map((q) => q.map(k));
  [[0, 4, 1, 1], [-1, 0, 0.9, 0.88], [-5, -5, 0.66, 0.6], [-9, -9, 0.32, 0.28]].forEach(([dx, dy, fx, fy], i) => puffs.forEach(([x, y, rx, ry]) => blob(cx + x + k(dx), y + k(dy), Math.round(rx * fx), Math.round(ry * fy), leaf[i])));
  for (let i = 0; i < 420 * z * z; i++) {
    const x = 4 + Math.floor(r() * (W - 8));
    const y = k(10) + Math.floor(r() * k(96));
    if (b.alpha(x, y)) b.rect(x, y, 2, 1, leaf[Math.floor(r() * 4)]);
  }
  return standing(b, th, cx);
}

/** A round table under a striped parasol. */
export function paintParasol(th) {
  const dim = (c) => (th.night ? dk(c, 0.34) : c);
  const b = new PixelBuffer(76, 84);
  const cx = 38;
  for (const x of [8, 58]) {
    b.rect(x, 64, 11, 4, dim('#d8a877'));
    b.rect(x, 68, 11, 2, dim('#94663c'));
    for (const leg of [1, 8]) b.rect(x + leg, 70, 2, 8, dim('#94663c'));
  }
  b.rect(cx - 1, 20, 3, 58, dim('#8c8f96'));
  b.rect(cx - 1, 20, 1, 58, dim('#c4c7cd'));
  for (let y = 0; y < 9; y++) {
    const w = Math.round(20 * Math.sqrt(1 - ((y - 4) / 5) ** 2));
    b.rect(cx - w, 56 + y, 2 * w + 1, 1, dim(y < 3 ? '#d8a877' : '#c79463'));
  }
  b.rect(cx - 9, 56, 5, 4, dim('#ffffff'));
  b.rect(cx + 6, 58, 6, 3, dim('#d8344a'));
  for (let y = 0; y < 26; y++) {
    const w = Math.round(36 * Math.sin((((y + 3) / 29) * Math.PI) / 2));
    for (let x = -w; x <= w; x++) {
      const stripe = Math.floor((x / Math.max(1, w) + 1) * 3.5) % 2;
      b.px(cx + x, 8 + y + (y > 22 && (x + 40) % 12 < 6 ? 1 : 0), dim(stripe ? '#fff6ea' : x < 0 ? '#e2695c' : '#cf5449'));
    }
  }
  b.rect(cx - 1, 4, 3, 5, dim('#c9a35c'));
  return { buf: b.outline(th.outline), ox: -2, oy: T - 84 + 5 };
}

/** Somebody made of snow, with a hat, a scarf and a carrot. */
export function paintSnowman(th) {
  const dim = (c) => (th.night ? dk(c, 0.34) : c);
  const [snow, shade, light] = [dim('#eef4f8'), dim('#cddae3'), dim('#ffffff')];
  const b = new PixelBuffer(48, 58);
  const cx = 24;
  const ball = (cy, r) => {
    for (let y = -r; y <= r; y++) for (let x = -r - 1; x <= r + 1; x++) if ((x / (r + 1)) ** 2 + (y / r) ** 2 <= 1) b.px(cx + x, cy + y, x + y > r * 0.75 ? shade : x + y < -r * 0.7 ? light : snow);
  };
  ball(45, 12);
  ball(26, 9);
  // Arms of twigs.
  const twig = dim('#7a5638');
  for (const [x, y, w, h] of [[8, 24, 7, 2], [6, 21, 2, 4], [9, 20, 2, 4], [34, 23, 7, 2], [40, 20, 2, 4], [37, 19, 2, 4]]) b.rect(x, y, w, h, twig);
  ball(13, 7);
  const coal = dim('#2f333b');
  for (const [x, y] of [[20, 11], [26, 11], [24, 24], [24, 29], [24, 39]]) b.rect(x, y, 2, 2, coal);
  b.rect(24, 14, 6, 2, dim('#e8863c'));
  b.rect(24, 14, 3, 1, dim('#f4a55f'));
  const red = dim('#d2453f');
  b.rect(17, 18, 15, 3, red);
  b.rect(17, 18, 15, 1, dim('#e76a60'));
  b.rect(28, 20, 4, 9, red);
  b.rect(28, 28, 4, 1, dim('#a8332f'));
  b.rect(15, 6, 19, 2, coal);
  b.rect(18, 0, 13, 6, coal);
  b.rect(18, 4, 13, 2, red);
  return { buf: b.outline(th.outline), ox: -1, oy: T - 58 + 1 };
}

/** Two bicycles. */
export function paintBikes(th) {
  const dim = (c) => (th.night ? dk(c, 0.34) : c);
  const b = new PixelBuffer(76, 40);
  const dark = dim('#3a3d44');
  const line = (x0, y0, x1, y1, c) => {
    const n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0));
    for (let i = 0; i <= n; i++) b.rect(Math.round(x0 + ((x1 - x0) * i) / n), Math.round(y0 + ((y1 - y0) * i) / n), 2, 2, c);
  };
  for (const [x, c] of [[4, dim('#3f9e8f')], [34, dim('#e07a4b')]]) {
    for (const wx of [x + 8, x + 28]) {
      for (const [r, col] of [[8, dark], [7, dim('#6b7078')]]) for (let a = 0; a < 48; a++) b.px(Math.round(wx + r * Math.cos((a / 48) * 6.283)), Math.round(28 + r * Math.sin((a / 48) * 6.283)), col);
      b.rect(wx - 1, 27, 2, 2, dim('#c4c7cd'));
    }
    for (const [x0, y0, x1, y1] of [[8, 27, 14, 15], [14, 15, 25, 15], [25, 15, 28, 27], [14, 16, 18, 27], [25, 15, 18, 27]]) line(x + x0, y0, x + x1, y1, c);
    line(x + 25, 15, x + 24, 9, dark);
    b.rect(x + 22, 8, 7, 2, dark);
    b.rect(x + 11, 12, 7, 3, dim('#5a4632'));
  }
  return { buf: b.outline(th.outline), ox: 0, oy: T - 40 + 2 };
}
