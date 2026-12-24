'use strict';

// Records and lines of text from the CLI, checked before anything uses them. The other modules build on this one.
const PAGE = 20;
const uuid = x => typeof x === 'string' && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(x);
// An ID the way IDs are compared, '' for anything else.
const idOf = value => uuid(value) ? value.toLowerCase() : '';
// The key of an issue, such as LAB-21.
const KEY = /^[A-Za-z0-9][A-Za-z0-9_-]{0,62}-[0-9]+$/;
const object = x => x !== null && typeof x === 'object' && !Array.isArray(x);
const unsafe = /[\p{Cc}\p{Cs}\u061c\u200e\u200f\u2028-\u202e\u2066-\u2069]/u;
const UNSAFE = new RegExp(unsafe.source, 'gu');
const SGR = /\x1b\[[0-9;]{0,32}m/g;
const INVALID = /[\x00-\x08\x0b-\x1f\x7f-\x9f\u061c\u200e\u200f\u2028-\u202e\u2066-\u2069]/;

function check(value, code = 'SCHEMA_UNKNOWN') {
  if (!value) throw Object.assign(new Error(), { code });
}

// A line without its colours, or null when they stand inside a word: taken out there, they could make a command or a flag.
function unstyle(line) {
  if (/[A-Za-z0-9_-](?:\x1b\[[0-9;]{0,32}m)+[A-Za-z0-9_-]/.test(line)) return null;
  const plain = line.replace(SGR, '');
  return INVALID.test(plain) ? null : plain;
}

// The time of the last update as the CLI writes it, which an edit names.
function versionTime(value) {
  return typeof value === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,9})?(?:Z|[+-]\d\d:\d\d)$/.test(value) &&
    Number.isFinite(Date.parse(value));
}

function origin(value) {
  if (typeof value !== 'string' || value.length > 280 || !/^https:\/\/[a-z0-9.-]+(?::\d+)?\/?$/i.test(value)) return '';
  try {
    const url = new URL(value);
    if (url.port === '0') return '';
    if (url.hostname.endsWith('.') || url.hostname.includes('..')) return '';
    return url.origin;
  } catch { return ''; }
}

// `auth status` has to name the server of the connection, one user and one token, and nothing that speaks against them.
function authStatus({ stdout, stderr }, api) {
  const lines = [stdout, stderr].flatMap(stream => stream.split(/\r?\n/).map(unstyle));
  const markers = new Set();
  for (const line of lines) {
    check(line !== null, 'AUTH_REQUIRED');
    const row = line.trim().replace(/^(?:[✓✔•-]\s*)/, '');
    check(!/\b(?:expired|unauthorized|invalid[_ ]token|not logged in|not authenticated|authentication failed)\b/i.test(row), 'AUTH_REQUIRED');
    check(!/^(?:task|agent|squad)(?:\s+id)?\s*:/i.test(row), 'AUTH_REQUIRED');
    const server = /^(?:server|api)(?: url)?\s*:\s*(\S+)(?:\s+\([^()]*\))?$/i.exec(row);
    if (/^(?:server|api)(?: url)?\s*:/i.test(row)) {
      check(server && origin(server[1]) === api, 'ROUTE_UNVERIFIED');
      markers.add('server');
    }
    if (/^user:\s*\S/i.test(row)) {
      check(!markers.has('user'), 'AUTH_REQUIRED');
      markers.add('user');
    }
    if (/^token:\s*\S/i.test(row)) {
      check(!markers.has('token') && !/^token:\s*(?:-|none|missing|invalid|unset|null|not set)(?:\s|$)/i.test(row), 'AUTH_REQUIRED');
      markers.add('token');
    }
  }
  check(markers.has('server'), 'ROUTE_UNVERIFIED');
  check(markers.size === 3, 'AUTH_REQUIRED');
}

