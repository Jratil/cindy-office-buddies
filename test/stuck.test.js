// Perhaps stuck (owner, 2026-12-11: 「卡住了会冒汗：正在干活的人如果 20 分钟没有任何新动静，头上转一个小沙漏、冒汗。
// 白板上多一行「可能卡住 N 个」，侧栏写「已经 25 分钟没有新动静」」): the sign of life comes from the logic page (a new
// message in the session list, the host's idle minutes in a digest), the rules from cues.js; waiting for you and
// failures never count, and anything new puts it right at once.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { STUCK_AFTER_MS, WAVE_AFTER_MS, quietMs, looksStuck, stuckList } from '../src/cues.js';
import { SessionTracker } from '../src/sessions.js';
import { LogicPage } from '../src/logic.js';
import { buildModel } from '../src/model.js';
import { iconFor } from '../src/render.js';
import { paintStuckIcon } from '../src/sprites.js';
import { THEMES } from '../src/palette.js';
import { daySummary } from '../src/summary.js';
import { demoSnapshot } from '../src/demo.js';
import { App } from '../src/app.js';
import { makeT } from '../src/i18n.js';

const NOW = Date.parse('2026-12-11T10:00:00+08:00');
const MIN = 60000;
const iso = (ms) => new Date(ms).toISOString();
const tool = (obj) => ({ content: [{ type: 'text', text: JSON.stringify(obj) }] });

// ── The rules (cues.js) ─────────────────────────────────────────────────────────────────────

test('twenty minutes, next to the waits; only someone at work, and only when it is known', () => {
  assert.equal(STUCK_AFTER_MS, 20 * MIN);
  assert.ok(STUCK_AFTER_MS > WAVE_AFTER_MS, 'in the same place as the other numbers');
  const e = (status, quiet) => ({ id: 'x', status, quietSince: quiet == null ? 0 : NOW - quiet });
  assert.equal(quietMs(e('running', 25 * MIN), NOW), 25 * MIN);
  assert.equal(looksStuck(e('running', 25 * MIN), NOW), true);
  assert.equal(looksStuck(e('running', 20 * MIN - 1), NOW), false, 'not yet');
  assert.equal(looksStuck(e('running', 20 * MIN), NOW), true);
  assert.equal(looksStuck(e('awaiting', 60 * MIN), NOW), false, 'waiting for you is not stuck');
  assert.equal(looksStuck(e('error', 60 * MIN), NOW), false, 'a failure stays a failure');
  assert.equal(looksStuck(e('done', 60 * MIN), NOW), false);
  assert.equal(looksStuck(e('running', null), NOW), false, 'nobody knows: nothing said');
  assert.equal(looksStuck({ id: 'x', status: 'running', quietSince: NOW + 5000 }, NOW), false, 'a clock ahead');
  const list = stuckList([e('running', 25 * MIN), { ...e('running', 40 * MIN), id: 'a' }, e('awaiting', 90 * MIN), { ...e('running', 3 * MIN), id: 'b' }], NOW);
  assert.deepEqual(list.map((s) => [s.e.id, s.ms / MIN]), [['a', 40], ['x', 25]], 'the longest quiet first');
});

// ── Signs of life (sessions.js) ─────────────────────────────────────────────────────────────

const row = (id, mc, la, extra = {}) => ({ id, status: 'active', workspaceKind: 'dialogue', source: 'desktop', messageCount: mc, lastActivityAt: iso(la), title: id, deviceId: 'local', ...extra });

test('a sign of life: a new message, a new last-activity time, the host\'s idle minutes; else quiet since first seen', () => {
  const t = new SessionTracker();
  const ctx = { projectPaths: new Set(), discoveryReady: true };
  const start = NOW - 2 * 3600 * 1000; // the turn started two hours ago
  t.ingest([row('a', 100, start)], ctx, NOW);
  assert.equal(t.lastMotion('a'), NOW, 'first seen now: not taken as quiet for two hours');
  t.ingest([row('a', 100, start)], ctx, NOW + 15 * MIN);
  assert.equal(t.lastMotion('a'), NOW, 'nothing new since: quiet since it was first seen');
  t.ingest([row('a', 140, start)], ctx, NOW + 16 * MIN);
  assert.equal(t.lastMotion('a'), NOW + 16 * MIN, 'a new message');
  t.ingest([row('a', 140, NOW + 17 * MIN)], ctx, NOW + 17 * MIN);
  assert.equal(t.lastMotion('a'), NOW + 17 * MIN, 'a new last-activity time');
  // A digest knows better than "since first seen": the host says it has been idle for 40 minutes.
  const u = new SessionTracker();
  u.ingest([row('b', 5, start)], ctx, NOW);
  u.setDigest('b', { phase: 'running', idleMinutes: 40 }, NOW);
  assert.equal(u.lastMotion('b'), NOW - 40 * MIN);
  // A digest kept elsewhere (a project task's): told.
  const v = new SessionTracker();
  v.ingest([row('c', 5, start)], ctx, NOW);
  assert.equal(v.lastMotion('c', NOW - 33 * MIN), NOW - 33 * MIN);
  // The turn's last-activity time is a sign of life too (it started then).
  const w = new SessionTracker();
  w.ingest([row('d', 5, NOW - 2 * MIN)], ctx, NOW);
  assert.equal(w.lastMotion('d', NOW - 33 * MIN), NOW - 2 * MIN);
});

