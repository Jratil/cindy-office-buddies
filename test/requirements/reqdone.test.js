// The three parts of the requirements' page (workbench/reqs.js): what waits for the owner to accept it, what is in progress, and what is done.
// How work that is over gets from one to the next, and back. Driven on the page's real markup (test/helpers/minidom.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { doneWhen } from '../../src/workbench/parts.js';
import { openReqs, doneReqs, reqMemberKey, REQ_MAX, REST_MS } from '../../src/requirements/requirements.js';
import { prefsFromStore, prefsToStore } from '../../src/app.js';
import { makeT } from '../../src/shared/i18n.js';
import { lane, reqOffice, reqSnapshot, stored } from '../helpers/reqoffice.js';

const MIN = 60000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const zh = makeT('zh-CN');
const en = makeT('en');
const waits = (ago = 5 * MIN) => ({ reviewAt: Date.now() - ago });
const done = (ago, took = DAY) => ({ createdAt: Date.now() - ago - took, doneAt: Date.now() - ago });

test('three parts: what waits to be accepted, what is in progress, what is done, each with how many; one without any is not there', async () => {
  const v = await reqOffice({ list: [stored('aaaa1111', '风筝节', ['task:k1']), stored('bbbb2222', '起飞表', ['task:k3'], waits()), stored('cccc3333', '旧的', [], done(HOUR))] });
  const { $, app, parts } = v;
  app.bench.open('reqs');
  assert.deepEqual(parts(), [['待验收 1', ['bbbb2222']], ['进行中 1', ['aaaa1111']], ['已完成 1', ['cccc3333']]]);
  assert.equal($('reqTop').querySelectorAll('[data-role="tab"]').length, 0, 'no switch between lists');
  assert.equal($('reqReviewPart').querySelector('.req-sec-fold').getAttribute('aria-expanded'), 'true');
  assert.deepEqual(['reqReview', 'reqList', 'reqDoneList'].map((id) => $(id).getAttribute('aria-label')), ['待验收', '进行中', '已完成']);
  app._reqOp({ kind: 'remove', id: 'bbbb2222' });
  app._reqOp({ kind: 'remove', id: 'cccc3333' });
  assert.deepEqual(parts(), [['进行中 1', ['aaaa1111']]]);
  assert.equal($('reqEmpty').hidden, true);
  // None at all: a line, and the way to the first.
  app._reqOp({ kind: 'remove', id: 'aaaa1111' });
  assert.deepEqual([parts(), $('reqEmpty').hidden, $('reqEmpty').textContent], [[], false, '还没有需求新建需求']);
  v.click(v.ctl($('reqEmpty'), 'new'));
  assert.deepEqual([$('reqEmpty').hidden, v.doc.activeElement.dataset.role], [true, 'form-name']);
});

