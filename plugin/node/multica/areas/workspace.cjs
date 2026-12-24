'use strict';

// The workspace itself: its name, what it is about, and what every agent in it is told.
const { object, idOf, line, texts, time } = require('./support.cjs');

// Without the switches of the server and its modes. The workspace names itself as the one it belongs to, so another one than the connected
// is refused like any record of it.
const own = answer => object(answer) &&
  { ...Object.fromEntries(Object.entries(answer).filter(([name, value]) => typeof value !== 'boolean' && !name.endsWith('_mode'))), workspace_id: answer.id ?? '' };

const workspace = x => ({ id: idOf(x.id), name: line(x.name, 120), slug: line(x.slug, 128), prefix: line(x.issue_prefix, 40),
  ...texts({ note: x.description, context: x.context }), created: time(x.created_at) });

module.exports = {
  key: 'workspace',
  groups: ['workspace'],
  // About the other workspaces of this person, and the one this computer uses by itself.
  skip: ['workspace list', 'workspace create', 'workspace switch'],
  reads: {
    open: {
      run: ['workspace', 'get'], pick: own, row: workspace,
      known: ['workspace_id', 'features', 'feature_flags', 'settings', 'repos', 'avatar_url', 'updated_at', 'pinned_at'],
    },
  },
  acts: {
    update: { run: ['workspace', 'update'], some: true, gives: 'open', fields: {
      name: { flag: 'name', kind: 'line', max: 120 },
      note: { flag: 'description', kind: 'text', clear: true },
      context: { flag: 'context', kind: 'text', clear: true },
      // What the keys of its issues begin with. It changes for all of them.
      prefix: { flag: 'issue-prefix', kind: 'line', max: 20 },
    } },
  },
};
