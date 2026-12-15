// Searching, the logic page's side: names from what the office has in memory, what was said through Cindy's own
// history search on this computer and the others that are on, a page at a time; the link to a message found;
// opening a row; and the way both kinds of page ask (the channel, office_view). The words and rows themselves:
// test/search.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LogicPage, HOST_TOOLS } from '../src/logic.js';
import { hashStr } from '../src/util.js';
import { historyRecord } from '../src/stats.js';
import { VIEW_TOOL, viewToolArgs, runViewTool, searchArgs } from '../src/viewtool.js';
import { AppBridge, SEARCH_TIMEOUT_MS } from '../src/apphost.js';
import { partsText, GROUP_MAX } from '../src/search.js';

const NOW = Date.parse('2026-12-15T12:00:00Z');
const MIN = 60000;
const DAY = 24 * 3600 * 1000;
const iso = (ms) => new Date(ms).toISOString();
const tool = (obj) => ({ content: [{ type: 'text', text: JSON.stringify(obj) }], ...(obj.ok === false ? { isError: true } : {}) });
const settle = () => new Promise((r) => setImmediate(r));
const turns = async (n = 10) => {
  for (let i = 0; i < n; i++) await settle();
};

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
    clearTimeout: (id) => timers.delete(id),
    async advance(ms) {
      await turns();
      const end = now + ms;
      for (;;) {
        let due = null;
        for (const [id, t] of timers) if (t.at <= end && (!due || t.at < due.at)) due = { id, ...t };
        if (!due) break;
        timers.delete(due.id);
        now = due.at;
        due.fn();
        await turns();
      }
      now = end;
      await turns();
    },
  };
}

/** A session as list_sessions gives it. */
function row(id, o = {}) {
  return {
    id,
    title: id,
    status: 'active',
    source: 'desktop',
    workspaceKind: o.workingDir ? 'project' : 'dialogue',
    workingDir: `/data/dialogues/2026-12-01/${id}`,
    messageCount: 3,
    createdAt: iso(NOW - 10 * DAY),
    lastActivityAt: iso(NOW - DAY),
    companion: null,
    ...o,
  };
}

/**
 * A fake Cindy. `computers`: { local: { hits }, <device id>: { name, hits, off?, perPage? } }, hits in the order
 * Cindy ranks them: { id, sid, text | content, at, role, score?, meta (its session in the answer) }. Its history
 * search pages by an offset in an opaque cursor, as the real one does, and another computer's answer is a group
 * with its ids before the session ids. With `pool` it gives no more than so many of the messages with any of the
 * words, and says how many. `opens`: the sessions observe.sessionStatus names, as ids with their computer's before
 * them for another one (all when absent).
 */
function cindy({ computers = { local: { hits: [] } }, opens = null, messages = [], sessions = [], answer = null } = {}) {
  const calls = [];
  const search = (args) => {
    const c = computers[args.device];
    const far = args.device !== 'local';
    const id = (sid) => (far ? `${args.device}::${sid}` : sid);
    if (far && (!c || c.off)) return { ok: true, groups: [{ deviceId: args.device, deviceName: c && c.name, local: false, available: false, ok: false, errorCode: 'REMOTE_DEVICE_OFFLINE' }], partial: true, hasMore: false };
    const from = args.cursor ? JSON.parse(Buffer.from(args.cursor, 'base64url').toString()).o : 0;
    const to = from + Math.min(args.limit, c.perPage || args.limit);
    const asked = (h) => (!args.session_ids || args.session_ids.includes(h.sid)) && (!args.from || h.at >= Date.parse(args.from)) && (!args.to || h.at < Date.parse(args.to)) && (!c.pool || args.query.split(' ').some((w) => h.text.includes(w)));
    const list = c.hits.filter(asked).slice(0, c.pool);
    const page = list.slice(from, to);
    const more = to < list.length;
    const part = {
      ok: true,
      hits: page.map((h) => ({
        messageId: h.id,
        sessionId: id(h.sid),
        role: h.role || 'user',
        createdAt: iso(h.at),
        score: h.score === undefined ? 1 / (61 + c.hits.indexOf(h)) : h.score,
        snippet: '{"text":"<mark>not this</mark>',
        context: h.context || [{ id: h.id, sessionId: id(h.sid), role: h.role || 'user', content: h.content === undefined ? h.text : h.content, createdAt: iso(h.at), isHit: true }],
      })),
      sessions: Object.fromEntries(page.map((h) => [id(h.sid), { title: `会话 ${h.sid}`, workingDir: '/Users/demo/Code/app', agentKind: 'cc', source: 'desktop', companion: null, sessionUrl: 'cindy://session/x', ...h.meta }])),
      nextCursor: more ? Buffer.from(JSON.stringify({ o: to })).toString('base64url') : null,
      hasMore: more,
      ...(c.pool ? { ...(far ? {} : { pool_size: list.length }), pool_capped: Boolean(c.capped) } : {}), // (another computer does not say how many)
    };
    return far ? { ok: true, groups: [{ ...part, deviceId: args.device, deviceName: c.name, local: false, available: true }], partial: false, hasMore: more } : part;
  };
  const host = {
    companions: { open: async (a) => { calls.push(['companions.open', a]); return { opened: true }; } },
    observe: {
      openSession: async (a) => { calls.push(['openSession', a]); return { opened: true }; },
      sessionStatus: async (a) => {
        calls.push(['sessionStatus', a]);
        return { sessions: a.sessionIds.filter((id) => !opens || opens.includes(a.deviceId ? `${a.deviceId}::${id}` : id)).map((id) => ({ id, status: 'idle' })) };
      },
    },
    host: {
      call: async (server, name, args) => {
        calls.push([name, args]);
        assert.equal(server, 'cindy_helper');
        const own = answer && (await answer(name, args));
        if (own) return own;
        if (name === 'search_chat_history') return tool(search(args));
        if (name === 'list_history_devices') return tool({ ok: true, devices: [{ deviceId: 'local', local: true, available: true }, ...Object.entries(computers).filter(([id]) => id !== 'local').map(([id, c]) => ({ deviceId: id, deviceName: c.name, local: false, available: !c.off }))] });
        if (name === 'get_chat_history') return tool({ ok: true, messages: messages.filter((m) => m.sessionId === args.session_ids[0] && args.roles.includes(m.role) && Date.parse(m.createdAt) >= Date.parse(args.from) && Date.parse(m.createdAt) < Date.parse(args.to)), hasMore: false });
        if (name === 'list_sessions') return tool({ ok: true, sessions, hasMore: false });
        return tool({ ok: false, errorCode: 'NOT_FOUND' });
      },
    },
  };
  return { host, calls, computers, searches: () => calls.filter(([n]) => n === 'search_chat_history').map(([, a]) => a) };
}

/** A logic page over it, its devices known as after the first minute (unless `fresh`). */
function office(fake, { clock = fakeClock(), buddies = [], fresh = false, read = [], fetch = null } = {}) {
  const posts = [];
  const p = new LogicPage(fake.host, { postMessage: (m) => posts.push(m) }, { now: clock.now, setTimeout: clock.setTimeout, clearTimeout: clock.clearTimeout, fetch, locks: null });
  p.companions = { state: 'ok', items: buddies.map((b) => p.shapeCompanion({ interactions: [], home: { isSelf: true, online: true }, ...b })) };
  if (!fresh) {
    for (const [id, c] of Object.entries(fake.computers)) if (id !== 'local') p.devices.set(id, { id, name: c.name, available: !c.off, online: true, fails: 0, nextAt: 0 });
    p.devicesAt = clock.now();
  }
  // The whole session list as the office read it (null: not read yet).
  if (read) {
    for (const r of read.map(historyRecord)) if (r) p.history.records.set(r.id, r);
    Object.assign(p.history, { fullAt: NOW - 5 * MIN, recentAt: NOW - 5 * MIN, state: 'ok' });
  }
  return { p, posts, clock };
}

const texts = (r) => r.messages.map((m) => partsText(m.text));
const keys = (rows) => rows.map((r) => r.key);
/** n hits of a session of their own computer, best first, a minute apart. */
const some = (n, name, o = {}) => Array.from({ length: n }, (_, i) => ({ id: `${name}${i}`, sid: `s-${name}`, text: `下午茶 ${name}${i}`, at: NOW - (i + 1) * MIN, ...o }));

// ── By name ──────────────────────────────────────────────────────────────────────────────────

test('names come from memory, with no host call: buddies, this computer\'s sessions, other computers\' recent ones; where each is, when last, and what opens it', async () => {
  const fake = cindy({ computers: { 'dev-2': { name: '旧笔记本', hits: [] } } });
  const { p } = office(fake, {
    buddies: [{ id: 'b1', name: '茶茶', description: '写周报' }, { id: 'b2', name: '小满', description: '订下午茶', home: { isSelf: false, online: true, deviceName: '旧笔记本' } }],
    read: [
      row('t1', { title: '下午茶动画', workingDir: '/Users/demo/Code/office/.cindy-worktrees/calm-fox', lastActivityAt: iso(NOW - 2 * DAY) }),
      row('d1', { title: '下午茶吃什么' }),
      row('c1', { title: '下午茶群', source: 'bot', companion: { id: 'b1', role: 'group' }, lastActivityAt: iso(NOW - 3 * DAY) }),
      row('w1', { title: '下午茶菜单', workingDir: '/data/bots/b2/workspace', lastActivityAt: iso(NOW - 4 * DAY) }),
      row('x', { title: '别的' }),
    ],
  });
  p.tracker.ingest([{ ...row('dev-2::r1', { title: '下午茶远程', workingDir: '/home/demo/site', lastActivityAt: iso(NOW - 5 * DAY) }), deviceId: 'dev-2', deviceName: '旧笔记本' }], { projectPaths: new Set() }, NOW);
  const r = p.searchNames('下午茶');
  assert.deepEqual(fake.calls, [], 'nothing asked of Cindy');
  assert.deepEqual([r.ok, r.q, r.titles], [true, '下午茶', 'ok']);
  assert.deepEqual(r.buddies, [{ kind: 'buddy', key: 'buddy:b2', title: [{ t: '小满' }], text: [{ t: '订' }, { t: '下午茶', hit: true }], place: { device: '旧笔记本' }, target: { kind: 'companion', companionId: 'b2' } }]);
  assert.deepEqual(r.sessions.map((s) => [s.key, s.at, s.place, s.target]), [
    ['session:d1', NOW - DAY, undefined, { kind: 'session', sessionId: 'd1' }],
    ['session:t1', NOW - 2 * DAY, { project: 'office' }, { kind: 'session', sessionId: 't1' }],
    ['session:c1', NOW - 3 * DAY, { buddy: '茶茶' }, { kind: 'session', sessionId: 'c1', fallbackCompanionId: 'b1' }],
    ['session:w1', NOW - 4 * DAY, { buddy: '小满' }, { kind: 'session', sessionId: 'w1', fallbackCompanionId: 'b2' }], // in the buddy's own folder
    ['session:dev-2::r1', NOW - 5 * DAY, { project: 'site', device: '旧笔记本' }, { kind: 'session', sessionId: 'r1', deviceId: 'dev-2' }],
  ]);
  assert.deepEqual(r.summaries, []);
  assert.deepEqual(p.searchNames('  '), { ok: false, error: 'INVALID_ARGS' });
  p.devices.delete('dev-2'); // not the owner's any more: nothing there opens
  assert.ok(!keys(p.searchNames('下午茶').sessions).includes('session:dev-2::r1'));
});

