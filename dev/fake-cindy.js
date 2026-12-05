// Fake `cindy` host for the bridge harness: same shapes as the real APIs (manual §4.11.8/9 and
// the measured history tools), canned data that changes over time. Dev-only, never packaged.
(function () {
  const t0 = Date.now();
  const iso = (ms) => new Date(ms).toISOString();
  const tool = (obj) => ({ content: [{ type: 'text', text: JSON.stringify(obj) }] });
  const listeners = [];
  const calls = (window.__fakeCalls = []);
  const phase = () => Math.floor((Date.now() - t0) / 20000) % 2;
  const companions = () => [
    { id: 'cindy-default', name: '阿杏（假）', description: '默认伙伴', home: { isSelf: true, online: true, deviceName: '这台 Mac' },
      status: phase() ? 'awaiting' : 'running',
      activity: phase() ? { phase: 'needs-interaction', summary: '等你确认', startedAt: t0 - 60000 } : { phase: 'running', workingPhase: 'searching', summary: '查资料', startedAt: t0 - 300000, lastActivityAt: Date.now() },
      interactions: phase() ? [{ ref: 'r1', kind: 'question', title: '要不要继续？' }] : [], lastReplyAt: t0 - 100000 },
    { id: 'bot_1_aaaaaa', name: '小满（假）', description: '', home: { isSelf: true, online: true, deviceName: '这台 Mac' },
      status: 'unread', unread: true, activity: { phase: 'completed' }, interactions: [], lastReplyAt: t0 - 50000 },
    { id: 'bot_2_bbbbbb', name: '老周（假）', description: '', home: { isSelf: false, online: false, deviceName: '旧笔记本' },
      status: 'offline', activity: { phase: 'unknown' }, interactions: [], lastReplyAt: 0 },
  ];
  const sessions = () => [
    { id: 'main-1', status: 'active', companion: { id: 'cindy-default', role: 'canonical' }, workspaceKind: 'dialogue', messageCount: 10 + Math.floor((Date.now() - t0) / 3000), lastActivityAt: iso(t0 - 1000), title: '主对话' },
    { id: 'task-a', status: 'active', workspaceKind: 'project', workingDir: '/Users/demo/Code/alpha', userSendAt: iso(t0), messageCount: 40, lastActivityAt: iso(t0 - 2000), title: '重构登录页' },
    { id: 'task-b', status: 'active', workspaceKind: 'project', workingDir: '/Users/demo/Code/alpha/.cindy-worktrees/fix', messageCount: 8, lastActivityAt: iso(t0 - 3000), title: '委派：补测试' },
    { id: 'task-c', status: 'active', workspaceKind: 'project', workingDir: '/Users/demo/Code/beta', userSendAt: iso(t0), messageCount: 5, lastActivityAt: iso(t0 - 9000), title: '整理文档' },
    { id: 'dlg-1', status: 'active', workspaceKind: 'dialogue', source: 'desktop', messageCount: 3 + Math.floor((Date.now() - t0) / 5000), lastActivityAt: iso(t0 - 4000), title: '帮我写博客草稿' },
    { id: 'im-1', status: 'active', companion: { id: 'cindy-default', role: 'channel', channel: 'feishu' }, workspaceKind: 'dialogue', messageCount: 2, lastActivityAt: iso(t0 - 600000), title: '飞书群聊' },
  ];
  const tasks = {
    '/Users/demo/Code/alpha': () => [
      { id: 'task-a', title: '重构登录页', agentKind: 'cc', archived: false, status: 'running', lastActivityAt: t0 - 2000 },
      { id: 'task-b', title: '委派：补测试', agentKind: 'cc', archived: false, status: phase() ? 'done' : 'running', lastActivityAt: t0 - 3000 },
    ],
    '/Users/demo/Code/beta': () => [
      { id: 'task-c', title: '整理文档', agentKind: 'codex', archived: false, status: 'error', lastActivityAt: t0 - 9000 },
    ],
  };
  const err = (code) => Object.assign(new Error(code), { code });
  window.cindy = {
    onHostMessage(fn) { listeners.push(fn); },
    companions: {
      capabilities: async () => ({ version: 1 }),
      list: async () => ({ companions: companions(), observedAt: Date.now() }),
      reply: async ({ companionId }) => ({ reply: { text: companionId === 'bot_1_aaaaaa' ? '## 已完成\n博客草稿写好了，放在共享文件夹。' : '好的，我先查一下。', createdAt: t0 - 50000, truncated: false } }),
      avatar: async () => ({ src: null, fallback: '俊' }),
      watch: async () => { setInterval(() => listeners.forEach((f) => f({ type: 'companions-changed', subscriptionId: 'sub-1', seq: 1 })), 5000); return { subscriptionId: 'sub-1' }; },
      unwatch: async () => ({}),
      open: async (a) => { calls.push(['companions.open', a]); return { opened: true }; },
    },
    observe: {
      projectTasks: async ({ project }) => { if (!tasks[project]) throw err('TARGET_UNAVAILABLE'); return { tasks: tasks[project]() }; },
      openTask: async (a) => { calls.push(['observe.openTask', a]); return { opened: true }; },
      openSession: async (a) => { calls.push(['observe.openSession', a]); return { opened: true }; },
    },
    host: {
      call: async (server, name, args) => {
        calls.push(['host.call', name]);
        if (name === 'list_sessions') return tool({ ok: true, sessions: sessions(), hasMore: false });
        if (name === 'get_task_digest') return tool({ ok: true, phase: args.session_id === 'dlg-1' ? 'running' : 'finished', elapsed_minutes: 3, idle_minutes: 1, last_assistant_line: '博客草稿写好了' });
        if (name === 'get_chat_history') {
          if (args.roles && args.roles[0] === 'user') return tool({ ok: true, messages: [{ agentMeta: args.session_ids[0] === 'task-b' ? { origin: { senderBotId: 'cindy-default' } } : {} }] });
          return tool({ ok: true, messages: [{ role: 'tool_use', toolUseId: 'u-' + args.session_ids[0], createdAt: iso(Date.now() - 2000), content: { toolName: 'Agent', input: { description: '查接口文档', subagent_type: 'Explore' } } }] });
        }
        return tool({ ok: false, errorCode: 'NOT_FOUND' });
      },
    },
  };
})();
