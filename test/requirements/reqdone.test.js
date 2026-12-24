// Finished requirements in the page (workbench/reqs.js): 「完成」, 「撤销」, the list of the finished ones, 「恢复」 and 「删除」, and that everything else leaves them out.
// Driven on the page's real markup (test/helpers/minidom.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { App } from '../../src/app.js';
import { doneWhen } from '../../src/workbench/parts.js';
import { openReqs, doneReqs, reqMemberKey, REQ_MAX } from '../../src/requirements/requirements.js';
import { THEMES } from '../../src/office/palette.js';
import { makeT } from '../../src/shared/i18n.js';
import { openPage, stubRenderer } from '../helpers/minidom.js';

const MIN = 60000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const zh = makeT('zh-CN');
const en = makeT('en');

/** A made-up office: a project with a task at work, one waiting, one done; a conversation idle. */
function liveSnapshot(now) {
  return {
    v: 1,
    observedAt: now,
    companions: { state: 'ok', items: [] },
    projects: {
      state: 'ok',
      items: [{
        path: '/code/kite',
        name: 'kite-tracker',
        state: 'ok',
        tasks: [
          { id: 'k1', title: '风筝线长度计算', status: 'running', lastActivityAt: now - MIN },
          { id: 'k2', title: '尾翼配色', status: 'awaiting', lastActivityAt: now - 3 * MIN, detail: { question: '用哪种红？', waitingKind: 'question' } },
          { id: 'k3', title: '起飞时间表', status: 'done', lastActivityAt: now - 4 * MIN },
        ],
      }],
    },
    sessions: { state: 'ok', items: [{ id: 's1', title: '读书会选书', phase: 'idle', agentKind: 'cc', lastActivityAt: now - 10 * MIN }] },
  };
}

/** The office on the page's markup, its requirements bound. */
function office(page) {
  const app = new App({ mode: 'plugin' });
  app.lang = 'zh-CN';
  app.t = makeT('zh-CN');
  app.canvas = page.$('office');
  app.renderer = Object.assign(stubRenderer(), { drawBrand() {} });
  app.theme = THEMES.light;
  app.kvFetch = null;
  app._savePrefs = async () => {};
  app.sounds = { play() {}, unlock() {} };
  app._bindMenu();
  app._bindTips();
  app._bindReqs();
  app._ingest(liveSnapshot(Date.now()));
  app._renderChrome();
  return app;
}
const add = (app, id, name, members = [], now = Date.now() - 3 * DAY) => app._reqOp({ kind: 'add', id, name, now, members });
const cardOf = ($, id) => $('reqList').querySelectorAll('.req-card').find((c) => c.dataset.req === id) || null;
const rowOf = ($, id) => $('reqDoneList').querySelectorAll('.req-done-row').find((r) => r.dataset.req === id) || null;
const ctl = (el, role) => (el ? el.querySelectorAll(`[data-role="${role}"]`)[0] || null : null);
/** What the page's ⋯ says under its two lists. */
const about = (page) => {
  page.click(page.$('reqTop').querySelector('[data-role="more"]'));
  const said = page.$('reqDialog').querySelectorAll('.wb-pop .wb-note').map((p) => p.textContent);
  page.press('Escape');
  return said;
};
const tab = ($, which) => $('reqTop').querySelectorAll('[data-role="tab"]').find((b) => b.dataset.tab === which) || null;

