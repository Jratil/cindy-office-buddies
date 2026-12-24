'use strict';

// The projects of the workspace, with their issues and the repositories and folders agents work in.
const { issue } = require('../board/records.cjs');
const { object, idOf, line, texts, time, day, count, rowsOf } = require('./support.cjs');

function project(x, names) {
  const id = idOf(x.id);
  // A board that says how far a project is leaves cancelled issues out. The plain numbers count them as done.
  const [done, total] = object(x.progress) ? [x.progress.completed, x.progress.scope] : [x.done_count, x.issue_count];
  return id && {
    id, title: line(x.title), icon: line(x.icon, 40), note: line(x.description, 300), state: line(x.status, 40), priority: line(x.priority, 40),
    lead: names.person(x.lead_type, x.lead_id), start: day(x.start_date), due: day(x.due_date), done: count(done), total: count(total), updated: time(x.updated_at),
  };
}

// An issue as the list of issues has it, and when it is due.
function row(x, names) {
  const who = names.person(x.assignee_type, x.assignee_id);
  try {
    return { ...issue(x, { workspaceId: idOf(x.workspace_id), actorId: names.me }), ...(who && { assigneeKind: who.kind }),
      ...(who?.name && { assignee: who.name }), due: day(x.due_date) };
  } catch { return null; }
}

// How the address of a repository begins, on the web or for git. The board takes others too, and some of them a browser would
// run. One for git with a password in it is left out, because only those of the web are cleaned of a sign-in.
const ADDRESS = /^(?:https?:\/\/|(?:ssh|git):\/\/(?![^/]*:[^/]*@)|[\w.-]+@[\w.-]+:|[\w-]+(?:\.[\w-]+)+:)/i;

function resource(x) {
  const r = object(x.resource_ref) ? x.resource_ref : {};
  return idOf(x.id) && {
    id: idOf(x.id), kind: line(x.resource_type, 40), label: line(x.label) || line(r.label),
    ...texts({ url: ADDRESS.test(r.url) ? r.url : '' }, 500), ref: line(r.ref),
    path: line(r.local_path, 1000), machine: idOf(r.daemon_id) || line(r.daemon_id),
  };
}

const STATES = ['planned', 'in_progress', 'paused', 'completed', 'cancelled'];
const FIELDS = {
  title: { flag: 'title', kind: 'line', max: 200 },
  icon: { flag: 'icon', kind: 'line', max: 40, clear: true },
  description: { flag: 'description', kind: 'text', clear: true },
  state: { flag: 'status', kind: 'choice', values: STATES },
  lead: { flag: 'lead', kind: 'person', of: ['member', 'agent'] },
  start: { flag: 'start-date', kind: 'date', clear: true },
  due: { flag: 'due-date', kind: 'date', clear: true },
  visibility: { flag: 'visibility', kind: 'choice', values: ['workspace', 'private'] },
  // Who sees a private project. The program takes them together with `visibility: 'private'` and adds them.
  members: { flag: 'member', kind: 'people', of: ['member'] },
};
const RESOURCE = {
  // Git takes other addresses than those of the web.
  url: { flag: 'url', kind: 'line' },
  ref: { flag: 'ref', kind: 'line', max: 200, clear: true },
  path: { flag: 'local-path', kind: 'line', max: 1000 },
  machine: { flag: 'daemon-id', kind: 'id', any: true },
  label: { flag: 'label', kind: 'line', max: 200, clear: 'clear-label' },
};
// What the program says about values that do not fit together, before it asks the board.
const ODD = new RegExp('^(?:(?:github_repo|local_directory)(?::| requires)|nothing to update|invalid (?:status|visibility)|' +
  'resolve (?:lead|member)|no built-in shortcut)[^\\n]*', 'm');

module.exports = {
  key: 'projects',
  groups: ['project'],
  // For an agent at work, and other ways to what is here.
  skip: ['project checkin-silent', 'project edit-description', 'project overview'],
  reads: {
    list: { run: ['project', 'list'], names: ['agents'], rows: answer => rowsOf(answer, 'projects'), row: project },
    open: {
      run: ['project', 'get', '{id}'], names: ['agents'],
      known: ['workspace_id', 'progress', 'done_count', 'issue_count', 'description_revision', 'archived_by_type', 'checkin_enabled', 'checkin_interval_seconds',
        'checkin_paused_reason', 'checkin_last_checked_at', 'checkin_last_outcome', 'checkin_last_note', 'checkin_next_at'],
      row: (x, names) => ({ ...project(x, names), ...texts({ description: x.description }), visibility: line(x.visibility, 40) || 'workspace',
        resources: count(x.resource_count), creator: names.person(x.creator_type, x.creator_id), created: time(x.created_at) }),
    },
    // Some programs leave closed ones out by themselves.
    issues: {
      run: ['issue', 'list'], names: ['agents', 'squads'], rows: answer => rowsOf(answer, 'issues'), row,
      options: { project: '{id}', limit: 100, sort: 'created_at', direction: 'desc', 'include-closed': true,
        fields: 'id,workspace_id,number,identifier,title,status,priority,assignee_type,assignee_id,project_id,updated_at,due_date' },
    },
    resources: { run: ['project', 'resource', 'list', '{id}'], rows: answer => rowsOf(answer, 'resources'), row: resource },
  },
  acts: {
    create: { run: ['project', 'create'], makes: true, gives: 'open', nothing: ODD, fields: { ...FIELDS, title: { ...FIELDS.title, required: true } } },
    update: { run: ['project', 'update', '{id}'], some: true, gives: 'open', nothing: ODD, fields: FIELDS },
    state: { run: ['project', 'status', '{id}'], gives: 'open', nothing: ODD, fields: { state: { place: true, kind: 'choice', values: STATES, required: true } } },
    delete: { run: ['project', 'delete', '{id}'], danger: true },
    resourceAdd: { run: ['project', 'resource', 'add', '{id}'], some: true, after: 'resources', nothing: ODD,
      fields: { kind: { flag: 'type', kind: 'choice', values: ['github_repo', 'local_directory'] }, ...RESOURCE } },
    resourceUpdate: { run: ['project', 'resource', 'update', '{id}', '{sub}'], some: true, after: 'resources', nothing: ODD, fields: RESOURCE },
    resourceRemove: { run: ['project', 'resource', 'remove', '{id}', '{sub}'], after: 'resources' },
  },
};
