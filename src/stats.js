// Counts over Cindy's session list: how many tasks each buddy and project has done and since when
// (the desks), and each year's report. Only what the list says of a session is used — when it was
// opened, how many messages it has, its title, model, folder and which buddy it belongs to — never
// what was said. Archived sessions count, deleted ones do not (the list leaves them out), nor the
// ones Cindy hides.
//
// The logic page reads the whole list of this computer a page at a time (HistoryScan), letting the
// office's own calls go first between pages, once when it starts and again every few hours, with a small read of what
// moved in between; it keeps the sessions in memory only (nothing of this goes to /kv) and sends
// the views the counts alone (history.js has their shape). The search finds this computer's sessions by
// title in the same list (logic.js searchNames), so a record also has its last activity and who opens it.
//
// What counts (docs/ACCEPTANCE.md §32): a project's tasks are the sessions in its folder or one of
// its worktrees, whoever started them. A buddy's are its own conversations (main chat, IM chats,
// group chats, routine runs), the tasks in its own workspace, and the tasks it sent out (the
// session they came from is one of its own, or the office learned who sent them: origins.js).

import { truncateText, baseName } from './util.js';
import { companionOfWorkspace } from './model.js';
import { projectRootOf } from './folders.js';
import { sessionRows } from './sessions.js';

/** A start before this hour counts as the night before (02:30 is a later start than 23:00). */
export const LATE_WRAP_HOUR = 5;
const TITLE_CHARS = 80;
const TOP = 3;

/**
 * How the office can open a session found in Cindy's history: 'self', by its id; 'buddy', one of a
 * buddy's own conversations, which opens through that buddy; '' not at all: Cindy's openSession refuses a
 * team worker's, a review's and one left behind by a buddy that is gone (maker-ipc/
 * pluginSessionNavigation.ts). `row`: a session of list_sessions, or of a search's answer (which says
 * nothing of a team's roles, nor of deleted and hidden ones).
 */
export function opensBy(row) {
  if (row.companion && typeof row.companion === 'object' && typeof row.companion.id === 'string' && row.companion.id) return 'buddy';
  const worker = row.orcaRemoteLead || (row.orcaRole && row.orcaRole !== 'lead' && row.orcaRole !== 'main');
  return worker || row.source === 'review' || row.source === 'bot' ? '' : 'self';
}

/**
 * One session row as the counts need it, or null for one that does not count (deleted, hidden by
 * Cindy, or without a creation time): { id, at (opened, ms), last (its last activity, ms), task (a
 * project task), root (its project folder, worktrees folded in), buddy (whose own it is: its
 * conversations and its workspace's tasks), parent, model, title (one line, cut), n (messages), auto
 * (opened by a schedule or a buddy's routine, not by someone), opens (opensBy) }. The counts use
 * neither `last` nor `opens`: those are the search's.
 */
export function historyRecord(row) {
  if (!row || typeof row !== 'object' || typeof row.id !== 'string' || !row.id || row.id.length > 200) return null;
  if (row.hiddenAt || (row.status && row.status !== 'active' && row.status !== 'archived')) return null;
  const at = Date.parse(row.createdAt);
  if (!Number.isFinite(at)) return null;
  const task = row.workspaceKind === 'project';
  const c = row.companion && typeof row.companion === 'object' ? row.companion : null;
  const root = task ? projectRootOf(row.workingDir) : '';
  const buddy = c && typeof c.id === 'string' && c.id ? c.id : (root && companionOfWorkspace(root)) || '';
  const last = Date.parse(row.lastActivityAt || row.updatedAt);
  return {
    id: row.id,
    at,
    last: Number.isFinite(last) ? last : at,
    task,
    root,
    buddy: buddy.slice(0, 120),
    parent: typeof row.parentSessionId === 'string' ? row.parentSessionId : '',
    model: typeof row.model === 'string' ? row.model.trim().slice(0, 80) : '',
    title: typeof row.title === 'string' ? truncateText(row.title.replace(/\s+/g, ' ').trim(), TITLE_CHARS) : '',
    n: Number.isSafeInteger(row.messageCount) && row.messageCount > 0 ? row.messageCount : 0,
    auto: row.source === 'scheduler' || Boolean(c && c.role === 'routine'),
    opens: opensBy(row),
  };
}

/**
 * The buddy a session counts for: its own, else the one whose session it came from (up to three
 * steps back: a helper of a task a buddy sent), else the one the office learned sent it. '' for none.
 */
