// Open-plan office: the switch in the top bar, the layout it builds, and that the rooms style is
// left exactly as it was.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildLayout, officeStyle, NORTH_WALL_OPEN, OUTER_WALL, AREA_FREE, AREA_FREE_TIGHT, OPEN_MIN_W, SHARED_PLACE_W, UNIT_H, gridColumns, gridPlaces } from '../src/layout.js';
import { skyAt, glassOf, GLASS_TINTS } from '../src/sky.js';
import { buildModel } from '../src/model.js';
import { demoSnapshot } from '../src/demo.js';
import { chipTip, MORE_ITEMS, menuItem } from '../src/tips.js';
import { makeT, LANGS } from '../src/i18n.js';
import { TILE_GOAL_ONLY, findPath } from '../src/path.js';
import { readKv, updateKv } from '../src/kvstore.js';
import { prefsFromStore, prefsToStore, newsToShow } from '../src/app.js';
import { hasString } from '../src/i18n.js';

const NOW = 1_800_000_000_000;
const team = (id, kind, members, extra = {}) => ({ id, kind, title: id, members, seed: id.length * 7, ...extra });

function sampleTeams() {
  return [
    team('companion:a', 'companion', ['companion:a', 'session:d1', 'session:d2']),
    team('companion:b', 'companion', ['companion:b']),
    team('companion:c', 'companion', ['companion:c']),
    team('project:/p1', 'project', ['task:1', 'task:2', 'task:3', 'task:4', 'task:5']),
    team('project:/p2', 'project', ['task:6']),
    team('project:/p3', 'project', ['task:7', 'task:8', 'task:9']),
    team('standalone', 'standalone', ['session:s1', 'session:s2']),
    team('remote:dev', 'remote', ['session:r1']),
  ];
}

const open = (teams, width, extra = {}) => buildLayout(teams, width, new Map(), { style: 'open', ...extra });
const MACHINES = new Set(['vending', 'coffeeBar', 'arcade']);

test('the rooms style stays exactly as it was (what buildLayout draws when no style is given)', () => {
  for (const width of [18, 40, 64]) {
    const plain = buildLayout(sampleTeams(), width, new Map());
    const rooms = buildLayout(sampleTeams(), width, new Map(), { style: 'rooms' });
    assert.equal(plain.style, 'rooms');
    assert.deepEqual(rooms.zones, plain.zones);
    assert.deepEqual(rooms.walls, plain.walls);
    assert.deepEqual(rooms.furniture, plain.furniture);
    assert.ok(plain.walls.some((w) => w.teamId), `width ${width}: rooms have their walls`);
    assert.ok(!plain.furniture.some((f) => f.type === 'sharedDesk' || f.type === 'sharedPlace'), `width ${width}: single desks in the rooms style`);
    assert.notEqual(open(sampleTeams(), width).signature, plain.signature, 'another style, another floor plan');
  }
});

for (const width of [18, 26, 40, 64, 96]) {
  test(`open plan: everyone can still get everywhere from the entrance (width ${width})`, () => {
    const L = open(sampleTeams(), width);
    assert.equal(L.style, 'open');
    const targets = [];
    for (const [id, d] of L.desks) {
      targets.push({ what: `seat ${id}`, ...d.seat });
      for (const s of d.stools) targets.push({ what: `stool ${id}`, ...s });
    }
    for (const s of L.restSpots) targets.push({ what: s.id, x: s.x, y: s.y });
    for (const t of targets) assert.ok(findPath(L.grid, L.entrance.x, L.entrance.y, t.x, t.y), `unreachable: ${t.what} at ${t.x},${t.y}`);
  });
}

test('open plan: no walls, doors, nameplates or wall art round the buddies; each has a desk of their own', () => {
  const L = open(sampleTeams(), 64);
  const rooms = L.zones.filter((z) => z.kind === 'room');
  assert.equal(rooms.length, 3);
  assert.ok(rooms.every((z) => z.open));
  assert.ok(L.walls.every((w) => w.outer), 'only the building keeps its walls: none round the buddies or the lounges');
  for (const type of ['roomDoor', 'nameplate', 'wallArt']) assert.ok(!L.furniture.some((f) => f.type === type), type);
  for (const z of rooms) {
    const own = [...L.desks.values()].filter((d) => d.teamId === z.teamId && d.facing === 'down');
    assert.equal(own.length, 1, `${z.teamId}: the buddy's own desk, facing the room`);
  }
});

test("open plan: buddies' desks stay close together right under the windows, rows are not stretched, and the lounge comes one or two rows after", () => {
  for (const width of [18, 40, 64]) {
    const L = open(sampleTeams(), width);
    const rooms = L.zones.filter((z) => z.kind === 'room').sort((p, q) => p.y - q.y || p.x - q.x);
    for (let i = 1; i < rooms.length; i++) {
      if (rooms[i].y === rooms[i - 1].y) assert.ok([1, 4].includes(rooms[i].x - (rooms[i - 1].x + rooms[i - 1].w)), 'a tile apart on a desk; between two desks, their ends and two tiles to walk');
    }
    // The first row's free top row is right under the wall.
    assert.equal(Math.min(...rooms.map((z) => z.y)), L.northWall, `width ${width}: no corridor along the windows`);
    // A buddy with no conversations of their own: the free row on top, the seat and the desk.
    for (const z of rooms.filter((r) => r.team.members.length === 1)) assert.equal(z.h, 3, z.teamId);
    const buddiesEnd = Math.max(...rooms.map((z) => z.y + z.h));
    // Buddy a started conversations, so the row ends with their chairs: one free row before the
    // lounge.
    assert.equal(Math.min(...L.lounges.map((z) => z.y)), buddiesEnd + 1, `width ${width}: one free row between the last chairs and the lounge`);
  }
  // Without such desks, the desks' fronts keep two free rows before the lounge.
  const plain = () => sampleTeams().map((t) => (t.id === 'companion:a' ? { ...t, members: ['companion:a'] } : t));
  for (const width of [18, 40, 64]) {
    const L = open(plain(), width);
    const rooms = L.zones.filter((z) => z.kind === 'room');
    const buddiesEnd = Math.max(...rooms.map((z) => z.y + z.h));
    assert.equal(Math.min(...L.lounges.map((z) => z.y)), buddiesEnd + 2, `width ${width}: two free rows between the desks' fronts and the lounge`);
  }
});

