// The menu on a right-click in the office, the double click (ui/officemenu.js) and 「只看」 in the page (app.js), driven on the
// page's real markup by mouse, touch and keyboard. What fades: test/office/only.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { App } from '../../src/app.js';
import { OFFICE_MENU, menuFor, menuPlace, sessionLink, MENU_MAX } from '../../src/ui/officemenu.js';
import { BOARD_ID } from '../../src/office/summary.js';
import { MEET_ID } from '../../src/office/meeting.js';
import { applyReqOp, reqMemberKey } from '../../src/requirements/requirements.js';
import { THEMES } from '../../src/office/palette.js';
import { makeT } from '../../src/shared/i18n.js';
import { openPage, stubRenderer } from '../helpers/minidom.js';

const MIN = 60000;
const settle = async (n = 6) => { for (let i = 0; i < n; i++) await new Promise((r) => setImmediate(r)); };

function snapshot(now, { without = [], more = 0 } = {}) {
  const buddy = (id, name, status) => ({ id, name, home: { isSelf: true, online: true }, interactions: [], status, activity: { phase: status, lastActivityAt: now - 5 * MIN } });
  const task = (id, title, status, more = {}) => ({ id, title, status, lastActivityAt: now - 3 * MIN, ...more });
  const kept = (list) => list.filter((x) => !without.includes(x.id));
  return {
    v: 1, observedAt: now,
    companions: { state: 'ok', items: [buddy('b1', '小葵', 'running'), buddy('b2', '石头', 'idle')] },
    projects: { state: 'ok', items: [
      { path: '/code/boat', name: 'boat', state: 'ok', tasks: kept([task('o1', '补漏', 'error', { detail: { errorText: 'leak' } }), task('o2', '小葵派的', 'running', { companionId: 'b1' })]) },
      { path: '/code/kite', name: 'kite', state: 'ok', tasks: kept([task('k1', '画风筝', 'running'), task('k2', '选线', 'awaiting', { detail: { question: '哪种线？' } }), task('k3', '试飞', 'running'),
        ...Array.from({ length: more }, (_, i) => task(`old${i}`, i === 10 ? '' : `旧任务 ${i}`, i % 2 ? 'done' : 'idle', { lastActivityAt: now - (i + 1) * 26 * 60 * MIN / 2 }))]) },
    ] },
    sessions: { state: 'ok', items: kept([
      { id: 's1', title: '小葵的对话', phase: 'idle', kind: 'dialogue', companionId: 'b1', lastActivityAt: now - 4 * MIN },
      { id: 's2', title: '自己聊的', phase: 'idle', lastActivityAt: now - 9 * MIN },
      { id: 'dev::r/1', sessionId: 'r/1', deviceId: 'dev', deviceName: '画室', title: '渲染', phase: 'running', lastActivityAt: now - MIN },
      { id: 'w1', role: 'worker', parentId: 'k1', title: '看图', phase: 'running', lastActivityAt: now - MIN },
    ]) },
  };
}

// Where things are in the made-up office: x of the pointer → what the renderer says is there.
const AT = { more: 140, k1: 101, k2: 102, o1: 103, o2: 104, b1: 105, s1: 106, r1: 107, w1: 108, fold: 109, board: 110, meet: 111, kite: 120, boat: 121, name: 122, floor: 0 };
const HITS = {
  [AT.k1]: { id: 'task:k1', desk: true }, [AT.k2]: { id: 'task:k2' }, [AT.o1]: { id: 'task:o1' }, [AT.o2]: { id: 'task:o2' }, [AT.b1]: { id: 'companion:b1' }, [AT.s1]: { id: 'session:s1' },
  [AT.r1]: { id: 'session:dev::r/1' }, [AT.w1]: { id: 'session:w1' }, [AT.fold]: { id: 'fold:task:k1', fold: 'task:k1' }, [AT.board]: { id: BOARD_ID, board: true }, [AT.meet]: { id: MEET_ID, meet: true },
};
const FLOOR = ['整理布局', '办公室大小 ›', '拍合影', '搜索', '更多'];
const NAMES = { [AT.kite]: 'kite', [AT.boat]: 'boat', [AT.name]: '石头' };

/** The full page on that office. `asked`: what went to the logic page; `reply`: its answer; `copied`: texts copied. */
function office({ lang = 'zh-CN', demo = false, more = 0 } = {}) {
  const page = openPage();
  const { doc, fire, $ } = page;
  const app = new App({ mode: 'plugin' });
  const o = Object.assign(page, { app, asked: [], reply: { ok: true }, copied: [], now: Date.now() });
  app.lang = lang;
  app.t = makeT(lang);
  app.canvas = $('office');
  const keyOf = (name) => app.layout.zones.find((z) => z.team && z.team.title === name).key;
  const own = {
    drawBrand() {}, catAt: () => false, bowlAt: () => false, plaques: [],
    hitTest: (x) => HITS[x] || null,
    labelAt: (x) => (NAMES[x] ? { key: keyOf(NAMES[x]) } : null),
    blockAt: (x) => (x === AT.kite ? keyOf('kite') : null), blockRect: () => ({ x: 40, y: 50, w: 10, h: 10 }),
    // The "+3" behind the name of kite, once it has more tasks than desks.
    get restRects() { return app.model?.teams.some((t) => t.title === 'kite' && t.overflow) ? [{ x: AT.more - 10, y: 290, w: 30, h: 16, key: keyOf('kite'), team: 'project:/code/kite' }] : []; },
    restAt(x, y, slack = 0) { return this.restRects.find((r) => x >= r.x - slack && x < r.x + r.w + slack && y >= r.y - slack && y < r.y + r.h + slack) || null; },
  };
  app.renderer = Object.defineProperties(stubRenderer(), Object.getOwnPropertyDescriptors(own));
  app.theme = THEMES.light;
  app.kvFetch = null;
  app.saved = [];
  app._savePrefs = async (...keys) => { app.saved.push(...keys); };
  app.sounds = { play() {}, unlock() {} };
  app.reducedMotion = true;
  app.bridge = { connected: true, request: async (type, payload) => { o.asked.push([type, payload]); return o.reply; }, _hello() {}, stop() {} };
  app.prefs.demo = demo;
  doc.execCommand = () => { o.copied.push(doc.querySelectorAll('textarea').find((x) => x.getAttribute('aria-hidden') === 'true').value); return true; };
  app._bindUi();
  o.feed = (opts) => { app.liveSnapshot = snapshot(o.now, { more, ...opts }); app._ingest(app.liveSnapshot); };
  if (demo) app._useDemo();
  else o.feed();
  app._renderChrome();
  const at = (x, y = 300) => ({ clientX: x, clientY: y });
  o.right = (x, y) => {
    fire(app.canvas, 'pointerdown', { button: 2, ...at(x, y) });
    if (!fire(app.canvas, 'mousedown', { button: 2, detail: 1, ...at(x, y) }).defaultPrevented) doc.focusOn(app.canvas);
    return fire(app.canvas, 'contextmenu', { button: 2, ...at(x, y) });
  };
  /** Clicks of one place: `n` the browser's count of it, `on` where it lands. */
  o.clicks = (x, n = 1, on = app.canvas) => {
    fire(on, 'pointerdown', { button: 0, ...at(x) });
    const down = fire(on, 'mousedown', { button: 0, detail: n, ...at(x) });
    const up = fire(on, 'click', { button: 0, detail: n, ...at(x) });
    if (n === 2) fire(on, 'dblclick', { button: 0, detail: 2, ...at(x) });
    return [down.defaultPrevented, up.defaultPrevented];
  };
  /** The rows of the page it shows; ‹ before the head of one further in, › after an entry with more behind it. */
  o.rows = () => $('officeMenu').querySelector('.menu-page').children;
  o.menu = () => ($('officeLayer').hidden ? null : o.rows().map((x) => {
    if (x.getAttribute('role') === 'separator') return '—';
    if (x.querySelector('input')) return '[ ]';
    return (x.classList.contains('menu-head') ? '‹ ' : '') + x.querySelector('.menu-label').textContent + (x.getAttribute('aria-haspopup') ? ' ›' : '');
  }));
  o.pick = (label) => {
    const b = $('officeMenu').querySelectorAll('[data-do]').find((x) => x.textContent.includes(label));
    if (!b) throw new Error(`no entry ${label}: ${o.menu()}`);
    fire(b, 'click', { detail: 1 });
  };
  o.back = () => fire($('officeMenu').querySelector('.menu-back'), 'click', { detail: 1 });
  /** A point on the floor of an area, or of the owner's office: half a pixel, as every place in AT is a whole one. */
  o.floorOf = (find) => { const z = app.layout.zones.find(find); return [(z.x + 1.5) * 24 + 0.5, (z.y + 1.5) * 24]; };
  o.stat = (key) => $('stats').querySelector(`[data-stat="${key}"]`);
  o.put = (...members) => { app.reqs = applyReqOp(app.reqs, { kind: 'add', id: 'reqa0001', name: '放风筝', now: 1, members }); app._reqsChanged(); };
  return o;
}

