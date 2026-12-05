// Page controller: data source (logic page over BroadcastChannel, or demo), status bar, hover
// card, click → one-sentence bubble, side panel with "open in Cindy", theme and preferences,
// and the 8 fps loop. Rendering itself lives in render.js.

import { truncateText, formatDuration, formatAgo } from './util.js';
import { makeT, resolveLang } from './i18n.js';
import { buildModel, attentionList, STATUSES } from './model.js';
import { describeEntity, friendlyRequestTitle } from './oneliner.js';
import { buildLayout, layoutSignature, chooseWideScale } from './layout.js';
import { THEMES, themeWithTokens } from './palette.js';
import { Office, TICK_MS, TILE } from './behavior.js';
import { demoSnapshot } from './demo.js';
import { Renderer, pickScale, crispScales } from './render.js';
import { placeCard } from './placement.js';

export const CHANNEL_NAME = 'cindy-office-v1';

/** Light Markdown cleanup for showing a reply as plain text (no HTML is ever rendered). */
export function plainReply(text) {
  return String(text || '')
    .split(/\r?\n/)
    .filter((l) => !/^\s*(```|~~~)/.test(l) && !/^\s*\|?\s*:?-{3,}/.test(l))
    .map((l) =>
      l
        .replace(/^\s{0,3}#{1,6}\s+/, '')
        .replace(/^\s*>\s?/, '')
        .replace(/^\s*[-*+]\s+/, '• ')
        .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
        .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
        .replace(/(\*\*|__|`)/g, ''),
    )
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
const HEARTBEAT_MS = 5000;
const PREF_KEYS = ['xmas', 'demo', 'hideQuiet'];

function $(id) {
  return document.getElementById(id);
}

/**
 * Write HTML only when it differs from what we wrote last time. Reading innerHTML back is not a
 * fair comparison: the browser un-escapes quotes, so text with quotes would be rewritten (and
 * scroll position and focus reset) on every snapshot. Returns true when it wrote.
 */
function setHtml(el, html) {
  if (!el || el.__html === html) return false;
  el.__html = html;
  el.innerHTML = html;
  return true;
}

function isDecember(d) {
  return d.getMonth() === 11;
}

/**
 * Light or dark, the way Cindy means it. Cindy injects `:root { color-scheme: light|dark }` into
 * plugin pages; that is authoritative. `prefers-color-scheme` follows the operating system, not
 * Cindy, so it is only a fallback before the injection lands (and in the standalone preview).
 */
export function detectDark(doc, win) {
  try {
    const cs = String(win.getComputedStyle(doc.documentElement).colorScheme || '').trim();
    if (cs === 'dark') return true;
    if (cs === 'light') return false;
  } catch (_) { /* ignore */ }
  return Boolean(win.matchMedia && win.matchMedia('(prefers-color-scheme: dark)').matches);
}

/** Read the Cindy theme tokens the canvas needs, normalised to #rrggbb where possible. */
export function readTokens(doc, win) {
  const cs = win.getComputedStyle(doc.documentElement);
  const norm = (v) => {
    v = String(v || '').trim();
    if (!v) return '';
    if (/^#[0-9a-f]{6}$/i.test(v)) return v.toLowerCase();
    if (/^#[0-9a-f]{3}$/i.test(v)) return '#' + v.slice(1).split('').map((c) => c + c).join('').toLowerCase();
    const m = v.match(/^rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)$/);
    if (m && (m[4] === undefined || Number(m[4]) === 1)) return '#' + [m[1], m[2], m[3]].map((n) => Number(n).toString(16).padStart(2, '0')).join('');
    return '';
  };
  return {
    surface: norm(cs.getPropertyValue('--panel-bg')) || norm(cs.getPropertyValue('--surface')),
    elevated: norm(cs.getPropertyValue('--surface-elevated')),
    error: norm(cs.getPropertyValue('--error-fg')),
    success: norm(cs.getPropertyValue('--status-success')),
    info: norm(cs.getPropertyValue('--focus-ring')),
    accent: norm(cs.getPropertyValue('--status-bar-accent')),
  };
}

/**
 * What the logic page may send to a view: a snapshot (an object whose sources are objects with
 * item arrays), a result for a request this view made, or a welcome. Anything else is dropped.
 */
export function validLogicMessage(m) {
  if (!m || typeof m !== 'object' || Array.isArray(m)) return false;
  if (m.type === 'welcome') return true;
  if (m.type === 'result') return typeof m.reqId === 'string' && m.reqId.length <= 120;
  if (m.type !== 'snapshot') return false;
  const snap = m.snapshot;
  if (!snap || typeof snap !== 'object' || Array.isArray(snap) || snap.v !== 1) return false;
  for (const k of ['companions', 'projects', 'sessions']) {
    const src = snap[k];
    if (src === undefined || src === null) continue;
    if (typeof src !== 'object' || Array.isArray(src)) return false;
    if (src.items !== undefined && !Array.isArray(src.items)) return false;
  }
  return true;
}

/** The status pill's class: one of a fixed set, never raw data. */
export function pillClass(e) {
  if (e && e.quiet) return 'quiet';
  return e && STATUSES.includes(e.status) ? e.status : 'idle';
}

/** A colour for an inline style: only #rgb / #rrggbb. */
function safeColor(c, fallback = '#888888') {
  return typeof c === 'string' && /^#[0-9a-f]{3}([0-9a-f]{3})?$/i.test(c) ? c : fallback;
}

class Bridge {
  // Talks to the plugin logic page (main.js) over a same-origin BroadcastChannel.
  constructor(onSnapshot, onState) {
    this.viewId = Math.random().toString(36).slice(2) + Date.now().toString(36);
    this.ch = new BroadcastChannel(CHANNEL_NAME);
    this.pending = new Map();
    this.onSnapshot = onSnapshot;
    this.onState = onState;
    this.connected = false;
    this.ch.onmessage = (ev) => this._onMessage(ev.data);
    this.hb = null;
  }
  async start() {
    try {
      await fetch('/wake');
    } catch (_) { /* standalone preview has no /wake */ }
    this._hello();
    this.hb = setInterval(() => this._hello(), HEARTBEAT_MS);
    // Keep nudging until the logic page answers (it may still be booting).
    let tries = 0;
    const nudge = setInterval(() => {
      if (this.connected || ++tries > 40) return clearInterval(nudge);
      if (tries % 8 === 0) fetch('/wake').catch(() => {});
      this._hello();
    }, 400);
  }
  _hello() {
    this.ch.postMessage({ type: 'hello', viewId: this.viewId, visible: document.visibilityState !== 'hidden' });
  }
  stop() {
    clearInterval(this.hb);
    try {
      this.ch.postMessage({ type: 'bye', viewId: this.viewId });
    } catch (_) { /* closing */ }
  }
  request(type, payload, timeoutMs = 15000) {
    const reqId = `${this.viewId}:${Math.random().toString(36).slice(2)}`;
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        this.pending.delete(reqId);
        resolve({ ok: false, error: 'TIMEOUT' });
      }, timeoutMs);
      this.pending.set(reqId, (r) => {
        clearTimeout(timer);
        resolve(r);
      });
      this.ch.postMessage({ type, reqId, viewId: this.viewId, ...payload });
    });
  }
  _onMessage(m) {
    if (!validLogicMessage(m)) return;
    if (m.type === 'snapshot') {
      this.connected = true;
      this.onState('connected');
      this.onSnapshot(m.snapshot);
    } else if (m.type === 'result' && m.reqId && this.pending.has(m.reqId)) {
      const done = this.pending.get(m.reqId);
      this.pending.delete(m.reqId);
      done(m);
    } else if (m.type === 'welcome') {
      this.connected = true;
      this.onState('connected');
    }
  }
}

