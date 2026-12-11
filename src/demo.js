// Demo data: fictional buddies, projects and conversations that cover every state, evolving on a
// fixed schedule so screenshots and tests are reproducible. Same snapshot shape as live data.

const MIN = 60000;
const DAY = 24 * 60 * MIN;

const PHASES = ['thinking', 'replying', 'reading-file', 'saving-file', 'searching', 'searching-files', 'reading-web', 'testing', 'checking', 'compacting', 'processing'];

const BUDDIES = [
  { id: 'demo-buddy-apricot', name: '阿杏', description: '前端与设计助理' },
  { id: 'demo-buddy-xiaoman', name: '小满', description: '数据与调研助理' },
  { id: 'demo-buddy-doudou', name: '豆豆', description: '日程和杂事管家' },
  { id: 'demo-buddy-zhou', name: '老周', description: '在旧笔记本上跑长任务', remote: '旧笔记本' },
];

const REPLIES = {
  'demo-buddy-xiaoman': '## 调研结论\n三款笔记应用里只有一款支持离线模式，建议先做只读缓存，细节见下方表格。',
  'demo-buddy-doudou': '周六上午 10 点的羽毛球改到 3 号场，提醒也同步更新了。',
  'demo-buddy-apricot': '首页改版的三套配色都放进设计稿了，第二套对比度最好。',
};

const PROJECTS = [
  {
    path: '/Users/demo/Code/office-buddies',
    name: 'office-buddies',
    tasks: [
      { id: 'demo-t1', title: '像素小人走路动画', base: 'running' },
      { id: 'demo-t2', title: '寻路分摊到多帧', base: 'running' },
      { id: 'demo-t3', title: '暗色主题调色板', base: 'awaiting' },
      { id: 'demo-t4', title: '圣诞装饰开关', base: 'done' },
      { id: 'demo-t5', title: '验收说明初稿', base: 'idle' },
      // Quiet for two days: the desk stays, empty, with a dimmed name tag.
      { id: 'demo-t12', title: '像素字体调研', base: 'idle', quietAge: 2 * DAY },
    ],
  },
  {
    path: '/Users/demo/Code/weather-app',
    name: 'weather-app',
    tasks: [
      { id: 'demo-t6', title: '解析天气预报接口', base: 'error' },
      { id: 'demo-t7', title: '补充单元测试', base: 'running' },
      { id: 'demo-t8', title: '整理构建日志', base: 'done' },
      { id: 'demo-t13', title: '图标素材去重', base: 'done', quietAge: 26 * 60 * MIN },
    ],
  },
  {
    path: '/Users/demo/Code/design-tokens',
    name: 'design-tokens',
    tasks: [
      { id: 'demo-t9', title: '同步 Figma 变量', base: 'idle' },
      { id: 'demo-t10', title: '生成颜色对比报告', base: 'running' },
      { id: 'demo-t11', title: '整理设计规范', base: 'running' },
      // 阿杏 sends it a few seconds in (the little scenes below); an empty desk until then.
      { id: 'demo-t16', title: '导出图标切图', base: 'idle', quietAge: 2 * DAY },
    ],
  },
  {
    // Nobody around for days: only empty desks, drawn after the busy teams.
    path: '/Users/demo/Code/docs-site',
    name: 'docs-site',
    tasks: [
      { id: 'demo-t14', title: '更新安装说明', base: 'idle', quietAge: 3 * DAY },
      { id: 'demo-t15', title: '截图换新', base: 'done', quietAge: 2 * DAY + 5 * 60 * MIN },
    ],
  },
];

/** What digests and tool rows would add for each demo task. */
const TASK_EXTRA = {
  'demo-t1': { phase: 'saving-file', error: { errorText: "ENOENT: no such file or directory, open 'frames/walk-3.png'" } },
  'demo-t2': { phase: 'testing', done: { replyText: '## 寻路完成\n每帧最多展开 900 个节点，30 人同时走也不掉帧。' } },
  'demo-t3': { awaiting: { question: '暗色下状态色用哪一套？', waitingKind: 'question' }, phase: 'reading-file' },
  'demo-t4': { done: { replyText: '圣诞装饰开关加好了，选择会记在插件存储里。' } },
  'demo-t5': { phase: 'replying' },
  'demo-t6': { error: { errorText: 'TypeError: Cannot read properties of undefined (reading "forecast")' } },
  'demo-t7': { phase: 'testing', awaiting: { question: null, waitingKind: 'permission' } },
  'demo-t8': { done: { replyText: '## 日志整理完了\n这周共构建 128 次，失败 3 次，原因都列在表里。' } },
  'demo-t10': { phase: 'reading-file' },
  'demo-t11': { companionId: 'demo-buddy-apricot', phase: 'searching-files' },
  'demo-t16': { companionId: 'demo-buddy-apricot', phase: 'saving-file', done: { replyText: '图标切图导出好了，按尺寸放进了 icons 文件夹。' } },
};