// ── What each part of the office offers ──

test('a person, their desk or name: what can be done with them now, the likeliest first', () => {
  const o = office();
  o.right(AT.k1);
  assert.deepEqual(o.menu(), ['在 Cindy 里打开', '看详情', '—', '归到需求 ›', '只看这个项目', '叫来开会：kite', '换形象…', '—', '复制标题', '复制链接']);
  assert.equal(o.$('officeMenu').getAttribute('aria-label'), '画风筝');
  // In a requirement: another one, and more to look at than the project; selected already: no details to open.
  o.put('task:k1');
  o.app._select('task:k1');
  o.right(AT.k1);
  assert.deepEqual(o.menu(), ['在 Cindy 里打开', '—', '换个需求 ›', '只看 ›', '叫来开会：kite', '换形象…', '—', '复制标题', '复制链接']);
  o.right(AT.fold);
  assert.equal(o.$('officeMenu').getAttribute('aria-label'), '画风筝', 'the "+2" at a desk is whose it is');
  // A buddy has no requirement, title or link; a helper goes with the desk they help; a conversation a buddy sent can be looked at with its area or
  // the buddy.
  o.right(AT.b1);
  assert.deepEqual(o.menu(), ['在 Cindy 里打开', '看详情', '—', '只看 小葵', '叫来开会：小葵小队', '换形象…']);
  o.right(AT.w1);
  assert.deepEqual(o.menu(), ['在 Cindy 里打开', '看详情', '—', '只看 ›', '换形象…']);
  o.right(AT.s1);
  assert.deepEqual(o.menu(), ['在 Cindy 里打开', '看详情', '—', '归到需求 ›', '只看 ›', '叫来开会：小葵小队', '换形象…', '—', '复制标题', '复制链接']);
  o.pick('只看');
  assert.deepEqual(o.menu(), ['‹ 只看', '零散会话', '小葵和派出的任务']);
  o.right(AT.name);
  assert.equal(o.$('officeMenu').getAttribute('aria-label'), '石头', 'the name on a buddy\'s desk is the buddy');
});

test('an area by its name or its floor, the whiteboard, the owner\'s office, the floor', () => {
  const o = office();
  o.right(AT.kite);
  assert.deepEqual(o.menu(), ['只看这个项目', '移到最前面', '叫来开会：kite', '整理布局', '换整个区域的形象…']);
  assert.equal(o.$('officeMenu').getAttribute('aria-label'), 'kite');
  o.right(AT.boat);
  assert.deepEqual(o.menu(), ['只看这个项目', '整理布局', '换整个区域的形象…'], 'the first one is in front already');
  o.right(...o.floorOf((z) => z.kind === 'standalone'));
  assert.deepEqual(o.menu(), ['只看 零散会话', '整理布局', '换整个区域的形象…'], 'their row has its own setting');
  assert.equal(o.$('officeMenu').getAttribute('aria-label'), '零散会话');
  o.right(...o.floorOf((z) => z.kind === 'remote'));
  assert.deepEqual(o.menu().slice(0, 2), ['只看 画室', '移到最前面']);
  o.right(...o.floorOf((z) => z.kind === 'me'));
  assert.deepEqual(o.menu(), ['形象库', '整理布局']);
  o.right(...o.floorOf((z) => z.kind === 'lounge'));
  assert.deepEqual(o.menu(), FLOOR);
  o.right(AT.board);
  assert.deepEqual(o.menu(), ['今日小结', '写便签']);
  o.app._select(BOARD_ID);
  o.right(AT.board);
  assert.deepEqual(o.menu(), ['写便签']);
  // On a wall in the rooms style: a buddy's sign.
  o.app.renderer.plaques = [{ key: o.app.layout.zones.find((z) => z.kind === 'room').key, x: 200, y: 290, w: 20, h: 20 }, { x: 300, y: 290, w: 20, h: 20 }];
  o.right(205);
  assert.equal(o.$('officeMenu').getAttribute('aria-label'), '小葵');
  // A team at work together: an area like the others, by its name.
  const mate = (id, orcaRole) => ({ id, kind: 'orca', orcaRole, title: id, phase: 'running', lastActivityAt: o.now });
  const snap = snapshot(o.now);
  snap.sessions.items.push(mate('lead', 'lead'), mate('w9', 'worker'));
  o.app._ingest(snap);
  o.right(...o.floorOf((z) => z.kind === 'orca'));
  assert.deepEqual([o.menu(), o.$('officeMenu').getAttribute('aria-label')], [['只看 协同作战岛', '整理布局', '换整个区域的形象…'], '协同作战岛']);
  o.pick('只看');
  assert.deepEqual([...o.app.only.ids].sort(), ['session:lead', 'session:w9']);
  // The demo's looks are the demo's: none to change.
  const d = office({ demo: true });
  d.right(...d.floorOf((z) => z.kind === 'standalone'));
  assert.ok(!d.menu().includes('换整个区域的形象…'));
});