export class App {
  constructor(opts) {
    this.mode = opts.mode; // 'plugin' | 'standalone'
    this.fixedSnapshot = opts.snapshot || null; // standalone: render a given snapshot instead of demo
    this.lang = 'zh-CN';
    this.t = makeT(this.lang);
    this.prefs = { xmas: true, demo: this.mode === 'standalone', hideQuiet: false };
    this.seatMemory = new Map();
    this.model = null;
    this.layout = null;
    this.office = null;
    this.snapshot = null;
    this.liveSnapshot = null;
    this.demoStart = Date.now();
    this.selectedId = null;
    this.hoverId = null;
    this.bubbles = new Map(); // entity id → { text, until, kind }
    this.lastStatus = new Map();
    this.primed = false;
    this.dark = false;
    this.tick = 0;
    this.timer = null;
    this.visible = true;
    this.renderer = null;
    this.bridge = null;
    this.problemsShown = '';
  }

  async start() {
    this.canvas = $('office');
    this.reducedMotion = Boolean(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    this.renderer = new Renderer(this.canvas);
    await this._loadLang();
    await this._loadPrefs();
    this._applyTheme();
    this._bindUi();
    this._renderBrand();
    this._renderChrome();
    if (this.mode === 'plugin') {
      this.bridge = new Bridge((s) => this._onLive(s), (st) => this._onBridgeState(st));
      this.bridge.start();
      this._showNotice(this.t('loading'));
      window.addEventListener('pagehide', () => this.bridge && this.bridge.stop());
    }
    if (this.fixedSnapshot) {
      this.prefs.demo = false;
      this._ingest(this.fixedSnapshot);
    } else if (this.prefs.demo || this.mode === 'standalone') this._useDemo();
    this._resize();
    this._loop();
  }

  async _loadLang() {
    if (this.mode !== 'plugin') return;
    try {
      const r = await (await fetch('/app-context')).json();
      const ctx = (r && r.context) || {};
      this.lang = resolveLang(ctx.uiLocale || ctx.locale);
      this.t = makeT(this.lang);
      document.documentElement.lang = this.lang;
    } catch (_) { /* keep default */ }
  }

  async _loadPrefs() {
    let stored = {};
    if (this.mode === 'plugin') {
      try {
        stored = (await (await fetch('/kv')).json()) || {};
      } catch (_) { stored = {}; }
    } else {
      try {
        stored = JSON.parse(localStorage.getItem('cindy-office-prefs') || '{}');
      } catch (_) { stored = {}; }
    }
    for (const k of PREF_KEYS) if (typeof stored[k] === 'boolean') this.prefs[k] = stored[k];
    if (this.mode === 'standalone') this.prefs.demo = true;
  }

  async _savePrefs() {
    const data = {};
    for (const k of PREF_KEYS) data[k] = this.prefs[k];
    if (this.mode === 'plugin') {
      try {
        await fetch('/kv', { method: 'PUT', body: JSON.stringify(data) });
      } catch (_) { /* best effort */ }
    } else {
      try {
        localStorage.setItem('cindy-office-prefs', JSON.stringify(data));
      } catch (_) { /* ignore */ }
    }
  }

  _applyTheme() {
    const dark = detectDark(document, window);
    document.documentElement.classList.toggle('theme-dark', dark);
    const tokens = this.mode === 'plugin' ? readTokens(document, window) : {};
    const sig = `${dark}|${tokens.surface}|${tokens.error}|${tokens.success}|${tokens.info}|${tokens.elevated}|${tokens.accent}`;
    if (sig !== this.themeSig || !this.theme) {
      this.themeSig = sig;
      this.dark = dark;
      this.theme = themeWithTokens(THEMES[dark ? 'dark' : 'light'], tokens);
      this.renderer.setTheme(this.theme);
      this._renderBrand();
      this._renderChrome();
    }
    // Wallpaper or desktop background: Cindy makes the page transparent; let it show through.
    if (this.mode === 'plugin') {
      const bg = window.getComputedStyle(document.body).backgroundColor;
      this.renderer.setWallpaper(bg === 'rgba(0, 0, 0, 0)' || bg === 'transparent');
    }
  }

  _bindUi() {
    const mq = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)');
    if (mq && mq.addEventListener) mq.addEventListener('change', () => this._applyTheme());
    // Cindy re-injects its theme CSS without touching the DOM, so a mutation observer would never
    // see it. A hidden probe styled with the host tokens transitions whenever a token changes.
    const probe = $('themeProbe');
    if (probe) {
      probe.addEventListener('transitionrun', () => this._applyTheme());
      probe.addEventListener('transitionend', () => this._applyTheme());
    }
    window.addEventListener('resize', () => this._resize());
    if (window.ResizeObserver) new ResizeObserver(() => this._resize()).observe($('stage'));
    document.addEventListener('visibilitychange', () => {
      this.visible = document.visibilityState !== 'hidden';
      if (this.bridge) this.bridge._hello();
    });
    const c = this.canvas;
    c.addEventListener('mousemove', (ev) => this._onHover(ev));
    c.addEventListener('mouseleave', () => this._setHover(null));
    c.addEventListener('click', (ev) => this._onClick(ev));
    c.addEventListener('keydown', (ev) => this._onKey(ev));
    $('spClose').addEventListener('click', () => this._select(null));
    $('offscreen').addEventListener('click', () => {
      const id = $('offscreen').dataset.target;
      if (id) this._select(id, true);
    });
    $('spOpen').addEventListener('click', () => this._openSelected());
    $('demoToggle').addEventListener('click', () => {
      if (this.mode === 'standalone') return;
      this.prefs.demo = !this.prefs.demo;
      this._savePrefs();
      if (this.prefs.demo) this._useDemo();
      else this._useLive();
      this._renderChrome();
    });
    $('xmasToggle').addEventListener('click', () => {
      this.prefs.xmas = !this.prefs.xmas;
      this._savePrefs();
      this._renderChrome();
      this.renderer.invalidate();
    });
    const setHideQuiet = (on) => {
      this.prefs.hideQuiet = on;
      this._savePrefs();
      if (this.snapshot) this._ingest(this.snapshot);
      this._renderChrome();
    };
    $('quietToggle').addEventListener('click', () => setHideQuiet(!this.prefs.hideQuiet));
    $('quietShow').addEventListener('click', () => setHideQuiet(false));
    $('stats').addEventListener('click', (ev) => {
      const btn = ev.target.closest('[data-stat]');
      if (!btn || !this.model) return;
      const key = btn.getAttribute('data-stat');
      if (key === 'waiting' || key === 'errors') this._cycleAttention(key === 'waiting' ? 'awaiting' : 'error');
      if (key === 'busy') this._cycleStatus('running');
      if (key === 'done') this._cycleStatus('done');
    });
  }

