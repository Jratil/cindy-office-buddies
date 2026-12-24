'use strict';

// Comments on an issue: posting one or a reply, resolving and reopening a thread, deleting one's own. Each write is checked in
// the thread read afterwards, and a comment whose delivery is unknown is never posted again.
const { check, uuid, decode, commentRows, discussion, memberType } = require('../board/records.cjs');
const { ID, displayed, body, target, attempt, jsonOutput, localFlag } = require('./support.cjs');

const COMMENT = /^<(?:comment-)?id>$/;
const flags = {
  'content-stdin': { types: ['bool'] }, parent: { types: ['string'] },
  'idempotency-key': { types: ['string'] }, full: { types: ['bool'] },
};

// Without the flag the CLI folds the replies of resolved threads away.
function commentList(plan, issueId) {
  return ['issue', 'comment', 'list', issueId, ...(localFlag(plan, 'issue comment list', 'full', flags.full) ? ['--full'] : [])];
}

async function comment(ctx) {
  const { params, plan, command, execute, prefix, online } = ctx;
  const { workspaceId, actorId, issueId } = params;
  const { key } = await target(ctx);
  const parentId = params.parentId;
  // A reply goes under a comment of this very issue.
  if (parentId) {
    const rows = commentRows(await command(commentList(plan, issueId)), params);
    check(rows.some(row => uuid(row.id) && row.id.toLowerCase() === parentId), 'STALE');
  }
  const args = [...prefix, 'issue', 'comment', 'add', issueId, '--content-stdin', '--output', 'json'];
  if (parentId) args.push('--parent', parentId);
  const noStart = plan.tree.get('issue comment add').flags.get('no-start');
  if (noStart && !noStart.inherited && noStart.type === 'bool') args.push('--no-start');
  if (plan.capabilities.idempotency) args.push('--idempotency-key', params.requestKey);
  try {
    const sent = await execute(args, 15000, 512 * 1024, { ...online, stdin: params.body });
    check(sent.code === 0);
    const receipt = decode(sent.stdout);
    const row = receipt.comment ?? receipt;
    const id = row.id ?? row.comment_id;
    check(uuid(id) && (row.issue_id === undefined || row.issue_id === issueId) &&
      (row.workspace_id === undefined || row.workspace_id === workspaceId));
    const rows = commentRows(await command(commentList(plan, issueId)), params);
    const matches = rows.filter(item => item.id === id);
    check(matches.length === 1);
    const saved = matches[0];
    check(saved.author_id === actorId && memberType(saved.author_type) &&
      (saved.content ?? saved.body) === params.body &&
      (parentId ? uuid(saved.parent_id) && saved.parent_id.toLowerCase() === parentId : !saved.parent_id));
    const [shown] = discussion([saved], await ctx.people(), 64 * 1024, actorId).comments;
    return { commentId: id.toLowerCase(), issueId, key, ...(shown ? { comment: shown } : {}) };
  } catch {
    // The text may be published by now.
    check(false, 'COMMENT_UNCERTAIN');
  }
}

// A thread is resolved through its first comment.
async function commentState(ctx) {
  const { params, plan, command } = ctx;
  const { issueId, commentId, action } = params;
  const { key } = await target(ctx);
  const findRow = rows => rows.find(row => uuid(row.id) && row.id.toLowerCase() === commentId);
  const row = findRow(commentRows(await command(commentList(plan, issueId)), params));
  check(row, 'STALE');
  if (action === 'delete') {
    check(uuid(row.author_id) && row.author_id.toLowerCase() === params.actorId && memberType(row.author_type), 'NOT_AUTHOR');
  } else check(!uuid(row.parent_id), 'INVALID_PARAMS');
  const resolved = !!(row.resolved_at || row.resolved === true);
  if ((action === 'resolve' && resolved) || (action === 'unresolve' && !resolved)) {
    return { issueId, key, commentId, changed: false };
  }
  const path = 'issue comment ' + action;
  const tried = await attempt(ctx, ['issue', 'comment', action, commentId, ...(jsonOutput(plan, path) ? ['--output', 'json'] : [])],
    'EDIT_UNCERTAIN');
  let done = false;
  try {
    const after = findRow(commentRows(await command(commentList(plan, issueId)), params));
    done = action === 'delete' ? !after : !!after && !!(after.resolved_at || after.resolved === true) === (action === 'resolve');
  } catch { check(false, 'EDIT_UNCERTAIN'); }
  if (!done && tried.refused) throw tried.refused;
  check(done, 'EDIT_UNCERTAIN');
  return { issueId, key, commentId, changed: true };
}

module.exports = {
  rows: [
    { key: 'comment', group: 'discuss', needs: ['detail', 'discussion'], uses: ['issue comment add --content-stdin', 'issue comment add --output'] },
    // Members are enough to mention somebody.
    { key: 'mention', group: 'discuss', cap: 'directory', uses: ['workspace member list --output'] },
    { key: 'reply', group: 'discuss', cap: 'reply', needs: ['comment'], uses: ['issue comment add --parent'] },
    { key: 'resolve', group: 'discuss', cap: 'resolve', needs: ['detail', 'discussion'], uses: ['issue comment resolve', 'issue comment unresolve'] },
    { key: 'deleteComment', group: 'discuss', cap: 'deleteComment', needs: ['detail', 'discussion'], uses: ['issue comment delete'] },
    { key: 'idempotency', group: 'discuss', uses: ['issue comment add --idempotency-key'] },
  ],
  positionals: {
    'issue get': ID, 'issue comment list': ID, 'issue comment add': ID,
    'issue comment delete': COMMENT, 'issue comment resolve': COMMENT, 'issue comment unresolve': COMMENT,
  },
  flags,
  ops: {
    comment: {
      params: ['issueId', 'key', 'body', 'requestKey', 'parentId'],
      validate(p, valid) {
        valid(displayed(p) && typeof p.requestKey === 'string' && /^[a-f0-9]{32}$/.test(p.requestKey) && body(p.body, 10000) &&
          !!p.body.trim() && (p.parentId === undefined || uuid(p.parentId)));
      },
      capability: (syntax, p) => syntax.get && syntax.commentStdin && syntax.comments && (!p.parentId || syntax.reply),
      discovery: 'detail',
      run: comment,
    },
    commentState: {
      params: ['issueId', 'key', 'commentId', 'action'],
      validate(p, valid) {
        valid(displayed(p) && uuid(p.commentId) && ['resolve', 'unresolve', 'delete'].includes(p.action));
      },
      capability: (syntax, p) => syntax.get && syntax.comments && (p.action === 'delete' ? syntax.deleteComment : syntax.resolve),
      run: commentState,
    },
  },
};
