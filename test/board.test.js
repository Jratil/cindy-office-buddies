// The day's summary whiteboard (owner, 2026-12-10: 「今日小结白板：在休息区立一块白板，写着今天做完几个、出错几次、
// 谁最忙、谁等你最久，点白板能看明细。数字都来自办公室本来就读得到的任务状态。」): the numbers (summary.js), where
// the board stands (layout.js), how it is drawn and picked (render.js) and what the page says (app.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { daySummary, dayStart, BOARD_ID } from '../src/summary.js';
import { buildModel } from '../src/model.js';
import { buildLayout } from '../src/layout.js';
import { TILE_FREE, TILE_BLOCKED } from '../src/path.js';
import { Renderer } from '../src/render.js';
import { THEMES } from '../src/palette.js';
import { Office } from '../src/behavior.js';
import { demoSnapshot } from '../src/demo.js';
import { App } from '../src/app.js';
import { makeT } from '../src/i18n.js';

const NOW = new Date(2027, 1, 1, 15, 0).getTime(); // 3 pm local
const MIN = 60000;
const H = 60 * MIN;

/** A day in the office: what finished, what went wrong, who waits, who did what, today and yesterday. */
function daySnapshot(now = NOW) {
  const buddy = (id, name, status, last, extra = {}) => ({ id, name, home: { isSelf: true, online: true }, interactions: [], status, activity: { phase: status, lastActivityAt: last }, ...extra });
  return {
    v: 1,
    observedAt: now,
    companions: {
      state: 'ok',
      items: [
        buddy('a', '阿杏', 'running', now - MIN),
        buddy('b', '小满', 'idle', now - 20 * H), // nothing of its own today, a group chat did finish
        buddy('c', '豆豆', 'unread', now - 10 * MIN, { unread: true, reply: { text: '好了', createdAt: now - 10 * MIN } }),
        buddy('d', '老周', 'idle', now - 30 * H), // busy only in a group chat now
      ],
    },
    projects: {
      state: 'ok',
      items: [
        {
          path: '/code/alpha',
          name: 'alpha',
          state: 'ok',
          tasks: [
            { id: 't1', title: '做完一个', status: 'done', lastActivityAt: now - 2 * H },
            { id: 't2', title: '昨天做完的', status: 'done', lastActivityAt: now - 16 * H }, // 23:00 yesterday: a quiet desk now
            { id: 't3', title: '今天出错', status: 'error', lastActivityAt: now - 5 * MIN, detail: { errorText: 'boom' } },
            { id: 't4', title: '昨天出错', status: 'error', lastActivityAt: now - 20 * H, detail: { errorText: 'old' } },
            { id: 't5', title: '等你回答', status: 'awaiting', lastActivityAt: now - 40 * MIN, detail: { question: '用哪个？', waitingKind: 'question' } },
            { id: 't6', title: '阿杏派的', status: 'running', lastActivityAt: now - MIN, companionId: 'a' },
          ],
        },
        { path: '/code/beta', name: 'beta', state: 'ok', tasks: [{ id: 't7', title: '在跑', status: 'running', lastActivityAt: now - MIN }, { id: 't8', title: '也做完了', status: 'done', lastActivityAt: now - 3 * H }] },
      ],
    },
    sessions: {
      state: 'ok',
      items: [
        { id: 's1', title: '等权限', phase: 'waiting-permission', lastActivityAt: now - 90 * MIN, interactions: [{ ref: null, kind: 'permission', title: 'Write' }] },
        { id: 's2', title: '阿杏的对话', phase: 'running', kind: 'dialogue', companionId: 'a', lastActivityAt: now - MIN },
        { id: 's3', title: '小满的群聊', phase: 'finished', kind: 'companionSide', companionId: 'b', lastActivityAt: now - 30 * MIN },
        { id: 's4', title: '老周的群聊', phase: 'running', kind: 'companionSide', companionId: 'd', lastActivityAt: now - MIN },
        { id: 'w1', role: 'worker', parentId: 't6', title: '专家出错', phase: 'errored', lastActivityAt: now - MIN },
        { id: 'w2', role: 'worker', parentId: 't3', title: '跟着出错', phase: 'errored', lastActivityAt: now - 2 * MIN },
      ],
    },
  };
}

