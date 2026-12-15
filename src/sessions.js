// Sessions the observe API cannot see, from the history host tools (list_sessions + per-session
// get_task_digest). list_sessions has no live status, so we watch cheap motion signals
// (messageCount / lastActivityAt changes) and only spend digest calls on sessions that moved.
// Also: project roots derived from session working dirs, delegation attribution from the first
// user message, and specialists (sub-agents) inferred from a parent's tool_use rows.

import { MODEL_DEFAULTS, STANDALONE_KEEP, STANDALONE_KEEP_DEFAULT } from './model.js';
import { OriginStore } from './origins.js';

const WORKTREE_SUFFIX = /[\\/]\.(?:cindy-)?worktrees[\\/][^\\/]+[\\/]?$/;
const SESSION_WINDOW_MS = 48 * 3600 * 1000;
/**
 * A conversation that is not at work (finished, or idle) stays on the floor this long after its
 * last activity, like a project task's person (model.js recentIdleMs), then goes without leaving an
 * empty desk. Counted from the session list's last activity, never from when the office first read
 * its state.
 */
export const SESSION_KEEP_MS = MODEL_DEFAULTS.recentIdleMs;
/**
 * The kinds that sit in the conversation area (model.js, unless a buddy started them): they stay as
 * long as the owner's setting says (model.js STANDALONE_KEEP, 12 hours unless set), the others
 * SESSION_KEEP_MS.
 */
export const STANDALONE_KINDS = Object.freeze(['dialogue', 'scheduled', 'unregistered']);
/**
 * Conversations of that area from the week's session list (logic.js discoverProjects) that the change
 * poll does not reach (older than its two days, or past its 60 rows): at most this many, the latest
 * first, so a long setting (7 days) shows the week without reading a digest for every old one.
 */
const WIDE_MAX = 60;
/** Such a row stays this long without being listed again (the week's list comes every 5 minutes). */
const WIDE_STALE_MS = 15 * 60000;
const SPECIALIST_QUIET_MS = 90 * 1000;
const SPECIALIST_FG_QUIET_MS = 10 * 60 * 1000;
const SPECIALIST_MAX_AGE_MS = 45 * 60 * 1000;
const SPECIALIST_BATCH_MS = 3000; // tool calls issued together in one assistant message
const RUNNING_PHASES = new Set(['running', 'provisioning']);
const WAITING_PHASES = new Set(['waiting-permission', 'waiting-answer', 'errored', 'usage-limit']);
const DIGEST_KINDS = new Set(['dialogue', 'scheduled', 'companionSide', 'unregistered', 'worker']);
const ORIGIN_RETRY_MS = 5 * 60 * 1000;
const ORIGIN_MAX_TRIES = 3;

/**
 * list_sessions arguments for the change poll (newest activity first), this computer's and the
 * others'. Deleted rows are asked for too: they come back marked
 * (status 'deleted') and leave the office at once, as archived and hidden ones do (sessionGone),
 * where a row simply missing from the list would stay on the floor up to 10 minutes
 * (SessionTracker.ingest), long enough to be in a group photo or a saved year in review.
 */
export function sessionsQuery(now, device = 'local', limit = 60) {
  return { device, time_field: 'activity', order: 'desc', from: new Date(now - SESSION_WINDOW_MS).toISOString(), limit, include_deleted: true };
}

/** Project root for a working dir: strip Cindy/git worktree suffixes. */
export function projectRootOf(workingDir) {
  if (typeof workingDir !== 'string' || !workingDir) return '';
  return workingDir.replace(WORKTREE_SUFFIX, '').replace(/[\\/]+$/, '');
}

/**
 * Archived, hidden or deleted in Cindy (the session list says so): never drawn, whichever list it
 * comes from.
 */
export function sessionGone(s) {
  return Boolean(s && (s.hiddenAt || (s.status && s.status !== 'active')));
}

