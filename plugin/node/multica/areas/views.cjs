'use strict';

// The saved views of the issue list. What each one filters and sorts by is told in the words the program has for it.
const { object, idOf, line, time, rowsOf, issueRow } = require('./support.cjs');

// The name of a setting as plain words: dueDateFilters → due date, includeNoAssignee → no assignee.
const plain = key => line(key.replace(/Filters?$/, '').replace(/^include(?=[A-Z])/, '').replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase(), 60);

// Lists that name the values of a filter.
const NAMED = { project: 'projects', label: 'labels' };

// One value of a filter: a word such as in_progress, somebody ({type, id}, or member:<id>), or the ID of a project or a
// label. '' for one without a name, such as the ID of a custom option.
function said(filter, value, names) {
  const [type, id] = object(value) ? [value.type, value.id] : String(value).split(':');
  if (idOf(id)) return names.person(type, id)?.name || '';
  if (idOf(value)) return NAMED[filter] ? names.fact(NAMED[filter], value)?.name || '' : '';
  return ['string', 'number', 'boolean'].includes(typeof value) ? line(String(value), 80) : '';
}

// A filter with its values, and in `more` how many of them have no name here.
function filled(name, list, names, not) {
  const values = list.map(value => said(name, value, names)).filter(Boolean).slice(0, 20), more = list.length - values.length;
  return { name: plain(name), values, ...(more > 0 && { more }), ...(not && { not: true }) };
}

// Conditions that may also be joined by "or", as one sentence: status: todo, in_progress and (priority: high or …).
function sentence(node, names, depth = 0) {
  if (!object(node) || depth > 4) return '';
  if (Array.isArray(node.children)) {
    const parts = node.children.map(child => sentence(child, names, depth + 1)).filter(Boolean), all = parts.join(node.match === 'any' ? ' or ' : ' and ');
    return depth && parts.length > 1 ? '(' + all + ')' : all;
  }
  const field = typeof node.field === 'string' ? node.field.split(':')[0] : '';
  const { name, values, more, not } = filled(field, Array.isArray(node.values) ? node.values : [], names, node.negated === true);
  const list = [...values, ...(more ? ['+' + more] : [])].join(', ');
  return name && list && (not ? 'not ' : '') + name + ': ' + list;
}

function filters(query, names) {
  const left = Array.isArray(query.negatedFilters) ? query.negatedFilters : [], out = [];
  const add = (key, values, more) => values.length + more > 0 && out.push({ name: plain(key), values, ...(more > 0 && { more }) });
  for (const [key, value] of Object.entries(query)) {
    const name = key.replace(/Filters?$/, '');
    if (key === 'negatedFilters' || !value || value.length === 0) continue;
    if (Array.isArray(value)) out.push(filled(name, value, names, left.includes(name)));
    else if (value === true) out.push({ name: plain(key), values: [] });
    else if (!object(value)) add(key, [said(name, value, names)].filter(Boolean), 0);
    // {field: 'created_at', preset: 'today'}, or with the first and the last day.
    else if (typeof value.field === 'string') {
      const days = line(value.preset, 40) || [...new Set([line(value.from, 20), line(value.to, 20)])].join('..');
      add(value.field.replace(/_at$/, ''), days ? [days] : [], 0);
    } else if (Array.isArray(value.children)) add(key, [line(sentence(value, names), 1000)].filter(Boolean), 0);
    // Custom properties, which are only known by their IDs.
    else add(key, [], Object.values(value).filter(list => list?.length).length);
  }
  return out.slice(0, 40);
}

// How it is laid out and sorted. Orders of columns and what was folded are left out.
const display = settings => Object.entries(settings).filter(([, value]) => ['string', 'boolean', 'number'].includes(typeof value) && value !== '').slice(0, 20)
  .map(([key, value]) => ({ name: plain(key), value: typeof value === 'string' ? line(value.split(':')[0], 60) : value }));

const view = (x, names) => idOf(x.id) && {
  id: idOf(x.id), name: line(x.name, 80), scope: line(x.scope_type, 40), tab: line(x.scope_variant, 40), project: names.project(x.scope_id),
  visibility: line(x.visibility, 40), owner: names.person('member', x.owner_id), updated: time(x.updated_at),
};

const NAME = { flag: 'name', kind: 'line', max: 80 };
// What a view filters by and how it looks is not changed here.
const DEFINITION = ['scope-variant', 'status', 'priority', 'assignee', 'include-no-assignee', 'creator', 'project-filter', 'include-no-project', 'project-status', 'label',
  'relation', 'due', 'property', 'negate', 'agent-running', 'agent-idle', 'unread', 'created', 'updated', 'view-mode', 'grouping', 'table-grouping', 'swimlane-grouping',
  'gantt-zoom', 'sort', 'direction', 'show-sub-issues', 'clear-filters'];
// Ends without a change.
const NOTHING = /\b(?:it changed since it was read|only the owner can change|is stored as definition_version|my views are always private)\b[^\n;]*/;

module.exports = {
  key: 'views',
  groups: ['view'],
  reads: {
    list: { run: ['view', 'list'], names: ['projects'], rows: answer => rowsOf(answer, 'views'), row: view },
    open: {
      run: ['view', 'get', '{id}'], names: ['agents', 'squads', 'projects', 'labels'], known: ['workspace_id', 'definition_version', 'revision'],
      row: (x, names) => ({ ...view(x, names), filters: filters(object(x.query) ? x.query : {}, names), display: display(object(x.display) ? x.display : {}),
        created: time(x.created_at) }),
    },
    issues: {
      run: ['view', 'issues', '{id}'], names: ['agents', 'squads'], rows: answer => rowsOf(answer, 'issues'), row: issueRow,
      options: { limit: 100, fields: 'id,workspace_id,number,identifier,title,status,priority,assignee_type,assignee_id,project_id,updated_at' },
    },
  },
  acts: {
    copy: { run: ['view', 'duplicate', '{id}'], makes: true, gives: 'open', known: DEFINITION, nothing: NOTHING,
      fields: { name: NAME, visibility: { flag: 'visibility', kind: 'choice', values: ['private', 'workspace'] } } },
    rename: { run: ['view', 'update', '{id}'], gives: 'open', known: DEFINITION, nothing: NOTHING, fields: { name: { ...NAME, required: true } } },
    delete: { run: ['view', 'delete', '{id}'], danger: true, nothing: NOTHING },
  },
};
