// The office's little scenes: someone kept waiting waves, then the cat lies down on their keyboard; a stretch and confetti for work done as
// you watch, smoke for work that fails; a buddy carries a file to the task it sends and the result comes back.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { WAVE_AFTER_MS, CAT_AFTER_MS, MOMENT_MS, ERRAND_MAX_MS, DROP_MS, HANDED_FRESH_MS, waitedMs, waitedLong, longestWaiter, momentFor, bringsFile, broughtMore, returnsResult } from '../../src/office/cues.js';
import { Office, TILE, TICK_MS, CAT_HOP_MS, sameSeats } from '../../src/office/behavior.js';
import { buildLayout } from '../../src/office/layout.js';
import { buildModel } from '../../src/office/model.js';
import { demoSnapshot } from '../../src/demo/demo.js';
import { TILE_BLOCKED } from '../../src/office/path.js';
import { Renderer, cueOf } from '../../src/office/render.js';
import { paintCharacter, PixelBuffer, CHAR_W, CHAR_H } from '../../src/office/sprites.js';
import { SLOTS, STAND, SLOT_COUNT } from '../../src/looks/custom.js';
import { THEMES, lookFor } from '../../src/office/palette.js';
import { makeT } from '../../src/shared/i18n.js';
import { App } from '../../src/app.js';
import { TestCanvas as FakeCanvas, drawOn } from './stage.js';

const NOW = 1_800_000_000_000;
const MIN = 60000;

// ── The rules (office/cues.js) ──────────────────────────────────────────────────────────────

test('waiting: how long, measured as the hover card does, and the two thresholds in one place', () => {
  assert.equal(WAVE_AFTER_MS, 10 * MIN);
  assert.equal(CAT_AFTER_MS, 30 * MIN);
  const e = (status, ago) => ({ id: 'x', status, lastActivityAt: ago == null ? 0 : NOW - ago });
  assert.equal(waitedMs(e('awaiting', 12 * MIN), NOW), 12 * MIN);
  assert.equal(waitedMs(e('running', 12 * MIN), NOW), 0, 'only while waiting for you');
  assert.equal(waitedMs(e('error', 50 * MIN), NOW), 0, 'an error is not a question');
  assert.equal(waitedMs(e('awaiting', null), NOW), 0, 'unknown: not taken as long');
  assert.equal(waitedMs(e('awaiting', -5000), NOW), 0, 'a clock running ahead');
  assert.equal(waitedLong(e('awaiting', WAVE_AFTER_MS - 1), NOW), false);
  assert.equal(waitedLong(e('awaiting', WAVE_AFTER_MS), NOW), true);
  assert.equal(waitedLong(e('awaiting', CAT_AFTER_MS - 1), NOW, CAT_AFTER_MS), false);
  assert.equal(waitedLong(e('awaiting', CAT_AFTER_MS), NOW, CAT_AFTER_MS), true);
  assert.equal(waitedLong(e('idle', 2 * CAT_AFTER_MS), NOW, 0), false, 'not waiting at all');
});

test('the longest wait: half an hour or more, the longest of several, steady on a tie, with a filter', () => {
  const w = (id, ago, status = 'awaiting') => ({ id, status, lastActivityAt: NOW - ago });
  assert.equal(longestWaiter([w('a', 29 * MIN), w('b', 12 * MIN)], NOW), null, 'nobody yet');
  assert.equal(longestWaiter([w('a', 31 * MIN), w('b', 45 * MIN), w('c', 33 * MIN)], NOW).id, 'b');
  assert.equal(longestWaiter([w('b', 40 * MIN), w('a', 40 * MIN)], NOW).id, 'a', 'equal waits: by id');
  assert.equal(longestWaiter([w('a', 50 * MIN, 'running'), w('b', 31 * MIN)], NOW).id, 'b', 'only people waiting for you');
  assert.equal(longestWaiter([w('a', 50 * MIN), w('b', 31 * MIN)], NOW, CAT_AFTER_MS, (e) => e.id !== 'a').id, 'b', 'only those kept');
  assert.equal(longestWaiter([w('a', 11 * MIN)], NOW, WAVE_AFTER_MS).id, 'a', 'any threshold');
  assert.equal(longestWaiter(new Map([['a', w('a', 35 * MIN)]]).values(), NOW).id, 'a', 'any iterable');
  assert.equal(longestWaiter(null, NOW), null);
});

test('a status change plays a cheer when work is done, a fuss when it fails, and nothing else', () => {
  assert.equal(momentFor('running', 'done'), 'cheer');
  assert.equal(momentFor('awaiting', 'done'), 'cheer');
  assert.equal(momentFor('idle', 'done'), 'cheer', 'a buddy with a fresh reply');
  assert.equal(momentFor('running', 'error'), 'fuss');
  assert.equal(momentFor('done', 'error'), 'fuss');
  assert.equal(momentFor('done', 'done'), null, 'no change');
  assert.equal(momentFor(null, 'done'), null, 'nothing before: not seen happening');
  assert.equal(momentFor('offline', 'done'), null, 'a computer waking up has not finished anything');
  assert.equal(momentFor('running', 'awaiting'), null);
  assert.equal(momentFor('error', 'running'), null);
  assert.ok(MOMENT_MS >= 1000 && MOMENT_MS <= 2000, 'one to two seconds');
});

