// The requirements page of the workbench: a card for each requirement in progress, then one for each group chat something
// goes on in, which is only looked at; and the finished ones of both under a tab of their own, where a group chat goes by
// itself (requirements.js requirementView). What is changed goes through the office (host.change).
import { truncateText } from '../shared/util.js';
import { realNow } from '../demo/democlock.js';
import { REQ_MAX, REQ_NAME_MAX, REQ_COLORS, GROUP_REST_MS, cleanReqName, reqAssignable, reqById, openReqs, doneReqs } from '../requirements/requirements.js';
import { BarSearch, mcStatusIcon, searchBar } from '../multica/page.js';
import { MOTION, appear, disappear, statusText, swapContent, rowMotion, foldPart } from '../ui/motion.js';
import { escHtml, setPart, setAttrs, pillClass, reqStyle, reqSwatch, reqSource, counted, joinNames, clockTime, doneWhen, inSight, wbIcon } from './parts.js';

const CONFIRM_MS = 4000; // a delete asked for stays 「确认删除」 this long
const UNDO_MS = 8000; // 「撤销」 after a requirement is finished
const SOUGHT_MS = 1600; // the card the window was opened at stands out this long

const $ = (id) => document.getElementById(id);
/** `inner` and `attrs` are markup, `label` is text. */
const button = (role, cls, inner, label = '', attrs = '') =>
  `<button type="button" class="${cls}" data-role="${role}"${attrs}${label && ` aria-label="${escHtml(label)}"`}>${inner}</button>`;
const of = (q) => ` data-req="${escHtml(q.id)}"`;
// `top`: how far the page was scrolled before there were words in its search.
const fresh = () => ({ tab: 'open', undo: null, adding: null, rename: null, confirm: null, pick: null, q: '', top: 0, shown: new Set() });

export class RequirementsPage {
  constructor(bench) {
    // `lit`: as in handle.js, the card pointed at.
    Object.assign(this, { bench, host: bench.host, ui: fresh(), lit: null });
  }

  bind() {
    const dialog = $('reqDialog');
    const body = $('reqBody');
    this.finder = new BarSearch({ bar: $('reqTop'), page: body, list: () => body, home: () => $('reqTop').querySelector('[data-role="new"]') });
    this.finder.start();
    for (const el of [$('reqTop'), body]) {
      el.addEventListener('click', (ev) => {
        const b = ev.target.closest('button');
        if (b && b.dataset.role) this.act(b);
      });
    }
    dialog.addEventListener('input', (ev) => this.typed(ev.target));
    dialog.addEventListener('change', (ev) => {
      const box = ev.target;
      const P = this.ui.pick;
      if (!P || box.dataset.role !== 'tick' || box.dataset.req !== P.id) return;
      if (box.checked) P.ticked.add(box.dataset.member);
      else P.ticked.delete(box.dataset.member);
    });
    dialog.addEventListener('keydown', (ev) => {
      if (ev.key !== 'Enter' || ev.isComposing) return;
      const role = ev.target.dataset ? ev.target.dataset.role : '';
      const enter = { 'new-name': () => this.create(), name: () => this.renamed(true), search: () => {} }[role];
      if (!enter) return;
      ev.preventDefault();
      enter();
    });
    // Beside the office a card pointed at or focused lights its desks.
    body.addEventListener('pointerover', (ev) => this.light(ev.target));
    body.addEventListener('pointerleave', () => this.light(null));
    body.addEventListener('focusin', (ev) => this.light(ev.target));
    body.addEventListener('focusout', (ev) => {
      if (!body.contains(ev.relatedTarget)) this.light(null);
    });
    body.addEventListener('scroll', () => this.bench.menu.close(false), { passive: true });
  }

  w(key, params) { return escHtml(this.host.t(key, params)); }

  light(el) {
    const card = this.bench.size === 'dock' && el && el.closest ? el.closest('.req-card, .req-done-row.is-group') : null;
    const id = card ? card.dataset.req : '';
    if (id === (this.lit?.req || '')) return;
    this.lit = id ? { req: id } : null;
    this.host.paint();
  }

  /**
   * What the office has that can go in a requirement, by area: [{ label, rows: [{ id, title, where, status, req (the one it
   * is in, or null) }] }].
   */
  rows() {
    const { model, view, t } = this.host;
    if (!model) return [];
    const inReq = (id) => (view && view.byEntity.get(id)) || null;
    const groups = [];
    for (const team of model.teams) {
      const where = team.kind === 'standalone' ? t('team_standalone') : team.title;
      const label = team.kind === 'remote' ? t('team_remote', { name: team.title }) : where;
      const rows = [];
      for (const id of team.members) {
        const e = model.entities.get(id);
        if (reqAssignable(e)) rows.push({ id: e.id, title: e.title || t('untitled'), where, status: pillClass(e), req: inReq(e.id) });
        else if (e && e.kind === 'companion') {
          for (const c of e.sideChats || []) rows.push({ id: c.id, title: c.title || t('untitled'), where: e.name, status: pillClass(c), req: inReq(c.id) });
        }
      }
      if (rows.length) groups.push({ label, rows });
    }
    return groups;
  }

  flat() { return this.rows().flatMap((g) => g.rows); }

  /** Its own of these rows. */
  mine(q, rows) {
    return rows.filter((r) => (q.auto ? (this.host.view.laneGroups.get(r.id) || []).includes(q) : r.req && r.req.id === q.id));
  }

