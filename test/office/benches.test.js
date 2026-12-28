// The desks in front of the buddies' desks in the open plan (office/benches.js): who sits where, and what shows whose they are: tags,
// outlines, fading, arrange mode (office/render.js, only.js, arrange.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildLayout } from '../../src/office/layout.js';
import { deskFronts, openBuddy } from '../../src/office/benches.js';
import { SHARED_PLACE_W, DESK_CELL_H } from '../../src/office/grid.js';
import { findPath, within } from '../../src/office/path.js';
import { dropTarget, blockKey } from '../../src/office/arrange.js';
import { fadedPlaces } from '../../src/office/only.js';
import { buildModel } from '../../src/office/model.js';
import { Office, TICK_MS, TILE } from '../../src/office/behavior.js';
import { Renderer } from '../../src/office/render.js';
import { planHelpers } from '../../src/office/helpers.js';
import { requirementView, reqMemberKey } from '../../src/requirements/requirements.js';
import { THEMES } from '../../src/office/palette.js';
import { makeT } from '../../src/shared/i18n.js';
import { TestCanvas, drawOn } from './stage.js';

const KEYS = 'abcdefghi';
/** The conversations of buddy `k`: the numbers given, or 1 to n. */
const convs = (k, n) => (Array.isArray(n) ? n : Array.from({ length: n }, (_, i) => i + 1)).map((i) => `session:${k}${i}`);
const buddyTeam = (k, n) => ({ id: `companion:${k}`, companionId: k, kind: 'companion', title: k, seed: k.charCodeAt(0), members: [`companion:${k}`, ...convs(k, n)] });
const project = (n, tasks) => ({ id: `project:/p${n}`, path: `/p${n}`, kind: 'project', title: `p${n}`, seed: n, members: Array.from({ length: tasks }, (_, i) => `task:${n}-${i}`) });
/** An office with as many conversations of each buddy as `own` says. */
const plan = (own, width, seats = new Map(), extra = {}) => buildLayout([...own.map((n, i) => buddyTeam(KEYS[i], n)), project(1, 5), project(2, 2)], width, seats, { style: 'classic', me: true, meet: true, corners: true, bowl: true, ...extra });
const benches = (L) => L.furniture.filter((f) => f.type === 'buddyBench').sort((p, q) => p.y - q.y || p.x - q.x);
/** The desks in front of a bench, top to bottom, left to right. */
const inFront = (L, bench) => {
  const next = Math.min(...benches(L).filter((b) => b.y > bench.y).map((b) => b.y), Infinity);
  return L.furniture.filter((f) => f.type === 'sharedDesk' && f.people && f.y > bench.y && f.y < next && f.x >= bench.x && f.x < bench.x + bench.w).sort((p, q) => p.y - q.y || p.x - q.x);
};
const mask = (n, per) => Array.from({ length: Math.ceil(n / per) }, (_, r) => Array.from({ length: per }, (_, i) => (r * per + i < n ? '1' : '0')).join(''));

// ── Who sits where ──

test('while no buddy of a desk has more than one conversation, each sits at a small desk right in front of its buddy', () => {
  const seats = new Map();
  plan([3, 0, 0, 1], 18, seats); // two of a's are gone since, the first ones
  for (const width of [18, 30, 52]) {
    const L = plan([[3], 1, 0, 1], width, seats);
    for (const [k, id] of [['a', 'session:a3'], ['b', 'session:b1'], ['d', 'session:d1']]) {
      const [buddy, own] = [L.desks.get(`companion:${k}`), L.desks.get(id)];
      assert.deepEqual([own.desk.x - buddy.desk.x, own.desk.y - buddy.desk.y], [0, 3], `width ${width}, ${id}`);
      assert.ok(L.furniture.some((f) => f.type === 'sharedDesk' && f.x === own.desk.x && f.y === own.desk.y && f.seats === 1));
    }
    assert.equal(benches(L).flatMap((b) => inFront(L, b)).length, 3);
  }
});

