// In the week before Christmas Santa brings the afternoon tea instead of the courier, in a sleigh behind
// his reindeer: the days (routines.js santaWeek, santaTea),
// the page telling the office and the renderer (app.js), the sleigh's way in, where it stops and its way
// out (behavior.js), what is drawn (render.js drawReindeer, drawSleigh, teaCall), the group photo, the
// demo clock's 圣诞下午茶. The art itself: test/santa.test.js. What the courier does by the table:
// test/teacall.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { santaWeek, santaTea, SANTA_TEA_FROM, SANTA_TEA_TO } from '../src/routines.js';
import { Office, TILE, TICK_MS, SLEIGH_BEHIND, COURIER_CALL_MS } from '../src/behavior.js';
import { buildLayout } from '../src/layout.js';
import { buildModel } from '../src/model.js';
import { demoSnapshot } from '../src/demo.js';
import { Renderer, pxLine } from '../src/render.js';
import { renderPhoto } from '../src/photo.js';
import { THEMES } from '../src/palette.js';
import { makeT } from '../src/i18n.js';
import { DEMO_TIMES, demoTimeAt } from '../src/democlock.js';
import { reindeerHitch, sleighHitch, sleighHand, sleighHead, REINDEER_CENTER_X, REINDEER_FOOT_Y, REINDEER_H, SLEIGH_CENTER_X, SLEIGH_FOOT_Y, SLEIGH_H, SANTA_SACK_H, SANTA_SACK_NECK_Y } from '../src/santa.js';

// ── No DOM here ────────────────────────────────────────────────────────────────────────────

class FakeCanvas {
  constructor(width = 0, height = 0) {
    Object.assign(this, { width, height, style: {}, texts: [] });
  }
  getContext() {
    const { texts } = this;
    if (!this.ctx) this.ctx = new Proxy({ canvas: this }, { get: (t, k) => (k in t ? t[k] : k === 'measureText' ? (s) => ({ width: [...String(s)].reduce((n, ch) => n + (ch > '\u2000' ? 12 : 6.5), 0) }) : k === 'fillText' ? (text) => texts.push(text) : () => {}), set: (t, k, v) => ((t[k] = v), true) });
    return this.ctx;
  }
}
globalThis.OffscreenCanvas = FakeCanvas;
globalThis.ImageData = class {
  constructor(data, width, height) {
    Object.assign(this, { data, width, height });
  }
};

const FOOT = 10; // render.js: the feet 10 px below the tile's middle
const OPEN = new Date(2026, 11, 20, 14, 59, 50).getTime();
const present = (entities) => new Map([...entities].filter(([, e]) => !e.quiet));
const tileOf = (o) => ({ x: Math.floor(o.x / TILE), y: Math.floor(o.y / TILE) });
const key = (p) => `${p.x},${p.y}`;

/** The demo office a minute in (everyone there already), ten seconds before three, Santa's day or not. */
function setup({ style = 'open', width = 60, santa = true, edit = null } = {}) {
  const model = buildModel(demoSnapshot(60000, OPEN), { now: OPEN });
  const plan = (w, st = style, extra = {}) => buildLayout(model.teams, w, new Map(), { entities: model.entities, style: st, me: true, bowl: true, ...extra });
  const layout = plan(width);
  if (edit) edit(layout);
  const office = new Office(layout, { now: OPEN, seed: 7 });
  office.routines = true;
  office.santa = () => santa;
  office.sync(present(model.entities), OPEN);
  return { model, layout, office, plan, now: OPEN };
}
function until(t, stop) {
  for (let i = 0; i < 2400; i++) {
    t.now += TICK_MS;
    t.office.tick(t.now);
    if (stop(t.office.courier)) return true;
  }
  return false;
}
const phase = (name) => (c) => Boolean(c) && c.phase === name;
const LAYOUTS = ['open', 'rooms'].flatMap((style) => [17, 22, 30, 40, 60, 80].map((width) => ({ style, width })));

function renderer(layout, theme = THEMES.light) {
  const r = new Renderer(new FakeCanvas());
  r.setTheme(theme);
  r.setLayout(layout);
  r.resize(layout, 1, 1);
  return r;
}
/** The sprite cache keys asked for while drawing one frame, in the order they were drawn. */
function keysOf(r, state) {
  const keys = [];
  const get = r.cache.get.bind(r.cache);
  r.cache.get = (k, make) => (keys.push(k), get(k, make));
  try {
    r.draw(state);
  } finally {
    delete r.cache.get;
  }
  return keys;
}
const frameState = (t, extra = {}) => ({ reduced: false, office: t.office, model: t.model, tick: Math.round(t.now / TICK_MS), now: t.now, bubbles: new Map(), t: makeT('zh-CN'), lang: 'zh', board: null, xmas: true, santa: true, ...extra });
const has = (keys, re) => keys.some((k) => re.test(k));

