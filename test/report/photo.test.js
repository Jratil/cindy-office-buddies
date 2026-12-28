// The office group photo: its size, the date in the corner, the PNG, and keeping it (the logic page, office_view's photo op, the title-bar
// view's save dialog).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { inflateSync } from 'node:zlib';
import fs from 'node:fs';
import { photoFactor, photoDate, photoFileName, paintStamp, stampPlace, renderPhoto, photoPng, STAMP_DIGITS, STAMP_INK, STAMP_SCALE, PHOTO_FACTOR } from '../../src/report/photo.js';
import { Renderer, MAX_BACKING_PX } from '../../src/office/render.js';
import { TILE, Office, TICK_MS } from '../../src/office/behavior.js';
import { buildLayout } from '../../src/office/layout.js';
import { EXTRA_ROWS } from '../../src/office/lounge.js';
import { buildModel } from '../../src/office/model.js';
import { demoSnapshot } from '../../src/demo/demo.js';
import { planHelpers } from '../../src/office/helpers.js';
import { THEMES } from '../../src/office/palette.js';
import { makeT } from '../../src/shared/i18n.js';
import { parseColor } from '../../src/office/sprites.js';
import { ownerQueue } from '../../src/office/myoffice.js';
import { VIEW_TOOL, PHOTO_OP, PHOTO_MAX_BYTES, photoArgs, viewToolArgs } from '../../src/host/viewtool.js';
import { PHOTO_MAX_BYTES as VIEW_PHOTO_MAX, photoViaTool, savePhotoFile } from '../../src/host/apphost.js';
import { LogicPage } from '../../src/logic.js';
import { encodePng, toBase64 } from '../../src/shared/png.js';
import { TestCanvas, drawOn, FakeImageData } from '../office/stage.js';

const NOW = Date.parse('2026-12-18T16:40:00+08:00');

// ── No DOM here: canvases that remember what was drawn on them ──────────────────────────────

let canvasCount = 0;
const arg = (v) => (v instanceof FakeCanvas ? `canvas#${v.n}` : typeof v === 'string' ? JSON.stringify(v) : v instanceof FakeImageData ? 'img' : JSON.stringify(v));
class FakeCanvas extends TestCanvas {
  n = ++canvasCount;
  called(op, args) {
    if (op === 'putImageData') this.pixels = args[0];
    this.ops.push({ op, args, text: `${op}(${args.map(arg).join(',')})` });
  }
  set(name, value) {
    this.ops.push({ op: `${name}=`, args: [value], text: `${name}=${arg(value)}` });
  }
}
drawOn(FakeCanvas);

/** The demo office as the page draws it, with the owner's office and the line at its door. */
function demoOffice(style = 'future', width = 60) {
  const model = buildModel(demoSnapshot(0, NOW), { now: NOW });
  const layout = buildLayout(model.teams, width, new Map(), { style, me: true });
  const helpers = planHelpers(model.entities, layout.desks);
  const folded = new Set([...helpers.folded.values()].flat().map((w) => w.id));
  const present = new Map([...model.entities].filter(([id, e]) => !e.quiet && !folded.has(id)));
  const office = new Office(layout, { now: NOW, seed: 7 });
  office.setQueue(ownerQueue(model, present));
  office.sync(present, NOW);
  let now = NOW;
  for (let i = 0; i < 40; i++) office.tick((now += TICK_MS));
  const from = new Renderer(new FakeCanvas());
  from.setTheme(THEMES.light);
  from.setLayout(layout);
  from.resize(layout, 1, 2);
  const someone = [...office.actors.keys()][0];
  const state = { reduced: false, office, model, tick: 40, now, bubbles: new Map([[someone, { text: 'BUBBLE-QUOTING-A-REPLY', kind: 'say', until: Infinity }]]), hoverId: someone, selectedId: someone, xmas: true, t: makeT('zh-CN'), lang: 'zh', arrange: { on: true, sel: null, drag: null, drop: null }, helpers };
  from.draw(state);
  return { model, layout, office, from, state };
}

