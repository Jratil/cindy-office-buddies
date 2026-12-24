// The summaries in the logic page: the switch in /kv, the conversations they are made from, what is asked of Cindy and what the
// page gets. Which one is next, what is sent and how often: test/summaries/summaries.test.js. All of it is made up.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { LogicPage } from '../../src/logic.js';
import { REQ_FILE } from '../../src/requirements/book.js';
import { historyRecord } from '../../src/host/stats.js';
import { partsText, searchSince } from '../../src/search/search.js';
import { DEFAULT_RULES } from '../../src/summaries/sumsettings.js';
import { cleanAnswer, exceptGroups } from '../../src/search/searchui.js';

const NOW = Date.parse('2026-12-15T12:00:00Z');
const MIN = 60000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const iso = (ms) => new Date(ms).toISOString();
const tool = (obj) => ({ content: [{ type: 'text', text: JSON.stringify(obj) }], ...(obj.ok === false ? { isError: true } : {}) });
const turns = async (n = 20) => {
  for (let i = 0; i < n; i++) await new Promise((r) => setImmediate(r));
};

/** A session as list_sessions gives it: last active three hours ago, six messages. */
function row(id, o = {}) {
  return {
    id,
    title: `会话 ${id}`,
    status: 'active',
    source: 'desktop',
    workspaceKind: o.workingDir ? 'project' : 'dialogue',
    workingDir: `/data/dialogues/2026-12-01/${id}`,
    messageCount: 6,
    createdAt: iso(NOW - 20 * DAY),
    lastActivityAt: iso(NOW - 3 * HOUR),
    companion: null,
    ...o,
  };
}

/**
 * A fake Cindy with an auxiliary model and a folder for the plugin. `kv`: the settings (null: they cannot be read); `file`: what the
 * folder holds (null: no file); `answer(prompt)`; `said`: the messages of each session. What was asked is in `asked` (prompts),
 * `read` (sessions) and `files` (requests).
 */
function setup({ kv = {}, file = null, answer = null, said = {}, rows = [], buddies = [], send = true, missing = { ok: false, errorCode: 'NOT_FOUND', message: 'no such file' } } = {}) {
  const fake = { kv, file, asked: [], read: [], files: [], sent: [] };
  let now = NOW;
  const host = {
    host: {
      call: async (server, name, args) => {
        if (name !== 'get_chat_history') return tool({ ok: true, sessions: [], devices: [], hasMore: false });
        fake.read.push(args);
        const id = args.session_ids[0];
        return tool({ ok: true, messages: (said[id] || [{ role: 'user', content: `请处理 ${id}` }, { role: 'assistant', content: '好了' }]).map((m, i) => ({ id: `${id}-${i}`, sessionId: id, createdAt: iso(NOW - 3 * HOUR), ...m })).reverse(), hasMore: false });
      },
    },
  };
  if (send) {
    host.send = async (m) => {
      fake.sent.push(m);
      if (m.type === 'fs-request') {
        fake.files.push(m.op);
        assert.deepEqual([m.root, m.path], ['data', 'summaries.json'], 'one file, in the plugin\'s own folder');
        if (m.op === 'write') {
          fake.file = m.content;
          return { ok: true };
        }
        if (fake.file === null) return missing;
        const content = fake.file;
        if (m.op === 'delete') fake.file = null;
        return { ok: true, ...(m.op === 'read' ? { content } : {}) };
      }
      fake.asked.push(m);
      return answer ? answer(m.prompt) : { ok: true, text: JSON.stringify({ summary: `总结 ${/请处理 (\S+)/.exec(m.prompt)[1]}`, keywords: ['扫码'] }) };
    };
  }
  const fetch = async (url, o = {}) => {
    assert.equal(url, '/kv');
    if (!fake.kv) return { ok: false, status: 500, json: async () => ({}) };
    if (o.method === 'PUT') fake.kv = JSON.parse(o.body);
    return { ok: true, status: 200, json: async () => structuredClone(fake.kv) };
  };
  const posts = [];
  const p = new LogicPage(host, { postMessage: (m) => posts.push(m) }, { now: () => now, setTimeout: () => 0, clearTimeout: () => {}, fetch, locks: null });
  p.companions = { state: 'ok', items: buddies.map((b) => p.shapeCompanion({ interactions: [], home: { isSelf: true, online: true }, ...b })) };
  for (const r of rows.map(historyRecord)) if (r) p.history.records.set(r.id, r);
  Object.assign(p.history, { fullAt: NOW - 5 * MIN, recentAt: NOW - 5 * MIN, state: 'ok' });
  p.running = true;
  p.last = {};
  return {
    p,
    fake,
    posts,
    pass: (ms) => { now += ms; },
    /** `n` rounds of the office's work, ten seconds apart (the polls themselves aside). */
    async rounds(n = 1) {
      for (let i = 0; i < n; i++) {
        Object.assign(p.last, { tasks: now, sessions: now, remote: now, companions: now });
        p.history.recentAt = now;
        await p.pump();
        await turns();
        now += 10000;
      }
    },
  };
}
const idsRead = (fake) => [...new Set(fake.read.map((a) => a.session_ids[0]))];

