// The owner's little person walks over to whoever was answered, gives them a pat and goes back; whoever
// waits at the door is answered there.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Office, TILE, TICK_MS, PAT_MS, ACK_MS } from '../src/behavior.js';
import { buildLayout } from '../src/layout.js';
import { buildModel } from '../src/model.js';
import { demoSnapshot, applyDemoAnswers } from '../src/demo.js';
import { ownerQueue } from '../src/myoffice.js';
import { TILE_BLOCKED } from '../src/path.js';
import { Renderer } from '../src/render.js';
import { paintPaper, paintStatusIcon } from '../src/sprites.js';
import { THEMES } from '../src/palette.js';
import { makeT } from '../src/i18n.js';
import { App } from '../src/app.js';

const NOW = 1_800_000_000_000;
const tileOf = (a) => ({ x: Math.floor(a.x / TILE), y: Math.floor(a.y / TILE) });
const dist = (p, q) => Math.abs(p.x - q.x) + Math.abs(p.y - q.y);
const present = (entities) => new Map([...entities].filter(([, e]) => !e.quiet));

function setup({ style = 'open', width = 60, t = 0, minHeight = 0 } = {}) {
  const model = buildModel(demoSnapshot(t, NOW), { now: NOW });
  const layout = buildLayout(model.teams, width, new Map(), { entities: model.entities, style, me: true, minHeight });
  const office = new Office(layout, { now: NOW, seed: 7 });
  office.reduced = false;
  office.setQueue(ownerQueue(model));
  office.sync(present(model.entities), NOW);
  let now = NOW;
  for (let i = 0; i < 100; i++) office.tick((now += TICK_MS)); // past the first seconds, everyone settled
  return { model, layout, office, now };
}

/**
 * Run the owner's walk to its end (back in the chair), checking every step: never on furniture (the
 * chair itself aside), out through the door. Returns what happened.
 */
function walk(office, now, max = 1200) {
  const L = office.layout;
  const seat = L.me.seat;
  const seen = { pats: [], ack: new Set(), notes: new Set(), out: false, carried: false, steps: 0 };
  let last = null;
  for (let i = 0; i < max; i++) {
    office.tick((now += TICK_MS));
    const w = office.ownerWalk;
    for (const [id, d] of office.drops) if (d.kind === 'note') seen.notes.add(id);
    for (const a of office.actors.values()) if (a.ack && a.ack.until > now) seen.ack.add(a.id);
    if (!w) return { ...seen, now, done: true, last };
    const p = tileOf(w);
    if (!(p.x === seat.x && p.y === seat.y)) assert.notEqual(L.grid.get(p.x, p.y), TILE_BLOCKED, `walked into furniture at ${p.x},${p.y}`);
    if (p.x < L.me.x || p.x >= L.me.x + L.me.w || p.y < L.me.y || p.y >= L.me.y + L.me.h) seen.out = true;
    if (w.carry === 'note') seen.carried = true;
    if (w.phase === 'pat' && (!seen.pats.length || seen.pats[seen.pats.length - 1].id !== w.to)) seen.pats.push({ id: w.to, tile: p, facing: w.facing });
    if (w.mode === 'walking') seen.steps++;
    last = { phase: w.phase, tile: p };
  }
  return { ...seen, now, done: false, last };
}

test('after an answer the owner walks out of their office to the one answered, pats them, leaves a note on their desk, and walks back to sit down (both styles)', () => {
  for (const style of ['open', 'rooms']) {
    const { office, layout, now } = setup({ style });
    const id = 'task:demo-t1'; // at work at a project desk
    const a = office.actors.get(id);
    assert.equal(a.mode, 'sitting', style);
    assert.equal(office.ownerVisit(id, now), true);
    assert.ok(office.ownerAway(), 'out of the chair');
    const r = walk(office, now);
    assert.ok(r.done, `${style}: back in the chair (${JSON.stringify(r.last)})`);
    assert.ok(r.out, `${style}: out of their office`);
    assert.ok(r.carried, 'with the note in hand');
    assert.equal(r.pats.length, 1);
    const d = layout.desks.get(id);
    assert.ok(dist(r.pats[0].tile, d.seat) === 1, `${style}: right beside their chair`);
    assert.ok(r.ack.has(id), 'a "!" over them');
    assert.ok(r.notes.has(id), 'the note on their desk');
    assert.equal(office.ownerAway(), false);
  }
});

