// Nothing made before the year in review's latest check is ever saved.
// Its last page is a group photo of the office, which shows task titles on name tags: when the check
// finds a titled conversation deleted or hidden and the pages change, the photo is taken again from
// the office as it is then and whatever was made from the pages before is dropped; right before a
// picture is saved, the photo is taken again and the picture made again. In the title-bar view, a
// picture Cindy's media library refused is never what Save as… writes: it is made again after a fresh
// check. And the office drops a conversation deleted in Cindy at the next change poll, which asks for
// deleted rows too (include_deleted: true: they come back marked, gone at once like archived ones),
// on this computer and on others, with no digest or origin lookup spent on them. Each test fails with
// its part taken out.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { App } from '../src/app.js';
import { cleanReport, reportYear } from '../src/history.js';
import { LogicPage } from '../src/logic.js';
import { SessionTracker, sessionsQuery } from '../src/sessions.js';
import { photoArgs } from '../src/viewtool.js';

// ── The report window ─────────────────────────────────────────────────────────────────────────

const canvases = [];
/**
 * `e` made a canvas that remembers what was drawn on it (drawImage) and whose PNG (the signature,
 * then its number) says which canvas it came from.
 */
function asCanvas(e) {
  const g = new Proxy({}, {
    get: (t, k) => (k === 'canvas' ? e : k === 'measureText' ? (s) => ({ width: String(s).length * 6 }) : k === 'drawImage' ? (img) => e.drawn.push(img) : k in t ? t[k] : () => {}),
    set: (t, k, v) => ((t[k] = v), true),
  });
  const n = canvases.push(e);
  return Object.assign(e, {
    width: 0,
    height: 0,
    drawn: [],
    getContext: () => g,
    toBlob: (cb) => {
      const bytes = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, n & 255, (n >> 8) & 255]);
      e.b64 = Buffer.from(bytes).toString('base64');
      cb(new Blob([bytes]));
    },
  });
}

/** Just enough of a page for the report window: elements by id; canvases as above. */
function fakePage() {
  const els = new Map();
  const el = (id) => {
    const attrs = new Map();
    const classes = new Set();
    const e = {
      id, style: {}, hidden: id === 'reportLayer' || id === 'reportUnder', disabled: false, textContent: '', isConnected: true, clientWidth: 590, clientHeight: 640, offsetWidth: 0,
      classList: { add: (...c) => c.forEach((x) => classes.add(x)), remove: (...c) => c.forEach((x) => classes.delete(x)), toggle: (c, on) => (on ? classes.add(c) : classes.delete(c)), contains: (c) => classes.has(c) },
      setAttribute: (k, v) => attrs.set(k, String(v)), getAttribute: (k) => (attrs.has(k) ? attrs.get(k) : null), removeAttribute: (k) => attrs.delete(k),
      focus: () => { doc.activeElement = e; }, contains: () => false, closest: () => null, getClientRects: () => [1], addEventListener() {},
    };
    return id === 'canvas' || id === 'reportPage' || id === 'reportUnder' ? asCanvas(e) : e;
  };
  const doc = {
    activeElement: null,
    body: {},
    getElementById: (id) => {
      if (!els.has(id)) els.set(id, el(id));
      return els.get(id);
    },
    createElement: (tag) => el(tag),
    addEventListener() {},
  };
  globalThis.document = doc;
  globalThis.window = { devicePixelRatio: 2 };
  globalThis.requestAnimationFrame = (cb) => setTimeout(cb, 0);
  return { $: (id) => doc.getElementById(id) };
}

const YEAR = reportYear(new Date());
const at = (m, d, h = 12, mi = 0) => new Date(YEAR, m - 1, d, h, mi).getTime();
const REPORT = { year: YEAR, tasks: 3, chats: 2, days: 4, months: [1, 1, 3, 0, 0, 0, 0, 0, 0, 0, 0, 0], busiestDay: { date: `${YEAR}-03-02`, n: 2 }, busiestMonth: { month: 3, n: 3 }, latest: { at: at(3, 2, 2, 30), title: '机密对话', task: false }, longest: { at: at(3, 2, 2, 30), title: '机密对话', n: 900, task: false }, first: { at: at(1, 2), title: '第一件事', task: false }, buddies: [], projects: [], models: [] };
// 机密对话 deleted: the logic page's check counts the year again without it.
const CHECKED = { ...REPORT, latest: { ...REPORT.latest, title: '普通对话' }, longest: { ...REPORT.longest, title: '普通对话', n: 700 } };

