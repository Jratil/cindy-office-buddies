'use strict';

// The features of the issue pages and the commands each one relies on, one file per feature. The worker offers an operation
// once the program's help shows all of its commands, and the command page shows the same rows. A file exports:
//
//   rows: [{ key, group, cap, needs, uses | ways }]
//     Lines of the command page's table. `group` is its section: read, discuss, edit or agent. `cap` is the capability a
//     complete row gives the connection. `needs` names earlier rows whose commands the feature runs as well. `uses` lists
//     'path' or 'path --flag' in the official spelling. `ways`, { name: uses } with the preferred one first, stands for it
//     where CLIs serve the feature with different commands. The first complete way is the one taken, `plan.ways[key]`,
//     and operations go by that name instead of asking for a version.
//   positionals: { 'command path': /usage/ }
//     The arguments a command must show, since a command is never run with guessed ones.
//   flags: { name: { types, json, inherit, calendar } }
//     What a flag must be: its type, JSON output, a YYYY-MM-DD value. Only `inherit` takes one from the command above.
//   ops: { name: { params, validate, capability, run, normalize, discovery, read } }
//     Operations of the protocol, `multica/<name>`. `params` are the fields besides the scope of every online operation,
//     and `validate(p, valid)` checks them before any command runs. `capability` is the name of one or `(syntax, params,
//     plan) => boolean`. `run(ctx)` comes after the account checks. `normalize(params)` stands for the usual lowering of
//     IDs. `discovery` says that fewer commands have to be learned first: 'detail' for those of the detail view, [row, …]
//     for those and the ones of these rows. `read: true`: it changes nothing, gets nothing to write with, and may lean on
//     an account check that just passed.
//
// Two files may name the same argument or flag only with the same rule, so that a feature left out never loosens another.
//
// TO ADD A FEATURE, write its file, list it in FILES and take its commands out of the table in ../cli/places.cjs. For
// another command of a feature that is here, add a way to its rows and let the operation run it when the plan names it.
const { VARIANTS, merge } = require('../variants/index.cjs');
const { RESPELLABLE } = require('../board/fields.cjs');

// In the order of the command page.
const FILES = [
  require('./reading.cjs'),
  require('./discussion.cjs'),
  require('./fields.cjs'),
  require('./labels.cjs'),
  require('./dependencies.cjs'),
  require('./properties.cjs'),
  require('./description.cjs'),
  require('./followers.cjs'),
  require('./runs.cjs'),
  require('./create.cjs'),
  require('./list-fields.cjs'),
  require('./directory.cjs'),
];

// The commands of the account checks, without which no feature works.
const IDENTITY = ['auth status', 'user profile get --output', 'workspace list --output', 'workspace member list --output'];
const CORE = {
  positionals: {
    'auth status': /^$/, 'user profile get': /^$/, 'workspace list': /^$/,
    'workspace member list': /^(?:\[workspace-id(?:\|slug\|prefix)?\]|<workspace-id>)?$/,
    'issue status': /^<(?:issue-)?id> <(?:status|status-key)>$/,
    'project resource list': /^<(?:project-)?id>$/,
  },
  flags: { output: { types: ['string'], json: true, inherit: true } },
};
// The switches of a connection in the order the service stores them. A later one follows these.
const STORED = ['directory', 'reply', 'resolve', 'deleteComment', 'labels', 'assign', 'create', 'cliScan', 'cliRun',
  'subscribe', 'blockers', 'properties', 'description', 'runs', 'rerun', 'cancelRun', 'usage'];
// Those of the command page, which belong to no row.
const SWITCHES = ['cliScan', 'cliRun'];

const NAME = /^[a-z][a-zA-Z0-9]{0,47}$/;
const PATH = /^[a-z][a-z0-9_-]{0,47}(?: [a-z][a-z0-9_-]{0,47}){0,7}$/;
const FLAG = /^[a-z][a-z0-9-]{0,63}$/;
// The usage line of a command that groups subcommands.
const GROUPING = /^(?:<command>|\[command\])$/;
const OP_FIELDS = ['params', 'validate', 'capability', 'run', 'normalize', 'discovery', 'read'];

function fail(message) {
  throw new Error('features: ' + message);
}

function split(use) {
  const at = use.indexOf(' --');
  return at < 0 ? [use, ''] : [use.slice(0, at), use.slice(at + 3)];
}

// Whether a command takes the worker's arguments by its usage lines: one of the expected shape, and next to it the plain
// `<command>` line when it also groups others. The discovery and the table both ask here, so they never disagree.
function runnable(usages, grouped, shape) {
  const own = grouped ? usages.filter(usage => !GROUPING.test(usage)) : usages;
  return usages.length === (grouped ? 2 : 1) && own.length === 1 && shape.test(own[0]);
}

