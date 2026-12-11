// The custom look window (换形象, owner 2026-12-10: the owner's own character as a buddy; then for
// a whole project or area: "换的是整个项目或区域，以后来的新任务也用这一身"; then the look library:
// 「现在上传过的形象展示不出来……希望能看到历史形象直接换上去」): whose look it changes, what it says
// about a picture, which files it reads, the prompts and template, where looks are kept, the library
// and the preview.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeT, hasString } from '../src/i18n.js';
import { readKv, updateKv } from '../src/kvstore.js';
import { PixelBuffer, CHAR_W, CHAR_H, paintCharacter } from '../src/sprites.js';
import { lookFor } from '../src/palette.js';
import { SLOTS, STAND, MAX_SIDE, ROW_SIZES, TEMPLATE_GAP, convertPicture, frameFor, templateSheet, templateFromFrames } from '../src/custom.js';
import { PRESETS, PRESET_REF, TEMPLATE_PRESET, presetById } from '../src/lookpresets.js';
import { LOOKS_BUDGET, LIBRARY_REF, encodeLook, decodeLook, looksFromStore, resolveLook, saveLook, deleteLibraryLook } from '../src/customstore.js';
import { MAX_PICTURE_BYTES, LOOKS_LOCAL_KEY, LOOK_SCOPES, LOOK_NAME_MAX, sniffPicture, pictureSize, pictureProblem, pickPictureFile, lookTarget, lookWords, lookMessages, recognisedText, budgetText, lookPrompt, copyKeys, looksBackend, localKvFetch, lookRev, libraryTiles, lookOwners, ownerNames, inUseText, cindyTarget, cindyMessage, nextLookName, libraryUseText, previewRows, walkLoop, previewTile } from '../src/customui.js';
import { buildModel, AREA_LOOK } from '../src/model.js';
import { blockKey } from '../src/arrange.js';
import { demoSnapshot } from '../src/demo.js';

const zh = makeT('zh-CN');
const en = makeT('en');

/** A picture with solid blocks ("figures") on magenta, rows of the given sizes. */
function blocks(rowSizes, w = 16, h = 32, gap = 12) {
  const cols = Math.max(...rowSizes);
  const W = gap + cols * (w + gap);
  const H = gap + rowSizes.length * (h + gap);
  const data = new Uint8ClampedArray(W * H * 4);
  for (let i = 0; i < W * H; i++) data.set([255, 0, 255, 255], i * 4);
  rowSizes.forEach((n, r) => {
    for (let c = 0; c < n; c++) {
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const X = gap + c * (w + gap) + x;
        const Y = gap + r * (h + gap) + y;
        data.set(y < 10 ? [240, 200, 170, 255] : [40, 90, 200, 255], (Y * W + X) * 4);
      }
    }
  });
  return { width: W, height: H, data };
}

test('every check the converter can give has a short sentence in both languages, numbers filled in, one per code', () => {
  const result = {
    errors: [
      { code: 'tooBig', width: 5000, height: 300, max: MAX_SIDE },
      { code: 'count', want: 3, found: 2 },
      { code: 'rows', want: ROW_SIZES, found: [8, 5, 6, 8] },
      { code: 'count', want: 3, found: 5 },
      { code: 'tiny' },
      { code: 'background' },
      { code: 'unreadable' },
      { code: 'fileTooBig' },
    ],
    warnings: [{ code: 'extra', ignored: 2 }, { code: 'edge' }, { code: 'heights' }, { code: 'shrunk', slots: [3, 4] }, { code: 'notPixel', colors: 900 }, { code: 'clipped', slots: [1] }],
  };
  assert.deepEqual(lookMessages(result, zh, 'zh'), {
    errors: [
      '图片太大了（5000×300），边长不能超过 4096 像素',
      '要正好 3 个小人，现在找到 2 个（小人之间要分开）',
      '要 4 排，每排 8、5、7、8 个小人，现在每排是 8、5、6、8',
      '小人太小了，请让 AI 画大一点',
      '找不到背景：请让 AI 用纯色背景（推荐品红 #FF00FF）或透明背景',
      '读不出这张图片，请换 PNG、JPG 或 WebP',
      '文件太大了，不能超过 20 MB',
    ],
    warnings: [
      '多出 2 个小人，已忽略',
      '有小人贴着图片边缘，可能被裁掉了一块',
      '三个方向的小人高矮不一，已各自缩放',
      '有 2 个姿势太大，已缩小',
      '这张不太像像素画（颜色很多），已自动转换，可能偏糊',
      '有 1 个姿势超出了格子，超出部分被裁掉',
    ],
  });
  assert.deepEqual(lookMessages(result, en, 'en'), {
    errors: [
      'The picture is too large (5000×300); sides must be at most 4096 px.',
      'Needs exactly 3 figures; found 2 (keep them apart).',
      'Needs 4 rows of 8, 5, 7 and 8 figures; the rows have 8, 5, 6, 8.',
      'The figures are too small; ask the AI to draw them bigger.',
      'No background found: ask the AI for a solid background (magenta #FF00FF works best) or a transparent one.',
      "Can't read this picture; use PNG, JPG or WebP.",
      'The file is over 20 MB.',
    ],
    warnings: [
      '2 extra figures were left out.',
      'A figure touches the edge of the picture and may be cut off.',
      'The three views differ in height; each was scaled on its own.',
      '2 poses were too big and were shrunk.',
      "This doesn't look like pixel art (many colours); it was converted and may look soft.",
      '1 pose went past its cell and was cut.',
    ],
  });
  assert.equal(lookMessages({ warnings: [{ code: 'extra', ignored: 1 }] }, en, 'en').warnings[0], '1 extra figure was left out.');
  assert.equal(lookMessages({ errors: [{ code: 'rows', found: [] }] }, en, 'en').errors[0], 'Needs 4 rows of 8, 5, 7 and 8 figures; the rows have 0.');
});

test('an error the page has no words for reads as "can\'t read this picture"; such a warning is left out', () => {
  assert.deepEqual(lookMessages({ errors: [{ code: 'kind' }, { code: 'something new' }, null], warnings: [{ code: 'odd' }] }, en, 'en'), {
    errors: ["Can't read this picture; use PNG, JPG or WebP."],
    warnings: [],
  });
  assert.deepEqual(lookMessages(null, en, 'en'), { errors: [], warnings: [] });
  for (const lang of ['zh-CN', 'en']) {
    for (const code of ['unreadable', 'fileTooBig', 'tooBig', 'background', 'count', 'rows', 'tiny']) assert.ok(hasString(lang, 'custom_err_' + code), `${lang} error ${code}`);
    for (const code of ['extra', 'edge', 'heights', 'shrunk', 'notPixel', 'clipped']) assert.ok(hasString(lang, 'custom_warn_' + code), `${lang} warning ${code}`);
  }
});

