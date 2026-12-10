// Who sent each task (owner's choice, 2026-12-07: "要" — keep it), so the "X派" tags are there the
// moment the office opens instead of after a round of lookups. Only a hashed task key and the
// buddy's id are kept (or "not a buddy"); no titles, text or paths. At most ORIGIN_MAX entries;
// the least recently seen go first, and entries not seen for ORIGIN_MAX_AGE_DAYS are dropped.
// A failed lookup is never kept. Pure, so it can be tested.

import { hashStr } from './util.js';

export const ORIGIN_MAX = 500;
export const ORIGIN_MAX_AGE_DAYS = 30;
const KEY_RE = /^[0-9a-z]{1,8}$/;
const BUDDY_RE = /^[A-Za-z0-9_.:-]{1,80}$/;
const DAY_MS = 24 * 3600 * 1000;
const MAX_BUDDIES = 200; // more and load() throws the whole list away
// This list's share of /kv: the host takes at most 64 KB for the whole object, which also holds the
// custom looks (customstore.js, at most 28000) and the view's switches and order. 500 entries cannot
// get near it: an entry takes about 22 chars, and the worst case, 500 entries from 200 buddies with
// 80-char ids, about 28 K.
const MAX_JSON = 30000;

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
    items[k] = [n, e.d];
  }
  return { v: 1, buddies, items };
}

export class OriginStore {
  constructor(max = ORIGIN_MAX, maxAgeDays = ORIGIN_MAX_AGE_DAYS) {
    this.max = max;
    this.maxAgeDays = maxAgeDays;
    this.items = new Map(); // key → { b: buddy id ('' = not a buddy), d: day last seen, t: ms last seen (this run) }
    this.dirty = false;
  }

  /** { known, companionId } for a task id. */
  get(id) {
    const e = this.items.get(originKey(id));
    return e ? { known: true, companionId: e.b || null } : { known: false, companionId: null };
  }

  /** A lookup that worked: the buddy who sent the task, or null when no buddy did. */
  set(id, companionId, now) {
    const k = originKey(id);
    const b = typeof companionId === 'string' && BUDDY_RE.test(companionId) ? companionId : '';
    const prev = this.items.get(k);
    if (!prev || prev.b !== b || prev.d !== dayOf(now)) this.dirty = true;
    this.items.set(k, { b, d: dayOf(now), t: now });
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
      if (today - e.d > this.maxAgeDays) {
        this.items.delete(k);
        this.dirty = true;
      }
    }
    if (this.items.size > this.max) {
      const old = [...this.items.entries()].sort((a, b) => a[1].d - b[1].d || (a[1].t || 0) - (b[1].t || 0));
      for (const [k] of old.slice(0, this.items.size - this.max)) this.items.delete(k);
      this.dirty = true;
    }
  }

  /** The stored form: { v: 1, buddies: [ids], items: { key: [buddy number (0 = not a buddy), day] } }. */
  toJSON() {
    const entries = [...this.items.entries()].sort((a, b) => b[1].d - a[1].d || (b[1].t || 0) - (a[1].t || 0));
    // Never let it grow past its share of /kv, nor past the buddies load() takes: keep the most
    // recently seen. The buddy list is made again each time, so it only names buddies still kept.
    let n = entries.length;
    let out = packOrigins(entries);
    while (n > 0 && (out.buddies.length > MAX_BUDDIES || JSON.stringify(out).length > MAX_JSON)) {
      n = Math.floor(n * 0.9);
      out = packOrigins(entries.slice(0, n));
    }
    return out;
  }

  /**
   * Load what was stored. A wrong shape is thrown away whole (everything is looked up again);
   * single bad entries are skipped. Returns how many entries were kept.
   */
  load(raw, now) {
    this.items.clear();
    this.dirty = false;
    if (!raw || typeof raw !== 'object' || Array.isArray(raw) || raw.v !== 1) return 0;
    const { buddies, items } = raw;
    if (!Array.isArray(buddies) || buddies.length > MAX_BUDDIES || !items || typeof items !== 'object' || Array.isArray(items)) return 0;
    if (!buddies.every((b) => typeof b === 'string' && BUDDY_RE.test(b))) return 0;
    const today = dayOf(now);
    let n = 0;
    for (const [k, v] of Object.entries(items)) {
      if (n >= this.max * 2) break;
      if (!KEY_RE.test(k) || !Array.isArray(v) || v.length !== 2) continue;
      const [bi, d] = v;
      if (!Number.isInteger(bi) || bi < 0 || bi > buddies.length) continue;
      if (!Number.isInteger(d) || d > today + 1 || today - d > this.maxAgeDays) continue;
      this.items.set(k, { b: bi ? buddies[bi - 1] : '', d, t: 0 });
      n++;
    }
    this.trim(now);
    this.dirty = false;
    return this.items.size;
  }
}
