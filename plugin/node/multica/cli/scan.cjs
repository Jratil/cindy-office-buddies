'use strict';

// The command page: every level of the program's help, read offline, and one run of a command from it. This reader takes
// what it understands; the features have a strict one (discovery.cjs).
const { evaluate, usesByPath } = require('../features/index.cjs');
const { readLeaves } = require('../variants/index.cjs');
const { placeOf } = require('./places.cjs');
const { SGR, INVALID, unsafe, check, cut, decode } = require('../board/records.cjs');
const { limits } = require('../../system/index.cjs');

const NAME = /^[a-z][a-z0-9_-]{0,47}$/;
// The types of flags as the help prints them. With back quotes in a description its quoted words stand there instead.
const TYPE = /^(?:bools?|strings?|stringArray|stringSlice|stringTo[A-Z][a-z0-9]+|u?ints?|u?int(?:8|16|32|64)|floats?|float(?:32|64)|durations?|count|value)$/;
const LIMITS = { nodes: 1500, ms: limits.whole, call: limits.page, bytes: 8 * 1024 * 1024, depth: 8 };
// A command runs without a question when its last word is known to read (../variants) and its summary begins like this.
const READ_VERB = /^(?:lists?|gets?|shows?|search(?:es)?|prints?|reads?|chronological|overview)\b/i;
// Reading secrets asks first, like a change.
const SENSITIVE = new Set(['env', 'secret', 'secrets', 'token', 'tokens', 'credential', 'credentials', 'password', 'passwords']);
// Flags the page never passes: who and where is fixed by the connection, the output is the worker's choice, and nothing
// reads or writes files.
const FIXED = new Set(['help', 'profile', 'workspace-id', 'server-url', 'output', 'debug', 'file', 'path', 'local-path',
  'attachment', 'allow-external-file', 'show-secrets', 'output-dir', 'foreground']);

function blockedFlag(name) {
  return FIXED.has(name) || /(?:^|-)(?:file|files|stdin|dir|path|token|secret|secrets|password|credentials?)$/.test(name);
}

function kindOf(type) {
  if (type === 'bool') return 'bool';
  if (/^(?:strings|stringArray|stringSlice)$/.test(type)) return 'strings';
  if (/^u?int(?:8|16|32|64)?$/.test(type)) return 'int';
  if (/^float(?:32|64)?$/.test(type)) return 'float';
  if (type === 'duration') return 'duration';
  return 'string';
}

const clip = (value, max) => cut(value.replace(/\s+/g, ' ').trim(), max);

const clipLines = (value, max) =>
  cut(value.split('\n').map(line => line.replace(/[ \t]+/g, ' ').trim()).join('\n').replace(/\n{3,}/g, '\n\n').trim(), max);

