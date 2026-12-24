'use strict';

// Where each command of the CLI lives in the window. One that a feature (../features) or an area in AREAS runs lives on
// their page. Every other command of the recorded official CLI is listed once: under the page it belongs to, or under the
// reason why the window never runs it, not even on the command page. The tests hold this against the record.
//
// Never list what only a self-hosted build has: such commands, and those of a newer release, take the place of their
// group (GROUPS).
const { FEATURES, everyUse } = require('../features/index.cjs');

// `commands` is the command page. The service knows the same names (PLACES in src/multica/service/service.js).
const PAGES = ['inbox', 'issues', 'projects', 'agents', 'squads', 'automations', 'skills', 'docs', 'machines', 'workspace', 'commands'];

const AREAS = {
  inbox: [require('../areas/inbox.cjs')],
  docs: [require('../areas/docs.cjs')],
  issues: [require('../areas/views.cjs'), require('../areas/quickActions.cjs')],
};

// Why a command is not offered.
const REASONS = {
  signIn: 'signs in or out',
  processes: "manages this computer's own processes",
  terminal: 'needs a terminal',
  files: 'reads or writes local files',
  run: "only works inside an agent's run",
};

const TABLE = {
  issues: [
    'issue batch update', 'issue delete', 'issue edit-description', 'issue reorder', 'issue status',
    'issue comment pin', 'issue comment unpin', 'issue comment update', 'issue pull-requests link', 'issue pull-requests unlink',
    'issue metadata delete', 'issue metadata get', 'issue metadata list', 'issue metadata set',
    'issue wakeup create', 'issue wakeup delete', 'issue wakeup disable', 'issue wakeup events', 'issue wakeup get',
    'issue wakeup list', 'issue wakeup runs', 'issue wakeup trigger', 'issue wakeup update',
    'quick-action create', 'quick-action update', 'view create',
  ],
  agents: [
    'agent archive', 'agent copy', 'agent create', 'agent get', 'agent list', 'agent restore', 'agent tasks', 'agent update',
    'agent env get', 'agent env set', 'agent mcp add', 'agent mcp disable', 'agent mcp enable', 'agent mcp list', 'agent mcp remove',
    'agent skills add', 'agent skills list', 'agent skills remove', 'agent skills set',
  ],
  squads: [
    'squad briefs', 'squad create', 'squad delete', 'squad get', 'squad list', 'squad update',
    'squad member add', 'squad member list', 'squad member remove', 'squad member set-role',
  ],
  automations: [
    'autopilot create', 'autopilot delete', 'autopilot deliveries', 'autopilot get', 'autopilot list', 'autopilot runs', 'autopilot trigger',
    'autopilot trigger-add', 'autopilot trigger-delete', 'autopilot trigger-list', 'autopilot trigger-rotate-url', 'autopilot trigger-update',
    'autopilot update',
  ],
  projects: [
    'project activity', 'project archive', 'project create', 'project delete', 'project edit-description', 'project get', 'project overview',
    'project progress', 'project restore', 'project status', 'project update', 'project member add', 'project member list', 'project member remove',
    'project resource add', 'project resource list', 'project resource remove', 'project resource update', 'project workflow get', 'project workflow set',
  ],
  skills: [
    'skill create', 'skill delete', 'skill get', 'skill import', 'skill list', 'skill refresh', 'skill search', 'skill update',
    'skill files delete', 'skill files list', 'skill files upsert', 'skill label add', 'skill label list', 'skill label remove',
  ],
  machines: [
    'runtime activity', 'runtime concurrency', 'runtime delete', 'runtime list', 'runtime rename', 'runtime update', 'runtime usage',
    'runtime profile create', 'runtime profile delete', 'runtime profile list', 'runtime profile update',
  ],
  workspace: [
    'workspace create', 'workspace get', 'workspace list', 'workspace update', 'workspace member invite',
    'workspace mcp add', 'workspace mcp list', 'workspace mcp remove', 'workspace mcp update', 'repo add', 'repo list', 'repo remove',
    'issue-status archive', 'issue-status create', 'issue-status get', 'issue-status list', 'issue-status update',
    'workflow create', 'workflow delete', 'workflow get', 'workflow handoff set', 'workflow list', 'workflow update',
    'label create', 'label delete', 'label get', 'label update', 'property archive', 'property create', 'property get', 'property unarchive', 'property update',
    'user profile get', 'user profile update',
  ],
  docs: ['doc edit', 'doc folder list'],
  commands: ['version'],
  // Not offered. In the sandbox these could only fail: a command gets no input, writes no file and reaches no other program.
  signIn: ['auth logout', 'auth status', 'login', 'setup', 'setup cloud', 'setup self-host'],
  processes: [
    'daemon autostart disable', 'daemon autostart enable', 'daemon autostart status', 'daemon disk-usage', 'daemon ensure-lark-cli', 'daemon gc',
    'daemon logs', 'daemon restart', 'daemon start', 'daemon status', 'daemon stop',
  ],
  terminal: ['mcp'],
  files: [
    'agent avatar', 'attachment download', 'config', 'config set', 'config show', 'runtime profile set-path',
    'runtime profile unset-path', 'squad export', 'update', 'workspace switch',
  ],
  run: [
    'app feishu', 'app list', 'attachment upload', 'chat history', 'chat thread', 'chat wakeup cancel', 'chat wakeup checkin', 'chat wakeup create',
    'chat wakeup finish', 'chat wakeup get', 'chat wakeup list', 'chat wakeup update', 'environment list', 'environment start', 'environment stop',
    'issue question ask', 'issue wakeup checkin', 'project checkin-silent', 'repo checkout', 'squad activity',
  ],
};

