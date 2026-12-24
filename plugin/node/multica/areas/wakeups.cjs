'use strict';

// The wakeups of one issue: rules that have an agent come back to it at a time or when something happens. The ID of a request
// is that of the issue, `sub` is the wakeup. None can be changed or turned on again here: the only command for that
// replaces the whole rule, and what is not repeated is lost.
const { object, idOf, line, prose, time, count, rowsOf } = require('./support.cjs');

// 3600 seconds are '1h', as the program takes them.
const span = n => !count(n) ? '' : n % 3600 === 0 ? n / 3600 + 'h' : n % 60 === 0 ? n / 60 + 'm' : n + 's';

// Somebody the answer names itself, which saves a list.
const whom = (names, kind, id, name) => idOf(id) && kind === 'agent' && line(name) ? { kind, id: idOf(id), name: line(name, 96) } : names.person(kind, id);

// What sets it off, under the names of the fields of `create`: a time, events of somebody (`by`) or of the runs of an agent
// (`runner`), or one condition the board checks itself. One that is not known here is only named: {other}.
function when(x, names) {
  if (x.kind === 'at') return { at: time(x.next_fire_at) };
  if (x.kind === 'every') return { every: span(x.interval_seconds) };
  if (x.kind === 'cron') return { cron: line(x.cron_expression, 100), zone: line(x.timezone, 60) };
  const c = x.condition;
  if (!object(c)) {
    return { events: (Array.isArray(x.event_types) ? x.event_types : []).map(event => line(event, 60)).filter(Boolean),
      by: whom(names, x.filter_actor_type, x.filter_actor_id, x.filter_actor_name), runner: whom(names, 'agent', x.filter_agent_id, x.filter_agent_name) };
  }
  if (c.type === 'children_done') return { children: true, ...(count(c.stage) && { stage: c.stage }) };
  if (c.type === 'pull_request') return { pr: c.event === 'checks_finished' ? 'checks' : line(c.event, 40) };
  if (c.type === 'other_issue') return { issue: names.issue(c.issue_id, c.identifier), issueState: line(c.state, 40) };
  if (c.field === 'status') return { state: line(c.value, 80) };
  if (c.field === 'assignee') return { assignee: names.person(c.assignee_type, c.assignee_id) };
  if (c.field === 'label') return { label: idOf(c.label_id) };
  return { other: line(c.field, 40) || line(c.type, 40) };
}

function wakeup(x, names, { id: issue }) {
  const id = idOf(x.id), on = x.enabled === true;
  if (!id || (x.issue_id != null && idOf(x.issue_id) !== issue)) return null;
  return {
    id, kind: line(x.kind, 40), when: when(x, names),
    // For an event the board notes when it looks again, which is no time to wait for.
    next: on && x.kind !== 'event' ? time(x.next_fire_at) : '', on, mode: line(x.mode, 40), fired: count(x.fire_count) ?? 0, most: count(x.max_fires),
    ends: time(x.expires_at), paused: line(x.paused_reason, 80), agent: whom(names, 'agent', x.agent_id, x.agent_name),
    instruction: prose(x.instruction, 12000),
  };
}

const MOMENT = { kind: 'line', max: 40 };

module.exports = {
  key: 'wakeups',
  groups: ['issue wakeup'],
  // Replaces a whole rule, for an agent at work, parts of the list, and words for `events`.
  skip: ['issue wakeup update', 'issue wakeup checkin', 'issue wakeup get', 'issue wakeup events'],
  reads: {
    list: { run: ['issue', 'wakeup', 'list', '{id}'], names: ['agents', 'issues'], rows: answer => rowsOf(answer, 'wakeups'), row: wakeup },
  },
  acts: {
    create: {
      run: ['issue', 'wakeup', 'create', '{id}'], after: 'list', nothing: /^(?:--until-[a-z-]+ takes|use one --until-\*)[^\n]*/m,
      fields: {
        agent: { flag: 'agent-id', kind: 'person', of: ['agent'], required: true },
        instruction: { flag: 'instruction', kind: 'text', max: 12000, required: true },
        kind: { flag: 'kind', kind: 'choice', values: ['event', 'at', 'every', 'cron'], required: true },
        // Moments with their time zone, 2026-03-01T09:00:00+08:00, and spans such as 90m or 24h.
        at: { flag: 'at', ...MOMENT }, every: { flag: 'every', kind: 'line', max: 20 }, cron: { flag: 'cron', kind: 'line', max: 100 },
        zone: { flag: 'timezone', kind: 'line', max: 60 },
        events: { flag: 'event', kind: 'lines' }, by: { flag: 'filter-actor-id', type: 'filter-actor-type', kind: 'person', of: ['member', 'agent'] },
        runner: { flag: 'filter-agent-id', kind: 'person', of: ['agent'] },
        // Conditions, one at a time.
        state: { flag: 'until-status', kind: 'line', max: 80 }, label: { flag: 'until-label', kind: 'id' },
        children: { flag: 'until-children-done', kind: 'bool' }, stage: { flag: 'stage', kind: 'number', min: 1 },
        pr: { flag: 'until-pr', kind: 'choice', values: ['checks', 'merged', 'conflicts'] },
        issue: { flag: 'until-issue', kind: 'id' }, issueState: { flag: 'until-issue-state', kind: 'choice', values: ['done', 'ended', 'in_review', 'blocked'] },
        mode: { flag: 'mode', kind: 'choice', values: ['once', 'continuous'] }, most: { flag: 'max-fires', kind: 'number', min: 1, max: 1000 },
        ends: { flag: 'expires-at', ...MOMENT },
      },
    },
    delete: { run: ['issue', 'wakeup', 'delete', '{id}', '{sub}'], danger: true, after: 'list' },
    off: { run: ['issue', 'wakeup', 'disable', '{id}', '{sub}'], after: 'list' },
    run: { run: ['issue', 'wakeup', 'trigger', '{id}', '{sub}'], wakes: true, after: 'list' },
  },
};
