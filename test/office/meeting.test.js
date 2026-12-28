// Stand-ups in the glass meeting room: who works together, who comes, how a meeting goes, and that nobody is kept from where they are
// needed (office/meeting.js, driven by office/behavior.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { crewsOf, comers, mayMeet, MEET_FIRST_MS, MEET_AGAIN_MS, MEET_GAP_MS, MEET_GAP_SPAN_MS, MEET_GATHER_MS, MEET_SAY_MS, MEET_CLOSE_MS } from '../../src/office/meeting.js';
import { buildLayout } from '../../src/office/layout.js';
import { Office, TICK_MS } from '../../src/office/behavior.js';

const NOW = new Date(2026, 8, 15, 10, 0).getTime();
const SETTLED = 7000;

/** A buddy who sent tasks into a project, two people of their own there, and a second buddy: [id, status]. */
const CAST = {
  'companion:kiwi': { kind: 'companion', name: 'Kiwi', open: { companionId: 'kiwi' }, status: 'idle', teamId: 'companion:kiwi' },
  'companion:plum': { kind: 'companion', name: 'Plum', open: { companionId: 'plum' }, status: 'idle', teamId: 'companion:plum' },
  'task:a': { kind: 'task', title: 'Task A', status: 'running', sentBy: 'companion:kiwi', teamId: 'project:/p' },
  'task:b': { kind: 'task', title: 'Task B', status: 'done', sentBy: 'companion:kiwi', teamId: 'project:/p' },
  'task:c': { kind: 'task', title: 'Task C', status: 'idle', teamId: 'project:/p' },
  'task:d': { kind: 'task', title: 'Task D', status: 'running', teamId: 'project:/p' },
};

function world(over = {}, { chairs = 4, reduced = false, meet = true } = {}) {
  const w = { now: NOW, entities: new Map() };
  for (const [id, e] of Object.entries(CAST)) w.entities.set(id, { id, seed: 5, interactions: [], lastActivityAt: NOW - 60000, ...e, ...over[id] });
  w.teams = [
    ...['kiwi', 'plum'].map((k) => ({ id: `companion:${k}`, kind: 'companion', companionId: k, title: k, seed: 3, members: [`companion:${k}`] })),
    { id: 'project:/p', kind: 'project', path: '/p', title: 'p', seed: 4, members: ['task:a', 'task:b', 'task:c', 'task:d'] },
  ];
  w.model = { entities: w.entities, teams: w.teams };
  /** A floor plan with that many chairs in the meeting room; `other`: in another place than in the first one like it. */
  w.plan = (n = chairs, { other = false, ...extra } = {}) => {
    const at = (width) => buildLayout(w.teams, width, new Map(), { style: 'future', me: true, meet, loungeAt: 'side', ...extra });
    if (!meet || extra.meet === false) return at(40);
    const fit = Array.from({ length: 40 }, (_, i) => at(18 + 2 * i)).filter((L) => L.meet.seats.length === n);
    return other ? fit.find((L) => L.meet.x !== fit[0].meet.x) : fit[0];
  };
  w.office = new Office(w.plan(), { now: NOW, seed: 7 });
  w.office.reduced = reduced;
  w.office.routines = true;
  w.crews = () => crewsOf(w.model, null);
  w.meetings = w.office.meetings;
  w.meetings.crews = w.crews;
  w.sync = () => w.office.sync(w.entities, w.now, w.teams);
  /** Someone's news arrives. */
  w.set = (id, status) => {
    w.entities.set(id, { ...w.entities.get(id), status });
    w.sync();
  };
  w.step = (ms, each = () => {}) => {
    for (const end = w.now + ms; w.now < end;) {
      w.now += TICK_MS;
      w.office.tick(w.now);
      each();
    }
  };
  w.at = (id) => w.office.actors.get(id);
  w.crew = (id) => w.crews().find((c) => c.id === id);
  w.inRoom = () => [...w.office.actors.values()].filter((a) => a.mode === 'sitting' && a.target.kind === 'meet').map((a) => a.id).sort();
  w.sync();
  w.step(SETTLED);
  return w;
}

