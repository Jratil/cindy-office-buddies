import { test } from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import { paintCharacter, PixelBuffer, CHAR_W, CHAR_H } from '../src/sprites.js';
import { lookFor, THEMES } from '../src/palette.js';
import { SLOTS, SLOT_COUNT, ROW_SIZES, THREE, frameFor, convertPicture } from '../src/custom.js';
import { LOOKS_BUDGET, LIBRARY_REF, encodeLook, decodeLook, lookSize, libraryId, looksFromStore, resolveLook, saveLook, keepLook, deleteLibraryLook, renameLibraryLook } from '../src/customstore.js';
import { PRESET_REF, presetById } from '../src/lookpresets.js';
import { OriginStore, ORIGIN_MAX } from '../src/origins.js';
import { updateKv } from '../src/kvstore.js';

// 2026-12-10, owner: custom looks for buddies, kept in the plugin's one /kv object next to the
// switches and the "who sent this task" results.
const theme = THEMES.light;
const look = lookFor(12345, 'companion', 1);
const STANDING = THREE.reduce((m, s) => m | (1 << s), 0);
const paint = (s) => paintCharacter(look, SLOTS[s].pose, SLOTS[s].facing, SLOTS[s].frame, { theme, gesture: SLOTS[s].gesture, eyes: SLOTS[s].eyes });
const outlined = (s) => paint(s).outline(theme.outline);
const NOW = Date.parse('2026-12-10T10:00:00+08:00');

/** A picture as an image AI sends it: rows of frames, each art pixel k×k, on magenta, room between. */
function picture(rows, k, gap = 6) {
  const cols = Math.max(...rows.map((r) => r.length));
  const W = (gap + cols * (CHAR_W + gap)) * k;
  const H = (gap + rows.length * (CHAR_H + gap)) * k;
  const data = new Uint8ClampedArray(W * H * 4);
  for (let i = 0; i < W * H; i++) data.set([255, 0, 255, 255], i * 4);
  rows.forEach((row, ry) => row.forEach((buf, cx) => {
    for (let y = 0; y < CHAR_H; y++) for (let x = 0; x < CHAR_W; x++) {
      const s = (y * CHAR_W + x) * 4;
      if (buf.data[s + 3] < 128) continue;
      for (let dy = 0; dy < k; dy++) for (let dx = 0; dx < k; dx++) {
        const X = (gap + cx * (CHAR_W + gap) + x) * k + dx;
        const Y = (gap + ry * (CHAR_H + gap) + y) * k + dy;
        data.set([buf.data[s], buf.data[s + 1], buf.data[s + 2], 255], (Y * W + X) * 4);
      }
    }
  }));
  return { width: W, height: H, data };
}

const rowsOfFull = (draw) => {
  const rows = [];
  let s = 0;
  for (const n of ROW_SIZES) {
    rows.push(Array.from({ length: n }, (_, i) => draw(s + i)));
    s += n;
  }
  return rows;
};

function assertSameFrames(got, want, what) {
  assert.equal(got.length, SLOT_COUNT);
  for (let s = 0; s < SLOT_COUNT; s++) {
    if (!want[s]) {
      assert.equal(got[s], null, `${what}: slot ${s} not kept`);
      continue;
    }
    assert.ok(got[s] instanceof PixelBuffer && got[s].w === CHAR_W && got[s].h === CHAR_H, `${what}: slot ${s}`);
    assert.ok(Buffer.from(got[s].data).equals(Buffer.from(want[s].data)), `${what}: slot ${s} pixel for pixel`);
  }
}

/** What /kv gives back: the JSON text read again. */
const stored = (obj) => JSON.parse(JSON.stringify(obj));

/**
 * A look of the right shape taking about `chars` chars (its pixels are not real: for room sums);
 * `tag` makes it another look (its colour).
 */
const dummy = (chars, tag = 0xff0000) => ({ v: 1, k: 'three', p: tag.toString(16).padStart(6, '0'), m: STANDING, f: 'A'.repeat(Math.max(4, Math.floor((chars - 52) / 4) * 4)) });

function fakeKv(initial = {}, { putStatus = 204, getStatus = 200 } = {}) {
  let store = JSON.parse(JSON.stringify(initial));
  const log = [];
  const fetchFn = async (url, init = {}) => {
    log.push(init.method || 'GET');
    if (url !== '/kv') return { ok: false, status: 404, json: async () => ({}) };
    if (init.method === 'PUT') {
      if (putStatus !== 204) return { ok: false, status: putStatus, json: async () => ({}) };
      store = JSON.parse(init.body);
      return { ok: true, status: 204, json: async () => ({}) };
    }
    if (getStatus !== 200) return { ok: false, status: getStatus, json: async () => ({}) };
    return { ok: true, status: 200, json: async () => JSON.parse(JSON.stringify(store)) };
  };
  return { fetchFn, get: () => store, set: (v) => { store = JSON.parse(JSON.stringify(v)); }, log };
}

/** Web Locks as the pages have them: one holder at a time, in the order asked. */
function fakeLocks() {
  let chain = Promise.resolve();
  const taken = [];
  return {
    taken,
    request(name, fn) {
      taken.push(name);
      const run = chain.then(fn);
      chain = run.catch(() => {});
      return run;
    },
  };
}

test('a three-view comes back pixel for pixel with its outline flag; only its three pictures are kept', async () => {
  const res = convertPicture(picture([THREE.map(outlined)], 6), 'three');
  assert.ok(res.ok, JSON.stringify(res.errors));
  assert.equal(res.outlined, true);
  const obj = await encodeLook(res.frames, 'three', { outlined: res.outlined });
  assert.deepEqual(Object.keys(obj), ['v', 'k', 'o', 'p', 'm', 'f']);
  assert.equal(obj.v, 1);
  assert.equal(obj.o, 1);
  assert.equal(obj.m, STANDING);
  assert.match(obj.p, /^(?:[0-9a-f]{6})+$/);
  assert.match(obj.f, /^[A-Za-z0-9+/]+=*$/);
  assert.equal(lookSize(obj), JSON.stringify(obj).length);
  const back = await decodeLook(stored(obj));
  assert.equal(back.kind, 'three');
  assert.equal(back.outlined, true);
  assertSameFrames(back.frames, res.frames, 'three');
  // The poses made from them come out the same as from the frames before they were kept.
  for (let s = 0; s < SLOT_COUNT; s++) {
    assert.ok(Buffer.from(frameFor(back.frames, s).data).equals(Buffer.from(frameFor(res.frames, s).data)), `made slot ${s}`);
  }
  // Made poses are never kept: handed all 28 pictures, a three-view still keeps only its three.
  const all = SLOTS.map((_, s) => frameFor(res.frames, s));
  assert.deepEqual(await encodeLook(all, 'three', { outlined: true }), obj);
});

