// New colleagues and anniversaries (owner, 2026-12-11: 「新同事入职、入职纪念日」): when a buddy or a
// project really came (newcomers.js), the newcomer walking in with a box while the idle clap, the
// welcome banner, two movers carrying a new project's desk in, and a cake and a birthday hat on a
// buddy's 100th day and anniversaries; never for what only looks new to the office.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  timeOf, anniversaryOf, justMade, isArrival, isNewProject, hasBox, welcomeNames, claps, dayLine,
  ARRIVAL_MS, WELCOME_MS, BOX_MS, CLAP_MS, HUNDRED_DAYS,
} from '../src/newcomers.js';
import { buddyIdTime, daysIn, deskFacts, statsPart } from '../src/history.js';
import { buildModel } from '../src/model.js';
import { buildLayout } from '../src/layout.js';
import { Office, TICK_MS } from '../src/behavior.js';
import { demoSnapshot } from '../src/demo.js';
import { planHelpers } from '../src/helpers.js';
import { deriveProjectRoots } from '../src/sessions.js';
import { LogicPage } from '../src/logic.js';
import { makeT } from '../src/i18n.js';
import { THEMES } from '../src/palette.js';
import { paintCharacter, paintPartyHat, paintBox, paintCake, BIRTHDAY_HAT } from '../src/sprites.js';
import { Renderer } from '../src/render.js';
import { renderPhoto } from '../src/photo.js';

const at = (y, mo, d, h = 0, mi = 0, s = 0) => new Date(y, mo - 1, d, h, mi, s).getTime();
const MIN = 60000;
const DAY = 24 * 60 * MIN;

// ── When they came ────────────────────────────────────────────────────────────────────────

test("when a buddy came is when their desk says (history.js): the time in their id, else the first buddy's first conversation once counted", () => {
  const t = at(2026, 9, 2, 14, 30);
  const first = at(2026, 3, 1, 9);
  const stats = statsPart({ state: 'ok', buddies: { 'cindy-default': { n: 40, since: first } } });
  assert.equal(deskFacts(stats, 'buddy', `bot_${t}_r391vm`).since, t);
  assert.equal(buddyIdTime(`bot_${t}_r391vm`), t);
  assert.equal(deskFacts(stats, 'buddy', 'cindy-default').since, first);
  assert.equal(deskFacts(null, 'buddy', 'cindy-default'), null, 'not counted yet: not known');
  assert.equal(timeOf('2026-12-01T10:00:00Z'), Date.parse('2026-12-01T10:00:00Z'));
  assert.equal(timeOf(t), t);
  assert.equal(timeOf('soon'), null);
  assert.equal(timeOf(0), null);
});

test('the 100th day is the day the desk says "here 100 days" (the first day counts as day 1, by the calendar)', () => {
  const came = at(2026, 9, 2, 23, 50);
  for (let k = 95; k < 106; k++) {
    const now = at(2026, 9, 2 + k, 8);
    assert.equal(Boolean(anniversaryOf(came, now) && anniversaryOf(came, now).kind === 'days'), daysIn(came, now) === 100, `day ${daysIn(came, now)}`);
  }
  assert.equal(daysIn(came, at(2026, 12, 10, 8)), 100);
  assert.deepEqual(anniversaryOf(came, at(2026, 12, 10, 8)), { kind: 'days', n: 100 });
});

test('the 100th day, and each whole year; 29 February has its day on the 28th in other years', () => {
  const came = at(2026, 9, 2, 10);
  assert.equal(HUNDRED_DAYS, 100);
  assert.deepEqual(anniversaryOf(came, at(2026, 12, 10, 18)), { kind: 'days', n: 100 });
  assert.equal(anniversaryOf(came, at(2026, 12, 9, 18)), null, 'the 99th');
  assert.equal(anniversaryOf(came, at(2026, 12, 11, 9)), null, 'the 101st');
  assert.equal(anniversaryOf(came, at(2026, 9, 2, 18)), null, 'the day they came is no anniversary');
  assert.deepEqual(anniversaryOf(came, at(2027, 9, 2, 0, 5)), { kind: 'years', n: 1 });
  assert.deepEqual(anniversaryOf(came, at(2029, 9, 2, 23)), { kind: 'years', n: 3 });
  assert.equal(anniversaryOf(came, at(2027, 9, 3)), null);
  assert.equal(anniversaryOf(came, at(2027, 10, 2)), null);
  const leap = at(2028, 2, 29, 9);
  assert.deepEqual(anniversaryOf(leap, at(2029, 2, 28, 9)), { kind: 'years', n: 1 });
  assert.equal(anniversaryOf(leap, at(2029, 3, 1, 9)), null);
  assert.deepEqual(anniversaryOf(leap, at(2032, 2, 29, 9)), { kind: 'years', n: 4 });
  assert.equal(anniversaryOf(leap, at(2032, 2, 28, 9)), null, 'a leap year has the 29th');
  assert.equal(anniversaryOf(null, at(2027, 9, 2)), null, 'unknown: none');
});

