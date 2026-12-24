// Writing a requirement and handing it out in the page (workbench/reqs.js, workbench/reqform.js, app.js): its form, the words that go along, whom
// it goes to, and what its card tells of that. Behind the page stands what the logic page does with it (test/helpers/reqoffice.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { reqMemberKey } from '../../src/requirements/requirements.js';
import { sendError, toKey, toOf } from '../../src/workbench/reqform.js';
import { doneWhen } from '../../src/workbench/parts.js';
import { ANSWER_TIMEOUT_MS } from '../../src/host/apphost.js';
import { makeT } from '../../src/shared/i18n.js';
import { lane, reqOffice, settle, stored } from '../helpers/reqoffice.js';

const MIN = 60000;
const HOUR = 60 * MIN;
const zh = makeT('zh-CN');
const waits = (ago = 5 * MIN) => ({ reviewAt: Date.now() - ago });
const B1 = { kind: 'buddy', companionId: 'b1' };
const buddy = (id, at, more = {}) => ({ kind: 'buddy', companionId: id, at, seenAt: at + 1000, ...more });
const today = (at) => doneWhen(at, Date.now(), zh, 'zh');

/** The window that asks for whom: its page, what is on it, and a press on one of these. */
function who(v) {
  const { $, click } = v;
  const pop = () => $('reqDialog').querySelector('.req-pop');
  const words = (b) => [b.querySelector('.wb-name')?.textContent ?? b.textContent.trim(), b.querySelector('small')?.textContent ?? '', b.disabled];
  return {
    pop,
    tabs: () => pop().querySelectorAll('[data-role="who-tab"]').map((b) => [b.textContent, b.getAttribute('aria-pressed') === 'true']),
    list: () => pop().querySelectorAll('[data-role="to"]').map(words),
    on: () => pop().querySelectorAll('[data-role="to"]').filter((b) => b.getAttribute('aria-pressed') === 'true').map((b) => b.dataset.to),
    tab: (k) => click(v.item('who-tab', { tab: k })),
    pick: (key) => click(v.item('to', { to: key })),
  };
}
/** The last thing asked of the logic page, but for its readings. */
const last = (v) => v.logic.did().at(-1);

test('a new one: a name, what is to be done, and nobody yet; Enter in the name makes it, and what was written is kept by the logic page', async () => {
  const v = await reqOffice();
  const { $, app, click, press, doc, ctl, write, parts } = v;
  app.bench.open('reqs');
  const top = () => $('reqTop').querySelector('[data-role="new"]');
  click(top());
  const name = () => ctl($('reqNew'), 'form-name'), text = () => ctl($('reqNew'), 'form-text'), make = () => ctl($('reqNew'), 'create');
  assert.ok(doc.activeElement === name());
  assert.deepEqual([$('reqNew').getAttribute('aria-label'), name().getAttribute('placeholder'), name().getAttribute('maxlength'), text().getAttribute('maxlength')], ['新建需求', '需求名字', '40', '4000']);
  assert.deepEqual([make().textContent, make().disabled, ctl($('reqNew'), 'who').textContent, ctl($('reqNew'), 'who').getAttribute('aria-label')], ['建好', true, '先不派', '派给谁（现在：先不派）']);
  write(name(), '  风筝 节 ');
  assert.equal(make().disabled, false);
  write(text(), '第一行\n\n\n\n第二行  \n');
  name().focus();
  press('Enter');
  await settle();
  const [q] = app.reqs;
  assert.deepEqual([app.ops[0].kind, q.name, parts()], ['add', '风筝 节', [['进行中 1', [q.id]]]]);
  assert.deepEqual(v.logic.did(), [['req-text', { id: q.id, text: '第一行\n\n第二行' }]]);
  assert.equal(v.card(q.id).querySelector('.req-text').textContent, '第一行\n\n第二行');
  assert.deepEqual([$('reqNew').hidden, doc.activeElement === ctl(v.card(q.id), 'send'), v.card(q.id).classList.contains('is-sought')], [true, true, true], 'next: handing it out');
  // By its name alone: nothing is written, and the card asks for it.
  click(top());
  write(name(), '只有名字');
  click(make());
  await settle();
  assert.equal(v.logic.did().length, 1);
  const empty = v.card(app.reqs[1].id).querySelector('.req-text');
  assert.deepEqual([empty.textContent, empty.classList.contains('is-empty')], ['写需求内容…', true]);
});

test('a new one is handed out at once when somebody was picked for it: it is there first, then its text, then it goes', async () => {
  const v = await reqOffice();
  const { $, app, click, press, doc, ctl, write, kv } = v;
  const w = who(v);
  app.bench.open('reqs', { act: 'new' });
  const field = (role) => ctl($('reqNew'), role);
  write(field('form-name'), '风筝节');
  write(field('form-text'), '放三天');
  click(field('who'));
  assert.equal(w.pop().getAttribute('role'), 'dialog');
  w.tab('group');
  w.pick('group:ga:b1');
  assert.equal(w.pop(), null);
  assert.deepEqual([field('who').textContent, field('create').textContent, doc.activeElement === field('who')], ['风筝群 @小葵', '建好并派出', true]);
  assert.deepEqual([field('who').querySelector('.req-who-at').textContent, field('who').getAttribute('aria-label')], [' @小葵', '派给谁（现在：风筝群 @小葵）'], 'who it is stays in sight when the name of the chat is long');
  // Enter in the name sends nothing out by itself; with ⌘ it does.
  field('form-name').focus();
  press('Enter');
  assert.ok(doc.activeElement === field('form-text') && !app.reqs.length);
  const storedThen = [];
  const { request } = v.logic.bridge;
  v.logic.bridge.request = async (type, payload) => {
    if (type !== 'req-info') storedThen.push([type, kv.value.requirements?.map((q) => q.name) || []]);
    return request(type, payload);
  };
  press('Enter', { meta: true });
  await settle(20);
  const [{ id }] = app.reqs;
  assert.deepEqual(storedThen.filter(([type]) => type !== 'prefs').map(([type]) => type), ['req-text', 'req-send']);
  assert.deepEqual(storedThen.at(-1)[1], ['风筝节'], 'the logic page finds it in what is stored');
  assert.deepEqual(last(v)[1], { id, name: '风筝节', say: '', to: { kind: 'group', companionId: 'b1', group: { key: 'ga', name: '风筝群' } }, again: false, known: false, issue: '' });
  const row = v.card(id).querySelector('.req-to');
  assert.deepEqual([row.querySelector('b').textContent, row.querySelector('.req-in').textContent, row.querySelector('.req-state').textContent], ['小葵', '风筝群', '还没看到']);
  assert.equal(ctl(v.card(id), 'say'), null);
  assert.equal($('reqNote').textContent, '「风筝节」派给了风筝群 @小葵');
});

