// Where everything stands in the open plan (office/openplan.js) and what it is made of (office/openart.js): all work on one side, the breaks
// on the other or under it, glass between the parts, the garden in front of the door.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildLayout } from '../../src/office/layout.js';
import { sameSeats } from '../../src/office/behavior.js';
import { hasSide, OFFICE_FLOORS, MEET_W, MEET_W_BIG, ME_W, OPEN_MIN_W } from '../../src/office/openplan.js';
import { livingRoom, BANK_H, BAND_H } from '../../src/office/lounge.js';
import { GARDEN_YARD_H, FUTURE_CORNER_NAMES } from '../../src/office/corners.js';
import { cornerStand } from '../../src/office/cornerart.js';
import { TILE } from '../../src/office/behavior.js';
import { TILE_BLOCKED, TILE_FREE, within } from '../../src/office/path.js';

const team = (id, kind, members) => ({ id, kind, title: id, members, seed: id.length * 7, ...(kind === 'companion' ? { companionId: id } : {}) });
const list = (n, name) => Array.from({ length: n }, (_, i) => name(i));
/** An office: `buddies` of them, `sizes` the tasks of each project, how many work together (`orca`) and at the shared desks (`chats`). */
const office = ({ buddies = 0, sizes = [], orca = 0, chats = 0 }) => [
  ...list(buddies, (i) => team(`companion:${i}`, 'companion', [`companion:${i}`])),
  ...sizes.map((n, p) => team(`project:/p${p}`, 'project', list(n, (i) => `task:${p}-${i}`))),
  ...(orca ? [team('orca', 'orca', list(orca, (i) => `session:o${i}`))] : []),
  ...(chats ? [team('standalone', 'standalone', list(chats, (i) => `session:c${i}`))] : []),
];
const OFFICES = {
  usual: { buddies: 4, sizes: [5, 6, 5, 2, 3], orca: 4, chats: 4 },
  many: { buddies: 7, sizes: [2, 14, 1, 5, 3, 9, 4], orca: 5, chats: 7 },
  huge: { buddies: 3, sizes: [12, 9, 7, 6, 5, 4, 4, 3, 3, 2, 2, 1, 1, 8], orca: 9, chats: 14 },
  alone: { buddies: 1, sizes: [2] },
  nobody: { sizes: [3, 3, 3] },
  chats: { chats: 4 },
  empty: {},
};
const plan = (what, width, extra = {}) => buildLayout(office(OFFICES[what] || what), width, new Map(), { style: 'future', me: true, meet: true, corners: true, bowl: true, ...extra });
const apart = (p, q) => p.x + p.w <= q.x || q.x + q.w <= p.x || p.y + p.h <= q.y || q.y + q.h <= p.y;
const zonesOf = (L, ...kinds) => L.zones.filter((z) => kinds.includes(z.kind));
const desksOf = (L) => L.furniture.filter((f) => f.type === 'sharedDesk');