test('"today" starts at local midnight', () => {
  assert.equal(dayStart(NOW), new Date(2027, 1, 1).getTime());
  assert.equal(dayStart(new Date(2027, 1, 1, 0, 0).getTime()), new Date(2027, 1, 1).getTime());
  assert.equal(dayStart(new Date(2027, 1, 1, 23, 59, 59).getTime()), new Date(2027, 1, 1).getTime());
});

test('done and errors: what happened today and is still so, each once, the latest first', () => {
  const model = buildModel(daySnapshot(), { now: NOW });
  const s = daySummary(model, NOW);
  assert.equal(s.since, dayStart(NOW));
  // Done: the buddy who replied, and two tasks; not the one finished last night (a quiet desk now).
  assert.deepEqual(s.done.map((e) => e.id), ['companion:c', 'task:t1', 'task:t8']);
  assert.ok(model.entities.get('task:t2').quiet, 'yesterday\'s is still in the office, as an empty desk');
  // Errors: today's task, and a specialist stuck while its task works; not yesterday's error, nor
  // the specialist whose task shows the same error.
  assert.deepEqual(s.errors.map((e) => e.id), ['session:w1', 'task:t3']);
  // Waiting for the owner now: the longest first, from their last activity.
  assert.deepEqual(s.waiting.map((w) => [w.e.id, w.ms]), [['session:s1', 90 * MIN], ['task:t5', 40 * MIN]]);
  // A day later everything above is yesterday's.
  const next = new Date(2027, 1, 2, 0, 30).getTime();
  const later = daySummary(model, next);
  assert.deepEqual([later.done.length, later.errors.length], [0, 0]);
  assert.equal(later.waiting.length, 2, 'whoever still waits is still waiting');
});

test('busiest: the buddy or project that handled the most today; a buddy counts what it sent out and its group chats', () => {
  const s = daySummary(buildModel(daySnapshot(), { now: NOW }), NOW);
  const n = Object.fromEntries(s.busiest.map((r) => [r.name, [r.n, r.running, r.kind]]));
  // alpha: done today, two stuck on an error now (one from yesterday), one waiting, one running;
  // not the desk finished last night. beta: one running, one done today.
  assert.deepEqual(n.alpha, [5, 1, 'project']);
  assert.deepEqual(n.beta, [2, 1, 'project']);
  // 阿杏: its own chat, the task it sent to alpha and a conversation in its own area (once each).
  assert.deepEqual(n['阿杏'], [3, 3, 'companion']);
  // 小满: nothing of its own today, its group chat finished; 老周: busy only in a group chat, counted once.
  assert.deepEqual(n['小满'], [1, 0, 'companion']);
  assert.deepEqual(n['老周'], [1, 1, 'companion']);
  assert.deepEqual(n['豆豆'], [1, 0, 'companion']);
  assert.equal(s.busiest[0].name, 'alpha');
  assert.ok(s.busiest.every((r, i) => i === 0 || r.n <= s.busiest[i - 1].n), 'the most first');
  // No specialist is anyone's (they help a task already counted), no conversation of the owner's.
  assert.ok(!s.busiest.some((r) => r.kind !== 'companion' && r.kind !== 'project'));
  // A quiet day: nobody.
  const quiet = daySummary(buildModel(daySnapshot(), { now: NOW }), new Date(2027, 1, 3, 9).getTime());
  assert.ok(quiet.busiest.every((r) => r.running || r.n > 0));
  assert.deepEqual(daySummary(null, NOW), { since: dayStart(NOW), now: NOW, done: [], errors: [], busiest: [], waiting: [], stuck: [] });
});

test('the demo office has something on every line of the board', () => {
  const s = daySummary(buildModel(demoSnapshot(0, NOW), { now: NOW }), NOW);
  assert.ok(s.done.length > 0 && s.errors.length > 0 && s.busiest.length > 0 && s.waiting.length > 0);
});

// ── Where it stands ───────────────────────────────────────────────────────────────────────────

const TEAMS = buildModel(demoSnapshot(0, NOW), { now: NOW });

