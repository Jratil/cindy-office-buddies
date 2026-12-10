// Page controller: data source (the logic page over BroadcastChannel in the plugin's own pages, over
// the plugin's office_view tool in the title-bar view (apphost.js), or demo), status bar, hover card,
// click → one-sentence bubble, side panel with "open in Cindy", theme and preferences, and the 8 fps
// loop. Rendering itself lives in render.js.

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
import { TIP_FOR, MORE_ITEMS, chipTip, menuItem, statTip, placeTip } from './tips.js';
import { planHelpers } from './helpers.js';
import { convertPicture, frameFor, templateFromFrames, STAND, MAX_SIDE } from './custom.js';
import { PRESETS, PRESET_REF, TEMPLATE_PRESET } from './lookpresets.js';
import { updateKv, readKv, pageLocks } from './kvstore.js';
import { encodeLook, decodeLook, looksFromStore, resolveLook, saveLook, deleteLibraryLook, renameLibraryLook, LOOKS_BUDGET, LIBRARY_REF } from './customstore.js';
import { MAX_PICTURE_BYTES, LOOKS_LOCAL_KEY, LOOK_NAME_MAX, pictureProblem, pickPictureFile, lookTarget, lookWords, lookMessages, recognisedText, budgetText, lookPrompt, copyKeys, looksBackend, localKvFetch, lookRev, libraryTiles, ownerNames, inUseText, cindyMessage, nextLookName, libraryUseText, previewRows, walkLoop, previewTile } from './customui.js';
import { AppBridge, toolKvFetch, toolLocks, hostTheme, hostLocale, hostStyleVariables } from './apphost.js';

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
 * 2026-12-08: "选过的用户能在进去后提示有新样式吗，只提示一次，类似引导的功能"), in Cindy (the full
 * page or the title-bar view; not in the standalone preview), until it has been shown once.
 */
export function newsToShow(prefs, mode) {
  return (mode === 'plugin' || mode === 'app') && !validSeen(prefs && prefs.seen).includes('openPlan') ? 'openPlan' : null;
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

/** Icons of the top-bar buttons and of the switches in the More menu (stroked, 16 × 16). */
const CHIP_ICONS = {
  // A portrait in a frame: the looks people wear.
  library: '<svg class="chip-svg" viewBox="0 0 16 16" aria-hidden="true"><rect x="2.25" y="2.25" width="11.5" height="11.5" rx="2.5"/><circle cx="8" cy="6.6" r="2"/><path d="M4.6 12.1c.6-1.6 1.9-2.5 3.4-2.5s2.8.9 3.4 2.5"/></svg>',
  more: '<svg class="chip-svg" viewBox="0 0 16 16" aria-hidden="true"><circle cx="3.5" cy="8" r="1"/><circle cx="8" cy="8" r="1"/><circle cx="12.5" cy="8" r="1"/></svg>',
  // Four arrows, the usual "move" sign.
  arrangeToggle: '<svg class="chip-svg" viewBox="0 0 16 16" aria-hidden="true"><path d="M8 1.75v12.5M1.75 8h12.5M6.1 3.65 8 1.75l1.9 1.9M6.1 12.35 8 14.25l1.9-1.9M3.65 6.1 1.75 8l1.9 1.9M12.35 6.1 14.25 8l-1.9 1.9"/></svg>',
  styleToggle: '<svg class="chip-svg" viewBox="0 0 16 16" aria-hidden="true"><rect x="1.75" y="2.25" width="12.5" height="11.5" rx="1.5"/><path d="M4.25 6.25h2.5M9.25 6.25h2.5M4.25 10.25h2.5M9.25 10.25h2.5"/></svg>',
  xmasToggle: '<svg class="chip-svg" viewBox="0 0 16 16" aria-hidden="true"><path d="M8 1.5v13M2.4 4.75l11.2 6.5M2.4 11.25l11.2-6.5M6.2 2.6 8 4.2l1.8-1.6M6.2 13.4 8 11.8l1.8 1.6"/></svg>',
  demoToggle: '<svg class="chip-svg" viewBox="0 0 16 16" aria-hidden="true"><rect x="2.25" y="3.25" width="11.5" height="8.5" rx="1.5"/><path d="M5.5 14h5M8 11.75V14M6.75 5.75 9.75 7.5 6.75 9.25z"/></svg>',
  langToggle: '<svg class="chip-svg" viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="6.25"/><path d="M1.75 8h12.5M8 1.75c1.9 1.8 2.8 3.9 2.8 6.25S9.9 12.45 8 14.25M8 1.75C6.1 3.55 5.2 5.65 5.2 8s.9 4.45 2.8 6.25"/></svg>',
};

/** Resolves once the page has had a chance to paint (so a "working…" line shows before a long step). */
function afterPaint() {
  return new Promise((resolve) => {
    let done = false;
    const go = () => {
      if (done) return;
      done = true;
      setTimeout(resolve, 0);
    };
    requestAnimationFrame(go);
    setTimeout(go, 100);
  });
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
  if (m.type === 'looks') return true; // a custom look was changed from a chat: read them again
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
  // Talks to the plugin logic page (main.js) over a same-origin BroadcastChannel (the plugin's own
  // pages; the title-bar view, on an origin of its own, has AppBridge in apphost.js instead).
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
    } else if (m.type === 'looks' && this.onLooks) {
      this.onLooks();
    }
  }
}

export class App {
  constructor(opts) {
    // 'plugin': a page of the plugin's own in Cindy (the full page); 'app': the same office as the
    // MCP Apps view Cindy opens from its window title bar, alike in everything but how it reaches the
    // plugin (apphost.js); 'standalone': the preview on demo data, without Cindy.
    this.mode = opts.mode;
    this.host = opts.host || null; // app: the connected MCP Apps App
    this.fixedSnapshot = opts.snapshot || null; // standalone: render a given snapshot instead of demo
    // How this page reads and writes the plugin's /kv (the switches, the order, the custom looks) and
    // the lock the plugin's pages share around it: Cindy's endpoint and Web Locks in a plugin page,
    // both through the plugin's tool in the title-bar view, which can reach neither; none without Cindy.
    if (this.mode === 'app') {
      this.kvFetch = toolKvFetch(this.host);
      this.kvLocks = toolLocks(this.host);
    } else if (this.mode === 'plugin') {
      this.kvFetch = (...a) => fetch(...a);
      this.kvLocks = pageLocks();
    } else {
      this.kvFetch = null;
      this.kvLocks = null;
    }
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
    // Custom looks (customstore.js): who wears which (look key → reference: a buddy's companion id,
    // or 'area:…' for an area, model.js lookKeyOf), the owner's look library, the pictures decoded
    // from every look there and from the presets (by version, each decoded once), and the custom look
    // window while it is open.
    this.lookAssign = {};
    this.lookLibrary = {};
    this.lookCache = new Map();
    this.looksSeq = 0;
    this.lookOpen = false;
    this.lookUi = null;
    this.lookJob = 0;
    this.lookTpl = new Map();
  }