test('off unless the owner turns it on: nothing is asked or written, and what an earlier time left stays as it is', async () => {
  const kept = JSON.stringify({ v: 2, items: { a: { stages: [{ id: 'm', at: NOW - 4 * HOUR, to: NOW - 3 * HOUR, s: '旧的' }], through: NOW - 3 * HOUR, at: NOW - 3 * HOUR, n: 6, made: NOW } }, spent: { at: [] } });
  for (const kv of [{}, { summaries: 'off' }, { summaries: 'all' }, { summaries: true }]) {
    for (const file of [null, kept]) {
      const { p, fake, rounds } = setup({ kv, rows: [row('a')], file });
      await p.loadKeep();
      await rounds(3);
      assert.deepEqual([fake.asked, fake.read, fake.file, fake.files], [[], [], file, ['read']], JSON.stringify(kv));
      assert.deepEqual(p.snapshot().summaries, { mode: 'off', state: 'off', done: 0, left: 0, ...(file ? { kept: 1 } : {}) });
      assert.deepEqual([p.searchNames('旧的').summaries, p.recapOf('a')], [[], undefined], 'off: not shown');
    }
  }
  // Not before the setting was read: nothing is known about it.
  const { fake, rounds } = setup({ rows: [row('a')], file: '{}' });
  await rounds(2);
  assert.deepEqual([fake.files, fake.asked], [[], []]);
});

test('on: one conversation after another is read and put to Cindy\'s auxiliary model; kept in one file, shown with it, found by the search', async () => {
  const { p, fake, posts, rounds } = setup({
    kv: { summaries: '7d' },
    rows: [row('a', { title: '登录页', workingDir: '/p/app' }), row('b', { lastActivityAt: iso(NOW - DAY) }), row('old', { lastActivityAt: iso(NOW - 8 * DAY) })],
  });
  await p.loadKeep();
  await turns();
  assert.deepEqual([fake.files, fake.asked], [['read'], []], 'what an earlier time kept is read first');
  await rounds(1);
  assert.equal(fake.asked.length, 1, 'one at a time');
  const { prompt, ...how } = fake.asked[0];
  assert.deepEqual(how, { type: 'cindy-request', kind: 'oneshot_text', maxTokens: 1000, expectJson: false });
  assert.match(prompt, /登录页[^]*请处理 a/);
  assert.deepEqual(fake.read[0], { session_ids: ['a'], roles: ['user', 'assistant'], order: 'desc', limit: 60, include_rewound: false, include_full_history: false, from: new Date(searchSince(7, NOW)).toISOString() }, 'only what the two of them said, on those seven days');
  await rounds(6);
  assert.deepEqual(idsRead(fake), ['a', 'b'], 'the newest first, none older than the seven days, none twice');
  assert.equal(fake.asked.length, 2);
  assert.deepEqual(Object.entries(JSON.parse(fake.file).items).map(([id, x]) => [id, x.stages[0].s]), [['a', '总结 a'], ['b', '总结 b']]);
  assert.deepEqual(p.snapshot().summaries, { mode: '7d', state: 'idle', done: 2, left: 0, kept: 2, days: '1111111' });
  const found = p.searchNames('扫码').summaries;
  assert.deepEqual(found.map((r) => [r.key, partsText(r.title), r.target]), ['a', 'b'].map((id) => [
    'summary:' + id + ':' + id + '-0', id === 'a' ? '登录页' : '会话 b',
    { kind: 'session', sessionId: id, message: { id: id + '-0', at: NOW - 3 * HOUR, role: 'user' } },
  ]));
  // On the desks: the task and the conversation it is of; one on another computer has none.
  p.projects.set('/p/app', { path: '/p/app', name: 'app', state: 'ok', tasks: [{ id: 'a', title: '登录页', status: 'idle', lastActivityAt: NOW - 3 * HOUR }, { id: 'z', title: '别的', status: 'idle', lastActivityAt: NOW }] });
  p.sessions = { state: 'ok', items: [{ id: 'b', sessionId: 'b', deviceId: 'local', title: '会话 b' }, { id: 'dev-2::b', sessionId: 'b', deviceId: 'dev-2', title: '远程' }] };
  const snap = p.snapshot();
  assert.deepEqual(snap.projects.items[0].tasks.map((t) => t.recap && t.recap.text), ['总结 a', undefined]);
  assert.ok(Math.abs(snap.projects.items[0].tasks[0].recap.made - NOW) < MIN);
  assert.deepEqual(snap.sessions.items.map((s) => s.recap && s.recap.text), ['总结 b', undefined]);
  assert.equal(posts.length, 0, 'told through broadcastSoon, which waits for a view');
});

