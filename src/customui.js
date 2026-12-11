// The custom look window (换形象, owner 2026-12-10): the plain parts — whose look it changes, which
// file it takes, what it says about a picture, the prompt, where looks are kept, the look library
// and the preview pictures — apart from the page so they can be tested. The picture itself is only
// read in the page (app.js) and never kept.

import { hashStr } from './util.js';
import { blockKey } from './arrange.js';
import { AREA_LOOK, ME_LOOK } from './model.js';
import { THREE, ROW_SIZES, MAX_SIDE, slotOf } from './custom.js';
import { PixelBuffer, parseColor } from './sprites.js';
import { PRESETS, PRESET_REF } from './lookpresets.js';
import { LIBRARY_REF } from './customstore.js';

/** Picture files over this size are refused before anything is read. */
export const MAX_PICTURE_BYTES = 20 * 1024 * 1024;

/** Where looks are kept without Cindy (the standalone preview and the dev harness). */
export const LOOKS_LOCAL_KEY = 'office-buddies-looks';

const ascii = (b, i, n) => String.fromCharCode(...Array.prototype.slice.call(b, i, i + n));

/**
 * What the first bytes of a file say it is: 'png', 'jpeg', 'webp', or null for anything else (only
 * these three are ever decoded, whatever name or type the file carries).
 */
export function sniffPicture(bytes) {
  const b = bytes;
  if (!b || b.length < 12) return null;
  if (b[0] === 0x89 && ascii(b, 1, 3) === 'PNG' && b[4] === 0x0d && b[5] === 0x0a && b[6] === 0x1a && b[7] === 0x0a) return 'png';
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpeg';
  if (ascii(b, 0, 4) === 'RIFF' && ascii(b, 8, 4) === 'WEBP') return 'webp';
  return null;
}

/**
 * Width and height from a PNG, JPEG or WebP header, read before the picture is decoded (so a huge
 * one is refused without unpacking it), or null when the header does not say.
 */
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

/**
 * Why a file cannot be used, from its size and first bytes, as an error of the check ({ code, … }),
 * or null: over 20 MB, not a PNG, JPEG or WebP, or wider or taller than the converter takes.
 */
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

/** Whose look the window changes: a buddy's own, or that of the area everyone else sits in. */
export const LOOK_SCOPES = ['buddy', 'project', 'standalone', 'remote', 'buddyArea'];

// The area by the kind of team it is (a buddy's room holds the conversations that buddy started).
const AREA_SCOPES = new Map([['project', 'project'], ['standalone', 'standalone'], ['remote', 'remote'], ['companion', 'buddyArea']]);

/**
 * Whose custom look the window changes for this person, as { key, scope, name }, or null. A buddy:
 * their own (scope 'buddy', their name). Anyone else (a task, a conversation, a specialist): the
 * look of the whole area they sit in, which tasks that start later and the specialists who help
 * wear too (owner, 2026-12-10: "换的是整个项目或区域，以后来的新任务也用这一身"): 'project' (named
 * by its title), 'standalone' (the standalone conversations), 'remote' (by the other computer's
 * name) or 'buddyArea' (the conversations a buddy started, by the buddy's name). The key is the
 * person's e.lookKey (model.js lookKeyOf); `team` is the team they sit in (model.teams by e.teamId).
 * Not for the demo data inside Cindy (the full page, mode 'plugin', or the title-bar view, 'app'):
 * a look for its made-up people would take room in the plugin's storage from the real ones (in the
 * standalone preview, without Cindy, they are all there is, so there it is offered).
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

/**
 * The window's words for whom it is for (a lookTarget): its title, the line under it (for an area:
 * who wears the look, now and later; none for a buddy), the intro, and what is said once the look
 * is saved or restored.
 */
export function lookWords(target, t) {
  const scope = target && LOOK_SCOPES.includes(target.scope) ? target.scope : 'buddy';
  const p = { name: (target && target.name) || '' };
  if (scope === 'buddy') return { title: t('custom_title', p), who: '', intro: t('custom_intro', p), saved: t('custom_saved', p), restored: t('custom_restored', p) };
  return {
    title: t('custom_title_' + scope, p),
    who: t('custom_who_' + scope, p),
    intro: t('custom_intro_area', p),
    saved: t('custom_saved_' + scope, p),
    restored: t('custom_restored_' + scope, p),
  };
}

