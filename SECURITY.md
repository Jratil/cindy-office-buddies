# Security / 安全说明

Cindy Office Buddies is a view of your Cindy buddies and agent sessions that acts only when you click (it opens a conversation, or answers a buddy's question or tool approval). This file records what
the plugin can and cannot do, and the pre-release security check (2026-12-05, commit after
`18dbe4f`; updated for 0.1.1: item 6 covers the saved order of rooms and areas and the kept "who sent this task" results, item 3 the wider check; updated for 0.1.4: item 6 covers the saved office style, kept only once the owner picks one; updated after 0.1.4 for custom looks: item 1 covers the picture read for a custom look, item 6 the little people kept from it; updated after 0.1.4 for drawing a custom look in a Cindy chat: "What the plugin does" and item 2 cover the two tools Cindy's agent can call (`look_template`, and `set_look`, which asks every time), item 6 the looks `set_look` saves or removes, the new item 9 the pictures put into the media library, the notes the confirmation and how to undo a look; updated for the look library: a third tool, `check_look`, shows how a drawn picture would look without putting it on, the template is the built-in Raincoat girl, `set_look` keeps each new look in the library and can put on a saved one by its name, item 9 counts the check previews; updated for the title-bar icon: "What the plugin does" and items 1, 2, 5, 6 and 8 cover the icon in Cindy's title bar, the page it opens in the right sidebar (`mcpApps`, `app-view.html`) and the fourth tool, `office_view`, which only that page can call; the notes the confirmation Cindy asks for them; updated for the group photo and the owner's own office: "What the plugin does" and items 1, 5, 6 and 9 cover the group photo (put into the media library, through `office_view`'s new `photo` operation from the title-bar page) and the look the owner wears in their own office, the notes what the photo shows). 中文在后半部分。

Updated after 0.1.5 for answering a buddy from the office (2026-12-10): "What the plugin does" and items 2, 5 and 6 cover the answers sent when the owner clicks and the two permissions Cindy requires for them (`agent.tasks`, `agent.targets`); the new item 10 the checks on an answer and Cindy's own confirmation for Allow; the notes how Cindy asks for the permissions.

## English

### What the plugin does

- Reads: buddy list and status (`cindy.companions`), project tasks (`cindy.observe.projectTasks`),
  and four read-only history tools (below).
- Shows the office in two places: a full page from the left navigation (`mainView`), and a page in
  Cindy's right sidebar opened from an icon at the top right of the window, on every page
  (`mcpApps`: a `window.titlebar` button and the view it opens, `app-view.html`). That page is the
  same office running in Cindy's sandbox for plugin pages, so it gets the office's data, settings
  and looks only through the fourth tool, `office_view`, which only that page can call (the AI never
  sees it). Neither place reads anything the office does not already read.
- Takes a group photo when you pick **Group photo** under **More**: the page draws the whole office
  into a PNG (with the names the office shows on its tags, not its speech bubbles), the logic page
  puts it into your media library under the plugin's name (item 9), and the photo's window offers it
  as a file through Cindy's own viewer (full page: its Save As) or Cindy's save dialog (title-bar
  page: `app.downloadFile`). The plugin never writes a file itself.
- Opens a conversation in Cindy when you click someone (`companions.open`, `observe.openTask`,
  `observe.openSession`).
- Answers a buddy when you click in the details panel (after 0.1.5; `companions.interaction` to read
  what a waiting question or tool approval asks, `companions.answer` to answer it). It only answers
  requests Cindy lists for your buddies, in their own conversations or in tasks they sent out: a
  question with one of that question's own options, a tool approval with Deny, or Allow, which Cindy
  then confirms in its own box showing the whole request; only your click there lets it go ahead
  (the page can neither draw nor click that box). It cannot allow what the box can't show whole
  (writing a file, long steps: those open in Cindy), cannot "always allow", type an answer, change a
  tool's input, answer a plan or anything of your own tasks. Opening and answering are the only
  actions it takes, and only on your click. Cindy lets a plugin answer only with two more
  permissions, `agent.tasks` and `agent.targets` (below and item 10).
- `look_template` (get the template picture; read-only), a tool Cindy's agent can call in a chat: finds the
  buddy, project or area by the name given, draws its template picture (the built-in Raincoat girl in
  3 views or 28 poses), puts it into your media library and returns its address, the prompt, the next
  steps and the names of the looks already in the look library. It does not draw your character, call a
  model or change any look.
- `check_look` (check the look; read-only), the second tool: takes the picture the agent drew and handed
  over (PNG, JPEG or WebP), converts and checks it like the **Custom look** window and returns a small
  preview of how that buddy or area would look. It saves nothing and puts nothing on.
- `set_look` (put on the look), the third tool: puts the drawn picture (checked the same way) on that
  buddy or area and keeps its look in the look library (under a name, if one is given), or with
  `save_only` only keeps it in the library and puts it on nobody, or puts on a look
  already in the library by its name (`look`), or with `restore` takes the look off; then returns a small
  preview. Cindy asks you to confirm every call. It calls no model, sends nothing and keeps only the
  little person made from the picture, never the picture.
