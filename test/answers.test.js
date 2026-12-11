// Answering a buddy from the office (owner, 2026-12-10: 「在办公室里直接答复伙伴……点他以后，侧栏里直接
// 列出他的问题和选项，点一下就能答复。等你确认的工具可以直接拒绝；点允许会弹出 Cindy 自己的确认框」).
// What a request's details may hold, which answers may go out (in exactly the shape Cindy 0.1.168
// takes: pluginCompanionSlot.ts parsePluginCompanionAnswer, pluginCompanionHost.ts
// companionInteractionDecision), which requests a person's card lists, the logic page's answer()
// over the channel and office_view, the title-bar bridge, the demo, and the manifest.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { requestDetail, requestList, answerTarget, checkAnswer, requestsFor, requestOfTask, oneClick, answerErrorKey, MAX_QUESTIONS } from '../src/answers.js';
import { LogicPage } from '../src/logic.js';
import { VIEW_TOOL, viewToolArgs, runViewTool } from '../src/viewtool.js';
import { AppBridge, ANSWER_TIMEOUT_MS } from '../src/apphost.js';
import { buildModel } from '../src/model.js';
import { demoSnapshot } from '../src/demo.js';
import { makeT, hasString } from '../src/i18n.js';

const NOW = Date.parse('2026-12-10T12:00:00Z');
const root = path.resolve(import.meta.dirname, '..');
const flush = () => new Promise((r) => setImmediate(r));

const QUESTION = {
  ref: 'r1',
  kind: 'question',
  questions: [{ question: '首页用哪一套配色？', header: '配色', multiSelect: false, options: [{ label: '暖橙', description: '活泼' }, { label: '深蓝', description: null }] }],
};
const FOLDERS = {
  ref: 'r2',
  kind: 'question',
  questions: [
    { question: '整理哪些文件夹？', header: null, multiSelect: true, options: [{ label: '相机', description: null }, { label: '截图', description: null }, { label: '微信', description: null }] },
    { question: '重名怎么办？', header: null, multiSelect: false, options: [{ label: '加编号', description: null }, { label: '跳过', description: null }] },
  ],
};
const COMMAND = { ref: 'r3', kind: 'permission', action: 'command', tool: 'Bash', subject: null, preview: 'npm test', allowHere: true };
const WRITE = { ref: 'r4', kind: 'permission', action: 'file-write', tool: 'Write', subject: 'src/a.js', preview: 'src/a.js', allowHere: false };

// ── Details and answers ──────────────────────────────────────────────────────────────────────

test('request details: questions keep their labels exactly; tool approvals say what and whether Allow may be asked here', () => {
  const q = requestDetail(QUESTION);
  assert.deepEqual(q, { kind: 'question', answerHere: true, questions: [{ question: '首页用哪一套配色？', header: '配色', multiSelect: false, options: [{ label: '暖橙', description: '活泼' }, { label: '深蓝', description: '' }] }] });
  // A label goes back to Cindy as it came: never shortened (one too long to send back is left out), no repeats.
  const long = 'x'.repeat(400);
  const odd = requestDetail({ kind: 'question', questions: [{ question: 'Q', options: [{ label: long }, { label: 'y'.repeat(401) }, { label: long }, { label: '  ' }, { label: 7 }, null] }] });
  assert.deepEqual(odd.questions[0].options.map((o) => o.label), [long]);
  // Nothing to click (only typing), or more questions than fit: answered in Cindy.
  assert.equal(requestDetail({ kind: 'question', questions: [{ question: 'Name?', options: [] }] }).answerHere, false);
  const many = requestDetail({ kind: 'question', questions: Array.from({ length: MAX_QUESTIONS + 1 }, () => QUESTION.questions[0]) });
  assert.deepEqual([many.answerHere, many.questions.length], [false, 0]);
  assert.equal(requestDetail({ kind: 'question', questions: [] }), null);
  assert.deepEqual(requestDetail(COMMAND), { kind: 'permission', action: 'command', tool: 'Bash', subject: '', preview: 'npm test', allowHere: true });
  assert.equal(requestDetail({ ...COMMAND, allowHere: 'yes' }).allowHere, false, 'only a real true');
  assert.equal(requestDetail({ ...COMMAND, action: 'mcp' }).action, 'tool');
  assert.equal(requestDetail({ ...COMMAND, preview: 'p'.repeat(5000) }).preview.length, 600);
  // A plan is read in Cindy: its text is not kept.
  assert.deepEqual(requestDetail({ ref: 'p', kind: 'plan', plan: 'secret plan', truncated: false, allowHere: true }), { kind: 'plan', allowHere: true });
  assert.deepEqual(requestDetail({ ref: 'o', kind: 'other', title: 'Install' }), { kind: 'other' });
  for (const bad of [null, [], 'x', { kind: 'weird' }]) assert.equal(requestDetail(bad), null);
  // What the logic page sends reads the same again in the page.
  for (const d of [QUESTION, FOLDERS, COMMAND, WRITE]) assert.deepEqual(requestDetail(requestDetail(d)), requestDetail(d));
});