// ── The check, in words ─────────────────────────────────────────────────────────────────────

const ERROR_CODES = ['unreadable', 'fileTooBig', 'tooBig', 'background', 'count', 'rows', 'tiny'];
const WARNING_CODES = ['extra', 'edge', 'heights', 'shrunk', 'notPixel', 'clipped'];
const whole = (v) => (Number.isFinite(Number(v)) ? Math.max(0, Math.round(Number(v))) : 0);

function wordsFor(prefix, item, t, lang) {
  const code = item.code;
  let n = null;
  let p = {};
  if (code === 'tooBig') p = { width: whole(item.width), height: whole(item.height), max: whole(item.max || MAX_SIDE) };
  else if (code === 'count') p = { found: whole(item.found) };
  else if (code === 'rows') p = { found: Array.isArray(item.found) && item.found.length ? item.found.map(whole).join(lang === 'zh' ? '、' : ', ') : '0' };
  else if (code === 'extra') p = { ignored: (n = whole(item.ignored)) };
  else if (code === 'shrunk' || code === 'clipped') p = { n: (n = Array.isArray(item.slots) ? item.slots.length : whole(item.n)) };
  return t(prefix + code + (n === 1 ? '_one' : ''), p);
}

/**
 * The check as short sentences, one per code: errors (they stop saving) and warnings (worth a look).
 * An error the page has no words for reads as "can't read this picture"; such a warning is left out.
 * `lang` is 'zh' or 'en' (how a list of numbers is joined).
 */
export function lookMessages(result, t, lang) {
  const say = (items, known, prefix, fallback) => {
    const seen = new Set();
    const out = [];
    for (const raw of items || []) {
      const item = raw && known.includes(raw.code) ? raw : fallback ? { code: fallback } : null;
      if (!item || seen.has(item.code)) continue;
      seen.add(item.code);
      out.push(wordsFor(prefix, item, t, lang));
    }
    return out;
  };
  const r = result || {};
  return { errors: say(r.errors, ERROR_CODES, 'custom_err_', 'unreadable'), warnings: say(r.warnings, WARNING_CODES, 'custom_warn_', null) };
}

/** What the picture was taken for ("Recognised: three views"), or '' when it could not tell. */
export function recognisedText(result, t) {
  return result && (result.kind === 'three' || result.kind === 'full') ? t('custom_seen_' + result.kind) : '';
}

/**
 * A save refused for room ({ code: 'budget', used, need, budget }, as customstore.js counts them), in words with KB:
 * the look library is full (delete a few looks first), or this look alone is more than the room
 * (when even an empty library cannot take it, deleting others would not help).
 */
export function budgetText(r, t, fallbackBudget = 0) {
  const kb = (n) => Math.round(n / 1000);
  const budget = whole((r && r.budget) || fallbackBudget);
  const need = whole(r && r.need);
  if (need && need + 2 > budget) return t('custom_lookTooBig', { need: Math.max(1, kb(need)), max: kb(budget) });
  return t('custom_budget', { used: kb(whole(r && r.used)), max: kb(budget) });
}

/** The prompt for the image AI, for the template shown. */
export function lookPrompt(kind, t) {
  return t(kind === 'full' ? 'custom_prompt_full' : 'custom_prompt_three');
}

/** The keys that copy on this computer. */
export function copyKeys(platform) {
  return /mac|iphone|ipad/i.test(String(platform || '')) ? '⌘C' : 'Ctrl+C';
}

// ── Keeping looks ───────────────────────────────────────────────────────────────────────────

/**
 * Where looks are kept: in Cindy's /kv with the switches; without Cindy (the standalone preview, or
 * the dev harness opened from a file) in this page's own storage. The title-bar view ('app') reaches
 * /kv through the plugin's tool whatever its own address, so it always keeps them in /kv.
 */
export function looksBackend(mode, protocol) {
  if (mode === 'app') return 'kv';
  return mode === 'plugin' && protocol !== 'file:' ? 'kv' : 'local';
}

