// Santa brings the afternoon tea in the week before Christmas: instead of the courier, a reindeer pulls
// Santa's sleigh in, he holds his sack of milk tea out, leaves it on the lounge table and waves goodbye. The art
// only, painted into PixelBuffers like sprites.js: the reindeer (a trot of four frames), the sleigh with Santa in
// it (riding, holding the sack out, waving), each from all four sides, and the sack he leaves. The renderer joins
// the two with harness lines between the points below. Santa wears the very reds and whites of everyone's December
// hat.

import { PixelBuffer } from './sprites.js';
import { mixHex } from './palette.js';

/**
 * The reindeer's frame: 41×48, the hooves on row 45 (the floor line), its middle over column 20; an odd
 * width, so the mirror facing right has its middle on the same column.
 */
export const REINDEER_W = 41;
export const REINDEER_H = 48;
export const REINDEER_FOOT_Y = 45;
export const REINDEER_CENTER_X = 20;

/** The sleigh's frame, Santa in it: 49×48, the runners on row 45, its middle over column 24. */
export const SLEIGH_W = 49;
export const SLEIGH_H = 48;
export const SLEIGH_FOOT_Y = 45;
export const SLEIGH_CENTER_X = 24;

/** The sack: 14×15 with its outline, the gold string round its neck on row 6. */
export const SANTA_SACK_W = 14;
export const SANTA_SACK_H = 15;
export const SANTA_SACK_NECK_Y = 6;

const shade = (hex, t) => mixHex(hex, '#000000', t);
const tint = (hex, t) => mixHex(hex, '#ffffff', t);

/** The dark office: a little darker and less saturated (as the cat and the tea bag are at night). */
function dim(hex) {
  const p = parseInt(hex.slice(1), 16);
  const y = Math.round(0.3 * ((p >> 16) & 255) + 0.59 * ((p >> 8) & 255) + 0.11 * (p & 255));
  const grey = '#' + ((1 << 24) | (y << 16) | (y << 8) | y).toString(16).slice(1);
  return shade(mixHex(hex, grey, 0.15), 0.1);
}
const dimAll = (pal) => Object.fromEntries(Object.entries(pal).map(([k, v]) => [k, dim(v)]));

function stamp(b, x0, y0, rows, pal) {
  rows.forEach((row, y) => {
    for (let x = 0; x < row.length; x++) {
      const c = pal[row[x]];
      if (c) b.px(x0 + x, y0 + y, c);
    }
  });
}

/** Rows given for the left half and the middle column, mirrored into whole rows. */
const whole = (rows) => rows.map((r) => r + [...r.slice(0, -1)].reverse().join(''));

/** Lay a sprite's opaque pixels over another's, its corner at (x0, y0). */
function lay(b, src, x0, y0) {
  for (let y = 0; y < src.h; y++) {
    for (let x = 0; x < src.w; x++) {
      const i = (y * src.w + x) * 4;
      const X = x0 + x;
      const Y = y0 + y;
      if (!src.data[i + 3] || X < 0 || Y < 0 || X >= b.w || Y >= b.h) continue;
      const j = (Y * b.w + X) * 4;
      for (let k = 0; k < 4; k++) b.data[j + k] = src.data[i + k];
    }
  }
}

/**
 * Paint a layer on its own, outline it, and lay it over the sprite: so Santa, the sack and the sleigh
 * (three reds) keep a dark line between them.
 */
function layer(b, outline, paint) {
  const l = new PixelBuffer(b.w, b.h);
  paint(l);
  lay(b, l.outline(outline), 0, 0);
}

// ── The reindeer ──────────────────────────────────────────────────────────────────────────

const DEER = {
  b: '#94643f', // coat
  h: '#ad7b52', // the light along its back
  s: '#865938', // shoulder and haunch
  d: '#764d30', // in the shade
  l: '#dcc4a0', // muzzle, belly, rump
  w: '#f4eee4', // throat fluff, tail, socks
  a: '#c8a46e', // antlers
  A: '#a7834f', // the far antler
  i: '#d9a989', // inside its ears
  e: '#2a2630', // eyes
  E: '#f4f2f7',
  F: '#6f4b30', // far legs
  f: '#d9d1c4', // their socks
  k: '#2f2a30', // hooves
  H: '#bf2f37', // harness and reins
  G: '#f2c14e', // bells and rings
};
// Rudolph's nose: as red at night, it glows.
const NOSE = '#e0393e';
const NOSE_HI = '#ff8f84';