/**
 * Candidate registered-project roots from session rows (verified later with projectTasks). Only
 * sessions still shown in Cindy count: a project whose recent sessions are all archived is not
 * kept in the office by them. `first`: when the earliest of the rows there was opened, archived
 * ones too (they were there before), 0 when none says (newcomers.js: is the project new?).
 */
export function deriveProjectRoots(rows) {
  const out = new Map();
  const first = new Map();
  for (const s of rows || []) {
    if (!s || s.workspaceKind !== 'project') continue;
    const root = projectRootOf(s.workingDir);
    if (!root) continue;
    const c = Date.parse(s.createdAt || '') || 0;
    if (c && (!first.has(root) || first.get(root) > c)) first.set(root, c);
    if (sessionGone(s)) continue;
    const t = Date.parse(s.lastActivityAt || s.updatedAt || '') || 0;
    if (!out.has(root) || out.get(root) < t) out.set(root, t);
  }
  return [...out.entries()].sort((a, b) => b[1] - a[1]).map(([path, last]) => ({ path, last, first: first.get(path) || 0 }));
}

/**
 * Rows of a list_sessions result, local shape or device-grouped shape. A flat result for one
 * other computer (device:<id>) is tagged with that computer.
 */
export function sessionRows(data, device = 'local', deviceName) {
  if (!data) return [];
  if (Array.isArray(data.sessions)) return data.sessions.map((s) => (device === 'local' ? { ...s, deviceId: 'local' } : { ...s, deviceId: device, deviceName }));
  if (Array.isArray(data.groups)) {
    const out = [];
    for (const g of data.groups) {
      if (!g || g.ok === false || !Array.isArray(g.sessions)) continue;
      for (const s of g.sessions) out.push({ ...s, deviceId: g.local ? 'local' : g.deviceId, deviceName: g.deviceName });
    }
    return out;
  }
  return [];
}

/**
 * What a session is, for the office.
 *  skip          hidden / archived / deleted
 *  observed      a project task the observe API already reports
 *  companionMain a companion's main conversation (drawn as the companion itself)
 *  companionSide a companion's IM channel / group / routine conversation
 *  worker        an Orca worker (orcaRole) — sits on a stool by its parent
 *  dialogue      standalone conversation
 *  scheduled     conversation opened by an automation
 *  unregistered  task in a directory that is not a registered project
 */
export function classifySession(s, ctx) {
  if (!s || sessionGone(s)) return 'skip';
  if (s.orcaRole && s.orcaRole !== 'lead' && s.orcaRole !== 'main' && s.parentSessionId) return 'worker';
  if (s.companion && s.companion.id) return s.companion.role === 'canonical' ? 'companionMain' : 'companionSide';
  const remote = s.deviceId && s.deviceId !== 'local';
  if (s.workspaceKind === 'project') {
    // Until the project list is known, a local task may well be an observed one: wait rather
    // than draw it in the wrong place.
    if (!remote && ctx.discoveryReady === false) return 'pendingProject';
    const root = projectRootOf(s.workingDir);
    if (!remote && ctx.projectPaths && ctx.projectPaths.has(root)) return 'observed';
    return 'unregistered';
  }
  if (s.source === 'scheduler') return 'scheduled';
  return 'dialogue';
}

/**
 * Digest → session fields (status pieces only; content stays short and in memory). A finished
 * round stays 'finished' however long ago it ended: how long it is drawn is counted from the session
 * list's last activity (visibleItems), not from when this digest was read.
 */
export function digestToSession(d, now = Date.now()) {
  if (!d || typeof d !== 'object') return {};
  const out = { phase: typeof d.phase === 'string' ? d.phase : 'idle' };
  if (typeof d.elapsed_minutes === 'number' && (d.phase === 'running' || d.phase === 'provisioning')) out.startedAt = now - d.elapsed_minutes * 60000;
  if (typeof d.idle_minutes === 'number') out.idleMinutes = d.idle_minutes;
  if (d.pending_question) out.interactions = [{ ref: null, kind: 'question', title: String(d.pending_question).slice(0, 120) }];
  else if (d.phase === 'waiting-permission') out.interactions = [{ ref: null, kind: 'permission', title: null }];
  if (typeof d.last_assistant_line === 'string' && d.last_assistant_line) out.replyText = d.last_assistant_line.slice(0, 600);
  if (d.error) out.errorText = (typeof d.error === 'string' ? d.error : d.error.message || d.error.code || JSON.stringify(d.error)).slice(0, 200);
  if (d.phase === 'usage-limit') out.usageLimit = true;
  return out;
}

