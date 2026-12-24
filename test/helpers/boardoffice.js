// The office page on the real markup, and behind it the real logic page with the board's service on a made-up host. No renderer,
// no browser.
import assert from 'node:assert/strict';
import { App } from '../../src/app.js';
import { LogicPage } from '../../src/logic.js';
import { THEMES } from '../../src/office/palette.js';
import { makeT } from '../../src/shared/i18n.js';
import { openPage, stubRenderer } from './minidom.js';

export const flush = () => new Promise(resolve => setImmediate(resolve));

export function office({ width = 1200, reduced = true } = {}) {
  const page = openPage();
  page.win.innerWidth = width;
  const app = new App({ mode: 'plugin' });
  app.lang = 'zh-CN';
  app.t = makeT('zh-CN');
  app.canvas = page.$('office');
  app.renderer = Object.assign(stubRenderer(), { drawBrand() {} });
  app.theme = THEMES.light;
  app.sounds = { play() {}, unlock() {} };
  app.kvFetch = null;
  app.reducedMotion = reduced;
  app._bindMenu();
  app._bindTips();
  app._bindReqs();
  let saved;
  const results = new Map();
  const calls = [];
  // What the program has pages for. It is asked once, beside the reads a test answers and counts.
  const program = { areas: [] };
  let answer = async ({ method }) => {
    calls.push(method);
    if (method === 'multica/locate') return { ok: true, result: { ok: true, sources: [] } };
    throw Error('not expected');
  };
  const host = {
    send: async (m) => { results.set(m.callId, m.result); },
    fs: async (a) => {
      if (a.op === 'write') { saved = a.content; return { ok: true }; }
      return saved ? { ok: true, content: saved } : { ok: false, errorCode: 'NOT_FOUND' };
    },
    node: {
      get request() {
        const now = answer;
        return async (r) => (r.method === 'multica/areaInfo' && !r.params.area ? { ok: true, result: { ok: true, areas: program.areas } } : now(r));
      },
      set request(f) { answer = f; },
    },
  };
  const logic = new LogicPage(host, { postMessage() {} }, { setTimeout: () => 0 });
  logic.views.set('window', { visible: true, lastSeen: Date.now() });
  app.bridge = {
    viewId: 'window',
    request: async () => ({ ok: false, error: 'UNSUPPORTED' }), // what these tests are not about
    app: { async callServerTool({ name, arguments: args }) {
      const callId = String(calls.push(args.op));
      await logic.onToolCall({ type: 'tool-call', tool: name, callId, args });
      return results.get(callId);
    } },
  };
  app._onLive(logic.snapshot());
  app._renderChrome();
  // The board's controls sit in its body and in the window's one top bar.
  const button = (k) => page.$('reqMulticaBody').querySelector('[data-mc="' + k + '"]') || page.$('reqMulticaBar').querySelector('[data-mc="' + k + '"]');
  /** The entry of a page in the rail or the tabs, whichever is on show. */
  const place = (key) => page.$(page.$('wbRail').hidden ? 'wbTabs' : 'wbRail').querySelector(`[data-place="${key}"]`);
  const board = async () => { app.bench.open('issues'); await flush(); };
  return { ...page, app, bench: app.bench, logic, host, program, calls, button, place, board };
}

/** The same with a connection: one issue of the owner's (LAB-7), linked to a task on this computer. */
export async function connectedOffice(options) {
  const page = office(options);
  const { app, logic, host } = page;
  const c = { id: '1'.repeat(32), name: 'Sample', user: 'Alex', workspace: 'Lab', web: 'https://board.example',
    api: 'https://api.example', profile: null, directory: '/demo/bin', fingerprint: 'b'.repeat(64),
    actorId: '01010101-1111-4111-8111-111111111111', workspaceId: '02020202-2222-4222-8222-222222222222',
    capabilities: { list: true, get: true, directory: false } };
  const row = { id: '03030303-3333-4333-8333-333333333333', key: 'LAB-7', title: 'Confidential title', mine: true,
    status: 'todo', priority: 'medium', project: 'Calendar', updated: '2026-12-01' };
  const binding = { id: '3'.repeat(32), taskId: 'desk-abcd', alias: 'Local calendar', issueId: row.id, key: row.key, connectionId: c.id };
  const kept = { version: 1, enabled: true, active: c.id, connections: [c], bindings: [binding], protectedIds: [] };
  const v = { ...page, c, row, binding, kept, store: { keep: 1 }, reads: [], opened: [], writes: 0 };
  v.save = async () => host.fs({ op: 'write', content: JSON.stringify(kept) });
  await v.save();
  app.kvFetch = logic.fetch = async (path, opts) => {
    assert.equal(path, '/kv');
    if (!opts) return { ok: true, json: async () => structuredClone(v.store) };
    v.writes++;
    if (v.refuse) return { ok: false, status: 507 };
    v.store = JSON.parse(opts.body);
    return { ok: true };
  };
  host.node.request = async ({ method }) => {
    v.reads.push(method);
    const reply = method === 'multica/list' ? { items: [row], hasMore: false, nextOffset: 1 } : { issue: { ...row, body: 'Confidential body' } };
    return { ok: true, result: { ok: true, ...reply } };
  };
  host.observe = { openTask: async ({ taskId }) => { v.opened.push(taskId); return { opened: true, taskId }; } };
  app.bridge.request = (op, args) => op === 'open' ? logic.open(args.target) : Promise.resolve({ ok: true });
  host.confirm = async () => ({ ok: true, confirmed: true });
  v.state = () => logic.multica.run('state', {}, { viewId: 'office', live: () => true });
  return v;
}
