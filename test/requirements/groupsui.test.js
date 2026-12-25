// Group chats in the page: each one more requirement made by itself, on the hover card, in the details panel, among the cards and on the handle. On
// the cards every conversation of one waits, and is accepted, by itself (more of that: pieces.test.js).
// Driven on the page's real markup (test/helpers/minidom.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { App, reqHoverHtml } from '../../src/app.js';
import { REQ_HEX, REST_MS, reqMemberKey, requirementView } from '../../src/requirements/requirements.js';
import { validateGroups } from '../../src/requirements/groups.js';
import { THEMES } from '../../src/office/palette.js';
import { makeT, hasString } from '../../src/shared/i18n.js';
import { buildModel } from '../../src/office/model.js';
import { crewsOf } from '../../src/office/meeting.js';
import { onlyChoices } from '../../src/office/only.js';
import { openPage, stubRenderer } from '../helpers/minidom.js';

const MIN = 60000;
const zh = makeT('zh-CN');
const en = makeT('en');
const VIOLET = `--req:${REQ_HEX.violet}`;

const BUDDIES = [['b1', '小葵'], ['b2', '木木'], ['b3', '青青'], ['b4', '阿福'], ['b5', '豆苗']];
/** A buddy's conversation in a group chat (host/sessions.js groupLane), listed on the buddy. */
const lane = (id, buddy, title, phase = 'running', ago = MIN) => ({ id, title, phase, kind: 'companionSide', companionId: buddy, groupLane: true, lastActivityAt: Date.now() - ago });

/** A made-up office: five buddies, a project with two tasks, conversations in group chats and the group chats read. */
function snapshot(now, { lanes = [], groups = undefined } = {}) {
  return {
    v: 1,
    observedAt: now,
    companions: { state: 'ok', items: BUDDIES.map(([id, name]) => ({ id, name, home: { isSelf: true, online: true }, interactions: [], status: 'idle', activity: { phase: 'idle', lastActivityAt: now - 20 * MIN } })) },
    projects: {
      state: 'ok',
      items: [{ path: '/code/kite', name: 'kite-tracker', state: 'ok', tasks: [{ id: 'k1', title: '风筝线长度计算', status: 'running', lastActivityAt: now - MIN }, { id: 'k2', title: '尾翼配色', status: 'done', lastActivityAt: now - 3 * MIN }] }],
    },
    sessions: { state: 'ok', items: lanes },
    ...(groups === undefined ? {} : { groups }),
  };
}

/** The office on the page's markup, on demo data or the made-up office. */
function office(page, { lang = 'zh-CN', demo = false, snap = null } = {}) {
  const app = new App({ mode: 'plugin' });
  app.lang = lang;
  app.t = makeT(lang);
  app.canvas = page.$('office');
  app.renderer = Object.assign(stubRenderer(), { drawBrand() {} });
  app.theme = THEMES.light;
  app.kvFetch = null;
  app._savePrefs = async () => {};
  app.sounds = { play() {}, unlock() {} };
  app.prefs.demo = demo;
  app.ops = [];
  const op = app._reqOp.bind(app);
  app._reqOp = (o, applied) => {
    app.ops.push(o);
    return op(o, applied);
  };
  app._bindMenu();
  app._bindTips();
  app._bindReqs();
  if (demo) app._useDemo();
  else app._ingest(snap || snapshot(Date.now()));
  app._renderChrome();
  return app;
}

const ev = (type, extra = {}) => ({ type, pointerType: 'mouse', ...extra });
const key = reqMemberKey;
/** The hover card's parts: [first line, second line or null]. */
const hcParts = (el) => el.querySelectorAll('.hc-req').map((r) => [r.querySelector('.hc-req-text').textContent, r.querySelector('.hc-meta')?.textContent ?? null]);
const reqButton = ($, id) => $('spFields').querySelectorAll('[data-req-for]').find((b) => b.dataset.reqFor === id) || null;
const menuRows = ($) => $('reqMenu').querySelector('.menu-page').children.map((el) => (el.getAttribute('role') === 'separator' ? '—' : [el.getAttribute('role'), el.getAttribute('aria-checked'), el.querySelector('.menu-label').textContent]));
const chatRow = ($, id) => reqButton($, id).closest('li');
const groupCard = ($, id) => $('reqBody').querySelectorAll('.req-card').find((c) => c.dataset.req === id) || null;
const role = (el, name) => el?.querySelectorAll(`[data-role="${name}"]`)[0] || null;
/** What each part of the page has: { review, open, done }. */
const parts = ($) => Object.fromEntries([['review', 'reqReview'], ['open', 'reqList'], ['done', 'reqDoneList']].map(([k, id]) => [k, $(id).children.map((c) => c.dataset.req)]));
const peekRows = ($) => $('wbQuick').querySelectorAll('[data-req-peek]');

// ── The mark ──

