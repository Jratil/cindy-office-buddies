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

| Requirements beside the office | Right-click anyone |
| --- | --- |
| ![Requirements in a panel beside the office, the desks of one lit](docs/screenshots/demo-requirements.png) | ![The right-click menu on a buddy, the desks of their group chat lit](docs/screenshots/demo-menu.png) |
| **A meeting, the office drawn large** | **Multica, if you turn it on** |
| ![Four people in the meeting room, one says what they are doing](docs/screenshots/demo-meeting.png) | ![Multica issues in a panel beside the office](docs/screenshots/demo-multica.png) |

## Features

- **Buddies** sit at wooden desks under the windows (in the rooms style, each in a room of their
  own). Working buddies show what they are doing (thinking, writing a reply, reading files,
  searching, testing…); an amber **?** means they are waiting for you, a red **!** means they hit
  an error, a green **✓** with a speech bubble shows the first line of their latest reply.
- **Projects** are teams: every task from the last 7 days gets a desk; the monitor and the desk
  lamp show its status. A task with no activity for over 6 hours keeps an empty desk with a dimmed
  name tag. **Hide quiet projects** (under **More**) leaves those out. An area has up to 12 desks:
  the **+2** behind its name lists the earlier tasks that have none, and a click on one opens it in
  Cindy. A task that runs in one of a project's folders sits with the project, as in Cindy's sidebar.
- **Conversations** projects don't cover (finished or idle, a standalone chat stays as long as you
  pick under **More** — 1 hour, 12 hours by default, 24 hours or 7 days — and the others 6 hours,
  counted from the last activity whenever the office was opened, with no empty desk left): standalone chats get hot desks, tasks on other computers
  are grouped by computer, conversations a buddy started sit at desks in front of that buddy (in
  the rooms style, in their room), a task a buddy sent in a project sits in the project's area,
  tagged with the buddy's name; specialists
  (sub-agents) perch on stools next to the desk they help; when the stools are full, the others
  show as a "+N" badge (amber or red if one of them needs you), and hovering lists them all.
- **Work that was sent out stays together.** A task knows who sent it and from which chat: a group
  chat, an IM chat, a buddy's own conversation with you, or another task. Rest the mouse on it and
  its sender lights up with everything sent from the same chat; rest it on a sender and everything
  they sent does. The hover card says it in words ("Sent by Apricot in “Order questions”"). In the
  details the names are buttons that take you to whom they are, and a buddy's chats are listed with
  what came out of each; a chat's name (with an arrow) opens that chat in Cindy. The full page cannot go
  to a buddy's group or IM chat: it opens the buddy and says so. A task that was there already and is given more work counts as sent by whoever
  gave it last, and that buddy walks over with a file. Specialists a buddy calls in a group or IM chat sit
  by the buddy, and their card says for which chat; the workers of a Cindy team sit by their lead, or at a desk of
  the project they work in while the lead is not in the office.
- Three bands: buddies on top, the lounge in the middle, project areas below, with the standalone
  conversations in a row of their own under them (or above them: **Conversations row** under **More**). A wide
  window splits the lounge into two or three side by side (the main lounge with the fireplace,
  sofas, the cat and the Christmas tree; a game corner; a tea room). **Lounge** under **More** puts it at
  the bottom instead, so that the desks come first.
- **The meeting room**: a glass room right beside your own office, under the windows. Every ten minutes or so
  people who work on one thing (a requirement, a group chat, a buddy and the tasks it sent, or a project) sit
  down there, and each says in a line what they are doing. The display at the head of the table lights the room
  in the crew's colour meanwhile. Click the room to see who could meet, call a crew together yourself, and copy
  what was said the last time. Whoever waits for you, runs into an error or gets new work leaves at once; with
  reduced motion nobody gets up unless you call them.
- **Office size** (top bar, under **More**; a pinch on the trackpad or the + and - keys too): small, on a
  high-resolution screen, puts the whole office in one view even in a sidebar, large brings people up close.
- Idle staff go to the lounge and show what they are doing with a small icon over the head
  (coffee, the fire, books, video games, Go, foosball, guitar, a nap, daydreaming, chatting,
  petting the cat…); the hover card says it in words. A waiting **?** or an error **!** always
  shows first. New work sends them back to their desks.
- **Four corners** (open plan): a gym with treadmills, a garden, a table tennis table and a post corner. A wide
  window has them beside the lounge, your office and the buddies' desks; a sidebar beside the
  project desks, the first two in sight as soon as you open it. Idle staff use them like the lounge. Each can be
  switched off: under **More**, in **What is shown**, or by a right-click on it. Floor that is still left over in a
  tall window gets another lounge or two.
- A ginger-and-white office cat naps, wanders, rubs against people on a break and meows when
  clicked. It is never counted.
- **A cleaning robot** lives in a dock by the wall of the lounge. Every few minutes, and after lunch, it goes
  round the floor for about two minutes. People go first: it gets out of their way and waits until they
  have passed. Now and then it picks up the cat, which rides along. Click it for a beep (off with the other
  sounds) and a word on what it is doing. Now and then somebody free waters the plants. With reduced motion
  both stay where they are.
- **Answer a buddy right in the office**: click a buddy with an amber **?** (or a task a buddy sent
  out) and the details panel lists what they are waiting on: a question with a button for each option
  (one click answers a single question; with several questions or multiple choice, pick, then
  **Send answer**), a tool approval with **Allow…** and **Deny**. Deny takes effect at once; Allow
  opens Cindy's own confirmation box with the whole request, and only your click there lets it go
  ahead. Steps that box can't show whole (such as writing a file), plans, questions that need a typed
  answer and Cindy's own confirmations get a button into Cindy instead. Shows busy while answering
  and says how it went; a request answered anywhere else leaves the panel. Nothing is sent unless you
  click. Your own tasks still open in Cindy.
- **Search** (magnifying glass, `/` or Cmd/Ctrl + F) finds buddies, conversations and messages on this computer and other online computers. Projects start expanded and conversations collapsed, most recently active first. Expand a conversation to see its AI summaries and below them every message with your words, the latest first. Close the search with Esc, the same Cmd/Ctrl + F, or a click beside it (in the title-bar office Cindy keeps a short Esc for itself, so hold it). The Timeline shows work across projects by date, even without a query. It defaults to seven days for browsing and all time for text searches unless you select another range. Choose **Open conversation** to open the chat. From the title-bar office, a message or AI summary takes you to that message or the first request of that task. The full page opens the conversation.
- **AI summary** (beside the search field, off by default) covers what was said in the last 3, 7 or 30 days on this computer. After 5 quiet minutes, Cindy's auxiliary model reads a conversation up to 12 requests at a time, the latest first, and writes one entry for each whole piece of work: looking into it, changing it, checking it and reporting it are steps of the same entry; a night's break starts a new one. Entries are found by title, summary or keyword, show when that work began and ended, and open its first request. The panel shows which days are done, what is being written and when it goes on. There you can also change the rules that decide what goes into one entry and how it is written (and restore the default ones), and leave out projects, buddies and standalone conversations (nothing of those is sent or shown). Another model is picked in Cindy's settings, under **Providers → Smart routing → Auxiliary models**. A conversation’s details link to all of its entries. The file is limited to about 1 MB and older entries are removed to make space. Conversation text is sent to that model and uses your quota, up to 120 requests an hour and 400 in 24 hours. Summaries and message references stay on this computer, for 30 days. Turning summaries off, picking other days or leaving something out deletes none of them, and later only what is missing is written; **Written so far** in the same panel is where you can delete them all.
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
  beads of sweat; the day's summary counts them, and their card says how long it has been quiet.
