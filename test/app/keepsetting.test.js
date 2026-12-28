// How long the conversation area keeps finished or idle conversations, a setting under More.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LogicPage } from '../../src/logic.js';
import { runViewTool } from '../../src/host/viewtool.js';
import { KV_LOCK } from '../../src/host/kvstore.js';
import { buildModel, STANDALONE_KEEP, STANDALONE_KEEP_IDS, STANDALONE_KEEP_DEFAULT, standaloneKeepId, standaloneKeepMs } from '../../src/office/model.js';
import { MORE_ITEMS, chipTip, menuItem, keepItems } from '../../src/ui/tips.js';
import { makeT, hasString } from '../../src/shared/i18n.js';
import { App, prefsFromStore, prefsToStore } from '../../src/app.js';

const NOW = Date.parse('2026-12-14T06:00:00Z');
const H = 3600 * 1000;
const D = 24 * H;
const iso = (ms) => new Date(ms).toISOString();
const tool = (obj) => ({ content: [{ type: 'text', text: JSON.stringify(obj) }] });
const dlg = (id, ago, extra = {}) => ({ id, status: 'active', workspaceKind: 'dialogue', source: 'desktop', messageCount: 20, lastActivityAt: iso(NOW - ago), title: id, ...extra });

test('the choices: 1 hour, 12 hours (the default), 24 hours, 7 days; anything else is the default', () => {
  assert.deepEqual(STANDALONE_KEEP_IDS, ['1h', '12h', '24h', '7d']);
  assert.equal(STANDALONE_KEEP_DEFAULT, '12h');
  assert.deepEqual(STANDALONE_KEEP_IDS.map((k) => STANDALONE_KEEP[k] / H), [1, 12, 24, 168]);
  for (const odd of [undefined, null, '', '6h', '12H', ' 12h', 12, true, {}, ['7d'], 'constructor', '__proto__']) {
    assert.equal(standaloneKeepId(odd), null, String(odd));
    assert.equal(standaloneKeepMs(odd), 12 * H, String(odd));
  }
  assert.equal(standaloneKeepMs('7d'), 7 * D);
});

test('kept with the switches once picked, read back as picked; an unknown value stored is the default', () => {
  const defaults = { xmas: true, demo: false, hideQuiet: false, order: [], lang: null, style: 'open', styleChosen: false, seen: [], keepStandalone: null };
  const fresh = prefsFromStore({}, defaults);
  assert.equal(fresh.keepStandalone, null, 'never picked');
  assert.ok(!('keepStandalone' in prefsToStore(fresh)), 'never picked: not saved, so a later default reaches it');
  for (const k of STANDALONE_KEEP_IDS) {
    const saved = prefsToStore({ ...fresh, keepStandalone: k });
    assert.equal(saved.keepStandalone, k);
    const back = prefsFromStore(JSON.parse(JSON.stringify(saved)), defaults);
    assert.equal(back.keepStandalone, k, `${k} read back`);
    assert.equal(prefsToStore({ ...back, xmas: false }).keepStandalone, k, `${k} kept when another switch is saved`);
  }
  for (const odd of ['2h', '', 12, null, { h: 1 }]) {
    const p = prefsFromStore({ keepStandalone: odd, xmas: false }, defaults);
    assert.equal(p.keepStandalone, null, String(odd));
    assert.equal(standaloneKeepMs(p.keepStandalone), 12 * H, `${String(odd)}: 12 hours`);
    assert.equal(p.xmas, false, 'the other switches are still read');
  }
});