test('which ones: not what a schedule or a routine opened, not what does not open, not one at work now; a renamed, newer state counts', async () => {
  const { p, fake, rounds } = setup({
    kv: { summaries: '30d' },
    buddies: [{ id: 'b1', name: '茶茶' }],
    rows: [
      row('plain'),
      row('sched', { source: 'scheduler' }),
      row('routine', { source: 'bot', companion: { id: 'b1', role: 'routine' } }),
      row('chat', { source: 'bot', companion: { id: 'b1', role: 'canonical' } }),
      row('worker', { orcaRole: 'worker', parentSessionId: 'plain' }),
      row('review', { source: 'review' }),
      row('hidden', { hiddenAt: iso(NOW) }),
      row('busyTask', { workingDir: '/p/app' }),
      row('busyChat'),
      row('waiting', { workingDir: '/p/app' }),
      row('deleted'),
      row('short', { messageCount: 1 }),
      row('moved', { title: '旧名字' }),
      row('now'),
    ],
  });
  p.projects.set('/p/app', { path: '/p/app', name: 'app', state: 'ok', tasks: [{ id: 'busyTask', status: 'running' }, { id: 'waiting', status: 'awaiting' }] });
  p.sessions = { state: 'ok', items: [{ id: 'busyChat', sessionId: 'busyChat', deviceId: 'local', status: 'running' }, { id: 'dev-2::plain', sessionId: 'plain', deviceId: 'dev-2', status: 'running' }] };
  // What the poll saw since the whole list was read: deleted, renamed, gone on a minute ago.
  p.tracker.ingest([row('deleted', { status: 'deleted' }), row('moved', { title: '新名字' }), row('now', { lastActivityAt: iso(NOW - MIN) })], { projectPaths: new Set() }, NOW);
  p.tracker.ingest([{ ...row('dev-2::far'), deviceId: 'dev-2', deviceName: '旧笔记本' }], { projectPaths: new Set() }, NOW);
  assert.ok(p.summarySessions().every((s) => s.born === NOW - 20 * DAY), 'when each was opened: nothing is missing before that');
  const list = Object.fromEntries(p.summarySessions().map((s) => [s.id, [s.n, s.busy]]));
  assert.deepEqual(list, {
    plain: [6, false], sched: [0, false], routine: [0, false], chat: [6, false], busyTask: [6, true], busyChat: [6, true], waiting: [6, true], short: [1, false], moved: [6, false], now: [6, false],
  });
  await p.loadKeep();
  p.tracker.rows.get('deleted').seenAt = p.tracker.rows.get('moved').seenAt = p.tracker.rows.get('now').seenAt = NOW + DAY; // still the latest word while the rounds go by
  await rounds(8);
  assert.deepEqual(idsRead(fake).sort(), ['chat', 'moved', 'plain']);
  assert.ok(fake.asked.some((a) => a.prompt.includes('新名字')) && !fake.asked.some((a) => a.prompt.includes('旧名字')));
});

