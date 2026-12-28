// The details of somebody as a card on the real page: the switch between it and the list, answering in it, and the ways through it. What it
// says is in test/ui/personcard.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { App, prefsFromStore, prefsToStore } from '../../src/app.js';
import { BOARD_ID } from '../../src/office/summary.js';
import { MEET_ID } from '../../src/office/meeting.js';
import { THEMES } from '../../src/office/palette.js';
import { groupsFromChats } from '../../src/requirements/groups.js';
import { makeT } from '../../src/shared/i18n.js';
import { chipTip, menuItem } from '../../src/ui/tips.js';
import { openPage, stubRenderer } from '../helpers/minidom.js';

const MIN = 60000;
const zh = makeT('zh-CN');
const settle = async (n = 8) => { for (let i = 0; i < n; i++) await new Promise((r) => setImmediate(r)); };
const FOLDERS = { ref: 'r1', kind: 'question', title: '整理哪些文件夹？', detail: { kind: 'question', questions: [{ question: '整理哪些文件夹？', multiSelect: true, options: [{ label: '相机', description: 'DCIM' }, { label: '截图' }] }] } };
const COMMAND = { ref: 'r2', kind: 'permission', title: 'Bash', detail: { kind: 'permission', action: 'command', tool: 'Bash', preview: 'npm test', allowHere: true } };

/** A buddy who is done, in a group chat and in another of their own, with a task sent out from each and one that asks (`asks`). */
function snapshot(now, { asks = false } = {}) {
  const lane = { id: 'lane-1', title: '群聊·小葵 · 核对名额', kind: 'companionSide', companionId: 'b1', groupLane: true, group: { key: 'g1', name: '春游' }, phase: 'running', lastActivityAt: now - 3 * MIN };
  const task = (id, title, status, ago, sender, more) => ({ id, title, status, companionId: 'b1', lastActivityAt: now - ago * MIN, sender: { companionId: 'b1', ...sender }, ...more });
  return {
    v: 1, observedAt: now,
    groups: { state: 'ok', items: groupsFromChats([{ companionId: 'b1', title: lane.title, at: lane.lastActivityAt, group: lane.group }]) },
    companions: { state: 'ok', answer: true, items: [{ id: 'b1', name: '小葵', home: { isSelf: true, online: true }, interactions: asks ? [FOLDERS, COMMAND] : [], status: 'unread', unread: true, reply: { text: '都订好了' }, activity: { phase: 'idle', lastActivityAt: now - 2 * MIN } }] },
    projects: { state: 'ok', items: [{ path: '/code/kite', name: 'kite-tracker', state: 'ok', tasks: [
      task('k1', '风筝线长度计算', 'running', 1, { id: 'lane-1', chat: 'group', title: lane.title, group: lane.group }),
      task('k2', '尾翼配色', 'done', 9, { id: 'old-1', chat: 'side', title: '看进度' }),
      ...(asks ? [task('k3', '整理照片', 'awaiting', 34, {}, { detail: { waitingKind: 'question', question: '整理哪些文件夹？' } })] : []),
    ] }] },
    sessions: { state: 'ok', items: [lane] },
  };
}

