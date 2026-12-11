// What happened while you were away (owner, 2026-12-11: 「离开办公室超过 15 分钟再回来……角上弹一张小卡片，
// 比如「你离开的 1 小时 20 分里：做完 4 个，出错 1 个，3 个在等你，最久等了 40 分钟」。点哪一行就跳到对应的人……
// 什么都没发生就不弹。卡片会自己收起，也能手动关。回来时，门口排队的人朝你挥挥手」; demo: 20 s away).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AWAY_MS, AWAY_DEMO_MS, PRESENCE_GRACE_MS, AWAY_CARD_MS, GREET_MS, present, Presence, awaySummary, awayTime, awayCard } from '../src/away.js';
import { buildModel } from '../src/model.js';
import { buildLayout } from '../src/layout.js';
import { demoSnapshot } from '../src/demo.js';
import { Office, TICK_MS } from '../src/behavior.js';
import { ownerQueue } from '../src/myoffice.js';
import { cueOf } from '../src/render.js';
import { makeT } from '../src/i18n.js';

const NOW = 1_800_000_000_000;
const MIN = 60000;

test('looking at the office: in sight and either focused or used in the last minute', () => {
  assert.equal(present({ visible: true, focused: true, lastInputAt: 0, now: NOW }), true);
  assert.equal(present({ visible: true, focused: false, lastInputAt: NOW - 30000, now: NOW }), true, 'in the sidebar, just used');
  assert.equal(present({ visible: true, focused: false, lastInputAt: NOW - PRESENCE_GRACE_MS, now: NOW }), false, 'in sight, untouched while working elsewhere');
  assert.equal(present({ visible: false, focused: true, lastInputAt: NOW, now: NOW }), false, 'hidden: another tab, the sidebar closed');
  assert.equal(AWAY_MS, 15 * MIN);
  assert.equal(AWAY_DEMO_MS, 20000);
  assert.ok(AWAY_CARD_MS >= 15000 && GREET_MS >= 2000);
});

test('back after long enough: once, with when the owner left; short absences and going on looking say nothing', () => {
  const p = new Presence(NOW);
  assert.equal(p.check(true, NOW + 1000, AWAY_MS), null);
  assert.equal(p.check(false, NOW + 2000, AWAY_MS), null, 'away');
  assert.equal(p.check(false, NOW + 10 * MIN, AWAY_MS), null);
  assert.equal(p.check(true, NOW + 10 * MIN, AWAY_MS), null, 'ten minutes: not long enough');
  assert.equal(p.check(false, NOW + 11 * MIN, AWAY_MS), null);
  assert.deepEqual(p.check(true, NOW + 30 * MIN, AWAY_MS), { since: NOW + 10 * MIN, until: NOW + 30 * MIN });
  assert.equal(p.check(true, NOW + 30 * MIN + 1000, AWAY_MS), null, 'only once');
});

function demoModel(t = 0) {
  return buildModel(demoSnapshot(t, NOW), { now: NOW });
}
const edit = (m, changes) => ({ ...m, entities: new Map([...m.entities].map(([id, e]) => [id, changes[id] ? { ...e, ...changes[id] } : e])) });

test('what happened: done and failed meanwhile (seen changing, or so now and not when the owner left), who waits now, longest first', () => {
  const m0 = demoModel();
  const since = NOW;
  const until = NOW + 80 * MIN;
  const before = new Map([...m0.entities.values()].map((e) => [e.id, e.status]));
  const running = [...m0.entities.values()].filter((e) => e.kind === 'task' && e.status === 'running' && !e.quiet).map((e) => e.id);
  const m1 = edit(m0, {
    [running[0]]: { status: 'done', lastActivityAt: NOW + 20 * MIN },
    [running[1]]: { status: 'error', lastActivityAt: NOW + 30 * MIN },
    [running[2]]: { status: 'awaiting', lastActivityAt: NOW + 40 * MIN },
  });
  // Seen finishing while the page was out of sight, then back at work: still counted.
  const events = [{ id: running[3], name: 'X', kind: 'done', at: NOW + 5 * MIN }, { id: 'old', name: 'Y', kind: 'error', at: NOW - MIN }];
  const sum = awaySummary({ since, until, before, events, model: m1 });
  assert.deepEqual(new Set(sum.done.map((x) => x.id)), new Set([running[0], running[3]]));
  assert.deepEqual(sum.errors.map((x) => x.id), [running[1]], 'not what failed before they left');
  assert.ok(sum.waiting.some((x) => x.id === running[2]));
  for (let i = 1; i < sum.waiting.length; i++) assert.ok(sum.waiting[i - 1].ms >= sum.waiting[i].ms, 'longest first');
  assert.equal(sum.any, true);
  // Done before they left (and still done) is not news; helpers never count.
  const doneBefore = [...m0.entities.values()].find((e) => e.status === 'done' && e.kind !== 'worker');
  assert.ok(!sum.done.some((x) => x.id === doneBefore.id));
  assert.ok(![...sum.done, ...sum.errors, ...sum.waiting].some((x) => m1.entities.get(x.id) && m1.entities.get(x.id).kind === 'worker'));
  // Nothing at all: nothing to show.
  const quiet = edit(m0, Object.fromEntries([...m0.entities.values()].filter((e) => e.status === 'awaiting').map((e) => [e.id, { status: 'running' }])));
  const none = awaySummary({ since, until, before: new Map([...quiet.entities.values()].map((e) => [e.id, e.status])), events: [], model: quiet });
  assert.equal(none.any, false);
});

