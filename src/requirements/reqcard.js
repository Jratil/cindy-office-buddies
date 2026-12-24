// The card at the end of a chat in which a requirement was handed in: it asks the owner whether it is done. All of its looks and words are
// here. Cindy lets a plugin's card have HTML and CSS alone, without classes and ids, so the rules go by element and by Cindy's own marks
// (data-ghost-…). On a phone Cindy draws the lines and the buttons itself: every line is a block of its own, every button has a label.

import { REQ_HEX } from './requirements.js';

const TEXT_MAX = 240; // characters of what was done: a computer shows three lines of it, a phone all

const WORDS = {
  zh: {
    waiting: '待验收', open: '进行中', accepted: '已验收', again: '已交回，继续做', gone: '这个需求已经删掉了', moved: '最新的一张在下面',
    accept: '验收', more: '继续做', ask: '还要改什么？', undo: '撤销', accepting: '正在验收…', sending: '正在发…',
    quote: (s) => `「${s}」`, day: (d, clock) => `${d.getMonth() + 1}月${d.getDate()}日 ${clock}`,
  },
  en: {
    waiting: 'To review', open: 'In progress', accepted: 'Accepted', again: 'Sent back to keep going', gone: 'This requirement was deleted', moved: 'The latest one is further down',
    accept: 'Accept', more: 'Keep going', ask: 'What is still to do?', undo: 'Undo', accepting: 'Accepting…', sending: 'Sending…',
    quote: (s) => `“${s}”`, day: (d, clock) => `${d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}, ${clock}`,
  },
};
const STATUS = { waiting: 'waiting', accepted: 'success' }; // a phone's sign before the name; the others have none, for a card stays as it is
const COLOR = { waiting: 'color-mix(in srgb,var(--status-bar-accent,#ea6b17) 80%,var(--text-primary,#1f1f1f))', accepted: 'var(--status-success,#177c3c)' };
const ASKS = ['waiting', 'open'];

const css = (state, quiet) => `[data-ghost-placement]{box-sizing:border-box;padding:${quiet ? '9px 10px 9px 16px' : '11px 12px 13px 16px'};border:1px solid var(--border-default,#e4e4e0);border-radius:12px;background:var(--surface-elevated,#fdfdf8);color:var(--text-primary,#1f1f1f);font-size:13px;line-height:20px}
section{display:grid;grid-template-columns:minmax(0,1fr) auto;column-gap:16px;align-items:center}
header{display:flex;align-items:center;gap:8px;min-width:0;min-height:32px}
i{flex:none;width:10px;height:10px;border-radius:3px}
header span{display:none}
header div{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
header div:nth-of-type(1){font-size:14px;font-weight:600}
header div:nth-of-type(2){flex:none;font-size:12px;font-weight:500;color:${COLOR[state] || 'var(--text-secondary,#707070)'}}
${state === 'accepted' ? 'header div:nth-of-type(2)::before{content:"✓";margin-right:4px;font-weight:700}\n' : ''}p{grid-column:1/-1;margin:2px 4px 0 18px;color:var(--text-secondary-mid,#4d4d4d);display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:3;overflow:hidden;overflow-wrap:anywhere}
footer{grid-row:1;grid-column:2;display:flex;flex-direction:row-reverse;gap:8px}
button{box-sizing:border-box;height:32px;padding:0 16px;border:1px solid var(--border-default,#e4e4e0);border-radius:16px;background:transparent;color:var(--text-primary,#1f1f1f);font:500 13px system-ui,-apple-system,sans-serif;white-space:nowrap;cursor:pointer}
button:hover{background:var(--surface-chip,#efefea)}
button[data-ghost-primary]{min-width:68px;border-color:transparent;background:var(--accent-cta-bg,#3c3f43);color:var(--accent-pure-cta-fg,#fcfcfc)}
button[data-ghost-primary]:hover{opacity:.88}
button:focus-visible{outline:2px solid var(--focus-ring,#417cdd);outline-offset:2px}
${quiet ? 'button{border-color:transparent;color:var(--text-secondary,#707070)}\n' : ''}@media(max-width:480px){${quiet ? '' : '[data-ghost-placement]{padding:10px 14px 14px}section{display:block}p{margin:2px 0 0}footer{margin-top:12px}footer button{flex:1;padding:0 8px}'}}`;

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const brief = (s) => { const all = [...String(s).trim()]; return all.length > TEXT_MAX ? all.slice(0, TEXT_MAX - 1).join('').trim() + '…' : all.join(''); };

/** When it was accepted: the time, with the day unless it is today. */
function whenText(at, now, w) {
  const d = new Date(at);
  const clock = [d.getHours(), d.getMinutes()].map((n) => String(n).padStart(2, '0')).join(':');
  return d.toDateString() === new Date(now).toDateString() ? clock : w.day(d, clock);
}

/**
 * A button that was pressed, by the action Cindy names: { act: 'accept' | 'again' | 'undo', id, since }, null for one that is no button of this
 * card. The action has the requirement's number, and to undo also since when it had waited (0: it had not), so that nothing has to be
 * kept for a card.
 */
export function pressedReq(action) {
  const m = /^req:(accept|again|undo):([0-9a-z]{4,12})(?::([0-9a-z]{1,10}))?$/.exec(typeof action === 'string' ? action : '');
  return m ? { act: m[1], id: m[2], since: m[3] ? parseInt(m[3], 36) : 0 } : null;
}

/**
 * The card: { html, height (about) }. `state`: waiting for the owner's word, open (in progress again), accepted (`at`; `since`: when it had
 * begun to wait), again (sent back with `line`), gone (deleted) or moved (a newer card is further down). `id`, `name`, `color`: the
 * requirement's; `report`: what was done.
 */
export function reqCard({ state, id = '', name = '', color = '', report = '', line = '', at = 0, since = 0, now = Date.now(), lang = 'zh' }) {
  const w = WORDS[lang] || WORDS.zh;
  const text = ASKS.includes(state) ? brief(report) : state === 'again' && line ? w.quote(brief(line)) : '';
  const button = (act, label, more = '') => `<button data-ghost-action="req:${act}"${more} aria-label="${label}">${label}</button>`;
  const buttons = ASKS.includes(state)
    ? button(`accept:${id}`, w.accept, ` data-ghost-primary data-ghost-pending-label="${w.accepting}"`) + button(`again:${id}`, w.more, ` data-ghost-prompt="${w.ask}" data-ghost-pending-label="${w.sending}"`)
    : state === 'accepted' ? button(`undo:${id}${since ? `:${since.toString(36)}` : ''}`, w.undo) : '';
  const quiet = !text && !ASKS.includes(state);
  const said = w[state] + (state === 'accepted' && at ? ` · ${whenText(at, now, w)}` : '');
  const head = (REQ_HEX[color] ? `<i style="background:${REQ_HEX[color]}"></i>` : '') + (STATUS[state] ? `<span data-ghost-status="${STATUS[state]}"></span>` : '');
  const html = `<style>${css(state, quiet)}</style><div data-ghost-placement="turn-end" data-ghost-width="full"><section>` +
    `<header>${head}<div>${esc(name)}</div><div>${esc(said)}</div></header>${text ? `<p>${esc(text)}</p>` : ''}${buttons ? `<footer>${buttons}</footer>` : ''}</section></div>`;
  return { html, height: quiet ? 52 : 58 + 20 * Math.min(3, Math.ceil([...text].length / 50)) };
}
