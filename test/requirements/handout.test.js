// Handing a requirement out (src/requirements/handout.js): what each kind of place is sent, that nothing is ever sent twice whatever fails
// on the way, and how it is known afterwards that it was read and answered.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FOLLOW_MS, Handouts, POST_MS, handoutTo, startWith } from '../../src/requirements/handout.js';
import { ReqBook } from '../../src/requirements/book.js';
import { REQ_MAX, reqMemberKey } from '../../src/requirements/requirements.js';
import { reqMark } from '../../src/requirements/message.js';
import { fakeCindy } from '../helpers/targets.js';
import { bySession, inGroup } from '../helpers/chatrows.js';

const SEC = 1000;
const MIN = 60 * SEC;
const NOW = Date.parse('2026-12-24T09:00:00Z');
const ID = 'swq1kab9z0';
const TRIP = { key: 'g1abc', name: '春游' };
const BUDDY = { kind: 'buddy', companionId: 'bot-a' };
const GROUP = { kind: 'group', companionId: 'bot-a', group: TRIP };

/** Everything a hand-out needs, over a made-up Cindy: a requirement with a text, two buddies, a conversation and a project. */
async function setup({ q = {}, open = 0, start = { route: null, name: '', permission: 'ask' }, lang = 'zh', ...cindyOver } = {}) {
  const clock = { now: NOW };
  const cindy = fakeCindy({ clock, buddies: { 'bot-a': 'main-a', 'bot-b': 'main-b' }, tasks: ['t1'], projects: { '/p/app': 'app' }, ...cindyOver });
  const filler = Array.from({ length: open }, (_, i) => ({ id: `fill${String(i).padStart(4, '0')}`, name: `别的 ${i}`, color: 'teal', members: [], createdAt: 1 }));
  const s = { clock, cindy, kv: { requirements: [...filler, { id: ID, name: '订单导出支持筛选', color: 'teal', members: [], createdAt: NOW - 60 * MIN, ...q }] }, file: null, keys: 0, told: [], buddies: { 'bot-a': { rests: true, at: NOW - 60 * MIN } }, talks: {}, lanes: [], lanesRead: [] };
  s.book = new ReqBook({
    fetchFn: async (_url, init) => {
      if (init?.method === 'PUT') { if (s.kvFails) throw new Error('offline'); s.kv = JSON.parse(init.body); }
      return { ok: true, status: 200, json: async () => structuredClone(s.kv) };
    },
    file: { read: async () => s.file, write: async (d) => { if (s.fileFails) throw Object.assign(new Error('x'), { code: 'STORE_FAILED' }); s.file = structuredClone(d); } },
    now: () => clock.now,
  });
  s.run = () => new Handouts({
    host: cindy, book: s.book, history: cindy.history, start: async () => start, lang: async () => lang, now: () => clock.now, key: () => `key-${++s.keys}`,
    buddy: (id) => s.buddies[id] || null, talk: (id) => ({ mark: String((cindy.rows.get(id) || []).length), at: 0, rests: undefined, ...s.talks[id] }),
    lanes: () => s.lanes, laneRead: (id) => s.lanesRead.push(id), given: (x) => s.told.push(x),
  });
  s.h = s.run();
  await s.book.edit(ID, () => ({ text: '按日期和状态筛选。' }));
  s.sends = async () => (await s.book.info()).get(ID).sends;
  s.card = () => s.kv.requirements.find((x) => x.id === ID);
  /** The clock moved on, and what is due looked after; returns the last hand-out as it is then. */
  s.at = async (ms, budget = 9) => { clock.now = NOW + ms; s.used = await s.h.follow(budget); return (await s.sends()).at(-1); };
  return s;
}
const send = (s, to, over = {}) => s.h.send({ id: ID, to, ...over });
const lines = (text) => text.split('\n').filter(Boolean);