test('a group chat\'s mark is two little people on an 11 × 9 grid in its colour, never the square', () => {
  const now = Date.now();
  const model = buildModel(snapshot(now, { lanes: [lane('l1', 'b1', '周末聚餐')] }), { now });
  const view = requirementView([], model.entities, validateGroups({ state: 'ok', items: [{ key: 'ga', name: '风筝群', bots: ['b1'], colleagues: 0 }] }));
  const html = reqHoverHtml(view, model, 'companion:b1', zh, 'zh');
  assert.ok(html.includes('<svg class="req-swatch is-group" viewBox="0 0 11 9" aria-hidden="true" focusable="false">'), 'static markup, hidden from screen readers');
  // The one behind (paler): head 3 × 3 at (6, 0), shoulders 5 × 4 at (5, 4); the one in front: head at
  // (1, 1), shoulders at (0, 5) without their two top corners.
  assert.ok(html.includes('<path opacity="0.55" d="M6 0h3v3H6zM5 4h5v4H5z"/><path d="M1 1h3v3H1zM1 5h3v1h1v3H0V6h1z"/></svg>'));
  const el = openPage().doc.createElement('div');
  el.innerHTML = html;
  const part = el.querySelector('.hc-req');
  assert.deepEqual([part.className, part.getAttribute('style')], ['hc-req is-group', VIOLET]);
  assert.equal(part.querySelector('.hc-req-name').children[0].tagName, 'SVG', 'first in its line, where a requirement has its square');
  assert.equal(part.querySelector('span.req-swatch'), null);
});

// ── The hover card ──

test('the hover card: 「群聊「名字」」, then its other buddies in the office and how many colleagues, each way it can be', () => {
  const now = Date.now();
  const model = buildModel(snapshot(now, { lanes: [lane('l1', 'b1', '周末聚餐')] }), { now });
  const page = openPage();
  const el = page.doc.createElement('div');
  const card = (group, { id = 'companion:b1', t = zh, lang = 'zh' } = {}) => {
    const view = requirementView([], model.entities, validateGroups({ state: 'ok', items: [{ key: 'ga', name: '风筝群', ...group }] }));
    el.innerHTML = reqHoverHtml(view, model, id, t, lang);
    return hcParts(el);
  };
  // Buddies and colleagues; one colleague.
  assert.deepEqual(card({ bots: ['b1', 'b2', 'b3'], colleagues: 2 }), [['群聊「风筝群」', '和 木木、青青 一起，另有 2 位同事']]);
  assert.deepEqual(card({ bots: ['b1', 'b2', 'b3'], colleagues: 1 }), [['群聊「风筝群」', '和 木木、青青 一起，另有 1 位同事']]);
  assert.deepEqual(card({ bots: ['b1', 'b2', 'b3'], colleagues: 2 }, { t: en, lang: 'en' }), [['Group chat “风筝群”', 'With 木木, 青青 and 2 colleagues']]);
  assert.deepEqual(card({ bots: ['b1', 'b2'], colleagues: 1 }, { t: en, lang: 'en' }), [['Group chat “风筝群”', 'With 木木 and 1 colleague']]);
  // Only buddies.
  assert.deepEqual(card({ bots: ['b1', 'b2', 'b3'], colleagues: 0 }), [['群聊「风筝群」', '和 木木、青青 一起']]);
  assert.deepEqual(card({ bots: ['b1', 'b2', 'b3'], colleagues: 0 }, { t: en, lang: 'en' }), [['Group chat “风筝群”', 'With 木木 and 青青']]);
  // Only colleagues.
  assert.deepEqual(card({ bots: ['b1'], colleagues: 3 }), [['群聊「风筝群」', '和 3 位同事一起']]);
  assert.deepEqual(card({ bots: ['b1'], colleagues: 3 }, { t: en, lang: 'en' }), [['Group chat “风筝群”', 'With 3 colleagues']]);
  assert.deepEqual(card({ bots: ['b1'], colleagues: 1 }, { t: en, lang: 'en' }), [['Group chat “风筝群”', 'With 1 colleague']]);
  // Neither: no second line.
  assert.deepEqual(card({ bots: ['b1'], colleagues: 0 }), [['群聊「风筝群」', null]]);
  // More than three others: three by name, then how many in all.
  assert.deepEqual(card({ bots: ['b1', 'b2', 'b3', 'b4', 'b5'], colleagues: 2 }), [['群聊「风筝群」', '和 木木、青青、阿福 等 4 个一起，另有 2 位同事']]);
  assert.deepEqual(card({ bots: ['b1', 'b2', 'b3', 'b4', 'b5'], colleagues: 0 }), [['群聊「风筝群」', '和 木木、青青、阿福 等 4 个一起']]);
  assert.deepEqual(card({ bots: ['b1', 'b2', 'b3', 'b4', 'b5'], colleagues: 2 }, { t: en, lang: 'en' }), [['Group chat “风筝群”', 'With 4 others, including 木木, 青青 and 阿福, and 2 colleagues']]);
  assert.deepEqual(card({ bots: ['b1', 'b2', 'b3', 'b4', 'b5'], colleagues: 1 }, { t: en, lang: 'en' }), [['Group chat “风筝群”', 'With 4 others, including 木木, 青青 and 阿福, and 1 colleague']]);
  // Its buddies not in the office are not named; one in the office with no conversation in it now is, and has the group too when pointed at.
  assert.deepEqual(card({ bots: ['b1', 'b2', 'gone-buddy'], colleagues: 2 }), [['群聊「风筝群」', '和 木木 一起，另有 2 位同事']]);
  assert.deepEqual(card({ bots: ['b1', 'b2', 'b3'], colleagues: 2 }, { id: 'companion:b2' }), [['群聊「风筝群」', '和 小葵、青青 一起，另有 2 位同事']]);
  // Nobody else in it: not for someone outside it, nor for a task.
  assert.deepEqual(card({ bots: ['b1', 'b2'], colleagues: 2 }, { id: 'companion:b3' }), []);
  assert.deepEqual(card({ bots: ['b1', 'b2'], colleagues: 2 }, { id: 'task:k1' }), []);
  // A name with markup in it stays words.
  const view = requirementView([], model.entities, validateGroups({ state: 'ok', items: [{ key: 'ga', name: '<b>群</b>', bots: ['b1'], colleagues: 0 }] }));
  el.innerHTML = reqHoverHtml(view, model, 'companion:b1', zh, 'zh');
  assert.equal(el.querySelector('b'), null);
  assert.equal(el.querySelector('.hc-req-text').textContent, '群聊「<b>群</b>」');
});