test('protected project titles are excluded from both kinds of group photos, including tags on quiet desks', () => {
  const o = demoOffice();
  const tasks = [...o.model.entities.values()].filter((e) => e.kind === 'task');
  assert.ok(tasks.some((e) => e.status === 'awaiting' || e.status === 'error'));
  assert.ok(tasks.some((e) => e.quiet));
  for (const e of tasks) e.title = (e.quiet ? 'ZZQ' : 'ZZA') + e.id.slice(-3);
  const draw = (names) => {
    const canvas = new FakeCanvas();
    renderPhoto(canvas, { layout: o.layout, from: o.from, state: o.state, date: new Date(NOW), names });
    return canvas.ops.filter((op) => op.op === 'fillText').map((op) => op.args[0]).join('|');
  };
  const before = draw(false);
  assert.match(before, /ZZA/);
  assert.match(before, /ZZQ/);
  for (const e of tasks) e.hideInPhoto = true;
  for (const names of [true, false]) assert.doesNotMatch(draw(names), /ZZA|ZZQ/);
});

// ── Size and date ──────────────────────────────────────────────────────────────────────────────

test('the photo: two photo pixels per art pixel, one for an office too big for the canvas budget', () => {
  assert.equal(PHOTO_FACTOR, 2);
  const { layout } = demoOffice();
  assert.equal(photoFactor(layout), 2);
  assert.equal(photoFactor({ w: 80, h: 80 }), 2, '3840 × 3840 still fits');
  assert.equal(photoFactor({ w: 200, h: 160 }), 1);
  for (const L of [{ w: 18, h: 60 }, { w: 60, h: 40 }, { w: 120, h: 90 }]) {
    const k = photoFactor(L);
    assert.ok(Number.isInteger(k) && k >= 1);
    assert.ok(k === 1 || (L.w * TILE * k) * (L.h * TILE * k) <= MAX_BACKING_PX);
  }
});

test('the date in the corner and the file name: local date, zero-padded, a name in the interface language', () => {
  const d = new Date(2026, 11, 8, 23, 59);
  assert.equal(photoDate(d), '2026.12.08');
  assert.equal(photoDate(new Date(2027, 0, 1, 0, 0)), '2027.01.01');
  assert.equal(photoFileName(d, 'zh'), '办公室合影-2026-12-08.png');
  assert.equal(photoFileName(d, 'en'), 'office-photo-2026-12-08.png');
  for (const n of [photoFileName(d, 'zh'), photoFileName(d, 'en')]) assert.ok(!photoArgs({ data: 'iVBORw0KGgoA', fileName: n }).error, `${n} is taken`);
});

