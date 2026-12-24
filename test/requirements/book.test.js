// What the logic page keeps of the requirements (src/requirements/book.js): the list in /kv, and the file with the texts, the hand-outs and the reports.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ReqBook, SENDS_MAX, tellItem } from '../../src/requirements/book.js';
import { REQ_REPORT_MAX, REQ_TEXT_MAX } from '../../src/requirements/message.js';

const DAY = 24 * 3600 * 1000;

/** A book over a made-up /kv and file. `at`: its clock. */
function openBook({ kv = {}, file = null, at = 1000 * DAY } = {}) {
  const s = { kv: { ...kv }, file, at, writes: 0, told: 0, fail: '' };
  s.book = new ReqBook({
    fetchFn: async (_url, init) => {
      if (init?.method === 'PUT') s.kv = JSON.parse(init.body);
      return { ok: true, status: 200, json: async () => s.kv };
    },
    file: {
      read: async () => { if (s.fail === 'read') throw new Error('STORE_FAILED'); if (s.fail === 'broken') return JSON.parse('{'); return s.file; },
      write: async (data) => { if (s.fail === 'write') throw new Error('STORE_FAILED'); s.writes++; s.file = JSON.parse(JSON.stringify(data)); },
    },
    now: () => s.at,
    changed: () => { s.told++; },
  });
  return s;
}
const add = (id, name = id) => ({ kind: 'add', id, name, now: 5 });

test('changes to the list are merged into what is stored, together, and told once; nothing changed writes nothing', async () => {
  const s = openBook({ kv: { looks: 1 } });
  const { list, changed } = await s.book.change(add('aaaa1111'), { kind: 'join', id: 'aaaa1111', members: ['task:a'] });
  assert.deepEqual([changed, list[0].members.length, s.kv.looks, s.book.rev, s.told], [true, 1, 1, 1, 1]);
  assert.deepEqual(await s.book.list(), list);
  assert.equal((await s.book.change({ kind: 'join', id: 'aaaa1111', members: ['task:a'] })).changed, false);
  assert.deepEqual([s.book.rev, s.told], [1, 1]);
});

test('text, hand-outs and report of one: kept as they should be, read back by the next run; the pages are told no ids of Cindy\'s', async () => {
  const s = openBook({ kv: { requirements: [] } });
  await s.book.change(add('aaaa1111'));
  await s.book.edit('aaaa1111', () => ({ text: '  做这个\r\n再做那个 ' + '长'.repeat(REQ_TEXT_MAX) }));
  const send = { key: 'req-1', kind: 'group', at: 7.9, companionId: 'bot-a', group: { key: 'g1', name: ' 报名页\n' }, sessionId: 'chat-1', messageId: 'm-1', again: 1, more: 'x', endAt: -1 };
  await s.book.edit('aaaa1111', (was) => ({ sends: [...was.sends, send, { kind: 'mail', at: 1 }, { kind: 'buddy' }, null] }));
  await s.book.edit('aaaa1111', () => ({ report: { text: '做' + '完'.repeat(REQ_REPORT_MAX), at: 9, entity: 'task:a', callId: 'call-1', sessionId: 'sess-1', extra: 1 } }));
  const kept = (await s.book.info()).get('aaaa1111');
  assert.deepEqual([[...kept.text].length, kept.text.slice(0, 8), [...kept.report.text].length], [REQ_TEXT_MAX, '做这个\n再做那个', REQ_REPORT_MAX]);
  assert.deepEqual(kept.sends, [{ key: 'req-1', kind: 'group', at: 7, companionId: 'bot-a', group: { key: 'g1', name: '报名页' }, sessionId: 'chat-1', messageId: 'm-1' }]);
  assert.deepEqual([kept.report.at, kept.report.entity, kept.report.callId, kept.report.sessionId, 'extra' in kept.report], [9, 'task:a', 'call-1', 'sess-1', false]);
  const again = openBook({ kv: s.kv, file: s.file });
  assert.deepEqual((await again.book.info()).get('aaaa1111'), kept);
  assert.doesNotMatch(JSON.stringify(tellItem(kept)), /req-1|chat-1|m-1/);
  assert.deepEqual([tellItem(kept).sends[0].group.name, tellItem(kept).report.entity], ['报名页', 'task:a']);
  assert.deepEqual(['callId', 'sessionId'].filter((k) => k in tellItem(kept).report), []);
  // Only the latest hand-outs; the same once more is no change.
  const many = Array.from({ length: SENDS_MAX + 2 }, (_, i) => ({ kind: 'buddy', at: i + 1, companionId: 'b' }));
  assert.deepEqual((await s.book.edit('aaaa1111', () => ({ sends: many }))).sends.map((x) => x.at), [3, 4, 5, 6, 7]);
  const { writes, told } = s;
  const { infoRev } = s.book;
  await s.book.edit('aaaa1111', () => ({ sends: many }));
  await s.book.edit('aaaa1111', () => null);
  await s.book.edit('Not an id', () => ({ text: 'x' }));
  assert.deepEqual([s.writes, s.told, s.book.infoRev], [writes, told, infoRev]);
});

test('one after another, each on what the last one left; one that fails leaves everything as it was and the next one goes on', async () => {
  const s = openBook();
  await s.book.change(add('aaaa1111'), add('bbbb2222'));
  await Promise.all(['a', 'b', 'c'].map((t) => s.book.edit('aaaa1111', (was) => ({ text: was.text + t }))));
  assert.equal((await s.book.info()).get('aaaa1111').text, 'abc');
  s.fail = 'write';
  await assert.rejects(s.book.edit('aaaa1111', () => ({ text: 'lost' })), /STORE_FAILED/);
  s.fail = '';
  assert.equal((await s.book.edit('aaaa1111', (was) => ({ text: was.text + 'd' }))).text, 'abcd');
});

test('a file that cannot be read is not written over; a broken one, or one of another make, counts as empty', async () => {
  const s = openBook({ file: { v: 1, items: { aaaa1111: { text: '留着', at: 1 } } } });
  s.fail = 'read';
  await assert.rejects(s.book.edit('aaaa1111', () => ({ text: 'x' })), /STORE_FAILED/);
  s.fail = '';
  assert.equal((await s.book.info()).get('aaaa1111').text, '留着');
  const broken = openBook();
  broken.fail = 'broken';
  assert.equal((await broken.book.info()).size, 0);
  for (const file of [[], { v: 2, items: { aaaa1111: { text: 'x' } } }, { v: 1, items: [] }, { v: 1, items: { 'no id': { text: 'x' }, aaaa1111: 7 } }]) assert.equal((await openBook({ file }).book.info()).size, 0);
});

test('what is of no requirement any more goes after a day: until then it may only be on its way into the list', async () => {
  const s = openBook();
  await s.book.change(add('aaaa1111'));
  await s.book.edit('cccc3333', () => ({ text: 'its page has not written the list yet' }));
  await s.book.edit('aaaa1111', () => ({ text: 'a' }));
  assert.deepEqual(Object.keys(s.file.items), ['cccc3333', 'aaaa1111']);
  s.at += DAY;
  await s.book.edit('aaaa1111', () => ({ text: 'b' }));
  assert.deepEqual(Object.keys(s.file.items), ['aaaa1111']);
});
