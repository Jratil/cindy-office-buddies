// Demo data: fictional buddies, projects and conversations that cover every state, evolving on a fixed schedule so that screenshots and
// tests are reproducible. Same snapshot shape as live data.

import { reportYear } from '../office/history.js';
import { applyReqOp, reqMemberKey } from '../requirements/requirements.js';
import { cleanQuery, queryTerms, matchRanges, searchBuddies, searchSessions, searchSummaries, messageRow, sessionKey, searchSince } from '../search/search.js';
import { exceptKeys } from '../summaries/sumsettings.js';

const MIN = 60000;
const DAY = 24 * 60 * MIN;

const PHASES = ['thinking', 'replying', 'reading-file', 'saving-file', 'searching', 'searching-files', 'reading-web', 'testing', 'checking', 'compacting', 'processing'];

const BUDDIES = [
  { id: 'demo-buddy-apricot', name: '阿杏', description: '前端与设计助理' },
  { id: 'demo-buddy-xiaoman', name: '小满', description: '数据与调研助理' },
  { id: 'demo-buddy-doudou', name: '豆豆', description: '日程和杂事管家' },
  { id: 'demo-buddy-zhou', name: '老周', description: '在旧笔记本上跑长任务', remote: '旧笔记本' },
];

// New colleagues, each made just as they show up: 小柚 walks in with her box at 16 s, and at 36 s the movers carry in the desk of a project
// whose first task was opened 20 s before.
const NEWCOMER = { id: 'demo-buddy-yuzu', name: '小柚', description: '刚来的文案助理', at: 16000 };
const NEW_PROJECT_AT = 36000;

const REPLIES = {
  'demo-buddy-xiaoman': '## 调研结论\n三款笔记应用里只有一款支持离线模式，建议先做只读缓存，细节见下方表格。',
  'demo-buddy-doudou': '周六上午 10 点的羽毛球改到 3 号场，提醒也同步更新了。',
  'demo-buddy-apricot': '首页改版的三套配色都放进设计稿了，第二套对比度最好。',
};

// The group chats the demo's buddies are in (requirements/groups.js).
const DEMO_GROUPS = [
  { key: 'gdemo1', name: '活动报名页改版', bots: ['demo-buddy-apricot', 'demo-buddy-xiaoman', 'demo-buddy-doudou'], colleagues: 2 },
  { key: 'gdemo2', name: '家庭群', bots: ['demo-buddy-doudou'], colleagues: 3 },
];

const NEW_PROJECT = {
  path: '/Users/demo/Code/pixel-garden',
  name: 'pixel-garden',
  tasks: [{ id: 'demo-t17', title: '搭起项目骨架', base: 'running' }],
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
      { id: 'demo-t18', title: '活动当天的天气提示', base: 'running' },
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
      // 阿杏 sends it a few seconds in (CUE_TASKS); an empty desk until then.
      { id: 'demo-t16', title: '导出图标切图', base: 'idle', quietAge: 2 * DAY },
    ],
  },
  {
    // Nobody around for days: only empty desks, after the busy teams.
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
  'demo-t8': { companionId: 'demo-buddy-doudou', done: { replyText: '## 日志整理完了\n这周共构建 128 次，失败 3 次，原因都列在表里。' } },
  'demo-t10': { phase: 'reading-file' },
  'demo-t11': { companionId: 'demo-buddy-apricot', phase: 'searching-files' },
  'demo-t16': { companionId: 'demo-buddy-apricot', phase: 'saving-file', done: { replyText: '图标切图导出好了，按尺寸放进了 icons 文件夹。' } },
  'demo-t17': { phase: 'saving-file' },
  'demo-t18': { companionId: 'demo-buddy-xiaoman', phase: 'reading-web' },
};

/**
 * Where some of it was sent from (office/sentwork.js): two buddies' chats in one group, the group itself, an IM chat, and a
 * task that handed another one on. The rest of what buddies sent came from their own conversation with the owner.
 */
const GROUP_CHAT = { title: '活动报名页改版', chat: 'group' };
const SENT_FROM = {
  'demo-t9': { id: '', title: '', chat: '', companionId: '', group: { key: 'gdemo1', name: '活动报名页改版' } },
  'demo-t11': { id: 'demo-s21', ...GROUP_CHAT },
  'demo-t18': { id: 'demo-s22', ...GROUP_CHAT },
  'demo-t8': { id: 'demo-s24', title: '构建值班', chat: 'side' },
  'demo-t7': { id: 'demo-t6', title: '解析天气预报接口' },
};