test('a buddy\'s requests in the model: each with a ref, at most 8, details only when they fit the kind', () => {
  const list = requestList([
    { ref: 'a', kind: 'question', title: 'Q?', detail: QUESTION },
    { ref: 'a', kind: 'question', title: 'again' },
    { ref: '', kind: 'question' },
    { kind: 'permission', title: 'no ref' },
    { ref: 'b', kind: 'permission', title: 'Bash', detail: QUESTION },
    { ref: 'c', kind: 'nonsense', title: 'x'.repeat(300) },
    { ref: 'r'.repeat(201), kind: 'question' },
  ]);
  assert.deepEqual(list.map((r) => [r.ref, r.kind, r.detail ? r.detail.kind : null]), [['a', 'question', 'question'], ['b', 'permission', null], ['c', 'other', null]]);
  assert.equal(list[2].title.length, 120);
  assert.equal(requestList(Array.from({ length: 12 }, (_, i) => ({ ref: `r${i}`, kind: 'other' }))).length, 8);
  assert.deepEqual(requestList(null), []);
});

test('answers go out only in the shape Cindy takes, and only what the request offers', () => {
  const q = requestDetail(QUESTION);
  assert.deepEqual(checkAnswer(q, { kind: 'question', answers: [{ choices: ['深蓝'] }] }), { answer: { kind: 'question', answers: [{ choices: ['深蓝'] }] } });
  const bad = { error: 'INVALID_PARAMS' };
  assert.deepEqual(checkAnswer(q, { kind: 'question', answers: [{ choices: ['暖橙', '深蓝'] }] }), bad, 'one choice when not multiple choice');
  assert.deepEqual(checkAnswer(q, { kind: 'question', answers: [{ choices: ['紫色'] }] }), bad, 'only its own options');
  assert.deepEqual(checkAnswer(q, { kind: 'question', answers: [{ choices: [] }] }), bad, 'at least one');
  assert.deepEqual(checkAnswer(q, { kind: 'question', answers: [] }), bad, 'one answer per question');
  assert.deepEqual(checkAnswer(q, { kind: 'question', answers: [{ choices: ['深蓝'], text: 'typed' }] }), bad, 'no typed answers from here');
  assert.deepEqual(checkAnswer(q, { kind: 'question', answers: [{ choices: ['深蓝'] }], extra: 1 }), bad);
  assert.deepEqual(checkAnswer(q, { kind: 'permission', decision: 'deny' }), bad, 'the kind must match');
  // Several questions, multiple choice: every question answered, choices in the options' order.
  const f = requestDetail(FOLDERS);
  assert.deepEqual(checkAnswer(f, { kind: 'question', answers: [{ choices: ['微信', '相机'] }, { choices: ['跳过'] }] }).answer, { kind: 'question', answers: [{ choices: ['相机', '微信'] }, { choices: ['跳过'] }] });
  assert.deepEqual(checkAnswer(f, { kind: 'question', answers: [{ choices: ['相机'] }] }), bad);
  // Tool approvals: deny always; allow only where Cindy's own box shows the whole request.
  const c = requestDetail(COMMAND);
  assert.deepEqual(checkAnswer(c, { kind: 'permission', decision: 'deny' }), { answer: { kind: 'permission', decision: 'deny' } });
  assert.deepEqual(checkAnswer(c, { kind: 'permission', decision: 'allow' }), { answer: { kind: 'permission', decision: 'allow' } });
  assert.deepEqual(checkAnswer(c, { kind: 'permission', decision: 'always' }), bad);
  assert.deepEqual(checkAnswer(c, { kind: 'permission', decision: 'allow', scope: 'session' }), bad, 'no "always allow"');
  const w = requestDetail(WRITE);
  assert.deepEqual(checkAnswer(w, { kind: 'permission', decision: 'allow' }), { error: 'ALLOW_IN_CINDY' });
  assert.deepEqual(checkAnswer(w, { kind: 'permission', decision: 'deny' }).answer, { kind: 'permission', decision: 'deny' });
  // Plans, Cindy's own confirmations and questions that need typing: in Cindy.
  for (const d of [{ kind: 'plan', allowHere: true }, { kind: 'other' }, { kind: 'question', questions: [{ question: 'Name?', options: [] }] }]) {
    assert.deepEqual(checkAnswer(requestDetail(d), { kind: d.kind, decision: 'deny' }), { error: 'ANSWER_IN_CINDY' });
  }
  assert.deepEqual(checkAnswer(null, { kind: 'permission', decision: 'deny' }), bad);
});

