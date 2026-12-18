// Snapshot → office model. A snapshot is what the logic page (or the demo generator) sends:
// raw host fields with light pre-processing. The model groups characters into teams (companion
// rooms, project teams, conversations, other computers), normalizes status, and counts the
// headline numbers for the status bar.

import { hashStr, firstLine, truncateText, baseName } from './util.js';
import { blockKey } from './arrange.js';
import { requestList } from './answers.js';
import { timeOf } from './newcomers.js';
import { statsPart, deskFacts } from './history.js';

/** A buddy's name is cut to this many characters (titles are cut to 120). */
export const NAME_MAX = 60;

export const STATUSES = ['awaiting', 'error', 'running', 'done', 'idle', 'offline'];

/** Lower = more urgent. Used for sorting and for picking which desks survive a cap. */
export const STATUS_PRIORITY = { awaiting: 0, error: 1, running: 2, done: 3, idle: 4, offline: 5 };

const HOUR_MS = 3600 * 1000;

/**
 * How long a finished or idle conversation in the conversation area stays after its last activity:
 * the choices of the setting under More, kept in /kv as `keepStandalone`. Only that area: buddies'
 * conversations, other computers' and projects' keep their own rules.
 */
export const STANDALONE_KEEP = Object.freeze({ '1h': HOUR_MS, '12h': 12 * HOUR_MS, '24h': 24 * HOUR_MS, '7d': 7 * 24 * HOUR_MS });
export const STANDALONE_KEEP_IDS = Object.freeze(Object.keys(STANDALONE_KEEP));
export const STANDALONE_KEEP_DEFAULT = '12h';

/** A saved choice when it is one of them, else null (which means the default). */
export function standaloneKeepId(v) {
  return typeof v === 'string' && STANDALONE_KEEP_IDS.includes(v) ? v : null;
}

/** The choice in ms; an unknown or missing one is the default, 12 hours. */
export function standaloneKeepMs(v) {
  return STANDALONE_KEEP[standaloneKeepId(v) || STANDALONE_KEEP_DEFAULT];
}

/**
 * Where the conversation area's row goes on the floor, across the whole project area: below every
 * project area or above them. The choices of the setting under More, kept in /kv as `standaloneAt`;
 * the floor plan reads it as buildLayout's opts.standaloneAt (layout.js), where anything but 'above'
 * is below.
 */
export const STANDALONE_AT_IDS = Object.freeze(['below', 'above']);
export const STANDALONE_AT_DEFAULT = 'below';

/** A saved place when it is one of them, else null (which means the default, below). */
export function standaloneAtId(v) {
  return typeof v === 'string' && STANDALONE_AT_IDS.includes(v) ? v : null;
}

export const MODEL_DEFAULTS = {
  recentIdleMs: 6 * 3600 * 1000, // after this long without activity a task's person goes home (a conversation's too: isVisibleSession)
  standaloneKeepMs: STANDALONE_KEEP[STANDALONE_KEEP_DEFAULT], // the conversation area's, as the owner set it (STANDALONE_KEEP)
  recentDoneMs: 24 * 3600 * 1000, // "hide quiet projects": finished tasks older than this stay off the floor
  recentProjectMs: 7 * 24 * 3600 * 1000, // projects keep their (empty) desks for tasks active this recently
  maxDesksPerTeam: 12,
  hideQuiet: false, // the old behaviour: no empty desks, projects without visible tasks are hidden
};

const SESSION_PHASE_TO_STATUS = {
  provisioning: 'running',
  running: 'running',
  'waiting-permission': 'awaiting',
  'waiting-answer': 'awaiting',
  errored: 'error',
  'usage-limit': 'error',
  finished: 'done',
  idle: 'idle',
};

/** A buddy's own workspace is registered as a project: `<data>/bots/<companionId>/workspace`. */
export function companionOfWorkspace(path) {
  const m = typeof path === 'string' && path.match(/[\\/]bots[\\/]([^\\/]+)[\\/]workspace[\\/]?$/);
  return m ? m[1] : null;
}

/**
 * When someone at work last showed a sign of life (ms, from the logic page: sessions.js lastMotion),
 * or 0 when not known: anything but a plain positive number is not known.
 */
function signOfLife(v) {
  return typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0;
}

