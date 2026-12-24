// What the requirements' page types and asks (reqs.js): the form of a requirement, the words one is handed out with, and whom to hand it to.
//
// Whom it goes to is one of (requirements/book.js, handed out by the logic page):
//  { kind: 'buddy', companionId }                       a buddy, in their chat with the owner
//  { kind: 'group', companionId, group: { key, name } } a buddy in a group chat, who is mentioned there
//  { kind: 'chat', entity }                             a conversation or task, by its id in the office
//  { kind: 'new', project }                             a new conversation in a project, by its folder
import { REQ_MAX, REQ_NAME_MAX, REQ_HEX } from '../requirements/requirements.js';
import { REQ_SAY_MAX, REQ_TEXT_MAX } from '../requirements/message.js';
import { MOTION, appear, fitMenu, turnPage, turnTab } from '../ui/motion.js';
import { escHtml, setPart, setHidden, reqSwatch, wbIcon } from './parts.js';

const FILTER_FROM = 9; // so many conversations or projects have a field to find one by
const TABS = ['buddy', 'group', 'chat'];
const VIEWS = ['', 'projects', 'permission']; // each a step further in than the one before
const GROUP_MARK = `<span class="req-group-mark" style="--req:${REQ_HEX.violet}">${reqSwatch({ auto: true })}</span>`;

/** What tells one of them from the others; '' for nobody. */
export function toKey(to) {
  if (!to) return '';
  if (to.kind === 'group') return `group:${to.group.key}:${to.companionId}`;
  return to.kind === 'buddy' ? `buddy:${to.companionId}` : to.kind === 'chat' ? `chat:${to.entity}` : `new:${to.project}`;
}

/** Whoever got a hand-out, to be given something once more; null when that is not known, as for a conversation that never came to be. */
export function toOf({ kind, companionId, group, entity }) {
  if (entity) return { kind: 'chat', entity };
  if (!companionId) return null;
  return kind === 'group' && group ? { kind, companionId, group } : kind === 'buddy' ? { kind, companionId } : null;
}

/** A buddy's portrait, drawn once it is on the page (app.js _faces). */
export const faceHtml = (companionId) => `<canvas data-face="companion:${escHtml(companionId)}" width="40" height="40" aria-hidden="true"></canvas>`;

/** What a group chat is called now: by its key, since a buddy's conversation in one has a title of its own. */
export const groupNameOf = (group, groups) => (groups?.items || []).find((g) => g.key === group.key)?.name || group.name;

/** The first of these in `el` that can be pressed. */
const first = (el, selector) => [...el.querySelectorAll(selector)].find((b) => !b.disabled);

/** Whether somebody works on this computer, the only one that something can be handed out on. */
const isHere = (e) => !e.device || e.device.isSelf !== false;

/**
 * One of them as it is shown: { mark (HTML), text, at (who in a group chat, the end of `text`) }, or null when there is nobody like that in the
 * office any more. `host`: what the office hands the workbench (app.js _benchHost).
 */
export function toWords(to, { model, groups, projects, t }) {
  if (!to) return null;
  if (to.kind === 'new') {
    const p = projects.find((x) => x.path === to.project);
    return p ? { mark: wbIcon('plus', 13, 1.7), text: t('reqs_toNew', { project: p.name }) } : null;
  }
  const e = model?.entities.get(to.kind === 'chat' ? to.entity : `companion:${to.companionId}`);
  if (!e || !isHere(e)) return null;
  if (to.kind === 'chat') return { mark: `<span class="req-dot ${escHtml(e.quiet ? 'quiet' : e.status)}" aria-hidden="true"></span>`, text: e.title || t('untitled') };
  if (to.kind === 'group') return { mark: GROUP_MARK, text: `${groupNameOf(to.group, groups)} @${e.name}`, at: ` @${e.name}` };
  return { mark: faceHtml(to.companionId), text: e.name };
}

