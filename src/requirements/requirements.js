// Requirements: the owner's own grouping of the conversations and tasks that work on one thing. Kept in /kv as
// `requirements`, a conversation or task named there by a short hash of its id, never by its id, title or folder. It is in
// one requirement in progress at most. A finished one keeps when (doneAt) and what was in it. A group chat that was put away
// by hand is in the list as well, { id: 'grp-…', members: [], doneAt }: the office makes its card by itself (requirementView).

import { hashStr } from '../shared/util.js';
import { GROUPS_MAX, laneGroupKeys, nameLine, sentGroupKeys } from './groups.js';

export const REQ_MAX = 20; // requirements in progress
export const REQ_DONE_MAX = 50; // finished ones kept: the most recently finished
export const REQ_NAME_MAX = 40; // characters of a name
export const REQ_MEMBERS_MAX = 50; // conversations and tasks in one: with REQ_MAX at most about 9 KB of /kv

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

/** A group chat is over when nothing of it has gone on for this long: as long as whoever is done wears a check mark (office/model.js countPeople). */
export const GROUP_REST_MS = 30 * 60000;

const REQ_KINDS = ['task', 'session']; // no buddy as such, nor a specialist, who goes with the desk they help

/** The key a conversation or task is kept under, by its id in the office. */
export const reqMemberKey = (entityId) => (hashStr(String(entityId)) >>> 0).toString(36);

const KEY = /^[0-9a-z]{1,7}$/;
const ID = /^[0-9a-z]{4,12}$/;

export const cleanReqName = (v) => nameLine(v, REQ_NAME_MAX);

/** The stored list, checked. A key in an earlier one in progress is dropped from a later one; finished ones keep theirs. */
export function validateRequirements(v) {
  if (!Array.isArray(v)) return [];
  const out = [];
  const ids = new Set();
  const taken = new Set();
  let open = 0;
  for (const item of v) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const doneAt = Number.isFinite(item.doneAt) && item.doneAt > 0 ? Math.floor(item.doneAt) : 0;
    if (isGroupId(item.id)) {
      if (!doneAt || ids.has(item.id)) continue;
      ids.add(item.id);
      out.push({ id: item.id, members: [], doneAt });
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
    const createdAt = Number.isFinite(item.createdAt) && item.createdAt > 0 ? Math.floor(item.createdAt) : 0;
    ids.add(id);
    const card = { id, name, color, members, createdAt };
    if (item.source === 'multica') {
      card.source = 'multica';
      if (typeof item.originKey === 'string' && KEY.test(item.originKey)) card.originKey = item.originKey;
    }
    if (doneAt) card.doneAt = doneAt;
    out.push(card);
  }
  return keepDone(out);
}

/** The requirements in progress, in their order. */
export const openReqs = (list) => (list || []).filter((q) => !q.doneAt);

const lastFirst = (a, b) => b.doneAt - a.doneAt;

/** The finished ones, the last finished first. */
export const doneReqs = (list) => (list || []).filter((q) => q.doneAt && !isGroupId(q.id)).sort(lastFirst);

