// The workbench folded away: a handle at the office's left edge with a part for the requirements and one for the board's
// issues, and the quick list beside it while it is pointed at (a first touch shows the list, the next one opens the window).
import { openReqs } from '../requirements/requirements.js';
import { issueLabel, mcStatusIcon, mcStatusKind } from '../multica/page.js';
import { popIn, popOut, edgeIn, edgeOut, stopMotion } from '../ui/motion.js';
import { escHtml, setHtml, setPart, setAttrs, reqStyle, reqSwatch, wbIcon } from './parts.js';

const MARKS = 4; // requirements shown by their mark on the handle
const REQS = 6; // rows of the quick list: requirements
const ISSUES = 4; // and issues
const LINGER_MS = 240; // the list stays this long without the pointer, to be reached from the handle

const $ = (id) => document.getElementById(id);
const DESKS = { running: 'live', awaiting: 'hot', error: 'bad' }; // the colour of what goes on at a desk

export class WorkbenchHandle {
  constructor(bench) {
    // `lit`: what a row pointed at lights in the office, { req } a requirement or { desk } someone's desk. `there`: whether it is out at the edge.
    Object.assign(this, { bench, host: bench.host, there: false, open: false, lit: null, timer: 0, touch: false, still: false });
    // A press elsewhere folds the list away: with touch no pointer ever leaves it.
    this.away = (ev) => {
      if (!$('wbQuick').contains(ev.target) && !$('wbHandle').contains(ev.target)) this.hide(false);
    };
  }

