// The office in Cindy's right sidebar on every page, a new conversation too, opened from an icon at
// the top right of Cindy's window. Cindy 0.1.168 allows that only as an MCP Apps view: a page served
// on an origin of its own (cindy-mcp-app://…). It cannot reach the plugin's /kv
// or /wake, cannot hear the BroadcastChannel the plugin's pages use to talk to the logic page, and
// cannot share their Web Locks; what it can do is call the plugin's app-only tools
// (app.callServerTool), which reach the logic page as ordinary tool calls, with no approval prompt.
// So it talks to the logic page through one such tool, office_view, with an op for each thing:
//   hello / bye      the view is there, or gone, as a page on the channel says; hello brings back
//                    the snapshot when the view is new or has an older one (rev), and looksRev,
//                    which goes up when a look is changed from a chat (the view reads them again);
//   open / retry     open a conversation in Cindy; try again after a refusal;
//   kv-get / kv-put  /kv, through the logic page's own fetch; a kv-put carries the token of the
//                    lock the view took for it and is written only while that lock is still held;
//   lock / unlock    the pages' /kv lock, held here on the view's behalf, so a write from the
//                    sidebar and one from another page never overwrite each other;
//   answer           the owner's answer to a buddy's request, clicked in the view (answers.js);
//                    the call lasts until Cindy took it, a confirmation box of Cindy's included;
//   sound            may the view play a sound for what it just saw (sounds.js): the logic page
//                    says yes to one page, not every page that is open, and never when muted;
//   photo            the group photo (More → 拍合影): kept in Cindy's media library, and handed back
//                    as a link the view can save as a file (app.downloadFile); with `replaces`, the
//                    photo of the same shot this view kept before is let go (the 「显示名字」 switch);
//   report-check     the year in review about to be shown or saved: the sessions it names by their
//                    title looked at again (deleted or hidden ones dropped), the report as it stands;
//   search           what the owner types in the search box, looked for by name (scope names: buddies,
//                    conversations, summaries, from memory) or in what was said (scope messages:
//                    Cindy's own history search, a page at a time, next is the cursor of the next);
//   link             the cindy:// link of a message the search found, for app.openLink.
// The logic page runs it (logic.js) with what each op needs passed in; everything here is plain.

import { KV_LOCK } from './kvstore.js';
import { SOUND_KINDS } from './sounds.js';
import { QUERY_MAX, cleanQuery } from './search.js';

export const VIEW_TOOL = 'office_view';

const OPS = ['hello', 'bye', 'open', 'retry', 'kv-get', 'kv-put', 'lock', 'unlock'];
OPS.push('answer'); // a buddy's request answered from the view (answers.js)
// The year in review about to be shown or saved: its titled sessions looked at again (logic.js checkReport).
OPS.push('report-check');
OPS.push('sound'); // may the view play a sound (sounds.js): name is wait, done or error
OPS.push('search', 'link'); // the search box, and the link to a message it found (logic.js)
const BODY_MAX = 60000; // the whole stored object as JSON text (the host itself takes at most 64 KB)
const LOCK_WAIT_MS = 10000; // a tool call is not kept waiting longer: the view can try again
const LOCK_HOLD_MS = 15000; // a view closed before it unlocked holds the other pages up no longer

// The group photo (photo.js) comes as its PNG in base64 text. Cindy takes at most 4 MiB in one
// message from a view (MCP_APPS_MAX_BYTES), so the picture is at most PHOTO_MAX_BYTES (apphost.js
// keeps the same number: the page takes the photo smaller when it would not fit).
export const PHOTO_OP = 'photo';
export const PHOTO_MAX_BYTES = 2900000;
const PHOTO_B64_MAX = Math.ceil(PHOTO_MAX_BYTES / 3) * 4;
const PNG_B64 = 'iVBORw0KGgo'; // what the base64 of a PNG starts with (its signature)
const B64_RE = /^[A-Za-z0-9+/]+={0,2}$/;
// A file name, no folders: what the owner's save dialog offers.
const PHOTO_NAME_RE = /^[^\\/:*?"<>|\u0000-\u001f\u007f]{1,76}\.png$/u;

// What was typed, before it is cleaned (search.js cleanQuery: one line, QUERY_MAX characters): with its
// spaces and characters written as a pair it may be longer, but not by much.
const QUERY_TEXT_MAX = QUERY_MAX * 4;
/** The longest cursor of a page of messages found (the logic page makes them, logic.js pageCursor). */
export const CURSOR_MAX = 4000;
const CHAT_KEY_MAX = 330; // a computer's id and a session's
/** The conversations a search of the names may ask about at once (chats). */
export const CHATS_MAX = 40;

const isObj = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v);
const isId = (v) => typeof v === 'string' && v.length > 0 && v.length <= 80;
const coded = (code) => Object.assign(new Error(code), { code });

