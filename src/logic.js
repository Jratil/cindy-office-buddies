// Logic page (main.js): reads companions, project tasks and other sessions through the host APIs
// and broadcasts snapshots to the main view; the view in Cindy's sidebar, which cannot hear the
// broadcast, gets them through the office_view tool (viewtool.js). It changes nothing by itself: the
// one thing it ever sends is the owner's answer to a buddy's question or tool approval, when the
// owner clicks it in a view (answer(), answers.js), and an Allow is confirmed once more in Cindy's
// own box. Replies, titles and what a request asks live only in memory and are never written to
// storage.
/* global cindy */

import { truncateText, baseName } from './util.js';
import {
  sessionsQuery,
  sessionRows,
  deriveProjectRoots,
  projectRootOf,
  digestToSession,
  originFromHistory,
  phaseForTool,
  SessionTracker,
  SpecialistTracker,
  sessionGone,
} from './sessions.js';
import { readKv, updateKv, pageLocks } from './kvstore.js';
import { buildModel } from './model.js';
import { saveLook, keepLook, looksFromStore } from './customstore.js';
import { toBase64 } from './png.js';
import { runLookTool, TOOL_NAMES } from './looktools.js';
import { VIEW_TOOL, runViewTool, ViewLocks, photoArgs } from './viewtool.js';
import { requestDetail, answerTarget, checkAnswer } from './answers.js';
import { justMade } from './newcomers.js';
import { SOUND_KINDS, SoundGate } from './sounds.js';
import { HistoryScan, deskCounts, yearReport } from './stats.js';

export const LOGIC_CHANNEL = 'office-buddies-v1';

/**
 * The only host tools the plugin may call: read-only history lookups. Anything else is refused
 * here, before it reaches the host (see SECURITY.md).
 */
export const HOST_TOOLS = Object.freeze(['list_history_devices', 'list_sessions', 'get_task_digest', 'get_chat_history']);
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
const REMOTE_DOWN = new Set(['REMOTE_UNAVAILABLE', 'REMOTE_DEVICE_OFFLINE', 'REMOTE_DISABLED', 'TIMEOUT']);

