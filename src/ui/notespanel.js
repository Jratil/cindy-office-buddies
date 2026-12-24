// 「便签」 in the whiteboard's details: the owner's notes (office/notes.js), each with a tick and a cross, and a line to write the
// next one. Dragged, or moved with Alt and the arrows, they change their order. What is typed stays while the office goes on.

import { MOTION, appear, playMotion, rowMotion } from './motion.js';
import { escHtml, setAttrs, setPart } from '../workbench/parts.js';
import { NOTES_MAX, NOTE_MAX, cleanNote, openNotes } from '../office/notes.js';

const SLIP = 4; // px a press may move and still be a click

const $ = (id) => document.getElementById(id);
const CROSS = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4.5 4.5l7 7M11.5 4.5l-7 7"/></svg>';
const GRIP = '<svg viewBox="0 0 8 14" aria-hidden="true"><path d="M2 2h.01M6 2h.01M2 7h.01M6 7h.01M2 12h.01M6 12h.01"/></svg>';

export class NotesPanel {
  /** `host`: { notes (office/notes.js), t, reduced, now, demo, say(text), leave() (the focus back to the office) } */
  constructor(host) {
    this.host = host;
    this.drag = null; // { id, el, pointer, y0, rows, from, to, moved }
    this.dropped = false; // the click a drag ends with is none
  }

  bind() {
    const box = $('spNotes');
    const list = $('noteList');
    const line = $('noteNew');
    list.addEventListener('change', (ev) => {
      const id = ev.target.dataset.note;
      if (id) this.tick(id, ev.target.checked);
    });
    list.addEventListener('click', (ev) => {
      const off = ev.target.closest('[data-role="off"]');
      if (this.dropped && ev.detail) ev.preventDefault();
      else if (off) this.remove(off.dataset.note);
      this.dropped = false;
    }, true);
    list.addEventListener('pointerdown', (ev) => this.down(ev));
    list.addEventListener('pointermove', (ev) => this.move(ev));
    list.addEventListener('pointerup', (ev) => this.up(ev));
    list.addEventListener('pointercancel', () => this.up(null));
    $('noteAdd').addEventListener('click', () => this.add());
    line.addEventListener('input', () => this.drawLine());
    box.addEventListener('keydown', (ev) => this.key(ev));
  }

  // ── What it shows ──

  /** Drawn again in place: only what changed, and never what is being typed or dragged. */
  draw() {
    const { host } = this;
    const { t } = host;
    $('spNotes').hidden = false;
    const all = host.notes.list;
    const list = $('noteList');
    if ($('spNotesTitle').textContent !== t('note_title')) $('spNotesTitle').textContent = t('note_title');
    setAttrs(list, { 'aria-label': t('note_title') });
    if (!this.drag?.moved) {
      const grip = all.length > 1 ? `<span class="note-grip" title="${escHtml(t('note_order'))}" aria-hidden="true">${GRIP}</span>` : '';
      setPart(list, all.map((n) => `<li class="note${n.done ? ' is-done' : ''}" data-row="${n.id}">${grip}<label${n.done ? ` title="${escHtml(t('note_goes'))}"` : ''}>` +
        `<input type="checkbox" data-role="tick" data-note="${n.id}"${n.done ? ' checked' : ''}${all.length > 1 ? ' aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown"' : ''}><span>${escHtml(n.text)}</span></label>` +
        `<button type="button" class="icon-btn" data-role="off" data-note="${n.id}" aria-label="${escHtml(t('note_off', { text: n.text }))}">${CROSS}</button></li>`).join(''));
      list.hidden = !all.length;
    }
    this.drawLine();
  }

  drawLine() {
    const { t, notes, demo } = this.host;
    const line = $('noteNew');
    const full = openNotes(notes.list).length >= NOTES_MAX;
    line.disabled = full;
    setAttrs(line, { maxlength: String(NOTE_MAX), placeholder: t(full ? 'note_full' : 'note_new', { n: NOTES_MAX }), 'aria-label': t('note_write'), title: t(demo ? 'note_whereDemo' : 'note_where') });
    const add = $('noteAdd');
    if (add.textContent !== t('note_add')) add.textContent = t('note_add');
    add.hidden = full || !cleanNote(line.value);
  }

  hide() {
    this.up(null);
    $('spNotes').hidden = true;
  }

  /** Other data now: nothing typed for the one shows with the other. */
  reset() {
    this.up(null);
    $('noteNew').value = '';
  }

  write() { $('noteNew').focus(); }

  // ── What it does ──

  /** One change, seen to happen: the rows glide to where they are then. */
  change(op) {
    const moved = $('spNotes').hidden ? null : rowMotion($('noteList'), '.note', (el) => el.dataset.row, this.host.reduced);
    const done = this.host.notes.change(op);
    if (done) moved?.();
    // A new one stands below the rows that were measured.
    if (done && op.kind === 'add') appear([...$('noteList').children].at(-1), 'translateY(5px) scale(.99)', MOTION.row, this.host.reduced);
    return done;
  }

