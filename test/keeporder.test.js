// The office keeps its blocks in place: once on the floor a block keeps its place, a block never seen before goes last, and a
// project going quiet no longer drops below the conversations.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { keepOrder, blockKey, MAX_ORDER } from '../src/arrange.js';
import { buildModel } from '../src/model.js';
import { buildLayout } from '../src/layout.js';
import { App, prefsFromStore, prefsToStore } from '../src/app.js';

const NOW = 1_800_000_000_000;
const H = 3600_000;

test('keepOrder: the first order is the automatic one; afterwards newcomers go last and nothing placed moves', () => {
  assert.deepEqual(keepOrder([], ['c:a', 'p:1', 'p:2', 'standalone']), ['c:a', 'p:1', 'p:2', 'standalone']);
  const kept = ['c:a', 'p:1', 'p:2'];
  // The conversation area turns up between two projects in the automatic order: it still goes last.
  assert.deepEqual(keepOrder(kept, ['c:a', 'p:1', 'standalone', 'p:2']), ['c:a', 'p:1', 'p:2', 'standalone']);
  // Nothing new: the very same list (nothing to save), whatever the automatic order says now.
  assert.equal(keepOrder(kept, ['c:a', 'p:2', 'p:1']), kept);
  // Away for now (a quiet project hidden, a computer off): it keeps its place for when it is back.
  assert.equal(keepOrder(kept, ['c:a', 'p:2']), kept);
  // The lounge, empty keys and repeats are never kept.
  assert.deepEqual(keepOrder([], ['lounge', '', 'p:1', 'p:1']), ['p:1']);
  // At most MAX_ORDER keys: the oldest blocks that are away go first, the ones on the floor stay.
  const many = Array.from({ length: MAX_ORDER }, (_, i) => 'p:' + i.toString(36));
  const out = keepOrder(many, [many[5], many[50], 'p:zz']);
  assert.equal(out.length, MAX_ORDER);
  assert.equal(out[out.length - 1], 'p:zz');
  assert.ok(!out.includes(many[0]) && out.includes(many[5]) && out.includes(many[50]));
});

test('the automatic order keeps a quiet project above the conversations and the other computers', () => {
  const m = buildModel({
    observedAt: NOW,
    companions: { state: 'ok', items: [] },
    projects: { state: 'ok', items: [
      { path: '/x/busy', name: 'busy', tasks: [{ id: 'b1', title: 'B', status: 'running', lastActivityAt: NOW }] },
      { path: '/x/aquiet', name: 'aquiet', tasks: [{ id: 'q1', title: 'Q', status: 'idle', lastActivityAt: NOW - 99 * H }] },
    ] },
    sessions: { state: 'ok', items: [
      { id: 's1', title: 'Chat', phase: 'finished', lastActivityAt: NOW },
      { id: 'dev2::s3', sessionId: 's3', title: 'Remote', phase: 'running', deviceId: 'dev2', deviceName: 'Studio', lastActivityAt: NOW },
    ] },
  });
  assert.deepEqual(m.teams.map((t) => t.title), ['busy', 'aquiet', m.teams[2].title, m.teams[3].title]);
  assert.deepEqual(m.teams.map((t) => t.kind), ['project', 'project', 'standalone', 'remote']);
  assert.equal(m.teams[1].quietOnly, true);
});

test('the floor plan follows the kept order; the conversation area is a row of its own after the projects, whatever the order', () => {
  const team = (id, kind, members, extra = {}) => ({ id, kind, title: id, members, seed: id.length * 7, ...extra });
  const p1 = team('project:/Users/someone/p1', 'project', ['task:1'], { path: '/Users/someone/p1' });
  const p2 = team('project:/Users/someone/p2', 'project', ['task:2'], { path: '/Users/someone/p2' });
  const chat = team('standalone', 'standalone', ['session:s1']);
  const kept = keepOrder([], [p1, p2].map(blockKey));
  // The automatic order now puts the conversation area between them (p2 went quiet, say).
  const order = keepOrder(kept, [p1, chat, p2].map(blockKey));
  const L = buildLayout([p1, chat, p2], 60, new Map(), { order, style: 'open' });
  assert.deepEqual(L.order, [blockKey(p1), blockKey(p2)]);
  const zone = (key) => L.zones.find((z) => z.key === key);
  assert.ok(zone('standalone').y > Math.max(zone(blockKey(p1)).y + zone(blockKey(p1)).h, zone(blockKey(p2)).y + zone(blockKey(p2)).h), 'under both');
});

