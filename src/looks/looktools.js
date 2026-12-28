// The tools with which Cindy's agent gives someone in the office a custom look from a chat (plugin/ghost.json describes
// them): look_template hands over the template and the prompt, the agent draws with an image tool of its own, check_look
// shows how it would look, set_look puts it on. The logic page runs them with the host's calls passed in.

import { blockKey } from '../office/arrange.js';
import { AREA_LOOK } from '../office/model.js';
import { PixelBuffer, CHAR_W, CHAR_H } from '../office/sprites.js';
import { THEMES } from '../office/palette.js';
import { templateFromFrames, frameFor, STAND, convertPicture, MAX_SIDE } from './custom.js';
import { PRESETS, PRESET_REF, presetById, TEMPLATE_PRESET } from './lookpresets.js';
import { LIBRARY_REF, encodeLook, decodeLook, libraryId, resolveLook } from './customstore.js';
import { pictureProblem, lookMessages, budgetText, nextLookName, lookPrompt } from './customui.js';
import { makeT } from '../shared/i18n.js';
import { encodePng } from '../shared/png.js';

export const TOOL_NAMES = ['look_template', 'check_look', 'set_look'];
/** The key of the last check's preview, among those of the targets. */
const CHECK_KEY = '#check';
const TEXT_MAX = 200;

/** As asked for, else by the name the owner wrote. */
export function toolLang(args) {
  if (args && (args.language === 'zh' || args.language === 'en')) return args.language;
  return /[㐀-鿿]/.test(String((args && args.target) || '')) ? 'zh' : 'en';
}

/** Everyone whose look can be changed, as in the window (customui.js lookTarget), with `label`: what a person would call it. */
export function lookTargets(model, t) {
  const out = [];
  for (const team of (model && model.teams) || []) {
    const name = String(team.title || '');
    if (team.kind === 'companion' && team.companionId) {
      out.push({ key: team.companionId, scope: 'buddy', name, label: name });
      out.push({ key: AREA_LOOK + blockKey(team), scope: 'buddyArea', name, label: t('custom_tool_buddyArea', { name }) });
    } else if (team.kind === 'project') out.push({ key: AREA_LOOK + blockKey(team), scope: 'project', name, label: name });
    else if (team.kind === 'standalone') out.push({ key: AREA_LOOK + blockKey(team), scope: 'standalone', name: '', label: t('custom_tool_standalone') });
    else if (team.kind === 'orca') out.push({ key: AREA_LOOK + blockKey(team), scope: 'orca', name: '', label: t('team_orca') });
    else if (team.kind === 'remote') out.push({ key: AREA_LOOK + blockKey(team), scope: 'remote', name, label: name });
  }
  // There or not: a look set now is worn by the next conversation started.
  if (!out.some((x) => x.scope === 'standalone')) out.push({ key: AREA_LOOK + blockKey({ kind: 'standalone' }), scope: 'standalone', name: '', label: t('custom_tool_standalone') });
  return out.filter((x) => x.label && x.key.length <= 80);
}

