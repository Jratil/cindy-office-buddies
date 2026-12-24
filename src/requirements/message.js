// The words a requirement is handed out with, and the line in them by which whatever comes out of it is found again: a conversation
// whose messages have the line with its number belongs to it (requirements/joined.js).

export const REQ_TEXT_MAX = 4000; // characters of what is to be done
export const REQ_SAY_MAX = 2000; // of what is added when it is handed out, or goes on
export const REQ_REPORT_MAX = 800; // of what an agent says when its work is over

const CONTROL = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u2028\u2029]/g;

/** Text of several lines as it is kept and sent: at most `max` characters, no more than one empty line between two; '' when nothing is left. */
export function cleanReqText(v, max = REQ_TEXT_MAX) {
  if (typeof v !== 'string') return '';
  const lines = v.replace(/\r\n?/g, '\n').replace(CONTROL, ' ').replace(/[ \t]+$/gm, '').replace(/\n{3,}/g, '\n\n').trim();
  return [...lines].slice(0, max).join('').trim();
}

/** The line with a requirement's number. */
export const reqMark = (id, lang) => (lang === 'en'
  ? `Requirement no. ${id} (when you open another conversation for it, put this line into its first message)`
  : `需求编号 ${id}（为它另开会话时，把这一行写进第一条消息）`);

const MARK = /(?:需求编号|Requirement no\.)[ \u00a0：:]*([0-9a-z]{4,12})(?![0-9A-Za-z])/;

/** The requirement a message is about, by the line with its number; '' for none. */
export function markedReq(text) {
  const m = typeof text === 'string' ? text.match(MARK) : null;
  return m ? m[1] : '';
}

/**
 * The message a requirement is handed out with. `say`: what the owner adds this time. `again`: it goes on after it was over, and with
 * `known` whoever gets it has had the text before. `issue`: the key of the board's issue behind it.
 */
export function reqMessage({ id, name, text = '', say = '', issue = '', again = false, known = false, lang = 'zh' }) {
  const en = lang === 'en';
  const head = (en ? `[Requirement] ${name}` : `【需求】${name}`) + (again ? (en ? ': more to do' : ' · 继续做') : '');
  const parts = [head, again && say, !(again && known) && text, !again && say, issue && `${en ? 'Multica issue: ' : 'Multica 任务：'}${issue}`, reqMark(id, lang)];
  return parts.filter(Boolean).join('\n\n');
}

/**
 * How an agent reaches the plugin's tools. Two copies of the plugin may be installed: the one that sent the message is the one its
 * source names, and that name can stand for the plugin in a call.
 */
export const reqCall = (lang) => (lang === 'en'
  ? 'ghost_call with the plugin_id of this message’s source as ghost_id (office-buddies when none is named), tool'
  : '用 ghost_call，ghost_id 填这条消息来源里的 plugin_id（没有就填 office-buddies），tool 填');

/** What an agent is told besides, which the conversation shows folded away. `call`: how the plugin's tools are called there (reqCall). */
export const reqContext = (id, call, lang) => (lang === 'en'
  ? `This requirement was handed out from the Office Buddies plugin. Its text and how it stands: ${call} requirement_read { action: "get", id: "${id}" }. ` +
    `When the work is over, hand it in with requirement_update { action: "report", id: "${id}", summary: what was done and where to look at it }. Whether it is done is for the owner to say: never mark it done yourself.`
  : `这是主人从「伙伴办公室」插件派出的需求。看原文和进展：${call} requirement_read { action: "get", id: "${id}" }。` +
    `做完后用 requirement_update { action: "report", id: "${id}", summary: 做了什么、在哪里看 } 交付。算不算完成由主人验收，不要自己标成完成。`);

// A message in a group chat carries no more than its text, so how to hand in stands in it, below the number: whoever opens another
// conversation takes the line with the number along, and only the one who was asked hands in.
const HAND_IN = {
  zh: '做完后用「伙伴办公室」插件的 requirement_update 交付，算不算完成由我验收。',
  en: 'When it is done, hand it in with requirement_update of the Office Buddies plugin. Whether it is done is for me to say.',
};

/**
 * What a buddy is asked to post in a group chat in the owner's name, for the plugin cannot: { text, context }. `message` is posted as it
 * is, with the line on handing in below it unless there is nothing to hand in (`handIn`).
 */
export function relayMessage({ group, message, handIn = true, lang = 'zh' }) {
  const posted = handIn ? `${message}\n${HAND_IN[lang] || HAND_IN.zh}` : message;
  return lang === 'en'
    ? {
      text: `Please post one message in the group chat “${group}” in my name and mention yourself in it. Its text is exactly what stands between the two lines, nothing added or changed. Then answer here “Posted”, and do the work in the group, not here.\n\n———\n${posted}\n———`,
      context: 'How: list_groups finds the group by its name, get_group your own actor_id among its members, then send_group_message with that group_id, the text as it is and mention_actor_ids with yourself alone. Leave as_teammate out: it is sent in the owner’s name. These are tools of cindy_helper (call_tool). If the group is not there or two have the name, say so here and post nothing.',
    }
    : {
      text: `请在群聊「${group}」里用我的身份发一条消息，并 @ 你自己。内容就是下面两条横线之间的原文，不要改，也不要加别的。发好后在这里回一句「已发到群里」；活到群里再做，不要在这里做。\n\n———\n${posted}\n———`,
      context: '做法：用 list_groups 按群名找到群，用 get_group 在成员里找到你自己的 actor_id，再用 send_group_message 发送：group_id 填这个群，text 填原文，mention_actor_ids 只填你自己。不要传 as_teammate，这条是以主人身份发的。这几个都是 cindy_helper 的工具（call_tool）。找不到群或者有重名，就在这里说明，不要发。',
    };
}