/** What can be done about it, by the code that Cindy or the logic page (requirements/handout.js) gives. */
const ERRORS = {
  TARGET_UNAVAILABLE: 'reqs_errGone', DELIVERY_REJECTED: 'reqs_errGone', TASK_BUSY: 'reqs_errLater', HOST_NOT_READY: 'reqs_errLater', BUSY: 'reqs_errBox',
  DELIVERY_UNCERTAIN: 'reqs_errUnsure', TIMEOUT: 'reqs_errUnsure', NOT_POSTED: 'reqs_errPosted', NOT_SENT: 'reqs_notSent', PERMISSION_DENIED: 'reqs_errDenied',
  ROUTE_UNAVAILABLE: 'reqs_errModel', UNSUPPORTED_CAPABILITY: 'reqs_errOld', STORE_FAILED: 'reqs_errStore', FULL: 'reqs_fullWhy',
};

/** Why it was not sent, in words. */
export const sendError = (code = 'UNKNOWN', t) => t(ERRORS[code] || 'reqs_errOther', { code, n: REQ_MAX });

// ── The forms ──
// The fields' markup never has what is typed: that is put in once when they are made, so that nothing on the page touches a field in use.

const field = (role, attrs, label, more = '') => `data-role="${role}"${attrs} aria-label="${escHtml(label)}" autocomplete="off"${more}`;

/** Name and text in one form, for a new requirement or in place of a card. `of`: the data-… that says which. Its foot is filled apart. */
export const formHtml = (t, of = '') => `<input type="text" class="f-name" maxlength="${REQ_NAME_MAX}" placeholder="${escHtml(t('reqs_namePlaceholder'))}" ${field('form-name', of, t('reqs_nameLabel'), ' spellcheck="false"')}>` +
  `<textarea class="f-text" rows="3" maxlength="${REQ_TEXT_MAX}" placeholder="${escHtml(t('reqs_textPlaceholder'))}" ${field('form-text', of, t('reqs_textLabel'))}></textarea>` +
  '<div class="req-form-foot"></div><p class="req-form-error" role="alert" hidden></p>';

/** The words that go along when one is handed out, or goes on (`again`). `must`: they are all there is to say. */
export const sayHtml = (t, of, again, must) => `<div class="req-send" role="group" aria-label="${escHtml(t(again ? 'reqs_again' : 'reqs_send'))}">` +
  `<textarea class="f-text" rows="2" maxlength="${REQ_SAY_MAX}" placeholder="${escHtml(t(must ? 'reqs_sayMust' : again ? 'reqs_sayAgain' : 'reqs_say'))}" ${field('say', of, t('reqs_sayLabel'))}></textarea>` +
  '<div class="req-form-foot"></div><p class="req-form-error" role="alert" hidden></p></div>';

/** The button that asks for whom, with whoever was picked on it. Where it is narrow a group chat's name gives way, not who in it is asked. */
export function whoHtml(words, none, of, open, t) {
  const { mark = '', text = none, at = '' } = words || {};
  return `<button type="button" class="req-who${words ? '' : ' is-none'}" data-role="who"${of} aria-haspopup="dialog" aria-expanded="${open}" aria-label="${escHtml(t('reqs_whoLabel', { who: text }))}">` +
    `${mark}<span>${escHtml(text.slice(0, text.length - at.length))}</span>${at && `<span class="req-who-at">${escHtml(at)}</span>`}${wbIcon('down', 11, 2)}</button>`;
}

// ── Whom to hand it to ──

/**
 * The window under that button, in three pages: the buddies, the group chats with the buddies in them, and the conversations, from which it goes on
 * to a new one in a project. A group chat's own card only asks who in it.
 */
export class WhoMenu {
  /** `page`: the requirements' page, for its menu and what the office has. */
  constructor(page) {
    // `form`: what is asked for, { to }; `tab`; `view`: further in, 'projects' or 'permission'; `all`: key → whom.
    Object.assign(this, { page, form: null, tab: 'buddy', view: '', q: '', help: false, all: new Map() });
  }

  get menu() { return this.page.bench.menu; }
  get isOpen() { return Boolean(this.form) && this.menu.key === 'who'; }
  /** Its head, its list and its foot. */
  get parts() { return this.menu.el.querySelector('.menu-page').children; }