test('new is made in the last 10 minutes; the box stays 2 hours, the banner a day; at most two names, newest first', () => {
  const now = at(2026, 12, 11, 15);
  assert.equal(ARRIVAL_MS, 10 * MIN);
  assert.equal(justMade(now - 9 * MIN, now), true);
  assert.equal(justMade(now - 11 * MIN, now), false);
  assert.equal(justMade(now + 1000, now), false, 'not ahead of now');
  assert.equal(justMade(null, now), false);
  assert.equal(isArrival({ kind: 'companion', since: now - MIN }, now), true);
  assert.equal(isArrival({ kind: 'task', since: now - MIN }, now), false);
  assert.equal(isArrival({ kind: 'companion', since: null }, now), false, 'the first buddy never arrives');
  assert.equal(isNewProject({ kind: 'project', since: now - MIN }, now), true);
  assert.equal(isNewProject({ kind: 'project' }, now), false, 'not known: not new');
  assert.equal(BOX_MS, 2 * 3600000);
  assert.equal(hasBox({ kind: 'companion', since: now - 119 * MIN }, now), true);
  assert.equal(hasBox({ kind: 'companion', since: now - 121 * MIN }, now), false);
  assert.equal(WELCOME_MS, DAY);
  const e = (name, since) => ({ kind: 'companion', name, since });
  assert.deepEqual(welcomeNames([e('甲', now - 5 * MIN), e('乙', now - 23 * 3600000), e('丙', now - 25 * 3600000), e('丁', now - MIN), { kind: 'task', name: 'x', since: now }], now), ['丁', '甲']);
  assert.deepEqual(welcomeNames([], now), []);
  assert.ok(CLAP_MS >= 1000 && CLAP_MS <= 2000, 'a clap of one to two seconds');
  for (const s of ['idle', 'done']) assert.equal(claps({ status: s }), true, s);
  for (const s of ['running', 'awaiting', 'error', 'offline']) assert.equal(claps({ status: s }), false, s);
});

test('what the hover card and the side panel say on the day, in both languages', () => {
  const now = at(2026, 12, 11, 15);
  const zh = makeT('zh-CN');
  const en = makeT('en');
  const doudou = { kind: 'companion', name: '豆豆', since: at(2026, 9, 3, 10) };
  assert.equal(dayLine(doudou, now, zh), '今天是 豆豆 来的第 100 天。');
  assert.equal(dayLine(doudou, now, en), "Today is 豆豆's 100th day here.");
  assert.equal(dayLine({ ...doudou, since: at(2025, 12, 11, 9) }, now, zh), '今天是 豆豆 来的一周年。');
  assert.equal(dayLine({ ...doudou, since: at(2024, 12, 11, 9) }, now, zh), '今天是 豆豆 来的 2 周年。');
  assert.equal(dayLine({ ...doudou, since: at(2024, 12, 11, 9) }, now, en), '豆豆 came 2 years ago today.');
  assert.equal(dayLine({ ...doudou, since: now - 5 * MIN }, now, zh), '豆豆 今天刚加入。');
  assert.equal(dayLine({ ...doudou, since: at(2026, 9, 4, 10) }, now, zh), '', 'an ordinary day');
  assert.equal(dayLine({ ...doudou, since: null }, now, zh), '');
  assert.equal(dayLine({ kind: 'task', name: 'x', since: now }, now, zh), '');
});

// ── Where the times come from ─────────────────────────────────────────────────────────────

