// The office's day: the clock (office/routines.js), people and the courier (office/behavior.js), what is drawn
// (office/render.js) and said (app.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { todayAt, lunchLeaving, lunchBack, lunchOut, lunchGroup, teaTime, teaCount, LUNCH_BACK_SLOTS, LUNCH_BACK_STEP_MS, TEA_FETCH_GAP_MS } from '../../src/office/routines.js';
import { Office, TILE, TICK_MS, desiredPlace, sameSeats } from '../../src/office/behavior.js';
import { buildLayout } from '../../src/office/layout.js';
import { buildModel } from '../../src/office/model.js';
import { demoSnapshot } from '../../src/demo/demo.js';
import { Renderer, iconFor } from '../../src/office/render.js';
import { paintLeisureIcon, paintTeaBag } from '../../src/office/sprites.js';
import { THEMES } from '../../src/office/palette.js';
import { makeT } from '../../src/shared/i18n.js';
import { App } from '../../src/app.js';
import { dayKey } from '../../src/office/cues.js';
import { TestCanvas as FakeCanvas, drawOn } from './stage.js';

const at = (h, m, s = 0) => new Date(2026, 11, 11, h, m, s).getTime();
const tileOf = (a) => ({ x: Math.floor(a.x / TILE), y: Math.floor(a.y / TILE) });
const present = (entities) => new Map([...entities].filter(([, e]) => !e.quiet));
function edit(entities, changes) {
  const out = new Map(entities);
  for (const [id, c] of Object.entries(changes)) out.set(id, { ...entities.get(id), ...c });
  return out;
}
function run(office, now, ticks, each) {
  for (let i = 0; i < ticks; i++) {
    now += TICK_MS;
    office.tick(now);
    if (each && each(now, i) === false) break;
  }
  return now;
}
/** The demo office as the page has it (routines on), opened at `open` and settled by `start`. */
function setup({ open = at(11, 59, 30), start = at(11, 59, 50), style = 'future', width = 60, reduced = false, routines = true } = {}) {
  const model = buildModel(demoSnapshot(0, open), { now: open });
  const layout = buildLayout(model.teams, width, new Map(), { style, me: true, bowl: true });
  const office = new Office(layout, { now: open, seed: 7 });
  office.routines = routines;
  office.reduced = reduced;
  office.sync(present(model.entities), open);
  const now = run(office, open, Math.round((start - open) / TICK_MS));
  return { model, layout, office, now };
}
const free = (office) => [...office.actors.values()].filter((a) => desiredPlace(a.entity) === 'rest' && a.entity.kind !== 'worker');
const busy = (office) => [...office.actors.values()].filter((a) => desiredPlace(a.entity) !== 'rest');

// ── The clock (office/routines.js) ──────────────────────────────────────────────────────────

test('the clock: set off from noon to half past, back from one o\'clock a group at a time; tea from three to half past', () => {
  assert.equal(todayAt(at(9, 30), 12 * 60), at(12, 0));
  assert.equal(todayAt(at(23, 59), 15 * 60 + 30), at(15, 30));
  assert.deepEqual([at(11, 59, 59), at(12, 0), at(12, 29, 59), at(12, 30)].map(lunchLeaving), [false, true, true, false]);
  const keys = Array.from({ length: 16 }, (_, i) => `task:t${i}`);
  const backs = keys.map((k) => lunchBack(at(12, 5), k));
  for (const b of backs) {
    assert.ok(b >= at(13, 0) && b < at(13, 0) + LUNCH_BACK_SLOTS * LUNCH_BACK_STEP_MS + 16000, new Date(b).toTimeString());
  }
  assert.ok(new Set(backs.map((b) => Math.floor((b - at(13, 0)) / LUNCH_BACK_STEP_MS))).size >= 4, 'not all together');
  assert.equal(lunchBack(at(12, 0), 'task:t1'), lunchBack(at(12, 25), 'task:t1'), 'the same all day');
  assert.notEqual(lunchBack(at(12, 0), 'task:t1') - at(13, 0), lunchBack(new Date(2026, 11, 12, 12, 0).getTime(), 'task:t1') - new Date(2026, 11, 12, 13, 0).getTime(), 'another day, another time');
  assert.deepEqual([lunchOut(at(11, 59), 'task:t1'), lunchOut(at(12, 40), 'task:t1'), lunchOut(lunchBack(at(12, 0), 'task:t1'), 'task:t1')], [false, true, false]);
  assert.deepEqual([0, 1, 2, 3, 4].map((n) => lunchGroup(n, 7)), [0, 1, 2, 3, 2]);
  for (let n = 5; n < 12; n++) for (const seed of [0, 1]) assert.ok([2, 3].includes(lunchGroup(n, seed)), `in twos and threes (${n})`);
  assert.deepEqual([at(14, 59, 59), at(15, 0), at(15, 29, 59), at(15, 30)].map(teaTime), [false, true, true, false]);
});

