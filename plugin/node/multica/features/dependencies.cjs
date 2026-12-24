'use strict';

// What an issue waits for: another issue of the workspace, added or removed one at a time. Both lists come with the issue.
const { uuid, issue, check } = require('../board/records.cjs');
const { dependencyLists, hasDependencies } = require('../board/extras.cjs');
const { ID, displayed, target, attempt, settle } = require('./support.cjs');

async function blocker(ctx) {
  const { params, command } = ctx;
  const { issueId, action, blockerId } = params;
  const { key, row } = await target(ctx);
  // A server older than its CLI leaves the lists out. Nothing could be checked afterwards, so nothing is sent.
  check(hasDependencies(row), 'UNSUPPORTED');
  const read = async () => dependencyLists((await target(ctx)).row, params);
  const lists = found => ({ blockedBy: found.blockedBy, blocking: found.blocking });
  const before = dependencyLists(row, params);
  if (before.waits.has(blockerId) === (action === 'add')) return { issueId, key, changed: false, dependencies: lists(before) };
  if (action === 'add') {
    // Two issues never wait for each other.
    check(!before.blocks.has(blockerId), 'INVALID_PARAMS');
    const other = await command(['issue', 'get', blockerId], { optionalKey: true });
    check(other !== null, 'STALE');
    issue(other, { ...params, issueId: blockerId });
  } else {
    // A wait that follows from the stage or parent ends when those change, never by removing it.
    check(!before.derived.has(blockerId), 'DERIVED_WAIT');
  }
  const change = ['issue', 'update', issueId, (action === 'add' ? '--blocked-by=' : '--remove-blocked-by=') + blockerId, '--no-start'];
  const tried = await attempt(ctx, change, 'EDIT_UNCERTAIN');
  const after = await settle(read, found => found.waits.has(blockerId) === (action === 'add'), tried, 'EDIT_UNCERTAIN');
  return { issueId, key, changed: true, dependencies: lists(after) };
}

module.exports = {
  rows: [
    { key: 'blockers', group: 'edit', cap: 'blockers', needs: ['detail', 'dependencies'],
      uses: ['issue update --blocked-by', 'issue update --remove-blocked-by', 'issue update --no-start'] },
  ],
  positionals: { 'issue get': ID, 'issue update': ID },
  flags: {
    'blocked-by': { types: ['strings', 'stringArray'] }, 'remove-blocked-by': { types: ['strings', 'stringArray'] }, 'no-start': { types: ['bool'] },
  },
  ops: {
    blocker: {
      params: ['issueId', 'key', 'action', 'blockerId'],
      validate(p, valid) {
        valid(displayed(p));
        valid(['add', 'remove'].includes(p.action) && uuid(p.blockerId) && p.blockerId.toLowerCase() !== p.issueId.toLowerCase());
      },
      capability: syntax => syntax.get && syntax.blockers,
      run: blocker,
    },
  },
};
