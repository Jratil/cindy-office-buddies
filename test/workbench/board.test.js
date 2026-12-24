// The board (Multica Workbench, vendor/multica) in the office: its window, the way to the logic page, what linked tasks do to the
// requirements, summaries and exports. The real pages against a synthetic host; what the board does by itself is tested there.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { App } from '../../src/app.js';
import { LogicPage } from '../../src/logic.js';
import { BOARD_READ, BOARD_WRITE, MULTICA_TOOL } from '../../src/multica/logic.js';
import { MulticaLink } from '../../src/multica/page.js';
import { applyReqOp, reqMemberKey } from '../../src/requirements/requirements.js';
import { openPage } from '../helpers/minidom.js';
import { office, connectedOffice, flush } from '../helpers/boardoffice.js';
import { Computer } from '../../vendor/multica/test/helpers/plugins.js';

test('opening Requirements stays offline, first enable tries discovery, and no match offers manual setup', async () => {
  const { app, bench, logic, $, click, button, place, calls, doc } = office();
  bench.open('reqs');
  assert.equal($('wbTabs').hidden, false);
  assert.deepEqual(calls, []);
  click(place('issues'));
  await flush();
  assert.equal($('reqBody').hidden, true);
  assert.ok(button('enable'));
  assert.equal(logic.multica.enabled, false);
  click(button('enable'));
  await flush();
  assert.equal(logic.multica.enabled, true);
  app._onLive(logic.snapshot());
  assert.ok(button('pick'));
  click(button('back'));
  click(button('more'));
  click(button('settings'));
  click(button('disable'));
  await flush();
  assert.equal(logic.multica.enabled, false);
  assert.ok(button('enable'));
  app._onLive(logic.snapshot());
  click(place('reqs'));
  assert.equal($('reqBody').hidden, false);
  assert.equal(doc.activeElement.dataset.place, 'reqs');
  bench.close();
  await flush();
  assert.equal($('reqMulticaBody').textContent, '');
  // The office asks what is remembered of the issues while the board is on; that starts nothing on the computer.
  assert.deepEqual(calls.filter((op) => op !== 'glance'), ['begin', 'state', 'toggle', 'detect', 'multica/locate', 'toggle', 'end']);
});

test('initial office loading stays in the stage without reflowing the top bar', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { $ } = openPage();
  const app = new App({ mode: 'plugin' });
  app._waitForOffice();
  app._waitForOffice();
  t.mock.timers.tick(80);
  assert.equal($('stage').querySelector('.co-wait'), null);
  t.mock.timers.tick(40);
  assert.equal($('stage').querySelectorAll('[data-size="screen"]').length, 1);
  assert.equal($('notice').hidden, true);
  assert.equal($('stage').getAttribute('aria-busy'), 'true');
  app._renderProblems({ entities: new Map([['demo', {}]]), problems: [] });
  assert.equal($('stage').querySelector('.co-wait'), null);
  assert.equal($('stage').hasAttribute('aria-busy'), false);
  app._waitForOffice();
  app._finishOfficeWait(false);
  t.mock.timers.tick(500);
  assert.equal($('stage').querySelector('.co-wait'), null);
});

test('a stopped locate cannot ask for trust, launch a CLI, or replace the current screen', async () => {
  const { bench, host, click, button, board, calls } = office();
  let finish;
  host.node.request = async ({ method }) => {
    calls.push(method);
    return new Promise((resolve) => { finish = resolve; });
  };
  host.confirm = async () => { calls.push('confirm'); return { ok: true, confirmed: true }; };
  await board();
  click(button('enable'));
  await flush();
  click(button('stop'));
  await flush();
  finish({ ok: true, result: { ok: true, sources: [{ slot: 'multica', directory: '/demo/bin', fingerprint: 'a'.repeat(64) }] } });
  await flush();
  assert.ok(button('connect'));
  assert.deepEqual(calls.filter((op) => op.includes('/') || op === 'confirm'), ['multica/locate']);
  bench.close();
});

test('demo and standalone windows have no live path; leaving a card revokes its visit', async () => {
  const { app, bench, logic, $, board, calls } = office();
  await board();
  assert.equal(logic.mcRouter.pages.size, 1);
  app.prefs.demo = true;
  app._dataSwitched();
  assert.equal(logic.mcRouter.pages.size, 0);
  assert.equal(bench.visit, null);
  for (const demo of [true, false]) {
    app.prefs.demo = demo;
    if (!demo) app.mode = 'standalone';
    bench.open('reqs');
    assert.ok($('wbTabs').hidden && !$('reqTitle').hidden, 'the requirements alone, with a plain title');
    bench.go('issues');
    assert.equal(bench.visit, null);
    assert.equal(bench.page, 'reqs');
    bench.close();
  }
  assert.deepEqual(calls, ['begin', 'state', 'end']);
});

