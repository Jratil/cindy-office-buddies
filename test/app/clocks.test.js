// What the page does by itself while it is open: the frames, the look at whether the owner is there, the hello to the logic
// page, the breathing dots. It stops or slows down while nobody sees it, and nothing in the styles moves without end.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { styles } from '../../scripts/build.mjs';
import { App, Bridge } from '../../src/app.js';
import { demoSnapshot } from '../../src/demo/demo.js';
import { HELLO_HIDDEN_MS } from '../../src/host/apphost.js';
import { THEMES } from '../../src/office/palette.js';
import { REST_MS as OVER_MS } from '../../src/requirements/requirements.js';
import { openPage, stubRenderer } from '../helpers/minidom.js';

const FRAME = 125, LOOK = 1000, REST = 2000;

/** The page with everything bound, its intervals (`running`: how often each comes) and its observers in hand. */
function office(t) {
  const running = new Map(), watched = [];
  let n = 0;
  for (const [name, stand] of [['setInterval', (f, ms) => { running.set(++n, { f, ms }); return n; }], ['clearInterval', (h) => { running.delete(h); }]]) t.mock.method(globalThis, name, stand);
  const page = openPage();
  page.win.IntersectionObserver = globalThis.IntersectionObserver = class {
    constructor(f) { this.f = f; }
    observe(el) { watched.push([el.id, this.f]); }
  };
  t.after(() => { delete globalThis.IntersectionObserver; });
  const app = new App({ mode: 'plugin' });
  Object.assign(app, { canvas: page.$('office'), renderer: stubRenderer(), theme: THEMES.light, kvFetch: null, _savePrefs: async () => {}, _readReqs() {}, _applyTheme() {} });
  let hellos = 0;
  app.bridge = { _hello() { hellos++; }, stop() {}, request: async () => ({ ok: true }) };
  app.liveSnapshot = demoSnapshot(5000, Date.now());
  return { app, page, watched, hellos: () => hellos, timers: () => running.values(), running: () => [...running.values()].map((x) => x.ms).sort((a, b) => a - b),
    frame: () => { for (const x of [...running.values()]) if (x.ms === FRAME) x.f(); },
    start() { app._bindUi(); app._ingest(app.liveSnapshot); app._renderChrome(); app._loop(); },
    show(visible) { page.doc.visibilityState = visible ? 'visible' : 'hidden'; page.fire(page.doc, 'visibilitychange'); } };
}

test('the frames and the look at who is there stop with the page hidden and go on when it shows', (t) => {
  const o = office(t);
  o.start();
  assert.deepEqual(o.running(), [FRAME, LOOK]);
  o.show(false);
  assert.deepEqual([o.running(), o.hellos()], [[], 1]);
  o.show(true);
  o.show(true); // told twice: still one of each
  assert.deepEqual([o.running(), o.hellos()], [[FRAME, LOOK], 3]);
});

test('a page opened out of sight starts nothing until it shows', (t) => {
  const o = office(t);
  o.page.doc.visibilityState = 'hidden';
  o.start();
  assert.deepEqual(o.running(), []);
  o.show(true);
  assert.deepEqual(o.running(), [FRAME, LOOK]);
});

test('folded away in a page that counts as visible, the office is not drawn, and is again when unfolded', (t) => {
  const o = office(t);
  o.start();
  assert.deepEqual(o.watched.map(([id]) => id), ['stage']);
  const [[, seen]] = o.watched;
  seen([{ isIntersecting: true }, { isIntersecting: false }]); // the last one counts
  assert.deepEqual(o.running(), [LOOK]);
  o.show(false);
  assert.deepEqual(o.running(), []);
  o.show(true);
  assert.deepEqual(o.running(), [LOOK]);
  seen([{ isIntersecting: true }]);
  assert.deepEqual(o.running(), [FRAME, LOOK]);
});

// ── Behind the whole window ──

/** The page with the workbench open whole over it, on a clock of its own; `drawn` is how often the office was drawn since `count()`. */
function behind(t) {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-07-08T10:20:00') });
  const o = office(t);
  o.start();
  let drawn = 0;
  o.app.renderer.draw = (state) => { drawn++; o.app.renderer.lastState = state; };
  const open = (whole) => o.app.bench.open('reqs', { whole });
  /** Time goes by, and with it what the page's timers do. */
  const pass = (ms) => {
    for (let at = 0; at < ms; at += FRAME) {
      t.mock.timers.tick(FRAME);
      for (const x of [...o.timers()]) if ((at + FRAME) % x.ms === 0) x.f();
    }
  };
  return { ...o, open, pass, count: () => { const n = drawn; drawn = 0; return n; } };
}