function onClock(when, fn) {
  const RealDate = Date;
  globalThis.Date = class extends RealDate {
    constructor(...a) {
      super(...(a.length ? a : [when]));
    }
    static now() {
      return when;
    }
  };
  try {
    return fn();
  } finally {
    globalThis.Date = RealDate;
  }
}

// ── The days (routines.js), the page (app.js) ───────────────────────────────────────────────

test('the days: 18 to 25 December with the Christmas decorations on; earlier in December and the rest of the year, the courier', () => {
  const d = (m, day, h = 15, min = 0, s = 0) => new Date(2026, m - 1, day, h, min, s);
  assert.deepEqual([SANTA_TEA_FROM, SANTA_TEA_TO], [18, 25]);
  assert.equal(santaWeek(d(12, 17, 23, 59, 59)), false, 'the day before');
  assert.equal(santaWeek(d(12, 18, 0, 0, 0)), true, 'from the 18th');
  assert.equal(santaWeek(d(12, 24, 15)), true, 'Christmas Eve');
  assert.equal(santaWeek(d(12, 25, 23, 59, 59)), true, 'Christmas Day too');
  assert.equal(santaWeek(d(12, 26, 0, 0, 0)), false, 'over on Boxing Day');
  for (const m of [1, 6, 11]) assert.equal(santaWeek(d(m, 20)), false, `the 20th of month ${m}`);
  assert.equal(santaTea(true, d(12, 20)), true);
  assert.equal(santaTea(false, d(12, 20)), false, 'the decorations off: the courier, as ever');
  assert.equal(santaTea(true, d(12, 10)), false, 'earlier in December: the courier in its Santa hat');
  assert.equal(santaTea(true, d(1, 20)), false);
});

test('the page tells the renderer with every frame: Santa on those days with the decorations on, the courier otherwise', async () => {
  const { App } = await import('../src/app.js');
  const seen = [];
  const ctx = {
    office: {}, renderer: { draw: (st) => seen.push(st) }, reducedMotion: false, model: null, tick: 0, bubbles: new Map(), hoverId: null, selectedId: null,
    _springOn: () => false, _newYearState: () => ({}), _newcomerState: () => ({}), t: makeT('zh-CN'), _l: () => 'zh', arrange: null, helpers: null,
  };
  for (const [when, xmas, want] of [
    [new Date(2026, 11, 20, 15), true, true],
    [new Date(2026, 11, 24, 14, 59, 50), true, true],
    [new Date(2026, 11, 17, 15), true, false],
    [new Date(2026, 11, 26, 15), true, false],
    [new Date(2026, 11, 20, 15), false, false],
  ]) {
    onClock(when.getTime(), () => App.prototype._paint.call({ ...ctx, _xmasOn: () => xmas }, when.getTime()));
    assert.equal(seen.at(-1).santa, want, `${when.toDateString()}, decorations ${xmas ? 'on' : 'off'}`);
  }
});

// ── The sleigh's way (behavior.js) ──────────────────────────────────────────────────────────

test('who comes at three: Santa in his sleigh when the page says so, else the courier on foot', () => {
  const santa = setup();
  assert.ok(until(santa, Boolean));
  assert.ok(santa.office.courier.sled);
  const courier = setup({ santa: false });
  assert.ok(until(courier, Boolean));
  assert.ok(!courier.office.courier.sled);
  const old = setup();
  old.office.santa = null; // an office nobody told
  assert.ok(until(old, Boolean));
  assert.ok(!old.office.courier.sled);
});