/** The demo in English: every text by its Chinese original. */
const EN = {
  阿杏: 'Apricot', 前端与设计助理: 'Front-end and design helper',
  小满: 'Mandy', 数据与调研助理: 'Data and research helper',
  豆豆: 'Bean', 日程和杂事管家: 'Calendar and errands',
  老周: 'Joe', 在旧笔记本上跑长任务: 'Runs long jobs on the old laptop', 旧笔记本: 'Old laptop',
  小柚: 'Yuzu', 刚来的文案助理: 'New copywriting helper',
  搭起项目骨架: 'Set up the project skeleton',
  '## 调研结论\n三款笔记应用里只有一款支持离线模式，建议先做只读缓存，细节见下方表格。': '## Findings\nOnly one of the three note apps works offline; a read-only cache first would be my pick. Details in the table below.',
  '周六上午 10 点的羽毛球改到 3 号场，提醒也同步更新了。': 'Saturday 10 am badminton moved to court 3, and the reminder is updated too.',
  '首页改版的三套配色都放进设计稿了，第二套对比度最好。': 'All three colour schemes for the new home page are in the mock-up; the second has the best contrast.',
  小何: 'Harper', 小林: 'Lin', 姐姐: 'Sis',
  '@Cindy 设计稿里的颜色变量改过一轮了，帮忙同步到代码里，名字保持不变。': '@Cindy The colour variables in the design changed. Please bring them into the code and keep their names.',
  '@阿杏 报名页里按钮和输入框的间距不统一，先把设计规范里的间距和图标大小理一遍吧。\n\n- 间距都用 8 的倍数\n- 图标大小只留三档\n- 旧写法列一张对照表，大家改的时候照着来': '@Apricot The gaps between buttons and fields differ on the sign-up page. Please go through the spacing and the icon sizes in the design guide first.\n\n- Spacing in multiples of 8\n- Three icon sizes only\n- A table from the old way to the new one, for whoever changes a page',
  '@小满 活动当天要是下雨就改到室内，报名页能不能提前三天显示天气？': '@Mandy If it rains we move the event indoors. Can the sign-up page show the weather three days ahead?',
  '@阿杏 手机号填错时只有一个红框，看不出哪里错了，提示能写清楚一点吗？': '@Apricot A wrong phone number only gets a red frame. Can the message say what is wrong with it?',
  '@小满 上周的报名转化率有数了吗？周会上要用。': '@Mandy Do we have last week\'s sign-up rate? We need it for the weekly meeting.',
  '@豆豆 场地还剩多少名额？报名页上的数字好像没更新。': '@Bean How many places are left at the venue? The number on the sign-up page looks old.',
  '@豆豆 周六中午聚餐，在群里提醒一下大家。': '@Bean Lunch together on Saturday. Please remind everybody in the group.',
  像素小人走路动画: 'Pixel walk animation',
  寻路分摊到多帧: 'Spread pathfinding over frames',
  暗色主题调色板: 'Dark theme palette',
  圣诞装饰开关: 'Holiday decor switch',
  验收说明初稿: 'Draft acceptance notes',
  像素字体调研: 'Pixel font research',
  解析天气预报接口: 'Parse the forecast API',
  补充单元测试: 'Add unit tests',
  整理构建日志: 'Tidy the build logs',
  活动当天的天气提示: 'Weather note for the event day',
  构建值班: 'Build duty',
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
  '家庭群': 'Family chat',
  '圣诞装饰': 'Christmas decor',
  '报名表导出成表格': 'Export the sign-ups to a sheet', '活动海报的三个尺寸': 'Event poster in three sizes', '订周六中午的位子': 'Book a table for Saturday noon',
  '新手引导改版': 'Onboarding redesign',
  '天气卡片性能排查': 'Weather card slowness',
  '活动报名页改版': 'Sign-up page redesign',
  '报名页表单的校验提示': 'Sign-up form error hints',
  '统计报名转化率': 'Sign-up conversion rate',
  '上周报名转化率 18%，比前一周高 3 个点。': 'Sign-ups converted at 18% last week, 3 points up on the week before.',
  '活动报名页改版：核对场地名额': 'Sign-up page redesign: places left at the venue',
  '场地还剩 40 个名额，已更新到报名页。': 'The venue has 40 places left; the sign-up page says so now.',
  '已在群里提醒大家周六中午聚餐。': 'Reminded everyone in the chat about Saturday lunch.',
  '工作室 Mac': 'Studio Mac',
  'UI 布局协同': 'UI layout collab',
  '网格对齐': 'grid-align',
  '会话归类': 'session-rules',
  '公园分区': 'park-zone',
  '每日构建巡检': 'Daily build check',
  渲染宣传视频: 'Render the promo video',
  批量转码: 'Batch transcode',
  // The demo's requirements (DEMO_REQS), and what each is about (demo/demohandouts.js).
  暗色主题上线: 'Dark theme launch',
  宣传视频: 'Promo video',
  构建日志周报: 'Weekly build report',
  订单导出支持筛选: 'Filters for the order export',
  首页骨架屏: 'Home page skeleton',
  登录页文案统一: 'One wording for the sign-in page',
  图标只留三档大小: 'Icons in three sizes only',
  报表加上表头: 'Headers for the reports',
  '每周一把上周的构建整理成一页：成功率、失败原因、最慢的三步。': 'Every Monday, last week’s builds on one page: how many passed, why the others failed, and the three slowest steps.',
  '这周共构建 128 次，失败 3 次，原因都列在表里。最慢的三步也排出来了：第一步可以拆成并行，大约省 4 分钟。表格放在 docs/builds.md，下周一会自动更新。': '128 builds this week, 3 failed; the reasons are in the table. The three slowest steps are listed too: the first could run in parallel, which saves about 4 minutes. The table is in docs/builds.md and updates itself next Monday.',
  '所有页面的深色模式都对得上设计稿，对比度达标，截图也一起换掉。': 'Every page matches the mock-up in dark mode, the contrast passes, and the screenshots are replaced as well.',
  '60 秒以内，讲清楚三件事：谁在忙、谁在等你、怎么派活。配字幕，竖版和横版各一份。': 'Under 60 seconds, on three things: who is busy, who waits for you, how to hand out work. With subtitles, upright and wide.',
  '办公室从 12 月起自动挂上彩灯和圣诞树，不想要可以关掉。': 'From December on the office puts up lights and a tree by itself; they can be switched off.',
  备份照片库: 'Back up the photo library',
  '照片库已备份到外置硬盘，共 1.2 万张。': 'Photo library backed up to the external drive: 12,000 photos.',
  检查动画帧: 'Check animation frames',
  量一下帧率: 'Measure the frame rate',
  补边界用例: 'Add edge cases',
  查配色规范: 'Look up the colour guide',
  // What the buddies ask, answered from the side panel (office/answers.js).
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
  // The year in review (demoStats).
  赶在上线前修好登录页: 'Fix the login page before launch',
  重写像素小人的寻路: 'Rewrite the pixel people pathfinding',
  '新年第一件事：清理收件箱': "New Year's first job: clear the inbox",
  // What the search finds (PAST, SAID and SUMMED below).
  周五下午茶点什么: 'What to order for Friday tea',
  周末去植物园: 'A day at the botanic garden',
  挑一台咖啡机: 'Pick a coffee machine',
  给小猫起名字: 'Name the kitten',
  阳台种什么菜: 'What to grow on the balcony',
  学做生日蛋糕: 'Learn to bake a birthday cake',
  '开头改好了：窗外下着雪，像素小人端着热茶，慢慢走回自己的工位。': 'New opening: snow outside, and a pixel person walking slowly back to their desk with a cup of hot tea.',
  '照片库备份好了，1.2 万张照片，用了 38 分钟。': 'The photo library is backed up: 12,000 photos in 38 minutes.',
  '周六中午 12 点在老地方吃饭，天气预报说有雨，记得带伞。': 'Lunch on Saturday is at noon, at the usual place. Rain is forecast, so bring an umbrella.',
  '橙色降了一档，晚上看不刺眼了，和背景的对比度也够。': 'The orange is one step darker now: easy on the eyes at night, and still clear against the background.',
  '设计规范里的间距统一成了 8 的倍数，图标大小只留三档。': 'Spacing in the design guide now goes in steps of 8, and icons come in three sizes only.',
  '博客开头写得轻松一点，就从下雪天办公室里的下午茶写起。': 'Make the opening of the blog post lighter: start with afternoon tea in the office on a snowy day.',
  '一共 3200 张照片，按月分好了；重复的 41 张单独放着，等你看过再说。': '3,200 photos in all, sorted by month; the 41 duplicates are set aside until you have had a look.',
  '把相机里的照片按拍摄日期放进文件夹，重复的先别删，挑出来给我看。': 'Sort the photos from the camera into folders by the day they were taken. Keep the duplicates aside for me to look at.',
  '暗色下的橙色太亮了，晚上看有点刺眼，压一压。': 'The orange is too bright in the dark theme and hurts my eyes at night. Tone it down a little.',
  '点好了：四杯奶茶、两杯柠檬茶，再加一盒小蛋糕，三点送到。': 'Ordered: four milk teas, two lemon teas and a box of little cakes, here at three.',
  '周五下午茶帮大家点一下，有两个人不喝奶。': 'Please order tea for everyone on Friday afternoon. Two of us do not drink milk.',
  '周六多云，22 度，正适合去植物园。带上水、帽子、防晒霜和野餐垫，走累了门口有茶室。': 'Saturday is cloudy and 22 degrees, just right for the botanic garden. Bring water, hats, sunscreen and a picnic rug; there is a tea house by the gate.',
  '周末想带孩子去植物园，看看天气，再列一张要带的东西。': 'I want to take the kids to the botanic garden at the weekend. Check the weather and list what to bring.',
  '三台里第二台最好清洗，水箱和奶管都能拆下来冲；想省钱就选第一台。': 'Of the three, the second is the easiest to clean: the tank and the milk tube both come out. The first costs less.',
  '想买一台家用咖啡机，好清洗最重要。': 'I am looking for a coffee machine for home. Easy to clean matters most.',
  '就叫奶茶吧！再帮它排一张喂食的时间表。': 'Milk Tea it is! Now draw up a feeding schedule for her.',
  '给小猫想了五个名字：年糕、汤圆、奶茶、芝麻、团子。': 'Five names for the kitten: Mochi, Dumpling, Milk Tea, Sesame and Bun.',
  '阳台朝南，冬天种菠菜和小葱正好，番茄等春天再种。': 'The balcony faces south: spinach and spring onions do well in winter; leave the tomatoes for spring.',
  '蛋糕先烤 35 分钟，放凉再抹奶油；草莓和茶冻放在最上面，好看又清爽。': 'Bake the cake for 35 minutes and let it cool before the cream. Strawberries and tea jelly on top look lovely.',
  '给像素小人画走路的每一帧，还差往左走的一步。': 'Draws every frame of the pixel people walking; one step to the left is still missing.',
  '给暗色主题挑状态用的颜色，橙色压低了一档，等你选最后一套。': 'Picks the status colours for the dark theme; the orange is toned down, and you choose the final set.',
  '读天气预报的数据，卡在一个缺少的字段上。': 'Reads the weather forecast data; stuck on a missing field.',
  '把设计规范里的间距和图标大小统一起来，旧写法列成了一张对照表。': 'Evens out the spacing and icon sizes in the design guide, with a table of the old ways beside the new.',
  '写一篇讲像素小人怎么走路的博客，开头从下午茶写起，配三张动图。': 'A blog post on how the pixel people walk, opening with afternoon tea, with three GIFs.',
  '把产品说明翻成英文，用词统一了，留了两处等你定。': 'Translates the product notes into English with the same words throughout; two spots are left for you to decide.',
  '把三本书的读书笔记按主题整理成一页。': 'Puts the notes on three books onto one page, by theme.',
  '把相机里的照片按拍摄日期归档，重复的单独放着等你看。': 'Files the photos from the camera by the day they were taken; the duplicates wait for you to look at.',
  '周五下午茶点了奶茶、柠檬茶和小蛋糕，照顾到不喝奶的人。': 'Friday tea: milk tea, lemon tea and little cakes, with those who do not drink milk in mind.',
  '定了周六去植物园，列好了天气和要带的东西。': 'Saturday at the botanic garden it is, with the weather and what to bring listed.',
  '比了三台家用咖啡机，推荐最好清洗的那一台。': 'Compares three coffee machines for home and suggests the easiest one to clean.',
  '给小猫起名叫奶茶，还排好了喂食的时间。': 'Names the kitten Milk Tea and sets her feeding times.',
  周五前定下首页配色: 'Settle the home page colours by Friday',
  给奶茶买猫粮: 'Buy cat food for Milk Tea',
  动画: 'animation', 配色: 'Colours', 天气: 'weather', 图标: 'icons', 博客: 'blog', 英文: 'English', 读书: 'reading', 相册: 'album', 点心: 'snacks', 野餐: 'picnic', 家电: 'appliances', 宠物: 'pets',
};

