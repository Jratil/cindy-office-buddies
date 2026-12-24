// The custom looks in the plugin's /kv, which can be edited by hand: everything read back is checked. Two fields:
//   lookLibrary: { [id]: look }   the owner's looks, each once: the stored form below, with n (its name) and t (the day it
//                                 was added, days since 1970) when there are
//   looks: { [look key]: ref }    who wears what (office/model.js lookKeyOf): 'u:<id>' a look of the library, 'preset:<id>'
//                                 one that comes with the plugin
// The stored form: { v: 1, k: 'three' | 'full', o: 1 only when the frames carry the picture's own outline, p: 'rrggbb…'
// (pixel value i is the i-th colour, 0 transparent), m: which of the 28 pictures are there (bit s for slot s), f: base64 of
// their pixel values, deflated (raw), in slot order }. Poses made from the standing pictures are made again when drawn.

import { PixelBuffer, CHAR_W, CHAR_H } from '../office/sprites.js';
import { SLOT_COUNT, THREE, KINDS } from './custom.js';
import { PRESET_REF, presetById } from './lookpresets.js';
import { updateKv } from '../host/kvstore.js';

/**
 * What both fields may take together, in UTF-8 bytes of JSON. With the other things in /kv (host/origins.js: at most
 * 30000) it stays under the 64 KB the host accepts.
 */
export const LOOKS_BUDGET = 28000;

export const LIBRARY_REF = 'u:';

const VERSION = 1;
const FRAME_PX = CHAR_W * CHAR_H; // pixel values per picture
const MAX_COLORS = 255; // pixel values are bytes and 0 is transparent
const ID_RE = /^[A-Za-z0-9_.:-]{1,80}$/;
const HEX_RE = /^(?:[0-9a-f]{6})+$/;
const B64_RE = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;
const FIELDS = ['f', 'k', 'm', 'p', 'v']; // sorted; 'o' may come too
const META = ['n', 't']; // what a look of the library has besides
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

/** Whether a look has the stored form, besides `extra` (fields the caller checks). The pixels are checked by decodeLook. */
function shapeOk(o, extra = []) {
  if (!isMap(o)) return false;
  const keys = Object.keys(o).filter((k) => k !== 'o' && !extra.includes(k)).sort();
  if (keys.length !== FIELDS.length || keys.some((k, i) => k !== FIELDS[i])) return false;
  if (own(o, 'o') && o.o !== 1) return false;
  const { v, k, p, m, f } = o;
  if (v !== VERSION || !KINDS.includes(k)) return false;
  if (typeof p !== 'string' || !p.length || p.length > 6 * MAX_COLORS || p.length % 6 || !HEX_RE.test(p)) return false;
  if (!Number.isInteger(m) || m < 0 || m > ALL_SLOTS || (m & STANDING) !== STANDING) return false;
  if (k === 'three' && m !== STANDING) return false;
  return typeof f === 'string' && f.length > 0 && f.length <= LOOKS_BUDGET && f.length % 4 === 0 && B64_RE.test(f);
}

/** The stored form's fields only, in its order. */
function copyLook(o) {
  return o.o === 1 ? { v: o.v, k: o.k, o: 1, p: o.p, m: o.m, f: o.f } : { v: o.v, k: o.k, p: o.p, m: o.m, f: o.f };
}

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

/** Bytes through a (de)compression stream; null as soon as more than `max` come out, so that nothing small inflates into something huge. */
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

