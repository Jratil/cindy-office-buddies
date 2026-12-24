// The buddies' pictures (host/pictures.js) go to a page once and again when one has changed; every snapshot in between only
// says which they are. Whatever comes when, and whatever is lost on the way, each page shows every buddy with the right one.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LogicPage } from '../../src/logic.js';
import { Bridge, validLogicMessage } from '../../src/app.js';
import { AppBridge } from '../../src/host/apphost.js';
import { Pictures } from '../../src/host/pictures.js';
import { openPage } from '../helpers/minidom.js';

const PNG = 'data:image/png;base64,';
/** A picture of 4 KB for a letter, and the letter of a picture ('-' for none). */
const picture = (letter) => PNG + letter.repeat(4000);
const letter = (src) => (src ? src[PNG.length] : '-');
const settle = async () => { for (let i = 0; i < 40; i++) await new Promise((r) => setImmediate(r)); };
const size = (m) => JSON.stringify(m).length;

/** A logic page with `n` buddies, and pages on its channel and in the sidebar. `lose(m)`: a message no page gets. */
function office(t, n = 3) {
  openPage();
  t.mock.method(globalThis, 'fetch', async () => ({}));
  const buddies = Array.from({ length: n }, (_, i) => ({ id: 'bot' + i, name: '伙伴' + i, status: 'idle', interactions: [] }));
  const look = new Map(buddies.map((b, i) => [b.id, picture('ABC'[i])]));
  const ends = new Set(), sent = [], bridges = [];
  const copy = structuredClone;
  const v = { buddies, look, sent, lose: () => false, now: 1e12 };
  // The channel: everybody hears a copy of what the others say.
  const say = (from, m) => { for (const end of [...ends]) if (end !== from) end.onmessage?.({ data: copy(m) }); };
  const real = globalThis.BroadcastChannel;
  globalThis.BroadcastChannel = class { constructor() { ends.add(this); } postMessage(m) { say(this, m); } close() { ends.delete(this); } };
  t.after(() => { globalThis.BroadcastChannel = real; for (const b of bridges) b.stop(); });
  const answers = new Map();
  const host = {
    companions: { list: async () => ({ companions: copy(buddies), observedAt: v.now }), avatar: async ({ companionId }) => ({ src: look.get(companionId) || null, fallback: '伙' }) },
    send: async (m) => { answers.get(m.callId)(m); },
  };
  v.start = async () => {
    const end = { onmessage: null };
    ends.add(end);
    const logic = new LogicPage(host, { postMessage: (m) => { sent.push(m); if (!v.lose(m)) say(end, m); } }, { now: () => v.now, setTimeout: () => 0, clearTimeout() {}, fetch: null, locks: null });
    end.onmessage = (ev) => logic.onMessage(ev.data);
    v.logic = logic;
    v.end = end;
    await logic.refreshCompanions();
  };
  v.stop = () => { ends.delete(v.end); };
  const kept = (bridge) => Object.assign(bridge, { seen: [], shows: () => bridge.seen.at(-1).companions.items.map((c) => letter(c.avatar?.src)).join('') });
  /** Another page of the plugin's own. */
  v.page = () => {
    const b = kept(new Bridge((s) => b.seen.push(s), () => {}));
    bridges.push(b);
    b._hello();
    return b;
  };
  /** The view in the sidebar; `answers`: what its tool said, `drop` an answer that never arrives. */
  v.side = () => {
    const app = { said: [], drop: false, async callServerTool({ name, arguments: args }) {
      const callId = Math.random();
      const result = await new Promise((done) => { answers.set(callId, (m) => done(m.result)); v.logic.onToolCall({ type: 'tool-call', tool: name, callId, args: copy(args) }); });
      app.said.push(result.structuredContent);
      if (app.drop) throw new Error('TIMEOUT');
      return copy(result);
    } };
    const b = kept(new AppBridge(app, (s) => b.seen.push(s), () => {}, { setTimeout: () => 0, clearTimeout() {}, isVisible: () => true, validSnapshot: (s) => validLogicMessage({ type: 'snapshot', snapshot: s }) }));
    b.app = app;
    bridges.push(b);
    b.start();
    return b;
  };
  v.all = () => buddies.map((b) => letter(look.get(b.id))).join('');
  v.join = (id, face) => { look.set(id, picture(face)); buddies.push({ id, name: 'x', status: 'idle', interactions: [] }); };
  /** Something new to say, with other words for each buddy. */
  v.news = async () => {
    for (const b of buddies) b.name += '!';
    v.now += 60000;
    await v.logic.refreshCompanions();
    v.logic.broadcastNow();
    await settle();
  };
  return v;
}

test('the pictures come with the first snapshot of a page and not again, and every snapshot shows them', async (t) => {
  const v = office(t);
  await v.start();
  const page = v.page();
  await settle();
  assert.deepEqual(page.shows(), v.all());
  const [first] = v.sent.filter((m) => m.type === 'snapshot');
  assert.deepEqual([page.shows(), Object.keys(first.pictures)], ['ABC', ['bot0', 'bot1', 'bot2']]);
  v.sent.length = 0;
  for (let i = 0; i < 3; i++) await v.news();
  assert.equal(page.seen.at(-1).companions.items[0].name, '伙伴0!!!');
  assert.deepEqual([v.sent.length, v.sent.filter((m) => m.pictures).length, page.shows()], [3, 0, v.all()]);
  assert.ok(size(v.sent[0]) * 5 < size(first), `${size(v.sent[0])} of ${size(first)}`);
});