// ── What the search finds in the demo ─────────────────────────────────────────────────────────
// Besides who and what is on the floor: older conversations no longer there, a few messages in all of them, and summaries of some.

/** Older conversations: [id, title, days ago, the buddy they were with]. */
const PAST = [
  ['demo-p1', '周五下午茶点什么', 3, 'demo-buddy-doudou'],
  ['demo-p2', '周末去植物园', 5, 'demo-buddy-doudou'],
  ['demo-p3', '挑一台咖啡机', 12, null],
  ['demo-p4', '给小猫起名字', 26, null],
  ['demo-p5', '阳台种什么菜', 41, 'demo-buddy-doudou'],
  ['demo-p6', '学做生日蛋糕', 73, null],
];

/** What was said: [conversation (search/search.js sessionKey), who, minutes ago, the words], the latest first. */
const SAID = [
  ['demo-s1', 'assistant', 2, '开头改好了：窗外下着雪，像素小人端着热茶，慢慢走回自己的工位。'],
  ['demo-dev2::s6', 'assistant', 6, '照片库备份好了，1.2 万张照片，用了 38 分钟。'],
  ['demo-s7', 'assistant', 8, '周六中午 12 点在老地方吃饭，天气预报说有雨，记得带伞。'],
  ['demo-t3', 'assistant', 14, '橙色降了一档，晚上看不刺眼了，和背景的对比度也够。'],
  ['demo-t11', 'assistant', 25, '设计规范里的间距统一成了 8 的倍数，图标大小只留三档。'],
  ['demo-s1', 'user', 28, '博客开头写得轻松一点，就从下雪天办公室里的下午茶写起。'],
  ['demo-s4', 'assistant', 34, '一共 3200 张照片，按月分好了；重复的 41 张单独放着，等你看过再说。'],
  ['demo-s4', 'user', 52, '把相机里的照片按拍摄日期放进文件夹，重复的先别删，挑出来给我看。'],
  ['demo-t3', 'user', 70, '暗色下的橙色太亮了，晚上看有点刺眼，压一压。'],
  ['demo-p1', 'assistant', 3 * 1440, '点好了：四杯奶茶、两杯柠檬茶，再加一盒小蛋糕，三点送到。'],
  ['demo-p1', 'user', 3 * 1440 + 6, '周五下午茶帮大家点一下，有两个人不喝奶。'],
  ['demo-p2', 'assistant', 5 * 1440, '周六多云，22 度，正适合去植物园。带上水、帽子、防晒霜和野餐垫，走累了门口有茶室。'],
  ['demo-p2', 'user', 5 * 1440 + 3, '周末想带孩子去植物园，看看天气，再列一张要带的东西。'],
  ['demo-p3', 'assistant', 12 * 1440, '三台里第二台最好清洗，水箱和奶管都能拆下来冲；想省钱就选第一台。'],
  ['demo-p3', 'user', 12 * 1440 + 9, '想买一台家用咖啡机，好清洗最重要。'],
  ['demo-p4', 'user', 26 * 1440, '就叫奶茶吧！再帮它排一张喂食的时间表。'],
  ['demo-p4', 'assistant', 26 * 1440 + 4, '给小猫想了五个名字：年糕、汤圆、奶茶、芝麻、团子。'],
  ['demo-p5', 'assistant', 41 * 1440, '阳台朝南，冬天种菠菜和小葱正好，番茄等春天再种。'],
  ['demo-p6', 'assistant', 73 * 1440, '蛋糕先烤 35 分钟，放凉再抹奶油；草莓和茶冻放在最上面，好看又清爽。'],
];
/** Messages at a time: so few that 「再看一些消息」 shows in the demo too. */
const SAID_PAGE = 5;

