// Group chats in the page: each one more requirement made by itself, on the hover card, in the details panel, among the cards, on the handle, and
// among the finished ones once everything in it is done.
// Driven on the page's real markup (test/helpers/minidom.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { App, reqHoverHtml } from '../../src/app.js';
import { REQ_HEX, reqMemberKey, requirementView } from '../../src/requirements/requirements.js';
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
const groupCard = ($, id) => $('reqList').querySelectorAll('.req-card').find((c) => c.dataset.req === id) || null;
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
  assert.deepEqual(hcParts(c), [['群聊「活动报名页改版」', '和 小满、豆豆 一起，另有 2 位同事']]);
  assert.ok(c.querySelector('.hc-req-name svg.req-swatch.is-group'));
  assert.equal(c.querySelector('.hc-req').getAttribute('style'), VIOLET);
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
  assert.deepEqual(hcParts(c), [['Group chat “Sign-up page redesign”', 'With Mandy, Bean and 2 colleagues']]);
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
  assert.deepEqual(menuRows($), [['menuitemradio', 'false', '暗色主题上线'], ['menuitemradio', 'false', '宣传视频'], '—', ['menuitem', null, '＋ 新建需求']]);
  assert.equal(doc.activeElement.dataset.reqPick, 'demodark', 'the first item');
  // Put in one of the owner's it is not with its group any more, whose other conversations stay.
  click($('reqMenu').querySelector('[data-req-pick="demodark"]'));
  assert.deepEqual(app.ops, [{ kind: 'assign', entityId: 'session:demo-s21', id: 'demodark' }]);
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

