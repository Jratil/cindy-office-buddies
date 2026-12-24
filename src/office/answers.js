// Answering a buddy's requests from the office: what a request's details may hold once checked, which answers may go out for one, and which
// requests a person's card shows. A question is answered with its options; a tool approval is denied, or allowed through Cindy's own
// confirmation box, which the page can neither draw nor click. Plans, typed answers and Cindy's own confirmations open in Cindy.

import { truncateText } from '../shared/util.js';

const REQUEST_KINDS = ['question', 'permission', 'plan', 'other'];
/** What a tool approval wants to do, in Cindy's words; anything else reads as a tool. */
const ACTIONS = ['command', 'file-read', 'file-write', 'browser', 'plugin', 'tool'];
/** With more questions than this a request is answered in Cindy. */
export const MAX_QUESTIONS = 4;
const MAX_OPTIONS = 20; // Cindy's own limit per question
const LABEL_MAX = 400; // Cindy's; a label goes back exactly as it came, so it is never shortened
const REF_MAX = 200;
const ID_MAX = 200;

const isObj = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v);
const text = (v, max) => (typeof v === 'string' ? truncateText(v.trim(), max) : '');

/**
 * A request's details, from what companions.interaction() returned or from a snapshot (the result reads the same way again); null when
 * there is nothing usable.
 *   question:   { kind, questions: [{ question, header, multiSelect, options: [{ label, description }] }], answerHere }: answerHere when
 *               every question has options and there are at most MAX_QUESTIONS; an option whose label could not go back exactly is left out;
 *   permission: { kind, action, tool, subject, preview, allowHere }: allowHere when Cindy's box shows the whole request;
 *   plan:       { kind, allowHere };
 *   other:      { kind }.
 */
export function requestDetail(raw) {
  if (!isObj(raw) || !REQUEST_KINDS.includes(raw.kind)) return null;
  if (raw.kind === 'question') {
    const all = Array.isArray(raw.questions) ? raw.questions.filter(isObj) : [];
    if (!all.length) return null;
    const questions = all.length > MAX_QUESTIONS ? [] : all.map((q) => {
      const options = [];
      for (const o of Array.isArray(q.options) ? q.options.slice(0, MAX_OPTIONS) : []) {
        if (!isObj(o) || typeof o.label !== 'string' || !o.label.trim() || Array.from(o.label).length > LABEL_MAX) continue;
        if (options.some((x) => x.label === o.label)) continue;
        options.push({ label: o.label, description: text(o.description, 200) });
      }
      return { question: text(q.question, 600), header: text(q.header, 40), multiSelect: q.multiSelect === true, options };
    });
    const answerHere = raw.answerHere !== false && questions.length > 0 && questions.every((q) => q.options.length > 0);
    return { kind: 'question', questions, answerHere };
  }
  if (raw.kind === 'permission') {
    return {
      kind: 'permission',
      action: ACTIONS.includes(raw.action) ? raw.action : 'tool',
      tool: text(raw.tool, 80),
      subject: text(raw.subject, 200),
      preview: text(raw.preview, 600),
      allowHere: raw.allowHere === true,
    };
  }
  if (raw.kind === 'plan') return { kind: 'plan', allowHere: raw.allowHere === true };
  return { kind: 'other' };
}

/** A buddy's requests: [{ ref, kind, title, detail }], at most 8, each with the ref Cindy gave (the only way to answer or open one). */
export function requestList(list) {
  if (!Array.isArray(list)) return [];
  const out = [];
  for (const r of list.slice(0, 8)) {
    if (!isObj(r) || typeof r.ref !== 'string' || !r.ref || r.ref.length > REF_MAX) continue;
    if (out.some((x) => x.ref === r.ref)) continue;
    const kind = REQUEST_KINDS.includes(r.kind) ? r.kind : 'other';
    const detail = requestDetail(r.detail);
    out.push({ ref: r.ref, kind, title: typeof r.title === 'string' && r.title ? truncateText(r.title, 120) : null, detail: detail && detail.kind === kind ? detail : null });
  }
  return out;
}

