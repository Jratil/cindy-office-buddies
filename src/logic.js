// The logic page (main.js): reads the buddies, the project tasks and the other sessions through Cindy's APIs and sends
// the office's pages snapshots of them, over a channel or through the office_view tool (host/viewtool.js). A buddy's
// answer is sent only on a click, and so is a requirement handed out (requirements/handout.js), the one thing written to a
// conversation. Never stored: replies, what a request asks, what is searched and found, group chats.
// Only with the summaries on (summaries/summaries.js) does Cindy's auxiliary model read conversations. The board (multica/)
// has a channel, a store and approvals of its own; nothing that polls here runs its CLI.
/* global cindy */

import { truncateText, baseName, hashStr, isObj, coded, jsonBytes } from './shared/util.js';
import {
  sessionsQuery,
  sessionRows,
  deriveProjectRoots,
  digestToSession,
  originFromHistory,
  phaseForTool,
  SessionTracker,
  SpecialistTracker,
  STANDALONE_KINDS,
  chatOf,
  teamRole,
  sessionGone,
  isLocal,
} from './host/sessions.js';
import { originKey } from './host/origins.js';
import { ROOM_ROWS, Senders } from './host/senders.js';
import { askedOf } from './host/asked.js';
import { sessionUrl } from './host/opening.js';
import { HANDED_BUDGET, HANDED_ROWS, HANDED_SINCE_MS, HandedWork, groupMessage, handedIn } from './host/handed.js';
import { projectRootOf, foldersUp, ProjectFolders } from './host/folders.js';
import { readKv, updateKv, pageLocks } from './host/kvstore.js';
import { linkedRequirements, pieceOf, reqAssignable, reqMemberKey } from './requirements/requirements.js';
import { REQ_FILE, ReqBook, tellItem } from './requirements/book.js';
import { Joined } from './requirements/joined.js';
import { Handouts, routeOf, startWith } from './requirements/handout.js';
import { REQ_TOOLS, runReqClick, runReqTool, takeSession } from './requirements/reqtools.js';
import { buildModel, standaloneKeepMs, companionOfWorkspace } from './office/model.js';
import { saveLook, keepLook, looksFromStore } from './looks/customstore.js';
import { toBase64 } from './shared/png.js';
import { runLookTool, TOOL_NAMES } from './looks/looktools.js';
import { VIEW_TOOL, CURSOR_MAX, REQ_OPS, runViewTool, ViewLocks, askedArgs, photoArgs, reqArgs, searchArgs, isId } from './host/viewtool.js';
import { requestDetail, answerTarget, checkAnswer } from './office/answers.js';
import { justMade } from './office/newcomers.js';
import { SOUND_KINDS, SoundGate } from './office/sounds.js';
import { HistoryScan, historyRecord, opensBy, deskCounts, yearReport } from './host/stats.js';
import { GROUP_MAX, searchSince, cleanQuery, queryTerms, matchRanges, messageText, messageRow, searchBuddies, searchSessions, searchSummaries, sessionKey } from './search/search.js';
import { POOL, chatHits, oneHit, poolFull } from './search/chatsearch.js';
import { Summaries, summaryMode } from './summaries/summaries.js';
import { BOARD_READ, BOARD_WRITE, MULTICA_TOOL, MulticaRouter, MulticaService, runBoardTool } from './multica/logic.js';
import { summaryRules, summaryExcept, exceptKeys } from './summaries/sumsettings.js';
import { GROUPS_MAX, groupFromDetail, validateGroups, withAsked, laneTitle } from './requirements/groups.js';

const LOGIC_CHANNEL = 'office-buddies-v1';

/** The only host tools the plugin may call, all read-only (SECURITY.md): anything else is refused before it reaches the host. */
export const HOST_TOOLS = Object.freeze(['list_history_devices', 'list_sessions', 'get_task_digest', 'get_chat_history', 'search_chat_history', 'list_groups', 'get_group']);
const HOST_TOOL_SET = new Set(HOST_TOOLS);
/** Counted apart from the history tools in timed(): one of them answering first must not end the history's first wait. */
const GROUP_TOOLS = new Set(['list_groups', 'get_group']);
const notAllowed = (tool) => Promise.reject(Object.assign(new Error(`TOOL_NOT_ALLOWED: ${String(tool).slice(0, 40)}`), { code: 'TOOL_NOT_ALLOWED' }));
const MAX_VIEWS = 32;
const TASK_POLL_MS = 3000;
const SESSION_POLL_MS = 10000;
const SHARED_POLL_MS = 5000; // what the other plugin with the board changed
const REMOTE_TICK_MS = 5000;
const DISCOVERY_MS = 5 * 60000;
const DISCOVERY_RETRY_MS = [5000, 10000, 20000, 40000, 80000, 120000];
const HIDDEN_FACTOR = 5;
const VIEW_TTL_MS = 16000; // a visible view says hello every 5 s
const HIDDEN_VIEW_TTL_MS = 150000; // a hidden page may only get a timer about once a minute
const SAME_AGAIN_MS = 15000; // a snapshot like the last one is sent again only this long after it (times HIDDEN_FACTOR while hidden)
const CALL_TIMEOUT_MS = 20000;
const REMOTE_TIMEOUT_MS = 10000;
const REPLY_CHARS = 600;
const DIGEST_BUDGET = 5;
const ORIGIN_BUDGET = 4; // "who sent this task" lookups per round (one first user message each)
const REMOTE_ORIGIN_BUDGET = 1; // the same for what is on other computers
const REQ_BUDGET = 2; // of ORIGIN_BUDGET, those that look whether what was handed out was read; what is left at the end is for what came of it
const ORIGIN_SAVE_MS = 30000; // new answers are written to /kv at most this often (and on stop)
const SPECIALIST_BUDGET = 2;
const SPECIALIST_ROWS = 40;
const TASK_DETAIL_BUDGET = 3;
// A task at work: its digest (for the host's idle_minutes) again after this long, while it looks quiet.
const RUNNING_DETAIL_MS = 5 * 60000;
const REQUEST_DETAIL_BUDGET = 4; // what a buddy's waiting request asks: read once per request, a few per round
const REQUEST_DETAIL_RETRY_MS = 30000;
const TASKS_PER_CYCLE = 6;
const QUIET_PROJECT_MS = 20000; // something happened in the last 6 hours
const IDLE_PROJECT_MS = 2 * 60000; // in the last day
const EMPTY_PROJECT_MS = 5 * 60000; // only empty desks: new activity wakes it up early (see below)
const PROJECT_WINDOW_MS = 7 * 24 * 3600 * 1000; // projects with a session active this recently
const MAX_PROJECTS = 60;
const DISCOVERY_PAGES = 20; // list_sessions pages early at about 64 KiB, so follow the cursor
const PROJECT_RETRY_MS = [6000, 12000, 24000, 48000, 96000, 120000];
const NOT_PROJECT_RETRY_MS = 10 * 60000;
const PIECES_MS = 5 * 60000; // between two looks whether a group chat's piece is called something that nobody has noted yet
const RECENT_TASK_MS = 6 * 3600 * 1000;
const DAY_TASK_MS = 24 * 3600 * 1000;
const DEVICES_MS = 60000;
const REMOTE_SESSIONS_MS = 30000;
const REMOTE_SESSIONS_LIMIT = 30;
const REMOTE_DIGEST_MIN_MS = 15000;
const REMOTE_DIGEST_BUDGET = 2;
const REMOTE_RETRY_MS = [30000, 60000, 120000, 240000, 300000];
/** How many times a report's titled sessions are looked at again when one was gone (checkReport). */
const CHECK_ROUNDS = 5;
// Searching in what was said: Cindy goes through a computer's whole history, here in a second or a few, elsewhere over
// the network.
const SEARCH_MS = 20000; // a search answers within this: the page waits 25 s (host/apphost.js SEARCH_TIMEOUT_MS)
const SEARCH_LOCAL_MS = 15000; // one call for this computer
const SEARCH_REMOTE_MS = 8000; // …for another, which everybody's hits wait for
const SEARCH_CHECK_MS = 4000; // asking which of the conversations found can be opened (openable)…
const OPENABLE_KEEP_MS = 5 * 60000; // …and not again this long: the next words typed find much the same ones
const OPENABLE_KEPT = 500;
const SEARCH_DEVICES_MS = 3000; // finding out which other computers there are, when nobody has yet
const SEARCH_HOLD_MS = 1000; // an overtaken search keeps its computer's line this much longer at most
const SEARCH_REST_MS = 30000; // a computer that did not answer a search is left out of the next ones this long
const SEARCH_OTHERS = 8; // other computers searched at once
// Cindy hands over fewer hits than asked for when the messages are long (64 KiB), and some are left out
// here: a page with fewer rows than this is filled up with another call, if it was not slow so far.
const SEARCH_ENOUGH = GROUP_MAX.messages / 2;
const SEARCH_FILL_MS = 3000;
const SEARCH_ROUNDS = 4; // at most this many calls to one computer for one page
// A word in so many messages that Cindy may be holding some back (search/chatsearch.js): this computer's conversations
// are then gone through so many at a time, the latest first, until it is known of each whether it has the word.
const SEARCH_CHATS = 8;
const SEARCH_CHAT_ROUNDS = 24; // at most for one page, within SEARCH_FILL_MS
const CHATS_RE = /^chats:(\d*):((?:[0-9a-z]{5})*)(!?)$/; // where that is: before which moment, which of these are done with, and whether (!) the others are asked about one by one
const SEARCH_ROLES = Object.freeze(['user', 'assistant']);
const ANSWER_BYTES = 48 * 1024; // one answer, as JSON: rows are left out (or for the next page) past this…
const ANSWER_SPARE = 12000; // …with this much of it for what is no row (the cursor, the query, the names)
const SEEN_MARKS = GROUP_MAX.messages * 2; // rows shown that a cursor remembers of one computer: its page now and the one before
const MARK_CHARS = 5;
const LINK_ROLES = Object.freeze(['user', 'assistant', 'ask_user', 'plan_review']);
const LINK_MS = 12000; // a link is found within this: the page waits 15 s
const LINK_PAGES = 4; // pages of one millisecond's messages looked through for the one to link to
const LINKS_KEPT = 20;
/** The summaries (summaries/summaries.js), in the plugin's own data folder: Cindy deletes it when the plugin is removed. */
const SUMMARY_FILE = 'summaries.json';
const SUMMARY_LIST_MS = 2000; // the list of conversations they are made from is put together at most this often
/** A device id Cindy takes to open a conversation on another computer (observe.openSession). */
const DEVICE_RE = /^[\w.-]{1,256}$/;
/** A conversation that is no project's has a folder named by the day and its id, a group chat one named by a hash: no names to show. */
const OWN_FOLDER_RE = /[\\/](?:\d{4}-\d{2}-\d{2}|chat-workspaces)[\\/][^\\/]+$/;
const REMOTE_DOWN = new Set(['REMOTE_UNAVAILABLE', 'REMOTE_DEVICE_OFFLINE', 'REMOTE_DISABLED', 'TIMEOUT']);
// The owner's group chats (GroupChats).
const GROUPS_CHECK_MS = 30 * 60000; // whether this Cindy gives the plugin its groups: asked again this often while it does not
const GROUPS_LIST_MS = 10 * 60000; // the list of groups read again
const GROUPS_SOON_MS = 2 * 60000; // a read brought forward (a buddy at work in a group not read) at the soonest this long after the last
const GROUPS_MORE_MS = 15000; // the groups a read left over, read this soon after
const GROUP_KEEP_MS = 30 * 60000; // who is in a group: read again after this long
const GROUP_READS = 8; // get_group calls in one read
const GROUP_RETRY_MS = 2 * 60000; // a group whose members could not be read: not asked about again before this
const GROUPS_SIGNED_OUT_MS = 5 * 60000; // CHAT_UNAVAILABLE: Cindy not signed in, or its group chats not ready
const GROUPS_RETRY_MS = [60000, 120000, 240000, 480000, 600000]; // any other failure, one after another
// Answers that say this Cindy does not give the plugin its group chats (now): only capabilities() is asked, every GROUPS_CHECK_MS.
const GROUPS_OFF = new Set(['PERMISSION_DENIED', 'UNSUPPORTED_CAPABILITY', 'METHOD_NOT_FOUND', 'UNKNOWN_TOOL', 'TOOL_NOT_ALLOWED']);
// Answers of get_group that are about all the groups, not the one asked about: the read stops there.
const GROUPS_STOP = new Set([...GROUPS_OFF, 'CHAT_UNAVAILABLE', 'HOST_NOT_READY', 'TIMEOUT']);

const backoff = (table, n) => table[Math.min(table.length - 1, Math.max(0, n - 1))];
/** What stands for a project's folder in what the pages get and in /kv: never the path. */
const folderKey = (folder) => hashStr(folder).toString(36);
/** A folder to ask Cindy about: 'unknown', then 'ok' (a project), 'notProject' or 'error'. `since`: office/newcomers.js. */
const newProject = (folder, since) => ({ path: folder, name: baseName(folder), state: 'unknown', tasks: [], at: 0, nextAt: 0, fails: 0, ...(since ? { since } : {}) });

export function errorCode(e) {
  if (!e) return 'UNKNOWN';
  if (typeof e === 'string') return (e.match(/\b[A-Z][A-Z_]{4,}\b/) || ['UNKNOWN'])[0];
  if (typeof e.code === 'string' && e.code) return e.code;
  if (typeof e.errorCode === 'string' && e.errorCode) return e.errorCode;
  const m = String(e.message || '').match(/\b[A-Z][A-Z_]{4,}\b/);
  return m ? m[0] : 'UNKNOWN';
}

function stateFor(code) {
  if (code === 'PERMISSION_DENIED') return 'denied';
  if (code === 'UNSUPPORTED_CAPABILITY' || code === 'METHOD_NOT_FOUND') return 'unsupported';
  return 'error';
}

/** Parse a raw MCP tool result from cindy.host.call; throws with .code on tool errors. */
export function parseToolResult(res) {
  if (!res || typeof res !== 'object') throw coded('EMPTY_RESULT');
  const item = Array.isArray(res.content) ? res.content.find((c) => c && c.type === 'text') : null;
  const text = item ? item.text : null;
  let data = null;
  if (typeof text === 'string') {
    try {
      data = JSON.parse(text);
    } catch (_) {
      data = null;
    }
  }
  if (res.isError || !data || data.ok === false) {
    throw coded(String((data && (data.errorCode || data.code)) || errorCode(text || '')));
  }
  return data;
}

/** One-at-a-time queue so host calls never pile up (a slow call does not block the next poll). */
export class CallQueue {
  constructor() {
    this.tail = Promise.resolve();
  }
  run(fn) {
    const next = this.tail.then(fn, fn);
    this.tail = next.catch(() => {});
    return next;
  }
}

/** Reject with code TIMEOUT when `p` takes longer than `ms`. The host call itself keeps going. */
function withTimeout(p, ms, setT, clearT) {
  let handle = null;
  const timer = new Promise((_, reject) => {
    handle = setT(() => reject(coded('TIMEOUT')), ms);
  });
  return Promise.race([p, timer]).finally(() => clearT(handle));
}

// ── Searching: a search's answer read, and its cursor ──

/** What went wrong with a search or a link, in the few words the pages know. */
function searchError(e) {
  const code = errorCode(e);
  if (code === 'PERMISSION_DENIED' || code === 'HISTORY_SCOPE_DENIED') return 'PERMISSION_DENIED';
  if (stateFor(code) === 'unsupported' || code === 'REMOTE_UNSUPPORTED') return 'UNSUPPORTED';
  if (code === 'REMOTE_TIMEOUT') return 'TIMEOUT';
  return code === 'HOST_NOT_READY' || code === 'TIMEOUT' || code === 'INVALID_ARGS' ? code : 'FAILED';
}

/** A session's id on its own computer: another computer's come as `deviceId::id`. */
const ownId = (id, deviceId) => (deviceId && id.startsWith(`${deviceId}::`) ? id.slice(deviceId.length + 2) : id);

/**
 * One computer's part of a search_chat_history answer. Another computer's is a group of its own, which says itself when it
 * could not be asked (the answer is ok all the same). Throws when there is none.
 */
function searchPage(data, deviceId) {
  const page = deviceId && Array.isArray(data.groups) ? data.groups.find((g) => isObj(g) && g.deviceId === deviceId) : data;
  if (!page || page.ok === false || !Array.isArray(page.hits)) throw coded((page && page.errorCode) || 'REMOTE_UNAVAILABLE');
  return page;
}

/**
 * A message the search hit, or null for one with no words to show. The hit's `snippet` is cut out of the stored JSON, so it
 * is never used. `key`: its session's id as the answer has it.
 */
function foundMessage(h, deviceId) {
  if (!isObj(h) || typeof h.messageId !== 'string' || !h.messageId || h.messageId.length > 200 || typeof h.sessionId !== 'string') return null;
  const own = (Array.isArray(h.context) ? h.context : []).find((c) => isObj(c) && (c.isHit || c.id === h.messageId));
  const text = own ? messageText(own.content).trim() : '';
  const at = Date.parse(h.createdAt);
  const sessionId = ownId(h.sessionId, deviceId);
  if (!text || !Number.isFinite(at) || !sessionId || sessionId.length > 200 || !LINK_ROLES.includes(h.role)) return null;
  return { id: h.messageId, sessionId, key: h.sessionId, role: h.role, at, score: Number.isFinite(h.score) ? h.score : 0, text };
}