test('the card in words: how long, the rows with someone in them, one person named; Chinese and English', () => {
  const zh = makeT('zh-CN');
  const en = makeT('en');
  const sum = {
    since: NOW,
    until: NOW + 80 * MIN,
    done: [{ id: 'a', name: '甲' }, { id: 'b', name: '乙' }, { id: 'c', name: '丙' }, { id: 'd', name: '丁' }],
    errors: [{ id: 'e', name: '解析天气预报接口' }],
    waiting: [{ id: 'f', name: 'F', ms: 40 * MIN }, { id: 'g', name: 'G', ms: 10 * MIN }, { id: 'h', name: 'H', ms: MIN }],
    any: true,
  };
  const c = awayCard(sum, zh, 'zh');
  assert.equal(c.title, '你离开的 1 小时 20 分钟里：');
  assert.deepEqual(c.rows.map((r) => r.text), ['做完 4 个', '出错 1 个：解析天气预报接口', '3 个在等你，最久等了 40 分钟']);
  assert.deepEqual(c.rows.map((r) => r.key), ['done', 'errors', 'waiting']);
  assert.deepEqual(c.rows[2].ids, ['f', 'g', 'h'], 'the longest wait first');
  const e = awayCard(sum, en, 'en');
  assert.equal(e.title, 'While you were away (1 h 20 min):');
  assert.deepEqual(e.rows.map((r) => r.text), ['4 done', '1 failed: 解析天气预报接口', '3 waiting for you, the longest for 40 min']);
  const one = awayCard({ ...sum, done: [], errors: [], waiting: [sum.waiting[0]], until: NOW + 20000 }, zh, 'zh');
  assert.equal(one.title, '你离开的 20 秒里：', 'the demo\'s short absence in seconds');
  assert.deepEqual(one.rows.map((r) => r.text), ['F 在等你，等了 40 分钟']);
  assert.equal(awayTime(65 * MIN, en, 'en'), '1 h 5 min');
});

test('back: whoever stands in the line at the door waves for a moment (not with reduced motion)', () => {
  const m = demoModel();
  const layout = buildLayout(m.teams, 60, new Map(), { entities: m.entities, style: 'open', me: true });
  const office = new Office(layout, { now: NOW, seed: 7 });
  office.reduced = false;
  const line = ownerQueue(m);
  office.setQueue(line);
  office.sync(new Map([...m.entities].filter(([, e]) => !e.quiet)), NOW);
  const now = NOW + 30000;
  office.tick(now);
  const inLine = line.filter((id) => office.queueSlot(id) >= 0);
  assert.ok(inLine.length >= 2);
  const n = office.greet(now);
  assert.equal(n, inLine.length);
  for (const id of inLine) {
    const a = office.actors.get(id);
    assert.deepEqual(cueOf(a, now + 1000), { kind: 'wave', at: 0 }, `${id} waves`);
    assert.notDeepEqual(cueOf({ ...a, entity: { ...a.entity, lastActivityAt: now } }, now + GREET_MS + TICK_MS), { kind: 'wave', at: 0 }, 'and stops');
  }
  const someoneElse = [...office.actors.values()].find((a) => !inLine.includes(a.id) && a.mode === 'sitting');
  assert.ok(!(someoneElse.greetUntil > now), 'only the line');
  office.reduced = true;
  assert.equal(office.greet(now), 0);
});
