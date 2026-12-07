import { test } from 'node:test';
import assert from 'node:assert/strict';
import { planHelpers, foldStatus } from '../src/helpers.js';
import { buildLayout } from '../src/layout.js';
import { Office, TICK_MS } from '../src/behavior.js';

// 2026-12-05, owner's request: helpers sit on the stools beside the desk they help; when the stools
// are full the others are not drawn and do not wait at the door, they fold into a "+N" badge.
const NOW = Date.parse('2026-12-05T15:00:00+08:00');
const team = (id, kind, members, extra = {}) => ({ id, kind, title: id, members, seed: id.length * 7, ...extra });

function office(W = 16) {
  const teams = [
    team('companion:b', 'companion', ['companion:b'], { companionId: 'b' }), // sidebar: compact room, 1 stool
    team('project:/p', 'project', ['task:t']),
  ];
  const L = buildLayout(teams, W, new Map());
  const entities = new Map([
    ['companion:b', { id: 'companion:b', kind: 'companion', status: 'running', teamId: 'companion:b', name: 'B' }],
    ['task:t', { id: 'task:t', kind: 'task', status: 'running', teamId: 'project:/p', title: 'T' }],
  ]);
  return { teams, L, entities };
}

const helper = (parent, n, status = 'running', startedAt = NOW + n) => ({ id: `w:${parent}:${n}`, kind: 'worker', status, parentId: parent, teamId: '', title: `helper ${n}`, startedAt });

for (const [where, W, parent] of [['compact room (sidebar)', 16, 'companion:b'], ['roomy room (wide window)', 60, 'companion:b'], ['project desk', 16, 'task:t']]) {
  for (const n of [1, 2, 3, 6]) {
    test(`${n} helper(s) at a ${where}: as many sit as there are stools, the rest fold into "+${n}"-style badge`, () => {
      const { teams, L, entities } = office(W);
      const stools = L.desks.get(parent).stools.length;
      assert.ok(stools >= 1, 'every desk has a stool');
      const all = new Map(entities);
      for (let i = 1; i <= n; i++) all.set(helper(parent, i).id, helper(parent, i));
      const plan = planHelpers(all, L.desks);
      const seated = [...plan.seated].filter((id) => id.startsWith(`w:${parent}:`));
      assert.equal(seated.length, Math.min(n, stools));
      const folded = plan.folded.get(parent) || [];
      assert.equal(folded.length, Math.max(0, n - stools), 'the badge number');
      assert.equal(plan.byParent.get(parent).length, n, 'the card and panel list everyone');
      // The floor plan does not change with helpers.
      const again = buildLayout(teams, W, new Map(), { entities: all });
      assert.equal(again.w, L.w);
      assert.equal(again.h, L.h);
      assert.equal(again.signature, L.signature);
      // Only seated helpers become people; nobody waits at the door, nobody is parked.
      const foldedIds = new Set(folded.map((w) => w.id));
      const present = new Map([...all].filter(([id]) => !foldedIds.has(id)));
      const o = new Office(L, { now: NOW, seed: 7 });
      o.sync(present, NOW);
      let now = NOW;
      for (let i = 0; i < 300; i++) {
        now += TICK_MS;
        o.tick(now);
      }
      for (let i = 1; i <= n; i++) {
        const a = o.actors.get(`w:${parent}:${i}`);
        if (foldedIds.has(`w:${parent}:${i}`)) assert.ok(!a, 'a folded helper has no character');
        else {
          assert.ok(a && a.mode === 'sitting' && a.target && a.target.kind === 'stool', `helper ${i} sits on a stool`);
          assert.ok(!a.benched);
        }
      }
      const atDoor = [...o.actors.values()].filter((a) => Math.floor(a.x / 24) === L.entrance.x && Math.floor(a.y / 24) === L.entrance.y);
      assert.equal(atDoor.length, 0, 'nobody stands at the door');
    });
  }
}

test('a folded helper waiting for the owner or stuck on an error colours the badge', () => {
  const { L, entities } = office(16);
  const all = new Map(entities);
  const add = (w) => all.set(w.id, w);
  add(helper('companion:b', 1)); // sits (first to arrive)
  add(helper('companion:b', 2));
  add(helper('companion:b', 3, 'error'));
  let plan = planHelpers(all, L.desks);
  assert.equal(foldStatus(plan.folded.get('companion:b')), 'error');
  add(helper('companion:b', 4, 'awaiting'));
  plan = planHelpers(all, L.desks);
  assert.equal(foldStatus(plan.folded.get('companion:b')), 'awaiting', 'waiting for you comes first, as everywhere');
  assert.equal(plan.folded.get('companion:b')[0].status, 'awaiting', 'the most urgent first in the list');
  assert.equal(foldStatus([helper('x', 1), helper('x', 2)]), null, 'all working: a neutral badge');
});

test('helpers already on a stool keep it when others arrive earlier in the list', () => {
  const { L, entities } = office(16);
  const all = new Map(entities);
  const late = helper('companion:b', 9, 'running', NOW + 100);
  all.set(late.id, late);
  const first = planHelpers(all, L.desks);
  assert.ok(first.seated.has(late.id));
  const early = helper('companion:b', 1, 'running', NOW - 100);
  all.set(early.id, early);
  const second = planHelpers(all, L.desks, first.seated);
  assert.ok(second.seated.has(late.id), 'the one sitting stays');
  assert.deepEqual(second.folded.get('companion:b').map((w) => w.id), [early.id]);
  // When the seated one leaves, the next one takes the stool.
  all.delete(late.id);
  const third = planHelpers(all, L.desks, second.seated);
  assert.ok(third.seated.has(early.id));
  assert.equal(third.folded.size, 0);
});
