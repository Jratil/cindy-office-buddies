// What goes on in the group chats, on the requirements' page (workbench/reqs.js): every conversation is a piece of work that is accepted, finished, put
// back and gone on with by itself, and its group chat is only what it is sorted under, in each of the three parts.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { doneWhen } from '../../src/workbench/parts.js';
import { NO_WORD_MS, REST_MS, reqMemberKey } from '../../src/requirements/requirements.js';
import { makeT } from '../../src/shared/i18n.js';
import { lane, reqOffice, reqSnapshot, settle, stored } from '../helpers/reqoffice.js';

const MIN = 60000;
const HOUR = 60 * MIN;
const T0 = Date.parse('2026-09-15T11:40:00');
const zh = makeT('zh-CN');
const GA = 'grp-ga';
const LANE = 'session:l1';
const id = (entity, group = GA) => `${group}/${reqMemberKey(entity)}`;
/** What is kept of some pieces of a group chat's: entity id → times. */
const kept = (pieces, group = GA) => ({ id: group, members: [], pieces: Object.fromEntries(Object.entries(pieces).map(([entity, x]) => [reqMemberKey(entity), x])) });
const note = (entity, title, more = {}) => ({ [id(entity)]: { entity, title, group: '风筝群', ...more } });

/**
 * The office with 小葵's conversation in 风筝群 (`chat`: its phase, how long ago) and the three tasks of the project sent out from it. `tasks`: id →
 * what is different about one; null for one that is not there.
 */
function snapshot(now, { tasks = {}, chat = {}, lanes = [], alone = false } = {}) {
  const s = reqSnapshot(now, { lanes: [...(chat ? [lane('l1', 'b1', '群聊·小葵 · 风筝节', now, { ago: 30 * MIN, ...chat })] : []), ...lanes] });
  const from = { id: 'l1', title: '群聊·小葵 · 风筝节', chat: 'group', companionId: 'b1' };
  const [place] = s.projects.items;
  place.tasks = place.tasks.map((t) => ({ ...t, companionId: undefined, ...(alone ? {} : { companionId: 'b1', sender: from }), ...tasks[t.id] })).filter((t) => tasks[t.id] !== null);
  return s;
}
const done = (now, ago, more = {}) => ({ status: 'done', lastActivityAt: now - ago, detail: undefined, ...more });
/** All three over, one after the other; a card has the last one first. */
const allOver = (now) => ({ k1: done(now, 12 * MIN), k2: done(now, 11 * MIN), k3: done(now, 10 * MIN) });

async function office({ now = Date.now(), snap = {}, ...more } = {}) {
  const v = await reqOffice({ snap: snapshot(now, snap), ...more });
  v.app.bench.open('reqs');
  await settle();
  /** What the cards of the group chats have: { part: [title, …] }, one for each part there is. */
  v.has = (group = GA) => Object.fromEntries(['review', 'open', 'done'].map((part) => [part, v.card(`${group}:${part}`)]).filter(([, li]) => li).map(([part, li]) => [part, li.querySelectorAll('.req-member-title').map((x) => x.textContent)]));
  v.line = (entity) => v.$('reqBody').querySelectorAll('.req-member').find((li) => li.dataset.rowId === entity) || null;
  v.does = (entity, role) => v.ctl(v.line(entity), role);
  v.told = () => v.$('reqNote').textContent;
  v.go = async (el) => { v.click(el); await settle(); };
  v.next = (at, s) => v.live(snapshot(at, s));
  return v;
}

