'use strict';

// The branches and checkouts of a local project, read with the system's Git, and a new checkout below `.worktrees/`. The
// directory comes from the service, which resolved it as a project of Cindy. Where Git is, how it runs and what may be
// told of a folder's owner is in ../system.
const fs = require('node:fs/promises');
const path = require('node:path');
const { system } = require('../system/index.cjs');

const unknown = () => ({ ok: false, error: 'BRANCH_UNKNOWN' });

async function readReference(file, owned = false) {
  const handle = await system.open(file);
  try {
    const stat = await handle.stat();
    if (!stat.isFile() || stat.size > 4096 || stat.nlink !== 1 || (owned && system.foreign(stat))) return '';
    const { buffer, bytesRead } = await handle.read(Buffer.alloc(4097), 0, 4097, 0);
    return bytesRead === stat.size ? buffer.toString('utf8', 0, bytesRead) : '';
  } finally {
    await handle.close();
  }
}

async function gitDirectory(root) {
  const entry = path.join(root, '.git');
  const st = await fs.lstat(entry);
  if (st.isDirectory()) return { dir: entry, common: entry };
  if (!st.isFile() || st.size > 4096 || st.nlink !== 1) return null;
  // Only conventional linked worktrees with matching forward and back references.
  const ref = /^gitdir: ([^\r\n]+)\r?\n?$/.exec(await readReference(entry));
  if (!ref) return null;
  const dir = path.resolve(root, ref[1]);
  const common = path.dirname(path.dirname(dir));
  if (path.basename(common) !== '.git' || path.basename(path.dirname(dir)) !== 'worktrees' || !system.same(await fs.realpath(dir), dir)) return null;
  const back = path.join(dir, 'gitdir');
  const reverse = (await readReference(back)).trim();
  if (!reverse || !system.same(path.resolve(dir, reverse), entry)) return null;
  const shared = (await readReference(path.join(dir, 'commondir'))).trim();
  if (shared !== '../..' && !system.same(shared, common)) return null;
  return { dir, common };
}

