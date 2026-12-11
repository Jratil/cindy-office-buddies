// Custom looks kept in the plugin's one /kv object (owner, 2026-12-10: custom looks for buddies).
// Only the office frames are kept, never the uploaded picture: per look its colours once and each
// given frame as one colour number per pixel, deflated. Poses made from the standing pictures
// (custom.js frameFor) are made again when drawing, so they are never kept. /kv can be edited by
// hand and is shared with other code, so everything read back is checked before it is drawn.
//
// Every look kept is the owner's to put on anyone again (owner, 2026-12-10: 「现在上传过的形象展示不
// 出来，比如我传了 10 个形象，当相对某个换形象时，希望能看到历史形象直接换上去……把雨衣女孩也作为一个默认
// 形象」), next to the looks that come with the plugin (lookpresets.js). Two fields:
//   lookLibrary: { [id]: look } — the owner's looks, each once: the stored form below, plus n (its
//     name, at most 40 chars) and t (the day it was added, days since 1970) when there are. The id
//     is made from the pictures (libraryId), so the same picture saved twice is one look.
//   looks: { [look key]: ref } — who wears what (a buddy's companion id, or 'area:…', model.js
//     lookKeyOf): 'u:<id>' for a look of the library, 'preset:<id>' for one that comes with the
//     plugin. Until 2026-12-10 the value was the look itself; such a value is moved into the
//     library when read (looksFromStore) and stored that way by the next change.
// Taking a look off leaves it in the library; it goes only when deleted, and not while anyone wears
// it. Both fields share LOOKS_BUDGET; the looks that come with the plugin take none of it.
//
// Stored form of a look: { v: 1, k: 'three' | 'full', o: 1 only when the frames carry the
// picture's own outline (the office then adds none), p: 'rrggbb…' (the colours: pixel value 0 is
// transparent, value i the i-th colour), m: which of the 28 pictures are kept (bit s for slot s),
// f: base64 of the deflated (raw) pixel values of those pictures, 24×36 each, in slot order }.

import { PixelBuffer, CHAR_W, CHAR_H } from './sprites.js';
import { SLOT_COUNT, THREE, KINDS } from './custom.js';
import { PRESET_REF, presetById } from './lookpresets.js';
import { updateKv } from './kvstore.js';

/**
 * What all custom looks may take together: the JSON of both fields, in UTF-8 bytes (chars, but for
 * a name that is not ASCII). With the logic page's "who sent this task" results (origins.js, at
 * most 30000) and the view's switches and order (under 2 K), the whole /kv object stays well under
 * the 64 KB the host accepts.
 */
export const LOOKS_BUDGET = 28000;

/** Saved-look references to a look of the owner's library are this prefix and its id. */
export const LIBRARY_REF = 'u:';