/** The stored form of what convertPicture made, a three-view with only its three; null when it cannot be kept (a standing picture missing or empty, too many colours). */
export async function encodeLook(frames, kind, { outlined = false } = {}) {
  try {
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

/** A stored look as { kind, outlined, frames } (28 slots, null where not kept), or null when anything about it is off. Never throws. */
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

// ── The library ──

function cleanName(x) {
  if (typeof x !== 'string') return '';
  const s = x.slice(0, 1000).replace(LONE_RE, '\ufffd').replace(BIDI_RE, '').replace(/[\s\p{Cc}]+/gu, ' ').trim();
  return Array.from(s).slice(0, NAME_MAX).join('').trim();
}

function entryOf(look, name, day) {
  const e = copyLook(look);
  if (name) e.n = name;
  if (Number.isSafeInteger(day) && day >= 0) e.t = day;
  return e;
}

/** A look of the library as read back, or null; a bad name or day is only left out. */
function readEntry(o) {
  if (!shapeOk(o, META)) return null;
  return entryOf(o, cleanName(own(o, 'n') ? o.n : ''), own(o, 't') ? o.t : null);
}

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

/** The id of a look, made from its pictures, so that the same picture saved twice is one look; null for anything that is none. */
export function libraryId(obj) {
  if (!shapeOk(obj, META)) return null;
  return 'L' + hash53([obj.k, obj.o === 1 ? 1 : 0, obj.p, obj.m, obj.f].join('|')).toString(36).padStart(11, '0');
}

/** The id a look takes in the library: that of the same pictures there, else its own, or the next one free should another look have that. */
function placeIn(library, look) {
  const first = libraryId(look);
  if (own(library, first) && sameLook(library[first], look)) return first;
  const same = Object.keys(library).find((id) => sameLook(library[id], look));
  if (same) return same;
  let id = first;
  for (let n = 2; own(library, id); n++) id = `${first}-${n}`;
  return id;
}

function refId(ref) {
  if (typeof ref !== 'string' || !ref.startsWith(LIBRARY_REF)) return null;
  const id = ref.slice(LIBRARY_REF.length);
  return validId(id) ? id : null;
}

function presetLook(ref) {
  if (typeof ref !== 'string' || !ref.startsWith(PRESET_REF)) return null;
  const p = presetById(ref.slice(PRESET_REF.length));
  return p && shapeOk(p.look) ? p.look : null;
}

/** The look a ref names, in the stored form (for decodeLook), or null. */
export function resolveLook(ref, library) {
  const preset = presetLook(ref);
  if (preset) return copyLook(preset);
  const id = refId(ref);
  if (!id || !isMap(library) || !own(library, id) || !shapeOk(library[id], META)) return null;
  return copyLook(library[id]);
}

const bytesOf = (text) => new TextEncoder().encode(text).length;

/** An empty field is not written. */
const fieldSize = (o) => (Object.keys(o).length ? bytesOf(JSON.stringify(o)) : 0);

/** What the looks take of LOOKS_BUDGET. */
export const roomOf = (assign, library) => fieldSize(assign) + fieldSize(library);

/** Over the budget (edited by hand): what is worn comes first, in key order, then the rest of the library, in id order, so that every page keeps the same ones. */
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

/** The looks in /kv (the whole object), checked: { assign: { [look key]: ref }, library: { [id]: look } }; what is off is left out. */
export function looksFromStore(kv) {
  if (!isMap(kv)) return { assign: {}, library: {} };
  const rawLibrary = own(kv, 'lookLibrary') && isMap(kv.lookLibrary) ? kv.lookLibrary : {};
  const rawAssign = own(kv, 'looks') && isMap(kv.looks) ? kv.looks : {};
  const library = {};
  for (const [id, look] of Object.entries(rawLibrary)) {
    const e = validId(id) ? readEntry(look) : null;
    if (e) library[id] = e;
  }
  const assign = {};
  for (const [key, ref] of Object.entries(rawAssign)) {
    if (!validId(key)) continue;
    const id = refId(ref);
    if (id ? own(library, id) : presetLook(ref)) assign[key] = ref;
  }
  return fit(assign, library);
}

/**
 * Lets fn(assign, library) change the looks as they are stored now, inside the lock the plugin's pages share (two windows
 * at once cannot pass the budget together), and writes them unless fn refuses. fn's result, or code 'kv' when /kv cannot
 * be read or written.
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

/** What is asked for, checked before /kv is read: { ok, ref } (null takes the look off) or { ok, look, name }. */
function saveInput(input) {
  if (input === null) return { ok: true, ref: null };
  if (!isMap(input) || own(input, 'ref') === own(input, 'look')) return { ok: false, code: 'look' };
  if (own(input, 'ref')) return refId(input.ref) || presetLook(input.ref) ? { ok: true, ref: input.ref } : { ok: false, code: 'ref' };
  if (!shapeOk(input.look)) return { ok: false, code: 'look' };
  return { ok: true, look: copyLook(input.look), name: cleanName(own(input, 'name') ? input.name : '') };
}

const budgetFull = (used, after) => ({ ok: false, code: 'budget', used, need: after - used, budget: LOOKS_BUDGET });

/**
 * A look put into the library, `day` the day it is new on: the same pictures as a look there already are that look (a
 * name given replaces its name, an empty one keeps it). { id, isNew }.
 */
function putIn(library, { look, name }, day) {
  const id = placeIn(library, look);
  const isNew = !own(library, id);
  const { n, t } = isNew ? {} : library[id];
  library[id] = entryOf(look, name || n, t ?? day);
  return { id, isNew };
}

/**
 * What one look key wears. input: null (its look comes off and stays in the library), { ref }, or { look, name? } (put into
 * the library, then on). { ok: true, ref, assign, library }, or { ok: false, code }: 'budget' (with used, need, budget),
 * 'id', 'look', 'ref' (also a look that is not there any more) or 'kv'. Never throws; nor do the three below.
 */
export async function saveLook(targetKey, input, { fetchFn, locks = null, now = Date.now() } = {}) {
  if (!validId(targetKey)) return { ok: false, code: 'id' };
  const want = saveInput(input);
  if (!want.ok) return want;
  const day = Math.floor(now / DAY_MS);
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
    if (want.look) ref = LIBRARY_REF + putIn(library, want, day).id;
    else if (refId(ref) && !own(library, refId(ref))) return { ok: false, code: 'ref' };
    if (ref) assign[targetKey] = ref;
    else delete assign[targetKey];
    const after = roomOf(assign, library);
    if (after > LOOKS_BUDGET) return budgetFull(used, after);
    return { ok: true, ref, assign, library };
  }, { fetchFn, locks });
}

