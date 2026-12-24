import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hashStr, makeRng, firstLine, truncateText, formatDuration, formatAgo, baseName } from '../../src/shared/util.js';

test('hashStr is stable and spreads values', () => {
  assert.equal(hashStr('abc'), hashStr('abc'));
  assert.notEqual(hashStr('abc'), hashStr('abd'));
  assert.equal(typeof hashStr(''), 'number');
});

test('makeRng is deterministic per seed', () => {
  const a = makeRng(42), b = makeRng(42), c = makeRng(43);
  const sa = [a(), a(), a()], sb = [b(), b(), b()];
  assert.deepEqual(sa, sb);
  assert.notDeepEqual(sa, [c(), c(), c()]);
  for (const v of sa) assert.ok(v >= 0 && v < 1);
});

test('truncateText counts code points and adds ellipsis', () => {
  assert.equal(truncateText('你好世界', 10), '你好世界');
  assert.equal(truncateText('你好世界你好世界', 5), '你好世界…');
  assert.equal(truncateText('😀😀😀😀', 3), '😀😀…');
});

test('firstLine skips markdown noise and fences', () => {
  const md = '\n\n```js\nconst x = 1;\n```\n## **已完成** 登录页重构\n- 第二行';
  assert.equal(firstLine(md, 40), '已完成 登录页重构：第二行');
  assert.equal(firstLine('## 只有标题', 40), '只有标题');
  assert.equal(firstLine('## 调研结论\n三款笔记应用里只有一款支持离线模式', 12), '调研结论：三款笔记应用…');
  assert.equal(firstLine('---\n> 引用 [链接](http://x)', 40), '引用 链接');
  assert.equal(firstLine('| a | b |\n|---|---|', 40), 'a · b');
  assert.equal(firstLine('', 10), '');
  assert.equal(firstLine(null, 10), '');
});

test('formatDuration and formatAgo', () => {
  assert.equal(formatDuration(30_000), '不到 1 分钟');
  assert.equal(formatDuration(5 * 60_000), '5 分钟');
  assert.equal(formatDuration(65 * 60_000), '1 小时 5 分钟');
  assert.equal(formatDuration(49 * 3600_000), '2 天');
  assert.equal(formatDuration(5 * 60_000, 'en'), '5 min');
  assert.equal(formatAgo(1000, 1500), '刚刚');
  assert.equal(formatAgo(0, 1500), '');
  assert.equal(formatAgo(1, 1 + 10 * 60_000), '10 分钟前');
});

test('baseName handles trailing slashes', () => {
  assert.equal(baseName('/Users/demo/Code/office-buddies/'), 'office-buddies');
  assert.equal(baseName('C:\\work\\proj'), 'proj');
  assert.equal(baseName(''), '');
});