const VERSION = 1;
const FRAME_PX = CHAR_W * CHAR_H; // pixel values per picture
const MAX_COLORS = 255; // pixel values are bytes and 0 is transparent
const ID_RE = /^[A-Za-z0-9_.:-]{1,80}$/; // a look key or library id: the shape origins.js keeps for buddy ids
const HEX_RE = /^(?:[0-9a-f]{6})+$/;
const B64_RE = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;
const FIELDS = ['f', 'k', 'm', 'p', 'v']; // sorted; 'o' (only ever 1) may come too
const META = ['n', 't']; // what a look of the library has besides the stored form
const ALL_SLOTS = 2 ** SLOT_COUNT - 1;
const STANDING = THREE.reduce((m, s) => m | (1 << s), 0);
const NAME_MAX = 40; // chars (code points) of a look's name
const DAY_MS = 24 * 3600 * 1000;
const LONE_RE = /[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g; // half a character
const BIDI_RE = /[\u202a-\u202e\u2066-\u2069]/g; // would turn the text around it

const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const isMap = (o) => Boolean(o) && typeof o === 'object' && !Array.isArray(o);

/** A look key or library id ('__proto__' would set the object's prototype instead of a key). */
function validId(id) {
  return typeof id === 'string' && id !== '__proto__' && ID_RE.test(id);
}

/**
 * Whether a stored look has exactly the stored form's fields and types, besides `extra` (checked
 * by whoever allows them): a known version and kind, 1–255 colours, the three standing pictures
 * kept (a three-view keeps only those), pixel data no longer than the budget. The pixels themselves
 * are checked by decodeLook.
 */
function shapeOk(o, extra = []) {
  if (!isMap(o)) return false;
  const keys = Object.keys(o).filter((k) => k !== 'o' && !extra.includes(k)).sort();
  if (keys.length !== FIELDS.length || keys.some((k, i) => k !== FIELDS[i])) return false;
  if (Object.prototype.hasOwnProperty.call(o, 'o') && o.o !== 1) return false;
  const { v, k, p, m, f } = o;
  if (v !== VERSION || !KINDS.includes(k)) return false;
  if (typeof p !== 'string' || !p.length || p.length > 6 * MAX_COLORS || p.length % 6 || !HEX_RE.test(p)) return false;
  if (!Number.isInteger(m) || m < 0 || m > ALL_SLOTS || (m & STANDING) !== STANDING) return false;
  if (k === 'three' && m !== STANDING) return false;
  return typeof f === 'string' && f.length > 0 && f.length <= LOOKS_BUDGET && f.length % 4 === 0 && B64_RE.test(f);
}

/** A copy with the stored form's fields only, in its order. */
function copyLook(o) {
  return o.o === 1 ? { v: o.v, k: o.k, o: 1, p: o.p, m: o.m, f: o.f } : { v: o.v, k: o.k, p: o.p, m: o.m, f: o.f };
}

/** The slots a mask keeps, in slot order (the order their pixels are stored in). */
function slotsIn(m) {
  const out = [];
  for (let s = 0; s < SLOT_COUNT; s++) if (m & (1 << s)) out.push(s);
  return out;
}

/** Whether each standing picture is there and shows something (an empty one draws nobody). */
function standingOk(px, slots) {
  return THREE.every((s) => {
    const n = slots.indexOf(s);
    return n >= 0 && px.subarray(n * FRAME_PX, (n + 1) * FRAME_PX).some((v) => v !== 0);
  });
}

function isFrame(f) {
  return Boolean(f && f.w === CHAR_W && f.h === CHAR_H && f.data && f.data.length === FRAME_PX * 4);
}

function toBase64(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

function fromBase64(text) {
  const s = atob(text);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

/**
 * Bytes through a CompressionStream or DecompressionStream (in Chromium and Node alike). Null as
 * soon as the output passes `max` bytes, so a small hostile input cannot inflate into a huge one.
 */
async function pump(stream, bytes, max) {
  const writer = stream.writable.getWriter();
  // Not awaited: reading below pulls the bytes through, and a failure shows there.
  writer.write(bytes).catch(() => {});
  writer.close().catch(() => {});
  const reader = stream.readable.getReader();
  const parts = [];
  let n = 0;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    n += value.length;
    if (n > max) {
      reader.cancel().catch(() => {});
      return null;
    }
    parts.push(value);
  }
  const out = new Uint8Array(n);
  let o = 0;
  for (const part of parts) {
    out.set(part, o);
    o += part.length;
  }
  return out;
}

/**
 * The stored form of a look: convertPicture's frames (28 slots, null where not given), kind and
 * { outlined } (the frames carry the picture's own outline). Only the pictures given are kept,
 * never made ones; a three-view keeps only its three. A pixel is opaque from alpha 128 (the frames
 * hold 0 or 255). Null when it cannot be kept: an unknown kind, a standing picture missing or
 * empty, a frame that is not 24×36, more than 255 colours.
 */
export async function encodeLook(frames, kind, opts = {}) {
  try {
    const outlined = Boolean(opts) && opts.outlined === true;
    if (!KINDS.includes(kind) || !Array.isArray(frames) || frames.length !== SLOT_COUNT) return null;
    const slots = [];
    for (let s = 0; s < SLOT_COUNT; s++) {
      if (!frames[s] || (kind === 'three' && !THREE.includes(s))) continue;
      if (!isFrame(frames[s])) return null;
      slots.push(s);
    }
    const colors = new Map(); // 0xrrggbb → pixel value
    const px = new Uint8Array(slots.length * FRAME_PX);
    for (let n = 0; n < slots.length; n++) {
      const d = frames[slots[n]].data;
      for (let i = 0; i < FRAME_PX; i++) {
        if (d[i * 4 + 3] < 128) continue;
        const c = (d[i * 4] << 16) | (d[i * 4 + 1] << 8) | d[i * 4 + 2];
        if (!colors.has(c)) {
          if (colors.size === MAX_COLORS) return null;
          colors.set(c, colors.size + 1);
        }
        px[n * FRAME_PX + i] = colors.get(c);
      }
    }
    if (!standingOk(px, slots)) return null;
    const p = [...colors.keys()].map((c) => c.toString(16).padStart(6, '0')).join('');
    const m = slots.reduce((acc, s) => acc | (1 << s), 0);
    const f = toBase64(await pump(new CompressionStream('deflate-raw'), px, Infinity));
    return copyLook({ v: VERSION, k: kind, o: outlined ? 1 : 0, p, m, f });
  } catch (_) {
    return null;
  }
}

/**
 * A stored look back as { kind, outlined, frames } (28 slots, null where not kept; custom.js
 * frameFor makes the rest), or null when anything about it is off: the shape, the pixel data's
 * length once inflated, a colour number past the colours, an empty standing picture. Never throws:
 * /kv is not trusted.
 */
export async function decodeLook(obj) {
  try {
    if (!shapeOk(obj)) return null;
    const slots = slotsIn(obj.m);
    const want = slots.length * FRAME_PX;
    const px = await pump(new DecompressionStream('deflate-raw'), fromBase64(obj.f), want);
    if (!px || px.length !== want || !standingOk(px, slots)) return null;
    const colors = [];
    for (let i = 0; i < obj.p.length; i += 6) colors.push(parseInt(obj.p.slice(i, i + 6), 16));
    const frames = new Array(SLOT_COUNT).fill(null);
    for (let n = 0; n < slots.length; n++) {
      const buf = new PixelBuffer(CHAR_W, CHAR_H);
      for (let i = 0; i < FRAME_PX; i++) {
        const v = px[n * FRAME_PX + i];
        if (!v) continue;
        if (v > colors.length) return null;
        const c = colors[v - 1];
        buf.data[i * 4] = c >> 16;
        buf.data[i * 4 + 1] = (c >> 8) & 255;
        buf.data[i * 4 + 2] = c & 255;
        buf.data[i * 4 + 3] = 255;
      }
      frames[slots[n]] = buf;
    }
    return { kind: obj.k, outlined: obj.o === 1, frames };
  } catch (_) {
    return null;
  }
}

/** Chars a stored look takes in /kv (its JSON). */
export function lookSize(obj) {
  return obj && typeof obj === 'object' ? JSON.stringify(obj).length : 0;
}

// ── The library ─────────────────────────────────────────────────────────────────────────────

/** A look's name as kept: one line, trimmed, at most NAME_MAX chars; '' for none. */
function cleanName(x) {
  if (typeof x !== 'string') return '';
  const s = x.slice(0, 1000).replace(LONE_RE, '\ufffd').replace(BIDI_RE, '').replace(/[\s\p{Cc}]+/gu, ' ').trim();
  return Array.from(s).slice(0, NAME_MAX).join('').trim();
}

/** A look of the library: the stored form, then its name and the day it was added when there are. */
function entryOf(look, name, day) {
  const e = copyLook(look);
  if (name) e.n = name;
  if (Number.isSafeInteger(day) && day >= 0) e.t = day;
  return e;
}

/** A look of the library as read back, or null when the look is off (a bad name or day is only left out). */
function readEntry(o) {
  if (!shapeOk(o, META)) return null;
  return entryOf(o, cleanName(own(o, 'n') ? o.n : ''), own(o, 't') ? o.t : null);
}

/** Whether two looks have the same pictures (names and days aside). */
function sameLook(a, b) {
  return a.v === b.v && a.k === b.k && (a.o === 1) === (b.o === 1) && a.p === b.p && a.m === b.m && a.f === b.f;
}

/** cyrb53 (bryc, public domain): a 53-bit hash of a string. */
function hash53(str) {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507);
  h1 ^= Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507);
  h2 ^= Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return 4294967296 * (2097151 & h2) + (h1 >>> 0);
}