test('the hover card: the owner\'s requirements first, then the group chats; two at most, then how many more of which', () => {
  const now = Date.now();
  // 小葵 in three groups, with a conversation in each (named in its title) and three in none of them by name.
  const lanes = [lane('l1', 'b1', '风筝群：放飞时间'), lane('l5', 'b1', '读书群：选书'), lane('l6', 'b1', '跑步群：路线'), lane('l2', 'b1', '一'), lane('l3', 'b1', '二'), lane('l4', 'b1', '三')];
  const model = buildModel(snapshot(now, { lanes }), { now });
  const groups = validateGroups({ state: 'ok', items: [{ key: 'ga', name: '风筝群', bots: ['b1'], colleagues: 0 }, { key: 'gb', name: '读书群', bots: ['b1', 'b2'], colleagues: 1 }, { key: 'gc', name: '跑步群', bots: ['b1'], colleagues: 0 }] });
  const req = (id, name, members) => ({ id, name, color: 'teal', members: members.map(key), createdAt: 1 });
  const el = openPage().doc.createElement('div');
  const card = (list, t = zh, lang = 'zh') => {
    const view = requirementView(list, model.entities, groups);
    el.innerHTML = reqHoverHtml(view, model, 'companion:b1', t, lang);
    return { names: el.querySelectorAll('.hc-req-text').map((x) => x.textContent), more: el.querySelector('.hc-reqs').children.at(-1).className === 'hc-meta' ? el.querySelector('.hc-reqs').children.at(-1).textContent : null, view };
  };
  // Groups only: two of them, then how many more group chats.
  let c = card([]);
  assert.deepEqual(c.names, c.view.groups.slice(0, 2).map((q) => `群聊「${q.name}」`), 'in the groups\' order');
  assert.equal(c.more, '还有 1 个群聊');
  assert.equal(card([], en, 'en').more, '1 more group chat');
  // A requirement of the owner's: first.
  c = card([req('aaaa1111', '一', ['session:l2'])]);
  assert.deepEqual(c.names, ['需求「一」', `群聊「${c.view.groups[0].name}」`]);
  assert.equal(c.more, '还有 2 个群聊');
  assert.equal(card([req('aaaa1111', '一', ['session:l2'])], en, 'en').more, '2 more group chats');
  // Two of the owner's: they take both places; the rest are the groups.
  c = card([req('aaaa1111', '一', ['session:l2']), req('bbbb2222', '二', ['session:l3'])]);
  assert.deepEqual(c.names, ['需求「一」', '需求「二」']);
  assert.equal(c.more, '还有 3 个群聊');
  // Some of both left: counted as either.
  const three = [req('aaaa1111', '一', ['session:l2']), req('bbbb2222', '二', ['session:l3']), req('cccc3333', '三', ['session:l4'])];
  assert.equal(card(three).more, '还有 4 个需求或群聊');
  assert.equal(card(three, en, 'en').more, '4 more requirements or group chats');
  // Only the owner's left.
  const model2 = buildModel(snapshot(now, { lanes: lanes.slice(3) }), { now });
  el.innerHTML = reqHoverHtml(requirementView(three, model2.entities, groups), model2, 'companion:b1', zh, 'zh');
  assert.deepEqual(hcParts(el), [['需求「一」', null], ['需求「二」', null]]);
  assert.equal(el.querySelector('.hc-reqs').children.at(-1).textContent, '还有 1 个需求');
});

test('the hover card on the demo: 阿杏, 小满 and 豆豆 in one group chat with two colleagues; 豆豆 also in a family group', () => {
  const page = openPage();
  const { $ } = page;
  const app = office(page, { demo: true });
  const card = (id) => {
    app._setHover(null);
    app._setHover(id);
    return $('hovercard');
  };
  let c = card('companion:demo-buddy-apricot');
  assert.ok(c.children.at(-1) === c.querySelector('.hc-reqs'), 'the last part');
  // First the requirement of the owner's that was handed to her in that chat.
  assert.deepEqual(hcParts(c).map(([name]) => name), ['需求「宣传视频」', '群聊「活动报名页改版」']);
  assert.equal(hcParts(c)[1][1], '和 小满、豆豆 一起，另有 2 位同事');
  assert.ok(c.querySelector('.hc-req-name svg.req-swatch.is-group'));
  assert.equal(c.querySelectorAll('.hc-req')[1].getAttribute('style'), VIOLET);
  c = card('companion:demo-buddy-doudou');
  const parts = new Map(hcParts(c));
  assert.equal(parts.size, 2);
  assert.equal(parts.get('群聊「活动报名页改版」'), '和 阿杏、小满 一起，另有 2 位同事');
  assert.equal(parts.get('群聊「家庭群」'), '和 3 位同事一起');
  assert.deepEqual(hcParts(c).map(([name]) => name), app.reqView.groups.map((q) => `群聊「${q.name}」`), 'in the window\'s order');
  // A task in a requirement of the owner's: no group chat.
  c = card('task:demo-t3');
  assert.deepEqual(hcParts(c).map(([name]) => name), ['需求「暗色主题上线」']);
  // In English.
  app._switchLang('en');
  c = card('companion:demo-buddy-apricot');
  assert.deepEqual(hcParts(c)[1], ['Group chat “Sign-up page redesign”', 'With Mandy, Bean and 2 colleagues']);
});

