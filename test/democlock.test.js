// Demo time: the page's clock moved to a chosen moment while demo data is on, and put back after.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEMO_TIMES, demoAge, demoClockOn, demoTimeAt, nextFullMoon, realNow, setDemoClock } from '../src/democlock.js';
import { demoSnapshot } from '../src/demo.js';
import { SPRING_FESTIVAL } from '../src/util.js';

test('the moved clock reads the chosen moment, runs on from it, and goes back to the real one', () => {
  const g = { Date };
  const Real = g.Date;
  const target = new Date(2026, 11, 31, 23, 59, 40).getTime();
  setDemoClock(target, g);
  assert.equal(demoClockOn(g), true);
  assert.notEqual(g.Date, Real);
  assert.ok(Math.abs(g.Date.now() - target) < 1000, 'now is the chosen moment');
  const d = new g.Date();
  assert.equal(d.getFullYear(), 2026);
  assert.equal(d.getMonth(), 11);
  assert.equal(d.getDate(), 31);
  assert.equal(d.getHours(), 23);
  assert.ok(d instanceof Real, 'still a Date');
  // Dates made from a given time are not moved; parse and UTC still work.
  assert.equal(new g.Date(0).getTime(), 0);
  assert.equal(g.Date.UTC(2027, 0, 1), Real.UTC(2027, 0, 1));
  assert.equal(g.Date.parse('2027-01-01T00:00:00Z'), Real.parse('2027-01-01T00:00:00Z'));
  assert.ok(Math.abs(realNow() - Real.now()) < 1000, 'the real time is still there');
  setDemoClock(null, g);
  assert.equal(g.Date, Real);
  assert.equal(demoClockOn(g), false);
  assert.ok(Math.abs(g.Date.now() - Real.now()) < 1000);
});