test('who works together: a requirement, a group chat, a buddy with the tasks it sent, a project from three people on; the same people once', () => {
  const w = world({ 'task:d': { quiet: true } });
  w.entities.set('worker:x', { id: 'worker:x', kind: 'worker', status: 'running', teamId: 'project:/p' });
  const view = {
    list: [{ id: 'r1', name: 'Launch', color: 'teal' }, { id: 'r2', name: 'Alone', color: 'rose' }],
    groups: [{ id: 'g1', name: 'Studio', color: 'purple' }],
    members: new Map([['r1', ['task:a', 'companion:plum', 'worker:x']], ['r2', ['task:c']], ['g1', ['companion:plum', 'task:a']]]),
  };
  const crews = crewsOf(w.model, view);
  assert.deepEqual(crews.map((c) => [c.id, c.kind, c.title, c.lead, c.members.join(' ')]), [
    ['req:r1', 'req', 'Launch', 'companion:plum', 'task:a companion:plum'], // no helper; the group has the same two and is not asked again
    ['by:companion:kiwi', 'sent', 'Kiwi', 'companion:kiwi', 'companion:kiwi task:a task:b'],
    ['team:project:/p', 'project', 'p', null, 'task:a task:b task:c'], // the empty desk's task is not there
  ]);
  w.entities.get('task:c').quiet = true;
  assert.ok(!crewsOf(w.model, null).some((c) => c.kind === 'project'), 'two people of a project are no crew');
  // A task that handed work on, and one whose sender has left.
  w.entities.get('task:d').quiet = false;
  Object.assign(w.entities.get('task:d'), { sentBy: 'task:c' });
  Object.assign(w.entities.get('task:c'), { quiet: false, sentBy: 'task:gone' });
  const handed = crewsOf(w.model, null).find((c) => c.id === 'by:task:c');
  assert.deepEqual([handed.by, handed.title, handed.lead, handed.members.join(' ')], ['task', 'Task C', 'task:c', 'task:c task:d']);
  assert.ok(!crewsOf(w.model, null).some((c) => c.id === 'by:task:gone'));
  assert.deepEqual(crewsOf(null, null), []);
});

test('who comes: those at work, done or resting; the one who leads first, then those at work, then the latest; no more than there are chairs', () => {
  for (const status of ['running', 'done', 'idle']) assert.ok(mayMeet({ kind: 'task', status }), status);
  for (const e of [{ kind: 'task', status: 'awaiting' }, { kind: 'task', status: 'error' }, { kind: 'task', status: 'offline' }, { kind: 'worker', status: 'running' }, { kind: 'task', status: 'idle', quiet: true }, null]) assert.ok(!mayMeet(e));
  const people = new Map(['idle1', 'run1', 'idle2', 'lead', 'run2', 'idle3', 'idle4', 'idle5'].map((id, i) => [id, { id, kind: 'task', status: id.startsWith('run') ? 'running' : 'idle', lastActivityAt: i }]));
  const crew = { id: 'x', lead: 'lead', members: [...people.keys()] };
  assert.deepEqual(comers(crew, people, () => true, 5), ['lead', 'run2', 'run1', 'idle5', 'idle4']);
  assert.deepEqual(comers(crew, people, () => true, 4), ['lead', 'run2', 'run1', 'idle5']);
  assert.deepEqual(comers(crew, people, (e) => e.id !== 'lead' && e.id !== 'run2', 2), ['run1', 'idle5']);
  for (const chairs of [4, 5]) {
    const w = world({}, { chairs });
    assert.equal(w.office.layout.meet.seats.length, chairs);
    assert.equal(w.meetings.wouldCome({ id: 'all', lead: null, members: Object.keys(CAST) }).length, chairs, 'six could, and as many come as can sit');
  }
});

