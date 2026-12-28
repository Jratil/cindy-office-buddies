// The first times the office opens after an update that brought new looks: a card with the new and the old version of the office and of what
// opens on a click on somebody, each to be tried on the spot, with the cat on top of it. It takes nothing away from the office and stays until
// it is answered; then it goes into 「更多」, where both can be changed from then on. The list of what changed opens it as well.

import { paintCat } from '../office/sprites.js';
import { appear, flyInto, glide, popIn, popOut, MOTION } from './motion.js';
import { escHtml, setAttrs, setHtml } from '../workbench/parts.js';

/** So often it comes up by itself while nobody answers. */
export const TRIES = 3;

const EDGE = 12; // px between it and the edge of the office, or the sheet it stands over in a narrow window
const CAT_UP = 36; // px the cat is higher than the card
const TIP_MS = 6000; // the word under 「更多」 is there this long
const VERSIONS = ['new', 'old'];

const $ = (id) => document.getElementById(id);
const CROSS = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8"/></svg>';

export class TryCard {
  /** `app`: the page (app.js). */
  constructor(app) {
    // `on`: whether it is up. `shown`: whose details it opened to show them. `frame`: of the cat's tail.
    Object.assign(this, { app, on: false, shown: null, frame: -1, timer: 0 });
  }

  bind() {
    const box = $('tryCard');
    box.addEventListener('click', (ev) => {
      const b = ev.target.closest('button');
      if (!b) return;
      if (b.dataset.to) this.pick(b.parentNode.dataset.set, b.dataset.to);
      else if (b.dataset.act === 'changes') this.app._openMenu('changes');
      else this.close();
    });
    box.addEventListener('keydown', (ev) => {
      const { set } = ev.target.closest('[data-set]')?.dataset || {};
      if (ev.key === 'Escape') this.close();
      else if (set && ev.key.startsWith('Arrow')) {
        this.pick(set, this.now()[set] === 'new' ? 'old' : 'new');
        box.querySelector(`[data-set="${set}"] [aria-checked="true"]`).focus({ preventScroll: true });
      } else return;
      ev.preventDefault();
      ev.stopPropagation();
    });
    document.addEventListener('pointerdown', () => this.hush(), true);
  }

  /** What is in use of the two: { layout, details }, each 'new' or 'old'. */
  now() {
    const { app } = this;
    return { layout: app.prefs.style === 'classic' ? 'old' : 'new', details: app._details() === 'list' ? 'old' : 'new' };
  }

  /** `byHand`: somebody asked for it, and the focus goes to it. */
  open(byHand = false) {
    const { app } = this;
    const box = $('tryCard');
    this.hush();
    if (!this.on) {
      this.on = true;
      this.at = null;
      box.hidden = false;
      this.draw();
      appear(box, 'translateY(28px)', MOTION.expand, app.reducedMotion);
    }
    if (byHand) box.querySelector('[aria-checked="true"]').focus({ preventScroll: true });
    else app._say(`${app.t('try_title')} ${app.t('try_text')}`);
  }

  /** The words once, or again in the other language; then only what is in use changes, so that it is seen to move. */
  draw() {
    if (!this.on) return;
    const { t } = this.app;
    const box = $('tryCard');
    const row = (set, name, what) => `<div class="try-row"><span id="try-${set}"><b>${escHtml(t(name))}</b><small>${escHtml(t(what))}</small></span><div class="try-both" role="radiogroup" aria-labelledby="try-${set}" data-set="${set}">` +
      `${VERSIONS.map((v) => `<button type="button" role="radio" data-to="${v}">${escHtml(t(v === 'new' ? 'version_future' : 'version_classic'))}</button>`).join('')}</div></div>`;
    const html = `<canvas class="try-cat" width="18" height="13" aria-hidden="true"></canvas><button type="button" class="icon-btn" aria-label="${escHtml(t('a11y_close'))}">${CROSS}</button>` +
      `<h2 id="tryTitle">${escHtml(t('try_title'))}</h2><p id="tryText">${escHtml(t('try_text'))}</p>${row('layout', 'openPlan', 'try_layout')}${row('details', 'details', 'try_details')}` +
      `<div class="try-foot"><button type="button" class="try-more" data-act="changes">${escHtml(t('try_more'))}</button><button type="button" class="primary">${escHtml(t('try_ok'))}</button></div>`;
    if (setHtml(box, html)) this.frame = -1;
    for (const [set, v] of Object.entries(this.now())) {
      const both = box.querySelector(`[data-set="${set}"]`);
      setAttrs(both, { 'data-on': v });
      for (const b of both.children) setAttrs(b, { 'aria-checked': String(b.dataset.to === v), tabindex: b.dataset.to === v ? '0' : '-1' });
    }
    this.wag();
    this.place();
  }