/** Keeps per-session motion state between polls and decides where digests are spent. */
export class SessionTracker {
  constructor() {
    this.rows = new Map(); // id → { row, kind, mc, la, moved, digest, digestAt, quiet, firstAt, movedAt }
    this.origins = new Map(); // task/session id → companion id | null (looked up this run)
    this.originFails = new Map(); // id → { n, at }
    this.store = new OriginStore(); // answers kept in the plugin's /kv (see origins.js)
    this.polled = new Map(); // computer ('local' or a device id) → when its latest session list came
    // The conversation area's keep, as the owner set it (the logic page reads it from /kv).
    this.standaloneKeepMs = STANDALONE_KEEP[STANDALONE_KEEP_DEFAULT];
  }

  /**
   * A row of the conversation area that only the week's list has (not this computer's latest change
   * poll): ingestWide.
   */
  wideOnly(e) {
    return Boolean(e && e.wideAt && e.seenAt !== this.polled.get(e.row.deviceId || 'local'));
  }

  /** How long a session not at work stays after its last activity: its area's keep. */
  keepFor(e) {
    const local = !e.row.deviceId || e.row.deviceId === 'local';
    return local && STANDALONE_KINDS.includes(e.kind) ? Math.max(SESSION_KEEP_MS, this.standaloneKeepMs) : SESSION_KEEP_MS;
  }

  ingest(rows, ctx, now) {
    const seen = new Set();
    for (const r of rows) {
      if (!r || !r.id) continue;
      const id = r.deviceId && r.deviceId !== 'local' && !String(r.id).includes('::') ? `${r.deviceId}::${r.id}` : String(r.id);
      seen.add(id);
      const kind = classifySession(r, ctx);
      const prev = this.rows.get(id);
      const mc = typeof r.messageCount === 'number' ? r.messageCount : -1;
      const la = r.lastActivityAt || r.updatedAt || '';
      // A change stays pending until a digest is actually fetched for it: when more sessions
      // move at once than one round can digest, the rest are picked up in later rounds.
      const changed = Boolean(prev) && (prev.mc !== mc || prev.la !== la);
      const e = prev || { digest: null, digestAt: 0, quiet: 0, moved: false, firstAt: now, movedAt: 0 };
      e.row = r;
      e.kind = kind;
      if (changed) {
        e.moved = true;
        e.quiet = 0;
        e.movedAt = now; // a sign of life (lastMotion)
      }
      e.mc = mc;
      e.la = la;
      e.seenAt = now;
      this.rows.set(id, e);
      this.polled.set(r.deviceId || 'local', now);
    }
    // Rows that fell out of the window keep their last digest a little while, then go (unless the
    // week's list still has them: ingestWide).
    for (const [id, e] of this.rows) if (!seen.has(id) && now - (e.seenAt || 0) > 10 * 60000 && !(e.wideAt && now - e.wideAt <= WIDE_STALE_MS)) this.rows.delete(id);
  }