test('someone answered while standing in the line at the door: the owner steps out to them, beside them and outside the office', () => {
  const { office, layout, now } = setup();
  const line = ownerQueue(buildModel(demoSnapshot(0, NOW), { now: NOW })).filter((id) => office.queueSlot(id) >= 0);
  const id = line[0];
  const spot = layout.me.queue[0];
  assert.deepEqual(tileOf(office.actors.get(id)), { x: spot.x, y: spot.y });
  office.ownerVisit(id, now);
  const r = walk(office, now);
  assert.ok(r.done);
  const at = r.pats[0].tile;
  assert.equal(dist(at, spot), 1, 'beside them');
  const me = layout.me;
  assert.ok(at.x < me.x || at.x >= me.x + me.w || at.y >= me.y + me.h, 'not hidden inside the office');
  assert.ok(!layout.me.queue.some((q, i) => i > 0 && q.x === at.x && q.y === at.y && office.queueIds[i]), 'not on someone else\'s place in the line');
  assert.ok(['left', 'right', 'up', 'down'].includes(r.pats[0].facing));
  assert.ok(r.ack.has(id));
});

test('answers in a row are visited in turn, then home; the same one twice is one visit', () => {
  const { office, now } = setup();
  assert.ok(office.ownerVisit('task:demo-t1', now));
  assert.ok(office.ownerVisit('task:demo-t10', now));
  assert.ok(office.ownerVisit('task:demo-t10', now), 'already on the way');
  const r = walk(office, now, 2400);
  assert.ok(r.done);
  assert.deepEqual(r.pats.map((p) => p.id), ['task:demo-t1', 'task:demo-t10']);
});

test('no walk with reduced motion, for someone not in the office, or without the owner\'s office; a stretch that takes too long ends in the chair', () => {
  const { office, now } = setup();
  office.reduced = true;
  assert.equal(office.ownerVisit('task:demo-t1', now), false);
  office.reduced = false;
  assert.equal(office.ownerVisit('task:nobody', now), false);
  assert.equal(office.ownerAway(), false);
  const plain = buildModel(demoSnapshot(0, NOW), { now: NOW });
  const noMe = new Office(buildLayout(plain.teams, 60, new Map(), { entities: plain.entities }), { now: NOW, seed: 7 });
  noMe.sync(present(plain.entities), NOW);
  assert.equal(noMe.ownerVisit('task:demo-t1', NOW), false);
  // The page hidden half a minute and more (no ticks), then on again: back in the chair.
  office.ownerVisit('task:demo-t1', now);
  office.tick(now + TICK_MS);
  office.tick(now + 50000);
  assert.equal(office.ownerAway(), false);
});