test('the meeting room: a crew that could come is called at once, by one click; the size of the office: the one in use marked', () => {
  const o = office();
  const { app, $ } = o;
  const crew = () => app.meetRoom.current?.crew.title;
  o.right(AT.meet);
  assert.deepEqual([o.menu(), $('officeMenu').getAttribute('aria-label'), app.renderer.lastState.hoverId], [['叫来开会 ›', '看详情'], '会议室', MEET_ID]);
  o.pick('叫来开会');
  assert.deepEqual([o.menu(), crew()], [['‹ 叫来开会', '小葵小队', 'kite'], undefined]);
  o.pick('小葵');
  assert.deepEqual([o.menu(), crew(), $('srLive').textContent.trim()], [null, '小葵', '小葵小队正往会议室走。']);
  // Those who meet are not called again; a single other crew by its name; nobody who could: only the details.
  o.right(AT.meet);
  assert.deepEqual(o.menu(), ['叫来开会：kite', '看详情']);
  o.pick('看详情');
  assert.equal(app.selectedId, MEET_ID);
  o.right(AT.meet);
  assert.deepEqual(o.menu(), ['叫来开会：kite'], 'its details are open');
  o.press('Escape');
  app.canvas.focus();
  o.press('ContextMenu');
  assert.deepEqual([o.menu(), $('officeMenu').getAttribute('aria-label')], [['叫来开会：kite'], '会议室'], 'by key too');
  o.pick('叫来开会');
  assert.deepEqual([crew(), $('spSub').textContent], ['kite', '开会中 kite']);
  app.office.meetings.wouldCome = () => ['task:k1'];
  o.right(AT.meet);
  assert.equal(o.menu(), null, 'nothing to do: no menu');
  o.right(...o.floorOf((z) => z.kind === 'meet'));
  assert.deepEqual(o.menu(), FLOOR, 'the floor beside its glass');
  assert.equal($('officeMenu').querySelectorAll('.menu-state').map((x) => x.textContent).join(), '标准');
  // A size counts at once and the menu stays, also when the office moves under it for that; a scroll of one's own closes it.
  o.pick('办公室大小');
  const marked = () => $('officeMenu').querySelectorAll('[data-do]').map((b) => [b.querySelector('.menu-label').textContent, b.getAttribute('role'), b.getAttribute('aria-checked')]);
  assert.deepEqual(marked(), [['标准（默认）', 'menuitemradio', 'true'], ['大：人物看得更清楚', 'menuitemradio', 'false']]);
  const place = [$('officeMenu').style.left, $('officeMenu').style.top];
  o.pick('大：');
  assert.deepEqual([$('officeMenu').style.left, $('officeMenu').style.top], place);
  o.fire($('scroller'), 'scroll');
  assert.deepEqual([app.prefs.size, marked().map((x) => x[2])], ['large', ['false', 'true']]);
  o.back();
  assert.deepEqual([o.menu(), $('officeMenu').querySelectorAll('.menu-state').map((x) => x.textContent).join()], [FLOOR, '大'], 'and the entry says it');
  app.officeMenu.staying = 0;
  o.fire($('scroller'), 'scroll');
  assert.equal(o.menu(), null);
});

test('a crew is called from anybody in it, and from its own area: only theirs is offered', () => {
  const o = office();
  const crew = () => o.app.meetRoom.current?.crew.title;
  o.right(AT.b1);
  o.pick('叫来开会');
  assert.equal(crew(), '小葵');
  o.right(AT.b1);
  assert.ok(!o.menu().some((x) => x.startsWith('叫来开会')), 'they sit together already');
  o.press('Escape');
  o.right(AT.kite);
  o.pick('叫来开会');
  assert.equal(crew(), 'kite');
  o.right(AT.boat);
  assert.ok(!o.menu().some((x) => x.startsWith('叫来开会')), 'too few there');
});

test('while arranging only the areas count: to the front, done, back to the automatic order', () => {
  const o = office();
  o.app._setArrange(true);
  o.right(AT.kite);
  assert.deepEqual(o.menu(), ['移到最前面', '完成整理', '恢复自动排列']);
  o.right(AT.k1);
  assert.deepEqual(o.menu(), ['完成整理', '恢复自动排列', ...FLOOR.slice(1)], 'nobody by themselves');
  o.pick('完成整理');
  assert.equal(o.app.arrange.on, false);
});

test('one more entry is one more line in its list; seven at most, and a thin line only between two of them', () => {
  const o = office();
  const { floor } = OFFICE_MENU;
  const own = floor.slice();
  try {
    floor.push(null, { id: 'x1', word: 'search', can: () => false }, null, { id: 'x2', word: () => '浇花', run: (app, at, box) => { o.got = [app === o.app, at.kind, box.width]; } }, null);
    o.right(AT.floor, 1);
    assert.deepEqual(o.menu(), [...FLOOR, '—', '浇花']);
    o.pick('浇花');
    assert.deepEqual(o.got, [true, 'floor', 10]);
    for (let i = 0; i < 9; i++) floor.push({ id: 'y' + i, word: 'search' });
    assert.equal(menuFor(o.app, { kind: 'floor' }).filter(Boolean).length, MENU_MAX);
  } finally {
    floor.splice(0, floor.length, ...own);
  }
});

test('somebody of a team at work together: by the area\'s name on their card and in their details, as in the lists of what can go in a requirement; a worker opens the conversation of its lead', async () => {
  const o = office();
  const { app, $ } = o;
  const mate = (id, orcaRole, more) => ({ id, kind: 'orca', orcaRole, title: `队里的 ${id}`, phase: 'running', lastActivityAt: o.now, ...more });
  const snap = snapshot(o.now);
  snap.projects.items[1].tasks[0].orcaRole = 'lead';
  snap.sessions.items.push(mate('lead', 'lead', { companionId: 'b1' }), mate('w8', 'worker', { parentId: 'k1' }), mate('w9', 'worker', { parentId: 'lead' }));
  app._ingest(snap);
  const card = (id) => { app._setHover(null); app._setHover(id); return $('hovercard').querySelector('.hc-meta').textContent.split(' · ').slice(0, -1); };
  assert.deepEqual([card('session:w9'), card('session:lead'), card('task:k1')], [['协同作战岛'], ['小葵派的', '协同作战岛'], ['kite']], 'a project\'s task by its project');
  app.prefs.details = 'list'; // as a card: test/app/detailscard.test.js
  app._select('session:w9');
  assert.equal($('spSub').textContent, '对话 · 协同作战岛');
  const groups = app.bench.reqs.rows();
  assert.deepEqual(groups.map((g) => g.label), ['协同作战岛', 'boat', 'kite', '零散会话', '画室（其他电脑）']);
  assert.equal(new Set(groups[0].rows.map((r) => r.where)).size, 1);
  const opened = () => { const { target } = o.asked.at(-1)[1]; return [target.kind, target.taskId || target.sessionId, target.fallbackCompanionId]; };
  for (const [id, to] of [['w8', ['task', 'k1', undefined]], ['w9', ['session', 'lead', 'b1']]]) {
    app._select(`session:${id}`);
    o.click($('spOpen'));
    await settle();
    assert.deepEqual(opened(), to, id);
  }
});

// ── Where it opens, and how it goes ──