test('legacy conversation worktrees and new project worktrees retain distinct native desks', async () => {
  const { app, bench, logic, host, board } = office();
  const bindings = [
    { id: 'a', taskId: 'isolated', alias: 'Calendar', kind: 'session' },
    { id: 'b', taskId: 'reserved', alias: 'Check', kind: 'session', pending: true },
    { id: 'c', taskId: 'legacy', alias: 'Project' },
    { id: 'd', taskId: 'verified', alias: 'Worktree', kind: 'task', worktreeBranch: 'topic' },
    { id: 'e', taskId: 'checking', alias: 'Pending', kind: 'task', pending: true, worktreeBranch: 'check' },
  ];
  logic.multica.run = async () => ({ ok: true, enabled: true, connections: [], bindings });
  logic.sessions = { state: 'ok', items: [{ id: 'isolated', kind: 'dialogue', phase: 'running' }] };
  app._onLive(logic.snapshot());
  const opened = [];
  host.observe = {
    openTask: async target => opened.push(target),
    openSession: async target => opened.push(target),
  };
  app.bridge.request = async (op, args) => op === 'open' ? logic.open(args.target) : { ok: true };
  let saved = {};
  app.kvFetch = async (_, opts) => {
    if (!opts) return { ok: true, json: async () => saved };
    saved = JSON.parse(opts.body);
    return { ok: true };
  };
  await board();
  const { panel } = bench.visit;
  assert.equal(panel.statusOf('isolated'), 'running');
  assert.equal(await panel.openTask('isolated'), true);
  assert.equal(await panel.openTask('reserved'), true);
  assert.equal(await panel.openTask('legacy'), true);
  assert.equal(await panel.openTask('verified'), true);
  assert.equal(await panel.openTask('checking'), true);
  assert.equal(await panel.openTask('unbound'), false);
  assert.deepEqual(opened, [{ sessionId: 'isolated' }, { sessionId: 'reserved' }, { taskId: 'legacy' }, { taskId: 'verified' }, { sessionId: 'checking' }]);
  assert.equal(await panel.projectGroup(bindings[1]), false);
  assert.equal(await panel.projectGroup(bindings[4]), false);
  assert.equal(await panel.projectGroup({ taskId: 'unbound', alias: 'Other' }), false);
  assert.equal(await panel.projectGroup(bindings[0]), true);
  assert.equal(panel.grouped('isolated'), true);
  assert.deepEqual(saved.requirements.map(q => q.members), [[reqMemberKey('session:isolated')]]);
  assert.equal(await panel.projectGroup(bindings[3]), true);
  assert.deepEqual(saved.requirements.flatMap(q => q.members).sort(), [reqMemberKey('session:isolated'), reqMemberKey('task:verified')].sort());
  bench.close();
  assert.equal(await panel.openTask('isolated'), false);
});

test('retrying a failed desk projection saves the same local group without a second task', async () => {
  const { app, calls } = office();
  let failures = 1;
  let saved = {};
  app.bridge.request = async () => ({ ok: true });
  app.kvFetch = async (_, opts) => {
    if (!opts) return { ok: true, json: async () => saved };
    if (failures--) return { ok: false, status: 507 };
    saved = JSON.parse(opts.body);
    return { ok: true };
  };
  assert.equal(await app._makeReq('task:task-7', 'Review'), false);
  assert.equal(app._inReq('task:task-7'), false);
  const id = app.reqs[0].id;
  assert.equal(await app._makeReq('task:task-7', 'Review'), true);
  assert.equal(app._inReq('task:task-7'), true);
  assert.deepEqual(saved.requirements.map((q) => q.id), [id]);
  assert.deepEqual(calls, []);
});

test('window teardown owns focus, a new visit cannot revive old results and source changes dispose notices', async () => {
  const { app, bench, $, board, doc } = office();
  await board();
  const previous = bench.visit.panel;
  previous.message('Ready', 'success');
  const stack = [...previous.feedback.stacks.values()][0];
  assert.ok(stack);
  stack.rows[0].button.focus();
  bench.close();
  assert.ok(stack.disposed);
  assert.equal($('reqMulticaBody').children.length, 0);
  assert.ok(!$('reqLayer').contains(doc.activeElement));
  await board();
  const current = bench.visit.panel;
  assert.notEqual(previous, current);
  previous.message('Stale');
  current.message('New');
  const second = [...current.feedback.stacks.values()][0];
  assert.equal(second.rows.length, 1);
  assert.equal(second.rows[0].title, 'New');
  app._motionPreference(false);
  assert.equal(second.reduced, false);
  app._motionPreference(true);
  assert.equal(second.reduced, true);
  app.prefs.demo = true;
  app._dataSwitched();
  assert.ok(second.disposed);
  assert.equal(bench.visit, null);
  assert.equal($('reqMulticaBody').children.length, 0);
});

