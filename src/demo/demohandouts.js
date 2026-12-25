// What there is to the demo's requirements besides their list (demo.js DEMO_REQS): what each is about, whom it was handed to, what an agent
// handed in. In real use the logic page has all that (requirements/book.js tellItem); this stands in for it in the page's memory, and has whoever
// gets one read it and answer after a while.

import { pieceOf } from '../requirements/requirements.js';
import { demoPieces, wordsIn } from './demo.js';

const MIN = 60000;
const HOUR = 60 * MIN;
const KEPT = 5; // hand-outs kept of one, as the logic page has it
// So long after it was handed out it is read, and answered.
const SEEN_MS = 4000;
const DONE_MS = 40000;

const BEAN = 'demo-buddy-doudou';
const ABOUT = {
  demologs: {
    text: '每周一把上周的构建整理成一页：成功率、失败原因、最慢的三步。',
    sends: [{ kind: 'buddy', companionId: BEAN, ago: 52 * MIN, went: 43 * MIN }],
    report: { text: '这周共构建 128 次，失败 3 次，原因都列在表里。最慢的三步也排出来了：第一步可以拆成并行，大约省 4 分钟。表格放在 docs/builds.md，下周一会自动更新。', ago: 9 * MIN, companionId: BEAN },
  },
  demodark: { text: '所有页面的深色模式都对得上设计稿，对比度达标，截图也一起换掉。' },
  demopromo: {
    text: '60 秒以内，讲清楚三件事：谁在忙、谁在等你、怎么派活。配字幕，竖版和横版各一份。',
    sends: [{ kind: 'group', companionId: 'demo-buddy-apricot', group: { key: 'gdemo1', name: '活动报名页改版' }, ago: 35 * MIN }],
  },
  demoxmas: { text: '办公室从 12 月起自动挂上彩灯和圣诞树，不想要可以关掉。', report: { text: '圣诞装饰开关加好了，选择会记在插件存储里。', ago: 2 * HOUR + 5 * MIN } },
};

export class DemoHandouts {
  constructor(lang = 'zh', now = Date.now()) {
    this.lang = lang;
    this.start = { model: '', permission: 'ask' };
    this.pieces = demoPieces(lang);
    this.items = new Map(Object.entries(ABOUT).map(([id, { text, sends = [], report }]) => [id, this.said({
      text,
      sends: sends.map(({ ago, went, ...h }) => ({ ...h, at: now - ago, seenAt: now - ago + SEEN_MS, ...(went ? { endAt: now - ago + went } : { goes: true }) })),
      ...(report ? { report: { text: report.text, at: now - report.ago, ...(report.companionId ? { companionId: report.companionId } : {}) } } : {}),
    })]));
    this.map();
  }

  /** One of them in the demo's language. What was typed is no text of the demo's, and stays. */
  said(item) {
    const tr = wordsIn(this.lang);
    const { text, sends, report } = item;
    return {
      ...item, text: tr(text),
      sends: sends.map((h) => (h.group ? { ...h, group: { ...h.group, name: tr(h.group.name) } } : h)),
      ...(report ? { report: { ...report, text: tr(report.text) } } : {}),
    };
  }

  map() {
    this.sends = new Map([...this.items].map(([id, x]) => [id, x.sends]));
  }

  put(id, fields) {
    this.items.set(id, { text: '', sends: [], ...this.items.get(id), ...fields });
    this.map();
  }

  /** The words the demo gave them, in another language. */
  relabel(lang) {
    if (lang === this.lang) return;
    this.lang = lang;
    this.pieces = demoPieces(lang);
    this.items = new Map([...this.items].map(([id, x]) => [id, this.said(ABOUT[id] ? this.original(id, x) : x)]));
    this.map();
  }

  /** The Chinese of what is still as the demo gave it, in either language. */
  original(id, x) {
    const { text, sends = [], report } = ABOUT[id];
    const same = (a, b) => a === b || a === wordsIn('en')(b);
    return {
      ...x, ...(same(x.text, text) ? { text } : {}),
      sends: x.sends.map((h, i) => (h.group && sends[i]?.group && same(h.group.name, sends[i].group.name) ? { ...h, group: sends[i].group } : h)),
      ...(x.report && report && same(x.report.text, report.text) ? { report: { ...x.report, text: report.text } } : {}),
    };
  }

