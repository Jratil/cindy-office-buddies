// The requirements' page of the workbench, in three parts that fold: what waits for the owner to accept it, what is in progress, and what is done.
// In each the owner's come first, then what goes on in the group chats, which the office finds by itself (requirements.js requirementView): every
// conversation there is accepted, finished and taken up again by itself, and stands in a card with the others of its thread that are in the same
// part. What is changed goes through the office: the list by host.change, what is to be done and whom it is handed to by the logic page
// (host.write, host.send).
import { formatAgo, formatDuration, truncateText } from '../shared/util.js';
import { REQ_MAX, REQ_COLORS, cleanReqName, reqAssignable, reqMemberKey, openReqs, doneReqs, pieceOf } from '../requirements/requirements.js';
import { REQ_SAY_MAX, cleanReqText } from '../requirements/message.js';
import { BarSearch, mcStatusIcon, searchBar } from '../multica/page.js';
import { MOTION, appear, disappear, expandIn, statusText, rowMotion, foldPart, reshape } from '../ui/motion.js';
import { askedHtml, fewLines, fromGroup } from '../ui/askedwords.js';
import { escHtml, setPart, setAttrs, setHidden, pillClass, reqStyle, reqSwatch, reqSource, counted, joinNames, clockTime, doneWhen, wbIcon } from './parts.js';
import { WhoMenu, faceHtml, formHtml, groupNameOf, sayHtml, sendError, toKey, toOf, toWords, whoHtml } from './reqform.js';

const CONFIRM_MS = 4000; // a delete asked for stays 「确认删除」 this long
const UNDO_MS = 8000; // 「撤销」 after a requirement was accepted
const SOUGHT_MS = 1600; // the card the window was opened at stands out this long
const DONE_SHOWN = 5; // done ones, and of a group chat's, until the rest is asked for
const SENT_SHOWN = 3; // whom one was handed to, on its card
const PARTS = { review: 'reqReviewPart', open: 'reqOpenPart', done: 'reqDonePart' };

const $ = (id) => document.getElementById(id);
/** `inner` and `attrs` are markup, `label` is text. */
const button = (role, cls, inner, label = '', attrs = '') =>
  `<button type="button" class="${cls}" data-role="${role}"${attrs}${label && ` aria-label="${escHtml(label)}"`}>${inner}</button>`;
const of = (q) => ` data-req="${escHtml(q.id)}"`;
const fresh = () => ({
  adding: null, // the form of a new one: { name, text, to }
  edit: null, // of one there is: { id, name, text, was: { name, text }, error }
  send: null, // the words one is handed out with: { id, say, to, again, must (say something, and to nobody else), busy, error }
  pick: null, // the conversations being put in one: { id, q, ticked, known }
  undo: null, // what was accepted last: { ids, name, was, said }
  confirm: null, // whose 「删除」 was pressed once
  shown: new Set(), // done ones that are opened, or a group chat's card of done ones with all of them
  inside: new Set(), // conversations that are: '<requirement>:<row>', or the id of a group chat's piece
  whole: new Set(), // what is shown in full: the report of a requirement, by its id, or a conversation's words, '<role>:<row>'
  unfolded: new Set(), // parts that are folded, but not this time
  all: false, // every done one is listed
  q: '', top: 0, // the search, and how far the page was scrolled before there were words in it
});

