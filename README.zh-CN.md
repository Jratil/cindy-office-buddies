# Cindy 伙伴办公室

[English](README.md) · **简体中文**

把 [Cindy](https://github.com/makecindy/cindy) 的伙伴和任务放进一间像素办公室。谁在忙、谁在等你、谁遇到了问题，一眼就能看出来。点一下工位，就能接着聊。

[下载安装包](https://github.com/Jratil/cindy-office-buddies/releases) · [安装说明](#安装) · [更多截图](#更多截图)

![伙伴办公室全景，演示数据](docs/screenshots/demo-wide-light-zh.png)

> **0.3.1 大更新！！！** 办公室重新布置，伙伴弹窗也换了样子。用不惯？更新后弹出的小卡片里当场就能换回旧版，以后在「更多」里也能换。[看看都改了什么](https://github.com/Jratil/cindy-office-buddies/releases)

## 功能

| 编号 | 功能 | 介绍 |
| :---: | --- | --- |
| 1 | 任务状态 | 看工位上的标记，**?** 等你答复，**!** 出错，**✓** 已完成。 |
| 2 | 直达会话 | 点开小人，先看最要紧的一件和他手上的活，再直接打开对应的 Cindy 会话。 |
| 3 | 直接答复 | 点开头顶带问号的伙伴，回答提问或确认操作。 |
| 4 | 项目工区 | 每个项目有自己的工区，可以隐藏长时间没动静的项目。 |
| 5 | 团队协作 | 一起协作的会话坐在协同作战岛，子智能体坐在协助的工位旁。 |
| 6 | 任务来源 | 悬停查看谁派了任务，同时高亮同一来源的工位。 |
| 7 | 需求管理 | 把跨项目的会话归到同一张需求卡，集中看进度。 |
| 8 | 派发与验收 | 派发需求后，查看交付结果，点「验收」或「继续做」。 |
| 9 | 群聊分组 | 按群和话题查看任务，逐条或按话题验收，追溯派发消息。 |
| 10 | 只看相关工位 | 右键选择项目、伙伴、需求或群聊，其他工位自动淡出。 |
| 11 | 全文搜索 | 按 `/` 搜伙伴、会话和总结，也能跨设备查消息。 |
| 12 | AI 总结 | 按需总结最近 3、7 或 30 天的本机会话，默认关闭。 |
| 13 | 状态提醒 | 用提示音提醒状态变化，回来后查看离开期间的进展。 |
| 14 | 白板与便签 | 查看今日小结，写下提醒，完成后打勾。 |
| 15 | Multica | 查工单、改属性、发评论，在工单和关联会话间跳转。 |
| 16 | 布局与显示 | 新版和旧版布局随时换，还能拖动排序、缩放、选地板。 |
| 17 | 自定义形象 | 给自己、伙伴或整个项目换上喜欢的像素形象。 |
| 18 | 办公室日常 | 看伙伴开会、吃午饭、喝下午茶、健身、打乒乓球，顺便摸摸猫。 |
| 19 | 四季与节日 | 窗外和花园跟着时间、季节变，还有节日装饰和跨年烟花。 |
| 20 | 合影与年报 | 拍一张全员合影，用九页像素年报回顾这一年。 |

## 安装

1. 从 [Releases](https://github.com/Jratil/cindy-office-buddies/releases) 下载 `office-buddies-<版本>.cindy`，用 Cindy 打开。也可以在 Cindy 的插件页安装。
2. 从左侧导航打开「伙伴办公室」，或点窗口右上角的办公室图标，在侧栏查看。

## 更多截图

<details>
<summary>展开查看侧栏、伙伴弹窗、圣诞装饰和深色宽屏</summary>

| 浅色侧栏 | 深色侧栏 | 伙伴弹窗 | 圣诞装饰 |
| --- | --- | --- | --- |
| ![浅色侧栏](docs/screenshots/demo-narrow-light-zh.png) | ![深色侧栏](docs/screenshots/demo-narrow-dark-zh.png) | ![伙伴弹窗](docs/screenshots/demo-card-zh.png) | ![圣诞装饰](docs/screenshots/demo-narrow-xmas-zh.png) |

![深色宽屏，点开出错的任务](docs/screenshots/demo-click-error-zh.png)

</details>

<details>
<summary>展开查看需求、右键菜单、会议室和 Multica</summary>

| 需求侧栏 | 右键菜单 |
| --- | --- |
| ![需求侧栏](docs/screenshots/demo-requirements-zh.png) | ![右键菜单](docs/screenshots/demo-menu-zh.png) |
| **会议室** | **Multica 工单** |
| ![会议室](docs/screenshots/demo-meeting-zh.png) | ![Multica 工单](docs/screenshots/demo-multica-zh.png) |

</details>

## Multica 接入

Multica 默认关闭。在 Mac 或 Windows 上安装并登录 `multica`，然后打开 **更多 → 需求 → 任务 → 启用 Multica**。

- 绑定会话后，列表有空间时会自动生成需求卡。点工单号查看详情，返回时回到原卡片。
- 对话中修改工单的确认方式可在「⋯ → 设置」里调整。绑定的会话不参与 AI 总结和办公室导出。
- Windows 上的 CLI 以当前用户权限运行，没有系统沙箱。创建分支和工作树需要 [Git for Windows](https://gitforwindows.org)。扩展仅支持 Mac。

[Multica 工作台使用指南](https://github.com/Jratil/cindy-multica-workbench/blob/main/docs/using.zh-CN.md) · [权限与数据处理](SECURITY.md)

## 权限与隐私

办公室读取伙伴和会话状态。搜索时会读取匹配的消息，启用 AI 总结后会将所选会话内容交给 Cindy 的辅助模型。总结以明文在本机保留 30 天，关闭功能不会立即删除，可在搜索窗口清除。详见[安全说明](SECURITY.md#中文)。

## 已知限制

- 目前仅支持桌面端。项目根据最近 7 天的会话推断，最多显示 60 个项目。
- 每个区域最多展示 12 个工位，其余任务可从「+N」查看。隐藏、归档和 SSH 远程任务不可见。
- 旧会话缺少话题标识时，只按群列出。完整页打开搜索结果时会进入会话，侧栏可定位到消息。

## 本地构建

需要 Node.js 22 或更高版本。构建时会获取 [multica.json](multica.json) 指定版本的 [Multica 工作台](https://github.com/Jratil/cindy-multica-workbench)。

```sh
npm run build
npm test
```

构建后，用 Cindy 的插件工具安装 `plugin/`，或在浏览器打开 `docs/design/office-preview.html` 查看演示。

## 致谢与许可

创意灵感来自 Palú Labs 的 [Office Tycoon for Orca](https://github.com/palulabs/orca-tycoon)。本项目独立开发，未使用其代码或美术素材。

[MIT 许可](LICENSE) · [第三方声明](THIRD_PARTY_NOTICES.md)
