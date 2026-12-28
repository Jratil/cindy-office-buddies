// Work that was sent out (office/sentwork.js): who belongs together, how it lights up (office/render.js), and how the hover
// card and the details say it, with names that lead to people (ui/sentlist.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { App } from '../../src/app.js';
import { buildModel } from '../../src/office/model.js';
import { buildLayout } from '../../src/office/layout.js';
import { Office } from '../../src/office/behavior.js';
import { Renderer } from '../../src/office/render.js';
import { planHelpers } from '../../src/office/helpers.js';
import { sentTogether } from '../../src/office/sentwork.js';
import { SENT_SHOWN, CHATS_SHOWN, sentLine } from '../../src/ui/sentlist.js';
import { THEMES } from '../../src/office/palette.js';
import { REQ_HEX, reqMemberKey, requirementView } from '../../src/requirements/requirements.js';
import { validateGroups } from '../../src/requirements/groups.js';
import { makeT } from '../../src/shared/i18n.js';
import { demoSnapshot } from '../../src/demo/demo.js';
import { openPage, stubRenderer } from '../helpers/minidom.js';
import { TestCanvas, drawOn } from './stage.js';

const NOW = Date.parse('2026-12-23T10:00:00+08:00');
const MIN = 60000;

const GROUP = { id: 'grp-a', title: '群聊·阿杏 · 活动报名页改版', chat: 'group' };
const GROUP_B = { id: 'grp-b', title: '群聊·小满 · 活动报名页改版', chat: 'group' };
const IM = { id: 'im-a', title: '订单答疑', chat: 'side' };

/**
 * 阿杏 and 小满 in one group chat, 阿杏 also in an IM chat. In `one`: grp1 from 阿杏's group chat, own1 and own2 from her own
 * conversation, im1 from the IM chat, mine nobody's. In `two`: grp2 from 小满's group chat, lead who sent made1 and made2.
 */
function snapshot(now = NOW, { groups = undefined, more = {} } = {}) {
  const task = (id, title, over = {}) => ({ id, title, status: 'running', lastActivityAt: now - MIN, ...over });
  const sent = (companionId, sender) => ({ companionId, sender });
  return {
    v: 1, observedAt: now,
    companions: { state: 'ok', items: [['a', '阿杏'], ['b', '小满'], ['c', '老周']].map(([id, name]) => ({ id, name, status: 'idle', home: { isSelf: true, online: true }, activity: { phase: 'idle', lastActivityAt: now - MIN }, interactions: [] })) },
    projects: { state: 'ok', items: [
      { path: '/p/one', name: 'one', tasks: [task('grp1', '报名表单', sent('a', GROUP)), task('own1', '配色', sent('a')), task('own2', '图标', sent('a')), task('im1', '退款说明', sent('a', IM)), task('mine', '自己的')] },
      { path: '/p/two', name: 'two', tasks: [task('grp2', '统计名额', sent('b', GROUP_B)), task('lead', '整理接口'), task('made1', '补测试', { sender: { id: 'lead', title: '整理接口' } }), task('made2', '写文档', { sender: { id: 'lead', title: '整理接口' } })] },
    ] },
    sessions: { state: 'ok', items: [
      { id: 'grp-a', title: GROUP.title, phase: 'running', kind: 'companionSide', companionId: 'a', groupLane: true, lastActivityAt: now - MIN },
      { id: 'im-a', title: IM.title, phase: 'finished', kind: 'companionSide', companionId: 'a', lastActivityAt: now - 2 * MIN },
      { id: 'talk', title: '读书笔记', phase: 'running', kind: 'dialogue', companionId: 'a', lastActivityAt: now - MIN },
      { id: 'sub', title: '查资料', phase: 'running', role: 'worker', kind: 'specialist', parentCompanionId: 'a', helps: GROUP, lastActivityAt: now },
      ...(more.sessions || []),
    ] },
    ...(groups ? { groups } : {}),
  };
}
const NAMED = { state: 'ok', items: [{ key: 'gone', name: '活动报名页改版', bots: ['a', 'b'], colleagues: 0 }] };
const ids = (list) => list.map((id) => id.replace(/^[a-z]+:/, '')).sort();

// ── Who belongs together ──

