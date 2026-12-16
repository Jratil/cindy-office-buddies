// Comments, test names and docs say how something works and why it is that way. Who asked for it, when and in
// what words stays out of the project: it is published, and the reason is what helps whoever reads the code.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const CITES = [
  /\bowner\b[^\n「]{0,80}「[^」\n]{8,}/i, // owner: 「a whole sentence」
  /\bowner(?:'s [a-z]+)?,? 20\d\d-\d\d/i, // owner, 2026-01-01
  /\b20\d\d-\d\d-\d\d,? owner\b/i,
  /主人[^\n「」]{0,40}[：:]\s*「/,
  /主人[^\n「」]{0,12}20\d\d-\d\d/,
  /原话[：:]/,
  /(?:截图|反馈|意见|需求)[^\n「」]{0,8}[：:]\s*「/,
  /验收意见/,
];

function* files(dir, kinds) {
  for (const e of fs.existsSync(dir) ? fs.readdirSync(dir, { withFileTypes: true }) : []) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) yield* files(p, kinds);
    else if (kinds.test(e.name) && p !== import.meta.filename) yield p;
  }
}

test('nothing in the project quotes a request or says whose it was', () => {
  const all = [
    ...['src', 'test', 'scripts', 'dev', 'plugin'].flatMap((d) => [...files(path.join(ROOT, d), /\.(?:m?js|css|html|json|md)$/)]),
    ...files(path.join(ROOT, 'docs'), /\.(?:md|html)$/),
    ...['README.md', 'SECURITY.md'].map((f) => path.join(ROOT, f)),
  ];
  assert.ok(all.length > 60);
  const found = [];
  for (const p of all) {
    fs.readFileSync(p, 'utf8').split('\n').forEach((line, i) => {
      const hit = CITES.map((re) => re.exec(line)).find(Boolean);
      if (hit) found.push(`${path.relative(ROOT, p)}:${i + 1}: ${hit[0].slice(0, 120)}`);
    });
  }
  assert.deepEqual(found, []);
});
