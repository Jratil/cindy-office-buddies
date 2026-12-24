import { test } from 'node:test';
import assert from 'node:assert/strict';
import { OriginStore, originKey, ORIGIN_MAX, ORIGIN_MAX_AGE_DAYS } from '../../src/host/origins.js';
import { readKv, updateKv } from '../../src/host/kvstore.js';

// Kept in the plugin's /kv, so that the tags are there as soon as the office opens.
const NOW = Date.parse('2026-12-07T10:00:00+08:00');
const DAY = 24 * 3600 * 1000;

function fakeKv(initial = {}) {
  let store = JSON.parse(JSON.stringify(initial));
  const log = [];
  const fetchFn = async (url, init = {}) => {
    log.push(init.method || 'GET');
    if (url !== '/kv') return { ok: false, status: 404, json: async () => ({}) };
    if (init.method === 'PUT') {
      store = JSON.parse(init.body);
      return { ok: true, status: 204, json: async () => ({}) };
    }
    return { ok: true, status: 200, json: async () => JSON.parse(JSON.stringify(store)) };
  };
  return { fetchFn, get: () => store, log };
}

test('only a hashed task key and the buddy id are kept; "not a buddy" counts as known', () => {
  const st = new OriginStore();
  st.set('session-abc-123', 'cindy-default', NOW);
  st.set('task-mine', null, NOW);
  assert.deepEqual(st.get('session-abc-123'), { known: true, companionId: 'cindy-default' });
  assert.deepEqual(st.get('task-mine'), { known: true, companionId: null }, "the owner's own task is known: never asked again");
  assert.deepEqual(st.get('never-seen'), { known: false, companionId: null });
  const json = st.toJSON();
  const text = JSON.stringify(json);
  assert.ok(!text.includes('session-abc-123') && !text.includes('task-mine'), 'no raw task ids');
  assert.deepEqual(Object.keys(json.items).sort(), [originKey('session-abc-123'), originKey('task-mine')].sort());
  assert.ok(Object.keys(json.items).every((k) => /^[0-9a-z]{1,8}$/.test(k)));
  assert.deepEqual(json.buddies, ['cindy-default']);
  assert.equal(json.items[originKey('task-mine')][0], 0);
  // An id that does not look like a buddy id is stored as "not a buddy", never as text.
  st.set('t-odd', 'has spaces / and slashes', NOW);
  assert.deepEqual(st.get('t-odd'), { known: true, companionId: null });
});

test('reload keeps the answers; touching only marks a change on a new day', () => {
  const st = new OriginStore();
  st.set('a', 'bot1', NOW);
  st.set('b', null, NOW);
  const back = new OriginStore();
  assert.equal(back.load(JSON.parse(JSON.stringify(st.toJSON())), NOW + 3600 * 1000), 2);
  assert.equal(back.dirty, false, 'loading is not a change');
  assert.deepEqual(back.get('a'), { known: true, companionId: 'bot1' });
  back.touch(['a', 'b'], NOW + 2 * 3600 * 1000);
  assert.equal(back.dirty, false, 'same day: nothing to save');
  back.touch(['a'], NOW + DAY);
  assert.equal(back.dirty, true, 'seen on a new day');
});

test('the conversation a task was sent from is kept as the same kind of hash; an earlier version\'s entries are read and marked as still to be looked up', () => {
  const st = new OriginStore();
  st.set('t1', 'bot1', NOW, 'chat-abc-123');
  st.set('t2', null, NOW, 'task-xyz');
  st.set('t3', null, NOW);
  assert.deepEqual([st.sender('t1'), st.sender('t2'), st.sender('t3'), st.sender('never')], [
    { key: originKey('chat-abc-123'), old: false }, { key: originKey('task-xyz'), old: false }, { key: '', old: false }, { key: '', old: false },
  ]);
  const json = JSON.parse(JSON.stringify(st.toJSON()));
  const day = Math.floor(NOW / DAY);
  assert.deepEqual(json, { v: 2, buddies: ['bot1'], items: { [originKey('t1')]: [1, day, originKey('chat-abc-123')], [originKey('t2')]: [0, day, originKey('task-xyz')], [originKey('t3')]: [0, day] } });
  const back = new OriginStore();
  assert.equal(back.load(json, NOW), 3);
  assert.deepEqual(back.sender('t1'), st.sender('t1'));
  // The other conversation of a task that is known already is news.
  back.set('t1', 'bot1', NOW, 'chat-abc-123');
  assert.equal(back.dirty, false);
  back.set('t1', 'bot1', NOW, 'another');
  assert.equal(back.dirty, true);

  // Version 1 had only who sent it.
  const old = new OriginStore();
  assert.equal(old.load({ v: 1, buddies: ['bot1'], items: { [originKey('a')]: [1, day], [originKey('b')]: [0, day], [originKey('c')]: [1, day, 'abc'] } }, NOW), 2);
  assert.deepEqual(old.get('a'), { known: true, companionId: 'bot1' }, 'who it was still counts');
  assert.deepEqual([old.sender('a').old, old.sender('b').old], [true, true], 'nobody\'s may have been sent by a task');
  old.set('a', 'bot1', NOW, 'chat');
  assert.equal(old.dirty, true, 'the same buddy, and yet something to keep');
  // Saved again, those not looked up since are still marked.
  const next = new OriginStore();
  next.load(JSON.parse(JSON.stringify(old.toJSON())), NOW);
  assert.deepEqual([next.sender('a'), next.sender('b')], [{ key: originKey('chat'), old: false }, { key: '', old: true }]);
  // Odd ones are left out.
  assert.equal(next.load({ v: 2, buddies: [], items: { a: [0, day, 'Not A Key'], b: [0, day, 7], c: [0, day, 'ok'], d: [0, day, 'ok', 1], e: [0, day, 0] } }, NOW), 2);
  assert.deepEqual([...next.items.keys()], ['c', 'e']);
  // Every entry with a sender of its own, and as many buddies with ids as long as can be: within the share of /kv, the latest in it.
  const full = new OriginStore();
  for (let i = 0; i < 600; i++) full.set(`task-${i}`, `bot_${i % 190}_${'x'.repeat(70)}`, NOW + i, `chat-${i}`);
  const text = JSON.stringify(full.toJSON());
  assert.ok(text.length <= 30000, `${text.length}`);
  assert.ok(Object.keys(JSON.parse(text).items).length > 380);
  assert.ok(JSON.parse(text).items[originKey('task-599')]);
});

