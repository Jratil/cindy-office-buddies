// Sessions the observe API cannot see, from the history host tools. list_sessions has no live status, so we watch cheap
// signs of motion (messageCount, lastActivityAt) and spend digests only on sessions that moved. Also: project roots from
// working folders, who sent a task, and specialists (sub-agents) inferred from a parent's tool calls.

import { MODEL_DEFAULTS, STANDALONE_KEEP, STANDALONE_KEEP_DEFAULT } from '../office/model.js';
import { OriginStore, originKey } from './origins.js';
import { projectRootOf } from './folders.js';
import { messageSender } from './handed.js';

const SESSION_WINDOW_MS = 48 * 3600 * 1000;
/** A conversation not at work stays on the floor this long after its last activity, like a project task's person. */
export const SESSION_KEEP_MS = MODEL_DEFAULTS.recentIdleMs;
/** The kinds that sit in the conversation area: they stay as long as the owner's setting says (office/model.js STANDALONE_KEEP). */
export const STANDALONE_KINDS = Object.freeze(['dialogue', 'scheduled', 'unregistered']);
/** At most so many conversations that only the week's list has, the latest first: no digest for every old one. */
const WIDE_MAX = 60;
/** Such a row stays this long without being listed again (the week's list comes every 5 minutes). */
const WIDE_STALE_MS = 15 * 60000;
const SPECIALIST_QUIET_MS = 90 * 1000;
const SPECIALIST_FG_QUIET_MS = 10 * 60 * 1000;
const SPECIALIST_MAX_AGE_MS = 45 * 60 * 1000;
const SPECIALIST_BATCH_MS = 3000; // tool calls issued together in one assistant message
const RUNNING_PHASES = new Set(['running', 'provisioning']);
const WAITING_PHASES = new Set(['waiting-permission', 'waiting-answer', 'errored', 'usage-limit']);
/** At work, waiting for the owner, or failed. */
const goingOn = (phase) => RUNNING_PHASES.has(phase) || WAITING_PHASES.has(phase);
const DIGEST_KINDS = new Set(['dialogue', 'scheduled', 'companionSide', 'unregistered', 'worker', 'orca']);
const ORIGIN_RETRY_MS = 5 * 60 * 1000;
const ORIGIN_MAX_TRIES = 3;
/** Lookups remembered in one run, each list: a logic page lives as long as Cindy does. The oldest go first. */
export const ORIGINS_KEPT = 5000;

/**
 * list_sessions arguments for the change poll. Deleted rows are asked for too: they come back marked and leave the office at
 * once, while a row simply missing from the list would stay on the floor up to 10 minutes.
 */
export function sessionsQuery(now, device = 'local', limit = 60) {
  return { device, time_field: 'activity', order: 'desc', from: new Date(now - SESSION_WINDOW_MS).toISOString(), limit, include_deleted: true };
}

/** Whether something of a session list is this computer's. */
export const isLocal = (s) => !s.deviceId || s.deviceId === 'local';

/** Which of a buddy's conversations a row is: 'main' (its own with the owner), 'group' (in a group chat) or 'side' (any other); '' when it is no buddy's or is a collab session. */
export function chatOf(s) {
  if (!s || !s.companion || typeof s.companion.id !== 'string' || !s.companion.id) return '';
  if (s.companion.role === 'collab') return '';
  return s.companion.role === 'canonical' ? 'main' : s.companion.role === 'group' ? 'group' : 'side';
}

/** What a session is in one of Cindy's teams (Orca): 'lead', 'worker', or '' for none. A buddy's own conversation in a team leads it unless it says otherwise. */
export function teamRole(s) {
  if (s?.orcaRole === 'lead' || s?.orcaRole === 'worker') return s.orcaRole;
  return s?.companion?.role === 'collab' ? 'lead' : '';
}

/** A session one of Cindy's teams works in: not the lead's. */
const teamWorker = (s) => Boolean(s.orcaRole && s.orcaRole !== 'lead' && s.orcaRole !== 'main');

