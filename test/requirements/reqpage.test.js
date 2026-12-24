// The requirements' page over the real logic page (src/logic.js) and a made-up Cindy (test/helpers/targets.js): what one is written, handed out and
// accepted with goes all the way and back, over the channel of the plugin's pages and through the tool of the title-bar view. And the stand-in that
// the other tests of the page have for the logic page answers as the real one does.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LogicPage } from '../../src/logic.js';
import { AppBridge } from '../../src/host/apphost.js';
import { REST_MS } from '../../src/requirements/requirements.js';
import { fakeCindy } from '../helpers/targets.js';
import { bySession } from '../helpers/chatrows.js';
import { kvStore, logicPage, reqOffice, settle, stored } from '../helpers/reqoffice.js';

const MIN = 60000;
const NOW = Date.parse('2026-12-24T09:00:00Z');
const iso = (ms) => new Date(ms).toISOString();
const tool = (obj) => ({ content: [{ type: 'text', text: JSON.stringify(obj) }] });

/** The logic page with a view open, on the clock of the test: a buddy, a project with a task, and what is in `kv`. */
function logicOn(kv, { targets = true } = {}) {
  const clock = { get now() { return Date.now(); } };
  const cindy = fakeCindy({ clock, buddies: { b1: 'main-1' }, tasks: ['t1'], projects: { '/code/kite': 'kite-tracker' } });
  const files = new Map(), posts = [], results = new Map();
  const s = { cindy, files, buddy: { status: 'idle', lastReplyAt: 0 }, task: { status: 'done', lastActivityAt: Date.now() - 5 * MIN }, opened: [] };
  cindy.say('t1', bySession(Date.now() - 60 * MIN, '量线', '', ''));
  const row = (id, title, more = {}) => {
    const said = cindy.rows.get(id) || [];
    return { id, title, status: 'active', source: 'desktop', messageCount: said.length, createdAt: iso(NOW - 60 * MIN), lastActivityAt: said.length ? said.at(-1).createdAt : iso(NOW - 60 * MIN), ...more };
  };
  const inKite = { workspaceKind: 'project', workingDir: '/code/kite' };
  const host = {
    ...(targets ? { targets: cindy.targets } : {}), tasks: cindy.tasks,
    companions: { list: async () => ({ observedAt: Date.now(), companions: [{ id: 'b1', name: '小葵', home: { isSelf: true, online: true, deviceName: 'Mac' }, activity: { phase: 'idle' }, interactions: [], ...s.buddy }] }) },
    observe: { projectTasks: async () => ({ tasks: [{ id: 't1', title: '风筝线长度计算', ...s.task }, ...s.opened.map((id) => ({ id, title: '量风速', status: 'done', lastActivityAt: Date.parse(cindy.rows.get(id)[0].createdAt) }))] }) },
    host: { call: async (_, name, args) => {
      if (name === 'list_sessions') return tool({ ok: true, hasMore: false, sessions: [row('main-1', '主对话', { workspaceKind: 'dialogue', companion: { id: 'b1', role: 'canonical' } }), row('t1', '风筝线长度计算', inKite), ...s.opened.map((id) => row(id, '量风速', inKite))] });
      if (name === 'get_task_digest') return tool({ ok: true, phase: 'finished', elapsed_minutes: 1, idle_minutes: 1 });
      if (name === 'get_chat_history' && args.roles[0] === 'user') return tool({ ok: true, ...(await cindy.history(args)) });
      return tool({ ok: true, messages: [], devices: [] });
    } },
    send: async (m) => {
      if (m.type === 'tool-result') results.set(m.callId, m);
      if (m.type !== 'fs-request') return { ok: true };
      if (m.op === 'write') files.set(m.path, m.content);
      return files.has(m.path) ? { ok: true, content: files.get(m.path) } : { ok: false, errorCode: 'NOT_FOUND' };
    },
    onHostMessage: () => {},
  };
  const fetch = async (url, init) => (url === '/kv' ? kv.fetch(url, init) : { ok: true, status: 200, json: async () => (url === '/app-context' ? { context: { uiLocale: 'zh-CN' } } : { models: [] }) });
  const p = s.logic = new LogicPage(host, { postMessage: (m) => posts.push(m) }, { now: () => clock.now, setTimeout: () => 0, clearTimeout: () => {}, fetch, locks: kv.locks });
  p.running = true;
  p.pump = () => {}; // it looks around when it is told to (`poll`)
  p.groupChats.avail = false;
  p.views.set('window', { visible: true, lastSeen: Date.now() });
  /** The page's side of the channel (host/apphost.js, app.js Bridge). */
  s.bridge = { viewId: 'window', request: async (type, payload) => {
    const reqId = `r${posts.length}-${Math.random()}`;
    p.onMessage({ type, reqId, viewId: 'window', ...payload });
    for (let i = 0; i < 200; i++) {
      const m = posts.find((x) => x.reqId === reqId);
      if (m) return Object.fromEntries(Object.entries(m).filter(([k]) => k !== 'type' && k !== 'reqId'));
      await new Promise((r) => setImmediate(r));
    }
    return { ok: false, error: 'TIMEOUT' };
  } };
  /** The same for the title-bar view, whose page calls a tool (host/apphost.js AppBridge). */
  s.viewBridge = (onSnapshot) => new AppBridge({ callServerTool: async ({ name, arguments: args }) => {
    const callId = `c${results.size}-${Math.random()}`;
    await p.onToolCall({ tool: name, callId, args });
    const { result, errorCode, message } = results.get(callId);
    return result || { isError: true, content: [{ type: 'text', text: `${errorCode}: ${message}` }] };
  } }, onSnapshot, () => {}, { viewId: 'window', isVisible: () => true, setTimeout: () => 0, clearTimeout: () => {} });
  s.poll = async () => {
    await p.refreshCompanions();
    await p.pollTasks();
    await p.pollSessions(true);
    return p.snapshot();
  };
  return s;
}