test('the date stamp: orange seven-segment digits and dots, a dark edge all round, nothing else', () => {
  const b = paintStamp('2026.12.18');
  // 8 digits of 5, 2 dots of 1, 9 gaps of 2, a pixel of edge either side; 9 rows and the edge.
  assert.deepEqual([b.w, b.h], [8 * 5 + 2 + 9 * 2 + 2, 9 + 2]);
  const ink = parseColor(STAMP_INK);
  const at = (x, y) => Array.from(b.data.slice((y * b.w + x) * 4, (y * b.w + x) * 4 + 4));
  const isInk = (x, y) => at(x, y).join() === ink.join();
  const SEG = { a: [[1, 0], [2, 0], [3, 0]], b: [[4, 1], [4, 2], [4, 3]], c: [[4, 5], [4, 6], [4, 7]], d: [[1, 8], [2, 8], [3, 8]], e: [[0, 5], [0, 6], [0, 7]], f: [[0, 1], [0, 2], [0, 3]], g: [[1, 4], [2, 4], [3, 4]] };
  let x = 1;
  for (const c of '2026.12.18') {
    if (c === '.') {
      assert.ok(isInk(x, 9), 'a dot at the foot');
      for (let y = 1; y < 9; y++) assert.ok(!isInk(x, y));
      x += 1 + 2;
      continue;
    }
    const lit = new Set(STAMP_DIGITS[Number(c)].split('').flatMap((s) => SEG[s].map(([dx, dy]) => `${dx},${dy}`)));
    for (let dy = 0; dy < 9; dy++) for (let dx = 0; dx < 5; dx++) assert.equal(isInk(x + dx, 1 + dy), lit.has(`${dx},${dy}`), `${c} at ${dx},${dy}`);
    x += 5 + 2;
  }
  for (let y = 0; y < b.h; y++) {
    for (let px = 0; px < b.w; px++) {
      if (!isInk(px, y)) continue;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) assert.ok(at(px + dx, y + dy)[3] > 0, `edge around ${px},${y}`);
    }
  }
  assert.equal(at(0, 0)[3], 0);
  // Each digit as a film camera prints it (written out here, apart from report/photo.js's own table).
  const GLYPHS = {
    0: [' ### ', '#   #', '#   #', '#   #', '     ', '#   #', '#   #', '#   #', ' ### '],
    1: ['     ', '    #', '    #', '    #', '     ', '    #', '    #', '    #', '     '],
    2: [' ### ', '    #', '    #', '    #', ' ### ', '#    ', '#    ', '#    ', ' ### '],
    3: [' ### ', '    #', '    #', '    #', ' ### ', '    #', '    #', '    #', ' ### '],
    4: ['     ', '#   #', '#   #', '#   #', ' ### ', '    #', '    #', '    #', '     '],
    5: [' ### ', '#    ', '#    ', '#    ', ' ### ', '    #', '    #', '    #', ' ### '],
    6: [' ### ', '#    ', '#    ', '#    ', ' ### ', '#   #', '#   #', '#   #', ' ### '],
    7: [' ### ', '    #', '    #', '    #', '     ', '    #', '    #', '    #', '     '],
    8: [' ### ', '#   #', '#   #', '#   #', ' ### ', '#   #', '#   #', '#   #', ' ### '],
    9: [' ### ', '#   #', '#   #', '#   #', ' ### ', '    #', '    #', '    #', ' ### '],
  };
  const all = paintStamp('0123456789');
  const inkAll = (x, y) => Array.from(all.data.slice((y * all.w + x) * 4, (y * all.w + x) * 4 + 4)).join() === ink.join();
  for (let d = 0; d <= 9; d++) {
    const rows = [];
    for (let y = 0; y < 9; y++) {
      let row = '';
      for (let x = 0; x < 5; x++) row += inkAll(1 + d * 7 + x, 1 + y) ? '#' : ' ';
      rows.push(row);
    }
    assert.deepEqual(rows, GLYPHS[d], `the digit ${d}`);
  }
  assert.deepEqual([paintStamp('20a6/1').w, paintStamp('2061').w], [paintStamp('2061').w, 4 * 5 + 3 * 2 + 2]);
  const L = { w: 60, h: 34 };
  const p = stampPlace(L, b);
  assert.deepEqual([p.w, p.h], [b.w * STAMP_SCALE, b.h * STAMP_SCALE]);
  assert.equal(p.x + p.w, L.w * TILE - 12);
  assert.equal(p.y + p.h, L.h * TILE - 8);
});

// ── Drawing it ─────────────────────────────────────────────────────────────────────────────────