/**
 * The demo in English (the language switch): the same people, ids and schedule, every text
 * translated, so an English office never shows Chinese demo titles.
 */
const EN = {
  阿杏: 'Apricot', 前端与设计助理: 'Front-end and design helper',
  小满: 'Mandy', 数据与调研助理: 'Data and research helper',
  豆豆: 'Bean', 日程和杂事管家: 'Calendar and errands',
  老周: 'Joe', 在旧笔记本上跑长任务: 'Runs long jobs on the old laptop', 旧笔记本: 'Old laptop',
  '## 调研结论\n三款笔记应用里只有一款支持离线模式，建议先做只读缓存，细节见下方表格。': '## Findings\nOnly one of the three note apps works offline; a read-only cache first would be my pick. Details in the table below.',
  '周六上午 10 点的羽毛球改到 3 号场，提醒也同步更新了。': 'Saturday 10 am badminton moved to court 3, and the reminder is updated too.',
  '首页改版的三套配色都放进设计稿了，第二套对比度最好。': 'All three colour schemes for the new home page are in the mock-up; the second has the best contrast.',
  像素小人走路动画: 'Pixel walk animation',
  寻路分摊到多帧: 'Spread pathfinding over frames',
  暗色主题调色板: 'Dark theme palette',
  圣诞装饰开关: 'Holiday decor switch',
  验收说明初稿: 'Draft acceptance notes',
  像素字体调研: 'Pixel font research',
  解析天气预报接口: 'Parse the forecast API',
  补充单元测试: 'Add unit tests',
  整理构建日志: 'Tidy the build logs',
  图标素材去重: 'Dedupe icon assets',
  '同步 Figma 变量': 'Sync Figma variables',
  生成颜色对比报告: 'Colour contrast report',
  整理设计规范: 'Tidy the design guide',
  更新安装说明: 'Update the install guide',
  截图换新: 'Refresh screenshots',
  '## 寻路完成\n每帧最多展开 900 个节点，30 人同时走也不掉帧。': '## Pathfinding done\nAt most 900 nodes per frame; 30 people walking at once keep the frame rate.',
  '暗色下状态色用哪一套？': 'Which status colours for the dark theme?',
  '圣诞装饰开关加好了，选择会记在插件存储里。': 'The holiday decor switch is in; the choice is kept in plugin storage.',
  '## 日志整理完了\n这周共构建 128 次，失败 3 次，原因都列在表里。': '## Logs tidied\n128 builds this week, 3 failed; the reasons are in the table.',
  '这台 Mac': 'This Mac',
  改首页的配色和间距: 'Reworking the home page colours and spacing',
  等你选方案: 'Waiting for you to pick an option',
  '首页用哪一套配色？': 'Which colour scheme for the home page?',
  下载天气数据时超时: 'Timed out downloading weather data',
  周末大扫除的计划写好了: 'The weekend clean-up plan is ready',
  帮我写博客草稿: 'Draft a blog post',
  '博客草稿写好了：像素小人怎么走路，配了三张动图。': 'Blog draft done: how the pixel people walk, with three GIFs.',
  翻译产品说明: 'Translate the product notes',
  整理读书笔记: 'Tidy my reading notes',
  照片按日期归档: 'File photos by date',
  '家庭群：周末聚餐提醒': 'Family chat: weekend dinner reminder',
  '已在群里提醒大家周六中午聚餐。': 'Reminded everyone in the chat about Saturday lunch.',
  '工作室 Mac': 'Studio Mac',
  渲染宣传视频: 'Render the promo video',
  批量转码: 'Batch transcode',
  备份照片库: 'Back up the photo library',
  '照片库已备份到外置硬盘，共 1.2 万张。': 'Photo library backed up to the external drive: 12,000 photos.',
  检查动画帧: 'Check animation frames',
  量一下帧率: 'Measure the frame rate',
  补边界用例: 'Add edge cases',
  查配色规范: 'Look up the colour guide',
  // What the buddies ask, answered from the side panel (answers.js).
  配色: 'Colours',
  '第一套：暖橙': 'Scheme 1: warm orange',
  '活泼，按钮最显眼': 'Lively; the buttons stand out most',
  '第二套：深蓝': 'Scheme 2: deep blue',
  对比度最好: 'Best contrast',
  '第三套：灰绿': 'Scheme 3: sage',
  最安静: 'The calmest',
  '这次整理哪些文件夹？': 'Which folders this time?',
  相机导入: 'Camera imports',
  'DCIM 里的照片': 'Photos in DCIM',
  微信图片: 'WeChat images',
  截图: 'Screenshots',
  桌面上的截图: 'Screenshots on the desktop',
  导出图标切图: 'Export icon slices',
  '图标切图导出好了，按尺寸放进了 icons 文件夹。': 'Icon slices exported, sorted by size into the icons folder.',
};