/** Whether somebody gets to a tile from the garden's gate: over free ones, to a seat or a place beside one of those. */
function reached({ grid, entrance }) {
  const seen = new Uint8Array(grid.w * grid.h);
  const next = [[entrance.x, entrance.y]];
  seen[entrance.y * grid.w + entrance.x] = 1;
  while (next.length) {
    const [x, y] = next.pop();
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const i = (y + dy) * grid.w + x + dx;
      if (!grid.inBounds(x + dx, y + dy) || seen[i] || grid.get(x + dx, y + dy) === TILE_BLOCKED) continue;
      seen[i] = 1;
      if (grid.get(x + dx, y + dy) === TILE_FREE) next.push([x + dx, y + dy]);
    }
  }
  return (p) => seen[p.y * grid.w + p.x] === 1;
}
/** What is wrong with a floor plan, in words; '' when nothing is. */
function wrong(L) {
  const there = reached(L);
  for (const p of [...L.restSpots, ...(L.meet ? L.meet.seats : []), ...L.me.queue, L.robotDock, L.catBowl, ...[...L.desks.values()].flatMap((d) => [d.seat, ...d.stools])]) if (!there(p)) return `nobody gets to ${p.x},${p.y} ${p.id || ''}`;
  const { catHome: c, grid } = L;
  if (![[1, 0], [-1, 0], [0, 1]].some(([dx, dy]) => grid.get(c.x + dx, c.y + dy) === TILE_FREE && there({ x: c.x + dx, y: c.y + dy }))) return 'the cat is shut in';
  const blocks = [...L.zones, ...L.sportsRooms];
  for (const b of blocks) if (b.x < 1 || b.x + b.w > L.w - 1 || b.y < L.northWall || b.y + b.h > L.indoorBottom) return `${b.kind || b.name} through a wall`;
  for (const [i, p] of blocks.entries()) for (const q of blocks.slice(i + 1)) if (!apart(p, q)) return `${p.kind || p.name} over ${q.kind || q.name}`;
  const taken = new Set();
  for (const f of L.furniture) {
    if (f.walkable || ['chair', 'sharedPlace', 'buddyPlace'].includes(f.type)) continue;
    for (let x = f.x; x < f.x + f.w; x++) for (let y = f.y; y < f.y + f.h; y++) {
      if (taken.has(`${x},${y}`)) return `${f.type} over something at ${x},${y}`;
      taken.add(`${x},${y}`);
      if (L.glass.some((g) => (g.y !== undefined ? y === g.y && x >= g.x0 && x < g.x1 : x === g.x && y >= g.y0 && y < g.y1))) return `${f.type} in the glass at ${x},${y}`;
    }
  }
  return new Set(L.restSpots.map((s) => s.id)).size === L.restSpots.length ? '' : 'two places with one id';
}

test('at every width, whatever is in the office and wherever the breaks are: nothing stands on anything else or in the glass, and all of it can be reached', () => {
  for (const name of Object.keys(OFFICES)) {
    for (const loungeAt of ['side', 'middle', 'bottom']) for (const sportsAt of ['side', 'middle', 'bottom']) for (const corners of [true, ['gym', 'garden'], []]) {
      const step = corners === true && loungeAt === sportsAt ? 2 : 14;
      for (let width = 16; width <= 130; width += step) assert.equal(wrong(plan(name, width, { loungeAt, sportsAt, corners })), '', `${name} ${width} ${loungeAt} ${sportsAt} ${corners}`);
    }
  }
});

test('wide, the lounge at the side: the buddies, the owner\'s office, the meeting room and every desk are on one side, the lounge and the sports rooms on the other, which is much narrower', () => {
  for (const name of ['usual', 'many', 'huge']) {
    for (let width = 40; width <= 110; width += 2) {
      const L = plan(name, width, { loungeAt: 'side' });
      const at = `${name} ${width}`;
      const line = L.glass.find((g) => g.x !== undefined);
      const work = [...zonesOf(L, 'room', 'me', 'meet', 'team', 'orca', 'standalone'), ...desksOf(L)];
      assert.ok(work.every((z) => z.x + z.w <= line.x - 2), `${at}: the work, then an aisle`);
      const breaks = [...L.lounges, ...L.sportsRooms];
      assert.ok(breaks.length >= 3 && breaks.every((z) => z.x === line.x + 1 || z.x > line.x + 1), at);
      assert.ok((L.w - 1 - line.x) / L.w <= 0.3, `${at}: ${L.w - 1 - line.x} of ${L.w} tiles`);
      assert.deepEqual([L.door.x, L.door.w], [line.x - 2, 2], `${at}: the front door at the aisle`);
    }
  }
});

