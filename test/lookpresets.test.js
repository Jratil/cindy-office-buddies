// The looks that come with the plugin (src/lookpresets.js): 雨衣女孩, and the buddies' own six
// (owner, 2026-12-10: 「现在形象库默认里只有雨衣女孩的形象，其他的默认形象都没有……你需要把现存的所有形象都
// 加进去展示」).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PRESETS, PRESET_REF, BUDDY_LOOKS, TEMPLATE_PRESET, presetById } from '../src/lookpresets.js';
import { companionLook, lookFor, COMPANION_LOOK_COUNT, SKINS, THEMES } from '../src/palette.js';
import { paintCharacter } from '../src/sprites.js';
import { SLOTS, SLOT_COUNT } from '../src/custom.js';
import { decodeLook, resolveLook, looksFromStore } from '../src/customstore.js';
import { paintCustomLook } from '../src/render.js';
import { libraryTiles } from '../src/customui.js';
import { savedLooks, findSavedLook } from '../src/looktools.js';
import { makeT } from '../src/i18n.js';
import { buddyFrames, buddyLookData } from '../scripts/presets.mjs';
import fs from 'node:fs';
import path from 'node:path';

const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);

test("the looks that come with the plugin: 雨衣女孩 first (the template), then the buddies' six, each named in both languages", () => {
  assert.equal(PRESETS[0].id, 'raincoat');
  assert.equal(presetById(TEMPLATE_PRESET), PRESETS[0]);
  assert.deepEqual(PRESETS.slice(1).map((p) => p.id), BUDDY_LOOKS.map((b) => b.id));
  assert.equal(new Set(PRESETS.map((p) => p.id)).size, PRESETS.length, 'ids differ');
  for (const lang of ['zh-CN', 'en']) {
    const names = PRESETS.map((p) => p.names[lang]);
    assert.ok(names.every((n) => typeof n === 'string' && n.trim() && n.length <= 40), lang);
    assert.equal(new Set(names.map((n) => n.toLowerCase())).size, names.length, `${lang}: names differ`);
  }
  // Every signature look the office gives its buddies, once.
  assert.equal(BUDDY_LOOKS.length, COMPANION_LOOK_COUNT);
  assert.deepEqual(BUDDY_LOOKS.map((b) => b.buddy[0]).sort(), [...Array(COMPANION_LOOK_COUNT).keys()]);
  for (const b of BUDDY_LOOKS) assert.ok(b.buddy[1] >= 0 && b.buddy[1] < SKINS.length, `${b.id}: a skin tone of the office's`);
});

test('a buddy look is what lookFor gives a buddy in that skin tone', () => {
  // lookFor picks the skin from the seed, then the buddy's signature look by its index.
  for (let seed = 1; seed < 40; seed++) {
    for (let i = 0; i < COMPANION_LOOK_COUNT; i++) {
      const l = lookFor(seed, 'companion', i);
      assert.deepEqual(companionLook(i, SKINS.indexOf(l.skin)), l, `seed ${seed}, look ${i}`);
    }
  }
});

test("each buddy look comes with all 28 poses, pixel for pixel as the office paints that buddy, without an outline of its own", async () => {
  for (const b of BUDDY_LOOKS) {
    const p = presetById(b.id);
    assert.equal(p.look.k, 'full', b.id);
    assert.notEqual(p.look.o, 1, `${b.id}: the office outlines it, as it does its people`);
    const d = await decodeLook(p.look);
    assert.ok(d, `${b.id} decodes`);
    assert.equal(d.outlined, false);
    const want = buddyFrames(b.buddy);
    for (let s = 0; s < SLOT_COUNT; s++) {
      assert.ok(d.frames[s], `${b.id} slot ${s} kept`);
      assert.ok(same(d.frames[s].data, want[s].data), `${b.id} slot ${s} (${SLOTS[s].pose} ${SLOTS[s].facing} ${SLOTS[s].frame}) as painted`);
    }
  }
});

test('worn in the office, a buddy look is drawn exactly like the buddy it comes from (outlined, light and dark, every pose; facing right mirrored)', async () => {
  for (const b of BUDDY_LOOKS) {
    const d = await decodeLook(presetById(b.id).look);
    const look = { frames: d.frames, outlined: d.outlined, heads: {} };
    const buddy = companionLook(b.buddy[0], b.buddy[1]);
    for (const theme of [THEMES.light, THEMES.dark]) {
      for (let s = 0; s < SLOT_COUNT; s++) {
        const sl = SLOTS[s];
        const code = paintCharacter(buddy, sl.pose, sl.facing, sl.frame, { gesture: sl.gesture, eyes: sl.eyes, theme }).outline(theme.outline);
        const worn = paintCustomLook(look, s, { theme });
        assert.ok(same(worn.data, code.data), `${b.id} ${theme.name} slot ${s}`);
      }
      const right = paintCustomLook(look, 20, { mirror: true, theme });
      const codeRight = paintCharacter(buddy, 'walk', 'right', 0, { theme }).outline(theme.outline);
      assert.ok(same(right.data, codeRight.data), `${b.id} ${theme.name} facing right`);
    }
  }
});

