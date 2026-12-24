// The tools an agent has for the requirements (plugin/ghost.json describes them): requirement_read tells which there are and what is to be
// done, requirement_update writes one down, hands it in, and marks it done when the owner said so. And the buttons of the card that asks
// the owner in the chat (reqcard.js). The logic page runs them with whatever is not here passed in: see deps below.
//
// Which conversation calls is what Cindy says (session_context), never what an agent writes. Done is the owner's word alone: their own
// sentence in that conversation, or their click. In a group chat others read along, so there only what was handed to that group is told,
// and in a turn somebody else began nothing can be done but read that and hand it in.

import { isObj } from '../shared/util.js';
import { messageSender } from '../host/handed.js';
import { ownWords } from '../host/ownwords.js';
import { cleanReqName, doneReqs, newReqId, openReqs, REQ_MAX, REQ_MEMBERS_MAX, reqMemberKey, requirementView } from './requirements.js';
import { cleanReqText, markedReq, reqMessage, REQ_REPORT_MAX, REQ_SAY_MAX } from './message.js';
import { pressedReq, reqCard } from './reqcard.js';

export const REQ_READ = 'requirement_read';
export const REQ_WRITE = 'requirement_update';
export const REQ_TOOLS = [REQ_READ, REQ_WRITE];

const TURN_ROWS = 8; // messages looked through for who began the turn: lines of Cindy's own may be the latest
const SAID_ROWS = 30; // and for what the owner said
const QUESTIONS_LOOKED = 3; // of a sentence said more than once, for how many of them the question before is looked up
const BEFORE_MS = 10 * 60000; // what they said this long before a requirement was written down may be what it was written down for
const DONE_TOLD = 10;
const CHATS_TOLD = 20;
const CHATS_GIVEN = 20; // conversations put in one with a call
const STATES = ['open', 'review', 'done'];
const UNSEEN = '[UI_ACTION_TRIGGER]'; // stands before words Cindy wrote itself

// ── Words ──