test('beside the pointer, right and below; near an edge on its other side, always inside the window', () => {
  const view = { w: 800, h: 600 };
  const size = { w: 200, h: 250 };
  assert.deepEqual(menuPlace({ x: 100, y: 100 }, size, view), { x: 100, y: 100, left: false, up: false });
  assert.deepEqual(menuPlace({ x: 700, y: 100 }, size, view), { x: 500, y: 100, left: true, up: false });
  assert.deepEqual(menuPlace({ x: 100, y: 500 }, size, view), { x: 100, y: 250, left: false, up: true });
  assert.deepEqual(menuPlace({ x: 150, y: 200 }, size, { w: 300, h: 300 }), { x: 92, y: 42, left: false, up: false }, 'no room on either side: as far as it goes');
  assert.deepEqual(menuPlace({ x: 2, y: 3 }, { w: 200, h: 900 }, view), { x: 8, y: 8, left: false, up: false });
  // What comes in stays on the side the menu is on, though it would fit on the other one.
  const side = { left: true, up: true };
  assert.deepEqual(menuPlace({ x: 500, y: 400 }, { w: 200, h: 90 }, view), { x: 500, y: 400, left: false, up: false });
  assert.deepEqual(menuPlace({ x: 500, y: 400 }, { w: 200, h: 90 }, view, side), { x: 300, y: 310, ...side });
  assert.deepEqual(menuPlace({ x: 120, y: 100 }, size, view, side), { x: 8, y: 8, ...side }, 'inside the window all the same');
  // Under something 30 × 24 (with a little room either side of it): over that near the foot of the window, and never beside it.
  const from = { w: 30, h: 24 };
  assert.deepEqual(menuPlace({ x: 100, y: 100, from }, size, view), { x: 100, y: 100, left: false, up: false });
  assert.deepEqual(menuPlace({ x: 700, y: 100, from }, size, view), { x: 592, y: 100, left: false, up: false }, 'in from the edge');
  assert.deepEqual(menuPlace({ x: 100, y: 500, from }, size, view), { x: 100, y: 226, left: false, up: true });
  assert.deepEqual(menuPlace({ x: 100, y: 270, from }, size, { w: 800, h: 500 }), { x: 100, y: 242, left: false, up: false }, 'not where it would not fit over it');
});

test('the browser\'s own menu does not come up in the office; text fields, marked text and the workbench keep it', () => {
  const o = office();
  const { $, fire, app, win } = o;
  assert.equal(o.right(AT.k1).defaultPrevented, true);
  assert.deepEqual([$('officeMenu').style.left, $('officeMenu').style.top], [AT.k1 + 'px', '300px'], 'ours, at the pointer');
  assert.equal(fire(o.rows()[0], 'contextmenu').defaultPrevented, true, 'nor over ours');
  app.officeMenu.close();
  for (const el of [$('moreToggle'), $('stats'), $('spTitle')]) {
    assert.equal(fire(el, 'contextmenu').defaultPrevented, true);
    assert.equal(o.menu(), null, 'and ours is the office\'s');
  }
  for (const el of [$('noteNew'), $('reqBody')]) assert.equal(fire(el, 'contextmenu').defaultPrevented, false);
  win.getSelection = () => 'marked';
  assert.equal(fire($('spSay'), 'contextmenu').defaultPrevented, false);
  assert.equal(o.right(AT.k1).defaultPrevented, true);
  delete win.getSelection;
});

test('by keyboard: the Menu key or Shift+F10 for whoever is selected; arrows, Home, End, Enter; Esc and Tab give the focus back', () => {
  const o = office();
  const { $, app, doc, press } = o;
  const at = () => doc.activeElement.textContent;
  app.canvas.focus();
  app._select('task:k2');
  assert.equal(press('F10', { shift: true }).defaultPrevented, true);
  assert.equal($('officeMenu').getAttribute('aria-label'), '选线');
  assert.equal(at(), '在 Cindy 里打开', 'on the first');
  press('ArrowUp');
  assert.equal(at(), '复制链接');
  press('ArrowDown');
  assert.equal(at(), '在 Cindy 里打开');
  press('End');
  press('ArrowUp');
  assert.equal(at(), '复制标题');
  press('Home');
  assert.equal(at(), '在 Cindy 里打开');
  press('Escape');
  assert.deepEqual([o.menu(), doc.activeElement.id, app.selectedId], [null, 'office', 'task:k2'], 'closed, and nothing else');
  // Into what is behind an entry and back to it, by Enter or the right arrow, by Escape or the left one.
  o.put('task:o1');
  press('ContextMenu');
  for (const [on, off] of [['Enter', 'Escape'], ['ArrowRight', 'ArrowLeft']]) {
    press('Home');
    press('ArrowDown');
    assert.equal(at(), '归到需求');
    press(on);
    assert.deepEqual([o.menu(), at()], [['‹ 归到需求', '放风筝', '—', '＋ 新建需求 ›'], '放风筝'], on);
    press('ArrowUp');
    assert.equal(at(), '归到需求', 'the way back is a row like the others');
    press(off);
    assert.deepEqual([o.menu()[0], at()], ['在 Cindy 里打开', '归到需求'], off);
  }
  press('ArrowLeft');
  assert.ok(o.menu(), 'nothing to go back to: the left arrow does nothing');
  press('Escape');
  assert.deepEqual([o.menu(), doc.activeElement.id], [null, 'office']);
  press('ContextMenu');
  press('Tab');
  assert.deepEqual([o.menu(), doc.activeElement.id], [null, 'office']);
  app._select(BOARD_ID);
  press('ContextMenu');
  assert.deepEqual(o.menu(), ['写便签']);
  press('Escape');
  app._select(null);
  press('ContextMenu');
  assert.deepEqual(o.menu(), FLOOR, 'nobody selected: the floor');
  press('Escape');
  press('F10');
  assert.equal(o.menu(), null, 'F10 alone is not it');
});

test('by mouse no entry looks picked, and the focus goes back to where it was before the press', () => {
  const o = office();
  const { $, app, doc, press } = o;
  $('moreToggle').focus();
  o.right(AT.k1);
  assert.equal(doc.activeElement.id, 'officeMenu');
  press('ArrowDown');
  assert.equal(doc.activeElement.textContent, '在 Cindy 里打开', 'the arrows begin at the first');
  press('Escape');
  assert.equal(doc.activeElement.id, 'moreToggle');
  doc.focusOn(null);
  o.right(AT.k1);
  press('Escape');
  assert.equal(doc.activeElement, doc.body, 'nowhere, as before: no frame round the whole office');
  o.right(AT.k1);
  o.fire($('officeLayer'), 'pointerdown', { button: 0 });
  assert.equal(doc.activeElement.id, 'office');
  assert.equal(app.selectedId, null);
});

