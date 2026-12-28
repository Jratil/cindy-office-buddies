import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deriveProjectRoots, sessionGone, sessionRows, classifySession, teamRole, digestToSession, SessionTracker, originFromHistory, SpecialistTracker, phaseForTool, sessionsQuery, SESSION_KEEP_MS } from '../../src/host/sessions.js';
import { STANDALONE_KEEP } from '../../src/office/model.js';

const NOW = Date.parse('2026-12-04T12:00:00Z');
const iso = (ms) => new Date(ms).toISOString();

test('project roots: a worktree counts as its repository, each once, the latest active first', () => {
  const roots = deriveProjectRoots([
    { workspaceKind: 'project', workingDir: '/a/proj', lastActivityAt: iso(NOW - 1000) },
    { workspaceKind: 'project', workingDir: '/a/proj/.cindy-worktrees/x', lastActivityAt: iso(NOW) },
    { workspaceKind: 'dialogue', workingDir: '/data/dialogues/2026-12-04/abc' },
    { workspaceKind: 'project', workingDir: '/b/other', lastActivityAt: iso(NOW - 5000) },
  ]);
  assert.deepEqual(roots.map((r) => r.path), ['/a/proj', '/b/other']);
});

test('archived, hidden and deleted sessions keep no project in the office, and the tracker knows them as gone', () => {
  assert.equal(sessionGone({ status: 'active' }), false);
  for (const s of [{ status: 'archived' }, { status: 'deleted' }, { status: 'active', hiddenAt: 'x' }]) assert.equal(sessionGone(s), true);
  // A project whose only recent session is archived.
  const roots = deriveProjectRoots([
    { workspaceKind: 'project', workingDir: '/old/office', status: 'archived', lastActivityAt: iso(NOW) },
    { workspaceKind: 'project', workingDir: '/a/proj', status: 'active', lastActivityAt: iso(NOW - 1000) },
    { workspaceKind: 'project', workingDir: '/a/proj/.cindy-worktrees/x', status: 'archived', lastActivityAt: iso(NOW) },
  ]);
  assert.deepEqual(roots.map((r) => r.path), ['/a/proj']);
  const t = new SessionTracker();
  t.ingest([
    { id: 'live', status: 'active', workspaceKind: 'dialogue', lastActivityAt: iso(NOW) },
    { id: 'arch', status: 'archived', workspaceKind: 'project', workingDir: '/a/proj', lastActivityAt: iso(NOW) },
    { id: 'd2::far', deviceId: 'd2', status: 'archived', workspaceKind: 'dialogue', lastActivityAt: iso(NOW) },
  ], { projectPaths: new Set(['/a/proj']) }, NOW);
  assert.equal(t.isGone('arch'), true);
  assert.equal(t.isGone('live'), false);
  assert.equal(t.isGone('nobody'), false);
  assert.equal(t.isGone('d2::far'), true);
  assert.deepEqual([...t.goneIds()].sort(), ['arch', 'd2::far']);
});

test('sessionRows handles local and grouped shapes', () => {
  assert.deepEqual(sessionRows({ sessions: [{ id: 'a' }] }), [{ id: 'a', deviceId: 'local' }]);
  const g = sessionRows({ groups: [{ ok: true, local: true, deviceId: 'local', sessions: [{ id: 'a' }] }, { ok: true, deviceId: 'd2', deviceName: 'Studio', sessions: [{ id: 'd2::b' }] }, { ok: false, deviceId: 'd3' }] });
  assert.deepEqual(g.map((r) => r.deviceId), ['local', 'd2']);
  assert.equal(g[1].deviceName, 'Studio');
  assert.deepEqual(sessionRows(null), []);
});