test('with more than one, all of a desk\'s conversations sit together at shared desks for three, like a project\'s, buddy after buddy', () => {
  const L = plan([5, 2, 0, 1], 18);
  const [left, right] = benches(L);
  const desks = inFront(L, left);
  assert.deepEqual(desks.map((d) => [d.x - left.x, d.y - left.y, d.w, d.mask]), [[0, 3, 6, '111'], [0, 3 + DESK_CELL_H, 6, '111'], [0, 3 + 2 * DESK_CELL_H, 6, '100']]);
  assert.deepEqual(desks.flatMap((d) => d.people), [...convs('a', 5), ...convs('b', 2)]);
  assert.deepEqual(inFront(L, right).map((d) => d.people), [['session:d1']], 'the other desk on its own: right in front');
  for (const [k, d] of desks.entries()) {
    for (let i = 0; i < 3; i++) {
      const id = d.people[i];
      const x = d.x + i * SHARED_PLACE_W;
      assert.ok(L.furniture.some((f) => f.type === 'chair' && f.x === x && f.y === d.y + 1 && f.shared && f.owner === (id || null)), `desk ${k}, place ${i}: a chair, taken or not`);
      if (!id) continue;
      const at = L.desks.get(id);
      assert.deepEqual([at.desk.x, at.desk.y, at.cellW], [x, d.y, SHARED_PLACE_W], id);
      assert.deepEqual(at.stools, [{ x: x + 1, y: d.y + 1, facing: 'left', half: true }], `${id}: a helper's stool, as at a project's`);
    }
  }
});

test('those desks are never wider than the one behind them: two places in front of a single buddy, and nothing stands in another\'s way', () => {
  for (const own of [[4], [5, 0], [3, 1, 2], [4, 0, 3, 1], [2, 0, 1, 2, 5], [1, 4, 0, 0, 2, 7, 1], [3, 1, 0, 2, 2, 0, 4, 1, 6]]) {
    for (const width of [18, 24, 30, 44, 64, 84]) {
      const L = plan(own, width);
      const where = `${own} at ${width}`;
      for (const b of benches(L)) {
        const desks = inFront(L, b);
        const ids = b.places.flatMap((p) => L.zones.find((z) => z.teamId === p.teamId).team.members.slice(1));
        if (b.places.every((p) => L.zones.find((z) => z.teamId === p.teamId).team.members.length < 3)) continue;
        const per = Math.min(3, Math.floor(b.w / SHARED_PLACE_W));
        assert.equal(per, b.places.length === 1 || b.w === 5 ? 2 : 3, where);
        assert.deepEqual(desks.map((d) => [d.x, d.w, d.mask]), mask(ids.length, per).map((m) => [b.x, per * SHARED_PLACE_W, m]), where);
      }
      // Each tile has one thing that stands on it.
      const taken = new Set();
      for (const f of L.furniture) {
        if (f.walkable || ['sharedPlace', 'buddyPlace', 'chair'].includes(f.type)) continue;
        for (let x = f.x; x < f.x + f.w; x++) for (let y = f.y; y < f.y + f.h; y++) {
          assert.ok(!taken.has(`${x},${y}`), `${where}: two things on ${x},${y} (${f.type})`);
          taken.add(`${x},${y}`);
        }
      }
      if (width > 30 && own.length > 4) continue;
      for (const [id, d] of L.desks) for (const t of [d.seat, ...d.stools]) assert.ok(findPath(L.grid, L.entrance.x, L.entrance.y, t.x, t.y), `${where}: ${id} at ${t.x},${t.y}`);
    }
  }
});

test('they keep their places when others come and go: whoever comes takes a hole first, and the holes close up only when that saves a row', () => {
  const seats = new Map();
  /** Who sits at which place, numbered as one reads. */
  const at = (...own) => {
    const L = plan(own, 18, seats);
    const [first] = benches(L);
    return Object.fromEntries([...L.desks].filter(([, d]) => d.cellW && d.teamId.startsWith('companion:')).map(([id, d]) => [id.slice(8), ((d.desk.y - first.y - 3) / DESK_CELL_H) * 3 + (d.desk.x - first.x) / SHARED_PLACE_W]).sort((p, q) => p[1] - q[1]));
  };
  assert.deepEqual(at(3, 2), { a1: 0, a2: 1, a3: 2, b1: 3, b2: 4 });
  assert.deepEqual(at([3, 1], [2, 1]), { a1: 0, a3: 2, b1: 3, b2: 4 }, 'one left; the order they are listed in means nothing');
  assert.deepEqual(at([1, 3, 4], 3), { a1: 0, a4: 1, a3: 2, b1: 3, b2: 4, b3: 5 }, 'into the hole, then after the last');
  assert.deepEqual(at([1, 4], [2]), { a1: 0, a4: 1, b2: 2 }, 'one row is enough: only who sat in the second moves');
  // Trying another order out while a buddy is dragged leaves everybody where they are.
  plan([[7, 1, 4], [9, 2]], 18, new Map(seats), { order: [blockKey(buddyTeam('b', 0)), blockKey(buddyTeam('a', 0))] });
  assert.deepEqual(at([1, 4], [2]), { a1: 0, a4: 1, b2: 2 });
  // Down to one each they sit in front of their buddies; the next time they sit together it is buddy after buddy again.
  assert.deepEqual(at([4], [2]), {});
  assert.deepEqual(Object.keys(at([4], [2, 3])).map((id) => id[0]), ['a', 'b', 'b']);
});