  /**
   * The conversation area's sessions from the week's session list (logic.js discoverProjects, every
   * 5 minutes) that the change poll does not reach: this computer's, of STANDALONE_KINDS, active
   * within the owner's setting (standaloneKeepMs), at most WIDE_MAX of them, the latest first. Rows
   * in the change poll's latest list are left to it. Those of an earlier week's list that this one no
   * longer has (archived, deleted, past the setting) go. `ctx` as for classifySession.
   */
  ingestWide(rows, ctx, now) {
    const latest = this.polled.get('local');
    const round = (this.wideRound = (this.wideRound || 0) + 1); // which week's list a row was last in
    const picked = [];
    for (const r of rows || []) {
      if (!r || !r.id || (r.deviceId && r.deviceId !== 'local')) continue;
      const at = Date.parse(r.lastActivityAt || r.updatedAt || '') || 0;
      if (!(now - at <= this.standaloneKeepMs)) continue;
      const kind = classifySession(r, ctx);
      if (STANDALONE_KINDS.includes(kind)) picked.push({ r, kind, at });
    }
    picked.sort((a, b) => b.at - a.at);
    let n = 0;
    for (const { r, kind } of picked) {
      const id = String(r.id);
      const prev = this.rows.get(id);
      if (prev && prev.seenAt === latest) {
        prev.wideAt = now; // the change poll has it, newer
        prev.wideRound = round;
        continue;
      }
      if (n >= WIDE_MAX) continue;
      n++;
      const mc = typeof r.messageCount === 'number' ? r.messageCount : -1;
      const la = r.lastActivityAt || r.updatedAt || '';
      const e = prev || { digest: null, digestAt: 0, quiet: 0, moved: false, firstAt: now, movedAt: 0 };
      if (prev && (prev.mc !== mc || prev.la !== la)) {
        e.moved = true;
        e.quiet = 0;
        e.movedAt = now;
      }
      e.row = { ...r, deviceId: 'local' };
      e.kind = kind;
      e.mc = mc;
      e.la = la;
      e.wideAt = now;
      e.wideRound = round;
      this.rows.set(id, e);
    }
    for (const [id, e] of this.rows) if (e.wideAt && e.wideRound !== round && e.seenAt !== latest) this.rows.delete(id);
  }

  /** The setting got shorter: rows only the week's list had that are now past it go at once. */
  pruneWide(now) {
    for (const [id, e] of this.rows) {
      if (!this.wideOnly(e)) continue;
      const at = Date.parse(e.row.lastActivityAt || e.row.updatedAt || '') || 0;
      if (!(now - at <= this.standaloneKeepMs)) this.rows.delete(id);
    }
  }

  /**
   * When a session last showed a sign of life, as far as the session lists and digests tell (ms),
   * or 0 when nobody knows (it was not in its computer's latest list): a new message or a new
   * last-activity time since the list before; the last-activity time itself (a turn's start or
   * end: it does not move while a turn runs); the host's idle_minutes in a digest, its own or
   * `told` (ms, a project task's digest kept by the logic page). With no digest, nothing new since
   * it was first seen: quiet since then at least, and not taken as longer, which nobody knows.
   * For "perhaps stuck" (cues.js STUCK_AFTER_MS).
   */
  lastMotion(id, told = 0) {
    const e = this.rows.get(String(id));
    if (!e || e.seenAt !== this.polled.get(e.row.deviceId || 'local')) return 0;
    const d = e.digest;
    const own = d && !d.error && typeof d.idleMinutes === 'number' ? e.digestAt - d.idleMinutes * 60000 : 0;
    const host = Math.max(told || 0, own);
    return Math.max(e.movedAt || 0, Date.parse(e.la) || 0, host || e.firstAt || 0);
  }

  /** A buddy's latest sign of life over its conversations (its own and its chats), or 0. */
  companionMotion(companionId) {
    let at = 0;
    for (const [id, e] of this.rows) if (e.row.companion && e.row.companion.id === companionId) at = Math.max(at, this.lastMotion(id));
    return at;
  }

  /** Whether the latest session list reports this session (its key here) archived, hidden or deleted. */
  isGone(id) {
    const e = this.rows.get(String(id));
    return Boolean(e && e.kind === 'skip');
  }

  /** The keys of the sessions the latest session lists report archived, hidden or deleted. */
  goneIds() {
    const out = new Set();
    for (const [id, e] of this.rows) if (e.kind === 'skip') out.add(id);
    return out;
  }