test('a part is folded by its head, and stays so; what is looked for or opened by its name is shown all the same', async () => {
  const v = await reqOffice({ list: [stored('aaaa1111', '风筝节', ['task:k1']), stored('bbbb2222', '起飞表', ['task:k3'], waits()), stored('cccc3333', '旧的', [], done(HOUR))] });
  const { app, parts, click, fold, doc, $ } = v;
  app.bench.open('reqs');
  click(fold('review'));
  assert.deepEqual(parts(), [['待验收 1'], ['进行中 1', ['aaaa1111']], ['已完成 1', ['cccc3333']]]);
  assert.ok(doc.activeElement === fold('review'), 'the focus stays on its head');
  assert.equal(fold('review').getAttribute('aria-expanded'), 'false');
  click(fold('done'));
  assert.deepEqual([app.prefs.reqFold, app.saved], [['review', 'done'], ['reqFold', 'reqFold']]);
  // Closed and opened again: as it was left.
  app.bench.close();
  app.bench.open('reqs');
  assert.deepEqual(parts().map((x) => x.length), [1, 2, 1]);
  // Searched for: found in a folded part as well, and folded again afterwards.
  app.bench.reqs.search('起飞');
  assert.deepEqual(parts(), [['待验收 1', ['bbbb2222']]]);
  app.bench.reqs.endFind();
  assert.deepEqual(parts().map((x) => x.length), [1, 2, 1]);
  // From the list at the edge: its part is open for this once.
  app.bench.close();
  app.bench.open('reqs', { id: 'bbbb2222' });
  assert.deepEqual([parts().map((x) => x.length), v.card('bbbb2222').classList.contains('is-sought')], [[2, 2, 1], true]);
  assert.deepEqual(app.prefs.reqFold, ['review', 'done']);
  click(fold('review'));
  assert.equal($('reqReview').hidden, true, 'and folds with one press');
  click(fold('review'));
  assert.deepEqual([$('reqReview').hidden, app.prefs.reqFold], [false, ['done']]);
  // What is kept: only parts that there are.
  assert.deepEqual(prefsFromStore({ reqFold: ['done', 'x', 7, 'review'] }, {}).reqFold, ['review', 'done']);
  for (const odd of [null, 'done', { done: true }]) assert.deepEqual(prefsFromStore({ reqFold: odd }, {}).reqFold, []);
  assert.deepEqual(['reqFold' in prefsToStore(prefsFromStore({}, {})), prefsToStore(prefsFromStore({ reqFold: ['open'] }, {})).reqFold], [false, ['open']]);
});

test('work that is over waits to be accepted by itself, which is kept once; it is in progress again by itself once something runs', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-09-15T11:40:00') });
  const v = await reqOffice({ list: [stored('aaaa1111', '起飞表', ['task:k3'])], snap: { status: { k3: 'running' } } });
  const { app, kv, parts } = v;
  app.bench.open('reqs');
  assert.deepEqual([parts(), app.ops], [[['进行中 1', ['aaaa1111']]], []]);
  // Its last task ends. A step in between is no end: only what has rested for a while is over.
  const over = { status: { k3: 'done' } };
  const snap = (ago) => {
    const s = reqSnapshot(Date.now(), over);
    s.projects.items[0].tasks[2].lastActivityAt = Date.now() - ago;
    return s;
  };
  await v.live(snap(0));
  assert.deepEqual(app.ops, []);
  t.mock.timers.tick(REST_MS - 1);
  app._reqsOver(Date.now());
  assert.deepEqual(app.ops, []);
  t.mock.timers.tick(1);
  app._reqsOver(Date.now());
  await app._reqsSaved();
  assert.deepEqual(app.ops, [{ kind: 'review', ids: ['aaaa1111'], now: Date.now() }]);
  assert.deepEqual([parts(), kv.value.requirements[0].reviewAt], [[['待验收 1', ['aaaa1111']]], Date.now()]);
  await v.live(snap(REST_MS + 5000));
  assert.equal(app.ops.length, 1, 'said once');
  // Somebody goes on with it: not over after all, though a moment is let pass.
  t.mock.timers.tick(REST_MS + 1000);
  await v.live({ status: { k3: 'running' } });
  await app._reqsSaved();
  assert.deepEqual(app.ops.at(-1), { kind: 'resume', ids: ['aaaa1111'] });
  assert.deepEqual([parts(), 'reviewAt' in kv.value.requirements[0]], [[['进行中 1', ['aaaa1111']]], false]);
});

test('nothing is said of how one stands before all is known that it hangs on: who is in the office, and who is at one that was handed out', async () => {
  const list = [stored('aaaa1111', '起飞表', ['task:k3'])];
  const items = { aaaa1111: { text: '', sends: [{ kind: 'buddy', companionId: 'b1', at: Date.now() - 3 * MIN, seenAt: Date.now() - 2 * MIN }] } };
  // The conversations are not read yet.
  const early = reqSnapshot(Date.now());
  const v = await reqOffice({ list, snap: { ...early, sessions: { state: 'loading', items: [] } } });
  assert.deepEqual(v.app.ops, []);
  await v.live(early);
  assert.deepEqual(v.app.ops.map((o) => o.kind), ['review']);
  // The hand-outs are on their way: with them it goes on.
  const w = await reqOffice({ list, items });
  assert.deepEqual([w.app.ops, w.app.reqView.state.get('aaaa1111')], [[], 'open']);
  assert.deepEqual(w.app.reqView.members.get('aaaa1111'), ['task:k3', 'companion:b1'], 'and lights whoever has it');
});