test('it goes with a click beside it, which does nothing else, with scrolling, another size, another window, and with its person', () => {
  const o = office();
  const { $, app, fire, win } = o;
  const open = (x = AT.k1) => { o.right(x); assert.ok(o.menu()); };
  open();
  fire($('officeMenu'), 'pointerdown', { button: 0 });
  assert.ok(o.menu(), 'not with a press on it');
  assert.equal(fire($('officeLayer'), 'mousedown', { button: 0 }).defaultPrevented, true, 'the focus is not taken');
  for (const go of [() => fire($('officeLayer'), 'pointerdown', { button: 0 }), () => fire($('officeLayer'), 'wheel'), () => fire($('scroller'), 'scroll'), () => fire(win, 'resize'), () => fire(win, 'blur'), () => app._openSearch(), () => o.feed({ without: ['k1', 'w1'] })]) {
    open();
    go();
    assert.equal(o.menu(), null, String(go));
    app._closeSearch();
  }
  // Two fingers on the trackpad are for the office under it, not for the page; plain scrolling only closes.
  const steps = [];
  app._stepSize = (by) => steps.push(by);
  for (const [ctrlKey, want] of [[false, []], [true, [1]]]) {
    open();
    const ev = fire($('officeLayer'), 'wheel', { ctrlKey, deltaY: -40 });
    assert.deepEqual([ev.defaultPrevented, steps, o.menu()], [ctrlKey, want, null]);
  }
  open(AT.k2);
  o.feed();
  assert.ok(o.menu(), 'a new snapshot with them in it changes nothing');
  o.right(...o.floorOf((z) => z.kind === 'remote'));
  o.feed({ without: ['dev::r/1'] });
  assert.equal(o.menu(), null, 'an area that is gone');
});

test('the one it is about, or the area, is marked while it is open; no card meanwhile', () => {
  const o = office();
  const { app, $ } = o;
  const last = () => app.renderer.lastState;
  app._pointTo('task:k1');
  assert.equal($('hovercard').hidden, false);
  o.right(AT.k1);
  assert.deepEqual([$('hovercard').hidden, last().hoverId, last().hoverDesk, last().area], [true, 'task:k1', true, null]);
  o.right(AT.kite);
  assert.deepEqual([last().hoverId, last().area], [null, 'project:/code/kite']);
  app.officeMenu.close();
  assert.deepEqual([last().hoverId, last().area], [null, null]);
});

test('by touch: a finger held still for half a second; not one that moves, lifts early or pets the cat; what it leaves behind is no click', () => {
  const o = office();
  const { app, fire } = o;
  const c = app.canvas;
  const finger = (type, x, y = 300, isPrimary = true) => fire(c, type, { pointerType: 'touch', isPrimary, button: 0, clientX: x, clientY: y });
  /** A frame of the office, the finger down for so long. */
  const held = (ms) => {
    if (app.officeMenu.held) app.officeMenu.held.t0 = Date.now() - ms;
    app._frame();
  };
  finger('pointerdown', AT.k1);
  held(300);
  assert.equal(o.menu(), null);
  held(520);
  assert.equal(o.$('officeMenu').getAttribute('aria-label'), '画风筝');
  fire(c, 'contextmenu', { clientX: AT.k2, clientY: 300 });
  assert.equal(o.$('officeMenu').getAttribute('aria-label'), '画风筝', 'the browser\'s own word of it changes nothing');
  finger('pointerup', AT.k1);
  assert.equal(fire(c, 'click', { detail: 1, clientX: AT.k2, clientY: 300 }).defaultPrevented, true);
  assert.deepEqual([Boolean(o.menu()), app.selectedId], [true, null]);
  app.officeMenu.close();
  for (const after of [() => finger('pointermove', AT.k1 + 20), () => finger('pointerup', AT.k1), () => finger('pointercancel', AT.k1), () => finger('pointerdown', AT.k2, 300, false)]) {
    finger('pointerdown', AT.k1);
    after();
    held(900);
    assert.equal(o.menu(), null, String(after));
  }
  app.petPress = { id: 1, t0: 0 };
  finger('pointerdown', AT.floor);
  held(900);
  o.right(AT.floor);
  assert.equal(o.menu(), null, 'the cat');
  app.petPress = null;
  finger('pointerdown', AT.k1);
  finger('pointerup', AT.k1);
  fire(c, 'click', { detail: 1, clientX: AT.k1, clientY: 300 });
  assert.equal(app.selectedId, 'task:k1', 'a tap selects as ever');
});

// ── Those an area has no desk for ──

test('the "+3" behind an area\'s name says what it is when pointed at; a press lists them, the latest first, with when and how they stand; one picked opens in Cindy', async () => {
  const o = office({ more: 12 });
  const { $, app, fire } = o;
  const [old9, untitled, old11] = app.model.teams.find((t) => t.title === 'kite').rest;
  old11.quiet = false;
  fire(app.canvas, 'mousemove', { clientX: AT.more, clientY: 300 });
  assert.deepEqual([$('labelTip').hidden, $('labelTip').textContent], [false, 'kite · 另有 3 个较早的任务没排上工位']);
  assert.deepEqual([app.canvas.style.cursor, app.renderer.lastState.rest], ['pointer', 'project:/code/kite']);
  fire(app.canvas, 'mousemove', { clientX: AT.kite, clientY: 300 });
  assert.deepEqual([$('labelTip').textContent.includes('另有 3 个较早的任务没排上工位'), app.renderer.lastState.rest], [true, ''], 'the name says so too');
  assert.equal(o.menu(), null, 'nothing opens by itself');
  o.clicks(AT.more);
  assert.deepEqual(o.menu(), ['‹ 另有 3 个较早的任务没排上工位', '旧任务 9', '未命名任务', '旧任务 11']);
  assert.deepEqual([$('labelTip').hidden, app.selectedId], [true, null]);
  const menu = $('officeMenu');
  assert.equal(menu.getAttribute('aria-label'), '另有 3 个较早的任务没排上工位');
  assert.deepEqual([app.renderer.lastState.rest, app.renderer.lastState.area], ['project:/code/kite', 'project:/code/kite'], 'marked, with its area, while it is open');
  const parts = o.rows().slice(1).map((b) => [b.querySelector('.menu-ago').textContent, b.querySelector('.menu-state').textContent, b.querySelector('.req-dot').className]);
  assert.deepEqual(o.rows().slice(1).map((b) => b.querySelector('.menu-label').getAttribute('title')), ['旧任务 9', null, '旧任务 11'], 'all of it, should it be cut');
  assert.deepEqual(parts, [['5 天前', '安静', 'req-dot quiet'], ['5 天前', '安静', 'req-dot quiet'], ['6 天前', '做完了', 'req-dot done']]);
  o.pick('旧任务 9');
  await settle();
  assert.deepEqual([o.menu(), o.asked.at(-1)], [null, ['open', { target: { kind: 'task', taskId: 'old9' } }]]);
  assert.deepEqual([app.selectedId, old9.id, untitled.title], [null, 'task:old9', '']);
  // What there is to say when it does not work stands over the office: there is no panel of theirs.
  o.reply = { ok: false, error: 'NO_SUCH_TASK' };
  o.clicks(AT.more);
  o.pick('旧任务 11');
  await settle();
  assert.equal($('notice').textContent, '没能打开：NO_SUCH_TASK');
});