test('the check says what the picture was taken for, from the converter itself (auto): three views or the full set', () => {
  const two = convertPicture(blocks([2]), 'auto');
  assert.equal(two.ok, false);
  assert.equal(recognisedText(two, en), 'Recognised: three views');
  assert.deepEqual(lookMessages(two, en, 'en').errors, ['Needs exactly 3 figures; found 2 (keep them apart).']);
  const three = convertPicture(blocks([3]), 'auto');
  assert.equal(three.ok, true);
  assert.equal(recognisedText(three, zh), '认出了三视图');
  const full = convertPicture(blocks(ROW_SIZES), 'auto');
  assert.equal(full.ok, true);
  assert.equal(full.kind, 'full');
  assert.equal(recognisedText(full, zh), '认出了全套 28 个动作');
  assert.equal(recognisedText(full, en), 'Recognised: the full set of 28 poses');
  assert.equal(previewRows(full.kind).flat().length, 28);
  const odd = convertPicture(blocks([8, 5, 6, 8]), 'auto');
  assert.equal(recognisedText(odd, en), 'Recognised: the full set of 28 poses');
  assert.deepEqual(lookMessages(odd, en, 'en').errors, ['Needs 4 rows of 8, 5, 7 and 8 figures; the rows have 8, 5, 6, 8.']);
  // Before it could tell (no background, or the file itself refused): nothing recognised.
  assert.equal(recognisedText({ ok: false, kind: 'auto', errors: [{ code: 'background' }] }, en), '');
  assert.equal(recognisedText({ ok: false, kind: null, errors: [{ code: 'fileTooBig' }] }, en), '');
});

// ── Files ─────────────────────────────────────────────────────────────────────────────────

const bytes = (...parts) => Uint8Array.from(parts.flatMap((p) => (typeof p === 'string' ? [...p].map((c) => c.charCodeAt(0)) : p)));
const be32 = (n) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
const png = (w, h) => bytes([0x89], 'PNG', [0x0d, 0x0a, 0x1a, 0x0a], be32(13), 'IHDR', be32(w), be32(h), [8, 6, 0, 0, 0]);
const jpeg = (w, h) => bytes([0xff, 0xd8], [0xff, 0xe0, 0, 16], 'JFIF', [0, 1, 1, 0, 0, 1, 0, 1, 0, 0], [0xff, 0xdb, 0, 4, 0, 0], [0xff, 0xc0, 0, 17, 8, h >> 8, h & 255, w >> 8, w & 255, 3]);
const riff = (chunk, body) => bytes('RIFF', [0, 0, 0, 0], 'WEBP', chunk, [0, 0, 0, 0], body);

test('only PNG, JPEG and WebP are read, told by their bytes (not their name), and their size comes from the header', () => {
  assert.equal(sniffPicture(png(10, 20)), 'png');
  assert.equal(sniffPicture(jpeg(10, 20)), 'jpeg');
  assert.equal(sniffPicture(riff('VP8 ', [0, 0, 0, 0x9d, 0x01, 0x2a, 10, 0, 20, 0])), 'webp');
  assert.equal(sniffPicture(bytes('GIF89a', [1, 0, 1, 0, 0, 0, 0])), null);
  assert.equal(sniffPicture(bytes('<svg xmlns="http://www.w3.org/2000/svg">')), null);
  assert.equal(sniffPicture(bytes([0x89], 'PN')), null, 'too short to tell');
  assert.deepEqual(pictureSize(png(1774, 887)), { width: 1774, height: 887 });
  assert.deepEqual(pictureSize(jpeg(1200, 900)), { width: 1200, height: 900 });
  assert.deepEqual(pictureSize(riff('VP8 ', [0, 0, 0, 0x9d, 0x01, 0x2a, 0x40, 0x06, 0x84, 0x03])), { width: 1600, height: 900 });
  const n = (1023 - 1) | ((767 - 1) << 14);
  assert.deepEqual(pictureSize(riff('VP8L', [0x2f, n & 255, (n >> 8) & 255, (n >> 16) & 255, (n >> 24) & 255])), { width: 1023, height: 767 });
  assert.deepEqual(pictureSize(riff('VP8X', [0, 0, 0, 0, 0x0f, 0x27, 0x00, 0x8f, 0x13, 0x00])), { width: 10000, height: 5008 });
  assert.equal(pictureSize(bytes([0xff, 0xd8, 0xff, 0xda, 0, 4, 0, 0, 0, 0, 0, 0])), null, 'a JPEG whose scan comes first');
});

test('a file is refused before it is read: over 20 MB, not a picture we read, or wider or taller than the converter takes', () => {
  assert.deepEqual(pictureProblem(MAX_PICTURE_BYTES + 1, png(10, 10)), { code: 'fileTooBig' });
  assert.equal(pictureProblem(MAX_PICTURE_BYTES, png(10, 10)), null);
  assert.deepEqual(pictureProblem(1000, bytes('GIF89a', [1, 0, 1, 0, 0, 0, 0])), { code: 'unreadable' });
  assert.deepEqual(pictureProblem(1000, png(5000, 300)), { code: 'tooBig', width: 5000, height: 300, max: MAX_SIDE });
  assert.deepEqual(pictureProblem(1000, jpeg(300, MAX_SIDE + 1)), { code: 'tooBig', width: 300, height: MAX_SIDE + 1, max: MAX_SIDE });
  assert.equal(pictureProblem(1000, png(MAX_SIDE, MAX_SIDE)), null);
  assert.equal(MAX_PICTURE_BYTES, 20 * 1024 * 1024);
});

test('of several files dropped or pasted, the picture is taken; anything else is still tried (and refused with words)', () => {
  assert.equal(pickPictureFile([{ name: 'notes.txt', type: 'text/plain' }, { name: 'sprite.png', type: 'image/png' }]).name, 'sprite.png');
  assert.equal(pickPictureFile([{ name: 'notes.txt', type: 'text/plain' }]).name, 'notes.txt');
  assert.equal(pickPictureFile([]), null);
  assert.equal(pickPictureFile(null), null);
});

// ── Whose look ──────────────────────────────────────────────────────────────────────────────

const NOW = 1_800_000_000_000;

/** The demo office (in `lang`) and, for an entity id, the window's target as the page asks for it. */
function demoOffice(lang = 'en') {
  const model = buildModel(demoSnapshot(0, NOW, lang), { now: NOW });
  const teamOf = (e) => (e ? model.teams.find((x) => x.id === e.teamId) : null);
  const target = (id, opts) => {
    const e = model.entities.get(id);
    assert.ok(e, id);
    return lookTarget(e, teamOf(e), opts);
  };
  return { model, teamOf, target };
}

