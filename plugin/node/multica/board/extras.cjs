'use strict';

// What belongs to an issue besides its body and comments: who follows it, what it waits for, its custom properties, and its
// agent runs with their messages and tokens. Rows of an unknown shape are left out rather than guessed.
const { KEY, UNSAFE, unsafe, check, uuid, idOf, object, text, safeName, gone } = require('./records.cjs');
const { propertyValue, privateKey, title, date, time } = require('./sections.cjs');

const TYPES = ['text', 'number', 'select', 'multi_select', 'date', 'checkbox', 'url', 'actor', 'multi_actor'];
const MULTI = ['multi_select', 'multi_actor'];
const LIMITS = { subscribers: 50, dependencies: 30, properties: 40, definitions: 60, options: 50, runs: 20, messages: 200 };
// In bytes, so that the comments fit into the same reply of 192 KiB.
const BYTES = { subscribers: 12 * 1024, dependencies: 24 * 1024, properties: 24 * 1024, definitions: 48 * 1024, messages: 118 * 1024 };

// Whether a field, where it is there, names the expected workspace, issue or run.
function belongs(row, field, expected) {
  return row[field] === undefined || row[field] === null || idOf(row[field]) === expected;
}

// The rows of an answer: a plain list, or the only one in an answer about this workspace and issue.
function envelope(data, keys, scope) {
  if (Array.isArray(data)) return data;
  check(object(data));
  check(belongs(data, 'workspace_id', scope.workspaceId) && (!scope.issueId || belongs(data, 'issue_id', scope.issueId)), 'SCOPE_MISMATCH');
  const found = [...keys, 'items', 'data'].filter(k => Array.isArray(data[k]));
  check(found.length === 1);
  return data[found[0]];
}

function bytes(value) {
  return Buffer.byteLength(JSON.stringify(value));
}

// Drop rows from the end until the list fits its budget.
function fit(rows, budget) {
  while (rows.length && bytes(rows) > budget) rows.pop();
  return rows;
}

const PERSON = { member: 'member', user: 'member', human: 'member', agent: 'agent' };

// Who follows the issue. `present` has everybody seen, shown or not, to check a write.
function subscriberRows(data, scope, directory = {}) {
  const input = envelope(data, ['subscribers'], scope);
  const all = [], present = new Set();
  for (const row of input) {
    if (!object(row) || !belongs(row, 'workspace_id', scope.workspaceId) || !belongs(row, 'issue_id', scope.issueId)) continue;
    const nested = [row.user, row.member, row.agent, row.subscriber].find(object) || {};
    const kind = PERSON[row.user_type] || PERSON[row.subscriber_type] || PERSON[row.type] || PERSON[nested.type];
    const id = idOf(row.user_id ?? row.subscriber_id ?? row.member_id ?? row.agent_id ?? nested.id);
    if (!kind || !id || present.has(kind + ':' + id)) continue;
    present.add(kind + ':' + id);
    const name = directory[kind]?.get(id) || safeName(row.user_name ?? row.name ?? row.display_name ?? nested.name ?? nested.display_name);
    if (name) all.push({ id, kind, name, ...(kind === 'member' && id === scope.actorId ? { me: true } : {}) });
  }
  // The page's follow button goes by the row of the person who is signed in, so that one is never cut off.
  let rows = all.slice(0, LIMITS.subscribers);
  const me = all.find(x => x.me);
  if (me && !rows.includes(me)) rows = [me, ...rows.slice(0, LIMITS.subscribers - 1)];
  return { rows: fit(rows, BYTES.subscribers), present };
}

// Whether names have to come from the list of agents.
function unnamedAgents(data) {
  const input = Array.isArray(data) ? data : object(data) && Array.isArray(data.subscribers) ? data.subscribers :
    object(data) && Array.isArray(data.items) ? data.items : [];
  return input.some(r => object(r) && (r.user_type ?? r.subscriber_type ?? r.type) === 'agent' &&
    !safeName(r.user_name ?? r.name ?? r.display_name ?? r.agent?.name));
}