test('the model: a buddy came when their desk says, the same as "here N days"; a project when the counts say, else the logic page', () => {
  const now = at(2026, 12, 11, 15);
  const made = at(2026, 6, 1, 9);
  const snap = (stats) => ({
    companions: { state: 'ok', items: [
      { id: `bot_${made}_abc123`, name: '甲', status: 'idle' },
      { id: 'cindy-default', name: '乙', status: 'idle' },
    ] },
    projects: { state: 'ok', items: [
      { path: '/p/new', name: 'new', state: 'ok', since: now - 30000, tasks: [{ id: 't1', title: 'a', status: 'running', lastActivityAt: now }] },
      { path: '/p/old', name: 'old', state: 'ok', tasks: [{ id: 't2', title: 'b', status: 'running', lastActivityAt: now }] },
    ] },
    ...(stats ? { stats } : {}),
  });
  const before = buildModel(snap(null), { now });
  assert.equal(before.entities.get(`companion:bot_${made}_abc123`).since, made);
  assert.equal(before.entities.get('companion:cindy-default').since, null, 'the first buddy: not known until counted');
  assert.equal(before.teams.find((t) => t.id === 'project:/p/new').since, now - 30000, 'new since the last count: the logic page says');
  assert.equal(before.teams.find((t) => t.id === 'project:/p/old').since, null);
  const counted = buildModel(snap({ state: 'ok', at: now, buddies: { 'cindy-default': { n: 9, since: at(2026, 3, 1, 9) } }, projects: { '/p/old': { n: 50, since: at(2025, 1, 2, 9) } } }), { now });
  assert.equal(counted.entities.get('companion:cindy-default').since, at(2026, 3, 1, 9));
  assert.equal(counted.entities.get('companion:cindy-default').since, counted.teams.find((t) => t.id === 'companion:cindy-default').desk.since, 'what the desk says');
  assert.equal(counted.teams.find((t) => t.id === 'project:/p/old').since, at(2025, 1, 2, 9));
});

test("a project's first session: the week's rows give the earliest (archived ones too); one more look makes sure nothing is older", async () => {
  const iso = (ms) => new Date(ms).toISOString();
  const now = at(2026, 12, 11, 15);
  const roots = deriveProjectRoots([
    { workspaceKind: 'project', workingDir: '/p/a', status: 'active', createdAt: iso(now - 2 * MIN), lastActivityAt: iso(now) },
    { workspaceKind: 'project', workingDir: '/p/a/.cindy-worktrees/x', status: 'archived', createdAt: iso(now - 5 * MIN), lastActivityAt: iso(now) },
    { workspaceKind: 'project', workingDir: '/p/b', status: 'active', lastActivityAt: iso(now) },
  ]);
  assert.deepEqual(roots.map((r) => [r.path, r.first]), [['/p/a', now - 5 * MIN], ['/p/b', 0]]);
  // The logic page asks once, only for one that looks new: anything opened there before means it is not.
  const calls = [];
  const fake = (rows, fail = false) => ({
    call: async (name, args) => {
      calls.push([name, args]);
      if (fail) throw new Error('HOST_NOT_READY');
      return { ok: true, sessions: rows };
    },
  });
  const since = (r, page) => LogicPage.prototype.projectSince.call(page, r, now);
  assert.equal(await since({ path: '/p/a', first: now - 5 * MIN }, fake([])), now - 5 * MIN);
  assert.equal(calls[0][0], 'list_sessions');
  assert.deepEqual(calls[0][1], { device: 'local', workdir: '/p/a', to: iso(now - 5 * MIN - 1), limit: 1, order: 'asc', include_deleted: true });
  assert.equal(await since({ path: '/p/a', first: now - 5 * MIN }, fake([{ id: 'old', createdAt: iso(now - 90 * DAY) }])), null, 'an old project come back');
  assert.equal(await since({ path: '/p/a', first: now - 5 * MIN }, fake([], true)), null, 'not sure: not new');
  calls.length = 0;
  assert.equal(await since({ path: '/p/b', first: now - 3 * DAY }, fake([])), null);
  assert.equal(await since({ path: '/p/b', first: 0 }, fake([])), null);
  assert.equal(calls.length, 0, 'no call for what is plainly not new');
});

// ── In the office ─────────────────────────────────────────────────────────────────────────

const START = at(2026, 12, 11, 15);
const YUZU = 'companion:demo-buddy-yuzu';
const GARDEN = 'project:/Users/demo/Code/pixel-garden';

