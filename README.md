# Cindy Office

A pixel office for [Cindy](https://github.com/makecindy/cindy): your buddies and working agent
sessions as little pixel staff. Who is working, who is waiting for you, who hit an error and who
is done, at a glance. Read-only: click anyone to open that conversation in Cindy.

中文说明在后半部分。

![Wide window, demo data](docs/screenshots/demo-wide-light.png)

| Sidebar, light | Sidebar, dark | Click someone |
| --- | --- | --- |
| ![](docs/screenshots/demo-narrow-light.png) | ![](docs/screenshots/demo-narrow-dark.png) | ![](docs/screenshots/demo-click-error.png) |

## Features

- **Buddies** each have their own room. Working buddies show what they are doing (thinking,
  writing a reply, reading files, searching, testing…); an amber **?** means they are waiting for
  you, a red **!** means they hit an error, a green **✓** with a speech bubble shows the first line
  of their latest reply.
- **Projects** are teams: every task from the last 7 days gets a desk; the monitor and the desk
  lamp show its status. A task with no activity for over 6 hours keeps an empty desk with a dimmed
  name tag. **Hide quiet projects** (the eye in the top bar) leaves those out.
- **Conversations** projects don't cover: standalone chats get hot desks, tasks on other computers
  are grouped by computer, tasks a buddy delegated sit in that buddy's room, specialists
  (sub-agents) perch on stools next to the desk they help.
- Idle staff wander to the lounge; new work sends them back to their desks.
- Hover for a card, click for a one-line "what I'm doing" and a details panel with **Open in
  Cindy**. Follows Cindy's light and dark themes; optional December decorations.
- Crisp pixel art at any size (whole device pixels only), from a narrow sidebar to a full screen.

## Install

1. Download `cindy-office-<version>.cindy` from
   [Releases](../../releases) and open it with Cindy (or install it from Cindy's plugin page).
2. Open **Office** from Cindy's left navigation. Drag the tab to a side panel or a separate window
   if you like.

Build it yourself (Node 18+, no dependencies):

```sh
npm run build   # writes plugin/ and docs/design/office-preview.html
npm test        # unit tests
```

Then install the `plugin/` folder with Cindy's plugin tools, or open
`docs/design/office-preview.html` in a browser to see the office with demo data.

## Permissions

| Permission | Used for |
| --- | --- |
| `agent.companions` | Buddy list, status, working phase, pending request titles, latest reply, avatar; opening a buddy's conversation |
| `agent.observe` | Read-only task list per project; opening a task or session |
| `agent.hostTools: ["history"]` | Only `list_history_devices`, `list_sessions`, `get_task_digest`, `get_chat_history` (hard-coded): finding projects from recent sessions, standalone chats, other computers, task status and last line, who delegated a task, specialists |

No network, no model calls, no messages sent. Replies and titles stay in the page's memory; only
three UI switches are saved. See [SECURITY.md](SECURITY.md).

## Known limitations

- Tasks and sessions have no "read" state, so "done" shows for 30 minutes after finishing.
- Specialists (sub-agents) are inferred from the parent task's tool calls (tested with Claude Code).
- Projects are found from sessions of the last 7 days (up to 60 projects); hidden and archived
  sessions and SSH remote tasks are not shown.
- Up to 12 desks per team; more show as "+N".
- The whole office is drawn on one canvas; very large offices lower the resolution to save memory.
- No phone view yet.

## Acknowledgements

The gameplay idea — agents as office staff at desks, specialists on stools, idle staff taking
breaks, status markers and speech bubbles — was inspired by
[Office Tycoon for Orca](https://github.com/palulabs/orca-tycoon) (MIT, Palú Labs). Cindy Office
uses none of its code or art, and is not an official project of it. See
[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

## License

[MIT](LICENSE)

---

# Cindy 办公室

把你的 [Cindy](https://github.com/makecindy/cindy) 伙伴和正在工作的 agent 会话画成像素办公室里的小人。
谁在干活、谁在等你、谁出错了、谁做完了，一眼看清。只读：点谁就在 Cindy 里打开那段对话。

## 功能

- **伙伴**各有自己的房间。工作中的伙伴会显示正在做什么（思考、写回复、读文件、搜索、跑测试……）；
  头顶琥珀色 **?** 表示在等你处理，红色 **!** 表示出错了，绿色 **✓** 加气泡说出最近一条回复的首句。
- **项目**是团队：最近 7 天的每个任务一张工位，显示器和桌灯显示状态。超过 6 小时没动静的任务留一张
  空工位，名牌变暗。顶部的眼睛图标「隐藏安静的项目」可以把它们收起来。
- 项目覆盖不到的**会话**：独立对话坐自由工位，其他电脑上的任务按电脑分组，伙伴委派的任务坐进那位伙伴
  的房间，**专家**（子 agent）坐在所帮工位旁的凳子上。
- 空闲的人去休息区，有新工作就回工位。
- 悬停看卡片；点一下，小人用一句话说在干嘛，并打开详情侧栏，带「在 Cindy 里打开」。跟随 Cindy 明暗
  主题；12 月有可关的圣诞装饰。
- 任何尺寸都锐利（只用整数倍像素），从窄侧栏到全屏。

## 安装

1. 从 [Releases](../../releases) 下载 `cindy-office-<版本>.cindy`，用 Cindy 打开（或在 Cindy 的插件页安装）。
2. 从 Cindy 左侧导航打开「办公室」。页签可以拖成侧栏或独立窗口。

自己构建（Node 18+，没有依赖）：

```sh
npm run build   # 生成 plugin/ 和 docs/design/office-preview.html
npm test        # 单元测试
```

然后用 Cindy 的插件工具安装 `plugin/` 目录；或者用浏览器打开 `docs/design/office-preview.html`
看演示数据下的办公室。

## 权限

| 权限 | 用途 |
| --- | --- |
| `agent.companions` | 伙伴名单、状态、工作阶段、待处理请求标题、最后一条回复、头像；打开伙伴对话 |
| `agent.observe` | 按项目只读列任务；打开任务或会话 |
| `agent.hostTools: ["history"]` | 只调用 `list_history_devices`、`list_sessions`、`get_task_digest`、`get_chat_history`（代码里写死）：从最近的会话推出项目、独立对话、其他电脑、任务状态和最后一句、委派来源、专家 |

不联网、不调模型、不发消息。回复和标题只在页面内存里；只保存三个界面开关。详见 [SECURITY.md](SECURITY.md)。

## 已知限制

- 任务和会话没有「已读」状态，所以做完后 30 分钟内显示 ✓。
- 专家（子 agent）是根据父任务的工具调用推断的（在 Claude Code 上验证过）。
- 项目从最近 7 天的会话里推出来（最多 60 个）；隐藏、归档的会话和 SSH 远程任务看不到。
- 每个团队最多 12 张工位，多出的显示「+N」。
- 整间办公室画在一张画布上；特别大的办公室会自动降低清晰度来省内存。
- 暂时没有手机版。

## 致谢

玩法灵感——agent 是坐在工位上的员工、专家坐在凳子上、空闲的人去休息、状态标记和对话气泡——来自
[Office Tycoon for Orca](https://github.com/palulabs/orca-tycoon)（MIT，Palú Labs）。Cindy 办公室没有使用它的
任何代码或美术素材，也不是它的官方项目。详见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。

## 许可

[MIT](LICENSE)
