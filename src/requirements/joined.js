// Which conversations go into a requirement by themselves: those that were opened, or given something to do, for it. Cindy marks a
// message with where it came from (host/handed.js), and the words a requirement goes out with have a line with its number
// (message.js). Nothing else that was said is looked at, and none of it stays. A message counts once in a run of the logic page, so
// that a conversation the owner takes out again stays out.

import { byPlugin, groupMark, groupMessage, isGiven, wordsOf } from '../host/handed.js';
import { ownWords } from '../host/ownwords.js';
import { markedReq } from './message.js';
import { applyReqOp, openReqs, reqMemberKey } from './requirements.js';

const ROWS = 20; // messages looked through for the one a buddy was at: others may have reported to them meanwhile
const TRIES = 3;
const AGAIN_MS = 60000; // with nothing new, what was noted is held against the requirements this often: the owner changes those

/** When a message was written (ms), 0 when it does not say. */
export const saidAt = (m) => Date.parse((m && m.createdAt) || '') || 0;

/**
 * Which requirement a message is about: { req: the number in it, '' for none; id, root: the message of a group chat it is about, and
 * the one whose thread that is in }. Of what a buddy is asked in a group only that counts, not what was said there before; a task that
 * the group gave something has the marks of that message, and words with other people's in them.
 */
export function aboutReq(m) {
  const asked = groupMessage(m);
  if (asked) return { req: markedReq(asked.text), id: asked.id, root: asked.root };
  const mark = groupMark(m);
  return mark ? { req: '', ...mark } : { req: markedReq(wordsOf(m)), id: '', root: '' };
}

/** Whether a conversation, by its id, is in a requirement: the office calls one of a project a task. */
const inReq = (q, id) => ['task:', 'session:'].some((kind) => q.members.includes(reqMemberKey(kind + id)));

export class Joined {
  /** `history(args)`: get_chat_history's answer; `change(...ops)`: changes the requirements (book.js). */
  constructor({ history, change }) {
    Object.assign(this, { history, change });
    // session id → what is known of where it belongs: { at: when it was opened, from: the conversation it was opened from ('' for none),
    // abouts: aboutReq of its messages, and of the one somebody was at when they opened it (asked, tries: ask) }
    this.notes = new Map();
    this.read = new Map(); // session id → up to when its messages were looked at (ms)
    this.news = false; // something was noted, or handed out, since that was last held against the requirements (settledAt)
    this.settledAt = 0;
  }

  /** Whether it is time for settle(). */
  due(now) {
    return this.notes.size > 0 && (this.news || now - this.settledAt >= AGAIN_MS);
  }

  note(id, abouts, opened = {}) {
    const told = abouts.filter((a) => a.req || a.id || a.root);
    if (!told.length && !opened.from) return;
    const n = this.notes.get(id) || { at: 0, from: '', abouts: [] };
    this.notes.set(id, { ...n, ...opened, abouts: n.abouts.concat(told) });
    this.news = true;
  }

  /** The first message of a conversation, sent from another one (`from`: its id, '' for none). `opened`: when that was (ms), which may be long before. */
  first(id, m, from, opened = 0) {
    this.note(id, [aboutReq(m)], { at: opened || saidAt(m), from });
  }

  /** Its latest messages, the last one first: those another conversation gave it something to do with since they were last looked at. */
  later(id, messages) {
    const since = this.read.get(id) || 0;
    const fresh = messages.filter((m) => saidAt(m) > since);
    if (!fresh.length) return;
    this.read.set(id, Math.max(...fresh.map(saidAt)));
    this.note(id, fresh.filter(isGiven).map(aboutReq));
  }

  /**
   * Messages of a buddy's conversation in a group chat. One for a thread below the message a requirement was posted with is that one's; the
   * one for the chat itself goes on with everything that is said there, and is nobody's.
   */
  lane(id, messages) {
    const asked = messages.map(groupMessage).find(Boolean);
    if (asked) this.note(id, [{ req: '', id: '', root: asked.root }]);
  }

  /** Only `ids` (a Map or Set) are still there. */
  keep(ids) {
    for (const known of [this.notes, this.read]) for (const id of known.keys()) if (!ids.has(id)) known.delete(id);
  }

  /**
   * Puts in what goes in now; returns how many of `budget` lookups that took. `items`: session id → what it is called in the office, for all
   * that can go in one; `list`: the requirements; `info`: what was handed out of each (book.js). One goes in by what its messages are
   * about, or with the conversation it was opened from when that is in a requirement made before it; opened by a buddy in the
   * conversation a requirement was put in, by what they were at there. One in a requirement that is not done stays, whatever was noted.
   */
  async settle(items, list, info, budget, now) {
    const ops = [];
    const through = []; // what was noted of these is spent
    let used = 0;
    let more = false; // somebody has to be looked into, and no lookup was left
    this.settledAt = now;
    const sends = openReqs(list).flatMap((q) => (info.get(q.id)?.sends || []).map((s) => ({ ...s, req: q.id })));
    const posted = new Map(sends.filter((s) => s.messageId).map((s) => [s.messageId, s.req]));
    // The one opened first goes first: the next may have been opened from it.
    for (const [id, n] of [...this.notes].filter(([key]) => items.has(key)).sort((a, b) => a[1].at - b[1].at)) {
      const open = openReqs(list);
      const entity = items.get(id);
      const key = reqMemberKey(entity);
      if (open.some((q) => q.members.includes(key))) {
        through.push(id);
        continue;
      }
      const find = () => {
        const named = n.abouts.map((a) => a.req || posted.get(a.root) || posted.get(a.id));
        return named.map((req) => open.find((q) => q.id === req)).find(Boolean) || open.find((q) => n.from && n.at > q.createdAt && inReq(q, n.from));
      };
      let q = find();
      const put = q || n.asked ? [] : sends.filter((s) => ['buddy', 'group'].includes(s.kind) && s.sessionId === n.from && s.at < n.at);
      if (put.length && used >= budget) more = true;
      else if (put.length) {
        used++;
        await this.ask(n, Math.min(...put.map((s) => s.at)));
        q = find();
      }
      if (!q) continue;
      const op = { kind: 'join', id: q.id, members: [entity] };
      list = applyReqOp(list, op);
      ops.push(op);
      through.push(id);
    }
    if (ops.length) await this.change(...ops);
    for (const id of through) this.notes.delete(id);
    this.news = more;
    return used;
  }

  /**
   * Notes what a buddy was at when they opened a conversation: the latest there by then of what they were handed and what the owner said
   * themself, or of what anybody asked them in the group. What others report in between ends nothing.
   */
  async ask(n, since) {
    const iso = (ms) => new Date(ms).toISOString();
    try {
      const data = await this.history({ session_ids: [n.from], roles: ['user'], from: iso(since), to: iso(n.at), order: 'desc', limit: ROWS, include_rewound: false, include_full_history: false });
      const m = (data.messages || []).find((x) => groupMessage(x) || ownWords(x) || (byPlugin(x) && markedReq(wordsOf(x))));
      n.asked = true;
      if (m) n.abouts.push(aboutReq(m));
    } catch (_) {
      n.tries = (n.tries || 0) + 1;
      n.asked = n.tries >= TRIES;
    }
  }
}
