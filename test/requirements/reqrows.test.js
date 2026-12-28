// A conversation on the requirements' page opens in its row (workbench/reqs.js): what a group chat said that it is at (ui/askedwords.js), how far it is,
// and the ways to it: in Cindy, in the group chat, in the office. The same words stand in the details of whoever is at it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AskedWords, askedHtml, fewLines, fromGroup } from '../../src/ui/askedwords.js';
import { makeT } from '../../src/shared/i18n.js';
import { lane, reqOffice, reqSnapshot, settle, stored } from '../helpers/reqoffice.js';

const MIN = 60000;
const zh = makeT('zh-CN');
const GA = 'grp-ga:open', LANE = 'session:l1', SENT = 'task:k3', OWN = 'task:k1';

/** What a group chat said, as the logic page answers it. */
const words = (text, more = {}) => ({ by: '小周', text, at: Date.now() - 3 * MIN, group: { key: 'ga', name: '风筝群' }, itself: false, url: 'cindy://session/l1?message=m1', open: { kind: 'session', sessionId: 'l1', fallbackCompanionId: 'b1' }, ...more });

/** The office with 小葵 at work in 风筝群, a task that was sent from there, and a requirement of the owner's with a task of its own. */
async function office({ said = {}, link = true, ...more } = {}) {
  const now = Date.now();
  const snap = reqSnapshot(now, { lanes: [lane('l1', 'b1', '群聊·小葵 · 风筝节报名', now, { phase: 'running', ago: MIN })] });
  const task = snap.projects.items[0].tasks.find((t) => t.id === 'k3');
  Object.assign(task, { status: 'running', lastActivityAt: now - 2 * MIN, sender: { id: 'l1', title: '群聊·小葵 · 风筝节报名', chat: 'group', companionId: 'b1' }, recap: { text: '时间表排到了下午，还差风速。', made: now - MIN, at: now - MIN, count: 1 } });
  delete task.companionId;
  const v = await reqOffice({ snap, list: [stored('aaaa1111', '风筝节', [OWN])], ...more });
  Object.assign(v.logic.words, said);
  v.went = [];
  if (link !== null) v.logic.bridge.openLink = async (url) => { v.went.push(url); return link; };
  const { openLink, request } = v.logic.bridge;
  v.logic.bridge.request = async (type, payload, ms) => (type === 'open' ? (v.went.push(payload.target.sessionId || payload.target.taskId), { ok: true }) : request(type, payload, ms));
  assert.equal(Boolean(openLink), link !== null);
  v.row = (card, id) => v.card(card).querySelectorAll('.req-member').find((li) => li.dataset.rowId === id);
  v.press = async (el) => { v.click(el); await settle(); };
  v.asked = () => v.logic.asked.filter(([type]) => type === 'asked').map(([, a]) => a.id);
  v.told = () => v.$('reqNote').textContent;
  v.app.bench.open('reqs');
  await settle();
  return v;
}
const roles = (li) => li.querySelectorAll('[data-role]').map((b) => b.dataset.role);

test('a row of a group chat’s card opens where it is, on what was said there, how far it is and three ways to it; pressed again it closes', async () => {
  const v = await office({ said: { k3: words('@小葵 排一张 **起飞** 时间表\n\n别排太早') } });
  const row = () => v.row(GA, SENT);
  assert.deepEqual([roles(row()), v.asked()], [['member', 'open'], []], 'nothing is looked for before somebody looks');
  await v.press(v.ctl(row(), 'member'));
  assert.equal(v.app.bench.size, 'dock', 'the page stays');
  assert.equal(v.app.selectedId, null);
  assert.deepEqual([v.ctl(row(), 'member').getAttribute('aria-expanded'), v.doc.activeElement === v.ctl(row(), 'member')], ['true', true]);
  assert.deepEqual([roles(row()), v.asked()], [['member', 'asked', 'latest', 'open', 'group', 'desk'], ['k3']]);
  const said = () => v.ctl(row(), 'asked');
  assert.match(said().querySelector('small').textContent, /^群里的原话 · 小周 · (今天|昨天) \d\d:\d\d$/);
  assert.equal(said().querySelector('span').textContent, '@小葵 排一张 起飞 时间表\n别排太早', 'a few lines, no empty one among them');
  await v.press(said());
  assert.deepEqual([said().getAttribute('aria-expanded'), said().querySelector('span').textContent], ['true', '@小葵 排一张 起飞 时间表\n\n别排太早']);
  assert.match(v.ctl(row(), 'latest').textContent, /^总结 · .*时间表排到了下午，还差风速。$/);
  assert.match(row().querySelector('.req-member-where').textContent, /^kite-tracker · .*最近动静 2 分钟前$/);
  // As it goes on, it stays open and nothing is asked again.
  await v.live({ status: {}, lanes: [lane('l1', 'b1', '群聊·小葵 · 风筝节报名', Date.now(), { phase: 'running', ago: 0 })] });
  assert.deepEqual(v.asked(), ['k3']);
  await v.press(v.ctl(v.row(GA, LANE), 'member'));
  assert.deepEqual([v.asked(), roles(v.row(GA, LANE))], [['k3', 'l1'], ['member', 'open', 'group', 'desk']], 'nothing was found for this one: the ways alone');
  await v.press(v.ctl(v.row(GA, LANE), 'member'));
  assert.deepEqual(roles(v.row(GA, LANE)), ['member', 'open']);
});

