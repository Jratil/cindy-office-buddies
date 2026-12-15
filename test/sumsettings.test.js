// What the owner can set about the summaries besides the days: the rules they are written by and
// what they leave out, as kept in /kv (sumsettings.js). What comes of them: test/summaries.test.js,
// test/summarylogic.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RULES_MAX, EXCEPT_MAX, DEFAULT_RULES, summaryRules, summaryExcept, exceptKeys } from '../src/sumsettings.js';

test('the office\'s own rules: one text, in English, with room to add to it; whole pieces of work, and how long in Chinese too', () => {
  assert.ok(DEFAULT_RULES.length < RULES_MAX / 2, `${DEFAULT_RULES.length} characters`);
  assert.equal(DEFAULT_RULES, DEFAULT_RULES.trim());
  assert.equal(DEFAULT_RULES.split('\n').length, 4);
  assert.match(DEFAULT_RULES, /^[\x20-\x7e\n]+$/);
  assert.match(DEFAULT_RULES, /never one entry per step[^]*20 characters in Chinese[^]*80 characters in Chinese/);
});

test('the owner\'s rules as stored: tidied, not endless, the office\'s own ones as none', () => {
  assert.deepEqual(summaryRules({ text: '  按天合并  \r\n标题写日期 \n\n', since: 5 }), { text: '按天合并\n标题写日期', since: 5 });
  assert.equal(summaryRules({ text: '字'.repeat(5000) }).text.length, RULES_MAX);
  assert.deepEqual(summaryRules({ text: ` ${DEFAULT_RULES}\n`, since: 7 }), { text: '', since: 7 });
  for (const odd of [undefined, null, 'x', 5, [], ['a'], {}, { text: 5 }, { text: '  ', since: -1 }, { since: 'x' }, { since: Infinity }]) assert.deepEqual(summaryRules(odd), { text: '', since: 0 });
});

test('what is left out, as stored: well-formed keys, each once, not endless', () => {
  assert.deepEqual(summaryExcept(['s', 'p:1x9', 'b:bot_1', 'c:s-1', 'p:1x9', 's']), ['s', 'p:1x9', 'b:bot_1', 'c:s-1']);
  assert.deepEqual(summaryExcept(['', 'p', 'p:', 'x:1', 'S', 'p:a b', 'c:"', `c:${'x'.repeat(201)}`, 5, null, {}]), []);
  for (const odd of [undefined, null, 's', {}, { 0: 's', length: 1 }]) assert.deepEqual(summaryExcept(odd), []);
  assert.equal(summaryExcept(Array.from({ length: 999 }, (_, i) => `c:${i}`)).length, EXCEPT_MAX);
});

test('a conversation is left out by its project, else by the buddy it is with, else with all standalone ones or by itself', () => {
  const s = { id: 'x', projectKey: '1a', place: { project: 'office', buddy: '小满' }, buddyId: 'bot_1' };
  assert.deepEqual(exceptKeys(s), ['p:1a'], 'a buddy\'s task belongs to its project');
  assert.deepEqual(exceptKeys({ ...s, projectKey: undefined }), ['p:office'], 'without its folder: by its name');
  assert.deepEqual(exceptKeys({ id: 'x', place: { buddy: '小满' }, buddyId: 'bot_1' }), ['b:bot_1']);
  assert.deepEqual([exceptKeys({ id: 'x' }), exceptKeys({ id: 'x', place: {} })], [['s', 'c:x'], ['s', 'c:x']]);
  for (const k of [...exceptKeys(s), ...exceptKeys({ id: 'x' })]) assert.deepEqual(summaryExcept([k]), [k], 'every one of them can be stored');
});