test('files: for work a buddy sends (not their own, not a helper), and the result back when it is done', () => {
  const sent = { id: 'task:t', kind: 'task', status: 'running', delegatedById: 'b' };
  assert.equal(bringsFile(sent), true);
  assert.equal(bringsFile({ ...sent, status: 'awaiting' }), true);
  assert.equal(bringsFile({ ...sent, status: 'done' }), false, 'arriving finished: nothing to bring');
  assert.equal(bringsFile({ ...sent, delegatedById: null }), false, "the owner's own work");
  assert.equal(bringsFile({ ...sent, kind: 'worker' }), false);
  assert.equal(bringsFile({ ...sent, kind: 'companion' }), false);
  assert.equal(returnsResult('running', { ...sent, status: 'done' }), true);
  assert.equal(returnsResult('done', { ...sent, status: 'done' }), false, 'once per finish');
  assert.equal(returnsResult('offline', { ...sent, status: 'done' }), false);
  assert.equal(returnsResult('running', { ...sent, status: 'done', delegatedById: null }), false);
});

// ── In the office (office/behavior.js) ──────────────────────────────────────────────────────

/** The demo office as the page sets it up: nobody at a quiet desk. */
function setup({ style = 'future', width = 60, t = 0 } = {}) {
  const model = buildModel(demoSnapshot(t, NOW), { now: NOW });
  const layout = buildLayout(model.teams, width, new Map(), { style });
  const office = new Office(layout, { now: NOW, seed: 7 });
  office.sync(present(model.entities), NOW);
  return { model, layout, office };
}
const present = (entities) => new Map([...entities].filter(([, e]) => !e.quiet));
const tileOf = (a) => ({ x: Math.floor(a.x / TILE), y: Math.floor(a.y / TILE) });
const near = (p, q) => Math.abs(p.x - q.x) + Math.abs(p.y - q.y) === 1;
/** Entities with some changed: { id: { ...fields } }. */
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

test('done as you watch: a stretch where they sit, with confetti, once; then off to the lounge', () => {
  const { model, office } = setup();
  let now = NOW + 10000; // past the first seconds
  office.tick(now);
  const id = 'task:demo-t10';
  const a = office.actors.get(id);
  assert.equal(a.mode, 'sitting');
  const done = edit(model.entities, { [id]: { status: 'done' } });
  office.sync(present(done), now);
  assert.deepEqual([a.moment.kind, a.moment.until - now], ['cheer', MOMENT_MS]);
  const m = a.moment;
  now = run(office, now, MOMENT_MS / TICK_MS - 1, () => assert.equal(a.mode, 'sitting', 'stays at the desk for the stretch'));
  office.sync(present(done), now);
  assert.equal(a.moment, m, 'the same status again plays nothing new');
  let rested = false;
  run(office, now, 1200, () => !(rested = a.mode === 'activity'));
  assert.ok(rested, 'then on to the lounge');
  assert.equal(a.moment, null, 'and the moment is over');
});

test('what was already done or failed when the office opened plays nothing, nor do changes in the first seconds', () => {
  const { model, office } = setup();
  for (const a of office.actors.values()) assert.equal(a.moment || null, null, a.id);
  const now = NOW + 2000; // still settling in
  office.sync(present(edit(model.entities, { 'task:demo-t10': { status: 'done' }, 'task:demo-t2': { status: 'error' } })), now);
  assert.equal(office.actors.get('task:demo-t10').moment, null);
  assert.equal(office.actors.get('task:demo-t2').moment, null);
});

test('failed as you watch: a fuss at their desk at once (smoke from the monitor, a scratch of the head)', () => {
  const { model, layout, office } = setup();
  let now = NOW + 10000;
  office.tick(now);
  const id = 'task:demo-t9'; // idle in the lounge
  const a = office.actors.get(id);
  assert.equal(a.mode, 'activity');
  office.sync(present(edit(model.entities, { [id]: { status: 'error' } })), now);
  assert.equal(a.moment.kind, 'fuss');
  assert.equal(a.mode, 'sitting');
  assert.deepEqual(tileOf(a), layout.desks.get(id).seat);
  run(office, now, MOMENT_MS / TICK_MS + 1);
  assert.equal(a.moment, null, 'over within MOMENT_MS');
});

test('with reduced motion: no moments and no errands', () => {
  const { model, office } = setup();
  office.reduced = true;
  const now = NOW + 10000;
  office.tick(now);
  office.sync(present(edit(model.entities, { 'task:demo-t10': { status: 'done' }, 'task:demo-t16': { status: 'running', quiet: false } })), now);
  assert.equal(office.actors.get('task:demo-t10').moment, null);
  assert.ok(!office.actors.get('companion:demo-buddy-apricot').errands);
});