test('a group chat has a read-only card after the owner\'s: its conversations, where it comes from, and behind its ⋯ who is in it and what this is', () => {
  const page = openPage();
  const { $, click, press, doc } = page;
  const app = office(page, { demo: true });
  app.bench.open();
  // After the owner's cards, in the groups' order.
  assert.deepEqual($('reqList').children.map((c) => c.dataset.req), ['demodark', 'demopromo', ...app.reqView.groups.map((q) => q.id)]);
  const card = groupCard($, 'grp-gdemo1');
  assert.deepEqual([card.className, card.getAttribute('style')], ['req-card is-group', VIOLET]);
  // Its first line: the two little people, the name, where it comes from.
  const head = card.querySelector('.req-card-head');
  assert.ok(head.querySelector('svg.req-swatch.is-group'));
  assert.deepEqual([head.querySelector('.req-name').textContent, head.querySelector('.req-from').textContent], ['活动报名页改版', '来自群聊']);
  // Its conversations: status dot, title, the buddy, the state.
  const members = card.querySelectorAll('.req-member');
  assert.deepEqual(members.map((m) => ['.req-member-title', '.req-member-where', '.req-state'].map((s) => m.querySelector(s).textContent)),
    [['报名页表单的校验提示', '阿杏', '在忙'], ['统计报名转化率', '小满', '做完'], ['活动报名页改版：核对场地名额', '豆豆', '做完'],
      // And the tasks sent from them, or by the group itself, with their project.
      ['整理设计规范', 'design-tokens', '在忙'], ['同步 Figma 变量', 'design-tokens', '安静'], ['活动当天的天气提示', 'weather-app', '在忙']]);
  assert.deepEqual(members.map((m) => m.querySelector('.req-dot').className), ['req-dot running', 'req-dot done', 'req-dot done', 'req-dot running', 'req-dot idle', 'req-dot running']);
  // Only to look at: nothing to change in it.
  assert.deepEqual([...new Set(card.querySelectorAll('button, input, [data-role]').map((b) => b.dataset.role))], ['menu', 'desk', 'open']);
  // Who is in it and what this is stands behind the ⋯.
  const more = head.querySelector('[data-role="menu"]');
  assert.deepEqual([more.getAttribute('aria-label'), more.getAttribute('aria-haspopup')], ['「活动报名页改版」：更多', 'dialog']);
  const said = (id) => {
    click(groupCard($, id).querySelector('[data-role="menu"]'));
    const pop = $('reqDialog').querySelector('.wb-pop');
    assert.equal(pop.getAttribute('role'), 'dialog');
    assert.equal(doc.activeElement, pop, 'read out');
    const words = pop.querySelectorAll('p').map((p) => p.textContent);
    press('Escape');
    assert.equal($('reqDialog').querySelector('.wb-pop'), null);
    return words;
  };
  assert.deepEqual(said('grp-gdemo1'), ['阿杏、小满、豆豆，另有 2 位同事', '伙伴在群里的对话和从群里派出去的任务，没归到哪个需求的，按群自动归在这里；都做完半小时后自动收进「已完成」，出错和等你的会留着。要改里面有谁，就归到需求里。']);
  assert.equal(said('grp-gdemo2')[0], '豆豆，另有 3 位同事');
  // Its conversation put in a requirement meanwhile: off the card at once; all of them: no card.
  app._reqOp({ kind: 'assign', entityId: 'session:demo-s22', id: 'demopromo' });
  assert.ok(groupCard($, 'grp-gdemo1') === card, 'the same card');
  assert.deepEqual(card.querySelectorAll('.req-member-title').map((x) => x.textContent), ['报名页表单的校验提示', '活动报名页改版：核对场地名额', '整理设计规范', '同步 Figma 变量', '活动当天的天气提示'], 'what was sent from it stays with the group');
  app._reqOp({ kind: 'assign', entityId: 'session:demo-s7', id: 'demopromo' });
  assert.equal(groupCard($, 'grp-gdemo2'), null);
  assert.deepEqual($('reqList').children.map((c) => c.dataset.req), ['demodark', 'demopromo', 'grp-gdemo1']);
  // Closed: nothing of it kept.
  app.bench.close();
  assert.equal($('reqList').children.length, 0);
  // A group that is only there for its work, with none of the buddies: no line on who is in it.
  const alone = snapshot(Date.now(), { groups: { state: 'ok', items: [{ key: 'gz', name: '读书会', bots: [], asked: true }] } });
  alone.projects.items[0].tasks[0].sender = { id: '', title: '', chat: '', companionId: '', group: { key: 'gz', name: '读书会' } };
  app.prefs.demo = false;
  app._ingest(alone);
  app.bench.open();
  assert.deepEqual(said('grp-gz').length, 1);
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
  ({ $, app, why } = open(snapshot(now, { lanes, groups: { state: 'ok', items } }), (a) => a._reqOp({ kind: 'add', id: 'aaaa1111', name: '表单', members: ['session:l1'], now: 1 })));
  assert.deepEqual(why(), ['伙伴在群里的对话都归到需求里了。']);
  // Taken out of it: its group shows up at once, the line goes.
  app._reqOp({ kind: 'assign', entityId: 'session:l1', id: null });
  assert.deepEqual(why(), []);
  assert.deepEqual($('reqList').children.map((c) => c.dataset.req), ['aaaa1111', 'grp-ga']);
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
  const card = groupCard($, 'grp-gdemo1');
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
  assert.equal(groupCard($, 'grp-gdemo1').querySelector('.req-from').textContent, 'From a group chat');
});

// ── The handle and its list ──