test('in every size and style of office: in through the front door, stopped side on in front of the table, round and out again, always on open floor', () => {
  for (const at of LAYOUTS) {
    const t = setup(at);
    const L = t.layout;
    const name = `${at.style} ${at.width}`;
    const bottom = L.h * TILE;
    assert.ok(until(t, Boolean), name);
    const first = t.office.courier;
    assert.ok(first.y + FOOT - REINDEER_FOOT_Y > bottom - 12, `${name}: it starts out of the picture, below the door (${bottom - first.y - FOOT + REINDEER_FOOT_Y})`);
    const { table } = first;
    const seen = { phases: [] };
    let prev = null;
    let last = null;
    let parked = null;
    const under = new Set();
    until(t, (c) => {
      if (!c) return true;
      const { sled } = c;
      if (seen.phases.at(-1) !== c.phase) seen.phases.push(c.phase);
      for (const [who, o] of [['the reindeer', c], ['the sleigh', sled]]) {
        const p = tileOf(o);
        if (p.y <= L.entrance.y) assert.equal(L.grid.get(p.x, p.y), 0, `${name}: ${who} on open floor at ${key(p)}`);
        else assert.equal(p.x, L.entrance.x, `${name}: ${who} through the door`);
      }
      if (prev) {
        // Both go along step by step, never a jump, and only ever one way at a time.
        for (const k of ['deer', 'sled']) {
          const o = k === 'deer' ? c : sled;
          assert.ok(Math.abs(o.x - prev[k].x) + Math.abs(o.y - prev[k].y) <= 9.01, `${name}: ${k} jumps`);
        }
      }
      // Never through itself: on a bend they come closer as the crow flies, no more than that.
      const apart = Math.abs(c.x - sled.x) + Math.abs(c.y - sled.y);
      assert.ok(Math.abs(apart - SLEIGH_BEHIND) < 0.01 || (c.facing !== sled.facing && apart <= SLEIGH_BEHIND), `${name}: ${apart} px apart`);
      assert.ok(Math.hypot(c.x - sled.x, c.y - sled.y) >= TILE - 0.01, `${name}: on top of each other (turning round, the one passes the other a row further down)`);
      if (c.phase === 'call') {
        parked = { deer: { x: c.x, y: c.y, f: c.facing }, sled: { x: sled.x, y: sled.y, f: sled.facing } };
        for (const h of c.holds) under.add(key(h));
      }
      // Out again along the row right under the one it stood in: further down the desks would hide it.
      const row = tileOf(c).y - table.y;
      if (c.phase === 'out' && prev && c.facing === 'right' && row < 6) assert.equal(row, 3, `${name}: out along row ${row}`);
      prev = { deer: { x: c.x, y: c.y }, sled: { x: sled.x, y: sled.y } };
      last = { c: { ...c }, sled: { ...sled } };
      return false;
    });
    assert.deepEqual(seen.phases, ['in', 'drop', 'call', 'out'], name);
    // Side on, two rows below the table, the sleigh just right of it: the table in view above them.
    const mid = table.x * TILE + TILE / 2;
    const row = (table.y + 2) * TILE + TILE / 2;
    assert.deepEqual([parked.deer.f, parked.sled.f], ['left', 'left'], name);
    assert.deepEqual([parked.deer.y, parked.sled.y], [row, row], name);
    assert.ok(Math.abs(parked.sled.x - mid - 34) < 0.01, `${name}: ${parked.sled.x - mid}`);
    assert.ok(Math.abs(parked.sled.x - parked.deer.x - SLEIGH_BEHIND) < 0.01, name);
    // The tiles under both are walked round; either end of the table is free for people to come to.
    for (const dx of [-1, 0, 1, 2]) assert.ok(under.has(`${table.x + dx},${table.y + 2}`), `${name}: ${dx}`);
    for (const dx of [-1, 1]) assert.ok(!under.has(`${table.x + dx},${table.y}`), name);
    // Gone once the sleigh is out of the picture too.
    assert.ok(last.sled.y + FOOT - SLEIGH_FOOT_Y > bottom - 12, `${name}: the sleigh still in the picture`);
    assert.equal(t.office.planner.avoid, null);
    assert.deepEqual([t.office.tea.x, t.office.tea.y], [table.x, table.y]);
  }
});

test('people keep off the sleigh while it stands there, and take their cups at either end of the table', () => {
  const t = setup();
  assert.ok(until(t, phase('call')));
  const c = t.office.courier;
  const held = new Set(c.holds.map(key));
  assert.ok(held.has(`${c.table.x},${c.table.y + 1}`), 'nor between it and the table');
  let ways = 0;
  until(t, (k) => {
    if (!k || k.phase !== 'call') return true;
    for (const a of t.office.actors.values()) {
      if (!a.teaRun || !a.target || a.target.kind !== 'tea') continue;
      assert.ok(!held.has(key(a.target)), `${a.id} stands clear of it`);
      if (a.path && a.path.length) {
        ways++;
        assert.ok(!a.path.some((p) => held.has(key(p))), `${a.id} goes round it`);
      }
    }
    return false;
  });
  assert.ok(ways, 'somebody came meanwhile');
});

test('a lounge arranged otherwise: where the row in front of the table is not open, as far as the courier would go; with no way at all the bag is simply there', () => {
  // A plant in the row: no room to stop side on.
  const t = setup({ edit: (L) => {
    const f = L.furniture.find((x) => x.type === 'coffeeTable' && L.grid.get(x.x - 1, x.y) === 0);
    L.grid.set(f.x + 1, f.y + 2, 1);
  } });
  assert.ok(until(t, phase('call')));
  const c = t.office.courier;
  assert.ok(c.sled);
  assert.deepEqual(tileOf(c), { x: c.stand.x, y: c.stand.y });
  for (const o of [c, c.sled]) assert.equal(t.layout.grid.get(tileOf(o).x, tileOf(o).y), 0);
  assert.ok(c.holds.some((p) => key(p) === key(c.stand)) && c.holds.some((p) => key(p) === key(tileOf(c.sled))));
  assert.ok(until(t, (k) => {
    if (k) assert.ok(Math.hypot(k.x - k.sled.x, k.y - k.sled.y) >= TILE - 0.01, 'round its sleigh, not back through it');
    return !k;
  }), 'and out again');
  // Walled in: nobody can get there.
  const w = setup({ edit: (L) => L.grid.fillRect(0, L.entrance.y - 1, L.w, 1, 1) });
  assert.ok(until(w, () => Boolean(w.office.tea)));
  assert.equal(w.office.courier, null);
});

