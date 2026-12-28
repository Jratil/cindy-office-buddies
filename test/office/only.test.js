// 「只看」 (office/only.js): who belongs to what is looked at alone, what the counters count then, and what the office fades
// (office/render.js) and what it never does.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { onlyChoices, onlyThis, onlyName, sameOnly, fadedPlaces } from '../../src/office/only.js';
import { buildModel, attentionList } from '../../src/office/model.js';
import { buildLayout } from '../../src/office/layout.js';
import { Office, TICK_MS } from '../../src/office/behavior.js';
import { Renderer } from '../../src/office/render.js';
import { THEMES } from '../../src/office/palette.js';
import { planHelpers } from '../../src/office/helpers.js';
import { ownerQueue } from '../../src/office/myoffice.js';
import { applyReqOp, requirementView } from '../../src/requirements/requirements.js';
import { validateGroups } from '../../src/requirements/groups.js';
import { makeT } from '../../src/shared/i18n.js';
import { TestCanvas, drawOn } from './stage.js';

const NOW = new Date(2027, 2, 2, 11, 0).getTime();
const MIN = 60000;
const zh = makeT('zh-CN');

/** Two buddies in one group chat; 小葵 sent a task into a project and has a conversation; two projects, a helper, another computer. */
function snapshot() {
  const buddy = (id, name, status, more = {}) => ({ id, name, home: { isSelf: true, online: true }, interactions: [], status, activity: { phase: status, lastActivityAt: NOW - 5 * MIN }, ...more });
  const task = (id, title, status, more = {}) => ({ id, title, status, lastActivityAt: NOW - 3 * MIN, ...more });
  return {
    v: 1, observedAt: NOW,
    companions: { state: 'ok', items: [buddy('b1', '小葵', 'running'), buddy('b2', '石头', 'idle'), buddy('b3', '木木', 'awaiting', { interactions: [{ ref: 'r1', kind: 'question', title: '先发哪一个？' }] })] },
    projects: { state: 'ok', items: [
      { path: '/code/kite', name: 'kite', state: 'ok', tasks: [task('k1', '画风筝', 'running'), task('k2', '选线', 'awaiting', { detail: { question: '哪种线？' } }), task('k3', '试飞', 'done'), task('k4', '旧的', 'idle', { lastActivityAt: NOW - 50 * 60 * MIN })] },
      { path: '/code/boat', name: 'boat', state: 'ok', tasks: [task('o1', '小葵派的', 'running', { companionId: 'b1' }), task('o2', '补漏', 'error', { detail: { errorText: 'leak' } }), task('o3', '先发哪一个？', 'awaiting', { companionId: 'b3', detail: { question: '先发哪一个？' } })] },
    ] },
    sessions: { state: 'ok', items: [
      { id: 's1', title: '小葵的对话', phase: 'finished', kind: 'dialogue', companionId: 'b1', lastActivityAt: NOW - 4 * MIN },
      { id: 's2', title: '自己聊的', phase: 'idle', lastActivityAt: NOW - 9 * MIN },
      { id: 'g1', title: '春游群', phase: 'running', kind: 'companionSide', companionId: 'b2', groupLane: true, lastActivityAt: NOW - MIN },
      { id: 'dev::r1', sessionId: 'r1', deviceId: 'dev', deviceName: '画室', title: '渲染', phase: 'running', lastActivityAt: NOW - MIN },
      { id: 'w1', role: 'worker', parentId: 'k1', title: '看图', phase: 'running', lastActivityAt: NOW - MIN },
      { id: 'w2', role: 'worker', parentCompanionId: 'b1', title: '查资料', phase: 'running', lastActivityAt: NOW - MIN },
    ] },
    groups: { state: 'ok', items: [{ key: 'gone1', name: '春游群', bots: ['b1', 'b2'], colleagues: 1 }] },
  };
}

function world(snap = snapshot()) {
  const model = buildModel(snap, { now: NOW });
  const reqs = applyReqOp([], { kind: 'add', id: 'reqa0001', name: '放风筝', now: 1, members: ['task:k1', 'task:o2', 'session:dev::r1'] });
  return { model, view: requirementView(reqs, model.entities, validateGroups(snapshot().groups)) };
}
const ids = (what, w = world()) => [...(onlyThis(what, w.model, w.view, NOW)?.ids || [])].sort();
const AREA = (id) => ({ kind: 'area', id });
const KITE = AREA('project:/code/kite');
const BOAT = AREA('project:/code/boat');

