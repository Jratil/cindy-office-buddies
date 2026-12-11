// Fake `cindy` host for the bridge harness: same shapes as the real APIs (manual §4.11.8/9 and
// the measured history tools), canned data that changes over time. Dev-only, never packaged.
(function () {
  const t0 = Date.now();
  const iso = (ms) => new Date(ms).toISOString();
  const tool = (obj) => ({ content: [{ type: 'text', text: JSON.stringify(obj) }] });
  const listeners = [];
  const calls = (window.__fakeCalls = []);
  const phase = () => Math.floor((Date.now() - t0) / 20000) % 2;
  // What 阿杏 waits on while phase 1 lasts, as companions.interaction() details it; a request answered
  // through companions.answer() is gone for good. An Allow "opens Cindy's box" (a short wait) and is
  // allowed there, unless window.__fakeCancelAllow is set (cancelled in the box).
  const answered = new Set();
  const REQUESTS = {
    r1: { ref: 'r1', kind: 'question', questions: [{ question: '要不要继续？', header: '下一步', multiSelect: false, options: [{ label: '继续', description: '按现在的方案做完' }, { label: '先停一下', description: null }] }] },
    r2: { ref: 'r2', kind: 'permission', action: 'command', tool: 'Bash', subject: null, preview: 'npm test -- --watch=false', allowHere: true },
    r3: { ref: 'r3', kind: 'permission', action: 'file-write', tool: 'Write', subject: 'src/login.js', preview: 'src/login.js', allowHere: false },
  };
  const waiting = () => (phase() ? [{ ref: 'r1', kind: 'question', title: '要不要继续？' }, { ref: 'r2', kind: 'permission', title: 'Bash' }, { ref: 'r3', kind: 'permission', title: 'Write' }].filter((r) => !answered.has(r.ref)) : []);
  const companions = () => [
    { id: 'cindy-default', name: '阿杏（假）', description: '默认伙伴', home: { isSelf: true, online: true, deviceName: '这台 Mac' },
      status: phase() ? 'awaiting' : 'running',
      activity: phase() ? { phase: 'needs-interaction', summary: '等你确认', startedAt: t0 - 60000 } : { phase: 'running', workingPhase: 'searching', summary: '查资料', startedAt: t0 - 300000, lastActivityAt: Date.now() },
      interactions: waiting(), lastReplyAt: t0 - 100000 },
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
    // What the logic page asks the host itself: only keeping a picture (the group photo, a look's
    // template) is answered, with the sha256 Cindy names it by; nothing is kept.
    send: async (m) => {
      calls.push(['send', m.type, m.kind]);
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