// ── Lunch (office/behavior.js) ──────────────────────────────────────────────────────────────

test('noon: whoever is free sets off in twos and threes, a group at a time, through the front door; busy people stay', () => {
  const { office, layout } = setup();
  let now = at(11, 59, 50);
  const everyone = free(office);
  assert.ok(everyone.length >= 6, `free people in the demo (${everyone.length})`);
  now = run(office, now, Math.round(9000 / TICK_MS));
  assert.equal(everyone.filter((a) => a.lunch).length, 0, 'not before noon');
  const groups = new Map(); // when they set off → who
  const stay = busy(office).map((a) => [a, a.target && a.target.kind, tileOf(a)]);
  now = run(office, now, Math.round(4 * 60000 / TICK_MS), (t) => {
    for (const a of everyone) {
      if (a.lunch && !a.__left) {
        a.__left = t;
        groups.set(t, (groups.get(t) || []).concat(a));
      }
    }
  });
  const sizes = [...groups.values()].map((g) => g.length);
  assert.equal(sizes.reduce((p, q) => p + q, 0), everyone.length, 'everyone free went');
  assert.ok(sizes.slice(0, -1).every((n) => n === 2 || n === 3), `in twos and threes (${sizes})`);
  const times = [...groups.keys()].sort((p, q) => p - q);
  assert.ok(times[0] >= at(12, 0) && times[0] < at(12, 0) + 1000, 'the first at noon');
  for (let i = 1; i < times.length; i++) assert.ok(times[i] - times[i - 1] >= 15000, 'a group at a time');
  for (const g of groups.values()) assert.equal(new Set(g.map((a) => a.lunch.back)).size, 1, 'a group comes back together');
  assert.ok(new Set([...groups.values()].map((g) => g[0].lunch.back)).size >= 2, 'groups at different times');
  for (const a of everyone) {
    assert.equal(a.mode, 'out', a.id);
    assert.deepEqual(tileOf(a), layout.entrance, 'by the front door');
  }
  for (const [a, kind, tile] of stay) {
    assert.ok(!a.lunch, `${a.id} is busy`);
    if (kind === 'desk') assert.deepEqual(tileOf(a), tile, `${a.id} did not move`);
  }
});

test('back from one o\'clock a group at a time, in through the front door; work brings someone straight back on foot', () => {
  const { office, model, layout } = setup();
  let now = run(office, at(11, 59, 50), Math.round(4 * 60000 / TICK_MS));
  const out = free(office);
  assert.ok(out.every((a) => a.mode === 'out'));
  const one = out.find((a) => a.entity.kind === 'task');
  const id = one.id;
  office.sync(present(edit(model.entities, { [id]: { status: 'awaiting', lastActivityAt: now } })), now);
  assert.equal(one.mode, 'out', 'not put at the desk');
  now = run(office, now, 2);
  assert.equal(one.lunch, null, 'lunch is over for them');
  assert.notEqual(one.mode, 'out', 'in the office again');
  assert.deepEqual(tileOf(one), layout.entrance, 'coming in through the door');
  now = run(office, now, 800, () => one.mode !== 'sitting' && !(one.target && one.target.kind === 'queue' && one.mode === 'standing'));
  assert.ok(one.mode === 'sitting' || one.mode === 'standing', `at work (${one.mode})`);
  now = at(12, 59, 30);
  office.tick(now);
  const back = new Map();
  now = run(office, now, Math.round(7 * 60000 / TICK_MS), (t) => {
    for (const a of out) if (a !== one && a.mode !== 'out' && !back.has(a.id)) back.set(a.id, t);
  });
  assert.equal(back.size, out.length - 1, 'everyone is back');
  const times = [...back.values()];
  assert.ok(Math.min(...times) >= at(13, 0), 'from one o\'clock');
  assert.ok(new Set(times).size >= 2, 'not all together');
  assert.ok(out.every((a) => a === one || a.mode !== 'out'));
  assert.ok(out.every((a) => !a.lunch && a.lunchDay), 'one lunch a day');
  now = run(office, now, 50);
  assert.ok(!free(office).some((a) => a.lunch));
});

