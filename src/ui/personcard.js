// The details of somebody as a card, which says one thing first: how they are doing, then what there is to say about it or what they ask, their
// work in one list with what needs the owner on top, and where it all belongs. Strings of HTML that app.js _drawCard puts into the panel. The
// details as a list of all there is are app.js _drawList and ui/sentlist.js; which of the two opens is a setting (DETAILS).

import { formatAgo, formatDuration, plainReply, truncateText } from '../shared/util.js';
import { friendlyRequestTitle } from '../office/oneliner.js';
import { looksStuck, quietMs } from '../office/cues.js';
import { sentOut } from '../office/sentwork.js';
import { escHtml, reqStyle, reqSource, reqSwatch, counted } from '../workbench/parts.js';
import { byUrgency, OWN_CHAT } from './sentlist.js';

/** What the details can be; the first without a choice. */
export const DETAILS = Object.freeze(['card', 'list']);

export const ROWS_SHOWN = 6; // of somebody's work, until the rest is asked for
const QUIET_SHOWN = 3; // where nothing else is going on
const MIN = 60000;
const LONG = 160; // characters, or …
const LONG_LINES = 5; // … lines that a text may have before it is cut

const svg = (cls, d) => `<svg class="${cls}" viewBox="0 0 16 16" aria-hidden="true"><path d="${d}"/></svg>`;
const DOWN = svg('pc-i', 'M3.5 6 8 10.5 12.5 6');
const RIGHT = svg('pc-i', 'M6 3.5 10.5 8 6 12.5');
const OUT = svg('pc-i', 'M5.5 4h6.5v6.5M11.6 4.4 4 12');
/** The way back, in front of the name of whom the card came from. */
export const CARD_BACK = svg('pc-i', 'M10 3.5 5.5 8l4.5 4.5');

const kindOf = (ask) => (['question', 'permission', 'plan'].includes(ask?.kind) ? ask.kind : 'other');

/**
 * How somebody, or a buddy's chat, is doing: { tone ('wait' | 'error' | 'live' | 'done' | 'idle'), word, more (a few words more) }. `ask`: the
 * request that is answered in their card, waiting since `askedAt`; `away`: what they do meanwhile.
 */
export function cardState(e, { t, lang, now, ask = null, askedAt = 0, away = '' }) {
  const since = (key, at) => (at && now - at >= MIN ? t(key, { d: formatDuration(now - at, lang) }) : '');
  const last = e.lastActivityAt ? formatAgo(e.lastActivityAt, now, lang) : '';
  if (ask || e.status === 'awaiting') return { tone: 'wait', word: t('pc_wait_' + kindOf(ask || e.interactions?.[0])), more: since('pc_waited', askedAt || (ask ? 0 : e.lastActivityAt)) };
  if (e.status === 'error') return { tone: 'error', word: t('status_error'), more: since('pc_stopped', e.lastActivityAt) };
  if (looksStuck(e, now)) return { tone: 'wait', word: t('pc_stuck'), more: t('pc_silent', { d: formatDuration(quietMs(e, now), lang) }) };
  if (e.status === 'running') return { tone: 'live', word: t('status_running'), more: e.startedAt ? since('pc_busy', e.startedAt) : last && t('pc_last', { ago: last }) };
  if (e.status === 'offline') return { tone: 'idle', word: t('status_offline'), more: last && t('pc_last', { ago: last }) };
  if (e.quiet) return { tone: 'idle', word: t('pc_quiet'), more: last && t('pc_last', { ago: last }) };
  const done = e.status === 'done';
  const more = [done ? last : last && t('pc_last', { ago: last }), away].filter(Boolean).join(t('desk_join'));
  return { tone: done ? 'done' : 'idle', word: t(done ? (e.unread ? 'status_unread' : 'status_done') : 'status_idle'), more };
}

/**
 * What came of it: { text, recap (whether that is the summary) }. A summary says more than the last answer, as long as nothing came after it;
 * while somebody is at it, or waits for the owner, neither is what there is to say first.
 */
function resultOf(e, recap) {
  if (['awaiting', 'error', 'running'].includes(e.status)) return { text: '', recap: false };
  const reply = e.reply ? plainReply(e.reply.text) : '';
  const upTo = recap ? recap.made || recap.at : 0;
  const late = Boolean(recap && reply && upTo && e.lastActivityAt > upTo + MIN);
  return recap && !late ? { text: recap.text, recap: true } : { text: reply, recap: false };
}

/** A text, cut after a few lines until all of it is asked for (`whole`). */
function textHtml(text, whole, t) {
  const long = text.length > LONG || text.split('\n').length > LONG_LINES;
  const more = long ? `<button type="button" class="pc-more" data-whole="true" aria-expanded="${whole}">${escHtml(t(whole ? 'pc_less' : 'pc_whole'))}</button>` : '';
  return `<p class="pc-text${long && !whole ? ' is-cut' : ''}">${escHtml(text)}</p>${more}`;
}

