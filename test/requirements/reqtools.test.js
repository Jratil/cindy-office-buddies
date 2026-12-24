// The tools an agent has for the requirements, and the buttons of the card in a chat (src/requirements/reqtools.js), over a made-up Cindy.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { quoteIn, REQ_TOOLS, runReqClick, runReqTool, takeSession, yesIn } from '../../src/requirements/reqtools.js';
import { ReqBook } from '../../src/requirements/book.js';
import { reqMemberKey, REQ_MAX } from '../../src/requirements/requirements.js';
import { reqMark } from '../../src/requirements/message.js';
import { groupKey } from '../../src/requirements/groups.js';
import * as handed from '../../src/host/handed.js';

const T0 = Date.parse('2026-09-15T02:00:00Z');
const MIN = 60000;
const plugin = path.resolve(import.meta.dirname, '..', '..', 'plugin');

// ── Messages as Cindy's history has them ──

const row = (role, content, at, agentMeta, more = {}) => ({ role, content, createdAt: new Date(at).toISOString(), agentMeta, ...more });
/** What the owner wrote themselves. */
const own = (text, at = T0 + MIN, marks = {}) => row('user', { text }, at, { autoReviewUserText: text, delivery: 'turn', ...marks });
const ROOM = 'room-1';
const HERE = { key: groupKey(ROOM), name: '报名页' };
/** What a buddy is asked in a group chat: a long prompt round it. `root`: the topic it is in. */
const asked = (text, { at = T0 + MIN, room = ROOM, name = '报名页', by = 'owner', root = '' } = {}) => row('user',
  `[UI_ACTION_TRIGGER]You take part in a group chat.\n<untrusted-data>\n${JSON.stringify({ group: name, currentRequest: { id: 'm-1', text }, ...(root ? { thread: { root: { id: root } } } : {}), sourceMessageId: 'm-1' })}\n</untrusted-data>`,
  at, { delivery: 'turn', autoReviewUserText: by === 'owner' ? text : '', ...(by === 'owner' ? {} : { channelGuestInput: true }) }, { clientId: `bot-group:${room}:turn-1:1:bot-dou` });
/** An answer on a question card. */
const answered = (answers, { at = T0, acceptedAt = T0 + 5 * MIN, by = 'owner', status = 'answered', ask = '接下来做什么？', more = [] } = {}) => row('ask_user', { questions: [{ id: 'q1', question: ask }, ...more], status, answers, answeredBy: { kind: by } }, at, { autoReviewUserText: { acceptedAt, text: '' } });
const agent = (text, at = T0 + 3 * MIN) => row('assistant', text, at, {});

/** What a message asks in a group: the logic page's own reading of it, or as much of that as is needed here. */
const groupMessage = handed.groupMessage || ((m) => {
  const json = typeof m.content === 'string' && m.content.match(/<untrusted-data>\n(.*)\n<\/untrusted-data>/)?.[1];
  if (!json) return null;
  const d = JSON.parse(json);
  return { group: { key: groupKey(m.clientId.split(':')[1]), name: d.group }, id: d.sourceMessageId, root: d.thread?.root.id || '', text: d.currentRequest.text };
});

// ── A made-up Cindy ──

const WHO = {
  desk: { entity: 'task:desk', chat: '', companionId: '' },
  other: { entity: 'session:other', chat: '', companionId: '' },
  main: { entity: '', chat: 'main', companionId: 'bot-dou' },
  lane: { entity: 'session:lane', chat: 'group', companionId: 'bot-dou' },
  topic: { entity: 'session:topic', chat: 'group', companionId: 'bot-dou' },
  phone: { entity: 'session:phone', chat: 'side', companionId: 'bot-dou' },
};
const NAMES = { 'bot-dou': '豆豆', 'bot-xing': '阿杏' };

/** One requirement for the list. */
const req = (id, name, more = {}) => ({ id, name, color: 'teal', members: [], createdAt: T0 - 60 * MIN, ...more });
const members = (...ids) => ({ members: ids.map(reqMemberKey) });

/** `list`, `items`: the book's; `talks`: conversation → its messages, in any order; `cards`: whether Cindy takes cards; `sent`: what send answers. */
function open({ list = [], items = {}, talks = {}, lang = 'zh', at = T0 + 10 * MIN, cards = true, sent = { ok: true }, went = { ok: true }, who = WHO, names = NAMES, entities = [], office = true, issue = '' } = {}) {
  const s = { kv: { requirements: list }, file: { v: 1, items }, at, posted: [], sends: [], goes: [], asks: 0, fail: '' };
  s.book = new ReqBook({
    fetchFn: async (_url, init) => {
      if (init?.method === 'PUT') s.kv = JSON.parse(init.body);
      return { ok: true, status: 200, json: async () => s.kv };
    },
    file: { read: async () => s.file, write: async (data) => { if (s.fail === 'file') throw new Error('STORE_FAILED'); s.file = JSON.parse(JSON.stringify(data)); } },
    now: () => s.at,
  });
  s.deps = {
    book: s.book, now: () => s.at, lang: () => lang, asked: groupMessage, issueOf: () => issue,
    who: async (id) => who[id] || null,
    messages: async (id, { roles, limit, to = Infinity }) => {
      s.asks++;
      if (s.fail === 'history') throw new Error('HOST_NOT_READY');
      return (talks[id] || []).filter((m) => roles.includes(m.role) && Date.parse(m.createdAt) < to).sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)).slice(0, limit);
    },
    office: async () => (office ? { entities: new Map([...Object.entries(names).map(([id, name]) => ({ id: `companion:${id}`, kind: 'companion', name, title: name, open: { companionId: id }, status: 'idle' })), ...entities].map((e) => [e.id, e])), groups: null } : null),
    send: async (what) => { s.sends.push(what); return sent; },
    goOn: async (token, text) => { s.goes.push({ token, text }); return went; },
    post: async (msg) => { s.posted.push(msg); if (msg.type === 'card-update' && !cards) throw new Error('NO_CARD'); return { ok: true }; },
  };
  s.call = async (tool, args, session = '', callId = 'call-2') => runReqTool(tool, args, { session, callId }, s.deps);
  s.read = (args, session) => s.call('requirement_read', args, session);
  s.write = (args, session, callId) => s.call('requirement_update', args, session, callId);
  s.click = (actionId, more = {}) => runReqClick({ type: 'event', name: 'card-action', callId: 'call-1', actionId, sessionId: 'desk', userActionToken: 'token-1', clickId: 'click-1', ...more }, s.deps);
  s.q = (id) => s.kv.requirements.find((q) => q.id === id);
  s.cards = () => s.posted.filter((m) => m.type === 'card-update');
  s.answers = () => s.posted.filter((m) => m.type === 'card-action-ack').map((m) => [m.status, m.note].filter(Boolean).join(': '));
  return s;
}
const code = (r) => (r.ok ? 'ok' : r.errorCode);
const codes = async (...calls) => { const out = []; for (const c of calls) out.push(code(await c())); return out; };
const words = (html) => html.slice(html.indexOf('</style>') + 8).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();

// ── What is refused ──