test('who belongs: an area with its helpers; a buddy with their area, what they sent and their helpers; a requirement or a group as requirementView has it', () => {
  assert.deepEqual(ids(KITE), ['session:w1', 'task:k1', 'task:k2', 'task:k3', 'task:k4'], 'the empty desk and the helper too');
  assert.deepEqual(ids(AREA('standalone')), ['session:s1', 'session:s2'], 'the shared desks, whoever sent somebody there');
  assert.deepEqual(ids(AREA('remote:dev')), ['session:dev::r1']);
  assert.deepEqual(ids({ kind: 'buddy', id: 'companion:b1' }), ['companion:b1', 'session:s1', 'session:w2', 'task:o1']);
  assert.deepEqual(ids({ kind: 'req', id: 'reqa0001' }), ['session:dev::r1', 'session:w1', 'task:k1', 'task:o2']);
  assert.deepEqual(ids({ kind: 'req', id: 'grp-gone1' }), ['companion:b1', 'companion:b2', 'session:w2']);
  // What a task of a buddy's sent on goes along, and what that one sent.
  const s = snapshot();
  s.projects.items[0].tasks.find((x) => x.id === 'k3').sender = { id: 'o1', title: '小葵派的' };
  s.sessions.items.find((x) => x.id === 's2').sender = { id: 'k3', title: '试飞' };
  const w = world(s);
  assert.deepEqual(ids({ kind: 'buddy', id: 'companion:b1' }, w), ['companion:b1', 'session:s1', 'session:s2', 'session:w2', 'task:k3', 'task:o1']);
  assert.deepEqual(ids(BOAT, w), ['task:o1', 'task:o2', 'task:o3'], 'an area is only its own');
});

test('a team at work together: its area alone has all of it, by the area\'s name; the buddy whose conversation leads it has that with them', () => {
  const s = snapshot();
  const mate = (id, orcaRole, more = {}) => ({ id, kind: 'orca', orcaRole, title: id, phase: 'running', lastActivityAt: NOW - MIN, ...more });
  s.sessions.items.push(mate('lead', 'lead', { companionId: 'b2' }), mate('m1', 'worker'), mate('m2', 'worker'));
  const w = world(s);
  assert.deepEqual(ids(AREA('orca'), w), ['session:lead', 'session:m1', 'session:m2']);
  assert.deepEqual(ids({ kind: 'buddy', id: 'companion:b2' }, w), ['companion:b2', 'session:lead']);
  const of = (id) => onlyChoices(id, w.model, w.view).map((x) => onlyName(x, w.model, w.view, zh));
  assert.deepEqual([of('session:m1'), of('session:lead')], [['协同作战岛'], ['协同作战岛', '石头']]);
  assert.equal(onlyThis(AREA('orca'), w.model, w.view, NOW).counts.busy, 3);
});

test('nothing of it left: null; so for one that is gone or finished', () => {
  const w = world();
  for (const what of [null, AREA('project:/gone'), { kind: 'buddy', id: 'companion:none' }, { kind: 'req', id: 'nope0000' }]) assert.equal(onlyThis(what, w.model, w.view, NOW), null);
  assert.equal(onlyThis(KITE, null, null, NOW), null);
});

test('the counters count those alone, by the rules for all: of everybody they give the office\'s own numbers', () => {
  const { model, view } = world();
  assert.deepEqual(onlyThis(KITE, model, view, NOW).counts, { teams: 1, companions: 0, busy: 1, waiting: 1, errors: 0, done: 1 });
  assert.deepEqual(onlyThis({ kind: 'buddy', id: 'companion:b1' }, model, view, NOW).counts, { teams: 2, companions: 1, busy: 2, waiting: 0, errors: 0, done: 1 }, 'what they sent into a project and to the shared desks');
  // A wait counted at the task it came from counts at the buddy when that task is not looked at, and can be gone to.
  assert.deepEqual(model.entities.get('companion:b3').coveredBy, ['task:o3']);
  view.members.set('grp-gone1', ['companion:b3']);
  const alone = onlyThis({ kind: 'req', id: 'grp-gone1' }, model, view, NOW);
  assert.equal(alone.counts.waiting, 1);
  assert.deepEqual(attentionList(alone.model).map((e) => e.id), ['companion:b3']);
  assert.deepEqual(model.entities.get('companion:b3').coveredBy, ['task:o3'], 'the office keeps its own');
  const all = model.teams.map((t) => onlyThis(t.kind === 'companion' ? { kind: 'buddy', id: t.id } : AREA(t.id), model, view, NOW));
  const sum = (k) => all.reduce((n, o) => n + o.counts[k], 0);
  // Each once, but those a buddy sent, who are in the buddy's and in the project's.
  assert.equal(sum('busy'), model.counts.busy + 1);
  assert.equal(sum('companions'), model.counts.companions);
});