test('worktrees share a search group with their project but unrelated folders of the same name stay separate', () => {
  const { p } = office(cindy(), { read: [
    row('a', { title: 'tea', workingDir: '/demo/a/site' }),
    row('b', { title: 'tea', workingDir: '/demo/a/site/.cindy-worktrees/blue' }),
    row('c', { title: 'tea', workingDir: '/demo/c/site' }),
  ] });
  const [a, b, c] = p.searchNames('tea').sessions;
  assert.ok(a.projectKey);
  assert.equal(a.projectKey, b.projectKey);
  assert.notEqual(a.projectKey, c.projectKey);
  assert.ok(!JSON.stringify([a, b, c]).includes('/demo/'));
});

test('not offered by name: hidden, deleted, team workers, reviews, and the conversations of a buddy who is gone; an archived one is, and says so', () => {
  const { p } = office(cindy(), {
    buddies: [{ id: 'b1', name: '茶茶' }],
    read: [
      row('ok', { title: '茶 好的' }),
      row('hid', { title: '茶 藏', hiddenAt: iso(NOW) }),
      row('del', { title: '茶 删', status: 'deleted' }),
      row('wrk', { title: '茶 工', orcaRole: 'worker', parentSessionId: 'ok' }),
      row('far', { title: '茶 外援', orcaRemoteLead: { leadDeviceId: 'dev-2' } }),
      row('rev', { title: '茶 审', source: 'review' }),
      row('lead', { title: '茶 领队', orcaRole: 'lead' }),
      row('gone', { title: '茶 旧伙伴', source: 'bot', companion: { id: 'b9', role: 'canonical' } }),
      row('orphan', { title: '茶 没主', source: 'bot' }),
      row('arch', { title: '茶 归档' }),
      row('late', { title: '茶 刚删' }),
    ],
  });
  // The latest session list knows better than the last read of the whole one.
  p.tracker.ingest([row('arch', { title: '茶 归档', status: 'archived' }), row('late', { title: '茶 刚删', status: 'deleted' }), row('new', { title: '茶 新开的' })], { projectPaths: new Set() }, NOW);
  const r = p.searchNames('茶');
  assert.deepEqual(keys(r.sessions).sort(), ['session:arch', 'session:lead', 'session:new', 'session:ok']);
  assert.deepEqual(r.sessions.find((s) => s.key === 'session:arch').target, { kind: 'session', sessionId: 'arch', archived: true });
  // …and when the whole list was read after it, that one does (the change poll keeps a row a little while).
  p.history.records.delete('new');
  p.history.recentAt = NOW + 1;
  assert.deepEqual(keys(p.searchNames('茶').sessions).sort(), ['session:arch', 'session:late', 'session:lead', 'session:ok']);
  // The buddies not read yet: nobody is taken for gone.
  p.companions = { state: 'loading', items: [] };
  assert.ok(keys(p.searchNames('茶').sessions).includes('session:gone'));
});

test('a conversation a buddy started is found in that buddy\'s place and falls back to the buddy; a task they sent stays its project\'s', () => {
  const { p } = office(cindy(), { buddies: [{ id: 'b1', name: '茶茶' }], read: [row('d1', { title: '茶 一' }), row('t1', { title: '茶 二', workingDir: '/p/app' })] });
  p.tracker.setOrigin('d1', 'b1', NOW);
  p.tracker.setOrigin('t1', 'b1', NOW);
  const [a, b] = p.searchNames('茶').sessions.sort((x, y) => (x.key < y.key ? -1 : 1));
  assert.deepEqual([a.place, a.target], [{ buddy: '茶茶' }, { kind: 'session', sessionId: 'd1', fallbackCompanionId: 'b1' }]);
  assert.deepEqual([b.place, b.target], [{ project: 'app' }, { kind: 'session', sessionId: 't1' }]);
});

test('before the whole session list was read: titles is loading, and what was read so far is searched already', async () => {
  const pages = [[row('a', { title: '茶 一' })], [row('b', { title: '茶 二' })]];
  const clock = fakeClock();
  const fake = cindy({ answer: (name, a) => name === 'list_sessions' && tool({ ok: true, sessions: pages[a.cursor ? 1 : 0], hasMore: !a.cursor, nextCursor: a.cursor ? null : 'c2' }) });
  const { p } = office(fake, { clock, read: null });
  assert.deepEqual([p.searchNames('茶').titles, p.searchNames('茶').sessions], ['loading', []]);
  p.running = true;
  const reading = p.refreshHistory();
  await turns();
  const half = p.searchNames('茶');
  assert.deepEqual([half.titles, keys(half.sessions)], ['loading', ['session:a']], 'the first page is in');
  await clock.advance(1000);
  await reading;
  const done = p.searchNames('茶');
  assert.deepEqual([done.titles, keys(done.sessions)], ['ok', ['session:a', 'session:b']]);
  // Refused, or a Cindy without it: waiting brings nothing, so the page is not told to ask again.
  for (const state of ['denied', 'unsupported']) {
    const { p: q } = office(cindy(), { read: null });
    q.history.state = state;
    assert.equal(q.searchNames('茶').titles, 'ok', state);
  }
  assert.equal(office({ host: {}, computers: {} }, { read: null }).p.searchNames('茶').titles, 'ok', 'no host calls at all');
});

test('summaries: asked of this.summaries when there is one, shown as their conversation is now, gone with it', () => {
  const { p } = office(cindy(), { read: [row('s1', { title: '登录改版（新名字）', workingDir: '/p/app' }), row('s4', { title: '队员', orcaRole: 'worker' })] });
  assert.deepEqual(p.searchNames('扫码').summaries, [], 'none kept, or switched off');
  const items = [
    { id: 's1', title: '旧名字', at: 1, summary: '改成扫码登录', keywords: ['OAuth'] },
    { id: 's2', title: '删掉的', at: 2, summary: '也说了扫码', keywords: [] },
    { id: 's4', title: '队员', at: 3, summary: '扫码', keywords: [] },
    null,
  ];
  p.summaries = { items: () => items };
  const [only, ...more] = p.searchNames('扫码').summaries;
  assert.deepEqual(more, []);
  assert.deepEqual([only.key, partsText(only.title), only.at, only.place], ['summary:s1', '登录改版（新名字）', NOW - DAY, { project: 'app' }]);
  // The list not read yet: nobody can tell that one is gone.
  p.history.fullAt = 0;
  assert.deepEqual(keys(p.searchNames('扫码').summaries).sort(), ['summary:s1', 'summary:s2']);
});

// ── In what was said ──────────────────────────────────────────────────────────────────────────

test('what Cindy is asked: its history search, read only, the words tidied, the two who talk, no context but the hit', async () => {
  assert.ok(HOST_TOOLS.includes('search_chat_history'));
  const fake = cindy({ computers: { local: { hits: some(1, 'a') } } });
  const { p } = office(fake, { read: [row('s-a')] });
  const r = await p.searchMessages('  下午茶  桌子 ');
  assert.deepEqual(fake.calls, [['search_chat_history', { device: 'local', query: '下午茶 桌子', roles: ['user', 'assistant'], context_radius: 0, limit: 20 }]], 'one call, and nothing else: the office knows the conversation');
  assert.deepEqual([r.ok, r.q, r.next, r.offline, r.history], [true, '  下午茶  桌子 ', null, [], 'ok']);
});

test('a message found: its own words whatever the shape, never the snippet; one with no words left out; its conversation\'s title and place', async () => {
  const shapes = [
    ['str', '好的，下午茶', '好的，下午茶'],
    ['obj', { text: '下午茶放桌上', images: [{}] }, '下午茶放桌上'],
    ['blocks', [{ type: 'text', text: '一杯' }, { type: 'image', url: 'x' }, { type: 'text', text: '下午茶' }], '一杯 下午茶'],
    ['nested', { content: [{ type: 'text', text: '下午茶在里面' }] }, '下午茶在里面'],
    ['tool', [{ type: 'tool_use', name: 'Bash', input: { command: '下午茶' } }], null],
    ['empty', '   ', null],
    ['pic', { images: [{}] }, null],
  ];
  const hits = shapes.map(([id, content], i) => ({ id, content, at: NOW - i * MIN, role: i ? 'assistant' : 'user' }));
  hits.push({ id: 'noctx', text: '下午茶', at: NOW, context: [] }, { id: 'near', text: '', at: NOW, context: [{ id: 'other', content: '下午茶', isHit: false }] });
  for (const h of hits) Object.assign(h, { sid: 't1', meta: { title: '搭暖房\n（新）' } });
  const { p } = office(cindy({ computers: { local: { hits } } }), { read: [row('t1', { title: '搭暖房', workingDir: '/Users/demo/Code/office/.worktrees/x' })] });
  const r = await p.searchMessages('下午茶');
  assert.deepEqual(r.messages.map((m) => [m.key, partsText(m.text)]), shapes.filter((s) => s[2]).map(([id, , t]) => [`message:t1:${id}`, t]));
  assert.deepEqual(r.messages[0], {
    kind: 'message', key: 'message:t1:str', title: [{ t: '搭暖房 （新）' }], text: [{ t: '好的，' }, { t: '下午茶', hit: true }], at: NOW, role: 'user',
    projectKey: hashStr('/Users/demo/Code/office').toString(36), sessionAt: NOW - DAY,
    place: { project: 'office' }, target: { kind: 'session', sessionId: 't1', message: { id: 'str', at: NOW, role: 'user' } },
  });
  assert.equal(r.messages[1].role, 'assistant');
});

test('what of the conversations found is in no summary comes along: with the messages, and with the names for those the page shows', async () => {
  const hits = ['t1', 't2', 't1'].map((sid, i) => ({ id: `h${i}`, sid, text: `下午茶 ${i}`, at: NOW - (i + 1) * DAY }));
  const fake = cindy({ computers: { local: { hits }, far: { name: '旧笔记本', hits: [{ id: 'x', sid: 't3', text: '下午茶 x', at: NOW }] } } });
  const { p } = office(fake, { read: [row('t1'), row('t2'), row('t3')] });
  const asked = [];
  p.summaries = { items: () => [], missing: (id) => (asked.push(id), id === 't2' ? [] : [[0, 5], [7, 9]]) };
  assert.deepEqual((await p.searchMessages('下午茶')).missing, { t1: [[0, 5], [7, 9]] });
  assert.deepEqual(asked, ['t1', 't2'], 'each once; the other computer\'s summaries are its own');
  assert.equal('missing' in p.searchNames('下午茶'), false, 'not unless asked');
  assert.deepEqual(p.searchNames('下午茶', { chats: ['t3', 't2'] }).missing, { t3: [[0, 5], [7, 9]] });
  delete p.summaries.missing;
  assert.deepEqual((await p.searchMessages('下午茶')).missing, {});
});