  bind() {
    const box = $('wbHandle');
    const list = $('wbQuick');
    const hold = () => clearTimeout(this.timer);
    const later = () => {
      hold();
      this.timer = setTimeout(() => this.hide(false), LINGER_MS);
    };
    box.addEventListener('pointerdown', (ev) => { this.touch = ev.pointerType === 'touch'; });
    box.addEventListener('pointerenter', (ev) => {
      if (ev.pointerType !== 'touch') this.show(true);
    });
    box.addEventListener('pointerleave', later);
    list.addEventListener('pointerenter', hold);
    list.addEventListener('pointerleave', () => {
      this.light(null);
      later();
    });
    box.addEventListener('click', (ev) => {
      const part = ev.target.closest('button');
      if (!part) return;
      const first = this.touch && !this.open;
      this.touch = false;
      if (first) this.show();
      else this.bench.open(part.id === 'mcHandle' ? 'issues' : 'reqs', { from: part.getBoundingClientRect() });
    });
    box.addEventListener('keydown', (ev) => {
      if (['ArrowRight', 'ArrowDown', 'ArrowUp'].includes(ev.key)) {
        ev.preventDefault();
        this.show();
        this.items().at(ev.key === 'ArrowUp' ? -1 : 0)?.focus();
      } else if (ev.key === 'Escape' && this.open) {
        ev.preventDefault();
        this.hide(false);
      }
    });
    list.addEventListener('click', (ev) => {
      const b = ev.target.closest('button');
      if (b) this.pick(b);
    });
    list.addEventListener('pointerover', (ev) => this.light(ev.target));
    list.addEventListener('focusin', (ev) => {
      hold();
      this.light(ev.target);
    });
    list.addEventListener('focusout', (ev) => {
      const to = ev.relatedTarget;
      if (to && (list.contains(to) || box.contains(to))) return;
      this.light(null);
      later();
    });
    list.addEventListener('keydown', (ev) => {
      const all = this.items();
      const at = all.indexOf(document.activeElement);
      const to = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: all.length - 1 }[ev.key];
      if (to !== undefined && all.length) {
        ev.preventDefault();
        all[(to + all.length) % all.length].focus();
      } else if (ev.key === 'Escape' || ev.key === 'ArrowLeft') {
        ev.preventDefault();
        this.hide(true);
      }
    });
  }

  /** In the order of the arrow keys: the rows, the buttons at the foot, then 「全部」 of each part. */
  items() {
    const list = $('wbQuick');
    return ['[data-req-peek], [data-issue-peek]', '[data-peek-do]', '[data-peek-all]'].flatMap((s) => [...list.querySelectorAll(s)]);
  }

  pick(b) {
    const { reqPeek, issuePeek, peekAll, peekDo } = b.dataset;
    const from = $(issuePeek || peekAll === 'issues' || peekDo ? 'mcHandle' : 'reqHandle').getBoundingClientRect();
    const board = this.bench.board;
    if (reqPeek) this.bench.open('reqs', { id: reqPeek, from });
    else if (issuePeek) this.bench.open('issues', { id: issuePeek, from });
    else if (peekAll) this.bench.open(peekAll, { from });
    else if (peekDo) this.bench.open(peekDo === 'new' ? this.makes : board ? 'issues' : 'reqs', { act: peekDo, from });
  }

  light(el) {
    const row = el && el.closest ? el.closest('[data-req-peek], [data-issue-peek]') : null;
    const { reqPeek, issuePeek } = row?.dataset || {};
    const desk = issuePeek && this.bench.seen?.rows.find((x) => x.id === issuePeek)?.linked;
    const now = reqPeek ? { req: reqPeek } : desk ? { desk } : null;
    if (now?.req === this.lit?.req && now?.desk === this.lit?.desk) return;
    this.lit = now;
    this.host.paint();
  }

  all() {
    return [...openReqs(this.host.reqs), ...(this.host.view?.groups || [])];
  }

  draw() {
    const box = $('wbHandle');
    const { host, bench } = this;
    const { t } = host;
    const list = this.all();
    const shown = Boolean(host.model && (list.length || bench.board) && !host.arranging && !bench.size);
    const coming = shown && box.hidden;
    if (!shown && !box.hidden && !bench.size) edgeOut(box, host.reduced);
    this.there = shown;
    box.hidden = !shown;
    if (!shown) return this.hide(false);
    const groups = list.filter((q) => q.auto).length;
    const reqs = $('reqHandle');
    setHtml(reqs, `${wbIcon('flag', 15)}${list.length ? `<em>${list.length}</em>` : ''}<span class="wb-marks">${list.slice(0, MARKS).map((q) => reqSwatch(q, true)).join('')}</span>`);
    const open = { 'aria-expanded': String(this.open) };
    setAttrs(reqs, { ...open, 'aria-label': t(groups ? 'reqs_grpHandle' : 'reqs_handle', { n: list.length, g: groups }) });
    const issues = $('mcHandle');
    const n = bench.seen?.waiting || 0;
    issues.hidden = !bench.board;
    setHtml(issues, `${wbIcon('issue', 15)}${n ? `<em class="wb-hot">${n}</em>` : ''}`);
    setAttrs(issues, { ...open, 'aria-label': n ? t('wb_waiting', { name: t('wb_issues'), n }) : t('wb_issues') });
    if (this.open) this.drawList();
    if (coming) edgeIn(box, { reduced: host.reduced });
  }

  /** Where it lies over the office's `canvas` (px from its corner), for the bubbles to keep clear of it; null while there is none. */
  over(canvas) {
    if (!this.there) return null;
    const r = $('wbHandle').getBoundingClientRect();
    const c = canvas.getBoundingClientRect();
    return { x: r.left - c.left, y: r.top - c.top, w: r.width, h: r.height };
  }

  /** The quick list; at once with the pointer on the handle (`hover`), else it grows out of it. */
  show(hover = false) {
    clearTimeout(this.timer);
    if ($('wbHandle').hidden) return;
    const list = $('wbQuick');
    const opening = !this.open;
    if (opening) {
      this.host.unhover();
      this.open = true;
      list.hidden = false;
      this.still = hover;
      document.addEventListener('pointerdown', this.away, true);
      this.bench.look(true);
    }
    this.draw();
    if (!opening) return;
    if (hover) stopMotion(list);
    else popIn(list, { dx: -4, dy: 0, reduced: this.host.reduced });
  }

  hide(refocus, instant = false) {
    clearTimeout(this.timer);
    if (!this.open) return;
    this.open = false;
    document.removeEventListener('pointerdown', this.away, true);
    const list = $('wbQuick');
    if (!instant && !this.still) popOut(list, this.host.reduced, -4, 0);
    const part = $(list.contains(document.activeElement) && document.activeElement.closest('[data-of="issues"]') ? 'mcHandle' : 'reqHandle');
    list.hidden = true;
    for (const id of ['reqHandle', 'mcHandle']) $(id).setAttribute('aria-expanded', 'false');
    if (refocus && !$('wbHandle').hidden) part.focus();
    this.light(null);
  }

  drawList() {
    const { bench, host } = this;
    const { t } = host;
    const all = this.all();
    const head = (key, name, n) => `<h4>${escHtml(name)}<span>${n || ''}</span><button type="button" class="wb-more" data-peek-all="${key}" aria-label="${escHtml(t('wb_allOf_' + key))}">${escHtml(t('wb_all'))}</button></h4>`;
    const none = (text) => `<p class="wb-none">${escHtml(text)}</p>`;
    let html = `<section data-of="reqs">${head('reqs', t('reqs_title'), all.length)}${all.slice(0, REQS).map((q) => this.reqRow(q)).join('') || none(t('reqs_empty'))}</section>`;
    if (bench.board) {
      const { seen } = bench;
      const rows = (seen?.rows || []).filter((x) => ['review', 'blocked', 'ip'].includes(mcStatusKind(x.status)) || DESKS[this.desk(x)]).slice(0, ISSUES);
      const empty = bench.reading ? 'wb_reading' : seen?.at ? 'wb_noneWaits' : 'wb_unread';
      html += `<hr><section data-of="issues">${head('issues', t('wb_issues'), seen?.total)}${rows.map((x) => this.issueRow(x)).join('') || none(t(empty))}</section>`;
    }
    const act = (what, icon, text) => `<button type="button" class="wb-act" data-peek-do="${what}">${wbIcon(icon, 14)}<span>${escHtml(text)}</span></button>`;
    html += `<hr><footer${bench.board ? ' data-of="issues"' : ''}>${act('find', 'search', t('search'))}${act('new', 'plus', t(this.makes === 'issues' ? 'wb_newIssue' : 'reqs_newForm'))}</footer>`;
    const list = $('wbQuick');
    setAttrs(list, { 'aria-label': t('wb_name') });
    setPart(list, html);
  }

  reqRow(q) {
    const { host } = this;
    const { t } = host;
    const c = host.view?.counts.get(q.id) || { done: 0, total: 0 };
    const busy = ['running', 'awaiting', 'error'].filter((k) => c[k]);
    const quiet = t(c.total === 0 ? 'reqs_peekNone' : c.done === c.total ? 'reqs_peekDone' : 'reqs_peekQuiet');
    const state = busy.length ? busy.map((k) => t('reqs_n_' + k, { n: c[k] })).join(host.lang === 'en' ? ', ' : '、') : quiet;
    return `<button type="button" class="wb-qr" data-req-peek="${escHtml(q.id)}" style="${reqStyle(q.color)}" aria-label="${escHtml(t(q.auto ? 'reqs_grpPeekRow' : 'reqs_peekRow', { name: q.name, state }))}">` +
      `${reqSwatch(q)}<span class="wb-name">${escHtml(q.name)}</span>${busy.length ? busy.map((k) => `<span class="wb-dot"><span class="req-dot ${k}"></span>${c[k]}</span>`).join('') : `<small>${escHtml(quiet)}</small>`}</button>`;
  }

  /** What 「新建」 makes: an issue when the board's program can, else a requirement. */
  get makes() { return this.bench.board && this.bench.seen?.create ? 'issues' : 'reqs'; }

  desk(x) { return x.linked && this.host.model?.entities.get(x.linked)?.status; }

  // Its state: what it waits for from the owner, else what goes on at its desk, else where it stands on the board.
  issueRow(x) {
    const { t, lang } = this.host;
    const kind = mcStatusKind(x.status);
    const desk = this.desk(x);
    const waits = { review: 'hot', blocked: 'bad' }[kind];
    const tone = waits || DESKS[desk] || '';
    const state = tone && !waits ? t('status_' + desk) : issueLabel((zh, en) => (lang === 'en' ? en : zh), 'status', x.status);
    return `<button type="button" class="wb-qr" data-issue-peek="${escHtml(x.id)}" aria-label="${escHtml(t('wb_peekIssue', { key: x.key, title: x.title, state: (lang === 'en' ? ': ' : '：') + state }))}">` +
      `${mcStatusIcon(x.status, 15)}<span class="wb-name"><code>${escHtml(x.key)}</code>${escHtml(x.title)}</span><small${tone && ` class="wb-${tone}"`}>${escHtml(state)}</small></button>`;
  }
}
