'use strict';

// The areas of the window: the kinds of records a board has besides its issues, such as agents and squads. An area is one
// file with facts: which command lists its records, what a row is made of, which options a change takes. The engine here
// learns from the program's help what of it is there, checks every request, runs the commands and reads the answers. So a
// newer program shows its new commands, options and fields without a new version of a file, and an older one offers less.
//
// TO ADD AN AREA, write its file and list it in FILES. It runs nothing and knows no account and no version. A long text that a
// command reads from standard input also needs its option in TEXTS of ../../shared/isolation.cjs.
//
//   module.exports = {
//     key: 'labels',               // its name in requests
//     groups: ['label'],           // command groups whose other commands the page offers, …
//     skip: ['label merge'],       // … but for these. A group that another area names belongs to that one
//     reads: {
//       list: {
//         run: ['label', 'list'],  // plain words, then places: {id}, {sub}, {query}
//         options: { limit: 100 }, // sent where the command has them: true for a switch, a number, a text, or a place, without
//                                  // whose option the command is not used
//         rows: answer => rowsOf(answer, 'labels'),
//         row: (x, names, asked) => ({ id: idOf(x.id), name: line(x.name) }),
//         names: ['agents'],       // lists that may be read for names, the most needed first
//       },
//       open: { run: ['label', 'get', '{id}'], row: …, known: ['workspace_id'] },
//     },
//     acts: {
//       create: { run: ['label', 'create'], makes: true, gives: 'open', fields: { name: { flag: 'name', kind: 'line', required: true } } },
//       update: { run: ['label', 'update', '{id}'], some: true, gives: 'open', fields: { … } },
//       remove: { run: ['label', 'delete', '{id}'], danger: true },
//     },
//   };
//
// A READ is a list (`rows` takes the rows out of the answer, `row` makes each one, null leaves it out) or one record (`row`
// alone, of the answer or of what `pick(answer, asked)` finds in it). The `id` of a record is the one it was asked for, that
// of {sub} for a part of another record; a record without an ID of its own repeats it.
// - `row(x, names, asked)`: `names` tells who an ID is (engine/names.cjs). A list is only read for it when a row asks for
//   something it would tell, and one read never runs more than three commands. `asked` is {id, sub, query, days}.
// - `needs`: options, of an act as well, without which the command would answer or do something else and is not used.
// - `others`: lists of the answer that are about other workspaces too. Such a row anywhere else makes the answer useless.
// - `known`: fields of a record left out on purpose. Any other plain one that `row` never looks at goes along as `more`.
// - `days`: the option for the number of days, or ['days', -1] for a command that counts today besides them.
// - `id`, `sub`: 'any' for one that need not be a UUID, 'uuid' for one that only `pick` needs. `ms`: a longer time limit.
//
// AN ACT is one command that changes something.
// - `fields`: name → { flag | place: true, kind, required, … }. `flag` is the option, `place` puts the value among the
//   arguments, in the order of the fields. The kinds are in engine/values.cjs; `max` is also the length of a text. Help rarely
//   marks what a command needs, so `required` says it.
//   `values` of a choice: a list, or the page's word → the program's, or → a set of options ({ 'some-flag': 'x' }).
//   A person: `of` the kinds it may be, `type` the option for the kind, or `flag: { agent: 'agent', squad: 'squad-id' }`.
//   `clear`: how a field is emptied. true for an empty value, or the option that does it ('clear-label'), or options with
//   what stands for nothing ({ folder: 'root' }), or with `place` the word for it ('none'). A required one has to be named.
// - `some`: needs at least one value. `makes`: its answer names a new record under `id`, or where a function finds it.
//   `danger`: the page asks first. `wakes`: an agent starts to work.
// - `gives: 'open'`: the command answers with the record as that read makes it. `after: 'open'`: that read is run afterwards.
//   Either way the page gets the new state with the act.
// - `known`: options left out on purpose. Any other one is offered to the page under its own name.
// - `note(answer)`: a line to show afterwards. `nothing`: a pattern for what the command says when it ran well and still did
//   nothing, or a function (answer, code) that reads it from the JSON.
const { check, uuid } = require('../board/records.cjs');
const { label, privateKey } = require('../board/sections.cjs');
const { classify, runArgs } = require('../cli/scan.cjs');
const { usesByPath } = require('../features/index.cjs');
const { createHelp, answers, takes, chosen } = require('./engine/help.cjs');
const { createNames, LISTS } = require('./engine/names.cjs');
const { own, ownRows, ask, tell } = require('./engine/run.cjs');
const { KINDS, plainId, parse, optionsOf, offer, describe, send, offered } = require('./engine/values.cjs');
const { object, line } = require('./support.cjs');