test('to a buddy: the text with its number as the owner\'s request, how to hand it in folded away; from then on the requirement goes on', async () => {
  const s = await setup({ q: { reviewAt: NOW - MIN } });
  assert.deepEqual(await send(s, BUDDY, { say: '周五前要。', issue: 'LAB-12' }), { ok: true });
  assert.deepEqual(s.cindy.calls.slice(0, 2).map(([n]) => n), ['resolve', 'send'], 'whether they are there is asked first');
  const [a] = s.cindy.sent();
  assert.deepEqual([a.target, a.requestKey, 'route' in a, 'permissionMode' in a, 'title' in a], [{ kind: 'bot', id: 'bot-a' }, 'key-1', false, false, false]);
  assert.deepEqual(lines(a.text), ['【需求】订单导出支持筛选', '按日期和状态筛选。', '周五前要。', 'Multica 任务：LAB-12', reqMark(ID)]);
  assert.match(a.context, /requirement_update/);
  assert.doesNotMatch(a.text, /requirement_|ghost_call/);
  assert.deepEqual(await s.sends(), [{ key: 'key-1', kind: 'buddy', at: NOW, companionId: 'bot-a', sessionId: 'main-a' }]);
  assert.deepEqual([s.card().since, s.card().reviewAt, s.card().members], [NOW, undefined, []], 'a buddy\'s own conversation is not in it');
  assert.deepEqual(s.told, [{ kind: 'buddy', sessionId: 'main-a' }]);
});

test('to a conversation, and to a new one in a project: each goes into the requirement; the new one has its name, the model and the permission chosen', async () => {
  const route = { agentKind: 'cc', providerId: 'p1', model: 'm1', effort: '', fastMode: false };
  const s = await setup({ start: { route, name: 'M 1', permission: 'auto' }, lang: 'en' });
  assert.deepEqual(await send(s, { kind: 'chat', entity: 'task:t1' }, { again: true, known: true, say: 'One more thing.' }), { ok: true });
  assert.deepEqual(await send(s, { kind: 'new', project: '/p/app' }), { ok: true });
  const [chat, fresh] = s.cindy.sent();
  assert.deepEqual([chat.target, 'route' in chat], [{ kind: 'task', id: 't1' }, false], 'what is there keeps its own model');
  assert.deepEqual(lines(chat.text), ['[Requirement] 订单导出支持筛选: more to do', 'One more thing.', reqMark(ID, 'en')], 'the text they have had is not sent again');
  assert.deepEqual([fresh.target, fresh.title, fresh.route, fresh.permissionMode], [{ kind: 'project', id: '/p/app' }, '订单导出支持筛选', route, 'auto']);
  assert.deepEqual((await s.sends()).map((x) => [x.kind, x.entity, x.project, x.sessionId, x.again]), [['chat', 'task:t1', undefined, 't1', true], ['new', 'task:new-1', 'app', 'new-1', undefined]]);
  assert.deepEqual(s.card().members, ['task:t1', 'task:new-1'].map(reqMemberKey));
  // No model chosen: Cindy's own. An older Cindy is not told what it does not know of, and nothing is lost for that.
  const old = await setup({ caps: {}, older: true });
  await send(old, { kind: 'new', project: '/p/app' });
  const [plain] = old.cindy.sent();
  assert.deepEqual(['route' in plain, 'permissionMode' in plain, 'context' in plain, plain.text.includes('requirement_update')], [false, false, false, true]);
});

test('into a group chat: the buddy asked there is to post it in the owner\'s name, as it is; how, is folded away', async () => {
  const s = await setup();
  assert.deepEqual(await send(s, GROUP, { say: '先看列表页。' }), { ok: true });
  const [a] = s.cindy.sent();
  assert.deepEqual(a.target, { kind: 'bot', id: 'bot-a' });
  const [, posted] = a.text.split('\n———\n').map(lines);
  assert.deepEqual(posted.slice(0, 4), ['【需求】订单导出支持筛选', '按日期和状态筛选。', '先看列表页。', reqMark(ID)]);
  assert.ok(a.text.includes('「春游」') && a.context.includes('send_group_message') && !posted.join().includes('send_group_message'));
  // What was added stays until it is seen there: it may have to be posted once more.
  assert.deepEqual(await s.sends(), [{ key: 'key-1', kind: 'group', at: NOW, companionId: 'bot-a', group: TRIP, sessionId: 'main-a', say: '先看列表页。' }]);
});

test('what was added is kept as long as it may have to go again, and no longer', async () => {
  const s = await setup();
  s.cindy.fail = { code: 'TARGET_UNAVAILABLE', at: 'first' };
  await send(s, BUDDY, { say: ' 周五前要。\n' });
  assert.deepEqual([(await s.sends())[0].error, (await s.sends())[0].say], ['TARGET_UNAVAILABLE', '周五前要。']);
  await send(s, BUDDY, { say: '周五前要。' });
  assert.deepEqual([(await s.sends()).length, 'say' in (await s.sends())[0]], [1, false], 'it is in the conversation');
  // In a group chat: once it is read there.
  await send(s, GROUP, { say: '先看列表页。' });
  s.lanes = ['lane-1'];
  s.cindy.say('lane-1', inGroup(NOW + MIN, reqMark(ID)));
  s.talks['lane-1'] = { mark: 'new' };
  const seen = await s.at(2 * MIN);
  assert.deepEqual([seen.seenAt, 'say' in seen], [NOW + MIN, false]);
});

