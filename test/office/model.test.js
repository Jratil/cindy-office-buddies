import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildModel, normalizeCompanionStatus, sessionStatus, attentionList, STANDALONE_KEEP } from '../../src/office/model.js';
import * as MODEL from '../../src/office/model.js';

const NOW = 1_800_000_000_000;
const comp = (id, status, extra = {}) => ({ id, name: id.toUpperCase(), home: { isSelf: true, online: true, deviceName: 'Mac' }, status, activity: { phase: 'idle' }, interactions: [], ...extra });

test('companion status normalization', () => {
  assert.deepEqual(normalizeCompanionStatus(comp('a', 'unread')), { status: 'done', unread: true });
  assert.deepEqual(normalizeCompanionStatus(comp('a', 'idle', { unread: true })), { status: 'done', unread: true });
  assert.deepEqual(normalizeCompanionStatus(comp('a', 'idle')), { status: 'idle', unread: false });
  assert.deepEqual(normalizeCompanionStatus(comp('a', 'running', { home: { online: false } })), { status: 'offline', unread: false });
  assert.deepEqual(normalizeCompanionStatus(comp('a', 'weird')), { status: 'idle', unread: false });
});

test('session phase maps to status', () => {
  assert.equal(sessionStatus({ phase: 'waiting-answer' }), 'awaiting');
  assert.equal(sessionStatus({ phase: 'usage-limit' }), 'error');
  assert.equal(sessionStatus({ phase: 'finished' }), 'done');
  assert.equal(sessionStatus({ status: 'running', phase: 'idle' }), 'running');
  assert.equal(sessionStatus({}), 'idle');
});

test('companions become rooms; reply first line is extracted', () => {
  const m = buildModel({
    observedAt: NOW,
    companions: { state: 'ok', items: [
      comp('big', 'running', { activity: { phase: 'running', workingPhase: 'testing', summary: '跑单测', startedAt: NOW - 300000 } }),
      comp('small', 'done', { reply: { text: '## 搞定了\n细节…', createdAt: NOW - 1000 } }),
      comp('tiny', 'awaiting', { interactions: [{ ref: 'r1', kind: 'question', title: '用哪个方案？' }] }),
    ] },
  });
  assert.deepEqual(m.teams.map((t) => t.kind), ['companion', 'companion', 'companion']);
  const big = m.entities.get('companion:big');
  assert.equal(big.phase, 'testing');
  assert.equal(m.entities.get('companion:small').reply.firstLine, '搞定了：细节…');
  assert.equal(m.counts.companions, 3);
  assert.equal(m.counts.busy, 1);
  assert.equal(m.counts.waiting, 1);
  assert.equal(m.counts.teams, 0);
  assert.deepEqual(attentionList(m).map((e) => e.id), ['companion:tiny']);
});

test('hide quiet projects (old behaviour): archived and stale tasks stay off the floor; teams sorted by name; cap', () => {
  const tasks = [
    { id: 't1', title: 'A', status: 'running', lastActivityAt: NOW - 1000 },
    { id: 't2', title: 'B', status: 'idle', lastActivityAt: NOW - 10 * 3600_000 }, // stale idle
    { id: 't3', title: 'C', status: 'done', archived: true, lastActivityAt: NOW },
    { id: 't4', title: 'D', status: 'awaiting', lastActivityAt: NOW - 50 * 3600_000 }, // urgent even if old
    { id: 't5', title: 'E', status: 'idle', lastActivityAt: NOW - 3600_000 },
  ];
  const m = buildModel({
    observedAt: NOW,
    projects: { state: 'ok', items: [
      { path: '/x/zeta', name: 'zeta', tasks },
      { path: '/x/alpha', name: 'alpha', tasks: [{ id: 'a1', status: 'error', lastActivityAt: NOW }] },
      { path: '/x/quiet', name: 'quiet', tasks: [{ id: 'q1', status: 'idle', lastActivityAt: NOW - 99 * 3600_000 }] },
    ] },
  }, { maxDesksPerTeam: 2, hideQuiet: true });
  assert.deepEqual(m.teams.map((t) => t.title), ['alpha', 'zeta']);
  const zeta = m.teams[1];
  assert.deepEqual(zeta.members, ['task:t4', 'task:t1']); // awaiting first, then running; capped at 2
  assert.equal(zeta.overflow, 1); // t5 dropped by the cap
  assert.equal(m.hiddenTeams, 1);
  assert.equal(m.counts.teams, 2);
  assert.equal(m.counts.errors, 1);
});

