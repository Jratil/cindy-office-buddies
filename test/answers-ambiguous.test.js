// Two tasks a buddy sent out waiting on the same words (a click on one task's card could then
// answer the other task's request). Cindy says whose a request is, never which of the buddy's
// sessions it is in, so the office matches requests to tasks by their words (answers.js requestsFor).
// A request that matches more than one of the buddy's waiting tasks is listed on those tasks' cards
// only as a way into Cindy, with a line naming the other task; the buddy's own card says it may come
// from either, still answers it, and the owner then walks over to the buddy. The same when the buddy
// asks the same words themselves (in their own conversation or another chat) as a task waits on: more
// of their requests match the task than it waits on, and the line names the buddy.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { requestsFor, oneClick } from '../src/answers.js';
import { buildModel } from '../src/model.js';
import { makeT } from '../src/i18n.js';
import { App } from '../src/app.js';

const NOW = Date.parse('2026-12-12T12:00:00Z');
const DEPLOY = '要继续部署吗？';
const flush = () => new Promise((r) => setImmediate(r));

const question = (ref, text, labels) => ({ ref, kind: 'question', title: text, detail: { kind: 'question', questions: [{ question: text, header: null, multiSelect: false, options: labels.map((label) => ({ label })) }] } });
const approval = (ref, tool, preview) => ({ ref, kind: 'permission', title: tool, detail: { kind: 'permission', action: tool === 'Bash' ? 'command' : 'file-write', tool, subject: null, preview, allowHere: true } });
const task = (id, title, interactions) => ({ id, title, phase: 'waiting-answer', kind: 'dialogue', companionId: 'bot1', lastActivityAt: NOW, interactions });
const asks = (text) => ({ ref: null, kind: 'question', title: text });
const waitsOn = (tool) => ({ ref: null, kind: 'permission', title: tool });

/** 小满, waiting on these requests, and the tasks they sent out. */
function buddyWith(interactions, tasks) {
  return buildModel({
    v: 1,
    observedAt: NOW,
    companions: { state: 'ok', answer: true, items: [{ id: 'bot1', name: '小满', status: 'awaiting', activity: { phase: 'needs-interaction' }, interactions }] },
    sessions: { state: 'ok', items: tasks },
  }, { now: NOW });
}

/**
 * 小满 asks a question of their own (own) and sent out four tasks, all waiting: 部署前端 and 部署后端
 * both ask 要继续部署吗？ (qa and qb: which is whose, nobody can tell), 部署前端 also waits on a command
 * (cmd, only theirs), 发布 asks its own question (qc), and 写周报's digest names nothing yet. With
 * `third`, 部署文档 asks 要继续部署吗？ too; with `self`, 小满 asks it in their own conversation as well.
 */
function office({ third = false, self = false } = {}) {
  const tasks = [
    task('sa', '部署前端', [asks(DEPLOY), waitsOn('Bash')]),
    task('sb', '部署后端', [asks(DEPLOY)]),
    task('sc', '发布', [asks('用哪个分支发布？')]),
    task('sd', '写周报', [{ ref: null, kind: 'permission', title: null }]),
  ];
  if (third) tasks.push(task('se', '部署文档', [asks(DEPLOY)]));
  return buddyWith([
    ...(self ? [question('self', DEPLOY, ['继续', '停下'])] : []),
    question('own', '首页用哪一套配色？', ['暖橙', '深蓝']),
    question('qa', DEPLOY, ['继续', '停下']),
    question('qb', DEPLOY, ['继续', '停下']),
    approval('cmd', 'Bash', 'npm run deploy'),
    question('qc', '用哪个分支发布？', ['main', 'release']),
  ], tasks);
}

/**
 * 小满 asks 要继续部署吗？ in their own conversation (self) while 部署前端, the one task of theirs asking
 * it, waits on it (qa) and on a command (cmd); 发布 asks its own question (qc), and 批量改名 waits on two
 * file changes at once (e1, e2), as its digest says. Only 要继续部署吗？ is asked more often than the
 * tasks asking it wait on it.
 */
function ownToo() {
  return buddyWith([
    question('self', DEPLOY, ['继续', '停下']),
    question('qa', DEPLOY, ['继续', '停下']),
    approval('cmd', 'Bash', 'npm run deploy'),
    question('qc', '用哪个分支发布？', ['main', 'release']),
    approval('e1', 'Edit', 'a.txt'),
    approval('e2', 'Edit', 'b.txt'),
  ], [
    task('sa', '部署前端', [asks(DEPLOY), waitsOn('Bash')]),
    task('sc', '发布', [asks('用哪个分支发布？')]),
    task('sf', '批量改名', [waitsOn('Edit'), waitsOn('Edit')]),
  ]);
}