test('what a page asks to send is checked for shape first', () => {
  const answer = { kind: 'permission', decision: 'deny' };
  assert.deepEqual(answerTarget({ companionId: 'bot1', interactionRef: 'r1', answer }), { companionId: 'bot1', interactionRef: 'r1', answer });
  for (const bad of [null, 'x', { companionId: '', interactionRef: 'r1', answer }, { companionId: 'b', interactionRef: 'r'.repeat(201), answer }, { companionId: 'b', interactionRef: 'r1' }, { companionId: 'b', interactionRef: 'r1', answer: [] }]) {
    assert.equal(answerTarget(bad), null);
  }
});

// ── Which requests a card lists ──────────────────────────────────────────────────────────────

/** A model with a buddy waiting on its own question and on the two requests of a task it sent out. */
function officeWith({ taskInteractions = [{ ref: null, kind: 'question', title: '整理哪些文件夹？' }, { ref: null, kind: 'permission', title: 'Bash' }] } = {}) {
  return buildModel({
    v: 1,
    observedAt: NOW,
    companions: {
      state: 'ok',
      answer: true,
      items: [{
        id: 'bot1', name: '小满', status: 'awaiting', activity: { phase: 'needs-interaction' },
        interactions: [
          { ref: 'own', kind: 'question', title: '首页用哪一套配色？', detail: QUESTION },
          { ref: 'q2', kind: 'question', title: '整理哪些文件夹？', detail: FOLDERS },
          { ref: 'cmd', kind: 'permission', title: 'Bash', detail: COMMAND },
        ],
      }],
    },
    projects: { state: 'ok', items: [{ path: '/p/app', name: 'app', tasks: [{ id: 'mine', title: '我自己的任务', status: 'awaiting', lastActivityAt: NOW, detail: { question: '要继续吗？', waitingKind: 'question' } }] }] },
    sessions: { state: 'ok', items: [{ id: 's1', title: '照片归档', phase: 'waiting-permission', kind: 'dialogue', companionId: 'bot1', lastActivityAt: NOW, interactions: taskInteractions }] },
  }, { now: NOW });
}

test("a buddy's card lists all their requests, saying which come from a task they sent out", () => {
  const m = officeWith();
  assert.equal(m.canAnswer, true);
  const r = requestsFor(m.entities.get('companion:bot1'), m.entities);
  assert.equal(r.loose, false);
  assert.deepEqual(r.items.map((x) => [x.ref, x.companionId, x.from ? x.from.title : null]), [['own', 'bot1', null], ['q2', 'bot1', '照片归档'], ['cmd', 'bot1', '照片归档']]);
  // Without the logic page saying this Cindy takes answers, the model says so.
  const old = buildModel({ v: 1, observedAt: NOW, companions: { state: 'ok', items: [] } }, { now: NOW });
  assert.equal(old.canAnswer, false);
});