test('that list goes with a press beside it, with Esc and when everybody has a desk; not with the second press of a double click', () => {
  const o = office({ more: 12 });
  const { $, app, fire, press } = o;
  const layer = $('officeLayer');
  const mine = app.officeMenu;
  o.clicks(AT.more);
  o.clicks(AT.more, 2, layer);
  assert.ok(o.menu(), 'where the first press opened it');
  mine.since -= 1000;
  fire(layer, 'pointerdown', { button: 0 });
  assert.deepEqual([o.menu(), app.renderer.lastState.rest], [null, '']);
  o.clicks(AT.more);
  press('Escape');
  assert.equal(o.menu(), null);
  o.clicks(AT.more);
  o.feed({ more: 12 });
  assert.equal(o.menu().length, 4, 'a new snapshot leaves it');
  o.feed({ more: 9 });
  assert.equal(o.menu(), null, 'nobody is left without a desk');
  fire(app.canvas, 'mousemove', { clientX: AT.more, clientY: 300 });
  assert.equal($('labelTip').hidden, true);
  // A menu of something else is as wide and as high as ever.
  o.feed({ more: 12 });
  o.clicks(AT.more);
  assert.equal($('officeMenu').classList.contains('is-rest'), true);
  press('Escape');
  o.right(AT.k1);
  assert.equal($('officeMenu').classList.contains('is-rest'), false);
});

test('a finger may be a little beside it, but not on somebody or on a buddy\'s name; while arranging it is no button', () => {
  const o = office({ more: 12 });
  const { app, fire, press } = o;
  const tap = (x, pointerType) => fire(app.canvas, 'click', { detail: 1, clientX: x, clientY: 300, pointerType });
  tap(AT.more + 28, 'mouse');
  assert.equal(o.menu(), null, 'the mouse is exact');
  tap(AT.more + 28, 'touch');
  assert.equal(o.menu().length, 4);
  press('Escape');
  tap(AT.name, 'touch'); // 8 px left of it
  assert.deepEqual([o.menu(), app.selectedId], [null, 'companion:b2']);
  app._select(null);
  app._setArrange(true);
  tap(AT.more, 'mouse');
  assert.equal(o.menu(), null);
});

test('by keyboard: Tab stops at it before the desks of its area, Enter opens it on the first, arrows and Enter pick one; Esc closes it, then leaves it', async () => {
  const o = office({ more: 12 });
  const { $, app, doc, press } = o;
  const stop = 'project:/code/kite';
  const at = () => doc.activeElement.querySelector('.menu-label')?.textContent;
  app.canvas.focus();
  const order = app._navOrder();
  const i = order.indexOf('rest:' + stop);
  assert.ok(i > 0 && order.slice(i + 1).filter((id) => /^task:(k|old)/.test(id)).length === 12, 'its twelve desks come after it');
  const was = order[i - 1];
  app._select(was);
  assert.equal(press('Tab').defaultPrevented, true);
  assert.deepEqual([app.restStop, app.selectedId, app.renderer.lastState.rest, app.renderer.lastState.area], [stop, null, stop, stop]);
  assert.equal($('srLive').textContent, 'kite：另有 3 个较早的任务没排上工位，按回车看是哪些');
  press('Enter');
  assert.equal(at(), '旧任务 9');
  press('ArrowUp');
  assert.equal(at(), '旧任务 11');
  press('Escape');
  assert.deepEqual([o.menu(), doc.activeElement.id, app.restStop], [null, 'office', stop], 'back where it was opened');
  press(' ');
  press('ArrowDown');
  assert.equal(at(), '未命名任务');
  press('Enter');
  await settle();
  assert.deepEqual([o.menu(), o.asked.at(-1)[1].target.taskId, app.restStop], [null, 'old10', stop]);
  press('Tab');
  assert.deepEqual([app.restStop, app.selectedId], ['', order[i + 1]]);
  press('Tab', { shift: true });
  assert.deepEqual([app.restStop, app.selectedId], [stop, null]);
  // 「只看」 goes on for the first Esc, as with somebody's details; an area that is faded has no stop.
  app._setOnly({ kind: 'area', id: stop });
  assert.ok(app._navOrder().includes('rest:' + stop));
  press('Escape');
  assert.deepEqual([app.restStop, Boolean(app.only)], ['', true]);
  app._setOnly({ kind: 'area', id: 'project:/code/boat' });
  assert.ok(!app._navOrder().includes('rest:' + stop));
  app._setOnly(null);
  // Gone with the focus, and when everybody has a desk.
  press('Tab');
  while (app.restStop !== stop) press('Tab');
  doc.focusOn($('moreToggle'));
  assert.equal(app.restStop, '');
  app.canvas.focus();
  app._goRest(stop);
  o.feed({ more: 2 });
  assert.equal(app.restStop, '');
});

test('for screen readers the area with it is a line of the list of everybody; one is one, and conversations are called that', () => {
  const o = office({ more: 12 });
  const { $, app } = o;
  const lines = () => $('srList').children.map((li) => li.textContent).filter((s) => s.includes('没排上工位'));
  assert.deepEqual(lines(), ['kite — 另有 3 个较早的任务没排上工位']);
  o.feed({ more: 10 });
  assert.deepEqual(lines(), ['kite — 另有 1 个较早的任务没排上工位']);
  const team = app.model.teams.find((t) => t.title === 'kite');
  team.rest[0].kind = 'session';
  assert.equal(app._restLine(team.id), '另有 1 个较早的会话没排上工位');
  app.t = makeT('en');
  assert.equal(app._restLine(team.id), '1 earlier conversation has no desk');
  team.rest.push(team.rest[0]);
  assert.equal(app._restLine(team.id), '2 earlier conversations have no desk');
  for (const e of team.rest) e.kind = 'task';
  assert.equal(app._restLine(team.id), '2 earlier tasks have no desk');
  assert.equal(app._restLine('project:/code/boat'), '');
});

// ── The double click ──

test('a double click opens someone in Cindy as the button in their details does; the first click selects at once', async () => {
  const o = office();
  const { app, $ } = o;
  o.clicks(AT.k1);
  assert.deepEqual([app.selectedId, $('sidepanel').hidden, o.asked.length], ['task:k1', false, 0]);
  o.clicks(AT.k1, 2);
  await settle();
  assert.deepEqual(o.asked, [['open', { target: { kind: 'task', taskId: 'k1' } }]]);
  // The panel that came up is under the pointer: the second click is not its own, and marks no word.
  for (const on of ['spClose', 'spLook']) {
    o.clicks(AT.o1);
    assert.deepEqual(o.clicks(AT.o1, 2, $(on)), [true, true]);
    await settle();
    assert.deepEqual([o.asked.at(-1)[1].target.taskId, app.selectedId, $('sidepanel').hidden, Boolean(app.lookOpen)], ['o1', 'task:o1', false, false], on);
  }
  assert.equal(o.asked.length, 3);
  // The office scrolls for the panel between the two: somebody else is under the pointer by then.
  const select = app._select.bind(app);
  app._select = (...a) => {
    select(...a);
    app.canvas.getBoundingClientRect = () => ({ left: 1, top: 0, right: 11, bottom: 10, width: 10, height: 10, x: 1, y: 0 });
  };
  o.clicks(AT.k2);
  o.clicks(AT.k2, 2);
  await settle();
  assert.deepEqual([o.asked.at(-1)[1].target.taskId, app.selectedId], ['k2', 'task:k2']);
  delete app._select;
  delete app.canvas.getBoundingClientRect;
  // The same words when it does not work, in the same place.
  o.reply = { ok: false, error: 'NO_WAY' };
  o.clicks(AT.k2);
  o.clicks(AT.k2, 2);
  await settle();
  const said = $('spError').textContent;
  $('spError').textContent = '';
  await app._openSelected();
  assert.ok(said && said === $('spError').textContent, said);
  // On a desk with helpers' "+2": whoever's desk it is.
  o.clicks(AT.fold);
  o.clicks(AT.fold, 2);
  await settle();
  assert.equal(o.asked.at(-1)[1].target.taskId, 'k1');
});