test('each conversation of a group chat is accepted by itself: the others stay where they are, and done it stands under its group again; 「撤销」 puts it back', async () => {
  const now = Date.now();
  const v = await office({ snap: { tasks: { ...allOver(now), k3: {} , k1: {} } } });
  const { app, click, ctl, card, doc, $, parts } = v;
  // 尾翼配色 is over; 风筝线长度计算 is at work, 起飞时间表 was a moment ago.
  assert.deepEqual(v.has(), { review: ['起飞时间表', '尾翼配色'], open: ['风筝线长度计算'] });
  const go = v.does('task:k2', 'accept');
  assert.deepEqual([go.textContent, go.getAttribute('aria-label'), go.className], ['验收', '验收「尾翼配色」', 'req-ok']);
  click(go);
  assert.deepEqual(app.ops.at(-1), { kind: 'accept', ids: [id('task:k2')], now: app.ops.at(-1).now });
  assert.deepEqual(v.has(), { review: ['起飞时间表'], open: ['风筝线长度计算'], done: ['尾翼配色'] });
  assert.deepEqual(parts().map(([name]) => name), ['待验收 1', '进行中 1', '已完成 1'], 'every conversation counts');
  assert.deepEqual([$('reqUndo').querySelector('.req-undo-text').textContent, v.told()], ['「尾翼配色」已验收', '「尾翼配色」已验收']);
  const undo = ctl($('reqUndo'), 'undo');
  assert.ok(doc.activeElement === undo);
  click(undo);
  assert.deepEqual([v.has(), v.told()], [{ review: ['起飞时间表', '尾翼配色'], open: ['风筝线长度计算'] }, '「尾翼配色」放回去了']);
  assert.ok(doc.activeElement === v.does('task:k2', 'accept'));
  // Done, the line has a tick and when that was; the card is like the ones in the other parts.
  click(v.does('task:k2', 'accept'));
  await app._reqsSaved();
  const li = v.line('task:k2');
  assert.equal(li.querySelector('.req-state').textContent, doneWhen(Date.now(), Date.now(), zh, 'zh'));
  assert.deepEqual([Boolean(li.querySelector('.req-tick')), li.querySelector('.req-dot'), card(`${GA}:done`).className], [true, null, 'req-card is-group']);
  // It is kept with the requirements: so it is in another window, and there again as soon as something new happens in it.
  const w = await office({ list: v.kv.value.requirements, snap: { tasks: { ...allOver(now), k3: {}, k1: {} } } });
  assert.deepEqual(w.has().done, ['尾翼配色']);
  await w.next(Date.now(), { tasks: { ...allOver(now), k2: { status: 'running', lastActivityAt: Date.now() }, k3: {}, k1: {} } });
  assert.deepEqual(w.has(), { review: ['起飞时间表'], open: ['尾翼配色', '风筝线长度计算'] });
});

test('a member of a personal requirement opens its own conversation beside group cards', async () => {
  const v = await office({ list: [stored('aaaa1111', '读书会', ['task:k1'])] });
  const opened = [];
  v.app._openInCindy = target => opened.push(target);
  v.click(v.does('task:k1', 'member'));
  v.click(v.does('task:k1', 'open'));
  assert.deepEqual(opened, [{ kind: 'task', taskId: 'k1' }]);
});

test('in one go: 「验收这 N 个」 on a card with several, 「全部验收」 with more than one card; one alone has its own button and no other', async () => {
  const now = Date.now();
  const list = [stored('aaaa1111', '读书会', ['session:s1'], { reviewAt: now - 5 * MIN })];
  const v = await office({ list, snap: { tasks: allOver(now) } });
  const { app, ctl, click, card, $, parts } = v;
  const all = () => ctl($('reqReviewPart').children[0], 'accept-all');
  const these = () => ctl(card(`${GA}:review`).children[0], 'accept');
  assert.deepEqual([parts()[0], all().getAttribute('aria-label')], [['待验收 4', ['aaaa1111', `${GA}:review`]], '验收这 4 个']);
  assert.deepEqual([these().textContent, these().getAttribute('aria-label')], ['验收这 3 个', '验收群聊「风筝群」里的这 3 个']);
  click(these());
  assert.deepEqual([v.has(), app.ops.at(-1).ids], [{ done: ['起飞时间表', '尾翼配色', '风筝线长度计算'] }, ['task:k3', 'task:k2', 'task:k1'].map((x) => id(x))]);
  assert.deepEqual([$('reqUndo').querySelector('.req-undo-text').textContent, ctl($('reqUndo'), 'undo').getAttribute('aria-label')], ['3 个已验收', '撤销：把「起飞时间表、尾翼配色、风筝线长度计算」放回原处']);
  click(ctl($('reqUndo'), 'undo'));
  assert.deepEqual(v.has(), { review: ['起飞时间表', '尾翼配色', '风筝线长度计算'] });
  click(all());
  assert.deepEqual([parts(), $('reqUndo').querySelector('.req-undo-text').textContent], [[['已完成 4', ['aaaa1111', `${GA}:done`]]], '4 个已验收']);
  click(ctl($('reqUndo'), 'undo'));
  assert.deepEqual(parts()[0], ['待验收 4', ['aaaa1111', `${GA}:review`]]);
  click(ctl(card('aaaa1111'), 'accept'));
  assert.equal(all(), null, 'one card is left, which has its own');
  // Not with words searched for: it would accept those as well that are not on show.
  app.bench.reqs.search('尾翼');
  assert.deepEqual([v.has(), these(), Boolean(v.does('task:k2', 'accept'))], [{ review: ['尾翼配色'] }, null, true]);
  app.bench.reqs.endFind();
  for (const x of ['task:k1', 'task:k2']) click(v.does(x, 'accept'));
  assert.deepEqual([these(), Boolean(v.does('task:k3', 'accept'))], [null, true]);
});

