// What the owner said themself (src/host/ownwords.js), among all that is written into a conversation.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ownWords } from '../../src/host/ownwords.js';
import { byGroup, byOwner, byPlugin, bySession, inGroup, row } from '../helpers/chatrows.js';

const AT = Date.parse('2026-12-24T09:00:00Z');

test('typed by the owner, also while the agent was at work; in a group chat what they wrote there, not the prompt round it', () => {
  assert.equal(ownWords(byOwner(AT, ' 可以，标成完成。 ')), ' 可以，标成完成。 ', 'as it is');
  assert.equal(ownWords(byOwner(AT, '再加一列', 'steer')), '再加一列');
  assert.equal(ownWords(inGroup(AT, '做完了就行', { before: [['m-0', '别人说的']] })), '做完了就行');
});

test('nobody else\'s: a plugin, another conversation, a schedule, other people in a group or a shared conversation, Cindy\'s own lines', () => {
  const words = { autoReviewUserText: '可以', delivery: 'turn' };
  const others = [
    byPlugin(AT, '可以'), bySession(AT, '可以', 't1', 'bot-a'), byGroup(AT, '可以'), inGroup(AT, '可以', { guest: true }),
    row(AT, '可以', { ...words, sharedTaskAuthor: { memberId: 'm' } }), row(AT, '可以', { ...words, feishuGuestScope: { chat: 'c' } }), row(AT, '可以', { ...words, channelGuestInput: true }),
    row(AT, '可以', { origin: { kind: 'scheduler' }, autoReviewUserText: { kind: 'scheduled-continuation' }, delivery: 'turn' }),
    row(AT, '[UI_ACTION_TRIGGER] Continue.', { autoReviewUserText: '', delivery: 'turn' }),
    row(AT, '可以'), row(AT, '可以', { autoReviewUserText: '可以' }), row(AT, '可以', { ...words, delivery: 'queued' }),
    { ...byOwner(AT, '可以'), role: 'assistant' }, { ...byOwner(AT, '可以'), agentMeta: null },
  ];
  for (const m of others) assert.equal(ownWords(m), '', JSON.stringify(m.agentMeta));
  for (const odd of [null, undefined, '可以', [], {}]) assert.equal(ownWords(odd), '');
});