/** A conversation's summary (summaries.js, by way of the logic page): { text, made (ms) }, or null for none. */
function recapFact(v) {
  return v && typeof v === 'object' && typeof v.text === 'string' && v.text ? { text: v.text, made: signOfLife(v.made), at: signOfLife(v.at), count: Number.isSafeInteger(v.count) && v.count > 0 ? v.count : 0 } : null;
}

/** Companion status → visual status + unread flag. */
export function normalizeCompanionStatus(c) {
  const raw = c && c.status;
  const offline = raw === 'offline' || (c && c.home && c.home.online === false);
  if (offline) return { status: 'offline', unread: false };
  const unread = c.unread === true || raw === 'unread';
  switch (raw) {
    case 'awaiting':
    case 'error':
    case 'running':
      return { status: raw, unread };
    case 'done':
    case 'unread':
      return { status: 'done', unread };
    case 'idle':
      return unread ? { status: 'done', unread: true } : { status: 'idle', unread: false };
    default:
      return { status: 'idle', unread };
  }
}

export function normalizeTaskStatus(s) {
  return ['running', 'awaiting', 'error', 'done', 'idle'].includes(s) ? s : 'idle';
}

export function sessionStatus(item) {
  if (item.status && STATUS_PRIORITY[item.status] != null) return item.status;
  if (item.phase && SESSION_PHASE_TO_STATUS[item.phase]) return SESSION_PHASE_TO_STATUS[item.phase];
  return 'idle';
}

/** A buddy's picture, only as an inline data: image (never an address the page would fetch). */
export function safeAvatar(a) {
  if (!a || typeof a !== 'object') return null;
  const src = typeof a.src === 'string' && /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(a.src) && a.src.length < 300000 ? a.src : null;
  const fallback = typeof a.fallback === 'string' ? Array.from(a.fallback)[0] || '' : '';
  return src || fallback ? { src, fallback } : null;
}

function replyInfo(reply) {
  if (!reply || typeof reply.text !== 'string') return null;
  return {
    firstLine: firstLine(reply.text, 80),
    text: truncateText(reply.text, 600),
    createdAt: reply.createdAt || 0,
    truncated: Boolean(reply.truncated),
  };
}

function isVisibleTask(e, now, opts) {
  if (e.archived) return false;
  if (e.status === 'awaiting' || e.status === 'error' || e.status === 'running') return true;
  const age = now - (e.lastActivityAt || 0);
  if (e.status === 'done') return age <= opts.recentDoneMs;
  return age <= opts.recentIdleMs;
}

/**
 * Someone the session list brings in (a standalone conversation, one a buddy started, another
 * computer's): at work, waiting or failed, always; otherwise, finished or idle, until `keepMs` after
 * the last activity, and then gone without an empty desk. `keepMs`: in the conversation area, the
 * owner's setting (opts.standaloneKeepMs, 12 hours unless set); anywhere else 6 hours, like a
 * project task's person (sessions.js SESSION_KEEP_MS is the same).
 */
function isVisibleSession(e, now, keepMs) {
  if (e.archived) return false;
  if (e.status === 'awaiting' || e.status === 'error' || e.status === 'running') return true;
  return now - (e.lastActivityAt || 0) <= keepMs;
}

/**
 * Project tasks, default view: 'active' (someone is there: working, waiting, or idle / done for
 * under 6 hours), 'quiet' (no activity for longer, but within 7 days: the desk stays, empty) or
 * null (archived or older: off the floor).
 */
function projectTaskPresence(e, now, opts) {
  if (e.archived) return null;
  if (e.status === 'awaiting' || e.status === 'error' || e.status === 'running') return 'active';
  const age = now - (e.lastActivityAt || 0);
  if (age <= opts.recentIdleMs) return 'active';
  return age <= opts.recentProjectMs ? 'quiet' : null;
}

function byUrgency(a, b) {
  const pa = STATUS_PRIORITY[a.status] ?? 9;
  const pb = STATUS_PRIORITY[b.status] ?? 9;
  if (pa !== pb) return pa - pb;
  return (b.lastActivityAt || 0) - (a.lastActivityAt || 0);
}

