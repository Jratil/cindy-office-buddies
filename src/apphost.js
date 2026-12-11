// The office as an MCP Apps view (app-view.html): the page Cindy opens in its right sidebar from the
// Office Buddies button in the window title bar, on every page, a new conversation included. Cindy
// serves that page as one document on an origin of its own, so it cannot reach what the plugin's own
// pages use — the same-origin endpoints (/kv, /wake, /app-context), the BroadcastChannel to the logic
// page, their Web Locks. Its one way to the plugin is the MCP Apps SDK's App (Cindy's own copy, made
// and connected by the page's module script) calling the plugin's app-only tool office_view, which
// the logic page (main.js) answers. This module is the page's side of that: the tool's results read
// defensively, /kv and the pages' shared lock over the tool, the bridge that keeps the logic page
// running and brings its snapshots, and what the host context says about theme, colours and language.

/** The plugin's tool for this view (app-only: the AI never sees it). */
export const VIEW_TOOL = 'office_view';
// How often the view says hello: well inside the logic page's 16 s (visible) and 150 s (hidden) TTLs,
// and the snapshot comes with it when it changed. Hidden pages may only get a timer about once a minute.
export const HELLO_VISIBLE_MS = 2500;
export const HELLO_HIDDEN_MS = 60000;
/** The longest /kv object the tool writes, as JSON text (the host's own limit on /kv is 64 KB). */
export const KV_BODY_MAX = 60000;
/** How long the page waits for an answer to a buddy's request (Cindy's confirmation box may be open). */
export const ANSWER_TIMEOUT_MS = 10 * 60000;
/**
 * The biggest group photo (PNG bytes) the tool takes, as viewtool.js says: Cindy takes at most 4 MiB
 * in one message from this view, base64 included. A bigger photo is taken again at a smaller scale.
 */
export const PHOTO_MAX_BYTES = 2900000;

// How long a call may take before it counts as failed (the SDK would wait a minute): hello under
// the visible TTL; a lock waits up to 10 s on the logic page; a retry refreshes everything first.
const CALL_TIMEOUT_MS = { hello: 15000, bye: 5000, open: 15000, retry: 30000, 'kv-get': 20000, 'kv-put': 20000, lock: 20000, unlock: 10000 };
// An answer that allows a tool waits on Cindy's own confirmation box, for as long as the owner takes.
CALL_TIMEOUT_MS.answer = ANSWER_TIMEOUT_MS;
CALL_TIMEOUT_MS.sound = 5000; // a sound late is a sound wrong: give up soon
CALL_TIMEOUT_MS['report-check'] = 30000; // a few small reads of the session list, in the office's line

const isObj = (x) => Boolean(x) && typeof x === 'object' && !Array.isArray(x);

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
 * The data of an office_view result, or throws (err.code: INVALID_ARGS, LOCK_TIMEOUT, KV_FAILED,
 * TOOL_FAILED, …) when the tool failed. The data is the result's structuredContent when that is an
 * object, else the JSON in its text; a host may wrap the plugin's result once more, so when that
 * object has an object structuredContent of its own, that is the data (and when it says isError,
 * the call failed, as at the top).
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

/**
 * Call office_view with these arguments ({ op, … }) through the connected App: resolves to the data
 * (viewToolData), rejects with an Error that has a code when the call or the tool fails.
 */
export async function callViewTool(app, args, timeoutMs = 0) {
  if (!app || typeof app.callServerTool !== 'function') throw callError('TOOL_FAILED: not connected');
  let result;
  try {
    result = await app.callServerTool({ name: VIEW_TOOL, arguments: args }, { timeout: timeoutMs || CALL_TIMEOUT_MS[args.op] || 15000 });
  } catch (e) {
    if (e && typeof e.code === 'string' && /^[A-Z][A-Z_]{2,}$/.test(e.code)) throw Object.assign(new Error(String(e.message || e.code)), { code: e.code });
    throw callError(e && e.message ? e.message : e);
  }
  return viewToolData(result);
}

