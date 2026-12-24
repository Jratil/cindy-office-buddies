'use strict';

// Changing the fields of an issue. Several changes are one `issue update` that starts nobody. Removing the assignee, or
// assigning one who may start, is `issue assign`. Every change is read back once and never sent again.
const { check, uuid, unsafe, versionTime, issue, names, person, directoryRows } = require('../board/records.cjs');
const { facts } = require('../board/sections.cjs');
const { fields, getChoices } = require('../board/fields.cjs');
const { ID, NONE, STATES, PRIORITIES, UNCERTAIN, displayed, calendar, body } = require('./support.cjs');

// The CLI refuses empty input, so a description can be replaced but not cleared.
const description = value => body(value, 24000) && !!value.trim();

const columns = { start: 'start_date', due: 'due_date', assignee: 'assignee_id', project: 'project_id' };
const changeKeys = ['field', 'value', 'choice', 'kind', 'start'];
const kinds = ['member', 'agent', 'squad'];
const norm = value => typeof value === 'string' && uuid(value) ? value.toLowerCase() : value;

function validValue(field, value) {
  if (typeof field !== 'string' || !Object.hasOwn(fields, field) || typeof value !== 'string' || unsafe.test(value) || value.trim() !== value) return false;
  if (field === 'title') return !!value && value.length <= 100 &&
    !/\b(?:bearer\s|password|token|secret|api[-_]?key)\b|https?:\/\/[^/]*@/i.test(value);
  if (field === 'status') return STATES.includes(value);
  if (field === 'priority') return PRIORITIES.includes(value);
  if (field === 'project' || field === 'assignee') return uuid(value);
  return calendar(value);
}

// One change or a list of them, as one list of copies: what is checked is what is sent.
function normalizeEdit(params) {
  const { field, value, choice, ...base } = params;
  const batch = Object.hasOwn(params, 'changes');
  const valid = ok => check(ok, 'INVALID_PARAMS');
  if (batch) valid(!changeKeys.some(k => Object.hasOwn(params, k)));
  const input = batch ? params.changes : [{ field, value, ...(choice !== undefined && { choice }) }];
  valid(Array.isArray(input) && input.length > 0 && input.length <= Object.keys(fields).length);
  const changes = [], seen = new Set();
  for (const row of input) {
    valid(row && typeof row === 'object' && !Array.isArray(row) && Object.keys(row).every(k => changeKeys.includes(k)));
    const { field, value, choice, kind, start } = row;
    if (field === 'description') {
      // A change of its own.
      valid(input.length === 1 && Object.keys(row).every(k => k === 'field' || k === 'value') && description(value));
      changes.push({ field, value });
      continue;
    }
    const picked = (field === 'assignee' || field === 'project') && !Object.hasOwn(row, 'choice');
    valid(Object.hasOwn(row, 'field') && Object.hasOwn(row, 'value') && !seen.has(field) &&
      ((field === 'assignee' && picked && value === null) || validValue(field, value)));
    seen.add(field);
    if (picked) {
      // Picked from the directory: a member, agent or squad, or none, or a project.
      if (field === 'project' || value === null) {
        valid(!Object.hasOwn(row, 'kind') && !Object.hasOwn(row, 'start'));
        changes.push(value === null ? { field, value } : { field, value: value.toLowerCase() });
      } else {
        valid(kinds.includes(kind) && typeof start === 'boolean');
        changes.push({ field, value: value.toLowerCase(), kind, start });
      }
    } else if (field === 'assignee' || field === 'project') {
      valid(typeof choice === 'string' && choice.trim() && choice.length <= 80 && !unsafe.test(choice) &&
        !Object.hasOwn(row, 'kind') && !Object.hasOwn(row, 'start'));
      changes.push({ field, value, choice });
    } else {
      valid(!Object.hasOwn(row, 'choice') && !Object.hasOwn(row, 'kind') && !Object.hasOwn(row, 'start'));
      changes.push({ field, value });
    }
  }
  valid(changes.length === 1 || !changes.some(separate));
  return { ...base, changes };
}

// Whether a change is an `issue assign` of its own.
function separate(change) {
  return change.field === 'assignee' && change.choice === undefined && (change.value === null || (change.start && change.kind !== 'member'));
}

function currentValue(row, field) {
  if (field === 'assignee' || field === 'project') {
    const value = row[columns[field]];
    return uuid(value) ? value.toLowerCase() : value ?? null;
  }
  if (field !== 'start' && field !== 'due') return row[columns[field] || field];
  const value = row[columns[field]] ?? row[field + '_at'];
  if (value == null || value === '') return '';
  check(typeof value === 'string' && value.length <= 64 &&
    /^\d{4}-\d\d-\d\d(?:T\d\d:\d\d(?::\d\d(?:\.\d+)?)?(?:Z|[+-]\d\d:\d\d))?$/.test(value) &&
    Number.isFinite(Date.parse(value)) && validValue(field, value.slice(0, 10)));
  return value.slice(0, 10);
}

// A picked entry must still be in its list, read again now.
async function pickedEntry(change, members, command, params, lists) {
  const kind = change.field === 'project' ? 'project' : change.kind;
  if (!lists[kind]) {
    lists[kind] = kind === 'member' ? directoryRows('member', members, params) :
      directoryRows(kind, await command(kind === 'agent' ? ['agent', 'list'] : kind === 'squad' ? ['squad', 'list'] : ['project', 'list']), params);
  }
  check(lists[kind].some(entry => entry.id === change.value), 'STALE');
}

const sameText = (stored, value) => typeof stored === 'string' && stored.replace(/\r\n?/g, '\n').trimEnd() === value.trimEnd();