test("open plan: a buddy's own conversations sit close in front of them, two rows from their desk, the area ending at the last chair", () => {
  for (const width of [18, 40, 64]) {
    const L = open(sampleTeams(), width);
    const zone = L.zones.find((z) => z.kind === 'room' && z.teamId === 'companion:a');
    const buddy = [...L.desks.values()].find((d) => d.teamId === 'companion:a' && d.facing === 'down');
    const own = ['session:d1', 'session:d2'].map((id) => L.desks.get(id));
    assert.equal(own[0].desk.y - buddy.desk.y, 3, `width ${width}: two free rows between the buddy's desk and the first one in front`);
    assert.equal(own[1].desk.y - own[0].desk.y, 4, 'then a desk every four rows, as before');
    for (const d of own) assert.equal(d.desk.x, buddy.desk.x, 'in the buddy\'s column');
    assert.equal(zone.y + zone.h - 1, own[1].seat.y, `width ${width}: the area ends with the last chair`);
    // Everyone still gets to their seat (and the rows in between stay free floor).
    for (const y of [buddy.desk.y + 1, buddy.desk.y + 2]) assert.equal(L.grid.get(buddy.desk.x, y), 0, `width ${width}: row ${y} free`);
    for (const d of [buddy, ...own]) assert.ok(findPath(L.grid, L.entrance.x, L.entrance.y, d.seat.x, d.seat.y), `width ${width}: reach ${d.seat.x},${d.seat.y}`);
  }
});

test('open plan, narrow window: the next row of buddies sits right under the chair of a desk in front of the row above', () => {
  // No free row between that chair and the next row's own free top row (a marker over the head right
  // below may reach the chair). Six buddies: four at two desks closed up in a narrow window, then two.
  const four = (withDesk) => [
    team('companion:a', 'companion', withDesk ? ['companion:a', 'session:d1'] : ['companion:a']),
    ...['b', 'c', 'd', 'e', 'f'].map((k) => team(`companion:${k}`, 'companion', [`companion:${k}`])),
    team('project:/p1', 'project', ['task:1', 'task:2']),
  ];
  for (const width of [16, 18]) {
    const L = open(four(true), width);
    const rows = [...new Set(L.zones.filter((z) => z.kind === 'room').map((z) => z.y))].sort((p, q) => p - q);
    assert.equal(rows.length, 2, `width ${width}: two rows of buddies`);
    const chair = L.desks.get('session:d1').seat;
    assert.equal(rows[1], chair.y + 1, `width ${width}: the next row starts right under the chair`);
    for (const [id, d] of L.desks) assert.ok(findPath(L.grid, L.entrance.x, L.entrance.y, d.seat.x, d.seat.y), `width ${width}: reach ${id}`);
    // Without such a desk the two rows keep a free row between them, as before.
    const P = open(four(false), width);
    const prow = [...new Set(P.zones.filter((z) => z.kind === 'room').map((z) => z.y))].sort((p, q) => p - q);
    const first = P.zones.filter((z) => z.kind === 'room' && z.y === prow[0]);
    assert.equal(prow[1], Math.max(...first.map((z) => z.y + z.h)) + 1, `width ${width}: one free row between two rows of buddies`);
  }
});

test('open plan, at every width: the desks keep a tile of floor from the side walls', () => {
  const model = buildModel(demoSnapshot(0, NOW), { now: NOW });
  const many = [
    ...['a', 'b', 'c', 'd'].map((k) => team(`companion:${k}`, 'companion', [`companion:${k}`])),
    ...[1, 2, 3, 4, 5, 6, 7].map((i) => team(`project:/p${i}`, 'project', [`task:${i}a`, `task:${i}b`])),
  ];
  for (const teams of [model.teams, sampleTeams(), many]) {
    for (let width = 16; width <= 84; width += 2) {
      const L = buildLayout(teams, width, new Map(), { entities: model.entities, style: 'open' });
      for (const f of L.furniture.filter((x) => x.type === 'sharedDesk' || x.type === 'buddyBench')) {
        assert.ok(f.x >= 2, `width ${width}: ${f.type} at x ${f.x}, a tile from the left wall`);
        assert.ok(f.x + f.w <= L.w - 2, `width ${width}: ${f.type} ends at ${f.x + f.w}, a tile from the right wall (${L.w - 1})`);
      }
      for (const z of L.zones.filter((x) => x.kind === 'team')) assert.ok(z.x >= 2 && z.x + z.w <= L.w - 1, `width ${width}: area ${z.teamId} inside`);
    }
  }
  // A window about 20 tiles wide still has two projects side by side.
  const L = buildLayout(many, 20, new Map(), { style: 'open' });
  const firstRow = L.zones.filter((z) => z.kind === 'team' && z.y === Math.min(...L.zones.filter((q) => q.kind === 'team').map((q) => q.y)));
  assert.equal(firstRow.length, 2);
});

