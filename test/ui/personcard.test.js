// What the card of somebody says (src/ui/personcard.js): one thing first, in every state they can be in, and their work in one list.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { DETAILS, ROWS_SHOWN, cardState, cardSay, cardRows, cardWork, cardFacts, cardOpens, factFrom, factRecap, factReq } from '../../src/ui/personcard.js';
import { STRINGS, makeT, hasString } from '../../src/shared/i18n.js';
import { STUCK_AFTER_MS } from '../../src/office/cues.js';

const MIN = 60000;
const now = Date.parse('2026-12-24T14:20:00+08:00');
const [zh, en] = ['zh-CN', 'en'].map(makeT);
const words = { t: zh, lang: 'zh', now };
const who = (more) => ({ id: 'task:x', kind: 'task', title: '排时间表', status: 'idle', lastActivityAt: now - 9 * MIN, interactions: [], ...more });
const text = (html) => html.replace(/<[^>]*>/g, '|').replace(/\|+/g, '|').replace(/^\||\|$/g, '');

test('the words are there in both languages, and none is left over', () => {
  const keys = Object.keys(STRINGS['zh-CN'] || STRINGS.zh).filter((k) => k.startsWith('pc_'));
  assert.ok(keys.length > 40);
  const code = ['ui/personcard', 'app'].map((f) => fs.readFileSync(new URL(`../../src/${f}.js`, import.meta.url), 'utf8')).join('\n');
  for (const k of keys) {
    assert.ok(hasString('en', k) && hasString('zh-CN', k), k);
    assert.ok(k.startsWith('pc_wait_') || code.includes(`'${k.replace(/_one$/, '')}'`), `${k} is used`);
  }
});

test('how somebody is doing, in a word and for how long', () => {
  const say = (more, extra) => { const { tone, word, more: rest } = cardState(who(more), { ...words, ...extra }); return [tone, word, rest]; };
  const ask = (kind) => ({ status: 'awaiting', interactions: [{ kind, title: 'x' }] });
  assert.deepEqual(say(ask('question')), ['wait', '等你回答', '9 分钟了']);
  assert.deepEqual([say(ask('permission'))[1], say(ask('plan'))[1], say(ask('other'))[1], say({ status: 'awaiting' })[1]], ['等你允许', '等你看计划', '等你确认', '等你确认']);
  assert.deepEqual(say({ ...ask('question'), lastActivityAt: now - 5000 })[2], '', 'just now: nothing about how long');
  assert.deepEqual(say({ status: 'error', lastActivityAt: now - 2 * MIN }), ['error', '出错了', '停了 2 分钟']);
  assert.deepEqual(say({ status: 'running', startedAt: now - 14 * MIN }), ['live', '工作中', '已经 14 分钟']);
  assert.deepEqual(say({ status: 'running', startedAt: 0, lastActivityAt: now }), ['live', '工作中', '刚刚有动静']);
  assert.deepEqual(say({ status: 'running', startedAt: now - 40 * MIN, quietSince: now - STUCK_AFTER_MS }), ['wait', '可能卡住了', '20 分钟没有动静']);
  assert.deepEqual(say({ status: 'done' }), ['done', '做完了', '9 分钟前']);
  assert.deepEqual(say({ status: 'done', unread: true }, { away: '在下棋' }), ['done', '有新回复', '9 分钟前，在下棋']);
  assert.deepEqual(say({}), ['idle', '空闲', '9 分钟前有动静']);
  assert.deepEqual(say({ quiet: true, status: 'running' }).slice(0, 2), ['live', '工作中'], 'whoever is at it is not quiet');
  assert.deepEqual(say({ quiet: true, lastActivityAt: now - 4 * 1440 * MIN }), ['idle', '没有动静', '4 天前有动静']);
  assert.deepEqual(say({ status: 'offline', lastActivityAt: 0 }), ['idle', '离线', '']);
  // A buddy whose task asks: that is what they wait for, whatever they are at themselves, as long as the task has.
  assert.deepEqual(say({ status: 'done' }, { ask: { kind: 'permission' }, askedAt: now - 34 * MIN }), ['wait', '等你允许', '34 分钟了']);
  assert.deepEqual(say({ status: 'done' }, { ask: { kind: 'question' } }), ['wait', '等你回答', '']);
  assert.equal(cardState(who({ status: 'error', lastActivityAt: now - 2 * MIN }), { ...words, t: en, lang: 'en' }).more, 'for 2 min');
});