test('each waits by itself once it has rested, without a new snapshot; what was sent out is kept as waiting, what was only said in the group is not', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: T0 });
  const v = await office({ now: T0, snap: { tasks: { k1: done(T0, MIN), k2: { status: 'error', lastActivityAt: T0 - HOUR }, k3: null }, lanes: [lane('l2', 'b2', '群聊·木木 · 订场地', T0, { ago: MIN })] } });
  const { app } = v;
  assert.deepEqual([v.has(), app.ops], [{ open: ['订场地', '尾翼配色', '风筝线长度计算'] }, []], 'what needs the owner first');
  t.mock.timers.tick(REST_MS - MIN - 1);
  app._reqsOver(Date.now());
  assert.deepEqual([v.has().review, app.ops], [undefined, []]);
  t.mock.timers.tick(1);
  app._reqsOver(Date.now());
  assert.deepEqual(v.has(), { review: ['订场地', '风筝线长度计算'], open: ['尾翼配色'] }, 'one that failed stays');
  assert.deepEqual(app.ops, [{ kind: 'review', ids: [id('task:k1')], now: T0 + REST_MS - MIN }]);
  // Somebody goes on with it: in progress again, by itself.
  await v.next(Date.now(), { tasks: { k2: null, k3: null }, lanes: [lane('l2', 'b2', '群聊·木木 · 订场地', Date.now(), { ago: 5 * MIN })] });
  assert.deepEqual([v.has(), app.ops.at(-1)], [{ review: ['订场地'], open: ['风筝线长度计算'] }, { kind: 'resume', ids: [id('task:k1')] }]);
  // The chat has left the office: what was said there is off the list, with nothing to accept.
  await v.next(Date.now(), { tasks: { k2: null, k3: null } });
  assert.deepEqual(v.has(), { open: ['风筝线长度计算'] });
});

test('in progress it can be finished as it is when it waits for the owner or failed, not while somebody works on it; its last word may be from a computer whose clock is ahead', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: T0 });
  const v = await office({ now: T0, snap: { tasks: { k2: { lastActivityAt: T0 + 5000 }, k3: { status: 'error', lastActivityAt: T0 - HOUR } } } });
  const { app, click } = v;
  assert.deepEqual(v.has(), { open: ['尾翼配色', '起飞时间表', '风筝线长度计算'] });
  for (const x of ['task:k1', 'task:k2', 'task:k3']) click(v.does(x, 'member'));
  assert.equal(v.does('task:k1', 'finish'), null, 'it would be back at once');
  assert.deepEqual([v.does('task:k3', 'finish').textContent, v.does('task:k3', 'finish').getAttribute('aria-label')], ['直接完成', '直接完成「起飞时间表」']);
  click(v.does('task:k2', 'finish'));
  assert.deepEqual(app.ops.at(-1), { kind: 'accept', ids: [id('task:k2')], now: T0 + 5000 });
  assert.deepEqual([v.has(), v.told()], [{ open: ['起飞时间表', '风筝线长度计算'], done: ['尾翼配色'] }, '「尾翼配色」已完成']);
  assert.equal(v.line('task:k2').querySelector('.req-inside'), null, 'folded again where it is now');
  click(v.ctl(v.$('reqUndo'), 'undo'));
  assert.deepEqual(v.has(), { open: ['尾翼配色', '起飞时间表', '风筝线长度计算'] });
  assert.ok(v.doc.activeElement === v.does('task:k2', 'member'));
});

