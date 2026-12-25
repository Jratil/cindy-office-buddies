// The office on the page's real markup for the tests of the requirements' page: a made-up office, /kv in memory, and a stand-in for what the
// logic page does with the requirements (requirements/book.js, and handing them out).
import assert from 'node:assert/strict';
import { App } from '../../src/app.js';
import { applyReqOp, pieceOf, reqMemberKey, validateRequirements } from '../../src/requirements/requirements.js';
import { THEMES } from '../../src/office/palette.js';
import { makeT } from '../../src/shared/i18n.js';
import { openPage, stubRenderer } from './minidom.js';

const MIN = 60000;
// What the page would still do later (the offer to undo, a word that goes) keeps no test waiting.
const { setTimeout: later } = globalThis;
globalThis.setTimeout = (...a) => {
  const timer = later(...a);
  timer.unref?.();
  return timer;
};

export const settle = async (n = 8) => { for (let i = 0; i < n; i++) await new Promise((r) => setImmediate(r)); };

/** A made-up office: two buddies here, one on another computer, a project with three tasks, a conversation, one on that computer, and two group chats. */
export function reqSnapshot(now, { status = {}, lanes = [] } = {}) {
  const buddy = (id, name, more = {}) => ({ id, name, home: { isSelf: true, online: true, deviceName: '这台 Mac' }, interactions: [], status: status[id] || 'idle', activity: { phase: status[id] === 'running' ? 'running' : 'idle', lastActivityAt: now - 20 * MIN }, ...more });
  const task = (id, title, st, ago, more = {}) => ({ id, title, status: status[id] || st, lastActivityAt: now - (status[id] && status[id] !== 'done' ? 0 : ago), ...more });
  return {
    v: 1, observedAt: now,
    companions: { state: 'ok', items: [buddy('b1', '小葵'), buddy('b2', '木木'), buddy('b3', '老陶', { status: 'offline', home: { isSelf: false, online: false, deviceName: '画室 Mac' } })] },
    projects: { state: 'ok', items: [
      { path: '/code/kite', name: 'kite-tracker', state: 'ok', tasks: [task('k1', '风筝线长度计算', 'running', MIN), task('k2', '尾翼配色', 'awaiting', 3 * MIN, { detail: { question: '用哪种红？', waitingKind: 'question' } }), task('k3', '起飞时间表', 'done', 4 * MIN, { companionId: 'b2' })] },
      { path: '/code/posters', name: 'posters', state: 'ok', tasks: [] },
    ] },
    sessions: { state: 'ok', items: [
      { id: 's1', title: '读书会选书', phase: 'idle', agentKind: 'cc', lastActivityAt: now - 10 * MIN },
      { id: 'dev9::r1', sessionId: 'r1', deviceId: 'dev9', deviceName: '画室 Mac', title: '合成延时视频', phase: 'running', lastActivityAt: now - 2000 },
      ...lanes,
    ] },
    groups: { state: 'ok', items: [{ key: 'ga', name: '风筝群', bots: ['b1', 'b2'], colleagues: 2 }, { key: 'gb', name: '画画群', bots: ['b3'], colleagues: 0 }] },
  };
}
/** A buddy's conversation in a group chat. */
export const lane = (id, companionId, title, now, { phase = 'finished', ago = 10 * MIN } = {}) => ({ id, title, phase, kind: 'companionSide', companionId, groupLane: true, lastActivityAt: now - ago });

/** /kv in memory, with the lock the pages share. `hold`: the next read is answered with what is stored then, but only once release() is called. */
export function kvStore(initial = {}) {
  const box = { value: JSON.parse(JSON.stringify(initial)), gets: 0, puts: 0, locked: [], failPut: false, failGet: false, hold: false, release: null };
  box.fetch = async (url, init) => {
    assert.equal(url, '/kv');
    if (init && init.method === 'PUT') {
      if (box.failPut) return { ok: false, status: 500 };
      box.puts++;
      box.value = JSON.parse(init.body);
      return { ok: true, status: 204 };
    }
    box.gets++;
    if (box.failGet) return { ok: false, status: 500 };
    const copy = JSON.parse(JSON.stringify(box.value));
    if (box.hold) {
      box.hold = false;
      await new Promise((resolve) => { box.release = resolve; });
    }
    return { ok: true, status: 200, json: async () => copy };
  };
  let tail = Promise.resolve();
  box.locks = {
    request(name, fn) {
      box.locked.push(name);
      const run = tail.then(() => fn());
      tail = run.then(() => {}, () => {});
      return run;
    },
  };
  return box;
}

/**
 * What the logic page answers: { asked: [[type, payload]], items, pieces (what those of group chats are called: requirements/book.js pieceNote), start, info, words (what group chats said, by session: host/asked.js), fail
 * (the error of the next hand-out), refuse (of every text), wait() (its answers come once the function that this returns is called), patience: type → how long the page waits for an answer }.
 */
