// Requirements: what the owner wants done, with the conversations and tasks that work on it. Kept in /kv as `requirements`, a
// conversation or task named there by a short hash of its id, never by its id, title or folder; what is to be done and whom it was
// handed to is in a file of its own (requirements/handouts.js). A conversation is in one requirement that is not done at most.
//
// One is in progress until its work is over; then it waits for the owner (`reviewAt`), who alone accepts it (`doneAt`). Work that
// goes on takes it back by itself. The office sorts what goes on in the group chats by itself (requirementView): every conversation there
// is a piece of work that stands for itself like a requirement, and its group chat is what it is sorted under. Only what the owner said of
// the pieces of a group, or has yet to say, is in the list: { id: 'grp-…', members: [], pieces: { key of a conversation → { doneAt },
// { reviewAt } or, asked to go on, { since } } }; with a `doneAt` of its own whatever else was over by then is done as well.

import { hashStr, isObj } from '../shared/util.js';
import { GROUPS_MAX, laneGroupKeys, nameLine, sentGroupKeys, titleGroupKey } from './groups.js';

export const REQ_MAX = 20; // requirements not done: in progress, or waiting to be accepted
export const REQ_DONE_MAX = 50; // done ones kept: the most recently accepted
export const REQ_NAME_MAX = 40; // characters of a name
export const REQ_MEMBERS_MAX = 50; // conversations and tasks in one: with REQ_MAX at most about 9 KB of /kv
const REQ_OUT_MAX = 20; // of those taken out of one, the latest are remembered
export const PIECES_MAX = 240; // conversations of group chats that something is kept of, all groups together: about 8 KB of /kv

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
const PIECE_ID = /^(grp-(g[0-9a-z]{1,7}))\/([0-9a-z]{1,7})$/; // of a piece of work: that of its group chat, and the key of its conversation
/** What a piece of work in a group chat is, by its id: { card (the id of the group chat), group (its key), key }; null for a requirement's. */
export function pieceOf(id) {
  const [, card, group, key] = (typeof id === 'string' && PIECE_ID.exec(id)) || [];
  return card ? { card, group, key } : null;
}