  /** What each list has: in progress the owner's, then the group chats; of the finished ones the last first. */
  lists() {
    const { reqs, view } = this.host;
    return {
      open: [...openReqs(reqs), ...(view?.groups || [])],
      done: [...doneReqs(reqs), ...(view?.past || [])].sort((a, b) => b.doneAt - a.doneAt),
    };
  }

  /** `kind`: the change to the requirements that it follows, or 'sync' for a new snapshot of the office. */
  draw(kind) {
    const { bench, host, ui: R } = this;
    if (!bench.size || bench.page !== 'reqs') return;
    const { t } = host;
    const list = openReqs(host.reqs);
    const { open, done: fin } = this.lists();
    const done = R.tab === 'done';
    const body = $('reqBody');
    const undo = $('reqUndo');
    // Nothing is left open of one that is gone meanwhile, or finished.
    const has = (id) => list.some((q) => q.id === id);
    if (R.rename && !has(R.rename.id)) R.rename = null;
    if (R.confirm && !host.reqs.some((q) => q.id === R.confirm)) R.confirm = null;
    if (R.pick && !has(R.pick.id)) R.pick = null;
    if (R.undo && !fin.some((q) => q.id === R.undo.id)) R.undo = null;
    const hidden = done || !R.undo;
    const still = host.reduced || kind === 'tab';
    const swap = kind === 'tab' ? swapContent(body, () => [...body.children].filter((el) => el.id !== 'reqNote'), host.reduced) : null;
    // Where the rows are is measured only when they will move: most snapshots move none.
    let moved = null;
    const move = () => {
      if (moved || !kind || still) return;
      moved = rowMotion(body, done ? '.req-done-row' : '.req-card, .req-member, .req-done-hint', (el) =>
        (el.dataset.req || el.closest('.req-card').dataset.req + ':' + (el.dataset.rowId || 'hint')), false, kind);
    };
    if (kind !== 'sync') move();
    const undoBefore = undo.hidden;
    if (!still && hidden && !undoBefore) disappear(undo, 'translateY(-4px)', MOTION.popoverOut, false, { clip: body, under: true });
    this.drawTop(list);
    const form = $('reqNew');
    form.hidden = !R.adding;
    setPart(form, R.adding ? `<input type="text" class="req-name-input" data-role="new-name" maxlength="${REQ_NAME_MAX}" placeholder="${this.w('reqs_namePlaceholder')}" aria-label="${this.w('reqs_nameLabel')}" autocomplete="off" spellcheck="false">` +
      button('create', 'primary is-small', this.w('reqs_create')) + button('cancel-new', 'secondary is-small', this.w('reqs_cancel')) : '');
    if (R.adding) {
      setAttrs(form, { 'aria-label': t('reqs_newForm') });
      const field = form.querySelector('input');
      if (field.value !== R.adding.value) field.value = R.adding.value;
      form.querySelector('[data-role="create"]').disabled = !cleanReqName(R.adding.value);
    }
    undo.hidden = hidden;
    setPart(undo, R.undo ? `<span class="req-undo-text">${this.w('reqs_finished', R.undo)}</span>${button('undo', 'req-text-btn', this.w('reqs_undo'), t('reqs_undoLabel', R.undo), of(R.undo))}` : '');
    const term = R.q.trim().toLowerCase();
    const hit = (s) => !term || s.toLowerCase().includes(term);
    const cards = $('reqList');
    const past = $('reqDoneList');
    const groups = this.rows();
    const rows = groups.flatMap((g) => g.rows);
    // Of the finished ones a group chat still has its conversations to show, and to be found by.
    const found = () => fin.map((q) => ({ q, mine: q.auto ? this.mine(q, rows) : [] }))
      .filter(({ q, mine }) => hit(q.name) || mine.some((r) => hit(r.title) || hit(r.where)));
    let none = '';
    let there = 0; // nothing here: how many in the other list
    cards.hidden = done;
    past.hidden = $('reqPast').hidden = !done;
    if (done) {
      setPart($('reqPast'), `${button('tab', 'mc-ibtn mc-sm', wbIcon('fold'), t('reqs_tab_open'), ' data-tab="open"')}<b>${this.w('reqs_tab_done')}</b><span class="mc-n">${fin.length}</span>`);
      setAttrs(past, { 'aria-label': t('reqs_tab_done') });
      const html = found().map(({ q, mine }) => (q.auto ? this.pastHtml(q, mine) : this.doneHtml(q, list.length >= REQ_MAX))).join('');
      if (past.__html !== html) move();
      setPart(past, html);
      if (!html) none = t(fin.length ? 'reqs_pickNone' : 'reqs_doneEmpty');
    } else if (!this.drawCards(cards, open, groups, rows, hit, still, move)) {
      there = found().length;
      none = t(term ? 'reqs_pickNone' : fin.length ? 'reqs_noneOpen' : 'reqs_empty');
    }
    const empty = $('reqEmpty');
    empty.hidden = !none || Boolean(R.adding);
    setPart(empty, escHtml(none) + (there ? button('tab', 'wb-more', this.w('reqs_inDone', { n: there }), '', ' data-tab="done"') : ''));
    this.drawMenu();
    if (kind === 'tab') body.scrollTop = R.top = 0;
    swap?.();
    moved?.();
    if (!still && !hidden && undoBefore) appear(undo, 'translateY(-4px)', MOTION.undo, false);
  }

