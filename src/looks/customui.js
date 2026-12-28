// The custom look window and the look library: the plain parts, apart from the page (app.js).

import { hashStr } from '../shared/util.js';
import { blockKey } from '../office/arrange.js';
import { AREA_LOOK, ME_LOOK } from '../office/model.js';
import { THREE, SLOT_ROWS, MAX_SIDE, slotOf } from './custom.js';
import { PixelBuffer, parseColor, CHAR_W, CHAR_H } from '../office/sprites.js';
import { PRESETS, PRESET_REF } from './lookpresets.js';
import { LIBRARY_REF, roomOf } from './customstore.js';

export const MAX_PICTURE_BYTES = 20 * 1024 * 1024;

/** Where looks are kept without Cindy (the standalone preview and the dev harness). */
export const LOOKS_LOCAL_KEY = 'office-buddies-looks';

const ascii = (b, i, n) => String.fromCharCode(...Array.prototype.slice.call(b, i, i + n));

/** What the first bytes of a file say it is, whatever its name; null for anything but the three that are ever decoded. */
export function sniffPicture(bytes) {
  const b = bytes;
  if (!b || b.length < 12) return null;
  if (b[0] === 0x89 && ascii(b, 1, 3) === 'PNG' && b[4] === 0x0d && b[5] === 0x0a && b[6] === 0x1a && b[7] === 0x0a) return 'png';
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpeg';
  if (ascii(b, 0, 4) === 'RIFF' && ascii(b, 8, 4) === 'WEBP') return 'webp';
  return null;
}

/** Width and height from the header, so that a huge picture is refused without unpacking it; null when it does not say. */
export function pictureSize(bytes) {
  const b = bytes;
  const type = sniffPicture(b);
  const u16 = (i) => (b[i] << 8) | b[i + 1];
  const u32 = (i) => b[i] * 2 ** 24 + ((b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3]);
  const le16 = (i) => b[i] | (b[i + 1] << 8);
  const le24 = (i) => b[i] | (b[i + 1] << 8) | (b[i + 2] << 16);
  if (type === 'png') return b.length >= 24 && ascii(b, 12, 4) === 'IHDR' ? { width: u32(16), height: u32(20) } : null;
  if (type === 'jpeg') {
    // Walk the markers to the frame header (SOF0–SOF15, except DHT, JPG and DAC).
    let i = 2;
    while (i + 8 < b.length) {
      if (b[i] !== 0xff) return null;
      const m = b[i + 1];
      if (m === 0xff) { i++; continue; }
      if (m === 0xd8 || m === 0x01 || (m >= 0xd0 && m <= 0xd7)) { i += 2; continue; }
      if (m === 0xd9 || m === 0xda) return null;
      if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return { width: u16(i + 7), height: u16(i + 5) };
      i += 2 + u16(i + 2);
    }
    return null;
  }
  if (type === 'webp') {
    const chunk = ascii(b, 12, 4);
    if (chunk === 'VP8 ' && b.length >= 30) return { width: le16(26) & 0x3fff, height: le16(28) & 0x3fff };
    if (chunk === 'VP8L' && b.length >= 25) {
      const n = (b[21] | (b[22] << 8) | (b[23] << 16) | (b[24] << 24)) >>> 0;
      return { width: (n & 0x3fff) + 1, height: ((n >>> 14) & 0x3fff) + 1 };
    }
    if (chunk === 'VP8X' && b.length >= 30) return { width: le24(24) + 1, height: le24(27) + 1 };
  }
  return null;
}

/** Why a file cannot be used, from its size and first bytes, as an error of the check (custom.js convertPicture); or null. */
export function pictureProblem(size, head) {
  if (!(size <= MAX_PICTURE_BYTES)) return { code: 'fileTooBig' };
  if (!sniffPicture(head)) return { code: 'unreadable' };
  const s = pictureSize(head);
  if (s && (s.width > MAX_SIDE || s.height > MAX_SIDE)) return { code: 'tooBig', width: s.width, height: s.height, max: MAX_SIDE };
  return null;
}

