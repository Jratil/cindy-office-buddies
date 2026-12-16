// A task run in a folder of a project, in the logic page: whose room it sits in, how it stands, what opens it, and
// which project the search, the counts and the summaries have it under. The rule itself: test/folders.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LogicPage } from '../src/logic.js';
import { buildModel } from '../src/model.js';
import { projectRootOf } from '../src/folders.js';
import { historyRecord } from '../src/stats.js';
import { hashStr } from '../src/util.js';

const NOW = Date.parse('2026-12-16T12:00:00Z');
const MIN = 60000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const iso = (ms) => new Date(ms).toISOString();
const tool = (obj) => ({ content: [{ type: 'text', text: JSON.stringify(obj) }], ...(obj.ok === false ? { isError: true } : {}) });
const coded = (code) => Object.assign(new Error(code), { code });

/** A session as list_sessions gives it, run in `dir` (none: a conversation), last active `ago` ms ago. */
const row = (id, dir, ago = 10 * MIN, o = {}) => ({
  id,
  title: `任务 ${id}`,
  status: 'active',
  source: 'desktop',
  agentKind: 'codex',
  workspaceKind: dir ? 'project' : 'dialogue',
  workingDir: dir || `/data/dialogues/2026-12-16/${id}`,
  messageCount: 5,
  createdAt: iso(NOW - DAY),
  lastActivityAt: iso(NOW - ago),
  companion: null,
  ...o,
});

/**
 * A Cindy with `projects` registered and `rows` in its session list. As the real one, it gives a project the tasks
 * run in its own folder (or a worktree of it) and opens only those as tasks; how any session stands it says by id
 * (`status`: id → state, idle when absent; `unnamed`: ids it does not name). `unlisted`: ids no project's list has
 * (an SSH task: its folder is on another machine). `fails`: folders it has no answer for.
 */
function cindy({ projects, rows, buddies = [], status = {}, unnamed = [], unlisted = [], fails = [] }) {
  const fake = { projects: new Set(projects), rows, status, unnamed: new Set(unnamed), fails: new Set(fails), calls: [], now: NOW };
  const project = (dir) => {
    const root = projectRootOf(dir);
    if (!fake.projects.has(root)) throw coded('TARGET_UNAVAILABLE');
    return root;
  };
  const listed = (r) => r.workspaceKind === 'project' && !r.companion && r.status !== 'deleted' && !unlisted.includes(r.id);
  const inIt = (dir, root) => dir === root || (fake.listsBelow && dir.startsWith(`${root}/`));
  fake.host = {
    companions: {
      list: async () => ({ companions: buddies.map((b) => ({ home: { isSelf: true, online: true }, status: 'idle', activity: {}, interactions: [], ...b })), observedAt: fake.now }),
      open: async (a) => { fake.calls.push(['companions.open', a]); return { opened: true }; },
    },
    observe: {
      projectTasks: async ({ project: dir }) => {
        fake.calls.push(['projectTasks', dir]);
        if (fake.fails.has(dir)) throw coded('HOST_NOT_READY');
        const root = project(dir);
        return { tasks: fake.rows.filter((r) => listed(r) && inIt(projectRootOf(r.workingDir), root)).map((r) => ({ id: r.id, title: r.title, agentKind: r.agentKind, archived: r.status === 'archived', status: fake.status[r.id] || 'idle', lastActivityAt: Date.parse(r.lastActivityAt) })) };
      },
      sessionStatus: async ({ sessionIds }) => {
        fake.calls.push(['sessionStatus', sessionIds]);
        if (fake.statusFails) throw coded('HOST_NOT_READY');
        if (fake.meanwhile) await fake.meanwhile();
        return { sessions: sessionIds.filter((id) => !fake.unnamed.has(id)).map((id) => ({ id, status: fake.status[id] || 'idle' })) };
      },
      openTask: async ({ taskId }) => {
        fake.calls.push(['openTask', taskId]);
        project(fake.rows.find((r) => r.id === taskId).workingDir);
        return { opened: true };
      },
      openSession: async (a) => { fake.calls.push(['openSession', a]); return { opened: true }; },
    },
    host: {
      call: async (server, name, args) => {
        fake.calls.push([name, args]);
        if (name === 'list_sessions') return tool({ ok: true, hasMore: false, sessions: fake.rows.filter((r) => (args.include_deleted || r.status !== 'deleted') && (!args.from || args.time_field !== 'activity' || Date.parse(r.lastActivityAt) >= Date.parse(args.from))) });
        if (name === 'get_task_digest') return tool({ ok: true, phase: 'finished', idle_minutes: 1 });
        return tool({ ok: true, messages: [] });
      },
    },
  };
  fake.asked = (name) => fake.calls.filter(([n]) => n === name).map(([, a]) => a);
  return fake;
}

