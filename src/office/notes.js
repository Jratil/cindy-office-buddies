// The owner's notes on the whiteboard: a few short lines, ticked off or taken down by hand. Kept in /kv as `notes`, on this
// computer only: nothing sends them, and neither the group photo nor the report shows them. A change is an op, applied in the
// page at once and merged into what is stored under the lock the pages share, so that two windows' changes both land.

import { jsonBytes } from '../shared/util.js';
import { updateKv } from '../host/kvstore.js';
import { KV_BODY_MAX } from '../host/apphost.js';
import { nameLine } from '../requirements/groups.js';
import { newReqId } from '../requirements/requirements.js';
import { dayKey } from './cues.js';

export const NOTES_MAX = 8; // with NOTE_MAX about 3 KB of /kv at most
export const NOTE_MAX = 80; // characters of one

const ID = /^[0-9a-z]{4,12}$/;

export const cleanNote = (v) => nameLine(v, NOTE_MAX);

/** The notes in this list that count today, checked: one ticked off goes with the day it was ticked on (`done`, ms). */
export function validateNotes(v, now) {
  const out = [];
  for (const n of Array.isArray(v) ? v : []) {
    const text = n && typeof n === 'object' ? cleanNote(n.text) : '';
    const id = text && typeof n.id === 'string' && ID.test(n.id) ? n.id : '';
    const done = text && Number.isFinite(n.done) && n.done > 0 ? Math.floor(n.done) : 0;
    if (!id || out.length >= NOTES_MAX || out.some((x) => x.id === id) || (done && dayKey(done) !== dayKey(now))) continue;
    out.push(done ? { id, text, done } : { id, text });
  }
  return out;
}

export const openNotes = (list) => list.filter((n) => !n.done);

/**
 * One change; the same list back when it changes nothing (the note is gone, the board full).
 *  { kind: 'add', id, text }              at the end; on a full board in the place of the one ticked off first
 *  { kind: 'tick', id, on, now }
 *  { kind: 'remove', id }
 *  { kind: 'move', id, before }           before that one, or last (null)
 */
export function applyNoteOp(list, op) {
  const at = list.findIndex((n) => n.id === op.id);
  if (op.kind === 'add') {
    const text = cleanNote(op.text);
    const old = list.length < NOTES_MAX ? null : list.filter((n) => n.done).sort((a, b) => a.done - b.done)[0];
    if (!text || at >= 0 || old === undefined) return list;
    return [...list.filter((n) => n !== old), { id: op.id, text }];
  }
  if (at < 0) return list;
  const { id, text, done } = list[at];
  const rest = list.filter((n) => n.id !== id);
  if (op.kind === 'remove') return rest;
  if (op.kind === 'tick') return Boolean(done) === Boolean(op.on) ? list : list.map((n) => (n.id === id ? { id, text, ...(op.on ? { done: op.now } : {}) } : n));
  if (op.kind !== 'move') return list;
  const to = op.before === null ? rest.length : rest.findIndex((n) => n.id === op.before);
  return to < 0 || to === at ? list : [...rest.slice(0, to), list[at], ...rest.slice(to)];
}

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/** The notes of a page: the owner's, or the demo's own, which are in the page's memory only. */
export class Notes {
  /**
   * `host`: { demo (whether the demo is on), kv ({ fetchFn, locks }, null for nowhere to keep them), now (ms), changed(),
   * saved(): word for the other windows, full(): there is no room to keep them }
   */
  constructor(host) {
    // `unsaved`: the ops still to be written; `seq` goes up with every change and write, so that a read from before is dropped.
    Object.assign(this, { host, kept: [], demo: [], unsaved: [], writing: null, again: false, seq: 0 });
  }

  get list() { return validateNotes(this.host.demo ? this.demo : this.kept, this.host.now); }

  get open() { return openNotes(this.list); }

  newId() { return newReqId(this.host.now); }

  /** One change, applied and on its way to be kept. Whether it changed anything. */
  change(op) {
    const { host, list } = this;
    const next = applyNoteOp(list, op);
    if (next === list) return false;
    if (host.demo) this.demo = next;
    else {
      this.kept = next;
      this.seq++;
      if (host.kv) this.unsaved.push(op);
    }
    host.changed();
    if (!host.demo) this.save();
    return true;
  }

  /** What is stored, read with the rest of /kv (`seq`: this.seq as that began); what is not written yet goes on top. */
  take(stored, seq = this.seq) {
    if (this.writing || seq !== this.seq) return;
    const { now, demo } = this.host;
    const next = this.unsaved.reduce(applyNoteOp, validateNotes(stored, now));
    if (same(next, this.kept)) return;
    this.kept = next;
    if (!demo) this.host.changed();
  }

  /** Writes what is not kept yet, one write at a time. What fails, or has no room, stays in the page and goes with the next. */
  save() {
    const { kv } = this.host;
    if (!kv || !this.unsaved.length) return;
    if (this.writing) {
      this.again = true;
      return;
    }
    const ops = this.unsaved.slice();
    let merged = null;
    let full = false;
    this.writing = updateKv((stored) => {
      merged = ops.reduce(applyNoteOp, validateNotes(stored.notes, this.host.now));
      full = false;
      if (same(merged, stored.notes || [])) return null;
      // Never a write that leaves the whole object more than the title-bar view can write back; a smaller one always goes.
      const next = { ...stored, notes: merged };
      full = jsonBytes(next) > KV_BODY_MAX && jsonBytes(next) > jsonBytes(stored);
      return full ? null : { notes: merged.length ? merged : undefined };
    }, kv).then((written) => {
      if (full) return this.host.full();
      this.unsaved = this.unsaved.filter((op) => !ops.includes(op));
      if (written) this.host.saved();
    }, () => { merged = null; }).finally(() => {
      this.writing = null;
      this.seq++;
      if (merged && !full) this.take(merged); // with what another window had changed
      if (this.again) {
        this.again = false;
        this.save();
      }
    });
  }

  /** Settles once nothing is being written. */
  async settled() {
    while (this.writing) await this.writing;
  }
}