/**
 * What there is to say now, '' for nothing: why somebody stopped, what they are doing, what came of it. `recap`: the summary of their
 * conversation (app.js _recapOf), `when`: of when it is; `alone`: nothing else is shown of them, so that an older answer has its place here;
 * `day`: something about this day of theirs; `whole`: all of a long text.
 */
export function cardSay(e, { t, lang, recap = null, when = '', alone = false, day = '', whole = false }) {
  const small = (text) => (text ? `<small>${escHtml(text)}</small>` : '');
  const line = (text) => (text ? `<p class="pc-text">${escHtml(text)}</p>` : '');
  if (e.status === 'awaiting') {
    const asks = (e.interactions || []).map((r) => friendlyRequestTitle(r, lang)).filter(Boolean);
    return asks.map(line).join('') + small(t('pc_there'));
  }
  if (e.status === 'error') return line(e.usageLimit ? t('usage_limit') : e.errorText ? truncateText(e.errorText, 300) : '') + small(e.via ? t('pc_via', { title: e.via }) : '');
  if (e.status === 'running') {
    const step = e.phase ? t(e.phaseInferred ? 'pc_guess' : e.summary || e.via ? 'pc_step' : 'pc_doing', { what: t('phase_' + e.phase) }) : '';
    const doing = e.summary || (e.via ? t('pc_via', { title: e.via }) : '');
    return (doing ? line(doing) + small(step) : line(step)) + small(day);
  }
  const buddy = e.kind === 'companion';
  const { text, recap: summed } = resultOf(e, recap);
  if (!text || (buddy && e.status !== 'done' && !alone)) return day ? line(day) : '';
  const stages = summed && recap.count ? ` ${stagesHtml(recap, t)}` : '';
  const of = summed ? `<small>${escHtml(when ? t('pc_recapAt', { when }) : t('pc_recap'))}${stages}</small>` : '';
  return textHtml(text, whole, t) + of + small(day);
}

const stagesHtml = (recap, t) => act('data-stages="true"', t('search_viewStages', { n: recap.count }));

/** The mark in front of a row, as in the top bar's counters. */
const MARKS = { awaiting: 'wait', error: 'error', running: 'live', done: 'done' };
const markOf = (e) => `<span class="sico sico-${(!e.quiet && MARKS[e.status]) || 'idle'}" aria-hidden="true"></span>`;

/**
 * What somebody has going: a buddy's chats, what was sent out, and who helps: [{ e, what: 'chat' | 'sent' | 'helper' | 'own' }], what needs the
 * owner first, empty desks last. `own`: with the buddy's own chat with the owner, for where the card is about something else.
 */
export function cardRows(e, entities, helpers = [], own = false) {
  const rows = [
    ...sentOut(entities, e.id).map((x) => ({ e: x, what: 'sent' })),
    ...(e.sideChats || []).map((x) => ({ e: x, what: 'chat' })),
    ...helpers.map((x) => ({ e: x, what: 'helper' })),
  ].sort((a, b) => byUrgency(a.e, b.e));
  return own ? [{ e, what: 'own' }, ...rows] : rows;
}

/** What a row says under its name: what it waits for or why it stopped, else what it is and where it came from. */
function noteOf({ e, what }, { t, lang, now, groupOf, chatName }) {
  if (what === 'own') return escHtml(plainReply(e.reply?.text).split('\n').filter(Boolean).join(' ')) || escHtml(t('pc_ownTalk'));
  if (e.status === 'awaiting') {
    const [ask] = e.interactions || [];
    const title = friendlyRequestTitle(ask, lang);
    return escHtml(t('pc_wait_' + kindOf(ask)) + (title ? t('pc_colon') + title : ''));
  }
  if (e.status === 'error' && (e.usageLimit || e.errorText)) return escHtml(e.usageLimit ? t('usage_limit') : e.errorText);
  if (looksStuck(e, now)) return escHtml(t('pc_stuckFor', { d: formatDuration(quietMs(e, now), lang) }));
  const g = groupOf(e);
  const mark = g ? `<span style="${reqStyle(g.color)}">${reqSwatch(g)}</span>` : '';
  if (what === 'chat') return mark + escHtml(g ? t('pc_inGroup', { chat: g.name }) : t('pc_otherChat'));
  if (what === 'helper') return escHtml(e.status === 'running' && e.phase ? t('pc_helperAt', { what: t('phase_' + e.phase) }) : t('pc_helper'));
  const from = g ? g.name : e.sentIn ? chatName(e) : '';
  return mark + escHtml(from ? t('pc_sentFrom', { chat: from }) : t('pc_sent'));
}