test('what someone can be looked at with: their area or the buddy whose area it is, who sent them, their requirement, their groups; a helper with their desk', () => {
  const s = snapshot();
  s.sessions.items.find((x) => x.id === 's2').sender = { id: 'k1', title: '画风筝' };
  const { model, view } = world(s);
  const of = (id) => onlyChoices(id, model, view).map((x) => onlyName(x, model, view, zh));
  assert.deepEqual(of('task:k1'), ['kite', '放风筝']);
  assert.deepEqual(of('session:w1'), ['kite', '放风筝'], 'as whom they help');
  assert.deepEqual(of('task:o1'), ['boat', '小葵']);
  assert.deepEqual(of('session:s1'), ['零散会话', '小葵']);
  assert.deepEqual(of('companion:b1'), ['小葵', '春游群']);
  assert.deepEqual(of('companion:b3'), ['木木']);
  assert.deepEqual([model.entities.get('session:s2').sentBy, of('session:s2')], ['task:k1', ['零散会话']], 'a task that sent something is not one');
  assert.deepEqual(of('session:dev::r1'), ['画室', '放风筝']);
  assert.deepEqual(onlyChoices('gone', model, view), []);
  assert.equal(onlyName(AREA('project:/gone'), model, view, zh), '');
  assert.ok(sameOnly(KITE, { ...KITE }));
  assert.ok(!sameOnly(KITE, BOAT) && !sameOnly(KITE, { ...KITE, kind: 'req' }) && !sameOnly(null, KITE));
});

const layoutOf = (model, style = 'future') => buildLayout(model.teams, 46, new Map(), { entities: model.entities, style, me: true });

test('what fades with the rest: desks, chairs and things of other areas; a desk for several stays when one of them is looked at; the lounge and the owner never', () => {
  const { model, view } = world();
  const L = layoutOf(model);
  const faded = (what) => fadedPlaces(L, onlyThis(what, model, view, NOW).ids, model.teams);
  const kite = faded(KITE);
  for (const f of L.furniture) {
    const here = f.teamId === KITE.id || ['task:k1', 'task:k2', 'task:k3', 'task:k4'].includes(f.owner);
    const nobodys = !f.teamId && !f.owner && !f.places && !f.people;
    assert.equal(kite.things.has(f), !here && !nobodys, `${f.type} ${f.owner || f.teamId || ''}`);
  }
  assert.deepEqual([...kite.areas].sort(), ['companion:b1', 'companion:b2', 'companion:b3', 'project:/code/boat', 'remote:dev', 'standalone']);
  // One of the project's four: their place, and the shared desk it is at; the project keeps its name.
  const req = faded({ kind: 'req', id: 'reqa0001' });
  const place = (id) => L.furniture.find((f) => f.owner === id && f.type === 'sharedPlace');
  assert.deepEqual([req.things.has(place('task:k1')), req.things.has(place('task:k2'))], [false, true]);
  const at = L.desks.get('task:k1').desk;
  const desk = L.furniture.find((f) => f.type === 'sharedDesk' && f.y === at.y && at.x >= f.x && at.x < f.x + f.w);
  assert.equal(req.things.has(desk), false);
  assert.ok(!req.areas.has(KITE.id) && !req.areas.has(BOAT.id) && req.areas.has('standalone'));
  // The buddies' bench stays for one of them; the name of a buddy who is not looked at fades though their conversation is.
  const bench = L.furniture.find((f) => f.type === 'buddyBench');
  assert.ok(bench && !faded({ kind: 'buddy', id: 'companion:b1' }).things.has(bench) && kite.things.has(bench));
});

// ── Drawn ──

const INK = new Set(['drawImage', 'fillRect', 'fillText', 'fill', 'stroke']);
class Canvas extends TestCanvas {
  called(op, args, now) {
    if (INK.has(op)) this.ops.push({ op, args, alpha: now.globalAlpha ?? 1 });
  }
}
drawOn(Canvas);

/** The office a few seconds in, drawn with `only`: { r, and by whom or what it is, how strong it was drawn }. */
function drawn({ style = 'future', what = null, hoverId = null, selectedId = null, bubbles = new Map(), camera = false } = {}) {
  const { model, view } = world();
  const layout = layoutOf(model, style);
  const helpers = planHelpers(model.entities, layout.desks);
  const present = new Map([...model.entities].filter(([, e]) => !e.quiet));
  const office = new Office(layout, { now: NOW, seed: 7 });
  office.setQueue(ownerQueue(model, present));
  office.sync(present, NOW);
  let now = NOW;
  for (let i = 0; i < 60; i++) office.tick((now += TICK_MS));
  const r = new Renderer(new Canvas());
  r.setTheme(THEMES.light);
  r.setLayout(layout);
  r.resize(layout, 1, 1);
  const only = what && onlyThis(what, model, view, now);
  const strong = {};
  const watch = (name, key) => {
    const own = r[name].bind(r);
    r[name] = (...a) => {
      const from = r.canvas.ops.length;
      const back = own(...a);
      const ops = r.canvas.ops.slice(from).filter((o) => o.op === 'drawImage');
      if (ops.length) strong[key(...a)] = Math.max(...ops.map((o) => o.alpha));
      return back;
    };
  };
  watch('drawActor', (a) => a.id);
  watch('drawIcon', (a) => 'mark:' + a.id);
  watch('drawFurniture', (f) => f.type + ':' + (f.owner || f.teamId || ''));
  r.draw({ reduced: true, office, model, tick: 40, now, bubbles, hoverId, selectedId, t: zh, lang: 'zh', arrange: { on: false }, helpers, reqs: view, only, camera });
  return { r, strong, model, office, texts: r.canvas.ops.filter((o) => o.op === 'fillText').map((o) => [o.args[0], o.alpha]) };
}