/**
 * The group photo through office_view (op photo): the logic page keeps it in Cindy's media library.
 * `data`: the PNG as base64 text; `fileName`: what to save it as. Resolves to { hash, fileName, link }
 * (link: the picture as the result's resource_link, which Cindy grants to this view for
 * app.downloadFile and gives an address of this view's own in _meta['cindy/file']; null when the
 * result has none); rejects with an Error that has a code when the call or the tool fails.
 */
export async function photoViaTool(app, data, fileName, replaces, viewId) {
  if (!app || typeof app.callServerTool !== 'function') throw callError('TOOL_FAILED: not connected');
  let result;
  try {
    // replaces: the photo of the same shot kept before (the 「显示名字」 switch flipped), let go once this one is kept.
    // viewId: this view's, so the photo it keeps can only be replaced by this view.
    result = await app.callServerTool({ name: VIEW_TOOL, arguments: { op: 'photo', data, fileName, ...(replaces ? { replaces } : {}), ...(viewId ? { viewId } : {}) } }, { timeout: 60000 });
  } catch (e) {
    if (e && typeof e.code === 'string' && /^[A-Z][A-Z_]{2,}$/.test(e.code)) throw Object.assign(new Error(String(e.message || e.code)), { code: e.code });
    throw callError(e && e.message ? e.message : e);
  }
  const d = viewToolData(result);
  // A host may wrap the plugin's result once more (viewToolData): its items are then one level down.
  const items = [result.content, isObj(result.structuredContent) && result.structuredContent.content].filter(Array.isArray).flat();
  const link = items.find((c) => isObj(c) && c.type === 'resource_link' && typeof c.uri === 'string' && c.uri) || null;
  return { hash: typeof d.hash === 'string' ? d.hash : '', fileName: typeof d.fileName === 'string' && d.fileName ? d.fileName : fileName, link };
}

/**
 * Save the group photo as a file where the owner says (MCP Apps app.downloadFile: Cindy opens its
 * save dialog, offering fileName): the link the photo op handed back when there is one (Cindy reads
 * the picture it granted), else the picture itself (`data`, base64) as an embedded resource. Resolves
 * to true when saved, false when the owner cancelled; rejects (code UNSUPPORTED) without
 * downloadFile, or when the host fails.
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
      // Not granted after all (an older host): the picture itself.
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

/**
 * fetch('/kv') for this page, so kvstore.js and customstore.js read and write /kv here as in the
 * plugin's pages: GET reads the stored object (json(): the object, or null when there is none), PUT
 * writes the whole object (init.body, JSON text, passed on as it is). It resolves like fetch
 * ({ ok, status, json(), text() }, ok for a 2xx status) and rejects, as fetch does when the network
 * fails, when the call fails; a body longer than the tool takes is refused here (413) unsent.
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
      const data = await callViewTool(app, { op: 'kv-put', body: init.body });
      return kvResponse(data.status, null);
    }
    throw callError('INVALID_ARGS: ' + method);
  };
}

/**
 * navigator.locks for this page (only `request(name, fn)`, as kvstore.js uses it): the logic page
 * takes the lock the plugin's pages share and holds it for this page while fn runs, and lets it go
 * after, whether fn succeeded or not (or by itself 15 s after granting it, should this page go away
 * first). When the lock cannot be had (LOCK_TIMEOUT after 10 s, or the call fails) fn does not run
 * and the promise rejects: nothing is ever written outside the lock.
 */