test('the handle counts the group chats too: the owner\'s squares first, then the two little people; there with group chats alone', () => {
  const page = openPage();
  const { $ } = page;
  const app = office(page, { demo: true });
  const h = $('wbHandle');
  const label = (p = page) => p.$('reqHandle').getAttribute('aria-label');
  assert.equal(h.hidden, false);
  assert.equal(label(), '需求，4 个，其中 2 个来自群聊');
  const marks = h.querySelector('.wb-marks').children;
  assert.deepEqual(marks.map((d) => [d.tagName, d.getAttribute('class'), d.getAttribute('style')]), [
    ['SPAN', 'req-swatch', `--req:${REQ_HEX.teal}`],
    ['SPAN', 'req-swatch', `--req:${REQ_HEX.rose}`],
    ['SVG', 'req-swatch is-group', VIOLET],
    ['SVG', 'req-swatch is-group', VIOLET],
  ]);
  assert.equal(h.querySelector('em').textContent, '4');
  // Four marks at most.
  app._reqOp({ kind: 'add', id: 'more0001', name: '多', now: 1 });
  assert.equal(label(), '需求，5 个，其中 2 个来自群聊');
  assert.deepEqual(h.querySelector('.wb-marks').children.map((d) => d.tagName), ['SPAN', 'SPAN', 'SPAN', 'SVG']);
  // Not while arranging, nor while the window is open.
  app._setArrange(true);
  assert.equal(h.hidden, true);
  app._setArrange(false);
  app.bench.open();
  assert.equal(h.hidden, true);
  app.bench.close();
  assert.equal(h.hidden, false);
  // In English.
  app._switchLang('en');
  assert.equal(label(), 'Requirements: 5, 2 from group chats');
  // Group chats alone: there, and gone with them; not while arranging either.
  const page2 = openPage();
  const now = Date.now();
  const app2 = office(page2, { snap: snapshot(now, { lanes: [lane('l1', 'b1', '表单提示')], groups: { state: 'ok', items: [{ key: 'ga', name: '风筝群', bots: ['b1'], colleagues: 0 }] } }) });
  const h2 = page2.$('wbHandle');
  assert.equal(h2.hidden, false);
  assert.equal(label(page2), '需求，1 个，其中 1 个来自群聊');
  assert.deepEqual(h2.querySelector('.wb-marks').children.map((d) => d.getAttribute('class')), ['req-swatch is-group']);
  app2._setArrange(true);
  assert.equal(h2.hidden, true);
  app2._setArrange(false);
  assert.equal(h2.hidden, false);
  app2._ingest(snapshot(now, { lanes: [lane('l1', 'b1', '表单提示')], groups: { state: 'ok', items: [] } }));
  assert.equal(h2.hidden, true);
});

test('the handle\'s list: the owner\'s rows, then a row per group chat; pointed at or focused it lights that group; clicked, the window at its card', () => {
  const page = openPage();
  const { $, doc, press } = page;
  const app = office(page, { demo: true });
  const h = $('wbHandle');
  h.dispatchEvent(ev('pointerenter'));
  const list = $('wbQuick');
  assert.equal(list.hidden, false);
  assert.equal(list.querySelector('h4 span').textContent, '4');
  const groups = app.reqView.groups.map((q) => q.id);
  assert.deepEqual(peekRows($).map((r) => r.dataset.reqPeek), ['demodark', 'demopromo', ...groups]);
  const row = peekRows($).find((r) => r.dataset.reqPeek === 'grp-gdemo1');
  assert.equal(row.getAttribute('style'), VIOLET);
  assert.ok(row.querySelector('svg.req-swatch.is-group'));
  assert.equal(row.querySelector('.wb-name').textContent, '活动报名页改版');
  assert.deepEqual(row.querySelectorAll('.wb-dot').map((x) => [x.querySelector('.req-dot').className, x.textContent]), [['req-dot running', '3']], 'a conversation and two tasks sent from the group');
  assert.equal(row.getAttribute('aria-label'), '群聊「活动报名页改版」：在忙 3。点开看这个群');
  const family = peekRows($).find((r) => r.dataset.reqPeek === 'grp-gdemo2');
  assert.equal(family.querySelector('small').textContent, '都做完了');
  assert.equal(family.getAttribute('aria-label'), '群聊「家庭群」：都做完了。点开看这个群');
  // Pointed at or focused: that group lit (office/render.js finds it by its id).
  row.dispatchEvent(ev('pointerover'));
  assert.equal(app.renderer.lastState.reqPreview, 'grp-gdemo1');
  family.dispatchEvent({ type: 'focusin' });
  assert.equal(app.renderer.lastState.reqPreview, 'grp-gdemo2');
  peekRows($)[0].dispatchEvent(ev('pointerover'));
  assert.equal(app.renderer.lastState.reqPreview, 'demodark');
  // The keyboard goes through them all, the group rows included.
  app.bench.handle.hide(false);
  $('reqHandle').focus();
  press('ArrowUp');
  assert.ok(doc.activeElement === list.querySelector('[data-peek-all]'));
  for (let i = 0; i < 3; i++) press('ArrowUp');
  assert.ok(doc.activeElement === peekRows($).at(-1), 'the last group chat');
  assert.equal(app.renderer.lastState.reqPreview, groups.at(-1));
  press('ArrowUp');
  assert.ok(doc.activeElement === peekRows($)[2]);
  // Clicked: the window at that group's card.
  peekRows($).find((r) => r.dataset.reqPeek === 'grp-gdemo1').click();
  assert.equal(app.bench.size, 'dock');
  assert.equal(list.hidden, true);
  assert.equal(h.hidden, true);
  const card = groupCard($, 'grp-gdemo1');
  assert.ok(card.classList.contains('is-sought'));
  assert.ok(doc.activeElement === card);
  app.bench.close();
  // In English, the states separated as English separates them.
  app._switchLang('en');
  h.dispatchEvent(ev('pointerenter'));
  assert.equal(peekRows($).find((r) => r.dataset.reqPeek === 'grp-gdemo1').getAttribute('aria-label'), 'Group chat “Sign-up page redesign”: Busy 3. Open it');
  assert.equal(peekRows($)[0].getAttribute('aria-label'), 'Dark theme launch: Busy 1, Need you 1. Open it');
  // Group chats alone: their rows.
  const page2 = openPage();
  const app2 = office(page2, { snap: snapshot(Date.now(), { lanes: [lane('l1', 'b1', '表单提示', 'errored')], groups: { state: 'ok', items: [{ key: 'ga', name: '风筝群', bots: ['b1'], colleagues: 0 }] } }) });
  page2.$('wbHandle').dispatchEvent(ev('pointerenter'));
  assert.equal(page2.$('wbQuick').querySelector('h4 span').textContent, '1');
  assert.deepEqual(peekRows(page2.$).map((r) => r.getAttribute('aria-label')), ['群聊「风筝群」：出错 1。点开看这个群']);
  peekRows(page2.$)[0].click();
  assert.equal(app2.bench.size, 'dock');
  assert.ok(page2.doc.activeElement === groupCard(page2.$, 'grp-ga'));
});

