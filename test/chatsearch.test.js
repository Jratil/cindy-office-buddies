// What was said in one conversation with the words searched for, the latest first and nothing left out
// (chatsearch.js), though Cindy hands over only the best 50 matches of each question, whenever they
// were. All conversations here are made up.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { POOL, chatHits, oneHit, poolFull } from '../src/chatsearch.js';
import { fold } from '../src/search.js';

const NOW = Date.parse('2026-12-15T12:00:00Z');
const MIN = 60000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

/**
 * A made-up Cindy with these messages ([{ id, at, text }]): it looks for any of the words, gives the 50 in which they
 * are most often (shorter ones first), `perPage` at a time, and says how many there are in its answer (`tells`).
 */
function cindy(said, perPage = 14, tells = true) {
  const asked = [];
  const ask = async (text, { from, to, cursor }) => {
    asked.push([text, from, to, cursor]);
    const words = fold(text).match(/[\p{L}\p{N}]+/gu) || [];
    const score = (m) => words.reduce((n, w) => n + fold(m.text).split(w).length - 1, 0) / (m.text.length + 20);
    const best = said.filter((m) => m.at >= from && (!to || m.at < to) && words.some((w) => fold(m.text).includes(w)))
      .sort((a, b) => score(b) - score(a) || a.at - b.at).slice(0, POOL);
    const at = Number(cursor || 0);
    const hits = best.slice(at, at + perPage);
    return { hits, size: hits.length, full: tells && best.length >= POOL, next: at + perPage < best.length ? String(at + perPage) : '' };
  };
  return { ask, asked };
}
/** Every page of a search, one after the other. */
async function pages(c, query, o = {}) {
  const out = [];
  let p = { next: 0 };
  do {
    const from = c.asked.length;
    const before = p.next;
    p = await chatHits({ ask: c.ask, query, now: NOW, before, any: p.any, ...o });
    out.push({ ...p, calls: c.asked.length - from });
    assert.ok(!p.next || !before || p.next < before, 'it gets on');
    assert.ok(out.length < 100, 'it ends');
  } while (p.next);
  return out;
}
const ids = (hits) => hits.map((m) => m.id);

test('the word is in hundreds of messages, most often days ago: today\'s come first all the same, then the ones before, none left out', async () => {
  // A few today, in which the word is said once; days ago it was all about it.
  const said = [];
  for (let i = 0; i < 16; i++) said.push({ id: `today${i}`, at: NOW - HOUR - i * 3 * MIN, text: `这一张图已经画好了，顺便把说明也改了一遍，其他的都没有动，可以看看 ${i}` });
  for (let d = 4; d <= 6; d++) for (let i = 0; i < 40; i++) said.push({ id: `d${d}-${i}`, at: NOW - d * DAY - i * 7 * MIN, text: `图纸图样画图改图 ${i}` });
  const c = cindy(said);
  const all = await pages(c, '图', { since: NOW - 7 * DAY });
  assert.deepEqual(ids(all[0].hits).slice(0, 16), Array.from({ length: 16 }, (_, i) => `today${i}`));
  assert.ok(all[0].calls <= 10, `${all[0].calls} calls for the first page`);
  const first = c.asked.slice(0, all[0].calls).map(String);
  assert.equal(new Set(first).size, first.length, 'nothing is asked twice');
  const found = all.flatMap((p) => p.hits);
  assert.deepEqual(ids(found), ids(said.slice().sort((a, b) => b.at - a.at)), 'all of them, in order, each once');
  assert.ok(all.every((p) => p.calls <= 16) && all.slice(0, -1).every((p) => p.hits.length >= 20 || p.calls >= 16), all.map((p) => `${p.hits.length}/${p.calls}`).join(' '));
});

test('few matches: all of them at once, with no other question; none: none', async () => {
  const said = Array.from({ length: 33 }, (_, i) => ({ id: `m${String(i).padStart(2, '0')}`, at: NOW - i * DAY, text: `海报 ${i}` }));
  const c = cindy(said);
  const [first, second] = await pages(c, '海报');
  assert.deepEqual([first.hits.length, first.calls, second.hits.length, first.next], [20, 3, 13, said[19].at]);
  assert.deepEqual(ids(first.hits.concat(second.hits)), ids(said));
  const none = await chatHits({ ask: c.ask, query: '没有的词', now: NOW });
  assert.deepEqual([none.hits, none.next], [[], 0]);
  // Only of the days looked at, and before the moment the last page ended at.
  assert.deepEqual(ids((await chatHits({ ask: c.ask, query: '海报', since: NOW - 3 * DAY, before: NOW - DAY, now: NOW })).hits), ['m02', 'm03']);
});