/**
 * A report window over an office already drawn. `office.tags`: what a group photo taken now shows
 * on its name tags; every photo taken is in `photos`. `logic`: the logic page as the window reaches
 * it (the report as its check finds it, how many checks, the pictures handed over to be kept, and
 * whether they are refused).
 */
function reportApp(mode) {
  const app = new App({ mode });
  app.model = { stats: { state: 'ok', reports: new Map([[YEAR, cleanReport(REPORT)]]) }, teams: [], entities: new Map() };
  const office = { tags: ['机密对话', '普通对话'] };
  const photos = [];
  app.renderer = { lastState: {} };
  app.layout = {};
  app._reportPhoto = (date) => {
    const photo = { canvas: { shows: [...office.tags] }, w: 40, h: 30, date };
    photos.push(photo);
    return photo;
  };
  const logic = { report: REPORT, checks: 0, kept: [], refuse: false };
  app.bridge = {
    viewId: 'view-1',
    request: async (type, payload) => {
      if (type === 'report-check') {
        logic.checks++;
        return { ok: true, changed: logic.report !== REPORT, report: logic.report };
      }
      if (type === 'photo') {
        logic.kept.push(payload);
        return logic.refuse ? { ok: false, error: 'QUOTA_EXCEEDED' } : { ok: true, hash: 'ab'.repeat(32), fileName: payload.fileName };
      }
      return { ok: false, error: 'NOT_FOUND' };
    },
  };
  return { app, office, photos, logic };
}

/** Cindy's side of the title-bar view: the photo op (kept, or refused while `refuse`) and the save dialog. */
function titleBarHost(app) {
  const h = { kept: [], downloads: [], refuse: true };
  app.host = {
    async callServerTool(params) {
      h.kept.push(params.arguments);
      if (h.refuse) return { isError: true, content: [{ type: 'text', text: 'QUOTA_EXCEEDED: the media library is full' }] };
      return { structuredContent: { hash: 'cd'.repeat(32), fileName: params.arguments.fileName }, content: [{ type: 'text', text: '{}' }, { type: 'resource_link', uri: `cindy-media://blobs/${'cd'.repeat(32)}.png`, name: 'x.png', mimeType: 'image/png' }] };
    },
    async downloadFile(p) {
      h.downloads.push(p);
      return {};
    },
  };
  return h;
}

const settle = () => new Promise((r) => setTimeout(r, 60));
/** The sheet a picture (base64) was made from; the group photo last drawn on a canvas (a sheet, or the page on show). */
const sheetOf = (b64) => canvases.find((c) => c.b64 === b64);
const photoOn = (canvas) => canvas.drawn.filter((x) => x && Array.isArray(x.shows)).at(-1);

test('the check changes the report: the photo is taken again from the office as it is, what was made is dropped, and the next save is made from the office as it is then', async () => {
  const { $ } = fakePage();
  const { app, office, photos, logic } = reportApp('plugin');
  app._openReport();
  await settle();
  const R = app.reportUi;
  assert.equal(logic.checks, 1, 'checked as it opened');
  assert.equal(photos.length, 1, 'the photo, taken as it opened');
  assert.deepEqual(R.photo.canvas.shows, ['机密对话', '普通对话']);
  // Saved once while all was well, but the media library refused it: the picture made is on show.
  logic.refuse = true;
  await app._saveReport();
  assert.equal(logic.kept.length, 1);
  assert.equal(photoOn(sheetOf(logic.kept[0].data)), photos[1].canvas, 'made from a photo taken right before');
  assert.equal(R.saved, null);
  assert.ok(R.src && $('reportImg').getAttribute('src') === R.src, 'the picture made is on show');
  app._reportGo(99); // the photo page
  // 机密对话 is deleted in Cindy: the office lets it go, the check finds the report changed.
  office.tags = ['普通对话'];
  logic.report = CHECKED;
  logic.refuse = false;
  await app._saveReport();
  assert.equal(logic.kept.length, 1, 'nothing kept: the owner sees the changed pages first');
  assert.equal(R.note, app.t('report_changed'));
  assert.equal(R.report.longest.title, '普通对话');
  assert.equal(photos.length, 3, 'the photo taken again as the report changed');
  assert.deepEqual(R.photo.canvas.shows, ['普通对话']);
  assert.equal(photoOn($('reportPage')), R.photo.canvas, 'the photo page on show is the new photo');
  assert.equal(R.b64, null, 'the picture made before the check is dropped');
  assert.equal(R.src, '');
  assert.equal($('reportImg').getAttribute('src'), null, 'and no longer on show');
  // Saved again, the office having moved on meanwhile: checked (unchanged), the photo taken again, kept.
  office.tags = ['普通对话', '新对话'];
  await app._saveReport();
  assert.equal(logic.kept.length, 2);
  const sheet = sheetOf(logic.kept[1].data);
  assert.equal(photos.length, 4);
  assert.equal(photoOn(sheet), photos[3].canvas, 'the photo taken right before it was saved');
  assert.deepEqual(photoOn(sheet).shows, ['普通对话', '新对话']);
  assert.equal(R.b64, logic.kept[1].data);
  assert.deepEqual(R.saved, { hash: 'ab'.repeat(32), link: null });
  for (const k of logic.kept.slice(1)) assert.ok(!photoOn(sheetOf(k.data)).shows.includes('机密对话'), 'nothing kept shows the deleted conversation');
  app._closeReport();
});

