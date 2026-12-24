'use strict';

// The machines agents run on. The board lists a runtime for each tool on a machine; its daemon joins them to one record.
// Commands take the ID of a runtime, never that of a machine.
const { idOf, line, time, day, count, rowsOf, each, agentsWith, withoutLogin, machinesOf } = require('./support.cjs');

// What the daemon of a machine says about itself and about a tool.
const said = (x, name) => line(x.metadata?.[name], 80);
const online = x => x.status === 'online';
const latest = (a, b) => a < b ? 1 : a > b ? -1 : 0;

// The three numbers of a version. `released` leaves out builds in between, such as 2.5.0-rc.1 or 2.4.2-3-gabc.
const numbers = version => /^v?(\d+)\.(\d+)\.(\d+)/.exec(version)?.slice(1).map(Number);
const released = version => /^v?\d+\.\d+\.\d+$/.test(version);
const order = (a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2];

// The machines of an answer, those that are there first. `version` is that of multica, as told by the runtime heard from last:
// a tool that was taken off a machine keeps an old one. `newer`, on machines behind, is the newest among all of them.
function machines(answer) {
  const all = machinesOf(rowsOf(answer, 'runtimes')).map(machine => {
    const last = machine.runtimes.map(x => ({ on: online(x), seen: time(x.last_seen_at), version: said(x, 'cli_version') }))
      .sort((a, b) => b.on - a.on || latest(a.seen, b.seen));
    return { ...machine, online: last[0].on, seen: last.map(x => x.seen).sort(latest)[0], version: last.find(x => x.version)?.version || '' };
  });
  const newest = all.map(x => x.version).filter(released).sort((a, b) => order(numbers(b), numbers(a)))[0];
  const old = ({ version }) => newest && numbers(version) && order(numbers(version), numbers(newest)) < 0;
  return all.map(x => old(x) ? { ...x, newer: newest } : x).sort((a, b) => b.online - a.online || latest(a.seen, b.seen));
}

// The system of a machine, where a runtime names one after its host. Most name the version of their tool there.
function system(x) {
  const [, ...rest] = line(x.device_info).split(' · ').map(part => part.trim()), tool = said(x, 'version');
  return rest.filter(part => part && !/^v?\d/.test(part) && !(tool && (tool.includes(part) || part.includes(tool)))).join(' · ');
}

// How many agents are at work on these runtimes. One that may as well be at work on another machine is not counted. Null when
// that is so of all who work, or when the agents are not known.
function busy(names, ids) {
  const agents = ids.map(id => agentsWith(names, 'machines', id));
  if (agents.includes(null)) return null;
  const working = [...new Set(agents.flat().filter(agent => agent.busy))];
  const here = working.filter(agent => agent.machines.every(id => ids.includes(id)));
  return here.length || !working.length ? here.length : null;
}

// A runtime goes by its tool, or by the name it was given when that is not the name of its machine.
function runtime(x, machine) {
  const given = withoutLogin(line(x.custom_name, 96)), tool = withoutLogin(line(x.name)).replace(/\s*\([^()]*\)$/, '');
  const provider = line(x.provider, 40);
  return { id: idOf(x.id), name: given && given !== machine.name ? given : tool || provider, provider, online: online(x) };
}

function machine(x, names) {
  const { id, name, runtimes, version, newer, seen } = x;
  return {
    id, name, online: x.online, system: runtimes.map(system).find(Boolean) || '', version, ...(newer && { newer }), count: runtimes.length,
    busy: busy(names, runtimes.map(r => idOf(r.id))), seen, mine: runtimes.some(r => idOf(r.owner_id) === names.me),
    owner: runtimes.map(r => names.person('member', r.owner_id)).find(Boolean) || null,
    runtimes: runtimes.map(r => runtime(r, x)),
  };
}

function details(x, names) {
  const version = said(x, 'version'), agents = agentsWith(names, 'machines', idOf(x.id)) || [];
  return {
    version: /\d+(?:\.\d+)+[^\s()]*/.exec(version)?.[0] || version, limit: count(x.max_concurrent_tasks), busy: busy(names, [idOf(x.id)]),
    shared: (!!x.visibility && x.visibility !== 'private') || x.shared_with?.length > 0, agents: agents.map(agent => names.person('agent', agent.id)),
  };
}