/** { companionId, interactionRef, answer } as a page sends it, checked for shape only: whether the answer fits is the logic page's to check. */
export function answerTarget(target) {
  if (!isObj(target)) return null;
  const { companionId, interactionRef, answer } = target;
  if (typeof companionId !== 'string' || !companionId || companionId.length > ID_MAX) return null;
  if (typeof interactionRef !== 'string' || !interactionRef || interactionRef.length > REF_MAX) return null;
  if (!isObj(answer)) return null;
  return { companionId, interactionRef, answer };
}

/**
 * The answer that may go to Cindy for a request with these details, in the shape companions.answer() takes, or { error } with a code:
 *   question:   { kind: 'question', answers: [{ choices }] }, one per question in order, its own option labels in the options' order;
 *   permission: { kind: 'permission', decision }, 'allow' only when allowHere (else ALLOW_IN_CINDY): Cindy asks the owner once more;
 *   anything else is ANSWER_IN_CINDY.
 */
export function checkAnswer(detail, answer) {
  const bad = { error: 'INVALID_PARAMS' };
  if (!detail || !isObj(answer)) return bad;
  if (detail.kind === 'permission') {
    if (answer.kind !== 'permission' || Object.keys(answer).length !== 2) return bad;
    if (answer.decision !== 'allow' && answer.decision !== 'deny') return bad;
    if (answer.decision === 'allow' && !detail.allowHere) return { error: 'ALLOW_IN_CINDY' };
    return { answer: { kind: 'permission', decision: answer.decision } };
  }
  if (detail.kind !== 'question' || !detail.answerHere) return { error: 'ANSWER_IN_CINDY' };
  if (answer.kind !== 'question' || Object.keys(answer).length !== 2 || !Array.isArray(answer.answers)) return bad;
  if (answer.answers.length !== detail.questions.length) return bad;
  const answers = [];
  for (let i = 0; i < detail.questions.length; i++) {
    const a = answer.answers[i];
    const q = detail.questions[i];
    if (!isObj(a) || !Array.isArray(a.choices) || Object.keys(a).some((k) => k !== 'choices')) return bad;
    const labels = q.options.map((o) => o.label);
    if (!a.choices.length || a.choices.some((c) => typeof c !== 'string' || !labels.includes(c))) return bad;
    const choices = labels.filter((l) => a.choices.includes(l));
    if (!q.multiSelect && choices.length > 1) return bad;
    answers.push({ choices });
  }
  return { answer: { kind: 'question', answers } };
}

// ── Which requests a person's card shows ─────────────────────────────────────────────────────

const norm = (s) => String(s == null ? '' : s).replace(/…$/, '').replace(/\s+/g, ' ').trim().toLowerCase();

/** Two titles of the same request; one may have been shortened, as the digest shortens questions. */
function sameText(a, b) {
  const x = norm(a);
  const y = norm(b);
  if (!x || !y) return false;
  if (x === y) return true;
  return Math.min(x.length, y.length) >= 16 && (x.startsWith(y) || y.startsWith(x));
}

/**
 * Whether a request is one `task` waits on, by their words: the host does not say which session a request is in (office/model.js
 * markCoveredRequests goes by the words too).
 */
export function requestOfTask(req, task) {
  if (!req || !task) return false;
  const theirs = (task.interactions || []).map((i) => i && i.title).filter(Boolean);
  if (!theirs.length) return false;
  const mine = [req.title];
  if (req.detail && req.detail.kind === 'question') for (const q of req.detail.questions) mine.push(q.question);
  return mine.some((m) => theirs.some((t) => sameText(m, t)));
}

/**
 * Whether more of a buddy's requests match the words a task waits on than it waits on: then which of them is the task's can't be told.
 * Counted for the words this request matches, so that a task waiting on a question and a command keeps its command.
 */
function crowded(req, task, requests) {
  const words = (task.interactions || []).filter((i) => requestOfTask(req, { interactions: [i] }));
  return requests.filter((r) => requestOfTask(r, { interactions: words })).length > words.length;
}