test('one thing to read: why they stopped, what they are doing, or what came of it', () => {
  const say = (more, extra) => text(cardSay(who(more), { ...words, ...extra }));
  assert.equal(say({ status: 'error', errorText: 'a < b' }), 'a &lt; b');
  assert.equal(say({ status: 'error', errorText: 'x', usageLimit: true }), '撞到用量上限');
  assert.equal(say({ status: 'running', summary: '改首页', phase: 'thinking' }), '改首页|这一步在思考');
  assert.equal(say({ status: 'running', phase: 'searching-files' }), '在找文件');
  assert.equal(say({ status: 'running', phase: 'searching-files', phaseInferred: true }), '看样子在找文件', 'a guess is called one');
  assert.equal(say({ status: 'running', kind: 'companion', via: '春游' }), '在忙「春游」');
  assert.equal(say({ status: 'running' }), '', 'nothing known: no bubble');
  assert.equal(say({ status: 'awaiting', interactions: [{ kind: 'permission', title: 'Bash' }] }), '运行命令|要在 Cindy 里处理');
  // What came of it: the answer, or the summary as long as nothing came after that.
  const reply = { text: '**排好了**' }, recap = { text: '排了三天的时间表', made: now, at: 0, count: 0 };
  assert.equal(say({ status: 'done', reply }), '排好了');
  assert.equal(say({ status: 'done', reply }, { recap, when: '14:20' }), '排了三天的时间表|会话总结，14:20');
  assert.equal(say({ status: 'done', reply }, { recap: { ...recap, made: now - 30 * MIN } }), '排好了');
  assert.equal(say({ status: 'done' }, { recap: { ...recap, made: now - 30 * MIN } }), '排了三天的时间表|会话总结', 'an old one is better than nothing');
  assert.match(cardSay(who({ status: 'done' }), { ...words, recap: { ...recap, count: 3 } }), /data-stages="true"[^>]*>查看全部阶段（3）/);
  // A buddy's older answer only where there is nothing else; their day in any case.
  const buddy = { kind: 'companion', reply };
  assert.deepEqual([say(buddy), say(buddy, { alone: true }), say({ ...buddy, status: 'done' })], ['', '排好了', '排好了']);
  assert.deepEqual([say(buddy, { day: '第 100 天' }), say({ ...buddy, status: 'done' }, { day: '第 100 天' })], ['第 100 天', '排好了|第 100 天']);
  // A long one is cut until all of it is asked for.
  const long = { status: 'done', reply: { text: '字'.repeat(200) } };
  assert.match(cardSay(who(long), words), /class="pc-text is-cut".*aria-expanded="false">展开全部/);
  assert.match(cardSay(who(long), { ...words, whole: true }), /class="pc-text">.*aria-expanded="true">收起/);
  assert.match(cardSay(who({ status: 'done', reply: { text: 'a\nb\nc\nd\ne\nf' } }), words), /is-cut/);
});

test('the summary has a row of its own where the bubble says something else', () => {
  const recap = { text: '排时间表 <b>', made: now, at: 0, count: 2 };
  assert.equal(factRecap(who({ status: 'done', reply: { text: 'x' } }), recap, '', false, zh), null, 'the bubble has it');
  assert.equal(factRecap(who({ status: 'running' }), null, '', false, zh), null);
  for (const status of ['running', 'awaiting', 'error']) {
    const row = factRecap(who({ status }), recap, '12/24', false, zh);
    assert.deepEqual([row[0], text(row[1]), text(row[2]), text(row[3])], ['总结', '12/24', '查看全部阶段（2）', '排时间表 &lt;b&gt;'], status);
  }
});

