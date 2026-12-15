// Searching the office: what was typed into words, texts matched against them with where they matched,
// and the rows the search shows. Pure: the logic page runs it over the buddies, the session list, what
// Cindy's own history search finds and the summaries; the page over the demo's made-up data. Nothing here
// is kept or sent anywhere.

/** The longest search (characters); Cindy's own history search takes 256. */
export const QUERY_MAX = 100;
/** At most this many rows of each kind in one answer; more messages come a page at a time. */
export const GROUP_MAX = Object.freeze({ buddies: 6, sessions: 12, summaries: 48, messages: 20 });
/** About this many characters of a text around where it matched. */
export const SNIPPET_CHARS = 90;
/** A title as a row shows it. */
export const TITLE_MAX = 80;

/** What was typed, as it is searched: one line, trimmed, at most QUERY_MAX characters. */
export function cleanQuery(text) {
  const line = typeof text === 'string' ? text.replace(/\s+/g, ' ').trim() : '';
  return Array.from(line).slice(0, QUERY_MAX).join('').trim();
}

/**
 * A text for comparing, the same length as the text (so a place in the one is a place in the other):
 * lower case, full-width letters, digits and signs as plain ones.
 */
export function fold(text) {
  let out = '';
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    const plain = code >= 0xff01 && code <= 0xff5e ? String.fromCharCode(code - 0xfee0) : code === 0x3000 ? ' ' : text[i];
    const low = plain.toLowerCase();
    out += low.length === 1 ? low : plain;
  }
  return out;
}

/** The words of a search, folded, each once. */
export function queryTerms(query) {
  return [...new Set(fold(cleanQuery(query)).split(' ').filter(Boolean))];
}

/** Sorted ranges [from, to) with those that touch or overlap made one. */
function merged(ranges) {
  const out = [];
  for (const [from, to] of ranges.slice().sort((p, q) => p[0] - q[0] || p[1] - q[1])) {
    const last = out[out.length - 1];
    if (last && from <= last[1]) last[1] = Math.max(last[1], to);
    else out.push([from, to]);
  }
  return out;
}

/**
 * Where the words are in `text`: merged ranges [from, to), every place of every word; null when one of
 * them is not in it (`any`: null only when none is).
 */
export function matchRanges(text, terms, any = false) {
  if (typeof text !== 'string' || !text || !terms.length) return null;
  const low = fold(text);
  const ranges = [];
  for (const term of terms) {
    let at = low.indexOf(term);
    if (at < 0 && !any) return null;
    for (; at >= 0; at = low.indexOf(term, at + term.length)) ranges.push([at, at + term.length]);
  }
  return ranges.length ? merged(ranges) : null;
}

/** Not between the two halves of a character written as a pair (emoji). */
function whole(text, at) {
  const c = text.charCodeAt(at);
  return at > 0 && at < text.length && c >= 0xdc00 && c <= 0xdfff ? at - 1 : at;
}

/**
 * `text` from `from` to `to` as parts to draw, [{ t, hit? }]: what matched marked, `…` at an end that is cut.
 * The parts' texts put together are what is shown, and nothing in them is markup.
 */
function partsOf(text, ranges, from, to) {
  const parts = [];
  const add = (t, hit) => {
    if (t) parts.push(hit ? { t, hit: true } : { t });
  };
  let at = from;
  if (from > 0) add('…');
  for (const [a, b] of ranges || []) {
    if (b <= from || a >= to) continue;
    add(text.slice(at, Math.max(a, from)));
    add(text.slice(Math.max(a, from), Math.min(b, to)), true);
    at = Math.min(b, to);
  }
  add(text.slice(at, to));
  if (to < text.length) add('…');
  return parts;
}

/** A title (or a name) with what matched marked, cut at its end when long. */
export function titleParts(text, terms) {
  const line = typeof text === 'string' ? text.replace(/\s+/g, ' ').trim() : '';
  const end = line.length > TITLE_MAX ? whole(line, TITLE_MAX) : line.length;
  return partsOf(line, matchRanges(line, terms, true), 0, end);
}

/**
 * A piece of a longer text around where it matched first (a little before it, the rest after), as
 * parts. A text none of the words is in (Cindy's search found it by its meaning) shows its beginning.
 */