test('to a piece of a group chat\'s only what the owner says goes out: posted in the group by the buddy who is asked, or said in its conversation as it is', async () => {
  const s = await setup();
  const card = 'grp-' + TRIP.key, key = reqMemberKey('task:t1');
  const CHAT = { kind: 'chat', entity: 'task:t1' };
  const speak = (over = {}) => s.h.send({ id: `${card}/${key}`, to: GROUP, name: '订大巴', again: true, ...over });
  assert.deepEqual(await speak({ say: ' 改到周日。\n' }), { ok: true });
  const [a] = s.cindy.sent();
  assert.deepEqual([a.target, a.text.split('———\n')[1].split('\n———')[0]], [{ kind: 'bot', id: 'bot-a' }, '改到周日。'], 'no number, nothing about handing in');
  assert.ok(a.context.includes('send_group_message') && !/requirement_/.test(a.text + a.context));
  assert.deepEqual([s.kv.requirements.at(-1), Object.keys(s.file.items).filter((k) => k.startsWith('grp-'))], [{ id: card, members: [], pieces: { [key]: { since: NOW } } }, []]);
  assert.deepEqual(await speak({ say: '座位多要两个', to: CHAT }), { ok: true });
  const said = s.cindy.sent().at(-1);
  assert.deepEqual([said.target, said.text, said.context], [{ kind: 'task', id: 't1' }, '座位多要两个', undefined]);
  // Nothing to say, not to that group or conversation, or a group chat as a whole.
  for (const over of [{ say: ' \n' }, { say: 'x', to: BUDDY }, { say: 'x', to: { ...GROUP, group: { key: 'g2', name: '春游' } } }, { say: 'x', to: { ...CHAT, entity: 'task:t2' } }]) assert.deepEqual(await speak(over), { ok: false, error: 'INVALID_ARGS' });
  assert.deepEqual(await speak({ say: 'x', id: card }), { ok: false, error: 'NOT_FOUND' });
  assert.equal(s.cindy.sent().length, 2);
  // Not taken, or nobody knows: said as it is, and the card stays. Every press is a request of its own.
  const stands = () => s.kv.requirements.at(-1).pieces[key].since;
  s.clock.now += MIN;
  for (const [fail, error] of [[{ code: 'TASK_BUSY', at: 'first' }, 'TASK_BUSY'], [{ code: 'TIMEOUT', at: 'kept' }, 'DELIVERY_UNCERTAIN']]) {
    s.cindy.fail = fail;
    assert.deepEqual([await speak({ say: '改到周日' }), stands()], [{ ok: false, error }, NOW]);
  }
  s.cindy.fail = null;
  s.kvFails = true;
  assert.deepEqual(await speak({ say: '改到周日' }), { ok: true }, 'said, though the list cannot be written');
  s.kvFails = false;
  assert.deepEqual(await speak({ say: '再晚一周' }), { ok: true });
  assert.deepEqual([stands(), new Set(s.cindy.sent().map((x) => x.requestKey)).size], [NOW + MIN, 6]);
});

test('whom to, checked: only what can be one is taken', () => {
  for (const to of [BUDDY, GROUP, { kind: 'chat', entity: 'session:x1' }, { kind: 'new', project: '/p' }]) assert.deepEqual(handoutTo({ ...to, more: 1 }), to);
  const odd = [null, 'bot-a', {}, { kind: 'buddy' }, { kind: 'buddy', companionId: 7 }, { kind: 'group', companionId: 'b' }, { kind: 'group', companionId: 'b', group: { key: 'room-1', name: 'x' } },
    { kind: 'group', companionId: 'b', group: { key: 'g1', name: ' ' } }, { kind: 'chat', entity: 'companion:bot-a' }, { kind: 'chat', entity: 'task:a b' }, { kind: 'new', project: '' }, { kind: 'mail', companionId: 'b' }];
  for (const to of odd) assert.equal(handoutTo(to), null, JSON.stringify(to));
});

