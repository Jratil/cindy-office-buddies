// office_view, the one tool through which the title-bar view reaches the logic page: its arguments, each op, the shape of the
// answers, and the /kv lock held for the view.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { VIEW_TOOL, reqArgs, viewToolArgs, runViewTool, ViewLocks } from '../../src/host/viewtool.js';
import { KV_LOCK, updateKv } from '../../src/host/kvstore.js';
import { LogicPage } from '../../src/logic.js';
import { toolKvFetch, toolLocks } from '../../src/host/apphost.js';

const NOW = Date.parse('2026-12-10T12:00:00Z');
/** Let every promise chain that is ready run to its end. */
const settle = () => new Promise((r) => setImmediate(r));
/** A few turns of that. */
const turns = async (n = 5) => {
  for (let i = 0; i < n; i++) await settle();
};
/** A promise to settle by hand. */
function deferred() {
  let resolve = null;
  const promise = new Promise((r) => { resolve = r; });
  return { promise, resolve };
}

/** What p has come to once whatever is ready has run, or 'pending': a call never answered fails the test instead of hanging it. */
async function soon(p, rounds = 1) {
  const PENDING = {};
  let out = PENDING;
  let failed = false;
  p.then(
    (v) => { out = v; },
    (e) => { out = e; failed = true; },
  );
  for (let i = 0; i < rounds && out === PENDING; i++) await settle();
  if (failed) throw out;
  return out === PENDING ? 'pending' : out;
}

/** Timers run by hand: advance(ms) fires what falls due, in order, letting promises settle between. */
function fakeClock(start = NOW) {
  let now = start;
  let seq = 0;
  const timers = new Map();
  return {
    now: () => now,
    setTimeout: (fn, ms) => {
      timers.set(++seq, { at: now + ms, fn });
      return seq;
    },
    clearTimeout: (id) => {
      timers.delete(id);
    },
    pending: () => timers.size,
    async advance(ms) {
      await settle();
      const end = now + ms;
      for (;;) {
        let due = null;
        for (const [id, t] of timers) if (t.at <= end && (!due || t.at < due.at)) due = { id, ...t };
        if (!due) break;
        timers.delete(due.id);
        now = due.at;
        due.fn();
        await settle();
      }
      now = end;
      await settle();
    },
  };
}

/** Web Locks as the browser has them: in order, called a moment after the grant, held until what the callback returns settles. */
function fakeLocks() {
  const queue = [];
  const s = { held: null, names: [], grants: 0, releases: 0 };
  const next = () => {
    if (s.held || !queue.length) return;
    const req = queue.shift();
    s.held = req;
    s.grants++;
    const done = (settleReq) => (v) => {
      s.held = null;
      s.releases++;
      settleReq(v);
      next();
    };
    Promise.resolve()
      .then(() => req.fn({ name: req.name }))
      .then(done(req.resolve), done(req.reject));
  };
  return {
    s,
    request(name, fn) {
      s.names.push(name);
      return new Promise((resolve, reject) => {
        queue.push({ name, fn, resolve, reject });
        next();
      });
    },
  };
}

/** Another page holding the /kv lock until free() is called. */
async function otherPage(locks) {
  let free = null;
  const done = locks.request(KV_LOCK, () => new Promise((r) => { free = r; }));
  await settle();
  assert.ok(free, 'the other page got the lock');
  return { free: () => free(), done };
}

/** A /kv for updateKv (the other pages' writes): one object, PUT replaces it. */
function kvServer(initial = {}) {
  const kv = { obj: initial, puts: 0 };
  kv.fetch = async (url, init) => {
    if (init && init.method === 'PUT') {
      kv.obj = JSON.parse(init.body);
      kv.puts++;
      return { ok: true, status: 204 };
    }
    return { ok: true, status: 200, json: async () => JSON.parse(JSON.stringify(kv.obj)) };
  };
  return kv;
}

/** A logic page whose host keeps what it is sent. start(args) resolves with the call's result; call(args) is that result, or 'pending'. */
function setup({ host = {}, fetch = null, locks = null, clock = fakeClock() } = {}) {
  const sent = [];
  const posts = [];
  const waiting = new Map();
  const h = {
    ...host,
    send: async (m) => {
      sent.push(m);
      if (m.type === 'tool-result' && waiting.has(m.callId)) waiting.get(m.callId)(m);
      return { ok: true };
    },
  };
  const p = new LogicPage(h, { postMessage: (m) => posts.push(m) }, { now: clock.now, setTimeout: clock.setTimeout, clearTimeout: clock.clearTimeout, fetch, locks });
  let n = 0;
  const start = (args) =>
    new Promise((resolve) => {
      const callId = `call-${++n}`;
      waiting.set(callId, resolve);
      p.onHostMessage({ type: 'tool-call', tool: VIEW_TOOL, callId, args });
    });
  const call = (args) => soon(start(args));
  /** Every call made so far was answered, and none twice. */
  const answeredOnce = () => {
    const ids = sent.filter((m) => m.type === 'tool-result').map((m) => m.callId);
    assert.equal(new Set(ids).size, ids.length, 'no call answered twice');
    assert.equal(ids.length, n, 'every call answered');
  };
  return { p, sent, posts, start, call, clock, answeredOnce };
}

/** The data of a successful answer. */
function data(reply) {
  assert.equal(reply.ok, true, JSON.stringify(reply));
  return reply.result.structuredContent;
}

