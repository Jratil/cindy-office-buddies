// Answering a buddy from the office (owner, 2026-12-10: 「在办公室里直接答复伙伴：现在伙伴头上冒 ?，
// 你还得跳进 Cindy 去处理。改成点他以后，侧栏里直接列出他的问题和选项，点一下就能答复。」).
// Cindy lists what a buddy is waiting on, in its own conversation and in the tasks it sent out, as
// interactions [{ ref, kind, title }]; companions.interaction() gives what the card in Cindy shows,
// and companions.answer() (agent.tasks + agent.targets) hands the owner's answer over. Here a
// question is answered with its options, and a tool approval is denied, or allowed through Cindy's
// own confirmation box, which shows the real request and which the page can neither draw nor click.
// Plans, questions that need typed answers and Cindy's own confirmations open in Cindy instead.
// This module is the plain part, shared by the logic page, the model and the page: what a request's
// details may hold once checked, which answers may go out for one, and which requests a person's
// card shows. Nothing here talks to the host.

import { truncateText } from './util.js';

export const REQUEST_KINDS = ['question', 'permission', 'plan', 'other'];
/** What a tool approval wants to do (Cindy's words for it; anything else reads as a tool). */
export const ACTIONS = ['command', 'file-read', 'file-write', 'browser', 'plugin', 'tool'];
/** A request asks all its questions at once; with more than this, it is answered in Cindy. */
export const MAX_QUESTIONS = 4;
const MAX_OPTIONS = 20; // Cindy's own limit per question
const LABEL_MAX = 400; // Cindy's; a label goes back exactly as it came, so it is never shortened
const REF_MAX = 200;
const ID_MAX = 200;

const isObj = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v);
const text = (v, max) => (typeof v === 'string' ? truncateText(v.trim(), max) : '');

/**
 * A request's details as the office keeps them, from what companions.interaction() returned (or from
 * a snapshot: the result reads the same way again). Null when there is nothing usable.
 *   question:   { kind, questions: [{ question, header, multiSelect, options: [{ label, description }] }],
 *                 answerHere } — answerHere: every question has options and there are at most
 *                 MAX_QUESTIONS (anything else needs typing, in Cindy); options whose label could
 *                 not go back exactly are left out, as are repeats;
 *   permission: { kind, action, tool, subject, preview, allowHere } — allowHere: Cindy's box shows
 *                 the whole request, so Allow may be asked for here (else Allow is done in Cindy);
 *   plan:       { kind, allowHere } — the plan itself is not kept: it is read in Cindy;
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

/**
 * A buddy's requests as the office shows them: [{ ref, kind, title, detail }], at most 8, each with a
 * ref Cindy gave (the only way to answer or open one) and its details when they were read.
 */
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

/**
 * What a page asks the logic page to send: { companionId, interactionRef, answer }, checked for shape
 * only (which buddy and request it is, and whether the answer fits, is the logic page's to check).
 */
export function answerTarget(target) {
  if (!isObj(target)) return null;
  const { companionId, interactionRef, answer } = target;
  if (typeof companionId !== 'string' || !companionId || companionId.length > ID_MAX) return null;
  if (typeof interactionRef !== 'string' || !interactionRef || interactionRef.length > REF_MAX) return null;
  if (!isObj(answer)) return null;
  return { companionId, interactionRef, answer };
}

/**
 * The answer that may go to Cindy for a request with these details, exactly in the shape
 * companions.answer() takes, or { error } with a code:
 *   question:   { kind: 'question', answers: [{ choices }] }, one per question in order, each with
 *               at least one of that question's own option labels (one at most when it is not
 *               multiple choice), in the options' order; typed answers are not sent from here;
 *   permission: { kind: 'permission', decision: 'deny' }, or 'allow' only when allowHere (else
 *               ALLOW_IN_CINDY): Cindy then asks the owner once more in its own box.
 * Anything else (a plan, Cindy's own confirmation, a question that needs typing) is ANSWER_IN_CINDY.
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

/** Two titles of the same request (one may have been shortened, as the digest shortens questions). */
function sameText(a, b) {
  const x = norm(a);
  const y = norm(b);
  if (!x || !y) return false;
  if (x === y) return true;
  return Math.min(x.length, y.length) >= 16 && (x.startsWith(y) || y.startsWith(x));
}

