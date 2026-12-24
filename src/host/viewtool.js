// The logic page's side of the title-bar view (host/apphost.js). That page is on an origin of its own and can only call the
// plugin's app-only tools, which come in as ordinary tool calls, with no approval prompt. So everything goes through one of
// them, office_view, with an op for each thing:
//   hello / bye      the view is there, or gone; hello brings the snapshot when the view has an older one (rev), the
//                    buddies' pictures when it has not those, and looksRev, up when a look is changed from a chat;
//   open / retry     open a conversation in Cindy; try again after a refusal;
//   kv-get / kv-put  /kv; written only while the lock whose token the call carries is still held;
//   lock / unlock    the pages' /kv lock, held here on the view's behalf;
//   answer           the owner's answer to a buddy's request: the call lasts until Cindy took it, its own box included;
//   sound            may the view play a sound for what it just saw;
//   photo            the group photo, kept in Cindy's media library and handed back as a link;
//   report-check     the sessions a year in review names by their title, looked at again;
//   search           by name, from memory, or in what was said, a page at a time;
//   link             the cindy:// link of a message the search found;
//   asked            what a group chat said that a task or conversation is at, and the link to it (host/asked.js);
//   req-info         the requirements' texts, whom they were handed to and how that stands (requirements/book.js);
//   req-text         what is to be done, as the owner wrote it;
//   req-send         one is handed out, on the owner's click (requirements/handout.js); lasts until Cindy has it;
//   req-start        the model and the permission of new conversations, asked for in a box of Cindy's.

import { isObj, coded } from '../shared/util.js';
import { KV_LOCK } from './kvstore.js';
import { SOUND_KINDS } from '../office/sounds.js';
import { QUERY_MAX, cleanQuery } from '../search/search.js';
import { cleanReqName, groupOfCard } from '../requirements/requirements.js';
import { REQ_SAY_MAX, REQ_TEXT_MAX } from '../requirements/message.js';
import { START_PERMISSIONS, handoutTo } from '../requirements/handout.js';

export const VIEW_TOOL = 'office_view';

const BODY_MAX = 60000; // the whole stored object as JSON text (the host itself takes at most 64 KB)
const LOCK_WAIT_MS = 10000; // a tool call is not kept waiting longer: the view can try again
const LOCK_HOLD_MS = 15000; // a view closed before it unlocked holds the other pages up no longer