test('a full set comes back pixel for pixel, outlined or fill only (then without the flag)', async () => {
  for (const [draw, want] of [[outlined, true], [paint, false]]) {
    const res = convertPicture(picture(rowsOfFull(draw), 3), 'full');
    assert.ok(res.ok, JSON.stringify(res.errors));
    assert.equal(res.outlined, want);
    assert.equal(res.frames.filter(Boolean).length, SLOT_COUNT);
    const obj = await encodeLook(res.frames, 'full', { outlined: res.outlined });
    assert.equal('o' in obj, want);
    assert.equal(obj.m, 2 ** SLOT_COUNT - 1);
    const back = await decodeLook(stored(obj));
    assert.equal(back.kind, 'full');
    assert.equal(back.outlined, want);
    assertSameFrames(back.frames, res.frames, `full, outlined ${want}`);
    // Small enough that several fit in the room all looks share.
    assert.ok(lookSize(obj) < LOOKS_BUDGET / 8, `${lookSize(obj)} chars`);
  }
  // Some pictures of a full set may be missing (the rest are made when drawing): only those given are kept.
  const res = convertPicture(picture(rowsOfFull(outlined), 3), 'full');
  const some = res.frames.map((f, s) => (THREE.includes(s) || s % 3 === 0 ? f : null));
  const obj = await encodeLook(some, 'full', { outlined: true });
  assertSameFrames((await decodeLook(stored(obj))).frames, some, 'some of a full set');
});

test('frames that cannot be kept are refused (null), never thrown', async () => {
  const res = convertPicture(picture([THREE.map(outlined)], 4), 'three');
  const frames = res.frames;
  const without = (s) => frames.map((f, i) => (i === s ? null : f));
  const emptied = (s) => frames.map((f, i) => (i === s ? new PixelBuffer(CHAR_W, CHAR_H) : f));
  assert.equal(await encodeLook(frames, 'half'), null, 'unknown kind');
  assert.equal(await encodeLook(frames.slice(0, 27), 'three'), null, 'not 28 slots');
  assert.equal(await encodeLook(null, 'three'), null);
  assert.equal('o' in (await encodeLook(frames, 'three', null)), false, 'no options: fill only');
  for (const s of THREE) {
    assert.equal(await encodeLook(without(s), 'three'), null, `standing picture ${s} missing`);
    assert.equal(await encodeLook(emptied(s), 'three'), null, `standing picture ${s} empty`);
  }
  assert.equal(await encodeLook(frames.map((f, i) => (i === 0 ? new PixelBuffer(CHAR_W, CHAR_H + 1) : f)), 'three'), null, 'wrong size');
  // More than 255 colours do not fit a byte per pixel.
  const many = frames.map((f) => f && new PixelBuffer(CHAR_W, CHAR_H));
  for (const [n, s] of THREE.entries()) for (let i = 0; i < 100; i++) many[s].data.set([n, i, 7, 255], i * 4);
  assert.equal(await encodeLook(many, 'three'), null, '300 colours');
  many[THREE[2]].data.fill(0, 55 * 4, 100 * 4); // 45 fewer
  assert.ok(await encodeLook(many, 'three'), '255 colours are fine');
});

test('what /kv holds is not trusted: a wrong shape, version or field, or bad pixel data, gives null', async () => {
  const res = convertPicture(picture([THREE.map(outlined)], 4), 'three');
  const good = await encodeLook(res.frames, 'three', { outlined: true });
  assert.ok(await decodeLook(good));
  const { f: _f, ...noF } = good;
  const bad = {
    nothing: null,
    undef: undefined,
    number: 7,
    text: 'look',
    array: [],
    empty: {},
    extraField: { ...good, x: 1 },
    missingField: noF,
    version2: { ...good, v: 2 },
    versionText: { ...good, v: '1' },
    kind: { ...good, k: 'half' },
    outlineZero: { ...good, o: 0 },
    outlineTrue: { ...good, o: true },
    outlineText: { ...good, o: '1' },
    noColours: { ...good, p: '' },
    upperHex: { ...good, p: good.p.toUpperCase() },
    partColour: { ...good, p: good.p + 'abc' },
    notHex: { ...good, p: 'zzzzzz' + good.p.slice(6) },
    tooManyColours: { ...good, p: 'abcdef'.repeat(256) },
    colourNumber: { ...good, p: 0xffffff },
    maskNegative: { ...good, m: -1 },
    maskFraction: { ...good, m: good.m + 0.5 },
    maskTooBig: { ...good, m: 2 ** SLOT_COUNT },
    maskText: { ...good, m: String(good.m) },
    noLeftView: { ...good, m: good.m & ~(1 << 20) },
    threeWithMore: { ...good, m: good.m | 2 },
    fullWithLess: { ...good, k: 'full', m: good.m | 2 }, // shape fine, pixel data a frame short
    noData: { ...good, f: '' },
    dataNumber: { ...good, f: 5 },
    dataCut: { ...good, f: good.f.slice(0, -1) },
    dataNotBase64: { ...good, f: '!!!!' + good.f.slice(4) },
    dataTooLong: { ...good, f: 'A'.repeat(LOOKS_BUDGET + 4) },
    protoKey: JSON.parse(`{"__proto__":{"x":1},${JSON.stringify(good).slice(1)}`),
  };
  for (const [name, b] of Object.entries(bad)) assert.equal(await decodeLook(b), null, name);

  // The right shape round pixel data that is off: made here the way encodeLook makes it.
  const colours = good.p.length / 6;
  const px = Buffer.from(zlib.inflateRawSync(Buffer.from(good.f, 'base64')));
  const withData = (bytes) => ({ ...good, f: Buffer.from(zlib.deflateRawSync(bytes)).toString('base64') });
  assert.ok(await decodeLook(withData(px)), 'the same pixels made here decode');
  const past = Buffer.from(px);
  past[100] = colours + 1;
  const emptyLeft = Buffer.from(px);
  emptyLeft.fill(0, 2 * 864);
  const deflated = zlib.deflateRawSync(px);
  const pixelsBad = {
    colourPastPalette: withData(past),
    standingEmpty: withData(emptyLeft),
    oneShort: withData(px.subarray(0, px.length - 1)),
    oneMore: withData(Buffer.concat([px, Buffer.from([1])])),
    extraFrame: withData(Buffer.concat([px, px.subarray(0, 864)])),
    notDeflate: { ...good, f: Buffer.from(Array.from({ length: 300 }, (_, i) => (i * 97 + 13) & 255)).toString('base64') },
    cutShort: { ...good, f: deflated.subarray(0, deflated.length - 6).toString('base64') },
    // 16 MB of zeros deflate to about 16 KB: reading stops once past the 2592 bytes a three-view has.
    bomb: { ...good, f: zlib.deflateRawSync(Buffer.alloc(16 << 20), { level: 9 }).toString('base64') },
  };
  assert.ok(pixelsBad.bomb.f.length <= LOOKS_BUDGET, 'the bomb passes the length cap, so inflating is what stops it');
  for (const [name, b] of Object.entries(pixelsBad)) assert.equal(await decodeLook(b), null, name);
});