  /** `from()`: its button. `group`: of a group chat's card, { key, name }. */
  open(form, from, group = null) {
    const { t } = this.page.host;
    const tab = { group: 'group', chat: 'chat', new: 'chat' }[form.to?.kind] || 'buddy';
    Object.assign(this, { form, from, group, tab: group ? 'group' : tab, view: '', q: '', help: false });
    this.menu.show({
      key: 'who', from, role: 'dialog', look: 'req-pop', label: t('reqs_who_title'),
      html: '<div class="menu-page"><div class="req-pop-head"></div><div class="req-pop-list"></div><div class="req-pop-foot"></div></div>',
      pick: (b) => this.pick(b), keys: (ev) => this.key(ev), back: () => this.back(),
    });
    if (!this.isOpen) return; // pressed again, it closed
    this.draw();
    const at = this.menu.el;
    (first(at, '[data-role="to"][aria-pressed="true"]') || first(at, '[data-role="to"]') || first(at, 'button'))?.focus({ preventScroll: true });
  }

  draw() {
    if (!this.isOpen) return;
    const { host } = this.page;
    const { t } = host;
    const [head, list, foot] = this.parts;
    this.all = new Map();
    const { projects } = host;
    const chats = this.tab === 'chat' && !this.view ? this.page.chats() : [];
    const many = this.view === 'projects' ? projects.length : chats.reduce((n, g) => n + g.rows.length, 0);
    const find = many >= FILTER_FROM ? `<input type="search" class="req-picker-search" data-role="who-find" maxlength="100" placeholder="${escHtml(t(this.view ? 'reqs_findProject' : 'reqs_search'))}" aria-label="${escHtml(t(this.view ? 'reqs_findProject' : 'reqs_searchLabel'))}" autocomplete="off" spellcheck="false">` : '';
    const back = (name) => `<button type="button" class="req-pop-back" data-role="who-back">${wbIcon('fold', 14, 1.7)}<span>${escHtml(name)}</span></button>`;
    const tabs = () => `<div class="mc-seg" role="group" aria-label="${escHtml(t('reqs_who_title'))}">${TABS.map((k) => `<button type="button" data-role="who-tab" data-tab="${k}" aria-pressed="${k === this.tab}">${escHtml(t('reqs_who_' + k))}</button>`).join('')}</div>`;
    if (setPart(head, (this.view ? back(t(this.view === 'projects' ? 'reqs_whoProjects' : 'reqs_permission')) : this.group ? '' : tabs()) + find) && find) head.querySelector('input').value = this.q;
    head.hidden = !head.children.length;
    setPart(list, this.view === 'projects' ? this.projectsHtml(projects) : this.view === 'permission' ? this.permissionHtml() :
      { buddy: () => this.buddiesHtml(), group: () => this.groupsHtml(), chat: () => this.chatsHtml(chats) }[this.tab]());
    setPart(foot, this.view === 'projects' ? this.startHtml() : '');
    setHidden(foot, !foot.children.length);
    host.faces(this.menu.el);
    this.menu.place();
  }

  /** The page under it was scrolled: it goes along with its button, and away once that is out of sight. */
  follow(page) {
    const a = this.from()?.getBoundingClientRect(), p = page.getBoundingClientRect();
    if (a && a.bottom > p.top && a.top < p.bottom) this.menu.place();
    else this.menu.close(false);
  }

  /** `data-to` and whether it is the one that was picked. */
  to(to) {
    const key = toKey(to);
    this.all.set(key, to);
    return ` data-role="to" data-to="${escHtml(key)}" aria-pressed="${key === toKey(this.form.to)}"`;
  }

  none(key) { return `<p class="req-pop-none">${escHtml(this.page.host.t(key))}</p>`; }

  /** Those on this computer first. */
  buddies() {
    const { model } = this.page.host;
    const all = model ? [...model.entities.values()].filter((e) => e.kind === 'companion') : [];
    return [...all.filter(isHere), ...all.filter((e) => !isHere(e))];
  }

  buddiesHtml() {
    const { t } = this.page.host;
    const state = (e) => (!isHere(e) ? e.device.name || t('status_offline') : ['running', 'awaiting', 'error', 'offline'].includes(e.status) ? t('reqs_is_' + e.status) : t('status_idle'));
    return this.buddies().map((e) => `<button type="button" class="req-opt"${this.to({ kind: 'buddy', companionId: e.open.companionId })}${isHere(e) && e.status !== 'offline' ? '' : ' disabled'}>` +
      `${faceHtml(e.open.companionId)}<span class="wb-name">${escHtml(e.name)}</span><small>${escHtml(state(e))}</small></button>`).join('') || this.none('reqs_whoNoBuddy');
  }