test('until the whole list was read nothing is made, and a list read in part deletes none', async () => {
  const kept = JSON.stringify({ v: 2, items: { gone: { stages: [{ id: 'm', at: NOW - 3 * HOUR, s: '留着' }], at: NOW - 3 * HOUR, n: 6, made: NOW - 2 * HOUR } }, spent: { at: [] } });
  const { p, fake, rounds } = setup({ kv: { summaries: '7d' }, rows: [row('a')], file: kept });
  p.history.fullAt = 0;
  await p.loadKeep();
  await rounds(0);
  await turns();
  Object.assign(p.history, { state: 'loading' });
  p.history.due = () => false; // not read here
  await rounds(3);
  assert.deepEqual([fake.asked, JSON.parse(fake.file).items.gone.stages[0].s], [[], '留着']);
  p.summaryList = null;
  Object.assign(p.history, { fullAt: NOW, state: 'ok', partial: true });
  await rounds(2);
  assert.equal(fake.asked.length, 1);
  assert.equal(JSON.parse(fake.file).items.gone.stages[0].s, '留着', 'part of the list says nothing of the rest');
  p.history.partial = false;
  await rounds(3);
  assert.deepEqual(Object.keys(JSON.parse(fake.file).items), ['a'], 'the whole list does');
});

test('turned off by a page: they stop and are not shown, but stay; on again only what is missing is written; unreadable settings change nothing', async () => {
  const { p, fake, rounds } = setup({ kv: { summaries: '7d' }, rows: [row('a')] });
  await p.loadKeep();
  await rounds(2);
  assert.equal(p.searchNames('总结').summaries.length, 1);
  const { kv, file } = fake;
  fake.kv = null;
  await p.prefsChanged();
  await turns();
  assert.equal(p.snapshot().summaries.mode, '7d', 'not taken for off');
  fake.kv = { ...kv, summaries: 'off' };
  await p.prefsChanged(); // the page says so after each change of a switch
  await turns();
  assert.deepEqual([p.searchNames('总结').summaries, p.recapOf('a'), p.snapshot().summaries.state], [[], undefined, 'off']);
  p.history.records.set('b', historyRecord(row('b')));
  await rounds(3);
  assert.deepEqual([fake.asked.length, fake.file, p.snapshot().summaries.kept], [1, file, 1], 'no more are made, none is lost');
  fake.kv = { summaries: '30d' };
  await p.prefsChanged();
  assert.equal(p.searchNames('总结').summaries.length, 1, 'there again at once');
  await rounds(4);
  assert.deepEqual([idsRead(fake), fake.asked.length, p.snapshot().summaries.mode], [['a', 'b'], 2, '30d']);
});

test('deleted only when the owner says so: all of them, stopped at the same time, and gone from the file', async () => {
  const { p, fake, rounds, pass } = setup({ kv: { summaries: '7d', summaryRules: { text: '写短一点。' } }, rows: [row('a'), row('b')] });
  await p.loadKeep();
  await rounds(3);
  assert.equal(Object.keys(JSON.parse(fake.file).items).length, 2);
  pass(MIN);
  fake.kv = { summaryRules: { text: '写短一点。', since: NOW + MIN } }; // as the page saves it
  await p.prefsChanged();
  assert.deepEqual([p.searchNames('总结').summaries, 'kept' in p.snapshot().summaries], [[], false], 'at once');
  await rounds(2);
  assert.deepEqual([JSON.parse(fake.file).items, fake.asked.length], [{}, 2], 'and none is made');
  fake.kv = { ...fake.kv, summaries: '7d' };
  await p.prefsChanged();
  await rounds(3);
  assert.equal(fake.asked.length, 4, 'on again: from the start');
});

test('the window changed: what is there stays, and the setting reaches it only when it changed', async () => {
  const { p, fake, rounds } = setup({ kv: { summaries: '7d' }, rows: [row('a'), row('old', { lastActivityAt: iso(NOW - 12 * DAY) })] });
  const modes = [];
  const set = p.summaries.setMode.bind(p.summaries);
  p.summaries.setMode = (m) => (modes.push(m), set(m));
  await p.loadKeep();
  await rounds(2);
  await p.prefsChanged();
  await p.loadKeep();
  assert.deepEqual(modes, ['7d'], 'another switch, another read: nothing new for the summaries');
  fake.kv = { summaries: '30d' };
  await p.prefsChanged();
  await rounds(3);
  assert.deepEqual([modes, idsRead(fake), fake.asked.length], [['7d', '30d'], ['a', 'old'], 2]);
  // A conversation the list has only now is in the next round.
  p.history.records.set('new', historyRecord(row('new')));
  await rounds(2);
  assert.deepEqual(idsRead(fake), ['a', 'old', 'new']);
});