test('「验收」: done only then. 「撤销」 is one key away for a while and puts it back as it was', async (t) => {
  const v = await reqOffice({ list: [stored('aaaa1111', '风筝节', ['task:k1']), stored('bbbb2222', '起飞表', ['task:k3'], waits(9 * MIN)), stored('cccc3333', '读书会', ['session:s1'], waits())] });
  const { $, app, ctl, card, click, doc, parts } = v;
  t.mock.timers.enable({ apis: ['setTimeout'] });
  app.bench.open('reqs');
  const was = app.reqs[1].reviewAt;
  const go = ctl(card('bbbb2222'), 'accept');
  assert.deepEqual([go.textContent, go.getAttribute('aria-label'), go.className], ['验收', '验收「起飞表」', 'primary is-small']);
  assert.equal(ctl(card('aaaa1111'), 'accept'), null, 'not while it is in progress');
  click(go);
  assert.deepEqual(parts(), [['待验收 1', ['cccc3333']], ['进行中 1', ['aaaa1111']], ['已完成 1', ['bbbb2222']]]);
  assert.deepEqual([app.ops.at(-1).kind, app.ops.at(-1).ids], ['accept', ['bbbb2222']]);
  assert.deepEqual([$('reqUndo').hidden, $('reqUndo').querySelector('.req-undo-text').textContent, $('reqNote').textContent], [false, '「起飞表」已验收', '「起飞表」已验收']);
  const undo = ctl($('reqUndo'), 'undo');
  assert.ok(doc.activeElement === undo);
  assert.equal(undo.getAttribute('aria-label'), '撤销：把「起飞表」放回原处');
  click(undo);
  assert.deepEqual(parts(), [['待验收 2', ['bbbb2222', 'cccc3333']], ['进行中 1', ['aaaa1111']]]);
  assert.equal(app.reqs[1].reviewAt, was, 'waiting since then');
  assert.deepEqual([$('reqUndo').hidden, doc.activeElement === ctl(card('bbbb2222'), 'accept'), $('reqNote').textContent], [true, true, '「起飞表」放回去了']);
  // Not taken back, the offer goes by itself.
  click(ctl(card('bbbb2222'), 'accept'));
  t.mock.timers.tick(7900);
  assert.equal($('reqUndo').hidden, false);
  t.mock.timers.tick(200);
  assert.deepEqual([$('reqUndo').hidden, doneReqs(app.reqs).map((q) => q.id)], [true, ['bbbb2222']]);
});