test('those an area has no desk for: with the area, the latest first, with what a list of them shows and opens; counted nowhere', () => {
  const H = 3600_000;
  const task = (id, hours, status = 'done') => ({ id, title: `任务 ${id}`, status, lastActivityAt: NOW - hours * H });
  const talk = (id, min, more = {}) => ({ id, sessionId: id, title: `会话 ${id}`, phase: 'finished', kind: 'dialogue', lastActivityAt: NOW - min * 60000, ...more });
  const rows = (n, make) => Array.from({ length: n }, (_, i) => make(i));
  const far = { deviceId: 'dev', deviceName: '画室' };
  const build = (without = []) => {
    const kept = (list) => list.filter((x) => !without.includes(x.id));
    return buildModel({
      observedAt: NOW,
      companions: { state: 'ok', items: [comp('big', 'idle')] },
      projects: { state: 'ok', items: [
        { path: '/x/zeta', name: 'zeta', tasks: kept([task('old1', 90), task('old2', 40, 'idle'), ...rows(12, (i) => task(`t${i}`, 10 + i)), task('old3', 60), task('gone', 9 * 24)]) },
        { path: '/x/alpha', name: 'alpha', tasks: [task('a1', 1)] },
        { path: '/bots/big/workspace', name: 'workspace', tasks: kept(rows(12, (i) => task(`b${i}`, 1 + i / 4))) }, // the buddy's own workspace: beside the buddy
      ] },
      sessions: { state: 'ok', items: kept([
        ...rows(14, (i) => talk(`c${i}`, 10 + i, i === 13 ? { companionId: 'big' } : {})),
        talk('c-idle', 5, { phase: 'idle' }), // needed less than what is done, and later than that
        ...rows(13, (i) => talk(`dev::r${i}`, 10 + i, { sessionId: `r${i}`, ...far })),
        ...rows(13, (i) => talk(`o${i}`, 10 + i, { kind: 'orca', orcaRole: i === 12 ? 'lead' : 'worker' })),
      ]) },
    }, { now: NOW });
  };
  const m = build();
  const rest = (id) => m.teams.find((t) => t.id === id).rest;
  assert.deepEqual(rest('project:/x/zeta')[0], { id: 'task:old2', kind: 'task', title: '任务 old2', status: 'idle', quiet: true, lastActivityAt: NOW - 40 * H, open: { kind: 'task', taskId: 'old2' } });
  assert.deepEqual(rest('project:/x/zeta').map((e) => e.id), ['task:old2', 'task:old3', 'task:old1'], 'not one that left the floor by its age');
  assert.deepEqual(rest('standalone').map((e) => [e.id, e.kind, e.status, e.quiet, e.open.kind, e.open.sessionId]), [['session:c-idle', 'session', 'idle', false, 'session', 'c-idle'], ['session:c12', 'session', 'done', false, 'session', 'c12'], ['session:c13', 'session', 'done', false, 'session', 'c13']]);
  assert.deepEqual(rest('remote:dev').map((e) => [e.id, e.open.sessionId, e.open.deviceId]), [['session:dev::r12', 'r12', 'dev']]);
  assert.equal(rest('standalone')[2].open.fallbackCompanionId, 'big', 'one a buddy sent opens the buddy where Cindy does not open it');
  assert.deepEqual(rest('orca').map((e) => e.id), ['session:o11'], 'the lead keeps its desk');
  assert.deepEqual(rest('companion:big').map((e) => [e.id, e.open.taskId]), [['task:b11', 'b11']], 'eleven beside the buddy');
  assert.deepEqual(rest('project:/x/alpha'), []);
  for (const t of m.teams) assert.equal(t.overflow, t.rest.length, t.id);
  const all = m.teams.flatMap((t) => t.rest.map((e) => e.id));
  assert.ok(all.every((id) => !m.entities.has(id)));
  assert.deepEqual(m.counts, build(all.map((id) => id.replace(/^(task|session):/, ''))).counts, 'the top bar says the same without them');
});

test('default: tasks quiet for over 6 hours keep an empty desk; projects stay for 7 days; quiet-only projects come last', () => {
  const H = 3600_000;
  const m = buildModel({
    observedAt: NOW,
    companions: { state: 'ok', items: [comp('big', 'idle')] },
    projects: { state: 'ok', items: [
      { path: '/x/zeta', name: 'zeta', tasks: [
        { id: 't1', title: 'A', status: 'running', lastActivityAt: NOW - 1000 },
        { id: 't2', title: 'B', status: 'idle', lastActivityAt: NOW - 10 * H }, // quiet
        { id: 't3', title: 'C', status: 'done', archived: true, lastActivityAt: NOW },
        { id: 't4', title: 'D', status: 'awaiting', lastActivityAt: NOW - 50 * H }, // urgent even if old
        { id: 't5', title: 'E', status: 'idle', lastActivityAt: NOW - H }, // idle under 6 h: in the lounge
        { id: 't6', title: 'F', status: 'done', lastActivityAt: NOW - 20 * H }, // finished yesterday: quiet
      ] },
      { path: '/x/alpha', name: 'alpha', tasks: [{ id: 'a1', status: 'error', lastActivityAt: NOW }] },
      { path: '/x/aaquiet', name: 'aaquiet', tasks: [{ id: 'q1', title: 'Q', status: 'idle', lastActivityAt: NOW - 99 * H }] },
      { path: '/x/old', name: 'old', tasks: [{ id: 'o1', status: 'idle', lastActivityAt: NOW - 8 * 24 * H }] },
      { path: '/bots/big/workspace', name: 'workspace', tasks: [{ id: 'w1', status: 'idle', lastActivityAt: NOW - 10 * H }] },
    ] },
  }, { maxDesksPerTeam: 4 });
  // Quiet-only projects go after the ones where someone is around, even if alphabetically first.
  assert.deepEqual(m.teams.map((t) => t.title), ['BIG', 'alpha', 'zeta', 'aaquiet']);
  const zeta = m.teams.find((t) => t.title === 'zeta');
  assert.deepEqual(zeta.members, ['task:t4', 'task:t1', 'task:t5', 'task:t2']); // people first, then empty desks (newest)
  assert.equal(zeta.overflow, 1); // t6 (older than t2) over the cap of 4: "+1"
  assert.equal(m.entities.get('task:t2').quiet, true);
  assert.ok(!m.entities.has('task:t6'));
  assert.ok(!m.entities.get('task:t5').quiet);
  const aq = m.teams.find((t) => t.title === 'aaquiet');
  assert.equal(aq.quietOnly, true);
  assert.equal(m.entities.get('task:q1').quiet, true);
  assert.equal(m.hiddenTeams, 0);
  // A buddy's own room never keeps empty desks.
  assert.ok(!m.entities.has('task:w1'));
  assert.equal([...m.entities.values()].filter((e) => e.quiet).length, 2); // t2 and q1 (t6 is over the cap)
  assert.equal(m.counts.teams, 3);
});

