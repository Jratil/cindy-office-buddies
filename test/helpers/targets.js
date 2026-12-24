// Cindy's side of a hand-out (cindy.targets, cindy.tasks, and the history of the conversations), as 0.1.202 has it: a key is taken once, a
// request has a receipt from before it is delivered, and what a conversation is sent while it is at work waits in its queue.
import { byPlugin } from './chatrows.js';

const coded = (code) => Object.assign(new Error(code), { code });

/**
 * `clock`: { now }; `buddies`, `tasks`, `projects`: what can be sent to, buddy id → their conversation with the owner, the ids of
 * conversations, and folder → name. `cindy.fail` makes the next send go wrong: { code, at: 'first' (nothing was kept), 'kept' (the receipt
 * was, and nothing delivered) or 'lost' (delivered, and Cindy failed right after) }.
 */
export function fakeCindy({ clock, buddies = {}, tasks = [], projects = {}, caps = { messageContext: true, createPermissionMode: true }, older = false } = {}) {
  const cindy = { calls: [], receipts: new Map(), rows: new Map(), busy: new Set(), waiting: [], fail: null, made: 0 };
  const known = { bot: () => Object.keys(buddies), task: () => tasks, project: () => Object.keys(projects) };
  const labelOf = { bot: (id) => `伙伴 ${id}`, task: (id) => `会话 ${id}`, project: (id) => projects[id] };
  const said = (id) => cindy.rows.get(id) || cindy.rows.set(id, []).get(id);
  const read = ({ id, text, context }) => said(id).push({ ...byPlugin(clock.now, text, context), createdAt: new Date(clock.now).toISOString() });
  /** A conversation is through with what it was at: the next thing that waited for it is read. */
  cindy.next = (id) => {
    cindy.busy.delete(id);
    const i = cindy.waiting.findIndex((w) => w.id === id);
    if (i >= 0) read(cindy.waiting.splice(i, 1)[0]);
  };
  cindy.say = (id, ...rows) => said(id).push(...rows);
  cindy.sent = () => cindy.calls.filter(([n]) => n === 'send').map(([, a]) => a);
  cindy.tasks = { capabilities: async () => caps };
  cindy.targets = {
    list: async ({ targetKind }) => ({ targets: known[targetKind]().map((id) => ({ kind: targetKind, id, label: labelOf[targetKind](id), detail: '' })) }),
    resolve: async ({ target }) => {
      cindy.calls.push(['resolve', target]);
      if (!known[target.kind]().includes(target.id)) throw coded('TARGET_UNAVAILABLE');
      return { ...target, label: labelOf[target.kind](target.id), detail: '' };
    },
    send: async (a) => {
      const { requestKey, ...what } = a;
      cindy.calls.push(['send', structuredClone(a)]);
      const was = cindy.receipts.get(requestKey);
      if (was) {
        if (was.status === 'cancelled') throw coded('SUPERSEDED');
        if (was.hash !== JSON.stringify(what)) throw coded('REQUEST_KEY_CONFLICT');
        if (was.status === 'accepted') return { taskId: was.taskId, accepted: true, delivery: 'queue' };
        throw coded('DELIVERY_UNCERTAIN');
      }
      const fail = cindy.fail;
      cindy.fail = null;
      if (fail && fail.at === 'first') throw coded(fail.code);
      if (!known[a.target.kind]().includes(a.target.id)) throw coded('TARGET_UNAVAILABLE');
      const taskId = a.target.kind === 'bot' ? buddies[a.target.id] : a.target.kind === 'task' ? a.target.id : `new-${++cindy.made}`;
      const receipt = { hash: JSON.stringify(what), status: 'pending', taskId, target: a.target, terminal: false };
      cindy.receipts.set(requestKey, receipt);
      if (fail && fail.at === 'kept') throw coded(fail.code);
      const mail = { id: taskId, key: requestKey, text: a.text, context: a.context };
      if (cindy.busy.has(taskId)) cindy.waiting.push(mail);
      else read(mail);
      if (fail) throw coded(fail.code);
      receipt.status = 'accepted';
      return { taskId, accepted: true, delivery: 'queue' };
    },
    ...(older ? {} : {
      get: async ({ requestKey }) => {
        cindy.calls.push(['get', requestKey]);
        const r = cindy.receipts.get(requestKey);
        return r ? { found: true, requestKey, target: r.target, taskId: r.taskId, status: r.status, delivery: 'queue', settled: r.terminal } : { found: false };
      },
      cancel: async ({ requestKey }) => {
        cindy.calls.push(['cancel', requestKey]);
        const r = cindy.receipts.get(requestKey) || cindy.receipts.set(requestKey, { hash: null }).get(requestKey);
        r.status = 'cancelled';
        cindy.waiting = cindy.waiting.filter((w) => w.key !== requestKey);
        return { cancelled: true };
      },
    }),
  };
  /** get_chat_history of one conversation. */
  cindy.history = async ({ session_ids: [id], from, to, order, limit }) => {
    cindy.calls.push(['history', id]);
    if (cindy.deaf) throw coded('TIMEOUT');
    const list = said(id).filter((m) => (!from || m.createdAt >= from) && (!to || m.createdAt < to)).sort((a, b) => (a.createdAt < b.createdAt ? -1 : 1));
    if (order === 'desc') list.reverse();
    return { messages: list.slice(0, limit), hasMore: list.length > limit };
  };
  cindy.looks = () => cindy.calls.filter(([n]) => n === 'history').map(([, id]) => id);
  return cindy;
}
