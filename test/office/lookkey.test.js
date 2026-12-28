import test from 'node:test';
import assert from 'node:assert/strict';
import { buildModel, lookKeyOf, AREA_LOOK } from '../../src/office/model.js';
import { blockKey } from '../../src/office/arrange.js';
import { demoSnapshot } from '../../src/demo/demo.js';

const NOW = 1_800_000_000_000;

test("custom look keys: a buddy wears their own, everyone else the look of the area they sit in, but a conversation a buddy started that of the buddy's", () => {
  for (const t of [0, 40, 300]) {
    const model = buildModel(demoSnapshot(t, NOW), { now: NOW });
    const teams = new Map(model.teams.map((x) => [x.id, x]));
    const kinds = new Set();
    for (const e of model.entities.values()) {
      if (e.kind === 'companion') {
        assert.equal(e.lookKey, e.open.companionId);
        continue;
      }
      const team = teams.get(e.teamId);
      assert.ok(team, `${e.id} has an area`);
      const started = team.kind === 'standalone' && e.delegatedById ? teams.get(`companion:${e.delegatedById}`) : null;
      if (started) assert.equal(e.lookTeam, started.id, e.id);
      assert.equal(e.lookKey, AREA_LOOK + blockKey(started || team), e.id);
      kinds.add(`${e.kind}:${team.kind}${started ? ':started' : ''}`);
      // A specialist wears the look of the area of the one it helps.
      if (e.kind === 'worker') assert.equal(e.lookKey, model.entities.get(e.parentId).kind === 'companion' ? AREA_LOOK + blockKey(teams.get(model.entities.get(e.parentId).teamId)) : model.entities.get(e.parentId).lookKey);
    }
    if (t === 0) for (const k of ['task:project', 'session:standalone', 'session:standalone:started', 'session:remote', 'worker:project']) assert.ok(kinds.has(k), `the demo has ${k}: ${[...kinds]}`);
  }
});

test('area look keys hold no path or id as text, and stay within what the store accepts', () => {
  const project = { kind: 'project', id: 'project:/Users/someone/secret-project', path: '/Users/someone/secret-project' };
  const k = lookKeyOf({ kind: 'task', teamId: project.id }, project);
  assert.match(k, /^area:p:[0-9a-z]{1,8}$/);
  assert.ok(!k.includes('secret'));
  assert.equal(lookKeyOf({ kind: 'session' }, { kind: 'standalone', id: 'standalone' }), 'area:standalone');
  assert.match(lookKeyOf({ kind: 'session' }, { kind: 'remote', id: 'remote:dev-1', deviceId: 'dev-1' }), /^area:r:[0-9a-z]{1,8}$/);
  assert.match(lookKeyOf({ kind: 'session' }, { kind: 'companion', id: 'companion:bot_1', companionId: 'bot_1' }), /^area:c:[0-9a-z]{1,8}$/);
  assert.equal(lookKeyOf({ kind: 'companion', open: { kind: 'companion', companionId: 'bot_1' } }, null), 'bot_1');
  assert.equal(lookKeyOf({ kind: 'task' }, null), null);
  assert.equal(lookKeyOf(null, null), null);
  for (const key of ['area:p:abcdefgh', 'area:standalone']) assert.match(key, /^[A-Za-z0-9_.:-]{1,80}$/);
});
