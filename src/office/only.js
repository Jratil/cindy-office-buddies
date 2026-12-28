// Only this: one area, a buddy with what they sent, a requirement or a group chat at full strength, everybody else faded
// (office/render.js draws that, the counters count those alone). What is looked at is { kind, id }: 'area' and its team's id,
// 'buddy' and their id in the office, 'req' and the id of a requirement or a group. In the page's memory only.

import { countPeople } from './model.js';
import { reqById } from '../requirements/requirements.js';

export const sameOnly = (a, b) => Boolean(a && b && a.kind === b.kind && a.id === b.id && a.thread === b.thread);

/**
 * What someone can be looked at with, the nearest first: their area, the buddy whose area it is or who sent them, then their
 * requirement and groups. A helper goes with the desk they help.
 */
export function onlyChoices(id, model, view) {
  const at = model.entities.get(id);
  const e = (at && at.parentId && model.entities.get(at.parentId)) || at;
  if (!e) return [];
  const out = [{ kind: model.entities.has(e.teamId) ? 'buddy' : 'area', id: e.teamId }]; // a buddy's area has the buddy's id
  if (e.sentBy !== e.teamId && model.entities.get(e.sentBy)?.kind === 'companion') out.push({ kind: 'buddy', id: e.sentBy });
  // Who is in which is for requirementView to say.
  for (const q of view ? [...view.list, ...view.groups] : []) if ((view.members.get(q.id) || []).includes(e.id)) out.push({ kind: 'req', id: q.id });
  return out;
}

function membersOf({ kind, id, thread }, { entities }, view) {
  const all = [...entities.values()];
  const ids = new Set(kind === 'req' ? (view && view.members.get(id)) || [] : all.filter((e) => (kind === 'area' ? e.teamId : e.id) === id).map((e) => e.id));
  if (kind === 'req' && thread) {
    ids.clear();
    const inThread = new Set((view?.pieces.get(id) || []).filter(p => p.thread === thread && p.entity).map(p => p.entity));
    for (const e of all) {
      if (inThread.has(e.id)) {
        ids.add(e.id);
        if (e.sentBy && entities.has(e.sentBy)) ids.add(e.sentBy);
      }
      if (e.sideChats?.some(c => inThread.has(c?.id))) ids.add(e.id);
    }
  }
  // With a buddy goes their area and what they sent, and what that sent on; with anybody whoever helps them.
  const goesAlong = (e) => ids.has(e.parentId) || (kind === 'buddy' && ids.size > 0 && (e.teamId === id || ids.has(e.sentBy)));
  for (let n = -1; n !== ids.size;) {
    n = ids.size;
    for (const e of all) if (!ids.has(e.id) && goesAlong(e)) ids.add(e.id);
  }
  return ids;
}

/**
 * One thing alone, as the office is now: { what, ids (whose), model (their areas and people, for the counters), counts }.
 * Null when nothing of it is in the office.
 */
export function onlyThis(what, model, view, now = Date.now()) {
  const ids = what && model ? membersOf(what, model, view) : new Set();
  if (!ids.size) return null;
  const entities = new Map();
  for (const id of ids) {
    const e = model.entities.get(id);
    // A buddy's wait that is counted with the tasks it came from counts here when none of those is.
    entities.set(id, e.coveredBy && !e.coveredBy.some((x) => ids.has(x)) ? { ...e, coveredBy: null } : e);
  }
  const teams = model.teams.filter((t) => t.members.some((id) => ids.has(id)));
  return { what, ids, model: { teams, entities }, counts: countPeople(teams, entities, now) };
}

/** What it is called ('' when it is gone). */
export function onlyName({ kind, id, thread, name }, model, view, t) {
  if (kind === 'req' && thread && name) return name;
  if (kind === 'req') return reqById(view, id)?.name || '';
  if (kind === 'buddy') return model.entities.get(id)?.name || '';
  const team = model.teams.find((x) => x.id === id);
  return team ? (team.kind === 'standalone' ? t('team_standalone') : team.kind === 'orca' ? t('team_orca') : team.title) : '';
}

/**
 * What is faded with everybody else: { things: the furniture (Set), areas: the teams (ids, Set) }. An area that is only partly
 * looked at keeps its name, the desks its people sit at and their own places; a desk for several goes with whoever is at it.
 */
export function fadedPlaces(layout, ids, teams) {
  const whole = new Set(teams.filter((t) => t.members.every((id) => ids.has(id))).map((t) => t.id));
  const places = [...layout.desks].filter(([id]) => ids.has(id)).map(([, d]) => d.desk);
  const kept = (f) => {
    if (f.owner) return ids.has(f.owner);
    if (f.places) return f.places.some((p) => ids.has(p.teamId)); // the buddies' bench: a buddy's area has the buddy's id
    // A desk in front of it: whose conversations sit there decides, not an area; an empty chair stays when nobody at the desk is faded.
    if (f.people) return f.type === 'chair' ? f.people.every((id) => ids.has(id)) : f.people.some((id) => ids.has(id));
    if (!f.teamId || whole.has(f.teamId)) return true;
    return f.type === 'sharedDesk' && places.some((d) => d.y === f.y && d.x >= f.x && d.x < f.x + f.w);
  };
  const things = new Set(layout.furniture.filter((f) => !kept(f)));
  const areas = new Set(teams.filter((t) => (t.kind === 'companion' ? !ids.has(t.id) : !t.members.some((id) => ids.has(id)))).map((t) => t.id));
  return { things, areas };
}
