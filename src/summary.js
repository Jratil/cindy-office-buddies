// The day's summary on the lounge whiteboard (owner, 2026-12-10: 「今日小结白板：在休息区立一块白板，写着今天
// 做完几个、出错几次、谁最忙、谁等你最久，点白板能看明细。数字都来自办公室本来就读得到的任务状态。」).
// Worked out from the office model alone, which holds what the logic page already reads from Cindy (no
// other call to the host); "today" is since local midnight. The model only knows how things are now:
// a task that went wrong this morning and has run again since no longer counts as an error, and one
// finished today and started again no longer counts as done. Pure, so it can be tested.

import { needsOwner } from './model.js';
import { stuckList } from './cues.js';

/** The whiteboard where the page expects someone's id (selection, hover, keyboard order). */
export const BOARD_ID = 'board:today';

/** Local midnight of the day `now` falls in (ms). */
export function dayStart(now) {
  const d = new Date(now);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

const AT_IT = new Set(['running', 'awaiting', 'error']);

/**
 * The summary: { since, now, done, errors, busiest, waiting, stuck }.
 * - done: what finished today and is still finished, the latest first (specialists leave the
 *   floor when they finish, so they are never here);
 * - errors: what went wrong today and is still stuck, the latest first, each once (not a specialist
 *   whose desk already shows the same, nor a buddy whose request is a delegated task's: needsOwner);
 * - busiest: the buddies and projects that handled the most today, the most first ({ teamId, kind,
 *   name, n, running }): tasks and conversations that something happened to since midnight, or
 *   that are at it now. A buddy counts its own chat, what it sent out (to a project too) and its
 *   group chats; a project its tasks. Nobody with none;
 * - waiting: everyone waiting for the owner now ({ e, ms }: how long, from their last activity),
 *   the longest first, each once as in the "need you" counter;
 * - stuck: everyone at work with nothing new for a long time now ({ e, ms }: how long, cues.js
 *   looksStuck), the longest first; a specialist only when the one it helps does not look stuck too.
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
    // A buddy's group chats are listed on the buddy, not drawn as people. A buddy busy only in one
    // wears that chat's status (model.js `via`): the chat counts, not the buddy over again.
    if (e.kind === 'companion') for (const c of e.sideChats || []) if (handled(c)) bump(e.teamId, c);
    if (!handled(e) || (e.kind === 'companion' && e.via)) continue;
    bump(e.teamId, e); // its own area: a project's task, a buddy's own chat, a conversation in a buddy's area
    // Sent out by a buddy (into a project, say): the buddy handled it too.
    if (e.delegatedById && `companion:${e.delegatedById}` !== e.teamId) bump(`companion:${e.delegatedById}`, e);
  }
  out.busiest = [...tally.values()].filter((r) => r.n > 0).sort((a, b) => b.n - a.n || b.running - a.running || a.name.localeCompare(b.name));
  return out;
}