test('deskFronts tells the arrangement how many rows each desk has in front, and what the blocks behind take', () => {
  const block = (k, n) => ({ team: { id: `companion:${k}` }, ...openBuddy([`companion:${k}`, ...convs(k, n)]) });
  const rows = [{ items: [block('a', 5), block('b', 2), block('c', 1), block('d', 1)], close: true }, { items: [block('e', 0)], close: false }];
  deskFronts(rows, new Map());
  assert.deepEqual(rows[0].benches.map((b) => [b.items.length, b.left, b.right, b.front.rows, b.front.per, b.front.mixed]), [[2, 1, 0, 3, 3, true], [2, 0, 1, 1, 0, false]]);
  assert.deepEqual(rows[0].items.map((b) => [b.rows, b.h]), [[3, 15], [3, 15], [1, 7], [1, 7]]);
  assert.deepEqual(rows[1].benches.map((b) => [b.items.length, b.left, b.right, b.front.rows]), [[1, 1, 1, 0]]);
  assert.deepEqual(rows[1].items.map((b) => [b.rows, b.h]), [[0, 3]]);
});

test("a buddy's area is its own place, two by three, and the places of its conversations; nobody wanders about in there", () => {
  const L = plan([4, 1, 0, 1], 18);
  const zone = (k) => L.zones.find((z) => z.teamId === `companion:${k}`);
  const [bench] = benches(L);
  const y = bench.y + 2; // the monitors
  for (const k of 'abcd') assert.deepEqual([zone(k).w, zone(k).h], [2, 3], k);
  assert.deepEqual(zone('a').also, [{ x: bench.x, y, w: 6, h: 3 }, { x: bench.x, y: y + DESK_CELL_H, w: 2, h: 3 }], 'side by side as one');
  assert.deepEqual(zone('b').also, [{ x: bench.x + 2, y: y + DESK_CELL_H, w: 2, h: 3 }]);
  assert.deepEqual(zone('c').also, []);
  assert.deepEqual(zone('d').also, [{ x: zone('d').x, y, w: 2, h: 3 }]);
  for (let n = 0; n < 40; n++) {
    // Which tiles they wander to depends on the names of the areas.
    const M = buildLayout([buddyTeam('a', 8), buddyTeam('b', 7), { ...project(n + 3, 2) }], 18, new Map(), { style: 'classic', corners: true });
    for (const z of M.zones.filter((q) => q.also)) for (const r of z.also) assert.ok(!M.wanderPoints.some((p) => within(r, p.x, p.y)), `office ${n}`);
  }
});

// ── Whose they are ──

const NOW = Date.parse('2026-12-23T10:00:00+08:00');
const MIN = 60000;
const NAMES = ['阿杏', '小满', '豆豆', '老周'];

class Canvas extends TestCanvas {
  called(op, args, now) {
    this.ops.push({ op, args, stroke: now.strokeStyle, width: now.lineWidth, alpha: now.globalAlpha ?? 1 });
  }
  widthOf(text) { return [...String(text)].reduce((n, c) => n + (c > '\u2e80' ? 10 : 6), 0); } // as wide as the words are on screen
}
drawOn(Canvas);

