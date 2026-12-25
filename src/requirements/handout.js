// Handing a requirement out: to a buddy, to a group chat, to a conversation that is there, or to a new one in a project; only when the
// owner says so, in the requirements' page or on a card in a conversation. A plugin cannot speak in a group, so the buddy who is asked
// there posts it in the owner's name. The hand-out is in the book (book.js, `sends`) with the key of its request before Cindy is given
// anything, and Cindy takes one key once: whatever fails on the way, the same thing is never sent twice.
//
// Afterwards it is looked after: whether it was read, and answered. What the office knows of its conversations anyway says that, and a
// few messages of the one it was put in, in which only its number is looked for.

import { coded, isObj } from '../shared/util.js';
import { groupMessage, wordsOf } from '../host/handed.js';
import { cleanGroupName } from './groups.js';
import { REQ_SAY_MAX, cleanReqText, markedReq, relayMessage, reqCall, reqContext, reqMessage } from './message.js';
import { REQ_MAX, cleanReqName, openReqs, pieceOf, reqMemberKey } from './requirements.js';
import { saidAt } from './joined.js';

const MIN_MS = 60000;
/** One that is not in the group this long after, though the buddy who was to post it has answered, was not posted. */
export const POST_MS = 5 * MIN_MS;
/** Looked after this long: whatever waits for longer is the owner's to clear up. */
export const FOLLOW_MS = 7 * 24 * 60 * MIN_MS;
const DOUBT_MS = 60 * MIN_MS; // what Cindy cannot say of a request by then it never will
const LOOK_MAX_MS = 10 * MIN_MS; // the longest between two looks into a conversation that goes on without it
const ASK_MS = MIN_MS; // between two questions to Cindy about one request
const ROWS = 8; // messages a look reads
/** An answer takes longer than this: what is noted of a conversation in the same moment is the message itself. */
const ANSWER_MS = 1500;

/** Cindy's word that it did not take it: the owner may try again at once. After any other failure it may be there all the same. */
const REFUSED = ['DELIVERY_REJECTED', 'INVALID_PARAMS', 'PERMISSION_DENIED', 'ROUTE_UNAVAILABLE', 'TARGET_UNAVAILABLE', 'TASK_BUSY', 'UNSUPPORTED_CAPABILITY'];
/** Cindy has had this key: for the same words without knowing what became of them, for other words, or it was taken back. */
const HAD = ['DELIVERY_UNCERTAIN', 'REQUEST_KEY_CONFLICT', 'SUPERSEDED'];
/** Still looked for after these: it may turn up yet. */
const IN_DOUBT = ['DELIVERY_UNCERTAIN', 'NOT_POSTED'];

/** How much a new conversation may do without asking: every time, what Cindy lets pass by itself, everything. */
export const START_PERMISSIONS = ['ask', 'auto', 'bypassPermissions'];
const FAST = [true, false, 'ultrafast'];

const text = (v, max) => (typeof v === 'string' && v.length > 0 && v.length <= max ? v : '');
const codeOf = (e) => (e && typeof e.code === 'string' && /^[A-Z][A-Z_]{2,58}$/.test(e.code) ? e.code : 'HOST_NOT_READY');

/** Whom to hand it to, checked: { kind, companionId?, group?, entity?, project? }, or null. */
export function handoutTo(to) {
  if (!isObj(to)) return null;
  const companionId = text(to.companionId, 80);
  if (to.kind === 'buddy') return companionId ? { kind: 'buddy', companionId } : null;
  if (to.kind === 'group') {
    const name = isObj(to.group) ? cleanGroupName(to.group.name) : '';
    return companionId && name && /^g[0-9a-z]{1,7}$/.test(to.group.key) ? { kind: 'group', companionId, group: { key: to.group.key, name } } : null;
  }
  if (to.kind === 'chat') return /^(?:task|session):[^\s]{1,200}$/.test(to.entity) ? { kind: 'chat', entity: to.entity } : null;
  return to.kind === 'new' && text(to.project, 4096) ? { kind: 'new', project: to.project } : null;
}

/** What Cindy is asked to send it to. */
const targetOf = ({ kind, companionId, entity, project }) => (kind === 'chat' ? { kind: 'task', id: entity.slice(entity.indexOf(':') + 1) }
  : kind === 'new' ? { kind: 'project', id: project } : { kind: 'bot', id: companionId });

