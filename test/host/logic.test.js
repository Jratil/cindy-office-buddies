import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LogicPage, parseToolResult, errorCode, CallQueue, HOST_TOOLS } from '../../src/logic.js';

const NOW = Date.parse('2026-12-04T12:00:00Z');
const iso = (ms) => new Date(ms).toISOString();
const tool = (obj) => ({ content: [{ type: 'text', text: JSON.stringify(obj) }] });

function fakeHost(overrides = {}) {
  const calls = [];
  const sessions = [
    { id: 'main1', status: 'active', companion: { id: 'bot1', role: 'canonical' }, workspaceKind: 'dialogue', messageCount: 9, lastActivityAt: iso(NOW - 1000), title: '主对话' },
    { id: 'task1', status: 'active', workspaceKind: 'project', workingDir: '/p/app', userSendAt: iso(NOW), messageCount: 50, lastActivityAt: iso(NOW - 2000), title: '任务' },
    { id: 'task2', status: 'active', workspaceKind: 'project', workingDir: '/p/app/.cindy-worktrees/x', messageCount: 5, lastActivityAt: iso(NOW - 3000), title: '委派' },
    { id: 'dlg1', status: 'active', workspaceKind: 'dialogue', source: 'desktop', messageCount: 3, lastActivityAt: iso(NOW - 4000), title: '独立对话' },
    { id: 'old', status: 'active', workspaceKind: 'project', workingDir: '/gone', messageCount: 3, lastActivityAt: iso(NOW - 5000), title: '旧目录' },
  ];
  const host = {
    companions: {
      list: async () => ({ companions: [{ id: 'bot1', name: '阿杏', home: { isSelf: true, online: true, deviceName: 'Mac' }, status: 'running', activity: { phase: 'running', workingPhase: 'thinking' }, interactions: [], lastReplyAt: NOW - 100 }], observedAt: NOW }),
      reply: async () => ({ reply: { text: '好的，已经改完。\n细节如下', createdAt: NOW - 100, truncated: false } }),
      avatar: async () => ({ src: null, fallback: '杏' }),
      watch: async () => ({ subscriptionId: 'sub1' }),
      unwatch: async () => ({}),
      open: async (a) => { calls.push(['companions.open', a]); return { opened: true }; },
    },
    observe: {
      projectTasks: async ({ project }) => {
        calls.push(['projectTasks', project]);
        if (project !== '/p/app') { const e = new Error('TARGET_UNAVAILABLE'); e.code = 'TARGET_UNAVAILABLE'; throw e; }
        return { tasks: [
          { id: 'task1', title: '任务', status: 'running', lastActivityAt: NOW - 2000 },
          { id: 'task2', title: '委派', status: 'awaiting', lastActivityAt: NOW - 3000 },
        ] };
      },
      openTask: async (a) => { calls.push(['openTask', a]); return { opened: true }; },
      openSession: async (a) => { calls.push(['openSession', a]); return { opened: true }; },
    },
    host: {
      call: async (server, name, args) => {
        calls.push(['host.call', name, args]);
        if (name === 'list_sessions') return tool({ ok: true, sessions, hasMore: false });
        if (name === 'get_task_digest') return tool({ ok: true, phase: args.session_id === 'dlg1' ? 'running' : 'finished', elapsed_minutes: 2, idle_minutes: 1 });
        if (name === 'get_chat_history') {
          if (args.roles && args.roles[0] === 'user') return tool({ ok: true, messages: [{ agentMeta: args.session_ids[0] === 'task2' ? { origin: { senderBotId: 'bot1' } } : {} }] });
          return tool({ ok: true, messages: [
            { role: 'tool_use', toolUseId: 'u1', createdAt: iso(NOW - 1000), content: { toolName: 'Agent', input: { description: '查资料' } } },
          ] });
        }
        return tool({ ok: false, errorCode: 'NOT_FOUND' });
      },
    },
    onHostMessage: () => {},
    ...overrides,
  };
  return { host, calls };
}

function page(host) {
  const posts = [];
  const p = new LogicPage(host, { postMessage: (m) => posts.push(m) }, { now: () => NOW, setTimeout: () => 0, clearTimeout: () => {} });
  return { p, posts };
}

test('parseToolResult and errorCode', () => {
  assert.deepEqual(parseToolResult(tool({ ok: true, a: 1 })), { ok: true, a: 1 });
  assert.throws(() => parseToolResult(tool({ ok: false, errorCode: 'NOT_FOUND' })), (e) => e.code === 'NOT_FOUND');
  assert.throws(() => parseToolResult({ isError: true, content: [{ type: 'text', text: 'PERMISSION_DENIED: no' }] }), (e) => e.code === 'PERMISSION_DENIED');
  assert.equal(errorCode(Object.assign(new Error('x'), { code: 'HOST_NOT_READY' })), 'HOST_NOT_READY');
  assert.equal(errorCode(new Error('failed: TARGET_UNAVAILABLE')), 'TARGET_UNAVAILABLE');
  assert.equal(errorCode(null), 'UNKNOWN');
});