const WORDS = {
  zh: {
    action: (list) => `action 填 ${list} 其中一个。`,
    state: 'state 填 open（进行中）、review（待验收）、done（已完成）或 all。',
    noChat: '这个操作要在一条会话里调用。',
    noId: '带上需求编号 id 再试；先用 requirement_read 的 list 看有哪些。',
    unread: '现在读不到这条会话，什么都没有改，过一会儿再试。',
    notOwner: '这一轮不是主人发起的，只能看派到这里的需求，或者交付它。别的要主人自己来说。',
    notFound: (id) => `没有编号 ${id} 的需求：可能已经删掉了。电脑上装了两份「伙伴办公室」时，也可能在另一份里，带上它的 namespace 再试一次。`,
    notHere: '这里只能看派到这里的需求，这个编号不是。',
    none: '这条会话没有对应的需求。先用 requirement_read 的 list 看有哪些，再带上编号。',
    noneHere: '没有派到这里的需求。',
    several: (list) => `这条会话有几个需求：${list}。带上编号再试。`,
    noName: '需求要有名字（最多 40 个字）。',
    sameName: (id) => `已经有同名的需求，编号 ${id}。要补充内容用 edit，要把这条会话归进去用 join。`,
    full: `没完成的需求已经有 ${REQ_MAX} 个，放不下了。请主人先验收或删掉几个。`,
    fullOne: `这个需求里已经有 ${REQ_MEMBERS_MAX} 条会话，放不下了。`,
    noChange: '写上要改的 name 或 content。',
    cannotJoin: '伙伴和主人的主会话、在群里共用的会话不归到某一个需求里，不用归，直接做就行。',
    unknownChat: '办公室里还没有这条会话，归不进去。请主人在办公室的「需求」里点「添加会话」。',
    badChats: `conversations 填会话的链接（cindy://session/…）或编号，最多 ${CHATS_GIVEN} 个。`,
    unknownChats: '这些会话办公室里都没有，归不进去。请主人在办公室的「需求」里点「添加会话」。',
    isDone: '这个需求已经完成了。要接着做，请主人在办公室的「需求」里点「继续做」。',
    noSummary: '用 summary 写清做了什么、在哪里看。',
    noWords: '先问主人要不要标成完成。主人回了，把那句话整句原样填进 owner_said。',
    no: '没有找到主人在这条会话里说过这句话，没有标成完成。',
    part: '这只是主人那句话的一部分，没有标成完成。把整句原样填进来，开头 @ 了谁也要带上。',
    asks: '主人这句是在问，不是答应，没有标成完成。',
    held: '主人这句还留了话（再改改、先等等，或者有条件），不算答应，没有标成完成。',
    vague: '主人这句看不出是答应标成完成，没有标。先问一句「要标成完成吗？」，主人回了再填。',
    other: '主人这句说的是另一个需求，没有标成完成。',
    byCard: '请主人点卡片上的「验收」，或者明确说一句可以。',
    byWord: '请主人在群里明确说一句可以，再把整句原样填进来。',
    nextList: '要看内容，用 get 带上编号。跟主人说名字，不用念编号。',
    nextListHere: '这里只列派到这个群的需求。',
    nextNone: '现在没有这样的需求。',
    nextOpen: '做完后用 requirement_update 的 report 交付。算不算完成由主人定。',
    nextReview: '已经交付，在等主人验收。主人说了可以，才能用 accept。',
    nextDone: '已经完成了。要接着做，由主人在办公室或卡片上点「继续做」。',
    nextCreated: '建好了，办公室的「需求」里看得到。做完后用 report 交付。',
    nextElsewhere: '这条会话在另一个需求里，没有挪过来；主人要挪再用 join。',
    nextFor: (n) => (n ? `建好了，归进去 ${n} 条会话，办公室的「需求」里看得到。活由它们做，这里不用交付。` : '建好了，办公室的「需求」里看得到。'),
    nextLeft: (n) => `有 ${n} 条已经在别的需求里，没有挪过来；主人要挪再用 join。`,
    nextMissing: 'not_found 里的几条办公室里没有，没有归进去，告诉主人。',
    nextNotHere: '它没有派到这个群，在群里查不到，不用再查一遍核对。',
    nextPut: (n) => `${n} 条会话归到这个需求了。`,
    nextEdited: '告诉主人改了什么。before 是改之前的，要改回去就用它。',
    nextSame: '和原来一样，没有改。',
    nextJoined: '这条会话归到这个需求了。做完后用 report 交付。',
    nextMoved: (name) => `这条会话从「${name}」挪过来了，告诉主人一声。`,
    nextReported: '已经交付，在等主人验收。简单说做了什么、在哪里看。这一轮末尾有张卡片，主人点「验收」才算完成，不要说已经完成。',
    nextReportedHere: '已经交付，在等主人验收。在群里说做完了，问主人要不要标成完成；主人回了，再用 accept 带上那句原话。别人的回复不算。',
    nextAsk: '已经交付，在等主人验收。说清做了什么、在哪里看，问主人要不要标成完成，不要说已经完成。',
    nextWasDone: '主人已经验收过了，没有再改。',
    nextAccepted: '标成完成了，告诉主人一声。要反悔，在办公室的「需求」里点「继续做」。',
    buddy: '一位伙伴', chat: '一条会话', inNew: (project) => `新会话${project ? `（${project}）` : ''}`, inGroup: (name) => `群聊「${name}」`,
    failed: '没有成功，请再试一次。', notSent: '没有发出去，请再试一次。', unreachable: '这条会话现在收不到消息，没有发出去。', unsure: '不确定发出去没有。先看看会话里有没有这句话，没有再发。',
  },
  en: {
    action: (list) => `action is one of ${list}.`,
    state: 'state is open (in progress), review (waiting for the owner), done or all.',
    noChat: 'This has to be called in a conversation.',
    noId: 'Try again with the requirement’s id; list of requirement_read says which there are.',
    unread: 'This conversation cannot be read right now. Nothing was changed; try again in a while.',
    notOwner: 'The owner did not begin this turn: only what was handed to this place can be read, or handed in. Anything else the owner has to say themselves.',
    notFound: (id) => `There is no requirement ${id}: it may have been deleted. With two copies of Office Buddies on the computer it may be in the other one: try once more with that one’s namespace.`,
    notHere: 'Only what was handed to this place can be read here, and this was not.',
    none: 'No requirement belongs to this conversation. See which there are with list of requirement_read, then give the id.',
    noneHere: 'Nothing was handed to this place.',
    several: (list) => `Several belong to this conversation: ${list}. Try again with the id.`,
    noName: 'A requirement needs a name (40 characters at most).',
    sameName: (id) => `There is one of this name already, id ${id}. Use edit to add to it, or join to put this conversation in it.`,
    full: `${REQ_MAX} requirements are not done yet, which is as many as there can be. Ask the owner to accept or delete some first.`,
    fullOne: `${REQ_MEMBERS_MAX} conversations are in it, which is as many as there can be.`,
    noChange: 'Give the name or the content to change.',
    cannotJoin: 'A buddy’s own conversation with the owner, and their shared one in a group chat, are in no single requirement. They need not be: just do the work.',
    unknownChat: 'The office does not know this conversation yet. Ask the owner to add it under Requirements in the office.',
    badChats: `conversations takes links (cindy://session/…) or ids of conversations, ${CHATS_GIVEN} at most.`,
    unknownChats: 'The office knows none of these conversations. Ask the owner to add them under Requirements in the office.',
    isDone: 'This one is done. To go on with it, ask the owner to press Keep going under Requirements in the office.',
    noSummary: 'Say in summary what was done and where to look at it.',
    noWords: 'Ask the owner first whether it is done. When they have answered, put their sentence into owner_said exactly as they wrote it.',
    no: 'The owner has not said this sentence in this conversation. It was not marked done.',
    part: 'This is only a part of the owner’s sentence. It was not marked done. Give the whole sentence as it is, with whoever is mentioned at its start.',
    asks: 'The owner was asking there, not agreeing. It was not marked done.',
    held: 'Something in this sentence holds it back: a change, a wait or a condition. It was not marked done.',
    vague: 'This sentence is no plain yes to being done. It was not marked done. Ask “Shall I mark it done?” first, then give the answer.',
    other: 'The owner said this of another requirement. It was not marked done.',
    byCard: 'Ask the owner to press Accept on the card, or to say plainly that it is done.',
    byWord: 'Ask the owner to say plainly in the group that it is done, then give that whole sentence as it is.',
    nextList: 'For what is to be done use get with the id. Call one by its name when you talk to the owner, not by its id.',
    nextListHere: 'Only what was handed to this group chat is listed here.',
    nextNone: 'There is none like that now.',
    nextOpen: 'When the work is over hand it in with report of requirement_update. Whether it is done is for the owner to say.',
    nextReview: 'It is handed in and waits for the owner. Use accept only once the owner has said it is done.',
    nextDone: 'It is done. To take it up again the owner presses Keep going, in the office or on the card.',
    nextCreated: 'It is under Requirements in the office now. When the work is over hand it in with report.',
    nextElsewhere: 'This conversation is in another requirement and was left there; use join if the owner wants it moved.',
    nextFor: (n) => (n ? `It is under Requirements in the office now, with ${n} conversation${n > 1 ? 's' : ''} in it. The work is done there; nothing is to be handed in from here.` : 'It is under Requirements in the office now.'),
    nextLeft: (n) => `${n} of them ${n > 1 ? 'are' : 'is'} in another requirement already and stayed there; use join if the owner wants that changed.`,
    nextMissing: 'The office does not know those in not_found, and they were not put in it: tell the owner.',
    nextNotHere: 'It was not handed to this group chat, so it cannot be read from here: no need to look it up again.',
    nextPut: (n) => `${n} conversation${n > 1 ? 's belong' : ' belongs'} to it now.`,
    nextEdited: 'Tell the owner what changed. before is how it was, to put it back.',
    nextSame: 'It was like that already; nothing changed.',
    nextJoined: 'This conversation belongs to it now. When the work is over hand it in with report.',
    nextMoved: (name) => `This conversation was moved here from “${name}”: tell the owner.`,
    nextReported: 'It is handed in and waits for the owner. Say briefly what was done and where to look at it. A card at the end of this turn asks the owner; it is done only when they press Accept, so do not say it is done.',
    nextReportedHere: 'It is handed in and waits for the owner. Say in the group that the work is over and ask the owner whether to mark it done; when they have answered, use accept with that sentence as it is. What others answer does not count.',
    nextAsk: 'It is handed in and waits for the owner. Say what was done and where to look at it, and ask the owner whether to mark it done; do not say it is done.',
    nextWasDone: 'The owner has accepted it already; nothing was changed.',
    nextAccepted: 'It is marked done: tell the owner. To take it up again they press Keep going under Requirements in the office.',
    buddy: 'a buddy', chat: 'a conversation', inNew: (project) => `a new conversation${project ? ` (${project})` : ''}`, inGroup: (name) => `group chat “${name}”`,
    failed: 'That did not work. Please try again.', notSent: 'It was not sent. Please try again.', unreachable: 'This conversation cannot be reached right now. It was not sent.', unsure: 'It is not certain that it was sent. Look for it in the conversation before you send it again.',
  },
};
/** The owner's language; Chinese when it cannot be told. */
async function langOf(deps) {
  try {
    return (await deps.lang()) === 'en' ? 'en' : 'zh';
  } catch (_) {
    return 'zh';
  }
}