// ── The library (owner, 2026-12-10: 「比如我传了 10 个形象，当相对某个换形象时，希望能看到历史形象直接换上去
// ……把雨衣女孩也作为一个默认形象」): every look kept once, to put on anyone again, next to the plugin's own.

const DAY_MS = 24 * 3600 * 1000;
const DAY = Math.floor(NOW / DAY_MS);
const u = (id) => LIBRARY_REF + id;

/** A real look: a three-view drawn from one of the office's own palettes, as an image AI sends it. */
async function realLook(seed) {
  const lk = lookFor(seed, 'companion', 1);
  const draw = (s) => paintCharacter(lk, SLOTS[s].pose, SLOTS[s].facing, SLOTS[s].frame, { theme, gesture: SLOTS[s].gesture, eyes: SLOTS[s].eyes }).outline(theme.outline);
  const res = convertPicture(picture([THREE.map(draw)], 4), 'three');
  assert.ok(res.ok, JSON.stringify(res.errors));
  return { res, obj: await encodeLook(res.frames, 'three', { outlined: res.outlined }) };
}

/** What the looks take of the budget: both fields' JSON in UTF-8 bytes (an empty field is not stored). */
const room = (kv) => ['looks', 'lookLibrary'].reduce((n, f) => n + (kv[f] ? Buffer.byteLength(JSON.stringify(kv[f]), 'utf8') : 0), 0);
const puts = (kv) => kv.log.filter((m) => m === 'PUT').length;

test('libraryId: the same pictures give the same short id, names and days aside; other pictures another', async () => {
  const { obj } = await realLook(12345);
  const id = libraryId(obj);
  assert.match(id, /^L[0-9a-z]{11}$/);
  assert.equal(libraryId(stored(obj)), id, 'read back from /kv');
  assert.equal(libraryId({ ...obj, n: '雨衣女孩', t: DAY }), id, 'a look of the library: its name and day do not count');
  assert.notEqual(libraryId((await realLook(777)).obj), id);
  // Each part of a look counts: outline flag, colours, pixels, kind, which pictures.
  const { o: _o, ...fillOnly } = obj;
  const d = dummy(400);
  const variants = [obj, fillOnly, { ...obj, p: '123456' + obj.p.slice(6) }, { ...obj, f: (obj.f[0] === 'A' ? 'B' : 'A') + obj.f.slice(1) }, d, { ...d, k: 'full' }, { ...d, k: 'full', m: STANDING | 2 }, { ...d, f: d.f + 'AAAA' }];
  assert.equal(new Set(variants.map(libraryId)).size, variants.length);
  assert.equal(new Set(Array.from({ length: 2000 }, (_, i) => libraryId(dummy(100 + (i % 50) * 4, i)))).size, 2000, 'no two alike');
  for (const x of [null, undefined, 7, 'L123', [], {}, { ...obj, v: 2 }, { ...obj, x: 1 }, { ...obj, n: 'x', x: 1 }]) assert.equal(libraryId(x), null, JSON.stringify(x));
});

test('looks stored the old way (the look itself under the key) move into the library: the same pictures once, the keys given refs; the next change stores that', async () => {
  const { res, obj: A } = await realLook(12345);
  const { obj: B } = await realLook(777);
  const idA = libraryId(A);
  const idB = libraryId(B);
  const origins = { v: 1, buddies: ['bot1'], items: { abc: [1, 20432] } };
  const old = { xmas: true, origins, looks: { bot1: A, 'area:p:abc': A, bot2: B } };
  const got = looksFromStore(stored(old));
  assert.deepEqual(got.assign, { bot1: u(idA), 'area:p:abc': u(idA), bot2: u(idB) });
  assert.deepEqual(got.library, { [idA]: A, [idB]: B }, 'the looks as they were: no name, no day');
  assertSameFrames((await decodeLook(resolveLook(got.assign.bot1, got.library))).frames, res.frames, 'moved and read back');
  // The same on every page, whatever the stored order.
  assert.deepEqual(looksFromStore(stored({ ...old, looks: Object.fromEntries(Object.entries(old.looks).reverse()) })), got);
  // Pictures the library has already (saved meanwhile by a page of this version) are that look, its name kept.
  const mixed = looksFromStore(stored({ looks: { bot1: A, bot3: u(idA) }, lookLibrary: { [idA]: { ...A, n: 'Rain', t: DAY } } }));
  assert.deepEqual(mixed, { assign: { bot1: u(idA), bot3: u(idA) }, library: { [idA]: { ...A, n: 'Rain', t: DAY } } });
  // Reading changes nothing; the next save stores the new form, the rest of /kv as it was.
  const kv = fakeKv(old);
  assert.ok((await saveLook('bot3', { ref: 'preset:raincoat' }, { fetchFn: kv.fetchFn })).ok);
  assert.deepEqual(kv.get(), { xmas: true, origins, looks: { ...got.assign, bot3: 'preset:raincoat' }, lookLibrary: got.library });
  // So does a delete (here of a look that is not there: nothing else changes).
  const kv2 = fakeKv(old);
  assert.deepEqual(await deleteLibraryLook('Lnothere', { fetchFn: kv2.fetchFn }), { ok: true, assign: got.assign, library: got.library });
  assert.deepEqual(kv2.get(), { xmas: true, origins, looks: got.assign, lookLibrary: got.library });
});

test('a look saved goes into the library once: the same pictures again (on anyone) are that look; a name given replaces its name, an empty one keeps it', async () => {
  const { obj: A } = await realLook(12345);
  const { obj: B } = await realLook(777);
  const idA = libraryId(A);
  const kv = fakeKv({});
  const o = { fetchFn: kv.fetchFn, now: NOW };
  const first = await saveLook('bot1', { look: A, name: '  雨衣 女孩\n 二号 ' }, o);
  assert.deepEqual(first, { ok: true, ref: u(idA), assign: { bot1: u(idA) }, library: { [idA]: { ...A, n: '雨衣 女孩 二号', t: DAY } } });
  assert.deepEqual(kv.get(), { looks: first.assign, lookLibrary: first.library });
  assert.deepEqual(Object.keys(kv.get().lookLibrary[idA]), ['v', 'k', 'o', 'p', 'm', 'f', 'n', 't']);
  // Again, days later, on someone else, without a name: the same look, its name and day kept.
  const again = await saveLook('area:standalone', { look: stored(A) }, { fetchFn: kv.fetchFn, now: NOW + 3 * DAY_MS });
  assert.equal(again.ref, first.ref);
  assert.deepEqual(again.library, first.library);
  assert.deepEqual(again.assign, { bot1: u(idA), 'area:standalone': u(idA) });
  assert.equal((await saveLook('bot1', { look: A, name: 'Raincoat' }, o)).library[idA].n, 'Raincoat', 'a name given replaces it');
  assert.equal((await saveLook('bot1', { look: A, name: ' \n ' }, o)).library[idA].n, 'Raincoat', 'an empty one keeps it');
  assert.equal((await saveLook('bot1', { look: A, name: 5 }, o)).library[idA].n, 'Raincoat', 'not text: no name given');
  // Another look: a second one, after the first (the library keeps the order they came in).
  const b = await saveLook('bot2', { look: B }, o);
  assert.deepEqual(Object.keys(b.library), [idA, libraryId(B)]);
  assert.deepEqual(b.library[libraryId(B)], { ...B, t: DAY }, 'no name given: none kept');
  assert.equal(puts(kv), 6);
});