test('the owner\'s rules from /kv: read before the first is written, again when a page says so; without any the office\'s own', async () => {
  const { p, fake, rounds, pass } = setup({ kv: { summaries: '7d', summaryRules: { text: '同一天的合成一段。' } }, rows: [row('a'), row('b')] });
  await p.loadKeep();
  await rounds(3);
  assert.equal(fake.asked.length, 2);
  assert.ok(fake.asked.every((a) => a.prompt.includes('同一天的合成一段。')));
  // Changed, and what there is to be written anew.
  pass(MIN);
  fake.kv = { ...fake.kv, summaryRules: { text: '写短一点。', since: NOW + MIN } };
  await p.prefsChanged();
  assert.deepEqual([p.searchNames('总结').summaries, p.snapshot().summaries.left], [[], 2]);
  await rounds(3);
  assert.deepEqual(fake.asked.slice(2).map((a) => a.prompt.includes('写短一点。')), [true, true]);
  // None of the owner's: the office's own, whatever language the office is in.
  for (const lang of [undefined, 'zh-CN', 'en']) {
    const o = setup({ kv: { summaries: '7d', lang }, rows: [row('a')] });
    await o.p.loadKeep();
    await o.rounds(2);
    assert.ok(o.fake.asked[0].prompt.includes(DEFAULT_RULES), String(lang));
  }
});

test('left out by the owner: a project, a buddy, all standalone conversations or one of them; nothing of those is read or shown, and what there was is there again when wanted', async () => {
  const rows = [
    row('task', { workingDir: '/p/app' }), row('tree', { workingDir: '/p/app/.worktrees/x' }), row('other', { workingDir: '/q/app' }),
    row('chat', { source: 'bot', companion: { id: 'b1', role: 'canonical' } }), row('errand', { workingDir: '/data/bots/b1/workspace' }), row('alone'), row('lonely'),
  ];
  const all = ['alone', 'chat', 'errand', 'lonely', 'other', 'task', 'tree'];
  const keyOf = (p, id) => p.searchNames(`会话 ${id}`).sessions[0];
  for (const [pick, left] of [
    [(p) => [`p:${keyOf(p, 'task').projectKey}`], ['alone', 'chat', 'errand', 'lonely', 'other']],
    [() => ['b:b1'], ['alone', 'lonely', 'other', 'task', 'tree']], // with what was done in the buddy's own folder
    [() => ['s'], ['chat', 'errand', 'other', 'task', 'tree']],
    [() => ['c:lonely', 'c:task'], ['alone', 'chat', 'errand', 'other', 'task', 'tree']], // a task is not left out by itself
  ]) {
    const { p, fake, rounds } = setup({ kv: { summaries: '7d' }, buddies: [{ id: 'b1', name: '茶茶' }], rows });
    await p.loadKeep();
    await rounds(8);
    assert.deepEqual(idsRead(fake).sort(), all);
    const { length } = fake.asked;
    fake.kv = { ...fake.kv, summaryExcept: pick(p) };
    let told = 0;
    p.broadcastSoon = () => told++;
    const { summaryRevision } = p.snapshot();
    await p.prefsChanged();
    assert.equal(told, 1, 'and the pages hear of it');
    assert.notEqual(p.snapshot().summaryRevision, summaryRevision, 'so that an open search reads its list again');
    await p.prefsChanged();
    assert.equal(told, 1);
    const kept = () => p.searchNames('总结').summaries.map((r) => r.target.sessionId).sort();
    const everywhere = (which) => assert.deepEqual([kept(), all.filter((id) => p.recapOf(id)), all.filter((id) => p.missingIn([id])[id])], [which, which, which]);
    everywhere(left); // at once: not in the search, not on a desk, and no word that part of it is missing
    await rounds(3);
    assert.deepEqual([kept(), Object.keys(JSON.parse(fake.file).items).sort(), fake.asked.length], [left, all, length]);
    assert.equal(p.snapshot().summaries.done, left.length);
    // Taken back: nothing is written twice.
    fake.kv = { summaries: '7d' };
    await p.prefsChanged();
    everywhere(all);
    await rounds(3);
    assert.deepEqual([kept(), fake.asked.length], [all, length]);
  }
  // Where they are picked, a buddy has one row for all of it.
  const { p } = setup({ buddies: [{ id: 'b1', name: '茶茶' }], rows: [...rows, row('gone', { workingDir: '/data/bots/b9/workspace' })] });
  const g = exceptGroups(cleanAnswer('names', p.searchNames('', { days: 30 })).sessions);
  assert.deepEqual(g.buddies.map((x) => [x.key, x.name, x.n]), [['b:b1', '茶茶', 2]]);
  assert.deepEqual([g.projects.map((x) => `${x.name} ${x.n}`).sort(), g.chats.map((x) => x.key).sort()], [['app 1', 'app 2'], ['c:alone', 'c:gone', 'c:lonely']], 'in the folder of a buddy who is gone: a conversation like any other');
});