test('call queue runs one at a time, in order', async () => {
  const q = new CallQueue();
  const order = [];
  let active = 0;
  const job = (n, ms) => q.run(async () => { active++; assert.equal(active, 1); await new Promise((r) => setTimeout(r, ms)); order.push(n); active--; return n; });
  const res = await Promise.all([job(1, 15), job(2, 1), job(3, 5)]);
  assert.deepEqual(order, [1, 2, 3]);
  assert.deepEqual(res, [1, 2, 3]);
});

test('full refresh builds a snapshot: companions with replies, verified projects, delegated task, dialogue, specialist', async () => {
  const { host, calls } = fakeHost();
  const { p, posts } = page(host);
  p.onMessage({ type: 'hello', viewId: 'v1', visible: true });
  await p.startCompanions();
  await p.refreshCompanions();
  await p.pollSessions(true); // discovery + digests + delegation
  await p.pollTasks();
  await p.pollSessions(); // specialists for the running task
  await p.pollTasks();
  const s = p.snapshot();
  assert.equal(s.companions.state, 'ok');
  assert.equal(s.companions.items[0].reply.text.startsWith('好的'), true);
  assert.equal(s.companions.items[0].avatar.fallback, '杏');
  assert.deepEqual(s.projects.items.map((x) => x.path), ['/p/app']);
  const t2 = s.projects.items[0].tasks.find((t) => t.id === 'task2');
  assert.equal(t2.companionId, 'bot1', 'delegated task attributed to the companion');
  const dlg = s.sessions.items.find((x) => x.id === 'dlg1');
  assert.ok(dlg, 'standalone dialogue present');
  assert.equal(dlg.phase, 'running');
  const sub = s.sessions.items.find((x) => x.kind === 'specialist');
  assert.ok(sub, 'specialist inferred');
  assert.equal(sub.title, '查资料');
  assert.ok(posts.some((m) => m.type === 'welcome'));
  // Unregistered directories were tried once and remembered as not-a-project.
  assert.equal(calls.filter((c) => c[0] === 'projectTasks' && c[1] === '/gone').length, 1);
  // No write-ish host tools were ever called.
  for (const c of calls) if (c[0] === 'host.call') assert.ok(['list_sessions', 'get_task_digest', 'get_chat_history'].includes(c[1]), c[1]);
});

test('permission denied is not retried in a loop', async () => {
  let n = 0;
  const { host } = fakeHost({ companions: { list: async () => { n++; const e = new Error('PERMISSION_DENIED'); e.code = 'PERMISSION_DENIED'; throw e; }, watch: async () => ({ subscriptionId: 's' }) } });
  const { p } = page(host);
  await p.refreshCompanions();
  await p.refreshCompanions();
  await p.refreshCompanions();
  assert.equal(n, 1);
  assert.equal(p.snapshot().companions.state, 'denied');
});

test('missing APIs are reported as unsupported, not errors', async () => {
  const { p } = page({});
  await p.startCompanions();
  await p.pollTasks();
  await p.pollSessions();
  const s = p.snapshot();
  assert.equal(s.companions.state, 'unsupported');
  assert.equal(s.projects.state, 'unsupported');
  assert.equal(s.sessions.state, 'off');
});

test('open routes to the right host API and validates targets', async () => {
  const { host, calls } = fakeHost();
  const { p } = page(host);
  assert.deepEqual(await p.open({ kind: 'companion', companionId: 'bot1', interactionRef: 'r1' }), { ok: true });
  assert.deepEqual(await p.open({ kind: 'task', taskId: 't1' }), { ok: true });
  assert.deepEqual(await p.open({ kind: 'session', sessionId: 's', deviceId: 'd2' }), { ok: true });
  assert.deepEqual(await p.open({ kind: 'session', sessionId: 's', deviceId: 'local' }), { ok: true });
  assert.deepEqual(await p.open(null), { ok: false, error: 'INVALID_PARAMS' });
  assert.deepEqual(await p.open({ kind: 'weird' }), { ok: false, error: 'UNSUPPORTED_CAPABILITY' });
  assert.deepEqual(calls.filter((c) => c[0] !== 'host.call'), [
    ['companions.open', { companionId: 'bot1', interactionRef: 'r1' }],
    ['openTask', { taskId: 't1' }],
    ['openSession', { sessionId: 's', deviceId: 'd2' }],
    ['openSession', { sessionId: 's' }],
  ]);
});

test('companions-changed only refreshes for our subscription while running', async () => {
  const { host } = fakeHost();
  const timers = [];
  const p = new LogicPage(host, { postMessage: () => {} }, { now: () => NOW, setTimeout: (f) => { timers.push(f); return timers.length; }, clearTimeout: () => {} });
  p.watchId = 'sub1';
  p.onHostMessage({ type: 'companions-changed', subscriptionId: 'other' });
  assert.equal(timers.length, 0);
  p.running = true;
  p.onHostMessage({ type: 'companions-changed', subscriptionId: 'sub1' });
  p.onHostMessage({ type: 'companions-changed', subscriptionId: 'sub1' });
  assert.equal(timers.length, 1, 'debounced');
});