/** A project's folder as it is compared: on Windows it is written with either slash, and in capitals or not. */
function folderOf(path) {
  const f = String(path).replace(/\\/g, '/').replace(/\/+$/, '');
  return /^(?:[A-Za-z]:|\/\/)/.test(f) ? f.toLowerCase() : f;
}

/** Whether two hand-outs go to the same place; a new conversation has only its project's name to go by. */
const samePlace = (a, b) => a.kind === b.kind && a.companionId === b.companionId && a.group?.key === b.group?.key && (a.kind === 'new' ? a.project === b.project : a.entity === b.entity);

/** One model on this computer as Cindy's picker gives it, or null. */
export function routeOf(r) {
  if (!isObj(r) || r.agentDeviceId !== undefined || r.modelGroup !== undefined || !['cc', 'codex', 'pi', 'acp'].includes(r.agentKind)) return null;
  const { agentKind, providerId, model, effort, fastMode } = r;
  return text(providerId, 256) && text(model, 256) && typeof effort === 'string' && effort.length <= 32 && FAST.includes(fastMode) ? { agentKind, providerId, model, effort, fastMode } : null;
}

/**
 * What a new conversation begins with: { route (null: Cindy's own choice), name (of its model), permission }. The owner's choice for the
 * requirements (`own`), and until there is one the board's (`board`); but full access, which was agreed to for the board alone.
 */
export function startWith(own, board) {
  const [mine, theirs] = [own, board].map((v) => (isObj(v) ? v : {}));
  const of = routeOf(mine.route) ? mine : theirs;
  const route = routeOf(of.route);
  const permission = START_PERMISSIONS.includes(mine.permission) ? mine.permission : theirs.permission === 'auto' ? 'auto' : 'ask';
  return { route, name: route ? text(of.name, 120) || route.model : '', permission };
}

export class Handouts {
  /**
   * deps: host (Cindy: `targets`, `tasks`), book (ReqBook), history(args) (get_chat_history), start() → startWith's, lang() → 'zh' | 'en',
   * now(), key() → a key for a request; what the office knows: buddy(companionId) → { rests, at (of the last answer) } or null,
   * talk(sessionId) → { rests, at (last activity), mark (another one after whatever is said in it) }, `rests` undefined while it is not
   * known; lanes(companionId, group) → the ids of the buddy's conversations in that group chat; laneRead(id, messages): some of one were
   * read; given(send): one got there.
   */
  constructor(deps) {
    Object.assign(this, deps);
    this.busy = new Set(); // the places being handed to now, by requirement
    this.flying = new Set(); // the keys of the requests under way
    this.looks = new Map(); // request key and conversation → { at, mark, from }: when it was looked for there, and up to where
    this.asked = new Map(); // request key → when Cindy was asked about it
  }

  /**
   * Hands one out: { ok: true } or { ok: false, error }. `id`: the requirement, `to`: whom to (handoutTo), `say`: what the owner adds; `again`:
   * there is more to do, `known`: whoever gets it has had its text; `name` when it is not the stored one, `issue`: of the board's. With the `id`
   * of a group chat's piece `say` goes to its conversation or to that group (speak).
   */
  async send({ id, to: given, ...rest }) {
    const to = handoutTo(given);
    const piece = pieceOf(id);
    if (!to || (piece && !(to.kind === 'group' ? to.group.key === piece.group : to.kind === 'chat' && reqMemberKey(to.entity) === piece.key))) return { ok: false, error: 'INVALID_ARGS' };
    const place = JSON.stringify([id, to]);
    if (this.busy.has(place)) return { ok: false, error: 'TASK_BUSY' };
    this.busy.add(place);
    try {
      await (piece ? this.speak(id, to, rest) : this.deliver(id, to, rest));
      return { ok: true };
    } catch (e) {
      return { ok: false, error: codeOf(e) };
    } finally {
      this.busy.delete(place);
    }
  }