/**
 * A stand-in for fetch('/kv') over this page's storage (one stored object under `key`), so a look is
 * saved the same way, room check included, with or without Cindy.
 */
export function localKvFetch(storage, key = LOOKS_LOCAL_KEY) {
  return async (url, init = {}) => {
    if (init && init.method === 'PUT') {
      storage.setItem(key, String(init.body));
      return { ok: true, status: 200, json: async () => ({}) };
    }
    let obj = {};
    try {
      const raw = storage.getItem(key);
      obj = raw ? JSON.parse(raw) : {};
    } catch (_) { obj = {}; }
    return { ok: true, status: 200, json: async () => obj };
  };
}

/** A short tag that changes whenever a saved look does (the office redraws whoever wears it then). */
export function lookRev(obj) {
  const s = typeof obj === 'string' ? obj : JSON.stringify(obj) || '';
  return `${hashStr(s).toString(36)}.${s.length.toString(36)}`;
}

// ── The look library ────────────────────────────────────────────────────────────────────────
// Every look uploaded is kept, and any of them (or one that comes with the plugin, lookpresets.js)
// can be put on again in one click (owner, 2026-12-10: 「现在上传过的形象展示不出来，比如我传了 10 个形象，
// 当相对某个换形象时，希望能看到历史形象直接换上去」). In /kv (customstore.js): who wears which look, by
// reference — LIBRARY_REF and the id of one of the owner's looks, or PRESET_REF and a preset's id —
// and the owner's looks themselves, each with an optional name and the day it was added.

/** Characters a look's name may have: as many as customstore.js keeps (the name fields take no more). */
export const LOOK_NAME_MAX = 40;

const plain = (x) => (x && typeof x === 'object' && !Array.isArray(x) ? x : {});

/** A look's name as kept (customstore.js tidies it), or '' for none. */
const nameOf = (e) => (typeof plain(e).n === 'string' ? plain(e).n.trim() : '');

/** The day an own look was added, to sort by (newest first); unknown is oldest. */
const addedDay = (e) => (Number.isFinite(e && e.t) ? e.t : -Infinity);

/**
 * The library as the window shows it ({ assign, library } as customstore.js reads them; `key` is
 * whose look the window changes): the looks that come with the plugin first, then the owner's own,
 * newest first (by the day added; on the same day, the one stored later first). Each tile: { ref,
 * id, preset, name (a preset's in the interface language, `lang` 'zh-CN' or 'en'; an own look's
 * name, or "Untitled"), named (false for "Untitled"), kind ('three' | 'full'), current (the one
 * whose look the window changes wears it now; `key` null: nobody's), users (the look keys of
 * everyone who wears it) }.
 */
export function libraryTiles(state, key, t, lang, presets = PRESETS) {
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
  const out = presets.map((p) => tile(PRESET_REF + p.id, p.id, true, (p.names && (p.names[lang] || p.names.en)) || p.id, p.look && p.look.k));
  const own = Object.keys(library).map((id, i) => ({ id, i, e: plain(library[id]) }));
  own.sort((a, b) => addedDay(b.e) - addedDay(a.e) || b.i - a.i);
  for (const { id, e } of own) out.push(tile(LIBRARY_REF + id, id, false, nameOf(e), e.k));
  return out;
}

/**
 * Who wears the looks under these look keys, named as lookTarget names them ({ key, scope, name }):
 * the buddies and areas the office has now (model.teams: a buddy by their companion id, an area by
 * AREA_LOOK and its arrange key, as model.js lookKeyOf gives them; the standalone conversations'
 * area always). Keys the office does not know now (a project not shown, a buddy gone) are left out.
 */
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

/** Names in a sentence: 「A、B、C」 in Chinese, "A, B and C" in English (`lang` 'zh' or 'en'). */
function joinNames(list, lang) {
  if (lang === 'zh' || list.length < 2) return list.join('、');
  return list.slice(0, -1).join(', ') + ' and ' + list[list.length - 1];
}

/**
 * Everyone wearing a look, by name, in a sentence ('' for nobody): the buddies and areas the office
 * shows now (lookOwners), then how many it does not. `keys` are their look keys; `lang` 'zh' or 'en'.
 */