// Side view, facing left, without its legs; row 0 is y = 7.
const DEER_SIDE = [
  //         1111111111222222222233333333334
  //1234567890123456789012345678901234567890
  '...a..a......A..A........................',
  '....a.a......A.A.........................',
  '.....aa.......AA.........................',
  '......a..a....A..........................', // y 10
  '......a.a....A...........................',
  '.......a....A............................',
  '........a..A.............................',
  '.........aA..............................',
  '........bbbbb..bb........................', // 15
  '......bbbbbbbbbib........................',
  '.....bbbbbbbbbbb.........................',
  '....bbbbEebbbbbb.........................',
  '....bbbbeebbbbbb.........................',
  '...lllllbbbbbbbb.........................', // 20
  '...llllllbbbbbbb.........................',
  '....llllllbbbbbbb........................',
  '......lllwwbbbbbb........................',
  '.........wwbbbbbbb.......................',
  '.........wwbbbbbbbb......................', // 25
  '.........wwwbbbbbbbhhhhhhhhhhhhh.........',
  '.........wwwbbbbbbbbbbbbbbbbbbbbhhh......',
  '..........wwbbbbbbbbbbbbbbbbbbbbbbbh.ww..',
  '..........wwbbbbbbbbbbbbbbbbbbbbbbbbbww..',
  '..........wbbbbbbbbbbbbbbbbbbbbbbbbbbw...', // 30
  '..........bbbbbbsbbbbbbbbbbbbbbbbbbbbb...',
  '..........bbbbbbsbbbbbbbbbbbbbbsbbbbbb...',
  '..........bbbbbbbsbbbbbbbbbbbbbsbbbbbd...',
  '...........dbbbbbbbbbbbbbbbbbbsbbbbbdd...',
  '............ddllllllllllllllllldddd......', // 35
  '..............dlllllllllllllllldd........',
];
// The rest from behind and from the front: the left half and the middle column (x = 20).
const ANTLERS = whole([
  //          11111111112
  //12345678901234567890
  '......a...a..........', // y 3
  '......a...a..........',
  '.......a..a....a.....',
  '........a.a....a.....',
  '.........aa....a.....',
  '...........a..a......',
  '............a.a......',
  '.............a.......', // 10
  '..............a......',
  '...............a.....',
]);
const DEER_UP = whole([
  '................abbbb', // y 13
  '..............bbbbbbb',
  '..........bbb.bbbbbbb',
  '...........bb.bbbbbbb',
  '..............bbbbbbb',
  '...............bbbbbb',
  '...............bbbbbb',
  '...............bbbbbh', // 20
  '..............HHHHHHH',
  '..............bbbbbbh',
  '..............bbbbbbh',
  '..............bbbbbbh',
  '.............HHHHHHHH', // 25: the strap over its back
  '.............bbbbbbbh',
  '............bbbbbbbbb',
  '............bbbbbbllw',
  '............bbbbbllww',
  '............bbbbbllww', // 30
  '............bbbbbllww',
  '............bbbbbllww',
  '............dbbbbbllw',
  '............dbbbbbbll',
  '............dbbbbbbbb', // 35
  '.............dbbbbbbd',
  '.............dddbbbdd',
]);
// From the front the head is a layer of its own, before the chest.
const DEER_CHEST = whole([
  '...............bbbbbb', // y 22
  '.............bbbbbbbb',
  '............dbbbbbbbb',
  '............dbbbbwwww', // 25
  '............dbbwwwwww',
  '............dbwwwwwww',
  '............HHHHHHHHH',
  '............dbbwwwwww',
  '............dbbbwwwww', // 30
  '............dbbbbwwww',
  '............dbbbbbwww',
  '............dbbbbbbww',
  '.............dbbbbbbw',
  '.............dbbbbbbb', // 35
  '.............ddbbbbbb',
  '..............ddbbbbb',
]);
const DEER_FACE = whole([
  '................abbbb', // y 13
  '..............bbbbbbb',
  '.........biii.bbbbbbb',
  '..........bii.bbbbbbb',
  '..............bEebbbb',
  '..............beebbbb',
  '..............bbbbbbb',
  '...............bbllll', // 20
  '...............llllNN',
  '...............lllNNN',
  '...............lllNNN',
  '...............llllNN',
  '................lllll', // 25
  '................dllll',
]);

