'use strict';

// Windows. It has no sandbox to start a program in: whatever runs here has the rights of the owner's account, as in a
// terminal. What is left is to run only the approved file, to hand it nothing but what it needs, to point it at the gate
// (../shared/isolation.cjs) and to end it with everything it started. index.cjs tells what each name is for.
const child_process = require('node:child_process');
const files = require('node:fs/promises');
const os = require('node:os');
// By name, so that these rules can be tested on any system.
const path = require('node:path').win32;

const BIG = { bigint: true };
// The longest command line, in UTF-16 units with the zero at its end.
const LINE = 32767;
// A virus scanner looks at a program whenever it starts, and may hold up one it has not met before for some seconds.
const limits = { page: 12000, connection: 45000, whole: 75000 };
// How long the output of a program that is over may be held open by something it started, and how long ending one may take.
const LEFT = 1000, ENDING = 5000;
// Nothing ever listens on port 0, so a request that goes there fails at once.
const NOWHERE = 'http://127.0.0.1:0';
// Names Windows takes for a device, whatever follows their first dot.
const DEVICE = /^(?:con|prn|aux|nul|conin\$|conout\$|(?:com|lpt)[0-9\u00b9\u00b2\u00b3])(?:\.|$)/i;
// The owner's settings of Git that a clean folder looks changed without, or that a long name or a large folder needs.
const SETTINGS = '^(core\\.(autocrlf|eol|longpaths|symlinks|fscache)|safe\\.directory)$';

const failure = code => Object.assign(new Error(code), { code });

function check(condition) {
  if (!condition) throw new Error();
}

// ---- Files ----

const program = 'multica.exe';
const folders = home => [
  ['multica', path.join(home, '.multica', 'bin')],
  ['user', path.join(home, '.local', 'bin')],
];

// Both slashes are the same to Windows, and so are upper and lower case.
const same = (a, b) => path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase();
const shown = (file, home) => home && file[home.length] === '\\' && same(file.slice(0, home.length), home) ? '~' + file.slice(home.length) : file;

const stamp = stat => [stat.dev, stat.ino, stat.ctimeNs, stat.mtimeNs, stat.size, stat.mode, stat.uid].join(':');

