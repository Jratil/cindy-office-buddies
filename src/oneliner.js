// "What are you doing?" — one first-person sentence per character, built only from host
// status fields (status / workingPhase / summary / interactions / reply). No model calls.

import { truncateText, formatDuration } from './util.js';

const PHASE_ZH = {
  thinking: '我在想办法',
  replying: '我在写回复',
  'reading-file': '我在翻文件',
  'saving-file': '我在改文件',
  searching: '我在搜资料',
  'searching-files': '我在找文件',
  'reading-web': '我在看网页',
  testing: '我在跑测试',
  checking: '我在做检查',
  compacting: '我在整理记忆，上下文快满了',
  processing: '我在忙',
};

const PHASE_EN = {
  thinking: "I'm thinking it through",
  replying: "I'm writing a reply",
  'reading-file': "I'm reading files",
  'saving-file': "I'm editing files",
  searching: "I'm searching",
  'searching-files': "I'm looking for files",
  'reading-web': "I'm reading the web",
  testing: "I'm running tests",
  checking: "I'm checking things",
  compacting: "I'm tidying my context",
  processing: "I'm busy",
};

const REQ_ZH = {
  question: '有个问题等你回答',
  permission: '要你批准一下',
  plan: '计划写好了，等你过目',
  other: '有件事要你在 Cindy 里确认',
};

const REQ_EN = {
  question: 'I have a question for you',
  permission: 'I need your approval',
  plan: 'My plan is ready for review',
  other: 'Something needs your confirmation in Cindy',
};

/** Friendlier names for tool approvals (titles are tool names). */
const TOOL_ZH = {
  bash: '运行命令', write: '写文件', edit: '改文件', multiedit: '改文件', read: '读文件', notebookedit: '改笔记本',
  webfetch: '访问网页', websearch: '搜索网页', send_email: '发邮件', sendemail: '发邮件', apply_patch: '改文件',
};
const TOOL_EN = {
  bash: 'run a command', write: 'write a file', edit: 'edit a file', multiedit: 'edit files', read: 'read a file', notebookedit: 'edit a notebook',
  webfetch: 'open a web page', websearch: 'search the web', send_email: 'send an email', sendemail: 'send an email', apply_patch: 'edit files',
};

export function friendlyRequestTitle(req, lang = 'zh') {
  if (!req || !req.title) return '';
  if (req.kind !== 'permission') return req.title;
  const key = String(req.title).toLowerCase().replace(/^mcp__[^_]+__/, '');
  const table = lang === 'en' ? TOOL_EN : TOOL_ZH;
  return table[key] || req.title;
}

function waited(entity, now, zh, before = '') {
  const since = entity.lastActivityAt;
  if (!since || now - since < 60000) return '';
  const sep = /[？?！!。.]$/.test(before) ? (zh ? '' : ' ') : zh ? '，' : ', ';
  return zh ? `${sep}已等 ${formatDuration(now - since, 'zh')}` : `${sep}waiting ${formatDuration(now - since, 'en')}`;
}

function quote(s, zh) {
  return zh ? `「${s}」` : `“${s}”`;
}

/** Words that mean "finished" in a reply's opening. */
const SAYS_DONE = /(做完|完成|搞定|改完|写完|弄完|跑完|修完|处理完|整理完|弄好|写好|改好|整理好|\bdone\b|\bfinished\b|\bcompleted?\b)/i;

/** Add the closing mark unless the sentence already ends with one (no "配色？。"). */
function finish(s, end) {
  return /[。.！!？?…]$/.test(s) ? s : s + end;
}

/** "（在「群名」里）" when the buddy's state comes from one of their IM chats. */
function viaChat(entity, zh) {
  if (!entity.via) return '';
  const t = truncateText(entity.via, 16);
  return zh ? `（在${quote(t, zh)}里）` : ` (in ${quote(t, zh)})`;
}

/**
 * Build the sentence. `entity` uses the normalized model shape (see model.js); `activityLabel`
 * is the localized rest activity for idle characters (optional).
 */
