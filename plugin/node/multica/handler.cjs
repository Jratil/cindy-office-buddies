'use strict';

// The requests about a board. Every field is checked here, and before any online command the account, the workspace and the
// membership. The operations of this file are the local ones, the reads of issues and the command page. The others belong
// to a feature (features/index.cjs) or to the areas (areas/index.cjs).
const { facts, metadata, sectionRows } = require('./board/sections.cjs');
const { sections, getChoices } = require('./board/fields.cjs');
const extras = require('./board/extras.cjs');
const { system, limits } = require('../system/index.cjs');
const { inspect } = require('../shared/executable.cjs');
const { discover } = require('./cli/discovery.cjs');
const { checkoutKeyValid } = require('../project/project.cjs');
const { locate, detectAddresses } = require('./cli/locations.cjs');
const { PAGE, KEY, unsafe, check, uuid, origin, versionTime, authStatus, refusalOf, plainWords, withoutKeys, decode, account, workspaces, membership, issue,
  page, items, childList, childRows, names, person, commentRows, discussion, text, labelRows } = require('./board/records.cjs');
const registry = require('./features/index.cjs');
const { OPTIONAL, jsonOutput } = require('./features/support.cjs');
const cli = require('./cli/scan.cjs');
const { createAreas } = require('./areas/index.cjs');

const FIELDS = 'id,workspace_id,number,identifier,title,status,priority,assignee_type,assignee_id,project_id,updated_at';
const ERRORS = new Set(['UNSUPPORTED', 'PERMISSION_DENIED', 'INVALID_PARAMS', 'UNTRUSTED_BINARY',
  'EDIT_UNCERTAIN', 'COMMENT_UNCERTAIN', 'CLI_CHANGED', 'CLI_UNSUPPORTED', 'ROUTE_UNVERIFIED', 'AUTH_REQUIRED', 'ACTOR_CHANGED', 'SCOPE_MISMATCH',
  'SCHEMA_UNKNOWN', 'TIMEOUT', 'STALE', 'NOT_MINE', 'BUSY', 'BRANCH_UNKNOWN', 'CONFIRM_REQUIRED', 'CREATE_UNCERTAIN', 'DUPLICATE',
  'RUN_UNCERTAIN', 'ROUTE_REFUSED', 'NOT_AUTHOR', 'REFUSED', 'CHANGED', 'TAKEN', 'HIDDEN_TEXT', 'NO_RUN', 'DERIVED_WAIT', 'NOT_ALLOWED', 'GONE',
  'LINE_TOO_LONG']);
// What a list can be asked for besides whose issues it has, as far as the CLI has the option.
const FILTERS = ['status', 'priority', 'project'];
// The states of unfinished issues that every board has.
const OPEN = ['backlog', 'todo', 'in_progress', 'in_review', 'blocked'];
// The key of a state or a priority, which may be one of the board's own.
const WORD = /^[\p{L}\p{N}][\p{L}\p{N} _.-]{0,79}$/u;
const BINARY = ['directory', 'fingerprint'];
const LOGIN = [...BINARY, 'profile', 'api'];
const SCOPE = [...LOGIN, 'actorId', 'workspaceId'];
const CORE = {
  project: ['directory', 'worktreeBranch', 'existingBranch', 'checkoutKey', 'linkedFrom', 'checkoutPreview'],
  worktree: ['directory', 'checkoutKey', 'head', 'base', 'worktreeBranch', 'existing'],
  locate: [], detect: BINARY, inspect: ['directory'], probe: BINARY, identity: LOGIN,
  section: [...SCOPE, 'issueId', 'section'],
  list: [...SCOPE, 'offset', 'scope', 'limit', ...FILTERS], search: [...SCOPE, 'query', 'closed', 'limit'], detail: [...SCOPE, 'issueId', 'comments', 'split', 'resume', 'numbersOnly'],
  cliScan: BINARY, cliHelp: [...BINARY, 'path'], areaInfo: [...BINARY, 'area'],
  cliRun: [...SCOPE, 'path', 'args', 'flags', 'confirmed'],
};
// How long a passed account check also stands for the reads that follow it.
const CHECK_MS = 60000;
// The reads that may lean on it: not the one that shows a list the check itself reads.
const READS = { list: () => true, search: () => true, detail: () => true, section: p => p.section !== 'members' };
// A read that leaned on an earlier check and failed is settled by a whole check, except where that says nothing new.
const PLAIN = ['TIMEOUT', 'BUSY', 'CLI_CHANGED', 'CLI_UNSUPPORTED'];

