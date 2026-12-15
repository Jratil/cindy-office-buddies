// The search panel: the plain parts — when to ask, what came back, the rows and the lines as HTML, the
// keys, what a row opens, how the summaries stand — apart from the page so they can be tested. app.js
// draws the panel and talks to the logic page; search.js has the words and the rows. What was typed
// and found is kept in this page's memory only and goes with it.

import { hashStr, truncateText } from './util.js';
import { GROUP_MAX, cleanQuery, partsText, searchSince, sessionKey } from './search.js';
import { RULES_MAX, exceptKeys, summaryRules } from './sumsettings.js';

const CHATS_MAX = 40; // conversations asked about at once (viewtool.js)
/** After the last key: the names (the logic page has them in memory), then the messages (Cindy's own search, on every computer). */
export const NAMES_AFTER_MS = 80;
export const MESSAGES_AFTER_MS = 350;
/** While the whole session list is still being read, the names are asked again this much later, so many times at most. */
export const TITLES_AGAIN_MS = 2000;
export const TITLES_TRIES = 5;
/** The row after the messages that brings the next page, where the rows' keys are listed. */
export const MORE_ROW = 'more';
/** A page of messages may come back with nothing new in it and more to go: so many more are asked for by themselves… */
const EMPTY_PAGES = 3;
const FEW_SAID = GROUP_MAX.messages / 2; // …and in one conversation when it brings fewer than this
/** So many standalone conversations are listed to be left out, and so many more each time. */
export const EXCEPT_SHOWN = 60;

const isObj = (x) => Boolean(x) && typeof x === 'object' && !Array.isArray(x);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

// ── What comes back ───────────────────────────────────────────────────────────────────────────

const KIND_OF = { buddies: 'buddy', sessions: 'session', summaries: 'summary', messages: 'message' };
const word = (v) => (typeof v === 'string' ? v.slice(0, 120) : '');

/** Parts as search.js makes them ({ t, hit? }); anything else is left out. */
function cleanParts(parts) {
  return (Array.isArray(parts) ? parts : []).filter((p) => isObj(p) && typeof p.t === 'string' && p.t).map((p) => (p.hit === true ? { t: p.t, hit: true } : { t: p.t }));
}

/** A row as the panel needs it, every field checked; null when it has no key or nothing to open. */
function cleanRow(r, group) {
  if (!isObj(r) || typeof r.key !== 'string' || !r.key || !isObj(r.target)) return null;
  const at = isObj(r.place) ? r.place : {};
  const row = { kind: KIND_OF[group], key: r.key, title: cleanParts(r.title), text: cleanParts(r.text), place: { project: word(at.project), device: word(at.device), buddy: word(at.buddy) }, target: r.target };
  if (Number.isFinite(r.at) && r.at > 0) row.at = r.at;
  if (group === 'summaries' && r.stageTitle) row.stageTitle = cleanParts(r.stageTitle);
  if (group === 'summaries' && row.at && Number.isFinite(r.until) && r.until > row.at) row.until = r.until;
  if (word(r.projectKey)) row.projectKey = word(r.projectKey);
  if (group === 'messages') row.role = r.role === 'user' ? 'user' : 'assistant';
  if (Number.isFinite(r.sessionAt) && r.sessionAt > 0) row.sessionAt = r.sessionAt;
  return row;
}

/** What of some conversations has no summary (summaries.js missing), checked: Map session id → [[from, to]] (ms). */
function cleanMissing(m) {
  const pair = (g) => Array.isArray(g) && g.length === 2 && g.every(Number.isFinite) && g[0] < g[1];
  return new Map(Object.entries(isObj(m) ? m : {}).slice(0, 100).map(([id, list]) => [id, (Array.isArray(list) ? list : []).filter(pair)]));
}

/**
 * An answer of the logic page (or the demo, demo.js) to a search, checked: for 'names' { ok: true,
 * buddies, sessions, summaries (rows), titles: 'ok' | 'loading' }, for 'messages' { ok: true, messages
 * (rows), next (the next page's cursor or null), offline (names of computers not searched) }, both with
 * missing (cleanMissing); anything else { ok: false, error: a code }.
 */
export function cleanAnswer(scope, a) {
  if (!isObj(a) || a.ok !== true) return { ok: false, error: isObj(a) && typeof a.error === 'string' && /^[A-Z][A-Z_]{2,40}$/.test(a.error) ? a.error : 'FAILED' };
  const rows = (group) => {
    const seen = new Set();
    return (Array.isArray(a[group]) ? a[group] : []).map((r) => cleanRow(r, group)).filter((r) => r && !seen.has(r.key) && seen.add(r.key));
  };
  if (scope === 'names') return { ok: true, buddies: rows('buddies'), sessions: rows('sessions'), summaries: rows('summaries'), nextNames: word(a.nextNames), titles: a.titles === 'loading' ? 'loading' : 'ok', missing: cleanMissing(a.missing) };
  return {
    ok: true,
    messages: rows('messages'),
    next: typeof a.next === 'string' && a.next ? a.next : null,
    offline: [...new Set((Array.isArray(a.offline) ? a.offline : []).filter((n) => typeof n === 'string' && n.trim()).map((n) => word(n.trim())))].slice(0, 8),
    missing: cleanMissing(a.missing),
  };
}

// The search has two streams (names and messages), and messages arrive a page at a time. Join by
// computer and conversation before grouping by project. A title, a summary and any number of messages
// then share one heading, even if the conversation was renamed while the search was in progress.
const byActivity = (a, b) => (b.at || 0) - (a.at || 0);
/** The row of the conversation something is of. */
const chatKey = (row) => 'session:' + sessionKey({ id: row.target.sessionId, deviceId: row.target.deviceId });

/** When a stage ended, or a message was written. */
const endOf = (row) => row.until || row.at || 0;
const byEnd = (a, b) => endOf(b) - endOf(a);

/**
 * What a conversation stands under: { kind: 'project' | 'buddy' | 'standalone', key, name, device }. The
 * key does not depend on the order, so a later answer never opens a different group, and what stands
 * under the same key has the same colour everywhere.
 */
function groupOf({ place, target, projectKey }) {
  const { project, buddy, device } = place;
  const kind = project ? 'project' : buddy ? 'buddy' : 'standalone';
  const key = 'group:' + JSON.stringify([target.deviceId || device, kind, project ? projectKey || project : target.fallbackCompanionId || buddy]);
  return { kind, key, name: project || buddy, device };
}

/**
 * The rows of a conversation that is open, under its own: its stages first, then what was said, each the latest
 * first, and the way into it. What was said is asked of this conversation alone (`told`: SearchBox said): the
 * search of all of them brings only the best of each.
 */
function chatRows({ key, target, place, summaries, messages }, told) {
  const texts = !told || (told.state !== 'loading' && !told.rows.length) ? messages : told.rows; // at least what is known of it
  const rows = [...summaries.slice().sort(byEnd), ...texts.slice().sort(byActivity)];
  if (told && (told.next || told.state !== 'ok')) rows.push({ kind: 'older', key: 'older:' + key, chat: key, state: told.state });
  rows.push({ kind: 'open', key: 'open:' + key, target, place });
  return rows;
}

function resultGroups(names, messages, expanded, collapsed = new Set(), said = new Map()) {
  const chats = new Map();
  for (const row of [...names.sessions, ...names.summaries, ...messages]) {
    const id = sessionKey({ id: row.target.sessionId, deviceId: row.target.deviceId });
    let chat = chats.get(id);
    if (!chat) {
      const { message, ...target } = row.target;
      chat = { kind: 'session', key: 'session:' + id, title: row.title, place: row.place, target,
        projectKey: row.projectKey, summaries: [], messages: [], at: 0 };
      chats.set(id, chat);
    }
    if (row.kind === 'message') chat.messages.push(row);
    if (row.kind === 'summary') chat.summaries.push(row);
    chat.at = Math.max(chat.at, row.sessionAt || 0, endOf(row));
  }

  // Insertion order gives each project the position of its newest conversation.
  const projects = new Map();
  if (names.buddies.length) projects.set('buddies', { kind: 'buddies', key: 'buddies', entries: names.buddies });
  for (const chat of [...chats.values()].sort(byActivity)) {
    const { kind, key, name, device } = groupOf(chat);
    if (!projects.has(key)) projects.set(key, { kind, key, name, device, entries: [] });
    projects.get(key).entries.push(chat);
  }
  return [...projects.values()].map(({ entries, ...group }) => {
    const visible = !collapsed.has(group.key);
    const rows = [{ kind: 'group', key: group.key, expanded: visible }];
    if (visible) for (const entry of entries) {
      if (entry.kind === 'buddy') { rows.push(entry); continue; }
      const { summaries, messages, ...head } = entry;
      const open = expanded.has(head.key);
      rows.push({ ...head, expanded: open, stages: summaries.length });
      if (open) rows.push(...chatRows(entry, said.get(head.key)));
    }
    return { ...group, count: entries.length, rows };
  });
}

/** Dates use the local calendar, even over the day the clocks change. */
function midnight(at) {
  const d = new Date(at);
  return d.setHours(0, 0, 0, 0);
}

function stageDays(summaries) {
  const days = new Map();
  for (const row of summaries.slice().sort(byActivity)) {
    if (!row.target.message || !row.at) continue;
    const at = midnight(row.at);
    if (!days.has(at)) days.set(at, []);
    days.get(at).push(row);
  }
  return [...days].map(([at, rows]) => ({ kind: 'day', at, rows, count: rows.length }));
}

