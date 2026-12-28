// In the details of someone as a list (app.js _drawList): their chats with what was sent out from each, and names that go to whom they are.
// Strings of HTML, which app.js puts into its rows.

import { truncateText } from '../shared/util.js';
import { sentGroupName } from '../requirements/groups.js';
import { sentOut, sentWords } from '../office/sentwork.js';
import { STATUS_PRIORITY } from '../office/model.js';
import { escHtml, pillClass, reqSwatch, reqStyle, counted } from '../workbench/parts.js';

export const SENT_SHOWN = 8; // of what was sent out, until the rest is asked for
export const CHATS_SHOWN = 4; // chats that are listed though nothing was sent from them

/** A name that selects whom it is and goes there (data-pick). */
export const goTo = (id, name) => `<button type="button" class="sp-pick" data-pick="${escHtml(id)}">${escHtml(name)}</button>`;

/** A chat's name, that opens it in Cindy (data-chat): a buddy's group or IM chat by its id, OWN_CHAT the one with the owner. */
export const OWN_CHAT = 'own';
const OUT = '<svg class="sp-out" viewBox="0 0 16 16" aria-hidden="true"><path d="M5.5 4h6.5v6.5M11.6 4.4 4 12"/></svg>';
const openChat = (id, name, title, picked) => `<button type="button" class="sp-pick sp-go" data-chat="${escHtml(id)}" title="${escHtml(title)}"${picked ? ' aria-current="true"' : ''}>${escHtml(name)}${OUT}</button>`;

// How much of a name stands in a sentence, of a chat's in one, and of a chat's in the list: Chinese characters, or letters of
// half their width.
const NAME_CHARS = 24;
const CHAT_CHARS = 20;
const TITLE_CHARS = 32;
const cut = (text, n) => truncateText(text, /[\u2e80-\u9fff\uac00-\ud7a3]/.test(text) ? n : Math.round(n * 1.8));

/**
 * Who sent something and from where, in a sentence, '' for nobody. `groups`: the group chats (validateGroups); `go`: as HTML,
 * the sender's name a button that goes there.
 */
export function sentLine(e, entities, t, groups, go = false) {
  const w = sentWords(e, entities, (sentIn, buddy) => sentGroupName(sentIn, buddy, groups?.items));
  if (!w) return '';
  const name = cut(w.name, NAME_CHARS);
  const chat = cut(w.chat, CHAT_CHARS);
  return t(w.key, go ? { name: w.id ? goTo(w.id, name) : escHtml(name), chat: escHtml(chat) } : { name, chat });
}

/** In which of a buddy's chats a helper was called; '' for any other. */
export function helpsIn(w, t, groups) {
  if (!w.helpsIn) return '';
  const { title, group } = w.helpsIn;
  const chat = group ? sentGroupName(w.helpsIn, w.parentCompanion, groups?.items) : title;
  return t(group ? 'sent_helpGroup' : 'sent_helpChat', { chat: cut(chat || t('untitled'), CHAT_CHARS) });
}

const dot = (e) => `<span class="req-dot ${pillClass(e)}" aria-hidden="true"></span>`;
const stateOf = (e) => (e.quiet ? 'status_quiet' : `status_${e.status}`);

/** People by name, each with how they are doing and a few more words: helpers, or what was sent out. `more(e)`: those words, as HTML. */
export const peopleList = (list, { t, name, more = () => '' }) =>
  list.map((x) => `<li>${dot(x)}${goTo(x.id, name(x))} <span class="sp-state">${escHtml(t(stateOf(x)))}${more(x)}</span></li>`).join('');

/** Whoever needs the owner first, empty desks last. */
export const byUrgency = (a, b) => Number(Boolean(a.quiet)) - Number(Boolean(b.quiet)) || STATUS_PRIORITY[a.status] - STATUS_PRIORITY[b.status] || b.lastActivityAt - a.lastActivityAt;

/**
 * What came out of someone: of a buddy each chat with what was sent from it below, then the same of the conversation with the
 * owner; of a task or conversation what it sent. { key (the row's words), wide, html }, or null for nothing. `all`: with what
 * is folded away at first; `control(chat, bare)`: the requirement a chat is in, `bare` without its group; `group(chat)`: the
 * group a chat is named after, which then stands for it; `picked`: the id of the chat the details were opened for.
 */
export function workList(e, entities, { t, all = false, name, control, group, picked = '' }) {
  const sent = sentOut(entities, e.id).sort(byUrgency);
  const parts = (e.sideChats || []).map((chat) => ({ chat, here: true, sent: [] }));
  const own = { chat: null, sent: [] };
  for (const x of sent) {
    let p = x.sentIn ? parts.find((y) => y.chat.id === x.sentIn.id) : own;
    if (!p) parts.push((p = { chat: x.sentIn, here: false, sent: [] })); // a chat gone quiet since
    p.sent.push(x);
  }
  const chats = parts.length;
  // Beside other chats the one with the owner is always there, as the way to it.
  if (own.sent.length || chats) parts.push(own);
  if (!parts.length) return null;
  let room = all ? Infinity : SENT_SHOWN;
  let heads = all ? Infinity : CHATS_SHOWN;
  let folded = 0;
  // The chat asked for is never folded away.
  if (picked) parts.sort((a, b) => Number(b.chat?.id === picked) - Number(a.chat?.id === picked));
  const html = parts.map(({ chat, here, sent: mine }) => {
    const shown = mine.slice(0, room);
    room -= shown.length;
    folded += mine.length - shown.length;
    if (!shown.length && chat && (!here || heads < 1)) {
      if (here) folded++;
      return '';
    }
    heads--;
    const tasks = peopleList(shown, { t, name });
    if (!chats) return tasks;
    const isPicked = Boolean(chat) && chat.id === picked;
    return `<li class="sp-lane${isPicked ? ' is-picked' : ''}">${chat ? chatHead(chat, here, { t, control, group, isPicked }) : `<span class="sp-chat">${openChat(OWN_CHAT, t('sent_own'), t('openInCindy'))}</span>`}${tasks ? `<ul class="sp-sent">${tasks}</ul>` : ''}</li>`;
  }).join('');
  const more = folded ? `<li><button type="button" class="sp-more" data-sent-more="true">${escHtml(counted(t, 'sent_more', folded))}</button></li>` : '';
  return { key: !sent.length ? 'field_chats' : chats ? 'sent_both' : 'field_delegated', wide: Boolean(chats && sent.length), html: `<ul class="sp-work ${chats ? 'sp-chats' : 'sp-sent'}">${html}${more}</ul>` };
}

function chatHead(chat, here, { t, control, group, isPicked }) {
  const g = group(chat);
  const title = g ? t('reqs_grpHc', g) : cut(chat.title || t('untitled'), TITLE_CHARS);
  const mark = g ? `<span style="${reqStyle(g.color)}">${reqSwatch(g)}</span> ` : '';
  // A group chat known by its name alone has no conversation to open.
  const head = chat.id.startsWith('session:') ? openChat(chat.id, title, t('openInCindy'), isPicked) : escHtml(title);
  return `${here ? dot(chat) : ''}<span class="sp-chat">${mark}${head}${here ? ' · ' + escHtml(t('status_' + chat.status)) : ''}</span>${here ? control(chat, Boolean(g)) : ''}`;
}