// Owner, 2026-12-10: 「生成形象后，现在只有换上或者取消的功能，要加个只保存到形象库的功能」.
test('keepLook: a look goes into the library and nobody puts it on; the same pictures again are that look (a name given renames it); a bad input or no room changes nothing', async () => {
  const { obj: A } = await realLook(12345);
  const { obj: B } = await realLook(777);
  const idA = libraryId(A);
  const kv = fakeKv({ looks: { bot1: 'preset:raincoat' }, style: 'open' });
  const o = { fetchFn: kv.fetchFn, now: NOW };
  const first = await keepLook({ look: A, name: ' 小橘 ' }, o);
  assert.deepEqual(first, { ok: true, ref: u(idA), kept: true, assign: { bot1: 'preset:raincoat' }, library: { [idA]: { ...A, n: '小橘', t: DAY } } });
  assert.deepEqual(kv.get(), { looks: { bot1: 'preset:raincoat' }, style: 'open', lookLibrary: first.library }, 'who wears what, and the rest of /kv, as they were');
  // Again, days later, without a name: the same look, its name and day kept; with one, renamed.
  const again = await keepLook({ look: stored(A) }, { fetchFn: kv.fetchFn, now: NOW + 3 * DAY_MS });
  assert.deepEqual([again.ref, again.kept, again.library[idA].n, again.library[idA].t], [u(idA), false, '小橘', DAY]);
  assert.equal((await keepLook({ look: A, name: 'Fox' }, o)).library[idA].n, 'Fox');
  // It can be put on later by its ref.
  assert.equal((await saveLook('bot2', { ref: u(idA) }, o)).assign.bot2, u(idA));
  // Only a look: a ref, nothing, or a bad look is refused before /kv is read.
  const before = kv.log.length;
  for (const bad of [{ ref: u(idA) }, null, {}, { look: { v: 1 } }, { look: A, ref: u(idA) }, 'x']) assert.deepEqual(await keepLook(bad, o), { ok: false, code: 'look' }, JSON.stringify(bad));
  assert.equal(kv.log.length, before, '/kv untouched');
  // No room: the numbers, and nothing written.
  const big = fakeKv({ lookLibrary: Object.fromEntries(Array.from({ length: 40 }, (_, i) => [`L${i}`, { ...A, n: 'x'.repeat(40) }])) });
  const full = await keepLook({ look: B }, { fetchFn: big.fetchFn, now: NOW });
  assert.equal(full.ok, false);
  assert.equal(full.code, 'budget');
  assert.ok(full.need > 0 && full.budget === LOOKS_BUDGET);
  assert.ok(!Object.keys(big.get().lookLibrary || {}).includes(libraryId(B)));
});

test('a look of the library or one that comes with the plugin is put on by its ref; 雨衣女孩 takes no room', async () => {
  const kv = fakeKv({ xmas: true });
  const o = { fetchFn: kv.fetchFn };
  const preset = await saveLook('bot1', { ref: PRESET_REF + 'raincoat' }, o);
  assert.deepEqual(preset, { ok: true, ref: 'preset:raincoat', assign: { bot1: 'preset:raincoat' }, library: {} });
  assert.deepEqual(kv.get(), { xmas: true, looks: { bot1: 'preset:raincoat' } }, 'only the ref is stored');
  const raincoat = resolveLook('preset:raincoat');
  assert.deepEqual(raincoat, presetById('raincoat').look);
  const d = await decodeLook(raincoat);
  assert.equal(d.kind, 'full');
  assert.equal(d.frames.filter(Boolean).length, SLOT_COUNT);
  // A look of the library put on someone else by its ref: stored once, worn by both.
  const { obj: A } = await realLook(12345);
  const saved = await saveLook('bot2', { look: A }, o);
  const worn = await saveLook('area:standalone', { ref: saved.ref }, o);
  assert.deepEqual([worn.ok, worn.ref], [true, saved.ref]);
  assert.deepEqual(Object.keys(kv.get().lookLibrary), [libraryId(A)]);
  const back = looksFromStore(stored(kv.get()));
  assert.deepEqual(resolveLook(back.assign['area:standalone'], back.library), A);
  // Back to the preset: the library look stays in the history.
  assert.ok((await saveLook('bot2', { ref: 'preset:raincoat' }, o)).ok);
  assert.deepEqual(kv.get().looks, { bot1: 'preset:raincoat', bot2: 'preset:raincoat', 'area:standalone': saved.ref });
  assert.deepEqual(Object.keys(kv.get().lookLibrary), [libraryId(A)]);
  // A library look that is not there (deleted by another window meanwhile): refused, nothing written.
  const before = puts(kv);
  assert.deepEqual(await saveLook('bot3', { ref: 'u:Lnothere' }, o), { ok: false, code: 'ref' });
  assert.equal(puts(kv), before);
  // A preset the plugin does not come with never reaches /kv.
  const asked = kv.log.length;
  assert.deepEqual(await saveLook('bot3', { ref: 'preset:nope' }, o), { ok: false, code: 'ref' });
  assert.equal(kv.log.length, asked);
});