test('a meeting: they walk in, take a chair each, speak in turn, and go back to what they would be doing', () => {
  const w = world();
  assert.equal(w.meetings.start(w.crew('by:companion:kiwi'), w.now), true);
  const began = w.now;
  const spoke = [];
  let talkAt = 0;
  while (w.meetings.current) {
    assert.ok(w.now - began < 90000);
    const m = w.meetings.current;
    if (m.phase === 'gather') assert.equal(m.speaker, null, 'nobody speaks before all are there');
    else if (!talkAt) {
      talkAt = w.now;
      assert.deepEqual(w.inRoom(), ['companion:kiwi', 'task:a', 'task:b']);
    }
    if (m.speaker && spoke[spoke.length - 1]?.[0] !== m.speaker) spoke.push([m.speaker, w.now]);
    w.step(TICK_MS);
  }
  assert.ok(talkAt - began < MEET_GATHER_MS, 'they start as soon as all are in');
  assert.deepEqual(spoke.map(([id]) => id), ['companion:kiwi', 'task:a', 'task:b'], 'the buddy first, then whoever is at work');
  assert.deepEqual(spoke.slice(1).map(([, at], i) => at - spoke[i][1]), [MEET_SAY_MS, MEET_SAY_MS]);
  assert.ok(w.now - spoke[2][1] >= MEET_SAY_MS + MEET_CLOSE_MS, 'they stay a moment after the last');
  w.step(40000);
  assert.deepEqual(w.inRoom(), []);
  assert.equal(w.at('task:a').target.kind, 'desk', 'back to work');
  assert.equal(w.at('companion:kiwi').target.kind, 'rest', 'back to their break');
  // Whoever is still on the way when it is time is not waited for.
  const late = world();
  late.meetings.start(late.crew('by:companion:kiwi'), late.now);
  const stuck = late.at('task:b');
  const hold = () => Object.assign(stuck, { mode: 'waiting', path: null }); // never gets there
  late.step(MEET_GATHER_MS - 1000, hold);
  assert.equal(late.meetings.current.phase, 'gather');
  late.step(2000, hold);
  assert.equal(late.meetings.current.phase, 'talk');
  assert.deepEqual([...late.meetings.current.chairs.keys()], ['companion:kiwi', 'task:a']);
});

test('in the smaller room and in the bigger one: two sit face to face, every size of crew has a chair each, and who speaks first faces you', () => {
  for (const chairs of [4, 5]) {
    const w = world({}, { chairs });
    const { seats } = w.office.layout.meet;
    const pick = (ids) => {
      assert.equal(w.meetings.start({ id: 'x' + ids.length, lead: null, members: ids }, w.now, true), true);
      return [...w.meetings.current.chairs.values()].map((i) => seats[i]);
    };
    const two = pick(['task:a', 'task:b']);
    assert.deepEqual(two.map((s) => s.facing), ['down', 'up']);
    assert.equal(two[0].x, two[1].x, 'opposite each other');
    for (let n = 2; n <= chairs; n++) {
      const taken = pick(Object.keys(CAST).slice(0, n));
      assert.equal(taken.length, n);
      assert.equal(new Set(taken.map((s) => `${s.x},${s.y}`)).size, n, `${n} of ${chairs}: a chair each`);
      assert.equal(taken[0].facing, 'down', `${n} of ${chairs}: the first one faces you`);
      assert.ok(taken.some((s) => s.facing === 'up'), `${n} of ${chairs}: on both sides`);
    }
  }
});

test('whoever starts to wait or stops leaves at once, and so does whoever starts on something new; with one left it is over', () => {
  const w = world();
  w.meetings.start(w.crew('by:companion:kiwi'), w.now, true);
  while (w.meetings.current.phase === 'gather') w.step(TICK_MS);
  assert.deepEqual(w.inRoom(), ['companion:kiwi', 'task:a', 'task:b']);
  // At work when it began, done during it: they stay to the end.
  w.set('task:a', 'done');
  w.step(TICK_MS);
  assert.ok(w.meetings.holds(w.at('task:a')));
  // Done when it began, at work now: to the desk.
  w.set('task:b', 'running');
  w.step(TICK_MS);
  assert.equal(w.at('task:b').target.kind, 'desk');
  assert.ok(!w.meetings.current.chairs.has('task:b'));
  w.set('task:b', 'done');
  w.step(TICK_MS);
  assert.ok(!w.meetings.holds(w.at('task:b')), 'once gone they do not come back to it');
  assert.ok(w.meetings.current);
  w.set('task:a', 'awaiting');
  w.step(TICK_MS);
  assert.equal(w.meetings.current, null);
  assert.notEqual(w.at('task:a').target.kind, 'meet', 'in the line at the owner\'s door, or at their desk');
  w.step(TICK_MS);
  assert.notEqual(w.at('companion:kiwi').target?.kind, 'meet');
});