test('what was written for a new one stays through Esc, not through 「取消」; closed, the window has the form as it was', async () => {
  const v = await reqOffice();
  const { $, app, click, press, ctl, write } = v;
  const field = (role) => ctl($('reqNew'), role);
  app.bench.open('reqs', { act: 'new' });
  write(field('form-name'), '风筝节');
  write(field('form-text'), '放三天');
  press('Escape');
  assert.deepEqual([$('reqNew').hidden, app.bench.size], [true, 'dock'], 'only the form went');
  const again = () => click($('reqTop').querySelector('[data-role="new"]'));
  again();
  assert.deepEqual([field('form-name').value, field('form-text').value], ['风筝节', '放三天']);
  app.bench.close();
  app.bench.open('reqs');
  assert.deepEqual([$('reqNew').hidden, field('form-text').value], [false, '放三天']);
  click(field('cancel-new'));
  again();
  assert.deepEqual([field('form-name').value, field('form-text').value], ['', '']);
  assert.deepEqual([app.ops, v.logic.did()], [[], []]);
});

test('its text could not be kept: it is there by its name, with the form open on what was written, and nothing is handed out', async () => {
  const v = await reqOffice();
  const { $, app, click, press, ctl, write } = v;
  v.logic.refuse = 'STORE_FAILED';
  app.bench.open('reqs', { act: 'new' });
  write(ctl($('reqNew'), 'form-name'), '风筝节');
  write(ctl($('reqNew'), 'form-text'), '放三天');
  click(ctl($('reqNew'), 'who'));
  who(v).pick('buddy:b1');
  click(ctl($('reqNew'), 'create'));
  await settle(20);
  const card = v.card(app.reqs[0].id);
  const error = card.querySelector('.req-form-error');
  assert.deepEqual([ctl(card, 'form-text').value, error.hidden, error.textContent], ['放三天', false, '内容没存上，再保存一次']);
  assert.deepEqual(v.logic.did().map(([type]) => type), ['req-text']);
  v.logic.refuse = '';
  click(ctl(card, 'save'));
  await settle(20);
  assert.deepEqual([v.logic.items[app.reqs[0].id].text, v.card(app.reqs[0].id).querySelector('.req-text').textContent], ['放三天', '放三天']);
  press('Escape');
});

test('its text on the card opens the form in the card\'s place: name and text together, saved by the button, by ⌘Enter, or as something else is done', async () => {
  const v = await reqOffice({ list: [stored('aaaa1111', '风筝节', ['task:k1']), stored('bbbb2222', '读书会')], items: { aaaa1111: { text: '放三天', sends: [] } } });
  const { $, app, click, press, ctl, write, card, doc, item } = v;
  app.bench.open('reqs');
  const c = () => card('aaaa1111');
  const text = () => ctl(c(), 'edit');
  assert.deepEqual([text().textContent, text().getAttribute('title')], ['放三天', '编辑']);
  click(text());
  assert.deepEqual([doc.activeElement === ctl(c(), 'form-text'), ctl(c(), 'form-name').value, ctl(c(), 'form-text').value], [true, '风筝节', '放三天']);
  assert.deepEqual([c().classList.contains('is-edit'), c().children.map((x) => x.hidden)], [true, [true, false, true, true]], 'nothing else of the card meanwhile');
  assert.equal(ctl(c(), 'who'), null, 'nobody is asked for here');
  // Esc: as it was.
  write(ctl(c(), 'form-text'), '算了');
  press('Escape');
  assert.deepEqual([text().textContent, c().classList.contains('is-edit'), doc.activeElement === text(), v.logic.did()], ['放三天', false, true, []]);
  // Saved: at once on the card, before the logic page has answered.
  click(text());
  write(ctl(c(), 'form-name'), '风筝节 2027');
  write(ctl(c(), 'form-text'), '放五天');
  const answer = v.logic.wait();
  press('Enter', { ctrl: true });
  assert.deepEqual([c().querySelector('.req-name').textContent, text().textContent], ['风筝节 2027', '放五天']);
  await v.live();
  assert.equal(text().textContent, '放五天', 'nor does a snapshot meanwhile bring the old one back');
  answer();
  await settle(20);
  assert.deepEqual([app.ops, last(v)], [[{ kind: 'rename', id: 'aaaa1111', name: '风筝节 2027' }], ['req-text', { id: 'aaaa1111', text: '放五天' }]]);
  assert.equal(text().textContent, '放五天');
  // Behind the ⋯ it begins at the name, all of it picked; without a name the old one stays.
  click(ctl(card('bbbb2222'), 'menu'));
  click(item('edit'));
  assert.deepEqual([doc.activeElement === ctl(card('bbbb2222'), 'form-name'), doc.activeElement.selected], [true, [0, 3]]);
  write(ctl(card('bbbb2222'), 'form-name'), ' ');
  assert.equal(ctl(card('bbbb2222'), 'save').disabled, true);
  write(ctl(card('bbbb2222'), 'form-text'), '每周一本');
  // Something else is done: what was typed is kept, and the press is not lost.
  click(ctl(card('aaaa1111'), 'send'));
  await settle(20);
  assert.deepEqual([app.reqs[1].name, last(v)[1]], ['读书会', { id: 'bbbb2222', text: '每周一本' }]);
  assert.ok(ctl(c(), 'say'));
  // So it is when the window closes.
  click(ctl(card('bbbb2222'), 'edit'));
  write(ctl(card('bbbb2222'), 'form-text'), '两周一本');
  click($('reqClose'));
  await settle(20);
  assert.deepEqual(last(v)[1], { id: 'bbbb2222', text: '两周一本' });
});