/**
 * Build the model. Returns { teams, entities (Map), counts, hiddenTeams, staleTeams, problems, stats }
 * (stats: the snapshot's counts over Cindy's history, history.js statsPart, or null; a buddy's or
 * project's team carries what its desk has earned as `desk`, history.js deskFacts).
 * Quiet project tasks are entities with `quiet: true`: they get a desk but no person.
 * Team kinds: 'companion' | 'project' | 'standalone' | 'remote'.
 */
export function buildModel(snapshot, options = {}) {
  const opts = { ...MODEL_DEFAULTS, ...options };
  const now = options.now || (snapshot && snapshot.observedAt) || Date.now();
  const entities = new Map();
  const teams = [];
  const teamById = new Map();
  const problems = [];
  const snap = snapshot || {};

  const addTeam = (team) => {
    if (teamById.has(team.id)) return teamById.get(team.id);
    const t = { members: [], overflow: 0, ...team };
    teams.push(t);
    teamById.set(t.id, t);
    return t;
  };

  // 1. Companions: one room each, in host order.
  const comp = snap.companions || {};
  if (comp.state && comp.state !== 'ok') problems.push({ source: 'companions', state: comp.state, message: comp.message });
  for (const c of comp.items || []) {
    if (!c || !c.id) continue;
    const { status, unread } = normalizeCompanionStatus(c);
    const act = c.activity || {};
    const teamId = `companion:${c.id}`;
    // Names are cut like titles: the canvas measures them several times a frame.
    const name = truncateText(c.name || '?', NAME_MAX);
    addTeam({ id: teamId, kind: 'companion', title: name, companionId: c.id, seed: hashStr(c.id) });
    const e = {
      id: `companion:${c.id}`,
      kind: 'companion',
      teamId,
      name,
      title: name,
      description: c.description || '',
      status,
      unread,
      phase: status === 'running' ? act.workingPhase || null : null,
      // The host's one-line summary: what they are doing, or why they stopped.
      summary: status === 'error' ? '' : typeof act.summary === 'string' ? act.summary : '',
      errorText: status === 'error' && typeof act.summary === 'string' ? act.summary : '',
      startedAt: act.startedAt || 0,
      lastActivityAt: act.lastActivityAt || c.lastReplyAt || 0,
      quietSince: status === 'running' ? signOfLife(c.quietSince) : 0, // perhaps stuck (cues.js)
      interactions: Array.isArray(c.interactions) ? c.interactions.slice(0, 8) : [],
      // The same requests as Cindy lists them (with what each asks, when read), for answering them
      // from the side panel (answers.js); `interactions` above may be an IM chat's instead.
      requests: requestList(c.interactions),
      sideChats: [],
      reply: replyInfo(c.reply),
      device: c.home ? { name: c.home.deviceName || '', isSelf: c.home.isSelf !== false, online: c.home.online !== false } : null,
      avatar: safeAvatar(c.avatar),
      open: { kind: 'companion', companionId: c.id },
      seed: hashStr(c.id),
      parentId: null,
      // When they came (newcomers.js), as their desk counts it (history.js deskFacts, below): the
      // time in their id, else their first conversation; null while that is not known.
      since: null,
    };
    entities.set(e.id, e);
    teamById.get(teamId).members.push(e.id);
  }

  // 2. Project teams from observe.projectTasks.
  const proj = snap.projects || {};
  if (proj.state && proj.state !== 'ok') problems.push({ source: 'projects', state: proj.state, message: proj.message });
  let hiddenTeams = 0; // projects hidden by "hide quiet projects"
  let staleTeams = 0; // projects with nothing in the last 7 days (default view)
  const projectTeams = [];
  for (let p of proj.items || []) {
    if (!p || !p.path) continue;
    if (p.state && p.state !== 'ok') problems.push({ source: 'project', path: p.path, state: p.state, message: p.message });
    const ownerId = companionOfWorkspace(p.path);
    const ownerRoom = ownerId ? teamById.get(`companion:${ownerId}`) || null : null;
    const visible = [];
    const quiet = [];
    let ownTasks = 0; // tasks that would sit in this project's own team (not in a buddy's room)
    let present = false; // ...and at least one of them has been active in the last 7 days
    for (const t of p.tasks || []) {
      if (!t || !t.id) continue;
      const status = normalizeTaskStatus(t.status);
      const d = t.detail || {};
      const e = {
        id: `task:${t.id}`,
        kind: 'task',
        teamId: `project:${p.path}`,
        projectName: p.name || baseName(p.path),
        name: t.title || '',
        title: t.title || '',
        status,
        unread: false,
        phase: status === 'running' ? t.workingPhase || null : null,
        phaseInferred: Boolean(t.workingPhase),
        summary: '',
        recap: recapFact(t.recap),
        startedAt: d.startedAt || 0,
        lastActivityAt: t.lastActivityAt || 0,
        quietSince: status === 'running' ? signOfLife(t.quietSince) : 0,
        archived: Boolean(t.archived),
        agentKind: t.agentKind || '',
        interactions: status === 'awaiting' && (d.question || d.waitingKind) ? [{ ref: null, kind: d.waitingKind || 'question', title: d.question || null }] : [],
        errorText: status === 'error' ? (d.usageLimit ? '' : d.errorText || '') : '',
        usageLimit: status === 'error' && Boolean(d.usageLimit),
        reply: status === 'done' && d.replyText ? replyInfo({ text: d.replyText }) : null,
        device: null,
        open: { kind: 'task', taskId: t.id },
        seed: hashStr(t.id),
        parentId: null,
      };
      // Who handed the task out, when a buddy did: a task in a real project sits in that project's
      // team whoever started it, with a tag naming the buddy.
      const sender = t.companionId ? teamById.get(`companion:${t.companionId}`) : null;
      if (sender) {
        e.delegatedBy = sender.title;
        e.delegatedById = t.companionId;
      }
      // Tasks in a buddy's own workspace (a folder of theirs, not a real project) sit in that
      // buddy's room instead of a project team called "workspace". Rooms never keep empty desks.
      if (ownerRoom) {
        if (!isVisibleTask(e, now, opts)) continue;
        e.teamId = ownerRoom.id;
        e.inBuddyWorkspace = true;
        entities.set(e.id, e);
        ownerRoom.members.push(e.id);
        continue;
      }
      const presence = projectTaskPresence(e, now, opts);
      if (!e.archived) ownTasks++;
      if (presence) present = true;
      if (opts.hideQuiet) {
        if (isVisibleTask(e, now, opts)) visible.push(e);
        continue;
      }
      if (presence === 'active') visible.push(e);
      else if (presence === 'quiet') {
        e.quiet = true; // keeps an empty desk with a dimmed name tag; nobody is drawn
        quiet.push(e);
      }
    }
    if (!visible.length && !quiet.length) {
      // Only count teams the office would otherwise draw (a buddy's workspace never is one).
      if (opts.hideQuiet && present) hiddenTeams++;
      else if (!opts.hideQuiet && ownTasks) staleTeams++;
      continue;
    }
    visible.sort(byUrgency);
    quiet.sort((a, b) => (b.lastActivityAt || 0) - (a.lastActivityAt || 0));
    if (ownerId && !ownerRoom) p = { ...p, name: p.name && p.name !== 'workspace' ? p.name : `Buddy ${ownerId}` };
    projectTeams.push({ p, visible, quiet });
  }
  // Alphabetical, so the floor plan stays put; projects where nobody is around come last.
  projectTeams.sort((a, b) => (a.p.name || baseName(a.p.path)).localeCompare(b.p.name || baseName(b.p.path)));
  for (const { p, visible, quiet } of projectTeams) {
    // since: when its first task was opened, when the logic page knows (newcomers.js: a new project's desk is carried in).
    const team = addTeam({ id: `project:${p.path}`, kind: 'project', title: p.name || baseName(p.path), path: p.path, seed: hashStr(p.path), quietOnly: !visible.length, since: timeOf(p.since) });
    const all = visible.concat(quiet); // people first, then the most recently used empty desks
    const kept = all.slice(0, opts.maxDesksPerTeam);
    team.overflow = all.length - kept.length;
    for (const e of kept) {
      entities.set(e.id, e);
      team.members.push(e.id);
    }
  }

  // 3. Sessions the observe API cannot see (from the history host tools), already classified by
  //    the logic page: standalone conversations, other computers, delegated tasks, workers.
  const sess = snap.sessions || {};
  if (sess.state && sess.state !== 'ok' && sess.state !== 'off') problems.push({ source: 'sessions', state: sess.state, message: sess.message });
  const workers = [];
  for (const s of sess.items || []) {
    if (!s || !s.id) continue;
    if (entities.has(`task:${s.sessionId || s.id}`) && s.role !== 'worker') continue; // already a project desk
    const status = s.deviceOnline === false ? 'offline' : sessionStatus(s);
    const e = {
      id: `session:${s.id}`,
      kind: s.role === 'worker' ? 'worker' : 'session',
      teamId: null,
      name: s.title || '',
      title: s.title || '',
      status,
      unread: false,
      phase: s.workingPhase || null,
      summary: s.summary || '',
      recap: recapFact(s.recap),
      startedAt: s.startedAt || 0,
      lastActivityAt: s.lastActivityAt || 0,
      quietSince: status === 'running' ? signOfLife(s.quietSince) : 0,
      archived: Boolean(s.archived),
      agentKind: s.agentKind || '',
      interactions: Array.isArray(s.interactions) ? s.interactions : [],
      errorText: status === 'error' && !s.usageLimit ? s.errorText || '' : '',
      usageLimit: status === 'error' && Boolean(s.usageLimit),
      reply: s.replyText ? replyInfo({ text: s.replyText }) : null,
      device: s.deviceName ? { name: s.deviceName, isSelf: !s.deviceId || s.deviceId === 'local', online: s.deviceOnline !== false } : null,
      open: { kind: 'session', sessionId: s.sessionId || s.id, deviceId: s.deviceId && s.deviceId !== 'local' ? s.deviceId : undefined },
      seed: hashStr(s.id),
      parentId: null,
      delegatedBy: null,
      sessionKind: s.kind || 'dialogue',
    };
    if (s.role === 'worker' && (s.parentId || s.parentCompanionId)) {
      e.parentRef = s.parentId || null; // raw session/task id of the desk owner
      e.parentCompanion = s.parentCompanionId || null;
      e.inferred = Boolean(s.inferred);
      e.subagentType = s.subagentType || '';
      workers.push(e);
      continue;
    }
    const buddy = s.kind === 'companionSide' && s.companionId ? entities.get(`companion:${s.companionId}`) : null;
    // Where they sit decides how long they stay: the conversation area (no buddy's room, not another
    // computer) as long as the owner set it, everywhere else 6 hours.
    const standalone = !buddy && !(s.companionId && teamById.has(`companion:${s.companionId}`)) && !(s.deviceId && s.deviceId !== 'local');
    if (!isVisibleSession(e, now, standalone ? opts.standaloneKeepMs : opts.recentIdleMs) && status !== 'offline') continue;
    if (buddy) {
      // A buddy chatting in an IM group is still that buddy: list the chat on them instead of
      // drawing a second person in their room.
      buddy.sideChats.push({ id: e.id, title: e.title, status, lastActivityAt: e.lastActivityAt, quietSince: e.quietSince, interactions: e.interactions, errorText: e.errorText, usageLimit: e.usageLimit });
      continue;
    }
    if (s.companionId && teamById.has(`companion:${s.companionId}`)) {
      e.teamId = `companion:${s.companionId}`;
      if (s.kind !== 'companionSide') {
        // Not in a project: a conversation or task a buddy started sits in that buddy's room.
        e.delegatedBy = teamById.get(e.teamId).title;
        e.delegatedById = s.companionId;
      }
      // Buddy conversations open through the buddy; delegated sessions fall back to the buddy.
      if (s.kind === 'companionSide') e.open = { kind: 'companion', companionId: s.companionId };
      else e.open = { ...e.open, fallbackCompanionId: s.companionId };
    } else if (s.deviceId && s.deviceId !== 'local') {
      const tid = `remote:${s.deviceId}`;
      addTeam({ id: tid, kind: 'remote', title: s.deviceName || s.deviceId, deviceId: s.deviceId, seed: hashStr(tid) });
      e.teamId = tid;
    } else {
      addTeam({ id: 'standalone', kind: 'standalone', title: '', seed: hashStr('standalone') });
      e.teamId = 'standalone';
    }
    entities.set(e.id, e);
    teamById.get(e.teamId).members.push(e.id);
  }

  // A chat that needs the owner, or a buddy busy only in a chat, shows on the buddy.
  for (const c of entities.values()) {
    if (c.kind !== 'companion' || !c.sideChats.length) continue;
    c.sideChats.sort(byUrgency);
    const top = c.sideChats[0];
    if (c.status === 'offline') continue;
    if ((top.status === 'awaiting' || top.status === 'error') && STATUS_PRIORITY[top.status] < STATUS_PRIORITY[c.status]) {
      c.status = top.status;
      c.via = top.title;
      if (top.status === 'awaiting') c.interactions = top.interactions && top.interactions.length ? top.interactions : [{ ref: null, kind: 'other', title: null }];
      else {
        c.errorText = top.errorText || '';
        c.usageLimit = Boolean(top.usageLimit);
      }
      c.lastActivityAt = Math.max(c.lastActivityAt || 0, top.lastActivityAt || 0);
    } else if (top.status === 'running' && c.status === 'idle') {
      c.status = 'running';
      c.via = top.title;
      c.quietSince = top.quietSince || 0; // busy in that chat: its sign of life
    }
  }

  // Cap teams that grew from sessions (companion rooms keep the companion first).
  for (const team of teams) {
    if (team.kind === 'project') continue;
    const lead = team.kind === 'companion' ? team.members.slice(0, 1) : [];
    const rest = (team.kind === 'companion' ? team.members.slice(1) : team.members).map((id) => entities.get(id)).sort(byUrgency);
    const cap = team.kind === 'companion' ? Math.max(0, opts.maxDesksPerTeam - 1) : opts.maxDesksPerTeam;
    const kept = rest.slice(0, cap);
    for (const e of rest.slice(cap)) entities.delete(e.id);
    team.overflow = rest.length - kept.length;
    team.members = lead.concat(kept.map((e) => e.id));
  }

  // 4. Workers (helpers) belong to their parent's desk when the parent is on the floor. All of
  // them count: the page seats as many as there are stools and folds the rest into a "+N" badge
  // (helpers.js). In order of arrival, so the same helpers keep the stools.
  workers.sort((a, b) => (a.startedAt || 0) - (b.startedAt || 0) || (a.id < b.id ? -1 : 1));
  for (const w of workers) {
    const parent = w.parentCompanion
      ? entities.get(`companion:${w.parentCompanion}`)
      : entities.get(`task:${w.parentRef}`) || entities.get(`session:${w.parentRef}`);
    if (!parent || !parent.teamId) continue;
    if (!(w.status === 'running' || w.status === 'awaiting' || w.status === 'error')) continue;
    w.parentId = parent.id;
    w.teamId = parent.teamId;
    w.open = parent.open; // specialists open the conversation they are helping
    entities.set(w.id, w);
  }

  // Order: companion rooms first, then project teams (the ones where nobody is around, only empty
  // desks, after the others), conversations, other computers. Only the first order the office lays
  // out, or the one after "back to automatic order": from then on it is kept as it is and newcomers
  // join at the end (arrange.js keepOrder), so a project going quiet no longer drops below the
  // conversations.
  const order = { companion: 0, project: 1, standalone: 2, remote: 3 };
  const rank = (t) => (t.kind === 'project' && t.quietOnly ? 1.5 : order[t.kind]);
  teams.sort((a, b) => rank(a) - rank(b));
  const shown = teams.filter((t) => t.kind === 'companion' || t.members.length);

  // What each buddy's and project's desk has earned (history.js): the counts come with the snapshot.
  const stats = statsPart(snap.stats);
  for (const t of teams) {
    if (t.kind === 'companion') t.desk = deskFacts(stats, 'buddy', t.companionId);
    else if (t.kind === 'project') t.desk = deskFacts(stats, 'project', t.path);
    // When a buddy came, and when a project's first task was opened (newcomers.js), the same as the
    // desk's "here N days" counts from; a project new since the last count has the logic page's.
    if (t.kind === 'companion' && entities.has(t.id)) entities.get(t.id).since = t.desk ? t.desk.since : null;
    else if (t.kind === 'project' && t.desk && t.desk.since) t.since = t.desk.since;
  }

  // Whose custom look each person wears.
  for (const e of entities.values()) e.lookKey = lookKeyOf(e, teamById.get(e.teamId));

  markCoveredRequests(entities);
  const counts = { teams: 0, companions: 0, busy: 0, waiting: 0, errors: 0, done: 0, doneAll: 0, idle: 0, offline: 0, quiet: 0 };
  for (const t of shown) if (t.kind !== 'companion') counts.teams++;
  for (const e of entities.values()) {
    if (e.kind === 'companion') counts.companions++;
    if (e.quiet) {
      counts.quiet++; // empty desks: not "done" or "idle" people
      continue;
    }
    if (e.status === 'running') {
      if (e.kind !== 'worker') counts.busy++; // specialists help someone already counted
    } else if (e.status === 'awaiting') {
      if (needsOwner(e, entities)) counts.waiting++;
    } else if (e.status === 'error') {
      if (needsOwner(e, entities)) counts.errors++;
    }
    else if (e.status === 'done') {
      counts.doneAll++;
      // The "done" chip counts what still wears a check mark: unread, or finished in 30 min.
      if (e.unread || now - (e.lastActivityAt || 0) < 30 * 60000) counts.done++;
    }
    else if (e.status === 'idle') counts.idle++;
    else if (e.status === 'offline') counts.offline++;
  }
  // Whether the side panel may answer a buddy's requests (the logic page says this Cindy takes them).
  const canAnswer = comp.answer === true;
  return { teams: shown, entities, counts, hiddenTeams, staleTeams, problems, now, canAnswer, stats };
}