/** An answer that says no: what is wrong, and what to do instead. */
class Refusal extends Error {
  constructor(code, text) {
    super(text);
    this.code = code;
  }
}
const refuse = (code, ...text) => { throw new Refusal(code, text.filter(Boolean).join(' ')); };

// ── Who calls ──

/**
 * What Cindy adds to the input of every tool of a plugin that asks where it is called (session_context), taken out of it: { args, session: the
 * id of the conversation, '' for none }. The other tools refuse a field they do not know.
 */
export function takeSession(input) {
  if (!isObj(input)) return { args: input, session: '' };
  const { session_context: at, ...args } = input;
  return { args, session: isObj(at) && typeof at.session_id === 'string' ? at.session_id : '' };
}

const markOf = (m) => (isObj(m) && isObj(m.agentMeta) ? m.agentMeta : {});
const originOf = (m) => (isObj(markOf(m).origin) ? markOf(m).origin : {});
/** A line of Cindy's own, or what a task reports back: nobody begins a turn with it. */
const byItself = (m) => Boolean(markOf(m).autoResume || markOf(m).silentInput || originOf(m).dispatchReceipt || originOf(m).reportOutcome);
/** Written by somebody else: in a group chat or a chat app, by a guest of the conversation, or passed on by a plugin. */
const byOther = (m) => ['channelGuestInput', 'feishuGuestScope', 'sharedTaskAuthor', 'peerInbox'].some((k) => markOf(m)[k])
  || [markOf(m).sourcePlugin, originOf(m).pluginReply].some((x) => x?.relay?.sender?.isOwner === false);

/**
 * The conversation that calls: { id, entity: what the list can hold it as, '' for none, chat, companionId, group: the group chat it answers
 * in ({ key, name }, null when that is not known), shared: others read the answer, guest: somebody else began the turn }. Whoever cannot be
 * told in a group counts as somebody else.
 */
async function callerOf(id, deps, t) {
  const none = { id: '', entity: '', chat: '', companionId: '', group: null, shared: false, guest: false };
  if (!id) return none;
  let who;
  let rows;
  try {
    [who, rows] = await Promise.all([deps.who(id), deps.messages(id, { roles: ['user'], limit: TURN_ROWS })]);
  } catch (_) {
    refuse('TRY_LATER', t.unread);
  }
  const { entity = '', chat = '', companionId = '' } = who || {};
  const first = rows.find((x) => !byItself(x));
  const [m, ask] = rows.map((x) => [x, deps.asked(x)]).find(([, x]) => x) || [];
  if (chat === 'group' || ask) {
    const begun = first && ownWords(first) ? first : m;
    // A topic has a conversation of its own, which can be in a requirement; the one for the rest of the group is shared by all of them.
    return { ...none, id, chat: 'group', companionId, entity: ask?.root ? entity : '', group: ask?.group || null, shared: true, guest: !begun || byOther(begun) };
  }
  // A task that Cindy itself took on for a group answers there as well.
  const group = first ? messageSender(first).group : null;
  return { ...none, id, chat, companionId, entity: chat === 'main' ? '' : entity, group, shared: Boolean(group), guest: Boolean(first) && byOther(first) };
}

/** Whether one was handed to this conversation, or into its group. */
function handedHere(caller, s) {
  if (s.sessionId && s.sessionId === caller.id) return true;
  if (s.kind === 'group') return Boolean(caller.group) && s.group?.key === caller.group.key;
  if (s.kind === 'buddy') return caller.chat === 'main' && s.companionId === caller.companionId;
  return Boolean(caller.entity) && s.entity === caller.entity;
}
const isIn = (caller, q) => Boolean(caller.entity) && q.members.includes(reqMemberKey(caller.entity));
/** What goes into a requirement by itself: not a buddy's chat in a chat app, where they talk with the owner about everything. */
const joins = (caller, id) => (caller.entity && caller.chat !== 'side' ? [{ kind: 'join', id, members: [caller.entity] }] : []);

// ── Which requirement ──

const sendsOf = (c, q) => c.info.get(q.id)?.sends || [];
/** Whether nobody but the owner reads the answer: everything may be told. */
const alone = ({ caller }) => !caller.shared && !caller.guest;
/** The hand-outs of one that may be told of here. */
const sendsTold = (c, q) => sendsOf(c, q).filter((s) => alone(c) || handedHere(c.caller, s));
/** Whether this one may be told of here at all. */
const isTold = (c, q) => alone(c) || isIn(c.caller, q) || sendsTold(c, q).length > 0;