test('the arguments are checked before anything happens', () => {
  assert.equal(VIEW_TOOL, 'office_view');
  const bad = (args, what) => assert.ok(viewToolArgs(args).error, `${what} should be refused: ${JSON.stringify(args)}`);
  const good = (args) => {
    const a = viewToolArgs(args);
    assert.equal(a.error, undefined, a.error);
    return a;
  };
  // Not an object, or no such op.
  for (const args of [null, undefined, 'hello', ['hello'], {}, { op: 'nope' }, { op: 'HELLO' }, { op: 42 }, { op: '__proto__' }, { op: 'toString' }]) bad(args, 'op');
  // A view's id: 1–80 characters, as on the channel.
  for (const op of ['hello', 'bye', 'open', 'retry']) {
    bad({ op, visible: true }, 'no viewId');
    bad({ op, viewId: '', visible: true }, 'an empty viewId');
    bad({ op, viewId: 'v'.repeat(81), visible: true }, 'a viewId too long');
    bad({ op, viewId: 7, visible: true }, 'a viewId not a string');
    assert.equal(good({ op, viewId: 'v'.repeat(80), visible: true }).viewId.length, 80);
  }
  // hello: visible true or false; rev, when given, a whole number from 0.
  bad({ op: 'hello', viewId: 'v' }, 'no visible');
  bad({ op: 'hello', viewId: 'v', visible: 'yes' }, 'visible not true or false');
  for (const rev of [1.5, -1, '3', null, NaN, Infinity, 2 ** 53, [1]]) bad({ op: 'hello', viewId: 'v', visible: true, rev }, `rev ${String(rev)}`);
  assert.deepEqual(good({ op: 'hello', viewId: 'v', visible: false, rev: 0, extra: 'left out' }), { op: 'hello', viewId: 'v', visible: false, rev: 0 });
  assert.equal(good({ op: 'hello', viewId: 'v', visible: true }).rev, undefined, 'rev omitted on the first call');
  // kv-put: the whole stored object as JSON text, at most 60000 characters.
  for (const body of [undefined, 42, { a: 1 }, '', '{', 'not json', '[1,2]', '[]', 'null', '"text"', '3', 'true']) bad({ op: 'kv-put', body }, `body ${String(body)}`);
  const fits = JSON.stringify({ pad: 'x'.repeat(60000 - 10) });
  assert.equal(fits.length, 60000);
  assert.equal(good({ op: 'kv-put', body: fits }).body, fits);
  bad({ op: 'kv-put', body: JSON.stringify({ pad: 'x'.repeat(60000 - 9) }) }, 'a body of 60001 characters');
  // …with the token of the lock taken for it, passed on; none at all is for runOp to refuse (LOCK_LOST).
  assert.deepEqual(good({ op: 'kv-put', body: '{}', token: 't'.repeat(80), viewId: 'left out' }), { op: 'kv-put', body: '{}', token: 't'.repeat(80) });
  assert.deepEqual(good({ op: 'kv-put', body: '{}' }), { op: 'kv-put', body: '{}' });
  for (const token of ['', 5, null, {}, ['t'], 'x'.repeat(81)]) bad({ op: 'kv-put', body: '{}', token }, `token ${JSON.stringify(token)}`);
  // lock: only the pages' /kv lock; unlock: a token as lock gives them.
  bad({ op: 'lock' }, 'no lock name');
  bad({ op: 'lock', name: 'some-other-lock' }, 'another lock');
  assert.equal(KV_LOCK, 'office-buddies-kv');
  assert.deepEqual(good({ op: 'lock', name: 'office-buddies-kv' }), { op: 'lock', name: 'office-buddies-kv' });
  for (const token of [undefined, '', 5, 'x'.repeat(81)]) bad({ op: 'unlock', token }, `token ${String(token)}`);
  good({ op: 'unlock', token: 'never-given-out' });
  assert.deepEqual(good({ op: 'kv-get', viewId: 'left out' }), { op: 'kv-get' });
});

test('what a page asks about requirements, from the view or on the channel: only what can be one, and nothing else with it', () => {
  const to = { kind: 'buddy', companionId: 'bot-a' };
  const send = { op: 'req-send', id: 'abcd1', name: ' 订单\n导出 ', to: { ...to, more: 1 } };
  assert.deepEqual(reqArgs({ ...send, viewId: 'v', more: 1 }), { op: 'req-send', id: 'abcd1', name: '订单 导出', to, say: '', again: false, known: false, issue: '' });
  assert.deepEqual(viewToolArgs({ ...send, viewId: 'v', say: '快一点', again: true, known: true, issue: 'LAB-12' }), { op: 'req-send', id: 'abcd1', name: '订单 导出', to, say: '快一点', again: true, known: true, issue: 'LAB-12' });
  assert.deepEqual([reqArgs({ op: 'req-info', id: 5 }), reqArgs({ op: 'req-text', id: 'abcd1', text: '', more: 1 })], [{ op: 'req-info' }, { op: 'req-text', id: 'abcd1', text: '' }]);
  assert.deepEqual([reqArgs({ op: 'req-start', set: 'model', permission: 'x' }), reqArgs({ op: 'req-start', set: 'permission', permission: 'auto' })], [{ op: 'req-start', set: 'model' }, { op: 'req-start', set: 'permission', permission: 'auto' }]);
  const bad = [null, {}, { op: 'open' }, { ...send, to: { kind: 'buddy' } }, { ...send, to: undefined }, { ...send, name: '\n' }, { ...send, id: 'ABCD1' }, { ...send, id: undefined }, { ...send, issue: 'a b' }, { ...send, known: 1 }, { ...send, say: 7 }, { op: 'req-text', id: 'abcd1' }, { op: 'req-start', set: 'permission' }];
  for (const args of bad) assert.ok(reqArgs(args).error, JSON.stringify(args));
});