  /** The demo's clock was moved by so many ms: everything is as long ago as it was. */
  shift(by) {
    if (!by) return;
    const moved = (o, ...keys) => ({ ...o, ...Object.fromEntries(keys.filter((k) => o[k]).map((k) => [k, o[k] + by])) });
    this.items = new Map([...this.items].map(([id, x]) => [id, { ...x, sends: x.sends.map((h) => moved(h, 'at', 'seenAt', 'endAt')), ...(x.report ? { report: moved(x.report, 'at') } : {}) }]));
    this.map();
  }

  /** What became of those handed out here by `now`. */
  goOn(now) {
    let changed = false;
    for (const [id, x] of this.items) {
      const sends = x.sends.map((h) => {
        if (h.goes || h.endAt || now < h.at + (h.seenAt ? DONE_MS : SEEN_MS)) return h;
        changed = true;
        return h.seenAt ? { ...h, endAt: now } : { ...h, seenAt: now };
      });
      if (sends.some((h, i) => h !== x.sends[i])) this.items.set(id, { ...x, sends });
    }
    if (changed) this.map();
  }

  write(id, text) { this.put(id, { text }); }

  /** One handed out: noted, and the change to the list that goes with it. In a group chat that has a card itself it is only said. */
  send({ id, to }, now) {
    if (pieceOf(id)) return { kind: 'again', id, now };
    const { kind, companionId, group, entity } = to;
    const project = kind === 'new' ? to.project.split('/').pop() : undefined;
    const sent = Object.fromEntries(Object.entries({ kind, companionId, group, entity, project, at: now }).filter(([, v]) => v !== undefined));
    this.put(id, { sends: [...(this.items.get(id)?.sends || []), sent].slice(-KEPT) });
    return { kind: 'again', id, now, ...(entity ? { members: [entity] } : {}) };
  }

  /** What a new conversation starts with. Cindy asks for the model in real use; here the other one is taken. */
  choose({ set, permission }) {
    this.start = set === 'permission' ? { ...this.start, permission } : { ...this.start, model: this.start.model ? '' : 'claude-sonnet-5-6' };
    return this.start;
  }
}

/** What the demo's group chats said that somebody is at: by the id of the task or of the buddy's chat. `lane`: that chat, where a buddy was asked. */
const SAID = {
  'demo-t9': { by: '小何', ago: 3 * HOUR, text: '@Cindy 设计稿里的颜色变量改过一轮了，帮忙同步到代码里，名字保持不变。' },
  'demo-t11': { by: '小何', ago: 42 * MIN, lane: 'demo-s21', buddy: 'demo-buddy-apricot', text: '@阿杏 报名页里按钮和输入框的间距不统一，先把设计规范里的间距和图标大小理一遍吧。\n\n- 间距都用 8 的倍数\n- 图标大小只留三档\n- 旧写法列一张对照表，大家改的时候照着来' },
  'demo-t18': { by: '小林', ago: 26 * MIN, lane: 'demo-s22', buddy: 'demo-buddy-xiaoman', text: '@小满 活动当天要是下雨就改到室内，报名页能不能提前三天显示天气？' },
  'demo-s21': { by: '小林', ago: 11 * MIN, lane: 'demo-s21', buddy: 'demo-buddy-apricot', text: '@阿杏 手机号填错时只有一个红框，看不出哪里错了，提示能写清楚一点吗？' },
  'demo-s22': { by: '小何', ago: 31 * MIN, lane: 'demo-s22', buddy: 'demo-buddy-xiaoman', text: '@小满 上周的报名转化率有数了吗？周会上要用。' },
  'demo-s23': { by: '小林', ago: 34 * MIN, lane: 'demo-s23', buddy: BEAN, text: '@豆豆 场地还剩多少名额？报名页上的数字好像没更新。' },
  'demo-s7': { by: '姐姐', ago: 2 * HOUR, lane: 'demo-s7', buddy: BEAN, text: '@豆豆 周六中午聚餐，在群里提醒一下大家。' },
};

/** As the logic page answers it (host/asked.js); the demo has nothing to open. */
export function demoAsked(id, lang = 'zh', now = Date.now()) {
  const tr = wordsIn(lang);
  const x = SAID[id];
  return { ok: true, asked: x ? { by: tr(x.by), text: tr(x.text), at: now - x.ago, group: null, itself: !x.lane, url: '', open: { kind: 'session', sessionId: x.lane || id, ...(x.buddy ? { fallbackCompanionId: x.buddy } : {}) } } : null };
}
