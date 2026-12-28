// The workbench: the requirements (reqs.js) and the board (multica/page.js) in one window with three sizes. Folded it is the
// handle at the office's edge (handle.js), docked it stands beside the office on that side, whole it covers it. It is the same
// element in every size, so what is open, typed or on its way in it stays. `host`: what the office hands in (app.js _benchHost).
import { MulticaLink, MulticaPanel, PLACE_FOOT, findsKey, issueWaits } from '../multica/page.js';
import { reqMemberKey } from '../requirements/requirements.js';
import { edgeIn, edgeOut, resizeWindow } from '../ui/motion.js';
import { escHtml, setHtml, setPart, setAttrs, countOf, wbIcon, inSight, WbMenu } from './parts.js';
import { WorkbenchHandle } from './handle.js';
import { RequirementsPage } from './reqs.js';

const DOCK_FROM = 900; // px: a narrower page has no room beside the office, the window covers it
const RAIL_FROM = 740; // px: a narrower one no room for the rail either, the pages are in the title
const OLD_MS = 5 * 60 * 1000; // what is known of the issues is old after this long, and a folded panel is let go

const TABS = ['reqs', 'issues']; // the pages with a tab of their own in the docked window

const $ = (id) => document.getElementById(id);

export class Workbench {
  constructor(host) {
    // `size`: '' folded, 'dock' or 'full'; `want`: the one that was chosen, whatever there is room for. `page`: 'reqs', or
    // 'board' for the panel's pages. `visit`: the board's panel while it is there. `seen`: the issues as last known.
    Object.assign(this, { host, size: '', want: '', narrow: false, page: 'reqs', docked: false, visit: null, link: null, seen: null,
      asking: null, again: null, reading: false, readAt: 0, foldedAt: 0, turn: 0, rev: '', back: null, tried: new Set() });
    this.menu = new WbMenu(() => $('reqDialog'), () => host.reduced);
    this.handle = new WorkbenchHandle(this);
    this.reqs = new RequirementsPage(this);
    this.onKey = (ev) => this.key(ev);
    this.onFocus = (ev) => {
      if (this.size === 'full' && !host.covered && !$('reqLayer').contains(ev.target)) this.land(true);
    };
  }

  get board() { return Boolean(this.host.bridge && this.host.multica?.enabled); }

  /** What is pointed at in the quick list or on a card beside the office: {req} or {desk}, or null. */
  get lit() { return this.handle.lit || this.reqs.lit; }

  bind() {
    this.handle.bind();
    this.reqs.bind();
    $('reqDialog').addEventListener('click', (ev) => {
      const { place, wb } = ev.target.closest('button')?.dataset || {};
      if (place) this.turnTo(place);
      else if (wb === 'pages') this.pagesMenu();
      else if (wb === 'space') this.connections();
      else if (wb === 'size') this.sizeTo(this.size === 'dock' ? 'full' : 'dock');
      else if (wb === 'close') this.close(this.size === 'dock');
    });
    for (const id of ['wbRail', 'wbTabs']) {
      $(id).addEventListener('keydown', (ev) => {
        const all = [...$(id).querySelectorAll('button')];
        const at = all.indexOf(ev.target);
        const to = { ArrowDown: at + 1, ArrowRight: at + 1, ArrowUp: at - 1, ArrowLeft: at - 1, Home: 0, End: all.length - 1 }[ev.key];
        if (to === undefined || at < 0) return;
        ev.preventDefault();
        all[(to + all.length) % all.length].focus();
      });
    }
  }

  // ── Sizes ──

  /**
   * Opens the window at a page, there at the record `id` or to do something (`act`: 'new', 'find'); docked where there is
   * room for it, or `whole`. `from`: the box of what opened it.
   */
  open(page = 'reqs', { whole = false, from = null, ...to } = {}) {
    const { host } = this;
    if (host.covered) return;
    const first = !this.size;
    if (first) {
      this.handle.hide(false, true);
      host.opening();
      this.back = document.activeElement;
      for (const [type, fn, capture] of [['keydown', this.onKey, true], ['focusin', this.onFocus, false]]) document.addEventListener(type, fn, capture);
    }
    this.docked = false;
    this.want = whole ? 'full' : 'dock';
    const move = this.resize({ from });
    this.go(page, to);
    if (!$('reqLayer').contains(document.activeElement)) this.land(true);
    // After what was asked for was scrolled to: scaled down, the window would scroll it short.
    move?.();
    if (first) host.reread(); // what another page changed meanwhile shows here too
  }