test('runViewTool on its own: each op over plain deps, and nothing ever thrown out of it', async () => {
  const log = [];
  let isNew = true;
  const deps = {
    hello: (viewId, visible) => {
      log.push(['hello', viewId, visible]);
      return isNew;
    },
    bye: (viewId) => log.push(['bye', viewId]),
    revs: () => ({ rev: 4, looksRev: 2 }),
    snapshot: (viewId, none) => {
      log.push(['snapshot', viewId, none]);
      return { snapshot: { v: 1, companions: { state: 'ok', items: [] } }, ...(none ? { pictures: { bot: 'x' } } : {}) };
    },
    open: async (target) => (target && target.kind === 'task' ? { ok: true } : { ok: false, error: 'INVALID_PARAMS' }),
    retry: async () => {
      await settle();
      log.push(['retried']);
    },
    fetch: async () => ({ ok: true, status: 200, json: async () => ({ xmas: true }) }),
    locks: new ViewLocks({ locks: null }),
  };
  const run = async (args) => {
    const out = await runViewTool(args, deps);
    if (out.ok) assert.deepEqual(JSON.parse(out.result.content[0].text), out.result.structuredContent, 'the text is the same data');
    return out;
  };
  const snapshot = { v: 1, companions: { state: 'ok', items: [] } };
  // A new view gets the snapshot even when it names the latest rev.
  assert.deepEqual((await run({ op: 'hello', viewId: 'v', visible: true, rev: 4 })).result.structuredContent, { rev: 4, looksRev: 2, snapshot });
  isNew = false;
  assert.deepEqual((await run({ op: 'hello', viewId: 'v', visible: false, rev: 4 })).result.structuredContent, { rev: 4, looksRev: 2 });
  assert.deepEqual((await run({ op: 'hello', viewId: 'v', visible: true, rev: 3 })).result.structuredContent, { rev: 4, looksRev: 2, snapshot });
  // One without a rev has nothing yet: the buddies' pictures come beside the snapshot.
  assert.deepEqual((await run({ op: 'hello', viewId: 'v', visible: true })).result.structuredContent, { rev: 4, looksRev: 2, snapshot, pictures: { bot: 'x' } });
  assert.deepEqual(log.filter((x) => x[0] === 'snapshot'), [['snapshot', 'v', false], ['snapshot', 'v', false], ['snapshot', 'v', true]]);
  isNew = null; // no room for another view
  assert.deepEqual(await run({ op: 'hello', viewId: 'w', visible: true }), { ok: false, errorCode: 'TOOL_FAILED', message: 'Too many offices are open at once; try again in a moment.' });
  assert.deepEqual((await run({ op: 'bye', viewId: 'v' })).result.structuredContent, {});
  assert.deepEqual((await run({ op: 'open', viewId: 'v', target: { kind: 'task', taskId: 't' } })).result.structuredContent, { ok: true });
  assert.deepEqual((await run({ op: 'open', viewId: 'v', target: 'nope' })).result.structuredContent, { ok: false, error: 'INVALID_PARAMS' });
  assert.deepEqual((await run({ op: 'retry', viewId: 'v' })).result.structuredContent, { ok: true });
  assert.deepEqual(log.at(-1), ['retried'], 'answered after the refresh');
  assert.deepEqual((await run({ op: 'kv-get' })).result.structuredContent, { status: 200, value: { xmas: true } });
  // No Web Locks where it runs: a token that holds nothing, as the pages then write without a lock too.
  const { token } = (await run({ op: 'lock', name: KV_LOCK })).result.structuredContent;
  assert.equal(typeof token, 'string');
  assert.deepEqual((await run({ op: 'unlock', token })).result.structuredContent, {});
  const hellos = log.filter((x) => x[0] === 'hello');
  assert.deepEqual([hellos.length, hellos[1]], [5, ['hello', 'v', false]]);
  // Something nobody expected: TOOL_FAILED, never a throw (every call is answered).
  const broken = { ...deps, revs: () => { throw new Error('boom'); } };
  isNew = true;
  assert.equal((await runViewTool({ op: 'hello', viewId: 'v', visible: true }, broken)).errorCode, 'TOOL_FAILED');
  assert.equal((await runViewTool({ op: 'retry', viewId: 'v' }, { ...deps, retry: async () => { throw new Error('boom'); } })).errorCode, 'TOOL_FAILED');
  assert.equal((await runViewTool({ op: 'nope' }, deps)).errorCode, 'INVALID_ARGS');
});

test('answers: a tool-result for the same call, the data as JSON text and as structuredContent; a failure has a code and a message', async () => {
  const { call, answeredOnce } = setup();
  const bye = await call({ op: 'bye', viewId: 'side' });
  assert.deepEqual(bye, { type: 'tool-result', callId: 'call-1', ok: true, result: { content: [{ type: 'text', text: '{}' }], structuredContent: {} } });
  const hello = await call({ op: 'hello', viewId: 'side', visible: true });
  assert.equal(hello.callId, 'call-2');
  assert.deepEqual(Object.keys(hello).sort(), ['callId', 'ok', 'result', 'type']);
  assert.deepEqual(Object.keys(hello.result).sort(), ['content', 'structuredContent']);
  assert.equal(hello.result.content.length, 1);
  assert.equal(hello.result.content[0].type, 'text');
  assert.deepEqual(JSON.parse(hello.result.content[0].text), JSON.parse(JSON.stringify(hello.result.structuredContent)));
  for (const args of [{ op: 'nope' }, { op: 'hello', viewId: 'x'.repeat(81), visible: true }, { op: 'hello', viewId: 'side', visible: true, rev: 1.5 }, 'hello', null, undefined]) {
    const r = await call(args);
    assert.deepEqual(Object.keys(r).sort(), ['callId', 'errorCode', 'message', 'ok', 'type']);
    assert.equal(r.type, 'tool-result');
    assert.equal(r.ok, false);
    assert.equal(r.errorCode, 'INVALID_ARGS', JSON.stringify(args));
    assert.ok(typeof r.message === 'string' && r.message.length > 0);
  }
  answeredOnce();
});

test('hello: the view is kept as a page on the channel is; the snapshot comes when it is new, then only when rev moves', async () => {
  const { p, posts, call, clock, answeredOnce } = setup();
  const first = data(await call({ op: 'hello', viewId: 'side', visible: true }));
  assert.equal(first.rev, 0);
  assert.equal(first.looksRev, 0);
  assert.equal(first.snapshot.v, 1);
  assert.deepEqual(Object.keys(first.snapshot).sort(), Object.keys(p.snapshot()).sort(), 'the snapshot the pages get');
  assert.deepEqual([p.views.get('side').lastSeen, p.views.get('side').visible], [NOW, true]);
  assert.equal(p.running, true, 'a view keeps the work running');
  // Nothing on the channel for it (no welcome, no snapshot to everyone): its snapshot came in the answer.
  assert.deepEqual(posts, []);
  assert.deepEqual(data(await call({ op: 'hello', viewId: 'side', visible: true, rev: 0 })), { rev: 0, looksRev: 0 });
  // The logic page broadcasts what it found: rev moves on, and the next hello brings the snapshot.
  await clock.advance(200);
  assert.equal(posts.filter((m) => m.type === 'snapshot').length, 1);
  assert.equal(p.snapRev, 1);
  const moved = data(await call({ op: 'hello', viewId: 'side', visible: true, rev: 0 }));
  assert.equal(moved.rev, 1);
  assert.equal(moved.snapshot.v, 1);
  assert.deepEqual(data(await call({ op: 'hello', viewId: 'side', visible: false, rev: 1 })), { rev: 1, looksRev: 0 });
  assert.equal(p.views.get('side').visible, false, 'hidden: kept longer, polled less often');
  assert.equal(p.factor(), 5);
  // A rev from an earlier logic page (it was started again) is not the latest: the snapshot comes.
  assert.equal(data(await call({ op: 'hello', viewId: 'side', visible: true, rev: 99 })).snapshot.v, 1);
  answeredOnce();
});

test('rev goes up with each snapshot broadcast, looksRev with each look changed from a chat', async () => {
  const { p, posts, call } = setup();
  p.broadcastNow(); // nobody there: nothing is sent, rev stays
  assert.equal(p.snapRev, 0);
  assert.deepEqual(posts, []);
  // A page new on the channel is sent a snapshot at once: that is a broadcast too.
  p.onMessage({ type: 'hello', viewId: 'page', visible: true });
  assert.equal(p.snapRev, 1);
  p.broadcastNow();
  assert.equal(p.snapRev, 2);
  assert.equal(data(await call({ op: 'hello', viewId: 'side', visible: true })).rev, 2);
  // set_look from a chat: the pages are told on the channel, and looksRev moves for the sidebar's view.
  p.lookDeps('c1').notify();
  p.lookDeps('c2').notify();
  assert.deepEqual(posts.slice(-2), [{ type: 'looks' }, { type: 'looks' }]);
  assert.deepEqual(data(await call({ op: 'hello', viewId: 'side', visible: true, rev: 2 })), { rev: 2, looksRev: 2 });
});

