// The project areas in the open plan stand on mats, their names printed on the floor at the head of these (office/render.js areaMats,
// drawAreaNames); in the rooms style the names are above the carpets. They can be switched off (prefs.areaNames).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Renderer } from '../../src/office/render.js';
import { Office, TICK_MS, TILE } from '../../src/office/behavior.js';
import { buildLayout } from '../../src/office/layout.js';
import { buildModel } from '../../src/office/model.js';
import { onlyThis } from '../../src/office/only.js';
import { demoSnapshot } from '../../src/demo/demo.js';
import { THEMES } from '../../src/office/palette.js';
import { makeT } from '../../src/shared/i18n.js';
import { TestCanvas, drawOn } from './stage.js';

const NOW = Date.parse('2026-11-20T10:30:00+08:00');
/** Notes the words, and who is drawn: [what, x, y, the colour and strength it is written in]. */
class Notes extends TestCanvas {
  called(op, args, now) {
    if (op === 'fillText') this.ops.push([args[0], args[1], args[2], now.fillStyle, now.globalAlpha ?? 1]);
  }
}
drawOn(Notes);

const team = (id, kind, members, over = {}) => ({ id, kind, title: id, members, seed: id.length * 7, ...over });
const list = (n, name) => Array.from({ length: n }, (_, i) => name(i));
/** An office: `sizes` the tasks of each project, `chats` the owner's own conversations, four buddies. */
const plan = (sizes, chats, width, extra = {}) => buildLayout([
  ...list(4, (b) => team(`companion:${b}`, 'companion', [`companion:${b}`], { companionId: String(b) })),
  ...sizes.map((n, p) => team(`project:/p${p}`, 'project', list(n, (i) => `task:${p}-${i}`))),
  ...(chats ? [team('standalone', 'standalone', list(chats, (i) => `session:c${i}`))] : []),
], width, new Map(), { style: 'classic', me: true, meet: true, corners: true, bowl: true, ...extra });
const over = (p, q) => p.x < q.x + q.w && q.x < p.x + p.w && p.y < q.y + q.h && q.y < p.y + p.h;

/** The demo's office drawn; `draw(extra)`: a frame, what was written in it, and the renderer. */
function office(style = 'classic', { width = 60, scale = 1, model = buildModel(demoSnapshot(0, NOW), { now: NOW }) } = {}) {
  const layout = buildLayout(model.teams, width, new Map(), { entities: model.entities, style, me: true, meet: true, corners: true });
  const o = new Office(layout, { now: NOW, seed: 7 });
  o.sync(new Map([...model.entities].filter(([, e]) => !e.quiet && e.kind !== 'worker')), NOW);
  let now = NOW;
  for (let i = 0; i < 40; i++) o.tick((now += TICK_MS));
  const canvas = new Notes();
  const r = new Renderer(canvas);
  r.setTheme(THEMES.light);
  r.setLayout(layout);
  r.resize(layout, scale, 1);
  const draw = (extra = {}) => {
    canvas.ops = [];
    r.draw({ reduced: true, office: o, model, tick: 40, now, bubbles: new Map(), hoverId: null, selectedId: null, xmas: false, t: makeT('zh-CN'), lang: 'zh', arrange: { on: false, sel: null, drag: null, drop: null }, ...extra });
    return canvas.ops;
  };
  return { layout, model, o, r, draw, areas: layout.zones.filter((z) => z.tier === 'teams') };
}
const names = (r) => r.areaNames.map((n) => n.full);

/** The demo with nothing going on in its projects for two days: every desk of theirs is empty, with a long name over it where there is room. */
function quietDemo() {
  const snap = demoSnapshot(0, NOW);
  const long = ['复查标签误判的几条规则', '复核', '首页图片的核对与替换', '绘制核心流程图和说明', 'Reviewer', '整理会议纪要和后续安排'];
  let n = 0;
  for (const p of snap.projects.items) for (const t of p.tasks) Object.assign(t, { status: 'idle', title: long[n % long.length], lastActivityAt: NOW - (2 * 24 * 60 + n++) * 60000, detail: undefined });
  return buildModel(snap, { now: NOW });
}