export function toolLocks(app) {
  return {
    async request(name, fn) {
      const { token } = await callViewTool(app, { op: 'lock', name });
      if (typeof token !== 'string' || !token) throw callError('TOOL_FAILED: no lock token');
      try {
        return await fn();
      } finally {
        try {
          await callViewTool(app, { op: 'unlock', token });
        } catch (_) { /* the logic page lets it go by itself */ }
      }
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
 * The style variables the host hands over (MCP Apps `styles.variables`; Cindy gives its colours as
 * --color-background-primary and the like), as [name, value] pairs to set on the page's root: only
 * names of the MCP Apps families (--color-, --font-, --border-, --shadow-), so a host can never set
 * one of the page's own, and only non-empty text of sane length (empty: the page's fallback stays).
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
 * The view's link to the logic page, standing in for the plugin pages' Bridge (app.js) with the same
 * face — start(), stop(), request(type, payload, timeoutMs), _hello(); onSnapshot, onState, onLooks —
 * over office_view. It says hello every HELLO_VISIBLE_MS while the page is visible and every
 * HELLO_HIDDEN_MS while hidden, at once when asked (the page became visible or hidden again), never
 * two at once; each hello keeps the logic page running and brings the snapshot when this page has not
 * seen it (by its revision). The first hello answered counts as connected; a looksRev other than the
 * last one (looks changed from a chat) calls onLooks. It says bye from stop() (the page goes away).
 * opts, for tests: viewId, isVisible(), setTimeout / clearTimeout, validSnapshot(snapshot).
 */
export class AppBridge {
  constructor(app, onSnapshot, onState, opts = {}) {
    this.app = app;
    this.viewId = opts.viewId || Math.random().toString(36).slice(2) + Date.now().toString(36);
    this.onSnapshot = onSnapshot;
    this.onState = onState;
    this.onLooks = null;
    this.connected = false;
    this.rev = null; // the revision of the last snapshot taken (none yet: the first hello sends none)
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

  /** Say hello now (or right after the one under way), then again on the cadence for the page's visibility. */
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
      this.onState('connected');
    }
    // A snapshot only with the revision it goes with (an odd revision: none, so the next hello gets it again).
    if (isObj(data.snapshot) && this.validSnapshot(data.snapshot)) {
      this.rev = Number.isInteger(data.rev) && data.rev >= 0 ? data.rev : null;
      this.onSnapshot(data.snapshot);
    }
    if (Number.isFinite(data.looksRev)) {
      const last = this.looksRev;
      this.looksRev = data.looksRev;
      if (last !== null && last !== data.looksRev && this.onLooks) this.onLooks();
    }
  }

  /**
   * What the plugin pages ask the logic page over the channel: 'open' (payload.target) and 'retry'.
   * Resolves to the logic page's answer ({ ok: true } or { ok: false, error }); a failed call is
   * { ok: false, error: its code }. After a retry the refreshed snapshot is fetched at once.
   * 'answer' (payload.target: a buddy's request and the owner's answer) likewise, the snapshot
   * without the answered request fetched right after.
   */
  async request(type, payload = {}, timeoutMs = 15000) {
    let args;
    if (type === 'open') args = { op: 'open', viewId: this.viewId, target: payload && payload.target };
    else if (type === 'retry') args = { op: 'retry', viewId: this.viewId };
    else if (type === 'answer') args = { op: 'answer', viewId: this.viewId, target: payload && payload.target };
    else if (type === 'sound') args = { op: 'sound', viewId: this.viewId, name: payload && payload.name };
    else if (type === 'report-check') args = { op: 'report-check', viewId: this.viewId, year: payload && payload.year };
    else return { ok: false, error: 'UNSUPPORTED' };
    try {
      return await callViewTool(this.app, args, timeoutMs);
    } catch (e) {
      return { ok: false, error: (e && e.code) || 'TOOL_FAILED' };
    } finally {
      if (type === 'retry') this._hello();
      if (type === 'answer') this._hello();
    }
  }

  stop() {
    this.stopped = true;
    this.clearTimeout(this.timer);
    this.timer = null;
    callViewTool(this.app, { op: 'bye', viewId: this.viewId }).catch(() => {});
  }
}