  /** Docked or whole. A window made whole here goes back beside the office with Esc (`docked`). */
  sizeTo(want) {
    this.docked = want === 'full';
    this.want = want;
    this.resize();
    this.land();
  }

  /**
   * Folds the window away. With `keep` the board's panel stays as it is for OLD_MS; else it goes at once, unless something
   * is typed in it or a change is on its way.
   */
  close(keep = false) {
    if (!this.size) return;
    const { visit, host } = this;
    const held = this.size === 'full' || $('reqLayer').contains(document.activeElement);
    const part = $(this.page === 'reqs' && host.reqHandle ? 'reqHandle' : 'mcHandle');
    const homes = this.size === 'dock' ? [part, this.back] : [this.back, part];
    this.turn++;
    this.menu.close(false);
    this.reqs.rest();
    for (const [type, fn, capture] of [['keydown', this.onKey, true], ['focusin', this.onFocus, false]]) document.removeEventListener(type, fn, capture);
    Object.assign(this, { want: '', back: null, foldedAt: Date.now() });
    if (visit) {
      visit.panel.shown = false;
      if (!keep && !visit.panel.unsaved && visit.panel.giveWay()) this.leave();
    }
    this.resize();
    if (visit) this.look(); // its numbers may have changed in here
    if (held) [...homes, ...host.homes].find((el) => inSight(el) && !el.disabled && el !== document.body)?.focus({ preventScroll: true });
  }

  /** The page got another width. */
  fit() {
    if (!this.want) return;
    this.menu.close(false);
    this.resize({ still: true });
    if (this.size === 'full' && !$('reqLayer').contains(document.activeElement)) this.land(true);
  }

  // The window takes its size at once, so that the office beside it lays itself out only once, and what moves then is the
  // window alone; an opening one once its content is there, by the function this returns.
  resize({ from = null, still = false } = {}) {
    const { host, size: was } = this;
    const width = window.innerWidth;
    const now = this.want === 'dock' && width < DOCK_FROM ? 'full' : this.want;
    const layer = $('reqLayer');
    const dialog = $('reqDialog');
    const reduced = still || host.reduced;
    const change = () => {
      Object.assign(this, { size: now, narrow: width < RAIL_FROM });
      layer.hidden = !now;
      for (const el of [layer, dialog]) for (const size of ['dock', 'full']) el.classList.toggle('is-' + size, now === size);
      // The whole window is modal: nothing behind it takes a press or the focus.
      for (const box of [$('app'), layer.parentNode]) for (const el of [...box.children]) if (!el.contains(layer)) el.inert = now === 'full';
      this.draw();
      host.covers(now === 'full');
    };
    if (was === now) {
      if (now && this.narrow !== width < RAIL_FROM) change();
    } else if (was && now) resizeWindow(layer, dialog, change, { grows: now === 'full', reduced });
    else if (now) {
      change();
      return () => (now === 'dock' ? edgeIn(layer, { reduced, right: this.handle.right }) : host.windowIn(from));
    } else {
      if (was === 'dock') edgeOut(layer, reduced, this.handle.right);
      else host.windowOut();
      change();
    }
    return null;
  }

  /** The focus on the entry of the page on show, unless it is somewhere already (`force`: even then). */
  land(force = false) {
    const at = document.activeElement;
    if (!force && at !== document.body && inSight(at)) return;
    const dialog = $('reqDialog');
    [...dialog.querySelectorAll('[aria-current="page"], #wbPick, #reqClose')].find(inSight)?.focus({ preventScroll: true });
  }

  key(ev) {
    const { host, size } = this;
    if (ev.defaultPrevented || ev.isComposing || host.covered) return;
    const inside = $('reqLayer').contains(ev.target);
    if (ev.key === 'Escape') {
      // Beside the office a key belongs to where the focus is; with the focus nowhere it is the window's.
      if (size === 'dock' && !inside && ev.target !== document.body) return;
      ev.preventDefault();
      ev.stopPropagation();
      this.escape();
    } else if (ev.key === 'Tab' && size === 'full') host.trap(ev, (this.page !== 'reqs' && this.visit?.panel.webPrompt?.cover) || $('reqDialog'));
    else if (findsKey(ev) && this.page === 'reqs' && this.owns(ev)) {
      ev.preventDefault();
      this.reqs.toggleFind();
    }
  }

