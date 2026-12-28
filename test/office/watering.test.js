// Somebody on a break waters the plants at the ends of the desk rows (office/watering.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Office, TILE, TICK_MS } from '../../src/office/behavior.js';
import { WATER_GAP_MS, WATER_MS } from '../../src/office/watering.js';
import { buildLayout } from '../../src/office/layout.js';
import { buildModel } from '../../src/office/model.js';
import { demoSnapshot } from '../../src/demo/demo.js';
import { Renderer, iconFor } from '../../src/office/render.js';
import { THEMES } from '../../src/office/palette.js';
import { makeT } from '../../src/shared/i18n.js';
import { App } from '../../src/app.js';
import { TestCanvas, drawOn } from './stage.js';

const at = (h, m, s = 0) => new Date(2026, 6, 8, h, m, s).getTime();
const tileOf = (o) => ({ x: Math.floor(o.x / TILE), y: Math.floor(o.y / TILE) });

function setup({ start = at(10, 0), corners = true, coolers = true, routines = true, reduced = false, style = 'classic', season = 'summer' } = {}) {
  const model = buildModel(demoSnapshot(0, start), { now: start });
  const mem = new Map();
  const opts = { style, season, me: true, meet: true, corners, bowl: true };
  const base = buildLayout(model.teams, 60, mem, opts);
  const plan = (more) => {
    const L = more ? buildLayout(model.teams, 60, mem, { ...opts, minHeight: base.h + more }) : buildLayout(model.teams, 60, mem, opts);
    if (!coolers) L.furniture = L.furniture.filter((f) => f.type !== 'waterCooler');
    return L;
  };
  const layout = plan(0);
  const office = new Office(layout, { now: start, seed: 7 });
  Object.assign(office, { routines, reduced });
  const people = new Map([...model.entities].filter(([, e]) => !e.quiet));
  office.sync(people, start);
  const t = { model, layout, office, people, plan, now: start, w: office.watering };
  run(t, 80);
  return t;
}
function run(t, ticks, each) {
  for (let i = 0; i < ticks; i++) {
    t.now += TICK_MS;
    t.office.tick(t.now);
    if (each && each(i) === false) return true;
  }
  return false;
}
/** Somebody sets off for it now. */
function begin(t) {
  t.w.nextAt = 0;
  assert.ok(run(t, 1200, () => !t.w.who), 'somebody goes');
  return t.office.actors.get(t.w.who);
}
const watering = (a) => a.mode === 'activity' && a.activity === 'water';
const plantsOf = (L) => L.furniture.filter((f) => f.lounge === 'pantry' && f.type !== 'waterCooler');

test('somebody free fetches the garden\'s can, waters one plant or two at the ends of the desk rows, brings it back and takes a break', () => {
  const t = setup();
  const can = t.layout.corners.find((c) => c.can).can;
  const rounds = [];
  for (let n = 0; n < 6; n++) {
    const a = begin(t);
    assert.equal(a.entity.status, 'idle');
    assert.equal(t.w.canOut, false, 'it is still in its place');
    const watered = [];
    let [took, back, was] = [null, null, false];
    assert.ok(run(t, 8 * 120, () => {
      if (!took && t.w.canOut) took = tileOf(a);
      const now = watering(a) && a.carry === 'can';
      if (now && !was) {
        const here = tileOf(a);
        const plant = plantsOf(t.layout).find((f) => f.y === here.y && f.x === here.x + (a.facing === 'left' ? -1 : 1));
        assert.ok(plant, `beside a plant, facing it (${here.x},${here.y} ${a.facing})`);
        watered.push({ plant, at: t.now });
      }
      if (!now && was) assert.ok(t.now - watered.at(-1).at >= WATER_MS - TICK_MS, 'for a few seconds');
      was = now;
      if (took && !a.chore) back = tileOf(a);
      return Boolean(a.chore);
    }), 'it ends');
    assert.ok(Math.abs(took.x - can.x) === 1 && took.y === can.y, 'taken from beside it');
    assert.deepEqual(back, took, 'and put back there');
    assert.deepEqual([a.carry, t.w.canOut], [null, false]);
    rounds.push(watered.length);
    assert.equal(new Set(watered.map((x) => x.plant)).size, watered.length, 'each once');
    run(t, 1);
    assert.ok(t.w.nextAt - t.now >= WATER_GAP_MS - TICK_MS, 'and nobody for a while');
    assert.ok(run(t, 8 * 60, () => a.mode !== 'activity'), 'then a break');
  }
  assert.ok(rounds.every((n) => n === 1 || n === 2) && new Set(rounds).size === 2, rounds.join());
});

