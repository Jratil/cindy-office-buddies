'use strict';

// macOS, where whatever is started runs in the system sandbox. There is no way to start anything without it. index.cjs tells
// what each name is for.
const { execFile, spawn } = require('node:child_process');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { promisify } = require('node:util');

const SANDBOX = '/usr/bin/sandbox-exec';
const options = { bigint: true };
const run = promisify(execFile);

function check(condition) {
  if (!condition) throw new Error();
}

// ---- Files ----

const program = 'multica';
const home = () => os.homedir();
const folders = home => [
  ['multica', path.join(home, '.multica', 'bin')],
  ['user', path.join(home, '.local', 'bin')],
  ['homebrew', '/opt/homebrew/bin'],
  ['local', '/usr/local/bin'],
];
const shown = (file, home) => home && file.startsWith(home + '/') ? '~' + file.slice(home.length) : file;
const same = (a, b) => a === b;

function stamp(stat) {
  return [stat.dev, stat.ino, stat.ctimeNs, stat.mtimeNs, stat.size, stat.mode, stat.uid].join(':');
}

// Folders on a removable or network volume and inside an app are not looked into.
function checkFolder(directory) {
  check(typeof directory === 'string' && path.isAbsolute(directory) && path.resolve(directory) === directory);
  check(directory.length <= 4096 && !/[\x00-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/.test(directory));
  check(!/^\/(?:Volumes|Network|net)(?:\/|$)|\.app(?:\/|$)/i.test(directory));
}

// Nobody but the user, the system or an administrator can have put or changed the file there. `group` may write the folders
// on the way to it, never the file itself.
async function checkProgram(file, group) {
  check(await fs.realpath(file) === file);
  const uid = BigInt(process.getuid());
  let identity;
  for (let current = file; ; current = path.dirname(current)) {
    const stat = await fs.lstat(current, options);
    const writable = current !== file && group !== undefined && stat.gid === group ? 0o002n : 0o022n;
    check((stat.uid === 0n || stat.uid === uid) && !(stat.mode & writable));
    if (current === file) {
      check(stat.isFile() && stat.nlink === 1n && !(stat.mode & 0o6000n));
      check(stat.size >= 32n && stat.size <= 256n * 1024n * 1024n);
      await fs.access(file, fs.constants.X_OK);
      identity = stamp(stat);
    } else check(stat.isDirectory());
    if (current === path.dirname(current)) return identity;
  }
}

// Only native, 64-bit Mach-O executables, including universal binaries.
async function checkFormat(handle, size) {
  async function read(at, n) {
    const buf = Buffer.alloc(n);
    check(at >= 0 && at + n <= size && (await handle.read(buf, 0, n, at)).bytesRead === n);
    return buf;
  }
  const header = await read(0, 32);
  const magic = header.readUInt32BE(0);
  const cpu = process.arch === 'arm64' ? 0x0100000c : 0x01000007;
  const native = buf => buf.readUInt32LE(0) === 0xfeedfacf && buf.readUInt32LE(4) === cpu && buf.readUInt32LE(12) === 2;
  if (native(header)) return;
  check(magic === 0xcafebabe || magic === 0xcafebabf);
  const count = header.readUInt32BE(4), width = magic === 0xcafebabe ? 20 : 32;
  check(count <= 16);
  const slices = await read(8, count * width);
  for (let i = 0; i < slices.length; i += width) {
    if (slices.readUInt32BE(i) !== cpu) continue;
    const offset = width === 20 ? slices.readUInt32BE(i + 8) : Number(slices.readBigUInt64BE(i + 8));
    if (native(await read(offset, 32))) return;
  }
  throw new Error();
}

const foreign = stat => BigInt(stat.uid) !== BigInt(process.getuid()) || (BigInt(stat.mode) & 0o022n) !== 0n;
const closed = (stat, only) => !foreign(stat) && (BigInt(stat.mode) & 0o700n) === 0o700n && (!only || (BigInt(stat.mode) & 0o7777n) === 0o700n);
const open = file => fs.open(file, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK);

// ---- Programs ----

const limits = { page: 2000, connection: 15000, whole: 60000 };

// In the sandbox a program starts no other one, so it ends alone.
function begin(command, { cwd, env, input = false }) {
  const child = spawn(SANDBOX, command, { cwd, env, shell: false, stdio: [input ? 'pipe' : 'ignore', 'pipe', 'pipe'] });
  const ended = new Promise((resolve, reject) => {
    child.on('error', reject);
    child.once('close', (code, signal) => resolve({ code, signal }));
  });
  return { child, ended, end: () => child.kill('SIGKILL') };
}

function start({ executable, args, config, home, gate, input }) {
  // Other processes keep their arguments and environment to themselves: tokens are passed around in both.
  // Services of apps and frameworks run outside this sandbox: one of them would send a request for a program
  // that may not send any itself.
  // Names go in as parameters, never into the text. There is no way to run without the sandbox, not even for --help.
  const policy = `(version 1)(deny default)(import "system.sb")
    (deny network*)(deny file-write*)(deny process-fork)
    (allow file-read-metadata sysctl-read)
    (deny process-info*)(allow process-info* (target self))
    (deny sysctl-read (sysctl-name-prefix "kern.proc.") (sysctl-name-prefix "kern.procargs"))
    (allow signal (target self))
    (deny mach-lookup (xpc-service-name-prefix ""))
    (allow process-exec file-read* file-map-executable (literal (param "PROGRAM")))
    ${config ? '(allow file-read-data (literal (param "PROFILE")))' : ''}
    ${gate ? `(allow network-outbound (remote tcp "localhost:${gate.localPort}"))
    (allow mach-lookup (global-name "com.apple.trustd") (global-name "com.apple.trustd.agent"))` : ''}`;
  const env = { HOME: config ? home : '/var/empty', PATH: '/usr/bin:/bin', LANG: 'en_US.UTF-8', LC_ALL: 'en_US.UTF-8', NO_COLOR: '1' };
  const options = ['-D', 'PROGRAM=' + executable];
  if (config) options.push('-D', 'PROFILE=' + config);
  if (gate) env.HTTPS_PROXY = gate.proxy;
  return begin([...options, '-p', policy, executable, ...args], { cwd: '/', env, input });
}

// ---- The program of an extension ----

// From `folder` up to the root, and from `folder` down to a file inside it (without that file).
function above(folder) {
  const parent = path.dirname(folder);
  return parent === folder ? [folder] : [folder, ...above(parent)];
}
const between = (folder, file) => file.startsWith(folder + '/') ? above(path.dirname(file)).filter(at => (at + '/').startsWith(folder + '/')) : [folder];

// The rules of one run. Names go in as parameters, never into the text. The imported system profile allows a few single
// things, such as core dumps and a log socket. A rule for one operation outweighs a later one for its whole group
// (`file-write*`), so the refusals that take those back name the operations.
function profile({ executable, folder, home, gate, secure }) {
  const names = [];
  const param = (value) => {
    names.push(value);
    return `(param "P${names.length - 1}")`;
  };
  const literals = list => list.map(at => `(literal ${param(at)})`).join(' ');
  const program = literals([executable]);
  const own = folder && `(subpath ${param(folder)})`;
  const rules = [`(version 1)(deny default)(import "system.sb")
    (deny network* process-fork)(deny network-outbound network-inbound network-bind (subpath "/") (local ip) (remote ip))
    (deny file-write*)(deny file-write-create file-write-data file-write-unlink (require-not (require-any (subpath "/dev") ${own})))
    (allow file-read-metadata sysctl-read)(allow signal (target self))
    (allow process-exec file-read* file-map-executable ${program})`,
  // Other processes keep their arguments and environment to themselves: tokens are passed around in both.
  `(deny process-info*)(allow process-info* (target self))
    (deny sysctl-read (sysctl-name-prefix "kern.proc.") (sysctl-name-prefix "kern.procargs"))`,
  // Services of apps and frameworks run outside this sandbox and could do for a program what it may not do.
  '(deny mach-lookup (xpc-service-name-prefix ""))'];
  // A program finds its folder by opening every folder above it, which shows the names in them. The folder may be made, but it
  // is always a folder and stays where it is, and so does the program when it lives in there. Otherwise a command could
  // leave something in their place that a shell or the owner runs later, outside the sandbox.
  if (folder) rules.push(`(allow file-read* file-write* ${own})(allow file-read-data ${literals(above(home))})
    (deny file-write-create (require-all ${literals([folder])} (require-not (vnode-type DIRECTORY))))
    (deny file-write-unlink ${literals(between(folder, executable))})(deny file-write* ${program})`);
  if (gate) rules.push(`(allow network-outbound (remote tcp "localhost:${gate.port}"))`);
  // The trust service checks certificates, which only encryption needs, and may fetch a missing one by itself.
  rules.push(`(${secure ? 'allow' : 'deny'} mach-lookup (global-name "com.apple.trustd") (global-name "com.apple.trustd.agent"))`);
  return { text: rules.join('\n    '), names };
}

const box = {
  // Everyone in this group administers the computer anyway. Homebrew lets it write the folders its programs are in.
  group: 80n,
  start({ executable, args, folder, home, gate, secure }) {
    const { text, names } = profile({ executable, folder, home, gate, secure });
    const env = { HOME: folder ? home : '/var/empty', PATH: '/usr/bin:/bin', LANG: 'en_US.UTF-8', LC_ALL: 'en_US.UTF-8', NO_COLOR: '1' };
    // Both spellings: some libraries read only the lower case one for plain requests.
    if (gate) env.HTTP_PROXY = env.HTTPS_PROXY = env.http_proxy = env.https_proxy = gate.proxy;
    return begin([...names.flatMap((value, i) => ['-D', `P${i}=${value}`]), '-p', text, executable, ...args], { cwd: '/', env });
  },
  // Why nothing of a program without output ran, '' when it did: it needs libraries of its own, which it may not read, or the
  // sandbox could not start it.
  unfit(code, said) {
    if (code === null && /^dyld\[\d+\]: /.test(said)) return 'PROGRAM_UNSUPPORTED';
    if (code >= 64 && code <= 71 && said.startsWith('sandbox-exec: ')) return said.includes('execvp()') ? 'PROGRAM_UNSUPPORTED' : 'UNSUPPORTED';
    return '';
  },
};

// ---- Git ----

const programs = [
  '/Library/Developer/CommandLineTools/usr/bin/git',
  '/Applications/Xcode.app/Contents/Developer/usr/bin/git',
];
const policy = `(version 1)(deny default)(import "system.sb")
  (deny network*)(deny file-write*)(deny process-fork)
  (allow file-read-metadata sysctl-read)
  (allow signal (target self))
  (allow process-exec file-read* file-map-executable (literal (param "GIT")))
  (allow file-read-data (subpath (param "PROJECT")) (subpath (param "GITDIR")))`;

async function git() {
  for (const candidate of programs) {
    try {
      const file = await fs.realpath(candidate);
      const s = await fs.stat(file);
      if (s.isFile() && s.uid === 0 && !(s.mode & 0o022) && file === candidate) return file;
    } catch { /* try the other system toolchain */ }
  }
  return null;
}

async function gitRoot(directory) {
  if (!path.isAbsolute(directory)) return '';
  const root = await fs.realpath(directory);
  return root === '/' || root !== path.resolve(directory) ? '' : root;
}

function gitLine({ git, repo, root }, args, env, { files, profile }) {
  const params = { PROJECT: root, GITDIR: repo.common, GIT: git, ...files };
  return [[...Object.entries(params).flatMap(([k, v]) => ['-D', k + '=' + v]), '-p', profile, git, ...args],
    { cwd: root, shell: false, env: { HOME: '/var/empty', PATH: '/usr/bin:/bin', ...env } }];
}

function readGit(project, args, env) {
  const [line, options] = gitLine(project, args, env, { profile: policy });
  return run(SANDBOX, line, { ...options, timeout: 8000, maxBuffer: 1024 * 1024, killSignal: 'SIGKILL' });
}

// What Git may write for a checkout: the new folder, its record in the repository and the one new ref. The project, its
// index, HEAD, config and other branches stay read-only. Git starts its own built-ins, so it may fork.
function checkoutProfile({ files: named, parents, existing }) {
  const files = { ...named };
  for (const p of parents) files['P' + Object.keys(files).length] = p;
  const create = Object.keys(files).filter(k => k.startsWith('P')).map(k => '(literal (param "' + k + '"))').join(' ');
  const profile = `(version 1)(deny default)(import "system.sb")
    (deny network*)(deny file-write*)(allow process-fork)
    (allow file-read-metadata sysctl-read)(allow signal (target self))
    (allow process-exec file-read* file-map-executable (literal (param "GIT")))
    (allow file-read-data (subpath (param "PROJECT")) (subpath (param "GITDIR")) (subpath (param "DEST")))
    ${create ? '(allow file-write-create ' + create + ')' : ''}
    (allow file-write* (subpath (param "DEST")) (subpath (param "ADMIN"))
      ${existing ? '' : '(literal (param "REF")) (literal (param "LOG")) (literal (param "LOCK"))'})`;
  return { files, profile };
}

// Git may leave a child checking out files, so the whole process group ends together. What it says stays out of the answer.
function writeGit(project, args, env, scope) {
  const [line, options] = gitLine(project, args, env, checkoutProfile(scope));
  return new Promise((resolve, reject) => {
    const child = spawn(SANDBOX, line, { ...options, detached: true, stdio: ['ignore', 'ignore', 'pipe'] });
    let failed = false;
    const timeout = setTimeout(() => {
      failed = true;
      if (child.pid > 1) {
        try { process.kill(-child.pid, 'SIGKILL'); } catch { /* already stopped */ }
      }
    }, 45000);
    child.stderr.on('data', () => { failed = true; });
    child.on('error', err => { clearTimeout(timeout); reject(err); });
    child.on('close', code => { clearTimeout(timeout); resolve({ stderr: failed || code !== 0 }); });
  });
}

module.exports = {
  program, home, folders, shown, same, checkFolder, checkProgram, checkFormat, stamp, foreign, closed, open, limits, start, box,
  git, gitSettings: async () => [], gitRoot, gitFolder: text => path.isAbsolute(text) && path.resolve(text) === text ? text : '',
  gitPath: folder => folder, gitName: () => true, readGit, writeGit,
};
