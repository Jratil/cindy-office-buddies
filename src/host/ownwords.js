// What the owner said themself, among the user messages of a conversation. Cindy puts many others there: from plugins, other
// conversations, people in a group chat, a schedule, and lines of its own. With each it keeps whose words it takes for the owner's.

import { isObj } from '../shared/util.js';

/** Whoever else a message can be from, by its marks. */
const OTHERS = ['sourcePlugin', 'sharedTaskAuthor', 'feishuGuestScope', 'channelGuestInput'];

/**
 * The owner's own words in a message (a row of get_chat_history), or '' when they are somebody else's. In a buddy's conversation in a
 * group chat the message itself is a long prompt: this is what the owner wrote in the group.
 */
export function ownWords(message) {
  const meta = isObj(message) && message.role === 'user' && isObj(message.agentMeta) ? message.agentMeta : {};
  const { autoReviewUserText: words, delivery } = meta;
  const own = typeof words === 'string' && (delivery === 'turn' || delivery === 'steer') && !OTHERS.some((k) => meta[k]);
  return own ? words : '';
}
