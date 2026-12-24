'use strict';

// The squads of the workspace: agents and people who take an issue on together, one agent leading them.
const { idOf, line, prose, texts, time, count, rowsOf, each } = require('./support.cjs');

function squad(x, names) {
  const id = idOf(x.id);
  return id && {
    id, name: line(x.name, 120), note: line(x.description, 300), count: count(x.member_count), leader: names.person('agent', x.leader_id),
    // The first few, as the board picks them.
    people: each(x.member_preview, m => names.person(m.member_type, m.member_id)), updated: time(x.updated_at),
  };
}

const FIELDS = {
  name: { flag: 'name', kind: 'line', max: 120 },
  leader: { flag: 'leader', kind: 'person', of: ['agent'] },
  note: { flag: 'description', kind: 'text', max: 2000, clear: true },
  instructions: { flag: 'instructions', kind: 'text', clear: true },
  // Who picks the next step after a member is done: the leader, or the members among themselves.
  handoff: { flag: 'handoff-mode', kind: 'choice', values: ['leader', 'direct'] },
};
const MEMBERS = ['agent', 'member'];

module.exports = {
  key: 'squads',
  groups: ['squad'],
  // For the leading agent at work, and one that writes a file.
  skip: ['squad activity', 'squad export'],
  reads: {
    list: { run: ['squad', 'list'], names: ['agents'], rows: answer => rowsOf(answer, 'squads'), row: squad },
    open: {
      run: ['squad', 'get', '{id}'], names: ['agents'], known: ['workspace_id', 'avatar_url', 'archived_at', 'archived_by'],
      row: (x, names) => ({ ...squad(x, names), ...texts({ note: x.description, instructions: x.instructions }),
        // A board from before there was a choice hands everything back to the leader.
        handoff: line(x.handoff_mode, 40) || 'leader', creator: names.person('member', x.creator_id), created: time(x.created_at) }),
    },
    members: {
      run: ['squad', 'member', 'list', '{id}'], names: ['agents', 'squads'], rows: answer => rowsOf(answer, 'members'),
      row: (x, names, { id }) => {
        const person = names.person(x.member_type, x.member_id);
        return person && idOf(x.id) && { id: idOf(x.id), person, role: line(x.role, 120), leader: person.id === names.fact('squads', id)?.leader };
      },
    },
    briefs: {
      run: ['squad', 'briefs', '{id}'], names: ['agents'], rows: answer => rowsOf(answer, 'briefs'),
      row: (x, names) => {
        const person = names.person(x.member_type, x.member_id);
        return person && { person, leader: x.is_leader === true, text: prose(x.brief) };
      },
    },
  },
  acts: {
    create: { run: ['squad', 'create'], makes: true, gives: 'open',
      fields: { ...FIELDS, name: { ...FIELDS.name, required: true }, leader: { ...FIELDS.leader, required: true } } },
    update: { run: ['squad', 'update', '{id}'], some: true, gives: 'open', fields: FIELDS },
    delete: { run: ['squad', 'delete', '{id}'], danger: true },
    memberAdd: { run: ['squad', 'member', 'add', '{id}'], after: 'members', fields: {
      person: { flag: 'member-id', type: 'type', kind: 'person', of: MEMBERS, required: true }, role: { flag: 'role', kind: 'line', max: 120 } } },
    memberRemove: { run: ['squad', 'member', 'remove', '{id}'], after: 'members', fields: {
      person: { flag: 'member-id', type: 'type', kind: 'person', of: MEMBERS, required: true } } },
    memberRole: { run: ['squad', 'member', 'set-role', '{id}'], after: 'members', fields: {
      person: { flag: 'member-id', type: 'member-type', kind: 'person', of: MEMBERS, required: true }, role: { flag: 'role', kind: 'line', max: 120, required: true } } },
  },
};