test('behind the whole window the office rests; beside the docked one it goes on', (t) => {
  const o = behind(t);
  o.open(false);
  assert.deepEqual([o.app.bench.size, o.running()], ['dock', [FRAME, LOOK]]);
  o.page.click(o.page.$('wbSize'));
  assert.deepEqual([o.app.bench.size, o.running()], ['full', [LOOK, REST]]);
  o.count();
  o.pass(20000);
  assert.equal(o.count(), 0, 'nothing new, nothing drawn');
  // What is new is drawn, once.
  o.app._ingest(o.app.liveSnapshot);
  o.pass(5000);
  assert.equal(o.count(), 1);
  // Hidden and shown again, it still rests.
  o.show(false);
  assert.deepEqual(o.running(), []);
  o.show(true);
  assert.deepEqual(o.running(), [LOOK, REST]);
  o.page.click(o.page.$('wbSize'));
  assert.deepEqual([o.app.bench.size, o.running()], ['dock', [FRAME, LOOK]]);
  o.count();
  o.pass(1000);
  assert.equal(o.count(), 8);
});

test('the demo behind the whole window goes on, drawn now and then', (t) => {
  const o = behind(t);
  Object.assign(o.app.prefs, { demo: true });
  o.app._useDemo();
  o.open(true);
  o.count();
  const was = o.app.snapshot.observedAt;
  o.pass(20000);
  assert.deepEqual([o.count(), o.app.snapshot.observedAt - was > 15000], [20000 / REST, true]);
});

test('work that is over waits to be accepted though nothing new comes to say so, beside the office and in the window that covers it', (t) => {
  const o = behind(t);
  const chat = o.app.liveSnapshot.sessions.items.find((x) => x.id === 'demo-s7');
  for (const whole of [false, true]) {
    o.app.liveReqs = []; // that it waits is kept from the first look on
    chat.lastActivityAt = Date.now() - OVER_MS + 5000;
    o.app._ingest(o.app.liveSnapshot);
    o.open(whole);
    const cards = (list) => o.page.$(list).children.filter((li) => li.classList.contains('is-group')).length;
    o.pass(4000);
    assert.deepEqual([cards('reqReview'), cards('reqList')], [0, 2], String(whole));
    o.pass(3000);
    assert.deepEqual([cards('reqReview'), cards('reqList')], [1, 1], String(whole));
    // Something is said there again: it goes on.
    chat.lastActivityAt = Date.now();
    o.app._ingest(o.app.liveSnapshot);
    assert.deepEqual([cards('reqReview'), cards('reqList')], [0, 2], String(whole));
    o.app.bench.close();
  }
});

test('another theme is drawn at once behind the whole window, and looked for there too', (t) => {
  const o = behind(t);
  delete o.app._applyTheme;
  o.page.win.getComputedStyle = () => ({ colorScheme: o.scheme, getPropertyValue: () => '', backgroundColor: o.paper });
  Object.assign(o.app.renderer, { drawBrand() {}, setWallpaper(on) { const news = on !== this.wall; this.wall = on; return news; }, wall: false });
  Object.assign(o, { scheme: 'light', paper: 'rgb(1, 1, 1)' });
  o.app._applyTheme();
  o.open(true);
  o.count();
  o.scheme = 'dark';
  o.app._applyTheme(); // told of it
  assert.deepEqual([o.count(), o.page.doc.documentElement.classList.contains('theme-dark')], [1, true]);
  o.pass(6000);
  assert.equal(o.count(), 0);
  for (const change of [{ scheme: 'light' }, { paper: 'transparent' }]) {
    Object.assign(o, change);
    o.pass(6000);
    assert.equal(o.count(), 1);
  }
});

test('uncovered, the office is drawn at once, as if it had gone on all the time', (t) => {
  const places = (o) => [...o.app.office.actors.values()].map((a) => `${a.id} ${a.x},${a.y} ${a.mode} ${a.activity}`).join('\n');
  const wait = (snapshot) => ({ ...snapshot, companions: { ...snapshot.companions, items: snapshot.companions.items.map((c) => (c.status === 'idle' ? { ...c, status: 'running' } : { ...c, status: 'idle', activity: null, interactions: [] })) } });
  const run = (covered) => {
    const o = behind(t);
    o.pass(10000); // everybody has a place
    const start = places(o);
    if (covered) o.open(true);
    o.pass(3000);
    o.app._ingest(wait(o.app.liveSnapshot)); // who worked is free, who was free works: they walk
    o.app.bubbles.set('someone', { text: 'x', kind: 'done', until: Date.now() + 5000 });
    o.pass(9000);
    o.count();
    if (covered) o.app.bench.close();
    const got = { places: places(o), tick: o.app.tick, drawn: o.count(), bubbles: o.app.bubbles.has('someone'), running: o.running() };
    t.mock.timers.reset();
    return { start, ...got };
  };
  const [on, off] = [run(false), run(true)];
  assert.notEqual(on.places, on.start, 'somebody walked');
  assert.equal(off.places, on.places);
  assert.deepEqual([off.tick - on.tick, off.drawn, off.bubbles, off.running], [0, 1, false, [FRAME, LOOK]]);
});