test('open plan: no wall behind the lounges; each lies on a rug of its own kind with everything on it, a planter between two', () => {
  for (const width of [18, 40, 64, 96]) {
    const L = open(sampleTeams(), width);
    const lounges = L.zones.filter((z) => z.kind === 'lounge').sort((p, q) => p.x - q.x);
    assert.ok(lounges.length >= 1);
    assert.ok(!L.walls.some((w) => w.lounge), `width ${width}: no lounge wall`);
    const rugs = L.furniture.filter((f) => f.type === 'loungeRug');
    assert.equal(rugs.length, lounges.length, 'one rug a lounge');
    assert.equal(new Set(rugs.map((r) => r.lounge)).size, rugs.length, 'each lounge a different rug');
    for (const z of lounges) {
      const rug = rugs.find((r) => r.lounge === z.theme);
      const pieces = L.furniture.filter((f) => f.lounge === z.theme && f.type !== 'loungeRug');
      assert.ok(pieces.length > 3, `${z.theme}: furnished`);
      // The pieces at the back too.
      for (const f of pieces) assert.ok(f.x >= rug.x && f.x + f.w <= rug.x + rug.w && f.y >= rug.y && f.y + f.h <= rug.y + rug.h, `width ${width}, ${z.theme}: ${f.type} at ${f.x},${f.y} stands on the rug`);
      for (const s of L.restSpots.filter((r) => r.id.startsWith(`rest:${z.theme}:`))) assert.ok(s.x >= rug.x && s.x < rug.x + rug.w && s.y >= rug.y && s.y < rug.y + rug.h, `${s.id} on the rug`);
    }
    const planters = L.furniture.filter((f) => f.type === 'planterDivider');
    assert.equal(planters.length, lounges.length - 1, 'a planter between two lounges side by side');
    planters.forEach((p, i) => {
      const left = lounges[i];
      const right = lounges[i + 1];
      assert.ok(p.x >= left.x + left.w && p.x + p.w <= right.x, 'in the gap between them');
      assert.ok(p.y > left.y && p.y + p.h < left.y + left.h, 'the rows above and below it stay free to walk through');
    });
  }
});

test('open plan: project areas line up (same width, fixed columns) and their desks start under the name', () => {
  for (const width of [40, 64, 96]) {
    const L = open(sampleTeams(), width);
    const areas = L.zones.filter((z) => z.tier === 'teams' && !z.band);
    const w = areas[0].w;
    assert.ok(areas.every((z) => z.w === w), `width ${width}: all project areas as wide`);
    const x0 = Math.min(...areas.map((z) => z.x));
    assert.ok(areas.every((z) => (z.x - x0) % (w + 1) === 0), `width ${width}: on fixed columns`);
    for (const z of areas) {
      const xs = [...L.desks.values()].filter((d) => d.teamId === z.teamId).map((d) => d.desk.x);
      assert.equal(Math.min(...xs), z.x, `${z.teamId}: first desk flush left`);
    }
    assert.ok(!L.furniture.some((f) => f.type === 'pottedTree' && f.corner), 'no corner trees without carpets');
    assert.ok(!L.furniture.some((f) => f.type === 'carpet'), 'no carpets under the project areas');
  }
});

test('open plan: each row of a project is one shared desk for three, places side by side, a chair at every place', () => {
  for (const width of [18, 40, 64, 96]) {
    const L = open(sampleTeams(), width);
    const areas = L.zones.filter((z) => z.tier === 'teams');
    for (const z of areas) {
      const shared = L.furniture.filter((f) => f.type === 'sharedDesk' && f.teamId === z.teamId);
      assert.ok(shared.length >= 1, `width ${width}, ${z.teamId}: a shared desk`);
      for (const d of shared) {
        assert.equal(d.x, z.x, 'flush left under the name');
        assert.ok(d.seats >= 1 && d.seats <= 3, 'three places at most');
        assert.equal(d.w, d.seats * 2, 'two tiles a place, side by side');
        // At 18 tiles the five areas sit two to a row only packed tight (one free tile each).
        assert.equal(z.w, d.w + (width === 18 ? AREA_FREE_TIGHT : AREA_FREE), `width ${width}: the area, the desk and its free tiles after it`);
        for (let p = 0; p < d.seats; p++) {
          assert.ok(L.furniture.some((f) => f.type === 'chair' && f.x === d.x + p * 2 && f.y === d.y + 1), `${z.teamId}: a chair at place ${p}, taken or not`);
        }
      }
      for (const [id, dd] of L.desks) {
        if (dd.teamId !== z.teamId) continue;
        const on = shared.find((d) => d.y === dd.desk.y && (dd.desk.x - d.x) % 2 === 0 && dd.desk.x >= d.x && dd.desk.x + 2 <= d.x + d.w);
        assert.ok(on, `${id}: at a place on a shared desk`);
        assert.equal(on.mask[(dd.desk.x - on.x) / 2], '1', `${id}: its place has a monitor`);
        // One helper's stool, between this chair and the next, facing this person.
        assert.deepEqual(dd.stools, [{ x: dd.desk.x + 1, y: dd.seat.y, facing: 'left', half: true }], `${id}: one stool beside the chair`);
        assert.ok(L.furniture.some((f) => f.type === 'sharedPlace' && f.owner === id), `${id}: its screen and light`);
      }
      assert.ok(!L.furniture.some((f) => f.type === 'desk' && f.teamId === z.teamId), 'no single desks in the project areas');
      if (width >= 40) assert.ok(shared.every((d) => d.seats === 3), `width ${width}, ${z.teamId}: three a row`);
    }
  }
  // Five tasks: a full row of three, then two and a free place with an empty chair.
  const L = open(sampleTeams(), 64);
  const p1 = L.furniture.filter((f) => f.type === 'sharedDesk' && f.teamId === 'project:/p1').sort((a, b) => a.y - b.y);
  assert.deepEqual(p1.map((d) => d.mask), ['111', '110']);
});

test('open plan: the areas stand in columns, one tile between two in a column, each name right above its desks, every desk row on the same lines', () => {
  let stacked = 0;
  for (const width of [18, 26, 30, 40, 64]) {
    const L = open(sampleTeams(), width);
    const areas = L.zones.filter((z) => z.tier === 'teams');
    for (const z of areas) {
      const ys = [...L.desks.values()].filter((d) => d.teamId === z.teamId).map((d) => d.desk.y);
      // A free row under the name chip (the markers over the first heads), the name-tag lane, the desks.
      assert.equal(Math.min(...ys), z.y + 2, `width ${width}, ${z.teamId}: first desks two rows under the top`);
    }
    for (const x of new Set(areas.map((z) => z.x))) {
      const column = areas.filter((z) => z.x === x).sort((p, q) => p.y - q.y);
      for (let i = 1; i < column.length; i++) {
        assert.equal(column[i].y - (column[i - 1].y + column[i - 1].h), 1, `width ${width}: one row between two areas in a column, for the name`);
        stacked++;
      }
    }
    // Every desk of every area, and of the conversations' row, on one of the grid's lines (the desks of
    // conversations a buddy started stand in front of that buddy, on the buddies' own lines).
    const top = Math.min(...areas.map((z) => z.y));
    const ours = new Set(areas.map((z) => z.teamId));
    for (const d of L.furniture.filter((f) => f.type === 'sharedDesk' && ours.has(f.teamId))) assert.equal((d.y - top - 2) % UNIT_H, 0, `width ${width}: a desk off the lines at row ${d.y}`);
  }
  assert.ok(stacked > 0, 'some width puts one area under another');
});