test('classification follows the documented rules', () => {
  const ctx = { projectPaths: new Set(['/a/proj']) };
  assert.equal(classifySession({ hiddenAt: 'x', status: 'active' }, ctx), 'skip');
  assert.equal(classifySession({ status: 'archived' }, ctx), 'skip');
  assert.equal(classifySession({ status: 'active', companion: { id: 'b1', role: 'canonical' } }, ctx), 'companionMain');
  assert.equal(classifySession({ status: 'active', companion: { id: 'b1', role: 'channel' } }, ctx), 'companionSide');
  assert.equal(classifySession({ status: 'active', workspaceKind: 'project', workingDir: '/a/proj/.cindy-worktrees/z' }, ctx), 'observed');
  assert.equal(classifySession({ status: 'active', workspaceKind: 'project', workingDir: '/elsewhere' }, ctx), 'unregistered');
  assert.equal(classifySession({ status: 'active', workspaceKind: 'dialogue', source: 'scheduler' }, ctx), 'scheduled');
  assert.equal(classifySession({ status: 'active', workspaceKind: 'dialogue', source: 'desktop' }, ctx), 'dialogue');
  assert.equal(classifySession({ status: 'active', deviceId: 'd2', workspaceKind: 'project', workingDir: '/a/proj' }, ctx), 'unregistered');
});

test('a team: its workers and what a buddy opened for it are a kind of their own, wherever they work; a lead is the conversation or task it was, and a buddy who leads from their main conversation that buddy', () => {
  const ctx = { projectPaths: new Set(['/a/proj']) };
  const kind = (over) => classifySession({ status: 'active', workspaceKind: 'dialogue', ...over }, ctx);
  const project = { workspaceKind: 'project', workingDir: '/a/proj' };
  assert.deepEqual([kind({ orcaRole: 'worker', parentSessionId: 'p' }), kind({ orcaRole: 'worker' }), kind({ ...project, orcaRole: 'worker' })], ['orca', 'orca', 'orca'], 'whether it names its lead or not');
  assert.deepEqual([{}, project, { ...project, workingDir: '/elsewhere' }, { source: 'scheduler' }].map((over) => kind({ ...over, orcaRole: 'lead' })), ['dialogue', 'observed', 'unregistered', 'scheduled']);
  const buddy = (role, orcaRole) => ({ companion: { id: 'b1', role }, orcaRole });
  assert.deepEqual([kind(buddy('collab', 'lead')), kind(buddy('collab', 'worker')), kind(buddy('collab')), kind(buddy('canonical', 'lead'))], ['orca', 'orca', 'orca', 'companionMain']);
  assert.deepEqual([buddy('collab', 'worker'), buddy('collab'), buddy('channel'), { orcaRole: 'main' }, null].map(teamRole), ['worker', 'lead', '', '', '']);
  assert.equal(kind({ orcaRole: 'worker', hiddenAt: 'x' }), 'skip');
});

test('the tracker says who leads and who works in a team, a worker by what it does; once over, a lead is there as long as any conversation, the others are not', () => {
  const HOUR = 3600 * 1000;
  const row = (id, over) => ({ id, status: 'active', workspaceKind: 'dialogue', messageCount: 1, lastActivityAt: iso(NOW - 7 * HOUR), ...over });
  const tr = new SessionTracker();
  tr.ingest([row('l', { orcaRole: 'lead', title: 'Worker · 前端 · 说明' }), row('w', { orcaRole: 'worker', title: 'Worker · 前端 · web-1' }), row('c', { companion: { id: 'b1', role: 'collab' }, title: '比价' })], { projectPaths: new Set() }, NOW);
  assert.deepEqual(tr.digestCandidates(9, NOW).map((c) => c.id).sort(), ['c', 'l', 'w'], 'looked at like the others');
  const all = (phase) => { for (const id of ['l', 'w', 'c']) tr.setDigest(id, { phase }, NOW); return tr.visibleItems(NOW); };
  assert.deepEqual(all('running').map((i) => [i.id, i.kind, i.orcaRole, i.title, i.companionId]), [['l', 'dialogue', 'lead', 'Worker · 前端 · 说明', undefined], ['w', 'orca', 'worker', '前端', undefined], ['c', 'orca', 'lead', '比价', 'b1']]);
  assert.deepEqual(all('finished').map((i) => i.id), ['l']);
});