test('a done one is put back to wait, with the focus on the next of them', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: T0 });
  const at = (ago) => ({ doneAt: T0 - ago });
  const v = await office({ now: T0, snap: { tasks: allOver(T0) }, list: [stored('aaaa1111', '旧的', [], { createdAt: T0 - HOUR, doneAt: T0 - 6 * MIN }), kept({ 'task:k1': at(5 * MIN), 'task:k2': at(3 * MIN), 'task:k3': at(4 * MIN) })] });
  const { app, click, doc } = v;
  assert.deepEqual([v.has(), v.parts()], [{ done: ['尾翼配色', '起飞时间表', '风筝线长度计算'] }, [['已完成 4', [`${GA}:done`, 'aaaa1111']]]], 'the last accepted first');
  click(v.does('task:k3', 'member'));
  const roles = v.line('task:k3').querySelectorAll('[data-role]').map((b) => b.dataset.role);
  assert.deepEqual(roles, ['member', 'open', 'group', 'desk', 'back', 'again']);
  assert.deepEqual(['back', 'again'].map((r) => [v.does('task:k3', r).textContent, v.does('task:k3', r).getAttribute('aria-label')]), [['放回「待验收」', '把「起飞时间表」放回「待验收」'], ['继续做', '让「起飞时间表」继续做']]);
  click(v.does('task:k3', 'back'));
  assert.deepEqual(app.ops.at(-1), { kind: 'unaccept', was: [{ id: id('task:k3'), reviewAt: T0 }] });
  assert.deepEqual([v.has(), v.told()], [{ review: ['起飞时间表'], done: ['尾翼配色', '风筝线长度计算'] }, '「起飞时间表」放回去了']);
  assert.ok(doc.activeElement === v.does('task:k1', 'member'));
});

test('there is more to do: the words stand right below its line and go to the conversation itself, which is in progress from then on', async () => {
  const now = Date.now();
  const v = await office({ snap: { tasks: allOver(now) } });
  const { app, click, card, doc, write, logic } = v;
  click(v.does('task:k2', 'member'));
  click(v.does('task:k2', 'again'));
  const li = card(`${GA}:review`);
  const [, , above, foot, below] = li.children;
  const titles = (el) => el.querySelectorAll('.req-member-title').map((x) => x.textContent);
  assert.deepEqual([titles(above), Boolean(foot.querySelector('.req-send')), below.hidden, titles(below)], [['起飞时间表', '尾翼配色'], true, false, ['风筝线长度计算']]);
  assert.equal(v.does('task:k2', 'again'), null, 'once is enough');
  const say = () => v.ctl(li, 'say'), go = () => v.ctl(li, 'go');
  assert.ok(doc.activeElement === say());
  // Whom it goes to is said, and is no question.
  const whom = foot.querySelector('.req-who');
  assert.deepEqual([whom.tagName, whom.textContent, v.ctl(li, 'who'), foot.querySelector('.req-form-to').textContent], ['SPAN', '尾翼配色', null, '发给 尾翼配色']);
  assert.deepEqual([go().disabled, say().getAttribute('placeholder')], [true, '要改什么、补什么']);
  write(say(), '红色再深一点');
  // A new snapshot meanwhile touches nothing of what is typed.
  const field = say();
  await v.next(Date.now(), { tasks: { ...allOver(now), k3: { status: 'running' } } });
  assert.ok(say() === field && field.value === '红色再深一点' && doc.activeElement === field);
  assert.deepEqual(v.has(), { review: ['尾翼配色', '风筝线长度计算'], open: ['起飞时间表'] });
  click(go());
  await settle(20);
  assert.deepEqual(logic.did().filter(([type]) => type === 'req-send'), [['req-send', { id: id('task:k2'), name: '尾翼配色', say: '红色再深一点', again: true, known: false, issue: '', to: { kind: 'chat', entity: 'task:k2' } }]]);
  assert.deepEqual([v.has(), v.told()], [{ review: ['风筝线长度计算'], open: ['起飞时间表', '尾翼配色'] }, '发过去了，「尾翼配色」回到「进行中」']);
  assert.equal(card(`${GA}:review`).querySelector('.req-send'), null);
  assert.ok(doc.activeElement === v.does('task:k2', 'member'));
  assert.ok(app.reqView.next <= Date.now() + NO_WORD_MS, 'and waits again when nobody says a word');
});