// ── The details panel ──

test('the details panel: a chat that goes with its group chat shows the two little people and the group, then 「归到需求…」; its menu has no 「不归需求」', () => {
  const page = openPage();
  const { $, click, doc } = page;
  const app = office(page, { demo: true });
  app._select('companion:demo-buddy-apricot');
  const row = () => chatRow($, 'session:demo-s21');
  let g = row().querySelector('.sp-req');
  assert.deepEqual([g.className, g.getAttribute('style')], ['sp-req is-group', VIOLET]);
  assert.ok(g.querySelector('svg.req-swatch.is-group'));
  assert.equal(g.querySelector('.sp-req-name').textContent, '群聊「活动报名页改版」');
  let b = reqButton($, 'session:demo-s21');
  assert.ok(b.parentNode === g, 'beside the group');
  assert.deepEqual([b.className, b.textContent, b.getAttribute('aria-label'), b.getAttribute('aria-haspopup')], ['secondary is-small sp-req-add', '归到需求…', '把「报名页表单的校验提示」归到需求', 'menu']);
  // Its menu: the owner's requirements and a new one; none checked, and no 「不归需求」, as it is in none.
  click(b);
  assert.equal($('reqMenu').hidden, false);
  assert.equal($('reqMenu').getAttribute('aria-label'), '「报名页表单的校验提示」归到哪个需求');
  assert.deepEqual(menuRows($), [...['构建日志周报', '暗色主题上线', '宣传视频', '订单导出支持筛选'].map((name) => ['menuitemradio', 'false', name]), '—', ['menuitem', null, '＋ 新建需求']]);
  assert.equal(doc.activeElement.dataset.reqPick, 'demologs', 'the first item');
  // Put in one of the owner's it is not with its group any more, whose other conversations stay.
  click($('reqMenu').querySelector('[data-req-pick="demodark"]'));
  assert.deepEqual(app.ops.at(-1), { kind: 'assign', entityId: 'session:demo-s21', id: 'demodark' });
  assert.ok(!app.reqView.laneGroups.has('session:demo-s21'));
  assert.equal(app.reqView.byEntity.get('session:demo-s21').id, 'demodark');
  assert.deepEqual(app.reqView.groups.map((q) => q.id).sort(), ['grp-gdemo1', 'grp-gdemo2']);
  g = row().querySelector('.sp-req');
  assert.deepEqual([g.className, g.querySelector('.sp-req-name').textContent, reqButton($, 'session:demo-s21').textContent], ['sp-req', '暗色主题上线', '更换']);
  assert.equal(g.querySelector('svg'), null, 'its colour square');
  assert.ok(doc.activeElement === reqButton($, 'session:demo-s21'));
  // Now its menu has 「不归需求」, which sends it back to its group.
  click(reqButton($, 'session:demo-s21'));
  assert.deepEqual(menuRows($).at(-1), ['menuitem', null, '不归需求']);
  click($('reqMenu').querySelector('[data-req-act="none"]'));
  assert.deepEqual(app.ops.at(-1), { kind: 'assign', entityId: 'session:demo-s21', id: null });
  assert.deepEqual(app.reqView.laneGroups.get('session:demo-s21').map((q) => q.id), ['grp-gdemo1']);
  assert.equal(row().querySelector('.sp-req-name').textContent, '群聊「活动报名页改版」');
  assert.equal(reqButton($, 'session:demo-s21').textContent, '归到需求…');
  // A new requirement made from its menu takes it out of its group too.
  click(reqButton($, 'session:demo-s21'));
  click($('reqMenu').querySelector('[data-req-act="new"]'));
  page.type('表单');
  page.press('Enter');
  assert.equal(app.ops.at(-1).kind, 'add');
  assert.equal(row().querySelector('.sp-req-name').textContent, '表单');
  // 豆豆's two chats, each with its own group.
  app._select('companion:demo-buddy-doudou');
  assert.equal(chatRow($, 'session:demo-s7').querySelector('.sp-req-name').textContent, '群聊「家庭群」');
  assert.equal(chatRow($, 'session:demo-s23').querySelector('.sp-req-name').textContent, '群聊「活动报名页改版」');
  // In English.
  app._switchLang('en');
  assert.equal(chatRow($, 'session:demo-s7').querySelector('.sp-req-name').textContent, 'Group chat “Family chat”');
  assert.equal(reqButton($, 'session:demo-s7').textContent, 'Add to a requirement…');
});