function office({ asks, details = null, demo = false } = {}) {
  const page = openPage(), app = new App({ mode: 'app' }), did = [], sent = [];
  Object.assign(app, { lang: 'zh-CN', t: zh, canvas: page.$('office'), renderer: Object.assign(stubRenderer(), { drawBrand() {} }), theme: THEMES.light, kvFetch: null, sounds: { play() {}, unlock() {} } });
  const saved = [];
  app._savePrefs = async (key) => { saved.push([key, JSON.parse(JSON.stringify(prefsToStore(app.prefs)[key] ?? null))]); };
  app.prefs.demo = demo;
  app.prefs.details = details;
  app._bindUi();
  if (demo) app._useDemo();
  else {
    app.bridge = {
      request: async (type, { target } = {}) => {
        if (type === 'answer') { sent.push([target.interactionRef, target.answer]); return { ok: true, answered: true }; }
        if (type === 'open') { did.push(target.taskId || target.sessionId || target.companionId); return target.byLink ? { ok: false, error: 'BY_LINK' } : { ok: true }; }
        return { ok: false, error: 'UNSUPPORTED' };
      },
      openLink: async (url) => { did.push(url); return true; },
    };
    app._ingest(snapshot(Date.now(), { asks }));
  }
  app._renderChrome();
  const { $ } = page;
  const rows = () => $('spWork').querySelectorAll('.pc-row').map((li) => li.querySelector('b').textContent);
  const at = (sel, text) => $('sidepanel').querySelectorAll(sel).find((x) => !text || x.textContent.includes(text)) || null;
  return { ...page, app, did, sent, saved, rows, at, press: async (el) => { assert.ok(el, 'something to press'); page.click(el); await settle(); } };
}
/** What stands in the panel, part by part. */
const shows = ($) => Object.fromEntries(['spFrom', 'spTitle', 'spDays', 'spSub', 'spStatus', 'spSay', 'spWork', 'spFields', 'spOpen'].map((id) => [id, $(id).hidden ? null : $(id).textContent]));

test('somebody as a card: how they are doing, one thing to read, their work, and the button', () => {
  const { app, $, rows } = office();
  app._select('companion:b1');
  const s = shows($);
  assert.ok($('sidepanel').classList.contains('is-card'));
  assert.deepEqual([s.spTitle, s.spSub, s.spSay, s.spOpen, s.spFrom, s.spStatus, s.spFields, $('sidepanel').dataset.tone], ['小葵', '有新回复 2 分钟前', '都订好了', '看结果', null, null, null, 'done']);
  assert.deepEqual(rows(), ['风筝线长度计算', '核对名额', '尾翼配色']);
  assert.equal($('spPortrait').dataset.px, '60');
  // A task: whom it came from, where it belongs.
  app._select('task:k1');
  const k = shows($);
  assert.deepEqual([k.spFrom, k.spTitle, k.spSub, k.spWork, k.spOpen], ['小葵', '风筝线长度计算', '工作中 1 分钟前有动静', null, '打开对话']);
  assert.deepEqual($('spFields').querySelectorAll('dt').map((x) => x.textContent), ['来自', '项目', '需求']);
  assert.match(k.spFields, /群聊「春游」去群聊.*kite-tracker.*还没有归到需求…/);
});

test('from the list to a chat of theirs and back, each a card of its own; what one opens is what the card is about', async () => {
  const { app, $, at, press, did } = office();
  app._select('companion:b1');
  await press(at('.pc-go', '核对名额'));
  assert.deepEqual([app.selectedId, app.selectedChat], ['companion:b1', 'session:lane-1']);
  const s = shows($);
  assert.deepEqual([s.spFrom, s.spTitle, s.spSub, s.spWork, $('spLook').hidden], ['小葵', '核对名额', '工作中 3 分钟前有动静', null, true]);
  assert.match(s.spFields, /来自 群聊「春游」去群聊需求还没有归到需求…/);
  await press($('spOpen'));
  assert.equal(did.at(-1), 'cindy://session/lane-1');
  // Its requirement, by the menu under that button.
  await press(at('[data-req-for]'));
  assert.deepEqual([$('reqMenu').hidden, $('reqMenu').getAttribute('aria-label')], [false, '「核对名额」归到哪个需求']);
  await press(at('[data-req-for]'));
  // It stays that card as things go on, and the name over it leads back.
  app._ingest(snapshot(Date.now()));
  assert.equal($('spTitle').textContent, '核对名额');
  await press($('spFrom'));
  assert.deepEqual([$('spTitle').textContent, app.selectedChat, $('spFrom').hidden], ['小葵', '', true]);
  // Somebody else's: over the office, and back by the name.
  await press(at('.pc-go', '尾翼配色'));
  assert.deepEqual([app.selectedId, $('spFrom').textContent], ['task:k2', '小葵']);
  await press($('spFrom'));
  assert.equal(app.selectedId, 'companion:b1');
});

