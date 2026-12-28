// Work that was sent out: by a buddy from one of their conversations, by a task or conversation that handed something on, or
// by a group chat itself (its own Cindy works in a task). Every entity of the model has sentBy, the entity id of who sent it
// (null: nobody, or not in the office), and sentIn, the chat it was sent from, { id, title, group } (null: none, or a
// buddy's own with the owner); `key` with it is that of the group when it is known which that is, and `name` what it is called where
// the title is that of the conversation (requirements/groups.js).

import { laneTitle } from '../requirements/groups.js';

/** The conversation the logic page named (host/senders.js) as the office has it, when it is a chat of a buddy's, or else the group chat named with it: sentIn. */
export function chatRef(s) {
  if (!s) return null;
  if (s.id && s.chat === 'group') return { id: `session:${s.id}`, title: laneTitle(s.title), group: true, ...(s.group ? { key: s.group.key, name: s.group.name } : s.pending ? { pending: true } : {}), ...(s.group?.thread ? { thread: s.group.thread } : {}) };
  if (s.group) return { id: `group:${s.group.key}`, title: s.group.name, group: true, key: s.group.key, ...(s.group.thread ? { thread: s.group.thread } : {}) };
  return s.id && s.chat === 'side' ? { id: `session:${s.id}`, title: s.title || '', group: false } : null;
}

/**
 * Sets sentBy and sentIn on all `entities`, and sentFrom on what a task or conversation sent: its title, which stays when that
 * one leaves the office; and handedAt, when somebody gave more work to what was there already (0: what it is at is what it was
 * opened for). `sources`: entity id → { companionId, sender }, as the snapshot has them.
 */
export function markSent(entities, sources) {
  for (const e of entities.values()) {
    const { companionId, sender = null } = sources.get(e.id) || {};
    // Whose room a conversation is in says who opened it (companionId), not who gave it more work.
    const buddy = sender && sender.handed ? sender.companionId : companionId || (sender && sender.companionId);
    const by = buddy ? entities.get(`companion:${buddy}`) : sender && (entities.get(`task:${sender.id}`) || entities.get(`session:${sender.id}`));
    e.sentBy = by && by.id !== e.id ? by.id : null;
    e.sentIn = chatRef(sender);
    e.handedAt = (sender && sender.handed && sender.at) || 0;
    if (sender && !buddy) e.sentFrom = laneTitle((by && by.title) || sender.title);
  }
}

const sameChat = (a, b) => a.sentBy === b.sentBy && (a.sentIn ? a.sentIn.id : '') === (b.sentIn ? b.sentIn.id : '');

/**
 * Who belongs to the work of the one pointed at (ids): of a sender everything they sent, of something that was sent its sender
 * and what they sent from the same chat, and always itself; [] when nobody else does.
 */
export function sentTogether(entities, id) {
  const e = entities.get(id);
  if (!e) return [];
  const out = new Set([id]);
  if (e.sentBy) out.add(e.sentBy);
  for (const x of entities.values()) if (x.sentBy === id || ((e.sentBy || e.sentIn) && sameChat(x, e))) out.add(x.id);
  return out.size > 1 ? [...out] : [];
}

/** What someone sent out, in the model's order: the tasks and conversations. */
export const sentOut = (entities, id) => [...entities.values()].filter((x) => x.sentBy === id);

/**
 * Who sent something and from where, as a sentence of i18n.js to fill in: { key, id (of the sender, '' when not in the office),
 * name ('' for a group chat itself), chat }; null when nobody did. `groupName(sentIn, buddyId)`: what the chat's group is called.
 */
export function sentWords(e, entities, groupName = (sentIn) => sentIn.title) {
  const by = e.sentBy ? entities.get(e.sentBy) : null;
  const buddy = by ? by.kind === 'companion' && by.name : e.delegatedBy;
  const name = buddy || (by && by.title) || e.sentFrom || '';
  const group = Boolean(e.sentIn && e.sentIn.group);
  const chat = !e.sentIn ? '' : group ? groupName(e.sentIn, by && by.open ? by.open.companionId : e.delegatedById) : e.sentIn.title;
  if (!name && !(group && chat)) return null;
  const key = !chat ? (buddy ? 'via' : 'sent_byTask') : !group ? 'sent_inChat' : buddy ? 'sent_inGroup' : name ? 'sent_byTaskInGroup' : 'sent_ofGroupChat';
  return { key, id: by ? by.id : '', name, chat };
}