test('views time out and stop the work', () => {
  const { host } = fakeHost();
  let t = NOW;
  const p = new LogicPage(host, { postMessage: () => {} }, { now: () => t, setTimeout: () => 0, clearTimeout: () => {} });
  p.onMessage({ type: 'hello', viewId: 'v1', visible: true });
  assert.equal(p.running, true);
  t += 20000;
  p.maybeStop();
  assert.equal(p.running, false);
});

test('boot is serial (list before watch) and the page heartbeat pumps due work', async () => {
  const order = [];
  const { host } = fakeHost();
  const list = host.companions.list;
  host.companions.list = async () => { order.push('list'); return list(); };
  host.companions.watch = async () => { order.push('watch'); return { subscriptionId: 's' }; };
  let t = NOW;
  const p = new LogicPage(host, { postMessage: () => {} }, { now: () => t, setTimeout: () => 0, clearTimeout: () => {} });
  p.onMessage({ type: 'hello', viewId: 'v', visible: true });
  await p.booting;
  assert.deepEqual(order.slice(0, 2), ['list', 'watch']);
  let polls = 0;
  p.pollTasks = async () => { polls++; };
  t += 1000;
  p.onMessage({ type: 'hello', viewId: 'v', visible: true });
  assert.equal(polls, 0, 'not due yet');
  t += 3000;
  p.onMessage({ type: 'hello', viewId: 'v', visible: true });
  assert.equal(polls, 1, 'due after the poll interval');
});

test('open falls back to the buddy when a buddy-made session cannot be opened by id', async () => {
  const { host, calls } = fakeHost();
  host.observe.openSession = async () => { const e = new Error('TARGET_UNAVAILABLE'); e.code = 'TARGET_UNAVAILABLE'; throw e; };
  const { p } = page(host);
  assert.deepEqual(await p.open({ kind: 'session', sessionId: 's1', fallbackCompanionId: 'bot1' }), { ok: true, fallback: 'companion' });
  assert.deepEqual(calls.at(-1), ['companions.open', { companionId: 'bot1' }]);
  assert.deepEqual(await p.open({ kind: 'session', sessionId: 's1' }), { ok: false, error: 'TARGET_UNAVAILABLE' });
});

test('waiting / failed / finished tasks get digest details; running tasks get an inferred phase', async () => {
  const { host } = fakeHost();
  const base = host.host.call;
  host.observe.projectTasks = async ({ project }) => {
    if (project !== '/p/app') { const e = new Error('TARGET_UNAVAILABLE'); e.code = 'TARGET_UNAVAILABLE'; throw e; }
    return { tasks: [
      { id: 'task1', title: '任务', status: 'running', lastActivityAt: NOW - 2000 },
      { id: 'task2', title: '等', status: 'awaiting', lastActivityAt: NOW - 3000 },
      { id: 'task3', title: '错', status: 'error', lastActivityAt: NOW - 4000 },
    ] };
  };
  host.host.call = async (server, name, args) => {
    if (name === 'get_task_digest' && args.session_id === 'task2') return tool({ ok: true, phase: 'waiting-answer', pending_question: '用哪套配色？' });
    if (name === 'get_task_digest' && args.session_id === 'task3') return tool({ ok: true, phase: 'errored', error: 'npm test failed' });
    if (name === 'get_chat_history' && args.roles && args.roles[0] === 'tool_use') {
      return tool({ ok: true, messages: [{ role: 'tool_use', toolUseId: 'x1', createdAt: iso(NOW - 1000), content: { toolName: 'Grep', input: {} } }] });
    }
    return base(server, name, args);
  };
  const { p } = page(host);
  await p.pollSessions(true);
  await p.pollTasks();
  await p.pollSessions();
  await p.pollTasks();
  const tasks = p.snapshot().projects.items[0].tasks;
  const t2 = tasks.find((t) => t.id === 'task2');
  const t3 = tasks.find((t) => t.id === 'task3');
  const t1 = tasks.find((t) => t.id === 'task1');
  assert.equal(t2.detail.question, '用哪套配色？');
  assert.equal(t3.detail.errorText, 'npm test failed');
  assert.equal(t1.workingPhase, 'searching-files');
});

const denied = () => Object.assign(new Error('PERMISSION_DENIED'), { code: 'PERMISSION_DENIED' });

test('an observe refusal stays put across discovery rounds until the owner retries', async () => {
  const { host, calls } = fakeHost();
  let refuse = true;
  const base = host.observe.projectTasks;
  host.observe.projectTasks = async (a) => { if (refuse) { calls.push(['projectTasks', a.project]); throw denied(); } return base(a); };
  let t = NOW;
  const p = new LogicPage(host, { postMessage: () => {} }, { now: () => t, setTimeout: () => 0, clearTimeout: () => {} });
  await p.pollSessions(true);
  await p.pollTasks();
  assert.equal(p.snapshot().projects.state, 'denied');
  const asked = calls.filter((c) => c[0] === 'projectTasks').length;
  t += 6 * 60000; // a new discovery round
  await p.pollSessions();
  await p.pollTasks();
  await p.pollTasks();
  assert.equal(p.snapshot().projects.state, 'denied', 'discovery does not clear the refusal');
  assert.equal(calls.filter((c) => c[0] === 'projectTasks').length, asked, 'and observe is not asked again');
  refuse = false;
  p.onMessage({ type: 'retry', reqId: 'r1' });
  await new Promise((r) => setTimeout(r, 0));
  await p.pollTasks();
  assert.equal(p.snapshot().projects.state, 'ok');
});

