// The day's summary on the lounge whiteboard, from the office model alone. "Today" is since local midnight. The model only knows how things
// are now: a task that failed this morning and has run again since no longer counts as an error.

import { needsOwner } from './model.js';
import { stuckList } from './cues.js';

/** The whiteboard where the page expects someone's id (selection, hover, keyboard order). */
export const BOARD_ID = 'board:today';

export function dayStart(now) {
  const d = new Date(now);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

const AT_IT = new Set(['running', 'awaiting', 'error']);

/**
 * { since, now, done, errors, busiest, waiting, stuck }, each list the latest, the most or the longest first:
 *   done     finished today and still finished;
 *   errors   went wrong today and still stuck, each once (needsOwner);
 *   busiest  [{ teamId, kind, name, n, running }]: the buddies and projects with the most tasks and conversations that something happened
 *            to today, or that are at it now. A buddy counts its own chat, what it sent out (to a project too) and its group chats;
 *   waiting  [{ e, ms }]: everyone waiting for the owner now, each once;
 *   stuck    [{ e, ms }]: at work with nothing new for a long time (looksStuck); a specialist only when the one it helps does not look stuck.
 */
export function daySummary(model, now) {
  const since = dayStart(now);
  const out = { since, now, done: [], errors: [], busiest: [], waiting: [], stuck: [] };
  if (!model || !model.entities) return out;
  const all = [...model.entities.values()];
  const today = (e) => (e.lastActivityAt || 0) >= since;
  const latest = (a, b) => (b.lastActivityAt || 0) - (a.lastActivityAt || 0) || (a.id < b.id ? -1 : 1);
  out.done = all.filter((e) => e.kind !== 'worker' && e.status === 'done' && today(e)).sort(latest);
  out.errors = all.filter((e) => e.status === 'error' && today(e) && needsOwner(e, model.entities)).sort(latest);
  out.waiting = all
    .filter((e) => e.status === 'awaiting' && needsOwner(e, model.entities))
    .map((e) => ({ e, ms: Math.max(0, now - (e.lastActivityAt || now)) }))
    .sort((a, b) => b.ms - a.ms || (a.e.id < b.e.id ? -1 : 1));
  const stuck = stuckList(all, now);
  const stuckIds = new Set(stuck.map((s) => s.e.id));
  out.stuck = stuck.filter((s) => !(s.e.kind === 'worker' && stuckIds.has(s.e.parentId)));

  const tally = new Map();
  for (const t of model.teams || []) if (t.kind === 'companion' || t.kind === 'project') tally.set(t.id, { teamId: t.id, kind: t.kind, name: t.title || '', n: 0, running: 0 });
  const handled = (x) => AT_IT.has(x.status) || today(x);
  const bump = (teamId, x) => {
    const r = tally.get(teamId);
    if (!r) return;
    r.n++;
    if (x.status === 'running') r.running++;
  };
  for (const e of all) {
    if (e.kind === 'worker') continue;
    // A buddy busy only in a group chat wears that chat's status (office/model.js `via`): the chat counts, not the buddy over again.
    if (e.kind === 'companion') for (const c of e.sideChats || []) if (handled(c)) bump(e.teamId, c);
    if (!handled(e) || (e.kind === 'companion' && e.via)) continue;
    bump(e.teamId, e); // its own area
    // Sent out by a buddy (into a project, say): the buddy handled it too.
    if (e.delegatedById && `companion:${e.delegatedById}` !== e.teamId) bump(`companion:${e.delegatedById}`, e);
  }
  out.busiest = [...tally.values()].filter((r) => r.n > 0).sort((a, b) => b.n - a.n || b.running - a.running || a.name.localeCompare(b.name));
  return out;
}
