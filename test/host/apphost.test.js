// The page's side of office_view (src/host/apphost.js), against a fake App and a fake clock.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { VIEW_TOOL, HELLO_VISIBLE_MS, HELLO_HIDDEN_MS, KV_BODY_MAX, viewToolData, callViewTool, toolKvFetch, toolLocks, hostTheme, hostLocale, hostStyleVariables, ANSWER_TIMEOUT_MS, AppBridge } from '../../src/host/apphost.js';
import { readKv, updateKv } from '../../src/host/kvstore.js';
import { saveLook } from '../../src/looks/customstore.js';
import { PRESETS, PRESET_REF } from '../../src/looks/lookpresets.js';

/** A successful CallToolResult as the logic page sends it. */
const ok = (data) => ({ structuredContent: data, content: [{ type: 'text', text: JSON.stringify(data) }] });
const fail = (message) => ({ isError: true, content: [{ type: 'text', text: message }] });
const flush = () => new Promise((r) => setImmediate(r));

/** A fake connected App: `answer(args)` gives each call's result or throws; every call is kept as { args, options }. */
function fakeApp(answer) {
  const calls = [];
  return {
    calls,
    ops: () => calls.map((c) => c.args.op),
    async callServerTool(params, options) {
      assert.equal(params.name, VIEW_TOOL);
      calls.push({ args: params.arguments, options });
      return answer(params.arguments, calls.length);
    },
  };
}

/** The logic page's side of /kv and the lock, in memory. */
function fakeLogic(stored = {}) {
  const state = { stored: JSON.stringify(stored), held: null, tokens: 0, puts: [] };
  const app = fakeApp((a) => {
    if (a.op === 'kv-get') return ok({ status: 200, value: JSON.parse(state.stored) });
    if (a.op === 'kv-put') {
      state.puts.push(a.body);
      state.stored = a.body;
      return ok({ status: 204 });
    }
    if (a.op === 'lock') {
      if (a.name !== 'office-buddies-kv') return fail('INVALID_ARGS: name');
      if (state.held) return fail('LOCK_TIMEOUT: the lock is held');
      state.held = `t${++state.tokens}`;
      return ok({ token: state.held });
    }
    if (a.op === 'unlock') {
      if (a.token === state.held) state.held = null;
      return ok({});
    }
    return fail('INVALID_ARGS: op');
  });
  return { app, state };
}

/** A clock for the bridge's timers: fire() runs the one due. */
function fakeClock() {
  const timers = new Map();
  let next = 0;
  return {
    setTimeout: (f, ms) => {
      timers.set(++next, { f, ms });
      return next;
    },
    clearTimeout: (id) => timers.delete(id),
    pending: () => [...timers.values()].map((x) => x.ms),
    fire() {
      const [id, t] = [...timers.entries()][0] || [];
      assert.ok(t, 'a timer is set');
      timers.delete(id);
      t.f();
    },
  };
}

// ── Reading results ──

test('a result is read from its structuredContent, else from the JSON in its text, unwrapped once when a host wrapped it', () => {
  const data = { rev: 3, looksRev: 1 };
  assert.deepEqual(viewToolData(ok(data)), data);
  assert.deepEqual(viewToolData({ content: [{ type: 'text', text: JSON.stringify(data) }] }), data, 'text only');
  assert.deepEqual(viewToolData({ content: [{ type: 'image', data: 'x' }, { type: 'text', text: '{"a":1}' }] }), { a: 1 }, 'the text item');
  assert.deepEqual(viewToolData({ structuredContent: ok(data) }), data, 'the whole result as structuredContent');
  assert.deepEqual(viewToolData({ content: [{ type: 'text', text: JSON.stringify(ok(data)) }] }), data, 'the whole result as text');
  assert.deepEqual(viewToolData({ structuredContent: data, content: [{ type: 'text', text: 'not JSON' }] }), data, 'structuredContent first');
  assert.deepEqual(viewToolData(ok({})), {});
});