// The group photo comes as its PNG in base64 text, and Cindy takes at most 4 MiB in one message from a view.
// host/apphost.js keeps the same number.
export const PHOTO_OP = 'photo';
export const PHOTO_MAX_BYTES = 2900000;
const PHOTO_B64_MAX = Math.ceil(PHOTO_MAX_BYTES / 3) * 4;
const PNG_B64 = 'iVBORw0KGgo'; // what the base64 of a PNG starts with (its signature)
const B64_RE = /^[A-Za-z0-9+/]+={0,2}$/;
// A file name, no folders: what the owner's save dialog offers.
const PHOTO_NAME_RE = /^[^\\/:*?"<>|\u0000-\u001f\u007f]{1,76}\.png$/u;

/** What the requirements' page asks of the logic page: by the same names on the channel. */
export const REQ_OPS = ['req-info', 'req-text', 'req-send', 'req-start'];
const OPS = ['hello', 'bye', 'open', 'retry', 'kv-get', 'kv-put', 'lock', 'unlock', 'answer', 'report-check', 'sound', 'search', 'link', 'asked', ...REQ_OPS, PHOTO_OP];

// What was typed, before it is cleaned (search/search.js cleanQuery), is a little longer than what is searched for.
const QUERY_TEXT_MAX = QUERY_MAX * 4;
/** The longest cursor of a page of messages found (the logic page makes them, logic.js pageCursor). */
export const CURSOR_MAX = 4000;
const CHAT_KEY_MAX = 330; // a computer's id and a session's
/** The conversations a search of the names may ask about at once (chats). */
const CHATS_MAX = 40;

/** An id as the pages make them: of a view, a request, a lock's token. */
export const isId = (v) => typeof v === 'string' && v.length > 0 && v.length <= 80;

/** An office_view call's arguments, checked: { op, … } with the fields that op takes, or { error }. */
export function viewToolArgs(args) {
  if (!isObj(args)) return { error: 'arguments must be an object' };
  const op = args.op;
  if (!OPS.includes(op)) return { error: `unknown op ${typeof op === 'string' ? op.slice(0, 40) : typeof op}` };
  if (op === 'kv-get') return { op };
  if (op === PHOTO_OP) return photoArgs(args);
  if (op === 'kv-put') {
    const body = args.body;
    if (typeof body !== 'string' || body.length > BODY_MAX) return { error: `body must be JSON text of at most ${BODY_MAX} characters` };
    // Whether it still holds the lock is for runOp to say: a write without one is refused there too (LOCK_LOST).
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
  // Everything else comes from a view, by its id.
  if (!isId(args.viewId)) return { error: 'viewId must be a string of 1–80 characters' };
  if (op === 'hello') {
    if (typeof args.visible !== 'boolean') return { error: 'visible must be true or false' };
    if (args.rev !== undefined && !(Number.isSafeInteger(args.rev) && args.rev >= 0)) return { error: 'rev must be a whole number, 0 or more' };
    return { op, viewId: args.viewId, visible: args.visible, rev: args.rev };
  }
  if (op === 'report-check') return Number.isSafeInteger(args.year) && args.year >= 2000 && args.year <= 2100 ? { op, viewId: args.viewId, year: args.year } : { error: 'year must be a whole number from 2000 to 2100' };
  if (op === 'search') return searchArgs(args);
  if (op === 'asked') return askedArgs(args);
  if (REQ_OPS.includes(op)) return reqArgs(args);
  // A target is checked by what takes it, as one from a page on the channel.
  if (op === 'open' || op === 'link' || op === 'answer') return { op, viewId: args.viewId, target: args.target };
  if (op === 'sound') return SOUND_KINDS.includes(args.name) ? { op, viewId: args.viewId, name: args.name } : { error: `name must be one of ${SOUND_KINDS.join(', ')}` };
  return { op, viewId: args.viewId };
}

/**
 * What the requirements' page asks, checked (from the view, or a page on the channel), or { error }: req-info; req-text { id, text };
 * req-send { id (or that of a group chat's card), name, to (requirements/handout.js handoutTo), say?, again?, known?, issue? }; req-start { set: 'model' } or
 * { set: 'permission', permission }. Text is cut to its length where it is kept (requirements/message.js).
 */
export function reqArgs(args) {
  if (!isObj(args) || !REQ_OPS.includes(args.op)) return { error: `op must be one of ${REQ_OPS.join(', ')}` };
  const { op, id } = args;
  if (op === 'req-info') return { op };
  if (op === 'req-start') {
    if (args.set === 'model') return { op, set: 'model' };
    return args.set === 'permission' && START_PERMISSIONS.includes(args.permission) ? { op, set: args.set, permission: args.permission } : { error: `set must be model, or permission with one of ${START_PERMISSIONS.join(', ')}` };
  }
  if (typeof id !== 'string' || !(/^[0-9a-z]{4,12}$/.test(id) || (op === 'req-send' && groupOfCard(id)))) return { error: 'id must be that of a requirement' };
  const words = (v, max) => (typeof v === 'string' && v.length <= max * 2 ? v : null); // twice: with what is cleaned away
  if (op === 'req-text') return words(args.text, REQ_TEXT_MAX) === null ? { error: `text must be text of at most ${REQ_TEXT_MAX} characters` } : { op, id, text: args.text };
  const { say = '', again = false, known = false, issue = '' } = args;
  const name = cleanReqName(args.name);
  const to = handoutTo(args.to);
  if (!name || !to) return { error: name ? 'to must say whom: a buddy, one in a group chat, a conversation or a project' : 'name must be that of the requirement' };
  if (words(say, REQ_SAY_MAX) === null) return { error: `say must be text of at most ${REQ_SAY_MAX} characters` };
  if (typeof again !== 'boolean' || typeof known !== 'boolean' || typeof issue !== 'string' || !/^[\w.-]{0,40}$/.test(issue)) return { error: 'again and known must be true or false, issue the key of one' };
  return { op, id, name, to, say, again, known, issue };
}

/** Whose words from a group chat are wanted, checked (from the view, or a page on the channel): { op, id } with a session's id, or { error }. */
export function askedArgs(args) {
  const { id } = isObj(args) ? args : {};
  return typeof id === 'string' && id && id.length <= CHAT_KEY_MAX && !/\s/.test(id) ? { op: 'asked', id } : { error: 'id must be that of a session' };
}

/** The group photo's arguments, checked (from the view, or a page on the channel), or { error }. */
export function photoArgs(args) {
  const data = isObj(args) ? args.data : null;
  if (typeof data !== 'string' || data.length > PHOTO_B64_MAX || data.length % 4 || !B64_RE.test(data)) return { error: `data must be base64 text of at most ${PHOTO_B64_MAX} characters` };
  if (!data.startsWith(PNG_B64)) return { error: 'data must be a PNG picture' };
  const fileName = args.fileName;
  if (typeof fileName !== 'string' || !PHOTO_NAME_RE.test(fileName)) return { error: 'fileName must be a file name ending in .png (at most 80 characters, no folders)' };
  // `replaces`: the photo of the same shot kept before. The logic page lets go only of one it kept itself for this view.
  const view = isId(args.viewId) ? { viewId: args.viewId } : {};
  if (args.replaces === undefined) return { op: PHOTO_OP, data, fileName, ...view };
  if (typeof args.replaces !== 'string' || !/^[0-9a-f]{64}$/.test(args.replaces)) return { error: 'replaces must be the hash of a photo kept before (64 hex digits)' };
  return { op: PHOTO_OP, data, fileName, replaces: args.replaces, ...view };
}

/**
 * A search's arguments, checked (from the view, or a page on the channel), or { error }: q (what was typed), scope 'names' or
 * 'messages', days?, cursor? (`next` of the page before); for names timeline?, stageSession? and chats? (ids of conversations);
 * for messages chat? (the one conversation to look in: search/search.js sessionKey).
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

/** With the picture as a resource_link: Cindy grants it to the view that called, to save (app.downloadFile) and to show. */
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
    // Most hellos stay a few bytes. A view with no `rev` has nothing yet: it gets the buddies' pictures too.
    return isNew || a.rev !== rev ? { rev, looksRev, ...deps.snapshot(a.viewId, a.rev === undefined) } : { rev, looksRev };
  }
  if (a.op === 'bye') {
    deps.bye(a.viewId);
    return {};
  }
  if (a.op === 'open' || a.op === 'link' || a.op === 'answer') return deps[a.op](a.target);
  if (a.op === 'report-check') return deps.checkReport(a.year);
  if (a.op === 'sound') return deps.sound(a.name);
  if (a.op === 'search') return deps.search(a);
  if (a.op === 'asked') return deps.asked(a.id);
  if (REQ_OPS.includes(a.op)) return deps.requirement(a);
  if (a.op === 'retry') {
    await deps.retry();
    return { ok: true };
  }
  if (a.op === 'kv-get') {
    const r = await kvFetch(deps.fetch);
    // As readKv reads it: a refusal, or anything but one object, gives null.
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
    // The lock is kept until the write has landed. A view paused past the 15 s hold would otherwise put back the whole
    // object it read before, over what another page saved since: refused, it starts again under a fresh lock
    // (host/apphost.js toolLocks).
    const status = await deps.locks.whileHeld(a.token, async () => statusOf(await kvFetch(deps.fetch, { method: 'PUT', body: a.body })));
    // The view saved its switches: what the logic page uses of them is read again (not waited for).
    if (status >= 200 && status < 300 && deps.kvChanged) deps.kvChanged();
    return { status };
  }
  if (a.op === PHOTO_OP) return deps.photo(a.data, a.fileName, a.replaces, a.viewId);
  if (a.op === 'lock') return { token: await deps.locks.take(a.name) };
  deps.locks.release(a.token); // unlock
  return {};
}