test('only entering the connected Multica window reads the first assigned page, including after a quick reopen', async () => {
  const { app, bench, logic, host, $, click, button, board, place, calls } = office();
  const c = { id: '1'.repeat(32), name: 'Sample', user: 'Alex', workspace: 'Lab', web: 'https://board.example',
    api: 'https://api.example', profile: null, directory: '/demo/bin', fingerprint: 'b'.repeat(64),
    actorId: '01010101-1111-4111-8111-111111111111', workspaceId: '02020202-2222-4222-8222-222222222222',
    capabilities: { list: true, get: true, comments: true } };
  const item = { id: '03030303-3333-4333-8333-333333333333', key: 'LAB-7', title: 'Current issue', mine: true,
    status: 'todo', priority: 'medium', project: 'Calendar' };
  const reply = title => ({ ok: true, result: { ok: true, items: [{ ...item, title }], hasMore: false, nextOffset: 1 } });
  await host.fs({ op: 'write', content: JSON.stringify({ version: 1, enabled: true, active: c.id,
    connections: [c], bindings: [], protectedIds: [] }) });
  const reads = [];
  let finish;
  host.node.request = async ({ method, params }) => {
    reads.push({ method, params });
    if (reads.length === 1) return new Promise(resolve => { finish = resolve; });
    return reply(item.title);
  };
  const state = await logic.multica.run('state', {}, { viewId: 'office', live: () => true });
  assert.ok(state.enabled);
  app._onLive(logic.snapshot());
  bench.open('reqs');
  await flush();
  assert.ok(bench.visit.panel.state, 'its pages are known');
  assert.equal(reads.length, 0);
  click(place('issues'));
  await flush();
  assert.equal(reads.length, 1);
  bench.close();
  assert.equal(bench.visit, null, 'a read is no reason to stay');
  await board();
  assert.equal(reads.length, 1);
  assert.equal(bench.visit.panel.busy?.op, 'list');
  finish(reply('Late issue'));
  await flush();
  assert.equal(reads.length, 2);
  assert.equal(calls.filter(op => op === 'list').length, 2);
  for (const { method, params } of reads) {
    assert.equal(method, 'multica/list');
    assert.equal(params.actorId, c.actorId);
    assert.equal(params.workspaceId, c.workspaceId);
    assert.equal(params.offset, 0);
    assert.ok(!Object.hasOwn(params, 'scope'));
  }
  assert.match(button('detail').textContent, /Current issue/);
  assert.doesNotMatch($('reqMulticaBody').textContent, /Late issue/);
  app._onLive(logic.snapshot());
  click(button('more'));
  click(button('settings'));
  click(button('issues'));
  await flush();
  assert.equal(reads.length, 2);
  bench.close();
});

test('returning to a loaded board and reopening its discussion make no worker calls until refresh', async () => {
  const { bench, logic, host, $, click, button, board } = office();
  const c = { id: '1'.repeat(32), name: 'Sample', user: 'Alex', workspace: 'Lab', web: 'https://board.example',
    api: 'https://api.example', profile: null, directory: '/demo/bin', fingerprint: 'b'.repeat(64),
    actorId: '01010101-1111-4111-8111-111111111111', workspaceId: '02020202-2222-4222-8222-222222222222',
    capabilities: { list: true, get: true, comments: true, directory: false } };
  const item = { id: '03030303-3333-4333-8333-333333333333', key: 'LAB-7', title: 'Current issue', mine: true,
    status: 'todo', priority: 'medium', project: 'Calendar' };
  await host.fs({ op: 'write', content: JSON.stringify({ version: 1, enabled: true, active: c.id,
    connections: [c], bindings: [], protectedIds: [] }) });
  const reads = [];
  host.node.request = async ({ method, params }) => {
    reads.push(method);
    assert.ok(!('preferCache' in params));
    const response = method === 'multica/list' ? { items: [item], hasMore: false, nextOffset: 1 } :
      params.resume ? { issue: item, comments: [{ author: 'Sam', body: 'Discussion sample' }] } :
      { issue: { ...item, body: 'Description ' + reads.length }, deferred: true };
    return { ok: true, result: { ok: true, ...response } };
  };
  const tap = async el => { assert.ok(el); click(el); await flush(); };
  const content = () => $('reqMulticaBody').textContent;
  await board();
  await tap(button('detail'));
  assert.match(content(), /Description 2/);
  assert.match(content(), /Discussion sample/);
  assert.deepEqual(reads, ['multica/list', 'multica/detail', 'multica/detail']);
  await tap(button('back'));
  await tap(button('detail'));
  assert.equal(reads.length, 3);
  bench.close();
  await flush();
  await board();
  assert.match(content(), /缓存于/);
  await tap(button('detail'));
  assert.match(content(), /Discussion sample/);
  assert.match(content(), /Description 2/);
  assert.equal(reads.length, 3);
  assert.doesNotMatch(JSON.stringify(logic.snapshot()), /Discussion sample|Description 2/);
  await tap(button('detail-more'));
  await tap(button('refresh-issue'));
  assert.equal(reads.length, 5);
  assert.match(content(), /Description 4/);
  await tap(button('back'));
  await tap(button('list'));
  assert.equal(reads.length, 6);
  assert.doesNotMatch(content(), /缓存于/);
  bench.close();
});

