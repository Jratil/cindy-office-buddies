'use strict';

// The requests about extensions: the files in the owner's folders, where the programs they name are, and one command of such a
// program. An extension is somebody else's file, so what may run, what it may reach and which folder it may use is checked
// here once more. The board's own commands run elsewhere, under rules of their own (../../shared/isolation.cjs).
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { system } = require('../../system/index.cjs');
const { check, unsafe } = require('../board/records.cjs');
const { runBoxed } = require('./box.cjs');
const { readFiles } = require('./files.cjs');
const { outcome } = require('./outcome.cjs');
const { findProgram } = require('./programs.cjs');

const ERRORS = new Set(['UNSUPPORTED', 'INVALID_PARAMS', 'BUSY', 'PROGRAM_MISSING', 'PROGRAM_UNSUPPORTED', 'TIMEOUT', 'TOO_LARGE']);
// The host stops the worker over a longer reply.
const REPLY = 900 * 1024;
const WAITING = 12;
// Whoever asked has given up by then, and a command that starts later would do something nobody waits for.
const PATIENCE = 45000;

const COMMAND = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
const HOST = /^(?=.{4,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{0,61}[a-z0-9]$/;
const HERE = /(?:^|\.)(?:localhost|localdomain|local|docker\.internal|internal\.docker)$/;
const FOLDER = /^~\/\.[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
// Folders with keys or sign-ins of other tools, and those whose files other programs run when they start: written to, they
// would lead out of the sandbox. The same names as in src/multica/extensions/format.js.
const PRIVATE = new Set(('ssh gnupg aws azure kube docker password-store netrc pgpass vault-token subversion git gitconfig git-credentials ' +
  'config local cache trash multica cindy agents claude claude.json codex copilot gemini cursor vscode terraform.d terraformrc ' +
  'zsh zshrc zshenv zprofile zlogin zlogout zsh_history zsh_sessions oh-my-zsh bashrc bash_profile bash_login bash_logout bash_history bash_sessions ' +
  'profile inputrc tmux tmux.conf hammerspoon vim vimrc emacs emacs.d npm npmrc yarnrc yarnrc.yml pypirc nvm bun deno volta cargo rustup pyenv ' +
  'rbenv gem asdf sdkman m2 gradle').split(' ').map(name => '.' + name));

const some = (list, max, valid) => Array.isArray(list) && list.length <= max && list.every(valid);
const directory = v => typeof v === 'string' && v.length <= 4096 && !unsafe.test(v) && path.isAbsolute(v) && path.resolve(v) === v;
const command = v => typeof v === 'string' && COMMAND.test(v) && v.toLowerCase() !== 'multica';
const host = v => v && typeof v === 'object' && Object.keys(v).sort().join() === 'host,port,secure' && typeof v.host === 'string' &&
  HOST.test(v.host) && !HERE.test(v.host) && Number.isInteger(v.port) && v.port >= 1 && v.port <= 65535 && typeof v.secure === 'boolean';
const folder = v => v === '' || (typeof v === 'string' && FOLDER.test(v) && !PRIVATE.has(v.slice(2).toLowerCase()));
// The first word picks what the program does, and the file fixes it: a plain word.
const words = v => some(v, 256, s => typeof s === 'string' && !unsafe.test(s)) && v.length > 0 && /^[a-z0-9][A-Za-z0-9_-]*$/.test(v[0]) &&
  v.reduce((size, s) => size + Buffer.byteLength(s), 0) <= 64 * 1024;

// The fields of each method, all of them checked.
const METHODS = {
  files: { directories: v => some(v, 16, directory) },
  programs: { commands: v => some(v, 16, command) },
  run: { command, folder, args: words,
    hosts: v => some(v, 8, host) && new Set(v.map(h => h.host + ':' + h.port)).size === v.length,
    timeoutMs: v => v === undefined || (Number.isInteger(v) && v >= 1 && v <= 60000) },
};

function validate(method, params) {
  check(Object.hasOwn(METHODS, method), 'UNSUPPORTED');
  const fields = METHODS[method];
  check(params && typeof params === 'object' && !Array.isArray(params) &&
    Object.keys(params).every(name => Object.hasOwn(fields, name)) &&
    Object.entries(fields).every(([name, valid]) => valid(params[name])), 'INVALID_PARAMS');
}

// The program's folder as the disk spells it, which is how the sandbox compares it. The program may make one that is not
// there yet. A link would lead somewhere the extension did not say.
async function ownFolder(home, name) {
  const at = path.join(home, name.slice(2));
  let real, stat;
  try {
    stat = await fs.lstat(at);
    real = await fs.realpath(at);
  } catch (e) {
    check(e.code === 'ENOENT' && !stat, 'INVALID_PARAMS');
    return at;
  }
  check(stat.isDirectory() && stat.uid === process.getuid() && real.toLowerCase() === at.toLowerCase(), 'INVALID_PARAMS');
  return real;
}

// One at a time, so that two commands never use one folder together. A request that waited too long is turned away before
// anything of it has happened.
function inLine(handle, now) {
  let last = Promise.resolve(), inside = 0;
  return (method, params) => {
    if (inside > WAITING) return Promise.resolve({ ok: false, error: 'BUSY' });
    inside++;
    const came = now();
    const turn = last.then(() => now() - came > PATIENCE ? { ok: false, error: 'BUSY' } : handle(method, params));
    last = turn.then(() => { inside--; });
    return turn;
  };
}

// Tests put a home folder, a run and a check of programs of their own in place of these. `boxed`: whether the system can
// shut a program in. Otherwise no file is read and no program looked for.
function createExtensionHandler({ home = os.homedir(), run = runBoxed, inspect, now = Date.now, boxed = !!system?.box } = {}) {
  const methods = {
    async files(at, { directories }) {
      return { files: await readFiles([...directories, path.join(at, '.multica', 'extensions')], REPLY - 1024) };
    },
    async programs(at, { commands }) {
      const programs = {};
      for (const name of commands) {
        const { state, location } = await findProgram(name, { home: at, inspect });
        programs[name] = { state, ...(location && { location }) };
      }
      return { programs };
    },
    async run(at, p) {
      const own = p.folder && await ownFolder(at, p.folder);
      const { state, executable } = await findProgram(p.command, { home: at, inspect });
      check(state !== 'missing', 'PROGRAM_MISSING');
      check(state === 'ok', 'PROGRAM_UNSUPPORTED');
      const { ms, refused, ...result } = await run({ executable, args: p.args, hosts: p.hosts, folder: own, home: at, timeoutMs: p.timeoutMs ?? 20000 });
      const { code, ...said } = outcome(p.command, result);
      return { code, ms, ...said, refused };
    },
  };
  async function handle(method, params) {
    try {
      check(boxed && typeof method === 'string' && method.startsWith('extension/'), 'UNSUPPORTED');
      const name = method.slice('extension/'.length);
      validate(name, params);
      const reply = { ok: true, ...await methods[name](await fs.realpath(home), params) };
      check(Buffer.byteLength(JSON.stringify(reply)) <= REPLY, 'TOO_LARGE');
      return reply;
    } catch (e) {
      return { ok: false, error: ERRORS.has(e?.code) ? e.code : 'UNKNOWN' };
    }
  }
  return inLine(handle, now);
}

module.exports = { createExtensionHandler, PRIVATE };