test('everybody else is drawn a third as strong, without a name or a mark; who is looked at as ever', () => {
  const plain = drawn();
  const { r, strong } = drawn({ what: KITE });
  for (const id of ['task:k1', 'task:k2', 'task:k3', 'session:w1']) assert.equal(strong[id], 1, id);
  for (const id of ['companion:b1', 'companion:b2', 'task:o1', 'task:o2', 'session:s2', 'session:dev::r1', 'session:w2']) assert.ok(Math.abs(strong[id] - 0.33) < 0.01, `${id} ${strong[id]}`);
  assert.equal(strong['sharedPlace:task:k1'], 1);
  assert.ok(strong['sharedPlace:task:o1'] < 0.4);
  assert.ok(Object.entries(strong).filter(([k]) => /^(sofa|coffeeBar|fireplace|bookshelf):$/.test(k)).every(([, v]) => v === 1), 'the lounge stays');
  // Names: 补漏 has failed and is tagged as ever, not now. Marks: the requirement's by 画风筝 stays, that by 补漏 goes, and the 「小葵派」 tag.
  assert.ok(plain.r.tagRects.has('task:o2') && plain.r.reqChipRects.has('task:o2') && plain.r.sentRects.has('task:o1'));
  assert.ok(!r.tagRects.has('task:o2') && !r.reqChipRects.has('task:o2') && !r.sentRects.has('task:o1'));
  assert.ok(r.tagRects.has('task:k2') && r.reqChipRects.has('task:k1'));
  assert.ok(r.quietTagRects.has('task:k4'), 'and the empty desk of the project');
  assert.ok(!drawn({ what: BOAT }).r.quietTagRects.has('task:k4'));
  // The names of the areas: faint.
  const name = (texts, s) => texts.find(([x]) => x === s)?.[1];
  const { texts } = drawn({ what: KITE });
  assert.equal(name(texts, 'kite'), 1);
  assert.ok(name(texts, 'boat') <= 0.33 && name(texts, '小葵') <= 0.33);
});

test('whoever waits for the owner or has failed keeps the mark over their head at full strength, faded as they are', () => {
  const { strong, office } = drawn({ what: AREA('standalone') });
  for (const id of ['task:k2', 'task:o2', 'companion:b3']) {
    assert.ok(strong[id] < 0.4, `${id} is faded`);
    assert.equal(strong['mark:' + id], 1, `${id} keeps the mark`);
  }
  assert.equal(strong['mark:task:k3'], undefined, 'a ✓ is none of those');
  assert.equal(strong['mark:companion:b1'], undefined);
  assert.equal(office.actors.get('task:k3').iconRect, null, 'nor is there anything of it to point at');
});

test('pointed at, one of the faded says who they are; a finished one\'s bubble waits, one that needs the owner does not', () => {
  const { r } = drawn({ what: KITE, hoverId: 'task:o2' });
  assert.ok(r.tagRects.has('task:o2'));
  const say = (kind, text) => ({ kind, text, until: Infinity });
  const bubbles = new Map([['task:o1', say('done', '好了')], ['task:o2', say('error', '出错了')], ['task:k3', say('done', '飞起来了')], ['session:s2', say('say', '在开会')]]);
  assert.deepEqual([...drawn({ what: KITE, bubbles }).r.bubbleRects.keys()].sort(), ['task:k3', 'task:o2']);
  assert.ok(drawn({ what: KITE, bubbles, selectedId: 'session:s2' }).r.bubbleRects.has('session:s2'), 'clicked, one of them answers');
});

test('in the rooms style the plaque of a buddy not looked at fades with the room; the group photo never fades anybody', () => {
  const { texts } = drawn({ style: 'rooms', what: { kind: 'buddy', id: 'companion:b1' } });
  const of = (s) => texts.find(([x]) => x === s)?.[1];
  assert.equal(of('小葵'), 1);
  assert.ok(Math.abs(of('石头') - 0.33) < 0.01);
  const photo = drawn({ what: KITE, camera: true });
  assert.ok(Object.values(photo.strong).every((v) => v === 1));
  assert.ok(photo.r.sentRects.has('task:o1'));
});