const FILES = [
  require('./agents.cjs'),
  require('./squads.cjs'),
  require('./automations.cjs'),
  require('./projects.cjs'),
  require('./wakeups.cjs'),
  require('./metadata.cjs'),
  require('./skills.cjs'),
  require('./machines.cjs'),
  require('./people.cjs'),
  require('./labels.cjs'),
  require('./properties.cjs'),
  require('./repos.cjs'),
  require('./tools.cjs'),
  require('./workspace.cjs'),
  require('./inbox.cjs'),
  require('./docs.cjs'),
  require('./views.cjs'),
  require('./quickActions.cjs'),
];

const ROWS = 500, FACTS = 20;
// The commands of one read besides the account checks, and the largest reply in bytes.
const COMMANDS = 3, REPLY = 700 * 1024;
const NAME = /^[a-z][a-zA-Z]{0,31}$/, WORD = /^[a-z][a-z0-9_-]{0,47}$/, OPTION = /^--[a-z0-9][a-z0-9-]{0,63}$/;
const PLACES = ['{id}', '{sub}', '{query}'];
const SECRETS = /(?:^| )(?:env|secrets?|tokens?|credentials?|passwords?)(?: |$)/;

const pathOf = run => run.filter(word => !PLACES.includes(word)).join(' ');
// Whether a request has to name something for a command.
const wants = (spec, place) => [...spec.run, ...Object.values(spec.options || {})].includes('{' + place + '}') || spec[place] !== undefined;
const filled = (word, asked) => PLACES.includes(word) ? asked[word.slice(1, -1)] ?? word : word;

// ---- The files ----

const FIELDS = {
  area: ['key', 'groups', 'skip', 'reads', 'acts'],
  read: ['run', 'options', 'needs', 'rows', 'row', 'pick', 'names', 'known', 'days', 'others', 'id', 'sub', 'ms'],
  act: ['run', 'options', 'needs', 'fields', 'some', 'makes', 'danger', 'wakes', 'gives', 'after', 'known', 'note', 'nothing', 'id', 'sub', 'ms'],
  field: ['flag', 'type', 'place', 'kind', 'required', 'values', 'of', 'clear', 'min', 'max', 'any'],
};

// A file with a mistake never loads, so it shows at the first test and not on somebody's board.
function checked(files) {
  const areas = Object.create(null);
  for (const area of files) {
    const fail = message => { throw new Error('areas: ' + (area?.key || 'a file') + ': ' + message); };
    const only = (x, names, what) => {
      const extra = object(x) ? Object.keys(x).find(name => !FIELDS[names].includes(name)) : 'nothing';
      if (extra) fail(what + ' has ' + extra);
    };
    only(area, 'area', 'it');
    if (!NAME.test(area.key) || area.key in areas) fail('its key is taken or odd');
    if (![...area.groups, ...(area.skip || [])].every(path => path.split(' ').every(word => WORD.test(word)))) fail('odd groups');
    const command = (spec, what) => {
      if ((spec.needs || []).some(name => !Object.hasOwn(spec.options || {}, name))) fail(what + ' needs an option it does not send');
      const words = Array.isArray(spec.run) ? spec.run : [], first = words.findIndex(word => PLACES.includes(word));
      const plain = first < 0 ? words : words.slice(0, first), places = words.slice(plain.length);
      if (!plain.length || !plain.every(word => WORD.test(word)) || !places.every(word => PLACES.includes(word))) fail(what + ' runs an odd command');
      if (['id', 'sub'].some(place => ![undefined, 'any', 'uuid'].includes(spec[place]))) fail(what + ' takes odd IDs');
    };
    for (const [name, read] of Object.entries(area.reads)) {
      only(read, 'read', name);
      command(read, name);
      if (!NAME.test(name) || typeof read.row !== 'function' || (read.names || []).some(kind => !(kind in LISTS))) fail(name + ' is no read');
    }
    for (const [name, act] of Object.entries(area.acts || {})) {
      only(act, 'act', name);
      command(act, name);
      const shown = act.gives || act.after;
      if (!NAME.test(name) || (shown && !area.reads[shown])) fail(name + ' is no act');
      for (const [title, field] of Object.entries(act.fields || {})) {
        only(field, 'field', name + ' ' + title);
        const sets = field.kind === 'choice' && !field.flag && object(field.values);
        const many = ['ids', 'people', 'lines', 'text'].includes(field.kind);
        if (!NAME.test(title) || !Object.hasOwn(KINDS, field.kind) || !(field.place || field.flag || sets) || (many && typeof field.flag !== 'string') ||
            (field.kind === 'choice' && !field.values)) fail(name + ' ' + title + ' is no field');
      }
    }
    areas[area.key] = area;
  }
  return areas;
}

