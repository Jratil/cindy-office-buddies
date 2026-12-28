import test from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import fs from 'node:fs';
import path from 'node:path';
import { buildModel, AREA_LOOK } from '../../src/office/model.js';
import { blockKey } from '../../src/office/arrange.js';
import { demoSnapshot } from '../../src/demo/demo.js';
import { makeT } from '../../src/shared/i18n.js';
import { paintCharacter, CHAR_W, CHAR_H } from '../../src/office/sprites.js';
import { THEMES } from '../../src/office/palette.js';
import { SLOTS, THREE, TEMPLATE_GAP } from '../../src/looks/custom.js';
import { decodeLook } from '../../src/looks/customstore.js';
import { encodePng, toBase64 } from '../../src/shared/png.js';
import { TOOL_NAMES, toolLang, lookTargets, resolveTarget, templatePixels, previewPixels, runLookTool, savedLooks, findSavedLook } from '../../src/looks/looktools.js';
import { PRESETS } from '../../src/looks/lookpresets.js';
import { LogicPage } from '../../src/logic.js';

const NOW = 1_800_000_000_000;
const model = () => buildModel(demoSnapshot(0, NOW), { now: NOW });
const zh = makeT('zh-CN');

/** Pixels of an 8-bit RGBA PNG (what encodePng writes). */
function decodePng(bytes) {
  const b = Buffer.from(bytes);
  assert.deepEqual([...b.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);
  let p = 8;
  let width = 0;
  let height = 0;
  const idat = [];
  while (p < b.length) {
    const len = b.readUInt32BE(p);
    const type = b.toString('ascii', p + 4, p + 8);
    const d = b.subarray(p + 8, p + 8 + len);
    if (type === 'IHDR') { width = d.readUInt32BE(0); height = d.readUInt32BE(4); assert.equal(d[8], 8); assert.equal(d[9], 6); }
    if (type === 'IDAT') idat.push(d);
    p += 12 + len;
  }
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    assert.equal(raw[y * (width * 4 + 1)], 0);
    data.set(raw.subarray(y * (width * 4 + 1) + 1, (y + 1) * (width * 4 + 1)), y * width * 4);
  }
  return { width, height, data };
}

/** A three-view as an AI would send it: the code-drawn person, 8×, on magenta. */
async function threeViewPng(count = 3) {
  const look = { skin: '#f3d6ab', hair: '#3b2f2f', style: 'bob', clothes: '#e0703f', trim: '#ffffff', pants: '#2f3442', accessory: 'none', clip: null };
  const k = 8;
  const gap = 8;
  const W = (count * (CHAR_W + gap) + gap) * k;
  const H = (CHAR_H + 2 * gap) * k;
  const data = new Uint8ClampedArray(W * H * 4);
  for (let i = 0; i < W * H; i++) data.set([255, 0, 255, 255], i * 4);
  THREE.slice(0, count).forEach((s, c) => {
    const b = paintCharacter(look, SLOTS[s].pose, SLOTS[s].facing, SLOTS[s].frame, { theme: THEMES.light }).outline(THEMES.light.outline);
    for (let y = 0; y < CHAR_H; y++) for (let x = 0; x < CHAR_W; x++) {
      const i = (y * CHAR_W + x) * 4;
      if (b.data[i + 3] < 128) continue;
      for (let dy = 0; dy < k; dy++) for (let dx = 0; dx < k; dx++) data.set([b.data[i], b.data[i + 1], b.data[i + 2], 255], (((gap + y) * k + dy) * W + (gap + c * (CHAR_W + gap) + x) * k + dx) * 4);
    }
  });
  return encodePng(W, H, data);
}