// Every operation with its fields. Those of the features are online: each has the scope and its own.
function methods(ops) {
  const table = { ...CORE };
  for (const [name, op] of Object.entries(ops)) {
    if (Object.hasOwn(CORE, name) || op.params.some(field => SCOPE.includes(field))) {
      throw new Error('handler: feature operation ' + name + ' takes the place of its own');
    }
    table[name] = [...SCOPE, ...op.params];
  }
  return table;
}

function commandPath(value) {
  return typeof value === 'string' && value.length <= 200 && value.split(' ').length <= 8 &&
    value.split(' ').every(token => /^[a-z][a-z0-9_-]{0,47}$/.test(token));
}

function validate(op, p, table, ops) {
  check(Object.hasOwn(table, op), 'UNSUPPORTED');
  const fields = table[op];
  const valid = value => check(value, 'INVALID_PARAMS');
  valid(p && typeof p === 'object' && !Array.isArray(p) && Object.keys(p).every(key => fields.includes(key)));
  if (op === 'locate') return;
  valid(typeof p.directory === 'string' && p.directory.length <= 4096 && !unsafe.test(p.directory));
  if (op === 'worktree') {
    valid(fields.every(k => k === 'existing' || (typeof p[k] === 'string' && p[k].length > 0 && p[k].length <= 4096 && !unsafe.test(p[k]))));
    valid(checkoutKeyValid(p.checkoutKey));
    valid(p.existing === undefined || (p.existing === true && p.base === p.worktreeBranch));
    return;
  }
  if (op === 'project' && p.existingBranch !== undefined) {
    valid(typeof p.existingBranch === 'string' && p.worktreeBranch === undefined && p.linkedFrom === undefined && p.checkoutPreview === undefined);
  }
  if (op === 'project' && p.checkoutKey !== undefined) {
    valid((typeof p.worktreeBranch === 'string' || typeof p.existingBranch === 'string') &&
      checkoutKeyValid(p.checkoutKey));
  }
  if (op === 'project' && p.linkedFrom !== undefined) {
    valid(typeof p.linkedFrom === 'string' && p.linkedFrom.length <= 4096 && !unsafe.test(p.linkedFrom) && p.worktreeBranch === undefined);
  }
  if (op === 'project' && p.checkoutPreview !== undefined) valid(typeof p.checkoutPreview === 'boolean');
  if (op === 'inspect' || op === 'project') return;
  valid(typeof p.fingerprint === 'string' && /^[0-9a-f]{64}$/.test(p.fingerprint));
  if (op === 'cliHelp') valid(commandPath(p.path));
  if (['probe', 'detect', 'cliScan', 'cliHelp', 'areaInfo'].includes(op)) return;
  valid(Object.hasOwn(p, 'profile') && (p.profile === null || (typeof p.profile === 'string' &&
    /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(p.profile) && !p.profile.includes('..'))));
  valid(origin(p.api));
  if (op === 'identity') return;
  valid(uuid(p.actorId) && uuid(p.workspaceId));
  if (Object.hasOwn(ops, op)) return ops[op].validate(p, valid);
  if (op === 'cliRun') {
    valid(commandPath(p.path) && (p.confirmed === undefined || p.confirmed === true) && Array.isArray(p.args) &&
      p.args.length <= 16 && p.flags && typeof p.flags === 'object' && !Array.isArray(p.flags) && Object.keys(p.flags).length <= 32);
  }
  if (op === 'section') valid(uuid(p.issueId) && typeof p.section === 'string' &&
    (p.section === 'members' || (p.section !== 'projectName' && Object.hasOwn(sections, p.section))));
  if (op === 'detail') {
    valid(p.numbersOnly === undefined || (p.numbersOnly === true && p.comments === false));
    valid(uuid(p.issueId) && (p.comments === undefined || p.comments === false));
    const handles = ['split', 'resume'].filter(k => Object.hasOwn(p, k));
    if (handles.length) {
      const handle = p[handles[0]];
      valid(handles.length === 1 && p.comments === undefined && typeof handle === 'string' && /^[0-9a-f]{32}$/.test(handle));
    }
  }
  if (op === 'list' || op === 'search') valid(p.limit === undefined || (Number.isSafeInteger(p.limit) && p.limit > 0 && p.limit <= 100));
  if (op === 'list') {
    const key = value => typeof value === 'string' && WORD.test(value);
    valid(p.scope === undefined || p.scope === 'workspace');
    valid(Number.isSafeInteger(p.offset) && p.offset >= 0 && p.offset <= 1000000);
    valid(p.status === undefined || p.status === 'open' || (Array.isArray(p.status) && p.status.length > 0 && p.status.length <= 20 && p.status.every(key)));
    valid((p.priority === undefined || key(p.priority)) && (p.project === undefined || uuid(p.project)));
  }
  if (op === 'search') valid(typeof p.query === 'string' && p.query.length <= 200 && !!p.query.trim() &&
    !p.query.trim().startsWith('-') && !unsafe.test(p.query) && (p.closed === undefined || p.closed === true));
}