  /**
   * Sessions that deserve a digest now, most useful first:
   *  0 changed since their last digest (kept until fetched)
   *  1 never digested yet (newest activity first) — a session may have been waiting for hours
   *  2 running, digest older than 20 s (a long tool call writes no rows)
   *  3 waiting / failed, digest older than 2 min; failed digests, retried after a minute
   *  4 never digested, from the week's list only (ingestWide): after everyone else, the latest
   *    first, with what is left of the round's budget (opening the office with a long setting does
   *    not read a pile of them at once)
   * `filter(id, entry)` narrows the set (local vs. another computer).
   */
  digestCandidates(budget, now, filter = null) {
    const want = [];
    for (const [id, e] of this.rows) {
      if (!DIGEST_KINDS.has(e.kind) || (filter && !filter(id, e))) continue;
      const d = e.digest;
      const age = now - (e.digestAt || 0);
      let prio = -1;
      if (e.moved) prio = 0;
      else if (!d) prio = this.wideOnly(e) ? 4 : 1;
      else if (d.error) prio = age >= 60000 ? 3 : -1;
      else if (RUNNING_PHASES.has(d.phase)) prio = age >= 20000 ? 2 : -1;
      else if (WAITING_PHASES.has(d.phase)) prio = age >= 120000 ? 3 : -1;
      if (prio < 0) continue;
      // A buddy's IM chats matter a little less than standalone work.
      want.push({ id, prio, side: e.kind === 'companionSide' ? 1 : 0, at: e.digestAt || 0, la: Date.parse(e.la) || 0 });
    }
    want.sort((a, b) => a.prio - b.prio || a.side - b.side || (a.prio === 1 || a.prio === 4 ? b.la - a.la : a.at - b.at));
    return want.slice(0, budget).map((w) => ({ id: w.id, digestId: w.id }));
  }

  setDigest(id, digest, now) {
    const e = this.rows.get(id);
    if (!e) return;
    const prevPhase = e.digest && e.digest.phase;
    e.digest = digest;
    e.digestAt = now;
    e.moved = false;
    const settled = digest && (digest.phase === 'finished' || digest.phase === 'idle');
    e.quiet = settled && prevPhase === digest.phase ? e.quiet + 1 : settled ? 1 : 0;
  }

  /**
   * Of `ids` (every task the office may draw, most important first), the ones whose origin is
   * still unknown and due for a lookup, at most `budget`. Every task is checked, the ones the
   * owner typed in too: a buddy may have started it. A known origin never changes (kept for good);
   * a failed lookup waits a while and is retried a few times.
   */
  originCandidates(ids, budget, now = Date.now()) {
    const out = [];
    const seen = new Set();
    for (const id of ids) {
      if (seen.has(id) || this.originKnown(id)) continue;
      seen.add(id);
      const fail = this.originFails.get(id);
      if (fail && now - fail.at < ORIGIN_RETRY_MS) continue;
      out.push(id);
      if (out.length >= budget) break;
    }
    return out;
  }

  /** Local conversations outside projects that may be drawn (a buddy may have started them). */
  originSessionIds() {
    const out = [];
    for (const [id, e] of this.rows) {
      if (!['dialogue', 'scheduled', 'unregistered'].includes(e.kind)) continue;
      if (e.row.deviceId && e.row.deviceId !== 'local') continue;
      const d = e.digest;
      const active = d && !d.error && ['running', 'provisioning', 'waiting-permission', 'waiting-answer', 'errored', 'usage-limit'].includes(d.phase);
      out.push({ id, active, at: Date.parse(e.la) || 0 });
    }
    return out;
  }

  /** A lookup that worked (a buddy's id, or null for "no buddy sent it"); kept for good. */
  setOrigin(id, companionId, now = Date.now(), keep = true) {
    this.origins.set(id, companionId || null);
    this.originFails.delete(id);
    if (keep) this.store.set(id, companionId || null, now);
  }

  /** A failed lookup is retried later (a few times), never stored as "nobody". */
  originFailed(id, now) {
    const f = this.originFails.get(id) || { n: 0, at: 0 };
    f.n++;
    f.at = now;
    this.originFails.set(id, f);
    if (f.n >= ORIGIN_MAX_TRIES) this.setOrigin(id, null, now, false); // stop asking this run only
  }