test('whoever has just stopped sits at their desk first: no lunch, and no cup of tea, before that is over', () => {
  for (const [open, start, took] of [[at(11, 59, 30), at(11, 59, 50), (a) => a.lunch], [at(14, 59, 30), at(14, 59, 50), (a) => a.teaRun || a.cup]]) {
    const { office, model } = setup({ open, start });
    office.stayMs = 5 * 60000;
    const stopped = Object.fromEntries(busy(office).filter((a) => a.entity.kind === 'task' && a.entity.status === 'running').map((a) => [a.id, { status: 'done', lastActivityAt: start }]));
    const ids = Object.keys(stopped);
    assert.ok(ids.length > 3);
    office.sync(present(edit(model.entities, stopped)), start);
    const seen = new Set();
    const look = () => { for (const id of ids) if (took(office.actors.get(id))) seen.add(id); };
    let now = run(office, start, Math.round(4.9 * 60000 / TICK_MS), look);
    assert.equal(seen.size, 0, 'nobody yet');
    assert.ok(ids.every((id) => office.actors.get(id).mode === 'sitting'));
    now = run(office, now, Math.round(8 * 60000 / TICK_MS), look);
    assert.ok(seen.size > 1, `then as anybody else (${seen.size} of ${ids.length})`);
  }
});

test('opened during lunch: whoever is free is out already (nobody walks for it); opened after, everyone is in', () => {
  const { office, layout } = setup({ open: at(12, 20), start: at(12, 20, 8) });
  const everyone = free(office);
  assert.ok(everyone.every((a) => a.mode === 'out' && a.lunch), 'out');
  assert.ok(everyone.every((a) => a.lunch.back >= at(13, 0)));
  const later = setup({ open: at(13, 10), start: at(13, 10, 8) });
  assert.ok(free(later.office).every((a) => a.mode !== 'out' && !a.lunch));
  // The clock jumping into lunch (a page hidden a while, a demo time).
  const jump = setup({ open: at(10, 0), start: at(10, 0, 8) });
  jump.office.tick(at(12, 50));
  assert.ok(free(jump.office).every((a) => a.mode === 'out'), 'out at once');
  assert.deepEqual(free(jump.office).map((a) => tileOf(a)), free(jump.office).map(() => layout.entrance));
});

test('reduced motion: nobody walks for it; out and back in at their times', () => {
  const { office } = setup({ reduced: true });
  const everyone = free(office);
  let walked = false;
  let now = run(office, at(11, 59, 50), Math.round(4 * 60000 / TICK_MS), () => {
    walked = walked || everyone.some((a) => a.mode === 'walking');
  });
  assert.ok(everyone.every((a) => a.mode === 'out'));
  now = at(13, 6);
  office.tick(now);
  now = run(office, now, 40, () => {
    walked = walked || everyone.some((a) => a.mode === 'walking');
  });
  assert.ok(everyone.every((a) => a.mode === 'activity' || a.mode === 'standing'), 'back on a break');
  assert.equal(walked, false);
});

test('off unless the page turns it on: an office of its own keeps to what it always did at noon and at three', () => {
  const { office } = setup({ routines: false });
  run(office, at(11, 59, 50), Math.round(3 * 60000 / TICK_MS));
  assert.ok(free(office).every((a) => !a.lunch && a.mode !== 'out'));
  office.tick(at(15, 0));
  run(office, at(15, 0), 200);
  assert.deepEqual([office.courier, office.tea], [null, null]);
});

// ── Afternoon tea ────────────────────────────────────────────────────────────────────────────