test('a failed or unreadable result throws, with the error code from its message', () => {
  const code = (fn) => {
    try {
      fn();
    } catch (e) {
      assert.ok(e instanceof Error);
      return e.code;
    }
    assert.fail('did not throw');
  };
  assert.equal(code(() => viewToolData(fail('LOCK_TIMEOUT: waited 10 s'))), 'LOCK_TIMEOUT');
  assert.equal(code(() => viewToolData(fail('INVALID_ARGS'))), 'INVALID_ARGS');
  assert.equal(code(() => viewToolData({ isError: true, structuredContent: { rev: 1 }, content: [] })), 'TOOL_FAILED', 'isError wins over data');
  assert.equal(code(() => viewToolData(fail('something broke'))), 'TOOL_FAILED');
  assert.equal(code(() => viewToolData({ structuredContent: fail('KV_FAILED: no /kv') })), 'KV_FAILED', 'an error wrapped once more');
  assert.equal(code(() => viewToolData({ content: [{ type: 'text', text: JSON.stringify({ ...fail('LOCK_TIMEOUT'), structuredContent: { token: 't' } }) }] })), 'LOCK_TIMEOUT', 'wrapped: isError wins over data too');
  for (const junk of [null, undefined, 'x', 7, [], {}, { content: [] }, { content: [{ type: 'text', text: 'nope' }] }, { content: [{ type: 'text', text: '[1,2]' }] }, { content: [{ type: 'text', text: 'null' }] }, { structuredContent: [1] }]) {
    assert.equal(code(() => viewToolData(junk)), 'TOOL_FAILED', JSON.stringify(junk));
  }
});

test('a call goes to office_view with its arguments and a time limit; a call that throws fails with a code', async () => {
  const app = fakeApp(() => ok({ rev: 0 }));
  assert.deepEqual(await callViewTool(app, { op: 'hello', viewId: 'v1', visible: true }), { rev: 0 });
  assert.deepEqual(app.calls[0].args, { op: 'hello', viewId: 'v1', visible: true });
  assert.ok(app.calls[0].options.timeout > 0 && app.calls[0].options.timeout <= 30000, 'never the SDK minute');
  await callViewTool(app, { op: 'retry', viewId: 'v1' }, 30000);
  assert.equal(app.calls[1].options.timeout, 30000);
  const timedOut = fakeApp(() => {
    throw new Error('MCP error -32001: Request timed out');
  });
  await assert.rejects(callViewTool(timedOut, { op: 'hello' }), (e) => e.code === 'TIMEOUT');
  await assert.rejects(callViewTool(fakeApp(() => Promise.reject(new Error('gone'))), { op: 'hello' }), (e) => e.code === 'TOOL_FAILED');
  await assert.rejects(callViewTool(fakeApp(() => fail('INVALID_ARGS: viewId')), { op: 'hello' }), (e) => e.code === 'INVALID_ARGS');
  await assert.rejects(callViewTool(null, { op: 'hello' }), (e) => e.code === 'TOOL_FAILED', 'not connected');
});

// ── /kv and the lock over the tool ──

test('/kv over the tool answers like fetch: GET the stored object, PUT the whole object as it is', async () => {
  const { app, state } = fakeLogic({ xmas: false, origins: { a: 1 } });
  const kv = toolKvFetch(app);
  const r = await kv('/kv');
  assert.equal(r.ok, true);
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { xmas: false, origins: { a: 1 } });
  assert.deepEqual(JSON.parse(await r.text()), { xmas: false, origins: { a: 1 } });
  assert.deepEqual(app.calls[0].args, { op: 'kv-get' });
  // The body goes over exactly as given (host/kvstore.js writes the whole object).
  const body = JSON.stringify({ xmas: true, lang: 'en', note: 'a "quoted" </script> 雨衣女孩' });
  const w = await kv('/kv', { method: 'PUT', body });
  assert.equal(w.ok, true);
  assert.equal(w.status, 204);
  assert.deepEqual(app.calls[1].args, { op: 'kv-put', body });
  assert.equal(state.stored, body);
  assert.deepEqual(await readKv(kv), JSON.parse(body));
});

test('/kv over the tool: nothing stored reads as null, a refusing status is not ok, a failed call rejects like a network error', async () => {
  const kvWith = (answer) => toolKvFetch(fakeApp(answer));
  const empty = await kvWith(() => ok({ status: 200, value: null }))('/kv');
  assert.equal(empty.ok, true);
  assert.equal(await empty.json(), null);
  assert.deepEqual(await readKv(kvWith(() => ok({ status: 200, value: null }))), {}, 'readKv: {}');
  assert.equal(await (await kvWith(() => ok({ status: 200, value: [1] }))('/kv')).json(), null, 'not an object: null');
  const refused = await kvWith(() => ok({ status: 500, value: null }))('/kv');
  assert.equal(refused.ok, false);
  assert.equal(refused.status, 500);
  await assert.rejects(readKv(kvWith(() => ok({ status: 500, value: null }))), /KV_READ_500/);
  assert.equal((await kvWith(() => ok({ value: {} }))('/kv')).ok, false, 'no status: not ok');
  await assert.rejects(kvWith(() => fail('KV_FAILED: /kv unreadable'))('/kv'), (e) => e.code === 'KV_FAILED');
  await assert.rejects(kvWith(() => ok({}))('/wake'), (e) => e.code === 'INVALID_ARGS', 'only /kv');
  await assert.rejects(kvWith(() => ok({}))('/kv', { method: 'DELETE' }), (e) => e.code === 'INVALID_ARGS');
  await assert.rejects(kvWith(() => ok({}))('/kv', { method: 'PUT', body: { a: 1 } }), (e) => e.code === 'INVALID_ARGS', 'JSON text only');
});

