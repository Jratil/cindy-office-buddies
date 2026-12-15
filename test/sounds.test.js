// Sounds: a ding when someone starts waiting for you, a ding-dong when work is done, a dong on an
// error; Web Audio, no files, quiet; one sound for an update; never over and over; only for changes
// once the office is open; the speaker in the top bar mutes them (kept in /kv), and with two pages
// open only one plays (the logic page's gate).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SOUND_KINDS, SOUND_GAP_MS, SOUND_REPEAT_MS, SOUND_VOLUME, HIDDEN_CLAIM_DELAY_MS, soundOf, SoundGate, tonesFor, playTones, SoundPlayer } from '../src/sounds.js';
import { LogicPage } from '../src/logic.js';
import { viewToolArgs, runViewTool, VIEW_TOOL } from '../src/viewtool.js';
import { AppBridge } from '../src/apphost.js';
import { chipTip, menuItem, MORE_ITEMS } from '../src/tips.js';
import { makeT } from '../src/i18n.js';
import { buildModel } from '../src/model.js';
import { demoSnapshot } from '../src/demo.js';
import { App, prefsFromStore, prefsToStore } from '../src/app.js';

const NOW = 1_800_000_000_000;
const flush = () => new Promise((r) => setImmediate(r));

test('one sound for an update: waiting first, then an error, then done; none when nothing changed', () => {
  assert.deepEqual(SOUND_KINDS, ['wait', 'done', 'error']);
  assert.equal(soundOf({ wait: 9, done: 0, error: 0 }), 'wait', 'nine start waiting at once: one ding');
  assert.equal(soundOf({ wait: 1, done: 3, error: 2 }), 'wait');
  assert.equal(soundOf({ wait: 0, done: 3, error: 1 }), 'error');
  assert.equal(soundOf({ wait: 0, done: 2, error: 0 }), 'done');
  assert.equal(soundOf({ wait: 0, done: 0, error: 0 }), null);
  assert.equal(soundOf(null), null);
});

test('never over and over: sounds at least 8 s apart, the same one again only after 30 s', () => {
  assert.equal(SOUND_GAP_MS, 8000);
  assert.equal(SOUND_REPEAT_MS, 30000);
  const g = new SoundGate();
  assert.equal(g.allow('wait', NOW), true);
  assert.equal(g.allow('wait', NOW + 1000), false, 'a second page asking for the same change');
  assert.equal(g.allow('done', NOW + 5000), false, 'too soon after any sound');
  assert.equal(g.allow('done', NOW + 8000), true, 'another sound after 8 s');
  assert.equal(g.allow('wait', NOW + 16000), false, 'the same sound within 30 s');
  assert.equal(g.allow('error', NOW + 16000), true);
  assert.equal(g.allow('wait', NOW + 30000), true, 'after 30 s');
  assert.equal(g.allow('beep', NOW + 60000), false);
  assert.equal(g.allow('wait', NaN), false);
});

test('the sounds: a high ding, a ding-dong down like a doorbell, a low dong falling; short and quiet', () => {
  const [ding] = tonesFor('wait');
  const [d1, d2] = tonesFor('done');
  const [dong] = tonesFor('error');
  assert.equal(tonesFor('wait').length, 1);
  assert.ok(ding.f > 1000 && ding.type === 'square');
  assert.ok(d1.f > d2.f && d2.at >= d1.at + d1.len, 'two notes, the second lower and after the first');
  assert.ok(dong.f < 300 && dong.slide < dong.f && dong.type === 'triangle', 'low, falling');
  for (const k of SOUND_KINDS) for (const n of tonesFor(k)) assert.ok(n.at + n.len <= 0.5, `${k}: under half a second`);
  assert.deepEqual(tonesFor('nope'), []);
  assert.ok(SOUND_VOLUME > 0 && SOUND_VOLUME <= 0.08, 'quiet');
});

/** A Web Audio stand-in that records what is scheduled. */
function fakeAudio(state = 'running') {
  const log = [];
  const param = (name) => ({
    setValueAtTime: (v, t) => log.push([name, 'set', v, t]),
    exponentialRampToValueAtTime: (v, t) => log.push([name, 'ramp', v, t]),
  });
  const ctx = {
    state,
    currentTime: 10,
    destination: {},
    resumed: 0,
    resume() {
      this.resumed++;
      this.state = 'running';
      return Promise.resolve();
    },
    createOscillator: () => ({ type: '', frequency: param('freq'), connect() {}, start: (t) => log.push(['start', t]), stop: (t) => log.push(['stop', t]) }),
    createGain: () => ({ gain: param('gain'), connect() {} }),
  };
  return { ctx, log };
}

test('a sound is made on the spot: oscillators that rise and fade, never louder than the volume', () => {
  const { ctx, log } = fakeAudio();
  playTones(ctx, 'done');
  assert.equal(log.filter((x) => x[0] === 'start').length, 2, 'two notes');
  const peaks = log.filter((x) => x[0] === 'gain' && x[1] === 'ramp').map((x) => x[2]);
  assert.ok(Math.max(...peaks) <= SOUND_VOLUME);
  assert.ok(log.filter((x) => x[0] === 'gain').every((x) => x[2] > 0), 'exponential ramps never to zero');
});

