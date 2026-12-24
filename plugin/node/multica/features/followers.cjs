'use strict';

// Following an issue: whoever is signed in, or another member or agent.
const { check, uuid, directoryRows } = require('../board/records.cjs');
const { subscriberRows, unnamedAgents } = require('../board/extras.cjs');
const { ID, NONE, displayed, target, attempt, settle, namer, jsonOutput } = require('./support.cjs');

async function subscribe(ctx) {
  const { params, command, plan } = ctx;
  const { issueId, action, userId } = params;
  const { key } = await target(ctx);
  let kind = 'member', id = params.actorId;
  if (userId) {
    // Somebody else must be in the lists as they are now.
    const member = directoryRows('member', ctx.members, params).some(x => x.id === userId);
    if (params.kind === 'member' || (!params.kind && member)) check(member, 'STALE');
    else {
      check(jsonOutput(plan, 'agent list'), 'CLI_UNSUPPORTED');
      check(directoryRows('agent', await command(['agent', 'list']), params).some(x => x.id === userId), 'STALE');
      kind = 'agent';
    }
    id = userId;
  }
  const people = namer(ctx);
  const read = async () => {
    const data = await command(['issue', 'subscriber', 'list', issueId]);
    return subscriberRows(data, params, await people(unnamedAgents(data)));
  };
  const following = list => list.present.has(kind + ':' + id);
  const before = await read();
  if (following(before) === (action === 'add')) return { issueId, key, changed: false, subscribers: before.rows };
  const tried = await attempt(ctx, ['issue', 'subscriber', action, issueId, ...(userId ? ['--user-id=' + userId] : [])], 'EDIT_UNCERTAIN');
  const after = await settle(read, found => following(found) === (action === 'add'), tried, 'EDIT_UNCERTAIN');
  return { issueId, key, changed: true, subscribers: after.rows };
}

module.exports = {
  rows: [
    { key: 'subscribe', group: 'edit', cap: 'subscribe', needs: ['detail'], uses: ['issue subscriber add --user-id', 'issue subscriber remove --user-id',
      'issue subscriber list --output'] },
  ],
  positionals: { 'issue get': ID, 'issue subscriber add': ID, 'issue subscriber remove': ID, 'issue subscriber list': ID, 'agent list': NONE },
  flags: { 'user-id': { types: ['string'] } },
  ops: {
    subscribe: {
      params: ['issueId', 'key', 'action', 'userId', 'kind'],
      validate(p, valid) {
        valid(displayed(p));
        valid(['add', 'remove'].includes(p.action) && (p.userId === undefined || uuid(p.userId)) &&
          (p.kind === undefined || (p.userId !== undefined && ['member', 'agent'].includes(p.kind))));
      },
      capability: syntax => syntax.get && syntax.subscribe,
      run: subscribe,
    },
  },
};