// One issue of a list. `via` says why the wait is there: `manual`, or missing, for one added by hand, anything else for one
// that follows from the stage or the parent and cannot be removed.
function brief(row, scope) {
  if (!object(row)) return null;
  const id = idOf(row.id), key = row.identifier;
  if (!id || id === scope.issueId || !belongs(row, 'workspace_id', scope.workspaceId) ||
      typeof key !== 'string' || key.length > 80 || !KEY.test(key)) return null;
  const { via } = row;
  try {
    return { id, key, title: text(row.title ?? '', 200), status: text(row.status ?? '', 80),
      ...(typeof via === 'string' && via && via !== 'manual' && { derived: true }) };
  } catch { return null; }
}

function briefs(list, scope) {
  const rows = [], ids = new Set(), derived = new Set();
  for (const item of list) {
    const row = brief(item, scope);
    if (!row || ids.has(row.id)) continue;
    ids.add(row.id);
    if (row.derived) derived.add(row.id);
    if (rows.length < LIMITS.dependencies) rows.push(row);
  }
  return { rows, ids, derived };
}

// Whether an issue came with its lists. A server that knows no dependencies leaves them out.
const hasDependencies = row => object(row) && (Array.isArray(row.blocked_by) || Array.isArray(row.blocking));

// What the issue waits for and what waits for it. `waits`, `blocks` and `derived` have every ID, shown or not, to check a write.
function dependencyLists(row, scope) {
  check(hasDependencies(row));
  const list = rows => briefs(Array.isArray(rows) ? rows : [], scope), blockedBy = list(row.blocked_by), blocking = list(row.blocking);
  const out = { blockedBy: blockedBy.rows, blocking: blocking.rows };
  while (bytes(out) > BYTES.dependencies && (out.blockedBy.length || out.blocking.length)) {
    (out.blockedBy.length >= out.blocking.length ? out.blockedBy : out.blocking).pop();
  }
  return { ...out, waits: blockedBy.ids, blocks: blocking.ids, derived: blockedBy.derived };
}

function optionRows(list) {
  const out = [], seen = new Set();
  if (!Array.isArray(list)) return out;
  for (const option of list) {
    if (!object(option) || gone(option)) continue;
    const id = idOf(option.id), name = safeName(option.name ?? option.label ?? option.value);
    if (!id || !name || seen.has(id)) continue;
    seen.add(id);
    out.push({ id, name });
    if (out.length === LIMITS.options) break;
  }
  return out;
}

const hiddenRow = row => !!(row.private || row.is_private || row.hidden || row.sensitive || row.is_sensitive || privateKey(row.key));

// The custom properties of the workspace without the archived ones. A type the page cannot edit is `other`.
function definitionRows(data, scope) {
  const input = envelope(data, ['properties', 'definitions'], { workspaceId: scope.workspaceId });
  const out = [], seen = new Set();
  let partial = false;
  for (const row of input) {
    if (!object(row)) continue;
    if (row.workspace_id != null) check(idOf(row.workspace_id) === scope.workspaceId, 'SCOPE_MISMATCH');
    const id = idOf(row.id);
    if (!id || seen.has(id) || gone(row) || row.is_archived === true || hiddenRow(row)) continue;
    const name = safeName(row.name ?? row.label ?? row.title);
    if (!name || privateKey(name)) continue;
    if (out.length === LIMITS.definitions) { partial = true; break; }
    seen.add(id);
    const raw = row.type ?? row.property_type ?? row.kind;
    const entry = { id, name, type: TYPES.includes(raw) ? raw : 'other' };
    if (entry.type === 'select' || entry.type === 'multi_select') {
      entry.options = optionRows(row.options ?? row.choices ?? row.config?.options);
    }
    out.push(entry);
  }
  const before = out.length;
  fit(out, BYTES.definitions);
  return { rows: out, partial: partial || out.length < before };
}

function single(value) {
  if (object(value)) value = value.id ?? value.value ?? value.name;
  if (typeof value !== 'string' || !value.trim() || value.length > 200 || unsafe.test(value)) return undefined;
  return uuid(value) ? value.toLowerCase() : value.trim();
}