test('three o\'clock: the courier brings the bag in through the front door, puts it on the lounge table and goes', () => {
  const { office, layout } = setup({ open: at(14, 59, 30), start: at(14, 59, 50) });
  let now = at(14, 59, 50);
  now = run(office, now, Math.round(10000 / TICK_MS));
  const c = office.courier;
  assert.ok(c, 'here at three');
  assert.ok(c.carry);
  assert.ok(Math.abs(tileOf(c).y - layout.entrance.y) <= 1, 'in through the front door');
  const table = layout.furniture.find((f) => f.x === c.table.x && f.y === c.table.y);
  assert.equal(table.type, 'coffeeTable');
  const cat = office.cat.zone;
  assert.ok(table.x >= cat.x && table.x < cat.x + cat.w && table.y >= cat.y && table.y < cat.y + cat.h, 'in the lounge with the cat');
  let dropped = 0;
  now = run(office, now, 1200, (t) => {
    if (office.tea && !dropped) {
      dropped = t;
      assert.deepEqual(tileOf(office.courier), { x: c.stand.x, y: c.stand.y }, 'by the table');
    }
    return office.courier != null;
  });
  assert.ok(dropped && dropped < at(15, 1), 'the bag is down within a minute');
  assert.equal(office.courier, null, 'and gone');
  assert.deepEqual([office.tea.x, office.tea.y], [table.x, table.y]);
  office.tick(at(15, 30));
  assert.equal(office.tea, null);
});

test('afternoon tea is staggered for seventy percent of free staff; busy people stay put', () => {
  const { office } = setup({ open: at(15, 5), start: at(15, 5) });
  let now = run(office, at(15, 5), 1);
  assert.ok(office.tea, 'opened at five past: the bag is there already');
  assert.equal(office.courier, null, 'nobody bringing it');
  const everyone = free(office);
  const stay = busy(office).filter((a) => a.mode === 'sitting').map((a) => [a, tileOf(a)]);
  const went = new Map();
  let fetched = 0;
  now = run(office, now, Math.round(90000 / TICK_MS), (t) => {
    for (const a of everyone) {
      if (a.teaRun && !went.has(a.id)) went.set(a.id, t);
      if (a.target && a.target.kind === 'tea' && a.mode === 'standing') fetched++;
    }
  });
  assert.equal(went.size, Math.round(everyone.length * 0.7));
  const idle = everyone.filter(a => a.entity.status === 'idle');
  assert.equal(idle.filter(a => went.has(a.id)).length, Math.round(idle.length * 0.7));
  const times = [...went.values()].sort((p, q) => p - q);
  for (let i = 1; i < times.length; i++) assert.ok(times[i] - times[i - 1] >= TEA_FETCH_GAP_MS - TICK_MS, 'one after another');
  assert.ok(fetched > 0, 'at the table for the cup');
  const drinking = everyone.filter((a) => a.cup && a.mode === 'activity');
  assert.ok(drinking.length >= 2, `drinking (${drinking.length})`);
  for (const a of drinking) assert.equal(office.shownActivity(a), 'milktea');
  for (const [a, tile] of stay) assert.deepEqual(tileOf(a), tile, `${a.id} stayed at work`);
  assert.ok(!busy(office).some((a) => a.cup || a.teaRun));
  // A marker that matters more (a result not read yet) comes before the cup.
  const a = drinking.find((x) => x.entity.status === 'idle');
  assert.deepEqual(iconFor(a, now, office.shownActivity(a)), { kind: 'leisure', phase: 'milktea' });
  const unread = drinking.find((x) => x.entity.status === 'done' && x.entity.unread);
  if (unread) assert.deepEqual(iconFor(unread, now, office.shownActivity(unread)), { kind: 'done' });
});

