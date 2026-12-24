// Who sent each task and from which conversation, kept so that the tags are there the moment the office opens. Only the
// buddy's id and short hashes of the task and of that conversation are kept: no titles, text or paths. The least recently
// seen go first. A failed lookup is never kept.

import { hashStr, isObj } from '../shared/util.js';

export const ORIGIN_MAX = 500;
export const ORIGIN_MAX_AGE_DAYS = 30;
const KEY_RE = /^[0-9a-z]{1,8}$/;
const BUDDY_RE = /^[A-Za-z0-9_.:-]{1,80}$/;
const DAY_MS = 24 * 3600 * 1000;
const MAX_BUDDIES = 200; // more and load() throws the whole list away
// This list's share of /kv, which takes 64 KB in all. 500 entries, each sent from somewhere, are about 16 K, 200 buddies with
// the longest ids as much again: past this the least recently seen stay out.
const MAX_JSON = 30000;
const VERSION = 2; // 1 did not have the conversation a task was sent from

export const originKey = (id) => (hashStr(String(id)) >>> 0).toString(36);
const dayOf = (ms) => Math.floor(ms / DAY_MS);

/** The stored form of some entries ([key, entry], most recently seen first): each buddy id once. */
function packOrigins(entries) {
  const buddies = [];
  const index = new Map();
  const items = {};
  for (const [k, e] of entries) {
    let n = 0;
    if (e.b) {
      if (!index.has(e.b)) {
        buddies.push(e.b);
        index.set(e.b, buddies.length);
      }
      n = index.get(e.b);
    }
    items[k] = e.old ? [n, e.d, 0] : e.s ? [n, e.d, e.s] : [n, e.d];
  }
  return { v: VERSION, buddies, items };
}

export class OriginStore {
  constructor() {
    // key → { b: buddy id ('' = not a buddy), s: the key of the conversation it was sent from ('' = none), old: that is still
    // to be looked up, d: day last seen, t: ms last seen (this run) }
    this.items = new Map();
    this.dirty = false;
  }

  /** { known, companionId } for a task id. */
  get(id) {
    const e = this.items.get(originKey(id));
    return e ? { known: true, companionId: e.b || null } : { known: false, companionId: null };
  }

  /** Where a task was sent from: { key: that conversation's originKey, '' for none; old: an earlier version did not ask }. */
  sender(id) {
    const e = this.items.get(originKey(id));
    return { key: e ? e.s : '', old: Boolean(e && e.old) };
  }

  /** A lookup that worked: the buddy who sent the task, or null when no buddy did, and the conversation (its id) it was sent from. */
  set(id, companionId, now, from = '') {
    const k = originKey(id);
    const b = typeof companionId === 'string' && BUDDY_RE.test(companionId) ? companionId : '';
    const s = from ? originKey(from) : '';
    const prev = this.items.get(k);
    if (!prev || prev.b !== b || prev.s !== s || prev.old || prev.d !== dayOf(now)) this.dirty = true;
    this.items.set(k, { b, s, old: false, d: dayOf(now), t: now });
    this.trim(now);
  }

  /** Tasks still on the floor: seen now (only a new day makes a change worth saving). */
  touch(ids, now) {
    const d = dayOf(now);
    for (const id of ids) {
      const e = this.items.get(originKey(id));
      if (!e) continue;
      e.t = now;
      if (e.d !== d) {
        e.d = d;
        this.dirty = true;
      }
    }
  }

  /** Drop entries not seen for too long, then the least recently seen beyond the cap. */
  trim(now) {
    const today = dayOf(now);
    for (const [k, e] of this.items) {
      if (today - e.d > ORIGIN_MAX_AGE_DAYS) {
        this.items.delete(k);
        this.dirty = true;
      }
    }
    if (this.items.size > ORIGIN_MAX) {
      const old = [...this.items.entries()].sort((a, b) => a[1].d - b[1].d || (a[1].t || 0) - (b[1].t || 0));
      for (const [k] of old.slice(0, this.items.size - ORIGIN_MAX)) this.items.delete(k);
      this.dirty = true;
    }
  }

  /**
   * The stored form: { v: 2, buddies: [ids], items: { key: [buddy number (0 = not a buddy), day, the key of the conversation it
   * was sent from (left out for none, 0 when still to be looked up)] } }.
   */
  toJSON() {
    const entries = [...this.items.entries()].sort((a, b) => b[1].d - a[1].d || (b[1].t || 0) - (a[1].t || 0));
    // Within its share of /kv, and no more buddies than load() takes: the most recently seen stay.
    let n = entries.length;
    let out = packOrigins(entries);
    while (n > 0 && (out.buddies.length > MAX_BUDDIES || JSON.stringify(out).length > MAX_JSON)) {
      n = Math.floor(n * 0.9);
      out = packOrigins(entries.slice(0, n));
    }
    return out;
  }

  /**
   * Load what was stored, by an earlier version too. A wrong shape is thrown away whole (everything is looked up again);
   * single bad entries are skipped. Returns how many entries were kept.
   */
  load(raw, now) {
    this.items.clear();
    this.dirty = false;
    if (!isObj(raw) || (raw.v !== 1 && raw.v !== VERSION)) return 0;
    const before = raw.v !== VERSION;
    const { buddies, items } = raw;
    if (!Array.isArray(buddies) || buddies.length > MAX_BUDDIES || !isObj(items)) return 0;
    if (!buddies.every((b) => typeof b === 'string' && BUDDY_RE.test(b))) return 0;
    const today = dayOf(now);
    let n = 0;
    for (const [k, v] of Object.entries(items)) {
      if (n >= ORIGIN_MAX * 2) break;
      if (!KEY_RE.test(k) || !Array.isArray(v) || v.length < 2 || v.length > (before ? 2 : 3)) continue;
      const [bi, d, from = ''] = v;
      if (from !== 0 && from !== '' && !(typeof from === 'string' && KEY_RE.test(from))) continue;
      if (!Number.isInteger(bi) || bi < 0 || bi > buddies.length) continue;
      if (!Number.isInteger(d) || d > today + 1 || today - d > ORIGIN_MAX_AGE_DAYS) continue;
      this.items.set(k, { b: bi ? buddies[bi - 1] : '', s: from || '', old: before || from === 0, d, t: 0 });
      n++;
    }
    this.trim(now);
    this.dirty = false;
    return this.items.size;
  }
}
