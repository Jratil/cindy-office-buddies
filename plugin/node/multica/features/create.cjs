'use strict';

// A new issue or sub-issue, made once: with an unknown outcome it is never repeated. What it names is looked up in fresh lists
// first. An agent that must not start yet is assigned in a second step.
const { check, uuid, unsafe, issue, directoryRows, decode, text } = require('../board/records.cjs');
const { ID, NONE, STATES, PRIORITIES, UNCERTAIN, ids, calendar, body, list, localFlag } = require('./support.cjs');

const flags = {
  title: { types: ['string'] }, 'description-stdin': { types: ['bool'] }, status: { types: ['string'] }, priority: { types: ['string'] },
  project: { types: ['string'] }, parent: { types: ['string'] }, 'due-date': { types: ['string'], calendar: true },
  'assignee-id': { types: ['string'] }, 'no-start': { types: ['bool'] },
};

async function create(ctx) {
  const { params, plan, command, execute, prefix, online } = ctx;
  const path = 'issue create';
  const need = name => check(localFlag(plan, path, name, flags[name]), 'CLI_UNSUPPORTED');
  need('title');
  if (params.description !== undefined) need('description-stdin');
  if (params.status) need('status');
  if (params.priority) need('priority');
  if (params.project) need('project');
  if (params.parentId) need('parent');
  if (params.due) need('due-date');
  if (params.labels?.length) check(plan.capabilities.labels, 'CLI_UNSUPPORTED');
  const assignee = params.assignee;
  const later = !!assignee && assignee.kind !== 'member' && params.start === false;
  if (assignee) {
    if (later) check(plan.capabilities.assign && localFlag(plan, 'issue assign', 'no-start', flags['no-start']), 'CLI_UNSUPPORTED');
    else need('assignee-id');
    const args = { member: null, agent: ['agent', 'list'], squad: ['squad', 'list'] }[assignee.kind];
    const entries = args ? await list(ctx, assignee.kind, args) : directoryRows('member', ctx.members, params);
    check(entries.some(x => x.id === assignee.id), 'STALE');
  }
  if (params.project) check((await list(ctx, 'project', ['project', 'list'])).some(x => x.id === params.project), 'STALE');
  if (params.labels?.length) {
    const known = new Set((await list(ctx, 'label', ['label', 'list'])).map(x => x.id));
    check(params.labels.every(id => known.has(id)), 'STALE');
  }
  if (params.parentId) {
    const parent = await command(['issue', 'get', params.parentId], { optionalKey: true });
    check(parent !== null, 'STALE');
    issue(parent, { ...params, issueId: params.parentId });
  }
  const args = [...prefix, 'issue', 'create', '--title=' + params.title, '--output', 'json'];
  if (params.description !== undefined) args.push('--description-stdin');
  if (params.status) args.push('--status=' + params.status);
  if (params.priority) args.push('--priority=' + params.priority);
  if (assignee && !later) args.push('--assignee-id=' + assignee.id);
  if (params.project) args.push('--project=' + params.project);
  if (params.parentId) args.push('--parent=' + params.parentId);
  if (params.due) args.push('--due-date=' + params.due);
  let row;
  try {
    const sent = await execute(args, 20000, 1024 * 1024, { ...online, ...(params.description !== undefined ? { stdin: params.description } : {}) });
    if (sent.code !== 0) {
      // The CLI refuses an active duplicate unless told otherwise. Nothing was created.
      if (/\bduplicate\b/i.test(sent.stderr) && !/\b(?:timeout|timed out|connection)\b/i.test(sent.stderr)) check(false, 'DUPLICATE');
      check(false, 'CREATE_UNCERTAIN');
    }
    const receipt = decode(sent.stdout);
    row = receipt?.issue ?? receipt;
    const made = issue(row, { workspaceId: params.workspaceId, actorId: params.actorId });
    check(made.title === text(params.title, 512));
  } catch (error) {
    check(error.code === 'DUPLICATE', 'CREATE_UNCERTAIN');
    throw error;
  }
  const id = row.id.toLowerCase();
  // The issue exists from here on. A failed follow-up never repeats the creation.
  let partial = false;
  const follow = async write => {
    try { await ctx.submit(write); }
    catch (error) {
      if (UNCERTAIN.includes(error.code)) throw error;
      partial = true;
    }
  };
  try {
    if (later) await follow(['issue', 'assign', id, '--to-id=' + assignee.id, '--no-start']);
    for (const label of params.labels || []) await follow(['issue', 'label', 'add', id, label]);
    const fresh = await command(['issue', 'get', id]);
    const out = issue(fresh, { ...params, issueId: id });
    delete out.body;
    if (later) partial ||= !(fresh.assignee_id?.toLowerCase() === assignee.id && fresh.assignee_type === assignee.kind);
    return { issue: out, ...(partial ? { partial: true } : {}) };
  } catch {
    const out = issue(row, { workspaceId: params.workspaceId, actorId: params.actorId });
    delete out.body;
    return { issue: out, partial: true };
  }
}

module.exports = {
  rows: [
    { key: 'create', group: 'agent', cap: 'create', uses: ['issue create --title', 'issue create --output'] },
    { key: 'createSub', group: 'agent', needs: ['create'], uses: ['issue create --parent'] },
  ],
  positionals: {
    'issue create': NONE, 'issue get': ID, 'issue assign': ID,
    'issue label add': /^<(?:issue-)?id> <(?:label-)?id>$/, 'agent list': NONE, 'squad list': NONE, 'project list': NONE, 'label list': NONE,
  },
  flags,
  ops: {
    create: {
      params: ['title', 'description', 'status', 'priority', 'assignee', 'start', 'project', 'parentId', 'due', 'labels'],
      validate(p, valid) {
        valid(typeof p.title === 'string' && !!p.title.trim() && p.title === p.title.trim() && p.title.length <= 200 && !unsafe.test(p.title));
        valid(p.description === undefined || body(p.description, 20000));
        valid((p.status === undefined || STATES.includes(p.status)) && (p.priority === undefined || PRIORITIES.includes(p.priority)));
        valid(p.assignee === undefined || (p.assignee && typeof p.assignee === 'object' && !Array.isArray(p.assignee) &&
          Object.keys(p.assignee).every(k => ['kind', 'id'].includes(k)) && ['member', 'agent', 'squad'].includes(p.assignee.kind) && uuid(p.assignee.id)));
        valid(p.start === undefined || (typeof p.start === 'boolean' && p.assignee !== undefined));
        valid((p.project === undefined || uuid(p.project)) && (p.parentId === undefined || uuid(p.parentId)) &&
          (p.due === undefined || calendar(p.due)) && (p.labels === undefined || ids(p.labels, 20)));
      },
      capability: 'create',
      run: create,
    },
  },
};