test('by itself: the first after a little more than a minute, then every 8 to 14, a crew not again within half an hour; a project needs three', () => {
  const w = world();
  const starts = [];
  let was = null;
  w.step(3 * 3600000, () => {
    const m = w.meetings.current;
    if (m && m !== was) starts.push({ at: w.now, id: m.crew.id });
    was = m;
  });
  assert.ok(starts.length >= 6, `${starts.length} in three hours`);
  assert.ok(starts[0].at - NOW >= MEET_FIRST_MS && starts[0].at - NOW < MEET_FIRST_MS + 2000);
  for (let i = 1; i < starts.length; i++) {
    assert.ok(starts[i].at - starts[i - 1].at >= MEET_GAP_MS, 'not one after the other');
    const before = starts.slice(0, i).filter((s) => s.id === starts[i].id).pop();
    if (before) assert.ok(starts[i].at - before.at >= MEET_AGAIN_MS, `${starts[i].id} again after ${(starts[i].at - before.at) / 60000} min`);
  }
  assert.ok(starts[1].at - starts[0].at <= MEET_GAP_MS + MEET_GAP_SPAN_MS + 2 * MEET_GATHER_MS + 120000);
  assert.equal(new Set(starts.map((s) => s.id)).size, 2, 'the buddy\'s crew and the project\'s, by turns');
  // Two free people of a project of four do not call a meeting for themselves; the owner may.
  const few = world({ 'task:a': { status: 'awaiting', sentBy: null }, 'task:b': { status: 'error', sentBy: null } });
  few.step(10 * 60000);
  assert.equal(few.meetings.met.size, 0);
  assert.equal(few.meetings.start(few.crew('team:project:/p'), few.now, true), true);
});

test('nobody gets up by themselves with reduced motion, without a room, or with nobody free; called, they are in their chairs at once', () => {
  const still = world({}, { reduced: true });
  still.step(20 * 60000);
  assert.equal(still.meetings.met.size, 0);
  assert.equal(still.meetings.start(still.crew('by:companion:kiwi'), still.now, true), true);
  still.step(2 * TICK_MS);
  assert.deepEqual(still.inRoom(), ['companion:kiwi', 'task:a', 'task:b']);
  const none = world({}, { meet: false });
  none.step(20 * 60000);
  assert.equal(none.meetings.start(none.crew('by:companion:kiwi'), none.now, true), false);
  assert.equal(none.meetings.met.size, 0);
  const busy = world({ 'companion:kiwi': { status: 'awaiting' }, 'task:a': { status: 'error' } });
  assert.equal(busy.meetings.start(busy.crew('by:companion:kiwi'), busy.now, true), false);
});

test('another crew called: its people sit in its chairs, two never on one', () => {
  const w = world();
  w.meetings.start(w.crew('by:companion:kiwi'), w.now, true);
  while (w.meetings.current.phase === 'gather') w.step(TICK_MS);
  w.meetings.start(w.crew('team:project:/p'), w.now, true);
  while (w.meetings.current.phase === 'gather') w.step(TICK_MS);
  assert.deepEqual(w.inRoom(), ['task:a', 'task:b', 'task:c', 'task:d']);
  const chairs = w.inRoom().map((id) => `${w.at(id).target.x},${w.at(id).target.y}`);
  assert.equal(new Set(chairs).size, 4);
  for (const id of w.inRoom()) {
    const seat = w.office.layout.meet.seats[w.meetings.current.chairs.get(id)];
    assert.deepEqual([w.at(id).target.x, w.at(id).target.y], [seat.x, seat.y]);
  }
});

/** Until everybody has sat down. */
const seated = (w) => { while (w.meetings.current.phase === 'gather') w.step(TICK_MS); };
/** Those in the room each sit on a chair of it, no two on one. */
const properlySeated = (w) => {
  const { seats } = w.office.layout.meet;
  const at = w.inRoom().map((id) => seats.findIndex((s) => s.x === w.at(id).target.x && s.y === w.at(id).target.y));
  return at.every((i) => i >= 0) && new Set(at).size === at.length;
};

test('a new floor plan: the meeting goes on in the room\'s new place, and is over without one; so it is when the clock jumps', () => {
  const w = world();
  w.meetings.start(w.crew('by:companion:kiwi'), w.now, true);
  seated(w);
  w.step(MEET_SAY_MS); // the second one speaks
  const second = w.meetings.current.speaker;
  const before = w.office.layout.meet;
  // The same room, one more task elsewhere: nobody gets up.
  w.office.setLayout(w.plan());
  w.step(TICK_MS);
  assert.equal(w.inRoom().length, 3);
  assert.equal(w.meetings.current.speaker, second);
  w.office.setLayout(w.plan(4, { other: true }));
  assert.notEqual(w.office.layout.meet.x, before.x);
  w.step(TICK_MS);
  assert.equal(w.meetings.current.speaker, null, 'nobody speaks on the way');
  seated(w);
  assert.equal(w.meetings.current.speaker, second, 'and they go on where they were');
  assert.ok(properlySeated(w));
  assert.equal(w.inRoom().length, 3);
  w.office.setLayout(w.plan(4, { meet: false }));
  w.step(TICK_MS);
  assert.equal(w.meetings.current, null);
  w.office.setLayout(w.plan());
  w.meetings.start(w.crew('by:companion:kiwi'), w.now, true);
  seated(w);
  w.now += 5 * 60000; // the page was out of sight
  w.step(TICK_MS);
  assert.equal(w.meetings.current, null);
  w.step(TICK_MS);
  assert.deepEqual([...w.office.actors.values()].filter((a) => a.target?.kind === 'meet').length, 0);
});

