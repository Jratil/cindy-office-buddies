// What people do in the lounge, the office cat, and Christmas, which only shows in December with the switch on.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Office, TILE, TICK_MS } from '../../src/office/behavior.js';
import { buildLayout } from '../../src/office/layout.js';
import { buildModel } from '../../src/office/model.js';
import { demoSnapshot } from '../../src/demo/demo.js';
import { iconFor } from '../../src/office/render.js';
import { paintLeisureIcon, paintStatusIcon, paintPhaseIcon, paintCharacter, paintCat, greyLook } from '../../src/office/sprites.js';
import { THEMES, lookFor, SKINS, FEMALE_STYLES, HAIR_CLIP } from '../../src/office/palette.js';
import { xmasOn, isXmasDays } from '../../src/shared/util.js';

// What people do on a break. (There is one more icon, 'smile': the face now and then over a cup of milk tea.)
const LEISURE = ['coffee', 'tea', 'fire', 'books', 'arcade', 'music', 'fish', 'snack', 'chat', 'daydream', 'cat', 'foosball', 'chess', 'nap', 'guitar', 'milktea'];

const NOW = 1_800_000_000_000;

function setup(width = 60) {
  const model = buildModel(demoSnapshot(0, NOW), { now: NOW });
  const layout = buildLayout(model.teams, width, new Map());
  const office = new Office(layout, { now: NOW, seed: 7 });
  office.sync(model.entities, NOW);
  return { model, layout, office };
}

const run = (office, from, ticks) => {
  let now = from;
  for (let i = 0; i < ticks; i++) {
    now += TICK_MS;
    office.tick(now);
  }
  return now;
};

const pixels = (buf) => {
  let n = 0;
  for (let i = 3; i < buf.data.length; i += 4) if (buf.data[i]) n++;
  return n;
};
const hasColor = (buf, hex) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  for (let i = 0; i < buf.data.length; i += 4) if (buf.data[i + 3] && buf.data[i] === r && buf.data[i + 1] === g && buf.data[i + 2] === b) return true;
  return false;
};

// ── What people are doing in the lounge ───────────────────────────────────────────────────

test('head icons: "?" and "!" always win, then unread work, then work at a desk, then what someone does on a break', () => {
  const at = (status, extra = {}) => ({ entity: { status, ...extra }, mode: 'activity', activity: 'coffee' });
  assert.deepEqual(iconFor(at('awaiting'), NOW), { kind: 'awaiting' });
  assert.deepEqual(iconFor(at('error'), NOW), { kind: 'error' });
  assert.deepEqual(iconFor(at('done', { unread: true }), NOW), { kind: 'done' });
  // Read and finished a moment ago: on a break now, so the break shows.
  assert.deepEqual(iconFor(at('done', { lastActivityAt: NOW - 60000 }), NOW), { kind: 'leisure', phase: 'coffee' });
  assert.deepEqual(iconFor(at('idle'), NOW), { kind: 'leisure', phase: 'coffee' });
  assert.deepEqual(iconFor({ entity: { status: 'running', phase: 'thinking' }, mode: 'sitting' }, NOW), { kind: 'phase', phase: 'thinking' });
  assert.deepEqual(iconFor({ entity: { status: 'offline' }, mode: 'sitting' }, NOW), { kind: 'offline' });
  // Walking: no icon at all (it would jitter along with them).
  assert.equal(iconFor({ entity: { status: 'idle' }, mode: 'walking', activity: 'coffee' }, NOW), null);
  // Recently finished, standing about without an activity: the check still shows for half an hour.
  assert.deepEqual(iconFor({ entity: { status: 'done', lastActivityAt: NOW - 60000 }, mode: 'standing' }, NOW), { kind: 'done' });
  assert.equal(iconFor({ entity: { status: 'done', lastActivityAt: NOW - 3600000 }, mode: 'standing' }, NOW), null);
});

test('every lounge activity has its own 16 px icon (18 with its halo) in both themes, unlike the status and work icons', () => {
  for (const name of ['light', 'dark']) {
    const th = THEMES[name];
    const seen = new Map();
    const others = [paintStatusIcon('awaiting', th), paintStatusIcon('error', th), paintStatusIcon('done', th), paintPhaseIcon('thinking', th), paintPhaseIcon('replying', th)].map((b) => Buffer.from(b.data).toString('base64'));
    for (const a of LEISURE) {
      const b = paintLeisureIcon(a, th);
      assert.equal(b.w, 18, `${name} ${a}`);
      assert.equal(b.h, 18, `${name} ${a}`);
      assert.ok(pixels(b) > 50, `${name} ${a} is drawn`);
      const key = Buffer.from(b.data).toString('base64');
      assert.ok(!seen.has(key), `${name} ${a} looks the same as ${seen.get(key)}`);
      assert.ok(!others.includes(key), `${name} ${a} looks like a status icon`);
      seen.set(key, a);
    }
  }
});