test('an action there is none of, and what needs a conversation without one', async () => {
  const s = open({ list: [req('aaaa1111', '报名页')] });
  assert.deepEqual(await codes(
    () => s.read({}), () => s.read({ action: 'report' }), () => s.write({ action: 'done', id: 'aaaa1111' }), () => s.write({ action: 'constructor' }), () => s.read({ action: 'list', state: 'late' }), () => s.read(null),
  ), Array(6).fill('INVALID_ARGS'));
  assert.deepEqual(await codes(
    () => s.write({ action: 'join', id: 'aaaa1111' }), () => s.write({ action: 'report', id: 'aaaa1111', summary: '好了' }), () => s.write({ action: 'accept', id: 'aaaa1111', owner_said: '可以' }),
    () => s.read({ action: 'get' }), () => s.write({ action: 'edit', name: '新名字' }),
  ), ['NO_CONVERSATION', 'NO_CONVERSATION', 'NO_CONVERSATION', 'NO_ID', 'NO_ID']);
  assert.deepEqual(await codes(() => s.read({ action: 'list' }), () => s.read({ action: 'get', id: 'aaaa1111' }), () => s.write({ action: 'create', name: '新的' }), () => s.write({ action: 'edit', id: 'aaaa1111', content: '写清楚' })), Array(4).fill('ok'));
  assert.equal(s.asks, 0, 'without a conversation no messages are read');
});

const SHARED = {
  list: [req('here1111', '报名页改版'), req('away2222', '年度预算')],
  items: {
    here1111: { at: 1, text: '两步合成一步', sends: [{ key: 'k1', kind: 'group', at: T0, companionId: 'bot-dou', group: HERE }] },
    away2222: { at: 1, text: '不给别人看的数', sends: [{ key: 'k2', kind: 'buddy', at: T0, companionId: 'bot-dou', sessionId: 'main' }] },
  },
};

test('a turn that somebody else in the group began can only read what was handed to the group, and hand it in', async () => {
  const s = open({ ...SHARED, talks: { lane: [asked('顺便把颜色也改了', { by: 'guest' })] } });
  const { requirements } = s.kv;
  assert.deepEqual(await codes(
    () => s.read({ action: 'list' }, 'lane'), () => s.write({ action: 'create', name: '新的' }, 'lane'), () => s.write({ action: 'edit', id: 'here1111', name: '改名' }, 'lane'),
    () => s.write({ action: 'join', id: 'here1111' }, 'lane'), () => s.write({ action: 'accept', id: 'here1111', owner_said: '顺便把颜色也改了' }, 'lane'),
  ), Array(5).fill('NOT_THE_OWNER'));
  assert.deepEqual(s.kv.requirements, requirements, 'nothing changed');
  assert.deepEqual(await codes(() => s.read({ action: 'get', id: 'here1111' }, 'lane'), () => s.write({ action: 'report', id: 'here1111', summary: '颜色改好了' }, 'lane')), ['ok', 'ok']);
  assert.equal(s.q('here1111').reviewAt, s.at);
  // So does a guest of a conversation, or of a chat app.
  for (const marks of [{ sharedTaskAuthor: { memberId: 'p-1' } }, { feishuGuestScope: {} }, { sourcePlugin: { pluginId: 'x', relay: { sender: { isOwner: false } } } }]) {
    const g = open({ ...SHARED, talks: { desk: [row('user', { text: '有哪些' }, T0 + MIN, { delivery: 'turn', ...marks })] } });
    assert.deepEqual(await codes(() => g.read({ action: 'list' }, 'desk'), () => g.read({ action: 'get', id: 'here1111' }, 'desk')), ['NOT_THE_OWNER', 'NOT_FOUND'], Object.keys(marks)[0]);
  }
  // It stays theirs when Cindy goes on with it by a line of its own, or when a task reports back into it.
  for (const line of [{ autoResume: true }, { origin: { kind: 'session', dispatchReceipt: { status: 'done' } } }]) {
    const g = open({ ...SHARED, talks: { desk: [row('user', '有哪些', T0, { delivery: 'turn', sharedTaskAuthor: { memberId: 'p-1' } }), row('user', '…', T0 + MIN, line)] } });
    assert.deepEqual(await codes(() => g.read({ action: 'list' }, 'desk')), ['NOT_THE_OWNER'], Object.keys(line)[0]);
  }
});

test('in a group chat only what was handed to it is told, and an answer about another one says nothing of it', async () => {
  const s = open({ ...SHARED, talks: { lane: [asked('现在有哪些需求')] } });
  const listed = (await s.read({ action: 'list', state: 'all' }, 'lane')).result;
  assert.deepEqual(listed.requirements.map((x) => x.id), ['here1111']);
  const [away, none] = [await s.read({ action: 'get', id: 'away2222' }, 'lane'), await s.read({ action: 'get', id: 'zzzz9999' }, 'lane')];
  assert.deepEqual([away.errorCode, away.message], ['NOT_FOUND', none.message], 'one that is elsewhere looks like one that is not there');
  assert.doesNotMatch(JSON.stringify([listed, away]), /年度预算|不给别人看|away2222/);
  assert.deepEqual(await codes(() => s.write({ action: 'edit', id: 'away2222', name: '改名' }, 'lane'), () => s.write({ action: 'report', id: 'away2222', summary: '好了' }, 'lane')), ['NOT_FOUND', 'NOT_FOUND']);
  // Another group is another group, also when it has the same name.
  const next = open({ ...SHARED, talks: { lane: [asked('有哪些', { room: 'room-2' })] } });
  assert.deepEqual((await next.read({ action: 'list' }, 'lane')).result.requirements, []);
  // A task that Cindy itself took on for the group answers there as well.
  const task = open({ ...SHARED, talks: { desk: [row('user', '有哪些', T0 + MIN, { delivery: 'turn', origin: { kind: 'session', groupRequest: { groupId: ROOM, groupName: '报名页', messageId: 'm-1' } } })] } });
  assert.deepEqual((await task.read({ action: 'list' }, 'desk')).result.requirements.map((x) => x.id), ['here1111']);
  // The owner's own conversations are told everything.
  const mine = open({ ...SHARED, talks: { main: [own('有哪些')] } });
  assert.deepEqual((await mine.read({ action: 'list' }, 'main')).result.requirements.map((x) => x.id), ['here1111', 'away2222']);
});

test('who cannot be told in a group counts as somebody else, and a conversation that cannot be read changes nothing', async () => {
  const s = open({ ...SHARED, talks: { lane: [row('user', '…', T0, { silentInput: true })] } });
  assert.deepEqual(await codes(() => s.read({ action: 'list' }, 'lane'), () => s.read({ action: 'get', id: 'here1111' }, 'lane')), ['NOT_THE_OWNER', 'NOT_FOUND']);
  s.fail = 'history';
  const r = await s.write({ action: 'report', id: 'here1111', summary: '好了' }, 'desk');
  assert.deepEqual([r.errorCode, s.q('here1111').reviewAt, s.posted.length], ['TRY_LATER', undefined, 0]);
  // The owner typing into a buddy's conversation in a group is the owner, though somebody else asked there before.
  const typed = open({ ...SHARED, talks: { lane: [asked('改颜色', { by: 'guest', at: T0 }), own('有哪些', T0 + MIN)] } });
  assert.equal(code(await typed.read({ action: 'list' }, 'lane')), 'ok');
});

// ── Done is the owner's word ──

const WAITING = {
  list: [req('aaaa1111', '暗色主题', { ...members('task:desk'), reviewAt: T0 + 2 * MIN })],
  items: { aaaa1111: { at: 1, text: '四个页面', sends: [{ key: 'k1', kind: 'chat', at: T0, entity: 'task:desk', sessionId: 'desk' }], report: { text: '调好了', at: T0 + 2 * MIN, entity: 'task:desk', callId: 'call-1', sessionId: 'desk' } } },
};
const accepts = (said, talk, more = {}) => {
  const s = open({ ...WAITING, talks: { desk: talk }, ...more });
  return s.write({ action: 'accept', owner_said: said }, 'desk').then((r) => ({ s, r }));
};

