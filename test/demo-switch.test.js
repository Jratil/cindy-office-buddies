// Switching between real and demo data: 「演示数据」 under More is there to show the office to others, and a
// real task's name could still be on screen: the 「你不在时」 card (away.js)
// left showing over the demo, or one queued a moment before the switch coming up after it, made from what
// the page had noted of the real data. Either way round, nothing from the other data stays on screen or
// comes up later: the card and one about to come up, what was noted for the next card (events, statuses,
// when the owner last looked), the words last said to screen readers, the cut-name tip, the side panel,
// the hover card, the bubbles, and a group photo or year in review of it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { App } from '../src/app.js';
import { AWAY_MS, awayTime } from '../src/away.js';
import { makeT } from '../src/i18n.js';
import { setDemoClock } from '../src/democlock.js';

const T0 = new Date(2026, 10, 20, 10, 30).getTime(); // a morning: nobody out for lunch (the hover card finds everyone)
const MIN = 60000;
const zh = makeT('zh-CN');

// The owner's real office: a buddy at work, and a project with a task waiting for them and one at work.
const SECRET_TASK = '秘密：生日惊喜计划';
const SECRET_LIST = '秘密：礼物采购清单';
const SECRET_BUDDY = '测试员小周';
const SECRET_PROJECT = '猎户座计划';
const REAL_NAMES = [SECRET_TASK, SECRET_LIST, SECRET_BUDDY, SECRET_PROJECT];

function realSnapshot(now, { list = 'running' } = {}) {
  return {
    v: 1,
    observedAt: now,
    companions: { state: 'ok', items: [{ id: 'r1', name: SECRET_BUDDY, home: { isSelf: true, online: true }, interactions: [], status: 'running', activity: { phase: 'running', lastActivityAt: now - MIN } }] },
    projects: {
      state: 'ok',
      items: [{
        path: '/code/orion',
        name: SECRET_PROJECT,
        state: 'ok',
        tasks: [
          { id: 'x1', title: SECRET_TASK, status: 'awaiting', lastActivityAt: now - 5 * MIN, detail: { question: '订哪个蛋糕？', waitingKind: 'question' } },
          { id: 'x2', title: SECRET_LIST, status: list, lastActivityAt: list === 'running' ? now - MIN : now },
        ],
      }],
    },
    sessions: { state: 'ok', items: [] },
  };
}

// ── Just enough of a page ─────────────────────────────────────────────────────────────────────

// What the page's markup starts hidden (the card, the panel, the tips, the windows).
const MARKUP = fs.readFileSync(new URL('../src/view/office.html', import.meta.url), 'utf8');
const START_HIDDEN = new Set([...MARKUP.matchAll(/<[^>]*\sid="([^"]+)"[^>]*>/g)].filter((m) => /\shidden(?=[\s>])/.test(m[0])).map((m) => m[1]));

/** Elements by id (made on first use), focus, whether the page is in sight and focused. */
function fakePage() {
  const els = new Map();
  const ctx = () => new Proxy({}, { get: (o, k) => (k === 'measureText' ? (s) => ({ width: String(s).length * 6 }) : k in o ? o[k] : () => {}), set: (o, k, v) => ((o[k] = v), true) });
  const el = (id) => {
    const attrs = new Map();
    const classes = new Set();
    const e = {
      id, hidden: START_HIDDEN.has(id), disabled: false, inert: false, textContent: '', innerHTML: '', value: '', alt: '',
      style: { setProperty() {} }, dataset: {}, isConnected: true,
      clientWidth: 800, clientHeight: 600, offsetWidth: 220, offsetHeight: 90, scrollTop: 0, width: 0, height: 0,
      classList: { add: (...c) => c.forEach((x) => classes.add(x)), remove: (...c) => c.forEach((x) => classes.delete(x)), toggle: (c, on) => ((on ?? !classes.has(c)) ? classes.add(c) : classes.delete(c)), contains: (c) => classes.has(c) },
      setAttribute: (k, v) => attrs.set(k, String(v)), getAttribute: (k) => (attrs.has(k) ? attrs.get(k) : null), removeAttribute: (k) => attrs.delete(k),
      focus: () => { doc.activeElement = e; }, contains: (x) => x === e, matches: () => false, closest: () => null,
      querySelector: () => null, querySelectorAll: () => [], getClientRects: () => [1],
      getBoundingClientRect: () => ({ left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 }),
      addEventListener() {}, scrollTo() {}, getContext: ctx,
      toBlob: (cb) => cb(new Blob([new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])])),
    };
    return e;
  };
  const doc = {
    activeElement: null,
    body: {},
    documentElement: { clientWidth: 1200 },
    visibilityState: 'visible',
    focused: true,
    hasFocus() { return this.focused; },
    getElementById: (id) => {
      if (!els.has(id)) els.set(id, el(id));
      return els.get(id);
    },
    createElement: (tag) => el(tag),
    querySelector: () => null,
    addEventListener() {},
  };
  globalThis.document = doc;
  globalThis.window = { devicePixelRatio: 1, innerWidth: 1200, innerHeight: 800, addEventListener() {}, matchMedia: () => ({ matches: false }) };
  globalThis.requestAnimationFrame = (cb) => setTimeout(cb, 16);
  globalThis.OffscreenCanvas = class { constructor(w, h) { return Object.assign(el('off'), { width: w, height: h }); } };
  return { doc, $: (id) => doc.getElementById(id) };
}