test('the photo is the whole floor plan at the photo scale, as the office was last drawn, without bubbles, pointer marks or arrange marks, dated in the corner', () => {
  for (const style of ['future', 'classic', 'rooms']) {
    const o = demoOffice(style);
    const canvas = new FakeCanvas();
    const seen = [];
    const draw = Renderer.prototype.draw;
    Renderer.prototype.draw = function (state) {
      seen.push(state);
      return draw.call(this, state);
    };
    let size;
    try {
      size = renderPhoto(canvas, { layout: o.layout, from: o.from, state: o.from.lastState, date: new Date(2026, 11, 18, 16, 40) });
    } finally {
      Renderer.prototype.draw = draw;
    }
    const k = photoFactor(o.layout);
    assert.deepEqual(size, { w: o.layout.w * TILE * k, h: o.layout.h * TILE * k, factor: k });
    assert.deepEqual([canvas.width, canvas.height], [size.w, size.h], `${style}: the whole floor, not the window`);
    // The office's own state, less what belongs to the pointer and the moment.
    assert.equal(seen.length, 1);
    const s = seen[0];
    assert.equal(s.office, o.office);
    assert.equal(s.model, o.model);
    assert.equal(s.xmas, true, 'December decor as on screen');
    assert.equal(s.bubbles.size, 0);
    assert.equal(s.hoverId, null);
    assert.equal(s.selectedId, null);
    assert.equal(s.arrange, null);
    const text = canvas.ops.map((x) => x.text).join('\n');
    assert.ok(!text.includes('BUBBLE-QUOTING-A-REPLY'), 'no speech bubble');
    assert.ok(text.includes('我的办公室'), "the owner's office is in it");
    // Those in the line at the owner's door: by their name tags, in the new layout with one for all of them (office/render.js drawLineTag).
    const line = ownerQueue(o.model);
    assert.ok(line.length > 1);
    if (style === 'future') assert.ok(text.includes(`${line.length} 个人在等你`));
    for (const id of style === 'future' ? [] : line) {
      const e = o.model.entities.get(id);
      if (e.kind === 'task') assert.ok(text.includes(e.title.slice(0, 5)), `${style}: the name tag of ${id} in the line`);
    }
    const stamp = paintStamp('2026.12.18');
    const p = stampPlace(o.layout, stamp);
    const ops = canvas.ops;
    const last = ops.filter((x) => x.op === 'drawImage').at(-1);
    assert.deepEqual(last.args.slice(1), [p.x, p.y, p.w, p.h]);
    assert.equal(last.args[0].width, stamp.w);
    const tf = ops.filter((x) => x.op === 'setTransform');
    assert.deepEqual(tf.at(-2).args, [k, 0, 0, k, 0, 0]);
    assert.deepEqual(tf.at(-1).args, [1, 0, 0, 1, 0, 0]);
    assert.ok(ops.some((x) => x.op === 'imageSmoothingEnabled=' && x.args[0] === false), 'sharp pixels');
    // The corridors are opaque even when the office is drawn over a wallpaper.
    assert.ok(!ops.some((x) => x.op === 'globalAlpha=' && x.args[0] === 0.7));
  }
});