/** The demo office from its start, as the page runs it, up to `upto` ms in (and on with step()). */
function demoOffice(style = 'open', { reduced = false, from = 0 } = {}) {
  const o = { style, office: null, layout: null, model: null, t: from };
  o.ingest = () => {
    const now = START + o.t;
    o.model = buildModel(demoSnapshot(o.t, now), { now });
    const layout = buildLayout(o.model.teams, 60, new Map(), { entities: o.model.entities, style, me: true });
    if (!o.office) {
      o.office = new Office(layout, { now, seed: 7 });
      o.office.reduced = reduced;
    } else if (layout.signature !== o.layout.signature) o.office.setLayout(layout);
    o.layout = layout;
    o.office.sync(o.model.entities, now, o.model.teams);
  };
  o.step = (ms) => {
    const end = o.t + ms;
    while (o.t < end) {
      o.t += TICK_MS;
      if (o.t % 1000 === 0) o.ingest();
      o.office.tick(START + o.t);
    }
  };
  o.ingest();
  return o;
}

test('a new colleague walks in at the door with a box; whoever is idle stands and claps, nobody working or waiting', () => {
  const o = demoOffice();
  o.step(15000);
  assert.equal(o.office.actors.has(YUZU), false);
  o.step(1000); // 16 s: 小柚 is made and shows up
  const a = o.office.actors.get(YUZU);
  assert.ok(a, 'she is there');
  assert.equal(a.carry, 'box');
  const ent = o.layout.entrance;
  assert.ok(Math.abs(a.x - (ent.x * 24 + 12)) <= 24 && Math.abs(a.y - (ent.y * 24 + 12)) <= 24, 'at the front door');
  const clapping = [...o.office.actors.values()].filter((b) => b.moment && b.moment.kind === 'clap');
  assert.ok(clapping.length >= 1, 'someone claps');
  for (const b of clapping) {
    assert.ok(claps(b.entity), `${b.id} is idle`);
    assert.ok(b.moment.until - b.moment.at === CLAP_MS && b.holdUntil >= b.moment.until, 'stays where they are for it');
  }
  for (const b of o.office.actors.values()) {
    if (b.entity && (b.entity.status === 'running' || b.entity.status === 'awaiting' || b.entity.status === 'error')) assert.ok(!b.moment || b.moment.kind !== 'clap', `${b.id} keeps working`);
  }
  // She takes the box to her desk, puts it down there and sits a moment, then goes where she would.
  let arrived = false;
  for (let k = 0; k < 400 && !arrived; k++) {
    o.step(TICK_MS);
    arrived = !a.carry;
  }
  assert.ok(arrived, 'the box is down');
  assert.equal(a.mode, 'sitting');
  assert.equal(a.target.kind, 'desk');
  assert.ok(hasBox(o.model.entities.get(YUZU), START + o.t), 'and stays on her desk');
  o.step(1500);
  assert.ok(a.mode === 'sitting' && a.target.kind === 'desk', 'she sits a moment by it');
  o.step(4000);
  assert.notEqual(a.target && a.target.kind, 'desk', 'then off to the lounge (nothing to do yet)');
});

test('what only looks new does not walk in: the first snapshots, someone made long ago, the first buddy, reduced motion', () => {
  // Opening the office after she came: she is in her place, her box already on her desk, no claps.
  const late = demoOffice('open', { from: 20000 });
  const a = late.office.actors.get(YUZU);
  assert.ok(a && !a.carry, 'no box in hand');
  assert.ok(![...late.office.actors.values()].some((b) => b.moment && b.moment.kind === 'clap'));
  // A buddy made days ago showing up now (say Cindy started again), or the first buddy: no arrival.
  const o = demoOffice();
  o.step(10000);
  const now = START + o.t;
  for (const item of [{ id: `bot_${now - 3 * DAY}_qwerty`, name: '旧人' }, { id: 'cindy-default', name: '老友' }]) {
    const snap = demoSnapshot(o.t, now);
    snap.companions.items.push({ ...item, status: 'idle', home: { isSelf: true, online: true }, interactions: [] });
    const model = buildModel(snap, { now });
    const layout = buildLayout(model.teams, 60, new Map(), { entities: model.entities, style: 'open', me: true });
    o.office.setLayout(layout);
    o.office.sync(model.entities, now, model.teams);
    const b = o.office.actors.get(`companion:${item.id}`);
    assert.ok(b && b.carry !== 'box', `${item.name}: no box`);
  }
  // Reduced motion: nobody walks in with anything or claps.
  const still = demoOffice('open', { reduced: true });
  still.step(17000);
  const y = still.office.actors.get(YUZU);
  assert.ok(y && !y.carry);
  assert.ok(![...still.office.actors.values()].some((b) => b.moment && b.moment.kind === 'clap'));
});