test('「全部验收」 is there from two on and accepts them all, a group chat too; 「撤销」 takes back all of it. Not while only some are listed', async () => {
  const now = Date.now();
  // The other computer's clock is a little ahead: its last word is from the future.
  const v = await reqOffice({ list: [stored('aaaa1111', '起飞表', ['task:k3'], waits()), stored('bbbb2222', '读书会', ['session:s1'], waits())], snap: { lanes: [lane('l1', 'b1', '风筝群', now)] } });
  const { $, app, ctl, click, parts } = v;
  app.bench.open('reqs');
  const all = () => ctl($('reqReviewPart').children[0], 'accept-all');
  assert.deepEqual(parts()[0], ['待验收 3', ['aaaa1111', 'bbbb2222', 'grp-ga:review']]);
  assert.deepEqual([all().textContent, all().getAttribute('aria-label')], ['全部验收', '验收这 3 个']);
  app.bench.reqs.search('会');
  assert.equal(all(), null);
  app.bench.reqs.endFind();
  click(all());
  assert.deepEqual(parts(), [['已完成 3', ['aaaa1111', 'bbbb2222', 'grp-ga:done']]]);
  assert.equal($('reqUndo').querySelector('.req-undo-text').textContent, '3 个已验收');
  click(ctl($('reqUndo'), 'undo'));
  assert.deepEqual(parts(), [['待验收 3', ['aaaa1111', 'bbbb2222', 'grp-ga:review']]]);
  for (const id of ['aaaa1111', 'bbbb2222']) click(ctl(v.card(id), 'accept'));
  assert.equal(all(), null, 'one left: its own button will do');
  // Not with words searched for either, though two of them fit: it would accept those that are not on show as well.
  const w = await reqOffice({ list: [stored('aaaa1111', '风筝节', [], waits()), stored('bbbb2222', '风筝展', [], waits()), stored('cccc3333', '读书会', [], waits())] });
  w.app.bench.open('reqs');
  assert.ok(w.$('reqReviewPart').querySelector('[data-role="accept-all"]'));
  w.app.bench.reqs.search('风筝');
  assert.deepEqual([w.ids('reqReview'), w.$('reqReviewPart').querySelector('[data-role="accept-all"]')], [['aaaa1111', 'bbbb2222'], null]);
});

test('what an agent said when its work was over is on the card that waits: who and when, three lines of it, all of it when pressed', async () => {
  const at = Date.now() - 6 * MIN;
  const v = await reqOffice({
    list: [stored('aaaa1111', '起飞表', ['task:k3'], waits()), stored('bbbb2222', '风筝节', ['task:k1'])],
    items: { aaaa1111: { text: '列一张表', sends: [], report: { text: '表做好了。\n<b>第二行</b>', at, companionId: 'b1' } }, bbbb2222: { text: '', sends: [], report: { text: '上一次的', at, companionId: 'b1' } } },
  });
  const { app, card, ctl, click, doc } = v;
  app.bench.open('reqs');
  const said = () => ctl(card('aaaa1111'), 'report');
  assert.equal(said().querySelector('small').textContent, `小葵交付 · ${doneWhen(at, Date.now(), zh, 'zh').replace('今天 ', '')}`);
  assert.equal(said().querySelector('span').textContent, '表做好了。\n<b>第二行</b>', 'as it was written, no markup');
  assert.deepEqual([said().classList.contains('is-whole'), said().getAttribute('aria-expanded')], [false, 'false']);
  // Below what was to be done, above who has it.
  assert.deepEqual(card('aaaa1111').querySelector('.req-card-body').children.map((x) => x.className.split(' ')[0]), ['req-text', 'req-report', 'req-members']);
  click(said());
  assert.deepEqual([said().classList.contains('is-whole'), said().getAttribute('aria-expanded'), doc.activeElement === said()], [true, 'true', true]);
  click(said());
  assert.equal(said().classList.contains('is-whole'), false);
  assert.equal(ctl(card('bbbb2222'), 'report'), null, 'one that goes on again has nothing to accept');
  // By a conversation, and by somebody who is not in the office any more.
  for (const [by, words] of [[{ entity: 'task:k3' }, /^「起飞时间表」交付 · /], [{ companionId: 'gone' }, /^交付 · /], [{}, /^交付 · /]]) {
    v.logic.items.aaaa1111.report = { text: '表做好了。', at, ...by };
    v.logic.info++;
    await v.live();
    assert.match(said().querySelector('small').textContent, words);
  }
  // The focus stays on it, however many conversations there are below.
  const lanes = Array.from({ length: 7 }, (_, i) => lane(`l${i}`, 'b1', `群聊·小葵 · 第 ${i} 段`, Date.now(), { ago: 30 * MIN }));
  const w = await reqOffice({ snap: { lanes }, list: [stored('aaaa1111', '起飞表', lanes.map((c) => `session:${c.id}`), waits())], items: { aaaa1111: { text: '', sends: [], report: { text: '表做好了。', at } } } });
  w.app.bench.open('reqs');
  const whole = () => w.ctl(w.card('aaaa1111'), 'report');
  whole().focus();
  w.click(whole());
  assert.deepEqual([w.card('aaaa1111').querySelectorAll('.req-member').length, whole().getAttribute('aria-expanded'), w.doc.activeElement === whole()], [7, 'true', true]);
});