test('spread any way, with gaps, at one moment, or all in the last minutes: nothing is lost and nothing comes twice', async () => {
  let seed = 7;
  const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  const shapes = {
    even: (i) => NOW - i * 2 * HOUR,
    'two heaps a year apart': (i) => NOW - (i % 2 ? 365 * DAY : 0) - i * MIN,
    'one moment': (i) => NOW - 5 * DAY - (i < 90 ? 0 : i * HOUR),
    'just now': (i) => NOW - i * 900,
    'ever closer together': (i) => NOW - Math.round(1.09 ** i) - i,
    any: () => Math.floor(NOW - random() ** 4 * 400 * DAY),
    'closer still': (i) => NOW - Math.round(1.03 ** i) - i,
  };
  for (const [name, at] of Object.entries(shapes)) {
    // Some match better than others; or all alike, and Cindy hands over the oldest.
    for (const [since, words] of [[0, 9], [NOW - 7 * DAY, 9], [0, 1], [NOW - 7 * DAY, 1]]) {
      const n = name === 'closer still' ? 700 : 240;
      const said = Array.from({ length: n }, (_, i) => ({ id: `m${String(i).padStart(3, '0')}`, at: at(i), text: `图 ${'说明 '.repeat(i % words)}${100 + i}` }));
      const all = await pages(cindy(said), '图', { since });
      const found = all.flatMap((p) => p.hits);
      const want = said.filter((m) => m.at >= since);
      const line = `${name}: ${all.map((p) => `${p.hits.length}/${p.calls}`).join(' ')}`;
      assert.ok(all.every((p) => p.calls <= (n > 240 ? 32 : 24)), line);
      assert.ok(/^two/.test(name) || all.slice(0, -1).every((p) => p.hits.length), line);
      // So many at one moment that Cindy itself cannot tell them apart: its best 50 of them.
      if (name === 'one moment') assert.ok(found.length >= want.length - 41 && new Set(ids(found)).size === found.length, `${name}: ${found.length} of ${want.length}`);
      else assert.deepEqual([found.length, new Set(ids(found)).size], [want.length, want.length], name);
      assert.ok(found.every((m, i) => !i || m.at <= found[i - 1].at), name);
    }
  }
});

test('several words: the messages with all of them; never said together, those with any', async () => {
  const said = [];
  for (let i = 0; i < 80; i++) said.push({ id: `a${i}`, at: NOW - i * HOUR, text: `图 ${i}` }, { id: `b${i}`, at: NOW - i * HOUR - MIN, text: `海报的事 ${i}` });
  for (let i = 0; i < 60; i++) said.push({ id: `ab${i}`, at: NOW - i * 2 * HOUR - 2 * MIN, text: `海报里的这张图还在 ${i}` });
  const c = cindy(said);
  const found = (await pages(c, '图 海报')).flatMap((p) => p.hits);
  assert.deepEqual(ids(found), Array.from({ length: 60 }, (_, i) => `ab${i}`));
  const times = (word) => c.asked.filter(([text]) => text === word).length;
  assert.ok(times('海报') > 3 * times('图'), `stretch by stretch for the longer word: ${times('海报')}, ${times('图')}`);
  // A file's name is words to Cindy, and one thing here.
  const files = cindy([{ id: 'x', at: NOW - 1, text: 'see login.js' }, { id: 'y', at: NOW - 2, text: 'login and js apart' }]);
  assert.deepEqual(ids((await pages(files, 'login.js'))[0].hits), ['x']);
  const apart = said.filter((m) => !m.id.startsWith('ab'));
  assert.deepEqual(ids((await pages(cindy(apart), '图 海报')).flatMap((p) => p.hits)), ids(apart.slice().sort((a, b) => b.at - a.at)));
  // One of them in few messages: those with any of the two all the same, not only the first of Cindy's best.
  const rare = apart.filter((m) => m.id.startsWith('a') || Number(m.id.slice(1)) < 40);
  assert.deepEqual(ids((await pages(cindy(rare), '图 海报')).flatMap((p) => p.hits)), ids(rare.slice().sort((a, b) => b.at - a.at)));
  // Past the last one with both, the others are not taken for it.
  const last = [{ id: 'both', at: NOW - MIN, text: '海报里的这张图还在' }, ...apart.slice(0, 20)];
  const first = await chatHits({ ask: cindy(last).ask, query: '图 海报', now: NOW });
  assert.deepEqual([ids(first.hits), first.next, first.any], [['both'], 0, false]);
  assert.deepEqual((await chatHits({ ask: cindy(last).ask, query: '图 海报', before: NOW - MIN, any: first.any, now: NOW })).hits, []);
});

