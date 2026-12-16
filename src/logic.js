// Logic page (main.js): reads companions, project tasks and other sessions through the host APIs
// and broadcasts snapshots to the main view; the view in Cindy's sidebar, which cannot hear the
// broadcast, gets them through the office_view tool (viewtool.js). It changes nothing by itself: the
// one thing it ever sends is the owner's answer to a buddy's question or tool approval, when the
// owner clicks it in a view (answer(), answers.js), and an Allow is confirmed once more in Cindy's
// own box. Replies, titles and what a request asks live only in memory and are never written to
// storage; nor are the words the owner searches for and what a search finds. Only when the owner turns
// the summaries on (summaries.js) does it have Cindy's quick model read conversations and keep a
// sentence or two on each in a file of its own.
/* global cindy */

import { truncateText, baseName, hashStr } from './util.js';
import {
  sessionsQuery,
  sessionRows,
  deriveProjectRoots,
  digestToSession,
  originFromHistory,
  phaseForTool,
  SessionTracker,
  SpecialistTracker,
  sessionGone,
} from './sessions.js';
import { projectRootOf, foldersUp, ProjectFolders } from './folders.js';
import { readKv, updateKv, pageLocks } from './kvstore.js';
import { buildModel, standaloneKeepMs, companionOfWorkspace } from './model.js';
import { saveLook, keepLook, looksFromStore } from './customstore.js';
import { toBase64 } from './png.js';
import { runLookTool, TOOL_NAMES } from './looktools.js';
import { VIEW_TOOL, CURSOR_MAX, runViewTool, ViewLocks, photoArgs, searchArgs } from './viewtool.js';
import { requestDetail, answerTarget, checkAnswer } from './answers.js';
import { justMade } from './newcomers.js';
import { SOUND_KINDS, SoundGate } from './sounds.js';
import { HistoryScan, historyRecord, opensBy, deskCounts, yearReport } from './stats.js';
import { GROUP_MAX, searchSince, cleanQuery, queryTerms, matchRanges, messageText, messageRow, searchBuddies, searchSessions, searchSummaries, sessionKey } from './search.js';
import { POOL, chatHits, oneHit, poolFull } from './chatsearch.js';
import { Summaries, summaryMode } from './summaries.js';
import { summaryRules, summaryExcept, exceptKeys } from './sumsettings.js';

export const LOGIC_CHANNEL = 'office-buddies-v1';

/**
 * The only host tools the plugin may call: read-only history lookups. Anything else is refused
 * here, before it reaches the host (see SECURITY.md).
 */
export const HOST_TOOLS = Object.freeze(['list_history_devices', 'list_sessions', 'get_task_digest', 'get_chat_history', 'search_chat_history']);
const HOST_TOOL_SET = new Set(HOST_TOOLS);
const notAllowed = (tool) => Promise.reject(Object.assign(new Error(`TOOL_NOT_ALLOWED: ${String(tool).slice(0, 40)}`), { code: 'TOOL_NOT_ALLOWED' }));
const MAX_VIEWS = 32;
const TASK_POLL_MS = 3000;
const SESSION_POLL_MS = 10000;
const REMOTE_TICK_MS = 5000;
const DISCOVERY_MS = 5 * 60000;
const DISCOVERY_RETRY_MS = [5000, 10000, 20000, 40000, 80000, 120000];
const HIDDEN_FACTOR = 5;
const VIEW_TTL_MS = 16000; // a visible view says hello every 5 s
const HIDDEN_VIEW_TTL_MS = 150000; // a hidden page may only get a timer about once a minute
const CALL_TIMEOUT_MS = 20000;
const REMOTE_TIMEOUT_MS = 10000;
const REPLY_CHARS = 600;
const DIGEST_BUDGET = 5;
const ORIGIN_BUDGET = 4; // "who sent this task" lookups per round (one first user message each)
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
// Searching in what was said (searchMessages): Cindy looks through a computer's whole history, here in well
// under a second to a few, over the network on another computer.
const SEARCH_MS = 20000; // a search answers within this: the page waits 25 s (apphost.js SEARCH_TIMEOUT_MS)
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
// A word in so many messages that Cindy may be holding some back (chatsearch.js): this computer's conversations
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
/** The summaries (summaries.js), in the plugin's own data folder: Cindy deletes it when the plugin is removed. */
const SUMMARY_FILE = 'summaries.json';
const SUMMARY_LIST_MS = 2000; // the list of conversations they are made from is put together at most this often
/** A device id Cindy takes to open a conversation on another computer (observe.openSession). */
const DEVICE_RE = /^[\w.-]{1,256}$/;
/**
 * A conversation that is no project's has a folder of its own, named after the day and its id
 * (…/dialogues/2026-12-04/<id>), a buddy's group chat one named by a hash: not a name to show.
 */
const OWN_FOLDER_RE = /[\\/](?:\d{4}-\d{2}-\d{2}|chat-workspaces)[\\/][^\\/]+$/;
const REMOTE_DOWN = new Set(['REMOTE_UNAVAILABLE', 'REMOTE_DEVICE_OFFLINE', 'REMOTE_DISABLED', 'TIMEOUT']);

const backoff = (table, n) => table[Math.min(table.length - 1, Math.max(0, n - 1))];
const coded = (code) => Object.assign(new Error(code), { code });
const isObj = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v);
/** What stands for a project's folder in what the pages get and in /kv: never the path. */
const folderKey = (folder) => hashStr(folder).toString(36);
/** A folder to ask Cindy about: 'unknown', then 'ok' (a project), 'notProject' or 'error'. `since`: newcomers.js. */
const newProject = (folder, since) => ({ path: folder, name: baseName(folder), state: 'unknown', tasks: [], at: 0, nextAt: 0, fails: 0, ...(since ? { since } : {}) });

export function errorCode(e) {
  if (!e) return 'UNKNOWN';
  if (typeof e === 'string') return (e.match(/\b[A-Z][A-Z_]{4,}\b/) || ['UNKNOWN'])[0];
  if (typeof e.code === 'string' && e.code) return e.code;
  if (typeof e.errorCode === 'string' && e.errorCode) return e.errorCode;
  const m = String(e.message || '').match(/\b[A-Z][A-Z_]{4,}\b/);
  return m ? m[0] : 'UNKNOWN';
}

export function stateFor(code) {
  if (code === 'PERMISSION_DENIED') return 'denied';
  if (code === 'UNSUPPORTED_CAPABILITY' || code === 'METHOD_NOT_FOUND') return 'unsupported';
  return 'error';
}

/** Parse a raw MCP tool result from cindy.host.call; throws with .code on tool errors. */
export function parseToolResult(res) {
  if (!res || typeof res !== 'object') throw Object.assign(new Error('EMPTY_RESULT'), { code: 'EMPTY_RESULT' });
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
    const code = (data && (data.errorCode || data.code)) || errorCode(text || '') || 'TOOL_ERROR';
    throw Object.assign(new Error(String(code)), { code: String(code) });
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
export function withTimeout(p, ms, setT, clearT) {
  if (!ms) return p;
  let handle = null;
  const timer = new Promise((_, reject) => {
    handle = setT(() => reject(Object.assign(new Error('TIMEOUT'), { code: 'TIMEOUT' })), ms);
  });
  return Promise.race([p, timer]).finally(() => clearT(handle));
}

// ── Searching: a search's answer read, and its cursor ────────────────────────────────────────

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
 * One computer's part of a search_chat_history answer: { hits, sessions, nextCursor, hasMore, … }. Another
 * computer's is a group of its own, which says itself when that computer could not be asked (the answer is
 * ok all the same). Throws a coded error when there is none.
 */
