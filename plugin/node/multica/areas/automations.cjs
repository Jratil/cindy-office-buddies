'use strict';

// The automations of the workspace, which the program calls autopilots: work that starts at set times or when a web address is
// called, and how it went each time.
const { check } = require('../board/records.cjs');
const { object, idOf, line, texts, time, word, rowsOf, each } = require('./support.cjs');

const STATES = { active: 'on', paused: 'paused' };
const MODES = { create_issue: 'issue', run_only: 'run' };
const RUNS = { issue_created: 'issue', running: 'running', completed: 'done', failed: 'failed', skipped: 'skipped' };

// Some boards keep the zone in front of the times as well. The same one is left out there. Another one stays: it counts.
function times({ cron_expression: cron, timezone: zone }) {
  const [, own, rest] = /^(?:CRON_)?TZ=(\S+)\s+(.+)$/.exec(cron) || [];
  return { cron: line(own && own === zone ? rest : cron, 100), zone: line(zone, 60) };
}

function automation(x, names) {
  const id = idOf(x.id), state = word(STATES, x.status), next = time(x.next_run_at);
  return id && {
    id, title: line(x.title), note: line(x.description, 300), state, who: names.person(x.assignee_type, x.assignee_id), project: names.project(x.project_id),
    // Not in every list.
    schedules: each(x.schedules, times),
    triggers: (Array.isArray(x.trigger_kinds) ? x.trigger_kinds : []).map(kind => line(kind, 40)).filter(Boolean),
    // While it is paused nothing starts, whatever time is noted.
    next: state === 'on' ? next : '', last: { at: time(x.last_run_at), state: word(RUNS, x.last_run_status) },
    // A board that does not say who may change it leaves that to the attempt.
    mode: word(MODES, x.execution_mode), editable: x.can_write !== false,
  };
}

// The program prints the triggers next to the record. What only a list tells about them is taken from them here.
function whole(answer) {
  const x = object(answer) && object(answer.autopilot) ? answer.autopilot : answer;
  check(object(x));
  const triggers = each(answer.triggers, t => t), on = triggers.filter(t => t.enabled !== false), timed = on.filter(t => t.kind === 'schedule');
  return { ...x, triggers, trigger_kinds: [...new Set(on.map(t => t.kind))], schedules: timed,
    next_run_at: timed.map(t => time(t.next_run_at)).filter(Boolean).sort()[0] };
}

// The address of a webhook is a key to start the work. Only the end of its token is passed on, to tell one from another.
const hint = value => typeof value === 'string' && /^[\w-]{1,8}$/.test(value) ? value : '';

const trigger = active => t => idOf(t.id) && {
  id: idOf(t.id), kind: line(t.kind, 40), label: line(t.label), on: t.enabled !== false, ...times(t),
  next: active && t.enabled !== false ? time(t.next_run_at) : '', last: time(t.last_fired_at), hook: hint(t.webhook_token_hint),
};

// Whether the board started nothing: a skipped run ends some programs with an error and others as if all were well. The code
// for the reason follows it in brackets, as newer programs print it.
function idle(run, code) {
  if (typeof run.status !== 'string' || ['issue_created', 'running'].includes(run.status)) return '';
  if (code === 0 && !['skipped', 'failed'].includes(run.status)) return '';
  return [run.failure_reason || run.status, run.reason_code && '[' + run.reason_code + ']'].filter(Boolean).join(' ');
}

const FIELDS = {
  title: { flag: 'title', kind: 'line', max: 200 },
  task: { flag: 'description', kind: 'text', clear: true },
  who: { flag: { agent: 'agent', squad: 'squad-id' }, kind: 'person', of: ['agent', 'squad'] },
  mode: { flag: 'mode', kind: 'choice', values: { issue: 'create_issue', run: 'run_only' } },
  project: { flag: 'project', kind: 'id', clear: true },
  // {{date}} in it becomes the day.
  issueTitle: { flag: 'issue-title-template', kind: 'line', max: 200, clear: true },
  subscribers: { flag: 'subscriber', kind: 'people', of: ['member'], clear: 'clear-subscribers' },
};
const TRIGGER = {
  cron: { flag: 'cron', kind: 'line', max: 100 },
  zone: { flag: 'timezone', kind: 'line', max: 60 },
  label: { flag: 'label', kind: 'line', clear: true },
};
// The same squad by its name.
const KNOWN = ['squad'];

module.exports = {
  key: 'automations',
  groups: ['autopilot'],
  skip: ['autopilot trigger-list'],
  reads: {
    list: { run: ['autopilot', 'list'], names: ['agents', 'squads', 'projects'], rows: answer => rowsOf(answer, 'autopilots'), row: automation },
    open: {
      run: ['autopilot', 'get', '{id}'], names: ['agents', 'squads', 'projects'], pick: whole, known: ['workspace_id', 'updated_at', 'can_manage_access'],
      row: (x, names) => {
        const record = automation(x, names);
        return record && {
          ...record, ...texts({ task: x.description }), issueTitle: line(x.issue_title_template), paused: line(x.pause_reason, 120),
          subscribers: each(x.subscribers, s => names.person(s.user_type, s.user_id)), creator: names.person(x.created_by_type, x.created_by_id),
          created: time(x.created_at), triggerList: each(x.triggers, trigger(record.state === 'on')),
        };
      },
    },
    runs: {
      run: ['autopilot', 'runs', '{id}'], options: { limit: 50 }, names: ['issues'], rows: answer => rowsOf(answer, 'runs'),
      row: (x, names) => idOf(x.id) && {
        id: idOf(x.id), state: word(RUNS, x.status), by: line(x.source, 40), at: time(x.triggered_at) || time(x.created_at), ended: time(x.completed_at),
        // The page says `code` in its language where it knows it.
        reason: line(x.failure_reason, 300), code: line(x.reason_code, 60), issue: names.issue(x.issue_id, x.issue_identifier, x.issue_title),
        task: idOf(x.task_id),
      },
    },
  },
  acts: {
    create: { run: ['autopilot', 'create'], makes: true, gives: 'open', known: KNOWN,
      fields: { ...FIELDS, title: { ...FIELDS.title, required: true }, who: { ...FIELDS.who, required: true }, mode: { ...FIELDS.mode, required: true } } },
    // It answers without the triggers, so the record is read.
    update: { run: ['autopilot', 'update', '{id}'], some: true, after: 'open', known: KNOWN,
      fields: { ...FIELDS, state: { flag: 'status', kind: 'choice', values: { on: 'active', paused: 'paused' } } } },
    delete: { run: ['autopilot', 'delete', '{id}'], danger: true },
    // The program itself waits for half a minute.
    run: { run: ['autopilot', 'trigger', '{id}'], wakes: true, after: 'runs', nothing: idle, ms: 40000 },
    // Adding a webhook prints its address, which the record read afterwards does not have.
    triggerAdd: { run: ['autopilot', 'trigger-add', '{id}'], some: true, after: 'open',
      fields: { kind: { flag: 'kind', kind: 'choice', values: ['schedule', 'webhook'] }, ...TRIGGER } },
    triggerUpdate: { run: ['autopilot', 'trigger-update', '{id}', '{sub}'], some: true, after: 'open',
      fields: { on: { flag: 'enabled', kind: 'bool' }, ...TRIGGER } },
    triggerDelete: { run: ['autopilot', 'trigger-delete', '{id}', '{sub}'], danger: true, after: 'open' },
    // Without the switch it asks first, and takes no answer for a no.
    triggerUrl: { run: ['autopilot', 'trigger-rotate-url', '{id}', '{sub}'], options: { yes: true }, danger: true, after: 'open' },
  },
};