/** A renderer that draws nothing: it keeps the last state (photos are taken of it), everyone at one spot for the hover card. */
function stubRenderer() {
  return {
    lastState: null,
    setLayout() {}, setTheme() {}, invalidate() {}, drawPortrait() {}, drawBoardPortrait() {},
    resize: () => false,
    draw(state) { this.lastState = state; },
    personRect: () => ({ x: 100, y: 100, w: 16, h: 24 }),
    screenPos: () => ({ x: 108, y: 112 }),
    quietBox: () => null, quietAnchor: () => null, boardBox: () => null, boardAnchor: () => null, foldBox: () => null, foldAnchor: () => null,
    hitTest: () => null, labelAt: () => null,
  };
}

/** The office in Cindy's own page, on real data (or demo data), the real data the logic page last sent. */
function office($, { demo = false } = {}) {
  const app = new App({ mode: 'plugin' });
  app.kvFetch = null; // nothing is read or kept anywhere here
  app.canvas = $('office');
  app.renderer = stubRenderer();
  app._savePrefs = async () => {};
  app._renderChrome = () => {}; // the top bar: counts and switches only (and more of a page than this)
  app._playSound = () => {};
  app.liveSnapshot = realSnapshot(Date.now());
  if (demo) {
    app.prefs.demo = true;
    app._useDemo();
  } else app._ingest(app.liveSnapshot);
  return app;
}

/**
 * What the page shows in words: every place that can name someone, while its box shows, and what was
 * last said to screen readers. (The canvas: `said`.)
 */
function onScreen($) {
  const places = {
    away: ['awayTitle', 'awayRows'],
    sidepanel: ['spTitle', 'spSub', 'spSay', 'spFields', 'spAskList'],
    hovercard: ['hovercard'],
    labelTip: ['labelTip'],
    photoLayer: ['photoMeta', 'photoState'],
    reportLayer: ['reportTitle', 'reportText', 'reportLive'],
  };
  const words = [$('srLive').textContent];
  for (const [box, ids] of Object.entries(places)) if (!$(box).hidden) for (const id of ids) words.push($(id).textContent, $(id).innerHTML);
  return words.join('\n');
}

/** What the people drawn on the canvas say (their bubbles). */
const said = (app) => [...app.bubbles.values()].map((b) => b.text).join('\n');
const nameOf = (e) => (e.kind === 'companion' ? e.name : e.title) || '';

/** Away from the real office long enough, the list finished meanwhile, and back: a card on its way. */
function comeBack(app, doc, t) {
  app._checkPresence(); // looking at the office
  doc.visibilityState = 'hidden'; // another tab, the sidebar closed
  app._checkPresence();
  t.mock.timers.tick(AWAY_MS + MIN);
  app._onLive(realSnapshot(Date.now(), { list: 'done' }));
  doc.visibilityState = 'visible';
  app._checkPresence();
  assert.ok(app.awayTimer, 'a card on its way');
}

test('turning demo data on: the "while you were away" card on show goes, and nothing else on screen still names anyone from the real data', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: T0 });
  const { $ } = fakePage();
  const app = office($);
  // Everything that can name someone, naming someone real: a task's side panel, the buddy's hover
  // card, the project's full name over its cut name, a bubble, and last the card (said to screen
  // readers too; the person announcer does not take that back).
  app._select('task:x1');
  app._setHover('companion:r1');
  app._showLabelTip({ x: 10, y: 10, w: 60, h: 10, full: SECRET_PROJECT, cut: true, key: 'p' });
  app._bubble(app.model.entities.get('task:x2'), `${SECRET_LIST}：做完了`, 'done', 9000);
  app._showAway({ since: T0 - 20 * MIN, until: T0 }, new Map());
  const before = onScreen($);
  for (const name of [SECRET_TASK, SECRET_BUDDY, SECRET_PROJECT]) assert.ok(before.includes(name), `${name} on screen before the switch`);
  assert.ok($('awayRows').innerHTML.includes(SECRET_TASK), 'the card names who waits');
  assert.ok($('srLive').textContent.includes(SECRET_TASK), 'and says it to screen readers');
  assert.ok(said(app).includes(SECRET_LIST));

  app._toggleDemo();
  assert.equal(app.prefs.demo, true);
  assert.ok(app.model.entities.has('task:demo-t1'), 'the demo office');
  assert.equal($('away').hidden, true, 'the card goes');
  assert.deepEqual(app.awayRows, [], 'nothing of it kept for a click');
  assert.equal($('srLive').textContent, '', 'what was said goes too');
  assert.equal($('sidepanel').hidden, true);
  assert.equal($('hovercard').hidden, true);
  assert.equal($('labelTip').hidden, true, 'the cut-name tip, though the pointer did not move');
  for (const name of REAL_NAMES) {
    assert.ok(!onScreen($).includes(name), `${name}: not on screen`);
    assert.ok(!said(app).includes(name), `${name}: in no bubble`);
    assert.ok(!$('srList').innerHTML.includes(name), `${name}: not in the list for screen readers`);
  }
  // A while later, the demo moving on (and the card's folding time gone by): still nobody real.
  for (let i = 0; i < 40; i++) {
    t.mock.timers.tick(1000);
    app._ingest(app._demoNow(Date.now()));
  }
  for (const name of REAL_NAMES) assert.ok(!onScreen($).includes(name) && !said(app).includes(name), `${name}: later`);
});