test("a new project's desk is carried in by two movers; its people wait inside the door until it is in place", () => {
  for (const style of ['open', 'rooms']) {
    const o = demoOffice(style);
    o.step(35000);
    assert.equal(o.office.moves.size, 0, `${style}: nothing before`);
    o.step(1000); // 36 s: pixel-garden shows up, its first task opened 20 s before
    assert.ok(o.office.moves.has(GARDEN), `${style}: the movers set off`);
    const p = o.office.actors.get('task:demo-t17');
    assert.ok(p, `${style}: its person`);
    let placedAt = 0;
    let seen2 = false;
    for (let k = 0; k < 800 && o.office.moves.size; k++) {
      o.step(TICK_MS);
      const m = o.office.moves.get(GARDEN);
      if (!m) break;
      const view = o.office.movers()[0];
      if (view.people.length === 2) seen2 = true;
      if (!m.placed) assert.notEqual(p.mode, 'sitting', `${style}: nobody sits at a desk not there yet`);
      else if (!placedAt) placedAt = o.t;
    }
    assert.ok(seen2, `${style}: two of them`);
    assert.ok(placedAt, `${style}: put in its place`);
    assert.equal(o.office.moves.size, 0, `${style}: and they are gone out of the door`);
    for (let k = 0; k < 200 && p.mode !== 'sitting'; k++) o.step(TICK_MS);
    assert.equal(p.mode, 'sitting', `${style}: then they sit at it`);
  }
});

test('no movers for a project already there when the office opens, one not known to be new, or with reduced motion', () => {
  const late = demoOffice('open', { from: 40000 });
  late.step(2000);
  assert.equal(late.office.moves.size, 0, 'opened after it came');
  const still = demoOffice('open', { reduced: true });
  still.step(35000);
  still.t = 36000;
  still.ingest();
  assert.equal(still.office.moves.size, 0, 'reduced motion');
  // One that shows up in the office's first seconds (still settling) is already there too.
  const early = demoOffice();
  early.step(3000);
  const t3 = START + early.t;
  const snap3 = demoSnapshot(early.t, t3);
  snap3.projects.items.push({ path: '/p/brand-new', name: 'brand-new', state: 'ok', since: t3 - MIN, tasks: [{ id: 'bn1', title: 'x', status: 'running', lastActivityAt: t3 }] });
  const model3 = buildModel(snap3, { now: t3 });
  early.office.setLayout(buildLayout(model3.teams, 60, new Map(), { entities: model3.entities, style: 'open', me: true }));
  early.office.sync(model3.entities, t3, model3.teams);
  assert.equal(early.office.moves.size, 0, 'while the office settles');
  const o = demoOffice();
  o.step(30000);
  const now = START + o.t;
  const snap = demoSnapshot(o.t, now);
  snap.projects.items.push({ path: '/p/quiet-return', name: 'quiet-return', state: 'ok', tasks: [{ id: 'qr1', title: 'x', status: 'running', lastActivityAt: now }] });
  const model = buildModel(snap, { now });
  o.office.setLayout(buildLayout(model.teams, 60, new Map(), { entities: model.entities, style: 'open', me: true }));
  o.office.sync(model.entities, now, model.teams);
  assert.equal(o.office.moves.size, 0, 'no since: not new');
  // A new floor plan while they carry: the desk is just there.
  const m = demoOffice();
  m.step(37000);
  assert.ok(m.office.moves.size);
  m.office.setLayout(m.layout);
  assert.equal(m.office.moves.size, 0);
});

// ── Drawn ─────────────────────────────────────────────────────────────────────────────────