  /**
   * Whether a key pressed now belongs to the window rather than to the office beside or behind it. Beside the office with the focus nowhere,
   * as after a press on its title, those of the search do.
   */
  owns(ev) { return this.size === 'full' || (this.size === 'dock' && ($('reqLayer').contains(ev.target) || (ev.target === document.body && findsKey(ev)))); }

  /** From the inside out: what is open on the page, then the window. */
  escape() {
    if (this.menu.el) return this.menu.back?.() ? undefined : this.menu.close();
    if (this.page === 'reqs' ? this.reqs.back() : this.visit?.panel.back()) return;
    if (this.size === 'full' && this.docked && window.innerWidth >= DOCK_FROM) this.sizeTo('dock');
    else this.close(this.size === 'dock');
  }

  // ── Pages ──

  // By its entry in the rail, the tabs or the list, which keeps the focus, so that one can go on to the next from there.
  turnTo(place) {
    if (this.go(place)) this.land(true);
  }

  /** Shows a page. False while a change on its way holds the one on show. */
  go(place, to = {}) {
    const turn = ++this.turn;
    this.menu.close(false);
    if (place === 'reqs') {
      if (this.visit) this.visit.panel.shown = false;
      this.show('reqs');
      if (!this.reqs.open(to)) this.land();
      // The rail's pages and the issue behind each card are the board's to know.
      if (this.board) this.mount();
      this.fillNumbers();
      return true;
    }
    const visit = this.mount();
    if (!visit) return this.go('reqs');
    const { panel } = visit;
    const ready = Boolean(panel.state);
    // One of the listed issues, or something to do with them, waits until the list is read, so that it is there on the way
    // back; one named by its link needs no list.
    const now = !to.act && (!to.id || to.bindingId || place !== 'issues' || panel.knownRow(to.id));
    if (ready && !panel.goTo(place, now ? to : {}) && this.page === 'board') return false;
    panel.shown = ready || (place === 'issues' && !to.bindingId);
    this.show('board');
    if (visit.changed) this.tellChanged();
    // What was asked for by name gets the focus as soon as it is there.
    if (to.id || to.act) $('reqMulticaBody').focus({ preventScroll: true });
    else this.land();
    if (!ready || !now) this.reach(visit, place, to, turn);
    return true;
  }

  async reach(visit, place, { act, ...to }, turn) {
    const { panel } = visit;
    const here = () => this.turn === turn && this.visit === visit;
    await panel.opening;
    if (!here() || (place === 'issues' && !act && !to.id)) return;
    if (place !== 'issues' || to.bindingId) return void panel.goTo(place, to);
    await panel.first;
    if (!here()) return;
    const link = visit.bindings.find((b) => b.issueId === to.id);
    if (act === 'new') panel.openCreate();
    else if (act === 'find') panel.field('query')?.focus();
    else if (panel.knownRow(to.id)) panel.goTo('issues', to);
    else if (link) panel.goTo('issues', { ...to, key: link.key, bindingId: link.id }); // not on the first page of the list
  }

  show(page) {
    this.page = page;
    for (const id of ['reqTop', 'reqBody']) $(id).hidden = page !== 'reqs';
    for (const id of ['reqMulticaBar', 'reqMulticaBody']) $(id).hidden = page === 'reqs';
    this.draw();
  }

  /** The connections, by the mark of the workspace. */
  connections() {
    if (this.go('issues')) this.visit.panel.act('settings');
  }

  /** The issue behind a requirement. Back from it leads to the card it was opened from. */
  openIssueOf(q) {
    const b = this.issueOf(q);
    if (!b) return;
    this.go('issues', { id: b.issueId, key: b.key, bindingId: b.id, leave: () => {
      this.go('reqs');
      this.reqs.focus(q.id, ['board-issue']);
    } });
  }

  /** Whose an id is: { who, chat }, someone in the office, or the buddy that has the chat and the chat. */
  whose(id) {
    const { entities } = this.host.model;
    if (entities.has(id)) return { who: entities.get(id) };
    for (const who of entities.values()) {
      const chat = (who.sideChats || []).find((c) => c.id === id);
      if (chat) return { who, chat };
    }
    return {};
  }