// Tokens and what they cost in US dollars, of which one is 10^10 ticks. `unpriced` are the tokens nobody put a price on.
// Without any price the cost is null, which is not the same as none.
function used(rows) {
  const sum = (...fields) => rows.reduce((total, x) => fields.reduce((part, field) => part + (count(x[field]) || 0), total), 0);
  const ticks = sum('cost_usd_ticks');
  const unpriced = sum('uncosted_input_tokens', 'uncosted_output_tokens', 'uncosted_cache_read_tokens', 'uncosted_cache_write_tokens');
  const priced = ticks > 0 || (!unpriced && rows.some(x => count(x.cost_usd_ticks) !== null));
  return { input: sum('input_tokens'), output: sum('output_tokens'), cache: sum('cache_read_tokens', 'cache_write_tokens'),
    cost: priced ? Math.round(ticks / 1e6) / 1e4 : null, unpriced };
}

// By day and all together. The board has a row for each model of a day.
function usage(rows) {
  const days = new Map();
  for (const x of rows) {
    const date = day(x.date);
    if (!date) continue;
    if (!days.has(date)) days.set(date, []);
    days.get(date).push(x);
  }
  return { days: [...days.keys()].sort().map(date => ({ date, ...used(days.get(date)) })), total: used([...days.values()].flat()) };
}

module.exports = {
  key: 'machines',
  groups: ['runtime'],
  // Programs and fixed arguments of tools that somebody set up by hand.
  skip: ['runtime profile'],
  reads: {
    list: { run: ['runtime', 'list'], names: ['agents'], rows: machines, row: machine },
    open: {
      run: ['runtime', 'list'], id: 'any', names: ['agents'], pick: (answer, { id }) => machines(answer).find(x => x.id === id),
      row: (x, names) => ({
        ...machine(x, names), runtimes: x.runtimes.map(r => ({ ...runtime(r, x), ...details(r, names) })),
        created: x.runtimes.map(r => time(r.created_at)).filter(Boolean).sort()[0] || '',
      }),
    },
    // Asked for seven days, the board tells of today and of the seven days before it.
    usage: {
      run: ['runtime', 'usage', '{sub}'], id: 'any', days: ['days', -1], pick: answer => ({ rows: rowsOf(answer, 'usage') }),
      row: ({ rows }, names, { sub }) => ({ id: sub, ...usage(each(rows, x => x)) }),
    },
    // How many runs began in each hour of the day.
    activity: {
      run: ['runtime', 'activity', '{sub}'], id: 'any', rows: answer => rowsOf(answer, 'activity'),
      row: x => Number.isInteger(x.hour) && x.hour >= 0 && x.hour < 24 && { hour: x.hour, count: count(x.count) || 0 },
    },
  },
  // Each one is for a runtime, `sub`, of the machine `id`.
  acts: {
    // Without a name the machine goes by its host again. `whole` names every runtime, which is what names the machine.
    rename: {
      run: ['runtime', 'rename', '{sub}'], id: 'any', some: true, after: 'open',
      fields: { name: { place: true, kind: 'line', max: 100, clear: true }, whole: { flag: 'machine', kind: 'bool' } },
    },
    // How many runs at once, whichever agents they belong to.
    limit: {
      run: ['runtime', 'concurrency', '{sub}'], id: 'any', some: true, after: 'open', nothing: /^limit must be [^\n]*/im,
      fields: { limit: { place: true, kind: 'number', min: 1, clear: 'none' } },
    },
    // The daemon fetches that version of multica and starts again, some time after the answer.
    update: {
      run: ['runtime', 'update', '{sub}'], id: 'any', wakes: true,
      fields: { version: { flag: 'target-version', kind: 'line', max: 60, required: true } },
    },
    // A runtime that agents run on is kept, unless `unbind` takes it from them and stops what they do there.
    delete: {
      run: ['runtime', 'delete', '{sub}'], id: 'any', danger: true, after: 'open',
      nothing: /runtime has active agents bound to it[^\n;]*|[^\n]*\bno agents were unbound\b[^\n]*/i,
      fields: { unbind: { flag: 'cascade', kind: 'bool' } },
    },
  },
};
