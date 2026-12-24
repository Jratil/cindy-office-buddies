import { test } from 'node:test';
import assert from 'node:assert/strict';
import { describeEntity } from '../../src/office/oneliner.js';

const NOW = 1_800_000_000_000;

test('running uses workingPhase, summary and duration', () => {
  const s = describeEntity({ kind: 'companion', status: 'running', phase: 'testing', summary: '在跑登录模块的测试', startedAt: NOW - 12 * 60000 }, { now: NOW });
  assert.equal(s, '我在跑测试，在跑登录模块的测试，已经 12 分钟。');
  const en = describeEntity({ kind: 'companion', status: 'running', phase: 'reading-web' }, { now: NOW, lang: 'en' });
  assert.equal(en, "I'm reading the web.");
});

test('running task without phase names the task', () => {
  assert.equal(describeEntity({ kind: 'task', status: 'running', title: '重构登录页' }, { now: NOW }), '我在处理「重构登录页」。');
});

test('awaiting names the first request and counts the rest', () => {
  const s = describeEntity({ status: 'awaiting', interactions: [{ kind: 'permission', title: 'Bash' }, { kind: 'question', title: 'x' }] }, { now: NOW });
  assert.equal(s, '要你批准一下：运行命令（还有 1 件）。');
  assert.equal(describeEntity({ status: 'awaiting', interactions: [] }, { now: NOW }), '在等你回来处理。');
});

test('done quotes the reply first line; offline names the device; idle names the activity', () => {
  assert.equal(describeEntity({ status: 'done', reply: { firstLine: '登录页的按钮颜色已经调整' } }, { now: NOW }), '做完了：登录页的按钮颜色已经调整');
  assert.equal(describeEntity({ status: 'done', reply: { firstLine: '登录页改好了' } }, { now: NOW }), '登录页改好了', 'already says done: no prefix');
  assert.equal(describeEntity({ status: 'offline', device: { name: 'Studio' } }, { now: NOW }), '我在「Studio」上，那台电脑现在离线。');
  assert.equal(describeEntity({ status: 'idle' }, { now: NOW, activityLabel: '泡茶' }), '手上没活，泡茶中。');
  assert.equal(describeEntity({ status: 'error' }, { now: NOW }), '我卡住了，出了错，需要你看一眼。');
});

test('error reasons, usage limit and waiting time', () => {
  assert.equal(describeEntity({ status: 'error', errorText: 'npm test 失败：3 个用例' }, { now: NOW }), '我卡住了：npm test 失败：3 个用例。');
  assert.equal(describeEntity({ status: 'error', usageLimit: true }, { now: NOW }), '撞到用量上限了，需要你处理。');
  assert.equal(describeEntity({ status: 'awaiting', interactions: [{ kind: 'question', title: '用哪套？' }], lastActivityAt: NOW - 7 * 60000 }, { now: NOW }), '有个问题等你回答：用哪套？已等 7 分钟。');
  assert.equal(describeEntity({ status: 'awaiting', interactions: [{ kind: 'permission', title: 'mcp__x__send_email' }] }, { now: NOW, lang: 'en' }), 'I need your approval: send an email.');
});

test('no doubled punctuation when a request or reason already ends a sentence', () => {
  const zh = describeEntity({ kind: 'task', status: 'awaiting', interactions: [{ kind: 'question', title: '用哪个配色？' }] }, { now: NOW });
  assert.equal(zh, '有个问题等你回答：用哪个配色？');
  const err = describeEntity({ kind: 'task', status: 'error', errorText: '构建失败。' }, { now: NOW });
  assert.equal(err, '我卡住了：构建失败。');
  const run = describeEntity({ kind: 'companion', status: 'running', phase: 'thinking', summary: '在比较三款笔记应用。' }, { now: NOW });
  assert.equal(run, '我在想办法，在比较三款笔记应用。');
});

test("a buddy's state from an IM chat says which chat", () => {
  const ask = describeEntity({ kind: 'companion', status: 'awaiting', via: '产品群', interactions: [{ kind: 'question', title: '周五能上线吗？' }] }, { now: NOW });
  assert.equal(ask, '有个问题等你回答：周五能上线吗？（在「产品群」里）。');
  const busy = describeEntity({ kind: 'companion', status: 'running', via: '羽毛球群' }, { now: NOW });
  assert.equal(busy, '我在「羽毛球群」里忙。');
  const waitSummary = describeEntity({ kind: 'companion', status: 'awaiting', summary: '等你确认预算', interactions: [] }, { now: NOW });
  assert.equal(waitSummary, '在等你：等你确认预算。');
});

test('a reply that already says it is done is not prefixed with another "done"', () => {
  const s = describeEntity({ kind: 'companion', status: 'done', reply: { firstLine: '已完成：博客草稿写好了' } }, { now: NOW });
  assert.equal(s, '博客草稿写好了');
  const real = describeEntity({ kind: 'companion', status: 'done', reply: { firstLine: '「像素小人走路动画」做完了：测试 96 项全过，打包没报错' } }, { now: NOW });
  assert.equal(real, '「像素小人走路动画」做完了：测试 96 项全过，打包没报错');
  assert.ok(!/做完了.*做完了/.test(real));
  const en = describeEntity({ kind: 'task', status: 'done', reply: { firstLine: 'Done — tests pass' } }, { now: NOW, lang: 'en' });
  assert.equal(en, 'Done: tests pass');
});