test('two lists in the window: in progress (with 「新建需求」 and the group chats) and finished, each with how many', () => {
  const page = openPage();
  const { $ } = page;
  const app = office(page);
  add(app, 'aaaa1111', '风筝节', ['task:k1']);
  add(app, 'bbbb2222', '读书会', ['session:s1']);
  app._reqOp({ kind: 'finish', id: 'bbbb2222', now: Date.now() - HOUR });
  app.bench.open();
  assert.deepEqual([tab($, 'open').textContent, tab($, 'done').textContent], ['进行中 1', '已完成 1']);
  assert.deepEqual([tab($, 'open').getAttribute('aria-pressed'), tab($, 'done').getAttribute('aria-pressed')], ['true', 'false']);
  assert.equal($('reqTop').querySelector('.mc-seg').getAttribute('aria-label'), '看哪些需求');
  assert.ok($('reqTop').querySelector('[data-role="new"]'));
  assert.deepEqual($('reqList').querySelectorAll('.req-card').map((c) => c.dataset.req), ['aaaa1111'], 'the finished one not among the cards');
  const hint = '把做同一件事的会话归到一起：鼠标停在其中一个上，其余的一起亮。';
  assert.deepEqual([about(page)[0], about(page).at(-1)], [hint, '1 个需求 · 只存在这台电脑上'], 'counted: those in progress');
  assert.equal([$('reqList').hidden, $('reqDoneList').hidden, $('reqEmpty').hidden].join(), 'false,true,true');
  page.click(tab($, 'done'));
  assert.deepEqual([tab($, 'open').getAttribute('aria-pressed'), tab($, 'done').getAttribute('aria-pressed')], ['false', 'true']);
  assert.equal(page.doc.activeElement, tab($, 'done'), 'the focus stays on it');
  assert.equal([$('reqList').hidden, $('reqEmpty').hidden, $('reqDoneList').hidden].join(), 'true,true,false');
  assert.deepEqual($('reqDoneList').querySelectorAll('.req-done-row').map((r) => r.dataset.req), ['bbbb2222']);
  assert.equal(about(page)[0], '做完的在这里，最近的在前；恢复后回到「进行中」。群聊里的事都做完半小时后会自动收进来，有新动静再自动回去。');
  // A new one is made among those in progress.
  page.click($('reqTop').querySelector('[data-role="new"]'));
  assert.equal([$('reqList').hidden, $('reqNew').hidden, $('reqDoneList').hidden].join(), 'false,false,true');
  page.press('Escape');
  assert.equal(about(page)[0], hint);
  // None finished yet: a line says so.
  app._reqOp({ kind: 'reopen', id: 'bbbb2222' });
  page.click(tab($, 'done'));
  assert.equal($('reqEmpty').hidden, false);
  assert.equal($('reqEmpty').textContent, '还没有完成的需求。');
  assert.equal($('reqDoneList').children.length, 0);
});

test('「完成」 on a card: out of those in progress, into the finished; 「撤销」 for a while, focused, putting it back where it was', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const page = openPage();
  const { $ } = page;
  const app = office(page);
  add(app, 'aaaa1111', '风筝节', ['task:k1']);
  add(app, 'bbbb2222', '读书会', ['session:s1', 'task:k3']);
  add(app, 'cccc3333', '尾翼', ['task:k2']);
  app.bench.open();
  const fin = ctl(cardOf($, 'bbbb2222').querySelector('.req-card-head'), 'finish');
  assert.deepEqual([fin.textContent, fin.getAttribute('aria-label')], ['完成', '完成「读书会」，放进「已完成」']);
  page.click(fin);
  assert.deepEqual(openReqs(app.reqs).map((q) => q.id), ['aaaa1111', 'cccc3333']);
  assert.deepEqual(doneReqs(app.reqs).map((q) => q.id), ['bbbb2222']);
  assert.equal(cardOf($, 'bbbb2222'), null);
  assert.equal($('reqUndo').hidden, false);
  assert.equal($('reqUndo').querySelector('.req-undo-text').textContent, '「读书会」已完成');
  const undo = ctl($('reqUndo'), 'undo');
  assert.equal(page.doc.activeElement, undo, 'one key away');
  assert.equal(undo.getAttribute('aria-label'), '撤销：把「读书会」放回「进行中」');
  assert.equal($('reqNote').textContent, '「读书会」已完成，放进了「已完成」');
  assert.equal(tab($, 'done').textContent, '已完成 1');
  // 「撤销」: back where it was, with what was in it, focused on its 「完成」.
  page.click(undo);
  assert.deepEqual(openReqs(app.reqs).map((q) => q.id), ['aaaa1111', 'bbbb2222', 'cccc3333']);
  assert.deepEqual(openReqs(app.reqs)[1].members, [reqMemberKey('session:s1'), reqMemberKey('task:k3')]);
  assert.equal($('reqUndo').hidden, true);
  assert.equal(page.doc.activeElement, ctl(cardOf($, 'bbbb2222').querySelector('.req-card-head'), 'finish'));
  assert.equal($('reqNote').textContent, '「读书会」回到了「进行中」');
  // Not undone: it goes away by itself a while later.
  page.click(ctl(cardOf($, 'aaaa1111').querySelector('.req-card-head'), 'finish'));
  assert.equal($('reqUndo').hidden, false);
  t.mock.timers.tick(7900);
  assert.equal($('reqUndo').hidden, false);
  t.mock.timers.tick(200);
  assert.equal($('reqUndo').hidden, true);
  assert.deepEqual(doneReqs(app.reqs).map((q) => q.id), ['aaaa1111'], 'still finished');
});

