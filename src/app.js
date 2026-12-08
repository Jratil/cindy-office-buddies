// Page controller: data source (logic page over BroadcastChannel, or demo), status bar, hover
// card, click → one-sentence bubble, side panel with "open in Cindy", theme and preferences,
// and the 8 fps loop. Rendering itself lives in render.js.

import { truncateText, formatDuration, formatAgo, isDecember, xmasOn } from './util.js';
import { makeT, resolveLang, hasString } from './i18n.js';
import { buildModel, attentionList, STATUSES } from './model.js';
import { describeEntity, friendlyRequestTitle } from './oneliner.js';
import { buildLayout, layoutSignature, officeStyle } from './layout.js';
import { THEMES, themeWithTokens } from './palette.js';
import { Office, TICK_MS, TILE } from './behavior.js';
import { demoSnapshot } from './demo.js';
import { Renderer, pickScale, blockName } from './render.js';
import { placeCard } from './placement.js';
import { validateOrder, rememberOrder, moveInTier, moveNextTo, rowOutcome, tierOfKey, tierPosition } from './arrange.js';
import { TIP_FOR, chipTip, statTip, placeTip } from './tips.js';
import { planHelpers } from './helpers.js';
import { updateKv, pageLocks } from './kvstore.js';

export const CHANNEL_NAME = 'office-buddies-v1';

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
// One-time notes, kept by id once shown; only these ids are stored.
const NEWS_IDS = ['openPlan'];

function validSeen(x) {
  return Array.isArray(x) ? NEWS_IDS.filter((id) => x.includes(id)) : [];
}

/**
 * The one-time note to show when the office opens, if any: the new office style (owner,
 * 2026-12-08: "选过的用户能在进去后提示有新样式吗，只提示一次，类似引导的功能"), in Cindy (not in the
 * standalone preview), until it has been shown once.
 */
export function newsToShow(prefs, mode) {
  return mode === 'plugin' && !validSeen(prefs && prefs.seen).includes('openPlan') ? 'openPlan' : null;
}

/**
 * The owner's saved preferences read back over `defaults`, every value checked (anything odd keeps
 * the default): the three switches, the order of rooms and areas (arrange.js), the language once
 * picked, and the office style (officeStyle(): the open plan unless 'rooms' was picked) with
 * `styleChosen`, whether the owner ever picked one with the switch, and the one-time notes
 * already shown (`seen`).
 */
export function prefsFromStore(stored, defaults) {
  const s = stored && typeof stored === 'object' ? stored : {};
  const prefs = { ...defaults };
  for (const k of PREF_KEYS) if (typeof s[k] === 'boolean') prefs[k] = s[k];
  // Only well-formed block keys (short hashes, no paths), at most 100 of them.
  prefs.order = validateOrder(s.order);
  prefs.lang = s.lang === 'zh-CN' || s.lang === 'en' ? s.lang : null;
  prefs.style = officeStyle(s.style);
  prefs.styleChosen = s.style === 'open' || s.style === 'rooms';
  prefs.seen = validSeen(s.seen);
  return prefs;
}

/**
 * What is saved: the switches, the order, the language once picked (not picked: follow Cindy) and
 * the office style only once the owner has picked one with the switch (owner, 2026-12-08: the open
 * plan became the default; had the style been saved for everyone, those who never chose would
 * have kept the old one), so a change of the default reaches everyone who has not chosen.
 */