export function buddyOf(r, records, originOf) {
  let cur = r;
  for (let i = 0; i < 4 && cur; i++) {
    if (cur.buddy) return cur.buddy;
    cur = cur.parent ? records.get(cur.parent) : null;
  }
  const o = typeof originOf === 'function' ? originOf(r.id) : null;
  return typeof o === 'string' ? o : '';
}

/** A real project's folder: a buddy's own workspace is not one (its tasks count for the buddy). */
const projectOf = (r) => (r.task && r.root && !companionOfWorkspace(r.root) ? r.root : '');

/**
 * What every desk has done: { buddies: Map id → { n, since }, projects: Map folder → { n, since } },
 * since being when the first of them was opened. `records`: Map id → historyRecord.
 */
export function deskCounts(records, originOf) {
  const buddies = new Map();
  const projects = new Map();
  const add = (map, key, at) => {
    const v = map.get(key);
    if (!v) map.set(key, { n: 1, since: at });
    else {
      v.n++;
      if (at < v.since) v.since = at;
    }
  };
  for (const r of records.values()) {
    const b = buddyOf(r, records, originOf);
    if (b) add(buddies, b, r.at);
    const p = projectOf(r);
    if (p) add(projects, p, r.at);
  }
  return { buddies, projects };
}

const pad = (n) => String(n).padStart(2, '0');
const dayKey = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/** Hours into the day, a start before LATE_WRAP_HOUR counting as the night before (past 24). */
export function lateness(at) {
  const d = new Date(at);
  const h = d.getHours() + d.getMinutes() / 60 + d.getSeconds() / 3600;
  return h < LATE_WRAP_HOUR ? h + 24 : h;
}

/** The TOP most found keys of a count map, most first (ties: by key, so the order stays put). */
function topOf(map) {
  return [...map].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0)).slice(0, TOP);
}

/**
 * The report of `year` (local time), as history.js describes it, or null when nothing was opened
 * that year. `opts`: { originOf (who sent a task, origins.js), nameOf (a buddy's name now, by id),
 * picks (an array: the records it names by their title are added to it) }.
 * The latest start leaves out what a schedule or a buddy's routine opened (nobody started those).
 */
export function yearReport(records, year, opts = {}) {
  const start = new Date(year, 0, 1).getTime();
  const end = new Date(year + 1, 0, 1).getTime();
  let tasks = 0;
  let chats = 0;
  const months = new Array(12).fill(0);
  const days = new Map();
  const buddies = new Map();
  const projects = new Map();
  const models = new Map();
  let latest = null;
  let latestBy = -1;
  let longest = null;
  let first = null;
  const inc = (map, key) => map.set(key, (map.get(key) || 0) + 1);
  for (const r of records.values()) {
    if (r.at < start || r.at >= end) continue;
    if (r.task) tasks++;
    else chats++;
    const d = new Date(r.at);
    months[d.getMonth()]++;
    inc(days, dayKey(d));
    if (!r.auto) {
      const late = lateness(r.at);
      if (late > latestBy || (late === latestBy && r.at > latest.at)) {
        latestBy = late;
        latest = r;
      }
    }
    if (r.n && (!longest || r.n > longest.n || (r.n === longest.n && r.at > longest.at))) longest = r;
    if (!first || r.at < first.at) first = r;
    const b = buddyOf(r, records, opts.originOf);
    if (b) inc(buddies, b);
    const p = projectOf(r);
    if (p) inc(projects, p);
    if (r.model) inc(models, r.model);
  }
  if (!tasks && !chats) return null;
  // The sessions the report names by their title (checked again before it is saved: checkReport).
  if (opts.picks) opts.picks.push(...[latest, longest, first].filter(Boolean));
  // The busiest day and month: the most opened; on a tie, the earlier one.
  let busiestDay = null;
  for (const [date, n] of days) if (!busiestDay || n > busiestDay.n || (n === busiestDay.n && date < busiestDay.date)) busiestDay = { date, n };
  let peak = 0;
  for (let m = 1; m < 12; m++) if (months[m] > months[peak]) peak = m;
  const nameOf = typeof opts.nameOf === 'function' ? opts.nameOf : () => '';
  const brief = (r) => (r ? { at: r.at, title: r.title, task: r.task } : null);
  return {
    year,
    tasks,
    chats,
    days: days.size,
    months,
    busiestDay,
    busiestMonth: { month: peak + 1, n: months[peak] },
    latest: brief(latest),
    longest: longest ? { ...brief(longest), n: longest.n } : null,
    first: brief(first),
    buddies: topOf(buddies).map(([id, n]) => ({ id, name: nameOf(id) || '', n })),
    projects: topOf(projects).map(([path, n]) => ({ path, name: baseName(path), n })),
    models: topOf(models).map(([id, n]) => ({ id, n })),
  };
}