test('a conversation the office does not know: its title and place from the answer (a project\'s folder, no name of a folder of its own, the buddy)', async () => {
  const at = NOW - MIN;
  const hits = [
    { id: 'm1', sid: 'p1', text: '茶', at, meta: { title: '任务', workingDir: '/Users/demo/Code/app/.cindy-worktrees/calm-fox' } },
    { id: 'm2', sid: 'd1', text: '茶', at, meta: { title: '对话', workingDir: '/data/dialogues/2026-12-01/d1' } },
    { id: 'm3', sid: 'd2', text: '茶', at, meta: { title: '分出来的', workingDir: '/data/dialogues/2026-12-01/d1' } },
    { id: 'm4', sid: 'c1', text: '茶', at, meta: { title: '主对话', source: 'bot', workingDir: '/data/bots/b1/workspace', companion: { id: 'b1', role: 'canonical' } } },
    { id: 'm5', sid: 'c2', text: '茶', at, meta: { title: '旧伙伴', source: 'bot', companion: { id: 'b9', role: 'canonical' } } },
    { id: 'm6', sid: 'r1', text: '茶', at, meta: { title: '审查', source: 'review' } },
    { id: 'm7', sid: 'd3', text: '茶', at, meta: null },
  ];
  const fake = cindy({ computers: { local: { hits } } });
  const { p } = office(fake, { buddies: [{ id: 'b1', name: '茶茶' }], read: null });
  const r = await p.searchMessages('茶');
  assert.deepEqual(r.messages.map((m) => [m.key, partsText(m.title), m.place, m.target.fallbackCompanionId]), [
    ['message:p1:m1', '任务', { project: 'app' }, undefined],
    ['message:d1:m2', '对话', undefined, undefined],
    ['message:d2:m3', '分出来的', undefined, undefined],
    ['message:c1:m4', '主对话', { buddy: '茶茶' }, 'b1'],
    ['message:d3:m7', '', undefined, undefined],
  ].map((x) => (x[0] === 'message:d3:m7' ? ['message:d3:m7', '会话 d3', { project: 'app' }, undefined] : x)));
  // Only what the answer cannot tell is asked of Cindy: which of the ordinary ones open.
  assert.deepEqual(fake.calls.filter(([n]) => n === 'sessionStatus'), [['sessionStatus', { sessionIds: ['p1', 'd1', 'd2', 'd3'] }]]);
});

// ── A word in more messages than Cindy hands over ────────────────────────────────────────────
// Cindy gives the best 50 matches, by how often the word is in them. What is asked in one conversation:
// test/chatsearch.test.js.

/** 60 conversations, an hour apart (c00 the latest); those in `with` have the word in `each` messages. The older ones match better. */
function crowd({ each = 20, has = (i) => i % 2 === 0, pool = 50, perPage = 14 } = {}) {
  const name = (i) => `c${String(i).padStart(2, '0')}`;
  const all = Array.from({ length: 60 }, (_, i) => i);
  const hits = all.filter(has).reverse().flatMap((i) => Array.from({ length: each }, (_, k) => ({ id: `${name(i)}-${k}`, sid: name(i), text: `图 ${i} ${k}`, at: NOW - i * 60 * MIN - k * MIN })));
  const read = all.map((i) => row(name(i), { title: `会话 ${i}`, lastActivityAt: iso(NOW - i * 60 * MIN) }));
  return { fake: cindy({ computers: { local: { hits, pool, perPage } } }), read, names: all.filter(has).map(name) };
}
const chatsOf = (r) => [...new Set(r.messages.map((m) => m.target.sessionId))];

test('every conversation with the word is found, whatever Cindy likes best: the latest first, a page at a time, each once', async () => {
  for (const each of [3, 20]) { // a few messages in each, or so many that one conversation fills an answer by itself
    const { fake, read, names } = crowd({ each });
    const { p } = office(fake, { read });
    const first = await p.searchMessages('图');
    assert.ok(first.ok && first.next);
    const found = chatsOf(first);
    assert.ok(found.length >= 17, `${found.length} at first`);
    assert.ok(names.slice(0, 16).every((id) => found.includes(id)), `the latest ones are among the first: ${found}`);
    const calls = fake.searches();
    assert.ok(calls.length <= (each === 3 ? 10 : 24), `${calls.length} calls`);
    assert.deepEqual([calls[0].session_ids, calls[1].session_ids.length], [undefined, 8], 'all of them once, then the conversations, a few at a time');
    assert.ok(calls.every((a) => !a.session_ids || (a.session_ids.length <= 50 && !a.cursor)));
    let next = first.next;
    for (let i = 0; next; i++) {
      assert.ok(i < 9 && next.length <= 4000);
      const r = await p.searchMessages('图', next);
      found.push(...chatsOf(r));
      next = r.next;
    }
    assert.deepEqual([...new Set(found)].sort(), names);
    assert.ok(fake.calls.every(([n]) => n === 'search_chat_history'), 'known to the office: nobody is asked whether they open');
  }
});

test('so many matches: only of the days looked at; with several words only those said together; not before the whole list was read', async () => {
  const days = crowd();
  const a = await office(days.fake, { read: days.read }).p.searchMessages('图', null, '', 1);
  assert.deepEqual([chatsOf(a).sort(), a.next], [days.names.filter((id) => Number(id.slice(1)) <= 20), null], 'today, from midnight on');
  assert.deepEqual(days.fake.searches().at(-1).session_ids.length, 36, 'the ones not active since together');
  // What an agent wrote by itself in an old one is no activity to Cindy, and found all the same.
  const late = crowd();
  late.fake.computers.local.hits.push({ id: 'late', sid: 'c55', text: '图画好了', at: NOW - 5 * MIN });
  assert.ok(chatsOf(await office(late.fake, { read: late.read }).p.searchMessages('图', null, '', 1)).includes('c55'));
  const words = crowd({ each: 3 });
  words.fake.computers.local.hits.push({ id: 'both', sid: 'c01', text: '图和别的', at: NOW - 70 * MIN });
  const both = await office(words.fake, { read: words.read }).p.searchMessages('图 别的');
  let next = both.next;
  const found = chatsOf(both);
  const { p } = office(words.fake, { read: words.read });
  while (next) {
    const r = await p.searchMessages('图 别的', next);
    found.push(...chatsOf(r));
    next = r.next;
  }
  assert.ok(found.includes('c01'));
  assert.ok(found.length < 10, `beside the best Cindy has, no conversation with one of the words only: ${found}`);
  // The list is not there yet: what Cindy likes best, page after page.
  const early = crowd();
  const o = office(early.fake, { read: early.read });
  o.p.history.fullAt = 0;
  const r = await o.p.searchMessages('图');
  assert.ok(r.ok && r.messages.length >= 10 && early.fake.searches().every((x) => !x.session_ids));
});

test('several words, and so many messages with one of them that those with all are held back: each conversation is asked by itself', async () => {
  const { read } = crowd();
  const one = (sid, n) => Array.from({ length: n }, (_, k) => ({ id: `${sid}-${k}`, sid, text: `图 ${k}`, at: NOW - 90 * MIN - k * MIN }));
  const both = (sid) => ({ id: `${sid}-both`, sid, text: '很长的一段话，海报里的这张图还在', at: NOW - 80 * MIN });
  const fake = cindy({ computers: { local: { hits: [...one('c00', 70), ...one('c04', 30), both('c02'), both('c00'), both('c30')], pool: 50, perPage: 60 } } });
  const { p } = office(fake, { read });
  const found = [];
  let next = null;
  do {
    const r = await p.searchMessages('图 海报', next);
    found.push(...r.messages.map((m) => m.target.message.id));
    next = r.next;
  } while (next);
  assert.deepEqual(['c00-both', 'c02-both', 'c30-both'].filter((id) => !found.includes(id)), [], String(found));
  assert.equal(new Set(found).size, found.length);
  const asked = fake.searches().map((a) => (a.session_ids || []).length);
  assert.deepEqual(asked, [0, 8, ...Array(8).fill(1), 8, 8, 8, 8, 8, 8, 4], 'those eight one by one, the others together again');
  assert.deepEqual([...new Set(fake.searches().filter((a) => a.session_ids && a.session_ids.length === 1).map((a) => a.query))], ['海报'], 'by the word it is in fewer messages with');
  // Only of the days looked at, when they are asked by themselves too.
  const long = cindy({ computers: { local: { hits: [...one('c00', 70), { ...both('c00'), at: NOW - 9 * DAY }, { ...both('c02'), at: NOW - 2 * DAY }], pool: 50, perPage: 60 } } });
  const week = office(long, { read }).p;
  const ids = [];
  for (let r = await week.searchMessages('图 海报', null, '', 7); ; r = await week.searchMessages('图 海报', r.next, '', 7)) {
    ids.push(...r.messages.map((m) => m.target.message.id));
    if (!r.next) break;
  }
  assert.deepEqual([ids.includes('c02-both'), ids.includes('c00-both')], [true, false]);
});

test('so many matches: conversations last active at the same moment are gone through together; another computer gives its own pages', async () => {
  const read = Array.from({ length: 30 }, (_, i) => row(`s${String(i).padStart(2, '0')}`, { lastActivityAt: iso(NOW - Math.floor(i / 5) * 60 * MIN) }));
  const hits = read.flatMap((r, i) => Array.from({ length: 4 }, (_, k) => ({ id: `${r.id}-${k}`, sid: r.id, text: `图 ${k}`, at: NOW - i * MIN - k })));
  const far = Array.from({ length: 70 }, (_, k) => ({ id: `far-${k}`, sid: `r${k % 7}`, text: `图 ${k}`, at: NOW - k * MIN }));
  const { p } = office(cindy({ computers: { local: { hits, pool: 50, perPage: 60 }, 'dev-2': { name: '旧笔记本', hits: far, pool: 50, capped: true } } }), { read });
  const found = [];
  let next = null;
  do {
    const r = await p.searchMessages('图', next);
    assert.deepEqual(r.offline, []);
    found.push(...r.messages);
    next = r.next;
  } while (next);
  assert.deepEqual([...new Set(found.filter((m) => !m.target.deviceId).map((m) => m.target.sessionId))].sort(), read.map((r) => r.id));
  assert.equal(found.filter((m) => m.target.deviceId).length, 50, 'what Cindy gives of it there, page after page');
});

test('a page of Cindy\'s that says the next one is itself is the last', async () => {
  const hit = (id) => ({ messageId: id, sessionId: 'c00', role: 'user', createdAt: iso(NOW - MIN), context: [{ id, content: { text: '图' }, isHit: true }] });
  let asked = 0;
  const same = () => (asked++ < 20 ? tool({ ok: true, hits: [hit('a')], hasMore: true, nextCursor: 'again', pool_size: 2 }) : null);
  const { p } = office(cindy({ answer: (name) => (name === 'search_chat_history' ? same() : null) }), { read: [row('c00')] });
  assert.equal((await p.searchChat('图', 'c00')).messages.length, 1);
  assert.equal(asked, 2);
});

test('in one conversation: what was said there with the word, the latest first, a page at a time, none left out', async () => {
  const { fake, read } = crowd({ each: 90 });
  const { p } = office(fake, { read });
  const r = await p.searchChat('图', 'c04');
  assert.deepEqual([r.ok, r.q, r.history, r.offline], [true, '图', 'ok', []]);
  assert.deepEqual(r.messages.map((m) => m.key), Array.from({ length: 20 }, (_, k) => `message:c04:c04-${k}`));
  assert.deepEqual([partsText(r.messages[0].title), r.messages[0].text, r.messages[0].target.message.id], ['会话 c04', [{ t: '图', hit: true }, { t: ' 4 0' }], 'c04-0']);
  assert.ok(fake.searches().every((a) => a.session_ids.join() === 'c04' && a.device === 'local' && a.context_radius === 0 && a.limit === 50 && a.roles.join() === 'user,assistant'));
  const all = r.messages.map((m) => m.target.message.id);
  for (let next = r.next; next;) {
    const more = await p.searchChat('图', 'c04', next);
    all.push(...more.messages.map((m) => m.target.message.id));
    next = more.next;
  }
  assert.deepEqual(all, Array.from({ length: 90 }, (_, k) => `c04-${k}`));
  // Only the days looked at.
  const today = await p.searchChat('图', 'c20', null, '', 1);
  assert.ok(today.messages.length && today.messages.every((m) => m.at >= new Date(NOW).setHours(0, 0, 0, 0)));
  assert.deepEqual((await p.searchChat('图', 'c05')).messages, [], 'nothing of it there');
  // Deleted: none of it can be opened, and so nothing further back either.
  const gone = cindy({ computers: { local: { hits: Array.from({ length: 40 }, (_, k) => ({ id: `g${k}`, sid: 'gone', text: `图 ${k}`, at: NOW - k * MIN })), pool: 50 } }, opens: [] });
  const r2 = await office(gone, { read }).p.searchChat('图', 'gone');
  assert.deepEqual([r2.ok, r2.messages, r2.next], [true, [], null]);
});

