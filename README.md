# Cindy Office Buddies

A pixel office for [Cindy](https://github.com/makecindy/cindy): your buddies and working agent
sessions as little pixel staff. Who is working, who is waiting for you, who hit an error and who
is done, at a glance. Click anyone to open that conversation in Cindy, or answer a buddy's question
right in the office. Search buddies, conversations and what was said in them.

中文说明在后半部分。

![Wide window, demo data](docs/screenshots/demo-wide-light.png)

| Sidebar, light | Sidebar, dark | In December | Click someone |
| --- | --- | --- | --- |
| ![Sidebar, light](docs/screenshots/demo-narrow-light.png) | ![Sidebar, dark](docs/screenshots/demo-narrow-dark.png) | ![Christmas decorations in December](docs/screenshots/demo-narrow-xmas.png) | ![Details of a task with an error](docs/screenshots/demo-click-error.png) |

The classic style, a room for each buddy, is one click away in the top bar's **More** menu:

![A room for each buddy, demo data](docs/screenshots/demo-rooms-light.png)

## Features

- **Buddies** sit at wooden desks under the windows (in the rooms style, each in a room of their
  own). Working buddies show what they are doing (thinking, writing a reply, reading files,
  searching, testing…); an amber **?** means they are waiting for you, a red **!** means they hit
  an error, a green **✓** with a speech bubble shows the first line of their latest reply.
- **Projects** are teams: every task from the last 7 days gets a desk; the monitor and the desk
  lamp show its status. A task with no activity for over 6 hours keeps an empty desk with a dimmed
  name tag. **Hide quiet projects** (under **More**) leaves those out. A task that runs in one of a
  project's folders sits with the project, as in Cindy's sidebar.
- **Conversations** projects don't cover (finished or idle, a standalone chat stays as long as you
  pick under **More** — 1 hour, 12 hours by default, 24 hours or 7 days — and the others 6 hours,
  counted from the last activity whenever the office was opened, with no empty desk left): standalone chats get hot desks, tasks on other computers
  are grouped by computer, conversations a buddy started sit at desks in front of that buddy (in
  the rooms style, in their room), a task a buddy sent in a project sits in the project's area,
  tagged with the buddy's name; specialists
  (sub-agents) perch on stools next to the desk they help; when the stools are full, the others
  show as a "+N" badge (amber or red if one of them needs you), and hovering lists them all.
- Three bands: buddies on top, the lounge in the middle, project areas below, with the standalone
  conversations in a row of their own under them (or above them: **Conversations row** under **More**). A wide
  window splits the lounge into two or three side by side (the main lounge with the fireplace,
  sofas, the cat and the Christmas tree; a game corner; a tea room).
- Idle staff go to the lounge and show what they are doing with a small icon over the head
  (coffee, the fire, books, video games, Go, foosball, guitar, a nap, daydreaming, chatting,
  petting the cat…); the hover card says it in words. A waiting **?** or an error **!** always
  shows first. New work sends them back to their desks.
- A ginger-and-white office cat naps, wanders, rubs against people on a break and meows when
  clicked. It is never counted.
- **Answer a buddy right in the office**: click a buddy with an amber **?** (or a task a buddy sent
  out) and the details panel lists what they are waiting on: a question with a button for each option
  (one click answers a single question; with several questions or multiple choice, pick, then
  **Send answer**), a tool approval with **Allow…** and **Deny**. Deny takes effect at once; Allow
  opens Cindy's own confirmation box with the whole request, and only your click there lets it go
  ahead. Steps that box can't show whole (such as writing a file), plans, questions that need a typed
  answer and Cindy's own confirmations get a button into Cindy instead. Shows busy while answering
  and says how it went; a request answered anywhere else leaves the panel. Nothing is sent unless you
  click. Your own tasks still open in Cindy.
- **Search** (magnifying glass, `/` or Cmd/Ctrl + K) finds buddies, conversations and messages on this computer and other online computers. Projects start expanded and conversations collapsed, most recently active first. Expand a conversation to see its AI summaries and below them every message with your words, the latest first. Close the search with Esc, the same Cmd/Ctrl + K, or a click beside it (in the title-bar office Cindy keeps a short Esc for itself, so hold it). The Timeline shows work across projects by date, even without a query. It defaults to seven days for browsing and all time for text searches unless you select another range. Choose **Open conversation** to open the chat. From the title-bar office, a message or AI summary takes you to that message or the first request of that task. The full page opens the conversation.
- **AI summary** (beside the search field, off by default) covers what was said in the last 3, 7 or 30 days on this computer. After 5 quiet minutes, Cindy's quick model reads a conversation up to 12 requests at a time, the latest first, and writes one entry for each whole piece of work: looking into it, changing it, checking it and reporting it are steps of the same entry; a night's break starts a new one. Entries are found by title, summary or keyword, show when that work began and ended, and open its first request. The panel shows which days are done, what is being written and when it goes on. There you can also change the rules that decide what goes into one entry and how it is written (and restore the default ones), and leave out projects, buddies and standalone conversations (nothing of those is sent or shown). The model is Cindy's auxiliary model until you pick another on the plugin's page in Cindy: **Model & sessions**. A conversation’s details link to all of its entries. The file is limited to about 1 MB and older entries are removed to make space. Conversation text is sent to that model and uses your quota, up to 120 requests an hour and 400 in 24 hours. Entries are kept on this computer for 30 days. Turning summaries off, picking other days or leaving something out deletes none of them, and later only what is missing is written; **Written so far** in the same panel is where you can delete them all. Summaries and message references stay on this computer. **No summaries** removes them all.
- **Sounds** (**More** mutes them, and then shows a small sign): a short chime when someone starts waiting for
  you, a two-note one when work is done, a low one on an error; only for changes you see happen, one at
  a time, never over and over. Made in the page, nothing is fetched.
- **While you were away**: back after 15 minutes or more away from the office, a card in the corner
  says what finished, what went wrong and who is waiting for you, each a click away, and the line at
  your door waves.
- **You walk over**: after you answer a buddy in the panel, your little person walks over with a note,
  pats them on the shoulder and walks back to your office.