// Messages that match equally well come the oldest first: the best 50 of a stretch then say nothing of its end.
test('many messages alike, and the one with all of the words is far back: a page may be empty, but always gets on, and says that there is more', async () => {
  const said = Array.from({ length: 1400 }, (_, i) => ({ id: `m${i}`, at: NOW - i * HOUR, text: `海报的事 ${1000 + i}` }));
  const alike = await pages(cindy(said), '海报');
  assert.deepEqual(ids(alike.flatMap((p) => p.hits)), ids(said));
  assert.ok(alike.every((p) => p.hits.length >= 20 || !p.next), alike.map((p) => `${p.hits.length}/${p.calls}`).join(' '));
  for (let i = 0; i < 1400; i++) said.push({ id: `n${i}`, at: NOW - i * HOUR - 2 * MIN, text: `那张图的 ${1000 + i}` });
  said.push({ id: 'both', at: NOW - 1300 * HOUR - MIN, text: '海报里的这张图还在' });
  const all = await pages(cindy(said), '图 海报');
  assert.deepEqual([ids(all.flatMap((p) => p.hits)), all[0].hits, all[0].next > 0], [['both'], [], true]);
  assert.ok(all.length <= 14 && all.every((p) => p.calls <= 24), all.map((p) => p.calls).join(' '));
  // Whether they were said together at all was looked into for the first page, and not again for each.
  const c = cindy(said);
  await chatHits({ ask: c.ask, query: '图 海报', before: NOW - 1320 * HOUR, any: false, now: NOW });
  assert.ok(c.asked.length > 3 && !c.asked.some(([, from, , cursor]) => !from && cursor));
});

// An answer of some thousand characters says each word once, and 50 short messages with one of them match better.
test('a long message with each of the words once, behind many short ones with one of them: it is the one found, not those', async () => {
  const said = Array.from({ length: 200 }, (_, i) => ({ id: `a${i}`, at: NOW - i * HOUR, text: `图 ${i}` }));
  for (let i = 0; i < 40; i++) said.push({ id: `b${i}`, at: NOW - i * HOUR - MIN, text: `海报 ${i}` });
  const long = (id, at) => ({ id, at, text: `${'说明文字'.repeat(300)}图${'说明文字'.repeat(300)}海报` });
  said.push(long('new', NOW - 30 * HOUR), long('old', NOW - 300 * HOUR));
  for (const query of ['图 海报', '海报 图']) {
    const [one, ...more] = await pages(cindy(said), query);
    assert.deepEqual([ids(one.hits), one.any, more], [['new', 'old'], false, []], query);
    assert.ok(one.calls <= 8, `${one.calls} calls: one of the words is in few messages, and that is all there is`);
    assert.equal((await oneHit({ ask: cindy(said).ask, query })).id, 'new');
    assert.equal((await oneHit({ ask: cindy(said).ask, query, since: NOW - 20 * HOUR })), null);
  }
  // Both words all over it: the 50 best for each, and for the two together, then say what can be said.
  for (let i = 0; i < 100; i++) said.push({ id: `c${i}`, at: NOW - i * HOUR - 2 * MIN, text: `海报 ${i}` });
  assert.equal(await oneHit({ ask: cindy(said).ask, query: '图 海报' }), null);
  said.push({ id: 'short', at: NOW - 50 * HOUR, text: '海报的那张图，别的话，别的话' });
  const c = cindy(said);
  assert.equal((await oneHit({ ask: c.ask, query: '图 海报' })).id, 'short');
  assert.equal(c.asked.at(-1)[0], '图 海报', 'the last to be tried');
  // Looked into, it is the same: those with both, and none of the hundreds with one.
  for (let i = 0; i < 20; i++) said.push({ id: `d${i}`, at: NOW - 400 * HOUR, text: `海报海报海报 ${i}` });
  const all = await pages(cindy(said), '图 海报');
  assert.deepEqual([ids(all.flatMap((p) => p.hits)), all.some((p) => p.any)], [['new', 'short', 'old'], false]);
});