/** The page over it, by one `way` or the other: `look()` has the logic page look around, and the page get what it found. */
async function office(t, { list = [], targets = true, way = 'channel' } = {}) {
  t.mock.timers.enable({ apis: ['Date'], now: NOW });
  const v = await reqOffice({ list });
  const s = logicOn(v.kv, { targets });
  v.app.bridge = way === 'tool' ? s.viewBridge((snapshot) => v.app._onLive(snapshot)) : s.bridge;
  v.look = async (ms = 0) => {
    t.mock.timers.tick(ms);
    v.app._onLive(await s.poll());
    await settle(30);
  };
  await v.look(); // the projects are found in the conversations
  await v.look();
  return { ...v, ...s, to: (id) => v.card(id).querySelectorAll('.req-to').map((x) => x.querySelector('.req-state').textContent), members: (id) => v.card(id).querySelectorAll('.req-member-title').map((x) => x.textContent) };
}

const WAYS = ['channel', 'tool'];

for (const way of WAYS) test(`made in the page and handed out: read, answered, what was opened for it in it, waiting, accepted; and on once more (${way})`, async (t) => {
  const v = await office(t, { way });
  const { $, app, click, ctl, write, item, card, cindy, kv } = v;
  app.bench.open('reqs', { act: 'new' });
  write(ctl($('reqNew'), 'form-name'), '风筝节');
  write(ctl($('reqNew'), 'form-text'), '放三天');
  click(ctl($('reqNew'), 'who'));
  click(item('to', { to: 'buddy:b1' }));
  click(ctl($('reqNew'), 'create'));
  await settle(60);
  const [{ id }] = app.reqs;
  assert.deepEqual([cindy.sent().map((a) => a.target), cindy.sent()[0].text.split('\n\n').slice(0, 2)], [[{ kind: 'bot', id: 'b1' }], ['【需求】风筝节', '放三天']]);
  assert.deepEqual([v.to(id), kv.value.requirements[0].since], [['还没看到'], NOW]);
  // They read it, and open a task for it.
  v.buddy.status = 'running';
  v.opened.push('n1');
  cindy.say('n1', bySession(NOW + 1000, `量一下风速\n${cindy.sent()[0].text.split('\n').at(-1)}`, 'main-1', 'b1'));
  await v.look(MIN);
  assert.deepEqual(v.to(id), ['在忙']);
  await v.look(MIN);
  await v.look(MIN);
  assert.deepEqual(v.members(id), ['量风速']);
  Object.assign(v.buddy, { status: 'idle', lastReplyAt: Date.now() });
  await v.look();
  assert.match(v.to(id)[0], /^做完 · /);
  assert.equal(app.reqView.state.get(id), 'open', 'it has to rest first');
  await v.look(REST_MS + MIN);
  await app._reqsSaved();
  assert.deepEqual([v.ids('reqReview'), kv.value.requirements[0].reviewAt > 0], [[id], true]);
  click(ctl(card(id), 'accept'));
  await app._reqsSaved();
  assert.deepEqual([v.ids('reqDoneList'), kv.value.requirements[0].doneAt > 0], [[id], true]);
  // Not done after all: to whoever had it, who has its text already.
  click(ctl(card(id), 'again'));
  assert.equal(ctl(card(id), 'who').textContent, '小葵');
  write(ctl(card(id), 'say'), '周日也放');
  click(ctl(card(id), 'go'));
  await settle(60);
  assert.deepEqual([v.ids('reqList'), cindy.sent().at(-1).text.split('\n\n').slice(0, 2)], [[id], ['【需求】风筝节 · 继续做', '周日也放']]);
  app.bench.close();
});