test('coming along the row from the left it goes round below and turns into it, never back on itself', () => {
  // The only way up to the lounge is left of the table: the shortest way then runs along its row to the right.
  let gap = null;
  const t = setup({ edit: (L) => {
    const f = L.furniture.find((x) => x.type === 'coffeeTable');
    gap = { x: f.x - 3, y: f.y + 5 }; // the aisle left of the desks
    L.grid.fillRect(0, gap.y, L.w, 1, 1);
    L.grid.set(gap.x, gap.y, 0);
  } });
  assert.ok(until(t, phase('in')));
  const { table, path } = t.office.courier;
  assert.ok(path.some((p) => key(p) === key(gap)), 'up by the only way there is');
  const row = path.filter((p) => p.y === table.y + 2).map((p) => p.x);
  assert.equal(row[0], table.x + 3, 'into the row from its right');
  assert.deepEqual(row, row.slice().sort((p, q) => q - p), 'then leftwards only');
  for (let i = 2; i < path.length; i++) assert.ok(path[i].x !== path[i - 2].x || path[i].y !== path[i - 2].y, `back on itself at ${key(path[i - 1])}`);
  assert.ok(until(t, phase('call')));
  assert.deepEqual([t.office.courier.facing, t.office.courier.sled.facing], ['left', 'left']);
  assert.ok(until(t, (k) => !k), 'and out again');
});

test('a new floor plan or a taller window: still outside, on the way, by the table or on the way out, the sleigh carries on', () => {
  const standing = (c) => [tileOf(c), tileOf(c.sled)];
  const floor = (t) => {
    const c = t.office.courier;
    const L = t.office.layout;
    assert.equal(L.grid.get(tileOf(c).x, tileOf(c).y), 0, 'the reindeer on open floor');
  };
  const finish = (t) => {
    const L = t.office.layout;
    let last = null;
    assert.ok(until(t, (c) => {
      if (c) last = { x: tileOf(c).x, y: c.sled.y };
      return !c;
    }), 'gone in the end');
    assert.ok(t.office.tea, 'the tea is there');
    assert.equal(last.x, L.entrance.x, 'out by the door where it is now');
    assert.ok(last.y > L.entrance.y * TILE);
  };
  const changes = [['a new plan', (t) => t.office.setLayout(t.plan(84))], ['the rooms', (t) => t.office.setLayout(t.plan(60, 'rooms'))], ['taller', (t) => t.office.extendFloor(t.plan(60, 'open', { minHeight: t.layout.h + 8 }))]];
  for (const [what, change] of changes) {
    // Still outside: in by the door where it is now.
    let t = setup();
    assert.ok(until(t, phase('in')), what);
    change(t);
    let c = t.office.courier;
    assert.ok(c && c.sled, what);
    assert.ok(tileOf(c).y > t.office.layout.entrance.y, `${what}: outside the new door`);
    assert.equal(tileOf(c).x, t.office.layout.entrance.x);
    assert.ok(until(t, phase('call')), what);
    finish(t);
    // Half way there.
    t = setup();
    assert.ok(until(t, (k) => k && k.phase === 'in' && k.sled.y < (t.layout.entrance.y - 4) * TILE));
    change(t);
    c = t.office.courier;
    assert.ok(c && c.sled && c.phase === 'in', what);
    floor(t);
    assert.ok(until(t, phase('call')), what);
    assert.deepEqual([t.office.courier.facing, t.office.courier.sled.facing], ['left', 'left']);
    finish(t);
    // By the table: there still, as long as it would have been, in front of the table where it is now.
    t = setup();
    assert.ok(until(t, phase('call')));
    const said = t.office.courier.at;
    change(t);
    c = t.office.courier;
    assert.equal(c && c.phase, 'call', what);
    assert.deepEqual([t.office.tea.x, t.office.tea.y], [c.table.x, c.table.y]);
    assert.deepEqual(standing(c), [{ x: c.table.x - 1, y: c.table.y + 2 }, { x: c.table.x + 1, y: c.table.y + 2 }], what);
    assert.ok(t.office.planner.avoid.has((c.table.y + 2) * t.office.layout.grid.w + c.table.x), 'walked round there');
    assert.ok(until(t, (k) => !k || k.phase !== 'call'));
    assert.ok(Math.abs(t.now - said - COURIER_CALL_MS) <= TICK_MS, what);
    finish(t);
    // On the way out.
    t = setup();
    assert.ok(until(t, phase('out')));
    for (let i = 0; i < 40; i++) t.office.tick((t.now += TICK_MS));
    change(t);
    assert.ok(t.office.courier && t.office.courier.sled, what);
    floor(t);
    finish(t);
  }
  // Through the door already when the plan changes: gone.
  const t = setup();
  assert.ok(until(t, (c) => c && c.phase === 'out' && tileOf(c).y > t.layout.entrance.y));
  t.office.setLayout(t.plan(84));
  assert.equal(t.office.courier, null);
});