test('hide quiet projects counts the projects it hides', () => {
  const m = buildModel({
    observedAt: NOW,
    projects: { state: 'ok', items: [
      { path: '/x/a', name: 'a', tasks: [{ id: 'a1', status: 'idle', lastActivityAt: NOW - 30 * 3600_000 }] },
      { path: '/x/b', name: 'b', tasks: [{ id: 'b1', status: 'running', lastActivityAt: NOW }] },
    ] },
  }, { hideQuiet: true });
  assert.deepEqual(m.teams.map((t) => t.title), ['b']);
  assert.equal(m.hiddenTeams, 1);
  assert.ok(![...m.entities.values()].some((e) => e.quiet));
});

test('sessions: what a buddy sent out without a project is at the shared desks with the owner\'s own, another computer\'s in an area of theirs, helpers by whom they help', () => {
  const m = buildModel({
    observedAt: NOW,
    companions: { state: 'ok', items: [comp('big', 'running')] },
    projects: { state: 'ok', items: [{ path: '/p', name: 'p', tasks: [{ id: 'desk1', status: 'running', lastActivityAt: NOW }] }] },
    sessions: { state: 'ok', items: [
      { id: 's1', title: '委派任务', phase: 'running', companionId: 'big', lastActivityAt: NOW },
      { id: 's2', title: '独立对话', phase: 'finished', lastActivityAt: NOW },
      { id: 'dev2::s3', sessionId: 's3', title: '远程', phase: 'waiting-answer', deviceId: 'dev2', deviceName: 'Studio', lastActivityAt: NOW },
      { id: 'w1', role: 'worker', parentId: 'desk1', phase: 'running', title: 'Worker', lastActivityAt: NOW },
      { id: 'w2', role: 'worker', parentId: 'gone', phase: 'running', title: 'Orphan', lastActivityAt: NOW },
    ] },
  });
  assert.equal(m.entities.get('session:s1').teamId, 'standalone');
  assert.equal(m.entities.get('session:s1').delegatedBy, 'BIG', 'with the buddy\'s tag');
  assert.equal(m.entities.get('session:s2').teamId, 'standalone');
  const remote = m.entities.get('session:dev2::s3');
  assert.equal(remote.teamId, 'remote:dev2');
  assert.deepEqual(remote.open, { kind: 'session', sessionId: 's3', deviceId: 'dev2' });
  assert.equal(m.entities.get('session:w1').parentId, 'task:desk1');
  assert.equal(m.entities.get('session:w1').kind, 'worker');
  assert.ok(!m.entities.has('session:w2'));
  assert.deepEqual(m.teams.map((t) => t.kind), ['companion', 'project', 'standalone', 'remote']);
  assert.deepEqual(m.teams.map((t) => t.members), [['companion:big'], ['task:desk1'], ['session:s1', 'session:s2'], ['session:dev2::s3']], 'nobody but the buddy at their desk');
});

test('the shared desks: the owner\'s own conversations, what a schedule or a plugin opened, tasks in a folder that is no project, and what a buddy sent; none of a buddy\'s chats, which are on the buddy', () => {
  const at = (id, kind, more = {}) => ({ id, kind, title: id, phase: 'running', lastActivityAt: NOW, ...more });
  const m = buildModel({
    observedAt: NOW,
    companions: { state: 'ok', items: [comp('big', 'idle')] },
    sessions: { state: 'ok', items: [
      at('own', 'dialogue'), at('cron', 'scheduled', { ephemeral: true }), at('plugin', 'dialogue'), at('folder', 'unregistered'), at('sent', 'dialogue', { companionId: 'big' }), at('gone', 'dialogue', { companionId: 'nobody' }),
      ...['group', 'thread', 'im'].map((id) => at(id, 'companionSide', { companionId: 'big', groupLane: id === 'group' ? true : undefined })),
    ] },
  });
  assert.deepEqual(m.teams.map((t) => [t.id, t.members.slice().sort()]), [['companion:big', ['companion:big']], ['standalone', ['session:cron', 'session:folder', 'session:gone', 'session:own', 'session:plugin', 'session:sent']]]);
  assert.deepEqual([...m.entities.values()].filter((e) => e.delegatedBy).map((e) => [e.id, e.delegatedBy]), [['session:sent', 'BIG']], 'the tag says who sent it; a buddy who is not in the office none');
  assert.deepEqual(m.entities.get('companion:big').sideChats.map((c) => c.id).sort(), ['session:group', 'session:im', 'session:thread']);
});

// ── One of Cindy's teams at work together (Orca) ──

const MINUTE = 60000;
/** A lead or a worker as the logic page sends them, active `min` minutes ago; one of `kind` 'orca' is only there for the team. */
const mate = (id, orcaRole, phase, min = 0, more = {}) => ({ id, sessionId: id, kind: 'orca', orcaRole, title: id, phase, lastActivityAt: NOW - min * MINUTE, ...more });
const withTeam = (items, { tasks = [], ...opts } = {}) => buildModel({
  observedAt: NOW,
  companions: { state: 'ok', items: [comp('big', 'idle')] },
  projects: { state: 'ok', items: [{ path: '/p', name: 'p', tasks }] },
  sessions: { state: 'ok', items },
}, opts);
const areas = (m) => Object.fromEntries(m.teams.map((t) => [t.id, t.members]));

