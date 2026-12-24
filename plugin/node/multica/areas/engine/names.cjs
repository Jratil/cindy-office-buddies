'use strict';

// Names for the IDs in an answer. Members come from the account checks. Everything else needs a list, which is read when a
// row asks for something it would tell, and again after a minute at the earliest. Only names and a few facts are kept.
const { KEY, memberType } = require('../../board/records.cjs');
const { object, idOf, line, rowsOf, each, machinesOf } = require('../support.cjs');
const { answers, chosen } = require('./help.cjs');
const { ownRows, ask } = require('./run.cjs');

const TTL = 60 * 1000;
const MOST = 2000;
// Ends that leave names out of an answer. After the last two the list is asked for again the next time.
const WITHOUT = ['REFUSED', 'NOT_ALLOWED', 'GONE', 'CLI_UNSUPPORTED', 'SCHEMA_UNKNOWN', 'UNKNOWN', 'TIMEOUT', 'BUSY'];
const AGAIN = ['TIMEOUT', 'BUSY'];

// The machines an agent runs on, the one it was given first.
const runsOn = agent => [...new Set([agent.runtime_id, ...(Array.isArray(agent.runtime_ids) ? agent.runtime_ids : [])].map(idOf).filter(Boolean))];

// Each list: its command, the options it is asked with where the command has them, and what is kept of a row. `rows` works on
// all of them first, where one alone does not tell enough.
const LISTS = {
  agents: { run: ['agent', 'list'], options: { 'include-archived': true }, key: 'agents',
    keep: x => ({ name: line(x.name, 96), machines: runsOn(x), skills: each(x.skills, s => idOf(s.id)),
      ...(x.status === 'working' && { busy: true }), ...(x.archived_at && { archived: true }) }) },
  squads: { run: ['squad', 'list'], key: 'squads', keep: x => ({ name: line(x.name, 96), leader: idOf(x.leader_id) }) },
  // Every runtime by the name of its machine, which they share.
  machines: { run: ['runtime', 'list'], key: 'runtimes',
    rows: list => machinesOf(list).flatMap(({ name, runtimes }) => runtimes.map(x => ({ ...x, name }))),
    keep: x => ({ name: x.name, provider: line(x.provider, 40), online: x.status === 'online' }) },
  projects: { run: ['project', 'list'], key: 'projects', keep: x => ({ name: line(x.title, 128) || line(x.name, 128) }) },
  labels: { run: ['label', 'list'], key: 'labels', keep: x => ({ name: line(x.name, 96) }) },
  // One page, the newest issues first: what is named today was mostly made lately.
  issues: { run: ['issue', 'list'], key: 'issues',
    options: { limit: 100, sort: 'created_at', direction: 'desc', 'include-closed': true, fields: 'id,identifier,title' },
    keep: x => KEY.test(x.identifier) && { key: x.identifier, title: line(x.title) } },
};

function createNames({ now }) {
  let scope = '', workspace = '', me = '', lists = new Map();

  function fresh(kind) {
    const list = lists.get(kind), age = list ? now() - list.at : -1;
    return age >= 0 && age < TTL ? list.entries : null;
  }

  function fill(kind, answer) {
    const { key, keep, rows = list => list } = LISTS[kind], entries = new Map();
    ownRows(answer, workspace);
    for (const x of rows(rowsOf(answer, key))) {
      const id = object(x) && idOf(x.id), kept = id && keep(x);
      if (kept) entries.set(id, kept);
      if (entries.size === MOST) break;
    }
    lists.set(kind, { at: now(), entries });
  }

  return {
    // Another account, workspace or program has other names.
    use(params) {
      const { directory, fingerprint, api, profile, actorId, workspaceId } = params;
      const next = JSON.stringify([directory, fingerprint, api, profile, actorId, workspaceId]);
      if (next !== scope) lists = new Map();
      scope = next;
      workspace = workspaceId;
      me = actorId;
    },
    // After a change by a command such as `squad update` its list may tell something else. What belongs to a record, as in
    // `squad member add`, is in no list here, except for the skills of an agent.
    forget(path) {
      const [group, ...rest] = path.split(' ');
      if (rest.length > 1 && !path.startsWith('agent skills ')) return;
      for (const kind of Object.keys(LISTS)) if (LISTS[kind].run[0] === group) lists.delete(kind);
    },

    // An answer that was read anyway and is one of the lists.
    learn(run, answer) {
      const kind = Object.keys(LISTS).find(name => LISTS[name].run.join(' ') === run.join(' '));
      if (kind) fill(kind, answer);
    },

    async load(kind, ctx, help) {
      const { run, options } = LISTS[kind];
      // Asked for once, whatever comes of it.
      lists.set(kind, { at: now(), entries: new Map() });
      const node = await help.get(run.join(' '), ctx.execute);
      if (!node || !answers(node)) return;
      try { fill(kind, await ask(ctx, [...run, ...chosen(node, options).args])); }
      catch (error) {
        if (!WITHOUT.includes(error.code)) throw error;
        if (AGAIN.includes(error.code)) lists.delete(kind);
      }
    },

    // What the rows of one answer ask. `lacks` collects the lists they asked for in vain.
    look(members) {
      const lacks = new Set();
      let people;
      const entry = (kind, id) => {
        const list = fresh(kind);
        if (!list) lacks.add(kind);
        return list?.get(id);
      };
      const member = id => {
        people ||= new Map(members.filter(object).map(x => [idOf(x.user_id), line(x.name ?? x.user?.name, 96)]));
        return people.get(id) || '';
      };
      const names = {
        // The ID of the person who is signed in.
        me,
        // {kind, id, name}, null for nobody. The name is '' for somebody the board does not list any more.
        person(kind, value) {
          const id = idOf(value);
          if (!id) return null;
          if (memberType(kind)) return { kind: 'member', id, name: member(id) };
          return kind === 'agent' || kind === 'squad' ? { kind, id, name: entry(kind + 's', id)?.name || '' } : null;
        },
        // {id, key, title}, null for none. An answer that names the issue itself needs no list.
        issue(value, key, title) {
          const id = idOf(value);
          if (!id) return null;
          if (typeof key === 'string' && KEY.test(key)) return { id, key, title: line(title) };
          const known = entry('issues', id);
          return { id, key: known?.key || '', title: known?.title || '' };
        },
        project(value) {
          const id = idOf(value);
          return id ? { id, name: entry('projects', id)?.name || '' } : null;
        },
        // The facts kept of an agent, a squad or a machine, undefined when it is not known.
        fact: (kind, value) => entry(kind, idOf(value)),
        // All of a list, as [{id, …facts}].
        all: kind => { entry(kind, ''); return [...(fresh(kind) || [])].map(([id, kept]) => ({ id, ...kept })); },
      };
      return { names, lacks };
    },
  };
}

module.exports = { createNames, LISTS };