test('the page is told where the model is picked: in Cindy\'s settings, by this computer\'s own link', async () => {
  const { p } = setup({ kv: { summaries: '7d' }, rows: [row('a')] });
  assert.equal('modelLink' in p.snapshot().summaries, false, 'not known yet');
  const list = async (rows) => {
    p.call = async (name) => (name === 'list_sessions' ? { ok: true, sessions: rows, hasMore: false } : { ok: true });
    p.discovery = { ...p.discovery, at: NOW, retryAt: 0 };
    await p.pollSessions();
  };
  for (const sessionUrl of [undefined, 'cindy://session/a', 'https://x/?device=abc', 'cindy://session/a?device=a b', `cindy://session/a?device=${'x'.repeat(129)}`]) await list([{ ...row('a'), sessionUrl }]);
  assert.equal('modelLink' in p.snapshot().summaries, false);
  await list([{ ...row('a'), sessionUrl: 'cindy://session/a?message=m&device=Ab_1-2' }]);
  await list([row('a')]);
  assert.equal(p.snapshot().summaries.modelLink, 'cindy://settings-link/model-groups?device=Ab_1-2&section=auxiliaryModels', 'once known it stays');
  // Also where this Cindy cannot write any.
  const none = setup({ send: false });
  none.p.modelLink = 'x';
  assert.deepEqual(none.p.snapshot().summaries, { mode: 'off', state: 'unsupported', done: 0, left: 0, modelLink: 'x' });
});

test('no model set, or refused: the page is told, and the owner\'s Retry tries again', async () => {
  for (const [errorCode, state] of [['NO_CANDIDATE', 'no-model'], ['PERMISSION_DENIED', 'unsupported']]) {
    let says = { ok: false, errorCode };
    const { p, fake, rounds } = setup({ kv: { summaries: '7d' }, rows: [row('a')], answer: () => says });
    await p.loadKeep();
    await rounds(4);
    assert.deepEqual([fake.asked.length, p.snapshot().summaries.state], [1, state]);
    says = { ok: true, text: '{"summary":"好了","keywords":[]}' };
    p.refreshAll = async () => {};
    await p.retryRefused();
    await rounds(2);
    assert.deepEqual([fake.asked.length, p.snapshot().summaries.state, p.recapOf('a').text], [2, 'idle', '好了'], errorCode);
  }
  // Off: Retry has nothing to do with it.
  const { p, fake } = setup({ kv: {} });
  await p.loadKeep();
  p.refreshAll = async () => {};
  await p.retryRefused();
  await turns();
  assert.deepEqual(fake.files, ['read']);
});

test('the file: one that is not there is an empty store, whatever way Cindy says so; any other trouble is no empty store', async () => {
  for (const missing of [{ ok: false, errorCode: 'NOT_FOUND' }, { ok: false, message: '文件不存在' }]) {
    const { p, fake, rounds } = setup({ kv: { summaries: '7d' }, rows: [row('a')], missing });
    await p.loadKeep();
    await rounds(2);
    assert.equal(fake.asked.length, 1, JSON.stringify(missing));
  }
  for (const missing of [{ ok: false, errorCode: 'PERMISSION_DENIED', message: 'no' }, { ok: false, message: 'disk' }, undefined]) {
    const { p, fake, rounds } = setup({ kv: { summaries: '7d' }, rows: [row('a')], missing });
    if (missing === undefined) p.host.send = async (m) => (m.type === 'fs-request' ? undefined : assert.fail('asked'));
    await p.loadKeep();
    await rounds(3);
    assert.deepEqual([fake.asked, fake.file], [[], null], 'nothing is made that could not be kept, or was made already');
  }
  // A file that is no JSON (cut short, say) is an empty one.
  const { p, fake, rounds } = setup({ kv: { summaries: '7d' }, rows: [row('a')], file: '{"v":2,"items":{"a":{"s":"半' });
  await p.loadKeep();
  await rounds(2);
  assert.equal(JSON.parse(fake.file).items.a.stages[0].s, '总结 a');
});

