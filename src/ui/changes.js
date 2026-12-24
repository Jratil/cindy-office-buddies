// What is new: the changes of each version in the words of whoever uses the office, and who hears of them after an update.
// All of it comes with the package; nothing is fetched.

/** Newest first, the first being this version: [a few words, a sentence] each, the same in both languages. */
export const CHANGES = [
  {
    version: '0.2.0',
    zh: [
      ['需求', '把做同一件事的会话归到一起，从左边缘的小把手随时看进展。群聊里派出去的活会自动归好。'],
      ['会议室', '就在你的办公室旁边。一起做事的人不时来开个短会，你也可以自己叫人来。'],
      ['四个小角落', '健身角、小花园、乒乓球台、收发角。不想要的在「更多」→「显示哪些」里关掉。'],
      ['右键菜单', '在办公室里点右键：只看某个人或项目、归到需求、叫人开会。双击小人直接打开对话。'],
      ['一屏看到更多', '项目按窗口宽度自动排开，每个铺一块印着名字的地毯。办公室大小也能调。'],
      ['白板便签', '点一下白板，给自己写一句提醒。'],
      ['Multica 看板', '可选，默认关闭。在办公室里看 Multica 任务、写评论，或者交给 Cindy 开一个会话去做。'],
    ],
    en: [
      ['Requirements', 'Group the conversations that work on one thing and follow them from the handle on the left edge. Work sent out from a group chat is grouped by itself.'],
      ['Meeting room', 'Next to your own office. People who work together hold a short stand-up there now and then, and you can call one.'],
      ['Four corners', 'A gym, a garden, table tennis and a post corner. Switch off what you do not want under More → What is shown.'],
      ['Right-click menu', 'Right-click in the office to look at one person or project only, sort them into a requirement or call a meeting. Double-click someone to open their conversation.'],
      ['More in one view', 'Projects spread over the width of the window, each on a mat with its name. The office can be drawn bigger or smaller.'],
      ['Whiteboard notes', 'Click the whiteboard to leave yourself a reminder.'],
      ['Multica board', 'Optional and off by default: read issues, comment, or start a task from an issue without leaving the office.'],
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

/** The version that ran here last, by what is kept (/kv), when this one came after it; null when nothing is new, or all of it is. */
export function updatedFrom(kept) {
  const last = isVersion(kept.version) ? kept.version : Array.isArray(kept.seen) && kept.seen.length ? BEFORE : THIS_VERSION;
  return isLater(THIS_VERSION, last) ? last : null;
}

/** The few words for everything that came after the version `from`. */
export const newsNames = (from, lang, list = CHANGES) => list.filter((c) => isLater(c.version, from)).flatMap((c) => c[lang].map(([name]) => name));