/** The side panel in a language, as far as its request cards go: answers are sent (bridge) and walked (office) into lists. */
function page(lang = 'zh-CN') {
  const app = new App({ mode: 'standalone' });
  app.lang = lang;
  app.t = makeT(lang);
  app.prefs.demo = false;
  app._renderPanel = () => {};
  app._say = () => {};
  const sent = [];
  const visits = [];
  const opened = [];
  app.bridge = { request: async (op, { target }) => { sent.push(target); return { ok: true, answered: true }; } };
  app.office = { ownerVisit: (id) => visits.push(id), actors: new Map(['companion:bot1', 'session:sa', 'session:sb', 'session:sc', 'session:sd', 'session:sf'].map((id) => [id, {}])) };
  app._askOpen = (r) => opened.push(r.ref);
  return { app, sent, visits, opened };
}

/** A person's card as the panel draws it (_renderAsks, without the page): its items and each one's HTML. */
function card(app, id, m) {
  const r = requestsFor(m.entities.get(id), m.entities);
  app.askItems = r.items;
  app.askCard = { id, loose: r.loose };
  return { ...r, html: r.items.map((x, i) => app._askHtml(x, i)) };
}

const buttons = (html) => [...html.matchAll(/<button\b[^>]*>/g)].map((b) => Object.fromEntries([...b[0].matchAll(/([\w-]+)="([^"]*)"/g)].map((a) => [a[1], a[2]])));
const acts = (html) => buttons(html).map((b) => b['data-act']);
const kindLine = (html) => html.match(/<div class="ask-kind"[^>]*>([^<]*)<\/div>/)[1];

/** A click on a request card's first button doing `act`, as the panel takes it (_onAskClick). */
function click(app, html, act) {
  const attrs = buttons(html).find((b) => b['data-act'] === act);
  assert.ok(attrs, `a button that does ${act}`);
  app._onAskClick({ target: { closest: () => ({ disabled: false, getAttribute: (k) => (k in attrs ? attrs[k] : null) }) } });
}

test('two tasks of a buddy asking the same thing: on each task card those requests only lead into Cindy, with a line naming the other task', async () => {
  const m = office();
  const sa = requestsFor(m.entities.get('session:sa'), m.entities);
  assert.equal(sa.loose, false);
  assert.deepEqual(sa.items.map((x) => [x.ref, x.from, x.alsoAsking || null]), [
    ['qa', null, [{ id: 'session:sb', title: '部署后端' }]],
    ['qb', null, [{ id: 'session:sb', title: '部署后端' }]],
    ['cmd', null, null], // only this task waits on a command: answered here as before
  ]);
  const sb = requestsFor(m.entities.get('session:sb'), m.entities);
  assert.deepEqual(sb.items.map((x) => [x.ref, x.alsoAsking || null]), [
    ['qa', [{ id: 'session:sa', title: '部署前端' }]],
    ['qb', [{ id: 'session:sa', title: '部署前端' }]],
  ]);
  for (const lang of ['zh-CN', 'en']) {
    const t = makeT(lang);
    for (const [id, other] of [['session:sa', '部署后端'], ['session:sb', '部署前端']]) {
      const { app, sent, opened } = page(lang);
      const c = card(app, id, m);
      for (const [i, r] of c.items.entries()) {
        if (r.ref === 'cmd') {
          assert.deepEqual(acts(c.html[i]), ['allow', 'deny'], 'the command: Allow and Deny right here');
          continue;
        }
        assert.deepEqual(acts(c.html[i]), ['open'], `${lang} ${id} ${r.ref}: no option to click, only the way into Cindy`);
        assert.ok(c.html[i].includes(app._esc(t('ask_also_asking', { title: other }))), `${lang} ${id} ${r.ref}: names ${other}`);
        assert.ok(c.html[i].includes(app._esc(t('ask_open_question'))));
        click(app, c.html[i], 'open');
      }
      await flush();
      assert.deepEqual(opened, ['qa', 'qb'], 'opened in Cindy');
      assert.deepEqual(sent, [], 'nothing answered from a task card');
      // A click left over from before (the card was drawn when only one task asked) answers nothing either.
      const stale = app._askHtml({ ...c.items[0], alsoAsking: undefined }, 0);
      click(app, stale, 'choose');
      await flush();
      assert.deepEqual(sent, [], 'not even a stale option');
    }
  }
  // The line names the other task cut as "from the task …" cuts it; the kind line adds nothing.
  const long = office();
  long.entities.get('session:sb').title = '把这周所有的部署前检查清单都仔细过一遍然后再上线到生产环境';
  const { app } = page('zh-CN');
  const html = card(app, 'session:sa', long).html[0];
  assert.ok(html.includes('<p class="ask-hint">任务「把这周所有的部署前检查清单都仔细过一遍然后再上…」也在问一样的，'), html);
  assert.equal(kindLine(html), '提问');
});

test("the buddy's card says such a request may come from either task, names both, and still answers it", () => {
  const m = office();
  const r = requestsFor(m.entities.get('companion:bot1'), m.entities);
  assert.equal(r.loose, false);
  assert.deepEqual(r.items.map((x) => [x.ref, x.from && x.from.id, x.maybeFrom || null]), [
    ['own', null, null],
    ['qa', null, [{ id: 'session:sa', title: '部署前端' }, { id: 'session:sb', title: '部署后端' }]],
    ['qb', null, [{ id: 'session:sa', title: '部署前端' }, { id: 'session:sb', title: '部署后端' }]],
    ['cmd', 'session:sa', null],
    ['qc', 'session:sc', null],
  ]);
  for (const lang of ['zh-CN', 'en']) {
    const t = makeT(lang);
    const { app } = page(lang);
    const c = card(app, 'companion:bot1', m);
    for (const i of [1, 2]) {
      // Either task, and not one of them as if it were known.
      assert.equal(kindLine(c.html[i]), app._esc(`${t('req_question')} · ${t('ask_from_either', { a: '部署前端', b: '部署后端' })}`), lang);
      assert.deepEqual(acts(c.html[i]), ['choose', 'choose'], `${lang}: one click, as before`);
    }
    assert.equal(kindLine(c.html[3]), app._esc(`${t('req_permission')} · Bash · ${t('ask_from', { title: '部署前端' })}`), 'one task only: named as before');
    assert.equal(kindLine(c.html[0]), app._esc(t('req_question')), 'their own: no task');
  }
  assert.equal(kindLine(page('zh-CN').app._askHtml(r.items[1], 1)), '提问 · 可能来自任务「部署前端」或「部署后端」');
  // Long names are cut shorter, two to a line.
  const long = office();
  long.entities.get('session:sa').title = '把前端和后端的部署检查清单合起来过一遍';
  const rl = requestsFor(long.entities.get('companion:bot1'), long.entities);
  assert.equal(kindLine(page('zh-CN').app._askHtml(rl.items[1], 1)), '提问 · 可能来自任务「把前端和后端的部署检查清单合起…」或「部署后端」');
  // Three tasks asking it: how many, not a pair that might leave out the right one.
  const m3 = office({ third: true });
  const r3 = requestsFor(m3.entities.get('companion:bot1'), m3.entities);
  assert.deepEqual([r3.items[1].from, r3.items[1].maybeFrom.map((x) => x.id)], [null, ['session:sa', 'session:sb', 'session:se']]);
  const { app } = page('en');
  assert.equal(kindLine(app._askHtml(r3.items[1], 1)), 'Question · Maybe from one of 3 tasks');
  assert.deepEqual(requestsFor(m3.entities.get('session:sa'), m3.entities).items[0].alsoAsking.map((x) => x.id), ['session:sb', 'session:se']);
});

test('answered from the buddy card, such a request goes out as theirs and the owner walks to the buddy, not to either task', async () => {
  const m = office();
  const { app, sent, visits } = page('zh-CN');
  const c = card(app, 'companion:bot1', m);
  click(app, c.html[1], 'choose'); // qa: 继续
  await flush();
  assert.deepEqual(sent, [{ companionId: 'bot1', interactionRef: 'qa', answer: { kind: 'question', answers: [{ choices: ['继续'] }] } }]);
  assert.deepEqual(visits, ['companion:bot1']);
  // A request only one task waits on still sends the owner to that task.
  click(app, c.html[4], 'choose'); // qc: main
  await flush();
  assert.deepEqual(visits, ['companion:bot1', 'session:sc']);
});

test('a task whose question no other task asks: unchanged, answered on its card with one click, and the owner walks to it', async () => {
  const m = office();
  const { app, sent, visits } = page('zh-CN');
  const c = card(app, 'session:sc', m);
  assert.deepEqual([c.loose, c.items.map((x) => x.ref)], [false, ['qc']]);
  assert.deepEqual(Object.keys(c.items[0]).sort(), ['companionId', 'detail', 'from', 'kind', 'ref', 'title'], 'nothing added');
  assert.equal(c.items[0].from, null);
  assert.ok(oneClick(c.items[0].detail));
  assert.deepEqual(acts(c.html[0]), ['choose', 'choose']);
  assert.ok(!c.html[0].includes(app._esc(app.t('ask_also_asking', { title: '部署前端' }))));
  click(app, c.html[0], 'choose');
  await flush();
  assert.deepEqual(sent, [{ companionId: 'bot1', interactionRef: 'qc', answer: { kind: 'question', answers: [{ choices: ['main'] }] } }]);
  assert.deepEqual(visits, ['session:sc']);
});

test("a task whose digest names nothing yet: unchanged, the buddy's requests no task of theirs waits on, said to be the buddy's", async () => {
  const m = office();
  const { app, sent, visits } = page('zh-CN');
  const c = card(app, 'session:sd', m);
  assert.deepEqual([c.loose, c.items.map((x) => [x.ref, x.from])], [true, [['own', null]]]);
  assert.deepEqual(Object.keys(c.items[0]).sort(), ['companionId', 'detail', 'from', 'kind', 'ref', 'title'], 'nothing added');
  assert.deepEqual(acts(c.html[0]), ['choose', 'choose']);
  click(app, c.html[0], 'choose');
  await flush();
  assert.deepEqual(sent.map((x) => x.interactionRef), ['own']);
  assert.deepEqual(visits, ['companion:bot1'], "only known to be the buddy's: the buddy");
});

// ── The buddy asks the same words as a task of theirs ────────────────────────────────────────

test("the buddy asks the same words as their one task: on that task's card both only lead into Cindy, with a line naming the buddy", async () => {
  const m = ownToo();
  const buddy = [{ id: 'companion:bot1', title: '小满' }];
  const sa = requestsFor(m.entities.get('session:sa'), m.entities);
  assert.equal(sa.loose, false);
  assert.deepEqual(sa.items.map((x) => [x.ref, x.from, x.alsoAsking || null]), [
    ['self', null, buddy],
    ['qa', null, buddy],
    // Three requests match 部署前端, which waits on two things, but only its question is asked more
    // often than it waits on it: the command is its own, answered here as before.
    ['cmd', null, null],
  ]);
  for (const lang of ['zh-CN', 'en']) {
    const t = makeT(lang);
    const { app, sent, opened } = page(lang);
    const c = card(app, 'session:sa', m);
    for (const i of [0, 1]) {
      assert.deepEqual(acts(c.html[i]), ['open'], `${lang} ${c.items[i].ref}: only the way into Cindy`);
      assert.ok(c.html[i].includes(`<p class="ask-hint">${app._esc(t('ask_also_buddy', { name: '小满' }))}</p>`), `${lang}: names the buddy`);
      click(app, c.html[i], 'open');
    }
    assert.deepEqual(acts(c.html[2]), ['allow', 'deny']);
    click(app, app._askHtml({ ...c.items[0], alsoAsking: undefined }, 0), 'choose'); // a stale option
    await flush();
    assert.deepEqual([opened, sent], [['self', 'qa'], []], `${lang}: opened in Cindy, nothing answered`);
  }
  assert.ok(page('zh-CN').app._askHtml(sa.items[0], 0).includes('<p class="ask-hint">小满 那边也在问一样的，分不清哪个是这个任务的，请去 Cindy 里答复。</p>'));
});

test("the buddy's card does not say such a request comes from the task, only that it may, and answering it there walks to the buddy", async () => {
  const m = ownToo();
  const r = requestsFor(m.entities.get('companion:bot1'), m.entities);
  const sa = [{ id: 'session:sa', title: '部署前端' }];
  assert.deepEqual(r.items.map((x) => [x.ref, x.from && x.from.id, x.maybeFrom || null]), [
    ['self', null, sa],
    ['qa', null, sa],
    ['cmd', 'session:sa', null],
    ['qc', 'session:sc', null],
    ['e1', 'session:sf', null],
    ['e2', 'session:sf', null],
  ]);
  for (const lang of ['zh-CN', 'en']) {
    const t = makeT(lang);
    const { app } = page(lang);
    const c = card(app, 'companion:bot1', m);
    for (const i of [0, 1]) {
      assert.equal(kindLine(c.html[i]), app._esc(`${t('req_question')} · ${t('ask_from_maybe', { title: '部署前端' })}`), lang);
      assert.deepEqual(acts(c.html[i]), ['choose', 'choose'], `${lang}: one click, as the buddy's`);
    }
  }
  const { app, sent, visits } = page('zh-CN');
  const c = card(app, 'companion:bot1', m);
  assert.equal(kindLine(c.html[1]), '提问 · 可能来自任务「部署前端」');
  click(app, c.html[1], 'choose'); // qa: 继续
  await flush();
  assert.deepEqual(sent, [{ companionId: 'bot1', interactionRef: 'qa', answer: { kind: 'question', answers: [{ choices: ['继续'] }] } }]);
  assert.deepEqual(visits, ['companion:bot1'], 'the buddy, not 部署前端');
  click(app, c.html[2], 'deny'); // cmd: only 部署前端's
  await flush();
  assert.deepEqual(visits, ['companion:bot1', 'session:sa']);
  // One task, a long name: cut as "from the task …" cuts it.
  const long = ownToo();
  long.entities.get('session:sa').title = '把这周所有的部署前检查清单都仔细过一遍然后再上线到生产环境';
  const rl = requestsFor(long.entities.get('companion:bot1'), long.entities);
  assert.equal(kindLine(page('zh-CN').app._askHtml(rl.items[0], 0)), '提问 · 可能来自任务「把这周所有的部署前检查清单都仔细过一遍然后再上…」');
});

test('when the count fits, a task keeps its requests: one question with one click, two file changes it waits on both answered on its card', async () => {
  const m = ownToo();
  const { app, sent, visits } = page('zh-CN');
  const sc = card(app, 'session:sc', m);
  assert.deepEqual(sc.items.map((x) => [x.ref, x.from, x.alsoAsking || null]), [['qc', null, null]]);
  assert.ok(oneClick(sc.items[0].detail));
  assert.deepEqual(acts(sc.html[0]), ['choose', 'choose']);
  click(app, sc.html[0], 'choose');
  await flush();
  assert.deepEqual([sent.map((x) => x.interactionRef), visits], [['qc'], ['session:sc']]);
  // Two requests with the same words, and the digest says the task waits on two.
  const sf = card(app, 'session:sf', m);
  assert.deepEqual(sf.items.map((x) => [x.ref, x.alsoAsking || null]), [['e1', null], ['e2', null]]);
  assert.deepEqual(sf.html.map(acts), [['allow', 'deny'], ['allow', 'deny']]);
  click(app, sf.html[1], 'deny');
  await flush();
  assert.deepEqual(sent[1], { companionId: 'bot1', interactionRef: 'e2', answer: { kind: 'permission', decision: 'deny' } });
  assert.deepEqual(visits, ['session:sc', 'session:sf']);
  // One more than it waits on (another of 小满's chats waits on a file change too): none of them is sure.
  const more = buddyWith([approval('e1', 'Edit', 'a.txt'), approval('e2', 'Edit', 'b.txt'), approval('e3', 'Edit', 'c.txt')], [task('sf', '批量改名', [waitsOn('Edit'), waitsOn('Edit')])]);
  assert.deepEqual(requestsFor(more.entities.get('session:sf'), more.entities).items.map((x) => x.alsoAsking), Array(3).fill([{ id: 'companion:bot1', title: '小满' }]));
  assert.deepEqual(requestsFor(more.entities.get('companion:bot1'), more.entities).items.map((x) => [x.from, x.maybeFrom.map((y) => y.id)]), Array(3).fill([null, ['session:sf']]));
});

test('the two-task rule stays as it was: when the buddy asks the same as two of their tasks too, the line names the other task', () => {
  const m = office({ self: true });
  const sa = requestsFor(m.entities.get('session:sa'), m.entities);
  assert.deepEqual(sa.items.map((x) => [x.ref, x.alsoAsking ? x.alsoAsking.map((y) => y.id) : null]), [['self', ['session:sb']], ['qa', ['session:sb']], ['qb', ['session:sb']], ['cmd', null]]);
  const { app } = page('zh-CN');
  assert.ok(app._askHtml(sa.items[0], 0).includes('任务「部署后端」也在问一样的'));
  const b = requestsFor(m.entities.get('companion:bot1'), m.entities);
  assert.deepEqual(b.items.filter((x) => x.maybeFrom).map((x) => [x.ref, x.maybeFrom.map((y) => y.id)]), [['self', ['session:sa', 'session:sb']], ['qa', ['session:sa', 'session:sb']], ['qb', ['session:sa', 'session:sb']]]);
});