/** Summaries: [conversation, the summary, its keywords]. */
const SUMMED = [
  ['demo-t1', '给像素小人画走路的每一帧，还差往左走的一步。', ['动画']],
  ['demo-t3', '给暗色主题挑状态用的颜色，橙色压低了一档，等你选最后一套。', ['配色']],
  ['demo-t6', '读天气预报的数据，卡在一个缺少的字段上。', ['天气']],
  ['demo-t11', '把设计规范里的间距和图标大小统一起来，旧写法列成了一张对照表。', ['图标']],
  ['demo-s1', '写一篇讲像素小人怎么走路的博客，开头从下午茶写起，配三张动图。', ['博客']],
  ['demo-s2', '把产品说明翻成英文，用词统一了，留了两处等你定。', ['英文']],
  ['demo-s3', '把三本书的读书笔记按主题整理成一页。', ['读书']],
  ['demo-s4', '把相机里的照片按拍摄日期归档，重复的单独放着等你看。', ['相册']],
  ['demo-p1', '周五下午茶点了奶茶、柠檬茶和小蛋糕，照顾到不喝奶的人。', ['点心']],
  ['demo-p2', '定了周六去植物园，列好了天气和要带的东西。', ['野餐']],
  ['demo-p3', '比了三台家用咖啡机，推荐最好清洗的那一台。', ['家电']],
  ['demo-p4', '给小猫起名叫奶茶，还排好了喂食的时间。', ['宠物']],
];
/** How far back each choice of summaries goes (search/searchui.js SUMMARIES_CHOICES); anything else, all of them. */
const SUMMED_DAYS = { off: -1, '3d': 3, '7d': 7, '30d': 30 };

/** The summaries a choice covers: those of conversations on the floor are all of the last days. */
function summedFor(mode) {
  const days = Object.prototype.hasOwnProperty.call(SUMMED_DAYS, mode) ? SUMMED_DAYS[mode] : Infinity;
  return SUMMED.filter(([id]) => ((PAST.find((p) => p[0] === id) || [])[2] || 0) <= days);
}

// What the demo's desks have earned (office/history.js): [tasks done, days in the office]. Every tier is on some desk.
const DEMO_DESKS = {
  // 豆豆: her 100th day today, whatever the date (a cake on her desk and a birthday hat).
  buddies: { 'demo-buddy-apricot': [1240, 287], 'demo-buddy-xiaoman': [236, 164], 'demo-buddy-doudou': [64, 100], 'demo-buddy-zhou': [12, 23] },
  projects: { '/Users/demo/Code/design-tokens': [1052, 341], '/Users/demo/Code/office-buddies': [318, 120], '/Users/demo/Code/weather-app': [57, 46], '/Users/demo/Code/docs-site': [7, 12] },
};
// The report's year, month by month (tasks and conversations opened), and who and what came up most.
const DEMO_MONTHS = [41, 38, 66, 72, 85, 79, 94, 88, 117, 126, 141, 162];
const DEMO_BUDDIES = [['demo-buddy-apricot', '阿杏', 412], ['demo-buddy-xiaoman', '小满', 236], ['demo-buddy-doudou', '豆豆', 97]];
const DEMO_PROJECTS = [['/Users/demo/Code/design-tokens', 'design-tokens', 388], ['/Users/demo/Code/office-buddies', 'office-buddies', 301], ['/Users/demo/Code/weather-app', 'weather-app', 49]];
const DEMO_MODELS = [['claude-opus-4-5', 0.55], ['gpt-5-codex', 0.26], ['claude-sonnet-4-5', 0.19]];

/**
 * The demo's stats part (office/history.js): the desks' counts, and a report for the year the More menu offers on `now`. While that year is
 * still going, the months after this one are empty and everything else shrinks with it.
 */
function demoStats(now) {
  const d = new Date(now);
  const year = reportYear(d);
  const day0 = new Date(d.getFullYear(), d.getMonth(), d.getDate(), 10).getTime();
  const desks = (list) => Object.fromEntries(Object.entries(list).map(([k, [n, days]]) => [k, { n, since: day0 - (days - 1) * DAY }]));
  const thisMonth = year < d.getFullYear() ? 12 : d.getMonth();
  const months = DEMO_MONTHS.map((n, i) => (i < thisMonth ? n : i === thisMonth ? Math.round((n * d.getDate()) / 31) : 0));
  const full = DEMO_MONTHS.reduce((a, b) => a + b, 0);
  const total = months.reduce((a, b) => a + b, 0);
  const scale = total / full;
  const n = (x) => Math.max(1, Math.round(x * scale));
  // A day of the year, or the first of January when the year has not got that far yet.
  const on = (m, dd, h, mi) => {
    const t = new Date(year, m, dd, h, mi).getTime();
    return t <= now ? t : new Date(year, 0, 1, h, mi).getTime();
  };
  const peak = months.indexOf(Math.max(...months));
  const peakDay = Math.min(14, peak === thisMonth ? d.getDate() : 14);
  const pad = (v) => String(v).padStart(2, '0');
  const report = {
    year,
    tasks: Math.round(total * 0.69),
    chats: total - Math.round(total * 0.69),
    days: Math.min(Math.round(total / 4.6), Math.ceil((Math.min(now, new Date(year + 1, 0, 1).getTime()) - new Date(year, 0, 1).getTime()) / DAY)),
    months,
    busiestDay: total ? { date: `${year}-${pad(peak + 1)}-${pad(peakDay)}`, n: Math.min(37, months[peak]) } : null,
    busiestMonth: total ? { month: peak + 1, n: months[peak] } : null,
    latest: { at: on(2, 14, 2, 47), title: '赶在上线前修好登录页', task: true },
    longest: { at: on(4, 6, 15, 20), title: '重写像素小人的寻路', n: 4210, task: true },
    first: { at: on(0, 2, 9, 12), title: '新年第一件事：清理收件箱', task: false },
    buddies: DEMO_BUDDIES.map(([id, name, k]) => ({ id, name, n: n(k) })),
    projects: DEMO_PROJECTS.map(([path, name, k]) => ({ path, name, n: n(k) })),
    models: DEMO_MODELS.map(([id, share]) => ({ id, n: Math.max(1, Math.round(total * share)) })),
  };
  return { state: 'ok', at: now, buddies: desks(DEMO_DESKS.buddies), projects: desks(DEMO_DESKS.projects), reports: { [year]: report } };
}