test('a failed discovery at startup is retried soon and reported, not shown as ok', async () => {
  const { host } = fakeHost();
  const base = host.host.call;
  let fail = true;
  host.host.call = async (s, name, args) => {
    if (fail && name === 'list_sessions' && args.limit === 1000) return tool({ ok: false, errorCode: 'HOST_NOT_READY' });
    return base(s, name, args);
  };
  let t = NOW;
  const p = new LogicPage(host, { postMessage: () => {} }, { now: () => t, setTimeout: () => 0, clearTimeout: () => {} });
  await p.pollSessions(false);
  const snap = p.snapshot();
  assert.equal(snap.projects.state, 'error');
  assert.equal(snap.projects.message, 'HOST_NOT_READY');
  // Local project tasks are not drawn in the wrong place meanwhile.
  assert.ok(!snap.sessions.items.some((i) => i.id === 'task1' || i.id === 'task2'));
  fail = false;
  t += 2000;
  await p.pollSessions(false);
  assert.equal(p.discovery.at, 0, 'waits for the short backoff');
  t += 4000;
  await p.pollSessions(false);
  assert.ok(p.discovery.at > 0, 'retried after a few seconds, not five minutes');
  assert.equal(p.snapshot().projects.state, 'ok');
});

test('leaving during boot stops the boot and does not leave a subscription behind', async () => {
  const { host, calls } = fakeHost();
  let release;
  const gate = new Promise((r) => { release = r; });
  const list = host.companions.list;
  host.companions.list = async () => { await gate; return list(); };
  let watched = 0;
  let unwatched = 0;
  host.companions.watch = async () => { watched++; return { subscriptionId: 'w1' }; };
  host.companions.unwatch = async () => { unwatched++; return {}; };
  let t = NOW;
  const p = new LogicPage(host, { postMessage: () => {} }, { now: () => t, setTimeout: () => 0, clearTimeout: () => {} });
  p.onMessage({ type: 'hello', viewId: 'v', visible: true });
  const boot = p.booting;
  p.onMessage({ type: 'bye', viewId: 'v' });
  assert.equal(p.running, false);
  release();
  await boot;
  assert.equal(watched, 0, 'no subscription after the view left');
  assert.equal(calls.filter((c) => c[0] === 'host.call').length, 0, 'no session or task calls either');
  // And if a watch() was already on its way when we stopped, it is undone.
  const p2 = new LogicPage(host, { postMessage: () => {} }, { now: () => t, setTimeout: () => 0, clearTimeout: () => {} });
  p2.running = false;
  await p2.startCompanions();
  assert.equal(unwatched, 1);
});

test('hidden views keep the work alive longer; restarts within minutes skip the full scan', async () => {
  const { host, calls } = fakeHost();
  let t = NOW;
  const p = new LogicPage(host, { postMessage: () => {} }, { now: () => t, setTimeout: () => 0, clearTimeout: () => {} });
  p.onMessage({ type: 'hello', viewId: 'v', visible: false });
  await p.booting;
  t += 60000; // a hidden page may only get a timer once a minute
  p.maybeStop();
  assert.equal(p.running, true);
  t += 120000;
  p.maybeStop();
  assert.equal(p.running, false);
  const scans = () => calls.filter((c) => c[0] === 'host.call' && c[1] === 'list_sessions' && c[2].limit === 1000).length;
  const before = scans();
  t += 30000;
  p.onMessage({ type: 'hello', viewId: 'v2', visible: true });
  await p.booting;
  assert.equal(scans(), before, 'project scan reused');
});