test("the window is for anyone with a look key: a buddy their own, anyone else the whole area they sit in, by the area's name", () => {
  const { model, target } = demoOffice('en');
  const key = (id) => model.entities.get(id).lookKey;
  assert.deepEqual(target('companion:demo-buddy-apricot'), { key: 'demo-buddy-apricot', scope: 'buddy', name: 'Apricot' });
  // A project task: the whole project, by its title.
  assert.deepEqual(target('task:demo-t1'), { key: key('task:demo-t1'), scope: 'project', name: 'office-buddies' });
  assert.match(key('task:demo-t1'), /^area:p:[0-9a-z]+$/);
  assert.deepEqual(target('task:demo-t12'), target('task:demo-t1'), 'an empty desk of the project: the same project');
  // A standalone conversation: all of them (no name).
  assert.deepEqual(target('session:demo-s1'), { key: 'area:standalone', scope: 'standalone', name: '' });
  assert.deepEqual(target('session:demo-s2'), target('session:demo-s1'));
  // A conversation on another computer: that computer's, by its name.
  assert.deepEqual(target('session:demo-dev2::s5'), { key: key('session:demo-dev2::s5'), scope: 'remote', name: 'Studio Mac' });
  assert.match(key('session:demo-dev2::s5'), /^area:r:[0-9a-z]+$/);
  // A conversation a buddy started: that buddy's conversations, by the buddy's name (not the buddy's own look).
  assert.deepEqual(target('session:demo-s3'), { key: key('session:demo-s3'), scope: 'buddyArea', name: 'Apricot' });
  assert.match(key('session:demo-s3'), /^area:c:[0-9a-z]+$/);
  assert.notEqual(target('session:demo-s3').key, target('companion:demo-buddy-apricot').key);
  // Specialists go with the one they help: a project task's helper changes that project, a buddy's helper the buddy's conversations.
  assert.deepEqual(target('session:demo-w1'), target('task:demo-t1'));
  assert.deepEqual(target('session:demo-w4'), target('session:demo-s3'));
  // Everyone on the floor gets one, and it is always the key the office draws them by.
  for (const e of model.entities.values()) {
    const t = target(e.id);
    assert.ok(t, e.id);
    assert.equal(t.key, e.lookKey, e.id);
    assert.ok(LOOK_SCOPES.includes(t.scope), e.id);
    assert.equal(t.scope === 'buddy', e.kind === 'companion', e.id);
  }
  // Names in the office's language.
  assert.equal(demoOffice('zh').target('session:demo-dev2::s5').name, '工作室 Mac');
  assert.equal(demoOffice('zh').target('session:demo-s3').name, '阿杏');
});

test('the window is not offered inside Cindy on demo data (for anyone), nor without a look key or an area', () => {
  const { target } = demoOffice('en');
  for (const id of ['companion:demo-buddy-doudou', 'task:demo-t1', 'session:demo-s1', 'session:demo-dev2::s5', 'session:demo-s3', 'session:demo-w1']) {
    assert.equal(target(id, { mode: 'plugin', demo: true }), null, `${id}: made-up people take no room in Cindy`);
    assert.equal(target(id, { mode: 'app', demo: true }), null, `${id}: nor in the title-bar view`);
    assert.deepEqual(target(id, { mode: 'app', demo: false }), target(id), `${id}: offered there on real data`);
    assert.deepEqual(target(id, { mode: 'standalone', demo: true }), target(id), `${id}: offered in the standalone preview`);
    assert.deepEqual(target(id, { mode: 'plugin', demo: false }), target(id), `${id}: offered on real data`);
  }
  const project = { id: 'project:/x', kind: 'project', title: 'x' };
  assert.deepEqual(lookTarget({ kind: 'task', lookKey: 'area:p:abc' }, project), { key: 'area:p:abc', scope: 'project', name: 'x' });
  assert.deepEqual(lookTarget({ kind: 'worker', lookKey: 'area:p:abc' }, project), { key: 'area:p:abc', scope: 'project', name: 'x' });
  assert.deepEqual(lookTarget({ kind: 'session', lookKey: 'area:standalone' }, { kind: 'standalone', title: 'ignored' }), { key: 'area:standalone', scope: 'standalone', name: '' });
  assert.deepEqual(lookTarget({ kind: 'companion', name: 'Bean', lookKey: 'bot_1_aaaaaa' }, null), { key: 'bot_1_aaaaaa', scope: 'buddy', name: 'Bean' }, 'a buddy needs no area');
  assert.equal(lookTarget(null, project), null);
  assert.equal(lookTarget(undefined, undefined), null);
  assert.equal(lookTarget({ kind: 'task' }, project), null, 'no look key');
  assert.equal(lookTarget({ kind: 'task', lookKey: '' }, project), null);
  assert.equal(lookTarget({ kind: 'companion', open: { kind: 'companion', companionId: 'bot_1' } }, null), null, 'a buddy without a look key');
  assert.equal(lookTarget({ kind: 'task', lookKey: 'area:p:abc' }, null), null, 'no area to name');
  for (const kind of ['lounge', 'constructor', '__proto__', '']) assert.equal(lookTarget({ kind: 'task', lookKey: 'area:p:abc' }, { kind, title: 'x' }), null, kind);
});