/** A buddy with this work: chats of theirs, and what they sent. */
function buddyWith({ chats = [], sent = [] }) {
  const buddy = { id: 'companion:b', kind: 'companion', name: '小葵', status: 'idle', sideChats: chats };
  return [buddy, new Map([buddy, ...sent.map((x) => ({ kind: 'task', sentBy: 'companion:b', sentIn: null, interactions: [], ...x }))].map((x) => [x.id, x]))];
}
const list = (rows, more = {}) => cardWork(rows, { ...words, title: '最近的活', groupOf: (e) => e.g || null, chatName: (e) => e.sentIn.title, name: (e) => e.title, ...more });
/** Its lines: [where it goes, the words]. */
const lines = (html) => [...html.matchAll(/<li[\s\S]*?<\/li>/g)].map(([li]) => [/data-(?!out)([\w-]+)="/.exec(li)?.[1], text(li)]);

test('their work in one list, what needs the owner first; each says what it is and where it came from', () => {
  const at = (n) => now - n * MIN;
  const [buddy, all] = buddyWith({
    chats: [{ id: 'session:c1', title: '核对名额', status: 'running', lastActivityAt: at(3), g: { name: '春游', color: 'teal', auto: true } }, { id: 'session:c2', title: '值班', status: 'idle', lastActivityAt: at(50) }],
    sent: [
      { id: 'task:1', title: '排时间表', status: 'done', lastActivityAt: at(9), sentIn: { id: 'session:c9', title: '看进度', group: false } },
      { id: 'task:2', title: '订车', status: 'awaiting', lastActivityAt: at(4), interactions: [{ kind: 'question', title: '几点出发？' }] },
      { id: 'task:3', title: '订餐', status: 'error', errorText: '网络断开', lastActivityAt: at(5) },
      { id: 'task:4', title: '买票', status: 'running', lastActivityAt: at(1), quietSince: at(25) },
      { id: 'task:5', title: '写通知', status: 'done', lastActivityAt: at(20), g: { name: '春游', color: 'teal', auto: true } },
      { id: 'task:6', title: '旧的', status: 'idle', quiet: true, lastActivityAt: at(5000) },
    ],
  });
  const rows = cardRows(buddy, all, [{ id: 'session:w', kind: 'worker', title: '查天气', status: 'running', phase: 'searching', lastActivityAt: now }]);
  const html = list(rows, { total: 25 });
  assert.match(text(html), /^最近的活\|9\|一共做过 25 个\|/);
  assert.deepEqual(lines(html), [
    ['pick', '订车|等你处理|等你回答：几点出发？|4 分钟前|打开'],
    ['pick', '订餐|出错了|网络断开|5 分钟前|打开'],
    ['pick', '查天气|工作中|请来帮忙的专家，在搜索|刚刚|打开'],
    ['pick', '买票|工作中|25 分钟没有动静，可能卡住了|1 分钟前|打开'],
    ['lane', '核对名额|工作中|在群聊「春游」里|3 分钟前|打开'],
    ['pick', '排时间表|做完了|派出去的任务，来自「看进度」|9 分钟前|打开'],
    ['sent-more', '还有 2 件'],
    ['quiet', '还有 1 件没有动静'],
  ]);
  assert.equal(lines(html).filter(([to]) => to === 'pick' || to === 'lane').length, ROWS_SHOWN);
  const whole = lines(list(rows, { all: true, quietOpen: true })).slice(6);
  assert.deepEqual(whole, [
    ['pick', '写通知|做完了|派出去的任务，来自「春游」|20 分钟前|打开'],
    ['lane', '值班|空闲|另一条对话|50 分钟前|打开'],
    ['quiet', '没有动静的 1 件'],
    ['pick', '旧的|没有动静|3 天前|打开'],
  ]);
  assert.equal(list([]), '');
});

test('empty desks alone: the first few are there, the rest behind a press', () => {
  const quiet = Array.from({ length: 5 }, (_, i) => ({ e: { id: `task:${i}`, title: `旧 ${i}`, quiet: true, status: 'idle', lastActivityAt: now - 9000 * MIN }, what: 'sent' }));
  assert.deepEqual(lines(list(quiet)).map(([, x]) => x.split('|')[0]), ['旧 0', '旧 1', '旧 2', '还有 2 件没有动静']);
  assert.equal(lines(list(quiet, { quietOpen: true })).length, 5);
  assert.equal(lines(list(quiet.slice(0, 3))).length, 3);
});

test('the buddy’s own chat is a row where the card is about something else, with the last thing they said', () => {
  const buddy = { id: 'companion:b', kind: 'companion', title: '小葵', status: 'done', reply: { text: '## 好了\n\n都订好了' }, lastActivityAt: now - MIN, sideChats: [] };
  assert.deepEqual(lines(list(cardRows(buddy, new Map([[buddy.id, buddy]]), [], true))), [['chat', '和你的对话|做完了|好了 都订好了|1 分钟前']]);
  assert.deepEqual(cardRows(buddy, new Map([[buddy.id, buddy]])), []);
});

test('nothing that people wrote is taken for markup', () => {
  const bad = '<img src=x onerror=alert(1)>"\'';
  const [buddy, all] = buddyWith({ sent: [{ id: `task:${bad}`, title: bad, status: 'error', errorText: bad, lastActivityAt: now }] });
  const q = { name: bad, color: 'teal' };
  const html = [
    list(cardRows(buddy, all), { title: bad }), cardSay(who({ status: 'error', errorText: bad, via: bad }), words), cardSay(who({ status: 'done', reply: { text: bad } }), { ...words, day: bad }),
    cardFacts([factReq(q, bad, bad, zh), factFrom({ group: { ...q, auto: true }, title: bad, words: '' }, zh), factFrom({ chat: { id: `session:${bad}`, title: bad } }, zh), factRecap(who({ status: 'running' }), { text: bad, count: 1 }, bad, false, zh)]),
  ].join('');
  assert.ok(!html.includes('<img') && !/="[^"]*"'/.test(html));
});

test('where it belongs: the group with the way there, else the chat, which opens when it is one; the requirement and its button', () => {
  const g = factFrom({ group: { name: '春游', color: 'teal', auto: true }, title: '订车', words: '<p>x</p>' }, zh);
  assert.deepEqual([g[0], text(g[1]), text(g[2]), g[3]], ['来自', '群聊「春游」', '去群聊', '<p>x</p>'].map((x, i) => (i === 1 ? ` ${x}` : x)));
  const chat = factFrom({ chat: { id: 'session:c9', title: '看进度' } }, zh);
  assert.deepEqual([chat[1], text(chat[2]), /data-chat="session:c9"/.test(chat[2])], ['「看进度」', '打开', true]);
  assert.equal(factFrom({ chat: { id: 'group:1', title: '春游' } }, zh)[2], '', 'known by its name alone');
  assert.deepEqual([text(factReq(null, 'task:x', '订车', zh)[1]), text(factReq(null, 'task:x', '订车', zh)[2])], ['还没有', '归到需求…']);
  assert.deepEqual(text(factReq({ name: '出游', color: 'rose' }, 'task:x', '订车', zh)[2]), '更换');
});

test('the button at the foot is called by what there is to do', () => {
  const word = (more) => zh(cardOpens(who(more), now));
  assert.deepEqual([word({ status: 'awaiting' }), word({ status: 'error' }), word({ status: 'running', quietSince: now - STUCK_AFTER_MS }), word({ status: 'done' }), word({ status: 'running' }), word({})],
    ['去回答', '去看看', '去看看', '看结果', '打开对话', '打开对话']);
});

test('without a choice it is the card', () => {
  assert.deepEqual(DETAILS, ['card', 'list']);
});