test('it did not go: the words stay with the reason; Esc puts them away and they are there the next time; accepted meanwhile, there is nothing to say', async () => {
  const now = Date.now();
  const v = await office({ snap: { tasks: allOver(now) } });
  const { click, card, write, logic, press } = v;
  const li = () => card(`${GA}:review`);
  click(v.does('task:k2', 'member'));
  click(v.does('task:k2', 'again'));
  write(v.ctl(li(), 'say'), '红色再深一点');
  logic.fail = 'TARGET_UNAVAILABLE';
  click(v.ctl(li(), 'go'));
  await settle(20);
  assert.deepEqual([li().querySelector('.req-form-error').textContent, v.ctl(li(), 'say').value, v.has().review.length], ['对方现在收不到，换一个试试', '红色再深一点', 3]);
  v.ctl(li(), 'say').focus();
  press('Escape');
  assert.deepEqual([li().querySelector('.req-send'), li().children[4].hidden, v.has().review], [null, true, ['起飞时间表', '尾翼配色', '风筝线长度计算']]);
  assert.ok(v.doc.activeElement === v.does('task:k2', 'again'));
  click(v.does('task:k2', 'again'));
  assert.equal(v.ctl(li(), 'say').value, '红色再深一点');
  click(v.does('task:k2', 'accept'));
  assert.deepEqual([li().querySelector('.req-send'), v.has()], [null, { review: ['起飞时间表', '风筝线长度计算'], done: ['尾翼配色'] }]);
});

test('a buddy’s own conversation in the group is told in the group, by that buddy; so is a task on another computer, by whoever sent it out; with nobody to tell there is no 「继续做」', async () => {
  const now = Date.now();
  const remote = (more) => ({ id: 'dev9::r2', sessionId: 'r2', deviceId: 'dev9', deviceName: '画室 Mac', title: '剪视频', phase: 'finished', lastActivityAt: now - 9 * MIN, ...more });
  const from = { id: 'l1', title: '群聊·小葵 · 风筝节', chat: 'group', companionId: 'b1' };
  const v = await office({ snap: { tasks: { k1: null, k2: null, k3: null }, lanes: [lane('l2', 'b2', '群聊·木木 · 订场地', now), remote({ sender: from })] } });
  const { click, card, write, logic } = v;
  const li = () => card(`${GA}:review`);
  assert.deepEqual(v.has(), { review: ['订场地', '剪视频'] });
  const told = async (entity, say) => {
    click(v.does(entity, 'member'));
    click(v.does(entity, 'again'));
    const whom = li().querySelector('.req-who').textContent;
    write(v.ctl(li(), 'say'), say);
    click(v.ctl(li(), 'go'));
    await settle(20);
    return [whom, logic.did().filter(([type]) => type === 'req-send').at(-1)[1].to];
  };
  const group = { key: 'ga', name: '风筝群' };
  assert.deepEqual(await told('session:l2', '改到周日'), ['风筝群 @木木', { kind: 'group', companionId: 'b2', group }]);
  assert.deepEqual(await told('session:dev9::r2', '短一点'), ['风筝群 @小葵', { kind: 'group', companionId: 'b1', group }]);
  // The group's own Cindy sent it out, and no buddy who could be asked is in the office.
  const w = await office({ snap: { chat: null, tasks: { k1: null, k2: null, k3: null }, lanes: [remote({ sender: { id: '', title: '', chat: '', companionId: '', group: { key: 'gc', name: '跑步群' } } })] } });
  const s = w.app.liveSnapshot;
  s.groups.items.push({ key: 'gc', name: '跑步群', bots: [], colleagues: 0, asked: true });
  w.app._onLive(s);
  await settle();
  w.click(w.does('session:dev9::r2', 'member'));
  assert.deepEqual([w.has('grp-gc'), w.does('session:dev9::r2', 'again')], [{ review: ['剪视频'] }, null]);
});