test('a lead sits with its workers in an area of their own, right after the buddies: a conversation, a buddy\'s for the team, or a project\'s task, which leaves its project\'s desk', () => {
  const tasks = [{ id: 'lead', title: '改登录页', status: 'running', lastActivityAt: NOW, orcaRole: 'lead', companionId: 'big' }, { id: 'other', title: '写文档', status: 'running', lastActivityAt: NOW }];
  const m = withTeam([mate('w1', 'worker', 'running', 1), mate('talk', 'lead', 'finished', 5, { kind: 'dialogue' }), { id: 'own', kind: 'dialogue', phase: 'running', lastActivityAt: NOW }, mate('w2', 'worker', 'waiting-answer', 9), mate('team', 'lead', 'running', 2, { companionId: 'big' })], { tasks });
  assert.deepEqual(areas(m), { 'companion:big': ['companion:big'], orca: ['task:lead', 'session:team', 'session:talk', 'session:w2', 'session:w1'], 'project:/p': ['task:other'], standalone: ['session:own'] }, 'the leads first, then whoever needs the owner');
  const e = (id) => m.entities.get(id);
  assert.deepEqual([e('task:lead').kind, e('task:lead').orcaRole, e('task:lead').projectName, e('task:lead').open.taskId], ['task', 'lead', 'p', 'lead'], 'still the project\'s task');
  assert.deepEqual(['task:lead', 'session:team', 'session:talk', 'session:w1'].map((id) => e(id).delegatedBy || null), ['BIG', 'BIG', null, null]);
  assert.deepEqual([e('session:team').sentBy, e('session:team').open.fallbackCompanionId], ['companion:big', 'big'], 'a buddy\'s own is the buddy\'s, and opens like their chats');
  assert.deepEqual([new Set(['task:lead', 'session:w1'].map((id) => e(id).lookKey)).size, m.entities.size, m.counts.busy, m.counts.waiting, m.counts.teams], [1, 8, 5, 1, 3], 'each once');
  // The only one of its project: that has no desks then.
  assert.deepEqual(Object.keys(areas(withTeam([mate('w1', 'worker', 'running')], { tasks: tasks.slice(0, 1) }))), ['companion:big', 'orca']);
});

test('half an hour after a team is done its area is gone, and who was only there for it: a lead goes back to its project\'s desk, or to the shared ones for as long as any conversation; it stays while a worker is at it', () => {
  const lead = (status, min) => ({ id: 'lead', title: '改登录页', status, lastActivityAt: NOW - min * MINUTE, orcaRole: 'lead' });
  const talk = (min) => mate('talk', 'lead', 'finished', min, { kind: 'dialogue' });
  const done = (min) => areas(withTeam([talk(min), mate('team', 'lead', 'finished', min, { companionId: 'big' }), mate('w1', 'worker', 'idle', min)], { tasks: [lead('done', min)] }));
  assert.deepEqual(done(30), { 'companion:big': ['companion:big'], orca: ['task:lead', 'session:talk', 'session:team', 'session:w1'] });
  assert.deepEqual(done(31), { 'companion:big': ['companion:big'], 'project:/p': ['task:lead'], standalone: ['session:talk'] });
  assert.deepEqual([12 * 60, 12 * 60 + 1].map((min) => Boolean(done(min).standalone)), [true, false], 'as set for the conversations');
  // Its own turn over for hours, while somebody still works for it, asks something or has failed.
  for (const phase of ['running', 'waiting-permission', 'errored']) assert.deepEqual(areas(withTeam([talk(300), mate('w1', 'worker', phase, 200), mate('w2', 'worker', 'finished', 31)], { tasks: [lead('done', 300)] })).orca, ['task:lead', 'session:talk', 'session:w1'], phase);
  // One of yesterday's is not called back for that.
  assert.deepEqual(areas(withTeam([mate('w1', 'worker', 'running')], { tasks: [lead('done', 24 * 60)] })), { 'companion:big': ['companion:big'], orca: ['session:w1'], 'project:/p': ['task:lead'] });
  // Out of reach on another computer: as long as anybody who rests.
  const far = { deviceId: 'dev', deviceName: '画室', deviceOnline: false };
  assert.deepEqual([withTeam([mate('dev::w', 'worker', 'running', 29, far)]).entities.get('session:dev::w').status, withTeam([mate('dev::w', 'worker', 'running', 31, far)]).entities.size], ['offline', 1]);
});

test('a lead at work sits with its team as long as one of its workers is at it, or was half an hour ago; else it is at its own desk like anybody else', () => {
  const tasks = [{ id: 'lead', title: '改登录页', status: 'running', lastActivityAt: NOW, orcaRole: 'lead' }];
  const talk = mate('talk', 'lead', 'running', 0, { kind: 'dialogue' });
  const at = (...workers) => {
    const { entities } = withTeam([talk, ...workers], { tasks });
    return ['task:lead', 'session:talk'].map((id) => entities.get(id).teamId);
  };
  const [ALONE, BOTH] = [['project:/p', 'standalone'], ['orca', 'orca']];
  assert.deepEqual(at(), ALONE, 'none in the office');
  const worker = (phase, min, parentId) => mate(`w${min}`, 'worker', phase, min, { parentId });
  for (const phase of ['idle', 'finished']) assert.deepEqual([at(worker(phase, 30, 'lead')), at(worker(phase, 31, 'lead')), at(worker(phase, 100 * 60, 'lead'))], [['orca', 'standalone'], ALONE, ALONE], phase);
  for (const phase of ['running', 'waiting-answer', 'errored']) assert.deepEqual(at(worker(phase, 600, 'talk')), ['project:/p', 'orca'], `${phase}: the one it works for, not the other`);
  assert.deepEqual(at(worker('running', 1, 'lead'), worker('running', 2, 'talk')), BOTH);
  // Whom one works for may not be known yet, or be somebody who is not here.
  assert.deepEqual([at(worker('running', 1)), at(worker('running', 1, 'gone')), at(mate('w', 'worker', 'running', 1, { parentCompanionId: 'big' }))], [BOTH, ALONE, ALONE]);
  // One that is a project's task as well: the list of conversations knows whom it works for.
  const inProject = (more) => withTeam([talk, ...more], { tasks: [...tasks, { id: 'w', title: '测试', status: 'running', lastActivityAt: NOW, orcaRole: 'worker' }] }).entities;
  assert.deepEqual(['task:lead', 'session:talk', 'task:w'].map((id) => inProject([]).get(id).teamId), ['orca', 'orca', 'orca']);
  assert.deepEqual(['task:lead', 'session:talk', 'task:w'].map((id) => inProject([mate('w', 'worker', 'running', 0, { parentId: 'talk' })]).get(id).teamId), ['project:/p', 'orca', 'orca']);
  // A buddy's conversation for a team has no desk but there.
  const own = withTeam([mate('team', 'lead', 'running', 0, { companionId: 'big' })]);
  assert.equal(own.entities.get('session:team').teamId, 'orca');
});