/** The ids a conversation may have in the office, by what an agent gave: its link, or an id. One on another computer goes by that one's as well. */
function idsOf(given) {
  const [, id, query = ''] = /^cindy:\/\/session\/([^/?#\s]+)(?:\?([^#\s]*))?/.exec(given.trim()) || [];
  if (!id) return [given.trim()];
  const device = new URLSearchParams(query).get('device');
  try {
    const own = decodeURIComponent(id);
    return device ? [own, `${device}::${own}`] : [own];
  } catch (_) {
    return [];
  }
}

/**
 * The conversations that came with a call: { entities: those the list can hold, missing: what was given for the others }, or null when none came. A
 * buddy's own with the owner is about everything and goes in none.
 */
async function chatsGiven({ args: { conversations: list }, deps, t }) {
  if (list === undefined || (Array.isArray(list) && !list.length)) return null;
  if (!Array.isArray(list) || list.length > CHATS_GIVEN || !list.every((x) => typeof x === 'string')) refuse('INVALID_ARGS', t.badChats);
  const [entities, missing] = [new Set(), []];
  for (const given of list) {
    let who = null;
    for (const id of idsOf(given)) who ||= await deps.who(id);
    if (who?.entity && who.chat !== 'main') entities.add(who.entity);
    else missing.push(given.slice(0, 200));
  }
  return { entities: [...entities], missing };
}

/** The number an agent gave, also when it gave the whole line. */
function idOf(v) {
  if (v === undefined || v === null || v === '') return '';
  const id = String(v).trim().toLowerCase();
  return /^[0-9a-z]{4,12}$/.test(id) ? id : markedReq(String(v)) || id.slice(0, 20);
}

/**
 * The requirement a call is about: by its number, else the one this conversation is in, or was handed and has not answered yet, or was handed at
 * all; last one of those that is done. `waiting`: one that waits for the owner goes first.
 */
function pick(c, { waiting = false } = {}) {
  const { caller, t } = c;
  const own = c.list.filter((q) => !q.id.includes('-'));
  const id = idOf(c.args.id);
  if (id) {
    const q = own.find((x) => x.id === id);
    if (q && isTold(c, q)) return q;
    return refuse('NOT_FOUND', alone(c) ? t.notFound(id) : t.notHere);
  }
  if (!caller.id) refuse('NO_ID', t.noId);
  // Of what was handed into the group only what this buddy was asked for, and once it is known in which conversation they got it, only there.
  const mine = (s) => (s.kind === 'group' ? caller.chat === 'group' && (s.seenAt ? s.sessionId === caller.id : handedHere(caller, s) && s.companionId === caller.companionId) : handedHere(caller, s));
  const open = openReqs(own);
  const handed = open.filter((q) => sendsOf(c, q).some(mine));
  const past = doneReqs(own).filter((q) => isIn(caller, q) || sendsOf(c, q).some(mine)).slice(0, 1);
  const sets = [open.filter((q) => isIn(caller, q)), waiting && handed.filter((q) => q.reviewAt), handed.filter((q) => sendsOf(c, q).some((s) => mine(s) && !s.endAt && !s.error)), handed, past];
  const found = sets.find((set) => set && set.length) || [];
  if (found.length > 1) refuse('WHICH_ONE', t.several(found.map((q) => `${q.id} ${q.name}`).join(c.lang === 'en' ? ', ' : '、')));
  return found[0] || refuse('NOT_FOUND', alone(c) ? t.none : t.noneHere);
}

// ── What is told ──

/** The office as it is now, for how each stands and who is who; null when it cannot be had: then what is kept has to do. */
async function lookAround(c) {
  try {
    const o = await c.deps.office();
    if (!o) return null;
    const view = requirementView(c.list, o.entities, o.groups, c.now, new Map([...c.info].map(([id, item]) => [id, item.sends])));
    return { entities: o.entities, view };
  } catch (_) {
    return null;
  }
}

const stateOf = (q, around) => (q.doneAt ? 'done' : q.reviewAt ? 'review' : around?.view.state.get(q.id) || 'open');

/** What a conversation is called; one of an issue of the board keeps its title to itself (`hideInPhoto`), as in the summaries. */
const titleOf = (e, t) => (e && !e.hideInPhoto && typeof e.title === 'string' && e.title.slice(0, 80)) || t.chat;

/** Whom a hand-out went to, by name. */
function toWhom(c, s, around) {
  const { t } = c;
  const name = (id) => around?.entities.get(`companion:${id}`)?.name;
  if (s.kind === 'chat') return titleOf(around?.entities.get(s.entity), t);
  if (s.kind === 'new') return t.inNew(s.project);
  return [name(s.companionId) || t.buddy, s.kind === 'group' && t.inGroup(s.group.name)].filter(Boolean).join(' · ');
}

/** How one stands, in short. In a group only of what was handed to that group. */
function brief(c, q, around) {
  const sends = sendsTold(c, q);
  const n = around?.view.counts.get(q.id) || {};
  return {
    id: q.id, name: q.name, state: stateOf(q, around),
    ...(sends.length ? { handed_to: toWhom(c, sends[sends.length - 1], around) } : {}),
    conversations: q.members.length,
    ...(n.running ? { at_work: n.running } : {}), ...(n.awaiting ? { waiting_for_owner: n.awaiting } : {}), ...(n.error ? { failed: n.error } : {}),
  };
}

const iso = (ms) => new Date(ms).toISOString();

async function tellList(c) {
  const { state } = c.args;
  if (state !== undefined && state !== 'all' && !STATES.includes(state)) refuse('INVALID_ARGS', c.t.state);
  const want = state === undefined ? ['open', 'review'] : state === 'all' ? STATES : [state];
  const around = await lookAround(c);
  const past = doneReqs(c.list).filter((q) => isTold(c, q));
  const all = [...openReqs(c.list).filter((q) => isTold(c, q)), ...past.slice(0, DONE_TOLD)];
  const requirements = all.map((q) => brief(c, q, around)).filter((x) => want.includes(x.state));
  const more = want.includes('done') ? past.length - DONE_TOLD : 0;
  return { requirements, ...(more > 0 ? { more_done: more } : {}), next: requirements.length ? [c.t.nextList, c.caller.shared && c.t.nextListHere].filter(Boolean).join(' ') : c.t.nextNone };
}

/** The conversations of one that are in the office now: { title, status }. */
function chatsOf(q, around, t) {
  const out = [];
  for (const [id, x] of around ? around.view.byEntity : []) {
    if (x.id !== q.id || out.length >= CHATS_TOLD) continue;
    const e = around.entities.get(id) || [...around.entities.values()].flatMap((b) => b.sideChats || []).find((s) => s.id === id);
    if (e) out.push({ title: titleOf(e, t), status: e.quiet ? 'idle' : e.status });
  }
  return out;
}

async function tellOne(c) {
  const q = pick(c);
  const around = await lookAround(c);
  const item = c.info.get(q.id) || { text: '', sends: [] };
  const { handed_to: last, conversations, ...said } = brief(c, q, around);
  const issue = c.deps.issueOf(q);
  const stands = (s) => (s.error ? 'not_sent' : s.endAt ? 'answered' : 'at_work');
  const chats = alone(c) ? chatsOf(q, around, c.t) : [];
  return {
    ...said, content: item.text, ...(issue ? { multica_issue: issue } : {}),
    ...(last ? { handed_to: sendsTold(c, q).map((s) => ({ to: toWhom(c, s, around), at: iso(s.at), status: stands(s) })) } : {}),
    conversations: chats.length ? chats : conversations,
    ...(item.report ? { report: { text: item.report.text, at: iso(item.report.at) } } : {}),
    next: { open: c.t.nextOpen, review: c.t.nextReview, done: c.t.nextDone }[said.state],
  };
}

// ── What is written ──

async function create(c) {
  const { args, caller, deps, now, t } = c;
  const name = cleanReqName(args.name);
  if (!name) refuse('INVALID_ARGS', t.noName);
  const open = openReqs(c.list);
  const same = !caller.shared && open.find((q) => q.name === name);
  if (same) refuse('ALREADY_THERE', t.sameName(same.id));
  if (open.length >= REQ_MAX) refuse('FULL', t.full);
  const id = newReqId(now);
  const content = cleanReqText(args.content);
  const given = await chatsGiven(c);
  if (content) await deps.book.edit(id, () => ({ text: content })); // first: with the requirement there, its text is as well
  const q = (await deps.book.change({ kind: 'add', id, name, now }, ...(given ? [{ kind: 'join', id, members: given.entities }] : joins(caller, id)))).list.find((x) => x.id === id);
  if (!q) refuse('FULL', t.full); // others were added at the same moment
  if (given) {
    const { missing, entities } = given;
    const n = q.members.length;
    const left = entities.length - n;
    return {
      id, name, state: 'open', conversations_joined: n, ...(missing.length ? { not_found: missing } : {}),
      next: [t.nextFor(n), left > 0 && t.nextLeft(left), missing.length && t.nextMissing, caller.shared && !isIn(caller, q) && t.nextNotHere].filter(Boolean).join(' '),
    };
  }
  const joined = isIn(caller, q);
  return { id, name, state: 'open', this_conversation_joined: joined, next: [t.nextCreated, joins(caller, id).length > 0 && !joined && t.nextElsewhere].filter(Boolean).join(' ') };
}

async function edit(c) {
  const { args, deps, t } = c;
  const q = pick(c);
  if (args.name === undefined && args.content === undefined) refuse('INVALID_ARGS', t.noChange);
  const name = args.name === undefined ? q.name : cleanReqName(args.name);
  if (!name) refuse('INVALID_ARGS', t.noName);
  const text = c.info.get(q.id)?.text || '';
  const content = args.content === undefined ? text : cleanReqText(args.content);
  const before = { ...(name === q.name ? {} : { name: q.name }), ...(content === text ? {} : { content: text }) };
  if ('content' in before) await deps.book.edit(q.id, () => ({ text: content }));
  if ('name' in before) await deps.book.change({ kind: 'rename', id: q.id, name });
  const changed = Object.keys(before).length > 0;
  return { id: q.id, name, changed, ...(changed ? { before } : {}), next: changed ? t.nextEdited : t.nextSame };
}

async function join(c) {
  const { caller, deps, t } = c;
  const q = pick(c);
  if (q.doneAt) refuse('DONE', t.isDone);
  const given = await chatsGiven(c);
  if (given) {
    const { missing, entities } = given;
    if (!entities.length) refuse('NOT_FOUND', t.unknownChats);
    const { changed, list } = await deps.book.change(...entities.map((entityId) => ({ kind: 'assign', entityId, id: q.id })));
    const now = list.find((x) => x.id === q.id)?.members || [];
    const n = entities.filter((e) => now.includes(reqMemberKey(e))).length;
    if (!n) refuse('FULL', t.fullOne);
    return { id: q.id, name: q.name, changed, conversations_joined: n, ...(missing.length ? { not_found: missing } : {}), next: [changed ? t.nextPut(n) : t.nextSame, missing.length && t.nextMissing].filter(Boolean).join(' ') };
  }
  if (!caller.entity) refuse('CANNOT_JOIN', caller.chat === 'main' || caller.chat === 'group' ? t.cannotJoin : t.unknownChat);
  const was = openReqs(c.list).find((x) => isIn(caller, x));
  const { changed } = await deps.book.change({ kind: 'assign', entityId: caller.entity, id: q.id });
  if (!changed && !isIn(caller, q)) refuse('FULL', t.fullOne);
  return { id: q.id, name: q.name, changed, next: changed ? [t.nextJoined, was && t.nextMoved(was.name)].filter(Boolean).join(' ') : t.nextSame };
}

/** A card as Cindy takes it. `more`: which call may still change it, or takes its place. */
const cardMessage = (callId, card, more = {}) => ({ type: 'card-update', callId, v: 2, ...card, ...more });

async function report(c) {
  const { args, caller, callId, deps, lang, now, t } = c;
  const summary = cleanReqText(args.summary, REQ_REPORT_MAX);
  if (!summary) refuse('INVALID_ARGS', t.noSummary);
  const q = pick(c);
  if (q.doneAt) return { id: q.id, name: q.name, state: 'done', changed: false, next: t.nextWasDone };
  // Handed in once more it waits from now on, not since the first time.
  await deps.book.change(...joins(caller, q.id), { kind: 'resume', ids: [q.id] }, { kind: 'review', ids: [q.id], now });
  const before = c.info.get(q.id)?.report;
  // The owner does not see this conversation when it is a buddy's in a group: nobody would find a card there.
  const asks = caller.chat !== 'group' && await shows(deps, cardMessage(callId, reqCard({ state: 'waiting', id: q.id, name: q.name, color: q.color, report: summary, now, lang })));
  if (asks && before?.callId && before.callId !== callId && before.sessionId === caller.id) {
    await shows(deps, cardMessage(before.callId, reqCard({ state: 'moved', name: q.name, color: q.color, now, lang }), { sourceCallId: callId, supersededBy: callId }));
  }
  const by = caller.companionId ? { companionId: caller.companionId } : caller.entity ? { entity: caller.entity } : {};
  await deps.book.edit(q.id, () => ({ report: { text: summary, at: now, ...by, ...(asks ? { callId, sessionId: caller.id } : {}) } }));
  return { id: q.id, name: q.name, state: 'review', changed: true, next: caller.shared ? t.nextReportedHere : asks ? t.nextReported : t.nextAsk };
}

/** Whether Cindy took it. */
async function shows(deps, msg) {
  try {
    const r = await deps.post(msg);
    return !r || r.ok !== false;
  } catch (_) {
    return false;
  }
}

// ── What the owner said ──

/** A choice of several on a question card is kept as a JSON list. */
function unlisted(text) {
  if (!/^\s*\[[\s\S]*\]\s*$/.test(text)) return text;
  try {
    const list = JSON.parse(text);
    return Array.isArray(list) && list.every((x) => typeof x === 'string') ? list.join('\n') : text;
  } catch (_) {
    return text;
  }
}

/** What the owner said to Cindy itself in a group chat, which is passed on to the task it is about. */
function passedOn(m) {
  const { autoReviewUserText: r } = markOf(m);
  const { groupRequest, groupThread } = originOf(m);
  if (m.role !== 'user' || byOther(m) || !(groupRequest || groupThread) || !isObj(r) || r.kind !== 'agent-request' || !isObj(r.request) || r.request.plainBody !== true) return '';
  return typeof r.request.delegatedText === 'string' ? r.request.delegatedText : '';
}

/**
 * What the owner said in a message, each with the question it answers ('' for none): [{ text, ask }]. On a question card every answer has its
 * own. In what they wrote quoted lines are somebody else's: an answer to a question comes back with the question above it.
 */
function repliesIn(m) {
  if (m.role === 'ask_user') {
    const card = isObj(m.content) ? m.content : {};
    if (card.status !== 'answered' || card.answeredBy?.kind !== 'owner' || !isObj(card.answers)) return [];
    const questions = Array.isArray(card.questions) ? card.questions.filter(isObj) : [];
    const asked = (key) => questions.find((q) => [q.id, q.question, q.header].includes(key))?.question || key;
    return Object.entries(card.answers).filter(([, v]) => typeof v === 'string').map(([key, v]) => ({ text: unlisted(v), ask: asked(key) }));
  }
  const words = ownWords(m) || passedOn(m);
  if (words.startsWith(UNSEEN)) return [];
  const out = [{ text: '', ask: '' }];
  for (const line of words.split('\n')) {
    const part = /^\s*>/.test(line) ? 'ask' : 'text';
    if (part === 'ask' && out[out.length - 1].text.trim()) out.push({ text: '', ask: '' });
    out[out.length - 1][part] += `${line}\n`;
  }
  return out.map(({ text, ask }) => ({ text: unlisted(text.trim()), ask }));
}
const saidWhen = (m) => (m.role === 'ask_user' && markOf(m).autoReviewUserText?.acceptedAt) || Date.parse(m.createdAt) || 0;

/** The text of a message, whoever wrote it. */
function textOf(m) {
  const { content: x } = isObj(m) ? m : {};
  if (Array.isArray(x)) return x.map((b) => (isObj(b) && typeof b.text === 'string' ? b.text : '')).join('\n');
  return typeof x === 'string' ? x : isObj(x) && typeof x.text === 'string' ? x.text : '';
}

/** A text for comparing: without blanks, quotation marks and case. */
const bare = (text) => String(text).normalize('NFKC').toLowerCase().replace(/[\s"'`“”‘’「」『』*_~]+/g, '');

/** The sentences of a text for comparing: [{ text, asks: a question }]. */
function sentences(text) {
  return String(text).normalize('NFKC').split(/(?<=[。!?;\n]|\.(?=\s|$))/).map(bare)
    .map((s) => ({ text: s.replace(/[。!?;.,、]+$/, ''), asks: /\?[!?]*$|(?:吗|(?<![这那])么)[。!?;.]*$/.test(s) })).filter((s) => s.text);
}

/** How a quote stands to what was said: 'yes' (whole sentences of it), 'asks' (questions), 'part' (of a sentence) or 'no'. */
export function quoteIn(quote, said) {
  const q = sentences(quote);
  const all = sentences(said);
  if (!q.length) return 'no';
  const at = all.findIndex((_, i) => q.every((s, j) => all[i + j]?.text === s.text));
  if (at >= 0) return all.slice(at, at + q.length).every((s) => s.asks) ? 'asks' : 'yes';
  return all.map((s) => s.text).join('').includes(q.map((s) => s.text).join('')) ? 'part' : 'no';
}

// Whether a sentence of the owner's means that it is done. Said in so many words it does, unless something in it holds it back; a bare yes
// only when that was the question. What cannot be told is asked again: one more question costs less than one marked done too soon.
const OF_DONE = /完成|验收|做完|完工|收工|通过(?![^，。,.!！\s了吧啦])|\b(?:done|accept(?:ed)?|approved?|completed?|finish(?:ed)?|close (?:it|this))\b/i;
const HELD = new RegExp([
  '不(?!用|错|必|需|改|动|变|客气)', '没(?!有?(?:问题|什么|啥|毛病|意见|事))', '未', '别(?!的|处|人)', '还(?:要|得|差|有)', '先(?:等|看|改|放|把)', '等(?:等|下|一|我|会|到)', '(?<!不用|不必|不要|无需|不需要)再',
  '但(?!愿)', '只是', '除了', '除非', '如果', '要是', '什么时候', '多久', '几点', '怎么', '为什么', '为啥',
  '\\b(?:not?(?! (?:problem|more|further|other|issues?)\\b)|never|but|except|unless|until|if|how|why|what|wait|hold|later|yet|before|first)\\b', 'n[\'’]t\\b', '\\b(?:when|once|after)\\b(?! (?:you|it|they|that|everything|all)\\b)',
].join('|'), 'i');
const YES = /^(?:(?:可以|没有?问题|没毛病|好|行|是|对|嗯|要|标|过|通过|同意|确认|不错|谢谢|辛苦)[的了啊呀吧哦啦呢哈]*|(?:ok|okay|yes|yep|yeah|sure|fine|agreed|confirmed|good|great|perfect|right|please|thanks|thank you|looks good|all good|go ahead|do it|lgtm)(?![a-z])|[👍👌✅\u{1F3FB}-\u{1F3FF}\uFE0F]|[\s，,、。.!！~]|\((?:推荐|recommended)\)|（推荐）)+$/iu;
const ASKED = /标[成为记]?.{0,3}完成|验收|算.{0,3}完成|完成了?吗|mark.{0,40}done|accept|is\s*(?:it|this)\s*done/i;

/** 'yes', 'held' (a change, a wait, a condition, a no), or 'vague'. `question`: what it answers. */
export function yesIn(words, question = '') {
  if (HELD.test(words)) return 'held';
  return OF_DONE.test(words) || (YES.test(words) && ASKED.test(question)) ? 'yes' : 'vague';
}

/** A sentence without whom it is said to: a buddy's name says nothing about the work. */
async function unaddressed(c, words) {
  if (!words.includes('@')) return words;
  const names = [...((await lookAround(c))?.entities.values() || [])].filter((e) => e.kind === 'companion' && e.name).map((e) => e.name).sort((a, b) => b.length - a.length);
  return names.reduce((text, name) => text.replaceAll(`@${name}`, ' '), words).replace(/@\S+/g, ' ').trim();
}

/** Whether words name another requirement and not this one. They are the owner's: to say so gives nothing away in a group. */
function isOfAnother(c, q, words) {
  const text = bare(words);
  return !text.includes(bare(q.name)) && openReqs(c.list).some((x) => x.id !== q.id && text.includes(bare(x.name)));
}

/** What the agent asked last before then, '' for no question. */
async function askedBefore(c, at) {
  const [last] = await c.deps.messages(c.caller.id, { roles: ['assistant'], limit: 1, to: at });
  return sentences(textOf(last)).filter((s) => s.asks).pop()?.text || '';
}

/** What the owner said that counts: since it was last handed out or taken up again. Without a hand-out what it was written down for counts too. */
function saidOf(c, q, rows) {
  const last = sendsOf(c, q).filter((s) => !s.error).slice(-1)[0];
  const since = Math.max(last?.at || 0, q.since || 0, last ? 0 : q.createdAt);
  const said = rows.flatMap((m) => repliesIn(m).map((x) => ({ ...x, at: saidWhen(m) }))).filter((x) => x.text);
  const after = said.filter((x) => x.at >= since);
  const for_ = last || q.since ? null : said.find((x) => x.at < since && since - x.at <= BEFORE_MS);
  return for_ ? [...after, for_] : after;
}

async function accept(c) {
  const { args, caller, callId, deps, lang, now, t } = c;
  const q = pick(c, { waiting: true });
  if (q.doneAt) return { id: q.id, name: q.name, state: 'done', changed: false, next: t.nextWasDone };
  const words = typeof args.owner_said === 'string' ? args.owner_said.trim() : '';
  const how = caller.shared ? t.byWord : t.byCard;
  if (!words) refuse('ASK_FIRST', t.noWords);
  const found = new Set();
  try {
    const said = saidOf(c, q, await deps.messages(caller.id, { roles: ['user', 'ask_user'], limit: SAID_ROWS }));
    const plain = await unaddressed(c, words);
    let looks = 0;
    for (const x of said) {
      let stands = quoteIn(words, x.text);
      if (stands === 'yes') {
        const question = x.ask || (yesIn(plain) === 'vague' && looks++ < QUESTIONS_LOOKED ? await askedBefore(c, x.at) : '');
        stands = isOfAnother(c, q, `${plain} ${question}`) ? 'other' : yesIn(plain, question);
      }
      found.add(stands);
      if (stands === 'yes') break;
    }
  } catch (_) {
    refuse('TRY_LATER', t.unread);
  }
  if (!found.has('yes')) refuse('NOT_SAID', t[['other', 'held', 'vague', 'asks', 'part'].find((x) => found.has(x)) || 'no'], how);
  await deps.book.change({ kind: 'accept', ids: [q.id], now });
  const { callId: card, sessionId } = c.info.get(q.id)?.report || {};
  if (card && sessionId === caller.id) {
    await shows(deps, cardMessage(card, reqCard({ state: 'accepted', id: q.id, name: q.name, color: q.color, at: now, since: q.reviewAt || 0, now, lang }), { sourceCallId: callId }));
  }
  return { id: q.id, name: q.name, state: 'done', changed: true, owner_said: words.slice(0, 200), next: t.nextAccepted };
}

/** What each tool can do. `chat`: only in a conversation; `anyone`: also in a turn that somebody else began. */
const ACTIONS = {
  [REQ_READ]: { list: { run: tellList }, get: { run: tellOne, anyone: true } },
  [REQ_WRITE]: { create: { run: create }, edit: { run: edit }, join: { run: join, chat: true }, report: { run: report, chat: true, anyone: true }, accept: { run: accept, chat: true } },
};

/**
 * One call: { ok: true, result } or { ok: false, errorCode, message }; every result has `next`, what the agent does now, and every refusal says what
 * to do instead. `args` and `session`: takeSession's; `callId`: Cindy's number for it, which its card goes by. `deps`:
 *  book                 ReqBook (book.js)
 *  now(), lang()        the time (ms); 'zh' or 'en', which the owner reads (or a promise of it)
 *  who(id)              a conversation as the office has it: { entity: 'task:…' or 'session:…', '' when the list cannot hold it, chat: 'main',
 *                       'group', 'side' or '' (host/sessions.js chatOf), companionId }, null for one it does not know
 *  messages(id, { roles, limit, to })  its latest messages as get_chat_history has them, the last one first; `to`: those before then (ms)
 *  asked(m)             what a message asks a buddy in a group chat (host/handed.js groupMessage): { group, root, … }, or null
 *  office()             { entities, groups } as the pages have them (office/model.js, the snapshot's groups), or null
 *  issueOf(q)           the key of the board's issue behind a requirement, '' for none
 *  send({ id, to, say, again, known, issue })  hands one out, as a page's req-send does (handout.js): { ok, error }
 *  goOn(token, text)    Cindy's own way to say something in the conversation of a card that was pressed (cindy.agent.run): { ok }
 *  post(msg)            to Cindy: a card, or the answer to a click
 */
export async function runReqTool(tool, args, { session = '', callId = '' }, deps) {
  const lang = await langOf(deps);
  const t = WORDS[lang];
  const input = isObj(args) ? args : {};
  const actions = ACTIONS[tool] || {};
  const act = Object.hasOwn(actions, String(input.action)) ? actions[input.action] : null;
  try {
    if (!act) refuse('INVALID_ARGS', t.action(Object.keys(actions).join(lang === 'en' ? ', ' : '、')));
    if (act.chat && !session) refuse('NO_CONVERSATION', t.noChat);
    const caller = await callerOf(session, deps, t);
    if (caller.guest && !act.anyone) refuse('NOT_THE_OWNER', t.notOwner);
    const [list, info] = await Promise.all([deps.book.list(), deps.book.info()]);
    return { ok: true, result: await act.run({ args: input, caller, callId, deps, info, lang, list, now: deps.now(), t }) };
  } catch (e) {
    if (e instanceof Refusal) return { ok: false, errorCode: e.code, message: e.message };
    throw e;
  }
}

// ── The card's buttons ──

/** Where what the owner wrote on a card goes: to the buddy whose conversation with them it is in, else into that conversation. */
function backTo(who) {
  if (who?.chat === 'main' && who.companionId) return { kind: 'buddy', companionId: who.companionId };
  return who?.entity ? { kind: 'chat', entity: who.entity } : null;
}

/** Sends what the owner wrote back into the conversation of the card, and the requirement goes on: '' or what went wrong. */
async function sendBack({ q, item, say, session, token, lang, deps }) {
  const who = await Promise.resolve(deps.who(session)).catch(() => null);
  const to = backTo(who);
  const issue = deps.issueOf(q);
  // It has had the text when the requirement was handed to it.
  const known = item.sends.some((s) => !s.error && s.at > (item.textAt || 0) && (s.sessionId === session || (to?.kind === 'buddy' ? s.kind === 'buddy' && s.companionId === to.companionId : Boolean(to) && s.entity === to.entity)));
  if (to) {
    const r = await deps.send({ id: q.id, to, say, again: true, known, issue });
    if (r?.ok) return '';
    if (r?.error !== 'TARGET_UNAVAILABLE') return r?.error || 'FAILED';
  }
  // Cindy itself reaches every conversation that has a card.
  const r = await deps.goOn(token, reqMessage({ id: q.id, name: q.name, text: item.text, say, issue, again: true, known, lang }));
  if (!r?.ok) return 'TARGET_UNAVAILABLE';
  await deps.book.change({ kind: 'again', id: q.id, now: deps.now(), ...(to?.kind === 'chat' ? { members: [to.entity] } : {}) });
  return '';
}

/**
 * A button of a card was pressed (Cindy's card-action). Looks first how the requirement stands now, for the card does not follow what is done
 * in the office: accepted there or deleted, it only shows that. Whether it was a button of these cards. `deps` as for runReqTool.
 */
export async function runReqClick(msg, deps) {
  const press = isObj(msg) ? pressedReq(msg.actionId) : null;
  if (!press) return false;
  const answer = (status, note) => (msg.clickId ? shows(deps, { type: 'card-action-ack', clickId: msg.clickId, status, ...(note ? { note } : {}) }) : null);
  await answer('accepted');
  const lang = await langOf(deps);
  const t = WORDS[lang];
  try {
    const [list, info] = await Promise.all([deps.book.list(), deps.book.info()]);
    const now = deps.now();
    const q = list.find((x) => x.id === press.id);
    const item = info.get(press.id) || { text: '', sends: [] };
    const show = (state, more) => shows(deps, cardMessage(msg.callId, reqCard({ state, id: press.id, name: q?.name, color: q?.color, report: item.report?.text, now, lang, ...more })));
    // Accepted in the office it does not say since when it had waited: since it was handed in.
    const stands = (x) => (x.doneAt ? show('accepted', { at: x.doneAt, since: item.report?.at || 0 }) : show(x.reviewAt ? 'waiting' : 'open'));
    const full = openReqs(list).length >= REQ_MAX;
    if (!q) await show('gone');
    else if (press.act === 'accept' && q.doneAt) await stands(q);
    else if (press.act === 'accept') {
      await deps.book.change({ kind: 'accept', ids: [q.id], now });
      await show('accepted', { at: now, since: q.reviewAt || 0 });
    } else if (press.act === 'undo') {
      if (q.doneAt && full) await answer('rejected', t.full);
      else if (q.doneAt) await stands((await deps.book.change({ kind: 'unaccept', was: [{ id: q.id, reviewAt: press.since }] })).list.find((x) => x.id === q.id) || q);
      else await stands(q);
    } else if (q.doneAt && full) await answer('rejected', t.full);
    else {
      const say = cleanReqText(msg.prompt, REQ_SAY_MAX);
      const wrong = await sendBack({ q, item, say, session: String(msg.sessionId || ''), token: msg.userActionToken, lang, deps });
      if (wrong) await answer('rejected', { TARGET_UNAVAILABLE: t.unreachable, DELIVERY_UNCERTAIN: t.unsure, FULL: t.full }[wrong] || t.notSent);
      else await show('again', { line: say });
    }
  } catch (_) {
    await answer('rejected', t.failed);
  }
  return true;
}