class FakeImageData {
  constructor(data, width, height) {
    Object.assign(this, { data, width, height });
  }
}
class FakeCanvas {
  constructor(width = 0, height = 0) {
    Object.assign(this, { width, height, style: {}, ops: [] });
  }
  getContext() {
    if (!this.ctx) {
      const canvas = this;
      this.ctx = new Proxy({}, {
        get(t, k) {
          if (k === 'canvas') return canvas;
          if (k === 'measureText') return (s) => ({ width: String(s).length * 6 });
          if (k in t) return t[k];
          return (...a) => canvas.ops.push([String(k), ...a.map((v) => (v instanceof FakeCanvas ? 'canvas' : v))]);
        },
        set(t, k, v) {
          t[k] = v;
          canvas.ops.push([`${String(k)}=`, v instanceof FakeCanvas ? 'canvas' : v]);
          return true;
        },
      });
    }
    return this.ctx;
  }
}
globalThis.OffscreenCanvas = FakeCanvas;
globalThis.ImageData = FakeImageData;

function draw(o, extra = {}) {
  const canvas = new FakeCanvas();
  const r = new Renderer(canvas);
  r.setTheme(THEMES.light);
  r.setLayout(o.layout);
  r.resize(o.layout, 1, 2);
  const now = START + o.t;
  const state = { reduced: false, office: o.office, model: o.model, tick: 40, now, bubbles: new Map(), hoverId: null, selectedId: null, xmas: false, t: makeT('zh-CN'), lang: 'zh', arrange: { on: false }, helpers: planHelpers(o.model.entities, o.layout.desks), ...extra };
  r.draw(state);
  return { canvas, r, state };
}
const texts = (ops) => ops.filter((op) => op[0] === 'fillText').map((op) => op[1]);

test('the clap: hands apart, then together; the birthday hat in gold, unlike any party hat; the box and the cake', () => {
  const look = { skin: '#f1c7a5', hair: '#2b2220', style: 'short', clothes: '#3f6ea8', trim: null, pants: '#2f3e57', accessory: 'none', badge: false };
  const px = (b) => Array.from(b.data).join(',');
  const apart = paintCharacter(look, 'clap', 'down', 0);
  const together = paintCharacter(look, 'clap', 'down', 1);
  assert.notEqual(px(apart), px(together));
  assert.notEqual(px(apart), px(paintCharacter(look, 'stand', 'down', 0)));
  assert.equal(px(apart), px(paintCharacter(look, 'clap', 'down', 2)), 'frames 0 and 2 alike');
  const gold = paintPartyHat(BIRTHDAY_HAT, false);
  for (let v = 0; v < 4; v++) assert.notEqual(px(gold), px(paintPartyHat(v, false)), `not party colouring ${v}`);
  assert.notEqual(px(paintCharacter(look, 'stand', 'down', 0, { party: BIRTHDAY_HAT })), px(paintCharacter(look, 'stand', 'down', 0)));
  for (const th of [THEMES.light, THEMES.dark]) {
    assert.ok(paintBox(th).w > 0 && [...paintBox(th).data].some((v, i) => i % 4 === 3 && v), `a box (${th.name})`);
    assert.notEqual(px(paintCake(th, 0)), px(paintCake(th, 1)), 'the candle flickers');
  }
});