test('the details panel: a chat that could be in either of its buddy\'s two group chats names the first and how many', () => {
  const page = openPage();
  const { $ } = page;
  const now = Date.now();
  const items = [{ key: 'gb', name: '读书群', bots: ['b1'], colleagues: 1 }, { key: 'ga', name: '风筝群', bots: ['b1', 'b2'], colleagues: 0 }];
  const snap = snapshot(now, { lanes: [lane('l1', 'b1', '核对名额'), lane('l2', 'b1', '风筝群：放飞时间', 'idle')], groups: { state: 'ok', items } });
  const app = office(page, { snap });
  app._select('companion:b1');
  const first = app.reqView.groups[0].name;
  assert.deepEqual(app.reqView.laneGroups.get('session:l1').map((q) => q.key).sort(), ['ga', 'gb'], 'no telling which: both');
  assert.equal(chatRow($, 'session:l1').querySelector('.sp-req-name').textContent, `群聊「${first}」等 2 个群`, 'the first in the window\'s order');
  assert.equal(chatRow($, 'session:l2').querySelector('.sp-req-name').textContent, '群聊「风筝群」', 'its title names one');
  app._switchLang('en');
  assert.equal(chatRow($, 'session:l1').querySelector('.sp-req-name').textContent, `2 group chats, including “${first}”`);
  // An IM chat is no group's.
  const page2 = openPage();
  const app2 = office(page2, { snap: snapshot(now, { lanes: [{ ...lane('l3', 'b1', '私聊'), groupLane: undefined }], groups: { state: 'ok', items } }) });
  app2._select('companion:b1');
  const b = reqButton(page2.$, 'session:l3');
  assert.ok(b.parentNode.tagName === 'LI', 'on its own');
  assert.equal(b.closest('li').querySelector('.sp-req'), null);
});

// ── The window ──

test('a group chat\'s cards, after the owner\'s: one in each part that something of it is in, with the conversations that are, and where they come from', () => {
  const page = openPage();
  const { $, click, press, doc } = page;
  const app = office(page, { demo: true });
  app.bench.open();
  assert.deepEqual([parts($).review, parts($).open], [['demologs', 'grp-gdemo2:review', 'grp-gdemo1:review'], ['demodark', 'demopromo', 'demoexport', 'grp-gdemo1:open']]);
  assert.deepEqual(parts($).done.filter((id) => id.startsWith('grp-')), ['grp-gdemo1:done', 'grp-gdemo2:done'], 'by when something of it was last accepted');
  const card = groupCard($, 'grp-gdemo1:open');
  // The same look in all three: the two little people, the name, where it comes from.
  for (const part of ['review', 'open', 'done']) {
    const one = groupCard($, `grp-gdemo1:${part}`);
    assert.deepEqual([one.className, one.getAttribute('style')], ['req-card is-group', VIOLET]);
    const head = one.querySelector('.req-card-head');
    assert.ok(head.querySelector('svg.req-swatch.is-group'));
    assert.deepEqual([head.querySelector('.req-name').textContent, head.querySelector('.req-from').textContent], ['活动报名页改版', '来自群聊']);
  }
  // The conversations: status dot, title, the buddy or the project and who sent it, the state. One that sent out what is here is not here itself.
  const lines = (part) => groupCard($, `grp-gdemo1:${part}`).querySelectorAll('.req-member').map((m) => ['.req-member-title', '.req-member-where', '.req-state'].map((s) => m.querySelector(s)?.textContent));
  assert.deepEqual(lines('open'), [['报名页表单的校验提示', '阿杏', '在忙'], ['整理设计规范', 'design-tokens · 阿杏派的', '在忙'], ['活动当天的天气提示', 'weather-app · 小满派的', '在忙']]);
  // What waits has 「验收」 at the end of its line, in the place of a state; what is done has there when it was, and a tick for the dot.
  assert.deepEqual(lines('review'), [['活动报名页改版：核对场地名额', '豆豆', undefined], ['同步 Figma 变量', 'design-tokens', undefined]]);
  assert.deepEqual(lines('done').map((x) => x.slice(0, 2)), [['报名表导出成表格', 'weather-app · 小满派的'], ['活动海报的三个尺寸', 'design-tokens · 阿杏派的']]);
  assert.match(lines('done')[0][2], /^(今天|昨天) \d\d:\d\d$/);
  const marks = (part) => groupCard($, `grp-gdemo1:${part}`).querySelectorAll('.req-member').map((m) => m.querySelector('.req-dot, .req-tick').className);
  assert.deepEqual([marks('open'), marks('review'), marks('done')], [Array(3).fill('req-dot running'), ['req-dot done', 'req-dot idle'], ['req-tick', 'req-tick']]);
  // Nothing to write: the cards are made by themselves.
  const roles = (id) => [...new Set(groupCard($, id).querySelectorAll('button, input, [data-role]').map((b) => b.dataset.role))];
  assert.deepEqual(['grp-gdemo1:open', 'grp-gdemo1:review', 'grp-gdemo2:review', 'grp-gdemo1:done'].map(roles), [['menu', 'member', 'open'], ['accept', 'menu', 'member', 'open'], ['menu', 'member', 'open', 'accept'], ['menu', 'member', 'open']]);
  // Who is in it and what this is stands behind the ⋯, under what can be done with it.
  const more = card.querySelector('[data-role="menu"]');
  assert.deepEqual([more.getAttribute('aria-label'), more.getAttribute('aria-haspopup')], ['「活动报名页改版」：更多', 'dialog']);
  const said = (id) => {
    click(role(groupCard($, id), 'menu'));
    const pop = $('reqDialog').querySelector('.wb-pop');
    assert.equal(pop.getAttribute('role'), 'dialog');
    assert.equal(doc.activeElement, pop, 'read out');
    const words = pop.querySelectorAll('p').map((p) => p.textContent);
    const can = pop.querySelectorAll('button').map((x) => x.dataset.role);
    press('Escape');
    assert.equal($('reqDialog').querySelector('.wb-pop'), null);
    return [words, can];
  };
  for (const part of ['review', 'open']) assert.deepEqual(said('grp-gdemo1:' + part), [['阿杏、小满、豆豆，另有 2 位同事', zh('reqs_grpHint')], ['only']]);
  assert.deepEqual(said('grp-gdemo2:review')[0][0], '豆豆，另有 3 位同事');
  assert.deepEqual(said('grp-gdemo1:done')[1], [], 'there is nobody to look at');
  // One of its conversations put in a requirement meanwhile: off the card at once.
  app._reqOp({ kind: 'assign', entityId: 'session:demo-s21', id: 'demopromo' });
  assert.ok(groupCard($, 'grp-gdemo1:open') === card, 'the same card');
  assert.deepEqual(card.querySelectorAll('.req-member-title').map((x) => x.textContent), ['整理设计规范', '活动当天的天气提示']);
  // Closed: nothing of it kept.
  app.bench.close();
  assert.equal($('reqBody').querySelectorAll('.req-card').length, 0);
  // A group that is only there for its work, with none of the buddies: no line on who is in it.
  const alone = snapshot(Date.now(), { groups: { state: 'ok', items: [{ key: 'gz', name: '读书会', bots: [], asked: true }] } });
  alone.projects.items[0].tasks[0].sender = { id: '', title: '', chat: '', companionId: '', group: { key: 'gz', name: '读书会' } };
  app.prefs.demo = false;
  app._ingest(alone);
  app.bench.open();
  assert.deepEqual(said('grp-gz:open')[0].length, 1);
});