test('everything in it done (or idle, nothing at work, waiting or stuck): the card says so and finishes in one click', () => {
  const page = openPage();
  const { $ } = page;
  const app = office(page);
  add(app, 'aaaa1111', '读书会', ['session:s1', 'task:k3']); // idle and done
  add(app, 'bbbb2222', '风筝节', ['task:k1', 'task:k3']); // one at work
  add(app, 'cccc3333', '尾翼', ['task:k2']); // waiting
  add(app, 'dddd4444', '空的'); // nothing in the office to tell by
  app.bench.open();
  const hint = (id) => cardOf($, id).querySelector('.req-done-hint');
  assert.ok(hint('aaaa1111'));
  assert.equal(hint('aaaa1111').querySelector('.req-done-hint-text').textContent, '都做完了');
  for (const id of ['bbbb2222', 'cccc3333', 'dddd4444']) assert.equal(hint(id), null, id);
  const go = ctl(hint('aaaa1111'), 'finish');
  assert.deepEqual([go.textContent, go.getAttribute('aria-label')], ['完成需求', '完成「读书会」，放进「已完成」']);
  page.click(go);
  assert.deepEqual(doneReqs(app.reqs).map((q) => q.id), ['aaaa1111']);
  assert.equal(cardOf($, 'aaaa1111'), null);
});

