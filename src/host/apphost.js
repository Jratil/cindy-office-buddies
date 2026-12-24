// The office as an MCP Apps view (app-view.html): the page Cindy opens in its right sidebar from the title bar. It is one
// document on an origin of its own, so it reaches neither the plugin's /kv, /wake and /app-context, nor the channel to the
// logic page, nor the pages' Web Locks. Its one way to the plugin is the MCP Apps SDK's App calling the app-only tool
// office_view, which the logic page answers (host/viewtool.js). This is the page's side of that.

import { isObj } from '../shared/util.js';
import { Pictures } from './pictures.js';

/** The plugin's tool for this view (app-only: the AI never sees it). */
export const VIEW_TOOL = 'office_view';
// Well inside the logic page's 16 s (visible) and 150 s (hidden); a hidden page may only get a timer about once a minute.
export const HELLO_VISIBLE_MS = 2500;
export const HELLO_HIDDEN_MS = 60000;
/** The longest /kv object the tool writes, as JSON text (the host's own limit on /kv is 64 KB). */
export const KV_BODY_MAX = 60000;
/** How long the page waits for an answer to a buddy's request (Cindy's confirmation box may be open). */
export const ANSWER_TIMEOUT_MS = 10 * 60000;
/** For what a search finds in the messages: the logic page answers within 20 s (logic.js SEARCH_MS). */
export const SEARCH_TIMEOUT_MS = 25000;
/** The biggest group photo (PNG bytes) the tool takes, as host/viewtool.js says: a bigger one is taken again at a smaller scale. */
export const PHOTO_MAX_BYTES = 2900000;