// The board's own reason for turning a request down, as the CLI introduces it: a rule the request breaks, a conflict with
// what is stored, or an oversized request. '' when it gives none.
const refusalOf = output => /\b(?:Invalid request|Request conflict|Request too large):\s*([^\n]{1,300})/i.exec(output)?.[1] || '';

// One line of plain words for the page, without ids, links or addresses.
function plainWords(line) {
  const words = line.replace(UNSAFE, ' ')
    .replace(/https?:\/\/\S+|\S+@\S+|\b[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}\b|(?:~|\.{0,2})\/\S+/gi, '…').replace(/\s+/g, ' ').trim();
  return Array.from(words).slice(0, 160).join('');
}

// The number in the key of an issue, such as LAB-401, is not an HTTP status.
const withoutKeys = output => output.replace(/\b[A-Za-z0-9][A-Za-z0-9_-]{0,62}-[0-9]+\b/g, ' ');

// JSON.parse silently lets a second key of the same name win, so an ID could be another than it seems. The text is looked
// through for that, with escapes in names read, and for its size.
function decode(source) {
  let data;
  try { data = JSON.parse(source); }
  catch { check(false); }
  const stack = [];
  for (let i = 0; i < source.length; i++) {
    const char = source[i];
    if (char === '{' || char === '[') {
      check(stack.length < 32);
      stack.push(char === '{' ? { keys: new Set() } : { size: 1 });
    } else if (char === '}' || char === ']') stack.pop();
    else if (char === ',' && !stack.at(-1)?.keys) check(++stack.at(-1).size <= 10000);
    else if (char === '"') {
      const start = i;
      while (source[++i] !== '"') if (source[i] === '\\') i++;
      let end = i + 1;
      while (end < source.length && /\s/.test(source[end])) end++;
      if (source[end] !== ':') continue;
      const keys = stack.at(-1).keys;
      check(i - start <= 512 && keys.size < 512);
      const key = JSON.parse(source.slice(start, i + 1));
      check(!keys.has(key));
      keys.add(key);
    }
  }
  return data;
}

const cut = (text, max) => text.length <= max ? text : text.slice(0, max - 1).replace(/[\ud800-\udbff]$/, '') + '…';