// A stored value in the form the page edits it: IDs of options or members, a boolean, a number, a day or text. Undefined
// when it is none of them.
function valueOf(raw, type) {
  if (raw === undefined || raw === null) return undefined;
  if (MULTI.includes(type)) {
    const list = Array.isArray(raw) ? raw : [raw];
    if (list.length > 50) return undefined;
    const values = list.map(single);
    return values.every(v => v !== undefined) ? [...new Set(values)] : undefined;
  }
  if (type === 'select' || type === 'actor') return single(raw);
  if (type === 'checkbox') return typeof raw === 'boolean' ? raw : raw === 'true' ? true : raw === 'false' ? false : undefined;
  if (type === 'number') {
    const n = typeof raw === 'number' ? raw : typeof raw === 'string' && /^-?\d{1,15}(?:\.\d{1,15})?$/.test(raw.trim()) ? Number(raw) : NaN;
    return Number.isFinite(n) ? n : undefined;
  }
  if (type === 'date') {
    const day = typeof raw === 'string' && date(raw) ? raw.slice(0, 10) : '';
    return /^\d{4}-\d\d-\d\d$/.test(day) ? day : undefined;
  }
  if (type === 'text' || type === 'url') {
    return typeof raw === 'string' && raw.length <= 500 && !unsafe.test(raw) ? raw : undefined;
  }
  return undefined;
}

// The same value to compare a write with: options by their IDs, lists sorted, nothing as null.
function canonical(value, type, definition) {
  if (value === undefined || value === null) return null;
  const option = v => {
    if (uuid(v)) return v.toLowerCase();
    const named = (definition?.options || []).filter(o => o.name === v);
    return named.length === 1 ? named[0].id : v;
  };
  if (type === 'select') return option(value);
  if (MULTI.includes(type)) {
    const list = (Array.isArray(value) ? value : [value]).map(v => type === 'multi_select' ? option(v) : v).sort();
    return list.length ? list : null;
  }
  if (type === 'text' || type === 'url') return value === '' ? null : value;
  return value;
}

// The words for a value, never an ID.
function displayOf(row, type, value, directory, definition) {
  let shown = propertyValue({ ...row, type }, directory);
  if (shown) return shown;
  const names = list => text([...new Set(list.filter(Boolean))].join(', '), 300);
  const values = value === undefined ? [] : Array.isArray(value) ? value : [value];
  if (type === 'select' || type === 'multi_select') {
    shown = names(values.map(v => definition?.options?.find(o => o.id === v)?.name || (uuid(v) ? '' : safeName(v))));
  } else if (type === 'actor' || type === 'multi_actor') {
    shown = names(values.map(v => directory.member?.get(v) || (uuid(v) ? '' : safeName(v))));
  } else if (type === 'text') shown = title(value ?? '', 300);
  return shown;
}

// The custom properties set on the issue. `values` has each one's value in comparable form, to check a write.
function propertyRows(data, scope, directory = {}, definitions = []) {
  const input = envelope(data, ['properties', 'values', 'property_values'], scope);
  const rows = [], values = new Map();
  for (const row of input) {
    if (!object(row) || hiddenRow(row) || !belongs(row, 'workspace_id', scope.workspaceId) || !belongs(row, 'issue_id', scope.issueId)) continue;
    const nested = [row.property, row.definition].find(object) || {};
    const id = idOf(row.property_id ?? row.definition_id ?? nested.id ?? (Object.hasOwn(row, 'property_id') ? undefined : row.id));
    if (!id || values.has(id)) continue;
    const definition = definitions.find(d => d.id === id);
    const rawType = row.type ?? row.property_type ?? nested.type ?? definition?.type;
    const type = TYPES.includes(rawType) ? rawType : 'other';
    const value = valueOf(row.value ?? row.values, type);
    values.set(id, canonical(value, type, definition));
    const name = safeName(row.name ?? row.property_name ?? nested.name) || definition?.name || '';
    if (!name || privateKey(name) || rows.length === LIMITS.properties) continue;
    const display = displayOf(row, type, value, directory, definition);
    if (value === undefined && !display) continue;
    rows.push({ id, name, type, value: value === undefined ? null : value, display });
  }
  return { rows: fit(rows, BYTES.properties), values };
}