test('under More, after the office style: its item shows the choice and has more behind it; its list checks the choice, 12 hours marked default', () => {
  assert.ok(MORE_ITEMS.indexOf('keepStandalone') > MORE_ITEMS.indexOf('styleToggle'));
  const zh = makeT('zh-CN');
  const en = makeT('en');
  const item = menuItem('keepStandalone', {}, zh);
  assert.deepEqual({ label: item.label, role: item.role, state: item.state, more: item.more }, { label: '零散会话保留', role: 'menuitem', state: '12 小时', more: true });
  assert.equal(menuItem('keepStandalone', { keep: '7d' }, zh).state, '7 天');
  assert.equal(menuItem('keepStandalone', { keep: '1h' }, en).state, '1 hour');
  assert.equal(menuItem('keepStandalone', { keep: 'nope' }, en).state, '12 hours', 'unknown: the default');
  const list = keepItems('24h', zh);
  assert.deepEqual(list.map((x) => [x.id, x.label, x.role, x.checked, x.state]), [
    ['keep:1h', '1 小时', 'menuitemradio', false, ''],
    ['keep:12h', '12 小时（默认）', 'menuitemradio', false, ''],
    ['keep:24h', '24 小时', 'menuitemradio', true, '当前'],
    ['keep:7d', '7 天', 'menuitemradio', false, ''],
  ]);
  assert.deepEqual(keepItems(null, en).map((x) => [x.label, x.checked]), [['1 hour', false], ['12 hours (default)', true], ['24 hours', false], ['7 days', false]]);
});

test('the "?" says, in two short lines, what it does and that only the shared desks follow it, in both languages', () => {
  const zh = chipTip('keepStandalone', { keep: '12h' }, makeT('zh-CN'));
  assert.equal(zh.title, '做完或空闲的零散会话保留多久');
  assert.equal(zh.body, '只管零散会话；定时任务做完 15 分钟就走。');
  const en = chipTip('keepStandalone', { keep: '7d' }, makeT('en'));
  assert.equal(en.title, 'How long done or idle chats stay');
  assert.equal(en.body, 'Only the other conversations. Scheduled tasks leave 15 minutes after they are done.');
  assert.ok(Array.from(zh.title + zh.body).length <= 40, 'short');
  assert.ok((en.title + en.body).length <= 120, 'short');
  for (const lang of ['zh-CN', 'en']) {
    for (const k of ['keep', 'keep_title', 'tip_keep', 'tip_now_keep', 'tip_click_keep', ...STANDALONE_KEEP_IDS.flatMap((x) => ['keep_' + x, 'keepShort_' + x])]) assert.ok(hasString(lang, k), `${lang} ${k}`);
  }
});

test('picking a choice: the office follows, it is saved, and the full page tells the logic page (the title-bar view\'s write does it)', async () => {
  for (const mode of ['plugin', 'app']) {
    const saved = [];
    const sent = [];
    let ingested = 0;
    const ctx = {
      mode,
      prefs: { keepStandalone: null },
      snapshot: { v: 1 },
      _ingest: () => ingested++,
      _renderChrome: () => {},
      _savePrefs: async (...keys) => saved.push(keys),
      _tellSaved: App.prototype._tellSaved,
      bridge: { request: (type) => sent.push(type) },
    };
    await App.prototype._setKeep.call(ctx, '7d');
    assert.equal(ctx.prefs.keepStandalone, '7d');
    assert.equal(ingested, 1, 'the office again, with the new keep');
    assert.deepEqual(saved, [['keepStandalone']], 'only that field');
    assert.deepEqual(sent, mode === 'plugin' ? ['prefs'] : [], mode);
    await App.prototype._setKeep.call(ctx, '6h');
    assert.equal(ctx.prefs.keepStandalone, '7d', 'not a choice: nothing changes');
    assert.equal(saved.length, 1);
  }
});

// ── The logic page: how far back it looks ──