test('not sent at all: the requirement is gone, no room to take a finished one up again, nobody there, a Cindy that cannot; nothing is noted either', async () => {
  const s = await setup();
  assert.deepEqual(await s.h.send({ id: 'gone0000', to: BUDDY }), { ok: false, error: 'NOT_FOUND' });
  assert.deepEqual(await send(s, { kind: 'buddy' }), { ok: false, error: 'INVALID_ARGS' });
  for (const to of [{ kind: 'buddy', companionId: 'bot-far' }, { kind: 'chat', entity: 'session:mac-2::t9' }, { kind: 'new', project: '/gone' }]) assert.deepEqual(await send(s, to), { ok: false, error: 'TARGET_UNAVAILABLE' }, 'as Cindy says');
  const full = await setup({ q: { doneAt: NOW - MIN }, open: REQ_MAX });
  assert.deepEqual(await send(full, BUDDY), { ok: false, error: 'FULL' });
  const mute = await setup();
  mute.cindy.targets.resolve = async () => { throw new Error('no code'); };
  assert.deepEqual(await send(mute, BUDDY), { ok: false, error: 'HOST_NOT_READY' });
  assert.deepEqual([...s.cindy.sent(), ...full.cindy.sent(), ...mute.cindy.sent(), ...(await s.sends())], []);
  const { targets: _, ...without } = s.cindy;
  s.cindy = without;
  s.h = new Handouts({ ...s.h, host: without });
  assert.deepEqual(await send(s, BUDDY), { ok: false, error: 'UNSUPPORTED_CAPABILITY' });
});

test('a project\'s folder is found the way Cindy writes it: with the other slash and in other letters on Windows', async () => {
  const s = await setup({ projects: { 'C:\\Code\\App': 'App' } });
  assert.deepEqual(await send(s, { kind: 'new', project: 'c:/code/app/' }), { ok: true });
  assert.deepEqual(s.cindy.sent()[0].target, { kind: 'project', id: 'C:\\Code\\App' });
  const mac = await setup({ projects: { '/p/App': 'App' } });
  assert.deepEqual(await send(mac, { kind: 'new', project: '/p/app' }), { ok: false, error: 'TARGET_UNAVAILABLE' });
});

// ── What goes wrong ──

test('its key is in the book before Cindy gets it; when that cannot be written, nothing is sent', async () => {
  const s = await setup();
  const real = s.cindy.targets.send;
  let before = null;
  s.cindy.targets.send = async (a) => { before = await s.sends(); return real(a); };
  await send(s, BUDDY);
  assert.deepEqual(before, [{ key: 'key-1', kind: 'buddy', at: NOW, companionId: 'bot-a' }]);
  s.fileFails = true;
  assert.deepEqual(await send(s, { ...BUDDY, companionId: 'bot-b' }), { ok: false, error: 'STORE_FAILED' });
  assert.equal(s.cindy.sent().length, 1);
});

test('refused by Cindy: its own word for it, kept with the hand-out; the next try is the same one, in its place', async () => {
  for (const code of ['DELIVERY_REJECTED', 'PERMISSION_DENIED', 'TASK_BUSY', 'TARGET_UNAVAILABLE']) {
    const s = await setup({ q: { reviewAt: NOW - MIN } });
    s.cindy.fail = { code, at: 'first' };
    assert.deepEqual(await send(s, BUDDY), { ok: false, error: code });
    assert.deepEqual((await s.sends()).map((x) => [x.key, x.error, x.sessionId]), [['key-1', code, undefined]]);
    assert.ok(s.card().reviewAt && !s.card().since, 'the requirement stays as it was');
    s.clock.now += 5 * SEC;
    assert.deepEqual(await send(s, BUDDY), { ok: true });
    assert.deepEqual((await s.sends()).map((x) => [x.key, x.error, x.at - NOW]), [['key-1', undefined, 5 * SEC]], code);
    assert.equal(s.cindy.rows.get('main-a').length, 1);
  }
});

test('it got there and Cindy failed right after: that is no failure', async () => {
  const s = await setup();
  const { send: real } = s.cindy.targets;
  s.cindy.targets.send = async (a) => { await real(a); throw Object.assign(new Error('x'), { code: 'HOST_NOT_READY' }); };
  assert.deepEqual(await send(s, BUDDY), { ok: true });
  assert.deepEqual((await s.sends()).map((x) => [x.sessionId, x.error]), [['main-a', undefined]]);
});