// Whether names of options have to come from the definitions.
function wantsOptions(data, scope) {
  let input;
  try { input = envelope(data, ['properties', 'values', 'property_values'], scope); }
  catch { return false; }
  return input.some(row => object(row) && ['select', 'multi_select'].includes(row.type ?? row.property_type) &&
    !row.display && !row.display_values && [row.value].flat().some(uuid));
}

const STATES = {
  queued: ['queued', 'pending', 'dispatched', 'scheduled', 'waiting', 'created', 'enqueued', 'claimed'],
  running: ['running', 'in_progress', 'started', 'active', 'executing'],
  done: ['done', 'completed', 'complete', 'succeeded', 'success', 'finished'],
  failed: ['failed', 'error', 'errored', 'timeout', 'timed_out', 'crashed'],
  cancelled: ['cancelled', 'canceled', 'aborted', 'interrupted', 'stopped'],
};
function runState(value) {
  const name = typeof value === 'string' ? value.toLowerCase() : '';
  return Object.keys(STATES).find(state => STATES[state].includes(name)) || 'other';
}
const finished = state => ['done', 'failed', 'cancelled'].includes(state);

// Text as an agent or a program wrote it: without terminal codes, invisible marks and credentials, cut to its limit.
function untrusted(value, max) {
  if (typeof value !== 'string') return '';
  const plain = value.replace(/\x1b\[[0-9;?]{0,32}[A-Za-z]|\x1b\][^\x07\x1b]{0,256}(?:\x07|\x1b\\)/g, '').replace(/\r\n?/g, '\n')
    .replace(UNSAFE, ch => ch === '\n' || ch === '\t' ? ch : '');
  return text(plain, max, true);
}

// The runs on the issue, newest first: `rows` as they are shown, `all` of them, `states` by ID to check a write, and
// `squads` with the squad of each run that names one.
function runRows(data, scope, directory = {}) {
  const input = envelope(data, ['runs', 'tasks', 'executions'], scope);
  const all = [], states = new Map(), squads = new Map();
  for (const row of input) {
    check(object(row));
    for (const [field, expected] of [['workspace_id', scope.workspaceId], ['issue_id', scope.issueId]]) {
      if (row[field] != null) check(idOf(row[field]) === expected, 'SCOPE_MISMATCH');
    }
    const id = idOf(row.id ?? row.task_id ?? row.run_id);
    if (!id || states.has(id)) continue;
    const status = runState(row.status ?? row.state);
    states.set(id, status);
    const agentId = idOf(row.agent_id ?? row.agent?.id);
    const out = { id, agent: (agentId && directory.agent?.get(agentId)) || safeName(row.agent_name ?? row.agent?.name) || '', status };
    if (agentId) out.agentId = agentId;
    if (uuid(row.squad_id)) squads.set(id, row.squad_id.toLowerCase());
    const start = time(row.started_at), queued = time(row.created_at ?? row.queued_at ?? row.enqueued_at);
    const end = time(row.completed_at ?? row.finished_at ?? row.ended_at ?? row.cancelled_at ?? row.failed_at);
    if (start || queued) out.started = start || queued;
    if (end) out.finished = end;
    const ms = start && end ? Date.parse(end) - Date.parse(start) : -1;
    if (Number.isSafeInteger(ms) && ms >= 0) out.ms = ms;
    let error = '';
    try { error = untrusted(row.error ?? row.error_message ?? row.failure_reason ?? row.result?.error ?? '', 300); } catch { /* Left out. */ }
    if (error) out.error = error;
    all.push(out);
  }
  const began = run => Date.parse(run.started || '') || -Infinity;
  const rows = all.map((run, i) => [run, i]).sort((a, b) => began(b[0]) - began(a[0]) || a[1] - b[1]).map(([run]) => run);
  return { rows: rows.slice(0, LIMITS.runs), states, all: rows, squads };
}