/** Tool deps over plain objects. */
function fakeDeps({ pictures = {}, budget = false, broken = false, library = {} } = {}) {
  const seen = { deposits: [], released: [], saved: [], kept: [], notified: 0, previews: {} };
  let n = 0;
  return {
    seen,
    deps: {
      model: async () => {
        if (broken) throw new Error('NO_DATA');
        return model();
      },
      deposit: async (bytes, label) => {
        n++;
        seen.deposits.push({ bytes, label });
        return { url: `cindy-media://blobs/h${n}.png`, hash: `h${n}` };
      },
      release: async (hash) => { seen.released.push(hash); },
      readPicture: async (ref) => {
        if (!pictures[ref]) throw new Error('NO_PICTURE');
        return pictures[ref];
      },
      decode: async (bytes) => decodePng(bytes),
      library: async () => ({ assign: {}, library }),
      saveLook: async (key, input) => {
        if (budget) return { ok: false, code: 'budget', used: 27900, need: 900, budget: 28000 };
        seen.saved.push([key, input]);
        return { ok: true, ref: input && input.ref, assign: {}, library: {} };
      },
      keepLook: async (input) => {
        if (budget) return { ok: false, code: 'budget', used: 27900, need: 900, budget: 28000 };
        seen.kept.push(input);
        const had = Object.values(library).some((e) => e && e.f === input.look.f);
        return { ok: true, ref: 'u:K1', kept: !had, assign: {}, library: {} };
      },
      previews: async () => ({ ...seen.previews }),
      setPreview: async (key, hash) => {
        if (hash) seen.previews[key] = hash;
        else delete seen.previews[key];
      },
      notify: () => { seen.notified++; },
    },
  };
}

test('the tools are look_template, check_look and set_look; the language follows the name unless asked', () => {
  assert.deepEqual(TOOL_NAMES, ['look_template', 'check_look', 'set_look']);
  assert.equal(toolLang({ target: '豆豆' }), 'zh');
  assert.equal(toolLang({ target: 'Apricot' }), 'en');
  assert.equal(toolLang({ target: '豆豆', language: 'en' }), 'en');
});

test('who the owner meant: buddies, their conversations, projects, standalone, a team at work together, other computers', () => {
  const m = model();
  const targets = lookTargets(m, zh);
  const teams = new Map(m.teams.map((t) => [t.id, t]));
  const buddy = targets.find((x) => x.scope === 'buddy');
  assert.equal(buddy.key, teams.get(`companion:${buddy.key}`).companionId);
  // Keys are those the office draws by.
  for (const e of m.entities.values()) if (e.lookKey) assert.ok(targets.some((x) => x.key === e.lookKey), `${e.id} ${e.lookKey}`);
  const at = (text) => resolveTarget(text, targets);
  assert.equal(at(buddy.name).target.scope, 'buddy');
  assert.equal(at(`${buddy.name}开的对话`).target.scope, 'buddyArea');
  assert.equal(at(`${buddy.name}的对话`).target.key, AREA_LOOK + blockKey(teams.get(`companion:${buddy.key}`)));
  const project = m.teams.find((t) => t.kind === 'project');
  assert.equal(at(project.title).target.key, AREA_LOOK + blockKey(project));
  assert.equal(at(`「${project.title}」项目`).target.key, AREA_LOOK + blockKey(project));
  // The conversations of no project, by the name they have in the office and by the ones they had before.
  for (const name of ['零散会话', '独立对话', '独立会话', 'other conversations', 'the other conversations', 'standalone conversations']) assert.equal(at(name).target.key, 'area:standalone', name);
  assert.deepEqual([at('协同作战岛').target.key, resolveTarget('the collab island', lookTargets(m, makeT('en'))).target.key], ['area:orca', 'area:orca']);
  const remote = m.teams.find((t) => t.kind === 'remote');
  assert.equal(at(remote.title).target.scope, 'remote');
  // With no standalone conversation in the office, its area can still be dressed for the next one.
  const noStandalone = lookTargets({ teams: m.teams.filter((x) => x.kind !== 'standalone') }, zh);
  assert.equal(resolveTarget('零散会话', noStandalone).target.key, 'area:standalone');
  assert.equal(lookTargets({ teams: m.teams }, zh).filter((x) => x.scope === 'standalone').length, 1);
  const none = at('不存在的人');
  assert.equal(none.error, 'TARGET_NOT_FOUND');
  assert.equal(none.candidates.length, targets.length);
  // The same name on a buddy and a project: ask which.
  const twin = [...targets, { key: 'area:p:zzz', scope: 'project', name: buddy.name, label: buddy.name }];
  assert.equal(resolveTarget(buddy.name, twin).error, 'TARGET_AMBIGUOUS');
  assert.equal(resolveTarget(`${buddy.name} 项目`, twin).target.key, 'area:p:zzz');
});

