// What the office page and its workbench draw with.
import { REQ_HEX, REQ_COLORS, REQ_NAME_MAX } from '../requirements/requirements.js';
import { STATUSES } from '../office/model.js';
import { popIn, popOut } from '../ui/motion.js';

export const escHtml = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

/**
 * Writes HTML only when it is not what was written last, or a snapshot would reset scroll position and focus. innerHTML
 * cannot tell: the browser gives quotes back in another form. Whether it wrote.
 */
export function setHtml(el, html) {
  if (!el || el.__html === html) return false;
  el.__html = html;
  el.innerHTML = html;
  return true;
}

const chevron = (cls, d) => `<svg class="chip-svg ${cls}" viewBox="0 0 16 16" aria-hidden="true"><path d="${d}"/></svg>`;
/** The end of a menu's entry with more entries behind it, which come in from the right (ui/motion.js turnPage). */
export const MENU_MORE = chevron('menu-more', 'M6 3.5 10.5 8 6 12.5');
/** The head of those: what they are of, and the way back; `help`: with a "?" for what they are about (app.js _syncHelp). */
export const menuBack = (name, t, help = false) => `<div class="menu-head" role="none"><button type="button" class="menu-item menu-back" role="menuitem" tabindex="-1"${help ? ' aria-describedby="menuTip"' : ''} aria-label="${escHtml(t('menu_back', { name }))}" title="${escHtml(t('sumset_back'))}">${chevron('', 'M10 3.5 5.5 8 10 12.5')}<span class="menu-label">${escHtml(name)}</span></button>${help ? '<span class="menu-help" aria-hidden="true">?</span>' : ''}</div>`;

/** The field for a new requirement's name, in a menu. */
export const reqFormHtml = (t) => `<div class="req-menu-form"><input type="text" class="req-name-input" data-req-form="name" maxlength="${REQ_NAME_MAX}" placeholder="${escHtml(t('reqs_namePlaceholder'))}" aria-label="${escHtml(t('reqs_nameLabel'))}" autocomplete="off" spellcheck="false">` +
  `<button type="button" class="primary is-small" data-req-form="create">${escHtml(t('reqs_create'))}</button></div>`;

const KEYS = ['role', 'req', 'member', 'color', 'tab', 'where', 'sec', 'at', 'to', 'place', 'wb', 'reqPeek', 'issuePeek', 'peekAll', 'peekDo', 'note'];

/** The same with the focus kept, on the control with the same data-… (KEYS). */
export function setPart(el, html) {
  const sig = (x) => KEYS.map((k) => x.dataset[k] || '').join('|');
  const a = document.activeElement;
  const was = a && a !== el && el.contains(a) && a.dataset ? sig(a) : null;
  if (!setHtml(el, html)) return false;
  if (was !== null) [...el.querySelectorAll('button, input, textarea')].find((x) => sig(x) === was && !x.disabled)?.focus({ preventScroll: true });
  return true;
}

/** Out of sight or not. Hiding what is hidden is a change to the page as well: it is written only when it is not so already. */
export function setHidden(el, on) {
  if (el.hidden !== on) el.hidden = on;
}

/** Sets attributes where they differ; null takes one off. */
export function setAttrs(el, attrs) {
  for (const [name, value] of Object.entries(attrs)) {
    if (el.getAttribute(name) === value) continue;
    if (value === null) el.removeAttribute(name);
    else el.setAttribute(name, value);
  }
}

/** The status pill's class. */
export function pillClass(e) {
  if (e.quiet) return 'quiet';
  return STATUSES.includes(e.status) ? e.status : 'idle';
}

/** A requirement's colour for an inline style. */
export const reqStyle = (color) => `--req:${REQ_HEX[color] || REQ_HEX[REQ_COLORS[0]]}`;

// Two little people, the one behind paler.
const GROUP_GLYPH = '<path opacity="0.55" d="M6 0h3v3H6zM5 4h5v4H5z"/><path d="M1 1h3v3H1zM1 5h3v1h1v3H0V6h1z"/>';