/** Offices of a few sizes at every width: calls `look` with the floor plan, the mats of its areas and corners (world px) and what it is. */
function everyOffice(look) {
  const r = new Renderer(new Notes());
  for (const [sizes, chats] of [[[6, 11], 0], [[2, 14, 1, 5, 3, 9, 4], 7], [[1], 3], [[4, 4], 2], [[9, 2, 1, 3], 8]]) {
    for (let width = 18; width <= 100; width += 2) {
      const L = plan(sizes, chats, width);
      r.setLayout(L);
      // A corner's mat, half a tile down, is two pixels narrower on each side than its tiles (office/corners.js, office/cornerart.js).
      const corners = L.corners.map((c) => ({ c, x: (c.x + (c.dx || 0)) * TILE + 2, y: (c.y + 0.5) * TILE, w: c.w * TILE - 4, h: (c.h - 0.5) * TILE + 4 }));
      look({ L, r, areas: L.zones.filter((z) => z.tier === 'teams'), mats: [...r.mats.values()], corners, at: `${sizes} ${width}` });
    }
  }
}

test('a mat for every area at every width: all its desks on it, a plant or a water cooler at the end of one beside it; clear of the next mat, of the corners and of the lounges', () => {
  let beside = 0;
  everyOffice(({ L, r, areas, mats, corners, at }) => {
    assert.deepEqual([...r.mats.keys()], areas.map((z) => z.key), at);
    const px = (b) => ({ x: b.x * TILE, y: b.y * TILE, w: b.w * TILE, h: b.h * TILE });
    const others = [...corners, ...L.lounges.map(px)];
    mats.forEach((m, i) => {
      for (const q of [...mats.slice(i + 1), ...others]) assert.ok(!over(m, q), `${at}: ${JSON.stringify([m, q])}`);
      assert.ok(m.x > TILE && m.x + m.w < (L.w - 1) * TILE, `${at}: inside the walls`);
      const own = L.furniture.filter((f) => f.teamId === areas[i].teamId);
      const desks = own.filter((f) => f.type === 'sharedDesk');
      assert.deepEqual([m.x, m.x + m.w], [Math.min(...desks.map((f) => f.x)) * TILE - 10, Math.max(...desks.map((f) => f.x + f.w)) * TILE + 10], `${at}: as much past them on both sides`);
      for (const f of own) {
        const on = f.x * TILE >= m.x && (f.x + f.w) * TILE <= m.x + m.w && f.y * TILE > m.y && (f.y + 1) * TILE < m.y + m.h;
        assert.equal(on, f.lounge !== 'pantry', `${at}: ${f.type}`);
        if (on) continue;
        beside++;
        assert.ok(![...mats, ...corners].some((q) => over(q, px(f))), `${at}: ${f.type} on the floor between the mats`);
      }
    });
  });
  assert.ok(beside > 100);
  const r = new Renderer(new Notes());
  r.setLayout(plan([6, 11], 2, 60, { style: 'rooms' }));
  assert.equal(r.mats.size, 0, 'rooms have carpets');
});

test('the edges are in line: every mat begins and ends where a column of desks does, the corners among them and over them as well', () => {
  const lined = new Set();
  everyOffice(({ L, areas, mats, corners, at }) => {
    const columns = [...new Set(L.furniture.filter((f) => f.type === 'sharedDesk' && !f.lounge).map((f) => f.x))];
    const left = new Set(columns.map((x) => x * TILE - 10));
    const right = new Set(columns.map((x) => (x + 6) * TILE + 10));
    for (const m of mats) assert.ok(left.has(m.x) && right.has(m.x + m.w), `${at}: ${JSON.stringify(m)}`);
    const top = Math.min(...areas.map((z) => z.y));
    // Only corners stand in some columns.
    const all = new Set([...columns, ...L.corners.filter((c) => c.y >= top).map((c) => c.x)]);
    for (const { c, ...m } of corners) {
      // With but a tile of floor between it and something on its left that does not move with it, it stays clear of that.
      const near = [...L.lounges, ...L.corners.filter((q) => !q.dx)].some((q) => q.x + q.w === c.x - 1 && q.y < c.y + c.h && c.y < q.y + q.h) || L.furniture.some((f) => f.type === 'buddyBench' && f.x + f.w === c.x - 1 && f.y >= c.y && f.y < c.y + c.h);
      assert.equal(c.dx, all.has(c.x) && !near ? -0.5 : undefined, `${at}: ${c.name}`);
      if (near) lined.add('near');
      if (c.dx) {
        assert.ok(m.x >= TILE + 14, `${at}: ${c.name} clear of the wall`);
        if (columns.includes(c.x)) {
          assert.ok(left.has(m.x) && right.has(m.x + m.w), `${at}: ${c.name}`);
          lined.add(c.y < top ? 'over' : 'among');
        }
      }
      // Side by side with an area of one row of desks it also ends where that does.
      for (const [i, z] of areas.entries()) if (z.y === c.y && mats[i].h < 6 * TILE) assert.equal(m.y + m.h, mats[i].y + mats[i].h, `${at}: ${c.name} beside ${z.key}`);
    }
  });
  assert.deepEqual([...lined].sort(), ['among', 'near', 'over']);
});

