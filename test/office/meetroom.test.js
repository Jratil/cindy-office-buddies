// The meeting room beside the owner's office: in the floor plan (office/layout.js), drawn with its display (office/meetingview.js,
// office/render.js), in its card and its side panel (office/meetingpanel.js), and the places the lounge can have.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildLayout } from '../../src/office/layout.js';
import { MEET_W, MEET_W_BIG, ME_W, ME_H_OPEN } from '../../src/office/openplan.js';
import { glassColours } from '../../src/office/openart.js';
import { LOUNGE_CLASSIC_PLACES, loungeAtId } from '../../src/office/lounge.js';
import { Office, sameSeats, TILE, TICK_MS } from '../../src/office/behavior.js';
import { findPath, TILE_BLOCKED, TILE_GOAL_ONLY } from '../../src/office/path.js';
import { dropTarget, blockKey } from '../../src/office/arrange.js';
import { buildModel } from '../../src/office/model.js';
import { demoSnapshot } from '../../src/demo/demo.js';
import { makeT } from '../../src/shared/i18n.js';
import { THEMES, mixHex } from '../../src/office/palette.js';
import { Renderer } from '../../src/office/render.js';
import { meetDisplay } from '../../src/office/meetingview.js';
import { MEET_ID } from '../../src/office/meeting.js';
import { MeetingRoom, crewName } from '../../src/office/meetingpanel.js';
import { requirementView } from '../../src/requirements/requirements.js';
import { TestCanvas, drawOn } from './stage.js';

/** Keeps what is written, filled and outlined on it; letters are about as wide as real ones. */
class Recorder extends TestCanvas {
  constructor(...a) {
    super(...a);
    Object.assign(this, { texts: [], rects: [], paths: [], pictures: [] });
  }
  widthOf(text) {
    const px = Number(/([\d.]+)px/.exec(this.ctx?.font || '')?.[1] || 10);
    return [...String(text)].reduce((n, c) => n + (c > '\u2e80' ? px : px * 0.55), 0);
  }
  called(op, args, now) {
    if (op === 'fillText') this.texts.push({ text: args[0], x: args[1] - (now.textAlign === 'center' ? this.widthOf(args[0]) / 2 : 0), y: args[2], w: this.widthOf(args[0]), px: Number(/([\d.]+)px/.exec(now.font)[1]) });
    if (op === 'fillRect') this.rects.push({ x: args[0], y: args[1], w: args[2], h: args[3], c: now.fillStyle });
    if (op === 'moveTo') this.paths.push({ x: args[0], y: args[1] });
    if (op === 'drawImage' && args.length === 9) this.pictures.push({ x: args[5], y: args[6], w: args[7], h: args[8], a: now.globalAlpha });
  }
}
drawOn(Recorder);

const NOW = new Date(2026, 8, 15, 10, 0).getTime();
const model = buildModel(demoSnapshot(0, NOW), { now: NOW });
const plan = (width, extra = {}) => buildLayout(model.teams, width, new Map(), { style: 'classic', me: true, meet: true, corners: true, bowl: true, ...extra });
const apart = (p, q) => p.x + p.w <= q.x || q.x + q.w <= p.x || p.y + p.h <= q.y || q.y + q.h <= p.y;
const WIDTHS = Array.from({ length: 42 }, (_, i) => 18 + 2 * i);
/** The first width with the smaller room, and with the bigger one. */
const SMALL = WIDTHS.find((w) => plan(w).meet.w === MEET_W);
const BIG = WIDTHS.find((w) => plan(w).meet.w === MEET_W_BIG);

test('the room stands right beside the owner\'s office under the windows and has its wall for its own left one, at every width', () => {
  for (const width of WIDTHS) {
    const { me, meet, zones } = plan(width);
    assert.deepEqual([meet.x, meet.y, meet.h], [me.x + ME_W - 1, me.y, ME_H_OPEN], `width ${width}`);
    assert.ok(meet.w === MEET_W || meet.w === MEET_W_BIG, `width ${width}: ${meet.w} wide`);
    const zone = zones.find((z) => z.kind === 'meet');
    assert.deepEqual([zone.x, zone.w, zone.tier], [meet.x + 1, meet.w - 1, zones.find((z) => z.kind === 'me').tier], 'the wall between them is the owner\'s');
  }
  assert.ok(SMALL && BIG, 'both sizes are used');
});