// ── Drawn (render.js) ──────────────────────────────────────────────────────────────────────

test('drawn: the reindeer and the sleigh instead of the courier, Santa riding, handing the sack over, waving; the sack on the table after', () => {
  const t = setup();
  const r = renderer(t.layout);
  const at = (extra) => keysOf(r, frameState(t, extra));
  // On the way in: trotting, the reins in his hands, the sack behind him.
  assert.ok(until(t, (c) => c && c.phase === 'in' && c.facing === 'left' && c.sled.facing === 'left'));
  let keys = at();
  assert.ok(has(keys, /^reindeer\|left\|[0-3]\|light$/));
  assert.ok(has(keys, /^sleigh\|left\|ride\|[0-3]\|1\|light$/), 'the sack in the sleigh');
  assert.ok(!has(keys, /^courier\|/) && !has(keys, /^teabag\|/) && !has(keys, /^santasack\|/));
  const trot = new Set();
  const still = new Set();
  for (const tick of [4, 5, 6, 7]) {
    for (const k of at({ tick })) if (/^(reindeer|sleigh)\|/.test(k)) trot.add(k);
    for (const k of at({ tick, reduced: true })) if (/^(reindeer|sleigh)\|/.test(k)) still.add(k);
  }
  assert.equal(trot.size, 8, 'four frames each');
  assert.deepEqual([...still].sort(), ['reindeer|left|0|light', 'sleigh|left|ride|0|1|light']);
  assert.ok(has(keysOf(renderer(t.layout, THEMES.dark), frameState(t)), /^sleigh\|left\|ride\|[0-3]\|1\|dark$/), 'for the theme');
  // Handing it over: turned to the room, the sack out of the sleigh.
  assert.ok(until(t, phase('drop')));
  keys = at();
  assert.ok(has(keys, /^reindeer\|left\|0\|/), 'standing');
  assert.ok(has(keys, /^sleigh\|left\|hold\|0\|0\|/));
  assert.ok(has(keys, /^santasack\|/), 'in his hands, or on its way');
  // Down: he waves, now this way, now that.
  assert.ok(until(t, phase('call')));
  const waves = new Set();
  for (let tick = 0; tick < 16; tick++) for (const k of at({ tick })) if (/^sleigh\|/.test(k)) waves.add(k);
  assert.deepEqual([...waves].sort(), ['sleigh|left|wave|0|0|light', 'sleigh|left|wave|1|0|light']);
  // Off again without it, and the sack stays on the table.
  assert.ok(until(t, (c) => c && c.phase === 'out' && c.facing === 'down' && c.sled.facing === 'down'));
  keys = at();
  assert.ok(has(keys, /^reindeer\|down\|/) && has(keys, /^sleigh\|down\|ride\|[0-3]\|0\|/));
  assert.ok(has(keys, /^santasack\|/) && !has(keys, /^teabag\|/));
  assert.ok(until(t, (c) => !c));
  keys = at();
  assert.ok(has(keys, /^santasack\|/) && !has(keys, /^(teabag|reindeer|sleigh|courier)\|/));
  assert.ok(has(at({ santa: false }), /^teabag\|/), 'the bag on other days');
});