test('a finished one\'s row: when, how long it took, how many it had; reopened, last in progress with what is left of it', () => {
  const page = openPage();
  const { $ } = page;
  const app = office(page);
  const now = Date.now();
  add(app, 'aaaa1111', '风筝节', ['task:k1', 'task:k3'], now - 3 * DAY - 2 * HOUR);
  add(app, 'bbbb2222', '读书会', [], now - 2 * HOUR);
  app._reqOp({ kind: 'finish', id: 'aaaa1111', now: now - HOUR });
  app._reqOp({ kind: 'finish', id: 'bbbb2222', now: now - 30 * MIN });
  add(app, 'cccc3333', '尾翼', ['task:k3']); // free again once 风筝节 was finished
  app.bench.open();
  page.click(tab($, 'done'));
  assert.deepEqual($('reqDoneList').querySelectorAll('.req-done-row').map((r) => r.dataset.req), ['bbbb2222', 'aaaa1111'], 'the last finished first');
  const row = rowOf($, 'aaaa1111');
  assert.equal(row.querySelector('.req-name').textContent, '风筝节 ✓');
  assert.equal(row.querySelector('.req-muted').textContent, `完成于${doneWhen(now - HOUR, now, zh, 'zh')} · 进行了 3 天 · 2 个会话`);
  assert.match(row.getAttribute('style'), /^--req:#[0-9a-f]{6}$/);
  assert.ok(row.querySelector('.req-swatch'));
  assert.equal(rowOf($, 'bbbb2222').querySelector('.req-muted').textContent.split(' · ').slice(1).join(' · '), '不到 1 天 · 没有会话');
  // 「恢复」: back, last of those in progress; of what was in it, what no other one has now.
  const again = ctl(row, 'reopen');
  assert.deepEqual([again.textContent, again.getAttribute('aria-label')], ['恢复', '恢复「风筝节」，放回「进行中」']);
  page.click(again);
  assert.deepEqual(openReqs(app.reqs).map((q) => q.id), ['cccc3333', 'aaaa1111']);
  assert.deepEqual(openReqs(app.reqs)[1].members, [reqMemberKey('task:k1')], 'task:k3 is in 尾翼 now');
  assert.equal(rowOf($, 'aaaa1111'), null);
  assert.equal(page.doc.activeElement, ctl(rowOf($, 'bbbb2222'), 'reopen'), 'the focus on the next row');
  assert.equal($('reqNote').textContent, '「风筝节」回到了「进行中」');
  // 「删除」: asked first, as on a card.
  const del = () => ctl(rowOf($, 'bbbb2222'), 'delete');
  page.click(del());
  assert.equal(del().textContent, '确认删除');
  page.click(del());
  assert.equal(rowOf($, 'bbbb2222'), null);
  assert.equal(doneReqs(app.reqs).length, 0);
  assert.equal($('reqEmpty').hidden, false);
});

test('none reopened while those in progress are full; the button says why', () => {
  const page = openPage();
  const { $ } = page;
  const app = office(page);
  add(app, 'done0000', '旧的');
  app._reqOp({ kind: 'finish', id: 'done0000', now: Date.now() - HOUR });
  for (let i = 0; i < REQ_MAX; i++) add(app, 'open' + String(i).padStart(4, '0'), '需求' + i);
  app.bench.open();
  page.click(tab($, 'done'));
  const again = ctl(rowOf($, 'done0000'), 'reopen');
  assert.equal(again.disabled, true);
  assert.equal(again.getAttribute('aria-label'), `进行中已经有 ${REQ_MAX} 个需求，先完成或删掉一个再恢复`);
});

test('the finished ones are out of the office: not in the handle, its list, the details menu or More\'s count', () => {
  const page = openPage();
  const { $ } = page;
  const app = office(page);
  add(app, 'aaaa1111', '风筝节', ['task:k1']);
  add(app, 'bbbb2222', '读书会', ['session:s1']);
  app._reqOp({ kind: 'finish', id: 'bbbb2222', now: Date.now() - HOUR });
  app._renderChrome();
  assert.equal($('reqHandle').getAttribute('aria-label'), '需求，1 个');
  assert.equal($('reqHandle').querySelectorAll('.req-swatch').length, 1);
  app.bench.handle.show();
  assert.deepEqual($('wbQuick').querySelectorAll('[data-req-peek]').map((r) => r.dataset.reqPeek), ['aaaa1111']);
  app.bench.handle.hide(false);
  assert.equal(app._tipState().reqs, 1, "More's count");
  assert.equal(app._reqOf('session:s1'), null, 'its conversation is in none now');
  // Finished all: no handle.
  app._reqOp({ kind: 'finish', id: 'aaaa1111', now: Date.now() });
  app._renderChrome();
  assert.equal($('wbHandle').hidden, true);
});

test('「添加会话」 changes the height of the picker shell in both directions, not with reduced motion', () => {
  const page = openPage();
  const { $ } = page;
  const app = office(page);
  add(app, 'aaaa1111', '风筝节', ['task:k1']);
  app.bench.open();
  const proto = Object.getPrototypeOf($('reqList'));
  const moved = [];
  proto.animate = function (keyframes, timing) {
    moved.push([this.className, keyframes, timing]);
    return { onfinish: null, oncancel: null };
  };
  try {
    page.click(ctl(cardOf($, 'aaaa1111'), 'add'));
    const pick = moved.filter(([cls]) => cls === 'req-picker');
    assert.equal(pick.length, 1);
    assert.deepEqual(pick[0][1][0], { opacity: 0 });
    assert.equal(pick[0][2].duration, 100);
    const shells = () => moved.filter(([cls]) => cls === 'req-card-add');
    assert.equal(shells()[0][1][0].height, '10px');
    assert.equal(shells()[0][2].duration, 170);
    assert.equal(pick[0][1][1].opacity, 1);
    page.click(ctl(cardOf($, 'aaaa1111'), 'pick-cancel'));
    assert.equal(shells()[1][2].duration, 120);
    assert.equal(shells()[1][1][1].height, '10px');
    app.reducedMotion = true;
    moved.length = 0;
    page.click(ctl(cardOf($, 'aaaa1111'), 'add'));
    assert.deepEqual(moved.filter(([cls]) => cls === 'req-picker'), []);
  } finally {
    delete proto.animate;
  }
});

test('when it was finished, in words: today or yesterday with the time, else the day (and the year when not this one)', () => {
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
