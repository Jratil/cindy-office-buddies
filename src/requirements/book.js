// The logic page's side of the requirements, for whatever works on them there: handing them out, finding what came out of it, the
// tools an agent has for them. The list itself is in /kv, which the pages write too. What is longer, or names a conversation by its id,
// is in a file of the plugin's data folder, which only this page writes: what is to be done (`text`), whom it was handed to (`sends`)
// and what an agent said when its work was over (`report`).

import { isObj } from '../shared/util.js';
import { readKv, updateKv } from '../host/kvstore.js';
import { applyReqOp, validateRequirements } from './requirements.js';
import { cleanReqText, REQ_REPORT_MAX, REQ_SAY_MAX } from './message.js';
import { cleanGroupName } from './groups.js';

export const REQ_FILE = 'requirements.json';
export const SENDS_MAX = 5; // hand-outs kept of one: the latest
const LOST_MS = 24 * 3600 * 1000; // a text whose requirement is not in the list goes after this long: it may only be on its way there
const VERSION = 1;
const ID = /^[0-9a-z]{4,12}$/;
export const SEND_KINDS = ['buddy', 'group', 'chat', 'new'];

const short = (v, max) => (typeof v === 'string' && v.length > 0 && v.length <= max ? v : undefined);
const time = (v) => (Number.isFinite(v) && v > 0 ? Math.floor(v) : undefined);
const only = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined));

/**
 * One hand-out as it is kept, or null: { key (its request to Cindy), kind (SEND_KINDS), at, companionId (a buddy, or who was asked in the
 * group), group ({ key, name }), entity (the conversation, as the office calls it), project (its name, for a new one), sessionId (the
 * conversation it was put in), again, say (what the owner added, only until it got there: it may have to go once more), seenAt (it was
 * read there), messageId (of it in the group), endAt (answered), error (not sent, why) }.
 */
function sendOf(v) {
  if (!isObj(v) || !SEND_KINDS.includes(v.kind) || !time(v.at)) return null;
  const name = isObj(v.group) ? cleanGroupName(v.group.name) : '';
  return only({
    key: short(v.key, 200), kind: v.kind, at: time(v.at), companionId: short(v.companionId, 80), entity: short(v.entity, 220),
    group: name && short(v.group.key, 12) ? { key: v.group.key, name } : undefined,
    project: short(v.project, 200), sessionId: short(v.sessionId, 200), again: v.again === true || undefined,
    say: cleanReqText(v.say, REQ_SAY_MAX) || undefined,
    seenAt: time(v.seenAt), messageId: short(v.messageId, 200), endAt: time(v.endAt), error: short(v.error, 60),
  });
}

/**
 * What an agent said when the work was over: { text, at, companionId or entity (whose conversation it was), callId and sessionId (the card
 * that asks the owner there, which the next one takes the place of) }.
 */
function reportOf(v) {
  const text = isObj(v) ? cleanReqText(v.text, REQ_REPORT_MAX) : '';
  if (!text || !time(v.at)) return undefined;
  return only({ text, at: time(v.at), companionId: short(v.companionId, 80), entity: short(v.entity, 220), callId: short(v.callId, 200), sessionId: short(v.sessionId, 200) });
}

/** One requirement's part of the file: { at (last changed), text, textAt (when that was written), sends, report }. */
function itemOf(v) {
  if (!isObj(v)) return null;
  const sends = (Array.isArray(v.sends) ? v.sends : []).map(sendOf).filter(Boolean).slice(-SENDS_MAX);
  return { at: time(v.at) || 0, text: cleanReqText(v.text), sends, ...only({ textAt: time(v.textAt), report: reportOf(v.report) }) };
}

/** What the pages are told of one: no request keys, and no ids of Cindy's own. */
export const tellItem = ({ text, textAt, sends, report }) => ({
  text, ...(textAt ? { textAt } : {}), sends: sends.map(({ key, sessionId, messageId, ...said }) => said), ...(report ? { report: (({ callId, sessionId, ...said }) => said)(report) } : {}),
});

export class ReqBook {
  /**
   * `fetchFn`, `locks`: for /kv (host/kvstore.js); `file`: { read() → the parsed file or null, write(data) }; `now()`; `changed()`:
   * either part is another one now (`rev` of the list as changed here, `infoRev` of the file).
   */
  constructor({ fetchFn, locks = null, file, now = Date.now, changed = () => {} }) {
    Object.assign(this, { fetchFn, locks, file, now, changed, rev: 0, infoRev: 0, items: null, line: Promise.resolve() });
  }

  /** The list as it is in /kv now. */
  async list() {
    return this.fetchFn ? validateRequirements((await readKv(this.fetchFn)).requirements) : [];
  }

  /** These changes (requirements.js applyReqOp), merged into what is stored: { list, changed }. */
  async change(...ops) {
    let out = { list: [], changed: false };
    await updateKv((stored) => {
      const was = validateRequirements(stored.requirements);
      const list = ops.reduce((cur, op) => applyReqOp(cur, op), was);
      out = { list, changed: list !== was };
      return out.changed ? { requirements: list } : null;
    }, { fetchFn: this.fetchFn, locks: this.locks });
    if (out.changed) {
      this.rev++;
      this.changed();
    }
    return out;
  }

  /** One after another: each works on what the one before it left. */
  inLine(work) {
    const done = this.line.then(work);
    this.line = done.catch(() => {});
    return done;
  }

  async load() {
    if (this.items) return;
    let raw = null;
    try {
      raw = await this.file.read();
    } catch (e) {
      if (!(e instanceof SyntaxError)) throw e; // out of reach is not empty: nothing is written over it
    }
    const items = new Map();
    for (const [id, v] of Object.entries(isObj(raw) && raw.v === VERSION && isObj(raw.items) ? raw.items : {})) {
      const item = ID.test(id) && itemOf(v);
      if (item) items.set(id, item);
    }
    this.items = items;
  }

  /** Everything in the file: id → itemOf's. */
  info() {
    return this.inLine(async () => {
      await this.load();
      return new Map(this.items);
    });
  }

  /**
   * Changes one requirement's part: `edit(item)` gets it (an empty one when there is none) and returns the fields to change, or null.
   * What is in the list no more goes on the way. The part as it is then.
   */
  edit(id, edit) {
    return this.inLine(async () => {
      await this.load();
      const was = this.items.get(id) || { at: 0, text: '', sends: [] };
      const fields = ID.test(id) ? edit(was) : null;
      if (!fields) return was;
      const next = itemOf({ ...was, ...fields, at: this.now() });
      if (next.text !== was.text) next.textAt = next.at;
      if (JSON.stringify({ ...next, at: 0 }) === JSON.stringify({ ...was, at: 0 })) return was;
      const kept = new Set((await this.list()).map((q) => q.id));
      const items = new Map([...this.items].filter(([k, x]) => k === id || kept.has(k) || this.now() - x.at < LOST_MS));
      items.set(id, next);
      await this.file.write({ v: VERSION, items: Object.fromEntries(items) });
      this.items = items;
      this.infoRev++;
      this.changed();
      return next;
    });
  }
}
