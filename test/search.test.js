// Searching the office: the words of a search, where a text matches, the rows shown (search.js). The logic
// page's side (Cindy's history search, the link to a message): test/searchlogic.test.js; the panel:
// test/searchui.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { QUERY_MAX, GROUP_MAX, SNIPPET_CHARS, TITLE_MAX, cleanQuery, fold, queryTerms, matchRanges, titleParts, snippetParts, partsText, messageText, titleRank, searchBuddies, searchSessions, searchSummaries, messageRow, sessionKey } from '../src/search.js';

const hits = (parts) => parts.filter((p) => p.hit).map((p) => p.t);

test('what was typed: one line, trimmed, not endless; its words folded, each once', () => {
  assert.equal(cleanQuery('  下午茶 \n  圣诞老人  '), '下午茶 圣诞老人');
  assert.equal(cleanQuery(null), '');
  assert.equal(Array.from(cleanQuery('😀'.repeat(300))).length, QUERY_MAX);
  assert.deepEqual(queryTerms('Tea ＴＥＡ　tea 茶'), ['tea', '茶']);
  assert.deepEqual(queryTerms('   '), []);
  for (const s of ['İstanbul ＡＢＣ ß 😀 ﬁ', '全角！？　空格']) assert.equal(fold(s).length, s.length, 'a place in the one is a place in the other');
  assert.equal(fold('ＡｂＣ１！'), 'abc1!');
});

test('a text matches when every word is in it, whatever the case and the order; every place of each, touching ones as one', () => {
  assert.deepEqual(matchRanges('Fix the Tea timer, TEA again', ['tea', 'fix']), [[0, 3], [8, 11], [19, 22]]);
  assert.equal(matchRanges('Fix the timer', ['tea', 'fix']), null);
  assert.deepEqual(matchRanges('Fix the timer', ['tea', 'fix'], true), [[0, 3]]);
  assert.equal(matchRanges('', ['a']), null);
  assert.equal(matchRanges('abc', []), null);
  assert.deepEqual(matchRanges('下午茶到了', ['下午', '午茶', '茶到']), [[0, 4]]);
  assert.deepEqual(matchRanges('aaaa', ['aa']), [[0, 4]]);
});

test('titles: what matched marked, the rest as it is, a long one cut without halving a character', () => {
  const parts = titleParts('  修复 登录\n问题 <b> ', ['登录']);
  assert.equal(partsText(parts), '修复 登录 问题 <b>');
  assert.deepEqual(hits(parts), ['登录']);
  const long = titleParts('😀'.repeat(60), ['😀']);
  assert.ok(partsText(long).endsWith('…') && partsText(long).length <= TITLE_MAX + 1);
  assert.ok(!/[\ud800-\udbff](?![\udc00-\udfff])/.test(partsText(long)), 'no half characters');
  assert.deepEqual(titleParts('', ['a']), []);
  assert.deepEqual(titleParts(undefined, []), []);
});

