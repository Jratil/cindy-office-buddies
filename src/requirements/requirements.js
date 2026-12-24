// Requirements: what the owner wants done, with the conversations and tasks that work on it. Kept in /kv as `requirements`, a
// conversation or task named there by a short hash of its id, never by its id, title or folder; what is to be done and whom it was
// handed to is in a file of its own (requirements/handouts.js). A conversation is in one requirement that is not done at most.
//
// One is in progress until its work is over; then it waits for the owner (`reviewAt`), who alone accepts it (`doneAt`). Work that
// goes on takes it back by itself. The office makes the card of a group chat by itself (requirementView), and only what the owner has yet
// to say about it, or said, is in the list: { id: 'grp-…', members: [], reviewAt }, { …, doneAt } or, asked to go on, { …, since }.

import { hashStr } from '../shared/util.js';
import { GROUPS_MAX, laneGroupKeys, nameLine, sentGroupKeys } from './groups.js';

export const REQ_MAX = 20; // requirements not done: in progress, or waiting to be accepted
export const REQ_DONE_MAX = 50; // done ones kept: the most recently accepted
export const REQ_NAME_MAX = 40; // characters of a name
export const REQ_MEMBERS_MAX = 50; // conversations and tasks in one: with REQ_MAX at most about 9 KB of /kv
const REQ_OUT_MAX = 20; // of those taken out of one, the latest are remembered

// In the order new ones take them. None is a status colour, nor the violet of the group chats.
export const REQ_COLORS = Object.freeze(['teal', 'rose', 'olive', 'cyan', 'brown', 'plum']);
export const GROUP_COLOR = 'violet';
export const REQ_HEX = Object.freeze({
  teal: '#0f9d8a',
  rose: '#d4477c',
  olive: '#7c9a1e',
  cyan: '#1a8fb0',
  brown: '#9c6b3c',
  plum: '#b0569e',
  violet: '#8a63d2',
});
const GROUP_ID = 'grp-'; // and its key: the id of a group chat in the view; no requirement's has a dash
const isGroupId = (id) => typeof id === 'string' && /^grp-g[0-9a-z]{1,7}$/.test(id);
/** The key of the group chat a card is of, '' for a requirement. */
export const groupOfCard = (id) => (isGroupId(id) ? id.slice(GROUP_ID.length) : '');

/** Work is over when nothing of it has gone on for this long: a talk with a step in between does not send its card back and forth. */
export const REST_MS = 2 * 60000;
/** A group chat that was to go on waits for the owner again when nobody has said a word there by then. */
export const NO_WORD_MS = 10 * 60000;

const REQ_KINDS = ['task', 'session']; // no buddy as such, nor a specialist, who goes with the desk they help

/** The key a conversation or task is kept under, by its id in the office. */
export const reqMemberKey = (entityId) => (hashStr(String(entityId)) >>> 0).toString(36);

const KEY = /^[0-9a-z]{1,7}$/;
const ID = /^[0-9a-z]{4,12}$/;

export const cleanReqName = (v) => nameLine(v, REQ_NAME_MAX);

const time = (v) => (Number.isFinite(v) && v > 0 ? Math.floor(v) : 0);

