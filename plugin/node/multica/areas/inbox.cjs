'use strict';

// The inbox of the person who is signed in. An issue is one row however many notifications it has, and the newest speaks for
// it. An act takes the ID of that one and is for all of them, but for `unread`: the newest alone makes the row unread. What
// becomes of a row is known without asking again, so no act reads a list.
const { object, idOf, line, time, count, rowsOf, each } = require('./support.cjs');

// The newest notification of each issue and how many there are, from a list with the newest first. One about no issue stands
// for itself.
function byIssue(answer) {
  const groups = new Map();
  for (const x of rowsOf(answer, 'items')) {
    const key = object(x) && (idOf(x.issue_id) || idOf(x.id)), group = groups.get(key);
    if (group) group.many++;
    else if (key) groups.set(key, { x, many: 1 });
  }
  return [...groups.values()];
}

function about(x, names) {
  const issue = names.issue(x.issue_id, x.issue_identifier, x.title);
  return issue && { ...issue, title: issue.title || line(x.title) };
}

// Who did it, null for the board itself. The program names them, as in agent:Name, or puts the ID in that place.
function doer(x, names) {
  const person = names.person(x.actor_type, x.actor_id), [, name = ''] = /^[a-z]+:(.+)$/.exec(line(x.actor)) || [];
  return person && { ...person, name: person.name || (idOf(name) ? '' : line(name, 96)) };
}

// What an issue has to say is on its page. One without an issue has no other place for its text.
const notification = ({ x, many }, names) => idOf(x.id) && {
  id: idOf(x.id), kind: line(x.type, 60), issue: about(x, names), title: line(x.title), by: doer(x, names), text: line(x.summary, x.issue_id ? 500 : 2000),
  comment: idOf(x.comment_id), read: x.read === true, count: many, at: time(x.created_at),
};

// Without its option the command would list what is in the inbox now.
const list = (options, needs) => ({ run: ['inbox', 'list'], options, needs, rows: byIssue, row: notification });

// Why the board turned an act down, which the program tells for each notification. After any other words, such as those of a
// lost connection, the change may have been made.
const NO = /^(?:inbox item not found|only notifications on an issue|an archived notification|until must|inbox access requires)\b/i;
const refused = ({ failed }) => {
  const [first = ''] = each(failed, x => line(x.error));
  return NO.test(first) ? first : '';
};
// Options for the inbox as a whole, or for an issue in place of a notification.
const WHOLE = ['all', 'read', 'completed', 'yes', 'issue'];
const act = (verb, more) => ({ run: ['inbox', verb, '{id}'], nothing: refused, known: WHOLE, ...more });

module.exports = {
  key: 'inbox',
  groups: ['inbox'],
  reads: {
    list: list({}, []),
    unread: list({ unread: true }, ['unread']),
    // The program reads the archive to its end, page by page, so it is only asked for the last month.
    archived: { ...list({ archived: true, since: '30d' }, ['archived']), days: 'since', ms: 45000 },
    snoozed: {
      run: ['inbox', 'list'], options: { snoozed: true }, needs: ['snoozed'], rows: answer => rowsOf(answer, 'items'),
      row: (x, names) => idOf(x.id) && { id: idOf(x.id), issue: about(x, names), until: time(x.snoozed_until), since: time(x.snoozed_at), count: count(x.updates) },
    },
    // How many rows are unread, from the summary of all workspaces, which leaves out one without any. The plain number counts
    // single notifications.
    count: {
      run: ['inbox', 'count'], others: ['workspaces'], known: ['unread'],
      row: x => {
        const all = each(x.workspaces, w => ({ id: idOf(w.workspace_id), unread: count(w.count) ?? 0 })), here = idOf(x.workspace_id);
        const sum = list => list.reduce((n, w) => n + w.unread, 0);
        return { unread: here && Array.isArray(x.workspaces) ? sum(all.filter(w => w.id === here)) : count(x.unread), elsewhere: sum(all.filter(w => w.id !== here)) };
      },
    },
  },
  acts: {
    read: act('read'),
    unread: act('unread'),
    archive: act('archive'),
    restore: act('unarchive'),
    // A moment with its time zone, 2026-03-02T09:00:00+08:00, or a span such as 3h, 1d or 1w.
    snooze: act('snooze', { fields: { until: { flag: 'until', kind: 'line', max: 40, required: true } } }),
    wake: act('unsnooze'),
    // It cannot be taken back: nothing tells which ones were unread.
    allRead: { run: ['inbox', 'read'], options: { all: true, yes: true }, needs: ['all'], danger: true, known: WHOLE },
  },
};