// ── Finished ──

const T0 = Date.parse('2026-09-15T11:40:00');
const tabs = ($) => $('reqTop').querySelectorAll('[data-role="tab"]').map((b) => b.textContent);
const toTab = ({ $, click }, which) => click($('reqTop').querySelectorAll('[data-role="tab"]').find((b) => b.dataset.tab === which));
const role = (el, name) => el?.querySelectorAll(`[data-role="${name}"]`)[0] || null;
const doneRow = ($, id) => $('reqDoneList').querySelectorAll('.req-done-row').find((r) => r.dataset.req === id) || null;
/** Three buddies in three group chats: 风筝群 done ten minutes ago, with a task sent from it, 读书群 at work, 跑步群 failed long ago. */
function three(now = Date.now(), over = {}) {
  const g = (key, name, ...bots) => ({ key, name, bots, colleagues: 0 });
  const snap = snapshot(now, {
    lanes: [lane('l1', 'b1', '风筝群', 'finished', 10 * MIN), lane('l2', 'b2', '读书群'), lane('l3', 'b3', '跑步群', 'errored', 300 * MIN)].map((x) => ({ ...x, ...over[x.id] })),
    groups: { state: 'ok', items: [g('ga', '风筝群', 'b1', 'b2'), g('gb', '读书群', 'b2'), g('gc', '跑步群', 'b3')] },
  });
  snap.projects.items[0].tasks[1] = { ...snap.projects.items[0].tasks[1], lastActivityAt: now - 40 * MIN, sender: { id: 'l1', title: '群聊·小葵 · 风筝群', chat: 'group', companionId: 'b1' } };
  return snap;
}