// ---- One answer ----

// A record that notes which of its fields were looked at.
const noting = (x, seen) => new Proxy(x, { get(target, name) { seen.add(name); return target[name]; } });

// The plain fields of a record that nothing here looked at: no IDs, no addresses, nothing private.
function unknown(x, seen) {
  const plain = v => typeof v === 'boolean' || Number.isFinite(v) ? v : typeof v === 'string' ? label(v, 200) : '';
  const out = [];
  for (const [name, value] of Object.entries(x)) {
    if (seen.has(name) || !/^[a-z][a-z0-9_]{0,63}$/i.test(name) || privateKey(name)) continue;
    const shown = Array.isArray(value) ? value.slice(0, 20).map(plain).filter(v => v !== '').join(', ') : plain(value);
    if (shown !== '') out.push({ name, value: shown });
    if (out.length === FACTS) break;
  }
  return out;
}

function oneRecord(read, answer, names, asked, workspaceId) {
  const x = read.pick ? read.pick(answer, asked) : answer;
  check(object(x), read.pick ? 'GONE' : 'SCHEMA_UNKNOWN');
  own(x, workspaceId);
  const seen = new Set(read.known), record = read.row(noting(x, seen), names, asked);
  check(record);
  const more = unknown(x, seen);
  return { record: more.length ? { ...record, more } : record };
}

// `most` is the limit the command was asked for: a list that reached it goes on.
function manyRows(read, answer, names, asked, most) {
  const all = read.rows(answer, asked), rows = [];
  check(Array.isArray(all));
  // An answer that holds a list may say how long it is. One without any is a record of its own words.
  const about = object(answer) && Object.values(answer).some(Array.isArray) ? answer : {};
  let count = 0, size = 1024, cut = all.length >= most || about.has_more === true || !!about.next_cursor;
  for (const x of all) {
    const row = object(x) && read.row(x, names, asked);
    if (!row) continue;
    count++;
    size += Buffer.byteLength(JSON.stringify(row)) + 1;
    if (rows.length < ROWS && size <= REPLY) rows.push(row);
    else cut = true;
  }
  const total = Number.isSafeInteger(about.total) ? Math.max(about.total, count) : count;
  return { rows, total, ...((cut || total > rows.length) && { cut: true }) };
}

// ---- What a program offers ----

// The places among the arguments of a command, by the format of each.
const placesOf = spec => spec.run.filter(word => PLACES.includes(word)).map(word => word === '{query}' ? 'text' : spec[word.slice(1, -1)] || 'uuid');
// The options a command cannot do without.
const musts = node => [...node.flags].filter(([, flag]) => flag.mandatory && !flag.inherited).map(([name]) => name);

// The fixed options of a command as this program takes them, null when one is missing that it cannot do without. One that
// names a record is such: without it the command would tell of all of them.
function fixed({ options = {}, needs = [] }, node, asked) {
  const sent = chosen(node, Object.fromEntries(Object.entries(options).map(([name, v]) => [name, filled(v, asked)])));
  return Object.entries(options).some(([name, v]) => (PLACES.includes(v) || needs.includes(name)) && !sent.names.includes(name)) ? null : sent;
}