test('drawn: the box on the desk (not while carried), the cake and the birthday hat, the claps standing up, the banner', () => {
  const o = demoOffice();
  o.step(16000);
  const doudou = 'companion:demo-buddy-doudou';
  const yuzu = o.office.actors.get(YUZU);
  const base = draw(o);
  // While she carries it, the box is in her hands, not on her desk.
  const carrying = draw(o, { boxes: new Set([YUZU]) });
  assert.ok(carrying.r.cache.map.has('box|' + THEMES.light.name));
  const handsOnly = carrying.canvas.ops.filter((op) => op[0] === 'drawImage').length;
  yuzu.carry = null;
  const onDesk = draw(o, { boxes: new Set([YUZU]) });
  const withoutBox = draw(o, {}).canvas.ops.filter((op) => op[0] === 'drawImage').length;
  assert.equal(onDesk.canvas.ops.filter((op) => op[0] === 'drawImage').length, withoutBox + 1, 'one box, on her desk');
  assert.equal(handsOnly, withoutBox + 1, 'one box, in her hands');
  yuzu.carry = 'box';
  // The cake (its candle still with reduced motion) and the hat.
  const cake = draw(o, { birthdays: new Set([doudou]) });
  assert.ok([...cake.r.cache.map.keys()].some((k) => k.startsWith('cake|')));
  assert.ok([...cake.r.cache.map.keys()].some((k) => k.includes('|pb|')), 'a birthday hat');
  const still = draw(o, { birthdays: new Set([doudou]), reduced: true });
  assert.ok(still.r.cache.map.has('cake|0|' + THEMES.light.name) && !still.r.cache.map.has('cake|1|' + THEMES.light.name));
  assert.ok(base.r.cache.map.size > 0 && ![...base.r.cache.map.keys()].some((k) => k.startsWith('cake|')), 'none on other days');
  // Clapping: up on their feet (code-drawn people in the clap pose).
  assert.ok([...base.r.cache.map.keys()].some((k) => k.includes('|clap|')), 'someone claps');
  // The banner at the front door; above the New Year's banner when that is there too.
  const words = '欢迎 小柚 加入';
  const plain = draw(o, { welcome: words });
  const ny = draw(o, { welcome: words, banner: 2027 });
  const y = (c) => c.canvas.ops.find((op) => op[0] === 'fillText' && op[1] === words)[3];
  assert.ok(texts(plain.canvas.ops).includes(words));
  assert.ok(y(ny) < y(plain) - 20, 'lifted over the other banner');
  const d = o.layout.door;
  const x = plain.canvas.ops.find((op) => op[0] === 'fillText' && op[1] === words)[2];
  assert.ok(x > d.x * 24 - 24 && x < (d.x + d.w + 1) * 24, 'over the door');
  assert.ok(!texts(base.canvas.ops).includes(words));
});

test("drawn: the new project's desk and chairs only once the movers have put it in place; the movers themselves", () => {
  const o = demoOffice();
  o.step(38000);
  const m = o.office.moves.get(GARDEN);
  assert.ok(m && !m.placed);
  const drawnTeam = (extra = {}) => {
    const canvas = new FakeCanvas();
    const r = new Renderer(canvas);
    r.setTheme(THEMES.light);
    r.setLayout(o.layout);
    r.resize(o.layout, 1, 2);
    const seen = [];
    const orig = r.drawFurniture.bind(r);
    r.drawFurniture = (f, ...a) => {
      seen.push(f);
      return orig(f, ...a);
    };
    const origAt = r.drawFurnitureAt.bind(r);
    r.drawFurnitureAt = (f, ...a) => {
      seen.push(f);
      return origAt(f, ...a);
    };
    r.draw({ reduced: false, office: o.office, model: o.model, tick: 40, now: START + o.t, bubbles: new Map(), hoverId: null, selectedId: null, xmas: false, t: makeT('zh-CN'), lang: 'zh', arrange: { on: false }, helpers: planHelpers(o.model.entities, o.layout.desks), ...extra });
    const of = (f) => f.teamId || (f.owner && o.layout.desks.has(f.owner) ? o.layout.desks.get(f.owner).teamId : null);
    return { r, mine: seen.filter((f) => of(f) === GARDEN && ['desk', 'sharedDesk', 'sharedPlace', 'chair', 'officeChair', 'officeChairBack', 'chairBack', 'chairHigh'].includes(f.type)) };
  };
  const carrying = drawnTeam();
  assert.equal(carrying.mine.length, 0, 'not there yet');
  assert.ok([...carrying.r.cache.map.keys()].some((k) => k.startsWith('c|1|mover|')), 'the movers drawn');
  while (o.office.moves.size) o.step(TICK_MS);
  const placed = drawnTeam();
  assert.ok(placed.mine.length >= 2, 'its desk and chair');
});

test('the group photo has the box, the cake, the birthday hat and the banner as the office was last drawn', () => {
  const o = demoOffice();
  o.step(16000);
  o.office.actors.get(YUZU).carry = null;
  const extra = { welcome: '欢迎 小柚 加入', boxes: new Set([YUZU]), birthdays: new Set(['companion:demo-buddy-doudou']) };
  const { r } = draw(o, extra);
  const photo = new FakeCanvas();
  renderPhoto(photo, { layout: o.layout, from: r, state: r.lastState, date: new Date(START) });
  assert.ok(texts(photo.ops).includes('欢迎 小柚 加入'));
  const plain = draw(o);
  const photo2 = new FakeCanvas();
  renderPhoto(photo2, { layout: o.layout, from: plain.r, state: plain.r.lastState, date: new Date(START) });
  const imgs = (p) => p.ops.filter((op) => op[0] === 'drawImage').length;
  assert.ok(imgs(photo) >= imgs(photo2) + 2, 'the box and the cake');
});