  drawTop(list) {
    const { t } = this.host;
    const { ui: R } = this;
    const top = $('reqTop');
    if (setPart(top, `<div class="mc-seg mc-seg-bar" role="group" aria-label="${this.w('reqs_tabs')}"></div>` +
      searchBar({ act: 'data-role', field: 'data-role="find" maxlength="100"', opens: 'find-open', ends: 'find-end', clears: 'clear', label: this.w('wb_search'), clear: this.w('wb_clear'), cancel: this.w('reqs_cancel') }) +
      button('new', 'mc-btn mc-primary mc-small mc-new', `${wbIcon('plus', 14)}<span>${this.w('wb_new')}</span>`, t('reqs_newForm')) +
      button('more', 'mc-ibtn', wbIcon('dots'), t('more'), ' aria-haspopup="menu" aria-expanded="false"'))) {
      top.querySelector('[data-role="find"]').value = R.q;
    }
    setPart(top.querySelector('.mc-seg'), this.tabs().map(([k, name, n]) =>
      button('tab', '', `${name} <span class="mc-n">${n}</span>`, '', ` data-tab="${k}" aria-pressed="${R.tab === k}"`)).join(''));
    top.querySelector('[data-role="clear"]').hidden = !R.q;
    top.querySelector('[data-role="new"]').disabled = list.length >= REQ_MAX;
    this.finder.fit();
  }

  tabs() {
    const lists = this.lists();
    return ['open', 'done'].map((k) => [k, this.w('reqs_tab_' + k), lists[k].length]);
  }

  // Cards are kept while they are there and made again part by part. Filtered, one has only the conversations that fit, or
  // all of them when its own name does; one that something is typed in stays. `move` is called before the first change.
  // Returns how many there are.
  drawCards(ul, all, groups, rows, hit, still, move) {
    const { ui: R } = this;
    setAttrs(ul, { 'aria-label': this.host.t('reqs_title') });
    const shown = all.map((q) => {
      const mine = this.mine(q, rows);
      const whole = hit(q.name);
      const fits = whole ? mine : mine.filter((r) => hit(r.title) || hit(r.where));
      if (!whole && !fits.length && ![R.rename?.id, R.pick?.id].includes(q.id)) return null;
      return { q, head: q.auto ? this.groupHead(q) : this.head(q), body: this.bodyHtml(q, mine, fits) };
    }).filter(Boolean);
    const drawn = (li, x) => li?.dataset.req === x.q.id && li.children[0].__html === x.head && li.children[1].__html === x.body;
    if (ul.children.length !== shown.length || !shown.every((x, i) => drawn(ul.children[i], x))) move();
    const cards = new Map([...ul.children].map((li) => [li.dataset.req, li]));
    const want = shown.map(({ q }) => {
      const had = cards.get(q.id);
      if (had) return had;
      const li = document.createElement('li');
      li.className = q.auto ? 'req-card is-group' : 'req-card';
      li.dataset.req = q.id;
      li.innerHTML = '<div class="req-card-head"></div><div class="req-card-body"></div><div class="req-card-add"></div>';
      return li;
    });
    for (const li of [...ul.children]) if (!want.includes(li)) li.remove();
    const from = want.findIndex((li, i) => ul.children[i] !== li);
    if (from >= 0) for (const li of want.slice(from)) ul.append(li);
    shown.forEach(({ q, head, body }, i) => {
      const li = want[i];
      setAttrs(li, { style: reqStyle(q.color) });
      setPart(li.children[0], head);
      setPart(li.children[1], body);
      if (q.auto) return;
      if (R.rename && R.rename.id === q.id) {
        const field = li.querySelector('[data-role="name"]');
        if (field && field.value !== R.rename.value) field.value = R.rename.value;
      }
      const box = li.children[2];
      const opening = R.pick?.id === q.id;
      const fold = !still && box.children[0] && opening !== Boolean(box.querySelector('.req-picker')) ? foldPart(box, opening, false) : null;
      this.drawAdd(box, q, groups);
      fold?.();
    });
    return shown.length;
  }

  head(q) {
    const { t } = this.host;
    // The field's markup has the name as it was, and what is typed is put in afterwards: so typing makes nothing again.
    const name = this.ui.rename?.id === q.id
      ? `<input type="text" class="req-name-input" data-role="name"${of(q)} maxlength="${REQ_NAME_MAX}" value="${escHtml(this.ui.rename.start)}" aria-label="${this.w('reqs_renameLabel', q)}" autocomplete="off" spellcheck="false">`
      : `<h3 class="req-name">${escHtml(q.name)}</h3>${this.issue(q)}<span class="wb-grow"></span>${button('finish', 'wb-more', this.w('reqs_finish'), t('reqs_finishLabel', q), of(q))}`;
    return reqSwatch(q) + name + this.dots(q, 'menu');
  }

  dots(q, popup) {
    return button('menu', 'mc-ibtn', wbIcon('dots'), this.host.t('reqs_more', q), `${of(q)} aria-haspopup="${popup}" aria-expanded="false"`);
  }