// Side legs, facing left: x the coat, w the white above the hoof, k the hoof. A planted leg stands
// with its last row on the floor; a lifted one hangs from the body (its first row moves with it).
const SIDE_LEGS = {
  foreStand: ['xxx', 'xxx', 'xxx', 'xxx', 'xxx', 'xxx', 'xx.', 'xx.', 'xx.', 'xx.', 'xx.', 'ww.', 'kk.', 'kk.'],
  foreReach: ['.xxx', '.xxx', '.xxx', '.xxx', '.xxx', '.xxx', '.xx.', 'xx..', 'xx..', 'xx..', 'xx..', 'ww..', 'kk..', 'kk..'],
  forePush: ['xxx.', 'xxx.', 'xxx.', 'xxx.', 'xxx.', 'xxx.', '.xx.', '.xx.', '..xx', '..xx', '..xx', '..ww', '..kk', '..kk'],
  foreLift: ['xxx.', 'xxx.', 'xxx.', 'xxx.', 'xxx.', 'xx..', 'xx..', '.xx.', '..xx', '..ww', '..kk'],
  hindStand: ['xxxx', 'xxxx', 'xxxx', 'xxxx', 'xxxx', '.xxx', '.xxx', '..xx', '.xx.', '.xx.', '.xx.', '.ww.', '.kk.', '.kk.'],
  hindReach: ['.xxxx', '.xxxx', '.xxxx', '.xxxx', '.xxxx', '..xxx', '..xxx', '...xx', '..xx.', '.xx..', '.xx..', '.ww..', '.kk..', '.kk..'],
  hindPush: ['xxxx.', 'xxxx.', 'xxxx.', 'xxxx.', 'xxxx.', '.xxx.', '..xxx', '...xx', '..xx.', '..xx.', '..xx.', '..ww.', '..kk.', '..kk.'],
  hindLift: ['xxxx.', 'xxxx.', 'xxxx.', 'xxxx.', 'xxxx.', '.xxx.', '..xxx', '..xx.', '.xx..', '.ww..', '.kk..'],
};
// A reaching leg leans out in front of its column; a lifted one hangs from this row (plus the bob).
const LEG_DX = { foreReach: -1, hindReach: -1 };
const LIFT_TOP = 32;

// The trot, frame by frame; frame 0 is also standing still. Side: the poses of the near fore, far fore,
// near hind and far hind legs. Ends (from behind or the front): which of the near pair, left and
// right, and of the far pair, are up. Then the body's bob and the bells' swing.
const GAIT = [
  { side: ['foreStand', 'foreStand', 'hindStand', 'hindStand'], ends: [0, 0, 0, 0], dy: 0, swing: 0 },
  { side: ['foreLift', 'forePush', 'hindPush', 'hindLift'], ends: [1, 0, 0, 1], dy: -1, swing: 1 },
  { side: ['foreReach', 'forePush', 'hindPush', 'hindReach'], ends: [0, 0, 0, 0], dy: 0, swing: 0 },
  { side: ['forePush', 'foreLift', 'hindLift', 'hindPush'], ends: [0, 1, 1, 0], dy: -1, swing: -1 },
];

function bell(b, x, y, D) {
  b.rect(x, y, 2, 2, D.G);
  b.px(x, y, tint(D.G, 0.55));
}

function deerSide(b, g, D) {
  const { dy } = g;
  const near = { x: D.b, w: D.w, k: D.k };
  const far = { x: D.F, w: D.f, k: D.k };
  const legs = [[1, 16, far], [3, 32, far], [0, 13, near], [2, 29, near]]; // the far ones first
  for (const [i, x, pal] of legs) {
    const pose = g.side[i];
    const rows = SIDE_LEGS[pose];
    const y = pose.endsWith('Lift') ? LIFT_TOP + dy : REINDEER_FOOT_Y - rows.length + 1;
    stamp(b, x + (LEG_DX[pose] || 0), y, rows, pal);
  }
  stamp(b, 0, 7 + dy, DEER_SIDE, D);
  b.rect(2, 20 + dy, 2, 2, NOSE);
  b.px(2, 20 + dy, NOSE_HI);
  // The collar, the strap over its back with a ring on it, the strap along its side that pulls the
  // sleigh; the reins from its mouth, through the ring, along its back to its rump.
  const red = D.H;
  for (let i = 0; i < 7; i++) {
    b.px(17 - i, 24 + i + dy, red);
    b.px(18 - i, 24 + i + dy, shade(red, 0.2));
  }
  b.rect(20, 26 + dy, 2, 7, red);
  b.rect(13, 31 + dy, 25, 1, red);
  for (const [x, y, w] of [[7, 22, 5], [12, 23, 2], [14, 24, 4], [18, 25, 2], [22, 26, 10], [32, 27, 2]]) b.rect(x, y + dy, w, 1, red);
  b.rect(20, 26 + dy, 2, 1, D.G);
  bell(b, 10 + g.swing, 31 + dy, D);
  bell(b, 14 + g.swing, 29 + dy, D);
}