test('the board stands in the lounge with the cat, beside the coffee bar, at every width from 16 tiles, both styles, clear of everything', () => {
  for (const style of ['open', 'rooms']) {
    for (let w = 16; w <= 90; w += 2) {
      const L = buildLayout(TEAMS.teams, w, new Map(), { entities: TEAMS.entities, style });
      const boards = L.furniture.filter((f) => f.type === 'summaryBoard');
      const where = `${style} ${w}`;
      assert.equal(boards.length, 1, `${where}: one board`);
      const b = boards[0];
      assert.deepEqual([b.w, b.h], [4, 2], where);
      const z = L.lounge;
      assert.ok(z && (z.theme === 'main' || z.theme === 'mixed'), `${where}: the lounge with the cat`);
      assert.ok(b.x > z.x && b.x + b.w < z.x + z.w, `${where}: inside it, its end columns free`);
      const wallRow = L.furniture.filter((f) => f.lounge && f.y === b.y && f.type !== 'summaryBoard');
      assert.ok(wallRow.length >= 2, `${where}: with the pieces along the back`);
      const coffee = wallRow.find((f) => f.type === 'coffeeBar');
      assert.ok(coffee && coffee.x + coffee.w + 1 <= b.x, `${where}: the coffee bar on its left`);
      // Its tiles are taken, nothing else stands on them, and the walkway in front is free.
      for (let y = b.y; y < b.y + b.h; y++) for (let x = b.x; x < b.x + b.w; x++) assert.equal(L.grid.get(x, y), TILE_BLOCKED, `${where}: ${x},${y}`);
      const flat = new Set(['loungeRug', 'loungeFloor', 'rug', 'carpet']);
      for (const f of L.furniture) {
        if (f === b || flat.has(f.type) || f.walkable) continue;
        const apart = f.x + f.w <= b.x || b.x + b.w <= f.x || f.y + f.h <= b.y || b.y + b.h <= f.y;
        assert.ok(apart, `${where}: clear of ${f.type} at ${f.x},${f.y}`);
      }
      for (let x = b.x; x < b.x + b.w; x++) assert.equal(L.grid.get(x, b.y + b.h), TILE_FREE, `${where}: the way in front of it`);
      // Every lounge piece keeps a tile from the next one (none squeezed in).
      const row = wallRow.concat([b]).sort((p, q) => p.x - q.x);
      for (let i = 1; i < row.length; i++) assert.ok(row[i].x >= row[i - 1].x + row[i - 1].w + 1, `${where}: a tile between ${row[i - 1].type} and ${row[i].type}`);
    }
  }
});

// ── Drawn and picked ──────────────────────────────────────────────────────────────────────────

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
          return (...a) => canvas.ops.push([String(k), ...a]);
        },
        set(t, k, v) {
          t[k] = v;
          return true;
        },
      });
    }
    return this.ctx;
  }
}
class FakeImageData {
  constructor(data, width, height) {
    Object.assign(this, { data, width, height });
  }
}

/** The demo's floor plan with nobody in it (nobody stands in front of the board), drawn once. */
function drawBoard(style, board) {
  globalThis.OffscreenCanvas = FakeCanvas;
  globalThis.ImageData = FakeImageData;
  const L = buildLayout(TEAMS.teams, 60, new Map(), { entities: TEAMS.entities, style });
  const office = new Office(L, { now: NOW, seed: 7 });
  office.sync(new Map(), NOW);
  const canvas = new FakeCanvas();
  const r = new Renderer(canvas);
  r.setTheme(THEMES.dark);
  r.setLayout(L);
  r.resize(L, 1, 2);
  r.draw({ reduced: true, office, model: TEAMS, tick: 0, now: NOW, bubbles: new Map(), hoverId: BOARD_ID, selectedId: null, xmas: false, board, t: makeT('zh-CN'), lang: 'zh', arrange: { on: false, sel: null, drag: null, drop: null } });
  return { r, L, text: canvas.ops.filter((op) => op[0] === 'fillText').map((op) => op[1]) };
}

const VIEW = { title: '今日小结', counts: [{ label: '做完', value: '4', tone: 'done' }, { label: '出错', value: '0', tone: null }], lines: [{ label: '最忙', value: 'office-buddies' }, { label: '等最久', value: '小满' }] };