/** The stored list, checked. A key in an earlier one that is not done is dropped from a later one; done ones keep theirs. */
export function validateRequirements(v) {
  if (!Array.isArray(v)) return [];
  const out = [];
  const ids = new Set();
  const taken = new Set();
  let open = 0;
  for (const item of v) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const doneAt = time(item.doneAt);
    const reviewAt = doneAt ? 0 : time(item.reviewAt);
    if (isGroupId(item.id)) {
      const since = time(item.since);
      if (!(doneAt || reviewAt || since) || ids.has(item.id)) continue;
      ids.add(item.id);
      out.push(groupRecord(item.id, doneAt ? { doneAt } : reviewAt ? { reviewAt } : { since }));
      continue;
    }
    const id = typeof item.id === 'string' && ID.test(item.id) ? item.id : null;
    const name = cleanReqName(item.name);
    if (!id || ids.has(id) || !name) continue;
    if (!doneAt && open >= REQ_MAX) continue;
    const color = REQ_COLORS.includes(item.color) ? item.color : REQ_COLORS[0];
    const members = [];
    for (const k of Array.isArray(item.members) ? item.members : []) {
      if (members.length >= REQ_MEMBERS_MAX) break;
      if (typeof k !== 'string' || !KEY.test(k) || members.includes(k) || (!doneAt && taken.has(k))) continue;
      members.push(k);
    }
    if (!doneAt) {
      for (const k of members) taken.add(k);
      open++;
    }
    const createdAt = time(item.createdAt);
    ids.add(id);
    const card = { id, name, color, members, createdAt };
    const gone = [...new Set(Array.isArray(item.out) ? item.out : [])].filter((k) => typeof k === 'string' && KEY.test(k) && !members.includes(k)).slice(-REQ_OUT_MAX);
    if (gone.length) card.out = gone;
    if (time(item.since) > createdAt) card.since = time(item.since);
    if (item.source === 'multica') {
      card.source = 'multica';
      if (typeof item.originKey === 'string' && KEY.test(item.originKey)) card.originKey = item.originKey;
    }
    if (reviewAt) card.reviewAt = reviewAt;
    if (doneAt) card.doneAt = doneAt;
    out.push(card);
  }
  return keepDone(out);
}

const groupRecord = (id, said) => ({ id, members: [], ...said });

/** The owner's requirements that are not done, in their order: in progress, or waiting to be accepted. */
export const openReqs = (list) => (list || []).filter((q) => !q.doneAt && !isGroupId(q.id));

const saidLast = (q) => q.doneAt || q.reviewAt || q.since || 0;
const lastFirst = (a, b) => saidLast(b) - saidLast(a);

/** The done ones, the last accepted first. */
export const doneReqs = (list) => (list || []).filter((q) => q.doneAt && !isGroupId(q.id)).sort(lastFirst);

/** REQ_DONE_MAX done ones at most, and as many records of group chats as there can be groups: those from longest ago go. */
function keepDone(list) {
  const groups = list.filter((q) => isGroupId(q.id)).sort(lastFirst);
  const keep = new Set([...openReqs(list), ...doneReqs(list).slice(0, REQ_DONE_MAX), ...groups.slice(0, GROUPS_MAX)]);
  return keep.size === list.length ? list : list.filter((q) => keep.has(q));
}

/** The first of the colours used least by the ones in progress. */
export function nextReqColor(list) {
  const used = new Map(REQ_COLORS.map((c) => [c, 0]));
  for (const q of openReqs(list)) if (used.has(q.color)) used.set(q.color, used.get(q.color) + 1);
  const least = Math.min(...used.values());
  return REQ_COLORS.find((c) => used.get(c) === least);
}

export function newReqId(now = Date.now(), rnd = Math.random()) {
  return (Math.floor(now / 1000).toString(36) + Math.floor(rnd * 36 ** 4).toString(36).padStart(4, '0')).slice(-12);
}

/** One without these conversations. The owner took them out: they do not go in by themselves again (`join`). */
function takeOut(q, keys) {
  const gone = q.members.filter((k) => keys.includes(k));
  return gone.length ? { ...q, members: q.members.filter((k) => !gone.includes(k)), out: [...(q.out || []), ...gone].slice(-REQ_OUT_MAX) } : q;
}

/** One with these members, by the owner's word: whichever was taken out before is in again. */
function putIn(q, members) {
  const { out = [], ...rest } = q;
  const left = out.filter((k) => !members.includes(k));
  return { ...rest, members, ...(left.length ? { out: left } : {}) };
}

/** A requirement with its times set anew (`reviewAt`, `doneAt`, `since`); 0 takes one off. */
function said(q, times) {
  const out = { ...q, ...times };
  for (const k of Object.keys(times)) if (!out[k]) delete out[k];
  return out;
}