test('a taller or shorter floor of the same office (extendFloor) keeps the walk going; an office rebuilt elsewhere puts the owner back in the chair', () => {
  for (const style of ['open', 'rooms']) {
    const { office, model, now: t0 } = setup({ style });
    let now = t0;
    office.ownerVisit('task:demo-t10', now);
    for (let i = 0; i < 12; i++) office.tick((now += TICK_MS)); // on the way
    assert.equal(office.ownerWalk.mode, 'walking', style);
    const taller = buildLayout(model.teams, 60, new Map(), { entities: model.entities, style, me: true, minHeight: office.layout.h + 8 });
    office.extendFloor(taller);
    assert.equal(office.layout, taller);
    assert.ok(office.ownerAway(), `${style}: still out`);
    const r = walk(office, now);
    assert.ok(r.done, `${style}: and back`);
    assert.deepEqual(r.pats.map((p) => p.id), ['task:demo-t10']);
    // A new floor while the way is still being worked out (that search is dropped with the old floor).
    office.ownerVisit('task:demo-t1', r.now);
    assert.equal(office.ownerWalk.mode, 'waiting');
    office.extendFloor(buildLayout(model.teams, 60, new Map(), { entities: model.entities, style, me: true, minHeight: office.layout.h + 4 }));
    const r2 = walk(office, r.now);
    assert.deepEqual(r2.pats.map((p) => p.id), ['task:demo-t1'], `${style}: still goes`);
    // While walking again, a rebuild where the owner's office is not where it was: in the chair.
    office.ownerVisit('task:demo-t10', r2.now);
    office.tick(r2.now + TICK_MS);
    const other = buildLayout(model.teams, 26, new Map(), { entities: model.entities, style, me: true });
    assert.notDeepEqual(other.me.seat, office.layout.me.seat);
    office.setLayout(other);
    assert.equal(office.ownerAway(), false, `${style}: the office moved`);
  }
});

test('the line, people standing and the cat make way: a little aside as the owner walks past, nothing otherwise', () => {
  const { office, layout, now } = setup();
  const id = ownerQueue(buildModel(demoSnapshot(0, NOW), { now: NOW })).find((q) => office.queueSlot(q) >= 0);
  const a = office.actors.get(id);
  assert.equal(office.yieldFor(a), null, 'nobody walking');
  office.ownerWalk = { x: a.x, y: a.y - TILE / 2, mode: 'walking', facing: 'down', phase: 'go', stops: [] };
  const off = office.yieldFor(a);
  assert.ok(off && Math.abs(off.x) > 0 && off.y === 0, 'stepping sideways off the owner\'s way down');
  office.ownerWalk.facing = 'left';
  office.ownerWalk.x = a.x + TILE / 2;
  office.ownerWalk.y = a.y;
  assert.ok(office.yieldFor(a).y !== 0, 'up or down off a way across');
  office.ownerWalk.x = a.x + 3 * TILE;
  assert.equal(office.yieldFor(a), null, 'far off');
  office.ownerWalk.x = a.x;
  assert.equal(office.yieldFor({ ...a, mode: 'sitting' }), null, 'not whoever sits');
  assert.equal(office.yieldFor({ ...a, mode: 'walking' }), null, 'nor whoever walks');
  assert.ok(office.yieldAt(a.x + 2, a.y), 'the cat on the floor too');
  office.ownerWalk.mode = 'standing';
  assert.equal(office.yieldAt(a.x, a.y), null, 'only while the owner walks past');
  assert.ok(layout.me);
});

/** A canvas good enough for the renderer to draw on in tests. */
class FakeCanvas {
  constructor(width = 0, height = 0) {
    Object.assign(this, { width, height, style: {} });
  }
  getContext() {
    if (!this.ctx) {
      const calls = (this.calls = []);
      this.ctx = new Proxy({ canvas: this }, { get: (t, k) => (k in t ? t[k] : k === 'measureText' ? (s) => ({ width: String(s).length * 6 }) : (...args) => calls.push([k, ...args])), set: (t, k, v) => ((t[k] = v), true) });
    }
    return this.ctx;
  }
}
globalThis.OffscreenCanvas = FakeCanvas;
globalThis.ImageData = class {
  constructor(data, width, height) {
    Object.assign(this, { data, width, height });
  }
};