test('drawn: up and down the room the one further down in front, the harness from the one to the other', () => {
  const t = setup();
  const r = renderer(t.layout);
  // What is painted, in order: each sprite as it lands on the canvas, and the harness.
  const order = () => {
    const out = [];
    r.drawHarness = () => out.push('harness');
    r.ctx.drawImage = (img) => {
      const k = [...r.cache.map].find(([, v]) => v === img);
      if (k && /^(reindeer|sleigh)\|/.test(k[0])) out.push(k[0].split('|').slice(0, 2).join(' '));
    };
    r.draw(frameState(t));
    delete r.drawHarness;
    delete r.ctx.drawImage;
    return out;
  };
  assert.ok(until(t, (c) => c && c.phase === 'in' && c.facing === 'up' && c.y < (t.layout.entrance.y - 3) * TILE));
  assert.deepEqual(order(), ['reindeer up', 'harness', 'sleigh up']);
  // The two lines: each from its point on the reindeer's harness to its point on the sleigh.
  const check = (tick) => {
    const c = t.office.courier;
    const calls = [];
    const colour = [];
    r.ctx.fillRect = (x, y, w, h) => (w === 1 && h === 1 ? calls.push(`${x},${y}`) : null);
    r.drawHarness(c, tick & 3);
    delete r.ctx.fillRect;
    const px = [];
    const g = { fillRect: (x, y) => px.push(`${x},${y}`), set fillStyle(v) { colour.push(v); } };
    const from = { x: Math.round(c.x - REINDEER_CENTER_X), y: Math.round(c.y + FOOT - REINDEER_FOOT_Y) };
    const to = { x: Math.round(c.sled.x - SLEIGH_CENTER_X), y: Math.round(c.sled.y + FOOT - SLEIGH_FOOT_Y) };
    const a = reindeerHitch(c.facing, tick & 3);
    const b = sleighHitch(c.sled.facing);
    assert.equal(a.length, 2);
    for (const i of [0, 1]) pxLine(g, from.x + a[i].x, from.y + a[i].y, to.x + b[i].x, to.y + b[i].y, '#000000');
    assert.deepEqual(calls, px);
    // Never longer than the two are apart (and a bit): nothing strung across the office.
    for (const i of [0, 1]) assert.ok(Math.hypot(from.x + a[i].x - to.x - b[i].x, from.y + a[i].y - to.y - b[i].y) <= SLEIGH_BEHIND + 4);
  };
  for (const tick of [0, 1]) check(tick);
  let bends = 0;
  assert.ok(until(t, (c) => {
    if (c && c.facing !== c.sled.facing) {
      bends++;
      check(0);
    }
    return c && c.phase === 'out' && c.facing === 'down' && c.sled.facing === 'down' && c.y > (c.table.y + 5) * TILE;
  }));
  assert.ok(bends > 8, 'round the bends too');
  assert.deepEqual(order(), ['sleigh down', 'harness', 'reindeer down']);
});

test('a pixel line: both ends, no gaps, whole pixels', () => {
  const px = (...a) => {
    const out = [];
    pxLine({ fillRect: (x, y, w, h) => out.push([x, y, w, h]) }, ...a, '#000000');
    return out;
  };
  assert.deepEqual(px(2, 3, 5, 3), [[2, 3, 1, 1], [3, 3, 1, 1], [4, 3, 1, 1], [5, 3, 1, 1]]);
  assert.deepEqual(px(4, 4, 4, 4), [[4, 4, 1, 1]]);
  const line = px(0, 0, -7, 12);
  assert.deepEqual([line[0], line.at(-1)], [[0, 0, 1, 1], [-7, 12, 1, 1]]);
  for (let i = 1; i < line.length; i++) assert.ok(Math.abs(line[i][0] - line[i - 1][0]) <= 1 && Math.abs(line[i][1] - line[i - 1][1]) <= 1);
});

test('the sack goes from his hands onto the table, where it then lies', () => {
  const t = setup();
  const r = renderer(t.layout);
  assert.ok(until(t, phase('drop')));
  const c = t.office.courier;
  const bags = [];
  r.drawTeaBag = (x, y, sack) => bags.push({ x, y, sack });
  const handed = (ms) => {
    bags.length = 0;
    r.drawSleigh(c, frameState(t, { now: c.at + ms }));
    assert.equal(bags.length, 1);
    assert.equal(bags[0].sack, true);
    return [bags[0].x, bags[0].y];
  };
  const hand = sleighHand('left');
  const from = [Math.round(c.sled.x - SLEIGH_CENTER_X) + hand.x, Math.round(c.sled.y + FOOT - SLEIGH_FOOT_Y) + hand.y + SANTA_SACK_H - SANTA_SACK_NECK_Y];
  const to = [c.table.x * TILE + 12, c.table.y * TILE + 9];
  assert.deepEqual(handed(0), from, 'by its neck in his hands');
  assert.deepEqual(handed(250), from, 'a moment, to be seen');
  const mid = handed(625);
  assert.ok(mid[0] < (from[0] + to[0]) / 2 && mid[0] > to[0], 'out to the side first');
  assert.ok(mid[1] > (from[1] + to[1]) / 2 && mid[1] < from[1], 'then up: not past his face');
  assert.deepEqual(handed(1000), to);
  assert.deepEqual(handed(1150), to);
  bags.length = 0;
  assert.ok(until(t, phase('call')));
  r.draw(frameState(t));
  assert.deepEqual(bags, [{ x: to[0], y: to[1], sack: true }], 'and only there');
});