test('a revoked board read closes the other view without putting issue data on the office broadcast', async () => {
  const { app, bench, logic, $, board } = office();
  const marker = 'Local sample body';
  logic.multica.run = async (op,p,ctx) => {
    if (ctx.viewId === 'side') return { ok:false, error:'ACTOR_CHANGED' };
    if (op === 'state') return {ok:true,enabled:true,active:'a',connections:[
      {id:'a',name:'Demo',user:'A',workspace:'QA',capabilities:{list:true,get:true}}],bindings:[]};
    if (op === 'list') return {ok:true,items:[{id:'sample',title:marker,key:'DEMO-1',mine:true,status:'todo'}]};
    throw Error('unexpected ' + op);
  };
  await board();
  const previous = bench.visit.panel;
  assert.ok($('reqMulticaBody').textContent.includes(marker));
  const ticket = { viewId:'side', nonce:'ab'.repeat(16) };
  logic.views.set('side', { visible:true, lastSeen:Date.now() });
  await logic.mcRouter.handle({...ticket,op:'begin'},'app');
  const result = await logic.mcRouter.handle({...ticket,op:'detail',seq:1},'app');
  assert.equal(result.error,'ACTOR_CHANGED');
  const snap = logic.snapshot();
  assert.equal(snap.multica.source,'side');
  assert.ok(!JSON.stringify(snap).includes(marker));
  app._onLive(snap);
  assert.equal(previous.live,false);
  assert.equal($('reqMulticaBody').textContent,'');
  assert.equal(bench.page,'reqs');
  bench.close();
});

test('a restarted office can open its accepted task without observation and without resending', async () => {
  const {app,bench,logic,host,click,button,board}=office();
  const b={id:'1'.repeat(32),alias:'Sample',taskId:'sample-received',kind:'task',project:'Demo',
    preparing:false,pending:true,projectPath:'/sample/project',requestKey:'2'.repeat(32),
    placement:{project:'unsupported',cwd:'unsupported'}};
  await host.fs({op:'write',content:JSON.stringify({version:1,enabled:true,active:'',connections:[],bindings:[b],protectedIds:[b.taskId]})});
  let opened=0, sent=0;
  host.tasks={
    capabilities:async()=>({operations:['open']}),
    open:async args=>{assert.deepEqual(args,{taskId:b.taskId});opened++;return{opened:true,...args}},
  };
  host.targets={send:async()=>{sent++;throw Error('unexpected send')}};
  app.bridge.request=async(op,args)=>op==='open'?logic.open(args.target):{ok:true};
  await board();
  click(button('links'));click(button('link'));
  assert.ok(button('open')&&button('verify-project')&&!button('dispatch'));
  click(button('verify-project'));await flush();
  click(button('open'));await flush();
  assert.equal(opened,1);assert.equal(sent,0);
  assert.equal((await logic.open({kind:'session',sessionId:'other-task'})).ok,false);
  assert.equal((await logic.open({kind:'session',sessionId:b.taskId,deviceId:'other-computer'})).ok,false);
  assert.equal(opened,1);
  host.tasks.open=async()=>({opened:true,taskId:'other-task'});
  assert.equal((await logic.open({kind:'session',sessionId:b.taskId})).ok,false);
  host.tasks.capabilities=async()=>{logic.multica.data.enabled=false;return{operations:['open']}};
  host.tasks.open=async()=>{opened++;throw Error('revoked')};
  assert.equal((await logic.open({kind:'session',sessionId:b.taskId})).ok,false);
  assert.equal(opened,1);
  bench.close();
});

test('no way out of the window drops an unsent new issue, even during a pending read; the other data asks first', async () => {
  for (const leave of ['reqs', 'reqClose', 'wbSize']) {
    const { app, bench, logic, $, click, put, button, place, board, doc } = office();
    let finish, lists = 0, writes = 0;
    logic.multica.run = async (op) => {
      if (op === 'state') return { ok: true, enabled: true, active: 'a', connections: [{ id: 'a', name: 'Demo', user: 'A', workspace: 'Lab',
        capabilities: { list: true, get: true, create: true } }], bindings: [] };
      if (op === 'list') return ++lists === 1 ? { ok: true, items: [] } : new Promise(r => { finish = r; });
      if (op === 'create') writes++;
      return { ok: false, error: 'UNSUPPORTED' };
    };
    await board();
    const root = $('reqMulticaBody'), find = s => root.querySelector(s);
    const { panel } = bench.visit;
    click(button('create')); await flush();
    put(find('[data-field="create-title"]'), 'Local text');
    assert.ok(find('.mc-split').inert, 'the board behind the sheet takes no clicks');
    click(button('more')); click(find('.mc-pop [data-mc="list"]')); await flush();
    assert.ok(finish, 'the top bar stays usable beside the sheet');
    click(leave === 'reqs' ? place('reqs') : $(leave));
    assert.equal(find('.co-note-actions button'), null, 'nothing is asked');
    assert.equal(panel, bench.visit.panel, 'the panel is still there');
    await board();
    assert.equal(find('[data-field="create-title"]').value, 'Local text');
    // The demo has another panel: there it would be lost.
    app._toggleDemo();
    assert.equal(app.prefs.demo, false);
    assert.equal(find('[data-field="create-title"]').value, 'Local text');
    assert.equal(panel.busy, null, 'the read was stopped to ask');
    assert.equal(doc.activeElement, find('.co-note-actions button'));
    click(find('.co-note-actions [data-emphasis]'));
    finish({ ok: true, items: [{ id: '03030303-3333-4333-8333-333333333333', key: 'LAB-1', title: 'Late', mine: true, status: 'todo' }] }); await flush();
    assert.equal(app.prefs.demo, true);
    assert.equal(bench.visit, null);
    assert.equal(root.textContent, '');
    assert.equal($('reqMulticaBar').textContent, '');
    assert.equal(writes, 0);
    assert.equal(bench.size, '');
    app._clockBack();
  }
});

