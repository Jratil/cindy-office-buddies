# Security / 安全说明

Cindy Office Buddies is a read-only view of your Cindy buddies and agent sessions. This file records what
the plugin can and cannot do, and the pre-release security check (2026-12-05, commit after
`18dbe4f`; updated for 0.1.1: item 6 covers the saved order of rooms and areas and the kept "who sent this task" results, item 3 the wider check; updated for 0.1.4: item 6 covers the saved office style, kept only once the owner picks one). 中文在后半部分。

## English

### What the plugin does

- Reads: buddy list and status (`cindy.companions`), project tasks (`cindy.observe.projectTasks`),
  and four read-only history tools (below).
- Opens a conversation in Cindy when you click someone (`companions.open`, `observe.openTask`,
  `observe.openSession`). That is the only action it takes.
- Never answers, approves, sends, creates or changes anything.

### Pre-release check

| # | Check | Result | Where |
| --- | --- | --- | --- |
| 1 | No network: no external URLs, fonts or images; `ghost.json` declares no `network` | Pass | The page only requests Cindy's own plugin endpoints `/wake`, `/app-context`, `/kv`. The runtime files (`plugin/main.js`, `office.js`, `office.css`, `main-view.html`, `boot.js`) contain no `http(s)://`, `@font-face` or external `url()`; the plugin READMEs only contain a text link to the project that inspired it. Buddy portraits are accepted only as inline `data:image/png|jpeg|webp;base64` (checked in `src/logic.js`, again in `src/model.js` `safeAvatar` and at draw time in `src/render.js`) |
| 2 | No model calls; never starts agents, creates tasks or sends messages | Pass | `ghost.json` declares only `agent.companions`, `agent.observe` and `agent.hostTools: ["history"]`. `companions.reply` only reads a buddy's latest reply. No `cindy.model*`, `agent.tasks`, `agent.targets`, `command` or `tools`. Arrange mode and the top-bar tips (0.1.1) add no permission and no host call |
| 3 | Host tools: only the read-only ones, hard-coded | Pass (fixed in this check) | `HOST_TOOLS` in `src/logic.js`: `list_history_devices`, `list_sessions`, `get_task_digest`, `get_chat_history`. `call()` and `remoteCall()` refuse anything else with `TOOL_NOT_ALLOWED` before it reaches the host (unit test). `get_chat_history` is used only for (a) the first user message of each task or local conversation the office draws, to read `agentMeta.origin.senderBotId` (which buddy sent it; since 0.1.1 every drawn task is checked, at most 4 a round, each only once: the answer is kept in the logic page's memory, the message text is dropped right away and never stored or shown), and (b) tool-call rows of running tasks (tool name and short input); tool output is never read |
| 4 | HTML built from data is escaped or whitelisted | Pass (fixed in this check) | All text goes through `esc()` / `_esc()` or `textContent`. Status pill classes now come from a whitelist (`pillClass()`); inline colours only accept `#rgb` / `#rrggbb` (`safeColor()`); theme tokens were already normalised to hex. The canvas draws text, not HTML |
| 5 | Messages between the logic page and pages are checked | Pass (fixed in this check) | The channel is a same-origin `BroadcastChannel` (only the plugin's own pages). View → logic: known types only, ids are strings of 1–80 characters, at most 32 views, open targets limited to companion / task / session with an id of 1–200 characters. Logic → view: `validLogicMessage()` accepts only `snapshot` (object, `v: 1`, sources with item arrays), `result` and `welcome`; the model normalises every field (statuses from a fixed set) |
| 6 | Only UI preferences are stored | Pass | `/kv` (plugin storage) and, in the standalone preview only, `localStorage['office-buddies-prefs']` hold three booleans (demo data, Christmas decorations, hide quiet projects), the interface language once the owner picks one with the language switch (`zh-CN` or `en`; anything else is ignored when loaded), since 0.1.4 the office style, saved only once the owner picks one with the **Open plan** switch (`open` or `rooms`; nothing saved, or anything else, means the open plan, the default: `officeStyle()` in `src/layout.js`, `prefsFromStore()` / `prefsToStore()` in `src/app.js`) and which one-time notes have been shown (`seen`: known note ids only, now just `openPlan`, the note about the new style; anything else is dropped when loaded) and, since 0.1.1, the order of rooms and areas set with **Arrange**, which is a UI preference like the switches and stays in plugin storage on this computer. The order is a list of at most 100 short keys: `standalone`, or `c:` / `p:` / `r:` followed by a 32-bit hash (base 36) of the buddy id, project path or computer id, so no path, name or id is stored as text (a `lounge` key saved by an earlier build is dropped when loaded: the lounge is fixed in the middle of the office since then). It is checked when loaded (`validateOrder()` in `src/arrange.js`: strings only, at most 16 characters, that key pattern, no repeats, at most 100) and anything else is dropped. Since 0.1.1 the same object also keeps the "who sent this task" results, so the "X派" tags show as soon as the office opens instead of after a round of lookups: at most 500 entries, each a hashed task key (32-bit hash, base 36) and the sending buddy's id or "not sent by a buddy"; no titles, message text or paths. Entries not seen for 30 days are dropped, the least recently seen go first beyond 500, failed lookups are never stored, and the whole list is checked when loaded (a wrong shape is thrown away and looked up again; `src/origins.js`). It is written at most every 30 s, merged into the stored object under a lock all the plugin's pages share (`src/kvstore.js`), so the switches and the order are never overwritten. Like the rest, it stays in this computer's plugin storage and is removed with the plugin. Replies, titles and conversation snippets live in page memory only. Tasks older than 7 days are dropped in the logic page and never reach the page |
| 7 | No secrets, no third-party dependencies | Pass | `package.json` has no dependencies; no keys or tokens in the repository; no third-party code or art (see `THIRD_PARTY_NOTICES.md`) |
| 8 | Build and screenshot scripts are not in the `.cindy` | Pass | The package is built from `plugin/` only: `README*.md`, `assets/icon.png`, `boot.js`, `ghost.json`, `locales/*`, `main-view.html`, `main.js`, `office.css`, `office.js`. `scripts/`, `dev/`, `docs/`, `test/` are outside it |

Also checked: no `eval`, `new Function`, string timers, `document.write` or `insertAdjacentHTML`.

### Notes

- The `history` host-tool group can read full chat history; the plugin's own whitelist and the
  read patterns above keep what it reads small. The permission is still broader than what is used.
- Verify yourself: `npm test` (includes the whitelist and message checks), and
  `grep -nE "https?://|fetch\(" plugin/*.js plugin/*.css plugin/*.html` should show only the three same-origin endpoints.

### Reporting a problem

Open an issue on the repository, or tell the maintainer directly. Please do not include personal
data from your Cindy in reports.

## 中文

### 插件做什么

- 读取：伙伴名单和状态（`cindy.companions`）、项目任务（`cindy.observe.projectTasks`），以及下面
  四个只读的历史工具。
- 点人时在 Cindy 里打开对应对话（`companions.open`、`observe.openTask`、`observe.openSession`），
  这是它唯一会做的操作。
- 不回答、不批准、不发送、不新建、不修改任何内容。

### 发布前检查

2026-12-05 做的检查（`18dbe4f` 之后的提交）；0.1.1 更新：第 6 项加上了「整理布局」保存的顺序和保存的「谁派的」结果，第 3 项写明「谁派的」现在查所有画出来的任务；0.1.4 更新：第 6 项加上了「开放式办公室」开关存下的办公室样式（主人点过开关才存）。

| # | 检查项 | 结论 | 依据 |
| --- | --- | --- | --- |
| 1 | 不联网：没有外部 URL、字体、图片；`ghost.json` 不声明 `network` | 通过 | 页面只请求 Cindy 给插件的同源地址 `/wake`、`/app-context`、`/kv`。运行文件（`plugin/main.js`、`office.js`、`office.css`、`main-view.html`、`boot.js`）里没有 `http(s)://`、`@font-face` 或外部 `url()`；插件 README 里只有一个指向灵感来源项目的文字链接。伙伴头像只接受内嵌的 `data:image/png|jpeg|webp;base64`（`src/logic.js` 先查一次，`src/model.js` 的 `safeAvatar` 和 `src/render.js` 画之前各再查一次） |
| 2 | 不调模型，不主动发起 agent、不新建任务、不发消息 | 通过 | `ghost.json` 只声明 `agent.companions`、`agent.observe`、`agent.hostTools: ["history"]`。`companions.reply` 只是读伙伴的最后一条回复。没有 `cindy.model*`、`agent.tasks`、`agent.targets`、`command`、`tools`。0.1.1 的整理布局和顶栏提示不加权限，也不调用宿主 |
| 3 | 宿主工具只调用只读的几个，并写死白名单 | 通过（本次修复） | `src/logic.js` 的 `HOST_TOOLS`：`list_history_devices`、`list_sessions`、`get_task_digest`、`get_chat_history`。`call()` 和 `remoteCall()` 遇到其他工具名直接拒绝（`TOOL_NOT_ALLOWED`），请求到不了宿主（有单元测试）。`get_chat_history` 只用来读（一）画出来的每个任务和本机对话的第一条用户消息，看 `agentMeta.origin.senderBotId`（是哪位伙伴派的；0.1.1 起所有画出来的任务都查，每轮最多 4 个，每个只查一次，结果留在逻辑页内存里，消息正文读到后立即丢掉，不保存也不显示），（二）正在运行的任务的工具调用行（工具名和简短输入）；从不读工具输出 |
| 4 | 拼 HTML 用到的字段全部转义或按白名单校验 | 通过（本次修复） | 文字一律经过 `esc()` / `_esc()` 或 `textContent`。状态标签的 class 改成白名单（`pillClass()`）；行内颜色只接受 `#rgb` / `#rrggbb`（`safeColor()`）；主题色原本就规范成十六进制。画布上画的是文字，不是 HTML |
| 5 | 逻辑页和页面之间的消息要校验 | 通过（本次修复） | 通道是同源的 `BroadcastChannel`，只有插件自己的页面能收发。页面 → 逻辑页：只认已知类型，id 必须是 1–80 个字符的字符串，最多 32 个页面，打开目标只能是伙伴 / 任务 / 会话且 id 为 1–200 个字符。逻辑页 → 页面：`validLogicMessage()` 只接受 `snapshot`（对象、`v: 1`、各来源的 items 是数组）、`result`、`welcome`；数据再经过模型逐字段规范（状态只取固定集合） |
| 6 | 本地只存界面偏好，不存对话内容 | 通过 | `/kv`（插件存储）和仅在独立预览里用的 `localStorage['office-buddies-prefs']`，只存三个开关（演示数据、圣诞装饰、隐藏安静的项目）、主人用语言按钮选过的界面语言（只认 `zh-CN` 或 `en`，其他值读入时忽略），0.1.4 起主人用「开放式办公室」开关选过的办公室样式（点过开关才存；只认 `open` 或 `rooms`，没存或其他值一律当作默认的开放式，见 `src/layout.js` 的 `officeStyle()` 和 `src/app.js` 的 `prefsFromStore()` / `prefsToStore()`）、已经提示过的一次性说明（`seen`：只认已知的说明编号，现在只有 `openPlan`，即新样式的那条提示；其他值读入时丢掉），以及 0.1.1 起「整理布局」排出的房间和区域顺序。顺序和开关一样是界面偏好，只存在这台电脑的插件存储里。它是最多 100 个短键的列表：`standalone`，或 `c:` / `p:` / `r:` 加上伙伴 id、项目路径、电脑 id 的 32 位哈希（36 进制），不会以明文存下路径、名字或 id（以前版本存下的 `lounge` 读入时丢掉：休息区从此固定在中间）。读入时校验（`src/arrange.js` 的 `validateOrder()`：只收字符串，最长 16 个字符，符合上面的格式，不重复，最多 100 个），其他内容一律丢掉。0.1.1 起同一份数据里还存「谁派的」识别结果，这样重开办公室时「X派」牌子立刻就有，不用等查一轮：最多 500 条，每条是任务编号的哈希短键（32 位哈希、36 进制）和派它的伙伴编号，或者「不是伙伴派的」；不存标题、消息内容和路径。30 天没再出现的条目会清掉，超过 500 条时先淘汰最久没用到的，查询失败的不存，载入时整体校验（格式不对就丢掉重查；见 `src/origins.js`）。最多每 30 秒写一次，在插件各页面共用的锁里合并写入（`src/kvstore.js`），不会覆盖开关和顺序。和其他内容一样只存在这台电脑的插件存储里，卸下插件时一起清除。回复、标题、对话片段只在页面内存里。超过 7 天的任务在逻辑页就被丢掉，不传给页面 |
| 7 | 没有密钥，没有第三方依赖 | 通过 | `package.json` 没有任何依赖；仓库里没有密钥或令牌；没有第三方代码或美术素材（见 `THIRD_PARTY_NOTICES.md`） |
| 8 | 构建和截图脚本不进 `.cindy` | 通过 | 包只从 `plugin/` 目录打：`README*.md`、`assets/icon.png`、`boot.js`、`ghost.json`、`locales/*`、`main-view.html`、`main.js`、`office.css`、`office.js`。`scripts/`、`dev/`、`docs/`、`test/` 都在包外 |

另外查过：没有 `eval`、`new Function`、字符串形式的定时器、`document.write` 或 `insertAdjacentHTML`。

### 说明

- `history` 这组宿主工具能读完整聊天历史；插件自己的白名单和上面的读取方式让实际读到的内容很少，
  但声明的权限仍比实际用到的大。
- 自己核对：`npm test`（含白名单和消息校验的测试）；`grep -nE "https?://|fetch\(" plugin/*.js plugin/*.css plugin/*.html`
  应该只看到上面三个同源地址。

### 报告问题

在仓库里开 issue，或直接联系维护者。报告里请不要附带你 Cindy 里的个人数据。
