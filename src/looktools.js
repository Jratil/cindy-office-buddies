// Two tools Cindy's agent can call to give someone in the office a custom look from a chat (owner,
// 2026-12-10: 「做成让 Cindy 自己画：插件提供「取模板图」和「换上形象」两个工具，我在新会话里附上角色图说一句
// 就自动画好换上」, and 「「换上形象」设成每次都要我点确认」 — declared with approval "each-call").
//   look_template: who (a buddy or an area, by the name the owner used) → the template picture,
//     stored in Cindy's media library so the agent's image tool can use it, and the prompt.
//   set_look: the picture the agent drew, handed over as an attachment → converted and checked as
//     in the window, saved as that buddy's or area's look (or restored), with a preview.
// The logic page runs them (logic.js) with the host's calls passed in; everything here is plain.

import { blockKey } from './arrange.js';
import { AREA_LOOK } from './model.js';
import { paintCharacter, PixelBuffer, CHAR_W, CHAR_H } from './sprites.js';
import { lookFor, THEMES } from './palette.js';
import { templateSheet, templateFromFrames, frameFor, STAND, convertPicture, MAX_SIDE } from './custom.js';
import { PRESETS, PRESET_REF, presetById, TEMPLATE_PRESET } from './lookpresets.js';
import { encodeLook, decodeLook, libraryId } from './customstore.js';
import { pictureProblem, lookMessages, budgetText, nextLookName } from './customui.js';
import { makeT } from './i18n.js';
import { encodePng } from './png.js';

export const TOOL_NAMES = ['look_template', 'check_look', 'set_look'];
/** Where the last check_look preview is remembered, among the previews kept for release. */
const CHECK_KEY = '#check';
const TEXT_MAX = 200; // a target as the owner said it

/** 'zh' when asked for, or when the owner wrote the name in Chinese; else 'en'. */
export function toolLang(args) {
  if (args && (args.language === 'zh' || args.language === 'en')) return args.language;
  return /[㐀-鿿]/.test(String((args && args.target) || '')) ? 'zh' : 'en';
}

/**
 * Everyone whose look can be changed, as in the window: each buddy, and each area the office shows —
 * a project, the standalone conversations, another computer, a buddy's own conversations.
 * { key, scope, name, label }: label is what a person would call it (matched and listed).
 */
export function lookTargets(model, t) {
  const out = [];
  for (const team of (model && model.teams) || []) {
    const name = String(team.title || '');
    if (team.kind === 'companion' && team.companionId) {
      out.push({ key: team.companionId, scope: 'buddy', name, label: name });
      out.push({ key: AREA_LOOK + blockKey(team), scope: 'buddyArea', name, label: t('custom_tool_buddyArea', { name }) });
    } else if (team.kind === 'project') out.push({ key: AREA_LOOK + blockKey(team), scope: 'project', name, label: name });
    else if (team.kind === 'standalone') out.push({ key: AREA_LOOK + blockKey(team), scope: 'standalone', name: '', label: t('custom_tool_standalone') });
    else if (team.kind === 'remote') out.push({ key: AREA_LOOK + blockKey(team), scope: 'remote', name, label: name });
  }
  // The standalone conversations have one fixed area, there or not: a look set now is worn by the
  // next one started.
  if (!out.some((x) => x.scope === 'standalone')) out.push({ key: AREA_LOOK + blockKey({ kind: 'standalone' }), scope: 'standalone', name: '', label: t('custom_tool_standalone') });
  return out.filter((x) => x.label && x.key.length <= 80);
}