test('「圣诞快乐，下午茶到啦！」 over his hat while the sleigh stands there, beside the table and not over it', () => {
  for (const at of LAYOUTS) {
    const t = setup(at);
    const r = renderer(t.layout);
    const frame = (extra) => {
      const boxes = [];
      r.canvas.texts.length = 0;
      r.bubbleFrame = (rect, ax, top) => boxes.push({ ...rect, ax, top });
      r.draw(frameState(t, extra));
      return { said: r.canvas.texts.join(''), boxes };
    };
    assert.ok(until(t, phase('in')));
    assert.doesNotMatch(frame().said, /下午茶到啦/);
    assert.ok(until(t, phase('call')));
    const c = t.office.courier;
    const { said, boxes } = frame();
    assert.match(said, /圣诞快乐，下午茶到啦！/);
    const name = `${at.style} ${at.width}`;
    const head = sleighHead('left');
    const top = Math.round(c.sled.y + FOOT - SLEIGH_FOOT_Y) + head.y;
    const [b] = boxes;
    assert.equal(b.ax, Math.round(c.sled.x - SLEIGH_CENTER_X) + head.x, `${name}: its tail at his hat`);
    assert.ok(b.ax >= b.x + 12 && b.ax <= b.x + b.w - 12);
    assert.ok(b.y + b.h < top && b.y + b.h > top - 12, `${name}: right above it`);
    const sack = { x: c.table.x * TILE + 5, y: c.table.y * TILE - 6, w: 14, h: 24 };
    assert.ok(b.x >= sack.x + sack.w || b.x + b.w <= sack.x || b.y >= sack.y + sack.h || b.y + b.h <= sack.y, `${name}: the sack stays in view`);
    assert.ok(b.x >= 0 && b.x + b.w <= t.layout.w * TILE, `${name}: all in the picture`);
    assert.match(frame({ t: makeT('en'), lang: 'en' }).said, /Ho ho ho! Tea's here!/, 'on one line in the narrow sidebar too');
  }
});

test('the decorations turned off half way: the courier, where the reindeer was', () => {
  const t = setup();
  const r = renderer(t.layout);
  assert.ok(until(t, (c) => c && c.phase === 'in' && c.facing === 'left'));
  const keys = keysOf(r, frameState(t, { santa: false }));
  assert.ok(has(keys, /^courier\|walk\|left\|/) && has(keys, /^teabag\|/));
  assert.ok(!has(keys, /^(reindeer|sleigh|santasack)\|/));
  assert.ok(until(t, phase('call')));
  r.canvas.texts.length = 0;
  r.draw(frameState(t, { santa: false }));
  assert.match(r.canvas.texts.join(''), /下午茶到啦，快来拿！/);
  // Turned on while the courier is on the way: the courier it stays.
  const w = setup({ santa: false });
  assert.ok(until(w, phase('in')));
  assert.ok(has(keysOf(renderer(w.layout), frameState(w)), /^courier\|walk\|/));
});

test('the group photo: the reindeer stands, Santa turns to the camera with the sack behind him, nothing said', () => {
  const shoot = (t) => {
    const from = renderer(t.layout);
    from.draw(frameState(t));
    const orig = Renderer.prototype.draw;
    const drawn = [];
    Renderer.prototype.draw = function (...a) {
      drawn.push(this);
      return orig.apply(this, a);
    };
    try {
      renderPhoto(new FakeCanvas(), { layout: t.layout, from, state: from.lastState, date: new Date(t.now), factor: 1 });
    } finally {
      Renderer.prototype.draw = orig;
    }
    const cam = drawn.find((x) => x !== from);
    return { keys: [...cam.cache.map.keys()].filter((k) => /^(reindeer|sleigh|courier|santasack)\|/.test(k)), said: cam.canvas.texts.join('') };
  };
  const t = setup();
  assert.ok(until(t, (c) => c && c.phase === 'in' && c.facing === 'up' && c.y < (t.layout.entrance.y - 3) * TILE));
  assert.deepEqual(shoot(t).keys.sort(), ['reindeer|up|0|light', 'sleigh|up|wave|0|1|light']);
  assert.ok(until(t, phase('drop')));
  assert.deepEqual(shoot(t).keys.sort(), ['reindeer|left|0|light', 'sleigh|left|wave|0|1|light'], 'not caught in mid-air');
  assert.ok(until(t, phase('call')));
  const { keys, said } = shoot(t);
  assert.deepEqual(keys.sort(), ['reindeer|left|0|light', 'santasack|light', 'sleigh|left|wave|0|0|light']);
  assert.doesNotMatch(said, /下午茶到啦/);
});

test('other people\'s tags and bubbles keep off the sleigh and the table while it stands there', () => {
  const t = setup();
  const r = renderer(t.layout);
  assert.ok(until(t, phase('call')));
  const c = t.office.courier;
  const bubbles = new Map([...t.office.actors.values()].map((a) => [a.id, { text: '做完了：图标切图导出好了，按尺寸放进了 icons 文件夹', kind: 'done', until: Infinity }]));
  const sled = { x: c.sled.x - 14, y: c.sled.y + FOOT - SLEIGH_H + 8, w: 28, h: SLEIGH_H - 12 };
  const deer = { x: c.x - 14, y: c.y + FOOT - REINDEER_H + 8, w: 28, h: REINDEER_H - 12 };
  const table = { x: c.table.x * TILE + 5, y: c.table.y * TILE - 6, w: 14, h: 24 };
  until(t, (k) => {
    if (!k || k.phase !== 'call') return true;
    const others = [];
    r.bubbleFrame = (rect) => others.push(rect);
    r.draw(frameState(t, { bubbles }));
    for (const q of [...others.slice(1), ...r.tagRects.values()]) for (const p of [sled, deer, table]) assert.ok(!(p.x < q.x + q.w && q.x < p.x + p.w && p.y < q.y + q.h && q.y < p.y + p.h));
    return false;
  });
});

test('an area\'s name steps back, faint, while the sleigh goes by under it; all of them plain otherwise', () => {
  const t = setup();
  const r = renderer(t.layout);
  const chips = [];
  r.chip = (x, y, w, h) => chips.push({ x, y, w, h, alpha: r.ctx.globalAlpha });
  const names = (extra) => {
    chips.length = 0;
    r.ctx.globalAlpha = 1;
    r.draw(frameState(t, extra));
    return chips.filter((q) => r.labelRects.some((l) => l.x === q.x && l.y === q.y && l.w === q.w));
  };
  const faint = (list) => list.filter((q) => q.alpha !== 1);
  // Standing by the table, right above a name: not over it, the name stays as it is.
  assert.ok(until(t, phase('call')));
  assert.ok(names().length > 3);
  assert.deepEqual(faint(names()), []);
  let seen = 0;
  until(t, (c) => {
    if (!c) return true;
    for (const q of faint(names())) {
      seen++;
      assert.ok(q.alpha > 0 && q.alpha < 0.5);
      const near = [c, c.sled].some((o) => o.x + 26 > q.x && o.x - 26 < q.x + q.w && o.y + 14 > q.y && o.y - 38 < q.y + q.h);
      assert.ok(near, 'only where the sleigh is');
    }
    assert.equal(r.ctx.globalAlpha, 1, 'and nothing after it is faint');
    return false;
  });
  assert.ok(seen > 5, `on its way out past the areas below (${seen})`);
  assert.deepEqual(faint(names()), [], 'all back once it has gone');
  // The courier passes under them as everyone does (at a width where its way out goes under a name).
  const w = setup({ santa: false, width: 72 });
  const q = renderer(w.layout);
  let under = 0;
  assert.ok(until(w, phase('out')));
  until(w, (c) => {
    if (!c) return true;
    const own = [];
    q.chip = (x, y, width, h) => own.push({ x, y, w: width, h, alpha: q.ctx.globalAlpha });
    q.ctx.globalAlpha = 1;
    q.draw(frameState(w));
    for (const l of q.labelRects) {
      const chip = own.find((k) => k.x === l.x && k.y === l.y && k.w === l.w);
      assert.equal(chip.alpha, 1);
      if (c.x + 8 > l.x && c.x - 8 < l.x + l.w && c.y + 8 > l.y && c.y - 24 < l.y + l.h) under++;
    }
    return false;
  });
  assert.ok(under > 5, `under a name now and then (${under})`);
});

// ── The demo clock (democlock.js) ──────────────────────────────────────────────────────────

test('the demo clock has Christmas Eve just before tea, after the evening and before Christmas Eve night, in both languages', () => {
  const i = DEMO_TIMES.indexOf('xmasTea');
  assert.ok(i > 0);
  assert.equal(DEMO_TIMES[i - 1], 'night');
  assert.equal(DEMO_TIMES[i + 1], 'xmas');
  const t = demoTimeAt('xmasTea', new Date(2026, 11, 15, 10).getTime());
  const d = new Date(t);
  assert.deepEqual([d.getFullYear(), d.getMonth() + 1, d.getDate(), d.getHours(), d.getMinutes(), d.getSeconds()], [2026, 12, 24, 14, 59, 50]);
  assert.ok(santaTea(true, d), 'a Santa day');
  for (const lang of ['zh-CN', 'en']) {
    const tr = makeT(lang);
    assert.match(tr('demoTime_xmasTea'), /14:59:50/, lang);
    assert.match(tr('demoTime_tea'), /14:59:50/, lang);
    const s = tr('demoTimeShort_xmasTea');
    assert.ok(s && s !== 'demoTimeShort_xmasTea', lang);
  }
});