/** The link to the auxiliary models in Cindy's settings, or ''. It needs this computer's id, which is in Cindy's links to the conversations here. */
function modelLinkIn(rows) {
  for (const r of rows) {
    const m = /^cindy:\/\/session\/[^?#\s]+\?(?:[^#\s]*&)?device=([A-Za-z0-9_-]{1,128})(?:&|$)/.exec(String(r.sessionUrl));
    if (m) return `cindy://settings-link/model-groups?device=${m[1]}&section=auxiliaryModels`;
  }
  return '';
}

/** Best first, then the newest (Cindy scores by rank, so the first of two computers are as good as each other). */
const betterHit = (a, b) => b.score - a.score || b.at - a.at;

/** A few characters that stand for an id in a cursor: enough to tell apart the rows of a page or two. */
const markOf = (id) => hashStr(id).toString(36).padStart(MARK_CHARS, '0').slice(-MARK_CHARS);
const marksIn = (marks) => new Set(marks.match(new RegExp(`.{${MARK_CHARS}}`, 'g')) || []);
const isMarks = (v) => typeof v === 'string' && v.length <= 1000 && v.length % MARK_CHARS === 0 && /^[0-9a-z]*$/.test(v);

/**
 * The cursor that carries on a search after a page: for every computer with more to show, Cindy's cursor of the page it is
 * at and marks of the rows shown lately. That page is asked for again without those rows, so a hit fetched but not shown is
 * neither lost nor shown twice. `off`: marks of the computers that were not searched. Null when no computer has more.
 */
function pageCursor(query, parts, off) {
  const more = parts.filter((p) => !p.failed && (p.hits.length || p.next)).map((p) => [p.id, p.hits.length ? p.at : p.next, p.seen]);
  const text = () => JSON.stringify({ v: 1, q: hashStr(query), p: more, off });
  // (Only a guard: nobody has so many computers.)
  while (more.length && text().length > CURSOR_MAX) more.pop();
  return more.length ? text() : null;
}

/** A cursor of pageCursor() for this very search: { parts: [{ id, at, seen }], off }, or null. */
function readCursor(text, query) {
  let c = null;
  try {
    c = JSON.parse(text);
  } catch (_) { /* below */ }
  if (!isObj(c) || c.v !== 1 || c.q !== hashStr(query) || !isMarks(c.off)) return null;
  if (!Array.isArray(c.p) || !c.p.length || c.p.length > SEARCH_OTHERS + 1) return null;
  const parts = [];
  for (const p of c.p) {
    if (!Array.isArray(p) || typeof p[0] !== 'string' || (p[0] && !DEVICE_RE.test(p[0])) || typeof p[1] !== 'string' || !isMarks(p[2])) return null;
    if (parts.some((q) => q.id === p[0])) return null;
    parts.push({ id: p[0], at: p[1], seen: p[2] });
  }
  return { parts, off: c.off };
}

/** What a snapshot says, to tell whether the next one says anything new: all of it but when it was made. */
const newsOf = (snapshot) => JSON.stringify({ ...snapshot, observedAt: 0, companions: { ...snapshot.companions, observedAt: 0 } });

/** A row's target with a message (search/search.js), checked: { sessionId, deviceId, id, role, at }, or null. */
function linkTarget(target) {
  const id = (v) => typeof v === 'string' && v.length > 0 && v.length <= 200;
  if (!isObj(target) || target.kind !== 'session' || !id(target.sessionId) || target.sessionId.includes('::') || !isObj(target.message)) return null;
  const here = target.deviceId === undefined || target.deviceId === 'local';
  if (!here && !(typeof target.deviceId === 'string' && DEVICE_RE.test(target.deviceId))) return null;
  const m = target.message;
  // A real time: a whole number of ms that toISOString() and Cindy both take.
  if (!id(m.id) || !LINK_ROLES.includes(m.role) || !Number.isSafeInteger(m.at) || m.at <= 0 || m.at > 253402300799998) return null;
  return { sessionId: target.sessionId, deviceId: here ? '' : target.deviceId, id: m.id, role: m.role, at: m.at };
}

/** What a kept picture is, by its file name: the year in review (report/report.js reportFileName) or the group photo. */
export function depositLabel(fileName) {
  return /^(办公室年度报告|office-year)-\d{4}\.png$/.test(String(fileName)) ? 'year in review' : 'group photo';
}

/** A picture's pixels, decoded by the browser (only called after its bytes were checked). */
async function decodePicture(bytes) {
  const bmp = await createImageBitmap(new Blob([bytes]));
  try {
    const g = new OffscreenCanvas(bmp.width, bmp.height).getContext('2d');
    g.drawImage(bmp, 0, 0);
    const d = g.getImageData(0, 0, bmp.width, bmp.height);
    return { width: d.width, height: d.height, data: d.data };
  } finally {
    bmp.close();
  }
}

// ── Group chats (requirements/groups.js) ──

/** The groups of a list_groups answer the owner is in, the most recently active first. Throws for an answer with no list. */
function listedGroups(data) {
  if (!isObj(data) || !Array.isArray(data.groups)) throw coded('EMPTY_RESULT');
  const out = [];
  const seen = new Set();
  for (const g of data.groups) {
    if (!isObj(g) || typeof g.group_id !== 'string' || !g.group_id || g.group_id.length > 200 || seen.has(g.group_id)) continue;
    if (g.archived === true || g.hidden === true) continue;
    seen.add(g.group_id);
    const at = typeof g.updated_at === 'number' ? g.updated_at : Date.parse(typeof g.updated_at === 'string' ? g.updated_at : '');
    out.push({ id: g.group_id, at: Number.isFinite(at) ? at : 0 });
  }
  return out.sort((a, b) => b.at - a.at).slice(0, GROUPS_MAX);
}

/**
 * The owner's group chats, read only while one of the buddies has a conversation in one (a group lane: host/sessions.js), or
 * something on the floor was sent from one.
 * Whether this Cindy gives the plugin its groups-read tools, cindy.host.capabilities() says: until it does, nothing is
 * called, and the groups are those the buddies' chats are named after. A read is one list_groups, then get_group for the
 * groups whose members are not known or were read a while ago; no message of a group is ever read. What is read stays in
 * memory, and goes once Cindy says the plugin may not have it.
 *
 * deps: readable() → whether groups-read is there now; named() → the groups by the chats' titles (host/senders.js); call(tool,
 * args); now(); run() → the run of the office going on, -1 when none (a call answered after it ended is dropped); changed().
 */
class GroupChats {
  constructor(deps) {
    this.deps = deps;
    this.avail = null; // whether groups-read is there: null until asked in this run
    this.checkAt = 0; // while it is not: when to ask again
    this.state = 'unknown'; // 'unknown' (nothing read yet), 'ok' (read), 'unavailable' (Cindy signed out, nothing read before)
    this.items = []; // the groups with one of the owner's buddies in them, as the pages get them, the most recently active first
    this.read = new Map(); // group id → { at, item, retryAt }: get_group's answer as groupFromDetail takes it (null: none of the buddies in it; at 0: never read)
    this.nextAt = 0; // the next read, at the latest
    this.soonAt = 0; // the soonest a buddy at work in a group not read brings it forward
    this.sought = new Set(); // such buddies already looked for: in none of the groups when the last read was through
    this.fails = 0;
    this.busy = false;
  }

  /** A new run of the office: whether groups-read is there is asked again when first needed. */
  newRun() {
    this.avail = null;
  }

  /** The snapshot's part (requirements/groups.js validateGroups): groups only while a buddy has a conversation in one, or something was sent from one. */
  part(needed) {
    if (!needed) return { state: 'unknown', items: [] };
    if (this.avail === false) return { state: 'ok', items: this.deps.named() };
    return { state: this.state, items: this.state === 'ok' ? this.items.map((g) => ({ ...g, bots: g.bots.slice() })) : [] };
  }

  /** What is due for the buddies at work in a group now (`lanes`): whether groups-read is there, then a read when it is time. */
  async tick(lanes) {
    if (!lanes.size || this.busy) return;
    const run = this.deps.run();
    if (run < 0) return;
    const check = this.avail === null || (this.avail === false && this.deps.now() >= this.checkAt);
    if (!check && !(this.avail && this.due(lanes, this.deps.now()))) return;
    this.busy = true;
    try {
      if (check) {
        let ok = false;
        try {
          ok = (await this.deps.readable()) === true;
        } catch (_) { /* taken as not there */ }
        if (this.deps.run() !== run) return;
        this.avail = ok;
        if (!ok) {
          this.forget();
          this.checkAt = this.deps.now() + GROUPS_CHECK_MS;
          return;
        }
        if (!this.due(lanes, this.deps.now())) return;
      }
      await this.refresh(lanes, run);
    } finally {
      this.busy = false;
      this.deps.changed();
    }
  }

  /** A read is due when it is time, or brought forward by a buddy at work in a group not read yet, once for that buddy. */
  due(lanes, now) {
    if (now >= this.nextAt) return true;
    if (now < this.soonAt) return false;
    const bots = new Set(this.items.flatMap((g) => g.bots));
    for (const b of lanes) if (!bots.has(b) && !this.sought.has(b)) return true;
    return false;
  }

  /** The listed groups whose members to read now, those never read first (a group just made). */
  wanted(listed) {
    const now = this.deps.now();
    const due = listed.filter((g) => {
      const r = this.read.get(g.id);
      return !r || (now >= (r.retryAt || 0) && now - r.at >= GROUP_KEEP_MS);
    });
    const never = (g) => !(this.read.get(g.id) || {}).at;
    return due.filter(never).concat(due.filter((g) => !never(g)));
  }

  /**
   * One read. A get_group that fails for its own group leaves that group as it was; one whose answer is about all of them
   * (GROUPS_STOP) ends the read.
   */
  async refresh(lanes, run) {
    const live = () => this.deps.run() === run;
    const start = this.deps.now();
    let listed = null;
    let code = '';
    try {
      listed = listedGroups(await this.deps.call('list_groups', {}));
      if (!live()) return;
      const ids = new Set(listed.map((g) => g.id));
      for (const id of [...this.read.keys()]) if (!ids.has(id)) this.read.delete(id);
      for (const g of this.wanted(listed).slice(0, GROUP_READS)) {
        try {
          const d = await this.deps.call('get_group', { group_id: g.id });
          if (!live()) return;
          this.read.set(g.id, { at: this.deps.now(), item: groupFromDetail(d) });
        } catch (e) {
          if (!live()) return;
          if (GROUPS_STOP.has(errorCode(e))) throw e;
          const had = this.read.get(g.id);
          this.read.set(g.id, { at: had ? had.at : 0, item: had ? had.item : null, retryAt: this.deps.now() + GROUP_RETRY_MS });
        }
      }
    } catch (e) {
      if (!live()) return;
      code = errorCode(e);
    }
    if (listed) {
      this.items = listed.map((g) => this.read.get(g.id)).filter((r) => r && r.item).map((r) => r.item);
      this.state = 'ok';
    }
    if (code) {
      this.failed(code);
      return;
    }
    this.fails = 0;
    const more = this.wanted(listed).length > 0;
    this.nextAt = this.deps.now() + (more ? GROUPS_MORE_MS : GROUPS_LIST_MS);
    this.soonAt = start + GROUPS_SOON_MS;
    if (!more) {
      const bots = new Set(this.items.flatMap((g) => g.bots));
      this.sought = new Set([...lanes].filter((b) => !bots.has(b)));
    }
  }

  /**
   * Not given to the plugin: all is forgotten, and only capabilities() is asked again. Cindy signed out, or anything else: what
   * was read stays, and the next read waits.
   */
  failed(code) {
    const now = this.deps.now();
    if (GROUPS_OFF.has(code)) {
      this.forget();
      this.avail = false;
      this.checkAt = now + GROUPS_CHECK_MS;
      return;
    }
    let wait;
    if (code === 'CHAT_UNAVAILABLE') {
      if (!(this.state === 'ok' && this.items.length)) this.state = 'unavailable';
      wait = GROUPS_SIGNED_OUT_MS;
    } else {
      this.fails++;
      wait = backoff(GROUPS_RETRY_MS, this.fails);
    }
    this.nextAt = this.soonAt = now + wait;
  }

  /** Once Cindy no longer gives the plugin its group chats, none of it is kept. */
  forget() {
    this.read.clear();
    this.items = [];
    this.state = 'unknown';
    this.sought = new Set();
    this.nextAt = this.soonAt = 0;
    this.fails = 0;
  }
}

export class LogicPage {
  constructor(host, channel, opts = {}) {
    this.host = host;
    this.ch = channel;
    this.now = opts.now || (() => Date.now());
    this.setTimeout = opts.setTimeout || ((f, ms) => setTimeout(f, ms));
    this.clearTimeout = opts.clearTimeout || ((h) => clearTimeout(h));
    this.views = new Map();
    this.mcRev = 0;
    this.boardRevision = 0;
    this.mcSource = '';
    this.mcPrivacyRev = 0;
    this.mcRequirementsRev = 0;
    this.mcLinksRev = 0; // links or choices of the board came from the plugin that has only the board
    this.multica = new MulticaService({
      host, now: this.now, plugin: { zh: '伙伴办公室', en: 'Office Buddies', summaries: true },
      protect: (id, project) => this._mcDesk(id, project),
      invalidate: () => this._mcPrivacyChanged(),
      projectLinks: data => this._mcProjectLinks(data),
      share: { self: 'office-buddies', heard: () => {
        this.mcLinksRev++;
        this.broadcastSoon();
      } },
    });
    this.mcRouter = new MulticaRouter(this.multica, (id) => {
      const view = this.views.get(id);
      return view && this.now() - view.lastSeen <= (view.visible ? VIEW_TTL_MS : HIDDEN_VIEW_TTL_MS);
    }, opts.multicaChannel, (id) => {
      this.mcSource = id;
      this.mcRev++;
      this.broadcastSoon();
    });
    this.companions = { state: 'loading', items: [] };
    this.replies = new Map();
    this.avatars = new Map(); // buddy id → { src, fallback }, or null
    this.run = Math.random().toString(36).slice(2, 10); // this run of the logic page, and
    this.pictured = 0; // how often one of those pictures has changed in it: which ones they are now (get pictures)
    this.picturesSent = ''; // which ones the pages on the channel have
    this.projects = new Map(); // path → { path, name, state, tasks, at, nextAt, fails } (newProject)
    // Which project a conversation belongs to, by the folder it ran in (host/folders.js).
    this.folders = new ProjectFolders(); // what Cindy said of folders so far
    this.folderRows = new Map(); // session id → the week's conversations of this computer that ran in a folder (noteRows)
    this.unsureFolders = new Set(); // folders of old conversations still to be asked about (countHistory)
    this.placesMoved = false; // something was learned of a folder since the history was last counted
    this.discovery = { state: 'loading', at: 0, fails: 0, retryAt: 0, paths: [] };
    this.observeState = 'ok'; // 'ok' | 'denied' — kept apart from discovery so it survives it
    this.sessions = { state: this.hasHostCall() ? 'loading' : 'off', items: [] };
    this.tracker = new SessionTracker();
    // The plugin's /kv, in a browser page only.
    this.fetch = opts.fetch !== undefined ? opts.fetch : typeof location !== 'undefined' && typeof fetch === 'function' ? fetch.bind(globalThis) : null;
    this.locks = opts.locks !== undefined ? opts.locks : pageLocks();
    // The title-bar view asks for a snapshot only when snapRev moved on, reads the looks again when looksRev does, and has
    // the /kv lock taken here for it.
    this.snapRev = 0; // up by one with every snapshot broadcast
    this.said = null; // what the last one said (newsOf) and when it was sent: { text, at }
    this.looksRev = 0; // up by one whenever a look is changed from a chat
    this.viewLocks = new ViewLocks({ locks: this.locks, setTimeout: (f, ms) => this.setTimeout(f, ms), clearTimeout: (h) => this.clearTimeout(h) });
    this.originsLoaded = false;
    this.originsSavedAt = 0;
    this.specialists = new SpecialistTracker();
    // What was sent out in group chats and is on the floor (snapshot): the buddies who sent it ('': none of them), and the groups Cindy named itself, key → name.
    this.groupWork = { buddies: new Set(), asked: new Map() };
    this.taskDetails = new Map(); // task id → digest pieces for waiting / failed / finished tasks
    // What each waiting request of a buddy asks ("companionId\nref" → { detail, gone, retryAt }), and those being answered.
    this.requestDetails = new Map();
    this.answering = new Set();
    this.queue = new CallQueue();
    this.remoteQueue = new CallQueue(); // other computers are slow: never in the local line
    // The whole session list, for the desks' counts and the year's report.
    this.history = new HistoryScan({
      call: (tool, args) => this.call(tool, args),
      now: () => this.now(),
      wait: (ms) => new Promise((resolve) => this.setTimeout(resolve, ms)),
      live: () => this.running,
    });
    this.historyCounts = null; // { at, desks, reports } once the list was read
    this.piecesAt = 0; // when it was last looked what the group chats' pieces are called (notePieces)
    this.handed = new HandedWork();
    this.senders = new Senders({
      tracker: this.tracker, projects: () => this.projects.values(), projectOf: (row) => this.folders.nearest(projectRootOf(row.workingDir)), history: this.history, handed: this.handed, now: this.now,
    });
    // The requirements: their list is in /kv, which the pages write too, the rest in a file of the plugin's. Handed out on a click, and
    // what others open for one goes into it.
    this.book = new ReqBook({ fetchFn: this.fetch, locks: this.locks, file: this.dataFile(REQ_FILE), now: this.now, changed: () => {
      this.joined.news = true;
      this.broadcastSoon();
    } });
    const chatHistory = (args) => this.call('get_chat_history', args);
    this.joined = new Joined({ history: chatHistory, change: (...ops) => this.book.change(...ops) });
    this.handouts = new Handouts({
      host: host || {}, book: this.book, history: chatHistory, now: this.now, key: () => `req-${crypto.randomUUID()}`, lang: () => this.ownerLang(), start: () => this.startNow(),
      buddy: (id) => this.buddyNow(id), talk: (id) => this.talkNow(id), lanes: (id, group) => this.senders.lanesOf(id, group.key), laneRead: (id, messages) => this.laneRead(id, messages),
      given: () => { if (this.last) this.last.sessions = 0; }, // look soon whether it was read
    });
    // The group photos kept this run, each with the view it was kept for: only that view may have it replaced, and nothing
    // else is ever let go.
    this.photosKept = new Map(); // hash → { kind: 'group photo', viewId }
    this.historyPicks = new Map(); // year → the records its report names by their title (checkReport)
    this.devices = new Map(); // deviceId → { id, name, available, online, fails, nextAt, unsearchedAt }
    this.devicesAt = 0;
    // Searching in what was said has a line of its own for each computer: it waits for no poll and no slower computer, and
    // holds none up.
    this.searchLines = new Map(); // '' (this computer) or a device id → CallQueue
    this.searching = new Map(); // viewId → its search going on now (beginSearch)
    this.openables = new Map(); // session key → { open, at }: whether Cindy would open it, as it said lately (openable)
    this.links = new Map(); // the last few messages linked to → the promise of their link (messageLink)
    // Off unless the owner turns them on; null where Cindy cannot ask its auxiliary model.
    this.summaries = this.host && typeof this.host.send === 'function' && this.hasHostCall() ? new Summaries(this.summaryDeps()) : null;
    this.summaryMode = null; // the setting as last read; null before that
    this.summaryOut = new Set(); // what the owner left out of them (summaries/sumsettings.js exceptKeys)
    this.modelLink = ''; // to where in Cindy's settings the model that writes them is picked (modelLinkIn)
    this.summaryList = null; // { at, list }: summarySessions() lately
    this.groupChats = new GroupChats({
      readable: () => this.groupsReadable(),
      named: () => this.senders.groups(),
      call: (tool, args) => this.groupCall(tool, args),
      now: () => this.now(),
      run: () => (this.running ? this.gen : -1),
      changed: () => this.noteGroups(),
    });
    this.groupsJson = JSON.stringify(this.groupChats.part(false)); // the snapshot's group chats as the views last heard of them
    this.firstCall = new Set(); // capabilities whose first call returned (it may wait on a prompt)
    this.watchId = null;
    this.timers = {};
    this.running = false;
    this.gen = 0;
    this.broadcastTimer = null;
    this.busy = {};
    this.cycle = 0;
  }

  hasCompanions() {
    return Boolean(this.host && this.host.companions && typeof this.host.companions.list === 'function');
  }
  hasObserve() {
    return Boolean(this.host && this.host.observe && typeof this.host.observe.projectTasks === 'function');
  }
  hasHostCall() {
    return Boolean(this.host && this.host.host && typeof this.host.host.call === 'function');
  }
  /** Whether this Cindy takes the owner's answers to a buddy's requests from the plugin. */
  hasAnswer() {
    return this.hasCompanions() && typeof this.host.companions.answer === 'function';
  }

  /**
   * Time-boxes a host call. The first of each capability may be held by a question of Cindy's to the owner, so it is not,
   * unless somebody waits for it (`always`).
   */
  timed(cap, fn, ms = CALL_TIMEOUT_MS, always = false) {
    const first = !always && !this.firstCall.has(cap);
    const p = Promise.resolve().then(fn);
    const done = p.then(
      (v) => {
        this.firstCall.add(cap);
        return v;
      },
      (e) => {
        if (errorCode(e) !== 'TIMEOUT') this.firstCall.add(cap);
        throw e;
      },
    );
    return first ? done : withTimeout(done, ms, this.setTimeout, this.clearTimeout);
  }

  /** One of HOST_TOOLS, in its line: `inLine` gets the call to make, go(ms, always), when its turn comes. */
  hostTool(tool, args, inLine) {
    if (!HOST_TOOL_SET.has(tool)) return notAllowed(tool);
    const cap = GROUP_TOOLS.has(tool) ? 'groups' : 'history';
    return inLine((ms, always) => this.timed(cap, () => this.host.host.call('cindy_helper', tool, args), ms, always)).then(parseToolResult);
  }

  call(tool, args) {
    return this.hostTool(tool, args, (go) => this.queue.run(() => go()));
  }

  /** Always time-boxed, the first too: Cindy asks nothing before one, and one never answered would hold up the whole line. */
  groupCall(tool, args) {
    return this.hostTool(tool, args, (go) => this.queue.run(() => go(CALL_TIMEOUT_MS, true)));
  }

  remoteCall(tool, args) {
    return this.hostTool(tool, args, (go) => this.remoteQueue.run(() => go(REMOTE_TIMEOUT_MS)));
  }

  /**
   * A call of a search, in that computer's line ('': this one), within `ms` and what is left of its time. Overtaken before its
   * turn it is never made; under way, it gives its place up a moment later (the host cannot take a call back).
   */
  searchCall(search, deviceId, tool, args, ms) {
    let line = this.searchLines.get(deviceId);
    if (!line) this.searchLines.set(deviceId, (line = new CallQueue()));
    return this.hostTool(tool, args, (go) => line.run(() => {
      const left = search.until - this.now();
      if (search.over || left <= 0) throw coded(search.over ? 'OVERTAKEN' : 'TIMEOUT');
      return Promise.race([go(Math.min(ms, left), true), search.dropped]);
    }));
  }

  // ── Views ──
  onMessage(m) {
    if (!isObj(m) || (m.viewId !== undefined && !isId(m.viewId)) || (m.reqId !== undefined && !isId(m.reqId))) return;
    if (m.type === 'hello' && m.viewId) this.viewHello(m.viewId, m.visible !== false, true);
    else if (m.type === 'pictures' && m.viewId) this.broadcastNow(true); // that page has not the buddies' pictures its last snapshot spoke of
    else if (m.type === 'bye' && m.viewId) this.viewBye(m.viewId);
    if (!m.reqId) return;
    const reply = (r) => this.post({ type: 'result', reqId: m.reqId, ...r });
    const refused = { ok: false, error: 'INVALID_ARGS' };
    if (m.type === 'mc-begin' && m.viewId) {
      this.mcRouter.handle({ op: 'begin', viewId: m.viewId, nonce: m.nonce }, 'channel').then(reply).catch(() => reply({ ok: false, error: 'UNSUPPORTED' }));
    } else if (m.type === 'photo') {
      const a = photoArgs(m);
      if (a.error) reply(refused);
      else this.photo(a.data, a.fileName, a.replaces, m.viewId).then((r) => ({ ok: true, hash: r.hash, fileName: r.fileName }), (e) => ({ ok: false, error: errorCode(e) })).then(reply);
    } else if (m.type === 'search') {
      const a = searchArgs(m);
      if (a.error) reply(refused);
      else this.search(a).then(reply);
    } else if (REQ_OPS.includes(m.type)) {
      const a = reqArgs({ ...m, op: m.type });
      if (a.error) reply(refused);
      else this.requirement(a).then(reply);
    } else if (m.type === 'report-check') this.checkReport(m.year).then(reply);
    else if (m.type === 'open') this.open(m.target).then(reply);
    else if (m.type === 'link') this.messageLink(m.target).then(reply);
    else if (m.type === 'asked') {
      const a = askedArgs(m);
      if (a.error) reply(refused);
      else this.asked(a.id).then(reply);
    }
    else if (m.type === 'sound') this.sound(m.name).then(reply);
    else if (m.type === 'answer') this.answer(m.target).then(reply);
    else if (m.type === 'retry') this.retryRefused().then(() => reply({ ok: true }));
    else if (m.type === 'prefs') this.prefsChanged().catch(() => {}).then(() => reply({ ok: true }));
  }

  /**
   * A view is there: a page on the channel, which is sent a snapshot at once, or the title-bar view, which gets its in the
   * tool's answer. Returns whether it is new, null when there is no room for another.
   */
  viewHello(viewId, visible, onChannel) {
    const isNew = !this.views.has(viewId);
    if (isNew && this.views.size >= MAX_VIEWS) this.pruneViews();
    if (isNew && this.views.size >= MAX_VIEWS) return null;
    this.views.set(viewId, { ...this.views.get(viewId), lastSeen: this.now(), visible });
    if (isNew && onChannel) this.post({ type: 'welcome', viewId });
    const wasRunning = this.running;
    this.ensureRunning();
    if (isNew && onChannel) this.broadcastNow(true);
    if (wasRunning) this.pump();
    return isNew;
  }

  /** A view is closing: the work stops when no other view is left. */
  viewBye(viewId) {
    this.mcRouter.leave(viewId);
    this.views.delete(viewId);
    for (const k of [...this.searching.keys()]) if (k === viewId || k.startsWith(`${viewId}\n`)) this.endSearch(k); // nobody waits for it any more
    this.maybeStop();
  }

  /** The owner asked to try again after a refusal. Settles after the refresh. */
  retryRefused() {
    if (this.companions.state === 'denied') this.companions = { state: 'loading', items: [] };
    if (this.observeState === 'denied') this.observeState = 'ok';
    if (this.discovery.state === 'denied' || this.discovery.state === 'error') this.discovery = { ...this.discovery, state: 'loading', retryAt: 0 };
    if (this.sessions.state === 'denied') this.sessions.state = 'loading';
    if (this.history.state === 'denied') Object.assign(this.history, { state: 'loading', retryAt: 0 });
    // The summaries held up (no auxiliary model set, refused, failures): tried again now.
    if (this.summaries && this.summaryMode && this.summaryMode !== 'off') this.summaries.setMode(this.summaryMode).catch(() => {});
    return this.refreshAll();
  }

  anyVisible() {
    for (const v of this.views.values()) if (v.visible) return true;
    return false;
  }

  factor() {
    return this.anyVisible() ? 1 : HIDDEN_FACTOR;
  }

  pruneViews() {
    const now = this.now();
    for (const [id, v] of this.views) if (now - v.lastSeen > (v.visible ? VIEW_TTL_MS : HIDDEN_VIEW_TTL_MS)) {
      this.mcRouter.leave(id);
      this.views.delete(id);
    }
  }

  ensureRunning() {
    if (this.running) return;
    this.running = true;
    const gen = ++this.gen;
    const live = () => this.running && this.gen === gen;
    this.last = { tasks: 0, sessions: 0, companions: 0, remote: 0, shared: 0 };
    this.groupChats.newRun();
    // One after another: a question of Cindy's to the owner is never raced, and the first companions.list() attaches the
    // source of changes before we subscribe. The rest is skipped when the view goes away meanwhile.
    this.booting = (async () => {
      await this.loadOrigins(); // who sent which task, from earlier runs: tags show at once
      if (!live()) return;
      // Load privacy exclusions before the first possible summary. Local data only.
      if (this.host?.fs) {
        await this.multica.run('state', {}, { live, viewId: 'office' });
        if (!live()) return;
      }
      await this.loadKeep(); // how long the conversation area keeps its people (before the first list)
      if (!live()) return;
      await this.refreshCompanions();
      if (!live()) return;
      await this.startCompanions();
      if (!live()) return;
      await this.pollSessions(false);
      if (!live()) return;
      await this.pollTasks();
      if (!live()) return;
      this.last.sessions = this.last.tasks = this.now();
    })().finally(() => {
      if (this.gen === gen) this.booting = null;
    });
    // A fallback: the heartbeat of a visible page sets the pace (pump). For hidden pages nothing is due as often.
    this.loop('pump', () => this.pump(), () => 1500 * this.factor(), 1500);
    this.loop('presence', () => this.maybeStop(), () => 4000 * this.factor(), 4000);
  }

  /** Run whatever is due. Called by the page heartbeat and by a fallback timer. */
  async pump() {
    if (!this.running || this.booting) return;
    const now = this.now();
    const factor = this.factor();
    if (now - this.last.tasks >= TASK_POLL_MS * factor) {
      this.last.tasks = now;
      this.pollTasks();
    }
    if (now - this.last.sessions >= SESSION_POLL_MS * factor) {
      this.last.sessions = now;
      this.pollSessions();
    }
    if (now - this.last.remote >= REMOTE_TICK_MS * factor) {
      this.last.remote = now;
      this.pollRemote();
    }
    // watch() pushes changes; this is only a safety net if a push was missed.
    if (now - this.last.companions >= 15000 * factor) {
      this.last.companions = now;
      this.refreshCompanions();
    }
    if (now - this.last.shared >= SHARED_POLL_MS * factor) {
      this.last.shared = now;
      this.multica.meet(); // nothing while the board is off
    }
    if (this.hasHostCall() && this.history.due(now)) this.refreshHistory();
    if (this.hasHostCall()) this.readGroups().catch(() => {});
    if (this.summaries) this.summaries.tick();
  }

  maybeStop() {
    this.pruneViews();
    if (this.views.size || !this.running) return;
    this.saveOrigins(true); // keep what was learned this run
    this.running = false;
    this.gen++;
    this.booting = null;
    for (const k of Object.keys(this.timers)) this.clearTimeout(this.timers[k]);
    this.timers = {};
    if (this.broadcastTimer) this.clearTimeout(this.broadcastTimer);
    this.broadcastTimer = null;
    this.stopCompanions();
  }

  loop(name, fn, interval, firstDelay) {
    const tick = async () => {
      if (!this.running) return;
      try {
        await fn();
      } catch (_) { /* sources record their own state */ }
      if (this.running) this.timers[name] = this.setTimeout(tick, interval());
    };
    this.timers[name] = this.setTimeout(tick, firstDelay);
  }

  async refreshAll() {
    await this.refreshCompanions();
    await this.pollSessions(true);
    await this.pollTasks();
  }

  // ── Companions ──
  async startCompanions() {
    if (!this.hasCompanions()) {
      this.companions = { state: 'unsupported', items: [] };
      this.broadcastSoon();
      return;
    }
    if (typeof this.host.companions.watch !== 'function' || this.watchId) return;
    try {
      const w = await this.timed('companions', () => this.host.companions.watch());
      this.watchId = (w && w.subscriptionId) || null;
      // Stopped while subscribing: do not leave the subscription behind.
      if (!this.running && this.watchId) this.stopCompanions();
    } catch (e) {
      if (errorCode(e) === 'PERMISSION_DENIED') this.companions = { state: 'denied', items: [], message: 'PERMISSION_DENIED' };
    }
  }

  async stopCompanions() {
    const id = this.watchId;
    this.watchId = null;
    if (id && this.host.companions && typeof this.host.companions.unwatch === 'function') {
      try {
        await this.host.companions.unwatch({ subscriptionId: id });
      } catch (_) { /* already gone */ }
    }
  }

  onHostMessage(msg) {
    if (msg && msg.type === 'tool-call') {
      this.onToolCall(msg);
      return;
    }
    if (msg && msg.type === 'event' && msg.name === 'card-action') {
      runReqClick(msg, this.reqDeps()); // answers by itself, and takes only the buttons of its own cards
      return;
    }
    if (!msg || msg.type !== 'companions-changed') return;
    if (this.watchId && msg.subscriptionId !== this.watchId) return;
    if (!this.running || this.timers.companionsSoon) return;
    this.timers.companionsSoon = this.setTimeout(() => {
      delete this.timers.companionsSoon;
      this.refreshCompanions();
    }, 250);
  }

  // ── Tools: custom looks from a chat (looks/looktools.js), the title-bar view (host/viewtool.js) ──

  /** A tool call: run it and hand in the result (always answered, even when something breaks). */
  async onToolCall(msg) {
    const callId = msg.callId;
    const { args, session } = takeSession(msg.args);
    let out;
    try {
      if (msg.tool === BOARD_READ || msg.tool === BOARD_WRITE) {
        out = await runBoardTool(this.multica, msg.tool, args, callId, revoked => {
          // Access loss closes the view. A board change only signals a refresh
          // so a concurrent draft or active selection is not discarded.
          if (revoked) {
            this.mcSource = '';
            this.mcRev++;
          } else this.boardRevision++;
          this.broadcastSoon();
        });
      } else if (msg.tool === MULTICA_TOOL) {
        const data = await this.mcRouter.handle(args, 'app', callId);
        out = { ok: true, result: { structuredContent: data, content: [{ type: 'text', text: JSON.stringify(data) }] } };
      } else if (msg.tool === VIEW_TOOL) out = await runViewTool(args, this.viewDeps());
      else if (REQ_TOOLS.includes(msg.tool)) out = await runReqTool(msg.tool, args, { session, callId }, this.reqDeps());
      else if (TOOL_NAMES.includes(msg.tool)) out = await runLookTool(msg.tool, args, this.lookDeps(callId));
      else out = { ok: false, errorCode: 'UNKNOWN_TOOL', message: `Unknown tool ${String(msg.tool).slice(0, 40)}` };
    } catch (_) {
      out = { ok: false, errorCode: 'TOOL_FAILED', message: 'Something went wrong in Office Buddies; please try again.' };
    }
    const reply = out.ok ? { type: 'tool-result', callId, ok: true, result: out.result } : { type: 'tool-result', callId, ok: false, errorCode: out.errorCode, message: out.message };
    try {
      await this.host.send(reply);
    } catch (_) { /* the call is gone */ }
  }

  /** What the requirements' tools and the buttons of their cards need (requirements/reqtools.js). */
  reqDeps() {
    const known = (id) => this.running && this.companions.state === 'ok' && (!id || this.tracker.rows.has(id));
    let read = null;
    // Read now when no office is open, or the conversation has only just begun: once for a call.
    const look = async (id) => { if (!known(id)) await (read ||= this.refreshAll()); };
    return {
      book: this.book, now: this.now, lang: () => this.ownerLang(), asked: groupMessage,
      who: async (id) => {
        await look(id);
        const row = this.tracker.rows.get(id)?.row;
        const chat = chatOf(row);
        // A buddy's in a chat app goes in only when it is asked for.
        const entity = this.places().get(id) || (chat === 'side' ? `session:${id}` : '');
        return row || entity ? { entity, chat, companionId: chat ? row.companion.id : '' } : null;
      },
      // In no line: a chat waits for the answer, and it is one small look.
      messages: async (id, { roles, limit, to }) => (await this.hostTool('get_chat_history', { session_ids: [id], roles, limit, order: 'desc', ...(to ? { to: new Date(to).toISOString() } : {}), include_rewound: false, include_full_history: false }, (go) => go(LINK_MS, true))).messages || [],
      office: async () => {
        await look();
        // Which titles are the board's own affair is known before any is told; without a page of the office nobody has read that yet.
        if (this.host?.fs) await this.multica.load().catch(() => {});
        const { entities, groups } = this.officeNow();
        return { entities, groups };
      },
      issueOf: (q) => (this.multica.enabled && q.originKey && this.multica.data.bindings.find((b) => reqMemberKey('binding:' + b.id) === q.originKey)?.key) || '',
      send: (what) => this.handouts.send(what),
      goOn: async (userActionToken, userMessage) => {
        try {
          return { ok: (await this.host.agent.run({ mode: 'continue', promptTemplate: '{{user_message}}', userMessage, userActionToken }))?.ok !== false };
        } catch (_) {
          return { ok: false };
        }
      },
      post: (m) => this.host.send(m),
    };
  }

  /** What runLookTool needs. */
  lookDeps(callId) {
    const kvOpts = { fetchFn: this.fetch, locks: this.locks };
    return {
      // The buddies and areas as the office has them; read now when no office is open.
      model: async () => {
        if (!this.running || this.companions.state !== 'ok') await this.refreshAll();
        if (this.companions.state !== 'ok' && !this.projects.size) throw new Error('NO_DATA');
        return buildModel(this.snapshot(), { now: this.now(), standaloneKeepMs: this.tracker.standaloneKeepMs });
      },
      deposit: async (bytes, label) => {
        const r = await this.host.send({ type: 'cindy-request', kind: 'deposit_media', data: toBase64(bytes), label, callId });
        if (!r || r.ok === false || typeof r.url !== 'string') throw Object.assign(new Error((r && (r.errorCode || r.message)) || 'DEPOSIT_FAILED'), { code: r && r.errorCode });
        return { url: r.url, hash: r.hash };
      },
      release: async (hash) => {
        await this.host.send({ type: 'cindy-request', kind: 'release_media', hash });
      },
      // An attachment the host handed over: its bytes from this plugin's own media address.
      readPicture: async (ref) => {
        const names = /\.[a-z0-9]{2,5}$/i.test(ref) ? [ref] : ['.png', '.webp', '.jpg', '.jpeg'].map((ext) => ref + ext);
        for (const name of names) {
          const r = await this.fetch('/media/' + name);
          if (r && r.ok) return new Uint8Array(await r.arrayBuffer());
        }
        throw new Error('NO_PICTURE');
      },
      decode: decodePicture,
      library: async () => looksFromStore(await readKv(this.fetch)),
      saveLook: (key, input) => saveLook(key, input, kvOpts),
      keepLook: (input) => keepLook(input, kvOpts),
      previews: async () => {
        const { lookPreviews } = await readKv(this.fetch);
        return isObj(lookPreviews) ? lookPreviews : {};
      },
      setPreview: (key, hash) => updateKv((cur) => {
        const p = isObj(cur.lookPreviews) ? { ...cur.lookPreviews } : {};
        if (hash) p[key] = hash;
        else delete p[key];
        return { lookPreviews: p };
      }, kvOpts),
      notify: () => this.looksChanged(),
    };
  }

  /** Keeps a group photo (a PNG as base64, checked by host/viewtool.js photoArgs) in Cindy's media library, or throws DEPOSIT_FAILED. */
  async photo(data, fileName, replaces, viewId) {
    let r = null;
    try {
      r = await this.host.send({ type: 'cindy-request', kind: 'deposit_media', data, label: `Office Buddies ${depositLabel(fileName)} ${fileName}`.slice(0, 200) });
    } catch (_) { /* below */ }
    const url = r && typeof r.url === 'string' ? r.url : '';
    // The picture's sha256, as the pages' /media/ and /preview/ addresses name it.
    const hash = r && typeof r.hash === 'string' && /^[0-9a-f]{64}$/i.test(r.hash) ? r.hash.toLowerCase() : (url.match(/([0-9a-f]{64})\.png$/i) || [])[1];
    if (!r || r.ok === false || !url || !hash) throw coded('DEPOSIT_FAILED');
    const kept = hash.toLowerCase();
    // The photo of the same shot kept before goes: only one kept this run for the same view, never the one just kept.
    const was = replaces && replaces !== kept ? this.photosKept.get(replaces) : null;
    if (was && was.kind === 'group photo' && isId(viewId) && was.viewId === viewId) {
      this.photosKept.delete(replaces);
      try {
        await this.host.send({ type: 'cindy-request', kind: 'release_media', hash: replaces });
      } catch (_) { /* it stays; nothing else depends on it */ }
    }
    // Only one Cindy kept as new: the same bytes already there may be another of this plugin's pictures, a look's preview
    // say, which letting the photo go would take away too.
    if (depositLabel(fileName) === 'group photo' && isId(viewId) && r.deduplicated === false) this.photosKept.set(kept, { kind: 'group photo', viewId });
    return { hash: kept, url, fileName };
  }

  /** A look was changed from a chat: the pages read the looks again, the title-bar view on its next hello. */
  looksChanged() {
    this.looksRev++;
    this.post({ type: 'looks' });
  }

  /** What the title-bar view does through office_view, as a page on the channel would (runViewTool). */
  viewDeps() {
    return {
      hello: (viewId, visible) => this.viewHello(viewId, visible, false),
      bye: (viewId) => this.viewBye(viewId),
      revs: () => ({ rev: this.snapRev, looksRev: this.looksRev }),
      // `none`: the view says it has nothing yet. Else it has the pictures it was last sent.
      snapshot: (viewId, none) => {
        const view = this.views.get(viewId) || {};
        const news = none || view.pictures !== this.pictures;
        view.pictures = this.pictures;
        return { snapshot: this.snapshot(), ...(news ? { pictures: this.picturesNow() } : {}) };
      },
      open: (target) => this.open(target),
      retry: () => this.retryRefused(),
      answer: (target) => this.answer(target),
      sound: (kind) => this.sound(kind),
      fetch: this.fetch,
      locks: this.viewLocks,
      photo: (data, fileName, replaces, viewId) => this.photo(data, fileName, replaces, viewId),
      checkReport: (year) => this.checkReport(year),
      search: (a) => this.search(a),
      link: (target) => this.messageLink(target),
      asked: (id) => this.asked(id),
      requirement: (a) => this.requirement(a),
      kvChanged: () => this.prefsChanged().catch(() => {}),
    };
  }

  async refreshCompanions() {
    if (!this.hasCompanions() || this.companions.state === 'denied' || this.companions.state === 'unsupported' || this.busy.companions) return;
    this.busy.companions = true;
    if (this.last) this.last.companions = this.now();
    try {
      const r = await this.timed('companions', () => this.host.companions.list());
      const items = Array.isArray(r && r.companions) ? r.companions.filter((c) => c && typeof c.id === 'string') : [];
      const live = new Set(items.map((c) => c.id));
      for (const k of [...this.replies.keys()]) if (!live.has(k)) this.replies.delete(k);
      for (const k of [...this.avatars.keys()]) if (!live.has(k)) this.avatars.delete(k);
      // A finished round changes lastReplyAt: fetch that round's last message once.
      const wants = items.filter((c) => c.lastReplyAt && c.status !== 'offline' && (!this.replies.has(c.id) || this.replies.get(c.id).lastReplyAt !== c.lastReplyAt));
      for (const c of wants.slice(0, 4)) await this.fetchReply(c);
      for (const c of items.filter((x) => !this.avatars.has(x.id)).slice(0, 4)) await this.fetchAvatar(c);
      await this.readRequestDetails(items);
      this.companions = { state: 'ok', observedAt: (r && r.observedAt) || this.now(), items: items.map((c) => this.shapeCompanion(c)) };
    } catch (e) {
      const code = errorCode(e);
      this.companions = { state: stateFor(code), items: this.companions.items || [], message: code };
    } finally {
      this.busy.companions = false;
      this.broadcastSoon();
      if (this.companionsAgain) {
        this.companionsAgain = false;
        this.refreshCompanions();
      }
    }
  }

  /** Read the buddies again now, or right after the read under way (an answer just changed them). */
  refreshCompanionsSoon() {
    if (this.busy.companions) this.companionsAgain = true;
    else this.refreshCompanions();
  }

  /**
   * What the buddies' waiting questions and tool approvals ask: read once per request, a few per round. Plans and Cindy's own
   * confirmations are dealt with in Cindy.
   */
  async readRequestDetails(items) {
    const now = this.now();
    const live = new Set();
    const want = [];
    for (const c of items) {
      if (!Array.isArray(c.interactions) || c.status === 'offline' || (c.home && c.home.online === false)) continue;
      for (const i of c.interactions.slice(0, 8)) {
        if (!i || typeof i.ref !== 'string' || !i.ref || i.ref.length > 200) continue;
        const key = c.id + '\n' + i.ref;
        live.add(key);
        if (i.kind !== 'question' && i.kind !== 'permission') continue;
        const had = this.requestDetails.get(key);
        if (had && (had.detail || had.gone || now < (had.retryAt || 0))) continue;
        want.push({ companionId: c.id, ref: i.ref, key });
      }
    }
    for (const k of [...this.requestDetails.keys()]) if (!live.has(k)) this.requestDetails.delete(k);
    if (!this.hasAnswer() || typeof this.host.companions.interaction !== 'function') return;
    for (const w of want.slice(0, REQUEST_DETAIL_BUDGET)) {
      try {
        const r = await this.timed('companions', () => this.host.companions.interaction({ companionId: w.companionId, interactionRef: w.ref }));
        const detail = requestDetail(r && r.interaction);
        this.requestDetails.set(w.key, detail ? { detail } : { detail: null, retryAt: this.now() + REQUEST_DETAIL_RETRY_MS });
      } catch (e) {
        const code = errorCode(e);
        this.requestDetails.set(w.key, { detail: null, gone: code === 'TARGET_UNAVAILABLE', retryAt: this.now() + REQUEST_DETAIL_RETRY_MS });
        if (code === 'PERMISSION_DENIED') break; // the rest wait too: never asked again in a loop
      }
    }
  }

  /**
   * The owner's answer to a buddy's request ({ companionId, interactionRef, answer }), sent from a click and checked against the
   * request as Cindy lists it now. An Allow waits in Cindy's own box, so it is never timed out. Resolves to { ok: true, answered
   * (false: called off in that box) } or { ok: false, error }.
   */
  async answer(target) {
    const t = answerTarget(target);
    if (!t) return { ok: false, error: 'INVALID_PARAMS' };
    if (!this.hasAnswer()) return { ok: false, error: 'UNSUPPORTED_CAPABILITY' };
    const c = (this.companions.items || []).find((x) => x && x.id === t.companionId);
    const req = c && c.status !== 'offline' ? (c.interactions || []).find((i) => i.ref === t.interactionRef) : null;
    if (!req) return { ok: false, error: 'TARGET_UNAVAILABLE' };
    const key = c.id + '\n' + req.ref;
    if (this.answering.has(key)) return { ok: false, error: 'TASK_BUSY' };
    this.answering.add(key);
    try {
      let detail = (this.requestDetails.get(key) || {}).detail || null;
      if (!detail && typeof this.host.companions.interaction === 'function') {
        const r = await this.timed('companions', () => this.host.companions.interaction({ companionId: c.id, interactionRef: req.ref }));
        detail = requestDetail(r && r.interaction);
        if (detail) this.requestDetails.set(key, { detail });
      }
      if (!detail || detail.kind !== req.kind) return { ok: false, error: 'TARGET_UNAVAILABLE' };
      const checked = checkAnswer(detail, t.answer);
      if (checked.error) return { ok: false, error: checked.error };
      const r = await this.host.companions.answer({ companionId: c.id, interactionRef: req.ref, answer: checked.answer });
      const answered = !(r && r.answered === false);
      if (answered) this.requestDetails.delete(key);
      return { ok: true, answered };
    } catch (e) {
      return { ok: false, error: errorCode(e) };
    } finally {
      this.answering.delete(key);
      if (this.last) this.last.sessions = 0; // the task it was in moves on: look again soon
      this.refreshCompanionsSoon();
    }
  }

  shapeCompanion(c) {
    const rep = this.replies.get(c.id);
    const act = c.activity && typeof c.activity === 'object' ? c.activity : null;
    const str = (v, n) => (typeof v === 'string' ? truncateText(v, n) : undefined);
    const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);
    return {
      id: c.id,
      name: typeof c.name === 'string' ? c.name : '',
      description: typeof c.description === 'string' ? truncateText(c.description, 120) : '',
      home: c.home && typeof c.home === 'object' ? { isSelf: c.home.isSelf !== false, online: c.home.online !== false, deviceName: typeof c.home.deviceName === 'string' ? c.home.deviceName : '' } : null,
      status: c.status,
      // Only the fields the office draws; anything else the host adds stays here.
      activity: act ? { phase: str(act.phase, 40), workingPhase: str(act.workingPhase, 40), summary: str(act.summary, 160), startedAt: num(act.startedAt), lastActivityAt: num(act.lastActivityAt) } : null,
      interactions: Array.isArray(c.interactions) ? c.interactions.slice(0, 8).map((i) => {
        const d = typeof i.ref === 'string' ? (this.requestDetails.get(c.id + '\n' + i.ref) || {}).detail : null;
        return { ref: i.ref, kind: i.kind, title: i.title == null ? null : truncateText(String(i.title), 120), ...(d ? { detail: d } : {}) };
      }) : [],
      lastReplyAt: c.lastReplyAt || 0,
      unread: c.unread === true,
      reply: rep ? rep.reply : null,
    };
  }

  async fetchReply(c) {
    if (typeof this.host.companions.reply !== 'function') return;
    try {
      const r = await this.timed('companions', () => this.host.companions.reply({ companionId: c.id }));
      const rep = r && r.reply;
      this.replies.set(c.id, {
        lastReplyAt: c.lastReplyAt,
        reply: rep && typeof rep.text === 'string' ? { text: truncateText(rep.text, REPLY_CHARS), createdAt: rep.createdAt || 0, truncated: Boolean(rep.truncated) || rep.text.length > REPLY_CHARS } : null,
      });
    } catch (_) {
      this.replies.set(c.id, { lastReplyAt: c.lastReplyAt, reply: null });
    }
  }

  async fetchAvatar(c) {
    if (typeof this.host.companions.avatar !== 'function') {
      this.avatars.set(c.id, null);
      return;
    }
    try {
      const r = await this.timed('companions', () => this.host.companions.avatar({ companionId: c.id }));
      const src = r && typeof r.src === 'string' && /^data:image\/(jpeg|png|webp);/.test(r.src) && r.src.length < 300000 ? r.src : null;
      this.avatars.set(c.id, { src, fallback: r && typeof r.fallback === 'string' ? Array.from(r.fallback)[0] || '' : '' });
      if (src) this.pictured++;
    } catch (_) {
      this.avatars.set(c.id, null);
    }
  }

  // ── Sessions: discovery, motion, digests, delegation, specialists ──
  discoveryDue(now, force) {
    if (now < (this.discovery.retryAt || 0) && !force) return false;
    if (!this.discovery.at) return true; // never succeeded yet
    if (this.discovery.soon) return true; // a session moved in a project we do not know yet
    return force || now - this.discovery.at > DISCOVERY_MS;
  }

  async pollSessions(force) {
    if (!this.hasHostCall() || this.busy.sessions) return;
    if (this.sessions.state === 'denied' || this.sessions.state === 'unsupported') return;
    this.busy.sessions = true;
    const now = this.now();
    try {
      // Project roots come from a scan now and then, with an error state and retries of its own: a failure at startup must
      // not leave the office without projects for long.
      if (this.discoveryDue(now, force)) {
        try {
          await this.discoverProjects();
        } catch (e) {
          const code = errorCode(e);
          const fails = (this.discovery.fails || 0) + 1;
          this.discovery = { ...this.discovery, state: this.discovery.at ? 'ok' : stateFor(code), message: code, fails, retryAt: this.now() + backoff(DISCOVERY_RETRY_MS, fails) };
          if (code === 'PERMISSION_DENIED' || stateFor(code) === 'unsupported') throw e;
        }
      }
      const data = await this.call('list_sessions', sessionsQuery(now));
      const rows = sessionRows(data);
      this.modelLink = this.modelLink || modelLinkIn(rows);
      this.noteRows(rows);
      this.noteProjectActivity(rows, now);
      const ctx = { projectPaths: this.projectFolders(rows.concat(this.weekRows || [])), discoveryReady: Boolean(this.discovery.at) };
      this.tracker.ingest(rows, ctx, now);
      if (this.weekRows) {
        this.tracker.ingestWide(this.weekRows, ctx, now);
        this.weekRows = null;
      }
      this.dropGoneTasks();
      const local = (id, e) => isLocal(e.row);
      for (const c of this.tracker.digestCandidates(DIGEST_BUDGET, now, local)) {
        try {
          const d = await this.call('get_task_digest', { session_id: c.id });
          this.tracker.setDigest(c.id, digestToSession(d, this.now()), this.now());
        } catch (e) {
          this.tracker.setDigest(c.id, { error: errorCode(e) }, this.now());
        }
      }
      // One budget for all that says who sent what; nothing of a requirement is asked before there is something handed out, or opened.
      let left = ORIGIN_BUDGET;
      left -= await this.followHandouts(Math.min(REQ_BUDGET, left));
      left -= await this.attributeDelegations(this.originQueue(), left);
      left -= await this.readRooms(left);
      await this.saveOrigins();
      await this.readHandedWork();
      await this.joinRequirements(left);
      if (this.now() - this.piecesAt >= PIECES_MS) await this.notePieces();
      await this.readSpecialists();
      await this.readTaskDetails();
      this.sessions = { state: 'ok', items: this.sessionItems() };
    } catch (e) {
      const code = errorCode(e);
      this.sessions = { state: stateFor(code), items: this.sessions.items || [], message: code };
    } finally {
      this.busy.sessions = false;
      this.broadcastSoon();
    }
  }

  sessionItems() {
    this.senders.renew();
    return this.tracker.visibleItems(this.now(), (id) => this.deviceOnline(id), this.senders).concat(this.specialistItems());
  }

  /**
   * The folders of these sessions that are in a project, or may be (still being asked about): what ran there is the project's.
   * Where Cindy cannot say how it stands with what ran below a project's own folder (tasksInside), that stays a conversation.
   */
  projectFolders(rows) {
    const below = Boolean(this.host && this.host.observe && typeof this.host.observe.sessionStatus === 'function');
    const out = new Set();
    for (const root of new Set(rows.map((r) => projectRootOf(r && r.workingDir)))) {
      const at = this.folders.projectOf(root);
      if (at === null ? this.projects.has(this.folders.unknown(root)) : at && (below || at === root)) out.add(root);
    }
    return out;
  }

  /** This computer's conversations that ran in a folder, for those in a project's folders (tasksInside). */
  noteRows(rows) {
    for (const r of rows) {
      if (!r || !r.id || !isLocal(r)) continue;
      const id = String(r.id);
      const root = r.workspaceKind === 'project' && !sessionGone(r) && opensBy(r) === 'self' ? projectRootOf(r.workingDir) : '';
      if (!root) this.folderRows.delete(id);
      else this.folderRows.set(id, { id, title: typeof r.title === 'string' ? truncateText(r.title, 120) : '', agentKind: r.agentKind, root, lastActivityAt: Date.parse(r.lastActivityAt || r.updatedAt || '') || 0 });
    }
  }

  /** The folders from this one up to the first that is a project, or may be: entries of the projects, the new ones asked about next. */
  wayUp(folder) {
    const out = [];
    for (const f of foldersUp(folder)) {
      if (!this.projects.has(f)) this.projects.set(f, newProject(f));
      out.push(this.projects.get(f));
      if (this.projects.get(f).state !== 'notProject') break;
    }
    return out;
  }

  /**
   * What Cindy said of a folder. When that is news, what ran in it or below is another project's from now on: that one is asked
   * again, and the history counted again.
   */
  learn(folder, is) {
    if (!this.folders.learn(folder, is)) return;
    for (const p of this.projects.values()) p.tasks = p.tasks.filter((t) => !t.inside || this.folders.projectOf(t.inside) === p.path);
    const above = this.projects.get(this.folders.projectOf(folder));
    if (above && above.path !== folder) above.nextAt = 0;
    this.placesMoved = true;
  }

  /** Project roots from the sessions of the last 7 days, newest activity first. The host may end a page early: the cursor is followed. */
  async discoverProjects() {
    const now = this.now();
    let rows = [];
    let cursor = null;
    for (let page = 0; page < DISCOVERY_PAGES; page++) {
      const args = { device: 'local', time_field: 'activity', from: new Date(now - PROJECT_WINDOW_MS).toISOString(), limit: 1000, order: 'desc', include_deleted: false };
      if (cursor) args.cursor = cursor;
      const data = await this.call('list_sessions', args);
      rows = rows.concat(sessionRows(data));
      if (!data || !data.hasMore || !data.nextCursor) break;
      cursor = data.nextCursor;
    }
    const roots = deriveProjectRoots(rows)
      .filter((r) => !r.last || now - r.last <= PROJECT_WINDOW_MS)
      .slice(0, MAX_PROJECTS);
    const keep = new Set();
    for (const r of roots) {
      if (!this.projects.has(r.path)) this.projects.set(r.path, newProject(r.path, await this.projectSince(r, now)));
      for (const p of this.wayUp(r.path)) keep.add(p.path);
    }
    for (const k of [...this.projects.keys()]) if (!keep.has(k)) this.projects.delete(k);
    this.discovery = { state: 'ok', at: now, fails: 0, retryAt: 0, paths: roots.map((r) => r.path) };
    // The same list brings the conversations of the conversation area that the change poll does not reach: taken in right
    // after it (pollSessions).
    await this.loadKeep();
    this.weekRows = rows;
    this.folderRows.clear();
    this.noteRows(rows);
  }

  /** What the owner set in /kv: how long the conversation area keeps its people, and the summaries. Whether the first changed. */
  async loadKeep() {
    if (!this.fetch) return false;
    let ms;
    try {
      const kv = await readKv(this.fetch);
      ms = standaloneKeepMs(kv.keepStandalone);
      this.setSummaryChoices(kv);
      this.setSummaries(summaryMode(kv.summaries));
    } catch (_) {
      return false;
    }
    if (ms === this.tracker.standaloneKeepMs) return false;
    this.tracker.standaloneKeepMs = ms;
    return true;
  }

  /** A page saved its switches. Kept longer: the week's list is read at the next round for the older ones; shorter: those past it go. */
  async prefsChanged() {
    this.notePieces();
    const was = this.tracker.standaloneKeepMs;
    if (!(await this.loadKeep())) return;
    if (this.tracker.standaloneKeepMs > was) this.discovery = { ...this.discovery, soon: true };
    else this.tracker.pruneWide(this.now());
    if (this.sessions.state === 'ok') this.sessions = { ...this.sessions, items: this.sessionItems() };
    this.broadcastSoon();
  }

  // ── Summaries of conversations (summaries/summaries.js) ──

  setSummaries(mode) {
    if (!this.summaries || mode === this.summaryMode) return;
    this.summaryMode = mode;
    this.summaries.setMode(mode).catch(() => {});
  }

  /** Their rules and what they leave out: passed on before the setting itself, so that the first one is already written by them. */
  setSummaryChoices(kv) {
    if (!this.summaries) return;
    this.summaries.setRules(summaryRules(kv.summaryRules));
    const out = summaryExcept(kv.summaryExcept);
    if (out.length === this.summaryOut.size && out.every((k) => this.summaryOut.has(k))) return;
    this.summaryOut = new Set(out);
    this.summaryList = null;
    this.summaries.leftOut(); // and the pages hear of it
  }

  // A task newly accepted can be in a project that is quiet or not known yet: nudge the observer, never the tracker.
  _mcDesk(id, project) {
    if (this.running && project === null) {
      // An isolated checkout belongs to a local conversation.
      if (this.last) this.last.sessions = 0;
      return;
    }
    if (!this.running || !project || !this.hasObserve() || this.observeState === 'denied') return;
    const p = this.projects.get(project) || newProject(project);
    if (p.tasks.some((t) => t.id === id)) return;
    this.projects.set(project, p);
    p.nextAt = -1;
    this.pollTasks().catch(() => {});
  }

  async _mcProjectLinks(data) {
    if (!this.fetch || this.mcProjected === data || !data.active ||
        !data.bindings.some(b => b.issueId && !b.pending && b.connectionId === data.active)) return;
    let complete = false;
    const written = await updateKv(stored => {
      if (!this.multica.enabled || this.multica.data !== data) return null;
      const patch = linkedRequirements(stored, data, this.now());
      if (patch && jsonBytes({ ...stored, ...patch }) > 60000) return null;
      const recorded = patch?.linkedRequirements || stored.linkedRequirements;
      complete = Array.isArray(recorded) && recorded.length === data.bindings.filter(b => b.issueId && b.taskId && !b.pending).length;
      return patch;
    }, { fetchFn: this.fetch, locks: this.locks });
    if (complete && this.multica.data === data) this.mcProjected = data;
    if (written) {
      this.mcRequirementsRev++;
      this.broadcastSoon();
    }
  }

  _mcPrivacyChanged() {
    this.summaryList = null;
    this.mcPrivacyRev++;
    this.summaries?.leftOut();
    if (this.historyCounts) this.countHistory();
    this.broadcastSoon();
  }

  _mcPrivate(id, folder) {
    return this.multica.protectedTask(id) ||
      this.multica.pendingProject(folder || this.history.records.get(id)?.root, { unidentifiedOnly: true });
  }

  /** A file of the plugin's own data folder with JSON in it: { read() → that, null when there is none; write(data) }. */
  dataFile(path) {
    const file = async (req) => {
      const r = await this.host.send({ type: 'fs-request', root: 'data', path, ...req });
      if (r && r.ok) return r;
      // A file that is not there is an empty store (an older Cindy says it in words only).
      if (r && req.op !== 'write' && (r.errorCode === 'NOT_FOUND' || /不存在/.test(String(r.message)))) return null;
      throw coded((r && r.errorCode) || 'STORE_FAILED');
    };
    return {
      read: async () => {
        const r = await file({ op: 'read' });
        return r ? JSON.parse(String(r.content)) : null; // a broken one: a SyntaxError, taken as empty
      },
      write: (data) => file({ op: 'write', content: JSON.stringify(data) }),
    };
  }

  summaryDeps() {
    return {
      ask: (prompt, { maxTokens, expectJson }) => this.host.send({ type: 'cindy-request', kind: 'oneshot_text', prompt, maxTokens, expectJson }),
      excluded: (id) => this._mcPrivate(id),
      history: (args) => this.call('get_chat_history', args),
      sessions: () => this.summarySessions(),
      whole: () => this.listRead(),
      store: this.dataFile(SUMMARY_FILE),
      now: () => this.now(),
      changed: () => this.broadcastSoon(),
    };
  }

  /**
   * This computer's conversations for the summaries: the whole list with what the polls know since. `born`: when it was opened;
   * `n`: its messages, 0 for what a schedule or a buddy's routine opened (the same thing every day, at the owner's cost);
   * `busy`: its agent is at work; `skip`: left out. While it is not known which project a folder is in, any of those above it
   * may be the one left out.
   */
  summarySessions() {
    const now = this.now();
    if (!this.history.fullAt) return [];
    if (this.summaryList && Math.abs(now - this.summaryList.at) < SUMMARY_LIST_MS) return this.summaryList.list;
    const names = new Map((this.companions.items || []).map((c) => [c.id, c.name]));
    const records = new Map(this.history.records);
    for (const [key, e] of this.tracker.rows) {
      if (!isLocal(e.row) || Math.max(e.seenAt || 0, e.wideAt || 0) < this.history.recentAt) continue;
      const r = historyRecord(e.row);
      if (r) records.set(key, r);
      else records.delete(key);
    }
    const atWork = new Set();
    const note = (id, status) => (status === 'running' || status === 'awaiting' ? atWork.add(id) : null);
    for (const p of this.projects.values()) for (const t of p.tasks || []) note(t.id, t.status);
    for (const s of this.sessions.items || []) if (isLocal(s)) note(s.sessionId || s.id, s.status);
    const list = [];
    const keysOf = (s, r) => (s.projectKey && !this.folders.nearest(r.root) ? foldersUp(r.root).flatMap((f) => [`p:${folderKey(f)}`, `b:${companionOfWorkspace(f)}`]) : exceptKeys(s));
    for (const r of records.values()) {
      const s = this.offered(r, names);
      if (s) list.push({ ...s, born: r.at, n: r.auto ? 0 : r.n, busy: atWork.has(r.id), ...(this._mcPrivate(r.id, r.root) || keysOf(s, r).some((k) => this.summaryOut.has(k)) ? { skip: true } : {}) });
    }
    this.summaryList = { at: now, list };
    return list;
  }

  /** The summary of one of this computer's conversations as the page shows it, or undefined. */
  recapOf(id) {
    if (this._mcPrivate(id)) return undefined;
    const r = this.summaries ? this.summaries.get(id) : null;
    return r ? { text: r.summary, made: r.made, ...this.summaries.stagesOf(id) } : undefined;
  }

  /**
   * When a project's first task was opened, if the project is new (office/newcomers.js: its desk is carried in); else null. The
   * week's list alone would make an old project that comes back look new.
   */
  async projectSince(r, now) {
    if (!justMade(r.first, now)) return null;
    try {
      const data = await this.call('list_sessions', { device: 'local', workdir: r.path, to: new Date(r.first - 1).toISOString(), limit: 1, order: 'asc', include_deleted: true });
      return sessionRows(data).length ? null : r.first;
    } catch (_) {
      return null;
    }
  }

  /** Every task the office may draw, those not drawn before they are asked about first, then the active ones, then by latest activity; or those on other computers that answer. */
  originQueue(remote = false) {
    const items = [];
    const live = new Set(['running', 'awaiting', 'error']);
    if (!remote) for (const p of this.projects.values()) for (const t of p.tasks || []) items.push({ id: String(t.id), active: live.has(t.status), at: t.lastActivityAt || 0 });
    for (const s of this.tracker.originSessionIds(remote)) if (!remote || this.deviceOnline(s.id.split('::')[0])) items.push(s);
    items.sort((a, b) => Number(Boolean(b.first)) - Number(Boolean(a.first)) || Number(Boolean(b.active)) - Number(Boolean(a.active)) || b.at - a.at);
    return items.map((i) => i.id);
  }

  /** Who sent which task, as kept by earlier runs. */
  async loadOrigins() {
    if (this.originsLoaded || !this.fetch) return;
    try {
      const kv = await readKv(this.fetch);
      this.tracker.store.load(kv.origins, this.now());
    } catch (_) { /* nothing kept, or unreadable: look everything up again */ }
    this.originsLoaded = true;
  }

  /** New answers go to /kv every 30 s at most, and when the office closes. */
  async saveOrigins(force = false) {
    const st = this.tracker.store;
    if (!this.fetch || !this.originsLoaded || !st.dirty || this.savingOrigins) return;
    const now = this.now();
    if (!force && now - this.originsSavedAt < ORIGIN_SAVE_MS) return;
    this.savingOrigins = true;
    st.dirty = false; // answers that arrive while writing set it again
    try {
      await updateKv({ origins: st.toJSON() }, { fetchFn: this.fetch, locks: this.locks });
      this.originsSavedAt = this.now();
    } catch (_) {
      st.dirty = true; // try again next time
    } finally {
      this.savingOrigins = false;
    }
  }

  /** Looks up who sent what is in `queue`, at most `budget` of it; how many that were. */
  async attributeDelegations(queue = this.originQueue(), budget = ORIGIN_BUDGET, call = (tool, args) => this.call(tool, args)) {
    this.tracker.store.touch(queue, this.now()); // still on the floor: keep their answers fresh
    this.senders.renew();
    // The first user message says it (agentMeta.origin); its text is not kept. The answer never changes.
    const due = this.tracker.originCandidates(queue, budget, this.now());
    for (const id of due) {
      try {
        const data = await call('get_chat_history', { session_ids: [id], roles: ['user'], order: 'asc', limit: 1, include_rewound: false, include_full_history: false });
        const o = originFromHistory(data);
        if (!o) {
          this.tracker.originUnsaid(id, this.now());
          continue;
        }
        const { row } = this.tracker.rows.get(id) || {};
        // An older one says nothing itself, but the list has it come from a buddy's own conversation.
        const said = Boolean(o.companionId || o.sessionId || o.group);
        const sent = (said ? o.sessionId : row && row.parentSessionId) || '';
        const from = sent && this.senders.idFor(row || {}, sent);
        const chat = this.senders.find(from && originKey(from));
        const buddy = chat && (said || chat.chat === 'main') ? chat.companionId : '';
        this.tracker.setOrigin(id, o.companionId || buddy, this.now(), true, said || buddy ? from : '', o.group);
        this.joined.first(id, data.messages[0], said || buddy ? from : '', Date.parse((row && row.createdAt) || '') || 0);
      } catch (_) {
        this.tracker.originFailed(id, this.now());
      }
    }
    return due.length;
  }

  /**
   * Which group chats the buddies' conversations in such are in: a message of each says it, read once (host/senders.js), at most `budget` of
   * them; how many that were.
   */
  async readRooms(budget, remote = false) {
    // Recent messages can all be task receipts or scheduler ticks. The
    // opening group request carries the stable room and thread identities.
    const due = this.senders.unread(budget, remote);
    for (const id of due) {
      let messages = null;
      try {
        const data = await (remote ? this.remoteCall : this.call).call(this, 'get_chat_history', { session_ids: [id], roles: ['user'], order: 'asc', limit: ROOM_ROWS, include_rewound: false, include_full_history: false });
        messages = data.messages || [];
      } catch (_) { /* asked again */ }
      this.laneRead(id, messages);
    }
    if (due.length) this.noteGroups();
    return due.length;
  }

  /** The messages of a buddy's conversation in a group chat were read, null when they could not be: which chat it is in, and for what it was opened. */
  laneRead(id, messages) {
    const before = this.senders.roomOf(id);
    this.senders.noteRoom(id, messages);
    if (!before && this.senders.roomOf(id)) this.piecesAt = 0;
    if (messages) this.joined.lane(id, messages);
  }

  /** The tasks and conversations of this computer that somebody may have given more work (host/handed.js): no team's workers, whose lead does that all the time. */
  handedQueue() {
    const out = [];
    const add = (id, running, at) => {
      const e = this.tracker.rows.get(id);
      out.push({ id, running, at: Math.max(at, (e && Date.parse(e.la)) || 0), mark: e ? `${e.mc} ${e.la} ${at}` : String(at) });
    };
    for (const p of this.projects.values()) for (const t of p.tasks || []) add(String(t.id), t.status === 'running', t.lastActivityAt || 0);
    for (const s of this.tracker.originSessionIds()) if (!s.first && !s.worker) add(s.id, Boolean(s.active), s.at);
    return out;
  }

  /** Who gave them what they are at: a few a round, by where their latest messages came from; no text is kept. */
  async readHandedWork() {
    const items = this.handedQueue();
    this.handed.keep(new Set(items.map((i) => i.id)));
    for (const i of this.handed.due(items, HANDED_BUDGET, this.now())) {
      let work;
      try {
        const data = await this.call('get_chat_history', { session_ids: [i.id], roles: ['user'], from: new Date(this.now() - HANDED_SINCE_MS).toISOString(), order: 'desc', limit: HANDED_ROWS, include_rewound: false, include_full_history: false });
        work = handedIn(data);
        this.joined.later(i.id, data.messages || []);
      } catch (_) { /* asked again later */ }
      this.handed.note(i, work, this.now());
    }
  }

  /** Parents worth checking for sub-agents: running project tasks, and running companions with their chats at work. */
  specialistParents() {
    const out = [];
    for (const p of this.projects.values()) for (const t of p.tasks || []) if (t.status === 'running') out.push({ sessionId: t.id, parent: { kind: 'task', id: t.id } });
    const mains = this.tracker.companionMains();
    for (const c of this.companions.items || []) {
      if (c.status === 'running' && mains.has(c.id)) out.push({ sessionId: mains.get(c.id), parent: { kind: 'companion', id: c.id } });
    }
    const here = new Set((this.companions.items || []).filter((c) => c.status !== 'offline').map((c) => c.id));
    for (const { companionId, ...helps } of this.tracker.chatsAtWork()) {
      const group = this.senders.roomOf(helps.id);
      if (here.has(companionId)) out.push({ sessionId: helps.id, parent: { kind: 'companion', id: companionId, helps: group ? { ...helps, group } : helps } });
    }
    return out;
  }

  async readSpecialists() {
    const parents = this.specialistParents();
    const live = new Set(parents.map((p) => p.sessionId));
    for (const id of this.specialists.parentsTracked()) if (!live.has(id)) this.specialists.forget(id);
    this.specialistParentMap = new Map(parents.map((p) => [p.sessionId, p.parent]));
    if (!parents.length) return;
    // Round-robin so every running parent gets a turn.
    this.cycle = (this.cycle + 1) % 1e9;
    const start = this.cycle % parents.length;
    const pick = [];
    for (let i = 0; i < Math.min(SPECIALIST_BUDGET, parents.length); i++) pick.push(parents[(start + i) % parents.length]);
    for (const p of pick) {
      const from = this.specialists.cursor(p.sessionId) || new Date(this.now() - 20 * 60000).toISOString();
      try {
        // Tool calls only, never their output; newest first, so that the latest state is in the first page.
        const data = await this.call('get_chat_history', { session_ids: [p.sessionId], roles: ['tool_use'], from, order: 'desc', limit: SPECIALIST_ROWS, include_rewound: false, include_full_history: false });
        this.specialists.ingest(p.sessionId, data, this.now());
      } catch (_) { /* best effort */ }
    }
  }

  /**
   * observe gives a task's status but not why: a digest tells the pending question, the error, the last line and how long it
   * ran. A task at work gets one too, for how long it has been idle ("perhaps stuck").
   */
  async readTaskDetails() {
    const now = this.now();
    const live = new Set();
    const want = [];
    for (const p of this.projects.values()) {
      for (const t of p.tasks || []) {
        live.add(t.id);
        if (!['awaiting', 'error', 'done', 'running'].includes(t.status)) continue;
        if (t.status === 'done' && now - (t.lastActivityAt || 0) > 60 * 60000) continue;
        const d = this.taskDetails.get(t.id);
        if (t.status === 'running') {
          if (d && d.status === 'running') {
            const quiet = now - (this.taskQuietSince(t.id) || now);
            if (now - d.at < (d.error ? 60000 : RUNNING_DETAIL_MS) || (!d.error && quiet < RUNNING_DETAIL_MS * 2)) continue;
          }
        } else if (d && d.status === t.status && now - d.at < (t.status === 'done' ? 10 * 60000 : 60000)) continue;
        want.push(t);
      }
    }
    for (const k of [...this.taskDetails.keys()]) if (!live.has(k)) this.taskDetails.delete(k);
    const rank = { error: 0, awaiting: 1, done: 2, running: 3 };
    want.sort((a, b) => rank[a.status] - rank[b.status] || (b.lastActivityAt || 0) - (a.lastActivityAt || 0));
    for (const t of want.slice(0, TASK_DETAIL_BUDGET)) {
      try {
        const d = await this.call('get_task_digest', { session_id: t.id });
        this.taskDetails.set(t.id, { status: t.status, at: this.now(), ...digestToSession(d, this.now()) });
      } catch (e) {
        this.taskDetails.set(t.id, { status: t.status, at: this.now(), error: errorCode(e) });
      }
    }
  }

  specialistItems() {
    const out = [];
    const map = this.specialistParentMap || new Map();
    for (const [sessionId, parent] of map) {
      for (const s of this.specialists.active(sessionId, this.now())) {
        out.push({
          id: `sub:${sessionId}:${s.id}`,
          sessionId,
          role: 'worker',
          kind: 'specialist',
          inferred: true,
          parentId: parent.kind === 'task' ? parent.id : undefined,
          parentCompanionId: parent.kind === 'companion' ? parent.id : undefined,
          helps: parent.helps, // the chat they were called in
          title: s.title || s.type || '',
          subagentType: s.type,
          phase: 'running',
          workingPhase: phaseForTool(s.lastTool),
          startedAt: s.startedAt,
          lastActivityAt: s.lastAt,
        });
      }
    }
    return out;
  }

  // ── Other computers (a slower queue of their own) ──
  deviceOnline(deviceId) {
    const d = this.devices.get(deviceId);
    return !d || (d.available !== false && d.online !== false);
  }

  /** The account's other computers as list_history_devices has them now; the ones it no longer has go. */
  takeDevices(r) {
    const listed = new Set();
    for (const d of (r && r.devices) || []) {
      if (!d || typeof d.deviceId !== 'string' || d.local || d.deviceId === 'local') continue;
      listed.add(d.deviceId);
      const cur = this.devices.get(d.deviceId) || { id: d.deviceId, fails: 0, nextAt: 0, online: true };
      cur.name = typeof d.deviceName === 'string' ? d.deviceName : cur.name || d.deviceId;
      cur.available = d.available !== false;
      this.devices.set(d.deviceId, cur);
    }
    for (const k of [...this.devices.keys()]) if (!listed.has(k)) this.devices.delete(k);
  }

  async pollRemote() {
    if (!this.hasHostCall() || this.busy.remote || !this.discovery.at) return;
    if (this.sessions.state === 'denied' || this.sessions.state === 'unsupported') return;
    this.busy.remote = true;
    const factor = this.factor();
    try {
      let now = this.now();
      if (now - this.devicesAt >= DEVICES_MS * factor) {
        this.devicesAt = now;
        try {
          this.takeDevices(await this.remoteCall('list_history_devices', {}));
        } catch (_) { /* keep what we knew */ }
      }
      for (const dev of this.devices.values()) {
        now = this.now();
        if (!dev.available || now < dev.nextAt) continue;
        try {
          const data = await this.remoteCall('list_sessions', sessionsQuery(now, dev.id, REMOTE_SESSIONS_LIMIT));
          this.tracker.ingest(sessionRows(data, dev.id, dev.name), { projectPaths: new Set(), discoveryReady: true }, this.now());
          dev.online = true;
          dev.fails = 0;
          dev.nextAt = this.now() + REMOTE_SESSIONS_MS * factor;
        } catch (e) {
          this.remoteFailed(dev, errorCode(e));
        }
      }
      // Digests for sessions on other computers: few per round, each at most every 15 s.
      now = this.now();
      const remote = (id, e) => {
        const dev = isLocal(e.row) ? null : this.devices.get(e.row.deviceId);
        return Boolean(dev) && dev.available && dev.online !== false && now - (e.digestAt || 0) >= REMOTE_DIGEST_MIN_MS;
      };
      for (const c of this.tracker.digestCandidates(REMOTE_DIGEST_BUDGET, now, remote)) {
        const e = this.tracker.rows.get(c.id);
        try {
          const d = await this.remoteCall('get_task_digest', { session_id: c.id });
          this.tracker.setDigest(c.id, digestToSession(d, this.now()), this.now());
        } catch (err) {
          const code = errorCode(err);
          this.tracker.setDigest(c.id, { ...(e && e.digest && !e.digest.error ? e.digest : {}), error: REMOTE_DOWN.has(code) ? undefined : code }, this.now());
          if (REMOTE_DOWN.has(code) && e) this.remoteFailed(this.devices.get(e.row.deviceId), code);
        }
      }
      const asked = await this.attributeDelegations(this.originQueue(true), REMOTE_ORIGIN_BUDGET, (tool, args) => this.remoteCall(tool, args));
      await this.readRooms(REMOTE_ORIGIN_BUDGET - asked, true);
      if (this.sessions.state === 'ok') this.sessions = { state: 'ok', items: this.sessionItems() };
    } finally {
      this.busy.remote = false;
      this.broadcastSoon();
    }
  }

  remoteFailed(dev, code) {
    if (!dev) return;
    if (code === 'NOT_FOUND') {
      this.devices.delete(dev.id);
      return;
    }
    dev.fails = (dev.fails || 0) + 1;
    if (REMOTE_DOWN.has(code)) dev.online = false; // drawn greyed out until it answers again
    dev.nextAt = this.now() + backoff(REMOTE_RETRY_MS, dev.fails);
  }

  // ── Project tasks (observe) ──
  /** How long until a project is asked again: busy ones every round, quiet ones less often. */
  projectInterval(p, now) {
    const factor = this.factor();
    const tasks = p.tasks || [];
    if (tasks.some((t) => t.status === 'running' || t.status === 'awaiting')) return 0;
    const newest = tasks.reduce((m, t) => Math.max(m, t.lastActivityAt || 0), 0);
    const age = now - newest;
    const base = age < RECENT_TASK_MS ? QUIET_PROJECT_MS : age < DAY_TASK_MS ? IDLE_PROJECT_MS : EMPTY_PROJECT_MS;
    return base * factor;
  }

  /**
   * A project whose session moved is asked right away, so that quiet ones can be polled rarely. A root not known yet brings
   * discovery forward, or is asked about at once when a known project is above it.
   */
  noteProjectActivity(rows, now) {
    let unknownRoot = false;
    for (const r of rows) {
      // Never drawn, so no reason to look for projects: discovery skips it too, and would run again every half minute.
      if (!r || sessionGone(r) || r.workspaceKind !== 'project' || !isLocal(r)) continue;
      const root = projectRootOf(r.workingDir);
      if (!root) continue;
      const la = Date.parse(r.lastActivityAt || r.updatedAt || '') || 0;
      const p = this.projects.get(this.folders.projectOf(root) || root);
      if (!p) {
        if (!la || now - la >= PROJECT_WINDOW_MS || (this.discovery.paths || []).includes(root)) continue;
        if (this.folders.nearest(root)) this.wayUp(root);
        else unknownRoot = true;
        continue;
      }
      if (la > (p.seenActivity || 0)) {
        if (p.seenActivity && p.state !== 'notProject') p.nextAt = Math.min(p.nextAt || 0, now);
        p.seenActivity = la;
      }
    }
    if (unknownRoot && this.discovery.at && now - this.discovery.at > 30000) this.discovery = { ...this.discovery, soon: true };
  }

  async pollTasks() {
    if (!this.hasObserve()) {
      this.broadcastSoon();
      return;
    }
    if (this.observeState === 'denied' || this.busy.tasks) return;
    this.busy.tasks = true;
    try {
      const now = this.now();
      this.cycle++;
      // Those due, most overdue first, a few per round: each call makes the host look through all tasks. A folder that is no
      // project brings the one above it (wayUp), asked about in the same round.
      const asked = new Set();
      const due = () => [...this.projects.values()].filter((p) => now >= (p.nextAt || 0) && !asked.has(p)).sort((a, b) => (a.nextAt || 0) - (b.nextAt || 0));
      const budget = due().some((p) => p.state === 'unknown') ? TASKS_PER_CYCLE * 2 : TASKS_PER_CYCLE;
      for (let [p] = due(); p && asked.size < budget; [p] = due()) {
        asked.add(p);
        if ((await this.refreshProject(p)) === 'denied') break;
      }
      if (this.placesMoved && this.historyCounts) this.countHistory();
      if (asked.size < budget && this.observeState !== 'denied') await this.askUnsure();
    } finally {
      this.busy.tasks = false;
      this.broadcastSoon();
    }
  }

  /**
   * What ran in a folder of this project below its own: Cindy's list of the project's tasks (`listed`) leaves it out, while its
   * sidebar has it with the project. Null when Cindy did not say how it stands with it.
   */
  async tasksInside(p, listed) {
    const rows = [...this.folderRows.values()].filter((r) => r.root !== p.path && !listed.has(r.id) && this.folders.projectOf(r.root) === p.path).slice(0, 200);
    if (!rows.length) return [];
    try {
      const r = await this.timed('observe', () => this.host.observe.sessionStatus({ sessionIds: rows.map((row) => row.id) }));
      const status = new Map(r.sessions.map((s) => [String(s.id), s.status]));
      return rows.filter((row) => status.has(row.id)).map(({ root, ...t }) => ({ ...t, status: status.get(t.id), inside: root }));
    } catch (_) {
      return null;
    }
  }

  /** One of the folders old conversations ran in (countHistory): is it a project? Only yes or no is kept. */
  async askUnsure() {
    const [folder] = this.unsureFolders;
    if (!folder) return;
    this.unsureFolders.delete(folder);
    try {
      await this.timed('observe', () => this.host.observe.projectTasks({ project: folder }));
      this.learn(folder, true);
    } catch (e) {
      if (errorCode(e) === 'TARGET_UNAVAILABLE') this.learn(folder, false); // anything else: asked again after the next count
    }
  }

  /** One project's tasks: 'ok', 'error' or 'denied' (nothing more is asked until the owner retries). */
  async refreshProject(p) {
    try {
      const r = await this.timed('observe', () => this.host.observe.projectTasks({ project: p.path }));
      const tasks = Array.isArray(r && r.tasks) ? r.tasks : [];
      this.learn(p.path, true);
      const inside = await this.tasksInside(p, new Set(tasks.map((t) => t && String(t.id))));
      const gone = this.tracker.goneIds();
      p.tasks = tasks
        .filter((t) => t && !t.archived) // archived tasks are never drawn (their titles stay here)
        .slice(0, 200)
        .map((t) => ({
          id: String(t.id),
          title: typeof t.title === 'string' ? truncateText(t.title, 120) : '',
          agentKind: t.agentKind,
          status: t.status,
          lastActivityAt: t.lastActivityAt || 0,
        }))
        // When Cindy did not say how those stand: as they were, and the project is asked again sooner.
        .concat(inside || p.tasks.filter((t) => t.inside))
        .filter((t) => !gone.has(t.id)); // nor ones the session list already reports archived, hidden or deleted
      for (const t of p.tasks) this.decorateTask(t);
      p.state = 'ok';
      p.at = this.now();
      p.fails = 0;
      p.missed = inside ? 0 : (p.missed || 0) + 1;
      p.nextAt = p.at + Math.min(this.projectInterval(p, p.at), inside ? Infinity : backoff(PROJECT_RETRY_MS, p.missed));
      delete p.message;
      return 'ok';
    } catch (e) {
      const code = errorCode(e);
      if (code === 'PERMISSION_DENIED') {
        this.observeState = 'denied'; // stays until the owner presses retry
        return 'denied';
      }
      p.at = this.now();
      p.message = code;
      if (code === 'TARGET_UNAVAILABLE') {
        p.state = 'notProject';
        p.tasks = [];
        p.nextAt = p.at + NOT_PROJECT_RETRY_MS;
        this.learn(p.path, false);
        this.wayUp(p.path); // perhaps a folder of one
      } else {
        p.state = 'error';
        p.fails = (p.fails || 0) + 1;
        p.nextAt = p.at + backoff(PROJECT_RETRY_MS, p.fails);
      }
      return 'error';
    }
  }

  /** Sessions the list now reports archived, hidden or deleted leave their project at once, not only when it is asked again. */
  dropGoneTasks() {
    const gone = this.tracker.goneIds();
    if (!gone.size) return;
    for (const p of this.projects.values()) {
      if (p.tasks && p.tasks.some((t) => gone.has(t.id))) p.tasks = p.tasks.filter((t) => !gone.has(t.id));
    }
  }

  /** Whether a task was archived or removed since its project was last asked: Cindy would still open it by its id. */
  async taskGone(id) {
    if (this.tracker.isGone(id)) return true;
    const p = [...this.projects.values()].find((q) => (q.tasks || []).some((t) => t.id === id));
    if (!p || !this.hasObserve()) return false;
    return (await this.refreshProject(p)) === 'ok' && !p.tasks.some((t) => t.id === id);
  }

  /** When a task at work last showed a sign of life (ms), 0 when not known: from the session list and its digest's idle_minutes. */
  taskQuietSince(id) {
    const d = this.taskDetails.get(id);
    const told = d && d.status === 'running' && !d.error && typeof d.idleMinutes === 'number' ? d.at - d.idleMinutes * 60000 : 0;
    return this.tracker.lastMotion(id, told);
  }

  /** Attach digest details and an inferred working phase (from the agent's latest tool call). */
  decorateTask(t) {
    const d = this.taskDetails.get(t.id);
    if (d && d.status === t.status && !d.error) {
      t.detail = {
        question: d.interactions && d.interactions[0] ? d.interactions[0].title : null,
        waitingKind: d.interactions && d.interactions[0] ? d.interactions[0].kind : null,
        errorText: d.errorText || null,
        usageLimit: Boolean(d.usageLimit),
        replyText: d.replyText || null,
        startedAt: d.startedAt || null,
      };
    }
    if (t.status === 'running') {
      const tool = this.specialists.parentTool(t.id, this.now());
      if (tool) t.workingPhase = phaseForTool(tool);
    }
  }

  // ── Open in Cindy ──
  /**
   * Opens what was clicked: a buddy, a task or a conversation of the office's, or a row of the search. A row says when its
   * conversation is archived (a search finds those and Cindy opens them, while on the floor an archived one is gone) and which
   * buddy it belongs to (a buddy's own conversation does not open by its id). `byLink`: the page can follow a link to it instead
   * (host/opening.js), and hears BY_LINK when Cindy has that alone.
   */
  async open(target) {
    try {
      if (!target || typeof target !== 'object') return { ok: false, error: 'INVALID_PARAMS' };
      const sid = (v) => (typeof v === 'string' || typeof v === 'number') && String(v).length > 0 && String(v).length <= 200;
      const idOf = { companion: target.companionId, task: target.taskId, session: target.sessionId }[target.kind];
      if (['companion', 'task', 'session'].includes(target.kind) && !sid(idOf)) return { ok: false, error: 'INVALID_PARAMS' };
      const h = this.host;
      // Only a saved local link may fall back to a same-ID conversation.
      // Never switch computers, guess by title or retry a denied navigation.
      const local = ['task', 'session'].includes(target.kind) && !target.deviceId && !target.archived;
      const linked = () => local && this.multica.enabled && this.multica.data.bindings.some(b =>
        this.multica.receivedTask(b) === idOf && (!b.connectionId || b.connectionId === this.multica.data.active));
      const wasLinked = linked();
      const unavailable = e => ['TARGET_UNAVAILABLE', 'METHOD_NOT_FOUND', 'UNSUPPORTED_CAPABILITY'].includes(errorCode(e));
      const observed = r => {
        if (r?.ok === false || r?.opened === false) throw coded(r.errorCode || r.error || 'TARGET_UNAVAILABLE');
        if ((r?.taskId && r.taskId !== idOf) || (r?.sessionId && r.sessionId !== idOf)) throw coded('STALE');
        return { ok: true };
      };
      // A received task can be opened by its owning plugin even while absent
      // from the observable project list. Never infer ownership from the UI.
      if (local && this.multica.ownsProjectTask(idOf) && typeof h.tasks?.open === 'function' && typeof h.tasks.capabilities === 'function') {
        try {
          const caps = await h.tasks.capabilities();
          if (Array.isArray(caps?.operations) && caps.operations.includes('open')) {
            if (!this.multica.ownsProjectTask(idOf)) return { ok: false, error: 'STALE' };
            const result = await h.tasks.open({ taskId: idOf });
            return result?.opened === true && result.taskId === idOf ? { ok: true } : { ok: false, error: 'TARGET_UNAVAILABLE' };
          }
        } catch (error) {
          if (!unavailable(error)) throw error;
        }
        if (!linked()) return { ok: false, error: 'STALE' };
      }
      if (target.kind === 'companion' && h.companions && typeof h.companions.open === 'function') {
        const args = { companionId: String(target.companionId) };
        if (typeof target.interactionRef === 'string' && target.interactionRef) args.interactionRef = target.interactionRef;
        await h.companions.open(args);
        return { ok: true };
      }
      if (target.kind === 'task' && h.observe && (typeof h.observe.openTask === 'function' ||
          (wasLinked && typeof h.observe.openSession === 'function'))) {
        const id = String(target.taskId);
        if (await this.taskGone(id)) {
          this.broadcastSoon(); // the office lets it go too
          return { ok: false, error: 'ARCHIVED' };
        }
        // openTask takes only what Cindy lists as the project's; what ran in a folder below opens as a conversation.
        const inside = [...this.projects.values()].some((p) => p.tasks.some((t) => t.id === id && t.inside));
        if (wasLinked && !linked()) return { ok: false, error: 'STALE' };
        if (!inside && typeof h.observe.openTask === 'function') {
          try { return observed(await h.observe.openTask({ taskId: id })); }
          catch (error) {
            if (!linked() || !unavailable(error) || typeof h.observe.openSession !== 'function') throw error;
          }
        }
        return observed(await h.observe.openSession({ sessionId: id }));
      }
      if (target.kind === 'session') {
        const args = { sessionId: String(target.sessionId) };
        if (typeof target.deviceId === 'string' && target.deviceId && target.deviceId !== 'local') args.deviceId = target.deviceId;
        const key = args.deviceId ? `${args.deviceId}::${args.sessionId}` : args.sessionId;
        if (this.tracker.isGone(key) && !(target.archived === true && this.isArchived(key))) {
          this.broadcastSoon();
          return { ok: false, error: 'ARCHIVED' };
        }
        const buddy = sid(target.fallbackCompanionId) && h.companions && typeof h.companions.open === 'function' ? String(target.fallbackCompanionId) : '';
        if (h.observe && typeof h.observe.openSession === 'function') {
          try {
            return observed(await h.observe.openSession(args));
          } catch (e) {
            if (errorCode(e) !== 'TARGET_UNAVAILABLE' || !buddy) throw e;
            if (target.byLink === true) return { ok: false, error: 'BY_LINK' };
          }
        }
        // Buddy-made sessions are not navigable by id; open that buddy's conversation instead.
        if (buddy) {
          await h.companions.open({ companionId: buddy });
          return { ok: true, fallback: 'companion' };
        }
      }
      return { ok: false, error: 'UNSUPPORTED_CAPABILITY' };
    } catch (e) {
      return { ok: false, error: errorCode(e) };
    }
  }

  // ── Searching (search/search.js) ──
  /** A search from a view, its arguments checked (host/viewtool.js searchArgs). Nothing of it is stored or logged. Never rejects. */
  async search(a) {
    try {
      if (a.scope === 'names') return this.searchNames(a.q, a);
      return a.chat ? await this.searchChat(a.q, a.chat, a.cursor, a.viewId, a.days) : await this.searchMessages(a.q, a.cursor, a.viewId, a.days);
    } catch (e) {
      return { ok: false, error: searchError(e) };
    }
  }

  /**
   * Buddies, conversations and summaries by name, from memory. `titles` is 'loading' until the whole session list was read once,
   * for the page to ask again. `chats`: conversations the page shows messages of; what of them has no summary yet comes along.
   */
  searchNames(q, { days, timeline = false, cursor, stageSession, chats } = {}) {
    const browse = q === '' && days !== undefined;
    if (!browse && !cleanQuery(q)) return { ok: false, error: 'INVALID_ARGS' };
    const { sessions } = this.knownSessions();
    const buddies = (this.companions.items || []).map((c) => ({ id: c.id, name: c.name, description: c.description, deviceName: c.home && !c.home.isSelf ? c.home.deviceName : '' }));
    // A summary shows its conversation as it is now, and goes with it (deleted, hidden).
    const summaries = [];
    for (const item of this.summaries ? this.summaries.items() : []) {
      if (!isObj(item) || typeof item.id !== 'string' || (stageSession && sessionKey(item) !== stageSession)) continue;
      const s = sessions.get(sessionKey(item));
      if (s || (s === undefined && (item.deviceId || !this.listRead()))) summaries.push({ ...item, ...s });
    }
    const waiting = this.hasHostCall() && !this.history.fullAt && this.history.state !== 'denied' && this.history.state !== 'unsupported';
    const since = searchSince(days, this.now());
    const token = hashStr(JSON.stringify([q, days || 0, timeline, stageSession])).toString(36);
    const page = cursor && /^([a-z0-9]+):(\d{1,8}):(\d{1,8})$/.exec(cursor);
    if (cursor && (!page || page[1] !== token)) return { ok: false, error: 'INVALID_ARGS' };
    const i = page ? +page[2] : 0, j = page ? +page[3] : 0;
    const n = browse ? 40 : GROUP_MAX.sessions;
    const out = {
      ok: true, q,
      buddies: timeline || cursor ? [] : searchBuddies(buddies, q),
      sessions: timeline ? [] : searchSessions(sessions.values(), q, n + 1, { since, browse, offset: i }),
      summaries: searchSummaries(summaries, q, GROUP_MAX.summaries + 1, { since, browse, timeline, offset: j }),
      titles: waiting ? 'loading' : 'ok',
      ...(chats ? { missing: this.missingIn(chats) } : {}),
    };
    let more = out.sessions.length > n || out.summaries.length > GROUP_MAX.summaries;
    out.sessions.length = Math.min(n, out.sessions.length);
    out.summaries.length = Math.min(GROUP_MAX.summaries, out.summaries.length);
    for (const row of [...out.sessions, ...out.summaries]) this.markArchived(row, sessionKey({ id: row.target.sessionId, deviceId: row.target.deviceId }));
    // Preserve offsets when the byte budget splits a page before its row limit.
    while (jsonBytes(out) > ANSWER_BYTES - 96) {
      const list = [out.sessions, out.summaries, out.buddies].sort((a, b) => b.length - a.length)[0];
      if (!list.length) break;
      list.pop();
      more = true;
    }
    if (more && (out.sessions.length || out.summaries.length)) out.nextNames = `${token}:${i + out.sessions.length}:${j + out.summaries.length}`;
    return out;
  }

  /** What was said in these conversations that is in no summary: { [session id]: [[from, to]] }, without those that miss nothing. */
  missingIn(ids) {
    const out = {};
    for (const id of new Set(ids)) {
      const gaps = this.summaries?.missing?.(id);
      if (gaps?.length) out[id] = gaps;
    }
    return out;
  }

  /** Whether this computer's whole session list is in memory: a session it does not have is deleted or hidden. */
  listRead() {
    return Boolean(this.history.fullAt) && !this.history.partial;
  }

  /**
   * The sessions the search may offer: this computer's whole list, and every computer's latest from the polls, which know of
   * changes since. { sessions: Map sessionKey → the session, or null for one not offered (deleted, hidden, a team worker's, a
   * review's); names: Map buddy id → name }.
   */
  knownSessions() {
    const names = new Map((this.companions.items || []).map((c) => [c.id, c.name]));
    const sessions = new Map();
    for (const r of this.history.soFar()) sessions.set(r.id, this.offered(r, names));
    for (const [key, e] of this.tracker.rows) {
      const deviceId = isLocal(e.row) ? '' : e.row.deviceId;
      // A computer no longer the owner's; and on this one, the whole list may have been read since.
      if (deviceId ? !this.devices.has(deviceId) : Math.max(e.seenAt || 0, e.wideAt || 0) < this.history.recentAt) continue;
      const r = historyRecord(e.row);
      sessions.set(key, r && this.offered(r, names, deviceId));
    }
    return { sessions, names };
  }

  /** A record of host/stats.js with the project its folder is in, as far as that is known (host/folders.js); its own folder otherwise. */
  placed(r) {
    const root = r.task && r.root ? this.folders.nearest(r.root) : '';
    return root && root !== r.root ? { ...r, root, buddy: r.buddy || companionOfWorkspace(root) || '' } : r;
  }

  /** A session as search/search.js has it, from a record of host/stats.js; null when the office could not open it. */
  offered(r, names, deviceId = '') {
    if (!deviceId) r = this.placed(r);
    // A conversation a buddy started, or a task in its own folder, stands under the buddy and falls back to it; a task in a
    // project stays the project's.
    const own = r.opens === 'buddy';
    const buddy = r.buddy || (!r.task && !deviceId && this.tracker.originOf(r.id)) || '';
    const there = names.has(buddy) || (Boolean(buddy) && this.companions.state !== 'ok'); // not known yet: taken as there
    if (!r.opens || (own && !there)) return null; // opens through a buddy who is gone, or hidden in Cindy
    const place = {};
    if (r.task && r.root && !companionOfWorkspace(r.root)) place.project = baseName(r.root);
    if (deviceId) place.device = (this.devices.get(deviceId) || {}).name || deviceId;
    if (names.get(buddy)) place.buddy = names.get(buddy);
    const s = { id: ownId(r.id, deviceId), title: r.title, at: r.last };
    // Separate projects whose folders have the same name without sending their paths to the view.
    if (place.project) s.projectKey = folderKey(r.root);
    if (deviceId) s.deviceId = deviceId;
    if (Object.keys(place).length) s.place = place;
    if (there) s.buddyId = buddy;
    return s;
  }

  /** An archived conversation left the office, but a search finds it as Cindy's own does: its row says so. `key`: sessionKey. */
  markArchived(row, key) {
    if (this.isArchived(key)) row.target.archived = true;
    return row;
  }

  /** Whether the latest session list has this session archived (not deleted, not hidden). */
  isArchived(key) {
    const e = this.tracker.rows.get(key);
    return Boolean(e && e.row.status === 'archived' && !e.row.hiddenAt);
  }

  /** A view's new search in what was said: the one it had going on is not worth going on with any more. */
  beginSearch(viewId) {
    this.endSearch(viewId);
    let drop = null;
    const dropped = new Promise((_, reject) => { drop = reject; });
    dropped.catch(() => {}); // nobody may be waiting for it
    const search = { from: this.now(), until: this.now() + SEARCH_MS, over: false, dropped, drop };
    this.searching.set(viewId, search);
    return search;
  }

  /**
   * Overtaken by a newer one, or the view is gone: what is still to come is not asked. The call under way keeps its line a
   * moment longer: Cindy's database takes one thing after the other, so the next search would only wait behind it there.
   */
  endSearch(viewId) {
    const search = this.searching.get(viewId);
    if (!search) return;
    this.searching.delete(viewId);
    search.over = true;
    this.setTimeout(() => search.drop(coded('OVERTAKEN')), SEARCH_HOLD_MS);
  }

  /**
   * What was said, found by Cindy's own search of the whole history, here and on every other computer that is on, a page at a
   * time: { ok: true, q, messages (rows, the best first), next (the cursor, null at the end), offline (names of the computers
   * not searched), history: 'ok', missing (missingIn) } or { ok: false, error }. Another computer that does not answer spoils
   * nothing; this one failing fails the search.
   */
  async searchMessages(q, cursor = null, viewId = '', days = 0) {
    const query = cleanQuery(q);
    const from = cursor ? readCursor(cursor, query) : null;
    if (!query || (cursor && !from)) return { ok: false, error: 'INVALID_ARGS' };
    if (!this.hasHostCall() || this.sessions.state === 'unsupported') return { ok: false, error: 'UNSUPPORTED' };
    if (this.sessions.state === 'denied') return { ok: false, error: 'PERMISSION_DENIED' }; // until the owner presses retry
    const search = this.beginSearch(viewId);
    search.since = searchSince(days, this.now());
    try {
      const { parts, off } = from || (await this.searchParts(search));
      const messages = await this.searchRows(search, parts, query, this.knownSessions());
      const unsearched = marksIn(off);
      for (const p of parts) if (p.failed) unsearched.add(markOf(p.id));
      const next = pageCursor(query, parts, [...unsearched].join(''));
      const offline = [...this.devices.values()].filter((d) => unsearched.has(markOf(d.id))).slice(0, 20).map((d) => truncateText(d.name || d.id, 60));
      const missing = this.missingIn(messages.filter((m) => !m.target.deviceId).map((m) => m.target.sessionId));
      return { ok: true, q, messages, next, offline, history: 'ok', missing };
    } catch (e) {
      return { ok: false, error: searchError(e) };
    } finally {
      if (this.searching.get(viewId) === search) this.searching.delete(viewId);
    }
  }

  /**
   * What was said with these words in one conversation (`chat`: sessionKey), the latest first and nothing left out
   * (search/chatsearch.js). Answers like searchMessages; a page may be empty and still have a `next`.
   */
  async searchChat(q, chat, cursor = null, viewId = '', days = 0) {
    const query = cleanQuery(q);
    const cut = chat.indexOf('::');
    const deviceId = cut < 0 ? '' : chat.slice(0, cut);
    const id = cut < 0 ? chat : chat.slice(cut + 2);
    const [, any, before] = /^(any:)?([1-9]\d{0,14})$/.exec(cursor || '') || []; // chatHits
    if (!query || !id || (cut >= 0 && !DEVICE_RE.test(deviceId)) || (cursor && !before)) return { ok: false, error: 'INVALID_ARGS' };
    if (!this.hasHostCall() || this.sessions.state === 'unsupported') return { ok: false, error: 'UNSUPPORTED' };
    if (this.sessions.state === 'denied') return { ok: false, error: 'PERMISSION_DENIED' };
    const line = `${viewId}\n${chat}`; // beside the view's search of all of them
    const search = this.beginSearch(line);
    const metas = {};
    const ask = async (text, o) => {
      const a = await this.askHistory(search, deviceId, { ...o, query: text, ids: [id] });
      Object.assign(metas, a.metas);
      return a;
    };
    try {
      const late = () => this.now() - search.from > SEARCH_FILL_MS;
      const { hits, next, any: some } = await chatHits({ ask, query, since: searchSince(days, this.now()), before: Number(before || 0), any: Boolean(any), now: this.now(), late });
      const worth = await this.worthShowing(search, deviceId, hits, metas, this.knownSessions());
      const messages = worth.sort((a, b) => b.at - a.at).map(({ session, ...hit }) => this.markArchived(messageRow(hit, session, query), sessionKey(session)));
      return { ok: true, q, messages, next: next && (messages.length || !hits.length) ? (some ? 'any:' : '') + next : null, offline: [], history: 'ok', missing: deviceId ? {} : this.missingIn([id]) };
    } catch (e) {
      return { ok: false, error: searchError(e) };
    } finally {
      if (this.searching.get(line) === search) this.searching.delete(line);
    }
  }

  /**
   * Where a new search looks: { parts (pageCursor), off (marks of the computers left out) }. The office asks every minute which
   * computers there are; a search right after it opened asks itself.
   */
  async searchParts(search) {
    if (!this.devicesAt) {
      try {
        this.takeDevices(await this.searchCall(search, '', 'list_history_devices', {}, SEARCH_DEVICES_MS));
      } catch (e) {
        if (search.over) throw e; // else: this computer only, as before the office knows of others
      }
    }
    const parts = [{ id: '', at: '', seen: '' }];
    let off = '';
    for (const dev of this.devices.values()) {
      if (parts.length <= SEARCH_OTHERS && this.searchable(dev)) parts.push({ id: dev.id, at: '', seen: '' });
      else off += markOf(dev.id);
    }
    return { parts, off };
  }

  /** Whether another computer is worth asking: on, as far as anyone knows, and it did not just leave a search waiting. */
  searchable(dev) {
    return Boolean(dev) && dev.available !== false && dev.online !== false && DEVICE_RE.test(dev.id) && !(this.now() - dev.unsearchedAt < SEARCH_REST_MS);
  }

  /**
   * The rows of one page, the best of every computer's hits. `parts` are left as they are after it, for pageCursor. A computer
   * with no hits left to compare but more to come is asked first, so that the order is right across computers.
   */
  async searchRows(search, parts, query, known) {
    const rows = [];
    let room = ANSWER_BYTES - ANSWER_SPARE;
    let short = false; // a computer stopped answering half-way: the page ends with what there is
    // Of the conversations gone through together none is left for the next page: it would be a later one than some here.
    const halfway = () => parts.some((p) => /^chats:\d*:./.test(p.next || '') || (CHATS_RE.test(p.at) && p.hits && p.hits.length));
    while (rows.length < GROUP_MAX.messages || halfway()) {
      const empty = parts.filter((p) => !p.failed && (!p.hits || (!p.hits.length && p.next)));
      if (empty.length) {
        const through = (p) => CHATS_RE.test(p.next || p.at); // conversation by conversation: quick ones, on this computer
        if (short || empty.some((p) => (p.rounds || 0) >= (through(p) ? SEARCH_CHAT_ROUNDS : SEARCH_ROUNDS)) ||
          (rows.length >= SEARCH_ENOUGH && !empty.every(through)) || (rows.length && this.now() - search.from > SEARCH_FILL_MS)) break;
        for (const p of empty) p.rounds = (p.rounds || 0) + 1;
        await Promise.all(empty.map((p) => this.searchPart(search, p, query, known).catch((e) => {
          if (search.over || (!p.id && !rows.length)) throw e;
          // With rows to show already, the page ends here: the next one asks this computer again.
          if (rows.length) short = true;
          else p.failed = true;
        })));
        if (search.over) throw coded('OVERTAKEN');
        continue;
      }
      // Every computer's hits are in order: the best of all is the first of one of them.
      const part = parts.filter((p) => !p.failed && p.hits.length).sort((a, b) => betterHit(a.hits[0], b.hits[0]))[0];
      if (!part) break; // the end
      const { session, ...hit } = part.hits[0];
      const row = this.markArchived(messageRow(hit, session, query), sessionKey(session));
      const bytes = jsonBytes(row) + 1;
      if (bytes > room && rows.length) break; // for the next page
      part.hits.shift();
      part.seen = (part.seen + markOf(hit.id)).slice(-SEEN_MARKS * MARK_CHARS);
      if (bytes > room) continue; // (no row is that long)
      room -= bytes;
      rows.push(row);
    }
    return rows;
  }

  /**
   * Asks one computer for its next hits: part.hits, those worth a row and not shown yet; part.at, the page they are from;
   * part.next, the cursor after it, '' at the end. Throws when that computer does not answer.
   */
  async searchPart(search, part, query, known) {
    const at = part.hits ? part.next : part.at;
    const dev = part.id ? this.devices.get(part.id) : null;
    if (part.id && !this.searchable(dev)) throw coded('REMOTE_UNAVAILABLE'); // gone off since the page before
    const chats = part.id ? null : this.chatsLeft(at, search.since, known);
    if (chats && !chats.ids.length) {
      Object.assign(part, { hits: [], at, next: '' });
      return;
    }
    const ask = { query, ids: chats && chats.ids, from: search.since, cursor: chats ? '' : at, limit: chats ? POOL : GROUP_MAX.messages };
    let a = null;
    try {
      if (chats && chats.alone) {
        const hit = await oneHit({ ask: (text, o) => this.askHistory(search, '', { ...ask, ...o, query: text }), query, since: search.since });
        a = { hits: hit ? [hit] : [], full: false, next: '', metas: {} };
      } else a = await this.askHistory(search, part.id, ask);
    } catch (e) {
      if (dev && !search.over) dev.unsearchedAt = this.now();
      throw e;
    }
    // A cursor Cindy does not know any more (it says so) brings the first page again: take it as the end.
    if (at && !chats && a.warning) Object.assign(a, { hits: [], next: '' });
    const seen = marksIn(part.seen);
    let hits = a.hits.filter((m) => !seen.has(markOf(m.id)));
    part.next = a.next;
    // Cindy may be holding some back, by how often the words are in them: whole conversations would be missing.
    // So which of them have the words is found out; what was said in each is asked when it is looked into.
    const many = !part.id && !chats && a.full && Boolean(this.history.fullAt);
    if (chats || many) {
      const terms = queryTerms(query);
      const fits = (m) => many || Boolean(matchRanges(m.text, terms));
      const best = new Map();
      for (const m of hits) if (!best.has(m.sessionId) && fits(m)) best.set(m.sessionId, m);
      hits = [...best.values()];
      part.next = many ? 'chats::' : chats.after(a.full || a.next ? a.hits.filter(fits).map((m) => m.sessionId) : null);
    }
    part.hits = await this.worthShowing(search, part.id, hits, a.metas, known);
    part.at = at;
  }

  /**
   * One question to Cindy's search of a computer's history: { hits (foundMessage), size (how many it gave), full (poolFull),
   * next ('' at the end), metas (their sessions), warning }.
   */
  async askHistory(search, deviceId, { query, ids = null, from = 0, to = 0, cursor = '', limit = POOL }) {
    const args = { device: deviceId || 'local', query, roles: [...SEARCH_ROLES], context_radius: 0, limit };
    if (ids) args.session_ids = ids;
    if (from) args.from = new Date(from).toISOString();
    if (to) args.to = new Date(to).toISOString();
    if (cursor) args.cursor = cursor;
    const page = searchPage(await this.searchCall(search, deviceId, 'search_chat_history', args, deviceId ? SEARCH_REMOTE_MS : SEARCH_LOCAL_MS), deviceId);
    const next = page.hasMore && typeof page.nextCursor === 'string' && page.nextCursor !== cursor ? page.nextCursor : '';
    return { hits: page.hits.map((h) => foundMessage(h, deviceId)).filter(Boolean), size: page.hits.length, full: poolFull(page), next, metas: isObj(page.sessions) ? page.sessions : {}, warning: page.warning };
  }

  /**
   * This computer's conversations still to be gone through, by a cursor of after() ('chats::' at the start), or null for another
   * kind of cursor: { ids (the next few), alone (only this one is asked about, oneHit), after(came) → the next cursor, '' at the
   * end }. `came`: null when the answer was all there is; else those that turned out to have the words, as some may have been
   * held back: the others are asked about again, and when there were none, one by one.
   */
  chatsLeft(at, since, known) {
    const m = CHATS_RE.exec(at);
    if (!m) return null;
    const [, before, marks, alone] = m;
    const list = [...known.sessions.values()].filter((s) => s && !s.deviceId && (!before || s.at < Number(before))).sort((a, b) => b.at - a.at || (a.id < b.id ? -1 : 1));
    // Last active before the days looked at: hardly any has something said since (what an agent writes by itself is
    // no activity to Cindy), so many are asked about at once.
    let n = Math.min(list.length && list[0].at < since ? POOL : SEARCH_CHATS, list.length);
    while (n < Math.min(POOL, list.length) && list[n].at === list[n - 1].at) n++; // those of one moment together: the next ones are before it
    const done = marksIn(marks);
    const left = list.slice(0, n).map((s) => s.id).filter((id) => !done.has(markOf(id)));
    const ids = alone ? left.slice(0, 1) : left;
    return {
      ids,
      alone: Boolean(alone),
      after: (came) => {
        const here = alone ? ids : came && left.filter((id) => came.includes(id));
        if (here && here.length < left.length) return `chats:${before}:${marks}${here.map(markOf).join('')}${alone || !here.length ? '!' : ''}`;
        return n < list.length ? `chats:${list[n - 1].at}:` : '';
      },
    };
  }

  /**
   * The hits whose conversation the office can open, each with it (`session`). Cindy's search also finds what was said in deleted
   * and hidden ones and by a team's workers, and does not tell: memory decides, then Cindy itself is asked (openable).
   */
  async worthShowing(search, deviceId, hits, metas, known) {
    const found = new Map(); // session id → the session, or null
    const unsure = [];
    for (const m of hits) {
      if (found.has(m.sessionId)) continue;
      const meta = isObj(metas[m.key]) ? metas[m.key] : {};
      const title = typeof meta.title === 'string' ? meta.title : '';
      let s = known.sessions.get(sessionKey({ id: m.sessionId, deviceId }));
      if (s === undefined) {
        s = this.metaSession(m.sessionId, meta, title, deviceId, known.names);
        if (s && opensBy(meta) === 'self') unsure.push(m.sessionId);
        else if (s && !deviceId && this.listRead()) s = null; // a buddy's, and not in the list: deleted or hidden
      } else if (s && title) s = { ...s, title };
      found.set(m.sessionId, s);
    }
    const said = await this.openable(search, unsure, deviceId);
    for (const id of unsure) if (said.has(id) ? !said.get(id) : !deviceId && this.listRead()) found.set(id, null);
    return hits.filter((m) => found.get(m.sessionId)).map((m) => ({ ...m, session: found.get(m.sessionId) })).sort(betterHit);
  }

  /** A session the office knows only from a search's answer: { title, workingDir, source, companion }. */
  metaSession(id, meta, title, deviceId, names) {
    const root = projectRootOf(meta.workingDir);
    const buddy = opensBy(meta) === 'buddy' ? meta.companion.id : companionOfWorkspace(root) || '';
    const task = Boolean(root) && !OWN_FOLDER_RE.test(root) && baseName(root) !== id;
    return this.offered({ id, title, last: undefined, task, root, buddy, opens: opensBy(meta) }, names, deviceId);
  }

  /**
   * Whether Cindy would open each of these conversations by its id: Map id → true or false, without those it does not say it of.
   * observe.sessionStatus names no deleted, hidden, worker's or review's one. Kept a few minutes.
   */
  async openable(search, ids, deviceId) {
    const keyOf = (id) => sessionKey({ id, deviceId });
    const kept = (id) => {
      const k = this.openables.get(keyOf(id));
      return k && this.now() - k.at < OPENABLE_KEEP_MS ? k : null;
    };
    const ask = ids.filter((id) => !kept(id));
    const o = this.host.observe;
    const left = search.until - this.now();
    if (ask.length && !search.over && left > 0 && this.observeState !== 'denied' && o && typeof o.sessionStatus === 'function') {
      try {
        const r = await this.timed('observe', () => o.sessionStatus({ sessionIds: ask, ...(deviceId ? { deviceId } : {}) }), Math.min(SEARCH_CHECK_MS, left), true);
        const named = new Set(r.sessions.map((s) => s.id));
        for (const id of ask) {
          this.openables.delete(keyOf(id)); // the latest last: the oldest go first
          this.openables.set(keyOf(id), { open: named.has(id), at: this.now() });
        }
      } catch (_) { /* an older Cindy there, or no answer in time: it does not say */ }
    }
    const said = new Map();
    for (const id of ids) if (kept(id)) said.set(id, kept(id).open);
    while (this.openables.size > OPENABLE_KEPT) this.openables.delete(this.openables.keys().next().value);
    return said;
  }

  /**
   * The link to a message the search found, for the title-bar view (host/apphost.js openLink): { ok: true, url, message (false:
   * only to its conversation) } or { ok: false, error }. A link needs the message's clientId, which the search does not say: it is
   * looked up by its time.
   */
  async messageLink(target) {
    const t = linkTarget(target);
    if (!t) return { ok: false, error: 'INVALID_ARGS' };
    if (!this.hasHostCall() || this.sessions.state === 'unsupported') return { ok: false, error: 'UNSUPPORTED' };
    if (this.sessions.state === 'denied') return { ok: false, error: 'PERMISSION_DENIED' };
    const key = `${sessionKey({ id: t.sessionId, deviceId: t.deviceId })}\n${t.id}`;
    const link = this.links.get(key) || this.findLink(t);
    this.links.delete(key); // the last one asked for is the last to go
    this.links.set(key, link);
    while (this.links.size > LINKS_KEPT) this.links.delete(this.links.keys().next().value);
    const r = await link;
    if (!r.message && this.links.get(key) === link) this.links.delete(key); // not found this time: looked up again
    return r;
  }

  /** Look a message up by its time and make its link (messageLink). Never rejects. */
  async findLink(t) {
    const until = this.now() + LINK_MS;
    const at = (ms) => new Date(ms).toISOString();
    const args = { session_ids: [sessionKey({ id: t.sessionId, deviceId: t.deviceId })], roles: [t.role], from: at(t.at), to: at(t.at + 1), order: 'asc', limit: 50, include_rewound: false, include_full_history: false };
    try {
      let row = null;
      let cursor = null;
      for (let page = 0; page < LINK_PAGES && !row; page++) {
        // In no line: the owner just clicked, and it is one small look.
        const data = await this.hostTool('get_chat_history', cursor ? { ...args, cursor } : args, (go) => go(Math.max(1, until - this.now()), true));
        row = (Array.isArray(data.messages) ? data.messages : []).find((m) => isObj(m) && m.id === t.id);
        if (!data.hasMore || !data.nextCursor || data.nextCursor === cursor) break;
        cursor = data.nextCursor;
      }
      const clientId = row && typeof row.clientId === 'string' ? row.clientId : '';
      return { ok: true, url: sessionUrl(t, clientId), message: Boolean(clientId) };
    } catch (e) {
      return { ok: false, error: searchError(e) };
    }
  }

  /**
   * What a group chat said that a session is at, for the page the owner sees it on, and the way to it (host/asked.js): { ok: true, asked: { by, text,
   * at, group, itself, url, open } or null }. `open`: the target for a page that cannot follow links. Never rejects.
   */
  async asked(id) {
    const until = this.now() + LINK_MS;
    const iso = (ms) => new Date(ms).toISOString();
    try {
      const r = await askedOf(id, {
        now: this.now, sender: (x) => this.senders.of(x), lane: (x) => chatOf(this.tracker.rows.get(x)?.row) === 'group',
        read: async (x, { from, to, ...args }) => {
          const data = await this.hostTool('get_chat_history', { session_ids: [x], ...args, ...(from ? { from: iso(from) } : {}), ...(to ? { to: iso(to) } : {}), include_rewound: false, include_full_history: false }, (go) => go(Math.max(1, until - this.now()), true));
          return data.messages || [];
        },
      });
      if (!r) return { ok: true, asked: null };
      const { id: at, message, ...asked } = r;
      const [sessionId, deviceId] = at.split('::').reverse();
      const row = this.tracker.rows.get(at)?.row;
      const open = { kind: 'session', sessionId, ...(deviceId ? { deviceId } : {}), ...(chatOf(row) ? { fallbackCompanionId: row.companion.id } : {}) };
      return { ok: true, asked: { ...asked, url: sessionUrl(open, message), open } };
    } catch (e) {
      return { ok: false, error: errorCode(e) };
    }
  }

  // ── Sounds (office/sounds.js) ──
  /** Whether a page may play its sound: not when muted (read now: muting in one page silences the other at once), and one page only. */
  async sound(kind) {
    if (!SOUND_KINDS.includes(kind)) return { ok: false, error: 'INVALID_PARAMS' };
    if (!this.soundGate) this.soundGate = new SoundGate();
    // The gate is only used up once the sound will really play, below.
    if (!this.soundGate.wouldAllow(kind, this.now())) return { ok: true, play: false };
    if (this.fetch) {
      try {
        const kv = await readKv(this.fetch);
        if (kv && kv.muted === true) return { ok: true, play: false, muted: true };
      } catch (_) { /* unreadable: the page that asked was not muted */ }
    }
    return { ok: true, play: this.soundGate.allow(kind, this.now()) };
  }

  // ── History: the desks' counts and the year's report (host/stats.js) ──
  /** Read what is due of the session list; count again when it changed. */
  async refreshHistory() {
    const changed = await this.history.refresh();
    if (changed) this.countHistory();
    this.broadcastSoon();
  }

  /** The desks' counts, and the reports of this year and the last. */
  countHistory() {
    this.placesMoved = false;
    const records = new Map();
    const folders = [];
    for (const [id, r] of this.history.records) {
      records.set(id, this.placed(this._mcPrivate(id, r.root) ? { ...r, title: '' } : r));
      if (r.task && r.root) folders.push(r.root);
    }
    // The projects are asked about for what was active this week (discoverProjects); these, once, for the rest.
    this.unsureFolders = new Set([...this.folders.unsure(folders)].filter((f) => !this.projects.has(f)));
    const originOf = (id) => this.tracker.originOf(id);
    const names = new Map((this.companions.items || []).map((c) => [c.id, c.name]));
    const nameOf = (id) => names.get(id) || '';
    const year = new Date(this.now()).getFullYear();
    const reports = {};
    this.historyPicks = new Map();
    for (const y of [year, year - 1]) {
      const picks = [];
      const r = yearReport(records, y, { originOf, nameOf, picks });
      if (r) reports[y] = r;
      this.historyPicks.set(y, picks);
    }
    this.historyCounts = { at: this.now(), desks: deskCounts(records, originOf), reports };
  }

  /**
   * The sessions a report names by their title are looked at again: one deleted or hidden is dropped and the year counted anew,
   * and those it then names in turn. Resolves to { ok: true, changed, report } or { ok: false, error }.
   */
  async checkReport(year) {
    if (!Number.isSafeInteger(year)) return { ok: false, error: 'INVALID_ARGS' };
    if (!this.historyCounts) return { ok: true, changed: false, report: null }; // nothing counted yet: no titles
    const before = JSON.stringify(this.historyCounts.reports[year] || null);
    const checked = new Set();
    try {
      for (let round = 0; round < CHECK_ROUNDS; round++) {
        const picks = (this.historyPicks.get(year) || []).filter((r) => !checked.has(r.id));
        if (!picks.length) break;
        await this.history.verify(picks);
        for (const r of picks) checked.add(r.id);
        this.countHistory(); // a title may have changed too
      }
      if ((this.historyPicks.get(year) || []).some((r) => !checked.has(r.id))) return { ok: false, error: 'NOT_CHECKED' };
    } catch (e) {
      return { ok: false, error: errorCode(e) };
    }
    const report = this.historyCounts.reports[year] || null;
    const changed = JSON.stringify(report) !== before;
    if (changed) this.broadcastSoon();
    return { ok: true, changed, report };
  }

  /** The snapshot's stats (office/history.js): the reports, and the counts of the buddies and projects the office shows. */
  statsPart() {
    if (!this.hasHostCall()) return { state: 'unsupported' };
    const h = this.history;
    const c = this.historyCounts;
    if (!c) return { state: h.state === 'ok' ? 'loading' : h.state };
    const buddies = {};
    for (const item of this.companions.items || []) {
      const v = c.desks.buddies.get(item.id);
      if (v) buddies[item.id] = v;
    }
    const projects = {};
    for (const p of this.shownProjects()) {
      const v = c.desks.projects.get(p.path);
      if (v) projects[p.path] = v;
    }
    return { state: 'ok', at: c.at, buddies, projects, reports: c.reports };
  }

  // ── Group chats ──
  /**
   * The buddies the groups are read for, by id: those with a conversation in a group chat, on the floor (host/sessions.js groupLane) or
   * quiet since, as a requirement can be handed out there, and those who sent something from one.
   */
  laneBuddies() {
    const out = new Set([...this.groupWork.buddies, ...this.senders.lanes().map((c) => c.companionId)]);
    for (const s of this.sessions.items || []) if (s && s.groupLane === true) out.add(typeof s.companionId === 'string' ? s.companionId : '');
    return out;
  }

  readGroups() {
    this.noteGroups(); // a buddy's last conversation in a group may have just gone
    return this.groupChats.tick(this.laneBuddies());
  }

  /** Whether Cindy gives the plugin its group chats now; one that cannot say does not. */
  async groupsReadable() {
    const h = this.host && this.host.host;
    if (!h || typeof h.capabilities !== 'function') return false;
    const caps = await withTimeout(Promise.resolve().then(() => h.capabilities()), CALL_TIMEOUT_MS, this.setTimeout, this.clearTimeout);
    return isObj(caps) && caps.ok !== false && Array.isArray(caps.hostTools) && caps.hostTools.some((g) => isObj(g) && g.group === 'groups-read' && g.available === true);
  }

  groupsPart() {
    return withAsked(this.groupChats.part(this.laneBuddies().size > 0), this.groupWork.asked);
  }

  /** The views get a snapshot when the group chats in it would not be the ones they last heard of. */
  noteGroups() {
    const json = JSON.stringify(this.groupsPart());
    if (json === this.groupsJson) return;
    this.groupsJson = json;
    this.broadcastSoon();
  }

  // ── Requirements (requirements/) ──
  /** What the requirements' page asks (host/viewtool.js reqArgs). Never rejects. */
  async requirement(a) {
    try {
      if (a.op === 'req-info') {
        const items = Object.fromEntries([...await this.book.info()].map(([id, item]) => [id, tellItem(item)]));
        return { ok: true, rev: this.book.infoRev, items, pieces: Object.fromEntries(this.book.pieces), start: typeof this.host?.targets?.send === 'function' ? await this.tellStart() : null };
      }
      if (a.op === 'req-start') {
        await this.chooseStart(a);
        return { ok: true, start: await this.tellStart() };
      }
      if (a.op === 'req-text') await this.book.edit(a.id, () => ({ text: a.text }));
      const r = a.op === 'req-send' ? await this.handouts.send(a) : { ok: true };
      return r.ok ? { ok: true, rev: this.book.infoRev } : r;
    } catch (e) {
      return { ok: false, error: errorCode(e) };
    }
  }

  /** Looks whether what was handed out was read and answered (requirements/handout.js), at most `budget` lookups; how many it took. */
  async followHandouts(budget) {
    try {
      return this.fetch ? Math.min(budget, await this.handouts.follow(budget)) : 0;
    } catch (_) {
      return 0; // the file is out of reach: in the next round
    }
  }

  /**
   * What can go into a requirement by itself, session id → its name in the office: the projects' tasks, the conversations, and the
   * buddies' own in group chats and for a team. A team's worker goes with its lead.
   */
  places() {
    const items = new Map();
    for (const p of this.projects.values()) for (const t of p.tasks || []) items.set(String(t.id), `task:${t.id}`);
    for (const [id, e] of this.tracker.rows) {
      if (e.kind === 'worker' || teamRole(e.row) === 'worker') items.delete(id);
      else if ((STANDALONE_KINDS.includes(e.kind) || e.kind === 'orca' || (e.kind === 'companionSide' && chatOf(e.row) === 'group')) && !items.has(id)) items.set(id, `session:${id}`);
    }
    return items;
  }

  /** Puts what was opened for a requirement into it (requirements/joined.js), with at most `budget` lookups. */
  async joinRequirements(budget) {
    const items = this.places();
    this.joined.keep(items);
    if (!this.fetch || !this.joined.due(this.now())) return;
    try {
      await this.joined.settle(items, await this.book.list(), await this.book.info(), budget, this.now());
    } catch (_) { /* …the same */ }
  }

  /** The office as it is now: { teams, entities (office/model.js), groups }. */
  officeNow() {
    const snapshot = this.snapshot();
    const { teams, entities } = buildModel(snapshot, { now: this.now(), standaloneKeepMs: this.tracker.standaloneKeepMs });
    return { teams, entities, groups: validateGroups(snapshot.groups) };
  }

  /** Keeps what the pieces of the group chats are called that wait or were accepted (requirements/book.js), while the office still has them. */
  async notePieces() {
    if (!this.fetch) return;
    this.piecesAt = this.now();
    try {
      await this.book.notePieces((ids) => this.piecesNow(ids), true);
    } catch (_) { /* /kv or the file is out of reach: the next time */ }
  }

  /** Those of these pieces that are in the office now: id → requirements/book.js pieceNote's. One of an issue of the board keeps its title to itself. */
  piecesNow(ids) {
    const { teams, entities, groups } = this.officeNow();
    const here = new Map();
    const note = (e, more) => { if (e && !this._mcPrivate(e.id.slice(e.id.indexOf(':') + 1))) here.set(reqMemberKey(e.id), { entity: e.id, title: e.title, ...more }); };
    for (const team of teams) {
      for (const e of [...team.members.map((id) => entities.get(id)), ...(team.rest || [])]) {
        if (e?.kind === 'companion') for (const chat of e.sideChats) note(chat, { where: e.name, companionId: e.open.companionId });
        else if (reqAssignable(e)) note(e, { where: team.kind === 'standalone' ? '' : team.title, by: e.delegatedBy });
      }
    }
    const names = new Map(groups.items.map((g) => [g.key, g.name]));
    const notes = new Map();
    for (const id of ids) {
      const p = pieceOf(id);
      const prior = this.book.pieces.get(id);
      const note = here.get(p.key) || prior;
      if (!note || reqMemberKey(note.entity) !== p.key) continue;
      const raw = note.entity.slice(note.entity.indexOf(':') + 1);
      if (this._mcPrivate(raw)) continue;
      // A conversation can leave the floor before its sender is identified.
      // Resolve retained rows through the same local origin index as live ones.
      const from = note.companionId ? null : this.senders.of(raw);
      const room = note.companionId ? this.senders.roomOf(raw) : from?.group;
      const group = room?.name || names.get(p.group);
      const topic = room?.thread ? laneTitle(from?.chat === 'group' ? from.title : note.title) : '';
      notes.set(id, { ...note, group, roomKey: room?.key, thread: room?.thread, topic });
    }
    return notes;
  }

  /** A buddy as they were last listed: { rests: not at work, waiting for the owner or stuck; at: when they last answered }, or null. */
  buddyNow(id) {
    const c = (this.companions.items || []).find((x) => x.id === id);
    return c ? { rests: !['running', 'awaiting', 'error', 'offline'].includes(c.status), at: c.lastReplyAt } : null;
  }

  /** The same of a conversation of this computer's, `at` its last activity; `mark`: another one after whatever is said in it. `rests` undefined: nobody has said since. */
  talkNow(id) {
    const e = this.tracker.rows.get(id);
    let task = null;
    for (const p of this.projects.values()) task = task || (p.tasks || []).find((t) => String(t.id) === id);
    const phase = e && !e.moved && e.digest && !e.digest.error ? e.digest.phase : '';
    const rests = task ? ['done', 'idle'].includes(task.status) : phase ? ['finished', 'idle'].includes(phase) : undefined;
    return { mark: this.tracker.moveOf(id), at: task ? task.lastActivityAt : Date.parse((e && e.la) || '') || 0, rests };
  }

  /** The owner's language, 'zh' or 'en': as set in the pages (app.js _loadLang), else Cindy's. */
  async ownerLang() {
    const { lang } = await readKv(this.fetch);
    if (lang === 'en' || lang === 'zh-CN') return lang === 'en' ? 'en' : 'zh';
    try {
      const { context } = await (await this.fetch('/app-context')).json();
      return /^zh/i.test(context.uiLocale || context.locale) ? 'zh' : 'en';
    } catch (_) {
      return 'zh';
    }
  }

  /** What a new conversation for a requirement begins with (requirements/handout.js startWith). */
  async startNow() {
    const { reqStart } = await readKv(this.fetch);
    return startWith(reqStart, this.multica.data?.task);
  }

  async tellStart() {
    const { name, permission } = await this.startNow();
    return { model: name, permission };
  }

  /** Another model, picked in Cindy's own window, or another permission; full access once Cindy's box was agreed to. */
  async chooseStart({ set, permission }) {
    const now = await this.startNow();
    const chosen = set === 'model' ? await this.pickStartModel(now.route) : { permission };
    if (permission === 'bypassPermissions' && now.permission !== permission) {
      const en = (await this.ownerLang()) === 'en';
      const r = await this.host.confirm({
        body: en ? 'Give new conversations opened for a requirement full access? They run commands and change files without asking you.' : '以后为需求新开的会话都用完全访问？运行命令、修改文件都不再问你。',
        confirmText: en ? 'Full access' : '用完全访问', danger: true,
      });
      if (!r || !r.ok || r.confirmed !== true) throw coded(r && r.ok ? 'CANCELLED' : (r && r.errorCode) || 'UNSUPPORTED_CAPABILITY');
    }
    await updateKv((kv) => ({ reqStart: { ...(isObj(kv.reqStart) ? kv.reqStart : {}), ...chosen } }), { fetchFn: this.fetch, locks: this.locks });
  }

  async pickStartModel(initial) {
    if (typeof this.host.pickModel !== 'function') throw coded('UNSUPPORTED_CAPABILITY');
    let r = await this.host.pickModel({ allowRemote: false, ...(initial ? { initial } : {}) });
    // One that Cindy no longer has cannot be where the picker begins.
    if (initial && r && r.errorCode === 'INVALID_REQUEST') r = await this.host.pickModel({ allowRemote: false });
    if (!r || !r.ok) throw coded((r && r.errorCode) || 'UNSUPPORTED_CAPABILITY');
    const route = routeOf(r.route);
    if (!route) throw coded('ROUTE_UNAVAILABLE');
    let name = '';
    try {
      const { models } = await (await this.fetch('/agent-models')).json();
      const agent = route.agentKind === 'cc' ? 'claude-code' : route.agentKind;
      name = models.find((m) => m.id === route.model && m.providerId === route.providerId && m.agent === agent).name;
    } catch (_) { /* its id says it as well */ }
    return { route, name };
  }

  // ── Snapshot ──
  projectsState() {
    if (!this.hasObserve()) return { state: 'unsupported' };
    if (this.observeState === 'denied') return { state: 'denied', message: 'PERMISSION_DENIED' };
    if (!this.hasHostCall()) return { state: 'unsupported', message: 'NO_DISCOVERY' }; // no way to find project paths
    if (this.discovery.at) return { state: 'ok' };
    if (this.discovery.state === 'loading') return { state: 'loading' };
    return { state: this.discovery.state, message: this.discovery.message };
  }

  /** The projects the snapshot has: verified ones, and failing ones that still have tasks to show. */
  shownProjects() {
    return [...this.projects.values()].filter((p) => p.state === 'ok' || (p.state === 'error' && p.tasks.length));
  }

  snapshot() {
    const ps = this.projectsState();
    const now = this.now();
    // Tasks older than the 7-day window are never drawn; they stay out of the page entirely.
    const gone = this.tracker.goneIds();
    // A buddy at work carries its latest sign of life over its conversations (perhaps stuck). Its picture goes apart (picturesNow).
    const buddy = (c) => {
      const a = this.avatars.get(c.id);
      return { ...c, ...(c.status === 'running' ? { quietSince: this.tracker.companionMotion(c.id) || undefined } : {}), avatar: a ? { fallback: a.fallback } : null };
    };
    this.senders.renew();
    const work = (this.groupWork = { buddies: new Set(), asked: new Map() });
    const noted = (s) => {
      if (s && (s.group || s.chat === 'group')) work.buddies.add(s.companionId || '');
      if (s && s.group) work.asked.set(s.group.key, s.group.name);
      return s || undefined;
    };
    for (const s of this.sessions.items || []) if (s) noted(s.sender);
    // Who sent a task is looked up separately and may arrive after the task list. Whoever gave it more work stands for who opened it.
    const sentBy = (id) => {
      const sender = noted(this.senders.of(id));
      return { companionId: (sender && sender.handed ? sender.companionId : this.tracker.originOf(id)) || undefined, sender };
    };
    // What a task is in one of Cindy's teams: it sits with those (office/model.js).
    const inTeam = (id) => teamRole(this.tracker.rows.get(String(id))?.row) || undefined;
    const drawn = (t) => !gone.has(t.id) && (t.status === 'running' || t.status === 'awaiting' || t.status === 'error' || now - (t.lastActivityAt || 0) <= PROJECT_WINDOW_MS);
    return {
      v: 1,
      observedAt: this.now(),
      multica: { enabled: this.multica.enabled, rev: this.mcRev, boardRevision: this.boardRevision, source: this.mcSource, privacy: this.mcPrivacyRev, requirementsRev: this.mcRequirementsRev, links: this.mcLinksRev },
      // answer: whether this Cindy takes answers to a buddy's requests.
      companions: { ...this.companions, items: (this.companions.items || []).map(buddy), answer: this.hasAnswer() },
      pictures: this.pictures,
      projects: {
        state: ps.state,
        message: ps.message,
        items: this.shownProjects()
          .map((p) => ({ path: p.path, name: p.name, state: p.state, message: p.message, ...(p.since ? { since: p.since } : {}), tasks: p.tasks.filter(drawn).map(({ inside, ...t }) => ({ ...t, ...(this._mcPrivate(t.id, p.path) ? { hideInPhoto: true } : {}), ...sentBy(t.id), orcaRole: inTeam(t.id), quietSince: t.status === 'running' ? this.taskQuietSince(t.id) || undefined : undefined, recap: this.recapOf(t.id) })) })),
      },
      sessions: { state: this.sessions.state, message: this.sessions.message, items: (this.sessions.items || []).map((s) => (isLocal(s) ? { ...s, ...(this._mcPrivate(s.sessionId || s.id) ? { hideInPhoto: true } : {}), recap: this.recapOf(s.sessionId || s.id) } : s)) },
      stats: this.statsPart(),
      groups: this.groupsPart(),
      reqs: { rev: this.book.rev, info: this.book.infoRev }, // the list, and the rest of them, as last changed here
      summaryRevision: this.summaries?.rev || 0,
      // modelLink: where in Cindy the model that writes them is picked.
      summaries: { ...(this.summaries ? this.summaries.status() : { mode: 'off', state: 'unsupported', done: 0, left: 0 }), ...(this.modelLink ? { modelLink: this.modelLink } : {}) },
    };
  }

  /** A snapshot in a moment. One that says what the last one said is only sent again now and then, for the time that went by. */
  broadcastSoon() {
    if (this.broadcastTimer) return;
    this.broadcastTimer = this.setTimeout(() => {
      this.broadcastTimer = null;
      if (!this.views.size) return;
      const snapshot = this.snapshot();
      const text = newsOf(snapshot);
      if (this.said?.text === text && this.now() - this.said.at < SAME_AGAIN_MS * this.factor()) return;
      this.broadcastNow(false, snapshot);
      this.said = { text, at: this.now() };
    }, 120);
  }

  /** A snapshot to every page at once. The buddies' pictures go with it when they changed, or some page has none (`pictures`). */
  broadcastNow(pictures = false, snapshot = this.snapshot()) {
    if (!this.views.size) return;
    this.said = null;
    this.snapRev++; // the sidebar's view, which cannot hear this, sees the number move and asks
    const news = pictures || this.picturesSent !== this.pictures;
    this.picturesSent = this.pictures;
    this.post({ type: 'snapshot', snapshot, ...(news ? { pictures: this.picturesNow() } : {}) });
  }

  /** Which pictures the buddies have, in a word: another one after each change, and never one that an earlier run said. */
  get pictures() {
    return `${this.run}.${this.pictured}`;
  }

  /** The pictures themselves, by buddy (host/pictures.js). */
  picturesNow() {
    return Object.fromEntries([...this.avatars].filter(([, a]) => a?.src).map(([id, a]) => [id, a.src]));
  }

  post(m) {
    try {
      this.ch.postMessage(m);
    } catch (_) { /* channel closed */ }
  }
}

export function startLogicPage() {
  if (typeof cindy === 'undefined') return null;
  const ch = new BroadcastChannel(LOGIC_CHANNEL);
  const page = new LogicPage(cindy, ch);
  ch.onmessage = (ev) => page.onMessage(ev.data);
  if (typeof cindy.onHostMessage === 'function') cindy.onHostMessage((msg) => page.onHostMessage(msg));
  return page;
}