test("a task a buddy sent out lists its own requests: matched by title, else the buddy's that no other task has", () => {
  const m = officeWith();
  const task = m.entities.get('session:s1');
  assert.equal(task.delegatedById, 'bot1');
  const r = requestsFor(task, m.entities);
  assert.deepEqual([r.loose, r.items.map((x) => x.ref), r.items.map((x) => x.from)], [false, ['q2', 'cmd'], [null, null]]);
  assert.ok(requestOfTask(r.items[0], task), 'by the question');
  // The digest names no request yet (a tool approval has no title there): the buddy's requests,
  // said to be theirs (loose).
  const m2 = officeWith({ taskInteractions: [{ ref: null, kind: 'permission', title: null }] });
  const r2 = requestsFor(m2.entities.get('session:s1'), m2.entities);
  assert.deepEqual([r2.loose, r2.items.map((x) => x.ref)], [true, ['own', 'q2', 'cmd']]);
  // A digest shortens a long question: still the same request.
  const long = '这一次要把哪些文件夹里的照片都按拍摄日期整理一遍？';
  assert.ok(requestOfTask({ title: long }, { interactions: [{ title: long.slice(0, 18) + '…' }] }));
  assert.ok(!requestOfTask({ title: '短' }, { interactions: [{ title: '短一些' }] }), 'short titles must match whole');
  // The owner's own task, and anyone not waiting: nothing to answer here.
  assert.deepEqual(requestsFor(m.entities.get('task:mine'), m.entities).items, []);
  assert.deepEqual(requestsFor(null, m.entities).items, []);
});

test('the card answers a single question with one click; several, or multiple choice, are picked then sent', () => {
  assert.equal(oneClick(requestDetail(QUESTION)), true);
  assert.equal(oneClick(requestDetail(FOLDERS)), false);
  assert.equal(oneClick(requestDetail({ kind: 'question', questions: [{ ...QUESTION.questions[0], multiSelect: true }] })), false);
  assert.equal(oneClick(requestDetail(COMMAND)), false);
});

test('every way an answer can fail reads plainly, in both languages', () => {
  const codes = ['PERMISSION_DENIED', 'TARGET_UNAVAILABLE', 'ALLOW_IN_CINDY', 'ANSWER_IN_CINDY', 'TASK_BUSY', 'INVALID_PARAMS', 'INVALID_ARGS', 'UNSUPPORTED_CAPABILITY', 'METHOD_NOT_FOUND', 'TIMEOUT', 'HOST_NOT_READY', 'TOOL_FAILED', undefined];
  for (const lang of ['zh-CN', 'en']) {
    const t = makeT(lang);
    for (const code of codes) {
      const key = answerErrorKey(code);
      assert.ok(hasString(lang, key), `${lang} ${key}`);
      assert.doesNotMatch(t(key, { code: code || '?' }), /\{\w+\}/);
    }
  }
  assert.equal(answerErrorKey('HOST_NOT_READY'), 'ask_err_other');
  assert.match(makeT('en')('ask_err_other', { code: 'HOST_NOT_READY' }), /HOST_NOT_READY/);
  // The two permissions are named as Cindy names them.
  assert.match(makeT('zh-CN')('ask_err_PERMISSION_DENIED'), /可创建和管理本插件的 Cindy 任务.*可向项目、已有任务和伙伴投递消息/);
});

// ── The logic page ───────────────────────────────────────────────────────────────────────────

/**
 * A host whose buddy 小满 waits on a question (r1), a command (r3), a file write (r4) and a plan (p):
 * interaction() details them, answer() takes an answer and the request is gone. Every call is kept.
 */