  groupsHtml() {
    const { t, model, groups } = this.page.host;
    const has = (g, cid) => model?.entities.get(`companion:${cid}`);
    const all = (groups?.items || []).filter((g) => (!this.group || g.key === this.group.key) && g.bots.some((cid) => has(g, cid)));
    const help = `<p class="req-pop-help">${escHtml(t('reqs_whoGroupHelp'))}</p>`;
    if (!all.length) return this.none('reqs_whoNoGroup') + help;
    return `<div class="req-pop-say"><span>${escHtml(t(this.group ? 'reqs_whoInGroup' : 'reqs_whoGroup'))}</span><button type="button" class="req-q" data-role="who-help" aria-expanded="${this.help}" aria-label="${escHtml(t('reqs_whoGroupHelp'))}">?</button></div>${this.help ? help : ''}` +
      all.map((g) => `<div class="req-group" role="group" aria-label="${escHtml(g.name)}"><div>${GROUP_MARK}<span class="wb-name">${escHtml(g.name)}</span></div><div class="req-ats">` +
        g.bots.map((cid) => has(g, cid)).filter(Boolean).map((e) => `<button type="button"${this.to({ kind: 'group', companionId: e.open.companionId, group: { key: g.key, name: g.name } })}${isHere(e) && e.status !== 'offline' ? '' : ' disabled'}>@ ${escHtml(e.name)}</button>`).join('') + '</div></div>').join('');
  }

  chatsHtml(groups) {
    const { t } = this.page.host;
    const row = (r) => `<button type="button" class="req-opt"${this.to({ kind: 'chat', entity: r.id })}><span class="req-dot ${escHtml(r.status)}" aria-hidden="true"></span><span class="wb-name">${escHtml(r.title)}</span>` +
      `<small>${escHtml(t('reqs_is_' + (r.status === 'quiet' ? 'idle' : r.status)))}</small></button>`;
    const shown = this.sift(groups.flatMap((g) => g.rows.map((r) => ({ ...r, label: g.label }))), (r) => r.title);
    const by = groups.map((g) => [g.label, shown.filter((r) => r.label === g.label)]).filter(([, rows]) => rows.length);
    return (this.q.trim() ? '' : `<button type="button" class="req-opt" data-role="who-projects">${wbIcon('plus', 14, 1.7)}<span class="wb-name">${escHtml(t('reqs_whoNew'))}</span>${wbIcon('right', 13, 1.7)}</button>${by.length ? '<hr>' : ''}`) +
      by.map(([label, rows]) => `<div role="group" aria-label="${escHtml(label)}"><h5 aria-hidden="true">${escHtml(label)}</h5>${rows.map(row).join('')}</div>`).join('') + (this.q.trim() && !by.length ? this.none('reqs_pickNone') : '');
  }

  projectsHtml(projects) {
    const shown = this.sift(projects, (p) => p.name);
    return shown.map((p) => `<button type="button" class="req-opt" title="${escHtml(p.path)}"${this.to({ kind: 'new', project: p.path })}><span class="wb-name">${escHtml(p.name)}</span></button>`).join('') ||
      this.none(projects.length ? 'reqs_noProject' : 'reqs_noProjects');
  }

  sift(list, name) {
    const term = this.q.trim().toLowerCase();
    return term ? list.filter((x) => name(x).toLowerCase().includes(term)) : list;
  }

  /** What the new conversation starts with, where the logic page says that it can be chosen. */
  startHtml() {
    const { t, info: { start } } = this.page.host;
    if (!start) return '';
    const pick = (role, name, value) => `<button type="button" class="req-start" data-role="${role}"><small>${escHtml(name)}</small><span>${escHtml(value)}</span>${wbIcon('right', 11, 1.9)}</button>`;
    return pick('who-model', t('reqs_model'), start.model || t('reqs_modelOwn')) + pick('who-permission', t('reqs_permission'), t('reqs_may_' + (start.permission || 'ask')));
  }

