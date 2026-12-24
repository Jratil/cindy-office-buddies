// The lounges: which pieces stand in one of a given width, where people take a break in it, how many there are side by side, and more of
// them where a tall window leaves floor over. office/layout.js puts them on the floor.

/** Where the lounges stand, kept in /kv as `loungeAt`: between the buddies and the projects, or by the front door. Null for anything else. */
export const LOUNGE_PLACES = Object.freeze(['middle', 'bottom']);
export const loungeAtId = (v) => (LOUNGE_PLACES.includes(v) ? v : null);

// The lounge, one band across the building between the buddies and the project areas. Its furniture comes in pieces that are added while
// there is room. Rows 0–1: its back wall; 2: the pieces against it; 3: where people use them; 4: a walkway; 5–6: floor pieces; 7: a
// walkway.
export const LOUNGE_H = 8;
export const LOUNGE_WALL = 2;
// Open plan: no back wall, just one free row where it stood (the tall pieces behind reach up into it).
export const LOUNGE_OPEN_SHIFT = LOUNGE_WALL - 1; // rows the lounge's furniture moves up
export const LOUNGE_H_OPEN = LOUNGE_H - LOUNGE_OPEN_SHIFT;
const spot = (x, y, facing, activity) => ({ x, y, facing, activity });
const WALL_FIRST = [
  { type: 'coffeeBar', w: 3, spots: [spot(0, 3, 'up', 'coffee'), spot(2, 3, 'up', 'coffee')] },
  { type: 'fireplace', w: 3, spots: [spot(1, 3, 'up', 'fire')] },
  { type: 'bookshelf', w: 2, spots: [spot(1, 3, 'up', 'books')] },
  { type: 'arcade', w: 1, spots: [spot(0, 3, 'up', 'arcade')] },
  { type: 'recordPlayer', w: 1, spots: [spot(0, 3, 'up', 'music')] },
  { type: 'fishTank', w: 2, spots: [spot(1, 3, 'up', 'fish')] },
  { type: 'vending', w: 1, spots: [spot(0, 3, 'up', 'snack')] },
  { type: 'teaBar', w: 3, spots: [spot(0, 3, 'up', 'tea'), spot(2, 3, 'up', 'tea')] },
];
// Past the first list only plants are added (no second bookshelf in one lounge).
const WALL_MORE = [{ type: 'plantTall', w: 1, spots: [] }];
// The day's summary (office/summary.js) on a small whiteboard; second in the list, so that even the narrowest lounge has it.
export const SUMMARY_BOARD = { type: 'summaryBoard', w: 2, spots: [] };
const withBoard = (list) => [list[0], SUMMARY_BOARD, ...list.slice(1)];
const sofaSet = { name: 'sofaSet', w: 3, parts: [{ type: 'rug', x: 0, y: 5, w: 3, h: 2, flat: true }, { type: 'sofa', x: 0, y: 5, w: 3, h: 1, seat: true }, { type: 'coffeeTable', x: 1, y: 6, w: 1, h: 1 }], spots: [spot(0, 5, 'down', 'chat'), spot(1, 5, 'down', 'daydream'), spot(2, 5, 'down', 'chat')] };
const FLOOR_FIRST = [
  sofaSet,
  { name: 'catCorner', w: 2, parts: [{ type: 'catBed', x: 0, y: 6, w: 1, h: 1, walkable: true }], spots: [spot(1, 6, 'left', 'cat')], catHome: { x: 0, y: 6 } },
  { name: 'foosballSet', w: 4, parts: [{ type: 'foosball', x: 1, y: 6, w: 2, h: 1 }], spots: [spot(0, 6, 'right', 'foosball'), spot(3, 6, 'left', 'foosball')] },
  { name: 'goSet', w: 4, parts: [{ type: 'puzzleTable', x: 1, y: 5, w: 2, h: 2 }, { type: 'stool', x: 0, y: 5, w: 1, h: 1, seat: true }, { type: 'stool', x: 3, y: 6, w: 1, h: 1, seat: true }], spots: [spot(0, 5, 'right', 'chess'), spot(3, 6, 'left', 'chess')] },
  { name: 'beanBags', w: 3, parts: [{ type: 'beanBag', x: 0, y: 6, w: 1, h: 1, seat: true, variant: 0 }, { type: 'plant', x: 1, y: 6, w: 1, h: 1 }, { type: 'beanBag', x: 2, y: 6, w: 1, h: 1, seat: true, variant: 1 }], spots: [spot(0, 6, 'down', 'nap'), spot(2, 6, 'down', 'nap')] },
  { name: 'guitarCorner', w: 2, parts: [{ type: 'guitar', x: 0, y: 6, w: 1, h: 1 }], spots: [spot(1, 6, 'left', 'guitar')] },
  { name: 'highTableSet', w: 3, parts: [{ type: 'highTable', x: 1, y: 6, w: 1, h: 1 }], spots: [spot(0, 6, 'right', 'chat'), spot(2, 6, 'left', 'chat')] },
];
const FLOOR_MORE = [sofaSet, FLOOR_FIRST[4], FLOOR_FIRST[6], FLOOR_FIRST[2], FLOOR_FIRST[5]];
// Always at the right end: a big potted plant, or the Christmas tree in December.
const TREE_CORNER = { name: 'treeCorner', w: 2, parts: [{ type: 'treeSpot', x: 0, y: 5, w: 2, h: 2 }], spots: [] };