  /** Known already: looked up this run, or kept from an earlier one. */
  originKnown(id) {
    return this.origins.has(id) || this.store.get(id).known;
  }

  originOf(id) {
    if (this.origins.has(id)) return this.origins.get(id) || null;
    return this.store.get(id).companionId;
  }

  /** Canonical (main) conversation id per companion id. */
  companionMains() {
    const out = new Map();
    for (const [id, e] of this.rows) if (e.kind === 'companionMain') out.set(e.row.companion.id, id);
    return out;
  }

  /**
   * Items for the snapshot: only sessions worth a spot on the floor. At work, waiting for the owner
   * or failed: always. Finished or idle: until their area's keep (keepFor: the conversation area's
   * setting, else SESSION_KEEP_MS) after the last activity the session list reports, whenever the
   * office opened. model.js isVisibleSession holds them to the same, knowing where they sit.
   */
  visibleItems(now, deviceOnline = null) {
    const items = [];
    for (const [id, e] of this.rows) {
      if (!DIGEST_KINDS.has(e.kind)) continue;
      const d = e.digest;
      if (!d || d.error) continue;
      const phase = d.phase || 'idle';
      const r = e.row;
      const last = Date.parse(r.lastActivityAt || '') || 0;
      const active = ['running', 'provisioning', 'waiting-permission', 'waiting-answer', 'errored', 'usage-limit'].includes(phase);
      if (!active && !(now - last <= this.keepFor(e))) continue; // no last activity (0): long gone
      // From the week's list only: not before it is known who started it (a buddy's goes to its room,
      // where 6 hours apply), so it does not show in the conversation area and then vanish.
      if (this.wideOnly(e) && !this.originKnown(id)) continue;
      const remote = r.deviceId && r.deviceId !== 'local';
      items.push({
        id,
        sessionId: remote ? String(r.id).split('::').pop() : String(r.id),
        deviceId: remote ? r.deviceId : undefined,
        deviceName: remote ? r.deviceName : undefined,
        deviceOnline: remote && deviceOnline ? deviceOnline(r.deviceId) : undefined,
        title: typeof r.title === 'string' ? r.title.slice(0, 120) : '',
        agentKind: r.agentKind,
        kind: e.kind,
        role: e.kind === 'worker' ? 'worker' : undefined,
        parentId: e.kind === 'worker' ? r.parentSessionId : undefined,
        companionId: e.kind === 'companionSide' ? r.companion.id : this.originOf(id) || undefined,
        lastActivityAt: last,
        phase,
        startedAt: d.startedAt,
        quietSince: phase === 'running' || phase === 'provisioning' ? this.lastMotion(id) || undefined : undefined,
        interactions: d.interactions,
        replyText: phase === 'finished' ? d.replyText : undefined,
        errorText: d.errorText || undefined,
        usageLimit: d.usageLimit || undefined,
      });
    }
    return items;
  }
}

/** Origin of a session from its first user message (get_chat_history, roles:['user'], asc). */
export function originFromHistory(data) {
  const msgs = (data && data.messages) || [];
  const first = msgs[0];
  const origin = first && first.agentMeta && first.agentMeta.origin;
  return origin && typeof origin.senderBotId === 'string' && origin.senderBotId ? origin.senderBotId : null;
}

/**
 * Specialists (engine sub-agents) inferred from the parent's tool_use rows only (tool output is
 * never read): an `Agent` call opens one; rows carrying agentMeta.parentUuid keep it alive; the
 * parent issuing another tool call later means a foreground one has returned; background ones
 * (and ones whose opening call we never saw) fade after a quiet period.
 */