/**
 * The id of a look in the library: 'L' and 11 base-36 digits of a hash of its kind, outline flag,
 * colours, which pictures and their pixels, so the same picture saved twice is one look. A look of
 * the library gives the same id (its name and day do not count). Null for anything that is not a
 * look. Never throws.
 */
export function libraryId(obj) {
  try {
    if (!shapeOk(obj, META)) return null;
    return 'L' + hash53([obj.k, obj.o === 1 ? 1 : 0, obj.p, obj.m, obj.f].join('|')).toString(36).padStart(11, '0');
  } catch (_) {
    return null;
  }
}

/**
 * The id a look takes in the library: that of the same pictures when they are there already (by
 * their own id, or one given another way), else its own; should a different look hold that one
 * (edited by hand, or a chance in 2^53) the first free `<id>-2`, `<id>-3`….
 */
function placeIn(library, look) {
  const first = libraryId(look);
  if (own(library, first) && sameLook(library[first], look)) return first;
  const same = Object.keys(library).find((id) => sameLook(library[id], look));
  if (same) return same;
  let id = first;
  for (let n = 2; own(library, id); n++) id = `${first}-${n}`;
  return id;
}

/** The library id a ref names ('u:<id>'), or null. */
function refId(ref) {
  if (typeof ref !== 'string' || !ref.startsWith(LIBRARY_REF)) return null;
  const id = ref.slice(LIBRARY_REF.length);
  return validId(id) ? id : null;
}

