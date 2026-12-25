// The demo's requirements: what each is about, whom it was handed to and what came of it (demo/demohandouts.js), and on the page, where one that is
// handed out goes its whole way without any real conversation.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DemoHandouts, demoAsked } from '../../src/demo/demohandouts.js';
import { demoRequirements, demoSnapshot, shiftDemoRequirements, wordsIn } from '../../src/demo/demo.js';
import { REST_MS, applyReqOp } from '../../src/requirements/requirements.js';
import { setDemoClock } from '../../src/demo/democlock.js';
import { reqOffice } from '../helpers/reqoffice.js';

const MIN = 60000;
const HOUR = 60 * MIN;
const NOW = 1_800_000_000_000;
const BEAN = 'demo-buddy-doudou';

test('as it starts: one was handed out, answered and handed in, one is still being worked on in a group chat', () => {
  const d = new DemoHandouts('zh', NOW);
  const { text, sends, report } = d.items.get('demologs');
  assert.ok(text.startsWith('每周一把上周的构建整理成一页'));
  assert.deepEqual(sends, [{ kind: 'buddy', companionId: BEAN, at: NOW - 52 * MIN, seenAt: NOW - 52 * MIN + 4000, endAt: NOW - 9 * MIN }]);
  assert.deepEqual([report.at, report.companionId], [NOW - 9 * MIN, BEAN]);
  const [promo] = d.sends.get('demopromo');
  assert.deepEqual([promo.kind, promo.group, promo.endAt], ['group', { key: 'gdemo1', name: '活动报名页改版' }, undefined]);
  // All of it belongs to requirements that the demo has.
  const ids = demoRequirements('zh', NOW).map((q) => q.id);
  assert.ok([...d.items.keys()].every((id) => ids.includes(id)));
});

test('in the other language what the demo wrote is that language\'s; what was typed stays as it is', () => {
  const d = new DemoHandouts('zh', NOW);
  const zh = structuredClone([...d.items]);
  d.relabel('en');
  assert.ok(!/[\u4e00-\u9fff]/.test(JSON.stringify([...d.items])), 'none left in Chinese');
  assert.deepEqual(new DemoHandouts('en', NOW).items, d.items);
  assert.equal(d.sends.get('demopromo')[0].group.name, wordsIn('en')('活动报名页改版'));
  d.write('demodark', '只改首页');
  d.write('demoexport', '按日期和状态筛选');
  d.relabel('zh');
  assert.deepEqual([d.items.get('demodark').text, d.items.get('demoexport').text], ['只改首页', '按日期和状态筛选']);
  d.relabel('en');
  assert.deepEqual([d.items.get('demodark').text, d.items.get('demoexport').text], ['只改首页', '按日期和状态筛选']);
  d.relabel('zh');
  for (const [id, x] of zh) if (id !== 'demodark') assert.deepEqual(d.items.get(id), x, id);
});

test('its clock moved: everything is as long ago as it was, in the list as well', () => {
  const by = -5 * 24 * HOUR;
  const d = new DemoHandouts('zh', NOW);
  d.shift(by);
  assert.deepEqual(d.items, new DemoHandouts('zh', NOW + by).items);
  assert.deepEqual(d.sends.get('demologs'), d.items.get('demologs').sends);
  const list = demoRequirements('zh', NOW);
  assert.deepEqual(shiftDemoRequirements(list, by), demoRequirements('zh', NOW + by));
  assert.equal(shiftDemoRequirements(list, 0), list);
});

test('one handed out here is read after a while, and answered; one the demo has going stays so', () => {
  const d = new DemoHandouts('zh', NOW);
  const op = d.send({ id: 'demoexport', to: { kind: 'buddy', companionId: BEAN } }, NOW);
  assert.deepEqual(op, { kind: 'again', id: 'demoexport', now: NOW });
  const at = () => d.sends.get('demoexport')[0];
  assert.deepEqual(at(), { kind: 'buddy', companionId: BEAN, at: NOW });
  const before = d.sends;
  d.goOn(NOW + 3999);
  assert.ok(d.sends === before, 'nothing changed: the same map');
  d.goOn(NOW + 4000);
  assert.deepEqual([at().seenAt, at().endAt], [NOW + 4000, undefined]);
  d.goOn(NOW + 40000);
  assert.deepEqual([at().seenAt, at().endAt], [NOW + 4000, NOW + 40000]);
  d.goOn(NOW + HOUR);
  assert.equal(at().endAt, NOW + 40000);
  assert.equal(d.sends.get('demopromo')[0].endAt, undefined);
});