test('a view keeps the work running while it says hello within its TTL; bye or silence stops it', async () => {
  const { p, call, clock, answeredOnce } = setup();
  await call({ op: 'hello', viewId: 'side', visible: true });
  for (let i = 0; i < 4; i++) {
    await clock.advance(5000);
    await call({ op: 'hello', viewId: 'side', visible: true, rev: p.snapRev });
  }
  assert.equal(p.running, true, 'a hello every 5 s keeps it going');
  // Its hellos drive the cadence as a page's do: what is due runs on a hello.
  assert.equal(p.booting, null, 'started');
  let polls = 0;
  p.pollTasks = async () => { polls++; };
  p.last.tasks = 0;
  await call({ op: 'hello', viewId: 'side', visible: true, rev: p.snapRev });
  assert.equal(polls, 1);
  await call({ op: 'hello', viewId: 'side', visible: true, rev: p.snapRev });
  assert.equal(polls, 1, 'not again until it is due');
  delete p.pollTasks;
  await clock.advance(20000); // silent past the 16 s a visible view is kept
  assert.equal(p.views.size, 0);
  assert.equal(p.running, false);
  await call({ op: 'hello', viewId: 'side', visible: true });
  assert.equal(p.running, true, 'back as a new view');
  assert.deepEqual(data(await call({ op: 'bye', viewId: 'side' })), {});
  assert.equal(p.views.size, 0);
  assert.equal(p.running, false, 'the last view left');
  answeredOnce();
});

test('at most 32 views, as on the channel: one more is refused until others are gone', async () => {
  const { p, call, clock } = setup();
  for (let i = 0; i < 32; i++) p.onMessage({ type: 'hello', viewId: `page${i}`, visible: true });
  const r = await call({ op: 'hello', viewId: 'side', visible: true });
  assert.equal(r.ok, false);
  assert.equal(r.errorCode, 'TOOL_FAILED');
  assert.equal(p.views.has('side'), false);
  await clock.advance(17000); // the pages went quiet
  assert.equal(data(await call({ op: 'hello', viewId: 'side', visible: true })).snapshot.v, 1);
  assert.equal(p.views.has('side'), true);
});

test('open goes through the same open() as a page on the channel, with the same checks on the target', async () => {
  const opened = [];
  const host = {
    companions: { open: async (a) => { opened.push(['companion', a]); return { opened: true }; } },
    observe: { openTask: async (a) => { opened.push(['task', a]); return { opened: true }; } },
  };
  const { call, posts, answeredOnce } = setup({ host });
  assert.deepEqual(data(await call({ op: 'open', viewId: 'side', target: { kind: 'companion', companionId: 'bot1', interactionRef: 'r1' } })), { ok: true });
  assert.deepEqual(data(await call({ op: 'open', viewId: 'side', target: { kind: 'task', taskId: 't1' } })), { ok: true });
  // A target that is not fine is the result a page would get, not a tool error.
  assert.deepEqual(data(await call({ op: 'open', viewId: 'side', target: { kind: 'task', taskId: '' } })), { ok: false, error: 'INVALID_PARAMS' });
  assert.deepEqual(data(await call({ op: 'open', viewId: 'side' })), { ok: false, error: 'INVALID_PARAMS' });
  assert.deepEqual(data(await call({ op: 'open', viewId: 'side', target: { kind: 'task', taskId: 'x'.repeat(201) } })), { ok: false, error: 'INVALID_PARAMS' });
  assert.deepEqual(data(await call({ op: 'open', viewId: 'side', target: { kind: 'session', sessionId: 's1' } })), { ok: false, error: 'UNSUPPORTED_CAPABILITY' });
  assert.deepEqual(opened, [['companion', { companionId: 'bot1', interactionRef: 'r1' }], ['task', { taskId: 't1' }]]);
  assert.deepEqual(posts, [], 'nothing on the channel');
  answeredOnce();
});

test('retry: one fresh attempt after a refusal, answered once the refresh is done', async () => {
  let refuse = true;
  let asked = 0;
  let gate = null;
  const host = {
    companions: {
      list: async () => {
        asked++;
        if (refuse) throw Object.assign(new Error('PERMISSION_DENIED'), { code: 'PERMISSION_DENIED' });
        await gate;
        return { companions: [{ id: 'b1', name: 'B', status: 'idle', interactions: [] }], observedAt: NOW };
      },
    },
  };
  const { p, start, sent, answeredOnce } = setup({ host });
  await p.refreshCompanions();
  await p.refreshCompanions();
  assert.equal(p.companions.state, 'denied');
  assert.equal(asked, 1, 'a refusal is not asked again by itself');
  refuse = false;
  let open;
  gate = new Promise((r) => { open = r; });
  const pending = start({ op: 'retry', viewId: 'side' });
  await settle();
  assert.equal(asked, 2, 'asked again');
  assert.equal(sent.length, 0, 'not answered while the refresh is still running');
  open();
  assert.deepEqual(data(await soon(pending)), { ok: true });
  assert.equal(p.companions.state, 'ok', 'refreshed before the answer');
  answeredOnce();
});