test('a Cindy without a way to ask its model: the page is told it cannot, nothing is tried', async () => {
  const { p, rounds } = setup({ kv: { summaries: '7d', keepStandalone: '24h' }, rows: [row('a')], send: false });
  assert.equal(await p.loadKeep(), true);
  assert.equal(p.tracker.standaloneKeepMs, DAY, 'the other settings are read all the same');
  await rounds(2);
  await p.prefsChanged();
  p.refreshAll = async () => {};
  await p.retryRefused();
  assert.deepEqual(p.snapshot().summaries, { mode: 'off', state: 'unsupported', done: 0, left: 0 });
  assert.equal(p.recapOf('a'), undefined);
  assert.deepEqual(p.searchNames('总结').summaries, []);
});

test('closing the office stops them: an answer still to come is kept, no other is asked for', async () => {
  let give = null;
  const { p, fake, rounds } = setup({ kv: { summaries: '7d' }, rows: [row('a'), row('b', { lastActivityAt: iso(NOW - 5 * HOUR) })], answer: () => new Promise((r) => { give = r; }) });
  await p.loadKeep();
  await turns();
  await rounds(1);
  assert.equal(fake.asked.length, 1);
  p.maybeStop(); // the last view left
  assert.equal(p.running, false);
  await rounds(3);
  give({ ok: true, text: '{"summary":"答完了","keywords":[]}' });
  await turns();
  await rounds(3);
  assert.equal(fake.asked.length, 1);
  assert.equal(p.recapOf('a').text, '答完了');
  assert.equal(JSON.parse(fake.file).items.a.stages[0].s, '答完了');
});

test('the two permissions they need are used for little else: their file in the plugin\'s own folder, beside the one of the requirements, and one question to the auxiliary model', () => {
  const uses = { 'fs-request': [], oneshot_text: [] };
  const dir = new URL('../../src/', import.meta.url);
  for (const f of fs.readdirSync(dir, { recursive: true }).map((x) => x.replaceAll('\\', '/')).filter((x) => x.endsWith('.js'))) {
    for (const line of fs.readFileSync(new URL(f, dir), 'utf8').split('\n')) {
      const code = line.replace(/^\s*(?:\/\/|\*|\/\*).*$/, '');
      for (const k of Object.keys(uses)) if (code.includes(k)) uses[k].push(`${f}: ${code.trim()}`);
    }
  }
  assert.deepEqual(uses['fs-request'], ["logic.js: const r = await this.host.send({ type: 'fs-request', root: 'data', path, ...req });"]);
  assert.equal(uses.oneshot_text.length, 1);
  // Which files, and what `req` may be: reading and writing one, never another path or root.
  const logic = fs.readFileSync(new URL('logic.js', dir), 'utf8');
  assert.match(logic, /const SUMMARY_FILE = 'summaries\.json';/);
  assert.equal(REQ_FILE, 'requirements.json');
  assert.deepEqual(logic.match(/\bdataFile\(\w*\)/g), ['dataFile(REQ_FILE)', 'dataFile(path)', 'dataFile(SUMMARY_FILE)'], 'the middle one is what makes them');
  assert.deepEqual(logic.match(/\bfile\(\{[^}]*\}\)/g), ["file({ op: 'read' })", "file({ op: 'write', content: JSON.stringify(data) })"]);
});

test('nothing of them goes to /kv or to a log', async () => {
  const logged = [];
  const real = {};
  for (const k of ['log', 'info', 'warn', 'error', 'debug']) {
    real[k] = console[k];
    console[k] = (...a) => logged.push(a);
  }
  try {
    const { p, fake, rounds } = setup({ kv: { summaries: '7d' }, rows: [row('a'), row('b')] });
    await p.loadKeep();
    await rounds(4);
    assert.equal(fake.asked.length, 2);
    assert.deepEqual(fake.kv, { summaries: '7d' });
    assert.deepEqual([...new Set(fake.sent.map((m) => m.type))].sort(), ['cindy-request', 'fs-request']);
  } finally {
    Object.assign(console, real);
  }
  assert.deepEqual(logged, []);
});
