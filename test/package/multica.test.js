// The board comes from Multica Workbench at the commit multica.json names (scripts/multica.mjs): what the office takes of it is
// what that says it gives, and what is packed is what it has.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import * as logic from '../../src/multica/logic.js';
import * as page from '../../src/multica/page.js';
import { PACKAGES, outputs } from '../../scripts/build.mjs';
import { VENDOR, pin, problem } from '../../scripts/multica.mjs';

const root = path.resolve(import.meta.dirname, '..', '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8'), json = (file) => JSON.parse(read(file));
const built = outputs();

test('vendor/multica is the version that is pinned, without changes', () => {
  assert.equal(problem(), '');
  const { repository, version, commit } = pin();
  assert.match(repository, /^https:\/\/github\.com\//, 'fetched from a public address');
  assert.match(commit, /^[0-9a-f]{40}$/);
  assert.equal(JSON.parse(fs.readFileSync(path.join(VENDOR, 'package.json'), 'utf8')).version, version);
  assert.ok(problem({ commit: '0'.repeat(40) }).startsWith('is not at 0000000'));
});

test('the office uses the names the package gives out, no others', () => {
  assert.deepEqual(Object.keys(page).sort(), [...PACKAGES['multica/page'][1]].sort());
  assert.deepEqual(Object.keys(logic).sort(), [...PACKAGES['multica/logic'][1]].sort());
  for (const f of fs.readdirSync(path.join(root, 'src'), { recursive: true }).filter((x) => /\.js$/.test(x) && !/^multica[\\/]/.test(x))) {
    assert.doesNotMatch(read('src/' + f), /vendor\/multica/, f + ' goes by src/multica');
  }
});

test('in a bundle the board stands in a function of its own, so its helpers never meet the office\'s', () => {
  for (const [file, name] of [['plugin/office.js', 'multica/page'], ['plugin/main.js', 'multica/logic']]) {
    const code = built.get(file), at = code.indexOf(`// ---- ${name}.js ----\n`), end = code.indexOf('\n// ---- ', at + 9), part = code.slice(at, end);
    const [modules, names] = PACKAGES[name];
    assert.ok(part.split('\n')[1] === `const {${names}} = (function(){`, name);
    assert.deepEqual([...part.matchAll(/^\/\/ -- (.+)\.js --$/gm)].map((m) => m[1]), modules);
    assert.ok(part.trimEnd().endsWith(`return {${names}};\n})();`));
  }
});

test('its worker, its tools and their Chinese texts are packed as it has them', () => {
  const files = fs.readdirSync(path.join(VENDOR, 'plugin/node'), { recursive: true }).filter((f) => f.endsWith('.cjs'));
  assert.ok(files.length > 50);
  for (const f of files) assert.ok(read('plugin/node/' + f) === fs.readFileSync(path.join(VENDOR, 'plugin/node', f), 'utf8'), f);
  assert.deepEqual(fs.readdirSync(path.join(root, 'plugin/node'), { recursive: true }).filter((f) => f.endsWith('.cjs')).sort(), files.sort());
  const [own, given] = [json('plugin/ghost.json'), JSON.parse(fs.readFileSync(path.join(VENDOR, 'plugin/ghost.json'), 'utf8'))];
  for (const name of ['multica_read', 'multica_update', 'multica_page']) {
    assert.deepEqual(own.tools.find((t) => t.name === name), given.tools.find((t) => t.name === name));
    assert.ok(json('plugin/locales/zh-CN.json').tools[name].description);
  }
  assert.deepEqual(own.node, given.node);
  for (const key of ['fs', 'pick', 'confirm', 'showTaskPreferences']) assert.equal(own[key], given[key], key);
  for (const key of Object.keys(given.agent)) assert.ok(own.agent[key], 'agent.' + key);
});

test('every file the build writes is up to date', () => {
  for (const [file, text] of built) assert.ok(read(file) === text, `${file}: npm run build`);
});