test('nobody can say whether it got there: so it is said, and it is never sent under another key while that is so', async () => {
  const s = await setup();
  s.cindy.fail = { code: 'HOST_NOT_READY', at: 'kept' };
  assert.deepEqual(await send(s, BUDDY), { ok: false, error: 'DELIVERY_UNCERTAIN' });
  assert.deepEqual((await s.sends()).map((x) => [x.key, x.error]), [['key-1', 'DELIVERY_UNCERTAIN']]);
  // Once more on the owner's click: the same key first. Cindy cannot say either, so it is taken back; not there by then, it goes once more.
  s.clock.now += MIN;
  s.cindy.calls.length = 0;
  assert.deepEqual(await send(s, BUDDY), { ok: true });
  assert.deepEqual(s.cindy.calls.filter(([n]) => n !== 'get').map(([n, a]) => (n === 'send' ? a.requestKey : n)), ['resolve', 'key-1', 'cancel', 'history', 'key-2']);
  assert.deepEqual([s.cindy.receipts.get('key-1').status, s.cindy.rows.get('main-a').length], ['cancelled', 1]);
  assert.deepEqual((await s.sends()).map((x) => [x.key, x.error, x.sessionId]), [['key-2', undefined, 'main-a']], 'one row for the two');
});

test('the same, but it was there after all: found when it is tried again, and not sent twice', async () => {
  const s = await setup();
  s.cindy.fail = { code: 'HOST_NOT_READY', at: 'lost' };
  assert.deepEqual(await send(s, BUDDY), { ok: false, error: 'DELIVERY_UNCERTAIN' });
  assert.deepEqual(await send(s, BUDDY), { ok: true });
  assert.deepEqual([s.cindy.rows.get('main-a').length, s.keys], [1, 1]);
  assert.deepEqual((await s.sends()).map((x) => [x.key, x.error, x.sessionId]), [['key-1', undefined, 'main-a']]);
  // It waited in the queue of somebody at work: taken back from there, so that the second one is the only one.
  const busy = await setup();
  busy.cindy.busy.add('main-a');
  busy.cindy.fail = { code: 'HOST_NOT_READY', at: 'lost' };
  await send(busy, BUDDY);
  assert.deepEqual(await send(busy, BUDDY), { ok: true });
  assert.deepEqual(busy.cindy.waiting.map((w) => w.key), ['key-2']);
  // Neither there nor to be taken back: it stays in doubt, and nothing goes out.
  const stuck = await setup();
  stuck.cindy.fail = { code: 'HOST_NOT_READY', at: 'kept' };
  await send(stuck, BUDDY);
  stuck.cindy.targets.cancel = async () => { throw Object.assign(new Error('x'), { code: 'HOST_NOT_READY' }); };
  assert.deepEqual(await send(stuck, BUDDY), { ok: false, error: 'DELIVERY_UNCERTAIN' });
  assert.deepEqual([stuck.keys, (await stuck.sends()).map((x) => x.error)], [1, ['DELIVERY_UNCERTAIN']]);
});

test('an older Cindy has no word on a request: the same key again is all there is, and it says itself that it does not know', async () => {
  const s = await setup({ older: true });
  s.cindy.fail = { code: 'HOST_NOT_READY', at: 'kept' };
  for (let i = 0; i < 3; i++) assert.deepEqual(await send(s, BUDDY), { ok: false, error: 'DELIVERY_UNCERTAIN' });
  assert.deepEqual([...new Set(s.cindy.sent().map((a) => a.requestKey))], ['key-1']);
  assert.equal(s.cindy.rows.has('main-a'), false);
});

test('other words after a failure are another message: what waited with the old ones is taken back', async () => {
  const s = await setup();
  s.cindy.busy.add('main-a');
  s.cindy.fail = { code: 'HOST_NOT_READY', at: 'lost' };
  await send(s, BUDDY, { say: '先做一半。' });
  assert.deepEqual(await send(s, BUDDY, { say: '全部做完。' }), { ok: true });
  assert.deepEqual(s.cindy.waiting.map((w) => [w.key, w.text.includes('全部做完。')]), [['key-2', true]]);
});

test('a second click while the first is under way is none; to somebody else it is', async () => {
  const s = await setup();
  const both = await Promise.all([send(s, BUDDY), send(s, BUDDY), send(s, { ...BUDDY, companionId: 'bot-b' })]);
  assert.deepEqual(both, [{ ok: true }, { ok: false, error: 'TASK_BUSY' }, { ok: true }]);
  assert.deepEqual([s.cindy.sent().length, (await s.sends()).length], [2, 2]);
  assert.deepEqual(await send(s, BUDDY, { again: true }), { ok: true }, 'and once it is there, more can be sent');
});

