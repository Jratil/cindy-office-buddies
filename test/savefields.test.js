// What a page may write of the stored settings: a switch saved by one office page no longer
// writes the other switches back from that page's old copy; the kept order is not rewritten over the
// cap and does not undo a drag; live cat pets are stored under the real day even when a demo time is
// picked meanwhile.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { App } from '../src/app.js';
import { keepOrder, blockKey, MAX_ORDER } from '../src/arrange.js';
import { setDemoClock, realNow } from '../src/democlock.js';
import { dayKey } from '../src/cues.js';

/** A fake /kv with a lock whose writes can be held back. */
function kv(initial) {
  const box = { stored: JSON.parse(JSON.stringify(initial)), puts: 0 };
  box.fetch = async (url, init) => {
    assert.equal(url, '/kv');
    if (!init) return { ok: true, json: async () => JSON.parse(JSON.stringify(box.stored)) };
    box.puts++;
    box.stored = JSON.parse(init.body);
    return { ok: true };
  };
  return box;
}

test('a switch saved in one page writes only that switch: another page\'s mute, order and language stay', async () => {
  const box = kv({ xmas: false, muted: true, order: ['p:abc', 'standalone'], arranged: true, lang: 'en', photoNames: true });
  const app = new App({ mode: 'plugin' });
  app.kvFetch = box.fetch;
  app.kvLocks = { request: async (name, fn) => fn() };
  // This page read the switches before the other page muted and arranged: its copy is old.
  app.prefs.muted = false;
  app.prefs.order = [];
  app.prefs.lang = null;
  app.prefsRead = true;
  app.prefs.xmas = true;
  app.prefs.xmas = !app.prefs.xmas; // as _toggleXmas does, without the page around it
  await app._savePrefs('xmas');
  assert.deepEqual(box.stored, { xmas: false, muted: true, order: ['p:abc', 'standalone'], arranged: true, lang: 'en', photoNames: true });
  app.prefs.photoNames = false;
  await app._savePrefs('photoNames');
  assert.equal(box.stored.photoNames, false);
  assert.equal(box.stored.muted, true, 'the mute set in the other page stays');
  assert.deepEqual(box.stored.order, ['p:abc', 'standalone'], 'and its arrangement');
  assert.equal(box.stored.lang, 'en');
  // What could not be read: one switch saved is still only that switch, not the defaults over everything.
  app.prefsRead = false;
  app.prefs.muted = true;
  await app._savePrefs('muted');
  assert.deepEqual(Object.keys(box.stored).sort(), ['arranged', 'lang', 'muted', 'order', 'photoNames', 'xmas']);
  assert.equal(box.stored.lang, 'en');
});

test('over the cap the kept order is the same list when nothing is new (nothing written on every snapshot)', () => {
  const present = Array.from({ length: MAX_ORDER + 5 }, (_, i) => 'p:' + i.toString(36));
  const first = keepOrder([], present);
  assert.equal(first.length, MAX_ORDER);
  assert.equal(keepOrder(first, present), first);
  assert.equal(keepOrder(keepOrder(first, present), present), first);
});

test('a drag made while the kept order is being saved is not undone', async () => {
  const team = (path) => ({ id: 'project:' + path, kind: 'project', title: path, members: ['task:' + path], path });
  const [A, B, C] = ['/Users/someone/a', '/Users/someone/b', '/Users/someone/c'].map(team);
  const [kA, kB, kC] = [A, B, C].map(blockKey);
  const box = kv({ order: [kA, kB] });
  const app = new App({ mode: 'plugin' });
  app.prefs.demo = false;
  app.prefsRead = true;
  app.prefs.order = [kA, kB];
  app.kvFetch = box.fetch;
  let release;
  const held = new Promise((r) => (release = r));
  app.kvLocks = { request: async (name, fn) => { await held; return fn(); } };
  const saving = app._keepOrder([A, B, C]); // C is new: kept in the page at once, saved under the lock
  assert.deepEqual(app.prefs.order, [kA, kB, kC]);
  app.prefs.order = [kC, kB, kA]; // the owner drags meanwhile
  release();
  await saving;
  assert.deepEqual(app.prefs.order, [kC, kB, kA], 'the drag stays');
});

// The title-bar view's write is refused once its lock ran out, and
// the whole read-merge-write runs again under a fresh lock (apphost.js toolLocks).
test('the kept order run a second time (a refused write retried) takes on what is stored by then', async () => {
  const team = (path) => ({ id: 'project:' + path, kind: 'project', title: path, members: ['task:' + path], path });
  const [A, B, C, D] = ['/Users/someone/a', '/Users/someone/b', '/Users/someone/c', '/Users/someone/d'].map(team);
  const [kA, kB, kC, kD] = [A, B, C, D].map(blockKey);
  const box = kv({ order: [kA, kB] });
  const app = new App({ mode: 'app' });
  app.prefs.demo = false;
  app.prefsRead = true;
  app.prefs.order = [kA, kB];
  app.kvFetch = box.fetch;
  // The first run's write is refused; meanwhile the full page kept D: the second run sees it.
  app.kvLocks = {
    request: async (name, fn) => {
      const real = box.fetch;
      box.fetch = async (url, init) => (init ? { ok: false, status: 409 } : real(url, init));
      app.kvFetch = box.fetch;
      await fn().catch(() => null);
      box.fetch = real;
      app.kvFetch = real;
      box.stored = { order: [kA, kD, kB] };
      return fn();
    },
  };
  await app._keepOrder([A, B, C]);
  assert.deepEqual(box.stored.order, [kA, kD, kB, kC]);
  assert.deepEqual(app.prefs.order, [kA, kD, kB, kC], 'the page holds what was written, not its first try');
});

test('live cat pets are stored under the real day even if a demo time is picked before they are saved', async () => {
  const box = kv({});
  const app = new App({ mode: 'plugin' });
  app.prefs.demo = false;
  app.kvFetch = box.fetch;
  app.kvLocks = { request: async (name, fn) => fn() };
  app.pets = null;
  app._updateSummary = () => {};
  app._renderPanel = () => {};
  app._notePet(realNow());
  clearTimeout(app.petsTimer);
  try {
    setDemoClock(new Date(2027, 6, 15, 12).getTime()); // a demo time picked within the save delay
    await app._savePets();
  } finally {
    setDemoClock(null);
  }
  assert.equal(box.stored.pets.day, dayKey(realNow()));
  assert.equal(box.stored.pets.n, 1);
});