test('the player makes its context when first needed and wakes it on a click; a sound asked while it sleeps plays once it wakes', async () => {
  let made = 0;
  const audio = fakeAudio('suspended');
  const win = { AudioContext: function () { made++; return audio.ctx; } };
  const p = new SoundPlayer(win);
  assert.equal(made, 0);
  assert.equal(p.play('wait', Date.now()), true);
  assert.equal(made, 1);
  await flush();
  assert.equal(audio.ctx.resumed, 1);
  assert.equal(audio.log.filter((x) => x[0] === 'start').length, 1, 'played once awake');
  p.unlock();
  assert.equal(made, 1, 'one context');
  assert.equal(new SoundPlayer({}).play('wait'), false, 'no Web Audio: nothing');
  assert.equal(p.play('nope'), false);
});

// ── The logic page decides: muted, and one page of two ─────────────────────────────────────────

function logic(stored = {}) {
  const kv = { obj: stored };
  const fetch = async (url, init) => {
    if (init && init.method === 'PUT') {
      kv.obj = JSON.parse(init.body);
      return { ok: true, status: 204 };
    }
    return { ok: true, status: 200, json: async () => kv.obj };
  };
  let now = NOW;
  const posts = [];
  const p = new LogicPage({}, { postMessage: (m) => posts.push(m) }, { now: () => now, setTimeout: () => 0, clearTimeout: () => {}, fetch, locks: null });
  return { p, kv, posts, at: (t) => { now = t; } };
}

test('the logic page lets one page play a change (the other asking for it is told no), and none while muted', async () => {
  const { p, kv, at } = logic();
  assert.deepEqual(await p.sound('wait'), { ok: true, play: true });
  assert.deepEqual(await p.sound('wait'), { ok: true, play: false }, 'the other page');
  at(NOW + SOUND_GAP_MS);
  kv.obj = { muted: true };
  assert.deepEqual(await p.sound('done'), { ok: true, play: false, muted: true }, 'muted in either page: silent in both');
  kv.obj = { muted: false };
  assert.deepEqual(await p.sound('done'), { ok: true, play: true });
  assert.deepEqual(await p.sound('boom'), { ok: false, error: 'INVALID_PARAMS' });
});

test('a page on the channel asks with type "sound"; the title-bar view with office_view op "sound"', async () => {
  const { p, posts } = logic();
  p.onMessage({ type: 'sound', reqId: 'v1:s', viewId: 'v1', name: 'error' });
  await flush();
  await flush();
  assert.deepEqual(posts.find((m) => m.reqId === 'v1:s'), { type: 'result', reqId: 'v1:s', ok: true, play: true });
  assert.deepEqual(viewToolArgs({ op: 'sound', viewId: 'side', name: 'wait' }), { op: 'sound', viewId: 'side', name: 'wait' });
  assert.match(viewToolArgs({ op: 'sound', viewId: 'side', name: 'boom' }).error, /name/);
  assert.match(viewToolArgs({ op: 'sound', name: 'wait' }).error, /viewId/);
  const r = await runViewTool({ op: 'sound', viewId: 'side', name: 'done' }, p.viewDeps());
  assert.deepEqual(r.result.structuredContent, { ok: true, play: false }, 'within 8 s of the error');
  // The title-bar view's bridge sends it as that op, and gives up soon (a late sound is a wrong one).
  const calls = [];
  const b = new AppBridge({ callServerTool: async (q, o) => { calls.push([q.arguments, o]); return { structuredContent: { ok: true, play: true } }; } }, () => {}, () => {}, { viewId: 'v', setTimeout: () => 0, clearTimeout: () => {} });
  assert.deepEqual(await b.request('sound', { name: 'wait' }, 5000), { ok: true, play: true });
  assert.deepEqual(calls[0][0], { op: 'sound', viewId: 'v', name: 'wait' });
  assert.ok(calls[0][1].timeout <= 5000);
  assert.equal(VIEW_TOOL, 'office_view');
});

// ── The page: which changes sound, the speaker switch ──────────────────────────────────────────

function page(model) {
  const app = new App({ mode: 'standalone' });
  app.office = { settling: () => false, actors: new Map() };
  app._noteChanges(model, NOW);
  app.primed = true;
  const played = [];
  app._playSound = (k) => played.push(k);
  return { app, played };
}

const with_ = (m, change) => ({ ...m, entities: new Map([...m.entities].map(([id, e]) => [id, change(e) || e])) });