test('it is there though the requirement, or the book, could not be written: nobody is told to send it once more', async () => {
  const s = await setup();
  s.kvFails = true;
  assert.deepEqual(await send(s, BUDDY), { ok: true });
  assert.equal((await s.sends())[0].sessionId, 'main-a');
  // The file out of reach right after Cindy took it: the next rounds find out where it is.
  const f = await setup({ q: { reviewAt: NOW - MIN } });
  const { send: real } = f.cindy.targets;
  f.cindy.targets.send = async (a) => { const r = await real(a); f.fileFails = true; return r; };
  assert.deepEqual(await send(f, BUDDY), { ok: true });
  assert.deepEqual([(await f.sends())[0].sessionId, f.card().since], [undefined, NOW]);
  f.fileFails = false;
  assert.equal((await f.at(10 * SEC)).sessionId, 'main-a');
  assert.equal(f.cindy.sent().length, 1);
});

test('while one is under way the rounds leave it alone; one that was refused is not asked about, one in doubt once a minute at most', async () => {
  const gets = (s) => s.cindy.calls.filter(([n]) => n === 'get').length;
  const s = await setup();
  const { send: real } = s.cindy.targets;
  let go = null;
  s.cindy.targets.send = async (a) => { await new Promise((r) => { go = r; }); return real(a); };
  const sent = send(s, BUDDY);
  while (!go) await new Promise((r) => setImmediate(r));
  assert.deepEqual([(await s.at(10 * SEC)).error, gets(s)], [undefined, 0], 'not in Cindy yet, which is no failure');
  go();
  assert.deepEqual(await sent, { ok: true });
  const no = await setup();
  no.cindy.fail = { code: 'TASK_BUSY', at: 'first' };
  await send(no, BUDDY);
  let before = gets(no);
  await no.at(2 * MIN);
  assert.equal(gets(no), before);
  const doubt = await setup();
  doubt.cindy.fail = { code: 'HOST_NOT_READY', at: 'kept' };
  await send(doubt, BUDDY);
  before = gets(doubt);
  for (let t = 10; t <= 300; t += 10) await doubt.at(t * SEC);
  assert.ok(gets(doubt) > before && gets(doubt) - before <= 6, `${gets(doubt) - before} in five minutes`);
});

test('the same buddy in another group is another place: what failed in the one is not sent again with it', async () => {
  const s = await setup();
  s.cindy.fail = { code: 'TASK_BUSY', at: 'first' };
  await send(s, GROUP);
  assert.deepEqual(await send(s, { ...GROUP, group: { key: 'g2xyz', name: '报名页' } }), { ok: true });
  assert.deepEqual((await s.sends()).map((x) => [x.key, x.group.name, x.error]), [['key-1', '春游', 'TASK_BUSY'], ['key-2', '报名页', undefined]]);
});

// ── Afterwards ──

test('read and answered: seen when its message is in the conversation, over once they answered it and rest; a conversation the same', async () => {
  const s = await setup();
  s.cindy.busy.add('main-a');
  await send(s, BUDDY);
  s.buddies['bot-a'] = { rests: false, at: NOW - 60 * MIN };
  assert.equal((await s.at(10 * SEC)).seenAt, undefined, 'it waits behind what they are at');
  s.buddies['bot-a'] = { rests: true, at: NOW + 20 * SEC };
  assert.deepEqual([(await s.at(20 * SEC)).seenAt, (await s.at(20 * SEC)).endAt], [undefined, undefined], 'the answer to something else is none to this');
  s.clock.now = NOW + 30 * SEC;
  s.cindy.next('main-a');
  s.buddies['bot-a'] = { rests: false, at: NOW + 20 * SEC };
  assert.deepEqual([(await s.at(40 * SEC)).seenAt - NOW, (await s.sends())[0].endAt], [30 * SEC, undefined]);
  const looks = s.cindy.looks().length;
  await s.at(5 * MIN);
  assert.equal(s.cindy.looks().length, looks, 'seen: nothing more is read');
  s.buddies['bot-a'] = { rests: false, at: NOW + 6 * MIN };
  assert.equal((await s.at(6 * MIN)).endAt, undefined, 'said something, and goes on');
  s.buddies['bot-a'].rests = true;
  assert.equal((await s.at(7 * MIN)).endAt - NOW, 6 * MIN);
  const c = await setup();
  await send(c, { kind: 'chat', entity: 'task:t1' });
  c.talks.t1 = { rests: true, at: NOW + 3 };
  assert.deepEqual([(await c.at(10 * SEC)).seenAt, (await c.at(10 * SEC)).endAt], [NOW, undefined], 'the message itself is no answer');
  c.talks.t1 = { rests: true, at: NOW + 2 * MIN };
  assert.equal((await c.at(2 * MIN)).endAt, NOW + 2 * MIN);
});