/** The legs seen from behind or the front: the far pair small and dark between the near one. */
function endLegs(b, g, D, x0, x1) {
  const { ends, dy } = g;
  for (const [x, up] of [[16, ends[2]], [23, ends[3]]]) {
    b.rect(x, 36 + dy, 2, 4 - up, D.F);
    b.rect(x, 40 + dy - up, 2, 2, D.k);
  }
  for (const [x, inner, up] of [[x0, 1, 2 * ends[0]], [x1, 0, 2 * ends[1]]]) {
    b.rect(x, 34 + dy, 3, 5 - dy, D.b);
    b.rect(x + inner, 39, 2, 4 - up, D.b);
    b.rect(x + inner, 43 - up, 2, 1, D.w);
    b.rect(x + inner, 44 - up, 2, 2, D.k);
  }
}

function deerUp(b, g, D, frame) {
  const { dy } = g;
  endLegs(b, g, D, 13, 25);
  stamp(b, 0, 3 + dy, ANTLERS, D);
  stamp(b, 0, 13 + dy, DEER_UP, D);
  // The straps along its sides, to where the sleigh is hitched.
  b.rect(12, 26 + dy, 1, 6, D.H);
  b.rect(28, 26 + dy, 1, 6, D.H);
  if (frame === 2) {
    // Its tail flicks to one side.
    b.rect(19, 33, 3, 2, D.l);
    b.rect(21, 30, 2, 4, D.w);
  }
}

function deerDown(b, g, D, frame) {
  const { dy } = g;
  const nod = frame === 2 ? 1 : dy; // its head nods
  endLegs(b, g, D, 14, 24);
  stamp(b, 0, 22 + dy, DEER_CHEST, D);
  bell(b, 14 + g.swing, 29 + dy, D);
  bell(b, 19 + g.swing, 30 + dy, D);
  bell(b, 25 + g.swing, 29 + dy, D);
  stamp(b, 0, 3 + nod, ANTLERS, D);
  stamp(b, 0, 13 + nod, DEER_FACE, { ...D, N: NOSE });
  b.px(18, 22 + nod, NOSE_HI);
  b.px(19, 21 + nod, NOSE_HI);
}

/**
 * The reindeer in its harness, nobody on it: facing 'left', 'right' (the mirror), 'up' (from behind) or
 * 'down' (from the front); frame 0–3 a trot (0 standing still). At night a little darker, its nose
 * as red. Outlined with theme.outline.
 */
export function paintReindeer(facing, frame, theme) {
  if (facing === 'right') return paintReindeer('left', frame, theme).flipX();
  const D = theme.night ? dimAll(DEER) : DEER;
  const b = new PixelBuffer(REINDEER_W, REINDEER_H);
  const f = frame & 3;
  const g = GAIT[f];
  if (facing === 'up') deerUp(b, g, D, f);
  else if (facing === 'down') deerDown(b, g, D, f);
  else deerSide(b, g, D);
  return b.outline(theme.outline);
}

// ── Santa ─────────────────────────────────────────────────────────────────────────────────

// The December hat's reds and whites (sprites.js santaHat), so he matches everyone's.
const SANTA = {
  r: '#a3242c',
  R: '#c4434b',
  q: '#771a20',
  W: '#fbf8f2',
  V: '#e2dbcf',
  s: '#f6d7bf', // skin
  p: '#efb3a1', // his nose
  c: '#ec9b92', // rosy cheeks
  E: '#2a2630',
  k: '#2f2a30', // belt
  g: '#f2c14e', // buckle
  m: '#3a3338', // gloves
};

