// Snapshot → office model. A snapshot is what the logic page (or the demo) sends: raw host fields with light pre-processing. The model
// groups people into teams, normalizes status and counts the headline numbers.

import { hashStr, firstLine, truncateText, baseName } from '../shared/util.js';
import { blockKey } from './arrange.js';
import { requestList } from './answers.js';
import { timeOf } from './newcomers.js';
import { statsPart, deskFacts } from './history.js';
import { chatRef, markSent } from './sentwork.js';
import { laneTitle } from '../requirements/groups.js';

export const NAME_MAX = 60;

export const STATUSES = ['awaiting', 'error', 'running', 'done', 'idle', 'offline'];

/** Lower = more urgent. */
export const STATUS_PRIORITY = { awaiting: 0, error: 1, running: 2, done: 3, idle: 4, offline: 5 };

const HOUR_MS = 3600 * 1000;

/**
 * How long a finished or idle conversation of the conversation area stays after its last activity: the choices of the setting, kept in /kv
 * as `keepStandalone`.
 */
export const STANDALONE_KEEP = Object.freeze({ '1h': HOUR_MS, '12h': 12 * HOUR_MS, '24h': 24 * HOUR_MS, '7d': 7 * 24 * HOUR_MS });
export const STANDALONE_KEEP_IDS = Object.freeze(Object.keys(STANDALONE_KEEP));
export const STANDALONE_KEEP_DEFAULT = '12h';

/** A saved choice when it is one of them, else null (the default). */
export function standaloneKeepId(v) {
  return typeof v === 'string' && STANDALONE_KEEP_IDS.includes(v) ? v : null;
}

export function standaloneKeepMs(v) {
  return STANDALONE_KEEP[standaloneKeepId(v) || STANDALONE_KEEP_DEFAULT];
}

/**
 * How long someone stays at their desk once they have stopped working, before they go for a break: the choices of the setting, kept in /kv as
 * `deskStay`.
 */
export const DESK_STAY = Object.freeze({ now: 0, '5m': 5 * 60000, '10m': 10 * 60000, '30m': 30 * 60000, '1h': HOUR_MS });
export const DESK_STAY_IDS = Object.freeze(Object.keys(DESK_STAY));
export const DESK_STAY_DEFAULT = '5m';
export const deskStayId = (v) => (DESK_STAY_IDS.includes(v) ? v : null);
export const deskStayMs = (v) => DESK_STAY[deskStayId(v) || DESK_STAY_DEFAULT];

/** The kinds of areas whose name alone does not say who sits there: what they are for is behind a "?" at it (ui/tips.js areaHelp). */
export const AREAS_EXPLAINED = Object.freeze(['orca', 'standalone']);

/** Where the conversation area's row goes, below every project area or above them: kept in /kv as `standaloneAt`, buildLayout's opts.standaloneAt. */
export const STANDALONE_AT_IDS = Object.freeze(['below', 'above']);
export const STANDALONE_AT_DEFAULT = 'below';

/** A saved place when it is one of them, else null (the default). */
export function standaloneAtId(v) {
  return typeof v === 'string' && STANDALONE_AT_IDS.includes(v) ? v : null;
}

export const MODEL_DEFAULTS = {
  recentIdleMs: 6 * 3600 * 1000, // after this long without activity a task's person goes home
  standaloneKeepMs: STANDALONE_KEEP[STANDALONE_KEEP_DEFAULT], // the conversation area's, as the owner set it
  ephemeralKeepMs: 15 * 60 * 1000, // transient runs (one-shot schedules, routines, learn) leave shortly after finishing
  orcaKeepMs: 30 * 60 * 1000, // so long after the last of a team's workers stopped its area is theirs
  recentDoneMs: 24 * 3600 * 1000, // "hide quiet projects": finished tasks older than this stay off the floor
  recentProjectMs: 7 * 24 * 3600 * 1000, // projects keep their (empty) desks for tasks active this recently
  maxDesksPerTeam: 12,
  hideQuiet: false, // no empty desks; projects without visible tasks are hidden
  orcaIdle: false, // keep an empty Orca collab island when no collab team is active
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

/** When someone at work last showed a sign of life (ms; host/sessions.js lastMotion), 0 when not known. */
function signOfLife(v) {
  return typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0;
}

/** A conversation's summary (summaries/summaries.js), or null. */
function recapFact(v) {
  return v && typeof v === 'object' && typeof v.text === 'string' && v.text ? { text: v.text, made: signOfLife(v.made), at: signOfLife(v.at), count: Number.isSafeInteger(v.count) && v.count > 0 ? v.count : 0 } : null;
}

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

function normalizeTaskStatus(s) {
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
  };
}