  permissionHtml() {
    const { t, info: { start } } = this.page.host;
    return ['ask', 'auto', 'bypassPermissions'].map((k) => `<button type="button" class="req-opt" data-role="who-set" data-to="${k}" aria-pressed="${(start?.permission || 'ask') === k}"><span class="wb-name">${escHtml(t('reqs_may_' + k))}</span><small>${escHtml(t('reqs_mayBe_' + k))}</small></button>`).join('');
  }

  /** A press on one of its buttons; true keeps it open. */
  pick(b) {
    const { role, tab, to } = b.dataset;
    if (role === 'to') {
      this.form.to = this.all.get(to) || null;
      this.form.error = '';
      this.menu.close(false);
      this.page.draw();
      this.from()?.focus({ preventScroll: true });
      return true;
    }
    if (role === 'who-tab' && tab !== this.tab) this.turn({ tab });
    else if (role === 'who-projects') this.turn({ view: 'projects' });
    else if (role === 'who-permission') this.turn({ view: 'permission' });
    else if (role === 'who-back') this.back();
    else if (role === 'who-help') {
      const still = this.page.host.reduced;
      const fit = fitMenu(this.menu.el, still);
      this.help = !this.help;
      this.draw();
      fit?.();
      const said = this.parts[1].querySelector('.req-pop-help');
      if (said) appear(said, 'translateY(-4px)', MOTION.row, still);
    } else if (role === 'who-set') this.set({ set: 'permission', permission: to });
    else if (role === 'who-model') this.set({ set: 'model' });
    return true;
  }

  async set(what) {
    if (what.set === 'permission') this.turn({ view: 'projects' }, 'who-permission');
    const r = await this.page.host.startWith(what);
    if (!r.ok && !/^CANCEL/.test(r.error || '')) this.page.note(sendError(r.error, this.page.host.t));
    this.draw();
  }

  /** Another page of it, the focus on what was picked there, or on `role`. One further in comes over it from the right, another tab from its side. */
  turn({ tab = this.tab, view = '' }, role = '') {
    const { el } = this.menu;
    const { reduced } = this.page.host;
    const [deeper, along] = [VIEWS.indexOf(view) - VIEWS.indexOf(this.view), TABS.indexOf(tab) - TABS.indexOf(this.tab)];
    const done = deeper ? turnPage(el, deeper < 0, reduced) :
      along ? turnTab(el, this.parts[1], () => this.parts[0].querySelector('[aria-pressed="true"]'), Math.sign(along), reduced) : null;
    Object.assign(this, { tab, view, q: '', help: false });
    this.draw();
    const [head, list] = this.parts;
    ((role && first(el, `[data-role="${role}"]`)) || (!view && first(head, `[data-tab="${tab}"]`)) || first(list, '[aria-pressed="true"]') || first(list, 'button') || first(el, 'button'))?.focus({ preventScroll: true });
    done?.();
  }

  /** One step out; false at the first page. */
  back() {
    if (!this.view) return false;
    if (this.view === 'permission') this.turn({ view: 'projects' }, 'who-permission');
    else this.turn({ view: '' }, 'who-projects');
    return true;
  }

  typed(value) {
    this.q = value;
    this.draw();
  }

  /** The arrows: from page to page on the tabs, and else through the rest. */
  key(ev) {
    const on = document.activeElement;
    const { el } = this.menu;
    const at = on?.dataset?.role;
    if (at === 'who-tab' && (ev.key === 'ArrowLeft' || ev.key === 'ArrowRight')) {
      this.turn({ tab: TABS[(TABS.indexOf(this.tab) + (ev.key === 'ArrowLeft' ? 2 : 1)) % 3] });
    } else if (at === 'who-find' && ev.key === 'Enter' && !ev.isComposing) first(this.parts[1], '[data-role="to"]')?.click();
    else if (at === 'who-find' && !/^(?:Arrow(?:Up|Down)|Tab)$/.test(ev.key)) return true;
    else if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
      const all = [...el.querySelectorAll('button, input')].filter((b) => !b.disabled && (b.dataset.role !== 'who-tab' || b.getAttribute('aria-pressed') === 'true'));
      all[(all.indexOf(on) + (ev.key === 'ArrowUp' ? all.length - 1 : 1)) % all.length]?.focus();
    } else return false;
    ev.preventDefault();
    return true;
  }
}
