// Before, a standalone conversation stayed an hour at most after it finished, and not at all when the
// office first read it more than 30 minutes after: opened late, the owner saw none of them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LogicPage } from '../src/logic.js';
import { buildModel } from '../src/model.js';
import { App } from '../src/app.js';

const NOW = Date.parse('2026-12-14T06:00:00Z');
const H = 3600 * 1000;
const iso = (ms) => new Date(ms).toISOString();
const tool = (obj) => ({ content: [{ type: 'text', text: JSON.stringify(obj) }] });

function fakeHost(sessions) {
  return {
    companions: { list: async () => ({ companions: [], observedAt: NOW }), watch: async () => ({ subscriptionId: 's' }), unwatch: async () => ({}) },
    observe: { projectTasks: async () => ({ tasks: [] }), openTask: async () => ({}), openSession: async () => ({}) },
    host: {
      call: async (server, name, args) => {
        if (name === 'list_sessions') return tool({ ok: true, sessions, hasMore: false });
        if (name === 'get_task_digest') {
          const s = sessions.find((x) => x.id === args.session_id);
          const idle = Math.floor((NOW - Date.parse(s.lastActivityAt)) / 60000);
          return tool({ ok: true, phase: 'finished', elapsed_minutes: idle, idle_minutes: idle, last_assistant_line: `${s.title}：好了` });
        }
        if (name === 'get_chat_history') return tool({ ok: true, messages: [{ agentMeta: {} }] });
        return tool({ ok: false, errorCode: 'NOT_FOUND' });
      },
    },
    onHostMessage: () => {},
  };
}

// The conversation area keeps them as long as the setting under More says (12 hours unless set).
test('opened hours after they finished, the conversations within the setting (12 hours unless set) are on the floor; older ones are not', async () => {
  const dlg = (id, title, ago) => ({ id, status: 'active', workspaceKind: 'dialogue', source: 'desktop', messageCount: 20, lastActivityAt: iso(NOW - ago), title });
  const sessions = [dlg('a', '星光相册', 31 * 60000), dlg('b', '告警汇总', 2 * H + 20 * 60000), dlg('c', '周报', 5 * H + 50 * 60000), dlg('d', '上周的', 6 * H + 60000), dlg('e', '昨天的', 12 * H + 60000)];
  const p = new LogicPage(fakeHost(sessions), { postMessage: () => {} }, { now: () => NOW, setTimeout: () => 0, clearTimeout: () => {} });
  await p.pollSessions(true); // the office just opened: every digest is read now, long after they finished
  await p.pollSessions(true); // five a round
  const snap = p.snapshot();
  assert.deepEqual(snap.sessions.items.map((x) => x.id).sort(), ['a', 'b', 'c', 'd']);
  assert.ok(snap.sessions.items.every((x) => x.phase === 'finished'));
  const m = buildModel(snap, { now: NOW });
  const area = m.teams.find((t) => t.kind === 'standalone');
  assert.ok(area, 'the conversation area is there');
  assert.deepEqual(area.members.slice().sort(), ['session:a', 'session:b', 'session:c', 'session:d']);
  assert.equal(m.entities.get('session:b').status, 'done');
  assert.equal(m.entities.get('session:b').reply.firstLine, '告警汇总：好了');
  assert.ok(area.members.every((id) => !m.entities.get(id).quiet), 'no empty desks');
});

test('only the recently finished say their last line now and then; hours-old lines do not come back', () => {
  const ent = (id, ago, extra = {}) => [id, { id, kind: 'session', status: 'done', title: id, lastActivityAt: NOW - ago, reply: { firstLine: `${id} 说完了`, text: `${id} 说完了` }, interactions: [], ...extra }];
  const entities = new Map([
    ent('session:fresh', 20 * 60000),
    ent('session:hour', 59 * 60000),
    ent('session:old', 3 * H),
    ent('companion:buddy', 5 * H, { kind: 'companion', unread: true }),
    ent('session:quiet', 60000, { quiet: true }),
  ]);
  const ctx = { model: { entities }, bubbles: new Map(), doneCursor: undefined, lang: 'zh', _l: () => 'zh', _bubble: App.prototype._bubble };
  const said = new Set();
  for (let i = 0; i < 12; i++) {
    App.prototype._rotateDoneBubble.call(ctx, NOW);
    for (const id of ctx.bubbles.keys()) said.add(id);
    ctx.bubbles.clear();
  }
  assert.deepEqual([...said].sort(), ['companion:buddy', 'session:fresh', 'session:hour']);
});