test('drawn: the owner out of the chair (the chair empty, no one at the desk), walking with the note, then the "!" over the one answered', () => {
  const { office, layout, model, now: t0 } = setup();
  let now = t0;
  const r = new Renderer(new FakeCanvas());
  r.setTheme(THEMES.light);
  r.setLayout(layout);
  r.resize(layout, 1, 1);
  const state = () => ({ reduced: false, office, model, tick: 3, now, bubbles: new Map(), hoverId: null, selectedId: null, xmas: false, t: makeT('zh-CN'), lang: 'zh', arrange: { on: false }, helpers: null });
  let seatedDraws = 0;
  let walkDraws = 0;
  const sit = r.drawOwner.bind(r);
  const out = r.drawOwnerWalk.bind(r);
  r.drawOwner = (...x) => { seatedDraws++; return sit(...x); };
  r.drawOwnerWalk = (...x) => { walkDraws++; return out(...x); };
  const highChairs = [];
  const at = r.drawFurnitureAt.bind(r);
  r.drawFurnitureAt = (f, ...x) => {
    if (f.me && f.type === 'chairHigh') highChairs.push(f);
    return at(f, ...x);
  };
  r.draw(state());
  assert.deepEqual([seatedDraws, walkDraws], [1, 0], 'in the chair');
  assert.equal(highChairs.length, 1, 'the chair with the owner in it');
  office.ownerVisit('task:demo-t1', now);
  for (let i = 0; i < 16; i++) office.tick((now += TICK_MS));
  highChairs.length = 0;
  r.draw(state());
  assert.deepEqual([seatedDraws, walkDraws], [1, 1], 'walking, not at the desk');
  assert.equal(highChairs.length, 0, 'the chair empty');
  assert.ok(!r.hits.some((h) => h.id === 'me'), 'no card, no hit box');
  const w = walk(office, now);
  assert.ok(w.done);
  // The "!" for the one answered, over the usual marker: the blue bubble, not the amber "?" nor the red "!".
  const ack = paintStatusIcon('ack', THEMES.light);
  const q = paintStatusIcon('awaiting', THEMES.light);
  assert.deepEqual([ack.w, ack.h], [q.w, q.h], 'the "?" bubble\'s shape');
  const px = (b, x, y) => Array.from(b.data.slice((y * b.w + x) * 4, (y * b.w + x) * 4 + 3)).join(',');
  assert.notEqual(px(ack, 4, 6), px(q, 4, 6), 'another colour');
  const note = paintPaper('note', THEMES.light);
  const file = paintPaper('file', THEMES.light);
  assert.notEqual(px(note, 3, 4), px(file, 3, 4), 'a yellow sticky, not a sheet');
  assert.ok(ACK_MS > 1000 && ACK_MS < 3000 && PAT_MS > 1000 && PAT_MS < 3000, 'brief');
});

test('the page sends the owner over only after an answer went through, to the task the card is about or the buddy', async () => {
  const app = new App({ mode: 'standalone' });
  const visits = [];
  app.office = { ownerVisit: (id) => visits.push(id), actors: new Map([['session:demo-s4', {}], ['companion:demo-buddy-xiaoman', {}]]) };
  app._renderPanel = () => {};
  app._say = () => {};
  app.askCard = { id: 'session:demo-s4', loose: false };
  const r = { ref: 'demo-r4', kind: 'permission', title: 'Bash', companionId: 'demo-buddy-xiaoman', from: null };
  await app._sendAnswer(r, { kind: 'permission', decision: 'deny' });
  assert.deepEqual(visits, ['session:demo-s4'], 'the task whose card it is');
  app.askCard = { id: 'companion:demo-buddy-xiaoman', loose: false };
  app.asks.clear();
  await app._sendAnswer({ ...r, ref: 'demo-r3', from: { id: 'session:demo-s4' } }, { kind: 'permission', decision: 'deny' });
  assert.deepEqual(visits, ['session:demo-s4', 'session:demo-s4'], 'the task it came from');
  app.askCard = { id: 'session:demo-s4', loose: true };
  app.asks.clear();
  await app._sendAnswer({ ...r, ref: 'x1' }, { kind: 'permission', decision: 'deny' });
  assert.equal(visits[2], 'companion:demo-buddy-xiaoman', 'only known to be the buddy\'s: the buddy');
  // Failed, or cancelled in Cindy's box: nobody walks.
  app.prefs.demo = false;
  app.bridge = { request: async () => ({ ok: false, error: 'TARGET_UNAVAILABLE' }) };
  app.asks.clear();
  await app._sendAnswer({ ...r, ref: 'x2' }, { kind: 'permission', decision: 'deny' });
  app.bridge = { request: async () => ({ ok: true, answered: false }) };
  await app._sendAnswer({ ...r, ref: 'x3' }, { kind: 'permission', decision: 'allow' });
  assert.equal(visits.length, 3);
});