/** The conversations buddies started, from the shared desks to those in front of their own: the floor plan can have them there. */
function seatByBuddies(model) {
  const shared = model.teams.find((t) => t.id === 'standalone');
  for (const id of shared ? shared.members.slice() : []) {
    const e = model.entities.get(id);
    e.teamId = `companion:${e.delegatedById}`;
    model.teams.find((t) => t.id === e.teamId).members.push(id);
  }
  model.teams.splice(0, model.teams.length, ...model.teams.filter((t) => t !== shared));
}
/** The office as the page draws it. `is`: what is different about one of the conversations, `helps`: how many help one. */
function office(own, { width = 18, is = {}, helps = {}, style = 'classic' } = {}) {
  const talks = own.flatMap((n, i) => convs(KEYS[i], n).map((id, j) => ({ id: id.slice(8), title: '整理接口', phase: 'running', kind: 'dialogue', companionId: KEYS[i], lastActivityAt: NOW - j * MIN, ...is[id.slice(8)] })));
  const workers = Object.entries(helps).flatMap(([to, n]) => Array.from({ length: n }, (_, i) => ({ id: `w-${to}-${i}`, title: '查资料', phase: 'running', role: 'worker', kind: 'worker', parentId: to, startedAt: NOW - i * MIN, lastActivityAt: NOW })));
  const model = buildModel({
    v: 1, observedAt: NOW,
    companions: { state: 'ok', items: own.map((_, i) => ({ id: KEYS[i], name: NAMES[i], status: 'running', home: { isSelf: true, online: true }, activity: { phase: 'running', lastActivityAt: NOW }, interactions: [] })) },
    projects: { state: 'ok', items: [{ path: '/p/one', name: 'one', tasks: [{ id: 'mine', title: '配色', status: 'running', lastActivityAt: NOW }] }] },
    sessions: { state: 'ok', items: [...talks, ...workers] },
  }, { now: NOW });
  seatByBuddies(model);
  const layout = buildLayout(model.teams, width, new Map(), { style, me: true, meet: true, corners: true });
  const helpers = planHelpers(model.entities, layout.desks);
  const folded = new Set([...helpers.folded.values()].flat().map((w) => w.id));
  const floor = new Office(layout, { now: NOW, seed: 7 });
  floor.sync(new Map([...model.entities].filter(([id]) => !folded.has(id))), NOW);
  floor.tick(NOW + TICK_MS);
  return { model, layout, helpers, office: floor };
}
/** One frame of it, after another for what the outlines take from the one before. */
function draw(o, { scale = 1, theme = THEMES.light, ...extra } = {}) {
  const r = new Renderer(new Canvas());
  r.setTheme(theme);
  r.setLayout(o.layout);
  r.resize(o.layout, scale, 2);
  const state = { reduced: true, office: o.office, model: o.model, tick: 40, now: NOW, bubbles: new Map(), hoverId: null, selectedId: null, xmas: false, t: makeT('zh-CN'), lang: 'zh', arrange: { on: false }, helpers: o.helpers, ...extra };
  r.draw(state);
  r.canvas.ops = [];
  r.draw(state);
  return r;
}
const tagged = (r) => [...r.sentRects.keys()].map((id) => id.slice(8)).sort();

test('at a desk several buddies share, everyone has the tag that says who sent them; right in front of its buddy, or of a buddy alone, nobody', () => {
  const o = office([4, 1, 0, 1]);
  const r = draw(o);
  assert.deepEqual(tagged(r), ['a1', 'a2', 'a3', 'a4', 'b1']);
  const words = r.canvas.ops.filter((x) => x.op === 'fillText' && String(x.args[0]).endsWith('派')).map((x) => x.args[0]);
  assert.deepEqual(words, ['阿杏派', '阿杏派', '阿杏派', '阿杏派', '小满派']);
  for (const [id, tag] of r.sentRects) {
    const { desk } = o.layout.desks.get(id);
    assert.ok(tag.x >= desk.x * TILE && tag.x + tag.w <= (desk.x + desk.w) * TILE, `${id}: within its place`);
  }
  assert.deepEqual(tagged(draw(office([1, 1]))), []);
  assert.deepEqual(tagged(draw(office([5]))), [], 'the only buddy at its desk');
  assert.deepEqual(tagged(draw(office([4, 1], { style: 'rooms', width: 40 }))), [], 'in rooms of their own');
});