/**
 * What the demo's requests ask (office/answers.js requestDetail): 阿杏's own question, answered with one click; and the question and the
 * command 小满's task 照片按日期归档 waits on, which Cindy lists on 小满 too.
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
  'demo-t7': ['awaiting', 'running'], // three people in the line at the owner's door at first
  'demo-t8': ['done', 'done'],
  'demo-t9': ['idle', 'idle'],
  'demo-t10': ['running', 'running'],
  'demo-t11': ['running', 'running'],
  'demo-t12': ['idle', 'idle'],
  'demo-t13': ['done', 'done'],
  'demo-t14': ['idle', 'idle'],
  'demo-t15': ['done', 'done'],
  'demo-t16': ['idle', 'idle'],
  'demo-t17': ['running', 'running'],
  'demo-t18': ['running', 'running'],
};

// The office's little scenes (office/cues.js), again every CUE_PERIOD: 暗色主题调色板 has waited 12 minutes for you (waves), 照片按日期归档 34 (the cat
// on its keyboard); 生成颜色对比报告 is done at 8 s (confetti), 像素小人走路动画 fails at 10 s (smoke); at 12 s 阿杏 sends 导出图标切图 (a file carried over), done
// at 26 s (the result carried back). The long waits start a second in: tests start from the first snapshot. { status, age } over the
// schedule while a scene is on.
const CUE_PERIOD = 40000;
const WAITED = { 'demo-t3': 12 * MIN, 'demo-s4': 34 * MIN };
const waited = (id, t) => (t >= 1000 ? WAITED[id] : 0);
const CUE_TASKS = {
  'demo-t10': (k) => (k >= 8000 && k < 30000 ? { status: 'done', age: k - 8000 } : null),
  'demo-t1': (k) => (k >= 10000 && k < 24000 ? { status: 'error', age: k - 10000 } : null),
  'demo-t16': (k) => (k < 12000 ? null : k < 26000 ? { status: 'running', age: 3000 } : { status: 'done', age: k - 26000 }),
};
// Perhaps stuck (office/cues.js): 整理设计规范 has had nothing new for 25 minutes; at 30 s it moves again until the next round.
const QUIET = { 'demo-t11': 25 * MIN };
const quietFor = (id, t) => (t >= 1000 && QUIET[id] ? (t % CUE_PERIOD < 30000 ? QUIET[id] : 20000) : 0);

function flip(t, period, offset = 0) {
  return Math.floor((t + offset) / period) % 2;
}

/** Snapshot at `t` ms after the demo started, anchored to wall-clock `now`, in `lang` ('zh' or 'en'). The first ~40 s show every state. */
export function demoSnapshot(t, now, lang = 'zh') {
  return translate(rawSnapshot(t, now), wordsIn(lang));
}