test('the template picture: 雨衣女孩 in the three views or the 28 poses, 8 px per art pixel, magenta round them', async () => {
  const three = await templatePixels('three');
  // Her yellow raincoat is in it.
  let yellow = 0;
  for (let i = 0; i < three.data.length; i += 4) if (three.data[i] > 220 && three.data[i + 1] > 170 && three.data[i + 2] < 80) yellow++;
  assert.ok(yellow > 2000, `yellow pixels ${yellow}`);
  assert.equal(three.width, (TEMPLATE_GAP + 3 * (CHAR_W + TEMPLATE_GAP)) * 8);
  assert.equal(three.height, (TEMPLATE_GAP + CHAR_H + TEMPLATE_GAP) * 8);
  assert.deepEqual([...three.data.slice(0, 4)], [255, 0, 255, 255]);
  const full = await templatePixels('full');
  assert.equal(full.width, (TEMPLATE_GAP + 8 * (CHAR_W + TEMPLATE_GAP)) * 8);
  const png = await encodePng(three.width, three.height, three.data);
  const back = decodePng(png);
  assert.equal(back.width, three.width);
  assert.ok(Buffer.compare(Buffer.from(back.data), Buffer.from(three.data)) === 0);
  assert.equal(Buffer.from(toBase64(png), 'base64').length, png.length);
});

test('look_template: the template goes to the media library and comes back with the prompt and what to do next', async () => {
  const { deps, seen } = fakeDeps();
  const m = model();
  const name = m.teams.find((t) => t.kind === 'companion').title;
  const r = await runLookTool('look_template', { target: name, language: 'zh' }, deps);
  assert.ok(r.ok, JSON.stringify(r));
  assert.equal(r.result.target.kind, 'buddy');
  assert.equal(r.result.kind, 'three');
  assert.equal(r.result.template, 'cindy-media://blobs/h1.png');
  assert.deepEqual(r.result.xdt_image_urls, ['cindy-media://blobs/h1.png']);
  assert.match(r.result.prompt, /图 1 是我的角色/);
  assert.match(r.result.next, /set_look/);
  assert.equal(seen.deposits.length, 1);
  assert.equal(decodePng(seen.deposits[0].bytes).width, (await templatePixels('three')).width);
  // The looks that can be put on straight away: 雨衣女孩 first.
  assert.deepEqual(r.result.saved_looks[0], { name: '雨衣女孩', kind: 'full', built_in: true });
  const full = await runLookTool('look_template', { target: name, kind: 'full', language: 'en' }, deps);
  assert.equal(full.result.kind, 'full');
  assert.match(full.result.prompt, /28 poses/);
  // Nothing is saved or changed by it.
  assert.equal(seen.saved.length, 0);
  assert.equal(seen.notified, 0);
});

test('set_look: the drawn picture becomes the look, the office is told, a preview comes back (the old one released)', async () => {
  const pic = await threeViewPng();
  const { deps, seen } = fakeDeps({ pictures: { 'abc12345.png': pic } });
  const project = model().teams.find((t) => t.kind === 'project');
  const key = AREA_LOOK + blockKey(project);
  seen.previews[key] = 'old-preview';
  const r = await runLookTool('set_look', { target: project.title, attachments: ['abc12345.png'] }, deps);
  assert.ok(r.ok, JSON.stringify(r));
  assert.equal(r.result.saved, true);
  assert.equal(r.result.kind, 'three');
  assert.deepEqual(r.result.warnings, []);
  assert.equal(seen.saved.length, 1);
  assert.equal(seen.saved[0][0], key);
  // No name given: called as the window would call it, and the chat is told so.
  assert.equal(seen.saved[0][1].name, 'My look 1');
  assert.equal(r.result.look, 'My look 1');
  assert.match(r.result.note, /look library as "My look 1"/);
  const look = await decodeLook(seen.saved[0][1].look);
  assert.equal(look.kind, 'three');
  assert.equal(look.outlined, true);
  assert.equal(seen.notified, 1);
  assert.equal(r.result.preview, 'cindy-media://blobs/h1.png');
  assert.deepEqual(r.result.xdt_image_urls, [r.result.preview]);
  assert.deepEqual(seen.released, ['old-preview']);
  assert.equal(seen.previews[key], 'h1');
  // The preview: seven poses side by side.
  const prev = decodePng(seen.deposits[0].bytes);
  assert.equal(prev.width, (4 + 7 * (CHAR_W + 4)) * 4);
});