/** The office's logic page over it, and what it would draw: { room id (its folder, 'standalone', a buddy) → its people's ids, an empty desk's with "-" }. */
function office(fake) {
  const p = new LogicPage(fake.host, { postMessage: () => {} }, { now: () => fake.now, setTimeout: () => 0, clearTimeout: () => {} });
  const model = () => buildModel(p.snapshot(), { now: fake.now, standaloneKeepMs: p.tracker.standaloneKeepMs });
  const rooms = () => {
    const m = model();
    return Object.fromEntries(m.teams.map((t) => [t.id.replace('project:', ''), t.members.map((id) => m.entities.get(id)).filter((e) => e.kind !== 'companion').map((e) => (e.quiet ? '-' : '') + e.id.replace(/^\w+:/, ''))]).filter(([, people]) => people.length));
  };
  /** As the office runs: `ms` on, the projects every 3 s and the session list every 10 s; `look` after each round. */
  const run = async (ms, look) => {
    for (const end = fake.now + ms; fake.now < end; fake.now += 3000) {
      if (!run.at || fake.now - run.at >= 10000) {
        run.at = fake.now;
        await p.pollSessions();
      }
      await p.pollTasks();
      if (look) look(rooms());
    }
  };
  return { p, model, rooms, run };
}

test('a task run in a folder of a project sits in that project\'s room, as Cindy\'s sidebar has it, and opens', async () => {
  const fake = cindy({
    projects: ['/p/app', '/p/other'],
    rows: [row('own', '/p/app', 5 * MIN), row('tree', '/p/app/.cindy-worktrees/fox', 6 * MIN), row('below', '/p/app/outputs/report', 7 * MIN), row('deep', '/p/app/.cindy-worktrees/fox/packages/web', 8 * MIN), row('else', '/p/other'), row('talk', '')],
    status: { below: 'awaiting', own: 'running' },
  });
  const { p, model, rooms, run } = office(fake);
  await run(9000);
  assert.deepEqual(rooms(), { '/p/app': ['below', 'own', 'tree', 'deep'], '/p/other': ['else'], standalone: ['talk'] });
  const e = model().entities.get('task:below');
  assert.deepEqual([e.title, e.status, e.agentKind, e.lastActivityAt, e.projectName], ['任务 below', 'awaiting', 'codex', NOW - 7 * MIN, 'app']);
  assert.ok(!JSON.stringify(p.snapshot()).includes('/outputs'), 'the folder itself stays in the logic page');
  // The folder and the one between it and the project are asked about once, not at every round.
  assert.deepEqual(fake.asked('projectTasks').filter((f) => f.startsWith('/p/app/')), ['/p/app/outputs/report', '/p/app/outputs']);
  await run(MIN);
  assert.deepEqual(fake.asked('projectTasks').filter((f) => f.startsWith('/p/app/')).length, 2);
  assert.ok(fake.asked('sessionStatus').every((ids) => ids.join() === 'below'), 'only what Cindy leaves out of its list');
  // Cindy opens the project's own as tasks, and this one as a conversation only.
  assert.deepEqual(await p.open({ kind: 'task', taskId: 'below' }), { ok: true });
  assert.deepEqual(await p.open({ kind: 'task', taskId: 'own' }), { ok: true });
  assert.deepEqual([fake.asked('openSession'), fake.asked('openTask')], [[{ sessionId: 'below' }], ['own']]);
});