test('the cat and a half-hour wait: it runs to their keyboard, through the office, and goes home when it is over', () => {
  for (const style of ['future', 'classic', 'rooms']) {
    const { model, layout, office } = setup({ style });
    let now = NOW + 10000;
    office.tick(now);
    const c = office.cat;
    const id = 'task:demo-t3';
    const seat = layout.desks.get(id).seat;
    const waiting = present(edit(model.entities, { [id]: { status: 'awaiting', lastActivityAt: now - 31 * MIN } }));
    office.sync(waiting, now);
    assert.equal(office.catWaiter(now).id, id);
    let left = false;
    now = run(office, now, 900, () => {
      const t = tileOf(c);
      assert.notEqual(layout.grid.get(t.x, t.y), TILE_BLOCKED, `${style}: the cat walked into furniture at ${t.x},${t.y}`);
      const z = c.zone;
      if (!(t.x >= z.x && t.x < z.x + z.w && t.y >= z.y && t.y < z.y + z.h)) left = true;
      return !(c.visit && c.visit.phase === 'on');
    });
    assert.equal(c.visit && c.visit.phase, 'on', `${style}: on the keyboard`);
    assert.equal(c.visit.id, id);
    assert.ok(left, `${style}: it left its lounge for this`);
    assert.ok(near(c.visit.base, seat), `${style}: it jumped up from beside the chair`);
    office.sync(present(edit(model.entities, { [id]: { status: 'running' } })), now);
    now = run(office, now, 1500, () => c.visit != null);
    assert.equal(c.visit, null, `${style}: home`);
    assert.deepEqual([c.mode, c.where], ['sleep', 'bed']);
    assert.deepEqual(tileOf(c), c.home);
  }
});

test('the cat goes to whoever has waited longest, and moves on when someone has waited longer', () => {
  const { model, office } = setup();
  let now = NOW + 10000;
  office.tick(now);
  const c = office.cat;
  const longest = () => run(office, now, 900, () => !(c.visit && c.visit.phase === 'on'));
  office.sync(present(edit(model.entities, {
    'task:demo-t3': { status: 'awaiting', lastActivityAt: now - 31 * MIN },
    'session:demo-s4': { status: 'awaiting', lastActivityAt: now - 45 * MIN },
    'task:demo-t9': { status: 'awaiting', lastActivityAt: now - 20 * MIN }, // waves, no cat
  })), now);
  now = longest();
  assert.equal(c.visit.id, 'session:demo-s4');
  office.sync(present(edit(model.entities, {
    'task:demo-t3': { status: 'awaiting', lastActivityAt: now - 31 * MIN },
    'session:demo-s4': { status: 'running' },
  })), now);
  now = run(office, now, 900, () => !(c.visit && c.visit.phase === 'on' && c.visit.id === 'task:demo-t3'));
  assert.equal(c.visit.id, 'task:demo-t3', 'straight on to the next one');
});

test('the cat goes to the keyboard whether or not they are at their desk', () => {
  const { model, layout, office } = setup();
  let now = NOW + 10000;
  office.tick(now);
  const id = 'task:demo-t3';
  office.sync(present(edit(model.entities, { [id]: { status: 'awaiting', lastActivityAt: now - 40 * MIN } })), now);
  const a = office.actors.get(id);
  // Somewhere else (say, at the owner's door): the desk is where the cat goes.
  Object.assign(a, { mode: 'standing', target: { kind: 'queue', x: 2, y: 2 }, x: 2 * TILE + TILE / 2, y: 2 * TILE + TILE / 2 });
  run(office, now, 900, () => !(office.cat.visit && office.cat.visit.phase === 'on'));
  assert.equal(office.cat.visit.id, id);
  assert.ok(near(office.cat.visit.base, layout.desks.get(id).seat));
});

test('when the office opens on a long wait (or with reduced motion) the cat is already on the keyboard', () => {
  const { office } = setup({ t: 5000 }); // the demo: 照片按日期归档 has waited 34 minutes
  office.tick(NOW + TICK_MS);
  assert.deepEqual([office.cat.visit.phase, office.cat.visit.id], ['on', 'session:demo-s4']);
  const reduced = setup({ t: 5000 }).office;
  reduced.reduced = true;
  reduced.tick(NOW + 20000);
  assert.deepEqual([reduced.cat.visit.phase, reduced.cat.visit.id], ['on', 'session:demo-s4']);
});

test('a click on the cat while it waits on someone\'s keyboard: it does not wander off', () => {
  const { office } = setup({ t: 5000 });
  office.tick(NOW + TICK_MS);
  office.catMeow(NOW + 200);
  assert.equal(office.cat.visit.phase, 'on');
});