test('kv-get and kv-put: /kv through the logic page\'s own fetch; a fetch that throws is KV_FAILED', async () => {
  let stored = { xmas: true, order: ['c:1'] };
  let mode = 'ok';
  const seen = [];
  const fetchFn = async (url, init) => {
    seen.push([url, init && init.method, init && init.body]);
    if (mode === 'throw') throw new TypeError('Failed to fetch');
    if (mode === 'refused') return { ok: false, status: 500, json: async () => ({ error: 'not the stored object' }) };
    if (init && init.method === 'PUT') {
      if (mode === 'big') return { ok: false, status: 413 };
      stored = JSON.parse(init.body);
      return { ok: true, status: 204 };
    }
    if (mode === 'array') return { ok: true, status: 200, json: async () => [1, 2] };
    if (mode === 'text') return { ok: true, status: 200, json: async () => { throw new SyntaxError('Unexpected token'); } };
    return { ok: true, status: 200, json: async () => JSON.parse(JSON.stringify(stored)) };
  };
  const { call, answeredOnce } = setup({ fetch: fetchFn });
  assert.deepEqual(data(await call({ op: 'kv-get' })), { status: 200, value: { xmas: true, order: ['c:1'] } });
  assert.deepEqual(seen.at(-1), ['/kv', undefined, undefined], 'a plain GET');
  // A write only with the token of a lock held for it (no Web Locks here: known all the same).
  const { token } = data(await call({ op: 'lock', name: KV_LOCK }));
  const body = JSON.stringify({ xmas: false, order: ['c:1'], looks: {} });
  assert.deepEqual(data(await call({ op: 'kv-put', body, token })), { status: 204 });
  assert.deepEqual(seen.filter(([, m]) => m === 'PUT').at(-1), ['/kv', 'PUT', body], 'the text as the view gave it');
  // Then the logic page reads the switches again for what it uses of them (the conversation area's keep).
  assert.deepEqual(seen.at(-1), ['/kv', undefined, undefined], 'read again after the write');
  assert.deepEqual(stored, { xmas: false, order: ['c:1'], looks: {} });
  // Refused, or not one object: the status, and no value.
  mode = 'refused';
  assert.deepEqual(data(await call({ op: 'kv-get' })), { status: 500, value: null });
  mode = 'array';
  assert.deepEqual(data(await call({ op: 'kv-get' })), { status: 200, value: null });
  mode = 'text';
  assert.deepEqual(data(await call({ op: 'kv-get' })), { status: 200, value: null });
  mode = 'big';
  assert.deepEqual(data(await call({ op: 'kv-put', body, token })), { status: 413 }, 'the host\'s refusal is passed on');
  // The fetch itself fails.
  mode = 'throw';
  for (const args of [{ op: 'kv-get' }, { op: 'kv-put', body, token }]) {
    const r = await call(args);
    assert.equal(r.ok, false);
    assert.equal(r.errorCode, 'KV_FAILED');
    assert.ok(r.message);
  }
  // A body that is not one object never reaches /kv.
  const before = seen.length;
  assert.equal((await call({ op: 'kv-put', body: '[]', token })).errorCode, 'INVALID_ARGS');
  assert.equal(seen.length, before);
  await call({ op: 'unlock', token });
  answeredOnce();
  // No fetch at all where it runs.
  const none = setup({ fetch: null });
  assert.equal((await none.call({ op: 'kv-get' })).errorCode, 'KV_FAILED');
});

test('lock: taken for the view at once when free, held until unlock; the other pages wait meanwhile', async () => {
  const locks = fakeLocks();
  const kv = kvServer({ xmas: true });
  const { p, call, clock, answeredOnce } = setup({ locks });
  const { token } = data(await call({ op: 'lock', name: 'office-buddies-kv' }));
  assert.ok(typeof token === 'string' && token.length >= 16 && token.length <= 80, token);
  assert.ok(locks.s.held, 'held for the view');
  assert.equal(p.viewLocks.held.size, 1);
  // A page on the channel saving a switch (or the logic page its own results) waits for it.
  let wrote = false;
  const other = updateKv({ hideQuiet: true }, { fetchFn: kv.fetch, locks }).then(() => { wrote = true; });
  await settle();
  assert.equal(wrote, false, 'waits while the view holds it');
  assert.deepEqual(data(await call({ op: 'unlock', token })), {});
  await soon(other);
  assert.equal(wrote, true);
  assert.deepEqual(kv.obj, { xmas: true, hideQuiet: true });
  assert.deepEqual(locks.s.names, ['office-buddies-kv', 'office-buddies-kv'], 'the same lock as the pages');
  // Unlocking again, or with a token never given, is fine.
  assert.deepEqual(data(await call({ op: 'unlock', token })), {});
  assert.deepEqual(data(await call({ op: 'unlock', token: 'never-given-out' })), {});
  assert.equal(clock.pending(), 0, 'no timer left behind');
  assert.equal(p.viewLocks.held.size, 0, 'nor the token');
  // Tokens are random.
  const again = data(await call({ op: 'lock', name: KV_LOCK })).token;
  assert.notEqual(again, token);
  await call({ op: 'unlock', token: again });
  assert.equal(locks.s.held, null);
  answeredOnce();
});

test('lock: a view that never unlocks holds the others up 15 s after the grant at most', async () => {
  const locks = fakeLocks();
  const kv = kvServer();
  const { p, call, clock } = setup({ locks });
  const { token } = data(await call({ op: 'lock', name: KV_LOCK }));
  let wrote = false;
  const other = updateKv({ xmas: false }, { fetchFn: kv.fetch, locks }).then(() => { wrote = true; });
  await clock.advance(14999);
  assert.equal(wrote, false);
  await clock.advance(1);
  await soon(other);
  assert.equal(wrote, true, 'let go by itself');
  assert.equal(kv.puts, 1);
  assert.equal(p.viewLocks.held.size, 0);
  assert.deepEqual(data(await call({ op: 'unlock', token })), {}, 'unlocking after that is fine');
  assert.equal(clock.pending(), 0);
});

test('lock: waits 10 s at most (LOCK_TIMEOUT); a grant that comes after that is let go at once', async () => {
  const locks = fakeLocks();
  const { start, call, sent, clock, answeredOnce } = setup({ locks });
  const page = await otherPage(locks);
  const pending = start({ op: 'lock', name: KV_LOCK });
  await clock.advance(9999);
  assert.equal(sent.length, 0, 'still waiting');
  await clock.advance(1);
  const r = await soon(pending);
  assert.equal(r.ok, false);
  assert.equal(r.errorCode, 'LOCK_TIMEOUT');
  assert.ok(r.message);
  // The other page lets go: the view's request, still queued, is granted and let go at once.
  page.free();
  await soon(page.done);
  await settle();
  assert.equal(locks.s.grants, 2);
  assert.equal(locks.s.releases, 2);
  assert.equal(locks.s.held, null, 'nobody is held up for a view that was told it timed out');
  assert.equal(clock.pending(), 0);
  const next = data(await call({ op: 'lock', name: KV_LOCK }));
  assert.ok(next.token, 'the next one gets it straight away');
  await call({ op: 'unlock', token: next.token });
  answeredOnce(); // the late grant sent nothing more
});