test('a new picture goes to every page, and the snapshot it comes with is news by itself', async (t) => {
  const v = office(t);
  await v.start();
  const pages = [v.page(), v.page()], side = v.side();
  await settle();
  v.sent.length = 0;
  // More than four buddies: their pictures are fetched four at a time.
  for (const face of 'DEFGH') v.join('bot' + face, face);
  await v.logic.refreshCompanions();
  assert.equal(v.logic.pictures.endsWith('.7'), true, v.logic.pictures);
  v.logic.broadcastNow();
  await v.logic.refreshCompanions();
  v.logic.broadcastNow();
  side._hello();
  await settle();
  assert.equal(v.sent.filter((m) => m.pictures).length, 2);
  for (const b of [...pages, side]) assert.deepEqual(b.shows(), v.all());
  // One that went and came back with another face.
  const [gone] = v.buddies.splice(1, 1);
  await v.logic.refreshCompanions();
  v.buddies.splice(1, 0, gone);
  v.look.set('bot1', picture('Z'));
  await v.logic.refreshCompanions();
  v.logic.broadcastNow();
  side._hello();
  await settle();
  for (const b of [...pages, side]) assert.equal(b.shows(), 'AZCDEFGH');
});

test('a page that opens beside another gets them, and the other keeps its own', async (t) => {
  const v = office(t);
  await v.start();
  const one = v.page();
  await settle();
  await v.news();
  const two = v.page();
  await settle();
  await v.news();
  assert.deepEqual([one.shows(), two.shows()], [v.all(), v.all()]);
  assert.equal(v.sent.filter((m) => m.type === 'snapshot').at(-1).pictures, undefined);
});

test('a page that missed them asks, once, and gets them', async (t) => {
  const v = office(t);
  v.lose = (m) => Boolean(m.pictures);
  await v.start();
  const page = v.page();
  await settle();
  assert.equal(page.seen.length, 0);
  await v.news(); // this one says which they are; the page has none, and what it asks for is lost as well
  assert.deepEqual([page.seen.length, page.shows()], [1, '---']);
  await v.news();
  assert.equal(v.sent.filter((m) => m.pictures).length, 2, 'not asked again for the same');
  v.lose = () => false;
  v.join('new', 'N');
  await v.news();
  assert.equal(page.shows(), 'ABCN');
  // Lost when they changed: asked for with the next snapshot.
  v.lose = (m) => Boolean(m.pictures);
  v.join('last', 'L');
  await v.news();
  v.lose = () => false;
  assert.equal(page.shows(), 'ABCN');
  await v.news();
  assert.equal(page.shows(), 'ABCNL');
});

test('the sidebar gets them with its first snapshot, not again, and again when an answer was lost', async (t) => {
  const v = office(t);
  await v.start();
  const side = v.side();
  await settle();
  assert.deepEqual(side.shows(), v.all());
  await v.news();
  side._hello();
  await settle();
  assert.deepEqual([side.app.said.map((a) => Boolean(a.pictures)), side.seen.length, side.shows()], [[true, false], 2, v.all()]);
  // New ones, whose answer never arrives. The logic page takes them for delivered; the view notices and has them brought.
  v.join('new', 'N');
  await v.news();
  side.app.drop = true;
  side._hello();
  await settle();
  side.app.drop = false;
  await v.news();
  side._hello();
  await settle();
  assert.deepEqual([side.app.said.slice(2).map((a) => Boolean(a.pictures)), side.shows()], [[true, false, true], 'ABCN']);
  // A view that starts anew under the same id has nothing and says so.
  const again = v.side();
  again.viewId = side.viewId;
  await settle();
  assert.deepEqual(again.shows(), v.all());
});

test('after a new start of the logic page its pictures are never taken for the ones from before', async (t) => {
  const v = office(t);
  await v.start();
  const page = v.page(), side = v.side();
  await settle();
  v.stop();
  for (const [i, b] of v.buddies.entries()) v.look.set(b.id, picture('XYZ'[i])); // as many changes as before, other pictures
  await v.start();
  page._hello();
  side._hello();
  await settle();
  assert.deepEqual([page.shows(), side.shows()], ['XYZ', 'XYZ']);
});

test('what comes beside a snapshot is checked, and a snapshot that says nothing of pictures stays as it is', () => {
  const snapshot = { v: 1, companions: { items: [{ id: 'a', avatar: { src: PNG + 'AAAA', fallback: '' } }] } };
  for (const [pictures, right] of [[undefined, true], [{}, true], [{ a: PNG }, true], [null, false], ['x', false], [[], false]]) assert.equal(validLogicMessage({ type: 'snapshot', snapshot, pictures }), right);
  const p = new Pictures();
  assert.equal(p.into(snapshot, { a: 'other' }), true);
  assert.equal(snapshot.companions.items[0].avatar.src, PNG + 'AAAA');
  for (const odd of [{ pictures: 'x.1' }, { pictures: 'x.1', companions: {} }, { pictures: 'x.1', companions: { items: [null, { id: 'b' }, { id: 'c', avatar: null }] } }]) assert.equal(p.into(odd), false);
});