test('afternoon tea lasts one to two minutes from sitting down, with no refill after it ends', () => {
  assert.deepEqual([0, 1, 2, 3, 4, 5, 10, 20].map(teaCount), [0, 1, 1, 2, 3, 4, 7, 14]);
  assert.equal(makeT('zh-CN')('activity_milktea'), '喝下午茶');
  assert.equal(makeT('en')('activity_milktea'), 'having afternoon tea');
  const start = at(15, 5);
  for (const reduced of [false, true]) {
    const { office } = setup({ open: start, start, reduced });
    const group = [...office.actors.values()].filter(a => a.entity.kind === 'task').slice(0, 10);
    assert.equal(group.length, 10);
    for (const a of office.actors.values()) a.entity = { ...a.entity, status: group.includes(a) ? 'idle' : 'running' };
    const ends = new Map();
    run(office, start, 210000 / TICK_MS, now => {
      for (const a of group) {
        if (office.shownActivity(a) !== 'milktea') continue;
        if (!ends.has(a.id)) {
          const duration = a.cup.until - now;
          assert.ok(duration >= 60000 && duration <= 120000, String(duration));
          ends.set(a.id, a.cup.until);
        }
        assert.equal(a.cup.until, ends.get(a.id));
      }
    });
    assert.equal(ends.size, 7);
    assert.equal(office.teaGuests.size, 7);
    assert.ok(group.every(a => !a.cup && !a.teaRun));
  }
});

test('new work immediately ends afternoon tea and returning to rest does not issue a second cup', () => {
  const start = at(15, 6);
  const { office, model } = setup({ open: start, start });
  const now = run(office, start, 45000 / TICK_MS);
  const person = free(office).find(a => office.shownActivity(a) === 'milktea');
  assert.ok(person);
  office.sync(present(edit(model.entities, { [person.id]: { status: 'running' } })), now);
  office.tick(now + TICK_MS);
  assert.ok(!person.cup && !person.teaRun);
  office.sync(present(model.entities), now + TICK_MS);
  run(office, now + TICK_MS, 200, () => { assert.ok(!person.cup && !person.teaRun); });
});

test('the cat comes over once to look at the bag; with reduced motion the bag is just there', () => {
  const { office } = setup({ open: at(14, 59, 30), start: at(14, 59, 50) });
  const c = office.cat;
  let now = run(office, at(14, 59, 50), 1200, () => !office.tea);
  now = run(office, now, 400, () => !(c.mode === 'sit' && c.teaSeen === office.tea.at && !c.path));
  const t = office.tea;
  assert.equal(c.teaSeen, t.at);
  assert.ok(t.sides.some((s) => s.x === tileOf(c).x && s.y === tileOf(c).y), 'beside the table');
  const r = setup({ open: at(14, 59, 30), start: at(14, 59, 50), reduced: true });
  run(r.office, at(14, 59, 50), Math.round(15000 / TICK_MS));
  assert.equal(r.office.courier, null);
  assert.ok(r.office.tea, 'the bag is there');
});

// ── A taller window, a new floor plan (sameSeats / extendFloor) ───────────────────────────────

test('a taller window during lunch and tea: nobody is stuck; out, on the way out, coming back and the courier use the new door', () => {
  const { office, model, layout } = setup();
  let now = run(office, at(11, 59, 50), Math.round(35000 / TICK_MS));
  const leaving = free(office).filter((a) => a.lunch && a.mode !== 'out');
  const outside = free(office).filter((a) => a.mode === 'out');
  assert.ok(leaving.length && outside.length, `some out (${outside.length}), some on their way (${leaving.length})`);
  const tall = buildLayout(model.teams, 60, new Map(), { style: 'future', me: true, bowl: true, minHeight: layout.h + 8 });
  assert.ok(sameSeats(layout, tall) && tall.entrance.y > layout.entrance.y, 'the same office, its door lower');
  office.extendFloor(tall);
  for (const a of outside) assert.deepEqual(tileOf(a), tall.entrance, 'out: by the new door');
  now = run(office, now, Math.round(4 * 60000 / TICK_MS));
  for (const a of free(office)) {
    assert.equal(a.mode, 'out', `${a.id} got out`);
    assert.deepEqual(tileOf(a), tall.entrance);
  }
  now = at(13, 1, 10);
  office.tick(now);
  now = run(office, now, 30);
  const walking = free(office).filter((a) => a.mode === 'walking');
  assert.ok(walking.length, 'some on their way in');
  office.extendFloor(layout);
  const reached = new Set();
  now = run(office, now, Math.round(5 * 60000 / TICK_MS), () => {
    for (const a of free(office)) if (a.mode === 'activity') reached.add(a.id);
  });
  for (const a of free(office)) assert.ok(reached.has(a.id), `${a.id} got back to a break (${a.mode})`);
  const t = setup({ open: at(14, 59, 30), start: at(14, 59, 50) });
  now = run(t.office, at(14, 59, 50), Math.round(14000 / TICK_MS));
  assert.equal(t.office.courier && t.office.courier.phase, 'in');
  t.office.extendFloor(buildLayout(t.model.teams, 60, new Map(), { style: 'future', me: true, bowl: true, minHeight: t.layout.h + 8 }));
  now = run(t.office, now, 1200, () => t.office.courier != null);
  assert.equal(t.office.courier, null, 'it got there and out again');
  assert.ok(t.office.tea);
});