test('right before it is saved, the photo is taken again even when the check changed nothing: a conversation the report does not name went from the office meanwhile', async () => {
  fakePage();
  const { app, office, photos, logic } = reportApp('plugin');
  app._openReport();
  await settle();
  assert.deepEqual(app.reportUi.photo.canvas.shows, ['机密对话', '普通对话']);
  // 机密对话 deleted, but the report does not name it: the check finds nothing to change.
  office.tags = ['普通对话'];
  await app._saveReport();
  assert.equal(logic.checks, 2, 'checked again before it was kept');
  assert.equal(logic.kept.length, 1);
  assert.ok(!photoArgs(logic.kept[0]).error, 'what the logic page takes');
  const photo = photoOn(sheetOf(logic.kept[0].data));
  assert.equal(photo, photos.at(-1).canvas);
  assert.deepEqual(photo.shows, ['普通对话'], 'the office as it was when saved');
  app._closeReport();
});

test('a photo that cannot be taken again takes its page with it: the one taken before is never saved', async () => {
  fakePage();
  const { app, photos, logic } = reportApp('plugin');
  app._openReport();
  await settle();
  assert.equal(app.reportUi.pages.at(-1).kind, 'photo');
  app._reportPhoto = () => {
    throw new Error('no canvas now');
  };
  await app._saveReport();
  assert.equal(logic.kept.length, 1);
  assert.equal(photoOn(sheetOf(logic.kept[0].data)), undefined, 'no photo on what was kept');
  assert.ok(!app.reportUi.pages.some((p) => p.kind === 'photo'), 'nor a photo page');
  assert.equal(app.reportUi.photo, null);
  assert.equal(photos.length, 1);
  app._closeReport();
});

test('title-bar view: after the media library refused the picture, Save as… writes one made after a fresh check and a fresh photo, never the one made before', async () => {
  const { $ } = fakePage();
  const { app, office, photos, logic } = reportApp('app');
  const host = titleBarHost(app);
  app._openReport();
  await settle();
  const R = app.reportUi;
  // Save as image: made, then refused by the media library; Save as… is offered for it.
  await app._saveReport();
  assert.equal(host.kept.length, 1);
  assert.equal(R.saved, null);
  assert.equal(R.error, app.t('report_saveFailed', { why: 'QUOTA_EXCEEDED' }));
  const refused = R.b64;
  assert.ok(refused);
  assert.equal($('reportSaveFile').hidden, false, 'Save as… offered');
  // 机密对话 is deleted in Cindy meanwhile: Save as… checks first; the pages change, nothing is written.
  office.tags = ['普通对话'];
  logic.report = CHECKED;
  const checks = logic.checks;
  await app._saveReportFile();
  assert.equal(logic.checks, checks + 1, 'checked right before');
  assert.equal(host.downloads.length, 0, 'nothing written: the owner sees the changed pages first');
  assert.equal(R.note, app.t('report_changed'));
  assert.equal(R.b64, null, 'the refused picture is dropped');
  assert.equal($('reportSaveFile').hidden, true);
  assert.equal($('reportImg').getAttribute('src'), null);
  assert.deepEqual(R.photo.canvas.shows, ['普通对话'], 'the photo taken again as the report changed');
  await app._saveReportFile();
  assert.equal(host.downloads.length, 0, 'nothing left to write');
  // Save as image again (the report as the window now has it): made from the office as it is, refused again.
  await app._saveReport();
  assert.equal(host.kept.length, 2);
  const second = R.b64;
  assert.deepEqual(photoOn(sheetOf(second)).shows, ['普通对话']);
  // The office moves on (a conversation the report does not name went); Save as…: made again, written.
  office.tags = ['新对话'];
  const before = logic.checks;
  await app._saveReportFile();
  assert.equal(logic.checks, before + 1, 'checked right before it was written');
  assert.equal(host.downloads.length, 1);
  const item = host.downloads[0].contents[0];
  assert.equal(item.type, 'resource', 'the picture itself: nothing was kept to link to');
  assert.equal(item.resource.uri, `file:///${R.fileName}`);
  const written = item.resource.blob;
  assert.notEqual(written, refused);
  assert.notEqual(written, second, 'not the picture made before this check');
  assert.equal(written, R.b64, 'the one on show now');
  assert.equal(photoOn(sheetOf(written)), photos.at(-1).canvas);
  assert.deepEqual(photoOn(sheetOf(written)).shows, ['新对话']);
  assert.equal(R.note, app.t('photo_savedFile'));
  // Kept at last: Save as… writes the picture kept (its link), with no check or photo after it.
  host.refuse = false;
  await app._saveReport();
  assert.ok(R.saved);
  const n = { checks: logic.checks, photos: photos.length };
  await app._saveReportFile();
  assert.equal(host.downloads.length, 2);
  assert.equal(host.downloads[1].contents[0].type, 'resource_link', 'the picture kept');
  assert.deepEqual({ checks: logic.checks, photos: photos.length }, n);
  app._closeReport();
});

