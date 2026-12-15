// What the owner can set about the summaries besides the days: the rules they are written by, and what
// they leave alone. The page writes both to /kv, the logic page reads them there; every value is checked
// on both sides.

import { truncateText } from './util.js';

/** The longest rules kept, in characters: more than twice the office's own. */
export const RULES_MAX = 2000;
/** The most projects, buddies and conversations left out. */
export const EXCEPT_MAX = 200;

/**
 * The rules until the owner writes others, and again when they want these back: the same for every language of
 * the office, as what is written by them is in the language of the conversation anyway. What the page shows is
 * what the model is given, word for word.
 */
export const DEFAULT_RULES = `One entry is one whole piece of work. Looking into it, changing it, running it again, checking it, sending it to someone and confirming that it took effect, with the questions and corrections in between, all belong in the same entry; never one entry per step.
Start a new entry only for unrelated work, or after a night's break. If in doubt, keep it together: one or two entries are usually enough.
The title says in a few words what the whole work was, without listing its steps: at most 10 words, or 20 characters in Chinese.
The summary says in one or two sentences what was done and what came of it, so that someone else would follow; no steps, figures or ids: at most 40 words, or 80 characters in Chinese.`;

/**
 * The owner's rules as stored (/kv summaryRules): { text ('' for the office's own), since (ms: when the owner
 * last wanted all the summaries there were gone, or written anew by the rules; 0: never) }.
 */
export function summaryRules(v) {
  const o = v && typeof v === 'object' && !Array.isArray(v) ? v : {};
  const text = typeof o.text === 'string' ? truncateText(o.text.replace(/\r\n?/g, '\n').replace(/[^\S\n]+$/gm, '').trim(), RULES_MAX) : '';
  return { text: text === DEFAULT_RULES ? '' : text, since: Number.isFinite(o.since) && o.since > 0 ? o.since : 0 };
}

const KEY_RE = /^(?:s|[pbc]:[^\s"]{1,200})$/;

/** What is left out, as stored (/kv summaryExcept): the keys below, each once. */
export function summaryExcept(v) {
  return [...new Set((Array.isArray(v) ? v : []).filter((k) => typeof k === 'string' && KEY_RE.test(k)))].slice(0, EXCEPT_MAX);
}

/**
 * The keys a conversation is left out by, the widest first. `s` as search.js has it ({ id, projectKey?,
 * place?, buddyId? }): 'p:…' its project, else 'b:…' the buddy it is in the room of, else 's', all
 * standalone conversations, and 'c:…', this one.
 */
export function exceptKeys(s) {
  if (s.place && s.place.project) return [`p:${s.projectKey || s.place.project}`];
  if (s.buddyId) return [`b:${s.buddyId}`];
  return ['s', `c:${s.id}`];
}