test('the names stand on the floor, under whoever walks there, each at the head of its own mat or above its carpet; the area\'s outline is the edge of its mat', () => {
  for (const [style, scale] of [['classic', 1], ['classic', 0.75], ['classic', 1.5], ['classic', 0.5], ['future', 1], ['future', 0.5], ['rooms', 1]]) {
    const { r, draw, areas, o } = office(style, { scale });
    const order = [];
    for (const name of ['drawAreaNames', 'drawActor']) {
      const real = r[name].bind(r);
      r[name] = (...args) => { order.push(name); return real(...args); };
    }
    draw();
    assert.ok(order[0] === 'drawAreaNames' && order.length > 5, 'before anybody');
    const own = r.areaNames.filter((n) => areas.some((z) => z.key === n.key));
    assert.equal(own.length, areas.length);
    areas.forEach((z, i) => {
      const n = own[i];
      const at = `${style} ${scale} ${n.full}`;
      const box = r.blockRect(z);
      const mat = r.mats.get(z.key);
      assert.equal(Boolean(mat), style !== 'rooms');
      assert.ok(n.x + 4 >= box.x && n.y + n.h / 2 < (z.y + 1) * TILE * scale, `${at}: at its head ${JSON.stringify([n, box])}`);
      if (style === 'future') assert.equal(n.y + n.h / 2, mat.y * scale, `${at}: on the line of its frame`);
      else assert.ok(n.y + 2 >= box.y - 1, `${at}: inside`);
      if (!mat) return;
      assert.deepEqual([box.x + 1, box.y + 1, box.w - 2, box.h - 2], [mat.x, mat.y, mat.w, mat.h].map((v) => v * scale), at);
      assert.equal(n.x + 4, (mat.x + 10) * scale, `${at}: over the first desk`);
      if (scale > 0.5) assert.ok(n.x + n.w - 4 <= (mat.x + mat.w) * scale, `${at}: on it`);
    });
    // The lounges have a name only in the rooms style.
    assert.equal(r.areaNames.length - own.length, style === 'rooms' ? r.layout.zones.filter((z) => z.kind === 'lounge').length : 0);
    assert.ok(o.actors.size);
  }
});

test('a name too long for its mat is cut and says all of it when pointed at; how many have no desk there stands on a plate behind it', () => {
  const model = buildModel(demoSnapshot(0, NOW), { now: NOW });
  const long = model.teams.find((t) => t.kind === 'project');
  long.title = 'a-project-with-a-name-longer-than-its-desk-is-wide';
  long.overflow = 3;
  const { r, draw, areas } = office('classic', { width: 20, model });
  const written = draw().map((w) => w[0]);
  const key = areas.find((z) => z.teamId === long.id).key;
  const n = r.areaNames.find((x) => x.key === key);
  assert.deepEqual([n.cut, n.full], [true, long.title]);
  const cut = written.find((w) => w.startsWith('a-project'));
  assert.ok(cut.endsWith('…') && written.includes('+3'), cut);
  const mat = r.mats.get(key);
  assert.ok(n.x + n.w - 4 <= mat.x + mat.w - 10);
  assert.equal(r.restRects.length, 1);
  const [plate] = r.restRects;
  assert.deepEqual([plate.key, plate.team], [key, long.id]);
  assert.ok(plate.x > n.x + 4 + cut.length * 6 && plate.x + plate.w <= n.x + n.w, 'behind the name, on the mat with it');
  assert.equal(r.labelAt(n.x + 5, n.y + 5), n);
  assert.ok(r.areaNames.filter((x) => x.key !== key).every((x) => !x.cut));
});