function answerHost({ answerResult = { answered: true }, answerError = null, noAnswer = false } = {}) {
  const calls = [];
  const gone = new Set();
  const details = { r1: QUESTION, r3: COMMAND, r4: WRITE };
  const listed = () => [
    { ref: 'r1', kind: 'question', title: '首页用哪一套配色？' },
    { ref: 'r3', kind: 'permission', title: 'Bash' },
    { ref: 'r4', kind: 'permission', title: 'Write' },
    { ref: 'p', kind: 'plan', title: null },
  ].filter((r) => !gone.has(r.ref));
  const companions = {
    list: async () => {
      calls.push(['list']);
      return { companions: [{ id: 'bot1', name: '小满', status: 'awaiting', home: { isSelf: true, online: true }, activity: { phase: 'needs-interaction' }, interactions: listed() }], observedAt: NOW };
    },
    interaction: async ({ companionId, interactionRef }) => {
      calls.push(['interaction', companionId, interactionRef]);
      if (!details[interactionRef] || gone.has(interactionRef)) throw Object.assign(new Error('TARGET_UNAVAILABLE'), { code: 'TARGET_UNAVAILABLE' });
      return { interaction: details[interactionRef] };
    },
  };
  if (!noAnswer) {
    companions.answer = async (a) => {
      calls.push(['answer', a]);
      if (answerError) throw Object.assign(new Error(answerError), { code: answerError });
      if (answerResult.answered) gone.add(a.interactionRef);
      return answerResult;
    };
  }
  // The plugin never manages tasks or sends to targets itself: touching them fails the test.
  const forbidden = new Proxy({}, { get: (_, k) => { throw new Error(`cindy.${String(k)} touched`); } });
  return { host: { companions, tasks: forbidden, targets: forbidden }, calls, gone };
}

function logic(host) {
  const posts = [];
  const p = new LogicPage(host, { postMessage: (m) => posts.push(m) }, { now: () => NOW, setTimeout: () => 0, clearTimeout: () => {} });
  return { p, posts };
}

test('the logic page reads what each waiting question and tool approval asks, once, and puts it in the snapshot', async () => {
  const { host, calls } = answerHost();
  const { p } = logic(host);
  await p.refreshCompanions();
  // Questions and tool approvals only: plans and Cindy's own confirmations are dealt with in Cindy.
  assert.deepEqual(calls.filter((c) => c[0] === 'interaction').map((c) => c[2]), ['r1', 'r3', 'r4']);
  const s = p.snapshot();
  assert.equal(s.companions.answer, true);
  const byRef = Object.fromEntries(s.companions.items[0].interactions.map((i) => [i.ref, i.detail || null]));
  assert.deepEqual(byRef.r1, requestDetail(QUESTION));
  assert.deepEqual(byRef.r3, requestDetail(COMMAND));
  assert.equal(byRef.p, null);
  // Read once: the next round asks for nothing new.
  await p.refreshCompanions();
  assert.equal(calls.filter((c) => c[0] === 'interaction').length, 3);
  // The model takes them as the side panel shows them.
  const m = buildModel(s, { now: NOW });
  assert.deepEqual(m.entities.get('companion:bot1').requests.map((r) => [r.ref, Boolean(r.detail)]), [['r1', true], ['r3', true], ['r4', true], ['p', false]]);
});

test('without answer() (an older Cindy) the details are not read and the snapshot says answers are off', async () => {
  const { host, calls } = answerHost({ noAnswer: true });
  const { p } = logic(host);
  await p.refreshCompanions();
  assert.equal(calls.filter((c) => c[0] === 'interaction').length, 0);
  assert.equal(p.snapshot().companions.answer, false);
  assert.deepEqual(await p.answer({ companionId: 'bot1', interactionRef: 'r1', answer: { kind: 'question', answers: [{ choices: ['深蓝'] }] } }), { ok: false, error: 'UNSUPPORTED_CAPABILITY' });
});