test('a piece of a message: around the first match, … at a cut end; near its end more of what comes before; nothing matching, its beginning', () => {
  const text = `${'前'.repeat(200)}找到这里${'后'.repeat(200)}`;
  const mid = snippetParts(text, ['这里']);
  assert.deepEqual(hits(mid), ['这里']);
  const shown = partsText(mid);
  assert.ok(shown.startsWith('…') && shown.endsWith('…'));
  assert.equal(shown.length, SNIPPET_CHARS + 2);
  assert.ok(shown.indexOf('这里') < SNIPPET_CHARS / 2, 'more after it than before');
  const end = partsText(snippetParts(`${'前'.repeat(200)}这里`, ['这里']));
  assert.ok(end.startsWith('…') && end.endsWith('这里') && end.length === SNIPPET_CHARS + 1);
  assert.equal(partsText(snippetParts('很短', ['没有'])), '很短');
  assert.equal(partsText(snippetParts('乙'.repeat(300), ['没有'])), `${'乙'.repeat(SNIPPET_CHARS)}…`);
  for (let i = 0; i < 40; i++) assert.ok(!/[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/.test(partsText(snippetParts(`${'a'.repeat(i)}${'😀'.repeat(120)}x${'😀'.repeat(120)}`, ['x']))), 'no half characters');
});

test('the words of a message, whatever its shape; tool calls and pictures are none', () => {
  assert.equal(messageText('好的'), '好的');
  assert.equal(messageText({ text: '你好', images: [], files: [] }), '你好');
  assert.equal(messageText([{ type: 'text', text: '一' }, { type: 'image', url: 'x' }, { type: 'tool_use', text: '不算' }, { type: 'text', text: '二' }]), '一\n二');
  assert.equal(messageText({ content: [{ type: 'text', text: '三' }] }), '三');
  assert.equal(messageText({ questions: [{ question: '选哪个？' }, {}] }), '选哪个？');
  assert.equal(messageText({ plan: '先做甲' }), '先做甲');
  for (const none of [null, undefined, 7, {}, [], [null], { text: 5 }]) assert.equal(messageText(none), '');
  assert.ok(messageText('长'.repeat(1e6)).length < 1e5);
});

test('buddies: by name first, then by what they do; their own conversation opens', () => {
  const buddies = [{ id: 'b1', name: '小满', description: '写周报和茶话会文案' }, { id: 'b2', name: '茶茶', description: '' }, { id: 'b3', name: '下午茶管家', description: '订茶', deviceName: '旧笔记本' }, { id: '', name: '茶' }, null];
  const rows = searchBuddies(buddies, '茶');
  assert.deepEqual(rows.map((r) => r.key), ['buddy:b2', 'buddy:b3', 'buddy:b1']);
  assert.deepEqual(rows[0], { kind: 'buddy', key: 'buddy:b2', title: [{ t: '茶茶', hit: true }], target: { kind: 'companion', companionId: 'b2' } });
  assert.deepEqual(hits(rows[2].text), ['茶']);
  assert.deepEqual(rows[1].place, { device: '旧笔记本' });
  assert.deepEqual(searchBuddies(buddies, '小满 周报').map((r) => r.key), ['buddy:b1'], 'a word in each');
  assert.deepEqual(searchBuddies(buddies, ' '), []);
  assert.equal(searchBuddies(Array.from({ length: 30 }, (_, i) => ({ id: `x${i}`, name: '茶' })), '茶').length, GROUP_MAX.buddies);
});

test('sessions by title: most recent before the size limit, including partial matches; what each opens', () => {
  const sessions = [
    { id: 's1', title: '讨论下午茶', at: 5 },
    { id: 's2', title: '下午茶采购', at: 1 },
    { id: 's3', title: '茶叶和下午', at: 9 },
    { id: 's4', title: '讨论下午茶', at: 7, deviceId: 'dev-2', place: { device: '旧笔记本' }, buddyId: 'b1' },
    { id: 's5', title: '别的', at: 99 },
  ];
  assert.deepEqual(searchSessions(sessions, '下午茶').map((r) => r.key), ['session:dev-2::s4', 'session:s1', 'session:s2']);
  assert.deepEqual(searchSessions(sessions, '下午 茶').map((r) => r.key), ['session:s3', 'session:dev-2::s4', 'session:s1', 'session:s2']);
  const [far] = searchSessions(sessions, '下午茶', 1);
  assert.deepEqual(far.target, { kind: 'session', sessionId: 's4', deviceId: 'dev-2', fallbackCompanionId: 'b1' });
  assert.deepEqual([far.at, far.place], [7, { device: '旧笔记本' }]);
  assert.equal(searchSessions(sessions, '讨论', 1).length, 1);
  assert.deepEqual([titleRank('下午茶采购', '下午茶'), titleRank('讨论下午茶', '下午茶'), titleRank('茶叶', '下午茶')], [0, 1, 2]);
  assert.equal(sessionKey({ id: 'a' }), 'a');
});

test('summaries: the words in the summary or its keywords, the title may hold some; one only in the title is not a summary found', () => {
  const items = [
    { id: 's1', title: '登录改版', at: 3, summary: '把登录改成扫码，修了三个超时的问题。', keywords: ['扫码', 'OAuth'] },
    { id: 's2', title: '扫码登录', at: 4, summary: '讨论了按钮放哪。', keywords: [] },
    { id: 's3', title: '周报', at: 5, summary: '', keywords: ['扫码'] },
    { id: 's4', title: '支付', at: 1, summary: '接入新的付款方式。', keywords: ['扫码'] },
  ];
  assert.deepEqual(searchSummaries(items, '扫码').map((r) => r.key), ['summary:s1', 'summary:s4']);
  const [first, second] = searchSummaries(items, '扫码');
  assert.deepEqual(hits(first.text), ['扫码']);
  assert.equal(partsText(first.text), '把登录改成扫码，修了三个超时的问题。');
  assert.equal(partsText(second.text), '接入新的付款方式。 扫码', 'found by a keyword: shown with it');
  assert.deepEqual(searchSummaries(items, 'oauth 改版').map((r) => r.key), ['summary:s1'], 'a word in the title, one in a keyword');
  assert.deepEqual(searchSummaries(items, '周报'), []);
});

test('a stage: where it opens, when it began and ended; found by its title, or by a keyword, which is then shown alone', () => {
  const stage = { id: 's1', title: '搭暖房', at: 99, stageTitle: '装修暖房', summary: '选好地毯，也铺好了。', keywords: ['花盆', '三脚架', '水管'], anchor: { id: 'm1', at: 10, role: 'user' }, until: 20 };
  const [row] = searchSummaries([stage], '三脚架');
  assert.equal(partsText(row.text), '选好地毯，也铺好了。 三脚架');
  assert.deepEqual([row.at, row.until, row.sessionAt, row.target.message], [10, 20, 99, { id: 'm1', at: 10, role: 'user' }]);
  assert.equal(partsText(searchSummaries([{ ...stage, keywords: ['暖房里的灯'] }], '暖房')[0].text), '选好地毯，也铺好了。', 'in its title already');
  assert.equal(searchSummaries([{ ...stage, until: 10 }], '暖房')[0].until, undefined, 'one moment');
});

test('a message: its session\'s title, the piece that matched, who wrote it and when, and which message to go to', () => {
  const row = messageRow({ id: 'm1', role: 'user', at: 12, text: '蛋糕端上桌以后先停留一会' }, { id: 's1', title: '搭暖房', at: 99, place: { project: 'office' } }, '停留');
  assert.deepEqual(row, {
    kind: 'message', key: 'message:s1:m1', title: [{ t: '搭暖房' }], text: [{ t: '蛋糕端上桌以后先' }, { t: '停留', hit: true }, { t: '一会' }],
    at: 12, sessionAt: 99, role: 'user', place: { project: 'office' }, target: { kind: 'session', sessionId: 's1', message: { id: 'm1', at: 12, role: 'user' } },
  });
  assert.equal(messageRow({ id: 'm2', role: 'plan_review', at: 1, text: '计划' }, { id: 's', title: '' }, '计划').role, 'assistant');
});