// A wide window holds two or three lounges side by side; the main one (fireplace, sofa, the cat, the tree) is always there.
const LOUNGE_SPLIT2 = 34; // inside width (tiles) from which there are two lounges
const LOUNGE_SPLIT3 = 60; // … and three
export const LOUNGE_MAX_W = 32; // a lounge never gets wider than this; extra room goes to the gaps
const wallPiece = (type) => WALL_FIRST.concat(WALL_MORE).find((p) => p.type === type);
const floorPiece = (name) => FLOOR_FIRST.find((p) => p.name === name);
const LOUNGE_THEMES = {
  // The only lounge (narrow windows): a bit of everything, the favourites first.
  mixed: { wall: [withBoard(WALL_FIRST), WALL_MORE], floor: [FLOOR_FIRST, FLOOR_MORE], tree: true },
  main: {
    wall: [withBoard(['coffeeBar', 'fireplace', 'bookshelf', 'recordPlayer', 'plantTall', 'teaBar'].map(wallPiece)), WALL_MORE],
    floor: [['sofaSet', 'catCorner', 'beanBags', 'highTableSet'].map(floorPiece), [sofaSet, floorPiece('beanBags'), floorPiece('highTableSet')]],
    tree: true,
  },
  games: {
    wall: [['arcade', 'vending', 'fishTank', 'arcade', 'plantTall'].map(wallPiece), WALL_MORE],
    floor: [['foosballSet', 'guitarCorner', 'beanBags', 'highTableSet'].map(floorPiece), [floorPiece('goSet'), floorPiece('beanBags'), floorPiece('highTableSet')]],
    tree: false,
  },
  tea: {
    wall: [['teaBar', 'bookshelf', 'fishTank', 'plantTall'].map(wallPiece), WALL_MORE],
    floor: [['goSet', 'sofaSet', 'beanBags', 'guitarCorner'].map(floorPiece), [floorPiece('goSet'), floorPiece('beanBags')]],
    tree: false,
  },
};

/** How the lounge tier is split for an inside width: { k lounges, w each, themes left to right }. `two`: from which width there are two. */
export function loungeSplit(innerMax, two = LOUNGE_SPLIT2) {
  const k = innerMax >= LOUNGE_SPLIT3 ? 3 : innerMax >= two ? 2 : 1;
  if (k === 1) return { k, w: innerMax - (innerMax % 2), themes: ['mixed'] };
  let w = Math.min(LOUNGE_MAX_W, Math.floor((innerMax - 2 * (k - 1)) / k));
  w -= w % 2;
  return { k, w, themes: k === 2 ? ['main', 'games'] : ['games', 'main', 'tea'] };
}

/** Pick pieces from `first`, then from `more` (at most `passes` times round), while they fit in `w` with 1-tile gaps. */
function fillRow(w, first, more, reserved = 0, passes = 1) {
  const out = [];
  let used = reserved;
  const list = (i) => (i < first.length ? first[i] : more[(i - first.length) % more.length]);
  for (let i = 0; i < first.length + more.length * passes; i++) {
    const p = list(i);
    if (used + (out.length || reserved ? 1 : 0) + p.w > w) {
      if (i < first.length) continue; // a smaller piece further down the list may still fit
      break;
    }
    used += (out.length || reserved ? 1 : 0) + p.w;
    out.push(p);
  }
  return { pieces: out, used };
}

/** Spread pieces across `w`: 1-tile gaps, then up to 4 more tiles per gap, centred. */
function spread(pieces, w, used) {
  const gaps = pieces.length + 1;
  const extra = Math.min(4, Math.floor((w - used) / gaps));
  let x = Math.floor((w - (used + extra * (pieces.length - 1))) / 2);
  const out = [];
  for (const p of pieces) {
    out.push({ p, x });
    x += p.w + 1 + extra;
  }
  return out;
}