test('a buddy sends work: walks it a file, puts it down beside the desk, goes back; never through furniture', () => {
  const { model, layout, office } = setup();
  let now = NOW + 10000;
  office.tick(now);
  const buddy = office.actors.get('companion:demo-buddy-apricot');
  assert.equal(buddy.mode, 'sitting');
  const id = 'task:demo-t16'; // an empty desk in design-tokens until 阿杏 sends it
  assert.ok(!office.actors.has(id));
  const sent = edit(model.entities, { [id]: { status: 'running', quiet: false, lastActivityAt: now } });
  office.sync(present(sent), now);
  assert.equal(buddy.errands.length, 1);
  let carried = false;
  let dropped = null;
  now = run(office, now, 600, (t) => {
    if (buddy.carry === 'file') carried = true;
    if (buddy.mode === 'walking') {
      const p = tileOf(buddy);
      assert.notEqual(layout.grid.get(p.x, p.y), TILE_BLOCKED, `walked into furniture at ${p.x},${p.y}`);
    }
    if (buddy.errand && buddy.errand.phase === 'drop' && !dropped) dropped = { at: t, tile: tileOf(buddy) };
    return !office.drops.has(id);
  });
  assert.ok(carried, 'carrying the file');
  assert.ok(dropped && near(dropped.tile, layout.desks.get(id).seat), 'beside the desk\'s chair');
  assert.ok(office.drops.has(id), 'the file is on the desk');
  assert.equal(buddy.carry, null);
  run(office, now, 900, () => buddy.mode !== 'sitting');
  assert.equal(buddy.mode, 'sitting', 'back at their own desk');
  assert.deepEqual(tileOf(buddy), layout.desks.get(buddy.id).seat);
});

test('a buddy gives more work to someone at their desk: they are brought a file, once, and only for what was just given', () => {
  const { model, office } = setup();
  const now = NOW + 10000;
  office.tick(now);
  const id = 'task:demo-t2'; // the owner's own, at work
  const buddy = office.actors.get('companion:demo-buddy-apricot');
  const given = (at, over = {}) => edit(model.entities, { [id]: { delegatedBy: '阿杏', delegatedById: 'demo-buddy-apricot', handedAt: at, ...over } });
  office.sync(present(given(now - HANDED_FRESH_MS)), now);
  assert.ok(!buddy.errands, 'a while ago: it is on the desk already');
  office.sync(present(given(now - 1000)), now);
  assert.deepEqual(buddy.errands.map((x) => [x.kind, x.to]), [['file', id]]);
  office.sync(present(given(now - 1000)), now + 100);
  assert.equal(buddy.errands.length, 1, 'known since the last snapshot');
  const at = run(office, now, 900, () => !office.drops.has(id));
  assert.equal(office.drops.get(id).kind, 'file');
  // More of it later, and what is no longer theirs or already done.
  const before = given(now - 1000).get(id);
  assert.equal(broughtMore(before, given(at).get(id), at), true);
  assert.equal(broughtMore(before, given(at, { status: 'done' }).get(id), at), false);
  assert.equal(broughtMore(before, given(at, { delegatedById: null }).get(id), at), false, 'a group chat has nobody to walk over');
  assert.equal(broughtMore(before, given(0).get(id), at), false, 'the owner took it on again');
  assert.equal(broughtMore({ ...before, handedAt: undefined }, before, now), true);
  // With reduced motion nobody walks.
  const still = setup();
  still.office.reduced = true;
  still.office.tick(now);
  still.office.sync(present(given(now - 1000)), now);
  assert.ok(!still.office.actors.get('companion:demo-buddy-apricot').errands);
});

test('a sent task is done: after the stretch its person takes the result to the buddy\'s desk, then the lounge', () => {
  const { model, layout, office } = setup();
  let now = NOW + 10000;
  office.tick(now);
  const id = 'task:demo-t11'; // 阿杏 sent it into design-tokens
  const a = office.actors.get(id);
  assert.equal(model.entities.get(id).delegatedById, 'demo-buddy-apricot');
  office.sync(present(edit(model.entities, { [id]: { status: 'done' } })), now);
  assert.equal(a.moment.kind, 'cheer');
  now = run(office, now, MOMENT_MS / TICK_MS - 1);
  assert.ok(!a.carry && !a.errand, 'the stretch first');
  const to = 'companion:demo-buddy-apricot';
  let dropTile = null;
  now = run(office, now, 900, () => {
    if (a.errand && a.errand.phase === 'drop') dropTile = tileOf(a);
    return !office.drops.has(to);
  });
  assert.equal(office.drops.get(to).kind, 'result');
  assert.ok(dropTile && near(dropTile, layout.desks.get(to).seat), 'beside the buddy\'s chair');
  run(office, now, 1200, () => a.mode !== 'activity');
  assert.equal(a.mode, 'activity', 'then a break');
});

test('a buddy whose own work ends while carrying a file still puts it down, then goes on', () => {
  for (const status of ['idle', 'done']) {
    const { model, office } = setup();
    let now = NOW + 10000;
    office.tick(now);
    const buddy = office.actors.get('companion:demo-buddy-apricot');
    const sent = edit(model.entities, { 'task:demo-t16': { status: 'running', quiet: false, lastActivityAt: now } });
    office.sync(present(sent), now);
    now = run(office, now, 12, () => buddy.mode !== 'walking');
    assert.equal(buddy.carry, 'file');
    office.sync(present(edit(sent, { [buddy.id]: { status } })), now);
    now = run(office, now, 600, () => !office.drops.has('task:demo-t16'));
    assert.ok(office.drops.has('task:demo-t16'), `${status}: the file got there`);
    run(office, now, 1200, () => buddy.mode !== 'activity');
    assert.equal(buddy.mode, 'activity', `${status}: then a break, as anyone with nothing to do`);
  }
});