/** The picture among dropped or pasted files: the first image, else the first file (refused later). */
export function pickPictureFile(files) {
  const list = Array.from(files || []).filter(Boolean);
  return list.find((f) => /^image\//.test(String(f.type || ''))) || list[0] || null;
}

// The area by the kind of team it is (a buddy's: who helps them, the tasks of their own workspace, and the conversations they started,
// which sit at the shared desks).
const AREA_SCOPES = new Map([['project', 'project'], ['standalone', 'standalone'], ['orca', 'orca'], ['remote', 'remote'], ['companion', 'buddyArea']]);

/**
 * Whose look the window changes for this person, who sits in `team`: { key, scope, name }, or null. A buddy's own ('buddy'),
 * or for anyone else that of the whole area: 'project', 'standalone', 'orca', 'remote' or 'buddyArea' (the conversations a
 * buddy started and who helps there: `team` is then the buddy's, entity.lookTeam). None for demo data inside Cindy, whose
 * made-up people would take room from the real ones.
 */
export function lookTarget(e, team, { mode = null, demo = false } = {}) {
  if ((mode === 'plugin' || mode === 'app') && demo) return null;
  const key = e && typeof e.lookKey === 'string' ? e.lookKey : '';
  if (!key) return null;
  if (e.kind === 'companion') return { key, scope: 'buddy', name: e.name || '' };
  const scope = (team && AREA_SCOPES.get(team.kind)) || null;
  if (!scope) return null;
  return { key, scope, name: scope === 'standalone' ? '' : team.title || '' };
}

/** The window's words for a lookTarget: `who`, for an area only, says who wears the look, now and later. */
export function lookWords({ scope, name }, t) {
  const p = { name };
  if (scope === 'buddy') return { title: t('custom_title', p), who: '', intro: t('custom_intro', p), saved: t('custom_saved', p), restored: t('custom_restored', p) };
  return {
    title: t('custom_title_' + scope, p),
    who: t('custom_who_' + scope, p),
    intro: t('custom_intro_area', p),
    saved: t('custom_saved_' + scope, p),
    restored: t('custom_restored_' + scope, p),
  };
}

// ── The check, in words ──

function wordsFor(prefix, item, t, lang) {
  const n = item.slots ? item.slots.length : item.ignored;
  const found = Array.isArray(item.found) ? item.found.join(lang === 'zh' ? '、' : ', ') : item.found;
  return t(prefix + item.code + (n === 1 ? '_one' : ''), { ...item, n, found });
}

/**
 * The check as short sentences: errors, which stop saving, and warnings, worth a look (convertPicture's, and
 * pictureProblem's; the words are custom_err_<code> and custom_warn_<code>). `lang`: how a list of numbers is joined.
 */
export function lookMessages({ errors = [], warnings = [] }, t, lang) {
  const say = (items, prefix) => items.map((item) => wordsFor(prefix, item, t, lang));
  return { errors: say(errors, 'custom_err_'), warnings: say(warnings, 'custom_warn_') };
}

export function recognisedText(result, t) {
  return result.kind ? t('custom_seen_' + result.kind) : '';
}

/** A save refused for room (customstore.js code 'budget'): the library is full, or this look alone is more than it takes. */
export function budgetText({ used, need, budget }, t) {
  const kb = (n) => Math.round(n / 1000);
  if (need + 2 > budget) return t('custom_lookTooBig', { need: kb(need), max: kb(budget) });
  return t('custom_budget', { used: kb(used), max: kb(budget) });
}

export function lookPrompt(kind, t) {
  return t(kind === 'full' ? 'custom_prompt_full' : 'custom_prompt_three');
}

/** The keys that copy on this computer. */
export function copyKeys(platform) {
  return /mac|iphone|ipad/i.test(String(platform || '')) ? '⌘C' : 'Ctrl+C';
}

// ── Keeping looks ──

/** Where looks are kept: in /kv, or without Cindy (the preview, the dev harness from a file) in this page's own storage. */
export function looksBackend(mode, protocol) {
  if (mode === 'app') return 'kv';
  return mode === 'plugin' && protocol !== 'file:' ? 'kv' : 'local';
}

/** A stand-in for fetch('/kv') over this page's storage. */
export function localKvFetch(storage, key) {
  return async (url, init = {}) => {
    if (init && init.method === 'PUT') {
      storage.setItem(key, String(init.body));
      return { ok: true, status: 200 };
    }
    let obj = {};
    try {
      const raw = storage.getItem(key);
      obj = raw ? JSON.parse(raw) : {};
    } catch (_) { obj = {}; }
    return { ok: true, status: 200, json: async () => obj };
  };
}

/** A short tag that changes whenever a saved look does. */
export function lookRev(obj) {
  const s = JSON.stringify(obj);
  return `${hashStr(s).toString(36)}.${s.length.toString(36)}`;
}

// ── The look library ──

/** Characters of a look's name, as many as customstore.js keeps. */
export const LOOK_NAME_MAX = 40;

const plain = (x) => (x && typeof x === 'object' && !Array.isArray(x) ? x : {});

const nameOf = (e) => (typeof plain(e).n === 'string' ? plain(e).n.trim() : '');

const addedDay = (e) => (Number.isFinite(e && e.t) ? e.t : -Infinity);

/**
 * The library (customstore.js looksFromStore) as tiles, the plugin's own looks first, then the owner's, newest first:
 * { ref, id, preset, name, named (false: "Untitled"), kind, current (`key`, whose look the window changes, wears it),
 * users (the look keys of everyone who wears it) }.
 */
export function libraryTiles(state, key, t, lang) {
  const assign = plain(state && state.assign);
  const library = plain(state && state.library);
  const tile = (ref, id, preset, name, kind) => ({
    ref,
    id,
    preset,
    name: name || t('custom_lib_unnamed'),
    named: Boolean(name),
    kind: kind === 'full' ? 'full' : 'three',
    current: Boolean(key) && assign[key] === ref,
    users: Object.keys(assign).filter((k) => assign[k] === ref),
  });
  const out = PRESETS.map((p) => tile(PRESET_REF + p.id, p.id, true, (p.names && (p.names[lang] || p.names.en)) || p.id, p.look && p.look.k));
  const own = Object.keys(library).map((id, i) => ({ id, i, e: plain(library[id]) }));
  own.sort((a, b) => addedDay(b.e) - addedDay(a.e) || b.i - a.i);
  for (const { id, e } of own) out.push(tile(LIBRARY_REF + id, id, false, nameOf(e), e.k));
  return out;
}

/** Who is behind these look keys, as lookTarget names them; keys the office does not know now are left out. */
export function lookOwners(keys, model) {
  const known = new Map([[AREA_LOOK + blockKey({ kind: 'standalone' }), { scope: 'standalone', name: '' }], [ME_LOOK, { scope: 'me', name: '' }]]); // the owner in their own office: "me"
  for (const team of (model && model.teams) || []) {
    const scope = AREA_SCOPES.get(team.kind);
    if (!scope) continue;
    const name = scope === 'standalone' ? '' : String(team.title || '');
    if (team.kind === 'companion' && team.companionId) known.set(team.companionId, { scope: 'buddy', name });
    known.set(AREA_LOOK + blockKey(team), { scope, name });
  }
  const out = [];
  for (const key of keys || []) if (known.has(key)) out.push({ key, ...known.get(key) });
  return out;
}

/** Names in a sentence (workbench/parts.js has the same for the page; the logic page has no parts.js). */
function joinNames(list, lang) {
  if (lang === 'zh' || list.length < 2) return list.join('、');
  return list.slice(0, -1).join(', ') + ' and ' + list[list.length - 1];
}

/** Everyone wearing a look, by name; those the office does not show now are only counted. */
export function ownerNames(keys, model, t, lang) {
  const owners = lookOwners(keys, model);
  const names = owners.map((o) => (o.scope === 'buddy' ? o.name : t('custom_owner_' + o.scope, { name: o.name })));
  const rest = (keys || []).length - owners.length;
  if (rest > 0) names.push(t(rest === 1 ? 'custom_owner_other_one' : 'custom_owner_other', { n: rest }));
  return joinNames(names, lang);
}

/** Why a look cannot be deleted while someone wears it. */
export function inUseText(name, keys, model, t, lang) {
  return t('custom_lib_inUse', { name, who: ownerNames(keys, model, t, lang) });
}

/** Whom a look is for, in the words the chat tools know them by (looktools.js lookTargets). */
export function cindyTarget({ scope, name }, t) {
  if (scope === 'standalone') return t('custom_tool_standalone');
  if (scope === 'orca') return t('team_orca');
  return scope === 'buddyArea' ? t('custom_tool_buddyArea', { name }) : name;
}

/** The message to send Cindy with a picture of one's character. */
export function cindyMessage(target, t) {
  return t('custom_ask_cindy', { target: cindyTarget(target, t) });
}

/** The name a new look gets when none is typed: "My look N", the first that none of them has. */
export function nextLookName(library, t) {
  const lib = plain(library);
  const taken = new Set(Object.values(lib).map(nameOf));
  let n = Object.keys(lib).length + 1;
  while (taken.has(t('custom_name_default', { n }))) n++;
  return t('custom_name_default', { n });
}

/** How much of their room the looks take, in KB; `high` from 85 %. */
export function libraryUseText({ assign, library }, t, budget) {
  const used = roomOf(assign, library);
  const kb = used ? Math.max(1, Math.round(used / 1000)) : 0;
  return { text: t('custom_lib_used', { used: kb, max: Math.round(budget / 1000) }), high: used >= budget * 0.85 };
}

// ── Preview ──

/** The poses the check shows, in rows: the three views and a few made from them, or all 28 as in the template. */
export function previewRows(kind) {
  return kind === 'full' ? SLOT_ROWS : [[...THREE, 1, 4, 8]];
}

/** A walk round, two rounds of four steps each way; to the right it is the mirror of the left. */
export function walkLoop() {
  const out = [];
  for (const facing of ['down', 'left', 'up', 'right']) {
    for (let i = 0; i < 8; i++) out.push({ slot: slotOf('walk', facing === 'right' ? 'left' : facing, i & 3), flip: facing === 'right' });
  }
  return out;
}

/** A frame (or nobody) on a patch of office floor. */
export function previewTile(frame, { floor, outline, outlined = false, flip = false }) {
  const pad = 2;
  const fw = CHAR_W;
  const fh = CHAR_H;
  const out = new PixelBuffer(fw + 2 * pad, fh + 2 * pad);
  const [fr, fg, fb] = parseColor(floor);
  for (let i = 0; i < out.data.length; i += 4) out.data.set([fr, fg, fb, 255], i);
  if (!frame) return out;
  let f = new PixelBuffer(fw, fh);
  f.data.set(frame.data.subarray(0, f.data.length));
  if (!outlined) f.outline(outline);
  if (flip) f = f.flipX();
  for (let y = 0; y < fh; y++) for (let x = 0; x < fw; x++) {
    const s = (y * fw + x) * 4;
    const a = f.data[s + 3] / 255;
    if (!a) continue;
    const d = ((y + pad) * out.w + x + pad) * 4;
    for (let k = 0; k < 3; k++) out.data[d + k] = Math.round(f.data[s + k] * a + out.data[d + k] * (1 - a));
  }
  return out;
}
