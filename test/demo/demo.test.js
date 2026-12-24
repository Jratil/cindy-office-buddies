import { test } from 'node:test';
import assert from 'node:assert/strict';
import { demoSnapshot } from '../../src/demo/demo.js';
import { buildModel } from '../../src/office/model.js';
import { buildLayout } from '../../src/office/layout.js';

const NOW = 1_800_000_000_000;

test('demo covers every visual status and all team kinds within the first minute', () => {
  const statuses = new Set();
  const kinds = new Set();
  const teamKinds = new Set();
  const phases = new Set();
  for (let t = 0; t <= 100000; t += 5000) {
    const m = buildModel(demoSnapshot(t, NOW), { now: NOW });
    for (const e of m.entities.values()) {
      statuses.add(e.status);
      kinds.add(e.kind);
      if (e.phase) phases.add(e.phase);
      if (e.unread) statuses.add('unread');
    }
    for (const team of m.teams) teamKinds.add(team.kind);
  }
  for (const s of ['running', 'awaiting', 'error', 'done', 'idle', 'offline', 'unread']) assert.ok(statuses.has(s), `missing status ${s}`);
  for (const k of ['companion', 'task', 'session', 'worker']) assert.ok(kinds.has(k), `missing kind ${k}`);
  for (const k of ['companion', 'project', 'standalone', 'remote']) assert.ok(teamKinds.has(k), `missing team kind ${k}`);
  assert.ok(phases.size >= 8, `only ${phases.size} phases shown`);
});

test('demo at t=0 already shows waiting, error, done and working at once', () => {
  const m = buildModel(demoSnapshot(0, NOW), { now: NOW });
  assert.ok(m.counts.busy >= 3);
  assert.ok(m.counts.waiting >= 1);
  assert.ok(m.counts.errors >= 1);
  assert.ok(m.counts.done >= 1);
  assert.ok([...m.entities.values()].some((e) => e.status === 'offline'));
});

test('demo office lays out at sidebar and full-page widths', () => {
  const m = buildModel(demoSnapshot(0, NOW), { now: NOW });
  for (const w of [17, 26, 44, 70]) {
    const L = buildLayout(m.teams, w, new Map());
    for (const e of m.entities.values()) {
      if (e.kind === 'worker') continue;
      assert.ok(L.desks.has(e.id), `no desk for ${e.id} at width ${w}`);
    }
  }
});

test('demo office: every seat, stool and lounge spot is reachable at all widths (decor never blocks)', async () => {
  const { findPath } = await import('../../src/office/path.js');
  const m = buildModel(demoSnapshot(0, NOW), { now: NOW });
  for (const w of [16, 17, 22, 26, 30, 36, 44, 56, 70, 90]) {
    const L = buildLayout(m.teams, w, new Map());
    const targets = [];
    for (const [id, d] of L.desks) {
      targets.push({ what: id, ...d.seat });
      for (const s of d.stools) targets.push({ what: `${id} stool`, ...s });
    }
    for (const s of L.restSpots) targets.push({ what: s.id, x: s.x, y: s.y });
    for (const t of targets) assert.ok(findPath(L.grid, L.entrance.x, L.entrance.y, t.x, t.y), `width ${w}: ${t.what} unreachable`);
  }
});