test('the page plays one sound for an update, only for changes once the office is open, never for helpers', () => {
  const m = buildModel(demoSnapshot(0, NOW), { now: NOW });
  const tasks = [...m.entities.values()].filter((e) => (e.kind === 'task' || e.kind === 'session') && e.status === 'running' && !e.quiet).map((e) => e.id);
  assert.ok(tasks.length >= 3);
  const { app, played } = page(m);
  // Three start waiting and one finishes, in one update: one ding.
  const m1 = with_(m, (e) => (tasks.slice(0, 3).includes(e.id) ? { ...e, status: 'awaiting', lastActivityAt: NOW } : e.id === tasks[3] ? { ...e, status: 'done', lastActivityAt: NOW } : null));
  app._noteChanges(m1, NOW + 1000);
  assert.deepEqual(played, ['wait']);
  // Then one fails.
  const m2 = with_(m1, (e) => (e.id === tasks[0] ? { ...e, status: 'error' } : null));
  app._noteChanges(m2, NOW + 2000);
  assert.deepEqual(played, ['wait', 'error']);
  // Nothing new: nothing.
  app._noteChanges(m2, NOW + 3000);
  assert.equal(played.length, 2);
  // Helpers (specialists) never sound on their own.
  const worker = [...m.entities.values()].find((e) => e.kind === 'worker');
  if (worker) {
    app._noteChanges(with_(m2, (e) => (e.id === worker.id ? { ...e, status: 'error' } : null)), NOW + 4000);
    assert.equal(played.length, 2);
  }
  // The first look, and the first seconds of the office: silent.
  const fresh = page(m);
  fresh.app.office = { settling: () => true, actors: new Map() };
  fresh.app._noteChanges(m1, NOW + 1000);
  assert.deepEqual(fresh.played, []);
  const first = new App({ mode: 'standalone' });
  first.office = { settling: () => false, actors: new Map() };
  let n = 0;
  first._playSound = () => n++;
  first._noteChanges(m1, NOW);
  assert.equal(n, 0, 'what is already so when it opens');
});

test('the page asks the logic page before playing (one in sight at once, one out of sight a little later); muted asks nothing', async () => {
  const m = buildModel(demoSnapshot(0, NOW), { now: NOW });
  const app = new App({ mode: 'standalone' });
  const asked = [];
  let answer = { ok: true, play: true };
  app.bridge = { request: async (type, payload) => { asked.push([type, payload.name]); return answer; } };
  const played = [];
  app.sounds = { play: (k) => played.push(k), unlock() {} };
  app.visible = true;
  app._playSound('wait');
  await flush();
  assert.deepEqual(asked, [['sound', 'wait']]);
  assert.deepEqual(played, ['wait']);
  answer = { ok: true, play: false };
  app._playSound('done');
  await flush();
  assert.deepEqual(played, ['wait'], 'the other page played it');
  app.prefs.muted = true;
  app._playSound('error');
  await flush();
  assert.equal(asked.length, 2, 'muted: not even asked');
  assert.ok(HIDDEN_CLAIM_DELAY_MS > 0 && HIDDEN_CLAIM_DELAY_MS < 2000);
  // Without a logic page (the preview), the page's own gate.
  const alone = new App({ mode: 'standalone' });
  const p2 = [];
  alone.sounds = { play: (k) => p2.push(k), unlock() {} };
  alone._playSound('wait');
  alone._playSound('wait');
  assert.deepEqual(p2, ['wait']);
  alone.prefs.muted = true;
  alone.soundGate = new SoundGate();
  alone._playSound('error');
  assert.deepEqual(p2, ['wait'], 'muted in the preview too');
  assert.ok(m.entities.size);
});

test('the speaker (under More): kept with the switches, sounds on by default; it says how it is set and what a click does', () => {
  const defaults = { xmas: true, spring: true, demo: false, hideQuiet: false, muted: false };
  assert.equal(prefsFromStore({}, defaults).muted, false, 'on until muted');
  assert.equal(prefsFromStore({ muted: true }, defaults).muted, true);
  assert.equal(prefsFromStore({ muted: 'yes' }, defaults).muted, false, 'only a real true');
  assert.equal(prefsToStore({ ...defaults, muted: true, order: [], seen: [] }).muted, true);
  assert.ok(MORE_ITEMS.includes('soundToggle'), 'in the menu');
  for (const [lang, on, off] of [['zh-CN', /有声音/, /已静音/], ['en', /on/, /muted/]]) {
    const t = makeT(lang);
    const tipOn = chipTip('soundToggle', { muted: false }, t);
    const tipOff = chipTip('soundToggle', { muted: true }, t);
    assert.match(tipOn.now, on);
    assert.match(tipOff.now, off);
    assert.match(tipOn.body, lang === 'en' ? /ding/ : /叮/);
    assert.notEqual(tipOn.click, tipOff.click);
    const item = (muted) => menuItem('soundToggle', { muted }, t);
    assert.deepEqual([item(false).role, item(false).checked, item(false).state], ['menuitemcheckbox', true, t('menu_on')]);
    assert.deepEqual([item(true).checked, item(true).state], [false, t('menu_off')]);
    assert.ok(item(true).title.includes(tipOff.body) && item(true).title.includes(tipOff.now), 'the same words in its title');
  }
});
