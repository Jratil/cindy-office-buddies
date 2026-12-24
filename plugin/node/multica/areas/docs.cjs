'use strict';

// The knowledge base of the workspace: folders and docs, with the versions and the discussions of a doc. No command deletes a
// doc or a folder, and none starts a discussion.
const { check } = require('../board/records.cjs');
const { object, idOf, line, prose, texts, time, count, rowsOf, each } = require('./support.cjs');

// The longest text of a doc, in characters. A longer one is shown up to here and cannot be changed.
const LONG = 64000;

// A folder or a doc of the tree. `folder` is the one it is in, '' at the top.
const entry = (x, kind) => idOf(x.id) && {
  id: idOf(x.id), kind, title: line(x.title, 300), folder: idOf(kind === 'folder' ? x.parent_id : x.folder_id),
  // A board from before there was a choice shows everything to everybody.
  visibility: line(x.visibility, 40) || 'workspace', updated: time(x.updated_at), ...(kind === 'doc' && { revision: count(x.revision) }),
};

// Folders first, so that a long tree loses docs and never the folders the others are in.
function tree(answer) {
  const { folders = [], docs } = object(answer) ? answer : {};
  check(Array.isArray(folders) && Array.isArray(docs));
  return [...folders.filter(object).map(x => ({ x, kind: 'folder' })), ...docs.filter(object).map(x => ({ x, kind: 'doc' }))];
}

// `cut`: there is more of the text, or the answer came without it, which is no empty doc.
function text(value) {
  if (typeof value !== 'string') return { content: '', cut: true, hidden: ['content'] };
  const whole = value.trim().replace(/\r\n?/g, '\n');
  return { ...texts({ content: whole }, LONG), ...(whole.length > LONG && { cut: true }) };
}

// A version by its number. `people` are all whose changes it holds, `from` is the version a restore went back to.
const version = (x, names) => count(x.number) && {
  id: String(x.number), version: x.number, title: line(x.title, 300), by: names.person(x.author_type, x.author_id),
  people: each(x.contributors, c => names.person(c.type, c.id)), action: line(x.action, 40), from: count(x.action_ref), message: line(x.message, 500),
  at: time(x.updated_at),
};

const TITLE = { flag: 'title', kind: 'line', max: 300, required: true };
const CONTENT = { flag: 'content', kind: 'text', max: LONG, clear: true };
const MESSAGE = { flag: 'message', kind: 'line', max: 500 };
// Moving something between what everybody sees and what only its owner sees has to say so.
const VISIBILITY = { flag: 'visibility', kind: 'choice', values: ['workspace', 'private'] };
const into = flag => ({ flag, kind: 'id', clear: { [flag]: 'root' } });
// The revision that was shown. The board merges a change into what others wrote since, or turns it down as CHANGED when that
// cannot be done or would undo what nobody here has seen.
const REVISION = { flag: 'base-revision', kind: 'number', min: 1, required: true };

module.exports = {
  key: 'docs',
  groups: ['doc'],
  skip: ['doc folder list'],
  reads: {
    list: { run: ['doc', 'list'], rows: tree, row: ({ x, kind }) => entry(x, kind) },
    open: {
      run: ['doc', 'get', '{id}'], names: ['agents'], known: ['workspace_id', 'position'],
      row: (x, names) => ({ ...entry(x, 'doc'), ...text(x.content), versions: count(x.version_count), by: names.person(x.updated_by_type, x.updated_by_id),
        creator: names.person(x.created_by_type, x.created_by_id), created: time(x.created_at) }),
    },
    versions: { run: ['doc', 'history', '{id}'], names: ['agents'], rows: answer => rowsOf(answer, 'versions'), row: version },
    // One of them with its text, to look at before going back to it.
    version: {
      run: ['doc', 'history', '{id}'], options: { version: '{sub}' }, sub: 'any', names: ['agents'], known: ['created_at', 'doc_thread_quote'],
      row: (x, names) => ({ ...version(x, names), ...text(x.content) }),
    },
    comments: {
      run: ['doc', 'comment', 'list', '{id}'], options: { 'include-resolved': true }, names: ['agents'], rows: answer => rowsOf(answer, 'comments'),
      row: (x, names) => idOf(x.id) && { id: idOf(x.id), parent: idOf(x.parent_id), by: names.person(x.author_type, x.author_id), text: prose(x.content, 12000),
        quote: line(x.anchor_quote, 500), resolved: !!x.resolved_at, at: time(x.created_at) },
    },
    find: {
      run: ['doc', 'search', '{query}'], options: { limit: 50 }, rows: answer => rowsOf(answer, 'docs'),
      row: x => idOf(x.id) && { ...entry(x, 'doc'), match: line(x.match_source, 40), snippet: line(x.matched_snippet, 300) },
    },
  },
  acts: {
    create: { run: ['doc', 'create'], makes: true, gives: 'open', fields: { title: TITLE, content: CONTENT, folder: into('folder'), visibility: VISIBILITY, message: MESSAGE } },
    // These three answer without the text, which may hold what somebody else wrote meanwhile.
    edit: { run: ['doc', 'update', '{id}'], after: 'open',
      fields: { content: { ...CONTENT, required: true }, revision: REVISION, title: { ...TITLE, required: false }, message: MESSAGE } },
    rename: { run: ['doc', 'update', '{id}'], after: 'open', known: ['content'], fields: { title: TITLE, revision: REVISION, message: MESSAGE } },
    restore: { run: ['doc', 'restore', '{id}'], after: 'open',
      fields: { version: { flag: 'version', kind: 'number', min: 1, required: true }, revision: REVISION, message: MESSAGE } },
    move: { run: ['doc', 'move', '{id}'], after: 'list', fields: { folder: { ...into('folder'), required: true }, visibility: VISIBILITY } },
    // An answer in a discussion: `parent` is any comment of it. When it is for an agent, that one starts to work.
    comment: { run: ['doc', 'comment', 'add', '{id}'], after: 'comments',
      fields: { parent: { flag: 'parent', kind: 'id', required: true }, text: { flag: 'content', kind: 'text', max: 12000, required: true } } },
    folderCreate: { run: ['doc', 'folder', 'create'], makes: true, after: 'list',
      fields: { title: { ...TITLE, max: 200 }, folder: into('parent'), visibility: VISIBILITY } },
    folderRename: { run: ['doc', 'folder', 'update', '{id}'], after: 'list', fields: { title: { ...TITLE, max: 200 } } },
    folderMove: { run: ['doc', 'folder', 'move', '{id}'], after: 'list', fields: { folder: { ...into('parent'), required: true }, visibility: VISIBILITY } },
  },
};
