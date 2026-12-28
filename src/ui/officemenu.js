// The mouse in the office: a menu on a right-click (or a long press, or the Menu key and Shift+F10 for whoever is selected)
// with what can be done now with what is under the pointer, and the double click that opens someone in Cindy. The menu looks
// and moves like 「更多」 (app.js). A layer over the page takes the click beside it, which only closes it.

import { popIn, popOut, turnPage } from './motion.js';
import { escHtml, pillClass, reqStyle, reqSwatch, reqSource, menuBack, MENU_MORE, reqFormHtml } from '../workbench/parts.js';
import { reqAssignable, reqById, openReqs, REQ_MAX } from '../requirements/requirements.js';
import { lookTarget } from '../looks/customui.js';
import { sizeItems, partsItems, cornerName } from './tips.js';
import { onlyChoices, onlyName, sameOnly } from '../office/only.js';
import { BOARD_ID } from '../office/summary.js';
import { MEET_ID } from '../office/meeting.js';
import { crewName } from '../office/meetingpanel.js';
import { tierPosition } from '../office/arrange.js';
import { NOTES_MAX } from '../office/notes.js';
import { within } from '../office/path.js';
import { TILE } from '../office/behavior.js';
import { sessionUrl } from '../host/opening.js';
import { formatAgo } from '../shared/util.js';

export const MENU_MAX = 8; // entries at most
const HOLD_MS = 500; // a finger held on the office this long is a right-click (looked at with every frame)
const SLIP = 6; // px a finger may move meanwhile, and the second click of a double click may be off the first

const svg = (d) => `<svg class="chip-svg" viewBox="0 0 16 16" aria-hidden="true"><path d="${d}"/></svg>`;
const ICONS = {
  open: svg('M6.5 3H4a1.5 1.5 0 0 0-1.5 1.5V12A1.5 1.5 0 0 0 4 13.5h7.5A1.5 1.5 0 0 0 13 12V9.5M9.25 2.5h4.25v4.25M13.25 2.75 7.5 8.5'),
  details: svg('M2.25 3.25h11.5v9.5H2.25zM9.5 3.25v9.5M11.25 6h.75M11.25 8.25h.75'),
  only: svg('M2 5V3.25C2 2.56 2.56 2 3.25 2H5M11 2h1.75c.69 0 1.25.56 1.25 1.25V5M14 11v1.75c0 .69-.56 1.25-1.25 1.25H11M5 14H3.25C2.56 14 2 13.44 2 12.75V11M8 6a2 2 0 1 0 0 4 2 2 0 0 0 0-4'),
  area: svg('M2.2 4.6c0-.77.63-1.4 1.4-1.4h2.6l1.5 1.6h4.7c.77 0 1.4.63 1.4 1.4v5.2c0 .77-.63 1.4-1.4 1.4H3.6c-.77 0-1.4-.63-1.4-1.4z'),
  buddy: svg('M8 2.75a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5M3.25 13.25c.5-2.3 2.35-3.6 4.75-3.6s4.25 1.3 4.75 3.6'),
  title: svg('M5.5 5.5h7c.55 0 1 .45 1 1v6c0 .55-.45 1-1 1h-7c-.55 0-1-.45-1-1v-6c0-.55.45-1 1-1zM2.75 10.5v-7c0-.55.45-1 1-1h7'),
  link: svg('M6.75 9.25a2.75 2.75 0 0 0 3.9 0l2.1-2.1a2.75 2.75 0 0 0-3.9-3.9l-.85.85M9.25 6.75a2.75 2.75 0 0 0-3.9 0l-2.1 2.1a2.75 2.75 0 0 0 3.9 3.9l.85-.85'),
  meet: svg('M5.75 2.75a2 2 0 1 0 0 4 2 2 0 0 0 0-4M2 13c.35-2.1 1.8-3.25 3.75-3.25S9.15 10.9 9.5 13M10.5 3.1a2 2 0 0 1 0 3.5M11.5 9.95c1.3.4 2.2 1.45 2.5 3.05'),
  front: svg('M3 2.75h10M8 13.25V5.5M4.75 8.5 8 5.25l3.25 3.25'),
  board: svg('M2.25 2.75h11.5v8H2.25zM5 13.75l1-3M11 13.75l-1-3M4.75 5.5h4M4.75 8h6'),
  note: svg('M3.5 2.5h9c.55 0 1 .45 1 1v6l-4 4h-6c-.55 0-1-.45-1-1v-9c0-.55.45-1 1-1zM13.25 9.5h-3c-.55 0-1 .45-1 1v3M5.25 5.75h5.5M5.25 8.25h2.5'),
};