test('narrow, the lounge at the bottom: under the windows the glass rooms and the buddies, then the desks, then the lounge, and the sports rooms either side of the way to the front door', () => {
  for (let width = 16; width < 40; width += 2) {
    const L = plan('usual', width, { loungeAt: 'bottom' });
    const ends = (zs) => [Math.min(...zs.map((z) => z.y)), Math.max(...zs.map((z) => z.y + z.h))];
    const [me, buddies, desks, lounge, rooms] = [zonesOf(L, 'me', 'meet'), zonesOf(L, 'room'), zonesOf(L, 'team', 'orca', 'standalone'), L.lounges, L.sportsRooms].map(ends);
    assert.ok(L.w >= OPEN_MIN_W && me[1] <= buddies[0] && buddies[1] < desks[0] && desks[1] < lounge[0], `${width}`);
    const [gym, tennis] = L.sportsRooms;
    if (width >= 36) {
      assert.ok(gym.x > L.lounges[0].x + L.lounges[0].w - 1 && tennis.x === gym.x + gym.w, `${width}: wide enough for the rooms beside the lounge`);
      continue;
    }
    assert.ok(lounge[1] <= rooms[0], `${width}`);
    assert.ok(gym.x + gym.w <= L.door.x && tennis.x >= L.door.x + L.door.w, `${width}: the way between them`);
    assert.equal(gym.x - 1, L.w - 1 - tennis.x - tennis.w, `${width}: the same on both sides`);
  }
});

test('the row along the windows and the desks each have one floor, the one that was picked for them, else a carpet and stone; the lounge keeps its own; between them a line of glass with ways through it', () => {
  const kinds = [...OFFICE_FLOORS.floor];
  assert.deepEqual([...OFFICE_FLOORS.deskFloor].sort(), [...kinds].sort(), 'the same to choose from');
  const picks = [[undefined, undefined], ['lava', 7], ...kinds.map((f, i) => [f, kinds[(i + 2) % kinds.length]]), ...kinds.map((f) => [f, f])];
  for (const width of [18, 30, 46, 60, 90]) {
    for (const loungeAt of ['side', 'middle', 'bottom']) for (const [floor, deskFloor] of picks) {
      const L = plan('usual', width, { loungeAt, floor, deskFloor });
      const on = (z) => L.floors.findLast((f) => within({ ...f, h: Math.ceil(f.h) }, z.x + 1, z.y + z.h - 1)).kind;
      const at = `${width} ${loungeAt} ${floor} ${deskFloor}`;
      const kind = (picked, without) => (kinds.includes(picked) ? picked : without).replace('lounge', 'oak');
      for (const z of zonesOf(L, 'room', 'me', 'meet')) assert.equal(on(z), kind(floor, 'carpet'), `${at} ${z.kind}`);
      for (const z of zonesOf(L, 'lounge')) assert.equal(on(z), 'oak', at);
      for (const z of zonesOf(L, 'team', 'orca', 'standalone')) assert.equal(on(z), kind(deskFloor, 'stone'), at);
      assert.equal(L.floors[0].kind, kind(deskFloor, 'stone'), `${at}: that of the desks first`);
      assert.ok(sameSeats(L, plan('usual', width, { loungeAt })), `${at}: nobody moves for it`);
    }
    const L = plan('usual', width, { loungeAt: 'side' });
    const glass = L.glass.filter((g) => g.y !== undefined).sort((p, q) => p.y - q.y)[0];
    const above = Math.max(...zonesOf(L, 'room', 'me', 'meet').map((z) => z.y + z.h));
    const below = Math.min(...zonesOf(L, 'team', 'orca', 'standalone').map((z) => z.y));
    assert.ok(glass.y >= above && glass.y < below, `${width}: between them`);
    assert.ok(glass.gaps.length >= 1 && glass.gaps.every(([a, b]) => b - a === 4 && a >= glass.x0 && b <= glass.x1), `${width}`);
    for (let x = glass.x0; x < glass.x1; x++) assert.equal(L.grid.get(x, glass.y) === TILE_FREE, glass.gaps.some(([a, b]) => x >= a && x < b), `${width}: ${x}`);
  }
});