test('other computers: their own slow queue, digests, and greyed out when offline', async () => {
  const { host, calls } = fakeHost();
  const base = host.host.call;
  let online = true;
  host.host.call = async (s, name, args) => {
    if (name === 'list_history_devices') return tool({ ok: true, devices: [{ deviceId: 'local', local: true, available: true }, { deviceId: 'dev2', deviceName: 'Studio', available: true }] });
    if (name === 'list_sessions' && args.device === 'dev2') {
      if (!online) return tool({ ok: false, errorCode: 'REMOTE_UNAVAILABLE' });
      return tool({ ok: true, groups: [{ ok: true, deviceId: 'dev2', deviceName: 'Studio', sessions: [{ id: 'dev2::r1', status: 'active', workspaceKind: 'project', workingDir: '/x', messageCount: 3, lastActivityAt: iso(NOW - 1000), title: '远程任务' }] }] });
    }
    if (name === 'get_task_digest' && String(args.session_id).startsWith('dev2::')) return tool({ ok: true, phase: 'running', elapsed_minutes: 3 });
    return base(s, name, args);
  };
  let t = NOW;
  const p = new LogicPage(host, { postMessage: () => {} }, { now: () => t, setTimeout: () => 0, clearTimeout: () => {} });
  p.views.set('v', { lastSeen: Infinity, visible: true }); // a visible view: normal cadence
  await p.pollSessions(true);
  await p.pollRemote();
  let r1 = p.snapshot().sessions.items.find((i) => i.id === 'dev2::r1');
  assert.ok(r1, 'remote session listed');
  assert.equal(r1.deviceId, 'dev2');
  assert.equal(r1.sessionId, 'r1');
  assert.equal(r1.phase, 'running');
  assert.equal(r1.deviceOnline, true);
  // Local polls never touch the other computer.
  const localCalls = calls.length;
  await p.pollSessions();
  assert.ok(!calls.slice(localCalls).some((c) => c[1] === 'get_task_digest' && String(c[2].session_id).startsWith('dev2::')));
  // It goes offline: greyed out, and asked again only after a back-off.
  online = false;
  t += 31000;
  await p.pollRemote();
  r1 = p.snapshot().sessions.items.find((i) => i.id === 'dev2::r1');
  assert.equal(r1.deviceOnline, false);
  const asked = calls.filter((c) => c[1] === 'list_sessions' && c[2].device === 'dev2').length;
  t += 5000;
  await p.pollRemote();
  assert.equal(calls.filter((c) => c[1] === 'list_sessions' && c[2].device === 'dev2').length, asked, 'backing off');
});

test('snapshots leave out archived tasks and unknown activity fields', async () => {
  const { host } = fakeHost();
  host.companions.list = async () => ({ companions: [{ id: 'bot1', name: 'B', status: 'running', activity: { workingPhase: 'thinking', summary: 's', secretThing: 'x' }, interactions: [] }] });
  host.observe.projectTasks = async ({ project }) => {
    if (project !== '/p/app') throw Object.assign(new Error('TARGET_UNAVAILABLE'), { code: 'TARGET_UNAVAILABLE' });
    return { tasks: [{ id: 'a', title: '归档的标题', status: 'idle', archived: true }, { id: 'b', title: '在做', status: 'running', lastActivityAt: NOW }] };
  };
  const { p } = page(host);
  await p.refreshCompanions();
  await p.pollSessions(true);
  await p.pollTasks();
  const s = p.snapshot();
  assert.deepEqual(s.projects.items[0].tasks.map((t) => t.id), ['b']);
  assert.ok(!JSON.stringify(s).includes('归档的标题'));
  assert.equal(s.companions.items[0].activity.secretThing, undefined);
  assert.equal(s.companions.items[0].activity.workingPhase, 'thinking');
});

test('a hung host call times out (after the first call) instead of blocking everything', async () => {
  const { host } = fakeHost();
  const timers = [];
  let hang = false;
  const list = host.companions.list;
  host.companions.list = async () => (hang ? new Promise(() => {}) : list());
  const opts = { now: () => NOW, setTimeout: (f, ms) => { timers.push({ f, ms }); return timers.length; }, clearTimeout: () => {} };
  // The very first call may sit behind a host confirmation: it is never timed out.
  hang = true;
  const p0 = new LogicPage(host, { postMessage: () => {} }, opts);
  p0.refreshCompanions();
  await new Promise((r) => setTimeout(r, 0));
  assert.ok(!timers.some((x) => x.ms === 20000));
  hang = false;
  const p = new LogicPage(host, { postMessage: () => {} }, opts);
  await p.refreshCompanions();
  hang = true;
  const n = timers.length;
  const pending = p.refreshCompanions();
  await new Promise((r) => setTimeout(r, 0));
  const to = timers.slice(n).find((x) => x.ms === 20000);
  assert.ok(to, 'later calls are time-boxed');
  to.f();
  await pending;
  assert.equal(p.busy.companions, false, 'busy flag released');
  assert.equal(p.companions.message, 'TIMEOUT');
});

test('project discovery: sessions active in the last 7 days, following the cursor to the end', async () => {
  const DAY = 24 * 3600 * 1000;
  const scans = [];
  const { host } = fakeHost({
    host: {
      call: async (server, name, args) => {
        if (name !== 'list_sessions') return tool({ ok: false, errorCode: 'NOT_FOUND' });
        scans.push(args);
        // The host ends pages early (64 KiB budget): one row per page here.
        if (!args.cursor) return tool({ ok: true, sessions: [{ id: 'a', status: 'active', workspaceKind: 'project', workingDir: '/p/a', lastActivityAt: iso(NOW - 3600_000) }], hasMore: true, nextCursor: 'c2' });
        if (args.cursor === 'c2') return tool({ ok: true, sessions: [{ id: 'b', status: 'active', workspaceKind: 'project', workingDir: '/p/b/.cindy-worktrees/x', lastActivityAt: iso(NOW - 3 * DAY) }], hasMore: true, nextCursor: 'c3' });
        return tool({ ok: true, sessions: [{ id: 'old', status: 'active', workspaceKind: 'project', workingDir: '/p/old', lastActivityAt: iso(NOW - 9 * DAY) }], hasMore: false });
      },
    },
  });
  const { p } = page(host);
  await p.discoverProjects();
  assert.equal(scans.length, 3);
  for (const a of scans) {
    assert.equal(a.time_field, 'activity');
    assert.equal(a.from, iso(NOW - 7 * DAY));
  }
  assert.deepEqual([...p.projects.keys()].sort(), ['/p/a', '/p/b']);
});

