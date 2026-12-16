// Which project a folder belongs to (src/folders.js): worktrees, folders below a project's own, projects
// inside projects, and what is not known yet. What the office does with it: test/folderslogic.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { projectRootOf, foldersUp, ProjectFolders } from '../src/folders.js';

test('a worktree counts as its repository, and so does a folder in one; slashes at the end say nothing', () => {
  for (const [dir, root] of [
    ['/a/proj', '/a/proj'],
    ['/a/proj/', '/a/proj'],
    ['/a/proj/.cindy-worktrees/feat-x', '/a/proj'],
    ['/a/proj/.xdt-worktrees/feat-x', '/a/proj'],
    ['/a/proj/.worktrees/w1/', '/a/proj'],
    ['/a/proj/.claude/worktrees/agent-1', '/a/proj'],
    ['/a/proj/.cindy-worktrees/feat-x/packages/web', '/a/proj'],
    ['/a/proj/.worktrees/w1/.worktrees/w2', '/a/proj'], // one made in another: the first repository
    ['C:\\code\\proj\\.cindy-worktrees\\feat-x\\src', 'C:\\code\\proj'],
    // No worktrees: the folder they are kept in itself, and names that only look like it.
    ['/a/proj/.cindy-worktrees', '/a/proj/.cindy-worktrees'],
    ['/a/proj/.claude/agents', '/a/proj/.claude/agents'],
    ['/a/worktrees/x', '/a/worktrees/x'],
    ['/a/my.worktrees/x', '/a/my.worktrees/x'],
    ['/a/proj/outputs/report', '/a/proj/outputs/report'],
  ]) assert.equal(projectRootOf(dir), root, dir);
  for (const nothing of ['', null, undefined, 5, {}]) assert.equal(projectRootOf(nothing), '');
});

test('the folders above one, the nearest first, without the top itself', () => {
  assert.deepEqual(foldersUp('/a/b/c/'), ['/a/b/c', '/a/b', '/a']);
  assert.deepEqual(foldersUp('/a//b'), ['/a//b', '/a']);
  assert.deepEqual(foldersUp('C:\\code\\app'), ['C:\\code\\app', 'C:\\code']);
  assert.deepEqual(foldersUp('C:/code/app'), ['C:/code/app', 'C:/code']);
  assert.deepEqual(foldersUp('\\\\nas\\share\\app'), ['\\\\nas\\share\\app', '\\\\nas\\share', '\\\\nas']);
  for (const nothing of ['', '/', 'C:\\', null, undefined]) assert.deepEqual(foldersUp(nothing), []);
});

test('a folder is in the nearest project from itself upwards; not known while one on the way was not asked about', () => {
  const f = new ProjectFolders();
  assert.deepEqual([f.projectOf('/p/app/out/x'), f.nearest('/p/app/out/x'), f.unknown('/p/app/out/x')], [null, '', '/p/app/out/x'], 'nothing known');
  assert.equal(f.learn('/p/app', true), true);
  assert.equal(f.learn('/p/app', true), false, 'no news');
  assert.deepEqual([f.projectOf('/p/app'), f.unknown('/p/app')], ['/p/app', '']);
  assert.deepEqual([f.projectOf('/p/app/out/x'), f.nearest('/p/app/out/x'), f.unknown('/p/app/out/x')], [null, '/p/app', '/p/app/out/x'], 'x or out may be a project itself');
  f.learn('/p/app/out/x', false);
  assert.deepEqual([f.projectOf('/p/app/out/x'), f.unknown('/p/app/out/x')], [null, '/p/app/out']);
  f.learn('/p/app/out', false);
  assert.deepEqual([f.projectOf('/p/app/out/x'), f.unknown('/p/app/out/x')], ['/p/app', '']);
  // A name that starts the same is not a folder of it.
  f.learn('/p/app2', false);
  f.learn('/p', false);
  assert.deepEqual([f.projectOf('/p/app2'), f.nearest('/p/app2'), f.unknown('/p/app2')], ['', '', ''], 'in none');
  // A project inside a project has its own folders.
  f.learn('/p/app/pkg/web', true);
  f.learn('/p/app/pkg/web/src', false);
  assert.equal(f.projectOf('/p/app/pkg/web/src'), '/p/app/pkg/web');
  // One registered later, and one that is none any more.
  assert.equal(f.learn('/p/app/out', true), true);
  assert.equal(f.projectOf('/p/app/out/x'), '/p/app/out');
  f.learn('/p/app/out', false);
  assert.equal(f.projectOf('/p/app/out/x'), '/p/app');
});

test('of the folders old conversations ran in, only those inside another or inside a project are asked about', () => {
  const f = new ProjectFolders();
  assert.deepEqual([...f.unsure(['/a/one', '/b/two', '/b/two-more', '/b/two'])], [], 'each on its own');
  assert.deepEqual([...f.unsure(['/a/one/out/x', '/a/one'])].sort(), ['/a/one', '/a/one/out/x'], 'and the one it is inside');
  f.learn('/a/one', true);
  assert.deepEqual([...f.unsure(['/a/one/out/x', '/a/one'])], ['/a/one/out/x']);
  assert.deepEqual([...f.unsure(['/a/one/out/y'])], ['/a/one/out/y'], 'inside a project nothing ran in itself');
  f.learn('/a/one/out/x', false);
  assert.deepEqual([...f.unsure(['/a/one/out/x', '/a/one'])], [], 'asked once');
});