test('every chair can be reached from the front door, past the table, the glass, the display and the other chairs; the floor behind the door is open', () => {
  for (const width of WIDTHS) {
    const L = plan(width);
    const { meet, grid } = L;
    const { table, door, seats } = meet;
    const at = `width ${width}`;
    assert.deepEqual(table, { x: meet.x + 2, y: meet.y + 2, w: meet.w - 5, h: 1 }, at);
    assert.deepEqual(door, { x: meet.x + meet.w - 3, y: meet.y + 4, w: 2 }, at);
    const behind = [0, 2, 4].filter((x) => x < table.w).map((x) => ({ x: table.x + x, y: table.y - 1, facing: 'down' }));
    const front = [behind[0], behind[behind.length - 1]].map((s) => ({ x: s.x, y: table.y + 1, facing: 'up' }));
    assert.deepEqual(seats, [...behind, ...front], `${at}: those that face you first`);
    for (const s of seats) {
      assert.equal(grid.get(s.x, s.y), TILE_GOAL_ONLY);
      const way = findPath(grid, L.entrance.x, L.entrance.y, s.x, s.y);
      assert.ok(way && way.some((p) => p.y === door.y && (p.x === door.x || p.x === door.x + 1)), `${at}: ${s.x},${s.y} through the door`);
    }
    // The way along the chairs, and in from the door past the display.
    for (let x = meet.x + 1; x < meet.x + meet.w - 2; x++) assert.ok(grid.isFree(x, meet.y), `${at}: ${x}`);
    for (let y = 0; y < meet.h; y++) assert.ok(grid.isFree(door.x, meet.y + y), `${at}: straight in from the door`);
    assert.ok(grid.isFree(door.x + 1, door.y) && grid.isFree(door.x + 1, door.y - 1), `${at}: open behind the door`);
    for (let y = 0; y < meet.h; y++) for (const x of [meet.x, meet.x + meet.w - 1]) assert.equal(grid.get(x, meet.y + y), TILE_BLOCKED, `${at}: glass`);
    for (let x = meet.x; x < meet.x + meet.w; x++) assert.equal(grid.get(x, door.y) === TILE_BLOCKED, x < door.x || x > door.x + 1, `${at}: the front`);
  }
  // Why the bigger table has no chair in the middle of the front: the two at its ends shut that place in.
  const L = plan(BIG);
  assert.equal(findPath(L.grid, L.entrance.x, L.entrance.y, L.meet.table.x + 2, L.meet.table.y + 1), null);
});

test('the lounge goes where the setting puts it, whatever the width; every place can be reached and nothing overlaps', () => {
  assert.deepEqual(LOUNGE_CLASSIC_PLACES.map(loungeAtId), LOUNGE_CLASSIC_PLACES);
  for (const odd of [null, 'side', 'top', 7]) assert.equal(loungeAtId(odd), null);
  for (const style of ['classic', 'rooms']) {
    for (const width of [18, 26, 30, 44, 72]) {
      const signatures = new Set();
      for (const loungeAt of LOUNGE_CLASSIC_PLACES) {
        const L = buildLayout(model.teams, width, new Map(), { style, loungeAt, me: true, meet: true, bowl: true });
        const at = `${style} ${width} ${loungeAt}`;
        signatures.add(L.signature);
        const desks = L.zones.filter((z) => z.tier === 'teams');
        const lounge = L.lounges[0];
        assert.ok(desks.every((z) => (loungeAt === 'bottom' ? z.y < lounge.y : z.y > lounge.y)), at);
        assert.equal(Boolean(L.meet), style === 'classic', `${at}: only the open plan has the room`);
        const places = [...(L.meet ? L.meet.seats : []), ...L.restSpots, ...[...L.desks.values()].map((d) => d.seat)];
        for (const p of places) assert.ok(findPath(L.grid, L.entrance.x, L.entrance.y, p.x, p.y), `${at}: ${p.x},${p.y}`);
        L.zones.forEach((p, i) => L.zones.slice(i + 1).forEach((q) => assert.ok(apart(p, q), `${at}: ${p.kind} over ${q.kind}`)));
        assert.equal(L.lounges.length ? Boolean(L.catHome) : true, true, at);
      }
      assert.equal(signatures.size, 2, `${style} ${width}`);
    }
  }
});