test('it is kept up like the project\'s other tasks: how it stands, an empty desk when quiet, gone once archived', async () => {
  const fake = cindy({ projects: ['/p/app'], rows: [row('own', '/p/app', 2 * DAY), row('below', '/p/app/outputs', 7 * HOUR), row('old', '/p/app/notes', 4 * DAY), row('older', '/p/app/notes', 8 * DAY), row('put', '/p/app/notes', 4 * DAY, { status: 'archived' })] });
  const { p, model, rooms, run } = office(fake);
  await run(15000);
  assert.deepEqual(rooms(), { '/p/app': ['-below', '-own', '-old'] }, 'nobody there for hours; past 7 days not even a desk');
  assert.deepEqual(fake.asked('get_task_digest'), [], 'the project\'s, so no conversation to read the state of');
  // It moves: the project is asked again with the next session list, not minutes later.
  Object.assign(fake.rows[1], { lastActivityAt: iso(fake.now), messageCount: 9 });
  fake.status.below = 'running';
  await run(15000);
  assert.deepEqual([rooms()['/p/app'][0], model().entities.get('task:below').status], ['below', 'running']);
  fake.status.below = 'done';
  await run(6000);
  assert.equal(model().entities.get('task:below').status, 'done', 'at work: asked every round');
  fake.rows[1].status = 'archived';
  await run(12000);
  assert.deepEqual(rooms(), { '/p/app': ['-own', '-old'] });
  await p.refreshProject(p.projects.get('/p/app'));
  assert.deepEqual(rooms(), { '/p/app': ['-own', '-old'] }, 'asking the project again does not bring it back');
  // Archived while Cindy is being asked how it stands.
  fake.meanwhile = async () => {
    fake.meanwhile = null;
    fake.rows[2].status = 'archived';
    Object.assign(fake.rows[2], { lastActivityAt: iso(fake.now) });
    await p.pollSessions();
  };
  await p.refreshProject(p.projects.get('/p/app'));
  assert.deepEqual(rooms(), { '/p/app': ['-own'] });
});

test('taken out of its project, it is a conversation again', async () => {
  const fake = cindy({ projects: ['/p/app'], rows: [row('own', '/p/app'), row('below', '/p/app/outputs')] });
  const { rooms, run } = office(fake);
  await run(9000);
  Object.assign(fake.rows[1], { workspaceKind: 'dialogue', lastActivityAt: iso(fake.now) });
  await run(2 * MIN); // when the project is asked again, as for any task of its
  assert.deepEqual(rooms(), { '/p/app': ['own'], standalone: ['below'] });
});

test('a task just started in a new folder of a project here is in its room within seconds, the week\'s list not read again', async () => {
  const fake = cindy({ projects: ['/p/app'], rows: [row('own', '/p/app')] });
  const { rooms, run } = office(fake);
  await run(12000);
  const weeks = () => fake.asked('list_sessions').filter((a) => !a.include_deleted).length;
  const read = weeks();
  fake.rows.unshift(row('new', '/p/app/outputs/new', 0, { lastActivityAt: iso(fake.now) }));
  await run(15000);
  assert.deepEqual(rooms(), { '/p/app': ['new', 'own'] });
  assert.equal(weeks(), read);
});