test('lock with the Web Locks Node has (where it has them): held, let go on unlock, a late grant let go at once', { skip: typeof navigator === 'undefined' || !navigator.locks ? 'no Web Locks in this Node' : false }, async () => {
  const clock = fakeClock();
  const vl = new ViewLocks({ locks: navigator.locks, setTimeout: clock.setTimeout, clearTimeout: clock.clearTimeout });
  const held = async () => (await navigator.locks.query()).held.filter((l) => l.name === KV_LOCK).length;
  const queued = async () => (await navigator.locks.query()).pending.filter((l) => l.name === KV_LOCK).length;
  /** Give the lock manager a few turns to settle (it is not bound to the fake clock). */
  const quiet = async () => {
    for (let i = 0; i < 20 && ((await held()) || (await queued())); i++) await settle();
  };
  const token = await soon(vl.take(KV_LOCK), 20);
  assert.equal(typeof token, 'string');
  assert.equal(await held(), 1);
  vl.release(token);
  await quiet();
  assert.equal(await held(), 0);
  // Taken by another page: the view gives up after 10 s, and the late grant does not stick.
  let free = null;
  const other = navigator.locks.request(KV_LOCK, () => new Promise((r) => { free = r; }));
  for (let i = 0; i < 20 && !free; i++) await settle();
  const late = vl.take(KV_LOCK).then(() => 'granted', (e) => e.code);
  await clock.advance(10000);
  assert.equal(await soon(late, 20), 'LOCK_TIMEOUT');
  free();
  await soon(other, 20);
  await quiet();
  assert.equal(await queued(), 0);
  assert.equal(await held(), 0, 'let go at once');
  assert.equal(await navigator.locks.request(KV_LOCK, { ifAvailable: true }, (lock) => lock !== null), true);
});

test('the pages on the channel are served as before', async () => {
  const host = { companions: { open: async () => ({ opened: true }) } };
  const { p, posts, call } = setup({ host });
  p.onMessage({ type: 'hello', viewId: 'page', visible: true });
  assert.deepEqual(posts.map((m) => m.type), ['welcome', 'snapshot']);
  assert.equal(posts[0].viewId, 'page');
  p.onMessage({ type: 'hello', viewId: 'page', visible: false });
  assert.equal(posts.length, 2, 'a page already there is sent nothing new');
  assert.equal(p.views.get('page').visible, false);
  await call({ op: 'hello', viewId: 'side', visible: true });
  assert.equal(posts.length, 2, 'the sidebar\'s view is not announced on the channel');
  p.onMessage({ type: 'open', reqId: 'r1', viewId: 'page', target: { kind: 'companion', companionId: 'b1' } });
  p.onMessage({ type: 'retry', reqId: 'r2', viewId: 'page' });
  await settle();
  const results = posts.filter((m) => m.type === 'result').sort((a, b) => a.reqId.localeCompare(b.reqId));
  assert.deepEqual(results, [{ type: 'result', reqId: 'r1', ok: true }, { type: 'result', reqId: 'r2', ok: true }]);
  p.onMessage({ type: 'bye', viewId: 'page' });
  assert.deepEqual([...p.views.keys()], ['side']);
  assert.equal(p.running, true, 'the sidebar\'s view still keeps it going');
});

// ── A view's write only while its lock is still held ──

/**
 * The view's MCP Apps App over this logic page, as Cindy carries office_view: a failed call comes back as isError with only the
 * message as its text. While holdReads is set, the answer of a kv-get is held back (the view paused right after its read) until
 * its entry in held is called.
 */
function viewApp(start) {
  const app = {
    calls: [],
    held: [],
    holdReads: false,
    ops: () => app.calls.map((a) => a.op),
    async callServerTool(params) {
      assert.equal(params.name, VIEW_TOOL);
      const args = params.arguments;
      app.calls.push(args);
      const m = await start(args);
      if (args.op === 'kv-get' && app.holdReads) await new Promise((r) => app.held.push(r));
      return m.ok ? m.result : { isError: true, content: [{ type: 'text', text: m.message }] };
    },
  };
  return app;
}

/** Count the logic page's kvChanged (it reads the switches again after a view's write). */
function countChanges(p) {
  const n = { changed: 0 };
  p.prefsChanged = async () => {
    n.changed++;
  };
  return n;
}

test('kv-put is written only while the view still holds its lock: refused (LOCK_LOST) once the 15 s ran out, after unlock, with no token or another one; nothing written, kvChanged not called', async () => {
  const locks = fakeLocks();
  const kv = kvServer({ xmas: true });
  const { p, call, clock, answeredOnce } = setup({ locks, fetch: kv.fetch });
  const n = countChanges(p);
  const put = (obj, token) => call(token === undefined ? { op: 'kv-put', body: JSON.stringify(obj) } : { op: 'kv-put', body: JSON.stringify(obj), token });
  const refused = (r, what) => {
    assert.equal(r.ok, false, what);
    assert.equal(r.errorCode, 'LOCK_LOST', what);
    assert.match(r.message, /^LOCK_LOST: /, 'the code leads the message too');
  };
  // Within the 15 s after the grant: written, and the logic page reads the switches again.
  const { token } = data(await call({ op: 'lock', name: KV_LOCK }));
  await clock.advance(14999);
  assert.deepEqual(data(await put({ xmas: false }, token)), { status: 204 });
  assert.deepEqual(kv.obj, { xmas: false });
  assert.equal(n.changed, 1);
  // The view paused past the 15 s: the lock went by itself, and a write with its token is not taken.
  await clock.advance(1);
  assert.equal(locks.s.held, null, 'let go by itself');
  refused(await put({ xmas: true, stale: 1 }, token), 'after the 15 s');
  // Unlocked: the same.
  const second = data(await call({ op: 'lock', name: KV_LOCK })).token;
  await call({ op: 'unlock', token: second });
  refused(await put({ stale: 2 }, second), 'after unlock');
  // With the lock held for a view now: no token, one never given out, or an old one are refused all the same.
  const third = data(await call({ op: 'lock', name: KV_LOCK })).token;
  refused(await put({ stale: 3 }), 'no token');
  refused(await put({ stale: 4 }, 'f'.repeat(32)), 'a token never given out');
  refused(await put({ stale: 5 }, token), 'an old token');
  // A token not even of the right shape is a wrong argument.
  assert.equal((await call({ op: 'kv-put', body: '{}', token: 7 })).errorCode, 'INVALID_ARGS');
  assert.deepEqual(kv.obj, { xmas: false }, 'nothing written');
  assert.equal(kv.puts, 1);
  assert.equal(n.changed, 1, 'kvChanged only for the write that was taken');
  // The token of the lock held now: written.
  assert.deepEqual(data(await put({ xmas: false, lang: 'en' }, third)), { status: 204 });
  assert.deepEqual(kv.obj, { xmas: false, lang: 'en' });
  assert.equal(n.changed, 2);
  await call({ op: 'unlock', token: third });
  assert.equal(locks.s.held, null);
  assert.equal(p.viewLocks.held.size, 0);
  assert.equal(clock.pending(), 0, 'no timer left behind');
  answeredOnce();
});