test('answer(): checked against what Cindy lists now, then handed over as Cindy takes it; the buddies are read again after', async () => {
  const { host, calls, gone } = answerHost();
  const { p } = logic(host);
  await p.refreshCompanions();
  const sent = () => calls.filter((c) => c[0] === 'answer').map((c) => c[1]);
  // Not a request of theirs, not a buddy, a malformed target: nothing is sent.
  assert.deepEqual(await p.answer({ companionId: 'bot1', interactionRef: 'nope', answer: { kind: 'permission', decision: 'deny' } }), { ok: false, error: 'TARGET_UNAVAILABLE' });
  assert.deepEqual(await p.answer({ companionId: 'bot9', interactionRef: 'r3', answer: { kind: 'permission', decision: 'deny' } }), { ok: false, error: 'TARGET_UNAVAILABLE' });
  assert.deepEqual(await p.answer({ companionId: 'bot1', interactionRef: 'r3' }), { ok: false, error: 'INVALID_PARAMS' });
  // An answer the request does not offer, Allow where Cindy's box cannot show it all, a plan.
  assert.deepEqual(await p.answer({ companionId: 'bot1', interactionRef: 'r1', answer: { kind: 'question', answers: [{ choices: ['紫色'] }] } }), { ok: false, error: 'INVALID_PARAMS' });
  assert.deepEqual(await p.answer({ companionId: 'bot1', interactionRef: 'r4', answer: { kind: 'permission', decision: 'allow' } }), { ok: false, error: 'ALLOW_IN_CINDY' });
  assert.deepEqual(await p.answer({ companionId: 'bot1', interactionRef: 'p', answer: { kind: 'plan', decision: 'allow' } }), { ok: false, error: 'TARGET_UNAVAILABLE' });
  assert.deepEqual(sent(), [], 'nothing reached Cindy');
  // A real answer: in exactly Cindy's shape, and the request leaves the next snapshot.
  const before = calls.filter((c) => c[0] === 'list').length;
  assert.deepEqual(await p.answer({ companionId: 'bot1', interactionRef: 'r1', answer: { kind: 'question', answers: [{ choices: ['深蓝'] }] } }), { ok: true, answered: true });
  assert.deepEqual(await p.answer({ companionId: 'bot1', interactionRef: 'r4', answer: { kind: 'permission', decision: 'deny' } }), { ok: true, answered: true });
  assert.deepEqual(sent(), [
    { companionId: 'bot1', interactionRef: 'r1', answer: { kind: 'question', answers: [{ choices: ['深蓝'] }] } },
    { companionId: 'bot1', interactionRef: 'r4', answer: { kind: 'permission', decision: 'deny' } },
  ]);
  await flush();
  assert.ok(calls.filter((c) => c[0] === 'list').length > before, 'read again after');
  assert.deepEqual([...gone], ['r1', 'r4']);
  assert.deepEqual(p.snapshot().companions.items[0].interactions.map((i) => i.ref), ['r3', 'p']);
});

test("answer(): an Allow waits for Cindy's own box; cancelled there it is answered: false; Cindy's refusals come back as codes", async () => {
  // Cancelled in Cindy's box.
  const a = answerHost({ answerResult: { answered: false } });
  const pa = logic(a.host).p;
  await pa.refreshCompanions();
  assert.deepEqual(await pa.answer({ companionId: 'bot1', interactionRef: 'r3', answer: { kind: 'permission', decision: 'allow' } }), { ok: true, answered: false });
  assert.deepEqual(a.calls.filter((c) => c[0] === 'answer').map((c) => c[1].answer), [{ kind: 'permission', decision: 'allow' }]);
  // Cindy refuses: the code as it said it.
  for (const code of ['PERMISSION_DENIED', 'TASK_BUSY', 'TARGET_UNAVAILABLE', 'ALLOW_IN_CINDY']) {
    const h = answerHost({ answerError: code });
    const p = logic(h.host).p;
    await p.refreshCompanions();
    assert.deepEqual(await p.answer({ companionId: 'bot1', interactionRef: 'r3', answer: { kind: 'permission', decision: 'deny' } }), { ok: false, error: code });
  }
  // One answer at a time for a request: a second click while Cindy's box is open is refused here.
  let release;
  const h = answerHost();
  h.host.companions.answer = (x) => new Promise((resolve) => { h.calls.push(['answer', x]); release = () => resolve({ answered: true }); });
  const p = logic(h.host).p;
  await p.refreshCompanions();
  const first = p.answer({ companionId: 'bot1', interactionRef: 'r3', answer: { kind: 'permission', decision: 'allow' } });
  await flush();
  assert.deepEqual(await p.answer({ companionId: 'bot1', interactionRef: 'r3', answer: { kind: 'permission', decision: 'deny' } }), { ok: false, error: 'TASK_BUSY' });
  release();
  assert.deepEqual(await first, { ok: true, answered: true });
  assert.equal(h.calls.filter((c) => c[0] === 'answer').length, 1);
});