/**
 * An office_view call's arguments, checked: { op, … } with the fields that op takes, or { error }
 * saying what is wrong. Fields an op does not take are left out.
 */
export function viewToolArgs(args) {
  if (!isObj(args)) return { error: 'arguments must be an object' };
  const op = args.op;
  if (!OPS.includes(op) && op !== PHOTO_OP) return { error: `unknown op ${typeof op === 'string' ? op.slice(0, 40) : typeof op}` };
  if (op === 'kv-get') return { op };
  if (op === PHOTO_OP) return photoArgs(args);
  if (op === 'kv-put') {
    const body = args.body;
    if (typeof body !== 'string' || body.length > BODY_MAX) return { error: `body must be JSON text of at most ${BODY_MAX} characters` };
    // The token of the lock taken for this write. Whether it still holds the lock is for runOp to
    // say: a write without one is refused there like one whose lock was let go (LOCK_LOST).
    const token = args.token;
    if (token !== undefined && !isId(token)) return { error: 'token must be a string of 1–80 characters' };
    let value;
    try {
      value = JSON.parse(body);
    } catch (_) {
      return { error: 'body is not JSON' };
    }
    // /kv is one object, written whole: anything else would wipe what the other pages keep there.
    if (!isObj(value)) return { error: 'body must be a JSON object' };
    return token === undefined ? { op, body } : { op, body, token };
  }
  if (op === 'lock') return args.name === KV_LOCK ? { op, name: KV_LOCK } : { error: `name must be ${KV_LOCK}` };
  if (op === 'unlock') return isId(args.token) ? { op, token: args.token } : { error: 'token must be a string of 1–80 characters' };
  // hello, bye, open and retry: from a view, by its id (as on the channel).
  if (!isId(args.viewId)) return { error: 'viewId must be a string of 1–80 characters' };
  if (op === 'hello') {
    if (typeof args.visible !== 'boolean') return { error: 'visible must be true or false' };
    if (args.rev !== undefined && !(Number.isSafeInteger(args.rev) && args.rev >= 0)) return { error: 'rev must be a whole number, 0 or more' };
    return { op, viewId: args.viewId, visible: args.visible, rev: args.rev };
  }
  if (op === 'report-check') return Number.isSafeInteger(args.year) && args.year >= 2000 && args.year <= 2100 ? { op, viewId: args.viewId, year: args.year } : { error: 'year must be a whole number from 2000 to 2100' };
  if (op === 'search') return searchArgs(args);
  // The target is checked by the logic page's open(), as one from a page on the channel.
  if (op === 'open') return { op, viewId: args.viewId, target: args.target };
  // A target with a message: checked by the logic page's messageLink(), as from the channel.
  if (op === 'link') return { op, viewId: args.viewId, target: args.target };
  // { companionId, interactionRef, answer }: checked by the logic page's answer(), as from the channel.
  if (op === 'answer') return { op, viewId: args.viewId, target: args.target };
  if (op === 'sound') return SOUND_KINDS.includes(args.name) ? { op, viewId: args.viewId, name: args.name } : { error: `name must be one of ${SOUND_KINDS.join(', ')}` };
  return { op, viewId: args.viewId };
}

/**
 * The group photo's arguments, checked (from the title-bar view's office_view, or a page on the
 * channel): { op: 'photo', data (the PNG as base64 text, at most PHOTO_MAX_BYTES of picture),
 * fileName (what to save it as: a name ending in .png, no folders) }, or { error }.
 */
export function photoArgs(args) {
  const data = isObj(args) ? args.data : null;
  if (typeof data !== 'string' || data.length > PHOTO_B64_MAX || data.length % 4 || !B64_RE.test(data)) return { error: `data must be base64 text of at most ${PHOTO_B64_MAX} characters` };
  if (!data.startsWith(PNG_B64)) return { error: 'data must be a PNG picture' };
  const fileName = args.fileName;
  if (typeof fileName !== 'string' || !PHOTO_NAME_RE.test(fileName)) return { error: 'fileName must be a file name ending in .png (at most 80 characters, no folders)' };
  // The photo of the same shot kept before, to be let go once this one is kept (the photo window's
  // 「显示名字」 switch flipped); the logic page lets go only a photo it kept itself.
  // The view it comes from, when given: only that view may later have this photo replaced.
  const view = isId(args.viewId) ? { viewId: args.viewId } : {};
  if (args.replaces === undefined) return { op: PHOTO_OP, data, fileName, ...view };
  if (typeof args.replaces !== 'string' || !/^[0-9a-f]{64}$/.test(args.replaces)) return { error: 'replaces must be the hash of a photo kept before (64 hex digits)' };
  return { op: PHOTO_OP, data, fileName, replaces: args.replaces, ...view };
}

