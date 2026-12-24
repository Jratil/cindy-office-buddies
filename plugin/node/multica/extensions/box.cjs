'use strict';

// One command of an extension's program, shut in by the system (../../system): it reaches the declared addresses through the
// gate (gate.cjs) and one folder, but no other file, process or program. Where the system cannot do that nothing runs.
const { TextDecoder } = require('node:util');
const { system } = require('../../system/index.cjs');
const { openGate } = require('./gate.cjs');

const STDOUT = 700 * 1024;
// Only the end of stderr says how a command went. More than FLOOD is a program that does not stop.
const STDERR = 64 * 1024;
const FLOOD = 8 * 1024 * 1024;

const failure = code => Object.assign(new Error(code), { code });

function launch({ executable, args, folder, home, timeoutMs, gate, secure }) {
  return new Promise((resolve, reject) => {
    const started = Date.now();
    const { child: p, ended, end } = system.box.start({ executable, args, folder, home, gate, secure });
    const stdout = [];
    let out = 0, err = 0, stderr = Buffer.alloc(0), stopped = '';
    const stop = (code) => {
      if (stopped) return;
      stopped = code;
      end();
    };
    const timer = setTimeout(() => stop('TIMEOUT'), timeoutMs);
    p.stdout.on('data', (chunk) => {
      out += chunk.length;
      if (out > STDOUT) stop('TOO_LARGE');
      else stdout.push(chunk);
    });
    p.stderr.on('data', (chunk) => {
      err += chunk.length;
      if (err > FLOOD) return stop('TOO_LARGE');
      stderr = Buffer.concat([stderr, chunk]).subarray(-STDERR);
    });
    ended.then(({ code }) => {
      clearTimeout(timer);
      if (stopped) return reject(failure(stopped));
      const utf8 = bytes => new TextDecoder().decode(bytes);
      const said = utf8(stderr), unfit = out ? '' : system.box.unfit(code, said);
      if (unfit) return reject(failure(unfit));
      resolve({ code: code ?? -1, ms: Date.now() - started, stdout: utf8(Buffer.concat(stdout)), stderr: said });
    }, (e) => { clearTimeout(timer); reject(failure(e.code === 'ENOENT' ? 'UNSUPPORTED' : 'UNKNOWN')); });
  });
}

// `folder` is the real path of the program's own folder in `home`, or ''. Without hosts there is no network at all.
// `network` is for tests (openGate).
async function runBoxed({ executable, args, hosts, folder, home, timeoutMs }, network) {
  const gate = hosts.length ? await openGate(hosts, network) : null;
  try {
    const result = await launch({ executable, args, folder, home, timeoutMs, gate, secure: hosts.some(h => h.secure) });
    return { ...result, refused: gate ? gate.refused() : [] };
  } finally {
    gate?.close();
  }
}

module.exports = { runBoxed };
