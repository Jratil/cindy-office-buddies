# Cindy Office Buddies

**English** · [简体中文](README.zh-CN.md)

See your [Cindy](https://github.com/makecindy/cindy) buddies and tasks in a pixel office. Spot who’s working, who needs your input and where something went wrong. Click a desk to pick up the conversation.

[Download](https://github.com/Jratil/cindy-office-buddies/releases) · [Install](#install) · [More screenshots](#more-screenshots)

![Office overview with demo data](docs/screenshots/demo-wide-light.png)

> **0.3.1 is a big update!!!** The office has a new floor plan and a click on someone opens a new card. Not for you? The card that shows up after the update switches back on the spot, and so does the **More** menu. [See what changed](https://github.com/Jratil/cindy-office-buddies/releases)

## Features

| No. | Feature | Description |
| :---: | --- | --- |
| 1 | Task status | **?** needs your input, **!** marks an error and **✓** means done. |
| 2 | Open a chat | Click someone to see what matters right now and the rest of their work, then open the conversation in Cindy. |
| 3 | Reply in place | Click a buddy with a question mark to answer a question or approve an action. |
| 4 | Project areas | Each project has its own area. Hide quiet projects to free up space. |
| 5 | Team seating | Teams working together share the collab island. Subagents sit beside the desk they help. |
| 6 | Task origins | Hover over a task to see who sent it and highlight desks with the same origin. |
| 7 | Requirements | Track related conversations across projects on one card. |
| 8 | Assign and review | Send work to a buddy or chat, then accept the result or ask for changes. |
| 9 | Group chats | Browse tasks by group and thread, accept one task or a whole thread, and find the original request. |
| 10 | Focus mode | Right-click to focus on a project, buddy, requirement or group chat. |
| 11 | Full-text search | Press `/` to find buddies, chats and summaries, or search messages across devices. |
| 12 | AI summaries | Summarize local chats from the past 3, 7 or 30 days. Off by default. |
| 13 | Notifications | Hear status changes and catch up on what happened while you were away. |
| 14 | Whiteboard | Check today’s progress, leave notes and tick them off. |
| 15 | Multica | Find issues, edit fields, post comments and jump between issues and linked chats. |
| 16 | Office layout | Switch between the new and the old layout, reorder areas, zoom and pick the floors. |
| 17 | Custom looks | Give yourself, a buddy or an entire project a new pixel character. |
| 18 | Office life | Watch the team meet, have lunch or tea, work out and play table tennis. Pet the cat, too. |
| 19 | Seasons and holidays | The view and the garden change with the seasons. There are holiday decorations and New Year’s Eve fireworks. |
| 20 | Photos and reports | Take a team photo and look back on your year in a nine-page pixel report. |

## Install

1. Download `office-buddies-<version>.cindy` from [Releases](https://github.com/Jratil/cindy-office-buddies/releases) and open it with Cindy, or install it from Cindy’s plugin page.
2. Open **Office Buddies** from the left navigation, or click the office icon at the top right to open the sidebar.

## More screenshots

<details>
<summary>Sidebar, buddy card, Christmas and the dark wide view</summary>

| Light sidebar | Dark sidebar | Buddy card | Christmas |
| --- | --- | --- | --- |
| ![Light sidebar](docs/screenshots/demo-narrow-light.png) | ![Dark sidebar](docs/screenshots/demo-narrow-dark.png) | ![Buddy card](docs/screenshots/demo-card.png) | ![Christmas decorations](docs/screenshots/demo-narrow-xmas.png) |

![Dark wide view with a failed task open](docs/screenshots/demo-click-error.png)

</details>

<details>
<summary>Requirements, context menu, meeting room and Multica</summary>

| Requirements | Context menu |
| --- | --- |
| ![Requirements](docs/screenshots/demo-requirements.png) | ![Context menu](docs/screenshots/demo-menu.png) |
| **Meeting room** | **Multica issues** |
| ![Meeting room](docs/screenshots/demo-meeting.png) | ![Multica issues](docs/screenshots/demo-multica.png) |

</details>

## Multica

Multica is off by default. Install the `multica` CLI and sign in on macOS or Windows. In the office, go to **More → Requirements → Issues → Enable Multica**.

- Linking a chat creates a requirement card if there’s room. Click the issue key to open it. Back takes you to the same card.
- Set confirmation preferences for chat edits under **⋯ → Settings**. Linked chats are excluded from AI summaries and office exports.
- On Windows, the CLI runs with your account permissions without a system sandbox. Branches and worktrees require [Git for Windows](https://gitforwindows.org). Extensions are Mac-only.

[Multica Workbench guide](https://github.com/Jratil/cindy-multica-workbench/blob/main/docs/using.md) · [Permissions and data handling](SECURITY.md)

## Permissions and privacy

The office reads buddy and session status. Search reads matching messages. If you enable AI summaries, Cindy’s auxiliary model processes the selected conversations. Summaries stay on this computer in plain text for 30 days, even if you turn the feature off. You can clear them in Search. See [Security](SECURITY.md#english).

## Known limitations

- Desktop only. The office infers up to 60 projects from sessions active in the past 7 days.
- Each area shows up to 12 desks. Open **+N** to see additional tasks. Hidden, archived and remote SSH tasks are unavailable.
- Older conversations without a thread ID appear under their group. Search results open the conversation in the full view or jump to the message in the sidebar.

## Build locally

Use Node.js 22 or later. The build fetches the version of [Multica Workbench](https://github.com/Jratil/cindy-multica-workbench) pinned in [multica.json](multica.json).

```sh
npm run build
npm test
```

Install the generated `plugin/` folder with Cindy’s plugin tools, or open `docs/design/office-preview.html` in a browser to try the demo.

## Acknowledgements and license

Inspired by [Office Tycoon for Orca](https://github.com/palulabs/orca-tycoon) by Palú Labs. This independent project uses none of its code or artwork.

[MIT license](LICENSE) · [Third-party notices](THIRD_PARTY_NOTICES.md)