/**
 * A search's arguments, checked (from the title-bar view's office_view, or a page on the channel):
 * { op: 'search', viewId, q (what was typed), scope: 'names' | 'messages', cursor? (`next` of the page
 * before), for names timeline?, stageSession? and chats? (ids of conversations), and for messages chat? (the
 * one conversation to look in: search.js sessionKey) }, or { error }.
 */
export function searchArgs(args) {
  const q = isObj(args) ? args.q : null;
  const browse = q === '' && args.scope === 'names' && args.days !== undefined;
  if (typeof q !== 'string' || q.length > QUERY_TEXT_MAX || (!browse && !cleanQuery(q))) return { error: `q must be text to search for, at most ${QUERY_TEXT_MAX} characters` };
  if (args.scope !== 'names' && args.scope !== 'messages') return { error: 'scope must be names or messages' };
  const a = { op: 'search', viewId: args.viewId, q, scope: args.scope };
  if (args.days !== undefined) {
    if (![0, 1, 3, 7, 30].includes(args.days)) return { error: 'invalid date range' };
    a.days = args.days;
  }
  if (args.timeline !== undefined) {
    if (typeof args.timeline !== 'boolean' || args.scope !== 'names') return { error: 'invalid timeline' };
    a.timeline = args.timeline;
  }
  if (args.stageSession !== undefined) {
    const id = args.stageSession;
    if (!a.timeline || typeof id !== 'string' || !id || id.length > 200 || id.includes('::')) return { error: 'invalid stage session' };
    a.stageSession = id;
  }
  if (args.chats !== undefined) {
    const ids = args.chats;
    if (args.scope !== 'names' || !Array.isArray(ids) || ids.length > CHATS_MAX || !ids.every((id) => typeof id === 'string' && id && id.length <= 200)) return { error: `chats must be at most ${CHATS_MAX} session ids` };
    a.chats = ids.slice();
  }
  if (args.chat !== undefined) {
    if (args.scope !== 'messages' || typeof args.chat !== 'string' || !args.chat || args.chat.length > CHAT_KEY_MAX) return { error: `chat must be a conversation's key of at most ${CHAT_KEY_MAX} characters` };
    a.chat = args.chat;
  }
  if (args.cursor === undefined || args.cursor === null) return a;
  if (typeof args.cursor !== 'string' || !args.cursor || args.cursor.length > CURSOR_MAX) return { error: `cursor must be the next of the page before (a string of 1–${CURSOR_MAX} characters)` };
  return { ...a, cursor: args.cursor };
}

/** A tool result: the data as JSON text (what any MCP client reads) and as structuredContent. */
const answer = (data) => ({ ok: true, result: { content: [{ type: 'text', text: JSON.stringify(data) }], structuredContent: data } });
const fail = (errorCode, message) => ({ ok: false, errorCode, message });

/**
 * The photo's answer: { hash, fileName } as for any op, and the picture itself as a resource_link
 * (its cindy-media address, named fileName), which Cindy grants to the view that called, so the view
 * can offer it in a save dialog (app.downloadFile) and show it from its own origin.
 */
function photoAnswer(d) {
  const data = { hash: d.hash, fileName: d.fileName };
  return { ok: true, result: { content: [{ type: 'text', text: JSON.stringify(data) }, { type: 'resource_link', uri: d.url, name: d.fileName, mimeType: 'image/png' }], structuredContent: data } };
}

/** fetch on /kv; a fetch that throws, or gives no response, is KV_FAILED. */
async function kvFetch(fetchFn, init) {
  let r = null;
  try {
    r = await (init ? fetchFn('/kv', init) : fetchFn('/kv'));
  } catch (_) { /* below */ }
  if (!r || typeof r !== 'object') throw coded('KV_FAILED');
  return r;
}

const statusOf = (r) => (Number.isInteger(r.status) ? r.status : 0);

