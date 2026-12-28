// Group chats of Cindy's the owner is in, as the office sees them: which of the owner's buddies are in each and how many
// other people, never a message. The logic page reads them and hands them on in the snapshot (`groups`), in memory only.
// A buddy's conversation in one says itself which it is in ({ key, name }: host/senders.js), by the group's id. Its title is that of
// the thread, or only the group's name with an older Cindy: the group is guessed from it where nothing better is known.

import { hashStr } from '../shared/util.js';

export const GROUPS_MAX = 40; // groups looked at, the most recently active first
export const GROUP_NAME_MAX = 40; // characters of a name
export const GROUP_BOTS_MAX = 50; // buddies kept for one group

/** The key a group goes by in the pages, which do not get its id. */
export const groupKey = (groupId) => 'g' + (hashStr(String(groupId)) >>> 0).toString(36);

// A thread belongs to one group. Only a short, group-scoped reference is
// sent to the views, never the root message ID or the text of the request.
export const threadKey = (group, root) => 't' + (hashStr(JSON.stringify([group, root])) >>> 0).toString(36);

const KEY = /^g[0-9a-z]{1,7}$/;
const ID_MAX = 80; // a buddy's id, as companions.list gives it
const CONTROL = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g;

/** A name as shown and kept: one line, trimmed, at most `max` characters; '' when nothing is left. */
export function nameLine(v, max) {
  if (typeof v !== 'string') return '';
  const one = v.replace(CONTROL, ' ').replace(/\s+/g, ' ').trim();
  return [...one].slice(0, max).join('').trim();
}

export const cleanGroupName = (v) => nameLine(v, GROUP_NAME_MAX);

const botId = (v) => (typeof v === 'string' && v.length > 0 && v.length <= ID_MAX ? v : null);

/**
 * One group as the pages get it, from get_group's answer: `bots` the owner's buddies in it (the members with a bot_id),
 * `colleagues` how many other people. Null when none of the owner's buddies is in it.
 */
export function groupFromDetail(d) {
  if (!d || typeof d !== 'object' || Array.isArray(d)) return null;
  const id = typeof d.group_id === 'string' && d.group_id ? d.group_id : null;
  const name = cleanGroupName(d.name);
  if (!id || !name) return null;
  const bots = [];
  let colleagues = 0;
  for (const m of Array.isArray(d.members) ? d.members : []) {
    if (!m || typeof m !== 'object') continue;
    const b = botId(m.bot_id);
    if (b) {
      if (!bots.includes(b) && bots.length < GROUP_BOTS_MAX) bots.push(b);
    } else if (m.kind === 'human' && m.is_self !== true) {
      colleagues++;
    }
  }
  return bots.length ? { key: groupKey(id), name, bots, colleagues } : null;
}

/**
 * The snapshot's `groups` with those that work came from though none of the owner's buddies is known to be in them (`asked`: group key →
 * its name): the name is all that is known of one.
 */
export function withAsked(part, asked) {
  const items = part.items.slice();
  for (const [key, name] of asked) {
    if (items.length < GROUPS_MAX && !items.some(g => g.key === key)) items.push({ key, name, bots: [], colleagues: 0, asked: true });
  }
  return items.length > part.items.length ? { state: 'ok', items } : part;
}

/** For the requirements: also those that only what is kept of their pieces tells of (`pieces`: piece id → requirements/book.js pieceNote's). */
export function withPieces(part, pieces) {
  const items = part?.items || [];
  const more = new Map([...(pieces || [])].map(([id, x]) => [x.roomKey || id.slice(4, id.indexOf('/')), x.group]));
  for (const g of items) more.delete(g.key);
  return more.size ? { ...part, items: items.concat([...more].map(([key, name]) => ({ key, name, bots: [], colleagues: 0 }))) } : part;
}

/**
 * The snapshot's `groups` as a page takes it: { state, items }. state 'ok', 'unavailable' (this Cindy cannot read group
 * chats for the plugin, or not now) or 'unknown' (not looked at: no buddy has been in a group lately).
 */
export function validateGroups(v) {
  const state = v && typeof v === 'object' && ['ok', 'unavailable', 'unknown'].includes(v.state) ? v.state : 'unknown';
  const items = [];
  const keys = new Set();
  for (const g of state === 'ok' && Array.isArray(v.items) ? v.items : []) {
    if (items.length >= GROUPS_MAX) break;
    if (!g || typeof g !== 'object' || typeof g.key !== 'string' || !KEY.test(g.key) || keys.has(g.key)) continue;
    const name = cleanGroupName(g.name);
    const bots = [...new Set((Array.isArray(g.bots) ? g.bots : []).map(botId).filter(Boolean))].slice(0, GROUP_BOTS_MAX);
    if (!name || (!bots.length && g.asked !== true)) continue;
    const colleagues = Number.isFinite(g.colleagues) && g.colleagues > 0 ? Math.min(9999, Math.floor(g.colleagues)) : 0;
    keys.add(g.key);
    items.push({ key: g.key, name, bots, colleagues });
  }
  return { state, items };
}