test('check_look shows how a drawn picture would look and saves nothing; set_look then puts the same picture on', async () => {
  const pic = await threeViewPng();
  const { deps, seen } = fakeDeps({ pictures: { 'abc12345.png': pic } });
  const project = model().teams.find((t) => t.kind === 'project');
  const key = AREA_LOOK + blockKey(project);
  const c = await runLookTool('check_look', { target: project.title, attachments: ['abc12345.png'], language: 'zh' }, deps);
  assert.ok(c.ok, JSON.stringify(c));
  assert.equal(c.result.ok, true);
  assert.equal(c.result.kind, 'three');
  assert.ok(c.result.preview);
  assert.deepEqual(c.result.xdt_image_urls, [c.result.preview]);
  assert.match(c.result.note, /还没有换上/);
  assert.equal(seen.saved.length, 0);
  assert.equal(seen.notified, 0);
  assert.equal(seen.previews['#check'], 'h1');
  // A second check lets the first preview go.
  await runLookTool('check_look', { target: project.title, attachments: ['abc12345.png'] }, deps);
  assert.deepEqual(seen.released, ['h1']);
  // Put on: the check has the same picture and keeps it.
  const s = await runLookTool('set_look', { target: project.title, attachments: ['abc12345.png'] }, deps);
  assert.ok(s.ok);
  assert.equal(seen.saved.length, 1);
  assert.equal(seen.previews[key], 'h3');
  // Pictures that don't fit are refused the same way, nothing kept.
  const bad = await runLookTool('check_look', { target: project.title, attachments: ['abc12345.png'] }, fakeDeps({ pictures: { 'abc12345.png': await threeViewPng(2) } }).deps);
  assert.equal(bad.errorCode, 'PICTURE_REJECTED');
});

test('set_look puts on a saved look by name (built in or from the library), no picture needed', async () => {
  const pic = await threeViewPng();
  const { deps: d0, seen: s0 } = fakeDeps({ pictures: { 'abc12345.png': pic } });
  const project = model().teams.find((t) => t.kind === 'project');
  // A named new look goes into the library with its name.
  const named = await runLookTool('set_look', { target: project.title, attachments: ['abc12345.png'], name: '  我的小橘  ', language: 'zh' }, d0);
  assert.ok(named.ok, JSON.stringify(named));
  assert.equal(s0.saved[0][1].name, '我的小橘');
  assert.equal(named.result.look, '我的小橘');
  // The same drawing again without a name keeps the name it has; the numbers skip the names already taken.
  const { deps: d1, seen: s1 } = fakeDeps({ pictures: { 'abc12345.png': pic }, library: { L1: { ...s0.saved[0][1].look, n: '我的小橘', t: 20000 } } });
  const again = await runLookTool('set_look', { target: project.title, attachments: ['abc12345.png'], language: 'zh' }, d1);
  assert.ok(again.ok, JSON.stringify(again));
  assert.equal(s1.saved[0][1].name, '');
  assert.equal(again.result.look, '我的小橘');
  assert.match(again.result.note, /形象库里叫「我的小橘」/);
  const other = { k: 'three', p: 'x', m: 'y', f: 'z', v: 1 };
  const { deps: d2, seen: s2 } = fakeDeps({ pictures: { 'abc12345.png': pic }, library: { A: { ...other, n: '我的形象 2' } } });
  await runLookTool('set_look', { target: project.title, attachments: ['abc12345.png'], language: 'zh' }, d2);
  assert.equal(s2.saved[0][1].name, '我的形象 3');
  // The built-in one, by its Chinese or English name.
  const { deps, seen } = fakeDeps({ library: { L1: { ...s0.saved[0][1].look, n: '我的小橘', t: 20000 } } });
  for (const look of ['雨衣女孩', 'Raincoat girl', 'raincoat']) {
    const r = await runLookTool('set_look', { target: '零散会话', look }, deps);
    assert.ok(r.ok, JSON.stringify(r));
    assert.equal(r.result.look, '雨衣女孩'); // named in the conversation's language (the target was Chinese)
    assert.equal(r.result.kind, 'full');
    assert.ok(r.result.preview);
  }
  assert.deepEqual(seen.saved.map(([, input]) => input), [{ ref: 'preset:raincoat' }, { ref: 'preset:raincoat' }, { ref: 'preset:raincoat' }]);
  // One from the owner's library, by name.
  const mine = await runLookTool('set_look', { target: '零散会话', look: '小橘' }, deps);
  assert.ok(mine.ok, JSON.stringify(mine));
  assert.deepEqual(seen.saved.at(-1)[1], { ref: 'u:L1' });
  assert.equal(seen.notified, 4);
  // Not there: the list of what is.
  const none = await runLookTool('set_look', { target: '零散会话', look: '不存在的形象' }, deps);
  assert.equal(none.errorCode, 'LOOK_NOT_FOUND');
  assert.ok(none.message.includes(PRESETS.map((p) => `${p.names['zh-CN']}（自带）`).join('、') + '、我的小橘（三视图）'), none.message);
  // The list itself: built-in first, then the library newest first.
  const list = savedLooks({ library: { A: { k: 'three', n: 'old', t: 1 }, B: { k: 'full', n: 'new', t: 2 } } }, 'en');
  assert.deepEqual(list.map((x) => x.name), [...PRESETS.map((p) => p.names.en), 'new', 'old']);
  assert.equal(findSavedLook('new', list).look.ref, 'u:B');
  assert.equal(findSavedLook('o', list).error, 'LOOK_AMBIGUOUS');
});