/**
 * One row of a list: `go`, the attribute that says where it goes ('' for nowhere), `note` under its name (HTML), `state` for who does not see the
 * mark, and `out`, a second button at its end.
 */
function lineHtml({ mark = '', title, state = '', note = '', time = '', go = '', out = '', quiet = false }) {
  const tag = go ? 'button' : 'div';
  return `<li class="pc-row${quiet ? ' is-quiet' : ''}"><${tag}${go ? ` type="button" ${go}` : ''} class="pc-go">${mark || '<i></i>'}<span class="pc-what"><b>${escHtml(title)}</b>${state ? `<span class="sr-only">${escHtml(state)}</span>` : ''}` +
    `${note ? `<small>${note}</small>` : ''}</span>${time ? `<time>${escHtml(time)}</time>` : ''}</${tag}>${out}</li>`;
}

/** One of somebody's: the row goes to it, and what comes up at its end under the pointer opens it in Cindy at once. */
function rowHtml(row, ctx) {
  const { e, what } = row;
  const { t, lang, now, name } = ctx;
  const title = what === 'own' ? t('sent_own') : name(e, ctx.groupOf(e));
  const goes = what === 'chat' ? 'lane' : what === 'own' ? 'chat' : 'pick';
  const quiet = Boolean(e.quiet);
  return lineHtml({
    mark: markOf(e), title, quiet, state: t(quiet ? 'pc_quiet' : 'status_' + e.status), note: quiet ? '' : noteOf(row, ctx), time: formatAgo(e.lastActivityAt, now, lang),
    go: `data-${goes}="${escHtml(what === 'own' ? OWN_CHAT : e.id)}"`,
    out: what === 'own' ? '' : `<button type="button" class="pc-out" data-out="${escHtml(e.id)}" aria-label="${escHtml(t('pc_openLabel', { title }))}">${escHtml(t('pc_openRow'))}${OUT}</button>`,
  });
}

const headHtml = (title, n, more = '') => `<h3>${escHtml(title)}<em>${n || ''}</em>${more ? `<span>${escHtml(more)}</span>` : ''}</h3>`;

/**
 * Somebody's work under its heading, '' for none. `rows` as cardRows has them; `title`; `total`: how many they did in all, 0: not known; `all`:
 * with those beyond the first few; `quietOpen`: with the empty desks, which are folded away while there is anything else. `name(e, group)`: what
 * a row is called, `groupOf(e)`: the group chat it goes with, or null, `chatName(e)`: the chat it was sent from.
 */
export function cardWork(rows, { title, total = 0, all = false, quietOpen = false, ...ctx }) {
  if (!rows.length) return '';
  const { t } = ctx;
  const busy = rows.filter((r) => !r.e.quiet || r.what === 'own');
  const quiet = rows.filter((r) => !busy.includes(r));
  const shown = all ? busy : busy.slice(0, ROWS_SHOWN);
  const more = busy.length - shown.length;
  const seen = quietOpen || quiet.length <= (busy.length ? 0 : QUIET_SHOWN) ? quiet : busy.length ? [] : quiet.slice(0, QUIET_SHOWN);
  const left = quiet.length - seen.length;
  const fold = (key, attr, open, n) => `<li><button type="button" class="pc-fold" data-${attr}="true" aria-expanded="${open}">${open ? DOWN : RIGHT}${escHtml(counted(t, key, n))}</button></li>`;
  const line = (list) => list.map((r) => rowHtml(r, ctx)).join('');
  return `${headHtml(title, rows.length, total ? counted(t, 'pc_total', total) : '')}<ul class="pc-rows">${line(shown)}${more ? fold('pc_moreRows', 'sent-more', false, more) : ''}` +
    `${left ? line(seen) + fold('pc_moreQuiet', 'quiet', false, left) : (busy.length && quiet.length ? fold('pc_quietOnes', 'quiet', true, quiet.length) : '') + line(seen)}</ul>`;
}

/**
 * The whiteboard's lists the same way, what needs the owner first and none that is empty. `s`: the day's summary (office/summary.js), `name(e)`
 * and `team(e)`: what somebody and the area they sit in are called, `has(id)`: whether that is somebody of the office.
 */
