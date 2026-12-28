// What is new: the changes of each version in the words of whoever uses the office, and who hears of them after an update.
// All of it comes with the package; nothing is fetched.

/** Newest first, the first being this version: [a few words, a sentence] each, the same in both languages. `big`: said beside its number. */
export const CHANGES = [
  {
    version: '0.3.1',
    big: true,
    zh: [
      ['办公室重新布置', '伙伴靠窗，工位在下面，休息区窄屏时在中间、宽屏时在右侧，门外有花园。要换回原来的：「更多」→「界面版本」。'],
      ['伙伴弹窗换了样子', '点开小人先说最要紧的一件，再把他的活排成一列。想用原来的：「更多」→「伙伴弹窗」。'],
      ['协作和零散会话各有位置', '一起协作的会话坐在协同作战岛，不属于哪个项目的坐在「零散会话」。名字后面的「?」有说明。'],
      ['群聊按话题归类', '同一话题里的任务归在一起，重复的只列一次，整张卡验收也只针对这个话题。'],
      ['圣诞装饰按时收起', '圣诞节后第三天（28 日）收起，不再挂满整个 12 月，下一个 12 月 1 日再挂出来。'],
      ['最早的布局下线了', '每位伙伴一间房的那一版不再提供，还在用它的会换成新版。'],
    ],
    en: [
      ['A new floor plan', 'Buddies at the windows, desks below, a garden outside. The lounge is between them in a narrow window, on the right in a wide one. The old layout: More → Layout version.'],
      ['Buddy cards with one focus', 'Click someone: the one thing that matters now comes first, then their work in one list. The old one: More → Buddy card.'],
      ['Teams and chats have a place', 'Collaboration teams sit together at the collab island, what belongs to no project under Other conversations. A "?" behind the names says more.'],
      ['Group tasks by thread', 'Tasks from the same thread stay together across buddies and are listed once. Accepting a card applies only to its thread.'],
      ['Christmas ends in time', 'The holiday decor comes down on 28 December, three days after Christmas, and is back on 1 December.'],
      ['The oldest layout is gone', 'That was the one with a room for each buddy. Whoever still used it has the new one now.'],
    ],
  },
  {
    version: '0.2.2',
    zh: [
      ['群里的活逐条验收', '群聊里的每一条单独验收、单独继续做，不用整个群一起。三段都按群列着，验收过的也留得住。'],
      ['继续做写在那一行', '群聊里点「继续做」，就在那一行下面写，直接发到做它的会话。'],
      ['点小人画面不动', '点谁都只从下面弹出详情，办公室停在原处，不再滚动。'],
    ],
    en: [
      ['Group chats one by one', 'Every task from a group chat is accepted and gone on with by itself. All three parts are sorted by group, and what you accepted stays listed.'],
      ['Keep going in place', 'Write what is missing right below the row. It goes to the conversation that did the work.'],
      ['The office stays put', 'Clicking someone opens their details from below and scrolls nothing.'],
    ],
  },
  {
    version: '0.2.1.1',
    zh: [
      ['群聊里的会话能展开了', '点一下不再关掉页面跳走，就地看总结、做了多久和群里的原话，再选打开会话、去群聊或看小人。'],
      ['详情里有群里的原话', '从群聊派出来的活，小人的详情里写着群里是谁、什么时候、怎么说的，也能过去看。'],
      ['让 AI 把会话加成需求', '修好了会话没归进去的问题：把会话链接发给它，说一声加到需求里就行。'],
    ],
    en: [
      ['Group chat rows open', 'Pressing one no longer closes the page: it opens in place, with its summary and what was said in the group chat. From there go to the conversation, the group chat or its person.'],
      ['What was said in the group', 'For work that came from a group chat, the details of a person say who asked for it, when and in which words, and lead there.'],
      ['Requirements from links', 'Fixed: send an agent the links of conversations and ask for a requirement, and they are now put in it.'],
    ],
  },
];

/** The version this is. */
export const THIS_VERSION = CHANGES[0].version;

const BEFORE = '0.1.9'; // the last version that did not note whose changes were told; it noted other things as `seen`

export const isVersion = (v) => typeof v === 'string' && /^\d{1,4}(\.\d{1,4}){1,3}$/.test(v);

/** Whether `a` came after `b`, part by part: 0.1.10 after 0.1.9, 0.1.8.1 after 0.1.8. */
export function isLater(a, b) {
  const [x, y] = [a, b].map((v) => v.split('.').map(Number));
  for (let i = 0; i < 4; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0);
  return false;
}

/** The version that brought new looks, of which the old ones are still there to be used (ui/trycard.js). */
export const LOOKS_SINCE = '0.3.1';

/** The version that ran here last, by what is kept (/kv), when this one came after it; null when nothing is new, or all of it is. */
export function updatedFrom(kept) {
  const last = isVersion(kept.version) ? kept.version : Array.isArray(kept.seen) && kept.seen.length ? BEFORE : THIS_VERSION;
  return isLater(THIS_VERSION, last) ? last : null;
}

/** The few words for everything that came after the version `from`. */
export const newsNames = (from, lang, list = CHANGES) => list.filter((c) => isLater(c.version, from)).flatMap((c) => c[lang].map(([name]) => name));
