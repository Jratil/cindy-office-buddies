'use strict';

// The directory of the workspace for mentions and pickers, and the switches for this CLI. Members come from the membership
// check. A CLI without one of the other lists leaves it empty and the directory partial. Its capability comes from the
// `mention` row of discussion.cjs.
const { directoryRows } = require('../board/records.cjs');
const { definitionRows } = require('../board/extras.cjs');
const { NONE, OPTIONAL, list, jsonOutput } = require('./support.cjs');

const LIMITS = { member: 2000, agent: 500, squad: 500, label: 500, project: 500 };

async function directory(ctx) {
  const { plan, members, params } = ctx;
  const out = { members: directoryRows('member', members, params), agents: [], squads: [], labels: [], projects: [] };
  let partial = false;
  const sources = [['agents', 'agent', ['agent', 'list']], ['squads', 'squad', ['squad', 'list']],
    ['labels', 'label', ['label', 'list']], ['projects', 'project', ['project', 'list']]];
  for (const [key, kind, args] of sources) {
    if (!jsonOutput(plan, args.join(' '))) { partial = true; continue; }
    try { out[key] = await list(ctx, kind, args); }
    catch (e) {
      if (!OPTIONAL.includes(e.code)) throw e;
      partial = true;
    }
  }
  for (const [key, kind] of [['members', 'member'], ['agents', 'agent'], ['squads', 'squad'], ['labels', 'label'], ['projects', 'project']]) {
    if (out[key].length > LIMITS[kind]) { out[key] = out[key].slice(0, LIMITS[kind]); partial = true; }
  }
  // Without these the page goes by the `properties` capability, and the directory is still whole.
  out.properties = [];
  if (jsonOutput(plan, 'property list')) {
    try {
      const found = definitionRows(await ctx.command(['property', 'list']), params);
      out.properties = found.rows;
      partial ||= found.partial;
    } catch (e) {
      if (!OPTIONAL.includes(e.code)) throw e;
      partial = true;
    }
  }
  // Of too many members the start of the list stays, and the person who is signed in.
  while (Buffer.byteLength(JSON.stringify(out)) > 176 * 1024 && out.members.length > 1) {
    const me = out.members.find(m => m.me);
    out.members = out.members.slice(0, Math.floor(out.members.length * 0.9)).filter(m => !m.me);
    if (me) out.members.unshift(me);
    partial = true;
  }
  const capabilities = Object.fromEntries(ctx.capabilityNames.map(name => [name, plan.capabilities[name] === true]));
  return { ...out, partial, capabilities };
}

module.exports = {
  positionals: { 'agent list': NONE, 'squad list': NONE, 'label list': NONE, 'project list': NONE, 'property list': NONE },
  ops: {
    directory: {
      params: [],
      validate() {},
      capability: 'directory',
      run: directory,
    },
  },
};