function searchPage(data, deviceId) {
  const page = deviceId && Array.isArray(data.groups) ? data.groups.find((g) => isObj(g) && g.deviceId === deviceId) : data;
  if (!page || page.ok === false || !Array.isArray(page.hits)) throw coded((page && page.errorCode) || 'REMOTE_UNAVAILABLE');
  return page;
}

/**
 * A message the search hit, with its own words: { id, sessionId, key (its session's id as the answer has it),
 * role, at, score, text }, or null for one with no words to show (a picture, a tool's part of a turn). The
 * hit's `snippet` is cut out of the stored JSON, so it is never used.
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

/**
 * The link to Cindy's page of plugins on this computer, from its own sessions ('' when it cannot be told): Cindy follows one only
 * with the id of the computer in it, which is in its own links to the conversations there.
 */
function pluginsLinkIn(rows) {
  for (const r of rows) {
    const m = /^cindy:\/\/session\/[^?#\s]+\?(?:[^#\s]*&)?device=([A-Za-z0-9_-]{1,128})(?:&|$)/.exec(String(r.sessionUrl));
    if (m) return `cindy://settings-link/ghosts?device=${m[1]}`;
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
 * The cursor that carries on a search after a page: for every computer with more to show, the page of
 * Cindy's it is at (`at`, Cindy's own cursor; '' the first) and marks of the rows shown lately. The next
 * page asks for that page again and leaves those rows out, so a hit fetched but not shown is neither lost
 * nor shown twice, and nothing has to be kept here between two pages. `off`: marks of the computers that
 * were not searched, to say so on every page. Null when no computer has more.
 */
function pageCursor(query, parts, off) {
  const more = parts.filter((p) => !p.failed && (p.hits.length || p.next)).map((p) => [p.id, p.hits.length ? p.at : p.next, p.seen]);
  const text = () => JSON.stringify({ v: 1, q: hashStr(query), p: more, off });
  // (Nobody has so many computers, or such long ids, that this one is needed.)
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

const jsonBytes = (v) => new TextEncoder().encode(JSON.stringify(v)).length;

/** A row's target with a message (search.js), checked: { sessionId, deviceId, id, role, at }, or null. */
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

/**
 * What a picture kept in the media library is, by the name it is saved under: the year in review
 * (report.js reportFileName: "办公室年度报告-2026.png", "office-year-2026.png") or the group photo.
 */
const isViewId = (v) => typeof v === 'string' && v.length > 0 && v.length <= 80;

export function depositLabel(fileName) {
  return /^(办公室年度报告|office-year)-\d{4}\.png$/.test(String(fileName)) ? 'year in review' : 'group photo';
}

/** A picture's pixels, decoded by the browser (only called after its bytes were checked). */
async function decodePicture(bytes) {
  const bmp = await createImageBitmap(new Blob([bytes]));
  try {
    const canvas = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(bmp.width, bmp.height) : Object.assign(document.createElement('canvas'), { width: bmp.width, height: bmp.height });
    const g = canvas.getContext('2d');
    g.drawImage(bmp, 0, 0);
    const d = g.getImageData(0, 0, bmp.width, bmp.height);
    return { width: d.width, height: d.height, data: d.data };
  } finally {
    if (typeof bmp.close === 'function') bmp.close();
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
    this.companions = { state: 'loading', items: [] };
    this.replies = new Map();
    this.avatars = new Map();
    this.projects = new Map(); // path → { path, name, state, tasks, at, nextAt, fails } (newProject)
    // Which project a conversation belongs to, by the folder it ran in (folders.js).
    this.folders = new ProjectFolders(); // what Cindy said of folders so far
    this.folderRows = new Map(); // session id → the week's conversations of this computer that ran in a folder (noteRows)
    this.unsureFolders = new Set(); // folders of old conversations still to be asked about (countHistory)
    this.placesMoved = false; // something was learned of a folder since the history was last counted
    this.discovery = { state: 'loading', at: 0, fails: 0, retryAt: 0, paths: [] };
    this.observeState = 'ok'; // 'ok' | 'denied' — kept apart from discovery so it survives it
    this.sessions = { state: this.hasHostCall() ? 'loading' : 'off', items: [] };
    this.tracker = new SessionTracker();
    // The plugin's /kv (shared with the view's switches): read and written only in a browser page.
    this.fetch = opts.fetch !== undefined ? opts.fetch : typeof location !== 'undefined' && typeof fetch === 'function' ? fetch.bind(globalThis) : null;
    this.locks = opts.locks !== undefined ? opts.locks : pageLocks();
    // The view in Cindy's sidebar (office_view): it asks for a snapshot only when snapRev moved on
    // since the one it has, reads the looks again when looksRev does, and has the /kv lock taken
    // here for it.
    this.snapRev = 0; // up by one with every snapshot broadcast
    this.looksRev = 0; // up by one whenever a look is changed from a chat
    this.viewLocks = new ViewLocks({ locks: this.locks, setTimeout: (f, ms) => this.setTimeout(f, ms), clearTimeout: (h) => this.clearTimeout(h) });
    this.originsLoaded = false;
    this.originsSavedAt = 0;
    this.specialists = new SpecialistTracker();
    this.taskDetails = new Map(); // task id → digest pieces for waiting / failed / finished tasks
    // What each waiting request of a buddy asks ("companionId\nref" → { detail, gone, retryAt }), and
    // the requests being answered right now (one answer at a time for each).
    this.requestDetails = new Map();
    this.answering = new Set();
    this.queue = new CallQueue();
    this.remoteQueue = new CallQueue(); // other computers are slow: never in the local line
    // The whole session list, read a page at a time in the same line as everything else, for the
    // desks' counts and the year's report (stats.js); in memory only.
    this.history = new HistoryScan({
      call: (tool, args) => this.call(tool, args),
      now: () => this.now(),
      wait: (ms) => new Promise((resolve) => this.setTimeout(resolve, ms)),
      live: () => this.running,
    });
    this.historyCounts = null; // { at, desks, reports } once the list was read
    // The group photos this page kept in the media library this run, each with the view it was kept
    // for (photo()): only that view may have it replaced, and nothing else is ever let go.
    this.photosKept = new Map(); // hash → { kind: 'group photo', viewId }
    this.historyPicks = new Map(); // year → the records its report names by their title (checkReport)
    this.devices = new Map(); // deviceId → { id, name, available, online, fails, nextAt, unsearchedAt }
    this.devicesAt = 0;
    // Searching in what was said: a line of its own for each computer. The owner waits for a search, so
    // it waits behind no scan of the session list and no other, slower computer; and as no poll shares
    // its line, a long search holds none of them up.
    this.searchLines = new Map(); // '' (this computer) or a device id → CallQueue
    this.searching = new Map(); // viewId → its search going on now (beginSearch)
    this.openables = new Map(); // session key → { open, at }: whether Cindy would open it, as it said lately (openable)
    this.links = new Map(); // the last few messages linked to → the promise of their link (messageLink)
    // Summaries of conversations, off unless the owner turns them on (/kv summaries, loadKeep). Null
    // where Cindy has no way to ask its quick model.
    this.summaries = this.host && typeof this.host.send === 'function' && this.hasHostCall() ? new Summaries(this.summaryDeps()) : null;
    this.summaryMode = null; // the setting as last read; null before that
    this.summaryOut = new Set(); // what the owner left out of them (sumsettings.js exceptKeys)
    this.pluginsLink = ''; // to Cindy's page of plugins, where the model is picked (pluginsLinkIn)
    this.summaryList = null; // { at, list }: summarySessions() lately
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
   * Time-box a host call. The first call of each capability may be held by a host confirmation,
   * so it is never timed out (and later calls are; a hung call must not block everything). `always`:
   * that one too, for a call somebody is waiting for (a search, a link).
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
    return inLine((ms, always) => this.timed('history', () => this.host.host.call('cindy_helper', tool, args), ms, always)).then(parseToolResult);
  }

  call(tool, args) {
    return this.hostTool(tool, args, (go) => this.queue.run(() => go()));
  }

  remoteCall(tool, args) {
    return this.hostTool(tool, args, (go) => this.remoteQueue.run(() => go(REMOTE_TIMEOUT_MS)));
  }

  /**
   * A call of a search (`search`: beginSearch), in the search line of that computer ('': this one), within
   * `ms` and what is left of the search's time. One whose search was overtaken before its turn came is
   * never made; one under way then gives its place up a moment later (the host cannot take a call back).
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

  // ── Views ─────────────────────────────────────────────────────────────────────────────
  onMessage(m) {
    if (!m || typeof m !== 'object' || Array.isArray(m)) return;
    const id = (v) => typeof v === 'string' && v.length > 0 && v.length <= 80;
    if (m.viewId !== undefined && !id(m.viewId)) return;
    if (m.reqId !== undefined && !id(m.reqId)) return;
    if (m.type === 'hello' && id(m.viewId)) {
      this.viewHello(m.viewId, m.visible !== false, true);
    } else if (m.type === 'bye' && id(m.viewId)) {
      this.viewBye(m.viewId);
    } else if (m.type === 'photo' && id(m.reqId)) {
      // The group photo from a page of the plugin's own (the title-bar view sends it through office_view).
      const a = photoArgs(m);
      const done = a.error ? Promise.resolve({ ok: false, error: 'INVALID_ARGS' }) : this.photo(a.data, a.fileName, a.replaces, m.viewId).then((r) => ({ ok: true, hash: r.hash, fileName: r.fileName }), (e) => ({ ok: false, error: errorCode(e) }));
      done.then((r) => this.post({ type: 'result', reqId: m.reqId, ...r }));
    } else if (m.type === 'report-check' && id(m.reqId)) {
      // The year in review about to be shown or saved: its titled sessions looked at again (checkReport).
      this.checkReport(m.year).then((r) => this.post({ type: 'result', reqId: m.reqId, ...r }));
    } else if (m.type === 'open' && id(m.reqId)) {
      this.open(m.target).then((r) => this.post({ type: 'result', reqId: m.reqId, ...r }));
    } else if (m.type === 'search' && id(m.reqId)) {
      // What the owner types in the search box (the title-bar view sends it through office_view).
      const a = searchArgs(m);
      const done = a.error ? Promise.resolve({ ok: false, error: 'INVALID_ARGS' }) : this.search(a);
      done.then((r) => this.post({ type: 'result', reqId: m.reqId, ...r }));
    } else if (m.type === 'link' && id(m.reqId)) {
      this.messageLink(m.target).then((r) => this.post({ type: 'result', reqId: m.reqId, ...r }));
    } else if (m.type === 'retry' && id(m.reqId)) {
      this.retryRefused().then(() => this.post({ type: 'result', reqId: m.reqId, ok: true }));
    } else if (m.type === 'sound' && id(m.reqId)) {
      this.sound(m.name).then((r) => this.post({ type: 'result', reqId: m.reqId, ...r }));
    } else if (m.type === 'answer' && id(m.reqId)) {
      this.answer(m.target).then((r) => this.post({ type: 'result', reqId: m.reqId, ...r }));
    } else if (m.type === 'prefs' && id(m.reqId)) {
      // A page saved its switches in /kv: what the logic page uses of them is read again (prefsChanged).
      this.prefsChanged().catch(() => {}).then(() => this.post({ type: 'result', reqId: m.reqId, ok: true }));
    }
  }

  /**
   * A view says it is there: a page on the channel (onChannel), or the view in Cindy's sidebar
   * through office_view. Either is kept for its TTL, which keeps the work running. A page new on
   * the channel is welcomed and sent a snapshot at once; the sidebar's view gets its snapshot in
   * the tool's answer instead. Returns whether the view is new, or null when there is no room for
   * another (it is not added).
   */
  viewHello(viewId, visible, onChannel) {
    const isNew = !this.views.has(viewId);
    if (isNew && this.views.size >= MAX_VIEWS) this.pruneViews();
    if (isNew && this.views.size >= MAX_VIEWS) return null;
    this.views.set(viewId, { lastSeen: this.now(), visible });
    if (isNew && onChannel) this.post({ type: 'welcome', viewId });
    const wasRunning = this.running;
    this.ensureRunning();
    if (isNew && onChannel) this.broadcastNow();
    if (wasRunning) this.pump();
    return isNew;
  }

  /** A view is closing: the work stops when no other view is left. */
  viewBye(viewId) {
    this.views.delete(viewId);
    for (const k of [...this.searching.keys()]) if (k === viewId || k.startsWith(`${viewId}\n`)) this.endSearch(k); // nobody waits for it any more
    this.maybeStop();
  }

  /** Explicit user action in a view: allow one fresh attempt after a refusal. Settles after the refresh. */
  retryRefused() {
    if (this.companions.state === 'denied') this.companions = { state: 'loading', items: [] };
    if (this.observeState === 'denied') this.observeState = 'ok';
    if (this.discovery.state === 'denied' || this.discovery.state === 'error') this.discovery = { ...this.discovery, state: 'loading', retryAt: 0 };
    if (this.sessions.state === 'denied') this.sessions.state = 'loading';
    if (this.history.state === 'denied') Object.assign(this.history, { state: 'loading', retryAt: 0 });
    // The summaries held up (no quick model set, refused, failures): tried again now.
    if (this.summaries && this.summaryMode && this.summaryMode !== 'off') this.summaries.setMode(this.summaryMode).catch(() => {});
    return this.refreshAll(true);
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
    for (const [id, v] of this.views) if (now - v.lastSeen > (v.visible ? VIEW_TTL_MS : HIDDEN_VIEW_TTL_MS)) this.views.delete(id);
  }

  ensureRunning() {
    if (this.running) return;
    this.running = true;
    const gen = ++this.gen;
    const live = () => this.running && this.gen === gen;
    this.last = { tasks: 0, sessions: 0, companions: 0, remote: 0 };
    // First calls run one after another: a host confirmation (if any) is never raced, and the
    // first companions.list() attaches the change source before we subscribe. If the view goes
    // away meanwhile, the rest of the boot is skipped.
    this.booting = (async () => {
      await this.loadOrigins(); // who sent which task, from earlier runs: tags show at once
      if (!live()) return;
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
    // Timers are a fallback; the visible page's heartbeat drives the cadence (pump()).
    this.loop('pump', () => this.pump(), () => 1500, 1500);
    this.loop('presence', () => this.maybeStop(), () => 4000, 4000);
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
    if (this.hasHostCall() && this.history.due(now)) this.refreshHistory();
    // The next summary, when they are on and one is due: at most one at a time, and never waited for here.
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

  async refreshAll(force) {
    await this.refreshCompanions();
    await this.pollSessions(force);
    await this.pollTasks();
  }

  // ── Companions ────────────────────────────────────────────────────────────────────────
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
    if (!msg || msg.type !== 'companions-changed') return;
    if (this.watchId && msg.subscriptionId !== this.watchId) return;
    if (!this.running || this.timers.companionsSoon) return;
    this.timers.companionsSoon = this.setTimeout(() => {
      delete this.timers.companionsSoon;
      this.refreshCompanions();
    }, 250);
  }

  // ── Tools: custom looks from a chat (looktools.js), the sidebar's view (viewtool.js) ─────────

  /** A tool call: run it and hand in the result (always answered, even when something breaks). */
  async onToolCall(msg) {
    const callId = msg.callId;
    let out;
    try {
      if (msg.tool === VIEW_TOOL) out = await runViewTool(msg.args, this.viewDeps());
      else if (TOOL_NAMES.includes(msg.tool)) out = await runLookTool(msg.tool, msg.args, this.lookDeps(callId));
      else out = { ok: false, errorCode: 'UNKNOWN_TOOL', message: `Unknown tool ${String(msg.tool).slice(0, 40)}` };
    } catch (_) {
      out = { ok: false, errorCode: 'TOOL_FAILED', message: 'Something went wrong in Office Buddies; please try again.' };
    }
    const reply = out.ok ? { type: 'tool-result', callId, ok: true, result: out.result } : { type: 'tool-result', callId, ok: false, errorCode: out.errorCode, message: out.message };
    try {
      await this.host.send(reply);
    } catch (_) { /* the call is gone */ }
  }

  /** What the tools need from the host and this page (see runLookTool). */
  lookDeps(callId) {
    const kvOpts = { fetchFn: this.fetch, locks: this.locks };
    return {
      // The buddies and areas as the office has them; read now when no office is open.
      model: async () => {
        if (!this.running || this.companions.state !== 'ok') await this.refreshAll(true);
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
        const kv = await readKv(this.fetch);
        return kv.lookPreviews && typeof kv.lookPreviews === 'object' && !Array.isArray(kv.lookPreviews) ? kv.lookPreviews : {};
      },
      setPreview: (key, hash) => updateKv((cur) => {
        const p = cur.lookPreviews && typeof cur.lookPreviews === 'object' && !Array.isArray(cur.lookPreviews) ? { ...cur.lookPreviews } : {};
        if (hash) p[key] = hash;
        else delete p[key];
        return { lookPreviews: p };
      }, kvOpts),
      notify: () => this.looksChanged(),
    };
  }

  /**
   * Keep a group photo (photo.js: a PNG as base64 text, checked by viewtool.js photoArgs) in Cindy's
   * media library, under this plugin's name like the custom looks' pictures: from a page on the
   * channel, or the title-bar view through office_view. No tool call is behind it, and none is
   * needed (the host takes deposit_media without a callId). Returns { hash, url, fileName }; throws
   * (code DEPOSIT_FAILED) when the host does not keep it. Nothing about it is stored here: the page
   * shows it and offers to save it as a file.
   */
  async photo(data, fileName, replaces, viewId) {
    let r = null;
    try {
      r = await this.host.send({ type: 'cindy-request', kind: 'deposit_media', data, label: `Office Buddies ${depositLabel(fileName)} ${fileName}`.slice(0, 200) });
    } catch (_) { /* below */ }
    const url = r && typeof r.url === 'string' ? r.url : '';
    // The picture's sha256, as the pages' /media/ and /preview/ addresses name it.
    const hash = r && typeof r.hash === 'string' && /^[0-9a-f]{64}$/i.test(r.hash) ? r.hash.toLowerCase() : (url.match(/([0-9a-f]{64})\.png$/i) || [])[1];
    if (!r || r.ok === false || !url || !hash) throw Object.assign(new Error('DEPOSIT_FAILED'), { code: 'DEPOSIT_FAILED' });
    const kept = hash.toLowerCase();
    // The photo window's 「显示名字」 switch flipped: the shot's photo kept before goes, so a shot leaves
    // one photo in the media library. Only a group photo this page kept this run for the same view
    // (security check before 0.1.7), never the one just kept (the same picture), never anything else.
    const was = replaces && replaces !== kept ? this.photosKept.get(replaces) : null;
    if (was && was.kind === 'group photo' && isViewId(viewId) && was.viewId === viewId) {
      this.photosKept.delete(replaces);
      try {
        await this.host.send({ type: 'cindy-request', kind: 'release_media', hash: replaces });
      } catch (_) { /* it stays; nothing else depends on it */ }
    }
    // Remembered only as a group photo (the year in review is not one) and only when Cindy kept it
    // new: the same bytes already there (deduplicated, or not said) may be another of this plugin's
    // pictures, a look's preview say, which letting the photo go would take away too.
    if (depositLabel(fileName) === 'group photo' && isViewId(viewId) && r.deduplicated === false) this.photosKept.set(kept, { kind: 'group photo', viewId });
    return { hash: kept, url, fileName };
  }

  /** A look was changed from a chat: the pages read the looks again, and the sidebar's view on its next hello. */
  looksChanged() {
    this.looksRev++;
    this.post({ type: 'looks' });
  }

  /** What the view in Cindy's sidebar does through office_view, as a page on the channel would (see runViewTool). */
  viewDeps() {
    return {
      hello: (viewId, visible) => this.viewHello(viewId, visible, false),
      bye: (viewId) => this.viewBye(viewId),
      revs: () => ({ rev: this.snapRev, looksRev: this.looksRev }),
      snapshot: () => this.snapshot(),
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
   * What the buddies' waiting questions and tool approvals ask (the questions and their options,
   * which tool wants to do what), for answering them from the office: read once per request, a few
   * per round, only while Cindy still lists the request, and only when this Cindy takes answers from
   * the plugin. Plans and Cindy's own confirmations are not read: they are dealt with in Cindy.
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
   * The owner's answer to a buddy's request, sent from a click in a view ({ companionId,
   * interactionRef, answer }, answers.js). Checked against the request as Cindy lists it now: a buddy
   * of theirs, a request it waits on (in its own conversation or a task it sent out), an answer that
   * request can take. Then handed to Cindy; an Allow opens Cindy's own confirmation box and waits for
   * the owner there, so it is never timed out. Resolves to { ok: true, answered } (answered false: the
   * owner cancelled in Cindy's box) or { ok: false, error }. The buddies are read again after, and the
   * request leaves the snapshot once Cindy no longer lists it.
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
      avatar: this.avatars.get(c.id) || null,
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
    } catch (_) {
      this.avatars.set(c.id, null);
    }
  }

  // ── Sessions: discovery, motion, digests, delegation, specialists ─────────────────────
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
      // Project roots come from a periodic scan of local sessions. It has its own error state
      // and retry, so a failure at startup does not leave the office without projects for long.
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
      this.pluginsLink = this.pluginsLink || pluginsLinkIn(rows);
      this.noteRows(rows);
      this.noteProjectActivity(rows, now);
      const ctx = { projectPaths: this.projectFolders(rows.concat(this.weekRows || [])), discoveryReady: Boolean(this.discovery.at) };
      this.tracker.ingest(rows, ctx, now);
      if (this.weekRows) {
        this.tracker.ingestWide(this.weekRows, ctx, now);
        this.weekRows = null;
      }
      this.dropGoneTasks();
      const local = (id, e) => !e.row.deviceId || e.row.deviceId === 'local';
      for (const c of this.tracker.digestCandidates(DIGEST_BUDGET, now, local)) {
        try {
          const d = await this.call('get_task_digest', { session_id: c.digestId });
          this.tracker.setDigest(c.id, digestToSession(d, this.now()), this.now());
        } catch (e) {
          this.tracker.setDigest(c.id, { error: errorCode(e) }, this.now());
        }
      }
      await this.attributeDelegations();
      await this.saveOrigins();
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
    return this.tracker.visibleItems(this.now(), (id) => this.deviceOnline(id)).concat(this.specialistItems());
  }

  /**
   * The folders of these sessions that are in a project, or may be (still being asked about): what ran there is
   * the project's, not a conversation on its own. Where this Cindy cannot say how it stands with what ran below a
   * project's own folder (tasksInside), that stays a conversation.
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

  /** Take in a session list of this computer: the conversations that ran in a folder, for the ones in a project's folders (tasksInside). */
  noteRows(rows) {
    for (const r of rows) {
      if (!r || !r.id || (r.deviceId && r.deviceId !== 'local')) continue;
      const id = String(r.id);
      const root = r.workspaceKind === 'project' && !sessionGone(r) && opensBy(r) === 'self' ? projectRootOf(r.workingDir) : '';
      if (!root) this.folderRows.delete(id);
      else this.folderRows.set(id, { id, title: typeof r.title === 'string' ? truncateText(r.title, 120) : '', agentKind: r.agentKind, root, lastActivityAt: Date.parse(r.lastActivityAt || r.updatedAt || '') || 0 });
    }
  }

  /**
   * The folders from this one up to the first that is a project, or may be one: each an entry of the projects, the
   * new ones asked about at the next round. So a project is found by what runs in its folders alone, too.
   */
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
   * What Cindy said of a folder: whether it is a project. When that is news, what ran in it, or in a folder below, is
   * another project's from now on: that project is asked again, with it, and the history is counted again.
   */
  learn(folder, is) {
    if (!this.folders.learn(folder, is)) return;
    for (const p of this.projects.values()) p.tasks = p.tasks.filter((t) => !t.inside || this.folders.projectOf(t.inside) === p.path);
    const above = this.projects.get(this.folders.projectOf(folder));
    if (above && above.path !== folder) above.nextAt = 0;
    this.placesMoved = true;
  }

  /**
   * Project roots from local sessions active in the last 7 days, newest activity first. The
   * host may end a page early (about 64 KiB), so the cursor is followed to the end of the window.
   */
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
    // The same week's list brings the conversation area's sessions the change poll does not reach
    // (older than its two days, or past its 60 rows), as far back as the owner's setting goes: taken
    // in right after this round's change poll (pollSessions), which knows the ones it has.
    await this.loadKeep();
    this.weekRows = rows;
    this.folderRows.clear();
    this.noteRows(rows);
  }

  /**
   * The owner's setting for the conversation area (/kv keepStandalone, model.js standaloneKeepMs: an
   * unknown or missing value is 12 hours), read at the start, with every week's list and when a page
   * says it changed. Returns whether it changed; an unreadable /kv keeps what was known.
   */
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

  /**
   * A page saved its switches (the full page says so on the channel; the title-bar view's writes come
   * through office_view): the conversation area's setting is read again. Longer: the week's list is
   * read at the next round for the older ones; shorter: the ones only it had and now past it go. The
   * views get the change at once.
   */
  async prefsChanged() {
    const was = this.tracker.standaloneKeepMs;
    if (!(await this.loadKeep())) return;
    if (this.tracker.standaloneKeepMs > was) this.discovery = { ...this.discovery, soon: true };
    else this.tracker.pruneWide(this.now());
    if (this.sessions.state === 'ok') this.sessions = { ...this.sessions, items: this.sessionItems() };
    this.broadcastSoon();
  }

  // ── Summaries of conversations (summaries.js) ─────────────────────────────────────────

  /**
   * The owner's setting for the summaries as /kv has it now: passed on when it changed (or is read for
   * the first time). Off only stops them: what there is is kept.
   */
  setSummaries(mode) {
    if (!this.summaries || mode === this.summaryMode) return;
    this.summaryMode = mode;
    this.summaries.setMode(mode).catch(() => {});
  }

  /**
   * What else the owner set about them in /kv (sumsettings.js): the rules they are written by, and what they
   * leave out. Passed on before the setting itself, so that the first one is already written by them.
   */
  setSummaryChoices(kv) {
    if (!this.summaries) return;
    this.summaries.setRules?.(summaryRules(kv.summaryRules));
    const out = summaryExcept(kv.summaryExcept);
    if (out.length === this.summaryOut.size && out.every((k) => this.summaryOut.has(k))) return;
    this.summaryOut = new Set(out);
    this.summaryList = null;
    this.summaries.leftOut?.(); // and the pages hear of it
  }

  /** What the summaries need of Cindy: its quick model, the history, this computer's conversations, a file. */
  summaryDeps() {
    const file = async (req) => {
      const r = await this.host.send({ type: 'fs-request', root: 'data', path: SUMMARY_FILE, ...req });
      if (r && r.ok) return r;
      // A file that is not there is an empty store (an older Cindy says it in words only).
      if (r && req.op !== 'write' && (r.errorCode === 'NOT_FOUND' || /不存在/.test(String(r.message)))) return null;
      throw coded((r && r.errorCode) || 'STORE_FAILED');
    };
    return {
      ask: (prompt, { maxTokens, expectJson }) => this.host.send({ type: 'cindy-request', kind: 'oneshot_text', prompt, maxTokens, expectJson }),
      history: (args) => this.call('get_chat_history', args),
      sessions: () => this.summarySessions(),
      whole: () => this.listRead(),
      store: {
        read: async () => {
          const r = await file({ op: 'read' });
          return r ? JSON.parse(String(r.content)) : null; // a broken one: a SyntaxError, taken as empty
        },
        write: (data) => file({ op: 'write', content: JSON.stringify(data) }),
      },
      now: () => this.now(),
      changed: () => this.broadcastSoon(),
    };
  }

  /**
   * This computer's conversations for the summaries: the whole list (stats.js) with what the polls know
   * since, each as the search has it, with when it was opened (born), its messages (n) and whether its agent is at work now (busy).
   * What a schedule or a buddy's routine opened is left alone (n 0): the same thing every day, at the
   * owner's cost. What the owner left out is marked (skip); while it is not known which project a folder is in,
   * any of those above it may be the one left out. [] until the list was read: that says nothing about what is gone.
   */
  summarySessions() {
    const now = this.now();
    if (!this.history.fullAt) return [];
    if (this.summaryList && Math.abs(now - this.summaryList.at) < SUMMARY_LIST_MS) return this.summaryList.list;
    const names = new Map((this.companions.items || []).map((c) => [c.id, c.name]));
    const records = new Map(this.history.records);
    for (const [key, e] of this.tracker.rows) {
      if ((e.row.deviceId && e.row.deviceId !== 'local') || Math.max(e.seenAt || 0, e.wideAt || 0) < this.history.recentAt) continue;
      const r = historyRecord(e.row);
      if (r) records.set(key, r);
      else records.delete(key);
    }
    const atWork = new Set();
    const note = (id, status) => (status === 'running' || status === 'awaiting' ? atWork.add(id) : null);
    for (const p of this.projects.values()) for (const t of p.tasks || []) note(t.id, t.status);
    for (const s of this.sessions.items || []) if (!s.deviceId || s.deviceId === 'local') note(s.sessionId || s.id, s.status);
    const list = [];
    const keysOf = (s, r) => (s.projectKey && !this.folders.nearest(r.root) ? foldersUp(r.root).flatMap((f) => [`p:${folderKey(f)}`, `b:${companionOfWorkspace(f)}`]) : exceptKeys(s));
    for (const r of records.values()) {
      const s = this.offered(r, names);
      if (s) list.push({ ...s, born: r.at, n: r.auto ? 0 : r.n, busy: atWork.has(r.id), ...(keysOf(s, r).some((k) => this.summaryOut.has(k)) ? { skip: true } : {}) });
    }
    this.summaryList = { at: now, list };
    return list;
  }

  /** The summary of one of this computer's conversations as the page shows it: { text, made (ms) }, or undefined. */
  recapOf(id) {
    const r = this.summaries ? this.summaries.get(id) : null;
    return r ? { text: r.summary, made: r.made, ...this.summaries.stagesOf?.(id) } : undefined;
  }

  /**
   * When a project's first task was opened, if the project is new (newcomers.js: its desk is carried
   * in): the earliest of the week's sessions there is from the last few minutes, and one more look
   * finds nothing older there (the week's list only has the sessions active lately, so an old
   * project coming back would look new). Null otherwise, and when unsure.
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

  /**
   * Every task the office may draw, most important first: project tasks and local conversations
   * that are working, waiting or failed, then the rest by latest activity.
   */
  originQueue() {
    const items = [];
    const live = new Set(['running', 'awaiting', 'error']);
    for (const p of this.projects.values()) for (const t of p.tasks || []) items.push({ id: String(t.id), active: live.has(t.status), at: t.lastActivityAt || 0 });
    for (const s of this.tracker.originSessionIds()) items.push(s);
    items.sort((a, b) => Number(b.active) - Number(a.active) || b.at - a.at);
    return items.map((i) => i.id);
  }

  /** Who sent which task, as kept in /kv by earlier runs (a wrong shape is dropped and re-asked). */
  async loadOrigins() {
    if (this.originsLoaded || !this.fetch) return;
    try {
      const kv = await readKv(this.fetch);
      this.tracker.store.load(kv.origins, this.now());
    } catch (_) { /* nothing kept, or unreadable: look everything up again */ }
    this.originsLoaded = true;
  }

  /**
   * New answers go to /kv at most every 30 s (and when the office closes), merged into the stored
   * object under the shared lock so the view's switches and order are never lost.
   */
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

  async attributeDelegations() {
    const mains = this.tracker.companionMains();
    const byMain = new Map([...mains.entries()].map(([cid, sid]) => [sid, cid]));
    const queue = this.originQueue();
    this.tracker.store.touch(queue, this.now()); // still on the floor: keep their answers fresh
    // Who sent each task: the first user message's agentMeta.origin.senderBotId (the text itself is
    // not kept). A few per round; the answer never changes, so it is kept for good.
    for (const id of this.tracker.originCandidates(queue, ORIGIN_BUDGET, this.now())) {
      try {
        const data = await this.call('get_chat_history', { session_ids: [id], roles: ['user'], order: 'asc', limit: 1, include_rewound: false, include_full_history: false });
        let who = originFromHistory(data);
        if (!who) {
          const row = this.tracker.rows.get(id);
          if (row && row.row.parentSessionId && byMain.has(row.row.parentSessionId)) who = byMain.get(row.row.parentSessionId);
        }
        this.tracker.setOrigin(id, who, this.now());
      } catch (_) {
        this.tracker.originFailed(id, this.now());
      }
    }
  }

  /** Parents worth checking for sub-agents: running project tasks and running companions. */
  specialistParents() {
    const out = [];
    for (const p of this.projects.values()) for (const t of p.tasks || []) if (t.status === 'running') out.push({ sessionId: t.id, parent: { kind: 'task', id: t.id } });
    const mains = this.tracker.companionMains();
    for (const c of this.companions.items || []) {
      if (c.status === 'running' && mains.has(c.id)) out.push({ sessionId: mains.get(c.id), parent: { kind: 'companion', id: c.id } });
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
        // Tool calls only (names and short inputs), newest first: never tool output, and the
        // latest state is always in the first page even when a lot happened since last time.
        const data = await this.call('get_chat_history', { session_ids: [p.sessionId], roles: ['tool_use'], from, order: 'desc', limit: SPECIALIST_ROWS, include_rewound: false, include_full_history: false });
        this.specialists.ingest(p.sessionId, data, this.now());
      } catch (_) { /* best effort */ }
    }
  }

  /**
   * observe gives a task's status but not why: for tasks that wait, failed or just finished, one
   * digest each tells the pending question, the error, the last line and how long it ran. A task at
   * work gets one too, last, for how long it has been idle (the host's idle_minutes: "perhaps
   * stuck", taskQuietSince): when it starts working, then every 5 minutes while it looks quiet.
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

  // ── Other computers (separate, slower queue) ──────────────────────────────────────────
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
        const dev = e.row.deviceId && e.row.deviceId !== 'local' ? this.devices.get(e.row.deviceId) : null;
        return Boolean(dev) && dev.available && dev.online !== false && now - (e.digestAt || 0) >= REMOTE_DIGEST_MIN_MS;
      };
      for (const c of this.tracker.digestCandidates(REMOTE_DIGEST_BUDGET, now, remote)) {
        const e = this.tracker.rows.get(c.id);
        try {
          const d = await this.remoteCall('get_task_digest', { session_id: c.digestId });
          this.tracker.setDigest(c.id, digestToSession(d, this.now()), this.now());
        } catch (err) {
          const code = errorCode(err);
          this.tracker.setDigest(c.id, { ...(e && e.digest && !e.digest.error ? e.digest : {}), error: REMOTE_DOWN.has(code) ? undefined : code }, this.now());
          if (REMOTE_DOWN.has(code) && e) this.remoteFailed(this.devices.get(e.row.deviceId), code);
        }
      }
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

  // ── Project tasks (observe) ───────────────────────────────────────────────────────────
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
   * The change poll sees every session that moved (newest activity first). A project whose
   * session moved is asked right away, so quiet projects can be polled rarely and still wake up
   * within one round; a project root we have not discovered yet brings discovery forward, unless it is
   * in a project known already: then it is asked about at once.
   */
  noteProjectActivity(rows, now) {
    let unknownRoot = false;
    for (const r of rows) {
      // An archived session is never drawn, so its project is no reason to look for projects again
      // (discovery skips such sessions too: otherwise it would run again every half minute).
      if (!r || sessionGone(r) || r.workspaceKind !== 'project' || (r.deviceId && r.deviceId !== 'local')) continue;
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
      // Projects that are due, most overdue first, a few per round (each call makes the host
      // look through all tasks). Unchecked projects come in discovery order: newest first. A folder
      // that is none brings the one above it (wayUp), asked about in the same round.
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
   * What ran in a folder of this project below its own: Cindy's list of the project's tasks (`listed`: the ids in
   * it) goes by the folder and leaves it out, while its sidebar has it with the project. Taken from the session
   * list, each with the state the sidebar shows (observe.sessionStatus, which names no hidden, deleted or review
   * session). Null when Cindy did not say.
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

  /**
   * Ask the host for one project's tasks. Returns 'ok', 'error' or 'denied' (the owner refused:
   * nothing more is asked until they retry).
   */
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

  /**
   * Sessions the session list now reports archived, hidden or deleted leave their project's task
   * list at once: before, an archived task stayed in the office until its project was asked again,
   * and opening it showed a task Cindy's sidebar no longer lists.
   */
  dropGoneTasks() {
    const gone = this.tracker.goneIds();
    if (!gone.size) return;
    for (const p of this.projects.values()) {
      if (p.tasks && p.tasks.some((t) => gone.has(t.id))) p.tasks = p.tasks.filter((t) => !gone.has(t.id));
    }
  }

  /**
   * Whether a project task was archived (or removed) since its project was last asked. Cindy still
   * opens an archived task by id though its sidebar no longer lists it, so the project is asked
   * again first; when that fails, the task is opened as before.
   */
  async taskGone(id) {
    if (this.tracker.isGone(id)) return true;
    const p = [...this.projects.values()].find((q) => (q.tasks || []).some((t) => t.id === id));
    if (!p || !this.hasObserve()) return false;
    return (await this.refreshProject(p)) === 'ok' && !p.tasks.some((t) => t.id === id);
  }

  /**
   * When a project task at work last showed a sign of life (ms), or 0 when not known: the session
   * list's (a new message: sessions.js lastMotion) and its digest's idle_minutes (readTaskDetails).
   */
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
    return t;
  }

  // ── Open in Cindy ─────────────────────────────────────────────────────────────────────
  /**
   * Open what was clicked: a buddy, a task or a conversation of the office's, or a row of the search
   * (search.js). A row's target may say which message was found (`message`: only a link goes there,
   * messageLink; here the conversation opens), that the conversation is archived (`archived`: the search
   * finds those and Cindy still opens them, while on the floor an archived one is gone), and which buddy
   * it belongs to (`fallbackCompanionId`: a buddy's own conversation does not open by its id).
   */
  async open(target) {
    try {
      if (!target || typeof target !== 'object') return { ok: false, error: 'INVALID_PARAMS' };
      const sid = (v) => (typeof v === 'string' || typeof v === 'number') && String(v).length > 0 && String(v).length <= 200;
      const idOf = { companion: target.companionId, task: target.taskId, session: target.sessionId }[target.kind];
      if (['companion', 'task', 'session'].includes(target.kind) && !sid(idOf)) return { ok: false, error: 'INVALID_PARAMS' };
      const h = this.host;
      if (target.kind === 'companion' && h.companions && typeof h.companions.open === 'function') {
        const args = { companionId: String(target.companionId) };
        if (typeof target.interactionRef === 'string' && target.interactionRef) args.interactionRef = target.interactionRef;
        await h.companions.open(args);
        return { ok: true };
      }
      if (target.kind === 'task' && h.observe && typeof h.observe.openTask === 'function') {
        const id = String(target.taskId);
        if (await this.taskGone(id)) {
          this.broadcastSoon(); // the office lets it go too
          return { ok: false, error: 'ARCHIVED' };
        }
        // openTask takes only what Cindy lists as the project's; what ran in a folder below opens as a conversation.
        const inside = [...this.projects.values()].some((p) => p.tasks.some((t) => t.id === id && t.inside));
        await (inside ? h.observe.openSession({ sessionId: id }) : h.observe.openTask({ taskId: id }));
        return { ok: true };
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
            await h.observe.openSession(args);
            return { ok: true };
          } catch (e) {
            if (errorCode(e) !== 'TARGET_UNAVAILABLE' || !buddy) throw e;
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

  // ── Searching (search.js) ─────────────────────────────────────────────────────────────
  /**
   * A search from a view, its arguments checked (viewtool.js searchArgs): by name, or in what was said.
   * What is searched for and what is found are in memory while it goes on: nothing of it is stored, nor
   * written to a log. Never rejects.
   */
  async search(a) {
    try {
      if (a.scope === 'names') return this.searchNames(a.q, a);
      return a.chat ? await this.searchChat(a.q, a.chat, a.cursor, a.viewId, a.days) : await this.searchMessages(a.q, a.cursor, a.viewId, a.days);
    } catch (e) {
      return { ok: false, error: searchError(e) };
    }
  }

  /**
   * Buddies, conversations and summaries by name, from what the office has in memory (no host call):
   * { ok: true, q, buddies, sessions, summaries (rows of search.js), titles }. titles is 'loading' until
   * the whole session list was read once, for the page to ask again a little later; what was read of it
   * until then is searched already. `chats`: conversations the page shows messages of; what of them has
   * no summary yet (missingIn) comes along, as it moves on while the page is open.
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

  /** What was said in these conversations of this computer that is in no summary: { [session id]: [[from, to]] (summaries.js missing) }, without the ones that miss nothing. */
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
   * The sessions the search may offer, from memory: this computer's from its whole list (stats.js), and
   * every computer's latest from the polls (sessions.js), which know of new ones, new titles and ones
   * archived or deleted since. { sessions: Map key (search.js sessionKey) → the session as search.js has it,
   * or null for one known and not offered: deleted, hidden, a team worker's, a review's; names: Map buddy
   * id → name }.
   */
  knownSessions() {
    const names = new Map((this.companions.items || []).map((c) => [c.id, c.name]));
    const sessions = new Map();
    for (const r of this.history.soFar()) sessions.set(r.id, this.offered(r, names));
    for (const [key, e] of this.tracker.rows) {
      const deviceId = e.row.deviceId && e.row.deviceId !== 'local' ? e.row.deviceId : '';
      // A computer no longer the owner's; and on this one, the whole list may have been read since.
      if (deviceId ? !this.devices.has(deviceId) : Math.max(e.seenAt || 0, e.wideAt || 0) < this.history.recentAt) continue;
      const r = historyRecord(e.row);
      sessions.set(key, r && this.offered(r, names, deviceId));
    }
    return { sessions, names };
  }

  /** A record of stats.js with the project its folder is in, as far as that is known (folders.js); its own folder otherwise. */
  placed(r) {
    const root = r.task && r.root ? this.folders.nearest(r.root) : '';
    return root && root !== r.root ? { ...r, root, buddy: r.buddy || companionOfWorkspace(root) || '' } : r;
  }

  /**
   * A session as search.js has it ({ id, deviceId?, title, at, place?, buddyId? }), from a record of
   * stats.js; null when the office could not open it. `names`: the buddies there are, id → name.
   */
  offered(r, names, deviceId = '') {
    if (!deviceId) r = this.placed(r);
    // A buddy's own conversation; or one a buddy started, or a task in the buddy's own folder: both sit in that
    // buddy's room and fall back to the buddy there too (model.js), while a task in a project stays the project's.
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

  /**
   * An archived conversation left the office (open() refuses it there), but a search finds it as Cindy's
   * own does, and Cindy opens it: its row says so in its target. `key`: its session's (sessionKey).
   */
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
   * The view's search is overtaken by a newer one, or the view is gone: its calls still to come are not
   * made, and the one under way keeps its computer's line for SEARCH_HOLD_MS at most. (Not let go at once:
   * Cindy's database takes one thing after the other, so the next search would only wait behind it there.)
   */
  endSearch(viewId) {
    const search = this.searching.get(viewId);
    if (!search) return;
    this.searching.delete(viewId);
    search.over = true;
    this.setTimeout(() => search.drop(coded('OVERTAKEN')), SEARCH_HOLD_MS);
  }

  /**
   * What was said, found by Cindy's own history search (search_chat_history: the whole history, not only
   * what the office knows) on this computer and on every other one that is on, a page at a time:
   * { ok: true, q, messages (rows of search.js, the best first), next (the cursor of the next page, null at
   * the end), offline (the names of the computers not searched), history: 'ok', missing (missingIn of their
   * conversations) } or { ok: false, error }.
   * Another computer that is off, or does not answer in time, is named in `offline` and spoils nothing;
   * this one failing fails the search. `viewId`: whose search it is; a newer one of the same view ends it.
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
   * What was said with these words in one conversation, the latest first and nothing left out (chatsearch.js):
   * { ok: true, q, messages (rows of search.js; none yet, maybe, with a `next`), next (the cursor for the ones before;
   * null at the beginning), offline: [], history: 'ok', missing } or { ok: false, error }. `chat`: the conversation's
   * key (search.js sessionKey).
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
   * Where a new search looks: { parts: [{ id ('' this computer, else a device id), at, seen }] (pageCursor),
   * off (marks of the computers it leaves out) }. Which computers there are, and whether they are on, the
   * office asks every minute; a search right after it opened asks itself.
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
   * The rows of one page: the best of every computer's hits, GROUP_MAX.messages at most. `parts` are left
   * as they are after it, for pageCursor. A computer with no hits left to compare but more to come is asked
   * for them first, so the order is right across computers; a page with enough rows is handed over instead.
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
   * Ask one computer for its next hits (or, at the start of a page, for the ones it was at once more):
   * part.hits, those worth a row and not shown yet, the best first; part.at, the page they are from;
   * part.next, the cursor of the page after, '' at its end. Throws when that computer does not answer.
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
   * One question to Cindy's search of a computer's history (the words, of which conversations, from when until when):
   * { hits (foundMessage), size (how many it gave), full (poolFull), next (Cindy's cursor, '' at the end), metas (their
   * sessions), warning }.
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
   * This computer's conversations still to be gone through (SEARCH_CHATS), by a cursor of after() ('chats::' at the
   * start): { ids (of the next few), alone (only this one is asked about, oneHit), after(came) → the cursor after the
   * answer about these, '' at the end }; null for another kind of cursor. `came`: null when the answer was all there is,
   * so the ones before them are next. Else some may have been held back: which of them turned out to have the words, so
   * that the others are asked about again; with none (each came up with only one of several words) one by one.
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
   * The hits whose conversation the office can open, each with it (`session`, as search.js has it), the best
   * first. Cindy's search also finds what was said in deleted and hidden conversations and by a team's
   * workers, and its answer does not tell: what is known in memory decides, then Cindy itself is asked
   * (openable). Left out for good are reviews and what the office could not open through a buddy any more.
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
   * Whether Cindy would open each of these conversations by its id: Map id → true or false, without the
   * ones it does not say it of. Asked with observe.sessionStatus, which names no deleted, hidden, worker's
   * or review's one (only ids go there, and only ids are used of what comes back), and kept a few minutes.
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
   * The link to a message the search found, for the title-bar view to open (apphost.js openLink):
   * { ok: true, url, message } — cindy://session/<id>?message=<its clientId>&device=<another computer's id>;
   * message is false, and the link to the conversation alone, when Cindy has no clientId for it — or
   * { ok: false, error }. `target`: a row's, with a message (linkTarget). The search knows a message by its
   * row in the history, a link needs its clientId: looked up by its time. The last few links are kept.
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
      const query = [clientId && `message=${encodeURIComponent(clientId)}`, t.deviceId && `device=${encodeURIComponent(t.deviceId)}`].filter(Boolean).join('&');
      return { ok: true, url: `cindy://session/${encodeURIComponent(t.sessionId)}${query ? `?${query}` : ''}`, message: Boolean(clientId) };
    } catch (e) {
      return { ok: false, error: searchError(e) };
    }
  }

  // ── Sounds (sounds.js) ────────────────────────────────────────────────────────────────
  /**
   * A page heard a change and asks to play its sound: { ok: true, play } — play only when the owner
   * has not muted them (the switch in /kv, read now, so muting in one page silences the other at
   * once) and the shared gate lets it through (one page plays, not every page that is open; never
   * over and over).
   */
  async sound(kind) {
    if (!SOUND_KINDS.includes(kind)) return { ok: false, error: 'INVALID_PARAMS' };
    if (!this.soundGate) this.soundGate = new SoundGate();
    // Throttled anyway: no reading /kv for it (security check before 0.1.7). The gate is only used
    // up once the sound will really play, below.
    if (!this.soundGate.wouldAllow(kind, this.now())) return { ok: true, play: false };
    if (this.fetch) {
      try {
        const kv = await readKv(this.fetch);
        if (kv && kv.muted === true) return { ok: true, play: false, muted: true };
      } catch (_) { /* unreadable: the page that asked was not muted */ }
    }
    return { ok: true, play: this.soundGate.allow(kind, this.now()) };
  }

  // ── History: the desks' counts and the year's report (stats.js) ───────────────────────────
  /** Read what is due of the session list; count again when it changed. */
  async refreshHistory() {
    const changed = await this.history.refresh();
    if (changed) this.countHistory();
    this.broadcastSoon();
  }

  /**
   * Count over the sessions in memory: every buddy's and project's desk, and the reports of this
   * year and the last (the views pick the one the More menu offers). Who sent a task comes from what
   * the office learned (origins.js); a buddy's name, from the buddies as they are now.
   */
  countHistory() {
    this.placesMoved = false;
    const records = new Map();
    const folders = [];
    for (const [id, r] of this.history.records) {
      records.set(id, this.placed(r));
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
   * The year in review about to be shown or saved (security check before 0.1.7): the sessions it
   * names by their title (the latest start, the longest, the first) are looked at again in the
   * session list as it is now; one deleted or hidden since the last read is dropped and the year
   * counted again, and those it then names are looked at in turn (CHECK_ROUNDS at most). Resolves to
   * { ok: true, changed, report } — the report as it stands now, for the view to show and save — or
   * { ok: false, error } when the list could not be read (the view then saves nothing).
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

  /**
   * The snapshot's stats part (history.js): the counts of the buddies and projects the office shows
   * (only those, to keep it small), and the reports.
   */
  statsPart() {
    if (!this.hasHostCall()) return { state: 'unsupported' };
    const h = this.history;
    const c = this.historyCounts;
    if (!c) return { state: h.state === 'ok' ? 'loading' : h.state, message: h.message || undefined };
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
    return { state: 'ok', at: c.at, partial: h.partial || undefined, buddies, projects, reports: c.reports };
  }

  // ── Snapshot ──────────────────────────────────────────────────────────────────────────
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
    const drawn = (t) => !gone.has(t.id) && (t.status === 'running' || t.status === 'awaiting' || t.status === 'error' || now - (t.lastActivityAt || 0) <= PROJECT_WINDOW_MS);
    return {
      v: 1,
      observedAt: this.now(),
      // answer: whether a buddy's requests can be answered from the office (this Cindy takes them).
      // A buddy at work carries its latest sign of life over its conversations (perhaps stuck).
      companions: { ...this.companions, items: (this.companions.items || []).map((c) => (c.status === 'running' ? { ...c, quietSince: this.tracker.companionMotion(c.id) || undefined } : c)), answer: this.hasAnswer() },
      projects: {
        state: ps.state,
        message: ps.message,
        items: this.shownProjects()
          // Who sent a task is looked up separately and may arrive after the task list: added here.
          .map((p) => ({ path: p.path, name: p.name, state: p.state, message: p.message, ...(p.since ? { since: p.since } : {}), tasks: p.tasks.filter(drawn).map(({ inside, ...t }) => ({ ...t, companionId: this.tracker.originOf(t.id) || undefined, quietSince: t.status === 'running' ? this.taskQuietSince(t.id) || undefined : undefined, recap: this.recapOf(t.id) })) })),
      },
      sessions: { state: this.sessions.state, message: this.sessions.message, items: (this.sessions.items || []).map((s) => (!s.deviceId || s.deviceId === 'local' ? { ...s, recap: this.recapOf(s.sessionId || s.id) } : s)) },
      stats: this.statsPart(),
      summaryRevision: this.summaries?.rev || 0,
      // How the summaries stand (summaries.js status): the setting, what they are at, how many there are.
      // plugins: where in Cindy the model that writes them is picked.
      summaries: { ...(this.summaries ? this.summaries.status() : { mode: 'off', state: 'unsupported', done: 0, left: 0 }), ...(this.pluginsLink ? { plugins: this.pluginsLink } : {}) },
    };
  }

  broadcastSoon() {
    if (this.broadcastTimer) return;
    this.broadcastTimer = this.setTimeout(() => {
      this.broadcastTimer = null;
      this.broadcastNow();
    }, 120);
  }

  broadcastNow() {
    if (!this.views.size) return;
    this.snapRev++; // the sidebar's view, which cannot hear this, sees the number move and asks
    this.post({ type: 'snapshot', snapshot: this.snapshot() });
  }

  post(m) {
    try {
      this.ch.postMessage(m);
    } catch (_) { /* channel closed */ }
  }
}

/** Boot inside the plugin logic page. */
export function startLogicPage() {
  if (typeof cindy === 'undefined') return null;
  const ch = new BroadcastChannel(LOGIC_CHANNEL);
  const page = new LogicPage(cindy, ch);
  ch.onmessage = (ev) => page.onMessage(ev.data);
  if (typeof cindy.onHostMessage === 'function') cindy.onHostMessage((msg) => page.onHostMessage(msg));
  return page;
}
