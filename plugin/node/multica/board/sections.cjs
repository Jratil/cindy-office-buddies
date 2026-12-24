'use strict';

// The facts of an issue and the rows of its sections, cut down to what may be shown: no IDs, no addresses, nothing private.
const { check, uuid, object, person, unsafe, text } = require('./records.cjs');

const compact = fields => Object.fromEntries(Object.entries(fields).filter(([, v]) => v !== '' && v != null));
const hidden = /(?:^|[^a-z])(?:id|ids|uuid|metadata|credentials?|auth(?:orization)?|token|secret|password|passwd|(?:api|access|private)[-_ ]?key|private|cookie|session|logs?|payload|prompt|path|url|email|phone)(?:[^a-z]|$)|密钥|密码|令牌|凭据|私有|内部标识|路径|邮箱|手机号/i;
const privateKey = key => typeof key === 'string' && (key.startsWith('_') || hidden.test(key.replace(/([a-z])([A-Z])/g, '$1 $2')));
const opaque = /[\\@]|\b[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}\b|\b[a-z\d_-]{28,}\b|\b\d{10,}\b|\bbearer\s+|(?:password|token|key|secret)\s*[:=]/i;

function label(value, max = 64) {
  if (typeof value !== 'string' || value.includes('/') || unsafe.test(value) || opaque.test(value)) return '';
  return text(value, max);
}

