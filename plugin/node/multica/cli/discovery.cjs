'use strict';

// What the connected program can do, learned from its help: one page per command, and only of commands their parent lists. The
// order counts, because time and output are limited: the account checks and the list and detail of issues come first.
const feature = require('../board/fields.cjs');
const { limits } = require('../../system/index.cjs');
const { unstyle } = require('../board/records.cjs');
const { versionOf } = require('./scan.cjs');
const { FEATURES, POSITIONALS, evaluate, everyUse, idlePaths, runnable, capabilities: featureCapabilities } = require('../features/index.cjs');
// Reads that come with the discussion of an issue, after its body.
const DISCUSSION_PATHS = ['issue subscriber', 'issue subscriber list', 'issue property', 'issue property list', 'property', 'property list'];
const WRITE_LIST = ['issue assign', 'issue comment delete', 'issue comment resolve', 'issue comment unresolve',
  'issue label', 'issue label add', 'issue label remove', 'issue label list', 'issue create', 'label', 'label list',
  'squad', 'squad list', 'project', 'project list', ...DISCUSSION_PATHS, 'issue subscriber add', 'issue subscriber remove',
  'issue property set', 'issue property unset',
  'issue runs', 'issue run-messages', 'issue rerun', 'issue cancel-task', 'issue usage'];
const LISTED = [...new Set([
  'auth', 'auth status', 'user', 'user profile', 'user profile get', 'workspace', 'workspace list',
  'workspace member', 'workspace member list', 'issue', 'issue list', 'issue get', 'issue search',
  'issue comment', 'issue comment list', 'issue comment add', 'issue status', 'issue assign',
  'issue update', 'issue runs', 'issue children', 'project', 'project resource', 'project resource list',
  'workflow', 'workflow list', 'agent', 'agent list', ...feature.paths, ...WRITE_LIST,
])];
// The commands of a row and of the rows it needs, in every way of the feature, with the groups above them.
const commandsOf = key => {
  const row = FEATURES.find(spec => spec.key === key);
  return [...(row.needs || []).flatMap(commandsOf),
    ...everyUse(row).flatMap(use => use.split(' --')[0].split(' ').map((_, i, tokens) => tokens.slice(0, i + 1).join(' ')))];
};
// Those of rows with a capability that the lists above do not name: they are learned with the other writes, after these.
const LATER = [...new Set(FEATURES.filter(row => row.cap).flatMap(row => commandsOf(row.key)))].filter(path => !LISTED.includes(path));
const WRITE_PATHS = [...WRITE_LIST, ...LATER];
const PATHS = [...LISTED, ...LATER];
// The profiles are only looked at while programs are searched for.
const DETECT_PATHS = ['config', 'config show', ...PATHS];
// The worker often starts anew, so a read learns only what it uses. The check of a connection learns all of it.
const DETAIL_PATHS = PATHS.filter(path => /^(auth|user|workspace|agent)( |$)/.test(path) ||
  ['issue', 'issue list', 'issue get', 'issue search', 'issue comment', 'issue comment list', 'issue comment add', 'issue update',
    'issue children', ...feature.paths].includes(path));
const READ_PATHS = DETAIL_PATHS.filter(name => name === 'issue' || (name !== 'issue update' && name !== 'issue comment add' && !feature.paths.includes(name)));
// The second half of a read; the first, which brings the body, does not wait for these.
const THREAD_PATHS = PATHS.filter(path => DETAIL_PATHS.includes(path) || DISCUSSION_PATHS.includes(path));
// For an area, which learns its own commands by itself (../areas/index.cjs).
const ACCOUNT_PATHS = PATHS.filter(path => /^(?:auth|user|workspace)( |$)/.test(path));
const EXTENDED_PATHS = PATHS.filter(path => DETAIL_PATHS.includes(path) || WRITE_PATHS.includes(path));
const SENT_FLAGS = {
  '': ['profile'], 'issue list': ['output', 'assignee-id', 'limit', 'offset', 'fields'],
  'issue search': ['output', 'limit'], 'issue comment add': ['output', 'content-stdin'],
  'issue create': ['output', 'title'],
  'issue property set': ['output', 'name', 'value'], 'issue property unset': ['output', 'name'],
};
const PARENT = /^(?:(?:<command>|\[command\])(?: <subcommand>)?)?$/;
const HEAD = /^(Usage|(?:Core |Runtime |Additional |Available )?Commands|(?:Inherited |Global )?Flags):?\s*$/i;