/** One checked call: the data to answer with; throws a coded error when it cannot. */
async function runOp(a, deps) {
  if (a.op === 'hello') {
    const isNew = deps.hello(a.viewId, a.visible);
    if (isNew === null) throw coded('NO_ROOM');
    const { rev, looksRev } = deps.revs();
    // The snapshot only when the view has none or not the latest one: most hellos stay a few bytes.
    return isNew || a.rev !== rev ? { rev, looksRev, snapshot: deps.snapshot() } : { rev, looksRev };
  }
  if (a.op === 'bye') {
    deps.bye(a.viewId);
    return {};
  }
  if (a.op === 'open') return deps.open(a.target);
  if (a.op === 'answer') return deps.answer(a.target);
  if (a.op === 'report-check') return deps.checkReport(a.year);
  if (a.op === 'sound') return deps.sound(a.name);
  if (a.op === 'search') return deps.search(a);
  if (a.op === 'link') return deps.link(a.target);
  if (a.op === 'retry') {
    await deps.retry();
    return { ok: true };
  }
  if (a.op === 'kv-get') {
    const r = await kvFetch(deps.fetch);
    // What is stored, as readKv reads it; a refusal or anything but one object gives null.
    let value = null;
    if (r.ok !== false) {
      try {
        const j = await r.json();
        if (isObj(j)) value = j;
      } catch (_) { /* not JSON */ }
    }
    return { status: statusOf(r), value };
  }
  if (a.op === 'kv-put') {
    // Only while the lock the view took for this write is still held for it, and the lock is kept
    // until the write has landed. A view paused past the 15 s hold (throttled timers, the machine
    // asleep) would otherwise put back the whole object it read before, over what another page
    // saved since. Refused (LOCK_LOST), nothing is written, and the view reads, merges and writes
    // again under a fresh lock (apphost.js toolLocks).
    const status = await deps.locks.whileHeld(a.token, async () => statusOf(await kvFetch(deps.fetch, { method: 'PUT', body: a.body })));
    // The view saved its switches: what the logic page uses of them is read again (not waited for).
    if (status >= 200 && status < 300 && deps.kvChanged) deps.kvChanged();
    return { status };
  }
  if (a.op === PHOTO_OP) return deps.photo(a.data, a.fileName, a.replaces, a.viewId);
  if (a.op === 'lock') return { token: await deps.locks.take(a.name) };
  if (a.op === 'unlock') {
    deps.locks.release(a.token);
    return {};
  }
  throw coded('UNKNOWN_OP');
}

/**
 * Run one office_view call. deps (from the logic page):
 *   hello(viewId, visible) → true for a view not seen before, false for one already there, null
 *     when there is no room for another (it is not added); bye(viewId);
 *   revs() → { rev, looksRev }; snapshot() → the snapshot, as the logic page broadcasts it;
 *   open(target) → what a page on the channel gets back ({ ok: true } or { ok: false, error });
 *   answer(target) → the same for an answer ({ ok: true, answered } or { ok: false, error });
 *   retry() → settles once the refresh is done;
 *   fetch: the logic page's fetch (for /kv); locks: a ViewLocks; kvChanged() after a kv-put that
 *     was written (not waited for);
 *   photo(data, fileName, replaces, viewId) → { hash, url, fileName } once Cindy keeps the photo
 *     (throws, code DEPOSIT_FAILED, when it does not), the one it replaces let go;
 *   checkReport(year) → { ok: true, changed, report } or { ok: false, error };
 *   search({ q, scope, cursor?, viewId }) and link(target) → what a page on the channel gets back.
 * Returns { ok: true, result } (an MCP tool result) or { ok: false, errorCode, message }; never throws.
 */
export async function runViewTool(args, deps) {
  const a = viewToolArgs(args);
  if (a.error) return fail('INVALID_ARGS', a.error);
  try {
    const data = await runOp(a, deps);
    return a.op === PHOTO_OP ? photoAnswer(data) : answer(data);
  } catch (e) {
    const code = e && e.code;
    if (code === 'LOCK_TIMEOUT') return fail(code, `${KV_LOCK} stayed taken for ${LOCK_WAIT_MS / 1000} s; try again.`);
    // The code leads the message too: the view writes again on this refusal only, and finds the code
    // in the text of the failed call (apphost.js callError), whatever the host makes of errorCode.
    if (code === 'LOCK_LOST') return fail(code, `LOCK_LOST: ${KV_LOCK} was not held for this write (never taken, unlocked, or let go ${LOCK_HOLD_MS / 1000} s after it was granted); nothing was written. Lock, read and write again.`);
    if (code === 'DEPOSIT_FAILED') return fail(code, 'Cindy did not keep the photo in its media library; try again.');
    if (code === 'KV_FAILED') return fail(code, '/kv could not be reached.');
    if (code === 'NO_ROOM') return fail('TOOL_FAILED', 'Too many offices are open at once; try again in a moment.');
    return fail('TOOL_FAILED', 'Something went wrong in Office Buddies; please try again.');
  }
}