const backoff = (table, n) => table[Math.min(table.length - 1, Math.max(0, n - 1))];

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
    this.projects = new Map(); // path → { path, name, state, tasks, at, nextAt, fails }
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
    this.devices = new Map(); // deviceId → { id, name, available, online, fails, nextAt }
    this.devicesAt = 0;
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
   * so it is never timed out (and later calls are; a hung call must not block everything).
   */
  timed(cap, fn, ms = CALL_TIMEOUT_MS) {
    const first = !this.firstCall.has(cap);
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

  call(tool, args) {
    if (!HOST_TOOL_SET.has(tool)) return notAllowed(tool);
    return this.queue.run(() => this.timed('history', () => this.host.host.call('cindy_helper', tool, args))).then(parseToolResult);
  }

  remoteCall(tool, args) {
    if (!HOST_TOOL_SET.has(tool)) return notAllowed(tool);
    return this.remoteQueue.run(() => this.timed('history', () => this.host.host.call('cindy_helper', tool, args), REMOTE_TIMEOUT_MS)).then(parseToolResult);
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
    } else if (m.type === 'retry' && id(m.reqId)) {
      this.retryRefused().then(() => this.post({ type: 'result', reqId: m.reqId, ok: true }));
    } else if (m.type === 'sound' && id(m.reqId)) {
      this.sound(m.name).then((r) => this.post({ type: 'result', reqId: m.reqId, ...r }));
    } else if (m.type === 'answer' && id(m.reqId)) {
      this.answer(m.target).then((r) => this.post({ type: 'result', reqId: m.reqId, ...r }));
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
    this.maybeStop();
  }

  /** Explicit user action in a view: allow one fresh attempt after a refusal. Settles after the refresh. */
  retryRefused() {
    if (this.companions.state === 'denied') this.companions = { state: 'loading', items: [] };
    if (this.observeState === 'denied') this.observeState = 'ok';
    if (this.discovery.state === 'denied' || this.discovery.state === 'error') this.discovery = { ...this.discovery, state: 'loading', retryAt: 0 };
    if (this.sessions.state === 'denied') this.sessions.state = 'loading';
    if (this.history.state === 'denied') Object.assign(this.history, { state: 'loading', retryAt: 0 });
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
        return buildModel(this.snapshot(), { now: this.now() });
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
      this.noteProjectActivity(rows, now);
      const ctx = { projectPaths: this.registeredPaths(), discoveryReady: Boolean(this.discovery.at) };
      this.tracker.ingest(rows, ctx, now);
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

  /** Project roots treated as observed: verified ones plus candidates still being checked. */
  registeredPaths() {
    const out = new Set();
    for (const p of this.projects.values()) if (p.state !== 'notProject') out.add(p.path);
    return out;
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
    const keep = new Set(roots.map((r) => r.path));
    for (const r of roots) {
      if (this.projects.has(r.path)) continue;
      const since = await this.projectSince(r, now);
      this.projects.set(r.path, { path: r.path, name: baseName(r.path), state: 'unknown', tasks: [], at: 0, nextAt: 0, fails: 0, ...(since ? { since } : {}) });
    }
    for (const k of [...this.projects.keys()]) if (!keep.has(k)) this.projects.delete(k);
    this.discovery = { state: 'ok', at: now, fails: 0, retryAt: 0, paths: roots.map((r) => r.path) };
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
          const r = await this.remoteCall('list_history_devices', {});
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
   * within one round; a project root we have not discovered yet brings discovery forward.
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
      const p = this.projects.get(root);
      if (!p) {
        if (la && now - la < PROJECT_WINDOW_MS && !(this.discovery.paths || []).includes(root)) unknownRoot = true;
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
      // look through all tasks). Unchecked projects come in discovery order: newest first.
      const due = [...this.projects.values()].filter((p) => now >= (p.nextAt || 0));
      due.sort((a, b) => (a.nextAt || 0) - (b.nextAt || 0));
      const budget = due.some((p) => p.state === 'unknown') ? TASKS_PER_CYCLE * 2 : TASKS_PER_CYCLE;
      for (const p of due.slice(0, budget)) {
        if ((await this.refreshProject(p)) === 'denied') break;
      }
    } finally {
      this.busy.tasks = false;
      this.broadcastSoon();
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
      const gone = this.tracker.goneIds();
      p.tasks = tasks
        // Archived tasks are never drawn (their titles stay here), nor ones the session list
        // already reports archived, hidden or deleted.
        .filter((t) => t && !t.archived && !gone.has(String(t.id)))
        .slice(0, 200)
        .map((t) => ({
          id: String(t.id),
          title: typeof t.title === 'string' ? truncateText(t.title, 120) : '',
          agentKind: t.agentKind,
          status: t.status,
          lastActivityAt: t.lastActivityAt || 0,
        }));
      for (const t of p.tasks) this.decorateTask(t);
      p.state = 'ok';
      p.at = this.now();
      p.fails = 0;
      p.nextAt = p.at + this.projectInterval(p, p.at);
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
   * list at once (owner, 2026-12-10): before, an archived task stayed in the office until its
   * project was asked again, and opening it showed a task Cindy's sidebar no longer lists.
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
        if (await this.taskGone(String(target.taskId))) {
          this.broadcastSoon(); // the office lets it go too
          return { ok: false, error: 'ARCHIVED' };
        }
        await h.observe.openTask({ taskId: String(target.taskId) });
        return { ok: true };
      }
      if (target.kind === 'session' && h.observe && typeof h.observe.openSession === 'function') {
        const args = { sessionId: String(target.sessionId) };
        if (typeof target.deviceId === 'string' && target.deviceId && target.deviceId !== 'local') args.deviceId = target.deviceId;
        if (this.tracker.isGone(args.deviceId ? `${args.deviceId}::${args.sessionId}` : args.sessionId)) {
          this.broadcastSoon();
          return { ok: false, error: 'ARCHIVED' };
        }
        try {
          await h.observe.openSession(args);
          return { ok: true };
        } catch (e) {
          // Buddy-made sessions are not navigable by id; open that buddy's conversation instead.
          if (errorCode(e) === 'TARGET_UNAVAILABLE' && typeof target.fallbackCompanionId === 'string' && h.companions && typeof h.companions.open === 'function') {
            await h.companions.open({ companionId: target.fallbackCompanionId });
            return { ok: true, fallback: 'companion' };
          }
          throw e;
        }
      }
      return { ok: false, error: 'UNSUPPORTED_CAPABILITY' };
    } catch (e) {
      return { ok: false, error: errorCode(e) };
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
    const originOf = (id) => this.tracker.originOf(id);
    const names = new Map((this.companions.items || []).map((c) => [c.id, c.name]));
    const nameOf = (id) => names.get(id) || '';
    const year = new Date(this.now()).getFullYear();
    const reports = {};
    this.historyPicks = new Map();
    for (const y of [year, year - 1]) {
      const picks = [];
      const r = yearReport(this.history.records, y, { originOf, nameOf, picks });
      if (r) reports[y] = r;
      this.historyPicks.set(y, picks);
    }
    this.historyCounts = { at: this.now(), desks: deskCounts(this.history.records, originOf), reports };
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
          .map((p) => ({ path: p.path, name: p.name, state: p.state, message: p.message, ...(p.since ? { since: p.since } : {}), tasks: p.tasks.filter(drawn).map((t) => ({ ...t, companionId: this.tracker.originOf(t.id) || undefined, quietSince: t.status === 'running' ? this.taskQuietSince(t.id) || undefined : undefined })) })),
      },
      sessions: { state: this.sessions.state, message: this.sessions.message, items: this.sessions.items },
      stats: this.statsPart(),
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
