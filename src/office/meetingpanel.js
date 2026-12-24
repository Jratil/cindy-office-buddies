// What the page says about the meeting room (office/meeting.js): its card, its side panel with who is in it, who could be called and who
// said what the last time, and the lines each of them speaks. HTML for app.js.

import { truncateText, formatAgo } from '../shared/util.js';
import { describeEntity } from './oneliner.js';
import { crewsOf, MEET_SAY_MS } from './meeting.js';

const CREWS_SHOWN = 8;

/** What a crew is called: a requirement, group or project by its name, somebody with the work they sent out as theirs. */
export const crewName = (crew, t) => (crew.by === 'buddy' ? t('meet_crew', { name: crew.title }) : crew.title || t('untitled'));

/** The page's side of the stand-ups of one office. `app` gives the model, the words and the bubbles over people. */
export class MeetingRoom {
  constructor(app) {
    this.app = app;
    this.seen = null; // the meeting whose lines are being kept
    this.speaker = null;
    this.last = null; // the one before: { crew, at, lines: [{ id, name, text }] }
    this.lines = [];
    this.said = null; // the last of them, as it is in the bubble
  }

  get current() {
    return this.app.office ? this.app.office.meetings.current : null;
  }

  crews() {
    return crewsOf(this.app.model, this.app.reqView);
  }

  /** After each step of the office: whoever's turn it is says in a line what they are doing. True when something changed for the panel. */
  tick(now) {
    const m = this.current;
    if (m === this.seen && (m ? m.speaker : null) === this.speaker) return false;
    // Their turn is over, and so is their bubble.
    if (this.said && this.app.bubbles.get(this.speaker)?.text === this.said) this.app.bubbles.delete(this.speaker);
    if (m !== this.seen) {
      if (this.seen && this.lines.length) this.last = { crew: this.seen.crew, at: now, lines: this.lines };
      this.seen = m;
      this.lines = [];
      this.said = null;
    }
    this.speaker = m ? m.speaker : null;
    const e = this.speaker && this.app.model ? this.app.model.entities.get(this.speaker) : null;
    if (e) {
      const text = describeEntity(e, { lang: this.app._l(), now });
      const name = this.app._nameOf(e);
      this.lines.push({ id: e.id, name, text });
      this.said = this.app.t('meet_line', { name: truncateText(name, 10), text });
      this.app._bubble(e, this.said, 'say', MEET_SAY_MS, now);
    }
    return true;
  }

  /** Calls the crew with this id together, instead of the meeting under way. */
  call(id, now) {
    const crew = this.crews().find((c) => c.id === id);
    return Boolean(crew && this.app.office && this.app.office.meetings.start(crew, now, true));
  }

  /** For the sign on the glass, the light of the display and the bubble (office/render.js), or null with nobody there. */
  shown() {
    const m = this.current;
    if (!m || !this.app.model) return null;
    if (this.showOf !== m || this.showModel !== this.app.model) {
      const { entities } = this.app.model;
      this.show = { title: crewName(m.crew, this.app.t), colour: m.crew.colour, lead: m.crew.lead, people: m.crew.members.map((id) => entities.get(id)).filter(Boolean) };
      this.showOf = m;
      this.showModel = this.app.model;
    }
    this.show.said = this.said;
    return this.show;
  }

  /** One sentence: who meets, or what the room is for. */
  say() {
    const { t, model } = this.app;
    const m = this.current;
    if (!m) return t('meet_say_free');
    const name = crewName(m.crew, t);
    const e = m.speaker && model.entities.get(m.speaker);
    return e ? t('meet_say_talk', { name, who: this.app._nameOf(e) }) : t(m.phase === 'gather' ? 'meet_say_gather' : 'meet_say_close', { name });
  }

  cardHtml() {
    const { t } = this.app;
    const esc = (v) => this.app._esc(v);
    return `<div class="hc-head"><span class="hc-name">${esc(t('meet_room'))}</span><span class="hc-kind">${esc(t(this.current ? 'meet_on' : 'meet_free'))}</span></div>` +
      `<div class="hc-line">${esc(this.say())}</div><div class="hc-meta">${esc(t('meet_hint'))}</div>`;
  }

  /** The crews that could be called, each with how many it has and its button; one that cannot come now says why. */
  _crewsHtml() {
    const { t, model, office } = this.app;
    const esc = (v) => this.app._esc(v);
    const all = this.crews();
    if (!all.length) return `<span class="sp-none">${esc(t('meet_none'))}</span>`;
    const row = (crew) => {
      const people = crew.members.map((id) => model.entities.get(id));
      const count = (test) => people.filter(test).length;
      const parts = [t('meet_n', { n: people.length })];
      const busy = count((e) => e.status === 'running');
      const wait = count((e) => e.status === 'awaiting' || e.status === 'error');
      if (busy) parts.push(t('meet_busy', { n: busy }));
      if (wait) parts.push(t('meet_wait', { n: wait }));
      const here = this.current && this.current.crew.id === crew.id;
      const free = office.meetings.wouldCome(crew).length;
      const action = here ? `<span class="sp-none">${esc(t('meet_on'))}</span>` : free >= 2 ? `<button type="button" class="secondary is-small" data-meet="${esc(crew.id)}">${esc(t('meet_call'))}</button>` : `<span class="sp-none">${esc(t(free ? 'meet_few' : 'meet_nobody'))}</span>`;
      return `<li><span class="meet-crew"><b>${esc(truncateText(crewName(crew, t), 24))}</b><span>${esc([t('meet_kind_' + (crew.by || crew.kind)), ...parts].join(' · '))}</span></span>${action}</li>`;
    };
    return `<ul class="meet-crews">${all.slice(0, CREWS_SHOWN).map(row).join('')}${all.length > CREWS_SHOWN ? `<li class="sp-none">${esc(t('more_n', { n: all.length - CREWS_SHOWN }))}</li>` : ''}</ul>`;
  }

  /** The side panel's rows: [name, html]. */
  rows(now) {
    const { t, model } = this.app;
    const esc = (v) => this.app._esc(v);
    const pick = (id, name) => (model.entities.has(id) ? `<button type="button" class="sp-pick" data-pick="${esc(id)}">${esc(truncateText(name, 28))}</button>` : esc(truncateText(name, 28)));
    const said = (lines) => `<ul class="sp-picks">${lines.map((l) => `<li>${pick(l.id, l.name)}${l.text ? ` · ${esc(l.text)}` : ''}</li>`).join('')}</ul>`;
    const rows = [];
    const m = this.current;
    if (m) {
      const texts = new Map(this.lines.map((l) => [l.id, l.text]));
      const here = [...m.chairs.keys()].map((id) => ({ id, name: this.app._nameOf(model.entities.get(id) || {}), text: texts.get(id) || '' }));
      rows.push([t('meet_f_here'), said(here)]);
    } else if (this.last) {
      rows.push([t('meet_f_last'), `<div class="meet-last"><b>${esc(crewName(this.last.crew, t))}</b> · ${esc(formatAgo(this.last.at, now, this.app._l()))}<button type="button" class="req-text-btn" data-meet-copy="true">${esc(t('meet_copy'))}</button></div>${said(this.last.lines)}`]);
    }
    rows.push([t('meet_f_crews'), this._crewsHtml()]);
    return rows;
  }

  /** The last meeting as text, a line for each. */
  notes() {
    if (!this.last) return '';
    return [crewName(this.last.crew, this.app.t), ...this.last.lines.map((l) => `- ${l.name}${this.app._l() === 'zh' ? '：' : ': '}${l.text}`)].join('\n');
  }
}