// ── The demo ──────────────────────────────────────────────────────────────────────────────

test('the demo: 小柚 made and in at 16 s, 豆豆 on her 100th day whatever the date, a new project at 36 s', () => {
  const now = START;
  const names = (t) => demoSnapshot(t, now + t).companions.items.map((c) => c.id);
  assert.ok(!names(15999).includes('demo-buddy-yuzu'));
  assert.equal(demoSnapshot(15999, now + 15999).stats.buddies['demo-buddy-yuzu'], undefined);
  const s16 = demoSnapshot(16000, now + 16000);
  assert.equal(s16.companions.items.find((c) => c.id === 'demo-buddy-yuzu').status, 'idle');
  assert.deepEqual(s16.stats.buddies['demo-buddy-yuzu'], { n: 0, since: now + 16000 });
  assert.equal(demoSnapshot(30000, now + 30000).stats.buddies['demo-buddy-yuzu'].since, now + 16000, 'made once');
  assert.equal(demoSnapshot(16000, now + 16000, 'en').companions.items.find((c) => c.id === 'demo-buddy-yuzu').name, 'Yuzu');
  for (const day of [at(2026, 12, 11, 9), at(2027, 3, 28, 1), at(2027, 6, 30, 23, 59), at(2027, 10, 31, 12), at(2028, 2, 29, 12)]) {
    const m = buildModel(demoSnapshot(0, day), { now: day });
    const d = m.entities.get('companion:demo-buddy-doudou');
    assert.deepEqual(anniversaryOf(d.since, day), { kind: 'days', n: 100 }, new Date(day).toString());
    assert.equal(daysIn(m.teams.find((t) => t.id === 'companion:demo-buddy-doudou').desk.since, day), 100, 'the desk says 100 days the same day');
  }
  const before = demoSnapshot(35999, now + 35999).projects.items.map((p) => p.name);
  assert.ok(!before.includes('pixel-garden'));
  const s36 = demoSnapshot(36000, now + 36000);
  const p = s36.projects.items.find((x) => x.name === 'pixel-garden');
  assert.equal(p.since, now + 16000, 'its first task opened 20 s before');
  assert.equal(s36.stats.projects[p.path].since, now + 16000, 'and counted the same');
  assert.equal(p.tasks[0].status, 'running');
});

test('the page: the banner words (names cut short), whose desks have a box, whose day it is; worked out once a minute', async () => {
  const { App } = await import('../src/app.js');
  const now = START + 20000;
  const model = buildModel(demoSnapshot(20000, now), { now });
  const ctx = { model, t: makeT('zh-CN'), _l: () => 'zh' };
  const st = App.prototype._newcomerState.call(ctx, now);
  assert.equal(st.welcome, '欢迎 小柚 加入');
  assert.deepEqual([...st.boxes], [YUZU]);
  assert.deepEqual([...st.birthdays], ['companion:demo-buddy-doudou']);
  assert.equal(App.prototype._newcomerState.call(ctx, now + 1000), st, 'the same minute: kept');
  const en = App.prototype._newcomerState.call({ model, t: makeT('en'), _l: () => 'en' }, now);
  assert.equal(en.welcome, 'Welcome, 小柚!');
  // Two new at once, a long name cut short; nobody new: no banner.
  const two = { model: { entities: new Map([
    ['a', { id: 'a', kind: 'companion', name: '一位名字特别特别长的新同事', since: now - MIN }],
    ['b', { id: 'b', kind: 'companion', name: '小葵', since: now - 2 * MIN }],
  ]) }, t: makeT('zh-CN'), _l: () => 'zh' };
  assert.equal(App.prototype._newcomerState.call(two, now).welcome, '欢迎 一位名字特别特… 和 小葵 加入');
  const none = { model: { entities: new Map() }, t: makeT('zh-CN'), _l: () => 'zh' };
  assert.equal(App.prototype._newcomerState.call(none, now).welcome, '');
});