test('why no group chat has a card is behind the page\'s ⋯: group chats cannot be read now, no buddy at work in one, or every such conversation in a requirement', () => {
  const now = Date.now();
  const lanes = [lane('l1', 'b1', '表单提示')];
  const items = [{ key: 'ga', name: '风筝群', bots: ['b1', 'b2'], colleagues: 2 }];
  const open = (snap, setup = () => {}, lang) => {
    const page = openPage();
    const app = office(page, { snap, lang });
    setup(app);
    app.bench.open();
    const why = () => {
      page.click(page.$('reqTop').querySelector('[data-role="more"]'));
      const said = page.$('reqDialog').querySelectorAll('.wb-pop .wb-note').map((p) => p.textContent);
      page.press('Escape');
      return said.slice(1, -1); // what the page is stands first, how many there are last
    };
    return { $: page.$, app, why };
  };
  // Cindy gives the plugin its group chats, but is not signed in.
  let { $, app, why } = open(snapshot(now, { lanes, groups: { state: 'unavailable', items: [] } }));
  assert.deepEqual(why(), ['现在读不到群聊：Cindy 还没登录，或者群聊还没准备好。']);
  assert.equal($('reqList').children.length, 0);
  // Not looked at, or read and none of them at work in one.
  for (const groups of [undefined, { state: 'unknown', items: [] }, { state: 'ok', items }]) {
    ({ $, why } = open(snapshot(now, { lanes: groups && groups.state === 'ok' ? [] : lanes, groups })));
    assert.deepEqual(why(), ['最近 6 小时没有伙伴在群里干活。'], JSON.stringify(groups));
    assert.equal($('reqList').children.length, 0);
  }
  // Every conversation in a group chat in one of the owner's requirements.
  ({ $, app, why } = open(snapshot(now, { lanes, groups: { state: 'ok', items } }), (a) => a._reqOp({ kind: 'add', id: 'aaaa1111', name: '表单', members: ['session:l1'], now })));
  assert.deepEqual(why(), ['伙伴在群里的对话都归到需求里了。']);
  // Taken out of it: its group shows up at once, the line goes.
  app._reqOp({ kind: 'assign', entityId: 'session:l1', id: null });
  assert.deepEqual(why(), []);
  assert.deepEqual($('reqList').children.map((c) => c.dataset.req), ['aaaa1111', 'grp-ga:open']);
  // In English.
  ({ why } = open(snapshot(now, { lanes, groups: { state: 'unavailable', items: [] } }), undefined, 'en'));
  assert.deepEqual(why(), ["Group chats can't be read now: Cindy is not signed in, or its group chats are not ready."]);
});

test('the window opened at a group chat (a row of the handle\'s list): its card in sight, focused and standing out a moment', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const page = openPage();
  const { $, doc } = page;
  const app = office(page, { demo: true });
  app.bench.open('reqs', { id: 'grp-gdemo1' });
  const card = groupCard($, 'grp-gdemo1:review'); // what waits for the owner first
  assert.ok(card.classList.contains('is-sought'));
  assert.equal(card.getAttribute('tabindex'), '-1');
  assert.ok(doc.activeElement === card);
  assert.ok(doc.scrolled.includes(card));
  t.mock.timers.tick(1600);
  assert.equal(card.classList.contains('is-sought'), false);
  app.bench.close();
  // An id that is no card's, or not an id at all: the window as usual.
  for (const id of ['grp-gnone', 'grp-G!x', 'grp-gdemo1"]']) {
    app.bench.open('reqs', { id });
    assert.ok(doc.activeElement === $('reqClose'), id);
    app.bench.close();
  }
  // In English: where it comes from.
  app._switchLang('en');
  app.bench.open('reqs', { id: 'grp-gdemo1' });
  assert.equal(groupCard($, 'grp-gdemo1:review').querySelector('.req-from').textContent, 'Group chat');
});

// ── The handle and its list ──