test("arranged: an order saved before the order was kept by itself was the owner's own; saved with the switches", () => {
  const defaults = { xmas: true, demo: false, hideQuiet: false, order: [], lang: null, style: 'open', styleChosen: false, seen: [], arranged: false };
  assert.equal(prefsFromStore({ order: ['p:abc'] }, defaults).arranged, true);
  assert.equal(prefsFromStore({}, defaults).arranged, false);
  assert.equal(prefsFromStore({ order: ['p:abc'], arranged: false }, defaults).arranged, false);
  assert.equal(prefsToStore(prefsFromStore({ order: ['p:abc'] }, defaults)).arranged, true);
});

test('the page keeps the order in /kv: only the order, merged with what is stored, never with demo data or unread storage', async () => {
  const team = (id, path) => ({ id, kind: 'project', title: id, members: ['task:' + id], path });
  const A = team('project:/Users/someone/a', '/Users/someone/a');
  const B = team('project:/Users/someone/b', '/Users/someone/b');
  const C = team('project:/Users/someone/c', '/Users/someone/c');
  const D = team('project:/Users/someone/d', '/Users/someone/d');
  const chat = { id: 'standalone', kind: 'standalone', title: 'chat', members: ['session:s1'] };
  const [kA, kB, kC, kD] = [A, B, C, D].map(blockKey);
  const app = new App({ mode: 'plugin' });
  app.prefs.demo = false;
  app.prefsRead = true;
  app.prefs.order = [kA, kB];
  let stored = { xmas: false, muted: true, order: [kA, kB] };
  let puts = 0;
  app.kvFetch = async (url, init) => {
    assert.equal(url, '/kv');
    if (!init) return { ok: true, json: async () => JSON.parse(JSON.stringify(stored)) };
    puts++;
    stored = JSON.parse(init.body);
    return { ok: true };
  };
  const locked = [];
  app.kvLocks = { request: async (name, fn) => (locked.push(name), fn()) };
  // The conversation area comes, between the projects in the automatic order: last, saved alone.
  await app._keepOrder([A, chat, B]);
  assert.deepEqual(app.prefs.order, [kA, kB, 'standalone']);
  assert.deepEqual(stored, { xmas: false, muted: true, order: [kA, kB, 'standalone'] }, 'the switches as they were');
  assert.deepEqual(locked, ['office-buddies-kv']);
  // Nothing new: nothing written.
  assert.equal(await app._keepOrder([B, chat, A]), null);
  assert.equal(puts, 1);
  // Meanwhile the owner arranged in another open office: a newcomer joins that order, and this page takes it on.
  stored.order = [kB, kA, 'standalone'];
  await app._keepOrder([A, chat, B, C]);
  assert.deepEqual(stored.order, [kB, kA, 'standalone', kC]);
  assert.deepEqual(app.prefs.order, [kB, kA, 'standalone', kC]);
  // Demo data: kept in the page only.
  app.prefs.demo = true;
  app.demoOrder = { order: [], arranged: false };
  assert.equal(await app._keepOrder([A, B, D]), null);
  assert.deepEqual(app.demoOrder.order, [kA, kB, kD]);
  assert.equal(puts, 2);
  // What is saved could not be read: kept in the page, nothing written over it.
  app.prefs.demo = false;
  app.prefsRead = false;
  assert.equal(await app._keepOrder([A, B, C, D]), null);
  assert.equal(app.prefs.order.at(-1), kD);
  assert.equal(puts, 2);
});