  issue(q) {
    const b = this.bench.issueOf(q);
    return b ? button('board-issue', 'wb-link', mcStatusIcon(b.status, 13) + escHtml(b.key), this.host.t('wb_openIssue', { key: b.key }), of(q)) : reqSource(q);
  }

  groupHead(q) {
    return `${reqSwatch(q)}<h3 class="req-name">${escHtml(q.name)}</h3><span class="wb-grow"></span><small class="req-from">${this.w('reqs_from')}</small>${this.dots(q, 'dialog')}`;
  }

  /** `mine`: its conversations in the office; `fits`: those that the filter lets through. */
  bodyHtml(q, mine, fits) {
    const { t, view } = this.host;
    const muted = (s) => `<p class="req-muted">${escHtml(s)}</p>`;
    // Nothing of it goes on any more, and some of it is here to tell: offered to be finished. A group chat is so by itself later: at what time.
    const c = view && view.counts.get(q.id);
    const over = c && c.total > 0 && !c.running && !c.awaiting && !c.error && (!q.auto || q.last);
    const [said, act] = q.auto ? [this.w('reqs_grpDone', { time: clockTime(q.last + GROUP_REST_MS) }), 'reqs_grpNow'] : [this.w('reqs_allDone'), 'reqs_finishNow'];
    const gone = q.auto ? 0 : Math.max(0, q.members.length - mine.length);
    return this.numbers(q) + this.membersHtml(q, fits) +
      (gone ? muted(counted(t, 'reqs_gone', gone)) : !mine.length && !q.auto ? muted(t('reqs_noMembers')) : '') +
      (over ? `<div class="req-done-hint"><span class="req-done-hint-text">${said}</span>` +
        button('finish', `${q.auto ? 'secondary' : 'primary'} is-small`, this.w(act), t('reqs_finishLabel', q), of(q) + ' data-where="hint"') + '</div>' : '');
  }

  /** These conversations of it, each with its state and what can be done with it. */
  membersHtml(q, rows) {
    const { t } = this.host;
    const member = (r) => ` data-member="${escHtml(r.id)}"`;
    const acts = (r) => `<span class="req-acts">${button('open', 'wb-more wb-out', wbIcon('out', 14), t('reqs_openLabel', { title: truncateText(r.title, 40) }), `${member(r)} title="${this.w('openInCindy')}"`)}` +
      `${q.auto ? '' : button('out', 'wb-more', this.w('reqs_remove'), t('reqs_removeLabel', { title: truncateText(r.title, 40), name: q.name }), of(q) + member(r))}</span>`;
    const members = rows.map((r) => `<li class="req-member" data-row-id="${escHtml(r.id)}">${button('desk', 'wb-chat', `<span class="req-dot ${escHtml(r.status)}" aria-hidden="true"></span>` +
      `<span class="wb-name"><span class="req-member-title">${escHtml(r.title)}</span><small class="req-member-where">${escHtml(r.where)}</small></span>` +
      `<small class="req-state">${this.w('reqs_is_' + (r.status === 'quiet' ? 'idle' : r.status))}</small>`, '', `${member(r)} title="${this.w('reqs_desk')}"`)}${acts(r)}</li>`).join('');
    return members && `<ul class="req-members">${members}</ul>`;
  }

  /** The numbers the issue behind it has elsewhere. */
  numbers(q) {
    const refs = this.bench.issueOf(q)?.references;
    if (!refs?.length) return '';
    return `<p class="req-refs">${refs.map((r) => `<span>${escHtml([r.source, r.key || r.id, r.key && r.id && r.id !== r.key ? 'ID ' + r.id : ''].filter(Boolean).join(' · '))}</span>`).join('')}</p>`;
  }

  /**
   * A finished group chat's row; pressed, it shows its conversations. 「恢复」 where only that it was put away by hand keeps it here.
   * Its times are the office's: in the demo those of the demo's clock, which the owner's own do not follow.
   */
  pastHtml(q, mine) {
    const { t, lang } = this.host;
    const parts = [t('reqs_doneAt', { when: doneWhen(q.doneAt, Date.now(), t, lang) }), t('reqs_from'), counted(t, 'reqs_doneN', mine.length)];
    const on = this.ui.shown.has(q.id);
    return `<li class="req-done-row is-group"${of(q)} style="${reqStyle(q.color)}">${reqSwatch(q)}` +
      button('show', 'req-done-text', `${this.doneName(q)}<span class="req-muted">${escHtml(parts.join(' · '))}${wbIcon('down', 12)}</span>`, '', `${of(q)} aria-expanded="${on}"`) +
      (q.byHand ? button('reopen', 'req-text-btn', this.w('reqs_reopen'), t('reqs_reopenLabel', q), of(q)) : '') + (on ? this.membersHtml(q, mine) : '') + '</li>';
  }

  doneName(q) { return `<span class="req-name">${escHtml(q.name)}<span class="req-done-tick" aria-hidden="true"> ✓</span></span>`; }