/**
 * The state of several at once: `own(q)` and `group(record)` say which times one gets, null for none to change. A group chat with no
 * times left has no record. The same list when nothing changes.
 */
function turn(list, ids, own, group) {
  let out = list;
  for (const id of new Set(Array.isArray(ids) ? ids : [])) {
    const q = out.find((x) => x.id === id);
    if (isGroupId(id)) {
      const times = group(q);
      if (times) out = [...out.filter((x) => x !== q), ...(saidLast(times) ? [groupRecord(id, times)] : [])];
    } else if (q) {
      const times = own(q);
      if (times) out = out.map((x) => (x === q ? said(q, times) : x));
    }
  }
  return out === list ? list : keepDone(out);
}

/**
 * One change to the list, as the page makes it and as it is merged into what is stored, so that two pages' changes both
 * land. Returns a new list, or the same one when nothing changes (the requirement is gone, the list full, …).
 *  { kind: 'add', id, name, color?, now?, members? }  members: ids in the office. With `onlyUnassigned` not when one of them
 *                                                     is in a requirement by then; `source` 'multica' and `originKey`: from
 *                                                     a link of the board
 *  { kind: 'rename', id, name }, { kind: 'color', id, color }, { kind: 'remove', id }
 *  { kind: 'assign', entityId, id }                   out of any other; id null: in none
 *  { kind: 'members', id, want, listed }              of those `listed` it has `want`; others, gone from the office, stay
 *  { kind: 'join', id, members }                      conversations that came out of its work: those that are in none, and that
 *                                                     the owner did not take out of it (`out`)
 *  { kind: 'review', ids, now }                       the work is over: they wait to be accepted
 *  { kind: 'resume', ids }                            it goes on after all
 *  { kind: 'accept', ids, now }                       the owner's word: done
 *  { kind: 'unaccept', was: [{ id, reviewAt }] }      taken back at once: as they were, waiting since then or (0) in progress
 *  { kind: 'again', id, now, members? }               there is more to do, on one waiting or done as well: from `now` on its work
 *                                                     counts anew, `members` with it; without what is in another by now. Of a
 *                                                     group chat as well
 * `ids` of group chats are those of the view.
 */
