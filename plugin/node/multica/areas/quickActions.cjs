'use strict';

// The quick actions of the workspace: saved words that one press writes on an issue as a comment, mostly to an agent or a squad
// that then starts to work.
const { idOf, line, prose, time, count, rowsOf, each } = require('./support.cjs');

// The program names whom an action is for, which saves a list.
function action(x, names) {
  const id = idOf(x.id), who = names.person(x.assignee_type, x.assignee_id);
  return id && {
    id, name: line(x.name, 60), note: line(x.description, 300), who: who && { ...who, name: line(x.target_name, 96) || who.name }, missing: x.target_missing === true,
    prompt: prose(x.prompt, 4000), visibility: line(x.visibility, 40), state: line(x.status, 40), uses: count(x.use_count), used: time(x.last_used_at),
    owner: names.person('member', x.created_by_id), updated: time(x.updated_at),
  };
}

module.exports = {
  key: 'quickActions',
  groups: ['quick-action'],
  reads: {
    list: { run: ['quick-action', 'list'], options: { 'include-archived': true }, row: action,
      rows: answer => rowsOf(answer, 'quick_actions').sort((a, b) => (a?.status === 'archived') - (b?.status === 'archived')) },
    open: { run: ['quick-action', 'get', '{id}'], known: ['workspace_id', 'target_public', 'created_at'], row: action },
    // The comment it would write. Without the option the command writes it.
    preview: {
      run: ['quick-action', 'run', '{id}', '{sub}'], options: { 'dry-run': true }, needs: ['dry-run'],
      row: (x, names, { sub }) => ({ id: sub, text: prose(x.content, 12000) }),
    },
  },
  acts: {
    // The comment is written in any case. `note` says why nobody started, as in blocked: runtime_offline.
    run: {
      run: ['quick-action', 'run', '{id}', '{sub}'], wakes: true,
      note: answer => each(answer.trigger_outcomes, x => x.status !== 'queued' && [...new Set([x.status, x.reason_code])].filter(Boolean).join(': ')).join(', '),
    },
    archive: { run: ['quick-action', 'archive', '{id}'], gives: 'open' },
    restore: { run: ['quick-action', 'restore', '{id}'], gives: 'open' },
    delete: { run: ['quick-action', 'delete', '{id}'], danger: true },
  },
};