test('it is not marked done without the owner\'s own words from this conversation', async () => {
  const question = '> 需求「暗色主题」做完了，要标成完成吗？\n\n先等等';
  const cases = {
    'no words': ['', [own('可以，标成完成吧')], 'ASK_FIRST'],
    'never said': ['可以，标成完成吧', [own('看起来不错')], 'NOT_SAID'],
    'only a part': ['验收', [own('先别验收，我再看看')], 'NOT_SAID'],
    'a part of a sentence': ['可以', [own('可以，不过标题再改改')], 'NOT_SAID'],
    'the question, not the answer': ['需求「暗色主题」做完了，要标成完成吗？', [own(question)], 'NOT_SAID'],
    'a question of the owner\'s': ['可以标成完成了吗？', [own('可以标成完成了吗？')], 'NOT_SAID'],
    'before it was handed out': ['标成完成吧', [own('标成完成吧', T0 - MIN)], 'NOT_SAID'],
    'a plugin': ['标成完成吧', [own('标成完成吧', T0 + 3 * MIN, { sourcePlugin: { pluginId: 'x' } })], 'NOT_SAID'],
    'a guest': ['标成完成吧', [own('标成完成吧', T0 + 3 * MIN, { sharedTaskAuthor: { memberId: 'p-1' } })], 'NOT_THE_OWNER'],
    'another agent': ['标成完成吧', [row('user', '标成完成吧', T0 + 3 * MIN, { delivery: 'turn', origin: { kind: 'session', senderSessionId: 'other' }, autoReviewUserText: { kind: 'agent-request' } })], 'NOT_SAID'],
    'somebody else on a question card': ['标成完成', [answered({ q1: '标成完成' }, { by: 'shared_member' })], 'NOT_SAID'],
    'a word for something else': ['可以', [agent('已经完成 3 处修改。要不要顺便改一下说明？'), own('可以', T0 + 4 * MIN)], 'NOT_SAID'],
    'a word for nothing asked': ['可以', [agent('做完了，标成完成的话说一声。'), own('可以', T0 + 4 * MIN)], 'NOT_SAID'],
    'a yes with a but': ['可以，不过标题再改改', [agent('做完了，要标成完成吗？'), own('可以，不过标题再改改', T0 + 4 * MIN)], 'NOT_SAID'],
    'a remark for an answer': ['标题有点窄', [agent('做完了，要标成完成吗？'), own('标题有点窄', T0 + 4 * MIN)], 'NOT_SAID'],
    'a no': ['先别标成完成', [own('先别标成完成', T0 + 4 * MIN)], 'NOT_SAID'],
    'the answer to another question of the card': ['可以', [answered({ q1: '先不', q2: '可以' }, { ask: '要标成完成吗？', more: [{ id: 'q2', question: '顺便改一下说明？' }] })], 'NOT_SAID'],
    'the answer to another question in one message': ['可以', [own('> 要标成完成吗？\n\n先不\n\n> 顺便改一下说明？\n\n可以', T0 + 4 * MIN)], 'NOT_SAID'],
    'a word from before the question': ['可以', [agent('要不要顺便改一下说明？'), own('可以', T0 + 4 * MIN), agent('做完了，要标成完成吗？', T0 + 5 * MIN)], 'NOT_SAID'],
    'a word when something else was asked last': ['可以', [agent('要标成完成吗？还是我顺便改一下说明？'), own('可以', T0 + 4 * MIN)], 'NOT_SAID'],
    'a word on a card about something else': ['可以', [agent('做完了，要标成完成吗？'), answered({ q1: '可以' }, { ask: '要不要顺便改一下说明？' })], 'NOT_SAID'],
    'a question card taken back': ['标成完成', [answered({ q1: '标成完成' }, { status: 'cancelled' })], 'NOT_SAID'],
  };
  for (const [name, [said, talk, want]] of Object.entries(cases)) {
    const { s, r } = await accepts(said, talk);
    assert.deepEqual([r.errorCode, s.q('aaaa1111').doneAt, s.cards().length], [want, undefined, 0], name);
    assert.ok(r.message.length > 10, name);
  }
  // Each says what is wrong with it, and what would do.
  assert.match((await accepts('可以', [own('可以，不过标题再改改')])).r.message, /一部分.*卡片上的「验收」/);
  assert.match((await accepts('好了吗？', [own('好了吗？')])).r.message, /在问/);
  assert.match((await accepts('先别标成完成', [own('先别标成完成')])).r.message, /还留了话.*「验收」/);
  assert.match((await accepts('可以', [own('可以')])).r.message, /先问一句「要标成完成吗？」/);
  // No other way there leads to done.
  const s = open({ ...WAITING, talks: { desk: [own('做完直接标成完成')] } });
  await s.write({ action: 'edit', id: 'aaaa1111', state: 'done', doneAt: 5, content: '改过' }, 'desk');
  await s.write({ action: 'report', id: 'aaaa1111', summary: '好了', state: 'done' }, 'desk');
  const made = (await s.write({ action: 'create', name: '新的', state: 'done' }, 'desk')).result;
  assert.deepEqual([s.q('aaaa1111').doneAt, s.q(made.id).doneAt, made.state], [undefined, undefined, 'open']);
});

test('the owner\'s whole sentence marks it done: typed, chosen on a question card, or said when it was handed out', async () => {
  const cases = {
    'typed': ['可以，标成完成吧', [own('看过了。可以，标成完成吧！', T0 + 3 * MIN)]],
    'other marks and blanks': [' 可以, 标成完成吧 ', [own('可以，标成完成吧。', T0 + 3 * MIN)]],
    'an answer below its question': ['标成完成（推荐）', [own('> 需求做完了，要标成完成吗？\n\n标成完成（推荐）', T0 + 3 * MIN, { delivery: 'steer' })]],
    'one word for the question before it': ['可以', [agent('做完了，要标成完成吗？'), own('可以', T0 + 4 * MIN)]],
    'one word below the question': ['可以', [own('> 需求做完了，要标成完成吗？\n\n可以', T0 + 4 * MIN, { delivery: 'steer' })]],
    'one word for the last of two questions': ['好的，可以', [agent('标题也对了。要标成完成吗？'), own('好的，可以。', T0 + 4 * MIN)]],
    'one answer of several on a card': ['可以', [answered({ q2: '再等等', q1: '可以' }, { ask: '要标成完成吗？', more: [{ id: 'q2', question: '开一个新的？' }] })]],
    'one word on the question card': ['可以', [answered({ q1: '可以' }, { ask: '「暗色主题」要标成完成吗？' })]],
    'several choices': ['标成完成', [own('> 接下来？\n\n["标成完成","再开一个新的"]', T0 + 3 * MIN)]],
    'on the card itself, answered after it was handed out': ['标成完成', [answered({ q1: '标成完成' }, { at: T0 - MIN })]],
    'in advance': ['做完直接标成完成', [own('做完直接标成完成', T0 + MIN), own('标题用黑体', T0 + 2 * MIN)]],
  };
  for (const [name, [said, talk]] of Object.entries(cases)) {
    const { s, r } = await accepts(said, talk);
    assert.deepEqual([code(r), s.q('aaaa1111').doneAt, s.q('aaaa1111').reviewAt], ['ok', s.at, undefined], name);
    // The card that asked says so now, and can take it back to since when it had waited.
    assert.deepEqual([s.cards().length, s.cards()[0].callId, s.cards()[0].sourceCallId, s.cards()[0].html.includes(`req:undo:aaaa1111:${(T0 + 2 * MIN).toString(36)}`)], [1, 'call-1', 'call-2', true], name);
  }
  // Written down for what the owner had just asked: that sentence counts as well, one from long before does not.
  const made = (at) => open({ list: [req('bbbb2222', '换图标', { ...members('task:desk'), createdAt: T0, reviewAt: T0 + MIN })], talks: { desk: [own('换图标，做完直接标成完成', at)] } }).write({ action: 'accept', owner_said: '换图标，做完直接标成完成' }, 'desk');
  assert.deepEqual([code(await made(T0 - MIN)), code(await made(T0 - 30 * MIN))], ['ok', 'NOT_SAID']);
  // Once it is done, saying so again changes nothing.
  const { s } = await accepts('标成完成吧', [own('标成完成吧')]);
  const again = await s.write({ action: 'accept', id: 'aaaa1111', owner_said: '标成完成吧' }, 'desk');
  assert.deepEqual([again.result.changed, s.q('aaaa1111').doneAt], [false, s.at]);
});