test('「直接完成」 behind the ⋯ of one in progress: done without waiting first, and back in progress when it is taken back', async () => {
  const v = await reqOffice({ list: [stored('aaaa1111', '风筝节', ['task:k1']), stored('bbbb2222', '起飞表', ['task:k3'], waits())] });
  const { $, app, card, ctl, click, item, parts, press } = v;
  app.bench.open('reqs');
  click(ctl(card('bbbb2222'), 'menu'));
  assert.equal(item('finish'), null, 'one that waits is accepted on its card');
  press('Escape');
  click(ctl(card('aaaa1111'), 'menu'));
  assert.equal(item('finish').textContent, '直接完成');
  click(item('finish'));
  assert.deepEqual([parts().at(-1), $('reqUndo').querySelector('.req-undo-text').textContent], [['已完成 1', ['aaaa1111']], '「风筝节」已完成']);
  click(ctl($('reqUndo'), 'undo'));
  assert.deepEqual(parts(), [['待验收 1', ['bbbb2222']], ['进行中 1', ['aaaa1111']]]);
});

test('a done one\'s row: when, how long it took, how many; pressed, what it was about, what came of it and who of it is still here', async () => {
  const now = Date.now();
  const v = await reqOffice({
    list: [stored('aaaa1111', '风筝节', ['task:k1', 'task:gone'], done(HOUR, 3 * DAY + HOUR)), stored('bbbb2222', '读书会', [], done(30 * MIN, HOUR))],
    items: { aaaa1111: { text: '第一行\n第二行', sends: [], report: { text: '都好了', at: now - 2 * HOUR } } },
  });
  const { $, app, card, ctl, click, ids, doc } = v;
  app.bench.open('reqs');
  assert.deepEqual(ids('reqDoneList'), ['bbbb2222', 'aaaa1111'], 'the last accepted first');
  const row = () => card('aaaa1111');
  const words = (el) => [el.querySelector('.req-name').textContent, el.querySelector('.req-muted').textContent.replace(/\u00a0/g, ' ')];
  assert.deepEqual(words(row()), ['风筝节 ✓', `${doneWhen(now - HOUR, now, zh, 'zh').replace(/\d$/, '$& ')}验收 · 用了 3 天 · 2 个会话`]);
  assert.deepEqual(words(card('bbbb2222')), ['读书会 ✓', `${doneWhen(now - 30 * MIN, now, zh, 'zh').replace(/\d$/, '$& ')}验收 · 不到一天 · 没有会话`]);
  assert.equal(ctl(card('bbbb2222'), 'show'), null, 'nothing more to tell of it');
  assert.equal(row().querySelector('.req-card-body').textContent, '');
  click(ctl(row(), 'show'));
  assert.ok(doc.activeElement === ctl(row(), 'show'));
  const inside = row().querySelector('.req-card-body');
  assert.deepEqual([inside.querySelector('.req-text').textContent, inside.querySelector('.req-report span').textContent, inside.querySelectorAll('.req-member-title').map((x) => x.textContent)], ['第一行\n第二行', '都好了', ['风筝线长度计算']]);
  const roles = () => [...new Set(inside.querySelectorAll('.req-members button').map((b) => b.dataset.role))];
  assert.deepEqual(roles(), ['member', 'open']);
  click(inside.querySelector('[data-role="member"]'));
  assert.deepEqual(roles(), ['member', 'open', 'desk'], 'only to go to: not to take it out');
  click(ctl(row(), 'show'));
  assert.equal(row().querySelector('.req-card-body').textContent, '');
  assert.equal($('reqDoneList').children.length, 2);
});