// ── The office: a conversation deleted in Cindy leaves at the next change poll ────────────────────

const NOW = Date.parse('2026-12-12T06:00:00Z');
const MIN = 60000;
const DAY = 24 * 60 * MIN;
const iso = (ms) => new Date(ms).toISOString();
const tool = (obj) => ({ content: [{ type: 'text', text: JSON.stringify(obj) }] });
const dlg = (id, title, ago, extra = {}) => ({ id, status: 'active', workspaceKind: 'dialogue', source: 'desktop', messageCount: 8, lastActivityAt: iso(NOW - ago), title, ...extra });

/**
 * Cindy as the logic page reads it. Its session list leaves deleted rows out unless asked for them
 * (include_deleted), then lists them marked 'deleted'. `local` and `remote` (the computer dev2) are
 * the rows as they are now; observe lists the project /p/app's task.
 */
function cindy() {
  const calls = [];
  const local = [
    dlg('keep', '普通对话', 2 * MIN),
    dlg('secret', '机密对话', 3 * MIN),
    { id: 'task-x', status: 'active', workspaceKind: 'project', workingDir: '/p/app', messageCount: 40, lastActivityAt: iso(NOW - 4 * MIN), title: '机密任务' },
  ];
  const remote = [dlg('dev2::far', '远程机密', 5 * MIN)];
  const host = {
    companions: { list: async () => ({ companions: [], observedAt: NOW }), watch: async () => ({ subscriptionId: 's' }), unwatch: async () => ({}) },
    observe: {
      projectTasks: async ({ project }) => {
        if (project !== '/p/app') throw Object.assign(new Error('TARGET_UNAVAILABLE'), { code: 'TARGET_UNAVAILABLE' });
        return { tasks: [{ id: 'task-x', title: '机密任务', status: 'awaiting', lastActivityAt: NOW - 4 * MIN }] };
      },
    },
    host: {
      call: async (server, name, args) => {
        calls.push({ name, args });
        if (name === 'list_history_devices') return tool({ ok: true, devices: [{ deviceId: 'local', local: true, available: true }, { deviceId: 'dev2', deviceName: 'Studio', available: true }] });
        if (name === 'list_sessions') {
          if (args.workdir) return tool({ ok: true, sessions: [], hasMore: false });
          const rows = (args.device === 'dev2' ? remote : local).filter((r) => args.include_deleted === true || r.status !== 'deleted');
          if (args.device === 'dev2') return tool({ ok: true, groups: [{ ok: true, deviceId: 'dev2', deviceName: 'Studio', sessions: rows }] });
          return tool({ ok: true, sessions: rows, hasMore: false });
        }
        if (name === 'get_task_digest') return tool({ ok: true, phase: 'waiting-answer', pending_question: '要继续吗？', idle_minutes: 1 });
        if (name === 'get_chat_history') return tool({ ok: true, messages: [{ agentMeta: {} }] });
        return tool({ ok: false, errorCode: 'NOT_FOUND' });
      },
    },
    onHostMessage: () => {},
  };
  return { host, calls, local, remote };
}

/** Deleted in Cindy: marked so, and (as a deletion may) its activity moved, so it would be read again were it not gone. */
function deleteRow(rows, id) {
  const i = rows.findIndex((r) => r.id === id);
  rows[i] = { ...rows[i], status: 'deleted', messageCount: rows[i].messageCount + 1, lastActivityAt: iso(NOW + MIN) };
}