// Each view down to where the sleigh hides him, without the hat's pompom: that moves
// on its own, as [column, row, rows].
const SANTA_SIDE = [
  '.....rrrrr..........',
  '....rRRrrrrq........',
  '...rRrrrrrrrqq......',
  '...rrrrrrrrrrqqq....',
  '...rrrrrrrrrq..qq...',
  '..WWWWWWWWWWW.......', // 5
  '..VVWWWWWWWVV.......',
  '..sEsssssWWW........',
  '.psEssssWWW.........',
  '.pWWWccsWWW.........',
  'WWWWWWWWWWrq........', // 10
  'WWWWWWWWWrrrq.......',
  '.WWWWWWWrRrrrq......',
  '.VWWWWWrrRrrrq......',
  '..VWWWrrrrrrrrq.....',
  '..rVWrrrrrrrrrq.....', // 15
  '.Wrrrrrrrrrrrrq.....',
  '.kggkkkkkkkkkkk.....',
  '.Wggrrrrrrrrrqq.....',
  '.Wrrrrrrrrrrrqq.....',
];
const SIDE_POM = [15, 5, ['.WWW.', 'WWWWW', 'VWWV.']];
const SANTA_FRONT = [ // his middle is column 10
  '........rrrrr......',
  '......rrRRrrrrq....',
  '.....rrRrrrrrrrq...',
  '....rrrrrrrrrrrrq..',
  '...qrrrrrrrrrrrrq..',
  '..qq.WWWWWWWWWWW...', // 5
  '.....VWWWWWWWWWV...',
  '......WsssssssW....',
  '......WsEsssEsW....',
  '......WcsspsscW....',
  '......WWWWpWWWW....', // 10
  '.....rWWWWWWWWWr...',
  '....rrWWWWWWWWWrr..',
  '...rrrrWWWWWWWrrrr.',
  '...rRrrrWWWWWrrrrq.',
  '...rRrrrrWWWrrrrrq.', // 15
  '...rrrrrrrWrrrrrrq.',
  '...kkkkkkgggkkkkkk.',
  '...rrrrrrgggrrrrrq.',
  '...rrrrrrrWrrrrrrq.',
];
const FRONT_POM = [1, 6, ['WWW.', 'WWWW', '.VWV']];
const SANTA_BACK = [
  '........rrrrr......',
  '......rrRRrrrrq....',
  '.....rrRrrrrrrrq...',
  '....rrrrrrrrrrrrq..',
  '....rrrrrrrrrrrrqq.',
  '.....WWWWWWWWWWW.qq', // 5
  '.....VWWWWWWWWWV...',
  '......WWWWWWWWW....',
  '......WWWWWWWWW....',
  '.......VWWWWWV.....',
  '.....WWWWWWWWWWW...', // 10
  '....rrrrrrrrrrrrr..',
  '...rrrrrrrqrrrrrrr.',
  '...rRrrrrrqrrrrrrq.',
  '...rRrrrrrqrrrrrrq.',
  '...rrrrrrrqrrrrrrq.', // 15
  '...kkkkkkkkkkkkkkk.',
  '...rrrrrrrrrrrrrrr.',
];
const BACK_POM = [16, 6, ['WWW', 'WWW', '.V.']];

// His arms, over his coat. Driving, seen from the side: the hand with the reins above the dash.
const REIN_ARM = [
  '.........qqq.', // 10
  '......qrrrrq.',
  '.mmWrrrrrrrq.',
  '.mmWrrrrrqq..',
  '....qqqqq....',
];
// Driving, seen from the front: both hands forward at the dash.
const REIN_ARMS = [
  '...rr.........rr...', // 14
  '...rrr.......rrr...',
  '....rrr.....rrr....',
  '.....Wmm...mmW.....',
  '......mm...mm......',
];
// Holding the sack out by its neck, his elbows wide (two columns to the left of him).
const HOLD_ARMS = [
  '....rrr...........rrr..', // 12
  '...rrr.............rrr.',
  '..rrr...............rrr',
  '..rqr...............rqr',
  '...rrWmm........mmWrr..',
  '....qqmm........mmqq...',
];
// Waving: one arm up, the hand to one side and the other.
const WAVE_ARMS = [
  [
    '....................mm.',
    '...................mmm.',
    '...................mmm.',
    '...................WW..',
    '...................rr..',
    '...................rq..', // 5
    '...................rq..',
    '...................rq..',
    '..................rrq..',
    '..................rq...',
    '.................rrq...', // 10
    '................rrrq...',
    '................rrq....',
  ],
  [
    '.....................mm',
    '.....................mm',
    '....................mmm',
    '....................WW.',
    '....................rr.',
    '...................rrq.', // 5
    '...................rq..',
    '..................rrq..',
    '..................rq...',
    '..................rq...',
    '.................rrq...', // 10
    '................rrrq...',
    '................rrq....',
  ],
];

/** A view of Santa, its corner at (x, y), `up` with the trot; the pompom up too, and still up as he comes down. */
function santaView(b, rows, [px, py, pom], x, y, { up, pomUp }) {
  stamp(b, x, y - up, rows, SANTA);
  stamp(b, x + px, y + py - pomUp, pom, SANTA);
}

/** Turned to the viewer. */
function santaFront(b, x, y, o) {
  santaView(b, SANTA_FRONT, FRONT_POM, x, y, o);
  if (o.pose === 'hold') stamp(b, x - 2, y + 12, HOLD_ARMS, SANTA);
  else if (o.pose === 'wave') stamp(b, x, y, WAVE_ARMS[o.frame & 1], SANTA);
  else stamp(b, x, y + 14 - o.up, REIN_ARMS, SANTA);
}

// ── The sleigh ────────────────────────────────────────────────────────────────────────────