test('in a group chat the owner\'s sentence there counts, anybody else\'s does not', async () => {
  const waits = { ...SHARED, list: [{ ...SHARED.list[0], reviewAt: T0 + 2 * MIN }, SHARED.list[1]] };
  const yes = open({ ...waits, talks: { lane: [asked('@豆豆 可以，标成完成吧', { at: T0 + 3 * MIN })] } });
  // One word for the question the buddy asked there; whom it is said to is no part of it, whatever their name is.
  const lately = { ...NAMES, 'bot-dou': '验收 小豆' };
  for (const [name, said, want] of [['豆豆', '@豆豆 可以', 'ok'], ['验收 小豆', '@验收 小豆 可以', 'ok'], ['验收 小豆', '@验收 小豆 看一下标题', 'NOT_SAID']]) {
    const short = open({ ...waits, names: name === '豆豆' ? NAMES : lately, talks: { lane: [agent('合成一步了，要标成完成吗？'), asked(said, { at: T0 + 4 * MIN })] } });
    assert.equal(code(await short.write({ action: 'accept', owner_said: said }, 'lane')), want, said);
  }
  assert.equal(code(await yes.write({ action: 'accept', owner_said: '可以，标成完成吧' }, 'lane')), 'NOT_SAID', 'with whoever it is said to');
  const r = await yes.write({ action: 'accept', owner_said: '@豆豆 可以，标成完成吧' }, 'lane');
  assert.deepEqual([r.result.id, yes.q('here1111').doneAt, yes.cards().length], ['here1111', yes.at, 0]);
  const no = open({ ...waits, talks: { lane: [asked('接着看', { at: T0 + 4 * MIN }), asked('@豆豆 可以，标成完成吧', { at: T0 + 3 * MIN, by: 'guest' })] } });
  assert.equal(code(await no.write({ action: 'accept', owner_said: '@豆豆 可以，标成完成吧' }, 'lane')), 'NOT_SAID');
  // What they said to Cindy itself there is passed on to the task with its marks.
  const passed = row('user', '可以，标成完成吧', T0 + 3 * MIN, { delivery: 'turn', autoReviewUserText: { kind: 'agent-request', request: { sessionId: 'desk', clientId: 'c', plainBody: true, delegatedText: '可以，标成完成吧' } }, origin: { kind: 'session', groupThread: { groupId: ROOM, groupName: '报名页', messageId: 'm-2', threadRootId: 'm-1' } } });
  const task = open({ ...waits, talks: { desk: [passed] } });
  assert.equal(code(await task.write({ action: 'accept', id: 'here1111', owner_said: '可以，标成完成吧' }, 'desk')), 'ok');
});

test('how a quote stands to what was said', () => {
  const said = '看过了，颜色对了。可以，标成完成吧！标题要不要改？\nLooks good. Mark it done, thanks.';
  assert.deepEqual([
    '可以，标成完成吧', '看过了，颜色对了。可以，标成完成吧', 'looks good', 'Mark it done, thanks', '“可以, 标成完成吧！”', '标题要不要改？', '标成完成吧', '颜色对了。可以，标成完成吧', 'Mark it done', '好', '', '。',
  ].map((q) => quoteIn(q, said)), ['yes', 'yes', 'yes', 'yes', 'yes', 'asks', 'part', 'part', 'part', 'no', 'no', 'no']);
  assert.deepEqual([quoteIn('可以了吗', '可以了吗'), quoteIn('就这么定', '就这么定'), quoteIn('版本 1.2 可以发', '版本 1.2 可以发。'), quoteIn('好', '')], ['asks', 'yes', 'yes', 'no']);
});

test('which sentences are a plain yes to being done', () => {
  const said = {
    yes: ['可以，标成完成吧', '做完直接标成完成', '不用再改了，完成吧', '没问题，验收', '验收通过', '通过', '标完成', '还可以，标成完成', 'Looks good. Mark it done.', 'No more changes, mark it done', "It's done", 'accept it when it works'],
    held: ['先别标成完成', '还没完成', '没做完', '改完再标成完成', '我看完再验收', '可以完成，但标题要改', '什么时候完成', '如果都对了就标成完成', '不算完成', "don't mark it done", 'Not done yet', 'mark it done after I have looked', 'done, except the title'],
    vague: ['可以', '好的', '看过了', '通过接口拿数据', 'unfinished', 'yes', '继续'],
  };
  for (const [want, list] of Object.entries(said)) assert.deepEqual(list.filter((x) => yesIn(x) !== want), [], want);
  // As the answer to that question a bare yes will do, and nothing but one.
  for (const question of ['要标成完成吗', '「暗色主题」要标成完成吗？', '可以验收了吗？', 'Shall I mark it done?']) {
    assert.deepEqual(['可以', '好的，可以', '没问题', '是的', '嗯嗯 可以的，谢谢', '要', '可以（推荐）', 'ok', 'Yes, please.', 'Looks good, thanks!', '👍🏻'].filter((x) => yesIn(x, question) !== 'yes'), [], question);
    assert.deepEqual(['标题有点窄', '好像窄了', '要改一下标题', '行距大一点', '蓝色', 'the title', 'okra', '?'].filter((x) => yesIn(x, question) !== 'vague'), [], question);
    assert.deepEqual(['不', '先不', '再等等', '不要', '可以，不过标题再改改', 'no', 'not yet', 'yes, but the title'].filter((x) => yesIn(x, question) !== 'held'), [], question);
  }
  assert.deepEqual(['顺便改一下说明？', '完成 3 处修改，顺便改一下说明？', 'Shall I change the title?', ''].filter((q) => yesIn('可以', q) !== 'vague'), []);
});

test('what the owner said of one requirement marks no other one done', async () => {
  const list = [WAITING.list[0], req('bbbb2222', 'Export Button', { reviewAt: T0 + 2 * MIN }), req('cccc3333', '暗色', { reviewAt: T0 + 2 * MIN })];
  const accept = async (id, said, talk) => code(await open({ list, talks: { desk: talk } }).write({ action: 'accept', id, owner_said: said }, 'desk'));
  const named = [own('暗色主题可以了，标成完成', T0 + 3 * MIN)];
  const question = [agent('「export button」做完了，要标成完成吗？'), own('可以', T0 + 4 * MIN)];
  const quoted = [own('> 「暗色主题」要标成完成吗？\n\n标成完成', T0 + 3 * MIN)];
  assert.deepEqual([await accept('aaaa1111', '暗色主题可以了，标成完成', named), await accept('bbbb2222', '暗色主题可以了，标成完成', named)], ['ok', 'NOT_SAID']);
  assert.deepEqual([await accept('bbbb2222', '可以', question), await accept('aaaa1111', '可以', question)], ['ok', 'NOT_SAID'], 'nor what they were asked of one');
  assert.deepEqual([await accept('aaaa1111', '标成完成', quoted), await accept('bbbb2222', '标成完成', quoted)], ['ok', 'NOT_SAID']);
  assert.equal(await accept('cccc3333', '暗色主题可以了，标成完成', named), 'ok', 'a name inside another one: both are named');
  assert.match((await open({ list, talks: { desk: named } }).write({ action: 'accept', id: 'bbbb2222', owner_said: '暗色主题可以了，标成完成' }, 'desk')).message, /另一个需求.*「验收」/);
  const lane = open({ ...SHARED, talks: { lane: [asked('年度预算可以了，标成完成', { at: T0 + 3 * MIN })] } });
  assert.equal(code(await lane.write({ action: 'accept', id: 'here1111', owner_said: '年度预算可以了，标成完成' }, 'lane')), 'NOT_SAID', 'also one that is told nowhere there');
});