test('the window says whose look it changes: a buddy by name; an area by name, with a line on who wears it, now and later', () => {
  const words = (scope, name, t) => lookWords({ key: 'k', scope, name }, t);
  assert.deepEqual(words('buddy', '阿杏', zh), {
    title: '给 阿杏 换形象',
    who: '',
    intro: '用你自己的卡通角色当 阿杏 的小人：让图像 AI 照着模板画好，再把图传回来。图片只在这台电脑上转换，不会传出去，也不保存，只把转换出的小人放进形象库。',
    saved: '阿杏 换上了新形象',
    restored: '阿杏 恢复了默认形象',
  });
  assert.equal(words('buddy', 'Apricot', en).title, 'Custom look for Apricot');
  assert.deepEqual([words('project', 'office-buddies', zh).title, words('project', 'office-buddies', zh).who], ['给「office-buddies」项目换形象', '这个项目里的所有人都会换成这个形象，以后新来的任务和来帮忙的专家也一样。']);
  assert.deepEqual([words('project', 'office-buddies', en).title, words('project', 'office-buddies', en).who], ['Custom look for the office-buddies project', 'Everyone in this project wears it, including tasks that start later and the specialists who help.']);
  assert.deepEqual([words('standalone', '', zh).title, words('standalone', '', zh).who], ['给独立对话换形象', '所有独立对话都会换成这个形象，以后新开的对话和来帮忙的专家也一样。']);
  assert.deepEqual([words('standalone', '', en).title, words('standalone', '', en).who], ['Custom look for standalone conversations', 'All standalone conversations wear it, including ones that start later and the specialists who help.']);
  assert.deepEqual([words('remote', '工作室 Mac', zh).title, words('remote', '工作室 Mac', zh).who], ['给「工作室 Mac」上的会话换形象', '这台电脑上的所有会话都会换成这个形象，以后新开的会话和来帮忙的专家也一样。']);
  assert.deepEqual([words('remote', 'Studio Mac', en).title, words('remote', 'Studio Mac', en).who], ['Custom look for conversations on Studio Mac', 'All conversations on this computer wear it, including ones that start later and the specialists who help.']);
  assert.deepEqual([words('buddyArea', '阿杏', zh).title, words('buddyArea', '阿杏', zh).who], ['给 阿杏 开的对话换形象', '阿杏 开的所有对话都会换成这个形象，以后新开的对话和来帮忙的专家也一样；阿杏 自己的形象不变。']);
  assert.deepEqual([words('buddyArea', 'Apricot', en).title, words('buddyArea', 'Apricot', en).who], ["Custom look for Apricot's conversations", "All of Apricot's conversations wear it, including ones that start later and the specialists who help; Apricot keeps their own look."]);
  // What is said once saved or restored names the area too.
  assert.equal(words('project', 'office-buddies', zh).saved, '「office-buddies」项目换上了新形象');
  assert.equal(words('project', 'office-buddies', en).restored, 'The default look is back for the office-buddies project');
  assert.equal(words('standalone', '', en).saved, 'Standalone conversations have a new look');
  assert.equal(words('remote', '工作室 Mac', zh).restored, '「工作室 Mac」上的会话恢复了默认形象');
  assert.equal(words('buddyArea', 'Apricot', en).saved, "Apricot's conversations have a new look");
  for (const t of [zh, en]) {
    for (const scope of LOOK_SCOPES) {
      const w = words(scope, 'N', t);
      // The card's button keeps its short label; its accessible name is the title, which contains it.
      assert.ok(w.title.includes(t('custom_open')), `${scope}: "${w.title}" contains "${t('custom_open')}"`);
      assert.equal(Boolean(w.who), scope !== 'buddy', scope);
      for (const s of Object.values(w)) assert.doesNotMatch(s, /[{}]/, `${scope}: nothing left to fill in`);
      if (scope !== 'buddy') assert.equal(w.intro, t('custom_intro_area'), 'an area has no single name to put in the intro');
    }
  }
  assert.equal(lookWords({ scope: 'other', name: 'X' }, en).title, 'Custom look for X', 'a scope it does not know reads as a buddy');
  for (const lang of ['zh-CN', 'en']) {
    for (const scope of LOOK_SCOPES.filter((x) => x !== 'buddy')) {
      for (const k of ['custom_title_', 'custom_who_', 'custom_saved_', 'custom_restored_']) assert.ok(hasString(lang, k + scope), `${lang} ${k}${scope}`);
    }
    assert.ok(hasString(lang, 'custom_intro_area'), lang);
  }
});

// ── Step 1: the prompt ──────────────────────────────────────────────────────────────────────

test('the prompt for each template, as written, in both languages', () => {
  assert.match(lookPrompt('three', zh), /^图 1 是我的角色，图 2 是像素小人模板。/);
  assert.match(lookPrompt('three', zh), /依次是正面、背面、朝左的侧面/);
  assert.match(lookPrompt('full', zh), /^图 1 是我的角色，图 2 是像素小人动作模板：4 排共 28 个姿势（每排 8、5、7、8 个）。/);
  assert.match(lookPrompt('three', en), /^Image 1 is my character\. Image 2 is a pixel-art sprite template\./);
  assert.match(lookPrompt('full', en), /28 poses in 4 rows \(8, 5, 7 and 8 figures\)/);
  for (const t of [zh, en]) for (const kind of ['three', 'full']) {
    assert.match(lookPrompt(kind, t), /#FF00FF/);
    assert.doesNotMatch(lookPrompt(kind, t), /[{}]/, 'nothing left to fill in');
  }
  assert.equal(lookPrompt('anything', en), lookPrompt('three', en));
  assert.match(zh('custom_advice'), /#00FF00/);
  assert.match(en('custom_advice'), /#00FF00/);
});

test('the template is 雨衣女孩 for everyone (she comes with the plugin: a full set with her own outline), laid out as the prompt describes', async () => {
  assert.equal(presetById(TEMPLATE_PRESET), PRESETS[0]);
  const d = await decodeLook(resolveLook(PRESET_REF + TEMPLATE_PRESET, {}));
  assert.ok(d, 'she decodes like any kept look');
  assert.equal(d.kind, 'full');
  assert.equal(d.outlined, true);
  const outline = '#2e2c33';
  for (const kind of ['three', 'full']) {
    const tpl = templateFromFrames(d.frames, d.outlined, kind, outline);
    const before = templateSheet(paintCharacter, lookFor(1, 'companion', 0), kind, outline);
    assert.deepEqual([tpl.w, tpl.h], [before.w, before.h], `${kind}: the layout the prompt describes`);
  }
  // Her own front picture, as she is (no second outline), where the code-drawn person stood.
  const tpl = templateFromFrames(d.frames, d.outlined, 'three', outline);
  const front = frameFor(d.frames, STAND.down);
  let same = 0;
  for (let y = 0; y < CHAR_H; y++) for (let x = 0; x < CHAR_W; x++) {
    const i = (y * CHAR_W + x) * 4;
    if (front.data[i + 3] < 128) continue;
    const o = ((TEMPLATE_GAP + y) * tpl.w + TEMPLATE_GAP + x) * 4;
    assert.deepEqual([...tpl.data.slice(o, o + 3)], [...front.data.slice(i, i + 3)], `${x},${y}`);
    same++;
  }
  assert.ok(same > 200, 'a whole figure');
});

test('copying falls back to saying which keys copy: ⌘C on a Mac, Ctrl+C elsewhere', () => {
  assert.equal(copyKeys('MacIntel'), '⌘C');
  assert.equal(copyKeys('Win32'), 'Ctrl+C');
  assert.equal(copyKeys(''), 'Ctrl+C');
  assert.equal(zh('custom_copyKeys', { keys: copyKeys('MacIntel') }), '按 ⌘C 复制');
  assert.equal(en('custom_copyKeys', { keys: copyKeys('Linux x86_64') }), 'Press Ctrl+C to copy');
});

// ── Keeping looks ───────────────────────────────────────────────────────────────────────────

test('a save refused for room says the look library is full, how much it uses and the limit, in KB, and to delete a few looks; a look too big even alone says so', () => {
  const full = { ok: false, code: 'budget', used: 24600, need: 5200, budget: LOOKS_BUDGET };
  assert.equal(budgetText(full, zh), '形象库已经满了：一共 25 KB，上限 28 KB。删掉几个不用的形象再试');
  assert.equal(budgetText(full, en), 'The look library is full: 25 KB of 28 KB used. Delete a few looks you no longer use and try again.');
  assert.equal(budgetText({ ok: false, code: 'budget', used: 20000, need: 9000 }, en, LOOKS_BUDGET), 'The look library is full: 20 KB of 28 KB used. Delete a few looks you no longer use and try again.');
  // Deleting other looks would not help: the look alone is more than the room.
  assert.equal(budgetText({ ok: false, code: 'budget', used: 2, need: 31000, budget: LOOKS_BUDGET }, en), 'This look is too big to keep (31 KB; the limit is 28 KB). Use three views instead, or ask the AI for a simpler drawing.');
  assert.equal(budgetText({ ok: false, code: 'budget', used: 9000, need: 29500, budget: LOOKS_BUDGET }, zh), '这个形象太大了，存不下（要 30 KB，上限 28 KB）。可以改用三视图，或请 AI 画得简单些');
});

test("looks are kept in Cindy's /kv inside Cindy, in the page's own storage without it (standalone preview, harness from a file)", () => {
  assert.equal(looksBackend('plugin', 'cindy-plugin:'), 'kv');
  assert.equal(looksBackend('plugin', 'http:'), 'kv');
  assert.equal(looksBackend('plugin', 'file:'), 'local');
  assert.equal(looksBackend('standalone', 'file:'), 'local');
  assert.equal(looksBackend('standalone', 'https:'), 'local');
  // The title-bar view reaches /kv through the plugin's tool, whatever its own address.
  assert.equal(looksBackend('app', 'cindy-mcp-app:'), 'kv');
  assert.equal(looksBackend('app', 'file:'), 'kv');
});

test("without Cindy, the page's storage stands in for /kv: the same helpers read and change one field and keep the others", async () => {
  const mem = new Map();
  const storage = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)) };
  const fetchFn = localKvFetch(storage, 'looks-test');
  assert.deepEqual(await readKv(fetchFn), {});
  await updateKv({ note: 'kept' }, { fetchFn });
  await updateKv({ looks: { bot_1: { v: 1 } } }, { fetchFn });
  assert.deepEqual(await readKv(fetchFn), { note: 'kept', looks: { bot_1: { v: 1 } } });
  await updateKv({ looks: undefined }, { fetchFn });
  assert.deepEqual(await readKv(fetchFn), { note: 'kept' });
  assert.deepEqual([...mem.keys()], ['looks-test']);
  mem.set('looks-test', '{not json');
  assert.deepEqual(await readKv(fetchFn), {}, 'a broken entry reads as nothing saved');
  const full = localKvFetch({ getItem: () => null, setItem: () => { throw new Error('QuotaExceededError'); } });
  await assert.rejects(updateKv({ looks: {} }, { fetchFn: full }), /Quota/, 'a full storage is an error the window can show');
});