test('pointed at a sender: everything they sent; at something sent: its sender and what came from the same chat; tasks are senders too', () => {
  const { entities } = buildModel(snapshot(), { now: NOW });
  const with_ = (id) => ids(sentTogether(entities, id));
  assert.deepEqual(with_('companion:a'), ['a', 'grp1', 'im1', 'own1', 'own2', 'talk']);
  assert.deepEqual(with_('task:grp1'), ['a', 'grp1'], 'the only one from that chat');
  assert.deepEqual(with_('task:own1'), ['a', 'own1', 'own2', 'talk'], 'those from the buddy\'s own conversation, not from the chats');
  assert.deepEqual(with_('task:im1'), ['a', 'im1']);
  assert.deepEqual(with_('task:made1'), ['lead', 'made1', 'made2']);
  assert.deepEqual(with_('task:lead'), ['lead', 'made1', 'made2']);
  for (const id of ['task:mine', 'companion:c', 'session:sub', 'task:not-there']) assert.deepEqual(with_(id), [], id);
  // The buddy no longer in the office: what came from one chat still belongs together, and the tag's words are gone with the name.
  const alone = snapshot();
  alone.companions.items = [];
  alone.projects.items[0].tasks[1].sender = IM;
  const m = buildModel(alone, { now: NOW });
  assert.deepEqual(ids(sentTogether(m.entities, 'task:im1')), ['im1', 'own1']);
  assert.equal(m.entities.get('task:im1').sentBy, null);
});

// ── The light ──

class Canvas extends TestCanvas {
  called(op, args, now) { this.ops.push({ op, args, stroke: now.strokeStyle, fill: now.fillStyle, width: now.lineWidth }); }
  widthOf(text) { return [...String(text)].reduce((n, c) => n + (c > '\u2e80' ? 11 : 6), 0); } // as wide as the words are on screen
}
drawOn(Canvas);