test('the buddies sit two to a desk, the desks on the columns of those further down: the edges at the walk in the middle in line', () => {
  for (const what of ['usual', 'many', { buddies: 11, sizes: [9, 5] }]) for (let width = 18; width <= 120; width += 2) {
    const L = plan(what, width);
    const at = `${what.buddies || what} ${width}`;
    const desks = [...new Set(desksOf(L).map((f) => f.x))].sort((p, q) => p - q);
    const step = desks[1] - desks[0];
    const board = L.furniture.find((f) => f.type === 'summaryBoard');
    const benches = L.furniture.filter((f) => f.type === 'buddyBench');
    assert.equal(benches.reduce((n, b) => n + b.places.length, 0), L.zones.filter((z) => z.kind === 'room').length, at);
    for (const y of new Set(benches.map((b) => b.y))) {
      const row = benches.filter((b) => b.y === y).sort((p, q) => p.x - q.x);
      assert.ok(row.slice(0, -1).every((b) => b.places.length === 2) && row.at(-1).places.length <= 2, at);
    }
    for (const b of benches) {
      const col = Math.round((b.x - desks[0]) / step) * step + desks[0];
      if (b.x < board.x) assert.ok(b.x === col - 1 && (b.places.length < 2 || col + 6 - (b.x + b.w) === (step < 10 && b.x + b.w > board.x - 3 ? 1 : 0)), `${at}: left of the board ${b.x} ${b.w}`);
      else assert.ok(b.x - col === (step < 10 && b.x < board.x + 5 ? 1 : 0) && (b.places.length < 2 || b.x + b.w === col + 7), `${at}: right of it ${b.x} ${b.w}`);
    }
  }
});

test('the glass rooms side by side at the windows, the buddies beside them where that takes no more floor; the bigger meeting room where there is room', () => {
  for (let width = 16; width <= 100; width += 2) {
    const { me, meet, northWall } = plan('usual', width);
    assert.deepEqual([me.y, meet.y, meet.x, me.w], [northWall, northWall, me.x + ME_W - 1, ME_W], `${width}`);
    assert.ok([MEET_W, MEET_W_BIG].includes(meet.w), `${width}`);
  }
  // Close to each other: side by side a walk between them, the first desks right at the windows, in line with the owner's; else the row in
  // front of the glass, where the line is, is the free one behind the buddies' chairs. Of the rows of desks each is right under the one before.
  for (let width = 16; width <= 130; width += 2) for (const what of ['usual', 'many', 'alone', { buddies: 11, sizes: [3] }]) {
    const L = plan(what, width);
    const at = `${what.buddies || what} ${width}`;
    const rooms = zonesOf(L, 'room');
    const ys = [...new Set(rooms.map((z) => z.y))].sort((p, q) => p - q);
    const benches = L.furniture.filter((f) => f.type === 'buddyBench');
    const front = L.me.y + L.me.h;
    const beside = benches.filter((b) => b.y <= front);
    if (ys[0] < front) {
      assert.ok(beside.some((b) => b.y === L.me.y + 2) && L.desks.get('companion:0').desk.y === L.furniture.find((f) => f.me && f.type === 'bigDesk').y, `${at}: in line with the owner's desk`);
      const gap = L.me.x - Math.max(...beside.map((b) => b.x + b.w));
      const alone = new Set(beside.map((b) => b.x)).size === 1; // the board has its place between that one and the glass
      assert.equal(gap, alone ? (rooms.length === 1 ? 7 : 4) : 2, `${at}: ${gap}`);
    } else assert.equal(ys[0], front, at);
    for (let i = 1; i < ys.length; i++) assert.equal(ys[i] - ys[i - 1], 3, at);
  }
  const beside = (what, width) => { const L = plan(what, width); return zonesOf(L, 'room').every((z) => z.y < L.me.y + L.me.h); };
  assert.deepEqual([beside('usual', 60), beside('usual', 46), beside('usual', 18), beside('alone', 46)], [true, false, false, true]);
  assert.deepEqual([plan('usual', 60).meet.w, plan('usual', 18).meet.w, beside('usual', 54), plan('usual', 54).meet.w], [MEET_W_BIG, MEET_W, true, MEET_W], 'the smaller one when that lets the buddies sit beside it');
  const L = plan('usual', 60, { me: false, meet: false });
  assert.deepEqual([L.me, L.meet, zonesOf(L, 'room').length], [null, null, 4]);
});