test('taking a look off leaves it in the library; a look is deleted only when no one wears it', async () => {
  const { obj: A } = await realLook(12345);
  const { obj: B } = await realLook(777);
  const idA = libraryId(A);
  const idB = libraryId(B);
  const kv = fakeKv({ xmas: true });
  const o = { fetchFn: kv.fetchFn, now: NOW };
  await saveLook('bot1', { look: A }, o);
  await saveLook('area:p:x', { look: A }, o);
  await saveLook('bot2', { look: B }, o);
  const off = await saveLook('bot1', null, o);
  assert.equal(off.ok, true);
  assert.equal(off.ref, null);
  assert.deepEqual(off.assign, { 'area:p:x': u(idA), bot2: u(idB) });
  assert.deepEqual(Object.keys(off.library), [idA, idB], 'still there, to put on again');
  // Worn by someone: not deleted, and who wears it is said.
  let before = puts(kv);
  assert.deepEqual(await deleteLibraryLook(idA, o), { ok: false, code: 'inUse', targets: ['area:p:x'] });
  await saveLook('bot3', { look: B }, o);
  before = puts(kv);
  assert.deepEqual(await deleteLibraryLook(idB, o), { ok: false, code: 'inUse', targets: ['bot2', 'bot3'] });
  assert.equal(puts(kv), before, 'nothing written');
  // Worn by no one: deleted; deleting it again is fine.
  assert.ok((await saveLook('area:p:x', null, o)).ok);
  const del = await deleteLibraryLook(idA, o);
  assert.deepEqual(del, { ok: true, assign: { bot2: u(idB), bot3: u(idB) }, library: { [idB]: { ...B, t: DAY } } });
  assert.deepEqual(kv.get(), { xmas: true, looks: del.assign, lookLibrary: del.library });
  assert.deepEqual(await deleteLibraryLook(idA, o), { ok: true, assign: del.assign, library: del.library }, 'not there: fine');
  // The last one gone takes its field with it.
  await saveLook('bot2', null, o);
  await saveLook('bot3', { ref: 'preset:raincoat' }, o);
  assert.ok((await deleteLibraryLook(idB, o)).ok);
  assert.deepEqual(kv.get(), { xmas: true, looks: { bot3: 'preset:raincoat' } });
  await saveLook('bot3', null, o);
  assert.deepEqual(kv.get(), { xmas: true });
  // A bad id never reaches /kv.
  const quiet = fakeKv({});
  for (const id of ['', 'has space', '__proto__', 'x'.repeat(81), '路人', 5, null]) assert.deepEqual(await deleteLibraryLook(id, { fetchFn: quiet.fetchFn }), { ok: false, code: 'id' }, String(id));
  assert.deepEqual(quiet.log, []);
});

test('renaming a look of the library: one line, trimmed, at most 40 chars; an empty name takes it away; a look not there is refused', async () => {
  const { obj: A } = await realLook(12345);
  const { obj: B } = await realLook(777);
  const id = libraryId(A);
  const kv = fakeKv({ looks: { bot1: A } }); // stored the old way: moved on the way
  const o = { fetchFn: kv.fetchFn };
  const r = await renameLibraryLook(id, '  Rain\tcoat\n girl ', o);
  assert.deepEqual(r, { ok: true, assign: { bot1: u(id) }, library: { [id]: { ...A, n: 'Rain coat girl' } } });
  assert.deepEqual(kv.get(), { looks: r.assign, lookLibrary: r.library });
  const nameOf = async (name) => {
    const res = await renameLibraryLook(id, name, o);
    assert.ok(res.ok);
    assert.deepEqual(kv.get().lookLibrary[id], res.library[id], 'stored');
    return res.library[id].n;
  };
  assert.equal(await nameOf('雨'.repeat(50)), '雨'.repeat(40));
  assert.equal(await nameOf('a'.repeat(1e6)), 'a'.repeat(40));
  assert.equal(await nameOf('😀'.repeat(41)), '😀'.repeat(40), 'chars, never half of one');
  assert.equal(await nameOf('a' + ' '.repeat(39) + 'b'), 'a b');
  assert.equal(await nameOf('x'.repeat(39) + '  y'), 'x'.repeat(39), 'cut, then trimmed');
  assert.equal(await nameOf('\u202eabc\u202c'), 'abc', 'nothing that turns the text around');
  assert.equal(await nameOf('a\ud800b'), 'a\ufffdb', 'half a character is replaced');
  assert.equal(await nameOf(''), undefined, 'an empty name takes it away');
  assert.equal(await nameOf('Rain'), 'Rain');
  assert.equal(await nameOf(null), undefined, 'not text: no name');
  // The day it was added stays.
  await saveLook('bot2', { look: B, name: 'B' }, { fetchFn: kv.fetchFn, now: NOW });
  assert.deepEqual((await renameLibraryLook(libraryId(B), 'Bee', o)).library[libraryId(B)], { ...B, n: 'Bee', t: DAY });
  // A look that is not there: refused, nothing written; a bad id never reaches /kv.
  const before = puts(kv);
  assert.deepEqual(await renameLibraryLook('Lnothere', 'x', o), { ok: false, code: 'id' });
  assert.equal(puts(kv), before);
  const quiet = fakeKv({});
  for (const bad of ['has space', '__proto__', '', 5]) assert.deepEqual(await renameLibraryLook(bad, 'x', { fetchFn: quiet.fetchFn }), { ok: false, code: 'id' });
  assert.deepEqual(quiet.log, []);
});

test('room: who wears what and the library share 28000; a look taken off takes room until deleted; the preset takes none; refusals give the numbers', async () => {
  assert.equal(LOOKS_BUDGET, 28000);
  const kv = fakeKv({});
  const o = { fetchFn: kv.fetchFn };
  for (const [key, tag] of [['bot-a', 1], ['bot-b', 2], ['bot-c', 3]]) assert.ok((await saveLook(key, { look: dummy(9000, tag) }, o)).ok, key);
  const full = stored(kv.get());
  assert.ok(room(full) <= LOOKS_BUDGET);
  const no = await saveLook('bot-d', { look: dummy(2000, 4) }, o);
  assert.deepEqual([no.ok, no.code, no.budget], [false, 'budget', LOOKS_BUDGET]);
  assert.equal(no.used, room(full), 'what the looks take now');
  assert.ok(no.used + no.need > LOOKS_BUDGET && no.need >= lookSize(dummy(2000, 4)));
  assert.deepEqual(kv.get(), full, 'nothing written');
  // Taking bot-a's look off frees only its ref: the look stays in the library.
  assert.ok((await saveLook('bot-a', null, o)).ok);
  const still = await saveLook('bot-d', { look: dummy(2000, 4) }, o);
  assert.equal(still.code, 'budget');
  assert.equal(still.used, room(kv.get()));
  // Deleting it makes room.
  assert.ok((await deleteLibraryLook(libraryId(dummy(9000, 1)), o)).ok);
  assert.ok((await saveLook('bot-d', { look: dummy(2000, 4) }, o)).ok);
  // A new look for someone: the one they wore stays in the library, so both count.
  const swap = await saveLook('bot-d', { look: dummy(8000, 5) }, o);
  assert.equal(swap.code, 'budget');
  assert.equal(swap.used, room(kv.get()) - Buffer.byteLength(`,"bot-d":"${u(libraryId(dummy(2000, 4)))}"`), "what the looks take without bot-d's ref");
  // Nearly full: 雨衣女孩 (7 K of pictures) still goes on anyone, for the ref alone.
  const e = await saveLook('bot-e', { look: dummy(LOOKS_BUDGET - room(kv.get()) - 160, 6) }, o);
  assert.ok(e.ok);
  const left = LOOKS_BUDGET - room(kv.get());
  assert.ok(left < lookSize(presetById('raincoat').look) && left < 160, `${left} left`);
  let n = 0;
  while ((await saveLook(`bot-p${n}`, { ref: 'preset:raincoat' }, o)).ok) n++;
  assert.ok(n >= 3 && room(kv.get()) <= LOOKS_BUDGET, `${n} refs`);
  // A longer name that does not fit is refused the same way; nothing is written.
  const tight = stored(kv.get());
  const named = await renameLibraryLook(e.ref.slice(LIBRARY_REF.length), '雨'.repeat(40), o);
  assert.deepEqual([named.ok, named.code, named.used, named.used + named.need > LOOKS_BUDGET], [false, 'budget', room(tight), true]);
  assert.deepEqual(kv.get(), tight);
  // Too big even for an empty store: refused without reading /kv.
  const quiet = fakeKv({});
  const big = await saveLook('bot-a', { look: dummy(LOOKS_BUDGET, 9) }, { fetchFn: quiet.fetchFn });
  assert.deepEqual([big.code, big.used, big.need > LOOKS_BUDGET], ['budget', 0, true]);
  assert.deepEqual(quiet.log, []);
  // A name counts in UTF-8 bytes, as the host's limit on /kv does.
  const ascii = fakeKv({});
  const han = fakeKv({});
  await saveLook('bot', { look: dummy(500, 1), name: 'a'.repeat(40) }, { fetchFn: ascii.fetchFn, now: NOW });
  await saveLook('bot', { look: dummy(500, 1), name: '雨'.repeat(40) }, { fetchFn: han.fetchFn, now: NOW });
  assert.equal(room(han.get()) - room(ascii.get()), 80);
});