/** A lounge `w` tiles wide: its stations, relative to the lounge, and where the cat sleeps (null without a cat corner). */
export function loungeStations(w, theme = 'mixed', opts = {}) {
  const th = LOUNGE_THEMES[theme];
  const inner = w - 2; // a free column at each end to walk around
  const stations = [];
  // opts.board false: the summary board stands beside the owner's office.
  const wallFirst = opts.board === false ? th.wall[0].filter((p) => p !== SUMMARY_BOARD) : th.wall[0];
  const wall = fillRow(inner, wallFirst, th.wall[1]);
  for (const { p, x } of spread(wall.pieces, inner, wall.used)) {
    stations.push({ type: p.type, x: 1 + x, y: LOUNGE_WALL, w: p.w, h: p.h || 1, spots: p.spots.map((s) => ({ ...s, x: 1 + x + s.x })) });
  }
  const corner = th.tree ? TREE_CORNER : null;
  const floor = fillRow(inner, th.floor[0], th.floor[1], corner ? corner.w : 0, 2);
  let catHome = null;
  spread(corner ? floor.pieces.concat([corner]) : floor.pieces, inner, floor.used).forEach(({ p, x }, i) => {
    // Every other group sits one row lower, so that the floor is not a single line-up.
    const dy = p !== corner && i % 2 === 1 ? 1 : 0;
    for (const part of p.parts) stations.push({ ...part, x: 1 + x + part.x, y: part.y + dy, spots: [] });
    if (p.spots.length) stations.push({ type: null, spots: p.spots.map((s) => ({ ...s, x: 1 + x + s.x, y: s.y + dy })) });
    if (p.catHome && !catHome) catHome = { x: 1 + x + p.catHome.x, y: p.catHome.y + dy };
  });
  return { stations, catHome };
}

// ── More of them ────────────────────────────────────────────────────────────────────────────
// Open plan: on the floor that is over when the window is taller than the office, the games corner and the tea room, each where the office
// has none yet. They come and go with the window's height, and nobody elsewhere gets up for it (office/behavior.js extendFloor).

const EXTRA_THEMES = ['games', 'tea'];
const EXTRA_MIN_W = 14;
const EXTRA_MAX_W = 20;
/** Rows of floor one band of them takes, a free row above and below it included. */
export const EXTRA_ROWS = LOUNGE_H_OPEN + 2;
/** Rows over in a very tall floor are given out so many at a time, so that a band stays where it is while the window changes a little. */
const SPREAD = 4;

/** Whether a place for a break is in one of them, and goes when it goes. */
export const isExtraSpot = (id) => typeof id === 'string' && id.startsWith('rest:extra:');

/**
 * Where they stand on a floor `inner` tiles wide with `rows` rows over: [{ theme, x, y, w, h }] from its left and its top, in the middle.
 * `have`: the themes the office has. Both in one band where they fit side by side, else one under the other. They hang from the top, so
 * that a little more or less height moves none of them.
 */
export function extraLounges(inner, rows, have) {
  const themes = EXTRA_THEMES.filter((theme) => !have.includes(theme));
  const across = Math.min(themes.length, inner >= 2 * EXTRA_MIN_W + 2 ? 2 : 1);
  if (!across) return [];
  const w = 2 * Math.floor(Math.min(EXTRA_MAX_W, (inner - 2 * (across - 1)) / across) / 2);
  const all = themes.length / across;
  const n = Math.min(all, Math.floor(rows / EXTRA_ROWS));
  // With all of them there the rows still over go above, between and below the bands. Side by side there is as much floor between them as
  // at the ends.
  const more = n < all ? 0 : SPREAD * Math.floor((rows - n * EXTRA_ROWS) / (n + 1) / SPREAD);
  const gap = Math.max(2, 2 * Math.floor((inner - across * w) / (across + 1) / 2));
  const left = (inner - across * w - gap * (across - 1)) / 2;
  return themes.slice(0, n * across).map((theme, i) => ({ theme, x: left + (i % across) * (w + gap), y: more + Math.floor(i / across) * (EXTRA_ROWS + more), w, h: LOUNGE_H_OPEN }));
}

/** Their mark in a floor plan's signature: '' without any; another height of the window with the same ones does not change it. */
export const extrasMark = (extras) => (extras.length ? `|extra:${extras.map((z) => `${z.theme}${z.y}`).join(',')}` : '');

/** The least height with these where they are, the free rows and the entrance under them (`baseH`, what is in the building, without any). */
export function extrasHeight(baseH, extras) {
  if (!extras.length) return baseH;
  const more = extras[0].y - (baseH - 2); // as many rows as above them
  return extras.at(-1).y + 2 + EXTRA_ROWS + more;
}
