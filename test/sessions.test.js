import { test } from 'node:test';
import assert from 'node:assert/strict';
import { projectRootOf, deriveProjectRoots, sessionGone, sessionRows, classifySession, digestToSession, SessionTracker, originFromHistory, SpecialistTracker, phaseForTool, sessionsQuery } from '../src/sessions.js';

const NOW = Date.parse('2026-12-04T12:00:00Z');
const iso = (ms) => new Date(ms).toISOString();

test('project roots strip worktree suffixes and dedupe', () => {
  assert.equal(projectRootOf('/a/proj/.cindy-worktrees/feat-x'), '/a/proj');
  assert.equal(projectRootOf('/a/proj/.worktrees/w1/'), '/a/proj');
  assert.equal(projectRootOf('/a/proj/'), '/a/proj');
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
  // The owner's case: a project whose only recent session was archived (the old path of this plugin).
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
  assert.equal(classifySession({ status: 'active', orcaRole: 'worker', parentSessionId: 'p' }, ctx), 'worker');
  assert.equal(classifySession({ status: 'active', deviceId: 'd2', workspaceKind: 'project', workingDir: '/a/proj' }, ctx), 'unregistered');
});

test('digest maps to status pieces', () => {
  const d = digestToSession({ phase: 'running', elapsed_minutes: 3, idle_minutes: 0, last_assistant_line: 'hi' }, NOW);
  assert.equal(d.phase, 'running');
  assert.equal(d.startedAt, NOW - 3 * 60000);
  const q = digestToSession({ phase: 'waiting-answer', pending_question: '要不要继续？' }, NOW);
  assert.deepEqual(q.interactions, [{ ref: null, kind: 'question', title: '要不要继续？' }]);
  assert.equal(digestToSession({ phase: 'finished', idle_minutes: 45 }, NOW).phase, 'idle');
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

test('tracker hides idle sessions and keeps remote ids', () => {
  const tr = new SessionTracker();
  tr.ingest([
    { id: 'a', status: 'active', workspaceKind: 'dialogue', messageCount: 1, lastActivityAt: iso(NOW) },
    { id: 'd2::b', deviceId: 'd2', deviceName: 'Studio', status: 'active', workspaceKind: 'dialogue', messageCount: 1, lastActivityAt: iso(NOW) },
  ], { projectPaths: new Set() }, NOW);
  tr.setDigest('a', { phase: 'idle' }, NOW);
  tr.setDigest('d2::b', { phase: 'running' }, NOW);
  const items = tr.visibleItems(NOW);
  assert.deepEqual(items.map((i) => i.id), ['d2::b']);
  assert.equal(items[0].sessionId, 'b');
  assert.equal(items[0].deviceId, 'd2');
});

// 2026-12-05: only tasks the owner had never typed in were checked, so a task a buddy started and
// the owner later answered was missed. Every task the office may draw is checked now.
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
  assert.equal(originFromHistory({ messages: [{ agentMeta: { origin: { senderBotId: 'bot1' } } }] }), 'bot1');
  assert.equal(originFromHistory({ messages: [{ agentMeta: {} }] }), null);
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
});