  add() {
    const line = $('noteNew');
    const { host } = this;
    const text = cleanNote(line.value);
    if (text && this.change({ kind: 'add', id: host.notes.newId(), text })) {
      line.value = '';
      host.say(host.t('note_saidNew', { text }));
    }
    this.drawLine();
    // The board is full now: on to what makes room again.
    if (line.disabled) $('noteList').querySelector('[data-role="tick"]')?.focus();
    else line.focus();
  }

  tick(id, on) {
    const { host } = this;
    if (this.change({ kind: 'tick', id, on, now: host.now })) host.say(host.t(on ? 'note_saidDone' : 'note_saidOpen'));
  }

  remove(id) {
    const { host } = this;
    const ids = host.notes.list.map((n) => n.id);
    const at = ids.indexOf(id);
    if (!this.change({ kind: 'remove', id })) return;
    host.say(host.t('note_saidOff'));
    // On to the next one's cross; after the last, to the line.
    (this.el(ids[at + 1] || ids[at - 1], 'off') || $('noteNew')).focus();
  }

  /** `by` places down, or up. */
  shift(id, by) {
    const { host } = this;
    const ids = host.notes.list.map((n) => n.id);
    const to = ids.indexOf(id) + by;
    if (to < 0 || to >= ids.length) return;
    if (this.change({ kind: 'move', id, before: ids[by > 0 ? to + 1 : to] || null })) host.say(host.t('note_saidMoved', { pos: to + 1, n: ids.length }));
  }

  el(id, role) {
    return id ? [...$('noteList').querySelectorAll(`[data-role="${role}"]`)].find((x) => x.dataset.note === id) || null : null;
  }

  key(ev) {
    const line = $('noteNew');
    const id = ev.target.dataset.note;
    if (ev.isComposing) return; // that key is the input method's
    if (id && ev.altKey && (ev.key === 'ArrowUp' || ev.key === 'ArrowDown')) this.shift(id, ev.key === 'ArrowUp' ? -1 : 1);
    else if (ev.key === 'Enter' && ev.target === line) this.add();
    else if (ev.key === 'Escape' && ev.target === line) {
      if (line.value) {
        line.value = '';
        this.drawLine();
      } else this.host.leave();
    } else return;
    ev.preventDefault();
    ev.stopPropagation();
  }

  // ── Dragged into another place ──
  // By mouse a note is taken anywhere but at its controls, by touch at its grip: a finger on the rest scrolls the panel.

  down(ev) {
    this.dropped = false;
    const el = ev.target.closest('.note');
    const rows = [...$('noteList').children];
    if (!el || rows.length < 2 || ev.button !== 0 || ev.target.closest('button, input') || (ev.pointerType === 'touch' && !ev.target.closest('.note-grip'))) return;
    const from = rows.indexOf(el);
    this.drag = { id: el.dataset.row, el, pointer: ev.pointerId, y0: ev.clientY, rows: rows.map((r) => ({ el: r, top: r.offsetTop, h: r.offsetHeight })), from, to: from, moved: false };
  }

  move(ev) {
    const D = this.drag;
    if (!D || D.pointer !== ev.pointerId) return;
    const dy = ev.clientY - D.y0;
    if (!D.moved) {
      if (Math.abs(dy) <= SLIP) return;
      D.moved = true;
      D.el.classList.add('is-lifted');
      try {
        $('noteList').setPointerCapture(ev.pointerId);
      } catch (_) { /* not capturable: it follows as long as the pointer is over the list */ }
    }
    // Past a row once its own edge is over the middle of that one.
    const me = D.rows[D.from];
    const over = (r, i) => (i > D.from ? me.top + me.h + dy > r.top + r.h / 2 : me.top + dy < r.top + r.h / 2);
    const past = D.rows.map((r, i) => (i !== D.from && over(r, i) ? i : -1)).filter((i) => i >= 0);
    D.to = !past.length ? D.from : dy > 0 ? Math.max(...past) : Math.min(...past);
    // The others make room where it would land.
    const gap = D.rows[1].top - D.rows[0].top - D.rows[0].h;
    D.rows.forEach((r, i) => {
      const off = i === D.from ? dy : i > D.from && i <= D.to ? -(me.h + gap) : i < D.from && i >= D.to ? me.h + gap : 0;
      r.el.style.transform = off ? `translateY(${off}px)` : '';
    });
  }

  /** Let go: it glides into its place, or (`null`) back to where it was. */
  up(ev) {
    const D = this.drag;
    if (!D || (ev && ev.pointerId !== D.pointer)) return;
    this.drag = null;
    if (!D.moved) return;
    const was = D.el.getBoundingClientRect().top;
    for (const r of D.rows) r.el.style.transform = '';
    D.el.classList.remove('is-lifted');
    const { host } = this;
    if (ev) {
      this.dropped = true;
      const ids = host.notes.list.map((n) => n.id);
      const rest = ids.filter((id) => id !== D.id);
      if (D.to !== D.from && host.notes.change({ kind: 'move', id: D.id, before: rest[D.to] || null })) host.say(host.t('note_saidMoved', { pos: D.to + 1, n: ids.length }));
    }
    this.draw(); // what came while it was up
    const el = [...$('noteList').children].find((x) => x.dataset.row === D.id);
    if (el) playMotion(el, [{ transform: `translateY(${was - el.getBoundingClientRect().top}px)` }, { transform: 'none' }], MOTION.move, { reduced: host.reduced });
  }
}