test('/kv over the tool: a body longer than the tool takes is refused unsent (413)', async () => {
  const app = fakeApp(() => ok({ status: 204 }));
  const kv = toolKvFetch(app);
  const big = JSON.stringify({ x: 'a'.repeat(KV_BODY_MAX) });
  const r = await kv('/kv', { method: 'PUT', body: big });
  assert.equal(r.ok, false);
  assert.equal(r.status, 413);
  assert.equal(app.calls.length, 0);
  await assert.rejects(updateKv({ x: 'a'.repeat(KV_BODY_MAX) }, { fetchFn: toolKvFetch(fakeLogic().app) }), /KV_WRITE_413/, 'updateKv does not take it as saved');
});

test('the lock over the tool: fn runs while the logic page holds it, and it is let go after, with the token it was granted', async () => {
  const { app, state } = fakeLogic();
  const locks = toolLocks(app);
  const v = await locks.request('office-buddies-kv', async () => {
    assert.equal(state.held, 't1', 'held while fn runs');
    return 42;
  });
  assert.equal(v, 42);
  assert.deepEqual(app.calls.map((c) => c.args), [{ op: 'lock', name: 'office-buddies-kv' }, { op: 'unlock', token: 't1' }]);
  assert.equal(state.held, null);
});

test('the lock over the tool is let go when fn fails, and fn never runs without it', async () => {
  const { app, state } = fakeLogic();
  const locks = toolLocks(app);
  await assert.rejects(locks.request('office-buddies-kv', async () => {
    throw new Error('boom');
  }), /boom/, "fn's own error comes back");
  assert.deepEqual(app.ops(), ['lock', 'unlock']);
  assert.equal(state.held, null, 'let go');
  // Held elsewhere (LOCK_TIMEOUT after 10 s): fn does not run, nothing to let go.
  state.held = 'other';
  let ran = false;
  await assert.rejects(locks.request('office-buddies-kv', async () => { ran = true; }), (e) => e.code === 'LOCK_TIMEOUT');
  assert.equal(ran, false);
  assert.deepEqual(app.ops(), ['lock', 'unlock', 'lock']);
  // A lock answered without a token (or an odd one): not taken as held.
  for (const odd of [{}, { token: '' }, { token: 7 }, { token: null }]) {
    await assert.rejects(toolLocks(fakeApp(() => ok(odd))).request('office-buddies-kv', async () => { ran = true; }), JSON.stringify(odd));
  }
  assert.equal(ran, false);
  // Letting go that fails does not hide fn's result (the logic page lets go by itself after 15 s).
  const flaky = toolLocks(fakeApp((a) => (a.op === 'lock' ? ok({ token: 'k' }) : fail('TOOL_FAILED'))));
  assert.equal(await flaky.request('office-buddies-kv', async () => 'done'), 'done');
});

test('switches and looks are saved through the tool as in a plugin page: read, change some fields, write, inside the lock', async () => {
  const { app, state } = fakeLogic({ origins: { k: 'c1' }, xmas: true });
  const deps = { fetchFn: toolKvFetch(app), locks: toolLocks(app) };
  await updateKv({ xmas: false, lang: 'en' }, deps);
  assert.deepEqual(app.ops(), ['lock', 'kv-get', 'kv-put', 'unlock']);
  assert.deepEqual(JSON.parse(state.stored), { origins: { k: 'c1' }, xmas: false, lang: 'en' }, "the logic page's fields kept");
  const preset = PRESET_REF + PRESETS[0].id;
  const r = await saveLook('bot_1_aaaaaa', { ref: preset }, deps);
  assert.equal(r.ok, true);
  assert.deepEqual(JSON.parse(state.stored).looks, { bot_1_aaaaaa: preset });
  assert.equal(JSON.parse(state.stored).lang, 'en');
  assert.equal(state.held, null);
  // /kv unreadable: nothing written (looks/customstore.js says 'kv').
  const broken = fakeApp((a) => (a.op === 'lock' ? ok({ token: 'k' }) : a.op === 'unlock' ? ok({}) : fail('KV_FAILED')));
  assert.deepEqual(await saveLook('bot_1_aaaaaa', { ref: preset }, { fetchFn: toolKvFetch(broken), locks: toolLocks(broken) }), { ok: false, code: 'kv' });
  assert.ok(!broken.ops().includes('kv-put'));
  assert.equal(broken.ops().at(-1), 'unlock');
});