test("what /kv holds is not trusted: keys, ids, refs and looks of the wrong shape are dropped; a bad name or day only loses itself", async () => {
  for (const raw of [null, undefined, 'x', 3, [], [{ looks: {} }], { looks: [] }, { looks: 'x', lookLibrary: [] }, { lookLibrary: 'x' }, { looks: null, lookLibrary: null }]) {
    assert.deepEqual(looksFromStore(raw), { assign: {}, library: {} }, JSON.stringify(raw));
  }
  const { obj: A } = await realLook(12345);
  const idA = libraryId(A);
  const [B, C, D, E, F] = [2, 3, 4, 5, 6].map((tag) => dummy(300, tag));
  const lookLibrary = {
    [idA]: A,
    constructor: B, // a fine id, though Object.prototype has one
    hasOwnProperty: C,
    'has space': A,
    '': A,
    ['x'.repeat(81)]: A,
    '路人': A,
    Lhalf: { ...A, k: 'half' },
    Lextra: { ...A, x: 1 },
    Ltext: 'ff0000',
    Lnull: null,
    Llist: [A],
    Lbadmeta: { ...D, n: 5, t: -1 },
    Llong: { ...E, n: ' ' + 'a'.repeat(60) + '\n', t: 20432.5 },
    Lnamed: { ...F, n: 'Rain', t: 20432 },
  };
  const looks = {
    bot1: u(idA),
    bot2: 'u:constructor',
    bot3: 'u:hasOwnProperty',
    bot4: 'preset:raincoat',
    'bot_1.a:b-c': 'u:Lnamed',
    ['x'.repeat(80)]: 'preset:raincoat',
    gone1: 'u:Lmissing',
    gone2: 'u:toString', // Object.prototype has it, the library does not
    gone3: 'u:Lhalf', // dropped as a look
    gone4: 'preset:nope',
    gone5: 'preset:__proto__',
    gone6: 'preset:constructor',
    gone7: 'preset:',
    gone8: 'u:',
    gone9: 'u:has space',
    gone10: 'U:' + idA,
    gone11: ' ' + u(idA),
    gone12: 5,
    gone13: null,
    gone14: {},
    gone15: { ...A, v: 2 }, // stored the old way, but not a look
    gone16: [u(idA)],
    'has space': u(idA),
    '': u(idA),
    ['k'.repeat(81)]: u(idA),
  };
  const raw = JSON.parse(JSON.stringify({ looks, lookLibrary })
    .replace('"looks":{', `"looks":{"__proto__":"${u(idA)}",`)
    .replace('"lookLibrary":{', `"lookLibrary":{"__proto__":${JSON.stringify(A)},`));
  assert.ok(Object.prototype.hasOwnProperty.call(raw.looks, '__proto__') && Object.prototype.hasOwnProperty.call(raw.lookLibrary, '__proto__'));
  const got = looksFromStore(raw);
  assert.deepEqual(Object.keys(got.assign).sort(), ['bot1', 'bot2', 'bot3', 'bot4', 'bot_1.a:b-c', 'x'.repeat(80)].sort());
  assert.deepEqual(Object.keys(got.library).sort(), [idA, 'Lbadmeta', 'Llong', 'Lnamed', 'constructor', 'hasOwnProperty'].sort());
  for (const obj of [got.assign, got.library]) {
    assert.equal(Object.getPrototypeOf(obj), Object.prototype, "a '__proto__' key never becomes the prototype");
    assert.ok(!Object.prototype.hasOwnProperty.call(obj, '__proto__'));
  }
  // Only the stored form, a name and a day come along; a bad name or day is left out, a long name cut.
  assert.deepEqual(got.library.Lbadmeta, D);
  assert.deepEqual(got.library.Llong, { ...E, n: 'a'.repeat(40) });
  assert.deepEqual(got.library.Lnamed, { ...F, n: 'Rain', t: 20432 });
  // resolveLook: the look alone, only for refs to what is there (own keys); the plugin's own need no library.
  assert.deepEqual(resolveLook('u:constructor', got.library), B);
  assert.deepEqual(resolveLook('u:Lnamed', got.library), F, 'without its name and day');
  assert.deepEqual(resolveLook('preset:raincoat'), presetById('raincoat').look);
  const off = [['u:toString', got.library], ['u:Lmissing', got.library], [5, got.library], [null, got.library], [u(idA), null], [u(idA), 'x'],
    [u(idA), { [idA]: 'x' }], [u(idA), { [idA]: { ...A, x: 1 } }], ['preset:nope', {}], ['preset:__proto__', {}], ['preset:toString', {}], [{ toString: () => u(idA) }, got.library]];
  for (const [ref, library] of off) assert.equal(resolveLook(ref, library), null, String(ref));
  // Saving over such a store keeps only what is fine.
  const kv = fakeKv({ xmas: true, looks: raw.looks, lookLibrary: raw.lookLibrary });
  assert.ok((await saveLook('bot6', { ref: 'preset:raincoat' }, { fetchFn: kv.fetchFn })).ok);
  assert.deepEqual(kv.get(), { xmas: true, looks: { ...got.assign, bot6: 'preset:raincoat' }, lookLibrary: got.library });
  // Bad keys, inputs and refs never reach /kv.
  const quiet = fakeKv({});
  const q = { fetchFn: quiet.fetchFn };
  for (const key of ['', 'has space', '__proto__', 'x'.repeat(81), '路人', 5, null, undefined]) {
    assert.deepEqual(await saveLook(key, { ref: 'preset:raincoat' }, q), { ok: false, code: 'id' }, String(key));
  }
  const inputs = [undefined, 5, 'preset:raincoat', [], {}, { name: 'x' }, { ref: 'preset:raincoat', look: A }, { look: null }, { look: 'x' },
    { look: { ...A, x: 1 } }, { look: { ...A, n: 'x' } }, { look: { ...A, v: 2 } }, JSON.parse('{"__proto__":{"ref":"preset:raincoat"}}')];
  for (const input of inputs) assert.deepEqual(await saveLook('bot1', input, q), { ok: false, code: 'look' }, JSON.stringify(input));
  for (const ref of [5, null, undefined, '', 'u:', 'u:has space', 'u:__proto__', 'U:Labc', 'preset:', 'preset:nope', 'preset:__proto__', 'preset:constructor', u('x'.repeat(81))]) {
    assert.deepEqual(await saveLook('bot1', { ref }, q), { ok: false, code: 'ref' }, String(ref));
  }
  assert.deepEqual(quiet.log, []);
});