- The two permissions answering needs, as Cindy describes them: `agent.tasks` ("Can create and manage
  its own Cindy tasks") lets a plugin create tasks, message them, read their results and stop them
  (only tasks it created itself); `agent.targets` ("Can send messages to projects, existing tasks and
  companions") lets a plugin list project folders, tasks and buddies by name and send them text and
  pictures, which may start AI work and cost model usage, but not read other tasks' history, change
  their settings or stop them. This plugin uses neither for that: no code calls `cindy.tasks` or
  `cindy.targets` (a unit test checks the source), and the only thing sent is the answer you clicked.
- Never sends anything else: no messages, no new or changed tasks, conversations or settings. Besides
  its own storage (item 6), the only things it writes are the tools' small pictures and the
  group photos you take, into your media library under its name (item 9).

### Pre-release check

| # | Check | Result | Where |
| --- | --- | --- | --- |
| 1 | No network: no external URLs, fonts or images; `ghost.json` declares no `network` | Pass | The pages only request Cindy's own plugin endpoints `/wake`, `/app-context`, `/kv` and, in the logic page for `check_look` and `set_look` only, `/media/<the picture handed over>` (the host serves only media handed to this plugin or stored by it); the full page, after a group photo, shows that photo from `/media/<photo>.png` and links it to `/preview/<photo>.png`, which Cindy opens in its own image viewer when clicked (only media of this plugin; a script cannot open it). The title-bar page (`app-view.html`) is one self-contained file, its style and script inline, that loads nothing: Cindy gives it the MCP Apps SDK, and it only talks to Cindy (calls of `office_view`); it declares no extra CSP domains. The runtime files (`plugin/main.js`, `office.js`, `office.css`, `main-view.html`, `app-view.html`, `boot.js`) contain no `http(s)://`, `@font-face` or external `url()`; the plugin READMEs only contain a text link to the project that inspired it. Buddy portraits are accepted only as inline `data:image/png|jpeg|webp;base64` (checked in `src/logic.js`, again in `src/model.js` `safeAvatar` and at draw time in `src/render.js`). A picture for a custom look (**Custom look** on a buddy's card) is read only in the page: the file picked, dropped or pasted must be PNG, JPEG or WebP by its first bytes, at most 20 MB and 4096 px a side (read from its header before decoding, `src/customui.js`); it is decoded by the browser (`createImageBitmap`), converted in the page (`src/custom.js`) and let go; it is never sent anywhere or kept |
| 2 | No model calls; never starts agents, creates tasks or sends messages; the only tools are the three for custom looks and the title-bar page's own | Pass | `ghost.json` declares `mainView` and `mcpApps` (where the office shows: a full page, and a page in the right sidebar opened from a `window.titlebar` button; no data access of their own), `agent.companions`, `agent.observe`, `agent.hostTools: ["history"]`, `cindy.media: ["deposit"]` (item 9) and three `tools` that Cindy's agent can call in a chat. `look_template` (read-only; follows the conversation's permission mode) finds the buddy, project or area by the name given (buddies, projects, standalone conversations, another computer, a buddy's own conversations: the same areas as the **Custom look** window), draws its template picture (the built-in Raincoat girl in 3 views or 28 poses, drawn from her own frames), puts it into the media library and returns its address, the prompt, the next steps and the names of the looks in the look library; when the name matches nothing or several, it returns the candidates' names instead (the same for `check_look` and `set_look`). `check_look` (read-only; also follows the permission mode) reads and checks a picture handed over as an attachment exactly as `set_look` does (below) and returns a preview of how it would look; it saves no look and puts nothing on. `set_look` (declared `approval: "each-call"`: Cindy asks the owner to confirm every call, whatever the conversation's permission mode) takes the picture handed over as an attachment (PNG, JPEG or WebP; only its pixels are read, on this computer, then it is dropped: never sent anywhere or kept), converts and checks it exactly like the window (`src/custom.js`), keeps its look in the look library (under `name`, if given) and puts it on that buddy or area (item 6), tells any open office to reload its looks and returns a small preview; with `look` it puts on a look already in the library, found by its name, instead of a picture; with `restore: true` it removes the look instead; when the picture doesn't fit (figures touching, no plain background…) nothing changes and the reasons come back, so the picture can be redrawn. None of the tools calls a model (the drawing is the agent's own image-tool call, such as Art, under the owner's model settings and costs), sends messages, starts tasks or reads anything new: names are matched against what the office already reads (the buddy list, and projects from the same four history tools, item 3). `office_view` is visible only to the title-bar page (`mcpApps.ui.tools`: `visibility: ["app"]`), never to the AI, and Cindy runs it without asking because the call comes from the plugin's own page: it says hello (and gets the same snapshot the plugin's other pages get over their channel), opens what the owner clicks (the same open as the full page), reads and writes the office's own storage (`/kv`: the same object the other pages write, under the same lock, which the logic page takes for the page and lets go after at most 15 s) and nothing else (`src/viewtool.js`). `companions.reply` only reads a buddy's latest reply. No `cindy.model*` or `command`; `agent.tasks` and `agent.targets` are declared only because Cindy requires both before `companions.answer` (item 10), and no code calls `cindy.tasks` or `cindy.targets`. `office_view` also carries the title-bar page's answers (`answer`), checked like those from the channel (item 10). Arrange mode and the top-bar tips (0.1.1) add no permission and no host call |
| 3 | Host tools: only the read-only ones, hard-coded | Pass (fixed in this check) | `HOST_TOOLS` in `src/logic.js`: `list_history_devices`, `list_sessions`, `get_task_digest`, `get_chat_history`. `call()` and `remoteCall()` refuse anything else with `TOOL_NOT_ALLOWED` before it reaches the host (unit test). `get_chat_history` is used only for (a) the first user message of each task or local conversation the office draws, to read `agentMeta.origin.senderBotId` (which buddy sent it; since 0.1.1 every drawn task is checked, at most 4 a round, each only once: the answer is kept in the logic page's memory, the message text is dropped right away and never stored or shown), and (b) tool-call rows of running tasks (tool name and short input); tool output is never read |
| 4 | HTML built from data is escaped or whitelisted | Pass (fixed in this check) | All text goes through `esc()` / `_esc()` or `textContent`. Status pill classes now come from a whitelist (`pillClass()`); inline colours only accept `#rgb` / `#rrggbb` (`safeColor()`); theme tokens were already normalised to hex. The canvas draws text, not HTML |
| 5 | Messages between the logic page and pages are checked | Pass (fixed in this check) | The channel is a same-origin `BroadcastChannel` (only the plugin's own pages). View → logic: known types only, ids are strings of 1–80 characters, at most 32 views, open targets limited to companion / task / session with an id of 1–200 characters, answers to a buddy id and a request ref of 1–200 characters and an answer object, then checked against the request (item 10). Logic → view: `validLogicMessage()` accepts only `snapshot` (object, `v: 1`, sources with item arrays), `result`, `welcome` and `looks` (no data: a look was changed from a chat, so the page reads the saved looks again from `/kv`); the model normalises every field (statuses from a fixed set). The title-bar page's calls of `office_view` are checked the same way on the logic page: known operations only, ids of 1–80 characters, a stored object of at most 60,000 characters that must be a JSON object, the one lock name, and a group photo (`photo`) only as base64 text of a PNG (it must start with the PNG signature) of at most 2,900,000 bytes, with a file name ending in `.png`, no folders, at most 80 characters (`photoArgs()`); the full page's group photo, sent to the logic page over the channel, is checked the same way |
| 6 | Only UI preferences and custom looks are stored | Pass | `/kv` (plugin storage) and, in the standalone preview only, `localStorage['office-buddies-prefs']` hold four booleans (demo data, Christmas decorations, Spring Festival decorations, hide quiet projects), the interface language once the owner picks one with the language switch (`zh-CN` or `en`; anything else is ignored when loaded), since 0.1.4 the office style, saved only once the owner picks one with the **Open plan** switch (`open` or `rooms`; nothing saved, or anything else, means the open plan, the default: `officeStyle()` in `src/layout.js`, `prefsFromStore()` / `prefsToStore()` in `src/app.js`) and which one-time notes have been shown (`seen`: known note ids only, now just `openPlan`, the note about the new style; anything else is dropped when loaded) and, since 0.1.1, the order of rooms and areas set with **Arrange**, which is a UI preference like the switches and stays in plugin storage on this computer. The order is a list of at most 100 short keys: `standalone`, or `c:` / `p:` / `r:` followed by a 32-bit hash (base 36) of the buddy id, project path or computer id, so no path, name or id is stored as text (a `lounge` key saved by an earlier build is dropped when loaded: the lounge is fixed in the middle of the office since then). It is checked when loaded (`validateOrder()` in `src/arrange.js`: strings only, at most 16 characters, that key pattern, no repeats, at most 100) and anything else is dropped. Since 0.1.1 the same object also keeps the "who sent this task" results, so the "X派" tags show as soon as the office opens instead of after a round of lookups: at most 500 entries, each a hashed task key (32-bit hash, base 36) and the sending buddy's id or "not sent by a buddy"; no titles, message text or paths. Entries not seen for 30 days are dropped, the least recently seen go first beyond 500, failed lookups are never stored, and the whole list is checked when loaded (a wrong shape is thrown away and looked up again; `src/origins.js`). It is written at most every 30 s, merged into the stored object under a lock all the plugin's pages share (`src/kvstore.js`), so the switches and the order are never overwritten. Like the rest, it stays in this computer's plugin storage and is removed with the plugin. Since custom looks (after 0.1.4), the little people made for custom looks: per buddy id, or per area (a project, the standalone conversations, another computer or a buddy's own conversations, keyed `area:` plus the same short hash as the arrange order, so no path or id is stored as text), a list of at most 255 colours and the deflated colour numbers of the 3 or 28 small frames (24×36 px), and whether the picture had its own outline; never the picture, its file name or any metadata. All looks together are at most 28,000 characters (the task-origin list is capped at 30,000 to leave room, which its 500 entries never reach), checked when saving (inside the shared lock) and when loaded (`src/customstore.js`: shape, kind, colours, sizes, the three standing frames; anything else is dropped and that buddy keeps the office's own little person). **Restore default look** removes one. Looks can also be saved or removed from a chat by `set_look` (item 2): the same format, the same 28,000-character budget and the same checks; for each buddy or area it changed, and for the last `check_look`, the store also keeps the media hash of the last preview picture (`lookPreviews`), only so that picture can be released when a new one is made or the look is restored. Since the look library (owner: keep the looks uploaded before, so they can be put on again), looks are kept once each in `lookLibrary` (the frames as above, plus an optional name of up to 40 characters and the day it was added; the same picture uploaded again is the same entry) and each buddy or area points at one of them or at a built-in look (`looks`: its key → `u:<id>` or `preset:<id>`); taking a look off someone keeps it in the library until the owner deletes it there (a look still worn cannot be deleted). The library and the pointers share the 28,000-character budget. The built-in 雨衣女孩 ships inside the plugin (`src/lookpresets.js`, an original character drawn for it with an image AI) and takes no room. All go with the plugin. With demo data on inside Cindy the window is not offered, so the made-up buddies take no room. Since the owner's own office, which look the owner wears there (**Set as me** in the look library) is one more pointer in `looks`, under the key `me:owner`, which no buddy or area has: the same budget, checks and lock, and a look the owner wears cannot be deleted. Nothing about group photos is kept in `/kv`. The title-bar page keeps nothing of its own: its settings and looks go into the same `/kv` object, written by the logic page. Replies, titles, conversation snippets and what a buddy's request asks (item 10) live in page memory only. Tasks older than 7 days are dropped in the logic page and never reach the page |
| 7 | No secrets, no third-party dependencies | Pass | `package.json` has no dependencies; no keys or tokens in the repository; no third-party code or art (see `THIRD_PARTY_NOTICES.md`) |
| 8 | Build and screenshot scripts are not in the `.cindy` | Pass | The package is built from `plugin/` only: `README*.md`, `assets/icon.png`, `boot.js`, `ghost.json`, `locales/*`, `app-view.html`, `main-view.html`, `main.js`, `office.css`, `office.js`. `scripts/`, `dev/`, `docs/`, `test/` are outside it |
| 9 | The media library gets only the tools' own small pictures and the group photos the owner takes | Pass | `cindy.media: ["deposit"]`. Only the plugin's own pictures are put into Cindy's media library, under the plugin's name: the group photos taken with **Group photo** (a PNG of the whole office, typically a few hundred KB, at most 2.9 MB; one each time, kept until the plugin is uninstalled; Cindy 0.1.168 lists them nowhere, so the photo's window offers to save it as a file), and the template pictures `look_template` draws (the built-in Raincoat girl in 3 views or 28 poses; a few KB to a few tens of KB; identical templates are stored once) and the small previews `check_look` and `set_look` return (a newer preview for the same buddy or area, or a newer check, releases the previous one, unless another buddy or area still shows the same picture). Cindy caps what one plugin puts there at 1 GB and removes it all when the plugin is uninstalled; the plugin's details list this as permission to put pictures into your media library |
| 10 | Answers go out only on the owner's click, only for a buddy's own requests, and Allow is confirmed by Cindy | Pass | After 0.1.5 (owner: answer a buddy in the office; the owner approved the two permissions). The logic page reads what each waiting question or tool approval asks (`companions.interaction`, once per request, a few per round, only while Cindy lists it) and keeps it in memory only; plans and Cindy's own confirmations are not read. The page sends an answer only from a button click (no timer, no default): over the channel (`type: 'answer'`) or, from the title-bar page, `office_view` with `op: 'answer'`. The logic page checks it again before anything reaches Cindy (`answer()` in `src/logic.js`, `src/answers.js`): the buddy and the request must be in Cindy's current list for that buddy (their own conversation or a task they sent out); a question gets only that question's own option labels, exactly as Cindy gave them, at least one each and one at most when it is not multiple choice, no typed text; a tool approval gets `deny`, or `allow` only when Cindy says its box shows the whole request (`allowHere`; otherwise `ALLOW_IN_CINDY` and nothing is sent); plans, Cindy's own confirmations and questions that need typing are never answered here; one answer at a time per request. Cindy checks the same again and, for Allow, shows its own confirmation box (title "Confirm allow", the whole command, paths or arguments, and a line saying it came from this plugin; Cancel is the default) and acts only on the owner's click there. Answers are never stored. Unit tests cover each check, the exact shapes sent, Cindy's refusals, the title-bar route, and that no code calls `cindy.tasks` or `cindy.targets` |

Also checked: no `eval`, `new Function`, string timers, `document.write` or `insertAdjacentHTML`. Only the pixels of a custom-look picture are read, whether it comes through the window, `check_look` or `set_look`; no SVG (which can carry script) or other format is accepted, whatever the file's name or type says.

### Notes

- The `history` host-tool group can read full chat history; the plugin's own whitelist and the
  read patterns above keep what it reads small. The permission is still broader than what is used.
- Cindy's agent calls the three tools from a chat. `look_template` and `check_look` follow that
  conversation's permission mode; `set_look` is declared `approval: "each-call"`, so Cindy asks you to confirm every call, whatever the
  mode (allowing it for the session does not cover it). To undo a look, use **Restore default look** on the
  card, or ask Cindy (`set_look` with `restore: true`, which asks too).
- Cindy lists the title-bar button and its page among the plugin's capabilities and asks you to
  confirm once when an update adds them. The page opens as a tab in the right sidebar; close it like
  any tab.
- Answering (after 0.1.5): Cindy lists `agent.tasks` and `agent.targets` on their own when an update
  adds them and asks you to approve them; until you do, or if you decline, an answer says so and the
  rest of the office works as before. Like `history`, these permissions are broader than what is
  used: the plugin only answers, and only what you click.
- A group photo shows the names the office shows: buddies, projects, other computers, and task
  titles on name tags (people waiting, stuck or just done, and empty desks). It leaves out speech
  bubbles (they quote replies). The window says so; look at it before you send it to anyone.
- Verify yourself: `npm test` (includes the whitelist and message checks), and
  `grep -nE "https?://|fetch\(" plugin/*.js plugin/*.css plugin/*.html` should show only the same-origin endpoints above (`/wake`, `/app-context`, `/kv`, `/media/`).

### Reporting a problem

Open an issue on the repository, or tell the maintainer directly. Please do not include personal
data from your Cindy in reports.

## 中文

### 插件做什么

- 读取：伙伴名单和状态（`cindy.companions`）、项目任务（`cindy.observe.projectTasks`），以及下面
  四个只读的历史工具。
- 办公室显示在两个地方：左侧导航进的整页（`mainView`），以及从窗口右上角的图标打开、显示在 Cindy 右侧栏里的页面，
  任何页面上都有这个图标（`mcpApps`：一个 `window.titlebar` 按钮和它打开的视图，文件是 `app-view.html`）。
  这个页面就是同一个办公室，运行在 Cindy 给插件页面的沙箱里，所以办公室的数据、设置和形象只能通过第四个工具
  `office_view` 拿到；这个工具只有这个页面能调用，AI 看不到。两个地方都不会比办公室多读任何东西。
- 在「更多」里点「拍合影」时拍一张合影：页面把整间办公室画成一张 PNG（带着办公室牌子上的名字，不带对话气泡），
  逻辑页把它存进你的媒体库，记在插件名下（第 9 项）；照片窗口经 Cindy 自己的看图窗口（整页：它的「另存为…」）
  或 Cindy 的保存对话框（标题栏页面：`app.downloadFile`）让你存成文件。插件自己从不写文件。
- 点人时在 Cindy 里打开对应对话（`companions.open`、`observe.openTask`、`observe.openSession`）。
- 你在详情侧栏里点了以后答复伙伴（0.1.5 之后；用 `companions.interaction` 读等你处理的提问或工具确认的具体内容，
  用 `companions.answer` 答复）。只答复 Cindy 列出的、你的伙伴在等你的请求（伙伴自己的对话，或伙伴派出去的任务）：
  提问只能选这个问题自己的选项；工具确认可以拒绝，或者允许，允许时 Cindy 会弹出自己的确认框显示完整请求，
  你在框里点允许才执行（插件页面画不出也点不到这个框）。框里显示不全的（写文件、很长的步骤）不能在这里允许，
  要去 Cindy 里；不能「一直允许」，不能替你写答案，不能改工具的输入，不能审计划，也碰不到你自己开的任务。
  打开对话和答复是它仅有的两种操作，都只在你点了以后才做。Cindy 要求插件多声明 `agent.tasks` 和 `agent.targets`
  两项权限才能答复（见下一条和第 10 项）。
- 「取模板图」（`look_template`，只读）：Cindy 的 agent 在对话里可以调用的工具。按给的名字找到伙伴、项目或区域，
  画出它的模板图（自带的雨衣女孩，三视图或 28 个动作），存进你的媒体库，返回地址、提示词、下一步，
  以及形象库里已有形象的名字。不画你的角色，不调模型，不改任何形象。
- 「检查效果」（`check_look`，只读）：第二个工具。收下 agent 画好交过来的图（PNG、JPEG 或 WebP），按「换形象」
  窗口一样的规则转换、检查，返回一张效果小预览图，看那位伙伴或那个区域换上后的样子。什么都不存，也不换上。
- 「换上形象」（`set_look`）：第三个工具。把画好的图（同样检查一遍）换到那位伙伴或那个区域身上，形象留在形象库里
  （给了名字就用这个名字）；带 `save_only` 时只存进形象库、谁也不换；也可以按名字换上形象库里已有的形象（`look`）；带 `restore` 时取下形象。
  然后返回一张效果小预览图。每次调用 Cindy 都会先请你确认。不调模型，不发送任何东西，只留转换出的小人，不留原图。
- 答复要的两项权限，按 Cindy 的说法：`agent.tasks`（「可创建和管理本插件的 Cindy 任务」）让插件能新建任务、
  给任务发消息、读结果、停止执行（只限它自己建的任务）；`agent.targets`（「可向项目、已有任务和伙伴投递消息」）
  让插件能查看项目目录、任务和伙伴的名称，给它们发文字和图片，可能触发 AI 执行、产生模型费用，但读不到其他任务的历史，
  也不能改设置或停止任务。本插件这两样都不用：代码里没有调用 `cindy.tasks` 或 `cindy.targets`（有单元测试检查源码），
  发出去的只有你点的那个答复。
- 除此之外不发送任何内容：不发消息，不新建、不修改任务、对话和设置。除了自己的插件存储（第 6 项），
  只会把这几个工具的小图和你拍的合影存进你的媒体库，记在插件名下（第 9 项）。

### 发布前检查

2026-12-05 做的检查（`18dbe4f` 之后的提交）；0.1.1 更新：第 6 项加上了「整理布局」保存的顺序和保存的「谁派的」结果，第 3 项写明「谁派的」现在查所有画出来的任务；0.1.4 更新：第 6 项加上了「开放式办公室」开关存下的办公室样式（主人点过开关才存）；0.1.4 之后「换形象」更新：第 1 项写明换形象时读的图片只在页面里处理，第 6 项加上了存下的自定义小人；0.1.4 之后「让 Cindy 自己画」更新：「插件做什么」和第 2 项写明 Cindy 的 agent 能调用的两个工具（「取模板图」`look_template`，和每次都要确认的「换上形象」`set_look`），第 6 项加上「换上形象」保存或删掉的形象，新加的第 9 项写存进媒体库的图片，「说明」写明确认和怎么撤销；加了形象库以后更新：加了第三个工具「检查效果」`check_look`，先看画好的图换上后的样子、不换上；模板图改成自带的雨衣女孩；「换上形象」把每个新形象留在形象库里，也能按名字换上库里已有的；第 9 项加上检查时的效果图；标题栏图标更新：「插件做什么」和第 1、2、5、6、8 项写明 Cindy 标题栏里的图标、它在右侧栏打开的页面（`mcpApps`、`app-view.html`），以及只有这个页面能调用的第四个工具 `office_view`；「说明」写明 Cindy 会为它们请你确认一次；拍合影和「我的办公室」更新：「插件做什么」和第 1、5、6、9 项写明合影（存进媒体库；标题栏页面经 `office_view` 新加的 `photo` 操作交过来）和主人在自己办公室里穿的形象，「说明」写明照片里有什么。

0.1.5 之后「在办公室里直接答复伙伴」更新（2026-12-10）：「插件做什么」和第 2、5、6 项写明主人点了以后发出的答复，以及 Cindy 为此要求的两项权限（`agent.tasks`、`agent.targets`）；新加的第 10 项写答复要过的检查和允许时 Cindy 自己的确认框；「说明」写明 Cindy 怎么请你批准这两项权限。

| # | 检查项 | 结论 | 依据 |
| --- | --- | --- | --- |
| 1 | 不联网：没有外部 URL、字体、图片；`ghost.json` 不声明 `network` | 通过 | 页面只请求 Cindy 给插件的同源地址 `/wake`、`/app-context`、`/kv`，以及逻辑页在 `check_look`、`set_look` 时读交过来的那张图的 `/media/<图>`（宿主只给交给本插件或由它存进去的媒体）；整页拍了合影后，从 `/media/<照片>.png` 显示这张照片，并把它链到 `/preview/<照片>.png`，点一下由 Cindy 用自己的看图窗口打开（只认本插件的媒体，脚本打不开）。标题栏页面（`app-view.html`）是一个自带样式和脚本的单独文件，不加载任何东西：MCP Apps SDK 由 Cindy 提供，它只和 Cindy 通信（调用 `office_view`），也不声明额外的 CSP 域名。运行文件（`plugin/main.js`、`office.js`、`office.css`、`main-view.html`、`app-view.html`、`boot.js`）里没有 `http(s)://`、`@font-face` 或外部 `url()`；插件 README 里只有一个指向灵感来源项目的文字链接。伙伴头像只接受内嵌的 `data:image/png|jpeg|webp;base64`（`src/logic.js` 先查一次，`src/model.js` 的 `safeAvatar` 和 `src/render.js` 画之前各再查一次）。「换形象」（伙伴名片上的按钮）用的图片只在页面里读：选择、拖进来或粘贴的文件，按开头的字节认，只收 PNG、JPEG、WebP，不超过 20 MB、边长不超过 4096 像素（解码前先读文件头，`src/customui.js`）；由浏览器解码（`createImageBitmap`），在页面里转换（`src/custom.js`），转完就丢掉；不发送到任何地方，也不保存 |
| 2 | 不调模型，不主动发起 agent、不新建任务、不发消息；工具只有换形象用的三个和标题栏页面自己用的一个 | 通过 | `ghost.json` 声明 `mainView` 和 `mcpApps`（办公室显示在哪里：整页，以及从 `window.titlebar` 按钮打开、在右侧栏里的页面；本身不读任何数据）、`agent.companions`、`agent.observe`、`agent.hostTools: ["history"]`、`cindy.media: ["deposit"]`（第 9 项），以及 Cindy 的 agent 在对话里可以调用的三个 `tools`。「取模板图」`look_template`（只读，沿用对话的权限模式）：按给的名字找到伙伴、项目或区域（伙伴、项目、独立对话、某台其他电脑、某位伙伴开的对话，和「换形象」窗口能换的一样），画出模板图（自带的雨衣女孩，三视图或 28 个动作，用她自己的小画面画），存进媒体库，返回地址、提示词、下一步和形象库里已有形象的名字；名字一个都对不上或对上好几个时，改为返回候选的名字（「检查效果」和「换上形象」也一样）。「检查效果」`check_look`（只读，同样沿用对话的权限模式）：收下作为附件交过来的图，读取和检查与下面的「换上形象」完全一样，返回一张换上后的效果图；不存形象，也不换上。「换上形象」`set_look`（声明了 `approval: "each-call"`：不管对话是什么权限模式，Cindy 每次都请主人确认）：收下作为附件交过来的图（PNG、JPEG 或 WebP；只在这台电脑上读像素，读完就丢，不发送到任何地方，也不保存），转换和检查和窗口完全一样（`src/custom.js`），形象留在形象库里（给了 `name` 就用这个名字），换到那位伙伴或那个区域身上（第 6 项），通知开着的办公室重新读形象，返回一张效果小预览图；带 `look` 时不用图，改为按名字换上形象库里已有的形象；带 `restore: true` 时改为删掉形象；图不合格时（小人挨在一起、没有纯色背景……）什么都不改，返回原因，好照着重画。这几个工具都不调模型（画图是 agent 自己调用的图像工具，比如 Art，按主人的模型设置和费用来）、不发消息、不新建任务，也不读新的数据：名字只和办公室已经读到的数据对（伙伴名单，以及用第 3 项那四个只读历史工具推出的项目）。`office_view` 只对标题栏页面可见（`mcpApps.ui.tools`：`visibility: ["app"]`），AI 看不到；调用来自插件自己的页面，所以 Cindy 不再逐次询问。它只做这几件事：报到（拿到和插件其他页面从通道里拿到的同一份快照）、打开主人点的东西（和整页同样的打开）、读写办公室自己的存储（`/kv`：和其他页面写的是同一份数据，用同一把锁，由逻辑页替页面拿着，最多 15 秒就放开），别的都不做（`src/viewtool.js`）。`companions.reply` 只是读伙伴的最后一条回复。没有 `cindy.model*`、`command`；`agent.tasks` 和 `agent.targets` 只因为 Cindy 要求两项都有才能调用 `companions.answer` 才声明（第 10 项），代码里没有调用 `cindy.tasks` 或 `cindy.targets`。标题栏页面的答复也走 `office_view`（`answer`），和通道里来的一样校验（第 10 项）。0.1.1 的整理布局和顶栏提示不加权限，也不调用宿主 |
| 3 | 宿主工具只调用只读的几个，并写死白名单 | 通过（本次修复） | `src/logic.js` 的 `HOST_TOOLS`：`list_history_devices`、`list_sessions`、`get_task_digest`、`get_chat_history`。`call()` 和 `remoteCall()` 遇到其他工具名直接拒绝（`TOOL_NOT_ALLOWED`），请求到不了宿主（有单元测试）。`get_chat_history` 只用来读（一）画出来的每个任务和本机对话的第一条用户消息，看 `agentMeta.origin.senderBotId`（是哪位伙伴派的；0.1.1 起所有画出来的任务都查，每轮最多 4 个，每个只查一次，结果留在逻辑页内存里，消息正文读到后立即丢掉，不保存也不显示），（二）正在运行的任务的工具调用行（工具名和简短输入）；从不读工具输出 |
| 4 | 拼 HTML 用到的字段全部转义或按白名单校验 | 通过（本次修复） | 文字一律经过 `esc()` / `_esc()` 或 `textContent`。状态标签的 class 改成白名单（`pillClass()`）；行内颜色只接受 `#rgb` / `#rrggbb`（`safeColor()`）；主题色原本就规范成十六进制。画布上画的是文字，不是 HTML |
| 5 | 逻辑页和页面之间的消息要校验 | 通过（本次修复） | 通道是同源的 `BroadcastChannel`，只有插件自己的页面能收发。页面 → 逻辑页：只认已知类型，id 必须是 1–80 个字符的字符串，最多 32 个页面，打开目标只能是伙伴 / 任务 / 会话且 id 为 1–200 个字符，答复只能是 1–200 个字符的伙伴 id 和请求编号加一个答复对象，再按请求核对（第 10 项）。逻辑页 → 页面：`validLogicMessage()` 只接受 `snapshot`（对象、`v: 1`、各来源的 items 是数组）、`result`、`welcome` 和 `looks`（不带数据：有形象在对话里改了，页面从 `/kv` 重新读一遍）；数据再经过模型逐字段规范（状态只取固定集合）。标题栏页面调用 `office_view` 时，逻辑页同样校验：只认已知的操作，id 为 1–80 个字符，存的数据最多 60,000 个字符且必须是 JSON 对象，锁名只能是那一个；合影（`photo`）只收 PNG 的 base64 文字（开头必须是 PNG 的文件头），图片最多 2,900,000 字节，文件名以 `.png` 结尾、不带文件夹、最多 80 个字符（`photoArgs()`）；整页的合影经通道交给逻辑页，同样这样校验 |
| 6 | 本地只存界面偏好和自定义小人，不存对话内容 | 通过 | `/kv`（插件存储）和仅在独立预览里用的 `localStorage['office-buddies-prefs']`，只存四个开关（演示数据、圣诞装饰、春节装饰、隐藏安静的项目）、主人用语言按钮选过的界面语言（只认 `zh-CN` 或 `en`，其他值读入时忽略），0.1.4 起主人用「开放式办公室」开关选过的办公室样式（点过开关才存；只认 `open` 或 `rooms`，没存或其他值一律当作默认的开放式，见 `src/layout.js` 的 `officeStyle()` 和 `src/app.js` 的 `prefsFromStore()` / `prefsToStore()`）、已经提示过的一次性说明（`seen`：只认已知的说明编号，现在只有 `openPlan`，即新样式的那条提示；其他值读入时丢掉），以及 0.1.1 起「整理布局」排出的房间和区域顺序。顺序和开关一样是界面偏好，只存在这台电脑的插件存储里。它是最多 100 个短键的列表：`standalone`，或 `c:` / `p:` / `r:` 加上伙伴 id、项目路径、电脑 id 的 32 位哈希（36 进制），不会以明文存下路径、名字或 id（以前版本存下的 `lounge` 读入时丢掉：休息区从此固定在中间）。读入时校验（`src/arrange.js` 的 `validateOrder()`：只收字符串，最长 16 个字符，符合上面的格式，不重复，最多 100 个），其他内容一律丢掉。0.1.1 起同一份数据里还存「谁派的」识别结果，这样重开办公室时「X派」牌子立刻就有，不用等查一轮：最多 500 条，每条是任务编号的哈希短键（32 位哈希、36 进制）和派它的伙伴编号，或者「不是伙伴派的」；不存标题、消息内容和路径。30 天没再出现的条目会清掉，超过 500 条时先淘汰最久没用到的，查询失败的不存，载入时整体校验（格式不对就丢掉重查；见 `src/origins.js`）。最多每 30 秒写一次，在插件各页面共用的锁里合并写入（`src/kvstore.js`），不会覆盖开关和顺序。和其他内容一样只存在这台电脑的插件存储里，卸下插件时一起清除。0.1.4 之后加了「换形象」：存下换形象转换出的小人：按伙伴编号，或按区域（一个项目、独立对话、一台其他电脑、某位伙伴开的对话；键是 `area:` 加上和整理布局一样的短哈希，不会以明文存下路径或 id），最多 255 种颜色的列表，加上 3 个或 28 个小画面（24×36 像素）压缩后的颜色编号，以及原图有没有自带描边；不存原图、文件名或任何元数据。所有形象加起来最多 28,000 个字符（「谁派的」列表上限改成 30,000，给它腾地方，500 条本来就到不了），保存时（在共用的锁里）和读入时都校验（`src/customstore.js`：格式、类型、颜色、尺寸、三个站立画面；不对的整条丢掉，那位伙伴用办公室自己画的小人）。「恢复默认形象」删掉一条。在对话里也能用「换上形象」（第 2 项）保存或删掉形象：同样的格式、同样共用 28,000 个字符、同样的校验；它改过的每位伙伴或每个区域，以及最近一次「检查效果」，还会记下最近一张效果图的媒体指纹（`lookPreviews`），只用来在换新图或恢复默认时把旧效果图释放掉。加了形象库以后（主人：传过的形象要能再换上），每个形象在 `lookLibrary` 里只存一份（同样的小画面，加上可选的名字，最多 40 个字，和加入的日子；同一张图再传一次还是同一条），每位伙伴或每个区域只记它用的是哪一个，或者用的是自带形象（`looks`：键 → `u:<编号>` 或 `preset:<编号>`）；从某人身上取下的形象留在库里，主人在库里删掉才没有（还有人在用的删不掉）。形象库和这些记录共用 28,000 个字符。自带的雨衣女孩随插件一起（`src/lookpresets.js`，为插件用图像 AI 画的原创角色），不占地方。卸下插件时一起清除。在 Cindy 里开着演示数据时不提供这个窗口，虚构的伙伴不占地方。加了「我的办公室」以后，主人在自己办公室里穿哪个形象（形象库里的「设为我」）也是 `looks` 里的一条记录，键是 `me:owner`（没有哪位伙伴或哪个区域用这个键）：同样的额度、校验和锁，主人正穿着的形象删不掉。合影不在 `/kv` 里存任何东西。标题栏页面自己不存任何东西：它的设置和形象写进同一份 `/kv`，由逻辑页写入。回复、标题、对话片段和伙伴请求的具体内容（第 10 项）只在页面内存里。超过 7 天的任务在逻辑页就被丢掉，不传给页面 |
| 7 | 没有密钥，没有第三方依赖 | 通过 | `package.json` 没有任何依赖；仓库里没有密钥或令牌；没有第三方代码或美术素材（见 `THIRD_PARTY_NOTICES.md`） |
| 8 | 构建和截图脚本不进 `.cindy` | 通过 | 包只从 `plugin/` 目录打：`README*.md`、`assets/icon.png`、`boot.js`、`ghost.json`、`locales/*`、`app-view.html`、`main-view.html`、`main.js`、`office.css`、`office.js`。`scripts/`、`dev/`、`docs/`、`test/` 都在包外 |
| 9 | 媒体库里只放这几个工具自己画的小图和主人拍的合影 | 通过 | `cindy.media: ["deposit"]`。存进 Cindy 媒体库、记在插件名下的只有插件自己的图：「拍合影」拍的合影（整间办公室的 PNG，一般几百 KB，最多 2.9 MB；拍一次存一张，卸下插件前一直在；Cindy 0.1.168 没有列出它们的地方，所以照片窗口里提供存成文件），以及工具自己画的图：「取模板图」画的模板图（自带的雨衣女孩，三视图或 28 个动作；几 KB 到几十 KB，一样的模板只存一份），以及「检查效果」和「换上形象」返回的效果小预览图（同一位伙伴或同一个区域有了新的，或者又检查了一次，上一张就释放，除非别的伙伴或区域还在用同一张）。Cindy 给每个插件存图的上限是 1 GB，卸下插件时全部清除；插件详情里会把它列成一项权限：可以把图片存进你的媒体库 |
| 10 | 答复只在主人点了以后发出，只针对伙伴自己的请求，允许要 Cindy 再确认 | 通过 | 0.1.5 之后（主人：在办公室里直接答复伙伴；主人同意加这两项权限）。逻辑页读每个等你处理的提问或工具确认的具体内容（`companions.interaction`，每个请求只读一次，每轮几个，只在 Cindy 还列着它的时候读），只放在内存里；计划审阅和 Cindy 自己的确认不读。页面只在按钮被点时发出答复（没有定时器，没有默认值）：经通道（`type: 'answer'`），或者从标题栏页面经 `office_view` 的 `op: 'answer'`。到 Cindy 之前逻辑页再查一遍（`src/logic.js` 的 `answer()`、`src/answers.js`）：伙伴和请求必须在 Cindy 当前给这位伙伴列的请求里（伙伴自己的对话或伙伴派出去的任务）；提问只收这个问题自己的选项文字，和 Cindy 给的一字不差，每题至少一个，不可多选时最多一个，不收自己写的文字；工具确认只收 `deny`，或者在 Cindy 说它的确认框能显示完整请求时（`allowHere`）收 `allow`，否则返回 `ALLOW_IN_CINDY`，什么都不发；计划、Cindy 自己的确认和要自己写答案的提问不在这里答复；同一个请求同一时间只答复一次。Cindy 自己会再查一遍；允许时弹出它自己的确认框（标题「确认允许」，显示完整的命令、路径或参数，并写明来自本插件，默认按钮是取消），主人在框里点了才执行。答复不保存。单元测试覆盖每一项检查、发出去的确切格式、Cindy 的拒绝、标题栏页面这条路，以及代码里没有调用 `cindy.tasks` 或 `cindy.targets` |

另外查过：没有 `eval`、`new Function`、字符串形式的定时器、`document.write` 或 `insertAdjacentHTML`。换形象的图片，不管是从窗口传的，还是「检查效果」「换上形象」收到的，都只读像素；不收 SVG（里面能带脚本）或其他格式，不管文件名和类型怎么写。

### 说明

- `history` 这组宿主工具能读完整聊天历史；插件自己的白名单和上面的读取方式让实际读到的内容很少，
  但声明的权限仍比实际用到的大。
- 三个工具由 Cindy 的 agent 在对话里调用。「取模板图」和「检查效果」沿用这个对话的权限模式；「换上形象」声明了
  `approval: "each-call"`，不管什么权限模式，每次都要你确认（「本会话允许」也不算数）。换上的形象不想要了，
  在名片上点「恢复默认形象」，或者跟 Cindy 说一声（带 `restore: true` 调「换上形象」，同样要你确认）。
- Cindy 会把标题栏按钮和它打开的页面列在插件的能力里，更新加上它们时请你确认一次。页面在右侧栏里以页签打开，
  和别的页签一样可以关掉。
- 答复（0.1.5 之后）：更新加上 `agent.tasks` 和 `agent.targets` 时，Cindy 会单独列出来请你批准；没批准或拒绝时，
  答复会说明原因，办公室其他功能照常。和 `history` 一样，这两项权限比实际用到的大：插件只答复，而且只答复你点的。
- 合影里有办公室上写着的名字：伙伴、项目、其他电脑，以及名字牌上的任务名（等你、出错、刚做完的人和空工位）；不带对话气泡（气泡里引用回复）。
  照片窗口会提醒；发给别人前先自己看一眼。
- 自己核对：`npm test`（含白名单和消息校验的测试）；`grep -nE "https?://|fetch\(" plugin/*.js plugin/*.css plugin/*.html`
  应该只看到上面这些同源地址（`/wake`、`/app-context`、`/kv`、`/media/`）。

### 报告问题

在仓库里开 issue，或直接联系维护者。报告里请不要附带你 Cindy 里的个人数据。