// A folder on a drive of this computer: no share, no device, no hidden stream of a file (`name:stream`) and no name that
// Windows would read as another one.
function checkFolder(folder) {
  check(typeof folder === 'string' && folder.length <= 4096 && !/[\x00-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/.test(folder));
  check(/^[A-Za-z]:\\/.test(folder) && path.resolve(folder) === folder && !/[/<>:"|?*]/.test(folder.slice(2)));
  check(folder.slice(3).split('\\').every(name => !/[. ]$/.test(name) && !DEVICE.test(name)));
}

// A 64-bit console program (PE32+). Whether this computer has the processor for it shows when it starts: some run both kinds.
async function checkFormat(handle, size) {
  async function read(at, n) {
    const buf = Buffer.alloc(n);
    check(at >= 0 && at + n <= size && (await handle.read(buf, 0, n, at)).bytesRead === n);
    return buf;
  }
  const start = await read(0, 64);
  check(start.toString('latin1', 0, 2) === 'MZ');
  const head = await read(start.readUInt32LE(60), 94), kind = head.readUInt16LE(22);
  check(head.toString('latin1', 0, 4) === 'PE\0\0' && [0x8664, 0xaa64].includes(head.readUInt16LE(4)));
  // A program and no library, with 64-bit addresses, for the console.
  check((kind & 0x0002) && !(kind & 0x2000) && head.readUInt16LE(24) === 0x20b && head.readUInt16LE(92) === 3);
}

// ---- Programs ----

// The length of the command line that Node makes of these arguments: one with a blank or a quote gets quotes round it, and
// the backslashes before a quote are doubled.
function lineLength(args) {
  let length = 0;
  for (const arg of args) {
    length += arg.length + 1;
    if (arg && !/[ \t"]/.test(arg)) continue;
    let slashes = 0;
    length += 2;
    for (let i = 0; i < arg.length; i++) {
      if (arg[i] === '\\') { slashes++; continue; }
      if (arg[i] === '"') length += slashes + 1;
      slashes = 0;
    }
    length += slashes;
  }
  return length;
}

// Tests bring files, an environment and a way to start programs of their own.
function create({ fs = files, env = process.env, spawn = child_process.spawn } = {}) {
  const root = /^[A-Za-z]:\\[^/<>:"|?*]+$/.test(env.SystemRoot || '') ? env.SystemRoot : 'C:\\Windows';
  const system32 = path.join(root, 'System32');
  // Not there, and no ordinary account can make it.
  const nobody = path.join(root, 'nobody');
  const temporary = { TEMP: os.tmpdir(), TMP: os.tmpdir() };

  async function home() {
    const at = os.homedir();
    try { return await fs.realpath(at); } catch { return at; }
  }

  // The real path shows a link or a junction on the way, a drive of the network and a short name. Who else may write there
  // cannot be told: that the file is still the approved one is what counts.
  async function checkProgram(file) {
    checkFolder(path.dirname(file));
    check(same(await fs.realpath(file), file));
    const stat = await fs.lstat(file, BIG);
    check(stat.isFile() && stat.nlink === 1n && stat.size >= 32n && stat.size <= 256n * 1024n * 1024n);
    return stamp(stat);
  }

  // Opening a file follows a link, so what was opened has to be the file that was looked at.
  async function open(file) {
    const seen = await fs.lstat(file, BIG);
    check(seen.isFile());
    const handle = await fs.open(file, 'r');
    try {
      const opened = await handle.stat(BIG);
      check(opened.dev === seen.dev && opened.ino === seen.ino);
      return handle;
    } catch (error) {
      await handle.close();
      throw error;
    }
  }

  // No window ever comes up, and no shell is asked. What is no program for this computer does not start at all.
  function begin(file, args, { cwd, env, input = false }) {
    if (lineLength([file, ...args]) > LINE) throw failure('LINE_TOO_LONG');
    const hidden = { shell: false, windowsHide: true };
    let child, over, late;
    try { child = spawn(file, args, { ...hidden, cwd, env, stdio: [input ? 'pipe' : 'ignore', 'pipe', 'pipe'] }); }
    catch { throw failure('UNSUPPORTED'); }
    const ended = new Promise((resolve, reject) => {
      over = (code, signal) => {
        clearTimeout(late);
        for (const output of [child.stdout, child.stderr]) output?.destroy();
        resolve({ code, signal });
      };
      child.on('error', reject);
      child.once('close', over);
      // Something it started may go on and keep the output open. It is waited for no longer than it has something to say.
      child.once('exit', (code, signal) => {
        const wait = () => {
          clearTimeout(late);
          late = setTimeout(over, LEFT, code, signal);
        };
        wait();
        for (const output of [child.stdout, child.stderr]) output?.on('data', wait);
      });
    });
    function end() {
      if (child.exitCode !== null || child.signalCode !== null || child.pid === undefined) return over(child.exitCode, child.signalCode);
      // Windows only knows what a program started as long as that program is there: all of it goes first, then in any case
      // the program itself.
      const alone = () => child.kill('SIGKILL');
      const killer = spawn(path.join(system32, 'taskkill.exe'), ['/T', '/F', '/PID', String(child.pid)],
        { ...hidden, cwd: system32, env: { SystemRoot: root }, stdio: 'ignore' });
      killer.once('error', alone);
      killer.once('exit', alone);
      clearTimeout(late);
      late = setTimeout(() => {
        alone();
        over(null, 'SIGKILL');
      }, ENDING);
    }
    return { child, ended, end };
  }

  // The environment is the least a program needs: nothing of the worker's own goes along, and the help of the CLI finds no
  // home folder. Windows adds the names of the computer and the account by itself.
  function start({ executable, args, config, home, gate, input }) {
    const own = config ? home : nobody, proxy = gate ? gate.proxy : NOWHERE;
    return begin(executable, args, { cwd: system32, input, env: {
      SystemRoot: root, PATH: system32, USERPROFILE: own, HOMEDRIVE: own.slice(0, 2), HOMEPATH: own.slice(2), ...temporary,
      LANG: 'en_US.UTF-8', LC_ALL: 'en_US.UTF-8', NO_COLOR: '1', HTTP_PROXY: proxy, HTTPS_PROXY: proxy } });
  }

  // ---- Git ----

  // Git for Windows, which has its settings beside it. A `git.exe` that only passes a call on to another program has none.
  async function gitIn(folder) {
    try {
      const file = await fs.realpath(path.join(folder, 'cmd', 'git.exe'));
      checkFolder(path.dirname(file));
      const parts = await Promise.all([file, path.join(file, '..', '..', 'etc', 'gitconfig')].map(part => fs.lstat(part)));
      return parts.every(stat => stat.isFile()) ? file : null;
    } catch { return null; }
  }

  // Where it is installed for everybody, for this account or by Scoop, or else where the search path has it.
  async function git() {
    const places = [path.join(root.slice(0, 3), 'Program Files', 'Git')];
    if (env.LOCALAPPDATA) places.push(path.join(env.LOCALAPPDATA, 'Programs', 'Git'));
    if (env.USERPROFILE) places.push(path.join(env.USERPROFILE, 'scoop', 'apps', 'git', 'current'));
    for (const entry of (env.PATH || env.Path || '').split(';')) {
      const folder = entry.replace(/^"(.*)"$/, '$1');
      if (/^[A-Za-z]:\\.*\\cmd\\?$/i.test(folder)) places.push(path.dirname(path.resolve(folder)));
    }
    for (const place of places) {
      const file = await gitIn(place);
      if (file) return file;
    }
    throw failure('GIT_MISSING');
  }

  // What Git says. Any exit code but 0 is an error, with that code.
  async function said(git, args, { cwd, env, ms, bytes = 1024 * 1024 }) {
    const { child, ended, end } = begin(git, args, { cwd, env });
    const out = { stdout: [], stderr: [] };
    let size = 0, stopped = '';
    const stop = (code) => {
      if (stopped) return;
      stopped = code;
      end();
    };
    const timer = setTimeout(stop, ms, 'TIMEOUT');
    for (const name of ['stdout', 'stderr']) child[name].on('data', (chunk) => {
      size += chunk.length;
      if (size > bytes) stop('TOO_LARGE');
      else out[name].push(chunk);
    });
    try {
      const { code } = await ended, text = { stdout: String(Buffer.concat(out.stdout)), stderr: String(Buffer.concat(out.stderr)) };
      if (stopped || code !== 0) throw Object.assign(new Error('git'), { code: stopped || code, ...text });
      return text;
    } finally {
      clearTimeout(timer);
    }
  }

  // Without a sandbox it is Git itself that must not reach the network, whatever a repository says.
  const quiet = env => ({ SystemRoot: root, PATH: system32, HOME: nobody, USERPROFILE: nobody, ...temporary, GIT_ALLOW_PROTOCOL: 'none', ...env });
  const readGit = ({ git, root }, args, env) => said(git, args, { cwd: root, env: quiet(env), ms: 20000 });
  // A repository may well take longer to check out here than elsewhere: every new file is looked at by the virus scanner.
  async function writeGit({ git, root }, args, env) {
    try { return { stderr: !!(await said(git, args, { cwd: root, env: quiet(env), ms: 75000 })).stderr }; }
    catch { return { stderr: true }; }
  }

  // As the owner's own Git has them for this folder. A repository may not call itself safe, so only their own word counts.
  async function gitSettings({ git, root: folder }) {
    const own = Object.fromEntries(['HOME', 'HOMEDRIVE', 'HOMEPATH', 'USERPROFILE', 'APPDATA', 'LOCALAPPDATA', 'ProgramData', 'XDG_CONFIG_HOME']
      .map(name => [name, env[name]]).filter(([, value]) => value));
    let text = '';
    try {
      ({ stdout: text } = await said(git, ['config', '--null', '--show-scope', '--get-regexp', SETTINGS],
        { cwd: folder, env: { SystemRoot: root, PATH: system32, ...own, ...temporary, LC_ALL: 'C' }, ms: 20000 }));
    } catch (error) {
      // None of them is set.
      if (error.code !== 1 || error.stderr) throw error;
    }
    const words = text.split('\0'), core = new Map();
    let safe = [];
    for (let i = 0; i + 1 < words.length; i += 2) {
      const [, key, value = 'true'] = /^([^\n]*)(?:\n([^]*))?$/.exec(words[i + 1]);
      if (key !== 'safe.directory') {
        if (/^[a-z0-9]{0,16}$/i.test(value)) core.set(key, value);
      } else if (['system', 'global'].includes(words[i])) {
        // An empty one takes back those before it.
        if (!value) safe = [];
        else if (value === '*' || /[\\/]\*$/.test(value) || same(value, folder)) safe.push(value);
      }
    }
    return [...[...core].map(([key, value]) => key + '=' + value), ...safe.map(value => 'safe.directory=' + value)].flatMap(one => ['-c', one]);
  }

  // Git writes every path with slashes, and so does Cindy.
  const gitPath = folder => folder.replaceAll('\\', '/');
  async function gitRoot(folder) {
    const plain = path.resolve(folder);
    if (!/^[A-Za-z]:[\\/]/.test(folder) || gitPath(plain) !== gitPath(folder)) return '';
    // The real path of a link, a junction or a drive of the network is another one.
    const real = await fs.realpath(plain);
    return real === path.parse(real).root || !same(real, plain) ? '' : real;
  }

  function gitFolder(text) {
    const folder = path.resolve(text);
    try { checkFolder(folder); } catch { return ''; }
    return gitPath(folder) === text ? folder : '';
  }

  return {
    program, home, folders, shown, same, checkFolder, checkProgram, checkFormat, stamp, foreign: () => false, closed: () => true, open, limits, start, box: null,
    git, gitSettings, gitRoot, gitFolder, gitPath, gitName: part => !DEVICE.test(part), readGit, writeGit,
  };
}

module.exports = { ...create(), create, lineLength };