test('a project inside a project keeps its own; a project is found by what runs in its folders alone', async () => {
  const fake = cindy({ projects: ['/p/mono', '/p/mono/packages/web', '/p/quiet'], rows: [row('m', '/p/mono'), row('w', '/p/mono/packages/web'), row('ws', '/p/mono/packages/web/src', 11 * MIN), row('a', '/p/mono/packages/api', 12 * MIN), row('q', '/p/quiet/docs/plan')] });
  const { model, rooms, run } = office(fake);
  await run(12000, (r) => assert.ok(!(r['/p/mono'] || []).some((id) => id.startsWith('w')), 'never in the outer one, even while the inner one is being asked about'));
  assert.deepEqual(rooms(), { '/p/mono': ['m', 'a'], '/p/mono/packages/web': ['w', 'ws'], '/p/quiet': ['q'] });
  assert.equal(model().teams.find((t) => t.path === '/p/quiet').title, 'quiet');
  // No answer about the inner one yet: what is there may be its, and waits.
  const slow = cindy({ projects: fake.projects, rows: fake.rows, fails: ['/p/mono/packages/web'] });
  const late = office(slow);
  await late.run(12000);
  assert.deepEqual(late.rooms(), { '/p/mono': ['m', 'a'], '/p/quiet': ['q'] });
  slow.fails.clear();
  await late.run(30000);
  assert.deepEqual(late.rooms(), rooms());
});

test('a folder in no project stays a conversation, the folders above it asked about every ten minutes at most', async () => {
  const fake = cindy({ projects: ['/p/app'], rows: [row('own', '/p/app'), row('loose', '/tmp/try/one')] });
  const { p, rooms, run } = office(fake);
  await run(15000); // drawn with the session list after the answer
  assert.deepEqual(rooms(), { '/p/app': ['own'], standalone: ['loose'] });
  await run(5 * MIN);
  const asked = () => fake.asked('projectTasks').filter((f) => f.startsWith('/tmp'));
  assert.deepEqual(asked(), ['/tmp/try/one', '/tmp/try', '/tmp']);
  assert.deepEqual(await p.open({ kind: 'session', sessionId: 'loose' }), { ok: true });
  // Registered later, the folder it is in or one above: its room from then on, and in one place only.
  fake.projects.add('/tmp/try');
  await run(11 * MIN);
  assert.deepEqual(rooms(), { '/p/app': ['own'], '/tmp/try': ['loose'] });
  fake.projects.add('/tmp/try/one');
  await run(11 * MIN, (r) => assert.equal(Object.values(r).flat().filter((id) => id === 'loose').length, 1));
  assert.deepEqual(rooms(), { '/p/app': ['own'], '/tmp/try/one': ['loose'] });
  // And taken off the list again.
  fake.projects.delete('/tmp/try/one');
  fake.projects.delete('/tmp/try');
  await run(22 * MIN);
  assert.deepEqual(rooms(), { '/p/app': ['own'], standalone: ['loose'] });
});

test('what Cindy\'s sidebar does not have is not drawn with the project either', async () => {
  const fake = cindy({ projects: ['/p/app'], rows: [row('own', '/p/app'), row('below', '/p/app/x'), row('page', '/p/app/x'), row('check', '/p/app/x', MIN, { source: 'review' }), row('ssh', '/p/app')], unnamed: ['page'], unlisted: ['ssh'] });
  const { rooms, run } = office(fake);
  await run(12000);
  assert.deepEqual(rooms(), { '/p/app': ['own', 'below'] });
  assert.ok(fake.asked('sessionStatus').every((ids) => ids.join() === 'below,page'), 'a review is known for one, and what ran in the project\'s own folder is for Cindy\'s list');
});

test('a Cindy that lists what runs below with the project: each once, and nothing more is asked', async () => {
  const fake = cindy({ projects: ['/p/app'], rows: [row('own', '/p/app'), row('below', '/p/app/x')] });
  fake.listsBelow = true;
  const { model, rooms, run } = office(fake);
  await run(12000);
  assert.deepEqual(rooms(), { '/p/app': ['own', 'below'] });
  assert.equal(model().teams[0].members.length, 2);
  assert.deepEqual(fake.asked('sessionStatus'), []);
});