test('errands give way: to a "?" or "!", to no way there, and to taking too long (a hidden page)', () => {
  const start = () => {
    const s = setup();
    const now = NOW + 10000;
    s.office.tick(now);
    s.office.sync(present(edit(s.model.entities, { 'task:demo-t16': { status: 'running', quiet: false, lastActivityAt: now } })), now);
    return { ...s, now, buddy: s.office.actors.get('companion:demo-buddy-apricot') };
  };
  let { model, office, layout, now, buddy } = start();
  now = run(office, now, 20);
  assert.equal(buddy.carry, 'file');
  office.sync(present(edit(model.entities, { 'task:demo-t16': { status: 'running', quiet: false }, [buddy.id]: { status: 'awaiting' } })), now);
  assert.deepEqual([buddy.errand, buddy.carry, buddy.mode], [null, null, 'sitting']);
  assert.deepEqual(tileOf(buddy), layout.desks.get(buddy.id).seat);
  ({ office, layout, now, buddy } = start());
  const seat = layout.desks.get('task:demo-t16').seat;
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) layout.grid.set(seat.x + dx, seat.y + dy, TILE_BLOCKED);
  now = run(office, now, 60);
  assert.deepEqual([buddy.errand, buddy.carry], [null, null]);
  assert.ok(!office.drops.size);
  // The page hidden half a minute: given up.
  ({ office, now, buddy } = start());
  now = run(office, now, 4);
  assert.ok(buddy.errand);
  office.tick(now + ERRAND_MAX_MS + 1000);
  assert.deepEqual([buddy.errand, buddy.carry], [null, null]);
});

// ── On screen (office/render.js) ────────────────────────────────────────────────────────────

drawOn(FakeCanvas);

test('who is in a scene: a wait of ten minutes waves (not on the move, nor on a sofa); a moment while it lasts', () => {
  const person = (extra, entity) => ({ id: 'x', mode: 'sitting', target: { kind: 'desk', facing: 'up' }, entity: { status: 'awaiting', lastActivityAt: NOW - 11 * MIN, ...entity }, ...extra });
  assert.deepEqual(cueOf(person(), NOW), { kind: 'wave', at: 0 });
  assert.equal(cueOf(person({}, { lastActivityAt: NOW - 9 * MIN }), NOW), null, 'not yet');
  assert.deepEqual(cueOf(person({ mode: 'standing', target: { kind: 'queue' } }), NOW), { kind: 'wave', at: 0 }, 'wherever they are');
  assert.equal(cueOf(person({ mode: 'walking' }), NOW), null);
  assert.equal(cueOf(person({ mode: 'activity', target: { kind: 'rest', sit: true } }), NOW), null);
  assert.equal(cueOf(person({ carry: 'file' }), NOW), null);
  assert.equal(cueOf(person({ leaving: true }), NOW), null);
  const done = person({ moment: { kind: 'cheer', at: NOW - 500, until: NOW + 1100 } }, { status: 'done' });
  assert.deepEqual(cueOf(done, NOW), { kind: 'cheer', at: NOW - 500 });
  assert.equal(cueOf(done, NOW + 1100), null, 'over');
});

/** A custom look with the three standing pictures only (as most are). */
function threeLook() {
  const frames = new Array(SLOT_COUNT).fill(null);
  for (const [i, s] of [STAND.down, STAND.up, STAND.left].entries()) {
    const b = new PixelBuffer(CHAR_W, CHAR_H);
    b.rect(8, 3, 8, 30, ['#c05050', '#50c050', '#5050c0'][i]);
    frames[s] = b;
  }
  return { rev: '1', frames, outlined: false };
}