test('without the garden the can comes from beside a water cooler; with neither, or no plant, nobody goes', () => {
  const t = setup({ corners: false });
  assert.equal(t.layout.corners.length, 0);
  const cooler = t.layout.furniture.find((f) => f.type === 'waterCooler');
  assert.ok(cooler, 'the demo office has one');
  const a = begin(t);
  assert.ok(run(t, 1200, () => a.carry !== 'can'));
  assert.deepEqual([tileOf(a).y, Math.abs(tileOf(a).x - cooler.x)], [cooler.y, 1]);
  assert.equal(t.w.canOut, false, 'the garden\'s is not the one');
  for (const none of [setup({ corners: false, coolers: false }), setup()]) {
    if (none.layout.corners.length) none.layout.furniture = none.layout.furniture.filter((f) => !/^plant/.test(f.type));
    none.w.nextAt = 0;
    run(none, 8 * 60 * 4, () => assert.equal(none.w.who, null));
  }
});

test('no room for plants at the ends of the rows: the ones by the front door and along the walls, never those in a glass room or the lounge', () => {
  const t = setup();
  t.layout.furniture = t.layout.furniture.filter((f) => f.lounge !== 'pantry');
  const seen = new Set();
  for (let n = 0; n < 8; n++) {
    const a = begin(t);
    assert.ok(run(t, 8 * 120, () => {
      if (watering(a)) {
        const here = tileOf(a);
        const f = t.layout.furniture.find((q) => /^plant/.test(q.type) && q.y === here.y && q.x === here.x + (a.facing === 'left' ? -1 : 1));
        assert.ok(f && !f.lounge && !f.me && !f.meet, `${here.x},${here.y}`);
        seen.add(f.entrancePlant ? 'door' : 'wall');
      }
      return Boolean(a.chore);
    }));
  }
  assert.ok(seen.size >= 1, [...seen].join());
});

test('with the garden in front of the door its can is out there, in winter just inside; the plants at the windows and by the door are watered', () => {
  for (const season of ['summer', 'winter']) {
    const t = setup({ style: 'future', season });
    const { can } = t.layout.corners.find((c) => c.name === 'garden');
    assert.equal(can.y > t.layout.indoorBottom, season === 'summer', season);
    assert.equal(t.layout.restSpots.some((s) => s.activity === 'water'), season === 'summer', `${season}: beds to water`);
    const a = begin(t);
    let watered = 0;
    assert.ok(run(t, 8 * 120, () => {
      if (watering(a) && a.carry === 'can') {
        const here = tileOf(a);
        assert.ok(t.layout.furniture.some((f) => /^plant/.test(f.type) && !f.lounge && !f.me && !f.meet && f.y === here.y && f.x === here.x + (a.facing === 'left' ? -1 : 1)), `${season}: ${here.x},${here.y}`);
        watered++;
      }
      return Boolean(a.chore);
    }), 'it ends');
    assert.ok(watered > 0, season);
  }
});

test('at most one at a time, and only on a break; off without the office\'s day and with reduced motion', () => {
  const t = setup();
  let rounds = 0;
  let was = null;
  run(t, 8 * 60 * 40, () => {
    const busy = [...t.office.actors.values()].filter((a) => a.chore);
    assert.ok(busy.length <= 1);
    if (t.w.who && t.w.who !== was) rounds++;
    was = t.w.who;
    for (const a of t.office.actors.values()) if (a.carry === 'can') assert.ok(a.chore && a.entity.status === 'idle');
  });
  assert.ok(rounds >= 5 && rounds <= 16, `${rounds} times in 40 minutes`);
  for (const o of [{ routines: false }, { reduced: true }]) {
    const n = setup(o);
    n.w.nextAt = 0;
    run(n, 8 * 60 * 5, () => assert.equal(n.w.who, null));
  }
});