test('when Cindy does not say how it stands it stays as it was, and is asked about again soon; one that never can leaves it a conversation', async () => {
  const fake = cindy({ projects: ['/p/app'], rows: [row('own', '/p/app', 3 * DAY), row('below', '/p/app/x')], status: { below: 'done' } });
  fake.statusFails = true;
  const { p, model, rooms, run } = office(fake);
  await run(6000);
  assert.deepEqual(rooms(), { '/p/app': ['-own'] });
  assert.equal(p.projects.get('/p/app').state, 'ok', 'the project itself is fine');
  fake.statusFails = false;
  await run(9000);
  assert.deepEqual(rooms(), { '/p/app': ['below', '-own'] });
  fake.statusFails = true;
  fake.status.below = 'idle';
  await p.refreshProject(p.projects.get('/p/app'));
  assert.equal(model().entities.get('task:below').status, 'done', 'as it was');
  // A Cindy without that question: the project's own tasks as ever, and this one as before among the conversations.
  const old = cindy({ projects: ['/p/app'], rows: fake.rows });
  delete old.host.observe.sessionStatus;
  const before = office(old);
  await before.run(15000);
  assert.deepEqual(before.rooms(), { '/p/app': ['-own'], standalone: ['below'] });
});

test('in a folder of a buddy\'s own workspace: in the buddy\'s room', async () => {
  const fake = cindy({ projects: ['/data/bots/b1/workspace'], rows: [row('w', '/data/bots/b1/workspace'), row('below', '/data/bots/b1/workspace/site')], buddies: [{ id: 'b1', name: '阿杏' }] });
  const { p, rooms, run } = office(fake);
  await p.refreshCompanions();
  await run(12000);
  assert.deepEqual(rooms(), { 'companion:b1': ['w', 'below'] });
  // And the search and the counts have it as the buddy's.
  for (const r of fake.rows) p.history.records.set(r.id, historyRecord(r));
  Object.assign(p.history, { fullAt: fake.now, recentAt: fake.now, state: 'ok' });
  p.countHistory();
  assert.deepEqual(p.searchNames('任务').sessions.map((s) => [s.target.sessionId, s.place]).sort(), [['below', { buddy: '阿杏' }], ['w', { buddy: '阿杏' }]]);
  assert.deepEqual([...p.historyCounts.desks.buddies], [['b1', { n: 2, since: NOW - DAY }]]);
  assert.equal(p.historyCounts.desks.projects.size, 0);
});

// ── The search, the counts and the summaries ──────────────────────────────────────────────────

/** The office with its whole session list read, `asked` rounds later. */
async function read(fake, ms = 12000) {
  const o = office(fake);
  for (const r of fake.rows) o.p.history.records.set(r.id, historyRecord(r));
  Object.assign(o.p.history, { fullAt: fake.now, recentAt: fake.now, state: 'ok' });
  o.p.countHistory();
  await o.run(ms);
  return o;
}

test('the search has it under its project, in one group with the project\'s other conversations', async () => {
  const fake = cindy({ projects: ['/p/app', '/p/mono', '/p/mono/web'], rows: [row('own', '/p/app'), row('below', '/p/app/outputs/app-report'), row('m', '/p/mono'), row('w', '/p/mono/web')] });
  const { p } = await read(fake);
  const groups = () => Object.fromEntries(p.searchNames('任务').sessions.map((s) => [s.target.sessionId, [s.place.project, s.projectKey]]));
  const g = groups();
  assert.deepEqual(g.below, ['app', hashStr('/p/app').toString(36)]);
  assert.deepEqual(g.own, g.below);
  assert.deepEqual([g.m[0], g.w[0]], ['mono', 'web']);
  // Found in what was said, in a conversation the office does not know: the same.
  const s = p.metaSession('new', { title: '新的', workingDir: '/p/app/outputs/other', source: 'desktop', companion: null }, '新的', '', new Map());
  assert.deepEqual([s.place, s.projectKey], [{ project: 'app' }, g.own[1]]);
  // Another computer's folders say nothing of the projects here.
  assert.deepEqual(p.metaSession('far', { title: '远的', workingDir: '/p/app/outputs/other', source: 'desktop', companion: null }, '远的', 'dev-2', new Map()).place, { project: 'other', device: 'dev-2' });
});