test('made and handed out in one press while the storage takes its time: it goes once the list is written, or the logic page would not know it', async (t) => {
  const v = await office(t);
  const { $, app, click, ctl, write, item, card, cindy, kv } = v;
  app.bench.open('reqs', { act: 'new' });
  write(ctl($('reqNew'), 'form-name'), '风筝节');
  click(ctl($('reqNew'), 'who'));
  click(item('to', { to: 'buddy:b1' }));
  kv.hold = true;
  click(ctl($('reqNew'), 'create'));
  await settle(30);
  const [{ id }] = app.reqs;
  assert.deepEqual([kv.value.requirements, cindy.sent().length, ctl(card(id), 'go').textContent], [[], 0, '正在发…']);
  kv.release();
  await settle(60);
  assert.deepEqual([kv.value.requirements.length, cindy.sent().length, v.to(id), ctl(card(id), 'say')], [1, 1, ['还没看到'], null]);
  app.bench.close();
});

for (const way of WAYS) test(`to a conversation, which goes in; what Cindy refuses is told by what can be done, and goes out once when it is sent again (${way})`, async (t) => {
  const v = await office(t, { way, list: [{ ...stored('aaaa1111', '风筝节'), createdAt: NOW - MIN }] });
  const { app, click, ctl, item, card, cindy } = v;
  app.bench.open('reqs');
  await settle(30);
  click(ctl(card('aaaa1111'), 'send'));
  click(item('who-tab', { tab: 'chat' }));
  click(item('to', { to: 'chat:task:t1' }));
  cindy.fail = { code: 'TARGET_UNAVAILABLE', at: 'first' };
  click(ctl(card('aaaa1111'), 'go'));
  await settle(60);
  assert.deepEqual([card('aaaa1111').querySelector('.req-form-error').textContent, v.to('aaaa1111'), v.members('aaaa1111')], ['对方现在收不到，换一个试试', ['没发出去'], []]);
  click(ctl(card('aaaa1111'), 'go'));
  await settle(60);
  assert.deepEqual([v.to('aaaa1111'), v.members('aaaa1111'), cindy.rows.get('t1').length], [[], ['风筝线长度计算'], 2]);
  assert.equal(card('aaaa1111').querySelector('.req-state').textContent, '还没看到');
  // Taken out by hand it does not come back by itself.
  click(ctl(card('aaaa1111'), 'out', 'task:t1'));
  await app._reqsSaved();
  await v.look(MIN);
  await v.look(MIN);
  assert.deepEqual([v.members('aaaa1111'), v.kv.value.requirements[0].out?.length], [[], 1]);
  app.bench.close();
});

test('a Cindy that sends nothing for a plugin: written all the same', async (t) => {
  const v = await office(t, { list: [{ ...stored('aaaa1111', '风筝节'), createdAt: NOW - MIN }], targets: false });
  const { $, app, click, ctl, write, card, files } = v;
  app.bench.open('reqs');
  await settle(30);
  click(ctl(card('aaaa1111'), 'send'));
  assert.equal($('reqNote').textContent, '这个 Cindy 还不能替插件发消息，更新以后就能派。内容可以先写着');
  click(card('aaaa1111').querySelector('.req-text'));
  write(ctl(card('aaaa1111'), 'form-text'), '放三天');
  click(ctl(card('aaaa1111'), 'save'));
  await settle(60);
  assert.equal(JSON.parse([...files.values()].find((x) => x.includes('放三天'))).items.aaaa1111.text, '放三天');
  app.bench.close();
});

test('the stand-in for the logic page answers in the shapes of the real one', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOW });
  const list = [{ ...stored('aaaa1111', '风筝节'), createdAt: NOW - MIN }];
  const fake = logicPage(kvStore({ requirements: list }));
  const real = logicOn(kvStore({ requirements: list }));
  await real.poll();
  const shape = (x) => (Array.isArray(x) ? x.map(shape) : x && typeof x === 'object' ? Object.fromEntries(Object.keys(x).sort().map((k) => [k, shape(x[k])])) : typeof x);
  const same = async (type, payload = {}) => {
    const [a, b] = [await fake.bridge.request(type, payload), await real.bridge.request(type, payload)];
    assert.deepEqual(shape(a), shape(b), `${type} ${JSON.stringify(payload)}`);
  };
  const to = [{ kind: 'buddy', companionId: 'b1' }, { kind: 'chat', entity: 'task:t1' }, { kind: 'new', project: '/code/kite' }, { kind: 'group', companionId: 'b1', group: { key: 'ga', name: '风筝群' } }];
  await same('req-info');
  await same('req-text', { id: 'aaaa1111', text: '放三天' });
  for (const x of to) await same('req-send', { id: 'aaaa1111', name: '风筝节', say: '', to: x, again: false, known: false, issue: '' });
  await same('req-start', { set: 'permission', permission: 'auto' });
  fake.fail = 'TARGET_UNAVAILABLE';
  real.cindy.fail = { code: 'TARGET_UNAVAILABLE', at: 'first' };
  await same('req-send', { id: 'aaaa1111', name: '风筝节', say: '', to: to[0], again: true, known: true, issue: '' });
  // All of it, but for the entity of a new conversation, which only Cindy knows.
  const [a, b] = await Promise.all([fake, real].map((x) => x.bridge.request('req-info', {})));
  delete b.items.aaaa1111.sends.find((s) => s.kind === 'new')?.entity;
  assert.deepEqual(shape(a), shape(b));
});