/** The mark of a requirement, or of a group chat (`auto`), in the colour --req: from around it, or its own (`styled`). */
export function reqSwatch(q, styled = false) {
  const style = styled ? ` style="${reqStyle(q.color)}"` : '';
  if (q.auto) return `<svg class="req-swatch is-group" viewBox="0 0 11 9" aria-hidden="true" focusable="false"${style}>${GROUP_GLYPH}</svg>`;
  return `<span class="req-swatch"${style} aria-hidden="true"></span>`;
}

export const reqSource = (q) => (q.source === 'multica' ? '<span class="req-source">Multica</span>' : '');

export const counted = (t, key, n, params = {}) => t(n === 1 ? key + '_one' : key, { ...params, n });

/** Names in a sentence: 「A、B、C」, or "A, B and C". */
export function joinNames(list, lang) {
  if (lang === 'zh' || list.length < 2) return list.join('、');
  return list.slice(0, -1).join(', ') + ' and ' + list[list.length - 1];
}

/** The time of day, as 08:05. */
export function clockTime(ts) {
  const d = new Date(ts);
  return [d.getHours(), d.getMinutes()].map((n) => String(n).padStart(2, '0')).join(':');
}

/** When a requirement was finished: today or yesterday with the time, else the day. */
export function doneWhen(ts, now, t, lang) {
  const d = new Date(ts);
  const n = new Date(now);
  const time = clockTime(ts);
  const day = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const ago = Math.round((day(n) - day(d)) / 86400000);
  if (ago === 0) return t('reqs_doneToday', { time });
  if (ago === 1) return t('reqs_doneYesterday', { time });
  const year = d.getFullYear() !== n.getFullYear();
  if (lang === 'zh') return `${year ? d.getFullYear() + '年' : ''}${d.getMonth() + 1}月${d.getDate()}日`;
  const md = d.toLocaleDateString('en', { month: 'short', day: 'numeric' });
  return year ? `${md}, ${d.getFullYear()}` : md;
}

/** How many there are to accept or to follow in these (reqs.js lists): of a group chat's card every conversation is one. */
export const countOf = (list) => list.reduce((n, q) => n + (q.pieces ? q.pieces.length : 1), 0);

/** Whether something is on show, it and all around it. */
export const inSight = (el) => Boolean(el && el.isConnected && el.getClientRects().length);

const PATHS = {
  flag: 'M4 14V2.2M4 3h8l-1.8 3L12 9H4', issue: 'M8 2.2a5.8 5.8 0 1 0 0 11.6A5.8 5.8 0 0 0 8 2.2M8 6.4a1.6 1.6 0 1 0 0 3.2 1.6 1.6 0 0 0 0-3.2',
  search: 'M7 2.6a4.4 4.4 0 1 0 0 8.8 4.4 4.4 0 0 0 0-8.8M10.3 10.3l3.2 3.2', plus: 'M8 3v10M3 8h10',
  close: 'M4 4l8 8M12 4l-8 8', expand: 'M9.4 2.6h4v4M13.2 2.8 9 7M6.6 13.4h-4v-4M2.8 13.2 7 9', dock: 'M2.6 3.2h10.8v9.6H2.6zM6.4 3.2v9.6', fold: 'M9.6 4 5.6 8l4 4',
  out: 'M5.5 4h6.5v6.5M11.6 4.4 4 12', check: 'm3.4 8.4 3 3 6.2-6.8', down: 'm4 6 4 4 4-4', right: 'm6 4 4 4-4 4', dots: 'M3.4 8h.01M8 8h.01M12.6 8h.01',
  chat: 'M3 3.2h10v7H8l-3 2.6v-2.6H3z', person: 'M8 2.8a2.4 2.4 0 1 0 0 4.8 2.4 2.4 0 0 0 0-4.8M3.4 13.2c.4-2.5 2.2-3.7 4.6-3.7s4.2 1.2 4.6 3.7',
  send: 'M13.4 2.8 2.8 7l4.3 1.9 1.9 4.3zM7.1 8.9l3-3', again: 'M3 8a5 5 0 1 0 1.6-3.7M3 2.8v2.7h2.7',
};

