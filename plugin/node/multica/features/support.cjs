'use strict';

// What the operations of the features share: checks of values from the page, the issue read again before a change, and one
// write settled by reading back.
const { KEY, check, uuid, unsafe, issue, mentionLinks, directoryRows } = require('../board/records.cjs');

// The arguments of a command that takes the ID of an issue, and of one that takes none.
const ID = /^<(?:issue-)?id>$/;
const NONE = /^$/;
const STATES = ['backlog', 'todo', 'in_progress', 'in_review', 'blocked', 'done', 'cancelled'];
const PRIORITIES = ['urgent', 'high', 'medium', 'low', 'none'];
// A write that meets one of these has an unknown outcome and is never repeated.
const UNCERTAIN = ['ACTOR_CHANGED', 'CLI_CHANGED', 'ROUTE_UNVERIFIED', 'AUTH_REQUIRED'];
// Failures that leave an answer without one part that not every CLI has.
const OPTIONAL = ['SCHEMA_UNKNOWN', 'CLI_UNSUPPORTED', 'PERMISSION_DENIED', 'UNKNOWN', 'TIMEOUT'];

// A request names the issue on show by its ID and its key.
const displayed = p => uuid(p.issueId) && typeof p.key === 'string' && KEY.test(p.key);
const ids = (value, max) => Array.isArray(value) && value.length <= max && value.every(uuid) &&
  new Set(value.map(id => id.toLowerCase())).size === value.length;
const calendar = value => typeof value === 'string' && /^\d{4}-\d\d-\d\d$/.test(value) && Number.isFinite(Date.parse(value)) &&
  new Date(value).toISOString().slice(0, 10) === value;

// A comment or description: multiline text whose mention links are well formed.
function body(value, max) {
  if (typeof value !== 'string' || value.length > max || unsafe.test(value.replace(/[\n\t]/g, ' '))) return false;
  try { mentionLinks(value); } catch { return false; }
  return true;
}

// That issue as it is now.
async function target(ctx) {
  const row = await ctx.command(['issue', 'get', ctx.params.issueId]);
  const found = issue(row, ctx.params);
  check(found.key === ctx.params.key, 'SCOPE_MISMATCH');
  return { key: found.key, row };
}

// One write. After most failures reading the result back tells what became of it, and the board's refusal is kept for when
// nothing did.
async function attempt(ctx, args, uncertain) {
  try {
    await ctx.submit(args);
    return { sent: true, refused: null };
  } catch (error) {
    if (UNCERTAIN.includes(error.code)) check(false, uncertain);
    return { sent: false, refused: error.code === 'REFUSED' ? error : null };
  }
}

// The state read back after a write. One that did not take ends with the board's refusal, or else as unknown.
async function settle(read, done, tried, uncertain) {
  let after;
  try { after = await read(); } catch { check(false, uncertain); }
  if (!done(after)) {
    if (tried.refused) throw tried.refused;
    check(false, uncertain);
  }
  return after;
}

// Names for the rows of one operation; the list of agents is read once at most.
function namer(ctx) {
  let named;
  return async (agents = false) => {
    if (agents && !named) named = await ctx.people(true);
    return named || ctx.people(false);
  };
}

// The active entries of a list of the workspace, read now.
const list = async (ctx, kind, args) => directoryRows(kind, await ctx.command(args), ctx.params);

function jsonOutput(plan, path) {
  const found = plan.tree.get(path)?.flags.get('output');
  return !!found && found.type === 'string' && found.json;
}

// Whether a command has a flag of its own that is what the rule of the feature says.
function localFlag(plan, path, name, rule) {
  const found = plan.tree.get(path)?.flags.get(name);
  return !!found && !found.inherited && (!rule.types || rule.types.includes(found.type)) && (!rule.calendar || found.calendar);
}

module.exports = { ID, NONE, STATES, PRIORITIES, UNCERTAIN, OPTIONAL, displayed, ids, calendar, body, target, attempt, settle, namer, list,
  jsonOutput, localFlag };