/** The address of a task or conversation, as Cindy opens it; '' for anybody else. */
export function sessionLink(e) {
  return e && reqAssignable(e) ? sessionUrl(e.open) : '';
}

// ── What each part of the office offers ──
// The likeliest first; LINE: a thin line, where something stands on both sides of it. An entry:
//  id, icon   the icon is one of ICONS or of the app's own (app.js CHIP_ICONS)
//  word       the key of its words, or a function that gives the words; `state`: a function for the short word at its end
//  can        whether it can be done now (always, without one)
//  run        what it does; `box` is where the entry stood, for a window that grows out of it
//  list       choices instead, and LINE between two: one is done at once, more come in from the right, under a way back
// Each function gets (app, at, box); `at`: what the menu is about (OfficeMenu.under). A choice:
//  label, icon or mark (HTML), more (HTML behind the label), state (words at its end), disabled; `whole`: the label in full, where it may be cut
//  on         whether it is the one that is set; with `check` a switch
//  run        what it does; the menu closes, or with `stay` it is made again
//  form       a field for a name instead: what is done with it, (app, at, field), true once it is; `title`: the head over it

/** The focus back to where it was, or to the office when that is gone. Closed by key when it was nowhere, it is nowhere again. */
function giveFocus(was, office, byKey = false) {
  if (byKey && (!was || was === document.body)) document.activeElement?.blur?.();
  else (was && was !== document.body && was.isConnected && was.getClientRects().length ? was : office).focus({ preventScroll: true });
}

const LINE = null;
const teamOf = (app, id) => app.model.teams.find((t) => t.id === id);
const lookOf = (app, e) => e && lookTarget(e, teamOf(app, e.lookTeam || e.teamId), { mode: app.mode, demo: app.prefs.demo });
/** Someone of an area whose look is everybody's there. */
const dweller = (app, at) => [...app.model.entities.values()].find((e) => e.teamId === at.team && e.kind !== 'companion' && !e.lookTeam);

const reqMark = (q) => q && `<span class="menu-mark" style="${reqStyle(q.color)}">${reqSwatch(q)}</span>`;

function onlyList(app, whats) {
  const { model, reqView, t } = app;
  const rows = whats.map((what) => {
    const q = what.kind === 'req' ? reqById(reqView, what.id) : null;
    const name = onlyName(what, model, reqView, t);
    const label = q ? t(q.auto ? 'reqs_grpHc' : 'reqs_hc', { name }) : what.kind === 'buddy' ? t('only_buddy', { name }) : name;
    return { label, icon: what.kind, mark: reqMark(q), on: sameOnly(app.only?.what, what), run: () => app._setOnly(what) };
  });
  if (rows.length > 1 && app.only) rows.push({ label: t('only_all'), icon: 'quietToggle', run: () => app._setOnly(null) });
  return rows.length === 1 && rows[0].on ? [{ ...rows[0], run: () => app._setOnly(null) }] : rows;
}

const areaOnly = (app, at) => [{ kind: app.model.entities.has(at.team) ? 'buddy' : 'area', id: at.team }];
/** 「只看…」, or with one thing to look at what that is, and the way back from it. */
function onlyWord(app, whats) {
  const { t } = app;
  if (whats.length > 1) return t('only_more');
  if (sameOnly(app.only?.what, whats[0])) return t('only_all');
  return teamOf(app, whats[0].id)?.kind === 'project' ? t('only_project') : t('only_one', { name: onlyName(whats[0], app.model, app.reqView, t) });
}

const ARRANGE = { id: 'arrange', icon: 'arrangeToggle', word: (app) => app.t(app.arrange.on ? 'menu_arrangeDone' : 'arrange'), run: (app) => app._setArrange(!app.arrange.on) };
const AS_BEFORE = { id: 'reset', icon: 'arrangeToggle', word: 'arrangeReset', can: (app) => app.arrange.on && app._order().length > 0, run: (app) => app._resetOrder() };

/**
 * Who could sit down together now, but those who do already: called as with the button in the room's details. Of someone the crews they are
 * in, of an area its own.
 */