test('in one conversation: nothing yet with all of the words, but more to look through; words never said together, page after page; what there is once it takes long', async () => {
  const said = (text, at, n = 400) => Array.from({ length: n }, (_, k) => ({ id: `m${k}`, sid: 'c00', text: text(k), at: at(k) }));
  const at = (k) => NOW - k * 60 * MIN;
  const open = (hits, o) => office(cindy({ computers: { local: { hits, pool: 50, perPage: 60 } } }), { read: [row('c00')], ...o }).p;
  const far = open([{ id: 'both', sid: 'c00', text: '海报里的这张图还在', at: at(3000) - MIN }, ...said((k) => (k % 2 ? `海报 ${k}` : `图 ${k}`), at, 3100)]);
  const first = await far.searchChat('图 海报', 'c00');
  assert.deepEqual([first.messages, /^\d+$/.test(first.next)], [[], true]);
  const all = [];
  for (let r = first; r.next;) all.push(...(r = await far.searchChat('图 海报', 'c00', r.next)).messages);
  assert.deepEqual(all.map((m) => m.target.message.id), ['both']);
  const any = open(said((k) => (k % 2 ? `海报 ${k}` : `图 ${k}`), at));
  const apart = [];
  for (let next = null, n = 0; n < 60 && (next || !n); n++) {
    const r = await any.searchChat('图 海报', 'c00', next);
    assert.ok(!r.next || r.next.startsWith('any:'));
    apart.push(...r.messages);
    next = r.next;
  }
  assert.deepEqual(apart.map((m) => m.target.message.id), Array.from({ length: 400 }, (_, k) => `m${k}`));
  // Each question takes a second: after three the page is handed over with what there is, and the next one goes on from there.
  const clock = fakeClock();
  const fake = cindy({ computers: { local: { hits: said((k) => `图 ${k}`, at), pool: 50, perPage: 60 } }, answer: () => new Promise((r) => clock.setTimeout(() => r(null), 1000)) });
  const { p } = office(fake, { read: [row('c00')], clock });
  const asked = p.searchChat('图', 'c00');
  await clock.advance(19000);
  const slow = await asked;
  assert.ok(slow.ok && slow.messages.length > 0 && slow.messages.length < 20 && slow.next, `${slow.messages && slow.messages.length} ${slow.error}`);
  assert.deepEqual(slow.messages.map((m) => m.target.message.id), Array.from({ length: slow.messages.length }, (_, k) => `m${k}`));
  assert.ok(Number(slow.next) > at(slow.messages.length) && Number(slow.next) <= at(slow.messages.length - 1), 'none between the pages');
});

test('in one conversation on another computer; several at once, beside the search of all; a view that leaves ends them', async () => {
  const hits = Array.from({ length: 90 }, (_, k) => ({ id: `far-${k}`, sid: 'r1', text: `图 ${k}`, at: NOW - k * 60 * MIN })).reverse(); // the oldest match best
  const { fake, read } = crowd();
  fake.computers['dev-2'] = { name: '旧笔记本', hits, pool: 50 };
  const { p, clock } = office(fake, { read });
  const far = await p.searchChat('图', 'dev-2::r1');
  assert.deepEqual([far.ok, far.messages.map((m) => m.target.message.id), far.messages[0].target.deviceId, far.missing], [true, Array.from({ length: 20 }, (_, k) => `far-${k}`), 'dev-2', {}]);
  const all = await Promise.all([p.searchMessages('图', null, 'v1'), p.searchChat('图', 'c00', null, 'v1'), p.searchChat('图', 'c02', null, 'v1'), p.searchChat('图', 'c04', null, 'v2')]);
  assert.ok(all.every((r) => r.ok && r.messages.length), 'none of them ends another');
  assert.equal(p.searching.size, 0);
  // The same one asked for again takes the place of the first; a view gone takes all of its own along.
  const twice = [p.searchChat('图', 'c00', null, 'v1'), p.searchChat('图', 'c00', null, 'v1')];
  assert.deepEqual((await Promise.all([twice[1], clock.advance(2000).then(() => twice[0])])).map((r) => r.ok), [true, false]);
  const gone = [p.searchMessages('图', null, 'v1'), p.searchChat('图', 'c00', null, 'v1'), p.searchChat('图', 'c00', null, 'v12')];
  p.viewBye('v1');
  await clock.advance(2000);
  assert.deepEqual((await Promise.all(gone)).map((r) => r.ok), [false, false, true]);
});

test('in one conversation: what cannot be asked, an odd cursor, a computer that is off', async () => {
  const { fake, read } = crowd();
  fake.computers['dev-2'] = { name: '旧笔记本', hits: [], off: true };
  const { p } = office(fake, { read });
  for (const args of [['', 'c00'], ['图', ''], ['图', 'dev-2::'], ['图', 'bad id::x'], ['图', 'c00', 'x'], ['图', 'c00', '-5'], ['图', 'c00', '1.5'], ['图', 'c00', '0'], ['图', 'c00', 'any:'], ['图', 'c00', 'all:5']]) assert.deepEqual(await p.searchChat(...args), { ok: false, error: 'INVALID_ARGS' }, JSON.stringify(args));
  assert.deepEqual(fake.calls, []);
  assert.equal((await p.searchChat('图', 'dev-2::r1')).ok, false);
  p.sessions = { ...p.sessions, state: 'denied' };
  assert.deepEqual(await p.searchChat('图', 'c00'), { ok: false, error: 'PERMISSION_DENIED' });
});

test('what was said in a conversation that does not open leads nowhere, so it is left out: what memory knows, then what Cindy says of the rest', async () => {
  const buddy = { source: 'bot', companion: { id: 'b1', role: 'channel' } };
  const hits = ['ok', 'wrk', 'del', 'hid', 'new', 'chat', 'oldchat'].map((sid) => ({ id: `m-${sid}`, sid, text: `茶 ${sid}`, at: NOW - MIN, meta: sid.endsWith('chat') ? buddy : {} }));
  const read = [row('ok'), row('wrk', { orcaRole: 'worker' }), row('hid', { hiddenAt: iso(NOW) }), row('chat', buddy)];
  const fake = cindy({ computers: { local: { hits } }, opens: ['ok', 'new'] });
  const clock = fakeClock();
  const office1 = (o) => office(fake, { clock, buddies: [{ id: 'b1', name: '茶茶' }], ...o });
  const { p } = office1({ read });
  // Known: asked about nobody. Not in the list that was read: deleted, hidden, or opened since. Cindy knows
  // which, but for a buddy's own, which it opens through the buddy only.
  assert.deepEqual(texts(await p.searchMessages('茶')), ['茶 ok', '茶 new', '茶 chat']);
  const asked = () => fake.calls.filter(([n]) => n === 'sessionStatus').map(([, a]) => a);
  assert.deepEqual(asked(), [{ sessionIds: ['del', 'hid', 'new'] }]);
  // The next words typed find the same conversations: not asked again for a few minutes, but for a new one.
  hits.push({ id: 'm-x', sid: 'x', text: '茶 x', at: NOW - MIN });
  assert.deepEqual(texts(await p.searchMessages('茶 杯')), ['茶 ok', '茶 new', '茶 chat']);
  assert.deepEqual(asked().slice(1), [{ sessionIds: ['x'] }]);
  await clock.advance(5 * MIN);
  await p.searchMessages('茶');
  assert.deepEqual(asked().slice(2), [{ sessionIds: ['del', 'hid', 'new', 'x'] }]);
  hits.pop();
  // Cindy cannot say (an older one, refused, no answer): not in the whole list is gone; the list not read yet, everyone is shown.
  for (const broken of [undefined, async () => { throw Object.assign(new Error('x'), { code: 'UNSUPPORTED_CAPABILITY' }); }, async () => ({})]) {
    fake.host.observe.sessionStatus = broken;
    const { p: q } = office1({ read });
    assert.deepEqual(texts(await q.searchMessages('茶')), ['茶 ok', '茶 chat']);
    const { p: early } = office1({ read: null });
    assert.equal((await early.searchMessages('茶')).messages.length, 7);
  }
  fake.calls.length = 0;
  fake.host.observe.sessionStatus = async (a) => { fake.calls.push(['sessionStatus', a]); return { sessions: [] }; };
  const { p: refused } = office1({ read });
  refused.observeState = 'denied';
  await refused.searchMessages('茶');
  assert.deepEqual(asked(), [], 'not asked again after a refusal');
});

test('every other computer that is on is searched at the same time; hits merged, the best first, then the newest; one that is off is named', async () => {
  const fake = cindy({
    computers: {
      local: { hits: [{ id: 'l0', sid: 'a', text: '茶 l0', at: NOW - 5 * MIN }, { id: 'l1', sid: 'a', text: '茶 l1', at: NOW - 6 * MIN }, { id: 'l2', sid: 'a', text: '茶 l2', at: NOW - 60 * MIN, score: 0.001 }] },
      'dev-2': { name: '旧笔记本', hits: [{ id: 'r0', sid: 'x', text: '茶 r0', at: NOW - MIN }, { id: 'r1', sid: 'y', text: '茶 r1', at: NOW - 90 * MIN, meta: { source: 'bot', companion: { id: 'b1', role: 'canonical' } } }] },
      'dev-3': { name: '工作站', off: true, hits: [] },
    },
    opens: ['dev-2::x'],
  });
  const { p } = office(fake, { buddies: [{ id: 'b1', name: '茶茶' }], read: [row('a')] });
  const r = await p.searchMessages('茶');
  // Two first places are as good as each other: the newer first; then the two seconds; then the rest.
  assert.deepEqual(texts(r), ['茶 r0', '茶 l0', '茶 l1', '茶 r1', '茶 l2']);
  assert.deepEqual([r.offline, r.next], [['工作站'], null]);
  assert.deepEqual(fake.searches().map((a) => a.device), ['local', 'dev-2'], 'the one that is off is not asked');
  const [far, , , buddy] = r.messages;
  assert.deepEqual([far.key, far.place, far.target], ['message:dev-2::x:r0', { project: 'app', device: '旧笔记本' }, { kind: 'session', sessionId: 'x', deviceId: 'dev-2', message: { id: 'r0', at: NOW - MIN, role: 'user' } }]);
  assert.deepEqual([buddy.place, buddy.target.fallbackCompanionId], [{ project: 'app', device: '旧笔记本', buddy: '茶茶' }, 'b1']);
  // Its conversations are asked about there, by their own ids.
  assert.deepEqual(fake.calls.filter(([n]) => n === 'sessionStatus'), [['sessionStatus', { sessionIds: ['x'], deviceId: 'dev-2' }]]);
  // One of the same id on this computer is another conversation: deleted here, say.
  fake.computers.local.hits.push({ id: 'l3', sid: 'x', text: '茶 l3', at: NOW });
  assert.deepEqual(texts(await p.searchMessages('茶')), ['茶 r0', '茶 l0', '茶 l1', '茶 r1', '茶 l2']);
  assert.deepEqual(fake.calls.filter(([n]) => n === 'sessionStatus').at(-1), ['sessionStatus', { sessionIds: ['x'] }]);
});