test('a changed description is kept until it is explicitly discarded', async () => {
  const { app, bench, logic, $, click, put, place, board, doc } = office();
  const row = { id: '03030303-3333-4333-8333-333333333333', key: 'LAB-1', title: 'Desk lamp', mine: true, status: 'todo', updated: '2026-12-01T10:00:00Z' };
  const ops = [];
  logic.multica.run = async (op) => {
    ops.push(op);
    if (op === 'state') return { ok: true, enabled: true, active: 'a', connections: [{ id: 'a', name: 'Demo', user: 'A', workspace: 'Lab',
      capabilities: { list: true, get: true, description: true, directory: false } }], bindings: [] };
    if (op === 'list') return { ok: true, items: [row] };
    if (op === 'detail') return { ok: true, issue: { ...row, body: 'Old text', facts: {} }, editable: [] };
    return { ok: false, error: 'UNSUPPORTED' };
  };
  await board();
  const root = $('reqMulticaBody'), find = s => root.querySelector(s);
  click(find('[data-mc="detail"]')); await flush();
  click(find('[data-mc="desc-edit"]'));
  const box = find('[data-field="desc-body"]');
  assert.equal(box.value, 'Old text');
  put(box, ' and more');
  click(place('reqs'));
  click(place('issues'));
  assert.equal(find('[data-field="desc-body"]').value, 'Old text and more');
  click($('reqClose'));
  app._toggleDemo();
  assert.ok(bench.size === 'dock' && bench.page === 'board', 'what is asked about is on show again');
  assert.match(root.textContent, /描述的修改还没有保存/);
  assert.equal(doc.activeElement, find('.co-note-actions button'));
  click(find('.co-note-actions button')); await flush();
  assert.equal(app.prefs.demo, false);
  assert.equal(find('[data-field="desc-body"]').value, 'Old text and more');
  app._toggleDemo();
  click(find('.co-note-actions [data-emphasis]')); await flush();
  assert.equal(app.prefs.demo, true);
  assert.equal(bench.visit, null);
  assert.ok(!ops.includes('edit'), 'nothing was written');
  app._clockBack();
});

test('existing links appear before desks arrive without exporting the issue, duplicating a member or undoing removal', async () => {
  const v = await connectedOffice();
  const { app, bench, logic, binding, $, click, button, place } = v;
  await v.state();
  assert.equal(v.reads.length,0);
  assert.equal(v.writes,1);
  assert.equal(v.store.keep,1);
  assert.deepEqual(v.store.requirements.map(q=>q.name), [binding.alias]);
  assert.deepEqual(v.store.requirements[0].members,[reqMemberKey('task:'+binding.taskId)]);
  assert.doesNotMatch(JSON.stringify(v.store),/desk-abcd|LAB-7|Confidential|03030303|board\.example/);
  assert.doesNotMatch(JSON.stringify(logic.snapshot().multica),/desk-abcd|LAB-7|Local calendar/);
  app._onLive(logic.snapshot());
  await flush();
  assert.equal(app.liveReqs[0].name,binding.alias);
  await v.board();
  click(button('links'));
  assert.ok(button('open-link'));
  click(button('open-link'));
  await flush();
  assert.deepEqual(v.opened,[binding.taskId]);
  assert.equal(bench.visit.panel.selected,null);
  click(button('link'));
  assert.equal(button('group').disabled,true);
  click(place('reqs'));
  assert.match($('reqBody').textContent,/Local calendar/);
  assert.equal($('reqList').querySelector('.wb-link').textContent, 'LAB-7');
  assert.equal($('reqList').querySelector('.req-name').textContent, binding.alias);
  app._reqOp({ kind:'remove', id:app.liveReqs[0].id });
  await app._reqsSaved();
  bench.close();
  await v.board();
  assert.deepEqual(v.store.requirements,[]);
  assert.equal(v.writes,2);
  bench.close();
});