/** The demo's words in a language: each text as it is, or its English (EN). */
export function wordsIn(lang) {
  return (text) => (lang === 'en' && text != null && Object.prototype.hasOwnProperty.call(EN, text) ? EN[text] : text);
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
        return { ...base, status: 'unread', unread: true, activity: { phase: 'completed', lastActivityAt: now - 2 * MIN }, lastReplyAt: now - 2 * MIN, reply: { text: REPLIES[b.id], createdAt: now - 2 * MIN } };
      }
      return { ...base, status: 'error', activity: { phase: 'error', summary: '下载天气数据时超时', startedAt: now - 6 * MIN, lastActivityAt: now - 4 * MIN }, reply: { text: REPLIES[b.id], createdAt: now - 9 * MIN } };
    }
    // 豆豆: idle in the lounge, sometimes waiting for a plan review.
    if (f === 0) return { ...base, status: 'idle', activity: { phase: 'idle', lastActivityAt: now - 30 * MIN }, reply: { text: REPLIES[b.id], createdAt: now - 30 * MIN } };
    return {
      ...base,
      status: 'awaiting',
      activity: { phase: 'needs-interaction', summary: '周末大扫除的计划写好了', startedAt: now - 3 * MIN, lastActivityAt: now - 2 * MIN },
      interactions: [{ ref: 'demo-r2', kind: 'plan', title: null }],
      reply: { text: REPLIES[b.id], createdAt: now - 30 * MIN },
    };
  });

  // The newcomer, from the moment she was made: nothing to do yet.
  if (t >= NEWCOMER.at) {
    const made = now - t + NEWCOMER.at;
    companions.push({
      id: NEWCOMER.id,
      name: NEWCOMER.name,
      description: NEWCOMER.description,
      home: { isSelf: true, online: true, deviceName: '这台 Mac' },
      interactions: [],
      lastReplyAt: 0,
      status: 'idle',
      activity: { phase: 'idle', lastActivityAt: made },
    });
  }

  const projects = (t >= NEW_PROJECT_AT ? [...PROJECTS, NEW_PROJECT] : PROJECTS).map((p, pi) => ({
    path: p.path,
    name: p.name,
    state: 'ok',
    ...(p === NEW_PROJECT ? { since: now - t + NEW_PROJECT_AT - 20000 } : {}),
    tasks: p.tasks.map((task, ti) => {
      const cue = CUE_TASKS[task.id] ? CUE_TASKS[task.id](t % CUE_PERIOD) : null;
      const s = cue ? cue.status : SCHEDULE[task.id][flip(t, period, (pi * 3 + ti) * 7000)];
      const age = cue ? cue.age : s === 'awaiting' && waited(task.id, t) ? waited(task.id, t) : task.quietAge || (s === 'idle' ? (ti + 1) * 25 * MIN : s === 'done' ? (ti + 1) * 3 * MIN : s === 'awaiting' || s === 'error' ? (ti + 2) * MIN : (ti + 1) * 20000);
      const out = { id: task.id, title: task.title, agentKind: ti % 2 ? 'codex' : 'cc', archived: false, status: s, lastActivityAt: now - age };
      const extra = TASK_EXTRA[task.id] || {};
      if (extra.companionId) out.companionId = extra.companionId;
      if (SENT_FROM[task.id]) out.sender = SENT_FROM[task.id];
      if (s === 'running' && extra.phase) out.workingPhase = extra.phase;
      if (s === 'running' && quietFor(task.id, t)) out.quietSince = now - quietFor(task.id, t);
      const d = extra[s];
      if (d) out.detail = { question: null, waitingKind: null, errorText: null, usageLimit: false, replyText: null, startedAt: s === 'running' ? now - 8 * MIN : null, ...d };
      else if (s === 'running') out.detail = { startedAt: now - (ti + 3) * MIN };
      return out;
    }),
  }));

  const sessions = [
    // Active Orca collab team: lead + 3 workers on the dedicated collab island.
    { id: 'demo-orca-lead', title: 'UI 布局协同', kind: 'orca', orcaRole: 'lead', companionId: 'demo-buddy-xiaoman', phase: 'running', workingPhase: 'checking', lastActivityAt: now - 15000 },
    { id: 'demo-orca-w1', title: '网格对齐', kind: 'orca', orcaRole: 'worker', phase: 'running', workingPhase: 'saving-file', lastActivityAt: now - 8000 },
    { id: 'demo-orca-w2', title: '会话归类', kind: 'orca', orcaRole: 'worker', phase: 'running', workingPhase: 'testing', lastActivityAt: now - 12000 },
    { id: 'demo-orca-w3', title: '公园分区', kind: 'orca', orcaRole: 'worker', phase: 'finished', lastActivityAt: now - 2 * MIN },
    { id: 'demo-s1', title: '帮我写博客草稿', phase: flip(t, period, 5000) ? 'finished' : 'running', agentKind: 'cc', lastActivityAt: now - MIN, replyText: '博客草稿写好了：像素小人怎么走路，配了三张动图。' },
    { id: 'demo-s2', title: '翻译产品说明', phase: 'idle', agentKind: 'codex', lastActivityAt: now - 50 * MIN },
    { id: 'demo-sched-1', title: '每日构建巡检', kind: 'scheduled', ephemeral: true, phase: 'running', workingPhase: 'checking', agentKind: 'cc', lastActivityAt: now - 20000 },
    { id: 'demo-s3', title: '整理读书笔记', phase: 'running', kind: 'dialogue', companionId: 'demo-buddy-apricot', lastActivityAt: now - 5000 },
    { id: 'demo-s4', title: '照片按日期归档', phase: photosWait ? 'waiting-permission' : 'running', kind: 'dialogue', companionId: 'demo-buddy-xiaoman', lastActivityAt: now - (photosWait ? waited('demo-s4', t) || 3 * MIN : 3 * MIN), interactions: [{ ref: null, kind: 'question', title: '这次整理哪些文件夹？' }, { ref: null, kind: 'permission', title: 'Bash' }] },
    // A buddy's IM group chat: listed on 豆豆; finished, so that 豆豆 can still rest in the lounge.
    { id: 'demo-s7', title: '家庭群：周末聚餐提醒', phase: 'finished', kind: 'companionSide', companionId: 'demo-buddy-doudou', groupLane: true, lastActivityAt: now - t - 8 * MIN, replyText: '已在群里提醒大家周六中午聚餐。' },
    // Three buddies at work in one group chat (DEMO_GROUPS). 豆豆 is in two groups; the title of the last one has the group's name
    // (requirements/groups.js laneGroupKeys).
    { id: 'demo-s21', title: '报名页表单的校验提示', phase: 'running', kind: 'companionSide', companionId: 'demo-buddy-apricot', groupLane: true, lastActivityAt: now - 40000 },
    { id: 'demo-s22', title: '统计报名转化率', phase: 'finished', kind: 'companionSide', companionId: 'demo-buddy-xiaoman', groupLane: true, lastActivityAt: now - 12 * MIN, replyText: '上周报名转化率 18%，比前一周高 3 个点。' },
    { id: 'demo-s23', title: '活动报名页改版：核对场地名额', phase: 'finished', kind: 'companionSide', companionId: 'demo-buddy-doudou', groupLane: true, lastActivityAt: now - 20 * MIN, replyText: '场地还剩 40 个名额，已更新到报名页。' },
    // An IM chat of 豆豆's, in no group.
    { id: 'demo-s24', title: '构建值班', phase: 'idle', kind: 'companionSide', companionId: 'demo-buddy-doudou', lastActivityAt: now - 45 * MIN },
    { id: 'demo-dev2::s5', sessionId: 's5', deviceId: 'demo-dev2', deviceName: '工作室 Mac', title: '渲染宣传视频', phase: 'running', lastActivityAt: now - 2000 },
    { id: 'demo-dev2::s8', sessionId: 's8', deviceId: 'demo-dev2', deviceName: '工作室 Mac', title: '批量转码', phase: 'usage-limit', usageLimit: true, lastActivityAt: now - 5 * MIN },
    { id: 'demo-dev2::s6', sessionId: 's6', deviceId: 'demo-dev2', deviceName: '工作室 Mac', title: '备份照片库', phase: 'finished', lastActivityAt: now - 6 * MIN, replyText: '照片库已备份到外置硬盘，共 1.2 万张。' },
    { id: 'demo-w1', role: 'worker', parentId: 'demo-t1', title: '检查动画帧', subagentType: 'Explore', phase: 'running', workingPhase: 'reading-file', lastActivityAt: now - 3000 },
    { id: 'demo-w2', role: 'worker', parentId: 'demo-t1', title: '量一下帧率', subagentType: 'general-purpose', phase: 'running', workingPhase: 'checking', lastActivityAt: now - 3000 },
    { id: 'demo-w3', role: 'worker', parentId: 'demo-t7', title: '补边界用例', subagentType: 'general-purpose', phase: 'running', workingPhase: 'saving-file', lastActivityAt: now - 3000 },
    // Called in the group chat.
    { id: 'demo-w4', role: 'worker', parentCompanionId: 'demo-buddy-apricot', helps: { id: 'demo-s21', ...GROUP_CHAT }, title: '查配色规范', subagentType: 'Explore', phase: 'running', workingPhase: 'searching', lastActivityAt: now - 3000 },
  ];

  return {
    v: 1,
    demo: true,
    observedAt: now,
    companions: { state: 'ok', answer: true, items: companions },
    projects: { state: 'ok', items: projects },
    sessions: { state: 'ok', items: sessions },
    groups: { state: 'ok', items: DEMO_GROUPS },
    stats: withNewcomers(demoStats(now), t, now),
  };
}

/** The newcomers counted from the moment they came, as the logic page's counts would have them. */
function withNewcomers(stats, t, now) {
  if (t >= NEWCOMER.at) stats.buddies[NEWCOMER.id] = { n: 0, since: now - t + NEWCOMER.at };
  if (t >= NEW_PROJECT_AT) stats.projects[NEW_PROJECT.path] = { n: 1, since: now - t + NEW_PROJECT_AT - 20000 };
  return stats;
}

/**
 * The demo once the owner has answered some of its requests in this page (`answered`: request ref → { title }), as Cindy would have it:
 * those requests are gone, and a buddy or a task left with none works on. Returns { snapshot, listed }: which of the answered refs the demo
 * still lists (the page forgets the others: the next round of the demo asks again).
 */