test('not in its computer\'s latest list: nobody knows (never stuck for want of news); each computer on its own', () => {
  const t = new SessionTracker();
  const ctx = { projectPaths: new Set(), discoveryReady: true };
  t.ingest([row('a', 1, NOW), row('b', 1, NOW)], ctx, NOW);
  t.ingest([row('a', 1, NOW)], ctx, NOW + MIN); // b fell out of the list
  assert.equal(t.lastMotion('a'), NOW);
  assert.equal(t.lastMotion('b'), 0);
  // Another computer's list comes at other times: the local rows are still known.
  t.ingest([row('r1', 1, NOW, { deviceId: 'dev2', deviceName: 'Mac' })], ctx, NOW + 2 * MIN);
  assert.equal(t.lastMotion('a'), NOW, 'local, from the latest local list');
  assert.equal(t.lastMotion('dev2::r1'), NOW + 2 * MIN);
  assert.equal(t.lastMotion('nope'), 0);
});

test('a buddy\'s sign of life is its latest over its own conversation and its chats', () => {
  const t = new SessionTracker();
  const ctx = { projectPaths: new Set(), discoveryReady: true };
  t.ingest([row('main', 10, NOW - 50 * MIN, { companion: { id: 'bot1', role: 'canonical' } }), row('side', 3, NOW - 50 * MIN, { companion: { id: 'bot1', role: 'channel' } }), row('other', 3, NOW, { companion: { id: 'bot2', role: 'canonical' } })], ctx, NOW - 30 * MIN);
  t.ingest([row('main', 10, NOW - 50 * MIN, { companion: { id: 'bot1', role: 'canonical' } }), row('side', 4, NOW - 50 * MIN, { companion: { id: 'bot1', role: 'channel' } }), row('other', 3, NOW, { companion: { id: 'bot2', role: 'canonical' } })], ctx, NOW - 5 * MIN);
  assert.equal(t.companionMotion('bot1'), NOW - 5 * MIN, 'its chat moved');
  assert.equal(t.companionMotion('nobody'), 0);
});

// ── The logic page ──────────────────────────────────────────────────────────────────────────

function logicHost(clock, state) {
  const sessions = () => [
    { id: 'main1', status: 'active', companion: { id: 'bot1', role: 'canonical' }, workspaceKind: 'dialogue', messageCount: state.mainMc, lastActivityAt: iso(NOW - 60 * MIN), title: '主对话' },
    { id: 'task1', status: 'active', workspaceKind: 'project', workingDir: '/p/app', messageCount: state.taskMc, lastActivityAt: iso(NOW - 90 * MIN), title: '任务' },
    { id: 'dlg1', status: 'active', workspaceKind: 'dialogue', source: 'desktop', messageCount: state.dlgMc, lastActivityAt: iso(NOW - 70 * MIN), title: '对话' },
  ];
  return {
    companions: {
      list: async () => ({ companions: [{ id: 'bot1', name: '阿杏', home: { isSelf: true, online: true, deviceName: 'Mac' }, status: 'running', activity: { phase: 'running' }, interactions: [], lastReplyAt: NOW - 100 }], observedAt: clock.now }),
      reply: async () => ({ reply: null }),
      avatar: async () => ({ src: null, fallback: '杏' }),
      watch: async () => ({ subscriptionId: 'sub1' }),
      unwatch: async () => ({}),
    },
    observe: {
      projectTasks: async ({ project }) => {
        if (project !== '/p/app') throw Object.assign(new Error('TARGET_UNAVAILABLE'), { code: 'TARGET_UNAVAILABLE' });
        return { tasks: [{ id: 'task1', title: '任务', status: state.taskStatus, lastActivityAt: NOW - 90 * MIN }] };
      },
    },
    host: {
      call: async (server, name, args) => {
        if (name === 'list_sessions') return tool({ ok: true, sessions: sessions(), hasMore: false });
        if (name === 'get_task_digest') {
          state.digests.push(args.session_id);
          if (args.session_id === 'task1') return tool({ ok: true, phase: state.taskStatus === 'running' ? 'running' : 'waiting-answer', elapsed_minutes: 90, idle_minutes: state.taskIdle });
          return tool({ ok: true, phase: 'running', elapsed_minutes: 70, idle_minutes: state.dlgIdle });
        }
        if (name === 'get_chat_history') return tool({ ok: true, messages: [] });
        return tool({ ok: false, errorCode: 'NOT_FOUND' });
      },
    },
    onHostMessage: () => {},
  };
}