test('quiet projects are asked rarely, and right away when one of their sessions moves', () => {
  const { host } = fakeHost();
  const { p } = page(host);
  const H = 3600_000;
  const at = (age, status = 'idle') => ({ tasks: [{ status, lastActivityAt: NOW - age }] });
  assert.equal(p.projectInterval(at(1000, 'running'), NOW), 0);
  const recent = p.projectInterval(at(H), NOW);
  const day = p.projectInterval(at(10 * H), NOW);
  const quiet = p.projectInterval(at(3 * 24 * H), NOW);
  assert.ok(recent < day && day < quiet, `${recent} < ${day} < ${quiet}`);
  assert.equal(quiet / recent, 15); // 5 min vs 20 s
  // A quiet project is due in 5 minutes; its session moves: ask now.
  p.projects.set('/p/app', { path: '/p/app', state: 'ok', tasks: [], nextAt: NOW + 5 * 60000, seenActivity: NOW - 3 * 24 * H });
  p.discovery = { state: 'ok', at: NOW - 60000, paths: ['/p/app'] };
  p.noteProjectActivity([{ id: 's', workspaceKind: 'project', workingDir: '/p/app/.worktrees/x', lastActivityAt: iso(NOW - 5000) }], NOW);
  assert.equal(p.projects.get('/p/app').nextAt, NOW);
  assert.ok(!p.discovery.soon);
  // An archived or hidden session in a project we do not know is no reason to look again: discovery leaves such sessions
  // out, so it would run again every half minute.
  p.noteProjectActivity([
    { id: 'old', workspaceKind: 'project', workingDir: '/p/new', status: 'archived', lastActivityAt: iso(NOW - 5000) },
    { id: 'hid', workspaceKind: 'project', workingDir: '/p/new', status: 'active', hiddenAt: iso(NOW - 9000), lastActivityAt: iso(NOW - 5000) },
  ], NOW);
  assert.ok(!p.discovery.soon);
  // A session in a project we have not discovered yet brings discovery forward.
  p.noteProjectActivity([{ id: 't', workspaceKind: 'project', workingDir: '/p/new', lastActivityAt: iso(NOW - 5000) }], NOW);
  assert.equal(p.discovery.soon, true);
  assert.equal(p.discoveryDue(NOW), true);
});

test('security: only the five read-only history tools and the two that list group chats reach the host; view messages are checked', async () => {
  const { host, calls } = fakeHost();
  assert.deepEqual([...HOST_TOOLS], ['list_history_devices', 'list_sessions', 'get_task_digest', 'get_chat_history', 'search_chat_history', 'list_groups', 'get_group']);
  const { p, posts } = page(host);
  for (const tool of ['send_to_session', 'create_task', 'list_tools', 'call_tool', 'delete_session']) {
    await assert.rejects(p.call(tool, {}), (e) => e.code === 'TOOL_NOT_ALLOWED');
    await assert.rejects(p.remoteCall(tool, {}), (e) => e.code === 'TOOL_NOT_ALLOWED');
  }
  assert.ok(!calls.some((c) => c[0] === 'host.call'), 'nothing reached the host');
  await p.call('list_sessions', { device: 'local', limit: 1, order: 'desc', include_deleted: false });
  assert.ok(calls.some((c) => c[0] === 'host.call' && c[1] === 'list_sessions'));
  // Malformed or oversized view messages are ignored.
  const before = posts.length;
  p.onMessage(null);
  p.onMessage(['hello']);
  p.onMessage({ type: 'hello', viewId: 'x'.repeat(500) });
  p.onMessage({ type: 'open', reqId: 'r'.repeat(500), target: { kind: 'task', taskId: 't' } });
  assert.equal(posts.length, before);
  assert.equal(p.views.size, 0);
  assert.deepEqual(await p.open({ kind: 'task', taskId: '' }), { ok: false, error: 'INVALID_PARAMS' });
  assert.deepEqual(await p.open({ kind: 'nope', taskId: 'x' }), { ok: false, error: 'UNSUPPORTED_CAPABILITY' });
});