test('in rows close behind each other the words of a tag, the markers over the heads behind and the "+N" badges leave each other room', () => {
  const is = { a3: { workingPhase: 'thinking' }, a4: { status: 'error' }, a5: { workingPhase: 'tool' }, b1: { status: 'offline' }, b2: { status: 'error' } };
  const o = office([5, 2], { is, helps: { a1: 3, a2: 1 } }); // a4 sits first, then a1 and a2
  // More of those waiting than have a place in the line at the owner's door sit at their desks.
  const waits = o.model.entities.get('session:a5');
  for (const scale of [1, 1.5, 2]) for (const status of ['running', 'awaiting']) {
    waits.status = status;
    const r = draw(o, { scale });
    const where = `scale ${scale}, ${status}`;
    const text = new Map(r.canvas.ops.filter((x) => x.op === 'fillText' && String(x.args[0]).endsWith('派')).map((x, i) => [[...r.sentRects.keys()][i], { x: x.args[1], w: r.canvas.widthOf(x.args[0]), y: x.args[2] - 5, h: 10 }]));
    assert.equal(text.size, 7, where);
    const apart = (p, q) => p.x >= q.x + q.w || q.x >= p.x + p.w || p.y >= q.y + q.h || q.y >= p.y + p.h;
    const marks = [...o.office.actors.values()].filter((a) => a.iconRect && o.layout.desks.has(a.id)).map((a) => [a.id, { x: a.iconRect.x * scale, y: a.iconRect.y * scale, w: a.iconRect.w * scale, h: a.iconRect.h * scale }]);
    for (const id of ['session:a3', 'session:a4', 'session:a5', 'session:b1', 'session:b2']) assert.ok(marks.some(([k]) => k === id), `${where}: ${id} has a marker`);
    const [tag, name] = [r.sentRects.get('session:b2'), r.tagRects.get('session:b2')];
    assert.ok(name && name.y === tag.y + tag.h + 3, `${where}: the name of one that failed right under the tag`);
    for (const [id, q] of r.tagRects) for (const [what, m] of marks) assert.ok(apart(q, m), `${where}: the name of ${id} on the marker of ${what}`);
    const badge = r.foldBox('session:a1');
    assert.ok(badge, `${where}: two of the three helpers in a badge`);
    for (const [id, q] of text) for (const [what, m] of [...marks, ['badge', badge]]) assert.ok(apart(q, m), `${where}: ${what} on the words of ${id}'s tag ${JSON.stringify([q, m])}`);
    // Nor does the edge of a tag cover any of them: those are drawn after the tags.
    const first = (name) => { const i = r.canvas.ops.findIndex((x) => x.op === `<${name}>`); return i; };
    const steps = ['drawSentTags', 'drawIcon', 'drawFolds'];
    for (const name of steps) { const fn = r[name]; r[name] = function (...a) { this.canvas.ops.push({ op: `<${name}>`, args: [] }); return fn.apply(this, a); }; }
    r.canvas.ops = [];
    r.draw(r.lastState);
    assert.ok(first('drawSentTags') < first('drawIcon') && first('drawIcon') < first('drawFolds'), where);
  }
});

/** The frames in the office's blue: their boxes, and whose places are in them. */
function framed(r) {
  const blue = parseInt(r.theme.status.running.slice(1), 16);
  const rgb = [blue >> 16, (blue >> 8) & 255, blue & 255].join(',');
  const boxes = [];
  let path = [];
  for (const x of r.canvas.ops) {
    if (x.op === 'beginPath') path = [];
    else if (x.op === 'moveTo') path.push(x.args.slice(0, 2));
    else if (x.op === 'arcTo') path.push(x.args.slice(0, 2), x.args.slice(2, 4));
    else if (x.op === 'stroke' && x.width === 1.5 && String(x.stroke).startsWith(`rgba(${rgb},`)) {
      const [xs, ys] = [path.map((p) => p[0]), path.map((p) => p[1])];
      boxes.push({ x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) });
    }
  }
  const T = TILE * r.scale;
  const middle = ({ desk }) => [(desk.x + desk.w / 2) * T, (desk.y + 0.5) * T];
  const inside = (b, [x, y]) => x > b.x && x < b.x + b.w && y > b.y && y < b.y + b.h;
  return { boxes, who: boxes.map((b) => [...r.layout.desks].filter(([, d]) => inside(b, middle(d))).map(([id]) => id.replace(/^\w+:/, '')).sort()) };
}