/** At work, waiting for the owner, or failed. */
const goingOn = (status) => status === 'awaiting' || status === 'error' || status === 'running';

function isVisibleTask(e, now, opts) {
  if (e.archived) return false;
  if (goingOn(e.status)) return true;
  const age = now - (e.lastActivityAt || 0);
  if (e.status === 'done') return age <= opts.recentDoneMs;
  return age <= opts.recentIdleMs;
}

/**
 * Someone the session list brings in: at work, waiting or failed, always; otherwise until `keepMs` after the last activity, and then gone
 * without an empty desk. Outside the conversation area that is 6 hours, the same as host/sessions.js SESSION_KEEP_MS.
 */
function isVisibleSession(e, now, keepMs) {
  if (e.archived) return false;
  if (goingOn(e.status)) return true;
  return now - (e.lastActivityAt || 0) <= keepMs;
}

/** What the list behind an area's "+N" has of those it has no desk for (app.js _openRest). */
const restItem = ({ id, kind, title, status, quiet, lastActivityAt, open }) => ({ id, kind, title, status, quiet: Boolean(quiet), lastActivityAt, open });

/** A project task: 'active' (someone is there), 'quiet' (only the desk stays, empty) or null (off the floor). */
function projectTaskPresence(e, now, opts) {
  if (e.archived) return null;
  if (goingOn(e.status)) return 'active';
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
 * Build the model: { teams, entities (Map), counts, hiddenTeams, problems, canAnswer, stats }. Quiet project tasks are entities with
 * `quiet: true`: a desk but no person. Every entity has `sentBy` and `sentIn`: who sent it, and from which chat of a buddy's
 * (sentwork.js). Team kinds: 'companion' | 'orca' | 'project' | 'standalone' | 'remote'.
 */
export function buildModel(snapshot, options = {}) {
  const opts = { ...MODEL_DEFAULTS, ...options };
  const now = options.now || (snapshot && snapshot.observedAt) || Date.now();
  const entities = new Map();
  const teams = [];
  const teamById = new Map();
  const problems = [];
  const sources = new Map(); // entity id → the part of the snapshot that says who sent it (sentwork.js markSent)
  const snap = snapshot || {};

  const addTeam = (team) => {
    if (teamById.has(team.id)) return teamById.get(team.id);
    const t = { members: [], overflow: 0, rest: [], ...team };
    teams.push(t);
    teamById.set(t.id, t);
    return t;
  };

  // 1. Companions, in host order.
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
      quietSince: status === 'running' ? signOfLife(c.quietSince) : 0, // perhaps stuck (office/cues.js)
      interactions: Array.isArray(c.interactions) ? c.interactions.slice(0, 8) : [],
      // As Cindy lists them, for answering from the side panel; `interactions` may become an IM chat's instead.
      requests: requestList(c.interactions),
      sideChats: [],
      reply: replyInfo(c.reply),
      device: c.home ? { name: c.home.deviceName || '', isSelf: c.home.isSelf !== false, online: c.home.online !== false } : null,
      avatar: safeAvatar(c.avatar),
      open: { kind: 'companion', companionId: c.id },
      seed: hashStr(c.id),
      parentId: null,
      // When they came; set below, with their desk's facts.
      since: null,
    };
    entities.set(e.id, e);
    teamById.get(teamId).members.push(e.id);
  }

  // Who leads one of Cindy's teams, or works in one (Orca): they sit together in an area of their own while the team is at it.
  const sess = snap.sessions || {};
  const items = (sess.items || []).filter((s) => s && s.id);
  const proj = snap.projects || {};
  const statusOf = (s) => (s.deviceOnline === false ? 'offline' : sessionStatus(s));
  const roleOf = (s) => s.orcaRole || (s.kind === 'orca' ? 'worker' : '');
  // The workers that are at it, or were until a little while ago: [{ lead: whom they work for, '' while that is not known, busy }].
  const crew = [];
  const hand = (s, status, lead) => {
    if (isVisibleSession({ ...s, status }, now, opts.orcaKeepMs)) crew.push({ lead, busy: goingOn(status) });
  };
  for (const s of items) if (roleOf(s) === 'worker') hand(s, statusOf(s), s.parentId || s.parentCompanionId || '');
  const listed = new Set(items.map((s) => s.sessionId || s.id));
  for (const p of proj.items || []) for (const t of (p && p.tasks) || []) if (t && t.orcaRole === 'worker' && !listed.has(t.id)) hand(t, normalizeTaskStatus(t.status), '');
  /**
   * Whether someone with this role has a place in that area now; it is then their team. A lead (`id`) is there for its workers: with none of
   * them at it, it is where it would be without a team, unless that is nowhere (`only`). It has nothing to do itself while they are at work,
   * and then stays like anybody else who rests.
   */
  const joinsOrca = (e, role, id, only = false) => {
    if (!role) return false;
    const own = role === 'lead' ? crew.filter((w) => !w.lead || w.lead === id) : [];
    if (role === 'lead' && !own.length && !only) return false;
    if (!isVisibleSession(e, now, own.some((w) => w.busy) ? opts.recentIdleMs : opts.orcaKeepMs)) return false;
    Object.assign(e, { orcaRole: role, teamId: addTeam({ id: 'orca', kind: 'orca', title: '', seed: hashStr('orca') }).id });
    return true;
  };

  // 2. Project teams from observe.projectTasks.
  if (proj.state && proj.state !== 'ok') problems.push({ source: 'projects', state: proj.state, message: proj.message });
  const hidden = new Set(); // the projects hidden by "hide quiet projects"
  const deskless = new Set(); // the tasks a project has no desk for
  const projectTeams = [];
  for (let p of proj.items || []) {
    if (!p || !p.path) continue;
    if (p.state && p.state !== 'ok') problems.push({ source: 'project', path: p.path, state: p.state, message: p.message });
    const ownerId = companionOfWorkspace(p.path);
    const ownerRoom = ownerId ? teamById.get(`companion:${ownerId}`) || null : null;
    const visible = [];
    const quiet = [];
    let present = false; // a task of its own team (not in a buddy's room) has been active in the last 7 days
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
        ...(t.hideInPhoto ? { hideInPhoto: true } : {}),
        open: { kind: 'task', taskId: t.id },
        seed: hashStr(t.id),
        parentId: null,
      };
      // A task in a real project sits in that project's team whoever started it, with a tag naming the buddy who handed it out.
      sources.set(e.id, t);
      const sender = t.companionId ? teamById.get(`companion:${t.companionId}`) : null;
      if (sender) {
        e.delegatedBy = sender.title;
        e.delegatedById = t.companionId;
      }
      // One that leads a team sits with that, and is back at its project's desk when they are done.
      if (joinsOrca(e, t.orcaRole, t.id)) {
        entities.set(e.id, e);
        teamById.get(e.teamId).members.push(e.id);
        continue;
      }
      // Tasks in a buddy's own workspace (no real project) sit in that buddy's room. Rooms never keep empty desks.
      if (ownerRoom) {
        if (!isVisibleTask(e, now, opts)) continue;
        e.teamId = ownerRoom.id;
        e.inBuddyWorkspace = true;
        entities.set(e.id, e);
        ownerRoom.members.push(e.id);
        continue;
      }
      const presence = projectTaskPresence(e, now, opts);
      if (presence) present = true;
      if (opts.hideQuiet) {
        if (isVisibleTask(e, now, opts)) visible.push(e);
        continue;
      }
      if (presence === 'active') visible.push(e);
      else if (presence === 'quiet') {
        e.quiet = true; // an empty desk with a dimmed name tag; nobody is drawn
        quiet.push(e);
      }
    }
    if (!visible.length && !quiet.length) {
      if (opts.hideQuiet && present) hidden.add(p.path);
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
    // since: when its first task was opened, when the logic page knows (office/newcomers.js).
    const team = addTeam({ id: `project:${p.path}`, kind: 'project', title: p.name || baseName(p.path), path: p.path, seed: hashStr(p.path), quietOnly: !visible.length, since: timeOf(p.since) });
    const all = visible.concat(quiet); // people first, then the most recently used empty desks
    const kept = all.slice(0, opts.maxDesksPerTeam);
    team.rest = all.slice(kept.length).map(restItem);
    for (const e of team.rest) deskless.add(e.id);
    for (const e of kept) {
      entities.set(e.id, e);
      team.members.push(e.id);
    }
  }

  // 3. Sessions the observe API cannot see (from the history host tools), already classified by the logic page.
  if (sess.state && sess.state !== 'ok' && sess.state !== 'off') problems.push({ source: 'sessions', state: sess.state, message: sess.message });
  const workers = [];
  const leadOf = (w) => (w.parentCompanion ? entities.get(`companion:${w.parentCompanion}`) : entities.get(`task:${w.parentRef}`) || entities.get(`session:${w.parentRef}`));
  // A team's workers that may have to sit elsewhere than by their lead last: by then it is known who else is here. With the
  // conversations (`alone`), or at a desk of the project they work in (`project`).
  const later = (s) => Boolean(s.alone || s.project);
  const grown = new Set(); // the projects with desks of theirs
  for (const s of [...items.filter((x) => !later(x)), ...items.filter(later)]) {
    const taskId = `task:${s.sessionId || s.id}`;
    if ((entities.has(taskId) || deskless.has(taskId)) && (s.role !== 'worker' || s.kind === 'worker')) continue; // already a project's task
    const status = statusOf(s);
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
      ...(s.hideInPhoto ? { hideInPhoto: true } : {}),
      open: { kind: 'session', sessionId: s.sessionId || s.id, deviceId: s.deviceId && s.deviceId !== 'local' ? s.deviceId : undefined },
      seed: hashStr(s.id),
      parentId: null,
      delegatedBy: null,
    };
    if (s.role === 'worker' && (s.parentId || s.parentCompanionId)) {
      e.parentRef = s.parentId || null; // raw session/task id of the desk owner
      e.parentCompanion = s.parentCompanionId || null;
      e.subagentType = s.subagentType || '';
      e.helpsIn = chatRef(s.helps); // the buddy's chat they were called in
      if (!later(s) || leadOf(e)) {
        workers.push(e);
        continue;
      }
      if (!goingOn(status)) continue;
      e.kind = 'session'; // the lead is not in the office
    }
    if (s.project && s.kind === 'worker') {
      if (!goingOn(status)) continue;
      const p = (proj.items || []).find((x) => x && x.path === s.project) || {};
      const title = p.name || baseName(s.project);
      const team = addTeam({ id: `project:${s.project}`, kind: 'project', title, path: s.project, seed: hashStr(s.project), since: timeOf(p.since) });
      Object.assign(e, { kind: 'task', teamId: team.id, projectName: title });
      team.quietOnly = false;
      hidden.delete(s.project);
      grown.add(team);
      entities.set(e.id, e);
      team.members.push(e.id);
      continue;
    }
    sources.set(e.id, s);
    const inTeam = joinsOrca(e, roleOf(s), s.id, s.kind === 'orca');
    if (s.kind === 'orca' && !inTeam) continue; // it was only there for the team; any other lead is back with the conversations
    const buddy = s.kind === 'companionSide' && s.companionId ? entities.get(`companion:${s.companionId}`) : null;
    // In the conversation area they stay as long as the owner set it; transient sessions clear out quickly.
    const standalone = !buddy && !(s.deviceId && s.deviceId !== 'local');
    const keepMs = s.ephemeral ? opts.ephemeralKeepMs : standalone ? opts.standaloneKeepMs : opts.recentIdleMs;
    if (!inTeam && !isVisibleSession(e, now, keepMs) && status !== 'offline') continue;
    if (buddy) {
      // A buddy chatting in an IM group is still that buddy: the chat is listed on them, no second person is drawn. group: a chat that goes
      // with its group (requirements/requirements.js); inGroup: which that is, { key, name }, when it is known.
      buddy.sideChats.push({ id: e.id, open: { ...e.open, fallbackCompanionId: s.companionId }, title: s.groupLane === true ? laneTitle(e.title) : e.title, status, lastActivityAt: e.lastActivityAt, quietSince: e.quietSince, interactions: e.interactions, errorText: e.errorText, usageLimit: e.usageLimit, reply: e.reply, group: s.groupLane === true, ...(s.groupLane === true && s.group ? { inGroup: s.group } : s.groupPending ? { inGroup: { pending: true } } : {}) });
      continue;
    }
    if (inTeam) Object.assign(e, { parentRef: s.parentId || null, parentCompanion: s.parentCompanionId || null }); // whom a worker works for, where that is known
    else if (s.deviceId && s.deviceId !== 'local') {
      const tid = `remote:${s.deviceId}`;
      addTeam({ id: tid, kind: 'remote', title: s.deviceName || s.deviceId, deviceId: s.deviceId, seed: hashStr(tid) });
      e.teamId = tid;
    } else {
      addTeam({ id: 'standalone', kind: 'standalone', title: '', seed: hashStr('standalone') });
      e.teamId = 'standalone';
    }
    const starter = (inTeam || standalone) && s.companionId ? teamById.get(`companion:${s.companionId}`) : null;
    if (starter) {
      // Non-project sessions started by a buddy sit at the shared desks with the buddy's badge, keeping the buddy row clean. There they
      // wear what the owner gave that buddy's conversations.
      e.delegatedBy = starter.title;
      e.delegatedById = s.companionId;
      e.open = { ...e.open, fallbackCompanionId: s.companionId };
      if (!inTeam) e.lookTeam = starter.id;
    }
    // Given more work by a buddy, where it is: it keeps its seat, and has their tag like a project's task.
    const giver = s.sender && s.sender.handed && s.sender.companionId ? teamById.get(`companion:${s.sender.companionId}`) : null;
    if (giver) {
      e.delegatedBy = giver.title;
      e.delegatedById = s.sender.companionId;
    }
    entities.set(e.id, e);
    teamById.get(e.teamId).members.push(e.id);
  }
  // Cindy opens no worker of a team by its id: the conversation of their lead opens, as with a helper.
  for (const e of entities.values()) if (e.orcaRole === 'worker' && leadOf(e)) e.open = leadOf(e).open;

  // A chat that needs the owner, or a buddy busy only in a chat, shows on the buddy.
  for (const c of entities.values()) {
    if (c.kind !== 'companion' || !c.sideChats.length) continue;
    c.sideChats.sort(byUrgency);
    const top = c.sideChats[0];
    if (c.status === 'offline') continue;
    if ((top.status === 'awaiting' || top.status === 'error') && STATUS_PRIORITY[top.status] < STATUS_PRIORITY[c.status]) {
      c.status = top.status;
      c.via = top.title;
      c.viaId = top.id;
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

  // Cap teams that grew from sessions (companion rooms keep the companion first, orca puts leads first, projects keep people before empty desks).
  const need = (e) => (e.quiet ? 99 : STATUS_PRIORITY[e.status] ?? 9);
  const byNeed = (a, b) => need(a) - need(b) || (b.lastActivityAt || 0) - (a.lastActivityAt || 0);
  const byOrca = (a, b) => (a.orcaRole === 'lead' ? 0 : 1) - (b.orcaRole === 'lead' ? 0 : 1) || byNeed(a, b);
  for (const team of teams) {
    if (team.kind === 'project' && !grown.has(team)) continue;
    const lead = team.kind === 'companion' ? team.members.slice(0, 1) : [];
    const sorter = team.kind === 'orca' ? byOrca : byNeed;
    const rest = (team.kind === 'companion' ? team.members.slice(1) : team.members).map((id) => entities.get(id)).sort(sorter);
    const cap = team.kind === 'companion' ? Math.max(0, opts.maxDesksPerTeam - 1) : opts.maxDesksPerTeam;
    const kept = rest.slice(0, cap);
    for (const e of rest.slice(cap)) entities.delete(e.id);
    team.rest.push(...rest.slice(cap).map(restItem));
    team.members = lead.concat(kept.map((e) => e.id));
  }
  if (opts.orcaIdle && !teamById.has('orca')) {
    addTeam({ id: 'orca', kind: 'orca', title: '', seed: hashStr('orca'), emptyOrca: true });
  }
  for (const team of teams) {
    team.rest.sort((a, b) => (b.lastActivityAt || 0) - (a.lastActivityAt || 0));
    team.overflow = team.rest.length;
  }

  // 4. Helpers belong to their parent's desk when the parent is on the floor. In order of arrival, so that the same ones keep the stools
  // (office/helpers.js).
  workers.sort((a, b) => (a.startedAt || 0) - (b.startedAt || 0) || (a.id < b.id ? -1 : 1));
  for (const w of workers) {
    const parent = leadOf(w);
    if (!parent || !parent.teamId) continue;
    if (!(w.status === 'running' || w.status === 'awaiting' || w.status === 'error')) continue;
    w.parentId = parent.id;
    w.teamId = parent.teamId;
    if (parent.lookTeam) w.lookTeam = parent.lookTeam;
    w.open = parent.open; // specialists open the conversation they are helping
    entities.set(w.id, w);
  }

  // Companions, Orca collab island, project teams (those where nobody is around last), conversations, other computers.
  const order = { companion: 0, orca: 0.5, project: 1, standalone: 2, remote: 3 };
  const rank = (t) => (t.kind === 'project' && t.quietOnly ? 1.5 : order[t.kind]);
  teams.sort((a, b) => rank(a) - rank(b));
  const shown = teams.filter((t) => t.kind === 'companion' || t.members.length || (t.kind === 'orca' && t.emptyOrca));

  const stats = statsPart(snap.stats);
  for (const t of teams) {
    if (t.kind === 'companion') t.desk = deskFacts(stats, 'buddy', t.companionId);
    else if (t.kind === 'project') t.desk = deskFacts(stats, 'project', t.path);
    // When a buddy came, or a project's first task was opened, by the count behind the desk's "here N days"; a project new since that count
    // has the logic page's.
    if (t.kind === 'companion' && entities.has(t.id)) entities.get(t.id).since = t.desk ? t.desk.since : null;
    else if (t.kind === 'project' && t.desk && t.desk.since) t.since = t.desk.since;
  }

  markSent(entities, sources);
  for (const e of entities.values()) e.lookKey = lookKeyOf(e, teamById.get(e.lookTeam || e.teamId));

  markCoveredRequests(entities);
  // The conversation that a group chat itself works in has the same kind of title as the buddies' there.
  for (const e of entities.values()) if (e.sentIn && e.sentIn.group) e.title = e.name = laneTitle(e.title);
  const counts = countPeople(shown, entities, now);
  // Whether this Cindy takes answers to a buddy's requests.
  const canAnswer = comp.answer === true;
  return { teams: shown, entities, counts, hiddenTeams: hidden.size, problems, canAnswer, stats };
}

/** The headline numbers of these areas and the people in them (all of the office, or what is looked at alone: office/only.js). */
export function countPeople(teams, entities, now) {
  const counts = { teams: 0, companions: 0, busy: 0, waiting: 0, errors: 0, done: 0 };
  for (const t of teams) if (t.kind !== 'companion') counts.teams++;
  for (const e of entities.values()) {
    if (e.kind === 'companion') counts.companions++;
    if (e.quiet) continue; // empty desks: not "done" people
    if (e.status === 'running') {
      if (e.kind !== 'worker') counts.busy++; // specialists help someone already counted
    } else if (e.status === 'awaiting') {
      if (needsOwner(e, entities)) counts.waiting++;
    } else if (e.status === 'error') {
      if (needsOwner(e, entities)) counts.errors++;
    } else if (e.status === 'done') {
      // The "done" chip counts what still wears a check mark: unread, or finished in 30 min.
      if (e.unread || now - (e.lastActivityAt || 0) < 30 * 60000) counts.done++;
    }
  }
  return counts;
}

const normTitle = (t) => String(t || '').replace(/\s+/g, ' ').trim().toLowerCase();

/**
 * The host lists a delegated task's request on the buddy too: a buddy all of whose requests are their waiting tasks' is marked as covered,
 * so that no request is counted twice.
 */
function markCoveredRequests(entities) {
  for (const c of entities.values()) {
    if (c.kind !== 'companion' || c.status !== 'awaiting' || c.via) continue;
    // The buddy's delegated tasks: in their room, in a project, at the shared desks or with a team.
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

/** Custom looks for an area are kept under this prefix and the area's arrange key: no path or id as text. */
export const AREA_LOOK = 'area:';

/** The look the owner wears themselves, under a key no buddy or area has: the library then knows it is worn and does not let it be deleted. */
export const ME_LOOK = 'me:owner';

/**
 * Whose custom look a person wears: a buddy their own, everyone else the one set for `team`, the area they sit in or, of a conversation a buddy
 * started, that buddy's (`lookTeam`); null when there is no such area.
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

/** Entities that need the owner, most urgent first. */
export function attentionList(model) {
  return [...model.entities.values()].filter((e) => needsOwner(e, model.entities)).sort(byUrgency);
}