const SLEIGH = {
  R: '#b3222b', // its panels
  H: '#cf3d42', // lit
  D: '#86151f', // in the shade, and inside
  g: '#e6b443', // gold trim, runners
  Y: '#f8dd8a',
  y: '#b07f24',
  P: '#4f8f5c', // a green present, a gold bow
  p: '#3b6f46',
  B: '#4f7cc4', // a blue one, a white bow
  b: '#3a5f9c',
  W: '#f6f3ea',
};

function present(l, x, y, w, h, c, dark, ribbon) {
  l.rect(x, y, w, h, c);
  l.rect(x, y, w, 1, tint(c, 0.25));
  l.rect(x + w - 1, y + 1, 1, h - 1, dark);
  const m = x + (w >> 1);
  l.rect(m, y, 1, h, ribbon);
  l.px(m - 1, y - 1, ribbon);
  l.px(m + 1, y - 1, ribbon);
}
const bluePresent = (l, x, y, w, h, C) => present(l, x, y, w, h, C.B, C.b, C.W);
const greenPresent = (l, x, y, size, C) => present(l, x, y, size, size, C.P, C.p, C.g);

/** A panel column, gold along its top (two pixels) and its bottom, lit below the top, dark above the bottom. */
function panelColumn(l, x, top, bottom, C) {
  l.rect(x, top, 1, bottom - top + 1, C.R);
  l.px(x, top + 2, C.H);
  l.px(x, bottom - 1, C.D);
  l.px(x, top, C.Y);
  l.px(x, top + 1, C.g);
  l.px(x, bottom, C.g);
}

/** Columns out from the middle (x = 24), the same on either side: rows[i] is what paint gets i columns away. */
function outwards(rows, paint) {
  rows.forEach((r, i) => (i ? [24 - i, 24 + i] : [24]).forEach((x) => paint(x, r)));
}

/** The gold star on a panel, its middle at (x, y). */
function star(l, x, y, C) {
  l.rect(x, y - 2, 1, 5, C.g);
  l.rect(x - 2, y, 5, 1, C.g);
  l.rect(x - 1, y - 1, 3, 3, C.g);
  l.px(x, y, C.Y);
}

/** A rolled-up corner of gold, 5×4 with its corner at (x, y). */
function scroll(l, x, y, C) {
  l.rect(x + 1, y, 3, 1, C.Y);
  l.rect(x, y + 1, 1, 2, C.g);
  l.rect(x + 4, y + 1, 1, 2, C.g);
  l.rect(x + 1, y + 3, 3, 1, C.g);
  l.px(x + 2, y + 1, C.y);
}

// The near side in profile: for each column from x = 8 its top and bottom row; the curled dash, the
// panel, the high back sweeping up behind him.
const SIDE = [
  [31, 35], [29, 37], [28, 38], [28, 39], [29, 40], [31, 40], [32, 41],
  [33, 41], [33, 41], ...Array.from({ length: 17 }, () => [34, 41]), [33, 41], [33, 41], [32, 41],
  [31, 40], [29, 40], [27, 39], [25, 38], [23, 37], [21, 36], [20, 34], [19, 32], [19, 29],
];

function sleighSide(b, th, C, o) {
  const O = th.outline;
  // Behind: the far runner, the far wall of the sleigh.
  layer(b, O, (l) => {
    l.rect(10, 42, 32, 1, C.y);
    l.rect(13, 32, 26, 3, C.D);
    l.rect(37, 28, 4, 6, C.D);
    l.rect(40, 22, 3, 8, C.D);
  });
  // In the back: a blue present, the tea sack, a green present before it.
  layer(b, O, (l) => bluePresent(l, 36, 26, 5, 9, C));
  if (o.sack) lay(b, paintSantaSack(th), 26, 22);
  layer(b, O, (l) => greenPresent(l, 26, 30, 6, C));
  layer(b, O, (l) => {
    if (o.pose === 'ride') {
      santaView(l, SANTA_SIDE, SIDE_POM, 11, 14, o);
      stamp(l, 11, 24 - o.up, REIN_ARM, SANTA);
    } else {
      santaFront(l, 8, 14, o);
    }
  });
  layer(b, O, (l) => {
    SIDE.forEach(([top, bottom], i) => panelColumn(l, 8 + i, top, bottom, C));
    star(l, 24, 38, C);
    // The near runner on its posts, curling up in front, a ring for the harness on the curl.
    l.rect(13, 42, 2, 2, C.y);
    l.rect(35, 42, 2, 2, C.y);
    l.rect(8, 44, 35, 2, C.g);
    l.rect(8, 44, 35, 1, C.Y);
    for (const [x, y] of [[7, 43], [6, 42], [5, 41], [4, 40], [4, 39], [4, 38], [5, 37], [6, 37], [7, 38]]) {
      l.px(x, y, C.g);
      l.px(x, y + 1, C.y);
    }
    l.rect(6, 35, 2, 2, C.g);
    l.px(6, 35, C.Y);
  });
}