test('two clicks that are none together open nobody: slow ones, elsewhere, on the board or the floor, a word marked later in the panel', async () => {
  const o = office();
  const { app, $, fire } = o;
  o.clicks(AT.k1);
  o.clicks(AT.k1);
  o.clicks(AT.k2 + 40, 2);
  for (const x of [AT.board, AT.meet, AT.floor]) {
    o.clicks(x);
    o.clicks(x, 2);
  }
  // Someone selected; seconds later a word in the panel at that very place is marked by a double click.
  o.clicks(AT.k1);
  o.clicks(AT.k1, 1, $('spTitle'));
  assert.deepEqual(o.clicks(AT.k1, 2, $('spTitle')), [false, false]);
  app._setArrange(true);
  o.clicks(AT.k1);
  o.clicks(AT.k1, 2);
  await settle();
  assert.deepEqual(o.asked, []);
  fire(app.canvas, 'dblclick', { detail: 2, clientX: AT.k1, clientY: 300 });
  assert.deepEqual(o.asked, []);
});

// ── What the entries do ──

test('open, details, title and link: the link as Cindy has it, with the computer when it is another one', async () => {
  const o = office();
  const { app, $ } = o;
  o.right(AT.k2);
  o.pick('在 Cindy 里打开');
  await settle();
  assert.deepEqual([o.asked[0], app.selectedId], [['open', { target: { kind: 'task', taskId: 'k2' } }], 'task:k2']);
  o.right(AT.o1);
  o.pick('看详情');
  assert.equal($('spTitle').textContent, '补漏');
  o.right(AT.r1);
  o.pick('复制标题');
  o.right(AT.r1);
  o.pick('复制链接');
  await settle();
  assert.deepEqual(o.copied, ['渲染', 'cindy://session/r%2F1?device=dev']);
  assert.deepEqual($('stage').querySelectorAll('.co-notice-title').map((x) => x.textContent), ['标题已复制', '链接已复制']);
  assert.equal(sessionLink(app.model.entities.get('task:k1')), 'cindy://session/k1');
  assert.equal(sessionLink(app.model.entities.get('companion:b1')), '');
  assert.equal(sessionLink(app.model.entities.get('session:w1')), '');
  o.doc.execCommand = () => false;
  o.right(AT.k1);
  o.pick('复制标题');
  await settle();
  assert.equal($('stage').querySelectorAll('.co-notice-title').at(-1).textContent, '没能复制');
  app.notices.dispose();
});

test('「归到需求」 in the menu itself, the panel left alone: put in one there, taken out again, gone with a scroll or with the task', () => {
  const o = office();
  const { app, $, fire } = o;
  const inside = () => app.reqs[0].members.includes(reqMemberKey('task:k1'));
  o.put('task:o1');
  o.right(AT.k1, 200);
  o.pick('归到需求');
  assert.deepEqual([o.menu(), $('officeMenu').style.left, $('officeMenu').style.top, $('sidepanel').hidden, $('reqMenu').hidden], [['‹ 归到需求', '放风筝', '—', '＋ 新建需求 ›'], AT.k1 + 'px', '200px', true, true]);
  o.feed();
  assert.ok(o.menu(), 'it stays through a new snapshot');
  o.pick('放风筝');
  assert.deepEqual([inside(), o.menu(), $('srLive').textContent.trim()], [true, null, '「画风筝」归到了需求「放风筝」']);
  o.right(AT.k1);
  o.pick('换个需求');
  assert.deepEqual([o.menu(), $('officeMenu').querySelectorAll('[data-do]')[0].getAttribute('aria-checked')], [['‹ 换个需求', '放风筝', '—', '＋ 新建需求 ›', '不归需求'], 'true']);
  o.pick('不归需求');
  assert.deepEqual([inside(), o.menu()], [false, null]);
  for (const go of [() => fire($('scroller'), 'scroll'), () => o.feed({ without: ['k1', 'w1'] })]) {
    o.feed();
    o.right(AT.k1);
    o.pick('归到需求');
    go();
    assert.equal(o.menu(), null, String(go));
  }
});

test('a new requirement named in the menu: the field has the focus, Enter or its button makes it, one way back at a time; what is typed survives another window', () => {
  const o = office();
  const { app, $, fire, press, doc, win } = o;
  const field = () => $('officeMenu').querySelector('.menu-page input');
  // None yet: the field at once.
  o.right(AT.k1);
  o.pick('归到需求');
  assert.deepEqual([o.menu(), doc.activeElement === field(), $('officeMenu').getAttribute('role')], [['‹ 新建需求', '[ ]'], true, 'dialog']);
  assert.equal(fire(field(), 'mousedown', { button: 0 }).defaultPrevented, false, 'a press in it sets the cursor');
  press('Enter');
  assert.deepEqual([app.reqs.length, Boolean(o.menu())], [0, true], 'without a name nothing is made');
  field().value = '画一只大的';
  fire(win, 'blur');
  assert.equal(field().value, '画一只大的');
  press('Enter');
  assert.deepEqual([app.reqs.map((q) => [q.name, q.members]), o.menu()], [[['画一只大的', [reqMemberKey('task:k1')]]], null]);
  // From the list of those there are; back one step at a time.
  o.right(AT.k2);
  o.pick('归到需求');
  o.pick('新建需求');
  assert.deepEqual(o.menu(), ['‹ 新建需求', '[ ]']);
  press('Escape');
  assert.deepEqual(o.menu(), ['‹ 归到需求', '画一只大的', '—', '＋ 新建需求 ›']);
  o.back();
  assert.deepEqual([o.menu()[0], $('officeMenu').getAttribute('role')], ['在 Cindy 里打开', 'menu']);
  o.pick('归到需求');
  o.pick('新建需求');
  field().value = '选线';
  fire($('officeMenu').querySelector('[data-req-form="create"]'), 'click', { detail: 1 });
  assert.deepEqual([app.reqs.map((q) => q.name), o.menu()], [['画一只大的', '选线'], null]);
});

test('an area to the front of its band, kept as an order made by hand; the look of someone who is not selected; the windows', () => {
  const o = office();
  const { app, $ } = o;
  const names = () => app.layout.zones.filter((z) => z.kind === 'team').sort((a, b) => a.y - b.y || a.x - b.x).map((z) => z.team.title);
  assert.deepEqual(names(), ['boat', 'kite']);
  o.right(AT.kite);
  o.pick('移到最前面');
  assert.deepEqual(names(), ['kite', 'boat']);
  assert.ok(app.prefs.arranged && app.saved.includes('order'));
  assert.equal(app.arrange.sel, null);
  o.right(AT.kite);
  assert.ok(!o.menu().includes('移到最前面'));
  o.pick('换整个区域的形象');
  assert.deepEqual([$('lookLayer').hidden, /kite/.test($('lookTitle').textContent), app.selectedId], [false, true, null]);
  app._closeLook();
  o.right(...o.floorOf((z) => z.kind === 'me'));
  o.pick('形象库');
  assert.equal($('galleryLayer').hidden, false);
  app._closeGallery();
  o.right(AT.floor, 1);
  o.pick('搜索');
  assert.equal($('searchLayer').hidden, false);
  app._closeSearch();
  o.right(AT.floor, 1);
  o.pick('更多');
  assert.equal($('moreMenu').hidden, false);
  o.right(AT.board);
  assert.equal($('moreMenu').hidden, true, 'one menu at a time');
  o.pick('写便签');
  assert.deepEqual([app.selectedId, o.doc.activeElement.id], [BOARD_ID, 'noteNew']);
});