test('scene poses: new pictures for the code-drawn people; a custom look keeps pictures it has and moves instead', () => {
  const r = new Renderer(new FakeCanvas());
  r.setTheme(THEMES.light);
  r.setCustomLooks(new Map([['mine', threeLook()]]));
  const entity = (lookKey) => ({ id: 'task:x', kind: 'task', status: 'awaiting', seed: 5, lookKey, lastActivityAt: NOW - 40 * MIN });
  const at = (facing) => ({ mode: 'sitting', target: { kind: 'desk', facing } });
  const cases = [
    [{ kind: 'wave', at: 0 }, 'up', 'wave'],
    [{ kind: 'wave', at: 0 }, 'down', 'wave'],
    [{ kind: 'cheer', at: NOW - 800 }, 'up', 'sitBackStretch'],
    [{ kind: 'cheer', at: NOW - 800 }, 'down', 'sitFrontStretch'],
    [{ kind: 'fuss', at: NOW - 400 }, 'up', 'sitBackScratch'],
    [{ kind: 'fuss', at: NOW - 400 }, 'down', 'sitFrontScratch'],
  ];
  for (const [cue, facing, pose] of cases) {
    const base = { pose: facing === 'up' ? 'sitBack' : 'sitFront', facing, frame: 0 };
    const plain = r.cuePose({ ...at(facing), entity: entity(null) }, cue, base, 3, NOW);
    assert.equal(plain.pose, pose, `${cue.kind} at a desk facing ${facing}`);
    const own = r.cuePose({ ...at(facing), entity: entity('mine') }, cue, base, 3, NOW);
    // Its picture is one the look has (looks/custom.js), never made up.
    assert.ok(SLOTS.some((s) => s.pose === own.pose) || own.pose === 'stand', `${cue.kind} ${facing}: ${own.pose}`);
    assert.ok(r.customPose(entity('mine'), own.pose, own.facing, own.frame), `${cue.kind} ${facing}: drawn with the look`);
    assert.ok(own.dx || own.dy || own.marks || cue.kind === 'cheer', `${cue.kind} ${facing}: it moves or marks instead`);
    if (cue.kind === 'wave') assert.deepEqual([own.pose, own.facing, own.stand, plain.stand], ['stand', 'down', true, true], 'up on their feet, facing you');
  }
  const base = { pose: 'sitBack', facing: 'up', frame: 0 };
  const rise = (ms) => r.cuePose({ ...at('up'), entity: entity('mine') }, { kind: 'cheer', at: NOW - ms }, base, 0, NOW).dy;
  assert.deepEqual([rise(100), rise(800), rise(1500)], [0, -2, 0]);
});

test('the new poses: arms up for a stretch, a hand at the head for a scratch, a hand up waving; the hat on top', () => {
  const th = THEMES.light;
  const RED = [0xa3, 0x24, 0x2c];
  const differs = (p, q) => Buffer.compare(Buffer.from(p.data), Buffer.from(q.data)) !== 0;
  const hasRed = (b) => {
    for (let i = 0; i < b.data.length; i += 4) if (b.data[i + 3] && b.data[i] === RED[0] && b.data[i + 1] === RED[1] && b.data[i + 2] === RED[2]) return true;
    return false;
  };
  for (const look of [lookFor(11, 'task'), lookFor(7, 'companion', 0), lookFor(99, 'session')]) {
    for (const [pose, facing, like] of [['sitBackStretch', 'up', 'sitBack'], ['sitBackScratch', 'up', 'sitBack'], ['sitFrontStretch', 'down', 'sitFront'], ['sitFrontScratch', 'down', 'sitFront'], ['wave', 'down', 'stand']]) {
      for (const f of [0, 1, 2, 3]) {
        assert.ok(differs(paintCharacter(look, pose, facing, f, { theme: th }), paintCharacter(look, like, facing, 0, { theme: th })), `${pose} ${f}`);
        assert.ok(hasRed(paintCharacter(look, pose, facing, f, { theme: th, hat: true })), `${pose} ${f}: the December hat`);
      }
    }
    assert.ok(differs(paintCharacter(look, 'wave', 'down', 0, { theme: th }), paintCharacter(look, 'wave', 'down', 1, { theme: th })));
    assert.ok(differs(paintCharacter(look, 'sitBackScratch', 'up', 0, { theme: th }), paintCharacter(look, 'sitBackScratch', 'up', 1, { theme: th })));
    // Where the arms are: both up beside the head for a stretch, from the front and from behind
    // (none there sitting at the desk); one hand up on the right for a wave; a hand in the hair.
    const filled = (b, x0, x1, y0, y1) => {
      let n = 0;
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) if (b.alpha(x, y)) n++;
      return n;
    };
    for (const [pose, facing, sitting] of [['sitBackStretch', 'up', 'sitBack'], ['sitFrontStretch', 'down', 'sitFront']]) {
      for (const f of [1, 2]) {
        const b = paintCharacter(look, pose, facing, f, { theme: th });
        assert.ok(filled(b, 2, 4, 8, 13) >= 4 && filled(b, 19, 21, 8, 13) >= 4, `${pose} ${f}: both arms up`);
      }
      const still = paintCharacter(look, sitting, facing, 0, { theme: th });
      assert.equal(filled(still, 2, 4, 8, 13) + filled(still, 19, 21, 8, 13), 0, `${sitting}: arms down`); // (headphones: columns 5–6, 17–18)
    }
    for (const f of [0, 1]) {
      const b = paintCharacter(look, 'wave', 'down', f, { theme: th });
      assert.ok(filled(b, 18, 22, 7, 10) >= 4 && filled(b, 1, 4, 7, 11) === 0, `wave ${f}: one hand up`);
    }
    const back = paintCharacter(look, 'sitBackScratch', 'up', 0, { theme: th });
    const skin = (x, y) => {
      const i = (y * CHAR_W + x) * 4;
      return back.data[i + 3] && '#' + [0, 1, 2].map((k) => back.data[i + k].toString(16).padStart(2, '0')).join('') === look.skin;
    };
    let hand = 0;
    for (let y = 9; y <= 13; y++) for (let x = 12; x <= 17; x++) if (skin(x, y)) hand++;
    assert.ok(hand >= 3, 'a hand in the hair (seen from behind)');
  }
});