test('straight to Cindy from a row, the details stay as they are; a chat that is gone from the office opens as well', async () => {
  const { app, at, press, did, $ } = office();
  app._select('companion:b1');
  for (const [name, to] of [['尾翼配色', 'k2'], ['核对名额', 'cindy://session/lane-1']]) {
    await press($('spWork').querySelectorAll('.pc-row').find((li) => li.textContent.includes(name)).querySelector('.pc-out'));
    assert.equal(did.at(-1), to);
  }
  assert.equal($('spTitle').textContent, '小葵');
  // The chat it was sent from is none of the office's any more: it is the buddy's all the same.
  app._select('task:k2');
  assert.match($('spFields').textContent, /来自「看进度」打开/);
  await press(at('[data-chat]'));
  assert.equal(did.at(-1), 'cindy://session/old-1');
  // What went wrong with one is not said on the next one's card.
  app.bridge.request = async () => ({ ok: false, error: 'REMOTE_UNAVAILABLE' });
  await press($('spOpen'));
  assert.equal($('spError').hidden, false);
  await press($('spFrom'));
  assert.equal($('spError').hidden, true);
});

test('what they ask is answered on the card: one request in full, the others a line each; only the answer is the thing to press', async () => {
  const { app, $, at, press, sent, doc } = office({ asks: true });
  app._select('companion:b1');
  assert.deepEqual([$('spSub').textContent, $('spSay').hidden, $('spOpen').className, $('sidepanel').dataset.tone], ['等你回答 34 分钟了', true, 'secondary is-main', 'wait']);
  const asks = () => $('spAskList').children.map((x) => [x.tagName, x.classList.contains('ask')]);
  assert.deepEqual(asks(), [['DIV', true], ['BUTTON', false]]);
  assert.equal($('spAskList').querySelector('.ask-kind').textContent, '来自任务「整理照片」', 'the kind of request is said above');
  assert.equal(at('.pc-next').textContent, '想运行这条命令');
  // Several of the options, then sent.
  assert.ok(at('[data-act="send"]').disabled);
  await press(at('.ask-opt', '相机'));
  await press(at('.ask-opt', '截图'));
  await press(at('[data-act="send"]'));
  assert.deepEqual(sent, [['r1', { kind: 'question', answers: [{ choices: ['相机', '截图'] }] }]]);
  // The other one: it opens where it is, has the focus, and the word at the top is about it.
  at('.pc-next').focus();
  await press(at('.pc-next'));
  assert.deepEqual(asks(), [['BUTTON', false], ['DIV', true]]);
  assert.ok(doc.activeElement === $('spAskList').children[1]);
  assert.match($('spSub').textContent, /^等你允许/);
  assert.match(at('.ask').textContent, /想运行这条命令.*npm test.*允许….*拒绝/);
  await press(at('[data-act="deny"]'));
  assert.deepEqual(sent.at(-1), ['r2', { kind: 'permission', decision: 'deny' }]);
  // What the buddy said themselves is a row, and leads to that chat.
  assert.equal($('spWork').querySelector('b').textContent, '和你的对话');
  // On the task's own card it is the same request, without a word of whose it is.
  app._select('task:k3');
  assert.deepEqual([$('spAskList').querySelector('.ask-kind').textContent, $('spFrom').textContent], ['', '小葵']);
});

test('more of a list and of a text: pressed it is there, pressed again it is not, and the focus stays', async () => {
  const { app, $, at, press, doc } = office({ demo: true });
  app._select('companion:demo-buddy-apricot');
  const n = $('spWork').querySelectorAll('.pc-row').length;
  for (const [open, rows] of [['true', n + 1], ['false', n]]) {
    at('[data-quiet]').focus();
    await press(at('[data-quiet]'));
    assert.deepEqual([at('[data-quiet]').getAttribute('aria-expanded'), $('spWork').querySelectorAll('.pc-row').length, doc.activeElement === at('[data-quiet]')], [open, rows, true]);
  }
  const e = app.model.entities.get('task:demo-t8');
  e.reply = { text: '字'.repeat(300) };
  app._select('task:demo-t8');
  await press(at('[data-whole]'));
  assert.deepEqual([at('[data-whole]').textContent, Boolean(at('.is-cut'))], ['收起', false]);
  app._select('companion:demo-buddy-doudou');
  app._select('task:demo-t8');
  assert.equal(at('[data-whole]').getAttribute('aria-expanded'), 'true', 'as it was left');
});