/** What a team's worker is called in the office. Cindy's title is 「Worker · <role> · <label>」, without the label when both are the same: the role, else the label. */
export function workerName(title) {
  const [first, ...rest] = title.split(/\s·\s/);
  return (first.trim() === 'Worker' && rest.map((x) => x.trim()).find(Boolean)) || title;
}

/** Archived, hidden or deleted in Cindy: never drawn, whichever list it comes from. */
export function sessionGone(s) {
  return Boolean(s && (s.hiddenAt || (s.status && s.status !== 'active')));
}

/**
 * Project roots from session rows (verified later with projectTasks): only sessions still shown in Cindy count. `first`: when
 * the earliest of the rows there was opened, archived ones too, 0 when none says (office/newcomers.js: is the project new?).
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

/** The rows of a list_sessions result, flat or grouped by computer. A flat one for another computer is tagged with it. */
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
 *  orca          a worker in one of Cindy's teams, or a conversation a buddy has for one (teamRole): they sit with their lead in an area of
 *                their own. Any other lead is the conversation or task it was, and only sits with them; a buddy who leads a team from
 *                their main conversation is still that buddy
 *  worker        somebody with any other role in a team: on a stool by the lead, which the first message names where the list does not
 *                (host/senders.js)
 *  dialogue      standalone conversation
 *  scheduled     conversation opened by an automation
 *  unregistered  task in a directory that is not a registered project
 */
