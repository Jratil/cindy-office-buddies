'use strict';

// The labels of an issue, one command for each that is added or removed.
const { check, labelRows, listOf } = require('../board/records.cjs');
const { ID, NONE, UNCERTAIN, displayed, ids, target, list } = require('./support.cjs');

const LABEL = /^<(?:issue-)?id> <(?:label-)?id>$/;

function issueLabels(data, params) {
  const rows = labelRows(listOf(data, 'labels', params.workspaceId), params.workspaceId);
  check(rows);
  return rows;
}

async function labels(ctx) {
  const { params, command, submit } = ctx;
  const { issueId } = params;
  const { key } = await target(ctx);
  const known = new Set((await list(ctx, 'label', ['label', 'list'])).map(x => x.id));
  check([...params.add, ...params.remove].every(id => known.has(id)), 'STALE');
  const current = new Set(issueLabels(await command(['issue', 'label', 'list', issueId]), params).map(x => x.id));
  const writes = [...params.add.filter(id => !current.has(id)).map(id => ['add', id]),
    ...params.remove.filter(id => current.has(id)).map(id => ['remove', id])];
  let refused = null;
  for (const [verb, id] of writes) {
    let failed = false;
    try { await submit(['issue', 'label', verb, issueId, id]); }
    catch (error) {
      if (UNCERTAIN.includes(error.code)) check(false, 'EDIT_UNCERTAIN');
      if (error.code === 'REFUSED') refused = error;
      failed = true;
    }
    if (failed) break;
  }
  let after, done = false, same = false;
  try {
    after = issueLabels(await command(['issue', 'label', 'list', issueId]), params);
    const found = new Set(after.map(x => x.id));
    done = params.add.every(id => found.has(id)) && params.remove.every(id => !found.has(id));
    same = found.size === current.size && [...found].every(id => current.has(id));
  } catch { check(false, 'EDIT_UNCERTAIN'); }
  // The reason alone would hide that some of them were changed.
  if (!done && refused && same) throw refused;
  check(done, 'EDIT_UNCERTAIN');
  return { issueId, key, labels: after };
}

module.exports = {
  rows: [
    { key: 'labels', group: 'edit', cap: 'labels', needs: ['detail'], uses: ['issue label add', 'issue label remove', 'issue label list --output', 'label list --output'] },
  ],
  positionals: { 'issue get': ID, 'issue label add': LABEL, 'issue label remove': LABEL, 'issue label list': ID, 'label list': NONE },
  ops: {
    labels: {
      params: ['issueId', 'key', 'add', 'remove'],
      validate(p, valid) {
        valid(displayed(p) && ids(p.add, 20) && ids(p.remove, 20) && p.add.length + p.remove.length > 0 &&
          !p.add.some(id => p.remove.includes(id)));
      },
      capability: syntax => syntax.get && syntax.labels,
      run: labels,
    },
  },
};