test('with no team at work its area is not there, unless it is switched on; then it is empty, and one that comes has it', () => {
  const rests = [{ id: 'own', kind: 'dialogue', phase: 'idle', lastActivityAt: NOW }];
  assert.equal(MODEL.MODEL_DEFAULTS.orcaIdle, false);
  assert.deepEqual(areas(withTeam(rests)), { 'companion:big': ['companion:big'], standalone: ['session:own'] });
  const on = withTeam(rests, { orcaIdle: true });
  assert.deepEqual([areas(on), on.teams[1].emptyOrca], [{ 'companion:big': ['companion:big'], orca: [], standalone: ['session:own'] }, true]);
  const busy = withTeam([...rests, mate('w1', 'worker', 'running')], { orcaIdle: true });
  assert.deepEqual([areas(busy).orca, busy.teams[1].emptyOrca], [['session:w1'], undefined], 'the same area');
});

test('short-lived ones leave a quarter of an hour after they are done, whatever is set for the conversations; at work, waiting or failed they stay', () => {
  const run = (id, phase, min, more = {}) => ({ id, kind: 'scheduled', ephemeral: true, phase, title: id, lastActivityAt: NOW - min * MINUTE, ...more });
  const items = [
    run('now', 'finished', 15), run('over', 'finished', 16), run('rests', 'idle', 16), run('long', 'running', 600), run('asks', 'waiting-answer', 600), run('failed', 'errored', 600),
    { id: 'talk', kind: 'dialogue', phase: 'finished', title: 'talk', lastActivityAt: NOW - 16 * MINUTE },
    run('dev::far', 'finished', 16, { sessionId: 'far', deviceId: 'dev', deviceName: '画室' }),
    run('routine', 'finished', 16, { kind: 'companionSide', companionId: 'big' }), run('routine2', 'finished', 15, { kind: 'companionSide', companionId: 'big' }),
  ];
  for (const keep of ['1h', '7d']) {
    const m = withTeam(items, { standaloneKeepMs: STANDALONE_KEEP[keep] });
    assert.deepEqual(m.teams.map((t) => [t.id, t.members.slice().sort()]), [['companion:big', ['companion:big']], ['standalone', ['session:asks', 'session:failed', 'session:long', 'session:now', 'session:talk']]], keep);
    assert.deepEqual(m.entities.get('companion:big').sideChats.map((c) => c.id), ['session:routine2'], 'nor on the buddy whose routine it was');
  }
});

// The shared desks keep them as long as the setting under More says (12 hours unless set), another
// computer's area 6 hours.
test('sessions not at work stay their area\'s time after their last activity, finished or idle, then go without an empty desk', () => {
  const H = 3600 * 1000;
  const build = (items, o = {}) => buildModel({ observedAt: NOW, companions: { state: 'ok', items: [comp('big', 'idle')] }, sessions: { state: 'ok', items } }, o);
  const items = [
    { id: 'done5', title: '做完 5 小时', phase: 'finished', lastActivityAt: NOW - 5 * H },
    { id: 'done7', title: '做完 7 小时', phase: 'finished', lastActivityAt: NOW - 7 * H },
    { id: 'done12', title: '做完正好 12 小时', phase: 'finished', lastActivityAt: NOW - 12 * H },
    { id: 'done13', title: '做完 13 小时', phase: 'finished', lastActivityAt: NOW - 13 * H },
    { id: 'idle7', title: '空闲 7 小时', phase: 'idle', lastActivityAt: NOW - 7 * H },
    { id: 'idle13', title: '空闲 13 小时', phase: 'idle', lastActivityAt: NOW - 13 * H },
    { id: 'run30', title: '一条长命令', phase: 'running', lastActivityAt: NOW - 30 * H },
    { id: 'wait30', title: '等你 30 小时', phase: 'waiting-answer', lastActivityAt: NOW - 30 * H },
    { id: 'err30', title: '出错 30 小时', phase: 'errored', lastActivityAt: NOW - 30 * H },
    // One a buddy sent is at the shared desks like the others; another computer's: 6 hours, whatever the setting.
    { id: 'sent5', title: '伙伴派的', kind: 'dialogue', phase: 'finished', companionId: 'big', lastActivityAt: NOW - 5 * H },
    { id: 'sent7', title: '伙伴派的，早了', kind: 'dialogue', phase: 'finished', companionId: 'big', lastActivityAt: NOW - 7 * H },
    { id: 'dev2::r5', sessionId: 'r5', title: '远程', phase: 'finished', deviceId: 'dev2', deviceName: 'Studio', lastActivityAt: NOW - 5 * H },
    { id: 'dev2::r7', sessionId: 'r7', title: '远程，早了', phase: 'finished', deviceId: 'dev2', deviceName: 'Studio', lastActivityAt: NOW - 7 * H },
  ];
  const m = build(items);
  const standalone = m.teams.find((t) => t.kind === 'standalone');
  const always = ['session:err30', 'session:run30', 'session:wait30'];
  assert.deepEqual(standalone.members.slice().sort(), ['session:done12', 'session:done5', 'session:done7', ...always, 'session:idle7', 'session:sent5', 'session:sent7'].sort(), '12 hours unless set');
  assert.equal(m.entities.get('session:done7').status, 'done');
  assert.ok(!standalone.members.some((id) => m.entities.get(id).quiet), 'nobody is an empty desk');
  assert.deepEqual(m.teams.find((t) => t.kind === 'companion').members, ['companion:big']);
  assert.deepEqual(m.teams.find((t) => t.kind === 'remote').members, ['session:dev2::r5']);
  const area = (keep) => {
    const x = build(items, { standaloneKeepMs: STANDALONE_KEEP[keep] });
    const t = x.teams.find((y) => y.kind === 'standalone');
    assert.deepEqual(x.teams.find((y) => y.kind === 'remote').members, ['session:dev2::r5'], `${keep}: another computer's keep 6 hours`);
    return t.members.filter((id) => !always.includes(id)).sort();
  };
  assert.deepEqual(area('1h'), []);
  assert.deepEqual(area('12h'), ['session:done12', 'session:done5', 'session:done7', 'session:idle7', 'session:sent5', 'session:sent7']);
  assert.deepEqual(area('24h'), ['session:done12', 'session:done13', 'session:done5', 'session:done7', 'session:idle13', 'session:idle7', 'session:sent5', 'session:sent7']);
  assert.deepEqual(area('7d'), area('24h'));
  const empty = build([{ id: 'done13', title: '做完 13 小时', phase: 'finished', lastActivityAt: NOW - 13 * H }]);
  assert.ok(!empty.teams.some((t) => t.kind === 'standalone'));
  assert.ok(!empty.entities.has('session:done13'));
});