test('to the conversation, to the group chat, to the person: each where it says', async () => {
  const v = await office({ said: { k3: words('排时间表') } });
  await v.press(v.ctl(v.row(GA, SENT), 'member'));
  const go = (role) => v.press(v.ctl(v.row(GA, SENT), role));
  await go('open');
  await go('group');
  assert.deepEqual(v.went, ['k3', 'cindy://session/l1?message=m1']);
  assert.equal(v.told(), zh('asked_atLane', { name: '小葵' }), 'and it says what opened');
  await go('desk');
  assert.equal(v.app.selectedId, SENT);
});

test('what the group itself gave out opens at that message; a page that cannot follow links opens the conversation', async () => {
  let v = await office({ said: { k3: words('排时间表', { itself: true, url: 'cindy://session/k3?message=m9', open: { kind: 'session', sessionId: 'k3' } }) } });
  const go = async () => { await v.press(v.ctl(v.row(GA, SENT), 'member')); await v.press(v.ctl(v.row(GA, SENT), 'group')); };
  await go();
  assert.deepEqual([v.went, v.told()], [['cindy://session/k3?message=m9'], zh('asked_itself')]);
  for (const link of [null, false]) {
    v = await office({ link, said: { k3: words('排时间表') } });
    await go();
    assert.deepEqual([v.went.at(-1), v.told()], ['l1', ''], 'nothing is said of a message it did not go to');
  }
});

test('when the message is not found the way leads to the conversation it was sent from; a failed look is no answer and is made again', async () => {
  const v = await office({ said: { k3: new Error('TIMEOUT') } });
  await v.press(v.ctl(v.row(GA, SENT), 'member'));
  assert.equal(v.ctl(v.row(GA, SENT), 'asked'), null);
  await v.press(v.ctl(v.row(GA, SENT), 'group'));
  assert.deepEqual([v.asked(), v.went], [['k3', 'k3'], ['l1']]);
  v.logic.words.k3 = words('排时间表');
  await v.press(v.ctl(v.row(GA, SENT), 'group'));
  assert.equal(v.went.at(-1), 'cindy://session/l1?message=m1');
  assert.equal(v.ctl(v.row(GA, SENT), 'asked').querySelector('span').textContent, '排时间表', 'and there it is');
});

test('what the requirement was handed in with is not said a second time by its conversation', async () => {
  const recap = '时间表排到了下午，还差风速。';
  for (const [text, twice] of [[recap, false], ['排好了', true]]) {
    const v = await office({ items: { aaaa1111: { text: '', sends: [], report: { text, at: Date.now() - MIN } } } });
    v.kv.value.requirements = [stored('aaaa1111', '风筝节', [SENT], { reviewAt: Date.now() })];
    await v.app._readReqs(true);
    await settle();
    await v.press(v.ctl(v.row('aaaa1111', SENT), 'member'));
    assert.equal(Boolean(v.ctl(v.row('aaaa1111', SENT), 'latest')), twice, text);
  }
});

test('a conversation of the owner’s requirement opens as well: no group chat to go to, and it can be taken out', async () => {
  const v = await office();
  const row = () => v.row('aaaa1111', OWN);
  await v.press(v.ctl(row(), 'member'));
  assert.deepEqual([roles(row()), v.asked()], [['member', 'open', 'desk', 'out'], []]);
  await v.press(v.ctl(row(), 'out'));
  assert.deepEqual(v.app.ops.at(-1), { kind: 'assign', entityId: OWN, id: null });
});