- **Little scenes** tell you things without a number. Someone who has waited 10 minutes for you
  stands up and waves; after 30 minutes the cat runs over and lies down on their keyboard (the
  longest wait, when there are several; click the cat to pick them, and their card says why), and
  goes back to its usual life once the wait is over. Work finishing as you watch gets a stretch
  and a little confetti; work that fails, a wisp of smoke from the monitor and a scratch of the
  head; a second or two, once. When a buddy sends a task, they walk a file over to its desk; when
  it is done, the result is carried back to the buddy's desk. A custom look, which has no pictures
  for these, hops, wiggles or gets a small mark by its head instead.
- **Perhaps stuck**: someone at work with no sign of life for 20 minutes gets a turning hourglass and
  beads of sweat; the whiteboard counts them, and their card says how long it has been quiet.
- **Pet the cat**: click the cat (when it isn't nagging someone) and it rolls over with little hearts;
  hold to keep petting and it purrs. Click its bowl to fill it and it trots over to eat. The board
  counts today's pets.
- **Lunch and afternoon tea**: at noon idle staff go out for lunch in twos and threes and come back
  after one; at three a courier brings a bag of bubble tea to the lounge, calls out that it is there,
  and idle staff come for a cup. From 18 to 25 December (with the Christmas decorations on) Santa brings
  it instead, in a sleigh pulled by his reindeer. Anyone with new work heads straight back.
- **Newcomers and anniversaries**: a new buddy walks in with a cardboard box while idle staff clap,
  and a welcome banner hangs at the door for a day; a new project's desk is carried in by two movers;
  on a buddy's 100th day and every anniversary there is a cake on their desk and a birthday hat.
- **Desks that grow with use**: the more tasks a buddy or project has done in Cindy, the more their
  desk gets: a pothos at 10, a second screen at 50, a trophy at 200, a gold keyboard at 1000. Hover to
  see how many days they have been around and how many tasks they have done.
- Hover for a card, click for a one-line "what I'm doing" and a details panel with **Open in
  Cindy**. Follows Cindy's light and dark themes. December decorations (optional): red Santa
  hats for everyone, garlands with lights, wreaths, a big tree with presents, stockings, snow on
  the outer walls.
- **Spring Festival decorations** (optional, under **More** in their days): up from half a month
  before the Lunar New Year until the Lantern Festival. Red lanterns along the north wall and
  paper-cuts on its glass (in the rooms style, strings of lanterns along the walls), couplets, a
  banner and an upside-down fu sign at the front door (and at each buddy's room door), kumquat trees
  by it, a New Year table of sweets, mandarins and red envelopes where the Christmas tree stands, and
  a red scarf for everyone, custom looks included. The dates come from a table, checked up to 2050.
- **New Year's Eve** (optional, under **More** from 25 December to 1 January): from 25 December
  the whiteboard counts down to the new year, and its panel says when the fireworks show is; in the
  last ten seconds of the year big digits count down in the middle of the office, at midnight
  fireworks go up outside the windows and everyone wears a party hat; on 1 January a banner with the
  new year hangs over the front door, with more fireworks in the evening.
- **Seasons and the moon**: petals drift past the windows in spring; on some summer days it rains
  all day, with a flash of lightning now and then on a rainy night; leaves fall in autumn and snow
  in winter. The moon waxes and wanes with its real phases. All from the date, nothing fetched.
- **Today's summary**: a whiteboard beside your office (the rooms style: in the lounge) says, in small
  writing, how many tasks were done today, how many went wrong, who was busiest and who has waited
  longest for you. Click it (or reach it with Tab) for the
  details: what finished, what went wrong, the busiest buddies and projects, everyone waiting, each a
  click away. Counted from midnight, from what the office already reads.
- **Office style** (top bar, under **More**): the open plan is the default, one big open office. Its north wall is
  glass from end to end, onto a business district's glass towers, the sky following the time of
  day (in winter, December to February, light snow falls past the glass and lies on the roofs);
  buddies sit at wooden desks for three, their names on the desk front and plants on the ends;
  the lounges have no wall, each on a rug of its own; projects work at shared developer desks for
  three, in columns whose rows of desks line up across the floor, so a project with one row of desks can have
  another under it beside one with two (narrower windows close up the room between them before
  wrapping, at least two across, buddies' desks too, and scroll sideways below that), with at most a plant or water
  cooler at the end of a desk: the game machines stay in the lounges. Resting the mouse on a desk, or on whoever
  sits at it, outlines that whole area faintly, straight away. One click switches to the classic style, a room for each buddy; your choice is remembered.
  The first time you open it after updating, a note under **More** says so, once.
- **Custom look** (on anyone's card): make your own cartoon character a buddy's little person, or
  dress a whole area in it: from a task, a conversation or a specialist it changes everyone in that
  project (or the standalone conversations, another computer, a buddy's own conversations),
  including tasks that start later and the specialists who help. The window offers three ways:
  1. **Put on a saved look**: every look you have made stays in the look library, next to the
     built-in ones: the Raincoat girl and the six looks the office dresses its buddies in; pick one,
     see it walk in the office, **Put on**.
  2. **Have Cindy draw a new one**: copy the ready-made message (it names whom the look is for),
     start a new Cindy chat, attach your character and send it. Cindy gets the template from the
     office, draws it with an image tool such as Art, shows you how it looks and asks whether to put
     it on or only keep it in the look library; nothing changes until you say (and you confirm once
     more).
  3. **Already have a drawn picture?** (folded): copy the prompt and give an image AI your character
     together with the template shown (three views, or the full set of 28 poses); then choose, drop
     or paste what it draws (PNG, JPG or WebP). The picture is converted on your computer: the
     background is removed, the figures are found (three views or the full set, told apart by
     themselves), shrunk to the office's pixel size and checked, and you see the result before
     saving it, under a name if you like, into the library and on, or with **Keep in library only**
     into the library alone. Poses missing from three views are made from them.
  **Restore default look** brings back the office's own little people.
- **Look library** (under **More**): every look, built-in first, then yours, newest first, each with who
  wears it now. Rename yours in place; delete the ones you no longer need (not while someone wears
  one: it says who). Putting a look on is done from someone's card. **Set as me** on a look
  dresses you in it in your own office.
- **My office**: you sit in the office too, in the top row (the open plan: a roomy glass office by the
  windows, with the summary board beside it and the buddies' desks right next to them, together in the
  middle of the row; the rooms style: a room of your own at the right-hand end), as a plain little person until
  you pick a look with **Set as me** in the look library. Whoever is waiting for you (a question or
  a confirmation) gets up and lines up at your door, the one who has waited longest first, and walks
  back when the wait is over; click anyone in the line for their details. In a narrow window your
  office (with the board) takes a row of its own on top.
- **Group photo** (top bar, under **More**): the whole office, the parts out of view too, as a sharp
  pixel picture at twice the art's size, dated in the corner like a film camera, kept in your media
  library under the plugin's name. To save it as a file: in the full page click the photo to open it in
  Cindy's viewer and choose Save As (or right-click it to download or copy it); in the title-bar view,
  **Save as…**. The photo shows task and buddy names: have a look before you share it. The preview
  only shows it. Everyone turns to look at the camera, and **Show names** puts a small name plate by
  each person.
- **Year in review** (under **More**): a little pixel newspaper of nine pages: the tasks and
  conversations started this year, the busiest day and month, the latest start, the longest
  conversation, the buddies, projects and models you used most, and a group photo to end; save it as
  one picture. It uses only times, counts and titles from this computer's session list, never what
  was said, and keeps the counts in memory only.
- **Arrange** (top bar, under **More**): drag buddies and areas to change their order, each
  within its own band, or use the keyboard (Tab to pick, arrow keys to move). Places are kept once
  rooms and areas are on the floor: one that turns up later goes last (into the first place still
  free, or a new row below), and nothing moves because someone is busy or quiet. The standalone
  conversations' row is not dragged: where it goes is set under **More**. The floor plan
  still wraps to the window, so a wider window fits more side by side instead of zooming.
- The top bar keeps only the search and **More**; everything else (the look library, hide quiet projects,
  sounds, arrange, group photo, year in review, office style, how long standalone chats stay and where
  their row goes, decorations, demo data, demo time, language) is in **More**, each saying how it is set. **Demo time**,
  with demo data only, sets the office clock to a moment (New Year's Eve, lunch, afternoon tea, the
  seasons, a full moon) to see the scenes that come with a day or an hour.
- English or Chinese: **Language** under **More** switches the whole interface (demo data too). It
  follows Cindy's language until you choose, and remembers your choice.
- **Title-bar icon**: besides the full page from the left navigation, an Office Buddies icon at the
  top right of Cindy's window, on every page (new conversations too), opens the office in the right
  sidebar. Click someone there and their conversation opens alongside. The tab shows the name, so the
  office drops its own title there and keeps the counters and buttons on one row.
- Crisp pixel art at any size (whole device pixels only), from a narrow sidebar to a full screen.
  The building always reaches the bottom of the window: with little in it, it gets more floor (a tall
  plant against each side wall every few rows) instead of leaving the page blank below.

## Install

1. Download `office-buddies-<version>.cindy` from
   [Releases](../../releases) and open it with Cindy (or install it from Cindy's plugin page).
2. Open **Office Buddies** from Cindy's left navigation, or from its icon at the top right of the
   window. Drag the tab to another side or a separate window if you like.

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
| `mainView`, `mcpApps` (a `window.titlebar` button and the view it opens) | Where the office shows: a full page from the left navigation (`main-view.html`), and a page in the right sidebar opened from an icon in the window's title bar (`app-view.html`, the same office in Cindy's sandbox for plugin pages). Places to show it, no data access of their own; Cindy lists them in the plugin's details and asks once when they are added |
| `tools`: `office_view` (only the title-bar page can call it) | How that page gets the office's data and keeps its settings, looks and group photos: the same snapshot, the same open, the same storage and the same media library as the full page, through the plugin's logic page. Hidden from the AI |
| `agent.companions` | Buddy list, status, working phase, pending requests (their titles, and what a question or tool approval asks, read only to answer it in the office), latest reply, avatar; opening a buddy's conversation |
| `agent.tasks` | Cindy requires it, together with `agent.targets`, before a plugin may pass your answers on to a buddy (`cindy.companions.answer`). Cindy lists it as "Can create and manage its own Cindy tasks"; the plugin creates and manages no tasks (no code calls `cindy.tasks`; a test checks). Cindy lists it on its own when you update, for you to approve |
| `agent.targets` | The other half of answering a buddy; Cindy lists it as "Can send messages to projects, existing tasks and companions". Used only when you click in the office, to answer a buddy's (or a buddy-sent task's) question with one of its options, deny a tool approval, or allow one, which Cindy then confirms once more in its own box. The plugin never sends a message, creates a task or calls `cindy.targets` (a test checks) |
| `agent.observe` | Read-only task list per project, and how a task that runs in one of a project's folders stands; opening a task or session; whether a conversation the search found can still be opened |
| `agent.hostTools: ["history"]` | Only `list_history_devices`, `list_sessions`, `get_task_digest`, `get_chat_history`, `search_chat_history` (hard-coded, all read-only): finding projects from recent sessions, standalone chats, other computers, task status and last line, who delegated a task, specialists; finding what was said when you search; and, with summaries on, reading the conversations to summarise |
| `cindy.text: ["oneshot"]` | Asking Cindy's quick model (the one that writes titles) for the summaries, only while you have them on. Cindy lists it as "Can ask Cindy's fast lane a question and receive a text answer". New since 0.1.7: Cindy asks you to approve it when you update |
| `fs` | One file, `summaries.json`, in the plugin's own data folder: the summaries, each kept for 30 days. Cindy lists it as "Can manage its private files", which also lets a plugin look into a task's folder while an agent calls one of its tools; this one never does (a test checks). New since 0.1.7, approved together with the one above |
| `tools`: `look_template` (read-only) | A tool Cindy's agent can call in a chat: finds the buddy, project or area you named among those the office already shows, draws its template picture (the built-in Raincoat girl in three views or 28 poses), puts it into your media library and returns its address, the prompt, the next steps and the names of your saved looks. Follows the chat's permission mode |
| `tools`: `check_look` (read-only) | The second tool: takes the picture Cindy drew (PNG, JPEG or WebP; only its pixels are read), converts and checks it like the **Custom look** window and returns a small preview of how it would look, so you can say whether to put it on. Saves nothing. Follows the chat's permission mode |
| `tools`: `set_look` (`approval: "each-call"`) | The third tool, once you agree: puts the picture Cindy drew (checked the same way) on that buddy or area and keeps its look in the look library, or with `save_only` only keeps it in the library, on nobody, or puts on a saved look by its name, or removes the look with `restore`; returns a small preview. Cindy asks you to confirm every call, whatever the chat's permission mode |
| `cindy.media: ["deposit"]` | Putting those template pictures and previews, and the group photos you take, into your media library under the plugin's name (shown in the plugin's details as permission to put pictures into your media library; Cindy caps it at 1 GB per plugin; removed with the plugin) |

No network. No model calls unless you turn summaries on (when Cindy draws a look in a chat, the drawing
is its own image-tool call, under your model settings). No messages sent: the one thing it ever sends is
an answer you click to a buddy's question or tool approval. Replies, titles, what a request asks, what you
search for and what is found stay in the page's memory. Summaries (never the conversations
themselves) are kept for 30 days in a file in the plugin's data folder on this computer, as plain text, also
after you turn them off; you can delete them all in the search window. Saved
in the plugin's own storage on this computer: the switches (demo data, decorations, hide
quiet projects, sounds, summaries with your own rules for them and what they leave out, the office style once you pick one, how long standalone chats stay and where their row goes once you pick them, language), your order of buddies and areas (as short hashes), which buddy sent each task (a hashed task key and the buddy's id, at most 500,
dropped after 30 days unseen) so the "sent by" tags show as soon as the office opens, and the
little people made for custom looks, kept in the look library with their names (small frames, never
the picture itself), and which of them is you in your office. Put into your media library under the plugin's name, for drawing a look in a chat:
the template pictures (a few KB to a few tens of KB) and small previews (a new one replaces the last for
that buddy or area, or the last check); and each group photo you take (a few hundred KB);
they go when the plugin is uninstalled. See [SECURITY.md](SECURITY.md).

## Known limitations

- Tasks and sessions have no "read" state, so "done" shows for 30 minutes after finishing.
- Specialists (sub-agents) are inferred from the parent task's tool calls (tested with Claude Code).
- Projects are found from sessions of the last 7 days (up to 60 projects); hidden and archived
  sessions and SSH remote tasks are not shown.
- Cindy tells a plugin the folder a task runs in, not its project: a task you put under a project but
  run somewhere outside its folder shows by that folder.
- Up to 12 desks per team; more show as "+N".
- The whole office is drawn on one canvas; very large offices lower the resolution to save memory.
- No phone view yet.
- Answering in the office: Cindy does not say which of a buddy's conversations a request is in, so a
  task a buddy sent out finds its requests by their title; while its own digest names none yet (a
  tool approval has no title there), its panel lists the buddy's requests and says they are the
  buddy's. When two of the buddy's tasks (or the buddy itself) ask the same thing, the office can't
  tell whose a request is: a task's panel then only opens it in Cindy, and the buddy's panel says
  which tasks it may be from. Typed answers, plans and steps Cindy's box can't show whole are answered in Cindy.
- Search: on this computer every conversation with your words is found. On another computer Cindy hands over
  the best 50 messages or so of all its conversations, so one may be missing for a very common word: add a
  word then. Messages there are found while that computer is on and connected; of a very long one only the
  last part is shown. A full page has no way to point Cindy
  at a message yet, so it opens the conversation; the office in the right sidebar goes to the message.
- Summaries are written for this computer's conversations only, not for what a schedule or a buddy's
  routine opened. They need a quick model chosen in Cindy's settings.
- Today's summary counts what the office sees now: a task that went wrong this morning and has run
  again since no longer counts as an error. The Spring Festival decorations know the dates up to 2050.
- Custom looks: Cindy does not let a plugin page copy a picture or save a file, so in the window drag
  the template into the AI's chat or send a screenshot of it; asking Cindy in a chat avoids this, as
  Cindy gets the template from the office itself. Made from three views, the seated and lounge poses
  are the standing pictures moved down (no typing hands, eyes open when napping); a full set has them
  all. Saved looks share about 28 KB: some 25 three-views or a few full sets.
- Group photo: Cindy 0.1.168 has no page listing what plugins put in the media library, so save the
  photo as a file from its window. In the full page, the name Cindy's viewer suggests is the
  picture's fingerprint (such as `3f2a….png`); the title-bar view suggests `office-photo-<date>.png`.
  A photo is at most 2.9 MB (what Cindy takes at once from the title-bar view); a very large office
  is taken at the art's own size to fit.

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
谁在干活、谁在等你、谁出错了、谁做完了，一眼看清。点谁就在 Cindy 里打开那段对话，伙伴的提问也可以直接在办公室里答复。
伙伴、会话和会话里说过的话都能搜。

![宽窗口，演示数据](docs/screenshots/demo-wide-light-zh.png)

| 侧栏，浅色 | 侧栏，深色 | 12 月 | 点一个人 |
| --- | --- | --- | --- |
| ![侧栏，浅色](docs/screenshots/demo-narrow-light-zh.png) | ![侧栏，深色](docs/screenshots/demo-narrow-dark-zh.png) | ![12 月的圣诞装饰](docs/screenshots/demo-narrow-xmas-zh.png) | ![出错任务的详情](docs/screenshots/demo-click-error-zh.png) |

在顶栏的「更多」里点一下，就能换回每位伙伴一间房的旧样式：

![每位伙伴一间房，演示数据](docs/screenshots/demo-rooms-light-zh.png)

## 功能

- **伙伴**坐在北窗下的木桌后（旧样式里每位一间房）。工作中的伙伴会显示正在做什么（思考、写回复、读文件、搜索、跑测试……）；
  头顶琥珀色 **?** 表示在等你处理，红色 **!** 表示出错了，绿色 **✓** 加气泡说出最近一条回复的首句。
- **项目**是团队：最近 7 天的每个任务一张工位，显示器和桌灯显示状态。超过 6 小时没动静的任务留一张
  空工位，名牌变暗。「更多」里的「隐藏安静的项目」可以把它们收起来。在项目的子文件夹里干活的任务也坐在
  这个项目里，和 Cindy 侧栏一致。
- 项目覆盖不到的**会话**（做完或空闲的，独立对话留多久在「更多」里选：1 小时、12 小时（默认）、24 小时或 7 天，
  其他的留 6 小时；都从最后动静算起，不管办公室什么时候打开，之后不留空工位）：
  独立对话坐自由工位，其他电脑上的任务按电脑分组，伙伴开的没有项目的对话坐在
  那位伙伴正前方的工位上（旧样式里坐进他的房间；伙伴派的有项目的任务坐在项目工区，桌下挂着「X派」的小牌子），**专家**（子 agent）坐在所帮工位旁的凳子上；凳子坐满时，其余的显示成「+N」角标（有人等你或
  出错时变成琥珀色或红色），鼠标停上去列出全部专家。
- 分三段：上面是伙伴，中间是休息区，下面是项目工区；独立对话单独一排，默认在项目工区下面，也可以在「更多」的
  「独立对话位置」里改到上面。窗口很宽时休息区分成两到三间并排
  （有壁炉、沙发、猫和圣诞树的休息区，游戏角，茶室）。
- 空闲的人去休息区，头顶的小图标说明在干嘛（喝咖啡、烤火、看书、打电玩、下棋、踢桌上足球、弹吉他、
  打盹、发呆、聊天、撸猫……），悬停卡片里写成文字；等你处理的 **?** 和出错的 **!** 永远优先显示。
  有新工作就回工位。
- 休息区有一只橘白猫：睡觉、溜达、蹭休息的人，点它会「喵」一声。它不算进任何人数里。
- **在办公室里直接答复伙伴**：点头上冒琥珀色 **?** 的伙伴（或伙伴派出去的任务），详情侧栏里列出在等你答复的请求：
  提问的每个选项一个按钮（只有一个问题时点一下就答复；几个问题或可多选的，选好后点「发送答复」），工具确认给「允许…」
  和「拒绝」。拒绝立即生效；允许会弹出 Cindy 自己的确认框，显示完整请求，你在框里再点允许才执行。框里显示不全的（比如写文件）、
  计划审阅、要自己写答案的提问和 Cindy 自己的确认，给一个去 Cindy 里处理的按钮。答复时显示「正在答复」，结果或出错原因写在下面；
  在别处答复过的会自己消失。不点就什么都不会发出去。你自己开的任务还是只能在 Cindy 里打开。
- **搜索**（放大镜、`/` 或 Cmd/Ctrl + K）可以搜伙伴、会话标题、总结和消息，也能查其他在线电脑上的消息。项目默认展开，会话默认收起，两层均按最近活跃时间倒序排列。展开会话，AI 总结在最上面，下面是这个会话里带这些词的全部消息，都从新到旧。关闭按 Esc、再按一次 Cmd/Ctrl + K，或点旁边（从右上角打开的办公室里，短按 Esc 会被 Cindy 接走，要按住半秒）。「时间线」按日期跨项目回看，不输入关键词也能用。留空默认浏览近 7 天，输入关键词默认搜索全部时间，也可以手动选时间范围。从右上角打开的办公室，点消息能定位到原文，点阶段总结能定位到该任务的第一条提问。左侧导航的整页会打开对应会话。
- **AI 总结**在搜索框旁，默认关闭，可选最近 3 天、7 天或 30 天，总结本机会话在这些天里说过的话。会话安静 5 分钟后，Cindy 的快捷模型从最近的内容开始，每次读最多 12 条提问和相关回复。同一件事的排查、修改、核对、发送合成一段，隔了一夜另起一段。每段都能按标题、总结和关键词搜到，标着从几点到几点，点开跳到这件事的第一条提问。面板里能看到哪几天已经总结好、正在总结什么、什么时候继续，也可以自己改总结规则（哪些算一段、怎么写，随时能恢复默认），排除不想总结的项目、伙伴和独立对话（不会发给模型，也不显示总结）。默认用 Cindy 的系统辅助模型，想换就到 Cindy 插件页里本插件的「模型与任务」选。人物详情可查看对应会话的全部阶段。总结文件上限约 1 MB，满后会清理旧记录。会话文字会发给快捷模型，消耗模型额度，每小时最多调用 120 次，24 小时最多 400 次。总结和定位信息只存在本机，保留 30 天。关掉总结、换天数、排除项目都不会删掉写好的，以后只补缺的；想删就在同一个面板的「已有总结」里全部删除。
- **提示音**（在「更多」里可以静音，静音时「更多」上有个小标记）：有人开始等你时「叮」一声，做完「叮咚」，出错「咚」；只为你亲眼看到的变化响，
  一次只响一声，不会响个不停。在页面里现场合成，不取任何文件。
- **你不在时发生了什么**：离开办公室 15 分钟以上再回来，角上弹一张卡片，写着这段时间做完几个、出错几个、谁在等你，
  点一行就跳过去；门口排队的人朝你挥挥手。
- **你自己走过去**：在侧栏答复伙伴后，你的小人拿着便签走过去，拍拍他的肩，再走回你的办公室。
- **小场景**，不用看数字：等你超过 10 分钟的人会站起来朝你挥手；超过 30 分钟，橘猫会跑过去趴在他的键盘上
  （有好几个时去等得最久的那个；点猫就选中他，名片上写着为什么），等待结束后猫回到平常的生活。任务当场做完，小人伸个懒腰、
  头顶飘一小串彩纸；出错时显示器冒一缕烟、小人挠挠头；一两秒就停，每次只放一回。伙伴派出任务时，会拿着一份文件走到那个工位
  放下再走回来；任务做完，接活的人把结果送回伙伴桌上。换了形象的人没有这些姿势的画面，用跳一下、晃一晃或头边的小记号代替。
- **卡住了会冒汗**：在干活的人 20 分钟没有任何新动静，头上转一个小沙漏、冒汗；白板上记着有几个，
  他的卡片写着已经多久没动静。
- **撸猫**：猫没在催人的时候点它，它翻肚皮、冒小红心；按住不放是一直撸，它眯眼打呼噜。点猫碗添粮，猫会跑过去吃。
  白板上记着今天撸了几次。
- **午饭和下午茶**：中午 12 点，闲着的人三三两两出去吃饭，1 点后陆续回来；下午 3 点外卖员把一袋奶茶送到休息区，
  喊一声「下午茶到啦」，闲着的人过去拿一杯。12 月 18 日到 25 日（开着圣诞装饰时）换成圣诞老人坐着麋鹿拉的雪橇来送，
  奶茶装在他的红袋子里。有了新活的人马上回到座位。
- **新同事入职、入职纪念日**：新伙伴抱着纸箱从大门走进来，闲着的人鼓掌，门口挂一天欢迎横幅；新项目由两个搬运工
  把桌子抬进来；伙伴来的第 100 天和每个周年，桌上有小蛋糕，他戴上生日帽。
- **桌子越用越有样子**：一个伙伴或项目在 Cindy 里做过的任务越多，桌上东西越多：10 个一盆绿萝，50 个第二块屏，
  200 个小奖杯，1000 个金键盘。鼠标移上去能看到来了几天、做过几个任务。
- 悬停看卡片；点一下，小人用一句话说在干嘛，并打开详情侧栏，带「在 Cindy 里打开」。跟随 Cindy 明暗
  主题；12 月有可关的圣诞装饰：人人一顶红色圣诞帽、花环彩灯、房门花环、大圣诞树和礼物、壁炉袜子、外墙积雪。
- **春节装饰**（可关，「更多」里只在这段日子出现）：春节前半个月挂上，元宵节过后收起。北墙挂红灯笼、玻璃上贴窗花（旧样式里沿墙挂一串灯笼），
  大门口贴春联、横批，倒贴福字（旧样式里每位伙伴的房门也贴），门边摆两盆年桔，圣诞树的位置换成一张摆着零食、橘子和红包的年货桌，
  每人一条红围巾，换了形象的也有。日期按一张核对过的春节日期表，到 2050 年。
- **跨年**（可关，「更多」里 12 月 25 日到 1 月 1 日才有这个开关）：12 月 25 日起白板开始倒计时，点白板能看到烟花秀的预告；
  年末最后 10 秒在办公室中间大字读秒，零点窗外放烟花，大家戴上派对帽；1 月 1 日门口挂新年横幅，晚上窗外还有烟花。
- **四季天气和月相**：春天窗外飘花瓣；夏天有些日子下一整天雨，雨夜偶尔打闪；秋天飘落叶，冬天下雪。夜里的月亮按真实月相
  有圆有缺。都按日期算，不联网。
- **今日小结**：你的办公室旁边立着一块白板（旧样式里在休息区），用小字写着今天做完几个、出错几次、谁最忙、谁等你最久。点白板（或用 Tab 移到它）看明细：
  做完的、出错的、最忙的伙伴和项目、在等你的人，点名字就跳过去。从零点算起，数字都来自办公室本来就读到的状态。
- **办公室样式**（顶栏「更多」里）：默认是开放式办公室，整层一个大开间。北墙整面是玻璃窗，窗外是 CBD 的玻璃写字楼，天色跟着时间变（冬天 12 月到 2 月窗外飘小雪，楼顶和街上积着雪）；
  伙伴们三人一张木桌，名字做成桌子正面的名牌，桌子两头放绿植；休息区没有墙，各铺一张自己的地毯；项目坐三人连排的程序员工位，
  排成几列，各列的工位一排排对齐，只有一排工位的项目下面还能再放一个，和有两排的并排（窗口变窄时先收紧项目之间的空隙再换行，至少两列并排，再窄就左右滚动；伙伴的桌子也至少两张并排），
  工位尽头最多放一盆花草或一台饮水机，游戏机这些都在休息区。鼠标停在工位上，或停在坐在工位上的人身上，这个区域外面马上亮起一圈淡框。点一下换成每位伙伴一间房的旧样式，选过会记住。更新后第一次打开时，「更多」下面会提示一次。
- **换形象**（任何人的名片上都有）：把你自己的卡通角色变成某位伙伴的小人，或者给整个区域换上：从任务、对话或专家那里点，
  换的是整个项目（或独立对话、某台其他电脑、某位伙伴开的对话）里的所有人，以后新来的任务和来帮忙的专家也一样。窗口里有三种换法：
  1. **直接换上**：做过的形象都留在形象库里，和自带的形象放在一起（雨衣女孩，以及办公室给伙伴穿的 6 套）；选一个，先看它在办公室里走动的样子，再点「换上」。
  2. **让 Cindy 画一个新的**：复制窗口里写好的一段话（写明了给谁换），新开一个 Cindy 对话，附上你的角色图发过去。
     Cindy 会从办公室取模板图，用 Art 这类图像工具画好，先把效果给你看、问你换上还是只存进形象库，你说了才动（换上或存进去时还会弹一次确认）。
  3. **已经有画好的图？**（收起的）：复制提示词，把你的角色图和窗口里的模板图（三视图，或全套 28 个动作）一起交给图像 AI；
     再把它画好的图选择、拖进来或粘贴进来（PNG、JPG 或 WebP）。图片在你的电脑上转换：去掉背景、找出小人（三视图还是全套会自己认出来）、
     缩成办公室的像素尺寸并检查，保存前先看到效果，可以起个名字放进形象库并换上，也可以「只存进形象库」先不换。三视图缺的姿势由三视图生成。
  「恢复默认形象」换回办公室自己画的小人。
- **形象库**（「更多」里）：所有形象，自带的在前，你做的按新旧排，每个都写着现在谁在用。自己做的可以直接改名；不要的可以删掉
  （还有人在用的删不掉，会说是谁在用）。给某人换上要从他的名片上点「换形象」。点形象上的「设为我」，办公室里的你就穿上它。
- **我的办公室**：你也坐进办公室，在最上面一排（开放式：靠窗的宽敞玻璃隔间，今日小结白板立在它旁边，伙伴的桌子紧挨着，一起摆在这一排中间；旧样式：最右头你自己的一间房）。没选形象前是一个普通小人，
  在形象库里点「设为我」就换上那个形象。谁在等你（有问题或确认要你回），谁就起身走到你门口排队，先等的排前面，等完了就走回去；
  点队伍里的人打开他的详情。窗口窄时，你的办公室（连同白板）单独占最上面一排。
- **拍合影**（顶栏「更多」里）：把整间办公室（窗口外的部分也拍上）拍成一张清晰的像素图，按两倍像素画，角上像胶片相机一样印日期，
  存进你的媒体库，记在插件名下。要存成文件：整页里点照片，在 Cindy 的看图窗口里点「另存为…」（也可以右键照片「下载到本地」或「复制图片」）；
  标题栏打开的办公室里点「另存为…」。照片里有任务名和伙伴的名字，发给别人前最好自己看一眼。独立预览里只显示，不存。
  拍的时候大家都会转过来看镜头；打开「显示名字」，每人身边多一个小名牌。
- **年度报告**（顶栏「更多」里）：九页像素小报：今年开了多少任务和对话、最忙的一天和一个月、最晚一次开工、聊得最长的对话、
  最常找的伙伴、项目和模型，最后一页是全员合影，可以存成一张图片。只用这台电脑上会话列表里的时间、数量和标题，不读对话内容，
  统计只放在内存里。
- **整理布局**（顶栏「更多」里）：拖动伙伴和区域调整先后顺序，各在自己那一段里调，也能用键盘（Tab
  选中，方向键移动）。各区排好后位置就固定：后来出现的排在最后（放进还空着的第一个位置，没有就从下面新起一排），
  不会因为谁忙谁闲挪动。独立对话那一排不用拖，放在项目上面还是下面在「更多」里选。楼层仍按窗口宽度自动换行，窗口拉宽时并排多放几个，不会放大。
- 顶栏只有搜索和「更多」；其他的（形象库、隐藏安静的项目、提示音、整理布局、拍合影、年度报告、办公室样式、独立对话保留多久、独立对话位置、
  圣诞装饰、跨年装饰、春节装饰、演示数据、演示时间、界面语言）都在「更多」里，每项写着现在的状态。「演示时间」只在演示数据里有，
  能把办公室的时钟拨到跨年、午饭、下午茶、四季、满月这些时刻，看到了日子或钟点才有的场景。
- 中英文切换：「更多」里的「界面语言」切换整个界面（演示数据也跟着换），没选过时跟随 Cindy 的语言，选过会记住。
- **标题栏图标**：除了左侧导航进的整页，Cindy 窗口右上角还有一个伙伴办公室图标，任何页面上都有（新建对话也一样），
  点一下就在右侧栏打开办公室。在这里点某个人，他的对话就在旁边打开。页签上已经写了名字，所以这里不再显示办公室自己的标题，
  计数和按钮排成一行。
- 任何尺寸都锐利（只用整数倍像素），从窄侧栏到全屏。办公室总是铺到窗口底部：东西少时多铺一段地板（两侧墙边每隔几行一盆高盆栽），下面不再空白。

## 安装

1. 从 [Releases](../../releases) 下载 `office-buddies-<版本>.cindy`，用 Cindy 打开（或在 Cindy 的插件页安装）。
2. 从 Cindy 左侧导航打开「伙伴办公室」，或者点窗口右上角它的图标。页签可以拖到别的边或弹成独立窗口。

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
| `mainView`、`mcpApps`（一个 `window.titlebar` 按钮和它打开的视图） | 办公室显示在哪里：左侧导航进的整页（`main-view.html`），以及从窗口标题栏图标打开、在右侧栏里的页面（`app-view.html`，同一个办公室，运行在 Cindy 给插件页面的沙箱里）。只是显示的位置，本身不读任何数据；Cindy 会把它们列在插件详情里，加上时请你确认一次 |
| `tools`：`office_view`（只有标题栏页面能调用） | 这个页面怎么拿到办公室的数据、保存设置、形象和合影：和整页同一份快照、同样的打开、同一份存储、同一个媒体库，都经过插件的逻辑页。AI 看不到 |
| `agent.companions` | 伙伴名单、状态、工作阶段、待处理请求（标题，以及提问和工具确认的具体内容，只为在办公室里答复时用）、最后一条回复、头像；打开伙伴对话 |
| `agent.tasks` | Cindy 要求和 `agent.targets` 一起声明，插件才能把你的答复交给伙伴（`cindy.companions.answer`）。插件详情里显示为「可创建和管理本插件的 Cindy 任务」；插件不建也不管任何任务（代码里没有调用 `cindy.tasks`，有测试检查）。更新时 Cindy 会单独列出来请你批准 |
| `agent.targets` | 答复伙伴的另一半，插件详情里显示为「可向项目、已有任务和伙伴投递消息」。只在你在办公室里点了以后使用：用提问自己的选项回答伙伴（或伙伴派出去的任务）、拒绝工具确认，或者允许，允许时 Cindy 还会在自己的确认框里再问你一次。插件从不发消息、不建任务，也不调用 `cindy.targets`（有测试检查） |
| `agent.observe` | 按项目只读列任务，以及在项目子文件夹里干活的任务是什么状态；打开任务或会话；搜到的会话还能不能打开 |
| `agent.hostTools: ["history"]` | 只调用 `list_history_devices`、`list_sessions`、`get_task_digest`、`get_chat_history`、`search_chat_history`（代码里写死，都是只读）：从最近的会话推出项目、独立对话、其他电脑、任务状态和最后一句、委派来源、专家；你搜索时找会话里说过的话；打开会话总结后读要总结的会话 |
| `cindy.text: ["oneshot"]` | 请 Cindy 的快捷模型（平时给会话起标题的那个）写总结，只在你打开会话总结时用。插件详情里显示为「可向 Cindy 的快速通道提问并获得文字回答」。0.1.7 之后新加的，更新时 Cindy 会请你批准 |
| `fs` | 插件自己的数据目录里的一个文件 `summaries.json`：存总结，每段保留 30 天。插件详情里显示为「可管理自己的私有文件」，这项权限还允许插件在 agent 调用它的工具时看任务的工作目录；本插件从不这样做（有测试检查）。0.1.7 之后新加的，和上一项一起批准 |
| `tools`：`look_template`「取模板图」（只读） | Cindy 的 agent 在对话里可以调用的工具：按你说的名字，在办公室里已有的伙伴、项目和区域中找到对象，画出它的模板图（自带的雨衣女孩，三视图或 28 个动作），存进你的媒体库，返回地址、提示词、下一步和形象库里已有形象的名字。沿用对话的权限模式 |
| `tools`：`check_look`「检查效果」（只读） | 第二个工具：收下 Cindy 画好的图（PNG、JPEG 或 WebP，只读像素），按「换形象」窗口一样的规则转换、检查，返回一张换上后的效果小图，你看了再说换不换。什么都不存。沿用对话的权限模式 |
| `tools`：`set_look`「换上形象」（`approval: "each-call"`） | 第三个工具，你同意以后才用：把 Cindy 画好的图（同样检查一遍）换到那位伙伴或那个区域身上，形象留在形象库里；带 `save_only` 时只存进形象库、谁也不换；也可以按名字换上形象库里已有的形象，带 `restore` 时取下形象；返回一张效果小预览图。不管对话是什么权限模式，每次都要你确认 |
| `cindy.media: ["deposit"]` | 把上面的模板图、预览图和你拍的合影存进你的媒体库，记在插件名下（插件详情里显示为可以把图片存进你的媒体库；Cindy 给每个插件的上限是 1 GB；卸下插件时一起清除） |

不联网；除非你打开会话总结，否则不调模型（在对话里画形象时，画图是 Cindy 自己调用的图像工具，按你的模型设置来）；不发消息：唯一会发出去的，是你点了以后对伙伴提问或工具确认的答复。回复、标题、请求的具体内容、你搜的词和搜到的结果只在页面内存里。
总结（不是对话原文）以明文存在这台电脑上插件自己的数据目录里，保留 30 天，关掉会话总结后也在，可以在搜索窗口里全部删除。存在这台电脑的插件存储里的只有：几个开关（演示数据、圣诞装饰、春节装饰、
隐藏安静的项目、提示音、会话总结（连同你写的规则和排除了哪些）、点过开关后的办公室样式、选过的独立对话保留时长和位置、界面语言）、你排的伙伴和区域顺序（存成短哈希）、每个任务是哪位伙伴派的（任务编号的哈希短键加伙伴编号，最多 500 条，30 天没出现就清掉；这样重开
办公室时「X派」牌子立刻就有），以及换形象转换出的小人，连同名字放在形象库里（小画面，不存原图），还有你在自己办公室里穿哪一个。在对话里画形象时，模板图（几 KB 到几十 KB）和效果小预览图会存进你的媒体库，
记在插件名下（同一位伙伴或同一个区域有了新预览，或者又检查了一次，旧的就释放）；你拍的每张合影（几百 KB）也存在那里。卸下插件时一起清除。详见 [SECURITY.md](SECURITY.md)。

## 已知限制

- 任务和会话没有「已读」状态，所以做完后 30 分钟内显示 ✓。
- 专家（子 agent）是根据父任务的工具调用推断的（在 Claude Code 上验证过）。
- 项目从最近 7 天的会话里推出来（最多 60 个）；隐藏、归档的会话和 SSH 远程任务看不到。
- Cindy 只告诉插件任务在哪个文件夹里干活，不说它属于哪个项目：挂在某个项目下、却在项目文件夹外面干活的任务，按它所在的文件夹显示。
- 每个团队最多 12 张工位，多出的显示「+N」。
- 整间办公室画在一张画布上；特别大的办公室会自动降低清晰度来省内存。
- 暂时没有手机版。
- 在办公室里答复：Cindy 不说伙伴的请求在哪段对话里，所以伙伴派出去的任务按标题认出自己的请求；任务自己的摘要还没写出请求时（工具确认在摘要里没有标题），
  它的侧栏列出这位伙伴的请求，并写明是伙伴那边的。伙伴的两个任务（或伙伴自己）问的一样时，办公室分不清是谁的：任务的侧栏只能去 Cindy 里答复，
  伙伴的侧栏写明可能来自哪些任务。要自己写答案的提问、计划审阅和 Cindy 确认框里显示不全的步骤要去 Cindy 里处理。
- 搜索：这台电脑上，有这些词的会话都能找到。其他电脑上 Cindy 只给出全部会话里最相关的约 50 条消息，词太常见时可能少几个会话，多打一个词就好。
  其他电脑上的消息要那台电脑开着、连着才搜得到，那边特别长的消息只显示结尾一段。整页还没法让 Cindy 定位到某条消息，所以打开的是会话；右侧栏里的办公室能直接跳到消息。
- 会话总结只写这台电脑上的会话，不写定时任务和伙伴例行事务开的；要在 Cindy 的设置里选好快捷模型才能写。
- 今日小结只按办公室现在读到的状态算：早上出错、后来又跑起来的任务，不再算出错。春节装饰的日期表到 2050 年。
- 换形象：Cindy 不让插件页面复制图片或存文件，所以在窗口里，模板图要拖到 AI 的对话框里，或截图发给它；在对话里让 Cindy 画就没有这一步，
  模板图由办公室直接交给它。用三视图生成时，坐着和休息区的姿势是
  站立图往下挪（没有打字的手，打盹时眼睛睁着）；全套 28 个动作就都有。所有形象共用约 28 KB：大约 25 个三视图，或几套全套。
- 拍合影：Cindy 0.1.168 没有列出插件存进媒体库内容的页面，所以要留照片，在照片窗口里存成文件。整页里 Cindy 看图窗口给的文件名是图片的指纹
  （类似 `3f2a….png`）；标题栏打开的办公室给的是「办公室合影-日期.png」。一张照片最多 2.9 MB（标题栏页面一次能交给 Cindy 的上限），
  特别大的办公室会按一倍像素拍，好放得下。

## 致谢

玩法灵感——agent 是坐在工位上的员工、专家坐在凳子上、空闲的人去休息、状态标记和对话气泡——来自
[Office Tycoon for Orca](https://github.com/palulabs/orca-tycoon)（MIT，Palú Labs）。Cindy 伙伴办公室没有使用它的
任何代码或美术素材，也不是它的官方项目。详见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。

## 许可

[MIT](LICENSE)
