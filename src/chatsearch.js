// What was said with some words in one conversation, the latest first and nothing left out. Cindy's search of
// the history hands over the best 50 matches of whatever it is asked for, by how often the words are in them
// and not by when they were said; a word that comes up all the time so leaves out whole days. Once it may be
// holding something back, it is therefore asked about one stretch of time after the other, from the latest
// back, each of them so short that it hands over all there is.

import { matchRanges, queryTerms } from './search.js';

/** The most matches Cindy hands over for one question: with so many there may be others. */
export const POOL = 50;
/** Whether an answer of search_chat_history may have left something out. (Another computer does not say how many there are.) */
export const poolFull = (page) => page.pool_capped === true || page.pool_size >= POOL;

const ROWS = 20; // of a page
const CALLS = 16; // for one page, or more until it has got somewhere
const FEW = POOL / 4; // a stretch with fewer: the next one can be longer

const HAN = /\p{Script=Han}/u;
const newest = (a, b) => b.at - a.at || (a.id < b.id ? 1 : -1);

/** The words as Cindy takes them (it looks for messages with any of them), the longest first: that one comes up least, as a rule. */
function wordsOf(query) {
  const size = (w) => Array.from(w).reduce((n, c) => n + (HAN.test(c) ? 2 : 1), 0);
  const words = [...new Set(query.match(/[\p{L}\p{N}][\p{L}\p{N}\p{M}]*/gu) || [query])];
  return words.sort((a, b) => size(b) - size(a));
}

/**
 * Asking Cindy (`ask`, see chatHits) about these words: fits(m), whether a message has all of them; calls(), how often it was asked;
 *  - stretch(text, from, to): the matches of a stretch of time, { hits, full }; `full`: more of them than Cindy hands
 *    over, so only its first few (`most`: as many as it gives);
 *  - together(from, to, most): those with all of the words that turn up when it is asked for each word by itself, { hits,
 *    every }. Asked for all the words, 50 short messages with one of them can hide a long one that has each of them
 *    once. `every`: there are no others, as one of the words is in fewer messages than Cindy hands over. `most`: look
 *    hard for at least one.
 */
function questions(ask, query) {
  const terms = queryTerms(query);
  const words = wordsOf(query);
  const fits = (m) => Boolean(matchRanges(m.text, terms));
  let calls = 0;
  const stretch = async (text, from, to, most = false) => {
    const hits = [];
    for (let cursor = '', n = 0; ;) {
      calls++;
      const a = await ask(text, { from, to, cursor });
      hits.push(...a.hits);
      n += a.size;
      const full = a.full || n >= POOL;
      if ((full && !most) || !a.next) return { hits, full };
      cursor = a.next;
    }
  };
  const together = async (from, to, most) => {
    const found = [];
    for (const word of words) {
      const { hits, full } = await stretch(word, from, to, most);
      found.push(...hits.filter(fits));
      if (!full) return { hits: found, every: true };
    }
    if (most && !found.length) found.push(...(await stretch(query, from, to, true)).hits.filter(fits));
    return { hits: found, every: false };
  };
  return { words, fits, stretch, together, calls: () => calls };
}

/** Where to cut a stretch of time Cindy hands over only the best matches (`hits`) of: the later part is asked about next. */
function cut(hits, from, to) {
  const at = hits.map((m) => m.at);
  const last = Math.max(...at);
  // All at one moment (brought in from elsewhere): what came after it goes first, then that moment by itself.
  if (last === Math.min(...at)) return last > from ? last : from + 1;
  // They are from all over it, as a rule, so from the latest of them on there are only few. Equally good ones come the
  // oldest first, though, and may all be from its beginning: at least half of it goes.
  return Math.max(last, from + Math.floor((to - from) / 2));
}

/** The first ROWS of them, each once, and where the next page goes on. Those of one moment stay together. */
function page(found, next) {
  const hits = [...new Map(found.map((m) => [m.id, m])).values()].sort(newest);
  let n = Math.min(ROWS, hits.length);
  while (n && n < hits.length && hits[n].at === hits[n - 1].at) n++;
  return n < hits.length ? { hits: hits.slice(0, n), next: hits[n - 1].at } : { hits, next };
}

/**
 * A page of them: { hits (the latest first), next (the page after has what is before this moment; 0: that was
 * the beginning), any }. Words that were never said together bring the messages with any of them (`any`, for the
 * page after too).
 *  - ask(text, { from, to, cursor }) → { hits: [{ id, at, text, … }], size (how many Cindy gave, also such as cannot be
 *    shown), full (poolFull), next (Cindy's cursor, '' at the end) }: what Cindy finds from `from` until `to` (ms; 0: no
 *    such end);
 *  - since, before: between which moments (0: from its beginning, up to now); now: the clock (ms);
 *  - late(): it has taken long enough: what there is by now is the page.
 * A page can be empty with more to come: many messages, and none so far with all of the words.
 */
export async function chatHits({ ask, query, since = 0, before = 0, any = false, now, late = () => false }) {
  const { words, fits, stretch, together, calls } = questions(ask, query);
  const done = (found, next) => ({ ...page(found, next), any });

  const best = await stretch(query, since, before);
  let found = best.hits.filter(fits);
  let every = !best.full;
  if (best.full && !any && words.length > 1) {
    const each = await together(since, before, !before && !found.length);
    found.push(...each.hits);
    every = each.every && (found.length > 0 || before > 0);
  }
  if (!before) any = !found.length;
  if (every) return done(any ? best.hits : found, 0);

  const word = any ? query : words[0];
  found = [];
  let to = before; // (0: now)
  let from = cut(best.hits, since, before || now);
  while (found.length < ROWS && (calls() < CALLS || to === before) && !(found.length && late())) {
    let { hits, full } = await stretch(word, from, to);
    if (full && (to || now) - from > 1) {
      from = cut(hits, from, to || now);
      continue;
    }
    if (full) ({ hits } = await stretch(word, from, to, true)); // one moment: there is no telling them apart
    found.push(...(any ? hits : hits.filter(fits)));
    if (from <= since) return done(found, 0);
    const span = Math.max(1, (to || now) - from) * (hits.length < FEW ? 4 : 1);
    to = from;
    from = Math.max(since, to - span);
  }
  return done(found, to);
}

/** The latest message with all of the words that turns up without going through everything `ask` is about (as in chatHits), or null. */
export async function oneHit({ ask, query, since = 0 }) {
  const { hits } = await questions(ask, query).together(since, 0, true);
  return hits.sort(newest)[0] || null;
}
