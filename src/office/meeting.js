// Stand-ups in the glass meeting room (office/layout.js placeMeetingRoom): now and then people who work on one thing sit down together, each
// says in a line what they are doing, and they go back. The owner can call one as well. Nobody is kept from where they are needed: whoever
// waits for the owner, has stopped or starts on something new leaves at once.

import { hashStr } from '../shared/util.js';

/** The meeting room where someone is selected or pointed at, like the whiteboard's BOARD_ID. */
export const MEET_ID = 'room:meeting';

// The first one a little after the office opened, then one every 8 to 14 minutes; the same people not again within half an hour.
export const MEET_FIRST_MS = 75000;
export const MEET_GAP_MS = 8 * 60000;
export const MEET_GAP_SPAN_MS = 6 * 60000;
export const MEET_AGAIN_MS = 30 * 60000;
const MEET_RETRY_MS = 60000; // nobody could come: asked again after this long
/** They start without whoever is still on the way after this long. */
export const MEET_GATHER_MS = 40000;
/** How long each one speaks, and how long they stay after the last. */
export const MEET_SAY_MS = 5000;
export const MEET_CLOSE_MS = 1500;
const CLOCK_JUMP_MS = 60000;

// Which chair each one takes (layout.meet.seats: those that face you, then those with their backs to you), by how many chairs the room has
// (two and two, or three and two) and how many come: face to face. The first of them speaks first and faces you.
const CHAIRS = { 4: [[], [0], [0, 2], [0, 1, 2], [0, 1, 2, 3]], 5: [[], [1], [0, 3], [1, 3, 4], [0, 2, 3, 4], [1, 0, 2, 3, 4]] };

/** Whether someone's work lets them sit down with the others: at work, done or resting, and there. */
export const mayMeet = (e) => Boolean(e) && e.kind !== 'worker' && !e.quiet && (e.status === 'running' || e.status === 'done' || e.status === 'idle');

/**
 * Who works together, the closest first: [{ id, kind, title, colour, lead, members }], members as entity ids, `lead` whoever sent the work
 * out, else a buddy among them, or null. A requirement's people, a group chat's, somebody with the work they sent out ('sent', title: their name; `by`: 'buddy' or 'task'),
 * then projects with at least three people. The same people make one crew.
 */
export function crewsOf(model, view) {
  const entities = model ? model.entities : new Map();
  const crews = [];
  const known = new Set();
  const add = (crew, least = 2) => {
    crew.members = [...new Set(crew.members)].filter((id) => entities.has(id) && entities.get(id).kind !== 'worker' && !entities.get(id).quiet);
    const key = [...crew.members].sort().join('|');
    if (crew.members.length < least || known.has(key)) return;
    known.add(key);
    crew.lead ||= crew.members.find((id) => entities.get(id).kind === 'companion') || null;
    crews.push(crew);
  };
  const members = (q) => (view && view.members.get(q.id)) || [];
  for (const q of view ? view.list : []) add({ id: `req:${q.id}`, kind: 'req', title: q.name, colour: q.color, members: members(q) });
  for (const q of view ? view.groups : []) add({ id: `req:${q.id}`, kind: 'group', title: q.name, colour: q.color, members: members(q) });
  const sent = new Map();
  for (const e of entities.values()) {
    if (!e.sentBy || !entities.has(e.sentBy)) continue;
    if (!sent.has(e.sentBy)) sent.set(e.sentBy, [e.sentBy]);
    sent.get(e.sentBy).push(e.id);
  }
  for (const [id, ids] of sent) {
    const by = entities.get(id);
    add({ id: `by:${id}`, kind: 'sent', by: by.kind === 'companion' ? 'buddy' : 'task', title: by.name || by.title, colour: null, lead: id, members: ids });
  }
  for (const t of model ? model.teams : []) if (t.kind === 'project') add({ id: `team:${t.id}`, kind: 'project', title: t.title, colour: null, members: t.members }, 3);
  return crews;
}

/**
 * Who of a crew comes: at most `chairs` that `free` lets, the leader if there, then those at work, then whoever did something last. Their
 * order is the order they speak in.
 */
export function comers(crew, entities, free, chairs) {
  const rank = (e) => (e.id === crew.lead ? 0 : e.status === 'running' ? 1 : 2);
  return crew.members
    .map((id) => entities.get(id))
    .filter((e) => e && free(e))
    .sort((a, b) => rank(a) - rank(b) || (b.lastActivityAt || 0) - (a.lastActivityAt || 0) || (a.id < b.id ? -1 : 1))
    .slice(0, chairs)
    .map((e) => e.id);
}

/** The stand-ups of one office (office/behavior.js Office, whose tick drives them). */
export class Meetings {
  constructor(office) {
    this.office = office;
    /** () => crewsOf(…), set by the page; without it nobody meets. */
    this.crews = null;
    /**
     * The one under way, or null: { crew, chairs (id → chair, in the order they speak; whoever leaves is taken out), seats (how many chairs
     * the room had when they were given out), was (id → status when it began), phase ('gather', 'talk', 'close'), at, speaker (id or null),
     * next (who has not spoken yet), turnAt, called }.
     */
    this.current = null;
    this.nextAt = 0;
    this.tickAt = 0;
    this.met = new Map(); // crew id → when it met last
  }

  /** Whether they are in the meeting, on their way or in their chair. */
  holds(a) {
    return Boolean(this.current && this.current.chairs.has(a.id) && this._stays(a));
  }

  /** Still free for it: not needed elsewhere, nor started on something new since it began. */
  _stays(a) {
    const e = a.entity;
    return !a.leaving && mayMeet(e) && (e.status !== 'running' || this.current.was.get(a.id) === 'running');
  }