test('another computer that fails, or does not answer in time, is named and spoils nothing; it is left alone for half a minute', async () => {
  const clock = fakeClock();
  let mode = 'off';
  const fake = cindy({
    computers: { local: { hits: some(2, 'l') }, 'dev-2': { name: '旧笔记本', hits: some(2, 'r') } },
    answer: (name, a) => {
      if (name !== 'search_chat_history' || a.device !== 'dev-2' || mode === 'on') return null;
      if (mode === 'hang') return new Promise(() => {});
      if (mode === 'throw') throw new Error('REMOTE_UNAVAILABLE');
      return tool({ ok: true, groups: [{ deviceId: 'dev-2', deviceName: '旧笔记本', ok: false, errorCode: 'REMOTE_DEVICE_OFFLINE' }], partial: true });
    },
  });
  const { p } = office(fake, { clock, read: [row('s-l')] });
  const asked = () => fake.searches().filter((a) => a.device === 'dev-2').length;
  for (mode of ['off', 'throw']) {
    const r = await p.searchMessages('下午茶');
    assert.deepEqual([r.ok, r.messages.length, r.offline, r.next], [true, 2, ['旧笔记本'], null], mode);
    const before = asked();
    assert.deepEqual((await p.searchMessages('下午茶')).offline, ['旧笔记本']);
    assert.equal(asked(), before, 'nobody waits for it with every word typed');
    await clock.advance(30000);
  }
  mode = 'hang';
  let got = null;
  p.searchMessages('下午茶').then((r) => { got = r; });
  await clock.advance(7999);
  assert.equal(got, null, 'waits a few seconds for it');
  await clock.advance(1);
  assert.deepEqual([got.messages.length, got.offline], [2, ['旧笔记本']]);
  // Back: searched again. The polls' own idea of it was left alone.
  mode = 'on';
  await clock.advance(30000);
  const back = await p.searchMessages('下午茶');
  assert.deepEqual([back.messages.length, back.offline], [4, []]);
  assert.deepEqual([p.devices.get('dev-2').online, p.devices.get('dev-2').fails], [true, 0]);
  // Known to be off from the polls: not asked either.
  p.devices.get('dev-2').online = false;
  assert.deepEqual((await p.searchMessages('下午茶')).offline, ['旧笔记本']);
});

test('right after the office opened the search finds out itself which other computers there are; when it cannot, it searches this one', async () => {
  const computers = { local: { hits: some(1, 'l') }, 'dev-2': { name: '旧笔记本', hits: some(1, 'r') } };
  const fake = cindy({ computers });
  const { p } = office(fake, { fresh: true, read: [row('s-l')] });
  assert.equal((await p.searchMessages('下午茶')).messages.length, 2);
  assert.deepEqual(fake.calls.slice(0, 3).map(([n]) => n), ['list_history_devices', 'search_chat_history', 'search_chat_history']);
  const alone = cindy({ computers, answer: (name) => name === 'list_history_devices' && tool({ ok: false, errorCode: 'DEVICE_DISCOVERY_FAILED' }) });
  const r = await office(alone, { fresh: true, read: [row('s-l')] }).p.searchMessages('下午茶');
  assert.deepEqual([r.messages.length, r.offline], [1, []]);
});

/** Every page of a search, from its first to the last. */
async function allPages(p, q, between = null) {
  const pages = [];
  let cursor = null;
  do {
    const r = await p.searchMessages(q, cursor);
    assert.equal(r.ok, true, r.error);
    assert.ok(r.next === null || (typeof r.next === 'string' && r.next.length <= 4000));
    pages.push(r);
    cursor = r.next;
    if (between) between(pages.length);
    assert.ok(pages.length < 50, 'ends');
  } while (cursor);
  return pages;
}

test('a page at a time, 20 rows each: what was fetched and not shown comes on the next page, nothing is lost and nothing shown twice', async () => {
  const fake = cindy({ computers: { local: { hits: some(50, 'l') }, 'dev-2': { name: '旧笔记本', hits: some(37, 'r', { at: NOW - 3 * DAY }) }, 'dev-3': { name: '工作站', hits: some(3, 'x') } } });
  const { p } = office(fake, { read: [row('s-l')] });
  const pages = await allPages(p, '下午茶');
  assert.deepEqual(pages.map((r) => r.messages.length), [20, 20, 20, 20, 10]);
  const all = pages.flatMap((r) => keys(r.messages));
  assert.equal(new Set(all).size, 90, 'each once');
  assert.equal(all.length, 90);
  // In order over all the pages: rank by rank, the newer of two equals first.
  const rank = (k) => Number(k.match(/(\d+)$/)[1]);
  for (let i = 1; i < all.length; i++) assert.ok(rank(all[i]) >= rank(all[i - 1]), `${all[i - 1]} before ${all[i]}`);
  assert.deepEqual(all.slice(0, 6).map((k) => k.split(':').pop()), ['l0', 'x0', 'r0', 'l1', 'x1', 'r1']);
  // One call a page and computer that has more, when nothing is left over from the page before.
  const one = cindy({ computers: { local: { hits: some(45, 'l') } } });
  assert.deepEqual((await allPages(office(one, { read: [row('s-l')] }).p, '下午茶')).map((r) => r.messages.length), [20, 20, 5]);
  assert.equal(one.searches().length, 3);
});

test('pages Cindy ends early (long messages) are filled up, in order; enough rows are handed over without another call', async () => {
  const few = cindy({ computers: { local: { perPage: 4, hits: some(30, 'l') } } });
  const { p } = office(few, { read: [row('s-l')] });
  const first = await p.searchMessages('下午茶');
  assert.deepEqual([first.messages.length, few.searches().length], [12, 3], 'asked until there is half a page at least');
  const all = (await allPages(p, '下午茶')).flatMap((r) => texts(r));
  assert.deepEqual(all, some(30, 'l').map((h) => h.text));
  const most = cindy({ computers: { local: { perPage: 15, hits: some(30, 'l') } } });
  const r = await office(most, { read: [row('s-l')] }).p.searchMessages('下午茶');
  assert.deepEqual([r.messages.length, most.searches().length, typeof r.next], [15, 1, 'string']);
  // Already slow: handed over as it is.
  const clock = fakeClock();
  const slow = cindy({ computers: { local: { perPage: 4, hits: some(30, 'l') } }, answer: (name) => name === 'search_chat_history' && clock.advance(3500).then(() => null) });
  const late = await office(slow, { clock, read: [row('s-l')] }).p.searchMessages('下午茶');
  assert.deepEqual([late.messages.length, slow.searches().length], [4, 1]);
});

test('a message written between two pages moves the others down: still nothing twice, nothing lost', async () => {
  const hits = some(45, 'l');
  const fake = cindy({ computers: { local: { hits }, 'dev-2': { name: '旧笔记本', hits: some(30, 'r') } } });
  const { p } = office(fake, { read: [row('s-l')] });
  const pages = await allPages(p, '下午茶', (n) => hits.unshift({ id: `new${n}`, sid: 's-l', text: `下午茶 new${n}`, at: NOW + n }));
  const all = pages.flatMap((r) => keys(r.messages));
  assert.equal(new Set(all).size, all.length, 'nothing twice');
  for (const h of [...some(45, 'l'), ...some(30, 'r')]) assert.ok(all.some((k) => k.endsWith(`:${h.id}`)), `${h.id} was shown`);
});

test('carrying on with a computer that went off meanwhile: named, the others go on', async () => {
  const fake = cindy({ computers: { local: { hits: some(30, 'l') }, 'dev-2': { name: '旧笔记本', hits: some(30, 'r') }, 'dev-3': { name: '工作站', off: true, hits: [] } } });
  const { p } = office(fake, { read: [row('s-l')] });
  const first = await p.searchMessages('下午茶');
  assert.deepEqual([first.messages.length, first.offline], [20, ['工作站']]);
  fake.computers['dev-2'].off = true;
  const second = await p.searchMessages('下午茶', first.next);
  assert.deepEqual(second.offline, ['旧笔记本', '工作站']);
  assert.ok(second.messages.length >= 10 && keys(second.messages).every((k) => k.startsWith('message:s-l:')), 'this computer\'s next ones');
  // What was not searched is said on every page, and the rest of this computer's still comes.
  const third = await p.searchMessages('下午茶', second.next);
  assert.deepEqual(third.offline, ['旧笔记本', '工作站']);
  const mine = [first, second, third].flatMap((r) => keys(r.messages)).filter((k) => k.startsWith('message:s-l:'));
  assert.equal(new Set(mine).size, mine.length);
  assert.equal(mine.length, 30);
});

test('this computer failing: at once the search, later only the end of the page, which the next one picks up', async () => {
  let fail = 'HOST_NOT_READY';
  const fake = cindy({ computers: { local: { perPage: 5, hits: some(12, 'l') }, 'dev-2': { name: '旧笔记本', hits: [] } }, answer: (name, a) => name === 'search_chat_history' && a.device === 'local' && (fail === 'later' ? a.cursor : fail) && tool({ ok: false, errorCode: fail === 'later' ? 'INTERNAL' : fail }) });
  const { p } = office(fake, { read: [row('s-l')] });
  for (const [code, error] of [['HOST_NOT_READY', 'HOST_NOT_READY'], ['PERMISSION_DENIED', 'PERMISSION_DENIED'], ['HISTORY_SCOPE_DENIED', 'PERMISSION_DENIED'], ['UNSUPPORTED_CAPABILITY', 'UNSUPPORTED'], ['INVALID_ARGS', 'INVALID_ARGS'], ['INTERNAL', 'FAILED'], ['HOST_TOOL_FAILED', 'FAILED']]) {
    fail = code;
    assert.deepEqual(await p.searchMessages('下午茶'), { ok: false, error });
  }
  fail = 'later';
  const first = await p.searchMessages('下午茶');
  assert.deepEqual([first.ok, first.messages.length, typeof first.next], [true, 5, 'string'], 'what it has is shown');
  fail = null;
  const rest = await p.searchMessages('下午茶', first.next);
  assert.deepEqual(texts(rest), some(12, 'l').slice(5).map((h) => h.text));
  // Refused or not there: not asked at all (until the owner presses retry).
  const asked = fake.calls.length;
  p.sessions.state = 'denied';
  assert.deepEqual(await p.searchMessages('下午茶'), { ok: false, error: 'PERMISSION_DENIED' });
  p.sessions.state = 'unsupported';
  assert.deepEqual(await p.searchMessages('下午茶'), { ok: false, error: 'UNSUPPORTED' });
  assert.equal(fake.calls.length, asked);
  assert.deepEqual(await office({ host: {}, computers: {} }).p.searchMessages('茶'), { ok: false, error: 'UNSUPPORTED' });
});

test('a search that hangs ends by itself, before the page stops waiting', async () => {
  const clock = fakeClock();
  const fake = cindy({ answer: () => new Promise(() => {}) });
  // Not even a first call ever came back (it may sit behind a prompt of Cindy's): a search is not kept for that.
  const { p } = office(fake, { clock });
  let got = null;
  p.searchMessages('茶').then((r) => { got = r; });
  await clock.advance(20000);
  assert.deepEqual(got, { ok: false, error: 'TIMEOUT' });
  assert.ok(SEARCH_TIMEOUT_MS > 20000);
  // Behind another view's search that hangs too: the wait for its turn counts.
  got = null;
  p.searchMessages('茶', null, 'one');
  p.searchMessages('茶', null, 'two').then((r) => { got = r; });
  await clock.advance(19999);
  assert.deepEqual([got, fake.searches().length], [null, 3], 'asked once the one before gave up');
  await clock.advance(1);
  assert.deepEqual(got, { ok: false, error: 'TIMEOUT' });
});