test('five done ones at first; 「再看 N 个」 brings the rest, and the focus to the first of them', async () => {
  const v = await reqOffice({ list: Array.from({ length: 8 }, (_, i) => stored(`done000${i}`, `做过的 ${i}`, [], done((i + 1) * HOUR))) });
  const { $, app, click, ids, ctl, doc, parts } = v;
  app.bench.open('reqs');
  const rest = () => ctl($('reqDonePart'), 'all');
  assert.deepEqual([parts()[0][0], ids('reqDoneList').length, rest().textContent], ['已完成 8', 5, '再看 3 个']);
  // Looked for, the others are found as well.
  app.bench.reqs.search('做过的 7');
  assert.deepEqual([ids('reqDoneList'), rest()], [['done0007'], null]);
  app.bench.reqs.endFind();
  click(rest());
  assert.deepEqual([ids('reqDoneList').length, rest(), $('reqDoneList').children[5].contains(doc.activeElement)], [8, null, true]);
  app.bench.close();
  app.bench.open('reqs');
  assert.equal(ids('reqDoneList').length, 5);
});

test('a done one that is not done after all: 「放回」 behind its ⋯, with what is left of it; 「删除」 is asked first', async () => {
  const v = await reqOffice({ list: [stored('aaaa1111', '风筝节', ['task:k1', 'task:k3'], done(HOUR)), stored('bbbb2222', '尾翼', ['task:k3']), stored('cccc3333', '读书会', [], done(2 * HOUR))] });
  const { app, card, ctl, click, item, doc, $ } = v;
  app.bench.open('reqs');
  click(ctl(card('aaaa1111'), 'menu'));
  assert.deepEqual([item('back').textContent, item('delete').textContent, item('finish'), item('edit')], ['放回「进行中」', '删除', null, null]);
  click(item('back'));
  assert.deepEqual(openReqs(app.reqs).map((q) => [q.id, q.members.length]), [['aaaa1111', 1], ['bbbb2222', 1]], 'task:k3 is in another by now');
  assert.deepEqual(app.reqs[0].members, [reqMemberKey('task:k1')]);
  assert.deepEqual([doc.activeElement === ctl(card('cccc3333'), 'again'), $('reqNote').textContent], [true, '「风筝节」放回去了']);
  click(ctl(card('cccc3333'), 'menu'));
  click(item('delete'));
  assert.equal(item('delete').textContent, '确认删除');
  click(item('delete'));
  assert.deepEqual([card('cccc3333'), doneReqs(app.reqs).length], [null, 0]);
});

test('no more than so many that are not done: 「新建」, 「继续做」 and 「放回」 say why they cannot', async () => {
  const v = await reqOffice({ list: [...Array.from({ length: REQ_MAX }, (_, i) => stored('open' + String(i).padStart(4, '0'), '需求 ' + i)), stored('done0000', '旧的', [], done(HOUR))] });
  const { $, app, card, ctl, click, item } = v;
  app.bench.open('reqs');
  const why = `没完成的最多 ${REQ_MAX} 个，先验收或删掉一个`;
  click(ctl(card('done0000'), 'menu'));
  for (const b of [$('reqTop').querySelector('[data-role="new"]'), ctl(card('done0000'), 'again'), item('back')]) assert.deepEqual([b.disabled, b.getAttribute('title')], [true, why], b.dataset.role);
});

test('the done ones are out of the office: not at its edge, in the details menu or in More\'s count', async () => {
  const v = await reqOffice({ list: [stored('aaaa1111', '风筝节', ['task:k1']), stored('bbbb2222', '读书会', ['session:s1'], done(HOUR))] });
  const { $, app } = v;
  assert.equal($('reqHandle').getAttribute('aria-label'), '需求，进行中 1 个');
  app.bench.handle.show();
  assert.deepEqual($('wbQuick').querySelectorAll('[data-req-peek]').map((r) => r.dataset.reqPeek), ['aaaa1111']);
  app.bench.handle.hide(false);
  assert.equal(app._tipState().reqs, 1, "More's count");
  assert.equal(app._reqOf('session:s1'), null, 'its conversation is in none now');
});