test('short-lived: what a schedule, a buddy\'s routine or a lesson opened, and nothing else; the week\'s list brings none of them, so that they take no conversation\'s place', () => {
  const row = (id, over) => ({ id, status: 'active', workspaceKind: 'dialogue', messageCount: 1, lastActivityAt: iso(NOW), ...over });
  const rows = [row('talk'), row('cron', { source: 'scheduler' }), row('lesson', { source: 'learn' }), row('plugin', { source: 'plugin' }), row('routine', { companion: { id: 'b1', role: 'routine' } }), row('im', { companion: { id: 'b1', role: 'channel' } })];
  const ctx = { projectPaths: new Set() };
  const tr = new SessionTracker();
  tr.ingest(rows, ctx, NOW);
  for (const r of rows) tr.setDigest(r.id, { phase: 'finished' }, NOW);
  assert.deepEqual(tr.visibleItems(NOW).filter((i) => i.ephemeral).map((i) => i.id), ['cron', 'lesson', 'routine']);
  // An hourly schedule of the week, and a conversation from before it all.
  const week = [...Array.from({ length: 100 }, (_, i) => row(`run${i}`, { source: 'scheduler', lastActivityAt: iso(NOW - (i + 1) * 3600 * 1000) })), row('monday', { lastActivityAt: iso(NOW - 6 * 24 * 3600 * 1000) })];
  tr.standaloneKeepMs = STANDALONE_KEEP['7d'];
  tr.ingestWide(week, ctx, NOW);
  assert.deepEqual([...tr.rows.keys()].filter((id) => !rows.some((r) => r.id === id)), ['monday']);
});

test('digest maps to status pieces', () => {
  const d = digestToSession({ phase: 'running', elapsed_minutes: 3, idle_minutes: 0, last_assistant_line: 'hi' }, NOW);
  assert.equal(d.phase, 'running');
  assert.equal(d.startedAt, NOW - 3 * 60000);
  const q = digestToSession({ phase: 'waiting-answer', pending_question: '要不要继续？' }, NOW);
  assert.deepEqual(q.interactions, [{ ref: null, kind: 'question', title: '要不要继续？' }]);
  // However long ago it finished.
  assert.equal(digestToSession({ phase: 'finished', idle_minutes: 45 }, NOW).phase, 'finished');
  assert.equal(digestToSession({ phase: 'finished', idle_minutes: 400, last_assistant_line: '早就好了' }, NOW).replyText, '早就好了');
  assert.equal(digestToSession({ phase: 'finished', idle_minutes: 5, last_assistant_line: '好了' }, NOW).replyText, '好了');
});

test('tracker spends digests on changed, unseen and running sessions, and goes quiet after settling', () => {
  const tr = new SessionTracker();
  const ctx = { projectPaths: new Set() };
  const row = (mc, la) => ({ id: 's1', status: 'active', workspaceKind: 'dialogue', source: 'desktop', messageCount: mc, lastActivityAt: iso(la), title: '对话' });
  tr.ingest([row(10, NOW - 60000)], ctx, NOW);
  assert.deepEqual(tr.digestCandidates(5, NOW).map((c) => c.id), ['s1'], 'never digested');
  tr.setDigest('s1', { phase: 'running' }, NOW);
  assert.equal(tr.digestCandidates(5, NOW + 5000).length, 0, 'running, digest still fresh');
  assert.equal(tr.digestCandidates(5, NOW + 25000).length, 1, 'running and quiet for 20 s: check again');
  tr.ingest([row(14, NOW - 60000)], ctx, NOW + 10000); // changed
  assert.equal(tr.digestCandidates(5, NOW + 10000).length, 1);
  tr.setDigest('s1', { phase: 'finished' }, NOW + 10000);
  tr.ingest([row(14, NOW - 60000)], ctx, NOW + 20000);
  assert.equal(tr.digestCandidates(5, NOW + 30000).length, 0, 'settled + unchanged → no more digests');
  const items = tr.visibleItems(NOW + 30000);
  assert.equal(items.length, 1);
  assert.equal(items[0].phase, 'finished');
  tr.ingest([row(20, NOW + 25000)], ctx, NOW + 40000); // new round
  assert.equal(tr.digestCandidates(5, NOW + 40000).length, 1);
});