test('a cursor is only good for the search it came from; an odd one is refused, nothing asked', async () => {
  const fake = cindy({ computers: { local: { hits: some(30, 'l') } } });
  const { p } = office(fake, { read: [row('s-l')] });
  const { next } = await p.searchMessages('下午茶');
  const asked = fake.calls.length;
  const c = JSON.parse(next);
  const odd = ['x', '{}', '[]', 'null', JSON.stringify({ ...c, v: 2 }), JSON.stringify({ ...c, p: [] }), JSON.stringify({ ...c, p: 'x' }), JSON.stringify({ ...c, p: [[7, '', '']] }), JSON.stringify({ ...c, p: [['a b', '', '']] }), JSON.stringify({ ...c, p: [['', 5, '']] }), JSON.stringify({ ...c, p: [['', '', 'abc']] }), JSON.stringify({ ...c, p: [['', '', 'ABCDE']] }), JSON.stringify({ ...c, p: [['', '', ''], ['', '', '']] }), JSON.stringify({ ...c, p: Array.from({ length: 10 }, (_, i) => [`d${i}`, '', '']) }), JSON.stringify({ ...c, off: 9 })];
  for (const cursor of odd) assert.deepEqual(await p.searchMessages('下午茶', cursor), { ok: false, error: 'INVALID_ARGS' }, cursor);
  assert.deepEqual(await p.searchMessages('圣诞老人', next), { ok: false, error: 'INVALID_ARGS' }, 'another search\'s');
  assert.equal(fake.calls.length, asked);
  assert.equal((await p.searchMessages(' 下午茶 ', next)).ok, true, 'the same words');
  // A computer nobody knows is not asked, whatever the cursor says.
  const r = await p.searchMessages('下午茶', JSON.stringify({ ...c, p: [['', '', ''], ['dev-9', '', '']] }));
  assert.ok(r.ok && !fake.searches().some((a) => a.device === 'dev-9'));
  // A cursor Cindy itself does not know any more brings its first page again: the end, not that.
  const hit = { messageId: 'l0', sessionId: 's-l', role: 'user', createdAt: iso(NOW), score: 1, context: [{ id: 'l0', content: '下午茶', isHit: true }] };
  const reset = cindy({ answer: (name) => name === 'search_chat_history' && tool({ ok: true, hits: [hit], sessions: {}, warning: 'INVALID_CURSOR_FALLBACK_TO_FIRST_PAGE', hasMore: true, nextCursor: 'again' }) });
  const end = await office(reset, { read: [row('s-l')] }).p.searchMessages('下午茶', JSON.stringify({ ...c, p: [['', 'old', '']] }));
  assert.deepEqual([end.messages, end.next, reset.calls.length], [[], null, 1]);
});

test('with eight other computers the cursor still fits; more than that are named as not searched', async () => {
  const computers = { local: { hits: some(45, 'l') } };
  for (let i = 0; i < 10; i++) computers[`${String(i).repeat(63)}a`] = { name: `电脑 ${i}`, hits: some(45, `r${i}x`) };
  const { p } = office(cindy({ computers }), { read: [row('s-l')] });
  const pages = await allPages(p, '下午茶');
  assert.deepEqual(pages[0].offline, ['电脑 8', '电脑 9']);
  assert.deepEqual(pages.at(-1).offline, ['电脑 8', '电脑 9']);
  const all = pages.flatMap((r) => keys(r.messages));
  assert.equal(new Set(all).size, 9 * 45);
  assert.equal(all.length, 9 * 45);
});

test('answers stay under 48 KB: rows are left out of the names, and go to the next page of messages', async () => {
  const size = (r) => Buffer.byteLength(JSON.stringify(r));
  // Every other character matches: a row of ninety parts. Long names of folders, computers and buddies on top.
  const busy = 'a茶'.repeat(400);
  const long = '长'.repeat(3000);
  const hits = some(40, 'l', { text: busy, meta: { title: busy, workingDir: `/p/${long}` } });
  const { p } = office(cindy({ computers: { local: { hits } } }), { read: null });
  const pages = await allPages(p, 'a');
  assert.ok(pages.length > 3 && pages.every((r) => size(r) <= 48 * 1024), pages.map(size).join());
  assert.equal(new Set(pages.flatMap((r) => keys(r.messages))).size, 40, 'cut off the page, not lost');
  const rows = Array.from({ length: 30 }, (_, i) => row(`s${i}`, { title: busy, workingDir: `/p/${long}${i}` }));
  const { p: q } = office(cindy(), { read: rows });
  const names = q.searchNames('a');
  assert.ok(size(names) <= 48 * 1024 && names.sessions.length > 0 && names.sessions.length < GROUP_MAX.sessions, `${size(names)} bytes, ${names.sessions.length} rows`);
  assert.deepEqual(names.sessions[0].place, { project: `${long}0` }, 'whole rows');
});

// ── Whose turn it is ─────────────────────────────────────────────────────────────────────────

test('a search waits behind no scan and no slow computer, and no poll waits behind a search', async () => {
  const clock = fakeClock();
  let stuck = 'list_sessions';
  const fake = cindy({ computers: { local: { hits: some(1, 'l') }, 'dev-2': { name: '旧笔记本', hits: some(1, 'r') } }, answer: (name) => name === stuck && new Promise(() => {}) });
  const { p } = office(fake, { clock, read: [row('s-l')] });
  p.call('list_sessions', {}).catch(() => {}); // a page of the scan of the whole list, here…
  p.remoteCall('list_sessions', { device: 'dev-2' }).catch(() => {}); // …and the poll of a computer that hangs
  await turns();
  const r = await p.searchMessages('下午茶');
  assert.equal(r.messages.length, 2);
  stuck = 'search_chat_history';
  const { p: q } = office(fake, { clock });
  q.searchMessages('下午茶');
  await turns();
  assert.equal((await q.call('list_sessions', {})).ok, true);
  assert.equal((await q.remoteCall('list_sessions', { device: 'dev-2' })).ok, true);
});

test('typing on: a search overtaken before its turn is never made, the one under way holds the next up a second at most', async () => {
  const clock = fakeClock();
  const waiting = [];
  const fake = cindy({ computers: { local: { hits: some(3, 'l') } }, answer: (name) => name === 'search_chat_history' && new Promise((r) => waiting.push(() => r(null))) });
  const { p } = office(fake, { clock, read: [row('s-l')] });
  const got = {};
  const ask = (q) => p.searchMessages(q, null, 'view').then((r) => { got[q] = r; });
  ask('下');
  await turns();
  ask('下午');
  ask('下午茶');
  await turns();
  assert.deepEqual(fake.searches().map((a) => a.query), ['下'], 'one at a time');
  waiting.shift()();
  await turns();
  assert.deepEqual(fake.searches().map((a) => a.query), ['下', '下午茶'], 'the one in between was never asked');
  assert.deepEqual([got['下'], got['下午']], [{ ok: false, error: 'FAILED' }, { ok: false, error: 'FAILED' }], 'nobody waits for them');
  waiting.shift()();
  await turns();
  assert.equal(got['下午茶'].messages.length, 3);
  // The one under way hangs: the next goes ahead after a second.
  ask('圣诞');
  await turns();
  ask('圣诞老人');
  await clock.advance(999);
  assert.equal(fake.searches().at(-1).query, '圣诞');
  await clock.advance(1);
  assert.equal(fake.searches().at(-1).query, '圣诞老人');
  assert.deepEqual(got['圣诞'], { ok: false, error: 'FAILED' });
  waiting.pop()();
  await turns();
  assert.equal(got['圣诞老人'].ok, true);
  assert.equal(p.searching.size, 0, 'nothing left of them');
});

test('an overtaken search makes none of its calls still to come; another view\'s goes on; a view that leaves ends its own', async () => {
  const clock = fakeClock();
  const waiting = [];
  const fake = cindy({ computers: { local: { perPage: 2, hits: some(9, 'l') } }, answer: (name) => name === 'search_chat_history' && new Promise((r) => waiting.push(() => r(null))) });
  const { p } = office(fake, { clock, read: [row('s-l')] });
  const got = {};
  const ask = (view, q) => p.searchMessages(q, null, view).then((r) => { got[view + q] = r; });
  ask('one', '下午茶');
  await turns();
  ask('two', '下午');
  await turns();
  waiting.shift()(); // the first page of one: it would go on for more rows
  await turns();
  p.viewBye('one');
  for (let i = 0; i < 12; i++) {
    while (waiting.length) waiting.shift()();
    await turns();
  }
  assert.deepEqual(got['one下午茶'], { ok: false, error: 'FAILED' });
  assert.equal(got['two下午'].messages.length, 8, 'the other view has its answer');
  assert.ok(fake.searches().filter((a) => a.query === '下午茶').length <= 2);
});

// ── Going to a message ───────────────────────────────────────────────────────────────────────

const found = (o = {}) => ({ kind: 'session', sessionId: 's1', message: { id: 'm1', at: NOW - MIN, role: 'user' }, ...o });

test('the link to a message: its clientId looked up by its time, here and on another computer; without one, to the conversation', async () => {
  const at = NOW - MIN;
  const say = (sessionId, id, clientId, role = 'user') => ({ id, sessionId, role, createdAt: iso(at), ...(clientId ? { clientId } : {}), content: '不看' });
  const fake = cindy({ messages: [say('s1', 'm0', 'c-0'), say('s1', 'm1', 'c 1/é?'), say('dev-2::s 2', 'm1', 'c-2', 'assistant'), say('s1', 'old', '')] });
  const { p } = office(fake);
  assert.deepEqual(await p.messageLink(found()), { ok: true, url: 'cindy://session/s1?message=c%201%2F%C3%A9%3F', message: true });
  assert.deepEqual(fake.calls, [['get_chat_history', { session_ids: ['s1'], roles: ['user'], from: iso(at), to: iso(at + 1), order: 'asc', limit: 50, include_rewound: false, include_full_history: false }]]);
  assert.deepEqual(await p.messageLink(found({ sessionId: 's 2', deviceId: 'dev-2', fallbackCompanionId: 'b1', message: { id: 'm1', at, role: 'assistant' } })), { ok: true, url: 'cindy://session/s%202?message=c-2&device=dev-2', message: true });
  assert.deepEqual(fake.calls[1][1].session_ids, ['dev-2::s 2']);
  // No clientId, or the message is not there any more: the conversation alone.
  for (const id of ['old', 'gone']) assert.deepEqual(await p.messageLink(found({ message: { id, at, role: 'user' } })), { ok: true, url: 'cindy://session/s1', message: false });
  assert.deepEqual(await p.messageLink(found({ deviceId: 'dev-2' })), { ok: true, url: 'cindy://session/s1?device=dev-2', message: false });
  assert.deepEqual((await p.messageLink(found({ deviceId: 'local' }))).url, 'cindy://session/s1?message=c%201%2F%C3%A9%3F', 'this computer has no device in it');
});