test('「派出去」: a word that goes along, and at once the question to whom; it goes with one press, and the card tells how far it is', async () => {
  const v = await reqOffice({ list: [stored('aaaa1111', '风筝节')], items: { aaaa1111: { text: '放三天', sends: [] } }, snap: { status: { b2: 'running' } } });
  const { $, app, click, press, ctl, write, card, doc } = v;
  const w = who(v);
  app.bench.open('reqs');
  const c = () => card('aaaa1111');
  click(ctl(c(), 'send'));
  assert.deepEqual([ctl(c(), 'say').getAttribute('placeholder'), ctl(c(), 'who').textContent, ctl(c(), 'go').textContent, ctl(c(), 'send')], ['补充一句（可以不填）', '选一个', '派出去', null]);
  // The buddies first; one on another computer cannot get it.
  assert.deepEqual(w.tabs(), [['伙伴', true], ['群聊', false], ['会话', false]]);
  assert.deepEqual(w.list(), [['小葵', '空闲', false], ['木木', '在忙', false], ['老陶', '画室 Mac', true]]);
  assert.ok(doc.activeElement === v.item('to', { to: 'buddy:b1' }));
  assert.deepEqual(app.renderer.portraits.slice(-3), ['companion:b1', 'companion:b2', 'companion:b3']);
  w.pick('buddy:b1');
  write(ctl(c(), 'say'), '先做周六的');
  const answer = v.logic.wait();
  click(ctl(c(), 'go'));
  assert.deepEqual([ctl(c(), 'go').textContent, ctl(c(), 'go').disabled], ['正在发…', true]);
  press('Enter', { meta: true });
  answer();
  await settle(20);
  assert.equal(v.logic.did().length, 1, 'once');
  assert.deepEqual(last(v), ['req-send', { id: 'aaaa1111', name: '风筝节', say: '先做周六的', to: B1, again: false, known: false, issue: '' }]);
  const row = () => c().querySelector('.req-to');
  const at = v.logic.items.aaaa1111.sends[0].at;
  const says = () => [row().querySelector('b').textContent, row().querySelector('.req-member-where').textContent, row().querySelector('.req-state').textContent];
  assert.deepEqual(says(), ['小葵', today(at), '还没看到']);
  assert.ok(row().querySelector('canvas[data-face]') && doc.activeElement === ctl(c(), 'open-to'));
  // Read; asking the owner something; answered.
  const sent = v.logic.items.aaaa1111.sends[0];
  sent.seenAt = at + 5000;
  v.logic.info++;
  await v.live({ status: { b1: 'running' } });
  assert.equal(says()[2], '在忙');
  await v.live({ status: { b1: 'awaiting' } });
  assert.equal(says()[2], '等你');
  sent.endAt = at + 9000;
  v.logic.info++;
  await v.live();
  assert.equal(says()[2], `做完 · ${today(sent.endAt).replace('今天 ', '')}`);
  // Pressed, it opens their conversation in Cindy.
  const opened = [];
  app._openInCindy = (target) => opened.push(target);
  click(ctl(c(), 'open-to'));
  assert.deepEqual(opened, [{ kind: 'companion', companionId: 'b1' }]);
  assert.equal($('reqNew').hidden, true);
});

test('group chats: those a buddy has written in, each with who in it can do it; what this is stands behind a 「?」', async () => {
  const v = await reqOffice({ list: [stored('aaaa1111', '风筝节')] });
  const { app, click, ctl, card } = v;
  const w = who(v);
  app.bench.open('reqs');
  click(ctl(card('aaaa1111'), 'send'));
  w.tab('group');
  assert.deepEqual(w.pop().querySelectorAll('.req-group').map((g) => [g.querySelector('.wb-name').textContent, g.querySelectorAll('button').map((b) => [b.textContent, b.disabled])]), [['风筝群', [['@ 小葵', false], ['@ 木木', false]]], ['画画群', [['@ 老陶', true]]]]);
  const help = v.item('who-help');
  assert.deepEqual([help.textContent, help.getAttribute('aria-expanded'), w.pop().querySelector('.req-pop-help')], ['?', 'false', null]);
  click(help);
  assert.match(w.pop().querySelector('.req-pop-help').textContent, /被 @ 的那位以你的身份发到群里.*先在群里和伙伴说一句话就有了/);
  w.pick('group:ga:b2');
  assert.equal(ctl(card('aaaa1111'), 'who').textContent, '风筝群 @木木');
  // Without any: a line, and the same words at once.
  app.groups = { state: 'ok', items: [] };
  click(ctl(card('aaaa1111'), 'who'));
  assert.deepEqual([w.pop().querySelector('.req-pop-none').textContent, Boolean(w.pop().querySelector('.req-pop-help'))], ['还没有伙伴在群里说过话', true]);
});