// The run to repeat so that whoever holds the issue starts again: the latest finished one of that agent, or of that squad
// as far as the runs say which squad they were for. '' when there is none; nobody else's run stands in for it.
function repeatable({ all, squads }, kind, holder) {
  const own = kind === 'agent' ? run => run.agentId === holder :
    squads.size ? run => squads.get(run.id) === holder : () => true;
  return all.find(run => finished(run.status) && own(run))?.id || '';
}

const KINDS = {
  text: ['text', 'assistant', 'message', 'agent_message', 'assistant_message', 'output_text', 'response', 'final', 'reply'],
  tool: ['tool_use', 'tool_call', 'tool', 'function_call', 'command', 'call', 'tool_start'],
  result: ['tool_result', 'result', 'function_result', 'tool_output', 'command_output', 'output', 'tool_end'],
  error: ['error', 'failure', 'failed', 'stderr', 'exception'],
};
const PATHLIKE = /(?:^|[\s"'=:(\[,])(?:~|\.{1,2})?[\\/]\S|^[a-z]:[\\/]|file:\/\//i;
const SECRETLIKE = /\b(?:bearer|token|secret|password|passwd|credentials?|api[-_]?key|private[-_]?key|access[-_]?key|cookie|session)\b|\b(?:sk|pk|rk)-[a-z0-9]|\bgh[pousr]_[a-z0-9]|\bxox[abposr]-|\bAKIA[0-9A-Z]{8}|[a-z\d_+\/=-]{32,}/i;

// A tool call by its name and its plain inputs: nothing that looks like a path, an address, a secret or a token.
function toolLine(row) {
  const input = object(row.input) ? row.input : object(row.arguments) ? row.arguments : object(row.params) ? row.params : {};
  const raw = row.tool ?? row.tool_name ?? row.name ?? input.name;
  const name = typeof raw === 'string' && /^[A-Za-z0-9_.:-]{1,64}$/.test(raw) ? raw : 'tool';
  const parts = [];
  for (const [key, value] of Object.entries(input).slice(0, 12)) {
    if (!/^[a-z][a-z0-9_]{0,31}$/i.test(key) || privateKey(key) || SECRETLIKE.test(key)) continue;
    let shown = '';
    if ((typeof value === 'number' && Number.isFinite(value)) || typeof value === 'boolean') shown = String(value);
    else if (typeof value === 'string') {
      const flat = value.replace(/\s+/g, ' ').trim();
      if (flat && flat.length <= 160 && !PATHLIKE.test(flat) && !SECRETLIKE.test(flat) && !/[a-z][a-z\d+.-]*:\/\/|@/i.test(flat) &&
          !unsafe.test(flat)) shown = flat;
    }
    if (shown) parts.push(key + '=' + shown);
  }
  return name + (parts.length ? ' · ' + parts.join(', ') : '');
}

// Message content may be a string, a list of blocks or a small record.
function flatten(value, depth = 0) {
  if (typeof value === 'string') return value;
  if (Array.isArray(value)) return value.slice(0, 20).map(v => flatten(v, depth + 1)).filter(Boolean).join('\n');
  if (!object(value) || depth > 2) return '';
  for (const key of ['text', 'content', 'output', 'stdout', 'message', 'result']) {
    if (value[key] !== undefined) return flatten(value[key], depth + 1);
  }
  return Object.entries(value).filter(([k, v]) => !privateKey(k) && ['string', 'number', 'boolean'].includes(typeof v))
    .slice(0, 12).map(([k, v]) => k + ': ' + v).join('\n');
}

// The messages of one run after `since`, oldest first. `more`: the next read can go on from the last `seq`.
function messageRows(data, scope, runId, since) {
  const input = envelope(data, ['messages', 'events'], scope);
  if (object(data)) check(belongs(data, 'task_id', runId) && belongs(data, 'run_id', runId), 'SCOPE_MISMATCH');
  const rows = input.map((row, index) => {
    check(object(row));
    for (const [field, expected] of [['task_id', runId], ['run_id', runId], ['issue_id', scope.issueId], ['workspace_id', scope.workspaceId]]) {
      if (row[field] != null) check(idOf(row[field]) === expected, 'SCOPE_MISMATCH');
    }
    const seq = [row.seq, row.sequence].find(n => Number.isSafeInteger(n) && n >= 0);
    return { row, seq, index };
  });
  // Without sequence numbers, positions stand in for them.
  const numbered = rows.every(r => r.seq !== undefined);
  for (const r of rows) if (!numbered) r.seq = r.index + 1;
  rows.sort((a, b) => a.seq - b.seq || a.index - b.index);
  const messages = [];
  let size = 2, more = false;
  for (const { row, seq } of rows) {
    if (since !== undefined && seq <= since) continue;
    if (messages.length === LIMITS.messages) { more = true; break; }
    const type = String(row.type ?? row.kind ?? row.event ?? row.role ?? '').toLowerCase();
    const kind = Object.keys(KINDS).find(k => KINDS[k].includes(type)) || 'other';
    let line = '';
    try {
      line = kind === 'tool' ? toolLine(row) : untrusted(flatten(kind === 'result' ? row.output ?? row.content ?? row.result ?? row.text :
        kind === 'error' ? row.error ?? row.content ?? row.message ?? row.output : row.content ?? row.text ?? row.message), 4000);
    } catch { line = ''; }
    if (!line) continue;
    const entry = { seq, kind, text: line };
    const at = time(row.created_at ?? row.timestamp ?? row.at);
    if (at) entry.at = at;
    size += bytes(entry) + 1;
    if (size > BYTES.messages) { more = true; break; }
    messages.push(entry);
  }
  return { messages, more };
}

const USAGE = {
  input: ['input_tokens', 'input', 'prompt_tokens', 'total_input_tokens', 'inputTokens'],
  output: ['output_tokens', 'output', 'completion_tokens', 'total_output_tokens', 'outputTokens'],
  cacheRead: ['cache_read_tokens', 'cache_read_input_tokens', 'cacheRead', 'cache_read', 'total_cache_read_tokens', 'inputCacheRead'],
  total: ['total_tokens', 'tokens', 'total'],
  cost: ['cost_usd', 'cost', 'total_cost', 'total_cost_usd', 'costUsd'],
};
const amount = (row, names) => names.map(n => row[n]).find(v => typeof v === 'number' && Number.isFinite(v) && v >= 0);

// The tokens of all runs: one total, or the sum of rows by model or by run.
function usageOf(data, scope) {
  let rows;
  if (Array.isArray(data)) rows = data;
  else {
    check(object(data));
    check(belongs(data, 'workspace_id', scope.workspaceId) && belongs(data, 'issue_id', scope.issueId), 'SCOPE_MISMATCH');
    const own = Object.values(USAGE).some(names => amount(data, names) !== undefined);
    const inner = [data.usage, data.totals, data.total, data.summary].find(object);
    const list = ['by_model', 'models', 'items', 'tasks', 'runs'].map(k => data[k]).find(Array.isArray);
    rows = own ? [data] : inner ? [inner] : list;
  }
  check(Array.isArray(rows) && rows.length <= 10000);
  const out = {};
  for (const [field, names] of Object.entries(USAGE)) {
    let sum, seen = false;
    for (const row of rows) {
      const value = object(row) ? amount(row, names) : undefined;
      if (value === undefined) continue;
      sum = (sum || 0) + value;
      seen = true;
    }
    if (!seen) continue;
    if (field === 'cost') {
      if (sum < 1e9) out.cost = Math.round(sum * 1e6) / 1e6;
    } else if (Number.isSafeInteger(Math.round(sum))) out[field] = Math.round(sum);
  }
  if (out.total === undefined && (out.input !== undefined || out.output !== undefined)) out.total = (out.input || 0) + (out.output || 0);
  return out;
}

module.exports = { MULTI, subscriberRows, unnamedAgents, dependencyLists, hasDependencies, definitionRows, propertyRows, wantsOptions, runRows,
  finished, repeatable, messageRows, usageOf, untrusted };