test('links: the last few are kept, a failed or missing one is looked up again; many messages of one moment are looked through', async () => {
  let fail = null;
  let pages = null;
  const fake = cindy({
    messages: Array.from({ length: 30 }, (_, i) => ({ id: `m${i}`, sessionId: 's1', role: 'user', createdAt: iso(NOW - MIN), clientId: `c${i}` })),
    answer: (name, a) => (fail ? tool({ ok: false, errorCode: fail }) : pages && tool(pages[a.cursor || 0])),
  });
  const { p } = office(fake);
  const link = (i, o) => p.messageLink(found({ message: { id: `m${i}`, at: NOW - MIN, role: 'user' }, ...o }));
  const asked = () => fake.calls.length;
  await Promise.all([link(1), link(1)]);
  await link(1);
  assert.equal(asked(), 1, 'asked once, even by two clicks at the same time');
  for (let i = 2; i <= 20; i++) await link(i);
  await link(1);
  await link(21);
  assert.equal(asked(), 21);
  await link(1);
  assert.equal(asked(), 21, 'used a moment ago: still kept');
  await link(2);
  assert.equal(asked(), 22, 'the one not asked for the longest went');
  for (const [code, error] of [['HOST_NOT_READY', 'HOST_NOT_READY'], ['REMOTE_TIMEOUT', 'TIMEOUT'], ['REMOTE_DEVICE_OFFLINE', 'FAILED'], ['PERMISSION_DENIED', 'PERMISSION_DENIED']]) {
    fail = code;
    assert.deepEqual(await link(25), { ok: false, error });
  }
  fail = null;
  assert.equal((await link(25)).message, true, 'not kept as failed');
  // Cindy ends a page early when the messages are long: the one to link to may be on the next.
  pages = { 0: { ok: true, messages: [{ id: 'x' }], hasMore: true, nextCursor: 'c1' }, c1: { ok: true, messages: [{ id: 'm27', clientId: 'c-27' }], hasMore: true, nextCursor: 'c2' } };
  assert.equal((await link(27)).url, 'cindy://session/s1?message=c-27');
  assert.equal(fake.calls.at(-1)[1].cursor, 'c1');
  pages = { 0: { ok: true, messages: [], hasMore: true, nextCursor: 'c1' }, c1: { ok: true, messages: [], hasMore: true, nextCursor: 'c1' } };
  const before = asked();
  assert.equal((await link(28)).message, false);
  assert.equal(asked(), before + 2, 'a cursor that comes round again ends it');
});

test('a target that is not one of a message is refused, nothing asked', async () => {
  const fake = cindy();
  const { p } = office(fake);
  const m = { id: 'm1', at: NOW, role: 'user' };
  const bad = [
    null, 'x', [], {}, { kind: 'companion', companionId: 'b1' }, { kind: 'task', taskId: 't', message: m },
    { kind: 'session', sessionId: 's1' }, found({ message: null }), found({ message: 'm1' }),
    found({ sessionId: '' }), found({ sessionId: 7 }), found({ sessionId: 'x'.repeat(201) }), found({ sessionId: 'dev-2::s1' }),
    found({ deviceId: '' }), found({ deviceId: 'a b' }), found({ deviceId: 'a/b' }), found({ deviceId: 'x'.repeat(257) }), found({ deviceId: 5 }), found({ deviceId: null }),
    ...[{ ...m, id: '' }, { ...m, id: 5 }, { ...m, id: 'x'.repeat(201) }, { ...m, at: 0 }, { ...m, at: -1 }, { ...m, at: 1.5 }, { ...m, at: NaN }, { ...m, at: String(NOW) }, { ...m, at: 9e15 }, { ...m, at: undefined }, { ...m, role: 'tool_use' }, { ...m, role: undefined }].map((message) => found({ message })),
  ];
  for (const target of bad) assert.deepEqual(await p.messageLink(target), { ok: false, error: 'INVALID_ARGS' }, JSON.stringify(target));
  assert.deepEqual(fake.calls, []);
  p.sessions.state = 'denied';
  assert.deepEqual(await p.messageLink(found()), { ok: false, error: 'PERMISSION_DENIED' });
  assert.deepEqual(await office({ host: {}, computers: {} }).p.messageLink(found()), { ok: false, error: 'UNSUPPORTED' });
});

test('a link that hangs ends by itself', async () => {
  const clock = fakeClock();
  const { p } = office(cindy({ answer: () => new Promise(() => {}) }), { clock });
  let got = null;
  p.messageLink(found()).then((r) => { got = r; });
  await clock.advance(12000);
  assert.deepEqual(got, { ok: false, error: 'TIMEOUT' });
});

test('opening a row: the conversation, whatever message it is of; a buddy\'s own through the buddy; an archived one the search found', async () => {
  const fake = cindy();
  const { p } = office(fake);
  assert.deepEqual(await p.open(found({ deviceId: 'dev-2' })), { ok: true });
  assert.deepEqual(fake.calls, [['openSession', { sessionId: 's1', deviceId: 'dev-2' }]], 'the message is not handed on');
  // A buddy's own conversation is not opened by its id: the buddy's is.
  const refuse = (code) => async (a) => { fake.calls.push(['openSession', a]); throw Object.assign(new Error(code), { code }); };
  fake.host.observe.openSession = refuse('TARGET_UNAVAILABLE');
  fake.calls.length = 0;
  assert.deepEqual(await p.open(found({ fallbackCompanionId: 'b1' })), { ok: true, fallback: 'companion' });
  assert.deepEqual(fake.calls, [['openSession', { sessionId: 's1' }], ['companions.open', { companionId: 'b1' }]]);
  for (const fallbackCompanionId of [undefined, '', null, {}, 'x'.repeat(201)]) assert.deepEqual(await p.open(found({ fallbackCompanionId })), { ok: false, error: 'TARGET_UNAVAILABLE' });
  fake.host.observe.openSession = refuse('REMOTE_UNAVAILABLE');
  assert.deepEqual(await p.open(found({ fallbackCompanionId: 'b1' })), { ok: false, error: 'REMOTE_UNAVAILABLE' }, 'the computer is off: not somewhere else instead');
  delete fake.host.observe.openSession;
  assert.deepEqual(await p.open(found({ fallbackCompanionId: 'b1' })), { ok: true, fallback: 'companion' });
  assert.deepEqual(await p.open(found()), { ok: false, error: 'UNSUPPORTED_CAPABILITY' });
  // Archived: gone from the floor, but a search finds it and Cindy still opens it. Deleted or hidden, never.
  fake.host.observe.openSession = async (a) => { fake.calls.push(['openSession', a]); return { opened: true }; };
  p.tracker.ingest([row('arch', { title: '茶', status: 'archived' }), row('del', { title: '茶', status: 'deleted' }), row('hid', { title: '茶', status: 'archived', hiddenAt: iso(NOW) })], { projectPaths: new Set() }, NOW);
  fake.calls.length = 0;
  assert.deepEqual(await p.open({ kind: 'session', sessionId: 'arch' }), { ok: false, error: 'ARCHIVED' });
  const [only] = p.searchNames('茶').sessions;
  assert.deepEqual(await p.open(only.target), { ok: true });
  for (const sessionId of ['del', 'hid']) assert.deepEqual(await p.open({ kind: 'session', sessionId, archived: true }), { ok: false, error: 'ARCHIVED' });
  assert.deepEqual(fake.calls, [['openSession', { sessionId: 'arch' }]]);
});

test('a message of an archived conversation opens too', async () => {
  const fake = cindy({ computers: { local: { hits: [{ id: 'm1', sid: 'arch', text: '茶', at: NOW }] } } });
  const { p } = office(fake, { read: [row('arch', { status: 'archived' })] });
  p.tracker.ingest([row('arch', { status: 'archived' })], { projectPaths: new Set() }, NOW);
  const [m] = (await p.searchMessages('茶')).messages;
  assert.equal(m.target.archived, true);
  assert.deepEqual(await p.open(m.target), { ok: true });
});

// ── How the pages ask ────────────────────────────────────────────────────────────────────────

test('from a page on the channel: search and link, answered by their reqId, the arguments checked first', async () => {
  const fake = cindy({ computers: { local: { hits: some(1, 'l') } }, messages: [{ id: 'm1', sessionId: 's1', role: 'user', createdAt: iso(NOW - MIN), clientId: 'c1' }] });
  const { p, posts } = office(fake, { buddies: [{ id: 'b1', name: '茶茶' }], read: [row('s-l')] });
  const ask = async (m) => {
    posts.length = 0;
    p.onMessage(m);
    await turns(20);
    return posts.filter((x) => x.type === 'result');
  };
  const [names] = await ask({ type: 'search', reqId: 'r1', viewId: 'v', q: '茶', scope: 'names' });
  assert.deepEqual([names.reqId, names.ok, keys(names.buddies)], ['r1', true, ['buddy:b1']]);
  const [said] = await ask({ type: 'search', reqId: 'r2', viewId: 'v', q: '下午茶', scope: 'messages' });
  assert.deepEqual([said.reqId, said.ok, said.messages.length], ['r2', true, 1]);
  // Two pages searching at the same time do not end each other's search.
  p.onMessage({ type: 'search', reqId: 'one', viewId: 'v', q: '下午', scope: 'messages' });
  const both = await ask({ type: 'search', reqId: 'two', viewId: 'w', q: '下午茶', scope: 'messages' });
  assert.deepEqual(both.map((r) => [r.reqId, r.ok]), [['one', true], ['two', true]]);
  assert.deepEqual(await ask({ type: 'link', reqId: 'r3', viewId: 'v', target: found() }), [{ type: 'result', reqId: 'r3', ok: true, url: 'cindy://session/s1?message=c1', message: true }]);
  assert.deepEqual(await ask({ type: 'link', reqId: 'r4', target: {} }), [{ type: 'result', reqId: 'r4', ok: false, error: 'INVALID_ARGS' }]);
  for (const bad of [{ q: '' }, { q: 7 }, { scope: 'all' }, { scope: undefined }, { scope: 'messages', cursor: 5 }]) {
    assert.deepEqual(await ask({ type: 'search', reqId: 'r5', q: '茶', scope: 'names', ...bad }), [{ type: 'result', reqId: 'r5', ok: false, error: 'INVALID_ARGS' }]);
  }
  for (const m of [{ type: 'search', q: '茶', scope: 'names' }, { type: 'search', reqId: 'r'.repeat(81), q: '茶', scope: 'names' }, { type: 'link', target: found() }]) assert.deepEqual(await ask(m), [], 'nobody to answer');
  // Even something nobody expected is answered.
  p.summaries = { items: () => { throw new Error('boom'); } };
  assert.deepEqual(await ask({ type: 'search', reqId: 'r6', q: '茶', scope: 'names' }), [{ type: 'result', reqId: 'r6', ok: false, error: 'FAILED' }]);
});

test('office_view: search and link, their arguments checked before anything happens, what an op does not take left out', async () => {
  const good = (args) => {
    const a = viewToolArgs(args);
    assert.equal(a.error, undefined, a.error);
    return a;
  };
  const bad = (args) => assert.ok(viewToolArgs(args).error, JSON.stringify(args));
  const s = { op: 'search', viewId: 'v', q: '茶', scope: 'messages' };
  assert.deepEqual(good({ ...s, extra: 1 }), s);
  assert.deepEqual(good({ ...s, cursor: 'c'.repeat(4000) }), { ...s, cursor: 'c'.repeat(4000) });
  assert.deepEqual(good({ ...s, cursor: null }), s, 'no page before');
  assert.deepEqual(good({ ...s, scope: 'names', cursor: 'x' }), { ...s, scope: 'names', cursor: 'x' });
  assert.deepEqual(good({ ...s, chat: 'dev-2::s1', cursor: '17' }), { ...s, chat: 'dev-2::s1', cursor: '17' }, 'one conversation only');
  for (const chat of ['', 5, null, ['s1'], 'x'.repeat(331)]) bad({ ...s, chat });
  bad({ ...s, scope: 'names', chat: 's1' });
  for (const viewId of [undefined, '', 7, 'v'.repeat(81)]) bad({ ...s, viewId });
  for (const q of [undefined, null, 7, '', '  \n ', ['茶'], '茶'.repeat(401)]) bad({ ...s, q });
  for (const scope of [undefined, '', 'all', 'Names', 5]) bad({ ...s, scope });
  for (const cursor of ['', 5, {}, 'c'.repeat(4001)]) bad({ ...s, cursor });
  assert.ok(searchArgs(null).error && searchArgs([]).error);
  assert.deepEqual(good({ op: 'link', viewId: 'v', target: { any: 1 }, extra: 2 }), { op: 'link', viewId: 'v', target: { any: 1 } });
  bad({ op: 'link', target: found() });
  // Run as the other ops: over what the logic page hands in, the answer as data and as text.
  const seen = [];
  const deps = { search: async (a) => (seen.push(a), { ok: true, q: a.q }), link: async (t) => (seen.push(t), { ok: false, error: 'INVALID_ARGS' }) };
  const out = await runViewTool({ ...s, cursor: 'c' }, deps);
  assert.deepEqual(out.result, { content: [{ type: 'text', text: '{"ok":true,"q":"茶"}' }], structuredContent: { ok: true, q: '茶' } });
  assert.deepEqual((await runViewTool({ op: 'link', viewId: 'v', target: 5 }, deps)).result.structuredContent, { ok: false, error: 'INVALID_ARGS' });
  assert.deepEqual(seen, [{ ...s, cursor: 'c' }, 5]);
  assert.equal((await runViewTool({ ...s, q: '' }, deps)).errorCode, 'INVALID_ARGS');
});