function drawn(extra = {}, { style = 'future', theme = THEMES.light, snap = snapshot(NOW, { groups: NAMED }), list = [] } = {}) {
  const model = buildModel(snap, { now: NOW });
  const layout = buildLayout(model.teams, 60, new Map(), { entities: model.entities, style, me: true });
  const helpers = planHelpers(model.entities, layout.desks);
  const office = new Office(layout, { now: NOW, seed: 7 });
  office.sync(new Map([...model.entities].filter(([, e]) => !e.quiet)), NOW);
  office.tick(NOW + 125);
  const reqs = requirementView(list, model.entities, validateGroups(snap.groups));
  const r = new Renderer(new Canvas());
  r.setTheme(theme);
  r.setLayout(layout);
  r.resize(layout, 1, 2);
  const state = { reduced: true, office, model, tick: 40, now: NOW, bubbles: new Map(), hoverId: null, selectedId: null, xmas: false, t: makeT('zh-CN'), lang: 'zh', arrange: { on: false }, helpers, reqs, ...extra };
  r.draw(state);
  r.canvas.ops = [];
  r.draw(state);
  return Object.assign(r, { state, model });
}
const rgba = (hex, a) => { const n = parseInt(hex.slice(1), 16); return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`; };
/** The outlines a requirement's places get, in this colour. */
const outlines = (r, hex) => r.canvas.ops.filter((x) => x.op === 'stroke' && x.width === 1.5 && x.stroke === rgba(hex, r.theme.night ? 0.75 : 0.6)).length;
const lit = (r) => r.reqLit.flatMap((q) => ids(q.sent || r.state.reqs.members.get(q.id)));

test('sent work lights up like a requirement, in the office\'s blue, after a requirement and a group and before the area', () => {
  for (const style of ['future', 'classic', 'rooms']) for (const theme of [THEMES.light, THEMES.dark]) {
    const r = drawn({ hoverId: 'task:own1' }, { style, theme });
    const where = `${style} ${theme.name}`;
    assert.deepEqual(lit(r), ['a', 'own1', 'own2', 'talk'], where);
    assert.equal(outlines(r, theme.status.running), style === 'rooms' ? 4 : 3, `${where}: a line round each place, one round two side by side at a shared desk`);
    assert.equal(r.lit.zone, null, `${where}: not the area as well`);
  }
  assert.deepEqual(lit(drawn({ hoverId: 'task:lead', hoverDesk: true })), ['lead', 'made1', 'made2']);
  // Nobody sent it and it sent nothing: the area.
  const own = drawn({ hoverId: 'task:mine' });
  assert.deepEqual(own.reqLit, []);
  assert.ok(own.lit.zone);
  // From a chat in a group: the group, with its buddies and what was sent from it.
  const group = drawn({ hoverId: 'task:grp1' });
  assert.deepEqual(lit(group), ['a', 'b', 'grp1', 'grp2']);
  assert.equal(outlines(group, REQ_HEX.violet), 3, 'the two buddies side by side at one desk have one line round them');
  assert.equal(outlines(group, THEMES.light.status.running), 0);
  // In a requirement of the owner's: that, whatever it was sent from.
  const list = [{ id: 'aaaa1111', name: '需求', color: 'rose', members: ['task:own1', 'task:mine'].map(reqMemberKey), createdAt: 1 }];
  assert.deepEqual(lit(drawn({ hoverId: 'task:own1' }, { list })), ['mine', 'own1']);
  // Never in the group photo or in arrange mode.
  assert.deepEqual(drawn({ hoverId: 'task:own1', camera: true }).reqLit, []);
  assert.deepEqual(drawn({ hoverId: 'task:own1', arrange: { on: true } }).reqLit, []);
  // Worked out once for a model, not in every frame.
  const again = drawn({ hoverId: 'task:own1' });
  const kept = again.reqLit;
  again.draw({ ...again.state, tick: 41 });
  assert.ok(again.reqLit === kept);
});

test('the outline takes in the tag under the chair, but not a neighbour\'s place when the tag is wide', () => {
  const r = drawn({ hoverId: 'task:own1' });
  const box = r.reqBox('task:own1', r.state);
  const tag = r.sentRects.get('task:own1');
  assert.ok(box.y + box.h >= tag.y + tag.h + 4);
  const { desk } = r.layout.desks.get('task:own1');
  r.sentRects.set('task:own1', { ...tag, x: tag.x - 40, w: tag.w + 80 });
  const wide = r.reqBox('task:own1', r.state);
  assert.ok(wide.x >= desk.x * 24 - 8 && wide.x + wide.w <= (desk.x + desk.w) * 24 + 8);
});

/** Violet pixels drawn inside a rect, the dots in it, and its words. */
const violetIn = (r, q) => r.canvas.ops.filter((x) => x.op === 'fillRect' && x.fill === REQ_HEX.violet && x.args[0] >= q.x && x.args[0] + x.args[2] <= q.x + q.w && x.args[1] >= q.y && x.args[1] + x.args[3] <= q.y + q.h).length;
const dotsIn = (r, q) => r.canvas.ops.filter((x) => x.op === 'arc' && x.args[0] > q.x && x.args[0] < q.x + q.w && x.args[1] > q.y && x.args[1] < q.y + q.h).length;
const wordsIn = (r, q) => r.canvas.ops.filter((x) => x.op === 'fillText' && x.args[1] >= q.x && x.args[1] < q.x + q.w && x.args[2] > q.y && x.args[2] < q.y + q.h).map((x) => x.args[0]).join('');
/** The corner of a tag, where a group's sign is when the words need the tag. */
const corner = (q) => ({ x: q.x - 6, y: q.y - 6, w: 13, h: 12 });

test('a task sent from a group chat has the two little people in its tag instead of the dot; without a tag, the mark by its desk', () => {
  for (const style of ['future', 'classic', 'rooms']) {
    const r = drawn({}, { style });
    const tag = (id) => r.sentRects.get(`task:${id}`);
    assert.deepEqual([violetIn(r, tag('grp2')) > 0, dotsIn(r, tag('grp2')), wordsIn(r, tag('grp2'))], [true, 0, '小满派'], style);
    assert.ok(!r.reqChipRects.has('task:grp1') && !r.reqChipRects.has('task:grp2'), 'said once');
    // Side by side at a shared desk there is room for the words only: no dot, and the sign on the corner.
    const tight = style !== 'rooms';
    assert.deepEqual(['grp1', 'own1'].map((id) => [violetIn(r, tag(id)) > 0, violetIn(r, corner(tag(id))) > 0, dotsIn(r, tag(id)), wordsIn(r, tag(id))]), [[!tight, tight, 0, '阿杏派'], [false, false, tight ? 0 : 1, '阿杏派']], style);
    const all = [...r.sentRects.values()];
    for (const [i, a] of all.entries()) for (const b of all.slice(i + 1)) assert.ok(a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y, 'no two on top of each other');
  }
  // One alone has its dot, and a name too long for it ends in dots; side by side the name goes before the word, and is cut as well.
  const long = (n) => { const snap = snapshot(); snap.companions.items[0].name = '一位名字很长很长的伙伴'; snap.projects.items[0].tasks.splice(n); return snap; };
  const one = drawn({}, { snap: long(1) });
  assert.match(wordsIn(one, one.sentRects.get('task:grp1')), /^一位名.*…派$/);
  assert.equal(dotsIn(one, one.sentRects.get('task:grp1')), 1);
  const two = drawn({}, { snap: long(2) });
  assert.equal(wordsIn(two, two.sentRects.get('task:own1')), '一位…');
  const english = snapshot();
  english.companions.items[0].name = 'Amber';
  const en = drawn({ t: makeT('en'), lang: 'en' }, { snap: english });
  assert.equal(wordsIn(en, en.sentRects.get('task:own1')), 'Amber');
  // In a requirement of the owner's the dot is back, and the requirement's own mark is there.
  const list = [{ id: 'aaaa1111', name: '需求', color: 'rose', members: [reqMemberKey('task:grp2')], createdAt: 1 }];
  const r = drawn({}, { list });
  assert.equal(dotsIn(r, r.sentRects.get('task:grp2')), 1);
  assert.ok(r.reqChipRects.has('task:grp2'));
  // So has a conversation the buddy started from the group, at the shared desks; a task in the buddy's own workspace is in front of the buddy, where
  // nothing has a tag.
  const snap = snapshot(NOW, { groups: NAMED });
  snap.sessions.items.find((s) => s.id === 'talk').sender = GROUP;
  snap.projects.items.push({ path: '/bots/a/workspace', name: 'workspace', tasks: [{ id: 'room', title: '草稿', status: 'running', lastActivityAt: NOW - MIN, companionId: 'a', sender: GROUP }] });
  const q = drawn({}, { snap });
  const talk = q.sentRects.get('session:talk');
  assert.deepEqual([violetIn(q, talk) + violetIn(q, corner(talk)) > 0, wordsIn(q, talk), q.reqChipRects.has('session:talk')], [true, '阿杏派', false]);
  assert.deepEqual([q.sentRects.has('task:room'), q.reqChipRects.has('task:room')], [false, true]);
  // Also when the group chat itself has gone quiet since, and no buddy has the group's mark.
  snap.sessions.items = snap.sessions.items.filter((s) => s.id !== 'grp-a');
  const since = drawn({}, { snap });
  assert.deepEqual([...since.reqChipRects.keys()], ['task:room']);
  // In no group photo.
  const photo = drawn({ camera: true });
  for (const id of ['task:grp1', 'task:grp2']) assert.equal(violetIn(photo, photo.sentRects.get(id)) + violetIn(photo, corner(photo.sentRects.get(id))), 0);
});

test('sent from a thread of a group: the thread is the chat it came from, and the group what it is named after', () => {
  const thread = { ...GROUP, title: '群聊·阿杏 · 集合时间', companionId: 'a', group: { key: 'g1', name: '春游' } };
  const snap = snapshot(NOW);
  snap.projects.items[0].tasks[0].sender = thread;
  Object.assign(snap.sessions.items[0], { title: thread.title, group: thread.group });
  const { entities } = buildModel(snap, { now: NOW });
  const e = entities.get('task:grp1');
  assert.deepEqual(e.sentIn, { id: 'session:grp-a', title: '集合时间', group: true, key: 'g1', name: '春游' });
  assert.deepEqual(entities.get('companion:a').sideChats.filter((c) => c.group).map((c) => [c.title, c.inGroup]), [['集合时间', { key: 'g1', name: '春游' }]]);
  const line = (groups) => sentLine(e, entities, makeT('zh-CN'), groups);
  assert.ok(line(null).includes('春游') && !line(null).includes('集合时间'), line(null));
  assert.ok(line({ items: [{ key: 'g1', name: '秋游', bots: ['a'] }] }).includes('秋游'), 'as it is called by now');
});

test('a task the group chat itself gave out has the group\'s name in its tag, and lights with the group; work given to someone who was there has the giver\'s', () => {
  const itself = (over = {}) => ({ id: '', title: '', chat: '', companionId: '', group: { key: 'gone', name: '活动报名页改版' }, ...over });
  const snap = snapshot(NOW, { groups: NAMED });
  const tasks = snap.projects.items[0].tasks;
  Object.assign(tasks[4], { sender: itself({ handed: true, at: NOW - MIN }) });
  // 小满 gave more to what 阿杏 sent, and to a conversation of the owner's.
  Object.assign(tasks[1], { companionId: 'b', sender: { ...GROUP_B, handed: true, at: NOW - MIN, companionId: 'b' } });
  snap.sessions.items.push({ id: 'lone', title: '查资料', phase: 'running', kind: 'dialogue', sender: itself({ group: undefined, companionId: 'b', handed: true, at: NOW - MIN }), lastActivityAt: NOW });
  for (const style of ['future', 'classic', 'rooms']) {
    const r = drawn({}, { snap, style });
    const words = (id) => wordsIn(r, r.sentRects.get(id));
    assert.deepEqual([words('task:mine'), words('task:own1'), words('session:lone')], [style === 'rooms' ? '活动报名页…' : '活动…', '小满派', '小满派'], style);
    const tag = r.sentRects.get('task:mine');
    assert.ok(violetIn(r, tag) + violetIn(r, corner(tag)) > 0, style);
  }
  // Alone at its desk there is room for more of the group's name.
  const alone = structuredClone(snap);
  alone.projects.items[0].tasks = [alone.projects.items[0].tasks[4]];
  const wide = drawn({}, { snap: alone });
  assert.match(wordsIn(wide, wide.sentRects.get('task:mine')), /^活动报名/);
  const r = drawn({ hoverId: 'task:mine' }, { snap });
  assert.deepEqual(lit(r), ['a', 'b', 'grp1', 'grp2', 'mine', 'own1'], 'the group, by its ID');
  const e = (id) => r.model.entities.get(id);
  assert.deepEqual([e('task:mine').sentBy, e('task:mine').sentIn.id, e('task:own1').sentBy, e('session:lone').teamId], [null, 'group:gone', 'companion:b', 'standalone']);
  assert.deepEqual(ids(sentTogether(r.model.entities, 'task:mine')), [], 'nobody else came from the group itself');
  assert.ok(e('task:own1').handedAt === NOW - MIN && e('task:grp1').handedAt === 0);
  tasks[4].sender.group.key = 'g77';
  snap.groups = { state: 'ok', items: [...NAMED.items, { ...tasks[4].sender.group, bots: [], asked: true }] };
  const other = drawn({ hoverId: 'task:mine' }, { snap });
  assert.deepEqual(lit(other), ['mine'], 'a second group with the same name does not light the first');
});

test('the conversation a group chat itself works in is called by what it is about, like the buddies’ there; no other that is titled like it, and what it asks for still counts once', () => {
  const group = { id: '', title: '', chat: '', companionId: '', group: { key: 'g77', name: '活动报名页改版' } };
  const snap = snapshot(NOW, { more: { sessions: [
    { id: 'itself', title: '群聊·Cindy · 核对名额', phase: 'waiting-answer', kind: 'dialogue', companionId: 'c', sender: group, interactions: [], lastActivityAt: NOW },
    { id: 'mine2', title: '群聊·怎么建 · 笔记', phase: 'running', kind: 'dialogue', lastActivityAt: NOW },
    { id: 'next', title: '发通知', phase: 'running', kind: 'dialogue', sender: { id: 'itself', title: '群聊·Cindy · 核对名额' }, lastActivityAt: NOW },
  ] } });
  Object.assign(snap.companions.items[2], { status: 'awaiting', interactions: [{ ref: 'r1', kind: 'question', title: '群聊·Cindy · 核对名额' }] });
  const { entities } = buildModel(snap, { now: NOW });
  const named = (id) => [entities.get(id).title, entities.get(id).name];
  assert.deepEqual([named('session:itself'), named('session:mine2')], [['核对名额', '核对名额'], ['群聊·怎么建 · 笔记', '群聊·怎么建 · 笔记']]);
  assert.deepEqual([entities.get('session:itself').status, entities.get('companion:c').coveredBy], ['awaiting', ['session:itself']]);
  assert.deepEqual([entities.get('session:next').sentBy, entities.get('session:next').sentFrom], ['session:itself', '核对名额'], 'and what it sent out is said to come from that');
});

// ── In words, with a way to go there ──

function office(page, snap, lang = 'zh-CN') {
  const app = new App({ mode: 'plugin' });
  app.lang = lang;
  app.t = makeT(lang);
  app.canvas = page.$('office');
  app.renderer = Object.assign(stubRenderer(), { drawBrand() {} });
  app.theme = THEMES.light;
  app.kvFetch = null;
  app._savePrefs = async () => {};
  app.sounds = { play() {}, unlock() {} };
  app.prefs.demo = false;
  app.prefs.details = 'list'; // as a card: test/app/detailscard.test.js
  app._bindUi();
  app._ingest(snap);
  return app;
}
const field = ($, name) => { const at = $('spFields').querySelectorAll('dt').findIndex((x) => x.textContent === name); return at < 0 ? null : $('spFields').querySelectorAll('dd')[at]; };
/** The sentence alone, without what was said in the group chat and the way there (ui/askedwords.js). */
const sentence = (dd) => dd.childNodes.filter((x) => !(x.matches && x.matches('.said, [data-asked]'))).map((x) => x.textContent).join('');
const go = ($, id) => $('spFields').querySelectorAll('[data-pick]').find((b) => b.dataset.pick === id) || null;

test('the hover card and the details say who sent it and from where; the name goes to them', () => {
  const page = openPage();
  const { $, click } = page;
  const app = office(page, snapshot(Date.now(), { groups: NAMED }));
  const card = (id) => { app._setHover(null); app._setHover(id); return $('hovercard').querySelector('.hc-meta').textContent.split(' · ')[0]; };
  const said = { 'task:grp1': '阿杏在「活动报名页改版」群里派的', 'task:im1': '阿杏在「订单答疑」里派的', 'task:own1': '阿杏派的', 'task:made1': '「整理接口」派的', 'session:talk': '阿杏派的' };
  for (const [id, words] of Object.entries(said)) {
    assert.equal(card(id), words, `${id}: hover card`);
    app._select(id);
    assert.equal(sentence(field($, '来自')), words, `${id}: details`);
    assert.equal(Boolean(field($, '来自').querySelector('[data-asked="go"]')), id === 'task:grp1', `${id}: only from a group chat there is one to go to`);
    assert.ok(!$('spSub').textContent.includes('派的'), 'said once');
  }
  app._select('task:mine');
  assert.equal(field($, '来自'), null);
  // The group chat itself: by its name as the list of groups has it, and nobody to go to.
  const asked = snapshot(Date.now(), { groups: { state: 'ok', items: [{ key: 'g77', name: '报名组', bots: [], asked: true }] } });
  asked.projects.items[0].tasks[4].sender = { id: '', title: '', chat: '', companionId: '', group: { key: 'g77', name: '活动报名页改版' } };
  app._ingest(asked);
  assert.equal(sentence(field($, '来自')), '在「报名组」群里派的');
  assert.equal(field($, '来自').querySelector('[data-pick]'), null);
  app._select('task:grp1');
  assert.equal(card('task:mine'), '在「报名组」群里派的');
  assert.ok($('hovercard').querySelector('.hc-req.is-group').textContent.includes('报名组'));
  // One that it sent on, from the same group.
  asked.projects.items[1].tasks[3].sender = { id: 'mine', title: '自己的', chat: '', companionId: '', group: { key: 'g77', name: '活动报名页改版' } };
  app._ingest(structuredClone(asked));
  assert.equal(card('task:made2'), '「自己的」在「报名组」群里派的');
  app._ingest(snapshot(Date.now(), { groups: NAMED }));
  // The name in the sentence selects them and scrolls there; the focus stays in the details.
  app._select('task:grp1');
  let went = null;
  app._scrollTo = (at) => { went = at; };
  const name = go($, 'companion:a');
  assert.equal(name.textContent, '阿杏');
  name.focus();
  click(name);
  assert.equal(app.selectedId, 'companion:a');
  assert.ok(went, 'scrolled to');
  assert.ok(page.doc.activeElement === $('spClose'));
  app._select('task:made1');
  click(go($, 'task:lead'));
  assert.equal(app.selectedId, 'task:lead');
  // Read out as well.
  assert.ok(app._withHelpers('在忙', 0, app.model.entities.get('task:im1')).includes('阿杏在「订单答疑」里派的'));
  app._setLang('en');
  app.t = makeT('en');
  app.lang = 'en';
  app._select('task:grp1');
  assert.equal(sentence(field($, 'From')), 'Sent by 阿杏 in the group chat “活动报名页改版”');
  // The sender gone from the office since: the same words, and nowhere to go.
  const later = snapshot(Date.now(), { groups: NAMED });
  later.projects.items[1].tasks.splice(1, 1);
  app._ingest(later);
  app._select('task:made1');
  assert.equal(field($, 'From').textContent, 'Sent by “整理接口”');
  assert.equal(go($, 'task:lead'), null);
});

test('the chat in the sentence is called what its group is called; names are cut and stay words', () => {
  const page = openPage();
  const { $ } = page;
  const snap = snapshot(Date.now(), { groups: { state: 'ok', items: [{ key: 'gx', name: '报名组', bots: ['a'], colleagues: 2 }] } });
  snap.projects.items[0].tasks[0].sender = { id: 'grp-a', title: '核对名额', chat: 'group' }; // a title that does not say the group
  snap.projects.items[0].tasks[3].sender = { id: 'im-a', title: `<b>${'长'.repeat(60)}</b>`, chat: 'side' };
  snap.companions.items[0].name = '<i>阿杏</i>';
  const app = office(page, snap);
  app._select('task:grp1');
  assert.equal(sentence(field($, '来自')), '<i>阿杏</i>在「报名组」群里派的');
  app._select('task:im1');
  const dd = field($, '来自');
  assert.equal(dd.querySelector('i') || dd.querySelector('b'), null, 'never markup');
  assert.ok(dd.textContent.length < 45 && dd.textContent.includes('…'));
  // Letters are half as wide as Chinese characters: more of them fit.
  snap.projects.items[0].tasks[3].sender = { id: 'im-a', title: 'Questions about orders and refunds', chat: 'side' };
  app._ingest(structuredClone(snap));
  assert.ok(field($, '来自').textContent.includes('Questions about orders and refunds'));
});

test('a buddy\'s details: each chat with what came out of it, then what came from the conversation with the owner; every name leads there', () => {
  const page = openPage();
  const { $, click } = page;
  const app = office(page, snapshot(Date.now(), { groups: NAMED }));
  app._select('companion:a');
  const list = field($, '会话和派出去的任务');
  const lanes = list.querySelectorAll('.sp-lane').map((li) => [li.querySelector('.sp-chat').textContent.trim(), li.querySelectorAll('[data-pick]').map((b) => b.textContent), li.querySelectorAll('.sp-state').map((x) => x.textContent)]);
  assert.deepEqual(lanes, [
    ['群聊「活动报名页改版」 · 工作中', ['报名表单'], ['工作中']],
    ['订单答疑 · 做完了', ['退款说明'], ['工作中']],
    ['和你的对话', ['配色', '图标', '读书笔记'], ['工作中', '工作中', '工作中']],
  ]);
  assert.ok(list.querySelector('.sp-chat svg.req-swatch.is-group'), 'a chat named after its group is that group');
  assert.equal(list.querySelector('.sp-lane .sp-req'), null, 'which is not said twice');
  assert.deepEqual($('spFields').querySelectorAll('[data-req-for]').map((b) => b.dataset.reqFor), ['session:grp-a', 'session:im-a'], 'each can be put in a requirement');
  // The helper: which chat it was called in, and there by a click; from there back to the buddy.
  const helper = field($, '专家');
  assert.equal(helper.querySelector('small').textContent, '在「活动报名页改版」群里');
  click(helper.querySelector('[data-pick]'));
  assert.equal(app.selectedId, 'session:sub');
  assert.equal(field($, '协助').textContent, '阿杏 在「活动报名页改版」群里');
  click(go($, 'companion:a'));
  assert.equal(app.selectedId, 'companion:a');
  // On the hover card too.
  app._setHover('session:sub');
  assert.equal($('hovercard').querySelector('.hc-helper-text small').textContent, '在「活动报名页改版」群里');
  // A task that sent others lists them.
  app._select('task:lead');
  assert.deepEqual(field($, '派出去的任务').querySelectorAll('[data-pick]').map((b) => b.textContent), ['补测试', '写文档']);
  app._select('task:mine');
  assert.equal(field($, '派出去的任务'), null);
  // A chat that has gone quiet since keeps what came out of it.
  const later = snapshot(Date.now(), { groups: NAMED });
  later.sessions.items.splice(1, 1);
  app._ingest(later);
  app._select('companion:a');
  assert.ok(field($, '会话和派出去的任务').querySelectorAll('.sp-lane').some((li) => li.querySelector('.sp-chat').textContent === '订单答疑' && li.querySelector('[data-pick]')?.textContent === '退款说明'));
});

test('eight at first, whoever needs the owner before the others; 「还有 n 个」 opens the rest, and they stay open', () => {
  const page = openPage();
  const { $, click } = page;
  const now = Date.now();
  const chats = Array.from({ length: 6 }, (_, i) => ({ id: `feed${i}`, title: `频道 ${i}`, phase: 'finished', kind: 'companionSide', companionId: 'b', lastActivityAt: now - i * MIN }));
  const snap = snapshot(now, { groups: NAMED, more: { sessions: chats } });
  const sent = Array.from({ length: 11 }, (_, i) => ({ id: `n${i}`, title: `第 ${i} 个`, status: i === 10 ? 'awaiting' : 'running', lastActivityAt: now - (i + 2) * MIN, companionId: 'b', sender: { id: 'feed5', title: '频道 5', chat: 'side' } }));
  snap.projects.items.push({ path: '/p/three', name: 'three', tasks: sent.slice(0, 10) }, { path: '/p/zoo', name: 'zoo', tasks: sent.slice(10) }); // the one that waits in the last project
  const app = office(page, snap);
  app._select('companion:b');
  const list = () => field($, '会话和派出去的任务');
  const names = () => list().querySelectorAll('[data-pick]').map((b) => b.textContent);
  const heads = () => list().querySelectorAll('.sp-chat').map((x) => x.textContent.split(' · ')[0]);
  assert.equal(names().length, SENT_SHOWN);
  assert.equal(names()[0], '第 10 个', 'it waits for the owner');
  assert.deepEqual(heads(), ['频道 0', '频道 1', '频道 2', '频道 3', '频道 5', '和你的对话'], `${CHATS_SHOWN} chats, the one something was sent from, and the way to the one with the owner`);
  const more = list().querySelector('[data-sent-more]');
  assert.equal(more.textContent, '还有 5 个', '11 and one from the group, 8 shown; and one chat');
  more.focus();
  click(more);
  assert.equal(names().length, 12);
  assert.equal(heads().length, 8, 'the six chats, the one gone quiet and the one with the owner');
  assert.equal(list().querySelector('[data-sent-more]'), null);
  assert.ok(page.doc.activeElement === list().querySelectorAll('[data-pick]')[SENT_SHOWN], 'the focus on the first of the rest');
  app._ingest({ ...snap, observedAt: now + 1 });
  assert.equal(names().length, 12, 'still open with the next snapshot');
  // The focus on a name stays on it when the details are drawn anew.
  go($, 'task:n3').focus();
  const next = structuredClone(snap);
  next.projects.items[2].tasks[0].status = 'done';
  app._ingest(next);
  assert.equal(page.doc.activeElement.dataset.pick, 'task:n3');
});

test('the demo has it all: a group whose two buddies sent tasks into two projects, one it gave out itself, an IM chat with one, a helper called in a group, a task that sent one', () => {
  for (const lang of ['zh', 'en']) {
    const snap = demoSnapshot(0, NOW, lang);
    const m = buildModel(snap, { now: NOW });
    const e = (id) => m.entities.get(id);
    const v = requirementView([], m.entities, validateGroups(snap.groups));
    const g = v.groups.find((q) => q.key === 'gdemo1');
    const tasks = v.members.get(g.id).filter((id) => id.startsWith('task:')).map(e);
    assert.deepEqual([new Set(tasks.map((x) => x.sentBy).filter(Boolean)).size, new Set(tasks.map((x) => x.teamId)).size], [2, 2]);
    assert.ok([...m.entities.values()].some((x) => x.sentIn && !x.sentIn.group && x.sentBy.startsWith('companion:')));
    assert.ok([...m.entities.values()].some((x) => x.kind === 'worker' && x.helpsIn && x.helpsIn.group));
    assert.ok([...m.entities.values()].some((x) => x.sentBy && x.sentBy.startsWith('task:')));
    // Every chat named is one the buddy has.
    const itself = [...m.entities.values()].filter((x) => x.sentIn && !x.sentBy);
    assert.deepEqual(itself.map((x) => [x.sentIn.key, tasks.includes(x)]), [['gdemo1', true]], 'and one from the group itself');
    for (const x of m.entities.values()) if (x.sentIn && x.sentBy) assert.ok(e(x.sentBy).sideChats.some((c) => c.id === x.sentIn.id), x.id);
    if (lang === 'en') assert.ok(!/[\u4e00-\u9fff]/.test(tasks.map((x) => x.title + x.sentIn.title).join('')));
  }
});
