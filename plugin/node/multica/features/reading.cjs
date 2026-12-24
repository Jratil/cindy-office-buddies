'use strict';

// The commands of the reads, which are in the handler. The options that only some builds have, for lists by state, priority or
// project and for a search among finished issues, are in no row: the handler looks for each one before it sends it.
const { SECTIONS } = require('../board/fields.cjs');
const { ID, NONE } = require('./support.cjs');

const positionals = {
  'issue list': NONE, 'issue search': /^<query>$/, 'issue get': ID, 'issue comment list': ID, 'issue children': ID,
  'issue update': ID, 'project list': NONE, 'project get': /^<(?:project-)?id>$/, 'agent list': NONE,
};
for (const path of Object.values(SECTIONS)) if (path.startsWith('issue ')) positionals[path] = ID;

module.exports = {
  rows: [
    { key: 'mine', group: 'read', uses: ['issue list --output', 'issue list --limit', 'issue list --offset', 'issue list --assignee-id'] },
    { key: 'workspace', group: 'read', uses: ['issue list --output', 'issue list --limit', 'issue list --offset'] },
    { key: 'search', group: 'read', uses: ['issue search --output', 'issue search --limit'] },
    { key: 'detail', group: 'read', uses: ['issue get --output'] },
    { key: 'discussion', group: 'read', uses: ['issue comment list --output'] },
    { key: 'activity', group: 'read', uses: ['issue timeline --output'] },
    { key: 'children', group: 'read', uses: ['issue children --output'] },
    // What an issue waits for comes with the issue. Only the options that change it tell that a program knows of this.
    { key: 'dependencies', group: 'read', uses: ['issue get --output', 'issue update --blocked-by', 'issue update --remove-blocked-by'] },
    { key: 'pulls', group: 'read', uses: ['issue pull-requests --output'] },
  ],
  positionals,
  flags: {
    limit: { types: ['int'] }, offset: { types: ['int'] }, 'assignee-id': { types: ['string'] }, 'include-closed': { types: ['bool'] },
    'blocked-by': { types: ['strings', 'stringArray'] }, 'remove-blocked-by': { types: ['strings', 'stringArray'] },
  },
};