  /**
   * What the owner has to add to a piece of a group chat's: said in its conversation, or posted in the group by the buddy whose chat it is, and that
   * is all. A piece has neither a number to look for nor hand-outs in the book, so when Cindy cannot say what became of it, the owner is told so and
   * sends it again or not.
   */
  async speak(id, to, { say = '' }) {
    this.able();
    const message = cleanReqText(say, REQ_SAY_MAX);
    if (!message) throw coded('INVALID_ARGS');
    const { label, ...target } = await this.there(targetOf(to));
    const relay = to.kind === 'group' && relayMessage({ group: to.group.name, message, handIn: false, lang: await this.lang() });
    const what = { target, ...(relay ? this.folded(await this.can(), relay.text, relay.context) : { text: message }) };
    const at = this.now();
    try {
      await this.pass(this.key(), what);
    } catch (e) {
      throw coded(e.outcome || codeOf(e));
    }
    await this.book.change({ kind: 'again', id, now: at }).catch(() => {}); // it was said, whatever the list says
    this.given({ kind: to.kind, sessionId: '' });
  }

  able() {
    if (typeof this.host.targets?.send !== 'function') throw coded('UNSUPPORTED_CAPABILITY');
  }

  async deliver(id, to, { name = '', say: added = '', again = false, known = false, issue = '' }) {
    this.able();
    const say = cleanReqText(added, REQ_SAY_MAX);
    const list = await this.book.list();
    const q = list.find((x) => x.id === id && x.name); // not a group chat's record
    if (!q) throw coded('NOT_FOUND');
    if (q.doneAt && openReqs(list).length >= REQ_MAX) throw coded('FULL');
    const { label, ...target } = await this.there(targetOf(to));
    const { text: content, sends } = (await this.book.info()).get(id) || { text: '', sends: [] };
    const what = { target, ...(await this.words(id, to, { name: cleanReqName(name) || q.name, text: content, say, again, known, issue })) };
    const { project, ...place } = to;
    const send = { ...place, at: this.now(), ...(again ? { again: true } : {}), ...(say ? { say } : {}), ...(project ? { project: label } : {}) };
    // The one that failed there before is this one, once more.
    const was = sends.findLast((s) => s.error && s.key && samePlace(s, send));
    const sessionId = await this.hand(id, send, was, what);
    await this.arrived(id, send, sessionId);
  }

  /** What is there to be sent to now: { kind, id, label }. Of a project the folder as Cindy has it. */
  async there(target) {
    const { targets } = this.host;
    let found = null;
    try {
      found = await targets.resolve({ target });
    } catch (e) {
      if (target.kind !== 'project' || codeOf(e) !== 'TARGET_UNAVAILABLE' || typeof targets.list !== 'function') throw e;
      found = ((await targets.list({ targetKind: 'project' })).targets || []).find((t) => folderOf(t.id) === folderOf(target.id));
    }
    if (!found || found.kind !== target.kind || (target.kind !== 'project' && found.id !== target.id)) throw coded('TARGET_UNAVAILABLE');
    return { kind: found.kind, id: found.id, label: found.label };
  }

  /** What stands folded away below the words, or right below them for a Cindy that cannot fold. */
  folded(caps, words, context) {
    return caps.messageContext === true ? { text: words, context } : { text: `${words}\n\n${context}` };
  }

  /** The words for a place (folded), and what a new conversation begins with. */
  async words(id, to, said) {
    const lang = await this.lang();
    const caps = await this.can();
    const message = reqMessage({ id, lang, ...said });
    const { text: words, context } = to.kind === 'group' ? relayMessage({ group: to.group.name, message, lang }) : { text: message, context: reqContext(id, reqCall(lang), lang) };
    const out = this.folded(caps, words, context);
    if (to.kind !== 'new') return out;
    const { route, permission } = await this.start();
    return { ...out, title: said.name, ...(route ? { route } : {}), ...(caps.createPermissionMode === true ? { permissionMode: permission } : {}) };
  }

  async can() {
    const { tasks } = this.host;
    return (typeof tasks?.capabilities === 'function' && await tasks.capabilities()) || {};
  }

  /**
   * Gives it to Cindy and says in which conversation it is. After a failure (`was`) under the key it had: Cindy may have it already, or
   * never had it. When Cindy has it and cannot say what became of it, it is taken back, and only what was not read by then goes once
   * more, as another request.
   */
  async hand(id, send, was, what) {
    if (was && was.error !== 'NOT_POSTED') {
      try {
        return await this.give(id, Object.assign(send, { key: was.key }), what);
      } catch (e) {
        if (!HAD.includes(codeOf(e))) throw e;
        const there = await this.takeBack(id, was, codeOf(e) !== 'REQUEST_KEY_CONFLICT').catch(() => { throw coded('DELIVERY_UNCERTAIN'); });
        if (there) return there;
      }
    }
    return this.give(id, Object.assign(send, { key: this.key() }), what, was?.key);
  }