export function cardBoard(s, { t, lang, name, team, has }) {
  const go = (e) => `data-pick="${escHtml(e.id)}"`;
  const d = (ms) => formatDuration(ms, lang);
  const list = (head, items, max, line, n = items.length) => {
    if (!items.length) return '';
    const more = n - Math.min(max, items.length);
    return `${headHtml(head, n)}<ul class="pc-rows">${items.slice(0, max).map((x) => lineHtml(line(x))).join('')}${n && more > 0 ? `<li class="pc-rest">${escHtml(t('more_n', { n: more }))}</li>` : ''}</ul>`;
  };
  const why = (e) => (e.usageLimit ? t('usage_limit') : e.errorText || t('status_error'));
  return [
    list(t('status_awaiting'), s.waiting, 5, ({ e, ms }) => ({ mark: markOf(e), title: name(e), note: escHtml(team(e)), time: d(ms), go: go(e) })),
    list(t('board_errors'), s.errors, 6, (e) => ({ mark: markOf(e), title: name(e), note: escHtml(why(e)), time: formatAgo(e.lastActivityAt, s.now, lang), go: go(e) })),
    list(t('field_stuck'), s.stuck, 5, ({ e, ms }) => ({ mark: markOf(e), title: name(e), note: escHtml(t('pc_silent', { d: d(ms) })), go: go(e) })),
    list(t('board_done'), s.done, 8, (e) => ({ mark: markOf(e), title: name(e), note: escHtml(team(e)), time: formatAgo(e.lastActivityAt, s.now, lang), go: go(e) })),
    list(t('board_f_busiest'), s.busiest, 3, (r) => ({ title: r.name, time: t(r.running ? 'board_handled_running' : 'board_handled', { n: r.n, r: r.running }), go: has(r.teamId) ? go({ id: r.teamId }) : '' }), 0),
  ].filter(Boolean).map((x) => `<section>${x}</section>`).join('');
}

/** Words that are there when they are asked for. */
export const cardMore = (name, text, open) => `<button type="button" class="pc-fold" data-whole="true" aria-expanded="${open}">${open ? DOWN : RIGHT}${escHtml(name)}</button>${open ? `<p class="pc-how">${escHtml(text)}</p>` : ''}`;

/** The rows of where it belongs: [name, value (HTML), the button at its end (HTML), more under it (HTML)]. */
export const cardFacts = (rows) => rows.map(([k, v, act = '', under = '']) => `<dt>${escHtml(k)}</dt><dd class="pc-fact"><span class="pc-cut">${v}</span>${act}</dd>${under ? `<dd class="pc-under">${under}</dd>` : ''}`).join('');

/** What the conversation is about, among the rest where the bubble says something else; null when it is what that says, or there is none. */
export function factRecap(e, recap, when, whole, t) {
  if (!recap || resultOf(e, recap).recap) return null;
  const text = `<button type="button" class="said${whole ? ' is-whole' : ''}" data-recap="true" aria-expanded="${whole}"><span>${escHtml(recap.text)}</span></button>`;
  return [t('field_summary'), `<span class="sp-none">${escHtml(when)}</span>`, recap.count ? stagesHtml(recap, t) : '', text];
}

const act = (attrs, text, label = '') => `<button type="button" class="pc-link" ${attrs}${label ? ` aria-label="${escHtml(label)}"` : ''}>${escHtml(text)}</button>`;

/** Where it came from: a group chat with what was said there (`words`, HTML) and the way to it, or a chat of the buddy's own. */
export function factFrom({ group, chat, words, title }, t) {
  if (group) return [t('sent_from'), `<span style="${reqStyle(group.color)}">${reqSwatch(group)}</span> ${escHtml(t('reqs_grpHc', { name: group.name }))}`, act('data-asked="go"', t('reqs_toGroup'), t('reqs_toGroupLabel', { title })), words];
  const opens = chat.id && chat.id.startsWith('session:');
  return [t('sent_from'), escHtml(t('pc_quoted', { text: chat.title || t('untitled') })), opens ? act(`data-chat="${escHtml(chat.id)}"`, t('pc_openRow'), t('pc_openLabel', { title: chat.title || t('untitled') })) : ''];
}

/** The requirement it is in, and the button to the menu that puts it in one. */
export function factReq(q, id, title, t) {
  const attrs = `data-req-for="${escHtml(id)}" aria-haspopup="menu" aria-expanded="false"`;
  if (!q) return [t('reqs_field'), `<span class="sp-none">${escHtml(t('pc_noReq'))}</span>`, act(attrs, t('reqs_assign'), t('reqs_assignLabel', { title }))];
  return [t('reqs_field'), `<span style="${reqStyle(q.color)}">${reqSwatch(q)}</span> ${escHtml(q.name)}${reqSource(q)}`, act(attrs, t('reqs_change'), t('reqs_changeLabel', { title, name: q.name }))];
}

/** What the button at the foot does, by how they are doing: the key of its words. */
export function cardOpens(e, now) {
  if (e.status === 'awaiting') return 'pc_answer';
  if (e.status === 'error' || looksStuck(e, now)) return 'pc_look';
  return e.status === 'done' ? 'pc_result' : 'pc_open';
}