test('the board shows what the page gives it, and a click on it picks it; given nothing, there is no board', () => {
  for (const style of ['open', 'rooms']) {
    const { r, L, text } = drawBoard(style, VIEW);
    for (const s of ['今日小结', '做完', '4', '出错', '0', '最忙', '等最久', '小满']) assert.ok(text.includes(s), `${style}: ${s}`);
    assert.ok(text.some((s) => s.startsWith('office-')), `${style}: the name, cut to the board`);
    const f = L.furniture.find((x) => x.type === 'summaryBoard');
    const b = r.boardRect;
    assert.ok(b && b.x === f.x * 24 && b.y + b.h === (f.y + f.h) * 24, `${style}: drawn on its tiles`);
    assert.deepEqual(r.hitTest(b.x + b.w / 2, b.y + 20, null), { id: BOARD_ID, board: true }, `${style}: picked`);
    assert.deepEqual(r.boardBox(), { x: b.x, y: b.y, w: b.w, h: b.h });
    const none = drawBoard(style, null);
    assert.ok(!none.text.includes('今日小结'), `${style}: no words without a summary`);
    assert.equal(none.r.boardRect, null);
    assert.notDeepEqual(none.r.hitTest(b.x + b.w / 2, b.y + 20, null), { id: BOARD_ID, board: true });
  }
});

// ── What the page says ────────────────────────────────────────────────────────────────────────

test('the page puts the day into words: the board in short, one sentence, both languages; Tab reaches the board in its place', () => {
  const app = new App({ mode: 'standalone' });
  app.model = buildModel(daySnapshot(), { now: NOW });
  app._updateSummary(NOW);
  assert.deepEqual(app.boardView, {
    title: '今日小结',
    // Since 0.1.6+: perhaps stuck and the cat petted today too (§30).
    counts: [{ label: '做完', value: '3', tone: 'done' }, { label: '出错', value: '2', tone: 'error' }, { label: '卡住', value: '0', tone: null }, { label: '撸猫', value: '0', tone: null }],
    lines: [{ label: '最忙', value: 'alpha' }, { label: '等最久', value: '等权限' }],
  });
  assert.equal(app._boardSay(), '今天做完 3 个，出错 2 次；最忙的是alpha（经手 5 个）；等权限等你最久（1 小时 30 分钟）。');
  app.lang = 'en';
  app.t = makeT('en');
  app._updateSummary(NOW);
  assert.deepEqual(app.boardView.counts.map((c) => c.label), ['Done', 'Errors', 'Stuck?', 'Cat pets']);
  assert.deepEqual(app.boardView.lines.map((l) => l.label), ['Busiest', 'Longest wait']);
  assert.equal(app._boardSay(), 'Today 3 done, 2 errors; busiest: alpha (5 handled); waiting longest: 等权限 (1 h 30 min).');
  assert.equal(app._dayLabel(NOW), 'Feb 1');
  // Nothing done, nothing wrong, nobody waiting: dashes on the board, no tones.
  app.model = buildModel({ v: 1, observedAt: NOW, companions: { state: 'ok', items: [] }, projects: { state: 'ok', items: [] }, sessions: { state: 'ok', items: [] } }, { now: NOW });
  app._updateSummary(NOW);
  assert.deepEqual(app.boardView.counts.map((c) => [c.value, c.tone]), [['0', null], ['0', null], ['0', null], ['0', null]]);
  assert.deepEqual(app.boardView.lines.map((l) => l.value), ['—', '—']);
  assert.equal(app._boardSay(), 'Today 0 done, 0 errors.');
  // Keyboard: the board where it stands among the desks (people at desks above it come first).
  app.lang = 'zh-CN';
  app.t = makeT('zh-CN');
  app.model = TEAMS;
  app.layout = buildLayout(TEAMS.teams, 60, new Map(), { entities: TEAMS.entities, style: 'open' });
  app._updateSummary(NOW);
  const order = app._navOrder();
  assert.equal(order.filter((id) => id === BOARD_ID).length, 1);
  const board = app.layout.furniture.find((f) => f.type === 'summaryBoard');
  const i = order.indexOf(BOARD_ID);
  for (const id of order.slice(0, i)) {
    const e = TEAMS.entities.get(id);
    const d = app.layout.desks.get(e.parentId || id); // a helper goes with the desk it helps
    assert.ok(d && d.seat.y <= board.y, `${id} comes before the board`);
  }
  assert.ok(order.slice(i + 1).every((id) => {
    const e = TEAMS.entities.get(id);
    const d = app.layout.desks.get(e.parentId || id);
    return !d || d.seat.y >= board.y;
  }), 'and the rest after it');
});