// A buddy can have started a task that the owner has typed in since: tasks with a userSendAt are checked too.
test('who sent a task: every drawn task is checked, owner-typed ones too, a few per round, never twice', async () => {
  const many = Array.from({ length: 6 }, (_, i) => ({ id: `t${i}`, title: `任务${i}`, status: i < 2 ? 'running' : 'done', lastActivityAt: NOW - (i + 1) * 60000 }));
  const sessions = many.map((t) => ({ id: t.id, status: 'active', workspaceKind: 'project', workingDir: '/p/app', userSendAt: iso(NOW - 100), messageCount: 9, lastActivityAt: iso(t.lastActivityAt), title: t.title }));
  const asked = [];
  const { host, calls } = fakeHost({
    observe: {
      projectTasks: async () => ({ tasks: many }),
      openTask: async () => ({ opened: true }),
      openSession: async () => ({ opened: true }),
    },
    host: {
      call: async (server, name, args) => {
        calls.push(['host.call', name, args]);
        if (name === 'list_sessions') return tool({ ok: true, sessions, hasMore: false });
        if (name === 'get_task_digest') return tool({ ok: true, phase: 'finished', idle_minutes: 1 });
        if (name === 'get_chat_history' && args.roles && args.roles[0] === 'user' && args.order === 'asc') {
          asked.push(args.session_ids[0]);
          // t3 was sent by the buddy although the owner typed in it later.
          return tool({ ok: true, messages: [{ role: 'user', agentMeta: args.session_ids[0] === 't3' ? { origin: { senderBotId: 'bot1' } } : {} }] });
        }
        if (name === 'get_chat_history') return tool({ ok: true, messages: [] });
        return tool({ ok: false, errorCode: 'NOT_FOUND' });
      },
    },
  });
  const { p } = page(host);
  p.onMessage({ type: 'hello', viewId: 'v1', visible: true });
  await p.startCompanions();
  await p.refreshCompanions();
  await p.pollSessions(true);
  await p.pollTasks();
  asked.length = 0;
  await p.pollSessions();
  assert.equal(asked.length, 4, 'at most four lookups a round');
  assert.deepEqual(asked.slice(0, 2).sort(), ['t0', 't1'], 'working tasks first');
  await p.pollSessions();
  await p.pollSessions();
  const all = new Set(asked);
  assert.equal(all.size, asked.length, 'nobody is asked twice');
  for (const t of many) assert.ok(all.has(t.id) || p.tracker.origins.has(t.id), `${t.id} checked`);
  const s = p.snapshot();
  const tasks = s.projects.items.find((x) => x.path === '/p/app').tasks;
  assert.equal(tasks.find((t) => t.id === 't3').companionId, 'bot1', 'attributed even though the owner typed in it');
  assert.equal(tasks.find((t) => t.id === 't0').companionId, undefined, "the owner's own task");
  // Only the read-only history tools.
  for (const c of calls) if (c[0] === 'host.call') assert.ok(['list_sessions', 'get_task_digest', 'get_chat_history', 'list_history_devices'].includes(c[1]), c[1]);
});

// Kept in /kv, so that a reopened office shows the tags at once.
test('who sent a task survives a reopen: tags at once, nothing stored is asked again, saves throttled and merged', async () => {
  const { OriginStore, originKey } = await import('../../src/host/origins.js');
  const tasks = [
    { id: 't1', title: '派的', status: 'running', lastActivityAt: NOW - 60000 },
    { id: 't2', title: '自己的', status: 'running', lastActivityAt: NOW - 120000 },
    { id: 't3', title: '新的', status: 'done', lastActivityAt: NOW - 180000 },
  ];
  const sessions = tasks.map((t) => ({ id: t.id, status: 'active', workspaceKind: 'project', workingDir: '/p/app', userSendAt: iso(NOW), messageCount: 9, lastActivityAt: iso(t.lastActivityAt), title: t.title }));
  // An earlier run found: t1 sent by bot1, t2 the owner's own. t3 is new.
  const kept = new OriginStore();
  kept.set('t1', 'bot1', NOW - 3600000);
  kept.set('t2', null, NOW - 3600000);
  let kvObj = { xmas: false, demo: false, hideQuiet: true, order: ['lounge', 'c:abc'], origins: kept.toJSON() };
  const kvLog = [];
  const fetchFn = async (url, init = {}) => {
    kvLog.push(init.method || 'GET');
    if (init.method === 'PUT') { kvObj = JSON.parse(init.body); return { ok: true, status: 204, json: async () => ({}) }; }
    return { ok: true, status: 200, json: async () => JSON.parse(JSON.stringify(kvObj)) };
  };
  const asked = [];
  const { host } = fakeHost({
    observe: { projectTasks: async () => ({ tasks }), openTask: async () => ({ opened: true }), openSession: async () => ({ opened: true }) },
    host: {
      call: async (server, name, args) => {
        if (name === 'list_sessions') return tool({ ok: true, sessions, hasMore: false });
        if (name === 'get_task_digest') return tool({ ok: true, phase: 'finished', idle_minutes: 1 });
        if (name === 'get_chat_history' && args.roles && args.roles[0] === 'user' && args.order === 'asc') {
          asked.push(args.session_ids[0]);
          return tool({ ok: true, messages: [{ role: 'user', agentMeta: { origin: { senderBotId: 'bot1' } } }] });
        }
        if (name === 'get_chat_history') return tool({ ok: true, messages: [] });
        return tool({ ok: false, errorCode: 'NOT_FOUND' });
      },
    },
  });
  let clock = NOW;
  const p = new LogicPage(host, { postMessage: () => {} }, { now: () => clock, setTimeout: () => 0, clearTimeout: () => {}, fetch: fetchFn, locks: null });
  await p.loadOrigins();
  await p.refreshCompanions();
  await p.pollSessions(true);
  await p.pollTasks();
  // Before any lookup ran for t1, the snapshot already says who sent it.
  let snap = p.snapshot();
  const find = (id) => snap.projects.items.find((x) => x.path === '/p/app').tasks.find((t) => t.id === id);
  assert.equal(find('t1').companionId, 'bot1', 'tag at once, from the stored answer');
  assert.equal(find('t2').companionId, undefined);
  await p.pollSessions();
  assert.ok(!asked.includes('t1') && !asked.includes('t2'), 'stored answers are not asked again');
  assert.ok(asked.includes('t3'), 'the new one is looked up');
  // Saved, merged: switches and order intact.
  await p.saveOrigins(true);
  assert.deepEqual(kvObj.order, ['lounge', 'c:abc']);
  assert.equal(kvObj.hideQuiet, true);
  const back = new OriginStore();
  back.load(kvObj.origins, clock);
  assert.deepEqual(back.get('t3'), { known: true, companionId: 'bot1' });
  assert.ok(!JSON.stringify(kvObj.origins).includes('t3'), 'stored under a hashed key');
  assert.ok(kvObj.origins.items[originKey('t3')]);
  // Throttled: a new answer right away is not written at once, but within 30 s it is.
  const puts = () => kvLog.filter((m) => m === 'PUT').length;
  const before = puts();
  p.tracker.setOrigin('t9', null, clock);
  await p.saveOrigins();
  assert.equal(puts(), before, 'not every answer is a write');
  clock += 31000;
  await p.saveOrigins();
  assert.equal(puts(), before + 1, 'written once the 30 s are up');
  // A failed lookup is never stored.
  p.tracker.originFailed('tx', clock);
  p.tracker.originFailed('tx', clock);
  p.tracker.originFailed('tx', clock);
  assert.equal(p.tracker.store.get('tx').known, false);
});