test('open plan: a wider window never makes the grid taller; it takes the fewest columns that keep it as short as it can be', () => {
  const span = (width) => {
    const areas = open(sampleTeams(), width).zones.filter((z) => z.tier === 'teams' && !z.band);
    return Math.max(...areas.map((z) => z.y + z.h)) - Math.min(...areas.map((z) => z.y));
  };
  for (let width = OPEN_MIN_W + 2; width <= 96; width += 2) assert.ok(span(width) <= span(width - 2), `width ${width}: no taller than at ${width - 2}`);
  // The five areas of three tasks each: five across when they fit; four fit, then three and two, not four and one.
  assert.equal(gridColumns([1, 1, 1, 1, 1], 5), 5);
  assert.equal(gridColumns([1, 1, 1, 1, 1], 4), 3);
  assert.equal(gridColumns([1, 1, 1, 1, 1, 1, 1], 4), 4);
  // A two-row area: a one-row one goes under the other one-row one rather than beside it alone.
  assert.equal(gridColumns([1, 2, 1], 3), 2);
  assert.deepEqual(gridPlaces([1, 2, 1], 2).places, [{ col: 0, unit: 0 }, { col: 1, unit: 0 }, { col: 0, unit: 1 }]);
});

const withAreas = (n) => [
  ...['a', 'b', 'c', 'd'].map((k) => team(`companion:${k}`, 'companion', [`companion:${k}`])),
  ...Array.from({ length: n }, (_, i) => team(`project:/p${i}`, 'project', [`task:${i}a`, `task:${i}b`, `task:${i}c`])),
];
/** The rows of project areas, top to bottom, each left to right. */
function areaRows(L) {
  const areas = L.zones.filter((z) => z.tier === 'teams');
  return [...new Set(areas.map((z) => z.y))].sort((p, q) => p - q).map((y) => areas.filter((z) => z.y === y).sort((p, q) => p.x - q.x));
}
/** Tiles of floor between two desks side by side in the project grid (3 roomy, 2 tight). */
const deskGap = (L) => {
  const z = L.zones.find((q) => q.tier === 'teams');
  return z.w - 3 * SHARED_PLACE_W + 1;
};

test('open plan, narrowing the window: the project areas first close up, then wrap', () => {
  // Three areas: three across with three tiles between their desks, then two (the narrowest), then
  // two across with three tiles again, then two again, the narrowest two-across plan.
  const steps = [[30, 3, 3], [28, 3, 2], [26, 3, 2], [24, 2, 3], [20, 2, 3], [18, 2, 2]];
  for (const [width, across, gap] of steps) {
    const L = open(withAreas(3), width);
    assert.equal(areaRows(L)[0].length, across, `width ${width}: ${across} across`);
    assert.equal(deskGap(L), gap, `width ${width}: ${gap} tiles between desks`);
  }
  for (let n = 2; n <= 8; n++) {
    let prev = null;
    for (let width = 96; width >= OPEN_MIN_W; width -= 2) {
      const L = open(withAreas(n), width);
      const rows = areaRows(L);
      const w = rows[0][0].w;
      const cur = { width, rows: rows.length, gap: deskGap(L) };
      assert.ok(rows.flat().every((z) => z.w === w), `${n} areas, width ${width}: all as wide`);
      assert.ok(cur.gap === 2 || cur.gap === 3, `${n} areas, width ${width}: ${cur.gap} tiles between desks`);
      // Desks side by side keep exactly that much floor between them.
      for (const row of rows) for (let i = 1; i < row.length; i++) assert.equal(row[i].x - (row[i - 1].x + 3 * SHARED_PLACE_W), cur.gap, `${n} areas, width ${width}: even columns`);
      if (prev) {
        assert.ok(cur.rows >= prev.rows, `${n} areas: narrowing ${prev.width}->${width} never unwraps`);
        // A narrower window wraps an area onto another row only once the room between is the narrowest.
        if (cur.rows > prev.rows) assert.equal(prev.gap, 2, `${n} areas: closed up before wrapping at ${width}`);
      }
      // Closed up only when that saves a row: with all the room, it would take more rows.
      if (cur.gap === 2) assert.ok(rows.length < Math.ceil(n / Math.max(1, Math.floor((width - 2) / (3 * SHARED_PLACE_W + AREA_FREE + 1)))), `${n} areas, width ${width}: closed up only to save a row`);
      prev = cur;
    }
  }
});

test('open plan: never fewer than two project areas side by side; a narrower pane keeps the plan and scrolls sideways', () => {
  for (const n of [2, 3, 5, 8]) {
    for (const width of [8, 12, 14, 16, 17, 18]) {
      const L = open(withAreas(n), width);
      assert.equal(L.w, OPEN_MIN_W, `${n} areas, width ${width}: the plan stays ${OPEN_MIN_W} tiles (the page scrolls)`);
      const rows = areaRows(L);
      assert.equal(rows[0].length, 2, `${n} areas, width ${width}: two side by side`);
      assert.equal(deskGap(L), 2, `${n} areas, width ${width}: at the narrowest room between`);
      // A tile of floor from both side walls: the first desk's left, the last area's free tile.
      for (const f of L.furniture.filter((x) => x.type === 'sharedDesk')) {
        assert.ok(f.x >= 2 && f.x + f.w <= L.w - 2, `${n} areas, width ${width}: a desk at ${f.x}–${f.x + f.w} clear of the walls`);
      }
      for (const [id, d] of L.desks) assert.ok(findPath(L.grid, L.entrance.x, L.entrance.y, d.seat.x, d.seat.y), `${n} areas, width ${width}: reach ${id}`);
    }
  }
  // One area and fewer than four buddies need no second column: the narrowest plan stays 16 tiles,
  // as in the rooms style; four buddies want two desks side by side and get 18.
  const few = (buddies, areas) => withAreas(areas).filter((t) => t.kind !== 'companion' || buddies-- > 0);
  assert.equal(open(few(3, 1), 10).w, 16);
  assert.equal(open(few(4, 0), 10).w, OPEN_MIN_W);
  assert.equal(open(few(4, 1), 10).w, OPEN_MIN_W);
  assert.equal(buildLayout(withAreas(5), 10, new Map()).w, 16, 'rooms style: unchanged');
});