// Titles often have a slash between words, so only paths and addresses are taken out of them.
function title(value, max) {
  if (typeof value !== 'string' || unsafe.test(value)) return '';
  const clean = value.replace(/(?:[a-z][a-z\d+.-]{0,31}:\/\/|[a-z]:[\\/]|(?:^|[\s"'(\[（【：])(?:~|\.\.?)?[\\/])[^\s，。；）】]+/gi, ' …');
  if (opaque.test(clean) || !clean.replace(/[…\s]/g, '')) return '';
  return text(clean, max);
}

function named(value, max) {
  return label(object(value) ? value.name ?? value.display_name ?? value.label ?? value.text : value, max);
}

function scalar(value, max) {
  return typeof value === 'boolean' || Number.isFinite(value) ? label(String(value), max) : named(value, max);
}

function date(value) {
  if (typeof value !== 'string' || value.length > 64 ||
      !/^\d{4}-\d\d-\d\d(?:T\d\d:\d\d(?::\d\d(?:\.\d+)?)?(?:Z|[+-]\d\d:\d\d))?$/.test(value)) return '';
  return Number.isFinite(Date.parse(value)) ? value : '';
}

// The same moment as an ISO string.
const time = value => date(value) ? new Date(value).toISOString() : '';

function reference(value) {
  const identifier = object(value) ? value.identifier : value;
  const key = typeof identifier === 'string' && /^[A-Za-z0-9][A-Za-z0-9_-]{0,62}-\d{1,12}$/.test(identifier) ? identifier : '';
  const name = object(value) ? title(value.title, 120) : '';
  return text([key, name].filter(Boolean).join(' · '), 120);
}

function list(values, project) {
  if (!Array.isArray(values)) return [];
  return [...new Set(values.map(x => project(x)).filter(Boolean))].slice(0, 20);
}

function who(row, key, directory) {
  const { author, kind } = person(row, key, directory);
  return compact({ actor: label(author, 96), kind });
}

function propertyValue(row, directory) {
  const type = row.type ?? row.property_type;
  if (typeof type === 'string' && hidden.test(type)) return '';
  const display = named(row.display, 300);
  if (display) return display;
  const values = row.display_values;
  const raw = Array.isArray(row.value) ? row.value : [row.value];
  const formatted = Array.isArray(values) ? values : Array.isArray(row.display) ? row.display : object(values) ?
    raw.filter(uuid).map(id => Object.hasOwn(values, id) ? values[id] : null) : [];
  const names = list(formatted, x => named(x, 300));
  if (names.length) return text(names.join(', '), 300);
  const parts = list(raw, value => {
    if (uuid(value)) return who({ entry_type: type, entry_id: value }, 'entry', directory).actor;
    if (['member', 'user', 'agent', 'squad', 'reference'].includes(type) && !object(value)) return '';
    if (object(values) && !object(value)) return '';
    return scalar(value, 300);
  });
  return text(parts.join(', '), 300);
}

function property(row, directory) {
  if (!object(row) || row.private || row.is_private || row.hidden || row.sensitive || row.is_sensitive) return null;
  if (privateKey(row.key)) return null;
  const name = label(row.name ?? row.property_name, 120);
  if (!name || privateKey(name)) return null;
  const value = propertyValue(row, directory);
  return value ? { name, value } : null;
}

// The issue's numbers in other systems. The ID of the binding itself is none.
function externalReferences(row) {
  const out = [];
  const decimal = v => Number.isSafeInteger(v) && v >= 0 ? String(v) : typeof v === 'string' ? v : '';
  for (const list of [row.external_bindings, row.issue_bindings, row.bindings]) {
    if (!Array.isArray(list)) continue;
    for (const item of list.slice(0, 40)) {
      if (!object(item) || item.hidden || item.private || item.is_private || item.sensitive || item.is_sensitive ||
          (item.workspace_id != null && item.workspace_id !== row.workspace_id) ||
          (item.issue_id != null && item.issue_id !== row.id)) continue;
      const source = item.source ?? item.provider ?? item.source_type ?? item.system;
      if (typeof source !== 'string' || !/^[a-z0-9][a-z0-9_.-]{0,63}$/i.test(source) || privateKey(source)) continue;
      const rawId = decimal(item.external_id ?? item.source_id);
      const rawKey = decimal(item.external_key ?? item.source_key ?? item.external_identifier ?? item.source_identifier);
      const id = /^\d{1,20}$/.test(rawId) ? rawId : '';
      const key = /^(?:[a-z0-9][a-z0-9_-]{0,38}[-_])?\d{1,20}$/i.test(rawKey) ? rawKey : '';
      if (!id && !key) continue;
      const url = item.external_url ?? item.source_url ?? item.url;
      const safe = typeof url === 'string' && url.length <= 2048 && /^https:\/\/[^\s@?\\#]+$/i.test(url);
      out.push({ source, id, key, ...(safe ? { url } : {}) });
      if (out.length === 6) return out;
    }
  }
  return out.length ? out : undefined;
}

function facts(row, directory = {}) {
  check(object(row));
  const props = Array.isArray(row.properties) ? row.properties :
    object(row.properties) ? Object.entries(row.properties).filter(([key]) => !privateKey(key)).map(([, value]) => value) : [];
  const blockedBy = list(row.blocked_by, reference);
  const stage = row.stage_name ?? row.stage;
  return compact({
    references: externalReferences(row),
    milestone: named(row.milestone_name ?? row.milestone), cycle: named(row.cycle_name ?? row.cycle),
    completed: date(row.completed_at), closed: date(row.closed_at),
    created: date(row.created_at), start: date(row.start_date ?? row.start_at), due: date(row.due_date ?? row.due_at),
    lastActivity: date(row.last_activity_at), stage: Number.isSafeInteger(stage) ? String(stage) : named(stage),
    parent: reference(row.parent_issue ?? row.parent ?? { identifier: row.parent_identifier, title: row.parent_title }),
    assigneeKind: who(row, 'assignee', directory).kind, creatorKind: who(row, 'creator', directory).kind,
    unassigned: row.assignee_type === null && row.assignee_id === null && !row.assignee && !row.assignee_name,
    knownDependencies: Array.isArray(row.blocked_by) && Array.isArray(row.blocking),
    labels: list(row.labels, x => named(x)), blockedBy, blocking: list(row.blocking, reference),
    blockedCount: Number.isSafeInteger(row.blocked_count) && row.blocked_count >= 0 ? row.blocked_count : blockedBy.length,
    properties: props.map(p => property(p, directory)).filter(Boolean).slice(0, 20),
    statusName: named(row.status_name ?? row.status?.name),
    hasProject: uuid(row.project_id) || named(row.project_name ?? row.project) ? true : row.project_id === null ? false : undefined,
  });
}

// The issue's metadata, for commands that take one of its values. Such a value is used as it is, so one that is too long
// or would have to be cleaned is left out.
function metadata(row) {
  const out = {};
  for (const [name, value] of Object.entries(object(row.metadata) ? row.metadata : {})) {
    if (Object.keys(out).length === 40) break;
    if (!name || name.length > 80 || unsafe.test(name) || privateKey(name)) continue;
    const plain = typeof value === 'string' ? value.trim() : typeof value === 'boolean' || Number.isFinite(value) ? String(value) : '';
    if (plain && plain.length <= 200 && !unsafe.test(plain) && text(plain, 200) === plain) out[name] = plain;
  }
  return out;
}

const changed = ['status_changed', 'title_changed', 'priority_changed', 'stage_changed', 'start_date_changed', 'due_date_changed'];
const events = new Set([...changed, 'assignee_changed', 'property_changed', 'created', 'issue_created', 'description_changed',
  'description_updated', 'label_added', 'label_removed', 'project_changed', 'parent_changed', 'archived', 'unarchived',
  'reopened', 'closed', 'issue_reopened', 'issue_closed', 'issue_archived', 'task_started', 'task_completed', 'task_failed',
  'task_cancelled', 'squad_leader_evaluated']);

function activity(item, directory) {
  if (item.type !== 'activity') return null;
  const row = object(item.activity) ? item.activity : item;
  const action = label(row.action);
  if (!events.has(action)) return null;
  const details = object(row.details) ? row.details : {};
  const out = { ...who(row, 'actor', directory), action, name: action, when: date(row.created_at ?? item.created_at) };
  if (action === 'assignee_changed') {
    out.before = who(details, 'from', directory).actor;
    out.after = who(details, 'to', directory).actor;
  } else if (action === 'property_changed') {
    const prop = property({ ...details, name: details.property_name, type: details.property_type }, directory);
    if (prop) Object.assign(out, prop);
    if (['set', 'add', 'remove', 'clear', 'update'].includes(details.op)) out.state = details.op;
  } else if (changed.includes(action)) {
    const format = action === 'title_changed' ? title : scalar;
    out.before = format(details.from, 200);
    out.after = format(details.to, 200);
  }
  return compact(out);
}

function project(section, row, directory) {
  if (section === 'activity') return activity(row, directory);
  if (section === 'properties') return property(row, directory);
  if (section === 'pulls') {
    const num = Number.isSafeInteger(row.number) && row.number > 0 ? '#' + row.number : '';
    const name = [label(row.provider), num].filter(Boolean).join(' ');
    return compact({ name: name || 'pull', value: title(row.title, 300), state: label(row.state),
      when: date(row.merged_at) || date(row.created_at) || date(row.pr_created_at) });
  }
  const agent = row.agent || row.agent_name || row.agent_id ? who({ ...row, agent_type: 'agent' }, 'agent', directory) : {};
  if (section === 'runs') {
    return compact({ ...agent, name: agent.actor || 'run', state: label(row.status),
      when: date(row.started_at) || date(row.created_at) || date(row.completed_at),
      value: Number.isSafeInteger(row.attempt) && row.attempt >= 0 ? String(row.attempt) : '' });
  }
  return compact({ ...agent, name: label(row.type) || label(row.trigger_type) || label(row.kind) || 'wakeup',
    state: label(row.status ?? row.state), when: date(row.scheduled_at) || date(row.wake_at) || date(row.created_at) });
}

const keys = {
  activity: ['activity', 'activities', 'timeline', 'events'], properties: ['properties'],
  runs: ['runs'], pulls: ['pull_requests', 'pulls'], wakeups: ['wakeups'],
};

// An answer and every row in it, shown or not, must be about this workspace and this issue.
function scope(value, params) {
  check(object(value));
  for (const [field, expected] of [['workspace_id', params.workspaceId], ['issue_id', params.issueId]]) {
    if (Object.hasOwn(value, field)) check(uuid(value[field]) && uuid(expected) &&
      value[field].toLowerCase() === expected.toLowerCase(), 'SCOPE_MISMATCH');
  }
}

function sectionRows(section, data, params, directory = {}) {
  check(Object.hasOwn(keys, section), 'UNSUPPORTED');
  let input = data;
  if (!Array.isArray(input)) {
    scope(input, params);
    const fields = [...keys[section], 'items', 'data'].filter(k => Object.hasOwn(input, k));
    check(fields.length === 1);
    input = input[fields[0]];
  }
  check(Array.isArray(input));
  const rows = [];
  let unknown = false;
  for (const row of input) {
    scope(row, params);
    if (section === 'activity' && object(row.activity)) scope(row.activity, params);
    const entry = project(section, row, directory);
    if (entry) rows.push(entry);
    else if (section === 'activity' && row.type !== 'comment') unknown = true;
  }
  if (section === 'activity') rows.sort((a, b) => (Date.parse(b.when) || 0) - (Date.parse(a.when) || 0));
  const partial = unknown || rows.length > 40 || data.has_more === true || !!data.next_cursor ||
    (Number.isSafeInteger(data.total) && data.total > input.length);
  return { rows: rows.slice(0, 40), partial };
}

module.exports = { facts, metadata, sectionRows, propertyValue, privateKey, label, title, date, time };