/**
 * Whether a buddy's request is one a task in the office waits on: by its title (the question, or the
 * tool's name), or the text of its first question, against what that task's own digest says it waits
 * on. The host does not say which of a buddy's sessions a request is in, so this is the same match
 * the model uses not to count a request twice (model.js markCoveredRequests).
 */
export function requestOfTask(req, task) {
  if (!req || !task) return false;
  const theirs = (task.interactions || []).map((i) => i && i.title).filter(Boolean);
  if (!theirs.length) return false;
  const mine = [req.title];
  if (req.detail && req.detail.kind === 'question') for (const q of req.detail.questions) mine.push(q.question);
  return mine.some((m) => theirs.some((t) => sameText(m, t)));
}

/** Tasks a buddy sent out that wait on the owner now (in the buddy's room or in a project). */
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
 * { buddy, loose, items: [{ companionId, ref, kind, title, detail, from }] }.
 *   - a buddy: all of theirs, each with `from` (the task it is in) when one of the tasks they sent
 *     out matches it;
 *   - a task a buddy sent out, waiting: that buddy's requests that match it (no `from`: it is this
 *     task); when none does (the digest may not name it yet, or a tool approval has no title there),
 *     the buddy's requests no other task of theirs matches, with loose: true (the panel then says
 *     they are the buddy's);
 *   - anyone else (the owner's own tasks and conversations, helpers): none.
 */
export function requestsFor(e, entities) {
  const none = { buddy: null, loose: false, items: [] };
  if (!e || !entities) return none;
  const with_ = (buddy, list, from) => list.map((r) => ({ ...r, companionId: buddy.open.companionId, from: from(r) }));
  if (e.kind === 'companion') {
    const id = e.open && e.open.companionId;
    if (!id || !e.requests || !e.requests.length) return none;
    const tasks = waitingTasksOf(id, entities);
    const from = (r) => {
      const t = tasks.find((x) => requestOfTask(r, x));
      return t ? { id: t.id, title: t.title || '' } : null;
    };
    return { buddy: e, loose: false, items: with_(e, e.requests, from) };
  }
  if (e.kind === 'worker' || !e.delegatedById || e.status !== 'awaiting') return none;
  const buddy = entities.get(`companion:${e.delegatedById}`);
  if (!buddy || !buddy.requests || !buddy.requests.length || !buddy.open) return none;
  const mine = buddy.requests.filter((r) => requestOfTask(r, e));
  if (mine.length) return { buddy, loose: false, items: with_(buddy, mine, () => null) };
  const others = waitingTasksOf(e.delegatedById, entities).filter((x) => x.id !== e.id);
  const left = buddy.requests.filter((r) => !others.some((x) => requestOfTask(r, x)));
  return left.length ? { buddy, loose: true, items: with_(buddy, left, () => null) } : none;
}

/** Whether the card answers a question with one click (one question, one choice) or picks then sends. */
export function oneClick(detail) {
  return Boolean(detail && detail.kind === 'question' && detail.questions.length === 1 && !detail.questions[0].multiSelect);
}

/** The string key that explains an error code from an answer, for the page (i18n ask_err_*). */
export function answerErrorKey(code) {
  const c = String(code || '');
  if (['PERMISSION_DENIED', 'TARGET_UNAVAILABLE', 'ALLOW_IN_CINDY', 'TASK_BUSY', 'TIMEOUT', 'ANSWER_IN_CINDY'].includes(c)) return 'ask_err_' + c;
  if (c === 'INVALID_PARAMS' || c === 'INVALID_ARGS') return 'ask_err_INVALID_PARAMS';
  if (['UNSUPPORTED', 'UNSUPPORTED_CAPABILITY', 'METHOD_NOT_FOUND', 'NOT_SUPPORTED'].includes(c)) return 'ask_err_UNSUPPORTED';
  return 'ask_err_other';
}