export function applyReqOp(list, op) {
  const cur = list || [];
  if (!op || typeof op !== 'object') return cur;
  const at = cur.findIndex((q) => q.id === op.id);
  const open = (q) => Boolean(q) && !q.doneAt && !isGroupId(q.id);
  const keysOf = (ids) => [...new Set((ids || []).map(reqMemberKey))];
  const now = time(op.now) || Date.now();
  const put = (i, card) => cur.map((q, j) => (j === i ? card : q));
  const without = (keys) => cur.map((q) => (open(q) ? takeOut(q, keys) : q));
  switch (op.kind) {
    case 'add': {
      const name = cleanReqName(op.name);
      if (!name || at >= 0 || openReqs(cur).length >= REQ_MAX || typeof op.id !== 'string' || !ID.test(op.id)) return cur;
      const keys = keysOf(op.members).slice(0, REQ_MEMBERS_MAX);
      if (op.onlyUnassigned && cur.some((q) => open(q) && keys.some((k) => q.members.includes(k)))) return cur;
      const color = REQ_COLORS.includes(op.color) ? op.color : nextReqColor(cur);
      const card = { id: op.id, name, color, members: keys, createdAt: now };
      if (op.source === 'multica') {
        card.source = 'multica';
        if (op.originKey) card.originKey = op.originKey;
      }
      return [...without(keys), card];
    }
    case 'rename': {
      const name = cleanReqName(op.name);
      if (at < 0 || !name || cur[at].name === name) return cur;
      return cur.map((q, i) => (i === at ? { ...q, name } : q));
    }
    case 'color': {
      if (at < 0 || !REQ_COLORS.includes(op.color) || cur[at].color === op.color) return cur;
      return cur.map((q, i) => (i === at ? { ...q, color: op.color } : q));
    }
    case 'remove':
      return at < 0 ? cur : cur.filter((_, i) => i !== at);
    case 'assign': {
      if (typeof op.entityId !== 'string' || !op.entityId) return cur;
      const key = reqMemberKey(op.entityId);
      const was = cur.find((q) => open(q) && q.members.includes(key));
      if (op.id === null || op.id === undefined) return was ? without([key]) : cur;
      if (!open(cur[at]) || (was && was.id === op.id) || cur[at].members.length >= REQ_MEMBERS_MAX) return cur;
      return without([key]).map((q) => (q.id === op.id ? putIn(q, [...q.members, key]) : q));
    }
    case 'members': {
      if (!open(cur[at])) return cur;
      const listed = new Set(keysOf(op.listed));
      const want = keysOf(op.want).filter((k) => listed.has(k));
      const mine = cur[at].members;
      const kept = mine.filter((k) => !listed.has(k));
      const next = [...kept, ...want].slice(0, REQ_MEMBERS_MAX);
      if (next.length === mine.length && next.every((k) => mine.includes(k))) return cur;
      const moved = next.filter((k) => !mine.includes(k)); // only those that got in (REQ_MEMBERS_MAX) leave where they were
      return cur.map((q) => (q.id === op.id ? putIn(takeOut(q, mine.filter((k) => !next.includes(k))), next) : open(q) ? takeOut(q, moved) : q));
    }
    case 'join': {
      if (!open(cur[at])) return cur;
      const taken = new Set([...openReqs(cur).flatMap((q) => q.members), ...(cur[at].out || [])]);
      const more = keysOf(op.members).filter((k) => !taken.has(k)).slice(0, REQ_MEMBERS_MAX - cur[at].members.length);
      return more.length ? put(at, { ...cur[at], members: [...cur[at].members, ...more] }) : cur;
    }
    case 'review':
      return turn(cur, op.ids, (q) => (q.doneAt || q.reviewAt ? null : { reviewAt: now }), (q) => (q && Math.max(q.doneAt || 0, q.reviewAt || 0) >= now ? null : { reviewAt: now }));
    case 'resume':
      return turn(cur, op.ids, (q) => (q.reviewAt ? { reviewAt: 0 } : null), (q) => (q ? {} : null));
    case 'accept':
      return turn(cur, op.ids, (q) => (q.doneAt ? null : { doneAt: now, reviewAt: 0 }), (q) => (q && q.doneAt >= now ? null : { doneAt: now }));
    case 'unaccept': {
      const was = new Map((Array.isArray(op.was) ? op.was : []).filter((w) => w && typeof w === 'object').map((w) => [w.id, time(w.reviewAt)]));
      return turn(cur, [...was.keys()], (q) => (q.doneAt ? { doneAt: 0, reviewAt: was.get(q.id) } : null), (q) => (q && q.doneAt ? (was.get(q.id) ? { reviewAt: was.get(q.id) } : {}) : null));
    }
    case 'again': {
      if (isGroupId(op.id)) return turn(cur, [op.id], null, () => ({ since: now }));
      if (at < 0 || (cur[at].doneAt && openReqs(cur).length >= REQ_MAX)) return cur;
      const taken = new Set(openReqs(cur).filter((q) => q.id !== op.id).flatMap((q) => q.members));
      const members = [...new Set([...cur[at].members, ...keysOf(op.members)])].filter((k) => !taken.has(k)).slice(0, REQ_MEMBERS_MAX);
      return put(at, said(putIn(cur[at], members), { doneAt: 0, reviewAt: 0, since: now }));
    }
    default:
      return cur;
  }
}

/**
 * The confirmed links of the board as requirements: the fields of /kv to change, or null. A receipt per link
 * (`linkedRequirements`), written together with its card, so that one deleted, moved or finished does not come back.
 */