  /** Takes a request back: what waits is not read any more. The conversation it was read in before that when `look`, else ''. */
  async takeBack(id, was, look) {
    await this.host.targets.cancel({ requestKey: was.key });
    const { taskId } = look ? await this.receipt(was.key) : {};
    return taskId && (await this.find(taskId, id, was.at)) ? taskId : '';
  }

  /** One request, in the place of `former`: in the book first, then to Cindy. The conversation it is in, or an error that says what is known of it. */
  async give(id, send, what, former) {
    const { key } = send;
    this.flying.add(key);
    // Before it is posted there, so that whatever is said there from now on is looked into (seek).
    if (send.kind === 'group') for (const sid of this.lanes(send.companionId, send.group)) this.looks.set(`${key} ${sid}`, { at: send.at, mark: this.talk(sid).mark, from: send.at });
    try {
      await this.book.edit(id, ({ sends }) => ({ sends: [...sends.filter((s) => ![key, former].includes(s.key)), send] }));
      return await this.pass(key, what);
    } catch (e) {
      const code = codeOf(e);
      const error = e.outcome || code;
      await this.set(id, key, { error });
      throw coded(HAD.includes(code) ? code : error);
    } finally {
      this.flying.delete(key);
    }
  }

  /** One request to Cindy: the conversation it is in, or an error with what it is to be called (`outcome`): in doubt, unless Cindy surely has not taken it. */
  async pass(requestKey, what) {
    try {
      const r = await this.host.targets.send({ requestKey, ...what });
      if (r?.accepted !== true || !text(r.taskId, 200)) throw coded('DELIVERY_UNCERTAIN');
      return r.taskId;
    } catch (e) {
      const code = codeOf(e);
      const got = await this.receipt(requestKey).catch(() => ({}));
      if (got.status === 'accepted' && got.taskId && code !== 'REQUEST_KEY_CONFLICT') return got.taskId;
      throw Object.assign(coded(code), { outcome: REFUSED.includes(code) || got.found === false ? code : 'DELIVERY_UNCERTAIN' });
    }
  }

  /** What Cindy has of a request: { found, status, taskId, settled }; {} when it cannot say. */
  async receipt(requestKey) {
    const { targets } = this.host;
    return (typeof targets?.get === 'function' && await targets.get({ requestKey })) || {};
  }

  /** Changes what the book has of one hand-out. */
  set(id, key, fields) {
    return this.book.edit(id, ({ sends }) => ({ sends: sends.map((s) => (s.key === key ? { ...s, ...fields } : s)) }));
  }

  /**
   * It is in a conversation: from when it was handed out the requirement goes on, with that conversation in it unless it is a buddy's own.
   * It is there also when that cannot be written: an error would have it sent twice.
   */
  async arrived(id, send, sessionId) {
    const { key, at, kind } = send;
    const entity = kind === 'new' ? `task:${sessionId}` : send.entity;
    try {
      const q = (await this.book.list()).find((x) => x.id === id);
      // Found out later: what the owner said of it since then stands.
      if (q && !(q.doneAt > at)) await this.book.change({ kind: 'again', id, now: at, members: entity ? [entity] : [] });
    } catch (_) { /* the list is out of reach */ }
    // In a group it is not there yet: the buddy has been asked to post it.
    await this.set(id, key, { sessionId, entity, error: undefined, ...(kind === 'group' ? {} : { say: undefined }) }).catch(() => {}); // the file is: clearUp finds it out again
    this.given({ kind, sessionId });
  }

  // ── Afterwards ──

  /** Looks after what was handed out: was it read, was it answered. Makes at most `budget` lookups; returns how many. */
  async follow(budget) {
    let left = budget;
    for (const [id, { sends }] of await this.book.info()) {
      for (const s of sends) {
        if (s.endAt || !s.key || this.flying.has(s.key) || this.now() - s.at > (s.error === 'DELIVERY_UNCERTAIN' ? DOUBT_MS : FOLLOW_MS) || (s.error && !IN_DOUBT.includes(s.error))) continue;
        try {
          left -= await this.look(id, s, left);
        } catch (_) {
          left--; // out of reach: again in a later round
        }
      }
    }
    return budget - left;
  }