export function applyDemoAnswers(snap, answered) {
  const listed = new Set();
  if (!snap || !answered || !answered.size) return { snapshot: snap, listed };
  const titles = new Set([...answered.values()].map((a) => a && a.title).filter(Boolean));
  const now = snap.observedAt || 0;
  const companions = (snap.companions && snap.companions.items ? snap.companions.items : []).map((c) => {
    const all = c.interactions || [];
    const left = all.filter((i) => {
      if (!answered.has(i.ref)) return true;
      listed.add(i.ref);
      return false;
    });
    if (left.length === all.length) return c;
    const out = { ...c, interactions: left };
    if (!left.length && c.status === 'awaiting') {
      out.status = 'running';
      out.activity = { phase: 'running', workingPhase: 'thinking', summary: (c.activity && c.activity.summary) || '', startedAt: now, lastActivityAt: now };
    }
    return out;
  });
  const sessions = (snap.sessions && snap.sessions.items ? snap.sessions.items : []).map((s) => {
    const all = s.interactions || [];
    const left = all.filter((i) => !(i && i.title && titles.has(i.title)));
    if (!all.length || left.length === all.length) return s;
    const out = { ...s, interactions: left };
    if (!left.length && /^waiting/.test(s.phase || '')) out.phase = 'running';
    return out;
  });
  return {
    snapshot: { ...snap, companions: { ...snap.companions, items: companions }, sessions: { ...snap.sessions, items: sessions } },
    listed,
  };
}

/** What the demo's search goes through, `age` ms into the demo: { buddies, sessions } as search/search.js takes them. */
function searchable(age, now, lang) {
  const tr = wordsIn(lang);
  const snap = demoSnapshot(age, now, lang);
  const nameOf = new Map(snap.companions.items.map((c) => [c.id, c.name]));
  const buddies = snap.companions.items.map((c) => ({ id: c.id, name: c.name, description: c.description, deviceName: c.home.isSelf ? '' : c.home.deviceName }));
  const sessions = snap.projects.items.flatMap((p) => p.tasks.map((x) => ({ id: x.id, title: x.title, at: x.lastActivityAt, place: { project: p.name } })));
  for (const s of snap.sessions.items) {
    if (s.role === 'worker') continue; // specialists are not conversations of the owner's
    const place = s.deviceId ? { device: s.deviceName } : s.companionId ? { buddy: nameOf.get(s.companionId) } : undefined;
    sessions.push({ id: s.sessionId || s.id, deviceId: s.deviceId, title: s.title, at: s.lastActivityAt, place, buddyId: s.companionId });
  }
  for (const [id, title, days, buddy] of PAST) sessions.push({ id, title: tr(title), at: now - days * DAY, place: buddy ? { buddy: nameOf.get(buddy) } : undefined, buddyId: buddy || undefined });
  return { buddies, sessions };
}

/**
 * A search over the demo, answered as the logic page answers one over the real office. `scope`: 'names' (buddies, conversations by title,
 * summaries) or 'messages', a few at a time (`cursor`: the last answer's next). `age`: how long the demo has run (who has come by then);
 * `summaries`: the choice beside the search field; `except`: what they leave out (summaries/sumsettings.js); `chat`: the one conversation
 * to look for messages in.
 */
export function demoSearch(q, scope, lang = 'zh', { now = Date.now(), age = 0, cursor = null, summaries = 'all', except = [], days = 0, timeline = false, stageSession = null, chat = '' } = {}) {
  const query = cleanQuery(q);
  const tr = wordsIn(lang);
  const { buddies, sessions } = searchable(age, now, lang);
  const byKey = new Map(sessions.map((s) => [sessionKey(s), s]));
  const since = searchSince(days, now);
  if (scope === 'names') {
    const summed = summedFor(summaries).map(([id, text, keywords], i) => {
      const chat = byKey.get(id);
      const asked = SAID.find(([key, role]) => key === id && role === 'user')?.[2];
      // From what was asked (else a while before) to the last of the conversation.
      const at = asked ? now - asked * MIN : id === 'demo-t1' ? now - 6 * MIN : chat.at - 25 * MIN;
      return { ...chat, stageTitle: chat.title, summary: tr(text), keywords: keywords.map(tr), anchor: { id: 'stage-' + i, at, role: 'user' }, until: chat.at };
    });
    // One conversation with several pieces of work: [minutes ago, for so many minutes, title and summary in both languages, words].
    if (summaries !== 'off') for (const [ago, went, zh, en, words] of [
      [96, 52, ['让圣诞老人坐雪橇送下午茶', '给雪橇加上驯鹿，拐弯和停靠试了三遍，送到后会停下来打招呼。最后录了一段，大家看过都说好。'], ['Deliver afternoon tea by sleigh', 'Adds reindeer, tries the turns and the stops three times, has them pause to say hello, and records a clip that everyone liked.'], ['送东西', '餐车']],
      [1520, 18, ['解决测试时耳机被占用的问题', '浏览器启动时静音，补上启动参数检查。'], ['Keep tests from interrupting music', 'Mute the test browser and check the launch arguments.'], ['声音', '音频']],
      [4230, 75, ['缩短办公桌', '桌子改窄，量过尺寸后重新排了一遍，宽窗口里可以并排摆放更多项目。'], ['Shorten office desks', 'Makes the desks narrower and lays them out again, so more projects fit in each row of a wide window.'], ['布局', '桌子']],
    ]) {
      const [stageTitle, summary] = lang === 'en' ? en : zh;
      summed.push({ ...byKey.get('demo-t1'), stageTitle, summary, keywords: lang === 'en' ? [] : words,
        anchor: { id: 'stage-' + ago, at: now - ago * MIN, role: 'user' }, until: now - (ago - went) * MIN });
    }
    const opt = { since, browse: !query, timeline };
    return { ok: true, q: query, buddies: timeline ? [] : searchBuddies(buddies, query), sessions: timeline ? [] : searchSessions(sessions, query, 100, opt), summaries: searchSummaries(summed.filter((s) => summarised(s, except) && (!stageSession || s.id === stageSession)), query, 100, opt), titles: 'ok' };
  }
  if (scope !== 'messages') return { ok: false, error: 'INVALID_ARGS' };
  const terms = queryTerms(query);
  const found = SAID.map(([id, role, ago, text], i) => ({ m: { id: `demo-m${i + 1}`, role, at: now - ago * MIN, text: tr(text) }, s: byKey.get(id) })).filter((x) => x.s && (!chat || sessionKey(x.s) === chat) && x.m.at >= since && terms.length && matchRanges(x.m.text, terms));
  if (chat) found.sort((a, b) => b.m.at - a.m.at);
  const from = Number(cursor) || 0;
  return { ok: true, q: query, messages: found.slice(from, from + SAID_PAGE).map((x) => messageRow(x.m, x.s, query)), next: found.length > from + SAID_PAGE ? String(from + SAID_PAGE) : null, offline: [tr('旧笔记本')], history: 'ok' };
}

/** Whether the owner has a conversation of the demo summarised: none of its keys is among what is left out. */
const summarised = (s, except) => !exceptKeys(s).some((k) => except.includes(k));