test('over the room (edited by hand, or a later version allows less): who wears what first, then the rest of the library in id order; the same on every page', () => {
  const lookLibrary = {};
  for (let i = 0; i < 20; i++) lookLibrary[`L${String(i).padStart(2, '0')}`] = dummy(i === 3 ? 12000 : 1800, i);
  const looks = { 'bot-a': 'u:L19', 'bot-b': 'u:L03', 'bot-c': 'u:L03', 'bot-d': 'preset:raincoat' };
  const got = looksFromStore(stored({ looks, lookLibrary }));
  assert.ok(room({ looks: got.assign, lookLibrary: got.library }) <= LOOKS_BUDGET);
  assert.deepEqual(got.assign, looks, 'everyone keeps what they wear');
  const unworn = Object.keys(got.library).filter((id) => id !== 'L03' && id !== 'L19');
  assert.ok(Object.keys(got.library).includes('L03') && Object.keys(got.library).includes('L19'));
  const inOrder = Object.keys(lookLibrary).filter((id) => id !== 'L03' && id !== 'L19');
  assert.ok(unworn.length >= 5);
  assert.deepEqual(unworn, inOrder.slice(0, unworn.length), 'then the first ids in order, while they fit');
  assert.ok(room({ looks: got.assign, lookLibrary: got.library }) + lookSize(lookLibrary[inOrder[unworn.length]]) > LOOKS_BUDGET);
  const reversed = { looks: Object.fromEntries(Object.entries(looks).reverse()), lookLibrary: Object.fromEntries(Object.entries(lookLibrary).reverse()) };
  assert.deepEqual(looksFromStore(stored(reversed)), got);
  // Two worn looks that do not fit together: the first key keeps its look; the other wears the office's own.
  const two = looksFromStore(stored({ looks: { 'bot-b': 'u:Lb', 'bot-a': 'u:La' }, lookLibrary: { La: dummy(15000, 1), Lb: dummy(15000, 2) } }));
  assert.deepEqual(two, { assign: { 'bot-a': 'u:La' }, library: { La: dummy(15000, 1) } });
});

test('saveLook: both fields in /kv, under the shared lock, the rest of /kv kept; read back pixel for pixel; /kv unreadable or refusing is "couldn\'t save"', async () => {
  const { res, obj } = await realLook(12345);
  const id = libraryId(obj);
  const origins = { v: 1, buddies: ['bot1'], items: { abc: [1, 20432] } };
  const kv = fakeKv({ xmas: true, order: ['c:abc'], lang: 'en', origins, lookPreviews: { bot1: 'h1' } });
  const locks = fakeLocks();
  assert.ok((await saveLook('bot1', { look: obj, name: 'Me' }, { fetchFn: kv.fetchFn, locks, now: NOW })).ok);
  assert.deepEqual(locks.taken, ['office-buddies-kv']);
  assert.deepEqual(kv.get(), { xmas: true, order: ['c:abc'], lang: 'en', origins, lookPreviews: { bot1: 'h1' }, looks: { bot1: u(id) }, lookLibrary: { [id]: { ...obj, n: 'Me', t: DAY } } });
  // Read back on another day, as the view would: the same pixels.
  const back = looksFromStore(stored(kv.get()));
  assertSameFrames((await decodeLook(resolveLook(back.assign.bot1, back.library))).frames, res.frames, 'saved and read back');
  // /kv unreadable: nothing written (that would wipe the rest). A write the host refuses is not "saved".
  const changes = {
    save: (o) => saveLook('bot1', { look: obj }, o),
    wear: (o) => saveLook('bot1', { ref: u(id) }, o),
    off: (o) => saveLook('bot1', null, o),
    remove: (o) => deleteLibraryLook(id, o),
    rename: (o) => renameLibraryLook(id, 'x', o),
  };
  for (const [what, run] of Object.entries(changes)) {
    const unreadable = fakeKv({ xmas: true }, { getStatus: 500 });
    assert.deepEqual(await run({ fetchFn: unreadable.fetchFn, locks }), { ok: false, code: 'kv' }, what);
    assert.ok(!unreadable.log.includes('PUT'));
    const refused = fakeKv({ xmas: true, lookLibrary: { [id]: obj } }, { putStatus: 413 });
    assert.deepEqual(await run({ fetchFn: refused.fetchFn }), { ok: false, code: 'kv' }, what);
    assert.deepEqual(refused.get(), { xmas: true, lookLibrary: { [id]: obj } });
    assert.deepEqual(await run({ fetchFn: async () => { throw new Error('offline'); } }), { ok: false, code: 'kv' }, what);
    assert.deepEqual(await run({}), { ok: false, code: 'kv' }, `${what}: no /kv at all`);
  }
});