function text(value, max, multiline = false) {
  check(typeof value === 'string');
  const cleaned = value.trim().replace(/\r\n?/g, '\n');
  check(!unsafe.test(multiline ? cleaned.replace(/[\n\t]/g, ' ') : cleaned));
  const scrubbed = cleaned
    .replace(/(https?:\/\/)[^\s/?#@]+@/gi, '$1…@')
    .replace(/\bbearer[ \t]+\S+|\b(?:password|api[-_]?key|token|secret)[ \t]*[:=][ \t]*\S+/gi, '…');
  return cut(scrubbed, max);
}

function display(name, id) {
  const label = text(name ?? '', 85);
  if (!label || /@|[a-z]:[\\/]|[~/\\]\/|(?:^|\s)[~/\\]/i.test(label)) return id.slice(-8);
  return label + ' · ' + id.slice(-8);
}

function human(row) {
  check(!row.agent_id && !row.task_id && !row.squad_id && !row.is_bot && !row.is_agent, 'ACTOR_CHANGED');
  for (const field of ['type', 'actor_type', 'user_type', 'member_type']) {
    if (row[field] != null) check(['user', 'member', 'human'].includes(row[field]), 'ACTOR_CHANGED');
  }
  check(!['agent', 'squad', 'bot', 'task'].includes(row.role), 'ACTOR_CHANGED');
  check(!['inactive', 'disabled', 'suspended', 'removed', 'pending'].includes(row.status), 'ACTOR_CHANGED');
  check(row.active !== false && !row.disabled && !row.deleted_at && !row.disabled_at, 'ACTOR_CHANGED');
}

function account(row, expected) {
  check(object(row) && uuid(row.id));
  human(row);
  const actorId = row.id.toLowerCase();
  check(!expected || actorId === expected, 'ACTOR_CHANGED');
  return { actorId, user: display(row.name, actorId) };
}

function workspaces(rows, selected) {
  check(Array.isArray(rows) && rows.length <= 256);
  const seen = new Set();
  const out = rows.map(row => {
    check(object(row) && !(('id' in row) && ('ID' in row)) && !(('name' in row) && ('Name' in row)));
    const value = row.id ?? row.ID;
    check(uuid(value));
    const id = value.toLowerCase();
    check(!seen.has(id));
    seen.add(id);
    return { id, name: display(row.name ?? row.Name, id) };
  });
  check(!selected || seen.has(selected), 'SCOPE_MISMATCH');
  return out;
}

function membership(rows, { actorId, workspaceId }) {
  check(Array.isArray(rows));
  const matches = rows.filter(row => {
    check(object(row) && uuid(row.user_id));
    if (row.workspace_id !== undefined) check(row.workspace_id === workspaceId, 'SCOPE_MISMATCH');
    return row.user_id.toLowerCase() === actorId;
  });
  check(matches.length === 1, 'SCOPE_MISMATCH');
  human(matches[0]);
}

// A member is the assignee under the ID of the person, never under that of the membership or by name.
function issue(row, { workspaceId, actorId, issueId }) {
  check(object(row) && uuid(row.id) && uuid(row.workspace_id));
  const id = row.id.toLowerCase();
  check(row.workspace_id.toLowerCase() === workspaceId && (!issueId || id === issueId), 'SCOPE_MISMATCH');
  const key = row.identifier;
  check(typeof key === 'string' && key.length <= 80 && KEY.test(key));
  if (row.number !== undefined) check(Number.isSafeInteger(row.number) && row.number === Number(key.split('-').at(-1)));
  if (row.assignee_id != null || row.assignee_type != null) {
    check(uuid(row.assignee_id) && typeof row.assignee_type === 'string');
  }
  const mine = row.assignee_type === 'member' && row.assignee_id.toLowerCase() === actorId;
  const title = text(row.title, 512), status = text(row.status ?? '', 80);
  check(title);
  const priority = Number.isSafeInteger(row.priority) ? String(row.priority) : text(row.priority ?? '', 40);
  const project = text(row.project_name ?? '', 128) || (uuid(row.project_id) ? row.project_id.slice(-8) : '');
  const out = { id, key, title, status, priority, project, mine };
  if (uuid(row.project_id)) out.projectId = row.project_id.toLowerCase();
  if (row.updated_at != null) out.updated = text(row.updated_at, 48);
  if (issueId) {
    if (row.creator_type === 'member' && uuid(row.creator_id) && row.creator_id.toLowerCase() === actorId) out.made = true;
    out.body = text(row.description ?? '', 24000, true);
    // A credential or the end was left out: saving what is shown would overwrite that.
    if (out.body !== (row.description ?? '').trim().replace(/\r\n?/g, '\n')) out.bodyHidden = true;
  }
  return out;
}

function items(data, name) {
  if (Array.isArray(data)) return data;
  check(object(data) && ('items' in data) !== (name in data));
  const rows = data.items ?? data[name];
  check(Array.isArray(rows));
  return rows;
}

// Sub-issues, at most 50: { stages: [{ issues }], unstaged: [...] } or a plain list.
function childList(data) {
  const rows = [];
  const take = list => { if (Array.isArray(list)) for (const r of list) if (rows.length < 50 && object(r)) rows.push(r); };
  if (Array.isArray(data)) take(data);
  else if (object(data)) {
    if (Array.isArray(data.stages)) for (const stage of data.stages) take(Array.isArray(stage) ? stage : stage?.issues ?? stage?.items);
    take(data.unstaged);
    take(data.issues ?? data.items);
  }
  return rows;
}

function childRows(rows, scope, directory) {
  const seen = new Set();
  return rows.flatMap(row => {
    let item;
    try { item = issue(row, { workspaceId: scope.workspaceId, actorId: scope.actorId }); } catch { return []; }
    if (item.id === scope.issueId || seen.has(item.id)) return [];
    seen.add(item.id);
    const out = { id: item.id, key: item.key, title: item.title, status: item.status };
    const { author, kind } = person(row, 'assignee', directory);
    if (author) out.assignee = author;
    if (['member', 'agent', 'squad'].includes(kind)) out.assigneeKind = kind;
    return [out];
  });
}

// Whether a row found for the key of an issue is about it: that issue, or one with the key in its texts. For the key of
// another tracker the program also finds the issue here that happens to have the same number.
const KEYED = /^[A-Za-z0-9][\w-]{0,62}-(\d+)$/;
function about(row, item, query) {
  const number = KEYED.exec(query)?.[1], key = query.toLowerCase();
  return !number || item.key.toLowerCase() === key || Number(item.key.split('-').at(-1)) !== Number(number) ||
    [row.title, row.description, row.matched_snippet, row.matched_description_snippet, row.matched_comment_snippet]
      .some(said => typeof said === 'string' && said.toLowerCase().includes(key));
}

// One page of a list or a search. `directory` names the assignees, `scope.limit` is how many rows were asked for, and the
// answer has a `total` when more exist than were read and the program says how many.
function page(data, scope, directory = null) {
  const most = scope.limit || PAGE, rows = items(data, 'issues');
  check(rows.length <= most);
  const seen = new Set(), result = [];
  for (const row of rows) {
    const item = issue(row, scope);
    if (directory && (row.assignee_id != null || row.assignee != null)) {
      const { author, kind } = person(row, 'assignee', directory);
      if (author) item.assignee = author;
      if (['member', 'agent', 'squad'].includes(kind)) item.assigneeKind = kind;
    }
    if (scope.offset !== undefined && scope.scope !== 'workspace') check(item.mine, 'NOT_MINE');
    if (seen.has(item.id)) continue;
    seen.add(item.id);
    if (scope.query && !about(row, item, scope.query)) continue;
    result.push(item);
  }
  if (scope.query) {
    const complete = data.has_more === false || (Number.isSafeInteger(data.total) && data.total === rows.length);
    const truncated = data.has_more === true || !!data.next_cursor || data.total > rows.length || (!complete && rows.length === most);
    return { items: result, ...(truncated && { truncated: true }), ...(Number.isSafeInteger(data.total) && data.total > rows.length && { total: data.total }) };
  }
  const hasMore = Array.isArray(data) ? rows.length === most : data.has_more;
  const nextOffset = scope.offset + rows.length;
  check(typeof hasMore === 'boolean' && (!hasMore || (rows.length && nextOffset <= 1000000)));
  if (!Array.isArray(data)) {
    check(!('cursor' in data || 'next_cursor' in data));
    if ('offset' in data) check(data.offset === scope.offset);
    if ('next_offset' in data && hasMore) check(data.next_offset === nextOffset);
    if ('limit' in data) check(Number.isSafeInteger(data.limit) && data.limit > 0 && data.limit <= most && data.limit >= rows.length);
    // A server that could not count gives the number of rows it sent. Then the page decides: after a full one more may
    // follow, and an empty one is the end whatever the total is.
    if ('total' in data) check(Number.isSafeInteger(data.total) && data.total >= rows.length && (hasMore === (data.total > nextOffset) ||
      (hasMore ? rows.length === (data.limit ?? most) : !rows.length)));
  }
  return { items: result, hasMore, nextOffset, ...(hasMore && data.total > nextOffset && { total: data.total }) };
}

// A name as it may be shown: no address, no path, no ID.
function safeName(value) {
  if (typeof value !== 'string' || /@|[\\/]|[\r\n]/.test(value) || unsafe.test(value) || uuid(value)) return '';
  return text(value, 96);
}

function names(rows, field, workspaceId) {
  const map = new Map();
  for (const row of rows) {
    if (!object(row) || !uuid(row[field])) continue;
    if (row.workspace_id !== undefined) check(row.workspace_id === workspaceId, 'SCOPE_MISMATCH');
    const id = row[field].toLowerCase();
    const label = safeName(row.name) || safeName(row.display_name) || safeName(row.user?.name);
    map.set(id, map.has(id) && map.get(id) !== label ? '' : label);
  }
  return map;
}

const memberType = type => ['member', 'user', 'human'].includes(type);

function person(row, field, directory) {
  const nested = row[field];
  const id = row[field + '_id'] ?? nested?.id;
  const type = row[field + '_type'] ?? nested?.type;
  const kind = memberType(type) ? 'member' :
    ['agent', 'squad', 'system'].includes(type) ? type : '';
  const key = idOf(id);
  const resolved = directory[kind]?.get(key) || safeName(row[field + '_name']) ||
    safeName(nested?.name) || safeName(nested?.display_name) || safeName(nested);
  return { author: resolved, ...(kind && { kind }), ...(!resolved && key && { ref: key.slice(-8) }) };
}

function commentRows(data, { issueId, workspaceId }) {
  const rows = items(data, 'comments');
  for (const row of rows) {
    check(object(row) && uuid(row.issue_id));
    check(row.issue_id.toLowerCase() === issueId, 'SCOPE_MISMATCH');
    if (row.workspace_id !== undefined) check(row.workspace_id === workspaceId, 'SCOPE_MISMATCH');
  }
  return rows;
}

const FOLDED = ['folded_reply_count', 'omitted_reply_count', 'folded_count', 'dropped_reply_count', 'hidden_reply_count'];

function threadFields(row, actorId) {
  const out = {};
  if (uuid(row.id)) out.id = row.id.toLowerCase();
  out.parentId = idOf(row.parent_id) || null;
  out.resolved = !!(row.resolved_at || row.resolved === true);
  out.mine = !!actorId && uuid(row.author_id) && row.author_id.toLowerCase() === actorId && memberType(row.author_type);
  const folded = FOLDED.map(key => row[key]).find(n => Number.isSafeInteger(n) && n > 0 && n <= 100000);
  if (folded) out.folded = folded;
  return out;
}

function discussion(rows, directory, budget, actorId = '') {
  const authors = new Map();
  for (const row of rows) {
    if (uuid(row.id)) authors.set(row.id, authors.has(row.id) ? null : person(row, 'author', directory));
  }
  const ordered = rows.every(row => typeof row.created_at === 'string' && Number.isFinite(Date.parse(row.created_at)))
    ? [...rows].sort((a,b) => Date.parse(a.created_at) - Date.parse(b.created_at)) : rows;
  let partial = false;
  const comments = [];
  for (const row of ordered.slice(-100).reverse()) {
    const raw = row.content ?? row.body ?? '';
    const entry = { ...threadFields(row, actorId), ...person(row, 'author', directory), body: '' };
    try { entry.body = text(raw, 12000, true); }
    catch (error) {
      if (error.code !== 'SCHEMA_UNKNOWN') throw error;
      entry.truncated = true;
    }
    if (typeof row.created_at === 'string' && Number.isFinite(Date.parse(row.created_at))) {
      entry.created = new Date(row.created_at).toISOString();
    }
    const parent = authors.get(row.parent_id);
    if (parent?.author) entry.replyTo = parent.author;
    if (Array.isArray(row.attachments) && row.attachments.length) entry.attachments = row.attachments.length;
    if (raw.length > 12000 || row.truncated || row.content_truncated) entry.truncated = true;
    if (entry.truncated || row.folded_reply_count || row.omitted_reply_count) partial = true;
    budget -= Buffer.byteLength(JSON.stringify(entry)) + 1;
    if (budget < 0) break;
    comments.push(entry);
  }
  return { comments: comments.reverse(), partial: partial || comments.length !== rows.length };
}

// The rows of an answer: a plain list, or the one under `key` of an answer that may name its workspace.
function listOf(data, key, workspaceId) {
  const rows = Array.isArray(data) ? data : object(data) ? data[key] ?? data.items : null;
  check(Array.isArray(rows));
  if (object(data) && data.workspace_id !== undefined) {
    check(typeof data.workspace_id === 'string' && data.workspace_id.toLowerCase() === workspaceId, 'SCOPE_MISMATCH');
  }
  return rows;
}

const gone = row => !!(row.archived_at || row.deleted_at || row.disabled_at || row.disabled || row.archived === true ||
  ['archived', 'removed', 'deleted', 'disabled', 'inactive', 'suspended', 'pending'].includes(row.status));
const color = value => typeof value === 'string' && /^#(?:[0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(value) ? value.toLowerCase() : '';

// The active entries of a list, for pickers and mentions.
function directoryRows(kind, data, { workspaceId, actorId }) {
  const rows = listOf(data, { member: 'members', agent: 'agents', squad: 'squads', label: 'labels', project: 'projects' }[kind], workspaceId);
  const out = [], seen = new Set();
  for (const row of rows) {
    if (!object(row)) continue;
    if (row.workspace_id !== undefined) check(typeof row.workspace_id === 'string' && row.workspace_id.toLowerCase() === workspaceId, 'SCOPE_MISMATCH');
    const raw = kind === 'member' ? row.user_id : row.id;
    if (!uuid(raw) || gone(row)) continue;
    if (kind === 'member') {
      try { human(row); } catch { continue; }
    }
    const id = raw.toLowerCase();
    const name = kind === 'project' ? safeName(row.title) || safeName(row.name) :
      safeName(row.name) || safeName(row.display_name) || (kind === 'member' ? safeName(row.user?.name) : '');
    if (!name || seen.has(id)) continue;
    seen.add(id);
    const entry = { id, name };
    if (kind === 'member' && id === actorId) entry.me = true;
    if (kind === 'squad' && Number.isSafeInteger(row.member_count) && row.member_count >= 0) entry.count = row.member_count;
    if (kind === 'label') entry.color = color(row.color);
    out.push(entry);
  }
  return out;
}

// The labels of an issue, undefined where the CLI only gives their names.
function labelRows(value, workspaceId) {
  if (!Array.isArray(value)) return undefined;
  const out = [];
  for (const row of value.slice(0, 50)) {
    if (!object(row) || !uuid(row.id)) return undefined;
    if (row.workspace_id !== undefined) check(typeof row.workspace_id === 'string' && row.workspace_id.toLowerCase() === workspaceId, 'SCOPE_MISMATCH');
    const name = safeName(row.name);
    if (name) out.push({ id: row.id.toLowerCase(), name, color: color(row.color) });
  }
  return out;
}

// The mentions in a text: [@Name](mention://member|agent|squad/<uuid>), [@…](mention://all/all) and
// [KEY](mention://issue/<uuid>). Any other use of that scheme is refused.
const MENTION = /\[((?:\\.|[^\]\\\n]){1,200})\]\(mention:\/\/([a-z]{1,16})\/([^()\s]{1,64})\)/gi;
function mentionLinks(body) {
  const links = [];
  const rest = body.replace(MENTION, (all, label, kind, id) => {
    const type = kind.toLowerCase();
    const valid = type === 'all' ? id.toLowerCase() === 'all' : ['member', 'agent', 'squad', 'issue'].includes(type) && uuid(id);
    check(valid && links.length < 50, 'INVALID_PARAMS');
    links.push({ kind: type, id: id.toLowerCase(), label: label.replace(/\\([\\\[\]])/g, '$1') });
    return ' ';
  });
  check(!/mention:/i.test(rest), 'INVALID_PARAMS');
  return links;
}

module.exports = { PAGE, KEY, SGR, INVALID, UNSAFE, unsafe, check, uuid, idOf, object, cut, origin, unstyle, versionTime, authStatus, refusalOf, plainWords,
  withoutKeys, decode, account, workspaces, membership, issue, page, items, childList, childRows, names, person, commentRows, discussion, text, safeName,
  directoryRows, labelRows, listOf, mentionLinks, memberType, gone, color };