/**
 * Runs one office_view call: { ok: true, result } (an MCP tool result) or { ok: false, errorCode, message }; never throws.
 * deps, from the logic page: hello(viewId, visible) → true for a new view, false for one already there, null without room for
 * another; bye(viewId); revs() → { rev, looksRev }; snapshot(viewId, none) → { snapshot, pictures? }; fetch and locks (a
 * ViewLocks) for /kv, and kvChanged() after a write; retry(); photo(data, fileName, replaces, viewId) → { hash, url, fileName };
 * and open, answer, sound, search, link, asked, requirement and checkReport, which answer as to a page on the channel.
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
    // The code leads the message too: the view writes again on this refusal only, and finds the code in the text of the
    // failed call (host/apphost.js callError).
    if (code === 'LOCK_LOST') return fail(code, `LOCK_LOST: ${KV_LOCK} was not held for this write (never taken, unlocked, or let go ${LOCK_HOLD_MS / 1000} s after it was granted); nothing was written. Lock, read and write again.`);
    if (code === 'DEPOSIT_FAILED') return fail(code, 'Cindy did not keep the photo in its media library; try again.');
    if (code === 'KV_FAILED') return fail(code, '/kv could not be reached.');
    if (code === 'NO_ROOM') return fail('TOOL_FAILED', 'Too many offices are open at once; try again in a moment.');
    return fail('TOOL_FAILED', 'Something went wrong in Office Buddies; please try again.');
  }
}

// ── The /kv lock, held for a view ──

/** A token for a lock held for a view: random, so one view cannot let go of another's. */
const newToken = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');

/**
 * The pages' /kv lock (host/kvstore.js), taken here for a view that cannot take Web Locks itself. A view waits 10 s at most (a
 * grant that comes later is let go at once), and one that never unlocks holds the others up 15 s at most (a write it began
 * lands first). Without Web Locks the token holds nothing, as the pages then write without a lock too, but it runs out the
 * same way. opts: { locks, setTimeout, clearTimeout }.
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

  /** Runs write() only while this token holds the lock (else LOCK_LOST), and keeps the lock until it has landed. */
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

  /** Lets a lock go. A write under way keeps it until it has landed; no other is taken with this token. */
  release(token) {
    const h = this.held.get(token);
    if (!h) return;
    this.held.delete(token);
    this.clearTimeout(h.auto);
    if (!h.writing) h.letGo();
  }
}