/** The look that comes with the plugin a ref names ('preset:<id>'), or null. */
function presetLook(ref) {
  if (typeof ref !== 'string' || !ref.startsWith(PRESET_REF)) return null;
  const p = presetById(ref.slice(PRESET_REF.length));
  return p && shapeOk(p.look) ? p.look : null;
}

/**
 * The stored look to decode (decodeLook) for a ref, { v, k, o?, p, m, f }: 'u:<id>' from the
 * library given (as looksFromStore gives it), 'preset:<id>' from the looks that come with the
 * plugin (no library needed). Null when there is no such look. Never throws.
 */
export function resolveLook(ref, library) {
  try {
    const preset = presetLook(ref);
    if (preset) return copyLook(preset);
    const id = refId(ref);
    if (!id || !isMap(library) || !own(library, id) || !shapeOk(library[id], META)) return null;
    return copyLook(library[id]);
  } catch (_) {
    return null;
  }
}

/** UTF-8 bytes of JSON text (well-formed: JSON.stringify writes half characters as \u escapes). */
function bytesOf(json) {
  let n = json.length;
  for (let i = 0; i < json.length; i++) {
    const c = json.charCodeAt(i);
    if (c >= 0x80) n += c < 0x800 || (c >= 0xd800 && c < 0xe000) ? 1 : 2;
  }
  return n;
}

/** What one field takes in /kv: its JSON, or nothing when it is empty (it is not written then). */
const fieldSize = (o) => (Object.keys(o).length ? bytesOf(JSON.stringify(o)) : 0);

/** What the looks take of LOOKS_BUDGET: who wears what and the library. */
const roomOf = (assign, library) => fieldSize(assign) + fieldSize(library);

/**
 * The looks within LOOKS_BUDGET. Over it (edited by hand, or a later version allows less), who
 * wears what comes first, in key order, each with its look while they fit; then the rest of the
 * library, in id order while it fits. Every page keeps the same ones, whatever the stored order;
 * they stay in that order.
 */
function fit(assign, library) {
  if (roomOf(assign, library) <= LOOKS_BUDGET) return { assign, library };
  const add = (count, key, value) => (count ? 1 : 2) + bytesOf(JSON.stringify(key)) + 1 + bytesOf(JSON.stringify(value));
  const worn = new Set();
  const kept = new Set();
  let used = 0;
  for (const key of Object.keys(assign).sort()) {
    const id = refId(assign[key]);
    let more = add(worn.size, key, assign[key]);
    if (id && !kept.has(id)) more += add(kept.size, id, library[id]);
    if (used + more > LOOKS_BUDGET) continue;
    worn.add(key);
    if (id) kept.add(id);
    used += more;
  }
  for (const id of Object.keys(library).sort()) {
    if (kept.has(id)) continue;
    const more = add(kept.size, id, library[id]);
    if (used + more > LOOKS_BUDGET) continue;
    kept.add(id);
    used += more;
  }
  const only = (o, keep) => Object.fromEntries(Object.entries(o).filter(([k]) => keep.has(k)));
  return { assign: only(assign, worn), library: only(library, kept) };
}

/**
 * The looks kept in /kv (the whole object), checked: { assign: { [look key]: ref }, library: { [id]:
 * look with its n and t } }. Keys, ids and looks of the wrong shape are dropped (the pixels are
 * checked when decoded), and so are refs to a look the library does not have or the plugin does not
 * come with. A look stored the old way (the look itself under the key) is moved into the library —
 * the same pictures once — and the key given its ref. Over the budget, the same ones are kept on
 * every page (fit). Pure; never throws.
 */