test('the day\'s summary stands in the walk in the middle of the buddies\' last row, in front of everybody, and one walks past it on both sides', () => {
  for (const what of [...Object.keys(OFFICES), { buddies: 2, sizes: [3] }, { buddies: 5, sizes: [3, 4] }, { buddies: 11, sizes: [3] }]) for (let width = 16; width <= 130; width += 2) {
    const L = plan(what, width);
    const at = `${what.buddies || what} ${width}`;
    const board = L.furniture.find((f) => f.type === 'summaryBoard');
    const rows = zonesOf(L, 'room').map((z) => z.y + 2);
    const glass = L.glass.filter((g) => g.y !== undefined).sort((p, q) => p.y - q.y)[0];
    const front = L.me.y + L.me.h; // beside the glass rooms no further back than their front; with nobody there right behind the line at the door
    assert.equal(board.y, rows.length ? Math.max(...rows, front - 1) : front + 1, `${at}: ${rows}`);
    if (glass) assert.ok(board.y < glass.y, `${at}: before the glass`);
    for (const x of [board.x - 1, board.x + board.w]) assert.equal(L.grid.get(x, board.y), TILE_FREE, `${at}: beside it at ${x}`);
    assert.ok(L.me.queue.length >= 3, `${at}: ${L.me.queue.length} in the line`);
  }
  const between = (what, width) => { const L = plan(what, width); const b = L.furniture.find((f) => f.type === 'summaryBoard'); const row = L.furniture.filter((f) => f.type === 'buddyBench' && f.y === b.y); return [row.filter((f) => f.x < b.x).length, row.filter((f) => f.x > b.x).length]; };
  assert.deepEqual([between({ buddies: 4 }, 20), between({ buddies: 8 }, 20), between({ buddies: 5 }, 20), between({ buddies: 8 }, 60)], [[1, 1], [1, 1], [1, 0], [1, 1]]);
  assert.ok(!plan('usual', 60, { me: false }).furniture.some((f) => f.type === 'summaryBoard'), 'the owner\'s: not there without the office');
});

test('the desks stand on one grid of columns, filled from the left, which is as wide as the floor', () => {
  for (const name of ['usual', 'many', 'huge']) {
    for (let width = 18; width <= 110; width += 2) {
      const L = plan(name, width);
      const at = `${name} ${width}`;
      const xs = [...new Set(desksOf(L).map((f) => f.x))].sort((a, b) => a - b);
      const step = xs[1] - xs[0];
      assert.ok(step >= 8 && step <= 10 && xs.every((x) => (x - xs[0]) % step === 0), `${at}: ${xs}`);
      const right = (L.glass.find((g) => g.x !== undefined)?.x ?? L.w + 1) - 2;
      // Room for one more column at most, unless there are not enough desks for that.
      const across = Math.floor((right - xs[0] + step - 6) / step);
      assert.ok(xs.length >= Math.min(across - 1, 4), `${at}: ${xs.length} of ${across}`);
      assert.ok(xs[0] >= 2 && xs.at(-1) + 6 <= right, `${at}: a tile of floor at the sides`);
      if (width < 40) assert.ok(Math.abs(xs[0] - 1 - (L.w - 1 - (xs[0] + (Math.floor((L.w - 4 + 2) / 8) - 1) * step + 6))) <= 1, `${at}: as much on the left as on the right`);
    }
  }
});