test('problems are surfaced but do not break the model', () => {
  const m = buildModel({ observedAt: NOW, companions: { state: 'denied' }, projects: { state: 'unsupported' }, sessions: { state: 'off' } });
  assert.deepEqual(m.problems.map((p) => p.source + ':' + p.state), ['companions:denied', 'projects:unsupported']);
  assert.equal(m.teams.length, 0);
});

test('a buddy-sent task with a project stays in the project, tagged; one without a project sits at the shared desks, tagged as well; the buddy\'s own workspace is the buddy\'s room', () => {
  const m = buildModel({
    observedAt: NOW,
    companions: { state: 'ok', items: [comp('big', 'running')] },
    projects: { state: 'ok', items: [
      { path: '/p', name: 'p', tasks: [
        { id: 'd1', title: '委派', status: 'running', lastActivityAt: NOW, companionId: 'big' },
        { id: 'own', title: '自己的', status: 'running', lastActivityAt: NOW },
        { id: 'lost', title: '找不到伙伴', status: 'running', lastActivityAt: NOW, companionId: 'gone' },
      ] },
      { path: '/Users/demo/x/bots/big/workspace', name: 'workspace', tasks: [{ id: 'ws1', title: '给书架排序', status: 'running', lastActivityAt: NOW, companionId: 'big' }] },
    ] },
    sessions: { state: 'ok', items: [
      { id: 'sub:x:1', role: 'worker', parentCompanionId: 'big', phase: 'running', title: '查资料', lastActivityAt: NOW },
      { id: 'im1', kind: 'companionSide', companionId: 'big', phase: 'running', title: '合唱群', lastActivityAt: NOW },
      { id: 'dlg1', kind: 'dialogue', companionId: 'big', phase: 'running', title: '读书笔记', lastActivityAt: NOW },
    ] },
  });
  const d1 = m.entities.get('task:d1');
  assert.equal(d1.teamId, 'project:/p', 'stays in its project');
  assert.equal(d1.delegatedBy, 'BIG');
  assert.equal(d1.delegatedById, 'big');
  const own = m.entities.get('task:own');
  assert.equal(own.teamId, 'project:/p');
  assert.equal(own.delegatedBy, undefined, "the owner's own task carries no tag");
  assert.equal(m.entities.get('task:lost').teamId, 'project:/p');
  assert.equal(m.entities.get('task:lost').delegatedBy, undefined, 'a buddy that is not in the list tags nothing');
  // A buddy's own workspace is not a project: its tasks sit in the buddy's room, no "workspace" team.
  assert.equal(m.entities.get('task:ws1').teamId, 'companion:big');
  assert.ok(m.entities.get('task:ws1').inBuddyWorkspace);
  assert.ok(!m.teams.some((t) => t.title === 'workspace'));
  const dlg = m.entities.get('session:dlg1');
  assert.equal(dlg.teamId, 'standalone');
  assert.equal(dlg.delegatedById, 'big');
  const sub = m.entities.get('session:sub:x:1');
  assert.equal(sub.parentId, 'companion:big');
  // The buddy's IM group chat is listed on the buddy, not drawn as a second person.
  assert.ok(!m.entities.has('session:im1'));
  assert.deepEqual(m.entities.get('companion:big').sideChats.map((c) => c.title), ['合唱群']);
});

test('a session that observe already shows as a project task is not drawn twice', () => {
  const m = buildModel({
    observedAt: NOW,
    projects: { state: 'ok', items: [{ path: '/p', name: 'p', tasks: [{ id: 'same', title: '任务', status: 'running', lastActivityAt: NOW }] }] },
    sessions: { state: 'ok', items: [{ id: 'same', title: '任务', phase: 'running', lastActivityAt: NOW }] },
  });
  assert.ok(m.entities.has('task:same'));
  assert.ok(!m.entities.has('session:same'));
  assert.equal(m.counts.busy, 1);
});