test('one that left the office stays listed by what was noted of it, to be accepted, opened and gone on with; one that nobody noted is not', async () => {
  const now = Date.now();
  const list = [kept({ 'task:t1': { reviewAt: now - HOUR }, 'session:l9': { doneAt: now - 2 * HOUR }, 'session:dev9::r7': { doneAt: now - 3 * HOUR }, 'task:t0': { reviewAt: now - HOUR } })];
  const pieces = { ...note('task:t1', '场地地图', { where: 'posters', by: '小葵' }), ...note('session:l9', '订午饭', { where: '木木', companionId: 'b2' }), ...note('session:dev9::r7', '剪预告片') };
  const v = await office({ list, pieces, snap: { chat: null, tasks: { k1: null, k2: null, k3: null } } });
  const { app, click, ctl, card, write, logic } = v;
  const lines = (part) => card(`${GA}:${part}`).querySelectorAll('.req-member').map((m) => ['.req-member-title', '.req-member-where'].map((s) => m.querySelector(s).textContent));
  assert.deepEqual([lines('review'), lines('done')], [[['场地地图', 'posters · 小葵派的']], [['订午饭', '木木'], ['剪预告片', '']]]);
  // There is no desk to go to, nor a word of the group to be found; but Cindy still has it.
  const opened = [];
  app._openInCindy = (target) => opened.push(target);
  for (const x of ['task:t1', 'session:l9', 'session:dev9::r7']) {
    click(v.does(x, 'member'));
    assert.deepEqual(['group', 'desk'].map((r) => v.does(x, r)), [null, null]);
    click(v.does(x, 'open'));
  }
  assert.deepEqual(opened, [{ kind: 'task', taskId: 't1' }, { kind: 'session', sessionId: 'l9', fallbackCompanionId: 'b2' }, { kind: 'session', sessionId: 'r7', deviceId: 'dev9' }]);
  const to = async (x, part) => {
    click(v.does(x, 'again'));
    write(ctl(card(`${GA}:${part}`), 'say'), '再来一次');
    click(ctl(card(`${GA}:${part}`), 'go'));
    await settle(20);
    return logic.did().filter(([type]) => type === 'req-send').at(-1)[1].to;
  };
  assert.deepEqual(await to('session:l9', 'done'), { kind: 'group', companionId: 'b2', group: { key: 'ga', name: '风筝群' } });
  assert.deepEqual(await to('task:t1', 'review'), { kind: 'chat', entity: 'task:t1' });
  assert.deepEqual(v.has(), { open: ['订午饭', '场地地图'], done: ['剪预告片'] });
  // Its group is known by the note alone, too.
  const w = await office({ list: [kept({ 'task:t5': { doneAt: now - HOUR } }, 'grp-gz')], pieces: { [id('task:t5', 'grp-gz')]: { entity: 'task:t5', title: '集合时间', group: '春游' } } });
  assert.deepEqual([w.has('grp-gz'), w.card('grp-gz:done').querySelector('.req-name').textContent], [{ done: ['集合时间'] }, '春游']);
});

test('an ambiguous conversation counts in neither room before its origin is known', async () => {
  const now = Date.now();
  const snap = snapshot(now, { chat: null, alone: true, tasks: { k1: null, k2: null }, lanes: [lane('l5', 'b1', '谁也认不出', now)] });
  snap.groups.items.push({ key: 'gb2', name: '摄影群', bots: ['b1'], colleagues: 0 });
  const v = await reqOffice({ snap });
  v.app.bench.open('reqs');
  assert.equal(v.$('reqBody').querySelectorAll('.req-member').length, 0);
  assert.equal(v.$('reqBody').querySelector('[data-role=accept]'), null);
});