  /** Someone's desk in the office, with the window beside it or out of the way; of a buddy's chat theirs, with the details on that chat. */
  toDesk(id) {
    const { who, chat } = this.whose(id);
    if (!who) return;
    this.toOffice();
    this.host.select(who.id, chat?.id);
  }

  /** A task or conversation in Cindy itself, also one that the office does not have any more: by its id then, and the buddy whose it was. */
  openInCindy(id, companionId) {
    const { who, chat } = this.whose(id);
    const [, kind, at] = /^(task|session):(.+)$/.exec(id) || [];
    const [sessionId, deviceId] = (at || '').split('::').reverse();
    this.host.open((chat || who)?.open || (kind === 'task' ? { kind, taskId: at } : { kind: 'session', sessionId, ...(deviceId ? { deviceId } : {}), ...(companionId ? { fallbackCompanionId: companionId } : {}) }));
  }

  /** The office in sight: a whole window goes beside it, or where there is no room for that, away. */
  toOffice() {
    if (this.size === 'full' && window.innerWidth >= DOCK_FROM) this.sizeTo('dock');
    else if (this.size === 'full') this.close(true);
  }

  pages() {
    const { host, seen, visit } = this;
    const { t } = host;
    const { review, open } = this.reqs.lists();
    const list = [{ key: 'reqs', name: t('reqs_title'), icon: 'flag', group: 0, n: countOf([...review, ...open]), badge: countOf(review) }];
    // Until the panel is there, the issues stand for all it has.
    if (host.bridge) list.push(...(visit?.panel.places() || [{ key: 'issues', name: t('wb_issues'), icon: 'issue', group: 0 }]));
    const at = this.page === 'reqs' ? 'reqs' : visit?.panel.place;
    return list.map((x) => ({ ...x, ...(x.key === 'issues' && x.n === undefined && seen?.at && { n: seen.total, badge: seen.waiting }), on: x.key === at }));
  }

  draw() {
    this.handle.draw();
    const { size, narrow, host } = this;
    if (!size) return;
    const { t } = host;
    const dock = size === 'dock';
    const pages = this.pages();
    const here = pages.find((x) => x.on) || pages[0];
    const many = pages.length > 1;
    const said = (x) => (x.badge ? t('wb_waiting', { name: x.name, n: x.badge }) : x.dot ? t('wb_news', { name: x.name }) : '');
    const entry = (x, html, name = said(x)) => `<button type="button" data-place="${escHtml(x.key)}"${x.on ? ' aria-current="page"' : ''}${name ? ` aria-label="${escHtml(name)}"` : ''}>${html}</button>`;

    const rail = $('wbRail');
    rail.hidden = dock || narrow || !many;
    const space = this.visit?.panel.active?.workspace;
    let group = 0;
    if (!rail.hidden) {
      setPart(rail, (space ? `<button type="button" class="wb-space" data-wb="space" title="${escHtml(space)}" aria-label="${escHtml(t('wb_space', { name: space }))}">${escHtml(Array.from(space)[0])}</button>` : '') +
        pages.map((x) => {
          const gap = x.group === group ? '' : x.group === PLACE_FOOT ? '<span class="wb-grow"></span>' : '<hr>';
          group = x.group;
          return gap + entry(x, `${wbIcon(x.icon, 18)}<span>${escHtml(x.name)}</span>${x.badge ? `<i>${x.badge}</i>` : x.dot ? '<i class="is-dot"></i>' : ''}`);
        }).join(''));
    }
    // Docked: the pages with a tab, the one on show when it is another, and an arrow with the rest. Beside a third one
    // there is only room for the icons of the two.
    const tabs = $('wbTabs');
    tabs.hidden = !dock || !many;
    const others = pages.filter((x) => !TABS.includes(x.key)), third = others.some((x) => x.on);
    const tab = (x) => (third && !x.on ? entry(x, `<span class="wb-icon" title="${escHtml(x.name)}">${wbIcon(x.icon, 15)}</span>${x.badge ? '<i class="is-dot"></i>' : ''}`, said(x) || x.name) :
      entry(x, `<span>${escHtml(x.name)}</span>${x.n ? `<span class="mc-n">${x.n}</span>` : ''}`));
    setPart(tabs, tabs.hidden ? '' : pages.filter((x) => x.on || TABS.includes(x.key)).map(tab).join('') +
      (others.length ? `<button type="button" class="wb-others" data-wb="pages" aria-haspopup="menu" aria-expanded="${this.menu.key === 'pages'}" aria-label="${escHtml(t('wb_other'))}" title="${escHtml(t('wb_other'))}">${wbIcon('down', 11, 2)}${others.some((x) => !x.on && (x.badge || x.dot)) ? '<i class="is-dot"></i>' : ''}</button>` : ''));
    for (const el of [rail, tabs]) setAttrs(el, { 'aria-label': t('wb_pages') });
    // Narrow: the title is a button with the list of pages behind it.
    const pick = $('wbPick');
    pick.hidden = !narrow || dock || !many;
    setHtml(pick, `${wbIcon(here.icon)}<span>${escHtml(here.name)}</span>${wbIcon('down', 11, 2)}`);
    const title = $('reqTitle');
    title.hidden = !pick.hidden || !tabs.hidden;
    setHtml(title, escHtml(here.name));

    const button = (id, icon, name) => {
      const el = $(id);
      setHtml(el, wbIcon(icon));
      setAttrs(el, { 'aria-label': name, title: name });
      return el;
    };
    button('wbSize', dock ? 'expand' : 'dock', t(dock ? 'wb_expand' : 'wb_dock')).hidden = window.innerWidth < DOCK_FROM;
    button('reqClose', dock ? 'fold' : 'close', t(dock ? 'wb_fold' : 'a11y_close'));
    setAttrs($('reqDialog'), { role: dock ? 'region' : 'dialog', 'aria-modal': dock ? null : 'true', 'aria-label': dock ? t('wb_name') : here.name });
    if (this.menu.key === 'pages') this.menu.draw(this.pagesHtml());
  }