// From behind: the high back, for each column out from the middle its top and bottom row.
const BACK = [
  [31, 41], [31, 41], [31, 41], [31, 41], [30, 41], [30, 41], [30, 41], [29, 41], [29, 41], [28, 41], [28, 41], [27, 41],
  [26, 39], [25, 37], [24, 35],
];

function sleighUp(b, th, C, o) {
  const O = th.outline;
  // Far away, the front: the dash beside him, rolled up at both corners; under it all the runners.
  layer(b, O, (l) => {
    l.rect(13, 20, 23, 12, C.D);
    l.rect(13, 20, 23, 1, C.Y);
    l.rect(13, 21, 23, 1, C.g);
    scroll(l, 9, 18, C);
    scroll(l, 35, 18, C);
  });
  layer(b, O, (l) => {
    l.rect(15, 43, 19, 1, C.y);
    for (const x of [11, 33]) {
      l.rect(x + 1, 42, 3, 2, C.y);
      l.rect(x, 44, 5, 2, C.g);
      l.rect(x, 44, 5, 1, C.Y);
    }
  });
  layer(b, O, (l) => {
    if (o.pose === 'ride') santaView(l, SANTA_BACK, BACK_POM, 14, 8, o);
    else santaFront(l, 14, 8, o);
  });
  layer(b, O, (l) => bluePresent(l, 14, 25, 6, 8, C));
  if (o.sack) lay(b, paintSantaSack(th), 22, 22);
  layer(b, O, (l) => greenPresent(l, 16, 28, 6, C));
  layer(b, O, (l) => {
    outwards(BACK, (x, [top, bottom]) => panelColumn(l, x, top, bottom, C));
    star(l, 24, 36, C);
  });
}

// From the front: the curled dash, for each column out from the middle its top and bottom row; and
// the top of the high back behind his shoulders.
const DASH = [[32, 42], [32, 42], [32, 42], [32, 42], [32, 42], [31, 42], [31, 41], [31, 41], [30, 40], [30, 39], [29, 38], [28, 36], [28, 34]];
const HIGH_BACK = [18, 18, 18, 18, 18, 18, 18, 18, 18, 17, 17, 16, 15, 15];

function sleighDown(b, th, C, o) {
  const O = th.outline;
  layer(b, O, (l) => {
    outwards(HIGH_BACK, (x, top) => {
      l.rect(x, top, 1, 34 - top, C.D);
      l.px(x, top, C.Y);
      l.px(x, top + 1, C.g);
    });
    scroll(l, 7, 13, C);
    scroll(l, 37, 13, C);
  });
  layer(b, O, (l) => bluePresent(l, 11, 23, 5, 8, C));
  if (o.sack) lay(b, paintSantaSack(th), 25, 18);
  layer(b, O, (l) => greenPresent(l, 33, 26, 5, C));
  layer(b, O, (l) => santaFront(l, 14, 12, o));
  layer(b, O, (l) => {
    outwards(DASH, (x, [top, bottom]) => panelColumn(l, x, top, bottom, C));
    star(l, 24, 37, C);
  });
  // The runners, coming up from the floor and curling over outwards like canes, a bar between them.
  layer(b, O, (l) => {
    l.rect(17, 43, 15, 1, C.y);
    for (const [x, d] of [[13, -1], [35, 1]]) {
      l.rect(x, 37, 1, 7, C.g);
      l.rect(x - d, 38, 1, 6, C.y);
      l.rect(d < 0 ? x - 2 : x + 1, 36, 2, 1, C.Y);
      l.rect(x + 3 * d, 37, 1, 2, C.g);
      l.px(x + 2 * d, 39, C.g);
      l.rect(d < 0 ? x - 3 : x - 2, 44, 6, 2, C.g);
      l.rect(d < 0 ? x - 3 : x - 2, 44, 6, 1, C.Y);
    }
  });
}

/**
 * Santa in his sleigh: facing 'left', 'right' (the mirror), 'up' (from behind) or 'down' (from the
 * front). pose 'ride': looking where he goes, the reins in hand, frame 0–3 bobbing in step with the
 * reindeer (the sleigh itself glides); 'hold': turned to the viewer, both hands out round the sack's
 * neck (the sack itself is the renderer's, at sleighHand); 'wave': turned to the viewer, one arm up,
 * frame 0 and 1 the wave. Turned to the viewer in every facing: going up he looks back over the seat.
 * sack: whether the tea sack is in the back, between two presents that stay. At night the sleigh is a
 * little darker, Santa not, as nobody's December hat is.
 */