test('everything in a group chat done: its card says when it goes, and then it is among the finished ones, without a new snapshot and everywhere; back with something new', (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: T0 });
  const page = openPage();
  const { $ } = page;
  const app = office(page, { snap: three() });
  const crews = () => crewsOf(app.model, app.reqView).filter((c) => c.kind === 'group').map((c) => c.title);
  const choices = () => onlyChoices('companion:b1', app.model, app.reqView).filter((c) => c.kind === 'req').map((c) => c.id);
  const hover = (id) => {
    app._setHover(null);
    app._setHover(id);
    return hcParts($('hovercard')).map(([name]) => name);
  };
  const count = () => $('reqHandle').querySelector('em')?.textContent;
  assert.deepEqual([count(), crews(), choices(), hover('companion:b1')], ['3', ['风筝群'], ['grp-ga'], ['群聊「风筝群」']]);
  app.bench.open();
  const hint = (id) => groupCard($, id)?.querySelector('.req-done-hint');
  assert.equal(hint('grp-ga').querySelector('.req-done-hint-text').textContent, '都做完了，12:00 收进「已完成」');
  assert.deepEqual([hint('grp-gb'), hint('grp-gc')], [null, null], 'at work, failed');
  // On a computer that is off, and nobody knows since when: no time to give.
  app._ingest(three(T0, { l2: { status: 'offline', lastActivityAt: undefined } }));
  assert.deepEqual([groupCard($, 'grp-gb').querySelector('.req-dot').className, hint('grp-gb')], ['req-dot offline', null]);
  app._ingest(three());
  assert.deepEqual(tabs($), ['进行中 3', '已完成 0']);
  t.mock.timers.tick(20 * MIN - 1);
  app._frame();
  assert.ok(groupCard($, 'grp-ga'));
  t.mock.timers.tick(1);
  app._frame();
  assert.equal(groupCard($, 'grp-ga'), null);
  assert.ok(groupCard($, 'grp-gb') && groupCard($, 'grp-gc'), 'what goes on or failed stays');
  assert.deepEqual(tabs($), ['进行中 2', '已完成 1']);
  app.bench.close();
  assert.deepEqual([count(), crews(), choices(), hover('companion:b1')], ['2', [], [], []]);
  assert.deepEqual(hover('task:k2'), ['群聊「风筝群」'], 'what was sent from it still says so');
  // A word in it, though nobody is at work yet: in progress again.
  app._ingest(three(Date.now(), { l1: { lastActivityAt: Date.now() } }));
  app.bench.open();
  assert.equal(hint('grp-ga').querySelector('.req-done-hint-text').textContent, '都做完了，12:30 收进「已完成」');
  assert.deepEqual(tabs($), ['进行中 3', '已完成 0']);
  // In English.
  app._switchLang('en');
  assert.equal(hint('grp-ga').querySelector('.req-done-hint-text').textContent, 'All done; moves to Done at 12:30');
});