test('the team at work together and the other conversations stand among the projects like two more of them, after the others or before them, so that no place is left free for a row of their own', () => {
  const rects = (L, ...kinds) => zonesOf(L, ...kinds).map((z) => [z.x, z.y, z.w, z.h].join()).sort();
  for (const name of ['usual', 'many', 'huge']) for (let width = 18; width <= 110; width += 4) {
    const { sizes, orca, chats, ...rest } = OFFICES[name];
    const all = ['team', 'orca', 'standalone'];
    assert.deepEqual(rects(plan(name, width), ...all), rects(plan({ ...rest, sizes: [...sizes, orca, chats] }, width), 'team'), `${name} ${width}: after them`);
    assert.deepEqual(rects(plan(name, width, { standaloneAt: 'above' }), ...all), rects(plan({ ...rest, sizes: [orca, chats, ...sizes] }, width), 'team'), `${name} ${width}: before them`);
  }
  const [first, second] = ['orca', 'standalone'].map((kind) => zonesOf(plan('usual', 60, { standaloneAt: 'above' }), kind)[0]);
  const desks = zonesOf(plan('usual', 60, { standaloneAt: 'above' }), 'team', 'orca', 'standalone');
  assert.deepEqual([first.y, second.y].map((y) => y === Math.min(...desks.map((z) => z.y))), [true, true]);
  assert.equal(first.x, Math.min(...desks.map((z) => z.x)));
});

test('the lounge and the sports rooms go where their settings put them, each by itself, at any width', () => {
  const where = (L, zs) => {
    const desks = zonesOf(L, 'team', 'orca', 'standalone');
    const [top, bottom] = [Math.min(...desks.map((z) => z.y)), Math.max(...desks.map((z) => z.y + z.h))];
    const line = L.glass.find((g) => g.x !== undefined);
    if (line && zs.every((z) => z.x > line.x)) return 'side';
    return zs.every((z) => z.y + z.h <= top) ? 'middle' : zs.every((z) => z.y >= bottom) ? 'bottom' : '?';
  };
  for (const width of [18, 34, 46, 60, 90]) {
    for (const loungeAt of ['side', 'middle', 'bottom']) for (const sportsAt of ['side', 'middle', 'bottom']) {
      const L = plan('usual', width, { loungeAt, sportsAt });
      // A narrow window has no side: there they are where they would be without a choice.
      const set = (at, else_) => (at === 'side' && width < 40 ? else_ : at);
      assert.deepEqual([where(L, [L.lounges[0]]), where(L, L.sportsRooms)], [set(loungeAt, 'middle'), set(sportsAt, 'bottom')], `${width} ${loungeAt} ${sportsAt}`);
    }
    const L = plan('usual', width);
    assert.deepEqual([where(L, [L.lounges[0]]), where(L, L.sportsRooms)], width < 40 ? ['middle', 'bottom'] : ['side', 'side'], `${width}: nothing picked`);
    assert.equal(hasSide(width), width >= 40);
  }
  assert.equal(new Set(['side', 'middle', 'bottom'].map((loungeAt) => plan('usual', 60, { loungeAt }).signature)).size, 3);
});

test('what is switched off is not there: a sports room, both, the garden', () => {
  for (const width of [18, 46, 60]) {
    for (const corners of [['gym'], ['tennis'], ['garden'], ['gym', 'tennis'], []]) {
      const L = plan('usual', width, { corners });
      assert.deepEqual(L.corners.map((c) => c.name).sort(), corners.slice().sort(), `${width}`);
      assert.equal(L.sportsRooms.length, corners.filter((n) => n !== 'garden').length);
      assert.equal(Boolean(L.frontGarden), corners.includes('garden'), `${width}: nothing in front of the door`);
    }
    assert.deepEqual(plan('usual', width, { corners: ['post', 'garden'] }).corners.map((c) => c.name), ['garden'], 'the parcel desk is only in the classic layout');
  }
  assert.equal(plan('usual', 60, { corners: FUTURE_CORNER_NAMES }).signature, plan('usual', 60).signature);
});