/** The chunks of a PNG, each checked against its CRC. */
function chunks(bytes) {
  const b = Buffer.from(bytes);
  assert.deepEqual([...b.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10], 'PNG signature');
  const table = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc = (buf) => {
    let c = 0xffffffff;
    for (const x of buf) c = table[(c ^ x) & 255] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const out = [];
  for (let at = 8; at < b.length;) {
    const len = b.readUInt32BE(at);
    const type = b.toString('latin1', at + 4, at + 8);
    const data = b.subarray(at + 8, at + 8 + len);
    assert.equal(b.readUInt32BE(at + 8 + len), crc(b.subarray(at + 4, at + 8 + len)), `CRC of ${type}`);
    out.push({ type, data });
    at += 12 + len;
  }
  return out;
}

test('the photo as PNG: the browser\'s encoder when there is one, else a valid PNG of the canvas\'s pixels', async () => {
  const w = 7;
  const h = 5;
  const px = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < px.length; i++) px[i] = (i * 37 + 11) & 255;
  const canvas = { width: w, height: h, getContext: () => ({ getImageData: (x, y, cw, ch) => (assert.deepEqual([x, y, cw, ch], [0, 0, w, h]), { data: px }) }) };
  const png = await photoPng(canvas);
  const cs = chunks(png);
  assert.deepEqual(cs.map((c) => c.type), ['IHDR', 'IDAT', 'IEND']);
  const ihdr = Buffer.from(cs[0].data);
  assert.deepEqual([ihdr.readUInt32BE(0), ihdr.readUInt32BE(4), ihdr[8], ihdr[9], ihdr[10], ihdr[11], ihdr[12]], [w, h, 8, 6, 0, 0, 0]);
  const raw = inflateSync(Buffer.from(cs[1].data));
  assert.equal(raw.length, h * (w * 4 + 1));
  for (let y = 0; y < h; y++) {
    assert.equal(raw[y * (w * 4 + 1)], 0, 'no filter');
    assert.deepEqual([...raw.subarray(y * (w * 4 + 1) + 1, (y + 1) * (w * 4 + 1))], [...px.subarray(y * w * 4, (y + 1) * w * 4)]);
  }
  const made = await encodePng(2, 2, new Uint8Array(16).fill(200));
  const viaBlob = await photoPng({ width: 2, height: 2, toBlob: (cb, type) => (assert.equal(type, 'image/png'), cb(new Blob([made]))) });
  assert.deepEqual([...viaBlob], [...made]);
  const fallback = await photoPng({ width: 1, height: 1, toBlob: (cb) => cb(null), getContext: () => ({ getImageData: () => ({ data: new Uint8ClampedArray(4).fill(9) }) }) });
  assert.equal(chunks(fallback)[0].type, 'IHDR');
});

// ── Keeping it: office_view's photo op and the channel ─────────────────────────────────────────

const PNG_B64 = toBase64(Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82, 0, 0, 0, 1));
const B64_MAX = Math.ceil(PHOTO_MAX_BYTES / 3) * 4;

test('the photo op takes a PNG as base64 text of at most PHOTO_MAX_BYTES and a plain .png file name; nothing else', () => {
  assert.equal(PHOTO_OP, 'photo');
  const good = { op: 'photo', data: PNG_B64, fileName: '办公室合影-2026-12-18.png' };
  assert.deepEqual(viewToolArgs({ ...good, viewId: 'v', extra: 1 }), { ...good, viewId: 'v' }, 'only what the op takes, and which view sent it');
  assert.deepEqual(photoArgs(good), good);
  const big = 'iVBORw0KGgo' + 'A'.repeat(B64_MAX - 12) + '=';
  assert.equal(big.length, B64_MAX);
  assert.ok(!photoArgs({ ...good, data: big }).error, 'the largest photo is taken');
  for (const data of [big + 'AAAA', 'iVBORw0KGgoA=', 'iVBO RW0KGgoA', 'R0lGODlhAQABAAAA', '', 42, null, undefined]) assert.ok(photoArgs({ ...good, data }).error, `refused: ${String(data).slice(0, 20)}`);
  for (const fileName of ['', '.png', 'photo.PNG', 'photo.jpg', '../photo.png', 'a/b.png', 'a\\b.png', 'C:photo.png', 'x'.repeat(77) + '.png', 'a\u0000.png', 'a\n.png', 42, undefined]) {
    assert.ok(photoArgs({ ...good, fileName }).error, `refused name: ${JSON.stringify(fileName)}`);
  }
  assert.ok(viewToolArgs({ op: 'photos' }).error);
});