test('what goes into the list with a hand-out: a conversation with it, a buddy without; to a piece of a group chat\'s it is only said', () => {
  const d = new DemoHandouts('zh', NOW);
  assert.deepEqual(d.send({ id: 'demoexport', to: { kind: 'chat', entity: 'task:demo-t2' } }, NOW).members, ['task:demo-t2']);
  assert.deepEqual([d.send({ id: 'grp-gdemo2/abc', to: { kind: 'group', companionId: BEAN, group: { key: 'gdemo2', name: '家庭群' } } }, NOW), d.sends.has('grp-gdemo2/abc')], [{ kind: 'again', id: 'grp-gdemo2/abc', now: NOW }, false]);
  assert.deepEqual(d.send({ id: 'demoexport', to: { kind: 'new', project: '/demo/code/reports' } }, NOW + 1), { kind: 'again', id: 'demoexport', now: NOW + 1 });
  assert.deepEqual(d.sends.get('demoexport').at(-1), { kind: 'new', project: 'reports', at: NOW + 1 }, 'the project\'s name, not its folder');
  for (let i = 2; i < 9; i++) d.send({ id: 'demoexport', to: { kind: 'buddy', companionId: BEAN } }, NOW + i);
  assert.deepEqual(d.sends.get('demoexport').map((h) => h.at - NOW), [4, 5, 6, 7, 8], 'the last five');
  assert.deepEqual([d.choose({ set: 'permission', permission: 'auto' }), d.choose({ set: 'model' }).permission, Boolean(d.start.model)], [{ model: '', permission: 'auto' }, 'auto', true]);
});

test('on the page: written, handed to a buddy, read, answered, and then it waits to be accepted; nothing of it is asked of the logic page or kept', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOW });
  const v = await reqOffice({ demo: true });
  const { app, click, ctl, card, write, item, $ } = v;
  app.bench.open('reqs');
  const c = () => card('demoexport');
  const row = () => c().querySelector('.req-to')?.querySelector('.req-state').textContent;
  const later = (ms) => {
    t.mock.timers.tick(ms);
    app._ingest(app._demoNow(Date.now()));
  };
  click(c().querySelector('.req-text'));
  write(ctl(c(), 'form-text'), '按日期和状态筛选');
  click(ctl(c(), 'save'));
  assert.equal(c().querySelector('.req-text').textContent, '按日期和状态筛选');
  click(ctl(c(), 'send'));
  click($('reqDialog').querySelectorAll('.wb-pop button').find((b) => b.dataset.to === `buddy:${BEAN}`));
  click(ctl(c(), 'go'));
  await new Promise((r) => setImmediate(r));
  assert.equal(row(), '还没看到');
  later(4000);
  assert.equal(row(), '在忙');
  assert.equal(app.reqView.state.get('demoexport'), 'open');
  later(36000);
  assert.match(row(), /^做完 · /);
  later(REST_MS);
  assert.deepEqual([app.reqView.state.get('demoexport'), v.ids('reqReview').includes('demoexport')], ['review', true]);
  assert.equal(item('go'), null);
  assert.deepEqual([v.logic.asked.filter(([type]) => type.startsWith('req-')), v.kv.puts], [[], 0]);
});

test('switched off and on again the demo starts afresh, with nothing of what was written or handed out in it', async () => {
  const { app } = await reqOffice({ demo: true });
  await app._reqText('demoexport', '按日期和状态筛选');
  await app._reqSend({ id: 'demoexport', to: { kind: 'buddy', companionId: BEAN } });
  assert.equal(app.reqInfo.items.get('demoexport').sends.length, 1);
  app._toggleDemo();
  assert.equal(app.reqInfo.items.size, 0, 'nothing of it in the real data');
  app._toggleDemo();
  assert.deepEqual([app.reqInfo.items.get('demoexport'), app.reqInfo.items.has('demologs')], [undefined, true]);
});

test('at another of the demo\'s times it is as it was: the same cards in the same parts, and as long ago', async (t) => {
  t.after(() => setDemoClock(null));
  const v = await reqOffice({ demo: true });
  const { app, card } = v;
  app.bench.open('reqs');
  const mine = applyReqOp([], { kind: 'add', id: 'mine1234', name: '自己加的', now: Date.now() });
  app._reqOp({ kind: 'add', id: 'mine1234', name: mine[0].name, now: Date.now() });
  const shown = () => v.parts().map(([head, ids]) => [head, ids]);
  const was = shown();
  const ago = () => Date.now() - app.reqInfo.items.get('demologs').report.at;
  const before = ago();
  app._setDemoTime('xmas');
  app.bench.open('reqs');
  assert.deepEqual(shown(), was);
  assert.ok(Math.abs(ago() - before) < 5000);
  assert.ok(card('mine1234'));
  assert.ok(Math.abs(Date.now() - app.reqs.find((q) => q.id === 'mine1234').createdAt) < 5000);
});

test('whoever the demo has from a group chat was asked something there, in either language', () => {
  const { projects, sessions } = demoSnapshot(0, NOW);
  const from = [...projects.items.flatMap((p) => p.tasks).filter((x) => x.sender && (x.sender.group || x.sender.chat === 'group')), ...sessions.items.filter((x) => x.groupLane)].map((x) => x.id);
  assert.ok(from.length >= 7);
  for (const id of from) {
    const [zh, en] = ['zh', 'en'].map((lang) => demoAsked(id, lang, NOW).asked);
    assert.ok(zh.text.startsWith('@') && zh.at < NOW && zh.open.sessionId, id);
    assert.doesNotMatch(en.by + en.text, /[\u4e00-\u9fff]/, id);
  }
  assert.deepEqual(demoAsked('demo-t1'), { ok: true, asked: null });
});