test('a new floor plan: whoever is out stays out (by the new door); the bag goes on the new plan\'s table', () => {
  const { office, model } = setup();
  run(office, at(11, 59, 50), Math.round(4 * 60000 / TICK_MS));
  const wide = buildLayout(model.teams, 90, new Map(), { style: 'future', me: true, bowl: true });
  office.setLayout(wide);
  for (const a of free(office)) {
    assert.equal(a.mode, 'out');
    assert.deepEqual(tileOf(a), wide.entrance);
  }
  const t = setup({ open: at(15, 5), start: at(15, 5, 8) });
  const rooms = buildLayout(t.model.teams, 60, new Map(), { style: 'rooms', me: true, bowl: true });
  t.office.setLayout(rooms);
  const table = rooms.furniture.find((f) => f.x === t.office.tea.x && f.y === t.office.tea.y);
  assert.ok(table && (table.type === 'coffeeTable' || table.type === 'highTable'));
});

// ── Drawn and said (office/render.js, app.js) ─────────────────────────────────────────────────

drawOn(FakeCanvas);

test('drawn: nobody who is out, a 午饭中 sign on their desk; the courier with the bag; the bag on the table; a cup or a smile', () => {
  const { office, model, layout } = setup();
  run(office, at(11, 59, 50), Math.round(4 * 60000 / TICK_MS));
  const r = new Renderer(new FakeCanvas());
  r.setTheme(THEMES.light);
  r.setLayout(layout);
  r.resize(layout, 1, 1);
  for (const [lang, sign] of [['zh-CN', '午饭中'], ['en', 'At lunch']]) {
    const texts = [];
    const state = { reduced: false, office, model, tick: 3, now: at(12, 5), bubbles: new Map(), t: makeT(lang), lang: lang === 'en' ? 'en' : 'zh', board: null };
    const real = r.ctx;
    r.ctx = new Proxy(real, { get: (t, k) => (k === 'fillText' ? (s) => texts.push(s) : t[k]), set: (t, k, v) => ((t[k] = v), true) });
    r.draw(state);
    r.ctx = real;
    const out = free(office);
    assert.equal(texts.filter((s) => s === sign).length, out.filter((a) => layout.desks.has(a.id)).length, `${lang}: a sign each`);
    for (const a of out) {
      assert.ok(!r.hits.some((h) => h.id === a.id), 'not drawn');
      assert.deepEqual([a.screenX, a.iconRect, a.spriteRect], [null, null, null], 'nothing of theirs to point at');
    }
  }
  const t = setup({ open: at(14, 59, 30), start: at(14, 59, 50) });
  run(t.office, at(14, 59, 50), Math.round(14000 / TICK_MS));
  const keys = [];
  const get = r.cache.get.bind(r.cache);
  r.cache.get = (k, make) => (keys.push(k), get(k, make));
  r.setLayout(t.layout);
  r.draw({ reduced: false, office: t.office, model: t.model, tick: 5, now: at(15, 0, 4), bubbles: new Map(), t: makeT('zh-CN'), lang: 'zh', board: null });
  assert.ok(keys.some((k) => /^courier\|walk\|/.test(k)), 'the courier walking');
  assert.ok(keys.some((k) => /^teabag\|/.test(k)), 'with the bag');
  assert.ok(paintTeaBag(THEMES.light).data.some((v, i) => i % 4 === 3 && v));
  assert.notDeepEqual([...paintLeisureIcon('milktea', THEMES.light).data], [...paintLeisureIcon('smile', THEMES.light).data]);
});