test('the largest photo fits in one message from the title-bar view (Cindy takes 4 MiB), and the manifest and the view say the same size', () => {
  assert.equal(VIEW_PHOTO_MAX, PHOTO_MAX_BYTES, 'host/apphost.js and host/viewtool.js agree');
  const message = JSON.stringify({ jsonrpc: '2.0', id: 123456, method: 'tools/call', params: { name: VIEW_TOOL, arguments: { op: 'photo', data: 'A'.repeat(B64_MAX), fileName: '办公室合影-2026-12-18.png' } } });
  assert.ok(Buffer.byteLength(message) < 4 * 1024 * 1024 - 64 * 1024, `${Buffer.byteLength(message)} bytes`);
  const manifest = JSON.parse(fs.readFileSync(new URL('../../plugin/ghost.json', import.meta.url), 'utf8'));
  const props = manifest.tools.find((x) => x.name === VIEW_TOOL).parameters.properties;
  assert.ok(props.op.enum.includes('photo'));
  assert.deepEqual(props.data, { type: 'string', maxLength: B64_MAX });
  assert.deepEqual(props.fileName, { type: 'string', maxLength: 80 });
  assert.deepEqual(manifest.cindy.media, ['deposit'], 'the media library it already had, nothing more for the photo');
});

/** A logic page whose host keeps a photo when asked (deposit: what deposit_media answers). */
function logic(deposit = (m) => ({ ok: true, url: `cindy-media://blobs/${'ab'.repeat(32)}.png`, hash: 'AB'.repeat(32), ext: '.png', bytes: 20 })) {
  const sent = [];
  const posts = [];
  const results = new Map();
  const host = {
    send: async (m) => {
      sent.push(m);
      if (m.type === 'tool-result') results.set(m.callId, m);
      if (m.type === 'cindy-request' && m.kind === 'deposit_media') return deposit(m);
      return { ok: true };
    },
  };
  const page = new LogicPage(host, { postMessage: (m) => posts.push(m) }, { fetch: null, locks: null });
  let n = 0;
  const call = async (args) => {
    const callId = `c${++n}`;
    await page.onToolCall({ type: 'tool-call', tool: VIEW_TOOL, callId, args });
    return results.get(callId);
  };
  return { page, sent, posts, call };
}

test('office_view photo: the logic page keeps it in Cindy\'s media library (no tool call needed) and answers with its hash and a link to save it', async () => {
  const { sent, call } = logic();
  const r = await call({ op: 'photo', data: PNG_B64, fileName: 'office-photo-2026-12-18.png' });
  assert.equal(r.ok, true, JSON.stringify(r));
  const dep = sent.find((m) => m.kind === 'deposit_media');
  assert.deepEqual(Object.keys(dep).sort(), ['data', 'kind', 'label', 'type']);
  assert.equal(dep.data, PNG_B64, 'the picture as it came');
  assert.equal(dep.callId, undefined, 'no tool call behind it');
  assert.match(dep.label, /group photo office-photo-2026-12-18\.png/);
  assert.deepEqual(r.result.structuredContent, { hash: 'ab'.repeat(32), fileName: 'office-photo-2026-12-18.png' });
  assert.deepEqual(r.result.content[1], { type: 'resource_link', uri: `cindy-media://blobs/${'ab'.repeat(32)}.png`, name: 'office-photo-2026-12-18.png', mimeType: 'image/png' });
  assert.deepEqual(JSON.parse(r.result.content[0].text), r.result.structuredContent);
  // The hash from the address when the host gives none.
  const noHash = logic(() => ({ ok: true, url: `cindy-media://blobs/${'cd'.repeat(32)}.png` }));
  assert.equal((await noHash.call({ op: 'photo', data: PNG_B64, fileName: 'a.png' })).result.structuredContent.hash, 'cd'.repeat(32));
  for (const answer of [{ ok: false, errorCode: 'QUOTA' }, { ok: true }, null]) {
    const refused = logic(() => answer);
    const rr = await refused.call({ op: 'photo', data: PNG_B64, fileName: 'a.png' });
    assert.deepEqual([rr.ok, rr.errorCode], [false, 'DEPOSIT_FAILED']);
  }
  const bad = logic();
  const rb = await bad.call({ op: 'photo', data: 'R0lGODlh', fileName: 'a.png' });
  assert.deepEqual([rb.ok, rb.errorCode], [false, 'INVALID_ARGS']);
  assert.ok(!bad.sent.some((m) => m.kind === 'deposit_media'));
});