  // Behind the title of a narrow window every page, behind the arrow those without a tab.
  pagesHtml() {
    let group = -1;
    return this.pages().filter((x) => this.size === 'full' || !TABS.includes(x.key)).map((x) => {
      const gap = group < 0 || x.group === group ? '' : '<hr>';
      group = Math.min(x.group, PLACE_FOOT - 1);
      return `${gap}<button type="button" role="menuitem" class="wb-qr" data-place="${escHtml(x.key)}"${x.on ? ' aria-current="page"' : ''}>${wbIcon(x.icon)}<span class="wb-name">${escHtml(x.name)}</span>` +
        `${x.n ? `<small>${x.n}</small>` : ''}${x.badge || x.dot ? '<i class="is-dot"></i>' : ''}</button>`;
    }).join('');
  }

  pagesMenu() {
    this.menu.show({
      key: 'pages', label: this.host.t('wb_pages'), html: this.pagesHtml(),
      from: () => [...$('reqDialog').querySelectorAll('[data-wb="pages"]')].find(inSight),
      pick: (b) => this.turnTo(b.dataset.place),
    });
  }

  // ── The board's panel ──

  /** The board's panel, there from the first time something needs it until leave(). */
  mount() {
    const { host } = this;
    if (this.visit || !host.bridge) return this.visit;
    const link = this.line();
    const visit = this.visit = { link, tasks: new Map(), bindings: [], changed: false, filling: false };
    const here = () => this.visit === visit;
    const take = (s) => {
      if (!here() || !Array.isArray(s?.bindings)) return;
      visit.tasks = new Map(s.bindings.filter((b) => b.taskId).map((b) => [b.taskId, b]));
      const can = s.enabled && s.connections?.find((c) => c.id === s.active)?.capabilities.get;
      visit.bindings = can ? s.bindings.filter((b) => b.connectionId === s.active && b.issueId && b.taskId && !b.pending) : [];
      if (this.size && this.page === 'reqs') this.reqs.draw();
      this.fillNumbers();
    };
    const entity = (id) => {
      const b = visit.tasks.get(id);
      return b && !b.pending ? (b.kind === 'session' ? 'session:' : 'task:') + id : null;
    };
    const grouped = (id) => here() && Boolean(entity(id)) && host.inReq(entity(id));
    const panel = visit.panel = new MulticaPanel({
      root: $('reqMulticaBody'), bar: $('reqMulticaBar'), lang: host.lang, reduced: host.reduced,
      // In the full page a link is an ordinary one; in the sidebar Cindy opens it.
      openWeb: host.sidebar ? async (url) => {
        if (!here() || typeof host.bridge.app?.openLink !== 'function') return false;
        const result = await host.bridge.app.openLink({ url });
        return !result?.isError;
      } : null,
      request: async (op, payload) => {
        // The quick list may be reading the issues just now: that answer is used, not asked for twice.
        if (this.reading) await this.asking;
        if (!here()) return { ok: false, error: 'STALE' };
        const result = await link.request(op, { ...payload, lang: host.lang });
        if (result.ok) {
          take(result);
          // The logic page has put a new link into the requirements.
          if (here() && result.bindings?.some((b) => b.issueId && b.taskId && !b.pending && !grouped(b.taskId))) await host.reread();
        }
        return result;
      },
      // The panel's own state: what a change is told with leaves out links that are not settled.
      changed: () => take(panel.state),
      // A new request ends a reading on its way, and `state` changes nothing.
      invalidateRead: () => {
        if (here()) link.request('state').catch(() => {});
      },
      grouped,
      projectGroup: async ({ taskId, alias }) => {
        const b = here() && entity(taskId) && visit.tasks.get(taskId);
        const done = Boolean(b) && await host.makeReq(entity(taskId), alias, b.issueId ? reqMemberKey('binding:' + b.id) : null);
        if (here()) panel.update();
        return done;
      },
      statusOf: (id) => (here() && host.model && host.model.entities.get(entity(id))?.status) || null,
      openTask: async (id) => {
        const b = here() && visit.tasks.get(id);
        if (!b) return false;
        const target = b.kind === 'session' || b.pending ? { kind: 'session', sessionId: id } : { kind: 'task', taskId: id };
        return (await host.bridge.request('open', { target }))?.ok === true;
      },
      onPlace: () => { if (here()) this.draw(); },
    });
    panel.shown = false;
    panel.open();
    return visit;
  }