/** The title-bar view's App over a logic page, as Cindy carries office_view (and openLink, when given). */
function viewApp(p, fake, openLink) {
  const asked = [];
  fake.host.send = async (m) => { if (m.type === 'tool-result' && asked.at(-1)) asked.at(-1).done(m); return { ok: true }; };
  return {
    asked,
    callServerTool: async (req, opts) => {
      assert.equal(req.name, VIEW_TOOL);
      const m = await new Promise((done) => {
        asked.push({ args: req.arguments, timeout: opts.timeout, done });
        p.onHostMessage({ type: 'tool-call', tool: VIEW_TOOL, callId: `c${asked.length}`, args: req.arguments });
      });
      return m.ok ? m.result : { isError: true, content: [{ type: 'text', text: `${m.errorCode}: ${m.message}` }] };
    },
    ...(openLink ? { openLink } : {}),
  };
}

test('the title-bar view: search, link and openLink through its bridge', async () => {
  const fake = cindy({ computers: { local: { hits: some(25, 'l') } }, messages: [{ id: 'l3', sessionId: 's-l', role: 'user', createdAt: iso(NOW - 4 * MIN), clientId: 'c3' }] });
  const { p } = office(fake, { buddies: [{ id: 'b1', name: '茶茶' }], read: [row('s-l')] });
  const opened = [];
  let taken = async (a) => { opened.push(a); return {}; };
  const app = viewApp(p, fake, (a) => taken(a));
  const b = new AppBridge(app, () => {}, () => {}, { viewId: 'bar' });
  const names = await b.request('search', { q: '茶', scope: 'names' });
  assert.deepEqual([names.ok, keys(names.buddies)], [true, ['buddy:b1']]);
  assert.deepEqual([app.asked[0].args, app.asked[0].timeout], [{ op: 'search', viewId: 'bar', q: '茶', scope: 'names' }, 15000]);
  const first = await b.request('search', { q: '下午茶', scope: 'messages' });
  const second = await b.request('search', { q: '下午茶', scope: 'messages', cursor: first.next });
  assert.deepEqual([first.messages.length, second.messages.length, second.next], [20, 5, null]);
  assert.deepEqual([app.asked[1].args, app.asked[1].timeout], [{ op: 'search', viewId: 'bar', q: '下午茶', scope: 'messages' }, SEARCH_TIMEOUT_MS], 'no cursor for the first page');
  assert.equal(app.asked[2].args.cursor, first.next);
  await b.request('search', { q: '下午茶', scope: 'messages' }, 9000);
  assert.equal(app.asked[3].timeout, 9000, 'or as long as the page says');
  const link = await b.request('link', { target: first.messages[3].target });
  assert.deepEqual([link, app.asked[4].timeout], [{ ok: true, url: 'cindy://session/s-l?message=c3', message: true }, 15000]);
  await b.request('search', { q: '', scope: 'names', days: 3, timeline: true, stageSession: 's-l', chats: ['s-l'] });
  assert.deepEqual(app.asked.at(-1).args, { op: 'search', viewId: 'bar', q: '', scope: 'names', days: 3, timeline: true, stageSession: 's-l', chats: ['s-l'] }, 'all of it is passed on');
  const one = await b.request('search', { q: '下午茶', scope: 'messages', chat: 's-l', days: 7 });
  assert.deepEqual([one.ok, one.messages.length, app.asked.at(-1).args], [true, 20, { op: 'search', viewId: 'bar', q: '下午茶', scope: 'messages', days: 7, chat: 's-l' }]);
  assert.deepEqual(await b.request('search', { q: '', scope: 'names' }), { ok: false, error: 'INVALID_ARGS' });
  assert.deepEqual(await b.request('link', {}), { ok: false, error: 'INVALID_ARGS' });
  // The call itself failing is said in the same few words (the other requests keep their own code).
  for (const [message, error] of [['Request timed out', 'TIMEOUT'], ['MCP_APP_REQUEST_FAILED', 'FAILED'], ['gone', 'FAILED']]) {
    const down = new AppBridge({ callServerTool: async () => { throw new Error(message); } }, () => {}, () => {});
    assert.deepEqual(await down.request('search', { q: '茶', scope: 'messages' }), { ok: false, error });
    assert.deepEqual(await down.request('link', { target: found() }), { ok: false, error });
    assert.equal((await down.request('open', { target: found() })).error, error === 'FAILED' ? (message === 'gone' ? 'TOOL_FAILED' : message) : error);
  }
  // openLink: Cindy took it or not; never anything but a conversation, and never a throw.
  assert.equal(await b.openLink(link.url), true);
  assert.deepEqual(opened, [{ url: link.url }]);
  for (const url of ['https://example.com', 'cindy://settings-link/x', 'cindy://session/', 'cindy://session/a b', 'cindy://session/a#b', 'cindy://session/a/b', 'cindy://session/a?x=1 2', 'javascript:alert(1)', `cindy://session/${'x'.repeat(8200)}`, ' cindy://session/a', '', null, 5, undefined]) assert.equal(await b.openLink(url), false, String(url).slice(0, 40));
  assert.equal(opened.length, 1, 'nothing else was handed to Cindy');
  // And Cindy's page of plugins, where the model for the summaries is picked; no other page of its settings.
  assert.equal(await b.openLink('cindy://settings-link/ghosts?device=Ab_1-2'), true);
  assert.equal(opened.length, 2);
  for (const url of ['cindy://settings-link/ghosts', 'cindy://settings-link/ghosts?device=', 'cindy://settings-link/ghosts?device=a&query=x', 'cindy://settings-link/ghosts?query=x', 'cindy://settings-link/billing?device=a', 'cindy://settings-link/ghosts/x?device=a', 'cindy://settings-link/ghosts?device=a#b']) assert.equal(await b.openLink(url), false, url);
  assert.equal(opened.length, 2);
  taken = async () => ({ isError: true });
  assert.equal(await b.openLink(link.url), false);
  taken = async () => { throw new Error('MCP_APP_LINK_OPEN_FAILED'); };
  assert.equal(await b.openLink(link.url), false);
  assert.equal(await new AppBridge(viewApp(p, fake), () => {}, () => {}).openLink(link.url), false, 'an App without it');
  assert.equal(await new AppBridge(null, () => {}, () => {}).openLink(link.url), false);
});

test('nothing of a search is stored or written to a log', async () => {
  const fetched = [];
  const fetchFn = async (url, init) => { fetched.push([url, init && init.method]); return { ok: true, status: 200, json: async () => ({}) }; };
  const fake = cindy({ computers: { local: { hits: some(25, 'l') }, 'dev-2': { name: '旧笔记本', hits: [] } }, messages: [] });
  const { p } = office(fake, { fetch: fetchFn, read: [row('s-l', { title: '下午茶' })] });
  const said = [];
  const real = {};
  for (const k of ['log', 'info', 'warn', 'error', 'debug']) {
    real[k] = console[k];
    console[k] = (...a) => said.push(a);
  }
  try {
    p.searchNames('下午茶');
    const r = await p.searchMessages('下午茶');
    await p.searchMessages('下午茶', r.next);
    await p.messageLink(r.messages[0].target);
    await p.open(r.messages[0].target);
    fake.computers.local = undefined; // the fake breaks
    assert.deepEqual(await p.searchMessages('下午茶'), { ok: false, error: 'FAILED' });
  } finally {
    Object.assign(console, real);
  }
  assert.deepEqual([fetched, said], [[], []]);
  // What the page still has of them in memory: no words, no text.
  const left = JSON.stringify([[...p.searching], [...p.searchLines.keys()], [...p.links.keys()], [...p.devices.values()]]);
  assert.ok(!left.includes('下午茶'), left);
});

test('a blank timeline is local, paged by real message time across chats, scoped and searchable down to each stage', async () => {
  const rows = Array.from({ length: 63 }, (_, i) => ({
    id: i % 2 ? 'a' : 'b', at: NOW, summary: '内容 ' + i, stageTitle: '阶段' + i + '完', keywords: ['回忆' + i + '项'],
    anchor: { id: 'm' + i, role: 'user', at: NOW - i * 60 * MIN },
  }));
  const fake = cindy({ messages: rows.map((r) => ({
    sessionId: r.id, id: r.anchor.id, role: 'user', createdAt: iso(r.anchor.at), clientId: 'link-' + r.anchor.id,
  })) });
  const { p } = office(fake, { read: [row('a', { title: '甲', lastActivityAt: iso(NOW - MIN) }), row('b', { title: '乙', lastActivityAt: iso(NOW - 5 * MIN) })] });
  p.summaries = { items: () => rows.slice().reverse() };
  const base = { scope: 'names', q: '', timeline: true, days: 7 };
  const first = await p.search(base);
  assert.equal(first.sessions.length, 0);
  assert.ok(first.nextNames);
  const next = await p.search({ ...base, cursor: first.nextNames });
  const stages = [...first.summaries, ...next.summaries];
  assert.deepEqual(stages.map((r) => r.at), rows.map((r) => r.anchor.at));
  assert.equal(new Set(keys(stages)).size, 63);
  assert.equal((await p.search({ ...base, days: 1, cursor: first.nextNames })).error, 'INVALID_ARGS');
  const today = await p.search({ ...base, days: 1 });
  assert.ok(today.summaries.every((r) => new Date(r.at).toDateString() === new Date(NOW).toDateString()));
  const scoped = await p.search({ ...base, stageSession: 'b' });
  assert.equal(scoped.summaries.length, 32);
  assert.ok(scoped.summaries.every((r) => r.target.sessionId === 'b'));
  assert.ok(!fake.calls.length, 'no message search or model call to browse');
  for (const [i, r] of stages.entries()) {
    for (const q of ['阶段' + i + '完', '回忆' + i + '项']) {
      const found = await p.search({ ...base, q });
      assert.deepEqual(keys(found.summaries), [r.key]);
    }
    assert.deepEqual(await p.messageLink(r.target), {
      ok: true, message: true, url: 'cindy://session/' + r.target.sessionId + '?message=link-m' + i,
    });
  }
});

test('only the index accepts empty queries and individual conversation filters', () => {
  const good = { op: 'search', viewId: 'v', scope: 'names', q: '', days: 0, timeline: true, stageSession: 'a', chats: ['a', 'b'] };
  assert.deepEqual(viewToolArgs(good), good);
  assert.ok(viewToolArgs({ op: 'search', viewId: 'v', scope: 'messages', q: '茶', chats: ['a'] }).error, 'the messages say it of their own');
  for (const bad of [{ days: -1 }, { days: '7' }, { scope: 'messages' }, { timeline: 'true' }, { timeline: false }, { stageSession: 'x::a' }, { chats: 'a' }, { chats: [''] }, { chats: [5] }, { chats: ['x'.repeat(201)] }, { chats: Array(41).fill('a') }]) {
    assert.ok(viewToolArgs({ ...good, ...bad }).error, JSON.stringify(bad));
  }
});