test('the desks and the year\'s report count it with its project, however long ago it ran', async () => {
  const fake = cindy({
    projects: ['/p/app', '/p/mono', '/p/mono/web', '/p/past'],
    rows: [row('own', '/p/app'), row('below', '/p/app/out/a'), row('long', '/p/app/out/b', 60 * DAY), row('m', '/p/mono'), row('w', '/p/mono/web', 60 * DAY), row('p1', '/p/past', 60 * DAY), row('p2', '/p/past/x/y', 60 * DAY), row('gone', '/p/gone', 60 * DAY)],
  });
  const { p, rooms } = await read(fake, 30000);
  const counts = () => Object.fromEntries([...p.historyCounts.desks.projects].map(([f, v]) => [f, v.n]));
  assert.deepEqual(counts(), { '/p/app': 3, '/p/mono': 1, '/p/mono/web': 1, '/p/past': 2, '/p/gone': 1 });
  assert.deepEqual(p.historyCounts.reports[2026].projects.map((x) => [x.name, x.n]), [['app', 3], ['past', 2], ['gone', 1]]);
  assert.deepEqual(rooms(), { '/p/app': ['own', 'below'], '/p/mono': ['m'] }, 'the old ones are counted, not drawn');
  // Each folder of long ago that may be in a project was asked about once; one on its own never.
  const asked = fake.asked('projectTasks').filter((f) => ['/p/app/out/b', '/p/mono/web', '/p/past', '/p/past/x/y', '/p/gone'].includes(f)).sort();
  assert.deepEqual(asked, ['/p/app/out/b', '/p/mono/web', '/p/past', '/p/past/x/y']);
});

test('no answer about a folder of long ago: not asked again until the next count, and one of this week only at its own pace', async () => {
  const fake = cindy({ projects: ['/p/app'], rows: [row('own', '/p/app'), row('below', '/p/app/out/a'), row('long', '/p/app/out/b', 60 * DAY)], fails: ['/p/app/out/a', '/p/app/out/b'] });
  const { p } = await read(fake, 30000);
  const times = (f) => fake.asked('projectTasks').filter((x) => x === f).length;
  assert.equal(times('/p/app/out/b'), 1);
  assert.equal(times('/p/app/out/a'), 3, 'after 6 and 12 s more');
  assert.equal(p.historyCounts.desks.projects.get('/p/app').n, 3, 'in the project there is until told otherwise');
  p.countHistory();
  await p.pollTasks();
  assert.equal(times('/p/app/out/b'), 2);
});

test('a project left out of the summaries is left out with what ran in its folders, before Cindy was asked too', async () => {
  const fake = cindy({ projects: ['/p/app', '/p/app/web', '/p/open'], rows: [row('own', '/p/app'), row('below', '/p/app/outputs'), row('w', '/p/app/web'), row('o', '/p/open/docs'), row('talk', '')] });
  fake.host.send = async () => ({ ok: false });
  const o = office(fake);
  for (const r of fake.rows) o.p.history.records.set(r.id, historyRecord(r));
  Object.assign(o.p.history, { fullAt: fake.now, recentAt: fake.now, state: 'ok' });
  o.p.summaryOut = new Set([`p:${hashStr('/p/app').toString(36)}`]);
  const left = () => o.p.summarySessions().filter((s) => s.skip).map((s) => s.id).sort();
  assert.deepEqual(left(), ['below', 'own', 'w'], 'nothing known yet: whatever may be in it');
  await o.run(12000);
  assert.deepEqual(left(), ['below', 'own'], 'the project inside it is the owner\'s to leave out by itself');
  // A buddy left out, and a folder of its workspace.
  fake.rows.push(row('site', '/data/bots/b1/workspace/site'));
  o.p.history.records.set('site', historyRecord(fake.rows.at(-1)));
  o.p.summaryOut = new Set(['b:b1']);
  o.p.summaryList = null;
  assert.deepEqual(left(), ['site']);
});
