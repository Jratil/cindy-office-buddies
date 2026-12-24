'use strict';

// The agents of the workspace: who they are, where they run, what they may use, and what they did lately.
const { object, idOf, line, prose, texts, time, count, word, link, rowsOf, each } = require('./support.cjs');

const STATES = { working: 'busy', idle: 'idle', offline: 'offline', error: 'error' };
const RUNS = { deferred: 'queued', queued: 'queued', dispatched: 'queued', waiting_local_directory: 'queued', running: 'running',
  completed: 'done', failed: 'failed', cancelled: 'cancelled' };

// Where an agent runs. A board that lets it run in several places says how it runs in each.
function runtimes(x, names) {
  const own = { model: line(x.model, 120), effort: line(x.thinking_level, 40), limit: count(x.max_concurrent_tasks) };
  const places = each(x.runtimes, r => idOf(r.runtime_id) && { id: idOf(r.runtime_id), model: line(r.model, 120) || own.model,
    effort: line(r.thinking_level, 40) || own.effort, limit: count(r.max_concurrent_tasks) ?? own.limit });
  const first = idOf(x.runtime_id);
  const all = places.length ? places : first ? [{ id: first, ...own }] : [];
  return all.sort((a, b) => (b.id === first) - (a.id === first)).map(place => {
    // A machine that is not shared with this person is in no list. Then the agent says whether it is there.
    const known = names.fact('machines', place.id), told = typeof x.runtime_availability === 'string' && x.runtime_availability;
    return { id: place.id, name: known?.name || '', provider: known?.provider || '', online: known ? known.online : told ? told === 'online' : null,
      model: place.model, effort: place.effort, limit: place.limit };
  });
}

// The board stores whether an agent works. Whether it could is up to its machines: at rest it is ready with one of them there
// and offline without any, whatever is stored.
function state(x, places) {
  if (x.archived_at) return 'archived';
  const said = word(STATES, x.status);
  if (said !== 'idle' && said !== 'offline') return said;
  if (x.runtime_bound === false || x.runtime_id === '') return 'offline';
  const known = places.filter(place => place.online !== null);
  return known.length ? (known.some(place => place.online) ? 'idle' : 'offline') : said;
}

function agent(x, names) {
  const id = idOf(x.id), places = runtimes(x, names), [at] = places;
  return id && {
    id, name: line(x.name, 120), note: line(x.description, 300), state: state(x, places), model: at?.model || line(x.model, 120),
    effort: at?.effort || line(x.thinking_level, 40), machine: at ? { id: at.id, name: at.name, online: at.online } : null,
    limit: count(x.max_concurrent_tasks), owner: names.person('member', x.owner_id), updated: time(x.updated_at),
  };
}

// Who may put it to work: its owner alone, everybody in the workspace, or the members named.
function access(x, names) {
  const targets = each(x.invocation_targets, t => ({ type: t.target_type, id: t.target_id }));
  const people = targets.filter(t => t.type === 'member').map(t => names.person('member', t.id)).filter(Boolean);
  const all = targets.some(t => t.type === 'workspace');
  const mode = x.permission_mode === 'public_to' ? (all ? 'workspace' : 'members') :
    x.permission_mode ? line(x.permission_mode, 40) : x.visibility === 'workspace' ? 'workspace' : 'private';
  return { mode, people };
}

const FIELDS = {
  name: { flag: 'name', kind: 'line', max: 120 },
  note: { flag: 'description', kind: 'text', max: 2000, clear: true },
  machine: { flag: 'runtime-id', kind: 'id' },
  model: { flag: 'model', kind: 'line', max: 120, clear: true },
  effort: { flag: 'thinking-level', kind: 'line', max: 40, clear: true },
  tier: { flag: 'service-tier', kind: 'line', max: 40, clear: true },
  instructions: { flag: 'instructions', kind: 'text', clear: true },
  limit: { flag: 'max-concurrent-tasks', kind: 'number', min: 1 },
  access: { kind: 'choice', values: {
    private: { 'permission-mode': 'private' },
    workspace: { 'permission-mode': 'public_to', 'public-to-workspace': true },
    members: { 'permission-mode': 'public_to' },
  } },
  // The members of `access: 'members'`, all of them each time.
  people: { flag: 'public-to-member', kind: 'people', of: ['member'] },
};
// An older word for the access, a state the board keeps by itself, and settings of the runtime that can hold keys.
const KNOWN = ['visibility', 'status', 'runtime-config'];