  async look(id, s, budget) {
    if (!s.sessionId || s.error === 'DELIVERY_UNCERTAIN') return this.clearUp(id, s, budget);
    if (!s.seenAt) return this.seek(id, s, budget);
    await this.answered(id, s);
    return 0;
  }

  /** One that nobody knows the end of: the logic page stopped while it was under way, or Cindy could not say. Its receipt may, or the conversation. */
  async clearUp(id, s, budget) {
    if (!this.mayAsk(s.key)) return 0;
    const { found, status, taskId } = await this.receipt(s.key);
    const used = status === 'pending' && taskId && budget > 0 ? 1 : 0;
    if (status === 'accepted' || (used && (await this.find(taskId, id, s.at)))) await this.arrived(id, s, taskId);
    else if (!s.error) await this.set(id, s.key, { error: found === false ? 'NOT_SENT' : 'DELIVERY_UNCERTAIN' });
    return used;
  }

  mayAsk(key) {
    const now = this.now();
    if (now - (this.asked.get(key) || 0) < ASK_MS) return false;
    this.asked.set(key, now);
    return true;
  }

  /** Looks for it in the conversation it was put in, or, asked for in a group, in those of the buddy there. */
  async seek(id, s, budget) {
    const group = s.kind === 'group';
    let used = 0;
    let atWork = false;
    for (const sid of group ? this.lanes(s.companionId, s.group) : [s.sessionId]) {
      const { mark, rests } = this.talk(sid);
      atWork ||= rests === false;
      const look = this.looks.get(`${s.key} ${sid}`);
      // Again once something was said there, and not at once each time while others go on there.
      if (look && (look.mark === mark || this.now() - look.at < Math.min(LOOK_MAX_MS, (look.at - s.at) / 2))) continue;
      if (used >= budget) return used;
      used++;
      const next = { at: this.now(), mark, from: look ? look.from : s.at };
      const hit = await this.find(sid, id, next.from, next).catch(() => { next.mark = null; }); // out of reach: again, whatever is said there
      this.looks.set(`${s.key} ${sid}`, next);
      if (hit) {
        await this.set(id, s.key, { seenAt: hit.at, error: undefined, say: undefined, ...(group ? { sessionId: sid, messageId: hit.id } : {}) });
        return used;
      }
    }
    // Posted while the buddy is at work in the group it waits for them, however long.
    if (this.now() - s.at >= POST_MS && s.error !== 'NOT_POSTED' && !(group && atWork) && (await this.isOver(s))) {
      const at = this.now();
      await this.set(id, s.key, group ? { error: 'NOT_POSTED' } : { seenAt: at, endAt: at }); // cleared from the conversation since, say
    }
    return used;
  }

  /** Whether the buddy, or the conversation, is through with what they were sent. */
  async isOver(s) {
    if (typeof this.host.targets?.get === 'function') return this.mayAsk(s.key) && (await this.receipt(s.key)).settled === true;
    const b = s.companionId ? this.buddy(s.companionId) : null;
    return Boolean(b && b.rests && b.at > s.at);
  }

  /** Answered once something was said after it, and they are neither at work, nor waiting for the owner, nor stuck. */
  async answered(id, s) {
    const { rests, at } = (s.kind === 'buddy' ? this.buddy(s.companionId) : this.talk(s.sessionId)) || {};
    if (rests && at > s.seenAt + ANSWER_MS) await this.set(id, s.key, { endAt: at });
  }

  /**
   * The message with a requirement's number in a conversation, from `from` on: { at, id: of the one in the group chat it came from, '' for none }, or null.
   * `look`.from is then where to go on from.
   */
  async find(sessionId, reqId, from, look = {}) {
    const data = await this.history({ session_ids: [sessionId], roles: ['user'], from: new Date(from).toISOString(), order: 'asc', limit: ROWS, include_rewound: false, include_full_history: false });
    const messages = data.messages || [];
    const asked = messages.map(groupMessage);
    if (asked.some(Boolean)) this.laneRead(sessionId, messages);
    for (const [i, m] of messages.entries()) {
      if (markedReq(asked[i] ? asked[i].text : wordsOf(m)) === reqId) return { at: saidAt(m), id: asked[i] ? asked[i].id : '' };
      if (data.hasMore) look.from = saidAt(m) + 1;
    }
    return null;
  }
}