test('what is linked and chosen in the plugin that has only the board is there in the office, and the other way round', async () => {
  const v = await connectedOffice();
  const { app, logic, host, row, binding, c, $, button } = v;
  const computer = new Computer();
  computer.time = Date.now();
  computer.attach('office-buddies', host, logic.multica);
  const alone = computer.install('multica-workbench', { connections: [{ ...c, id: '2'.repeat(32) }] });
  await alone.start();
  const rounds = async () => {
    for (let i = 0; i < 4; i++) for (const service of [alone.service, logic.multica]) await service.common.meet();
    app._onLive(logic.snapshot());
    for (let i = 0; i < 10; i++) await flush();
  };
  const other = { ...row, id: '05050505-5555-4555-8555-555555555555', key: 'LAB-8', title: 'Another one' };
  host.node.request = async () => ({ ok: true, result: { ok: true, items: [row, other], hasMore: false, nextOffset: 2 } });
  await v.board();
  for (let i = 0; i < 10; i++) await flush();
  const linked = () => $('reqMulticaBody').querySelectorAll('.mc-linked [data-mc="open-link"]').length;
  assert.equal(linked(), 1);
  await rounds();
  assert.deepEqual(alone.links(), ['LAB-7 ' + binding.taskId], 'what the office had linked before');
  const { rev } = logic.snapshot().multica;
  await alone.service.update((d) => ({ ...d, bindings: [...d.bindings, { ...binding, id: '4'.repeat(32), taskId: 'desk-efgh', alias: 'Second desk', issueId: other.id, key: other.key, connectionId: d.connections[0].id }] }));
  await rounds();
  assert.equal(linked(), 2, 'the open window shows it');
  assert.deepEqual(v.store.requirements.map((q) => q.name), [binding.alias, 'Second desk']);
  assert.ok(logic._mcPrivate('desk-efgh'), 'and it stays out of summaries');
  assert.equal(logic.snapshot().multica.rev, rev, 'what the windows show is not over');
  assert.doesNotMatch(JSON.stringify(logic.snapshot().multica), /desk-efgh|LAB-8|Second desk/);
  assert.ok(button('detail'));
  await alone.unlink('desk-efgh');
  assert.equal((await logic.multica.run('chatAsk', { when: 'all' }, { viewId: 'office', page: true, live: () => true })).ok, true);
  await rounds();
  assert.equal(linked(), 1);
  assert.deepEqual(v.store.requirements.map((q) => q.name), [binding.alias, 'Second desk'], 'a requirement stays the owner’s');
  assert.equal(alone.data().chat, 'all');
  v.bench.close();
});

test('binding from the live panel creates one local requirement and unlinking preserves it', async () => {
  const v = await connectedOffice();
  const { app, bench, host, binding, $, click, button, put, fire } = v;
  v.kept.bindings = [];
  await v.save();
  host.targets = {
    list: async ({targetKind}) => ({targets:targetKind === 'task' ? [{kind:'task',id:binding.taskId,label:'Work item'}] : []}),
    resolve: async ({target}) => ({...target,label:'Work item'}),
  };
  await v.board();
  click(button('detail')); await flush();
  click(button('bind')); await flush();
  const field = key => $('reqMulticaBody').querySelector('[data-field="'+key+'"]');
  put(field('alias'),binding.alias);
  field('taskId').value = '0'; fire(field('taskId'),'change');
  click(button('review')); click(button('dispatch')); await flush();
  assert.equal(app.liveReqs.length,1, $('reqMulticaBody').textContent);
  assert.equal(app.liveReqs[0].name,binding.alias);
  assert.equal(button('group').disabled,true);
  click(button('unbind')); await flush();
  assert.equal(v.store.requirements[0].name,binding.alias);
  assert.equal(app.liveReqs.length,1);
  assert.equal(v.reads.filter(name=>name==='multica/edit').length,0);
  bench.close();
});

test('a failed local projection can recover on next read without re-delivery or overwriting a competing group', async () => {
  const v = await connectedOffice();
  v.refuse = true;
  assert.equal((await v.state()).bindings[0].taskId, v.binding.taskId);
  assert.equal(v.store.requirements,undefined);
  v.refuse = false;
  v.store.requirements = [{id:'group1', color:'teal', name:'Chosen', members:[reqMemberKey('task:'+v.binding.taskId)], createdAt:1}];
  await v.state();
  assert.deepEqual(v.store.requirements.map(q=>q.name),['Chosen']);
  assert.equal(v.writes,2);
  await v.state();
  assert.equal(v.writes,2);
  assert.deepEqual(v.reads,[]);
});