test('answer(): details not read yet are read first; a request that is gone by then is not answered', async () => {
  const { host, calls, gone } = answerHost();
  const { p } = logic(host);
  // Listed without details (as if the round's reads ran out).
  p.companions = { state: 'ok', items: [{ id: 'bot1', status: 'awaiting', interactions: [{ ref: 'r3', kind: 'permission', title: 'Bash' }, { ref: 'r1', kind: 'question', title: 'Q' }] }] };
  assert.deepEqual(await p.answer({ companionId: 'bot1', interactionRef: 'r3', answer: { kind: 'permission', decision: 'deny' } }), { ok: true, answered: true });
  assert.deepEqual(calls.filter((c) => c[0] === 'interaction').map((c) => c[2]), ['r3']);
  gone.add('r1');
  assert.deepEqual(await p.answer({ companionId: 'bot1', interactionRef: 'r1', answer: { kind: 'question', answers: [{ choices: ['深蓝'] }] } }), { ok: false, error: 'TARGET_UNAVAILABLE' });
  assert.equal(calls.filter((c) => c[0] === 'answer').length, 1);
});

test('a page on the channel asks with type "answer" and gets the result for its reqId; malformed asks are ignored', async () => {
  const { host } = answerHost();
  const { p, posts } = logic(host);
  await p.refreshCompanions();
  p.onMessage({ type: 'answer', reqId: 'v1:a', viewId: 'v1', target: { companionId: 'bot1', interactionRef: 'r3', answer: { kind: 'permission', decision: 'deny' } } });
  await flush();
  await flush();
  assert.deepEqual(posts.find((m) => m.reqId === 'v1:a'), { type: 'result', reqId: 'v1:a', ok: true, answered: true });
  const n = posts.length;
  p.onMessage({ type: 'answer', target: { companionId: 'bot1', interactionRef: 'r1', answer: {} } }); // no reqId
  p.onMessage({ type: 'answer', reqId: 'r'.repeat(81), target: {} });
  await flush();
  assert.equal(posts.filter((m) => m.type === 'result').length, posts.slice(0, n).filter((m) => m.type === 'result').length);
});

test('office_view answer: the title-bar view answers through the same answer(), by its view id', async () => {
  assert.deepEqual(viewToolArgs({ op: 'answer', viewId: 'side', target: { companionId: 'b' } }), { op: 'answer', viewId: 'side', target: { companionId: 'b' } });
  assert.match(viewToolArgs({ op: 'answer', target: {} }).error, /viewId/);
  const seen = [];
  const r = await runViewTool({ op: 'answer', viewId: 'side', target: { companionId: 'b', interactionRef: 'r', answer: { kind: 'permission', decision: 'deny' } } }, { answer: async (t) => { seen.push(t); return { ok: true, answered: true }; } });
  assert.deepEqual(r.result.structuredContent, { ok: true, answered: true });
  assert.deepEqual(seen, [{ companionId: 'b', interactionRef: 'r', answer: { kind: 'permission', decision: 'deny' } }]);
  // End to end over the logic page's own tool call.
  const { host, calls } = answerHost();
  const sent = [];
  host.send = async (m) => { sent.push(m); return { ok: true }; };
  const { p } = logic(host);
  await p.refreshCompanions();
  await p.onToolCall({ type: 'tool-call', tool: VIEW_TOOL, callId: 'c1', args: { op: 'answer', viewId: 'side', target: { companionId: 'bot1', interactionRef: 'r1', answer: { kind: 'question', answers: [{ choices: ['暖橙'] }] } } } });
  assert.deepEqual(sent[0].result.structuredContent, { ok: true, answered: true });
  assert.deepEqual(calls.find((c) => c[0] === 'answer')[1].answer, { kind: 'question', answers: [{ choices: ['暖橙'] }] });
});