test('without Cindy, a look goes through the real store into the page\'s storage, room check included, and back', async () => {
  const mem = new Map();
  const storage = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)) };
  const kv = { fetchFn: localKvFetch(storage, LOOKS_LOCAL_KEY), locks: null };
  const res = convertPicture(blocks([3]), 'auto');
  const look = await encodeLook(res.frames, res.kind, { outlined: res.outlined });
  assert.ok(look);
  const saved = await saveLook('bot_1_aaaaaa', { look }, kv);
  assert.equal(saved.ok, true);
  assert.deepEqual(Object.keys(saved.assign), ['bot_1_aaaaaa']);
  assert.deepEqual([...mem.keys()], [LOOKS_LOCAL_KEY]);
  const back = looksFromStore(await readKv(kv.fetchFn));
  const mine = resolveLook(back.assign.bot_1_aaaaaa, back.library);
  assert.equal(lookRev(mine), lookRev(resolveLook(saved.ref, saved.library)));
  const d = await decodeLook(mine);
  assert.equal(d.kind, 'three');
  assert.deepEqual([...d.frames[STAND.down].data], [...res.frames[STAND.down].data]);
  // Restoring the default takes the look off; it stays in the library, to put on again.
  const off = await saveLook('bot_1_aaaaaa', null, kv);
  assert.deepEqual([off.ok, off.assign, Object.keys(off.library)], [true, {}, Object.keys(saved.library)]);
  assert.deepEqual(Object.keys(await readKv(kv.fetchFn)), ['lookLibrary']);
  const refused = await saveLook('bot_2', { look }, { fetchFn: localKvFetch({ getItem: () => null, setItem: () => { throw new Error('QuotaExceededError'); } }) });
  assert.deepEqual(refused, { ok: false, code: 'kv' }, 'a full storage is "couldn\'t save"');
});

test("an area's look is kept under its look key like a buddy's, side by side, and every key the office hands out is one the store takes", async () => {
  const mem = new Map();
  const storage = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)) };
  const kv = { fetchFn: localKvFetch(storage, LOOKS_LOCAL_KEY), locks: null };
  const res = convertPicture(blocks([3]), 'auto');
  const look = await encodeLook(res.frames, res.kind, { outlined: res.outlined });
  const { model, teamOf } = demoOffice('en');
  const keys = new Set([...model.entities.values()].map((e) => e.lookKey));
  const scratch = new Map();
  const anyKey = { fetchFn: localKvFetch({ getItem: (k) => (scratch.has(k) ? scratch.get(k) : null), setItem: (k, v) => scratch.set(k, String(v)) }) };
  for (const k of keys) assert.equal((await saveLook(k, { look }, anyKey)).ok, true, k);
  const project = model.entities.get('task:demo-t1').lookKey;
  assert.equal(project, AREA_LOOK + blockKey(teamOf(model.entities.get('task:demo-t1'))));
  assert.equal((await saveLook('demo-buddy-apricot', { look }, kv)).ok, true);
  const saved = await saveLook(project, { look }, kv);
  assert.equal(saved.ok, true);
  assert.deepEqual(Object.keys(saved.assign).sort(), [project, 'demo-buddy-apricot'].sort());
  for (const k of ['area:standalone', model.entities.get('session:demo-dev2::s5').lookKey, model.entities.get('session:demo-s3').lookKey]) assert.equal((await saveLook(k, { look }, kv)).ok, true, k);
  const back = looksFromStore(await readKv(kv.fetchFn));
  assert.equal(Object.keys(back.assign).length, 5);
  assert.equal(Object.keys(back.library).length, 1, 'the same picture on five is kept once');
  assert.equal(back.assign[project], saved.ref);
  assert.equal((await decodeLook(resolveLook(back.assign['area:standalone'], back.library))).kind, 'three');
  // Restoring a project's default look leaves the buddy and the other areas as they were.
  const restored = await saveLook(project, null, kv);
  assert.equal(restored.ok, true);
  assert.deepEqual(Object.keys(restored.assign).sort(), Object.keys(back.assign).filter((k) => k !== project).sort());
  assert.deepEqual(Object.keys(looksFromStore(await readKv(kv.fetchFn)).assign).sort(), Object.keys(restored.assign).sort());
});