// ── The host context ──

test('the host context: theme, language and the colour variables worth setting', () => {
  assert.equal(hostTheme({ theme: 'dark' }), 'dark');
  assert.equal(hostTheme({ theme: 'light' }), 'light');
  for (const odd of [{}, { theme: 'DARK' }, { theme: 'sepia' }, null, undefined, 'dark']) assert.equal(hostTheme(odd), null);
  assert.equal(hostLocale({ locale: 'zh-CN' }), 'zh-CN');
  assert.equal(hostLocale({ locale: ' en-US ' }), 'en-US');
  for (const odd of [{}, { locale: '' }, { locale: 7 }, { locale: 'x'.repeat(65) }, null]) assert.equal(hostLocale(odd), null);
  const ctx = {
    theme: 'dark',
    styles: {
      variables: {
        '--color-background-primary': '#181818',
        '--color-text-primary': ' rgba(255, 255, 255, 0.82) ',
        '--color-border-primary': '',
        '--font-sans': 'Inter, sans-serif',
        '--border-radius-md': '8px',
        '--co-bg': 'red',
        '--surface': 'red',
        'color': 'red',
        '--color-text-secondary': null,
        '--color-text-tertiary': 'x'.repeat(401),
      },
    },
  };
  assert.deepEqual(hostStyleVariables(ctx), [
    ['--color-background-primary', '#181818'],
    ['--color-text-primary', 'rgba(255, 255, 255, 0.82)'],
    ['--font-sans', 'Inter, sans-serif'],
    ['--border-radius-md', '8px'],
  ], "only the MCP Apps families, never the page's own; empty or odd values left out");
  for (const odd of [{}, { styles: null }, { styles: { variables: [] } }, null]) assert.deepEqual(hostStyleVariables(odd), []);
});

// ── The bridge ──

function bridgeWith(answer, { visible = true, valid } = {}) {
  const app = fakeApp(answer);
  const clock = fakeClock();
  const seen = { snapshots: [], connected: 0, looks: 0 };
  let vis = visible;
  const b = new AppBridge(app, (s) => seen.snapshots.push(s), () => seen.connected++, {
    viewId: 'view-1',
    isVisible: () => vis,
    setTimeout: clock.setTimeout,
    clearTimeout: clock.clearTimeout,
    validSnapshot: valid,
  });
  b.onLooks = () => seen.looks++;
  return { b, app, clock, seen, setVisible: (v) => { vis = v; } };
}

const snap = (n) => ({ v: 1, observedAt: n, companions: { state: 'ok', items: [] } });

test('the bridge says hello at once, takes the snapshot with its revision, and then asks with that revision', async () => {
  const { b, app, clock, seen } = bridgeWith((a) => (a.rev === 3 ? ok({ rev: 3, looksRev: 0 }) : ok({ rev: 3, looksRev: 0, snapshot: snap(1) })));
  b.start();
  await flush();
  assert.deepEqual(app.calls[0].args, { op: 'hello', viewId: 'view-1', visible: true }, 'the first hello has no revision');
  assert.equal(seen.connected, 1);
  assert.deepEqual(seen.snapshots, [snap(1)]);
  assert.equal(b.connected, true);
  assert.deepEqual(clock.pending(), [HELLO_VISIBLE_MS]);
  clock.fire();
  await flush();
  assert.deepEqual(app.calls[1].args, { op: 'hello', viewId: 'view-1', visible: true, rev: 3 });
  assert.equal(seen.connected, 1, 'connected once');
  assert.equal(seen.snapshots.length, 1, 'nothing new: no snapshot');
});