/**
 * What the demo's requests ask, as the logic page passes it on (answers.js requestDetail): 阿杏's
 * own question, answered with one click; and, while 小满's task 照片按日期归档 waits, its question
 * (several answers) and the command it wants to run. Cindy lists a task's requests on the buddy who
 * sent it out too, so 小满 has them as well. In the preview an answer is only marked as given.
 */
const ASK_COLOURS = {
  kind: 'question',
  questions: [{
    question: '首页用哪一套配色？',
    header: '配色',
    multiSelect: false,
    options: [
      { label: '第一套：暖橙', description: '活泼，按钮最显眼' },
      { label: '第二套：深蓝', description: '对比度最好' },
      { label: '第三套：灰绿', description: '最安静' },
    ],
  }],
};
const ASK_FOLDERS = {
  kind: 'question',
  questions: [{
    question: '这次整理哪些文件夹？',
    header: '',
    multiSelect: true,
    options: [
      { label: '相机导入', description: 'DCIM 里的照片' },
      { label: '微信图片', description: '' },
      { label: '截图', description: '桌面上的截图' },
    ],
  }],
};
const ASK_MOVE = { kind: 'permission', action: 'command', tool: 'Bash', subject: '', preview: 'mkdir -p ~/Pictures/2026-12 && mv ~/Pictures/Inbox/*.jpg ~/Pictures/2026-12/', allowHere: true };

/** Each entry: [status for phase A, status for phase B]; phases flip every `period`. */
const SCHEDULE = {
  'demo-t1': ['running', 'running'],
  'demo-t2': ['running', 'done'],
  'demo-t3': ['awaiting', 'running'],
  'demo-t4': ['done', 'idle'],
  'demo-t5': ['idle', 'running'],
  'demo-t6': ['error', 'error'],
  'demo-t7': ['awaiting', 'running'], // three people in the line at the owner's door at first (myoffice.js)
  'demo-t8': ['done', 'done'],
  'demo-t9': ['idle', 'idle'],
  'demo-t10': ['running', 'running'],
  'demo-t11': ['running', 'running'],
  'demo-t12': ['idle', 'idle'],
  'demo-t13': ['done', 'done'],
  'demo-t14': ['idle', 'idle'],
  'demo-t15': ['done', 'done'],
  'demo-t16': ['idle', 'idle'],
};

// The office's little scenes (cues.js), each within the first half minute and again every 40 s:
// 暗色主题调色板 has waited 12 minutes for you (stands up and waves), 照片按日期归档 34 (the cat lies on
// its keyboard); 生成颜色对比报告 is done at 8 s (a stretch, confetti), 像素小人走路动画 fails at 10 s
// (smoke); at 12 s 阿杏 sends 导出图标切图 to design-tokens (and walks it over a file), done at 26 s
// (the result goes back to 阿杏's desk). The long waits start with the second snapshot, a second
// in: the first stays as it always was (tests start from it). { status, age } over the schedule
// while a scene is on.
const CUE_PERIOD = 40000;
const WAITED = { 'demo-t3': 12 * MIN, 'demo-s4': 34 * MIN };
const waited = (id, t) => (t >= 1000 ? WAITED[id] : 0);
const CUE_TASKS = {
  'demo-t10': (k) => (k >= 8000 && k < 30000 ? { status: 'done', age: k - 8000 } : null),
  'demo-t1': (k) => (k >= 10000 && k < 24000 ? { status: 'error', age: k - 10000 } : null),
  'demo-t16': (k) => (k < 12000 ? null : k < 26000 ? { status: 'running', age: 3000 } : { status: 'done', age: k - 26000 }),
};

function flip(t, period, offset = 0) {
  return Math.floor((t + offset) / period) % 2;
}

/**
 * Snapshot at `t` ms after the demo started, anchored to wall-clock `now`, in `lang` ('zh' or
 * 'en'). The first ~40 s show every state; later the office keeps changing gently.
 */