export function paintSleigh(facing, theme, { pose = 'ride', frame = 0, sack = true } = {}) {
  if (facing === 'right') return paintSleigh('left', theme, { pose, frame, sack }).flipX();
  const C = theme.night ? dimAll(SLEIGH) : SLEIGH;
  const b = new PixelBuffer(SLEIGH_W, SLEIGH_H);
  const f = frame & 3;
  const trot = pose === 'ride' ? f : 0;
  const o = { pose, frame: f, sack, up: -GAIT[trot].dy, pomUp: trot ? 1 : 0 };
  if (facing === 'up') sleighUp(b, theme, C, o);
  else if (facing === 'down') sleighDown(b, theme, C, o);
  else sleighSide(b, theme, C, o);
  return b;
}

// ── Where the renderer joins the two, hands the sack over and hangs a bubble ──────────────

const POINTS = {
  hand: { left: [18, 31], up: [24, 25], down: [24, 29] },
  head: { left: [18, 14], up: [24, 8], down: [24, 12] },
  // Two lines, first to first and second to second. From the side: the strap that pulls the sleigh
  // (from the reindeer's flank to the ring on the runner) and the reins (from its rump to Santa's
  // hand on the dash). From behind and from the front: the straps on the viewer's left and right.
  deer: { left: [[37, 31], [33, 27]], up: [[12, 31], [28, 31]], down: [[12, 26], [28, 26]] },
  sleigh: { left: [[6, 35], [11, 26]], up: [[11, 19], [37, 19]], down: [[11, 39], [37, 39]] },
};

function points(kind, facing, w, dy = 0) {
  const right = facing === 'right';
  const at = ([x, y]) => ({ x: right ? w - 1 - x : x, y: y + dy });
  const p = POINTS[kind][right ? 'left' : facing] || POINTS[kind].left;
  return Array.isArray(p[0]) ? p.map(at) : at(p);
}

/** {x, y} sprite px: where he holds the sack by its neck (its row SANTA_SACK_NECK_Y) in 'hold'. */
export function sleighHand(facing) {
  return points('hand', facing, SLEIGH_W);
}

/** {x, y} sprite px: the top middle of his hat, for a speech bubble to point at. */
export function sleighHead(facing) {
  return points('head', facing, SLEIGH_W);
}

/** The ends of the two harness lines on the reindeer, [{x, y}, {x, y}] sprite px, with the trot's bob. */
export function reindeerHitch(facing, frame = 0) {
  return points('deer', facing, REINDEER_W, GAIT[frame & 3].dy);
}

/** The ends of the two harness lines on the sleigh, in the same order: draw first to first, second to second. */
export function sleighHitch(facing) {
  return points('sleigh', facing, SLEIGH_W);
}

/** The colour of the harness lines (1 px). */
export function harnessColour(theme) {
  return theme.night ? dim(DEER.H) : DEER.H;
}

/**
 * The sack Santa leaves on the table, SANTA_SACK_W × SANTA_SACK_H with its outline (anchor: bottom
 * middle): red, tied with a gold string, two cups of milk tea in its mouth (domed lids, straws).
 */
export function paintSantaSack(theme) {
  const night = theme.night;
  const R = night ? '#9e2c2e' : '#b8312f';
  const G = night ? '#d9ab45' : '#f2c14e';
  const pal = {
    R,
    h: tint(R, 0.2),
    d: shade(R, 0.18),
    f: tint(R, 0.1),
    L: night ? '#d8d4cb' : '#fbfaf6', // lids
    T: night ? '#b39a7a' : '#d9bf98', // milk tea
    s: night ? '#8e8b98' : '#9a96a3', // straws
    G,
    g: shade(G, 0.2),
  };
  const rows = [
    '..............',
    '....s....s....',
    '....s....s....',
    '...LLL..LLL...',
    '..fTTTffTTTf..',
    '...fffffffd...',
    '....GGGGGG....',
    '...RRGRRgRd...',
    '..RhRRRRRRRd..',
    '.RhRRRRRRRRRd.',
    '.RhRRRRRRRRRd.',
    '.RRRRRRRRRRRd.',
    '.RRRRRRRRRRdd.',
    '..dddddddddd..',
    '..............',
  ];
  const b = new PixelBuffer(SANTA_SACK_W, SANTA_SACK_H);
  stamp(b, 0, 0, rows, pal);
  return b.outline(theme.outline);
}
