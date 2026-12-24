// Who sent something into a session. Cindy marks such a message with where it came from (agentMeta): a buddy in one of their
// conversations, another task, people in a group chat. The first message says who opened a task (host/sessions.js
// originFromHistory); a chat often gives the next thing to a task that is there, which the latest messages say (HandedWork).
// Only the marks are read, never what was said, and what they say stays in memory.

import { isObj } from '../shared/util.js';
import { cleanGroupName, groupKey } from '../requirements/groups.js';

const HOUR_MS = 3600 * 1000;
/** Looked at is what was active, and what was said, this lately. */
export const HANDED_SINCE_MS = 24 * HOUR_MS;
/** Work given to a task counts for this long once the owner or another task has written there too; until then as long as it is looked at. */
export const HANDED_KEEP_MS = 6 * HOUR_MS;
/** Messages a lookup reads: the owner often writes a few more after what a chat sent. */
export const HANDED_ROWS = 12;
/** Lookups a round. */
export const HANDED_BUDGET = 3;
/** Something that goes on being said in is looked at again after this. */
export const HANDED_AGAIN_MS = 60000;

const idOf = (v) => (typeof v === 'string' && v.length <= 200 ? v : '');
const markOf = (m) => (isObj(m) && isObj(m.agentMeta) ? m.agentMeta : {});
const originOf = (meta) => (isObj(meta.origin) ? meta.origin : {});

/** The group chat a message came from, as Cindy names it: { key (as the pages know it), name }, or null. */
function groupOf(meta, origin) {
  for (const g of [origin.groupRequest, origin.groupThread, meta.sourceGroup]) {
    const id = isObj(g) ? idOf(g.groupId) : '';
    const name = id && cleanGroupName(g.groupName || g.name);
    if (name) return { key: groupKey(id), name };
  }
  return null;
}

/**
 * Who sent a message: { companionId (null: no buddy), sessionId (the conversation it was sent from, '' for none), group (groupOf) }.
 * What a schedule wrote by itself was sent from nowhere.
 */
export function messageSender(m) {
  const meta = markOf(m);
  const origin = originOf(meta);
  const companionId = idOf(origin.senderBotId) || null;
  return { companionId, sessionId: companionId || origin.kind !== 'scheduler' ? idOf(origin.senderSessionId) : '', group: groupOf(meta, origin) };
}

/** Lines of Cindy's own that nobody sees, and what a task reports back: they give nobody anything to do. */
const noWork = (meta, origin) => Boolean(meta.autoResume || meta.silentInput || origin.reportOutcome || origin.dispatchReceipt || origin.pluginReply);

/**
 * The latest work a buddy or a group chat sent into a session, from its user messages (get_chat_history, the latest first):
 * messageSender's with `at` (ms) and `last`, whether nobody else has written since; null for none.
 */
export function handedIn(data) {
  let last = true;
  for (const m of (data && data.messages) || []) {
    const meta = markOf(m);
    const origin = originOf(meta);
    if (noWork(meta, origin)) continue;
    const from = messageSender(m);
    const at = Date.parse(m && m.createdAt) || 0;
    if (at && origin.kind === 'session' && (from.companionId || from.group)) return { ...from, at, last };
    last = false;
  }
  return null;
}

/** Which tasks and conversations were given more work, and when to look at which. */
export class HandedWork {
  constructor() {
    this.looks = new Map(); // session id → { at: when it was looked at, mark: what its list said then, running, work: handedIn's }
  }

  /**
   * Of `items` ({ id, running, at: its last activity, mark: changes with whatever is said in it }) those to look at now, at most
   * `budget`: first what has just got to work, then what was never looked at, then what was said in since.
   */
  due(items, budget, now) {
    const want = [];
    for (const i of items) {
      const l = this.looks.get(i.id);
      const woke = i.running && !(l && l.running);
      if (l && !i.running) l.running = false;
      if (!i.running && !(now - i.at <= HANDED_SINCE_MS)) continue;
      if (l && !woke && (l.mark === i.mark || now - l.at < HANDED_AGAIN_MS)) continue;
      want.push({ i, rank: woke ? 0 : 1, looked: l ? l.at : -i.at });
    }
    return want.sort((a, b) => a.rank - b.rank || a.looked - b.looked).slice(0, budget).map((w) => w.i);
  }

  /** What a lookup of one of them found; undefined when it failed: what is known stays, and it is asked again. */
  note(item, work, now) {
    const l = this.looks.get(item.id);
    this.looks.set(item.id, { at: now, running: item.running, mark: work === undefined ? null : item.mark, work: work === undefined ? (l ? l.work : null) : work });
  }

  /** Only `ids` are still there. */
  keep(ids) {
    for (const id of this.looks.keys()) if (!ids.has(id)) this.looks.delete(id);
  }

  /** The work a session was given that still counts (handedIn), or null: what it is at is what it was opened for. */
  of(id, now) {
    const l = this.looks.get(id);
    const w = l && l.work;
    return w && now - w.at <= (w.last ? HANDED_SINCE_MS : HANDED_KEEP_MS) ? w : null;
  }
}