test('from a page of the plugin\'s own (the full page), the photo comes over the channel and the answer goes back with its request id', async () => {
  const { page, posts, sent } = logic();
  page.onMessage({ type: 'photo', reqId: 'v1:r1', viewId: 'v1', data: PNG_B64, fileName: '办公室合影-2026-12-18.png' });
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(posts.at(-1), { type: 'result', reqId: 'v1:r1', ok: true, hash: 'ab'.repeat(32), fileName: '办公室合影-2026-12-18.png' });
  assert.equal(sent.filter((m) => m.kind === 'deposit_media').length, 1);
  page.onMessage({ type: 'photo', reqId: 'v1:r2', viewId: 'v1', data: 'nope', fileName: 'a.png' });
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(posts.at(-1), { type: 'result', reqId: 'v1:r2', ok: false, error: 'INVALID_ARGS' });
  assert.equal(sent.filter((m) => m.kind === 'deposit_media').length, 1, 'nothing sent for a bad one');
  const refused = logic(() => ({ ok: false }));
  refused.page.onMessage({ type: 'photo', reqId: 'v1:r3', data: PNG_B64, fileName: 'a.png' });
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(refused.posts.at(-1), { type: 'result', reqId: 'v1:r3', ok: false, error: 'DEPOSIT_FAILED' });
});

// ── Saving it as a file from the title-bar view ────────────────────────────────────────────────

const link = { type: 'resource_link', uri: `cindy-media://blobs/${'ab'.repeat(32)}.png`, name: 'x.png', mimeType: 'image/png', _meta: { 'cindy/file': { url: 'cindy-mcp-app://v-view/__cindy/files/t', size: 20, mimeType: 'image/png' } } };

test('the title-bar view sends the photo through office_view and keeps the link Cindy granted it', async () => {
  const calls = [];
  const app = {
    async callServerTool(params, options) {
      calls.push({ params, options });
      return { structuredContent: { hash: 'ab'.repeat(32), fileName: 'a.png' }, content: [{ type: 'text', text: '{}' }, link] };
    },
  };
  const d = await photoViaTool(app, PNG_B64, 'a.png');
  assert.deepEqual(calls[0].params, { name: VIEW_TOOL, arguments: { op: 'photo', data: PNG_B64, fileName: 'a.png' } });
  assert.equal(calls[0].options.timeout, 60000);
  assert.deepEqual(d, { hash: 'ab'.repeat(32), fileName: 'a.png', link });
  // A host that wraps the plugin's result once more: the link one level down.
  const wrapped = { async callServerTool() { return { structuredContent: { structuredContent: { hash: 'cd'.repeat(32), fileName: 'b.png' }, content: [link] }, content: [] }; } };
  assert.deepEqual(await photoViaTool(wrapped, PNG_B64, 'b.png'), { hash: 'cd'.repeat(32), fileName: 'b.png', link });
  const plain = { async callServerTool() { return { structuredContent: { hash: 'ef'.repeat(32), fileName: 'c.png' }, content: [] }; } };
  assert.equal((await photoViaTool(plain, PNG_B64, 'c.png')).link, null);
  const failing = { async callServerTool() { return { isError: true, content: [{ type: 'text', text: 'DEPOSIT_FAILED: Cindy did not keep it' }] }; } };
  await assert.rejects(photoViaTool(failing, PNG_B64, 'd.png'), (e) => e.code === 'DEPOSIT_FAILED');
  await assert.rejects(photoViaTool(null, PNG_B64, 'd.png'), (e) => e.code === 'TOOL_FAILED');
});