// ── The /kv lock, held for a view ───────────────────────────────────────────────────────────

/** A token for a lock held for a view: random, so one view cannot let go of another's. */
function newToken() {
  const c = typeof crypto !== 'undefined' && crypto && typeof crypto.getRandomValues === 'function' ? crypto : null;
  if (c) return Array.from(c.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');
  return Date.now().toString(36) + Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2);
}

/**
 * The pages' /kv lock (kvstore.js), taken in the logic page for a view that cannot take Web Locks
 * itself (the sidebar's view is on an origin of its own) and held until that view unlocks it. A
 * view is not kept waiting more than 10 s (LOCK_TIMEOUT; a grant that comes after that is let go at
 * once), and one that never unlocks (closed half-way) holds the other pages up 15 s at most (a
 * write it began then lands first). The view's writes are taken only while its token still holds
 * the lock (whileHeld). With no Web Locks here the token holds nothing, as the pages then write
 * without a lock too (updateKv), but it is known and runs out the same way, so a write is checked
 * alike.
 * opts: { locks, setTimeout, clearTimeout } (the logic page's, so tests can run the clock).
 */
export class ViewLocks {
  constructor(opts = {}) {
    this.locks = opts.locks && typeof opts.locks.request === 'function' ? opts.locks : null;
    this.setTimeout = opts.setTimeout || ((f, ms) => setTimeout(f, ms));
    this.clearTimeout = opts.clearTimeout || ((h) => clearTimeout(h));
    this.held = new Map(); // token → { letGo, auto (its 15 s timer), writing (writes under way) }
  }

  /** Resolves with a token once the lock is held; rejects with code LOCK_TIMEOUT after 10 s. */
  take(name) {
    const token = newToken();
    if (!this.locks) {
      this._hold(token, () => {}); // holds nothing, but known and running out like one that does
      return Promise.resolve(token);
    }
    return new Promise((resolve, reject) => {
      let waiting = true;
      let timer = null;
      const giveUp = (code) => {
        if (!waiting) return;
        waiting = false;
        this.clearTimeout(timer);
        reject(coded(code));
      };
      timer = this.setTimeout(() => giveUp('LOCK_TIMEOUT'), LOCK_WAIT_MS);
      const granted = () => {
        // Granted after the view was told it timed out: returning at once lets the lock go.
        if (!waiting) return undefined;
        waiting = false;
        this.clearTimeout(timer);
        return new Promise((letGo) => {
          this._hold(token, letGo);
          resolve(token);
        });
      };
      try {
        Promise.resolve(this.locks.request(name, granted)).catch(() => giveUp('LOCK_FAILED'));
      } catch (_) {
        giveUp('LOCK_FAILED');
      }
    });
  }

  /** The lock is held for this token from now on: until release(token), or 15 s from now at most. */
  _hold(token, letGo) {
    const auto = this.setTimeout(() => this.release(token), LOCK_HOLD_MS);
    this.held.set(token, { letGo, auto, writing: 0 });
  }

  /**
   * Run write() (a view's kv-put) only while this token still holds the lock, and keep the lock
   * until the write has landed, so no other page reads /kv before it does. A token that holds
   * nothing (never given out, unlocked, or run out 15 s after the grant) throws LOCK_LOST, and
   * write never runs.
   */
  async whileHeld(token, write) {
    const h = this.held.get(token);
    if (!h) throw coded('LOCK_LOST');
    h.writing++;
    try {
      return await write();
    } finally {
      h.writing--;
      // Let go meanwhile (unlocked, or its 15 s ran out): the lock goes now that the write landed.
      if (!h.writing && this.held.get(token) !== h) h.letGo();
    }
  }

  /**
   * Let a lock go. A token that holds nothing (unknown, or let go already) is fine. No write is
   * taken with it from now on; one under way keeps the lock until it has landed (whileHeld).
   */
  release(token) {
    const h = this.held.get(token);
    if (!h) return;
    this.held.delete(token);
    this.clearTimeout(h.auto);
    if (!h.writing) h.letGo();
  }
}