  /** A finished one's row. `full`: there is no room among those in progress for 「恢复」. */
  doneHtml(q, full) {
    const { t, lang } = this.host;
    const parts = [t('reqs_doneAt', { when: doneWhen(q.doneAt, realNow(), t, lang) })];
    if (q.createdAt > 0 && q.doneAt >= q.createdAt) {
      const days = Math.floor((q.doneAt - q.createdAt) / 86400000);
      parts.push(days < 1 ? t('reqs_doneTookLess') : counted(t, 'reqs_doneTook', days));
    }
    parts.push(q.members.length ? counted(t, 'reqs_doneN', q.members.length) : t('reqs_doneNone'));
    const again = full ? t('reqs_reopenFull', { n: REQ_MAX }) : t('reqs_reopenLabel', q);
    return `<li class="req-done-row"${of(q)} style="${reqStyle(q.color)}">${reqSwatch(q)}` +
      `<span class="req-done-text">${this.doneName(q)}${this.issue(q)}${this.numbers(q)}<span class="req-muted">${escHtml(parts.join(' · '))}</span></span>` +
      `${button('reopen', 'req-text-btn', this.w('reqs_reopen'), again, of(q) + (full ? ` disabled title="${escHtml(again)}"` : ''))}${this.deleteHtml(q, 'req-text-btn')}</li>`;
  }

  deleteHtml(q, cls) {
    const asked = this.ui.confirm === q.id;
    return button('delete', `${cls} is-danger${asked ? ' is-asked' : ''}`, this.w(asked ? 'reqs_confirm' : 'reqs_delete'),
      this.host.t(asked ? 'reqs_confirmLabel' : 'reqs_deleteLabel', q), of(q) + (q.doneAt ? '' : ' role="menuitem"'));
  }

  // ── The menus: a card's ⋯, a group chat's and the page's. ──

  /** What the open menu lists now; '' when what it is of is gone. */
  menuHtml(key) {
    const { host, ui: R } = this;
    const { t, view } = host;
    const note = (s) => `<p class="wb-note">${escHtml(s)}</p>`;
    if (key === 'more') {
      // Why there is no group chat in either list.
      const why = view?.groups.length || view?.past.length ? '' : host.groups.state === 'unavailable' ? 'reqs_grpUnavailable' : this.allIn() ? 'reqs_grpAllIn' : 'reqs_grpNone';
      return this.tabs().map(([k, name, m]) => button('tab', 'wb-qr', `<span class="wb-name">${name}</span><small>${m}</small>`, '', ` data-tab="${k}" role="menuitemradio" aria-checked="${R.tab === k}"`)).join('') +
        `<hr>${note(t(R.tab === 'done' ? 'reqs_hintDone' : 'reqs_hint'))}${why ? note(t(why)) : ''}${note(counted(t, host.demo ? 'reqs_whoDemo' : 'reqs_who', openReqs(host.reqs).length))}`;
    }
    const group = (view?.groups || []).find((q) => q.id === key);
    if (group) {
      const names = joinNames((view.members.get(key) || []).map((id) => host.model.entities.get(id)).filter((e) => e && e.kind === 'companion').map((e) => e.name), host.lang);
      // While somebody works on it, it would be back at once.
      const finish = view.counts.get(key).running ? '' : button('finish', 'wb-qr', this.w('reqs_finish'), t('reqs_finishLabel', group), of(group));
      return this.onlyHtml(group, finish) + (names ? note(group.colleagues > 0 ? counted(t, 'reqs_grpMeta', group.colleagues, { names }) : names) : '') + note(t('reqs_grpHint'));
    }
    const q = openReqs(host.reqs).find((x) => x.id === key);
    if (!q) return '';
    const color = (c) => button('pick-color', '', reqSwatch(q), t('reqs_color_' + c), `${of(q)} data-color="${c}" style="${reqStyle(c)}" role="menuitemradio" aria-checked="${c === q.color}"`);
    return this.onlyHtml(q) + button('rename', 'wb-qr', this.w('reqs_rename'), '', of(q) + ' role="menuitem"') +
      `<div class="wb-colors" role="group" aria-label="${this.w('reqs_colors')}">${REQ_COLORS.map(color).join('')}</div><hr>${this.deleteHtml(q, 'wb-qr')}`;
  }

  /** The first part of its menu: 「只看它」 in the office, or everybody again, unless it has nobody there now; and `more`. */
  onlyHtml(q, more = '') {
    const { view, only } = this.host;
    const on = only?.kind === 'req' && only.id === q.id;
    const html = (view?.members.get(q.id)?.length ? button('only', 'wb-qr', this.w(on ? 'only_all' : 'only_req'), '', of(q) + (q.auto ? '' : ' role="menuitem"')) : '') + more;
    return html && html + '<hr>';
  }

  /** Whether every conversation of a buddy in a group chat is in a requirement. */
  allIn() {
    const { model, view } = this.host;
    const lanes = model ? [...model.entities.values()].flatMap((e) => (e.sideChats || []).filter((c) => c && c.group)) : [];
    return lanes.length > 0 && lanes.every((c) => view.byEntity.has(c.id));
  }

  openMenu(key) {
    const { bench, host } = this;
    const { t } = host;
    const q = key === 'more' ? null : reqById(host.view, key);
    bench.menu.show({
      key: 'req:' + key, html: this.menuHtml(key), right: true, role: q && q.auto ? 'dialog' : 'menu',
      label: q ? t('reqs_more', { name: q.name }) : t('more'),
      from: () => (q ? this.el(key, 'menu') : $('reqTop').querySelector('[data-role="more"]')),
      pick: (b) => this.act(b),
    });
  }

  drawMenu() {
    const { menu } = this.bench;
    if (!menu.key.startsWith('req:')) return;
    const html = this.menuHtml(menu.key.slice(4));
    if (html) menu.draw(html);
    else menu.close(false);
  }