// projectTasks lists archived tasks too (flagged) and is asked per project from time to time; Cindy still opens an
// archived task by id.
test('an archived session leaves the office with the next session list, before its project is asked again', async () => {
  const { host } = fakeHost();
  const { p } = page(host);
  await p.refreshCompanions();
  await p.pollSessions(true);
  await p.pollTasks();
  assert.ok(p.snapshot().projects.items[0].tasks.some((t) => t.id === 'task1'));
  // Archived in Cindy: the session list says so at once; the project's task list is not asked yet.
  const list = host.host.call;
  host.host.call = async (server, name, args) => {
    if (name !== 'list_sessions') return list(server, name, args);
    const r = JSON.parse((await list(server, name, args)).content[0].text);
    r.sessions = r.sessions.map((s) => (s.id === 'task1' ? { ...s, status: 'archived' } : s));
    return tool(r);
  };
  await p.pollSessions(false);
  const tasks = p.snapshot().projects.items[0].tasks.map((t) => t.id);
  assert.ok(!tasks.includes('task1'), tasks.join());
  assert.ok(tasks.includes('task2'));
  // Asking the project again (it still lists the task, not yet flagged) does not bring it back.
  await p.refreshProject(p.projects.get('/p/app'));
  assert.ok(!p.snapshot().projects.items[0].tasks.some((t) => t.id === 'task1'));
});

test('opening a task archived since the office last looked: its project is asked again and nothing is opened', async () => {
  const { host, calls } = fakeHost();
  const { p } = page(host);
  await p.pollSessions(true);
  await p.pollTasks();
  host.observe.projectTasks = async ({ project }) => {
    calls.push(['projectTasks', project]);
    return { tasks: [
      { id: 'task1', title: '任务', status: 'idle', archived: true, lastActivityAt: NOW - 2000 },
      { id: 'task2', title: '委派', status: 'awaiting', lastActivityAt: NOW - 3000 },
    ] };
  };
  const before = calls.length;
  assert.deepEqual(await p.open({ kind: 'task', taskId: 'task1' }), { ok: false, error: 'ARCHIVED' });
  assert.deepEqual(calls.slice(before), [['projectTasks', '/p/app']]);
  assert.ok(!p.snapshot().projects.items[0].tasks.some((t) => t.id === 'task1'));
  // One still there opens as before (its project is asked first).
  assert.deepEqual(await p.open({ kind: 'task', taskId: 'task2' }), { ok: true });
  assert.deepEqual(calls.at(-1), ['openTask', { taskId: 'task2' }]);
});

test('opening a conversation the session list reports archived is refused', async () => {
  const { host, calls } = fakeHost();
  const list = host.host.call;
  host.host.call = async (server, name, args) => {
    if (name !== 'list_sessions') return list(server, name, args);
    const r = JSON.parse((await list(server, name, args)).content[0].text);
    r.sessions = r.sessions.map((s) => (s.id === 'dlg1' ? { ...s, status: 'archived' } : s));
    return tool(r);
  };
  const { p } = page(host);
  await p.pollSessions(true);
  assert.ok(!p.snapshot().sessions.items.some((s) => s.sessionId === 'dlg1'));
  assert.deepEqual(await p.open({ kind: 'session', sessionId: 'dlg1' }), { ok: false, error: 'ARCHIVED' });
  assert.ok(!calls.some((c) => c[0] === 'openSession'));
});
