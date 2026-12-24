// What the logic page does by itself. It lives as long as Cindy does: without a page of the office it does nothing at all,
// while every page is hidden little, a snapshot goes out when it says something new, and what it learns is kept within limits.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LogicPage } from '../../src/logic.js';
import { ORIGINS_KEPT, SessionTracker } from '../../src/host/sessions.js';

const START = Date.parse('2026-07-08T10:20:00Z');
const MINUTE = 60000;
const iso = (ms) => new Date(ms).toISOString();
const tool = (o) => ({ content: [{ type: 'text', text: JSON.stringify(o) }] });

/** A logic page on a clock of its own, with an office where one buddy and one task are at work. `count` is what happened since `reset`. */
function office() {
  let now = START, seq = 0;
  const due = new Map(), posts = [], count = { timers: 0, calls: 0 };
  const buddy = { id: 'bot1', name: '阿杏', home: { isSelf: true, online: true, deviceName: 'Mac' }, status: 'running', activity: { phase: 'running', workingPhase: 'thinking', startedAt: START }, interactions: [], lastReplyAt: START - 1000 };
  const sessions = [
    { id: 'task1', status: 'active', workspaceKind: 'project', workingDir: '/p/app', messageCount: 5, createdAt: iso(START - 3600000), lastActivityAt: iso(START - 2000), title: '任务' },
    { id: 'talk1', status: 'active', workspaceKind: 'dialogue', source: 'desktop', messageCount: 3, createdAt: iso(START - 3600000), lastActivityAt: iso(START - 4000), title: '对话' },
  ];
  const call = (answer) => async (...a) => { count.calls++; return answer(...a); };
  const host = {
    companions: { list: call(() => ({ companions: [structuredClone(buddy)], observedAt: now })), reply: call(() => ({ reply: { text: '好的', createdAt: START - 1000, truncated: false } })),
      avatar: call(() => ({ src: 'data:image/png;base64,' + 'A'.repeat(400), fallback: '杏' })), watch: call(() => ({ subscriptionId: 's' })), unwatch: call(() => ({})) },
    observe: { projectTasks: call(() => ({ tasks: [{ id: 'task1', title: '任务', status: 'done', lastActivityAt: START - 2000 }] })) },
    host: { call: call((_, name) => name === 'list_sessions' ? tool({ ok: true, sessions, hasMore: false }) : name === 'get_task_digest' ? tool({ ok: true, phase: 'finished', elapsed_minutes: 2, idle_minutes: 1 })
      : name === 'get_chat_history' ? tool({ ok: true, messages: [] }) : name === 'list_history_devices' ? tool({ ok: true, devices: [{ deviceId: 'local', local: true, available: true }] }) : tool({ ok: false, errorCode: 'NOT_FOUND' })) },
  };
  const page = new LogicPage(host, { postMessage: (m) => posts.push(m) }, { now: () => now, setTimeout: (f, ms) => { due.set(++seq, { at: now + ms, f }); return seq; }, clearTimeout: (h) => { due.delete(h); }, fetch: null, locks: null });
  const settle = () => new Promise((r) => setImmediate(r));
  return { page, posts, count, buddy, waiting: due,
    hello: (viewId, visible = true) => page.onMessage({ type: 'hello', viewId, visible }),
    bye: (viewId) => page.onMessage({ type: 'bye', viewId }),
    reset() { posts.length = count.timers = count.calls = 0; },
    snapshots: () => posts.filter((m) => m.type === 'snapshot').length,
    async pass(ms) {
      for (const end = now + ms; ;) {
        for (let i = 0; i < 12; i++) await settle();
        const next = [...due].filter(([, t]) => t.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
        if (!next) { now = end; return; }
        due.delete(next[0]);
        now = Math.max(now, next[1].at);
        count.timers++;
        next[1].f();
      }
    } };
}

/** Minutes with one page that says hello as pages do: every 5 s on show, once a minute while hidden. */
async function minutes(o, n, visible) {
  const each = visible ? 5000 : MINUTE;
  for (let at = 0; at < n * MINUTE; at += each) {
    o.hello('v', visible);
    await o.pass(each);
  }
}

test('without a page the logic page has no timer, asks for nothing and says nothing', async () => {
  const o = office();
  await o.pass(MINUTE);
  assert.deepEqual([o.waiting.size, o.count.timers, o.count.calls, o.posts.length], [0, 0, 0, 0]);
  for (const goes of ['says goodbye', 'just stops saying hello']) {
    o.hello('v');
    await o.pass(10000);
    assert.ok(o.count.calls > 0 && o.waiting.size > 0);
    if (goes === 'says goodbye') o.bye('v');
    await o.pass(goes === 'says goodbye' ? 0 : MINUTE);
    assert.equal(o.waiting.size, 0, goes);
    o.reset();
    await o.pass(60 * MINUTE);
    assert.deepEqual([o.count.timers, o.count.calls, o.posts.length], [0, 0, 0], goes);
  }
});

test('while every page is hidden it wakes up a third as often, and asks and says far less than on show', async () => {
  const seen = {};
  for (const visible of [true, false]) {
    const o = office();
    await minutes(o, 5, visible);
    o.reset();
    await minutes(o, 10, visible);
    seen[visible] = { timers: o.count.timers / 10, calls: o.count.calls / 10, said: o.snapshots() / 10 };
  }
  assert.ok(seen.false.timers <= 20, 'timers a minute while hidden: ' + seen.false.timers);
  assert.ok(seen.false.timers * 3 <= seen.true.timers, `${seen.false.timers} and ${seen.true.timers}`);
  assert.ok(seen.false.calls * 3 <= seen.true.calls, `${seen.false.calls} and ${seen.true.calls}`);
  assert.ok(seen.false.said <= 1 && seen.true.said <= 5, `${seen.false.said} and ${seen.true.said}`);
});

test('what another plugin changed of the board is looked for every 5 seconds on show, every 25 while hidden', async () => {
  for (const [visible, least, most] of [[true, 50, 61], [false, 10, 13]]) {
    const o = office();
    let looks = 0;
    o.page.multica.meet = () => { looks++; };
    await minutes(o, 5, visible);
    assert.ok(looks >= least && looks <= most, `${looks} in 5 minutes, ${visible ? 'on show' : 'hidden'}`);
  }
});

test('a snapshot that says nothing new is sent again only every 15 seconds, one that does at once', async () => {
  const o = office();
  await minutes(o, 3, true);
  o.reset();
  await minutes(o, 1, true);
  assert.ok(o.snapshots() >= 3 && o.snapshots() <= 4, String(o.snapshots()));
  // The same buddies read again a moment after a snapshot: nothing.
  o.page.broadcastNow();
  o.page.broadcastSoon();
  await o.pass(200);
  o.reset();
  await o.page.refreshCompanions();
  o.page.broadcastSoon();
  await o.pass(1000);
  assert.equal(o.snapshots(), 0);
  o.buddy.status = 'idle';
  await o.page.refreshCompanions();
  o.page.broadcastSoon();
  await o.pass(1000);
  assert.equal(o.snapshots(), 1);
  // Only another picture is news too, though a snapshot just says which they are.
  o.page.avatars.clear();
  await o.page.refreshCompanions();
  o.page.broadcastSoon();
  await o.pass(1000);
  assert.equal(o.snapshots(), 2);
});

test('a page that comes gets a snapshot at once, whether or not it says anything new to the others', async () => {
  const o = office();
  await minutes(o, 2, true);
  o.page.broadcastSoon();
  await o.pass(200);
  o.reset();
  o.hello('another');
  assert.equal(o.snapshots(), 1);
  o.hello('another');
  assert.equal(o.snapshots(), 1);
});

test('who sent a task is remembered for a bounded number of sessions, the oldest forgotten first', () => {
  const t = new SessionTracker();
  for (let i = 0; i < ORIGINS_KEPT + 50; i++) {
    t.setOrigin('s' + i, 'bot1', START, false);
    t.originFailed('f' + i, START);
  }
  assert.deepEqual([t.origins.size, t.originFails.size], [ORIGINS_KEPT, ORIGINS_KEPT]);
  assert.deepEqual([t.origins.has('s0'), t.origins.has('s50'), t.originFails.has('f0'), t.originFails.has('f' + (ORIGINS_KEPT + 49))], [false, true, false, true]);
  // One that is asked for again counts as new.
  t.setOrigin('s50', null, START, false);
  t.setOrigin('one more', null, START, false);
  assert.deepEqual([t.origins.has('s50'), t.origins.has('s51'), t.origins.size], [true, false, ORIGINS_KEPT]);
});