function parseNode(text, path) {
  const tokens = path ? path.split(' ') : [];
  const description = [], usages = [], commands = new Map(), flags = new Map();
  let section = null, label = '', last = null, usageLine = '', open = true;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(SGR, '').replace(/\t/g, '    ');
    if (INVALID.test(line)) return null;
    if (!line.trim()) { if (section === null && description.length) description.push(''); last = null; open = true; continue; }
    const fresh = open;
    open = false;
    if (!/^\s/.test(line)) {
      const head = line.trim();
      let m;
      // As in discovery.cjs: the end of a wrapped sentence is no heading.
      if (section === null && !fresh) description.push(head);
      else if (/^usage:?$/i.test(head)) section = 'usage';
      else if ((m = /^(?:(core|runtime|additional|available) )?commands:?$/i.exec(head))) {
        section = 'commands';
        label = { core: 'core', runtime: 'runtime', additional: 'other' }[(m[1] || '').toLowerCase()] || 'core';
      } else if ((m = /^(?:(inherited|global) )?flags:?$/i.exec(head))) {
        section = 'flags';
        label = (m[1] || '').toLowerCase();
      } else if (section === null) description.push(head);
      else section = 'other';
      last = null;
      continue;
    }
    if (section === null) { description.push(line.trim()); continue; }
    const row = line.trim();
    const indent = line.length - line.trimStart().length;
    if (section === 'usage') {
      if (usages.length >= 4) continue;
      const words = row.split(/\s+/);
      const ok = words[0] === 'multica' && tokens.every((t, i) => words[i + 1] === t);
      if (!usageLine) usageLine = clip(row, 300);
      const rest = words.slice(tokens.length + 1);
      if (rest.at(-1) === '[flags]') rest.pop();
      usages.push(ok ? rest.join(' ') : '\u0000');
    } else if (section === 'commands') {
      const m = /^([a-z][a-z0-9_-]{0,47})(?::[ \t]+|[ \t]{2,})(\S.*)$/.exec(row);
      if (m && indent <= 8 && !commands.has(m[1]) && commands.size < 400) commands.set(m[1], { summary: clip(m[2], 120), group: label });
    } else if (section === 'flags') {
      const m = /^(?:-[A-Za-z0-9],[ \t]+)?--([a-z0-9][a-z0-9-]{0,63})(.*)$/.exec(row);
      if (!m) {
        // Wrapped description of the flag above.
        if (last && !row.startsWith('-') && last.desc.length < 600) last.desc = clip(last.desc + ' ' + row, 600);
        continue;
      }
      const [, name, rest] = m;
      let type = 'bool', desc = '';
      if (/^[ \t]{2,}/.test(rest) || !rest) desc = rest.trim();
      else if (rest[0] === ' ') {
        const t = /^ (\S(?:.*?\S)??)(?:[ \t]{2,}(.*))?$/.exec(rest);
        if (!t) continue;
        type = t[1];
        desc = (t[2] || '').trim();
      } else continue;
      last = null;
      if (name === 'help' || flags.has(name) || flags.size >= 200) continue;
      const inherited = label === 'inherited' || (label === 'global' && !!path);
      // "(required for --kind schedule)" names a condition: the flag itself stays optional.
      last = {
        type: TYPE.test(type) ? type : 'other', kind: kindOf(type), desc: clip(desc, 600), inherited,
        mandatory: /\(required\b(?!\s+for\b)|\brequired flag\b/i.test(desc), json: /\bjson\b/i.test(desc), calendar: /YYYY-MM-DD/i.test(desc),
      };
      flags.set(name, last);
    }
  }
  if (!usages.length) return null;
  const paragraph = [];
  for (const row of description) { if (!row) { if (paragraph.length) break; continue; } paragraph.push(row); }
  let args = null;
  if (usages[0] !== '\u0000') {
    // An option in the usage is no argument, whether it may stand for one, [<id>... | --issue <issue>], or has to be given.
    const own = usages[0].replace(/ \| --[a-z0-9-]+ <[^<>\s]+>(?=\])/g, '').replace(/(?:^| )--[a-z0-9-]+ <[^<>\s]+>(?= |$)/g, '').trim();
    const words = own ? own.split(' ') : [];
    args = [];
    for (const word of words) {
      // <name>, [name], <name>... or [name]... and the [<name>...] spelling.
      const m = /^(?:<([^<>\s]{1,48})>|\[([^\[\]\s]{1,64})\])(\.\.\.)?$/.exec(word);
      if (!m) { args = null; break; }
      const inner = m[2] ? /^<?([^<>]+?)>?(\.\.\.)?$/.exec(m[2]) : null;
      if (m[2] && !inner) { args = null; break; }
      args.push({ name: m[1] || inner[1], required: !!m[1], ...(m[3] || inner?.[2] ? { variadic: true } : {}) });
    }
  }
  return { summary: clip(paragraph.join(' '), 120), description: clipLines(description.join('\n'), 2000),
    usages, usageLine, args, commands, flags };
}

// What the window does not offer (places.cjs) never runs from the page either.
function classify(path, summary, leaf) {
  const tokens = path ? path.split(' ') : [];
  if (!leaf || !tokens.length || placeOf(path).page === 'none') return 'blocked';
  if (tokens.some(t => SENSITIVE.has(t))) return 'change';
  return readLeaves.has(tokens.at(-1)) && READ_VERB.test(summary.trim()) ? 'read' : 'change';
}

function pick(streams, path) {
  const found = streams.map(text => parseNode(text, path)).filter(Boolean);
  return found.length ? found[0] : null;
}

function versionOf(streams) {
  const out = {};
  for (const stream of streams) {
    const text = stream.trim();
    const m = /^(?:multica\s+)?(?:version:?\s+)?v?(\d+\.\d+\.\d+(?:-[a-z0-9.-]+)?(?:\+[a-z0-9.-]+)?)(?:\s|$)/i.exec(text);
    if (m && m[1].length <= 64) out.version = m[1];
    const built = /\bbuilt:?\s+(\d{4}-\d\d-\d\d(?:T\d\d:\d\d(?::\d\d)?Z)?)/i.exec(text);
    if (built && Number.isFinite(Date.parse(built[1]))) out.built = built[1];
    const platform = /\bos\/arch:\s*([a-z0-9_]{1,24}\/[a-z0-9_]{1,24})\b/i.exec(text);
    if (platform) out.platform = platform[1];
  }
  return out;
}