// ── 「只看」 ──

test('「只看」 a project: a chip with its name, the counters of those alone, a click on one goes only through them; the chip ends it', () => {
  const o = office();
  const { app, $ } = o;
  const counts = () => ['waiting', 'errors', 'busy', 'teams', 'companions'].map((k) => o.stat(k)?.querySelector('b').textContent);
  assert.deepEqual([counts(), o.stat('only')], [['1', '1', '5', '4', '2'], null]);
  o.right(AT.kite);
  o.pick('只看这个项目');
  assert.deepEqual([...app.renderer.lastState.only.ids].sort(), ['session:w1', 'task:k1', 'task:k2', 'task:k3']);
  assert.equal($('stats').children[0], o.stat('only'), 'before the counters');
  assert.deepEqual([o.stat('only').textContent, o.stat('only').getAttribute('aria-label')], ['只看 kite✕', '只看 kite，点一下看全部']);
  assert.deepEqual(counts(), ['1', undefined, '2', '1', '0']);
  assert.match($('srLive').textContent, /只看 kite/);
  const seen = [];
  for (let i = 0; i < 3; i++) { o.click(o.stat('busy')); seen.push(app.selectedId); }
  assert.ok(seen.every((id) => ['task:k1', 'task:k3', 'session:w1'].includes(id)) && new Set(seen).size === 3, seen.join());
  o.click(o.stat('waiting'));
  assert.equal(app.selectedId, 'task:k2');
  assert.match($('tip-stat-only').textContent, /变淡/);
  o.right(AT.kite);
  assert.equal(o.menu()[0], '看全部', 'and the way back in the menu');
  app.officeMenu.close();
  o.click(o.stat('only'));
  assert.deepEqual([app.only, o.stat('only'), counts()], [null, null, ['1', '1', '5', '4', '2']]);
});

test('someone in more than one thing: the choices in the menu\'s place, the one on marked, with the way back', () => {
  const o = office();
  const { app, $ } = o;
  o.put('task:k1', 'task:o1');
  o.right(AT.k1);
  o.pick('只看');
  assert.deepEqual(o.menu(), ['‹ 只看', 'kite', '需求「放风筝」']);
  o.pick('放风筝');
  assert.deepEqual([...app.only.ids].sort(), ['session:w1', 'task:k1', 'task:o1']);
  assert.equal(o.stat('only').querySelector('.stat-label').textContent, '只看 放风筝');
  o.right(AT.k1);
  o.pick('只看');
  assert.deepEqual(o.menu(), ['‹ 只看', 'kite', '需求「放风筝」', '看全部']);
  assert.deepEqual($('officeMenu').querySelectorAll('[data-do]').map((b) => b.getAttribute('aria-checked')), ['false', 'true', null]);
  o.pick('看全部');
  assert.equal(app.only, null);
  o.right(AT.o2);
  o.pick('只看');
  assert.deepEqual(o.menu(), ['‹ 只看', 'boat', '小葵和派出的任务']);
});

test('Esc ends it, the details first; Tab goes through those looked at and whoever needs the owner', () => {
  const o = office();
  const { app, press, doc } = o;
  app.canvas.focus();
  app._setOnly({ kind: 'buddy', id: 'companion:b2' });
  const seen = [];
  for (let i = 0; i < 9; i++) { press('Tab'); seen.push(app.selectedId); }
  assert.deepEqual([...new Set(seen)].sort(), [BOARD_ID, MEET_ID, 'companion:b2', 'task:k2', 'task:o1'].sort());
  press('Escape');
  assert.deepEqual([app.selectedId, Boolean(app.only)], [null, true]);
  press('Escape');
  assert.equal(app.only, null);
  app._setOnly({ kind: 'buddy', id: 'companion:b2' });
  doc.focusOn(null);
  press('Escape');
  assert.equal(app.only, null, 'with the focus nowhere too');
  app._setOnly({ kind: 'buddy', id: 'companion:b2' });
  o.right(AT.k1);
  press('Escape');
  assert.ok(app.only && !o.menu(), 'a menu takes its own Esc');
  app._openSearch();
  press('Escape');
  assert.ok(app.only && !app.searchOpen, 'so does a window');
});

test('it ends when nothing of it is left: the area gone, the requirement done; and with other data. It is not kept', () => {
  const o = office();
  const { app } = o;
  app._setOnly({ kind: 'area', id: 'remote:dev' });
  o.feed();
  assert.ok(app.only);
  o.feed({ without: ['dev::r/1'] });
  assert.deepEqual([app.only, o.stat('only')], [null, null]);
  o.feed();
  o.put('task:k1');
  app._setOnly({ kind: 'req', id: 'reqa0001' });
  app._reqOp({ kind: 'rename', id: 'reqa0001', name: '放大风筝' });
  assert.equal(o.stat('only').querySelector('.stat-label').textContent, '只看 放大风筝');
  app._reqOp({ kind: 'accept', ids: ['reqa0001'], now: Date.now() });
  assert.deepEqual([app.only, o.stat('only')], [null, null]);
  app._setOnly({ kind: 'area', id: 'standalone' });
  app._toggleDemo();
  assert.ok(app.model.teams.some((t) => t.id === 'standalone'), 'the demo has conversations of its own');
  assert.equal(app.only, null);
  assert.ok(!app.saved.some((k) => /only/.test(k)));
  app._setOnly({ kind: 'req', id: 'none0000' });
  assert.equal(app.only, null, 'nothing to look at: nothing happens');
});

test('from the menu of a card in the requirement window: the office alone with it, and back; not for one with nobody here', () => {
  const o = office();
  const { app, $, click, doc } = o;
  o.put('task:k1');
  app.reqs = applyReqOp(app.reqs, { kind: 'add', id: 'reqb0002', name: '没人的', now: 2, members: [] });
  app._reqsChanged();
  app.bench.open('reqs', { whole: true });
  const more = (id) => $('reqList').querySelectorAll('[data-role="menu"]').find((b) => b.dataset.req === id);
  const only = () => $('reqDialog').querySelector('.wb-pop [data-role="only"]');
  click(more('reqb0002'));
  assert.equal(only(), null);
  click(more('reqa0001'));
  assert.equal(only().textContent, '只看它');
  click(only());
  assert.deepEqual([app.only.what, app.bench.size, doc.activeElement === more('reqa0001')], [{ kind: 'req', id: 'reqa0001' }, 'dock', true], 'beside the office, which is in sight now');
  click(more('reqa0001'));
  assert.equal(only().textContent, '看全部');
  click(only());
  assert.equal(app.only, null);
});