test('pointing at a buddy or at one of its conversations outlines the place of the buddy and those of the conversations, one line round those side by side', () => {
  const o = office([4, 1, 0, 1]);
  const reqs = requirementView([], o.model.entities);
  for (const who of ['companion:a', 'session:a1', 'session:a4']) {
    // Without what was sent (the area), and with it, as the page has it.
    const area = draw(o, { hoverId: who });
    assert.equal(area.lit.zone, o.layout.zones.find((z) => z.teamId === 'companion:a'), who);
    for (const [r, how] of [[area, 'the area'], [draw(o, { hoverId: who, reqs }), 'what it sent']]) {
      const { boxes, who: places } = framed(r);
      assert.deepEqual(places, [['a'], ['a1', 'a2', 'a3'], ['a4']], `${who}, ${how}`);
      // None in another: the tags are inside, the next row is clear.
      boxes.forEach((p, i) => boxes.slice(i + 1).forEach((q) => assert.ok(p.y + p.h + 1.5 <= q.y, `${who}, ${how}: ${JSON.stringify([p, q])}`)));
      for (const [id, tag] of r.sentRects) if (id.startsWith('session:a')) assert.ok(boxes.some((b) => tag.x > b.x && tag.x + tag.w < b.x + b.w && tag.y > b.y && tag.y + tag.h < b.y + b.h), `${who}, ${how}: the tag of ${id} inside`);
    }
  }
  // Up and about, one of them is in the area while among its desks.
  const walker = o.office.actors.get('session:a1');
  const goes = ({ seat }) => Object.assign(walker, { mode: 'walking', x: (seat.x + 0.5) * TILE, y: (seat.y + 0.5) * TILE });
  goes(o.layout.desks.get('session:a4'));
  assert.ok(draw(o, { hoverId: 'session:a1' }).lit.zone);
  goes(o.layout.desks.get('session:b1'));
  assert.equal(draw(o, { hoverId: 'session:a1' }).lit.zone, null);
  assert.deepEqual(framed(draw(o, { hoverId: 'companion:c' })).who, [['c']]);
  assert.deepEqual(framed(draw(o, { hoverId: 'session:d1' })).who, [['d'], ['d1']], 'right in front');
});

test('the outline of a buddy goes under the front of the desk, clear of the name on it, in arrange mode as well', () => {
  const o = office([2, 0]);
  const r = draw(o);
  const z = o.layout.zones.find((q) => q.teamId === 'companion:a');
  const plate = r.labelRects.find((l) => l.key === z.key);
  const box = r.blockRect(z);
  assert.ok(box.y + box.h - 1 > plate.y + plate.h + 2, JSON.stringify([box, plate]));
  assert.ok(box.y + box.h < (benches(o.layout)[0].y + 2) * TILE, 'and over the monitors in front');
});

test('looked at alone, a buddy keeps its conversations and the desks they sit at, and all others there fade, their tags with them', () => {
  const o = office([4, 1]);
  const { layout: L, model } = o;
  const [first, second] = inFront(L, benches(L)[0]);
  const things = (...ids) => fadedPlaces(L, new Set(ids), model.teams).things;
  const at = (type, id) => L.furniture.find((f) => f.type === type && f.owner === id);
  const spare = L.furniture.find((f) => f.type === 'chair' && f.people && !f.owner);
  assert.ok(spare && spare.y === second.y + 1, 'one place is free');
  const a = things('companion:a', ...convs('a', 4));
  assert.deepEqual([first, second, at('sharedPlace', 'session:a4'), at('chair', 'session:a4')].map((f) => a.has(f)), [false, false, false, false]);
  assert.deepEqual([at('sharedPlace', 'session:b1'), at('chair', 'session:b1'), spare].map((f) => a.has(f)), [true, true, true]);
  const b = things('companion:b', 'session:b1');
  assert.deepEqual([first, second, at('chair', 'session:a1'), at('chair', 'session:a4'), at('chair', 'session:b1'), spare].map((f) => b.has(f)), [true, false, true, true, false, true]);
  const all = things('companion:a', ...convs('a', 4), 'companion:b', 'session:b1');
  assert.ok(!L.furniture.some((f) => (f.people || f.type === 'buddyBench') && all.has(f)), 'nobody there fades: nor does the free place');
  const r = draw(o, { only: { ids: new Set(['companion:b', 'session:b1']) } });
  assert.deepEqual(tagged(r), ['b1']);
});

