'use strict';

// The extension files in the owner's folders. Nothing one says is used before the owner approves it.
const { createHash } = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');
const { TextDecoder } = require('node:util');
const { system } = require('../../system/index.cjs');
const { unsafe } = require('../board/records.cjs');

const LIMIT = 64 * 1024;
const LISTED = 40;
// A folder with more in it than this is not one where extensions are kept.
const ENTRIES = 10000;

async function names(folder) {
  const found = [];
  let seen = 0;
  try {
    for await (const { name } of await fs.opendir(folder)) {
      if (name.endsWith('.multica.json') && !name.startsWith('.') && !unsafe.test(name)) found.push(name);
      if (++seen === ENTRIES) break;
    }
  } catch { /* What was read until then counts. */ }
  return found.sort();
}

// A regular file of the owner, through one opened handle. A link is not followed and a pipe not waited for.
async function read(file) {
  let handle;
  try {
    handle = await fs.open(file, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK);
    const stat = await handle.stat();
    if (!stat.isFile() || stat.uid !== process.getuid()) return { problem: 'UNREADABLE' };
    const room = Buffer.alloc(LIMIT + 1);
    let size = 0;
    for (let n = 1; n && size < room.length; size += n) n = (await handle.read(room, size, room.length - size, size)).bytesRead;
    if (size > LIMIT) return { problem: 'TOO_LONG' };
    const bytes = room.subarray(0, size);
    return { text: new TextDecoder('utf-8', { fatal: true }).decode(bytes), digest: createHash('sha256').update(bytes).digest('hex') };
  } catch {
    return { problem: 'UNREADABLE' };
  } finally {
    await handle?.close();
  }
}

// The files of each folder, in the order of the folders. `room` is how many bytes the reply may take.
async function readFiles(folders, room) {
  const files = [], done = new Set();
  for (const directory of folders) {
    let folder;
    try {
      system.checkFolder(directory);
      folder = await fs.realpath(directory);
      system.checkFolder(folder);
    } catch { continue; }
    if (done.has(folder)) continue;
    done.add(folder);
    for (const name of await names(folder)) {
      if (files.length === LISTED) return files;
      const at = { path: path.join(directory, name), directory, name };
      let file = { ...at, ...await read(path.join(folder, name)) };
      const size = Buffer.byteLength(JSON.stringify(file)) + 1;
      if (file.text !== undefined && size > room) file = { ...at, problem: 'TOO_LONG' };
      else room -= size;
      files.push(file);
    }
  }
  return files;
}

module.exports = { readFiles };