// The commands and flags of a row: of every way when it has several.
const everyUse = spec => (spec.ways ? spec.ways.flatMap(way => way.uses) : spec.uses).flat();

const sameShape = (a, b) => a.source === b.source && a.flags === b.flags;
const canonical = rule => JSON.stringify(Object.keys(rule).sort().map(key => [key, key === 'types' ? [...rule[key]].sort() : rule[key]]));
const sameRule = (a, b) => canonical(a) === canonical(b);

function checkRule(name, rule) {
  if (!FLAG.test(name) || !rule || typeof rule !== 'object' || !Array.isArray(rule.types) || !rule.types.length ||
      !rule.types.every(type => typeof type === 'string') || Object.keys(rule).some(key => !['types', 'json', 'inherit', 'calendar'].includes(key)) ||
      ['json', 'inherit', 'calendar'].some(key => rule[key] !== undefined && typeof rule[key] !== 'boolean')) fail('bad rule for flag ' + name);
}

function checkOp(name, op) {
  const extra = op && Object.keys(op).find(key => !OP_FIELDS.includes(key));
  if (!NAME.test(name) || !op || extra || !Array.isArray(op.params) || new Set(op.params).size !== op.params.length ||
      !op.params.every(field => NAME.test(field)) || typeof op.validate !== 'function' || typeof op.run !== 'function' ||
      !(typeof op.capability === 'string' || typeof op.capability === 'function') ||
      (op.normalize !== undefined && typeof op.normalize !== 'function') ||
      !(op.discovery === undefined || op.discovery === 'detail' || (Array.isArray(op.discovery) && op.discovery.length)) ||
      (op.read !== undefined && op.read !== true)) {
    fail('bad operation ' + name + (extra ? ' (' + extra + ')' : ''));
  }
}

