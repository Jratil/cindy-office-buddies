import { test } from 'node:test';
import assert from 'node:assert/strict';
import { OriginStore, originKey, ORIGIN_MAX, ORIGIN_MAX_AGE_DAYS } from '../src/origins.js';
import { readKv, updateKv } from '../src/kvstore.js';

// 2026-12-07, owner's choice: keep "who sent this task" in the plugin's /kv so the "X派" tags are
// there as soon as the office opens.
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

test('at most 500 entries: the least recently seen go first; entries unseen for 30 days are dropped', () => {
  assert.equal(ORIGIN_MAX, 500);
  assert.equal(ORIGIN_MAX_AGE_DAYS, 30);
  const st = new OriginStore(5, 30);
  for (let i = 0; i < 5; i++) st.set(`t${i}`, 'bot1', NOW - (10 - i) * DAY);
  st.touch(['t0'], NOW); // t0 was used again today
  st.set('t5', null, NOW);
  assert.equal(st.items.size, 5);
  assert.ok(st.get('t0').known, 'recently used stays');
  assert.ok(!st.get('t1').known, 'the least recently seen went');
  // Not seen for over 30 days: gone.
  const old = new OriginStore(500, 30);
  old.set('x', 'bot1', NOW - 31 * DAY);
  old.set('y', 'bot1', NOW);
  old.trim(NOW);
  assert.ok(!old.get('x').known);
  assert.ok(old.get('y').known);
  // The full cap with long buddy ids stays inside its share of the host's 64 KB (customstore.test.js
  // checks the worst case and the whole /kv object).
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