test('the bridge: a new revision brings the new snapshot; a looksRev other than the last one reads the looks again', async () => {
  let n = 0;
  const answers = [
    ok({ rev: 1, looksRev: 5, snapshot: snap(1) }),
    ok({ rev: 1, looksRev: 5 }),
    ok({ rev: 2, looksRev: 5, snapshot: snap(2) }),
    ok({ rev: 2, looksRev: 6 }),
    ok({ rev: 2, looksRev: 6 }),
    ok({ rev: 0, looksRev: 0, snapshot: snap(3) }), // the logic page started again
  ];
  const { b, app, clock, seen } = bridgeWith(() => answers[n++]);
  b.start();
  for (let i = 0; i < answers.length; i++) {
    await flush();
    if (i < answers.length - 1) clock.fire();
  }
  assert.deepEqual(seen.snapshots, [snap(1), snap(2), snap(3)]);
  assert.equal(seen.looks, 2, 'the first looksRev is where it starts; then 5 → 6 and 6 → 0');
  assert.deepEqual(app.calls.map((c) => c.args.rev), [undefined, 1, 1, 2, 2, 2]);
});

test('the bridge: a snapshot that does not pass, or comes without a proper revision, does not move the revision', async () => {
  const answers = [ok({ rev: 4, looksRev: 0, snapshot: { v: 2 } }), ok({ rev: 4, looksRev: 0, snapshot: snap(1) }), ok({ rev: 'x', snapshot: snap(2) }), ok({ snapshot: snap(3) })];
  let n = 0;
  const { b, app, clock, seen } = bridgeWith(() => answers[n++], { valid: (s) => s.v === 1 });
  b.start();
  for (let i = 0; i < answers.length; i++) {
    await flush();
    if (i < answers.length - 1) clock.fire();
  }
  assert.deepEqual(seen.snapshots, [snap(1), snap(2), snap(3)]);
  assert.deepEqual(app.calls.map((c) => c.args.rev), [undefined, undefined, 4, undefined]);
});

test('the bridge never has two hellos under way; one asked for meanwhile follows right after, with the visibility then', async () => {
  const pending = [];
  const { b, app, clock, setVisible } = bridgeWith(() => new Promise((resolve) => pending.push(resolve)));
  b.start();
  await flush();
  assert.equal(app.calls.length, 1);
  b._hello(); // the page became hidden
  setVisible(false);
  b._hello();
  await flush();
  assert.equal(app.calls.length, 1, 'still the one');
  assert.deepEqual(clock.pending(), [], 'no timer while one is under way');
  pending.shift()(ok({ rev: 1, looksRev: 0, snapshot: snap(1) }));
  await flush();
  assert.equal(app.calls.length, 2, 'one more, right after');
  assert.equal(app.calls[1].args.visible, false);
  pending.shift()(ok({ rev: 1, looksRev: 0 }));
  await flush();
  assert.equal(app.calls.length, 2);
  assert.deepEqual(clock.pending(), [HELLO_HIDDEN_MS], 'hidden: about once a minute');
  // Visible again: at once, and the visible cadence after it.
  setVisible(true);
  b._hello();
  assert.deepEqual(clock.pending(), [], 'the hidden timer is dropped');
  await flush();
  assert.equal(app.calls.length, 3);
  assert.equal(app.calls[2].args.visible, true);
  pending.shift()(ok({ rev: 1, looksRev: 0 }));
  await flush();
  assert.deepEqual(clock.pending(), [HELLO_VISIBLE_MS]);
});

test('the bridge keeps asking while the logic page does not answer, and is connected from the first hello answered', async () => {
  let n = 0;
  const { b, clock, seen } = bridgeWith(() => (++n < 3 ? fail('TOOL_FAILED: starting') : ok({ rev: 0, looksRev: 0, snapshot: snap(1) })));
  b.start();
  await flush();
  assert.equal(seen.connected, 0);
  assert.equal(b.connected, false);
  assert.deepEqual(clock.pending(), [HELLO_VISIBLE_MS]);
  clock.fire();
  await flush();
  clock.fire();
  await flush();
  assert.equal(seen.connected, 1);
  assert.deepEqual(seen.snapshots, [snap(1)]);
});