// A failed write as an error: the board's refusal with its reason, or the code its output suggests. A failed read only has
// the code, which is what the reads that do without go by.
function failure(result, auth) {
  const code = commandFailure(result, auth);
  const reason = code === 'UNKNOWN' ? plainWords(refusalOf(result.stderr + '\n' + result.stdout)) : '';
  return Object.assign(new Error(reason ? 'REFUSED' : code), { code: reason ? 'REFUSED' : code, ...(reason && { reason }) });
}

function commandFailure(result, auth) {
  const error = withoutKeys(result.stderr + '\n' + result.stdout);
  if (/\b(?:401|unauthorized|invalid_token|not (?:(?:logged|signed) in|authenticated)|token (?:is invalid or )?expired|session has expired)\b/i.test(error)) return 'AUTH_REQUIRED';
  if (/\b(?:403|permission denied|forbidden)\b/i.test(error)) return 'PERMISSION_DENIED';
  if (/\b(?:429|too many requests)\b/i.test(error)) return 'BUSY';
  if (/\b(?:unknown flag|unknown command|unrecognized option)\b/i.test(error)) return 'CLI_UNSUPPORTED';
  return auth ? 'AUTH_REQUIRED' : 'UNKNOWN';
}

async function read(op, params, plan, execute, continuation, keep, extra = {}) {
  const { profile, workspaceId, actorId, issueId } = params;
  // With this stamp the runner refuses every command once the sign-in file is another one.
  const session = continuation?.session || (extra.known ? { profileStamp: extra.known.stamp } : {});
  const api = origin(params.api), syntax = plan.capabilities;
  const prefix = profile === null ? [] : ['--profile', profile];
  const { feature } = extra;
  const workspace = op === 'list' && params.scope === 'workspace';
  const capability = workspace ? 'browse' : ['detail', 'section'].includes(op) ? 'get' : op;
  const allowed = () => !feature ? syntax[capability] : typeof feature.capability === 'string' ? syntax[feature.capability] :
    feature.capability(syntax, params, plan);
  check(plan.identity && (profile === null || plan.profiles) &&
    (op === 'identity' || allowed()), 'CLI_UNSUPPORTED');

  const { reads, editable } = plan.extras;
  if (op === 'section') check(params.section === 'members' ? editable.includes('assignee') : !!reads[params.section], 'CLI_UNSUPPORTED');

  // One read. Nothing of a request gets in here but values that were checked.
  async function command(args, { auth = false, optionalKey = false, timeoutMs = 10000, maxBytes = 4 * 1024 * 1024 } = {}) {
    const argv = [...prefix, ...args];
    if (!auth) argv.push('--output', 'json');
    const r = await execute(argv, timeoutMs, maxBytes, { api, profile, session });
    if (r.code !== 0) {
      const failure = commandFailure(r, auth);
      if (optionalKey && failure === 'UNKNOWN' &&
          /\b(?:404|issue not found|requested resource was not found|invalid (?:issue )?(?:id|uuid))\b/i.test(withoutKeys(r.stderr))) return null;
      check(false, failure);
    }
    if (auth) return authStatus(r, api);
    return decode(r.stdout);
  }

  if (continuation) {
    // The second half of a read goes on with the session of the first, sign-in file included.
    prefix.push('--workspace-id', workspaceId);
    const result = { issue: { id: issueId, key: continuation.key }, partial: false };
    return fillDiscussion(command, plan, params, continuation.directory, continuation.people, result, continuation.dependencies, continuation.known, true);
  }

  let known = extra.known;
  if (known) prefix.push('--workspace-id', workspaceId);
  else {
    await command(['auth', 'status'], { auth: true });
    const user = account(await command(['user', 'profile', 'get']), actorId);
    const rows = await command(['workspace', 'list']);
    const spaces = workspaces(rows, workspaceId);
    if (op === 'identity') return { ...user, workspaces: spaces };
    prefix.push('--workspace-id', workspaceId);
    const memberArgs = ['workspace', 'member', 'list'];
    if (plan.workspaceArg) memberArgs.push(workspaceId);
    const list = await command(memberArgs);
    membership(list, params);
    known = { stamp: session.profileStamp, workspaces: rows, members: list };
    extra.passed?.(known);
  }
  const { members } = known;

  const online = { api, profile, session };
  // One write.
  const submit = async (args, { stdin, maxBytes = 4 * 1024 * 1024 } = {}) => {
    const r = await execute([...prefix, ...args], 15000, maxBytes, stdin === undefined ? online : { ...online, stdin });
    if (r.code !== 0) throw failure(r, false);
  };
  // The names of members, and of agents only when asked for: that is one more list to read.
  const people = async (agents = false) => {
    const directory = { member: names(members, 'user_id', workspaceId) };
    if (agents) await resolveAgents(command, plan, workspaceId, directory, known);
    return directory;
  };
  const context = { params, plan, command, members, people, capabilityNames: extra.names };
  // What may lean on an earlier account check gets nothing to write with. Only a read of an area runs commands itself,
  // which are those its file lists as reads.
  if (feature?.read === true) return feature.run(context);
  Object.assign(context, { execute, submit, prefix, online });
  if (feature) return feature.run(context);
  if (op === 'cliRun') return cli.runLeaf(context, extra.run);

  const assignees = async data => {
    let rows = [];
    try { rows = items(data, 'issues'); } catch { /* page() refuses it. */ }
    return people(rows.some(r => r?.assignee_type === 'agent'));
  };
  const offers = use => registry.useOk(plan.tree, use);
  // Without `--fields` a page brings the whole description of every issue on it.
  const { limit = PAGE } = params, roomy = { maxBytes: 8 * 1024 * 1024 };
  if (op === 'list') {
    const args = ['issue', 'list'], filters = FILTERS.filter(name => offers('issue list --' + name)), { priority, project } = params;
    check(FILTERS.every(name => params[name] === undefined || filters.includes(name)), 'CLI_UNSUPPORTED');
    const status = params.status === 'open' ? await unfinished(command, extra.states, known) : params.status;
    if (!workspace) args.push('--assignee-id', actorId);
    if (status) args.push('--status', status.join(','));
    if (priority) args.push('--priority', priority);
    if (project) args.push('--project', project);
    args.push('--limit', String(limit), '--offset', String(params.offset));
    if (syntax.fields) args.push('--fields', FIELDS);
    const data = await command(args, roomy);
    const result = page(data, params, await assignees(data));
    // A program that takes the option and does not go by it sends other issues as well.
    check(result.items.every(item => (!status || status.includes(item.status)) && (!priority || item.priority === priority) &&
      (!project || item.projectId === project)), 'CLI_UNSUPPORTED');
    return { ...result, ...(filters.length && { filters }) };
  }
  if (op === 'search') {
    const query = params.query.trim(), all = params.closed && offers('issue search --include-closed');
    const found = await command(['issue', 'search', query, ...(all ? ['--include-closed'] : []), '--limit', String(limit)], roomy);
    const result = { ...page(found, { ...params, query }, await assignees(found)), ...(params.closed && { closed: all }) };
    // Some servers do not look through the keys. `get` takes one, and only the issue with this very key counts.
    const key = item => item.key.toLowerCase() === query.toLowerCase();
    if (result.items.some(key) || !syntax.get || query.length > 80 || !KEY.test(query)) return result;
    const row = await command(['issue', 'get', query], { optionalKey: true });
    if (row !== null) result.items = [...page([row], { ...params, query }).items.filter(key), ...result.items];
    return result;
  }
  const row = await command(['issue', 'get', issueId]);
  const result = { issue: issue(row, params), partial: row.description?.length > 24000 };
  if (op === 'section') {
    const { section } = params;
    const ref = { id: result.issue.id, key: result.issue.key, updated: result.issue.updated };
    if (section === 'projects' || section === 'members') {
      const options = await getChoices(section === 'projects' ? 'project' : 'assignee', members, command, workspaceId);
      const selectedId = section === 'members' ? row.assignee_id : row.project_id;
      return { issue: ref, ...(Number.isSafeInteger(row.revision) && { revision: row.revision }),
        choices: options.slice(0, 400), current: options.find(x => x.id === selectedId)?.name || '', partial: options.length > 400 };
    }
    const spec = reads[section];
    const data = await command([...spec.path, issueId, ...spec.suffix]);
    return { issue: ref, ...sectionRows(section, data, params, await people(['activity', 'runs', 'wakeups'].includes(section))) };
  }
  if (Number.isSafeInteger(row.revision)) result.revision = row.revision;
  if (params.comments === false) {
    if (params.numbersOnly) result.issue.facts = facts(row, {});
    return result;
  }
  const selected = known.workspaces.find(w => (w.id ?? w.ID).toLowerCase() === workspaceId);
  const slug = selected?.slug ?? selected?.Slug;
  if (typeof slug === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,127}$/.test(slug)) result.workspaceSlug = slug;
  if (Array.isArray(row.attachments) && row.attachments.length) result.issue.attachments = row.attachments.length;
  // For the label picker, which needs the IDs. The plain names are among the facts.
  const labelled = labelRows(row.labels, workspaceId);
  if (labelled) result.issue.labels = labelled;
  const directory = await people();
  result.issue.facts = facts(row, directory);
  result.metadata = metadata(row);
  const dependencies = shape(() => shown(extras.dependencyLists(row, params)));
  result.available = Object.keys(reads).filter(key => !['projects', 'projectName'].includes(key));
  // A shortened or redacted title must never become a prefilled write value.
  result.editable = versionTime(result.issue.updated) ? editable.filter(k => {
    if (k === 'title') return row.title === result.issue.title;
    if (k === 'status' || k === 'priority') return !!result.issue[k];
    return true;
  }) : [];
  if (params.split && syntax.comments) {
    const people = {};
    if (uuid(row.project_id) && !row.project_name) people.project_id = row.project_id;
    for (const field of ['creator', 'assignee']) {
      const name = person(row, field, directory).author;
      if (name) result.issue[field] = name;
      if (row[field + '_type'] === 'agent' && uuid(row[field + '_id'])) {
        people[field + '_type'] = 'agent';
        people[field + '_id'] = row[field + '_id'];
      }
    }
    keep({ session, key: result.issue.key, directory, people, dependencies, known });
    return { ...result, deferred: true };
  }
  return fillDiscussion(command, plan, params, directory, row, result, dependencies, known);
}