/** The demo office drawn once at `t` (with a long wait the cat is on a keyboard). */
function drawn(t, style = 'future') {
  const { model, layout, office } = setup({ t, style });
  office.tick(NOW + TICK_MS);
  const r = new Renderer(new FakeCanvas());
  r.setTheme(THEMES.light);
  r.setLayout(layout);
  r.resize(layout, 1, 1);
  const state = { reduced: false, office, model, tick: 3, now: NOW + TICK_MS, bubbles: new Map(), hoverId: null, selectedId: null, xmas: false, t: makeT('zh-CN'), lang: 'zh', arrange: { on: false }, helpers: null };
  r.draw(state);
  return { r, office, layout, model, state };
}

test('someone who stood up to wave is in front of their chair (a buddy behind their own desk); the "?" stays over the monitor', () => {
  for (const style of ['future', 'classic', 'rooms']) {
    const { r, office, layout } = drawn(5000, style);
    const a = office.actors.get('session:demo-s4');
    assert.equal(a.cue.kind, 'wave', style);
    const d = layout.desks.get(a.id);
    const pos = r.actorPos(a);
    assert.ok(pos.y > d.seat.y * TILE + TILE / 2 && pos.z > (d.seat.y + 1) * TILE - 4, `${style}: standing, in front of the chair`);
    assert.equal(r.headTop(a), d.desk.y * TILE - 19, `${style}: the marker over the monitor as before`);
    const buddy = { ...office.actors.get('companion:demo-buddy-apricot') }; // at work at her desk
    buddy.cue = { kind: 'wave', at: 0 };
    const bd = layout.desks.get(buddy.id);
    assert.ok(r.actorPos(buddy).z < (bd.desk.y + 1) * TILE, `${style}: a buddy stays behind their desk`);
  }
});

test('the cat on a keyboard is drawn on that desk, and a click on it picks the one who has waited longest', () => {
  for (const style of ['future', 'classic', 'rooms']) {
    const { r, office } = drawn(5000, style);
    const v = office.cat.visit;
    assert.deepEqual([v.phase, v.id], ['on', 'session:demo-s4']);
    const spot = r.deskSpots(v.id);
    const rect = r.catRect;
    assert.ok(rect.x <= spot.kb.x && spot.kb.x <= rect.x + rect.w && rect.y <= spot.kb.y && spot.kb.y <= rect.y + rect.h, `${style}: on the keyboard`);
    assert.equal(r.catZ(office.cat), spot.z + 1, `${style}: over the desk`);
    const hit = r.hitTest((rect.x + rect.w / 2) * r.scale, (rect.y + rect.h / 2) * r.scale, office);
    assert.deepEqual(hit, { id: v.id }, `${style}: the click picks them`);
  }
});

test('a desk has a keyboard for the cat, a place for a file and a monitor top for the smoke, in both styles', () => {
  for (const style of ['future', 'classic', 'rooms']) {
    const { r, layout } = drawn(0, style);
    for (const id of layout.desks.keys()) {
      const s = r.deskSpots(id);
      assert.ok(s && s.kb && s.file && s.smoke, `${style} ${id}`);
    }
  }
});

test("the hover card of whoever the cat lies on the keyboard of says why (and nobody else's)", () => {
  for (const [lang, want] of [['zh-CN', '等得最久，猫来催了'], ['en', 'longest wait: the cat is on it']]) {
    const { office, model } = drawn(5000);
    const ctx = { t: makeT(lang), model, office, prefs: { style: 'future' }, _l: () => (lang === 'en' ? 'en' : 'zh'), _breakActivity: () => null, _teamTitle: App.prototype._teamTitle };
    const card = (id) => App.prototype._cardHtml.call(ctx, model.entities.get(id));
    assert.ok(card('session:demo-s4').includes(want), `${lang}: the cat's one`);
    assert.ok(!card('task:demo-t3').includes(want), `${lang}: someone who only waves`);
    office.cat.visit = { ...office.cat.visit, phase: 'go' };
    assert.ok(!card('session:demo-s4').includes(want), `${lang}: not until it is there`);
  }
});

// ── The demo shows each scene ───────────────────────────────────────────────────────────────

test('the demo: long waits from a second in, a finish at 8 s, an error at 10 s, a task sent at 12 s and done at 26 s', () => {
  const m = (t) => buildModel(demoSnapshot(t, NOW), { now: NOW });
  const waited = (t, id) => waitedMs(m(t).entities.get(id), NOW);
  assert.equal(longestWaiter(m(0).entities.values(), NOW, WAVE_AFTER_MS), null, 'the first snapshot as it always was');
  assert.ok(waited(1000, 'task:demo-t3') >= WAVE_AFTER_MS && waited(1000, 'task:demo-t3') < CAT_AFTER_MS, 'someone waves');
  assert.equal(longestWaiter(m(1000).entities.values(), NOW).id, 'session:demo-s4', 'the cat has someone');
  const status = (t, id) => m(t).entities.get(id).status;
  assert.deepEqual([status(7000, 'task:demo-t10'), status(8000, 'task:demo-t10')], ['running', 'done']);
  assert.deepEqual([status(9000, 'task:demo-t1'), status(10000, 'task:demo-t1')], ['running', 'error']);
  assert.ok(m(11000).entities.get('task:demo-t16').quiet, 'an empty desk before it is sent');
  const sent = m(12000).entities.get('task:demo-t16');
  assert.ok(bringsFile(sent) && sent.delegatedById === 'demo-buddy-apricot' && !sent.quiet);
  assert.ok(returnsResult(status(25000, 'task:demo-t16'), m(26000).entities.get('task:demo-t16')));
  assert.equal(status(52000, 'task:demo-t16'), 'running', 'and again 40 s later');
  assert.ok(DROP_MS < MOMENT_MS && CAT_HOP_MS < MOMENT_MS);
});