/** A host whose week's list (discovery: 1000 rows a page) has `week` and whose change poll (60 rows) has `live`. */
function weekHost(live, week) {
  const digests = [];
  const lists = [];
  const host = {
    companions: { list: async () => ({ companions: [], observedAt: NOW }), watch: async () => ({ subscriptionId: 's' }), unwatch: async () => ({}) },
    observe: { projectTasks: async () => ({ tasks: [] }), openTask: async () => ({}), openSession: async () => ({}) },
    host: {
      call: async (server, name, args) => {
        if (name === 'list_sessions') {
          if (args.workdir) return tool({ ok: true, sessions: [], hasMore: false });
          lists.push(args.limit);
          return tool({ ok: true, sessions: args.limit === 1000 ? week : live, hasMore: false });
        }
        if (name === 'get_task_digest') {
          digests.push(args.session_id);
          const s = week.concat(live).find((x) => x.id === args.session_id);
          const idle = Math.floor((NOW - Date.parse(s.lastActivityAt)) / 60000);
          return tool({ ok: true, phase: 'finished', idle_minutes: idle, last_assistant_line: `${s.title} 好了` });
        }
        if (name === 'get_chat_history') return tool({ ok: true, messages: [{ agentMeta: {} }] });
        return tool({ ok: false, errorCode: 'NOT_FOUND' });
      },
    },
    onHostMessage: () => {},
  };
  return { host, digests, lists };
}

function kvStore(initial) {
  const box = { value: { ...initial } };
  box.fetch = async (url, init) => {
    if (init && init.method === 'PUT') {
      box.value = JSON.parse(init.body);
      return { ok: true, status: 204 };
    }
    return { ok: true, status: 200, json: async () => JSON.parse(JSON.stringify(box.value)) };
  };
  return box;
}

function page(h, kv) {
  const posts = [];
  const p = new LogicPage(h.host, { postMessage: (m) => posts.push(m) }, { now: () => NOW, setTimeout: () => 0, clearTimeout: () => {}, fetch: kv.fetch, locks: null });
  return { p, posts };
}

const ids = (p) => p.snapshot().sessions.items.map((x) => x.id).sort();

test('7 days: the conversation area shows the week, from the week\'s list (the change poll only reaches two days); nothing a schedule opened, which leaves soon after it is done', async () => {
  const live = [dlg('new', H), dlg('s0', 14 * 60000, { source: 'scheduler' }), dlg('s1', 16 * 60000, { source: 'scheduler' })];
  const week = [...live, dlg('d3', 3 * D), dlg('s2', 2.5 * D, { source: 'scheduler' }), dlg('d6', 6.9 * D), { ...dlg('task3', 3 * D), workspaceKind: 'project', workingDir: '/p/app' }];
  const h = weekHost(live, week);
  const kv = kvStore({ keepStandalone: '7d' });
  const { p } = page(h, kv);
  await p.loadKeep();
  assert.equal(p.tracker.standaloneKeepMs, 7 * D);
  await p.pollSessions(true);
  await p.pollSessions();
  assert.ok(!h.digests.includes('s2'), 'not even looked at');
  assert.deepEqual(ids(p), ['d3', 'd6', 'new', 's0', 's1'], 'a project\'s task is not the conversation area\'s');
  const m = buildModel(p.snapshot(), { now: NOW, standaloneKeepMs: standaloneKeepMs('7d') });
  assert.deepEqual(m.teams.find((t) => t.kind === 'standalone').members.slice().sort(), ['session:d3', 'session:d6', 'session:new', 'session:s0']);
  // The same office set to 12 hours keeps only the new one; the logic page sends what it read.
  const m12 = buildModel(p.snapshot(), { now: NOW, standaloneKeepMs: standaloneKeepMs('12h') });
  assert.deepEqual(m12.teams.find((t) => t.kind === 'standalone').members.slice().sort(), ['session:new', 'session:s0']);
});

test('12 hours (the default): nothing older is read, no digest spent on it', async () => {
  const live = [dlg('new', H)];
  const week = [dlg('new', H), dlg('d3', 3 * D), dlg('h20', 20 * H)];
  const h = weekHost(live, week);
  const { p } = page(h, kvStore({}));
  await p.loadKeep();
  assert.equal(p.tracker.standaloneKeepMs, 12 * H, 'nothing stored: 12 hours');
  await p.pollSessions(true);
  await p.pollSessions();
  assert.deepEqual(ids(p), ['new']);
  assert.deepEqual(h.digests, ['new'], 'no digest for the older ones');
});