test("open plan: four buddies or more keep two desks side by side; the desks close up before a buddy wraps, then wrap; a narrower pane scrolls", () => {
  const buddies = (n) => [
    ...Array.from({ length: n }, (_, i) => team(`companion:${'abcdefghij'[i]}`, 'companion', [`companion:${'abcdefghij'[i]}`])),
    team('project:/p1', 'project', ['task:1', 'task:2']),
    team('project:/p2', 'project', ['task:3']),
  ];
  /** Rows of buddies' desks, top to bottom, each left to right. */
  const deskRows = (L) => {
    const benches = L.furniture.filter((f) => f.type === 'buddyBench');
    return [...new Set(benches.map((f) => f.y))].sort((p, q) => p - q).map((y) => benches.filter((f) => f.y === y).sort((p, q) => p.x - q.x));
  };
  const shape = (L) => deskRows(L).map((row) => row.map((f) => `${f.places[0].s ? '' : '<'}${f.places.length}${f.w - f.places.at(-1).e ? '' : '>'}`).join('|')).join(' / ');
  // Four buddies, the owner's office: two desks of two side by side at every width, closed up only
  // where they would not fit with their ends; never one above the other.
  assert.equal(shape(open(buddies(4), 18)), '2>|<2');
  for (const width of [20, 24, 40]) assert.equal(shape(open(buddies(4), width)), '2|2', `width ${width}`);
  for (const width of [10, 14, 16]) assert.equal(shape(open(buddies(4), width)), '2>|<2', `width ${width}: the plan stays ${OPEN_MIN_W} tiles`);
  // At 18 tiles the two desks of two stand right over the two columns of project desks.
  const L = open(buddies(4), 18);
  const [left, right] = deskRows(L)[0];
  const desksBelow = L.furniture.filter((f) => f.type === 'sharedDesk').map((f) => [f.x, f.x + f.w]);
  assert.deepEqual([[left.x, left.x + left.w], [right.x, right.x + right.w]], [...new Map(desksBelow.map((d) => [d[0], d])).values()].sort((p, q) => p[0] - q[0]));
  // Five to nine: every row but the last has two desks, and narrowing never unwraps.
  for (let n = 4; n <= 9; n++) {
    let prev = null;
    for (let width = 40; width >= OPEN_MIN_W; width -= 2) {
      const M = open(buddies(n), width);
      const rows = deskRows(M);
      rows.slice(0, -1).forEach((row) => assert.ok(row.length >= 2, `${n} buddies, width ${width}: ${shape(M)}`));
      if (prev) assert.ok(rows.length >= prev.rows, `${n} buddies: narrowing to ${width} never unwraps`);
      // A row that would fit with its ends keeps them.
      for (const row of rows) {
        const closed = row.some((f) => !f.places[0].s || f.w === f.places.at(-1).e);
        const withEnds = row.reduce((w, f) => w + 3 * f.places.length + 1, 0) + 2 * (row.length - 1);
        if (closed) assert.ok(withEnds > M.w - 4, `${n} buddies, width ${width}: closed up only when the ends do not fit (${shape(M)})`);
      }
      for (const [id, d] of M.desks) assert.ok(findPath(M.grid, M.entrance.x, M.entrance.y, d.seat.x, d.seat.y), `${n} buddies, width ${width}: reach ${id}`);
      prev = { rows: rows.length };
    }
  }
  // Fewer than four: one desk, as before.
  for (const n of [1, 2, 3]) assert.equal(shape(open(buddies(n), 18)), String(n));
});

test("open plan, packed tight: nothing stands at a desk's end, the last place keeps its helper's stool", () => {
  for (const n of [2, 3, 5, 8]) {
    const L = open(withAreas(n), OPEN_MIN_W);
    for (const z of L.zones.filter((q) => q.tier === 'teams')) {
      const deskEnd = L.furniture.filter((f) => f.amenity && f.teamId === z.teamId && L.furniture.some((d) => d.type === 'sharedDesk' && d.teamId === z.teamId && d.y === f.y));
      assert.deepEqual(deskEnd, [], `${n} areas, ${z.teamId}: nothing beside a desk`);
    }
    for (const [id, d] of L.desks) if (d.cellW) assert.equal(d.stools.length, 1, `${n} areas, ${id}: one stool`);
  }
});