test('「添加会话」 and the words to send change the height of the card\'s foot in both directions, not with reduced motion', async () => {
  const v = await reqOffice({ list: [stored('aaaa1111', '风筝节', ['task:k1'])] });
  const { $, app, card, ctl, click } = v;
  app.reducedMotion = false;
  app.bench.open('reqs');
  const proto = Object.getPrototypeOf($('reqList'));
  const moved = [];
  proto.animate = function (keyframes, timing) {
    moved.push([this.className, keyframes, timing]);
    return { onfinish: null, oncancel: null };
  };
  const shells = () => moved.filter(([cls]) => cls === 'req-card-add').map(([, k, { duration }]) => [k[0].height, k[1].height, duration]);
  try {
    click(ctl(card('aaaa1111'), 'add'));
    const inside = moved.filter(([cls]) => cls === 'req-picker');
    assert.deepEqual([inside.length, inside[0][1], inside[0][2].duration], [1, [{ opacity: 0 }, { opacity: 1 }], 100]);
    assert.deepEqual(shells(), [['10px', '10px', 170]]);
    click(ctl(card('aaaa1111'), 'pick-cancel'));
    assert.equal(shells()[1][2], 120);
    moved.length = 0;
    click(ctl(card('aaaa1111'), 'send'));
    assert.deepEqual([shells().length, moved.some(([cls]) => cls === 'req-send')], [1, true]);
    app.reducedMotion = true;
    moved.length = 0;
    click(ctl(card('aaaa1111'), 'cancel-send'));
    assert.deepEqual(moved, []);
  } finally {
    delete proto.animate;
  }
});

test('when it was, in words: today or yesterday with the time, else the day (and the year when not this one)', () => {
  const now = new Date(2026, 11, 20, 18, 30).getTime();
  const at = (y, m, d, h, min) => new Date(y, m, d, h, min).getTime();
  assert.equal(doneWhen(at(2026, 11, 20, 15, 5), now, zh, 'zh'), '今天 15:05');
  assert.equal(doneWhen(at(2026, 11, 19, 9, 0), now, zh, 'zh'), '昨天 09:00');
  assert.equal(doneWhen(at(2026, 11, 2, 9, 0), now, zh, 'zh'), '12月2日');
  assert.equal(doneWhen(at(2025, 0, 5, 9, 0), now, zh, 'zh'), '2025年1月5日');
  assert.equal(doneWhen(at(2026, 11, 20, 15, 5), now, en, 'en'), 'today at 15:05');
  assert.equal(doneWhen(at(2026, 11, 19, 9, 0), now, en, 'en'), 'yesterday at 09:00');
  assert.equal(doneWhen(at(2026, 11, 2, 9, 0), now, en, 'en'), 'Dec 2');
  assert.equal(doneWhen(at(2025, 0, 5, 9, 0), now, en, 'en'), 'Jan 5, 2025');
});

test('a drawing that changes nothing writes nothing to the page, with a box and the window for whom open as well', async () => {
  const v = await reqOffice({ demo: true });
  const { $, app, click, ctl, card } = v;
  app.bench.open('reqs');
  const all = (el) => [el, ...el.children.flatMap(all)];
  const wrote = () => {
    const seen = [];
    const els = all($('reqBody')).slice(1).concat($('reqDialog').querySelectorAll('.wb-pop').flatMap(all));
    for (const el of els) {
      const { set } = Map.prototype;
      el.attrs.set = function (k, x) { seen.push(`${k} ${el.id || el.className}`); return set.call(this, k, x); };
    }
    app.bench.reqs.draw('sync');
    for (const el of els) delete el.attrs.set;
    return seen;
  };
  assert.deepEqual(wrote(), []);
  click(ctl(card('demologs'), 'again'));
  click(ctl(card('demologs'), 'who'));
  assert.ok($('reqDialog').querySelector('.req-pop'));
  assert.deepEqual(wrote(), []);
  app.bench.close();
});