module.exports = {
  key: 'agents',
  groups: ['agent'],
  skip: ['agent avatar', 'agent skills list'],
  reads: {
    // Archived ones come last, so that a long list loses those.
    list: { run: ['agent', 'list'], options: { 'include-archived': true }, names: ['machines'], row: agent,
      rows: answer => rowsOf(answer, 'agents').sort((a, b) => !!a?.archived_at - !!b?.archived_at) },
    open: {
      run: ['agent', 'get', '{id}'], names: ['machines'],
      known: ['workspace_id', 'runtime_mode', 'avatar_url', 'conversation_starters', 'custom_args', 'custom_args_redacted', 'mcp_config',
        'mcp_config_redacted', 'composio_toolkit_allowlist', 'composio_toolkit_allowlist_redacted', 'runtime_config', 'runtime_ids', 'runtime_bound',
        'runtime_availability', 'visibility', 'system_key', 'system_instructions', 'archived_by', 'has_custom_env'],
      row: (x, names) => ({
        ...agent(x, names), ...texts({ note: x.description, instructions: x.instructions }), access: access(x, names), tier: line(x.service_tier, 40),
        runtimes: runtimes(x, names), skills: each(x.skills, s => idOf(s.id) && { id: idOf(s.id), name: line(s.name, 120), on: s.enabled !== false }),
        // The values are secrets. Only how many there are is shown.
        env: count(x.custom_env_key_count) ?? (x.has_custom_env ? null : 0), created: time(x.created_at),
      }),
    },
    tasks: {
      run: ['agent', 'tasks', '{id}'], options: { limit: 100 }, names: ['issues'], rows: answer => rowsOf(answer, 'tasks'),
      row: (x, names) => {
        const result = object(x.result) ? x.result : {};
        return idOf(x.id) && {
          id: idOf(x.id), state: word(RUNS, x.status), kind: line(x.kind, 40), issue: names.issue(x.issue_id, x.issue_identifier, x.issue_title),
          about: line(x.trigger_summary, 300), created: time(x.created_at), started: time(x.started_at), ended: time(x.completed_at),
          error: line(x.error, 500) || line(x.failure_reason, 80), said: prose(result.output, 1000), pr: link(result.pr_url),
        };
      },
    },
    tools: {
      run: ['agent', 'mcp', 'list', '{id}'], rows: answer => rowsOf(answer, 'servers'),
      row: x => idOf(x.id) && { id: idOf(x.id), name: line(x.name, 120), transport: line(x.transport, 40), on: x.enabled !== false },
    },
  },
  acts: {
    create: { run: ['agent', 'create'], makes: true, gives: 'open', known: KNOWN,
      fields: { ...FIELDS, name: { ...FIELDS.name, required: true }, machine: { ...FIELDS.machine, required: true } } },
    update: { run: ['agent', 'update', '{id}'], some: true, gives: 'open', known: KNOWN, fields: FIELDS },
    // On another machine the program wants the model named.
    copy: { run: ['agent', 'copy', '{id}'], makes: true, gives: 'open', known: KNOWN, fields: FIELDS, nothing: /^copying to a different runtime\b[^\n]*/im },
    archive: { run: ['agent', 'archive', '{id}'], danger: true, after: 'open' },
    restore: { run: ['agent', 'restore', '{id}'], after: 'open' },
    skillsAdd: { run: ['agent', 'skills', 'add', '{id}'], after: 'open', fields: { skills: { flag: 'skill-ids', kind: 'ids', required: true } } },
    skillsSet: { run: ['agent', 'skills', 'set', '{id}'], some: true, after: 'open', fields: { skills: { flag: 'skill-ids', kind: 'ids', clear: true } } },
    // One at a time: with several the command can stop in the middle.
    skillsRemove: { run: ['agent', 'skills', 'remove', '{id}'], after: 'open', fields: { skill: { flag: 'skill-ids', kind: 'id', required: true } } },
    toolAdd: { run: ['agent', 'mcp', 'add', '{id}', '{sub}'], gives: 'tools' },
    toolRemove: { run: ['agent', 'mcp', 'remove', '{id}', '{sub}'], gives: 'tools' },
    toolOn: { run: ['agent', 'mcp', 'enable', '{id}', '{sub}'], gives: 'tools' },
    toolOff: { run: ['agent', 'mcp', 'disable', '{id}', '{sub}'], gives: 'tools' },
  },
};