// How long a call may take before it counts as failed: a lock waits up to 10 s on the logic page.
const CALL_TIMEOUT_MS = { hello: 15000, bye: 5000, 'kv-get': 20000, 'kv-put': 20000, lock: 20000, unlock: 10000 };
/** What the page asks (AppBridge.request), and what each takes along; how long that may take the page says. */
const REQUESTS = {
  open: ['target'], retry: [], answer: ['target'], sound: ['name'], 'report-check': ['year'], link: ['target'], asked: ['id'],
  search: ['q', 'scope', 'days', 'timeline', 'stageSession', 'chats', 'chat', 'cursor'],
  'req-info': [], 'req-text': ['id', 'text'], 'req-send': ['id', 'name', 'say', 'to', 'again', 'known', 'issue'], 'req-start': ['set', 'permission'],
};
/** A box of Cindy's may be open meanwhile, and a new conversation has to start: as long as an answer. */
const LONG = ['req-send', 'req-start'];
/** What a search or a link can fail with, as the logic page says it; whatever else goes wrong is FAILED. */
const SEARCH_ERRORS = ['PERMISSION_DENIED', 'UNSUPPORTED', 'HOST_NOT_READY', 'TIMEOUT', 'INVALID_ARGS'];
/** The links the office opens (openLink): to a conversation in Cindy, and to the auxiliary models in its settings, one of which writes the summaries. */
const LINK_RE = /^cindy:\/\/(?:session\/[^/?#\s]+(?:\?[^#\s]+)?|settings-link\/model-groups\?device=[A-Za-z0-9_-]{1,128}&section=auxiliaryModels)$/;

/** The text of a tool result: its first text item (else the first item's text), or ''. */
function textOf(result) {
  const content = Array.isArray(result && result.content) ? result.content : [];
  const item = content.find((c) => c && c.type === 'text' && typeof c.text === 'string') || content[0];
  return item && typeof item.text === 'string' ? item.text : '';
}

/** A failed call as an Error whose code is the error code in its message where there is one. */
function callError(message) {
  const text = String(message || '').slice(0, 300);
  const m = text.match(/\b[A-Z][A-Z_]{4,}\b/);
  const code = m ? m[0] : /\btimed?\s*out\b/i.test(text) ? 'TIMEOUT' : 'TOOL_FAILED';
  return Object.assign(new Error(text || code), { code });
}

/**
 * The data of an office_view result; throws (err.code) when the tool failed. A host may wrap the plugin's result once more: an
 * object structuredContent inside it is then the data.
 */
export function viewToolData(result) {
  if (!isObj(result)) throw callError('TOOL_FAILED: no result');
  if (result.isError) throw callError(textOf(result) || 'TOOL_FAILED');
  let data = isObj(result.structuredContent) ? result.structuredContent : null;
  if (!data) {
    try {
      data = JSON.parse(textOf(result));
    } catch (_) {
      data = null;
    }
  }
  if (isObj(data) && data.isError === true) throw callError(textOf(data) || 'TOOL_FAILED');
  if (isObj(data) && isObj(data.structuredContent)) data = data.structuredContent;
  if (!isObj(data)) throw callError('TOOL_FAILED: unreadable result');
  return data;
}

/** The result of a call of office_view as the host hands it over, or an Error with a code when the call fails. */
async function callTool(app, args, timeout) {
  if (!app || typeof app.callServerTool !== 'function') throw callError('TOOL_FAILED: not connected');
  try {
    return await app.callServerTool({ name: VIEW_TOOL, arguments: args }, { timeout });
  } catch (e) {
    if (e && typeof e.code === 'string' && /^[A-Z][A-Z_]{2,}$/.test(e.code)) throw Object.assign(new Error(String(e.message || e.code)), { code: e.code });
    throw callError(e && e.message ? e.message : e);
  }
}

/** Calls office_view: its data, or an Error with a code when the call or the tool fails. */
export async function callViewTool(app, args, timeoutMs = CALL_TIMEOUT_MS[args.op]) {
  return viewToolData(await callTool(app, args, timeoutMs));
}

/**
 * Has the logic page keep the group photo (`data`: the PNG as base64 text): { hash, fileName, link }. `link`: the picture as a
 * resource_link, which Cindy grants to this view for app.downloadFile, or null.
 */
export async function photoViaTool(app, data, fileName, replaces, viewId) {
  // replaces: the photo of the same shot kept before, let go once this one is kept. viewId: only this view may replace it.
  const result = await callTool(app, { op: 'photo', data, fileName, ...(replaces ? { replaces } : {}), ...(viewId ? { viewId } : {}) }, 60000);
  const d = viewToolData(result);
  // A host may wrap the plugin's result once more (viewToolData): its items are then one level down.
  const items = [result.content, isObj(result.structuredContent) && result.structuredContent.content].filter(Array.isArray).flat();
  const link = items.find((c) => isObj(c) && c.type === 'resource_link' && typeof c.uri === 'string' && c.uri) || null;
  return { hash: typeof d.hash === 'string' ? d.hash : '', fileName: typeof d.fileName === 'string' && d.fileName ? d.fileName : fileName, link };
}

/**
 * Saves the photo where the owner says (Cindy's save dialog): by the link Cindy granted, else the picture itself. True when
 * saved, false when called off; rejects (UNSUPPORTED) without downloadFile, or when the host fails.
 */
export async function savePhotoFile(app, { link, data, fileName }) {
  if (!app || typeof app.downloadFile !== 'function') throw callError('UNSUPPORTED: no downloadFile');
  const save = async (item) => {
    const r = await app.downloadFile({ contents: [item] });
    return !(r && r.isError);
  };
  if (link) {
    try {
      return await save({ ...link, name: fileName });
    } catch (e) {
      if (typeof data !== 'string' || !data) throw callError(e && e.message ? e.message : e);
      // Not granted after all: the picture itself.
    }
  }
  try {
    return await save({ type: 'resource', resource: { uri: 'file:///' + fileName, mimeType: 'image/png', blob: data } });
  } catch (e) {
    throw callError(e && e.message ? e.message : e);
  }
}

/** What the tool says of /kv, answered the way fetch answers: ok for a 2xx status. */
function kvResponse(status, value) {
  const s = Number.isInteger(status) && status >= 100 && status <= 599 ? status : 0; // no status: not ok
  return { ok: s >= 200 && s < 300, status: s, json: async () => value, text: async () => JSON.stringify(value) };
}

// What ties toolKvFetch to toolLocks, by App: `token` is the lock's while a request's fn runs, lent to the writes; `tail`
// is the last request, settled either way.
const kvLeases = new WeakMap();

/** This App's lease (no App: a throwaway one, as every call then fails as not connected). */
function kvLease(app) {
  if (!app || (typeof app !== 'object' && typeof app !== 'function')) return { token: null, tail: Promise.resolve() };
  let lease = kvLeases.get(app);
  if (!lease) kvLeases.set(app, (lease = { token: null, tail: Promise.resolve() }));
  return lease;
}

/**
 * fetch('/kv') for this page: GET and PUT of the whole object through the tool, answered as fetch answers. A PUT carries the
 * token of the lock this page holds (toolLocks): without one that still holds it the logic page writes nothing (LOCK_LOST). A
 * body longer than the tool takes is refused unsent (413).
 */
export function toolKvFetch(app) {
  return async (url, init = {}) => {
    if (url !== '/kv') throw callError('INVALID_ARGS: only /kv');
    const method = String((init && init.method) || 'GET').toUpperCase();
    if (method === 'GET') {
      const data = await callViewTool(app, { op: 'kv-get' });
      return kvResponse(data.status, isObj(data.value) ? data.value : null);
    }
    if (method === 'PUT') {
      if (typeof init.body !== 'string') throw callError('INVALID_ARGS: the body is JSON text');
      if (init.body.length > KV_BODY_MAX) return kvResponse(413, null);
      const { token } = kvLease(app);
      const data = await callViewTool(app, token ? { op: 'kv-put', body: init.body, token } : { op: 'kv-put', body: init.body });
      return kvResponse(data.status, null);
    }
    throw callError('INVALID_ARGS: ' + method);
  };
}

/**
 * navigator.locks for this page (only `request(name, fn)`): the logic page takes the lock and holds it while fn runs, 15 s at
 * most. When it cannot be had, fn does not run and the promise rejects: nothing is ever written outside the lock. Requests run
 * one at a time, so the token lent is always that of the fn running.
 */
export function toolLocks(app) {
  const lease = kvLease(app);
  /** fn once, under a lock taken for it. */
  const once = async (name, fn) => {
    const { token } = await callViewTool(app, { op: 'lock', name });
    if (typeof token !== 'string' || !token) throw callError('TOOL_FAILED: no lock token');
    lease.token = token;
    try {
      return await fn();
    } finally {
      lease.token = null;
      try {
        await callViewTool(app, { op: 'unlock', token });
      } catch (_) { /* the logic page lets it go by itself */ }
    }
  };
  const run = async (name, fn) => {
    try {
      return await once(name, fn);
    } catch (e) {
      if (!e || e.code !== 'LOCK_LOST') throw e;
      // Nothing was written: this page was paused past the 15 s (throttled timers, the machine asleep), and another page may
      // have saved since. fn once more, the whole read, merge and write, under a fresh lock.
      return once(name, fn);
    }
  };
  return {
    request(name, fn) {
      const done = lease.tail.then(() => run(name, fn));
      lease.tail = done.then(() => {}, () => {});
      return done;
    },
  };
}

/** 'dark' or 'light' as the host context says (MCP Apps `theme`), else null. */
export function hostTheme(ctx) {
  const t = isObj(ctx) ? ctx.theme : null;
  return t === 'dark' || t === 'light' ? t : null;
}

/** The host's language tag (MCP Apps `locale`, e.g. 'zh-CN' or 'en-US'), else null. */
export function hostLocale(ctx) {
  const l = isObj(ctx) && typeof ctx.locale === 'string' ? ctx.locale.trim() : '';
  return l && l.length <= 64 ? l : null;
}

/**
 * The host's style variables as [name, value] pairs for the page's root: only names of the MCP Apps families, so that a host
 * can never set one of the page's own, and only text of sane length.
 */
export function hostStyleVariables(ctx) {
  const vars = isObj(ctx) && isObj(ctx.styles) && isObj(ctx.styles.variables) ? ctx.styles.variables : {};
  const out = [];
  for (const [name, value] of Object.entries(vars)) {
    if (!/^--(?:color|font|border|shadow)-[a-z0-9-]{1,60}$/.test(name)) continue;
    if (typeof value !== 'string' || value.length > 400) continue;
    const v = value.trim();
    if (v) out.push([name, v]);
  }
  return out;
}

/**
 * The title-bar view's link to the logic page, with the face of the plugin pages' Bridge (app.js), over office_view. Each
 * hello keeps the logic page running and brings the snapshot when this page has not seen it (by its revision). opts:
 * validSnapshot(snapshot); for tests viewId, isVisible(), setTimeout and clearTimeout.
 */
export class AppBridge {
  constructor(app, onSnapshot, onConnected, opts = {}) {
    this.app = app;
    this.viewId = opts.viewId || Math.random().toString(36).slice(2) + Date.now().toString(36);
    this.onSnapshot = onSnapshot;
    this.onConnected = onConnected;
    this.onLooks = null;
    this.connected = false;
    this.rev = null; // the revision of the last snapshot taken (none yet: the first hello sends none)
    this.pictures = new Pictures();
    this.looksRev = null; // looksRev at the last hello answered
    this.timer = null;
    this.inFlight = null; // the hello under way
    this.again = false; // a hello was asked for while one was under way
    this.stopped = false;
    this.isVisible = opts.isVisible || (() => typeof document === 'undefined' || document.visibilityState !== 'hidden');
    this.setTimeout = opts.setTimeout || ((f, ms) => setTimeout(f, ms));
    this.clearTimeout = opts.clearTimeout || ((h) => clearTimeout(h));
    this.validSnapshot = opts.validSnapshot || isObj;
  }

  start() {
    this._hello();
  }

  /** Say hello now, or right after the one under way, then again on the pace for the page's visibility. */
  _hello() {
    if (this.stopped) return;
    if (this.inFlight) {
      this.again = true;
      return;
    }
    this.clearTimeout(this.timer);
    this.timer = null;
    this.inFlight = this._poll().finally(() => {
      this.inFlight = null;
      if (this.stopped) return;
      if (this.again) {
        this.again = false;
        this._hello();
      } else {
        this.timer = this.setTimeout(() => {
          this.timer = null;
          this._hello();
        }, this.isVisible() ? HELLO_VISIBLE_MS : HELLO_HIDDEN_MS);
      }
    });
  }

  async _poll() {
    const args = { op: 'hello', viewId: this.viewId, visible: Boolean(this.isVisible()) };
    if (this.rev !== null) args.rev = this.rev;
    let data;
    try {
      data = await callViewTool(this.app, args);
    } catch (_) {
      return; // the logic page may still be starting: the next hello asks again
    }
    if (this.stopped) return;
    if (!this.connected) {
      this.connected = true;
      this.onConnected();
    }
    // A snapshot only with the revision it goes with (an odd revision: none, so the next hello gets it again).
    if (isObj(data.snapshot) && this.validSnapshot(data.snapshot)) {
      this.rev = Number.isInteger(data.rev) && data.rev >= 0 ? data.rev : null;
      const complete = this.pictures.into(data.snapshot, isObj(data.pictures) ? data.pictures : null);
      this.onSnapshot(data.snapshot);
      if (!complete && args.rev !== undefined) {
        // An answer with newer pictures was lost: a view that says it has nothing is sent them (host/viewtool.js).
        this.rev = null;
        this.again = true;
      }
    }
    if (Number.isFinite(data.looksRev)) {
      const last = this.looksRev;
      this.looksRev = data.looksRev;
      if (last !== null && last !== data.looksRev && this.onLooks) this.onLooks();
    }
  }

  /**
   * What the plugin's pages ask over the channel, by the same names: the logic page's answer, or { ok: false, error } for a
   * failed call. After a retry, an answer and a hand-out the fresh snapshot is fetched at once.
   */
  async request(type, payload = {}, timeoutMs = type === 'search' && payload.scope === 'messages' ? SEARCH_TIMEOUT_MS : LONG.includes(type) ? ANSWER_TIMEOUT_MS : 15000) {
    if (!REQUESTS[type]) return { ok: false, error: 'UNSUPPORTED' };
    const args = { op: type, viewId: this.viewId };
    for (const k of REQUESTS[type]) if (payload[k] !== undefined) args[k] = payload[k];
    try {
      return await callViewTool(this.app, args, timeoutMs);
    } catch (e) {
      const code = (e && e.code) || 'TOOL_FAILED';
      return { ok: false, error: (type === 'search' || type === 'link') && !SEARCH_ERRORS.includes(code) ? 'FAILED' : code };
    } finally {
      if (type === 'retry' || type === 'answer' || type === 'req-send') this._hello();
    }
  }

  /** Opens one of LINK_RE's links in Cindy's main window, which only this view can. Whether Cindy took it; never throws. */
  async openLink(url) {
    if (typeof url !== 'string' || url.length > 8192 || !LINK_RE.test(url)) return false;
    if (!this.app || typeof this.app.openLink !== 'function') return false;
    try {
      const r = await this.app.openLink({ url });
      return !(r && r.isError);
    } catch (_) {
      return false;
    }
  }

  stop() {
    this.stopped = true;
    this.clearTimeout(this.timer);
    this.timer = null;
    callViewTool(this.app, { op: 'bye', viewId: this.viewId }).catch(() => {});
  }
}