// The names of agents, read once for all reads that share an account check (`known`).
async function resolveAgents(command, plan, workspaceId, directory, known) {
  if (!known.agents && plan.agentNames) {
    await optional(async () => {
      const data = await command(['agent', 'list']);
      const agents = Array.isArray(data) ? data : data?.agents ?? data?.items;
      if (Array.isArray(agents)) known.agents = names(agents, 'id', workspaceId);
    }, OPTIONAL);
  }
  if (known.agents) directory.agent = known.agents;
}

// The keys of the states of unfinished issues. A board may have states of its own; where its program lists them (`listed`)
// with what each one means, they are read once for all reads that share an account check.
async function unfinished(command, listed, known) {
  if (listed && !known.open) {
    const rows = await optional(() => command(['issue-status', 'list']));
    if (Array.isArray(rows)) known.open = rows.filter(x => !['done', 'closed'].includes(x?.category)).map(x => x?.key).filter(key => typeof key === 'string' && WORD.test(key));
  }
  return known.open?.length ? known.open : OPEN;
}

// Failures that leave an issue without one part of its discussion.
const PARTIAL = [...OPTIONAL, 'BUSY', 'SCOPE_MISMATCH'];

async function optional(read, failures = PARTIAL) {
  try { return await read(); }
  catch (error) {
    if (!failures.includes(error.code)) throw error;
    return undefined;
  }
}