// ── The search in the box ─────────────────────────────────────────────────────────────────────

const CJK = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u;

/** Whether a search is worth going through every message for: two characters, or one Chinese, Japanese or Korean one. */
export function messagesWorth(q) {
  return CJK.test(q) || Array.from(q.replace(/\s/g, '')).length >= 2;
}

const noNames = (state = 'blank') => ({ state, q: '', buddies: [], sessions: [], summaries: [], titles: 'ok', tries: 0, error: null });
const noMessages = (state = 'blank') => ({ state, q: '', rows: [], next: null, offline: [], error: null });

/** The key `how` ('next', 'prev', 'first', 'last') from `sel` in the rows' keys, stopping at either end; null when there is none. */
export function moveTo(keys, sel, how) {
  if (!keys.length) return null;
  const i = keys.indexOf(sel);
  if (how === 'first' || i < 0) return how === 'last' || how === 'prev' ? keys[keys.length - 1] : keys[0];
  if (how === 'last') return keys[keys.length - 1];
  return keys[Math.max(0, Math.min(keys.length - 1, i + (how === 'prev' ? -1 : 1)))];
}

/**
 * The search as it goes: what was typed, when the logic page is asked, what it has found so far, which
 * row is selected and what was opened. An answer to anything but the latest question is dropped, so an
 * old one never takes the place of a newer one.
 *   names: { state: 'blank' | 'waiting' | 'ok' | 'failed', q (what its rows were found for), buddies,
 *     sessions, summaries, titles: 'ok' | 'loading' | 'slow' (asked again as often as it is), error };
 *   messages: { state: 'blank' | 'short' (too little typed) | 'waiting' | 'loading' | 'ok' | 'more'
 *     (the next page on its way) | 'failed' | 'moreFailed', q, rows, next, offline, error }.
 * missing: Map session id → what of the conversations with messages here has no summary (summaries.js
 * missing), asked for anew with the names as the summaries go on.
 * ask(scope, q, cursor, refused, { days, timeline, chats }) → a promise of an answer (refused: the last one
 * was a refusal and the owner wants to try again; chats: the conversations to say what is missing of); changed(came) after anything to show has changed (came: rows came in between the others); pick(key) opens a row whose
 * Enter came before it was found (enter()); after and cancel: setTimeout and clearTimeout.
 */
export class SearchBox {
  constructor({ ask, changed, pick = () => {}, after = (f, ms) => setTimeout(f, ms), cancel = (h) => clearTimeout(h) }) {
    Object.assign(this, { ask, changed, pick, after, cancel });
    this.q = '';
    this.names = noNames();
    this.messages = noMessages();
    this.sel = null;
    this.chosen = false;
    this.expanded = new Set(); // conversation ids
    this.collapsed = new Set(); // projects are open by default
    this.timeline = false;
    this.range = null; // auto: one week on entry, full history when typing
    this.browsing = false;
    this.missing = new Map();
    this.said = new Map(); // an open conversation's row key → what was said in it: { state: 'loading' | 'ok' | 'more' | 'failed', rows, next }
    this.opened = new Map(); // row key → how opening it went: { state: 'busy' | 'done' | 'session' | 'error' | 'demo', code }
    this.timers = new Map();
    this.turn = { names: 0, messages: 0 };
    this.eager = false; // Enter was pressed before this search's names were in
  }

  days() {
    return this.range ?? (this.q ? 0 : 7);
  }

  filter(timeline, range = this.range) {
    this.timeline = timeline;
    this.range = range;
    this.names = noNames('waiting');
    this.messages = noMessages();
    this.chosen = false;
    this.sel = null;
    this._fold();
    this.again();
  }

  /** Everything as at first: no conversation open, and nothing kept of what was said in one. */
  _fold() {
    this.expanded.clear();
    this.collapsed.clear();
    this.said.clear();
  }

  toggleAll() {
    const keys = this.groups().map((g) => g.rows[0].key);
    this.collapsed = keys.some((k) => !this.collapsed.has(k)) ? new Set(keys) : new Set();
    this._settle();
    this.changed();
  }

  /** What is in the box now. What was found before stays until the new answer is here, so the list does not flicker. */
  type(text) {
    const q = cleanQuery(text);
    if (q === this.q) return;
    this.q = q;
    this.chosen = false;
    this._fold();
    this._stop();
    if (!q) {
      this.names = noNames();
      this.messages = noMessages();
      this.sel = null;
      if (this.browsing) this.again();
      else this.changed();
      return;
    }
    this.names = { ...this.names, state: 'waiting', tries: 0, error: null };
    this.messages = this.timeline ? noMessages('blank') : { ...this.messages, state: messagesWorth(q) ? 'waiting' : 'short', error: null };
    this._later('names', () => this._askNames(), NAMES_AFTER_MS);
    if (!this.timeline && messagesWorth(q)) this._later('messages', () => this._askMessages(), MESSAGES_AFTER_MS);
    this.changed();
  }

  /** The same search asked again at once: the panel opened again with it, 「再搜一次」, or 「重试」 after the names failed. */
  again() {
    this.browsing = true;
    this._stop();
    this.names = { ...this.names, state: this.names.q === this.q && this.names.state === 'ok' ? 'ok' : 'waiting', tries: 0 };
    this._askNames();
    if (!this.timeline && messagesWorth(this.q)) this._askMessages();
    else this.messages = noMessages(this.q && !this.timeline ? 'short' : 'blank');
    this.changed();
  }

  /** Refresh the in-memory index without restarting the full-text search or losing its pages. */
  refreshNames() {
    if (this.names.state === 'ok' && !this.names.more) {
      if (this.timers.has('names')) this.cancel(this.timers.get('names'));
      this._askNames();
    }
  }

  /** 「重试」: what failed asked again. */
  retry() {
    if (this.names.state === 'failed') this.again();
    else if (this.messages.state === 'failed') this._askMessages(null, 0, this.messages.error === 'PERMISSION_DENIED');
    else if (this.messages.state === 'moreFailed') this.more();
  }

  moreNames() {
    if (this.names.state === 'ok' && this.names.nextNames && !this.names.more) {
      this._askNames(this.names.nextNames);
    }
  }

  /** The next page of messages, merged into the projects already shown. */
  more() {
    const m = this.messages;
    if ((m.state === 'ok' || m.state === 'moreFailed') && m.next) this._askMessages(m.next);
  }

  /** The panel closed: nothing is asked any more and what is still on its way is dropped. What was found stays, for the next time. */
  stop() {
    this._stop();
    this._fold();
    this.chosen = false;
    this._settle();
    for (const [key, o] of this.opened) if (o.state !== 'done' && o.state !== 'session') this.opened.delete(key);
  }

  /** The keyboard and the HTML always use the same ordering, including after a new page. */
  groups() {
    return this.timeline ? stageDays(this.names.summaries) : resultGroups(this.names, this.messages.rows, this.expanded, this.collapsed, this.said);
  }

  rows() {
    return this.groups().flatMap((g) => g.rows);
  }

  toggle(row) {
    const set = row.kind === 'group' ? this.collapsed : this.expanded;
    if (set.has(row.key)) set.delete(row.key);
    else set.add(row.key);
    this.select(row.key);
    if (row.kind === 'session' && set.has(row.key)) this._askChat(row.key);
    this.changed();
  }

  /** The row under what was said in a conversation: what came before it, or the same asked again. */
  older(row) {
    this.select(row.key);
    this._askChat(row.chat, true);
    this.changed();
  }

  /** The keys the arrows go through: every row, then the one for more messages. */
  keys() {
    const keys = this.rows().map((r) => r.key);
    if (this.hasMore() && this.messages.rows.length) keys.push(MORE_ROW);
    return keys;
  }

  /** Whether there are more messages to ask for after the ones shown. */
  hasMore() {
    return Boolean(this.messages.next) && ['ok', 'more', 'moreFailed'].includes(this.messages.state);
  }

  select(key) {
    this.eager = false;
    this.chosen = true;
    this.sel = key;
  }

  move(how) {
    this.select(moveTo(this.keys(), this.sel, how));
  }

  /**
   * Enter: the key of the row to open. Typed on since the list was made, its rows are still those of the
   * search before: null, and the first row of this one is picked as soon as it is in.
   */
  enter() {
    if (this.names.state !== 'waiting') return this.sel;
    this.eager = true;
    return null;
  }

  row(key) {
    return this.rows().find((r) => r.key === key) || null;
  }

  /** How opening a row went. One note of something gone wrong at a time: an older one goes with the next row tried. */
  mark(key, how) {
    for (const [k, o] of this.opened) if (k === key || o.state === 'error' || o.state === 'demo') this.opened.delete(k);
    this.opened.set(key, how);
    this.changed();
  }

  /** Whether everything asked for has come back (or failed). */
  settled() {
    return ['ok', 'failed'].includes(this.names.state) && (this.timeline || !this.q || ['ok', 'failed', 'moreFailed', 'short'].includes(this.messages.state));
  }

  _later(what, fn, ms) {
    this.timers.set(what, this.after(() => {
      this.timers.delete(what);
      fn();
    }, ms));
  }