test('tracker keeps a change pending until it is digested, even when many sessions change at once', () => {
  const tr = new SessionTracker();
  const ctx = { projectPaths: new Set() };
  const rows = (mc) => Array.from({ length: 8 }, (_, i) => ({ id: `s${i}`, status: 'active', workspaceKind: 'dialogue', messageCount: mc, lastActivityAt: iso(NOW - 3 * 3600 * 1000 - i), title: `t${i}` }));
  tr.ingest(rows(1), ctx, NOW);
  for (const c of tr.digestCandidates(100, NOW)) tr.setDigest(c.id, { phase: 'finished' }, NOW);
  tr.ingest(rows(2), ctx, NOW + 10000); // all eight change (e.g. after sleep)
  const first = tr.digestCandidates(5, NOW + 10000).map((c) => c.id);
  assert.equal(first.length, 5);
  for (const id of first) tr.setDigest(id, { phase: 'waiting-answer' }, NOW + 10000);
  tr.ingest(rows(2), ctx, NOW + 20000); // nothing new changed
  const second = tr.digestCandidates(5, NOW + 20000).map((c) => c.id).sort();
  assert.equal(second.length, 3, 'the three left over are still pending');
  assert.ok(second.every((id) => !first.includes(id)));
});

test('tracker waits for the project list before placing local tasks; failed origins are retried', () => {
  const tr = new SessionTracker();
  tr.ingest([{ id: 't', status: 'active', workspaceKind: 'project', workingDir: '/p', messageCount: 1, lastActivityAt: iso(NOW) }], { projectPaths: new Set(), discoveryReady: false }, NOW);
  assert.equal(tr.rows.get('t').kind, 'pendingProject');
  assert.equal(tr.digestCandidates(5, NOW).length, 0);
  assert.equal(tr.visibleItems(NOW).length, 0);
  tr.ingest([{ id: 't', status: 'active', workspaceKind: 'project', workingDir: '/p', messageCount: 1, lastActivityAt: iso(NOW) }], { projectPaths: new Set(['/p']), discoveryReady: true }, NOW);
  assert.equal(tr.rows.get('t').kind, 'observed');
  assert.deepEqual(tr.originCandidates(['t'], 5, NOW), ['t']);
  tr.originFailed('t', NOW);
  assert.deepEqual(tr.originCandidates(['t'], 5, NOW + 1000), [], 'not again right away');
  assert.deepEqual(tr.originCandidates(['t'], 5, NOW + 6 * 60000), ['t'], 'but later');
  tr.originFailed('t', NOW + 6 * 60000);
  tr.originFailed('t', NOW + 12 * 60000);
  assert.deepEqual(tr.originCandidates(['t'], 5, NOW + 20 * 60000), [], 'gives up after three tries');
});