test('the change poll asks for deleted rows too, here and on other computers', () => {
  for (const q of [sessionsQuery(NOW), sessionsQuery(NOW, 'dev2', 30)]) {
    assert.equal(q.include_deleted, true);
    assert.equal(q.time_field, 'activity');
  }
  assert.equal(sessionsQuery(NOW, 'dev2', 30).device, 'dev2');
});

test('a conversation deleted in Cindy leaves the office at the next change poll, here and on another computer, with no digest or origin lookup spent on it', async () => {
  const clock = { now: NOW };
  const c = cindy();
  const p = new LogicPage(c.host, { postMessage() {} }, { now: () => clock.now, setTimeout: () => 0, clearTimeout() {} });
  p.views.set('v', { lastSeen: Infinity, visible: true });
  await p.pollSessions(true);
  await p.pollTasks();
  await p.pollRemote();
  await p.pollSessions();
  let snap = p.snapshot();
  assert.deepEqual(snap.sessions.items.map((x) => x.id).sort(), ['dev2::far', 'keep', 'secret']);
  assert.deepEqual(snap.projects.items[0].tasks.map((t) => t.id), ['task-x']);
  // Deleted in Cindy (and one more, new, deleted before the office ever saw it); a minute later, the next polls.
  deleteRow(c.local, 'secret');
  deleteRow(c.local, 'task-x');
  deleteRow(c.remote, 'dev2::far');
  c.local.push(dlg('fresh', '新删的', MIN, { status: 'deleted' }));
  const mark = c.calls.length;
  clock.now = NOW + 61000;
  await p.pollSessions();
  await p.pollTasks();
  await p.pollRemote();
  snap = p.snapshot();
  assert.deepEqual(snap.sessions.items.map((x) => x.id), ['keep'], 'gone at once, not 10 minutes after they were last listed');
  assert.deepEqual(snap.projects.items[0].tasks, [], 'the project task too, though observe still lists it');
  for (const title of ['机密对话', '机密任务', '远程机密', '新删的']) assert.ok(!JSON.stringify(snap).includes(title), title);
  for (const id of ['secret', 'task-x', 'fresh', 'dev2::far']) assert.equal(p.tracker.isGone(id), true, id);
  const after = c.calls.slice(mark);
  const about = (x) => [x.args.session_id, ...(x.args.session_ids || [])];
  const spent = after.filter((x) => x.name === 'get_task_digest' || x.name === 'get_chat_history').flatMap(about);
  for (const id of ['secret', 'task-x', 'fresh', 'dev2::far']) assert.ok(!spent.includes(id), `nothing read for ${id}`);
  // What was asked: the change polls with deleted rows; the week's list for projects (5 minutes) without.
  const polls = c.calls.filter((x) => x.name === 'list_sessions' && x.args.time_field === 'activity' && x.args.limit !== 1000);
  assert.ok(polls.some((x) => x.args.device === 'dev2') && polls.some((x) => x.args.device === 'local'));
  for (const x of polls) assert.equal(x.args.include_deleted, true);
  const weeks = c.calls.filter((x) => x.name === 'list_sessions' && x.args.limit === 1000);
  assert.ok(weeks.length >= 1);
  for (const x of weeks) assert.equal(x.args.include_deleted, false, 'project discovery is unchanged');
});

test('the conversation area\'s week\'s list never takes a deleted row in, nor brings back one the change poll has as deleted', () => {
  const t = new SessionTracker();
  t.standaloneKeepMs = 7 * DAY;
  const ctx = { projectPaths: new Set(), discoveryReady: true };
  // The same round: the change poll has 'gone' deleted; the week's list, read a moment before, still active.
  t.ingest([dlg('gone', '刚删的', 30 * MIN, { status: 'deleted' })], ctx, NOW);
  t.ingestWide([dlg('gone', '刚删的', 30 * MIN), dlg('old-del', '旧的删了', 3 * DAY, { status: 'deleted' }), dlg('old', '旧对话', 3 * DAY)], ctx, NOW);
  assert.equal(t.isGone('gone'), true);
  assert.ok(!t.rows.has('old-del'), 'a deleted row is not taken in');
  assert.ok(t.rows.has('old'));
  assert.deepEqual(t.digestCandidates(5, NOW).map((x) => x.id), ['old']);
  assert.deepEqual(t.originSessionIds().map((x) => x.id), ['old']);
  assert.deepEqual([...t.goneIds()], ['gone']);
});