// ── With the building stretched to the window's height (Office.extendFloor) ──────────────────

test('the floor stretched while a file is on its way: a way still being searched for drops that errand; a walk under way goes on', () => {
  {
    const { model, layout, office } = setup();
    let now = NOW + 10000;
    office.tick(now);
    const buddy = office.actors.get('companion:demo-buddy-apricot');
    const id = 'task:demo-t16';
    office.sync(present(edit(model.entities, { [id]: { status: 'running', quiet: false, lastActivityAt: now } })), now);
    now = run(office, now, 1);
    assert.equal(buddy.errand && buddy.errand.phase, 'go');
    assert.equal(buddy.mode, 'waiting', 'its way is being searched for');
    const tall = buildLayout(model.teams, 60, new Map(), { style: 'future', minHeight: layout.h + 9 });
    assert.ok(tall.h > layout.h && sameSeats(layout, tall), 'the same office, only taller');
    office.extendFloor(tall);
    assert.equal(buddy.errand, null, 'that errand is dropped');
    run(office, now, 600);
    assert.ok(!office.drops.has(id), 'no file put down anywhere');
    assert.equal(buddy.mode, 'sitting', 'back at their own desk');
  }
  {
    const { model, layout, office } = setup();
    let now = NOW + 10000;
    office.tick(now);
    const buddy = office.actors.get('companion:demo-buddy-apricot');
    const id = 'task:demo-t16';
    office.sync(present(edit(model.entities, { [id]: { status: 'running', quiet: false, lastActivityAt: now } })), now);
    now = run(office, now, 60, () => !(buddy.mode === 'walking' && buddy.carry === 'file' && buddy.path && buddy.path.length > 2));
    assert.equal(buddy.carry, 'file');
    const tall = buildLayout(model.teams, 60, new Map(), { style: 'future', minHeight: layout.h + 9 });
    assert.ok(tall.h > layout.h && sameSeats(layout, tall), 'the same office, only taller');
    office.extendFloor(tall);
    assert.equal(buddy.mode, 'walking', 'still on the way');
    run(office, now, 600, () => !office.drops.has(id));
    assert.ok(office.drops.has(id), 'the file is on the desk');
  }
});

test('the floor stretched while the cat is on its way to a long wait, or home: its search is asked again and it gets there', () => {
  const { model, layout, office } = setup();
  let now = NOW + 10000;
  office.tick(now);
  const c = office.cat;
  const id = 'task:demo-t3';
  const tall = buildLayout(model.teams, 60, new Map(), { style: 'future', minHeight: layout.h + 9 });
  assert.ok(tall.h > layout.h && sameSeats(layout, tall), 'the same office, only taller');
  office.sync(present(edit(model.entities, { [id]: { status: 'awaiting', lastActivityAt: now - 31 * MIN } })), now);
  now = run(office, now, 1);
  assert.equal(c.visit && c.visit.phase, 'plan', 'its way is being searched for');
  office.extendFloor(tall);
  now = run(office, now, 900, () => !(c.visit && c.visit.phase === 'on'));
  assert.equal(c.visit && c.visit.phase, 'on', 'on the keyboard');
  assert.equal(c.visit.id, id);
  office.sync(present(edit(model.entities, { [id]: { status: 'running' } })), now);
  now = run(office, now, 400, () => !(c.visit && c.visit.phase === 'home'));
  assert.equal(c.visit && c.visit.phase, 'home');
  office.extendFloor(layout);
  run(office, now, 1500, () => c.visit != null);
  assert.equal(c.visit, null, 'home');
  assert.deepEqual(tileOf(c), c.home);
});

test('confetti drawn a few ms before the change it celebrates (a snapshot younger than the frame) starts at the beginning', () => {
  const r = new Renderer(new FakeCanvas());
  r.setTheme(THEMES.light);
  const rects = [];
  r.ctx = new Proxy({}, { get: (t, k) => (k === 'fillRect' ? (...a) => rects.push(a) : k in t ? t[k] : () => {}), set: (t, k, v) => ((t[k] = v), true) });
  const a = { seed: 3, screenX: 100, screenY: 80, headY: 70, moment: { kind: 'cheer', at: NOW + 3, until: NOW + MOMENT_MS } };
  assert.doesNotThrow(() => r.drawConfetti(a, NOW));
  assert.equal(rects.length, 12, 'every piece, as at the start');
});