test('two windows at once: the lock takes them one after the other, so they cannot pass the room together, the same pictures are kept once, and a look deleted meanwhile is not put on', async () => {
  const locks = fakeLocks();
  const both = fakeKv({});
  const [one, two] = await Promise.all([
    saveLook('bot-a', { look: dummy(15000, 1) }, { fetchFn: both.fetchFn, locks, now: NOW }),
    saveLook('bot-b', { look: dummy(15000, 2) }, { fetchFn: both.fetchFn, locks, now: NOW }),
  ]);
  assert.deepEqual([one.ok, two.ok, two.code], [true, false, 'budget']);
  assert.deepEqual(both.get(), { looks: { 'bot-a': one.ref }, lookLibrary: { [libraryId(dummy(15000, 1))]: { ...dummy(15000, 1), t: DAY } } });
  // The same pictures from two windows: one look, worn by both. Without the lock both would read the
  // empty store and the second write would drop the first.
  const loose = fakeKv({});
  await Promise.all(['bot-a', 'bot-b'].map((k) => saveLook(k, { look: dummy(15000, 1) }, { fetchFn: loose.fetchFn, now: NOW })));
  assert.deepEqual(Object.keys(loose.get().looks), ['bot-b'], 'no lock: one save lost');
  const same = fakeKv({});
  const [x, y] = await Promise.all(['bot-a', 'bot-b'].map((k) => saveLook(k, { look: dummy(15000, 1) }, { fetchFn: same.fetchFn, locks, now: NOW })));
  assert.deepEqual([x.ok, y.ok, x.ref === y.ref], [true, true, true]);
  assert.deepEqual(same.get(), { looks: { 'bot-a': x.ref, 'bot-b': x.ref }, lookLibrary: { [libraryId(dummy(15000, 1))]: { ...dummy(15000, 1), t: DAY } } });
  // Deleting a look while another window puts it on: whichever asked first goes first; the other is told.
  const id = libraryId(dummy(500, 3));
  const race = fakeKv({ lookLibrary: { [id]: dummy(500, 3) } });
  const [del, put] = await Promise.all([deleteLibraryLook(id, { fetchFn: race.fetchFn, locks }), saveLook('bot-x', { ref: u(id) }, { fetchFn: race.fetchFn, locks })]);
  assert.deepEqual([del.ok, put], [true, { ok: false, code: 'ref' }]);
  assert.deepEqual(race.get(), {});
  const race2 = fakeKv({ lookLibrary: { [id]: dummy(500, 3) } });
  const [put2, del2] = await Promise.all([saveLook('bot-x', { ref: u(id) }, { fetchFn: race2.fetchFn, locks }), deleteLibraryLook(id, { fetchFn: race2.fetchFn, locks })]);
  assert.deepEqual([put2.ok, del2], [true, { ok: false, code: 'inUse', targets: ['bot-x'] }]);
  assert.deepEqual(race2.get(), { looks: { 'bot-x': u(id) }, lookLibrary: { [id]: dummy(500, 3) } });
  assert.ok(locks.taken.length === 8 && locks.taken.every((n) => n === 'office-buddies-kv'));
});

test('updateKv: fields decided from what is stored, inside the lock; null writes nothing; a refused write throws', async () => {
  const kv = fakeKv({ n: 1, keep: 'x' });
  const written = await updateKv((cur) => ({ n: cur.n + 1 }), { fetchFn: kv.fetchFn, locks: fakeLocks() });
  assert.deepEqual(written, { n: 2, keep: 'x' });
  assert.deepEqual(kv.get(), { n: 2, keep: 'x' });
  assert.equal(await updateKv(() => null, { fetchFn: kv.fetchFn }), null);
  assert.equal(kv.log.filter((m) => m === 'PUT').length, 1, 'null: nothing written');
  const refused = fakeKv({ n: 1 }, { putStatus: 413 });
  await assert.rejects(updateKv({ n: 2 }, { fetchFn: refused.fetchFn }), /KV_WRITE_413/);
});

/** The most the logic page's results can take: 500 entries with the longest keys, 200 buddies with 80-char ids. */
function worstOrigins() {
  const day = Math.floor(NOW / (24 * 3600 * 1000));
  const buddies = Array.from({ length: 200 }, (_, i) => `b${String(i).padStart(3, '0')}`.padEnd(80, 'x'));
  const items = {};
  for (let i = 0; i < ORIGIN_MAX; i++) items[(0x7fffffff - i * 977).toString(36).padStart(8, 'z')] = [(i % 200) + 1, day];
  const st = new OriginStore();
  assert.equal(st.load({ v: 1, buddies, items }, NOW), ORIGIN_MAX);
  return st.toJSON();
}

test('origins: at most 30000 chars; 500 entries cannot get near it, even from 200 buddies with 80-char ids', () => {
  const worst = worstOrigins();
  const size = JSON.stringify(worst).length;
  assert.equal(Object.keys(worst.items).length, ORIGIN_MAX, 'nothing dropped');
  assert.equal(worst.buddies.length, 200);
  assert.ok(size <= 30000 && size > 25000, `${size} chars`);
  // A buddy list that would pass the cap or what load() takes is cut with the entries (most recent kept),
  // so what is saved always loads again.
  const many = new OriginStore();
  for (let i = 0; i < 700; i++) many.set(`task-${i}`, `bot${i}`.padEnd(80, 'y'), NOW + i);
  const json = many.toJSON();
  assert.ok(JSON.stringify(json).length <= 30000);
  assert.ok(json.buddies.length <= 200);
  assert.ok(json.buddies.every((b) => Object.values(json.items).some(([n]) => json.buddies[n - 1] === b)), 'only buddies still named');
  const back = new OriginStore();
  assert.ok(back.load(stored(json), NOW + 700) > 100);
  assert.deepEqual(back.get('task-699'), { known: true, companionId: 'bot699'.padEnd(80, 'y') }, 'the most recent stays');
  assert.equal(back.get('task-0').known, false);
});

test('the whole /kv stays under 64 KB: the most origins can take, looks filling their room (80-char keys, 40-char Chinese names), generous prefs', async () => {
  const store = fakeKv({});
  const o = { fetchFn: store.fetchFn, now: NOW };
  for (let i = 0; ; i++) {
    if (!(await saveLook(`companion-${i}`.padEnd(80, 'z'), { look: dummy(1500 + 37 * i, i), name: '雨'.repeat(40) }, o)).ok) break;
  }
  for (let i = 0; ; i++) {
    if (!(await saveLook(`area:p:${i}`.padEnd(80, 'q'), { ref: 'preset:raincoat' }, o)).ok) break;
  }
  const { looks, lookLibrary } = store.get();
  assert.ok(room(store.get()) > LOOKS_BUDGET - 150 && room(store.get()) <= LOOKS_BUDGET, 'the looks fill their room');
  const kv = {
    xmas: true,
    demo: false,
    hideQuiet: true,
    order: Array.from({ length: 100 }, (_, i) => 'c:' + (0x7fffffff - i).toString(36).padStart(8, '0')),
    lang: 'zh-CN',
    style: 'rooms',
    seen: ['openPlan'],
    spare: 'x'.repeat(2000), // room for prefs still to come
    origins: worstOrigins(),
    looks,
    lookLibrary,
  };
  const bytes = Buffer.byteLength(JSON.stringify(kv), 'utf8');
  assert.ok(bytes < 64000, `${bytes} bytes`);
  assert.ok(bytes - 2000 < 60000, 'with about 4 K to spare');
});