export function linkedRequirements(stored, data, now) {
  const eligible = data.bindings.filter(b => b.issueId && b.taskId && !b.pending && !b.preparing);
  const source = Array.isArray(stored.linkedRequirements) ? stored.linkedRequirements : [];
  const token = b => reqMemberKey('binding:' + b.id);
  const live = new Set(eligible.map(token));
  const recorded = new Set(source.filter(k => live.has(k)));
  let list = null;
  let changed = false;
  for (const binding of eligible) {
    if (binding.connectionId !== data.active) continue;
    const entity = (binding.kind === 'session' ? 'session:' : 'task:') + binding.taskId;
    const key = reqMemberKey(entity);
    list ||= validateRequirements(stored.requirements);
    if (recorded.has(token(binding))) {
      // A card that had the desk before the link is the link's as well, when it has its name and there is no doubt which.
      if (list.some(q => q.originKey === token(binding))) continue;
      const match = list.filter(q => !q.originKey && q.members.includes(key) &&
        (q.source === 'multica' || q.name === cleanReqName(binding.alias)));
      if (match.length === 1 && eligible.filter(b => b.taskId === binding.taskId).length === 1) {
        match[0].originKey = token(binding);
        match[0].source = 'multica';
        changed = true;
      }
      continue;
    }
    if (!list.some(q => q.members.includes(key))) {
      const next = applyReqOp(list, {
        kind: 'add', source: 'multica', originKey: token(binding), id: newReqId(now), name: binding.alias, now, onlyUnassigned: true, members: [entity],
      });
      if (next === list) continue; // full, or the id is taken: tried again the next time
      list = next;
      changed = true;
    }
    recorded.add(token(binding));
  }
  if (!changed && recorded.size === source.length && source.every(k => recorded.has(k))) return null;
  return { ...(changed ? { requirements: list } : {}), linkedRequirements: [...recorded] };
}

export const reqAssignable = (e) => Boolean(e && REQ_KINDS.includes(e.kind));

/**
 * The requirements that are not done over the office as it is now: which task or conversation is in which, how each stands, and who
 * to light for each. A buddy's chat in a group that is in none goes with its group (`groups`: validateGroups), which is then shown as
 * one more made by itself ({ id 'grp-…', auto: true, name, color, colleagues, last }) and lights every buddy of it in the office. So
 * does what was sent from such a chat, by a buddy or by the group itself (sentIn: office/sentwork.js), wherever the chat itself is.
 * Whom one was handed to (`handouts`: requirement id → what requirements/handouts.js tells the pages of it) is at it until they answered.
 *
 * One is in progress, or waits to be accepted: from REST_MS after the last thing in it, unless something there runs, waits or
 * failed, and until something new happens. What was over before the owner made it, or took it up again (`since`), does not count.
 *  list         the owner's, in their order
 *  groups       the group chats that are not done, by name
 *  past         and the done ones, the last first
 *  state        a requirement or group of those two → 'open' | 'review'
 *  turn         what /kv does not say yet: { review: [ids], resume: [ids] }, for the ops of these names
 *  last         a requirement or group → when something last went on in it (ms)
 *  byEntity     a task, a conversation or a buddy's chat (ids) → its requirement
 *  laneGroups   a buddy's chat, or a task or conversation sent from one → the groups it goes with, those not done first
 *  buddyReqs    a buddy → the requirements, then the groups that are not done, of its chats and of what was handed to it
 *  buddyGroups  a buddy → the groups not done it is in, with a chat in them now or not
 *  members      a requirement or group → who to light, in office order; of a group its buddies first
 *  counts       a requirement or group → { running, awaiting, error, done, idle, total } of what is in it here
 *  next         when the next one begins to wait if nothing happens until then (ms; Infinity for none)
 */