const norm = (s) => String(s || '').toLowerCase().replace(/[\s「」『』“”"'‘’《》()（）[\]【】.,，。:：!！?？]/g, '');
const SCOPE_WORDS = [
  ['standalone', /^(零散会话|零散对话|独立对话|独立会话|(the)?otherconversations?|standaloneconversations?|standalone)$/],
  ['buddyArea', /(开的对话|开的会话|的对话|的会话|sconversations?|conversations?)$/],
  ['project', /(项目|project)$|^(项目|project)/],
  ['remote', /(这台电脑|电脑上的会话|电脑上|电脑|computer|machine)$/],
];

/**
 * Who the owner meant: { target } or { error, candidates }. A whole name wins; then words such as 项目 or conversations
 * narrow it to that kind; then a part of a name, if only one has it.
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

function candidateText(list, t) {
  return list.slice(0, 40).map((x) => `${x.label}（${t('custom_tool_scope_' + x.scope)}）`).join('、');
}

// ── Pictures ──

let templateLook = null; // the preset the template shows, decoded once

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

/** The template, 8 pixels per art pixel as in the window. */
export async function templatePixels(kind) {
  templateLook ||= await decodeLook(presetById(TEMPLATE_PRESET).look);
  return scaled(templateFromFrames(templateLook.frames, templateLook.outlined, kind, THEMES.light.outline), 8);
}

// ── Looks there are already ──

/** The built-in looks, then the owner's, newest first: [{ ref, name, names (to match), kind, builtIn }]. */
export function savedLooks({ library }, lang) {
  const out = PRESETS.map((p) => ({ ref: PRESET_REF + p.id, name: p.names[lang === 'zh' ? 'zh-CN' : 'en'] || p.id, names: [p.id, ...Object.values(p.names)], kind: p.look.k, builtIn: true }));
  const entries = Object.entries(library).sort((x, y) => (y[1].t || 0) - (x[1].t || 0));
  for (const [id, e] of entries) out.push({ ref: LIBRARY_REF + id, name: e.n || id, names: [id, e.n].filter(Boolean), kind: e.k, builtIn: false });
  return out;
}

/** Which of them the owner meant: { look } or { error, candidates }. */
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

const lookList = (list, t) => list.slice(0, 40).map((x) => `${x.name}（${t(x.builtIn ? 'custom_tool_builtIn' : x.kind === 'full' ? 'custom_tool_kind_full' : 'custom_tool_kind_three')}）`).join('、');

// Front, back, side, a walking step, at a desk, on the sofa, on a stool.
const PREVIEW_SLOTS = [STAND.down, STAND.up, STAND.left, 1, 4, 8, 23];

/** The little person in a few poses on the office floor, 4×, for the chat. */
export function previewPixels(frames, outlined) {
  const gap = 4;
  const th = THEMES.light;
  const out = new PixelBuffer(gap + PREVIEW_SLOTS.length * (CHAR_W + gap), CHAR_H + 2 * gap);
  out.rect(0, 0, out.w, out.h, th.floor);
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

// ── The tools ──

const fail = (errorCode, message) => ({ ok: false, errorCode, message });

/** The attachments of a call, as the host names them. */
function refsOf(args) {
  const a = args && args.attachments;
  return Array.isArray(a) ? a.filter((x) => typeof x === 'string' && /^[A-Za-z0-9._-]{8,140}$/.test(x)).slice(0, 4) : [];
}

/**
 * Runs a tool: { ok: true, result } or { ok: false, errorCode, message }. `deps`, all async but notify:
 *   model()                        the office as it is, or throws when the lists cannot be read
 *   deposit(bytes, label)          into the media library → { url, hash }; release(hash) lets it go
 *   readPicture(ref)               an attachment's bytes; decode(bytes) → { width, height, data }
 *   library()                      customstore.js looksFromStore; saveLook and keepLook as there
 *   previews()                     { [key]: hash } of the previews to let go one day; setPreview(key, hash | null)
 *   notify()                       open offices load the looks again
 */
export async function runLookTool(tool, args, deps) {
  const a = args && typeof args === 'object' && !Array.isArray(args) ? args : {};
  const lang = toolLang(a);
  const t = makeT(lang === 'zh' ? 'zh-CN' : 'en');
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
        prompt: lookPrompt(kind, t),
        next: t('custom_tool_next', { target: target.label }),
        // These can be put on straight away, by name.
        saved_looks: savedLooks(await deps.library(), lang).map((x) => ({ name: x.name, kind: x.kind, built_in: x.builtIn })),
        xdt_image_urls: [dep.url],
      },
    };
  }
  // A preview is let go only when nothing else still shows the same one: the same drawing is stored once.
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
  // Remembered under its key, so that the one it replaces can be let go.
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
  if (tool === 'set_look' && typeof a.look === 'string' && a.look.trim()) {
    const store = await deps.library();
    const list = savedLooks(store, lang);
    const hit = findSavedLook(a.look, list);
    if (hit.error) return fail(hit.error, t(hit.error === 'LOOK_AMBIGUOUS' ? 'custom_tool_lookAmbiguous' : 'custom_tool_lookNotFound', { look: a.look.slice(0, TEXT_MAX), list: lookList(hit.candidates, t) }));
    const d = await decodeLook(resolveLook(hit.look.ref, store.library));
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
  // Before anything is decoded, as in the window.
  const problem = pictureProblem(bytes.length, bytes);
  if (problem) return reject([problem]);
  let img;
  try {
    img = await deps.decode(bytes);
  } catch (_) {
    return reject([{ code: 'unreadable' }]);
  }
  if (img.width > MAX_SIDE || img.height > MAX_SIDE) return reject([{ code: 'tooBig', width: img.width, height: img.height, max: MAX_SIDE }]);
  const res = convertPicture(img);
  if (!res.ok) return reject(res.errors);
  const warnings = lookMessages(res, t, lang).warnings;
  if (tool === 'check_look') {
    return { ok: true, result: await preview(res.frames, res.outlined, { target: who, ok: true, kind: res.kind, warnings, note: t('custom_tool_checked', { target: target.label }) }, CHECK_KEY) };
  }
  const obj = await encodeLook(res.frames, res.kind, { outlined: res.outlined });
  if (!obj) return fail('SAVE_FAILED', t('custom_saveFailed'));
  const keepOnly = a.save_only === true;
  // Without a name given a drawing that is there already keeps its own, and a new one is called "My look N". Kept only, one
  // that is there without a name gets one too, to be put on by.
  let name = typeof a.name === 'string' ? a.name.trim().slice(0, 40) : '';
  let shown = name;
  if (!name) {
    const { library } = await deps.library();
    const id = libraryId(obj);
    const same = Object.values(library).find((e) => libraryId(e) === id);
    if (same) shown = same.n || '';
    if (!shown && (!same || keepOnly)) name = shown = nextLookName(library, t);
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
  const note = shown ? t('custom_tool_savedAs', { target: target.label, look: shown }) : t('custom_tool_saved', { target: target.label });
  return { ok: true, result: await preview(res.frames, res.outlined, { target: who, saved: true, ...(shown ? { look: shown } : {}), kind: res.kind, warnings, note }) };
}