- **Pet the cat**: click the cat (when it isn't nagging someone) and it rolls over with little hearts;
  hold to keep petting and it purrs. Click its bowl to fill it and it trots over to eat. The day's
  summary counts today's pets.
- **Lunch and afternoon tea**: at noon idle staff go out for lunch in twos and threes and come back
  after one; at three a courier brings a bag of bubble tea to the lounge, calls out that it is there,
  and about 70% of idle staff take a 60–120 second afternoon tea break. From 18 to 25 December (with the Christmas decorations on) Santa brings
  it instead, in a sleigh pulled by his reindeer. Anyone with new work heads straight back.
- **Newcomers and anniversaries**: a new buddy walks in with a cardboard box while idle staff clap,
  and a welcome banner hangs at the door for a day; a new project's desk is carried in by two movers;
  on a buddy's 100th day and every anniversary there is a cake on their desk and a birthday hat.
- **Desks that grow with use**: the more tasks a buddy or project has done in Cindy, the more their
  desk gets: a pothos at 10, a second screen at 50, a trophy at 200, a gold keyboard at 1000. Hover to
  see how many days they have been around and how many tasks they have done.
- Hover for a card, click for a one-line "what I'm doing" and a details panel with **Open in
  Cindy**. In a narrow window the panel comes up from below, and who you clicked stays in sight above it,
  also when it was the desk of somebody who is on a break elsewhere. Follows Cindy's light and dark themes. December decorations (optional): red Santa
  hats for everyone, garlands with lights, wreaths, a big tree with presents, stockings, snow on
  the outer walls.
- **Right-click** anyone, an area, the whiteboard, the meeting room, your office or the floor for what you
  can do there now: open in Cindy, add to a requirement, show only their project, custom look, copy the
  title or a link to the conversation; move an area to the front; call a meeting. On a touch screen hold a
  finger there; by keyboard, the Menu key or Shift+F10 for whoever is selected. **Double-click** anyone to
  open them in Cindy at once.
- **Show only** (in that menu, and under **⋯** on a requirement's card): one project, a buddy with the
  tasks they sent, a requirement or a group chat stays as it is and everybody else fades. The counters in
  the top bar count only those, and a click on one goes through only those. Whoever waits for you or has
  failed keeps a clear mark. Esc, or a click on **Only …** in the top bar, shows everybody again.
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
- **Today's summary**: a small whiteboard beside your office (in a narrow window and in the rooms
  style: in the lounge) says how many tasks were done today and how many went wrong. Rest the mouse on
  it for the day in a sentence: who was busiest, who has waited longest for you. Click it (or reach it
  with Tab) for the details: what finished, what went wrong, the busiest buddies and projects, everyone
  waiting, each a click away. Counted from midnight, from what the office already reads.
- **Notes on the whiteboard**: click the whiteboard and write yourself a line (up to eight notes of 80
  characters). Tick one when it is done and it comes off the next day; drag them to change their order.
  While there are any still open, small yellow notes hang on the board's corner. Kept on this computer
  only, never sent to anybody, and not in the group photo.
- **Office style** (top bar, under **More**): the open plan is the default, one big open office. Its north wall is
  glass from end to end, onto a business district's glass towers, the sky following the time of
  day (in winter, December to February, light snow falls past the glass and lies on the roofs);
  buddies sit at wooden desks for three, their names on the desk front and plants on the ends, the
  conversations they started right in front of them (more than one each: at shared desks for three, with a small
  tag that says whose they are);
  the lounges have no wall, each on a rug of its own; projects work at shared developer desks for
  three, in columns whose rows of desks line up across the floor: a project with many tasks puts its desks side by
  side while there are free columns to the right, then in further rows, and one with one row of desks can have
  another under it beside one with two (narrower windows close up the room between them before
  wrapping, at least two across, buddies' desks too; a very narrow one draws the office small), with at most a plant or water
  cooler at the end of a desk: the game machines stay in the lounges. Each project's desks stand on a light mat
  with its name at the head; the names can be switched off (**More**, **What is shown**), and then the project you
  point at still says its own. Resting the mouse on a desk, or on whoever
  sits at it, outlines that mat, straight away. One click switches to the classic style, a room for each buddy; your choice is remembered.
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
  office and the meeting room have the top row to themselves.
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
- **Requirements** (the handle on the office's left edge, or under **More**): write down what you want done and
  hand it out: to a buddy, to a buddy in a group chat (who posts it there in your name, as a plugin cannot
  speak in one), to a conversation that is there, or to a new one in a project. Or put together what works on it
  already, across projects, buddies and other computers: **Add conversations** on its card, or **Add to a
  requirement…** in anyone's details; a buddy's group and IM chats can each go in one too. Conversations that
  are opened for it join it by themselves. Each of them gets a small square of the requirement's colour beside
  its name, and resting the mouse on one lights every place of that requirement in its colour.
  Its card says whom it went to, whether they have read it and are done, and how each of its conversations
  stands; what did not arrive can be sent again.
  Once everything in it is over and has been quiet for two minutes it waits under **To review**, with what the agent
  said when it handed the work in. It is done only when you press **Accept**, with **Undo** for a few seconds; **Keep
  going** sends whoever had it a few more words, and it is in progress again.
  The page has three parts that fold: **To review**, **In progress** and **Done**, the last accepted first
  (when that was, how long it took, how many conversations it had), five of them until you ask for more. One that
  is done can go on from there as well. The 50 accepted last are kept.
  The handle is there before you have a requirement, and counts them: grey in progress, requirements and
  group chats each behind their own mark, orange to review.
  Point at it for a short list, those to review first; pointing at a row lights that requirement. Click it, or a
  row, and they open in a panel beside the office, which goes on working there: pointing at a card lights
  its desks, and **⋯** has **Edit**, its colours, **Mark as done** and **Delete**.
  A conversation on a card opens in its row: how long it has been at it, its summary or last answer, and what was
  said in the group chat when it was sent from one. Below that are the ways to it: the conversation in Cindy, the
  message in the group chat, and its person in the office. Their details have what was said in the group chat too.
  **Expand** turns the panel into a window over the office, the way **More** opens it. Cmd/Ctrl + F in it
  looks for one. With Multica on, the handle, the list and the panel have your issues too. The requirements can
  be taken off the edge under **More**, in **What is shown**. Kept only on this computer.
  A buddy's conversations in a Cindy group chat that are in no requirement go with their group by
  themselves: a buddy at work in one has a violet mark with two little people beside its plate (with
  a number when it is in several), resting the mouse on any buddy of the group lights all their seats
  in violet, and the card names the group and who else is in it (your other buddies by name, everyone
  else only as a count). The handle's list and the panel have these groups after your
  requirements, marked **Group chat**; to change what is in one, put its conversation in a
  requirement. Once everything in a group is over its card waits under **To review** too. Accepted, it moves to
  **Done** and the marks beside its buddies go; it comes back when something new happens there. While something
  in it failed or needs you it stays in progress, unless you pick **Mark as done** under its **⋯**. In **Done** it
  shows its conversations when you press it, and is gone when
  they have left the office, after seven days at most. What the buddies send out from the group belongs to it too, whichever project it is in,
  and so do the tasks they give more work from there and those Cindy itself does for the group: they
  light up and are listed with the group, and the two little people are in their tags. The groups are
  known from your buddies' chats in them; with a Cindy that lets plugins read group
  chats, the card also says how many other people are in one.
- **Requirements in a chat**: whoever works on one can look up what is to be done, and hands it in when
  the work is over. A card at the end of that turn then asks you: **Accept** marks it done (with
  **Undo**), **Keep going** sends the line you write there back into the conversation. Saying so will do
  as well: the plugin looks for your own sentence in that conversation first, and what an agent or
  anybody else says never counts. In any chat you can also have one written down or changed, have
  conversations put in it by their links, or ask how they stand. In a group chat only what was handed to that group is told.
- **Arrange** (top bar, under **More**): drag buddies and areas to change their order, each
  within its own band, or use the keyboard (Tab to pick, arrow keys to move). Places are kept once
  rooms and areas are on the floor: one that turns up later goes last (into the first place still
  free, or a new row below), and nothing moves because someone is busy or quiet. The standalone
  conversations' row and the lounge are not dragged: where they go is set under **More**. The floor plan
  still wraps to the window, so a wider window fits more side by side instead of zooming.
- The top bar keeps only the search and **More**; everything else (the look library, hide quiet projects,
  sounds, requirements, arrange, group photo, year in review, office style, office size, what is shown, where the lounge goes, how long
  standalone chats stay and where their row goes, decorations, demo data, demo time, language, what's new) is in **More**, each saying how it is set. **Demo time**,
  with demo data only, sets the office clock to a moment (New Year's Eve, lunch, afternoon tea, the
  seasons, a full moon) to see the scenes that come with a day or an hour.
- English or Chinese: **Language** under **More** switches the whole interface (demo data too). It
  follows Cindy's language until you choose, and remembers your choice.
- **What's new**: the first time you open the office after an update, a small note under **More** names
  what changed. It goes by itself and does not come back; **More** → **What's new** has it in full. The
  text comes with the plugin, nothing is fetched.
- **Title-bar icon**: besides the full page from the left navigation, an Office Buddies icon at the
  top right of Cindy's window, on every page (new conversations too), opens the office in the right
  sidebar. Click someone there and their conversation opens alongside. The tab shows the name, so the
  office drops its own title there and keeps the counters and buttons on one row.
- Crisp pixel art at any size (whole device pixels only), from a narrow sidebar to a full screen.
  The building always reaches the bottom of the window: with little in it, it gets more floor (a tall
  plant against each side wall every few rows) instead of leaving the page blank below.

## Multica

**Multica is optional and off by default.** Open **More → Requirements**, then **Issues**, and choose **Enable Multica**. It needs a Mac or a Windows computer with the `multica` program, signed in. Windows has no sandbox, so the program runs there with the rights of your account, as in a terminal; branches and worktrees need [Git for Windows](https://gitforwindows.org), and extensions run on a Mac only. The window is that of [Multica Workbench](https://github.com/Jratil/cindy-multica-workbench), a plugin of its own that the office has built in: issues and their discussions, projects, agents, automations and the rest of the board, every command of the program, and Cindy tasks started from an issue with the model and permission you chose once. [Its guide](https://github.com/Jratil/cindy-multica-workbench/blob/main/docs/using.md) says what it can do, what it reads and when.

In the office

- it shares a window with your requirements, beside the office or over it. A docked panel that is folded away is found again as it was, and what you typed stays when it is closed, as long as the office page is open;
- opening the office reads no issues. Pointing at the handle on its left edge reads yours once when what it shows is more than five minutes old;
- a linked task joins your requirements under its local alias when the list has room. Existing groups and finished cards stay as they are, and removing a card or unlinking a task deletes no conversation. A card shows the external numbers of its issue, read once where they are missing, without the comments. The issue's key on the card opens it, Back returns to the same card;
- a linked task is left out of the summaries and of what the office exports.

In a chat, ask Office Buddies to find an issue or to change one. The status, labels and the like of your own issues change at once. Text that goes out under your name, other people's issues and whatever reaches somebody else ask you first; **⋯ → Settings** in the window has the choice. If you have Multica Workbench as well and its board is on, both have the same links, the same model and permission for new tasks and the same choice of when a chat asks: change one in either and the other follows within seconds. Each has a connection of its own.

## Install

1. Download `office-buddies-<version>.cindy` from
   [Releases](../../releases) and open it with Cindy (or install it from Cindy's plugin page).
2. Open **Office Buddies** from Cindy's left navigation, or from its icon at the top right of the
   window. Drag the tab to another side or a separate window if you like.

Build it yourself (Node 22+, no dependencies):

```sh
npm run build   # fetches Multica Workbench at the version in multica.json, then writes plugin/ (without the comments of src/, as Cindy takes 4 MB at most for the title-bar page: scripts/lean.mjs) and docs/design/office-preview.html
npm test        # unit tests
```

Then install the `plugin/` folder with Cindy's plugin tools, or open
`docs/design/office-preview.html` in a browser to see the office with demo data.
The board's code is changed in [its own repository](https://github.com/Jratil/cindy-multica-workbench); `npm run multica -- --pin v0.2.0` takes another version of it
into the office.

## Permissions

| Permission | Used for |
| --- | --- |
| `mainView`, `mcpApps` (a `window.titlebar` button and the view it opens) | Where the office shows: a full page from the left navigation (`main-view.html`), and a page in the right sidebar opened from an icon in the window's title bar (`app-view.html`, the same office in Cindy's sandbox for plugin pages). Places to show it, no data access of their own; Cindy lists them in the plugin's details and asks once when they are added |
| `tools`: `office_view` (only the title-bar page can call it) | How that page gets the office's data and keeps its settings, looks and group photos: the same snapshot, the same open, the same storage and the same media library as the full page, through the plugin's logic page. Hidden from the AI |
| `agent.companions` | Buddy list, status, working phase, pending requests (their titles, and what a question or tool approval asks, read only to answer it in the office), latest reply, avatar; opening a buddy's conversation |
| `agent.tasks` | Buddy answers, and checking what a new task can begin with before a confirmed Multica handoff or a requirement you hand out. |
| `agent.targets` | List and verify local targets. A handoff you have checked sends one instruction you wrote to a new project task, with the model and permission chosen in the window. Existing tasks can be linked and opened. A requirement goes to the buddy, conversation or project you picked, only on your click; Cindy is then asked whether it arrived, and what may not have is taken back before you send it again. |
| `agent.observe` | Read-only task list per project, and how a task that runs in one of a project's folders stands; opening a task or session; whether a conversation the search found can still be opened |
| `agent.hostTools: ["history"]` | Only `list_history_devices`, `list_sessions`, `get_task_digest`, `get_chat_history`, `search_chat_history` (hard-coded, all read-only): finding projects from recent sessions, standalone chats, other computers, task status and last line, who sent a task and from which conversation, specialists, also those called in a buddy's chats; which group chat a buddy's conversation is in; what was said in a group chat that somebody is at, once you open their row or details; finding what was said when you search; for a requirement you handed out, looking for its number in messages, to see whether it was read and what was opened for it (nothing else in them is kept); and, with summaries on, reading the conversations to summarise |
| `agent.hostTools: ["groups-read"]` | Only `list_groups` and `get_group` (hard-coded, read-only), and only while one of your buddies has had a conversation in a Cindy group chat within 30 days, or something on the floor was sent from one: which group chats you are in and who is in each, only to tell which of your buddies are in a group and how many other people, so that the conversation goes with its group. Never reads, searches or sends a message, never reacts; kept in memory only, but for the name of a group you hand a requirement to. On a Cindy that does not offer it nothing is read, and the groups go by what the buddies' own conversations in them say |
| `agent.hostTools: ["storage"]` | Only `storage_request`, and only while you have Multica on: handing your Multica Workbench plugin a copy of the links to conversations, the choices for new tasks and chats and the protected task IDs, and taking the copy it hands over, which is deleted then. Data of other plugins cannot be read |
| `cindy.text: ["oneshot"]` | Asking Cindy's auxiliary model (the one that names your tasks) for the summaries, only while you have them on. Cindy lists it as "Can ask Cindy's fast lane a question and receive a text answer" |
| `node`, `pick`, `confirm`, `multica_page` (app only) | On-demand system program checks, a native directory picker and confirmation dialogs for optional Multica operations. Only the office page can post, change, follow, rerun or cancel runs, or create issues, and change the other records of the workspace, on a click, read the CLI's help tree, and run one scanned command at a time: reading commands directly, others after an in-page confirmation of the exact command line, never sign-in, setup, update or daemon commands. Programs named by an extension you enabled run the same way, on a Mac only, limited to its listed addresses and folder. No terminal or inherited host environment. Of these the requirements use `confirm` alone: Cindy's box asks once before the conversations opened for them get full access. |
| `showTaskPreferences: false` | Cindy shows no model and permission of its own for the plugin's tasks. For those started from a Multica issue both are chosen in its window, full access included; the summaries go by Cindy's auxiliary model |
| `tools`: `multica_read` (read-only), `multica_update` | The two tools for Multica in a chat, only while you have it on. The first finds and reads issues and data of the board over the active connection, and the help of the CLI. The second makes one change to an issue you asked for. A native dialog comes first for other people's issues, new issues, assignments, mentions, agent runs and deletions, and for the rest as the Settings of the Multica window say; it names who is notified and which agent starts working. Both follow the chat's permission mode |
| `fs` | The private data folder holds summaries and optional Multica state (including protected task IDs and pending receipts), the CLI's command names and summaries per program fingerprint, the commands you have seen of each program, approved extension files with their settings, the values you typed for them on issues, the model and permission of tasks started from an issue, and when a chat asks before a change. |
| `tools`: `requirement_read` (read-only), `requirement_update` (`approval: "auto"`) | The two tools for requirements in a chat. The first tells which there are and what is to be done; the second writes one down, changes it, puts this conversation or others you name in it, hands it in and marks it done. They change only what the plugin keeps on this computer and send nothing, so no box asks each time; done needs your click, or your own sentence in that conversation |
| `sessionContext`, `card` | For those two tools only: which conversation calls (Cindy names its folder too; it is not used), and the card in the chat that asks whether a requirement is done |
| `tools`: `look_template` (read-only) | A tool Cindy's agent can call in a chat: finds the buddy, project or area you named among those the office already shows, draws its template picture (the built-in Raincoat girl in three views or 28 poses), puts it into your media library and returns its address, the prompt, the next steps and the names of your saved looks. Follows the chat's permission mode |
| `tools`: `check_look` (read-only) | The second tool: takes the picture Cindy drew (PNG, JPEG or WebP; only its pixels are read), converts and checks it like the **Custom look** window and returns a small preview of how it would look, so you can say whether to put it on. Saves nothing. Follows the chat's permission mode |
| `tools`: `set_look` (`approval: "each-call"`) | The third tool, once you agree: puts the picture Cindy drew (checked the same way) on that buddy or area and keeps its look in the look library, or with `save_only` only keeps it in the library, on nobody, or puts on a saved look by its name, or removes the look with `restore`; returns a small preview. Cindy asks you to confirm every call, whatever the chat's permission mode |
| `cindy.media: ["deposit"]` | Putting those template pictures and previews, and the group photos you take, into your media library under the plugin's name (shown in the plugin's details as permission to put pictures into your media library; Cindy caps it at 1 GB per plugin; removed with the plugin) |

Outside Multica, buddy answers require your click and only the optional summaries use the auxiliary model. Replies, titles, what a request asks, what you
search for and what is found stay in the page's memory. Summaries (never the conversations
themselves) are kept for 30 days in a file in the plugin's data folder on this computer, as plain text, also
after you turn them off; you can delete them all in the search window. Saved
in the plugin's own storage on this computer: the switches (demo data, decorations, hide
quiet projects, sounds, summaries with your own rules for them and what they leave out, the office's style and size, where the lounge goes, how long standalone chats stay and where their row goes, each once you pick it, what you switched off under **What is shown**, the parts of the requirements' page you folded, the version whose changes you were told of, language), your order of buddies and areas (as short hashes), your requirements (their names and colours, and which conversations are in each as short hashes; what you wrote in them, whom you handed them to and what came back are in a file in the plugin's data folder, as plain text), your notes on the whiteboard (as you wrote them, eight at most), who sent each task and from which conversation (short hashes of both and the buddy's id, at most 500,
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
- Up to 12 desks per area. The earlier tasks and conversations that have none are in the list behind the
  "+N" at its name; the numbers in the top bar leave them out.
- Group chats: Cindy does not tell a plugin which group a buddy's conversation is in. It is clear when
  the buddy is in one group, or when the conversation's title has the group's name, as Cindy gives it;
  otherwise it goes with every group that buddy is in. While Cindy does not give the plugin its list of
  groups, a group renamed since may show under both names. No plugin can open a group chat in Cindy, only
  conversations. So **Group chat** goes as near as it can: to the message itself where the group gave the task out
  (the line above it leads into the chat), else to the buddy's conversation in the group, at their answer to it.
- Who sent a task is read from its first message, and who has given it more work since from its latest
  ones: a few tasks every ten seconds, so a new one may take a minute to show. Once you have written in
  the task yourself, that work counts as theirs for six more hours at most, then the task goes back to
  whoever opened it. What was sent before Cindy noted it there shows no sender.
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
  routine opened. They need an auxiliary model chosen in Cindy's settings.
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

| 需求放在办公室旁边 | 右键菜单 |
| --- | --- |
| ![办公室旁边的需求侧栏，其中一个需求的工位亮着](docs/screenshots/demo-requirements-zh.png) | ![在一位伙伴身上点右键，同一个群聊的工位亮着](docs/screenshots/demo-menu-zh.png) |
| **开会，办公室选了「大」** | **Multica（可选）** |
| ![会议室里坐着四个人，一个人在说手上的事](docs/screenshots/demo-meeting-zh.png) | ![办公室旁边的 Multica 任务侧栏](docs/screenshots/demo-multica-zh.png) |

## 功能

- **伙伴**坐在北窗下的木桌后（旧样式里每位一间房）。工作中的伙伴会显示正在做什么（思考、写回复、读文件、搜索、跑测试……）；
  头顶琥珀色 **?** 表示在等你处理，红色 **!** 表示出错了，绿色 **✓** 加气泡说出最近一条回复的首句。
- **项目**是团队：最近 7 天的每个任务一张工位，显示器和桌灯显示状态。超过 6 小时没动静的任务留一张
  空工位，名牌变暗。「更多」里的「隐藏安静的项目」可以把它们收起来。每个区最多 12 张工位：点名字后面的
  「+2」，列出没排上工位的较早的任务，点一行就在 Cindy 里打开。在项目的子文件夹里干活的任务也坐在
  这个项目里，和 Cindy 侧栏一致。
- 项目覆盖不到的**会话**（做完或空闲的，独立对话留多久在「更多」里选：1 小时、12 小时（默认）、24 小时或 7 天，
  其他的留 6 小时；都从最后动静算起，不管办公室什么时候打开，之后不留空工位）：
  独立对话坐自由工位，其他电脑上的任务按电脑分组，伙伴开的没有项目的对话坐在
  那位伙伴正前方的工位上（旧样式里坐进他的房间；伙伴派的有项目的任务坐在项目工区，桌下挂着「X派」的小牌子），**专家**（子 agent）坐在所帮工位旁的凳子上；凳子坐满时，其余的显示成「+N」角标（有人等你或
  出错时变成琥珀色或红色），鼠标停上去列出全部专家。
- **派出去的活看得出是一起的**：任务知道是谁派的、从哪儿派的（群聊、频道对话、伙伴和你的对话，或者另一个任务）。鼠标停在它身上，
  派它的人和从同一个会话派出去的一起亮；停在派活的人身上，他派出去的全都亮。悬停卡片里写成一句话（「阿杏在「订单答疑」里派的」）。
  详情里的名字都能点，点了就去那个人那里；伙伴的详情把他的会话列出来，每个会话下面是从那里派出去的任务；点会话的名字（带箭头）就在 Cindy 里打开那个会话。整页里进不了伙伴的群聊和频道对话，会先打开这位伙伴并说明。
  已经有的任务又被派了活，就算最近派活的那位派的，他会拿着文件走过去。
  伙伴在群聊或频道里叫来的专家也坐在这位伙伴旁边，卡片里写着是在哪个会话里叫的；Cindy 团队里的队员坐在队长旁边，队长不在办公室时坐自己项目的工位。
- 分三段：上面是伙伴，中间是休息区，下面是项目工区；独立对话单独一排，默认在项目工区下面，也可以在「更多」的
  「独立对话位置」里改到上面。窗口很宽时休息区分成两到三间并排
  （有壁炉、沙发、猫和圣诞树的休息区，游戏角，茶室）。想先看到工位，用「更多」里的「休息区位置」把它放到最下面。
- **会议室**：紧挨着你的办公室，就在窗下。隔十来分钟，一起做事的人（同一个需求、同一个群聊、一位伙伴和他派出去的任务，或同一个项目）会来坐下开个短会，
  一人一句说说手上的事；桌子一头的显示器这时亮起这组人的颜色。点会议室可以看谁能来开会、自己叫一组人来开会、复制上一场说了什么。
  在等你的、出错的、刚接到新活的人马上离席；系统开了「减弱动态效果」时，你不叫就没人起身。
- **办公室大小**（顶栏「更多」里；触控板双指捏合、按 + 和 - 也行）：选「小」（高分辨率屏幕才有），窄侧栏里也能一屏看完整个办公室；选「大」，人物看得更清楚。
- 空闲的人去休息区，头顶的小图标说明在干嘛（喝咖啡、烤火、看书、打电玩、下棋、踢桌上足球、弹吉他、
  打盹、发呆、聊天、撸猫……），悬停卡片里写成文字；等你处理的 **?** 和出错的 **!** 永远优先显示。
  有新工作就回工位。
- **四个小角落**（开放式办公室）：有跑步机的健身角、小花园、乒乓球台、收发角。窗口宽时排在休息区、你的办公室和伙伴旁边；
  窄侧栏里排在项目工位右边，一打开就能看到前两个。空闲的人像去休息区一样去那里。哪个不想要，在「更多」→「显示哪些」里关掉，或者在它上面点右键；
  随时能再打开。窗口很高、下面还有空地时，再多一两间休息区。
- 休息区有一只橘白猫：睡觉、溜达、蹭休息的人，点它会「喵」一声。它不算进任何人数里。
- **扫地机器人**住在休息区墙边的充电座上。隔几分钟、还有大家吃完午饭回来后，它出来在办公室里转大约两分钟。人先走：它给人让路，等人过去了再走。
  有时它会去接猫，让猫坐在上面一起转。点它会「嘀」一声（静音时不响），说一句在干嘛。偶尔也有空闲的人拿水壶去浇花。
  系统开了「减弱动态效果」时，它待在充电座上，也没人去浇花。
- **在办公室里直接答复伙伴**：点头上冒琥珀色 **?** 的伙伴（或伙伴派出去的任务），详情侧栏里列出在等你答复的请求：
  提问的每个选项一个按钮（只有一个问题时点一下就答复；几个问题或可多选的，选好后点「发送答复」），工具确认给「允许…」
  和「拒绝」。拒绝立即生效；允许会弹出 Cindy 自己的确认框，显示完整请求，你在框里再点允许才执行。框里显示不全的（比如写文件）、
  计划审阅、要自己写答案的提问和 Cindy 自己的确认，给一个去 Cindy 里处理的按钮。答复时显示「正在答复」，结果或出错原因写在下面；
  在别处答复过的会自己消失。不点就什么都不会发出去。你自己开的任务还是只能在 Cindy 里打开。
- **搜索**（放大镜、`/` 或 Cmd/Ctrl + F）可以搜伙伴、会话标题、总结和消息，也能查其他在线电脑上的消息。项目默认展开，会话默认收起，两层均按最近活跃时间倒序排列。展开会话，AI 总结在最上面，下面是这个会话里带这些词的全部消息，都从新到旧。关闭按 Esc、再按一次 Cmd/Ctrl + F，或点旁边（从右上角打开的办公室里，短按 Esc 会被 Cindy 接走，要按住半秒）。「时间线」按日期跨项目回看，不输入关键词也能用。留空默认浏览近 7 天，输入关键词默认搜索全部时间，也可以手动选时间范围。从右上角打开的办公室，点消息能定位到原文，点阶段总结能定位到该任务的第一条提问。左侧导航的整页会打开对应会话。
- **AI 总结**在搜索框旁，默认关闭，可选最近 3 天、7 天或 30 天，总结本机会话在这些天里说过的话。会话安静 5 分钟后，Cindy 的辅助模型从最近的内容开始，每次读最多 12 条提问和相关回复。同一件事的排查、修改、核对、发送合成一段，隔了一夜另起一段。每段都能按标题、总结和关键词搜到，标着从几点到几点，点开跳到这件事的第一条提问。面板里能看到哪几天已经总结好、正在总结什么、什么时候继续，也可以自己改总结规则（哪些算一段、怎么写，随时能恢复默认），排除不想总结的项目、伙伴和独立对话（不会发给模型，也不显示总结）。想换模型，在 Cindy 的「设置 → 模型供应商 → 智能路由 → 辅助模型」里选。人物详情可查看对应会话的全部阶段。总结文件上限约 1 MB，满后会清理旧记录。会话文字会发给这个模型，消耗模型额度，每小时最多调用 120 次，24 小时最多 400 次。总结和定位信息只存在本机，保留 30 天。关掉总结、换天数、排除项目都不会删掉写好的，以后只补缺的；想删就在同一个面板的「已有总结」里全部删除。
- **提示音**（在「更多」里可以静音，静音时「更多」上有个小标记）：有人开始等你时「叮」一声，做完「叮咚」，出错「咚」；只为你亲眼看到的变化响，
  一次只响一声，不会响个不停。在页面里现场合成，不取任何文件。
- **你不在时发生了什么**：离开办公室 15 分钟以上再回来，角上弹一张卡片，写着这段时间做完几个、出错几个、谁在等你，
  点一行就跳过去；门口排队的人朝你挥挥手。
- **你自己走过去**：在侧栏答复伙伴后，你的小人拿着便签走过去，拍拍他的肩，再走回你的办公室。
- **小场景**，不用看数字：等你超过 10 分钟的人会站起来朝你挥手；超过 30 分钟，橘猫会跑过去趴在他的键盘上
  （有好几个时去等得最久的那个；点猫就选中他，名片上写着为什么），等待结束后猫回到平常的生活。任务当场做完，小人伸个懒腰、
  头顶飘一小串彩纸；出错时显示器冒一缕烟、小人挠挠头；一两秒就停，每次只放一回。伙伴派出任务时，会拿着一份文件走到那个工位
  放下再走回来；任务做完，接活的人把结果送回伙伴桌上。换了形象的人没有这些姿势的画面，用跳一下、晃一晃或头边的小记号代替。
- **卡住了会冒汗**：在干活的人 20 分钟没有任何新动静，头上转一个小沙漏、冒汗；今日小结里记着有几个，
  他的卡片写着已经多久没动静。
- **撸猫**：猫没在催人的时候点它，它翻肚皮、冒小红心；按住不放是一直撸，它眯眼打呼噜。点猫碗添粮，猫会跑过去吃。
  今日小结里记着今天撸了几次。
- **午饭和下午茶**：中午 12 点，闲着的人三三两两出去吃饭，1 点后陆续回来；下午 3 点外卖员把一袋奶茶送到休息区，
  喊一声「下午茶到啦」，约 70% 的空闲员工依次领取，每人喝 60–120 秒。12 月 18 日到 25 日（开着圣诞装饰时）换成圣诞老人坐着麋鹿拉的雪橇来送，
  奶茶装在他的红袋子里。有了新活的人马上回到座位。
- **新同事入职、入职纪念日**：新伙伴抱着纸箱从大门走进来，闲着的人鼓掌，门口挂一天欢迎横幅；新项目由两个搬运工
  把桌子抬进来；伙伴来的第 100 天和每个周年，桌上有小蛋糕，他戴上生日帽。
- **桌子越用越有样子**：一个伙伴或项目在 Cindy 里做过的任务越多，桌上东西越多：10 个一盆绿萝，50 个第二块屏，
  200 个小奖杯，1000 个金键盘。鼠标移上去能看到来了几天、做过几个任务。
- 悬停看卡片；点一下，小人用一句话说在干嘛，并打开详情侧栏，带「在 Cindy 里打开」。窄窗口里详情从下面弹出来，点的那个人或工位留在上面看得见的地方（人在别处歇着也一样）。跟随 Cindy 明暗
  主题；12 月有可关的圣诞装饰：人人一顶红色圣诞帽、花环彩灯、房门花环、大圣诞树和礼物、壁炉袜子、外墙积雪。
- **右键菜单**：在小人、区域、白板、会议室、你的办公室或空地上点右键，列出现在能做的事：在 Cindy 里打开、归到需求、只看他所在的项目、
  换形象、复制标题或会话链接、把区域移到最前面、叫人来开会。触屏上长按；键盘用菜单键或 Shift+F10，对选中的人。
  **双击**小人，直接在 Cindy 里打开他的对话。
- **只看**（右键菜单里，需求卡片的「⋯」里也有）：只看一个项目、一位伙伴和他派出的任务、一个需求或一个群聊，其余的人和工位变淡。
  顶栏的数字只算这些，点数字也只在这些人里跳。在等你的和出错的，标记照样清楚。按 Esc，或点顶栏的「只看 …」，就看回全部。
- **春节装饰**（可关，「更多」里只在这段日子出现）：春节前半个月挂上，元宵节过后收起。北墙挂红灯笼、玻璃上贴窗花（旧样式里沿墙挂一串灯笼），
  大门口贴春联、横批，倒贴福字（旧样式里每位伙伴的房门也贴），门边摆两盆年桔，圣诞树的位置换成一张摆着零食、橘子和红包的年货桌，
  每人一条红围巾，换了形象的也有。日期按一张核对过的春节日期表，到 2050 年。
- **跨年**（可关，「更多」里 12 月 25 日到 1 月 1 日才有这个开关）：12 月 25 日起白板开始倒计时，点白板能看到烟花秀的预告；
  年末最后 10 秒在办公室中间大字读秒，零点窗外放烟花，大家戴上派对帽；1 月 1 日门口挂新年横幅，晚上窗外还有烟花。
- **四季天气和月相**：春天窗外飘花瓣；夏天有些日子下一整天雨，雨夜偶尔打闪；秋天飘落叶，冬天下雪。夜里的月亮按真实月相
  有圆有缺。都按日期算，不联网。
- **今日小结**：你的办公室旁边立着一块小白板（窗口窄时和旧样式里在休息区），写着今天做完几个、出错几次。鼠标停在上面能看到谁最忙、谁等你最久；点它（或用 Tab 移到它）看明细：
  做完的、出错的、最忙的伙伴和项目、在等你的人，点名字就跳过去。从零点算起，数字都来自办公室本来就读到的状态。
- **白板便签**：点白板，给自己写一句提醒（最多 8 张，每张 80 个字）。做完打个勾，第二天自动撕掉；拖动可以换顺序。
  还有没做完的，白板角上就贴着黄色小便签。只存在这台电脑上，不会发给任何人，也不会拍进合影。
- **办公室样式**（顶栏「更多」里）：默认是开放式办公室，整层一个大开间。北墙整面是玻璃窗，窗外是 CBD 的玻璃写字楼，天色跟着时间变（冬天 12 月到 2 月窗外飘小雪，楼顶和街上积着雪）；
  伙伴们三人一张木桌，名字做成桌子正面的名牌，桌子两头放绿植，他们自己开的对话就坐在桌子前面（有人带了不止一个时，三人一桌坐一起，椅子下面的小牌子写着是谁派的）；休息区没有墙，各铺一张自己的地毯；项目坐三人连排的程序员工位，
  排成几列，各列的工位一排排对齐：任务多的项目先往右边空着的列铺开，放不下才往下排；只有一排工位的项目下面还能再放一个，和有两排的并排（窗口变窄时先收紧项目之间的空隙再换行，至少两列并排，伙伴的桌子也至少两张并排；很窄时整个办公室画小），
  工位尽头最多放一盆花草或一台饮水机，游戏机这些都在休息区。每个项目的工位铺一块淡淡的地毯，项目名字印在地毯左上角，不想看名字就在「更多」→「显示哪些」里关掉（鼠标停在哪个项目上，还是会写出它的名字）。
  鼠标停在工位上，或停在坐在工位上的人身上，这块地毯马上亮起一圈淡框。点一下换成每位伙伴一间房的旧样式，选过会记住。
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
  点队伍里的人打开他的详情。窗口窄时，最上面一排只有你的办公室和会议室。
- **拍合影**（顶栏「更多」里）：把整间办公室（窗口外的部分也拍上）拍成一张清晰的像素图，按两倍像素画，角上像胶片相机一样印日期，
  存进你的媒体库，记在插件名下。要存成文件：整页里点照片，在 Cindy 的看图窗口里点「另存为…」（也可以右键照片「下载到本地」或「复制图片」）；
  标题栏打开的办公室里点「另存为…」。照片里有任务名和伙伴的名字，发给别人前最好自己看一眼。独立预览里只显示，不存。
  拍的时候大家都会转过来看镜头；打开「显示名字」，每人身边多一个小名牌。
- **年度报告**（顶栏「更多」里）：九页像素小报：今年开了多少任务和对话、最忙的一天和一个月、最晚一次开工、聊得最长的对话、
  最常找的伙伴、项目和模型，最后一页是全员合影，可以存成一张图片。只用这台电脑上会话列表里的时间、数量和标题，不读对话内容，
  统计只放在内存里。
- **需求**（办公室左边缘的小把手，或者顶栏「更多」里）：写下要做的事，派出去：给一位伙伴、给群聊里的某位伙伴（插件不能在群里说话，由他以你的身份发到群里）、
  给一条已有的会话，或者在某个项目里新开一条。也可以把已经在做它的任务和会话归进来，不管在哪个项目、哪位伙伴那里、哪台电脑上：点卡片上的「添加会话」，
  或者在任何人的详情里点「归到需求…」，伙伴的群聊和频道对话也能一条条归。为它新开的会话会自动归进来。归进去的会话名字旁边有一枚这个颜色的小方片，
  鼠标停在其中一个上，这个需求的所有工位一起亮起这个颜色的框。
  卡片上写着派给了谁、对方看到没有、做完没有，还有每条会话现在怎样；没发出去的可以再发一次。
  里面的事都做完、又安静了两分钟，就进「待验收」，AI 交付时说的话也在卡片上。你点了「验收」才算完成，几秒内可以撤销；点「继续做」给上次那位补几句话，发出去就回到「进行中」。
  页面分三段，都能折叠：「待验收」「进行中」「已完成」。已完成的按验收时间排，最近的在前，写着什么时候验收、用了几天、几个会话，先列 5 个，可以再看更多；
  完成了的也能继续做。最多留最近验收的 50 个。
  小把手一直在，还没有需求时也在：灰色数字是进行中的，前面的小图标分出需求和群聊；橙色数字是等你验收的。鼠标移上去列出各个需求，待验收的排前面，停在某一行上，这个需求的工位一起亮。
  点把手或某一行，在办公室旁边打开侧栏，办公室照常走动：鼠标停在一张卡片上，它的工位一起亮；
  编辑、换颜色、直接完成和删除在卡片的「⋯」里。
  卡片上的会话点一下就地展开：做了多久、总结或最后一条回复；从群聊里派出来的，还有群里的原话。下面是三个去处：在 Cindy 里打开会话、
  去群聊里的那条消息、看它在办公室里的小人。小人的详情里也有群里的原话。
  点「展开」变成盖住办公室的整个窗口，从「更多」打开的也是它。在里面按 Cmd/Ctrl + F 可以搜。开启 Multica 后，把手、列表和侧栏里
  还有你的 Multica 任务。左边缘不想放需求，就在「更多」→「显示哪些」里关掉。只存在这台电脑上。
  伙伴在 Cindy 群聊里的对话，没归到需求的，自动按群归在一起：在群里干活的伙伴，名牌旁边有一枚紫色的两个小人（同时在几个群就带数字），
  鼠标停在群里任何一位伙伴身上，同群伙伴的座位一起亮紫框，卡片里写着群名和还有谁（你的其他伙伴写名字，别的人只给人数）。
  小把手的列表和侧栏里，这些群排在你写的需求后面，标着「来自群聊」；要改里面有谁，就把对话归到需求里。
  群里的事都做完后，它的卡片也进「待验收」；验收后放进「已完成」，伙伴名牌旁边的标记一起收掉，群里有新动静再自己回来。
  有出错或等你的会一直留在「进行中」，不想留就在卡片的「⋯」里点「直接完成」。在「已完成」里点它能看到里面的会话，会话都离开办公室以后（最多 7 天）就不再列出。
  伙伴从群里派出去的任务也算这个群的，不管坐在哪个项目；从群里派给已有任务的活、在群里直接交代 Cindy 做的任务也算：
  和群一起亮、一起列出来，牌子上也有那两个小人。
  有哪些群，是从伙伴在群里的对话认出来的；等 Cindy 允许插件读群聊以后，还会写出群里另外有几个人。
- **在对话里用需求**：干活的一方能查到要做什么，做完了来交付。这一轮末尾会有一张卡片问你：点「验收」才算完成（可以「撤销」），
  点「继续做」写一句话，就发回这条会话接着做。直接在对话里说一句「可以，标成完成」也行：插件会先在聊天记录里找到你这句话，
  agent 或别人说的都不算。在任何对话里也能让它记下一个需求、改内容，按链接把会话归进去，或者说说有哪些、到哪一步了。在群聊里只说派到这个群的需求。
- **整理布局**（顶栏「更多」里）：拖动伙伴和区域调整先后顺序，各在自己那一段里调，也能用键盘（Tab
  选中，方向键移动）。各区排好后位置就固定：后来出现的排在最后（放进还空着的第一个位置，没有就从下面新起一排），
  不会因为谁忙谁闲挪动。独立对话那一排和休息区不用拖，放在哪在「更多」里选。楼层仍按窗口宽度自动换行，窗口拉宽时并排多放几个，不会放大。
- 顶栏只有搜索和「更多」；其他的（形象库、隐藏安静的项目、提示音、需求、整理布局、拍合影、年度报告、办公室样式、办公室大小、显示哪些、休息区位置、独立对话保留多久、独立对话位置、
  圣诞装饰、跨年装饰、春节装饰、演示数据、演示时间、界面语言、更新了什么）都在「更多」里，每项写着现在的状态。「演示时间」只在演示数据里有，
  能把办公室的时钟拨到跨年、午饭、下午茶、四季、满月这些时刻，看到了日子或钟点才有的场景。
- 中英文切换：「更多」里的「界面语言」切换整个界面（演示数据也跟着换），没选过时跟随 Cindy 的语言，选过会记住。
- 更新提示：更新后第一次打开，「更多」下面弹一次小提示，说这一版改了什么，过一会自己收起，不再弹；「更多」→「更新了什么」里随时能看全。
  文字随插件一起装好，不联网。
- **标题栏图标**：除了左侧导航进的整页，Cindy 窗口右上角还有一个伙伴办公室图标，任何页面上都有（新建对话也一样），
  点一下就在右侧栏打开办公室。在这里点某个人，他的对话就在旁边打开。页签上已经写了名字，所以这里不再显示办公室自己的标题，
  计数和按钮排成一行。
- 任何尺寸都锐利（只用整数倍像素），从窄侧栏到全屏。办公室总是铺到窗口底部：东西少时多铺一段地板（两侧墙边每隔几行一盆高盆栽），下面不再空白。

## Multica 接入

**Multica 默认关闭。** 打开「更多 → 需求」，点「任务」，再点「启用 Multica」。需要一台装有 `multica` 程序并已登录的 Mac 或 Windows 电脑。Windows 没有系统沙箱，程序以你的账户权限运行，和在终端里一样；新建分支和工作树需要 [Git for Windows](https://gitforwindows.org)；扩展只支持 Mac。这个窗口来自独立的插件 [Multica 工作台](https://github.com/Jratil/cindy-multica-workbench/blob/main/README.zh-CN.md)，办公室里内置了它：任务和讨论、项目、智能体、自动化等看板内容，程序的全部命令，以及从任务新建 Cindy 会话（模型和权限选一次就记住）。能做什么、什么时候读取什么，见[它的使用说明](https://github.com/Jratil/cindy-multica-workbench/blob/main/docs/using.zh-CN.md)。

在办公室里：

- 它和「需求」共用一个窗口，可以在办公室旁边，也可以盖住办公室。收起的侧栏再打开时还是原来的样子；只要办公室页面还开着，关掉窗口也不会丢没写完的内容。
- 只打开办公室不会读取看板。鼠标移到左边缘的把手上时，如果列出的任务是 5 分钟以前读的，会重新读一次。
- 绑定会话后，列表有空间时会按本地别名自动加入「需求」。保留已有分组和已完成记录，移除卡片或解除绑定都不会删除会话。需求卡片会显示任务的外部编号，缺少时按当前连接补读一次，不读评论。点卡片上的任务编号可直达详情，返回时回到原来的卡片。
- 绑定的会话不会进入总结和办公室导出的内容。

在对话里可以请伙伴办公室查 Multica 任务或改任务。自己任务的状态、标签等直接改；以你的名义发文字、改别人的任务、会影响到别人的操作先问你，在窗口的「⋯ → 设置」里可以改。如果同时装了 Multica 工作台并启用了它的看板，绑定的会话、新会话的模型和权限、对话里什么时候问你，两边是同一份：在哪边改，另一边几秒内跟上。连接各用各的。

## 安装

1. 从 [Releases](../../releases) 下载 `office-buddies-<版本>.cindy`，用 Cindy 打开（或在 Cindy 的插件页安装）。
2. 从 Cindy 左侧导航打开「伙伴办公室」，或者点窗口右上角它的图标。页签可以拖到别的边或弹成独立窗口。

自己构建（Node 22+，没有依赖）：

```sh
npm run build   # 先按 multica.json 里的版本取来 Multica 工作台，再生成 plugin/（不带 src/ 里的注释，因为 Cindy 给标题栏页面的上限是 4 MB，见 scripts/lean.mjs）和 docs/design/office-preview.html
npm test        # 单元测试
```

然后用 Cindy 的插件工具安装 `plugin/` 目录；或者用浏览器打开 `docs/design/office-preview.html`
看演示数据下的办公室。看板的代码在[它自己的仓库](https://github.com/Jratil/cindy-multica-workbench)里改，`npm run multica -- --pin v0.2.0` 可以换成另一个版本。

## 权限

| 权限 | 用途 |
| --- | --- |
| `mainView`、`mcpApps`（一个 `window.titlebar` 按钮和它打开的视图） | 办公室显示在哪里：左侧导航进的整页（`main-view.html`），以及从窗口标题栏图标打开、在右侧栏里的页面（`app-view.html`，同一个办公室，运行在 Cindy 给插件页面的沙箱里）。只是显示的位置，本身不读任何数据；Cindy 会把它们列在插件详情里，加上时请你确认一次 |
| `tools`：`office_view`（只有标题栏页面能调用） | 这个页面怎么拿到办公室的数据、保存设置、形象和合影：和整页同一份快照、同样的打开、同一份存储、同一个媒体库，都经过插件的逻辑页。AI 看不到 |
| `agent.companions` | 伙伴名单、状态、工作阶段、待处理请求（标题，以及提问和工具确认的具体内容，只为在办公室里答复时用）、最后一条回复、头像；打开伙伴对话 |
| `agent.tasks` | 用于答复伙伴，以及确认投递 Multica 任务或派出需求之前，查询新任务能带哪些设置。 |
| `agent.targets` | 列出并核对本机目标。只有你核对并点了以后，才向新项目任务投递手写指令，模型和权限用你在窗口里选的。已有任务仅关联和打开。需求只在你点了以后，才发给你选的伙伴、会话或项目；之后问 Cindy 送到没有，说不准的，你再发之前先撤回。 |
| `agent.observe` | 按项目只读列任务，以及在项目子文件夹里干活的任务是什么状态；打开任务或会话；搜到的会话还能不能打开 |
| `agent.hostTools: ["history"]` | 只调用 `list_history_devices`、`list_sessions`、`get_task_digest`、`get_chat_history`、`search_chat_history`（代码里写死，都是只读）：从最近的会话推出项目、独立对话、其他电脑、任务状态和最后一句、任务是谁从哪个会话派的、专家（包括在伙伴的群聊和频道里叫来的）；伙伴的一段对话在哪个群里；你展开某一行或打开某个人的详情时，找群里的原话；你搜索时找会话里说过的话；派出需求后，在消息里找它的编号，看对方看到没有、为它开了哪些会话（消息里别的都不留）；打开会话总结后读要总结的会话 |
| `agent.hostTools: ["groups-read"]` | 只调用 `list_groups`、`get_group`（代码里写死，都是只读），而且只在 30 天内有伙伴在 Cindy 群聊里有过对话、或者办公室里有从群聊派出来的活时才用：你在哪些群聊里、每个群里有谁，只为看出你的哪几位伙伴在群里、另外还有几个人，好让这条对话跟着那个群。从不读、不搜、不发群消息，也不表态；只放在内存里，除了你派过需求的群会记下群名。不支持它的 Cindy 上什么都不读，有哪些群从伙伴自己在群里的对话认 |
| `agent.hostTools: ["storage"]` | 只调用 `storage_request`，而且只在你启用 Multica 时：把绑定的会话、新会话和对话的那几项选择、受保护的会话标识做成一份副本，交给你的 Multica 工作台插件，并收下它交来的副本，收下后就删掉。读不到其他插件的数据 |
| `cindy.text: ["oneshot"]` | 请 Cindy 的辅助模型（平时给任务起名的那个）写总结，只在你打开会话总结时用。插件详情里显示为「可向 Cindy 的快速通道提问并获得文字回答」 |
| `node`、`pick`、`confirm`、`multica_page`（只有页面能调用） | 仅页面入口可请求 Multica 操作。按需执行本机程序检查，由系统选择目录并弹窗确认。只有办公室页面能点选后直接发评论、改任务、关注、重跑或取消运行、新建任务、修改工作区的其他记录，读取 CLI 的帮助树，并一次运行一条扫描到的命令：只读命令直接运行，其他命令先在页面确认完整命令行，登录、配置、更新和守护进程命令不能运行。已启用的扩展所写的程序同样受限运行（只在 Mac 上），只能用它写明的地址和文件夹。不申请通用终端或完整宿主环境。需求只用到其中的 `confirm`：让为需求新开的会话用「完全访问」之前，Cindy 弹框确认一次。 |
| `showTaskPreferences: false` | Cindy 不再为插件新建的会话另外显示模型和权限。从 Multica 任务新建的会话，两项都在它的窗口里选，包括完全访问；会话总结跟随 Cindy 的辅助模型 |
| `tools`：`multica_read`（只读）、`multica_update` | 在对话里操作 Multica 用的两个工具，只在你开启 Multica 后可用。前一个通过当前连接查找、读取任务和看板数据，以及 CLI 的帮助；后一个按你的要求对一个任务做一项修改。改别人的任务、新建、指派、提及别人、启动或取消智能体、删除评论前都弹原生确认框，其余的按 Multica 窗口「设置」里选的询问；确认框写明会通知谁、会叫醒哪个智能体。两个工具都沿用对话的权限模式 |
| `fs` | 插件私有数据目录保存总结及 Multica 连接、绑定、保护标记和未决记录，按程序指纹缓存的 CLI 命令名和简介、每个程序你看过的命令，已确认的扩展文件、设置和你在任务上为扩展填的值，以及从任务新建会话用的模型和权限、对话里改任务时什么时候问你。 |
| `tools`：`requirement_read`（只读）、`requirement_update`（`approval: "auto"`） | 在对话里用需求的两个工具。前一个说有哪些需求、要做什么；后一个记下一个、改内容、把这条会话或你指定的会话归进去、交付、标成完成。只改插件存在这台电脑上的内容，什么都不发，所以不会每次弹框；标成完成要你点按钮，或者你在那条会话里亲口答应 |
| `sessionContext`、`card` | 只给上面两个工具用：是哪条会话在调用（Cindy 会一起给出它的文件夹，不用），以及对话里问你需求算不算完成的那张卡片 |
| `tools`：`look_template`「取模板图」（只读） | Cindy 的 agent 在对话里可以调用的工具：按你说的名字，在办公室里已有的伙伴、项目和区域中找到对象，画出它的模板图（自带的雨衣女孩，三视图或 28 个动作），存进你的媒体库，返回地址、提示词、下一步和形象库里已有形象的名字。沿用对话的权限模式 |
| `tools`：`check_look`「检查效果」（只读） | 第二个工具：收下 Cindy 画好的图（PNG、JPEG 或 WebP，只读像素），按「换形象」窗口一样的规则转换、检查，返回一张换上后的效果小图，你看了再说换不换。什么都不存。沿用对话的权限模式 |
| `tools`：`set_look`「换上形象」（`approval: "each-call"`） | 第三个工具，你同意以后才用：把 Cindy 画好的图（同样检查一遍）换到那位伙伴或那个区域身上，形象留在形象库里；带 `save_only` 时只存进形象库、谁也不换；也可以按名字换上形象库里已有的形象，带 `restore` 时取下形象；返回一张效果小预览图。不管对话是什么权限模式，每次都要你确认 |
| `cindy.media: ["deposit"]` | 把上面的模板图、预览图和你拍的合影存进你的媒体库，记在插件名下（插件详情里显示为可以把图片存进你的媒体库；Cindy 给每个插件的上限是 1 GB；卸下插件时一起清除） |

答复伙伴需要你点选。会话总结仅在开启时使用辅助模型。回复、标题、请求的具体内容、你搜的词和搜到的结果只在页面内存里。
总结（不是对话原文）以明文存在这台电脑上插件自己的数据目录里，保留 30 天，关掉会话总结后也在，可以在搜索窗口里全部删除。此外，插件在这台电脑上保存几个开关（演示数据、圣诞装饰、春节装饰、
隐藏安静的项目、提示音、会话总结（连同你写的规则和排除了哪些）、选过的办公室样式、大小、休息区位置、独立对话保留时长和位置、「显示哪些」里关掉的、需求页里折叠了哪几段、提示过更新的版本号、界面语言）、你排的伙伴和区域顺序（存成短哈希）、你写的需求（名字、颜色，每个需求里有哪些会话也存成短哈希；内容、派给了谁、对方交付的话，以明文存在插件自己的数据目录里）、你贴在白板上的便签（原文，最多 8 张）、每个任务是谁派的、从哪个会话派的（任务和会话编号的哈希短键，加伙伴编号，最多 500 条，30 天没出现就清掉；这样重开
办公室时「X派」牌子立刻就有），以及换形象转换出的小人，连同名字放在形象库里（小画面，不存原图），还有你在自己办公室里穿哪一个。在对话里画形象时，模板图（几 KB 到几十 KB）和效果小预览图会存进你的媒体库，
记在插件名下（同一位伙伴或同一个区域有了新预览，或者又检查了一次，旧的就释放）；你拍的每张合影（几百 KB）也存在那里。卸下插件时一起清除。详见 [SECURITY.md](SECURITY.md)。

## 已知限制

- 任务和会话没有「已读」状态，所以做完后 30 分钟内显示 ✓。
- 专家（子 agent）是根据父任务的工具调用推断的（在 Claude Code 上验证过）。
- 项目从最近 7 天的会话里推出来（最多 60 个）；隐藏、归档的会话和 SSH 远程任务看不到。
- Cindy 只告诉插件任务在哪个文件夹里干活，不说它属于哪个项目：挂在某个项目下、却在项目文件夹外面干活的任务，按它所在的文件夹显示。
- 每个区最多 12 张工位。没排上工位的较早的任务和会话，在名字后面的「+N」里列出来；顶栏的数字不算它们。
- 群聊：Cindy 不告诉插件伙伴的某段对话在哪个群里。伙伴只在一个群里，或者对话标题里有群名（Cindy 起的标题里就有）时能对上；对不上时，这段对话算在这位伙伴所在的每个群里。Cindy 还不给插件群列表时，后来改过名的群可能按新旧两个名字各显示一次。
  插件都打不开 Cindy 的群聊页面，只能打开会话。所以「去群聊」去的是离那条消息最近的地方：群里直接交代的任务，就停在那条消息上（点它上方的「来自群…」能进群聊）；
  伙伴在群里接的活，就打开他在群里的会话，停在他对那条消息的回复。
- 任务是谁派的，看的是它的第一条消息；后来谁又给它派了活，看的是它最近的几条：每十秒查几个，所以新派的可能要等一分钟才显示。
  你自己又在那个任务里说过话以后，最多再算那位派的 6 小时，之后回到最初派它的人。Cindy 当时没有记下来的，就不显示是谁派的。
- 整间办公室画在一张画布上；特别大的办公室会自动降低清晰度来省内存。
- 暂时没有手机版。
- 在办公室里答复：Cindy 不说伙伴的请求在哪段对话里，所以伙伴派出去的任务按标题认出自己的请求；任务自己的摘要还没写出请求时（工具确认在摘要里没有标题），
  它的侧栏列出这位伙伴的请求，并写明是伙伴那边的。伙伴的两个任务（或伙伴自己）问的一样时，办公室分不清是谁的：任务的侧栏只能去 Cindy 里答复，
  伙伴的侧栏写明可能来自哪些任务。要自己写答案的提问、计划审阅和 Cindy 确认框里显示不全的步骤要去 Cindy 里处理。
- 搜索：这台电脑上，有这些词的会话都能找到。其他电脑上 Cindy 只给出全部会话里最相关的约 50 条消息，词太常见时可能少几个会话，多打一个词就好。
  其他电脑上的消息要那台电脑开着、连着才搜得到，那边特别长的消息只显示结尾一段。整页还没法让 Cindy 定位到某条消息，所以打开的是会话；右侧栏里的办公室能直接跳到消息。
- 会话总结只写这台电脑上的会话，不写定时任务和伙伴例行事务开的；要在 Cindy 的设置里选好辅助模型才能写。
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