// ── Which requirement ──

test('without a number: the one the conversation is in, else what it was handed and has not answered; several are asked about', async () => {
  const send = (at, more = {}) => ({ key: `k${at}`, kind: 'buddy', at: T0 + at, companionId: 'bot-dou', sessionId: 'main', ...more });
  const list = [req('inside11', '里面的', members('task:desk')), req('handed22', '派来的'), req('handed33', '也是派来的'), req('elses444', '给别人的')];
  const items = { handed22: { at: 1, text: '', sends: [send(1)] }, handed33: { at: 1, text: '', sends: [send(2, { endAt: T0 + 3 })] }, elses444: { at: 1, text: '', sends: [send(4, { companionId: 'bot-xing', sessionId: 'x' })] } };
  const talks = { desk: [own('接着做')], main: [own('接着做')], other: [own('接着做')] };
  const get = async (s, id) => { const r = await s.read({ action: 'get' }, id); return r.ok ? r.result.id : `${r.errorCode} ${r.message}`; };
  const s = open({ list, items, talks });
  assert.deepEqual([await get(s, 'desk'), await get(s, 'main')], ['inside11', 'handed22']);
  assert.match(await get(s, 'other'), /^NOT_FOUND 这条会话没有对应的需求/);
  const both = open({ list, items: { ...items, handed33: { at: 1, text: '', sends: [send(2)] } }, talks });
  const which = await get(both, 'main');
  assert.match(which, /^WHICH_ONE .*handed22 派来的、handed33 也是派来的/);
  assert.doesNotMatch(which, /里面的|给别人的/);
  // With all of them answered, the only one that waits for the owner is the one they mean.
  const over = open({ list: list.map((q) => (q.id === 'handed33' ? { ...q, reviewAt: T0 + 9 } : q)), items: { ...items, handed22: { at: 1, text: '', sends: [send(1, { endAt: T0 + 2 })] } }, talks: { main: [own('标成完成吧', T0 + 4 * MIN)] } });
  assert.equal((await over.write({ action: 'accept', owner_said: '标成完成吧' }, 'main')).result.id, 'handed33');
  // One that is done comes last; the whole line will do for its number.
  const past = open({ list: [{ ...list[0], doneAt: T0 }], talks });
  assert.equal(await get(past, 'desk'), 'inside11');
  assert.equal((await s.read({ action: 'get', id: reqMark('handed22', 'zh') }, 'desk')).result.id, 'handed22');
});

test('of what was handed into a group a buddy takes only what they were asked for, where they were asked', async () => {
  const to = (companionId, more = {}) => ({ key: companionId, kind: 'group', at: T0, companionId, group: HERE, ...more });
  const list = [req('douying1', '豆豆的'), req('xingyi22', '阿杏的')];
  const talks = { lane: [asked('做完了吗')], topic: [asked('另一件事', { root: 'm-9' })], main: [own('发好了吗')] };
  const seen = open({ list, items: { douying1: { at: 1, text: '', sends: [to('bot-dou', { seenAt: T0 + 9, sessionId: 'lane' })] }, xingyi22: { at: 1, text: '', sends: [to('bot-xing')] } }, talks });
  assert.equal((await seen.read({ action: 'get' }, 'lane')).result.id, 'douying1');
  assert.deepEqual(await codes(() => seen.read({ action: 'get' }, 'topic'), () => seen.read({ action: 'get' }, 'main')), ['NOT_FOUND', 'NOT_FOUND'], 'not in another topic, nor where they only posted it');
  assert.equal((await seen.read({ action: 'get', id: 'xingyi22' }, 'lane')).result.name, '阿杏的', 'by its number the other one as well');
});

// ── What each one does ──

test('list and get: how each stands, whom it was handed to and its conversations by name; in a group only how many', async () => {
  const entities = [
    { id: 'task:desk', kind: 'task', title: '调色板', status: 'running', lastActivityAt: T0 },
    { id: 'task:side', kind: 'task', title: '截图', status: 'done', lastActivityAt: T0 },
  ];
  const list = [
    req('aaaa1111', '暗色主题', members('task:desk', 'task:side', 'task:gone')), req('bbbb2222', '报名页', { reviewAt: T0 }), req('cccc3333', '旧的', { doneAt: T0 }),
    { id: 'grp-g1', members: [], reviewAt: T0 },
  ];
  const items = {
    aaaa1111: { at: 1, text: '四个页面都要对上', sends: [{ key: 'k', kind: 'buddy', at: T0, companionId: 'bot-dou', endAt: T0 + 5 }, { key: 'k2', kind: 'group', at: T0 + 9, companionId: 'bot-xing', group: HERE }], report: { text: '先交一版', at: T0 + 5, callId: 'call-1', sessionId: 'desk' } },
  };
  const s = open({ list, items, entities, issue: 'LAB-12', talks: { desk: [own('到哪了')], lane: [asked('到哪了')] } });
  const all = (await s.read({ action: 'list' }, 'desk')).result;
  assert.deepEqual(all.requirements, [
    { id: 'aaaa1111', name: '暗色主题', state: 'open', handed_to: '阿杏 · 群聊「报名页」', conversations: 3, at_work: 2 },
    { id: 'bbbb2222', name: '报名页', state: 'review', conversations: 0 },
  ]);
  assert.deepEqual((await s.read({ action: 'list', state: 'done' }, 'desk')).result.requirements.map((x) => [x.id, x.state]), [['cccc3333', 'done']]);
  const one = (await s.read({ action: 'get' }, 'desk')).result;
  assert.deepEqual([one.content, one.multica_issue, one.report, one.handed_to], ['四个页面都要对上', 'LAB-12', { text: '先交一版', at: new Date(T0 + 5).toISOString() }, [
    { to: '豆豆', at: new Date(T0).toISOString(), status: 'answered' }, { to: '阿杏 · 群聊「报名页」', at: new Date(T0 + 9).toISOString(), status: 'at_work' },
  ]]);
  assert.deepEqual(one.conversations, [{ title: '调色板', status: 'running' }, { title: '截图', status: 'done' }]);
  assert.match(one.next, /report/);
  // The title of a conversation that belongs to an issue of the board is for nobody else, here as in the summaries.
  const linked = open({ list, items: { aaaa1111: { at: 1, text: '', sends: [{ key: 'k', kind: 'chat', at: T0, entity: 'task:desk' }] } }, entities: [{ ...entities[0], hideInPhoto: true }, entities[1]] });
  const said = await linked.read({ action: 'get', id: 'aaaa1111' });
  assert.deepEqual([said.result.conversations.map((x) => x.title), said.result.handed_to[0].to], [['一条会话', '截图'], '一条会话']);
  assert.doesNotMatch(JSON.stringify([said, await linked.read({ action: 'list' })]), /调色板/);
  const there = (await s.read({ action: 'get', id: 'aaaa1111' }, 'lane')).result;
  assert.deepEqual([there.conversations, there.handed_to.map((x) => x.to)], [3, ['阿杏 · 群聊「报名页」']]);
  // With no office to look at, what is kept has to do.
  const blind = open({ list, items, office: false });
  assert.deepEqual((await blind.read({ action: 'list' })).result.requirements[0], { id: 'aaaa1111', name: '暗色主题', state: 'open', handed_to: '一位伙伴 · 群聊「报名页」', conversations: 3 });
});