  _useDemo() {
    this.demoStart = Date.now();
    this._ingest(demoSnapshot(0, Date.now()));
  }

  _useLive() {
    if (this.liveSnapshot) this._ingest(this.liveSnapshot);
    else {
      this._ingest({ v: 1, observedAt: Date.now(), companions: { state: 'loading', items: [] }, projects: { state: 'loading', items: [] }, sessions: { state: 'off', items: [] } });
      this._showNotice(this.t('loading'));
    }
  }

  _onLive(snapshot) {
    this.liveSnapshot = snapshot;
    if (!this.prefs.demo) this._ingest(snapshot);
  }

  _onBridgeState(state) {
    if (state === 'connected' && !this.prefs.demo) this._showNotice(null);
  }

  _xmasOn() {
    return this.prefs.xmas && isDecember(new Date());
  }

  /** New data: rebuild the model, re-layout when the team set changed, fire bubbles. */
  _ingest(snapshot) {
    this.snapshot = snapshot;
    const now = Date.now();
    const model = buildModel(snapshot, { now, hideQuiet: this.prefs.hideQuiet });
    this.model = model;
    this._resize(true);
    // Rebuild the floor plan only when the teams or the window changed. A small office is drawn
    // bigger when it fits (see _chooseScale); otherwise the building is as tall as what is in it
    // and a taller window simply shows the page below it.
    const v = this.viewport;
    const teamsSig = layoutSignature(model.teams, 0);
    const viewKey = `${v.cw}x${v.ch}@${v.dpr}`;
    if (!this.layout || teamsSig !== this.teamsSig || viewKey !== this.viewKey) {
      this.teamsSig = teamsSig;
      this.viewKey = viewKey;
      const pick = this._chooseScale(model);
      const next = buildLayout(model.teams, pick.widthTiles, this.seatMemory, { entities: model.entities });
      if (!this.layout || next.signature !== this.layout.signature || pick.scale !== this.scale) {
        this.scale = pick.scale;
        this.widthTiles = pick.widthTiles;
        this.layout = next;
        if (!this.office) {
          this.office = new Office(this.layout, { now, seed: 7 });
          this.office.reduced = this.reducedMotion;
        }
        else this.office.setLayout(this.layout);
        this.renderer.setLayout(this.layout);
        this.renderer.resize(this.layout, this.scale, this.dpr); // canvas size follows the new floor plan
      }
    }
    // Quiet tasks keep their desk but nobody sits there: they get no character at all.
    const present = new Map([...model.entities].filter(([, e]) => !e.quiet));
    this.office.sync(present, now);
    this._noteChanges(model, now);
    this._renderChrome();
    this._renderPanel();
    this._renderProblems(model);
    this._renderMirror(model, now);
    $('empty').hidden = model.entities.size > 0 || !snapshot || (snapshot.companions && snapshot.companions.state === 'loading');
    $('empty').textContent = this.t('noData');
  }

  _noteChanges(model, now) {
    for (const e of model.entities.values()) {
      const prev = this.lastStatus.get(e.id);
      const key = e.status + '|' + (e.reply ? e.reply.createdAt : '') + '|' + (e.interactions[0] ? e.interactions[0].ref : '');
      if (this.primed && prev !== undefined && prev !== key) {
        if (e.status === 'done') this._bubble(e, describeEntity(e, { lang: this._l(), now }), 'done', 9000);
        else if (e.status === 'awaiting') this._bubble(e, describeEntity(e, { lang: this._l(), now }), 'awaiting', 7000);
        else if (e.status === 'error') this._bubble(e, describeEntity(e, { lang: this._l(), now }), 'error', 7000);
      }
      this.lastStatus.set(e.id, key);
    }
    for (const id of [...this.lastStatus.keys()]) if (!model.entities.has(id)) this.lastStatus.delete(id);
    for (const id of [...this.bubbles.keys()]) if (!model.entities.has(id)) this.bubbles.delete(id);
    // A buddy with an unread reply keeps saying its first line until the owner reads it.
    for (const e of model.entities.values()) {
      if (e.kind !== 'companion') continue;
      const b = this.bubbles.get(e.id);
      if (e.unread && e.status === 'done' && e.reply && e.reply.firstLine) {
        if (!b || b.sticky) this.bubbles.set(e.id, { text: describeEntity(e, { lang: this._l(), now }), kind: 'done', until: Infinity, sticky: true });
      } else if (b && b.sticky) this.bubbles.delete(e.id);
    }
    this.primed = true;
  }

  _l() {
    return this.lang === 'en' ? 'en' : 'zh';
  }