test('in the demo an answer is kept in the page: the one answered goes back to work, and the next round asks again', () => {
  const zh = demoSnapshot(45000, NOW); // 阿杏 asks her own question
  const answered = new Map([['demo-r1', { title: '首页用哪一套配色？' }]]);
  const { snapshot, listed } = applyDemoAnswers(zh, answered);
  const apricot = snapshot.companions.items.find((c) => c.id === 'demo-buddy-apricot');
  assert.deepEqual([apricot.status, apricot.interactions.length], ['running', 0]);
  assert.ok(listed.has('demo-r1'));
  // The task 小满 sent: both its requests answered (matched by title), it works on.
  const t0 = demoSnapshot(0, NOW);
  const both = new Map([['demo-r3', { title: '这次整理哪些文件夹？' }], ['demo-r4', { title: 'Bash' }]]);
  const out = applyDemoAnswers(t0, both).snapshot;
  const s4 = out.sessions.items.find((s) => s.id === 'demo-s4');
  assert.deepEqual([s4.phase, s4.interactions.length], ['running', 0]);
  const one = applyDemoAnswers(t0, new Map([['demo-r4', { title: 'Bash' }]])).snapshot.sessions.items.find((s) => s.id === 'demo-s4');
  assert.equal(one.phase, 'waiting-permission', 'one of two answered: still waiting');
  // Not listed any more (the demo moved on): the page forgets it.
  assert.equal(applyDemoAnswers(demoSnapshot(0, NOW), answered).listed.size, 0);
  assert.strictEqual(applyDemoAnswers(t0, new Map()).snapshot, t0, 'nothing answered: the demo as it is');
});

// The answer often has them back at work before the owner is out of the office. They wait at the door,
// keeping their place, until patted: setting off at once, they would have the owner after them across the
// office, or heading for a desk they are not at yet.
function flip(office, model, id, status, now) {
  const ents = new Map(present(model.entities));
  ents.set(id, { ...ents.get(id), status, interactions: [] });
  office.setQueue(ownerQueue({ entities: ents }));
  office.sync(ents, now);
  return ents;
}