const normTitle = (t) => String(t || '').replace(/\s+/g, ' ').trim().toLowerCase();

/**
 * The host lists a delegated task's request on the buddy too. When every request on a waiting
 * buddy is one of the waiting delegated tasks in their room, mark the buddy as covered so the
 * same request is not counted twice.
 */
function markCoveredRequests(entities) {
  for (const c of entities.values()) {
    if (c.kind !== 'companion' || c.status !== 'awaiting' || c.via) continue;
    // The buddy's delegated tasks: in their room, or (with a project) in the project's team.
    const cid = c.open && c.open.companionId;
    const tasks = [...entities.values()].filter((t) => (t.teamId === c.teamId || (cid && t.delegatedById === cid)) && t.kind !== 'companion' && t.kind !== 'worker' && t.status === 'awaiting');
    if (!tasks.length) continue;
    const titles = new Set(tasks.flatMap((t) => (t.interactions || []).map((i) => normTitle(i.title)).concat(normTitle(t.title))).filter(Boolean));
    const reqs = c.interactions || [];
    const untitled = reqs.filter((i) => !i.title);
    const unmatched = reqs.filter((i) => i.title && !titles.has(normTitle(i.title)));
    if (!unmatched.length && untitled.length <= tasks.length) c.coveredBy = tasks.map((t) => t.id);
  }
}