test('an existing linked task can open by the same local session ID only when task navigation is unavailable', async () => {
  const v = await connectedOffice();
  await v.state();
  const id = v.binding.taskId;
  const open = () => v.logic.open({ kind:'task',taskId:id });
  const sessions = [];
  v.host.observe.openSession = async ({sessionId}) => { sessions.push(sessionId); return { opened:true,sessionId }; };
  v.host.observe.openTask = async () => { throw Object.assign(Error(),{code:'TARGET_UNAVAILABLE'}); };
  assert.deepEqual(await open(),{ok:true});
  v.host.observe.openTask = async () => ({ok:false,errorCode:'PERMISSION_DENIED'});
  assert.equal((await open()).ok,false);
  v.host.observe.openTask = async () => ({opened:true,taskId:'other'});
  assert.equal((await open()).ok,false);
  delete v.host.observe.openTask;
  assert.equal((await open()).ok,true);
  assert.equal((await v.logic.open({kind:'task',taskId:'unrelated'})).ok,false);
  assert.deepEqual(sessions,[id,id]);
});

test('an off-page link opens its issue and returns to the same local draft with no board mutation', async () => {
  const v = await connectedOffice();
  const { bench, logic, host, binding, $, button, click, put, row } = v;
  const seen = [];
  host.node.request = async ({ method, params }) => {
    seen.push(method);
    if (method === 'multica/list') return { ok:true, result:{ ok:true, items:[], hasMore:false, nextOffset:0 } };
    assert.equal(method, 'multica/detail');
    assert.equal(params.issueId, row.id);
    return { ok:true, result:{ ok:true, issue:{ ...row, body:'Sample body' } } };
  };
  await v.board();
  click(button('links'));
  click(button('link'));
  const draft = () => $('reqMulticaBody').querySelector('[data-field="draft"]');
  put(draft(), 'Local only');
  click(button('linked-issue'));
  await flush();
  assert.match($('reqMulticaBody').textContent, /Sample body/);
  assert.equal(bench.visit.panel.page, 'issues');
  click(button('back'));
  assert.equal(bench.visit.panel.selected.id, binding.id);
  assert.equal(draft().value, 'Local only');
  assert.deepEqual(seen, ['multica/list', 'multica/detail']);
  const stale = await logic.multica.run('detail', { connectionId: binding.connectionId,
    issueId: binding.issueId, bindingId: 'e'.repeat(32) }, { viewId:'other', live:()=>true });
  assert.equal(stale.error, 'STALE');
  assert.equal(seen.length, 2);
  bench.close();
});

test('a chat-originated board change prompts a refresh without discarding the local draft', async () => {
  const v = await connectedOffice();
  await v.board();
  v.click(v.button('links'));
  v.click(v.button('link'));
  const draft = v.$('reqMulticaBody').querySelector('[data-field="draft"]');
  v.put(draft,'Review in progress');
  v.logic.boardRevision++;
  v.app._onLive(v.logic.snapshot());
  await flush();
  assert.ok(draft.isConnected);
  assert.equal(draft.value, 'Review in progress');
  assert.match(v.$('reqMulticaBody').textContent, /看板可能有更新/);
  assert.doesNotMatch(JSON.stringify(v.logic.snapshot()), /Review in progress/);
  v.bench.close();
});

test('a requirement opens the bound issue without listing the board, then restores focus, scroll and cached external numbers', async () => {
  const v = await connectedOffice();
  const { app, bench, logic, host, binding, $, button, click, row } = v;
  const refs = [{source:'Tracker', key:'EXT-77', id:'1345', url:'https://example.test/t/1345'}];
  const reads = [];
  host.node.request = async ({ method, params }) => {
    reads.push(params.numbersOnly ? 'numbers' : 'issue');
    assert.equal(method, 'multica/detail');
    assert.equal(params.issueId, row.id);
    return {ok:true,result:{ok:true,issue:{...row, body:'A sample description',facts:{references:refs}}}};
  };
  await v.state();
  app._onLive(logic.snapshot());
  await flush();
  bench.open('reqs');
  await flush();
  const jump = () => $('reqList').querySelector('[data-role="board-issue"]');
  assert.match(jump().textContent, /LAB-7/);
  await flush();
  assert.match($('reqList').textContent, /EXT-77.*1345/);
  assert.deepEqual(reads, ['numbers']);
  assert.doesNotMatch(JSON.stringify(v.store), /EXT-77|1345|LAB-7|Confidential/);
  assert.doesNotMatch((await host.fs({ op: 'read' })).content, /A sample description|example.test\/t/);
  $('reqBody').scrollTop = 111;
  click(jump());
  await flush();
  assert.equal(bench.visit.panel.detail.issue.id, binding.issueId);
  assert.deepEqual(reads, ['numbers','issue']);
  click(button('back'));
  await flush();
  assert.equal(bench.page,'reqs');
  assert.equal($('reqBody').scrollTop,111);
  assert.equal(jump().ownerDocument.activeElement,jump());
  assert.deepEqual(reads, ['numbers','issue']);
  bench.close();
  await flush();
  assert.equal(logic.mcRouter.pages.size,0);
  bench.open('reqs');
  await flush();
  assert.match($('reqList').textContent, /EXT-77/);
  assert.deepEqual(reads, ['numbers','issue']);
  bench.close();
});