test('uncovered after hours, the office makes up for a minute at most', (t) => {
  const o = behind(t);
  o.open(true);
  const { tick } = o.app;
  t.mock.timers.tick(3 * 3600000);
  o.app.bench.close();
  assert.equal(o.app.tick - tick, 480);
});

test('with reduced motion the picture is drawn for something new at once and else twice a second', (t) => {
  const o = office(t);
  o.start();
  let drawn = 0;
  o.app.renderer.draw = () => { drawn++; };
  const frames = (n) => { drawn = 0; for (let i = 0; i < n; i++) o.frame(); return drawn; };
  assert.equal(frames(16), 16);
  o.app._motionPreference(true);
  assert.equal(frames(16), 4);
  while (o.app.tick % 4) o.frame();
  assert.equal(frames(1), 0);
  o.app._select(o.app.model.entities.keys().next().value);
  assert.equal(frames(2), 1);
  while (o.app.tick % 4) o.frame();
  o.app._ingest(o.app.liveSnapshot);
  assert.equal(frames(2), 1);
});

test('the dots of whoever is at work breathe with the frames, and stay lit with reduced motion', (t) => {
  const o = office(t);
  o.start();
  const dots = [...o.page.doc.querySelectorAll('.sico-live')];
  assert.ok(dots.length > 0);
  o.frame();
  const later = o.page.doc.createElement('div'); // what comes into the page after the first frame is found too
  later.innerHTML = '<span class="pill running">x</span><span class="pill done">x</span>';
  o.page.doc.body.append(later);
  const lit = (el) => el.style['--co-breath'];
  const seen = [];
  for (let i = 0; i < 12; i++) { o.frame(); seen.push(Number(lit(dots[0]))); }
  assert.deepEqual([Math.min(...seen), Math.max(...seen), new Set(seen).size > 5], [0.35, 1, true]);
  assert.deepEqual([Number(lit(later.querySelector('.running'))), lit(later.querySelector('.done'))], [seen.at(-1), undefined]);
  o.app._motionPreference(true);
  o.frame();
  assert.equal(lit(dots[0]), '1.00');
});

/** A page's end of the channel, with what it said. */
function channel(t) {
  const said = [];
  const Real = globalThis.BroadcastChannel;
  globalThis.BroadcastChannel = class { postMessage(m) { said.push(m.type === 'hello' ? (m.visible ? 'here' : 'hidden') : m.type); } close() {} };
  t.after(() => { globalThis.BroadcastChannel = Real; });
  t.mock.method(globalThis, 'fetch', async () => ({}));
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  return said;
}
/** Time goes by a little at a time: what a timer starts counts from then. */
const pass = (t, ms) => { for (let at = 0; at < ms; at += 200) t.mock.timers.tick(200); };

test('a page of the plugin says hello every five seconds on show and once a minute hidden', async (t) => {
  const page = openPage(), said = channel(t);
  const b = new Bridge(() => {}, () => {});
  await b.start();
  b._onMessage({ type: 'welcome', viewId: b.viewId });
  pass(t, 400); // the nudging before the first answer ends
  said.length = 0;
  pass(t, 60000);
  assert.deepEqual([said.length, [...new Set(said)]], [12, ['here']]);
  page.doc.visibilityState = 'hidden';
  b._hello();
  said.length = 0;
  pass(t, 10 * HELLO_HIDDEN_MS);
  assert.deepEqual([said.length, [...new Set(said)]], [10, ['hidden']]);
  page.doc.visibilityState = 'visible';
  b._hello();
  said.length = 0;
  pass(t, 10000);
  assert.deepEqual(said, ['here', 'here']);
});

test('its goodbye is the last thing a page says, though it is told it is hidden after that', async (t) => {
  const page = openPage(), said = channel(t);
  const b = new Bridge(() => {}, () => {});
  await b.start();
  b._onMessage({ type: 'welcome', viewId: b.viewId });
  b.stop();
  page.doc.visibilityState = 'hidden';
  b._hello();
  pass(t, 10 * HELLO_HIDDEN_MS);
  assert.deepEqual(said, ['here', 'bye']);
});

test('nothing that may stay on show for hours moves without end: only what stands for something under way', () => {
  // An endless animation has the browser put the whole page together again up to 120 times a second. Each of these is only
  // there while something is read, run or written.
  const allowed = ['.co-wait-ring', '.sum-days.is-busy', '.sum-line.is-busy', '.search-line.is-busy', '.cli-prog:indeterminate', '.mc-x-turn'];
  const endless = [...styles().replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]*)\{([^{}]*)\}/g)].filter(([, , body]) => /animation[^;]*\binfinite\b/.test(body)).map(([, selector]) => selector.trim());
  assert.ok(endless.length > 1);
  assert.deepEqual(endless.filter((s) => !allowed.some((a) => s.includes(a))), []);
});