// ── Reading the list ──────────────────────────────────────────────────────────────────────────

/** A whole read again this often; in between, only what moved (both while the office is open). */
export const FULL_SCAN_MS = 6 * 3600 * 1000;
export const RECENT_SCAN_MS = 10 * 60000;
/** At most this many pages in one read (the host ends a page at about 64 KiB: some 80–200 sessions). */
export const MAX_PAGES = 500;
/**
 * Between two pages, at least this long or as long as the last page took (security check before
 * 0.1.7): the office's own calls, which share the one-at-a-time line, get in between.
 */
export const PAGE_GAP_MS = 250;
/** A read failing this many times in a row is given up: what it read so far counts, marked partial. */
export const MAX_FAILS = 3;
const RETRY_MS = [30000, 60000, 120000, 300000, 600000];

const coded = (code) => Object.assign(new Error(code), { code });

/**
 * The session list in memory, kept up to date. deps: { call(tool, args) → the tool's data (the
 * logic page's one-at-a-time line), now(), wait(ms) → a promise resolved after about that long,
 * live() → false once the logic page stopped (a read in progress stops, to carry on later) }.
 * refresh() does what is due: the first read, a whole read every FULL_SCAN_MS, or a read of the
 * sessions with activity since the last one (new sessions, new titles and messages; deleted and
 * hidden rows are read too and dropped; a deletion that did not move the activity shows with the
 * next whole read, and checkReport() looks again at the few a report names by their title). It
 * resolves to true when the sessions changed. A read goes a page at a time, waiting between pages;
 * one that fails carries on from the last page it got (after RETRY_MS), and is given up after
 * MAX_FAILS failures in a row, as is one whose cursor comes round again or whose page brings no
 * new session: what it read counts, marked partial.
 */
export class HistoryScan {
  constructor(deps) {
    this.deps = deps;
    this.records = new Map();
    this.state = 'loading'; // 'loading' | 'ok' | 'error' | 'denied' | 'unsupported'
    this.message = '';
    this.fullAt = 0; // when the last whole read started
    this.recentAt = 0; // when the last read of what moved started
    this.fails = 0;
    this.retryAt = 0;
    this.busy = false;
    this.partial = false; // the last whole read did not get to the end (MAX_PAGES, a loop, given up)
    this.reading = null; // a read under way: { kind, args, started, cursor, cursors, rows, pages, fails, lastMs }
  }

  /** What is due now: 'full', 'recent' or null (a read that failed carries on when its retry is due). */
  due(now) {
    if (this.busy || this.state === 'denied' || this.state === 'unsupported') return null;
    if (now < this.retryAt) return null;
    if (this.reading) return this.reading.kind;
    if (!this.fullAt || now - this.fullAt >= FULL_SCAN_MS) return 'full';
    if (now - this.recentAt >= RECENT_SCAN_MS) return 'recent';
    return null;
  }

  async refresh() {
    const kind = this.due(this.deps.now());
    if (!kind) return false;
    this.busy = true;
    if (!this.reading) this.reading = this.startRead(kind);
    const read = this.reading;
    try {
      const done = await this.readPages(read);
      this.finish(read, done);
      this.state = 'ok';
      this.message = '';
      this.fails = 0;
      this.retryAt = 0;
      return true;
    } catch (e) {
      const code = (e && e.code) || 'UNKNOWN';
      if (code === 'STOPPED') return false; // carried on from where it was when the page runs again
      this.fails++;
      read.fails++;
      this.message = code;
      if (code === 'PERMISSION_DENIED') this.state = 'denied';
      else if (code === 'UNSUPPORTED_CAPABILITY' || code === 'METHOD_NOT_FOUND' || code === 'TOOL_NOT_ALLOWED') this.state = 'unsupported';
      else if (!this.fullAt || this.state !== 'ok') this.state = 'error';
      this.retryAt = this.deps.now() + RETRY_MS[Math.min(RETRY_MS.length - 1, this.fails - 1)];
      if (this.state === 'denied' || this.state === 'unsupported') this.reading = null;
      else if (read.fails >= MAX_FAILS) {
        // Given up: what it read so far counts, marked partial; nothing read, the next read starts afresh.
        this.reading = null;
        if (read.pages) {
          this.finish(read, false);
          this.state = 'ok';
          return true;
        }
      }
      return false;
    } finally {
      this.busy = false;
    }
  }