test('tracker keeps idle and finished sessions for their area\'s time after their last activity, and keeps remote ids', () => {
  const HOUR = 3600 * 1000;
  const tr = new SessionTracker();
  tr.ingest([
    { id: 'a', status: 'active', workspaceKind: 'dialogue', messageCount: 1, lastActivityAt: iso(NOW - 2 * HOUR) },
    { id: 'old', status: 'active', workspaceKind: 'dialogue', messageCount: 1, lastActivityAt: iso(NOW - 7 * HOUR) },
    { id: 'chat', status: 'active', workspaceKind: 'dialogue', companion: { id: 'bot1', role: 'side' }, messageCount: 1, lastActivityAt: iso(NOW - 7 * HOUR) },
    { id: 'd2::b', deviceId: 'd2', deviceName: 'Studio', status: 'active', workspaceKind: 'dialogue', messageCount: 1, lastActivityAt: iso(NOW) },
    { id: 'd2::c', deviceId: 'd2', deviceName: 'Studio', status: 'active', workspaceKind: 'dialogue', messageCount: 1, lastActivityAt: iso(NOW - 7 * HOUR) },
  ], { projectPaths: new Set() }, NOW);
  tr.setDigest('a', { phase: 'idle' }, NOW);
  tr.setDigest('old', { phase: 'finished' }, NOW);
  tr.setDigest('chat', { phase: 'finished' }, NOW);
  tr.setDigest('d2::b', { phase: 'running' }, NOW);
  tr.setDigest('d2::c', { phase: 'finished' }, NOW);
  const items = tr.visibleItems(NOW);
  // The conversation area keeps them 12 hours unless set; a buddy's chat and another computer's, 6.
  assert.deepEqual(items.map((i) => i.id), ['a', 'old', 'd2::b']);
  assert.equal(items[2].sessionId, 'b');
  assert.equal(items[2].deviceId, 'd2');
  assert.deepEqual(tr.visibleItems(NOW + 5 * HOUR).map((i) => i.id), ['a', 'old', 'd2::b'], 'finished 12 hours ago: still there');
  assert.deepEqual(tr.visibleItems(NOW + 5 * HOUR + 1).map((i) => i.id), ['a', 'd2::b'], 'a moment later: gone');
  assert.deepEqual(tr.visibleItems(NOW + 10 * HOUR + 1).map((i) => i.id), ['d2::b'], 'idle 12 hours: gone');
  tr.standaloneKeepMs = STANDALONE_KEEP['1h'];
  assert.deepEqual(tr.visibleItems(NOW).map((i) => i.id), ['a', 'd2::b'], 'set to 1 hour: 6 hours\' worth still sent, of which the page keeps one');
});

// Counted from its last activity: from when the office first read it, it would stay for as long as the office is open.
test('a finished conversation stays its area\'s time from its last activity, whenever the office first read it', () => {
  const HOUR = 3600 * 1000;
  assert.equal(SESSION_KEEP_MS, 6 * HOUR);
  const KEEP = STANDALONE_KEEP['12h'];
  const ended = NOW - 10 * 60000; // its last reply
  const row = { id: 's', status: 'active', workspaceKind: 'dialogue', source: 'desktop', messageCount: 12, lastActivityAt: iso(ended), title: '对话' };
  const digest = (at) => digestToSession({ phase: 'finished', idle_minutes: Math.floor((at - ended) / 60000), last_assistant_line: '好了' }, at);
  // The office open all along: read right after it finished.
  const early = new SessionTracker();
  early.ingest([row], { projectPaths: new Set() }, NOW);
  early.setDigest('s', digest(NOW), NOW);
  // The office opened three hours later: first read then.
  const late = new SessionTracker();
  const opened = NOW + 3 * HOUR;
  late.ingest([row], { projectPaths: new Set() }, opened);
  late.setDigest('s', digest(opened), opened);
  for (const [name, tr] of [['open all along', early], ['opened later', late]]) {
    const [item] = tr.visibleItems(opened + 60000);
    assert.ok(item, `${name}: there 3 hours after it finished`);
    assert.equal(item.phase, 'finished');
    assert.equal(item.replyText, '好了');
    assert.equal(tr.visibleItems(ended + KEEP).length, 1, `${name}: still there at 12 hours`);
    assert.equal(tr.visibleItems(ended + KEEP + 1).length, 0, `${name}: gone after 12 hours`);
  }
});

test('at work, waiting or failed stays however long since the last activity; no last activity, nothing to keep', () => {
  const HOUR = 3600 * 1000;
  const tr = new SessionTracker();
  const phases = ['running', 'provisioning', 'waiting-permission', 'waiting-answer', 'errored', 'usage-limit', 'finished', 'idle'];
  const rows = phases.map((p, i) => ({ id: p, status: 'active', workspaceKind: 'dialogue', messageCount: i, lastActivityAt: iso(NOW - 13 * HOUR) }));
  rows.push({ id: 'never', status: 'active', workspaceKind: 'dialogue', messageCount: 1 });
  tr.ingest(rows, { projectPaths: new Set() }, NOW);
  for (const r of rows) tr.setDigest(r.id, { phase: r.id === 'never' ? 'finished' : r.id }, NOW);
  assert.deepEqual(tr.visibleItems(NOW).map((i) => i.id), ['running', 'provisioning', 'waiting-permission', 'waiting-answer', 'errored', 'usage-limit']);
});

