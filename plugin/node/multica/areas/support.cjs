'use strict';

// What the files of the areas build their rows from. Every value of an answer goes through one of these: text is cleaned and
// cut, and a value of another type than expected becomes the empty one ('' or null), never an error.
const { check, idOf, object, issue, color } = require('../board/records.cjs');
const { date, time } = require('../board/sections.cjs');
const { untrusted } = require('../board/extras.cjs');

// One line of text.
const line = (value, max = 200) => typeof value === 'string' ? untrusted(value.slice(0, max * 4).replace(/\s+/g, ' '), max) : '';

// A text that names a record by itself, such as the address of a repository. '' for one that is not shown as it is or that a
// command would take for an option.
const asId = value => line(value, 500) === value && !value.startsWith('-') ? value : '';

// Text with its line breaks.
const prose = (value, max = 24000) => untrusted(value, max);

// Texts the page may offer to change, by the name of their field. `hidden` names those that are not shown whole: saving what
// is shown would lose the rest, so the service refuses to.
function texts(values, max = 24000) {
  const out = {}, hidden = [];
  for (const [name, value] of Object.entries(values)) {
    out[name] = prose(value, max);
    if (typeof value === 'string' && out[name] !== value.trim().replace(/\r\n?/g, '\n')) hidden.push(name);
  }
  return hidden.length ? { ...out, hidden } : out;
}

// A calendar day as YYYY-MM-DD.
const day = value => date(value).slice(0, 10);

const count = value => Number.isSafeInteger(value) && value >= 0 ? value : null;

// A state in the window's own words. One it has no word for is passed on as it is.
const word = (words, value) => typeof value === 'string' && Object.hasOwn(words, value) ? words[value] : line(value, 40);

// A web address without a sign-in in it.
const link = value => typeof value === 'string' && value.length <= 2048 && /^https?:\/\/[^\s@\\]+$/i.test(value) ? value : '';

function rowsOf(answer, key) {
  const rows = Array.isArray(answer) ? answer : object(answer) ? answer[key] ?? answer.items : null;
  check(Array.isArray(rows));
  return rows;
}

// An issue as the list of issues makes its rows, null for one that cannot be read.
function issueRow(x, names) {
  const who = names.person(x.assignee_type, x.assignee_id);
  try {
    return { ...issue(x, { workspaceId: idOf(x.workspace_id), actorId: names.me }), ...(who?.name && { assignee: who.name }),
      ...(who && { assigneeKind: who.kind }) };
  } catch { return null; }
}

// The records of a list inside a record, as `make` reads them.
const each = (list, make) => Array.isArray(list) ? list.filter(object).map(make).filter(Boolean) : [];

// The agents, without the archived ones, that have an ID among their `skills` or `machines`, or null when no agent is known.
// Looked up once for all rows of an answer, which share their `names`.
const having = new WeakMap();
function agentsWith(names, list, id) {
  if (!having.has(names)) having.set(names, {});
  const made = having.get(names);
  if (!(list in made)) {
    const agents = names.all('agents'), found = new Map();
    for (const agent of agents) {
      if (!agent.archived) for (const key of agent[list]) found.has(key) ? found.get(key).push(agent) : found.set(key, [agent]);
    }
    made[list] = agents.length ? found : null;
  }
  return made[list] && (made[list].get(id) || []);
}

// "login@host" names a person. The host alone stays.
const withoutLogin = text => text.replace(/[^\s@()]+@(?=[^\s@()])/g, '');

// The host of a runtime, without sign-in name and domain. A runtime is called "Tool (host)" and says "host · version of the
// tool" about itself, or the version alone.
function hostOf(x) {
  const [told] = line(x.device_info).split(' · '), named = /\(([^()]+)\)$/.exec(line(x.name))?.[1];
  const host = withoutLogin(named || (told === line(x.metadata?.version) ? '' : told));
  // An address in numbers has no domain.
  return /^[\w-]+(?:\.[\w-]+)*\.[\w-]*[a-z][\w-]*$/i.test(host) ? host.split('.')[0] : host;
}

// The machines behind a list of runtimes, one for each tool on a machine: [{id, name, runtimes}]. Its daemon joins them; a
// runtime without one is a machine by itself. A machine goes by the name a person gave it, or by its host. Naming it names
// all of its runtimes, so a name that only one of several has is that one's.
function machinesOf(runtimes) {
  const machines = new Map();
  for (const x of each(runtimes, x => idOf(x.id) && x)) {
    const id = idOf(x.daemon_id) || asId(x.daemon_id) || idOf(x.id);
    if (!machines.has(id)) machines.set(id, { id, name: '', runtimes: [] });
    machines.get(id).runtimes.push(x);
  }
  for (const machine of machines.values()) {
    const { runtimes: all } = machine, given = all.map(x => withoutLogin(line(x.custom_name, 96))).filter(Boolean);
    machine.name = given.find(name => given.filter(other => other === name).length >= Math.min(2, all.length)) ||
      all.map(hostOf).find(Boolean) || withoutLogin(line(all[0].name, 96));
  }
  return [...machines.values()];
}

module.exports = {
  object, idOf, asId, line, prose, texts, time, day, count, color, word, link, rowsOf, issueRow, each, agentsWith, withoutLogin, machinesOf,
};