test('said: out for lunch on the hover card and the side panel, both languages; shown by their desk', () => {
  const { office, model } = setup();
  run(office, at(11, 59, 50), Math.round(4 * 60000 / TICK_MS));
  const a = free(office).find((x) => x.entity.kind === 'task');
  const e = model.entities.get(a.id);
  for (const [lang, line] of [['zh-CN', '出去吃午饭了，1 点左右回来'], ['en', 'Out for lunch, back around 1 pm']]) {
    const ctx = { t: makeT(lang), model, office, prefs: { style: 'future' }, _l: () => (lang === 'en' ? 'en' : 'zh'), _breakActivity: () => null, _teamTitle: App.prototype._teamTitle };
    assert.ok(App.prototype._cardHtml.call(ctx, e).includes(line), `${lang}: card`);
  }
  const app = new App({ mode: 'standalone' });
  app.office = office;
  app.renderer = { quietBox: (id) => ({ x: 1, y: 2, w: 3, h: 4, id }), quietAnchor: () => ({ x: 9, y: 9 }), personRect: () => null, screenPos: () => null };
  assert.deepEqual(app._focusOf(a.id), { box: { x: 1, y: 2, w: 3, h: 4, id: a.id }, anchor: { x: 9, y: 9 } }, 'their desk');
});

test('a taller window just as the courier sets off, or as it leaves: it still gets there, and goes out by the new door', () => {
  const t = setup({ open: at(14, 59, 30), start: at(14, 59, 59) });
  let now = at(15, 0);
  t.office.tick(now);
  assert.equal(t.office.courier && t.office.courier.phase, 'plan', 'its way being searched for');
  const tall = buildLayout(t.model.teams, 60, new Map(), { style: 'future', me: true, bowl: true, minHeight: t.layout.h + 8 });
  t.office.extendFloor(tall);
  now = run(t.office, now, 1200, () => !t.office.tea);
  assert.ok(t.office.tea, 'the bag is down');
  now = run(t.office, now, 400, () => !(t.office.courier && t.office.courier.phase === 'out'));
  const c = t.office.courier;
  assert.equal(c && c.phase, 'out');
  t.office.extendFloor(buildLayout(t.model.teams, 60, new Map(), { style: 'future', me: true, bowl: true, minHeight: tall.h + 6 }));
  const door = t.office.layout.entrance;
  let last = null;
  run(t.office, now, 1200, () => {
    if (t.office.courier) last = tileOf(t.office.courier);
    return t.office.courier != null;
  });
  assert.equal(t.office.courier, null);
  assert.deepEqual(last, door, 'out by the door where it is now');
});

test('a new colleague walks in during lunch: whoever is in the office claps, those out stay out and come back at their time', () => {
  const { office } = setup();
  let now = run(office, at(11, 59, 50), Math.round(4 * 60000 / TICK_MS));
  const out = free(office).filter((a) => a.mode === 'out');
  assert.ok(out.length >= 2);
  const backs = out.map((a) => a.lunch.back);
  // Someone free at the lunch hour who stayed in, and a newcomer at the door.
  const stay = out[0];
  Object.assign(stay, { lunch: null, lunchDay: dayKey(now) }); // had lunch today: stays in
  now = run(office, now, 400, () => stay.mode !== 'activity');
  const newcomer = busy(office).find((a) => a.mode === 'sitting');
  office._welcome(newcomer, now);
  assert.equal(stay.moment && stay.moment.kind, 'clap', 'in the office: claps');
  for (const a of out.slice(1)) assert.ok(!(a.moment && a.moment.kind === 'clap'), `${a.id} is out: no clapping`);
  now = run(office, now, 40);
  out.slice(1).forEach((a, i) => {
    assert.equal(a.mode, 'out', `${a.id} still out`);
    assert.equal(a.lunch.back, backs[i + 1], 'back at their own time');
  });
  // Only work ends lunch, not a moment held where they are.
  const one = out[1];
  one.holdUntil = now + 5000;
  now = run(office, now, 2);
  assert.ok(one.lunch, 'still at lunch');
  now = run(office, now, 60);
  assert.equal(one.mode, 'out', 'and still out after it');
});