export function ownerNames(keys, model, t, lang) {
  const owners = lookOwners(keys, model);
  const names = owners.map((o) => (o.scope === 'buddy' ? o.name : t('custom_owner_' + o.scope, { name: o.name })));
  const rest = (keys || []).length - owners.length;
  if (rest > 0) names.push(t(rest === 1 ? 'custom_owner_other_one' : 'custom_owner_other', { n: rest }));
  return joinNames(names, lang);
}

/**
 * Why an own look cannot be deleted while someone wears it: everyone wearing it by name
 * (ownerNames), and that they need another look or their default one first.
 */
export function inUseText(name, keys, model, t, lang) {
  return t('custom_lib_inUse', { name, who: ownerNames(keys, model, t, lang) });
}

/**
 * Whom a look is for, as Cindy's chat tools find them (looktools.js lookTargets): a buddy, a project
 * or another computer by name; the standalone conversations and a buddy's own conversations by the
 * words the tools know them by.
 */
export function cindyTarget(target, t) {
  const name = (target && target.name) || '';
  if (target && target.scope === 'standalone') return t('custom_tool_standalone');
  if (target && target.scope === 'buddyArea') return t('custom_tool_buddyArea', { name });
  return name;
}

/**
 * The message to send Cindy with a picture of one's character (owner, 2026-12-10: 「点击后弹出来提示词
 * 和怎么换，让用户给 AI，AI 根据提示词和规则调用插件的接口获取生成样例等，然后再问用户是否需要换上」): the
 * tools to use in order, and that nothing is put on before the owner says yes.
 */
export function cindyMessage(target, t) {
  return t('custom_ask_cindy', { target: cindyTarget(target, t) });
}

/**
 * The name a new look gets when none is typed (and the name field shows it): "My look N", N from one
 * more than the owner's looks, the first that none of them is called already.
 */
export function nextLookName(library, t) {
  const lib = plain(library);
  const taken = new Set(Object.values(lib).map(nameOf));
  let n = Object.keys(lib).length + 1;
  while (taken.has(t('custom_name_default', { n }))) n++;
  return t('custom_name_default', { n });
}

/**
 * How much of the looks' room the library takes, for the line in its section: who wears which look
 * and the owner's looks, counted as customstore.js counts them against the budget (the JSON of each
 * field kept, in UTF-8 bytes; the presets take none), in whole KB (at least 1 once anything is
 * kept). high: 85 % or more.
 */
export function libraryUseText(state, t, budget) {
  const size = (o) => (Object.keys(plain(o)).length ? new TextEncoder().encode(JSON.stringify(o)).length : 0);
  const used = size(state && state.assign) + size(state && state.library);
  const kb = used ? Math.max(1, Math.round(used / 1000)) : 0;
  return { text: t('custom_lib_used', { used: kb, max: Math.round(budget / 1000) }), used, high: used >= budget * 0.85 };
}

// ── Preview ─────────────────────────────────────────────────────────────────────────────────

/**
 * The poses the check shows, in rows: the three views with a walking step, seated and on the sofa
 * (made from them), or all 28 in the template's rows, so they can be held against the AI's picture.
 */
export function previewRows(kind) {
  if (kind !== 'full') return [[...THREE, 1, 4, 8]];
  const rows = [];
  let s = 0;
  for (const n of ROW_SIZES) {
    rows.push(Array.from({ length: n }, (_, i) => s + i));
    s += n;
  }
  return rows;
}

/** The little walking loop: two rounds of four steps each way (front, left, back, right mirrored). */
export function walkLoop() {
  const out = [];
  for (const facing of ['down', 'left', 'up', 'right']) {
    for (let i = 0; i < 8; i++) out.push({ slot: slotOf('walk', facing === 'right' ? 'left' : facing, i & 3), flip: facing === 'right' });
  }
  return out;
}

/**
 * One preview picture: a frame on a patch of office floor with `pad` art pixels round it, outlined
 * in the theme's colour unless the picture brought its own outline, mirrored when `flip`.
 */
export function previewTile(frame, { floor, outline, outlined = false, flip = false, pad = 2 }) {
  const fw = frame ? frame.w : 24;
  const fh = frame ? frame.h : 36;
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