function projectStatus(text) {
  const rows = text.split('\0');
  if (rows.pop() !== '') return unknown();
  const head = rows[0]?.match(/^# branch\.oid ([0-9a-f]{40}|[0-9a-f]{64})$/)?.[1];
  const branch = rows[1]?.match(/^# branch\.head ([\p{L}\p{N}._/+-]{1,160})$/u)?.[1];
  if (!head || !branch || branch.startsWith('-') || branch.includes('..')) return unknown();
  return { ok: true, head, branch, clean: rows.slice(2).every((r) => /^# branch\.(upstream|ab) /.test(r)) };
}

const flags = ['--no-optional-locks', '-c', 'core.fsmonitor=false', '-c', 'core.hooksPath=/dev/null',
  '-c', 'core.untrackedCache=false', '-c', 'submodule.recurse=false', '-c', 'gc.auto=0', '-c', 'maintenance.auto=false'];
const environment = {
  LC_ALL: 'C', GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null',
  GIT_ATTR_NOSYSTEM: '1', GIT_NO_LAZY_FETCH: '1', GIT_TERMINAL_PROMPT: '0', GIT_NO_REPLACE_OBJECTS: '1',
};

// One command of Git. With a `scope` it makes a checkout and only says whether it went well.
function run(project, args, scope) {
  const line = [...flags, ...project.settings, ...args];
  return scope ? system.writeGit(project, line, environment, scope) : system.readGit(project, line, environment);
}

async function inspectProject(directory) {
  const root = system ? await system.gitRoot(directory) : '';
  if (!root) return null;
  const git = await system.git();
  const repo = await gitDirectory(root);
  if (!git || !repo) return null;
  for (const marker of ['MERGE_HEAD', 'CHERRY_PICK_HEAD', 'REVERT_HEAD', 'rebase-merge', 'rebase-apply', 'sequencer', 'BISECT_LOG', 'index.lock']) {
    if (!(await absent(path.join(repo.dir, marker)))) return null;
  }
  return { root, git, repo, settings: await system.gitSettings({ root, git }) };
}

async function absent(file) {
  try { await fs.lstat(file); return false; } catch (e) { return e.code === 'ENOENT'; }
}

function validBranch(name) {
  return typeof name === 'string' && name.length <= 160 && /^[\p{L}\p{N}_+][\p{L}\p{N}._/+-]*$/u.test(name) &&
    !/^HEAD$/i.test(name) && !name.includes('..') && name.split('/').every(part =>
      part && !part.startsWith('.') && !/\.(?:lock)?$/i.test(part) && Buffer.byteLength(part) <= 240 && system.gitName(part));
}

function checkoutKeyValid(key) {
  return typeof key === 'string' && /^[a-f0-9]{6}$/.test(key) && /[a-f]/.test(key);
}

// A new branch already has the suffix. An existing branch keeps its name.
function checkoutName(branch, key, existing = false) {
  if (!validBranch(branch) || !checkoutKeyValid(key)) return '';
  if (!existing && (!branch.endsWith('-' + key) || !validBranch(branch.slice(0, -key.length - 1)))) return '';
  const name = branch.replaceAll('/', '-') + (existing ? '-' + key : '');
  return Buffer.byteLength(name) <= 255 ? name : '';
}

async function branchAvailable(project, name) {
  if (!validBranch(name)) return { ok: false, error: 'BRANCH_INVALID' };
  const ref = await run(project, ['check-ref-format', '--branch', name]);
  if (ref.stderr || ref.stdout.trim() !== name) return { ok: false, error: 'BRANCH_INVALID' };
  const refs = await run(project, ['for-each-ref', '--format=%(refname)', 'refs/heads/']);
  if (refs.stderr) return unknown();
  const key = ('refs/heads/' + name).normalize().toLowerCase();
  for (const item of refs.stdout.split('\n').filter(Boolean)) {
    const value = item.normalize().toLowerCase();
    if (value === key || key.startsWith(value + '/') || value.startsWith(key + '/')) return { ok: false, error: 'BRANCH_EXISTS' };
  }
  return null;
}

const oid = value => /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/.test(value);
const folded = value => value.normalize().toLowerCase();
const unavailable = () => ({ ok: false, error: 'WORKTREE_UNAVAILABLE' });
const conflict = () => ({ ok: false, error: 'WORKTREE_CONFLICT' });

// Every registered worktree counts, a stale one too: a missing folder does not prove that its branch is free.
async function branchCatalog(project) {
  const refs = await run(project, ['for-each-ref', '--format=%(refname)%00%(objectname)%00%(objecttype)%00%(symref)', 'refs/heads/']);
  const trees = await run(project, ['worktree', 'list', '--porcelain', '-z']);
  if (refs.stderr || trees.stderr || !trees.stdout.endsWith('\0\0')) throw new Error();
  const entries = new Map();
  for (const line of refs.stdout.split('\n').filter(Boolean)) {
    const [ref, head, type, symbolic] = line.split('\0');
    if (!ref.startsWith('refs/heads/') || type !== 'commit' || symbolic !== '' || !oid(head)) continue;
    const branch = ref.slice('refs/heads/'.length);
    if (!validBranch(branch)) continue;
    const key = folded(branch);
    if (entries.has(key)) entries.get(key).ambiguous = true;
    else entries.set(key, { branch, head, trees: [] });
  }
  for (const item of trees.stdout.slice(0, -2).split('\0\0')) {
    const fields = item.split('\0');
    if (!fields[0].startsWith('worktree ')) throw new Error();
    const ref = fields.find(s => s.startsWith('branch refs/heads/'));
    if (!ref) continue;
    const branch = ref.slice('branch refs/heads/'.length);
    const entry = entries.get(folded(branch));
    if (!entry) continue;
    const head = fields.find(s => s.startsWith('HEAD '))?.slice(5);
    if (entry.branch !== branch || head !== entry.head || fields.some(s => /^prunable(?: |$)/.test(s))) entry.ambiguous = true;
    entry.trees.push(fields[0].slice('worktree '.length));
  }
  return entries;
}

async function branchPreview(project, current) {
  try {
    const entries = await branchCatalog(project);
    const rank = v => v.branch === current ? 0 : v.trees.length ? 1 : 2;
    const result = [];
    let bytes = 0;
    for (const v of [...entries.values()].sort((a, b) => rank(a) - rank(b))) {
      if (v.ambiguous || v.trees.length > 1) continue;
      const entry = { branch: v.branch, head: v.head, checkedOut: !!v.trees.length };
      // The name of the folder, to search by. Its path is only told for the branch somebody picks.
      const leaf = v.trees.length && !system.same(v.trees[0], project.root) ? path.basename(v.trees[0]) : '';
      if (leaf && /^[\p{L}\p{N}_+.-][\p{L}\p{N} _+.-]{0,119}$/u.test(leaf) &&
          !/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(leaf)) entry.treeName = leaf;
      bytes += Buffer.byteLength(JSON.stringify(entry)) + 1;
      if (bytes > 180 * 1024 || result.length >= 400) break;
      result.push(entry);
    }
    return result;
  } catch { return []; }
}

async function statusOf(project) {
  const { stdout, stderr } = await run(project, [
    '--git-dir=' + project.repo.dir, '--work-tree=' + project.root,
    'status', '--porcelain=v2', '--branch', '-z', '--untracked-files=normal', '--ignore-submodules=none', '--no-renames',
  ]);
  return stderr ? unknown() : projectStatus(stdout);
}

async function existingStatus(project, name, key) {
  if (!validBranch(name)) return { ok: false, error: 'BRANCH_INVALID' };
  const entry = (await branchCatalog(project)).get(folded(name));
  if (!entry || entry.branch !== name) return { ok: false, error: 'BRANCH_CHANGED' };
  if (entry.ambiguous || entry.trees.length > 1) return conflict();
  if (!entry.trees.length) {
    if (key !== undefined) {
      const id = checkoutName(name, key, true);
      if (!id) return { ok: false, error: 'BRANCH_INVALID' };
      const site = await checkoutSite(project, project.root, id);
      if (!site) return unavailable();
      if (site.conflict) return conflict();
    }
    return { ok: true, branch: name, head: entry.head, clean: true, worktreeDir: '' };
  }
  const root = system.gitFolder(entry.trees[0]);
  try {
    if (!root || /[\p{Cc}\p{Cs}\u061c\u200e\u200f\u2028-\u202e\u2066-\u2069]/u.test(root)) return unavailable();
    const origin = await safeDirectory(project.root), location = await safeDirectory(root);
    if (!origin || !location || !await safeDirectory(project.repo.common)) return unavailable();
    const linked = await inspectProject(root);
    if (!linked || !system.same(linked.repo.common, project.repo.common) || !await safeDirectory(linked.repo.dir)) return unavailable();
    // Git may register a worktree under another name than that of its folder, so the references are read in both directions.
    if (linked.repo.dir !== linked.repo.common) {
      if (!await safeDirectory(path.dirname(linked.repo.dir)) ||
          !await readReference(path.join(root, '.git'), true) ||
          !await readReference(path.join(linked.repo.dir, 'gitdir'), true) ||
          !await readReference(path.join(linked.repo.dir, 'commondir'), true)) return unavailable();
    }
    const actual = await statusOf(linked);
    if (!actual.ok || actual.branch !== name || actual.head !== entry.head ||
        !await safeDirectory(root, false, location) || !await safeDirectory(project.root, false, origin)) return unavailable();
    return { ...actual, worktreeDir: system.gitPath(linked.root) };
  } catch { return unavailable(); }
}

async function checkProject({ directory, worktreeBranch, checkoutKey, linkedFrom, checkoutPreview, existingBranch }) {
  try {
    const project = await inspectProject(directory);
    if (!project) return unknown();
    if (existingBranch !== undefined) return await existingStatus(project, existingBranch, checkoutKey);
    if (linkedFrom !== undefined) {
      const from = await inspectProject(linkedFrom);
      if (!from || !system.same(from.repo.common, project.repo.common) || from.root === project.root ||
          !system.same(project.repo.dir, path.join(from.repo.common, 'worktrees', path.basename(directory)))) return unknown();
    }
    const id = checkoutKey === undefined ? '' : checkoutName(worktreeBranch, checkoutKey);
    if (checkoutKey !== undefined && !id) return { ok: false, error: 'BRANCH_INVALID' };
    const availability = checkoutPreview === true || worktreeBranch !== undefined ?
      await checkoutSite(project, directory, id) : null;
    if (worktreeBranch !== undefined) {
      if (!availability) return unavailable();
      if (availability.conflict) return conflict();
      const problem = await branchAvailable(project, worktreeBranch);
      if (problem) return problem;
    }
    const result = await statusOf(project);
    return result.ok && checkoutPreview === true ? { ...result, checkoutAvailable: !!availability,
      branches: await branchPreview(project, result.branch) } : result;
  } catch (e) { return e?.code === 'GIT_MISSING' ? { ok: false, error: e.code } : unknown(); }
}

// What Git writes for a checkout, none of it there yet: the new folder, its record in the repository and the one new ref,
// with the folders missing on the way to them.
async function checkoutScope({ repo }, destination, id, name, existing) {
  const files = { DEST: destination, ADMIN: path.join(repo.common, 'worktrees', id) };
  // The checkout of an existing branch touches no ref.
  if (!existing) {
    files.REF = path.join(repo.common, 'refs', 'heads', name);
    files.LOG = path.join(repo.common, 'logs', 'refs', 'heads', name);
    files.LOCK = files.REF + '.lock';
  }
  const parents = new Set();
  for (const dir of Object.values(files).slice(1)) {
    if (!await absent(dir)) return null;
    for (let p = path.dirname(dir); p !== repo.common; p = path.dirname(p)) {
      if (await absent(p)) parents.add(p);
      else if (!await safeDirectory(p)) return null;
    }
  }
  return { files, parents: [...parents], existing };
}

async function safeDirectory(dir, privateMode = false, expected = null) {
  const stat = await fs.lstat(dir, { bigint: true });
  if (!stat.isDirectory() || !system.closed(stat, privateMode) ||
      (expected && (expected.dev !== stat.dev || expected.ino !== stat.ino)) ||
      !system.same(await fs.realpath(dir), dir)) return null;
  return stat;
}

// The names Git tracks directly below `.worktrees/`, with those that are gone from the index but still in HEAD.
async function trackedEntries(project) {
  const { stdout, stderr } = await run(project, [
    'ls-files', '--cached', '--with-tree=HEAD', '--full-name', '-z', '--', ':(icase,literal).worktrees',
  ]);
  if (stderr) throw new Error();
  return new Set(stdout.split('\0').filter(Boolean).map(file => file.split('/').slice(0, 2).join('/').normalize().toLowerCase()));
}

async function ignored(project, id) {
  try {
    const { stderr } = await run(project, ['check-ignore', '--quiet', '--no-index', '--', '.worktrees/' + id + '/']);
    if (stderr) throw new Error();
    return true;
  } catch (e) {
    if (e.code === 1 && !e.stderr) return false;
    throw e;
  }
}

const ignoreRules = '/.gitignore\n/*-' + '[0-9a-f]'.repeat(6) + '/\n';
const empty = async directory => !(await fs.readdir(directory)).length;

// Where a new checkout may go, or null when that is not safe, which keeps nobody from reading the current branch.
async function checkoutSite(project, directory, id = '') {
  try {
    const nested = /\/(?:\.worktrees|\.claude\/worktrees|\.cindy-worktrees|\.xdt-worktrees)(?:\/|$)/i;
    if (!system.same(project.root, directory) || [directory, project.repo.common].some(at => nested.test(system.gitPath(at)))) return null;
    const parent = path.join(directory, '.worktrees');
    const ignore = path.join(parent, '.gitignore');
    const pins = new Map();
    const pin = async (dir, privateMode = false) => {
      const stat = await safeDirectory(dir, privateMode);
      if (!stat) throw new Error();
      pins.set(dir, { stat, privateMode });
    };
    const intact = async () => {
      for (const [dir, { stat, privateMode }] of pins) {
        if (!await safeDirectory(dir, privateMode, stat)) return false;
      }
      return true;
    };
    await pin(project.repo.common);
    if (project.repo.dir !== project.repo.common) await pin(project.repo.dir);
    for (const suffix of ['worktrees', 'refs', 'refs/heads', 'logs', 'logs/refs', 'logs/refs/heads']) {
      const dir = path.join(project.repo.common, suffix);
      if (!await absent(dir)) await pin(dir);
    }
    await pin(directory);
    const tracked = await trackedEntries(project);
    if (tracked.has('.worktrees')) return null;
    if (!await absent(parent)) {
      await pin(parent);
      if (!await absent(path.join(parent, '.git'))) return null;
      if (!await absent(ignore)) {
        const stat = await fs.lstat(ignore);
        if (!stat.isFile() || stat.nlink !== 1 || system.foreign(stat)) return null;
      }
    }
    if (id && (tracked.has('.worktrees/' + id.normalize().toLowerCase()) ||
        !await absent(path.join(parent, id)) || !await absent(path.join(project.repo.common, 'worktrees', id)))) {
      return { conflict: true };
    }
    // The rules of a project may cover some names only, so the very name is tested: before anybody is asked and again before
    // the folder is made. An ignore file is only written into a new or an empty folder.
    const initialize = !!id && !await ignored(project, id);
    if (initialize && (tracked.has('.worktrees/.gitignore') || (pins.has(parent) && !await empty(parent)))) return null;
    if (!await intact()) return null;
    return { parent, ignore, initialize, pins, pin, intact };
  } catch { return null; }
}

// Makes the folders that were missing. Those above are compared before and after every write.
async function prepareDestination(project, site, destination) {
  const { parent, ignore, initialize, pins, pin, intact } = site;
  const mkdir = async (dir, privateMode) => {
    if (!await intact()) throw new Error();
    await fs.mkdir(dir, { mode: 0o700 });
    if (!await intact()) throw new Error();
    await pin(dir, privateMode);
  };
  if (!pins.has(parent)) await mkdir(parent, false);
  if (initialize) {
    if (!await intact() || !await empty(parent) || !await intact()) return false;
    await fs.writeFile(ignore, ignoreRules, { mode: 0o600, flag: 'wx' });
    if (!await intact() || await readReference(ignore, true) !== ignoreRules) return false;
  }
  if (!await ignored(project, path.basename(destination))) return false;
  await mkdir(destination, true);
  return await intact() && await empty(destination);
}

async function createWorktree({ directory, checkoutKey, head, base, worktreeBranch, existing = false }) {
  const failed = { ok: false, error: 'WORKTREE_SETUP' };
  try {
    const id = checkoutName(worktreeBranch, checkoutKey, existing);
    if (!id) return { ok: false, error: 'BRANCH_INVALID' };
    if (typeof head !== 'string' || !oid(head)) return failed;
    const project = await inspectProject(directory);
    if (!project) return failed;
    const site = await checkoutSite(project, directory, id);
    if (site?.conflict) return conflict();
    if (!site) return failed;
    const current = await checkProject({ directory });
    if (!current.ok) return failed;
    if (existing) {
      if (base !== worktreeBranch) return failed;
      const selected = await existingStatus(project, base);
      if (!selected.ok || selected.worktreeDir || selected.head !== head) return failed;
    } else if (current.branch !== base || current.head !== head || await branchAvailable(project, worktreeBranch)) return failed;
    const destination = path.join(site.parent, id);
    const scope = await checkoutScope(project, destination, id, worktreeBranch, existing);
    if (!scope || !await prepareDestination(project, site, destination)) return failed;
    const args = existing ? ['--no-guess-remote', '--no-checkout', destination, worktreeBranch] :
      ['--no-track', '--no-checkout', '-b', worktreeBranch, destination, head];
    const { stderr } = await run(project, ['worktree', 'add', '--quiet', ...args], scope);
    if (stderr || !await site.intact() || !await ignored(project, id)) return failed;
    const linked = await gitDirectory(destination);
    if (!linked || !system.same(linked.dir, scope.files.ADMIN) || !system.same(linked.common, project.repo.common)) return failed;
    // A usual checkout would lock the branch, and with a recent Git the file of all packed ones as well. So the worktree is
    // made empty and then filled from the commit, which needs no ref: by now none may be written any more.
    const initial = await fs.readdir(destination);
    if (initial.length !== 1 || initial[0] !== '.git' || !await absent(path.join(linked.dir, 'index')) ||
        (await readReference(path.join(linked.dir, 'HEAD'), true)).trim() !== 'ref: refs/heads/' + worktreeBranch) return failed;
    const checkout = await run(project, ['-C', destination, 'read-tree', '-m', '-u', head], { ...scope, existing: true });
    if (checkout.stderr || !await site.intact()) return failed;
    const original = await checkProject({ directory });
    if (!original.ok || original.head !== current.head || original.branch !== current.branch || original.clean !== current.clean ||
        (await trackedEntries(project)).has('.worktrees/' + id.normalize().toLowerCase())) return failed;
    const result = await checkProject({ directory: destination, linkedFrom: directory });
    return result.ok && result.clean && result.branch === worktreeBranch && result.head === head ? result : failed;
  } catch { return failed; }
}

module.exports = { checkProject, projectStatus, createWorktree, checkoutKeyValid };