test('a card about to come up as demo data goes on does not come up; nor one about to come up as the demo clock moves', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: T0 });
  const { doc, $ } = fakePage();
  // Without the switch it comes up a moment after the owner is back, naming what was done and who waits.
  const control = office($);
  comeBack(control, doc, t);
  t.mock.timers.tick(2000);
  assert.equal($('away').hidden, false);
  assert.ok($('awayRows').innerHTML.includes(SECRET_LIST) && $('awayRows').innerHTML.includes(SECRET_TASK));
  control._hideAway(true);

  const app = office($);
  comeBack(app, doc, t);
  t.mock.timers.tick(500); // within the moment it waits for a fresh snapshot
  app._toggleDemo();
  t.mock.timers.tick(5000);
  assert.equal($('away').hidden, true, 'it does not come up over the demo');
  assert.equal(app.awayTimer, null);
  for (const name of REAL_NAMES) assert.ok(!onScreen($).includes(name), `${name}: not on screen`);

  // The demo clock moved (democlock.js) with a card on its way: it does not come up either.
  const queue = () => app._cameBack({ since: Date.now() - 30000, until: Date.now() }, new Map(), Date.now());
  queue();
  t.mock.timers.tick(2000);
  assert.equal($('away').hidden, false, 'without the jump, the demo\'s card');
  app._hideAway(true);
  queue();
  app._clockJumped();
  t.mock.timers.tick(5000);
  assert.equal($('away').hidden, true, 'after it, none');
});

test('turning demo data off: the demo\'s card on show and one about to come up go; no made-up name stays over real data', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: T0 });
  const { $ } = fakePage();
  const app = office($, { demo: true });
  const made = [...app.model.entities.values()].map(nameOf).filter(Boolean);
  // The demo's card: a task done meanwhile (named), three waiting; and another one on its way.
  const done = app.model.entities.get('task:demo-t1');
  app._noteAwayEvent({ ...done, status: 'done' }, T0 - MIN);
  app._showAway({ since: T0 - 2 * MIN, until: T0 }, new Map());
  assert.ok($('awayRows').innerHTML.includes(done.title), 'the card names it');
  assert.ok($('srLive').textContent.includes(done.title));
  app._bubble(done, `${done.title}：做完了`, 'done', 9000);
  app._cameBack({ since: T0 - 2 * MIN, until: T0 }, new Map(), T0);

  app._toggleDemo();
  assert.equal(app.prefs.demo, false);
  assert.ok(app.model.entities.has('task:x1'), 'the real office');
  assert.equal($('away').hidden, true, 'the card goes');
  t.mock.timers.tick(5000);
  assert.equal($('away').hidden, true, 'and the one on its way does not come');
  assert.equal($('srLive').textContent, '');
  for (const name of made) {
    assert.ok(!onScreen($).includes(name), `${name}: not on screen`);
    assert.ok(!said(app).includes(name), `${name}: in no bubble`);
    assert.ok(!$('srList').innerHTML.includes(name), `${name}: not in the list for screen readers`);
  }
});