export function looksFromStore(kv) {
  try {
    if (!isMap(kv)) return { assign: {}, library: {} };
    const rawLibrary = own(kv, 'lookLibrary') && isMap(kv.lookLibrary) ? kv.lookLibrary : {};
    const rawAssign = own(kv, 'looks') && isMap(kv.looks) ? kv.looks : {};
    const library = {};
    for (const id of Object.keys(rawLibrary)) {
      const e = validId(id) ? readEntry(rawLibrary[id]) : null;
      if (e) library[id] = e;
    }
    // In key order, so every page gives the same pictures the same id.
    const moved = new Map();
    for (const key of Object.keys(rawAssign).sort()) {
      if (!validId(key) || !shapeOk(rawAssign[key])) continue;
      const look = copyLook(rawAssign[key]);
      const id = placeIn(library, look);
      if (!own(library, id)) library[id] = look;
      moved.set(key, LIBRARY_REF + id);
    }
    const assign = {};
    for (const key of Object.keys(rawAssign)) {
      if (!validId(key)) continue;
      const ref = moved.has(key) ? moved.get(key) : rawAssign[key];
      const id = refId(ref);
      if (id ? own(library, id) : presetLook(ref)) assign[key] = ref;
    }
    return fit(assign, library);
  } catch (_) {
    return { assign: {}, library: {} };
  }
}

/**
 * Change the looks inside the lock the plugin's pages share, against what is stored at that moment
 * (two windows at once cannot pass the budget together): read /kv, take its looks as looksFromStore
 * does, let fn(assign, library) change them, and write both fields back (an empty one is removed;
 * the rest of /kv is kept) unless fn refuses: then nothing is written. Returns fn's result, or
 * { ok: false, code: 'kv' } when /kv cannot be read or written.
 */
async function change(fn, { fetchFn, locks }) {
  let res = null;
  try {
    await updateKv((cur) => {
      const { assign, library } = looksFromStore(cur);
      res = fn(assign, library);
      if (!res.ok) return null;
      return {
        looks: Object.keys(assign).length ? assign : undefined,
        lookLibrary: Object.keys(library).length ? library : undefined,
      };
    }, { fetchFn, locks });
  } catch (_) {
    return { ok: false, code: 'kv' };
  }
  return res || { ok: false, code: 'kv' };
}

/** What a save asks for, checked before /kv is read: { ok, ref } (null takes the look off) or { ok, look, name }. */
function saveInput(input) {
  if (input === null) return { ok: true, ref: null };
  if (!isMap(input) || own(input, 'ref') === own(input, 'look')) return { ok: false, code: 'look' };
  if (own(input, 'ref')) return refId(input.ref) || presetLook(input.ref) ? { ok: true, ref: input.ref } : { ok: false, code: 'ref' };
  if (!shapeOk(input.look)) return { ok: false, code: 'look' };
  return { ok: true, look: copyLook(input.look), name: cleanName(own(input, 'name') ? input.name : '') };
}

const budgetFull = (used, after) => ({ ok: false, code: 'budget', used, need: after - used, budget: LOOKS_BUDGET });

/**
 * Change what one look key wears, in /kv. input:
 *   null — its look comes off (the office's own little person again); the look stays in the library.
 *   { ref } — it puts on a look of the library ('u:<id>') or one that comes with the plugin ('preset:<id>').
 *   { look, name? } — a look as encodeLook makes it goes into the library and is put on. The same
 *     pictures as a look there already are that look: a name given replaces its name, an empty one
 *     keeps it. A new look is dated `now` (ms; the day is kept).
 * Done inside the lock the plugin's pages share (change); looks stored the old way are moved into
 * the library on the way. Returns { ok: true, ref (null when taken off), assign, library } (as
 * looksFromStore gives them), or { ok: false, code }: 'budget' (it would not fit: used = what the
 * looks take without this key's ref, need = what this adds, budget), 'id' (a bad look key), 'look'
 * (a bad input or look), 'ref' (a bad ref, or a library look that is not there now), 'kv' (/kv
 * cannot be read or written). A bad input, or a look too big even for an empty store, never reaches
 * /kv. Never throws.
 */