// The place of what is not in the table, by the longest name that fits. Without one it is the command page.
const GROUPS = {
  inbox: 'inbox', issue: 'issues', view: 'issues', 'quick-action': 'issues', project: 'projects', agent: 'agents', squad: 'squads', autopilot: 'automations',
  skill: 'skills', doc: 'docs', runtime: 'machines', workspace: 'workspace', repo: 'workspace', 'issue-status': 'workspace', workflow: 'workspace',
  label: 'workspace', property: 'workspace', user: 'workspace', chat: 'commands', mcp: 'commands', version: 'commands',
  // Nothing is offered here, whatever a build adds. `doctor` is a usual name for a check of the computer.
  auth: 'signIn', login: 'signIn', setup: 'signIn', daemon: 'processes', doctor: 'processes', attachment: 'files', config: 'files', update: 'files',
  'runtime profile set-path': 'files', 'runtime profile unset-path': 'files', app: 'run', 'chat wakeup': 'run', environment: 'run', 'repo checkout': 'run',
};

// The page of each section of the feature table. The section of a new page is named like the page itself.
const SECTIONS = { read: 'issues', discuss: 'issues', edit: 'issues', agent: 'issues' };

const place = name => (Object.hasOwn(REASONS, name) ? { page: 'none', reason: name } : { page: name });
const listed = new Map(Object.entries(TABLE).flatMap(([name, paths]) => paths.map(path => [path, place(name)])));

function placeOfGroup(path) {
  for (let name = path; name; name = name.slice(0, Math.max(0, name.lastIndexOf(' ')))) {
    if (Object.hasOwn(GROUPS, name)) return place(GROUPS[name]);
  }
  return place('commands');
}

// The places when these rows run commands, `[{ key, group, uses | ways }]` as in the feature table:
//   users     command → who runs it: `[{ name, page, flags }]`, with the flags each one relies on
//   placeOf   command → `{ page }`, or `{ page: 'none', reason }` for one the window never runs
function arrange(rows) {
  const users = new Map();
  for (const row of rows) {
    for (const use of everyUse(row)) {
      const [path, flag] = use.split(' --');
      if (!users.has(path)) users.set(path, []);
      let user = users.get(path).find(({ name }) => name === row.key);
      if (!user) users.get(path).push(user = { name: row.key, page: SECTIONS[row.group] || row.group, flags: [] });
      if (flag && !user.flags.includes(flag)) user.flags.push(flag);
    }
  }
  function placeOf(path) {
    const pages = (users.get(path) || []).map(({ page }) => page).filter(page => PAGES.includes(page)), group = placeOfGroup(path);
    // A command that several pages run lives on the page of its own group if that is one of them.
    if (pages.length) return { page: pages.includes(group.page) ? group.page : pages[0] };
    return listed.get(path) || group;
  }
  return { users, placeOf };
}

// An area as one of those rows: the command of each read and act, with the options its file sends.
function rowOf(group, { key, reads, acts }) {
  const uses = [...Object.values(reads), ...Object.values(acts)].flatMap(({ run, options = {}, fields = {} }) => {
    const path = run.filter(word => !word.startsWith('{')).join(' ');
    const flags = Object.values(fields).flatMap(({ flag = {} }) => typeof flag === 'string' ? flag : Object.values(flag));
    return [path, ...['output', ...Object.keys(options), ...flags].map(flag => path + ' --' + flag)];
  });
  return { key, group, uses };
}
const rows = [...FEATURES, ...Object.entries(AREAS).flatMap(([page, areas]) => areas.map(area => rowOf(page, area)))];

module.exports = { PAGES, REASONS, TABLE, GROUPS, SECTIONS, listed, placeOfGroup, arrange, ...arrange(rows) };