async function walk(execute, now, most = LIMITS) {
  const end = now() + most.ms;
  let bytes = most.bytes, partial = false, info = {};
  const tree = new Map(), queue = [''], unreadable = [];
  while (queue.length) {
    const remaining = end - now();
    if (tree.size >= most.nodes || remaining <= 0 || bytes <= 0) { partial = true; break; }
    const path = queue.shift();
    const cap = Math.min(bytes, 256 * 1024);
    let result;
    try {
      result = await execute([...(path ? path.split(' ') : []), '--help'], Math.min(most.call, remaining), cap);
    } catch (e) {
      if (e.code !== 'TIMEOUT' && e.code !== 'SCHEMA_UNKNOWN') throw e;
      bytes -= cap;
      partial = true;
      continue;
    }
    bytes -= Buffer.byteLength(result.stdout) + Buffer.byteLength(result.stderr);
    // Its page has an unknown layout, or it answers with an error, like a command that hands every argument to another
    // program. It stays listed under its parent, without children.
    const node = result.code === 0 ? pick([result.stdout, result.stderr], path) : null;
    if (!node) {
      if (path && unreadable.length < 20) unreadable.push(path);
      else partial = true;
      continue;
    }
    tree.set(path, node);
    if (!path && node.flags.get('version')?.kind === 'bool' && !node.flags.get('version').inherited) {
      try {
        const r = await execute(['--version'], Math.min(most.call, Math.max(1, end - now())), 64 * 1024);
        if (r.code === 0) info = versionOf([r.stdout, r.stderr]);
      } catch (e) {
        if (e.code !== 'TIMEOUT' && e.code !== 'SCHEMA_UNKNOWN') throw e;
      }
    }
    for (const name of node.commands.keys()) {
      if (name === 'help' || !NAME.test(name)) continue;
      const child = path ? path + ' ' + name : name;
      if (child.split(' ').length > most.depth) { partial = true; continue; }
      queue.push(child);
    }
  }
  return { tree, partial, unreadable, ...info };
}

// The options a command takes from the page.
const optionsOf = node => [...node.flags].filter(([name, flag]) => !flag.inherited && !blockedFlag(name)).map(([name]) => name);
const HEADING = /^(?:<command>|\[command\])$/;
// Whether a command runs as it stands. One whose usage cannot be read may need something.
const needsNothing = node => !!node.args && !node.args.some(arg => arg.required) && ![...node.flags.values()].some(flag => flag.mandatory);

// The answer to a scan, in the order each parent lists its commands. `flags` are only there for a command with a page of its
// own in the window, to tell later which ones a newer build added: the reply has to fit into one response. `bare` marks a
// command that only reads and needs nothing, which can run right from the list.
function scanResult(scan) {
  const { tree } = scan;
  const { rows } = evaluate(tree);
  const active = new Map(rows.filter(row => row.ok).map(row => [row.key, new Set(row.uses.map(use => use.split(' --')[0]))]));
  const uses = usesByPath();
  const nodes = [];
  let partial = scan.partial;
  const visit = (path, summary, group) => {
    const node = tree.get(path);
    const leaf = !!node && !node.commands.size;
    if (path) {
      const used = (uses.get(path) || []).filter(key => active.get(key)?.has(path));
      const { page, reason } = placeOf(path), own = !!node && !['commands', 'none'].includes(page) && !node.usages.every(usage => HEADING.test(usage));
      const kind = classify(path, summary || node?.summary || '', leaf);
      nodes.push({ path, summary: summary || node?.summary || '', ...(group ? { group } : {}), leaf,
        kind, place: page, ...(reason ? { why: reason } : {}), ...(kind === 'read' && needsNothing(node) ? { bare: true } : {}),
        ...(used.length ? { uses: used } : {}), ...(own ? { flags: optionsOf(node) } : {}) });
    }
    if (!node) return;
    for (const [name, child] of node.commands) {
      if (name === 'help' || !NAME.test(name)) continue;
      visit(path ? path + ' ' + name : name, child.summary, path ? '' : child.group);
    }
  };
  visit('', '', '');
  let out = { version: scan.version || '', ...(scan.built ? { built: scan.built } : {}),
    ...(scan.platform ? { platform: scan.platform } : {}), partial, nodes, features: rows,
    ...(scan.unreadable?.length ? { unreadable: [...scan.unreadable] } : {}) };
  // What does not fit goes: the options first, then whole commands from the end.
  const large = () => Buffer.byteLength(JSON.stringify(out)) > 180 * 1024;
  if (large()) out = { ...out, nodes: nodes.map(({ flags, ...node }) => node) };
  while (large() && out.nodes.length) {
    out = { ...out, partial: true, nodes: out.nodes.slice(0, Math.floor(out.nodes.length * 0.9)) };
  }
  return out;
}

// The help of one command, for its form.
function helpResult(path, node, summary) {
  const leaf = !node.commands.size;
  const flags = [];
  for (const [name, f] of node.flags) {
    if (f.inherited || flags.length >= 100) continue;
    flags.push({ name, type: f.kind, desc: clip(f.desc, 400), ...(f.mandatory ? { required: true } : {}),
      ...(blockedFlag(name) ? { blocked: true } : {}) });
  }
  return { path, summary: summary || node.summary, ...(node.description ? { description: node.description } : {}),
    usage: node.usageLine, flags, args: (node.args || []).map(a => ({ ...a })), leaf, kind: classify(path, summary || node.summary, leaf) };
}