test('at most 500 entries: the least recently seen go first; entries unseen for 30 days are dropped', () => {
  assert.equal(ORIGIN_MAX, 500);
  assert.equal(ORIGIN_MAX_AGE_DAYS, 30);
  const st = new OriginStore();
  for (let i = 0; i < 500; i++) st.set(`t${i}`, 'bot1', NOW - 10 * DAY + i);
  st.touch(['t0'], NOW); // t0 was used again today
  st.set('t500', null, NOW);
  assert.equal(st.items.size, 500);
  assert.ok(st.get('t0').known, 'recently used stays');
  assert.ok(!st.get('t1').known, 'the least recently seen went');
  // Not seen for over 30 days: gone.
  const old = new OriginStore();
  old.set('x', 'bot1', NOW - 31 * DAY);
  old.set('y', 'bot1', NOW);
  old.trim(NOW);
  assert.ok(!old.get('x').known);
  assert.ok(old.get('y').known);
  // The full cap with long buddy ids stays inside its share of /kv. test/looks/customstore.test.js checks the whole object.
  const big = new OriginStore();
  for (let i = 0; i < 700; i++) big.set(`task-${i}`, `bot_${i % 60}_${'x'.repeat(40)}`, NOW);
  assert.equal(big.items.size, 500);
  assert.equal(Object.keys(big.toJSON().items).length, 500);
  assert.ok(JSON.stringify(big.toJSON()).length < 30000);
});

test('bad stored data is thrown away and looked up again', () => {
  const st = new OriginStore();
  const day = Math.floor(NOW / DAY);
  assert.equal(st.load(null, NOW), 0);
  assert.equal(st.load('x', NOW), 0);
  assert.equal(st.load([], NOW), 0);
  assert.equal(st.load({ v: 2, buddies: [], items: {} }, NOW), 0, 'unknown version');
  assert.equal(st.load({ v: 1, buddies: 'bot1', items: {} }, NOW), 0);
  assert.equal(st.load({ v: 1, buddies: ['bot1'], items: [] }, NOW), 0);
  assert.equal(st.load({ v: 1, buddies: ['<script>'], items: { abc: [1, day] } }, NOW), 0, 'a buddy id of the wrong shape drops it all');
  // Single bad entries are skipped, the good ones kept.
  const n = st.load({ v: 1, buddies: ['bot1'], items: {
    abc: [1, day], // good
    'Bad-Key': [1, day],
    toolong123: [1, day],
    def: [2, day], // buddy number out of range
    ghi: [1, day + 5], // from the future
    jkl: [1, day - 40], // too old
    mno: ['1', day],
    pqr: [0, day], // good: not a buddy
  } }, NOW);
  assert.equal(n, 2);
  assert.ok(st.items.has('abc') && st.items.has('pqr'));
});

test('saving merges into /kv: switches and order kept when results are saved, and the other way round', async () => {
  const kv = fakeKv({ xmas: true, demo: false, hideQuiet: true, order: ['lounge', 'c:abc'] });
  const st = new OriginStore();
  st.set('t1', 'bot1', NOW);
  await updateKv({ origins: st.toJSON() }, { fetchFn: kv.fetchFn });
  assert.deepEqual(kv.get().order, ['lounge', 'c:abc']);
  assert.equal(kv.get().hideQuiet, true);
  assert.equal(kv.get().origins.buddies[0], 'bot1');
  // The view saves its switches: the results stay.
  await updateKv({ xmas: false, demo: false, hideQuiet: true, order: ['c:abc'] }, { fetchFn: kv.fetchFn });
  assert.equal(kv.get().xmas, false);
  assert.ok(kv.get().origins && kv.get().origins.items[originKey('t1')], 'results not lost');
  // Under a lock when the page has Web Locks.
  const taken = [];
  const locks = { request: async (name, fn) => { taken.push(name); return fn(); } };
  await updateKv({ demo: true }, { fetchFn: kv.fetchFn, locks });
  assert.deepEqual(taken, ['office-buddies-kv']);
  // Nothing is written when the current object cannot be read (that would wipe the rest).
  const broken = { fetchFn: async (url, init = {}) => { if (init.method === 'PUT') throw new Error('should not write'); return { ok: false, status: 500, json: async () => ({}) }; } };
  await assert.rejects(updateKv({ xmas: true }, broken));
  assert.deepEqual(await readKv(kv.fetchFn), kv.get());
});
