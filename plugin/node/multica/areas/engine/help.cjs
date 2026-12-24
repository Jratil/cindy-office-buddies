'use strict';

// The help of the connected program for the areas: one page per command, and none that the page above it does not list. They
// are kept for this very program, cut down to arguments, options and what a group lists.
const cli = require('../../cli/scan.cjs');
const { limits } = require('../../../system/index.cjs');

const PAGE = { ms: limits.page, bytes: 256 * 1024 };

// An argument named for an ID: <id>, <agent-id>, [workspace-id|slug|prefix], or like the records of its group: <view> in
// `view get`.
const forId = (arg, path) => /(?:^|[-|])id(?:$|[-|])/.test(arg.name) || path.split(' ').slice(0, -1).includes(arg.name);

const kept = (node, path) => node && {
  summary: node.summary, args: node.args && node.args.map(arg => ({ ...arg, id: forId(arg, path) })),
  commands: new Map([...node.commands].map(([name, { summary }]) => [name, summary])),
  flags: new Map([...node.flags].map(([name, { type, kind, desc, json, inherited, mandatory }]) =>
    [name, { type, kind, desc, json, inherited, mandatory }])),
};

async function load(path, execute) {
  let page;
  try { page = await execute([...(path ? path.split(' ') : []), '--help'], PAGE.ms, PAGE.bytes); }
  catch (error) {
    if (error.code !== 'SCHEMA_UNKNOWN') throw error;
    return null;
  }
  return page.code === 0 ? kept(cli.pick([page.stdout, page.stderr], path), path) : null;
}

function createHelp() {
  let program = '', pages = new Map();
  return {
    // Pages of another program say nothing about this one.
    use(fingerprint) {
      if (program === fingerprint) return;
      program = fingerprint;
      pages = new Map();
    },
    // The page of a command, or null when this program does not list it or its page cannot be read. A page that did
    // not come in time is asked for again the next time.
    async get(path, execute) {
      let node, at = '';
      for (const token of ['', ...path.split(' ').filter(Boolean)]) {
        if (token && !node.commands.has(token)) return null;
        at = (at + ' ' + token).trim();
        if (!pages.has(at)) pages.set(at, await load(at, execute));
        node = pages.get(at);
        if (!node) return null;
      }
      return node;
    },
  };
}

// Whether the command can answer in JSON.
function answers(node) {
  const output = node.flags.get('output');
  return !!output && output.kind === 'string' && output.json;
}

// An option the command declares itself, of one of these kinds.
function has(node, name, kinds) {
  const flag = node.flags.get(name);
  return !!flag && !flag.inherited && kinds.includes(flag.kind);
}

// Whether the command takes these arguments: the `places` that come first, `more` after them and `spare` more at most.
// An ID only goes where the usage names one.
function takes(node, places, more = 0, spare = 0) {
  const { args } = node;
  if (!args) return false;
  const least = args.filter(arg => arg.required).length, most = args.some(arg => arg.variadic) ? Infinity : args.length;
  const sure = places.length + more;
  return sure <= most && sure + spare >= least && places.every((place, i) => place !== 'uuid' || args[Math.min(i, args.length - 1)].id);
}

// The options of `wanted` this command has, as arguments: true for a switch, a number or a text for the others. An
// option for a whole number also takes a place, {sub}, and what a request puts there when it is one.
function chosen(node, wanted = {}) {
  const kinds = { boolean: ['bool'], number: ['int', 'float'], string: ['string', 'strings'] };
  const sent = Object.entries(wanted).filter(([name, value]) => has(node, name, kinds[typeof value]) ||
    (/^(?:\{[a-z]+\}|\d{1,15})$/.test(value) && has(node, name, ['int'])));
  return { names: sent.map(([name]) => name), args: sent.map(([name, value]) => '--' + name + (value === true ? '' : '=' + value)) };
}

module.exports = { createHelp, answers, has, takes, chosen };