test('the switch under 「更多」: the card or the list, at once, in either layout, and neither leaves anything of itself in the other', async () => {
  const panel = (q) => ['spSub', 'spStatus', 'spSay', 'spWork', 'spFields', 'spOpen'].map((x) => [x, q(x).hidden, q(x).className, q(x).hidden ? '' : q(x).innerHTML]);
  const ids = ['companion:b1', 'task:k1', BOARD_ID, MEET_ID];
  const fresh = Object.fromEntries(['list', 'card'].map((details) => [details, ids.map((id) => {
    const o = office({ details });
    o.app._select(id);
    return panel(o.$);
  })]));
  const { app, $, saved } = office();
  const items = () => { const s = app._tipState(); return [menuItem('detailsToggle', s, zh).state, chipTip('detailsToggle', s, zh).click]; };
  assert.deepEqual(items(), ['新版', '点一下：换回旧版']);
  ids.forEach((id, i) => {
    app._select(id);
    for (const details of ['list', 'card']) {
      app._toggleDetails();
      assert.deepEqual(panel($), fresh[details][i], `${id} as a ${details}`);
      assert.deepEqual([$('sidepanel').classList.contains('is-card'), $('spPortrait').getAttribute('data-px')], details === 'card' ? [true, '60'] : [false, null]);
    }
  });
  app._toggleDetails();
  assert.deepEqual([saved.at(-1), items()], [['details', 'list'], ['旧版', '点一下：换成新版']]);
  // The layout has nothing to do with it.
  app._toggleStyle();
  assert.equal(app._details(), 'list');
  app._toggleDetails();
  assert.deepEqual([saved.at(-1), app._details()], [['details', 'card'], 'card']);
  // Kept only once it was picked, and nothing odd is taken.
  assert.ok(!('details' in prefsToStore(prefsFromStore({}, { order: [] }))));
  for (const [kept, is] of [['list', 'list'], ['card', 'card'], ['x', null], [['list'], null]]) assert.equal(prefsFromStore({ details: kept }, { order: [] }).details, is);
});

test('the whiteboard the same way: only the lists there is something in, what needs the owner first; how it is counted when asked', async () => {
  const { app, $, at, press } = office({ demo: true });
  app._select('companion:demo-buddy-xiaoman');
  app._select(BOARD_ID);
  const heads = () => $('spWork').querySelectorAll('h3').map((h) => h.textContent.replace(/\d+$/, ''));
  app.summary.stuck = [{ e: app.model.entities.get('task:demo-t11'), ms: 25 * MIN }];
  app._renderPanel();
  assert.deepEqual(heads(), ['等你处理', '出错', '可能卡住', '做完', '最忙']);
  assert.deepEqual([$('spFrom').hidden, $('spDays').hidden, $('spStatus').hidden, $('spFields').hidden, $('spAsks').hidden, $('spOpen').hidden, $('sidepanel').dataset.tone], [true, true, true, true, true, true, undefined]);
  assert.ok(!at('.pc-how'));
  await press(at('[data-whole]'));
  assert.match(at('.pc-how').textContent, /^只看办公室现在读到的状态/);
  await press(at('.pc-go', '照片按日期归档'));
  assert.equal(app.selectedId, 'session:demo-s4');
  app.summary = { ...app.summary, waiting: [], errors: [], stuck: [] };
  app._select(BOARD_ID);
  assert.deepEqual(heads(), ['做完', '最忙']);
});

test('the meeting room: whether somebody is in it stands under its name', () => {
  const { app, $ } = office({ demo: true });
  app._select('companion:demo-buddy-apricot');
  app._select(MEET_ID);
  assert.deepEqual([$('spTitle').textContent, $('spSub').textContent, $('spStatus').hidden, $('spWork').hidden, $('spFields').hidden], ['会议室', '空着', true, true, false]);
  assert.ok($('spFields').querySelectorAll('[data-meet]').length > 0);
});