export async function saveLook(targetKey, input, { fetchFn, locks = null, now } = {}) {
  if (!validId(targetKey)) return { ok: false, code: 'id' };
  let want;
  try {
    want = saveInput(input);
  } catch (_) {
    want = { ok: false, code: 'look' };
  }
  if (!want.ok) return want;
  const day = Math.floor((Number.isFinite(now) ? now : Date.now()) / DAY_MS);
  if (want.look) {
    const id = libraryId(want.look);
    const alone = roomOf({ [targetKey]: LIBRARY_REF + id }, { [id]: entryOf(want.look, want.name, day) });
    if (alone > LOOKS_BUDGET) return budgetFull(0, alone);
  }
  return change((assign, library) => {
    const others = { ...assign };
    delete others[targetKey];
    const used = roomOf(others, library);
    let ref = want.ref;
    if (want.look) {
      const id = placeIn(library, want.look);
      const old = own(library, id) ? library[id] : null;
      library[id] = entryOf(want.look, want.name || (old && old.n), old && old.t !== undefined ? old.t : day);
      ref = LIBRARY_REF + id;
    } else if (refId(ref) && !own(library, refId(ref))) {
      return { ok: false, code: 'ref' };
    }
    if (ref) assign[targetKey] = ref;
    else delete assign[targetKey];
    const after = roomOf(assign, library);
    if (after > LOOKS_BUDGET) return budgetFull(used, after);
    return { ok: true, ref, assign, library };
  }, { fetchFn, locks });
}

/**
 * Keep a look in the library without putting it on anyone (owner, 2026-12-10: 「生成形象后，现在只有
 * 换上或者取消的功能，要加个只保存到形象库的功能」). input: { look, name? } as saveLook takes it: the
 * same pictures as a look there already are that look (a name given replaces its name, an empty one
 * keeps it); a new look is dated `now`. Nobody's look changes. Returns { ok: true, ref ('u:<id>'),
 * kept (false when it was there already), assign, library }, or { ok: false, code }: 'budget'
 * (used, need, budget as saveLook gives them), 'look' (a bad input or look), 'kv'. Inside the
 * shared lock, like saveLook. Never throws.
 */
export async function keepLook(input, { fetchFn, locks = null, now } = {}) {
  let want;
  try {
    want = isMap(input) && own(input, 'look') && !own(input, 'ref') ? saveInput(input) : { ok: false, code: 'look' };
  } catch (_) {
    want = { ok: false, code: 'look' };
  }
  if (!want.ok) return want;
  const day = Math.floor((Number.isFinite(now) ? now : Date.now()) / DAY_MS);
  const alone = roomOf({}, { [libraryId(want.look)]: entryOf(want.look, want.name, day) });
  if (alone > LOOKS_BUDGET) return budgetFull(0, alone);
  return change((assign, library) => {
    const used = roomOf(assign, library);
    const id = placeIn(library, want.look);
    const old = own(library, id) ? library[id] : null;
    library[id] = entryOf(want.look, want.name || (old && old.n), old && old.t !== undefined ? old.t : day);
    const after = roomOf(assign, library);
    if (after > LOOKS_BUDGET) return budgetFull(used, after);
    return { ok: true, ref: LIBRARY_REF + id, kept: !old, assign, library };
  }, { fetchFn, locks });
}

/**
 * Delete a look from the library — not while anyone wears it: then { ok: false, code: 'inUse',
 * targets (the look keys wearing it, in order) } and nothing changes. One that is not there is
 * fine (another window may have just deleted it). Returns { ok: true, assign, library }, or
 * { ok: false, code: 'id' } for a bad id, 'kv' when /kv cannot be read or written. Inside the
 * shared lock, like saveLook. Never throws.
 */
export async function deleteLibraryLook(id, { fetchFn, locks = null } = {}) {
  if (!validId(id)) return { ok: false, code: 'id' };
  return change((assign, library) => {
    const targets = Object.keys(assign).filter((k) => assign[k] === LIBRARY_REF + id).sort();
    if (targets.length) return { ok: false, code: 'inUse', targets };
    delete library[id];
    return { ok: true, assign, library };
  }, { fetchFn, locks });
}

/**
 * Name a look of the library: one line, trimmed, at most 40 chars; an empty name takes its name
 * away. Returns { ok: true, assign, library }, or { ok: false, code }: 'id' (a bad id, or no such
 * look), 'budget' (a longer name that would not fit; used, need, budget as saveLook gives them),
 * 'kv'. Inside the shared lock, like saveLook. Never throws.
 */
export async function renameLibraryLook(id, name, { fetchFn, locks = null } = {}) {
  if (!validId(id)) return { ok: false, code: 'id' };
  const n = cleanName(name);
  return change((assign, library) => {
    if (!own(library, id)) return { ok: false, code: 'id' };
    const used = roomOf(assign, library);
    library[id] = entryOf(library[id], n, library[id].t);
    const after = roomOf(assign, library);
    if (after > LOOKS_BUDGET) return budgetFull(used, after);
    return { ok: true, assign, library };
  }, { fetchFn, locks });
}