test('create: a name, its text kept with it, and the conversation in it unless it is in another; one of the same name and a full list are told', async () => {
  const s = open({ list: [req('aaaa1111', '里面的', members('session:other'))], talks: { desk: [own('记一下')], other: [own('记一下')] } });
  const made = (await s.write({ action: 'create', name: `  导出\n${'长'.repeat(60)}`, content: '按时间筛选\r\n再导出' }, 'desk')).result;
  assert.deepEqual([[...made.name].length, made.state, made.this_conversation_joined, s.q(made.id).members], [40, 'open', true, [reqMemberKey('task:desk')]]);
  assert.equal(s.file.items[made.id].text, '按时间筛选\n再导出');
  const second = (await s.write({ action: 'create', name: '第二个' }, 'other')).result;
  assert.deepEqual([second.this_conversation_joined, s.q('aaaa1111').members.length], [false, 1], 'it stays where it was');
  assert.match(second.next, /另一个需求/);
  // A buddy's chat in a chat app goes nowhere by itself: they talk there about everything.
  const phone = open({ talks: { phone: [own('记一下')] } });
  const third = (await phone.write({ action: 'create', name: '第三个' }, 'phone')).result;
  await phone.write({ action: 'report', id: third.id, summary: '好了' }, 'phone');
  assert.deepEqual([third.this_conversation_joined, phone.q(third.id).members, /另一个/.test(third.next)], [false, [], false]);
  assert.equal((await phone.write({ action: 'join', id: third.id }, 'phone')).result.changed, true, 'unless it is asked for');
  assert.deepEqual(await codes(() => s.write({ action: 'create', name: '第二个' }, 'desk'), () => s.write({ action: 'create', name: ' \n ' }, 'desk')), ['ALREADY_THERE', 'INVALID_ARGS']);
  const full = open({ list: Array.from({ length: REQ_MAX }, (_, i) => req(`full${1000 + i}`, `第 ${i} 个`)) });
  assert.deepEqual([code(await full.write({ action: 'create', name: '再来一个', content: '写不下' })), full.kv.requirements.length, Object.keys(full.file.items).length], ['FULL', REQ_MAX, 0]);
  // A text that cannot be kept leaves no requirement without one.
  const broken = open({});
  broken.fail = 'file';
  await assert.rejects(broken.write({ action: 'create', name: '新的', content: '内容' }));
  assert.deepEqual(broken.kv.requirements, []);
});

test('edit: gives back how it was; nothing given or nothing new changes nothing', async () => {
  const s = open({ list: [req('aaaa1111', '旧名字')], items: { aaaa1111: { at: 1, text: '旧内容', sends: [] } } });
  const edit = (args) => s.write({ action: 'edit', id: 'aaaa1111', ...args });
  assert.deepEqual((await edit({ name: '新名字', content: '新内容' })).result.before, { name: '旧名字', content: '旧内容' });
  assert.deepEqual([s.q('aaaa1111').name, s.file.items.aaaa1111.text], ['新名字', '新内容']);
  const same = (await edit({ content: '新内容' })).result;
  assert.deepEqual([same.changed, 'before' in same, s.q('aaaa1111').name], [false, false, '新名字']);
  assert.deepEqual(await codes(() => edit({}), () => edit({ name: '  ' })), ['INVALID_ARGS', 'INVALID_ARGS']);
  assert.equal((await edit({ content: '' })).result.before.content, '新内容');
});

test('join: a task or a topic of its own goes in, also out of another; a buddy\'s own conversations do not', async () => {
  const s = open({ list: [req('aaaa1111', '甲', members('task:desk')), req('bbbb2222', '乙'), req('cccc3333', '丙', { doneAt: T0 })], items: { bbbb2222: { at: 1, text: '', sends: [{ key: 'k', kind: 'group', at: T0, companionId: 'bot-dou', group: HERE }] } }, talks: { desk: [own('归过去')], main: [own('归过去')], lane: [asked('归过去')], topic: [asked('归过去', { root: 'm-1' })], new: [own('归过去')] } });
  const join = (id, session) => s.write({ action: 'join', id }, session);
  const moved = (await join('bbbb2222', 'desk')).result;
  assert.deepEqual([moved.changed, s.q('aaaa1111').members, s.q('bbbb2222').members], [true, [], [reqMemberKey('task:desk')]]);
  assert.match(moved.next, /「甲」/);
  assert.equal((await join('bbbb2222', 'desk')).result.changed, false);
  assert.equal((await join('bbbb2222', 'topic')).result.changed, true);
  const refused = [await join('bbbb2222', 'main'), await join('bbbb2222', 'lane'), await join('bbbb2222', 'new'), await join('cccc3333', 'desk')];
  assert.deepEqual(refused.map(code), ['CANNOT_JOIN', 'CANNOT_JOIN', 'CANNOT_JOIN', 'DONE']);
  assert.match(refused[2].message, /添加会话/, 'one the office does not know');
  assert.equal(s.q('bbbb2222').members.length, 2);
});

test('conversations given with it go in, by their links or ids, and not the one that asks; those the office does not know are told', async () => {
  const link = (id, device = 'dev-1') => `cindy://session/${id}?device=${device}`;
  const from = { talks: { helper: [own('把这两条加到需求里')], main: [own('加一个')] }, who: { ...WHO, helper: { entity: 'task:helper', chat: '', companionId: '' }, 'dev-2::far': { entity: 'session:dev-2::far', chat: '', companionId: '' } } };
  const s = open({ list: [req('aaaa1111', '甲', members('session:other'))], ...from });
  const make = (name, conversations, session = 'helper') => s.write({ action: 'create', name, content: '按时间筛选', conversations }, session);
  const one = (await make('导出', [link('desk'), link('far', 'dev-2'), ' desk ', link('gone')])).result;
  assert.deepEqual(one, { id: one.id, name: '导出', state: 'open', conversations_joined: 2, not_found: [link('gone')], next: one.next });
  assert.deepEqual([s.q(one.id).members, s.file.items[one.id].text], [['task:desk', 'session:dev-2::far'].map(reqMemberKey), '按时间筛选']);
  assert.match(one.next, /归进去 2 条会话.*not_found/s);
  // One that is in another stays there, and is put in it when that is what they are asked for.
  const two = (await make('提醒', ['other'])).result;
  assert.deepEqual([two.conversations_joined, s.q(two.id).members, /有 1 条已经在别的需求里/.test(two.next)], [0, [], true]);
  const moved = (await s.write({ action: 'join', id: two.id, conversations: [link('other'), 'desk'] }, 'helper')).result;
  assert.deepEqual([moved.changed, moved.conversations_joined, s.q(two.id).members.length, s.q('aaaa1111').members, s.q(one.id).members.length], [true, 2, 2, [], 1]);
  assert.equal((await s.write({ action: 'join', id: two.id, conversations: ['desk'] }, 'helper')).result.changed, false);
  // A buddy's own conversation with the owner is in none; and nothing goes by what is no conversation.
  assert.deepEqual((await make('天气', ['main', 'cindy://session/%E0%A4%A', 'https://example.com'])).result.not_found, ['main', 'cindy://session/%E0%A4%A', 'https://example.com']);
  assert.deepEqual(await codes(() => s.write({ action: 'join', id: two.id, conversations: ['gone'] }, 'helper'), () => make('多', Array(21).fill('desk')), () => make('错', 'desk'), () => make('错', [7])), ['NOT_FOUND', 'INVALID_ARGS', 'INVALID_ARGS', 'INVALID_ARGS']);
  assert.ok(!s.kv.requirements.some((q) => q.name === '多' || q.name === '错'), 'nothing is made of a wrong call');
  assert.equal((await make('没给', [])).result.this_conversation_joined, true, 'none given: the one that asks');
});