  /** Every ~10 s, let one finished character say its last line (one at a time, in turn). */
  _rotateDoneBubble(now) {
    if (!this.model || [...this.bubbles.values()].some((b) => !b.sticky)) return;
    const done = [...this.model.entities.values()].filter((e) => e.status === 'done' && !e.quiet && e.reply && e.reply.firstLine && !this.bubbles.has(e.id));
    if (!done.length) return;
    done.sort((a, b) => (a.id < b.id ? -1 : 1));
    this.doneCursor = ((this.doneCursor ?? -1) + 1) % done.length;
    const e = done[this.doneCursor];
    this._bubble(e, describeEntity(e, { lang: this._l(), now }), 'done', 5000);
  }

  _bubble(e, text, kind, ms) {
    this.bubbles.set(e.id, { text, kind, until: Date.now() + ms });
  }

  /** Room the office has on the page (CSS px) and the device pixel ratio. */
  _viewport() {
    const stage = $('stage');
    const sc = $('scroller');
    return {
      // The scroller's client width excludes a permanently visible scrollbar.
      cw: Math.max(240, sc.clientWidth || stage.clientWidth || 800),
      ch: Math.max(0, sc.clientHeight || stage.clientHeight || 0),
      dpr: window.devicePixelRatio || 1,
    };
  }

  _resize(silent) {
    const v = this._viewport();
    const changed = !this.viewport || v.cw !== this.viewport.cw || v.ch !== this.viewport.ch || v.dpr !== this.viewport.dpr;
    this.viewport = v;
    this.dpr = v.dpr;
    if (changed && !silent && this.model) this._ingest(this.snapshot);
    if (this.layout) this.renderer.resize(this.layout, this.scale, this.dpr);
  }

  /**
   * Pixel scale and width in tiles. By default they follow the window width (pickScale). A small
   * office that fits the window at a larger scale is drawn at that scale instead (bigger, easier
   * to read, no empty half page); large offices keep the default and scroll as before.
   */
  _chooseScale(model) {
    const { cw, ch, dpr } = this.viewport;
    const base = pickScale(cw, dpr);
    const narrow = base.widthTiles < 26;
    if (!ch) return base;
    const trialAt = (w) => buildLayout(model.teams, w, new Map(this.seatMemory), { entities: model.entities });
    if (narrow) {
      // Sidebar: bigger only when the whole office fits.
      for (const s of crispScales(dpr)) {
        if (s <= base.scale) continue;
        const w = Math.floor(cw / (TILE * s));
        if (w < 17 || w >= 26) continue; // keep the sidebar arrangement
        if (trialAt(w).h * TILE * s <= ch) return { scale: s, widthTiles: w };
      }
      return base;
    }
    // Wide: the biggest crisp scale whose first screen shows everyone who is around (rooms, teams
    // with people, the lounge); projects with only empty desks may sit below the fold. When even
    // that does not fit, people are drawn as big as in the sidebar (24 px tiles), no smaller.
    return chooseWideScale(crispScales(dpr), cw, ch, trialAt, TILE) || base;
  }