test('people in the lounge are doing something from the spot they took, and sofa sitters sit', () => {
  const { office, layout } = setup(60);
  const now = run(office, NOW, 40);
  const resting = [...office.actors.values()].filter((a) => a.mode === 'activity');
  assert.ok(resting.length >= 3);
  for (const a of resting) {
    assert.ok(LEISURE.includes(a.activity), `${a.id}: ${a.activity}`);
    if (a.target && a.target.spotId) {
      const spot = layout.restSpots.find((s) => s.id === a.target.spotId);
      assert.equal(a.activity, spot.activity, 'the activity matches the spot (coffee at the coffee bar, …)');
      assert.equal(Boolean(a.target.sit), Boolean(spot.sit), 'sofa seats are sat on');
    }
  }
  assert.ok(now > NOW);
});

// ── The office cat ────────────────────────────────────────────────────────────────────────

test('the cat lives in the main lounge and is never one of the people (not counted, not announced)', () => {
  const { office, layout, model } = setup(60);
  assert.ok(office.cat, 'there is a cat');
  assert.ok(!office.actors.has('cat'));
  assert.equal(office.actors.size, [...model.entities.values()].filter((e) => !e.quiet).length > 0 ? office.actors.size : 0);
  for (const a of office.actors.values()) assert.ok(a.entity && a.entity.id, 'every actor is a model entity');
  const z = office.cat.zone;
  assert.ok(z && (z.theme === 'main' || z.theme === 'mixed'));
  assert.deepEqual(office.cat.home, layout.catHome);
  assert.equal(office.cat.mode, 'sleep', 'starts asleep in its bed');
});

test('the cat wanders, naps and rubs against people, but never leaves its lounge', () => {
  const { office, layout } = setup(60);
  const z = office.cat.zone;
  const modes = new Set();
  let now = NOW;
  for (let i = 0; i < 6000; i++) {
    now += TICK_MS;
    office.tick(now);
    const c = office.cat;
    modes.add(c.mode);
    const tx = Math.floor(c.x / TILE);
    const ty = Math.floor(c.y / TILE);
    assert.ok(tx >= z.x && tx < z.x + z.w && ty >= z.y && ty < z.y + z.h, `the cat left its lounge at ${tx},${ty}`);
    assert.notEqual(layout.grid.get(tx, ty), 1, 'never inside furniture or walls');
  }
  assert.ok(modes.has('walk') && modes.has('sleep'), [...modes].join(','));
  assert.ok(modes.has('sit') || modes.has('rub'), [...modes].join(','));
});

test('someone at the cat spot gets the cat: it comes back to its bed and is petted', () => {
  const { office, layout } = setup(60);
  const spot = layout.restSpots.find((s) => s.activity === 'cat');
  assert.ok(spot, 'the main lounge has a spot by the cat bed');
  let now = run(office, NOW, 400); // let the cat wander off first
  const a = [...office.actors.values()].find((x) => x.mode === 'activity');
  office._release(a);
  office.spotOwner.set(spot.id, a.id);
  a.spot = spot.id;
  a.target = { kind: 'rest', x: spot.x, y: spot.y, facing: spot.facing, activity: 'cat', spotId: spot.id };
  a.x = spot.x * TILE + TILE / 2;
  a.y = spot.y * TILE + TILE / 2;
  office._arrive(a);
  a.activityUntil = now + 10 * 60000;
  let petted = false;
  for (let i = 0; i < 2400 && !petted; i++) {
    now += TICK_MS;
    office.tick(now);
    petted = office.cat.mode === 'petted';
  }
  assert.ok(petted, 'the cat is being petted');
  assert.equal(office.cat.where, 'bed');
});

test('clicking the cat: a meow, and it stops for a moment', () => {
  const { office } = setup(60);
  office.catMeow(NOW + 1000);
  assert.ok(office.cat.meowUntil > NOW + 1000);
  const noCat = new Office({ ...buildLayout([], 40, new Map()), catHome: null }, { now: NOW });
  assert.equal(noCat.cat, null);
  noCat.catMeow(NOW);
});

test('with reduced motion the cat just sleeps in its bed', () => {
  const { office } = setup(60);
  office.reduced = true;
  run(office, NOW, 800);
  assert.equal(office.cat.mode, 'sleep');
  assert.equal(office.cat.where, 'bed');
  assert.equal(Math.floor(office.cat.x / TILE), office.cat.home.x);
  assert.equal(Math.floor(office.cat.y / TILE), office.cat.home.y);
});

test('the cat sprite: walking, sitting and asleep, both ways, with a red scarf in December', () => {
  for (const name of ['light', 'dark']) {
    const th = THEMES[name];
    for (const pose of ['walk', 'sit', 'sleep']) {
      for (const facing of ['left', 'right']) {
        const plain = paintCat(pose, facing, 0, th);
        const festive = paintCat(pose, facing, 0, th, { scarf: true });
        assert.ok(pixels(plain) > 60, `${name} ${pose} ${facing}`);
        assert.ok(!hasColor(plain, '#a3242c'), 'no scarf outside December');
        assert.ok(hasColor(festive, '#a3242c'), `${name} ${pose} ${facing}: red scarf`);
      }
    }
  }
});

// ── Christmas ─────────────────────────────────────────────────────────────────────────────