test('several words, most of them in many messages: those with all of them once each, though they turn up for every word; past the last one it ends at once', async () => {
  const said = Array.from({ length: 120 }, (_, i) => ({ id: `a${i}`, at: NOW - i * HOUR, text: `图 ${i}` }));
  for (let i = 0; i < 30; i++) said.push({ id: `both${i}`, at: NOW - i * HOUR - MIN, text: `图和海报 ${i}` });
  const all = await pages(cindy(said), '图 海报');
  assert.deepEqual(all.map((p) => ids(p.hits)), [Array.from({ length: 20 }, (_, i) => `both${i}`), Array.from({ length: 10 }, (_, i) => `both${20 + i}`)]);
  const c = cindy(said);
  assert.deepEqual([(await chatHits({ ask: c.ask, query: '图 海报', before: NOW - 40 * HOUR, any: false, now: NOW })).hits, c.asked.length <= 2], [[], true], `${c.asked.length} calls`);
  // Only the days looked at, also when a page goes back to their beginning.
  const often = said.filter((m) => m.id.startsWith('a'));
  for (let i = 0; i < 120; i++) often.push({ id: `b${i}`, at: NOW - i * HOUR - 2 * MIN, text: `海报 ${i}` });
  for (let i = 0; i < 12; i++) often.push({ id: `c${i}`, at: NOW - i * 10 * HOUR - MIN, text: `图和海报 ${i}` });
  for (let h = 52; h < 110; h += 3) {
    const days = await pages(cindy(often), '图 海报', { since: NOW - h * HOUR });
    assert.deepEqual(ids(days.flatMap((p) => p.hits)), ids(often.filter((m) => m.id.startsWith('c') && m.at >= NOW - h * HOUR)), `${h} hours`);
    assert.ok(days.length < 3, `${h} hours: ${days.map((p) => `${p.hits.length}/${p.calls}`).join(' ')}`);
  }
});

test('it takes long (another computer): what there is by then is the page, whole up to where the next one goes on', async () => {
  const said = Array.from({ length: 400 }, (_, i) => ({ id: `m${i}`, at: NOW - i * HOUR, text: `图 ${'说明 '.repeat(i % 7)}${i}` }));
  const quick = await pages(cindy(said, 5), '图');
  const slow = await pages(cindy(said, 5), '图', { late: () => true });
  assert.ok(slow[0].calls < quick[0].calls && slow[0].hits.length > 0 && slow[0].hits.length < 20, `${slow[0].hits.length} with ${slow[0].calls} instead of ${quick[0].calls}`);
  for (const all of [quick, slow]) assert.deepEqual(ids(all.flatMap((p) => p.hits)), ids(said));
});

test('another computer does not say how many there are: counted, so nothing is left out there either', async () => {
  const said = Array.from({ length: 300 }, (_, i) => ({ id: `m${i}`, at: NOW - i * HOUR, text: `图 ${1000 + i}` }));
  const all = await pages(cindy(said, 14, false), '图');
  assert.deepEqual(ids(all.flatMap((p) => p.hits)), ids(said));
  const some = said.slice(0, 50);
  assert.deepEqual(ids((await pages(cindy(some, 14, false), '图')).flatMap((p) => p.hits)), ids(some));
  // Those that cannot be shown count too.
  const c = cindy(said, 14, false);
  const odd = { ask: async (...a) => { const r = await c.ask(...a); return { ...r, hits: r.hits.filter((m) => !m.id.endsWith('5')) }; }, asked: c.asked };
  assert.deepEqual(ids((await pages(odd, '图')).flatMap((p) => p.hits)), ids(said).filter((id) => !id.endsWith('5')));
});

test('whether Cindy may be holding something back', () => {
  assert.deepEqual([{ pool_size: 49 }, { pool_size: 50 }, { pool_size: 12, pool_capped: true }, {}, { pool_size: 100 }].map(poolFull), [false, true, true, false, true]);
});