// A part of an answer that is there already, or nothing when it is malformed.
function shape(build) {
  try { return build(); }
  catch (error) {
    if (!PARTIAL.includes(error.code)) throw error;
    return undefined;
  }
}
const shown = lists => ({ blockedBy: lists.blockedBy, blocking: lists.blocking });

// What comes with the discussion, each part only if this CLI offers it.
async function fetchExtras(command, plan, params) {
  const { issueId } = params;
  const read = (path, args) => jsonOutput(plan, path) ? optional(() => command(args)) : undefined;
  const raw = {
    subscribers: await read('issue subscriber list', ['issue', 'subscriber', 'list', issueId]),
    properties: await read('issue property list', ['issue', 'property', 'list', issueId]),
  };
  // Without the names of its options a picked value would show as an ID.
  if (raw.properties !== undefined && extras.wantsOptions(raw.properties, params) && jsonOutput(plan, 'property list')) {
    raw.definitions = await optional(async () => extras.definitionRows(await command(['property', 'list']), params).rows);
  }
  return raw;
}

const wantsAgents = raw => raw.subscribers !== undefined && extras.unnamedAgents(raw.subscribers);

function buildExtras(raw, params, directory) {
  const out = {};
  if (raw.subscribers !== undefined) {
    const found = shape(() => extras.subscriberRows(raw.subscribers, params, directory));
    if (found) out.subscribers = found.rows;
  }
  if (raw.properties !== undefined) {
    const found = shape(() => extras.propertyRows(raw.properties, params, directory, raw.definitions || []));
    if (found) out.properties = found.rows;
  }
  return out;
}