/** An icon of these, or one given as its path: the board's pages bring theirs. */
export const wbIcon = (name, size = 16, width = name === 'dots' ? 2.4 : 0) =>
  `<svg class="wb-i" viewBox="0 0 16 16" width="${size}" height="${size}" aria-hidden="true"${width ? ` style="stroke-width:${width}"` : ''}><path d="${PATHS[name] || name}"/></svg>`;

/** The window's one small menu, under the button that opened it or over it. */
export class WbMenu {
  constructor(root, still) {
    Object.assign(this, { root, still, el: null, key: '', keys: null, back: null });
    this.away = (ev) => {
      if (!this.el.contains(ev.target) && !this.from()?.contains(ev.target)) this.close(false);
    };
  }

  /**
   * `key`: what the menu is of; asked for again, it closes. `from()` finds its button, which may be drawn anew meanwhile.
   * `pick(item)` gets a press on an item and says with `true` that the menu stays. One with pages or fields in it has a `look` (a class), takes
   * the keys it knows (`keys(ev)`, true for one of them) and one step back (`back()`, true when there was one to take).
   */
  show({ key, from, html, label, pick, right = false, role = 'menu', look = '', keys = null, back = null }) {
    const again = this.key === key;
    this.close(again);
    if (again) return;
    const el = document.createElement('div');
    el.className = `wb wb-pop${look && ' ' + look}`;
    el.setAttribute('role', role);
    el.setAttribute('aria-label', label);
    el.tabIndex = -1;
    Object.assign(this, { key, from, pick, right, keys, back, el });
    this.root().append(el);
    setHtml(el, html);
    this.place();
    from()?.setAttribute('aria-expanded', 'true');
    el.addEventListener('click', (ev) => {
      const item = ev.target.closest('button');
      if (item && !item.disabled && !this.pick(item)) this.close(false);
    });
    el.addEventListener('keydown', (ev) => this.move(ev));
    document.addEventListener('pointerdown', this.away, true);
    popIn(el, { reduced: this.still(), origin: right ? 'right top' : 'left top' });
    // One with words in it is read out as a whole.
    ((role === 'menu' && (el.querySelector('[aria-current="page"]') || el.querySelector('button'))) || el).focus({ preventScroll: true });
  }

  draw(html) {
    if (!this.el) return;
    this.from()?.setAttribute('aria-expanded', 'true');
    if (setPart(this.el, html)) this.place();
  }

  place() {
    const { el } = this;
    const box = this.root().getBoundingClientRect();
    const a = this.from()?.getBoundingClientRect();
    if (!a) return;
    const left = this.right ? a.right - box.left - el.offsetWidth : a.left - box.left;
    let top = a.bottom - box.top + 4;
    if (top + el.offsetHeight > box.height - 8) top = Math.max(8, a.top - box.top - el.offsetHeight - 4);
    el.style.left = Math.round(Math.max(8, Math.min(left, box.width - el.offsetWidth - 8))) + 'px';
    el.style.top = Math.round(top) + 'px';
  }

  move(ev) {
    if (this.keys?.(ev)) return;
    if (ev.key === 'Tab') return this.close();
    const all = [...this.el.querySelectorAll('button')].filter((b) => !b.disabled);
    const at = all.indexOf(document.activeElement);
    const to = { ArrowDown: at + 1, ArrowRight: at + 1, ArrowUp: at - 1, ArrowLeft: at - 1, Home: 0, End: all.length - 1 }[ev.key];
    if (to === undefined || !all.length) return;
    ev.preventDefault();
    all[(to + all.length) % all.length].focus({ preventScroll: true });
  }

  close(refocus = true) {
    const { el, from } = this;
    if (!el) return;
    Object.assign(this, { el: null, key: '', keys: null, back: null });
    document.removeEventListener('pointerdown', this.away, true);
    popOut(el, this.still());
    el.remove();
    const button = from();
    button?.setAttribute('aria-expanded', 'false');
    if (refocus) button?.focus({ preventScroll: true });
  }
}