export function describeEntity(entity, opts = {}) {
  const lang = opts.lang === 'en' ? 'en' : 'zh';
  const zh = lang === 'zh';
  const now = opts.now || Date.now();
  const sep = zh ? '，' : ', ';
  const end = zh ? '。' : '.';
  const title = entity.title ? truncateText(entity.title, 24) : '';

  // An empty desk: nobody is there to speak, so describe the desk instead.
  if (entity.quiet) {
    const quietFor = entity.lastActivityAt ? formatDuration(now - entity.lastActivityAt, lang) : '';
    if (zh) return (quietFor ? `已经 ${quietFor}没动静了` : '好一阵没动静了') + '，工位先给它留着' + end;
    return (quietFor ? `Quiet for ${quietFor}` : 'Quiet for a while') + ' — the desk is kept for when work comes back' + end;
  }

  switch (entity.status) {
    case 'running': {
      const phases = zh ? PHASE_ZH : PHASE_EN;
      let s = entity.phase && phases[entity.phase] ? phases[entity.phase] : null;
      if (!s) {
        if (entity.kind === 'companion') s = entity.via ? (zh ? `我在${quote(truncateText(entity.via, 16), zh)}里忙` : `I'm busy in ${quote(truncateText(entity.via, 16), zh)}`) : zh ? '我在干活' : "I'm working";
        else s = title ? (zh ? `我在处理${quote(title, zh)}` : `I'm working on ${quote(title, zh)}`) : zh ? '我在干活' : "I'm working";
      }
      if (entity.summary) s += sep + truncateText(entity.summary, 40).replace(/[。.]$/, '');
      if (entity.startedAt && now - entity.startedAt > 60000) {
        s += sep + (zh ? `已经 ${formatDuration(now - entity.startedAt, 'zh')}` : `for ${formatDuration(now - entity.startedAt, 'en')}`);
      }
      return finish(s, end);
    }
    case 'awaiting': {
      const req = (entity.interactions || [])[0];
      const reqs = zh ? REQ_ZH : REQ_EN;
      let s = req ? reqs[req.kind] || reqs.other : entity.summary ? (zh ? '在等你：' : 'Waiting for you: ') + truncateText(entity.summary, 36) : zh ? '在等你回来处理' : 'Waiting for you';
      const title = friendlyRequestTitle(req, lang);
      if (title) s += (zh ? '：' : ': ') + truncateText(title, 36);
      const extra = (entity.interactions || []).length - 1;
      if (extra > 0) s += zh ? `（还有 ${extra} 件）` : ` (+${extra} more)`;
      s += viaChat(entity, zh);
      return finish(s + waited(entity, now, zh, s), end);
    }
    case 'error': {
      if (entity.usageLimit) return finish((zh ? '撞到用量上限了，需要你处理' : 'I hit the usage limit and need you') + viaChat(entity, zh) + waited(entity, now, zh), end);
      if (entity.errorText) return finish((zh ? '我卡住了：' : "I'm stuck: ") + truncateText(entity.errorText, 40) + viaChat(entity, zh), end);
      return finish((zh ? '我卡住了，出了错，需要你看一眼' : 'I hit an error and need you to take a look') + viaChat(entity, zh) + waited(entity, now, zh), end);
    }
    case 'done': {
      // Never say "done" twice ("做完了：「…」做完了：…"): drop a leading "done" from the reply,
      // and skip our prefix when the reply's opening already says it is done.
      const line = entity.reply && entity.reply.firstLine && entity.reply.firstLine.replace(/^\s*(已完成|完成了|做完了|搞定了?|done\b|finished\b)\s*[：:，,!！。.\-—–]*\s*/i, '');
      if (line) {
        if (SAYS_DONE.test(Array.from(line).slice(0, 24).join(''))) return truncateText(line, 48);
        return (zh ? '做完了：' : 'Done: ') + truncateText(line, 48);
      }
      if (title && entity.kind !== 'companion') return (zh ? `${quote(title, zh)}这轮做完了` : `Finished this round of ${quote(title, zh)}`) + end;
      return (zh ? '这轮做完了，等你来看' : 'Done with this round — come take a look') + end;
    }
    case 'offline': {
      const dev = entity.device && entity.device.name;
      if (dev) return (zh ? `我在${quote(dev, zh)}上，那台电脑现在离线` : `I live on ${quote(dev, zh)}, which is offline`) + end;
      return (zh ? '我所在的电脑现在离线' : 'My computer is offline') + end;
    }
    case 'idle':
    default: {
      const act = opts.activityLabel;
      if (act) return (zh ? `手上没活，${act}中` : `Nothing to do — ${act}`) + end;
      return (zh ? '手上没活，歇一会儿' : 'Nothing to do right now') + end;
    }
  }
}