export function requirementView(list, entities, groups = null, now = Date.now(), handouts = null) {
  const reqs = openReqs(list);
  const items = groups && Array.isArray(groups.items) ? groups.items : [];
  const records = new Map((list || []).filter((q) => isGroupId(q.id)).map((q) => [q.id, q]));
  const byKey = new Map();
  for (const q of reqs) for (const k of q.members) byKey.set(k, q);
  const byEntity = new Map();
  const laneGroups = new Map();
  const buddyReqs = new Map();
  const members = new Map(reqs.map((q) => [q.id, []]));
  const counts = new Map();
  const last = new Map();
  const zero = () => ({ running: 0, awaiting: 0, error: 0, done: 0, idle: 0, total: 0 });
  for (const q of reqs) counts.set(q.id, zero());
  const seen = (q, at) => { if (at > (last.get(q.id) || 0)) last.set(q.id, at); };
  const count = (q, status, at) => {
    const c = counts.get(q.id);
    const k = status === 'running' || status === 'awaiting' || status === 'error' || status === 'done' ? status : 'idle';
    c[k]++;
    c.total++;
    seen(q, at);
  };
  const shown = new Map();
  const groupOf = (key) => {
    if (shown.has(key)) return shown.get(key);
    const g = items.find((x) => x.key === key);
    if (!g) return null;
    const q = { id: GROUP_ID + g.key, auto: true, key: g.key, name: g.name, color: GROUP_COLOR, colleagues: g.colleagues, bots: g.bots, doneAt: 0 };
    shown.set(key, q);
    members.set(q.id, []);
    counts.set(q.id, zero());
    return q;
  };
  const buddies = []; // [entity, its companion id], for the groups' members below
  const sent = []; // [entity, its groups]: sent from a chat in them
  for (const e of entities ? entities.values() : []) {
    if (reqAssignable(e)) {
      const q = byKey.get(reqMemberKey(e.id));
      const status = e.quiet ? 'idle' : e.status;
      if (!q && e.sentIn && e.sentIn.group) {
        const by = entities.get(e.sentBy);
        const qs = sentGroupKeys(e.sentIn, (by && by.open && by.open.companionId) || e.delegatedById, items).map(groupOf).filter(Boolean);
        if (qs.length) sent.push([e, qs]);
        for (const x of qs) count(x, status, e.lastActivityAt);
      }
      if (!q) continue;
      byEntity.set(e.id, q);
      members.get(q.id).push(e.id);
      count(q, status, e.lastActivityAt);
    } else if (e && e.kind === 'companion') {
      const cid = e.open && e.open.companionId;
      if (cid) buddies.push([e, cid]);
      for (const c of Array.isArray(e.sideChats) ? e.sideChats : []) {
        if (!c) continue;
        const q = byKey.get(reqMemberKey(c.id));
        const qs = q ? [q] : c.group && cid ? laneGroupKeys(c.title, cid, items, c.inGroup).map(groupOf).filter(Boolean) : [];
        if (!qs.length) continue;
        if (q) byEntity.set(c.id, q);
        else laneGroups.set(c.id, qs);
        const mine = buddyReqs.get(e.id) || [];
        buddyReqs.set(e.id, mine.concat(qs.filter((x) => !mine.includes(x))));
        for (const x of qs) {
          if (q && !members.get(x.id).includes(e.id)) members.get(x.id).push(e.id);
          count(x, c.status, c.lastActivityAt);
        }
      }
    }
  }
  // Whom one was handed to is at it until they answered, or stuck in it. A conversation is one of its own, counted above.
  for (const q of reqs) {
    for (const h of (handouts && handouts.get(q.id)) || []) {
      if (h.endAt) seen(q, h.endAt);
      if (h.endAt || h.error || !h.companionId) continue;
      const [e] = buddies.find(([, cid]) => cid === h.companionId) || [];
      const lane = e && h.group && (e.sideChats || []).find((c) => c && c.group && laneGroupKeys(c.title, h.companionId, items, c.inGroup).includes(h.group.key));
      const { status } = (h.group ? lane : e) || {};
      count(q, status === 'awaiting' || status === 'error' ? status : 'running', h.at);
      if (!e) continue;
      if (!members.get(q.id).includes(e.id)) members.get(q.id).push(e.id);
      const mine = buddyReqs.get(e.id) || [];
      if (!mine.includes(q)) buddyReqs.set(e.id, mine.concat(q));
    }
  }
  // A group chat the owner has yet to accept is there as well once its conversations left the office.
  for (const id of records.keys()) groupOf(id.slice(GROUP_ID.length));
  const state = new Map();
  const turned = { review: [], resume: [] };
  let next = Infinity;
  /** How one stands: `at` when it began to wait as far as /kv says (0: it does not), `since` when what counts began. */
  const settle = (q, at, since) => {
    const c = counts.get(q.id);
    const when = last.get(q.id) || 0;
    let review = Boolean(at);
    if (c.running || c.awaiting || c.error) {
      // An agent hands one in before the answer it says so in is over: it goes on only when somebody is at it for longer than that.
      review = Boolean(at) && !q.auto && now < at + REST_MS;
      if (review) next = Math.min(next, at + REST_MS);
      else if (at) turned.resume.push(q.id);
    } else if (!at && (when > since || (q.auto && since))) {
      const from = when > since ? when + REST_MS : since + NO_WORD_MS;
      review = now >= from;
      if (review) turned.review.push(q.id);
      else next = Math.min(next, from);
    }
    state.set(q.id, review ? 'review' : 'open');
  };
  for (const q of reqs) settle(q, q.reviewAt || 0, q.since || q.createdAt || 0);
  for (const q of shown.values()) {
    const { doneAt = 0, reviewAt = 0, since = 0 } = records.get(q.id) || {};
    const c = counts.get(q.id);
    const when = last.get(q.id) || 0;
    if (doneAt >= when && doneAt && !c.running) q.doneAt = doneAt;
    else settle(q, reviewAt >= when ? reviewAt : 0, since);
  }
  const byName = (a, b) => a.name.localeCompare(b.name) || (a.key < b.key ? -1 : 1);
  const groupList = [...shown.values()].filter((q) => !q.doneAt).sort(byName);
  const past = [...shown.values()].filter((q) => q.doneAt).sort((a, b) => lastFirst(a, b) || byName(a, b));
  const places = new Map([...reqs, ...groupList, ...past].map((q, i) => [q, i]));
  const inOrder = (qs) => [...qs].sort((a, b) => places.get(a) - places.get(b));
  const buddyGroups = new Map();
  for (const [e, cid] of buddies) {
    for (const q of shown.values()) if (q.bots.includes(cid)) members.get(q.id).push(e.id);
    const its = groupList.filter((q) => q.bots.includes(cid));
    if (its.length) buddyGroups.set(e.id, its);
  }
  for (const [id, qs] of buddyReqs) {
    const its = qs.filter((q) => !q.doneAt);
    if (its.length) buddyReqs.set(id, inOrder(its));
    else buddyReqs.delete(id);
  }
  for (const [id, qs] of laneGroups) laneGroups.set(id, inOrder(qs));
  for (const [e, qs] of sent) {
    laneGroups.set(e.id, inOrder(qs));
    for (const q of qs) members.get(q.id).push(e.id);
  }
  return { list: reqs, groups: groupList, past, state, turn: turned, last, byEntity, laneGroups, buddyReqs, buddyGroups, members, counts, next };
}

/** The requirements to light while the pointer is on `id`, or the groups it was sent from; for a buddy the groups not done it is in as well. */
export function reqsAt(view, id) {
  if (!view || !id) return [];
  const own = view.byEntity.get(id);
  if (own) return [own];
  if (view.laneGroups.has(id)) return view.laneGroups.get(id);
  const mine = view.buddyReqs.get(id) || [];
  const also = (view.buddyGroups.get(id) || []).filter((q) => !mine.includes(q));
  return also.length ? mine.concat(also) : mine;
}

export function reqById(view, id) {
  if (!view || !id) return null;
  return [...view.list, ...view.groups, ...view.past].find((q) => q.id === id) || null;
}