export class RequirementsPage {
  constructor(bench) {
    // `lit`: as in handle.js, the card pointed at. `drafts`: what was typed in a form that Esc closed, 'new' or by requirement. `written`: a text
    // on its way to the logic page; `texted`: when one was changed from here, for whoever got the earlier one. `drawn`: there is something to clear.
    // `turned`: the cards that a conversation opens or closes in with the next drawing, each with the one that opens ('' for none); `paced`: those
    // whose height changes in it.
    Object.assign(this, { bench, host: bench.host, ui: fresh(), lit: null, drafts: new Map(), written: new Map(), texted: new Map(), turned: new Map(), paced: new Set(), drawn: false });
    this.who = new WhoMenu(this);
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
      const { role } = ev.target.dataset || {};
      const send = ev.metaKey || ev.ctrlKey;
      if (role === 'search') ev.preventDefault();
      else if (['form-name', 'form-text', 'say'].includes(role) && (send || role === 'form-name')) {
        ev.preventDefault();
        this.enter(ev.target, send);
      }
    });
    // Beside the office a card pointed at or focused lights its desks.
    body.addEventListener('pointerover', (ev) => this.light(ev.target));
    body.addEventListener('pointerleave', () => this.light(null));
    body.addEventListener('focusin', (ev) => this.light(ev.target));
    body.addEventListener('focusout', (ev) => {
      if (!body.contains(ev.relatedTarget)) this.light(null);
    });
    body.addEventListener('scroll', () => (this.who.isOpen ? this.who.follow(body) : this.bench.menu.close(false)), { passive: true });
  }

  w(key, params) { return escHtml(this.host.t(key, params)); }

  light(el) {
    const card = this.bench.size === 'dock' && el && el.closest ? el.closest('.req-card') : null;
    const id = card ? card.dataset.req : '';
    if (id === (this.lit?.card || '')) return;
    const q = id && this.find(id);
    this.lit = q ? { card: id, req: q.chat || id, ...(q.pieces ? { ids: this.atThese(q) } : {}) } : null;
    this.host.paint();
  }

  /** Who is at what a group chat's card has: the conversations, and the buddies who are in them or sent them out. */
  atThese(q) {
    const ids = q.pieces.flatMap((p) => {
      const { who, chat } = p.entity ? this.bench.whose(p.entity) : {};
      return !who ? [] : chat ? [who.id] : [who.id, who.sentBy];
    });
    return [...new Set(ids.filter(Boolean))];
  }

  // ── What there is ──

  /**
   * What the office has that can go in a requirement, by area: [{ label, rows: [{ id, title, where, by (who sent it, in words), status, at (its last
   * sign of life), here (something can be handed to it), req (the one it is in, or null) }] }].
   */
  rows() {
    const { model, view, t } = this.host;
    if (!model) return [];
    const inReq = (id) => (view && view.byEntity.get(id)) || null;
    const groups = [];
    for (const team of model.teams) {
      const where = { standalone: t('team_standalone'), orca: t('team_orca') }[team.kind] || team.title;
      const label = team.kind === 'remote' ? t('team_remote', { name: team.title }) : where;
      const rows = [];
      for (const id of team.members) {
        const e = model.entities.get(id);
        if (reqAssignable(e)) {
          rows.push({ id: e.id, title: e.title || t('untitled'), where, by: e.delegatedBy ? t('via', { name: e.delegatedBy }) : '', status: pillClass(e), at: e.lastActivityAt || 0, here: !e.device || e.device.isSelf !== false, req: inReq(e.id) });
        } else if (e && e.kind === 'companion') {
          for (const c of e.sideChats || []) rows.push({ id: c.id, title: c.title || t('untitled'), where: e.name, by: '', status: pillClass(c), at: c.lastActivityAt || 0, here: false, req: inReq(c.id) });
        }
      }
      if (rows.length) groups.push({ label, rows });
    }
    return groups;
  }

  flat() { return this.rows().flatMap((g) => g.rows); }

  /** The conversations and tasks one can be handed to: those on this computer, but not a buddy's own chats. */
  chats() { return this.rows().map((g) => ({ ...g, rows: g.rows.filter((r) => r.here) })).filter((g) => g.rows.length); }

  /** Its own of these rows. A done one's are by now perhaps another's as well. */
  mine(q, rows) {
    if (q.pieces) return q.pieces.map((p) => this.rowOf(p, rows)).filter(Boolean);
    return rows.filter((r) => (q.doneAt ? q.members.includes(reqMemberKey(r.id)) : r.req && r.req.id === q.id));
  }

  /** The row of a group chat's piece, with the `piece`: its conversation as the office has it, or by what was noted of it once it left. */
  rowOf(p, rows) {
    const { t, info } = this.host;
    const known = info.pieces?.get(p.noteId || p.id);
    const here = rows.find((r) => r.id === (p.entity || known?.entity));
    if (here || !known) return here ? { ...here, piece: p } : null;
    return { id: known.entity, title: known.title, where: known.where || '', by: known.by ? t('via', { name: known.by }) : '', status: 'quiet', at: 0, here: false, req: null, gone: true, piece: p };
  }

  /**
   * What each part has: the owner's, then a card for each group chat that something is in, { …the group, id, chat (that of the group itself), pieces };
   * of the done ones the last first.
   */
  lists() {
    const { reqs, view, info } = this.host;
    const mine = openReqs(reqs);
    const waits = (q) => view?.state.get(q.id) === 'review';
    const groups = [...(view?.groups || []), ...(view?.past || [])];
    // A room is still the destination. The thread determines which rows
    // share a card and an acceptance button, independent of the lane titles.
    const buckets = [];
    for (const g of groups) {
      const threads = new Map();
      for (const p of view.pieces.get(g.id)) {
        if (!p.entity && !info.pieces?.has(p.noteId || p.id)) continue;
        const thread = p.thread || '';
        if (!threads.has(thread)) threads.set(thread, { g, thread, topic: '', rows: [] });
        const bucket = threads.get(thread);
        bucket.rows.push(p);
        if (p.topic && p.topic !== g.name && (!bucket.topic || p.topic.length < bucket.topic.length ||
            (p.topic.length === bucket.topic.length && p.topic < bucket.topic))) bucket.topic = p.topic;
      }
      const names = new Map();
      for (const bucket of threads.values()) {
        if (bucket.thread) names.set(bucket.topic, (names.get(bucket.topic) || 0) + 1);
      }
      for (const bucket of threads.values()) {
        if (bucket.thread && (!bucket.topic || names.get(bucket.topic) > 1)) {
          const first = bucket.rows[0];
          const title = this.host.model?.entities.get(first.entity)?.title || info.pieces?.get(first.noteId || first.id)?.title;
          if (title && title !== bucket.topic) bucket.topic = truncateText(title, 48);
        }
        buckets.push(bucket);
      }
    }
    const cards = (part) => buckets.flatMap(({ g, thread, topic, rows }) => {
      const pieces = rows.filter(p => p.state === part);
      if (!pieces.length) return [];
      if (part === 'done') pieces.sort((a, b) => b.doneAt - a.doneAt);
      const scope = thread ? g.id + ':' + thread : g.id;
      const name = thread && topic ? g.name + ' · ' + topic : g.name;
      return [{ ...g, name, room: g.name, topic, id: scope + ':' + part, chat: g.id, thread, pieces, doneAt: part === 'done' ? pieces[0].doneAt : 0 }];
    });
    return {
      review: [...mine.filter(waits), ...cards('review')],
      open: [...mine.filter((q) => !waits(q)), ...cards('open')],
      done: [...doneReqs(reqs), ...cards('done')].sort((a, b) => b.doneAt - a.doneAt),
    };
  }

  /** The part one is in: 'review', 'open' or 'done'; '' when it is gone. */
  partOf(id, lists = this.lists()) { return Object.keys(PARTS).find((k) => lists[k].some((q) => q.id === id || q.pieces?.some((p) => p.id === id))) || ''; }

  /** A requirement, a card of a group chat (by the id of that its first), or a piece of the work there. */
  find(id) { return pieceOf(id) ? this.piece(id) : Object.values(this.lists()).flat().find((q) => q.id === id || q.chat === id) || null; }

  /** A piece of a group chat's work, like a requirement called what its conversation is called: { id, auto, name, row, state, at, group }; or null. */
  piece(id) {
    const { view } = this.host;
    const { card } = pieceOf(id);
    const p = view?.pieces.get(card)?.find((x) => x.id === id);
    const row = p && this.rowOf(p, this.flat());
    if (!row) return null;
    const { key, name } = [...view.groups, ...view.past].find((g) => g.id === card);
    return { id, auto: true, name: truncateText(row.title, 40), row, state: p.state, at: p.at, group: { key, name } };
  }

  /** What there is to it besides: { text, sends, report }. */
  info(q) {
    const { text = '', textAt = 0, sends = [], report = null } = this.host.info.items.get(q.id) || {};
    return { text: this.written.get(q.id) ?? text, textAt, sends, report };
  }

  /**
   * Whom it was handed to, the last first and everybody once: { shown, told }. One in a conversation that is on the card itself is told of there
   * (`told`: its id → the hand-out). What was not sent goes with the next that was.
   */
  handouts(q, rows) {
    const shown = [], told = new Map(), seen = new Set();
    let sent = false;
    for (const h of [...this.info(q).sends].reverse()) {
      const key = toKey(toOf(h)) || `${h.kind}:${h.at}`;
      if (seen.has(key) || (h.error && sent)) continue;
      seen.add(key);
      sent ||= !h.error;
      if (!h.error && h.entity && rows.some((r) => r.id === h.entity)) told.set(h.entity, h);
      else shown.push(h);
    }
    return { shown: shown.slice(0, SENT_SHOWN), told };
  }

  // ── Drawing ──

  folded(part) { return this.host.fold.includes(part) && !this.ui.unfolded.has(part); }

  /** `kind`: the change to the requirements that it follows, or 'sync' for a new snapshot of the office. */
  draw(kind) {
    const { bench, host, ui: R } = this;
    if (!bench.size || bench.page !== 'reqs') return;
    const { t } = host;
    this.drawn = true;
    const lists = this.lists();
    this.forget(lists);
    const body = $('reqBody');
    const undo = $('reqUndo');
    const still = host.reduced;
    // With the form of a new one gone, the cards below come up.
    if (!R.adding && !$('reqNew').hidden) kind ||= 'list';
    // Where the rows are is measured only when they will move: most snapshots move none.
    let moved = null;
    const move = () => {
      if (moved || !kind || still) return;
      moved = rowMotion(body, '.req-sec-head, .req-card, .req-done-row, .req-member', (el) =>
        (el.dataset.rowId ? `${el.closest('[data-req]').dataset.req}:${el.dataset.rowId}` : el.matches('.req-card') ? el.dataset.req : el.dataset.req ? 'done:' + el.dataset.req : 'part:' + el.parentNode.id), false, kind, this.paced);
    };
    if (kind !== 'sync') move();
    const hidden = !R.undo;
    const undoBefore = undo.hidden;
    if (!still && hidden && !undoBefore) disappear(undo, 'translateY(-4px)', MOTION.popoverOut, false, { clip: body, under: true });
    this.drawTop();
    this.drawNew();
    setHidden(undo, hidden);
    setPart(undo, R.undo ? `<span class="req-undo-text">${escHtml(R.undo.said)}</span>${button('undo', 'req-text-btn', this.w('reqs_undo'), t('reqs_undoLabel', R.undo))}` : '');
    const on = document.activeElement;
    const found = this.drawParts(lists, move);
    // A card that went to another part took the focus out of the page with it.
    if (on !== document.activeElement && body.contains(on)) on.focus({ preventScroll: true });
    const empty = $('reqEmpty');
    setHidden(empty, found > 0 || Boolean(R.adding));
    setPart(empty, empty.hidden ? '' : R.q.trim() ? this.w('reqs_pickNone') : `<span>${this.w('reqs_empty')}</span>${button('new', 'secondary is-small', this.w('reqs_newForm'))}`);
    this.turned.clear();
    host.faces(body);
    this.drawMenu();
    this.who.draw();
    moved?.();
    this.paced.clear();
    if (!still && !hidden && undoBefore) appear(undo, 'translateY(-4px)', MOTION.undo, false);
  }

  /** Nothing is left open of one that is gone meanwhile, or done. */
  forget(lists) {
    const { ui: R, host } = this;
    const open = (id) => openReqs(host.reqs).some((q) => q.id === id);
    if (R.edit && !open(R.edit.id)) R.edit = null;
    if (R.pick && !open(R.pick.id)) R.pick = null;
    if (R.send && !this.partOf(R.send.id, lists)) R.send = null;
    if (R.confirm && !host.reqs.some((q) => q.id === R.confirm)) R.confirm = null;
    if (R.undo && !R.undo.ids.every((id) => this.partOf(id, lists) === 'done')) R.undo = null;
  }

  drawTop() {
    const { t, reqs } = this.host;
    const { ui: R } = this;
    const top = $('reqTop');
    const full = openReqs(reqs).length >= REQ_MAX;
    if (setPart(top, '<span class="wb-grow"></span>' +
      searchBar({ act: 'data-role', field: 'data-role="find" maxlength="100"', opens: 'find-open', ends: 'find-end', clears: 'clear', label: this.w('wb_search'), clear: this.w('wb_clear'), cancel: this.w('reqs_cancel') }) +
      button('new', 'mc-btn mc-primary mc-small mc-new', `${wbIcon('plus', 14)}<span>${this.w('wb_new')}</span>`, t('reqs_newForm')) +
      button('more', 'mc-ibtn', wbIcon('dots'), t('more'), ' aria-haspopup="dialog" aria-expanded="false"'))) {
      top.querySelector('[data-role="find"]').value = R.q;
    }
    setHidden(top.querySelector('[data-role="clear"]'), !R.q);
    const add = top.querySelector('[data-role="new"]');
    add.disabled = full;
    setAttrs(add, { title: full ? t('reqs_fullWhy', { n: REQ_MAX }) : null });
    this.finder.fit();
  }

  /** The three parts, each with its head and its cards; one without any is not there. How many cards there are to see, or folded away. */
  drawParts(lists, move) {
    const { ui: R } = this;
    const term = R.q.trim().toLowerCase();
    const hit = (s) => !term || String(s || '').toLowerCase().includes(term);
    const groups = this.rows();
    const rows = groups.flatMap((g) => g.rows);
    const had = new Map([...$('reqReview').children, ...$('reqList').children].map((li) => [li.dataset.req, li]));
    const rowsDone = new Map([...$('reqDoneList').children].map((li) => [li.dataset.req, li]));
    let found = 0;
    const drawn = Object.keys(PARTS).map((part) => {
      const fits = lists[part].map((q) => this.look(q, part, rows, hit)).filter(Boolean);
      const folded = !term && this.folded(part);
      const least = part === 'done' && !term && !R.all && fits.length > DONE_SHOWN ? DONE_SHOWN : fits.length;
      found += fits.length;
      return { part, folded, n: fits.reduce((n, x) => n + x.n, 0), many: fits.length > 1, rest: folded ? 0 : fits.length - least, shown: folded ? [] : fits.slice(0, least) };
    });
    const same = (li, x) => li?.dataset.req === x.q.id && li.children[0].__html === x.head && li.children[2].__html === x.body && (li.children[4].__html || '') === x.after;
    const listOf = (part) => $(PARTS[part]).children[1];
    if (drawn.some(({ part, shown }) => listOf(part).children.length !== shown.length || !shown.every((x, i) => same(listOf(part).children[i], x)))) move();
    for (const { part, folded, n, many, rest, shown } of drawn) {
      const box = $(PARTS[part]);
      const ul = listOf(part);
      setHidden(box, !n);
      setPart(box.children[0], n ? this.partHead(part, n, folded, many && !term) : '');
      setHidden(ul, folded);
      setAttrs(ul, { 'aria-label': this.host.t('reqs_part_' + part) });
      this.place(ul, shown, part, part === 'done' ? rowsDone : had, groups);
      setPart(box.children[2], rest ? button('all', 'wb-more', this.w('reqs_rest', { n: rest })) : '');
    }
    return found;
  }

  /** `all`: what waits can be accepted in one go, being on more than one card. */
  partHead(part, n, folded, all) {
    return button('fold', 'req-sec-fold', `${wbIcon('down', 13, 1.8)}${this.w('reqs_part_' + part)} <span>${n}</span>`, '', ` data-sec="${part}" aria-expanded="${!folded}"`) + '<span class="wb-grow"></span>' +
      (part === 'review' && all ? button('accept-all', 'wb-more', this.w('reqs_acceptAll'), this.host.t('reqs_acceptAllLabel', { n })) : '');
  }

  /**
   * One of a list as it is to be drawn, { q, n (what it counts for), head, body, after (what comes below a form in it) }, or null when it has nothing
   * of what is searched for. With words it has only the conversations that fit, or all of them when it fits itself; one that something is typed in
   * stays.
   */
  look(q, part, rows, hit) {
    const { ui: R } = this;
    const mine = this.mine(q, rows);
    const { text, sends } = this.info(q);
    const whole = hit(q.name) || hit(text) || sends.some((h) => hit(this.whom(h).name));
    const goesOn = (r) => r.piece?.id === R.send?.id && Boolean(R.send);
    const fits = whole ? mine : mine.filter((r) => hit(r.title) || hit(r.where) || hit(r.by) || goesOn(r));
    if (!whole && !fits.length && ![R.edit?.id, R.pick?.id, R.send?.id].includes(q.id)) return null;
    if (q.pieces) {
      // The words that one goes on with stand right below it.
      const at = fits.findIndex(goesOn) + 1;
      const shown = part !== 'done' || R.shown.has(q.id) || R.q.trim() ? fits : fits.slice(0, Math.max(DONE_SHOWN, at));
      const more = shown.length < fits.length ? button('show', 'wb-more', this.w('reqs_rest', { n: fits.length - shown.length }), '', of(q)) : '';
      const cut = at || shown.length;
      const [above, below] = [shown.slice(0, cut), shown.slice(cut)].map((list) => this.pieces(part, list));
      return { q, n: fits.length, head: this.head(q, part), body: above + (below ? '' : more), after: below && below + more };
    }
    return part === 'done' ? { q, n: 1, head: this.doneHead(q, mine), body: R.shown.has(q.id) ? this.doneBody(q, fits) : '', after: '' }
      : { q, n: 1, head: this.head(q, part), body: this.body(q, part, mine, fits), after: '' };
  }

  // Cards are kept while they are there, also from one part to the next, and made again bit by bit: a head, a form in its place, what is in it,
  // what can be done with it, and the rest of its rows when that is about one of them.
  place(ul, shown, part, had, groups) {
    const { ui: R, host } = this;
    const want = shown.map(({ q }) => {
      const li = had.get(q.id) || document.createElement('li');
      if (li.children.length) return li;
      li.dataset.req = q.id;
      li.innerHTML = '<div class="req-card-head"></div><div class="req-form" role="group" hidden></div><div class="req-card-body"></div><div class="req-card-add"></div><div class="req-card-body" hidden></div>';
      return li;
    });
    for (const li of [...ul.children]) if (!want.includes(li)) li.remove();
    const from = want.findIndex((li, i) => ul.children[i] !== li);
    if (from >= 0) for (const li of want.slice(from)) ul.append(li);
    shown.forEach(({ q, head, body, after }, i) => {
      const li = want[i];
      const [top, form, inside, foot, rest] = li.children;
      const E = R.edit?.id === q.id ? R.edit : null;
      const cls = `${part === 'done' && !q.pieces ? 'req-done-row' : 'req-card'}${q.auto ? ' is-group' : ''}${E ? ' is-edit' : ''}${li.classList.contains('is-sought') ? ' is-sought' : ''}`;
      if (li.className !== cls) li.className = cls;
      setAttrs(li, { style: reqStyle(q.color) });
      // Its form opens or closes: the card takes its new height. Its name and text are there all the time, and what is there besides clears.
      const besides = () => (E ? [form.querySelector('.req-form-foot')] : [...inside.children].slice(inside.querySelector('.req-text') ? 1 : 0).concat(foot));
      const row = this.turned.get(q.id);
      const goesOn = q.pieces?.some((p) => p.id === R.send?.id);
      const says = Boolean(goesOn) !== Boolean(foot.querySelector('.req-send'));
      const opened = () => [...li.querySelectorAll('.req-inside')].filter((el) => el.parentNode.dataset.rowId === row).concat(q.pieces && says && goesOn ? foot : []);
      // So it does as a group chat's comes to have other rows, or the words that one of them goes on with.
      const others = q.pieces && (says || li.querySelectorAll('.req-member').length !== (body + after).split('<li ').length - 1);
      const parts = form.hidden === Boolean(E) ? besides : row === undefined && !others ? null : opened;
      const shape = !host.reduced && top.children[0] && parts ? reshape(li, false, parts) : null;
      if (shape && parts === opened) this.paced.add(q.id);
      for (const el of [top, inside, foot]) setHidden(el, Boolean(E));
      setHidden(form, !E);
      setHidden(rest, !after);
      this.drawForm(form, E, of(q));
      setPart(top, head);
      setPart(inside, body);
      setPart(rest, after);
      const opening = [R.pick?.id, R.send?.id].includes(q.id);
      const fold = !host.reduced && !q.pieces && foot.children[0] && opening !== Boolean(foot.querySelector('.req-picker, .req-send')) ? foldPart(foot, opening, false) : null;
      if (goesOn) this.drawSend(foot, this.find(R.send.id), R.send);
      else this.drawFoot(foot, q, part, groups);
      fold?.();
      shape?.();
    });
  }

  head(q, part) {
    const { t } = this.host;
    const n = q.pieces?.length;
    // In a group chat's card every row has its own; with several of them they can be accepted in one go as well.
    const accept = part !== 'review' || (n === 1 || (n && this.ui.q.trim())) ? '' : n ? button('accept', 'wb-more', this.w('reqs_acceptThese', { n }), t('reqs_acceptTheseLabel', { n, name: q.name }), of(q)) :
      button('accept', 'primary is-small', this.w('reqs_accept'), t('reqs_acceptLabel', q), of(q));
    const title = q.thread && q.topic ? `<small class="req-room">${escHtml(q.room)}</small>${escHtml(q.topic)}` : escHtml(q.name);
    return `${reqSwatch(q)}<h3 class="req-name">${title}</h3>${this.issue(q)}<span class="wb-grow"></span>${q.auto && !q.thread ? `<small class="req-from">${this.w('reqs_from')}</small>` : ''}${accept}${this.dots(q)}`;
  }

  dots(q) {
    return button('menu', 'mc-ibtn', wbIcon('dots'), this.host.t('reqs_more', q), `${of(q)} aria-haspopup="${q.auto ? 'dialog' : 'menu'}" aria-expanded="false"`);
  }

  issue(q) {
    const b = this.bench.issueOf(q);
    return b ? button('board-issue', 'wb-link', mcStatusIcon(b.status, 13) + escHtml(b.key), this.host.t('wb_openIssue', { key: b.key }), of(q)) : reqSource(q);
  }

  /** `mine`: its conversations in the office; `fits`: those that the search lets through. */
  body(q, part, mine, fits) {
    const { t } = this.host;
    const { text, sends, report } = this.info(q);
    const { shown, told } = this.handouts(q, mine);
    const gone = Math.max(0, q.members.length - mine.length);
    const words = (inner, cls = '') => button('edit', `req-text${cls}`, inner, '', `${of(q)} title="${this.w('reqs_edit')}"`);
    return this.numbers(q) + (text ? words(escHtml(text)) : !sends.length && !q.members.length ? words(this.w('reqs_noText'), ' is-empty') : '') +
      (part === 'review' && report ? this.report(q, report) : '') + shown.map((h) => this.sent(q, h)).join('') + this.members(q, fits, told) +
      (gone ? `<p class="req-muted">${escHtml(counted(t, 'reqs_gone', gone))}</p>` : '');
  }

  /** What an agent said when its work was over. */
  report(q, { text, at, companionId, entity }) {
    const { t, model, lang } = this.host;
    const by = model?.entities.get(companionId ? `companion:${companionId}` : entity);
    const title = truncateText(by?.title || '', 24);
    const who = by?.kind === 'companion' ? by.name : title && (lang === 'en' ? `“${title}”` : `「${title}」`);
    return this.words('report', q.id, [who ? t('reqs_reportBy', { who }) : t('reqs_report'), this.when(at)], text, of(q));
  }

  /** Something that was said, with what it is and when above it: three lines of it, all of it when pressed. */
  words(role, key, head, text, attrs) {
    const whole = this.ui.whole.has(key);
    return button(role, `req-report${whole ? ' is-whole' : ''}`, `<small>${escHtml(head.filter(Boolean).join(' · '))}</small><span>${escHtml(whole ? text : fewLines(text))}</span>`, '', `${attrs} aria-expanded="${whole}"`);
  }

  /** Today the time alone, else the day. */
  when(ts, plain = true) {
    const { t, lang } = this.host;
    const same = new Date(ts).toDateString() === new Date().toDateString();
    return plain && same ? clockTime(ts) : doneWhen(ts, Date.now(), t, lang);
  }

  /** Who got a hand-out: { e (in the office), name, chat (the conversation it is about there, when that is known) }. */
  whom(h) {
    const { t, model, view, groups } = this.host;
    if (h.kind === 'chat' || h.kind === 'new') {
      const e = h.entity && model?.entities.get(h.entity);
      return { e, name: e?.title || (h.kind === 'new' && h.project ? t('reqs_toNew', { project: h.project }) : t('reqs_someChat')) };
    }
    const e = model?.entities.get(`companion:${h.companionId}`);
    const group = h.group && { ...h.group, name: groupNameOf(h.group, groups) };
    const chat = group && (e?.sideChats || []).find((c) => (view?.laneGroups.get(c.id) || []).some((g) => g.key === group.key));
    return { e, group, chat, name: e?.name || t('kind_companion') };
  }

  /** How far whoever got it is with it. */
  progress(h) {
    const { t } = this.host;
    if (h.error) return t({ NOT_POSTED: 'reqs_notPosted', DELIVERY_UNCERTAIN: 'reqs_unsure' }[h.error] || 'reqs_notSent');
    if (h.endAt) return `${t('reqs_is_done')} · ${this.when(h.endAt)}`;
    if (!h.seenAt) return t('reqs_unseen');
    const { e, chat } = this.whom(h);
    const status = (h.group ? chat : e)?.status;
    return t('reqs_is_' + (status === 'awaiting' || status === 'error' ? status : 'running'));
  }

  sent(q, h) {
    const { t } = this.host;
    const { e, group, name } = this.whom(h);
    const mark = h.companionId ? (e ? faceHtml(h.companionId) : '<span class="req-dot idle" aria-hidden="true"></span>') : e ? `<span class="req-dot ${escHtml(pillClass(e))}" aria-hidden="true"></span>` : wbIcon('plus', 13, 1.7);
    const chat = group ? `<span class="req-in" style="${reqStyle('violet')}">${reqSwatch({ auto: true })}${escHtml(group.name)}</span> · ` : '';
    const inner = `${mark}<span class="wb-name"><small>${this.w('reqs_to')}</small> <b>${escHtml(name)}</b><small class="req-member-where">${chat}${escHtml(this.when(h.at, false))}</small></span><small class="req-state">${escHtml(this.progress(h))}</small>`;
    return `<div class="req-to${h.error ? ' is-bad' : ''}">${e ? button('open-to', 'wb-chat', inner, '', `${of(q)} data-at="${h.at}" title="${this.w('openInCindy')}"`) : `<span class="wb-chat">${inner}</span>`}` +
      `${h.error && this.ui.send?.id !== q.id ? button('retry', 'wb-more', this.w('reqs_retry'), t('reqs_retryLabel', { who: name }), `${of(q)} data-at="${h.at}"`) : ''}</div>`;
  }

  /** These conversations of it, each with its state. `told`: those it was handed to, with when, and whether it was read. */
  members(q, rows, told = new Map()) {
    const { t } = this.host;
    const members = rows.map((r) => {
      const h = told.get(r.id);
      return this.line(q, r, {
        on: this.ui.inside.has(`${q.id}:${r.id}`), fact: h && t('reqs_toAt', { when: this.when(h.at, false) }), state: h && !h.seenAt && !h.endAt ? t('reqs_unseen') : this.stateOf(r),
      });
    }).join('');
    return members && `<ul class="req-members">${members}</ul>`;
  }

  /** The pieces of a group chat's in one part: one that waits is accepted at the end of its line, a done one has there when it was. */
  pieces(part, rows) {
    const { t } = this.host;
    const lines = rows.map((r) => {
      const q = { id: r.piece.id, auto: true, name: truncateText(r.title, 40) };
      return this.line(q, r, {
        on: this.ui.inside.has(q.id), state: part === 'open' ? this.stateOf(r) : part === 'done' ? this.when(r.piece.doneAt, false) : '',
        mark: part === 'done' ? `<span class="req-tick" aria-hidden="true">${wbIcon('check', 12, 2.2)}</span>` : '',
        end: part === 'review' ? button('accept', 'req-ok', this.w('reqs_accept'), t('reqs_acceptLabel', q), of(q)) : '',
      });
    }).join('');
    return lines && `<ul class="req-members">${lines}</ul>`;
  }

  stateOf(r) { return this.host.t('reqs_is_' + (r.status === 'quiet' ? 'idle' : r.status)); }

  /** One conversation, of a requirement or as a piece of a group chat's (`q`); pressed, it opens on what there is to it (`on`). `end`: what stands behind the line. */
  line(q, r, { on, fact = '', state = '', mark = '', end = '' }) {
    const facts = [r.where, r.by, fact, on && this.since(r)].filter(Boolean).map(escHtml);
    return `<li class="req-member${on ? ' is-open' : ''}" data-row-id="${escHtml(r.id)}">${button('member', 'wb-chat', (mark || `<span class="req-dot ${escHtml(r.status)}" aria-hidden="true"></span>`) +
      `<span class="wb-name"><span class="req-member-title">${escHtml(r.title)}</span><small class="req-member-where">${(on ? facts.map((x) => `<span>${x}</span>`) : facts).join(' · ')}</small></span>` +
      `${state && `<small class="req-state">${escHtml(state)}</small>`}${wbIcon('down', 12)}`, '', `${of(q)} data-member="${escHtml(r.id)}" aria-expanded="${on}"${on ? '' : ` title="${escHtml(r.title)}"`}`)}` +
      `${on ? '' : this.acts(q, r)}${end}${on ? this.inside(q, r) : ''}</li>`;
  }

  /** How long somebody has been at it, or else when there was the last sign of life; '' when it is not known. */
  since(r) {
    const { t, lang } = this.host;
    const now = Date.now();
    const { who, chat } = this.bench.whose(r.id);
    if (r.status === 'running' && !chat && who?.startedAt) return `${t('field_since')} ${formatDuration(now - who.startedAt, lang)}`;
    return r.at ? `${t('field_last')} ${formatAgo(r.at, now, lang)}` : '';
  }

  /** What can be done with a conversation, at the end of its line: open it in Cindy, take it out. */
  acts(q, r) {
    const { t } = this.host;
    const title = truncateText(r.title, 40);
    const member = ` data-member="${escHtml(r.id)}"`;
    return `<span class="req-acts">${button('open', 'wb-more wb-out', wbIcon('out', 14), t('reqs_openLabel', { title }), `${of(q)}${member} title="${this.w('openInCindy')}"`)}` +
      `${q.auto || q.doneAt ? '' : button('out', 'wb-more', this.w('reqs_remove'), t('reqs_removeLabel', { title, name: q.name }), of(q) + member)}</span>`;
  }

  /** What there is to a conversation: what a group chat said that it is at, how far it is, where it can be gone to and what can be done with it. */
  inside(q, r) {
    const { host, ui: R } = this;
    const { t, lang } = host;
    const { who, chat } = this.bench.whose(r.id);
    const e = chat || who;
    const title = truncateText(r.title, 40);
    const member = ` data-member="${escHtml(r.id)}"`;
    const way = (role, icon, words, label, attrs = member) => button(role, 'wb-add', (icon && wbIcon(icon, 13, 1.5)) + this.w(words), t(label, { title, name: q.name }), attrs);
    const group = fromGroup(e);
    const said = host.latestOf(e);
    const last = said?.text === this.info(q).report?.text ? null : said; // handed in with these very words, which stand above
    return `<div class="req-inside">${group ? askedHtml(host.askedOf(r.id), { t, lang, whole: R.whole.has('asked:' + r.id), attrs: `data-role="asked"${member}` }) : ''}` +
      `${last ? this.words('latest', 'latest:' + r.id, [last.what, last.at && this.when(last.at, false)], last.text, member) : ''}` +
      `<div class="req-ways">${way('open', 'out', 'reqs_openIt', 'reqs_openLabel', of(q) + member)}${group ? way('group', 'chat', 'reqs_toGroup', 'reqs_toGroupLabel') : ''}${who ? way('desk', 'person', 'reqs_toDesk', 'reqs_toDeskLabel') : ''}` +
      `<span class="wb-grow"></span>${r.piece ? this.does(q, r) : q.doneAt ? '' : way('out', '', 'reqs_remove', 'reqs_removeLabel', of(q) + member)}</div></div>`;
  }

  /** What can be done with a piece of a group chat's besides accepting it. One that somebody works on would be back at once. */
  does(q, r) {
    const { t, canSend } = this.host;
    const { state } = r.piece;
    const act = (role, words, label, icon = '', cls = '') => button(role, `wb-add${cls}`, icon + this.w(words), t(label, q), of(q));
    if (state === 'open') return r.status === 'running' ? '' : act('finish', 'reqs_finish', 'reqs_finishLabel');
    return (state === 'done' ? act('back', 'reqs_backGroup', 'reqs_backLabel') : '') +
      (this.ui.send?.id !== q.id && this.toOfPiece(r) ? act('again', 'reqs_again', 'reqs_againLabel', wbIcon('again', 13, 1.5), canSend ? '' : ' is-off') : '');
  }

  /** The words of a group chat came in, for a conversation that may be open here. */
  askedCame(member) {
    const cards = [...this.ui.inside].map((key) => {
      const p = pieceOf(key) && this.piece(key);
      return p ? p.row.id === member && this.lists()[p.state].find(q => q.pieces?.some(x => x.id === key))?.id : key.endsWith(':' + member) && key.slice(0, -member.length - 1);
    }).filter(Boolean);
    if (!cards.length) return;
    for (const id of cards) this.turned.set(id, '');
    this.draw('member');
  }

  /** The numbers the issue behind it has elsewhere. */
  numbers(q) {
    const refs = this.bench.issueOf(q)?.references;
    if (!refs?.length) return '';
    return `<p class="req-refs">${refs.map((r) => `<span>${escHtml([r.source, r.key || r.id, r.key && r.id && r.id !== r.key ? 'ID ' + r.id : ''].filter(Boolean).join(' · '))}</span>`).join('')}</p>`;
  }

  /** A done one's line. Pressed, it opens on what there is to it: what was to be done, what came of it and its conversations that are still here. */
  doneHead(q, mine) {
    const { t, lang, reqs } = this.host;
    const { text, report } = this.info(q);
    const said = [t('reqs_doneAt', { when: doneWhen(q.doneAt, Date.now(), t, lang).replace(/\d$/, lang === 'en' ? '$&' : '$& ') })];
    if (q.createdAt > 0 && q.doneAt >= q.createdAt) {
      const days = Math.floor((q.doneAt - q.createdAt) / 86400000);
      said.push(days < 1 ? t('reqs_doneTookLess') : counted(t, 'reqs_doneTook', days));
    }
    said.push(q.members.length ? counted(t, 'reqs_doneN', q.members.length) : t('reqs_doneNone'));
    const on = this.ui.shown.has(q.id);
    const more = Boolean(text || report || mine.length);
    const words = `<span class="req-name">${escHtml(q.name)}<span class="req-done-tick" aria-hidden="true"> ✓</span></span><span class="req-muted">${escHtml(said.map((x) => x.replace(/ /g, '\u00a0')).join(' · '))}${more ? wbIcon('down', 12) : ''}</span>`;
    const full = openReqs(reqs).length >= REQ_MAX;
    return `${reqSwatch(q)}${more ? button('show', 'req-done-text', words, '', `${of(q)} aria-expanded="${on}"`) : `<span class="req-done-text">${words}</span>`}${this.issue(q)}` +
      button('again', 'req-text-btn', this.w('reqs_again'), t('reqs_againLabel', q), of(q) + (full ? ` disabled title="${this.w('reqs_fullWhy', { n: REQ_MAX })}"` : '')) + this.dots(q);
  }

  doneBody(q, rows) {
    const { text, report } = this.info(q);
    return this.numbers(q) + (text ? `<p class="req-text is-whole">${escHtml(text)}</p>` : '') + (report ? this.report(q, report) : '') + this.members(q, rows);
  }

  // ── The menus: a card's ⋯, a group chat's and the page's. ──

  /** What the open menu lists now; '' when what it is of is gone. */
  menuHtml(key) {
    const { host } = this;
    const { t, view } = host;
    const note = (s) => `<p class="wb-note">${escHtml(s)}</p>`;
    if (key === 'more') {
      // Why there is no group chat in any of the lists.
      const why = view?.groups.length || view?.past.length ? '' : host.groups.state === 'unavailable' ? 'reqs_grpUnavailable' : this.allIn() ? 'reqs_grpAllIn' : 'reqs_grpNone';
      return note(t('reqs_hint')) + (why ? note(t(why)) : '') + note(counted(t, host.demo ? 'reqs_keptDemo' : 'reqs_kept', openReqs(host.reqs).length));
    }
    const q = this.find(key);
    if (!q) return '';
    const item = (role, words, attrs = '') => button(role, 'wb-qr', this.w(words), '', of(q) + (q.auto ? '' : ' role="menuitem"') + attrs);
    const only = this.onlyHtml(q);
    if (q.auto) {
      const names = joinNames((q.thread ? this.atThese(q) : view.members.get(q.chat) || []).map((id) => host.model.entities.get(id)).filter((e) => e && e.kind === 'companion').map((e) => e.name), host.lang);
      return (only && only + '<hr>') + (names ? note(q.colleagues > 0 ? counted(t, 'reqs_grpMeta', q.colleagues, { names }) : names) : '') + note(t('reqs_grpHint'));
    }
    const full = openReqs(host.reqs).length >= REQ_MAX;
    if (q.doneAt) return item('back', 'reqs_back', full ? ` disabled title="${this.w('reqs_fullWhy', { n: REQ_MAX })}"` : '') + this.deleteHtml(q);
    const color = (c) => button('pick-color', '', reqSwatch(q), t('reqs_color_' + c), `${of(q)} data-color="${c}" style="${reqStyle(c)}" role="menuitemradio" aria-checked="${c === q.color}"`);
    return only + item('edit', 'reqs_edit') + `<div class="wb-colors" role="group" aria-label="${this.w('reqs_colors')}">${REQ_COLORS.map(color).join('')}</div><hr>` +
      (this.partOf(key) === 'open' ? item('finish', 'reqs_finish') : '') + this.deleteHtml(q);
  }

  deleteHtml(q) {
    const asked = this.ui.confirm === q.id;
    return button('delete', `wb-qr is-danger${asked ? ' is-asked' : ''}`, this.w(asked ? 'reqs_confirm' : 'reqs_delete'), this.host.t(asked ? 'reqs_confirmLabel' : 'reqs_deleteLabel', q), `${of(q)} role="menuitem"`);
  }

  /** 「只看它」 in the office, or everybody again; nothing for one that is done or has nobody there now. */
  onlyHtml(q) {
    const { view, only } = this.host;
    const id = q.chat || q.id;
    const on = only?.kind === 'req' && only.id === id && (only.thread || '') === (q.thread || '');
    const present = q.thread ? this.atThese(q).length : view?.members.get(id)?.length;
    return !q.doneAt && present ? button('only', 'wb-qr', this.w(on ? 'only_all' : 'only_req'), '', of(q) + (q.auto ? '' : ' role="menuitem"')) : '';
  }

  /** Whether every conversation of a buddy in a group chat is in a requirement. */
  allIn() {
    const { model, view } = this.host;
    const lanes = model ? [...model.entities.values()].flatMap((e) => (e.sideChats || []).filter((c) => c && c.group)) : [];
    return lanes.length > 0 && lanes.every((c) => view.byEntity.has(c.id));
  }

  openMenu(key) {
    const { bench } = this;
    const { t } = this.host;
    const q = key === 'more' ? null : this.find(key);
    bench.menu.show({
      key: 'req:' + key, html: this.menuHtml(key), right: true, role: q && !q.auto ? 'menu' : 'dialog',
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

  // ── The forms, and a card's last part: what can be done with it, the words it is handed out with, or conversations to pick. ──

  /** `F`: { name, text, … } of the form, null for none. */
  drawForm(box, F, which) {
    if (!F) return void setPart(box, '');
    const { t } = this.host;
    if (setPart(box, formHtml(t, which))) {
      box.querySelector('.f-name').value = F.name;
      box.querySelector('.f-text').value = F.text;
    }
    const now = F === this.ui.edit;
    this.drawEnd(box, F, now ? '' : this.host.canSend ? `${this.w('reqs_to')} ${this.whoHtml(F, t('reqs_toNobody'), which)}` : `<small>${this.w('reqs_oldForm')}</small>`,
      button(now ? 'cancel-edit' : 'cancel-new', 'secondary is-small', this.w('reqs_cancel'), '', which) +
      button(now ? 'save' : 'create', 'primary is-small', this.w(now ? 'reqs_save' : this.goes(F) ? 'reqs_createSend' : 'reqs_create'), '', which + (cleanReqName(F.name) ? '' : ' disabled')));
  }

  /** The foot of a form or of the words, and why it did not work the last time. */
  drawEnd(box, F, left, right) {
    const [foot, error] = [box.querySelector('.req-form-foot'), box.querySelector('.req-form-error')];
    setPart(foot, `${left && `<span class="req-form-to">${left}</span>`}<span class="req-form-acts">${right}</span>`);
    setHidden(error, !F.error);
    if (error.textContent !== (F.error || '')) error.textContent = F.error || '';
  }

  drawNew() {
    const F = this.ui.adding;
    const box = $('reqNew');
    const opens = Boolean(F) && box.hidden;
    setHidden(box, !F);
    if (F) setAttrs(box, { 'aria-label': this.host.t('reqs_newForm') });
    this.drawForm(box, F, '');
    if (opens) expandIn(box, { reduced: this.host.reduced });
  }

  /** Whether whoever was picked is still there to get it. */
  goes(F) { return Boolean(toWords(F.to, this.host)); }

  whoHtml(F, none, which) { return whoHtml(toWords(F.to, this.host), none, which, this.who.isOpen && this.who.form === F, this.host.t); }

  drawFoot(box, q, part, groups) {
    const { ui: R } = this;
    const { t, canSend } = this.host;
    if (R.send?.id === q.id) return this.drawSend(box, q, R.send);
    if (R.pick?.id === q.id) return this.drawPick(box, q, R.pick, groups);
    const act = (role, icon, words, label, size, width) => button(role, `wb-add${canSend || role === 'add' ? '' : ' is-off'}`, wbIcon(icon, size, width) + this.w(words), t(label, q), of(q));
    setPart(box, part === 'done' || q.pieces ? '' : part === 'review' ? act('again', 'again', 'reqs_again', 'reqs_againLabel', 13, 1.5) :
      act('send', 'send', 'reqs_send', 'reqs_sendLabel', 13, 1.5) + act('add', 'plus', 'reqs_add', 'reqs_addLabel', 12, 1.8));
  }

  drawSend(box, q, S) {
    const { t } = this.host;
    if (setPart(box, sayHtml(t, of(q), S.again, S.must))) box.querySelector('.f-text').value = S.say;
    const whom = S.must ? toWords(S.to, this.host) : null;
    this.drawEnd(box, S, `${this.w(S.again ? 'reqs_toAgain' : 'reqs_to')} ${S.must ? `<span class="req-who">${whom ? `${whom.mark}<span>${escHtml(whom.text)}</span>` : ''}</span>` : this.whoHtml(S, t('reqs_toPick'), of(q))}`,
      button('cancel-send', 'secondary is-small', this.w('reqs_cancel'), '', of(q)) +
      button('go', 'primary is-small', this.w(S.busy ? 'reqs_sending' : S.again ? 'reqs_again' : 'reqs_send'), '', of(q) + (S.busy || (S.must && !S.say.trim()) ? ' disabled' : '')));
  }

  drawPick(box, q, P, groups) {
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
    const { role, req: id, member, color, sec, at } = b.dataset;
    // What is typed in a card's form is kept once something else is done here, not when the focus leaves it: that would make the card again, and
    // the click that took the focus away would be lost. The control pressed is found again.
    if (R.edit && !['save', 'cancel-edit'].includes(role)) {
      this.save();
      if (!b.isConnected) {
        const again = this.el(id, role, { member, color });
        if (!again) return;
        again.focus();
      }
    }
    if (role !== 'delete') this.unask();
    switch (role) {
      case 'more': return this.openMenu('more');
      case 'clear': return this.search('');
      case 'find-open': return this.finder.out ? this.endFind() : this.search();
      case 'find-end': return this.endFind();
      case 'new': return this.adding();
      case 'create': return this.create();
      case 'cancel-new': return this.cancelNew();
      case 'fold': return this.fold(sec);
      case 'accept-all': return this.accept(this.lists().review);
      case 'undo': return this.undo();
      case 'desk': return bench.toDesk(member);
      case 'group': return void host.toGroup(member);
      case 'member': {
        const key = pieceOf(id) ? id : `${id}:${member}`;
        const on = !R.inside.delete(key);
        if (on) R.inside.add(key);
        this.turned.set(b.closest('.req-card, .req-done-row').dataset.req, on ? member : '');
        return this.draw('member');
      }
      case 'open': {
        const piece = pieceOf(id);
        const noteId = piece && host.view?.pieces.get(piece.card)?.find(p => p.id === id)?.noteId;
        return bench.openInCindy(member, host.info.pieces?.get(noteId || id)?.companionId);
      }
      case 'menu': return this.openMenu(id);
      case 'who': return this.ask(id ? R.send : R.adding, id);
      case 'only': {
        const card = this.find(id);
        const what = card?.chat || id;
        const on = host.only?.id === what && (host.only.thread || '') === (card?.thread || '');
        bench.toOffice();
        host.lookAt(on ? null : { kind: 'req', id: what, ...(card?.thread ? { thread: card.thread, name: card.name } : {}) });
        return void this.focus(id, ['menu']);
      }
      case 'all':
        R.all = true;
        this.draw('all');
        // On to the first of those that came.
        return void $('reqDoneList').children[DONE_SHOWN]?.querySelector('button')?.focus({ preventScroll: true });
      case 'show': case 'report': case 'asked': case 'latest': {
        const set = role === 'show' ? R.shown : R.whole;
        const key = member ? `${role}:${member}` : id;
        const card = b.closest('.req-card');
        const had = card?.querySelectorAll('.req-member').length;
        if (!set.delete(key)) set.add(key);
        this.draw(role);
        // The rest of a group chat's done ones came in the place of the button.
        return role !== 'show' || b.isConnected ? undefined : void card?.querySelectorAll('.req-member')[had]?.querySelector('button').focus({ preventScroll: true });
      }
      default:
    }
    const q = this.find(id);
    if (!q) return;
    switch (role) {
      case 'board-issue': return bench.openIssueOf(q);
      case 'accept': case 'finish': return this.accept([q]);
      case 'back': return this.takeBack(q);
      case 'edit': return this.edit(q, b.closest('.req-card-body') ? '.f-text' : '.f-name');
      case 'save': return this.save(true);
      case 'cancel-edit': return this.cancelEdit();
      case 'send': case 'again': case 'retry':
        if (!host.canSend) return this.note(host.t('reqs_errOld'));
        return this.sending(q, role === 'again', role === 'retry' ? this.info(q).sends.find((h) => String(h.at) === at) : null);
      case 'go': return void this.go(q);
      case 'cancel-send': return this.cancelSend();
      case 'open-to': return this.openTo(this.info(q).sends.find((h) => String(h.at) === at));
      case 'pick-color':
        bench.menu.close();
        return void host.change({ kind: 'color', id, color });
      case 'delete': return this.remove(q);
      case 'out': return this.takeOut(q, member);
      case 'add':
        this.close();
        R.pick = { id, q: '', ticked: new Set(), known: new Map() };
        this.draw();
        this.into(id, 'search', 'pick-done');
        return void host.reread(); // or 「确定」 would undo what another page changed meanwhile
      case 'pick-cancel':
        R.pick = null;
        this.draw();
        return void this.focus(id, ['add']);
      case 'pick-done': return this.picked(q);
      default:
    }
  }

  /** A part of the page folded away, or unfolded; kept. */
  fold(part) {
    const { host, ui: R } = this;
    const on = this.folded(part);
    R.unfolded.delete(part);
    host.setFold(on ? host.fold.filter((k) => k !== part) : [...host.fold, part]);
    this.draw('fold');
  }

  /** The owner's word that these are done, of a group chat's card all that is in it. 「撤销」 comes in the same drawing in which they go. */
  accept(list) {
    const { ui: R, host } = this;
    const { t } = host;
    const all = list.flatMap((q) => (q.pieces ? q.pieces.map((p) => this.piece(p.id)).filter(Boolean) : [q]));
    if (!all.length) return;
    const lists = this.lists();
    const asked = all.every((q) => this.partOf(q.id, lists) === 'review');
    const ids = all.map(q => q.id);
    const was = ids.map((id) => ({ id, reviewAt: this.waitsSince(id) }));
    const said = all.length > 1 ? t('reqs_acceptedMany', { n: all.length }) : t(asked ? 'reqs_accepted' : 'reqs_finished', { name: all[0].name });
    const undo = { ids, was, said, name: all.map((q) => q.name).join(host.lang === 'en' ? ', ' : '、') };
    for (const id of ids) {
      if (R.send?.id === id) this.close();
      R.inside.delete(id);
    }
    if (!host.change({ kind: 'accept', ids, now: host.pieceNow(ids) }, () => { R.undo = undo; })) return;
    clearTimeout(this.undoTimer);
    this.undoTimer = setTimeout(() => {
      if (R.undo !== undo) return;
      R.undo = null;
      this.draw('expire');
    }, UNDO_MS);
    $('reqUndo').querySelector('[data-role="undo"]')?.focus({ preventScroll: true });
    this.note(said);
  }

  /** Since when it waits as far as the list says, 0 when that says nothing. */
  waitsSince(id) {
    const { card, key } = pieceOf(id) || {};
    const q = this.host.reqs.find((x) => x.id === (card || id));
    return (card ? q?.pieces?.[key]?.reviewAt : q?.reviewAt) || 0;
  }

  undo() {
    const { ui: R, host } = this;
    const { was, ids, name } = R.undo || {};
    if (!ids || !host.change({ kind: 'unaccept', was }, () => { R.undo = null; })) return;
    clearTimeout(this.undoTimer);
    this.focus(ids[0], ['accept', 'send', 'member', 'menu']);
    this.note(host.t('reqs_saidBack', { name }));
  }

  /** A done one that is not done after all: in progress again, or a group chat's piece waiting, for its work is over. */
  takeBack(q) {
    const { host, ui: R } = this;
    const done = this.lists().done.flatMap((x) => (x.pieces ? x.pieces : [x])).map((x) => x.id);
    const at = done.indexOf(q.id);
    const next = done[at + 1] || done[at - 1];
    const ids = [q.id];
    const now = host.pieceNow(ids);
    this.bench.menu.close(false);
    R.inside.delete(q.id);
    if (!host.change(q.auto ? { kind: 'unaccept', was: ids.map((id) => ({ id, reviewAt: now })) } : { kind: 'again', id: q.id, now })) return;
    if (!next || !this.focus(next, ['again', 'member', 'menu'])) this.focus(q.id, ['member', 'menu']);
    this.note(host.t('reqs_saidBack', { name: q.name }));
  }

  /** Deleted once it is pressed again. */
  remove(q) {
    const { ui: R, host, bench } = this;
    const { id } = q;
    clearTimeout(this.confirmTimer);
    if (R.confirm !== id) {
      R.confirm = id;
      this.confirmTimer = setTimeout(() => this.unask(), CONFIRM_MS);
      this.draw();
      return true;
    }
    const lists = this.lists();
    const order = lists[this.partOf(id, lists)].map((x) => x.id);
    const at = order.indexOf(id);
    const next = order[at + 1] || order[at - 1] || null;
    R.confirm = null;
    bench.menu.close(false);
    host.change({ kind: 'remove', id });
    if (!next || !this.focus(next, ['menu'])) $('reqTop').querySelector('[data-role="new"]').focus();
    this.note(host.t('reqs_saidDeleted', { name: q.name }));
    return false;
  }

  takeOut(q, member) {
    const { host } = this;
    const { id, name } = q;
    const rows = this.flat().filter((r) => r.req && r.req.id === id);
    const at = rows.findIndex((r) => r.id === member);
    const next = (rows[at + 1] || rows[at - 1] || {}).id;
    const title = at >= 0 ? rows[at].title : '';
    if (host.change({ kind: 'assign', entityId: member, id: null })) this.note(host.t('reqs_saidRemoved', { title: truncateText(title, 40), name }));
    if (!next || !this.focus(id, ['out'], { member: next })) this.focus(id, ['add', 'again', 'menu']);
  }

  picked(q) {
    const { ui: R, host } = this;
    const { id } = q;
    const P = R.pick;
    if (!P || P.id !== id) return;
    const rows = this.flat();
    this.pickSync(P, rows);
    R.pick = null;
    host.change({ kind: 'members', id, want: rows.filter((r) => P.ticked.has(r.id)).map((r) => r.id), listed: rows.map((r) => r.id) });
    this.draw();
    this.focus(id, ['add']);
    this.note(counted(host.t, 'reqs_saidMembers', this.flat().filter((r) => r.req && r.req.id === id).length, { name: q.name }));
  }

  // ── Written and handed out ──

  adding() {
    this.ui.adding ||= this.drafts.get('new') || { name: '', text: '', to: null, error: '' };
    this.drafts.delete('new');
    this.draw();
    $('reqBody').scrollTop = 0;
    $('reqNew').querySelector('.f-name')?.focus({ preventScroll: true });
  }

  /** `keep`: what was written is there again the next time. */
  cancelNew(keep = false) {
    const F = this.ui.adding;
    if (keep && F?.text.trim()) this.drafts.set('new', F);
    this.ui.adding = null;
    this.draw();
    $('reqTop').querySelector('[data-role="new"]').focus();
  }

  /** The new one, with what it is about; and handed out, when somebody was picked for it. */
  async create() {
    const { ui: R, host } = this;
    const F = R.adding;
    const name = cleanReqName(F?.name);
    if (!name) return $('reqNew').querySelector('.f-name')?.focus();
    const id = host.newId();
    R.adding = null;
    this.unfilter();
    R.unfolded.add('open');
    if (!host.change({ kind: 'add', id, name, now: Date.now() })) return this.cancelNew();
    this.draw();
    this.seek(id);
    this.focus(id, ['send']);
    this.note(host.t('reqs_saidNew', { name }));
    const text = cleanReqText(F.text);
    const error = text ? await this.write(id, text) : '';
    if (error) {
      // It is there by its name, and what was written stays to be tried again.
      this.close();
      this.ui.edit = { id, name, text: F.text, was: { name, text: '' }, error };
      return this.draw();
    }
    const q = this.find(id);
    if (!this.goes(F) || !q) return;
    this.close();
    this.ui.send = { id, say: '', to: F.to, again: false, must: false, busy: false, error: '' };
    await this.go(q);
  }

  /** Has the logic page keep what is to be done; why it could not, or ''. Until then the page goes by what was typed. */
  async write(id, text) {
    this.written.set(id, text);
    this.draw();
    const r = await this.host.write(id, text);
    if (this.written.get(id) === text) this.written.delete(id);
    if (r.ok) this.texted.set(id, Date.now());
    this.draw();
    return r.ok ? '' : this.host.t('reqs_errText');
  }

  edit(q, first) {
    const { text } = this.info(q);
    this.bench.menu.close(false);
    this.close();
    this.ui.edit = { id: q.id, name: q.name, text, was: { name: q.name, text }, error: '' };
    this.draw();
    this.into(q.id, first === '.f-text' ? 'form-text' : 'form-name', 'save');
    if (first === '.f-name') this.el(q.id, 'form-name')?.select();
  }

  /** Keeps what was typed in a card's form; without a name, the old one stays. `byKey`: the focus goes to the card. */
  async save(byKey = false) {
    const { ui: R, host } = this;
    const E = R.edit;
    if (!E) return;
    const { id, was } = E;
    const name = cleanReqName(E.name) || was.name;
    const text = cleanReqText(E.text);
    R.edit = null;
    const named = name !== was.name && host.change({ kind: 'rename', id, name });
    const writing = text === was.text ? null : this.write(id, text);
    this.draw();
    if (byKey) this.focus(id, ['edit', 'menu']);
    if (named || writing) this.note(host.t(named && !writing ? 'reqs_saidRenamed' : 'reqs_saidSaved', { name }));
    const error = await writing;
    if (!error) return;
    if (this.ui.edit) return void host.tell(error);
    this.ui.edit = { id, name, text: E.text, was: { name, text: was.text }, error };
    this.draw();
  }

  cancelEdit() {
    const { id } = this.ui.edit || {};
    this.ui.edit = null;
    this.draw();
    if (id) this.focus(id, ['edit', 'menu']);
  }

  /** Only one card has something open at a time. */
  close() {
    const { ui: R } = this;
    if (R.send?.say.trim() && !R.send.busy) this.drafts.set(R.send.id, R.send.say);
    Object.assign(R, { send: null, pick: null });
  }

  /**
   * The words it is handed out with, or that it goes on with; `h` a hand-out that did not arrive. A piece of a group chat's has no text of its own that
   * could go along, so there something has to be said, and it is said to whoever did the work.
   */
  sending(q, again, h = null) {
    const { id } = q;
    this.close();
    const { sends } = this.info(q);
    const to = q.row ? this.toOfPiece(q.row) : (h ? [h] : [...sends].reverse()).map(toOf).find((x) => toWords(x, this.host)) || this.lastAt(q, again);
    this.ui.send = { id, say: this.drafts.get(id) || h?.say || '', to, again: h ? h.again === true : again, must: Boolean(q.row), busy: false, error: h?.error ? sendError(h.error, this.host.t) : '' };
    this.drafts.delete(id);
    this.draw(q.row ? 'member' : undefined);
    this.into(id, 'say', 'go');
    if (!to) this.ask(this.ui.send, id);
  }

  /** The focus in a field of a card that just opened, all of it in sight down to its `last` button. */
  into(id, field, last) {
    const see = (behavior) => this.el(id, last)?.scrollIntoView({ block: 'nearest', behavior });
    see('auto');
    this.el(id, field)?.focus({ preventScroll: true });
    // The last card can only be scrolled to in full once it has its height.
    if (!this.host.reduced) setTimeout(() => see('smooth'), MOTION.expand.duration + 20);
  }

  /** Who was at it last, of one that was never handed out from here and is to go on: a conversation. */
  lastAt(q, again) {
    const [last] = again ? this.mine(q, this.flat()).filter((r) => r.here).sort((a, b) => b.at - a.at) : [];
    return last ? { kind: 'chat', entity: last.id } : null;
  }

  /**
   * Whom to tell that there is more to do on a piece of a group chat's: its conversation. A buddy's own there cannot be written to, nor one on another
   * computer: then the buddy who is in it, or who sent it out, is asked in the group. Null when there is nobody.
   */
  toOfPiece(r) {
    const { host } = this;
    const { who, chat } = this.bench.whose(r.id);
    const buddy = chat ? who.open.companionId : r.gone ? host.info.pieces.get(r.piece.noteId || r.piece.id)?.companionId : '';
    if (!buddy && (r.here || (r.gone && !r.id.includes('::')))) return { kind: 'chat', entity: r.id, title: r.title };
    const { card } = pieceOf(r.piece.id);
    const { key, name, bots } = [...host.view.groups, ...host.view.past].find((g) => g.id === card);
    const sender = /^companion:(.+)$/.exec(who?.sentBy || '')?.[1];
    return [buddy || sender, ...bots].filter(Boolean).map((companionId) => ({ kind: 'group', companionId, group: { key, name } })).find((to) => toWords(to, host)) || null;
  }

  cancelSend() {
    const S = this.ui.send;
    if (!S) return;
    this.ui.send = null;
    this.draw(S.must ? 'member' : undefined);
    this.focus(S.id, ['send', 'again', 'menu']);
  }

  /** The window that asks for whom, of the form `F`; `id`: the card it is on, none for a new one's. */
  ask(F, id = '') {
    if (!F || F.busy) return;
    this.who.open(F, () => (id ? this.el(id, 'who') : $('reqNew').querySelector('[data-role="who"]')));
    this.draw();
  }

  async go(q) {
    const { host } = this;
    const { t } = host;
    const S = this.ui.send;
    if (!S || S.id !== q.id || S.busy) return;
    const to = this.goes(S) ? S.to : null;
    if (S.must && !to) S.error = t('reqs_errGone');
    if (!to) return S.must ? this.draw() : this.ask(S, q.id);
    if (S.must && !S.say.trim()) return;
    const { kind, companionId, group, entity, project } = to;
    // Whoever had it before is told that it goes on; what is to be done is not repeated, unless it is another text by now.
    const had = this.info(q).sends.filter((h) => !h.error && toKey(toOf(h)) === toKey(to)).at(-1);
    Object.assign(S, { busy: true, error: '' });
    this.draw();
    const r = await host.send({
      id: q.id, name: q.name, say: cleanReqText(S.say, REQ_SAY_MAX), again: S.again || Boolean(had), known: Boolean(had) && had.at > Math.max(this.texted.get(q.id) || 0, this.info(q).textAt || 0), issue: this.bench.issueOf(q)?.key || '',
      to: { kind, ...(companionId ? { companionId } : {}), ...(group ? { group: { key: group.key, name: groupNameOf(group, host.groups) } } : {}), ...(entity ? { entity } : {}), ...(project ? { project } : {}) },
    });
    S.busy = false;
    const here = this.ui.send === S;
    if (r.ok) {
      if (here) this.ui.send = null;
      this.draw(S.must ? 'member' : 'send');
      if (here) this.focus(q.id, ['open-to', 'send', 'again', 'member', 'menu']);
      return this.note(S.must ? t('reqs_saidOn', q) : t('reqs_saidSent', { name: q.name, who: toWords(to, host)?.text || '' }));
    }
    if (/^CANCEL/.test(r.error || '')) return this.draw(); // not after all: Cindy asked, and the owner said no
    S.error = sendError(r.error, t);
    this.draw();
    if (!here || !this.bench.size) host.tell(S.error);
  }

  /** Opens the conversation of whoever got a hand-out: in a group chat theirs there, where there is one. */
  openTo(h) {
    if (!h) return;
    const { e, chat } = this.whom(h);
    if (e) this.bench.openInCindy(chat ? chat.id : e.id);
  }

  // ── The fields ──

  typed(el) {
    const { ui: R } = this;
    const { role, req } = el.dataset || {};
    if (role === 'find') {
      const body = $('reqBody');
      const had = R.q.trim();
      if (!had) R.top = body.scrollTop;
      R.q = el.value;
      this.draw();
      this.finder.typed();
      // What was found is seen from its first card; without words the page is where it was.
      if (R.q.trim() !== had) body.scrollTop = R.q.trim() ? 0 : R.top;
    } else if (role === 'form-name' || role === 'form-text') {
      const F = req ? R.edit : R.adding;
      if (!F || (req && F.id !== req)) return;
      F[role === 'form-name' ? 'name' : 'text'] = el.value;
      if (role === 'form-name') this.draw(); // no name, no 「建好」
    } else if (role === 'say' && R.send?.id === req) {
      R.send.say = el.value;
      if (R.send.must) this.draw(); // without a word, no 「继续做」
    } else if (role === 'who-find') this.who.typed(el.value);
    else if (role === 'search' && R.pick && req === R.pick.id) {
      R.pick.q = el.value;
      this.draw();
    }
  }

  /** Enter in a name, or with ⌘ or Ctrl in any of the fields (`sure`). By itself it never hands anything out. */
  enter(el, sure) {
    const { ui: R } = this;
    const { req } = el.dataset;
    if (R.edit && req === R.edit.id) this.save(true);
    else if (!req && R.adding) {
      if (sure || !this.goes(R.adding)) this.create();
      else $('reqNew').querySelector('.f-text').focus();
    } else if (R.send?.id === req) this.go(this.find(req));
  }

  /** The search opens, with `value` in it. */
  search(value = null) {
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
    else this.search();
  }

  unask() {
    clearTimeout(this.confirmTimer);
    if (!this.ui.confirm) return;
    this.ui.confirm = null;
    this.draw();
  }

  /** Esc: takes back one thing that is open, first where the focus is. False when nothing was. */
  back() {
    const { ui: R } = this;
    const on = document.activeElement;
    const isNew = $('reqNew').contains(on);
    if (R.edit && !isNew) this.cancelEdit();
    else if (R.send && !isNew) {
      if (R.send.say.trim()) this.drafts.set(R.send.id, R.send.say);
      this.cancelSend();
    } else if (R.pick && !isNew) {
      const { id } = R.pick;
      const field = this.el(id, 'search');
      if (R.pick.q && on === field) {
        field.value = '';
        this.typed(field);
        return true;
      }
      R.pick = null;
      this.draw();
      this.focus(id, ['add']);
    } else if (R.adding) this.cancelNew(true);
    else if (R.confirm) this.unask();
    else if (this.finder.out || R.q || on === this.finder.field) this.endFind();
    else return false;
    return true;
  }

  /** The page comes on show, at the card of `id` or for `act` ('new', 'find'). True when it took the focus. */
  open({ id = '', act = '' } = {}) {
    if (id) {
      id = this.find(id)?.id || id;
      this.unfilter();
      this.ui.unfolded.add(this.partOf(id));
    }
    this.draw();
    if (act === 'new') this.adding();
    else if (act === 'find') this.search();
    else if (id) return this.seek(id, true);
    return Boolean(act);
  }

  /** Brings a card in sight, where it stands out for a moment. */
  seek(id, focus = false) {
    const card = [...$('reqReview').children, ...$('reqList').children].find((li) => li.dataset.req === id);
    if (!card) return false;
    card.tabIndex = -1;
    card.classList.add('is-sought');
    card.scrollIntoView({ block: 'nearest' });
    if (focus) card.focus({ preventScroll: true });
    clearTimeout(this.soughtTimer);
    this.soughtTimer = setTimeout(() => card.classList.remove('is-sought'), SOUGHT_MS);
    return true;
  }

  /** The window folds or closes: what is half done is there again the next time, unless `all` goes. */
  rest(all = false) {
    const { ui: R } = this;
    if (!this.drawn) return;
    if (!all) this.save();
    this.unask();
    this.light(null);
    for (const timer of [this.undoTimer, this.noteTimer]) clearTimeout(timer);
    R.undo = null;
    $('reqNote').textContent = '';
    if (all) this.drafts.clear();
    else if (R.adding?.name.trim() || R.adding?.text.trim() || R.pick || R.send?.say.trim() || R.send?.busy) return;
    this.ui = fresh();
    this.drawn = false;
    for (const el of [$('reqTop'), $('reqNew'), $('reqUndo'), ...Object.values(PARTS).flatMap((x) => [...$(x).children])]) {
      el.textContent = '';
      el.__html = null;
    }
    for (const x of ['reqNew', 'reqUndo', ...Object.values(PARTS)]) $(x).hidden = true;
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