export function prefsToStore(prefs) {
  const data = {};
  for (const k of PREF_KEYS) data[k] = prefs[k];
  data.order = validateOrder(prefs.order);
  data.lang = prefs.lang || undefined;
  if (prefs.styleChosen) data.style = officeStyle(prefs.style);
  const seen = validSeen(prefs.seen);
  if (seen.length) data.seen = seen;
  return data;
}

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
    // Three switches, the owner's order of blocks (arrange.js), the interface language the owner
    // picked (null: follow Cindy) and the office style (the open plan until the owner picks one);
    // nothing else is saved (prefsToStore).
    this.prefs = { xmas: true, demo: this.mode === 'standalone', hideQuiet: false, order: [], lang: null, style: 'open', styleChosen: false, seen: [] };
    // Arrange mode: picked block, the drag in progress and where it would land.
    this.arrange = { on: false, sel: null, drag: null, drop: null };
    this.tipId = null; // the top-bar switch whose tip is showing
    this.tipTimer = 0;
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
    await this._loadPrefs();
    await this._loadLang();
    this._applyTheme();
    this._bindUi();
    this._renderBrand();
    this._renderStatic();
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
    // The new office style, said once, a moment after the office shows.
    if (newsToShow(this.prefs, this.mode)) this.newsTimer = setTimeout(() => this._showStyleNews(), 1500);
  }

  /**
   * The interface language: the one the owner picked with the language switch, else Cindy's
   * (the standalone preview: `?lang=en`, else Chinese).
   */
  async _loadLang() {
    let auto = 'zh-CN';
    if (this.mode === 'plugin') {
      try {
        const r = await (await fetch('/app-context')).json();
        const ctx = (r && r.context) || {};
        auto = resolveLang(ctx.uiLocale || ctx.locale);
      } catch (_) { /* keep the default */ }
    } else {
      const q = typeof location !== 'undefined' ? new URLSearchParams(location.search).get('lang') : null;
      if (q) auto = resolveLang(q);
    }
    this.autoLang = auto;
    this.lang = this.prefs.lang || auto;
    this._applyLang();
  }

  _applyLang() {
    this.t = makeT(this.lang);
    document.documentElement.lang = this.lang;
  }

  /** The language switch: everything on screen changes at once, and the choice is remembered. */
  _setLang(lang) {
    if (lang !== 'zh-CN' && lang !== 'en') return;
    this.prefs.lang = lang;
    this._savePrefs();
    if (lang === this.lang) return;
    this.lang = lang;
    this._applyLang();
    // Bubbles were written in the old language; cards and tips are rebuilt when next shown.
    this.bubbles.clear();
    this._setHover(null);
    if (this.tipId) this._hideTip(this.tipId);
    this._renderBrand();
    this._renderStatic();
    const now = Date.now();
    if (this.prefs.demo && !this.fixedSnapshot) this._ingest(demoSnapshot(now - this.demoStart, now, this._l()));
    else if (this.snapshot) this._ingest(this.snapshot);
    this._renderChrome();
    this._paint();
    this._say(this.t('langChanged', { name: this.t('langName') }));
  }

  /** Labels written in the page's markup (for screen readers), in the interface language. */
  _renderStatic() {
    const set = (id, attr, v) => {
      const el = $(id);
      if (el && el.getAttribute(attr) !== v) el.setAttribute(attr, v);
    };
    set('office', 'aria-label', this.t('a11y_canvas'));
    set('srList', 'aria-label', this.t('a11y_staff'));
    set('stats', 'aria-label', this.t('a11y_summary'));
    set('spClose', 'aria-label', this.t('a11y_close'));
  }

  async _loadPrefs() {
    let stored = {};
    if (this.mode === 'plugin') {
      try {
        stored = (await (await fetch('/kv')).json()) || {};
      } catch (_) { stored = {}; }
    } else {
      try {
        stored = JSON.parse(localStorage.getItem('office-buddies-prefs') || '{}');
      } catch (_) { stored = {}; }
    }
    this.prefs = prefsFromStore(stored, this.prefs);
    if (this.mode === 'standalone') this.prefs.demo = true;
  }

  async _savePrefs() {
    const data = prefsToStore(this.prefs);
    if (this.mode === 'plugin') {
      // The same /kv object also keeps the logic page's "who sent this task" results: change only
      // these fields, under the lock the plugin's pages share.
      try {
        await updateKv(data, { fetchFn: (...a) => fetch(...a), locks: pageLocks() });
      } catch (_) { /* best effort */ }
    } else {
      try {
        localStorage.setItem('office-buddies-prefs', JSON.stringify(data));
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
    window.addEventListener('resize', () => {
      this._resize();
      this._fitTopbar();
      if (this.tipId) this._placeTip();
      if (this.newsOpen) this._placeStyleNews();
    });
    if (window.ResizeObserver) new ResizeObserver(() => this._resize()).observe($('stage'));
    document.addEventListener('visibilitychange', () => {
      this.visible = document.visibilityState !== 'hidden';
      if (this.bridge) this.bridge._hello();
    });
    const c = this.canvas;
    c.addEventListener('mousemove', (ev) => this._onHover(ev));
    c.addEventListener('mouseleave', () => {
      this._setHover(null);
      this._hideLabelTip();
    });
    $('scroller').addEventListener('scroll', () => this._hideLabelTip(), { passive: true });
    c.addEventListener('click', (ev) => this._onClick(ev));
    c.addEventListener('keydown', (ev) => this._onKey(ev));
    // Dragging only happens in arrange mode; outside it these do nothing.
    c.addEventListener('pointerdown', (ev) => this._onPointerDown(ev));
    c.addEventListener('pointermove', (ev) => this._onPointerMove(ev));
    c.addEventListener('pointerup', (ev) => this._onPointerUp(ev));
    c.addEventListener('pointercancel', (ev) => this._onPointerCancel(ev));
    c.addEventListener('lostpointercapture', (ev) => this._onPointerCancel(ev));
    $('arrangeToggle').addEventListener('click', () => this._setArrange(!this.arrange.on));
    $('arrangeDone').addEventListener('click', () => this._setArrange(false));
    $('arrangeReset').addEventListener('click', () => this._resetOrder());
    this._bindTips();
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
      // Another set of people, not people arriving: start a fresh office so everyone is already
      // at their desk or in the lounge (as on first open), instead of all walking in at the door.
      this._freshOffice();
      if (this.prefs.demo) this._useDemo();
      else this._useLive();
      this._renderChrome();
    });
    $('styleNewsOk').addEventListener('click', () => this._closeStyleNews());
    // A click anywhere else closes the note too (the switch itself switches and closes it).
    document.addEventListener('pointerdown', (ev) => {
      if (this.newsOpen && !$('styleNews').contains(ev.target) && !$('styleToggle').contains(ev.target)) this._closeStyleNews();
    }, true);
    $('styleToggle').addEventListener('click', () => {
      this._closeStyleNews();
      this.prefs.style = this.prefs.style === 'open' ? 'rooms' : 'open';
      this.prefs.styleChosen = true; // from now on the owner's choice is kept
      this._savePrefs();
      // Another floor plan: a fresh office (everyone already at a desk or in the lounge, as on
      // first open), like switching to demo data, instead of the whole cast walking across.
      this._freshOffice();
      if (this.snapshot) this._ingest(this.snapshot);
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
    $('langToggle').addEventListener('click', () => this._setLang(this.lang === 'en' ? 'zh-CN' : 'en'));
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

  /** Forget who is where (switching between real and demo data): the next snapshot places everyone. */
  _freshOffice() {
    this.office = null;
    this.layout = null;
    this.seatMemory = new Map();
    this.helpers = null;
    this.bubbles.clear();
    this.lastStatus.clear();
    this.primed = false; // no "just finished" bubbles for the whole new cast
    this._select(null);
    this._setHover(null);
  }

  _useDemo() {
    this.demoStart = Date.now();
    this._ingest(demoSnapshot(0, Date.now(), this._l()));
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
    return xmasOn(this.prefs.xmas, new Date());
  }

  /** New data: rebuild the model, re-layout when the team set changed, fire bubbles. */
  _ingest(snapshot) {
    this.snapshot = snapshot;
    const now = Date.now();
    const model = buildModel(snapshot, { now, hideQuiet: this.prefs.hideQuiet });
    this.model = model;
    this._resize(true);
    // Rebuild the floor plan only when the teams, the window or the owner's order changed. The
    // building is as tall as what is in it; a taller window simply shows the page below it.
    const v = this.viewport;
    const teamsSig = layoutSignature(model.teams, 0, this.prefs.order) + '|' + this.prefs.style;
    const viewKey = `${v.cw}x${v.ch}@${v.dpr}`;
    if (!this.layout || teamsSig !== this.teamsSig || viewKey !== this.viewKey) {
      this.teamsSig = teamsSig;
      this.viewKey = viewKey;
      const pick = this._chooseScale();
      const next = buildLayout(model.teams, pick.widthTiles, this.seatMemory, { entities: model.entities, order: this.prefs.order, style: this.prefs.style });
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
    // The floor plan is rebuilt only when the people change, so its areas still hold the teams of
    // that moment: give them the latest ones (a renamed buddy or project, or the language switch
    // changing the demo's names, shows at once on plaques and name chips).
    if (this.layout) {
      const byId = new Map(model.teams.map((tm) => [tm.id, tm]));
      for (const z of this.layout.zones) if (z.teamId && byId.has(z.teamId)) z.team = byId.get(z.teamId);
    }
    if (this.arrange.sel && !this.layout.order.includes(this.arrange.sel)) this.arrange.sel = null;
    // Helpers: as many sit as there are stools beside the desk they help; the rest fold into a
    // "+N" badge and get no character (they never wait at the door).
    this.helpers = planHelpers(model.entities, this.layout.desks, this.helpers ? this.helpers.seated : new Set());
    const folded = new Set([...this.helpers.folded.values()].flat().map((w) => w.id));
    // Quiet tasks keep their desk but nobody sits there: they get no character at all.
    const present = new Map([...model.entities].filter(([id, e]) => !e.quiet && !folded.has(id)));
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
   * Pixel scale and width in tiles: the tile size is fixed for the screen and only the number of
   * tiles across follows the window, so widening the window re-wraps the plan instead of
   * zooming it (owner's request, 2026-12-05; the earlier "draw a small office bigger" rule made
   * wider windows look like a zoom with fewer rooms per row).
   */
  _chooseScale() {
    // One tile size per screen (see pickScale): a wider window only gets more tiles across.
    const { cw, dpr } = this.viewport;
    return pickScale(cw, dpr);
  }

  _loop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = setInterval(() => this._frame(), TICK_MS);
  }

  _frame() {
    if (!this.visible || !this.office) return;
    const now = Date.now();
    this.tick++;
    if (this.prefs.demo && !this.fixedSnapshot && this.tick % 8 === 0) this._ingest(demoSnapshot(now - this.demoStart, now, this._l()));
    else if (this.fixedSnapshot && this.tick % 8 === 0) this._ingest({ ...this.fixedSnapshot, observedAt: now });
    if (this.tick % 16 === 0) this._applyTheme(); // fallback: re-check every 2 s
    this.office.tick(now);
    for (const [id, b] of this.bubbles) if (b.until < now) this.bubbles.delete(id);
    if (this.tick % 80 === 40) this._rotateDoneBubble(now);
    this._paint(now);
    if (this.hoverId) this._positionHover();
    if (this.tick % 4 === 0) this._updateOffscreen();
  }

  /** Draw the current state (every frame, and right away while dragging in arrange mode). */
  _paint(now = Date.now()) {
    if (!this.office || !this.renderer) return;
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
      arrange: this.arrange,
      helpers: this.helpers,
    });
  }

  _paintSoon() {
    if (this.paintQueued) return;
    this.paintQueued = true;
    requestAnimationFrame(() => {
      this.paintQueued = false;
      this._paint();
    });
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
    const count = (key, n) => this._esc(this.t(n === 1 ? key + '_one' : key, { n: Number(n) }));
    if (pick.b.error) parts.push(`<span class="dot" style="background:${safeColor(st.error)}"></span>${count('off_errors', pick.b.error)}`);
    if (pick.b.awaiting) parts.push(`<span class="dot" style="background:${safeColor(st.awaiting)}"></span>${count('off_waiting', pick.b.awaiting)}`);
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
      { key: 'waiting', label: t('waiting'), n: counts.waiting, ico: 'wait' },
      counts.errors ? { key: 'errors', label: t('errors'), n: counts.errors, ico: 'error' } : null,
      { key: 'busy', label: t('busy'), n: counts.busy, ico: 'live' },
      counts.done ? { key: 'done', label: t('done'), n: counts.done, ico: 'done' } : null,
      { key: 'teams', label: t('teams'), n: counts.teams, quiet: true },
      { key: 'companions', label: t('companions'), n: counts.companions, quiet: true },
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
          return `<button type="button" class="stat${it.quiet ? ' is-quiet' : ''}" data-stat="${it.key}" data-tip="tip-stat-${it.key}" aria-describedby="tip-stat-${it.key}">${ico}<span class="stat-label"></span><b></b></button>`;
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
      const aria = `${it.label} ${it.n}`;
      if (b.getAttribute('aria-label') !== aria) b.setAttribute('aria-label', aria);
    }
    // Top-bar switches. No native `title` (Cindy does not always show it, and it would sit on
    // top of the page's own tip): each one has a drawn tip (tips.js) that says what it does.
    const demo = $('demoToggle');
    const demoHtml = `<span class="chip-dot${this.prefs.demo ? ' is-on' : ''}" aria-hidden="true"></span><span class="chip-label">${this._esc(this.prefs.demo ? t('demoOn') : t('demo'))}</span>`;
    setHtml(demo, demoHtml);
    demo.setAttribute('aria-label', t('demo'));
    demo.setAttribute('aria-pressed', String(this.prefs.demo));
    demo.hidden = this.mode === 'standalone';
    // Arrange: four arrows, the usual "move" sign.
    const ar = $('arrangeToggle');
    const move = '<svg class="chip-svg" viewBox="0 0 16 16" aria-hidden="true"><path d="M8 1.75v12.5M1.75 8h12.5M6.1 3.65 8 1.75l1.9 1.9M6.1 12.35 8 14.25l1.9-1.9M3.65 6.1 1.75 8l1.9 1.9M12.35 6.1 14.25 8l-1.9 1.9"/></svg>';
    setHtml(ar, `${move}<span class="chip-label">${this._esc(t('arrange'))}</span>`);
    ar.setAttribute('aria-pressed', String(this.arrange.on));
    ar.setAttribute('aria-label', t('arrange'));
    const bar = $('arrangeBar');
    bar.hidden = !this.arrange.on;
    if (this.arrange.on) {
      const setText = (id, s) => {
        if ($(id).textContent !== s) $(id).textContent = s;
      };
      setText('arrangeText', t('arrangeBar'));
      setText('arrangeKeys', t('arrangeKeys'));
      setText('arrangeReset', t('arrangeReset'));
      setText('arrangeDone', t('arrangeDone'));
      $('arrangeReset').disabled = !this.prefs.order.length;
    }
    // "Hide quiet projects": off by default; when on, say how many projects it hides.
    const q = $('quietToggle');
    // An eye (icon-only in the sidebar), struck through while quiet projects are hidden.
    const eye = `<svg class="chip-svg" viewBox="0 0 16 16" aria-hidden="true"><path d="M1.5 8s2.4-4.5 6.5-4.5S14.5 8 14.5 8 12.1 12.5 8 12.5 1.5 8 1.5 8z"/><circle cx="8" cy="8" r="1.9"/>${this.prefs.hideQuiet ? '<path d="M2.5 2.5l11 11"/>' : ''}</svg>`;
    setHtml(q, `${eye}<span class="chip-label">${this._esc(t('hideQuiet'))}</span>`);
    q.setAttribute('aria-pressed', String(this.prefs.hideQuiet));
    q.setAttribute('aria-label', t('hideQuiet'));
    const hidden = this.prefs.hideQuiet && this.model ? this.model.hiddenTeams : 0;
    const note = $('quietNote');
    note.hidden = !hidden;
    if (hidden) {
      const txt = t('hiddenTeams', { n: hidden });
      if ($('quietNoteText').textContent !== txt) $('quietNoteText').textContent = txt;
      if ($('quietShow').textContent !== t('showQuiet')) $('quietShow').textContent = t('showQuiet');
    }
    // Office style: an open floor plan (on) or a room for each buddy (off).
    const so = $('styleToggle');
    const plan = '<svg class="chip-svg" viewBox="0 0 16 16" aria-hidden="true"><rect x="1.75" y="2.25" width="12.5" height="11.5" rx="1.5"/><path d="M4.25 6.25h2.5M9.25 6.25h2.5M4.25 10.25h2.5M9.25 10.25h2.5"/></svg>';
    setHtml(so, `${plan}<span class="chip-label">${this._esc(t('openPlan'))}</span>`);
    so.setAttribute('aria-pressed', String(this.prefs.style === 'open'));
    so.setAttribute('aria-label', t('openPlan'));
    const x = $('xmasToggle');
    x.hidden = !isDecember(new Date());
    const flake = '<svg class="chip-svg" viewBox="0 0 16 16" aria-hidden="true"><path d="M8 1.5v13M2.4 4.75l11.2 6.5M2.4 11.25l11.2-6.5M6.2 2.6 8 4.2l1.8-1.6M6.2 13.4 8 11.8l1.8 1.6"/></svg>';
    const xHtml = `${flake}<span class="chip-label">${this._esc(t('xmas'))}</span>`;
    setHtml(x, xHtml);
    x.setAttribute('aria-pressed', String(this.prefs.xmas));
    x.setAttribute('aria-label', t('xmas'));
    // Language: a globe with the current language (just "中" / "EN" in narrow windows).
    const lg = $('langToggle');
    const globe = '<svg class="chip-svg" viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="6.25"/><path d="M1.75 8h12.5M8 1.75c1.9 1.8 2.8 3.9 2.8 6.25S9.9 12.45 8 14.25M8 1.75C6.1 3.55 5.2 5.65 5.2 8s.9 4.45 2.8 6.25"/></svg>';
    setHtml(lg, `${globe}<span class="chip-code" aria-hidden="true">${this._esc(t('langShort'))}</span><span class="chip-label">${this._esc(t('langName'))}</span>`);
    lg.setAttribute('aria-label', `${t('lang')}: ${t('langName')}`);
    this._renderTips(hidden);
    this._fitTopbar();
  }

  /**
   * When the counters and the switches do not fit on one line, the counters get a line of their
   * own under the title and the switches (instead of the switches wrapping alone to the right).
   * Narrow windows (sidebar) always use that layout, from the stylesheet.
   */
  _fitTopbar() {
    const tb = $('topbar');
    const brand = tb && tb.querySelector('.brand');
    if (!brand) return;
    tb.classList.remove('is-split');
    if (window.innerWidth <= 640) return;
    if ($('tools').getBoundingClientRect().top > brand.getBoundingClientRect().top + 8) tb.classList.add('is-split');
  }

  // ── Tips for the top bar (switches and counters) ───────────────────────────────────────────
  // Every switch and counter carries data-tip / aria-describedby naming its tip element; the tip
  // is drawn by the page (no native title), shown after 0.3 s on hover or at once on keyboard
  // focus, and hidden on leave, blur or Esc.
  _tipState(hidden) {
    return {
      hideQuiet: this.prefs.hideQuiet,
      hidden: hidden ?? (this.prefs.hideQuiet && this.model ? this.model.hiddenTeams : 0),
      xmas: this.prefs.xmas,
      demo: this.prefs.demo,
      open: this.prefs.style === 'open',
      arranging: this.arrange.on,
      arranged: this.prefs.order.length > 0,
    };
  }

  _tipHtml(tip) {
    return (
      `<div class="tip-title">${this._esc(tip.title)}</div>` +
      (tip.body ? `<div class="tip-body">${this._esc(tip.body)}</div>` : '') +
      (tip.now ? `<div class="tip-now">${this._esc(tip.now)}</div>` : '') +
      (tip.click ? `<div class="tip-click">${this._esc(tip.click)}</div>` : '')
    );
  }

  /** The tip element with this id, created (for counters) on first use. */
  _tipEl(id) {
    let el = $(id);
    if (!el) {
      el = document.createElement('div');
      el.className = 'tip';
      el.id = id;
      el.setAttribute('role', 'tooltip');
      el.hidden = true;
      $('app').appendChild(el);
    }
    return el;
  }

  /** Keep every tip's words current (screen readers read them through aria-describedby). */
  _renderTips(hidden) {
    const st = this._tipState(hidden);
    for (const [id, tipId] of Object.entries(TIP_FOR)) {
      const tip = chipTip(id, st, this.t);
      const btn = $(id);
      if (!tip || !btn) continue;
      btn.removeAttribute('title');
      setHtml(this._tipEl(tipId), this._tipHtml(tip));
    }
    const counts = (this.model && this.model.counts) || {};
    for (const btn of $('stats').querySelectorAll('[data-stat]')) {
      const key = btn.getAttribute('data-stat');
      const tip = statTip(key, Number(counts[key]) || 0, this.t);
      if (!tip) continue;
      btn.removeAttribute('title');
      setHtml(this._tipEl(btn.getAttribute('data-tip')), this._tipHtml(tip));
    }
    if (this.tipId) this._placeTip();
    if (this.newsOpen) {
      this._renderStyleNews();
      this._placeStyleNews();
    }
  }

  _bindTips() {
    const tb = $('topbar');
    const target = (ev) => {
      const b = ev.target && ev.target.closest ? ev.target.closest('[data-tip]') : null;
      return b && tb.contains(b) ? b : null;
    };
    tb.addEventListener('mouseover', (ev) => {
      const b = target(ev);
      if (!b || (ev.relatedTarget && b.contains(ev.relatedTarget))) return;
      clearTimeout(this.tipTimer);
      const id = b.getAttribute('data-tip');
      this.tipTimer = setTimeout(() => this._showTip(id), 300);
    });
    tb.addEventListener('mouseout', (ev) => {
      const b = target(ev);
      if (!b || (ev.relatedTarget && b.contains(ev.relatedTarget))) return;
      if (document.activeElement === b && b.matches(':focus-visible')) return; // keyboard focus keeps it
      this._hideTip(b.getAttribute('data-tip'));
    });
    tb.addEventListener('focusin', (ev) => {
      const b = target(ev);
      if (b && b.matches(':focus-visible')) this._showTip(b.getAttribute('data-tip'));
    });
    tb.addEventListener('focusout', (ev) => {
      const b = target(ev);
      if (b) this._hideTip(b.getAttribute('data-tip'));
    });
    document.addEventListener('keydown', (ev) => {
      if (ev.key === 'Escape' && (this.tipId || this.labelTipKey || this.newsOpen)) {
        this._hideTip();
        this._hideLabelTip();
        this._closeStyleNews();
        ev.stopPropagation();
      }
    }, true);
    window.addEventListener('blur', () => {
      this._hideTip();
      this._hideLabelTip();
    });
  }

  /**
   * The new office style, said once: a note under the style switch the first time the office
   * opens after the update, saying what the open plan is and how to switch to it or back, with the
   * switch lit up. It counts as seen as soon as it shows, so it never comes back; it closes with
   * its button, the switch itself, Esc or a click elsewhere.
   */
  _showStyleNews() {
    const btn = $('styleToggle');
    const el = $('styleNews');
    if (!btn || !el || btn.hidden || this.newsOpen) return;
    this._hideTip();
    if (!this.prefs.seen.includes('openPlan')) {
      this.prefs.seen = [...this.prefs.seen, 'openPlan'];
      this._savePrefs();
    }
    this.newsOpen = true;
    this._renderStyleNews();
    el.hidden = false;
    btn.classList.add('is-news');
    this._placeStyleNews();
  }

  _renderStyleNews() {
    const t = this.t;
    $('styleNewsTitle').textContent = t('news_openPlan_title');
    $('styleNewsBody').textContent = t(this.prefs.style === 'open' ? 'news_openPlan_open' : 'news_openPlan_rooms');
    $('styleNewsOk').textContent = t('news_ok');
  }

  _placeStyleNews() {
    const btn = $('styleToggle');
    const el = $('styleNews');
    if (!btn || !el || btn.hidden) return this._closeStyleNews();
    const a = btn.getBoundingClientRect();
    const view = { w: document.documentElement.clientWidth || window.innerWidth, h: window.innerHeight };
    const place = placeTip({ anchor: { x: a.left, y: a.top, w: a.width, h: a.height }, tip: { w: el.offsetWidth, h: el.offsetHeight }, view, gap: 10 });
    el.dataset.side = place.side;
    el.style.setProperty('--tip-arrow', place.arrow + 'px');
    el.style.left = place.x + 'px';
    el.style.top = place.y + 'px';
  }

  _closeStyleNews() {
    clearTimeout(this.newsTimer);
    if (!this.newsOpen) return;
    this.newsOpen = false;
    $('styleNews').hidden = true;
    $('styleToggle').classList.remove('is-news');
  }

  _tipButton(id) {
    return id ? document.querySelector(`#topbar [data-tip="${id}"]`) : null;
  }

  _showTip(id) {
    clearTimeout(this.tipTimer);
    if (this.newsOpen && id === 'styleTip') return; // the note already says it
    const btn = this._tipButton(id);
    if (!btn || btn.hidden) return;
    if (this.tipId && this.tipId !== id) this._hideTip();
    this.tipId = id;
    this._tipEl(id).hidden = false;
    this._placeTip();
  }

  _hideTip(id) {
    clearTimeout(this.tipTimer);
    if (!this.tipId || (id && id !== this.tipId)) return;
    const el = $(this.tipId);
    if (el) el.hidden = true;
    this.tipId = null;
  }

  /** Under the switch or counter (or above it), slid sideways to stay inside the window. */
  _placeTip() {
    const btn = this._tipButton(this.tipId);
    const el = $(this.tipId);
    if (!btn || !el || btn.hidden) return this._hideTip();
    const a = btn.getBoundingClientRect();
    const view = { w: document.documentElement.clientWidth || window.innerWidth, h: window.innerHeight };
    const place = placeTip({ anchor: { x: a.left, y: a.top, w: a.width, h: a.height }, tip: { w: el.offsetWidth, h: el.offsetHeight }, view });
    el.dataset.side = place.side;
    el.style.setProperty('--tip-arrow', place.arrow + 'px');
    el.style.left = place.x + 'px';
    el.style.top = place.y + 'px';
  }

  /** A cut area name on the canvas: show the full name above it (below when there is no room). */
  _showLabelTip(r) {
    const el = $('labelTip');
    if (!el || !r) return this._hideLabelTip();
    if (this.labelTipKey !== r.full) {
      el.textContent = r.full;
      this.labelTipKey = r.full;
    }
    el.hidden = false;
    const c = this.canvas.getBoundingClientRect();
    const view = { w: document.documentElement.clientWidth || window.innerWidth, h: window.innerHeight };
    const place = placeTip({ anchor: { x: c.left + r.x, y: c.top + r.y, w: r.w, h: r.h }, tip: { w: el.offsetWidth, h: el.offsetHeight }, view, prefer: 'above' });
    el.dataset.side = place.side;
    el.style.setProperty('--tip-arrow', place.arrow + 'px');
    el.style.left = place.x + 'px';
    el.style.top = place.y + 'px';
  }

  _hideLabelTip() {
    const el = $('labelTip');
    if (el) el.hidden = true;
    this.labelTipKey = null;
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
      .map((e) => {
        const n = this.helpers && this.helpers.byParent.get(e.id) ? this.helpers.byParent.get(e.id).length : 0;
        const desc = describeEntity(e, { lang: this._l(), now });
        return `<li>${this._esc((e.kind === 'companion' ? e.name : e.title || t('untitled')) + ' — ' + this._withHelpers(desc, n, e))}</li>`;
      })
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
    this._labelHover(p);
    if (this.arrange.on) return; // arrange mode: no cards; the pointer handlers set the cursor
    const hit = this.renderer.hitTest(p.x, p.y, this.office);
    this._setHover(hit ? hit.id : null);
    // The cat answers a click with a meow (no card: it is not someone at work).
    const cat = !hit && this.office && this.office.cat && this.renderer.catAt(p.x / this.scale, p.y / this.scale);
    this.canvas.style.cursor = hit || cat ? 'pointer' : 'default';
  }

  /** Over an area name cut short: its full name in a tip (not while dragging). */
  _labelHover(p) {
    const r = this.arrange.drag ? null : this.renderer.labelAt(p.x, p.y);
    if (r && r.cut) this._showLabelTip(r);
    else if (this.labelTipKey) this._hideLabelTip();
  }

  _setHover(id) {
    if (id === this.hoverId && !(id && id === this.selectedId)) return;
    this.hoverId = id;
    const card = $('hovercard');
    const fold = this._foldParent(id);
    // The selected person already has the side panel; no need for a card on top of it.
    if (!id || id === this.selectedId || !this.model || (!fold && !this.model.entities.get(id))) {
      card.hidden = true;
      const leader = $('hcLeader');
      if (leader) leader.hidden = true;
      return;
    }
    card.innerHTML = fold ? this._helpersCardHtml(fold, null) : this._cardHtml(this.model.entities.get(id));
    card.hidden = false;
    this._positionHover();
  }

  /**
   * A description for screen readers, plus "Sent by X." when a buddy sent the task and "3
   * specialists helping." when someone is helping.
   */
  _withHelpers(desc, n, e = null) {
    const zh = this._l() === 'zh';
    const more = [];
    if (e && e.delegatedBy) more.push(this.t('via', { name: e.delegatedBy }));
    if (n) more.push(this.t('helpers_sr', { n }));
    if (!more.length) return desc;
    const end = /[。.!！?？]$/.test(desc) ? '' : zh ? '。' : '.';
    return desc + end + more.map((m) => (zh ? '' : ' ') + m + (zh ? '。' : '.')).join('');
  }

  /** "fold:<parent id>" (the +N badge) → the parent entity id. */
  _foldParent(id) {
    return typeof id === 'string' && id.startsWith('fold:') ? id.slice(5) : null;
  }

  /** The parent whose badge holds this helper, when the helper has no stool. */
  _foldedUnder(id) {
    if (!this.helpers) return null;
    for (const [pid, list] of this.helpers.folded) if (list.some((w) => w.id === id)) return pid;
    return null;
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
    // The +N badge, or a helper folded into one: the badge by the desk they help.
    const fold = this._foldParent(id) || this._foldedUnder(id);
    if (fold) {
      const box = this.renderer.foldBox(fold);
      return box ? { box, anchor: this.renderer.foldAnchor(fold) } : null;
    }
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

  /** What someone in the lounge is doing (an activity key), or null when they are not on a break. */
  _breakActivity(e) {
    const a = this.office && e && this.office.actors.get(e.id);
    if (!a || a.mode !== 'activity' || !a.activity || e.status === 'running' || e.status === 'awaiting' || e.status === 'error') return null;
    const act = this.office.shownActivity(a);
    return act && hasString(this.lang, 'activity_' + act) ? act : null;
  }

  _cardHtml(e) {
    if (e.kind === 'worker' && e.parentId) return this._helpersCardHtml(e.parentId, e.id);
    const t = this.t;
    const now = Date.now();
    const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
    const statusKey = e.quiet ? 'status_quiet' : e.unread && e.status === 'done' ? 'status_unread' : `status_${e.status}`;
    const pill = pillClass(e);
    const team = this.model.teams.find((x) => x.id === e.teamId);
    // Tasks and sessions are named by their title, cut short when long (the full title is in
    // the side panel).
    const name = e.kind === 'companion' ? e.name : truncateText(e.title || t('untitled'), 24);
    const breakAct = this._breakActivity(e);
    const doing = e.status === 'running' && e.phase ? t(`phase_${e.phase}`) : breakAct ? t('on_break', { what: t('activity_' + breakAct) }) : '';
    const line = describeEntity(e, { lang: this._l(), now, activityLabel: breakAct ? t('activity_' + breakAct) : '' });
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

  /**
   * Everyone helping one desk (for a helper or the "+N" badge): what each is doing and whether
   * they are working, waiting for the owner or stuck on an error. Long lists stop at five.
   */
  _helpersCardHtml(parentId, current) {
    const t = this.t;
    const esc = (v) => this._esc(v);
    const parent = this.model.entities.get(parentId);
    const list = (this.helpers && this.helpers.byParent.get(parentId)) || [];
    const name = parent ? (parent.kind === 'companion' ? parent.name : truncateText(parent.title || t('untitled'), 24)) : '';
    const shown = list.slice(0, 5);
    const rows = shown
      .map((w) => {
        const title = truncateText(w.title || w.subagentType || t('kind_worker'), 22);
        // What they are doing; for one waiting or stuck, what they wait for or what went wrong.
        const req = w.status === 'awaiting' && w.interactions && w.interactions[0];
        const reqTitle = req ? friendlyRequestTitle(req, this._l()) : '';
        let doing = '';
        if (req) doing = t('req_' + (req.kind || 'other')) + (reqTitle ? '：' + truncateText(reqTitle, 16) : '');
        else if (w.status === 'error') doing = w.usageLimit ? t('usage_limit') : truncateText(w.errorText || '', 20);
        else if (w.status === 'running' && w.phase && hasString(this.lang, `phase_${w.phase}`)) doing = t(`phase_${w.phase}`);
        else if (w.summary) doing = truncateText(w.summary, 24);
        if (doing === title) doing = '';
        return `<li class="hc-helper${w.id === current ? ' is-current' : ''}"><span class="pill ${pillClass(w)}">${esc(t('status_' + w.status))}</span><span class="hc-helper-text">${esc(title)}${doing ? ` · ${esc(doing)}` : ''}</span></li>`;
      })
      .join('');
    const more = list.length - shown.length;
    return (
      `<div class="hc-head"><span class="hc-name">${esc(t('helpers_of', { name }))}</span><span class="hc-kind">${esc(t('helpers_n', { n: list.length }))}</span></div>` +
      `<ul class="hc-helpers">${rows}</ul>` +
      (more > 0 ? `<div class="hc-meta">${esc(t('more_n', { n: more }))}</div>` : '') +
      `<div class="hc-meta">${esc(t('helpers_click'))}</div>`
    );
  }

  _teamTitle(team) {
    const t = this.t;
    if (team.kind === 'companion') return t(this.prefs.style === 'open' ? 'team_companion_open' : 'team_companion', { name: team.title }); // open plan: a desk, not a room
    if (team.kind === 'standalone') return t('team_standalone');
    if (team.kind === 'remote') return t('team_remote', { name: team.title });
    return team.title;
  }

  _onClick(ev) {
    if (this.arrange.on) return; // picking and dragging blocks is handled by the pointer events
    const p = this._eventPos(ev);
    const hit = this.renderer.hitTest(p.x, p.y, this.office);
    if (!hit && this.office && this.office.cat && this.renderer.catAt(p.x / this.scale, p.y / this.scale)) {
      // Decorative: a meow, nothing selected and nothing announced.
      this.office.catMeow(Date.now());
      this._paintSoon();
      return;
    }
    if (!hit) {
      this._select(null);
      return;
    }
    if (hit.fold) {
      // The +N badge: the desk they help, whose panel lists every helper.
      this._select(hit.fold);
      return;
    }
    const e = this.model.entities.get(hit.id);
    if (!e) return;
    const act = this._breakActivity(e);
    const label = act ? this.t('activity_' + act) : '';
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
    if (this.arrange.on) return this._arrangeKey(ev);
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
    const n = e && this.helpers && this.helpers.byParent.get(e.id) ? this.helpers.byParent.get(e.id).length : 0;
    el.textContent = e ? `${e.kind === 'companion' ? e.name : e.title || this.t('untitled')}：${this._withHelpers(describeEntity(e, { lang: this._l(), now: Date.now() }), n, e)}` : '';
  }

  _select(id, scroll) {
    // Jumping to someone (status chips, the off-screen hint) ends arrange mode.
    if (id && this.arrange.on) this._setArrange(false);
    this.selectedId = id;
    if (id && id === this.hoverId) $('hovercard').hidden = true;
    if (id && this.model && this.model.entities.get(id)) {
      const e = this.model.entities.get(id);
      const act = this._breakActivity(e);
      const label = act ? this.t('activity_' + act) : '';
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

  // ── Arrange mode ────────────────────────────────────────────────────────────────────────
  // Drag a whole block (a buddy's room, a project area, the lounge, the conversations area, another
  // computer) before or after another one. The plan still wraps by window width; only the order
  // is the owner's, saved with the switches (arrange.js). Keyboard: Tab picks a block, arrow keys
  // move it, Enter or Esc finishes.
  _setArrange(on) {
    on = Boolean(on);
    if (on === this.arrange.on) return;
    this._stopEdgeScroll();
    this.arrange = { on, sel: null, drag: null, drop: null };
    if (on) {
      this._select(null);
      this._setHover(null);
      this._say(this.t('arrangeOn'));
    } else this._say(this.t('arrangeOff'));
    this.canvas.classList.toggle('is-arranging', on);
    this.canvas.style.cursor = 'default';
    this._renderChrome();
    this._paint();
  }

  _blockZone(key) {
    return this.layout ? this.layout.zones.find((z) => z.key === key) : null;
  }

  _onPointerDown(ev) {
    if (!this.arrange.on || ev.button !== 0 || !this.layout) return;
    const p = this._eventPos(ev);
    const key = this.renderer.blockAt(p.x, p.y);
    this.arrange.sel = key;
    this.arrange.drop = null;
    if (!key) {
      this._paint();
      return;
    }
    ev.preventDefault();
    this.canvas.focus({ preventScroll: true });
    try {
      this.canvas.setPointerCapture(ev.pointerId);
    } catch (_) { /* not capturable: drag still works while over the canvas */ }
    this.arrange.drag = { key, id: ev.pointerId, x0: p.x, y0: p.y, x: p.x, y: p.y, moved: false };
    this._paint();
  }

  _onPointerMove(ev) {
    if (!this.arrange.on || !this.layout) return;
    const p = this._eventPos(ev);
    const d = this.arrange.drag;
    if (!d || d.id !== ev.pointerId) {
      this.canvas.style.cursor = this.renderer.blockAt(p.x, p.y) ? 'grab' : 'default';
      return;
    }
    d.x = p.x;
    d.y = p.y;
    if (!d.moved && Math.hypot(p.x - d.x0, p.y - d.y0) < 5) return; // a click, not a drag
    d.moved = true;
    this.canvas.style.cursor = 'grabbing';
    this.arrange.drop = this._dropFor(d.key, p);
    this._edgeScroll(ev.clientY);
    this._paintSoon();
  }

  /**
   * The drop under a point, with the order it would make and where that puts the block: in the
   * same row as the one it is dropped next to (blocks share a row when they fit), or the row
   * above / below. Null when nothing would change.
   */
  _dropFor(key, p) {
    const drop = this.renderer.dropAt(p.x, p.y, key);
    if (!drop) return null;
    if (drop.blocked) return { blocked: true, tier: tierOfKey(key), over: drop.tier }; // another tier: nothing moves
    const order = this.layout.order;
    const next = moveNextTo(order, key, drop.key, drop.after);
    if (next.join(',') === order.join(',')) return null;
    const row = this._rowAfter(next, key, drop.key);
    return { ...drop, order: next, row, axis: row === 'same' || !row ? 'x' : 'y' };
  }

  /** Lay the floor out with a trial order (cached while dragging) and see where `key` lands. */
  _rowAfter(order, key, target) {
    const sig = order.join(',') + '|' + this.widthTiles;
    if (!this.trialRows || this.trialRows.sig !== this.layout.signature) this.trialRows = { sig: this.layout.signature, map: new Map() };
    const cache = this.trialRows.map;
    if (!cache.has(sig)) {
      const L = buildLayout(this.model.teams, this.widthTiles, new Map(this.seatMemory), { entities: this.model.entities, order, style: this.prefs.style });
      cache.set(sig, rowOutcome(L.zones, key, target));
    }
    return cache.get(sig);
  }

  _onPointerUp(ev) {
    const d = this.arrange.drag;
    if (!this.arrange.on || !d || d.id !== ev.pointerId) return;
    this.arrange.drag = null;
    const drop = d.moved ? this.arrange.drop : null;
    this.arrange.drop = null;
    this._stopEdgeScroll();
    this.canvas.style.cursor = 'grab';
    if (drop && drop.blocked) this._say(this.t('arrangeBlocked_' + drop.tier));
    else if (drop) this._applyOrder(drop.order, d.key);
    else if (!d.moved) this._sayBlock('arrangeSelected', d.key);
    this._paint();
  }

  _onPointerCancel(ev) {
    const d = this.arrange.drag;
    if (!d || d.id !== ev.pointerId) return;
    this.arrange.drag = null;
    this.arrange.drop = null;
    this._stopEdgeScroll();
    this._paint();
  }

  /** While dragging near the top or bottom edge of the visible area, scroll that way. */
  _edgeScroll(clientY) {
    const sc = $('scroller');
    const r = sc.getBoundingClientRect();
    const edge = 36;
    const dir = clientY < r.top + edge ? -1 : clientY > r.bottom - edge ? 1 : 0;
    this.edgeDir = dir;
    if (!dir || this.edgeTimer) return;
    const step = () => {
      const d = this.arrange.drag;
      if (!this.edgeDir || !d || !d.moved) return this._stopEdgeScroll();
      const before = sc.scrollTop;
      sc.scrollTop += this.edgeDir * 14;
      const moved = sc.scrollTop - before;
      if (moved) {
        d.y += moved; // the pointer stays put while the canvas slides under it
        this.arrange.drop = this._dropFor(d.key, { x: d.x, y: d.y });
        this._paint();
      }
      this.edgeTimer = requestAnimationFrame(step);
    };
    this.edgeTimer = requestAnimationFrame(step);
  }

  _stopEdgeScroll() {
    if (this.edgeTimer) cancelAnimationFrame(this.edgeTimer);
    this.edgeTimer = 0;
    this.edgeDir = 0;
  }

  /** Save a new order of the blocks on the floor (blocks away for now keep their place). */
  _applyOrder(next, key) {
    this.prefs.order = rememberOrder(next, this.prefs.order);
    this._savePrefs();
    if (this.snapshot) this._ingest(this.snapshot);
    if (key && this.layout.order.includes(key)) {
      this.arrange.sel = key;
      this._sayBlock('arrangeMoved', key);
      this._revealBlock(key);
    }
    this._renderChrome();
  }

  _resetOrder() {
    if (!this.prefs.order.length) return;
    this.prefs.order = [];
    this._savePrefs();
    if (this.snapshot) this._ingest(this.snapshot);
    this._say(this.t('arrangeResetDone'));
    this._renderChrome();
    this._paint();
  }

  _arrangeKey(ev) {
    const order = this.layout ? this.layout.order : [];
    if (!order.length) return;
    const sel = this.arrange.sel;
    const i = order.indexOf(sel);
    if (ev.key === 'Tab') {
      // Tab walks the blocks; past the last (or before the first) it leaves the canvas.
      const j = ev.shiftKey ? (i < 0 ? -1 : i - 1) : i + 1;
      if (j < 0 || j >= order.length) {
        this.arrange.sel = null;
        this._paint();
        return;
      }
      ev.preventDefault();
      this.arrange.sel = order[j];
      this._sayBlock('arrangeSelected', order[j]);
      this._revealBlock(order[j]);
      this._paint();
    } else if (['ArrowLeft', 'ArrowUp', 'ArrowRight', 'ArrowDown', 'Home', 'End'].includes(ev.key)) {
      ev.preventDefault();
      if (i < 0) {
        this.arrange.sel = order[0];
        this._sayBlock('arrangeSelected', order[0]);
        this._paint();
        return;
      }
      const delta = ev.key === 'Home' ? -order.length : ev.key === 'End' ? order.length : ev.key === 'ArrowLeft' || ev.key === 'ArrowUp' ? -1 : 1;
      const next = moveInTier(order, sel, delta); // only among the blocks of its own tier
      if (next.join(',') === order.join(',')) return this._sayBlock('arrangeMoved', sel);
      this._applyOrder(next, sel);
      this._paint();
    } else if (ev.key === 'Enter' || ev.key === 'Escape') {
      ev.preventDefault();
      if (this.arrange.drag) return this._onPointerCancel({ pointerId: this.arrange.drag.id });
      this._setArrange(false);
    }
  }

  /** "Project X moved to 3 of 12, in a row with Y" and the like, for screen readers. */
  _sayBlock(key, blockKey) {
    const z = this._blockZone(blockKey);
    if (!z) return;
    const order = this.layout.order;
    const where = tierPosition(order, blockKey);
    let text = this.t(key, { name: blockName(z, this.t), pos: where.pos, n: where.n, tier: this.t('tier_' + where.tier) });
    if (key === 'arrangeMoved') {
      // Its neighbours in the row (left, right), if it shares the row with anything.
      const row = this.layout.zones.filter((q) => q.key && q.y === z.y).sort((a, b) => a.x - b.x);
      const i = row.indexOf(z);
      const mates = [row[i - 1], row[i + 1]].filter(Boolean).map((q) => blockName(q, this.t));
      if (mates.length) text += this.t('arrangeRowMates', { names: mates.join(this._l() === 'zh' ? '、' : ', ') });
    }
    this._say(text);
  }

  _say(text) {
    const el = $('srLive');
    if (!el) return;
    el.__key = ''; // so the person announcer does not clear it on the next snapshot
    el.textContent = el.textContent === text ? text + '\u00a0' : text;
  }

  /** Scroll a block into view when it is not (after a keyboard move or pick). */
  _revealBlock(key) {
    const z = this._blockZone(key);
    if (!z) return;
    const r = this.renderer.blockRect(z);
    const sc = $('scroller');
    const top = r.y + this.canvas.offsetTop;
    if (top >= sc.scrollTop && top + Math.min(r.h, sc.clientHeight) <= sc.scrollTop + sc.clientHeight) return;
    sc.scrollTo({ top: Math.max(0, top - 24), behavior: this.reducedMotion ? 'auto' : 'smooth' });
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
    const breakAct = this._breakActivity(e);
    const doing = e.status === 'running' && e.phase ? ' · ' + t(`phase_${e.phase}`) : breakAct ? ' · ' + t('on_break', { what: t('activity_' + breakAct) }) : '';
    const stHtml = `<span class="pill ${pillClass(e)}">${this._esc(t(statusKey) + doing)}</span>`;
    setHtml($('spStatus'), stHtml);
    const label = breakAct ? t('activity_' + breakAct) : '';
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
      const delegated = [...this.model.entities.values()].filter((x) => x.id !== e.id && x.delegatedById && x.delegatedById === (e.open && e.open.companionId));
      if (delegated.length) rows.push([t('field_delegated'), '<ul>' + delegated.map((x) => `<li>${this._esc(truncateText(x.title || t('untitled'), 28))} · ${this._esc(t('status_' + x.status))}</li>`).join('') + '</ul>']);
    }
    if (e.reply && e.reply.text && (e.status === 'done' || e.kind === 'companion')) rows.push([t('field_reply'), `<div class="sp-reply">${this._esc(plainReply(e.reply.text))}</div>`]);
    const workers = [...this.model.entities.values()].filter((x) => x.parentId === e.id);
    // Every helper, seated or folded into the "+N" badge, with what they are doing.
    const helpers = (this.helpers && this.helpers.byParent.get(e.id)) || workers;
    if (helpers.length) rows.push([t('field_specialists'), '<ul>' + helpers.map((w) => { const doing = w.status === 'running' && w.phase && hasString(this.lang, `phase_${w.phase}`) ? ' · ' + t(`phase_${w.phase}`) : ''; return `<li>${this._esc(truncateText(w.title || w.subagentType || t('kind_worker'), 30))} · ${this._esc(t('status_' + w.status) + doing)}</li>`; }).join('') + '</ul>']);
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