function crews(app, at) {
  const { meetRoom: room, office, reqView, t } = app;
  const about = (c) => (at.kind === 'person' ? c.members.includes(at.id) : at.kind !== 'area' || c.id === `team:${at.team}`);
  const could = room.crews().filter((c) => about(c) && c.id !== room.current?.crew.id && office.meetings.wouldCome(c).length > 1);
  return could.slice(0, MENU_MAX).map((c) => ({
    label: crewName(c, t), icon: c.kind === 'project' ? 'area' : 'buddy', mark: reqMark(c.id.startsWith('req:') ? reqById(reqView, c.id.slice(4)) : null),
    run: () => {
      if (!room.call(c.id, Date.now())) return;
      if (app.selectedId === MEET_ID) app._renderPanel(); // which says so itself
      else app._say(room.say());
    },
  }));
}
function crewWord(app, at) {
  const list = crews(app, at);
  return list.length === 1 ? app.t('menu_meetOne', { name: list[0].label }) : app.t('menu_meet');
}
const CALL = { id: 'call', icon: 'meet', word: crewWord, can: (app, at) => !app.arrange.on && crews(app, at).length > 0, list: crews };

const sizes = (app) => sizeItems(app._sizes(), app._sizeNow(), app.t).map((x) => ({ label: x.label, on: x.checked, stay: true, run: () => app._setSize(x.id.slice(5)) }));

const cornerWord = (app, name) => cornerName(name, app.prefs.style !== 'classic', app.t);
const parts = (app) => partsItems(app._tipState(), app.t).map((x) => (x.id ? { label: x.label, on: x.checked, check: true, state: x.state, stay: true, run: () => app._setPart(x.id.slice(5), !x.checked) } : LINE));

/** The requirements someone can be put in, a new one, and none; as in their details (app.js _renderReqMenu). */
function reqs(app, at) {
  const { t } = app;
  const cur = app._reqOf(at.id);
  const open = openReqs(app.reqs);
  const full = open.length >= REQ_MAX;
  const list = open.map((q) => ({ label: q.name, mark: reqMark(q), more: reqSource(q), on: cur?.id === q.id, run: () => app._reqPut(at.id, q.id) }));
  if (list.length) list.push(LINE);
  list.push({ label: t('reqs_newMenu'), title: t('reqs_newForm'), disabled: full, state: full ? t('reqs_full') : '', form: (_, { id }, field) => app._reqMake(id, field) });
  if (cur) list.push({ label: t('reqs_none'), run: () => app._reqPut(at.id, null) });
  return list;
}

export const OFFICE_MENU = {
  person: [
    { id: 'open', icon: 'open', word: 'openInCindy', can: (app, at) => Boolean(at.who.open), run: (app, at) => app._openPerson(at.id, at.desk) },
    { id: 'details', icon: 'details', word: 'menu_details', can: (app, at) => app.selectedId !== at.id, run: (app, at) => app._select(at.id, false, '', at.desk) },
    LINE,
    { id: 'req', icon: 'requirements', word: (app, at) => app.t(app._reqOf(at.id) ? 'menu_reqChange' : 'reqs_assign'), can: (app, at) => reqAssignable(at.who), list: reqs },
    { id: 'only', icon: 'only', word: (app, at) => onlyWord(app, onlyChoices(at.id, app.model, app.reqView)), list: (app, at) => onlyList(app, onlyChoices(at.id, app.model, app.reqView)) },
    CALL,
    { id: 'look', icon: 'libraryToggle', word: 'menu_look', can: (app, at) => Boolean(lookOf(app, at.who)), run: (app, at, box) => app._openLook(box, at.id) },
    LINE,
    { id: 'title', icon: 'title', word: 'menu_copyTitle', can: (app, at) => reqAssignable(at.who) && Boolean(at.who.title), run: (app, at) => app._copy(at.who.title, 'menu_copiedTitle') },
    { id: 'link', icon: 'link', word: 'menu_copyLink', can: (app, at) => Boolean(sessionLink(at.who)), run: (app, at) => app._copy(sessionLink(at.who), 'menu_copiedLink') },
  ],
  area: [
    { id: 'only', icon: 'only', word: (app, at) => onlyWord(app, areaOnly(app, at)), can: (app, at) => !app.arrange.on && teamOf(app, at.team).members.length > 0, list: (app, at) => onlyList(app, areaOnly(app, at)) },
    { id: 'front', icon: 'front', word: 'menu_front', can: (app, at) => tierPosition(app.layout.order, at.key).pos > 1, run: (app, at) => app._toFront(at.key) },
    CALL,
    ARRANGE,
    AS_BEFORE,
    { id: 'look', icon: 'libraryToggle', word: 'menu_areaLook', can: (app, at) => !app.arrange.on && Boolean(lookOf(app, dweller(app, at))), run: (app, at, box) => app._openLook(box, dweller(app, at).id) },
  ],
  board: [
    { id: 'board', icon: 'board', word: 'board_title', can: (app) => app.selectedId !== BOARD_ID, run: (app) => app._select(BOARD_ID) },
    { id: 'note', icon: 'note', word: 'note_write', can: (app) => app.notes.open.length < NOTES_MAX, run: (app) => app._writeNote() },
  ],
  meet: [
    CALL,
    { id: 'meet', icon: 'details', word: 'menu_details', can: (app) => app.selectedId !== MEET_ID, run: (app) => app._select(MEET_ID) },
  ],
  corner: [
    { id: 'hide', icon: 'quietToggle', word: (app, at) => app.t('corner_hide', { name: cornerWord(app, at.name) }), run: (app, at) => app._hideCorner(at.name) },
    { id: 'parts', icon: 'officeParts', word: 'parts', list: parts },
  ],
  me: [
    { id: 'library', icon: 'libraryToggle', word: 'custom_lib_title', run: (app, at, box) => app._openGallery(box) },
    ARRANGE,
  ],
  floor: [
    { id: 'all', icon: 'quietToggle', word: 'only_all', can: (app) => Boolean(app.only), run: (app) => app._setOnly(null) },
    ARRANGE,
    AS_BEFORE,
    { id: 'size', icon: 'officeSize', word: 'size', state: (app) => app.t('sizeShort_' + app._sizeNow()), can: (app) => app._sizes().length > 1, list: sizes },
    { id: 'photo', icon: 'photoShot', word: 'photo', run: (app, at, box) => app._openPhoto(box) },
    { id: 'search', icon: 'search', word: 'search', run: (app) => app._openSearch() },
    { id: 'more', icon: 'more', word: 'more', run: (app) => app._openMenu('first') },
  ],
};