// Also one the owner has typed in: a buddy can have started it all the same.
test('origin candidates: every task, owner-typed ones too, within a budget; answers kept for good', () => {
  const tr = new SessionTracker();
  tr.ingest([
    { id: 'main', status: 'active', companion: { id: 'bot1', role: 'canonical' }, messageCount: 5, lastActivityAt: iso(NOW) },
    { id: 't1', status: 'active', workspaceKind: 'project', workingDir: '/p', messageCount: 5, lastActivityAt: iso(NOW) }, // no userSendAt
    { id: 't2', status: 'active', workspaceKind: 'project', workingDir: '/p', userSendAt: iso(NOW), messageCount: 5, lastActivityAt: iso(NOW) }, // the owner typed in it
    { id: 'd1', status: 'active', workspaceKind: 'dialogue', messageCount: 2, lastActivityAt: iso(NOW - 60000) },
    { id: 'r9', deviceId: 'dev2', status: 'active', workspaceKind: 'dialogue', messageCount: 2, lastActivityAt: iso(NOW) },
  ], { projectPaths: new Set(['/p']) }, NOW);
  assert.equal(tr.companionMains().get('bot1'), 'main');
  // Local conversations outside projects are candidates too; other computers are not.
  assert.deepEqual(tr.originSessionIds().map((s) => s.id), ['d1']);
  const queue = ['t1', 't2', 'd1', 't1'];
  assert.deepEqual(tr.originCandidates(queue, 2, NOW), ['t1', 't2'], 'a budget per round, no repeats');
  assert.deepEqual(tr.originCandidates(queue, 9, NOW), ['t1', 't2', 'd1']);
  tr.setOrigin('t2', 'bot1'); // a buddy started it, even though the owner typed in it later
  tr.setOrigin('t1', null); // the owner's own
  assert.equal(tr.originOf('t2'), 'bot1');
  assert.equal(tr.originOf('t1'), null);
  assert.deepEqual(tr.originCandidates(queue, 9, NOW), ['d1'], 'known answers are never asked again');
  // Who, and the conversation it was sent from.
  const origin = (o) => originFromHistory({ messages: [{ agentMeta: { origin: o }, content: 'never looked at' }] });
  assert.deepEqual(origin({ kind: 'session', senderBotId: 'bot1', senderSessionId: 'chat1' }), { companionId: 'bot1', sessionId: 'chat1', group: null });
  assert.deepEqual(origin({ senderBotId: 'bot1' }), { companionId: 'bot1', sessionId: '', group: null });
  assert.deepEqual(origin({ kind: 'session', senderSessionId: 't1' }), { companionId: null, sessionId: 't1', group: null }, 'sent by a task');
  assert.deepEqual(origin({ kind: 'orca', senderSessionId: 'lead' }), { companionId: null, sessionId: 'lead', group: null }, 'a team worker');
  assert.deepEqual(origin({ kind: 'scheduler', senderSessionId: 's' }), { companionId: null, sessionId: '', group: null }, 'a schedule is nobody');
  assert.deepEqual(origin({ kind: 'scheduler', senderBotId: 'bot1', senderSessionId: 's' }), { companionId: 'bot1', sessionId: 's', group: null }, 'but a buddy\'s is');
  for (const odd of [undefined, null, {}, 7, { senderBotId: 7, senderSessionId: ['x'] }, { senderSessionId: 'x'.repeat(201) }]) assert.deepEqual(origin(odd), { companionId: null, sessionId: '', group: null });
  assert.deepEqual(originFromHistory({ messages: [{}] }), { companionId: null, sessionId: '', group: null });
  for (const empty of [null, {}, { messages: [] }]) assert.equal(originFromHistory(empty), null, 'nothing said there: that is no answer');
});