  /** Someone a meeting can ask: in the office, with nothing in hand and nowhere to go. */
  _free(e) {
    const a = this.office.actors.get(e.id);
    return Boolean(a) && mayMeet(e) && !a.leaving && !a.lunch && !a.teaRun && !a.chore && !a.errand && !(a.errands && a.errands.length) && a.carry !== 'box' && a.mode !== 'gone' && a.mode !== 'out' && !(a.benched && !a.target) && !this.office._awaitsDesk(a);
  }

  /** Where they sit, as a target for the office's walkers, or null. */
  target(a) {
    const room = this.office.layout.meet;
    const seat = room && this.current ? room.seats[this.current.chairs.get(a.id)] : null;
    return seat ? { kind: 'meet', x: seat.x, y: seat.y, facing: seat.facing } : null;
  }

  /** How many chairs the room has: so many come. */
  _chairs() {
    const room = this.office.layout.meet;
    return room ? room.seats.length : 0;
  }

  /** A chair for each of `ids`, in their order: id → which of the room's seats. */
  _seat(ids) {
    return new Map(ids.map((id, i) => [id, CHAIRS[this._chairs()][ids.length][i]]));
  }

  /** Who of a crew would come now (ids); with fewer than two there is no meeting. */
  wouldCome(crew) {
    return comers(crew, new Map([...this.office.actors].map(([id, a]) => [id, a.entity])), (e) => this._free(e), this._chairs());
  }

  /** Calls a crew together (`called`: by the owner). False when there is no room or too few can come. */
  start(crew, now, called = false) {
    if (!this.office.layout.meet) return false;
    const ids = this.wouldCome(crew);
    if (ids.length < 2) return false;
    const people = ids.map((id) => this.office.actors.get(id));
    this.current = {
      crew, called, phase: 'gather', at: now, speaker: null, next: [], turnAt: 0,
      chairs: this._seat(ids),
      seats: this._chairs(),
      was: new Map(people.map((a) => [a.id, a.entity.status])),
    };
    this.met.set(crew.id, now);
    for (const a of people) {
      a.hurry = true;
      if (a.target && a.target.kind === 'meet') a.target = null; // from the chair of the meeting before to the one of this
    }
    return true;
  }

  /** Everyone gets up; the office's usual rules take them on. */
  end(now) {
    this.current = null;
    this.nextAt = now + MEET_GAP_MS + (hashStr(`meet:${now}`) % MEET_GAP_SPAN_MS);
  }

  /**
   * The room is elsewhere on a new floor plan, or has more chairs or fewer: they walk over and go on with whoever was speaking. Where there
   * is no longer a chair for each of them, whoever has spoken already goes first.
   */
  moved(now) {
    const m = this.current;
    if (!m) return;
    if (m.phase === 'close') {
      this.end(now);
      return;
    }
    const n = this._chairs();
    if (n && n !== m.seats) {
      const order = new Set([m.speaker, ...m.next, ...m.chairs.keys()].filter((id) => m.chairs.has(id)));
      Object.assign(m, { chairs: this._seat([...order].slice(0, n)), seats: n });
    }
    if (m.phase === 'talk') Object.assign(m, { phase: 'gather', at: now, next: [m.speaker, ...m.next], speaker: null });
  }

  tick(now) {
    const jump = this.tickAt > 0 && Math.abs(now - this.tickAt) > CLOCK_JUMP_MS;
    this.tickAt = now;
    if (!this.nextAt || jump) this.nextAt = now + MEET_FIRST_MS;
    if (this.current && (jump || !this.office.layout.meet)) this.end(now);
    else if (this.current) this._go(now);
    else if (now >= this.nextAt) this._ask(now);
  }

  /** Time for one: the crew that has not met for the longest, the closest first. With reduced motion nobody gets up by themselves. */
  _ask(now) {
    this.nextAt = now + MEET_RETRY_MS;
    if (this.office.reduced || this.office.settling() || !this.crews || !this.office.layout.meet) return;
    const last = (c) => this.met.get(c.id) || 0;
    for (const [id, at] of this.met) if (now - at >= MEET_AGAIN_MS) this.met.delete(id);
    const crews = this.crews().filter((c) => !this.met.has(c.id));
    crews.find((c) => this.wouldCome(c).length >= (c.kind === 'project' ? 3 : 2) && this.start(c, now));
  }

  _go(now) {
    const m = this.current;
    const { actors } = this.office;
    for (const id of m.chairs.keys()) if (!actors.has(id) || !this._stays(actors.get(id))) m.chairs.delete(id); // they do not come back to it
    if (m.phase === 'gather') {
      const seated = (id) => actors.get(id).mode === 'sitting' && actors.get(id).target?.kind === 'meet';
      const here = [...m.chairs.keys()].filter(seated);
      if (here.length < m.chairs.size && now - m.at < MEET_GATHER_MS) return;
      for (const id of m.chairs.keys()) if (!here.includes(id)) m.chairs.delete(id);
      Object.assign(m, { phase: 'talk', next: m.next.length ? m.next : here });
    }
    if (m.chairs.size < 2) {
      this.end(now);
      return;
    }
    if (m.phase === 'close') {
      if (now - m.turnAt >= MEET_CLOSE_MS) this.end(now);
      return;
    }
    if (m.speaker && m.chairs.has(m.speaker) && now - m.turnAt < MEET_SAY_MS) return;
    m.next = m.next.filter((id) => m.chairs.has(id));
    m.speaker = m.next.shift() || null;
    m.turnAt = now;
    if (!m.speaker) m.phase = 'close';
  }
}