/** Those an area has no desk for, the latest first; one that is picked opens in Cindy. */
function restList(app, at) {
  const { t } = app;
  const now = Date.now();
  return (teamOf(app, at.team)?.rest || []).map((e) => ({
    label: e.title || t('untitled'),
    whole: e.title,
    mark: `<span class="menu-mark"><span class="req-dot ${pillClass(e)}"></span></span>`,
    more: `<span class="menu-ago">${escHtml(formatAgo(e.lastActivityAt, now, app._l()))}</span>`,
    state: t(e.quiet ? 'status_quiet' : `status_${e.status}`),
    run: () => app._openInCindy(e.open, (text) => app._flashNotice(text)),
  }));
}

/** The entries for `at` that can be done now, seven at most, with a line only between two of them. */
export function menuFor(app, at) {
  if (at.kind === 'rest') return restList(app, at);
  const out = [];
  let line = false;
  let n = 0;
  for (const x of OFFICE_MENU[at.kind] || []) {
    if (x === LINE) line = out.length > 0;
    else if (n < MENU_MAX && (!x.can || x.can(app, at))) {
      if (line) out.push(LINE);
      line = false;
      out.push(x);
      n++;
    }
  }
  return out;
}

/**
 * Where a menu ({ w, h }) goes for a point: right of it and below, else on the other side (`side`: where it is already), always inside the window.
 * One that hangs under something (`from`, its { w, h }) goes over that when there is no room below, and never beside it.
 */
export function menuPlace({ x, y, from = null }, { w, h }, view, side = null, margin = 8) {
  const over = y - (from ? from.h : 0);
  const left = side ? side.left : !from && x + w > view.w - margin && x - w >= margin;
  const up = side ? side.up : y + h > view.h - margin && over - h >= margin;
  const inside = (v, size, all) => Math.round(Math.max(margin, Math.min(all - margin - size, v)));
  return { x: inside(left ? x - w : x, w, view.w), y: inside(up ? over - h : y, h, view.h), left, up };
}

const $ = (id) => document.getElementById(id);
const STAY_MS = 400; // the office moving because of a choice does not close the menu
const TWICE_MS = 350;
const REST_H = 320; // px, the list of those without a desk at most

export class OfficeMenu {
  /** `icons`: the app's own, by their names. */
  constructor(app, icons) {
    // `at`: what the open menu is about, else null; `path`: the entries opened one in the other, [{ x, i (its number where it stood) }];
    // `rows`: the entries, or the choices of the last of those; `side`: on which side of the point it is; `back`: what had the focus, and
    // `before`: what had it before the press on the office took it. `held`: a finger on the office; `pick`: whom the last click selected, and
    // where it was. `since`: when it opened.
    Object.assign(this, { app, icons: { ...icons, ...ICONS }, at: null, path: [], rows: [], side: null, staying: 0, back: null, before: null, held: null, lifted: true, pick: null, since: 0 });
  }