test("open plan: at most one small thing by a project's desks, a plant or a water cooler, never a machine; the same every time", () => {
  const a = open(sampleTeams(), 64);
  const b = open(sampleTeams(), 64);
  const things = (L) => L.furniture.filter((f) => f.amenity).map((f) => ({ type: f.type, x: f.x, y: f.y, teamId: f.teamId }));
  assert.deepEqual(things(a), things(b), 'seeded: stays where it is');
  assert.ok(things(a).length >= 1, 'there is something');
  assert.ok(!a.furniture.some((f) => f.pantry), 'no pantry strip at the bottom');
  const areas = new Map(a.zones.filter((z) => z.tier === 'teams').map((z) => [z.teamId, z]));
  const per = new Map();
  for (const f of a.furniture.filter((x) => x.amenity)) {
    per.set(f.teamId, (per.get(f.teamId) || 0) + 1);
    const z = areas.get(f.teamId);
    assert.ok(z && !z.band, `${f.type} belongs to a project area`);
    assert.ok(['plant', 'plantTall', 'waterCooler'].includes(f.type), `${f.type}: no machines among the desks`);
    assert.equal(f.x, z.x + z.w - 1, `${f.type}: at the end of a desk, on the area's last tile`);
    assert.ok(a.furniture.some((d) => d.type === 'sharedDesk' && d.teamId === f.teamId && d.y === f.y), `${f.type}: beside one of its desks`);
    if (f.type === 'waterCooler') {
      const spots = a.restSpots.filter((s) => s.id.startsWith(`rest:amenity:${f.teamId}:`) && s.y === f.y + 1 && s.x === f.x);
      assert.equal(spots.length, 1, 'somewhere to stand');
      assert.equal(a.grid.get(spots[0].x, spots[0].y), TILE_GOAL_ONLY);
      assert.ok(![...a.desks.values()].some((d) => d.stools.some((t) => t.x === spots[0].x && t.y === spots[0].y)), "not where a specialist's stool goes");
    }
  }
  for (const [id, n] of per) assert.equal(n, 1, `${id}: one at most`);
  // At every width: no machine anywhere among the project desks.
  for (const width of [18, 26, 34, 40, 64, 96]) {
    const L = open(sampleTeams(), width);
    assert.ok(!L.furniture.some((f) => f.amenity && MACHINES.has(f.type)), `width ${width}`);
  }
});

test('open plan on the demo office, every width: builds, and people can reach their desks', () => {
  const model = buildModel(demoSnapshot(0, NOW), { now: NOW });
  // 18, 26, 28, 34, 36: the project areas packed tight; people still get to their desks and stools.
  for (const width of [16, 18, 26, 28, 30, 34, 36, 60, 84]) {
    const L = buildLayout(model.teams, width, new Map(), { entities: model.entities, style: 'open' });
    for (const [id, d] of L.desks) {
      assert.ok(findPath(L.grid, L.entrance.x, L.entrance.y, d.seat.x, d.seat.y), `width ${width}: ${id}`);
      for (const s of d.stools) assert.ok(findPath(L.grid, L.entrance.x, L.entrance.y, s.x, s.y), `width ${width}: ${id}'s stool`);
    }
  }
});

test('the open-plan switch (in the More menu) has its tip, in both languages, saying how it is set and what a click does', () => {
  assert.ok(MORE_ITEMS.includes('styleToggle'));
  for (const lang of LANGS) {
    const t = makeT(lang);
    const on = chipTip('styleToggle', { open: true }, t);
    const off = chipTip('styleToggle', { open: false }, t);
    for (const tip of [on, off]) for (const part of ['title', 'body', 'now', 'click']) assert.ok(tip[part] && !tip[part].startsWith('tip_'), `${lang} ${part}`);
    assert.notEqual(on.now, off.now);
    assert.notEqual(on.click, off.click);
    // In the menu it is on or off, and its title says what it does.
    const item = menuItem('styleToggle', { open: true }, t);
    assert.deepEqual([item.role, item.checked, item.state], ['menuitemcheckbox', true, t('menu_on')]);
    assert.equal(menuItem('styleToggle', { open: false }, t).state, t('menu_off'));
    assert.ok(item.title.includes(on.body) && item.title.includes(on.click));
    // The one-time note says where the switch is now.
    for (const k of ['news_openPlan_open', 'news_openPlan_rooms']) assert.ok(t(k).includes(t('more')) && t(k).includes(t('openPlan')), `${lang} ${k}`);
  }
});

test('the open plan is the default; a style picked with the switch is remembered with the other switches', async () => {
  // The plugin keeps its switches in one /kv object, which the logic page also writes to.
  let store = { xmas: true, demo: false, hideQuiet: false, order: ['lounge'], origins: { v: 1 } };
  const fetchFn = async (url, init = {}) => {
    if (init.method === 'PUT') { store = JSON.parse(init.body); return { ok: true, status: 204, json: async () => ({}) }; }
    return { ok: true, status: 200, json: async () => JSON.parse(JSON.stringify(store)) };
  };
  assert.equal(officeStyle((await readKv(fetchFn)).style), 'open', 'nothing saved yet: the open plan');
  await updateKv({ xmas: true, demo: false, hideQuiet: false, order: ['lounge'], style: officeStyle('rooms') }, { fetchFn });
  assert.equal(officeStyle((await readKv(fetchFn)).style), 'rooms', 'rooms picked: read back after the page opens again');
  assert.deepEqual(store.origins, { v: 1 }, "the logic page's results are kept");
  await updateKv({ origins: { v: 2 } }, { fetchFn });
  assert.equal(store.style, 'rooms', 'and the logic page saving its results keeps the style');
  for (const odd of [undefined, null, '', 'OPEN', 'rooms ', 1, true, {}, ['rooms']]) assert.equal(officeStyle(odd), 'open', String(odd));
  assert.equal(officeStyle('rooms'), 'rooms');
  assert.equal(officeStyle('open'), 'open');
});

test('the office style is saved only once the owner picks one with the switch, so a new default reaches everyone else', () => {
  const defaults = { xmas: true, demo: false, hideQuiet: false, order: [], lang: null, style: 'open', styleChosen: false };
  // Nothing saved yet: the open plan, and saving the other switches leaves the style out.
  const fresh = prefsFromStore({}, defaults);
  assert.equal(fresh.style, 'open');
  assert.equal(fresh.styleChosen, false);
  const other = prefsToStore({ ...fresh, xmas: false, lang: 'en' });
  assert.equal(other.xmas, false);
  assert.equal(other.lang, 'en');
  assert.ok(!('style' in other), 'never picked: not saved');
  // Picked the rooms: saved, read back as picked, and kept when another switch is saved later.
  const saved = prefsToStore({ ...fresh, style: 'rooms', styleChosen: true });
  assert.equal(saved.style, 'rooms');
  const back = prefsFromStore(JSON.parse(JSON.stringify(saved)), defaults);
  assert.equal(back.style, 'rooms');
  assert.equal(back.styleChosen, true);
  assert.equal(prefsToStore({ ...back, hideQuiet: true }).style, 'rooms');
  // Picked the open plan: remembered as a choice too.
  const open2 = prefsFromStore(prefsToStore({ ...fresh, styleChosen: true }), defaults);
  assert.equal(open2.style, 'open');
  assert.equal(open2.styleChosen, true);
  // Odd values: the default, not a choice; the other switches are still read.
  for (const odd of [undefined, null, '', 'OPEN', 'rooms ', 1, true, {}, ['rooms']]) {
    const p = prefsFromStore({ style: odd, xmas: false }, defaults);
    assert.equal(p.style, 'open', String(odd));
    assert.equal(p.styleChosen, false, String(odd));
    assert.equal(p.xmas, false);
  }
  for (const junk of [null, undefined, 'x', 7]) assert.deepEqual(prefsFromStore(junk, defaults), { ...defaults, order: [], seen: [], arranged: false, keepStandalone: null, standaloneAt: null, summaries: null, summaryRules: { text: '', since: 0 }, summaryExcept: [] });
});