  // ── A card's last part: 「添加会话」, or the picker. ──

  drawAdd(box, q, groups) {
    const P = this.ui.pick?.id === q.id ? this.ui.pick : null;
    if (!P) {
      setPart(box, button('add', 'wb-add', wbIcon('plus', 12, 1.8) + this.w('reqs_add'), this.host.t('reqs_addLabel', q), of(q)));
      return;
    }
    this.pickSync(P, groups.flatMap((g) => g.rows));
    if (setPart(box, `<div class="req-picker" role="group" aria-label="${this.w('reqs_pickLabel', q)}">` +
      `<input type="search" class="req-picker-search" data-role="search"${of(q)} maxlength="100" placeholder="${this.w('reqs_search')}" aria-label="${this.w('reqs_searchLabel')}" autocomplete="off" spellcheck="false">` +
      `<div class="req-picker-rows"></div><div class="req-picker-foot">${button('pick-cancel', 'secondary is-small', this.w('reqs_cancel'), '', of(q))}${button('pick-done', 'primary is-small', this.w('reqs_done'), '', of(q))}</div></div>`)) {
      box.querySelector('[data-role="search"]').value = P.q;
    }
    setPart(box.querySelector('.req-picker-rows'), this.pickHtml(q, groups, P));
  }

  /**
   * A row that is new, or was put in or taken out somewhere else meanwhile, is ticked as it is; the others stay as they were
   * left. `P.known`: row id → whether it was in the requirement then.
   */
  pickSync(P, rows) {
    for (const r of rows) {
      const isIn = Boolean(r.req && r.req.id === P.id);
      if (P.known.get(r.id) === isIn) continue;
      P.known.set(r.id, isIn);
      if (isIn) P.ticked.add(r.id);
      else P.ticked.delete(r.id);
    }
  }

  pickHtml(q, groups, P) {
    if (!groups.length) return `<p class="req-muted">${this.w('reqs_pickEmpty')}</p>`;
    const term = P.q.trim().toLowerCase();
    const shown = groups.map((g) => ({ ...g, rows: term ? g.rows.filter((r) => r.title.toLowerCase().includes(term)) : g.rows })).filter((g) => g.rows.length);
    if (!shown.length) return `<p class="req-muted">${this.w('reqs_pickNone')}</p>`;
    return shown.map((g) => `<div class="req-pick-group" role="group" aria-label="${escHtml(g.label)}"><div class="req-pick-where" aria-hidden="true">${escHtml(g.label)}</div>` +
      g.rows.map((r) => {
        const other = r.req && r.req.id !== q.id ? r.req : null;
        return `<label class="req-pick-row"><input type="checkbox" data-role="tick"${of(q)} data-member="${escHtml(r.id)}"${P.ticked.has(r.id) ? ' checked' : ''}><span class="req-pick-title">${escHtml(r.title)}</span>` +
          (other ? `<span class="req-pick-other" style="${reqStyle(other.color)}"><span class="req-swatch" aria-hidden="true"></span><span class="sr-only">${this.w('reqs_inOther', other)}</span><span aria-hidden="true">${escHtml(other.name)}</span></span>` : '') +
          '</label>';
      }).join('') + '</div>').join('');
  }

  // ── What a press does. ──