  leave() {
    const { visit } = this;
    if (!visit) return;
    this.visit = null;
    visit.panel.close();
    this.hangUp();
  }

  // One line to the logic page, for the panel and for the numbers of the handle.
  line() {
    this.link ||= new MulticaLink(this.host.bridge);
    return this.link;
  }

  hangUp() {
    if (this.visit || this.asking) return;
    this.link?.close();
    this.link = null;
  }

  /** Other data is shown now, or the page goes: nothing of the board stays. */
  end() {
    this.reqs.rest(true);
    this.leave();
    this.close();
    Object.assign(this, { asking: null, again: null, seen: null, reading: false, rev: '' });
    this.hangUp();
  }

  /** Before something (`go`) that ends the panel: true when something unsaved is in it, which is asked about first. */
  guard(go) {
    const { visit } = this;
    if (!visit?.panel.unsaved) return false;
    if (!this.size) this.open('issues');
    else if (this.page !== 'board') this.go('issues');
    return visit.panel.guardDraft(go);
  }

  /** The link behind a requirement that came from the board, with its issue's state when that is known. */
  issueOf(q) {
    const { visit, seen } = this;
    if (q.source !== 'multica' || !this.board || !visit) return null;
    const match = visit.bindings.filter((b) => (q.originKey ? reqMemberKey('binding:' + b.id) === q.originKey :
      q.members.includes(reqMemberKey((b.kind === 'session' ? 'session:' : 'task:') + b.taskId))));
    if (match.length !== 1) return null;
    const [b] = match;
    return { ...b, status: [...(visit.panel.board.rows || []), ...(seen?.rows || [])].find((x) => x.id === b.issueId)?.status || '' };
  }

  // Some links lack the numbers their issue has elsewhere. They are read once, one after another, while the cards are on
  // show and nothing else is asked.
  async fillNumbers() {
    const { visit, host } = this;
    const may = () => this.visit === visit && this.size && this.page === 'reqs' && !visit.panel.busy;
    if (!visit || visit.filling || !may()) return;
    visit.filling = true;
    for (const q of host.reqs) {
      const link = this.issueOf(q);
      if (!link || link.references || this.tried.has(link.id)) continue;
      if (!may()) break;
      this.tried.add(link.id);
      const result = await visit.link.request('detail', { connectionId: link.connectionId, issueId: link.issueId, bindingId: link.id, numbersOnly: true });
      if (this.visit !== visit || !result.ok) break;
      const own = visit.bindings.find((b) => b.id === link.id);
      if (own) own.references = result.references;
      this.reqs.draw();
    }
    visit.filling = false;
  }