test('in a group chat the owner can have conversations put in as well, and is told that it is not to be read there; nobody else can', async () => {
  const s = open({ talks: { topic: [asked('加到需求里', { root: 'm-1' })] } });
  const { result } = await s.write({ action: 'create', name: '导出', conversations: ['desk'] }, 'topic');
  assert.deepEqual([s.q(result.id).members, /群里查不到/.test(result.next)], [[reqMemberKey('task:desk')], true]);
  assert.equal(code(await s.read({ action: 'get', id: result.id }, 'topic')), 'NOT_FOUND');
  const guest = open({ list: [req('aaaa1111', '甲')], talks: { topic: [asked('加到需求里', { root: 'm-1', by: 'guest' })] } });
  assert.deepEqual(await codes(() => guest.write({ action: 'create', name: '导出', conversations: ['desk'] }, 'topic'), () => guest.write({ action: 'join', id: 'aaaa1111', conversations: ['desk'] }, 'topic')), ['NOT_THE_OWNER', 'NOT_THE_OWNER']);
});

test('report: it waits for the owner from now on, the conversation joins, and a card at the end of the turn asks them', async () => {
  const s = open({ list: [req('aaaa1111', '暗色主题', { reviewAt: T0 })], items: { aaaa1111: { at: 1, text: '', sends: [{ key: 'k', kind: 'chat', at: T0, entity: 'task:desk' }] } }, talks: { desk: [row('user', '【需求】暗色主题', T0, { sourcePlugin: { pluginId: 'office' }, delivery: 'turn', autoReviewUserText: '【需求】暗色主题' })] } });
  const r = (await s.write({ action: 'report', summary: '  四个页面都调好了\n\n\n\n在设置里看 ' }, 'desk', 'call-7')).result;
  assert.deepEqual([r.id, r.state, s.q('aaaa1111').reviewAt, s.q('aaaa1111').members], ['aaaa1111', 'review', s.at, [reqMemberKey('task:desk')]]);
  assert.deepEqual(s.file.items.aaaa1111.report, { text: '四个页面都调好了\n\n在设置里看', at: s.at, entity: 'task:desk', callId: 'call-7', sessionId: 'desk' });
  const [card] = s.cards();
  assert.deepEqual([s.cards().length, card.callId, card.v, card.html.includes('data-ghost-placement="turn-end"'), card.html.includes('req:accept:aaaa1111')], [1, 'call-7', 2, true, true]);
  assert.match(r.next, /卡片.*不要说已经完成/);
  assert.deepEqual(await codes(() => s.write({ action: 'report', summary: '  ' }, 'desk')), ['INVALID_ARGS']);
  // Handed in once more from there, the card before goes; the one of another conversation stays.
  await s.write({ action: 'report', summary: '又改了一版' }, 'desk', 'call-8');
  assert.deepEqual(s.cards().slice(1).map((m) => [m.callId, m.sourceCallId, m.supersededBy]), [['call-8', undefined, undefined], ['call-7', 'call-8', 'call-8']]);
  const away = open({ ...WAITING, talks: { other: [own('交一下')] } });
  await away.write({ action: 'report', id: 'aaaa1111', summary: '好了' }, 'other', 'call-9');
  assert.deepEqual(away.cards().map((m) => m.callId), ['call-9']);
});

test('report where no card can ask: the agent is told to; on one that is done it changes nothing', async () => {
  const lane = open({ ...SHARED, talks: { lane: [asked('做完说一声')] } });
  const r = (await lane.write({ action: 'report', summary: '合成一步了' }, 'lane')).result;
  assert.deepEqual([r.id, lane.posted.length, lane.q('here1111').members], ['here1111', 0, []]);
  assert.deepEqual(lane.file.items.here1111.report, { text: '合成一步了', at: lane.at, companionId: 'bot-dou' });
  assert.match(r.next, /在群里.*accept/);
  const old = open({ ...WAITING, cards: false, talks: { desk: [own('做吧')] } });
  assert.match((await old.write({ action: 'report', summary: '好了' }, 'desk')).result.next, /问主人要不要标成完成/);
  assert.equal(old.file.items.aaaa1111.report.callId, undefined);
  const done = open({ list: [req('aaaa1111', '暗色主题', { ...members('task:desk'), doneAt: T0 })], talks: { desk: [own('交一下')] } });
  const same = (await done.write({ action: 'report', summary: '又做了点' }, 'desk')).result;
  assert.deepEqual([same.state, same.changed, done.q('aaaa1111').doneAt, done.file.items.aaaa1111, done.posted.length], ['done', false, T0, undefined, 0]);
});

// ── The card's buttons ──