export function classifySession(s, ctx) {
  if (!s || sessionGone(s)) return 'skip';
  if (chatOf(s) !== 'main' && (teamRole(s) === 'worker' || (teamRole(s) && s.companion?.id))) return 'orca';
  if (teamWorker(s) && (s.parentSessionId || !chatOf(s))) return 'worker';
  if (chatOf(s)) return chatOf(s) === 'main' ? 'companionMain' : 'companionSide';
  const remote = !isLocal(s);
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

/** What a schedule, a buddy's routine or a lesson opened: nobody goes on with it, and once it is over the office lets it go soon (office/model.js ephemeralKeepMs). */
const shortLived = ({ kind, row }) => kind === 'scheduled' || row.source === 'learn' || row.companion?.role === 'routine';

/** Digest → session fields. What was said stays short and in memory. */
export function digestToSession(d, now) {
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

/** `map` with one more entry, the newest, and no more than ORIGINS_KEPT of them. */
function keepNewest(map, key, value) {
  map.delete(key);
  map.set(key, value);
  if (map.size > ORIGINS_KEPT) map.delete(map.keys().next().value);
}

/** Keeps per-session motion state between polls and decides where digests are spent. */
export class SessionTracker {
  constructor() {
    this.rows = new Map(); // id → { row, kind, alone, mc, la, moved, digest, digestAt, quiet, firstAt, movedAt }
    this.origins = new Map(); // task/session id → companion id | null (looked up this run)
    this.senders = new Map(); // …and → the key of the conversation it was sent from, '' for none (host/origins.js originKey)
    this.groups = new Map(); // …and → the group chat Cindy names with its first message, { key, name }: this run only
    this.originFails = new Map(); // id → { n, at }
    this.unsaid = new Map(); // id → { mark, at }: its history was empty then (moveOf), so it could not say who sent it
    this.store = new OriginStore(); // answers kept in the plugin's /kv (see host/origins.js)
    this.polled = new Map(); // computer ('local' or a device id) → when its latest session list came
    // The conversation area's keep, as the owner set it.
    this.standaloneKeepMs = STANDALONE_KEEP[STANDALONE_KEEP_DEFAULT];
  }

  /** A row that only the week's list has, not its computer's latest change poll (ingestWide). */
  wideOnly(e) {
    return Boolean(e && e.wideAt && e.seenAt !== this.polled.get(e.row.deviceId || 'local'));
  }

  /** How long a session not at work stays after its last activity: its area's keep. */
  keepFor(e) {
    return isLocal(e.row) && STANDALONE_KINDS.includes(e.kind) ? Math.max(SESSION_KEEP_MS, this.standaloneKeepMs) : SESSION_KEEP_MS;
  }

  ingest(rows, ctx, now) {
    const seen = new Set();
    for (const r of rows) {
      if (!r || !r.id) continue;
      const id = !isLocal(r) && !String(r.id).includes('::') ? `${r.deviceId}::${r.id}` : String(r.id);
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
      // What a team's worker is when its lead is not in the office.
      e.alone = kind === 'worker' ? classifySession({ ...r, orcaRole: '' }, ctx) : '';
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
   * The conversation area's sessions from the week's list that the change poll does not reach, WIDE_MAX of them at most: none of the
   * short-lived ones, which have left by then and would only take the places of conversations. Those of an earlier week's list that this
   * one no longer has go. `ctx` as for classifySession.
   */
  ingestWide(rows, ctx, now) {
    const latest = this.polled.get('local');
    const round = (this.wideRound = (this.wideRound || 0) + 1); // which week's list a row was last in
    const picked = [];
    for (const r of rows || []) {
      if (!r || !r.id || !isLocal(r)) continue;
      const at = Date.parse(r.lastActivityAt || r.updatedAt || '') || 0;
      if (!(now - at <= this.standaloneKeepMs)) continue;
      const kind = classifySession(r, ctx);
      if (STANDALONE_KINDS.includes(kind) && !shortLived({ kind, row: r })) picked.push({ r, kind, at });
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
   * When a session last showed a sign of life (ms), 0 when it was not in its computer's latest list: a new message, the
   * last-activity time (which does not move while a turn runs), or a digest's idle_minutes, its own or `told` (ms). With no digest
   * and nothing new: quiet since it was first seen, and not taken as longer, which nobody knows.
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
   * Sessions that deserve a digest now, most useful first (`filter(id, entry)` narrows the set):
   *  0 changed since their last digest (kept until fetched)
   *  1 never digested yet, newest activity first: one may have been waiting for hours
   *  2 running, digest older than 20 s (a long tool call writes no rows)
   *  3 waiting or failed, digest older than 2 min; failed digests, retried after a minute
   *  4 never digested, from the week's list only: with what is left of the round's budget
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
    return want.slice(0, budget);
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

  /** What the list says of a session changes with whatever is said in it; '' when it is in none. */
  moveOf(id) {
    const e = this.rows.get(id);
    return e ? `${e.mc} ${e.la}` : '';
  }

  /** Nothing had been said in it when it was last looked at: the list counts no message, or its history was empty. */
  wasEmpty(id) {
    const e = this.rows.get(id);
    return Boolean(e && e.mc === 0) || this.unsaid.has(id);
  }

  /** …and nothing since, so that it cannot name who sent it yet: no message counted, or it has not moved. */
  stillEmpty(id, now) {
    const e = this.rows.get(id);
    if (e && e.mc === 0) return true;
    const u = this.unsaid.get(id);
    return Boolean(u) && u.mark === this.moveOf(id) && (Boolean(e) || now - u.at < ORIGIN_RETRY_MS);
  }

  /**
   * Of `ids` (most important first), those whose origin is still unknown and due for a lookup: also what the owner typed in. With
   * what is left of the budget those an earlier version kept without the conversation they were sent from.
   */
  originCandidates(ids, budget, now) {
    const out = [];
    const again = [];
    const seen = new Set();
    for (const id of ids) {
      const known = this.originKnown(id);
      if (seen.has(id) || (known && !this.originOld(id))) continue;
      seen.add(id);
      if (this.stillEmpty(id, now)) continue;
      const fail = this.originFails.get(id);
      if (fail && now - fail.at < ORIGIN_RETRY_MS) continue;
      if (!known) out.push(id);
      else if (again.length < budget) again.push(id);
      if (out.length >= budget) break;
    }
    return out.concat(again).slice(0, budget);
  }

  /**
   * Conversations outside projects that may be drawn (a buddy may have started them), this computer's or the `remote` ones, and the
   * workers of teams that do not name their lead (`worker`). One that sits by its lead is `first`: it is not drawn before that is known.
   */
  originSessionIds(remote = false) {
    const out = [];
    for (const [id, e] of this.rows) {
      const first = e.kind === 'worker' && !e.row.parentSessionId;
      const worker = e.kind === 'orca' && !e.row.companion?.id && !e.row.parentSessionId;
      if (!(first || worker || STANDALONE_KINDS.includes(e.kind)) || isLocal(e.row) === remote) continue;
      const d = e.digest;
      const active = d && !d.error && goingOn(d.phase);
      out.push({ id, first, worker, active, at: Date.parse(e.la) || 0 });
    }
    return out;
  }

  /**
   * A lookup that worked: the buddy's id, or null for "no buddy sent it", the conversation it was sent from ('' for none, its
   * id with the computer's as the rows have it) and the group chat Cindy named with it. Kept for good, but for one that only
   * the group's name says anything of: no name is kept, so that is looked up again in the next run.
   */
  setOrigin(id, companionId, now = Date.now(), keep = true, from = '', group = null) {
    keepNewest(this.origins, id, companionId || null);
    keepNewest(this.senders, id, from ? originKey(from) : '');
    if (group) keepNewest(this.groups, id, group);
    this.originFails.delete(id);
    this.unsaid.delete(id);
    if (keep && !(group && !companionId)) this.store.set(id, companionId || null, now, from);
  }

  /** A failed lookup is retried later (a few times), never stored as "nobody". */
  originFailed(id, now) {
    const f = this.originFails.get(id) || { n: 0, at: 0 };
    f.n++;
    f.at = now;
    keepNewest(this.originFails, id, f);
    if (f.n >= ORIGIN_MAX_TRIES) this.setOrigin(id, this.originOf(id), now, false); // stop asking this run only
  }

  /** Its history was empty: no answer, and no failure either. It is asked about again once something is said in it. */
  originUnsaid(id, now) {
    keepNewest(this.unsaid, id, { mark: this.moveOf(id), at: now });
  }

  /**
   * Known already: looked up this run, or kept from an earlier one. A team's worker has a lead, so that nobody sent it is only
   * taken from its first message, read in this run: kept, it may be from before anything was said there.
   */
  originKnown(id) {
    if (this.origins.has(id)) return true;
    const e = this.rows.get(id);
    const { known, companionId } = this.store.get(id);
    return known && !(e && (e.kind === 'worker' || teamRole(e.row) === 'worker') && !companionId && !this.store.sender(id).key);
  }

  /** Not known, and asking has not helped so far: nothing said there yet, or the lookup failed. */
  originOpen(id) {
    return !this.originKnown(id) && (this.wasEmpty(id) || this.originFails.has(id));
  }

  originOf(id) {
    if (this.origins.has(id)) return this.origins.get(id) || null;
    return this.store.get(id).companionId;
  }

  /** Whether an earlier version kept who sent it, but not from which conversation. */
  originOld(id) {
    return !this.origins.has(id) && this.store.sender(id).old;
  }

  /** The key of the conversation something was sent from, '' for none or not known. */
  senderKey(id) {
    return this.senders.has(id) ? this.senders.get(id) : this.store.sender(id).key;
  }

  /** Canonical (main) conversation id per companion id. */
  companionMains() {
    const out = new Map();
    for (const [id, e] of this.rows) if (e.kind === 'companionMain') out.set(e.row.companion.id, id);
    return out;
  }

  /** This computer's chats of buddies that are at work now: [{ id, companionId, title, chat }] (chatOf). */
  chatsAtWork() {
    const out = [];
    for (const [id, e] of this.rows) {
      if (e.kind !== 'companionSide' || !isLocal(e.row) || !e.digest || e.digest.error || !RUNNING_PHASES.has(e.digest.phase)) continue;
      out.push({ id, companionId: e.row.companion.id, title: typeof e.row.title === 'string' ? e.row.title.slice(0, 120) : '', chat: chatOf(e.row) });
    }
    return out;
  }

  /**
   * The sessions worth a spot on the floor: at work, waiting or failed always, others until their keep after the last activity.
   * `senders` (host/senders.js) says which conversation each was sent from, and where a team's worker belongs.
   */
  visibleItems(now, deviceOnline = null, senders = null) {
    const items = [];
    for (const [id, e] of this.rows) {
      if (!DIGEST_KINDS.has(e.kind)) continue;
      const d = e.digest;
      if (!d || d.error) continue;
      const phase = d.phase || 'idle';
      const r = e.row;
      const last = Date.parse(r.lastActivityAt || '') || 0;
      if (!goingOn(phase) && !(now - last <= this.keepFor(e))) continue; // no last activity (0): long gone
      // Not before it is known who started it: a buddy's has their tag from the first. One nothing was said in is nobody's so far.
      if (this.wideOnly(e) && !this.originKnown(id) && !this.wasEmpty(id)) continue;
      const remote = !isLocal(r);
      const role = teamRole(r);
      let place = null;
      if (e.kind === 'worker') place = senders ? senders.workerPlace(id, e) : { role: 'worker', parentId: r.parentSessionId };
      else if (role === 'worker') {
        // Cindy opens no worker by its id, but the conversation of whoever leads them (office/model.js), once that is known.
        const { parentId, parentCompanionId } = senders?.workerPlace(id, e) || {};
        place = { parentId, parentCompanionId };
      } else if (e.kind !== 'companionSide' && senders) {
        // One on another computer stays there whoever sent it: the buddy is only named with it. So is whoever gave a
        // conversation more work: it keeps its seat.
        const sent = senders.of(id) || (remote && this.originOf(id) ? { companionId: this.originOf(id) } : null);
        if (sent) place = { sender: sent };
      }
      if (place === undefined) continue;
      items.push({
        id,
        sessionId: remote ? String(r.id).split('::').pop() : String(r.id),
        deviceId: remote ? r.deviceId : undefined,
        deviceName: remote ? r.deviceName : undefined,
        deviceOnline: remote && deviceOnline ? deviceOnline(r.deviceId) : undefined,
        title: typeof r.title === 'string' ? (e.kind === 'worker' || role === 'worker' ? workerName(r.title) : r.title).slice(0, 120) : '',
        agentKind: r.agentKind,
        kind: e.kind,
        ...(shortLived(e) ? { ephemeral: true } : {}),
        ...place,
        ...(role ? { orcaRole: role } : {}),
        companionId: e.kind === 'companionSide' ? r.companion.id : (e.kind === 'orca' && r.companion?.id) ? r.companion.id : (!remote && e.kind !== 'worker' && this.originOf(id)) || undefined,
        // A buddy's conversation in a group chat goes with the group (requirements/groups.js): which that is, once it is known.
        groupLane: e.kind === 'companionSide' && chatOf(r) === 'group' ? true : undefined,
        group: (e.kind === 'companionSide' && senders && senders.roomOf(id)) || undefined,
        ...(senders && e.kind === 'companionSide' && chatOf(r) === 'group' && senders.roomPending?.(id) ? { groupPending: true } : {}),
        lastActivityAt: last,
        phase,
        startedAt: d.startedAt,
        quietSince: RUNNING_PHASES.has(phase) ? this.lastMotion(id) || undefined : undefined,
        interactions: d.interactions,
        replyText: phase === 'finished' ? d.replyText : undefined,
        errorText: d.errorText || undefined,
        usageLimit: d.usageLimit || undefined,
      });
    }
    return items;
  }
}

/** Who started a session, from its first user message (get_chat_history, roles:['user'], asc): host/handed.js messageSender. null for an empty history. */
export function originFromHistory(data) {
  const [first] = (data && data.messages) || [];
  return first ? messageSender(first) : null;
}

/**
 * Specialists (engine sub-agents) inferred from the parent's tool calls: an `Agent` call opens one, rows carrying
 * agentMeta.parentUuid keep it alive, and another call of the parent later means a foreground one has returned. Background
 * ones, and those whose opening call we never saw, fade when they are quiet.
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
  /** The parent's latest tool call, when it was just now. */
  parentTool(parentId, now) {
    const p = this.parents.get(parentId);
    if (!p || !p.lastTool || now - p.lastTool.at > 90000) return null;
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
  return 'processing';
}