  // ── What the office hears of the board ──

  /**
   * The numbers of the handle and the rows of the quick list, from what the logic page remembers of the owner's issues.
   * `read`: when that is old it reads them first. Asked for meanwhile, it is done once more after that.
   */
  async look(read = false) {
    if (!this.board) return;
    if (this.asking) {
      this.again = read || this.again || 'look';
      return;
    }
    const old = () => Date.now() - (this.seen?.at || 0) > OLD_MS;
    if (read && !old()) return;
    const link = this.line();
    const may = read && !this.visit && Date.now() - this.readAt > OLD_MS;
    this.reading = may;
    if (may) this.handle.draw();
    const ask = this.asking = (async () => {
      const glance = async () => {
        const seen = await link.request('glance');
        if (this.asking === ask && seen.ok) this.seen = seen;
      };
      await glance();
      if (!may || !old() || this.asking !== ask) return;
      this.readAt = Date.now();
      const state = await link.request('state');
      const c = state.connections?.find((x) => x.id === state.active);
      const list = c?.capabilities.list ? await link.request('list', { connectionId: c.id, offset: 0, preferCache: true }) : {};
      await glance();
      // In a long list some that wait for the owner stand further down: asked for by themselves, while what is known is on
      // show already. An open window asks for them itself.
      if (this.asking !== ask || this.visit || !list.hasMore || !list.filters?.includes('status')) return;
      this.reading = false;
      this.handle.draw();
      await link.request('list', { connectionId: c.id, offset: 0, status: [...issueWaits], more: true, preferCache: true });
      await glance();
    })();
    await ask;
    if (this.asking !== ask) return;
    const { again } = this;
    Object.assign(this, { asking: null, reading: false, again: null });
    this.hangUp();
    this.draw();
    if (again) this.look(again === true);
  }

  /** Whether another window changed the connection or a link, so that what the panel here shows is over. */
  outdated(now, was) {
    return Boolean(this.visit && was && now?.rev !== was.rev && now?.source !== this.host.bridge?.viewId);
  }

  /** The board's part of a new snapshot. `over`: it was outdated(). */
  live(now, was, over) {
    if (over) {
      this.leave();
      if (this.size) this.go('reqs');
      return;
    }
    if (!this.visit || !was) return;
    if (now?.links !== was.links) this.visit.panel.renew();
    if (now?.boardRevision !== was.boardRevision) {
      this.visit.changed = true;
      if (this.size && this.page === 'board') this.tellChanged();
    }
  }

  // Something else changed the board. What is typed here stays, and reading again is the person's choice.
  tellChanged() {
    const { visit } = this;
    visit.changed = false;
    visit.panel.message(this.host.t('wb_changed'));
  }

  /** The requirements changed (`kind`: how, for what moves on their page). */
  sync(kind) {
    this.draw();
    this.news(kind);
  }

  /** A new snapshot; the handle and the rail are drawn already. */
  news(kind = 'sync') {
    const { host, visit } = this;
    const rev = this.board ? `${host.multica.rev}/${host.multica.boardRevision}` : '';
    if (rev !== this.rev && document.visibilityState !== 'hidden') {
      this.rev = rev;
      if (rev) this.look();
      else this.seen = null;
    }
    if (visit && !this.size && Date.now() - this.foldedAt > OLD_MS && !visit.panel.unsaved && !visit.panel.busy) this.leave();
    if (!this.size) return;
    if (this.page === 'reqs') this.reqs.draw(kind);
    else visit?.panel.update();
  }

  /** Something to say of the requirements; false when they are not on show. */
  say(text) {
    if (!this.size || this.page !== 'reqs') return false;
    this.reqs.note(text);
    return true;
  }

  /** Reduced motion, or the language, was changed. */
  settings() {
    const { host, visit } = this;
    if (!visit) return;
    const { panel } = visit;
    panel.reduced = host.reduced;
    panel.feedback?.setReduced(host.reduced);
    $('reqMulticaBody').classList.toggle('mc-still', host.reduced);
    if (panel.lang === host.lang) return;
    panel.lang = host.lang;
    if (panel.state && !panel.held) panel.render('keep', false);
  }
}