test('answered in the line and back at work at once: they wait at the door, the owner pats them there, then they go to their desk', () => {
  // `first`: the new status came before the answer was confirmed (they had already set off), or after.
  for (const [status, first] of [['running', false], ['error', false], ['done', false], ['running', true]]) {
    const { office, layout, model, now: start } = setup();
    let now = start;
    const line = ownerQueue(model).filter((id) => office.queueSlot(id) >= 0);
    assert.ok(line.length >= 2, 'two in the line');
    const [id, next] = line;
    const spot = layout.me.queue[0];
    const a = office.actors.get(id);
    assert.deepEqual(tileOf(a), { x: spot.x, y: spot.y });
    if (first) {
      flip(office, model, id, status, now);
      for (let i = 0; i < 3; i++) office.tick((now += TICK_MS)); // on their way already
      assert.ok(a.mode === 'walking' || a.mode === 'waiting', 'set off');
      assert.ok(dist(tileOf(a), spot) <= 1, 'still by the door');
    }
    assert.equal(office.ownerVisit(id, now), true);
    if (!first) flip(office, model, id, status, now); // the answer went through: their status changes before the owner is out
    let patAt = null;
    let maxAway = 0;
    let stepped = false;
    let acked = false;
    let backAt = 0;
    let leftAfterPat = false;
    for (let i = 0; i < 1200 && office.ownerAway(); i++) {
      office.tick((now += TICK_MS));
      if (a.ack && a.ack.until > now) acked = true;
      const w = office.ownerWalk;
      if (w && w.phase === 'back' && !backAt) backAt = now;
      if (backAt && now - backAt > 500 && !a.ownerHold) leftAfterPat = true;
      if (w && w.phase === 'pat' && !patAt) patAt = tileOf(w);
      if (!patAt) {
        maxAway = Math.max(maxAway, dist(tileOf(a), spot));
        assert.notEqual(a.mode, 'walking', `${status}: they stand and wait, not walking on the spot`);
        if (w && w.goal) assert.ok(dist(w.goal, spot) <= 1, `${status}: the owner heads for the door, not their desk (${JSON.stringify(w.goal)})`);
        // Nobody steps onto them while they wait (the one behind keeps their own place). When the line
        // had already moved on (`first`), the one behind was half a step in: back within a few frames.
        const n = office.actors.get(next);
        if (a.ownerHold && (!first || i > 4) && dist(tileOf(n), { x: a.ownerHold.x, y: a.ownerHold.y }) === 0) stepped = true;
      }
    }
    assert.ok(patAt, `${status}: patted`);
    assert.ok(maxAway <= (first ? 1 : 0), `${status}: they stayed at the door until patted`);
    assert.equal(dist(patAt, spot), 1, `${status}: patted right beside them at the door`);
    assert.ok(!stepped, `${status}: nobody stepped into their place meanwhile`);
    assert.ok(acked, `${status}: a "!" over them`);
    assert.ok(leftAfterPat, `${status}: they go on right after the pat, not once the owner is back in the chair`);
    // Then on with their day: away from the door (to their desk, or the lounge when done).
    for (let i = 0; i < 400; i++) office.tick((now += TICK_MS));
    assert.ok(dist(tileOf(a), spot) > 2, `${status}: they left the door after the pat`);
    assert.equal(a.ownerHold, null);
    assert.equal(office.queueSlot(id), -1, `${status}: out of the line`);
    if (status === 'running') assert.deepEqual(tileOf(a), layout.desks.get(id).seat, 'back at their desk');
  }
});

test('the wait at the door ends with the owner back in the chair, or after a while without them; someone at their desk is not held', () => {
  const { office, model, now: start } = setup();
  let now = start;
  const [id] = ownerQueue(model).filter((x) => office.queueSlot(x) >= 0);
  const a = office.actors.get(id);
  office.ownerVisit(id, now);
  flip(office, model, id, 'running', now);
  office.ownerWalk = null; // the walk given up (the office rebuilt elsewhere, say)
  office.tick((now += TICK_MS));
  assert.equal(a.ownerHold, null, 'no owner on the way: no wait');
  // Held, and the owner never comes: they go on after the longest wait.
  const b = setup();
  let t = b.now;
  const [id2] = ownerQueue(b.model).filter((x) => b.office.queueSlot(x) >= 0);
  b.office.ownerVisit(id2, t);
  flip(b.office, b.model, id2, 'running', t);
  b.office.ownerWalk.legAt = t; // keep the owner out (the walk itself is not what is tested here)
  const keep = b.office._ownerTick.bind(b.office);
  b.office._ownerTick = () => {}; // the owner stands still, never arriving
  for (let i = 0; i < Math.ceil(11000 / TICK_MS); i++) b.office.tick((t += TICK_MS));
  assert.ok(b.office.actors.get(id2).ownerHold, 'still waiting after 11 s');
  for (let i = 0; i < Math.ceil(2000 / TICK_MS); i++) b.office.tick((t += TICK_MS));
  assert.equal(b.office.actors.get(id2).ownerHold, null, 'not after 13 s');
  b.office._ownerTick = keep;
  // Someone at work at their desk is met there, as before: not held.
  const c = setup();
  c.office.ownerVisit('task:demo-t1', c.now);
  assert.equal(c.office.actors.get('task:demo-t1').ownerHold, undefined);
});