/** Custom looks for an area (a project, the standalone conversations, another computer, a buddy's
 * own conversations) are kept under this prefix and the area's arrange key: no path or id as text. */
export const AREA_LOOK = 'area:';

/**
 * The look the owner wears in their own office (layout.js placeMe), kept with everyone else's under
 * this key, which no buddy or area has: the library then knows the owner wears it (it cannot be
 * deleted while they do).
 */
export const ME_LOOK = 'me:owner';

/**
 * The custom look a person wears: a buddy their own (their companion id); everyone else — tasks,
 * conversations and the specialists helping them — the one set for the area they sit in (a task a
 * buddy sent into a project belongs to the project; a specialist to the area of the one it helps).
 * Null when there is no such area.
 */
export function lookKeyOf(e, team) {
  if (!e) return null;
  if (e.kind === 'companion') return (e.open && e.open.companionId) || null;
  const k = team ? blockKey(team) : '';
  return k ? AREA_LOOK + k : null;
}

/** Counts toward "waiting for you" / "errors": not a duplicate of someone already counted. */
export function needsOwner(e, entities) {
  if (e.status !== 'awaiting' && e.status !== 'error') return false;
  if (e.coveredBy && e.coveredBy.length) return false;
  if (e.kind === 'worker' && e.parentId) {
    const p = entities.get(e.parentId);
    if (p && p.status === e.status) return false; // the desk they help already shows it
  }
  return true;
}

/** Entities that need the owner, most urgent first (for the "need you" jump list). */
export function attentionList(model) {
  return [...model.entities.values()].filter((e) => needsOwner(e, model.entities)).sort(byUrgency);
}