test('the same office only stretched keeps the room; moved, it is another office', () => {
  const L = plan(44);
  assert.ok(sameSeats(L, plan(44, { minHeight: L.h + 9 })));
  const other = plan(44);
  other.meet = { ...other.meet, x: other.meet.x + 2 };
  assert.ok(!sameSeats(L, other));
  assert.ok(!sameSeats(L, { ...plan(44), meet: null }));
});

/** The page's side of the room, on the demo; everybody in their place. */
function page({ lang = 'zh-CN', width = 44, reduced = false } = {}) {
  const office = new Office(plan(width), { now: NOW, seed: 7 });
  office.reduced = reduced;
  const app = {
    office, model, t: makeT(lang), reqView: requirementView([], model.entities, null), bubbles: new Map(), heard: [],
    _l: () => (lang === 'en' ? 'en' : 'zh'),
    _esc: (s) => String(s).replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`),
    _nameOf: (e) => (e.kind === 'companion' ? e.name : e.title || '?'),
    _bubble: (e, text, kind, ms, now) => {
      app.heard.push([e.id, text, kind]);
      app.bubbles.set(e.id, { text, kind, until: now + ms });
    },
  };
  const r = new MeetingRoom(app);
  office.sync(model.entities, NOW, model.teams);
  let now = NOW;
  const step = (ms) => {
    for (const end = now + ms; now < end;) {
      now += TICK_MS;
      office.tick(now);
      r.tick(now);
      for (const [id, b] of app.bubbles) if (b.until < now) app.bubbles.delete(id);
    }
  };
  step(7000);
  return { app, r, step, at: () => now };
}

/** That office as it is now, drawn. */
function drawn(p, { scale = 1, dpr = 1, theme = THEMES.light, meeting = p.r.shown(), ...extra } = {}) {
  const canvas = new Recorder();
  const r = new Renderer(canvas);
  r.setTheme(theme);
  r.setLayout(p.app.office.layout);
  r.resize(p.app.office.layout, scale, dpr);
  const state = { reduced: false, office: p.app.office, model, tick: 8, now: p.at(), bubbles: p.app.bubbles, hoverId: null, selectedId: null, t: p.app.t, lang: p.app._l(), helpers: null, meeting, ...extra };
  r.draw(state);
  return { r, canvas };
}

/** The display of room `m` as it is drawn (world px), and its light side: from there on it is thrown on the room. */
function displayOf(m, theme = THEMES.light) {
  const { buf, ox, oy } = meetDisplay(theme);
  return { x: m.display.x * TILE + ox, y: m.display.y * TILE + oy, w: buf.w, h: buf.h };
}

/** Everybody who sits in the room. */
const inChairs = (p) => [...p.app.office.actors.values()].filter((a) => a.mode === 'sitting' && a.target.kind === 'meet');

/** A meeting of the biggest crew there is (`kind`: of that kind), everybody in their chair and the first one speaking. */
function meeting({ kind = null, ...opts } = {}) {
  const p = page({ reduced: true, ...opts });
  const many = (c) => p.app.office.meetings.wouldCome(c).length;
  const crew = p.r.crews().filter((c) => !kind || c.kind === kind).sort((a, b) => many(b) - many(a))[0];
  assert.ok(p.r.call(crew.id, p.at()));
  p.step(3 * TICK_MS);
  assert.equal(p.r.current.phase, 'talk');
  return { ...p, crew };
}

test('a project cannot be moved into the room: it is out of the way as the owner\'s office is, neither the lounge\'s nor veiled with it', () => {
  const area = model.teams.find((t) => t.kind === 'project');
  for (const width of [22, 44]) {
    const L = plan(width);
    const over = (room) => dropTarget(L.zones, room.x + 3, room.y + 2, blockKey(area));
    assert.deepEqual(over(L.meet), over(L.me), `width ${width}`);
    assert.notEqual(over(L.meet)?.tier, 'lounge', `width ${width}`);
  }
  const p = page();
  const { canvas } = drawn(p, { arrange: { on: true, sel: null, drop: null, drag: { key: blockKey(area), moved: true, x: 9, y: 9 } } });
  const veiled = (kind) => p.app.office.layout.zones.filter((z) => z.kind === kind).some((z) => canvas.paths.some((q) => q.x === z.x * TILE - 3 + 8 && q.y === z.y * TILE - 29));
  assert.ok(veiled('lounge'));
  assert.ok(!veiled('meet') && !veiled('me'));
});

test('drawn: the wall between the two rooms is there once, and their fronts meet at one post', () => {
  for (const width of [SMALL, BIG]) {
    const { r, canvas } = drawn(page({ width }));
    const { meet, me } = r.layout;
    const { glass } = glassColours(r.theme);
    assert.equal(r.bg.rects.filter((q) => q.c === glass && q.x === meet.x * TILE + 10 && q.w === 4).length, 1, 'one pane between them');
    assert.equal(r.bg.rects.filter((q) => q.c === glass && q.w === 4).length, 3, 'three walls of glass for two rooms');
    const panes = canvas.rects.filter((q) => q.c === glass && q.y === me.door.y * TILE - 6).sort((a, b) => a.x - b.x);
    assert.equal(panes.length, 4);
    panes.slice(1).forEach((q, i) => assert.ok(q.x >= panes[i].x + panes[i].w - 2, 'no glass over glass but behind a post'));
  }
});

test('drawn: the sign says what the room is, or who is in it, on the glass left of the door; the owner\'s stays right of theirs', () => {
  const busy = meeting();
  const long = { title: 'A requirement with a very long name', colour: 'teal', lead: null, people: [], said: null };
  const name = crewName(busy.crew, busy.app.t);
  for (const { r } of [drawn(busy, { meeting: null }), drawn(busy), drawn(busy, { meeting: long })]) {
    const { me, meet } = r.layout;
    const [mine, sign] = r.plaques;
    assert.equal(mine.name, '我的办公室');
    assert.ok(mine.x >= (me.door.x + 2) * TILE && mine.x + mine.w <= (me.x + me.w) * TILE - 9);
    assert.ok(sign.x > meet.x * TILE + 15 && sign.x + sign.w < meet.door.x * TILE, sign.name);
  }
  const free = drawn(busy, { meeting: null }).r;
  const { table } = free.layout.meet;
  assert.equal(free.plaques[1].name, '会议室');
  assert.ok(Math.abs(free.plaques[1].tx - (table.x + table.w / 2) * TILE) <= 1, 'under the middle of the table');
  assert.equal(drawn(busy).r.plaques[1].name, name);
  assert.equal(drawn(busy, { camera: true }).r.plaques[1].name, '会议室', 'the group photo does not say who meets');
});

test('a click on the room is a click on the room, on its display too; over it is the window, and the owner\'s office is not it', () => {
  const p = page();
  const { r } = drawn(p, { selectedId: MEET_ID });
  const { me, meet } = r.layout;
  const s = displayOf(meet);
  const hit = (x, y) => r.hitTest(x, y, p.app.office);
  const room = { id: MEET_ID, meet: true };
  assert.deepEqual(hit((meet.x + meet.w - 3) * TILE, (meet.y + 2.5) * TILE), room, 'its floor');
  assert.deepEqual(hit(s.x + 4, s.y + 4), room);
  assert.deepEqual(hit(s.x + s.w - 4, s.y + s.h - 4), room);
  assert.notEqual(hit((meet.x + meet.w / 2) * TILE, meet.y * TILE - 20)?.id, MEET_ID, 'the window');
  assert.notEqual(hit((me.x + me.w - 2) * TILE, (me.y + 3) * TILE)?.id, MEET_ID);
  // Selected or pointed at, it is marked all round.
  const marks = [];
  r.brackets = (...a) => marks.push(a);
  for (const key of ['selectedId', 'hoverId']) r.draw({ ...r.lastState, selectedId: null, [key]: MEET_ID });
  assert.equal(marks.length, 2);
  for (const [x0, y0, x1, y1] of marks) assert.ok(x0 > meet.x * TILE && y0 > meet.y * TILE - 9 && y0 < s.y && x1 > s.x + s.w && y1 > meet.door.y * TILE + 12 && y1 < (meet.door.y + 1) * TILE);
  const box = r.meetBox();
  assert.ok(box.x > (meet.x + 0.5) * TILE && box.x + box.w >= s.x + s.w && box.y <= s.y && box.y + box.h >= (meet.door.y + 0.5) * TILE, 'its card keeps clear of all of it');
});

test('the display stands at the head of the table against the glass, beside the way in: seen from the side, over neither the tree behind it nor the front', () => {
  for (const width of WIDTHS) {
    const { meet, furniture, grid } = plan(width);
    const { display: d, table } = meet;
    const at = `width ${width}`;
    assert.deepEqual(d, { x: meet.x + meet.w - 2, y: table.y - 1, w: 1, h: 2 }, at);
    assert.ok(d.x > table.x + table.w, `${at}: a way past it`);
    assert.equal(furniture.filter((f) => f.type === 'meetDisplay').length, 1, at);
    for (const y of [d.y, d.y + 1]) assert.equal(grid.get(d.x, y), TILE_BLOCKED, at);
  }
  for (const theme of [THEMES.light, THEMES.dark]) {
    for (const width of [SMALL, BIG]) {
      const p = page({ width });
      const { meet } = p.app.office.layout;
      const s = displayOf(meet, theme);
      const { r, canvas } = drawn(p, { theme });
      assert.equal(canvas.pictures.filter((q) => q.x === s.x && q.y === s.y && q.w === s.w && q.h === s.h).length, 1, 'once');
      assert.ok(s.y >= (meet.y + 1) * TILE + 3, 'the tree by the windows is in sight, with some floor between them');
      assert.equal(r.bg.rects.filter((q) => q.c === r.theme.groundShadow && q.x > s.x && q.x + q.w < s.x + s.w && q.y < s.y + s.h && q.y + q.h > s.y + s.h).length, 1, 'its shadow is under its foot');
      assert.ok(s.x >= (meet.door.x + 1) * TILE + 6, 'clear of who comes in beside it');
      assert.ok(s.x + s.w <= (meet.x + meet.w - 1) * TILE + 9, 'on this side of the glass');
      assert.ok(s.y + s.h <= meet.door.y * TILE - 8, 'behind the front');
    }
    // The display itself, over the shelf, is a thin upright line with its post beside it.
    const { buf } = meetDisplay(theme);
    const row = (y) => Array.from({ length: buf.w }, (_, x) => buf.alpha(x, y) > 0);
    assert.ok(row(20).filter(Boolean).length <= 12 && buf.h > 2 * row(20).filter(Boolean).length, 'no picture to see');
  }
});

test('all there is of the picture is its light, from the display to the table: a quiet blue, in the crew\'s colour while they meet; nothing is written in the room', () => {
  const lightOf = (p, extra) => {
    const { r, canvas } = drawn(p, extra);
    const { meet } = r.layout;
    const s = displayOf(meet);
    const [lit] = canvas.rects.filter((q) => q.w === 1 && q.h > 20 && q.x > s.x && q.x < s.x + 6 && q.y > s.y);
    const beam = canvas.pictures.find((q) => q.x < s.x && q.x + q.w > s.x && q.x + q.w <= lit.x && q.y < lit.y && q.y + q.h > lit.y + lit.h);
    assert.ok(beam, 'in front of it, higher and lower than it');
    assert.ok(beam.x < (meet.table.x + meet.table.w) * TILE + 12 && beam.x > (meet.table.x + meet.table.w - 1) * TILE, 'as far as the end of the table');
    const floor = canvas.texts.filter((q) => q.x > meet.x * TILE + 15 && q.x < (meet.x + meet.w) * TILE && q.y > meet.y * TILE && q.y < meet.door.y * TILE - 9);
    assert.deepEqual(floor, []);
    return lit.c;
  };
  for (const width of [SMALL, BIG]) {
    const quiet = lightOf(page({ width }));
    const p = meeting({ width });
    const { r } = drawn(p);
    assert.equal(quiet, '#6aa6ff');
    assert.equal(lightOf(p), mixHex(r.meetColour(p.r.shown()), '#ffffff', 0.25));
    assert.notEqual(lightOf(p), quiet);
    assert.equal(lightOf(p, { camera: true }), quiet, 'the group photo does not say who meets');
  }
});

test('during a meeting the light moves with what is shown; with reduced motion, or nobody there, it stays as it is', () => {
  const strengths = (p, reduced) => new Set([0, 8, 16, 24, 32].map((tick) => {
    const { r, canvas } = drawn(p, { tick, reduced });
    const s = displayOf(r.layout.meet);
    const at = canvas.pictures.findIndex((q) => q.w === 46 && q.x < s.x && q.x + q.w > s.x);
    assert.equal(canvas.pictures[at + 1].a, 1, 'what is drawn next is at full strength');
    return canvas.pictures[at].a;
  }));
  const on = strengths(meeting(), false);
  assert.ok(on.size > 2 && Math.min(...on) > 0.5);
  assert.deepEqual([...strengths(meeting(), true)], [1]);
  assert.deepEqual([...strengths(page(), false)], [1]);
});

test('what is said in a meeting is in a bubble over the heads of those behind the table: over no face, no mark, hats on, and not over the owner\'s office', () => {
  for (const [width, scale, dpr] of [[SMALL, 1, 1], [BIG, 1, 1], [60, 1, 1], [SMALL, 0.5, 2], [BIG, 0.5, 2], [60, 0.5, 2]]) {
    const at = `width ${width} at ${scale}`;
    const p = meeting({ width });
    const sides = new Set();
    while (p.r.current?.speaker) {
      const { speaker } = p.r.current;
      const seated = inChairs(p);
      const was = seated.map((a) => a.entity);
      for (const a of seated) a.entity = { ...a.entity, status: 'running', phase: 'thinking' };
      const { r, canvas } = drawn(p, { scale, dpr, xmas: true });
      const room = r.meetRect(r.layout.meet);
      sides.add(p.app.office.actors.get(speaker).facing);
      assert.deepEqual([...r.bubbleRects.keys()].filter((id) => seated.some((a) => a.id === id)), [speaker], at);
      const b = r.bubbleRects.get(speaker);
      const words = canvas.texts.filter((q) => q.x >= b.x && q.x < b.x + b.w && q.y > b.y && q.y < b.y + b.h).map((q) => q.text).join('').replace(/\s+/g, '');
      assert.ok(words.endsWith('…') ? p.r.shown().said.replace(/\s+/g, '').startsWith(words.slice(0, -1)) : words === p.r.shown().said.replace(/\s+/g, ''), `${at}: ${words}`);
      const tail = scale < 1 ? 0 : 5; // drawn small there is just room for the words over the marks: the tail reaches the speaker's own
      for (const a of seated.filter((q) => q.target.facing === 'down')) assert.ok(a.iconRect && b.y + b.h + tail <= a.iconRect.y * scale, `${at}: over the mark of ${a.id}`);
      assert.ok(b.y + b.h + 24 > room.y * scale, `${at}: no higher than it has to be`);
      for (const h of r.hits) assert.ok(apart(b, { x: h.x * scale, y: h.y * scale, w: h.w * scale, h: h.h * scale }), `${at}: over ${h.id}`);
      if (b.w <= room.w * scale) assert.ok(b.x >= Math.floor(room.x * scale) && b.x + b.w <= Math.ceil((room.x + room.w) * scale), `${at}: over the room`);
      assert.ok(b.x >= 0 && b.x + b.w <= r.layout.w * TILE * scale && apart(b, r.meBox()), at);
      const wide = r.layout.w * TILE * scale;
      const aside = drawn(p, { scale, dpr, xmas: true, handle: { x: b.x - 20, y: b.y, w: 30, h: b.h } }).r.bubbleRects.get(speaker);
      assert.deepEqual([aside.x, aside.y], [Math.max(4, Math.min(wide - b.w - 4, Math.ceil(b.x + 14))), b.y], `${at}: right of the handle`);
      seated.forEach((a, i) => (a.entity = was[i]));
      while (p.r.current?.speaker === speaker) p.step(TICK_MS);
    }
    assert.deepEqual([...sides].sort(), ['down', 'up'], `${at}: whoever speaks, on either side of the table`);
  }
});

test('the bubble goes with the turn: once somebody else speaks, or nobody does, it is gone', () => {
  const p = meeting();
  let turns = 0;
  let turn = '';
  while (p.r.current) {
    const { speaker } = p.r.current;
    const words = [...p.app.bubbles.values()].filter((b) => b.kind === 'say').map((b) => b.text);
    assert.deepEqual(words, speaker ? [p.r.shown().said] : []);
    if (speaker !== turn) {
      turns++;
      assert.deepEqual([...drawn(p).r.bubbleRects.keys()], speaker ? [speaker] : []);
    }
    turn = speaker;
    p.step(TICK_MS);
  }
  assert.ok(turns > 3);
  // That somebody's work is done is not said in the middle of a meeting, what asks for the owner is.
  const q = meeting();
  while (q.r.current.phase !== 'close') q.step(TICK_MS);
  const { id } = inChairs(q).find((a) => a.target.facing === 'down');
  for (const [kind, shown] of [['done', false], ['awaiting', true]]) {
    q.app.bubbles.set(id, { text: '做完了', kind, until: q.at() + 5000 });
    assert.equal(drawn(q).r.bubbleRects.has(id), shown, kind);
  }
});

test('the group photo never says what anybody says nor what a crew is called', () => {
  const p = meeting({ kind: 'sent' });
  const said = p.r.shown().said.slice(-8);
  const tells = (canvas) => canvas.texts.some((q) => q.text.includes(said) || q.text === crewName(p.crew, p.app.t));
  assert.ok(tells(drawn(p).canvas), 'the office itself does');
  assert.ok(!tells(drawn(p, { camera: true, bubbles: new Map() }).canvas));
});

test('those who sit in a meeting have no name tags; whoever is pointed at has one, over nobody\'s face, and what is said goes over that', () => {
  const p = meeting({ width: BIG });
  const seated = inChairs(p);
  const was = seated.map((a) => a.entity);
  for (const a of seated) a.entity = { ...a.entity, status: 'done', unread: true, lastActivityAt: p.at() };
  const all = drawn(p).r;
  for (const a of seated) assert.ok(!all.tagRects.has(a.id), a.id);
  for (const a of seated.filter((q) => q.target.facing === 'down')) {
    const { r } = drawn(p, { hoverId: a.id });
    const tag = r.tagRects.get(a.id);
    assert.ok(tag && Math.abs(tag.x + tag.w / 2 - a.screenX) < 1 && tag.y + tag.h < a.headY, 'right above them');
    assert.ok(apart(tag, r.bubbleRects.get(p.r.current.speaker)), 'both can be read');
  }
  seated.forEach((a, i) => (a.entity = was[i]));
});

test('the panel lists who could meet, each with a button, or why not; called, each says a line, and the last meeting can be copied', () => {
  const { app, r, step, at } = page();
  const crews = r.crews();
  assert.ok(crews.length >= 2);
  const html = () => r.rows(at()).map(([k, v]) => `${k}\n${v}`).join('\n');
  const buttons = () => [...html().matchAll(/data-meet="([^"]+)"/g)].map((m) => m[1]);
  for (const c of crews) assert.equal(buttons().includes(c.id), app.office.meetings.wouldCome(c).length >= 2, c.id);
  assert.ok(!html().includes('上一场'), 'none yet');
  assert.equal(r.say(), app.t('meet_say_free'));
  const crew = crews.find((c) => c.kind === 'sent' && buttons().includes(c.id));
  assert.equal(crewName(crew, app.t), `${crew.title}小队`);
  assert.equal(r.call('nobody', at()), false);
  assert.equal(r.call(crew.id, at()), true);
  assert.ok(!buttons().includes(crew.id), 'the one that meets has no button');
  assert.match(r.say(), /正往会议室走/);
  assert.equal(r.shown().said, null);
  const coming = [...app.office.meetings.current.chairs.keys()];
  while (r.current && r.current.phase === 'gather') step(TICK_MS);
  assert.match(r.say(), /轮到/);
  assert.equal(r.current.speaker, coming[0]);
  assert.equal(r.shown(), r.shown(), 'made once');
  const first = app.model.entities.get(coming[0]);
  assert.ok(r.shown().said.startsWith(`${app._nameOf(first)}：`), 'whose words they are');
  while (r.current) step(TICK_MS);
  assert.deepEqual(app.heard.map(([id]) => id), coming, 'one line each');
  assert.ok(html().includes('上一场') && html().includes('data-meet-copy'));
  const notes = r.notes().split('\n');
  assert.equal(notes.length, coming.length + 1);
  assert.equal(notes[0], crewName(crew, app.t));
  assert.ok(notes[1].startsWith(`- ${app._nameOf(first)}：`));
  step(3000);
  assert.equal(r.last.lines.length, coming.length, 'kept');
});

test('the words of the room in English; names are written as text, never as markup', () => {
  const { app, r, at } = page({ lang: 'en' });
  assert.match(r.cardHtml(), /Meeting room/);
  const crew = r.crews()[0];
  const e = app.model.entities.get(crew.members[0]);
  const was = { title: e.title, name: e.name };
  Object.assign(e, { title: '<b>x</b>', name: '<b>x</b>' });
  r.call(crew.id, at());
  const html = r.rows(at()).map(([, v]) => v).join('');
  Object.assign(e, was);
  assert.ok(!html.includes('<b>x</b>'));
});