test('the plate can be pressed in every kind of area, at any size: nothing else is there, a finger may be a little beside it; it is lit when asked to be', () => {
  for (const [style, scale] of [['classic', 1], ['classic', 1.5], ['classic', 0.5], ['future', 1], ['future', 0.5], ['rooms', 1], ['rooms', 2]]) {
    const model = buildModel(demoSnapshot(0, NOW), { now: NOW });
    const kinds = ['companion', 'project', 'standalone', 'remote'];
    const some = kinds.map((kind) => model.teams.find((t) => t.kind === kind));
    some.forEach((t, i) => { t.overflow = i + 2; });
    const { r, draw, o, areas } = office(style, { model, scale, width: 40 });
    const ink = (id) => { const w = draw(id ? { rest: id } : {}).filter((x) => /^\+[2-5]$/.test(x[0])); return Object.fromEntries(w.map((x) => [x[0], x[3]])); };
    const at = `${style} ${scale}`;
    const plain = ink('');
    assert.deepEqual(Object.keys(plain).sort(), ['+2', '+3', '+4', '+5'], at);
    assert.deepEqual(r.restRects.map((p) => p.team).sort(), some.map((t) => t.id).sort(), at);
    some.forEach((t, i) => {
      const lit = ink(t.id);
      for (const [n, color] of Object.entries(lit)) assert.equal(color, n === `+${i + 2}` ? THEMES.light.statusInk.running : THEMES.light.label, `${at} ${t.kind} ${n}`);
      const p = r.restRects.find((x) => x.team === t.id);
      const [x, y] = [p.x + p.w / 2, p.y + p.h / 2];
      assert.equal(r.restAt(x, y), p);
      assert.equal(r.hitTest(x, y, o), null, `${at} ${t.kind}`);
      assert.deepEqual([r.restAt(p.x + p.w + 8, y), r.restAt(p.x + p.w + 8, y, 12)], [null, p], 'near it: only for a finger');
      assert.ok(p.x >= 0 && p.x + p.w <= r.layout.w * TILE * scale);
      if (areas.some((z) => z.teamId === t.id)) assert.equal(r.labelAt(x, y).key, p.key, 'part of what the name is pointed at by');
    });
    // Nothing to press in the group photo, and none where everybody has a desk.
    draw({ camera: true, arrange: null });
    assert.deepEqual(r.restRects, []);
    for (const t of some) t.overflow = 0;
    const plan = office(style, { model, scale, width: 40 });
    assert.ok(!plan.draw().some((x) => /^\+\d/.test(x[0])));
    assert.deepEqual(plan.r.restRects, []);
  }
});

test('a buddy\'s name in the open plan is not cut for the number: that is on the corner of its plate', () => {
  const model = buildModel(demoSnapshot(0, NOW), { now: NOW });
  const t = model.teams.find((x) => x.kind === 'companion');
  const plate = () => { const { r, draw } = office('classic', { model, width: 40 }); draw(); return [r.labelRects.find((l) => l.key === `companion:${t.companionId}` || l.full === t.title), r.restRects[0]]; };
  const [before] = plate();
  t.overflow = 4;
  const [after, number] = plate();
  assert.deepEqual(after, before);
  assert.ok(number.x < after.x + after.w && number.x + number.w > after.x + after.w && number.y < after.y, JSON.stringify([after, number]));
});

test('switched off, only the area that is pointed at has its name, and all of them while they are arranged; the buddies keep theirs', () => {
  const { r, draw, areas, model } = office();
  const all = (draw(), names(r));
  assert.ok(all.length > 4);
  const off = { areaNames: false };
  const written = draw(off).map((w) => w[0]);
  assert.deepEqual([names(r), written.filter((w) => all.includes(w))], [[], []]);
  assert.equal(r.labelRects.length, model.teams.filter((t) => t.kind === 'companion').length, 'nothing to point at but the buddies\' plates');
  const z = areas[1];
  const id = [...r.layout.desks].find(([, d]) => d.teamId === z.teamId)[0];
  draw({ ...off, hoverId: id, hoverDesk: true });
  assert.deepEqual(r.areaNames.map((n) => n.key), [z.key]);
  draw({ ...off, area: areas[2].teamId });
  assert.deepEqual(r.areaNames.map((n) => n.key), [areas[2].key], 'or its menu is open');
  draw({ ...off, arrange: { on: true, sel: null, drag: null, drop: null } });
  assert.deepEqual(names(r), all);
  draw({ areaNames: undefined });
  assert.deepEqual(names(r), all, 'on unless it is switched off');
});

test('looked at alone, the names of the other areas fade with them', () => {
  const { r, draw, areas, model } = office();
  const only = onlyThis({ kind: 'area', id: areas[0].teamId }, model, null, NOW);
  const ink = THEMES.light.areaInk;
  const written = draw({ only }).filter((w) => w[3] === ink);
  const called = written.filter((w) => w[0] !== '?');
  assert.equal(called.length, r.areaNames.length);
  assert.deepEqual(called.map((w) => w[4]), r.areaNames.map((n) => (n.key === areas[0].key ? 1 : 0.25)));
  assert.deepEqual(written.filter((w) => w[0] === '?').map((w) => w[4]), r.helpRects.map((h) => (h.key === areas[0].key ? 1 : 0.25)));
});