  /** `true` keeps the menu that `b` was picked in open. */
  act(b) {
    const { ui: R, host, bench } = this;
    if (b.disabled) return;
    const { t } = host;
    const { role, req: id, member, color, tab } = b.dataset;
    // A name being typed is kept once something else is done here, not when the focus leaves it: that would make the card's
    // first line again, and the click that took the focus away would be lost. The control pressed is found again.
    if (R.rename) {
      this.renamed(false);
      if (!b.isConnected) {
        const again = this.el(id, role, { member, color });
        if (!again) return;
        again.focus();
      }
    }
    if (role !== 'delete') this.unask();
    if (role === 'tab') {
      if (R.tab === tab) return;
      Object.assign(R, { tab, adding: null, rename: null, pick: null });
      this.draw('tab');
      // The tab keeps the focus, or in a narrow head what there is of it.
      [$('reqTop').querySelector(`[data-tab="${tab}"]`), ...$('reqPast').children, $('reqTop').querySelector('[data-role="more"]')].find(inSight)?.focus({ preventScroll: true });
      return;
    }
    if (role === 'more') return this.openMenu('more');
    if (role === 'clear') return this.find('');
    if (role === 'find-open') return this.finder.out ? this.endFind() : this.find();
    if (role === 'find-end') return this.endFind();
    if (role === 'new') return this.adding();
    if (role === 'create') return this.create();
    if (role === 'cancel-new') return this.cancelNew();
    if (role === 'desk') return bench.toDesk(member);
    if (role === 'open') return bench.openInCindy(member);
    if (role === 'only') {
      bench.toOffice();
      host.lookAt(host.only?.id === id ? null : { kind: 'req', id });
      return void this.focus(id, ['menu']);
    }
    if (role === 'menu') return this.openMenu(id);
    if (role === 'show') {
      if (!R.shown.delete(id)) R.shown.add(id);
      return this.draw('show');
    }
    const q = reqById(host.view, id) || host.reqs.find((x) => x.id === id);
    if (!q) return;
    if (role === 'board-issue') return bench.openIssueOf(q);
    if (role === 'finish') {
      const order = openReqs(host.reqs).map((x) => x.id);
      R.pick = R.pick && R.pick.id === id ? null : R.pick;
      const undo = { id, name: q.name, before: order[order.indexOf(id) + 1] || null };
      // The last word in a group chat may bear the time of another computer, which is ahead.
      const now = q.auto ? Math.max(Date.now(), q.last) : realNow();
      // 「撤销」 comes in the same drawing in which the card goes.
      if (!host.change({ kind: 'finish', id, now }, () => { R.undo = undo; })) return;
      clearTimeout(this.undoTimer);
      this.undoTimer = setTimeout(() => {
        if (R.undo !== undo) return;
        R.undo = null;
        this.draw('expire');
      }, UNDO_MS);
      $('reqUndo').querySelector('[data-role="undo"]')?.focus();
      this.note(t('reqs_saidFinished', { name: q.name }));
    } else if (role === 'undo' || role === 'reopen') {
      const before = role === 'undo' && R.undo && R.undo.id === id ? R.undo.before : null;
      const fin = this.lists().done.map((x) => x.id);
      const next = fin[fin.indexOf(id) + 1] || fin[fin.indexOf(id) - 1] || null;
      if (!host.change({ kind: 'reopen', id, before }, () => { R.undo = null; })) return;
      clearTimeout(this.undoTimer);
      if (role === 'undo') this.focus(id, ['finish', 'menu']);
      else if (!next || !this.focus(next, ['reopen', 'delete', 'show'])) $('reqTop').querySelector('[data-tab="done"]')?.focus();
      this.note(t('reqs_saidReopened', { name: q.name }));
    } else if (role === 'pick-color') {
      bench.menu.close();
      host.change({ kind: 'color', id, color });
    } else if (role === 'rename') {
      R.rename = { id, start: q.name, value: q.name };
      this.draw();
      const field = this.el(id, 'name');
      field?.focus();
      field?.select();
    } else if (role === 'delete') {
      clearTimeout(this.confirmTimer);
      if (R.confirm !== id) {
        R.confirm = id;
        this.confirmTimer = setTimeout(() => this.unask(), CONFIRM_MS);
        this.draw();
        return true;
      }
      const order = (q.doneAt ? this.lists().done : openReqs(host.reqs)).map((x) => x.id);
      const at = order.indexOf(id);
      const next = order[at + 1] || order[at - 1] || null;
      R.confirm = null;
      bench.menu.close(false);
      host.change({ kind: 'remove', id });
      if (!next || !this.focus(next, q.doneAt ? ['reopen', 'delete', 'show'] : ['menu'])) $('reqTop').querySelector('[data-role="new"]').focus();
      this.note(t('reqs_saidDeleted', { name: q.name }));
    } else if (role === 'out') {
      const rows = this.flat().filter((r) => r.req && r.req.id === id);
      const at = rows.findIndex((r) => r.id === member);
      const next = (rows[at + 1] || rows[at - 1] || {}).id;
      const title = at >= 0 ? rows[at].title : '';
      if (host.change({ kind: 'assign', entityId: member, id: null })) this.note(t('reqs_saidRemoved', { title: truncateText(title, 40), name: q.name }));
      if (!next || !this.focus(id, ['out'], { member: next })) this.focus(id, ['add']);
    } else if (role === 'add') {
      R.pick = { id, q: '', ticked: new Set(), known: new Map() };
      this.draw();
      this.el(id, 'search')?.focus();
      host.reread(); // or 「确定」 would undo what another page changed meanwhile
    } else if (role === 'pick-cancel') {
      R.pick = null;
      this.draw();
      this.focus(id, ['add']);
    } else if (role === 'pick-done') {
      const P = R.pick;
      if (!P || P.id !== id) return;
      const rows = this.flat();
      this.pickSync(P, rows);
      R.pick = null;
      host.change({ kind: 'members', id, want: rows.filter((r) => P.ticked.has(r.id)).map((r) => r.id), listed: rows.map((r) => r.id) });
      this.draw();
      this.focus(id, ['add']);
      this.note(counted(t, 'reqs_saidMembers', this.flat().filter((r) => r.req && r.req.id === id).length, { name: q.name }));
    }
  }

  typed(el) {
    const { ui: R } = this;
    const role = el.dataset ? el.dataset.role : '';
    if (role === 'find') {
      const body = $('reqBody');
      const had = R.q.trim();
      if (!had) R.top = body.scrollTop;
      R.q = el.value;
      this.draw();
      this.finder.typed();
      // What was found is seen from its first card; without words the page is where it was.
      if (R.q.trim() !== had) body.scrollTop = R.q.trim() ? 0 : R.top;
    } else if (role === 'new-name' && R.adding) {
      R.adding.value = el.value;
      $('reqNew').querySelector('[data-role="create"]').disabled = !cleanReqName(el.value);
    } else if (role === 'name' && R.rename && el.dataset.req === R.rename.id) {
      R.rename.value = el.value;
    } else if (role === 'search' && R.pick && el.dataset.req === R.pick.id) {
      R.pick.q = el.value;
      this.draw();
    }
  }

  /** The search opens, with `value` in it. */
  find(value = null) {
    const { field } = this.finder;
    if (value !== null) {
      field.value = value;
      this.typed(field);
    }
    this.finder.open();
  }