/** A store in this page's own storage, as the window keeps looks without Cindy. */
function pageStore() {
  const mem = new Map();
  const storage = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)) };
  return { mem, kv: { fetchFn: localKvFetch(storage, LOOKS_LOCAL_KEY), locks: null } };
}

test("an uploaded look is kept under the name typed and shows in the window's library after the presets, worn by whoever it was saved for; any buddy or area can put it, or a preset, on by reference", async () => {
  const { kv } = pageStore();
  const res = convertPicture(blocks([3]), 'auto');
  const look = await encodeLook(res.frames, res.kind, { outlined: res.outlined });
  const saved = await saveLook('bot_1_aaaaaa', { look, name: 'Bean' }, kv);
  assert.equal(saved.ok, true);
  assert.ok(saved.ref.startsWith(LIBRARY_REF), saved.ref);
  const back = looksFromStore(await readKv(kv.fetchFn));
  assert.deepEqual(libraryTiles(back, 'bot_1_aaaaaa', en, 'en').map((x) => [x.ref, x.name, x.current]), [...PRESETS.map((p) => [PRESET_REF + p.id, p.names.en, false]), [saved.ref, 'Bean', true]]);
  // Every look key the office hands out takes a look by reference: a preset, or one of the owner's.
  const { model } = demoOffice('en');
  const keys = [...new Set([...model.entities.values()].map((e) => e.lookKey))];
  for (const k of keys) assert.equal((await saveLook(k, { ref: PRESET_REF + 'raincoat' }, kv)).ok, true, k);
  assert.equal((await saveLook('area:standalone', { ref: saved.ref }, kv)).ok, true);
  const now = looksFromStore(await readKv(kv.fetchFn));
  assert.equal(now.assign['area:standalone'], saved.ref);
  assert.equal(now.assign['demo-buddy-apricot'], PRESET_REF + 'raincoat');
  assert.equal(now.assign.bot_1_aaaaaa, saved.ref, 'the buddy it was saved for still wears it');
  assert.deepEqual(libraryTiles(now, 'demo-buddy-apricot', en, 'en').map((x) => [x.name, x.current, x.users.length]), [['Raincoat girl', true, keys.length - 1], ...PRESETS.slice(1).map((p) => [p.names.en, false, 0]), ['Bean', false, 2]]);
});

// ── The look library ────────────────────────────────────────────────────────────────────────

test("the library: the looks that come with the plugin first (雨衣女孩, then the buddies' own, named in the interface language), then the owner's own, newest first; one without a name is Untitled", () => {
  const library = {
    old: { k: 'three', n: 'Old cat', t: 20400 },
    b: { k: 'three', n: ' New cat ', t: 20431 },
    c: { k: 'full', t: 20431 }, // added the same day as b, kept after it: the newer
    noDay: { k: 'three', n: 'Undated' },
  };
  const tiles = libraryTiles({ assign: {}, library }, 'bot_1', en, 'en');
  const built = PRESETS.length;
  assert.ok(built >= 7 && PRESETS[0].id === 'raincoat');
  assert.deepEqual(tiles.map((x) => x.ref), [...PRESETS.map((p) => PRESET_REF + p.id), LIBRARY_REF + 'c', LIBRARY_REF + 'b', LIBRARY_REF + 'old', LIBRARY_REF + 'noDay']);
  assert.deepEqual(tiles.map((x) => x.id), [...PRESETS.map((p) => p.id), 'c', 'b', 'old', 'noDay']);
  assert.deepEqual(tiles.map((x) => x.name), ['Raincoat girl', 'Headphones', 'Bun and glasses', 'Blonde with scarf', 'Long dark hair', 'Red with glasses', 'White cap', 'Untitled', 'New cat', 'Old cat', 'Undated']);
  assert.deepEqual(tiles.map((x) => x.kind), [...PRESETS.map(() => 'full'), 'full', 'three', 'three', 'three']);
  assert.deepEqual(tiles.map((x) => x.preset), [...PRESETS.map(() => true), false, false, false, false]);
  assert.deepEqual(tiles.map((x) => x.named), [...PRESETS.map(() => true), false, true, true, true]);
  assert.deepEqual(libraryTiles({ assign: {}, library }, 'bot_1', zh, 'zh-CN').map((x) => x.name), ['雨衣女孩', '蓝衣耳机', '丸子头眼镜', '金发围巾', '紫衣长发', '红衣眼镜', '白帽青衣', '未命名', 'New cat', 'Old cat', 'Undated']);
  assert.equal(tiles.slice(built).length, 4);
  // Nothing kept (or nothing readable): the presets alone.
  for (const state of [{}, null, { assign: 'x', library: [1] }]) assert.deepEqual(libraryTiles(state, 'bot_1', en, 'en').map((x) => x.ref), PRESETS.map((p) => PRESET_REF + p.id));
});

test('the look the one the window is for wears now is marked, and every tile knows who wears it', () => {
  const library = { a: { k: 'three', n: 'A', t: 2 }, b: { k: 'three', n: 'B', t: 1 } };
  const assign = { bot_1: LIBRARY_REF + 'a', 'area:standalone': LIBRARY_REF + 'a', bot_2: PRESET_REF + 'raincoat', 'area:p:gone': LIBRARY_REF + 'zzz' };
  const tiles = libraryTiles({ assign, library }, 'bot_1', en, 'en');
  const by = Object.fromEntries(tiles.map((x) => [x.id, x]));
  assert.deepEqual(tiles.filter((x) => x.current).map((x) => x.id), ['a']);
  assert.deepEqual(by.a.users, ['bot_1', 'area:standalone']);
  assert.deepEqual(by.raincoat.users, ['bot_2']);
  assert.deepEqual(by.b.users, [], 'worn by nobody: it can be deleted');
  assert.deepEqual(libraryTiles({ assign, library }, 'bot_2', en, 'en').filter((x) => x.current).map((x) => x.id), ['raincoat']);
  // Wearing nothing, or a look no longer kept: nothing is marked.
  for (const key of ['bot_3', 'area:p:gone', '', '__proto__', null]) assert.ok(!libraryTiles({ assign, library }, key, en, 'en').some((x) => x.current), String(key));
});

test("a look left without a name is My look N, the first N no look has; a name as long as the store keeps fits the name fields", async () => {
  assert.equal(nextLookName({}, zh), '我的形象 1');
  assert.equal(nextLookName(null, en), 'My look 1');
  assert.equal(nextLookName({ a: { n: 'Cat' }, b: {} }, en), 'My look 3');
  assert.equal(nextLookName({ a: { n: 'My look 2' } }, en), 'My look 3', 'one already has it: the next');
  assert.equal(nextLookName({ a: { n: '我的形象 2' }, b: { n: '我的形象 3' } }, zh), '我的形象 4');
  // The name fields take what the store keeps (40 characters), no more and no less.
  assert.equal(LOOK_NAME_MAX, 40);
  const { kv } = pageStore();
  const res = convertPicture(blocks([3]), 'auto');
  const look = await encodeLook(res.frames, res.kind, { outlined: res.outlined });
  const long = '形'.repeat(LOOK_NAME_MAX);
  const saved = await saveLook('bot_1', { look, name: long + '多' }, kv);
  const back = looksFromStore(await readKv(kv.fetchFn));
  assert.equal(libraryTiles(back, 'bot_1', zh, 'zh-CN')[PRESETS.length].name, long);
  assert.equal(libraryTiles(back, 'bot_1', zh, 'zh-CN')[PRESETS.length].named, true);
  assert.ok(saved.ok);
});