// How a read is run for what a request asks, null when this program cannot.
function readable(read, node, asked = {}) {
  if (!node || !answers(node) || !takes(node, placesOf(read))) return null;
  // The days take the place of the usual ones: 30, or 30d for an option that takes a text.
  const [option, more = 0] = [read.days || []].flat(), span = asked.days && Math.max(1, asked.days + more);
  const days = span && { [option]: node.flags.get(option)?.kind === 'int' ? span : span + 'd' };
  const sent = fixed({ ...read, options: { ...read.options, ...days } }, node, asked);
  if (!sent || (days && !sent.names.includes(option)) || musts(node).some(name => name !== 'output' && !sent.names.includes(name))) return null;
  return { args: [...read.run.map(word => filled(word, asked)), ...sent.args], most: sent.names.includes('limit') ? read.options.limit : Infinity };
}

// What this program takes for an act: its `fields`, and `extra` with the options its file does not name. Null when something
// it needs is not there.
function doable(act, node) {
  const sent = node && fixed(act, node, {});
  if (!sent) return null;
  const fields = Object.create(null), named = new Set(['output', ...(act.known || [])]), given = new Set(['output', ...sent.names]);
  const must = musts(node);
  let more = 0, spare = 0;
  for (const [name, field] of Object.entries(act.fields || {})) {
    const options = optionsOf(field), kept = offer(field, node);
    for (const option of options) named.add(option);
    if (!kept) {
      if (field.required) return null;
      continue;
    }
    for (const option of options) given.add(option);
    fields[name] = field.required || must.includes(field.flag) ? { ...kept, required: true } : kept;
    if (field.place) field.required ? more++ : spare++;
  }
  if (!takes(node, placesOf(act), more, spare)) return null;
  const extra = new Map([...node.flags].filter(([name, flag]) => !named.has(name) && !given.has(name) && offered(name, flag)));
  return must.every(name => given.has(name) || extra.has(name)) ? { fields, extra } : null;
}

// The arguments of an act for the values of a request, and the text for its standard input.
function compose(act, { fields, extra }, node, p) {
  const place = [], flags = [], rest = {};
  let stdin;
  for (const [name, value] of Object.entries(p.values)) {
    if (!name.startsWith('--')) check(fields[name], 'CLI_UNSUPPORTED');
    else {
      check(extra.has(name.slice(2)), 'INVALID_PARAMS');
      rest[name.slice(2)] = value;
    }
  }
  for (const [name, flag] of extra) check(!flag.mandatory || Object.hasOwn(rest, name), 'INVALID_PARAMS');
  // The order of the file is that of the arguments.
  for (const [name, field] of Object.entries(fields)) {
    if (!Object.hasOwn(p.values, name)) {
      check(!field.required, 'INVALID_PARAMS');
      continue;
    }
    const sent = send(field, parse(field, p.values[name]), node, stdin === undefined);
    place.push(...(sent.place || []));
    flags.push(...(sent.flags || []));
    stdin ??= sent.stdin;
  }
  return { stdin, args: [...act.run.map(word => filled(word, p)), ...place, ...flags, ...runArgs({ ...node, args: null }, [], rest),
    ...fixed(act, node, p).args, ...(answers(node) ? ['--output', 'json'] : [])] };
}

// ---- The engine ----