test('looked for only when something was said there, seldom while others go on there, never past the budget, and not for ever', async () => {
  const s = await setup();
  s.cindy.busy.add('main-a');
  await send(s, BUDDY);
  s.buddies['bot-a'].rests = false;
  await s.at(10 * SEC);
  await s.at(20 * SEC);
  assert.equal(s.cindy.looks().length, 1, 'nothing was said since');
  const from = s.cindy.looks().length;
  for (let t = 30; t <= 3600; t += 10) {
    s.cindy.say('main-a', bySession(NOW + t * SEC, '还在做', 't9'));
    await s.at(t * SEC);
  }
  const looks = s.cindy.looks().length - from;
  assert.ok(looks > 5 && looks < 25, `${looks} in an hour`);
  s.cindy.say('main-a', bySession(NOW + 2 * 60 * MIN, '还在做', 't9'));
  await s.at(2 * 60 * MIN, 0);
  assert.equal(s.cindy.looks().length - from, looks, 'none left in this round');
  s.cindy.say('main-a', bySession(NOW + FOLLOW_MS, '还在做', 't9'));
  await s.at(FOLLOW_MS + MIN);
  assert.equal(s.cindy.looks().length - from, looks);
  // Out of reach is not "not there".
  const deaf = await setup();
  await send(deaf, BUDDY);
  deaf.cindy.deaf = true;
  assert.equal((await deaf.at(10 * SEC)).seenAt, undefined);
  deaf.cindy.deaf = false;
  assert.equal((await deaf.at(20 * SEC)).seenAt, NOW);
});

test('many messages of others before it: read on from where the last look came to', async () => {
  const s = await setup();
  s.cindy.busy.add('t1');
  await send(s, { kind: 'chat', entity: 'task:t1' });
  s.cindy.say('t1', ...Array.from({ length: 12 }, (_, i) => bySession(NOW + (i + 1) * SEC, `第 ${i} 条`, 't9')));
  assert.equal((await s.at(20 * SEC)).seenAt, undefined);
  s.clock.now = NOW + 30 * SEC;
  s.cindy.next('t1');
  assert.equal((await s.at(40 * SEC)).seenAt - NOW, 30 * SEC);
});

test('in a group: seen when the buddy is asked there, by the message itself and not by what the group said before; then which message it was is known', async () => {
  const s = await setup();
  s.lanes = ['lane-a', 'lane-b'];
  const mark = `【需求】订单导出支持筛选\n\n${reqMark(ID)}`;
  s.cindy.say('lane-a', inGroup(NOW - MIN, '早上好', { id: 'm-0' }));
  await send(s, GROUP);
  assert.equal((await s.at(10 * SEC)).seenAt, undefined);
  assert.deepEqual(s.cindy.looks(), [], 'nobody said anything there since');
  // Somebody else asks the buddy: an earlier hand-out of the same requirement is among what was said before.
  s.cindy.say('lane-a', inGroup(NOW + 15 * SEC, '几点集合？', { id: 'm-1', before: [['m-0', mark]], guest: true }));
  assert.equal((await s.at(20 * SEC)).seenAt, undefined);
  s.clock.now = NOW + 25 * SEC;
  s.cindy.say('lane-a', inGroup(NOW + 25 * SEC, `@阿杏 ${mark}`, { id: 'm-2', before: [['m-1', '几点集合？']] }));
  const got = await s.at(40 * SEC);
  assert.deepEqual([got.seenAt - NOW, got.messageId, got.sessionId], [25 * SEC, 'm-2', 'lane-a']);
  assert.ok(s.lanesRead.includes('lane-a'));
  s.talks['lane-a'] = { rests: true, at: NOW + 3 * MIN };
  assert.equal((await s.at(4 * MIN)).endAt - NOW, 3 * MIN);
});