test('behind the names that do not say who sits there is a "?": for the team at work and the shared desks, on the name\'s own line, not in the group photo', () => {
  for (const [style, scale] of [['future', 1], ['future', 0.5], ['classic', 1]]) for (const width of [18, 30, 60]) {
    const { r, draw, areas } = office(style, { scale, width });
    assert.equal(draw().filter((w) => w[0] === '?').length, 2, `${style} ${scale} ${width}`);
    assert.deepEqual(r.helpRects.map((h) => areas.find((z) => z.key === h.key).kind).sort(), ['orca', 'standalone']);
    for (const h of r.helpRects) {
      const name = r.areaNames.find((n) => n.key === h.key);
      assert.ok(h.x > name.x && h.x + h.w <= name.x + name.w && h.y >= name.y && h.y + h.h <= name.y + name.h, 'a part of what the name is pointed at by');
      const z = areas.find((q) => q.key === h.key);
      assert.ok(h.x + h.w <= (z.x + z.w + (scale < 1 ? 1 : 0)) * TILE * scale, `${style} ${scale} ${width}: inside its area`);
      const [x, y] = [h.x + h.w / 2, h.y + h.h / 2];
      assert.deepEqual([r.helpAt(x, y), r.helpAt(h.x + h.w + 8, y), r.helpAt(h.x + h.w + 8, y, 12)], [h, null, h], 'near it: only for a finger');
    }
    draw({ camera: true });
    assert.deepEqual(r.helpRects, []);
  }
});

test('somebody with a marker in the first row has their tag on the mat: after the area\'s name, beside the marker or under the chair, never over the name', () => {
  const places = new Set();
  for (const width of [20, 28, 44, 60]) {
    const model = buildModel(demoSnapshot(0, NOW), { now: NOW });
    // Everybody at a project desk failed, so that each of them has a tag.
    for (const e of model.entities.values()) if (e.kind === 'task' && !e.quiet) Object.assign(e, { status: 'error', errorText: 'x' });
    for (const short of [false, true]) {
      if (short) for (const t of model.teams) if (t.kind === 'project') t.title = 'ab';
      const { r, draw, areas, o } = office('classic', { width, model });
      draw();
      for (const z of areas) {
        const name = r.areaNames.find((n) => n.key === z.key);
        const m = r.mats.get(z.key);
        for (const [id, d] of r.layout.desks) {
          const tag = r.tagRects.get(id);
          const a = o.actors.get(id);
          if (d.teamId !== z.teamId || !tag || !a || a.mode !== 'sitting' || !a.iconRect) continue;
          assert.ok(!over(tag, name), `${width}: over the name`);
          const c = a.screenX;
          const where = tag.y >= (d.seat.y + 1) * TILE ? 'under' : Math.abs(tag.x + tag.w / 2 - c) < 1 ? 'above' : tag.y > a.iconRect.y - 3 ? 'beside' : 'after';
          places.add(where);
          if (where === 'beside') assert.ok(tag.x >= m.x && tag.x + tag.w <= m.x + m.w && (tag.x >= a.iconRect.x + a.iconRect.w || tag.x + tag.w <= a.iconRect.x), 'on the mat, clear of the marker');
          if (where === 'after') assert.ok(tag.x < c && tag.x + tag.w > c && tag.x >= name.x + name.w, 'still over them');
        }
      }
    }
  }
  assert.deepEqual([...places].sort(), ['above', 'after', 'beside', 'under']);
});

test('the new layout: a name over an empty desk stays in the frame of its area, and a long one is cut short for another name at that desk', () => {
  let shorter = 0, seen = 0;
  for (const width of [18, 20, 46, 60]) {
    const { r, draw, layout } = office('future', { width, model: quietDemo() });
    const words = draw().map(([text]) => text);
    const rows = new Map();
    for (const [id, q] of r.quietTagRects) {
      const d = layout.desks.get(id);
      const m = r.mats.get(layout.zones.find((z) => z.teamId === d.teamId).key);
      assert.ok(q.x >= m.x && q.x + q.w <= m.x + m.w, `${width} ${id}: ${q.x} to ${q.x + q.w} in ${m.x} to ${m.x + m.w}`);
      const row = `${d.teamId} ${d.desk.y}`;
      rows.set(row, [...(rows.get(row) || []), { id, q }]);
      seen++;
    }
    for (const at of rows.values()) {
      for (const [i, p] of at.entries()) for (const q of at.slice(i + 1)) assert.ok(!over(p.q, q.q), `${width}: ${p.id} over ${q.id}`);
      if (at.length > 1) shorter++;
    }
    assert.ok(words.some((w) => w.endsWith('…')), `${width}`);
  }
  assert.ok(seen > 20 && shorter >= 4, `${seen} names, ${shorter} desks with two of them`);
});
