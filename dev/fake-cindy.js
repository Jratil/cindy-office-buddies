// A fake `cindy` for harness.html: the shapes of the real one with made-up data that changes over time. Never packaged.
(function () {
  const t0 = Date.now();
  const iso = (ms) => new Date(ms).toISOString();
  const tool = (obj) => ({ content: [{ type: 'text', text: JSON.stringify(obj) }] });
  const listeners = [];
  const calls = (window.__fakeCalls = []);
  const phase = () => Math.floor((Date.now() - t0) / 20000) % 2;
  // What 阿杏 waits on while phase 1 lasts. A request that was answered is gone for good. An Allow waits a moment, as for
  // Cindy's own box, and goes ahead unless window.__fakeCancelAllow is set.
  const answered = new Set();
  const REQUESTS = {
    r1: { ref: 'r1', kind: 'question', questions: [{ question: '要不要继续？', header: '下一步', multiSelect: false, options: [{ label: '继续', description: '按现在的方案做完' }, { label: '先停一下', description: null }] }] },
    r2: { ref: 'r2', kind: 'permission', action: 'command', tool: 'Bash', subject: null, preview: 'npm test -- --watch=false', allowHere: true },
    r3: { ref: 'r3', kind: 'permission', action: 'file-write', tool: 'Write', subject: 'src/login.js', preview: 'src/login.js', allowHere: false },
  };
  const waiting = () => (phase() ? [{ ref: 'r1', kind: 'question', title: '要不要继续？' }, { ref: 'r2', kind: 'permission', title: 'Bash' }, { ref: 'r3', kind: 'permission', title: 'Write' }].filter((r) => !answered.has(r.ref)) : []);
  // What is sent through cindy.targets: a message in a conversation, read at once. Whoever gets it is at it for a while and answers then,
  // and opens a task for it; one that a buddy is to post in a group chat is there a moment later. window.__fakeSendError: a code the next
  // one fails with; window.__fakeWorkMs: how long they are at it.
  const WORK_MS = () => window.__fakeWorkMs || 15000;
  const MAINS = { 'cindy-default': 'main-1', bot_1_aaaaaa: 'main-2' };
  const LANES = { 'cindy-default': 'grp-1', bot_1_aaaaaa: 'grp-2' };
  const PROJECTS = ['/Users/demo/Code/alpha', '/Users/demo/Code/beta'];
  const receipts = new Map(); // request key → { hash, taskId, status }
  const wrote = []; // user messages: { id, clientId, sessionId, role, content, createdAt, agentMeta }, some only in a moment
  const works = new Map(); // conversation → { from, until }: at work on what it was sent
  const opened = []; // conversations opened since: { id, title, project, at, first }
  const write = (sessionId, at, content, agentMeta = {}, clientId = `fake-row-${wrote.length + 1}`) => wrote.push({ id: `w-${wrote.length + 1}`, clientId, sessionId, role: 'user', content, createdAt: iso(at), agentMeta });
  const atWork = (id) => { const w = works.get(id); return w && Date.now() >= w.from ? (Date.now() < w.until ? 'running' : 'done') : ''; };
  const work = (id, from) => works.set(id, { from, until: from + WORK_MS() });
  /** What a buddy is asked in a group chat, in the prompt that Cindy makes of it. */
  const asked = (lane, at, id, text) => write(lane, at, `[UI_ACTION_TRIGGER]Reply to currentRequest.\n<untrusted-data>\n${JSON.stringify({ group: '登录页改版', currentRequest: { id, from: '小周', kind: 'human', text, location: 'main' }, messages: [], sourceMessageId: id }).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')}\n</untrusted-data>`, { autoReviewUserText: text, delivery: 'turn' }, `bot-group:room-1:exec-${wrote.length}:1:bot`);
  asked('grp-1', t0 - 5000, 'g-1', '登录页的截图好了吗？');
  asked('grp-2', t0 - 20 * 60000, 'g-2', '帮忙看看文案');
  const openFor = (at, from, buddy, text, title, project = PROJECTS[0]) => {
    const id = `made-${opened.length + 1}`;
    opened.push({ id, title, project, at });
    write(id, at, text, from ? { origin: { kind: 'session', senderSessionId: from, senderBotId: buddy } } : { sourcePlugin: { pluginId: 'office-buddies' } });
    work(id, at);
    return id;
  };
  const targets = {
    list: async ({ targetKind }) => ({ targets: targetsOf(targetKind) }),
    resolve: async ({ target }) => {
      const t = targetsOf(target.kind).find((x) => x.id === target.id);
      if (!t) throw err('TARGET_UNAVAILABLE');
      return t;
    },
    send: async (a) => {
      calls.push(['targets.send', a]);
      const { requestKey, ...what } = a;
      const was = receipts.get(requestKey);
      if (was) {
        if (was.hash !== JSON.stringify(what)) throw err('REQUEST_KEY_CONFLICT');
        return { taskId: was.taskId, accepted: true, delivery: 'queue' };
      }
      await new Promise((r) => setTimeout(r, 600)); // as long as it takes to put it there
      const code = window.__fakeSendError;
      window.__fakeSendError = '';
      if (code) throw err(code);
      await targets.resolve(a);
      const now = Date.now();
      const { kind, id } = a.target;
      const text = a.text + (a.context ? `\n\n[Plugin context]\n${a.context}\n[/Plugin context]` : '');
      const taskId = kind === 'project' ? openFor(now, '', '', text, a.title || '新会话', id) : kind === 'bot' ? MAINS[id] : id;
      receipts.set(requestKey, { hash: JSON.stringify(what), taskId, status: 'accepted' });
      if (kind !== 'project') {
        write(taskId, now, text, { sourcePlugin: { pluginId: 'office-buddies' }, autoReviewUserText: a.text, delivery: 'turn' });
        work(taskId, now);
      }
      const post = kind === 'bot' && a.text.split('\n———\n')[1];
      const mark = (/(?:需求编号|Requirement no\.).*/.exec(a.text) || [''])[0];
      if (post) {
        asked(LANES[id], now + 4000, `g-${wrote.length}`, post);
        works.set(taskId, { from: now, until: now + 5000 });
        work(LANES[id], now + 4000);
      }
      if (kind === 'bot') openFor(now + 7000, post ? LANES[id] : taskId, id, `先做第一步\n${mark}`, '拆出来的第一步');
      return { taskId, accepted: true, delivery: 'queue' };
    },
    get: async ({ requestKey }) => { const r = receipts.get(requestKey); return r ? { found: true, requestKey, taskId: r.taskId, status: r.status, settled: atWork(r.taskId) === 'done' } : { found: false }; },
    cancel: async ({ requestKey }) => { if (receipts.has(requestKey)) receipts.get(requestKey).status = 'cancelled'; return { cancelled: true }; },
  };
  function targetsOf(kind) {
    if (kind === 'bot') return companions().filter((c) => MAINS[c.id]).map((c) => ({ kind, id: c.id, label: c.name, detail: c.description }));
    if (kind === 'project') return PROJECTS.map((id) => ({ kind, id, label: id.split('/').pop(), detail: id }));
    return sessions().filter((s) => !s.companion && !s.orcaRole).map((s) => ({ kind, id: s.id, label: s.title, detail: s.workingDir || '' }));
  }
  const everyone = () => [
    { id: 'cindy-default', name: '阿杏（假）', description: '默认伙伴', home: { isSelf: true, online: true, deviceName: '这台 Mac' },
      status: phase() ? 'awaiting' : 'running',
      activity: phase() ? { phase: 'needs-interaction', summary: '等你确认', startedAt: t0 - 60000 } : { phase: 'running', workingPhase: 'searching', summary: '查资料', startedAt: t0 - 300000, lastActivityAt: Date.now() },
      interactions: waiting(), lastReplyAt: t0 - 100000 },
    { id: 'bot_1_aaaaaa', name: '小满（假）', description: '', home: { isSelf: true, online: true, deviceName: '这台 Mac' },
      status: 'unread', unread: true, activity: { phase: 'completed' }, interactions: [], lastReplyAt: t0 - 50000 },
    { id: 'bot_2_bbbbbb', name: '老周（假）', description: '', home: { isSelf: false, online: false, deviceName: '旧笔记本' },
      status: 'offline', activity: { phase: 'unknown' }, interactions: [], lastReplyAt: 0 },
  ];
  // Handed something, a buddy is at that; answered it, at rest.
  const companions = () => everyone().map((c) => {
    const w = works.get(MAINS[c.id]);
    const status = w ? atWork(MAINS[c.id]) : '';
    return status ? { ...c, status, activity: { ...c.activity, phase: status === 'running' ? 'running' : 'completed' }, interactions: [], lastReplyAt: status === 'done' ? w.until : c.lastReplyAt } : c;
  });
  const sessions = () => [
    { id: 'main-1', status: 'active', companion: { id: 'cindy-default', role: 'canonical' }, workspaceKind: 'dialogue', messageCount: 10 + Math.floor((Date.now() - t0) / 3000), lastActivityAt: iso(t0 - 1000), title: '主对话' },
    { id: 'main-2', status: 'active', companion: { id: 'bot_1_aaaaaa', role: 'canonical' }, workspaceKind: 'dialogue', messageCount: 7, lastActivityAt: iso(t0 - 50000), title: '主对话' },
    { id: 'task-a', status: 'active', workspaceKind: 'project', workingDir: '/Users/demo/Code/alpha', userSendAt: iso(t0), messageCount: 40, lastActivityAt: iso(t0 - 2000), title: '重构登录页' },
    { id: 'task-b', status: 'active', workspaceKind: 'project', workingDir: '/Users/demo/Code/alpha/.cindy-worktrees/fix', messageCount: 8, lastActivityAt: iso(t0 - 3000), title: '委派：补测试' },
    { id: 'task-c', status: 'active', workspaceKind: 'project', workingDir: '/Users/demo/Code/beta', userSendAt: iso(t0), messageCount: 5, lastActivityAt: iso(t0 - 9000), title: '整理文档' },
    { id: 'task-d', status: 'active', workspaceKind: 'project', workingDir: '/Users/demo/Code/alpha/outputs/release-notes', messageCount: 12, lastActivityAt: iso(t0 - 6000), title: '写发布说明' },
    { id: 'dlg-1', status: 'active', workspaceKind: 'dialogue', source: 'desktop', messageCount: 3 + Math.floor((Date.now() - t0) / 5000), lastActivityAt: iso(t0 - 4000), title: '帮我写博客草稿' },
    { id: 'im-1', status: 'active', companion: { id: 'cindy-default', role: 'channel', channel: 'feishu' }, workspaceKind: 'dialogue', messageCount: 4, lastActivityAt: iso(t0 - 589 * 60000), title: '合唱群' },
    // Two buddies in one group chat; and a team's worker that does not name its lead.
    { id: 'grp-1', status: 'active', companion: { id: 'cindy-default', role: 'group' }, workspaceKind: 'dialogue', messageCount: 6 + Math.floor((Date.now() - t0) / 4000), lastActivityAt: iso(t0 - 5000), title: '群聊·阿杏（假） · 登录页改版' },
    { id: 'grp-2', status: 'active', companion: { id: 'bot_1_aaaaaa', role: 'group' }, workspaceKind: 'dialogue', messageCount: 3, lastActivityAt: iso(t0 - 20 * 60000), title: '群聊·小满（假） · 登录页改版' },
    { id: 'wrk-1', status: 'active', orcaRole: 'worker', workspaceKind: 'dialogue', source: 'desktop', messageCount: 5 + Math.floor((Date.now() - t0) / 4000), lastActivityAt: iso(t0 - 5000), title: '补边界用例' },
    ...opened.filter((o) => o.at <= Date.now()).map((o) => ({ id: o.id, status: 'active', workspaceKind: 'project', workingDir: o.project, createdAt: iso(o.at), messageCount: 0, lastActivityAt: iso(o.at), title: o.title })),
  ].map((s) => {
    const mine = written(s.id);
    const last = Math.max(Date.parse(s.lastActivityAt), ...mine.map((m) => Date.parse(m.createdAt)), atWork(s.id) === 'done' ? works.get(s.id).until : 0);
    return { createdAt: iso(t0 - 2 * 86400000), ...s, messageCount: s.messageCount + mine.length, lastActivityAt: iso(last) };
  });
  const written = (id) => wrote.filter((m) => m.sessionId === id && Date.parse(m.createdAt) <= Date.now());
  // By the folder alone, as the real one does it: task-d, in a folder below alpha, is in no list.
  const tasks = {
    '/Users/demo/Code/alpha': () => [
      { id: 'task-a', title: '重构登录页', agentKind: 'cc', archived: false, status: 'running', lastActivityAt: t0 - 2000 },
      { id: 'task-b', title: '委派：补测试', agentKind: 'cc', archived: false, status: phase() ? 'done' : 'running', lastActivityAt: t0 - 3000 },
    ],
    '/Users/demo/Code/beta': () => [
      { id: 'task-c', title: '整理文档', agentKind: 'codex', archived: false, status: 'error', lastActivityAt: t0 - 9000 },
    ],
  };
  const inProject = (project) => tasks[project]().concat(opened.filter((o) => o.project === project && o.at <= Date.now()).map((o) => ({ id: o.id, title: o.title, agentKind: 'cc', archived: false, status: 'done', lastActivityAt: o.at })))
    .map((t) => { const status = atWork(t.id); return status ? { ...t, status, lastActivityAt: status === 'done' ? works.get(t.id).until : works.get(t.id).from } : t; });
  // Who sent what, and from where (agentMeta.origin of a first message).
  const ORIGINS = {
    'task-b': { kind: 'session', senderBotId: 'cindy-default', senderSessionId: 'grp-1' },
    'task-c': { kind: 'session', senderBotId: 'bot_1_aaaaaa', senderSessionId: 'grp-2' },
    'task-d': { kind: 'session', senderSessionId: 'task-a' },
    'wrk-1': { kind: 'orca', senderSessionId: 'task-a' },
  };
  const err = (code) => Object.assign(new Error(code), { code });
  // What was said in some of them, for the search in what was said and for the summaries.
  const SAID = [
    ['task-a', 'user', '登录页改成可以扫码登录，原来的密码登录保留', 190],
    ['task-a', 'assistant', '改好了：登录页现在默认显示二维码，下面可以切回密码登录。扫码过期会自动刷新。', 180],
    ['task-b', 'user', '给登录页补上测试，扫码过期的情况也要有', 95],
    ['task-d', 'user', '写一份发布说明，登录页的改动放最前面', 50],
    ['task-c', 'user', '把安装说明整理成一页，截图放到最后', 70],
    ['task-c', 'assistant', '整理时出错了：有两张截图找不到，登录那一节先空着。', 60],
    ['dlg-1', 'user', '帮我写一篇博客草稿，讲讲像素办公室里的下午茶', 40],
    ['dlg-1', 'assistant', '草稿写好了，开头讲餐车，中间讲圣诞老人送下午茶，最后附三张截图。', 30],
    ['im-1', 'user', '下午茶还有谁没拿？', 600],
    ['im-1', 'assistant', '还有两份。', 599],
    ['im-1', 'user', '再帮我记下明天的读书会。', 590],
    ['im-1', 'assistant', '已经记下了。', 589],
  ].map(([sessionId, role, text, min], i) => ({ id: `m-${i + 1}`, clientId: `fake-message-${i + 1}`, sessionId, role, content: { text }, createdAt: iso(t0 - min * 60000) }));
  const FAR = [{ id: 'far-1', sessionId: 'far-a', role: 'user', content: '旧笔记本上的扫码登录还能用吗？', createdAt: iso(t0 - 26 * 3600000) }];
  const searched = (list, query, id) => {
    const words = String(query).toLowerCase().split(/\s+/).filter(Boolean);
    const textOf = (m) => (typeof m.content === 'string' ? m.content : m.content.text);
    return list.filter((m) => words.every((w) => textOf(m).toLowerCase().includes(w))).map((m, i) => ({ messageId: m.id, sessionId: id(m.sessionId), role: m.role, createdAt: m.createdAt, score: 1 / (61 + i), snippet: textOf(m), context: [{ id: m.id, sessionId: id(m.sessionId), role: m.role, content: m.content, createdAt: m.createdAt, isHit: true }] }));
  };
  // The plugin's own data folder, in this page only.
  const files = new Map();
  window.cindy = {
    onHostMessage(fn) { listeners.push(fn); },
    // A file of the plugin, a summary, or a picture for the media library, which is answered with its digest and not kept.
    send: async (m) => {
      calls.push(['send', m.type, m.kind || m.op]);
      if (m.type === 'fs-request') {
        if (m.op === 'write') files.set(m.path, m.content);
        else if (!files.has(m.path)) return { ok: false, errorCode: 'NOT_FOUND', message: '文件不存在' };
        const content = files.get(m.path);
        if (m.op === 'delete') files.delete(m.path);
        return m.op === 'read' ? { ok: true, content } : { ok: true };
      }
      // The auxiliary model, for the summaries: window.__fakeNoModel is an owner who has set none.
      if (m.kind === 'oneshot_text') {
        if (window.__fakeNoModel) return { ok: false, errorCode: 'NO_CANDIDATE', message: 'no model' };
        await new Promise((r) => setTimeout(r, 1500));
        const title = (/=== \w+ title ===\n(.*)/.exec(m.prompt) || [])[1] || '';
        if (m.prompt.includes('"stages"')) return { ok: true, model: 'fake/quick-1', text: JSON.stringify({ stages: [
          { start: 1, summary: '下午茶还有两份。', keywords: ['演示'] },
          { start: 2, summary: '记下了明天的读书会。', keywords: ['演示'] },
        ] }) };
        return { ok: true, model: 'fake/quick-1', text: JSON.stringify({ summary: `（假的总结）${title}：说了要什么，也做完了。`, keywords: ['演示', title] }) };
      }
      if (m.type !== 'cindy-request' || m.kind !== 'deposit_media') return { ok: true };
      const bytes = Uint8Array.from(atob(m.data), (c) => c.charCodeAt(0));
      const hash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), (b) => b.toString(16).padStart(2, '0')).join('');
      return { ok: true, url: `cindy-media://blobs/${hash}.png`, hash, ext: '.png', bytes: bytes.length };
    },
    companions: {
      capabilities: async () => ({ version: 1 }),
      list: async () => ({ companions: companions(), observedAt: Date.now() }),
      reply: async ({ companionId }) => ({ reply: { text: companionId === 'bot_1_aaaaaa' ? '## 已完成\n博客草稿写好了，放在共享文件夹。' : '好的，我先查一下。', createdAt: t0 - 50000, truncated: false } }),
      avatar: async () => ({ src: null, fallback: '杏' }),
      watch: async () => { setInterval(() => listeners.forEach((f) => f({ type: 'companions-changed', subscriptionId: 'sub-1', seq: 1 })), 5000); return { subscriptionId: 'sub-1' }; },
      unwatch: async () => ({}),
      open: async (a) => { calls.push(['companions.open', a]); return { opened: true }; },
      interaction: async ({ companionId, interactionRef }) => {
        calls.push(['companions.interaction', interactionRef]);
        if (companionId !== 'cindy-default' || !waiting().some((r) => r.ref === interactionRef)) throw err('TARGET_UNAVAILABLE');
        return { interaction: REQUESTS[interactionRef] };
      },
      answer: async ({ companionId, interactionRef, answer }) => {
        calls.push(['companions.answer', interactionRef, answer]);
        if (companionId !== 'cindy-default' || !waiting().some((r) => r.ref === interactionRef)) throw err('TARGET_UNAVAILABLE');
        if (answer.decision === 'allow') {
          if (!REQUESTS[interactionRef].allowHere) throw err('ALLOW_IN_CINDY');
          await new Promise((r) => setTimeout(r, 800));
          if (window.__fakeCancelAllow) return { answered: false };
        }
        answered.add(interactionRef);
        listeners.forEach((f) => f({ type: 'companions-changed', subscriptionId: 'sub-1', seq: 2 }));
        return { answered: true };
      },
    },
    targets,
    tasks: { capabilities: async () => ({ operations: [], messageContext: true, createPermissionMode: true }) },
    // Cindy's own boxes: window.__fakeCancelBox is an owner who closes them.
    confirm: async (a) => { calls.push(['confirm', a]); return { ok: true, confirmed: !window.__fakeCancelBox }; },
    pickModel: async (a) => {
      calls.push(['pickModel', a]);
      await new Promise((r) => setTimeout(r, 500));
      return window.__fakeCancelBox ? { ok: false, errorCode: 'CANCELLED', message: 'closed' } : { ok: true, route: { agentKind: 'cc', providerId: 'fake', model: 'fake-1', effort: '', fastMode: false } };
    },
    observe: {
      projectTasks: async ({ project }) => { if (!tasks[project]) throw err('TARGET_UNAVAILABLE'); return { tasks: inProject(project) }; },
      openTask: async (a) => { calls.push(['observe.openTask', a]); if (!Object.keys(tasks).some((project) => inProject(project).some((t) => t.id === a.taskId))) throw err('TARGET_UNAVAILABLE'); return { opened: true }; },
      openSession: async (a) => { calls.push(['observe.openSession', a]); return { opened: true }; },
      sessionStatus: async ({ sessionIds }) => ({ sessions: sessionIds.map((id) => ({ id, status: id === 'task-d' && phase() ? 'done' : id === 'task-d' ? 'running' : 'idle' })) }),
    },
    host: {
      call: async (server, name, args) => {
        calls.push(['host.call', name]);
        if (name === 'list_sessions' && args.device === 'old-laptop') return tool({ ok: true, sessions: [{ id: 'far-a', status: 'active', workspaceKind: 'project', workingDir: '/Users/demo/Code/old-site', messageCount: 4, createdAt: iso(t0 - 3 * 86400000), lastActivityAt: iso(t0 - 26 * 3600000), title: '旧登录页' }], hasMore: false });
        if (name === 'list_sessions') return tool({ ok: true, sessions: sessions().map((x) => ({ ...x, sessionUrl: `cindy://session/${x.id}?device=fake-mac` })), hasMore: false });
        if (name === 'get_task_digest') {
          const busy = atWork(args.session_id) || (['dlg-1', 'grp-1', 'wrk-1'].includes(args.session_id) ? 'running' : 'done');
          return tool({ ok: true, phase: busy === 'running' ? 'running' : 'finished', elapsed_minutes: 3, idle_minutes: 1, last_assistant_line: '博客草稿写好了' });
        }
        if (name === 'list_history_devices') return tool({ ok: true, devices: [{ deviceId: 'local', local: true, available: true }, { deviceId: 'old-laptop', deviceName: '旧笔记本', local: false, available: true }] });
        if (name === 'search_chat_history') {
          await new Promise((r) => setTimeout(r, args.device === 'local' ? 300 : 900));
          if (args.device === 'local') {
            const hits = searched(SAID, args.query, (id) => id);
            return tool({ ok: true, hits, sessions: Object.fromEntries(hits.map((h) => [h.sessionId, { title: (sessions().find((s) => s.id === h.sessionId) || {}).title, source: 'desktop' }])), nextCursor: null, hasMore: false });
          }
          const hits = searched(FAR, args.query, (id) => `${args.device}::${id}`);
          return tool({ ok: true, groups: [{ deviceId: args.device, deviceName: '旧笔记本', local: false, available: true, ok: true, hits, sessions: Object.fromEntries(hits.map((h) => [h.sessionId, { title: '旧登录页', workingDir: '/Users/demo/Code/old-site', source: 'desktop' }])), nextCursor: null, hasMore: false }], partial: false, hasMore: false });
        }
        // What somebody was sent, by the user messages of a conversation alone: who opened it is in the first one.
        if (name === 'get_chat_history' && args.roles && args.roles.length === 1 && args.roles[0] === 'user') {
          const [id] = args.session_ids;
          const first = opened.some((o) => o.id === id) ? [] : [{ id: `first-${id}`, clientId: `first-${id}`, sessionId: id, role: 'user', content: '…', createdAt: iso(t0 - 2 * 86400000), agentMeta: ORIGINS[id] ? { origin: ORIGINS[id] } : {} }];
          const list = [...first, ...SAID.filter((m) => m.sessionId === id && m.role === 'user'), ...written(id)].filter((m) => (!args.from || m.createdAt >= args.from) && (!args.to || m.createdAt < args.to));
          return tool({ ok: true, messages: (args.order === 'desc' ? list.reverse() : list).slice(0, args.limit), hasMore: list.length > args.limit });
        }
        // One millisecond's messages (the link to a found one), or a conversation for its summary.
        if (name === 'get_chat_history' && (args.from || (args.roles && args.roles.length === 2))) {
          const list = SAID.filter((m) => m.sessionId === args.session_ids[0] && (!args.from || m.createdAt >= args.from) && (!args.to || m.createdAt < args.to));
          return tool({ ok: true, messages: args.order === 'desc' ? list.slice().reverse() : list, hasMore: false });
        }
        if (name === 'get_chat_history') {
          return tool({ ok: true, messages: [{ role: 'tool_use', toolUseId: 'u-' + args.session_ids[0], createdAt: iso(Date.now() - 2000), content: { toolName: 'Agent', input: { description: '查接口文档', subagent_type: 'Explore' } } }] });
        }
        return tool({ ok: false, errorCode: 'NOT_FOUND' });
      },
    },
  };
})();
