'use strict';

// The members of the workspace, under the ID of the person, as everywhere else, and not that of the membership.
const { idOf, line, time, rowsOf } = require('./support.cjs');

function member(x, names) {
  const id = idOf(x.user_id);
  return id && { id, name: line(x.name ?? x.user?.name, 96), mail: line(x.email ?? x.user?.email, 254), role: line(x.role, 40),
    me: id === names.me, joined: time(x.created_at) };
}

module.exports = {
  key: 'people',
  groups: ['workspace member'],
  reads: { list: { run: ['workspace', 'member', 'list'], rows: answer => rowsOf(answer, 'members'), row: member } },
  acts: {
    // Nobody is a member before they accept, so the list stays as it is.
    invite: { run: ['workspace', 'member', 'invite'], fields: {
      mail: { place: true, kind: 'line', max: 254, required: true },
      role: { flag: 'role', kind: 'choice', values: ['member', 'admin'] },
    } },
  },
};