test('conversations: those on this computer by project, with a field to find one by once there are many; not a buddy\'s own chats', async () => {
  const now = Date.now();
  const v = await reqOffice({ list: [stored('aaaa1111', '风筝节')], snap: { lanes: [lane('l1', 'b1', '群聊·小葵 · 放飞时间', now)] } });
  const { app, click, ctl, card, put } = v;
  const w = who(v);
  app.bench.open('reqs');
  click(ctl(card('aaaa1111'), 'send'));
  w.tab('chat');
  const groups = () => w.pop().querySelectorAll('h5').map((h) => h.textContent);
  assert.deepEqual([groups(), w.list()], [['kite-tracker', '独立对话'], [['尾翼配色', '等你', false], ['风筝线长度计算', '在忙', false], ['起飞时间表', '做完', false], ['读书会选书', '安静', false]]]);
  assert.equal(v.item('who-find'), null);
  assert.equal(w.pop().querySelector('[data-role="who-find"]'), null, 'few: seen at once');
  w.pick('chat:task:k2');
  assert.deepEqual([ctl(card('aaaa1111'), 'who').textContent, ctl(card('aaaa1111'), 'who').querySelector('.req-dot').className], ['尾翼配色', 'req-dot awaiting']);
  click(ctl(card('aaaa1111'), 'go'));
  await settle(20);
  assert.deepEqual(last(v)[1].to, { kind: 'chat', entity: 'task:k2' });
  assert.deepEqual(app.reqs[0].members, [reqMemberKey('task:k2')], 'it is one of its own from then on');
  // It is told of in its own row, not twice.
  const row = card('aaaa1111').querySelector('.req-member');
  assert.equal(card('aaaa1111').querySelector('.req-to'), null);
  assert.deepEqual([row.querySelector('.req-member-where').textContent, row.querySelector('.req-state').textContent], [`kite-tracker · ${today(v.logic.items.aaaa1111.sends[0].at)} 派的`, '还没看到']);
  v.logic.items.aaaa1111.sends[0].seenAt = Date.now();
  v.logic.info++;
  await v.live();
  assert.equal(card('aaaa1111').querySelector('.req-member .req-state').textContent, '等你');
  // Many.
  const many = Array.from({ length: 9 }, (_, i) => ({ id: 'm' + i, title: '海报 ' + i, phase: 'idle', agentKind: 'cc', lastActivityAt: Date.now() - MIN }));
  await v.live({ lanes: many });
  click(ctl(card('aaaa1111'), 'send'));
  click(ctl(card('aaaa1111'), 'who'));
  const find = w.pop().querySelector('[data-role="who-find"]');
  assert.deepEqual([find.getAttribute('placeholder'), Boolean(v.item('who-projects'))], ['按标题筛选', true]);
  find.focus();
  put(find, '海报 3');
  assert.deepEqual([w.list().map((x) => x[0]), v.item('who-projects'), v.doc.activeElement === find], [['海报 3'], null, true]);
  put(find, '没有');
  assert.equal(w.pop().querySelector('.req-pop-none').textContent, '没有对得上的会话');
  find.select();
  put(find, '海报 3');
  v.press('Enter');
  assert.deepEqual([w.pop(), ctl(card('aaaa1111'), 'who').textContent], [null, '海报 3'], 'Enter takes the first');
});

test('a new conversation in a project: which one, what it starts with, and one step back at a time', async () => {
  const v = await reqOffice({ list: [stored('aaaa1111', '风筝节')] });
  const { app, click, ctl, card, press, doc } = v;
  const w = who(v);
  app.bench.open('reqs');
  click(ctl(card('aaaa1111'), 'send'));
  w.tab('chat');
  click(v.item('who-projects'));
  assert.deepEqual([v.item('who-back').textContent, w.list().map((x) => x[0]), w.pop().querySelectorAll('[data-role="who-tab"]').length], ['在哪个项目里新开', ['kite-tracker', 'posters'], 0], 'one without anybody at work as well');
  const starts = () => w.pop().querySelectorAll('.req-start').map((b) => b.textContent);
  assert.deepEqual(starts(), ['模型Cindy 的默认模型', '权限默认权限']);
  click(v.item('who-model'));
  await settle();
  assert.deepEqual([last(v), starts()[0]], [['req-start', { set: 'model' }], '模型sonnet']);
  click(v.item('who-permission'));
  assert.deepEqual(w.pop().querySelectorAll('[data-role="who-set"]').map((b) => [b.querySelector('.wb-name').textContent, b.querySelector('small').textContent, b.getAttribute('aria-pressed')]), [['默认权限', '先问你', 'true'], ['自动审批', '有风险才问', 'false'], ['完全访问', '不再问', 'false']]);
  click(v.item('who-set', { to: 'auto' }));
  await settle();
  assert.deepEqual([last(v)[1], starts()[1]], [{ set: 'permission', permission: 'auto' }, '权限自动审批']);
  assert.equal(v.logic.patience['req-start'], ANSWER_TIMEOUT_MS, 'a box of Cindy\'s may be open');
  // Esc, one step at a time: to the conversations, then out of it, then of the words.
  press('Escape');
  assert.ok(doc.activeElement === v.item('who-projects'));
  press('Escape');
  assert.deepEqual([w.pop(), Boolean(ctl(card('aaaa1111'), 'say'))], [null, true]);
  click(ctl(card('aaaa1111'), 'who'));
  w.tab('chat');
  click(v.item('who-projects'));
  w.pick('new:/code/posters');
  assert.equal(ctl(card('aaaa1111'), 'who').textContent, 'posters · 新会话');
  click(ctl(card('aaaa1111'), 'go'));
  await settle(20);
  assert.deepEqual(last(v)[1].to, { kind: 'new', project: '/code/posters' });
  assert.equal(v.logic.patience['req-send'], ANSWER_TIMEOUT_MS);
  const row = card('aaaa1111').querySelector('.req-to');
  assert.deepEqual([row.querySelector('b').textContent, ctl(row, 'open-to')], ['posters · 新会话', null], 'not in the office yet: nothing to open');
  // As long as the logic page has not said what it starts with, there is nothing to choose, and it can be sent all the same.
  app.liveInfo = { ...app.liveInfo, rev: null, start: null };
  click(ctl(card('aaaa1111'), 'send'));
  w.tab('chat');
  click(v.item('who-projects'));
  assert.equal(w.pop().querySelector('.req-start'), null);
});