test('without Web Locks the token holds nothing, but it is known and runs out the same way: a write is checked alike', async () => {
  const kv = kvServer({ xmas: true });
  const { p, call, clock, answeredOnce } = setup({ locks: null, fetch: kv.fetch });
  const n = countChanges(p);
  const put = (obj, token) => call(token === undefined ? { op: 'kv-put', body: JSON.stringify(obj) } : { op: 'kv-put', body: JSON.stringify(obj), token });
  const { token } = data(await call({ op: 'lock', name: KV_LOCK }));
  assert.equal(p.viewLocks.locks, null, 'no Web Locks here');
  assert.equal(p.viewLocks.held.size, 1, 'the token is known');
  assert.equal(clock.pending(), 1, 'and runs out');
  await clock.advance(14999);
  assert.deepEqual(data(await put({ xmas: false }, token)), { status: 204 });
  await clock.advance(1);
  assert.equal(p.viewLocks.held.size, 0);
  assert.equal((await put({ stale: 1 }, token)).errorCode, 'LOCK_LOST', 'ran out');
  const second = data(await call({ op: 'lock', name: KV_LOCK })).token;
  assert.equal((await put({ stale: 2 })).errorCode, 'LOCK_LOST', 'no token');
  assert.equal((await put({ stale: 3 }, 'never-given-out')).errorCode, 'LOCK_LOST', 'a token never given out');
  await call({ op: 'unlock', token: second });
  assert.equal((await put({ stale: 4 }, second)).errorCode, 'LOCK_LOST', 'unlocked');
  assert.deepEqual(kv.obj, { xmas: false }, 'nothing written');
  assert.equal(kv.puts, 1);
  assert.equal(n.changed, 1);
  assert.equal(clock.pending(), 0, 'no timer left behind');
  answeredOnce();
});

test('a write under way keeps the lock until it has landed, past the 15 s or an unlock: no other page reads before it does', async () => {
  const locks = fakeLocks();
  const kv = kvServer({ xmas: true });
  let gate = null; // a PUT waits on it while set
  const fetchFn = async (url, init) => {
    if (init && init.method === 'PUT' && gate) await gate.promise;
    return kv.fetch(url, init);
  };
  const { p, start, call, clock, answeredOnce } = setup({ locks, fetch: fetchFn });
  const n = countChanges(p);
  const open = () => {
    const g = gate;
    gate = null;
    g.resolve();
  };
  // Taken just before the 15 s ran out, its write still under way when they do.
  const { token } = data(await call({ op: 'lock', name: KV_LOCK }));
  await clock.advance(14000);
  gate = deferred();
  const put = start({ op: 'kv-put', body: JSON.stringify({ xmas: true, muted: true }), token });
  let wrote = false;
  const other = updateKv({ hideQuiet: true }, { fetchFn: kv.fetch, locks }).then(() => { wrote = true; });
  await clock.advance(2000);
  assert.equal(p.viewLocks.held.has(token), false, 'no write is taken with it any more');
  assert.equal((await call({ op: 'kv-put', body: '{}', token })).errorCode, 'LOCK_LOST');
  assert.ok(locks.s.held, 'but the lock stays while the write it took is under way');
  assert.equal(wrote, false);
  open();
  assert.deepEqual(data(await soon(put)), { status: 204 });
  await soon(other, 5);
  assert.equal(wrote, true, 'then the other page writes');
  assert.deepEqual(kv.obj, { xmas: true, muted: true, hideQuiet: true }, 'having read what the view wrote');
  // The view unlocking while its write is under way (its call gave up waiting first): the same.
  const second = data(await call({ op: 'lock', name: KV_LOCK })).token;
  gate = deferred();
  const put2 = start({ op: 'kv-put', body: JSON.stringify({ ...kv.obj, lang: 'en' }), token: second });
  await settle();
  assert.deepEqual(data(await call({ op: 'unlock', token: second })), {});
  wrote = false;
  const other2 = updateKv({ xmas: false }, { fetchFn: kv.fetch, locks }).then(() => { wrote = true; });
  await settle();
  assert.ok(locks.s.held, 'kept until the write lands');
  assert.equal(wrote, false);
  open();
  assert.deepEqual(data(await soon(put2)), { status: 204 });
  await soon(other2, 5);
  assert.deepEqual(kv.obj, { xmas: false, muted: true, hideQuiet: true, lang: 'en' });
  assert.equal(n.changed, 2);
  assert.equal(locks.s.held, null);
  assert.equal(clock.pending(), 0);
  answeredOnce();
});

test('with the Web Locks Node has (where it has them): a write under way keeps the lock past the 15 s, let go once it lands', { skip: typeof navigator === 'undefined' || !navigator.locks ? 'no Web Locks in this Node' : false }, async () => {
  const clock = fakeClock();
  const vl = new ViewLocks({ locks: navigator.locks, setTimeout: clock.setTimeout, clearTimeout: clock.clearTimeout });
  const held = async () => (await navigator.locks.query()).held.filter((l) => l.name === KV_LOCK).length;
  let ran = 0;
  const write = async () => {
    ran++;
    return 'written';
  };
  const token = await soon(vl.take(KV_LOCK), 20);
  assert.equal(await vl.whileHeld(token, write), 'written');
  const gate = deferred();
  const writing = vl.whileHeld(token, () => gate.promise.then(() => 'landed'));
  await clock.advance(15000);
  await assert.rejects(vl.whileHeld(token, write), (e) => e.code === 'LOCK_LOST');
  assert.equal(await held(), 1, 'kept while the write is under way');
  gate.resolve();
  assert.equal(await soon(writing, 5), 'landed');
  for (let i = 0; i < 20 && (await held()); i++) await settle();
  assert.equal(await held(), 0, 'let go once it landed');
  for (const t of [token, undefined, 'never-given-out']) await assert.rejects(vl.whileHeld(t, write), (e) => e.code === 'LOCK_LOST');
  assert.equal(ran, 1, 'a refused write never runs');
  assert.equal(clock.pending(), 0);
});