/** REQ_DONE_MAX finished ones at most, and as many group chats put away as there can be: those from longest ago go. */
function keepDone(list) {
  const put = list.filter((q) => isGroupId(q.id)).sort(lastFirst);
  const keep = new Set([...doneReqs(list).slice(0, REQ_DONE_MAX), ...put.slice(0, GROUPS_MAX)]);
  return list.every((q) => !q.doneAt || keep.has(q)) ? list : list.filter((q) => !q.doneAt || keep.has(q));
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

/**
 * One change to the list, as the page makes it and as it is merged into what is stored, so that two pages' changes both
 * land. Returns a new list, or the same one when nothing changes (the requirement is gone, the list full, …).
 *  { kind: 'add', id, name, color?, now?, members? }  members: ids in the office. With `onlyUnassigned` not when one of them
 *                                                     is in a requirement by then; `source` 'multica' and `originKey`: from
 *                                                     a link of the board
 *  { kind: 'rename', id, name }, { kind: 'color', id, color }, { kind: 'remove', id }
 *  { kind: 'assign', entityId, id }                   out of any other; id null: in none
 *  { kind: 'members', id, want, listed }              of those `listed` it has `want`; others, gone from the office, stay
 *  { kind: 'finish', id, now? }                       a group chat (its id in the view) as well
 *  { kind: 'reopen', id, before? }                    before that one in progress, or last; without what is in another by now
 */
export function applyReqOp(list, op) {
  const cur = list || [];
  if (!op || typeof op !== 'object') return cur;
  const at = cur.findIndex((q) => q.id === op.id);
  const open = (q) => Boolean(q) && !q.doneAt;
  const keysOf = (ids) => [...new Set((ids || []).map(reqMemberKey))];
  const without = (keys) => cur.map((q) => (open(q) && q.members.some((k) => keys.includes(k)) ? { ...q, members: q.members.filter((k) => !keys.includes(k)) } : q));
  switch (op.kind) {
    case 'add': {
      const name = cleanReqName(op.name);
      if (!name || at >= 0 || openReqs(cur).length >= REQ_MAX || typeof op.id !== 'string' || !ID.test(op.id)) return cur;
      const keys = keysOf(op.members).slice(0, REQ_MEMBERS_MAX);
      if (op.onlyUnassigned && cur.some((q) => open(q) && keys.some((k) => q.members.includes(k)))) return cur;
      const color = REQ_COLORS.includes(op.color) ? op.color : nextReqColor(cur);
      const card = { id: op.id, name, color, members: keys, createdAt: Number.isFinite(op.now) ? Math.floor(op.now) : Date.now() };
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
      return without([key]).map((q) => (q.id === op.id ? { ...q, members: [...q.members, key] } : q));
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
      return cur.map((q) => (q.id === op.id ? { ...q, members: next } : open(q) && moved.some((k) => q.members.includes(k)) ? { ...q, members: q.members.filter((k) => !moved.includes(k)) } : q));
    }
    case 'finish': {
      const doneAt = Number.isFinite(op.now) && op.now > 0 ? Math.floor(op.now) : Date.now();
      if (isGroupId(op.id)) return at >= 0 && cur[at].doneAt >= doneAt ? cur : keepDone([...cur.filter((q) => q.id !== op.id), { id: op.id, members: [], doneAt }]);
      if (!open(cur[at])) return cur;
      return keepDone(cur.map((q, i) => (i === at ? { ...q, doneAt } : q)));
    }
    case 'reopen': {
      if (at >= 0 && isGroupId(op.id)) return cur.filter((_, i) => i !== at);
      if (at < 0 || open(cur[at]) || openReqs(cur).length >= REQ_MAX) return cur;
      const taken = new Set(openReqs(cur).flatMap((q) => q.members));
      const { doneAt: _finished, ...was } = cur[at];
      const back = { ...was, members: was.members.filter((k) => !taken.has(k)) };
      const rest = cur.filter((_, i) => i !== at);
      const to = rest.findIndex((q) => q.id === op.before && open(q));
      return to < 0 ? [...rest, back] : [...rest.slice(0, to), back, ...rest.slice(to)];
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
 * The requirements in progress over the office as it is now: which task or conversation is in which, and who to light for
 * each. A buddy's chat in a group that is in none goes with its group (`groups`: validateGroups), which is then shown as one
 * more made by itself ({ id 'grp-…', auto: true, name, color, colleagues, last }) and lights every buddy of it in the office. So
 * does what was sent from such a chat, by a buddy or by the group itself (sentIn: office/sentwork.js), wherever the chat itself is.
 * A group chat is finished by itself: GROUP_REST_MS after the last thing in it, unless something there runs, waits or failed; or
 * at once when it was put away by hand, until something new happens in it. `doneAt` says since when, `byHand` that only that keeps it so.
 *  list         the owner's, in their order
 *  groups       the group chats in progress, by name
 *  past         and the finished ones, the last first
 *  byEntity     a task, a conversation or a buddy's chat (ids) → its requirement
 *  laneGroups   a buddy's chat, or a task or conversation sent from one → the groups it goes with, those in progress first
 *  buddyReqs    a buddy → the requirements, then the groups in progress, of its chats
 *  buddyGroups  a buddy → the groups in progress it is in, with a chat in them now or not
 *  members      a requirement or group → who to light, in office order; of a group its buddies first
 *  counts       a requirement or group → { running, awaiting, error, done, idle, total } of what is in it here
 *  next         when the next group chat is finished if nothing happens until then (ms; Infinity for none)
 */
export function requirementView(list, entities, groups = null, now = Date.now()) {
  const reqs = openReqs(list);
  const items = groups && Array.isArray(groups.items) ? groups.items : [];
  const byKey = new Map();
  for (const q of reqs) for (const k of q.members) byKey.set(k, q);
  const byEntity = new Map();
  const laneGroups = new Map();
  const buddyReqs = new Map();
  const members = new Map(reqs.map((q) => [q.id, []]));
  const counts = new Map();
  const zero = () => ({ running: 0, awaiting: 0, error: 0, done: 0, idle: 0, total: 0 });
  for (const q of reqs) counts.set(q.id, zero());
  const count = (q, status, at) => {
    const c = counts.get(q.id);
    const k = status === 'running' || status === 'awaiting' || status === 'error' || status === 'done' ? status : 'idle';
    c[k]++;
    c.total++;
    if (q.auto && at > q.last) q.last = at;
  };
  const shown = new Map();
  const groupOf = (key) => {
    if (shown.has(key)) return shown.get(key);
    const g = items.find((x) => x.key === key);
    if (!g) return null;
    const q = { id: GROUP_ID + g.key, auto: true, key: g.key, name: g.name, color: GROUP_COLOR, colleagues: g.colleagues, bots: g.bots, last: 0, doneAt: 0, byHand: false };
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
      count(q, status);
    } else if (e && e.kind === 'companion') {
      const cid = e.open && e.open.companionId;
      if (cid) buddies.push([e, cid]);
      for (const c of Array.isArray(e.sideChats) ? e.sideChats : []) {
        if (!c) continue;
        const q = byKey.get(reqMemberKey(c.id));
        const qs = q ? [q] : c.group && cid ? laneGroupKeys(c.title, cid, items).map(groupOf).filter(Boolean) : [];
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
  let next = Infinity;
  for (const q of shown.values()) {
    const c = counts.get(q.id);
    const over = q.last + GROUP_REST_MS;
    const rests = q.last > 0 && !c.running && !c.awaiting && !c.error;
    const put = (list || []).find((x) => x.id === q.id);
    if (rests && now >= over) q.doneAt = q.last;
    else {
      if (rests) next = Math.min(next, over);
      if (put && put.doneAt >= q.last && !c.running) Object.assign(q, { doneAt: put.doneAt, byHand: true });
    }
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
  return { list: reqs, groups: groupList, past, byEntity, laneGroups, buddyReqs, buddyGroups, members, counts, next };
}

/** The requirements to light while the pointer is on `id`, or the groups it was sent from; for a buddy the groups in progress it is in as well. */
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