test('「继续做」: on a card that waits, to whoever had it last; only once it is sent it is in progress again', async () => {
  const at = Date.now() - HOUR;
  const v = await reqOffice({
    list: [stored('aaaa1111', '起飞表', ['task:k3'], waits())],
    items: { aaaa1111: { text: '列一张表', sends: [buddy('b2', at - HOUR, { endAt: at }), buddy('b1', at, { endAt: at + 5 * MIN })] } },
  });
  const { app, click, ctl, write, card, parts, press } = v;
  app.bench.open('reqs');
  const c = () => card('aaaa1111');
  assert.deepEqual(c().querySelectorAll('.req-to b').map((b) => b.textContent), ['小葵', '木木'], 'the last first');
  click(ctl(c(), 'again'));
  assert.equal(who(v).pop(), null, 'nobody to ask for');
  assert.deepEqual([ctl(c(), 'who').textContent, ctl(c(), 'go').textContent, c().querySelector('.req-form-foot').textContent.trim().slice(0, 2)], ['小葵', '继续做', '发给']);
  write(ctl(c(), 'say'), '再加一列');
  assert.deepEqual([parts()[0][0], app.ops], ['待验收 1', []]);
  // Esc keeps the words for the next time.
  press('Escape');
  click(ctl(c(), 'again'));
  assert.equal(ctl(c(), 'say').value, '再加一列');
  click(ctl(c(), 'go'));
  await settle(20);
  assert.deepEqual(last(v)[1], { id: 'aaaa1111', name: '起飞表', say: '再加一列', to: B1, again: true, known: true, issue: '' }, 'they had it: what is to be done is not repeated');
  assert.deepEqual(parts(), [['进行中 1', ['aaaa1111']]]);
  assert.equal(c().querySelectorAll('.req-to b').length, 2, 'each of them once');
  // 「取消」 does not.
  click(ctl(c(), 'send'));
  write(ctl(c(), 'say'), '算了');
  click(ctl(c(), 'cancel-send'));
  click(ctl(c(), 'send'));
  assert.equal(ctl(c(), 'say').value, '');
});

test('whoever never had it, or had an earlier text, is given the text as well', async () => {
  const at = Date.now() - HOUR;
  const v = await reqOffice({ list: [stored('aaaa1111', '起飞表', ['task:k3'], waits())], items: { aaaa1111: { text: '列一张表', sends: [buddy('b1', at, { endAt: at + MIN })] } } });
  const { app, click, ctl, write, card } = v;
  const w = who(v);
  app.bench.open('reqs');
  const c = () => card('aaaa1111');
  click(ctl(c(), 'again'));
  click(ctl(c(), 'who'));
  assert.deepEqual(w.on(), ['buddy:b1']);
  w.pick('buddy:b2');
  click(ctl(c(), 'go'));
  await settle(20);
  assert.deepEqual([last(v)[1].to.companionId, last(v)[1].again, last(v)[1].known], ['b2', true, false]);
  // Another text since: 小葵 is told it once more.
  click(ctl(c(), 'edit'));
  write(ctl(c(), 'form-text'), '列两张表');
  click(ctl(c(), 'save'));
  await settle(20);
  click(ctl(c(), 'send'));
  click(ctl(c(), 'who'));
  w.pick('buddy:b1');
  click(ctl(c(), 'go'));
  await settle(20);
  assert.deepEqual([last(v)[1].again, last(v)[1].known], [true, false]);
  click(ctl(c(), 'send'));
  click(ctl(c(), 'go'));
  await settle(20);
  assert.equal(last(v)[1].known, true, 'now they have it');
});

test('to go on with one that was only put together from conversations: the one that worked on it last', async () => {
  const v = await reqOffice({ list: [stored('aaaa1111', '起飞表', ['session:s1', 'task:k3'], waits()), stored('bbbb2222', '旧的', [], { doneAt: Date.now() - HOUR })] });
  const { app, click, ctl, card, parts } = v;
  app.bench.open('reqs');
  click(ctl(card('aaaa1111'), 'again'));
  assert.equal(ctl(card('aaaa1111'), 'who').textContent, '起飞时间表');
  // A done one goes on in the same way; it has nobody, so that is asked.
  click(ctl(card('bbbb2222'), 'again'));
  assert.equal(ctl(card('aaaa1111'), 'say'), null, 'one card at a time');
  who(v).pick('buddy:b1');
  assert.deepEqual(parts().map(([name]) => name), ['待验收 1', '已完成 1']);
  click(ctl(card('bbbb2222'), 'go'));
  await settle(20);
  assert.deepEqual([last(v)[1].again, parts().map(([name]) => name)], [true, ['待验收 1', '进行中 1']]);
});