const plain = value => typeof value === 'string' && value.length <= 4000 && !unsafe.test(value);

// The arguments of a run. Their number has to fit the usage, a flag has to be the command's own, and every value is one
// argument.
function runArgs(node, args, flags) {
  const valid = ok => check(ok, 'INVALID_PARAMS');
  valid(Array.isArray(args) && args.length <= 16 && flags && typeof flags === 'object' && !Array.isArray(flags) &&
    Object.keys(flags).length <= 32);
  const spec = node.args;
  if (!spec) valid(!args.length);
  else {
    const required = spec.filter(a => a.required).length;
    valid(args.length >= required && (spec.some(a => a.variadic) || args.length <= spec.length));
  }
  for (const arg of args) valid(plain(arg) && arg.length > 0 && !arg.startsWith('-'));
  const out = [];
  for (const [name, value] of Object.entries(flags)) {
    const f = node.flags.get(name);
    valid(/^[a-z0-9][a-z0-9-]{0,63}$/.test(name) && f && !f.inherited && !blockedFlag(name));
    if (f.kind === 'bool') {
      valid(typeof value === 'boolean');
      if (value) out.push('--' + name);
      continue;
    }
    const values = f.kind === 'strings' && Array.isArray(value) ? value : [value];
    valid(values.length >= 1 && values.length <= 20);
    for (const v of values) {
      valid(plain(v));
      if (f.kind === 'int') valid(/^-?\d{1,18}$/.test(v));
      if (f.kind === 'float') valid(/^-?\d{1,18}(?:\.\d{1,18})?$/.test(v));
      if (f.kind === 'duration') valid(/^(?:0|-?(?:\d{1,9}(?:\.\d{1,9})?(?:ns|us|µs|ms|s|m|h)){1,6})$/.test(v));
      out.push('--' + name + '=' + v);
    }
  }
  return [...args, ...out];
}

function cleanOutput(text) {
  return text.replace(/\x1b\[[0-9;?]{0,32}[A-Za-z]/g, '').replace(/\r\n?/g, '\n')
    .replace(/[\x00-\x08\x0b-\x1f\x7f-\x9f\u061c\u200e\u200f\u2028-\u202e\u2066-\u2069]/g, '\ufffd');
}

function cleanJson(value) {
  if (typeof value === 'string') return cleanOutput(value);
  if (Array.isArray(value)) return value.map(cleanJson);
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [cleanOutput(k), cleanJson(v)]));
  return value;
}

// Runs one command, after the account checks. `run` is what the handler made of it with fresh help. The output is shown as
// text and never read as a record of the board.
async function runLeaf(ctx, run) {
  const { prefix, execute, online } = ctx;
  const args = [...prefix, ...run.path, ...run.argv, ...(run.json ? ['--output', 'json'] : [])];
  const started = run.now();
  let r;
  try {
    r = await execute(args, 60000, 150 * 1024, { ...online, raw: true });
  } catch (error) {
    // A change may have been made before something went wrong. Only a refused destination and a program that never started
    // are told as such, and even the first can come after a part of the work.
    if (run.kind === 'change' && !['ROUTE_REFUSED', 'UNSUPPORTED', 'INVALID_PARAMS', 'LINE_TOO_LONG'].includes(error.code)) {
      check(false, 'RUN_UNCERTAIN');
    }
    throw error;
  }
  const out = { code: r.code, stdout: cleanOutput(r.stdout), stderr: cleanOutput(r.stderr), ms: Math.max(0, run.now() - started) };
  if (r.truncated) out.truncated = true;
  // Written as JSON the text can be longer than it was.
  for (const stream of ['stdout', 'stderr']) {
    while (Buffer.byteLength(JSON.stringify(out)) > 180 * 1024 && out[stream].length > 1024) {
      out[stream] = out[stream].slice(0, Math.floor(out[stream].length * 0.8)).replace(/[\ud800-\udbff]$/, '');
      out.truncated = true;
    }
  }
  if (run.json && r.code === 0 && !out.truncated && out.stdout.trim()) {
    try {
      const json = cleanJson(decode(r.stdout));
      if (Buffer.byteLength(JSON.stringify({ ...out, json })) <= 186 * 1024) out.json = json;
    } catch { /* Shown as text. */ }
  }
  return out;
}

module.exports = { parseNode, classify, walk, scanResult, helpResult, runArgs, runLeaf, blockedFlag, cleanOutput, versionOf, pick, LIMITS };
