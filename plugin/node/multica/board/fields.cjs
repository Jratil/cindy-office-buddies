'use strict';

// What an issue's page can ask for besides the issue, and which of its fields this CLI can change.
const { check, uuid, unsafe, text, account } = require('./records.cjs');
const { alternatives } = require('../variants/index.cjs');

// The command of each section, in the official spelling.
const SECTIONS = {
  activity: 'issue timeline',
  properties: 'issue property list',
  pulls: 'issue pull-requests',
  wakeups: 'issue wakeup list',
  runs: 'issue runs',
  projects: 'project list',
  projectName: 'project get',
};
// Those a variant may spell differently: they are only ever run as they were found in the help. The others are also run by
// operations, which know the official spelling only.
const RESPELLABLE = [SECTIONS.activity, SECTIONS.pulls, SECTIONS.wakeups, SECTIONS.projectName];
const sections = Object.fromEntries(Object.entries(SECTIONS).map(([section, path]) =>
  [section, [path, ...(RESPELLABLE.includes(path) ? alternatives(path) : [])]]));
const fields = {
  title: 'title', status: 'status', priority: 'priority',
  start: 'start-date', due: 'due-date', assignee: 'assignee-id', project: 'project',
};
const paths = [...new Set(Object.values(sections).flat().flatMap(path => {
  const tokens = path.split(' ');
  return tokens.map((_, i) => tokens.slice(0, i + 1).join(' '));
}))];

function options(tree) {
  const reads = {};
  for (const [section, candidates] of Object.entries(sections)) {
    const path = candidates.find(candidate => {
      const flag = tree.get(candidate)?.flags.get('output');
      return flag?.type === 'string' && flag.json;
    });
    if (!path) continue;
    const flags = tree.get(path).flags;
    const local = (name, type) => flags.get(name)?.type === type && !flags.get(name).inherited;
    const suffix = [];
    if (section === 'activity') {
      if (local('activity-only', 'bool')) suffix.push('--activity-only');
      if (local('tail', 'int')) suffix.push('--tail', '41');
    }
    reads[section] = { path: path.split(' '), suffix };
  }
  const update = tree.get('issue update')?.flags;
  const canSuppress = update?.get('no-start');
  const editable = [];
  if (canSuppress?.type === 'bool' && !canSuppress.inherited && !update.get('output')?.mandatory) {
    for (const [field, name] of Object.entries(fields)) {
      const flag = update.get(name);
      if (flag?.type !== 'string' || flag.inherited || (field === 'project' && !reads.projects)) continue;
      if ((field === 'start' || field === 'due') && !flag.calendar) continue;
      editable.push(field);
    }
  }
  return { reads, editable };
}

// The choices of an assignee or a project: active entries, each with a label no other one has.
function choices(rows, field, workspaceId) {
  check(Array.isArray(rows));
  const result = [], used = new Set(), labels = new Set();
  for (const item of rows) {
    check(item && typeof item === 'object');
    if (item.workspace_id !== undefined) check(item.workspace_id === workspaceId, 'SCOPE_MISMATCH');
    if (item.archived_at || item.disabled || item.deleted_at || item.disabled_at || item.active === false ||
        ['archived', 'removed', 'suspended', 'pending', 'disabled', 'inactive'].includes(item.status)) continue;
    const member = field === 'assignee';
    const id = member ? item.user_id : item.id;
    const name = member ? item.name ?? item.user?.name : item.title ?? item.name;
    if (!uuid(id) || typeof name !== 'string' || !name.trim() || unsafe.test(name) || /[@\\/]/.test(name)) continue;
    if (member) {
      // The same checks as for the account that is signed in.
      try {
        account({ ...item, id, name });
        if (item.user) account({ id, ...item.user }, id.toLowerCase());
      } catch (e) {
        if (e.code === 'ACTOR_CHANGED' || e.code === 'SCHEMA_UNKNOWN') continue;
        throw e;
      }
    }
    check(!used.has(id.toLowerCase()));
    used.add(id.toLowerCase());
    const label = text(name, 64) + ' · ' + id.slice(-8);
    check(!labels.has(label));
    labels.add(label);
    result.push({ id, name: label });
  }
  return result;
}

async function getChoices(field, members, command, workspaceId) {
  if (field === 'assignee') return choices(members, field, workspaceId);
  const data = await command(['project', 'list']);
  if (data?.workspace_id !== undefined) check(data.workspace_id === workspaceId, 'SCOPE_MISMATCH');
  return choices(Array.isArray(data) ? data : data?.projects ?? data?.items, field, workspaceId);
}

module.exports = { SECTIONS, RESPELLABLE, paths, options, fields, sections, getChoices };