test('to go on with a group chat: only who in it is asked, whoever was at it last to begin with; and something has to be said', async () => {
  const now = Date.now();
  const v = await reqOffice({ snap: { lanes: [lane('l1', 'b1', '放飞时间', now, { ago: 20 * MIN }), lane('l2', 'b2', '风筝线', now, { ago: 9 * MIN })] } });
  const { app, click, ctl, card, press, write } = v;
  const w = who(v);
  // 木木 is in one group chat alone, 小葵 too: both belong to it whatever their conversations are called.
  app.bench.open('reqs');
  click(ctl(card('grp-ga'), 'again'));
  assert.equal(ctl(card('grp-ga'), 'who').textContent, '风筝群 @木木');
  click(ctl(card('grp-ga'), 'who'));
  assert.deepEqual([w.pop().querySelectorAll('[data-role="who-tab"]').length, w.pop().querySelectorAll('.req-group').length, w.list().map((x) => x[0])], [0, 1, ['@ 小葵', '@ 木木']]);
  w.pick('group:ga:b1');
  // It has no text that could go along: an empty message would be all the others in the group get to see.
  const say = () => ctl(card('grp-ga'), 'say');
  assert.deepEqual([ctl(card('grp-ga'), 'go').disabled, say().getAttribute('placeholder')], [true, '要改什么、补什么']);
  write(say(), '  ');
  press('Enter', { meta: true });
  await settle();
  assert.deepEqual([ctl(card('grp-ga'), 'go').disabled, v.logic.did()], [true, []]);
  write(say(), '改到周日');
  assert.equal(ctl(card('grp-ga'), 'go').disabled, false);
  click(ctl(card('grp-ga'), 'go'));
  await settle(20);
  assert.deepEqual(last(v)[1], { id: 'grp-ga', name: '风筝群', say: '改到周日', to: { kind: 'group', companionId: 'b1', group: { key: 'ga', name: '风筝群' } }, again: true, known: false, issue: '' });
});

test('it did not go: the words stay with the reason, and the card has 「再发一次」; what was refused in Cindy\'s own question says nothing', async () => {
  const v = await reqOffice({ list: [stored('aaaa1111', '风筝节')] });
  const { app, click, ctl, write, card, $ } = v;
  const w = who(v);
  app.bench.open('reqs');
  const c = () => card('aaaa1111');
  const error = () => c().querySelector('.req-form-error');
  click(ctl(c(), 'send'));
  w.pick('buddy:b1');
  write(ctl(c(), 'say'), '先做周六的');
  v.logic.fail = 'TARGET_UNAVAILABLE';
  click(ctl(c(), 'go'));
  await settle(20);
  assert.deepEqual([error().hidden, error().textContent, ctl(c(), 'say').value, ctl(c(), 'go').disabled], [false, '对方现在收不到，换一个试试', '先做周六的', false]);
  const row = () => c().querySelector('.req-to');
  assert.deepEqual([row().classList.contains('is-bad'), row().querySelector('.req-state').textContent, ctl(row(), 'retry')], [true, '没发出去', null], 'the words are open already');
  click(ctl(c(), 'cancel-send'));
  const again = ctl(row(), 'retry');
  assert.deepEqual([again.textContent, again.getAttribute('aria-label')], ['再发一次', '再发一次给小葵']);
  click(again);
  assert.deepEqual([ctl(c(), 'who').textContent, error().textContent], ['小葵', '对方现在收不到，换一个试试']);
  click(ctl(c(), 'go'));
  await settle(20);
  assert.deepEqual([last(v)[1].again, last(v)[1].known, c().querySelectorAll('.req-to.is-bad').length, c().querySelectorAll('.req-to').length], [false, false, 0, 1], 'the one that did not arrive is no matter any more');
  // The owner said no to Cindy.
  click(ctl(c(), 'send'));
  v.logic.fail = 'CANCELLED';
  click(ctl(c(), 'go'));
  await settle(20);
  assert.deepEqual([error().hidden, ctl(c(), 'go').disabled, Boolean(ctl(c(), 'say'))], [true, false, true]);
  // Closed meanwhile, the word comes over the office.
  v.logic.fail = 'DELIVERY_UNCERTAIN';
  const answer = v.logic.wait();
  click(ctl(c(), 'go'));
  app.bench.close();
  answer();
  await settle(20);
  assert.equal($('notice').textContent, '不确定有没有送到，先去对话里看一眼再重发');
  // Nor does the card say that it was not sent.
  app.bench.open();
  click(ctl(c(), 'cancel-send'));
  assert.deepEqual(c().querySelectorAll('.req-to').map((x) => [x.classList.contains('is-bad'), x.querySelector('.req-state').textContent]), [[true, '不确定送到没有']]);
});

test('one that is not in the plugin\'s storage yet is not handed out: the logic page would not know it', async () => {
  const v = await reqOffice();
  const { $, app, click, ctl, write, kv, card } = v;
  const w = who(v);
  app.bench.open('reqs', { act: 'new' });
  write(ctl($('reqNew'), 'form-name'), '风筝节');
  click(ctl($('reqNew'), 'who'));
  w.pick('buddy:b1');
  kv.failPut = true;
  click(ctl($('reqNew'), 'create'));
  await settle(20);
  const [{ id }] = app.reqs;
  assert.deepEqual([v.logic.did(), Boolean(ctl(card(id), 'say')), card(id).querySelector('.req-form-error').hidden], [[], true, false]);
  // Stored once more, it goes from the box that is open.
  kv.failPut = false;
  app._saveReqs();
  await app._reqsSaved();
  click(ctl(card(id), 'go'));
  await settle(20);
  assert.deepEqual([last(v)[0], last(v)[1].id, ctl(card(id), 'say')], ['req-send', id, null]);
});

test('whom it was handed to: everybody once with the last time, three at most, the last first; one that did not go only until another did', async () => {
  const now = Date.now();
  const sends = [buddy('b1', now - 9 * MIN, { endAt: now - 8 * MIN }), buddy('b2', now - 7 * MIN), { kind: 'group', companionId: 'b1', group: { key: 'ga', name: '风筝群' }, at: now - 6 * MIN, seenAt: now - 5 * MIN }, { kind: 'group', companionId: 'b2', group: { key: 'ga', name: '风筝群' }, at: now - 4 * MIN }, buddy('b1', now - 2 * MIN)];
  const v = await reqOffice({ list: [stored('aaaa1111', '风筝节')], items: { aaaa1111: { text: '', sends } } });
  v.app.bench.open('reqs');
  const rows = () => v.card('aaaa1111').querySelectorAll('.req-to').map((x) => [x.querySelector('b').textContent, x.querySelector('.req-in')?.textContent || '', x.querySelector('.req-state').textContent]);
  assert.deepEqual(rows(), [['小葵', '', '在忙'], ['木木', '风筝群', '还没看到'], ['小葵', '风筝群', '在忙']]);
  const failed = buddy('b2', now - 3 * MIN, { seenAt: 0, error: 'TARGET_UNAVAILABLE' });
  const told = async (all) => {
    v.logic.item('aaaa1111').sends = all;
    v.logic.info++;
    await v.live();
    return rows();
  };
  assert.deepEqual(await told([buddy('b1', now - 9 * MIN), failed]), [['木木', '', '没发出去'], ['小葵', '', '在忙']]);
  assert.deepEqual(await told([failed, buddy('b1', now - 2 * MIN)]), [['小葵', '', '在忙']]);
});