test('the change poll\'s 60 rows do not hide a conversation within the setting: the week\'s list brings it', async () => {
  const busy = Array.from({ length: 60 }, (_, i) => ({ ...dlg(`task${i}`, 60000 * (i + 1)), workspaceKind: 'project', workingDir: '/p/app' }));
  const live = busy; // the change poll's 60 rows are all project tasks
  const week = busy.concat([dlg('later', 3 * H)]);
  const h = weekHost(live, week);
  const { p } = page(h, kvStore({}));
  await p.loadKeep();
  await p.pollSessions(true);
  assert.deepEqual(ids(p), ['later']);
});

test('opening with a week of conversations: digests a few a round (the change poll\'s first, then the latest), never all at once; 60 at most', async () => {
  const live = [dlg('l1', H), dlg('l2', 2 * H), dlg('l3', 3 * H)];
  const old = Array.from({ length: 80 }, (_, i) => dlg(`o${String(i).padStart(2, '0')}`, 2 * D + i * H));
  const h = weekHost(live, live.concat(old));
  const { p } = page(h, kvStore({ keepStandalone: '7d' }));
  await p.loadKeep();
  await p.pollSessions(true);
  assert.deepEqual(h.digests, ['l1', 'l2', 'l3', 'o00', 'o01'], 'five in the first round: the change poll\'s, then the latest of the week');
  const perRound = [h.digests.length];
  for (let i = 0; i < 20; i++) {
    const before = h.digests.length;
    await p.pollSessions();
    perRound.push(h.digests.length - before);
  }
  assert.ok(perRound.every((n) => n <= 5), `at most five a round: ${perRound}`);
  assert.equal(new Set(h.digests).size, h.digests.length, 'each read once');
  assert.equal(h.digests.length, 3 + 60, 'the 60 latest of the older ones, no more');
  assert.ok(!h.digests.includes('o60'), 'past the 60: not read');
  assert.equal(ids(p).length, 63);
  // The office still draws 12 desks and folds the rest into "+N".
  const area = buildModel(p.snapshot(), { now: NOW, standaloneKeepMs: 7 * D }).teams.find((t) => t.kind === 'standalone');
  assert.equal(area.members.length, 12);
  assert.equal(area.overflow, 51);
});

test('the setting changed: longer, the week\'s list is read at the next round; shorter, the older ones go at once', async () => {
  const live = [dlg('new', H)];
  const week = [dlg('new', H), dlg('d3', 3 * D)];
  const h = weekHost(live, week);
  const kv = kvStore({});
  const { p, posts } = page(h, kv);
  await p.loadKeep();
  await p.pollSessions(true);
  assert.deepEqual(ids(p), ['new']);
  // The full page saved 7 days and says so on the channel.
  kv.value.keepStandalone = '7d';
  p.onMessage({ type: 'prefs', reqId: 'r1', viewId: 'v1' });
  await new Promise((r) => setTimeout(r, 10));
  assert.deepEqual(posts.filter((m) => m.type === 'result').at(-1), { type: 'result', reqId: 'r1', ok: true });
  assert.equal(p.tracker.standaloneKeepMs, 7 * D);
  const listsBefore = h.lists.filter((n) => n === 1000).length;
  await p.pollSessions(); // not forced: the week's list again because the setting grew
  assert.equal(h.lists.filter((n) => n === 1000).length, listsBefore + 1);
  assert.deepEqual(ids(p), ['d3', 'new']);
  // The title-bar view saved 1 hour: its write goes through the logic page, which reads it again.
  const body = JSON.stringify({ ...kv.value, keepStandalone: '1h' });
  // Under the lock it took, as the view's writes always are.
  const { token } = (await runViewTool({ op: 'lock', name: KV_LOCK }, p.viewDeps())).result.structuredContent;
  const out = await runViewTool({ op: 'kv-put', viewId: 'v2', body, token }, p.viewDeps());
  assert.equal(out.ok, true);
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(p.tracker.standaloneKeepMs, H);
  assert.ok(!p.tracker.rows.has('d3'), 'the week\'s old one is dropped at once');
  assert.deepEqual(ids(p), ['new'], 'the snapshot without it at once (the page keeps 1 hour itself)');
});