test('specialists from tool calls only: Agent calls open, sub-agent rows keep alive, the parent acting again closes foreground ones', () => {
  const sp = new SpecialistTracker();
  const rows = [
    // Two Agent calls in one assistant message (same batch): one foreground, one background.
    { role: 'tool_use', toolUseId: 'u1', createdAt: iso(NOW - 50000), content: { toolName: 'Agent', input: { description: '查接口', subagent_type: 'Explore' } } },
    { role: 'tool_use', toolUseId: 'u2', createdAt: iso(NOW - 49500), content: { toolName: 'Agent', input: { description: '后台跑测试', run_in_background: true } } },
    { role: 'tool_result', toolUseId: 'u1', createdAt: iso(NOW - 45000), content: { text: 'ignored: tool output is never used' } },
    { role: 'tool_use', toolUseId: 'x', createdAt: iso(NOW - 10000), agentMeta: { parentUuid: 'u2' }, content: { toolName: 'Read' } },
  ];
  sp.ingest('p1', { messages: rows }, NOW);
  let act = sp.active('p1', NOW);
  assert.deepEqual(act.map((a) => a.title).sort(), ['后台跑测试', '查接口'], 'a tool_result row does not close anything');
  assert.equal(act.find((a) => a.id === 'u2').lastTool, 'Read');
  // The parent's next own tool call: the foreground specialist has returned.
  sp.ingest('p1', { messages: [{ role: 'tool_use', toolUseId: 'e1', createdAt: iso(NOW + 1000), content: { toolName: 'Edit' } }] }, NOW + 1000);
  act = sp.active('p1', NOW + 1000);
  assert.deepEqual(act.map((a) => a.id), ['u2']);
  assert.equal(sp.parentTool('p1', NOW + 1000), 'Edit');
  assert.equal(sp.active('p1', NOW + 200000).length, 0, 'background specialist fades when quiet');
  assert.equal(sp.cursor('p1'), iso(NOW + 1000));
  assert.equal(phaseForTool('Read'), 'reading-file');
  assert.equal(phaseForTool('Grep'), 'searching-files');
  assert.equal(phaseForTool('WebFetch'), 'reading-web');
  assert.equal(phaseForTool('Edit'), 'saving-file');
});

test('specialists: a first read never shows one that already finished; unseen openings still count while active', () => {
  const sp = new SpecialistTracker();
  // Newest rows first, as the logic page asks for them.
  sp.ingest('p1', { messages: [
    { role: 'tool_use', toolUseId: 'b1', createdAt: iso(NOW - 2000), content: { toolName: 'Bash' } },
    { role: 'tool_use', toolUseId: 'old', createdAt: iso(NOW - 12 * 60000), content: { toolName: 'Agent', input: { description: '早就结束了' } } },
  ] }, NOW);
  assert.equal(sp.active('p1', NOW).length, 0, 'the parent moved on after it');
  // Rows from a sub-agent whose opening call is older than what we read.
  sp.ingest('p2', { messages: [{ role: 'tool_use', toolUseId: 's1', createdAt: iso(NOW - 5000), agentMeta: { parentUuid: 'zz' }, content: { toolName: 'Grep' } }] }, NOW);
  assert.deepEqual(sp.active('p2', NOW).map((a) => a.id), ['zz']);
  assert.equal(sp.active('p2', NOW + 120000).length, 0, 'fades when it stops writing');
});

test('sessions query asks for recent activity first', () => {
  const q = sessionsQuery(NOW);
  assert.equal(q.time_field, 'activity');
  assert.equal(q.order, 'desc');
  assert.equal(q.device, 'local');
  assert.ok(Date.parse(q.from) < NOW);
  // Deleted rows too, marked: gone at once like archived ones.
  assert.equal(q.include_deleted, true);
});