test('the snapshot carries each worker\'s sign of life: the host\'s idle minutes at first, then every new message', async () => {
  const clock = { now: NOW };
  const state = { mainMc: 10, taskMc: 100, dlgMc: 20, taskIdle: 26, dlgIdle: 31, taskStatus: 'running', digests: [] };
  const p = new LogicPage(logicHost(clock, state), { postMessage: () => {} }, { now: () => clock.now, setTimeout: () => 0, clearTimeout: () => {} });
  p.onMessage({ type: 'hello', viewId: 'v1', visible: true });
  await p.startCompanions();
  await p.refreshCompanions();
  await p.pollSessions(true);
  await p.pollTasks();
  await p.pollSessions(); // the running task's digest comes after the others
  let s = p.snapshot();
  const task = () => s.projects.items[0].tasks[0];
  const dlg = () => s.sessions.items.find((x) => x.id === 'dlg1');
  assert.ok(state.digests.includes('task1'), 'a task at work gets a digest too');
  assert.equal(task().quietSince, NOW - 26 * MIN, 'what the host said');
  assert.equal(dlg().quietSince, NOW - 31 * MIN);
  assert.equal(s.companions.items[0].quietSince, NOW, 'the buddy: quiet since first seen (no digest for its own conversation)');
  // Ten seconds on, a new message in the task: it is moving again.
  clock.now = NOW + 10000;
  state.taskMc = 101;
  await p.pollSessions();
  s = p.snapshot();
  assert.equal(task().quietSince, NOW + 10000);
  assert.equal(dlg().quietSince, NOW - 31 * MIN, 'the conversation did not move');
  // Not asked again while it is moving, or within 5 minutes.
  const asked = state.digests.filter((id) => id === 'task1').length;
  clock.now = NOW + 60000;
  await p.pollSessions();
  assert.equal(state.digests.filter((id) => id === 'task1').length, asked);
  // Waiting for you: no sign of life is sent at all (never stuck).
  state.taskStatus = 'awaiting';
  await p.pollTasks();
  s = p.snapshot();
  assert.equal(task().status, 'awaiting');
  assert.equal(task().quietSince, undefined);
});

// ── The page ────────────────────────────────────────────────────────────────────────────────

const snap = (tasks, sessions = [], companions = []) => ({ v: 1, observedAt: NOW, companions: { state: 'ok', items: companions }, projects: { state: 'ok', items: [{ path: '/p/a', name: 'a', state: 'ok', tasks }] }, sessions: { state: 'ok', items: sessions } });

test('the model keeps the sign of life of someone at work only; a buddy busy in a chat gets the chat\'s', () => {
  const m = buildModel(snap(
    [{ id: 't1', title: 'T1', status: 'running', lastActivityAt: NOW, quietSince: NOW - 25 * MIN }, { id: 't2', title: 'T2', status: 'awaiting', lastActivityAt: NOW, quietSince: NOW - 25 * MIN }, { id: 't3', title: 'T3', status: 'running', lastActivityAt: NOW, quietSince: 'soon' }],
    [{ id: 'c1', title: '群聊', phase: 'running', kind: 'companionSide', companionId: 'bot1', lastActivityAt: NOW, quietSince: NOW - 22 * MIN }],
    [{ id: 'bot1', name: '阿杏', status: 'idle', activity: { phase: 'idle' }, interactions: [] }],
  ), { now: NOW });
  assert.equal(m.entities.get('task:t1').quietSince, NOW - 25 * MIN);
  assert.equal(m.entities.get('task:t2').quietSince, 0, 'waiting for you');
  assert.equal(m.entities.get('task:t3').quietSince, 0, 'not a time: not known');
  const buddy = m.entities.get('companion:bot1');
  assert.deepEqual([buddy.status, buddy.quietSince], ['running', NOW - 22 * MIN]);
});