test('Christmas shows from 1 December, is down three days after Christmas Day, back the next December, and only with the switch on', () => {
  const days = [
    [new Date(2026, 10, 30, 23, 59, 59), false],
    [new Date(2026, 11, 1, 0, 0, 0), true],
    [new Date(2026, 11, 25, 12), true],
    [new Date(2026, 11, 27, 23, 59, 59), true],
    [new Date(2026, 11, 28, 0, 0, 0), false],
    [new Date(2026, 11, 31, 20), false],
    [new Date(2027, 0, 1), false],
    [new Date(2027, 5, 25), false],
    [new Date(2027, 11, 1), true],
    [new Date(2027, 11, 28), false],
  ];
  for (const [d, want] of days) assert.deepEqual([isXmasDays(d), xmasOn(true, d), xmasOn(false, d)], [want, want, false], d.toString());
});

test('people: fair or light-yellow skin only; men and women; women wear a hair clip, also under the hat', () => {
  const th = THEMES.light;
  const skins = new Set();
  const clips = new Set();
  for (let s = 1; s <= 400; s++) {
    for (const kind of ['task', 'session', 'worker']) {
      const look = lookFor(s * 7919, kind);
      skins.add(look.skin);
      clips.add(look.clip);
      assert.equal(look.clip, FEMALE_STYLES.includes(look.style) ? HAIR_CLIP : null);
    }
  }
  assert.deepEqual([...skins].sort(), [...SKINS].sort(), 'only the four light skin tones, all of them in use');
  assert.equal(clips.size, 2);
  // The buddies' signature looks: the first without a hair clip, the second with one.
  assert.equal(lookFor(1, 'companion', 0).clip, null);
  assert.equal(lookFor(1, 'companion', 1).clip, HAIR_CLIP);
  const man = lookFor(1, 'companion', 4); // short hair
  for (const style of FEMALE_STYLES) {
    const woman = { ...lookFor(1, 'companion', 3), style }; // long hair, then the other women's styles
    for (const facing of ['down', 'left', 'up', 'right']) {
      for (const hat of [false, true]) {
        assert.ok(hasColor(paintCharacter(woman, 'stand', facing, 0, { hat, theme: th }), HAIR_CLIP), `${style} ${facing} hat=${hat}: clip`);
        assert.ok(!hasColor(paintCharacter(man, 'stand', facing, 0, { hat, theme: th }), HAIR_CLIP), `man ${facing} hat=${hat}: no clip`);
      }
    }
    assert.ok(!hasColor(paintCharacter(greyLook(woman, th), 'stand', 'down', 0, { theme: th }), HAIR_CLIP), 'offline: the clip turns grey');
  }
});

test('December hats: classic red with a white trim, on everyone; grey for someone offline; none when off', () => {
  const th = THEMES.light;
  const RED = '#a3242c'; // a deep crimson: the bright red stays the error sign's
  const WHITE = '#fbf8f2';
  const looks = [lookFor(11, 'companion', 0), lookFor(22, 'task'), lookFor(33, 'worker'), lookFor(44, 'session')];
  for (const look of looks) {
    for (const [pose, facing] of [['stand', 'down'], ['walk', 'left'], ['sitBack', 'up'], ['sitSofa', 'down'], ['nap', 'down']]) {
      const on = paintCharacter(look, pose, facing, 0, { hat: true, theme: th });
      const off = paintCharacter(look, pose, facing, 0, { hat: false, theme: th });
      assert.ok(hasColor(on, RED) && hasColor(on, WHITE), `${pose} ${facing}: red hat with white trim`);
      assert.ok(!hasColor(off, RED), `${pose} ${facing}: no hat when Christmas is off`);
    }
  }
  const grey = paintCharacter(looks[1], 'stand', 'down', 0, { hat: true, greyHat: true, theme: th });
  assert.ok(!hasColor(grey, RED), 'offline people wear a grey hat, not a red one');
  assert.notEqual(RED, THEMES.light.status.error);
  assert.notEqual(RED, THEMES.dark.status.error);
});

test('a rebuild that leaves the cat\'s lounge as it was does not send the cat back to bed', () => {
  const { office, model } = setup(60);
  run(office, NOW, 2000);
  const c = office.cat;
  c.mode = 'sit';
  c.where = 'floor';
  const z = c.zone;
  c.x = (z.x + 3) * TILE + TILE / 2;
  c.y = (z.y + 4) * TILE + TILE / 2;
  c.until = NOW + 10 * 60000;
  // Same teams, same width: the same lounges (a rebuild after, say, a desk changing hands).
  const again = buildLayout(model.teams, 60, new Map());
  office.setLayout(again);
  assert.equal(office.cat, c, 'the same cat');
  assert.equal(office.cat.mode, 'sit');
  assert.equal(Math.floor(office.cat.x / TILE), c.zone.x + 3);
  assert.equal(Math.floor(office.cat.y / TILE), c.zone.y + 4);
  office.setLayout(buildLayout(model.teams, 16, new Map()));
  assert.equal(office.cat.mode, 'sleep');
  assert.equal(office.cat.where, 'bed');
});