// Synthetic keys used by earlier builds for conversation titles. A current
// group ID takes precedence over these, even if the display names differ.
export const titleGroupKey = name => groupKey('name:' + fold(name));

const fold = (s) => String(s || '').toLowerCase().replace(/\s+/g, ' ').trim();

// How Cindy titles a conversation in a group chat: 「群聊·<who> · <what>」 or "Group chat·<who> · <what>".
const LANE_TITLE = /^(?:群聊|Group(?:[^·]*[^·\s])?)·\S.*? ·\s+(?=\S)/;

/**
 * A conversation in a group chat as the office calls it: by what it is about, before Cindy 0.1.202 the name of the group. Any other title, an older
 * one's too, stays as it is.
 */
export const laneTitle = (title) => (typeof title === 'string' ? title.replace(LANE_TITLE, '') : '');

/**
 * The group chats as the buddies' chats in them tell (`chats`: [{ companionId, title, at, group: the one it is in, or null }]), for a
 * Cindy that does not say which there are: one for each group, and for each name among the titles of those that do not say; the most
 * recently active GROUPS_MAX. Who else is in one is not known. In the order of their keys, so that the list only changes with what is
 * in it.
 */
export function groupsFromChats(chats) {
  const byKey = new Map();
  const byName = new Map();
  // Those that say it first: a title then goes with the group of that name.
  for (const c of chats.slice().sort((a, b) => Number(Boolean(b.group)) - Number(Boolean(a.group)) || b.at - a.at)) {
    const name = cleanGroupName(c.group ? c.group.name : laneTitle(c.title));
    const bot = botId(c.companionId);
    if (!name || !bot) continue;
    let g = c.group ? byKey.get(c.group.key) : byName.get(fold(name));
    if (!c.group && g === null) continue; // two rooms with that name
    if (!g && byKey.size >= GROUPS_MAX) continue;
    if (!g) {
      g = { key: c.group ? c.group.key : titleGroupKey(name), name, bots: [], colleagues: 0 };
      byKey.set(g.key, g);
      byName.set(fold(name), byName.has(fold(name)) ? null : g);
    }
    if (!g.bots.includes(bot) && g.bots.length < GROUP_BOTS_MAX) g.bots.push(bot);
  }
  for (const g of byKey.values()) g.bots.sort();
  return [...byKey.values()].sort((a, b) => (a.key < b.key ? -1 : 1));
}

/** The group Cindy named with a message or a conversation, by its key; undefined when it is in no list. */
const groupNamed = ({ key }, items) => items.find(g => g.key === key);

/**
 * The keys of the groups a buddy's conversation in a group may belong to: the one it says it is in (`own`: { key, name }). Of one that
 * does not say the buddy's only one; of several the one it is named after, or those whose name its title has (the longer when one name
 * is inside another); otherwise leave the source unresolved.
 */
export function laneGroupKeys(title, buddyId, items, own = null) {
  if (own?.pending) return [];
  if (own) return [groupNamed(own, items || [])].filter(Boolean).map((g) => g.key);
  const mine = (items || []).filter((g) => g.bots.includes(buddyId));
  if (mine.length < 2) return mine.map((g) => g.key);
  const named = fold(cleanGroupName(laneTitle(title)));
  const exact = mine.filter((g) => fold(g.name) === named);
  if (exact.length) return exact.length === 1 ? [exact[0].key] : [];
  const t = fold(title);
  const hit = mine.filter((g) => [...g.name].length >= 2 && t.includes(fold(g.name)));
  const best = hit.filter((g) => !hit.some((o) => o !== g && fold(o.name).length > fold(g.name).length && fold(o.name).includes(fold(g.name))));
  return best.length === 1 ? [best[0].key] : [];
}

/** The keys of the groups that work belongs to by the chat it was sent from (office/sentwork.js sentIn): the one Cindy named, or as laneGroupKeys has it. */
export function sentGroupKeys(sentIn, buddyId, items) {
  if (sentIn.pending) return [];
  if (!sentIn.key) return laneGroupKeys(sentIn.title, buddyId, items);
  const g = groupNamed(sentIn, items || []);
  return g ? [g.key] : [];
}

/** What the group is called that work was sent from. */
export function sentGroupName(sentIn, buddyId, items) {
  if (!sentIn.key) return laneName(sentIn.title, buddyId, items);
  return groupNamed(sentIn, items || [])?.name || sentIn.name || sentIn.title;
}

/** What the group a buddy's conversation is in is called: the one it goes with, or else as the title has it. */
export function laneName(title, buddyId, items) {
  const keys = laneGroupKeys(title, buddyId, items);
  const g = keys.length === 1 && items.find((x) => x.key === keys[0]);
  return g ? g.name : laneTitle(title);
}