test('the handle counts the group chats too, in progress and waiting; its list has them after the owner\'s, and lights the one pointed at', () => {
  const page = openPage();
  const { $, doc, press } = page;
  const app = office(page, { demo: true });
  const h = $('wbHandle');
  const handle = $('reqHandle');
  assert.equal(handle.getAttribute('aria-label'), '需求，待验收 4 个，进行中 6 个');
  // In progress by what they are, each number behind its mark; then those that wait. Of the group chats every conversation is one.
  assert.deepEqual(handle.querySelectorAll('.wb-n').map((x) => [Boolean(x.querySelector('.req-swatch.is-group')), x.querySelector('em').textContent]), [[false, '3'], [true, '3']]);
  assert.deepEqual(handle.querySelectorAll('i').map((x) => x.textContent), ['4']);
  h.dispatchEvent(ev('pointerenter'));
  const list = $('wbQuick');
  assert.equal(list.hidden, false);
  // What waits comes first, group chats after the owner's in both; one with something in both has one row.
  assert.deepEqual(peekRows($).map((r) => r.dataset.reqPeek), ['demologs', 'grp-gdemo2', 'grp-gdemo1', 'demodark', 'demopromo', 'demoexport']);
  const row = (id) => peekRows($).find((r) => r.dataset.reqPeek === id);
  assert.equal(row('grp-gdemo1').getAttribute('style'), VIOLET);
  assert.ok(row('grp-gdemo1').querySelector('svg.req-swatch.is-group'));
  assert.deepEqual(['grp-gdemo1', 'grp-gdemo2'].map((id) => [row(id).querySelector('.wb-name').textContent, row(id).querySelector('small').className, row(id).querySelector('small').textContent, row(id).getAttribute('aria-label')]), [
    ['活动报名页改版', 'wb-hot', '待验收 2', '群聊「活动报名页改版」：待验收 2。点开看这个群'],
    ['家庭群', 'wb-hot', '待验收 1', '群聊「家庭群」：待验收 1。点开看这个群'],
  ]);
  // Pointed at or focused: that group lit (office/render.js finds it by its id).
  row('grp-gdemo1').dispatchEvent(ev('pointerover'));
  assert.equal(app.renderer.lastState.reqPreview, 'grp-gdemo1');
  row('grp-gdemo2').dispatchEvent({ type: 'focusin' });
  assert.equal(app.renderer.lastState.reqPreview, 'grp-gdemo2');
  row('demodark').dispatchEvent(ev('pointerover'));
  assert.equal(app.renderer.lastState.reqPreview, 'demodark');
  // The keyboard goes through them all, the group rows included.
  app.bench.handle.hide(false);
  $('reqHandle').focus();
  press('ArrowDown');
  assert.ok(doc.activeElement === peekRows($)[0]);
  press('ArrowDown');
  assert.ok(doc.activeElement === row('grp-gdemo2'));
  assert.equal(app.renderer.lastState.reqPreview, 'grp-gdemo2');
  // Clicked: the window at that group's card.
  row('grp-gdemo2').click();
  assert.equal(app.bench.size, 'dock');
  assert.deepEqual([list.hidden, h.hidden], [true, true]);
  assert.ok(groupCard($, 'grp-gdemo2:review').classList.contains('is-sought'));
  assert.ok(doc.activeElement === groupCard($, 'grp-gdemo2:review'));
  app.bench.close();
  // With nothing of it waiting: what goes on there, a conversation and two tasks sent from the group.
  app._reqOp({ kind: 'accept', ids: app.reqView.pieces.get('grp-gdemo1').filter((p) => p.state === 'review').map((p) => p.id), now: Date.now() });
  h.dispatchEvent(ev('pointerenter'));
  assert.equal(row('grp-gdemo1').getAttribute('aria-label'), '群聊「活动报名页改版」：在忙 3。点开看这个群');
  app.bench.handle.hide(false);
  // In English, the states separated as English separates them.
  app._switchLang('en');
  h.dispatchEvent(ev('pointerenter'));
  assert.equal(row('grp-gdemo1').getAttribute('aria-label'), 'Group chat “Sign-up page redesign”: Busy 3. Open it');
  assert.equal(row('demodark').getAttribute('aria-label'), 'Dark theme launch: Busy 1, Need you 1. Open it');
});

test('group chats alone: the handle counts and lists them, one that failed as what it is; without any it stays, with nothing to count', () => {
  const page = openPage();
  const { $, doc } = page;
  const items = [{ key: 'ga', name: '风筝群', bots: ['b1'], colleagues: 0 }];
  const app = office(page, { snap: snapshot(Date.now(), { lanes: [lane('l1', 'b1', '表单提示', 'errored')], groups: { state: 'ok', items } }) });
  const h = $('wbHandle');
  assert.deepEqual([h.hidden, $('reqHandle').getAttribute('aria-label')], [false, '需求，进行中 1 个']);
  h.dispatchEvent(ev('pointerenter'));
  assert.deepEqual(peekRows($).map((r) => r.getAttribute('aria-label')), ['群聊「风筝群」：出错 1。点开看这个群']);
  peekRows($)[0].click();
  assert.ok(doc.activeElement === groupCard($, 'grp-ga:open'));
  app.bench.close();
  app._ingest(snapshot(Date.now(), { lanes: [lane('l1', 'b1', '表单提示', 'errored')], groups: { state: 'ok', items: [] } }));
  assert.deepEqual([h.hidden, $('reqHandle').getAttribute('aria-label'), $('reqHandle').querySelectorAll('em, i').length], [false, '需求，进行中 0 个', 0]);
});

// ── Over, and accepted ──