async function applyEdit(params, members, command, submit, describe) {
  const { changes, workspaceId, issueId, updated, key } = params;
  const prose = changes[0].field === 'description';
  const lists = {};
  for (const change of changes) {
    const { field, value, choice } = change;
    if (field !== 'assignee' && field !== 'project') continue;
    if (choice === undefined) {
      if (value !== null) await pickedEntry(change, members, command, params, lists);
      continue;
    }
    const candidates = await getChoices(field, members, command, workspaceId);
    check(candidates.some(x => x.id === value && x.name === choice), 'STALE');
  }
  const fresh = await command(['issue', 'get', issueId]);
  const before = issue(fresh, params);
  check(before.key === key && before.updated === updated, 'STALE');
  // A description shown with parts left out is never replaced from here.
  if (prose) check(!before.bodyHidden, 'HIDDEN_TEXT');
  if (params.revision !== undefined) check(params.revision === fresh.revision, 'STALE');
  const next = new Map();
  for (const { field, value } of changes) {
    if (field === 'title') check(fresh.title === before.title, 'STALE');
    check(prose ? !sameText(fresh.description ?? '', value) : currentValue(fresh, field) !== norm(value), 'STALE');
    next.set(field, value);
  }
  if (next.has('start') || next.has('due')) {
    const start = next.get('start') ?? currentValue(fresh, 'start');
    const due = next.get('due') ?? currentValue(fresh, 'due');
    check(!start || !due || start <= due, 'INVALID_PARAMS');
  }
  const single = changes.length === 1 && separate(changes[0]) ? changes[0] : null;
  let refused = null;
  try {
    if (prose) await describe(changes[0].value);
    else if (single) await submit(['issue', 'assign', issueId, ...(single.value === null ? ['--unassign'] : ['--to-id=' + single.value])]);
    else {
      await submit(['issue', 'update', issueId, '--no-start',
        ...changes.map(({ field, value }) => '--' + fields[field] + '=' + value)]);
    }
  } catch (error) {
    if (UNCERTAIN.includes(error.code)) check(false, 'EDIT_UNCERTAIN');
    if (error.code === 'REFUSED') refused = error;
  }
  let row, after, done = false;
  try {
    row = await command(['issue', 'get', issueId]);
    after = issue(row, params);
    done = after.key === key && changes.every(change => {
      const { field, value } = change;
      if (field === 'description') return sameText(row.description, value);
      if (field === 'assignee' && change.choice === undefined) {
        return value === null ? row.assignee_id == null : currentValue(row, field) === value && row.assignee_type === change.kind;
      }
      return currentValue(row, field) === norm(value) && (field !== 'assignee' || row.assignee_type === 'member');
    });
  } catch { check(false, 'EDIT_UNCERTAIN'); }
  if (!done && refused && after.key === key) throw refused;
  check(done, 'EDIT_UNCERTAIN');
  try {
    // A new description comes back as it is stored, for the page to show.
    if (!prose) {
      delete after.body;
      delete after.bodyHidden;
    }
    const directory = { member: names(members, 'user_id', workspaceId) };
    for (const kind of ['agent', 'squad']) if (lists[kind]) directory[kind] = new Map(lists[kind].map(x => [x.id, x.name]));
    after.facts = facts(row, directory);
    after.assignee = person(row, 'assignee', directory).author;
    return {
      issue: after,
      ...(Number.isSafeInteger(row.revision) ? { revision: row.revision } : {}),
      sameAssignee: uuid(row.assignee_id) && row.assignee_id === fresh.assignee_id && row.assignee_type === fresh.assignee_type,
      sameProject: uuid(row.project_id) && row.project_id === fresh.project_id,
    };
  } catch { check(false, 'EDIT_UNCERTAIN'); }
}

module.exports = {
  rows: [
    { key: 'status', group: 'edit', needs: ['detail'], uses: ['issue update --status', 'issue update --no-start'] },
    { key: 'priority', group: 'edit', needs: ['detail'], uses: ['issue update --priority', 'issue update --no-start'] },
    { key: 'assignee', group: 'edit', needs: ['detail'], uses: ['issue update --assignee-id', 'issue update --no-start'] },
    { key: 'projectDates', group: 'edit', needs: ['detail'], uses: ['issue update --project', 'issue update --start-date', 'issue update --due-date', 'project list --output'] },
  ],
  positionals: { 'issue get': ID, 'issue update': ID, 'issue assign': ID, 'project list': NONE, 'agent list': NONE, 'squad list': NONE },
  flags: {
    status: { types: ['string'] }, priority: { types: ['string'] }, 'assignee-id': { types: ['string'] }, project: { types: ['string'] },
    'start-date': { types: ['string'], calendar: true }, 'due-date': { types: ['string'], calendar: true }, 'no-start': { types: ['bool'] },
  },
  ops: {
    edit: {
      params: ['issueId', 'key', 'field', 'value', 'choice', 'changes', 'updated', 'revision'],
      validate(p, valid) {
        valid(displayed(p) && versionTime(p.updated) && (p.revision === undefined || Number.isSafeInteger(p.revision)));
      },
      normalize: normalizeEdit,
      capability: (syntax, p, plan) => syntax.get && p.changes.every(change => change.field === 'description' ? syntax.description :
        separate(change) ? syntax.assign : plan.extras.editable.includes(change.field)),
      run: ctx => applyEdit(ctx.params, ctx.members, ctx.command, ctx.submit, text =>
        ctx.submit(['issue', 'update', ctx.params.issueId, '--description-stdin', '--no-start'], { stdin: text, maxBytes: 512 * 1024 })),
    },
  },
};