test('of a group chat’s done ones there are five to see, the rest once they are asked for', async () => {
  const now = Date.now();
  const ids = Array.from({ length: 8 }, (_, i) => `task:p${i}`);
  const v = await office({ list: [kept(Object.fromEntries(ids.map((x, i) => [x, { doneAt: now - (i + 1) * HOUR }])))], pieces: Object.assign({}, ...ids.map((x, i) => note(x, `第 ${i + 1} 个`))), snap: { chat: null, alone: true } });
  const { click, ctl, card, parts, doc } = v;
  assert.deepEqual([v.has().done, parts().at(-1)[0]], [['第 1 个', '第 2 个', '第 3 个', '第 4 个', '第 5 个'], '已完成 8']);
  const more = ctl(card(`${GA}:done`), 'show');
  assert.equal(more.textContent, '再看 3 个');
  more.focus();
  click(more);
  assert.deepEqual([v.has().done.length, ctl(card(`${GA}:done`), 'show')], [8, null]);
  assert.ok(doc.activeElement === v.does('task:p5', 'member'), 'on the first of those that came');
  // One that something is said to stays in sight with the words, also when others are accepted meanwhile.
  v.app.bench.reqs.ui.shown.clear();
  v.app.bench.reqs.draw();
  click(v.does('task:p4', 'member'));
  click(v.does('task:p4', 'again'));
  assert.deepEqual([v.has().done.length, Boolean(ctl(card(`${GA}:done`), 'say'))], [5, true]);
  v.app._reqOp({ kind: 'accept', ids: [id('task:p7')], now: Date.now() });
  assert.deepEqual([v.has().done, ctl(card(`${GA}:done`), 'show').textContent], [['第 8 个', '第 1 个', '第 2 个', '第 3 个', '第 4 个', '第 5 个'], '再看 2 个']);
  assert.ok(card(`${GA}:done`).children[2].querySelectorAll('.req-member').at(-1) === v.line('task:p4'), 'right above the words');
  click(ctl(card(`${GA}:done`), 'cancel-send'));
  assert.equal(v.has().done.length, 5);
  // Searched for, they are found wherever they are.
  v.app.bench.reqs.ui.shown.clear();
  v.app.bench.reqs.search('第 7');
  assert.deepEqual(v.has(), { done: ['第 7 个'] });
});

test('beside the office a card that is pointed at lights those on it and whoever sent them out, not the rest of its group', async () => {
  const now = Date.now();
  const v = await office({ snap: { tasks: { ...allOver(now), k1: {} }, lanes: [lane('l2', 'b2', '群聊·木木 · 订场地', now, { phase: 'running', ago: 0 })] } });
  const { app, card } = v;
  assert.equal(app.bench.size, 'dock');
  const lit = (el) => { el.dispatchEvent({ type: 'pointerover' }); const s = app.renderer.lastState; return [s.reqPreview, s.reqPreviewIds]; };
  assert.deepEqual(lit(card(`${GA}:review`)), [GA, ['task:k3', 'companion:b1', 'task:k2']]);
  assert.deepEqual(lit(card(`${GA}:open`)), [GA, ['companion:b2', 'task:k1', 'companion:b1']]);
  v.$('reqBody').dispatchEvent({ type: 'pointerleave' });
  assert.deepEqual([app.renderer.lastState.reqPreview, app.renderer.lastState.reqPreviewIds], [null, null]);
  // 「只看它」 is about the whole group chat.
  v.click(v.ctl(card(`${GA}:open`), 'menu'));
  v.click(v.item('only'));
  assert.deepEqual(app.only.what, { kind: 'req', id: GA });
});

test('searched for by a conversation, by where that is or by the group’s name: only those that fit, unless the name does', async () => {
  const now = Date.now();
  const v = await office({ list: [kept({ 'task:k2': { doneAt: now } })], snap: { tasks: { ...allOver(now), k1: {} } } });
  const found = (word) => { v.app.bench.reqs.search(word); return v.has(); };
  assert.deepEqual(found('起飞'), { review: ['起飞时间表'] });
  assert.deepEqual(found('尾翼'), { done: ['尾翼配色'] });
  const all = { review: ['起飞时间表'], open: ['风筝线长度计算'], done: ['尾翼配色'] };
  for (const word of ['kite-tr', '小葵', '风筝群']) assert.deepEqual(found(word), all, word);
  assert.deepEqual([found('没有这个'), v.$('reqEmpty').textContent], [{}, '没有对得上的会话']);
});