test('the view writing through the tool: under the lock, its token on the write; outside the lock nothing lands', async () => {
  const locks = fakeLocks();
  const kv = kvServer({ xmas: true });
  const { p, start, clock, answeredOnce } = setup({ locks, fetch: kv.fetch });
  const n = countChanges(p);
  const app = viewApp(start);
  const fetchFn = toolKvFetch(app);
  // As the view saves a switch (app.js): read, merge and write inside the lock, with its token.
  assert.deepEqual(await soon(updateKv({ hideQuiet: true }, { fetchFn, locks: toolLocks(app) }), 5), { xmas: true, hideQuiet: true });
  assert.deepEqual(app.ops(), ['lock', 'kv-get', 'kv-put', 'unlock']);
  const [, , put, unlock] = app.calls;
  assert.ok(put.token && put.token === unlock.token, 'the write carries the token of the lock it was taken in');
  assert.deepEqual(kv.obj, { xmas: true, hideQuiet: true });
  assert.equal(n.changed, 1);
  // A write outside the lock (no request running) carries no token and is refused: nothing written.
  const body = JSON.stringify({ xmas: false });
  await assert.rejects(fetchFn('/kv', { method: 'PUT', body }), (e) => e.code === 'LOCK_LOST');
  assert.deepEqual(app.calls.at(-1), { op: 'kv-put', body }, 'no token, not even the last one');
  await assert.rejects(updateKv({ xmas: false }, { fetchFn }), (e) => e.code === 'LOCK_LOST', 'updateKv without the lock');
  assert.deepEqual(kv.obj, { xmas: true, hideQuiet: true });
  assert.equal(kv.puts, 1);
  assert.equal(n.changed, 1);
  assert.equal(locks.s.held, null);
  assert.equal(clock.pending(), 0);
  answeredOnce();
});

test('the view paused past its lock\'s 15 s: its write is refused and done again under a fresh lock, merged into what the full page saved meanwhile', async () => {
  const locks = fakeLocks();
  const kv = kvServer({ xmas: true, order: ['c:1'] });
  const { p, start, clock, answeredOnce } = setup({ locks, fetch: kv.fetch });
  const n = countChanges(p);
  const app = viewApp(start);
  const view = { fetchFn: toolKvFetch(app), locks: toolLocks(app) };
  // The owner mutes the sounds in the sidebar; the view is paused right after its read.
  app.holdReads = true;
  const saving = updateKv({ muted: true }, view);
  await turns();
  assert.deepEqual(app.ops(), ['lock', 'kv-get']);
  assert.equal(app.held.length, 1);
  app.holdReads = false;
  // Its lock goes after 15 s, and the full page arranges the office (its own Web Lock and fetch).
  await clock.advance(15000);
  assert.equal(locks.s.held, null);
  assert.deepEqual(await soon(updateKv({ order: ['p:2', 'c:1'] }, { fetchFn: kv.fetch, locks }), 5), { xmas: true, order: ['p:2', 'c:1'] });
  // The view goes on.
  app.held.shift()();
  assert.deepEqual(await soon(saving, 20), { xmas: true, order: ['p:2', 'c:1'], muted: true });
  assert.deepEqual(kv.obj, { xmas: true, order: ['p:2', 'c:1'], muted: true }, 'both changes kept');
  assert.equal(kv.puts, 2, 'the full page\'s write and the view\'s second one: its first never landed');
  assert.deepEqual(app.ops(), ['lock', 'kv-get', 'kv-put', 'unlock', 'lock', 'kv-get', 'kv-put', 'unlock'], 'read, merged and written once more');
  const puts = app.calls.filter((a) => a.op === 'kv-put');
  const unlocks = app.calls.filter((a) => a.op === 'unlock');
  assert.deepEqual(JSON.parse(puts[0].body), { xmas: true, order: ['c:1'], muted: true }, 'what it would have put back');
  assert.equal(puts[0].token, unlocks[0].token);
  assert.equal(puts[1].token, unlocks[1].token);
  assert.notEqual(puts[1].token, puts[0].token, 'under a fresh lock');
  assert.equal(n.changed, 1, 'kvChanged for the write that landed only');
  assert.equal(locks.s.held, null);
  assert.equal(p.viewLocks.held.size, 0);
  assert.equal(clock.pending(), 0);
  answeredOnce();
});

test('refused once more (paused past the 15 s again), the view gives up as any failed save does: nothing written', async () => {
  const locks = fakeLocks();
  const kv = kvServer({ xmas: true });
  const { p, start, clock, answeredOnce } = setup({ locks, fetch: kv.fetch });
  const n = countChanges(p);
  const app = viewApp(start);
  app.holdReads = true;
  const saving = updateKv({ muted: true }, { fetchFn: toolKvFetch(app), locks: toolLocks(app) }).then(() => 'saved', (e) => e.code);
  for (let i = 1; i <= 2; i++) {
    await turns();
    assert.equal(app.held.length, 1, `read ${i} answered, the view paused`);
    await clock.advance(15000);
    app.held.shift()();
  }
  assert.equal(await soon(saving, 20), 'LOCK_LOST', 'it fails, as a write that fails does');
  assert.deepEqual(app.ops(), ['lock', 'kv-get', 'kv-put', 'unlock', 'lock', 'kv-get', 'kv-put', 'unlock'], 'once more, not again');
  assert.deepEqual(kv.obj, { xmas: true });
  assert.equal(kv.puts, 0);
  assert.equal(n.changed, 0);
  assert.equal(locks.s.held, null);
  assert.equal(clock.pending(), 0);
  answeredOnce();
});

test('the view\'s saves take turns, as Web Locks grant them: one paused past its lock never writes with the token of a lock taken since', async () => {
  const locks = fakeLocks();
  const kv = kvServer({ xmas: true });
  const { p, start, clock, answeredOnce } = setup({ locks, fetch: kv.fetch });
  countChanges(p);
  const app = viewApp(start);
  const view = { fetchFn: toolKvFetch(app), locks: toolLocks(app) };
  // A: the owner mutes the sounds; the view is paused right after its read, and its lock runs out.
  app.holdReads = true;
  const a = updateKv({ muted: true }, view);
  await turns();
  assert.equal(app.held.length, 1);
  await clock.advance(15000);
  // The full page arranges the office meanwhile.
  assert.deepEqual(await soon(updateKv({ order: ['p:1'] }, { fetchFn: kv.fetch, locks }), 5), { xmas: true, order: ['p:1'] });
  // B: another save of the view comes now. It waits for A: were it to take a lock and pause after its read, A going on
  // would find B's token lent, and put back its old read.
  const b = updateKv({ hideQuiet: true }, view);
  await turns();
  assert.deepEqual(app.ops(), ['lock', 'kv-get'], 'B waits its turn');
  app.holdReads = false;
  app.held.shift()();
  await turns();
  while (app.held.length) app.held.shift()();
  await soon(Promise.all([a, b]), 20);
  assert.deepEqual(kv.obj, { xmas: true, order: ['p:1'], muted: true, hideQuiet: true }, 'nothing lost');
  assert.deepEqual(app.ops(), ['lock', 'kv-get', 'kv-put', 'unlock', 'lock', 'kv-get', 'kv-put', 'unlock', 'lock', 'kv-get', 'kv-put', 'unlock'], 'A, A again, then B');
  assert.equal(kv.puts, 3);
  assert.equal(locks.s.held, null);
  assert.equal(clock.pending(), 0);
  answeredOnce();
});