  /** The entry whose choices, or whose field, it shows; undefined at first. */
  get of() {
    return this.path[this.path.length - 1]?.x;
  }

  /** What the office marks while the menu is open: someone (with their desk), or an area. */
  get lit() {
    const { at } = this;
    return !at ? null : at.kind === 'area' || at.kind === 'rest' ? { area: at.team, rest: at.kind === 'rest' } : at.id ? { who: at.id, onDesk: Boolean(at.desk) } : null;
  }

  bind() {
    const { app } = this;
    const { canvas } = app;
    const layer = $('officeLayer');
    const menu = $('officeMenu');
    // The browser's own menu stays with text: a field, or some that is marked. The workbench beside the office is a window of its own.
    $('app').addEventListener('contextmenu', (ev) => {
      const el = ev.target;
      if (el.closest('input, textarea, [contenteditable], #reqLayer') || (el !== canvas && String(window.getSelection?.() || ''))) return;
      ev.preventDefault();
      this.held = null;
      if (el === canvas && this.lifted && !app.petPress) this.open(this.under(ev.clientX, ev.clientY));
    });
    canvas.addEventListener('keydown', (ev) => {
      if (ev.key !== 'ContextMenu' && !(ev.key === 'F10' && ev.shiftKey)) return;
      ev.preventDefault();
      this.open(this.selected(), true);
    });
    const lift = () => { this.held = null; };
    canvas.addEventListener('pointerdown', (ev) => {
      this.before = document.activeElement;
      this.lifted = true;
      this.held = ev.pointerType === 'touch' && ev.isPrimary !== false && !app.arrange.on && !app.petPress ? { x: ev.clientX, y: ev.clientY, t0: Date.now() } : null;
    });
    canvas.addEventListener('pointermove', (ev) => {
      const h = this.held;
      if (h && Math.hypot(ev.clientX - h.x, ev.clientY - h.y) > SLIP) lift();
    });
    for (const type of ['pointerup', 'pointercancel']) canvas.addEventListener(type, lift);

    menu.addEventListener('click', (ev) => {
      const back = ev.target.closest('.menu-back');
      if (back) return this.turn(null, back.matches(':focus-visible'));
      if (ev.target.closest('[data-req-form="create"]')) return this.name();
      const b = ev.target.closest('[data-do]');
      if (b) this.take(Number(b.dataset.do));
    });
    menu.addEventListener('keydown', (ev) => this.key(ev));
    // The focus is given back by hand (close), and a press on an entry does not take it; in a field it sets the cursor.
    layer.addEventListener('mousedown', (ev) => {
      if (!ev.target.closest('input')) ev.preventDefault();
    });
    layer.addEventListener('pointerdown', (ev) => {
      if (ev.target !== layer || (this.at?.from && performance.now() - this.since < TWICE_MS)) return; // the second press of a double click on what it hangs under
      this.close(true);
    });
    layer.addEventListener('wheel', (ev) => {
      app._onPinch(ev); // the office is under it: two fingers on the trackpad still change its size, not the page's
      this.close(true);
    }, { passive: false });
    for (const [el, type] of [[$('scroller'), 'scroll'], [window, 'resize']]) {
      el.addEventListener(type, () => {
        if (performance.now() > this.staying) this.close(true);
      }, { passive: true });
    }
    window.addEventListener('blur', () => {
      if (!this.of?.form) this.close(false); // a name being typed stays
    });

    // The first click selects at once (app.js _onClick); the second of a double click opens them, wherever it lands: the panel
    // may have come up under the pointer, or the office scrolled for it. Nothing else hears of that one.
    for (const type of ['mousedown', 'click', 'dblclick']) {
      document.addEventListener(type, (ev) => {
        if (type === 'mousedown' && ev.detail < 2) this.pick = null; // the first press of something else
        const p = this.pick;
        const second = p && ev.detail > 1 && Math.abs(ev.clientX - p.x) <= SLIP && Math.abs(ev.clientY - p.y) <= SLIP;
        const mine = type === 'click' && ev.target === canvas;
        // A click that a finger leaves behind on lifting is none either.
        if (!second && (!mine || this.lifted)) {
          if (mine) this.pick = this.picked(ev); // before the office moves for it
          return;
        }
        this.lifted = true;
        ev.preventDefault();
        ev.stopPropagation();
        if (type === 'dblclick') app._openPerson(p.id);
      }, true);
    }
  }