/** Tasks a buddy sent out that wait on the owner now. */
function waitingTasksOf(companionId, entities) {
  const out = [];
  for (const x of entities.values()) {
    if (x.kind === 'companion' || x.kind === 'worker' || x.quiet) continue;
    if (x.delegatedById === companionId && x.status === 'awaiting') out.push(x);
  }
  return out;
}

/**
 * The requests the side panel lists for a person, with what each answer needs:
 * { buddy, loose, items: [{ companionId, ref, kind, title, detail, from, maybeFrom?, alsoAsking? }] }.
 * Requests are matched to tasks by their words only; where that is not sure the card says so instead of guessing: a click on one task's
 * card could answer another's.
 *   a buddy: all of theirs, `from` the task each is in, or `maybeFrom` the tasks it may be in;
 *   a waiting task a buddy sent out: the requests that match it; one that may be another's has `alsoAsking` (whose) and is answered
 *   in Cindy. When none matches, the buddy's requests that match no other task of theirs, with loose: true;
 *   anyone else: none.
 */
export function requestsFor(e, entities) {
  const none = { buddy: null, loose: false, items: [] };
  if (!e || !entities) return none;
  const with_ = (buddy, list, from) => list.map((r) => ({ ...r, companionId: buddy.open.companionId, from: from(r) }));
  const named = (t) => ({ id: t.id, title: t.title || '' });
  if (e.kind === 'companion') {
    const id = e.open && e.open.companionId;
    if (!id || !e.requests || !e.requests.length) return none;
    const tasks = waitingTasksOf(id, entities);
    const items = e.requests.map((r) => {
      const of = tasks.filter((x) => requestOfTask(r, x));
      const sure = of.length === 1 && !crowded(r, of[0], e.requests);
      const item = { ...r, companionId: id, from: sure ? named(of[0]) : null };
      if (of.length && !sure) item.maybeFrom = of.map(named);
      return item;
    });
    return { buddy: e, loose: false, items };
  }
  if (e.kind === 'worker' || !e.delegatedById || e.status !== 'awaiting') return none;
  const buddy = entities.get(`companion:${e.delegatedById}`);
  if (!buddy || !buddy.requests || !buddy.requests.length || !buddy.open) return none;
  const others = waitingTasksOf(e.delegatedById, entities).filter((x) => x.id !== e.id);
  const mine = buddy.requests.filter((r) => requestOfTask(r, e));
  if (mine.length) {
    const items = with_(buddy, mine, () => null);
    for (const r of items) {
      const also = others.filter((x) => requestOfTask(r, x));
      if (also.length) r.alsoAsking = also.map(named);
      else if (crowded(r, e, buddy.requests)) r.alsoAsking = [named(buddy)];
    }
    return { buddy, loose: false, items };
  }
  // What a task asks that a buddy only gave more work need not be among the buddy's own requests: no guess then.
  if (e.handedAt) return none;
  const left = buddy.requests.filter((r) => !others.some((x) => requestOfTask(r, x)));
  return left.length ? { buddy, loose: true, items: with_(buddy, left, () => null) } : none;
}

/** Whether one click answers it: one question, one choice. */
export function oneClick(detail) {
  return Boolean(detail && detail.kind === 'question' && detail.questions.length === 1 && !detail.questions[0].multiSelect);
}

/** The i18n key that explains an error code from an answer (ask_err_*). */
export function answerErrorKey(code) {
  const c = String(code || '');
  if (['PERMISSION_DENIED', 'TARGET_UNAVAILABLE', 'ALLOW_IN_CINDY', 'TASK_BUSY', 'TIMEOUT', 'ANSWER_IN_CINDY'].includes(c)) return 'ask_err_' + c;
  if (c === 'INVALID_PARAMS' || c === 'INVALID_ARGS') return 'ask_err_INVALID_PARAMS';
  if (['UNSUPPORTED', 'UNSUPPORTED_CAPABILITY', 'METHOD_NOT_FOUND', 'NOT_SUPPORTED'].includes(c)) return 'ask_err_UNSUPPORTED';
  return 'ask_err_other';
}