test('the room gets smaller in the middle of a meeting: it goes on, and who has no chair any more is one who has spoken; bigger again, all have one', () => {
  const all = { id: 'all', lead: 'companion:kiwi', members: Object.keys(CAST) };
  const w = world({}, { chairs: 5 });
  w.meetings.start(all, w.now, true);
  seated(w);
  const five = w.inRoom();
  assert.equal(five.length, 5);
  const first = w.meetings.current.speaker;
  w.step(MEET_SAY_MS);
  const second = w.meetings.current.speaker;
  assert.notEqual(second, first);
  w.office.setLayout(w.plan(4));
  w.step(TICK_MS);
  assert.equal(w.meetings.current.speaker, null);
  seated(w);
  assert.deepEqual(w.inRoom(), five.filter((id) => id !== first), 'the one who has had their turn goes');
  assert.ok(properlySeated(w));
  assert.equal(w.meetings.current.speaker, second);
  const seat = w.office.layout.meet.seats[w.meetings.current.chairs.get(second)];
  assert.equal(seat.facing, 'down', 'who goes on speaking faces you');
  w.office.setLayout(w.plan(5));
  seated(w);
  assert.equal(w.inRoom().length, 4);
  assert.ok(properlySeated(w));
  const spoke = new Set();
  while (w.meetings.current) {
    if (w.meetings.current.speaker) spoke.add(w.meetings.current.speaker);
    w.step(TICK_MS);
  }
  assert.deepEqual([...spoke].sort(), five.filter((id) => id !== first), 'everybody else has their turn');
  // While they are still on their way, too.
  w.step(60000);
  w.meetings.start(all, w.now, true);
  assert.equal(w.meetings.current.chairs.size, 5);
  w.office.setLayout(w.plan(4));
  assert.equal(w.meetings.current.chairs.size, 4);
  seated(w);
  assert.equal(w.inRoom().length, 4);
  assert.ok(properlySeated(w));
});

test('only the size of the room is new, its place is the old one: whoever is in it is given a chair again', () => {
  const w = world({}, { chairs: 5 });
  w.meetings.start({ id: 'all', lead: null, members: Object.keys(CAST) }, w.now, true);
  seated(w);
  const plan = w.plan(4);
  plan.meet = { ...plan.meet, x: w.office.layout.meet.x, y: w.office.layout.meet.y };
  w.office.setLayout(plan);
  assert.equal(w.meetings.current.chairs.size, 4);
  assert.ok([...w.meetings.current.chairs.values()].every((i) => plan.meet.seats[i]));
});

test('who sits in a meeting carries no file and is not off to lunch or for tea; who is out or carrying something is not asked', () => {
  const w = world();
  w.meetings.start(w.crew('by:companion:kiwi'), w.now, true);
  while (w.meetings.current.phase === 'gather') w.step(TICK_MS);
  const kiwi = w.at('companion:kiwi');
  assert.equal(w.office._offFree(kiwi), false);
  assert.equal(w.office._freeForErrand(kiwi), false);
  w.meetings.end(w.now);
  assert.equal(w.office._offFree(kiwi), true);
  for (const busy of [{ lunch: { day: 'x', back: Infinity } }, { teaRun: { at: 0 } }, { errand: { to: 'task:a' } }, { carry: 'box' }, { leaving: true }, { mode: 'out' }]) {
    const saved = { lunch: kiwi.lunch, teaRun: kiwi.teaRun, errand: kiwi.errand, carry: kiwi.carry, leaving: kiwi.leaving, mode: kiwi.mode };
    Object.assign(kiwi, busy);
    assert.ok(!w.meetings.wouldCome(w.crew('by:companion:kiwi')).includes('companion:kiwi'), JSON.stringify(busy));
    Object.assign(kiwi, saved);
  }
  assert.ok(w.meetings.wouldCome(w.crew('by:companion:kiwi')).includes('companion:kiwi'));
});
