'use strict';

// The work of agents on an issue: its runs with their messages and tokens, starting again and stopping one.
//
// To start again means that whoever holds the issue does. Older CLIs have a command for just that. A newer one repeats one
// run with the agent it had, so the worker picks the latest run of the one who holds the issue.
const { check, uuid } = require('../board/records.cjs');
const extras = require('../board/extras.cjs');
const { ID, NONE, displayed, target, attempt, namer, localFlag } = require('./support.cjs');

const RUN = /^<(?:task-|run-)?id>$/;
const flags = {
  'to-id': { types: ['string'] }, unassign: { types: ['bool'] }, issue: { types: ['string'] }, since: { types: ['int', 'int32', 'int64'] },
};

// Runs with the names of their agents. The list of agents is only read when a run lacks one.
async function runList(ctx, people, data) {
  const plain = extras.runRows(data, ctx.params);
  if (!plain.rows.some(run => run.agentId && !run.agent)) return plain;
  return extras.runRows(data, ctx.params, await people(true));
}

async function runs(ctx) {
  const { params, command } = ctx;
  const { key } = await target(ctx);
  const found = await runList(ctx, namer(ctx), await command(['issue', 'runs', params.issueId]));
  return { issueId: params.issueId, key, runs: found.rows };
}

async function runMessages(ctx) {
  const { params, command, plan } = ctx;
  const { issueId, runId, since } = params;
  if (since !== undefined) check(localFlag(plan, 'issue run-messages', 'since', flags.since), 'CLI_UNSUPPORTED');
  const { key } = await target(ctx);
  // Whether the run is one of this issue: `--issue` does not refuse another one's.
  check(extras.runRows(await command(['issue', 'runs', issueId]), params).states.has(runId), 'STALE');
  const data = await command(['issue', 'run-messages', runId, '--issue=' + key, ...(since !== undefined ? ['--since=' + since] : [])],
    { timeoutMs: 20000, maxBytes: 16 * 1024 * 1024 });
  const { messages, more } = extras.messageRows(data, params, runId, since);
  return { issueId, key, runId, messages, ...(more ? { more: true } : {}) };
}

// The runs after a write. When they cannot be read, a write that went well still stands.
async function settleRuns(ctx, people, tried, done) {
  let after;
  try { after = await runList(ctx, people, await ctx.command(['issue', 'runs', ctx.params.issueId])); }
  catch {
    check(tried.sent, 'RUN_UNCERTAIN');
    return {};
  }
  if (!tried.sent && tried.refused && !done(after)) throw tried.refused;
  check(tried.sent || done(after), 'RUN_UNCERTAIN');
  return { runs: after.rows };
}

async function rerun(ctx) {
  const { params, command, plan } = ctx;
  const { issueId } = params;
  const { key, row } = await target(ctx);
  check(['agent', 'squad'].includes(row.assignee_type) && uuid(row.assignee_id), 'STALE');
  const people = namer(ctx);
  const before = extras.runRows(await command(['issue', 'runs', issueId]), params);
  let start = ['issue', 'rerun', issueId];
  if (plan.ways.rerun === 'run') {
    const last = extras.repeatable(before, row.assignee_type, row.assignee_id.toLowerCase());
    check(last, 'NO_RUN');
    start = ['issue', 'rerun-task', last];
  }
  const tried = await attempt(ctx, start, 'RUN_UNCERTAIN');
  const fresh = after => [...after.states.keys()].some(id => !before.states.has(id));
  return { issueId, key, changed: true, ...await settleRuns(ctx, people, tried, fresh) };
}

async function cancelRun(ctx) {
  const { params, command } = ctx;
  const { issueId, runId } = params;
  const { key } = await target(ctx);
  const people = namer(ctx);
  const before = await runList(ctx, people, await command(['issue', 'runs', issueId]));
  check(before.states.has(runId), 'STALE');
  if (extras.finished(before.states.get(runId))) return { issueId, key, changed: false, runs: before.rows };
  const tried = await attempt(ctx, ['issue', 'cancel-task', runId, '--issue=' + key], 'RUN_UNCERTAIN');
  const stopped = after => extras.finished(after.states.get(runId));
  return { issueId, key, changed: true, ...await settleRuns(ctx, people, tried, stopped) };
}

async function usage(ctx) {
  const { params, command } = ctx;
  const { key } = await target(ctx);
  return { issueId: params.issueId, key, usage: extras.usageOf(await command(['issue', 'usage', params.issueId]), params) };
}

module.exports = {
  rows: [
    { key: 'assignStart', group: 'agent', cap: 'assign', needs: ['detail'], uses: ['issue assign --to-id', 'issue assign --unassign'] },
    { key: 'rerun', group: 'agent', cap: 'rerun', needs: ['detail'], ways: {
      run: ['issue rerun-task', 'issue runs --output'],
      assignment: ['issue rerun', 'issue runs --output'],
    } },
    { key: 'cancelRun', group: 'agent', cap: 'cancelRun', needs: ['detail'], uses: ['issue cancel-task --issue', 'issue runs --output'] },
    { key: 'runs', group: 'agent', cap: 'runs', needs: ['detail'], uses: ['issue runs --output', 'issue run-messages --output', 'issue run-messages --issue'] },
    { key: 'usage', group: 'agent', cap: 'usage', needs: ['detail'], uses: ['issue usage --output'] },
  ],
  positionals: {
    'issue get': ID, 'issue assign': ID, 'issue rerun': ID, 'issue runs': ID, 'issue usage': ID,
    'issue run-messages': RUN, 'issue rerun-task': RUN, 'issue cancel-task': RUN, 'agent list': NONE,
  },
  flags,
  ops: {
    runs: {
      params: ['issueId', 'key'],
      validate(p, valid) { valid(displayed(p)); },
      capability: syntax => syntax.get && syntax.runs,
      // The page asks for the runs and their cost together.
      discovery: ['runs', 'usage'],
      run: runs,
      read: true,
    },
    runMessages: {
      params: ['issueId', 'key', 'runId', 'since'],
      validate(p, valid) {
        valid(displayed(p));
        valid(uuid(p.runId));
        valid(p.since === undefined || (Number.isSafeInteger(p.since) && p.since >= 0 && p.since <= 1e12));
      },
      capability: syntax => syntax.get && syntax.runs,
      discovery: ['runs', 'usage'],
      run: runMessages,
      read: true,
    },
    rerun: {
      params: ['issueId', 'key'],
      validate(p, valid) { valid(displayed(p)); },
      capability: syntax => syntax.get && syntax.rerun,
      run: rerun,
    },
    cancelRun: {
      params: ['issueId', 'key', 'runId'],
      validate(p, valid) {
        valid(displayed(p));
        valid(uuid(p.runId));
      },
      capability: syntax => syntax.get && syntax.cancelRun,
      run: cancelRun,
    },
    usage: {
      params: ['issueId', 'key'],
      validate(p, valid) { valid(displayed(p)); },
      capability: syntax => syntax.get && syntax.usage,
      discovery: ['runs', 'usage'],
      run: usage,
      read: true,
    },
  },
};