  _stop() {
    for (const h of this.timers.values()) this.cancel(h);
    this.timers.clear();
    this.turn.names++;
    this.turn.messages++;
    this.eager = false;
  }

  /** The conversations of this computer with messages in the list: what of them has no summary moves on while it is open. */
  _chats() {
    return [...new Set([...[...this.said.values()].flatMap((s) => s.rows), ...this.messages.rows].filter((r) => !r.target.deviceId && typeof r.target.sessionId === 'string').map((r) => r.target.sessionId))].slice(0, CHATS_MAX);
  }

  async _get(scope, cursor, refused = false, chats = []) {
    const turn = ++this.turn[scope];
    let a = null;
    try {
      a = await this.ask(scope, this.q, cursor, refused, { days: this.days(), timeline: this.timeline, ...(chats.length ? { chats } : {}) });
    } catch (_) { /* FAILED, below */ }
    return turn === this.turn[scope] ? cleanAnswer(scope, a) : null; // null: something else was asked since
  }

  async _askNames(cursor = null) {
    const q = this.q;
    if (cursor) {
      this.names.more = true;
      this.changed();
    }
    const chats = cursor ? [] : this._chats();
    const a = await this._get('names', cursor, false, chats);
    if (!a) return;
    if (a.ok) for (const id of chats) this.missing.set(id, a.missing.get(id) || []);
    // Refresh as many pages as the owner has already opened. A new stage from the background
    // must not silently drop older hits or invalidate their existing selection.
    let pages = 1;
    if (!cursor && this.names.q === q && this.names.pages > 1 && a.ok) {
      while (a.nextNames && pages < this.names.pages) {
        const next = await this._get('names', a.nextNames);
        if (!next) return;
        if (!next.ok || next.nextNames === a.nextNames) break;
        for (const kind of ['sessions', 'summaries']) a[kind].push(...next[kind]);
        a.nextNames = next.nextNames;
        pages++;
      }
    }
    const first = this.names.state !== 'ok'; // not the titles asked for again
    const { tries } = this.names;
    if (a.ok) {
      const again = a.titles === 'loading' && tries < TITLES_TRIES;
      const combine = (kind) => [...new Map([...(cursor ? this.names[kind] : []), ...a[kind]].map((r) => [r.key, r])).values()];
      this.names = { state: 'ok', q, buddies: combine('buddies'), sessions: combine('sessions'), summaries: combine('summaries'),
        nextNames: a.nextNames, pages: cursor ? (this.names.pages || 1) + 1 : pages, titles: a.titles === 'ok' ? 'ok' : again ? 'loading' : 'slow', tries: tries + 1, error: null };
      if (again) this._later('names', () => this._askNames(), TITLES_AGAIN_MS);
    } else if (cursor) this.names = { ...this.names, more: false, moreFailed: true };
    else if (first) this.names = { ...noNames('failed'), q, error: a.error };
    else this.names = { ...this.names, titles: this.names.titles === 'ok' ? 'ok' : 'slow' }; // what was found stays
    // The messages of the search before go now that this one's names are here.
    if (this.messages.q !== q) this.messages = noMessages(this.messages.state);
    this._settle();
    this.changed();
    if (!this.eager) return;
    this.eager = false;
    if (this.sel) this.pick(this.sel);
  }

  /**
   * What was said in a conversation that was opened, with the words searched for: asked of it alone, the latest
   * first and nothing left out (logic.js searchChat), once, and then a page further back each time (`more`).
   */
  async _askChat(key, more = false, again = 0) {
    const was = this.said.get(key);
    if (!messagesWorth(this.q) || (was && (was.state === 'loading' || was.state === 'more' || (!more && was.state === 'ok') || (was.state === 'ok' && !was.next)))) return;
    const rows = was ? was.rows : [];
    const now = { state: rows.length ? 'more' : 'loading', rows, next: was ? was.next : null };
    this.said.set(key, now);
    let a = null;
    try {
      a = await this.ask('messages', this.q, now.next, false, { days: this.days(), timeline: false, chat: key.slice('session:'.length) });
    } catch (_) { /* FAILED, below */ }
    if (this.said.get(key) !== now) return; // another search since
    a = cleanAnswer('messages', a);
    let on = false;
    if (!a.ok) this.said.set(key, { ...now, state: 'failed' });
    else {
      const seen = new Set(rows.map((r) => r.key));
      const added = a.messages.filter((r) => chatKey(r) === key && !seen.has(r.key));
      for (const r of added) if (!r.target.deviceId) this.missing.set(r.target.sessionId, a.missing.get(r.target.sessionId) || []);
      this.said.set(key, { state: 'ok', rows: rows.concat(added), next: a.next });
      if (this.sel === 'older:' + key && added.length) this.select(added[0].key); // the first of them, where the way to them was
      on = Boolean(a.next) && added.length < FEW_SAID && again < EMPTY_PAGES;
    }
    if (on) this._askChat(key, true, again + 1);
    this._settle();
    this.changed(true); // under what is there already: the rest makes room
  }

  async _askMessages(cursor = null, empty = 0, refused = false) {
    const q = this.q;
    this.messages = { ...this.messages, state: cursor && this.messages.rows.length ? 'more' : 'loading', error: null };
    this.changed();
    const a = await this._get('messages', cursor, refused);
    if (!a) return;
    const had = cursor ? this.messages : noMessages();
    if (a.ok) {
      const seen = new Set(had.rows.map((r) => r.key));
      const added = a.messages.filter((r) => !seen.has(r.key));
      for (const r of a.messages) if (!r.target.deviceId) this.missing.set(r.target.sessionId, a.missing.get(r.target.sessionId) || []);
      this.messages = { state: 'ok', q, rows: had.rows.concat(added), next: a.next, offline: [...new Set(had.offline.concat(a.offline))], error: null };
      if (this.sel === MORE_ROW && (added.length || !a.next)) {
        // Keep closed branches closed: the first of the conversations that came with it, or the project it is in.
        // None, and no more to come: the end of the list, where the owner was.
        const old = new Set([...this.names.sessions, ...this.names.summaries, ...had.rows].map(chatKey));
        const fresh = new Set(added.map(chatKey).filter((k) => !old.has(k)));
        const group = resultGroups(this.names, this.messages.rows, new Set()).find((g) => g.rows.some((r) => fresh.has(r.key)));
        if (group) this.select(this.collapsed.has(group.key) ? group.key : group.rows.find((r) => fresh.has(r.key)).key);
        else if (!a.next) this.select((this.rows().at(-1) || {}).key);
      }
      if (!added.length && a.next && empty < EMPTY_PAGES) {
        this._askMessages(a.next, empty + 1);
        return;
      }
    } else this.messages = { ...had, state: cursor ? 'moreFailed' : 'failed', q, error: a.error };
    if (this.names.q !== q) this.names = noNames(this.names.state); // names slower than messages: none of the search before beside them
    this._settle();
    this.changed();
  }

  /** Follow the newest match as groups move, unless the owner already chose a row. */
  _settle() {
    const rows = this.rows();
    if (this.chosen && (rows.some((r) => r.key === this.sel) || (this.sel === MORE_ROW && this.hasMore()))) return;
    this.chosen = false;
    this.sel = rows[0]?.key || null;
  }
}

// ── Keys ──────────────────────────────────────────────────────────────────────────────────────

/** A field that takes what is typed (so a plain key is not the office's). */
function typesText(el) {
  if (!el || typeof el.tagName !== 'string') return false;
  const tag = el.tagName.toUpperCase();
  if (tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable === true) return true;
  return tag === 'INPUT' && !/^(button|checkbox|radio|range|submit|reset|file|color|image)$/i.test(el.type || 'text');
}

const composing = (ev) => Boolean(ev.isComposing) || ev.keyCode === 229;

/** Whether a key opens the search: `/` outside a text field, and ⌘K or Ctrl+K (when Cindy lets the page have it). */
export function opensSearch(ev) {
  if (ev.defaultPrevented || composing(ev)) return false;
  if (ev.metaKey || ev.ctrlKey) return !ev.altKey && !ev.shiftKey && /^k$/i.test(ev.key || '');
  return !ev.altKey && (ev.key === '/' || ev.key === '／') && !typesText(ev.target);
}

/**
 * What a key does in the search box: 'close', 'open' (the selected row), 'next', 'prev', 'first', 'last',
 * or null: the box's own (what is typed, and the arrows, Enter and Esc of a Chinese input method).
 */
export function searchKey(ev) {
  if (composing(ev)) return null;
  if (ev.key === 'Escape') return 'close';
  if (ev.altKey || ev.ctrlKey || ev.metaKey || ev.shiftKey) return null;
  return { ArrowDown: 'next', ArrowUp: 'prev', Home: 'first', End: 'last', Enter: 'open' }[ev.key] || null;
}

/** The second way to open the search, as this computer writes it. */
export function searchKeyName(platform) {
  return /mac|iphone|ipad/i.test(String(platform || '')) ? '⌘K' : 'Ctrl+K';
}

// ── Opening a row ─────────────────────────────────────────────────────────────────────────────

/** Whether bridge.openLink says the link was followed (it may answer with nothing, a yes or no, or the host's own result). */
const followed = (r) => r !== false && !(isObj(r) && (r.isError || r.ok === false));