test('a look someone wears cannot be deleted: the window says who, by the names the office uses (those not shown now, counted), and what to do first', () => {
  const { model, target } = demoOffice('en');
  const apricot = 'demo-buddy-apricot';
  const project = target('task:demo-t1').key;
  const remote = target('session:demo-dev2::s5').key;
  const theirs = target('session:demo-s3').key;
  assert.deepEqual(lookOwners([apricot, project, 'area:standalone', remote, theirs, 'area:p:gone'], model), [
    { key: apricot, scope: 'buddy', name: 'Apricot' },
    { key: project, scope: 'project', name: 'office-buddies' },
    { key: 'area:standalone', scope: 'standalone', name: '' },
    { key: remote, scope: 'remote', name: 'Studio Mac' },
    { key: theirs, scope: 'buddyArea', name: 'Apricot' },
  ]);
  const todo = ' Give them another look or restore their default look first, then delete it.';
  assert.equal(inUseText('Cat', [apricot], model, en, 'en'), '"Cat" is in use by Apricot.' + todo);
  assert.equal(inUseText('Cat', [apricot, project], model, en, 'en'), '"Cat" is in use by Apricot and the office-buddies project.' + todo);
  assert.equal(inUseText('Cat', [project, 'area:standalone', remote, theirs, 'area:p:gone'], model, en, 'en'),
    '"Cat" is in use by the office-buddies project, standalone conversations, conversations on Studio Mac, Apricot\'s conversations and 1 buddy or area not in the office now.' + todo);
  assert.equal(inUseText('Cat', ['area:p:a', 'area:p:b'], model, en, 'en'), '"Cat" is in use by 2 buddies or areas not in the office now.' + todo);
  assert.equal(inUseText('橘猫', [apricot, project, 'area:standalone', remote, theirs, 'area:p:a', 'area:p:b'], demoOffice('zh').model, zh, 'zh'),
    '「橘猫」正在被 阿杏、「office-buddies」项目、独立对话、「工作室 Mac」上的会话、阿杏 开的对话、2 个现在不在办公室里的伙伴或区域 使用，删不了。先给他们换一个形象或恢复默认形象，再删除。');
  // The standalone conversations' area is known even when none is open.
  assert.deepEqual(lookOwners(['area:standalone'], { teams: [] }), [{ key: 'area:standalone', scope: 'standalone', name: '' }]);
  assert.deepEqual(lookOwners(['bot_1'], null), []);
  for (const lang of ['zh-CN', 'en']) {
    for (const scope of LOOK_SCOPES.filter((x) => x !== 'buddy')) assert.ok(hasString(lang, 'custom_owner_' + scope), `${lang} ${scope}`);
  }
});

test('the look library says who wears each look, by the names the office uses, or that nobody does', () => {
  const { model, target } = demoOffice('en');
  const project = target('task:demo-t1').key;
  assert.equal(ownerNames([], model, en, 'en'), '');
  assert.equal(ownerNames(['demo-buddy-apricot'], model, en, 'en'), 'Apricot');
  assert.equal(ownerNames(['demo-buddy-apricot', project, 'area:standalone'], model, en, 'en'), 'Apricot, the office-buddies project and standalone conversations');
  assert.equal(ownerNames(['demo-buddy-apricot', project, 'area:p:gone'], demoOffice('zh').model, zh, 'zh'), '阿杏、「office-buddies」项目、1 个现在不在办公室里的伙伴或区域');
  assert.equal(en('custom_lib_usedBy', { who: ownerNames(['area:standalone'], model, en, 'en') }), 'Worn by standalone conversations');
  assert.equal(zh('custom_lib_unused'), '没人在用');
  // Every look in the library: the built-in one first, then the owner's newest first, each with who wears it.
  const library = { a: { k: 'three', n: 'Cat', t: 1 }, b: { k: 'full', n: 'Fox', t: 2 } };
  const assign = { 'demo-buddy-apricot': LIBRARY_REF + 'a', [project]: LIBRARY_REF + 'a', 'area:standalone': PRESET_REF + 'raincoat' };
  const rows = libraryTiles({ assign, library }, null, en, 'en').map((x) => [x.name, x.current, ownerNames(x.users, model, en, 'en') || en('custom_lib_unused')]);
  assert.deepEqual(rows, [['Raincoat girl', false, 'standalone conversations'], ...PRESETS.slice(1).map((p) => [p.names.en, false, 'Not in use']), ['Fox', false, 'Not in use'], ['Cat', false, 'Apricot and the office-buddies project']]);
});

test('the message for Cindy names whom the look is for as the chat tools find them, and asks to see it before it is put on', () => {
  const { target } = demoOffice('en');
  const zhTarget = demoOffice('zh').target;
  assert.equal(cindyTarget(target('companion:demo-buddy-apricot'), en), 'Apricot');
  assert.equal(cindyTarget(target('task:demo-t1'), en), 'office-buddies');
  assert.equal(cindyTarget(target('session:demo-s1'), en), 'standalone conversations');
  assert.equal(cindyTarget(zhTarget('session:demo-s1'), zh), '独立对话');
  assert.equal(cindyTarget(target('session:demo-dev2::s5'), en), 'Studio Mac');
  assert.equal(cindyTarget(target('session:demo-s3'), en), "Apricot's conversations");
  assert.equal(cindyTarget(zhTarget('session:demo-s3'), zh), '阿杏 开的对话');
  assert.equal(cindyMessage(zhTarget('companion:demo-buddy-apricot'), zh), '用「伙伴办公室」给「阿杏」换形象：我附上了我的角色图。请先用 look_template 取模板图，照模板把我的角色画成像素小人，再用 check_look 检查并把效果图给我看；我说可以之后，再用 set_look 换上。');
  assert.equal(cindyMessage(target('session:demo-s3'), en), 'Use Office Buddies to give "Apricot\'s conversations" a custom look: I\'ve attached my character. First get the template with look_template, draw my character as a little pixel person from it, then check it with check_look and show me the preview; once I say yes, put it on with set_look.');
  for (const t of [zh, en]) {
    for (const id of ['companion:demo-buddy-apricot', 'task:demo-t1', 'session:demo-s1', 'session:demo-dev2::s5', 'session:demo-s3']) {
      const m = cindyMessage(target(id), t);
      assert.doesNotMatch(m, /[{}]/, `${id}: nothing left to fill in`);
      // The tools in the order Cindy should use them; set_look only after the owner agrees.
      assert.ok(m.indexOf('look_template') < m.indexOf('check_look') && m.indexOf('check_look') < m.indexOf('set_look'), id);
    }
  }
});