test('over the head: an hourglass instead of the work icon, turning over; never over a "?" or "!"', () => {
  const a = (status, quiet, phase = 'thinking') => ({ mode: 'sitting', entity: { status, phase, quietSince: NOW - quiet } });
  assert.deepEqual(iconFor(a('running', 25 * MIN), NOW), { kind: 'stuck' });
  assert.deepEqual(iconFor(a('running', 5 * MIN), NOW), { kind: 'phase', phase: 'thinking' });
  assert.deepEqual(iconFor(a('awaiting', 60 * MIN), NOW), { kind: 'awaiting' });
  assert.deepEqual(iconFor(a('error', 60 * MIN), NOW), { kind: 'error' });
  assert.equal(iconFor({ ...a('running', 25 * MIN), mode: 'walking' }, NOW), null);
  const frames = [0, 1, 2, 3].map((f) => Buffer.from(paintStuckIcon(f, THEMES.light).data).toString('base64'));
  assert.equal(new Set(frames).size, 4, 'four different frames: the sand runs down, then it turns over');
  const sand = (f) => {
    const b = paintStuckIcon(f, THEMES.light);
    let top = 0;
    let bottom = 0;
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
      const i = (y * 16 + x) * 4;
      if (b.data[i + 3] && b.data[i] === 0xc9 && b.data[i + 1] === 0xa2 && b.data[i + 2] === 0x6b) y < 8 ? top++ : bottom++;
    }
    return [top, bottom];
  };
  assert.ok(sand(0)[0] > sand(0)[1] && sand(2)[0] < sand(2)[1], 'the sand runs from the top bulb to the bottom');
});

test('the whiteboard counts who looks stuck (a specialist with the one it helps once), the longest quiet first', () => {
  const m = buildModel(snap([
    { id: 't1', title: 'T1', status: 'running', lastActivityAt: NOW, quietSince: NOW - 25 * MIN },
    { id: 't2', title: 'T2', status: 'running', lastActivityAt: NOW, quietSince: NOW - 45 * MIN },
    { id: 't3', title: 'T3', status: 'running', lastActivityAt: NOW, quietSince: NOW - 2 * MIN },
  ], [{ id: 'w1', role: 'worker', parentId: 't1', title: '帮手', phase: 'running', lastActivityAt: NOW, quietSince: NOW - 30 * MIN }]), { now: NOW });
  const s = daySummary(m, NOW);
  assert.deepEqual(s.stuck.map((x) => [x.e.id, x.ms / MIN]), [['task:t2', 45], ['task:t1', 25]]);
});

test('the page says it: the hover card, the board in short and in one sentence, both languages', () => {
  const m = buildModel(snap([{ id: 't1', title: '整理设计规范', status: 'running', lastActivityAt: NOW - 30 * MIN, quietSince: NOW - 25 * MIN }]), { now: NOW });
  for (const [lang, line, label, say] of [['zh-CN', '已经 25 分钟没有新动静', '卡住', '可能卡住 1 个'], ['en', 'nothing new for 25 min', 'Stuck?', '1 perhaps stuck']]) {
    const ctx = { t: makeT(lang), model: m, office: null, prefs: { style: 'open' }, _l: () => (lang === 'en' ? 'en' : 'zh'), _breakActivity: () => null, _teamTitle: App.prototype._teamTitle };
    const realNow = Date.now;
    Date.now = () => NOW;
    try {
      assert.ok(App.prototype._cardHtml.call(ctx, m.entities.get('task:t1')).includes(line), `${lang}: card`);
    } finally {
      Date.now = realNow;
    }
    const app = new App({ mode: 'standalone' });
    app.lang = lang;
    app.t = makeT(lang);
    app.model = m;
    app._updateSummary(NOW);
    assert.deepEqual(app.boardView.counts[2], { label, value: '1', tone: 'stuck' }, `${lang}: board`);
    assert.ok(app._boardSay().includes(say), `${lang}: ${app._boardSay()}`);
  }
});

test('the demo: one task stuck from a second in, moving again at 30 s, stuck again the next round', () => {
  const at = (t) => buildModel(demoSnapshot(t, NOW), { now: NOW }).entities.get('task:demo-t11');
  assert.equal(looksStuck(at(0), NOW), false, 'the first snapshot as it always was');
  assert.equal(looksStuck(at(1000), NOW), true);
  assert.equal(quietMs(at(1000), NOW), 25 * MIN);
  assert.equal(looksStuck(at(31000), NOW), false, 'moving again');
  assert.equal(looksStuck(at(41000), NOW), true);
  const m = buildModel(demoSnapshot(5000, NOW), { now: NOW });
  assert.deepEqual(daySummary(m, NOW).stuck.map((s) => s.e.id), ['task:demo-t11'], 'nobody else');
});