function parseHelp(text, name) {
  const commands = new Set(), flags = new Map(), usages = [];
  let section = '', indent = 0, required = false, started = false, open = true;
  for (const raw of text.split(/\r?\n/)) {
    const line = unstyle(raw);
    if (line === null) return null;
    if (!line.trim()) { open = true; continue; }
    const fresh = open;
    open = false;
    if (!/^\s/.test(line)) {
      // Before the first section a heading opens the text or follows a blank line. The end of a sentence that wraps onto a
      // line of its own ("flags:") is none, or an example under it would count as a flag of the command.
      section = started || fresh ? HEAD.exec(line)?.[1].toLowerCase() || '' : '';
      started ||= !!section;
      indent = 0;
      continue;
    }
    if (!section) continue;
    const row = line.trim();
    if (section === 'usage') {
      const words = row.split(/[ \t]+/);
      if (words.shift() !== 'multica') return null;
      if (name && name.split(' ').some(token => words.shift() !== token)) return null;
      if (words.at(-1) === '[flags]') words.pop();
      usages.push(words.join(' '));
    } else if (section.endsWith('commands')) {
      const width = line.length - line.trimStart().length;
      const command = /^([a-z][a-z0-9_-]{0,47})(?::[ \t]+| {2,}|\t+)\S/.exec(row);
      if (command && width <= 8 && width === (indent ||= width)) commands.add(command[1]);
    } else {
      const flag = /^(?:-[A-Za-z0-9],\s+)?--([a-z][a-z0-9-]{0,63})(.*)$/.exec(row);
      if (!flag || line.indexOf('--') > 8) continue;
      const [, spelling, tail] = flag;
      // Some programs list it twice, which is no reason to refuse the page.
      if (spelling === 'help') continue;
      if (flags.has(spelling) || (tail && !/^[ \t]/.test(tail))) return null;
      const type = /^ (\S+)/.exec(tail)?.[1] || /^\s+(strings?|uint\d*|int\d*|float\d*|duration)\b/.exec(tail)?.[1] || 'bool';
      const supplied = SENT_FLAGS[name] ?? ['output'];
      const mandatory = /\(required\)|\brequired flag\b/i.test(tail);
      if (mandatory && !supplied.includes(spelling)) required = true;
      flags.set(spelling, { type, mandatory, calendar: /YYYY-MM-DD/i.test(tail),
        inherited: section !== 'flags' && !(section === 'global flags' && !name), json: /\bjson\b/i.test(tail) });
    }
  }
  // A group shows its subcommands. Any other command must take the worker's own arguments, with subcommands or without.
  const parent = DETECT_PATHS.some(path => path.startsWith(name ? name + ' ' : ''));
  if (required || (parent ? !usages.length || usages.some(usage => !PARENT.test(usage)) :
    !runnable(usages, commands.size > 0, POSITIONALS[name] || /^$/))) return null;
  return { commands, flags, workspaceArg: name === 'workspace member list' && !!usages[0] };
}