  /** Whom a click on the office selects, with its place; null for nobody. */
  picked(ev) {
    const { app } = this;
    const p = app._eventPos(ev);
    const hit = app.arrange.on || !app.model ? null : app.renderer.hitTest(p.x, p.y, app.office);
    const id = hit && (hit.fold || hit.id);
    return id && app.model.entities.has(id) ? { id, x: ev.clientX, y: ev.clientY } : null;
  }

  /** With every frame: a finger that has been still on the office for long enough. */
  hold(now) {
    const h = this.held;
    if (!h || now - h.t0 < HOLD_MS) return;
    this.held = null;
    this.lifted = false;
    this.open(this.under(h.x, h.y));
  }

  // ── What the menu is about ──

  /** What is under a point of the window. `team`, `key`: an area's; `who`: someone as the model has them; `name`: a corner's (office/corners.js). */
  under(x, y) {
    const { app } = this;
    const { renderer, layout, model } = app;
    const c = app.canvas.getBoundingClientRect();
    const px = x - c.left;
    const py = y - c.top;
    const area = (z) => ({ kind: 'area', team: z.teamId, key: z.key, name: z.team.title, x, y });
    const person = (who, desk) => ({ kind: 'person', id: who.id, who, desk, x, y });
    if (app.arrange.on) {
      const key = renderer.blockAt(px, py); // only the areas count
      return key ? area(layout.zones.find((z) => z.key === key)) : { kind: 'floor', x, y };
    }
    const hit = renderer.hitTest(px, py, app.office);
    if (hit && (hit.board || hit.meet)) return { kind: hit.meet ? 'meet' : 'board', id: hit.id, x, y };
    const who = hit && model.entities.get(hit.fold || hit.id);
    if (who) return person(who, hit.desk);
    const named = this.named(px, py);
    const T = TILE * app.scale;
    const here = (z) => within(z, Math.floor(px / T - (z.dx || 0)), Math.floor(py / T)); // `dx`: a corner drawn beside its tiles
    const corner = !named && layout.corners?.find(here);
    if (corner) return { kind: 'corner', name: corner.name, x, y };
    const zone = named || layout.zones.find((z) => z.kind !== 'lounge' && here(z));
    if (zone && zone.kind === 'me') return { kind: 'me', x, y };
    // A buddy's name is the buddy.
    if (named && model.entities.has(zone.teamId)) return person(model.entities.get(zone.teamId), true);
    return zone && zone.team ? area(zone) : { kind: 'floor', x, y };
  }

  /** The area, or the buddy's place, whose name is at a point of the canvas; undefined for none. */
  named(px, py) {
    const { renderer, layout, scale } = this.app;
    const sign = (r) => r.key && px >= r.x * scale && px < (r.x + r.w) * scale && py >= r.y * scale && py < (r.y + r.h) * scale;
    const at = renderer.labelAt(px, py) || (renderer.plaques || []).find(sign); // on a wall in the rooms style
    return at && layout.zones.find((z) => z.key === at.key);
  }

  /** Whoever is selected (in arrange mode the block), at their place; else the floor in the middle of what shows. */
  selected() {
    const { app } = this;
    const c = app.canvas.getBoundingClientRect();
    const s = $('scroller').getBoundingClientRect();
    const id = app.selectedId;
    const block = app.arrange.on && app.layout.zones.find((z) => z.key && z.key === app.arrange.sel);
    const box = block ? app.renderer.blockRect(block) : (id && app._focusOf(id)?.box) || null;
    const x = box ? Math.max(s.left, Math.min(s.right, c.left + box.x + (block ? 24 : box.w))) : (s.left + s.right) / 2;
    const y = box ? Math.max(s.top, Math.min(s.bottom, c.top + box.y + (block ? 24 : box.h / 2))) : (s.top + s.bottom) / 2;
    if (block) return { kind: 'area', team: block.teamId, key: block.key, name: block.team.title, x, y };
    if (id === BOARD_ID || id === MEET_ID) return { kind: id === MEET_ID ? 'meet' : 'board', id, x, y };
    const who = id && app.model.entities.get(id);
    return who ? { kind: 'person', id, who, x, y } : { kind: 'floor', x, y };
  }

  // ── The menu ──