test('not in the group though the buddy is through with it: after five minutes that is an error, unless they are at work there; it may still turn up', async () => {
  const s = await setup();
  s.lanes = ['lane-a'];
  await send(s, GROUP);
  assert.equal((await s.at(POST_MS)).error, undefined, 'the buddy has not answered yet');
  s.cindy.receipts.get('key-1').terminal = true;
  s.talks['lane-a'] = { rests: false };
  assert.equal((await s.at(POST_MS + MIN)).error, undefined, 'at work in the group: it waits there');
  s.talks['lane-a'] = { rests: true };
  assert.equal((await s.at(POST_MS + 2 * MIN)).error, 'NOT_POSTED');
  const { infoRev } = s.book;
  await s.at(POST_MS + 5 * MIN);
  assert.equal(s.book.infoRev, infoRev, 'said once');
  s.cindy.say('lane-a', inGroup(NOW + POST_MS + 6 * MIN, reqMark(ID), { id: 'm-7' }));
  const late = await s.at(POST_MS + 7 * MIN);
  assert.deepEqual([late.error, late.messageId], [undefined, 'm-7']);
  // Not before five minutes are over, however soon the buddy is done; and tried again it is a new request, in its place.
  const again = await setup();
  await send(again, GROUP);
  again.cindy.receipts.get('key-1').terminal = true;
  assert.equal((await again.at(POST_MS - SEC)).error, undefined);
  assert.equal((await again.at(POST_MS + MIN)).error, 'NOT_POSTED');
  assert.deepEqual(await send(again, GROUP), { ok: true });
  assert.deepEqual((await again.sends()).map((x) => [x.key, x.error]), [['key-2', undefined]]);
  // An older Cindy has no word on it: by the buddy's own answer.
  const old = await setup({ older: true });
  await send(old, GROUP);
  assert.equal((await old.at(POST_MS + MIN)).error, undefined);
  old.buddies['bot-a'] = { rests: true, at: NOW + MIN };
  assert.equal((await old.at(POST_MS + 2 * MIN)).error, 'NOT_POSTED');
});

test('cleared from the conversation before anybody looked: over when Cindy says its turn is', async () => {
  const s = await setup();
  await send(s, BUDDY);
  s.cindy.rows.clear();
  s.cindy.receipts.get('key-1').terminal = true;
  assert.equal((await s.at(MIN)).endAt, undefined);
  const { seenAt, endAt } = await s.at(POST_MS);
  assert.deepEqual([seenAt - NOW, endAt - NOW], [POST_MS, POST_MS]);
});

test('the logic page stopped while one was under way: the next run finds out what became of it', async () => {
  const cases = [
    [(s) => { s.cindy.receipts.set('key-0', { status: 'accepted', taskId: 'main-a' }); }, { sessionId: 'main-a', error: undefined }],
    [(s) => { s.cindy.receipts.set('key-0', { status: 'pending', taskId: 'main-a' }); }, { sessionId: undefined, error: 'DELIVERY_UNCERTAIN' }],
    [() => {}, { sessionId: undefined, error: 'NOT_SENT' }],
  ];
  for (const [left, want] of cases) {
    const s = await setup({ q: { doneAt: NOW - MIN } });
    await s.book.edit(ID, () => ({ sends: [{ key: 'key-0', kind: 'buddy', at: NOW, companionId: 'bot-a' }] }));
    left(s);
    const { sessionId, error } = await s.at(10 * SEC);
    assert.deepEqual({ sessionId, error }, want);
    assert.equal(Boolean(s.card().doneAt), !want.sessionId, 'goes on only when it is there');
  }
  // In doubt, and there after all: the receipt never says so, the conversation does. What the owner said of it since then stands.
  const s = await setup();
  s.cindy.fail = { code: 'HOST_NOT_READY', at: 'lost' };
  await send(s, BUDDY);
  s.kv.requirements[0].doneAt = NOW + 5 * SEC;
  const { sessionId, error } = await s.at(2 * MIN);
  assert.deepEqual([sessionId, error, s.card().doneAt], ['main-a', undefined, NOW + 5 * SEC]);
});

test('what a new conversation begins with: chosen for the requirements, else as the board has it, but never full access that was agreed to for the board', () => {
  const route = { agentKind: 'codex', providerId: 'p1', model: 'gpt', effort: 'high', fastMode: false };
  assert.deepEqual(startWith(undefined, undefined), { route: null, name: '', permission: 'ask' });
  assert.deepEqual(startWith(undefined, { route, name: 'GPT', permission: 'auto' }), { route, name: 'GPT', permission: 'auto' });
  assert.equal(startWith(undefined, { permission: 'bypassPermissions' }).permission, 'ask');
  assert.equal(startWith({ permission: 'bypassPermissions' }, { permission: 'ask' }).permission, 'bypassPermissions');
  const mine = { ...route, model: 'mine' };
  assert.deepEqual(startWith({ route: mine }, { route, name: 'GPT', permission: 'auto' }), { route: mine, name: 'mine', permission: 'auto' });
  for (const bad of [{ ...route, agentDeviceId: 'mac-2' }, { ...route, modelGroup: 'g' }, { ...route, agentKind: 'x' }, { ...route, model: '' }, { ...route, fastMode: 'no' }, 'gpt']) assert.equal(startWith({ route: bad, permission: 'root' }, null).route, null, JSON.stringify(bad));
});