test('sidebar runs through the app-only tool; a missing receipt is never turned into a second task', async () => {
  const calls = [];
  const results = new Map();
  const host = { send: async (m) => { results.set(m.callId, m.result); } };
  const page = new LogicPage(host, { postMessage: () => assert.fail('unexpected broadcast') }, { now: () => 10, setTimeout: () => 0 });
  page.views.set('side', { visible: true, lastSeen: 10 });
  let attempts = 0;
  page.multica.run = async (op, payload, ctx) => {
    assert.equal(ctx.viewId, 'side');
    assert.ok(ctx.callId);
    if (op === 'start') attempts++;
    return { ok: true, privateDetail: 'Only in this response' };
  };
  const app = { async callServerTool({ name, arguments: args }, budget) {
    assert.equal(name, MULTICA_TOOL);
    assert.equal(budget.timeout, budget.maxTotalTimeout);
    if (args.op === 'start') assert.ok(budget.timeout > 90000);
    const callId = String(calls.push(args.op));
    await page.onToolCall({ type: 'tool-call', tool: name, callId, args });
    if (args.op === 'start') throw new Error('lost result');
    return results.get(callId);
  } };
  const link = new MulticaLink({ viewId: 'side', app });
  assert.equal((await link.request('detail')).privateDetail, 'Only in this response');
  assert.ok(!JSON.stringify(page.snapshot()).includes('Only in this response'));
  assert.equal((await link.request('start')).error, 'DELIVERY_UNCERTAIN');
  assert.equal(attempts, 1);
  link.close();
  assert.deepEqual(calls, ['begin', 'detail', 'start', 'end']);
});

test('a concurrent local grouping takes precedence over a board projection', () => {
  const previouslyGrouped = applyReqOp([], { kind: 'add', id: 'test1', name: 'Planning', members: ['task:11'] });
  const result = applyReqOp(previouslyGrouped, { kind: 'add', id: 'test2', name: 'Checks', members: ['task:11'], onlyUnassigned: true });
  assert.equal(result, previouslyGrouped);
  assert.deepEqual(result[0].members, [reqMemberKey('task:11')]);
});

test('a privacy change invalidates cached recaps and removes protected titles from exports', () => {
  const page = new LogicPage({ host: { call: async () => ({}) }, send: async () => ({}) }, { postMessage() {} }, { setTimeout: () => 0 });
  const id = 'local-1';
  page.projects.set('/example', { path: '/example', name: 'Example', state: 'ok', tasks: [{id, title:'Sensitive',status:'running'}] });
  page.summaries.get = () => ({summary:'Visible until protected'});
  assert.equal(page.recapOf(id)?.text, 'Visible until protected');
  const rev = page.snapshot().summaryRevision;
  page.multica.changed(id);
  assert.equal(page.recapOf(id), undefined);
  assert.ok(page.snapshot().summaryRevision > rev);
  assert.equal(page.snapshot().projects.items[0].tasks[0].hideInPhoto, true);
});

test('the two tools for chats read and change the board through the logic page; other windows hear of a change, and of a lost access', async () => {
  const v = await connectedOffice();
  const { logic, host, row, reads } = v;
  const replies = new Map(), dialogs = [];
  host.send = async (m) => { replies.set(m.callId, m); };
  host.confirm = async (a) => { dialogs.push(a); return { ok: true, confirmed: true }; };
  let last = 0;
  const chat = async (tool, args) => {
    const callId = 'chat-' + ++last;
    await logic.onToolCall({ type: 'tool-call', tool, args, callId });
    return replies.get(callId).result.structuredContent;
  };
  host.node.request = async ({ method }) => {
    reads.push(method);
    const issue = { ...row, updated: '2026-12-01T10:00:00Z', body: 'Confidential body', facts: {} };
    return { ok: true, result: method === 'multica/edit' ? { ok: true, issue: { ...issue, title: 'New' } } : { ok: true, issue, editable: ['title'], available: [], items: [row], comments: [] } };
  };
  await v.state();
  logic.multica.data.connections[0].capabilities.search = true;
  const before = logic.snapshot().multica;
  const seen = await chat(BOARD_READ, { action: 'issue', key: row.key });
  assert.equal(seen.ok, true);
  assert.deepEqual([dialogs.length, logic.snapshot().multica.boardRevision], [0, before.boardRevision], 'reading asks nobody and changes nothing');
  assert.equal((await chat(BOARD_WRITE, { key: row.key, review: seen.review, title: 'New' })).ok, true);
  assert.equal(dialogs.length, 1);
  assert.deepEqual([logic.snapshot().multica.boardRevision, logic.snapshot().multica.rev], [before.boardRevision + 1, before.rev]);
  host.node.request = async () => ({ ok: true, result: { ok: false, error: 'AUTH_REQUIRED' } });
  assert.equal((await chat(BOARD_READ, { action: 'issue', key: row.key })).ok, false);
  assert.ok(logic.snapshot().multica.rev > before.rev, 'what the windows show is over');
});