function supported(tree, paths) {
  const optional = [];
  function flag(path, key, types, inherit = false) {
    const found = tree.get(path)?.flags.get(key);
    const valid = !!found && (inherit || !found.inherited) && types.includes(found.type)
      && (key !== 'output' || found.json);
    if (!valid && tree.has(path)) optional.push((path + ' --' + key).trim());
    return valid;
  }
  const output = path => flag(path, 'output', ['string'], true);
  const bool = (path, key) => flag('issue ' + path, key, ['bool']);
  const profiles = flag('', 'profile', ['string']);
  const root = (profiles || !tree.get('').flags.has('profile')) && flag('', 'workspace-id', ['string']);
  const identity = [root, tree.has('auth status'), output('user profile get'), output('workspace list')].every(Boolean);
  const member = output('workspace member list');
  const paged = [output('issue list'), flag('issue list', 'limit', ['int']), flag('issue list', 'offset', ['int'])].every(Boolean);
  const assigned = flag('issue list', 'assignee-id', ['string']);
  const fields = flag('issue list', 'fields', ['string', 'strings']);
  const list = identity && member && paged && (fields || !tree.get('issue list')?.flags.has('fields'));
  const capabilities = {
    list: list && assigned, browse: list && !tree.get('issue list')?.flags.get('assignee-id')?.mandatory, fields,
    search: output('issue search') && flag('issue search', 'limit', ['int']) && identity && member,
    get: output('issue get') && identity && member,
    comments: output('issue comment list'), resources: output('project resource list'), children: output('issue children'),
    commentStdin: identity && member && output('issue comment add') && bool('comment add', 'content-stdin'),
    idempotency: flag('issue comment add', 'idempotency-key', ['string']),
    noStart: bool('status', 'no-start'), assignNoStart: bool('assign', 'no-start'),
    descriptionRevision: flag('issue update', 'description-base-revision', ['int', 'int64', 'string']),
    activeRuns: bool('runs', 'active'), workflow: tree.has('workflow list'),
    ...featureCapabilities(tree, identity && member),
  };
  // The commands of the ways this CLI does not take are not missing.
  const { rows, ways } = evaluate(tree), idle = idlePaths(ways);
  let extraCommands = 0;
  for (const [name, node] of tree) {
    for (const child of node.commands) if (!paths.includes((name + ' ' + child).trim())) extraCommands++;
  }
  const agentNames = identity && member && output('agent list');
  const extras = feature.options(tree);
  return {
    extras, capabilities, ways, offers: new Set(rows.filter(row => row.ok).map(row => row.key)), extraCommands, missing: [...paths.filter(path => !tree.has(path) && !idle.has(path)), ...optional],
    configShow: tree.has('config show'), profiles, agentNames,
    identity, workspaceArg: !!tree.get('workspace member list')?.workspaceArg,
  };
}

// `account`: only the commands of the account checks. `rows`: features whose commands are learned beside the detail view's.
async function discover(execute, now, detect = false, readOnly = false, details = false, previous = null, extended = false, thread = false,
  account = false, rows = []) {
  const own = rows.flatMap(commandsOf);
  const paths = account ? ACCOUNT_PATHS : detect ? DETECT_PATHS : !readOnly ? PATHS : extended ? EXTENDED_PATHS :
    own.length ? PATHS.filter(path => DETAIL_PATHS.includes(path) || own.includes(path)) : thread ? THREAD_PATHS : details ? DETAIL_PATHS : READ_PATHS;
  let bytes = 1024 * 1024, partial = false, version = '';
  const end = now() + limits.connection, tree = new Map(previous?.tree);
  async function read(args) {
    const remaining = end - now();
    if (remaining <= 0 || bytes <= 0) { partial = true; return null; }
    const maxBytes = Math.min(bytes, 128 * 1024);
    let result;
    try {
      result = await execute(args, Math.min(limits.page, remaining), maxBytes);
    } catch (e) {
      if (e.code !== 'TIMEOUT' && e.code !== 'SCHEMA_UNKNOWN') throw e;
      bytes -= maxBytes;
      partial = true;
      return null;
    }
    const { code, stdout, stderr } = result;
    const size = Buffer.byteLength(stdout) + Buffer.byteLength(stderr);
    bytes -= size;
    if (code || size > maxBytes) { partial = true; return null; }
    return [stdout, stderr];
  }
  for (const path of ['', ...paths]) {
    if (tree.has(path)) continue;
    const tokens = path ? path.split(' ') : [];
    if (path && !tree.get(tokens.slice(0, -1).join(' '))?.commands.has(tokens.at(-1))) continue;
    const streams = await read([...tokens, '--help']);
    if (!streams) continue;
    const matches = streams.map(stream => parseHelp(stream, path)).filter(Boolean);
    if (matches.length !== 1) { partial = true; continue; }
    const node = matches[0];
    tree.set(path, node);
    const versionFlag = node.flags.get('version');
    if (!readOnly && !path && versionFlag?.type === 'bool' && !versionFlag.inherited) {
      version = versionOf(await read(['--version']) || []).version || '';
    }
  }
  if (!tree.has('')) throw Object.assign(new Error(), { code: 'CLI_UNSUPPORTED' });
  // The tree keeps what was learned before.
  return { version, partial, tree, account, details: details || thread || extended || !readOnly, thread: thread || extended || !readOnly || !!previous?.thread,
    extended: extended || !readOnly, rows: [...previous?.rows || [], ...rows], ...supported(tree, paths) };
}

module.exports = { discover, parseHelp, PATHS: DETECT_PATHS };