function createAreas({ files = FILES, now = Date.now } = {}) {
  const areas = checked(files), help = createHelp(), directory = createNames({ now });
  const homes = new Set(files.flatMap(area => area.groups));
  // Commands that are not offered once more.
  const used = new Set([...usesByPath().keys(),
    ...files.flatMap(area => [...Object.values(area.reads), ...Object.values(area.acts || {})].map(spec => pathOf(spec.run)))]);

  // An answer as the page gets it. Rows are made again once a list they asked for names in was read.
  async function shown(read, plan, answer, ctx, asked) {
    const { workspaceId } = ctx.params;
    ownRows(answer, workspaceId, read.others);
    const make = names => read.rows ? manyRows(read, answer, names, asked, plan.most) : oneRecord(read, answer, names, asked, workspaceId);
    const { names, lacks } = directory.look(ctx.members), first = make(names);
    const lists = (read.names || []).filter(kind => lacks.has(kind)).slice(0, COMMANDS - 1);
    if (!lists.length) return first;
    for (const kind of lists) await directory.load(kind, ctx, help);
    return make(directory.look(ctx.members).names);
  }

  // Another record than the one asked for is none.
  const same = ({ record }, { id, sub }) => !record || (sub ?? id) === undefined || record.id === (sub ?? id);

  async function perform(read, plan, ctx, asked) {
    const answer = await ask(ctx, plan.args, read);
    if (!Object.keys(read.options || {}).some(name => PLACES.includes(read.options[name]))) directory.learn(read.run, answer);
    const out = await shown(read, plan, answer, ctx, asked);
    check(same(out, asked), 'GONE');
    return out;
  }

  // The new state after a change: the answer of a read, and in `asked` how the page would ask for it. Without it the change
  // stands all the same.
  async function outcome(area, act, answer, ctx, p, made) {
    const name = act.gives || act.after, read = area.reads[name];
    if (!read || (act.gives && answer === undefined)) return {};
    // A new record is shown by itself, or as a part of the one it was made in.
    const target = id => wants(read, 'sub') ? { id: p.id, sub: id || p.sub } : wants(read, 'id') ? { id: id || p.id } : {};
    try {
      const asked = target(made), plan = readable(read, await help.get(pathOf(read.run), ctx.execute), asked);
      const out = act.gives ? await shown(read, plan, answer, ctx, asked) : await perform(read, plan, ctx, asked);
      const own = act.gives && act.makes && out.record ? target(out.record.id) : asked;
      check(same(out, own));
      return { read: name, asked: own, ...out };
    } catch { return {}; }
  }

  async function change(area, act, { stdin, args }, ctx, p) {
    const answer = await tell(ctx, args, { ms: act.ms, stdin, nothing: act.nothing });
    directory.forget(pathOf(act.run));
    // Work that starts may come with an issue of its own.
    if (act.wakes) directory.forget('issue');
    const found = !act.makes || !object(answer) ? '' : typeof act.makes === 'function' ? act.makes(answer) : answer.id;
    const made = uuid(found) ? found.toLowerCase() : plainId(found) ? found : '';
    const seen = await outcome(area, act, answer, ctx, p, made);
    const id = act.makes ? seen.record?.id || made : p.id, note = act.note && object(answer) ? line(act.note(answer), 500) : '';
    return { ...(id && { id }), ...seen, ...(note && { note }) };
  }

  // ---- Requests ----

  const find = (p, kind, valid) => {
    valid(typeof p.area === 'string' && p.area in areas && typeof p[kind] === 'string');
    const all = areas[p.area][kind + 's'] || {};
    valid(Object.hasOwn(all, p[kind]));
    return all[p[kind]];
  };
  // The IDs a command takes, and no others.
  const ids = (spec, p, valid) => {
    for (const place of ['id', 'sub']) valid(wants(spec, place) ? (spec[place] === 'any' ? plainId(p[place]) : uuid(p[place])) : p[place] === undefined);
  };
  const lowered = p => ({ ...p, ...(uuid(p.id) && { id: p.id.toLowerCase() }), ...(uuid(p.sub) && { sub: p.sub.toLowerCase() }) });
  // Runs once the account, the workspace and the membership are checked.
  const ready = run => ({ capability: () => true, run: ctx => {
    directory.use(ctx.params);
    return run(ctx);
  } });

  // Operations as in ../features/index.cjs. `prepare` learns the command of the request, offline and before the account checks.
  const ops = {
    // {rows, total, cut?} or {record}. `cut`: there is more than this.
    areaRead: {
      params: ['area', 'read', 'id', 'sub', 'query', 'days'],
      discovery: 'account',
      read: 'area',
      validate(p, valid) {
        const read = find(p, 'read', valid);
        ids(read, p, valid);
        valid(wants(read, 'query') ? typeof p.query === 'string' && p.query.length <= 200 && plainId(p.query.trim()) : p.query === undefined);
        valid(p.days === undefined || (!!read.days && Number.isSafeInteger(p.days) && p.days >= 1 && p.days <= 365));
      },
      normalize: p => lowered({ ...p, ...(p.query !== undefined && { query: p.query.trim() }) }),
      async prepare(p, execute, fingerprint) {
        help.use(fingerprint);
        const read = areas[p.area].reads[p.read], asked = { id: p.id, sub: p.sub, query: p.query, days: p.days };
        const plan = readable(read, await help.get(pathOf(read.run), execute), asked);
        check(plan, 'CLI_UNSUPPORTED');
        return ready(ctx => perform(read, plan, ctx, asked));
      },
    },
    // {id?, note?}, and with `read` the answer of that read for the IDs in `asked`.
    areaAct: {
      params: ['area', 'act', 'id', 'sub', 'values'],
      discovery: 'account',
      validate(p, valid) {
        const act = find(p, 'act', valid), { values = {} } = p, fields = act.fields || {};
        ids(act, p, valid);
        valid(object(values) && Object.keys(values).length <= 40 && (!act.some || Object.keys(values).length > 0));
        valid(Object.entries(fields).every(([name, field]) => !field.required || Object.hasOwn(values, name)));
        for (const [name, value] of Object.entries(values)) {
          if (Object.hasOwn(fields, name)) parse(fields[name], value);
          else valid(OPTION.test(name) && (typeof value === 'boolean' || typeof value === 'string' || Array.isArray(value)));
        }
      },
      normalize: p => ({ ...lowered(p), values: structuredClone(p.values || {}) }),
      async prepare(p, execute, fingerprint) {
        help.use(fingerprint);
        const area = areas[p.area], act = area.acts[p.act], node = await help.get(pathOf(act.run), execute), able = doable(act, node);
        check(able, 'CLI_UNSUPPORTED');
        const made = compose(act, able, node, p);
        return ready(ctx => change(area, act, made, ctx, { id: p.id, sub: p.sub }));
      },
    },
  };

  // The areas this program may have, by the groups on its first page of help.
  async function list(execute, fingerprint) {
    help.use(fingerprint);
    const root = await help.get('', execute);
    check(root, 'CLI_UNSUPPORTED');
    return { areas: files.filter(({ groups }) => groups.some(group => root.commands.has(group.split(' ')[0]))).map(({ key }) => key) };
  }

  // What this program offers for an area, from its help alone: its reads, its acts with their fields and the options the file
  // does not know (`extra`, sent back in `values` under `flag`), and the commands of its groups that nothing uses (`more`).
  // `partial`: a page of the help did not come in time.
  async function info(key, execute, fingerprint) {
    check(typeof key === 'string' && key in areas, 'INVALID_PARAMS');
    help.use(fingerprint);
    const area = areas[key], reads = [], acts = {}, more = [];
    let partial = false;
    const page = async path => {
      try { return await help.get(path, execute); }
      catch (error) {
        if (error.code !== 'TIMEOUT') throw error;
        partial = true;
        return null;
      }
    };
    const root = await page('');
    check(root, partial ? 'TIMEOUT' : 'CLI_UNSUPPORTED');
    for (const [name, read] of Object.entries(area.reads)) if (readable(read, await page(pathOf(read.run)))) reads.push(name);
    for (const [name, act] of Object.entries(area.acts || {})) {
      const able = doable(act, await page(pathOf(act.run)));
      if (!able) continue;
      acts[name] = {
        fields: Object.entries(able.fields).map(([title, field]) => describe(title, field)),
        extra: [...able.extra].map(([option, { kind, desc, mandatory }]) =>
          ({ flag: '--' + option, type: kind, desc: line(desc, 300), ...(mandatory && { required: true }) })),
        ...(act.some && { some: true }), ...(act.danger && { danger: true }), ...(act.wakes && { wakes: true }),
      };
    }
    // What handles secrets is left to the command page and not even looked at.
    const visit = async (path, summary) => {
      if (used.has(path) || (homes.has(path) && !area.groups.includes(path)) || area.skip?.includes(path) || SECRETS.test(path)) return;
      const node = await page(path);
      if (node?.commands.size) for (const [name, about] of node.commands) await visit(path + ' ' + name, about);
      else if (node && musts(node).every(name => offered(name, node.flags.get(name)))) {
        const about = summary || node.summary, kind = classify(path, about, true);
        if (kind !== 'blocked') more.push({ path, summary: line(about, 120), kind });
      }
    };
    for (const group of area.groups) await visit(group, '');
    return { area: key, reads, acts, more, ...(partial && { partial: true }) };
  }

  return { ops, info, list, REPLY };
}

module.exports = { createAreas, FILES };