export function snippetParts(text, terms, chars = SNIPPET_CHARS) {
  const line = typeof text === 'string' ? text.replace(/\s+/g, ' ').trim() : '';
  const ranges = matchRanges(line, terms, true);
  const first = ranges ? ranges[0][0] : 0;
  let from = Math.max(0, first - Math.round(chars / 4));
  let to = Math.min(line.length, from + chars);
  from = Math.max(0, Math.min(from, to - chars)); // near its end: more of what comes before instead
  from = whole(line, from);
  to = whole(line, to);
  return partsOf(line, ranges, from, to);
}

/** The text of parts, as shown. */
export function partsText(parts) {
  return (Array.isArray(parts) ? parts : []).map((p) => (p && typeof p.t === 'string' ? p.t : '')).join('');
}

const MESSAGE_CHARS = 60000; // a message is searched for its snippet this far in
const isObj = (x) => Boolean(x) && typeof x === 'object' && !Array.isArray(x);

/**
 * The words of a message as Cindy's history gives it (content parsed from JSON): a string, { text },
 * blocks [{ type: 'text', text }], questions ({ questions: [{ question }] }) or a plan ({ plan }). '' for none.
 */
export function messageText(content) {
  let text = '';
  if (typeof content === 'string') text = content;
  else if (Array.isArray(content)) text = content.map((b) => (typeof b === 'string' ? b : isObj(b) && typeof b.text === 'string' && (!b.type || b.type === 'text') ? b.text : '')).filter(Boolean).join('\n');
  else if (isObj(content)) {
    if (typeof content.text === 'string') text = content.text;
    else if (Array.isArray(content.content) || typeof content.content === 'string') return messageText(content.content);
    else if (Array.isArray(content.questions)) text = content.questions.map((q) => (isObj(q) && typeof q.question === 'string' ? q.question : '')).filter(Boolean).join('\n');
    else if (typeof content.question === 'string') text = content.question;
    else if (typeof content.plan === 'string') text = content.plan;
  }
  return text.slice(0, MESSAGE_CHARS);
}

/**
 * How well a name or title matches, smaller first: the whole search at its start, the whole search in it,
 * then its words apart.
 */
export function titleRank(title, query) {
  const t = fold(String(title || '').replace(/\s+/g, ' ').trim());
  const q = fold(cleanQuery(query));
  const at = q ? t.indexOf(q) : -1;
  return at === 0 ? 0 : at > 0 ? 1 : 2;
}

// ── Rows ──────────────────────────────────────────────────────────────────────────────────────
// A row: { kind: 'buddy' | 'session' | 'summary' | 'message', key (its own in one answer), title: parts,
// text: parts (a buddy's description, the summary, the message around the match; absent for none),
// at: ms (last activity, when the message was written; absent when not known), role: 'user' | 'assistant' (a
// message), place: { project?, device?, buddy? } (names to show), target: what the office opens for it —
// { kind: 'companion', companionId } or { kind: 'session', sessionId, deviceId?, fallbackCompanionId? }, and
// for a message also message: { id, at, role } (its row in Cindy's history: the logic page finds the link) }.
// A summary also has until (ms, when that work ended; absent when it is the moment it began).

/** Buddies by name or description: name matches first, then in the order given. `buddies`: [{ id, name, description, deviceName? }]. */
export function searchBuddies(buddies, query) {
  const terms = queryTerms(query);
  if (!terms.length) return [];
  const found = [];
  (buddies || []).forEach((b, i) => {
    if (!b || typeof b.id !== 'string' || !b.id) return;
    const name = String(b.name || '');
    const about = String(b.description || '');
    const byName = matchRanges(name, terms);
    if (!byName && !matchRanges(`${name} ${about}`, terms)) return;
    const row = { kind: 'buddy', key: `buddy:${b.id}`, title: titleParts(name, terms), target: { kind: 'companion', companionId: b.id } };
    if (about) row.text = snippetParts(about, terms);
    if (b.deviceName) row.place = { device: String(b.deviceName) };
    found.push({ row, rank: byName ? titleRank(name, query) : 3, i });
  });
  return found.sort((p, q) => p.rank - q.rank || p.i - q.i).slice(0, GROUP_MAX.buddies).map((f) => f.row);
}

/** Local calendar days, including today. 0 means the full history. */
export function searchSince(days, now) {
  if (!days) return 0;
  const d = new Date(now);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - days + 1);
  return d.getTime();
}

const newest = (a, b) => b.at - a.at || a.rank - b.rank || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0);