test('an older one waits until it is known who started it: a buddy\'s has their tag from the first, and stays as long as the others there', async () => {
  const live = [dlg('new', H)];
  const week = [dlg('new', H), dlg('mine', 3 * D), dlg('sent', 3 * D + H), dlg('unsure', 3 * D + 2 * H)];
  const h = weekHost(live, week);
  const call = h.host.host.call;
  h.host.host.call = async (server, name, args) => {
    if (name === 'get_chat_history' && args.roles && args.roles[0] === 'user') {
      if (args.session_ids[0] === 'sent') return tool({ ok: true, messages: [{ agentMeta: { origin: { senderBotId: 'bot1' } } }] });
      if (args.session_ids[0] === 'unsure') return tool({ ok: false, errorCode: 'INTERNAL' });
    }
    return call(server, name, args);
  };
  h.host.companions.list = async () => ({ companions: [{ id: 'bot1', name: '阿杏', home: { isSelf: true, online: true, deviceName: 'Mac' }, status: 'idle', activity: {}, interactions: [] }], observedAt: NOW });
  const { p } = page(h, kvStore({ keepStandalone: '7d' }));
  await p.loadKeep();
  await p.refreshCompanions();
  await p.pollSessions(true);
  assert.ok(h.digests.includes('unsure'), 'its digest was read');
  assert.deepEqual(ids(p), ['mine', 'new', 'sent'], 'who started "unsure" is not known yet: not sent');
  const m = buildModel(p.snapshot(), { now: NOW, standaloneKeepMs: 7 * D });
  assert.deepEqual(m.teams.find((t) => t.kind === 'standalone').members.slice().sort(), ['session:mine', 'session:new', 'session:sent']);
  assert.deepEqual(['mine', 'sent'].map((id) => m.entities.get(`session:${id}`).delegatedBy), [null, '阿杏']);
});

test('the change poll\'s rows are read first even when one only the week\'s list has is newer', async () => {
  const live = [dlg('l1', H), dlg('l2', 30 * H)];
  const week = [dlg('l1', H), dlg('w5', 5 * H), dlg('l2', 30 * H)]; // w5: past the change poll's 60 rows, say
  const h = weekHost(live, week);
  const { p } = page(h, kvStore({ keepStandalone: '7d' }));
  await p.loadKeep();
  await p.pollSessions(true);
  assert.deepEqual(h.digests, ['l1', 'l2', 'w5']);
});

test('one the week\'s list no longer has (deleted), or has archived, leaves at its next reading', async () => {
  const live = [dlg('new', H)];
  let week = [dlg('new', H), dlg('gone', 3 * D), dlg('shelved', 4 * D)];
  const h = weekHost(live, week);
  const call = h.host.host.call;
  h.host.host.call = async (server, name, args) => (name === 'list_sessions' && args.limit === 1000 ? tool({ ok: true, sessions: week, hasMore: false }) : call(server, name, args));
  const { p } = page(h, kvStore({ keepStandalone: '7d' }));
  await p.loadKeep();
  await p.pollSessions(true);
  assert.deepEqual(ids(p), ['gone', 'new', 'shelved']);
  week = [dlg('new', H), dlg('shelved', 4 * D, { status: 'archived' })];
  await p.pollSessions(true);
  assert.deepEqual(ids(p), ['new']);
  assert.ok(!p.tracker.rows.has('gone'));
});