test('only one card has a box open; the words begun in one are there again when it is opened once more', async () => {
  const v = await reqOffice({ list: [stored('aaaa1111', '风筝节', ['task:k1']), stored('bbbb2222', '读书会')] });
  const { app, click, ctl, write, card } = v;
  app.bench.open('reqs');
  const open = () => ['aaaa1111', 'bbbb2222'].map((id) => [Boolean(card(id).querySelector('.req-picker')), Boolean(ctl(card(id), 'say'))]);
  click(ctl(card('aaaa1111'), 'add'));
  assert.deepEqual(open(), [[true, false], [false, false]]);
  click(ctl(card('bbbb2222'), 'send'));
  v.press('Escape');
  write(ctl(card('bbbb2222'), 'say'), '先选三本');
  assert.deepEqual(open(), [[false, false], [false, true]]);
  click(ctl(card('aaaa1111'), 'send'));
  v.press('Escape');
  assert.deepEqual([open(), ctl(card('aaaa1111'), 'say').value], [[[false, true], [false, false]], '']);
  click(ctl(card('bbbb2222'), 'send'));
  assert.equal(ctl(card('bbbb2222'), 'say').value, '先选三本');
});

test('one that could not be posted in the group chat says so, and by what the chat is called now', async () => {
  const at = Date.now() - 9 * MIN;
  const v = await reqOffice({ list: [stored('aaaa1111', '风筝节')], items: { aaaa1111: { text: '', sends: [{ kind: 'group', companionId: 'b1', group: { key: 'ga', name: '旧群名' }, at, error: 'NOT_POSTED' }] } } });
  const { app, ctl, card } = v;
  app.bench.open('reqs');
  const row = card('aaaa1111').querySelector('.req-to');
  assert.deepEqual([row.querySelector('.req-in').textContent, row.querySelector('.req-state').textContent, Boolean(ctl(row, 'retry'))], ['风筝群', '没发到群里', true]);
  assert.equal(app.reqView.state.get('aaaa1111'), 'open');
});

test('once more: with the words that were added before; and the whole text again when it is another one by now, whoever changed it', async () => {
  const at = Date.now() - 9 * MIN;
  const group = { key: 'ga', name: '风筝群' };
  const answered = [{ kind: 'buddy', companionId: 'b1', at, seenAt: at, endAt: at }];
  const v = await reqOffice({ list: [stored('aaaa1111', '风筝节'), stored('bbbb2222', '画展'), stored('cccc3333', '读书会')], items: {
    aaaa1111: { text: '放三天', textAt: at - MIN, sends: [{ kind: 'group', companionId: 'b1', group, at, error: 'NOT_POSTED', say: '改到周日' }] },
    bbbb2222: { text: '先选三张', textAt: at + MIN, sends: answered },
    cccc3333: { text: '每周一本', textAt: at - MIN, sends: answered },
  } });
  const { app, click, ctl, card } = v;
  app.bench.open('reqs');
  click(ctl(card('aaaa1111'), 'retry'));
  assert.equal(ctl(card('aaaa1111'), 'say').value, '改到周日');
  click(ctl(card('aaaa1111'), 'cancel-send'));
  const known = [];
  for (const id of ['bbbb2222', 'cccc3333']) {
    click(ctl(card(id), 'again'));
    click(ctl(card(id), 'go'));
    await settle();
    known.push(last(v)[1].known);
  }
  assert.deepEqual(known, [false, true], 'only the first was written anew after it was handed out');
});

test('what the logic page has is asked for once for each time it changed, and only while there is a use for it', async () => {
  const asked = (v) => v.logic.asked.filter(([type]) => type === 'req-info').length;
  const none = await reqOffice();
  assert.equal(asked(none), 0, 'no requirement, no window');
  none.app.bench.open('reqs');
  await settle();
  assert.equal(asked(none), 1);
  const v = await reqOffice({ list: [stored('aaaa1111', '风筝节')] });
  assert.equal(asked(v), 1);
  for (let i = 0; i < 3; i++) await v.live();
  assert.equal(asked(v), 1, 'snapshots without news of it');
  v.logic.item('aaaa1111').text = '放三天';
  v.logic.info++;
  await v.live();
  v.app.bench.open('reqs');
  await settle();
  assert.deepEqual([asked(v), v.card('aaaa1111').querySelector('.req-text').textContent], [2, '放三天']);
  // The list changed there (a hand-out, something an agent did): read again from /kv.
  v.kv.value.requirements.push(stored('bbbb2222', '新来的'));
  v.logic.rev++;
  await v.live();
  assert.deepEqual(v.app.reqs.map((q) => q.name), ['风筝节', '新来的']);
  // No answer: not asked at every snapshot.
  const down = await reqOffice({ list: [stored('aaaa1111', '风筝节')] });
  const { request } = down.logic.bridge;
  down.logic.bridge.request = async (type, payload) => { await request(type, payload); return { ok: false, error: 'TIMEOUT' }; };
  down.logic.info++;
  const before = asked(down);
  for (let i = 0; i < 3; i++) await down.live();
  assert.equal(asked(down), before + 1);
});