export class SpecialistTracker {
  constructor() {
    this.parents = new Map(); // parent session id → { from, calls: Map, closed: Set, lastTool }
  }
  cursor(parentId) {
    const p = this.parents.get(parentId);
    return p ? p.from : null;
  }
  ingest(parentId, data, now) {
    let p = this.parents.get(parentId);
    if (!p) {
      p = { from: null, calls: new Map(), closed: new Set() };
      this.parents.set(parentId, p);
    }
    const msgs = ((data && data.messages) || []).slice().sort((a, b) => (Date.parse(a.createdAt) || 0) - (Date.parse(b.createdAt) || 0));
    for (const m of msgs) {
      if (m.role !== 'tool_use') continue;
      const at = Date.parse(m.createdAt) || now;
      if (!p.from || at > Date.parse(p.from)) p.from = m.createdAt;
      const c = m.content || {};
      const meta = m.agentMeta || {};
      if (!meta.parentUuid) {
        // The parent acting again: foreground calls from an earlier message have returned.
        for (const call of p.calls.values()) if (!call.background && !call.unknown && at - call.startedAt > SPECIALIST_BATCH_MS) call.done = true;
        if (c.toolName && (!p.lastTool || at >= p.lastTool.at)) p.lastTool = { name: String(c.toolName), at };
        if ((c.toolName === 'Agent' || c.toolName === 'Task') && m.toolUseId && !p.calls.has(m.toolUseId) && !p.closed.has(m.toolUseId)) {
          const input = c.input || {};
          p.calls.set(m.toolUseId, {
            id: m.toolUseId,
            title: typeof input.description === 'string' ? input.description.slice(0, 60) : '',
            type: typeof input.subagent_type === 'string' ? input.subagent_type.slice(0, 40) : '',
            background: input.run_in_background === true,
            unknown: false,
            startedAt: at,
            lastAt: at,
            done: false,
            lastTool: '',
          });
        }
      } else if (!p.closed.has(meta.parentUuid)) {
        let call = p.calls.get(meta.parentUuid);
        if (!call) {
          // Its opening call is older than what we read: keep it while it is writing rows.
          call = { id: meta.parentUuid, title: '', type: '', background: false, unknown: true, startedAt: at, lastAt: at, done: false, lastTool: '' };
          p.calls.set(meta.parentUuid, call);
        }
        call.lastAt = Math.max(call.lastAt, at);
        if (c.toolName) call.lastTool = String(c.toolName);
      }
    }
    for (const [id, call] of p.calls) {
      if (call.done || now - call.lastAt > SPECIALIST_MAX_AGE_MS) {
        p.calls.delete(id);
        p.closed.add(id);
      }
    }
    if (p.closed.size > 300) p.closed = new Set([...p.closed].slice(-150));
  }
  /** Active specialists for a parent. */
  active(parentId, now) {
    const p = this.parents.get(parentId);
    if (!p) return [];
    return [...p.calls.values()].filter((c) => {
      if (c.done || now - c.startedAt > SPECIALIST_MAX_AGE_MS) return false;
      const quiet = now - c.lastAt;
      if (c.background || c.unknown) return quiet < SPECIALIST_QUIET_MS;
      return quiet < SPECIALIST_FG_QUIET_MS; // a long command inside it writes no rows for a while
    });
  }
  /** The parent's latest tool call, if it happened within `withinMs`. */
  parentTool(parentId, now, withinMs = 90000) {
    const p = this.parents.get(parentId);
    if (!p || !p.lastTool || now - p.lastTool.at > withinMs) return null;
    return p.lastTool.name;
  }
  forget(parentId) {
    this.parents.delete(parentId);
  }
  parentsTracked() {
    return [...this.parents.keys()];
  }
}

/** Map an engine tool name to a public working-phase category for specialists. */
export function phaseForTool(name) {
  const n = String(name || '').toLowerCase();
  if (!n) return 'processing';
  if (/^(read|view|cat|notebookread)/.test(n)) return 'reading-file';
  if (/^(write|edit|multiedit|notebookedit|apply_patch)/.test(n)) return 'saving-file';
  if (/^(grep|glob|search|find)/.test(n)) return 'searching-files';
  if (/(webfetch|websearch|fetch|browser)/.test(n)) return 'reading-web';
  if (n === 'agent' || n === 'task') return 'checking';
  if (/^bash/.test(n)) return 'processing';
  return 'processing';
}