test('the new style is announced once, in Cindy only: the note counts as seen once shown, and is kept with the switches', () => {
  const defaults = { xmas: true, demo: false, hideQuiet: false, order: [], lang: null, style: 'open', styleChosen: false, seen: [] };
  const fresh = prefsFromStore({}, defaults);
  assert.deepEqual(fresh.seen, []);
  assert.equal(newsToShow(fresh, 'plugin'), 'openPlan', 'first time in Cindy: shown');
  assert.equal(newsToShow(fresh, 'app'), 'openPlan', 'in the title-bar view too');
  assert.equal(newsToShow(fresh, 'standalone'), null, 'not in the standalone preview');
  // Someone who picked the rooms before also gets it once (the note then says how to try the open plan).
  assert.equal(newsToShow(prefsFromStore({ style: 'rooms' }, defaults), 'plugin'), 'openPlan');
  const saved = prefsToStore({ ...fresh, seen: ['openPlan'] });
  assert.deepEqual(saved.seen, ['openPlan']);
  assert.ok(!('seen' in prefsToStore(fresh)), 'nothing shown yet: nothing saved');
  const back = prefsFromStore(JSON.parse(JSON.stringify(saved)), defaults);
  assert.equal(newsToShow(back, 'plugin'), null, 'shown once: never again');
  assert.equal(newsToShow(back, 'app'), null, 'whichever of the two showed it');
  assert.deepEqual(prefsToStore({ ...back, xmas: false }).seen, ['openPlan'], 'kept when another switch is saved');
  // Only known ids are kept, once each; anything else reads as nothing seen.
  assert.deepEqual(prefsFromStore({ seen: ['openPlan', 'openPlan', 'x', 3, null, '/Users/a'] }, defaults).seen, ['openPlan']);
  for (const odd of [undefined, null, 'openPlan', 1, {}, [{}]]) assert.deepEqual(prefsFromStore({ seen: odd }, defaults).seen, [], String(odd));
  for (const lang of ['zh-CN', 'en']) for (const k of ['news_openPlan_title', 'news_openPlan_open', 'news_openPlan_rooms', 'news_ok']) assert.ok(hasString(lang, k), `${lang} ${k}`);
});

test('open plan: the taller north wall is glass from one side wall to the other, in even bays; the rooms style keeps its thin wall and no windows', () => {
  const counts = [];
  for (let width = 16; width <= 96; width += 2) {
    const L = open(sampleTeams(), width);
    const north = L.walls.find((w) => w.outer && w.face && w.y === 0);
    assert.equal(north.h, NORTH_WALL_OPEN, `width ${width}: the north wall is taller`);
    assert.equal(L.northWall, NORTH_WALL_OPEN);
    const bays = L.windows.slice().sort((a, b) => a.x - b.x);
    assert.ok(bays.length >= 1, `width ${width}: windows`);
    assert.equal(bays[0].x, 1, `width ${width}: from the west wall`);
    assert.ok(Math.abs(bays[bays.length - 1].x + bays[bays.length - 1].w - (L.w - 1)) < 1e-9, `width ${width}: to the east wall`);
    for (let i = 1; i < bays.length; i++) assert.ok(Math.abs(bays[i].x - (bays[i - 1].x + bays[i - 1].w)) < 1e-9, `width ${width}: bay after bay, no wall between`);
    for (const b of bays) {
      assert.ok(Math.abs(b.w - bays[0].w) < 1e-9, `width ${width}: all bays as wide`);
      assert.ok(b.w >= 6 && b.w <= 10, `width ${width}: a bay ${b.w.toFixed(2)} tiles wide`);
    }
    counts.push(bays.length);
    // Nothing of the office stands in the wall.
    for (let x = 0; x < L.w; x++) for (let y = 0; y < NORTH_WALL_OPEN; y++) assert.notEqual(L.grid.get(x, y), 0, `${x},${y} is wall`);
  }
  // A wider window: the bays get wider, and now and then there is one more.
  for (let i = 1; i < counts.length; i++) assert.ok([0, 1].includes(counts[i] - counts[i - 1]), `${counts}`);
  const rooms = buildLayout(sampleTeams(), 60, new Map());
  assert.equal(rooms.windows.length, 0);
  assert.equal(rooms.walls.find((w) => w.outer && w.face && w.y === 0).h, OUTER_WALL);
});

