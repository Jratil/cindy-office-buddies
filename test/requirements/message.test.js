// The words a requirement is handed out with (src/requirements/message.js), and that its number is found in them again.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { REQ_TEXT_MAX, cleanReqText, markedReq, relayMessage, reqCall, reqContext, reqMark, reqMessage } from '../../src/requirements/message.js';
import { newReqId } from '../../src/requirements/requirements.js';

const ID = 'swq1kab9z0';

test('text as it is kept: its lines, no more than one empty one between two, no control characters, only so long', () => {
  assert.equal(cleanReqText('  第一行 \r\n\r\n\r\n\r\n- 第二行\t甲\u0007乙\u2028丙  \n'), '第一行\n\n- 第二行\t甲 乙 丙');
  assert.deepEqual([cleanReqText('\n \n'), cleanReqText(null), cleanReqText(7)], ['', '', '']);
  assert.equal([...cleanReqText('📌'.repeat(REQ_TEXT_MAX + 5))].length, REQ_TEXT_MAX, 'counted in characters, none cut in two');
  assert.equal(cleanReqText('一二三 四', 4), '一二三');
});

test('what it says: the name, the text, what the owner adds, the issue behind it and its number, in both languages', () => {
  const q = { id: ID, name: '订单导出支持筛选', text: '按日期和状态筛选。', say: '周五前要。', issue: 'LAB-12' };
  assert.equal(reqMessage(q), `【需求】订单导出支持筛选\n\n按日期和状态筛选。\n\n周五前要。\n\nMultica 任务：LAB-12\n\n${reqMark(ID)}`);
  assert.equal(reqMessage({ id: ID, name: '空的' }), `【需求】空的\n\n${reqMark(ID)}`, 'only what there is');
  // More to do: what that is comes first; the text again only for whoever has not had it.
  assert.equal(reqMessage({ ...q, issue: '', again: true, known: true }), `【需求】订单导出支持筛选 · 继续做\n\n周五前要。\n\n${reqMark(ID)}`);
  assert.equal(reqMessage({ ...q, issue: '', again: true }), `【需求】订单导出支持筛选 · 继续做\n\n周五前要。\n\n按日期和状态筛选。\n\n${reqMark(ID)}`);
  assert.equal(reqMessage({ ...q, name: 'Filter the export', text: 'By date.', say: 'By Friday.', again: true, lang: 'en' }), `[Requirement] Filter the export: more to do\n\nBy Friday.\n\nBy date.\n\nMultica issue: LAB-12\n\n${reqMark(ID, 'en')}`);
});

test('its number is found again in whatever a message has around it, and nothing else is taken for one', () => {
  for (const lang of ['zh', 'en']) {
    assert.equal(markedReq(reqMessage({ id: ID, name: 'n', lang })), ID);
    assert.equal(markedReq(relayMessage({ group: '报名页', message: reqMessage({ id: ID, name: 'n', lang }), lang }).text), ID);
  }
  for (const text of [`先看这个。需求编号：${ID}。`, `需求编号 ${ID}\n再看别的`, `(Requirement no. ${ID})`]) assert.equal(markedReq(text), ID, text);
  for (let i = 0; i < 50; i++) { const id = newReqId(); assert.equal(markedReq(reqMark(id)), id); }
  for (const text of ['', null, '需求编号', '需求编号 abc', '需求编号 abcdefghijklmn', '需求编号 ABCDEF', `编号 ${ID}`]) assert.equal(markedReq(text), '', String(text));
});

test('a buddy is asked to post it in the group in the owner\'s name, as it is, with how to hand in below it; the tools are told apart from it', () => {
  const message = reqMessage({ id: ID, name: '订单导出支持筛选', text: '一\n二' });
  for (const lang of ['zh', 'en']) {
    const { text, context } = relayMessage({ group: '活动报名页改版', message, lang });
    const posted = text.split('———\n')[1].split('\n———')[0];
    assert.ok(text.includes('活动报名页改版') && posted.startsWith(`${message}\n`), 'between two lines, unchanged');
    // The group message is all that whoever is asked there gets: how to hand in is in it, but not in the line that goes on to other conversations.
    const last = posted.slice(message.length + 1);
    assert.ok(last.includes('requirement_update') && !last.includes('\n') && !reqMark(ID, lang).includes('requirement_update'), 'one line more');
    for (const tool of ['list_groups', 'get_group', 'send_group_message', 'mention_actor_ids', 'as_teammate']) assert.ok(context.includes(tool) && !text.includes(tool), tool);
    const told = reqContext(ID, reqCall(lang), lang);
    for (const word of ['requirement_read', 'requirement_update', 'report', ID, 'ghost_call', 'plugin_id', 'office-buddies']) assert.ok(told.includes(word), word);
  }
});