/** Work is over when nothing of it has gone on for this long: a talk with a step in between does not send its card back and forth. */
export const REST_MS = 2 * 60000;
/** A piece of a group chat's that was to go on waits for the owner again when nobody has said a word in it by then. */
export const NO_WORD_MS = 10 * 60000;
const BUSY = ['running', 'awaiting', 'error']; // somebody is at it, waits for the owner, or failed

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
    if (!isObj(item)) continue;
    const doneAt = time(item.doneAt);
    const reviewAt = doneAt ? 0 : time(item.reviewAt);
    if (isGroupId(item.id)) {
      const pieces = Object.entries(isObj(item.pieces) ? item.pieces : {}).map(([k, x]) => [k, KEY.test(k) && saidOf(x)]).filter(([, x]) => x);
      const record = ids.has(item.id) ? null : groupRecord(item.id, doneAt, Object.fromEntries(pieces));
      if (record) out.push(record);
      ids.add(item.id);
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

/** What is kept of a piece: the one that counts of { doneAt }, { reviewAt } and { since }, or null. */
function saidOf(x) {
  const k = isObj(x) && ['doneAt', 'reviewAt', 'since'].find((name) => time(x[name]));
  return k ? { [k]: time(x[k]) } : null;
}

/** The record of a group chat; null when there is nothing to keep. */
const groupRecord = (id, doneAt, pieces) => (doneAt || Object.keys(pieces).length ? { id, members: [], ...(doneAt ? { doneAt } : {}), ...(Object.keys(pieces).length ? { pieces } : {}) } : null);

/** The owner's requirements that are not done, in their order: in progress, or waiting to be accepted. */
export const openReqs = (list) => (list || []).filter((q) => !q.doneAt && !isGroupId(q.id));

const saidLast = (q) => q.doneAt || q.reviewAt || q.since || 0;
const lastFirst = (a, b) => saidLast(b) - saidLast(a);

/** The done ones, the last accepted first. */
export const doneReqs = (list) => (list || []).filter((q) => q.doneAt && !isGroupId(q.id)).sort(lastFirst);

/** REQ_DONE_MAX done ones at most, and as many records of group chats as there can be groups: those from longest ago go. */
function keepDone(list) {
  const last = (q) => Math.max(q.doneAt || 0, ...Object.values(q.pieces || {}).map(saidLast));
  const groups = list.filter((q) => isGroupId(q.id)).sort((a, b) => last(b) - last(a));
  const keep = new Set([...openReqs(list), ...doneReqs(list).slice(0, REQ_DONE_MAX), ...groups.slice(0, GROUPS_MAX)]);
  return fewer(keep.size === list.length ? list : list.filter((q) => keep.has(q)));
}

/**
 * PIECES_MAX of the pieces at most, and those accepted longest ago go first: in their place comes a time for their group, what was over by then is
 * done. One that waits, or was asked to go on, goes only when there is nothing else.
 */
function fewer(list) {
  const all = list.flatMap((q) => Object.entries(q.pieces || {}).map(([key, x]) => ({ q, key, x })));
  if (all.length <= PIECES_MAX) return list;
  const gone = all.sort((a, b) => !a.x.doneAt - !b.x.doneAt || saidLast(a.x) - saidLast(b.x)).slice(0, all.length - PIECES_MAX);
  return list.map((q) => {
    const mine = gone.filter((g) => g.q === q);
    if (!mine.length) return q;
    const keys = mine.map((g) => g.key);
    return groupRecord(q.id, Math.max(q.doneAt || 0, ...mine.map((g) => g.x.doneAt || 0)), Object.fromEntries(Object.entries(q.pieces).filter(([k]) => !keys.includes(k))));
  }).filter(Boolean);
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
 * The state of several at once: `own(q)`, and of a group chat's piece `piece(x)` with what is kept of it, say which times one gets, null for
 * none to change. A piece with no times left is not kept. The same list when nothing changes.
 */
function turn(list, ids, own, piece) {
  let out = list;
  for (const id of new Set(Array.isArray(ids) ? ids : [])) {
    const p = pieceOf(id);
    const q = out.find((x) => x.id === (p ? p.card : id));
    if (p) {
      const { [p.key]: was, ...rest } = q?.pieces || {};
      const times = piece(was || {});
      if (!times || !(was || saidLast(times))) continue;
      const record = groupRecord(p.card, q?.doneAt || 0, saidLast(times) ? { ...rest, [p.key]: times } : rest);
      out = [...out.filter((x) => x !== q), ...(record ? [record] : [])];
    } else if (q && !isGroupId(id)) {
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
 *  { kind: 'unaccept', was: [{ id, reviewAt }] }      taken back at once: as they were, waiting since then or (0) as things stand
 *  { kind: 'again', id, now, members? }               there is more to do, on one waiting or done as well: from `now` on its work
 *                                                     counts anew, `members` with it; without what is in another by now
 * The five from 'review' on are said of the pieces of the group chats as well, by the ids that the view has for them.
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
      return turn(cur, op.ids, (q) => (q.doneAt || q.reviewAt ? null : { reviewAt: now }), (x) => (Math.max(x.doneAt || 0, x.reviewAt || 0) >= now ? null : { reviewAt: now }));
    case 'resume':
      return turn(cur, op.ids, (q) => (q.reviewAt ? { reviewAt: 0 } : null), (x) => (x.reviewAt ? {} : null));
    case 'accept':
      return turn(cur, op.ids, (q) => (q.doneAt ? null : { doneAt: now, reviewAt: 0 }), (x) => (x.doneAt >= now ? null : { doneAt: now }));
    case 'unaccept': {
      const was = (Array.isArray(op.was) ? op.was : []).filter(isObj);
      return was.reduce((out, { id, reviewAt }) => turn(out, [id], (q) => (q.doneAt ? { doneAt: 0, reviewAt: time(reviewAt) } : null), () => (time(reviewAt) ? { reviewAt: time(reviewAt) } : {})), cur);
    }
    case 'again': {
      if (pieceOf(op.id)) return turn(cur, [op.id], null, () => ({ since: now }));
      if (at < 0 || isGroupId(op.id) || (cur[at].doneAt && openReqs(cur).length >= REQ_MAX)) return cur;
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

// One saved conversation can occur under several former guesses. Project
// those records onto its verified room without rewriting any acceptance times
// or losing the note used to open a conversation that has left the office.
function groupRecords(list, work, items, notes) {
  const live = new Map();
  for (const [id, rows] of work) for (const row of rows) {
    if (row.verified) live.set(row.key, id);
  }
  const records = new Map(), saved = new Map(), routes = new Map();
  const names = new Map(items.map(g => [GROUP_ID + g.key, g.name]));
  for (const q of list || []) {
    if (!isGroupId(q.id)) continue;
    if (q.doneAt) records.set(q.id, { doneAt: q.doneAt, pieces: {} });
    for (const [key, times] of Object.entries(q.pieces || {})) {
      const id = q.id + '/' + key;
      const note = notes?.get(id);
      if (!saved.has(key)) saved.set(key, []);
      saved.get(key).push({ card: q.id, id, times, note });
    }
  }
  for (const [key, copies] of saved) {
    const verified = copies.find(x => x.note?.thread) || copies.find(x => x.note?.roomKey);
    const original = copies.find(x => names.has(x.card) && x.card !== GROUP_ID + titleGroupKey(names.get(x.card)));
    const card = live.get(key) || (verified && GROUP_ID + verified.note.roomKey) || (original || copies[0]).card;
    const local = copies.find(x => x.card === card);
    // Explicit acceptance/continuation beats an automatic review from a
    // guessed group. Newer activity is checked separately by accepted().
    const chosen = copies.filter(x => x === local || x.times.doneAt || x.times.since)
      .sort((a, b) => saidLast(b.times) - saidLast(a.times))[0] || copies[0];
    if (!records.has(card)) records.set(card, { pieces: {} });
    records.get(card).pieces[key] = chosen.times;
    const source = local?.note?.thread ? local : verified || (local?.note && local) || copies.find(x => x.note);
    if (source) routes.set(card + '/' + key, source);
  }
  return { records, routes };
}

/**
 * The requirements that are not done over the office as it is now: which task or conversation is in which, how each stands, and who
 * to light for each. A buddy's chat in a group that is in none goes with its group (`groups`: validateGroups), which is then shown as
 * one more made by itself ({ id 'grp-…', auto: true, name, color, colleagues, last }) and lights every buddy of it in the office. So
 * does what was sent from such a chat, by a buddy or by the group itself (sentIn: office/sentwork.js), wherever the chat itself is.
 * Whom one was handed to (`handouts`: requirement id → what requirements/handouts.js tells the pages of it) is at it until they answered.
 *
 * One is in progress, or waits to be accepted: from REST_MS after the last thing in it, unless something there runs, waits or
 * failed, and until something new happens. What was over before the owner made it, or took it up again (`since`), does not count.
 * In a group chat that is so for each of its conversations (`pieces`), and one that was accepted is done until something new happens in it.
 * A buddy's chat that sent out what is done there is no piece of its own beside that, unless somebody is at it or it went on since.
 *  list         the owner's, in their order
 *  groups       the group chats with something that is not done, by name
 *  past         those where all is done, the last first
 *  pieces       a group → [{ id (for the ops), entity (its conversation or a buddy's chat; '' for one the office does not have any more),
 *               state 'open' | 'review' | 'done', at (when something last went on in it), doneAt }], in office order
 *  state        a requirement → 'open' | 'review'; a group that is not done: 'open' while any piece is
 *  turn         what /kv does not say yet: { review: [ids], resume: [ids] }, for the ops of these names. A buddy's chat is not kept as
 *               waiting: what was only said in the group is off the list once it leaves the office
 *  last         a requirement or group → when something last went on in it (ms)
 *  byEntity     a task, a conversation or a buddy's chat (ids) → its requirement
 *  laneGroups   a buddy's chat, or a task or conversation sent from one → the groups it goes with, those not done first
 *  buddyReqs    a buddy → the requirements, then the groups that are not done, of its chats and of what was handed to it
 *  buddyGroups  a buddy → the groups not done it is in, with a chat in them now or not
 *  members      a requirement or group → who to light, in office order; of a group its buddies first
 *  counts       a requirement or group → { running, awaiting, error, done, idle, total } of what is in it here
 *  next         when the next one begins to wait if nothing happens until then (ms; Infinity for none)
 */
export function requirementView(list, entities, groups = null, now = Date.now(), handouts = null, notes = null) {
  const reqs = openReqs(list);
  const items = groups && Array.isArray(groups.items) ? groups.items : [];
  // Reuse a verified origin while the host is still resolving the lane. A
  // freshly identified sender always takes precedence over a previous one.
  const savedRooms = new Map();
  for (const note of notes?.values() || []) {
    if (note.roomKey && (note.thread || !savedRooms.has(note.entity))) savedRooms.set(note.entity, { key: note.roomKey });
  }
  const roomFor = (entity, from) => from?.key ? from : savedRooms.get(entity) || from;
  const byKey = new Map();
  for (const q of reqs) for (const k of q.members) byKey.set(k, q);
  // What the conversations of a requirement had done when that was accepted was accepted with it, also where a group chat sent them out.
  const doneWith = new Map();
  for (const q of doneReqs(list)) for (const k of q.members) doneWith.set(k, Math.max(doneWith.get(k) || 0, q.doneAt));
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
    work.set(q.id, []);
    return q;
  };
  const work = new Map(); // a group → what goes on in it: { entity, key, status, at, lane (a buddy's chat) }
  const sentOut = new Map(); // a buddy's chat in a group → what it sent out: the same, wherever that is sorted now
  const buddies = []; // [entity, its companion id], for the groups' members below
  const sent = []; // [entity, its groups]: sent from a chat in them
  for (const e of entities ? entities.values() : []) {
    if (reqAssignable(e)) {
      const key = reqMemberKey(e.id);
      const q = byKey.get(key);
      const status = e.quiet ? 'idle' : e.status;
      const room = e.sentIn?.group && roomFor(e.id, e.sentIn);
      const it = { entity: e.id, key, status, at: e.lastActivityAt || 0, lane: false,
        verified: Boolean(room?.key), thread: room?.thread, topic: e.sentIn?.id?.startsWith('session:') ? e.sentIn.title : e.title };
      if (e.sentIn && e.sentIn.group) sentOut.set(e.sentIn.id, (sentOut.get(e.sentIn.id) || []).concat(it));
      if (!q && e.sentIn && e.sentIn.group) {
        const by = entities.get(e.sentBy);
        const qs = sentGroupKeys(room, (by && by.open && by.open.companionId) || e.delegatedById, items).map(groupOf).filter(Boolean);
        if (qs.length) sent.push([e, qs]);
        for (const x of qs) {
          count(x, status, e.lastActivityAt);
          work.get(x.id).push(it);
        }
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
        const key = reqMemberKey(c.id);
        const q = byKey.get(key);
        const room = roomFor(c.id, c.inGroup);
        const qs = q ? [q] : c.group && cid ? laneGroupKeys(c.title, cid, items, room).map(groupOf).filter(Boolean) : [];
        if (!qs.length) continue;
        if (q) byEntity.set(c.id, q);
        else laneGroups.set(c.id, qs);
        const mine = buddyReqs.get(e.id) || [];
        buddyReqs.set(e.id, mine.concat(qs.filter((x) => !mine.includes(x))));
        for (const x of qs) {
          if (q && !members.get(x.id).includes(e.id)) members.get(x.id).push(e.id);
          if (!q) work.get(x.id).push({ entity: c.id, key, status: c.status, at: c.lastActivityAt || 0, lane: true, verified: Boolean(room?.key), thread: room?.thread, topic: c.title });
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
  // One of which something is kept is there as well once its conversations left the office.
  const { records, routes } = groupRecords(list, work, items, notes);
  for (const id of records.keys()) groupOf(id.slice(GROUP_ID.length));
  const state = new Map();
  const turned = { review: [], resume: [] };
  let next = Infinity;
  /**
   * How one stands. `busy`: somebody is at it, waits for the owner or failed; `when`: the last thing in it; `at`: when it began to wait as far as
   * /kv says (0: it does not), `since` when what counts began. `piece`: of a group chat; `keep`: /kv is to say when it waits.
   */
  const stands = (id, { busy, when, at = 0, since = 0, piece = false, keep = true }) => {
    let review = at > 0;
    if (busy) {
      // An agent hands one in before the answer it says so in is over: it goes on only when somebody is at it for longer than that.
      review = review && !piece && now < at + REST_MS;
      if (review) next = Math.min(next, at + REST_MS);
      else if (at) turned.resume.push(id);
    } else if (!at && (when > since || (piece && since))) {
      const from = when > since ? when + REST_MS : since + NO_WORD_MS;
      review = now >= from;
      if (!review) next = Math.min(next, from);
      else if (keep) turned.review.push(id);
    }
    return review ? 'review' : 'open';
  };
  for (const q of reqs) {
    const c = counts.get(q.id);
    state.set(q.id, stands(q.id, { busy: BUSY.some((k) => c[k]), when: last.get(q.id) || 0, at: q.reviewAt, since: q.since || q.createdAt }));
  }
  const pieces = new Map();
  for (const q of shown.values()) {
    const { doneAt: all = 0, pieces: kept = {} } = records.get(q.id) || {};
    /** When it was accepted, by itself or with a requirement it was in; 0 when it was not, or something went on in it since. */
    const accepted = ({ key, status, at }) => {
      const then = Math.max((kept[key] ? kept[key].doneAt : all) || 0, doneWith.get(key) || 0);
      return status !== 'running' && !byKey.has(key) && then >= at ? then : 0;
    };
    // What a buddy's chat sent out stands for it, but for what was said there after all of that was accepted; and nothing does while somebody
    // is at it, or once the owner said something of the chat itself.
    const alone = ({ entity, key, status, at }) => BUSY.includes(status) || saidLast(kept[key] || {}) >= Math.max(1, at) ||
      (sentOut.get(entity) || []).every((x) => accepted(x) && accepted(x) < at);
    const its = work.get(q.id);
    const list = its.filter((p) => (!p.lane || alone(p)) && !(accepted(p) && doneWith.get(p.key) >= p.at)).map((p) => {
      const { reviewAt = 0, since = 0 } = kept[p.key] || {};
      const id = `${q.id}/${p.key}`;
      const doneAt = accepted(p);
      const prior = routes.get(id)?.note;
      const thread = p.thread || (prior?.roomKey === q.key && prior.thread);
      const topic = nameLine(p.thread ? p.topic : prior?.topic, 48);
      return { id, entity: p.entity, at: p.at, ...(thread ? { thread, topic, status: p.status } : {}), doneAt, state: doneAt ? 'done' : stands(id, { busy: BUSY.includes(p.status), when: p.at, at: reviewAt >= p.at ? reviewAt : 0, since, piece: true, keep: !p.lane }) };
    });
    for (const [key, x] of Object.entries(kept)) {
      if (its.some((p) => p.key === key) || byKey.has(key) || doneWith.get(key) >= saidLast(x)) continue;
      const id = `${q.id}/${key}`;
      const source = routes.get(id);
      const { thread, topic } = source?.note || {};
      list.push({ id, entity: '', at: 0, ...(source && source.id !== id ? { noteId: source.id } : {}),
        ...(thread ? { thread, topic } : {}), doneAt: x.doneAt || 0, state: x.doneAt ? 'done' : stands(id, { busy: false, when: 0, at: x.reviewAt, since: x.since, piece: true }) });
    }
    pieces.set(q.id, list);
    if (list.some((p) => p.state !== 'done')) state.set(q.id, list.some((p) => p.state === 'open') ? 'open' : 'review');
    else q.doneAt = Math.max(0, ...list.map((p) => p.doneAt));
  }
  const byName = (a, b) => a.name.localeCompare(b.name) || (a.key < b.key ? -1 : 1);
  const groupList = [...shown.values()].filter((q) => state.has(q.id)).sort(byName);
  const past = [...shown.values()].filter((q) => q.doneAt).sort((a, b) => lastFirst(a, b) || byName(a, b));
  const places = new Map([...new Set([...reqs, ...groupList, ...past, ...shown.values()])].map((q, i) => [q, i]));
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
  return { list: reqs, groups: groupList, past, pieces, state, turn: turned, last, byEntity, laneGroups, buddyReqs, buddyGroups, members, counts, next };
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
