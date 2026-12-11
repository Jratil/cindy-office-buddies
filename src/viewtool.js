// The office in Cindy's right sidebar on every page, a new conversation too, opened from an icon at
// the top right of Cindy's window (owner, 2026-12-10). Cindy 0.1.168 allows that only as an MCP Apps
// view: a page served on an origin of its own (cindy-mcp-app://…). It cannot reach the plugin's /kv
// or /wake, cannot hear the BroadcastChannel the plugin's pages use to talk to the logic page, and
// cannot share their Web Locks; what it can do is call the plugin's app-only tools
// (app.callServerTool), which reach the logic page as ordinary tool calls, with no approval prompt.
// So it talks to the logic page through one such tool, office_view, with an op for each thing:
//   hello / bye      the view is there, or gone, as a page on the channel says; hello brings back
//                    the snapshot when the view is new or has an older one (rev), and looksRev,
//                    which goes up when a look is changed from a chat (the view reads them again);
//   open / retry     open a conversation in Cindy; try again after a refusal;
//   kv-get / kv-put  /kv, through the logic page's own fetch;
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
//                    title looked at again (deleted or hidden ones dropped), the report as it stands.
// The logic page runs it (logic.js) with what each op needs passed in; everything here is plain.

import { KV_LOCK } from './kvstore.js';
import { SOUND_KINDS } from './sounds.js';

export const VIEW_TOOL = 'office_view';

const OPS = ['hello', 'bye', 'open', 'retry', 'kv-get', 'kv-put', 'lock', 'unlock'];
OPS.push('answer'); // a buddy's request answered from the view (answers.js)
// The year in review about to be shown or saved: its titled sessions looked at again (logic.js checkReport).
OPS.push('report-check');
OPS.push('sound'); // may the view play a sound (sounds.js): name is wait, done or error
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
    let value;
    try {
      value = JSON.parse(body);
    } catch (_) {
      return { error: 'body is not JSON' };
    }
    // /kv is one object, written whole: anything else would wipe what the other pages keep there.
    return isObj(value) ? { op, body } : { error: 'body must be a JSON object' };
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
  // The target is checked by the logic page's open(), as one from a page on the channel.
  if (op === 'open') return { op, viewId: args.viewId, target: args.target };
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
  if (a.op === 'kv-put') return { status: statusOf(await kvFetch(deps.fetch, { method: 'PUT', body: a.body })) };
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
 *   fetch: the logic page's fetch (for /kv); locks: a ViewLocks;
 *   photo(data, fileName, replaces, viewId) → { hash, url, fileName } once Cindy keeps the photo
 *     (throws, code DEPOSIT_FAILED, when it does not), the one it replaces let go;
 *   checkReport(year) → { ok: true, changed, report } or { ok: false, error }.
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
 * once), and one that never unlocks (closed half-way) holds the other pages up 15 s at most. With
 * no Web Locks here the token holds nothing, as the pages then write without a lock too (updateKv).
 * opts: { locks, setTimeout, clearTimeout } (the logic page's, so tests can run the clock).
 */
export class ViewLocks {
  constructor(opts = {}) {
    this.locks = opts.locks && typeof opts.locks.request === 'function' ? opts.locks : null;
    this.setTimeout = opts.setTimeout || ((f, ms) => setTimeout(f, ms));
    this.clearTimeout = opts.clearTimeout || ((h) => clearTimeout(h));
    this.held = new Map(); // token → let the lock go
  }

  /** Resolves with a token once the lock is held; rejects with code LOCK_TIMEOUT after 10 s. */
  take(name) {
    const token = newToken();
    if (!this.locks) return Promise.resolve(token);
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
          const auto = this.setTimeout(() => this.release(token), LOCK_HOLD_MS);
          this.held.set(token, () => {
            this.held.delete(token);
            this.clearTimeout(auto);
            letGo();
          });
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

  /** Let a lock go. A token that holds nothing (unknown, or let go already) is fine. */
  release(token) {
    const letGo = this.held.get(token);
    if (letGo) letGo();
  }
}
