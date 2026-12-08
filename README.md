# Cindy Office Buddies

A pixel office for [Cindy](https://github.com/makecindy/cindy): your buddies and working agent
sessions as little pixel staff. Who is working, who is waiting for you, who hit an error and who
is done, at a glance. Read-only: click anyone to open that conversation in Cindy.

中文说明在后半部分。

![Wide window, demo data](docs/screenshots/demo-wide-light.png)

| Sidebar, light | Sidebar, dark | In December | Click someone |
| --- | --- | --- | --- |
| ![Sidebar, light](docs/screenshots/demo-narrow-light.png) | ![Sidebar, dark](docs/screenshots/demo-narrow-dark.png) | ![Christmas decorations in December](docs/screenshots/demo-narrow-xmas.png) | ![Details of a task with an error](docs/screenshots/demo-click-error.png) |

The classic style, a room for each buddy, is one click away in the top bar:

![A room for each buddy, demo data](docs/screenshots/demo-rooms-light.png)

## Features

- **Buddies** sit at wooden desks under the windows (in the rooms style, each in a room of their
  own). Working buddies show what they are doing (thinking, writing a reply, reading files,
  searching, testing…); an amber **?** means they are waiting for you, a red **!** means they hit
  an error, a green **✓** with a speech bubble shows the first line of their latest reply.
- **Projects** are teams: every task from the last 7 days gets a desk; the monitor and the desk
  lamp show its status. A task with no activity for over 6 hours keeps an empty desk with a dimmed
  name tag. **Hide quiet projects** (the eye in the top bar) leaves those out.
- **Conversations** projects don't cover: standalone chats get hot desks, tasks on other computers
  are grouped by computer, conversations a buddy started sit at desks in front of that buddy (in
  the rooms style, in their room), a task a buddy sent in a project sits in the project's area,
  tagged with the buddy's name; specialists
  (sub-agents) perch on stools next to the desk they help; when the stools are full, the others
  show as a "+N" badge (amber or red if one of them needs you), and hovering lists them all.
- Three bands: buddies on top, the lounge in the middle, project areas below. A wide
  window splits the lounge into two or three side by side (the main lounge with the fireplace,
  sofas, the cat and the Christmas tree; a game corner; a tea room).
- Idle staff go to the lounge and show what they are doing with a small icon over the head
  (coffee, the fire, books, video games, Go, foosball, guitar, a nap, daydreaming, chatting,
  petting the cat…); the hover card says it in words. A waiting **?** or an error **!** always
  shows first. New work sends them back to their desks.
- A ginger-and-white office cat naps, wanders, rubs against people on a break and meows when
  clicked. It is never counted.
- Hover for a card, click for a one-line "what I'm doing" and a details panel with **Open in
  Cindy**. Follows Cindy's light and dark themes. December decorations (optional): red Santa
  hats for everyone, garlands with lights, wreaths, a big tree with presents, stockings, snow on
  the outer walls.
- **Office style** (top bar): the open plan is the default, one big open office. Its north wall is
  glass from end to end, onto a business district's glass towers, the sky following the time of
  day; buddies sit at wooden desks for three, their names on the desk front and plants on the ends;
  the lounges have no wall, each on a rug of its own; projects work at shared developer desks for
  three, side by side, in aligned columns, with a plant, water cooler or arcade cabinet here and
  there. One click switches to the classic style, a room for each buddy; your choice is remembered.
  The first time you open it after updating, a note under the switch says so, once.
- **Arrange** (the four arrows in the top bar): drag buddies and areas to change their order, each
  within its own band, or use the keyboard (Tab to pick, arrow keys to move). The order is
  remembered; the floor plan still wraps to the window, so a wider window fits more side by side
  instead of zooming.
- Every top-bar switch explains itself on hover or keyboard focus: what it does, how it is set
  now and what a click will do.
- English or Chinese: the globe in the top bar switches the whole interface (demo data too). It
  follows Cindy's language until you choose, and remembers your choice.
- Crisp pixel art at any size (whole device pixels only), from a narrow sidebar to a full screen.

## Install

1. Download `office-buddies-<version>.cindy` from
   [Releases](../../releases) and open it with Cindy (or install it from Cindy's plugin page).
2. Open **Office Buddies** from Cindy's left navigation. Drag the tab to a side panel or a separate window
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

No network, no model calls, no messages sent. Replies and titles stay in the page's memory. Saved
in the plugin's own storage on this computer: the top-bar switches (demo data, decorations, hide
quiet projects, the office style once you pick one, language), your order of buddies and areas (as short hashes), and which buddy sent each task (a hashed task key and the buddy's id, at most 500,
dropped after 30 days unseen) so the "sent by" tags show as soon as the office opens. See
[SECURITY.md](SECURITY.md).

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
[Office Tycoon for Orca](https://github.com/palulabs/orca-tycoon) (MIT, Palú Labs). Cindy Office Buddies
uses none of its code or art, and is not an official project of it. See
[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

## License

[MIT](LICENSE)

---

# Cindy 伙伴办公室

把你的 [Cindy](https://github.com/makecindy/cindy) 伙伴和正在工作的 agent 会话画成像素办公室里的小人。
谁在干活、谁在等你、谁出错了、谁做完了，一眼看清。只读：点谁就在 Cindy 里打开那段对话。

![宽窗口，演示数据](docs/screenshots/demo-wide-light-zh.png)

| 侧栏，浅色 | 侧栏，深色 | 12 月 | 点一个人 |
| --- | --- | --- | --- |
| ![侧栏，浅色](docs/screenshots/demo-narrow-light-zh.png) | ![侧栏，深色](docs/screenshots/demo-narrow-dark-zh.png) | ![12 月的圣诞装饰](docs/screenshots/demo-narrow-xmas-zh.png) | ![出错任务的详情](docs/screenshots/demo-click-error-zh.png) |

在顶栏点一下，就能换回每位伙伴一间房的旧样式：

![每位伙伴一间房，演示数据](docs/screenshots/demo-rooms-light-zh.png)

## 功能

- **伙伴**坐在北窗下的木桌后（旧样式里每位一间房）。工作中的伙伴会显示正在做什么（思考、写回复、读文件、搜索、跑测试……）；
  头顶琥珀色 **?** 表示在等你处理，红色 **!** 表示出错了，绿色 **✓** 加气泡说出最近一条回复的首句。
- **项目**是团队：最近 7 天的每个任务一张工位，显示器和桌灯显示状态。超过 6 小时没动静的任务留一张
  空工位，名牌变暗。顶部的眼睛图标「隐藏安静的项目」可以把它们收起来。
- 项目覆盖不到的**会话**：独立对话坐自由工位，其他电脑上的任务按电脑分组，伙伴开的没有项目的对话坐在
  那位伙伴正前方的工位上（旧样式里坐进他的房间；伙伴派的有项目的任务坐在项目工区，桌下挂着「X派」的小牌子），**专家**（子 agent）坐在所帮工位旁的凳子上；凳子坐满时，其余的显示成「+N」角标（有人等你或
  出错时变成琥珀色或红色），鼠标停上去列出全部专家。
- 分三段：上面是伙伴，中间是休息区，下面是项目工区。窗口很宽时休息区分成两到三间并排
  （有壁炉、沙发、猫和圣诞树的休息区，游戏角，茶室）。
- 空闲的人去休息区，头顶的小图标说明在干嘛（喝咖啡、烤火、看书、打电玩、下棋、踢桌上足球、弹吉他、
  打盹、发呆、聊天、撸猫……），悬停卡片里写成文字；等你处理的 **?** 和出错的 **!** 永远优先显示。
  有新工作就回工位。
- 休息区有一只橘白猫：睡觉、溜达、蹭休息的人，点它会「喵」一声。它不算进任何人数里。
- 悬停看卡片；点一下，小人用一句话说在干嘛，并打开详情侧栏，带「在 Cindy 里打开」。跟随 Cindy 明暗
  主题；12 月有可关的圣诞装饰：人人一顶红色圣诞帽、花环彩灯、房门花环、大圣诞树和礼物、壁炉袜子、外墙积雪。
- **办公室样式**（顶部按钮）：默认是开放式办公室，整层一个大开间。北墙整面是玻璃窗，窗外是 CBD 的玻璃写字楼，天色跟着时间变；
  伙伴们三人一张木桌，名字做成桌子正面的名牌，桌子两头放绿植；休息区没有墙，各铺一张自己的地毯；项目坐三人连排的程序员工位，
  按列对齐，空地上零星放些花草、饮水机或游戏机。点一下换成每位伙伴一间房的旧样式，选过会记住。更新后第一次打开时，按钮下会提示一次。
- **整理布局**（顶部的四个箭头）：拖动伙伴和区域调整先后顺序，各在自己那一段里调，也能用键盘（Tab
  选中，方向键移动）。顺序会记住；楼层仍按窗口宽度自动换行，窗口拉宽时并排多放几个，不会放大。
- 顶部每个按钮，鼠标停一下或用键盘移上去都会弹出说明：是什么、现在的状态、点了会怎样。
- 中英文切换：顶部的地球图标切换整个界面（演示数据也跟着换），没选过时跟随 Cindy 的语言，选过会记住。
- 任何尺寸都锐利（只用整数倍像素），从窄侧栏到全屏。

## 安装

1. 从 [Releases](../../releases) 下载 `office-buddies-<版本>.cindy`，用 Cindy 打开（或在 Cindy 的插件页安装）。
2. 从 Cindy 左侧导航打开「伙伴办公室」。页签可以拖成侧栏或独立窗口。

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

不联网、不调模型、不发消息。回复和标题只在页面内存里。存在这台电脑的插件存储里的只有：顶栏的几个开关（演示数据、圣诞装饰、
隐藏安静的项目、点过开关后的办公室样式、界面语言）、你排的伙伴和区域顺序（存成短哈希），以及每个任务是哪位伙伴派的（任务编号的哈希短键加伙伴编号，最多 500 条，30 天没出现就清掉），这样重开
办公室时「X派」牌子立刻就有。详见 [SECURITY.md](SECURITY.md)。

## 已知限制

- 任务和会话没有「已读」状态，所以做完后 30 分钟内显示 ✓。
- 专家（子 agent）是根据父任务的工具调用推断的（在 Claude Code 上验证过）。
- 项目从最近 7 天的会话里推出来（最多 60 个）；隐藏、归档的会话和 SSH 远程任务看不到。
- 每个团队最多 12 张工位，多出的显示「+N」。
- 整间办公室画在一张画布上；特别大的办公室会自动降低清晰度来省内存。
- 暂时没有手机版。

## 致谢

玩法灵感——agent 是坐在工位上的员工、专家坐在凳子上、空闲的人去休息、状态标记和对话气泡——来自
[Office Tycoon for Orca](https://github.com/palulabs/orca-tycoon)（MIT，Palú Labs）。Cindy 伙伴办公室没有使用它的
任何代码或美术素材，也不是它的官方项目。详见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。

## 许可

[MIT](LICENSE)