test('a Cindy that sends nothing for a plugin: what is to be done can be written, and handing it out says why it cannot', async () => {
  const v = await reqOffice({ list: [stored('aaaa1111', '风筝节'), stored('bbbb2222', '读书会', [], waits())], items: { aaaa1111: { text: '', sends: [buddy('b1', Date.now() - MIN, { error: 'NOT_SENT' })] } }, start: null });
  const { $, app, click, ctl, write, card, item } = v;
  app.bench.open('reqs', { act: 'new' });
  const field = (role) => ctl($('reqNew'), role);
  assert.deepEqual([field('who'), $('reqNew').querySelector('.req-form-to').textContent], [null, '更新 Cindy 后才能派']);
  write(field('form-name'), '跑步路线');
  write(field('form-text'), '避开桥');
  assert.equal(field('create').textContent, '建好');
  click(field('create'));
  await settle(20);
  const made = app.reqs.at(-1);
  assert.deepEqual([v.logic.did().map(([type]) => type), card(made.id).querySelector('.req-text').textContent], [['req-text'], '避开桥']);
  for (const [id, role] of [['aaaa1111', 'send'], ['aaaa1111', 'retry'], ['bbbb2222', 'again']]) {
    app.bench.reqs.note('');
    click(ctl(card(id), role));
    assert.deepEqual([$('reqNote').textContent, ctl(card(id), 'say')], ['这个 Cindy 还不能替插件发消息，更新以后就能派。内容可以先写着', null], role);
  }
  assert.deepEqual([ctl(card('aaaa1111'), 'send').classList.contains('is-off'), ctl(card('aaaa1111'), 'add').classList.contains('is-off')], [true, false]);
  // Conversations go in as ever.
  click(ctl(card('aaaa1111'), 'add'));
  assert.ok(card('aaaa1111').querySelector('.req-picker'));
  assert.equal(item('to'), null);
});

test('the words of what went wrong, and who somebody is among those it can go to', () => {
  const said = (code) => sendError(code, zh);
  const words = {
    TARGET_UNAVAILABLE: '对方现在收不到，换一个试试', DELIVERY_REJECTED: '对方现在收不到，换一个试试', TASK_BUSY: '现在发不出去，过一会儿再试', HOST_NOT_READY: '现在发不出去，过一会儿再试',
    DELIVERY_UNCERTAIN: '不确定有没有送到，先去对话里看一眼再重发', TIMEOUT: '不确定有没有送到，先去对话里看一眼再重发', NOT_POSTED: '没发到群里，去看看伙伴怎么说', NOT_SENT: '没发出去',
    PERMISSION_DENIED: '没有权限：在 Cindy 的插件页里允许它派活', ROUTE_UNAVAILABLE: '选的模型现在用不了，换一个再发', UNSUPPORTED_CAPABILITY: '这个 Cindy 还不能替插件发消息，更新以后就能派。内容可以先写着',
    STORE_FAILED: '没存上，再试一次', FULL: '没完成的最多 20 个，先验收或删掉一个', BUSY: 'Cindy 里还开着一个框，先处理完它',
    // Nothing that whoever sees it could do about it.
    NOT_FOUND: '没发出去（NOT_FOUND）', INVALID_ARGS: '没发出去（INVALID_ARGS）',
  };
  for (const [code, text] of Object.entries(words)) assert.equal(said(code), text, code);
  assert.equal(said(undefined), '没发出去（UNKNOWN）');
  const group = { key: 'ga', name: '风筝群' };
  assert.deepEqual([{ kind: 'buddy', companionId: 'b1' }, { kind: 'group', companionId: 'b1', group }, { kind: 'chat', entity: 'task:k1' }, { kind: 'new', project: '/code/kite' }, null].map(toKey), ['buddy:b1', 'group:ga:b1', 'chat:task:k1', 'new:/code/kite', '']);
  // Handed out once, whom to go on with: a new conversation is one like any other by now, unless it never came to be.
  assert.deepEqual(toOf({ kind: 'new', project: 'kite', entity: 'task:n1', at: 1 }), { kind: 'chat', entity: 'task:n1' });
  assert.equal(toOf({ kind: 'new', project: 'kite', at: 1, error: 'TIMEOUT' }), null);
  assert.deepEqual(toOf({ kind: 'group', companionId: 'b1', group, at: 1 }), { kind: 'group', companionId: 'b1', group });
});

test('the window by the keyboard: the arrows between its pages and through what is on them, Esc back to its button', async () => {
  const v = await reqOffice({ list: [stored('aaaa1111', '风筝节')] });
  const { app, click, ctl, card, press, doc } = v;
  const w = who(v);
  const at = () => doc.activeElement.dataset.to || doc.activeElement.dataset.tab || doc.activeElement.dataset.role;
  app.bench.open('reqs');
  click(ctl(card('aaaa1111'), 'send'));
  assert.equal(at(), 'buddy:b1');
  press('ArrowDown');
  assert.equal(at(), 'buddy:b2');
  press('ArrowDown');
  assert.equal(at(), 'buddy', 'round to the page it is on, past the one that cannot be picked');
  press('ArrowRight');
  assert.deepEqual([at(), w.tabs().map(([, on]) => on)], ['group', [false, true, false]]);
  press('ArrowLeft');
  press('ArrowLeft');
  assert.equal(at(), 'chat');
  press('ArrowDown');
  assert.equal(at(), 'who-projects');
  press('Escape');
  assert.deepEqual([w.pop(), doc.activeElement === ctl(card('aaaa1111'), 'who'), doc.activeElement.getAttribute('aria-expanded')], [null, true, 'false']);
  // Its button again closes it as well.
  click(ctl(card('aaaa1111'), 'who'));
  assert.equal(ctl(card('aaaa1111'), 'who').getAttribute('aria-expanded'), 'true');
  click(ctl(card('aaaa1111'), 'who'));
  assert.equal(w.pop(), null);
});