test('the height of the window moves nobody: what it has over is garden, planted further down as well', () => {
  for (const width of [18, 46, 60, 90]) for (const corners of [true, []]) {
    const L = plan('usual', width, { corners });
    assert.equal(L.h, L.indoorBottom + 1 + (corners === true ? GARDEN_YARD_H : 0));
    for (const more of [1, 5, 14]) {
      const tall = plan('usual', width, { corners, minHeight: L.h + more });
      assert.deepEqual([tall.h, tall.baseH, tall.indoorBottom], [L.h + more, L.h, L.indoorBottom], `${width} +${more}`);
      assert.ok(sameSeats(L, tall), `${width} +${more}`);
      assert.equal(tall.signature.replace(/\|h\d+$/, ''), L.signature, `${width} +${more}: the same office, stretched`);
      assert.equal(tall.entrance.y, tall.h - 2, 'people come in by the gate');
    }
    assert.equal(plan('usual', width, { corners, minHeight: L.h - 3 }).h, L.h, 'never shorter than what is in it');
  }
  const planted = (L) => L.furniture.filter((f) => f.type === 'seasonTree').length;
  const h = plan('usual', 60).h;
  assert.ok(planted(plan('usual', 60, { minHeight: h + 10 })) > planted(plan('usual', 60)));
});

test('the garden is full at every width and in every season: a tree, a bench and a bed on either side of the path; in winter there is snow on them, and somebody made of it', () => {
  const garden = (width, season) => plan('usual', width, { season }).furniture.filter((f) => f.nook === 'garden');
  for (const season of ['spring', 'summer', 'autumn', 'winter']) {
    for (let width = 18; width <= 100; width += 2) {
      const L = plan('usual', width, { season });
      const { path } = L.frontGarden;
      const all = L.furniture.filter((f) => f.nook === 'garden');
      for (const side of [all.filter((f) => f.x + f.w <= path.x), all.filter((f) => f.x >= path.x + path.w)]) {
        for (const type of ['seasonTree', 'gardenBench', 'gardenBed']) assert.ok(side.some((f) => f.type === type), `${season} ${width} ${type}`);
      }
      assert.equal(all.some((f) => f.type === 'snowman'), season === 'winter', `${season} ${width}`);
      for (const f of all) if (['gardenBench', 'gardenBed', 'gardenPots'].includes(f.type)) assert.equal(Boolean(f.snow), season === 'winter', `${season} ${width} ${f.type}`);
      assert.ok(all.every((f) => f.type !== 'seasonTree' || f.season === season));
    }
    assert.equal(garden(60, season).some((f) => f.type === 'parasol'), season !== 'winter');
  }
  assert.equal(new Set(['spring', 'summer', 'autumn', 'winter'].map((season) => plan('usual', 60, { season }).signature)).size, 4, 'another season, another picture');
});

test('whoever sits in the garden sits on a bench, one at each end of it', () => {
  for (const width of [18, 24, 60]) {
    const L = plan('usual', width);
    const seats = L.restSpots.filter((s) => s.id.startsWith('rest:corner:garden:') && s.sit);
    assert.equal(seats.length, 4, `${width}`);
    for (const bench of L.furniture.filter((f) => f.type === 'gardenBench').slice(0, 2)) {
      const on = seats.filter((s) => s.y === bench.y && s.x >= bench.x && s.x < bench.x + bench.w).map((s) => (s.x + 0.5) * TILE + cornerStand(s.id).x);
      // The bench is two tiles wide, in the middle of its three.
      assert.deepEqual(on.sort((a, b) => a - b), [bench.x * TILE + 24, bench.x * TILE + 48], `${width}`);
    }
  }
});