test("saving as a file: Cindy's save dialog with the file name, from the granted link, else from the picture itself; cancelled is not an error", async () => {
  const asked = [];
  const app = (answer) => ({ async downloadFile(params) { asked.push(params); return answer(params); } });
  assert.equal(await savePhotoFile(app(() => ({})), { link, data: PNG_B64, fileName: '办公室合影-2026-12-18.png' }), true);
  assert.deepEqual(asked.at(-1), { contents: [{ ...link, name: '办公室合影-2026-12-18.png' }] });
  assert.equal(await savePhotoFile(app(() => ({ isError: true })), { link, data: PNG_B64, fileName: 'a.png' }), false, 'the owner cancelled');
  // No link, or one not granted after all: the picture itself, named by the last part of its uri.
  assert.equal(await savePhotoFile(app(() => ({})), { link: null, data: PNG_B64, fileName: 'office-photo-2026-12-18.png' }), true);
  assert.deepEqual(asked.at(-1), { contents: [{ type: 'resource', resource: { uri: 'file:///office-photo-2026-12-18.png', mimeType: 'image/png', blob: PNG_B64 } }] });
  let n = 0;
  const flaky = app((p) => {
    if (++n === 1) throw new Error('MCP_APP_FILE_UNAVAILABLE');
    return {};
  });
  assert.equal(await savePhotoFile(flaky, { link, data: PNG_B64, fileName: 'a.png' }), true);
  assert.equal(asked.at(-1).contents[0].type, 'resource');
  await assert.rejects(savePhotoFile({}, { link, data: PNG_B64, fileName: 'a.png' }), (e) => e.code === 'UNSUPPORTED');
  await assert.rejects(savePhotoFile(app(() => { throw new Error('boom'); }), { link: null, data: PNG_B64, fileName: 'a.png' }));
});

// ── With the building stretched to the window's height (office/layout.js minHeight) ───────────

test('the photo leaves out the floor added to reach the bottom of the window, but not the lounges on it: the office as tall as what is in it', async () => {
  const { App } = await import('../../src/app.js');
  const model = buildModel(demoSnapshot(0, NOW), { now: NOW });
  for (const style of ['classic', 'rooms']) {
    const app = new App({ mode: 'standalone' });
    app.model = model;
    app.prefs.style = style;
    app.widthTiles = 60;
    app.seatMemory = new Map();
    const plain = buildLayout(model.teams, 60, app.seatMemory, { style, me: true, meet: true, corners: true, bowl: true });
    app.layout = plain;
    assert.equal(app._photoLayout(), plain);
    app.layout = buildLayout(model.teams, 60, app.seatMemory, { style, me: true, meet: true, corners: true, bowl: true, minHeight: plain.h + EXTRA_ROWS + 5 });
    assert.equal(app.layout.h, plain.h + EXTRA_ROWS + 5);
    const shot = app._photoLayout();
    assert.equal(shot.baseH, plain.h);
    assert.equal(shot.h, style === 'classic' ? plain.h + EXTRA_ROWS : plain.h, style);
    assert.deepEqual(shot.lounges, app.layout.lounges, 'the same lounges, where people may be');
    assert.deepEqual([shot.lounges.length > plain.lounges.length, shot.corners], [style === 'classic', plain.corners]);
    assert.deepEqual(shot.me && shot.me.seat, plain.me && plain.me.seat);
  }
});

test('in the new layout only the lawn goes on down the window, and what is added of it is not in the photo', async () => {
  const { App } = await import('../../src/app.js');
  const app = Object.assign(new App({ mode: 'standalone' }), { model: buildModel(demoSnapshot(0, NOW), { now: NOW }), widthTiles: 60, seatMemory: new Map() });
  const plain = app._floorPlan(60, app.seatMemory, 0);
  for (let more = 0; more < 12; more++) {
    const L = (app.layout = app._floorPlan(60, app.seatMemory, plain.h + more));
    const shot = app._photoLayout();
    assert.deepEqual([L.h, shot.h, shot.lounges.length, shot.desks.size, shot.corners.length], [plain.h + more, plain.h, L.lounges.length, L.desks.size, 3], `${more} rows more`);
  }
});