test('open targets: buddy IM chats open the buddy, specialists open their parent, a team\'s worker its lead, delegated sessions keep a fallback', () => {
  const m = buildModel({
    observedAt: NOW,
    companions: { state: 'ok', items: [comp('big', 'running')] },
    projects: { state: 'ok', items: [{ path: '/p', name: 'p', tasks: [{ id: 'd', title: 't', status: 'running', lastActivityAt: NOW }] }] },
    sessions: { state: 'ok', items: [
      { id: 'im', kind: 'companionSide', companionId: 'big', phase: 'running', lastActivityAt: NOW },
      { id: 'del', kind: 'dialogue', companionId: 'big', phase: 'running', lastActivityAt: NOW },
      { id: 'sub', role: 'worker', parentId: 'd', phase: 'running', lastActivityAt: NOW },
      mate('w-task', 'worker', 'running', 0, { parentId: 'd' }), mate('w-team', 'worker', 'running', 0, { parentId: 'team' }), mate('team', 'lead', 'running', 0, { companionId: 'big' }),
      mate('w-buddy', 'worker', 'running', 0, { parentCompanionId: 'big' }), mate('w-lost', 'worker', 'running', 0, { parentId: 'gone' }),
    ] },
  });
  assert.ok(!m.entities.has('session:im'), 'IM chats fold into the buddy (who opens as the buddy)');
  assert.deepEqual(m.entities.get('session:del').open, { kind: 'session', sessionId: 'del', deviceId: undefined, fallbackCompanionId: 'big' });
  assert.deepEqual(m.entities.get('session:sub').open, { kind: 'task', taskId: 'd' });
  // Cindy opens a team's lead, but none of its workers by their id.
  const open = (id) => { const { kind, taskId, sessionId, companionId, fallbackCompanionId } = m.entities.get(`session:${id}`).open; return [kind, taskId || sessionId || companionId, fallbackCompanionId]; };
  assert.deepEqual(['w-task', 'w-team', 'w-buddy', 'w-lost'].map(open), [['task', 'd', undefined], ['session', 'team', 'big'], ['companion', 'big', undefined], ['session', 'w-lost', undefined]]);
});

test("tasks in a buddy's own workspace sit in that buddy's room", () => {
  const m = buildModel({
    observedAt: NOW,
    companions: { state: 'ok', items: [comp('cindy-default', 'idle')] },
    projects: { state: 'ok', items: [
      { path: '/Users/demo/Library/Application Support/CindyGlobal/owners/abc/bots/cindy-default/workspace', name: 'workspace', tasks: [{ id: 'w1', title: '给书架排序', status: 'running', lastActivityAt: NOW }] },
      { path: '/Users/demo/Library/Application Support/CindyGlobal/owners/abc/bots/bot_gone/workspace', name: 'workspace', tasks: [{ id: 'w2', title: '孤儿任务', status: 'running', lastActivityAt: NOW }] },
    ] },
  });
  const w1 = m.entities.get('task:w1');
  assert.equal(w1.teamId, 'companion:cindy-default');
  assert.ok(w1.inBuddyWorkspace);
  assert.equal(w1.delegatedBy, undefined);
  const orphanTeam = m.teams.find((t) => t.kind === 'project');
  assert.equal(orphanTeam.title, 'Buddy bot_gone');
});

test('a buddy IM chat that needs the owner shows on the buddy; a busy chat makes an idle buddy busy', () => {
  const m = buildModel({
    observedAt: NOW,
    companions: { state: 'ok', items: [comp('big', 'running'), comp('small', 'idle'), comp('off', 'offline')] },
    sessions: { state: 'ok', items: [
      { id: 'q', kind: 'companionSide', companionId: 'big', phase: 'waiting-answer', title: '产品群', interactions: [{ ref: null, kind: 'question', title: '周五能上线吗？' }], lastActivityAt: NOW },
      { id: 'r', kind: 'companionSide', companionId: 'small', phase: 'running', title: '羽毛球群', lastActivityAt: NOW },
      { id: 'o', kind: 'companionSide', companionId: 'off', phase: 'errored', title: '旧群', lastActivityAt: NOW },
    ] },
  });
  const big = m.entities.get('companion:big');
  assert.equal(big.status, 'awaiting');
  assert.equal(big.via, '产品群');
  assert.equal(big.interactions[0].title, '周五能上线吗？');
  const small = m.entities.get('companion:small');
  assert.equal(small.status, 'running');
  assert.equal(small.via, '羽毛球群');
  assert.equal(m.entities.get('companion:off').status, 'offline', 'offline stays offline');
  assert.equal(m.counts.waiting, 1);
  assert.equal(m.entities.size, 3, 'no extra people for chats');
});

test("a buddy's error summary becomes the error reason", () => {
  const m = buildModel({ observedAt: NOW, companions: { state: 'ok', items: [{ ...comp('big', 'error'), activity: { summary: '下载天气数据时超时' } }] } });
  const e = m.entities.get('companion:big');
  assert.equal(e.errorText, '下载天气数据时超时');
  assert.equal(e.summary, '');
});