// The table of these files. A file with a mistake never loads. Tests build smaller tables.
function build(files, variants = VARIANTS) {
  const { spellings, alternatives } = merge(variants);
  for (const path of spellings.keys()) if (!RESPELLABLE.includes(path)) fail(path + ' is composed in its official spelling only');
  const FEATURES = [], ROWS = new Map(), caps = [];
  const POSITIONALS = Object.create(null), FLAGS = Object.create(null), ops = Object.create(null);
  for (const file of [CORE, ...files]) {
    const extra = file && Object.keys(file).find(key => !['rows', 'positionals', 'flags', 'ops'].includes(key));
    if (!file || extra) fail('a feature file exports rows, positionals, flags and ops only' + (extra ? ', not ' + extra : ''));
    for (const [path, shape] of Object.entries(file.positionals || {})) {
      if (!PATH.test(path) || !(shape instanceof RegExp)) fail('bad positional for ' + path);
      for (const spelling of [path, ...alternatives(path)]) {
        if (spelling in POSITIONALS && !sameShape(POSITIONALS[spelling], shape)) fail('two usages for ' + spelling);
        POSITIONALS[spelling] = shape;
      }
    }
    for (const [name, rule] of Object.entries(file.flags || {})) {
      checkRule(name, rule);
      if (name in FLAGS && !sameRule(FLAGS[name], rule)) fail('two rules for --' + name);
      FLAGS[name] = rule;
    }
    for (const row of file.rows || []) {
      const { key, group, cap, needs, uses, ways } = row;
      if (!NAME.test(key) || ROWS.has(key)) fail('row ' + key + ' is not a new key');
      if (Object.keys(row).some(field => !['key', 'group', 'cap', 'needs', 'uses', 'ways'].includes(field)) ||
          typeof group !== 'string' || !/^[a-z][a-z0-9-]{0,31}$/.test(group)) fail('bad row ' + key);
      if (cap !== undefined && (!NAME.test(cap) || caps.includes(cap) || SWITCHES.includes(cap))) fail('row ' + key + ' grants a taken capability');
      if (needs !== undefined && (!Array.isArray(needs) || !needs.every(need => ROWS.has(need)))) fail('row ' + key + ' needs a row listed later');
      const spelled = list => {
        if (!Array.isArray(list) || !list.length || !list.every(use => typeof use === 'string')) fail('bad uses of row ' + key);
        return list.map(use => {
          const [path, flag] = split(use);
          if (!PATH.test(path) || (flag && !FLAG.test(flag))) fail('bad use ' + use);
          const options = [use, ...alternatives(path).map(other => other + (flag ? ' --' + flag : ''))];
          return options.length > 1 ? options : use;
        });
      };
      // The preferred way tells what is missing when none is complete.
      let several;
      if (ways !== undefined) {
        const names = ways && typeof ways === 'object' && !Array.isArray(ways) ? Object.keys(ways) : [];
        if (uses !== undefined || names.length < 2 || !names.every(name => NAME.test(name))) fail('bad ways of row ' + key);
        several = names.map(name => ({ name, uses: spelled(ways[name]) }));
      }
      const spec = { key, group, ...(cap !== undefined && { cap }), ...(needs !== undefined && { needs: [...needs] }),
        uses: several ? several[0].uses : spelled(uses), ...(several && { ways: several }) };
      FEATURES.push(spec);
      ROWS.set(key, spec);
      if (cap !== undefined) caps.push(cap);
    }
    for (const [name, op] of Object.entries(file.ops || {})) {
      checkOp(name, op);
      if (name in ops) fail('operation ' + name + ' is listed twice');
      ops[name] = op;
    }
  }
  for (const [name, { discovery }] of Object.entries(ops)) {
    if (Array.isArray(discovery) && !discovery.every(key => ROWS.has(key))) fail('operation ' + name + ' learns a row that is not listed');
  }
  const offered = [...caps, ...SWITCHES];
  const CAPABILITIES = [...STORED.filter(name => offered.includes(name)), ...offered.filter(name => !STORED.includes(name))];

  // A node comes from the discovery or from the scan. Only the second still has usage lines to check.
  function useOk(tree, use) {
    const [path, name] = split(use);
    const node = tree.get(path);
    if (!node) return false;
    const shape = POSITIONALS[path];
    if (shape && Array.isArray(node.usages) && !runnable(node.usages, node.commands.size > 0, shape)) return false;
    if (!name) return true;
    const rule = FLAGS[name] || {};
    const found = node.flags.get(name);
    return !!found && (rule.inherit || !found.inherited) && (!rule.types || rule.types.includes(found.type)) &&
      (!rule.json || found.json) && (!rule.calendar || found.calendar);
  }

  // The state of each row: the spelling found for each use, what is missing, and whether the feature can run. `ways` has the
  // way found for each row with several.
  function evaluate(tree) {
    const identity = IDENTITY.filter(use => !useOk(tree, use));
    const root = tree.get('')?.flags.get('workspace-id');
    if (!root || root.type !== 'string' || root.inherited) identity.unshift('--workspace-id');
    const done = new Map(), ways = {};
    function look(uses) {
      const found = [], missing = [];
      for (const use of uses) {
        const options = Array.isArray(use) ? use : [use];
        const hit = options.find(option => useOk(tree, option));
        found.push(hit || options[0]);
        if (!hit) missing.push(options[0]);
      }
      return { found, missing };
    }
    function row(key) {
      if (done.has(key)) return done.get(key);
      const spec = ROWS.get(key);
      const way = spec.ways?.find(({ uses }) => !look(uses).missing.length);
      if (way) ways[key] = way.name;
      const { found, missing } = look(way ? way.uses : spec.uses);
      for (const need of spec.needs || []) for (const item of row(need).missing) if (!missing.includes(item)) missing.push(item);
      const result = { key, group: spec.group, ok: !missing.length && !identity.length, uses: found, missing };
      done.set(key, result);
      return result;
    }
    const rows = FEATURES.map(spec => {
      const result = row(spec.key);
      return { ...result, missing: [...identity.filter(item => !result.missing.includes(item)), ...result.missing] };
    });
    return { rows, ways, identity: !identity.length };
  }

  function capabilities(tree, online) {
    const { rows } = evaluate(tree);
    const out = Object.fromEntries(CAPABILITIES.map(name => [name, false]));
    for (const row of rows) {
      const spec = ROWS.get(row.key);
      if (spec.cap) out[spec.cap] = online && row.ok;
    }
    out.cliScan = tree.has('');
    out.cliRun = online;
    return out;
  }

  // The features that may use a command, in any way and spelling.
  function usesByPath() {
    const map = new Map();
    for (const spec of FEATURES) {
      for (const use of everyUse(spec)) {
        const [path] = split(use);
        if (!map.has(path)) map.set(path, []);
        if (!map.get(path).includes(spec.key)) map.get(path).push(spec.key);
      }
    }
    return map;
  }

  // Commands, with the groups above them, that only the ways not taken name. `ways` comes from evaluate(); a row without a
  // complete way counts on its preferred one.
  function idlePaths(ways) {
    const taken = new Set(), idle = new Set();
    for (const spec of FEATURES) {
      const options = spec.ways || [spec];
      const way = options.find(({ name }) => name === ways[spec.key]) || options[0];
      for (const option of options) {
        for (const use of option.uses.flat()) {
          const tokens = split(use)[0].split(' ');
          tokens.forEach((_, i) => (option === way ? taken : idle).add(tokens.slice(0, i + 1).join(' ')));
        }
      }
    }
    return new Set([...idle].filter(path => !taken.has(path)));
  }

  return { FEATURES, CAPABILITIES, POSITIONALS, FLAGS, ops, evaluate, capabilities, usesByPath, idlePaths, useOk };
}

module.exports = { ...build(FILES), build, runnable, everyUse, FILES, IDENTITY };
