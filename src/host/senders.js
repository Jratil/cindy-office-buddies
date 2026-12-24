// Where what is on the floor was sent from: the latest work somebody gave it (host/handed.js), else what it was opened for. Of
// the conversation a task was opened from only a short hash is kept (host/origins.js): what it is, the logic page looks up
// among the sessions it knows. From the titles of the buddies' chats in group chats it also tells which groups there are, for
// a Cindy that does not give the plugin its groups. In memory only.

import { originKey } from './origins.js';
import { STANDALONE_KINDS, chatOf, isLocal } from './sessions.js';
import { groupsFromChats } from '../requirements/groups.js';

const TITLE_MAX = 120;
const titleOf = (v) => (typeof v === 'string' ? v.slice(0, TITLE_MAX) : '');
/** A row that Cindy still has: an archived one is only put away. */
const there = (r) => !r.hiddenAt && (!r.status || r.status === 'active' || r.status === 'archived');

export class Senders {
  /**
   * `tracker`: SessionTracker; `projects()`: the projects with their tasks; `projectOf(row)`: the path of the one a session is in, '' for none;
   * `history`: HistoryScan, for what is older; `handed`: HandedWork; `now()`.
   */
  constructor({ tracker, projects, projectOf = () => '', history, handed, now }) {
    Object.assign(this, { tracker, projects, projectOf, history, handed, now });
    this.past = null; // the whole session list by key, and which reading of it that is
    this.renew();
  }

  /** The lists may have changed: gone through again when next asked. */
  renew() {
    this.latest = null; // what the polls know, by key
    this.tasks = null; // and the projects' tasks
  }

  /** The session of a key: { id, title, chat (chatOf), companionId }, or null. The latest lists first; the projects, until the whole list was read. */
  find(key) {
    if (!key) return null;
    if (!this.latest) {
      this.latest = new Map();
      for (const [id, { row }] of this.tracker.rows) this.latest.set(originKey(id), { id, title: titleOf(row.title), chat: chatOf(row), companionId: chatOf(row) ? row.companion.id : '' });
    }
    return this.latest.get(key) || this.older(key) || this.task(key);
  }

  older(key) {
    const { records, recentAt } = this.history;
    if (!this.past || this.past.records !== records || this.past.at !== recentAt) {
      this.past = { records, at: recentAt, map: new Map() };
      for (const r of records.values()) this.past.map.set(originKey(r.id), r);
    }
    const r = this.past.map.get(key);
    return r ? { id: r.id, title: r.title, chat: r.chat, companionId: r.chat ? r.buddy : '' } : null;
  }

  task(key) {
    if (!this.tasks) {
      this.tasks = new Map();
      for (const p of this.projects()) for (const t of p.tasks || []) this.tasks.set(originKey(t.id), { id: t.id, title: titleOf(t.title), chat: '', companionId: '' });
    }
    return this.tasks.get(key) || null;
  }

  /** The session of a key as the conversation `id` was sent from: not when it is the buddy's own with the owner, or `id` itself. */
  cameFrom(key, id) {
    const s = this.find(key);
    return s && s.chat !== 'main' && s.id !== id ? s : null;
  }

  /**
   * Where something was sent from: that conversation, { id, title, chat, companionId }, with `group` ({ key, name }) when Cindy
   * named the group chat itself (`id` is then '' when it came from no conversation); null when it is not known, or the buddy's
   * own with the owner. Of work given to what was there already (`handed: true`, `at` when) always who gave it: at least their `companionId`.
   */
  of(id) {
    const given = this.handed.of(id, this.now()); // only of this computer's: its ids are the rows'
    const chat = this.cameFrom(given ? given.sessionId && originKey(given.sessionId) : this.tracker.senderKey(id), id);
    const group = given ? given.group : this.tracker.groups.get(id);
    if (!given && !group) return chat;
    return {
      ...(chat || { id: '', title: '', chat: '', companionId: '' }),
      ...(group ? { group } : {}),
      ...(given ? { handed: true, at: given.at, companionId: given.companionId || (chat && chat.companionId) || '' } : {}),
    };
  }

  /** A session's id as the rows have it, from one named by a session of the computer `row` is of. */
  idFor(row, id) {
    return isLocal(row) || id.includes('::') ? id : `${row.deviceId}::${id}`;
  }

  /**
   * Where a team's worker belongs, for its item: by its lead, a task or conversation (`parentId`) or a buddy in one of their
   * chats (`parentCompanionId`, `helps`). Where it is in case the lead is not in the office: among the conversations (`alone`), or
   * at a desk of the `project` it works in; there at once when nobody started it, or nobody can tell so far. undefined: not to
   * be drawn, in the moment before it was asked about.
   */
  workerPlace(id, e) {
    const named = typeof e.row.parentSessionId === 'string' ? e.row.parentSessionId : '';
    if (!named && !this.tracker.originKnown(id) && !this.tracker.originOpen(id)) return undefined;
    const key = named ? originKey(this.idFor(e.row, named)) : this.tracker.senderKey(id);
    // Of a lead in none of the lists its own id, or else the key, which is nobody's id.
    const lead = this.find(key) || { id: named ? this.idFor(e.row, named) : key };
    const alone = STANDALONE_KINDS.includes(e.alone) ? e.alone : undefined;
    const project = (e.alone === 'observed' && this.projectOf(e.row)) || undefined;
    if (!lead.id || lead.id === id) return alone ? { kind: alone } : project && { project };
    if (!lead.companionId) return { role: 'worker', alone, project, parentId: lead.id };
    return { role: 'worker', alone, project, parentCompanionId: lead.companionId, ...(lead.chat === 'main' ? {} : { helps: lead }) };
  }

  /** The group chats the buddies have been in, as their chats' titles name them (requirements/groups.js groupsFromChats). */
  groups() {
    const chats = new Map();
    for (const r of this.history.records.values()) if (r.chat === 'group') chats.set(r.id, { companionId: r.buddy, title: r.title, at: r.last });
    for (const [id, { row }] of this.tracker.rows) {
      if (chatOf(row) !== 'group') continue;
      if (there(row)) chats.set(id, { companionId: row.companion.id, title: titleOf(row.title), at: Date.parse(row.lastActivityAt || row.updatedAt || '') || 0 });
      else chats.delete(id);
    }
    return groupsFromChats([...chats.values()]);
  }
}