/** A look ({ look, name? }) into the library, on nobody. As saveLook, with `kept`: false when it was there already. */
export async function keepLook(input, { fetchFn, locks = null, now = Date.now() } = {}) {
  const want = isMap(input) && own(input, 'look') ? saveInput(input) : { ok: false, code: 'look' };
  if (!want.ok) return want;
  const day = Math.floor(now / DAY_MS);
  const alone = roomOf({}, { [libraryId(want.look)]: entryOf(want.look, want.name, day) });
  if (alone > LOOKS_BUDGET) return budgetFull(0, alone);
  return change((assign, library) => {
    const used = roomOf(assign, library);
    const { id, isNew } = putIn(library, want, day);
    const after = roomOf(assign, library);
    if (after > LOOKS_BUDGET) return budgetFull(used, after);
    return { ok: true, ref: LIBRARY_REF + id, kept: isNew, assign, library };
  }, { fetchFn, locks });
}

/** Deletes a look of the library, not while anyone wears it: code 'inUse' with `targets`, their look keys. One that is not there is fine. */
export async function deleteLibraryLook(id, { fetchFn, locks = null } = {}) {
  if (!validId(id)) return { ok: false, code: 'id' };
  return change((assign, library) => {
    const targets = Object.keys(assign).filter((k) => assign[k] === LIBRARY_REF + id).sort();
    if (targets.length) return { ok: false, code: 'inUse', targets };
    delete library[id];
    return { ok: true, assign, library };
  }, { fetchFn, locks });
}

/** Names a look of the library; an empty name takes its name away. Codes: 'id' (also no such look), 'budget', 'kv'. */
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