// The comments and what belongs to them. `later`: the body is on screen already, so there is time for the extras as well.
// `dependencies` are those that came with the issue.
async function fillDiscussion(command, plan, params, directory, row, result, dependencies, known, later = false) {
  const { workspaceId, issueId } = params;
  let rows;
  if (plan.capabilities.comments) {
    try {
      const data = await command(['issue', 'comment', 'list', issueId]);
      rows = commentRows(data, params);
      const known = Number.isSafeInteger(data.total) && data.total >= rows.length;
      result.commentCount = known ? data.total : rows.length;
      if ((data.has_more || data.next_cursor) && result.commentCount === rows.length) result.moreComments = true;
      result.partial ||= !!result.moreComments || result.commentCount > rows.length;
    } catch (e) {
      if (!['SCHEMA_UNKNOWN', 'CLI_UNSUPPORTED', 'UNKNOWN', 'TIMEOUT'].includes(e.code)) throw e;
      result.partial = true;
    }
  } else result.partial = true;
  const kids = plan.capabilities.children && await optional(async () => childList(await command(['issue', 'children', issueId])), OPTIONAL) || [];
  const more = later ? await fetchExtras(command, plan, params) : {};
  if (plan.agentNames && (row.creator_type === 'agent' || row.assignee_type === 'agent' ||
      rows?.some(c => c.author_type === 'agent' && !c.author_name && !c.author?.name) || kids.some(k => k.assignee_type === 'agent') ||
      wantsAgents(more))) {
    await resolveAgents(command, plan, workspaceId, directory, known);
  }
  const children = childRows(kids, params, directory);
  if (children.length) result.children = children;
  Object.assign(result, buildExtras(more, params, directory));
  if (dependencies && plan.offers.has('dependencies')) result.dependencies = dependencies;
  for (const field of ['creator', 'assignee']) {
    const name = person(row, field, directory).author;
    if (name) result.issue[field] = name;
  }
  // Some CLIs only tell the ID of the project.
  const projectSpec = plan.extras.reads.projectName;
  if (projectSpec && uuid(row.project_id) && !row.project_name) {
    await optional(async () => {
      const project = await command([...projectSpec.path, row.project_id]);
      check(project?.id === row.project_id && (!project.workspace_id || project.workspace_id === workspaceId), 'SCOPE_MISMATCH');
      const label = project.title ?? project.name;
      if (typeof label === 'string' && label.trim() && !unsafe.test(label)) result.issue.project = text(label, 128);
    }, OPTIONAL);
  }
  if (rows) {
    const budget = 190 * 1024 - Buffer.byteLength(JSON.stringify(result));
    const thread = discussion(rows, directory, budget, params.actorId);
    result.comments = thread.comments;
    result.partial ||= thread.partial;
  }
  return result;
}

// IDs from the page compare equal to the CLI's lowercase records.
function lowered(p) {
  const out = { ...p };
  for (const key of ['issueId', 'commentId', 'parentId', 'project', 'userId', 'blockerId', 'propertyId', 'runId']) {
    if (typeof out[key] === 'string' && uuid(out[key])) out[key] = out[key].toLowerCase();
  }
  for (const key of ['add', 'remove', 'labels']) if (Array.isArray(out[key])) out[key] = out[key].map(id => id.toLowerCase());
  if (out.assignee && typeof out.assignee === 'object') out.assignee = { ...out.assignee, id: out.assignee.id.toLowerCase() };
  return out;
}