  async start() {
    this.canvas = $('office');
    this.reducedMotion = Boolean(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    this.renderer = new Renderer(this.canvas);
    if (this.mode === 'app') {
      // The host context has the theme and the language at once; the saved switches come through the
      // plugin's tool, which may first have to wake the plugin: no light flash in a dark sidebar, and
      // say what it is waiting for.
      await this._loadLang();
      this._applyTheme();
      this._showNotice(this.t('loading'));
    }
    await this._loadPrefs();
    await this._loadLang();
    this._applyTheme();
    this._bindUi();
    this._renderBrand();
    this._renderStatic();
    this._renderChrome();
    if (this.mode === 'plugin' || this.mode === 'app') {
      const onSnapshot = (s) => this._onLive(s);
      const onState = (st) => this._onBridgeState(st);
      this.bridge = this.mode === 'app'
        ? new AppBridge(this.host, onSnapshot, onState, { validSnapshot: (s) => validLogicMessage({ type: 'snapshot', snapshot: s }) })
        : new Bridge(onSnapshot, onState);
      // A look changed from a chat (set_look): read the saved looks again.
      this.bridge.onLooks = () => this._loadLooks(null);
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
    this.ready = true; // from here on a change of the host context is applied (hostContextChanged)
    // The new office style, said once, a moment after the office shows; never when the saved
    // switches could not be read (saving that it was seen would write the defaults over them).
    if (this.prefsRead && newsToShow(this.prefs, this.mode)) this.newsTimer = setTimeout(() => this._showStyleNews(), 1500);
  }

  /**
   * The interface language: the one the owner picked with the language switch, else Cindy's (from
   * /app-context in a plugin page, the host context's locale in the title-bar view; the standalone
   * preview: `?lang=en`, else Chinese).
   */
  async _loadLang() {
    let auto = 'zh-CN';
    if (this.mode === 'plugin') {
      try {
        const r = await (await fetch('/app-context')).json();
        const ctx = (r && r.context) || {};
        auto = resolveLang(ctx.uiLocale || ctx.locale);
      } catch (_) { /* keep the default */ }
    } else if (this.mode === 'app') {
      const locale = hostLocale(this._hostContext());
      if (locale) auto = resolveLang(locale);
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
    this._switchLang(lang);
  }

  /** Everything on screen in another language at once (the switch, or Cindy's when it was never used). */
  _switchLang(lang) {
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
    this.prefsRead = true; // false: /kv could not be read, the defaults stand in for what is saved
    if (this.kvFetch) {
      try {
        const r = await this.kvFetch('/kv');
        if (r && r.ok === false) throw new Error('KV_READ_' + r.status);
        stored = (await r.json()) || {};
      } catch (_) {
        stored = {};
        this.prefsRead = false;
      }
    } else {
      try {
        stored = JSON.parse(localStorage.getItem('office-buddies-prefs') || '{}');
      } catch (_) { stored = {}; }
    }
    this.prefs = prefsFromStore(stored, this.prefs);
    if (this.mode === 'standalone') this.prefs.demo = true;
    // Saved custom looks: in this same /kv object in Cindy (read again when it could not be read
    // here), in this page's own storage without it.
    this.looksLoaded = this._loadLooks(this._looksWhere() === 'kv' && this.prefsRead ? stored : null);
  }

  async _savePrefs() {
    const data = prefsToStore(this.prefs);
    if (this.kvFetch) {
      // The same /kv object also keeps the logic page's "who sent this task" results: change only
      // these fields, under the lock the plugin's pages share.
      try {
        await updateKv(data, { fetchFn: this.kvFetch, locks: this.kvLocks });
      } catch (_) { /* best effort */ }
    } else {
      try {
        localStorage.setItem('office-buddies-prefs', JSON.stringify(data));
      } catch (_) { /* ignore */ }
    }
  }

  _applyTheme() {
    const dark = this.mode === 'app' ? this._applyHostStyles() : detectDark(document, window);
    document.documentElement.classList.toggle('theme-dark', dark);
    // Cindy's colours: the page's own tokens in plugin mode; in the title-bar view the same tokens,
    // mapped from the host's --color-* variables (office.css), so the canvas follows the theme there too.
    const tokens = this.mode === 'plugin' || this.mode === 'app' ? readTokens(document, window) : {};
    const sig = `${dark}|${tokens.surface}|${tokens.error}|${tokens.success}|${tokens.info}|${tokens.elevated}|${tokens.accent}`;
    if (sig !== this.themeSig || !this.theme) {
      this.themeSig = sig;
      this.dark = dark;
      this.theme = themeWithTokens(THEMES[dark ? 'dark' : 'light'], tokens);
      this.renderer.setTheme(this.theme);
      this._renderBrand();
      this._renderChrome();
      if (this.lookOpen) {
        // The custom look window follows: the template's outline, the floor of the library and previews.
        this._renderLookLib();
        this._renderLookPick();
        this._renderLookKind();
        this._renderLookResult();
      }
      if (this.galleryOpen) this._renderGallery();
    }
    // Wallpaper or desktop background: Cindy makes the page transparent; let it show through.
    if (this.mode === 'plugin') {
      const bg = window.getComputedStyle(document.body).backgroundColor;
      this.renderer.setWallpaper(bg === 'rgba(0, 0, 0, 0)' || bg === 'transparent');
    }
  }

  /** The title-bar view's host context (MCP Apps), {} when there is none. */
  _hostContext() {
    try {
      const ctx = this.host && typeof this.host.getHostContext === 'function' ? this.host.getHostContext() : null;
      return ctx && typeof ctx === 'object' ? ctx : {};
    } catch (_) {
      return {};
    }
  }

  /**
   * The title-bar view's light or dark and colours, as Cindy hands them over in the host context
   * (Cindy injects no theme into a page on an origin of its own): the theme as data-host-theme (the
   * stylesheet sets color-scheme by it), the host's style variables on the root, where
   * html[data-surface="app"] maps them onto the tokens this page reads. A host that says no theme:
   * the system's. Returns whether it is dark.
   */
  _applyHostStyles() {
    const root = document.documentElement;
    const ctx = this._hostContext();
    const theme = hostTheme(ctx) || (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
    if (root.getAttribute('data-host-theme') !== theme) root.setAttribute('data-host-theme', theme);
    const vars = hostStyleVariables(ctx);
    const sig = JSON.stringify(vars);
    if (sig !== this.hostVarsSig) {
      // A variable the host no longer gives goes, so the stylesheet's fallback shows again.
      const names = new Set(vars.map(([name]) => name));
      for (const name of this.hostVarNames || []) if (!names.has(name)) root.style.removeProperty(name);
      for (const [name, value] of vars) root.style.setProperty(name, value);
      this.hostVarsSig = sig;
      this.hostVarNames = names;
    }
    return theme === 'dark';
  }

  /**
   * Cindy's host context changed (the title-bar view; its module script calls this through
   * hostContextChanged()): the theme and colours again, and the language too unless the owner picked
   * one with the switch. Before the office is up there is nothing to do: start() reads the context.
   */
  hostContextChanged() {
    if (this.mode !== 'app' || !this.ready) return;
    this._applyTheme();
    const locale = hostLocale(this._hostContext());
    if (!locale) return;
    this.autoLang = resolveLang(locale);
    if (!this.prefs.lang) this._switchLang(this.autoLang);
  }

  _bindUi() {
    this._bindLook();
    this._bindGallery();
    this._bindMenu();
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
      if (this.menuOpen) this._placeMenu();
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
    $('arrangeDone').addEventListener('click', () => this._setArrange(false));
    $('arrangeReset').addEventListener('click', () => this._resetOrder());
    this._bindTips();
    $('spClose').addEventListener('click', () => this._select(null));
    $('offscreen').addEventListener('click', () => {
      const id = $('offscreen').dataset.target;
      if (id) this._select(id, true);
    });
    $('spOpen').addEventListener('click', () => this._openSelected());
    $('styleNewsOk').addEventListener('click', () => this._closeStyleNews());
    // A click anywhere else closes the note too.
    document.addEventListener('pointerdown', (ev) => {
      if (this.newsOpen && !$('styleNews').contains(ev.target)) this._closeStyleNews();
    }, true);
    const setHideQuiet = (on) => {
      this.prefs.hideQuiet = on;
      this._savePrefs();
      if (this.snapshot) this._ingest(this.snapshot);
      this._renderChrome();
    };
    $('quietToggle').addEventListener('click', () => setHideQuiet(!this.prefs.hideQuiet));
    $('quietShow').addEventListener('click', () => setHideQuiet(false));
    $('libraryToggle').addEventListener('click', () => this._openGallery());
    $('stats').addEventListener('click', (ev) => {
      const btn = ev.target.closest('[data-stat]');
      if (!btn || !this.model) return;
      const key = btn.getAttribute('data-stat');
      if (key === 'waiting' || key === 'errors') this._cycleAttention(key === 'waiting' ? 'awaiting' : 'error');
      if (key === 'busy') this._cycleStatus('running');
      if (key === 'done') this._cycleStatus('done');
    });
  }

  /** Demo data on or off (not in the standalone preview, where it is all there is). */
  _toggleDemo() {
    if (this.mode === 'standalone') return;
    this.prefs.demo = !this.prefs.demo;
    this._savePrefs();
    // Another set of people, not people arriving: start a fresh office so everyone is already
    // at their desk or in the lounge (as on first open), instead of all walking in at the door.
    this._freshOffice();
    if (this.prefs.demo) this._useDemo();
    else this._useLive();
    this._renderChrome();
  }

  /** The open plan or a room for each buddy; from now on the owner's choice is kept. */
  _toggleStyle() {
    this._closeStyleNews();
    this.prefs.style = this.prefs.style === 'open' ? 'rooms' : 'open';
    this.prefs.styleChosen = true;
    this._savePrefs();
    // Another floor plan: a fresh office (everyone already at a desk or in the lounge, as on
    // first open), like switching to demo data, instead of the whole cast walking across.
    this._freshOffice();
    if (this.snapshot) this._ingest(this.snapshot);
    this._renderChrome();
  }

  _toggleXmas() {
    this.prefs.xmas = !this.prefs.xmas;
    this._savePrefs();
    this._renderChrome();
    this.renderer.invalidate();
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
    // Top-bar buttons: the look library, hide quiet projects, and More (the switches used less
    // often). No native `title` on them (Cindy does not always show it, and it would sit on top of
    // the page's own tip): the library and the eye have a drawn tip (tips.js) that says what they do.
    const lib = $('libraryToggle');
    setHtml(lib, `${CHIP_ICONS.library}<span class="chip-label">${this._esc(t('custom_lib_title'))}</span>`);
    lib.setAttribute('aria-label', t('custom_lib_title'));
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
    const more = $('moreToggle');
    setHtml(more, `${CHIP_ICONS.more}<span class="chip-label">${this._esc(t('more'))}</span>`);
    more.setAttribute('aria-label', t('more'));
    if (this.menuOpen) this._renderMenu();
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
    // In Cindy's right sidebar the title is not shown; the counters and switches share a row there.
    if (window.innerWidth <= 640 || !brand.getClientRects().length) return;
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
      looks: PRESETS.length + Object.keys(this.lookLibrary || {}).length,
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
   * The new office style, said once: a note under More (where the style switch is) the first time
   * the office opens after the update, saying what the open plan is and how to switch to it or
   * back, with More lit up. It counts as seen as soon as it shows, so it never comes back; it closes
   * with its button, Esc, opening More or a click elsewhere.
   */
  _showStyleNews() {
    const btn = $('moreToggle');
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
    const btn = $('moreToggle');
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
    $('moreToggle').classList.remove('is-news');
  }

  // ── More: the switches used less often ─────────────────────────────────────────────────────
  // Owner, 2026-12-10: 「右上角按钮有点多了，不常用的按钮可以变成点击后按展开再点击的」. A menu button
  // (Enter, Space or the down arrow opens it on the first item, the up arrow on the last); arrows,
  // Home and End move, Enter or Space picks, Esc closes (focus back on More), Tab closes and moves
  // on, a click elsewhere closes. Each item says how its switch is set (on or off, the language);
  // its title holds the switch's tip.

  _bindMenu() {
    const btn = $('moreToggle');
    const menu = $('moreMenu');
    btn.addEventListener('click', () => (this.menuOpen ? this._closeMenu(true) : this._openMenu('first')));
    btn.addEventListener('keydown', (ev) => {
      if (ev.key !== 'ArrowDown' && ev.key !== 'ArrowUp') return;
      ev.preventDefault();
      this._openMenu(ev.key === 'ArrowUp' ? 'last' : 'first');
    });
    menu.addEventListener('click', (ev) => {
      const item = ev.target.closest('[data-item]');
      if (item) this._menuPick(item.dataset.item);
    });
    menu.addEventListener('keydown', (ev) => this._menuKey(ev));
    document.addEventListener('pointerdown', (ev) => {
      if (this.menuOpen && !menu.contains(ev.target) && !btn.contains(ev.target)) this._closeMenu(false);
    }, true);
    document.addEventListener('keydown', (ev) => {
      if (!this.menuOpen || ev.key !== 'Escape') return;
      ev.preventDefault();
      ev.stopPropagation();
      this._closeMenu(true);
    }, true);
    window.addEventListener('blur', () => this._closeMenu(false));
  }

  /** Open the menu with focus on its first (or last) item. */
  _openMenu(where) {
    if (this.menuOpen) return;
    this._hideTip();
    this._closeStyleNews();
    this.menuOpen = true;
    $('moreToggle').setAttribute('aria-expanded', 'true');
    this._renderMenu();
    $('moreMenu').hidden = false;
    this._placeMenu();
    const items = this._menuItems();
    const first = where === 'last' ? items[items.length - 1] : items[0];
    if (first) first.focus();
  }

  _closeMenu(refocus) {
    if (!this.menuOpen) return;
    this.menuOpen = false;
    $('moreMenu').hidden = true;
    $('moreToggle').setAttribute('aria-expanded', 'false');
    if (refocus) $('moreToggle').focus();
  }

  /** Which switches the menu has here: holiday decor only in December, demo data only in Cindy. */
  _menuHas(id) {
    if (id === 'xmasToggle') return isDecember(new Date());
    if (id === 'demoToggle') return this.mode !== 'standalone';
    return true;
  }

  /** The items, each with how its switch is set; made again only when that changes (focus stays). */
  _renderMenu() {
    const menu = $('moreMenu');
    const st = this._tipState();
    const items = MORE_ITEMS.filter((id) => this._menuHas(id)).map((id) => menuItem(id, st, this.t)).filter(Boolean);
    const sig = JSON.stringify(items);
    if (menu.__sig === sig) return;
    const had = document.activeElement && menu.contains(document.activeElement) ? document.activeElement.dataset.item : null;
    menu.__sig = sig;
    menu.textContent = '';
    for (const it of items) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'menu-item' + (it.id === 'langToggle' ? ' is-lang' : '');
      b.setAttribute('role', it.role);
      if (it.role === 'menuitemcheckbox') b.setAttribute('aria-checked', String(it.checked));
      b.tabIndex = -1;
      b.dataset.item = it.id;
      b.title = it.title;
      // An on/off switch says so with aria-checked; the language is part of the item's name.
      const state = it.state ? `<span class="menu-state"${it.role === 'menuitemcheckbox' ? ' aria-hidden="true"' : ''}>${this._esc(it.state)}</span>` : '';
      b.innerHTML = `${CHIP_ICONS[it.id] || ''}<span class="menu-label">${this._esc(it.label)}</span>${state}`;
      menu.append(b);
    }
    const back = had && this._menuItems().find((b) => b.dataset.item === had);
    if (back) back.focus();
  }

  _menuItems() {
    return [...$('moreMenu').querySelectorAll('[data-item]')];
  }

  /** Under More, its right edge on More's, kept inside the window. */
  _placeMenu() {
    const btn = $('moreToggle');
    const menu = $('moreMenu');
    const a = btn.getBoundingClientRect();
    const vw = document.documentElement.clientWidth || window.innerWidth;
    const x = Math.max(8, Math.min(vw - 8 - menu.offsetWidth, a.right - menu.offsetWidth));
    menu.style.left = Math.round(x) + 'px';
    menu.style.top = Math.round(a.bottom + 6) + 'px';
  }

  _menuKey(ev) {
    const items = this._menuItems();
    if (!items.length) return;
    const i = items.indexOf(document.activeElement);
    const to = { ArrowDown: (i + 1) % items.length, ArrowUp: (i - 1 + items.length) % items.length, Home: 0, End: items.length - 1 }[ev.key];
    if (ev.key === 'Tab') {
      this._closeMenu(true); // Tab goes on from More
      return;
    }
    if (to === undefined) return;
    ev.preventDefault();
    items[to].focus();
  }

  /** An item picked: the menu closes (focus back on More) and its switch switches. */
  _menuPick(id) {
    this._closeMenu(true);
    if (id === 'arrangeToggle') this._setArrange(!this.arrange.on);
    else if (id === 'styleToggle') this._toggleStyle();
    else if (id === 'xmasToggle') this._toggleXmas();
    else if (id === 'demoToggle') this._toggleDemo();
    else if (id === 'langToggle') this._setLang(this.lang === 'en' ? 'zh-CN' : 'en');
  }

  _tipButton(id) {
    return id ? document.querySelector(`#topbar [data-tip="${id}"]`) : null;
  }

  _showTip(id) {
    clearTimeout(this.tipTimer);
    if (this.menuOpen) return; // the menu says it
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
    // The owner's own character as a buddy's little person; on anyone else's card, as everyone's in
    // the area they sit in (the button's accessible name says which).
    const look = lookTarget(e, team, { mode: this.mode, demo: this.prefs.demo });
    const lookBtn = $('spLook');
    lookBtn.hidden = !look;
    if (look) {
      setText('spLook', t('custom_open'));
      const label = lookWords(look, t).title;
      if (lookBtn.getAttribute('aria-label') !== label) lookBtn.setAttribute('aria-label', label);
    }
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

  // ── Custom look window (换形象) ───────────────────────────────────────────────────────────
  // A buddy's little person drawn from the owner's own character (owner, 2026-12-10); opened from
  // anyone else, the little people of the whole area they sit in, now and later (a project, the
  // standalone conversations, another computer, a buddy's own conversations; owner, 2026-12-10:
  // "换的是整个项目或区域，以后来的新任务也用这一身"). Three ways, in this order (owner, 2026-12-10:
  // 「应该变成点击后弹出来提示词和怎么换，让用户给 AI……换形象时也要能看到历史上传过的形象，可以直接选择换上来」):
  //   1. put on a look kept in the library, or one that comes with the plugin (lookpresets.js):
  //      pick a tile, see it in the office, Put on;
  //   2. have Cindy draw a new one: a message to send with a picture of the character, naming whom
  //      it is for as the chat tools find them (looktools.js); Cindy draws, shows it and asks first;
  //   3. by hand (folded): a template (雨衣女孩) and a prompt for any image AI, the AI's picture
  //      chosen, dropped or pasted, what the converter (custom.js) made of it, a name, Save.
  // A picture is read and converted in this page and let go right after; only the frames are kept
  // (customstore.js), in the library, with the switches in /kv, or in this page's own storage
  // without Cindy. Nothing in the office changes until the owner puts a look on or saves.

  _looksWhere() {
    return looksBackend(this.mode, typeof location !== 'undefined' ? location.protocol : '');
  }

  /**
   * How looks are read and saved: Cindy's /kv under the pages' shared lock (the way this page
   * reaches them: kvFetch, kvLocks), or this page's storage.
   */
  _lookKv() {
    if (this._looksWhere() === 'kv') return { fetchFn: this.kvFetch, locks: this.kvLocks };
    return { fetchFn: localKvFetch(window.localStorage, LOOKS_LOCAL_KEY), locks: null };
  }

  /**
   * The saved looks: at start-up from the /kv object the switches came from (else this page's
   * storage), read again when a chat changed one. When they cannot be read, what is shown stays.
   */
  async _loadLooks(stored) {
    let state = null;
    try {
      state = looksFromStore(stored || (await readKv(this._lookKv().fetchFn)));
    } catch (_) { /* everyone keeps what they wear (at start-up, the office's own little people) */ }
    await this._useLooks(state ? state.assign : this.lookAssign, state ? state.library : this.lookLibrary);
  }

  /**
   * Keep who wears which look and the owner's library, and give the office the pictures: look key
   * (a buddy's companion id, or an area's 'area:…') → { rev, frames, outlined }. Every look the
   * window can show is decoded here, once per version: the presets (雨衣女孩 is also the template),
   * the library, whatever is worn. A look that cannot be read is left out; whoever wears it keeps the
   * office's own little person (and the window can still restore it).
   */
  async _useLooks(assign, library) {
    const seq = ++this.looksSeq;
    const plainObj = (x) => (x && typeof x === 'object' && !Array.isArray(x) ? x : {});
    const worn = plainObj(assign);
    const lib = plainObj(library);
    const decoded = new Map(); // rev → { kind, outlined, frames }, or null when it cannot be read
    const decode = async (ref) => {
      const obj = resolveLook(ref, lib);
      if (!obj) return null;
      const rev = lookRev(obj);
      if (!decoded.has(rev)) decoded.set(rev, this.lookCache.has(rev) ? this.lookCache.get(rev) : await decodeLook(obj)); // never throws
      return decoded.get(rev) ? { rev, d: decoded.get(rev) } : null;
    };
    for (const p of PRESETS) await decode(PRESET_REF + p.id);
    for (const id of Object.keys(lib)) await decode(LIBRARY_REF + id);
    const shown = new Map();
    for (const [key, ref] of Object.entries(worn)) {
      const x = await decode(ref);
      if (x) shown.set(key, { rev: x.rev, frames: x.d.frames, outlined: Boolean(x.d.outlined) });
    }
    if (seq !== this.looksSeq) return;
    this.lookAssign = worn;
    this.lookLibrary = lib;
    this.lookCache = decoded;
    if (this.renderer) this.renderer.setCustomLooks(shown);
    if (this.lookOpen) this._lookLibChanged();
    if (this.galleryOpen) this._renderGallery();
    this._renderTips(); // the library button's tip counts the looks
    this._renderPanel();
    this._paint();
  }

  /** The reference of the look someone wears (by look key), or null. */
  _lookWorn(key) {
    return Object.prototype.hasOwnProperty.call(this.lookAssign, key) ? this.lookAssign[key] : null;
  }

  /** A look by reference: { rev, d (its pictures, decoded) }, or null (unknown, not decoded yet, unreadable). */
  _lookOf(ref) {
    const obj = resolveLook(ref, this.lookLibrary);
    const rev = obj ? lookRev(obj) : '';
    const d = rev ? this.lookCache.get(rev) : null;
    return d ? { rev, d } : null;
  }

  _bindLook() {
    const layer = $('lookLayer');
    $('spLook').addEventListener('click', () => this._openLook());
    $('lookClose').addEventListener('click', () => this._closeLook());
    $('lookCancel').addEventListener('click', () => this._closeLook());
    $('lookSave').addEventListener('click', () => this._saveLook());
    $('lookRestore').addEventListener('click', () => this._restoreLook());
    $('lookCopy').addEventListener('click', () => this._copyField('lookPrompt', 'prompt'));
    $('lookAskCopy').addEventListener('click', () => this._copyField('lookAsk', 'ask'));
    $('lookPick').addEventListener('click', () => $('lookFile').click());
    $('lookFile').addEventListener('change', (ev) => {
      const f = pickPictureFile(ev.target.files);
      ev.target.value = ''; // the same file picked again still counts
      if (f) this._lookTake(f);
    });
    // The library: a tile picks its look (a click on a picked one puts it back), the corner button
    // asks to delete one of the owner's; arrows go from tile to tile.
    const lib = $('lookLibList');
    lib.addEventListener('click', (ev) => {
      const del = ev.target.closest('.look-lib-del');
      if (del) return this._lookAskDelete(del.dataset.id);
      const tile = ev.target.closest('.look-lib-tile');
      if (tile) this._lookPick(tile.dataset.ref, ev.detail > 0);
    });
    lib.addEventListener('keydown', (ev) => this._lookLibKey(ev));
    $('lookLibAskNo').addEventListener('click', () => this._lookAskClose(true));
    $('lookLibAskYes').addEventListener('click', () => this._lookDelete());
    const name = $('lookName');
    name.addEventListener('input', () => {
      if (this.lookUi) this.lookUi.name = name.value;
    });
    name.addEventListener('keydown', (ev) => {
      if (ev.key !== 'Enter' || ev.isComposing) return; // Enter that ends a word being typed in Chinese is not Save
      ev.preventDefault();
      this._saveLook();
    });
    for (const id of ['lookKindThree', 'lookKindFull']) {
      $(id).addEventListener('change', (ev) => {
        const L = this.lookUi;
        if (!L || !ev.target.checked) return;
        L.kind = ev.target.value === 'full' ? 'full' : 'three';
        L.notes.prompt = '';
        this._renderLookKind();
        this._renderLookCopy();
      });
    }
    // The template dragged out (into the AI's chat) is not a picture dropped in.
    const tpl = $('lookTemplate');
    tpl.addEventListener('dragstart', () => { this.lookDragOut = true; });
    tpl.addEventListener('dragend', () => { this.lookDragOut = false; });
    const hasFiles = (ev) => Boolean(ev.dataTransfer) && Array.from(ev.dataTransfer.types || []).includes('Files');
    layer.addEventListener('dragover', (ev) => {
      ev.preventDefault(); // a file let go anywhere over the window never opens in the page
      const ok = this.lookOpen && !this.lookDragOut && hasFiles(ev) && !(this.lookUi && this.lookUi.saving);
      if (ev.dataTransfer) ev.dataTransfer.dropEffect = ok ? 'copy' : 'none';
      $('lookDrop').classList.toggle('is-over', ok);
    });
    layer.addEventListener('dragleave', (ev) => {
      if (!ev.relatedTarget || !layer.contains(ev.relatedTarget)) $('lookDrop').classList.remove('is-over');
    });
    layer.addEventListener('drop', (ev) => {
      ev.preventDefault();
      $('lookDrop').classList.remove('is-over');
      if (!this.lookOpen || this.lookDragOut) return;
      const f = pickPictureFile(ev.dataTransfer && ev.dataTransfer.files);
      if (f) this._lookTake(f);
    });
    document.addEventListener('paste', (ev) => {
      if (!this.lookOpen) return;
      const f = pickPictureFile(ev.clipboardData && ev.clipboardData.files);
      if (!f) return;
      ev.preventDefault();
      this._lookTake(f);
    });
    // Esc closes (the delete question first, if one is open); Tab goes round inside the window (the
    // office behind it is inert meanwhile).
    document.addEventListener('keydown', (ev) => {
      if (!this.lookOpen) return;
      if (ev.key === 'Escape') {
        if (ev.isComposing) return; // Esc that drops a word being typed in Chinese
        ev.preventDefault();
        ev.stopPropagation();
        if (this.lookUi && this.lookUi.ask && !this.lookUi.deleting) this._lookAskClose(true);
        else this._closeLook();
      } else if (ev.key === 'Tab') this._lookTrap(ev);
    }, true);
    document.addEventListener('focusin', (ev) => {
      if (!this.lookOpen || layer.contains(ev.target)) return;
      const first = this._lookFocusables()[0];
      if (first) first.focus();
    });
  }

  /** Open the window for the one in the side panel: a buddy's own look, or their whole area's. */
  _openLook() {
    const e = this.selectedId && this.model ? this.model.entities.get(this.selectedId) : null;
    const team = e ? this.model.teams.find((x) => x.id === e.teamId) : null;
    const target = lookTarget(e, team, { mode: this.mode, demo: this.prefs.demo });
    if (!target || this.lookOpen) return;
    this._hideTip();
    this._hideLabelTip();
    this._closeStyleNews();
    this._setHover(null);
    this.lookReturn = document.activeElement;
    this.lookOpen = true;
    this.lookJob++;
    this.lookUi = { id: target.key, target, entity: e, kind: 'three', result: null, busy: false, saving: false, saveMsg: '', fileName: '', notes: { prompt: '', ask: '' }, tiles: [], pick: null, name: '', ask: null, deleting: false };
    $('lookManual').open = false;
    this._renderLook();
    $('lookLayer').hidden = false;
    $('app').inert = true;
    $('lookBody').scrollTop = 0;
    // Focus starts in the library: on the look worn now, else the first one.
    const tiles = [...$('lookLibList').querySelectorAll('.look-lib-tile')];
    (tiles.find((b) => b.dataset.current) || tiles[0] || $('lookClose')).focus();
  }

  /** Close without changing anything (a picture still being read is dropped); focus goes back. */
  _closeLook() {
    if (!this.lookOpen) return;
    this.lookOpen = false;
    this.lookJob++;
    this.lookUi = null;
    this.lookDragOut = false;
    clearInterval(this.lookWalkTimer);
    clearInterval(this.lookPickTimer);
    for (const k of Object.keys(this.lookCopyTimers || {})) clearTimeout(this.lookCopyTimers[k]);
    clearTimeout(this.lookNoteTimer);
    $('lookLayer').hidden = true;
    $('app').inert = false;
    $('lookFile').value = '';
    $('lookName').value = '';
    $('lookPreview').textContent = '';
    $('lookPickPreview').textContent = '';
    $('lookChecks').textContent = '';
    const lib = $('lookLibList');
    lib.textContent = '';
    lib.__sig = '';
    $('lookLibNote').textContent = '';
    $('lookLibAsk').hidden = true;
    $('lookDrop').classList.remove('is-over');
    this.lookTpl.clear();
    // Back to the button that opened it (or whatever had focus, or the office if both are gone).
    const back = [$('spLook'), this.lookReturn, this.canvas].find((el) => el && el.isConnected && !el.disabled && el !== document.body && el.getClientRects().length);
    this.lookReturn = null;
    if (back) back.focus({ preventScroll: true });
  }

  _renderLook() {
    const L = this.lookUi;
    const t = this.t;
    const text = (id, s) => {
      const el = $(id);
      if (el.textContent !== s) el.textContent = s;
    };
    const words = lookWords(L.target, t);
    text('lookTitle', words.title);
    text('lookWho', words.who);
    $('lookWho').hidden = !words.who;
    text('lookIntro', words.intro);
    $('lookClose').setAttribute('aria-label', t('a11y_close'));
    text('lookLibTitleText', t('custom_put_title'));
    text('lookLibHint', t('custom_put_hint'));
    text('lookLibEmpty', t('custom_lib_empty'));
    $('lookLibList').setAttribute('aria-label', t('custom_lib_title'));
    text('lookCindyTitleText', t('custom_cindy_title'));
    for (const n of [1, 2, 3]) text('lookCindyStep' + n, t('custom_cindy_step' + n));
    text('lookAskLabel', t('custom_cindy_label'));
    $('lookAsk').value = cindyMessage(L.target, t);
    text('lookAskCopy', t('custom_copyMessage'));
    text('lookCindyAfter', t('custom_cindy_after'));
    text('lookManualTitle', t('custom_manual_title'));
    text('lookManualHint', t('custom_manual_hint'));
    text('lookStep1Text', t('custom_step1'));
    text('lookStep2Text', t('custom_step2'));
    text('lookStep3Text', t('custom_step3'));
    text('lookKindLabel', t('custom_kind'));
    text('lookKindThreeText', t('custom_kind_three'));
    text('lookKindFullText', t('custom_kind_full'));
    text('lookTemplateHint', t('custom_templateHint'));
    text('lookPromptLabel', t('custom_promptLabel'));
    text('lookCopy', t('custom_copy'));
    text('lookAdvice', t('custom_advice'));
    text('lookDropText', t('custom_drop'));
    text('lookPick', t('custom_pick'));
    text('lookNameLabel', t('custom_name_label'));
    $('lookName').maxLength = LOOK_NAME_MAX;
    $('lookPreview').setAttribute('aria-label', t('custom_preview'));
    this.renderer.drawPortrait($('lookPortrait'), L.entity, this.office && this.office.actors.get(L.entity.id));
    this._renderLookLib();
    this._renderLookPick();
    this._renderLookKind();
    this._renderLookFile();
    this._renderLookResult();
    this._renderLookCopy();
    this._renderLookFoot();
  }

  /** The library changed while the window is open (saved, deleted, or changed from elsewhere). */
  _lookLibChanged() {
    if (!this.lookUi) return;
    this._renderLookLib();
    this._renderLookPick();
    this._renderLookKind(); // the template, once 雨衣女孩 is decoded
    this._renderLookResult(); // the name field's "My look N"
    this._renderLookFoot();
  }

  /**
   * The look library: a tile per look (the presets, then the owner's, newest first) with its front
   * picture, the one worn now tagged, the one picked pressed; how much of the room it takes; the
   * delete question. The tiles are made again only when what they show changes (focus stays put).
   */
  _renderLookLib() {
    const L = this.lookUi;
    if (!L) return;
    const t = this.t;
    const th = this.theme;
    const state = { assign: this.lookAssign, library: this.lookLibrary };
    const tiles = libraryTiles(state, L.id, t, this.lang);
    L.tiles = tiles;
    // A look deleted meanwhile (from another window, or a chat) can no longer be picked or asked about.
    const refs = new Set(tiles.map((x) => x.ref));
    if (L.pick && !refs.has(L.pick)) L.pick = null;
    if (L.ask && !L.deleting && !refs.has(LIBRARY_REF + L.ask.id)) L.ask = null;
    const use = libraryUseText(state, t, LOOKS_BUDGET);
    const useEl = $('lookLibUse');
    if (useEl.textContent !== use.text) useEl.textContent = use.text;
    useEl.classList.toggle('is-high', use.high);
    $('lookLibEmpty').hidden = tiles.some((x) => !x.preset);
    const list = $('lookLibList');
    const sig = JSON.stringify([th.floor, th.outline, tiles.map((x) => { const o = this._lookOf(x.ref); return [x.ref, x.name, x.kind, x.current, o ? o.rev : '']; })]);
    if (list.__sig !== sig) {
      const active = document.activeElement;
      const had = active && list.contains(active) ? { ref: active.dataset.ref, cls: active.className } : null;
      list.__sig = sig;
      list.textContent = '';
      for (const x of tiles) list.append(this._lookLibItem(x));
      const back = had && [...list.querySelectorAll('button')].find((b) => b.dataset.ref === had.ref && b.className === had.cls);
      if (back) back.focus({ preventScroll: true });
    }
    for (const b of list.querySelectorAll('.look-lib-tile')) b.setAttribute('aria-pressed', String(b.dataset.ref === L.pick));
    this._renderLookAsk();
  }

  /**
   * One tile: the look's front picture at 2× on the office floor (outlined like the office's people
   * unless it has its own outline), its name, built-in or how many poses; "in use" when worn here;
   * for the owner's own, a delete button on the corner.
   */
  _lookLibItem(x) {
    const t = this.t;
    const th = this.theme;
    const li = document.createElement('li');
    li.className = 'look-lib-item';
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'look-lib-tile';
    btn.dataset.ref = x.ref;
    if (x.current) btn.dataset.current = '1';
    const meta = x.preset ? t('custom_lib_builtin') : t('custom_lib_kind_' + x.kind);
    btn.setAttribute('aria-label', [x.name, meta, x.current ? t('custom_lib_current') : ''].filter(Boolean).join(this._l() === 'zh' ? '，' : ', '));
    const o = this._lookOf(x.ref);
    const buf = previewTile(o ? frameFor(o.d.frames, STAND.down) : null, { floor: th.floor, outline: th.outline, outlined: Boolean(o && o.d.outlined) });
    const c = document.createElement('canvas');
    c.width = buf.w;
    c.height = buf.h;
    c.setAttribute('aria-hidden', 'true');
    c.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(buf.data), buf.w, buf.h), 0, 0);
    const name = document.createElement('span');
    name.className = 'look-lib-name';
    name.textContent = x.name;
    const kind = document.createElement('span');
    kind.className = 'look-lib-meta';
    kind.textContent = meta;
    btn.append(c, name, kind);
    li.append(btn);
    if (x.current) {
      const now = this._lookSpan('look-lib-now');
      now.textContent = t('custom_lib_current');
      li.append(now);
    }
    if (!x.preset) {
      const del = document.createElement('button');
      del.type = 'button';
      del.className = 'look-lib-del';
      del.dataset.ref = x.ref;
      del.dataset.id = x.id;
      const label = t('custom_lib_delete', { name: x.name });
      del.setAttribute('aria-label', label);
      del.title = label;
      del.innerHTML = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2.75 4.25h10.5M6.25 4.25v-1.5h3.5v1.5M4.25 4.25l.55 8.3c.05.7.6 1.2 1.25 1.2h3.9c.65 0 1.2-.5 1.25-1.2l.55-8.3M6.75 7v4M9.25 7v4"/></svg>';
      li.append(del);
    }
    return li;
  }

  /** Keys on a tile: arrows (Home, End) go from tile to tile; Delete asks to delete one of the owner's. */
  _lookLibKey(ev) {
    const btn = ev.target.closest('.look-lib-tile');
    const L = this.lookUi;
    if (!btn || !L || ev.altKey || ev.ctrlKey || ev.metaKey) return;
    if (ev.key === 'Delete' || ev.key === 'Backspace') {
      const x = L.tiles.find((y) => y.ref === btn.dataset.ref);
      if (!x || x.preset) return;
      ev.preventDefault();
      this._lookAskDelete(x.id);
      return;
    }
    const tiles = [...$('lookLibList').querySelectorAll('.look-lib-tile')];
    const i = tiles.indexOf(btn);
    const top = (b) => Math.round(b.getBoundingClientRect().top);
    const cols = Math.max(1, tiles.filter((b) => top(b) === top(tiles[0])).length);
    const to = { ArrowRight: i + 1, ArrowLeft: i - 1, ArrowDown: i + cols, ArrowUp: i - cols, Home: 0, End: tiles.length - 1 }[ev.key];
    if (to === undefined) return;
    ev.preventDefault();
    if (to >= 0 && to < tiles.length) tiles[to].focus();
  }

  /**
   * A tile picked: how it looks in the office shows under the tiles, and Save puts it on. Picked
   * again: nothing is. The newest choice wins: a picture uploaded before is dropped (as a pick is
   * when a picture comes). Clicked, the preview scrolls into view; picked with the keyboard, the
   * page stays where it is (the preview is said, not seen).
   */
  _lookPick(ref, clicked) {
    const L = this.lookUi;
    if (!L || L.saving || L.deleting || !L.tiles.some((x) => x.ref === ref)) return;
    L.ask = null;
    L.saveMsg = '';
    if (L.pick === ref) L.pick = null;
    else {
      L.pick = ref;
      this.lookJob++; // a picture still being read is dropped
      L.busy = false;
      L.result = null;
      L.fileName = '';
      L.name = '';
    }
    this._renderLookLib();
    this._renderLookPick();
    this._renderLookFile();
    this._renderLookResult();
    this._renderLookFoot();
    if (L.pick && clicked) this._lookReveal($('lookPickPreview'), 'nearest');
  }

  /** Scroll part of the window into view, unless all of it is. */
  _lookReveal(el, block) {
    const body = $('lookBody').getBoundingClientRect();
    const r = el.getBoundingClientRect();
    if (!r.height || (r.top >= body.top && r.bottom <= body.bottom)) return;
    el.scrollIntoView({ block, behavior: this.reducedMotion ? 'auto' : 'smooth' });
  }

  /** Under the tiles: the look picked, walking round and in a few poses on the office floor. */
  _renderLookPick() {
    const L = this.lookUi;
    const state = $('lookPickState');
    const box = $('lookPickPreview');
    clearInterval(this.lookPickTimer);
    box.textContent = '';
    box.hidden = true;
    const picked = L && L.pick ? L.tiles.find((x) => x.ref === L.pick) : null;
    const s = picked ? this.t(picked.current ? 'custom_pickedNow' : 'custom_picked', { name: picked.name }) : '';
    state.hidden = !s;
    state.className = 'look-state' + (s ? ' is-ready' : '');
    if (state.textContent !== s) state.textContent = s;
    const o = picked ? this._lookOf(picked.ref) : null;
    // From the library: checked when it was kept, so just how it looks (the poses of a three-view).
    if (o) this._renderLookPreview({ kind: 'three', frames: o.d.frames, outlined: o.d.outlined }, box, 'lookPickTimer', true);
  }

  /** The delete button on one of the owner's looks: refused while anyone wears it (saying who), else asked here first. */
  _lookAskDelete(id) {
    const L = this.lookUi;
    const x = L && L.tiles.find((y) => !y.preset && y.id === id);
    if (!x || L.saving || L.deleting) return;
    L.ask = x.users.length ? { what: 'inUse', id, name: x.name, users: x.users } : { what: 'confirm', id, name: x.name, error: '' };
    this._renderLookAsk();
    $('lookLibAskNo').focus();
  }

  _renderLookAsk() {
    const L = this.lookUi;
    const ask = L && L.ask;
    const box = $('lookLibAsk');
    box.hidden = !ask;
    if (!ask) return;
    const t = this.t;
    const refused = ask.what === 'inUse';
    box.classList.toggle('is-refused', refused);
    const s = refused ? inUseText(ask.name, ask.users, this.model, t, this._l()) : t('custom_lib_confirm', { name: ask.name });
    const text = $('lookLibAskText');
    if (text.textContent !== s) text.textContent = s;
    const err = $('lookLibAskErr');
    err.hidden = !ask.error;
    err.textContent = ask.error || '';
    const no = $('lookLibAskNo');
    no.textContent = refused ? t('custom_lib_ok') : t('custom_cancel');
    no.disabled = Boolean(L.deleting);
    const yes = $('lookLibAskYes');
    yes.hidden = refused;
    yes.textContent = L.deleting ? t('custom_lib_deleting') : t('custom_lib_deleteYes');
    yes.disabled = Boolean(L.deleting);
    yes.setAttribute('aria-busy', String(Boolean(L.deleting)));
  }

  /** Close the question; focus goes back to the delete button it came from (or its tile). */
  _lookAskClose(refocus) {
    const L = this.lookUi;
    if (!L || !L.ask || L.deleting) return;
    const ref = LIBRARY_REF + L.ask.id;
    L.ask = null;
    this._renderLookAsk();
    if (!refocus) return;
    const btns = [...$('lookLibList').querySelectorAll('button')].filter((b) => b.dataset.ref === ref);
    const back = btns.find((b) => b.classList.contains('look-lib-del')) || btns[0];
    if (back) back.focus();
  }

  /** Delete the look asked about (nobody wears it); focus then goes to the tile after it. */
  async _lookDelete() {
    const L = this.lookUi;
    const ask = L && L.ask;
    if (!ask || ask.what !== 'confirm' || L.deleting || L.saving) return;
    const t = this.t;
    const ref = LIBRARY_REF + ask.id;
    const order = L.tiles.map((x) => x.ref);
    const at = order.indexOf(ref);
    const next = order[at + 1] || order[at - 1] || null;
    L.deleting = true;
    ask.error = '';
    this._renderLookAsk();
    const r = await this._deleteFromLibrary(ask.id);
    if (this.lookUi !== L) return;
    L.deleting = false;
    if (r && r.ok) {
      L.ask = null;
      this._lookLibChanged();
      this._lookNote(t('custom_lib_deleted', { name: ask.name }));
      const tiles = [...$('lookLibList').querySelectorAll('.look-lib-tile')];
      const to = tiles.find((b) => b.dataset.ref === next) || tiles[0];
      if (to) to.focus();
      return;
    }
    if (r && r.code === 'inUse') {
      // Put on meanwhile (in another window, or from a chat): say who wears it now.
      L.ask = { what: 'inUse', id: ask.id, name: ask.name, users: Array.isArray(r.targets) ? r.targets : [] };
      this._loadLooks(null);
    } else ask.error = t('custom_lib_deleteFailed');
    this._renderLookAsk();
    $('lookLibAskNo').focus();
  }

  /**
   * Delete one of the owner's looks (the store refuses while anyone wears it): its answer, with the
   * library (window, gallery, office) updated when it went.
   */
  async _deleteFromLibrary(id) {
    let r = null;
    try {
      r = await deleteLibraryLook(id, this._lookKv());
    } catch (_) { r = null; }
    if (r && r.ok) await this._useLooks(r.assign, r.library);
    return r;
  }

  /** A short line under the library (what was deleted), gone after a few seconds. */
  _lookNote(s) {
    const el = $('lookLibNote');
    clearTimeout(this.lookNoteTimer);
    el.textContent = s;
    this.lookNoteTimer = setTimeout(() => { el.textContent = ''; }, 4000);
  }

  /** Step 1 for the kind picked: its template and prompt (the converter itself tells the kinds apart). */
  _renderLookKind() {
    const L = this.lookUi;
    const t = this.t;
    $('lookKindThree').checked = L.kind === 'three';
    $('lookKindFull').checked = L.kind === 'full';
    $('lookKindHint').textContent = t('custom_kindHint_' + L.kind);
    const img = $('lookTemplate');
    const url = this._lookTemplateUrl(L.kind);
    if (!url) img.removeAttribute('src');
    else if (img.getAttribute('src') !== url) img.src = url;
    img.className = L.kind === 'full' ? 'is-full' : 'is-three';
    img.alt = t('custom_template_alt', { n: L.kind === 'full' ? 28 : 3 });
    $('lookPrompt').value = lookPrompt(L.kind, t);
  }

  /**
   * The template, the same for everyone (owner, 2026-12-10: 「默认的形象参考图……换成雨衣女孩」): her own
   * pictures (lookpresets.js) in the 3 or 28 poses on magenta (custom.js templateFromFrames), as a
   * PNG at 8 screen pixels per art pixel, never smoothed; a data: address, so it can be dragged out.
   * '' until she is decoded (_useLooks).
   */
  _lookTemplateUrl(kind) {
    const th = this.theme;
    const tpl = this._lookOf(PRESET_REF + TEMPLATE_PRESET);
    if (!tpl) return '';
    const key = `${kind}|${th.outline}|${tpl.rev}`;
    if (this.lookTpl.has(key)) return this.lookTpl.get(key);
    const sheet = templateFromFrames(tpl.d.frames, tpl.d.outlined, kind, th.outline);
    const k = 8;
    const art = document.createElement('canvas');
    art.width = sheet.w;
    art.height = sheet.h;
    art.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(sheet.data), sheet.w, sheet.h), 0, 0);
    const big = document.createElement('canvas');
    big.width = sheet.w * k;
    big.height = sheet.h * k;
    const g = big.getContext('2d');
    g.imageSmoothingEnabled = false;
    g.drawImage(art, 0, 0, big.width, big.height);
    const url = big.toDataURL('image/png');
    this.lookTpl.set(key, url);
    return url;
  }

  _renderLookFile() {
    const L = this.lookUi;
    const el = $('lookFileName');
    const s = L.fileName ? this.t('custom_file', { name: truncateText(L.fileName, 60) }) : '';
    el.hidden = !s;
    if (el.textContent !== s) el.textContent = s;
    $('lookDrop').setAttribute('aria-busy', String(Boolean(L.busy)));
  }

  /**
   * The way by hand, step 3: working, nothing yet, or the check of the picture (what was
   * recognised, errors, warnings), its preview and the name field.
   */
  _renderLookResult() {
    const L = this.lookUi;
    const t = this.t;
    const state = $('lookState');
    const list = $('lookChecks');
    const preview = $('lookPreview');
    clearInterval(this.lookWalkTimer);
    state.className = 'look-state';
    state.textContent = '';
    list.textContent = '';
    preview.textContent = '';
    preview.hidden = true;
    this._renderLookName();
    const r = L.result;
    if (L.busy) {
      state.append(this._lookSpan('sico sico-live'), document.createTextNode(t('custom_working')));
      return;
    }
    if (!r) {
      state.textContent = t('custom_empty');
      return;
    }
    state.classList.add(r.ok ? 'is-ready' : 'is-failed');
    state.textContent = t(r.ok ? 'custom_ready' : 'custom_failed');
    const item = (cls, icon, s) => {
      const li = document.createElement('li');
      if (cls) li.className = cls;
      const words = document.createElement('span');
      words.textContent = s;
      li.append(this._lookSpan(icon), words);
      list.append(li);
    };
    const seen = recognisedText(r, t);
    if (seen) item('', r.ok ? 'sico sico-done' : 'look-dot', seen);
    const said = lookMessages(r, t, this._l());
    for (const s of said.errors) item('is-error', 'sico sico-error', s);
    for (const s of said.warnings) item('', 'look-dot is-warn', s);
    if (r.ok) this._renderLookPreview(r, preview, 'lookWalkTimer', false);
  }

  /** The name field, under the preview of an uploaded picture that can be saved ("My look N" when left empty). */
  _renderLookName() {
    const L = this.lookUi;
    const row = $('lookNameRow');
    row.hidden = !(L && !L.pick && !L.busy && L.result && L.result.ok);
    if (row.hidden) return;
    const input = $('lookName');
    if (input.value !== L.name) input.value = L.name;
    input.placeholder = nextLookName(this.lookLibrary, this.t);
  }

  _lookSpan(cls) {
    const s = document.createElement('span');
    s.className = cls;
    s.setAttribute('aria-hidden', 'true');
    return s;
  }

  /**
   * A little person on the office floor, with no smoothing (3×, or 2× when `small`), outlined like
   * the office's own people unless the picture has its own outline: a small walk round first, then
   * the three views and a few poses made from them, or all 28 in the template's rows. The walk runs
   * on the timer named `timer`.
   */
  _renderLookPreview(r, box, timer, small) {
    const th = this.theme;
    const tile = (frame, flip) => previewTile(frame, { floor: th.floor, outline: th.outline, outlined: Boolean(r.outlined), flip });
    const canvasOf = (buf) => {
      const c = document.createElement('canvas');
      c.width = buf.w;
      c.height = buf.h;
      c.className = small ? 'look-tile is-small' : 'look-tile';
      c.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(buf.data), buf.w, buf.h), 0, 0);
      return c;
    };
    const steps = walkLoop().map((s) => tile(frameFor(r.frames, s.slot), s.flip));
    const walk = canvasOf(steps[0]);
    box.append(walk);
    const rows = previewRows(r.kind);
    for (const row of rows) {
      if (rows.length > 1) box.append(this._lookSpan('look-break')); // the full set: the template's rows
      for (const s of row) box.append(canvasOf(tile(frameFor(r.frames, s), false)));
    }
    box.hidden = false;
    if (this.reducedMotion) return;
    const g = walk.getContext('2d');
    const images = steps.map((b) => new ImageData(new Uint8ClampedArray(b.data), b.w, b.h));
    let i = 0;
    this[timer] = setInterval(() => {
      i = (i + 1) % images.length;
      g.putImageData(images[i], 0, 0);
    }, TICK_MS);
  }

  /** What copying the prompt (by hand) or the message for Cindy said. */
  _renderLookCopy() {
    const notes = (this.lookUi && this.lookUi.notes) || {};
    for (const [id, key] of [['lookCopyNote', 'prompt'], ['lookAskNote', 'ask']]) {
      const el = $(id);
      const s = notes[key] || '';
      if (el.textContent !== s) el.textContent = s;
    }
  }

  /** The footer: Save (a picture: into the library and on; a look picked in the library: Put on), Restore, the message. */
  _renderLookFoot() {
    const L = this.lookUi;
    if (!L) return;
    const t = this.t;
    const worn = this._lookWorn(L.id);
    const putOn = Boolean(L.pick);
    const save = $('lookSave');
    save.textContent = L.saving === 'save' ? t(putOn ? 'custom_puttingOn' : 'custom_saving') : t(putOn ? 'custom_putOn' : 'custom_save');
    save.disabled = L.busy || !(putOn ? L.pick !== worn : L.result && L.result.ok);
    save.setAttribute('aria-busy', String(L.saving === 'save'));
    $('lookCancel').textContent = t('custom_cancel');
    const restore = $('lookRestore');
    restore.hidden = !worn;
    restore.textContent = L.saving === 'restore' ? t('custom_restoring') : t('custom_restore');
    restore.setAttribute('aria-busy', String(L.saving === 'restore'));
    const msg = $('lookSaveMsg');
    msg.hidden = !L.saveMsg;
    if (msg.textContent !== L.saveMsg) msg.textContent = L.saveMsg;
  }

  /** A picture chosen, dropped or pasted: read it here, convert it, show the check. The newest wins. */
  async _lookTake(file) {
    const L = this.lookUi;
    if (!L || !file || L.saving) return;
    const job = ++this.lookJob;
    L.fileName = typeof file.name === 'string' ? file.name : '';
    L.result = null;
    L.busy = true;
    L.saveMsg = '';
    L.pick = null; // a look picked in the library gives way to the new picture
    L.ask = null;
    L.name = '';
    $('lookManual').open = true; // dropped or pasted anywhere: the check is in there
    this._renderLookLib();
    this._renderLookPick();
    this._renderLookFile();
    this._renderLookResult();
    this._renderLookFoot();
    const failed = (error) => ({ ok: false, kind: null, outlined: false, frames: null, errors: [error], warnings: [] });
    let result;
    try {
      const read = await this._readPicture(file);
      if (job !== this.lookJob) return;
      if (read.error) result = failed(read.error);
      else {
        await afterPaint(); // the conversion holds the page for a moment: let "converting…" show first
        if (job !== this.lookJob) return;
        result = convertPicture(read.img, 'auto');
      }
    } catch (_) {
      if (job !== this.lookJob) return;
      result = failed({ code: 'unreadable' });
    }
    L.busy = false;
    L.result = result;
    this._renderLookFile();
    this._renderLookResult();
    this._renderLookFoot();
    this._lookReveal($('lookResult'), 'start');
  }

  /**
   * The picture's pixels ({ width, height, data }) or { error }: only PNG, JPEG and WebP, at most
   * 20 MB and MAX_SIDE across (checked from the header before decoding), decoded by the browser.
   * Only pixels are read; nothing is kept.
   */
  async _readPicture(file) {
    if (!(file.size <= MAX_PICTURE_BYTES)) return { error: { code: 'fileTooBig' } };
    const head = new Uint8Array(await file.slice(0, 512 * 1024).arrayBuffer());
    const problem = pictureProblem(file.size, head);
    if (problem) return { error: problem };
    let bmp;
    try {
      bmp = await createImageBitmap(file);
    } catch (_) {
      return { error: { code: 'unreadable' } };
    }
    try {
      const { width, height } = bmp;
      if (!width || !height) return { error: { code: 'unreadable' } };
      if (width > MAX_SIDE || height > MAX_SIDE) return { error: { code: 'tooBig', width, height, max: MAX_SIDE } };
      const c = document.createElement('canvas');
      c.width = width;
      c.height = height;
      const g = c.getContext('2d', { willReadFrequently: true });
      g.drawImage(bmp, 0, 0);
      const px = g.getImageData(0, 0, width, height);
      c.width = 0;
      c.height = 0;
      return { img: { width, height, data: px.data } };
    } finally {
      bmp.close();
    }
  }

  /**
   * Save: a look picked in the library is put on (by reference); a converted picture goes into the
   * library under the name typed (else "My look N") and is put on.
   */
  async _saveLook() {
    const L = this.lookUi;
    if (!L || L.saving || L.busy) return;
    if (L.pick) {
      const ref = L.pick;
      if (ref === this._lookWorn(L.id)) return;
      await this._lookStore(L, 'save', () => saveLook(L.id, { ref }, this._lookKv()));
      return;
    }
    const r = L.result;
    if (!r || !r.ok) return;
    const name = L.name.trim() || nextLookName(this.lookLibrary, this.t); // the store tidies it
    await this._lookStore(L, 'save', async () => {
      const look = await encodeLook(r.frames, r.kind, { outlined: Boolean(r.outlined) });
      // Null when it cannot be kept (more than 255 colours); never handed on.
      return look ? saveLook(L.id, { look, name }, this._lookKv()) : { ok: false, code: 'look' };
    });
  }

  async _restoreLook() {
    const L = this.lookUi;
    if (!L || L.saving || !this._lookWorn(L.id)) return;
    await this._lookStore(L, 'restore', () => saveLook(L.id, null, this._lookKv()));
  }

  /**
   * Save or restore; on success every saved look goes to the office and the window closes. A save
   * refused for room says so (the library is full); a look deleted meanwhile says so and the library
   * shows what is there now; anything else ('kv': /kv could not be read or written, or a look or id
   * the store will not take) is "couldn't save, try again".
   */
  async _lookStore(L, what, run) {
    L.saving = what;
    L.saveMsg = '';
    L.ask = null;
    this._renderLookAsk();
    this._renderLookFoot();
    let msg = this.t('custom_saveFailed');
    try {
      const r = await run();
      if (r && r.ok) {
        if (r.assign && r.library) await this._useLooks(r.assign, r.library);
        else await this._loadLooks(null);
        if (this.lookUi === L) this._closeLook();
        this._say(lookWords(L.target, this.t)[what === 'save' ? 'saved' : 'restored']);
        return;
      }
      if (r && r.code === 'budget') msg = budgetText(r, this.t, LOOKS_BUDGET);
      else if (r && r.code === 'ref') {
        msg = this.t('custom_lib_gone');
        this._loadLooks(null);
      }
    } catch (_) { /* said below */ }
    if (this.lookUi !== L) return;
    L.saving = false;
    L.saveMsg = msg;
    this._renderLookFoot();
  }

  /**
   * Copy a field's text (the prompt, or the message for Cindy; `key` names its note): the clipboard
   * API, else the copy command on a hidden field (Cindy refuses clipboard permission to plugin
   * pages), else select it and say which keys copy.
   */
  async _copyField(fieldId, key) {
    const L = this.lookUi;
    if (!L) return;
    const text = $(fieldId).value;
    let ok = false;
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(text);
        ok = true;
      }
    } catch (_) { ok = false; }
    if (!ok) ok = this._copyByCommand(text);
    if (this.lookUi !== L) return;
    this.lookCopyTimers = this.lookCopyTimers || {};
    clearTimeout(this.lookCopyTimers[key]);
    if (ok) {
      L.notes[key] = this.t('custom_copied');
      this.lookCopyTimers[key] = setTimeout(() => {
        if (this.lookUi !== L) return;
        L.notes[key] = '';
        this._renderLookCopy();
      }, 2500);
    } else {
      const field = $(fieldId);
      field.focus();
      field.select();
      L.notes[key] = this.t('custom_copyKeys', { keys: copyKeys(navigator.platform) });
    }
    this._renderLookCopy();
  }

  _copyByCommand(text) {
    const back = document.activeElement;
    const field = document.createElement('textarea');
    field.value = text;
    field.setAttribute('readonly', '');
    field.setAttribute('aria-hidden', 'true');
    field.tabIndex = -1;
    field.className = 'look-clip';
    $('lookDialog').appendChild(field);
    field.select();
    let ok = false;
    try {
      ok = document.execCommand('copy');
    } catch (_) { ok = false; }
    field.remove();
    if (back && back.focus) back.focus();
    return Boolean(ok);
  }

  /** Tab and Shift+Tab go round inside a dialog (the custom look window, or the look library). */
  _lookTrap(ev, dialog = $('lookDialog')) {
    const els = this._lookFocusables(dialog);
    if (!els.length) return;
    const first = els[0];
    const last = els[els.length - 1];
    const active = document.activeElement;
    const inside = dialog.contains(active);
    if (ev.shiftKey && (!inside || active === first)) {
      ev.preventDefault();
      last.focus();
    } else if (!ev.shiftKey && (!inside || active === last)) {
      ev.preventDefault();
      first.focus();
    }
  }

  _lookFocusables(dialog = $('lookDialog')) {
    return [...dialog.querySelectorAll('button, input, textarea, summary, [tabindex]')].filter((el) => !el.disabled && el.tabIndex >= 0 && !el.closest('[hidden]') && el.getClientRects().length > 0);
  }

  // ── The look library (形象库, top bar) ───────────────────────────────────────────────────────
  // Owner, 2026-12-10: 「页面右上角展示一个按钮，点击会展示所有上传过的形象以及已有的形象」. Every look:
  // the ones that come with the plugin, then the owner's, newest first; each with its front picture,
  // name, kind and who wears it now. The owner's own can be renamed (in place) and deleted (asked
  // first, here; refused while anyone wears it, saying who). Nothing is put on from here: that is
  // done from someone's card, and the window says so.

  _bindGallery() {
    const layer = $('galleryLayer');
    $('galleryClose').addEventListener('click', () => this._closeGallery());
    const list = $('galleryList');
    list.addEventListener('click', (ev) => {
      const b = ev.target.closest('button[data-role]');
      const G = this.galleryUi;
      const x = b && G ? G.tiles.find((y) => y.ref === b.dataset.ref) : null;
      if (!x) return;
      if (b.dataset.role === 'rename') this._galleryRename(x);
      else if (b.dataset.role === 'delete') this._galleryAskDelete(x);
      else if (b.dataset.role === 'askNo') this._galleryAskClose(true);
      else if (b.dataset.role === 'askYes') this._galleryDelete();
    });
    list.addEventListener('input', (ev) => {
      if (ev.target.dataset.role === 'name' && this.galleryUi && this.galleryUi.rename) this.galleryUi.rename.value = ev.target.value;
    });
    list.addEventListener('keydown', (ev) => {
      if (ev.target.dataset.role !== 'name' || ev.key !== 'Enter' || ev.isComposing) return;
      ev.preventDefault();
      this._galleryRenameDone(true);
    });
    // Leaving the name field keeps what was typed (Esc, above, puts the old name back).
    list.addEventListener('focusout', (ev) => {
      if (ev.target.dataset.role === 'name' && this.galleryOpen) this._galleryRenameDone(false);
    });
    // Esc: the name being typed or the question first, then the library; Tab goes round inside.
    document.addEventListener('keydown', (ev) => {
      if (!this.galleryOpen) return;
      if (ev.key === 'Escape') {
        if (ev.isComposing) return;
        ev.preventDefault();
        ev.stopPropagation();
        const G = this.galleryUi;
        if (G && G.rename && !G.rename.saving) this._galleryRenameCancel();
        else if (G && G.ask && !G.deleting) this._galleryAskClose(true);
        else this._closeGallery();
      } else if (ev.key === 'Tab') this._lookTrap(ev, $('galleryDialog'));
    }, true);
    document.addEventListener('focusin', (ev) => {
      if (!this.galleryOpen || layer.contains(ev.target)) return;
      const first = this._lookFocusables($('galleryDialog'))[0];
      if (first) first.focus();
    });
  }

  _openGallery() {
    if (this.galleryOpen || this.lookOpen) return;
    this._hideTip();
    this._hideLabelTip();
    this._closeStyleNews();
    this._closeMenu(false);
    this._setHover(null);
    this.galleryReturn = document.activeElement;
    this.galleryOpen = true;
    this.galleryUi = { tiles: [], ask: null, deleting: false, rename: null };
    this._renderGallery();
    $('galleryLayer').hidden = false;
    $('app').inert = true;
    $('galleryBody').scrollTop = 0;
    $('galleryClose').focus();
  }

  _closeGallery() {
    if (!this.galleryOpen) return;
    this.galleryOpen = false;
    this.galleryUi = null;
    clearTimeout(this.galleryNoteTimer);
    $('galleryLayer').hidden = true;
    $('app').inert = false;
    const list = $('galleryList');
    list.textContent = '';
    list.__sig = '';
    $('galleryNote').textContent = '';
    const back = [$('libraryToggle'), this.galleryReturn, this.canvas].find((el) => el && el.isConnected && !el.disabled && el !== document.body && el.getClientRects().length);
    this.galleryReturn = null;
    if (back) back.focus({ preventScroll: true });
  }

  /** The cards, made again only when what they show changes (focus stays on the same control). */
  _renderGallery() {
    const G = this.galleryUi;
    if (!G) return;
    const t = this.t;
    const th = this.theme;
    const state = { assign: this.lookAssign, library: this.lookLibrary };
    const tiles = libraryTiles(state, null, t, this.lang);
    G.tiles = tiles;
    // A look deleted meanwhile (another window, a chat): nothing left to rename or ask about.
    const refs = new Set(tiles.map((x) => x.ref));
    if (G.ask && !G.deleting && !refs.has(LIBRARY_REF + G.ask.id)) G.ask = null;
    if (G.rename && !G.rename.saving && !refs.has(LIBRARY_REF + G.rename.id)) G.rename = null;
    const text = (id, s) => {
      const el = $(id);
      if (el.textContent !== s) el.textContent = s;
    };
    text('galleryTitle', t('custom_lib_title'));
    const use = libraryUseText(state, t, LOOKS_BUDGET);
    text('galleryUse', use.text);
    $('galleryUse').classList.toggle('is-high', use.high);
    text('galleryHint', t('custom_gallery_hint'));
    $('galleryClose').setAttribute('aria-label', t('a11y_close'));
    const list = $('galleryList');
    list.setAttribute('aria-label', t('custom_lib_title'));
    const who = tiles.map((x) => ownerNames(x.users, this.model, t, this._l()));
    const sig = JSON.stringify([th.floor, th.outline, this.lang, tiles.map((x, i) => { const o = this._lookOf(x.ref); return [x.ref, x.name, x.kind, who[i], o ? o.rev : '']; }), G.ask, G.deleting, G.rename && [G.rename.id, G.rename.saving, G.rename.error]]);
    if (list.__sig === sig) return;
    const active = document.activeElement;
    const had = active && list.contains(active) ? { ref: active.dataset.ref, role: active.dataset.role } : null;
    list.__sig = sig;
    list.textContent = '';
    tiles.forEach((x, i) => list.append(this._galleryItem(x, who[i], i)));
    const back = had && [...list.querySelectorAll('[data-role]')].find((el) => el.dataset.ref === had.ref && el.dataset.role === had.role);
    if (back) back.focus({ preventScroll: true });
  }

  /** One card: the front picture at 2× on the office floor, the name (or its field), kind, who wears it, delete. */
  _galleryItem(x, who, i) {
    const G = this.galleryUi;
    const t = this.t;
    const th = this.theme;
    const make = (tag, cls, s) => {
      const el = document.createElement(tag);
      if (cls) el.className = cls;
      if (s !== undefined) el.textContent = s;
      return el;
    };
    const li = make('li', 'gallery-item');
    li.dataset.ref = x.ref;
    const o = this._lookOf(x.ref);
    const buf = previewTile(o ? frameFor(o.d.frames, STAND.down) : null, { floor: th.floor, outline: th.outline, outlined: Boolean(o && o.d.outlined) });
    const c = document.createElement('canvas');
    c.width = buf.w;
    c.height = buf.h;
    c.setAttribute('aria-hidden', 'true');
    c.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(buf.data), buf.w, buf.h), 0, 0);
    const info = make('div', 'gallery-info');
    const row = make('div', 'gallery-name-row');
    const renaming = G.rename && G.rename.id === x.id && !x.preset;
    if (renaming) {
      const input = make('input', 'gallery-name-input');
      input.type = 'text';
      input.value = G.rename.value;
      input.maxLength = LOOK_NAME_MAX;
      input.autocomplete = 'off';
      input.spellcheck = false;
      input.disabled = Boolean(G.rename.saving);
      input.dataset.ref = x.ref;
      input.dataset.role = 'name';
      input.setAttribute('aria-label', t('custom_lib_nameLabel'));
      row.append(input);
    } else {
      row.append(make('span', 'gallery-name', x.name));
      if (!x.preset) {
        const b = make('button', 'icon-btn');
        b.type = 'button';
        b.dataset.ref = x.ref;
        b.dataset.role = 'rename';
        const label = t('custom_lib_rename', { name: x.name });
        b.setAttribute('aria-label', label);
        b.title = label;
        b.innerHTML = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M10.6 2.9a1.5 1.5 0 0 1 2.1 2.1L6 11.7l-3 .9.9-3z"/></svg>';
        row.append(b);
      }
    }
    info.append(row);
    if (renaming && G.rename.error) info.append(make('p', 'gallery-err', G.rename.error));
    const meta = make('div', 'gallery-meta');
    if (x.preset) meta.append(make('span', 'gallery-badge', t('custom_lib_builtin')));
    meta.append(make('span', 'gallery-badge', t('custom_lib_kind_' + x.kind)));
    info.append(meta);
    info.append(make('div', 'gallery-users ' + (x.users.length ? 'is-worn' : 'is-free'), x.users.length ? t('custom_lib_usedBy', { who }) : t('custom_lib_unused')));
    if (!x.preset) {
      const ask = G.ask && G.ask.id === x.id ? G.ask : null;
      if (ask) info.append(this._galleryAsk(x, ask, who, i));
      else {
        const actions = make('div', 'gallery-actions');
        const del = make('button', 'secondary is-small look-danger', t('custom_lib_deleteYes'));
        del.type = 'button';
        del.dataset.ref = x.ref;
        del.dataset.role = 'delete';
        del.setAttribute('aria-label', t('custom_lib_delete', { name: x.name }));
        actions.append(del);
        info.append(actions);
      }
    }
    li.append(c, info);
    return li;
  }

  /** The delete question inside a card: confirm, or refused while worn (saying who). */
  _galleryAsk(x, ask, who, i) {
    const G = this.galleryUi;
    const t = this.t;
    const refused = ask.what === 'inUse';
    const box = document.createElement('div');
    box.className = 'look-lib-ask' + (refused ? ' is-refused' : '');
    box.setAttribute('role', 'group');
    const p = document.createElement('p');
    p.className = 'look-lib-ask-text';
    p.id = 'galleryAsk' + i;
    p.textContent = refused ? t('custom_lib_inUse', { name: x.name, who: ownerNames(ask.users, this.model, t, this._l()) }) : t('custom_lib_confirm', { name: x.name });
    box.setAttribute('aria-labelledby', p.id);
    box.append(p);
    if (ask.error) {
      const err = document.createElement('p');
      err.className = 'look-lib-ask-err';
      err.textContent = ask.error;
      box.append(err);
    }
    const buttons = document.createElement('div');
    buttons.className = 'look-lib-ask-buttons';
    const button = (cls, s, role) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = cls;
      b.textContent = s;
      b.dataset.ref = x.ref;
      b.dataset.role = role;
      b.disabled = Boolean(G.deleting);
      return b;
    };
    buttons.append(button('secondary is-small', refused ? t('custom_lib_ok') : t('custom_cancel'), 'askNo'));
    if (!refused) {
      const yes = button('secondary is-small look-danger', G.deleting ? t('custom_lib_deleting') : t('custom_lib_deleteYes'), 'askYes');
      yes.setAttribute('aria-busy', String(Boolean(G.deleting)));
      buttons.append(yes);
    }
    box.append(buttons);
    return box;
  }

  _galleryFocus(ref, roles) {
    const els = [...$('galleryList').querySelectorAll('[data-role]')].filter((el) => el.dataset.ref === ref);
    const el = roles.map((r) => els.find((e) => e.dataset.role === r)).find(Boolean);
    if (el) el.focus();
    return Boolean(el);
  }

  _galleryAskDelete(x) {
    const G = this.galleryUi;
    if (!G || x.preset || G.deleting || (G.rename && G.rename.saving)) return;
    G.rename = null;
    G.ask = x.users.length ? { what: 'inUse', id: x.id, users: x.users } : { what: 'confirm', id: x.id, error: '' };
    this._renderGallery();
    this._galleryFocus(x.ref, ['askNo']);
  }

  _galleryAskClose(refocus) {
    const G = this.galleryUi;
    if (!G || !G.ask || G.deleting) return;
    const ref = LIBRARY_REF + G.ask.id;
    G.ask = null;
    this._renderGallery();
    if (refocus) this._galleryFocus(ref, ['delete', 'rename']);
  }

  /** Delete the look asked about; focus then goes to the card after it (or the one before). */
  async _galleryDelete() {
    const G = this.galleryUi;
    const ask = G && G.ask;
    if (!ask || ask.what !== 'confirm' || G.deleting) return;
    const t = this.t;
    const x = G.tiles.find((y) => !y.preset && y.id === ask.id);
    const name = x ? x.name : '';
    const order = G.tiles.map((y) => y.ref);
    const at = order.indexOf(LIBRARY_REF + ask.id);
    const next = order[at + 1] || order[at - 1] || null;
    G.deleting = true;
    ask.error = '';
    this._renderGallery();
    const r = await this._deleteFromLibrary(ask.id);
    if (this.galleryUi !== G) return;
    G.deleting = false;
    if (r && r.ok) {
      G.ask = null;
      this._renderGallery();
      this._galleryNote(t('custom_lib_deleted', { name }));
      if (!next || !this._galleryFocus(next, ['rename', 'delete'])) $('galleryClose').focus();
      return;
    }
    if (r && r.code === 'inUse') {
      // Put on meanwhile (in the window, or from a chat): say who wears it now.
      G.ask = { what: 'inUse', id: ask.id, users: Array.isArray(r.targets) ? r.targets : [] };
      this._loadLooks(null);
    } else ask.error = t('custom_lib_deleteFailed');
    this._renderGallery();
    this._galleryFocus(LIBRARY_REF + ask.id, ['askNo']);
  }

  /** Rename one of the owner's looks: its name becomes a field (Enter or leaving it keeps the name typed, Esc puts it back). */
  _galleryRename(x) {
    const G = this.galleryUi;
    if (!G || x.preset || G.deleting || (G.rename && G.rename.saving)) return;
    G.ask = null;
    G.rename = { id: x.id, ref: x.ref, value: x.named ? x.name : '', before: x.named ? x.name : '', saving: false, error: '' };
    this._renderGallery();
    const input = [...$('galleryList').querySelectorAll('input[data-role="name"]')].find((el) => el.dataset.ref === x.ref);
    if (input) {
      input.focus();
      input.select();
    }
  }

  _galleryRenameCancel() {
    const G = this.galleryUi;
    if (!G || !G.rename || G.rename.saving) return;
    const ref = G.rename.ref;
    G.rename = null;
    this._renderGallery();
    this._galleryFocus(ref, ['rename']);
  }

  /** Keep the name typed (Enter, or the field left); unchanged, the field just closes. */
  async _galleryRenameDone(byKey) {
    const G = this.galleryUi;
    const rn = G && G.rename;
    if (!rn || rn.saving) return;
    const t = this.t;
    const name = rn.value.trim();
    if (name === rn.before) {
      G.rename = null;
      this._renderGallery();
      if (byKey) this._galleryFocus(rn.ref, ['rename']);
      return;
    }
    rn.saving = true;
    let r = null;
    try {
      r = await renameLibraryLook(rn.id, name, this._lookKv());
    } catch (_) { r = null; }
    if (r && r.ok) await this._useLooks(r.assign, r.library);
    if (this.galleryUi !== G) return;
    if (r && r.ok) {
      G.rename = null;
      this._renderGallery();
      const x = G.tiles.find((y) => y.ref === rn.ref);
      this._galleryNote(t('custom_lib_renamed', { name: x ? x.name : name }));
      if (byKey) this._galleryFocus(rn.ref, ['rename']);
      return;
    }
    rn.saving = false;
    rn.error = r && r.code === 'budget' ? budgetText(r, t, LOOKS_BUDGET) : t('custom_lib_renameFailed');
    this._renderGallery();
    const input = [...$('galleryList').querySelectorAll('input[data-role="name"]')].find((el) => el.dataset.ref === rn.ref);
    if (input) input.focus();
  }

  _galleryNote(s) {
    const el = $('galleryNote');
    clearTimeout(this.galleryNoteTimer);
    el.textContent = s;
    this.galleryNoteTimer = setTimeout(() => { el.textContent = ''; }, 4000);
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

let booted = null; // the page boot() started, for hostContextChanged()

/**
 * Entry point used by boot.js (plugin), the title-bar view's module script ({ mode: 'app', app: the
 * connected MCP Apps App }) and the standalone preview.
 */
export function boot(opts = {}) {
  const app = new App({ mode: opts.mode || 'plugin', snapshot: opts.snapshot || null, host: opts.app || null });
  booted = app;
  if (typeof window !== 'undefined') window.CindyOfficeApp = app; // for screenshots and debugging
  const go = () => app.start();
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', go);
  else go();
  return app;
}

/** The title-bar view's host context changed (theme, colours, language): its module script calls this. */
export function hostContextChanged() {
  if (booted) booted.hostContextChanged();
}