export function demoSnapshot(t, now, lang = 'zh') {
  const tr = (text) => (lang === 'en' && text != null && Object.prototype.hasOwnProperty.call(EN, text) ? EN[text] : text);
  return translate(rawSnapshot(t, now), tr);
}

/** Every user-facing text field of a snapshot through `tr` (names, titles, replies, questions). */
function translate(snap, tr) {
  const TEXT = new Set(['name', 'description', 'deviceName', 'title', 'summary', 'question', 'replyText', 'text', 'label', 'header']);
  const walk = (v) => {
    if (Array.isArray(v)) return v.map(walk);
    if (v && typeof v === 'object') {
      const out = {};
      for (const [k, x] of Object.entries(v)) out[k] = TEXT.has(k) && typeof x === 'string' ? tr(x) : walk(x);
      return out;
    }
    return v;
  };
  return walk(snap);
}

function rawSnapshot(t, now) {
  const period = 40000;
  const phaseIdx = Math.floor(t / 9000);
  const photosWait = !flip(t, period, 9000); // 小满's task 照片按日期归档 waits on the owner
  const companions = BUDDIES.map((b, i) => {
    const base = {
      id: b.id,
      name: b.name,
      description: b.description,
      home: b.remote ? { isSelf: false, online: false, deviceName: b.remote } : { isSelf: true, online: true, deviceName: '这台 Mac' },
      // Requests of the tasks a buddy sent out are listed on the buddy too, as Cindy does.
      interactions: i === 1 && photosWait ? [
        { ref: 'demo-r3', kind: 'question', title: '这次整理哪些文件夹？', detail: ASK_FOLDERS },
        { ref: 'demo-r4', kind: 'permission', title: 'Bash', detail: ASK_MOVE },
      ] : [],
      lastReplyAt: now - (i + 2) * 7 * MIN,
    };
    if (b.remote) return { ...base, status: 'offline', activity: { phase: 'unknown' } };
    const f = flip(t, period, i * 13000);
    if (i === 0) {
      // 阿杏: works through every working phase, then asks a question.
      if (f === 0) {
        return {
          ...base,
          status: 'running',
          activity: { phase: 'running', workingPhase: PHASES[phaseIdx % PHASES.length], summary: '改首页的配色和间距', startedAt: now - 14 * MIN, lastActivityAt: now - 4000 },
          lastReplyAt: now - 40 * MIN,
        };
      }
      return {
        ...base,
        status: 'awaiting',
        activity: { phase: 'needs-interaction', summary: '等你选方案', startedAt: now - 15 * MIN, lastActivityAt: now - 20000 },
        interactions: [{ ref: 'demo-r1', kind: 'question', title: '首页用哪一套配色？', detail: ASK_COLOURS }],
      };
    }
    if (i === 1) {
      // 小满: done with a fresh reply, later stuck on an error.
      if (f === 0) {
        return { ...base, status: 'unread', unread: true, activity: { phase: 'completed', lastActivityAt: now - 2 * MIN }, lastReplyAt: now - 2 * MIN, reply: { text: REPLIES[b.id], createdAt: now - 2 * MIN, truncated: false } };
      }
      return { ...base, status: 'error', activity: { phase: 'error', summary: '下载天气数据时超时', startedAt: now - 6 * MIN, lastActivityAt: now - 4 * MIN }, reply: { text: REPLIES[b.id], createdAt: now - 9 * MIN, truncated: false } };
    }
    // 豆豆: idle in the lounge, sometimes waiting for a plan review.
    if (f === 0) return { ...base, status: 'idle', activity: { phase: 'idle', lastActivityAt: now - 30 * MIN }, reply: { text: REPLIES[b.id], createdAt: now - 30 * MIN, truncated: false } };
    return {
      ...base,
      status: 'awaiting',
      activity: { phase: 'needs-interaction', summary: '周末大扫除的计划写好了', startedAt: now - 3 * MIN, lastActivityAt: now - 2 * MIN },
      interactions: [{ ref: 'demo-r2', kind: 'plan', title: null }],
      reply: { text: REPLIES[b.id], createdAt: now - 30 * MIN, truncated: false },
    };
  });

  const projects = PROJECTS.map((p, pi) => ({
    path: p.path,
    name: p.name,
    state: 'ok',
    tasks: p.tasks.map((task, ti) => {
      const cue = CUE_TASKS[task.id] ? CUE_TASKS[task.id](t % CUE_PERIOD) : null;
      const s = cue ? cue.status : SCHEDULE[task.id][flip(t, period, (pi * 3 + ti) * 7000)];
      const age = cue ? cue.age : s === 'awaiting' && waited(task.id, t) ? waited(task.id, t) : task.quietAge || (s === 'idle' ? (ti + 1) * 25 * MIN : s === 'done' ? (ti + 1) * 3 * MIN : s === 'awaiting' || s === 'error' ? (ti + 2) * MIN : (ti + 1) * 20000);
      const out = { id: task.id, title: task.title, agentKind: ti % 2 ? 'codex' : 'cc', archived: false, status: s, lastActivityAt: now - age };
      const extra = TASK_EXTRA[task.id] || {};
      if (extra.companionId) out.companionId = extra.companionId;
      if (s === 'running' && extra.phase) out.workingPhase = extra.phase;
      const d = extra[s];
      if (d) out.detail = { question: null, waitingKind: null, errorText: null, usageLimit: false, replyText: null, startedAt: s === 'running' ? now - 8 * MIN : null, ...d };
      else if (s === 'running') out.detail = { startedAt: now - (ti + 3) * MIN };
      return out;
    }),
  }));

  const sessions = [
    { id: 'demo-s1', title: '帮我写博客草稿', phase: flip(t, period, 5000) ? 'finished' : 'running', agentKind: 'cc', lastActivityAt: now - MIN, replyText: '博客草稿写好了：像素小人怎么走路，配了三张动图。' },
    { id: 'demo-s2', title: '翻译产品说明', phase: 'idle', agentKind: 'codex', lastActivityAt: now - 50 * MIN },
    { id: 'demo-s3', title: '整理读书笔记', phase: 'running', kind: 'dialogue', companionId: 'demo-buddy-apricot', lastActivityAt: now - 5000 },
    { id: 'demo-s4', title: '照片按日期归档', phase: photosWait ? 'waiting-permission' : 'running', kind: 'dialogue', companionId: 'demo-buddy-xiaoman', lastActivityAt: now - (photosWait ? waited('demo-s4', t) || 3 * MIN : 3 * MIN), interactions: [{ ref: null, kind: 'question', title: '这次整理哪些文件夹？' }, { ref: null, kind: 'permission', title: 'Bash' }] },
    // A buddy's IM group chat: listed on 豆豆 (not drawn as another person); finished, so 豆豆
    // can still rest in the lounge.
    { id: 'demo-s7', title: '家庭群：周末聚餐提醒', phase: 'finished', kind: 'companionSide', companionId: 'demo-buddy-doudou', lastActivityAt: now - 8 * MIN, replyText: '已在群里提醒大家周六中午聚餐。' },
    { id: 'demo-dev2::s5', sessionId: 's5', deviceId: 'demo-dev2', deviceName: '工作室 Mac', title: '渲染宣传视频', phase: 'running', lastActivityAt: now - 2000 },
    { id: 'demo-dev2::s8', sessionId: 's8', deviceId: 'demo-dev2', deviceName: '工作室 Mac', title: '批量转码', phase: 'usage-limit', usageLimit: true, lastActivityAt: now - 5 * MIN },
    { id: 'demo-dev2::s6', sessionId: 's6', deviceId: 'demo-dev2', deviceName: '工作室 Mac', title: '备份照片库', phase: 'finished', lastActivityAt: now - 6 * MIN, replyText: '照片库已备份到外置硬盘，共 1.2 万张。' },
    { id: 'demo-w1', role: 'worker', inferred: true, parentId: 'demo-t1', title: '检查动画帧', subagentType: 'Explore', phase: 'running', workingPhase: 'reading-file', lastActivityAt: now - 3000 },
    { id: 'demo-w2', role: 'worker', inferred: true, parentId: 'demo-t1', title: '量一下帧率', subagentType: 'general-purpose', phase: 'running', workingPhase: 'checking', lastActivityAt: now - 3000 },
    { id: 'demo-w3', role: 'worker', inferred: true, parentId: 'demo-t7', title: '补边界用例', subagentType: 'general-purpose', phase: 'running', workingPhase: 'saving-file', lastActivityAt: now - 3000 },
    { id: 'demo-w4', role: 'worker', inferred: true, parentCompanionId: 'demo-buddy-apricot', title: '查配色规范', subagentType: 'Explore', phase: 'running', workingPhase: 'searching', lastActivityAt: now - 3000 },
  ];

  return {
    v: 1,
    demo: true,
    observedAt: now,
    companions: { state: 'ok', answer: true, items: companions },
    projects: { state: 'ok', items: projects },
    sessions: { state: 'ok', items: sessions },
  };
}