test('work comes first: called to their desk, they drop it and the can is back in its place; so on a new floor plan', () => {
  const t = setup();
  const a = begin(t);
  assert.ok(run(t, 1200, () => !(a.carry === 'can' && a.mode === 'walking')));
  t.people.set(a.id, { ...t.people.get(a.id), status: 'running' });
  t.office.sync(t.people, t.now);
  run(t, 1);
  assert.deepEqual([a.chore, a.carry, t.w.canOut, a.target.kind], [null, null, false, 'desk']);
  assert.ok(run(t, 1200, () => a.mode !== 'sitting'));
  const b = begin(t);
  assert.ok(run(t, 1200, () => !watering(b)));
  t.people.set(b.id, { ...t.people.get(b.id), status: 'awaiting', lastActivityAt: t.now });
  t.office.sync(t.people, t.now);
  run(t, 1);
  assert.deepEqual([b.chore, b.carry, b.mode === 'activity'], [null, null, false], 'a question: at once');
  const c = begin(t);
  assert.ok(run(t, 1200, () => c.carry !== 'can'));
  t.office.setLayout(t.plan(0));
  run(t, 2);
  assert.deepEqual([c.chore, c.carry, t.w.canOut], [null, null, false]);
  assert.ok(run(t, 1200, () => c.mode !== 'activity'), 'they take a break');
  run(t, 1);
  assert.equal(t.w.who, null);
});

test('a taller window in the middle of it: they carry on', () => {
  const t = setup();
  const a = begin(t);
  assert.ok(run(t, 1200, () => !watering(a)));
  t.office.extendFloor(t.plan(12));
  assert.ok(watering(a) && a.chore);
  assert.ok(run(t, 1500, () => Boolean(a.chore)));
  assert.equal(a.carry, null);
});

test('lunch, the tea and a meeting wait until the can is back', () => {
  const t = setup({ start: at(11, 57) });
  const a = begin(t);
  assert.ok(run(t, 1200, () => a.carry !== 'can'));
  assert.equal(t.office._offFree(a), false);
  const crew = { id: 'x', lead: null, members: [...t.office.actors.keys()] };
  assert.ok(!t.office.meetings.wouldCome({ ...crew, members: [a.id] }).length && t.office.meetings.wouldCome(crew).length);
  run(t, 1200, () => {
    if (!a.chore) return false;
    assert.ok(!a.lunch && !a.teaRun);
  });
  assert.equal(a.chore, null);
});

drawOn(TestCanvas);
test('shown: the can in their hand on the way and over the plant, not in the garden meanwhile; 在浇花 on their card', () => {
  const t = setup();
  const r = new Renderer(new TestCanvas());
  r.setTheme(THEMES.light);
  r.setLayout(t.layout);
  r.resize(t.layout, 1, 1);
  const draw = () => {
    const keys = [];
    const [get, entry] = [r.cache.get.bind(r.cache), r.cache.entry.bind(r.cache)];
    r.cache.get = (k, make) => (keys.push(k), get(k, make));
    r.cache.entry = (k, make) => (keys.push(k), entry(k, make));
    r.draw({ reduced: false, office: t.office, model: t.model, tick: 3, now: t.now, bubbles: new Map(), t: makeT('zh-CN'), lang: 'zh', board: null });
    delete r.cache.get;
    delete r.cache.entry;
    return keys;
  };
  const inGarden = (keys) => keys.some((k) => k.startsWith('f|wateringCan|'));
  const a = begin(t);
  // Not the ones who water the garden itself.
  for (const x of t.office.actors.values()) if (x !== a && x.activity === 'water') x.activity = 'daydream';
  assert.ok(inGarden(draw()));
  assert.ok(run(t, 1200, () => !(a.carry === 'can' && a.mode === 'walking')));
  let keys = draw();
  assert.ok(!inGarden(keys) && keys.some((k) => k.startsWith('can|0|')), 'carried upright');
  assert.ok(run(t, 1200, () => !watering(a)));
  keys = draw();
  assert.ok(!inGarden(keys) && keys.some((k) => k.startsWith('can|1|')), 'pouring');
  assert.deepEqual(iconFor(a, t.now), { kind: 'leisure', phase: 'water' });
  const e = t.people.get(a.id);
  for (const [lang, words] of [['zh-CN', '在浇花'], ['en', 'watering the plants']]) {
    const ctx = { t: makeT(lang), lang, model: t.model, office: t.office, prefs: { style: 'open' }, _l: () => (lang === 'en' ? 'en' : 'zh'), _breakActivity: App.prototype._breakActivity, _teamTitle: App.prototype._teamTitle, _deskLine: () => '' };
    assert.ok(App.prototype._cardHtml.call(ctx, e).includes(words), lang);
  }
});