test('accept on the card, and taken back to since when it had waited', async () => {
  const s = open(WAITING);
  assert.equal(await s.click('req:accept:aaaa1111'), true);
  assert.deepEqual([s.q('aaaa1111').doneAt, s.posted.map((m) => m.type), s.answers()], [s.at, ['card-action-ack', 'card-update'], ['accepted']]);
  assert.match(words(s.cards()[0].html), /已验收/);
  const [undo] = s.cards()[0].html.match(/req:undo:[^"]+/);
  await s.click(undo);
  assert.deepEqual([s.q('aaaa1111').doneAt, s.q('aaaa1111').reviewAt], [undefined, T0 + 2 * MIN]);
  assert.match(words(s.cards()[1].html), /待验收 调好了 验收 继续做/);
});

test('a card looks first how the requirement stands: accepted in the office, deleted, or taken back meanwhile', async () => {
  const done = open({ ...WAITING, list: [{ ...WAITING.list[0], reviewAt: undefined, doneAt: T0 + 4 * MIN }] });
  await done.click('req:accept:aaaa1111');
  assert.deepEqual([done.q('aaaa1111').doneAt, done.cards()[0].html.includes(`req:undo:aaaa1111:${(T0 + 2 * MIN).toString(36)}`)], [T0 + 4 * MIN, true]);
  const gone = open({});
  await gone.click('req:accept:aaaa1111');
  assert.match(words(gone.cards()[0].html), /已经删掉了$/);
  const back = open(WAITING);
  await back.click('req:undo:aaaa1111');
  assert.deepEqual([back.q('aaaa1111').reviewAt, /待验收/.test(words(back.cards()[0].html))], [T0 + 2 * MIN, true]);
  const going = open({ list: [req('aaaa1111', '暗色主题')] });
  await going.click('req:undo:aaaa1111');
  assert.match(words(going.cards()[0].html), /进行中 验收 继续做/);
});

test('to go on, the owner\'s line goes back into that conversation the way a page sends one', async () => {
  const s = open({ ...WAITING, issue: 'LAB-12' });
  await s.click('req:again:aaaa1111', { prompt: ' 强调色再亮一点 ' });
  assert.deepEqual(s.sends, [{ id: 'aaaa1111', to: { kind: 'chat', entity: 'task:desk' }, say: '强调色再亮一点', again: true, known: true, issue: 'LAB-12' }]);
  assert.deepEqual([s.goes.length, s.answers(), words(s.cards()[0].html)], [0, ['accepted'], '暗色主题 已交回，继续做 「强调色再亮一点」']);
  // To a buddy in their own conversation; one who never had the text gets it.
  const buddy = open(WAITING);
  await buddy.click('req:again:aaaa1111', { sessionId: 'main', prompt: '再来' });
  assert.deepEqual([buddy.sends[0].to, buddy.sends[0].known], [{ kind: 'buddy', companionId: 'bot-dou' }, false]);
  // Also one that was accepted meanwhile: the owner wrote what is still to do.
  const done = open({ ...WAITING, list: [{ ...WAITING.list[0], reviewAt: undefined, doneAt: T0 }] });
  await done.click('req:again:aaaa1111', { prompt: '还有一处' });
  assert.equal(done.sends.length, 1);
});

test('what cannot be reached that way Cindy itself reaches; whatever fails is said beside the button, and nothing is changed', async () => {
  const s = open({ ...WAITING, sent: { ok: false, error: 'TARGET_UNAVAILABLE' } });
  await s.click('req:again:aaaa1111', { prompt: '再亮一点' });
  assert.deepEqual([s.goes[0].token, s.q('aaaa1111').reviewAt, s.q('aaaa1111').since], ['token-1', undefined, s.at]);
  assert.match(s.goes[0].text, /^【需求】暗色主题 · 继续做\n\n再亮一点\n\n需求编号 aaaa1111/);
  assert.match(words(s.cards()[0].html), /已交回/);
  const unknown = open({ ...WAITING, who: {} });
  await unknown.click('req:again:aaaa1111', { prompt: '再亮一点' });
  assert.deepEqual([unknown.sends.length, unknown.goes.length], [0, 1], 'a conversation the office does not know');
  for (const [error, note] of [['DELIVERY_UNCERTAIN', /不确定/], ['TASK_BUSY', /没有发出去/], ['TARGET_UNAVAILABLE', /收不到消息/]]) {
    const no = open({ ...WAITING, sent: { ok: false, error }, went: { ok: false } });
    await no.click('req:again:aaaa1111', { prompt: '再亮一点' });
    assert.deepEqual([no.q('aaaa1111').reviewAt, no.cards().length, no.answers().length], [T0 + 2 * MIN, 0, 2], error);
    assert.match(no.answers()[1], note, error);
    assert.equal(no.goes.length, error === 'TARGET_UNAVAILABLE' ? 1 : 0, `${error}: never sent twice`);
  }
  const broken = open(WAITING);
  broken.deps.book = { list: async () => { throw new Error('STORE_FAILED'); }, info: async () => new Map() };
  assert.deepEqual([await broken.click('req:accept:aaaa1111'), broken.answers()], [true, ['accepted', 'rejected: 没有成功，请再试一次。']]);
});

test('a full list takes none back, and a button of another card is not ours', async () => {
  const list = [req('aaaa1111', '暗色主题', { doneAt: T0 }), ...Array.from({ length: REQ_MAX }, (_, i) => req(`full${1000 + i}`, `第 ${i} 个`))];
  const s = open({ list });
  await s.click('req:undo:aaaa1111');
  await s.click('req:again:aaaa1111', { prompt: '再来' });
  assert.deepEqual([s.q('aaaa1111').doneAt, s.sends.length, s.answers().filter((a) => /放不下/.test(a)).length], [T0, 0, 2]);
  assert.deepEqual([await s.click('pr:merge'), await runReqClick(null, s.deps), s.posted.length], [false, false, 4]);
});

// ── Words, and what stands in the manifest ──

test('in English everything is in English, the card as well', async () => {
  const s = open({ ...WAITING, lang: 'en', talks: { desk: [own('Looks good. Mark it done.', T0 + 3 * MIN)], lane: [asked('hi', { by: 'guest' })], other: [own('hi')] }, list: [{ ...WAITING.list[0], name: 'Dark theme' }], items: { aaaa1111: { ...WAITING.items.aaaa1111, text: 'Four pages', report: undefined } } });
  const said = [
    await s.read({ action: 'list' }, 'desk'), await s.read({ action: 'get' }, 'desk'), await s.read({ action: 'get' }, 'other'), await s.read({ action: 'list' }, 'lane'), await s.write({ action: 'report', summary: 'Done' }, 'desk'),
    await s.write({ action: 'accept', owner_said: 'Mark it' }, 'desk'), await s.write({ action: 'accept', owner_said: 'Mark it done' }, 'desk'), await s.write({ action: 'edit', id: 'aaaa1111', name: 'New name' }, 'desk'), await s.write({ action: 'nothing' }),
  ];
  assert.deepEqual(said.map(code), ['ok', 'ok', 'NOT_FOUND', 'NOT_THE_OWNER', 'ok', 'NOT_SAID', 'ok', 'ok', 'INVALID_ARGS']);
  assert.doesNotMatch(JSON.stringify([said, s.cards().map((m) => words(m.html))]), /[㐀-鿿]/);
  assert.match(words(s.cards()[0].html), /^Dark theme To review Done Accept Keep going$/);
  assert.ok(said.every((r) => (r.ok ? r.result.next : r.message).length > 10), 'each says what now');
  // Which one is looked up at the moment; Chinese when it cannot be.
  s.deps.lang = async () => 'en';
  assert.match((await s.read({ action: 'nothing' })).message, /^action is/);
  s.deps.lang = async () => { throw new Error('STORE_FAILED'); };
  assert.match((await s.read({ action: 'nothing' })).message, /^action 填/);
});

test('what Cindy adds to an input is taken out of it: the other tools refuse a field they do not know', () => {
  assert.deepEqual(takeSession({ action: 'issue', key: 'LAB-1', session_context: { session_id: 'desk', workdir: '/tmp/x' } }), { args: { action: 'issue', key: 'LAB-1' }, session: 'desk' });
  assert.deepEqual([takeSession({ op: 'hello' }), takeSession({ session_context: { session_id: null } }), takeSession(undefined)], [{ args: { op: 'hello' }, session: '' }, { args: {}, session: '' }, { args: undefined, session: '' }]);
});

test('ghost.json: the two tools as they are, in both languages, asked for nothing each time; the hint for agents names the line they go by', async () => {
  const json = (file) => JSON.parse(fs.readFileSync(path.join(plugin, file), 'utf8'));
  const g = json('ghost.json');
  const zh = json('locales/zh-CN.json');
  assert.deepEqual([g.sessionContext, g.card], [true, {}]);
  const s = open({});
  for (const name of REQ_TOOLS) {
    const tool = g.tools.find((t) => t.name === name);
    assert.deepEqual([tool.approval, tool.exposure, tool.parameters.required, tool.parameters.additionalProperties], ['auto', undefined, ['action'], false], name);
    for (const action of tool.parameters.properties.action.enum) {
      const r = await s.call(name, { action });
      assert.ok(r.ok || !r.message.startsWith('action'), `${name} ${action}`);
      assert.ok(tool.description.includes(`${action}:`) && new RegExp(`${action} `).test(zh.tools[name].description), `${name}: ${action} is described`);
    }
    const fields = Object.entries(tool.parameters.properties);
    assert.deepEqual(Object.keys(zh.tools[name].parameters), fields.map(([k]) => `/properties/${k}`), name);
    assert.ok(fields.every(([k, v]) => v.description && /[㐀-鿿]/.test(zh.tools[name].parameters[`/properties/${k}`].description)), name);
    for (const text of [tool.description, zh.tools[name].description]) assert.ok(text.length <= 1024, `${name}: ${text.length}`);
  }
  assert.match(g.whenToUse, /Requirement no\. …/);
  assert.match(zh.whenToUse, /需求编号 …/);
  assert.ok(g.whenToUse.length <= 300 && zh.whenToUse.length <= 300);
});