// Tests bring a program, a clock and tables of their own. `areas` serves the window's other pages.
function createHandler({ runProgram, inspectProgram = inspect, now = Date.now, enumerateProfiles, features = registry, areas = createAreas({ now }) }) {
  const ops = { ...features.ops, ...areas.ops }, table = methods(ops);
  // `cached` is what the program's help told. `pending` is the second half of a read, for a few seconds: no descriptions,
  // comments or sign-ins are kept.
  let cached, pending;
  // The last account check that passed: who it was for, with which sign-in file, and the lists it read.
  let checked = null;
  const clear = () => {
    clearTimeout(pending?.timer);
    pending = undefined;
  };
  async function run(op, p) {
    validate(op, p, table, ops);
    const feature = Object.hasOwn(ops, op) ? ops[op] : null;
    p = feature?.normalize ? feature.normalize(p) : lowered(p);
    const previous = pending;
    clear();
    if (p.resume) {
      check(previous && previous.handle === p.resume && now() >= previous.at && now() - previous.at < 15000 &&
        [...SCOPE, 'issueId'].every(k => previous.scope[k] === p[k]), 'STALE');
    }
    if (op === 'locate') {
      check(system, 'UNSUPPORTED');
      return { ok: true, sources: await locate(inspectProgram) };
    }
    if (op === 'project') return require('../project/project.cjs').checkProject(p);
    if (op === 'worktree') return require('../project/project.cjs').createWorktree(p);
    const until = now() + 85000;
    const binary = await inspectProgram(p.directory, p.fingerprint);
    const { executable, file, fingerprint } = binary;
    if (op === 'inspect') return { ok: true, file, fingerprint };

    async function execute(args, timeoutMs, maxBytes, online) {
      await binary.verify();
      const timeout = Math.min(timeoutMs, until - now());
      check(timeout > 0, 'TIMEOUT');
      try {
        const result = await runProgram({ executable, args, timeoutMs: timeout, maxBytes, ...online });
        check(Number.isInteger(result.code) && typeof result.stdout === 'string' && typeof result.stderr === 'string');
        if (online?.raw) check(Buffer.byteLength(result.stdout) + Buffer.byteLength(result.stderr) <= maxBytes * 3);
        else check(Buffer.byteLength(result.stdout) <= maxBytes && Buffer.byteLength(result.stderr) <= (online ? 32768 : maxBytes));
        return result;
      } finally {
        await binary.verify();
      }
    }

    if (op === 'cliScan') {
      const scan = await cli.walk(execute, now);
      // Only the switches of the command page. Those of the features come from the stricter discovery, with the directory.
      const online = registry.evaluate(scan.tree).identity;
      const location = system && typeof executable === 'string' && executable.length <= 300 ? system.shown(executable, await system.home()) : '';
      return { ok: true, fingerprint, ...cli.scanResult(scan), ...(location && { location }), ...(binary.installed && { installed: binary.installed }),
        capabilities: { cliScan: true, cliRun: online } };
    }
    const help = async path => {
      const tokens = path.split(' ');
      const parentPath = tokens.slice(0, -1).join(' ');
      const read = async name => {
        const r = await execute([...(name ? name.split(' ') : []), '--help'], limits.page, 256 * 1024);
        check(r.code === 0, 'CLI_UNSUPPORTED');
        const node = cli.pick([r.stdout, r.stderr], name);
        check(node, 'CLI_UNSUPPORTED');
        return node;
      };
      const parent = await read(parentPath);
      const listed = parent.commands.get(tokens.at(-1));
      check(listed, 'CLI_UNSUPPORTED');
      const node = await read(path);
      return { node, info: cli.helpResult(path, node, listed.summary) };
    };
    if (op === 'cliHelp') return { ok: true, ...(await help(p.path)).info };
    if (op === 'areaInfo') return { ok: true, ...await (p.area === undefined ? areas.list(execute, fingerprint) : areas.info(p.area, execute, fingerprint)) };
    let runPlan;
    if (op === 'cliRun') {
      // Looked at again in the help of the verified program: a scan and a word of the page are never the only check.
      const { node, info } = await help(p.path);
      check(info.leaf && info.kind !== 'blocked', 'UNSUPPORTED');
      const argv = cli.runArgs(node, p.args, p.flags);
      check(info.kind === 'read' || p.confirmed === true, 'CONFIRM_REQUIRED');
      const output = node.flags.get('output');
      runPlan = { path: p.path.split(' '), argv, kind: info.kind, now,
        json: !!output && output.kind === 'string' && output.json && !output.inherited };
    }

    // Which commands are looked up in the help first: all of the features' unless an operation names those it needs. An area
    // looks its own up in `prepare`.
    const account = feature?.discovery === 'account';
    const extended = !!feature && !feature.discovery;
    const rows = Array.isArray(feature?.discovery) ? feature.discovery : [];
    const thread = op === 'detail' && !!p.resume;
    const details = extended || thread || (!!feature && !account) || op === 'section' || (op === 'detail' && p.comments !== false);
    if (op === 'probe' || op === 'detect' || cached?.executable !== executable || cached.fingerprint !== fingerprint ||
        now() < cached.at || now() - cached.at >= 86400000) {
      cached = null;
      const plan = await discover(execute, now, op === 'detect', op !== 'probe' && op !== 'detect', details, null, extended, thread, account);
      cached = { executable, fingerprint, plan, at: now() };
    }
    if ((!account && cached.plan.account) || (details && !cached.plan.details) || (extended && !cached.plan.extended) || (thread && !cached.plan.thread) ||
        (!cached.plan.extended && !rows.every(key => cached.plan.rows.includes(key)))) {
      cached.plan = await discover(execute, now, false, true, details, cached.plan, extended, thread, false, rows);
    }
    const { plan } = cached;
    // Only the unfinished ones need the command that lists a board's own states.
    if (op === 'list' && p.status === 'open') {
      cached.states ??= plan.tree.get('').commands.has('issue-status') && !!(await optional(() => help('issue-status list')))?.node.flags.get('output')?.json;
    }
    if (op === 'probe' || op === 'detect') {
      const { version, capabilities, extraCommands, missing, partial } = plan;
      const report = { ok: true, version, capabilities: { ...capabilities }, extraCommands, missing: [...missing], partial };
      if (op === 'detect') {
        const found = await detectAddresses(plan, execute, now, enumerateProfiles);
        report.candidates = found.candidates;
        report.partial ||= found.partial;
      }
      return report;
    }
    const keep = data => {
      const timer = setTimeout(clear, 15000);
      timer.unref?.();
      pending = { data, at: now(), handle: p.split, scope: { ...p }, timer };
    };
    const ready = feature?.prepare ? { ...await feature.prepare(p, execute, fingerprint), read: feature.read } : feature;
    const extra = { run: runPlan, feature: ready, names: features.CAPABILITIES, states: cached.states };
    if (p.resume) return { ok: true, ...await read(op, p, plan, execute, previous.data, keep, extra) };
    // Reads within a minute of a passed check, for the same program, account and workspace, do not repeat it: the runner
    // compares the sign-in file before and after every command, so another account stops them. A write always checks.
    const reading = feature ? !!feature.read : Object.hasOwn(READS, op) && READS[op](p);
    const who = [executable, fingerprint, ...['api', 'profile', 'actorId', 'workspaceId'].map(k => p[k])];
    const at = now();
    const known = reading && checked?.stamp && at >= checked.at && at - checked.at < CHECK_MS &&
      who.every((v, i) => checked.who[i] === v) ? checked : null;
    const passed = found => { checked = Object.assign(found, { who, at }); };
    try {
      return { ok: true, ...await read(op, p, plan, execute, null, keep, { ...extra, known, passed }) };
    } catch (error) {
      checked = null;
      if (!known || PLAIN.includes(error.code)) throw error;
      return { ok: true, ...await read(op, p, plan, execute, null, keep, { ...extra, passed }) };
    }
  }

  return async (method, params) => {
    try {
      check(typeof method === 'string' && method.startsWith('multica/'), 'UNSUPPORTED');
      const op = method.slice('multica/'.length), result = await run(op, params);
      check(Buffer.byteLength(JSON.stringify(result)) <= (op.startsWith('area') ? areas.REPLY : 192 * 1024));
      return result;
    } catch (e) {
      clear();
      if (e?.code === 'CLI_CHANGED') cached = null;
      return { ok: false, error: ERRORS.has(e?.code) ? e.code : 'UNKNOWN',
        ...(e?.code === 'REFUSED' && typeof e.reason === 'string' && e.reason ? { reason: e.reason } : {}) };
    }
  };
}

// One request at a time. Only what follows a search for programs and is local itself waits for it: that may still be
// ending its last command after the page gave it up. Nothing that reaches the board ever waits here.
function serialize(handle) {
  let current = null;
  const local = new Set(['multica/locate', 'multica/inspect', 'multica/project', 'multica/probe']);
  return async (method, params) => {
    const previous = current;
    if (previous && (!previous.scan || !local.has(method))) return { ok: false, error: 'BUSY' };
    const job = {
      scan: !previous && (method === 'multica/locate' || method === 'multica/detect'),
      done: Promise.resolve(previous?.done).then(() => handle(method, params)),
    };
    current = job;
    try { return await job.done; }
    finally { if (current === job) current = null; }
  };
}

module.exports = { createHandler, serialize };
