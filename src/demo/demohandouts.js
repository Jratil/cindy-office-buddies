// What there is to the demo's requirements besides their list (demo.js DEMO_REQS): what each is about, whom it was handed to, what an agent
// handed in. In real use the logic page has all that (requirements/book.js tellItem); this stands in for it in the page's memory, and has whoever
// gets one read it and answer after a while.

import { groupOfCard } from '../requirements/requirements.js';
import { wordsIn } from './demo.js';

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
    if (groupOfCard(id)) return { kind: 'again', id, now };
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
