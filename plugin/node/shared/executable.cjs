'use strict';

// Whether a program may be run: a native file in a plain folder of this computer that nobody else could have put or changed
// there, as far as the system can tell (../system).
const path = require('node:path');
const { createHash } = require('node:crypto');
const { system } = require('../system/index.cjs');

const options = { bigint: true };

function check(condition) {
  if (!condition) throw new Error();
}

// The opened file itself is checked, so that what is read belongs to the path that was checked.
async function openNative(executable, { group, read } = {}) {
  const initial = await system.checkProgram(executable, group);
  const handle = await system.open(executable);
  try {
    const opened = await handle.stat(options);
    check(system.stamp(opened) === initial);
    await system.checkFormat(handle, Number(opened.size));
    await read?.(handle, opened);
    check(system.stamp(await handle.stat(options)) === initial);
  } finally {
    await handle.close();
  }
  return initial;
}

// The CLI in a folder, with its digest. That proves nothing about where it came from: the page shows it, and the owner
// approves the program before it runs for the first time.
async function inspect(directory, fingerprint) {
  if (!system) throw Object.assign(new Error(), { code: 'UNSUPPORTED' });
  try {
    system.checkFolder(directory);
    const executable = path.join(directory, system.program);
    const hash = createHash('sha256');
    let installed;
    const initial = await openNative(executable, { read: async (handle, opened) => {
      // When the file was put here. Its content may carry an earlier date.
      installed = Number(opened.ctimeMs);
      const chunk = Buffer.alloc(256 * 1024);
      for (let at = 0; at < opened.size; ) {
        const { bytesRead } = await handle.read(chunk, 0, chunk.length, at);
        check(bytesRead > 0);
        hash.update(chunk.subarray(0, bytesRead));
        at += bytesRead;
      }
    } });
    const digest = hash.digest('hex');
    check(!fingerprint || digest === fingerprint);
    async function verify() {
      try { check(await system.checkProgram(executable) === initial); }
      catch { throw Object.assign(new Error(), { code: 'CLI_CHANGED' }); }
    }
    await verify();
    return { executable, file: system.program, fingerprint: digest, installed, verify };
  } catch {
    throw Object.assign(new Error(), { code: fingerprint ? 'CLI_CHANGED' : 'UNTRUSTED_BINARY' });
  }
}

// A program an extension names, at its real path. It is not pinned to one build and may lie in a folder that administrators
// write to; everything else is as strict as for the CLI. Throws when it does not pass.
async function inspectProgram(executable) {
  system.checkFolder(path.dirname(executable));
  check(path.basename(executable).toLowerCase() !== system.program);
  await openNative(executable, { group: system.box.group });
}

module.exports = { inspect, inspectProgram };