const norm = (s) => String(s || '').toLowerCase().replace(/[\s「」『』“”"'‘’《》()（）[\]【】.,，。:：!！?？]/g, '');
const SCOPE_WORDS = [
  ['standalone', /^(独立对话|独立会话|standaloneconversations?|standalone)$/],
  ['buddyArea', /(开的对话|开的会话|的对话|的会话|sconversations?|conversations?)$/],
  ['project', /(项目|project)$|^(项目|project)/],
  ['remote', /(这台电脑|电脑上的会话|电脑上|电脑|computer|machine)$/],
];

/**
 * Who the owner meant: { target } or { error: 'TARGET_NOT_FOUND' | 'TARGET_AMBIGUOUS', candidates }.
 * A whole name wins; words such as 项目 / 开的对话 / 电脑 / project / conversations narrow it to that
 * kind; then a part of a name, if only one has it.
 */
export function resolveTarget(text, targets) {
  const q = norm(String(text || '').slice(0, TEXT_MAX));
  const none = { error: 'TARGET_NOT_FOUND', candidates: targets };
  if (!q || !targets.length) return none;
  const pick = (list) => (list.length === 1 ? { target: list[0] } : list.length > 1 ? { error: 'TARGET_AMBIGUOUS', candidates: list } : null);
  const whole = targets.filter((x) => norm(x.label) === q);
  if (whole.length) return pick(whole);
  for (const [scope, re] of SCOPE_WORDS) {
    if (!re.test(q)) continue;
    if (scope === 'standalone') return pick(targets.filter((x) => x.scope === 'standalone')) || none;
    const rest = q.replace(re, '');
    const inScope = targets.filter((x) => x.scope === scope);
    const named = inScope.filter((x) => norm(x.name) === rest);
    if (named.length) return pick(named);
    const part = rest ? inScope.filter((x) => norm(x.name).includes(rest)) : [];
    if (part.length) return pick(part);
  }
  const part = targets.filter((x) => x.scope !== 'buddyArea' && (norm(x.label).includes(q) || (q.length >= 2 && q.includes(norm(x.label)) && norm(x.label).length >= 2)));
  return pick(part) || none;
}

/** The candidates in words, for the agent to show or ask about. */
export function candidateText(list, t) {
  return list.slice(0, 40).map((x) => `${x.label}（${t('custom_tool_scope_' + x.scope)}）`).join('、');
}

// ── Pictures ────────────────────────────────────────────────────────────────────────────────

/** The code-drawn person, only if the built-in look cannot be read (it always can). */
function fallbackLook() {
  return lookFor(12345, 'companion', 1);
}

let presetFrames = null;
/** 雨衣女孩's pictures (owner: the template shows her), decoded once. */
async function templateFrames() {
  if (!presetFrames) {
    const p = presetById(TEMPLATE_PRESET);
    presetFrames = p ? await decodeLook(p.look) : null;
  }
  return presetFrames;
}

/** A buffer scaled by a whole number, as { width, height, data } for encoding. */
function scaled(buf, k) {
  const width = buf.w * k;
  const height = buf.h * k;
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const s = (Math.floor(y / k) * buf.w + Math.floor(x / k)) * 4;
    data.set(buf.data.subarray(s, s + 4), (y * width + x) * 4);
  }
  return { width, height, data };
}

/** The template picture for 'three' or 'full', 8 screen pixels per art pixel (as the window shows). */
export async function templatePixels(kind) {
  const k = kind === 'full' ? 'full' : 'three';
  const d = await templateFrames();
  const sheet = d ? templateFromFrames(d.frames, d.outlined, k, THEMES.light.outline) : templateSheet(paintCharacter, fallbackLook(), k, THEMES.light.outline);
  return scaled(sheet, 8);
}

// ── Saved looks (the built-in ones and the owner's library) ────────────────────────────────

/**
 * The looks that can be put on without a new picture: the built-in ones, then the owner's library,
 * newest first. store = customstore.looksFromStore's { assign, library }.
 * [{ ref, name, names (to match), kind, builtIn }]
 */
export function savedLooks(store, lang) {
  const out = PRESETS.map((p) => ({ ref: PRESET_REF + p.id, name: p.names[lang === 'zh' ? 'zh-CN' : 'en'] || p.id, names: [p.id, ...Object.values(p.names)], kind: p.look.k, builtIn: true }));
  const lib = (store && store.library) || {};
  const entries = Object.keys(lib).map((id) => [id, lib[id]]).sort((x, y) => (y[1].t || 0) - (x[1].t || 0));
  for (const [id, e] of entries) out.push({ ref: 'u:' + id, name: e.n || id, names: [id, e.n].filter(Boolean), kind: e.k, builtIn: false });
  return out;
}

/** Which saved look the owner meant: { look } or { error: 'LOOK_NOT_FOUND' | 'LOOK_AMBIGUOUS', candidates }. */
export function findSavedLook(text, list) {
  const q = norm(String(text || '').slice(0, TEXT_MAX));
  if (!q) return { error: 'LOOK_NOT_FOUND', candidates: list };
  const whole = list.filter((x) => x.names.some((n) => norm(n) === q));
  if (whole.length === 1) return { look: whole[0] };
  if (whole.length > 1) return { error: 'LOOK_AMBIGUOUS', candidates: whole };
  const part = list.filter((x) => x.names.some((n) => norm(n).includes(q)));
  if (part.length === 1) return { look: part[0] };
  return { error: part.length ? 'LOOK_AMBIGUOUS' : 'LOOK_NOT_FOUND', candidates: part.length ? part : list };
}

/** The stored look a saved-look ref stands for, or null. */
function storedLook(ref, store) {
  if (ref.startsWith(PRESET_REF)) {
    const p = presetById(ref.slice(PRESET_REF.length));
    return p ? p.look : null;
  }
  const lib = (store && store.library) || {};
  const id = ref.slice(2);
  if (!Object.prototype.hasOwnProperty.call(lib, id) || !lib[id] || typeof lib[id] !== 'object') return null;
  return withoutMeta(lib[id]);
}

/** A library entry without the library's name and day, which are not part of the look. */
function withoutMeta(entry) {
  const { n: _name, t: _day, ...look } = entry;
  return look;
}

const lookList = (list, t) => list.slice(0, 40).map((x) => `${x.name}（${t(x.builtIn ? 'custom_tool_builtIn' : x.kind === 'full' ? 'custom_tool_kind_full' : 'custom_tool_kind_three')}）`).join('、');

// Front, back, side, a walking step, at a desk, on the sofa, on a stool.
const PREVIEW_SLOTS = [STAND.down, STAND.up, STAND.left, 1, 4, 8, 23];

/** The new little person in a few poses on the office floor, 4× — what set_look shows in the chat. */
export function previewPixels(frames, outlined) {
  const gap = 4;
  const th = THEMES.light;
  const out = new PixelBuffer(gap + PREVIEW_SLOTS.length * (CHAR_W + gap), CHAR_H + 2 * gap);
  out.rect(0, 0, out.w, out.h, th.floor || '#efe7da');
  PREVIEW_SLOTS.forEach((slot, i) => {
    const f = frameFor(frames, slot);
    if (!f) return;
    const b = new PixelBuffer(CHAR_W, CHAR_H);
    b.data.set(f.data);
    if (!outlined) b.outline(th.outline);
    for (let y = 0; y < CHAR_H; y++) for (let x = 0; x < CHAR_W; x++) {
      const s = (y * CHAR_W + x) * 4;
      if (b.data[s + 3] < 128) continue;
      const d = ((gap + y) * out.w + gap + i * (CHAR_W + gap) + x) * 4;
      out.data.set([b.data[s], b.data[s + 1], b.data[s + 2], 255], d);
    }
  });
  return scaled(out, 4);
}

// ── The tools ───────────────────────────────────────────────────────────────────────────────

const fail = (errorCode, message) => ({ ok: false, errorCode, message });

/** The attachment refs a tool call carries (host fingerprints), at most a few. */
function refsOf(args) {
  const a = args && args.attachments;
  return Array.isArray(a) ? a.filter((x) => typeof x === 'string' && /^[A-Za-z0-9._-]{8,140}$/.test(x)).slice(0, 4) : [];
}

/**
 * Run a tool. deps (all async unless said):
 *   model() → the office model (fresh), or throws when the buddy and project lists can't be read;
 *   deposit(bytes, label) → { url, hash }; release(hash);
 *   readPicture(ref) → Uint8Array of the attachment's bytes; decode(bytes) → { width, height, data };
 *   library() → customstore.looksFromStore of what is stored ({ assign, library });
 *   saveLook(key, input) → customstore.saveLook(key, input): input null (restore), { ref } (a saved
 *     look) or { look, name } (a new one, kept in the library);
 *   previews() → { [key]: hash } kept for release; setPreview(key, hash | null);
 *   notify() — tell open offices to load the looks again (sync).
 * Returns { ok: true, result } or { ok: false, errorCode, message }.
 */
export async function runLookTool(tool, args, deps) {
  if (!TOOL_NAMES.includes(tool)) return fail('UNKNOWN_TOOL', `Unknown tool ${String(tool).slice(0, 40)}`);
  const a = args && typeof args === 'object' && !Array.isArray(args) ? args : {};
  const lang = toolLang(a);
  const t = makeT(lang === 'zh' ? 'zh-CN' : 'en'); // the string tables are 'zh-CN' and 'en'
  if (typeof a.target !== 'string' || !a.target.trim()) return fail('INVALID_ARGS', t('custom_tool_needTarget'));
  let model;
  try {
    model = await deps.model();
  } catch (_) {
    return fail('DATA_UNAVAILABLE', t('custom_tool_noData'));
  }
  const found = resolveTarget(a.target, lookTargets(model, t));
  if (found.error === 'TARGET_NOT_FOUND') return fail('TARGET_NOT_FOUND', t('custom_tool_notFound', { target: a.target.slice(0, TEXT_MAX), list: candidateText(found.candidates, t) }));
  if (found.error) return fail('TARGET_AMBIGUOUS', t('custom_tool_ambiguous', { target: a.target.slice(0, TEXT_MAX), list: candidateText(found.candidates, t) }));
  const target = found.target;
  const who = { name: target.label, kind: target.scope };
  if (tool === 'look_template') {
    const kind = a.kind === 'full' ? 'full' : 'three';
    const pic = await templatePixels(kind);
    const bytes = await encodePng(pic.width, pic.height, pic.data);
    let dep;
    try {
      dep = await deps.deposit(bytes, kind === 'full' ? 'office-buddies template (28 poses)' : 'office-buddies template (three views)');
    } catch (e) {
      return fail('MEDIA_UNAVAILABLE', t('custom_tool_noMedia', { reason: String((e && (e.code || e.message)) || e).slice(0, 80) }));
    }
    return {
      ok: true,
      result: {
        target: who,
        kind,
        template: dep.url,
        prompt: t(kind === 'full' ? 'custom_prompt_full' : 'custom_prompt_three'),
        next: t('custom_tool_next', { target: target.label }),
        // Looks that can be put on straight away (set_look with look: <name>), no drawing needed.
        saved_looks: savedLooks(await deps.library(), lang).map((x) => ({ name: x.name, kind: x.kind, built_in: x.builtIn })),
        xdt_image_urls: [dep.url],
      },
    };
  }
  // check_look and set_look
  // A preview picture is let go only when nothing else still shows the same one (the same drawing
  // put on two buddies or areas, or checked and then put on, is stored once).
  const releaseUnshared = async (old, prevs, key) => {
    if (old && !Object.entries(prevs).some(([k, h]) => k !== key && h === old)) await deps.release(old).catch(() => {});
  };
  if (tool === 'set_look' && a.save_only === true && (a.restore === true || (typeof a.look === 'string' && a.look.trim()))) return fail('INVALID_ARGS', t('custom_tool_keepNeedsPicture'));
  if (tool === 'set_look' && a.restore === true) {
    const r = await deps.saveLook(target.key, null);
    if (!r || !r.ok) return fail('SAVE_FAILED', t('custom_saveFailed'));
    const prevs = await deps.previews();
    const old = prevs[target.key];
    if (old) {
      await releaseUnshared(old, prevs, target.key);
      await deps.setPreview(target.key, null);
    }
    deps.notify();
    return { ok: true, result: { target: who, restored: true, note: t('custom_tool_restored', { target: target.label }) } };
  }
  // A picture of the look for the chat, remembered under key (a target, or CHECK_KEY for a check)
  // so the one it replaces can be let go.
  const preview = async (frames, outlined, result, key = target.key) => {
    try {
      const pic = previewPixels(frames, outlined);
      const dep = await deps.deposit(await encodePng(pic.width, pic.height, pic.data), 'office-buddies look preview');
      const prevs = await deps.previews();
      const old = prevs[key];
      if (old && old !== dep.hash) await releaseUnshared(old, prevs, key);
      await deps.setPreview(key, dep.hash);
      result.preview = dep.url;
      result.xdt_image_urls = [dep.url];
    } catch (_) { /* the result stands; only the picture of it is missing */ }
    return result;
  };
  const failed = (saved) => (saved && saved.code === 'budget' ? fail('NO_ROOM', budgetText(saved, t)) : fail('SAVE_FAILED', t('custom_saveFailed')));
  // A look already saved (built in, or in the owner's library): put on as it is.
  if (tool === 'set_look' && typeof a.look === 'string' && a.look.trim()) {
    const store = await deps.library();
    const list = savedLooks(store, lang);
    const hit = findSavedLook(a.look, list);
    if (hit.error) return fail(hit.error, t(hit.error === 'LOOK_AMBIGUOUS' ? 'custom_tool_lookAmbiguous' : 'custom_tool_lookNotFound', { look: a.look.slice(0, TEXT_MAX), list: lookList(hit.candidates, t) }));
    const obj = storedLook(hit.look.ref, store);
    const d = obj && (await decodeLook(obj));
    if (!d) return fail('SAVE_FAILED', t('custom_saveFailed'));
    const saved = await deps.saveLook(target.key, { ref: hit.look.ref });
    if (!saved || !saved.ok) return failed(saved);
    deps.notify();
    return { ok: true, result: await preview(d.frames, d.outlined, { target: who, saved: true, look: hit.look.name, kind: d.kind, warnings: [], note: t('custom_tool_reused', { target: target.label, look: hit.look.name }) }) };
  }
  const refs = refsOf(a);
  if (!refs.length) return fail('NO_PICTURE', t('custom_tool_noPicture'));
  let bytes;
  try {
    bytes = await deps.readPicture(refs[0]);
  } catch (_) {
    return fail('NO_PICTURE', t('custom_tool_noPicture'));
  }
  const reasons = (items) => lookMessages({ errors: items }, t, lang).errors.map((x) => x.replace(/[。.]+$/, '')).join(lang === 'zh' ? '；' : '; ');
  const reject = (items) => fail('PICTURE_REJECTED', t('custom_tool_rejected', { reasons: reasons(items) }));
  // As in the window: only a PNG, JPEG or WebP (by its bytes), at most 20 MB and MAX_SIDE a side,
  // checked before anything is decoded.
  const problem = bytes && bytes.length ? pictureProblem(bytes.length, bytes) : { code: 'unreadable' };
  if (problem) return reject([problem]);
  let img;
  try {
    img = await deps.decode(bytes);
  } catch (_) {
    return reject([{ code: 'unreadable' }]);
  }
  if (!img || img.width > MAX_SIDE || img.height > MAX_SIDE) return reject([{ code: 'tooBig', width: img ? img.width : 0, height: img ? img.height : 0, max: MAX_SIDE }]);
  const res = convertPicture(img, 'auto');
  if (!res.ok) return reject(res.errors);
  const warnings = lookMessages(res, t, lang).warnings;
  // check_look: how it would look, nothing saved — the owner says whether to put it on.
  if (tool === 'check_look') {
    return { ok: true, result: await preview(res.frames, res.outlined, { target: who, ok: true, kind: res.kind, warnings, note: t('custom_tool_checked', { target: target.label }) }, CHECK_KEY) };
  }
  const obj = await encodeLook(res.frames, res.kind, { outlined: res.outlined });
  if (!obj) return fail('SAVE_FAILED', t('custom_saveFailed'));
  // save_only (owner, 2026-12-10: 「生成形象后，现在只有换上或者取消的功能，要加个只保存到形象库的功能」):
  // the picture goes into the library and nobody puts it on.
  const keepOnly = a.save_only === true;
  // Kept in the owner's library (and put on): under the name given; else a drawing already there
  // keeps its name, and a new one is called "My look N", as the window calls it. Kept only, a
  // drawing there without a name gets one too, to be put on by later.
  let name = typeof a.name === 'string' ? a.name.trim().slice(0, 40) : '';
  let shown = name;
  if (!name) {
    const lib = ((await deps.library()) || {}).library || {};
    const id = libraryId(obj);
    const same = Object.values(lib).find((e) => e && typeof e === 'object' && libraryId(withoutMeta(e)) === id);
    if (same) shown = typeof same.n === 'string' ? same.n : '';
    if (!shown && (!same || keepOnly)) name = shown = nextLookName(lib, t);
  }
  if (keepOnly) {
    const kept = await deps.keepLook({ look: obj, name });
    if (!kept || !kept.ok) return failed(kept);
    deps.notify();
    const note = t(kept.kept ? 'custom_tool_kept' : 'custom_tool_keptSame', { look: shown });
    return { ok: true, result: await preview(res.frames, res.outlined, { target: who, saved: true, worn: false, look: shown, kind: res.kind, warnings, note }, CHECK_KEY) };
  }
  const saved = await deps.saveLook(target.key, { look: obj, name });
  if (!saved || !saved.ok) return failed(saved);
  deps.notify();
  // A picture of the result for the chat; the previous one for this target goes.
  const note = shown ? t('custom_tool_savedAs', { target: target.label, look: shown }) : t('custom_tool_saved', { target: target.label });
  return { ok: true, result: await preview(res.frames, res.outlined, { target: who, saved: true, ...(shown ? { look: shown } : {}), kind: res.kind, warnings, note }) };
}