  /** A read from its first page: the whole list (created, newest first), or what moved since the last read. */
  startRead(kind) {
    const started = this.deps.now();
    const args = kind === 'full'
      ? { device: 'local', time_field: 'created', order: 'desc', limit: 1000, include_deleted: false }
      : { device: 'local', time_field: 'activity', from: new Date(Math.max(0, this.recentAt - 60000)).toISOString(), order: 'desc', limit: 1000, include_deleted: true };
    return { kind, args, started, cursor: null, cursors: new Set(), rows: new Map(), pages: 0, fails: 0, lastMs: 0 };
  }

  /**
   * Read the pages still to come of `read`, from its cursor: true when the list ended, false when
   * it stopped short (MAX_PAGES, a cursor come round again, a page with no new session). Waits
   * between pages; throws when a page fails (the read keeps its place).
   */
  async readPages(read) {
    while (read.pages < MAX_PAGES) {
      if (read.pages) await this.deps.wait(Math.max(PAGE_GAP_MS, read.lastMs));
      if (!this.deps.live()) throw coded('STOPPED');
      const t0 = this.deps.now();
      const data = await this.deps.call('list_sessions', read.cursor ? { ...read.args, cursor: read.cursor } : read.args);
      read.lastMs = Math.max(0, this.deps.now() - t0);
      read.pages++;
      read.fails = 0;
      let fresh = 0;
      for (const row of sessionRows(data)) {
        if (!row || typeof row.id !== 'string' || read.rows.has(row.id)) continue;
        fresh++;
        read.rows.set(row.id, row);
      }
      if (!data || !data.hasMore || !data.nextCursor) return true;
      // Round in a loop, or nothing new: stop rather than ask for the same page again and again.
      if (!fresh || read.cursors.has(data.nextCursor)) return false;
      read.cursors.add(data.nextCursor);
      read.cursor = data.nextCursor;
    }
    return false;
  }

  /**
   * What a read brings, into the records: a whole read takes their place (what was deleted or hidden
   * meanwhile goes); a read of what moved adds the new and changed sessions and drops the deleted and
   * hidden ones it was given.
   */
  finish(read, done) {
    if (read.kind === 'full') {
      const next = new Map();
      for (const row of read.rows.values()) {
        const r = historyRecord(row);
        if (r) next.set(r.id, r);
      }
      this.records = next;
      this.partial = !done;
      this.fullAt = read.started;
    } else {
      for (const [id, row] of read.rows) {
        const r = historyRecord(row);
        if (r) this.records.set(id, r);
        else this.records.delete(id);
      }
    }
    this.recentAt = read.started;
    if (this.reading === read) this.reading = null;
  }

  /**
   * The sessions known so far, for the search by title: the records, or before the first whole read is
   * done, what it has read until now.
   */
  soFar() {
    if (this.fullAt || !this.reading) return [...this.records.values()];
    return [...this.reading.rows.values()].map(historyRecord).filter(Boolean);
  }

  /**
   * Look again at these sessions (a report's titled ones) in the session list as it is now, each at
   * its own opening time, deleted and hidden rows included: one deleted, hidden or not there any more
   * is dropped from the records, one still there is taken as it is now (a new title). Returns whether
   * any was dropped; throws when the list cannot be read.
   */
  async verify(list) {
    let gone = false;
    for (const r of list) {
      if (!this.deps.live()) throw coded('STOPPED');
      const data = await this.deps.call('list_sessions', { device: 'local', time_field: 'created', from: new Date(r.at - 1000).toISOString(), to: new Date(r.at + 1000).toISOString(), order: 'desc', limit: 100, include_deleted: true });
      const row = sessionRows(data).find((x) => x && x.id === r.id);
      const now = row ? historyRecord(row) : null;
      if (now) this.records.set(r.id, now);
      else {
        this.records.delete(r.id);
        gone = true;
      }
    }
    return gone;
  }
}