const T0 = Date.parse('2026-09-15T11:40:00');
/** Three buddies in three group chats: in 风筝群 the last word was said a minute ago, with a task sent from it, 读书群 is at work, 跑步群 failed long ago. */
function three(now = Date.now(), over = {}) {
  const g = (key, name, ...bots) => ({ key, name, bots, colleagues: 0 });
  const snap = snapshot(now, {
    lanes: [lane('l1', 'b1', '风筝群', 'finished', MIN), lane('l2', 'b2', '读书群'), lane('l3', 'b3', '跑步群', 'errored', 300 * MIN)].map((x) => ({ ...x, ...over[x.id] })),
    groups: { state: 'ok', items: [g('ga', '风筝群', 'b1', 'b2'), g('gb', '读书群', 'b2'), g('gc', '跑步群', 'b3')] },
  });
  snap.projects.items[0].tasks[1] = { ...snap.projects.items[0].tasks[1], lastActivityAt: now - 40 * MIN, sender: { id: 'l1', title: '群聊·小葵 · 风筝群', chat: 'group', companionId: 'b1' } };
  return snap;
}

test('once all of a group chat is accepted it is out of the office: no mark, no meeting, nothing to look at alone; back with something new', (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: T0 });
  const page = openPage();
  const { $, click } = page;
  const app = office(page, { snap: three() });
  const crews = () => crewsOf(app.model, app.reqView).filter((c) => c.kind === 'group').map((c) => c.title);
  const choices = () => onlyChoices('companion:b1', app.model, app.reqView).filter((c) => c.kind === 'req').map((c) => c.id);
  const hover = (id) => {
    app._setHover(null);
    app._setHover(id);
    return hcParts($('hovercard')).map(([name]) => name);
  };
  const seen = () => [crews(), choices(), hover('companion:b1')];
  const there = [['风筝群'], ['grp-ga'], ['群聊「风筝群」']];
  app.bench.open();
  // The task that was sent from the chat waits; the chat itself, where the last word was a minute ago, is no other thing to accept.
  assert.deepEqual([parts($), seen()], [{ review: ['grp-ga:review'], open: ['grp-gb:open', 'grp-gc:open'], done: [] }, there]);
  click(role(groupCard($, 'grp-ga:review'), 'accept'));
  assert.deepEqual([parts($), seen()], [{ review: [], open: ['grp-gb:open', 'grp-gc:open'], done: ['grp-ga:done'] }, [[], [], []]]);
  assert.deepEqual(hover('task:k2'), ['群聊「风筝群」'], 'what was sent from it still says so');
  // A word in the chat: in progress again, and it waits when that has rested.
  app._ingest(three(Date.now(), { l1: { lastActivityAt: Date.now() + 1 } }));
  assert.deepEqual([parts($), seen()], [{ review: [], open: ['grp-gb:open', 'grp-gc:open', 'grp-ga:open'], done: ['grp-ga:done'] }, there]);
  t.mock.timers.tick(REST_MS + 1);
  app._frame();
  assert.deepEqual(parts($).review, ['grp-ga:review']);
  // With only done ones left there is no word on why there is no group chat.
  for (const id of ['l1', 'l2', 'l3']) app.snapshot.sessions.items = app.snapshot.sessions.items.filter((x) => x.id !== id);
  app._ingest(app.snapshot);
  assert.deepEqual([parts($), $('reqEmpty').hidden], [{ review: [], open: [], done: ['grp-ga:done'] }, true]);
  click($('reqTop').querySelector('[data-role="more"]'));
  assert.equal($('reqDialog').querySelectorAll('.wb-pop .wb-note').length, 2);
});

// ── Words ──

test('every word of it in both languages', () => {
  const keys = ['reqs_grpHc', 'reqs_grpHcWith', 'reqs_grpHcWith_one', 'reqs_grpHcWithMore', 'reqs_grpHcWithMore_one', 'reqs_grpHcColleagues', 'reqs_grpHcColleagues_one', 'reqs_grpHcMore', 'reqs_grpHcMore_one',
    'reqs_grpHcMoreBoth', 'reqs_grpHcMoreBoth_one', 'reqs_grpLaneMore', 'reqs_grpHint', 'reqs_grpUnavailable', 'reqs_grpNone', 'reqs_grpAllIn', 'reqs_from', 'reqs_grpMeta', 'reqs_grpMeta_one',
    'reqs_grpPeekRow', 'reqs_backGroup', 'reqs_backLabel', 'reqs_acceptThese', 'reqs_acceptTheseLabel', 'reqs_peekWaits', 'reqs_saidOn', 'reqs_finishLabel'];
  for (const lang of ['zh-CN', 'en']) for (const k of keys) assert.ok(hasString(lang, k), `${lang} ${k}`);
  assert.deepEqual(['reqs_grpHc', 'reqs_grpHcWith', 'reqs_grpHcColleagues', 'reqs_grpNone', 'reqs_from'].map((k) => zh(k, { name: 'A', names: 'B', n: 2 })),
    ['群聊「A」', '和 B 一起，另有 2 位同事', '和 2 位同事一起', '最近 6 小时没有伙伴在群里干活。', '来自群聊']);
  assert.deepEqual(['reqs_grpHc', 'reqs_grpHcWith', 'reqs_grpHcColleagues', 'reqs_backGroup'].map((k) => en(k, { name: 'A', names: 'B', n: 2 })),
    ['Group chat “A”', 'With B and 2 colleagues', 'With 2 colleagues', 'Back to To review']);
  assert.equal(en('reqs_grpHcColleagues_one', { n: 1 }), 'With 1 colleague');
});