test('set_look with save_only keeps the drawn picture in the look library and puts it on nobody', async () => {
  const pic = await threeViewPng();
  const project = model().teams.find((t) => t.kind === 'project');
  const { deps, seen } = fakeDeps({ pictures: { 'abc12345.png': pic } });
  const r = await runLookTool('set_look', { target: project.title, attachments: ['abc12345.png'], save_only: true, language: 'zh' }, deps);
  assert.ok(r.ok, JSON.stringify(r));
  assert.deepEqual(seen.saved, [], 'nobody puts it on');
  assert.equal(seen.kept.length, 1);
  assert.equal(seen.kept[0].name, '我的形象 1', 'a new drawing gets the name the window would give it');
  assert.equal(seen.kept[0].look.k, 'three');
  assert.equal(seen.notified, 1, 'open offices read the library again');
  assert.equal(r.result.saved, true);
  assert.equal(r.result.worn, false);
  assert.equal(r.result.look, '我的形象 1');
  assert.match(r.result.note, /存进形象库了，叫「我的形象 1」，谁的形象都没换/);
  assert.ok(r.result.preview, 'a picture of the look for the chat');
  assert.deepEqual(Object.keys(seen.previews), ['#check'], 'kept with the check, under no one');
  // A name given is used; the English messages say the same.
  const named = await runLookTool('set_look', { target: project.title, attachments: ['abc12345.png'], save_only: true, name: ' Fox ' }, deps);
  assert.equal(seen.kept.at(-1).name, 'Fox');
  assert.match(named.result.note, /Kept in the look library as "Fox"; nobody's look changed/);
  // The same drawing already there keeps its name; one without a name gets one.
  const look = seen.kept[0].look;
  const { deps: d1, seen: s1 } = fakeDeps({ pictures: { 'abc12345.png': pic }, library: { L1: { ...look, n: '小橘', t: 20000 } } });
  const same = await runLookTool('set_look', { target: project.title, attachments: ['abc12345.png'], save_only: true, language: 'zh' }, d1);
  assert.equal(s1.kept[0].name, '', 'keeps the name it has');
  assert.equal(same.result.look, '小橘');
  assert.match(same.result.note, /本来就有这张图，叫「小橘」/);
  const { deps: d2, seen: s2 } = fakeDeps({ pictures: { 'abc12345.png': pic }, library: { L1: { ...look, t: 20000 } } });
  const unnamed = await runLookTool('set_look', { target: project.title, attachments: ['abc12345.png'], save_only: true, language: 'zh' }, d2);
  assert.equal(s2.kept[0].name, '我的形象 2', 'numbered as the window numbers: past the looks there');
  assert.equal(unnamed.result.look, '我的形象 2');
  // Without a picture, or with a saved look or restore: nothing is kept or put on.
  const { deps: d3, seen: s3 } = fakeDeps({ pictures: { 'abc12345.png': pic } });
  assert.equal((await runLookTool('set_look', { target: project.title, save_only: true }, d3)).errorCode, 'NO_PICTURE');
  assert.equal((await runLookTool('set_look', { target: project.title, save_only: true, look: '雨衣女孩' }, d3)).errorCode, 'INVALID_ARGS');
  assert.equal((await runLookTool('set_look', { target: project.title, save_only: true, restore: true }, d3)).errorCode, 'INVALID_ARGS');
  assert.deepEqual([s3.saved, s3.kept, s3.notified], [[], [], 0]);
  // No room: said as for set_look.
  const full = await runLookTool('set_look', { target: project.title, attachments: ['abc12345.png'], save_only: true }, fakeDeps({ pictures: { 'abc12345.png': pic }, budget: true }).deps);
  assert.equal(full.errorCode, 'NO_ROOM');
  // The steps the tools give say the owner can choose to keep it only.
  const t = await runLookTool('look_template', { target: project.title, language: 'zh' }, fakeDeps().deps);
  assert.match(t.result.next, /只存进形象库/);
  assert.match(t.result.next, /save_only: true/);
  const c = await runLookTool('check_look', { target: project.title, attachments: ['abc12345.png'] }, fakeDeps({ pictures: { 'abc12345.png': pic } }).deps);
  assert.match(c.result.note, /only keep it in the look library/);
  assert.match(c.result.note, /save_only: true/);
});

test('the manifest declares save_only on set_look, which still asks every call; every look tool parameter is described in Chinese too', () => {
  const read = (f) => JSON.parse(fs.readFileSync(path.resolve(import.meta.dirname, '..', '..', 'plugin', f), 'utf8'));
  const g = read('ghost.json');
  const zhTools = read('locales/zh-CN.json').tools;
  const set = g.tools.find((x) => x.name === 'set_look');
  assert.equal(set.approval, 'each-call');
  assert.equal(set.parameters.properties.save_only.type, 'boolean');
  assert.deepEqual(set.parameters.required, ['target']);
  assert.match(set.description, /save_only: true/);
  assert.match(zhTools.set_look.description, /save_only 为 true/);
  assert.match(zhTools.set_look.parameters['/properties/save_only'].description, /只存进形象库/);
  for (const name of TOOL_NAMES) {
    const tool = g.tools.find((x) => x.name === name);
    for (const key of Object.keys(tool.parameters.properties)) assert.ok(zhTools[name].parameters[`/properties/${key}`], `${name}.${key}`);
  }
});

test('set_look refuses what it cannot use, and changes nothing', async () => {
  const two = await threeViewPng(2);
  const { deps, seen } = fakeDeps({ pictures: { 'two00000.png': two, 'text0000.png': new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"></svg>') } });
  const name = model().teams.find((t) => t.kind === 'companion').title;
  const noPic = await runLookTool('set_look', { target: name, language: 'zh' }, deps);
  assert.equal(noPic.errorCode, 'NO_PICTURE');
  const bad = await runLookTool('set_look', { target: name, attachments: ['two00000.png'], language: 'zh' }, deps);
  assert.equal(bad.ok, false);
  assert.equal(bad.errorCode, 'PICTURE_REJECTED');
  assert.match(bad.message, /要正好 3 个小人，现在找到 2 个/);
  assert.doesNotMatch(bad.message, /[。.]{2}|）；?。。/);
  const badEn = await runLookTool('set_look', { target: name, attachments: ['two00000.png'], language: 'en' }, deps);
  assert.match(badEn.message, /found 2 \(keep them apart\)\. Nothing was changed/);
  const svg = await runLookTool('set_look', { target: name, attachments: ['text0000.png'], language: 'zh' }, deps);
  assert.equal(svg.errorCode, 'PICTURE_REJECTED');
  assert.match(svg.message, /PNG、JPG 或 WebP/);
  const missing = await runLookTool('set_look', { target: name, attachments: ['gone0000.png'] }, deps);
  assert.equal(missing.errorCode, 'NO_PICTURE');
  const who = await runLookTool('set_look', { target: '没有这个人', attachments: ['two00000.png'] }, deps);
  assert.equal(who.errorCode, 'TARGET_NOT_FOUND');
  assert.match(who.message, /可以换形象的有/);
  assert.equal((await runLookTool('set_look', { attachments: ['two00000.png'] }, deps)).errorCode, 'INVALID_ARGS');
  assert.equal(seen.saved.length, 0);
  assert.equal(seen.notified, 0);
  // No room left: the window's words.
  const full = fakeDeps({ pictures: { 'abc12345.png': await threeViewPng() }, budget: true });
  const room = await runLookTool('set_look', { target: name, attachments: ['abc12345.png'], language: 'zh' }, full.deps);
  assert.equal(room.errorCode, 'NO_ROOM');
  assert.match(room.message, /28 KB/);
  // The lists cannot be read.
  assert.equal((await runLookTool('look_template', { target: name }, fakeDeps({ broken: true }).deps)).errorCode, 'DATA_UNAVAILABLE');
});

test('a preview shown for two buddies or areas (the same drawing) is not released while the other still has it', async () => {
  const { deps, seen } = fakeDeps();
  const m = model();
  const project = m.teams.find((t) => t.kind === 'project');
  seen.previews['area:standalone'] = 'same';
  seen.previews[AREA_LOOK + blockKey(project)] = 'same';
  const r = await runLookTool('set_look', { target: '零散会话', restore: true }, deps);
  assert.ok(r.ok);
  assert.deepEqual(seen.released, []);
  assert.equal(seen.previews['area:standalone'], undefined);
  const again = await runLookTool('set_look', { target: project.title, restore: true }, deps);
  assert.ok(again.ok);
  assert.deepEqual(seen.released, ['same']);
});

test('set_look with restore: the look goes, its preview is released, the office is told', async () => {
  const { deps, seen } = fakeDeps();
  const team = model().teams.find((t) => t.kind === 'standalone');
  const key = AREA_LOOK + blockKey(team);
  seen.previews[key] = 'p9';
  const r = await runLookTool('set_look', { target: '零散会话', restore: true }, deps);
  assert.ok(r.ok, JSON.stringify(r));
  assert.equal(r.result.restored, true);
  assert.deepEqual(seen.saved, [[key, null]]);
  assert.deepEqual(seen.released, ['p9']);
  assert.equal(seen.previews[key], undefined);
  assert.equal(seen.notified, 1);
});

test('the logic page answers a tool call with a tool-result for the same call', async () => {
  const sent = [];
  const host = {
    send: async (m) => {
      sent.push(m);
      if (m.type === 'cindy-request' && m.kind === 'deposit_media') return { ok: true, url: 'cindy-media://blobs/t1.png', hash: 't1' };
      return { ok: true };
    },
  };
  const kv = {};
  const fetchFn = async (url, init) => {
    if (url === '/kv' && init && init.method === 'PUT') { Object.assign(kv, JSON.parse(init.body)); return { ok: true, json: async () => ({}) }; }
    if (url === '/kv') return { ok: true, json: async () => ({ ...kv }) };
    return { ok: false, status: 404 };
  };
  const p = new LogicPage(host, { postMessage: () => {} }, { now: () => NOW, setTimeout: () => 0, clearTimeout: () => {}, fetch: fetchFn, locks: null });
  p.onHostMessage({ type: 'tool-call', tool: 'look_template', callId: 'c1', args: { target: '谁都不是' } });
  for (let i = 0; i < 50 && !sent.some((m) => m.type === 'tool-result'); i++) await new Promise((r) => setTimeout(r, 10));
  const res = sent.find((m) => m.type === 'tool-result');
  assert.equal(res.callId, 'c1');
  // No buddy or project lists here: said plainly, not thrown.
  assert.equal(res.ok, false);
  assert.ok(['DATA_UNAVAILABLE', 'TARGET_NOT_FOUND'].includes(res.errorCode), res.errorCode);
  p.onHostMessage({ type: 'tool-call', tool: 'delete_everything', callId: 'c2', args: {} });
  for (let i = 0; i < 50 && !sent.some((m) => m.callId === 'c2'); i++) await new Promise((r) => setTimeout(r, 10));
  assert.equal(sent.find((m) => m.callId === 'c2').errorCode, 'UNKNOWN_TOOL');
});