  /** The cat's tail, with the frames of the office (app.js _breathe). */
  wag() {
    if (!this.on) return;
    const { app } = this;
    const frame = !app.reducedMotion && (app.tick >> 3) % 3 === 0 ? 1 : 0;
    const look = `${frame} ${app.theme.name}`;
    if (this.frame === look) return;
    this.frame = look;
    const { w, h, data } = paintCat('sit', 'right', frame, app.theme, { scarf: app._xmasOn() || (app._springOn() ? 'spring' : false) });
    $('tryCard').querySelector('.try-cat').getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(data), w, h), 0, 0);
  }

  /** At the foot of the office; in a narrow window over the sheet with somebody's details, in a wide one on the side where those are not. */
  place() {
    if (!this.on) return;
    const { app } = this;
    const box = $('tryCard'), panel = $('sidepanel');
    const room = $('stage').clientHeight - box.offsetHeight - CAT_UP - 2 * EDGE;
    const up = Math.max(0, Math.min(app._sheetHeight(), room));
    const right = !panel.hidden && window.innerWidth > 640 && panel.classList.contains('is-left');
    const at = `${up} ${right}`;
    if (at === this.at) return;
    const was = this.at === null ? null : box.getBoundingClientRect();
    this.at = at;
    box.style.setProperty('--try-up', `${up}px`);
    box.classList.toggle('is-right', right);
    if (was) glide(box, was, app.reducedMotion);
  }

  /** One of the two versions, there at once: the office behind the card, or somebody's details beside it. */
  pick(set, to) {
    const { app } = this;
    const same = this.now()[set] === to;
    if (set === 'layout') {
      if (app.selectedId && (this.shown === app.selectedId || app._sheetHeight())) app._select(null); // the office is what there is to see
      if (!same) app._toggleStyle();
    } else {
      if (!same) app._toggleDetails();
      this.example();
    }
    this.draw();
  }

  /** The details of whoever is selected, else of a buddy, of one with work where there is one. */
  example() {
    const { app } = this;
    const { entities } = app.model || {};
    if (!entities?.size || entities.has(app.selectedId)) return;
    const senders = new Set([...entities.values()].map((x) => x.sentBy));
    const rank = (e) => (e.kind === 'companion' ? 2 : 0) + (senders.has(e.id) || e.sideChats?.length ? 1 : 0);
    this.shown = [...entities.values()].reduce((a, b) => (rank(b) > rank(a) ? b : a)).id;
    app._select(this.shown);
  }

  /** Answered, whichever way: it goes into 「更多」, which says so, and does not come back by itself. */
  close() {
    if (!this.on) return;
    const { app } = this;
    const box = $('tryCard'), more = $('moreToggle');
    const focused = box.contains(document.activeElement);
    this.on = false;
    if (this.shown && this.shown === app.selectedId) app._select(null);
    this.shown = null;
    flyInto(box, more, app.reducedMotion);
    box.hidden = true;
    setHtml(box, '');
    if (focused) more.focus({ preventScroll: true });
    app._triedLooks();
    this.timer = setTimeout(() => this.tell(), app.reducedMotion ? 0 : MOTION.fly.duration - 60);
  }

  tell() {
    const { app } = this;
    if (app.menuOpen) return;
    const tip = $('tryTip');
    tip.textContent = app.t('try_tip');
    tip.hidden = false;
    $('moreToggle').classList.add('is-news');
    app._underMore(tip);
    popIn(tip, { reduced: app.reducedMotion });
    app._say(app.t('try_tip'));
    this.timer = setTimeout(() => this.hush(), TIP_MS);
  }

  hush() {
    clearTimeout(this.timer);
    const tip = $('tryTip');
    if (tip.hidden) return;
    popOut(tip, this.app.reducedMotion);
    tip.hidden = true;
    $('moreToggle').classList.remove('is-news');
  }
}
