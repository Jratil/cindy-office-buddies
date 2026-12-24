'use strict';

// The skills of the workspace: what each one says, its files, where it came from and which agents use it.
const { object, idOf, line, texts, time, count, link, rowsOf, each, agentsWith } = require('./support.cjs');

// The longest text of a skill or of one of its files, in characters. A longer one is shown up to here.
const LONG = 64000;
// Time limits. The texts of a skill come with those of all its files, and a search and an import ask other sites. The program
// itself waits a minute for an import; cut off before, nobody would know how it ended.
const SLOW = 45000, SEARCH = 30000, IMPORT = 65000;

const FROM = { runtime_local: 'local', github: 'github', gitlab: 'gitlab' };

// Where a skill came from: {kind, text}. One copied from a computer names the tool it was for and not its folder, which holds
// the name of a person. A store goes by its name and the version it gave out. What came from nowhere was made here.
function origin(config) {
  const x = object(config?.origin) ? config.origin : {}, kind = Object.hasOwn(FROM, x.type) ? FROM[x.type] : '';
  const part = name => line(x[name], 120);
  if (kind === 'local') return { kind, text: part('provider') };
  const [, host = '', path = ''] = /^https?:\/\/(?:www\.)?([^/?#]+)\/?([^?#]*)/i.exec(link(x.source_url)) || [];
  if (kind) {
    // The address of a file begins with that of its repository.
    const repository = path.split(/(?:^|\/)(?:-|tree|blob|raw)(?:\/|$)/)[0].replace(/(?:\.git)?\/*$/, '');
    return { kind, text: part('owner') && part('repo') ? part('owner') + '/' + part('repo') : line(repository, 120) };
  }
  if (host) return { kind: 'url', text: line([host, path].filter(Boolean).join('/'), 160) };
  const store = part('source') || part('type');
  return store ? { kind: 'store', text: [store, part('version')].filter(Boolean).join(' ') } : { kind: 'made', text: '' };
}

function skill(x, names) {
  const id = idOf(x.id);
  return id && { id, name: line(x.name, 120), note: line(x.description), from: origin(x.config),
    users: agentsWith(names, 'skills', id)?.length ?? null, updated: time(x.updated_at) };
}

// The text of a skill or a file, with the shorter ones beside it. `cut`: there is more of it, or the answer came without it.
function content(x, beside) {
  const there = typeof x.content === 'string', whole = there ? x.content.trim().replace(/\r\n?/g, '\n') : '';
  const shown = texts({ ...beside, content: whole }, LONG);
  return { ...shown, ...(!there && { hidden: [...(shown.hidden || []), 'content'] }), ...((!there || whole.length > LONG) && { cut: true }) };
}

const file = x => idOf(x.id) && { id: idOf(x.id), path: line(x.path, 500),
  size: count(x.size) ?? (typeof x.content === 'string' ? Buffer.byteLength(x.content) : null) };

const TEXT = { flag: 'content', kind: 'text', max: LONG };
// The revision that was shown, where the board counts them. A change that would undo a newer one is turned down as CHANGED.
const REVISION = { flag: 'base-revision', kind: 'number', min: 1 };
const FIELDS = {
  name: { flag: 'name', kind: 'line', max: 120 },
  note: { flag: 'description', kind: 'text', max: 4000, clear: true },
  content: TEXT,
  // Who may open it: everybody in the workspace, or the members named, all of them each time.
  access: { flag: 'visibility', kind: 'choice', values: ['workspace', 'members'] },
  viewers: { flag: 'visible-to', kind: 'people', of: ['member'], clear: true },
};
const PATH = { flag: 'path', kind: 'line', required: true }, BODY = { ...TEXT, required: true };
// Settings as JSON, among them where the skill came from.
const KNOWN = ['config'];
// Ends of a command that wrote nothing: the source cannot be had, the name is taken.
const SOURCE = /^(?:Skill (?:import|refresh) failed: |[^\n]*\b(?:already exists|only the skill creator|no longer (?:exists|matches))\b)[^\n]*/im;

module.exports = {
  key: 'skills',
  groups: ['skill'],
  reads: {
    list: { run: ['skill', 'list'], names: ['agents'], rows: answer => rowsOf(answer, 'skills'), row: skill },
    open: {
      run: ['skill', 'get', '{id}'], options: { 'with-content': true }, names: ['agents'], ms: SLOW,
      known: ['workspace_id', 'content_size', 'content_hash', 'restricted', 'enabled'],
      // An import answers with the skill inside a report.
      pick: answer => object(answer?.skill) ? answer.skill : answer,
      row: (x, names) => {
        const made = skill(x, names), viewers = Array.isArray(x.visible_to) ? x.visible_to : [];
        return made && {
          ...made, ...content(x, { note: x.description }), files: each(x.files, file).slice(0, 1000),
          people: (agentsWith(names, 'skills', made.id) || []).map(agent => names.person('agent', agent.id)),
          ...(x.visibility && { access: line(x.visibility, 40), viewers: viewers.map(id => names.person('member', id)).filter(Boolean) }),
          revision: count(x.revision), creator: names.person('member', x.created_by), created: time(x.created_at),
        };
      },
    },
    // No command reads one file, so it is taken out of all of them and the others are let go.
    file: {
      run: ['skill', 'files', 'list', '{id}'], options: { 'with-content': true }, sub: 'uuid', ms: SLOW,
      known: ['skill_id', 'size', 'content_hash', 'created_at', 'updated_at'],
      pick: (answer, { sub }) => rowsOf(answer, 'files').find(x => idOf(x?.id) === sub),
      row: x => ({ id: idOf(x.id), ...content(x, { path: x.path }) }),
    },
    // Public skills. `count` is how often one was installed.
    find: {
      run: ['skill', 'search', '{query}'], ms: SEARCH, rows: answer => rowsOf(answer, 'results'),
      row: x => line(x.name, 120) && { name: line(x.name, 120), note: line(x.description, 300), source: line(x.source, 40), url: link(x.url),
        count: count(x.install_count), stars: count(x.github_stars) },
    },
  },
  acts: {
    create: { run: ['skill', 'create'], makes: true, gives: 'open', known: KNOWN, fields: { ...FIELDS, name: { ...FIELDS.name, required: true } } },
    update: { run: ['skill', 'update', '{id}'], some: true, gives: 'open', known: KNOWN, fields: { ...FIELDS, revision: REVISION } },
    delete: { run: ['skill', 'delete', '{id}'], danger: true, options: { yes: true } },
    // From an address only, never from this computer. `conflict` is what to do when there is a skill of that name.
    import: {
      run: ['skill', 'import'], makes: answer => answer.skill?.id ?? answer.id, gives: 'open', ms: IMPORT, nothing: SOURCE,
      note: answer => answer.reason,
      fields: {
        url: { flag: 'url', kind: 'url', required: true },
        conflict: { flag: 'on-conflict', kind: 'choice', values: ['fail', 'rename', 'overwrite', 'skip'] },
      },
    },
    // Puts what its source has now in place of its texts and files.
    refresh: { run: ['skill', 'refresh', '{id}'], gives: 'open', ms: IMPORT, nothing: SOURCE },
    // One command writes the file of a path, new or not. `fileSave` names the file, so that one shown in part is not replaced
    // by that part. A new file has a `text`, because `content` would be that of the skill.
    fileAdd: { run: ['skill', 'files', 'upsert', '{id}'], after: 'open', fields: { path: PATH, text: BODY, revision: REVISION } },
    fileSave: { run: ['skill', 'files', 'upsert', '{id}'], sub: 'uuid', after: 'open',
      fields: { path: PATH, content: BODY, revision: REVISION } },
    fileDelete: { run: ['skill', 'files', 'delete', '{id}', '{sub}'], danger: true, after: 'open', fields: { revision: REVISION } },
    // Which agents have it stands with each of them, so the command is theirs. `sub` is the agent.
    agentAdd: { run: ['agent', 'skills', 'add', '{sub}'], options: { 'skill-ids': '{id}' }, after: 'open' },
    agentRemove: { run: ['agent', 'skills', 'remove', '{sub}'], options: { 'skill-ids': '{id}' }, after: 'open' },
  },
};