test('counts: a delegated request is not counted twice; specialists are not counted as busy or as a second error', () => {
  const m = buildModel({
    observedAt: NOW,
    companions: { state: 'ok', items: [{ ...comp('big', 'awaiting'), interactions: [{ ref: 'r1', kind: 'question', title: '用哪个配色？' }] }] },
    projects: { state: 'ok', items: [{ path: '/p', name: 'p', tasks: [
      { id: 'd1', title: '配色', status: 'awaiting', lastActivityAt: NOW, companionId: 'big', detail: { question: '用哪个配色？', waitingKind: 'question' } },
      { id: 'e1', title: '构建', status: 'error', lastActivityAt: NOW },
      { id: 'r1', title: '跑测试', status: 'running', lastActivityAt: NOW },
    ] }] },
    sessions: { state: 'ok', items: [
      { id: 'w1', role: 'worker', parentId: 'e1', phase: 'errored', title: '子任务', lastActivityAt: NOW },
      { id: 'w2', role: 'worker', parentId: 'r1', phase: 'running', title: '查文档', lastActivityAt: NOW },
    ] },
  });
  assert.ok(m.entities.get('companion:big').coveredBy, 'buddy request covered by the delegated task');
  assert.equal(m.counts.waiting, 1, 'one request, counted once');
  assert.equal(m.counts.errors, 1, 'the specialist error is the desk error');
  assert.equal(m.counts.busy, 1, 'specialists do not inflate busy');
  assert.deepEqual(attentionList(m).map((e) => e.id).sort(), ['task:d1', 'task:e1']);
});

test('a buddy request that is not a delegated task still counts', () => {
  const m = buildModel({
    observedAt: NOW,
    companions: { state: 'ok', items: [{ ...comp('big', 'awaiting'), interactions: [{ ref: 'r1', kind: 'plan', title: '下周计划' }] }] },
    projects: { state: 'ok', items: [{ path: '/p', name: 'p', tasks: [
      { id: 'd1', title: '配色', status: 'awaiting', lastActivityAt: NOW, companionId: 'big', detail: { question: '用哪个配色？', waitingKind: 'question' } },
    ] }] },
  });
  assert.ok(!m.entities.get('companion:big').coveredBy);
  assert.equal(m.counts.waiting, 2);
});

// The page seats as many as there are stools and folds the others into a "+N" badge (office/helpers.js).
test('every specialist of a desk counts, in order of arrival (none dropped)', () => {
  const m = buildModel({
    observedAt: NOW,
    projects: { state: 'ok', items: [{ path: '/p', name: 'p', tasks: [{ id: 'r1', title: '跑测试', status: 'running', lastActivityAt: NOW }] }] },
    sessions: { state: 'ok', items: [3, 1, 2, 4, 5, 6].map((n) => ({ id: `w${n}`, role: 'worker', parentId: 'r1', phase: 'running', title: `h${n}`, startedAt: NOW - (10 - n) * 1000, lastActivityAt: NOW })) },
  });
  const helpers = [...m.entities.values()].filter((e) => e.parentId === 'task:r1');
  assert.equal(helpers.length, 6);
  assert.deepEqual(helpers.map((e) => e.title), ['h1', 'h2', 'h3', 'h4', 'h5', 'h6']);
  assert.equal(m.entities.get('task:r1').workerOverflow, undefined);
  assert.equal(m.counts.busy, 1, 'helpers do not inflate busy');
});

test('security: avatars are only inline data: images', () => {
  const { safeAvatar } = MODEL;
  assert.equal(safeAvatar({ src: 'https://example.com/a.png' }), null);
  assert.equal(safeAvatar({ src: 'data:image/svg+xml;base64,PHN2Zz4=' }), null);
  assert.deepEqual(safeAvatar({ src: 'data:image/png;base64,iVBORw0KGgo=', fallback: '杏x' }), { src: 'data:image/png;base64,iVBORw0KGgo=', fallback: '杏' });
  assert.deepEqual(safeAvatar({ src: 'javascript:alert(1)', fallback: 'A' }), { src: null, fallback: 'A' });
});

test('the "X派" tag: on what a buddy sent, in a project, at the shared desks and in a team; never the owner\'s own, never in a room', async () => {
  const { showsSentTag } = await import('../../src/office/render.js');
  const { buildLayout } = await import('../../src/office/layout.js');
  const m = buildModel({
    observedAt: NOW,
    companions: { state: 'ok', items: [comp('big', 'running')] },
    projects: { state: 'ok', items: [{ path: '/p', name: 'p', tasks: [
      { id: 'sent', title: '派的', status: 'running', lastActivityAt: NOW, companionId: 'big' },
      { id: 'mine', title: '自己的', status: 'running', lastActivityAt: NOW },
      { id: 'old', title: '安静的', status: 'done', lastActivityAt: NOW - 30 * 3600_000, companionId: 'big' },
    ] }, { path: '/bots/big/workspace', name: 'workspace', tasks: [{ id: 'room', title: '给书架排序', status: 'running', lastActivityAt: NOW, companionId: 'big' }] }] },
    sessions: { state: 'ok', items: [
      { id: 'chat', kind: 'dialogue', companionId: 'big', phase: 'running', title: '没有项目的对话', lastActivityAt: NOW }, { id: 'own', kind: 'dialogue', phase: 'running', title: '自己聊的', lastActivityAt: NOW },
      mate('lead', 'lead', 'running', 0, { companionId: 'big' }), mate('worker', 'worker', 'running'),
    ] },
  });
  const L = buildLayout(m.teams, 40, new Map());
  const zoneOf = (id) => L.zones.find((z) => z.teamId === m.entities.get(id).teamId);
  assert.ok(showsSentTag(m.entities.get('task:sent'), zoneOf('task:sent')));
  assert.ok(showsSentTag(m.entities.get('task:old'), zoneOf('task:old')), 'an empty desk keeps its tag (dimmed)');
  assert.ok(!showsSentTag(m.entities.get('task:mine'), zoneOf('task:mine')), "the owner's own task");
  const tagged = (id) => showsSentTag(m.entities.get(id), zoneOf(id));
  assert.deepEqual(['session:chat', 'session:own', 'session:lead', 'session:worker'].map(tagged), [true, false, true, false]);
  assert.ok(!tagged('task:room'), 'in the buddy room it is plain whose it is');
  assert.ok(!showsSentTag(m.entities.get('companion:big'), zoneOf('companion:big')));
});