  open(at, byKey = false) {
    const { app } = this;
    if (!app.model || !app.layout) return;
    app._clearFloats(); // this one too, when it is open
    if (!menuFor(app, at).length) return;
    Object.assign(this, { at, path: [], side: null, back: (!byKey && this.before) || document.activeElement });
    const menu = $('officeMenu');
    const { t } = app;
    menu.setAttribute('aria-label', { person: () => app._nameOf(at.who), area: () => at.name || app._teamTitle(teamOf(app, at.team)), board: () => t('board_title'), meet: () => t('meet_room'), me: () => t('me_office'), corner: () => cornerWord(app, at.name), floor: () => t('appTitle'), rest: () => app._restLine(at.team) }[at.kind]());
    menu.classList.toggle('is-rest', at.kind === 'rest');
    this.since = performance.now();
    $('officeLayer').hidden = false;
    this.draw();
    this.place();
    const { left, up } = this.side;
    const across = at.from ? `${Math.round(at.x + at.from.w / 2 - parseFloat(menu.style.left))}px` : left ? 'right' : 'left'; // out of what it hangs under
    popIn(menu, { origin: `${across} ${up ? 'bottom' : 'top'}`, dy: up ? 4 : -4, reduced: app.reducedMotion });
    this.focus(byKey);
    app._paint();
  }

  /** Gone, and with `refocus` the focus is where it was; `byKey`: a key closed it. */
  close(refocus = false, byKey = false) {
    if (!this.at) return;
    const { app, back, side } = this;
    Object.assign(this, { at: null, path: [], rows: [], back: null, staying: 0 });
    const menu = $('officeMenu');
    popOut(menu, app.reducedMotion, 0, side.up ? 4 : -4);
    $('officeLayer').hidden = true;
    menu.style.minWidth = '';
    if (refocus) giveFocus(back, app.canvas, byKey);
    app._paint();
  }

  /** After a new snapshot: it goes with whom it is about. */
  sync() {
    const { app, at } = this;
    if (!at) return;
    const there = at.kind === 'person' ? app.model.entities.has(at.id) : at.kind === 'rest' ? Boolean(app._restLine(at.team)) : at.kind !== 'area' || app.layout.zones.some((z) => z.teamId === at.team);
    if (!there) this.close(true);
  }

  /** What comes in when an entry is picked: itself, or the one field behind it; null when it is done at once. */
  behind(x) {
    if (x.form) return x;
    const list = x.list ? x.list(this.app, this.at) : [];
    return list.length > 1 ? x : list[0]?.form ? list[0] : null;
  }

  /** An entry's or a choice's words; `bare`, without the "…": with a way in at its end, and at the head of what is behind it. */
  words(x, bare = false) {
    const words = x.label !== undefined ? x.label : typeof x.word === 'function' ? x.word(this.app, this.at) : this.app.t(x.word);
    return bare ? words.replace(/…$/, '') : words;
  }

  draw() {
    const { app, at, of, icons } = this;
    const menu = $('officeMenu');
    const page = menu.querySelector('.menu-page');
    menu.setAttribute('role', of?.form ? 'dialog' : 'menu');
    const head = of ? menuBack(of.title || this.words(of, true), app.t) : at.kind === 'rest' ? `<div class="menu-head menu-said" aria-hidden="true"><span class="menu-label">${escHtml(app._restLine(at.team))}</span></div>` : '';
    this.rows = !of ? menuFor(app, at) : of.form ? [] : of.list(app, at);
    page.innerHTML = head + (of?.form ? reqFormHtml(app.t) : this.rows.map((x, i) => {
      if (x === LINE) return '<div class="menu-sep" role="separator"></div>';
      const more = !x.disabled && this.behind(x);
      const role = x.on === undefined ? 'menuitem' : x.check ? 'menuitemcheckbox' : 'menuitemradio';
      const state = x.label !== undefined ? x.state || (x.on ? app.t('menu_current') : '') : x.state ? x.state(app, at) : '';
      const said = x.on !== undefined; // by aria-checked
      return `<button type="button" class="menu-item${more ? ' is-more' : ''}" role="${role}"${said ? ` aria-checked="${x.on}"` : ''}${said && !x.check ? ` data-set="${escHtml(app.t('menu_current'))}"` : ''}${more ? ' aria-haspopup="menu"' : ''} tabindex="-1" data-do="${i}"${x.disabled ? ' disabled' : ''}>` +
        `${x.mark || icons[x.icon] || (of ? '<span class="menu-mark"></span>' : '')}<span class="menu-label"${x.whole ? ` title="${escHtml(x.whole)}"` : ''}>${escHtml(this.words(x, Boolean(more)))}</span>${x.more || ''}` +
        `${state ? `<span class="menu-state"${said ? ' aria-hidden="true"' : ''}>${escHtml(state)}</span>` : ''}${more ? MENU_MORE : ''}</button>`;
    }).join(''));
  }