  /** What was searched for is over, for a card that has to be in sight. The next drawing shows it. */
  unfilter() {
    const { field } = this.finder;
    this.ui.q = '';
    if (field) field.value = '';
    this.finder.leave();
  }

  /** The search ends, its words with it. */
  endFind() {
    const { field } = this.finder;
    if (field.value) {
      field.value = '';
      this.typed(field);
    }
    this.finder.close();
  }

  /** Its keys once more, from its field in the box: they close it again. */
  toggleFind() {
    if (this.finder.out && document.activeElement === this.finder.field) this.endFind();
    else this.find();
  }

  adding() {
    this.ui.tab = 'open';
    this.ui.adding ||= { value: '' };
    this.draw();
    $('reqBody').scrollTop = 0;
    $('reqNew').querySelector('input')?.focus();
  }

  cancelNew() {
    this.ui.adding = null;
    this.draw();
    $('reqTop').querySelector('[data-role="new"]').focus();
  }

  create() {
    const { ui: R, host } = this;
    if (!R.adding) return;
    const name = cleanReqName(R.adding.value);
    if (!name) return $('reqNew').querySelector('input').focus();
    const id = host.newId();
    R.adding = null;
    this.unfilter();
    if (host.change({ kind: 'add', id, name, now: realNow() })) {
      this.draw();
      this.focus(id, ['add']);
      this.note(host.t('reqs_saidNew', { name }));
    } else this.cancelNew();
  }

  /** Keeps the name typed; empty, the old one stays. */
  renamed(byKey) {
    const { ui: R, host } = this;
    const rn = R.rename;
    if (!rn) return;
    R.rename = null;
    const changed = host.change({ kind: 'rename', id: rn.id, name: rn.value });
    this.draw();
    if (byKey) this.focus(rn.id, ['menu']);
    if (changed) this.note(host.t('reqs_saidRenamed', { name: cleanReqName(rn.value) }));
  }

  unask() {
    clearTimeout(this.confirmTimer);
    if (!this.ui.confirm) return;
    this.ui.confirm = null;
    this.draw();
  }

  /** Esc: takes back one thing that is open. False when nothing was. */
  back() {
    const { ui: R } = this;
    if (R.rename) {
      const { id } = R.rename;
      R.rename = null;
      this.draw();
      this.focus(id, ['menu']);
    } else if (R.adding) this.cancelNew();
    else if (R.pick) {
      const { id } = R.pick;
      const field = this.el(id, 'search');
      if (R.pick.q && document.activeElement === field) {
        field.value = '';
        this.typed(field);
        return true;
      }
      R.pick = null;
      this.draw();
      this.focus(id, ['add']);
    } else if (R.confirm) this.unask();
    else if (this.finder.out || R.q || document.activeElement === this.finder.field) this.endFind();
    else return false;
    return true;
  }

  /** The page comes on show, at the card of `id` or for `act` ('new', 'find'). True when it took the focus. */
  open({ id = '', act = '' } = {}) {
    if (id) {
      this.ui.tab = 'open';
      this.unfilter();
    }
    this.draw();
    if (act === 'new') this.adding();
    else if (act === 'find') this.find();
    else if (id) return this.seek(id);
    return Boolean(act);
  }

  seek(id) {
    const card = [...$('reqList').children].find((li) => li.dataset.req === id);
    if (!card) return false;
    card.tabIndex = -1;
    card.classList.add('is-sought');
    card.scrollIntoView({ block: 'nearest' });
    card.focus({ preventScroll: true });
    clearTimeout(this.soughtTimer);
    this.soughtTimer = setTimeout(() => card.classList.remove('is-sought'), SOUGHT_MS);
    return true;
  }

  /** The window folds or closes: what is half done (a new one's name, conversations being picked) is there again the next time, unless `all` goes. */
  rest(all = false) {
    const { ui: R } = this;
    if (!all) this.renamed(false);
    this.unask();
    this.light(null);
    for (const timer of [this.undoTimer, this.noteTimer]) clearTimeout(timer);
    R.undo = null;
    $('reqNote').textContent = '';
    if (!all && (R.adding?.value.trim() || R.pick)) return;
    this.ui = fresh();
    for (const x of ['reqTop', 'reqNew', 'reqUndo', 'reqPast', 'reqList', 'reqDoneList']) {
      $(x).textContent = '';
      $(x).__html = null;
    }
    for (const x of ['reqNew', 'reqUndo']) $(x).hidden = true;
  }

  /** A control of a card, by its data-…, or null. */
  el(id, role, { member = null, color = null } = {}) {
    return [...$('reqDialog').querySelectorAll('[data-role]')].find((el) => el.dataset.req === id && el.dataset.role === role && (!member || el.dataset.member === member) && (!color || el.dataset.color === color)) || null;
  }

  /** The focus on the first of these controls of a card that is there; whether one was. */
  focus(id, roles, opts = {}) {
    const el = roles.map((r) => this.el(id, r, opts)).find((x) => x && !x.disabled);
    el?.focus();
    return Boolean(el);
  }

  /** A short line at the foot of the page. */
  note(s) {
    const el = $('reqNote');
    clearTimeout(this.noteTimer);
    statusText(el, s, this.host.reduced);
    this.noteTimer = setTimeout(() => { statusText(el, '', this.host.reduced); }, 4000);
  }
}