test('deleting from the library is refused while the look is worn (the store says by whom, the window names them) and done once nobody wears it', async () => {
  const { kv } = pageStore();
  const res = convertPicture(blocks([3]), 'auto');
  const look = await encodeLook(res.frames, res.kind, { outlined: res.outlined });
  const { model } = demoOffice('en');
  const saved = await saveLook('demo-buddy-apricot', { look, name: 'Cat' }, kv);
  assert.equal(saved.ok, true);
  const id = saved.ref.slice(LIBRARY_REF.length);
  const no = await deleteLibraryLook(id, kv);
  assert.equal(no.ok, false);
  assert.equal(no.code, 'inUse');
  assert.deepEqual(no.targets, ['demo-buddy-apricot']);
  assert.equal(inUseText('Cat', no.targets, model, en, 'en'), '"Cat" is in use by Apricot. Give them another look or restore their default look first, then delete it.');
  assert.ok(resolveLook(saved.ref, looksFromStore(await readKv(kv.fetchFn)).library), 'still kept');
  assert.equal((await saveLook('demo-buddy-apricot', { ref: PRESET_REF + 'raincoat' }, kv)).ok, true);
  const yes = await deleteLibraryLook(id, kv);
  assert.equal(yes.ok, true);
  assert.deepEqual(libraryTiles(yes, 'demo-buddy-apricot', en, 'en').map((x) => [x.ref, x.current]), PRESETS.map((p) => [PRESET_REF + p.id, p.id === 'raincoat']));
  assert.deepEqual(looksFromStore(await readKv(kv.fetchFn)).library, {});
});

test('the library says how much of the room it uses, in KB (presets take none), in amber from 85 %', () => {
  assert.deepEqual(libraryUseText({ assign: {}, library: {} }, en, LOOKS_BUDGET), { text: '0 of 28 KB used', used: 0, high: false });
  assert.equal(libraryUseText(null, zh, LOOKS_BUDGET).text, '已用 0 / 28 KB');
  const small = { assign: { bot_1: PRESET_REF + 'raincoat' }, library: {} };
  const s = libraryUseText(small, en, LOOKS_BUDGET);
  assert.equal(s.used, JSON.stringify(small.assign).length);
  assert.equal(s.text, '1 of 28 KB used', 'anything kept is at least 1 KB');
  const big = libraryUseText({ assign: {}, library: { a: { f: 'x'.repeat(24000) } } }, zh, LOOKS_BUDGET);
  assert.equal(big.text, '已用 24 / 28 KB');
  assert.equal(big.high, true);
});

test("a look's version tag changes whenever the saved look does (the office redraws whoever wears it then)", () => {
  const a = { v: 1, kind: 'three', data: 'abc' };
  assert.equal(lookRev(a), lookRev({ ...a }));
  assert.notEqual(lookRev(a), lookRev({ ...a, data: 'abd' }));
  assert.notEqual(lookRev(a), lookRev({ ...a, kind: 'full' }));
  assert.match(lookRev(a), /^[0-9a-z]+\.[0-9a-z]+$/);
  assert.equal(lookRev('same string'), lookRev('same string'));
});

// ── Step 3: the preview ─────────────────────────────────────────────────────────────────────

test("the preview: the three views with a walking step, seated and on the sofa (made from them), or all 28 in the template's rows; a walk all four ways round", () => {
  assert.deepEqual(previewRows('three'), [[STAND.down, STAND.up, STAND.left, 1, 4, 8]]);
  assert.deepEqual(previewRows('three')[0].slice(3).map((s) => SLOTS[s].pose), ['walk', 'sitFront', 'sitSofa']);
  assert.deepEqual(previewRows('full').map((r) => r.length), ROW_SIZES);
  assert.deepEqual(previewRows('full').flat(), SLOTS.map((_, i) => i));
  const loop = walkLoop();
  assert.equal(loop.length, 32);
  const ways = [loop.slice(0, 8), loop.slice(8, 16), loop.slice(16, 24), loop.slice(24)];
  assert.ok(ways[0].every((s) => SLOTS[s.slot].pose === 'walk' && SLOTS[s.slot].facing === 'down' && !s.flip));
  assert.ok(ways[1].every((s) => SLOTS[s.slot].pose === 'walk' && SLOTS[s.slot].facing === 'left' && !s.flip));
  assert.ok(ways[2].every((s) => SLOTS[s.slot].pose === 'walk' && SLOTS[s.slot].facing === 'up' && !s.flip));
  assert.ok(ways[3].every((s) => SLOTS[s.slot].pose === 'walk' && SLOTS[s.slot].facing === 'left' && s.flip), 'facing right: the left steps mirrored');
  assert.deepEqual(ways[0].slice(0, 4).map((s) => s.slot), [0, 1, 2, 3]);
});

test("a preview picture stands on the office floor, outlined like the office's people only when the picture has no outline of its own", () => {
  const floor = '#e9e4da';
  const outline = '#2e2c33';
  const f = new PixelBuffer(CHAR_W, CHAR_H);
  f.rect(10, 10, 3, 5, '#ff0000');
  const at = (b, x, y) => [...b.data.slice((y * b.w + x) * 4, (y * b.w + x) * 4 + 4)];
  const plain = previewTile(f, { floor, outline, outlined: false });
  assert.equal(plain.w, CHAR_W + 4);
  assert.equal(plain.h, CHAR_H + 4);
  assert.deepEqual(at(plain, 0, 0), [0xe9, 0xe4, 0xda, 255], 'floor round the figure');
  assert.deepEqual(at(plain, 12, 12), [255, 0, 0, 255], 'the figure, 2 px in');
  assert.deepEqual(at(plain, 11, 12), [0x2e, 0x2c, 0x33, 255], 'the office outline beside it');
  const own = previewTile(f, { floor, outline, outlined: true });
  assert.deepEqual(at(own, 11, 12), [0xe9, 0xe4, 0xda, 255], 'no second outline round a picture that has its own');
  const right = previewTile(f, { floor, outline, outlined: true, flip: true });
  assert.deepEqual(at(right, 15, 12), [255, 0, 0, 255], 'mirrored for facing right');
  assert.deepEqual(at(right, 12, 12), [0xe9, 0xe4, 0xda, 255]);
  assert.equal(f.alpha(9, 10), 0, 'the frame itself is left as it was');
  const empty = previewTile(null, { floor, outline });
  assert.ok(empty.data.every((v, i) => v === [0xe9, 0xe4, 0xda, 255][i % 4]), 'no picture: just floor');
});