test('the data kept in lookpresets.js is what scripts/presets.mjs makes from the code now (run it after changing how people are drawn)', async () => {
  const text = fs.readFileSync(path.resolve(import.meta.dirname, '..', 'src', 'lookpresets.js'), 'utf8');
  assert.ok(text.includes(await buddyLookData()), 'node scripts/presets.mjs');
});

test("the buddy looks take no room, are in the window's library and the chat tools' list, and are put on by name or ref", () => {
  const en = makeT('en');
  const zh = makeT('zh-CN');
  for (const b of BUDDY_LOOKS) assert.deepEqual(resolveLook(PRESET_REF + b.id, {}), presetById(b.id).look);
  // Worn by reference: who wears one is kept as 'preset:<id>' (read back from /kv as it is).
  const back = looksFromStore({ looks: { bot_1: PRESET_REF + 'buddy-bun' } });
  assert.deepEqual(back.assign, { bot_1: PRESET_REF + 'buddy-bun' });
  assert.deepEqual(back.library, {});
  const tiles = libraryTiles(back, 'bot_1', en, 'en');
  assert.deepEqual(tiles.map((x) => [x.id, x.preset, x.current]), PRESETS.map((p) => [p.id, true, p.id === 'buddy-bun']));
  assert.deepEqual(libraryTiles(back, 'bot_1', zh, 'zh-CN').map((x) => x.name), PRESETS.map((p) => p.names['zh-CN']));
  const list = savedLooks(back, 'zh');
  assert.deepEqual(list.map((x) => [x.name, x.builtIn, x.kind]), PRESETS.map((p) => [p.names['zh-CN'], true, 'full']));
  for (const text of ['丸子头眼镜', 'Bun and glasses', 'buddy-bun', '丸子头']) assert.equal(findSavedLook(text, list).look.ref, PRESET_REF + 'buddy-bun', text);
  assert.equal(findSavedLook('眼镜', list).error, 'LOOK_AMBIGUOUS', 'two of them wear glasses');
});

// Owner, 2026-12-10: 「给默认形象的眼镜换一下样式，现在的眼镜看着怪怪的」, then 「眼镜用 B 银色细圆框」.
test('glasses: a thin round silver ring round each eye, its corners left out, the eye showing inside (front and side, standing and seated)', () => {
  const hex = (b, x, y) => {
    const i = (y * b.w + x) * 4;
    return b.data[i + 3] ? '#' + [0, 1, 2].map((k) => b.data[i + k].toString(16).padStart(2, '0')).join('') : null;
  };
  const SILVER = '#8c96a8';
  const EYE = '#2a2630';
  const HI = '#f4f2f7';
  const wearers = [companionLook(1, 0), companionLook(4, 3), { ...lookFor(31, 'task'), accessory: 'glasses' }];
  for (const look of wearers) {
    assert.equal(look.accessory, 'glasses');
    for (const [pose, dy] of [['walk', 0], ['sitFront', 1]]) {
      const f = paintCharacter(look, pose, 'down', 0, {});
      for (const x0 of [8, 12]) {
        const ring = [[x0 + 1, 11], [x0 + 2, 11], [x0 + 1, 14], [x0 + 2, 14], [x0, 12], [x0, 13], [x0 + 3, 12], [x0 + 3, 13]];
        for (const [x, y] of ring) assert.equal(hex(f, x, y + dy), SILVER, `${pose} front ring ${x},${y}`);
        for (const [x, y] of [[x0, 11], [x0 + 3, 11], [x0, 14], [x0 + 3, 14]]) assert.notEqual(hex(f, x, y + dy), SILVER, `${pose} front corner ${x},${y} left out`);
        // The eye inside: its highlight top left, the rest dark.
        assert.deepEqual([hex(f, x0 + 1, 12 + dy), hex(f, x0 + 2, 12 + dy), hex(f, x0 + 1, 13 + dy), hex(f, x0 + 2, 13 + dy)], [HI, EYE, EYE, EYE], `${pose} front eye`);
      }
    }
    const side = paintCharacter(look, 'walk', 'left', 0, {});
    for (const [x, y] of [[8, 11], [9, 11], [8, 14], [9, 14], [7, 12], [7, 13], [10, 12], [10, 13], [11, 12], [12, 12]]) assert.equal(hex(side, x, y), SILVER, `side ${x},${y}`);
    assert.deepEqual([hex(side, 8, 12), hex(side, 9, 12), hex(side, 8, 13), hex(side, 9, 13)], [HI, EYE, EYE, EYE], 'side eye');
    // Nothing of the old dark square frames is left.
    for (const f of [paintCharacter(look, 'walk', 'down', 0, {}), side]) assert.ok(!f.data.some((v, i) => i % 4 === 0 && hex(f, (i / 4) % f.w, Math.floor(i / 4 / f.w)) === '#3a3f58'), 'no old frame colour');
  }
  // The built-in looks that wear glasses wear these (made again by scripts/presets.mjs).
  for (const id of ['buddy-bun', 'buddy-glasses']) assert.equal(companionLook(...BUDDY_LOOKS.find((b) => b.id === id).buddy).accessory, 'glasses', id);
});