test('a finished group chat\'s row, by time among the owner\'s: since when and how many; pressed, its conversations, to go to or open', (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: T0 });
  const page = openPage();
  const { $, click, doc } = page;
  const app = office(page, { snap: three(T0, { l1: { lastActivityAt: T0 - 31 * MIN } }) });
  for (const [id, name, ago] of [['aaaa1111', '较早的', 90], ['bbbb2222', '较晚的', 5]]) {
    app._reqOp({ kind: 'add', id, name, now: T0 - 100 * MIN });
    app._reqOp({ kind: 'finish', id, now: T0 - ago * MIN });
  }
  app.bench.open();
  toTab(page, 'done');
  assert.deepEqual($('reqDoneList').children.map((r) => r.dataset.req), ['bbbb2222', 'grp-ga', 'aaaa1111']);
  const row = () => doneRow($, 'grp-ga');
  const show = () => role(row(), 'show');
  assert.deepEqual([row().className, row().getAttribute('style')], ['req-done-row is-group', VIOLET]);
  assert.ok(row().querySelector('svg.req-swatch.is-group'));
  assert.deepEqual([show().querySelector('.req-name').textContent, show().querySelector('.req-muted').textContent], ['风筝群 ✓', '完成于今天 11:09 · 来自群聊 · 2 个会话']);
  assert.deepEqual(row().querySelectorAll('button').map((b) => b.dataset.role), ['show'], 'nothing to delete, nothing to take back');
  assert.equal(show().getAttribute('aria-expanded'), 'false');
  // Pressed: its conversations, as on a card.
  click(show());
  assert.deepEqual([show().getAttribute('aria-expanded'), doc.activeElement === show()], ['true', true]);
  assert.deepEqual(row().querySelectorAll('.req-member').map((m) => ['.req-member-title', '.req-member-where', '.req-state'].map((s) => m.querySelector(s).textContent)), [['风筝群', '小葵', '做完'], ['尾翼配色', 'kite-tracker', '做完']]);
  assert.deepEqual([...new Set(row().querySelectorAll('.req-members button').map((b) => b.dataset.role))], ['desk', 'open']);
  const opened = [];
  app._openInCindy = (target) => opened.push(target.sessionId);
  click(row().querySelectorAll('[data-role="open"]')[0]);
  assert.deepEqual(opened, ['l1']);
  // Pointed at beside the office, its desks light up; the owner's finished ones have none.
  row().dispatchEvent(ev('pointerover'));
  assert.equal(app.renderer.lastState.reqPreview, 'grp-ga');
  doneRow($, 'aaaa1111').dispatchEvent(ev('pointerover'));
  assert.ok(!app.renderer.lastState.reqPreview);
  // A new snapshot leaves it open; pressed again, it closes.
  app._ingest(three(T0, { l1: { lastActivityAt: T0 - 31 * MIN } }));
  assert.equal(row().querySelectorAll('.req-member').length, 2);
  click(show());
  assert.equal(row().querySelector('.req-members'), null);
  // The next one the focus goes to after 「恢复」 may be a group chat's.
  click(role(doneRow($, 'bbbb2222'), 'reopen'));
  assert.ok(doc.activeElement === show());
});

test('a group chat put away by hand, from its card or its ⋯, is among the finished ones at once: 「撤销」, or 「恢复」 there, brings it back', (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: T0 });
  const page = openPage();
  const { $, click, doc, press } = page;
  // The other computer's clock is a little ahead: its last word is from the future.
  const app = office(page, { snap: three(T0, { l1: { lastActivityAt: T0 + 5000 } }) });
  app.bench.open();
  const go = role(groupCard($, 'grp-ga').querySelector('.req-done-hint'), 'finish');
  assert.deepEqual([go.textContent, go.getAttribute('aria-label')], ['现在收', '完成「风筝群」，放进「已完成」']);
  click(go);
  assert.deepEqual(app.ops, [{ kind: 'finish', id: 'grp-ga', now: T0 + 5000 }]);
  assert.equal(groupCard($, 'grp-ga'), null);
  assert.deepEqual([$('reqUndo').querySelector('.req-undo-text').textContent, $('reqNote').textContent], ['「风筝群」已完成', '「风筝群」已完成，放进了「已完成」']);
  assert.deepEqual(tabs($), ['进行中 2', '已完成 1']);
  click(role($('reqUndo'), 'undo'));
  assert.ok(doc.activeElement === role(groupCard($, 'grp-ga'), 'finish'));
  assert.deepEqual([$('reqUndo').hidden, app.reqs], [true, []]);
  // From the ⋯: also one that failed, which would stay; not one somebody works on.
  const menu = (id) => {
    click(role(groupCard($, id), 'menu'));
    return $('reqDialog').querySelector('.wb-pop').querySelectorAll('button').map((b) => b.dataset.role);
  };
  assert.deepEqual(menu('grp-gb'), ['only']);
  press('Escape');
  assert.deepEqual(menu('grp-gc'), ['only', 'finish']);
  click(role($('reqDialog').querySelector('.wb-pop'), 'finish'));
  assert.equal($('reqDialog').querySelector('.wb-pop'), null);
  assert.equal(groupCard($, 'grp-gc'), null);
  assert.ok(doc.activeElement === role($('reqUndo'), 'undo'));
  // Taken back where it is now.
  toTab(page, 'done');
  const again = role(doneRow($, 'grp-gc'), 'reopen');
  assert.deepEqual([again.textContent, again.getAttribute('aria-label')], ['恢复', '恢复「跑步群」，放回「进行中」']);
  click(again);
  assert.equal(doneRow($, 'grp-gc'), null);
  toTab(page, 'open');
  assert.ok(groupCard($, 'grp-gc'));
  // Undone, one that has no such line has the focus on its ⋯.
  menu('grp-gc');
  click(role($('reqDialog').querySelector('.wb-pop'), 'finish'));
  click(role($('reqUndo'), 'undo'));
  assert.ok(doc.activeElement === role(groupCard($, 'grp-gc'), 'menu'));
});