export function logicPage(kv, items = {}, pieces = {}) {
  const v = { asked: [], items, pieces, words: {}, start: { model: '', permission: 'ask' }, info: 1, rev: 1, fail: '', refuse: '', held: null, patience: {} };
  v.wait = () => { let go; v.held = new Promise((r) => { go = r; }); return () => { v.held = null; go(); }; };
  v.item = (id) => (v.items[id] ||= { text: '', sends: [] });
  const does = {
    'req-info': () => ({ ok: true, rev: v.info, items: structuredClone(v.items), pieces: structuredClone(v.pieces), start: v.start }),
    'req-text': ({ id, text }) => {
      if (v.refuse) return { ok: false, error: v.refuse };
      Object.assign(v.item(id), { text, textAt: Date.now() });
      return { ok: true, rev: ++v.info };
    },
    'req-send': ({ id, to, again }) => {
      const now = Date.now();
      const sent = { kind: to.kind, at: now, ...(to.companionId ? { companionId: to.companionId } : {}), ...(to.group ? { group: to.group } : {}), ...(to.entity ? { entity: to.entity } : {}), ...(to.project ? { project: to.project.split('/').pop() } : {}), ...(again ? { again: true } : {}) };
      const error = v.fail;
      v.fail = '';
      if (!pieceOf(id)) v.item(id).sends = [...v.item(id).sends, { ...sent, ...(error ? { error } : {}) }].slice(-5);
      v.info++;
      if (error) return { ok: false, error };
      if (kv) kv.value.requirements = applyReqOp(validateRequirements(kv.value.requirements), { kind: 'again', id, now, members: to.entity ? [to.entity] : [] });
      return { ok: true, rev: v.info };
    },
    asked: ({ id }) => (v.words[id] instanceof Error ? { ok: false, error: v.words[id].message } : { ok: true, asked: v.words[id] || null }),
    'req-start': ({ set, permission }) => {
      if (v.fail) return { ok: false, error: v.fail };
      v.start = set === 'model' ? { ...v.start, model: 'sonnet' } : { ...v.start, permission };
      v.info++;
      return { ok: true, start: v.start };
    },
  };
  v.bridge = { viewId: 'window', request: async (type, payload, ms) => {
    v.asked.push([type, payload]);
    v.patience[type] = ms;
    if (v.held && type !== 'req-info') await v.held;
    return does[type] ? does[type](payload) : { ok: false, error: 'UNSUPPORTED' };
  } };
  /** What was asked of it, but for the plain readings. */
  v.did = () => v.asked.filter(([type]) => type !== 'req-info' && type !== 'prefs');
  return v;
}

/** A stored requirement (members by entity id), made a day ago. */
export const stored = (id, name, members = [], more = {}) => ({ id, name, color: 'teal', members: members.map(reqMemberKey), createdAt: Date.now() - 24 * 60 * MIN, ...more });

/**
 * The full page on the made-up office. `list`: the requirements in /kv; `items`, `pieces`: what the logic page has of them; `start`: what new conversations
 * begin with, null with a Cindy that sends nothing for a plugin; `snap`: as for reqSnapshot, or a whole snapshot. Every change this page makes to
 * the list is in app.ops, what it saves of its settings in app.saved.
 */
export async function reqOffice({ list = [], items = {}, pieces = {}, snap = {}, lang = 'zh-CN', width = 1200, demo = false, start = undefined } = {}) {
  const page = openPage();
  page.win.innerWidth = width;
  const kv = kvStore({ requirements: list });
  const logic = logicPage(kv, items, pieces);
  if (start !== undefined) logic.start = start;
  const app = new App({ mode: 'plugin' });
  Object.assign(app, { lang, t: makeT(lang), canvas: page.$('office'), renderer: Object.assign(stubRenderer(), { drawBrand() {} }), theme: THEMES.light, kvFetch: kv.fetch, kvLocks: kv.locks, sounds: { play() {}, unlock() {} }, reducedMotion: true, ops: [], saved: [] });
  await app._loadPrefs();
  await app.looksLoaded;
  app.prefs.demo = demo;
  app._savePrefs = async (...keys) => { app.saved.push(...keys); };
  const op = app._reqOp.bind(app);
  app._reqOp = (o, applied) => {
    app.ops.push(o);
    return op(o, applied);
  };
  app._bindMenu();
  app._bindTips();
  app._bindReqs();
  app.bridge = logic.bridge;
  const { $ } = page;
  const v = { ...page, app, kv, logic };
  /** A new snapshot, as it is when the logic page has news of its own. */
  v.live = async (more = {}) => {
    const s = more.v ? more : reqSnapshot(Date.now(), more);
    app._onLive({ ...s, reqs: { rev: logic.rev, info: logic.info } });
    await settle();
  };
  if (demo) app._useDemo();
  else await v.live(snap);
  app._renderChrome();
  await settle();
  v.card = (id) => $('reqBody').querySelectorAll('li').find((c) => c.dataset.req === id) || null;
  v.ctl = (el, role, member) => (el ? el.querySelectorAll(`[data-role="${role}"]`).find((b) => !member || b.dataset.member === member) || null : null);
  /** An item of the menu or window that is open over the page. */
  v.item = (role, more = {}) => $('reqDialog').querySelectorAll('.wb-pop button').find((b) => b.dataset.role === role && Object.entries(more).every(([k, x]) => b.dataset[k] === x)) || null;
  v.ids = (list) => $(list).children.map((c) => c.dataset.req);
  /** The parts on show: [name, how many, its cards], or none of these when it is folded. */
  v.parts = () => ['reqReviewPart', 'reqOpenPart', 'reqDonePart'].map($).filter((x) => !x.hidden).map((x) => [x.querySelector('.req-sec-fold').textContent.trim(), ...(x.children[1].hidden ? [] : [x.children[1].children.map((c) => c.dataset.req)])]);
  v.fold = (part) => $('reqBody').querySelectorAll('[data-role="fold"]').find((b) => b.dataset.sec === part);
  /** Text put into a field as one typed it, in the place of what was there. */
  v.write = (el, text) => {
    el.focus();
    el.select();
    page.put(el, text);
  };
  return v;
}