test("the bridge's requests: open and retry as the plugin pages ask them, a failed call as { ok: false, error }", async () => {
  const { b, app, clock } = bridgeWith((a) => {
    if (a.op === 'open') return a.target && a.target.kind === 'companion' ? ok({ ok: true }) : ok({ ok: false, error: 'INVALID_PARAMS' });
    if (a.op === 'retry') return ok({ ok: true });
    return ok({ rev: 0, looksRev: 0, snapshot: snap(1) });
  });
  b.start();
  await flush();
  const target = { kind: 'companion', companionId: 'bot_1', interactionRef: 'r1' };
  assert.deepEqual(await b.request('open', { target }), { ok: true });
  assert.deepEqual(app.calls[1].args, { op: 'open', viewId: 'view-1', target });
  assert.equal(app.calls[1].options.timeout, 15000);
  assert.deepEqual(await b.request('open', { target: { kind: 'x' } }), { ok: false, error: 'INVALID_PARAMS' });
  // Retry: the refreshed snapshot is asked for at once.
  const before = app.calls.length;
  assert.deepEqual(clock.pending(), [HELLO_VISIBLE_MS]);
  assert.deepEqual(await b.request('retry', {}, 30000), { ok: true });
  assert.deepEqual(app.calls[before].args, { op: 'retry', viewId: 'view-1' });
  assert.equal(app.calls[before].options.timeout, 30000);
  await flush();
  assert.equal(app.calls[before + 1].args.op, 'hello');
  assert.deepEqual(await b.request('wake', {}), { ok: false, error: 'UNSUPPORTED' });
  const down = bridgeWith(() => fail('TOOL_FAILED: logic page gone')).b;
  assert.deepEqual(await down.request('open', { target }), { ok: false, error: 'TOOL_FAILED' });
  const slow = bridgeWith(() => Promise.reject(new Error('Request timed out'))).b;
  assert.deepEqual(await slow.request('open', { target }), { ok: false, error: 'TIMEOUT' });
});

test('the bridge: what the requirements\' page asks, with all of it and no more; as long as a box of Cindy\'s may be open; one handed out brings the snapshot', async () => {
  const { b, app } = bridgeWith((a) => (a.op === 'hello' ? ok({ rev: 0, looksRev: 0, snapshot: snap(1) }) : ok({ ok: true })));
  b.start();
  await flush();
  const asked = async (type, payload) => {
    const n = app.calls.length;
    await b.request(type, { ...payload, extra: 'left out' });
    await flush();
    const [{ args, options }, next] = app.calls.slice(n);
    return [args, options.timeout, next && next.args.op];
  };
  const send = { id: 'aaaa1111', name: '订单导出', say: '', to: { kind: 'buddy', companionId: 'b' }, again: false, known: false, issue: '' };
  assert.deepEqual(await asked('req-info', {}), [{ op: 'req-info', viewId: 'view-1' }, 15000, undefined]);
  assert.deepEqual(await asked('req-text', { id: 'aaaa1111', text: 'x' }), [{ op: 'req-text', viewId: 'view-1', id: 'aaaa1111', text: 'x' }, 15000, undefined]);
  assert.deepEqual(await asked('req-send', send), [{ op: 'req-send', viewId: 'view-1', ...send }, ANSWER_TIMEOUT_MS, 'hello']);
  assert.deepEqual(await asked('req-start', { set: 'permission', permission: 'auto' }), [{ op: 'req-start', viewId: 'view-1', set: 'permission', permission: 'auto' }, ANSWER_TIMEOUT_MS, undefined]);
});

test('the bridge says bye when the page goes away, and nothing after', async () => {
  const pending = [];
  const { b, app, clock, seen } = bridgeWith((a) => (a.op === 'hello' ? new Promise((resolve) => pending.push(resolve)) : ok({})));
  b.start();
  await flush();
  b.stop();
  assert.deepEqual(app.calls.at(-1).args, { op: 'bye', viewId: 'view-1' });
  pending.shift()(ok({ rev: 0, looksRev: 0, snapshot: snap(1) }));
  await flush();
  assert.deepEqual(seen.snapshots, [], 'an answer after bye is dropped');
  assert.deepEqual(clock.pending(), []);
  b._hello();
  await flush();
  assert.deepEqual(app.ops(), ['hello', 'bye']);
  // A bye that fails is no matter (the logic page forgets a view after its TTL).
  const gone = bridgeWith(() => Promise.reject(new Error('closed')));
  gone.b.stop();
  await flush();
});

test('view ids are random, 1–80 characters, like the plugin pages', () => {
  const a = new AppBridge(fakeApp(() => ok({})), () => {}, () => {});
  const b = new AppBridge(fakeApp(() => ok({})), () => {}, () => {});
  assert.notEqual(a.viewId, b.viewId);
  for (const id of [a.viewId, b.viewId]) assert.ok(typeof id === 'string' && id.length >= 1 && id.length <= 80, id);
});
