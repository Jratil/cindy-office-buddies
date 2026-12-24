'use strict';

// Where a CLI may be installed, and which profiles it has with their addresses. The folders are fixed: neither a shell nor
// PATH is asked, and no request names one.
const fs = require('node:fs/promises');
const path = require('node:path');
const { system, limits } = require('../../system/index.cjs');
const { decode, origin, unstyle } = require('../board/records.cjs');
const { profileFile } = require('../../shared/isolation.cjs');

const LIMIT = 24;

async function locate(inspect, home) {
  const found = [];
  for (const [slot, directory] of system.folders(home ?? await system.home())) {
    try {
      // Nothing runs here. The owner approves this very fingerprint before the first --help.
      const { fingerprint } = await inspect(directory);
      found.push({ slot, directory, fingerprint });
    } catch (e) {
      if (e.code === 'UNSUPPORTED') throw e;
      // Not there, or not one that may run: the folder can still be picked by hand.
    }
  }
  return found;
}

// The names of the profiles, from the names of their files. Only the CLI reads one, and one at a time.
async function profiles(named, home) {
  home ??= await system.home();
  const names = [];
  async function add(name) {
    try {
      await profileFile(home, name, {});
      names.push(name);
    } catch { /* Missing or not safe. */ }
  }
  await add(null);
  if (!named) return { names, partial: false };
  const root = path.join(home, '.multica', 'profiles');
  let count = 0;
  try {
    if (!system.same(await fs.realpath(root), root)) return { names, partial: true };
    const dir = await fs.opendir(root);
    for await (const entry of dir) {
      if (++count > 128 || names.length >= LIMIT) return { names, partial: true };
      if (entry.isDirectory()) await add(entry.name);
    }
  } catch (err) {
    if (err.code !== 'ENOENT') return { names, partial: true };
  }
  return { names, partial: false };
}

// The addresses in the output of `config show`, by the names of their settings and nothing else that looks like one.
function addresses(stdout) {
  const out = { web: '', api: '' };
  const seen = new Set();
  const take = (key, value) => {
    const type = /^(?:server|api)[_-]url$/i.test(key) ? 'api' :
      /^(?:app|web)[_-]url$/i.test(key) ? 'web' : '';
    if (!type) return;
    const url = typeof value === 'string' ? origin(value.trim()) : '';
    if (seen.has(type)) throw new Error('AMBIGUOUS');
    seen.add(type);
    out[type] = url;
  };
  if (stdout.trimStart().startsWith('{')) {
    for (const [key, value] of Object.entries(decode(stdout))) take(key, value);
  } else {
    for (const raw of stdout.split(/\r?\n/)) {
      const row = unstyle(raw);
      if (row === null) throw new Error('INVALID_OUTPUT');
      const field = /^([a-z_-]+)[ \t]*[:=][ \t]*(.*)$/i.exec(row);
      if (field) take(field[1], field[2]);
    }
  }
  return seen.size ? out : null;
}

async function detectAddresses(plan, execute, now, enumerate = profiles) {
  const candidates = [];
  if (!plan.configShow) return { candidates, partial: true };
  const listing = await enumerate(plan.profiles);
  let partial = listing.partial;
  // Time for five that do not answer. With more of them the list is not whole, and says so.
  const deadline = now() + 5 * limits.page;
  for (const profile of listing.names) {
    const remaining = deadline - now();
    if (remaining <= 0 || candidates.length >= LIMIT) { partial = true; break; }
    const args = profile === null ? ['config', 'show'] : ['--profile', profile, 'config', 'show'];
    try {
      const r = await execute(args, Math.min(remaining, limits.page), 65536, { localConfig: true, profile, session: {} });
      if (r.code !== 0) { partial = true; continue; }
      const pair = addresses(r.stdout);
      if (!pair) { partial = true; continue; }
      // Without addresses the name of the profile still helps to fill in the form.
      candidates.push({ profile, ...pair });
      if (!pair.web || !pair.api) partial = true;
    } catch (e) {
      if (e.code === 'CLI_CHANGED' || e.code === 'UNSUPPORTED') throw e;
      partial = true;
    }
  }
  return { candidates, partial };
}

module.exports = { locate, profiles, addresses, detectAddresses };