/** Browse recent chats without sending a blank query to Cindy's full-text search. */
export function searchSessions(sessions, query, max = GROUP_MAX.sessions, { since = 0, browse = false, offset = 0 } = {}) {
  const terms = queryTerms(query);
  if (!terms.length && !browse) return [];
  const found = [];
  for (const s of sessions || []) {
    if (!s || typeof s.id !== 'string' || !s.id || (s.at || 0) < since) continue;
    if (terms.length && !matchRanges([s.title, s.place?.project, s.place?.buddy].filter(Boolean).join(' '), terms)) continue;
    found.push({ key: sessionKey(s), at: s.at || 0, rank: terms.length ? titleRank(s.title, query) : 0, s });
  }
  return found.sort(newest).slice(offset, offset + max).map(({ key, s }) => rowOf('session', `session:${key}`, s, titleParts(s.title, terms)));
}

/** A task's start is the timestamp of its actual user message. The conversation's last activity is
 * separate and only orders the outer project list. Old notes without an anchor cannot be dated. */
export function searchSummaries(items, query, max = GROUP_MAX.summaries, { since = 0, browse = false, offset = 0, timeline = false } = {}) {
  const terms = queryTerms(query);
  if (!terms.length && !browse) return [];
  // A remembered description often has a conversational prefix. Only shorten for a second
  // attempt, never introducing a match on an empty string.
  const relaxed = terms.map((x) => x.replace(/^(?:帮我找一下|找一下|之前做过的|之前的|上次的|那个)+/u, '').replace(/(?:的那个|的事|那件事)$/u, '')).filter(Boolean);
  const found = [];
  for (const s of items || []) {
    if (!s || typeof s.id !== 'string' || !s.id || typeof s.summary !== 'string' || !s.summary) continue;
    if ((timeline || since || !terms.length) && !s.anchor) continue;
    const at = s.anchor?.at || s.at || 0;
    if (at < since) continue;
    const key = 'summary:' + sessionKey(s) + (s.anchor ? ':' + s.anchor.id : '');
    let text = s.summary;
    if (terms.length) {
      const words = (Array.isArray(s.keywords) ? s.keywords : []).filter((k) => typeof k === 'string');
      const own = [s.stageTitle, s.summary, ...words].filter(Boolean).join(' ');
      if (!s.anchor && !matchRanges(own, terms, true)) continue;
      const all = [own, s.title, s.place?.project, s.place?.buddy].filter(Boolean).join(' ');
      if (!matchRanges(all, terms) && !matchRanges(all, relaxed)) continue;
      // Found by a keyword alone: shown with that one, not with all of them.
      const by = matchRanges([s.stageTitle, s.summary].filter(Boolean).join(' '), terms, true) ? [] : words.filter((k) => matchRanges(k, terms, true));
      if (by.length) text += ' ' + by.join(' · ');
    }
    found.push({ key, at, rank: 0, s, text });
  }
  return found.sort(newest).slice(offset, offset + max).map(({ key, s, text }) => {
    const row = rowOf('summary', key, s, titleParts(s.title, terms));
    if (s.stageTitle) row.stageTitle = titleParts(s.stageTitle, terms);
    if (s.anchor) {
      row.target.message = { ...s.anchor };
      row.sessionAt = s.at;
      row.at = s.anchor.at;
      if (s.until > row.at) row.until = s.until; // the end of that work
    }
    row.text = snippetParts(text, terms, SNIPPET_CHARS * 2);
    return row;
  });
}

/** A message Cindy's search found, as a row: `m`: { id, sessionId, role, at, text }, `s`: its session as above. */
export function messageRow(m, s, query) {
  const terms = queryTerms(query);
  const row = rowOf('message', `message:${sessionKey(s)}:${m.id}`, s, titleParts(s.title, terms));
  row.text = snippetParts(m.text, terms);
  row.role = m.role === 'user' ? 'user' : 'assistant';
  // Keep the conversation's last activity separate from the time used to locate this message.
  if (Number.isFinite(s.at)) row.sessionAt = s.at;
  row.at = m.at;
  row.target = { ...row.target, message: { id: m.id, at: m.at, role: m.role } };
  return row;
}

/** A session on this computer by its id, one on another by both: the same wherever it was found. */
export function sessionKey(s) {
  return s.deviceId ? `${s.deviceId}::${s.id}` : s.id;
}

function rowOf(kind, key, s, title) {
  const row = { kind, key, title, target: { kind: 'session', sessionId: s.id } };
  if (s.deviceId) row.target.deviceId = s.deviceId;
  if (s.buddyId) row.target.fallbackCompanionId = s.buddyId;
  if (Number.isFinite(s.at)) row.at = s.at;
  if (s.projectKey) row.projectKey = s.projectKey;
  if (isObj(s.place)) row.place = s.place;
  return row;
}