test('the view through the windows follows the clock: sunrise in the east, the sun high at noon, sunset in the west, the towers lit at night', () => {
  const at = (iso) => skyAt(new Date(iso));
  const dawn = at('2026-12-08T06:45:00');
  assert.equal(dawn.phase, 'dawn');
  assert.ok(dawn.sun && dawn.sun.alt < 0.2 && dawn.sun.x < 0.1, 'low in the east');
  const noon = at('2026-12-08T12:00:00');
  assert.equal(noon.phase, 'day');
  assert.ok(noon.sun.alt > 0.95 && Math.abs(noon.sun.x - 0.5) < 0.1, 'high in the middle');
  assert.equal(noon.moon, null);
  assert.equal(noon.lit, 0, 'no office lights at noon');
  const sunset = at('2026-12-08T16:55:00');
  assert.equal(sunset.phase, 'dusk');
  assert.ok(sunset.sun && sunset.sun.alt < 0.1 && sunset.sun.x > 0.9, 'low in the west');
  assert.ok(sunset.lit > 0.2, 'lights coming on');
  const night = at('2026-12-08T22:00:00');
  assert.equal(night.phase, 'night');
  assert.equal(night.sun, null);
  assert.ok(night.moon && night.stars === 1 && night.lit > 0.5, 'the moon, the stars, the towers lit');
  assert.notEqual(noon.top, night.top);
  assert.notEqual(sunset.bottom, noon.bottom);
  // Longer days in summer: still daylight at half past six on a July evening.
  assert.equal(at('2026-07-08T18:30:00').phase, 'dusk');
  assert.equal(at('2026-07-08T17:00:00').phase, 'day');
});

test('the towers up close stay blue or teal glass all day, late afternoon too, and the sun warms their edges late in the day', () => {
  // The late-afternoon light mixed into the glass would turn it grey, blue and orange together.
  const hsl = (hex) => {
    const n = parseInt(hex.slice(1), 16);
    const [r, g, b] = [(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
    const mx = Math.max(r, g, b);
    const d = mx - Math.min(r, g, b);
    const l = (mx + mx - d) / 2;
    const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
    const h = d === 0 ? 0 : mx === r ? 60 * (((g - b) / d + 6) % 6) : mx === g ? 60 * ((b - r) / d + 2) : 60 * ((r - g) / d + 4);
    return { h, s };
  };
  for (const iso of ['2026-12-08T09:00:00', '2026-12-08T12:00:00', '2026-12-08T15:00:00', '2026-12-08T15:50:00', '2026-07-08T17:30:00']) {
    const sky = skyAt(new Date(iso));
    for (let i = 0; i < GLASS_TINTS.length; i++) {
      const { h, s } = hsl(glassOf(sky, i));
      assert.ok(s >= 0.3, `${iso}, tint ${i}: saturation ${s.toFixed(2)}, not grey`);
      assert.ok(h >= 190 && h <= 225, `${iso}, tint ${i}: hue ${Math.round(h)}, blue or teal`);
    }
  }
  assert.ok(skyAt(new Date('2026-12-08T15:50:00')).warm > 0.4, 'late afternoon: warm light on the sun side');
  assert.ok(skyAt(new Date('2026-12-08T12:00:00')).warm < 0.2, 'noon: hardly');
  assert.equal(skyAt(new Date('2026-12-08T22:00:00')).warm, 0, 'night: none');
});

test("open plan: buddies sit at desks of up to three, a tile longer than their places at each end, every buddy's place on one", () => {
  const many = () => [
    ...['a', 'b', 'c', 'd', 'e'].map((k) => team(`companion:${k}`, 'companion', [`companion:${k}`])),
    team('companion:f', 'companion', ['companion:f', 'session:f1', 'session:f2']),
    team('project:/p1', 'project', ['task:1', 'task:2']),
  ];
  for (const teams of [sampleTeams(), many()]) {
    for (const width of [18, 30, 44, 64]) {
      const L = open(teams, width);
      const rooms = L.zones.filter((z) => z.kind === 'room');
      const benches = L.furniture.filter((f) => f.type === 'buddyBench');
      for (const z of rooms) {
        assert.equal(z.w, 2, `${z.teamId}: just their place`);
        const own = [...L.desks.values()].find((d) => d.teamId === z.teamId && d.facing === 'down');
        const bench = benches.find((f) => f.y === own.desk.y && own.desk.x >= f.x && own.desk.x + own.desk.w <= f.x + f.w);
        assert.ok(bench, `width ${width}, ${z.teamId}: on a desk`);
        assert.ok(L.furniture.some((f) => f.type === 'buddyPlace' && f.x === own.desk.x && f.y === bench.y), `${z.teamId}: its place`);
      }
      for (const y of new Set(benches.map((f) => f.y))) {
        const row = benches.filter((f) => f.y === y).sort((a, b) => a.x - b.x);
        row.forEach((f, i) => {
          const n = f.places.length;
          assert.ok(n >= 1 && n <= 3, 'three at most');
          // An end for a plant on each side, except one facing a desk closed up to it.
          const endL = f.places[0].s;
          const endR = f.w - f.places[n - 1].e;
          assert.equal(f.w, 3 * n - 1 + endL + endR, 'two tiles a buddy, one between two, and the ends (three, both ends: ten tiles)');
          assert.ok((endL === 1 || (endL === 0 && i > 0)) && (endR === 1 || (endR === 0 && i < row.length - 1)), `width ${width}: an end on each side, but where closed up`);
          assert.equal(L.grid.get(f.x - 1, f.y), 0, 'free to walk round its left end');
          assert.equal(L.grid.get(f.x + f.w, f.y), 0, 'and its right end');
        });
        // Desks in a row are evenly filled (4 → 2 + 2, 5 → 3 + 2), two tiles apart.
        const sizes = row.map((f) => f.places.length);
        assert.ok(Math.max(...sizes) - Math.min(...sizes) <= 1, `width ${width}: ${sizes}`);
        for (let i = 1; i < row.length; i++) {
          assert.equal(row[i].x - (row[i - 1].x + row[i - 1].w), 2);
          assert.equal(row[i].places[0].s, row[i - 1].w - row[i - 1].places.at(-1).e, `width ${width}: two desks closed up together, or neither`);
        }
      }
    }
  }
  // A conversation a buddy started sits at a developer's desk in front of them, in their column.
  const L = open(sampleTeams(), 44);
  const started = L.desks.get('session:d1');
  const buddy = [...L.desks.values()].find((d) => d.teamId === 'companion:a' && d.facing === 'down');
  assert.equal(started.desk.x, buddy.desk.x);
  assert.ok(L.furniture.some((f) => f.type === 'sharedPlace' && f.owner === 'session:d1'));
  assert.ok(L.furniture.some((f) => f.type === 'sharedDesk' && f.x === started.desk.x && f.y === started.desk.y));
});