test('the demo times stand for the right local moments', () => {
  const now = new Date(2026, 11, 11, 15, 30).getTime(); // 11 December 2026, afternoon
  const at = (id) => new Date(demoTimeAt(id, now, { spring: SPRING_FESTIVAL }));
  const ymdh = (d) => [d.getFullYear(), d.getMonth() + 1, d.getDate(), d.getHours(), d.getMinutes(), d.getSeconds()];
  assert.equal(demoTimeAt('now', now), null);
  assert.equal(demoTimeAt('nonsense', now), null);
  assert.deepEqual(ymdh(at('lunch')), [2026, 12, 11, 11, 59, 30]);
  assert.deepEqual(ymdh(at('lunchBack')), [2026, 12, 11, 12, 59, 30]);
  assert.deepEqual(ymdh(at('tea')), [2026, 12, 11, 14, 59, 50]);
  assert.deepEqual(ymdh(at('xmasTea')), [2026, 12, 24, 14, 59, 50]);
  assert.deepEqual(ymdh(at('night')), [2026, 12, 11, 21, 0, 0]);
  assert.deepEqual(ymdh(at('xmas')), [2026, 12, 24, 20, 0, 0]);
  assert.deepEqual(ymdh(at('nyeDays')), [2026, 12, 27, 15, 0, 0], 'days before New Year: the board counts down in days');
  assert.deepEqual(ymdh(at('nyeEvening')), [2026, 12, 31, 20, 0, 0]);
  assert.deepEqual(ymdh(at('nye')), [2026, 12, 31, 23, 59, 40]);
  assert.deepEqual(ymdh(at('newYear')), [2027, 1, 1, 20, 0, 0]);
  assert.deepEqual(ymdh(at('springFestival')), [2027, 2, 6, 10, 0, 0]);
  // The coming spring, summer and autumn: next year's when this year's are past.
  assert.deepEqual(ymdh(at('spring')), [2027, 4, 5, 10, 0, 0]);
  assert.deepEqual(ymdh(at('summer')), [2027, 7, 15, 16, 0, 0], 'without the weather: mid-July');
  assert.deepEqual(ymdh(at('autumn')), [2027, 10, 20, 15, 0, 0]);
  const moon = at('fullMoon');
  assert.equal(moon.getHours(), 21);
  assert.ok(moon.getTime() > now);
  // Without the Spring Festival's table there is no such moment; every listed id but 'now' has one.
  assert.equal(demoTimeAt('springFestival', now), null);
  for (const id of DEMO_TIMES) if (id !== 'now') assert.notEqual(demoTimeAt(id, now, { spring: SPRING_FESTIVAL }), null, id);
  // With the weather's rule: the coming summer's first rainy afternoon, and its night eight seconds
  // before the first flash (a made-up rule here: it rains on 3 June, a flash at 22:05:23).
  const rainyDay = (x) => x.getMonth() === 5 && x.getDate() === 3;
  const nextLightning = (ms, within) => {
    const y = new Date(ms).getFullYear();
    const at = new Date(y, 5, 3, 22, 5, 23).getTime();
    return at >= ms && at < ms + within ? at : null;
  };
  const wx = { spring: SPRING_FESTIVAL, rainyDay, nextLightning };
  assert.deepEqual(ymdh(new Date(demoTimeAt('summer', now, wx))), [2027, 6, 3, 15, 0, 0]);
  assert.deepEqual(ymdh(new Date(demoTimeAt('storm', now, wx))), [2027, 6, 3, 22, 5, 15]);
  // No flash that night: nine in the evening of the rainy day.
  assert.deepEqual(ymdh(new Date(demoTimeAt('storm', now, { ...wx, nextLightning: () => null }))), [2027, 6, 3, 21, 0, 0]);
  // A full moon on a rainy day is behind the clouds: the next one.
  const fullOn = new Date(demoTimeAt('fullMoon', now, wx));
  const rainyFull = { ...wx, rainyDay: (x) => x.getFullYear() === fullOn.getFullYear() && x.getMonth() === fullOn.getMonth() && x.getDate() === fullOn.getDate() };
  const later = new Date(demoTimeAt('fullMoon', now, rainyFull));
  assert.ok(later.getTime() - fullOn.getTime() > 25 * 86400000, `${later} after ${fullOn}`);
  assert.equal(later.getHours(), 21);
  // In the middle of a summer the coming summer is this one while it lasts.
  assert.deepEqual(ymdh(new Date(demoTimeAt('summer', new Date(2027, 5, 1, 9).getTime(), wx))), [2027, 6, 3, 15, 0, 0]);
  assert.deepEqual(ymdh(new Date(demoTimeAt('summer', new Date(2027, 8, 1, 9).getTime(), wx))), [2028, 6, 3, 15, 0, 0]);
});

test('the mean full moon lands on the published full moons within a day', () => {
  // Published full moons (UTC): 2026-12-24 01:28, 2027-01-22 20:17, 2025-10-07 03:47.
  for (const [after, full] of [
    [Date.UTC(2026, 11, 11), Date.UTC(2026, 11, 24, 1, 28)],
    [Date.UTC(2026, 11, 25), Date.UTC(2027, 0, 22, 20, 17)],
    [Date.UTC(2025, 8, 20), Date.UTC(2025, 9, 7, 3, 47)],
  ]) {
    const got = nextFullMoon(after);
    assert.ok(Math.abs(got - full) < 86400000, `${new Date(got).toISOString()} vs ${new Date(full).toISOString()}`);
  }
});

test('the tea times start the demo a minute in: its newcomer and new project are there already, no new floor plan while the tea is on its way', () => {
  for (const id of DEMO_TIMES) assert.equal(demoAge(id), id === 'tea' || id === 'xmasTea' ? 60000 : 0, id);
  const now = new Date(2026, 11, 24, 14, 59, 50).getTime();
  const who = (t) => {
    const s = demoSnapshot(t, now + t);
    return [s.companions.items.map((c) => c.id), s.projects.items.map((p) => p.path)];
  };
  const start = who(demoAge('xmasTea'));
  assert.notDeepEqual(start, who(0), 'a newcomer and a new project since the demo began');
  // From then until the tea has been brought and the last of it fetched.
  for (let t = 0; t <= 4 * 60000; t += 1000) assert.deepEqual(who(demoAge('xmasTea') + t), start, `${t} ms on`);
});