test('two senders in one thread share a card, with a separate acceptance for a different thread of the same name', async () => {
  const now = Date.now();
  const sender = (laneId, buddy, thread, title) => ({
    id: laneId, title, chat: 'group', companionId: buddy, group: { key: 'ga', name: '风筝群', thread },
  });
  const tasks = allOver(now);
  tasks.k1.sender = sender('a','b1','t1','周末活动');
  tasks.k2.sender = sender('b','b2','t1','风筝节准备');
  tasks.k3.sender = sender('c','b1','t2','周末活动');
  const v = await office({ now, snap: { chat: null, tasks } });
  const first = () => v.card(GA + ':t1:review');
  const second = () => v.card(GA + ':t2:review');
  assert.equal(first().querySelectorAll('.req-member').length, 2);
  assert.equal(second().querySelectorAll('.req-member').length, 1);
  assert.match(first().querySelector('.req-name').textContent, /风筝群/);
  assert.equal(v.app.reqView.groups.length, 1);
  await v.go(v.ctl(first(), 'accept'));
  assert.deepEqual(v.app.ops.at(-1).ids.sort(), [id('task:k1'),id('task:k2')].sort());
  assert.ok(!first() && second());
  assert.equal(v.card(GA + ':t1:done').querySelectorAll('.req-member').length, 2);
  await v.go(v.ctl(v.$('reqUndo'), 'undo'));
  assert.ok(first() && second());
  v.click(v.ctl(first(), 'menu'));
  v.click(v.item('only'));
  assert.ok(v.app.only.ids.has('task:k1') && v.app.only.ids.has('task:k2'));
  assert.ok(!v.app.only.ids.has('task:k3'));
});

test('a verified route and a later acceptance survive a pending sender lookup on restart', async () => {
  const now = Date.now(), entity = 'task:k1';
  const list = [kept({ [entity]: { reviewAt: now - 8 * MIN } }),
    kept({ [entity]: { doneAt: now - MIN } }, 'grp-gold')];
  const pieces = { [id(entity, 'grp-gold')]: { entity, title: '风筝线长度计算', group: '风筝群', roomKey: 'ga', thread: 't4', topic: '准备材料' } };
  const sender = { id: 'l1', title: '旧标题', chat: 'group', pending: true, companionId: 'b1' };
  const tasks = { k1: done(now, HOUR, { sender }), k2: null, k3: null };
  const v = await office({ list, pieces, snap: { chat: null, tasks } });
  assert.equal(v.card(GA + ':t4:done').querySelectorAll('.req-member').length, 1);
  assert.equal(v.$('reqBody').querySelectorAll('.req-member').length, 1);
  await v.next(now, { chat: null, tasks: { ...tasks, k1: { sender, status: 'running', lastActivityAt: now } } });
  assert.equal(v.card(GA + ':t4:open').querySelectorAll('.req-member').length, 1);
  assert.equal(v.$('reqBody').querySelectorAll('.req-member').length, 1);
});

test('a saved conversation displayed under a topic alias and its actual room only counts once after restart', async () => {
  const now = Date.now();
  const entity = 'task:retained', other = 'task:another';
  const list = [kept({ [entity]: { doneAt:now-HOUR } }),
    kept({ [entity]: { reviewAt:now-MIN }, [other]:{ reviewAt:now-MIN } }, 'grp-gold')];
  const data = { group:'风筝群', roomKey:'ga', thread:'t4', topic:'场地确认' };
  const pieces = {
    ...note(entity,'预约场地',data),
    [id(entity,'grp-gold')]: {entity,title:'预约场地',...data},
    [id(other,'grp-gold')]: {entity:other,title:'安排座位',...data},
  };
  const v = await office({ list, pieces, snap:{chat:null, tasks:{k1:null,k2:null,k3:null}} });
  const contents = part => v.card(GA + ':t4:' + part).querySelectorAll('.req-member-title').map(x=>x.textContent);
  assert.deepEqual(contents('done'), ['预约场地']);
  assert.deepEqual(contents('review'), ['安排座位']);
  assert.equal(v.$('reqBody').querySelectorAll('.req-member').length, 2);
  await v.go(v.does(other,'accept'));
  assert.deepEqual(contents('done').sort(), ['预约场地','安排座位'].sort());
  await v.go(v.ctl(v.$('reqUndo'),'undo'));
  assert.deepEqual(contents('review'), ['安排座位']);
});