  _loop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = setInterval(() => this._frame(), TICK_MS);
  }

  _frame() {
    if (!this.visible || !this.office) return;
    const now = Date.now();
    this.tick++;
    if (this.prefs.demo && !this.fixedSnapshot && this.tick % 8 === 0) this._ingest(demoSnapshot(now - this.demoStart, now));
    else if (this.fixedSnapshot && this.tick % 8 === 0) this._ingest({ ...this.fixedSnapshot, observedAt: now });
    if (this.tick % 16 === 0) this._applyTheme(); // fallback: re-check every 2 s
    this.office.tick(now);
    for (const [id, b] of this.bubbles) if (b.until < now) this.bubbles.delete(id);
    if (this.tick % 80 === 40) this._rotateDoneBubble(now);
    this.renderer.draw({
      reduced: this.reducedMotion,
      office: this.office,
      model: this.model,
      tick: this.tick,
      now,
      bubbles: this.bubbles,
      hoverId: this.hoverId,
      selectedId: this.selectedId,
      xmas: this._xmasOn(),
      t: this.t,
      lang: this._l(),
    });
    if (this.hoverId) this._positionHover();
    if (this.tick % 4 === 0) this._updateOffscreen();
  }

  /** "↓ 1 出错 · 2 等你" when people who need you are scrolled out of view; click to jump. */
  _updateOffscreen() {
    const el = $('offscreen');
    if (!el || !this.model || !this.office) return;
    const sc = $('scroller');
    const top = sc.scrollTop;
    const bottom = top + sc.clientHeight - (this._sheetHeight() || 0);
    let below = { error: 0, awaiting: 0, first: null };
    let above = { error: 0, awaiting: 0, first: null };
    for (const e of this.model.entities.values()) {
      if (e.status !== 'awaiting' && e.status !== 'error') continue;
      const a = this.office.actors.get(e.id);
      if (!a || a.screenY == null) continue;
      const y = a.screenY * this.scale;
      const bucket = y > bottom - 20 ? below : y < top + 10 ? above : null;
      if (!bucket) continue;
      bucket[e.status]++;
      if (!bucket.first || e.status === 'error') bucket.first = bucket.first && bucket.first.status === 'error' ? bucket.first : e;
    }
    const pick = below.error + below.awaiting ? { b: below, dir: '↓' } : above.error + above.awaiting ? { b: above, dir: '↑' } : null;
    if (!pick) {
      el.hidden = true;
      return;
    }
    const st = this.theme.status;
    const parts = [];
    if (pick.b.error) parts.push(`<span class="dot" style="background:${safeColor(st.error)}"></span>${Number(pick.b.error)} ${this._esc(this.t('errors'))}`);
    if (pick.b.awaiting) parts.push(`<span class="dot" style="background:${safeColor(st.awaiting)}"></span>${Number(pick.b.awaiting)} ${this._esc(this.t('waiting'))}`);
    const html = `${pick.dir} ${parts.join(' · ')}`;
    setHtml(el, html);
    el.classList.toggle('is-up', pick.dir === '↑');
    el.dataset.target = pick.b.first ? pick.b.first.id : '';
    el.hidden = false;
  }

  _sheetHeight() {
    const p = $('sidepanel');
    if (!p || p.hidden || window.innerWidth > 640) return 0;
    return p.offsetHeight;
  }

  // ── Status bar ──────────────────────────────────────────────────────────────────────────
  _renderBrand() {
    const c = $('brandMark');
    if (!c || !this.renderer) return;
    this.renderer.drawBrand(c);
    $('brandTitle').textContent = this.t('appTitle');
    document.title = this.t('appTitle');
  }

  _renderChrome() {
    const t = this.t;
    const counts = (this.model && this.model.counts) || { teams: 0, companions: 0, busy: 0, waiting: 0, errors: 0, done: 0 };
    const st = (this.theme && this.theme.status) || {};
    // Attention first (waiting, errors), then work in progress, then the headcount.
    const items = [
      { key: 'waiting', label: t('waiting'), n: counts.waiting, ico: 'wait', tip: t('tip_waiting') },
      counts.errors ? { key: 'errors', label: t('errors'), n: counts.errors, ico: 'error', tip: t('tip_errors') } : null,
      { key: 'busy', label: t('busy'), n: counts.busy, ico: 'live', tip: t('tip_busy') },
      counts.done ? { key: 'done', label: t('done'), n: counts.done, ico: 'done', tip: t('tip_done') } : null,
      { key: 'teams', label: t('teams'), n: counts.teams, quiet: true, tip: t('tip_teams') },
      { key: 'companions', label: t('companions'), n: counts.companions, quiet: true, tip: t('tip_companions') },
    ].filter(Boolean);
    const stats = $('stats');
    const sig = items.map((it) => it.key).join(',') + '|' + this._l();
    if (stats.__sig !== sig) {
      // Structure changed (a chip appeared or disappeared, or the language): rebuild, keeping
      // focus on the same chip if it had it.
      const focused = document.activeElement && stats.contains(document.activeElement) ? document.activeElement.getAttribute('data-stat') : null;
      stats.__sig = sig;
      stats.innerHTML = items
        .map((it) => {
          // Same shapes as on the canvas: ? badge, ! diamond, check, and Cindy's breathing dot.
          const ico = it.ico ? `<span class="sico sico-${it.ico}" aria-hidden="true"></span>` : '';
          return `<button type="button" class="stat${it.quiet ? ' is-quiet' : ''}" data-stat="${it.key}">${ico}<span class="stat-label"></span><b></b></button>`;
        })
        .join('');
      if (focused) {
        const b = stats.querySelector(`[data-stat="${focused}"]`);
        if (b) b.focus();
      }
    }
    for (const it of items) {
      const b = stats.querySelector(`[data-stat="${it.key}"]`);
      if (!b) continue;
      const label = b.querySelector('.stat-label');
      const num = b.querySelector('b');
      if (label.textContent !== it.label) label.textContent = it.label;
      if (num.textContent !== String(it.n)) num.textContent = String(it.n);
      if (b.title !== it.tip) b.title = it.tip;
      const aria = `${it.label} ${it.n}`;
      if (b.getAttribute('aria-label') !== aria) b.setAttribute('aria-label', aria);
    }
    const demo = $('demoToggle');
    const demoHtml = `<span class="chip-dot${this.prefs.demo ? ' is-on' : ''}" aria-hidden="true"></span><span class="chip-label">${this._esc(this.prefs.demo ? t('demoOn') : t('demo'))}</span>`;
    setHtml(demo, demoHtml);
    demo.title = this.prefs.demo ? t('demoOn') : t('demo');
    demo.setAttribute('aria-label', demo.title);
    demo.setAttribute('aria-pressed', String(this.prefs.demo));
    demo.hidden = this.mode === 'standalone';
    // "Hide quiet projects": off by default; when on, say how many projects it hides.
    const q = $('quietToggle');
    // An eye (icon-only in the sidebar), struck through while quiet projects are hidden.
    const eye = `<svg class="chip-svg" viewBox="0 0 16 16" aria-hidden="true"><path d="M1.5 8s2.4-4.5 6.5-4.5S14.5 8 14.5 8 12.1 12.5 8 12.5 1.5 8 1.5 8z"/><circle cx="8" cy="8" r="1.9"/>${this.prefs.hideQuiet ? '<path d="M2.5 2.5l11 11"/>' : ''}</svg>`;
    setHtml(q, `${eye}<span class="chip-label">${this._esc(t('hideQuiet'))}</span>`);
    q.setAttribute('aria-pressed', String(this.prefs.hideQuiet));
    q.title = t('hideQuietHint');
    q.setAttribute('aria-label', t('hideQuiet'));
    const hidden = this.prefs.hideQuiet && this.model ? this.model.hiddenTeams : 0;
    const note = $('quietNote');
    note.hidden = !hidden;
    if (hidden) {
      const txt = t('hiddenTeams', { n: hidden });
      if ($('quietNoteText').textContent !== txt) $('quietNoteText').textContent = txt;
      if ($('quietShow').textContent !== t('showQuiet')) $('quietShow').textContent = t('showQuiet');
    }
    const x = $('xmasToggle');
    x.hidden = !isDecember(new Date());
    const flake = '<svg class="chip-svg" viewBox="0 0 16 16" aria-hidden="true"><path d="M8 1.5v13M2.4 4.75l11.2 6.5M2.4 11.25l11.2-6.5M6.2 2.6 8 4.2l1.8-1.6M6.2 13.4 8 11.8l1.8 1.6"/></svg>';
    const xHtml = `${flake}<span class="chip-label">${this._esc(t('xmas'))}</span>`;
    setHtml(x, xHtml);
    x.setAttribute('aria-pressed', String(this.prefs.xmas));
    x.title = `${t('xmas')} · ${t('xmasHint')}`;
    x.setAttribute('aria-label', t('xmas'));
  }

  _renderProblems(model) {
    if (this.prefs.demo) return this._showNotice(null);
    const bad = model.problems.filter((p) => p.state !== 'loading');
    if (!bad.length) {
      if (this.bridge && this.bridge.connected) this._showNotice(null);
      return;
    }
    const denied = bad.find((p) => p.state === 'denied');
    const unsupported = bad.find((p) => p.state === 'unsupported');
    let text;
    if (denied) text = this.t('permissionDenied');
    else if (unsupported) text = this.t('unsupported');
    else text = this.t('partial', { what: [...new Set(bad.map((p) => this.t('source_' + p.source)))].join(this._l() === 'zh' ? '、' : ', ') });
    this._showNotice(text, denied ? this.t('retry') : null);
  }

  async _retry() {
    if (!this.bridge) return;
    this._showNotice(this.t('loading'));
    await this.bridge.request('retry', {}, 30000);
  }

  /** Hidden, screen-reader friendly list of everyone and their status (canvas has no DOM). */
  _renderMirror(model, now) {
    const el = $('srList');
    if (!el) return;
    const t = this.t;
    const order = ['awaiting', 'error', 'running', 'done', 'idle', 'offline'];
    const rows = [...model.entities.values()]
      .sort((a, b) => order.indexOf(a.status) - order.indexOf(b.status))
      .map((e) => `<li>${this._esc((e.kind === 'companion' ? e.name : e.title || t('untitled')) + ' — ' + describeEntity(e, { lang: this._l(), now }))}</li>`)
      .join('');
    setHtml(el, rows);
  }

  _showNotice(text, action) {
    const n = $('notice');
    if (!text) {
      n.hidden = true;
      return;
    }
    n.hidden = false;
    const html = this._esc(text) + (action ? ` <button type="button" class="notice-btn" id="noticeAction">${this._esc(action)}</button>` : '');
    if (setHtml(n, html)) {
      const b = $('noticeAction');
      if (b) b.addEventListener('click', () => this._retry());
    }
  }

  _cycleAttention(status) {
    const list = attentionList(this.model).filter((e) => e.status === status);
    if (!list.length) return;
    const idx = list.findIndex((e) => e.id === this.selectedId);
    const next = list[(idx + 1) % list.length];
    this._select(next.id, true);
  }

  _cycleStatus(status) {
    const list = [...this.model.entities.values()].filter((e) => e.status === status);
    if (!list.length) return;
    const idx = list.findIndex((e) => e.id === this.selectedId);
    this._select(list[(idx + 1) % list.length].id, true);
  }

  // ── Pointer + keyboard ──────────────────────────────────────────────────────────────────
  _eventPos(ev) {
    const r = this.canvas.getBoundingClientRect();
    return { x: ev.clientX - r.left, y: ev.clientY - r.top };
  }

  _onHover(ev) {
    const p = this._eventPos(ev);
    const hit = this.renderer.hitTest(p.x, p.y, this.office);
    this._setHover(hit ? hit.id : null);
    this.canvas.style.cursor = hit ? 'pointer' : 'default';
  }

  _setHover(id) {
    if (id === this.hoverId && !(id && id === this.selectedId)) return;
    this.hoverId = id;
    const card = $('hovercard');
    // The selected person already has the side panel; no need for a card on top of it.
    if (!id || id === this.selectedId || !this.model || !this.model.entities.get(id)) {
      card.hidden = true;
      const leader = $('hcLeader');
      if (leader) leader.hidden = true;
      return;
    }
    card.innerHTML = this._cardHtml(this.model.entities.get(id));
    card.hidden = false;
    this._positionHover();
  }

  /**
   * Keep the hover card off the person it describes: beside them when there is room, else
   * docked to the top or bottom of the visible area (away from them) with a leader line. The
   * person, the marker over their head and their name tag are never covered; if even a compact
   * card cannot avoid them, no card is shown (the name tag above the head still is).
   */
  _positionHover() {
    const card = $('hovercard');
    const leader = $('hcLeader');
    const hide = () => {
      card.hidden = true;
      if (leader) leader.hidden = true;
    };
    const focus = this.hoverId && this.hoverId !== this.selectedId ? this._focusOf(this.hoverId) : null;
    if (!focus) return hide();
    const box = focus.box;
    const stage = $('stage');
    const r = this.canvas.getBoundingClientRect();
    const sr = stage.getBoundingClientRect();
    const pad = 4;
    const target = { x: r.left - sr.left + box.x - pad, y: r.top - sr.top + box.y - pad, w: box.w + 2 * pad, h: box.h + 2 * pad };
    const bounds = { x: 0, y: 0, w: stage.clientWidth, h: stage.clientHeight };
    const anchor = { x: r.left - sr.left + focus.anchor.x, y: r.top - sr.top + focus.anchor.y };
    card.hidden = false;
    let place = null;
    for (const compact of [false, true]) {
      card.classList.toggle('is-compact', compact);
      place = placeCard({ bounds, card: { w: card.offsetWidth || 220, h: card.offsetHeight || 90 }, target, anchor });
      if (place) break;
    }
    if (!place) return hide();
    card.dataset.side = place.side;
    card.style.setProperty('--hc-arrow', place.arrow + 'px');
    card.style.left = place.x + 'px';
    card.style.top = place.y + 'px';
    if (leader) {
      leader.hidden = !place.leader;
      if (place.leader) {
        leader.style.left = place.leader.x + 'px';
        leader.style.top = place.leader.y1 + 'px';
        leader.style.height = Math.max(0, place.leader.y2 - place.leader.y1) + 'px';
      }
    }
  }

  /** Where the canvas shows someone (canvas CSS px): their character, or their empty desk. */
  _focusOf(id) {
    const a = this.office && this.office.actors.get(id);
    if (a) {
      const box = this.renderer.personRect(a);
      return box ? { box, anchor: this.renderer.screenPos(a) } : null;
    }
    const e = this.model && this.model.entities.get(id);
    if (!e || !e.quiet) return null;
    const box = this.renderer.quietBox(id);
    const anchor = this.renderer.quietAnchor(id);
    return box && anchor ? { box, anchor } : null;
  }

  _cardHtml(e) {
    const t = this.t;
    const now = Date.now();
    const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
    const statusKey = e.quiet ? 'status_quiet' : e.unread && e.status === 'done' ? 'status_unread' : `status_${e.status}`;
    const pill = pillClass(e);
    const team = this.model.teams.find((x) => x.id === e.teamId);
    // Tasks and sessions are named by their title, cut short when long (the full title is in
    // the side panel).
    const name = e.kind === 'companion' ? e.name : truncateText(e.title || t('untitled'), 24);
    const doing = e.status === 'running' && e.phase ? t(`phase_${e.phase}`) : '';
    const line = describeEntity(e, { lang: this._l(), now });
    const meta = [];
    if (e.delegatedBy) meta.push(t('via', { name: e.delegatedBy }));
    if (e.inBuddyWorkspace && team) meta.push(t('in_workspace', { name: team.title }));
    if (e.projectName && (!team || team.kind !== 'project')) meta.push(e.projectName);
    else if (team && e.kind !== 'companion') meta.push(this._teamTitle(team));
    if ((e.status === 'awaiting' || e.status === 'error') && e.lastActivityAt && now - e.lastActivityAt > 60000) meta.push(t('hc_waited', { d: formatDuration(now - e.lastActivityAt, this._l()) }));
    else if (e.status === 'running' && e.startedAt) meta.push(`${t('field_since')} ${formatDuration(now - e.startedAt, this._l())}`);
    else if (e.lastActivityAt) meta.push(formatAgo(e.lastActivityAt, now, this._l()));
    return (
      `<div class="hc-head"><span class="hc-name">${esc(name)}</span><span class="hc-kind">${esc(t('kind_' + e.kind))}</span></div>` +
      `<div class="hc-pill"><span class="pill ${pill}">${esc(t(statusKey))}${doing ? ' · ' + esc(doing) : ''}</span></div>` +
      `<div class="hc-line">${esc(line)}</div>` +
      (meta.length ? `<div class="hc-meta">${esc(meta.join(' · '))}</div>` : '')
    );
  }

  _teamTitle(team) {
    const t = this.t;
    if (team.kind === 'companion') return t('team_companion', { name: team.title });
    if (team.kind === 'standalone') return t('team_standalone');
    if (team.kind === 'remote') return t('team_remote', { name: team.title });
    return team.title;
  }

  _onClick(ev) {
    const p = this._eventPos(ev);
    const hit = this.renderer.hitTest(p.x, p.y, this.office);
    if (!hit) {
      this._select(null);
      return;
    }
    const e = this.model.entities.get(hit.id);
    if (!e) return;
    const a = this.office.actors.get(hit.id);
    const label = a && a.activity ? this.t('activity_' + a.activity) : '';
    if (!e.quiet) this._bubble(e, describeEntity(e, { lang: this._l(), now: Date.now(), activityLabel: label }), 'say', 6000);
    this._select(hit.id);
  }

  /** Tab order: desk by desk (top to bottom, left to right), stable while people walk. */
  _navOrder() {
    const L = this.layout;
    const pos = (id) => {
      const e = this.model.entities.get(id);
      const d = L && L.desks.get(e && e.parentId ? e.parentId : id);
      return d ? [d.seat.y, d.seat.x, e && e.parentId ? 1 : 0] : [1e6, 0, 0];
    };
    return [...this.model.entities.keys()]
      .filter((id) => !this.office || this.office.actors.has(id) || this.model.entities.get(id).quiet)
      .map((id) => ({ id, p: pos(id) }))
      .sort((a, b) => a.p[0] - b.p[0] || a.p[1] - b.p[1] || a.p[2] - b.p[2] || (a.id < b.id ? -1 : 1))
      .map((x) => x.id);
  }

  _onKey(ev) {
    if (!this.model) return;
    const ids = this._navOrder();
    if (!ids.length) return;
    if (ev.key === 'Tab' && !ev.shiftKey && this.selectedId !== ids[ids.length - 1]) {
      ev.preventDefault();
      const i = ids.indexOf(this.selectedId);
      this._select(ids[i + 1] || ids[0], true);
    } else if (ev.key === 'Tab' && ev.shiftKey && this.selectedId && this.selectedId !== ids[0]) {
      ev.preventDefault();
      const i = ids.indexOf(this.selectedId);
      this._select(ids[Math.max(0, i - 1)], true);
    } else if (ev.key === 'Enter' && this.selectedId) {
      this._openSelected();
    } else if (ev.key === 'Escape') {
      this._select(null);
    }
  }

  _announce(e) {
    const el = $('srLive');
    if (!el) return;
    const key = e ? `${e.id}|${e.status}` : '';
    if (el.__key === key) return;
    el.__key = key;
    el.textContent = e ? `${e.kind === 'companion' ? e.name : e.title || this.t('untitled')}：${describeEntity(e, { lang: this._l(), now: Date.now() })}` : '';
  }

  _select(id, scroll) {
    this.selectedId = id;
    if (id && id === this.hoverId) $('hovercard').hidden = true;
    if (id && this.model && this.model.entities.get(id)) {
      const e = this.model.entities.get(id);
      const a = this.office && this.office.actors.get(id);
      const label = a && a.activity ? this.t('activity_' + a.activity) : '';
      if (scroll && !e.quiet) this._bubble(e, describeEntity(e, { lang: this._l(), now: Date.now(), activityLabel: label }), 'say', 6000);
      const focus = scroll ? this._focusOf(id) : null;
      if (focus) this._scrollTo(focus.anchor);
    }
    this._renderPanel();
  }

  /** Scroll so a point on the canvas (CSS px) sits in the middle of the visible area. */
  _scrollTo(p) {
    const sc = $('scroller');
    // Centre within the visible area above the bottom sheet (narrow layouts).
    requestAnimationFrame(() => {
      const visible = sc.clientHeight - this._sheetHeight();
      const top = p.y - visible / 2;
      const left = p.x - sc.clientWidth / 2;
      sc.scrollTo({ top: Math.max(0, top), left: Math.max(0, left), behavior: this.reducedMotion ? 'auto' : 'smooth' });
    });
  }

  // ── Side panel ──────────────────────────────────────────────────────────────────────────
  _renderPanel() {
    const panel = $('sidepanel');
    const e = this.selectedId && this.model ? this.model.entities.get(this.selectedId) : null;
    if (!e) {
      panel.hidden = true;
      if (this.selectedId && this.model && !this.model.entities.get(this.selectedId)) this.selectedId = null;
      const spacer = $('sheetSpacer');
      if (spacer) spacer.style.height = '0px';
      this._announce(null);
      return;
    }
    const t = this.t;
    const now = Date.now();
    const wasHidden = panel.hidden;
    panel.hidden = false;
    const team = this.model.teams.find((x) => x.id === e.teamId);
    const setText = (id, s) => {
      const el = $(id);
      if (el.textContent !== s) el.textContent = s;
    };
    setText('spTitle', e.kind === 'companion' ? e.name : e.title || t('untitled'));
    const sub = [t('kind_' + e.kind)];
    if (team && e.kind !== 'companion') sub.push(this._teamTitle(team));
    if (e.delegatedBy) sub.push(t('via', { name: e.delegatedBy }));
    setText('spSub', sub.join(' · '));
    const statusKey = e.quiet ? 'status_quiet' : e.unread && e.status === 'done' ? 'status_unread' : `status_${e.status}`;
    const doing = e.status === 'running' && e.phase ? ' · ' + t(`phase_${e.phase}`) : '';
    const stHtml = `<span class="pill ${pillClass(e)}">${this._esc(t(statusKey) + doing)}</span>`;
    setHtml($('spStatus'), stHtml);
    const a = this.office && this.office.actors.get(e.id);
    const label = a && a.activity ? t('activity_' + a.activity) : '';
    setText('spSay', describeEntity(e, { lang: this._l(), now, activityLabel: label }));
    const rows = [];
    if (e.status === 'running' && e.summary) rows.push([t('field_doing'), this._esc(e.summary)]);
    if (e.status === 'running' && e.phase && e.phaseInferred) rows.push([t('field_doing'), this._esc(t('phase_' + e.phase) + ' ' + t('inferred'))]);
    if (e.status === 'running' && e.startedAt) rows.push([t('field_since'), this._esc(formatDuration(now - e.startedAt, this._l()))]);
    if ((e.status === 'awaiting' || e.status === 'error') && e.lastActivityAt) rows.push([t('field_waiting'), this._esc(formatDuration(now - e.lastActivityAt, this._l()))]);
    if (e.status === 'error' && (e.errorText || e.usageLimit)) rows.push([t('field_error'), `<span class="sp-error-text">${this._esc(e.usageLimit ? t('usage_limit') : truncateText(e.errorText, 160))}</span>`]);
    if (e.lastActivityAt) rows.push([t('field_last'), this._esc(formatAgo(e.lastActivityAt, now, this._l()))]);
    if (e.interactions && e.interactions.length) {
      rows.push([t('field_requests'), '<ul>' + e.interactions.map((r) => { const title = friendlyRequestTitle(r, this._l()); return `<li>${this._esc(t('req_' + (r.kind || 'other')))}${title ? '：' + this._esc(title) : ''}</li>`; }).join('') + '</ul>']);
    }
    if (e.delegatedBy && e.projectName) rows.push([t('field_project'), this._esc(e.projectName)]);
    if (e.kind === 'worker' && e.parentId) {
      const parent = this.model.entities.get(e.parentId);
      if (parent) rows.push([t('field_helping'), this._esc(parent.kind === 'companion' ? parent.name : truncateText(parent.title || t('untitled'), 30))]);
    }
    if (e.kind === 'companion') {
      const delegated = [...this.model.entities.values()].filter((x) => x.teamId === e.teamId && x.id !== e.id && x.delegatedBy);
      if (delegated.length) rows.push([t('field_delegated'), '<ul>' + delegated.map((x) => `<li>${this._esc(truncateText(x.title || t('untitled'), 28))} · ${this._esc(t('status_' + x.status))}</li>`).join('') + '</ul>']);
    }
    if (e.reply && e.reply.text && (e.status === 'done' || e.kind === 'companion')) rows.push([t('field_reply'), `<div class="sp-reply">${this._esc(plainReply(e.reply.text))}</div>`]);
    const workers = [...this.model.entities.values()].filter((x) => x.parentId === e.id);
    if (workers.length) rows.push([t('field_specialists'), '<ul>' + workers.map((w) => `<li>${this._esc(truncateText(w.title || t('kind_worker'), 30))} · ${this._esc(t('status_' + w.status))}</li>`).join('') + (e.workerOverflow ? `<li>${this._esc(t('more_n', { n: e.workerOverflow }))}</li>` : '') + '</ul>']);
    // A buddy's IM / group chats are listed here instead of being drawn as more people.
    if (e.kind === 'companion' && e.sideChats && e.sideChats.length) {
      const chats = e.sideChats.slice(0, 4);
      const more = e.sideChats.length - chats.length;
      rows.push([t('field_chats'), '<ul>' + chats.map((c) => `<li>${this._esc(truncateText(c.title || t('untitled'), 24))} · ${this._esc(t('status_' + c.status))}</li>`).join('') + (more > 0 ? `<li>${this._esc(t('more_n', { n: more }))}</li>` : '') + '</ul>']);
    }
    if (e.device && (!e.device.isSelf || e.status === 'offline')) rows.push([t('field_device'), this._esc(e.device.name + (e.device.online ? '' : ` · ${t('status_offline')}`))]);
    if (e.agentKind) rows.push([t('field_engine'), this._esc(e.agentKind === 'cc' ? 'Claude Code' : e.agentKind === 'codex' ? 'Codex' : e.agentKind)]);
    const html = rows.map(([k, v]) => `<dt>${this._esc(k)}</dt><dd>${v}</dd>`).join('');
    setHtml($('spFields'), html);
    const open = $('spOpen');
    setText('spOpen', t('openInCindy'));
    open.disabled = !e.open;
    if (wasHidden) $('spError').hidden = true;
    this.renderer.drawPortrait($('spPortrait'), e, this.office && this.office.actors.get(e.id));
    this._announce(e);
    this._fitSheet(wasHidden);
  }

  /** Narrow layouts: leave room under the office for the sheet and keep the pick above it. */
  _fitSheet(justOpened) {
    const spacer = $('sheetSpacer');
    const h = this._sheetHeight();
    const want = h ? h + 'px' : '0px';
    if (spacer && spacer.style.height !== want) spacer.style.height = want;
    if (!h || !justOpened) return;
    const focus = this.selectedId ? this._focusOf(this.selectedId) : null;
    if (!focus) return;
    const sc = $('scroller');
    const p = focus.anchor;
    const y = p.y - sc.scrollTop;
    if (y < 24 || y > sc.clientHeight - h - 24) this._scrollTo(p);
  }

  _esc(s) {
    return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  }

  async _openSelected() {
    const e = this.selectedId && this.model ? this.model.entities.get(this.selectedId) : null;
    if (!e || !e.open) return;
    if (this.prefs.demo || !this.bridge) {
      const err = $('spError');
      err.hidden = false;
      err.textContent = this.t('demoNoOpen');
      return;
    }
    const target = { ...e.open };
    if (target.kind === 'companion' && e.status === 'awaiting' && e.interactions[0]) target.interactionRef = e.interactions[0].ref;
    const btn = $('spOpen');
    btn.disabled = true;
    const r = await this.bridge.request('open', { target });
    btn.disabled = false;
    const err = $('spError');
    if (r && r.ok) {
      err.hidden = true;
    } else {
      err.hidden = false;
      err.textContent = this.t('openFailed', { why: (r && (r.message || r.error)) || '?' });
    }
  }
}

/** Entry point used by boot.js (plugin) and the standalone preview. */
export function boot(opts = {}) {
  const app = new App({ mode: opts.mode || 'plugin', snapshot: opts.snapshot || null });
  if (typeof window !== 'undefined') window.CindyOfficeApp = app; // for screenshots and debugging
  const go = () => app.start();
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', go);
  else go();
  return app;
}