test('every mark of a requirement has a place in its own column, a tag under the chair and a marker over the head or not', () => {
  const members = [...convs('a', 5), 'session:b1'];
  const o = office([5, 2], { is: { a1: { status: 'error' }, a2: { workingPhase: 'tool' }, a5: { status: 'error' }, b1: { status: 'error' } } });
  const reqs = requirementView([{ id: 'reqa0001', name: '暗色主题', color: 'teal', members: members.map(reqMemberKey), createdAt: 1 }], o.model.entities);
  const r = draw(o, { reqs });
  for (const id of members) {
    const mark = r.reqChipRects.get(id);
    const { desk } = o.layout.desks.get(id);
    assert.ok(mark && mark.x >= desk.x * TILE && mark.x + mark.w <= (desk.x + desk.w) * TILE, `${id} ${JSON.stringify(mark)}`);
    for (const tag of r.sentRects.values()) assert.ok(mark.x >= tag.x + tag.w || tag.x >= mark.x + mark.w || mark.y >= tag.y + tag.h || tag.y >= mark.y + mark.h, `${id}: clear of the tags`);
  }
});

test('arrange mode: a buddy is moved by its own place; its desks in front belong to the buddies, where no project can go', () => {
  const o = office([4, 1, 0, 1]);
  const { layout: L } = o;
  const r = draw(o, { arrange: { on: true, sel: null, drag: null, drop: null } });
  const middle = (id) => { const { desk } = L.desks.get(id); return [desk.x + 1, desk.y + 0.5]; };
  const keyOf = (k) => L.zones.find((z) => z.teamId === `companion:${k}`).key;
  const px = (id) => middle(id).map((v) => v * TILE);
  assert.equal(r.blockAt(...px('companion:b')), keyOf('b'));
  assert.equal(r.blockAt(...px('session:b1')), null);
  const work = L.zones.find((z) => z.kind === 'team').key;
  for (const id of ['session:a2', 'session:a4', 'session:b1', 'session:d1']) {
    assert.deepEqual(dropTarget(L.zones, ...middle(id), work), { blocked: true, tier: 'rooms' }, id);
    assert.equal(dropTarget(L.zones, ...middle(id), keyOf('c')).key, keyOf(id.at(-2)), `${id}: next to its buddy`);
  }
  // Between two desks: next to the nearest one.
  const [left, right] = benches(L);
  const gap = [left.x + left.w + 0.5, left.y + 0.5];
  assert.ok(gap[0] < right.x);
  assert.equal(dropTarget(L.zones, ...gap, keyOf('a')).key, keyOf('b'));
  assert.deepEqual(dropTarget(L.zones, ...gap, work), { blocked: true, tier: 'rooms' });
  const spare = inFront(L, left).at(-1);
  assert.deepEqual(dropTarget(L.zones, spare.x + 5, spare.y + 0.5, work), { blocked: true, tier: 'rooms' }, 'a free place in front');
  const lounge = L.zones.find((z) => z.kind === 'lounge');
  assert.deepEqual(dropTarget(L.zones, 1.5, lounge.y + 3, keyOf('a')), { blocked: true, tier: 'lounge' });
  // Dragging a project, the buddies are veiled with the desks in front of them, tags and free places too; dragging a buddy they are not.
  const veiled = (key) => {
    r.canvas.ops = [];
    r.drawArrange({ ...r.lastState, arrange: { on: true, sel: null, drop: null, drag: { key, moved: true, x: 5, y: 5 } } });
    const from = r.canvas.ops.filter((x) => x.op === 'moveTo').map((x) => x.args);
    return inFront(L, left).concat(inFront(L, right)).map((f) => from.some(([x, y]) => x > (f.x - 1) * TILE && x < (f.x + 1) * TILE && y === (f.y - 1) * TILE));
  };
  assert.deepEqual(veiled(work), [true, true, true]);
  assert.deepEqual(veiled(keyOf('c')), [false, false, false]);
});