test('nothing in progress, or nothing that is searched for: the way to what the finished ones have of it', (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: T0 });
  const page = openPage();
  const { $, click } = page;
  const app = office(page, { snap: three(T0, { l1: { lastActivityAt: T0 - 31 * MIN } }) });
  app.bench.open();
  const empty = () => [$('reqEmpty').hidden, $('reqEmpty').textContent];
  assert.deepEqual(empty(), [true, '']);
  // By a conversation of its own, or by where that is.
  for (const word of ['尾翼', 'kite-tr', '小葵']) {
    app.bench.reqs.find(word);
    assert.deepEqual(empty(), [false, '没有对得上的会话「已完成」里有 1 个'], word);
  }
  click(role($('reqEmpty'), 'tab'));
  assert.deepEqual([$('reqDoneList').hidden, $('reqDoneList').children.map((r) => r.dataset.req)], [false, ['grp-ga']]);
  app.bench.reqs.find('没有这个');
  assert.deepEqual([$('reqDoneList').children.length, ...empty()], [0, false, '没有对得上的会话']);
  toTab(page, 'open');
  assert.deepEqual(empty(), [false, '没有对得上的会话'], 'in neither');
  // Everything finished.
  app.bench.reqs.find('');
  for (const id of ['l2', 'l3']) app.snapshot.sessions.items = app.snapshot.sessions.items.filter((x) => x.id !== id);
  app._ingest(app.snapshot);
  assert.deepEqual([$('reqList').children.length, ...empty()], [0, false, '没有进行中的。「已完成」里有 1 个']);
  // And behind the page's ⋯ no word on why there is no group chat.
  click($('reqTop').querySelector('[data-role="more"]'));
  assert.equal($('reqDialog').querySelectorAll('.wb-pop .wb-note').length, 2);
});

// ── Words ──

test('every word of it in both languages', () => {
  const keys = ['reqs_grpHc', 'reqs_grpHcWith', 'reqs_grpHcWith_one', 'reqs_grpHcWithMore', 'reqs_grpHcWithMore_one', 'reqs_grpHcColleagues', 'reqs_grpHcColleagues_one', 'reqs_grpHcMore', 'reqs_grpHcMore_one',
    'reqs_grpHcMoreBoth', 'reqs_grpHcMoreBoth_one', 'reqs_grpLaneMore', 'reqs_grpHint', 'reqs_grpUnavailable', 'reqs_grpNone', 'reqs_grpAllIn', 'reqs_from', 'reqs_grpMeta', 'reqs_grpMeta_one',
    'reqs_grpHandle', 'reqs_grpPeekRow'];
  for (const lang of ['zh-CN', 'en']) for (const k of keys) assert.ok(hasString(lang, k), `${lang} ${k}`);
  assert.deepEqual(['reqs_grpHc', 'reqs_grpHcWith', 'reqs_grpHcColleagues', 'reqs_grpNone', 'reqs_from'].map((k) => zh(k, { name: 'A', names: 'B', n: 2 })),
    ['群聊「A」', '和 B 一起，另有 2 位同事', '和 2 位同事一起', '最近 6 小时没有伙伴在群里干活。', '来自群聊']);
  assert.deepEqual(['reqs_grpHc', 'reqs_grpHcWith', 'reqs_grpHcColleagues', 'reqs_grpHandle'].map((k) => en(k, { name: 'A', names: 'B', n: 2, g: 1 })),
    ['Group chat “A”', 'With B and 2 colleagues', 'With 2 colleagues', 'Requirements: 2, 1 from group chats']);
  assert.equal(en('reqs_grpHcColleagues_one', { n: 1 }), 'With 1 colleague');
});