/**
 * Open a row in Cindy: a message at the message itself where the page can follow Cindy's links
 * (bridge.openLink: the title-bar view), else (and when that fails) the conversation it is in; any
 * other row as the office opens it. Resolves to { state: 'done' }, { state: 'session' } (went for the
 * message, only its conversation opened) or { state: 'error', code }. Never rejects.
 */
export async function openRow(row, bridge) {
  const toMessage = (row.kind === 'message' || (row.kind === 'summary' && !!row.target.message)) && typeof bridge.openLink === 'function';
  try {
    if (toMessage) {
      const r = await bridge.request('link', { target: row.target });
      const url = r && r.ok && typeof r.url === 'string' ? r.url : '';
      // Only Cindy's own links to a session, whatever came back. Some messages have no place a link can
      // point at (`message: false`): it opens the conversation then.
      if (/^cindy:\/\/session\//.test(url) && followed(await bridge.openLink(url))) return { state: r.message === false || !/[?&]message=/.test(url) ? 'session' : 'done' };
    }
  } catch (_) { /* the conversation instead */ }
  try {
    const r = await bridge.request('open', { target: row.target });
    if (r && r.ok) return { state: toMessage ? 'session' : 'done' };
    return { state: 'error', code: String((r && (r.error || r.message)) || '?') };
  } catch (e) {
    return { state: 'error', code: String((e && (e.code || e.message)) || '?') };
  }
}

/** Why a row did not open, in the words the office has for it where it has them. */
export function openErrorText(code, row, t) {
  if (code === 'ARCHIVED') return t('openArchived');
  if (code === 'PERMISSION_DENIED') return t('permissionDenied');
  if (/^(UNSUPPORTED|UNSUPPORTED_CAPABILITY|METHOD_NOT_FOUND)$/.test(code)) return t('unsupported');
  if (/^REMOTE_/.test(code)) return t('openFailed', { why: [row && row.place && row.place.device, t('status_offline')].filter(Boolean).join(' · ') });
  if (code === 'TARGET_UNAVAILABLE') return t('search_gone');
  return t('openFailed', { why: code === 'TIMEOUT' ? t('search_tookLong') : code });
}

/** The note under a row once it was opened (or not): { tone: 'busy' | 'done' | 'error', text }, or null. */
function openedNote(o, row, t) {
  if (!o) return null;
  if (o.state === 'busy') return { tone: 'busy', text: t('search_opening') };
  if (o.state === 'done') return { tone: 'done', text: t('search_opened') };
  if (o.state === 'session') return { tone: 'done', text: t('search_openedChat') };
  return { tone: 'error', text: o.state === 'demo' ? t('demoNoOpen') : openErrorText(o.code, row, t) };
}

// ── Summaries (the setting in Search) ────────────────────────────────────────────────────────

/**
 * The choices of 「会话总结」: none, or what was said in the last 3, 7 or 30 days, today included (as the dates
 * beside the tabs count).
 */
export const SUMMARIES_CHOICES = Object.freeze(['off', '3d', '7d', '30d']);
const SUMMARIES_DAYS = { '3d': 3, '7d': 7, '30d': 30 };

/** A choice that turns summaries on, as it is kept in /kv; null for off (then nothing is kept) and for anything odd. */
export function summariesPick(v) {
  return v !== 'off' && SUMMARIES_CHOICES.includes(v) ? v : null;
}

const SUMMARIES_STATES = ['off', 'idle', 'working', 'no-model', 'unsupported', 'error'];
const amount = (v) => (Number.isSafeInteger(v) && v > 0 ? v : 0);
const moment = (v) => (Number.isFinite(v) && v > 0 && v < 8e15 ? v : 0);
/** Cindy's plugin page, the one other place the office links to. */
const PLUGINS_RE = /^cindy:\/\/settings-link\/ghosts\?[\w=&%.~-]{1,300}$/;

/**
 * How the summaries stand: { mode, state, done, left } and, as far as the snapshot's `summaries` (`raw`)
 * says it: days ('1' or '0' for each day of the window, today last: whether all of it is summarised), at
 * (a moment of the day being filled in), title (the conversation being written), until (nothing is
 * written before it) and cap ([so many, 'hour' | 'day']: that is why); and whatever they are at, also
 * off, model (the one that wrote last, 'who runs it/its name'), kept (how many summaries there are, of all
 * days) and plugins (the link to Cindy's plugin page). Nothing
 * in the snapshot: the choice this page knows (`picked`), off when there is none, and state null: nothing
 * is said of how far they are. Just picked here (`fresh`) and not yet in the snapshot: the same.
 */
export function summariesNow(raw, picked, fresh = false) {
  const mode = summariesPick(picked) || 'off';
  const said = isObj(raw) && SUMMARIES_CHOICES.includes(raw.mode) ? raw : null;
  const line = (v) => (typeof v === 'string' ? truncateText(v.replace(/\s+/g, ' ').trim(), 80) : '');
  const also = said ? { model: line(said.model), kept: amount(said.kept), plugins: typeof said.plugins === 'string' && PLUGINS_RE.test(said.plugins) ? said.plugins : '' } : {};
  for (const k of Object.keys(also)) if (!also[k]) delete also[k];
  if (!said || (fresh && said.mode !== mode)) return { mode, state: null, done: 0, left: 0, ...also };
  const out = { mode: said.mode, state: SUMMARIES_STATES.includes(said.state) ? said.state : null, done: amount(said.done), left: amount(said.left), ...also };
  if (typeof said.days === 'string' && said.days.length === SUMMARIES_DAYS[out.mode] && /^[01]+$/.test(said.days)) out.days = said.days;
  if (line(said.title)) out.title = line(said.title);
  if (!out.left) return out;
  if (moment(said.at)) out.at = said.at;
  if (moment(said.until)) out.until = said.until;
  if (out.until && Array.isArray(said.cap) && amount(said.cap[0]) && ['hour', 'day'].includes(said.cap[1])) out.cap = [said.cap[0], said.cap[1]];
  return out;
}

/** The days of the window as they stand: [{ at (its midnight), state: 'done' | 'now' | 'todo' }], the oldest first; [] when not known. */
export function summariesDays(s, now) {
  if (!s || !s.days || s.mode === 'off') return [];
  const d = new Date(now);
  return [...s.days].map((c, i) => {
    const at = new Date(d.getFullYear(), d.getMonth(), d.getDate() - (s.days.length - 1 - i)).getTime();
    return { at, state: c === '1' ? 'done' : s.at && midnight(s.at) === at ? 'now' : 'todo' };
  });
}

/** Right after a Chinese word: a number has a space before it, 「昨天」 has none. */
const after = (text, lang) => (lang !== 'en' && /^\d/.test(text) ? ' ' + text : text);

/** 「今天」「昨天」 or the date, inside a sentence. */
function dayIn(at, now, t, lang) {
  const day = dayText(at, now, t, lang);
  if (lang !== 'en') return after(day, lang);
  return day === t('search_today') || day === t('search_yesterday') ? day.toLowerCase() : day;
}

/** When something goes on: 「16:55」, 「明天 09:12」, or with its date; in English with its "at". */
function whenText(at, now, t, lang) {
  const time = exactTime(at).slice(11);
  const next = new Date(now);
  next.setDate(next.getDate() + 1);
  const key = midnight(at) <= midnight(now) ? 'today' : midnight(at) === midnight(next) ? 'tomorrow' : 'another';
  return t('summaries_' + key, { time, date: dayText(at, now, t, lang) });
}

const countOf = (key, n, t) => t(n === 1 ? key + '_one' : key, { n });

/** Held up for good, or until it is tried again: { text, warn: true }, the same at the foot and above the choices; null when it goes on. */
function summariesHeld(s, { t, lang, now }) {
  if (s.state === 'unsupported') return { text: t('summaries_unsupported'), warn: true };
  if (s.state === 'no-model') return { text: t('summaries_noModel'), warn: true };
  if (s.state === 'error') return { text: s.until ? t('summaries_errorUntil', { when: whenText(s.until, now, t, lang) }) : t('summaries_error'), warn: true };
  return null;
}

/**
 * What the summaries are at, in one line: { text, warn, busy? (one is being written, or the next in a
 * moment), all? (none left) }; '' while they are off or nothing is known (a Cindy that cannot write
 * them says so either way). `brief`: the same in a few words, for the foot of the search.
 */
export function summariesText(s, t, { lang = 'zh', now = Date.now(), brief = false } = {}) {
  const none = { text: '', warn: false };
  if (!s || (s.state !== 'unsupported' && (s.mode === 'off' || !s.state || s.state === 'off'))) return none;
  const held = summariesHeld(s, { t, lang, now });
  if (held) return held;
  const say = (key, o) => ({ text: t('summaries_' + key, o), warn: false });
  if (s.state === 'working') {
    const day = s.at ? dayIn(s.at, now, t, lang) : '';
    if (brief) return { ...(day ? say('footDay', { day }) : say(s.left ? 'footLeft' : 'busy', { n: s.left })), busy: true };
    return { ...say(day ? (s.title ? 'busyBoth' : 'busyDay') : s.title ? 'busyTitle' : 'busy', { day, title: s.title }), busy: true };
  }
  if (s.left) {
    const when = s.until ? whenText(s.until, now, t, lang) : '';
    if (when && s.cap && !brief) return say(s.cap[1] === 'hour' ? 'capHour' : 'capDay', { n: s.cap[0], when });
    return say(brief ? (when ? 'footUntil' : 'footLater') : when ? 'until' : 'later', { when: after(when, lang) });
  }
  if (s.done) return { ...say(brief ? 'footAll' : 'all'), all: true };
  return say(brief ? 'footNone' : 'none');
}

/** The days in words: 「12 月 12 日到今天：已总结；12 月 11 日：正在总结」, the newest first, days that stand the same together. */
export function summariesDaysText(days, { t, lang = 'zh', now = Date.now() }) {
  const runs = [];
  for (const d of days.slice().reverse()) {
    const run = runs[runs.length - 1];
    if (run && run.state === d.state) run.from = d.at;
    else runs.push({ from: d.at, to: d.at, state: d.state });
  }
  const day = (at) => dayIn(at, now, t, lang);
  return runs.map((r) => t('summaries_dayIs', {
    days: r.from === r.to ? day(r.to).trim() : t('summaries_days', { from: day(r.from).trim(), to: day(r.to) }), state: t('summaries_day_' + r.state),
  })).join(t('summaries_join'));
}

// ── What the panel shows ──────────────────────────────────────────────────────────────────────

/** 「旧笔记本 没连上，没搜到它的消息」, or of several. */
function offlineText(names, t, lang) {
  return t(names.length === 1 ? 'search_offline_one' : 'search_offline', { names: names.join(lang === 'en' ? ', ' : '、') });
}

/** What went wrong with a search, and whether trying again may help: { text, tone, button }. */
function failedLine(id, error, t) {
  const retry = { act: 'retry', text: t('search_retry') };
  if (error === 'PERMISSION_DENIED') return { id, text: t('search_denied'), tone: 'warn', button: retry };
  if (error === 'UNSUPPORTED') return { id, text: t('search_unsupported'), tone: 'quiet', button: null };
  return { id, text: t(error === 'TIMEOUT' ? 'search_slow' : id === 'more' ? 'search_moreFailed' : 'search_failed'), tone: 'error', button: retry };
}

/** 「重试」 for summaries held up for want of a quick model, or after failures (they are tried again by themselves later too). */
const resumeButton = (sum, t) => (sum.state === 'no-model' || sum.state === 'error' ? { act: 'resume', text: t('search_retry') } : null);

/**
 * Where a conversation's messages begin that are in no summary (`missing`, SearchBox): told of each row in turn,
 * { edge: the words to stand above it }, or null. 'soon', once in a conversation: still to come, with
 * when; 'old', once, and only under something newer (another message, or the stages): before the days the owner picked.
 */
function edges(sum, missing, { t, lang, now }) {
  const since = sum.mode === 'off' ? 0 : searchSince(SUMMARIES_DAYS[sum.mode], now);
  const unsummed = (row) => {
    const gaps = row.kind === 'message' && since && !row.target.deviceId ? missing.get(row.target.sessionId) : null;
    return gaps?.some(([from, to]) => row.at >= from && row.at < to) ? (row.at < since ? 'old' : 'soon') : '';
  };
  let seen = new Set();
  let stages = false;
  let above = false;
  return (row) => {
    if (row.kind === 'session') {
      seen = new Set();
      stages = above = false;
      return null;
    }
    if (row.kind === 'summary') stages = true;
    if (row.kind !== 'message') return null;
    const why = unsummed(row);
    const under = above;
    above = true;
    if (!why || seen.has(why)) return null;
    seen.add(why);
    if (why === 'old' && !under && !stages) return null;
    if (why === 'old') return { edge: t('search_edgeOld', { n: SUMMARIES_DAYS[sum.mode] }) };
    const key = sum.state === 'working' ? 'search_edgeSoon' : sum.until ? 'search_edgeUntil' : 'search_edgeLater';
    return { edge: t(key, { what: t(under ? 'search_edgeOlder' : 'search_edgeThese'), when: sum.until ? whenText(sum.until, now, t, lang) : '' }) };
  };
}

/**
 * The panel in words: { blank (nothing typed: { text, keys: [[key, what it does]] }), groups: [{ id, title,
 * count, rows: [row with its note] }], more: null | 'more' | 'busy', lines: [{ id, text, tone: 'quiet' | 'busy'
 * | 'warn' | 'error' | 'none', button: { act, text } | null }], foot: [the same; how far the summaries are
 * has `days` (summariesDays) instead of a button, and is one itself] }. A message row that is the first of
 * its conversation without a summary around it has that in words (`edge`).
 * `page`: the full page, where a message opens its conversation (and says so); `summaries`: summariesNow();
 * `closeKey`: the key that closes the window, as it is called.
 */
export function searchView(box, { t, lang = 'zh', page = false, summaries = null, now = Date.now(), closeKey = 'Esc' }) {
  const sum = summaries || summariesNow(null, null);
  const days = summariesDays(sum, now);
  const out = { blank: null, groups: [], more: null, lines: [], foot: [] };
  const far = summariesText(sum, t, { lang, now, brief: true });
  if (far.warn) out.foot.push({ id: 'summaries', text: far.text, tone: 'warn', button: resumeButton(sum, t) });
  else if (far.text) out.foot.push({ id: 'summaries', text: far.text, tone: 'quiet', button: null, days: sum.done || sum.left ? days : [], busy: Boolean(far.busy) });
  if (!box.q && box.names.state === 'blank') {
    out.blank = { text: t(sum.mode === 'off' ? 'search_hint' : 'search_hintSum'), keys: [['↑ ↓', t('search_keyMove')], ['Enter', t('search_keyOpen')], [closeKey, t('search_keyClose')], ['/', t('search_keySlash')]] };
    return out;
  }
  const { names, messages } = box;
  const edge = edges(sum, box.missing, { t, lang, now });
  out.groups = box.groups().map((g, i) => {
    if (g.kind === 'day') return { ...g, id: 'day' + i, total: g.count, rows: g.rows.map((r) => ({ ...r, note: openedNote(box.opened.get(r.key), r, t) })) };
    const buddies = g.kind === 'buddies';
    const title = buddies ? t('search_g_buddies') : [g.name || t('team_standalone'), g.device].filter(Boolean).join(' · ');
    const count = buddies ? g.count + (g.count === GROUP_MAX.buddies ? '+' : '') : t(g.count === 1 ? 'search_n_sessions_one' : 'search_n_sessions', { n: g.count });
    const rows = g.rows.map((r) => ({ ...r, ...edge(r), note: openedNote(box.opened.get(r.key), r, t) }));
    return { id: buddies ? 'buddies' : 'project' + i, kind: g.kind, title, count, total: g.count, rows };
  });
  if (box.hasMore() && messages.rows.length) out.more = messages.state === 'more' ? 'busy' : 'more';
  if (page && (messages.rows.length || names.summaries.length)) out.foot.unshift({ id: 'page', text: t('search_pageNote'), tone: 'info', button: null });
  const line = (id, key, tone, button = null) => out.lines.push({ id, text: t(key, { q: box.q }), tone, button });

  if (names.nextNames) line('moreNames', names.more ? 'search_moreBusyIndex' : names.moreFailed ? 'search_moreFailed' : 'search_moreIndex', names.more ? 'busy' : 'quiet', names.more ? null : { act: 'moreNames', text: t(names.moreFailed ? 'search_retry' : 'search_load') });
  if (names.state === 'waiting' && !out.groups.length) line('titles', 'search_loading', 'busy');
  if (names.state === 'failed') out.lines.push(failedLine('names', names.error, t));
  if (box.settled() && names.state === 'ok' && !out.groups.length && !messages.next && !names.nextNames && names.titles !== 'loading') {
    if (box.timeline && sum.mode === 'off') line('none', 'search_enable', 'none', { act: 'enable', text: t('search_ai') });
    else line('none', !box.q ? (box.timeline ? 'search_noStages' : 'search_noRecent') : (box.timeline || messages.state === 'ok') ? 'search_none' : 'search_noneNames', 'none');
  }
  // The end of the timeline while the summaries are still on their way back through the days.
  if (box.timeline && names.state === 'ok' && !names.nextNames) {
    const from = searchSince(box.days(), now);
    const gap = days.filter((d) => d.state !== 'done' && d.at >= from && d.at < midnight(now)).pop();
    if (gap) out.lines.push({ id: 'unsummed', text: t('search_edgeTime', { day: dayIn(gap.at, now, t, lang) }), tone: 'quiet', button: null });
  }
  if (names.titles === 'loading') line('titles', 'search_titles', 'quiet');
  else if (names.titles === 'slow') line('titles', 'search_titlesSlow', 'quiet', { act: 'again', text: t('search_again') });
  if (messages.state === 'waiting' || messages.state === 'loading') line('messages', 'search_busy', 'busy');
  else if (messages.state === 'short') line('messages', 'search_short', 'quiet');
  else if (messages.state === 'moreFailed') out.lines.push(failedLine('more', messages.error, t));
  // The same trouble as with the names is said once.
  else if (messages.state === 'failed' && !(names.state === 'failed' && names.error === messages.error)) out.lines.push(failedLine('messages', messages.error, t));
  // Nothing in the first pages, and more to look through.
  else if (messages.state === 'ok' && !messages.rows.length && messages.next) line('messages', 'search_noMessages', 'quiet', { act: 'more', text: t('search_more') });
  else if (messages.state === 'ok' && !messages.rows.length && out.groups.length) line('messages', 'search_noMessages', 'quiet');
  if (messages.offline.length) out.lines.push({ id: 'offline', text: offlineText(messages.offline, t, lang), tone: 'quiet', button: null });
  return out;
}

/**
 * A search for screen readers, once everything is in: how many of each kind were found, and what the
 * lines under them say of what was not found or went wrong.
 */
export function searchSaid(box, view, { t, lang = 'zh' }) {
  if (!box.settled()) return '';
  const counts = {
    buddies: box.names.buddies.length,
    sessions: box.timeline ? 0 : view.groups.reduce((n, g) => n + (g.kind === 'buddies' ? 0 : g.total), 0),
    summaries: box.names.summaries.length,
  };
  const list = Object.entries(counts).filter(([, n]) => n).map(([id, n]) => t(`search_n_${id}${n === 1 ? '_one' : ''}`, { n }));
  const found = list.length ? t('search_found', { list: list.join(lang === 'en' ? ', ' : '、') }) : '';
  const rest = view.lines.filter((l) => ['none', 'warn', 'error'].includes(l.tone)).map((l) => l.text);
  return [found, ...rest].filter(Boolean).join(lang === 'en' ? '. ' : '。');
}

// ── As HTML ───────────────────────────────────────────────────────────────────────────────────
// Titles, messages, names: everything from outside goes through esc(), what matched inside <mark>.

const svg = (d) => `<svg class="chip-svg" viewBox="0 0 16 16" aria-hidden="true">${d}</svg>`;
/** What was said, beside a message: a speech bubble, stroked like the top bar's icons. */
const said = svg('<path d="M2.75 4.25c0-.83.67-1.5 1.5-1.5h7.5c.83 0 1.5.67 1.5 1.5v5c0 .83-.67 1.5-1.5 1.5H7.5l-2.75 2.5v-2.5h-.5c-.83 0-1.5-.67-1.5-1.5z"/>');

/**
 * What conversations stand under, in pixels like the office: a folder for a project, a speech bubble
 * for standalone ones, one of the office's people for a buddy. A letter for each pixel: e the outline,
 * t the darker and p the plain tone, s the light.
 */
const PIXELS = {
  project: [
    '................',
    '................',
    '.eeeeee.........',
    'etttttee........',
    'etttttteeeeeeee.',
    'etttttttttttttte',
    'etpppppppppppppe',
    'epsssssssssssspe',
    'eppppppppppppppe',
    'eppppppppppppppe',
    'eppppppppppppppe',
    'eppppppppppppppe',
    'etttttttttttttte',
    '.eeeeeeeeeeeeee.',
  ],
  standalone: [
    '................',
    '................',
    '.eeeeeeeeeeeeee.',
    'eppppppppppppppe',
    'epsssssssssssspe',
    'eppppppppppppppe',
    'eppeeppeeppeeppe',
    'eppeeppeeppeeppe',
    'eppppppppppppppe',
    'etttttttttttttte',
    '.eeetteeeeeeeee.',
    '...ette.........',
    '...ete..........',
    '...ee...........',
  ],
  buddy: [
    '................',
    '....eeeeeeee....',
    '..eettttttttee..',
    '.ettpptttttttte.',
    '.etttttttttttte.',
    '.etttsttttsttte.',
    '.etsssssssssste.',
    '.etsseesseesste.',
    '.etsseesseesste.',
    '.eessssssssssee.',
    '...eessssssee...',
    '..epppsssspppe..',
    '.eppppppppppppe.',
    '.etttttttttttte.',
    '..eeeeeeeeeeee..',
  ],
};
const PIXEL_ICONS = Object.fromEntries(Object.entries(PIXELS).map(([kind, rows]) => {
  const d = {};
  rows.forEach((row, y) => {
    for (const run of row.matchAll(/([etps])\1*/g)) d[run[1]] = (d[run[1]] || '') + `M${run.index} ${y}h${run[0].length}v1h-${run[0].length}z`;
  });
  return [kind, Object.entries(d).map(([tone, path]) => `<path class="px-${tone}" d="${path}"/>`).join('')];
}));

/** The icon of a group (groupOf, or 「伙伴」) in one of the five colours, the same one for the same key. */
const groupIcon = ({ kind, key }) => `<svg class="px-icon tone-${hashStr(key) % 5}" viewBox="0 0 16 16" aria-hidden="true">${PIXEL_ICONS[kind === 'buddies' ? 'buddy' : kind]}</svg>`;

/** Parts as HTML: each piece escaped, what matched marked. Nothing in them is ever markup. */
export function partsHtml(parts) {
  return parts.map((p) => (p.hit ? `<mark>${esc(p.t)}</mark>` : esc(p.t))).join('');
}

/** At most this much of a text before what matched (letters; a Chinese character is as wide as two). */
const LEAD_IN = 80;

/**
 * A piece of text with the start of a long lead-in left out, so that what matched is within the few lines a
 * row shows, also in the narrowest sidebar: search.js gives more of what comes before when it is near the end.
 */
function leadIn(parts) {
  const i = parts.findIndex((p) => p.hit);
  if (i <= 0) return parts;
  const before = partsText(parts.slice(0, i));
  let from = before.length;
  let room = LEAD_IN;
  for (const c of Array.from(before).reverse()) {
    room -= c.codePointAt(0) >= 0x2e80 ? 2 : 1;
    if (room < 0) break;
    from -= c.length;
  }
  return from > 0 ? [{ t: `…${before.slice(from)}` }, ...parts.slice(i)] : parts;
}

/** A moment in full (local time), for the title of 「3 天前」. */
function exactTime(at) {
  const d = new Date(at);
  const two = (n) => String(n).padStart(2, '0');
  return Number.isFinite(d.getTime()) ? `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}:${two(d.getMinutes())}` : '';
}

/** Who wrote a message, before its text: 「你」, the buddy by name, else 「回复」. */
function whoText(row, t) {
  return t('search_says', { name: row.role === 'user' ? t('search_you') : row.place.buddy || t('search_reply') });
}

const spark = svg('<path d="M6.5 3q0 5 5 5-5 0-5 5 0-5-5-5 5 0 5-5zM12 1v4m-2-2h4m-2 8v3m-1.5-1.5h3"/>');
const arrow = svg('<path d="M4 12l8-8M5 4h7v7"/>');
const clock = svg('<circle cx="8" cy="8" r="5.75"/><path d="M8 4.75V8l2.25 1.5"/>');
const caret = svg('<path d="M6 3.5l4.5 4.5L6 12.5"/>');

/** Session activity and phase dates use the local calendar. Never substitute generation time. */
function dayText(at, now, t, lang, full = false) {
  const d = new Date(now);
  const same = midnight(at) === midnight(now);
  d.setDate(d.getDate() - 1);
  const relative = same ? t('search_today') : midnight(at) === midnight(d) ? t('search_yesterday') : '';
  const date = new Date(at);
  const year = date.getFullYear() !== new Date(now).getFullYear();
  const short = year ? exactTime(at).slice(0, 10) : lang === 'en' ?
    date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : (date.getMonth() + 1) + ' 月 ' + date.getDate() + ' 日';
  return full && relative ? relative + ' · ' + short : relative || short;
}

/**
 * When a message was written, or a stage went on: { text, title (in full) }. 「今天 13:39–14:30」, under its
 * day in the timeline without the day; over midnight still so; longer than a day, from one date to the other.
 */
function spanOf(row, now, t, lang, timeline) {
  const from = exactTime(row.at);
  if (!from) return null;
  const day = timeline ? '' : dayText(row.at, now, t, lang);
  const start = [day, from.slice(11)].filter(Boolean).join(' ');
  const to = row.until ? exactTime(row.until) : '';
  if (!to || to === from) return { text: start, title: from };
  const text = row.until - row.at < 86400000 ? start + '–' + to.slice(11) : (day || from.slice(11)) + ' – ' + dayText(row.until, now, t, lang);
  return { text, title: from + ' – ' + to };
}

function rowHtml(row, i, { t, lang, now, portrait }, heading, timeline) {
  const option = (cls, body) => {
    const described = heading !== null && row.kind !== 'session' ? ` aria-describedby="searchChat${heading}"` : '';
    const level = timeline || row.kind === 'group' ? 1 : row.kind === 'session' || row.kind === 'buddy' ? 2 : 3;
    const branch = typeof row.expanded === 'boolean' ? ` aria-expanded="${row.expanded}"` : '';
    return `<div class="search-row ${cls}" role="treeitem" aria-level="${level}"${branch} id="searchRow${i}" data-key="${esc(row.key)}" aria-selected="false"${described}>${body}</div>`;
  };
  const note = row.note ? `<span class="search-note is-${row.note.tone}">${esc(row.note.text)}</span>` : '';
  if (row.kind === 'group') {
    const g = row.group;
    return option('search-head', groupIcon({ kind: g.kind, key: row.key }) +
      `<span class="search-name" title="${esc(g.title)}">${esc(g.title)}</span><span class="search-n">${esc(g.count)}</span>` + caret);
  }
  if (row.kind === 'older') return option(`search-open search-older is-${row.state}`, (row.state === 'ok' ? clock : '') + esc(t('search_older_' + row.state)));
  if (row.kind === 'open') return option('search-open', arrow + esc(t('search_openChat')) + note);
  const stamp = row.at ? exactTime(row.at) : '';
  const hm = stamp.slice(11);
  const date = stamp ? dayText(row.at, now, t, lang) : '';
  const title = partsHtml(row.title) || `<span class="search-untitled">${esc(t('untitled'))}</span>`;
  const isStage = row.kind === 'summary';
  if (isStage || row.kind === 'message') {
    const when = !isStage || row.target.message ? spanOf(row, now, t, lang, timeline) : null;
    const who = isStage ? t('search_ai') : whoText(row, t);
    const source = [row.place.project || row.place.buddy || t('team_standalone'), row.place.device].filter(Boolean).join(' · ');
    const crumb = timeline ? `<span class="search-source">${groupIcon(groupOf(row))}${esc(source)} · ${title}</span>` : '';
    const task = row.stageTitle?.length ? `<span class="search-task">${partsHtml(row.stageTitle)}</span>` : '';
    const meta = when ? `<span class="search-time" title="${esc(when.title)}">${esc(when.text)}</span>` : '';
    const content = isStage ? `<span class="search-summary">${timeline ? '' : '<span class="search-ai">' + esc(who) + '</span>'}${meta}${task}<span class="search-bodytext${task ? '' : ' is-brief'}">${partsHtml(row.text)}</span></span>` :
      meta + `<span class="search-text"><span class="search-who">${esc(who)}</span>${partsHtml(leadIn(row.text))}</span>`;
    return option('search-message' + (isStage ? ' is-summary' : ''), `<span class="search-dot">${isStage ? spark : said}</span><span class="search-content">${content}${crumb}${note}</span>${arrow}`);
  }
  const buddy = row.kind === 'buddy';
  const who = buddy && row.target.companionId && portrait?.(row.target.companionId) ? row.target.companionId : '';
  const ico = who ? `<span class="search-ico is-portrait" aria-hidden="true"><canvas data-portrait="${esc(who)}"></canvas></span>` : `<span class="search-ico" aria-hidden="true">${buddy ? groupIcon(groupOf({ place: { ...row.place, buddy: row.target.companionId }, target: { fallbackCompanionId: row.target.companionId } })) : caret}</span>`;
  const place = buddy ? row.place.device : row.target.archived === true ? t('search_archived') : '';
  const meta = place ? `<span class="search-place">${esc(place)}</span>` : '';
  const detail = buddy && row.text.length ? `<span class="search-text">${partsHtml(leadIn(row.text))}</span>` : '';
  const stages = row.stages ? `<span class="search-stage-count" title="${esc(t('search_ai'))}">${spark}${esc(t(row.stages === 1 ? 'search_countStage' : 'search_countStages', { n: row.stages }))}</span>` : '';
  const time = stamp ? `<span class="search-time" title="${esc(stamp)}">${esc(midnight(row.at) === midnight(now) ? hm : date)}</span>` : '';
  return option(buddy ? 'search-buddy' : 'search-session',
    ico + `<span class="search-title" id="searchChat${i}">${title}</span>` + meta + stages + time + detail + note);
}

/** Only visible rows participate in keyboard navigation. */
export function searchListHtml(view, ctx) {
  let i = 0;
  const groups = view.groups.map((g) => {
    let heading = null;
    const timeline = g.kind === 'day';
    const head = timeline ? `<div class="search-date" id="searchDay${i}">${esc(dayText(g.at, ctx.now, ctx.t, ctx.lang, true))}</div>` : '';
    const rows = g.rows.map((r) => {
      if (r.kind === 'session') heading = i;
      const edge = r.edge ? `<div class="search-edge" role="presentation"><span>${esc(r.edge)}</span></div>` : '';
      return edge + rowHtml(r.kind === 'group' ? { ...r, group: g } : r, i++, ctx, heading, timeline);
    }).join('');
    return `<div class="search-group${timeline ? ' is-day' : ''}" role="presentation">${head}${rows}</div>`;
  }).join('');
  if (!view.more) return groups;
  const busy = view.more === 'busy';
  return groups + `<div class="search-row search-more${busy ? ' is-busy' : ''}" role="treeitem" aria-level="1" id="searchRow${i}" data-key="${MORE_ROW}" aria-selected="false"><span class="search-title">${esc(ctx.t(busy ? 'search_moreBusy' : 'search_more'))}</span></div>`;
}

/** Lines under the results, or at the panel's foot, each with its button when it has one. */
export function searchLinesHtml(lines) {
  return lines.map((l) => `<p class="search-line is-${l.tone}" data-line="${l.id}"><span>${esc(l.text)}</span>${l.button ? ` <button type="button" class="notice-btn" data-act="${l.button.act}">${esc(l.button.text)}</button>` : ''}</p>`).join('');
}

/** The days in small, for the foot: a block for each, 30 of them as one bar. */
function daysSvg(days) {
  if (!days.length) return '';
  const fine = days.length > 7;
  const step = fine ? 1.5 : 7;
  const size = fine ? 1.5 : 5;
  const width = step * days.length - step + size;
  const blocks = [];
  for (const [i, d] of days.entries()) {
    const last = blocks[blocks.length - 1];
    if (fine && last && last.state === d.state) last.n++;
    else blocks.push({ i, n: 1, state: d.state });
  }
  return `<svg class="sum-mini${fine ? ' is-fine' : ''}" width="${width}" height="8" viewBox="0 0 ${width} 8" aria-hidden="true">` +
    blocks.map((b) => `<rect class="is-${b.state}" x="${b.i * step}" width="${b.n * step - step + size}" height="8"${fine ? '' : ' rx="1.5"'}/>`).join('') + '</svg>';
}

/** The foot: how far the summaries are is a button to the choices (`open`: they are open); the rest are lines as above. */
export function searchFootHtml(foot, { t, open = false }) {
  return foot.map((l) => (!l.days ? searchLinesHtml([l]) :
    `<button type="button" class="sum-foot${l.busy ? ' is-busy' : ''}" data-act="summaries" aria-controls="searchSettings" aria-expanded="${open}" title="${esc(t('search_ai'))}">${daysSvg(l.days)}<span>${esc(l.text)}</span></button>`)).join('');
}

/**
 * How far the summaries are, above the choices: the conversations done and left, a bar for each day (for
 * 30 of them only the first and the last named), and what is going on; '' while there is nothing to say.
 */
export function summariesHtml(s, { t, lang = 'zh', now = Date.now() }) {
  const line = summariesText(s, t, { lang, now });
  if (!line.text) return '';
  const days = s.done || s.left ? summariesDays(s, now) : [];
  const left = s.left ? `<span>${esc(t('summaries_left', { n: s.left }))}</span>` : '';
  const counts = s.done || s.left ? `<p class="sum-count"><b>${esc(countOf('summaries_done', s.done, t))}</b>${left}</p>` : '';
  const name = (d) => {
    const at = new Date(d.at);
    if (d.at === midnight(now)) return t('search_today');
    return lang === 'en' ? `${at.getMonth() + 1}/${at.getDate()}` : `${at.getDate()} 日`;
  };
  const fine = days.length > 7;
  const bars = days.map((d) => `<span class="is-${d.state}">${fine ? '' : esc(name(d))}</span>`).join('');
  const ends = fine ? `<p class="sum-ends" aria-hidden="true"><span>${esc(dayText(days[0].at, now, t, lang))}</span><span>${esc(t('search_today'))}</span></p>` : '';
  const row = bars ? `<div class="sum-days${fine ? ' is-fine' : ''}${line.busy ? ' is-busy' : ''}" role="img" aria-label="${esc(summariesDaysText(days, { t, lang, now }))}">${bars}</div>${ends}` : '';
  const button = line.warn ? resumeButton(s, t) : null;
  const tone = line.warn ? 'warn' : line.busy ? 'busy' : line.all ? 'all' : 'wait';
  return counts + row + `<p class="sum-line is-${tone}">${tone === 'wait' && s.left ? clock : ''}<span title="${esc(line.text)}">${esc(line.text)}</span>` +
    `${button ? ` <button type="button" class="notice-btn" data-act="${button.act}">${esc(button.text)}</button>` : ''}</p>`;
}

// ── What the owner sets about the summaries: rows under the choices, a page behind each ───────

const back = svg('<path d="M10 3.5L5.5 8l4.5 4.5"/>');

/** A model as Cindy names it, 'who runs it/its name', in its two parts. */
function modelParts(model) {
  const i = model.indexOf('/');
  return i > 0 && i < model.length - 1 ? { by: model.slice(0, i), name: model.slice(i + 1) } : { by: '', name: model };
}

/**
 * The rows: the rules (the owner's own or not; `draft`: changes not saved yet), how many projects,
 * buddies and conversations are left out (`except`: their keys), the model, and, when there are any, how many
 * summaries are `kept`: these also while it is `off`, when the rest says nothing.
 */
export function settingRowsHtml({ off = false, rules = '', draft = false, except = [], model = '', kept = 0 }, { t }) {
  const row = (page, value, set) => `<button type="button" class="sum-row" data-page="${page}"><span>${esc(t('sumset_' + page))}</span><span class="sum-value${set ? ' is-set' : ''}">${esc(value)}</span>${caret}</button>`;
  return (off ? '' : row('rules', t(draft ? 'sumset_unsaved' : rules ? 'sumset_own' : 'sumset_default'), Boolean(draft || rules)) +
    row('except', except.length ? t('sumset_n', { n: except.length }) : t('sumset_none'), except.length > 0) +
    row('model', model ? modelParts(model).name : t('sumset_follow'), false)) +
    (kept ? row('kept', t('kept_n', { n: kept }), false) : '');
}

/** A page's head: the way back, and what it is. */
const pageHead = (page, t) => `<div class="sum-head"><button type="button" class="sum-back" data-page="main" aria-label="${esc(t('sumset_back'))}" title="${esc(t('sumset_back'))}">${back}</button><h3 id="sumPageTitle">${esc(t('sumset_' + page))}</h3></div>`;

/**
 * The rules as the page has them: `text` in the box, `stored` what is kept of them (sumsettings.js
 * summaryRules), `again` whether what there is is to be written anew as well: only when the owner ticks it, as
 * it is all paid for again. { text, count, over, changed, again, save (worth saving) }.
 */
export function rulesState({ text, again = false }, stored) {
  const changed = summaryRules({ text }).text !== stored.text;
  const count = Array.from(text.trim()).length;
  const over = count > RULES_MAX;
  return { text, count, over, changed, again, save: !over && (changed || again) };
}

/** The rules' page. What is in the box and under it changes with the typing (app.js _markRules). */
export function rulesPageHtml({ t }) {
  return pageHead('rules', t) + `<div class="sum-scroll"><p class="sum-about" id="rulesAbout">${esc(t('rules_about'))}</p>` +
    `<textarea id="rulesText" class="rules-text" rows="9" aria-label="${esc(t('sumset_rules'))}" aria-describedby="rulesAbout rulesWhich rulesCount" placeholder="${esc(t('rules_empty'))}"></textarea>` +
    `<div class="rules-under"><span id="rulesWhich"></span><span id="rulesCount"></span></div>` +
    `<label class="rules-again"><input type="checkbox" id="rulesAgain" aria-describedby="rulesAgainAbout"><span class="rules-tick" aria-hidden="true"></span><span>${esc(t('rules_again'))}<small id="rulesAgainAbout">${esc(t('rules_againAbout'))}</small></span></label></div>` +
    `<div class="sum-buttons"><button type="button" class="secondary is-small" id="rulesReset" data-rules="reset">${esc(t('rules_reset'))}</button><button type="button" class="secondary is-small" data-rules="cancel">${esc(t('rules_cancel'))}</button><button type="button" class="primary is-small" id="rulesSave" data-rules="save">${esc(t('rules_save'))}</button></div>`;
}

/**
 * This computer's conversations of late (`rows` of the names, cleaned) by what they can be left out by:
 * { projects, buddies: [{ key, name, n, group }], chats: [{ key, name, at }], known: every key there }, each
 * with the latest first. `name` '': a conversation without a title.
 */
export function exceptGroups(rows) {
  const groups = { project: new Map(), buddy: new Map() };
  const chats = new Map();
  const known = new Set(['s']);
  for (const r of rows.filter((x) => x.kind === 'session' && x.target.sessionId && !x.target.deviceId).sort(byActivity)) {
    const keys = exceptKeys({ id: r.target.sessionId, projectKey: r.projectKey, place: r.place, buddyId: r.target.fallbackCompanionId });
    const key = keys[keys.length - 1];
    known.add(key);
    const group = groupOf(r);
    const map = groups[group.kind];
    if (!map) {
      if (!chats.has(key)) chats.set(key, { key, name: partsText(r.title), at: r.at || 0 });
    } else if (map.has(key)) map.get(key).n++;
    else map.set(key, { key, name: group.name, n: 1, group });
  }
  return { projects: [...groups.project.values()], buddies: [...groups.buddy.values()], chats: [...chats.values()], known };
}

/**
 * What is left out, as a page: projects, standalone conversations (all of them, then `shown` single
 * ones), buddies, each with a switch that is on while it is summarised. `list`: { state: 'loading' | 'ok' |
 * 'failed', rows, more (the whole list is still being read) }; `except`: the keys left out.
 */
export function exceptPageHtml(list, except, { t, lang = 'zh', now = Date.now(), shown = EXCEPT_SHOWN }) {
  const off = new Set(except);
  const row = ({ key, name, group = null, about = '', disabled = false }) => `<button type="button" role="switch" class="except-row${group ? '' : ' is-chat'}" data-except="${esc(key)}" aria-checked="${!disabled && !off.has(key)}"${disabled ? ' disabled' : ''}>` +
    `${group ? groupIcon(group) : ''}<span class="except-name" title="${esc(name)}">${esc(name)}</span><span class="except-n">${esc(about)}</span><span class="sum-switch" aria-hidden="true"></span></button>`;
  const section = (title, body) => (body ? `<h4>${esc(title)}</h4>${body}` : '');
  const line = (text, tone, button = '') => `<p class="search-line is-${tone}"><span>${esc(text)}</span>${button}</p>`;
  let body = '';
  if (list.state === 'loading' && !list.rows.length) body = line(t('search_loading'), 'busy');
  else if (list.state === 'failed') body = line(t('except_failed'), 'error', ` <button type="button" class="notice-btn" data-list="retry">${esc(t('search_retry'))}</button>`);
  else {
    const { projects, buddies, chats, known } = exceptGroups(list.rows);
    const n = (x) => t(x.n === 1 ? 'search_n_sessions_one' : 'search_n_sessions', { n: x.n });
    const rest = except.filter((k) => !known.has(k));
    body += section(t('except_projects'), projects.map((p) => row({ ...p, about: n(p) })).join(''));
    if (chats.length || off.has('s')) {
      const all = { kind: 'standalone', key: groupOf({ place: { device: '', buddy: '' }, target: {} }).key };
      body += section(t('team_standalone'), row({ key: 's', name: t('except_all'), group: all, about: n({ n: chats.length }) }) +
        chats.slice(0, shown).map((c) => row({ key: c.key, name: c.name || t('untitled'), about: c.at ? dayText(c.at, now, t, lang) : '', disabled: off.has('s') })).join('') +
        (chats.length > shown ? `<button type="button" class="sum-link" data-list="more">${esc(t('except_more'))}</button>` : ''));
    }
    body += section(t('search_g_buddies'), buddies.map((b) => row({ ...b, about: n(b) })).join(''));
    if (!body) body = line(t('except_empty'), 'quiet');
    // Left out, and nothing of them of late: no name for them here, but a way to have them again.
    if (rest.length && !list.more) body += `<button type="button" role="switch" class="except-row is-rest" data-list="rest" aria-checked="false"><span class="except-name">${esc(t('except_others', { n: rest.length }))}</span><span class="except-n">${esc(t('except_othersAbout'))}</span><span class="sum-switch" aria-hidden="true"></span></button>`;
    if (list.more) body += line(t('search_titles'), 'quiet');
  }
  return pageHead('except', t) + `<p class="sum-about">${esc(t('except_about'))}</p><div class="sum-scroll${list.state === 'loading' && !list.rows.length ? ' is-loading' : ''}" id="exceptList">${body}</div>`;
}

/** The model's page: the one in use, and where in Cindy another is picked; `open`: there is a way to that page. */
export function modelPageHtml({ model = '', open = false }, { t }) {
  const { by, name } = model ? modelParts(model) : { by: '', name: t('model_follow') };
  return pageHead('model', t) + `<div class="sum-scroll"><p class="model-now"><span>${esc(t('model_now'))}</span><b title="${esc(model || name)}">${esc(name)}</b>${by ? `<small>${esc(by)}</small>` : ''}</p>` +
    `<p class="sum-about">${esc(t('model_about'))}</p><ol class="model-steps"><li>${esc(t('model_step1'))}</li><li>${esc(t('model_step2'))}</li></ol><p class="sum-about">${esc(t('model_after'))}</p></div>` +
    (open ? `<div class="sum-buttons"><span class="sum-said" id="modelSaid" role="status"></span><button type="button" class="primary is-small" data-model="open">${esc(t('model_open'))}</button></div>` : '');
}

/**
 * The summaries there are (`n`): nothing else deletes them, so here is where they can be, all together.
 * `sure`: asked to, so first what it means; `off`: no more are being written.
 */
export function keptPageHtml({ n, sure = false, off = false }, { t }) {
  const button = (key, act, look) => `<button type="button" class="secondary is-small${look}" data-kept="${act}">${esc(t(key))}</button>`;
  return pageHead('kept', t) + `<div class="sum-scroll"><p class="sum-about">${esc(sure ? t('kept_sure') : countOf('kept_about', n, t))}</p></div><div class="sum-buttons">` +
    (sure ? button('rules_cancel', 'no', '') + button(off ? 'kept_yes' : 'kept_yesStop', 'yes', ' look-danger') : button('kept_delete', 'ask', '')) + '</div>';
}

/** Whether Cindy followed the link to its plugin page (bridge.openLink, the title-bar view). Never rejects. */
export async function openPlugins(link, bridge) {
  try {
    return PLUGINS_RE.test(link) && followed(await bridge.openLink(link));
  } catch (_) {
    return false;
  }
}

/** Nothing typed yet: what can be searched, and the keys. */
export function searchBlankHtml(blank) {
  return blank ? `<p class="search-hint">${esc(blank.text)}</p><p class="search-keys">${blank.keys.map(([key, what]) => `<span><kbd>${esc(key)}</kbd>${esc(what)}</span>`).join('')}</p>` : '';
}