test("the title-bar bridge sends an answer as office_view's answer op, waits as long as Cindy's box may, and fetches the snapshot after", async () => {
  const calls = [];
  const app = {
    async callServerTool(params, options) {
      calls.push({ args: params.arguments, options });
      if (params.arguments.op === 'answer') return { structuredContent: { ok: true, answered: true } };
      return { structuredContent: { rev: 1, looksRev: 0 } };
    },
  };
  const b = new AppBridge(app, () => {}, () => {}, { viewId: 'view-1', isVisible: () => true, setTimeout: () => 0, clearTimeout: () => {} });
  const target = { companionId: 'bot1', interactionRef: 'r3', answer: { kind: 'permission', decision: 'allow' } };
  assert.deepEqual(await b.request('answer', { target }, ANSWER_TIMEOUT_MS), { ok: true, answered: true });
  assert.deepEqual(calls[0].args, { op: 'answer', viewId: 'view-1', target });
  assert.equal(calls[0].options.timeout, ANSWER_TIMEOUT_MS);
  assert.ok(ANSWER_TIMEOUT_MS >= 5 * 60000, 'minutes, not seconds');
  await flush();
  assert.equal(calls[1].args.op, 'hello', 'the snapshot without the answered request comes at once');
  const failing = new AppBridge({ callServerTool: async () => ({ isError: true, content: [{ type: 'text', text: 'TOOL_FAILED: gone' }] }) }, () => {}, () => {}, { viewId: 'v', setTimeout: () => 0, clearTimeout: () => {} });
  assert.deepEqual(await failing.request('answer', { target }), { ok: false, error: 'TOOL_FAILED' });
});

// ── Demo, manifest, and what the plugin never does ──────────────────────────────────────────

test("the demo has a buddy's question and a task a buddy sent out with a question and a command, all answerable, in both languages", () => {
  for (const lang of ['zh', 'en']) {
    // t=0: 小满's task waits; t=45 s: 阿杏 asks her own question.
    const m0 = buildModel(demoSnapshot(0, NOW, lang), { now: NOW });
    assert.equal(m0.canAnswer, true);
    const task = m0.entities.get('session:demo-s4');
    const r = requestsFor(task, m0.entities);
    assert.deepEqual([r.loose, r.items.map((x) => [x.kind, x.detail && x.detail.kind])], [false, [['question', 'question'], ['permission', 'permission']]]);
    assert.equal(r.items[0].detail.questions[0].multiSelect, true);
    assert.equal(r.items[1].detail.allowHere, true);
    const buddy = requestsFor(m0.entities.get('companion:demo-buddy-xiaoman'), m0.entities);
    assert.ok(buddy.items.every((x) => x.from && x.from.id === 'session:demo-s4'), 'the buddy says they come from that task');
    const m45 = buildModel(demoSnapshot(45000, NOW, lang), { now: NOW });
    const apricot = requestsFor(m45.entities.get('companion:demo-buddy-apricot'), m45.entities);
    assert.equal(apricot.items.length, 1);
    assert.ok(oneClick(apricot.items[0].detail));
    assert.equal(apricot.items[0].detail.questions[0].options.length, 3);
  }
});

test('manifest: answering adds exactly agent.tasks and agent.targets (as Cindy requires for answer), nothing broader', () => {
  const g = JSON.parse(fs.readFileSync(path.join(root, 'plugin', 'ghost.json'), 'utf8'));
  assert.deepEqual(g.agent, { companions: true, observe: true, tasks: true, targets: true, hostTools: ['history'] });
  for (const k of ['background', 'errand', 'schedule', 'hiddenTasks', 'delegation', 'modelPreferences']) assert.equal(g.agent[k], undefined, k);
  assert.ok(g.tools.find((t) => t.name === 'office_view').parameters.properties.op.enum.includes('answer'));
});

test('the plugin never creates or messages tasks itself: no code calls cindy.tasks or cindy.targets', () => {
  const dir = path.join(root, 'src');
  const answerCall = /companions\s*\.\s*answer\s*\(\s*\{/;
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.js'))) {
    const code = fs.readFileSync(path.join(dir, f), 'utf8');
    assert.doesNotMatch(code, /\b(?:host|cindy)\s*\.\s*(?:tasks|targets)\b/, f);
    if (f !== 'logic.js') assert.doesNotMatch(code, answerCall, `${f}: only the logic page answers`);
  }
  assert.match(fs.readFileSync(path.join(dir, 'logic.js'), 'utf8'), answerCall);
});