  /** At the point it was opened at; what comes in stays on the same side of that. */
  place() {
    const menu = $('officeMenu');
    menu.style.left = menu.style.top = '0px'; // measured where nothing squeezes it
    const view = { w: document.documentElement.clientWidth || window.innerWidth, h: window.innerHeight || 600 };
    const most = Math.min(view.h - 16, this.at.kind === 'rest' ? REST_H : Infinity);
    menu.style.maxHeight = most + 'px';
    const at = menuPlace(this.at, { w: menu.offsetWidth, h: Math.min(menu.offsetHeight, most) }, view, this.side);
    menu.style.left = at.x + 'px';
    menu.style.top = at.y + 'px';
    this.side = { left: at.left, up: at.up };
  }

  /** What the arrows go to. */
  items() { return [...$('officeMenu').querySelector('.menu-page').querySelectorAll('.menu-item')].filter((b) => !b.disabled); }

  /** By key on the entry `at`, on the one that is set or on the first; by mouse on the menu, so that none looks picked. In a field always. */
  focus(byKey, at = null) {
    const menu = $('officeMenu');
    const items = this.items();
    const first = items.find((b) => b.getAttribute('role') === 'menuitemradio' && b.getAttribute('aria-checked') === 'true') || items[this.of ? 1 : 0];
    (menu.querySelector('.menu-page input') || (byKey && (at || first)) || menu).focus({ preventScroll: true });
  }

  /** On to `x`, which is behind the entry with the number `i`, or back (null) to that entry. */
  turn(x, byKey, i = 0) {
    const menu = $('officeMenu');
    const finish = turnPage(menu, !x, this.app.reducedMotion);
    if (x && !this.path.length) menu.style.minWidth = menu.offsetWidth + 'px'; // no narrower than what it lies over
    const was = x ? null : this.path.pop();
    if (x) this.path.push({ x, i });
    else if (!this.path.length) menu.style.minWidth = '';
    this.draw();
    menu.scrollTop = 0;
    this.place();
    this.focus(byKey, was && this.items().find((b) => b.dataset.do === String(was.i)));
    finish?.();
  }

  key(ev) {
    const { of } = this;
    const menu = $('officeMenu');
    const on = document.activeElement;
    const field = on?.matches('input');
    if (ev.isComposing) return;
    if (ev.key === 'Escape') {
      if (of) this.turn(null, true);
      else this.close(true, true);
    } else if (field && ev.key === 'Enter') this.name();
    else if (of?.form && ev.key === 'Tab') {
      const stops = [...menu.querySelector('.menu-page').querySelectorAll('button, input')];
      stops[(stops.indexOf(on) + (ev.shiftKey ? stops.length - 1 : 1)) % stops.length].focus();
    } else if (field) return;
    else if (ev.key === 'Tab') return this.close(true, true); // and on from where the focus was
    else if (of && ev.key === 'ArrowLeft') this.turn(null, true);
    else if (ev.key === 'ArrowRight' && on?.getAttribute('aria-haspopup')) this.take(Number(on.dataset.do), true);
    else {
      const items = this.items();
      const i = items.indexOf(on);
      const to = { ArrowDown: (i + 1) % items.length, ArrowUp: i < 0 ? items.length - 1 : (i - 1 + items.length) % items.length, Home: 0, End: items.length - 1 }[ev.key];
      if (to === undefined) return;
      items[to].focus({ preventScroll: false });
    }
    ev.preventDefault();
    ev.stopPropagation();
  }

  /** An entry picked: done, or what is behind it comes in. */
  take(i, byKey = false) {
    const { app, at } = this;
    const x = this.rows[i];
    const el = this.items().find((b) => b.dataset.do === String(i));
    if (!at || !x || !el) return;
    const more = this.behind(x);
    const keyed = byKey || el.matches(':focus-visible');
    if (more) return this.turn(more, keyed, i);
    const does = x.list ? x.list(app, at)[0] : x;
    if (does?.stay) {
      this.staying = performance.now() + STAY_MS;
      does.run(app, at);
      if (!this.at) return;
      this.draw();
      this.place();
      if (keyed) this.items().find((b) => b.dataset.do === String(i))?.focus({ preventScroll: true });
      return;
    }
    const box = el.getBoundingClientRect();
    this.close(true);
    if (does && (!does.can || does.can(app, at))) does.run(app, at, box);
  }

  /** The name in the field, once there is one. */
  name() {
    const { app, at, of } = this;
    const field = $('officeMenu').querySelector('.menu-page input');
    if (!field) return;
    if (of.form(app, at, field)) this.close(true);
    else field.focus();
  }
}