test('the sports rooms are of glass: the line above them is their back, or they have one of their own; the wall and the line along the breaks are their sides', () => {
  for (let width = 16; width <= 130; width += 6) for (const loungeAt of ['side', 'middle', 'bottom']) for (const sportsAt of ['side', 'middle', 'bottom']) {
    const L = plan('usual', width, { loungeAt, sportsAt });
    const at = `${width} ${loungeAt} ${sportsAt}`;
    const down = L.glass.find((g) => g.x !== undefined);
    for (const r of L.sportsRooms) {
      const line = L.glass.find((g) => g.y === r.y && g.x0 <= r.x && g.x1 >= r.x + r.w);
      assert.equal(r.back, !line, `${at}: ${r.name}`);
      if (line) assert.ok(line.gaps.every(([a, b]) => b <= r.x || a >= r.x + r.w), `${at}: ${r.name} closed at its back`);
      const [left, right] = r.sides;
      assert.deepEqual([left === 'outer', left === 'line'], [r.x === 1, Boolean(down) && r.x === down.x + 1 && r.y < down.y1], `${at}: ${r.name}`);
      assert.equal(right === 'outer', r.x + r.w === L.w - 1, `${at}: ${r.name}`);
      // Nobody gets in but by the door.
      for (let x = r.x; x < r.x + r.w; x++) {
        assert.equal(L.grid.get(x, r.y), TILE_BLOCKED, at);
        assert.equal(L.grid.get(x, r.y + r.h - 1) === TILE_FREE, x === r.door.x || x === r.door.x + 1, at);
      }
    }
  }
});

test('the windows are as high as in the classic layout, at every width', () => {
  for (const width of [18, 24, 40, 60, 100]) {
    const L = plan('usual', width);
    const { northWall } = buildLayout(office(OFFICES.usual), width, new Map(), { style: 'classic', me: true, meet: true });
    assert.deepEqual([L.northWall, L.me.y, L.grid.get(3, northWall - 1)], [northWall, northWall, TILE_BLOCKED], `${width}`);
  }
});

test('a lounge of any size: nothing over anything else, inside it, the first two rows under the sofas free for the sleigh', () => {
  const boxes = (r) => r.parts.map((p) => ({ x: p.x, y: p.y, w: p.w, h: p.h }));
  for (const how of [{ tall: true }, { tall: true, cafe: true }, { tall: true, more: true }, { tall: false }]) {
    for (let w = how.tall ? 11 : 14; w <= (how.tall ? 24 : 110); w++) for (const h of how.tall ? [8, BANK_H, BANK_H + 6, BANK_H + 7, 60] : [BAND_H]) {
      if (how.tall && !how.more && !how.cafe && h < BANK_H) continue;
      const r = livingRoom({ w, h, ...how });
      const at = `${JSON.stringify(how)} ${w}x${h}`;
      const all = boxes(r);
      all.forEach((p, i) => all.slice(i + 1).forEach((q) => assert.ok(apart(p, q), `${at}: ${JSON.stringify([p, q])}`)));
      assert.ok(all.every((p) => p.x >= 0 && p.x + p.w <= w && p.y >= 0 && p.y + p.h <= h), `${at}: inside`);
      const main = how.tall ? !how.more && !how.cafe : true;
      assert.equal(Boolean(r.cat && r.bowl), main, at);
      if (!main || w < 16) continue;
      const table = r.parts.find((p) => p.type === 'coffeeTable');
      for (const dy of [2, 3]) for (let x = table.x - 1; x <= table.x + 3; x++) assert.ok(!all.some((p) => within(p, x, table.y + dy)) || (dy === 3 && x !== table.x + 3), `${at}: ${x},${table.y + dy}`);
    }
  }
});