test('while the words are on their way the row says so, and they come into it; the details of the person have them too', async () => {
  const v = await office({ said: { k3: words('排时间表\n<b>别排太早</b>') } });
  const come = v.logic.wait();
  v.click(v.ctl(v.row(GA, SENT), 'member'));
  assert.equal(v.row(GA, SENT).querySelector('.said').textContent, zh('asked_busy'));
  come();
  await settle();
  assert.equal(v.ctl(v.row(GA, SENT), 'asked').querySelector('span').textContent, '排时间表\n<b>别排太早</b>');
  v.app._bindUi();
  v.app.prefs.details = 'list'; // as a card: test/app/detailscard.test.js
  await v.press(v.ctl(v.row(GA, SENT), 'desk'));
  const dd = () => v.$('spFields').querySelectorAll('dd').find((x) => x.querySelector('[data-asked]'));
  assert.ok(dd().textContent.startsWith('小葵在「风筝群」群里派的'));
  assert.equal(dd().querySelector('b'), null);
  await v.press(dd().querySelector('[data-asked="words"]'));
  assert.equal(dd().querySelector('[data-asked="words"]').getAttribute('aria-expanded'), 'true');
  await v.press(dd().querySelector('[data-asked="go"]'));
  assert.equal(v.went.at(-1), 'cindy://session/l1?message=m1');
  assert.deepEqual(v.asked(), ['k3'], 'looked for once for both');
});

test('nothing that was said in a real group chat stays when the page turns to the demo', async () => {
  const v = await office({ said: { k3: words('只有自己人看的话') } });
  await v.press(v.ctl(v.row(GA, SENT), 'member'));
  assert.equal(v.app.askedWords.known.size, 1);
  v.app._dataSwitched();
  assert.equal(v.app.askedWords.known.size, 0);
});

test('the words are kept for the last looked at, and looked for again when there may be others, not more than once a minute', async () => {
  let now = 1000;
  const asked = [], came = [];
  let answer = (id) => ({ ok: true, asked: { text: id } });
  const k = new AskedWords({ now: () => now, came: (id) => came.push(id), ask: (id) => { asked.push(id); return answer(id); } });
  assert.deepEqual([k.of('task:a').busy, k.of('task:a').busy, asked], [true, true, ['a']]);
  assert.deepEqual([await k.found('task:a'), k.of('task:a').busy, came], [{ text: 'a' }, false, ['task:a']]);
  k.of('task:a', 5);
  assert.equal(asked.length, 1, 'too soon');
  now += 61000;
  k.of('task:a');
  assert.equal(asked.length, 1, 'nothing new');
  answer = () => ({ ok: true, asked: { text: 'a2' } });
  k.of('task:a', 5);
  assert.equal(k.of('task:a', 5).asked.text, 'a', 'the old ones until the others are there');
  assert.equal((await k.found('task:a', 5)).text, 'a2');
  // It fails: what is known stays.
  now += 61000;
  answer = () => Promise.reject(new Error('gone'));
  k.of('task:a', 6);
  await settle();
  assert.equal(k.of('task:a', 6).asked.text, 'a2');
  answer = () => ({ ok: true, asked: null });
  for (let i = 0; i < 50; i++) k.of(`session:dev::${i}`);
  await settle();
  assert.deepEqual([k.known.size, asked.at(-1)], [40, 'dev::49']);
});

test('who has something from a group chat, and the words as they are shown', () => {
  assert.deepEqual([{ sentIn: { group: true } }, { sentIn: { group: false } }, { sentIn: null }, { group: true }, { group: false }, null].map(fromGroup), [true, false, false, true, false, false]);
  assert.equal(fewLines('一\n\n二\n \n三'), '一\n二\n三');
  const html = (k, more) => askedHtml(k, { t: zh, lang: 'zh', attrs: 'data-x="1"', ...more });
  assert.deepEqual([html({ busy: false }), html({ busy: false, asked: null })], ['', '']);
  assert.ok(html({ asked: { by: '<i>', text: '<b>x</b>', at: 0 } }).includes('群里的原话 · &lt;i&gt;</small><span>&lt;b&gt;x&lt;/b&gt;</span>'));
  assert.ok(html({ asked: { by: '', text: '```\n```', at: 0 } }).includes(zh('asked_empty')));
});
