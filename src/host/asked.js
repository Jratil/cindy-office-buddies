// The message in a group chat that a task or conversation is at: who said it there, in their own words, and the place in Cindy nearest to it.
// Cindy opens conversations for a plugin, at one of their messages, and no group chat. A task that the group itself gave out has the message as
// it is, below a line that leads into the group. In a buddy's conversation there it is not to be seen: what they answered to it is.
// Read when the owner looks for it (App: ui/askedwords.js); nothing of it is kept here.

import { isObj } from '../shared/util.js';
import { groupMark, groupMessage, messageSender, wordsOf } from './handed.js';

/** Characters of the words, at most. */
export const ASKED_MAX = 4000;
/** What a buddy sends out stands in the other conversation a moment after what they were asked. */
const LATER_MS = 2000;
const ASKS = 5; // messages looked at for one from the group: Cindy writes others there too
const ANSWERS = 30; // lines of the buddy's looked at for their answer

const timeOf = (m) => Date.parse((m && m.createdAt) || '') || 0;
const metaOf = (m) => (isObj(m) && isObj(m.agentMeta) ? m.agentMeta : {});
const keyOf = (m) => (isObj(m) && typeof m.clientId === 'string' ? m.clientId : '');
const cut = (text) => [...text.trim()].slice(0, ASKED_MAX).join('');

/** What was said in the group, in a message that it gave a task: Cindy may have added what others said there. */
function wordsGiven(m) {
  const { autoReviewUserText: said } = metaOf(m);
  const words = isObj(said) && isObj(said.request) ? said.request.delegatedText : '';
  return typeof words === 'string' && words.trim() ? words : wordsOf(m);
}

/** The last message of the group's in a buddy's conversation there by `until`, and the end of what they answered to it. */
async function inLane(id, until, read) {
  for (const m of await read(id, { roles: ['user'], order: 'desc', limit: ASKS, to: until })) {
    const asked = groupMessage(m);
    if (!asked) continue;
    const at = timeOf(m);
    const lines = (await read(id, { roles: ['assistant'], order: 'asc', limit: ANSWERS, from: at })).filter((x) => keyOf(m) && metaOf(x).replyToClientId === m.clientId);
    const end = lines.find((x) => metaOf(x).turnCompleted === true) || lines[lines.length - 1];
    return { by: asked.by, text: cut(asked.text), at, group: asked.group, id, message: keyOf(end), itself: false };
  }
  return null;
}

/**
 * What the group chat said that `id` (a session) is at: { by, text, at (ms), group: { key, name } or null, id: the session to open, message: the
 * clientId of the message to open it at ('' for none), itself: whether that is the group's own message }; null when it is at nothing from a
 * group. `read(id, { roles, order, limit, from, to })`: its messages, with times in ms; `sender(id)`: host/senders.js of; `lane(id)`: whether it
 * is a buddy's conversation in a group chat.
 */
export async function askedOf(id, { read, sender, lane, now }) {
  if (lane(id)) return inLane(id, now() + 1, read);
  const from = sender(id);
  if (!from) return null;
  // The message that gave it what it is at: one that came later, or its first.
  const [m] = await read(id, from.handed ? { roles: ['user'], order: 'desc', limit: 1, to: from.at + 1 } : { roles: ['user'], order: 'asc', limit: 1 });
  if (!m) return null;
  const mark = groupMark(m);
  if (mark) {
    const room = messageSender(m).group;
    const group = room && { key: room.key, name: room.name };
    return { by: mark.by, text: cut(wordsGiven(m)), at: timeOf(m), group, id, message: keyOf(m), itself: true };
  }
  return from.chat === 'group' ? inLane(from.id, timeOf(m) + LATER_MS, read) : null;
}