test('what was noted of the other data is not used for a later card, either way round: what finished, everyone\'s status and when the owner last looked start again at the switch', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: T0 });
  const { doc, $ } = fakePage();
  const app = office($);
  app._checkPresence(); // looking at the real office
  t.mock.timers.tick(1000);
  app._onLive(realSnapshot(Date.now(), { list: 'done' })); // the list finishes while the owner looks on
  assert.ok(app.awayEvents.some((ev) => ev.name === SECRET_LIST), 'noted for a card');
  assert.ok(app.seenStatuses.size > 0);
  t.mock.timers.tick(1000);
  const onAt = Date.now();
  app._toggleDemo();
  assert.deepEqual(app.awayEvents, [], 'nothing noted of the real data is kept');
  assert.equal(app.seenStatuses.size, 0);
  assert.equal(app.presence.lastPresentAt, onAt, 'the owner has just looked');
  assert.equal(app.lastInputAt, onAt);
  // Away 30 s (the demo's 20 s is enough) and back: a card of the demo only, away since the switch
  // (31 s with the moment it waits), not since the owner last looked at the real office (33 s).
  doc.visibilityState = 'hidden';
  app._checkPresence();
  t.mock.timers.tick(30000);
  doc.visibilityState = 'visible';
  app._checkPresence();
  t.mock.timers.tick(1200);
  assert.equal($('away').hidden, false, 'a card');
  assert.equal($('awayTitle').textContent, zh('away_title', { time: zh('away_seconds', { n: 31 }) }));
  for (const name of REAL_NAMES) assert.ok(!onScreen($).includes(name), `${name}: not on the demo's card`);

  // The other way round: something of the demo noted, everyone's status seen, then real data again.
  const demoDone = app.model.entities.get('task:demo-t1');
  app._noteAwayEvent({ ...demoDone, status: 'done' }, Date.now());
  app._checkPresence();
  assert.ok(app.seenStatuses.has('task:demo-t1'));
  t.mock.timers.tick(1000);
  const offAt = Date.now();
  app._toggleDemo();
  assert.equal(app.prefs.demo, false);
  assert.deepEqual(app.awayEvents, [], 'nothing noted of the demo is kept');
  assert.equal(app.seenStatuses.size, 0);
  assert.equal(app.presence.lastPresentAt, offAt);
  doc.visibilityState = 'hidden';
  app._checkPresence();
  t.mock.timers.tick(AWAY_MS + MIN);
  doc.visibilityState = 'visible';
  app._checkPresence();
  t.mock.timers.tick(1200);
  assert.equal($('away').hidden, false, 'a card of the real data');
  assert.equal($('awayTitle').textContent, zh('away_title', { time: awayTime(AWAY_MS + MIN + 1200, zh) }), 'away since the switch');
  assert.ok($('awayRows').innerHTML.includes(SECRET_TASK), 'who waits now');
  assert.ok(!onScreen($).includes(demoDone.title), 'not what the demo did');
});

test('should the switch come while the group photo or the year in review is open (from the menu it cannot: the office behind them is inert), they close', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: T0 });
  const { $ } = fakePage();
  const app = office($);
  app._openPhoto();
  assert.equal(app.photoOpen, true);
  assert.equal($('photoLayer').hidden, false);
  assert.equal($('app').inert, true);
  app._toggleDemo();
  assert.equal(app.photoOpen, false, 'the real office\'s photo goes');
  assert.equal($('photoLayer').hidden, true);
  assert.equal($('app').inert, false);
  app._openReport();
  assert.equal(app.reportOpen, true);
  assert.equal($('reportLayer').hidden, false);
  app._toggleDemo();
  assert.equal(app.reportOpen, false, 'the demo\'s year goes');
  assert.equal($('reportLayer').hidden, true);
  assert.equal($('app').inert, false);
  t.mock.timers.tick(2000); // what they were still making is not shown
  assert.equal(app.photoUi, null);
  assert.equal(app.reportUi, null);
  assert.equal($('photoLayer').hidden, true);
  assert.equal($('reportLayer').hidden, true);
});

test('a demo time for afternoon tea: who brings it goes by that day and the decorations switch, and the demo\'s newcomers are in from the start', (t) => {
  t.after(() => setDemoClock(null));
  const { $ } = fakePage();
  const app = office($, { demo: true });
  const newcomers = () => ['companion:demo-buddy-yuzu', 'task:demo-t17'].filter((id) => app.model.entities.has(id));
  assert.deepEqual(newcomers(), [], 'the demo as it starts: they come later');
  app._setDemoTime('xmasTea');
  assert.equal(new Date().getDate(), 24);
  assert.equal(app.office.routines, true);
  assert.equal(app.office.santa(), true, 'Christmas Eve: Santa');
  assert.equal(newcomers().length, 2, 'in already: no new floor plan while the tea is on its way');
  app._ingest(app._demoNow(Date.now()));
  assert.equal(newcomers().length, 2, 'and they stay');
  app.prefs.xmas = false;
  assert.equal(app.office.santa(), false, 'the decorations off: the courier');
  app.prefs.xmas = true;
  app._setDemoTime('xmas');
  assert.equal(app.office.santa(), true);
  assert.deepEqual(newcomers(), [], 'another demo time: from the demo\'s start');
  app._setDemoTime('nye');
  assert.equal(app.office.santa(), false, 'after Christmas');
});