/** How the demo's summaries stand for a choice beside the search field: all written, but for what is left out. */
export function demoSummaries(mode, except = []) {
  if (mode === 'off') return { mode, state: 'off', done: 0, left: 0 };
  const chats = except.length ? new Map(searchable(0, Date.now(), 'zh').sessions.map((s) => [s.id, s])) : null;
  const done = summedFor(mode).filter(([id]) => !chats || summarised(chats.get(id), except)).length;
  return { mode, state: 'idle', done, left: 0, days: '1'.repeat(SUMMED_DAYS[mode]), model: 'openai/gpt-5-mini' };
}

/** The demo's summary of a task or conversation on the floor (its id in Cindy); null for none. */
export function demoRecap(id, lang = 'zh', now = Date.now()) {
  const s = SUMMED.find((x) => x[0] === id);
  if (!s) return null;
  const ago = SAID.find(([key, role]) => key === id && role === 'user')?.[2];
  return { text: wordsIn(lang)(s[1]), made: now - 6 * MIN, at: now - (ago || 6) * MIN, count: id === 'demo-t1' ? 4 : 1 };
}

// ── The demo's requirements (requirements/requirements.js) ────────────────────────────────────
// In page memory only (app.js never stores them). What each is about, and whom it was handed to, is in demo/demohandouts.js.
const HOUR = 3600 * 1000;
const gone = (...n) => n.map((i) => `session:demo-gone-${i}`);
// [id, name, colour, members (entity ids), how it stands: { review or done: ms ago, took }]. Without the last it is in progress. 圣诞装饰 has a task
// still in the office, which comes back when there is more to do.
const DEMO_REQS = [
  ['demologs', '构建日志周报', 'cyan', ['task:demo-t8'], { review: 7 * MIN, took: 5 * HOUR }],
  ['demodark', '暗色主题上线', 'teal', ['task:demo-t10', 'task:demo-t3', 'task:demo-t15']],
  ['demopromo', '宣传视频', 'rose', ['session:demo-dev2::s5', 'session:demo-dev2::s8', 'task:demo-t1']],
  ['demoexport', '订单导出支持筛选', 'olive', []],
  ['demoxmas', '圣诞装饰', 'olive', ['task:demo-t4'], { done: 2 * HOUR, took: 3 * DAY }],
  ['demoguide', '新手引导改版', 'cyan', gone(1, 2, 3, 4, 5, 6), { done: 2 * DAY + 5 * HOUR, took: 6 * DAY }],
  ['demoperf', '天气卡片性能排查', 'brown', gone(7, 8, 9), { done: 5 * DAY + 3 * HOUR, took: 9 * HOUR }],
  ['demohome', '首页骨架屏', 'plum', gone(10, 11, 12), { done: 6 * DAY + 4 * HOUR, took: 2 * DAY }],
  ['demologin', '登录页文案统一', 'brown', gone(13), { done: 9 * DAY, took: 5 * HOUR }],
  ['demoicons', '图标只留三档大小', 'teal', gone(14, 15), { done: 12 * DAY, took: DAY }],
  ['demohead', '报表加上表头', 'rose', gone(16, 17), { done: 15 * DAY, took: 4 * HOUR }],
];

// What was accepted of the group chats' work and has left the office since: [group, conversation, title, project, who sent it out, accepted ms ago].
const DEMO_PIECES = [
  ['gdemo1', 'task:demo-past-1', '报名表导出成表格', 'weather-app', '小满', 20 * HOUR],
  ['gdemo1', 'task:demo-past-2', '活动海报的三个尺寸', 'design-tokens', '阿杏', 3 * DAY],
  ['gdemo2', 'task:demo-past-3', '订周六中午的位子', '', '豆豆', 26 * HOUR],
];
const demoPieceId = ([group, entity]) => `grp-${group}/${reqMemberKey(entity)}`;

/** What they are called, as the logic page notes it (requirements/book.js pieceNote). */
export function demoPieces(lang = 'zh') {
  const tr = wordsIn(lang);
  const names = new Map(DEMO_GROUPS.map((g) => [g.key, g.name]));
  return new Map(DEMO_PIECES.map((x) => {
    const [group, entity, title, where, by] = x;
    return [demoPieceId(x), { entity, title: tr(title), group: tr(names.get(group)), where, by: tr(by) }];
  }));
}

/** The demo's requirements as it starts: as applyReqOp makes them, dated from `now`. */
export function demoRequirements(lang = 'zh', now = Date.now()) {
  const tr = wordsIn(lang);
  const own = DEMO_REQS.reduce((list, [id, name, color, members, at = {}]) => {
    const { review, done, took = DAY } = at;
    const made = applyReqOp(list, { kind: 'add', id, name: tr(name), color, members, now: now - (review || done || 0) - took });
    return done ? applyReqOp(made, { kind: 'accept', ids: [id], now: now - done }) : review ? applyReqOp(made, { kind: 'review', ids: [id], now: now - review }) : made;
  }, []);
  return DEMO_PIECES.reduce((list, x) => applyReqOp(list, { kind: 'accept', ids: [demoPieceId(x)], now: now - x[5] }), own);
}

/** The same requirements with the demo's clock moved by so many ms: as long ago as they were. */
export function shiftDemoRequirements(list, by) {
  const moved = (q) => Object.fromEntries(['createdAt', 'since', 'reviewAt', 'doneAt'].filter((k) => q[k]).map((k) => [k, q[k] + by]));
  const pieces = (q) => (q.pieces ? { pieces: Object.fromEntries(Object.entries(q.pieces).map(([key, x]) => [key, moved(x)])) } : {});
  return by ? list.map((q) => ({ ...q, ...moved(q), ...pieces(q) })) : list;
}

const DEMO_NOTES = [['demonote1', '周五前定下首页配色'], ['demonote2', '给奶茶买猫粮']];

/** The demo's two notes on the whiteboard (office/notes.js), in the page's memory only; or those in `list` in another language. */
export function demoNotes(lang = 'zh', list = DEMO_NOTES.map(([id]) => ({ id }))) {
  const words = new Map(DEMO_NOTES);
  const tr = wordsIn(lang);
  return list.map((n) => (words.has(n.id) ? { ...n, text: tr(words.get(n.id)) } : n));
}

/**
 * The demo's requirements in another language: those still under the name the demo gave them (in either language) take that name in `lang`;
 * one the owner renamed, and any they made, stay as they are. The same list when nothing changes.
 */
export function relabelDemoRequirements(list, lang = 'zh') {
  const tr = wordsIn(lang);
  let changed = false;
  const out = (list || []).map((q) => {
    const d = DEMO_REQS.find(([id, name]) => id === q.id && (q.name === name || q.name === EN[name]));
    if (!d || q.name === tr(d[1])) return q;
    changed = true;
    return { ...q, name: tr(d[1]) };
  });
  return changed ? out : list;
}
