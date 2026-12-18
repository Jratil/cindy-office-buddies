// Page controller: data source (the logic page over BroadcastChannel in the plugin's own pages, over
// the plugin's office_view tool in the title-bar view (apphost.js), or demo), status bar, hover card,
// click → one-sentence bubble, side panel with "open in Cindy", theme and preferences, and the 8 fps
// loop. Rendering itself lives in render.js.

import { truncateText, formatDuration, formatAgo, isDecember, xmasOn, isSpringFestival, springOn, isWinter, SPRING_FESTIVAL } from './util.js';
import { DEMO_TIMES, demoAge, demoTimeAt, setDemoClock, realNow } from './democlock.js';
import { makeT, resolveLang, hasString } from './i18n.js';
import { buildModel, attentionList, STATUSES, ME_LOOK, standaloneKeepId, standaloneKeepMs, STANDALONE_KEEP_DEFAULT, standaloneAtId, STANDALONE_AT_DEFAULT } from './model.js';
import { describeEntity, friendlyRequestTitle } from './oneliner.js';
import { buildLayout, layoutSignature, officeStyle } from './layout.js';
import { THEMES, themeWithTokens } from './palette.js';
import { Office, TICK_MS, TILE, sameSeats } from './behavior.js';
import { demoSnapshot, applyDemoAnswers, demoSearch, demoSummaries, demoRecap } from './demo.js';
import { Renderer, pickScale, blockName } from './render.js';
import { placeCard } from './placement.js';
import { validateOrder, rememberOrder, keepOrder, blockKey, moveInTier, moveNextTo, rowOutcome, tierOfKey, tierPosition } from './arrange.js';
import { SearchBox, MORE_ROW, TITLES_AGAIN_MS, TITLES_TRIES, EXCEPT_SHOWN, cleanAnswer, opensSearch, searchKey, searchKeyName, openRow, openPlugins, searchView, searchSaid, searchListHtml, searchLinesHtml, searchFootHtml, searchBlankHtml, SUMMARIES_CHOICES, summariesPick, summariesNow, summariesHtml, settingRowsHtml, rulesState, rulesPageHtml, exceptGroups, exceptPageHtml, modelPageHtml, keptPageHtml } from './searchui.js';
import { RULES_MAX, DEFAULT_RULES, summaryRules, summaryExcept } from './sumsettings.js';
import { TIP_FOR, MORE_GROUPS, chipTip, menuItem, demoTimeItems, keepItems, standaloneAtItems, statTip, placeTip } from './tips.js';
import { planHelpers } from './helpers.js';
import { daySummary, BOARD_ID } from './summary.js';
import { looksStuck, quietMs, petsToday, addPets } from './cues.js';
import { newYearOn, isNewYearDays, isNewYearsEve, isNewYearsDay, newYearOf, msToNewYear, partyTime, countdownSecond, yearFlash, fireworksLevel, paintDigits, fireworksNoteKey } from './newyear.js';
import { welcomeNames, hasBox, anniversaryOf, dayLine } from './newcomers.js';
import { weatherAt, rainyDay, nextLightning } from './weather.js';
import { convertPicture, frameFor, templateFromFrames, STAND, MAX_SIDE } from './custom.js';
import { PRESETS, PRESET_REF, TEMPLATE_PRESET } from './lookpresets.js';
import { updateKv, readKv, pageLocks } from './kvstore.js';
import { encodeLook, decodeLook, looksFromStore, resolveLook, saveLook, keepLook, deleteLibraryLook, renameLibraryLook, LOOKS_BUDGET, LIBRARY_REF } from './customstore.js';
import { MAX_PICTURE_BYTES, LOOKS_LOCAL_KEY, LOOK_NAME_MAX, pictureProblem, pickPictureFile, lookTarget, lookWords, lookMessages, recognisedText, budgetText, lookPrompt, copyKeys, looksBackend, localKvFetch, lookRev, libraryTiles, ownerNames, inUseText, cindyMessage, nextLookName, libraryUseText, previewRows, walkLoop, previewTile } from './customui.js';
import { AppBridge, toolKvFetch, toolLocks, hostTheme, hostLocale, hostStyleVariables, photoViaTool, savePhotoFile, PHOTO_MAX_BYTES } from './apphost.js';
import { ANSWER_TIMEOUT_MS } from './apphost.js';
import { requestsFor, oneClick, answerErrorKey } from './answers.js';
import { soundOf, SoundGate, SoundPlayer, HIDDEN_CLAIM_DELAY_MS } from './sounds.js';
import { AWAY_MS, AWAY_DEMO_MS, AWAY_CARD_MS, present, Presence, awaySummary, awayCard } from './away.js';
import { ownerQueue } from './myoffice.js';
import { santaWeek } from './routines.js';
import { daysIn, cleanReport } from './history.js';
import { renderPhoto, photoPng, photoFactor, photoDate, photoFileName } from './photo.js';
import { reportYear } from './history.js';
import { reportPages, renderReportPage, renderReportSheet, reportScale, reportSheetFactors, reportFileName, yearOver, REPORT_PAGE_W, REPORT_PAGE_H } from './report.js';
import { toBase64 } from './png.js';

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
// How long a new window height must hold before the building is stretched or shrunk to it: a bar
// above the office that comes and goes (a notice, a second line of chips) does not move the floor.
const FILL_SETTLE_MS = 800;
/** A floor plan's signature without the window height it was stretched to (layout.js). */
const unstretched = (sig) => String(sig || '').replace(/\|h\d+$/, '');
const PREF_KEYS = ['xmas', 'spring', 'newYear', 'demo', 'hideQuiet'];
PREF_KEYS.push('muted'); // sounds off (sounds.js); kept in /kv like the switches
// Whether the owner arranged the blocks by hand (the order itself is kept either way: arrange.js keepOrder).
PREF_KEYS.push('arranged');
// The group photo's 「显示名字」 switch: name plates on the photo, as last picked.
PREF_KEYS.push('photoNames');
// Petting the cat: a press on it held this long keeps petting it (it purrs); the day's count goes
// into /kv (`pets`, cues.js addPets) a moment after the last pet, several in one write. Pets of the
// demo office (demo data, the preview) are counted in page memory only.
const PET_HOLD_AFTER_MS = 400;
const PETS_SAVE_MS = 1500;
// One-time notes, kept by id once shown; only these ids are stored.
const NEWS_IDS = ['openPlan'];
// Someone finished says their last line now and then (_rotateDoneBubble) for this long after their
// last activity, or while a buddy's reply is unread. Conversations stay on the floor for 6 hours
// now (sessions.js SESSION_KEEP_MS): without this, lines hours old would keep coming back.
const DONE_TALK_MS = 60 * 60000;
// The items under More with a "?", each with the id of its tip: shown on hover of the "?", keyboard focus of the item, or a tap of the "?".
const HELP_TIPS = { keepStandalone: 'keepTip', standaloneAt: 'atTip' };
// How long a search may take (ms): the names are in the logic page's memory; the messages are looked for
// on every computer, some of them slow to answer (as long as the title-bar view waits: apphost.js).
const SEARCH_WAIT_MS = { names: 10000, messages: 25000 };
// A choice of summaries picked here counts before the snapshot says so for this long (ms): the logic
// page reads the switches again first.
const SUMMARIES_FRESH_MS = 20000;
// The conversations there are to leave out of the summaries: as far back as this (days), read in so many
// pages of the names search at most.
const EXCEPT_DAYS = 30;
const EXCEPT_PAGES = 12;
const ROWS_MOVE = Object.freeze({ duration: 240, easing: 'cubic-bezier(.22,.78,.22,1)' }); // the rows found, when some come or go
// The summaries' list going from one of its pages to another: all of it in one movement this long.
const SUM_MOVE = Object.freeze({ duration: 460, easing: 'cubic-bezier(.4,0,.15,1)', fill: 'both' });

function validSeen(x) {
  return Array.isArray(x) ? NEWS_IDS.filter((id) => x.includes(id)) : [];
}

/**
 * The one-time note to show when the office opens, if any: the new office style, in Cindy (the full
 * page or the title-bar view; not in the standalone preview), until it has been shown once.
 */
export function newsToShow(prefs, mode) {
  return (mode === 'plugin' || mode === 'app') && !validSeen(prefs && prefs.seen).includes('openPlan') ? 'openPlan' : null;
}

/**
 * The owner's saved preferences read back over `defaults`, every value checked (anything odd keeps
 * the default): the five switches, the order of rooms and areas (arrange.js), the language once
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
  // Saved before the order was kept by itself, an order was always the owner's own arrangement.
  if (typeof s.arranged !== 'boolean') prefs.arranged = prefs.order.length > 0;
  prefs.lang = s.lang === 'zh-CN' || s.lang === 'en' ? s.lang : null;
  prefs.style = officeStyle(s.style);
  prefs.styleChosen = s.style === 'open' || s.style === 'rooms';
  prefs.seen = validSeen(s.seen);
  // How long the conversation area keeps its people: one of the choices, else not set (12 hours).
  prefs.keepStandalone = standaloneKeepId(s.keepStandalone);
  // Where its row goes: below or above the projects, else not set (below).
  prefs.standaloneAt = standaloneAtId(s.standaloneAt);
  // What gets a summary: what was said in the last 3, 7 or 30 days, else nothing (searchui.js).
  prefs.summaries = summariesPick(s.summaries);
  // The owner's own rules for them, and what they leave out (sumsettings.js).
  prefs.summaryRules = summaryRules(s.summaryRules);
  prefs.summaryExcept = summaryExcept(s.summaryExcept);
  return prefs;
}

/**
 * What is saved: the switches, the order, the language once picked (not picked: follow Cindy) and
 * the office style only once the owner has picked one with the switch (the open plan became the
 * default; had the style been saved for everyone, those who never chose would have kept the old
 * one), so a change of the default reaches everyone who has not chosen.
 */
export function prefsToStore(prefs) {
  const data = {};
  for (const k of PREF_KEYS) data[k] = prefs[k];
  data.order = validateOrder(prefs.order);
  data.lang = prefs.lang || undefined;
  if (prefs.styleChosen) data.style = officeStyle(prefs.style);
  const seen = validSeen(prefs.seen);
  if (seen.length) data.seen = seen;
  // Only once picked, like the office style: a later default reaches everyone who never chose.
  const keep = standaloneKeepId(prefs.keepStandalone);
  if (keep) data.keepStandalone = keep;
  const at = standaloneAtId(prefs.standaloneAt);
  if (at) data.standaloneAt = at;
  // Off is not kept: the field goes. What was written stays.
  const sum = summariesPick(prefs.summaries);
  if (sum) data.summaries = sum;
  const { text, since } = summaryRules(prefs.summaryRules);
  if (text || since) data.summaryRules = { text, ...(since ? { since } : {}) };
  const except = summaryExcept(prefs.summaryExcept);
  if (except.length) data.summaryExcept = except;
  return data;
}

function $(id) {
  return document.getElementById(id);
}

/** Whether someone is out for lunch (or on their way out; routines.js): from when they set off until they are back in. */
function atLunch(office, id) {
  const a = office && office.actors && office.actors.get(id);
  return Boolean(a && a.lunch);
}

/** Icons of the top bar's two buttons and of the items in the More menu, by item (stroked, 16 × 16). */
const CHIP_ICONS = {
  // A magnifier, as in the search box.
  search: '<svg class="chip-svg" viewBox="0 0 16 16" aria-hidden="true"><circle cx="7" cy="7" r="4.5"/><path d="M10.25 10.25l3.25 3.25"/></svg>',
  // A portrait in a frame: the looks people wear.
  libraryToggle: '<svg class="chip-svg" viewBox="0 0 16 16" aria-hidden="true"><rect x="2.25" y="2.25" width="11.5" height="11.5" rx="2.5"/><circle cx="8" cy="6.6" r="2"/><path d="M4.6 12.1c.6-1.6 1.9-2.5 3.4-2.5s2.8.9 3.4 2.5"/></svg>',
  more: '<svg class="chip-svg" viewBox="0 0 16 16" aria-hidden="true"><circle cx="3.5" cy="8" r="1"/><circle cx="8" cy="8" r="1"/><circle cx="12.5" cy="8" r="1"/></svg>',
  // An eye, struck through while quiet projects are hidden (chipIcon).
  quietToggle: '<svg class="chip-svg" viewBox="0 0 16 16" aria-hidden="true"><path d="M1.5 8s2.4-4.5 6.5-4.5S14.5 8 14.5 8 12.1 12.5 8 12.5 1.5 8 1.5 8z"/><circle cx="8" cy="8" r="1.9"/></svg>',
  quietHidden: '<svg class="chip-svg" viewBox="0 0 16 16" aria-hidden="true"><path d="M1.5 8s2.4-4.5 6.5-4.5S14.5 8 14.5 8 12.1 12.5 8 12.5 1.5 8 1.5 8z"/><circle cx="8" cy="8" r="1.9"/><path d="M2.5 2.5l11 11"/></svg>',
  // A speaker with waves, struck out with an x while sounds are muted (chipIcon; on More too).
  soundToggle: '<svg class="chip-svg" viewBox="0 0 16 16" aria-hidden="true"><path d="M2.25 6.1h2.6l3.4-2.85v9.5l-3.4-2.85h-2.6z"/><path d="M10.6 5.9c.65.6 1 1.3 1 2.1s-.35 1.5-1 2.1M12.4 4.2c1.2 1.05 1.85 2.35 1.85 3.8s-.65 2.75-1.85 3.8"/></svg>',
  soundMuted: '<svg class="chip-svg" viewBox="0 0 16 16" aria-hidden="true"><path d="M2.25 6.1h2.6l3.4-2.85v9.5l-3.4-2.85h-2.6z"/><path d="M10.75 6.25l3.5 3.5M14.25 6.25l-3.5 3.5"/></svg>',
  // A camera: the group photo.
  photoShot: '<svg class="chip-svg" viewBox="0 0 16 16" aria-hidden="true"><path d="M2.25 5.5c0-.69.56-1.25 1.25-1.25h1.75l1.1-1.5h3.3l1.1 1.5h1.75c.69 0 1.25.56 1.25 1.25v6.25c0 .69-.56 1.25-1.25 1.25h-9c-.69 0-1.25-.56-1.25-1.25z"/><circle cx="8" cy="8.5" r="2.25"/></svg>',
  // A folded newspaper: the year in review.
  yearReport: '<svg class="chip-svg" viewBox="0 0 16 16" aria-hidden="true"><path d="M2.75 3.25h8.5v9c0 .55.45 1 1 1H3.75c-.55 0-1-.45-1-1z"/><path d="M11.25 6.25h2v6c0 .55-.45 1-1 1"/><path d="M4.75 5.5h4.5M4.75 8h4.5M4.75 10.5h2.75"/></svg>',
  // Four arrows, the usual "move" sign.
  arrangeToggle: '<svg class="chip-svg" viewBox="0 0 16 16" aria-hidden="true"><path d="M8 1.75v12.5M1.75 8h12.5M6.1 3.65 8 1.75l1.9 1.9M6.1 12.35 8 14.25l1.9-1.9M3.65 6.1 1.75 8l1.9 1.9M12.35 6.1 14.25 8l-1.9 1.9"/></svg>',
  styleToggle: '<svg class="chip-svg" viewBox="0 0 16 16" aria-hidden="true"><rect x="1.75" y="2.25" width="12.5" height="11.5" rx="1.5"/><path d="M4.25 6.25h2.5M9.25 6.25h2.5M4.25 10.25h2.5M9.25 10.25h2.5"/></svg>',
  xmasToggle: '<svg class="chip-svg" viewBox="0 0 16 16" aria-hidden="true"><path d="M8 1.5v13M2.4 4.75l11.2 6.5M2.4 11.25l11.2-6.5M6.2 2.6 8 4.2l1.8-1.6M6.2 13.4 8 11.8l1.8 1.6"/></svg>',
  // A round lantern with its caps and tassel.
  // A firework bursting.
  newYearToggle: '<svg class="chip-svg" viewBox="0 0 16 16" aria-hidden="true"><path d="M8 2v2.5M8 11.5V14M2 8h2.5M11.5 8H14M3.75 3.75l1.75 1.75M10.5 10.5l1.75 1.75M3.75 12.25 5.5 10.5M10.5 5.5l1.75-1.75"/><circle cx="8" cy="8" r="1.25"/></svg>',
  springToggle: '<svg class="chip-svg" viewBox="0 0 16 16" aria-hidden="true"><path d="M8 1v1.5M6 2.5h4M6 12.5h4M8 12.5V15M4.25 7.5c0-2.76 1.68-5 3.75-5s3.75 2.24 3.75 5-1.68 5-3.75 5-3.75-2.24-3.75-5zM8 2.5c-1.2 1.2-1.7 3-1.7 5s.5 3.8 1.7 5c1.2-1.2 1.7-3 1.7-5s-.5-3.8-1.7-5z"/></svg>',
  demoToggle: '<svg class="chip-svg" viewBox="0 0 16 16" aria-hidden="true"><rect x="2.25" y="3.25" width="11.5" height="8.5" rx="1.5"/><path d="M5.5 14h5M8 11.75V14M6.75 5.75 9.75 7.5 6.75 9.25z"/></svg>',
  demoTime: '<svg class="chip-svg" viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="5.75"/><path d="M8 4.75V8l2.25 1.5"/></svg>',
  // An hourglass: how long the conversation area keeps its people.
  keepStandalone: '<svg class="chip-svg" viewBox="0 0 16 16" aria-hidden="true"><path d="M4.25 1.75h7.5M4.25 14.25h7.5M5 1.75v2.1c0 1.2.6 2.3 1.6 3L8 8l1.4-1.15c1-.7 1.6-1.8 1.6-3v-2.1M5 14.25v-2.1c0-1.2.6-2.3 1.6-3L8 8l1.4 1.15c1 .7 1.6 1.8 1.6 3v2.1"/></svg>',
  // Rows with an arrow up and down: where the conversation area's row goes.
  standaloneAt: '<svg class="chip-svg" viewBox="0 0 16 16" aria-hidden="true"><path d="M2.25 4h6M2.25 8h6M2.25 12h6M12.5 2.75v10.5M10.5 4.75l2-2 2 2M10.5 11.25l2 2 2-2"/></svg>',
  langToggle: '<svg class="chip-svg" viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="6.25"/><path d="M1.75 8h12.5M8 1.75c1.9 1.8 2.8 3.9 2.8 6.25S9.9 12.45 8 14.25M8 1.75C6.1 3.55 5.2 5.65 5.2 8s.9 4.45 2.8 6.25"/></svg>',
};

/** The item of the menu an element is in, when it is one with a "?" (HELP_TIPS); else null. */
function helpItem(el) {
  const item = el && el.closest ? el.closest('[data-item]') : null;
  return item && Object.prototype.hasOwnProperty.call(HELP_TIPS, item.dataset.item) ? item.dataset.item : null;
}

/** An item's icon under More; the eye and the speaker show how they are set, as their buttons did. */
function chipIcon(item) {
  if (item.id === 'quietToggle' && item.checked) return CHIP_ICONS.quietHidden;
  if (item.id === 'soundToggle' && !item.checked) return CHIP_ICONS.soundMuted;
  return CHIP_ICONS[item.id] || '';
}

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

/** The same for buttons made again as things go on: the focus stays on the one it was on (the same in one of the data-`keys`). */
function setButtons(el, html, ...keys) {
  const was = el.contains(document.activeElement) ? document.activeElement.dataset : {};
  const key = keys.find((k) => was[k] !== undefined);
  const on = was[key];
  if (!setHtml(el, html)) return false;
  if (key) [...el.querySelectorAll('button')].find((b) => b.dataset[key] === on && !b.disabled)?.focus({ preventScroll: true });
  return true;
}

/** The same for a list of switches: when nothing else changed they are turned where they are, so that they are seen to move. */
function setSwitches(el, html, key) {
  const state = / aria-checked="(true|false)"( disabled)?/g;
  if (typeof el.__html !== 'string' || el.__html.replace(state, '') !== html.replace(state, '')) return setButtons(el, html, key);
  const states = [...html.matchAll(state)];
  for (const [i, b] of [...el.querySelectorAll('[role="switch"]')].entries()) {
    if (b.getAttribute('aria-checked') !== states[i][1]) b.setAttribute('aria-checked', states[i][1]);
    b.disabled = Boolean(states[i][2]);
  }
  el.__html = html;
  return false;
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
    // Five switches, the owner's order of blocks (arrange.js), the interface language the owner
    // picked (null: follow Cindy) and the office style (the open plan until the owner picks one);
    // nothing else is saved (prefsToStore).
    this.prefs = { xmas: true, spring: true, newYear: true, demo: this.mode === 'standalone', hideQuiet: false, order: [], lang: null, style: 'open', styleChosen: false, seen: [], keepStandalone: null, summaries: null, summaryRules: summaryRules(null), summaryExcept: [] };
    this.prefs.muted = false; // sounds on until the owner mutes them
    this.prefs.arranged = false; // the blocks arranged by hand (the order is kept either way)
    this.prefs.photoNames = false; // the group photo without name plates until the owner asks for them
    this.prefs.standaloneAt = null; // the conversation area's row below the projects until the owner picks a place
    // Demo data's own order of blocks: kept in this page only, so made-up projects never go into storage.
    this.demoOrder = { order: [], arranged: false };
    this.demoExcept = []; // the same for what the demo's summaries leave out
    // Arrange mode: picked block, the drag in progress and where it would land.
    this.arrange = { on: false, sel: null, drag: null, drop: null };
    this.tipId = null; // the top-bar switch whose tip is showing
    this.tipTimer = 0;
    this.seatMemory = new Map();
    this.pets = null; // the cat petted today, as stored ({ day, n }; cues.js), with this page's pets added
    this.demoPets = null; // the same for the demo office: page memory only, never stored (a demo time is not a real day)
    this.petsPending = 0; // pets not written to /kv yet
    this.petPress = null; // a press held on the cat: { id, t0 }
    this.petClickSkip = false; // the press that is ending petted the cat already: its click does not again
    this.model = null;
    this.layout = null;
    this.office = null;
    this.snapshot = null;
    this.liveSnapshot = null;
    this.demoStart = Date.now();
    this.selectedId = null;
    this.hoverId = null;
    this.hoverDesk = false; // the pointer is on that one's desk (hitTest's `desk`), not on them: their area lights up (render.js hoverArea)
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
    // Answering a buddy from the side panel: each request's state here (ref → { state: 'busy' |
    // 'done' | 'cancelled' | 'error', decision, code, picks }), and the requests the panel shows.
    this.asks = new Map();
    this.askItems = [];
    // Sounds (sounds.js): the page's player, and its own gate when there is no logic page to ask
    // (the standalone preview).
    this.sounds = new SoundPlayer(typeof window !== 'undefined' ? window : globalThis);
    this.soundGate = new SoundGate();
    // While you were away (away.js): when the owner last looked, everyone's status then, what the
    // page saw finish or fail since (kept a day at most), and the card's state.
    this.presence = new Presence(Date.now());
    this.lastInputAt = Date.now();
    this.seenStatuses = new Map();
    this.awayEvents = [];
    this.awayRows = [];
    this.awayNext = {};
    this.demoAnswered = new Map(); // demo requests answered in this page (demo.js applyDemoAnswers)
    // The search (searchui.js): what was last typed and found, in this page's memory only, made when the
    // panel is first opened and kept for the next time it is.
    this.search = null;
    this.searchOpen = false;
    this.searchSaid = ''; // what screen readers were last told of it since it was opened
    this.searchShown = ''; // the search whose results the list shows (another's start from the top)
    this.summariesAt = 0; // when a choice of summaries was last picked here (real clock)
    this.help = { hover: null, tap: null, focus: null }; // whose "?" tip is up in the menu, and why (_helpBy)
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
    this._savePrefs('lang');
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
    if (this.prefs.demo && !this.fixedSnapshot) this._ingest(this._demoNow(now));
    else if (this.snapshot) this._ingest(this.snapshot);
    this._renderChrome();
    this._renderSearch();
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
    // The cat petted today, in the same /kv object (the preview has only the demo office's count).
    this.pets = this.kvFetch ? stored.pets || null : null;
    // Saved custom looks: in this same /kv object in Cindy (read again when it could not be read
    // here), in this page's own storage without it.
    this.looksLoaded = this._loadLooks(this._looksWhere() === 'kv' && this.prefsRead ? stored : null);
  }

  /**
   * Save the switches named (`keys`: fields of prefsToStore; all of them when none are named). Only
   * those fields are written, merged with what is stored inside the lock the plugin's pages share:
   * the full page and the title-bar view each keep their own copy of the switches, so writing them
   * all would put this page's old value back over one just changed in the other (muted there, sound
   * back on here), or the defaults over everything when this page could not read them.
   */
  async _savePrefs(...keys) {
    const all = prefsToStore(this.prefs);
    const data = keys.length ? Object.fromEntries(keys.map((k) => [k, all[k]])) : all;
    if (this.kvFetch) {
      // The same /kv object also keeps the logic page's "who sent this task" results and the looks.
      try {
        await updateKv(data, { fetchFn: this.kvFetch, locks: this.kvLocks });
      } catch (_) { /* best effort */ }
    } else {
      try {
        let cur = {};
        try {
          cur = JSON.parse(localStorage.getItem('office-buddies-prefs') || '{}') || {};
        } catch (_) { cur = {}; }
        const next = { ...(cur && typeof cur === 'object' && !Array.isArray(cur) ? cur : {}) };
        for (const [k, v] of Object.entries(data)) {
          if (v === undefined) delete next[k];
          else next[k] = v;
        }
        localStorage.setItem('office-buddies-prefs', JSON.stringify(next));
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
      if (this.searchOpen) this._searchPortraits(); // the buddies' outlines are the theme's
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
    if (this.mode === 'app') this._bindHeldEscape(); // before anything else listens for it
    this._bindAway();
    this._bindLook();
    this._bindGallery();
    this._bindPhoto();
    this._bindReport();
    this._bindMenu();
    this._bindSearch();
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
      if (this.searchOpen) this._placeSearch();
    });
    if (window.ResizeObserver) new ResizeObserver(() => this._resize()).observe($('stage'));
    document.addEventListener('visibilitychange', () => {
      this.visible = document.visibilityState !== 'hidden';
      if (this.bridge) this.bridge._hello();
    });
    const c = this.canvas;
    c.addEventListener('mousemove', (ev) => this._onHover(ev));
    c.addEventListener('mouseleave', () => {
      this._pointTo(null);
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
    $('spAsks').addEventListener('click', (ev) => this._onAskClick(ev));
    // The whiteboard's panel lists people: a click goes to them (their card, the office scrolled to them).
    $('spFields').addEventListener('click', (ev) => {
      if (ev.target.closest('[data-stages]')) {
        const e = this.model?.entities.get(this.selectedId);
        const id = e?.open?.taskId || e?.open?.sessionId;
        if (id) this._openSearch({ id, title: e.title || this.t('untitled') });
        return;
      }
      const b = ev.target.closest('[data-pick]');
      if (b && this.model && this.model.entities.get(b.dataset.pick)) this._select(b.dataset.pick, true);
    });
    $('styleNewsOk').addEventListener('click', () => this._closeStyleNews());
    // A click anywhere else closes the note too.
    document.addEventListener('pointerdown', (ev) => {
      if (this.newsOpen && !$('styleNews').contains(ev.target)) this._closeStyleNews();
    }, true);
    $('quietShow').addEventListener('click', () => this._setHideQuiet(false));
    // Browsers may keep sounds quiet until the page is clicked: every click or key wakes the player.
    const unlock = () => this.sounds.unlock();
    document.addEventListener('pointerdown', unlock, true);
    document.addEventListener('keydown', unlock, true);
    $('stats').addEventListener('click', (ev) => {
      const btn = ev.target.closest('[data-stat]');
      if (!btn || !this.model) return;
      const key = btn.getAttribute('data-stat');
      if (key === 'waiting' || key === 'errors') this._cycleAttention(key === 'waiting' ? 'awaiting' : 'error');
      if (key === 'busy') this._cycleStatus('running');
      if (key === 'done') this._cycleStatus('done');
    });
  }

  /** Projects with nothing new for a while hidden, or shown again (under More, and 「显示出来」 under the top bar). */
  _setHideQuiet(on) {
    this.prefs.hideQuiet = on;
    this._savePrefs('hideQuiet');
    if (this.snapshot) this._ingest(this.snapshot);
    this._renderChrome();
  }

  /** Demo data on or off (not in the standalone preview, where it is all there is). */
  _toggleDemo() {
    if (this.mode === 'standalone') return;
    this.prefs.demo = !this.prefs.demo;
    this._savePrefs('demo');
    if (!this.prefs.demo) this._clockBack(); // real data only on the real clock
    else {
      this.demoOrder = { order: [], arranged: false };
      this.demoExcept = [];
    }
    this._dataSwitched(); // after the clock is back: the away card counts from the real now
    // Another set of people, not people arriving: start a fresh office so everyone is already
    // at their desk or in the lounge (as on first open), instead of all walking in at the door.
    this._freshOffice();
    if (this.prefs.demo) this._useDemo();
    else this._useLive();
    this._renderChrome();
  }

  /**
   * Real data swapped for demo data, or back. Demo data is there to show the office to others (a real
   * task's name could stay on the "while you were away" card over the demo, or come up on one queued a
   * moment before the switch), so nothing from the other data may
   * stay on screen or come up later, either way round: the away card, one about to come up and what was
   * noted for the next (_awayAfresh); the words last said to screen readers (the card's rows, a block's
   * name: the person announcer only takes back its own); a group photo or year in review of it (the
   * menu cannot be reached while one is open, the office behind it being inert, but this does not
   * count on that); what was last searched and found in it (_dropSearch). The people, their bubbles,
   * the side panel, the hover card and the cut-name tip go with _freshOffice.
   */
  _dataSwitched() {
    this._awayAfresh();
    const live = $('srLive');
    if (live) live.textContent = '';
    this._closePhoto();
    this._closeReport();
    this._dropSearch();
  }

  /**
   * Demo data only: the office clock set to one of the demo times (democlock.js), or back to the real
   * time for 'now'. The demo starts again from that moment, so its made-up times (how long someone has
   * waited, when a task began) count from it, and everything hung on the date or the hour (decorations,
   * the sky, the board) follows at once.
   */
  _setDemoTime(id) {
    if (!this.prefs.demo) return;
    const target = demoTimeAt(id, realNow(), { spring: SPRING_FESTIVAL, rainyDay, nextLightning });
    this.demoTime = target == null ? 'now' : id;
    setDemoClock(target);
    this._clockJumped();
    this._freshOffice();
    this._useDemo(demoAge(id));
    this._renderChrome();
    this.renderer.invalidate();
    this._paint();
  }

  /** The real clock again (demo data turned off). */
  _clockBack() {
    const moved = this.demoTime && this.demoTime !== 'now';
    this.demoTime = 'now';
    setDemoClock(null);
    if (moved) this._clockJumped();
  }

  /**
   * After the clock jumps (demo time): what remembers "when" by it starts again on the new clock, so
   * a jump reads neither as the owner having been away for days (away.js: the card and the waving)
   * nor as a sound played hours ahead (sounds.js SoundGate), and a card from before the jump goes.
   */
  _clockJumped() {
    this._awayAfresh();
    this.soundGate = new SoundGate();
  }

  /** The open plan or a room for each buddy; from now on the owner's choice is kept. */
  _toggleStyle() {
    this._closeStyleNews();
    this.prefs.style = this.prefs.style === 'open' ? 'rooms' : 'open';
    this.prefs.styleChosen = true;
    this._savePrefs('style');
    // Another floor plan: a fresh office (everyone already at a desk or in the lounge, as on
    // first open), like switching to demo data, instead of the whole cast walking across.
    this._freshOffice();
    if (this.snapshot) this._ingest(this.snapshot);
    this._renderChrome();
  }

  _toggleXmas() {
    this.prefs.xmas = !this.prefs.xmas;
    this._savePrefs('xmas');
    this._renderChrome();
    this.renderer.invalidate();
  }

  /** The Spring Festival decorations on or off; kept with the other switches, like December's. */
  _toggleSpring() {
    this.prefs.spring = !this.prefs.spring;
    this._savePrefs('spring');
    this._renderChrome();
    this._paint();
  }

  /** The New Year decorations (newyear.js) on or off; kept with the other switches too. */
  _toggleNewYear() {
    this.prefs.newYear = !this.prefs.newYear;
    this._savePrefs('newYear');
    this._renderChrome();
    this._paint();
  }

  /**
   * How long the conversation area keeps finished or idle conversations (model.js STANDALONE_KEEP),
   * picked beside the search field: the office follows at once, the choice is saved with the switches, and then the
   * logic page reads it again (the full page tells it on the channel; the title-bar view's write goes
   * through it, which does the same), for how far back it looks and what goes into the snapshot.
   */
  async _setKeep(id) {
    const v = standaloneKeepId(id);
    if (!v) return;
    this.prefs.keepStandalone = v;
    if (this.snapshot) this._ingest(this.snapshot);
    this._renderChrome();
    await this._savePrefs('keepStandalone');
    if (this.mode === 'plugin' && this.bridge) this.bridge.request('prefs', {}, 5000);
  }

  /**
   * Where the conversation area's row goes: below every project area (the default) or above them
   * (model.js STANDALONE_AT_IDS, layout.js opts.standaloneAt), saved with the switches. The project
   * areas all move with it, so the office starts afresh as with the style switch instead of everyone
   * walking across, and a new floor plan is built whatever its signature says; the place it already
   * has, picked again, moves nothing. Only the floor plan reads it: the logic page is not told.
   */
  async _setStandaloneAt(id) {
    const v = standaloneAtId(id);
    if (!v) return;
    const moved = v !== (standaloneAtId(this.prefs.standaloneAt) || STANDALONE_AT_DEFAULT);
    this.prefs.standaloneAt = v;
    if (moved) {
      this._freshOffice();
      if (this.snapshot) this._ingest(this.snapshot);
    }
    this._renderChrome();
    await this._savePrefs('standaloneAt');
  }

  /**
   * What gets a summary (searchui.js SUMMARIES_CHOICES), picked beside the search field: saved like the
   * keep above (with `also` what else changed), and the logic page reads it again and writes what is missing,
   * or with 'off' stops and shows none. The demo's made-up summaries follow the same choice.
   */
  async _setSummaries(id, ...also) {
    if (!SUMMARIES_CHOICES.includes(id)) return;
    this.prefs.summaries = summariesPick(id);
    this.summariesAt = realNow();
    if (this.searchOpen) {
      this.search.names.summaries = [];
      this._renderSearch();
    }
    if (this.prefs.demo && !this.fixedSnapshot) this._ingest(this._demoNow(Date.now()));
    this._renderChrome();
    await this._saveSum('summaries', ...also);
  }

  /**
   * Save some of the summaries' settings and have the logic page read them again (the full page tells it;
   * what the title-bar view saves goes through it anyway). What the search shows of them follows.
   */
  async _saveSum(...keys) {
    await this._savePrefs(...keys);
    if (this.mode === 'plugin' && this.bridge) await this.bridge.request('prefs', {}, 5000);
    if (this.searchOpen) {
      this.search.refreshNames();
      this._renderSearch();
    }
  }

  /** How the summaries stand (searchui.js summariesNow): as the snapshot says, or as just picked here. */
  _summaries() {
    return summariesNow(this.snapshot && this.snapshot.summaries, this.prefs.summaries, realNow() - this.summariesAt < SUMMARIES_FRESH_MS);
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
    // A cut area name's full name stays up until the pointer moves, which it need not have done (the
    // menu works from the keyboard): it named a block of the floor plan that goes.
    this._hideLabelTip();
  }

  /** The demo from its start, or as it is `age` ms in. */
  _useDemo(age = 0) {
    const now = Date.now();
    this.demoStart = now - age;
    this.demoAnswered = new Map();
    this._ingest(this._demoNow(now));
  }

  /**
   * The demo now, with what was answered in this page applied (demo.js applyDemoAnswers): the one
   * answered goes back to work; a request the demo no longer lists is forgotten, so its next round
   * asks again. Its summaries follow the choice in Search.
   */
  _demoNow(now) {
    const { snapshot, listed } = applyDemoAnswers(demoSnapshot(now - this.demoStart, now, this._l()), this.demoAnswered);
    for (const ref of [...this.demoAnswered.keys()]) if (!listed.has(ref)) this.demoAnswered.delete(ref);
    return { ...snapshot, summaries: demoSummaries(this.prefs.summaries || 'off', this.demoExcept) };
  }

  _useLive() {
    if (this.liveSnapshot) this._ingest(this.liveSnapshot);
    else {
      this._ingest({ v: 1, observedAt: Date.now(), companions: { state: 'loading', items: [] }, projects: { state: 'loading', items: [] }, sessions: { state: 'off', items: [] } });
      this._showNotice(this.t('loading'));
    }
  }

  _onLive(snapshot) {
    const changed = snapshot.summaryRevision !== this.liveSnapshot?.summaryRevision ||
      snapshot.summaries?.mode !== this.liveSnapshot?.summaries?.mode || snapshot.summaries?.left !== this.liveSnapshot?.summaries?.left;
    this.liveSnapshot = snapshot;
    if (this.prefs.demo) return;
    this._ingest(snapshot);
    if (changed && this.search) {
      if (snapshot.summaries?.mode === 'off') {
        this.search.names.summaries = [];
        this._renderSearch();
      }
      if (this.searchOpen) this.search.refreshNames();
    }
  }

  _onBridgeState(state) {
    if (state === 'connected' && !this.prefs.demo) this._showNotice(null);
  }

  _xmasOn() {
    return xmasOn(this.prefs.xmas, new Date());
  }

  _springOn() {
    return springOn(this.prefs.spring, new Date());
  }

  /** New Year's Eve and Day, with the switch on (newyear.js). */
  _newYearOn(d = new Date()) {
    return newYearOn(this.prefs.newYear, d);
  }

  /** New data: rebuild the model, re-layout when the team set changed, fire bubbles. */
  _ingest(snapshot) {
    this.snapshot = snapshot;
    const now = Date.now();
    const model = buildModel(snapshot, { now, hideQuiet: this.prefs.hideQuiet, standaloneKeepMs: standaloneKeepMs(this.prefs.keepStandalone) });
    this.model = model;
    this._pruneAsks(model);
    this._updateSummary(now);
    this._resize(true);
    // Rebuild the floor plan only when the teams, the window, the owner's order, the style or the
    // place of the conversation area's row changed. The building reaches at least the bottom of the
    // window: shorter, it is stretched with open floor.
    const v = this.viewport;
    this._keepOrder(model.teams);
    const teamsSig = layoutSignature(model.teams, 0, this._order()) + '|' + this.prefs.style + '|' + (standaloneAtId(this.prefs.standaloneAt) || STANDALONE_AT_DEFAULT);
    const viewKey = `${v.cw}x${this.fillCh}@${v.dpr}`;
    let relaid = false;
    if (!this.layout || teamsSig !== this.teamsSig || viewKey !== this.viewKey) {
      this.teamsSig = teamsSig;
      this.viewKey = viewKey;
      const pick = this._chooseScale();
      const next = buildLayout(model.teams, pick.widthTiles, this.seatMemory, { entities: model.entities, order: this._order(), style: this.prefs.style, standaloneAt: this.prefs.standaloneAt, me: true, bowl: true, minHeight: this._heightTiles(pick.scale) });
      if (!this.layout || next.signature !== this.layout.signature || pick.scale !== this.scale) {
        // Only stretched to another window height: the same office, everyone carries on.
        const stretched = Boolean(this.layout) && pick.scale === this.scale && next.w === this.layout.w && next.baseH === this.layout.baseH && unstretched(next.signature) === unstretched(this.layout.signature);
        this.scale = pick.scale;
        this.widthTiles = pick.widthTiles;
        this.layout = next;
        if (!this.office) {
          this.office = new Office(this.layout, { now, seed: 7 });
          this.office.reduced = this.reducedMotion;
          this.office.routines = true; // lunch at noon, afternoon tea at three (routines.js)
          this.office.santa = () => this._xmasOn() && santaWeek(new Date()); // who brings the tea that day (santaTea)
        }
        else if (stretched) this.office.extendFloor(this.layout);
        else this.office.setLayout(this.layout);
        this.renderer.setLayout(this.layout);
        this.renderer.resize(this.layout, this.scale, this.dpr); // canvas size follows the new floor plan
        relaid = true;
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
    // Whoever is waiting for the owner lines up at the owner's own office (myoffice.js).
    this.office.setQueue(ownerQueue(model, present));
    this.office.sync(present, now, model.teams);
    this._noteChanges(model, now);
    this._renderChrome();
    this._renderPanel();
    this._renderProblems(model);
    this._renderMirror(model, now);
    $('empty').hidden = model.entities.size > 0 || !snapshot || (snapshot.companions && snapshot.companions.state === 'loading');
    $('empty').textContent = this.t('noData');
    if (this.reportOpen) this._reportRefresh();
    if (this.searchOpen) this._renderSearchFoot(); // how far the summaries are
    // A new floor plan resizes the canvas, which blanks it: draw it now, not at the next tick.
    if (relaid || this.blanked) this._paint(now);
  }

  _noteChanges(model, now) {
    const waits = []; // started waiting for the owner with this snapshot (one bubble for them all, below)
    const changed = { wait: 0, done: 0, error: 0 }; // for the one sound of this update (sounds.js)
    for (const e of model.entities.values()) {
      const prev = this.lastStatus.get(e.id);
      const key = e.status + '|' + (e.reply ? e.reply.createdAt : '') + '|' + (e.interactions[0] ? e.interactions[0].ref : '');
      if (this.primed && prev !== undefined && prev !== key) {
        if (e.status === 'done') this._bubble(e, describeEntity(e, { lang: this._l(), now }), 'done', 9000);
        else if (e.status === 'awaiting') waits.push(e);
        else if (e.status === 'error') this._bubble(e, describeEntity(e, { lang: this._l(), now }), 'error', 7000);
        if (e.kind !== 'worker' && !e.quiet) {
          if (e.status === 'awaiting') changed.wait++;
          else if (e.status === 'error') changed.error++;
          else if (e.status === 'done') changed.done++;
          this._noteAwayEvent(e, now);
        }
      }
      this.lastStatus.set(e.id, key);
    }
    this._waitBubble(waits, model, now);
    // Not what the first snapshots bring in (as the little scenes): only what changes once it is open.
    const kind = soundOf(changed);
    if (kind && this.office && !this.office.settling()) this._playSound(kind);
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

  /**
   * Every ~10 s, let one finished character say its last line (one at a time, in turn): someone
   * who finished within DONE_TALK_MS, or whose reply is still unread.
   */
  _rotateDoneBubble(now) {
    if (!this.model || [...this.bubbles.values()].some((b) => !b.sticky)) return;
    const recent = (e) => e.unread || now - (e.lastActivityAt || 0) < DONE_TALK_MS;
    const done = [...this.model.entities.values()].filter((e) => e.status === 'done' && !e.quiet && e.reply && e.reply.firstLine && !this.bubbles.has(e.id) && recent(e));
    if (!done.length) return;
    done.sort((a, b) => (a.id < b.id ? -1 : 1));
    this.doneCursor = ((this.doneCursor ?? -1) + 1) % done.length;
    const e = done[this.doneCursor];
    this._bubble(e, describeEntity(e, { lang: this._l(), now }), 'done', 5000);
  }

  _bubble(e, text, kind, ms) {
    this.bubbles.set(e.id, { text, kind, until: Date.now() + ms });
  }

  /**
   * Who started waiting for the owner says so in a bubble. Several at once, or more while such a
   * bubble is still up, share one over whoever of them has waited longest (first in the line at the
   * owner's door): "3 个人在等你". The count is of everyone in it still waiting; the bubble goes over
   * someone drawn in the office.
   */
  _waitBubble(waits, model, now) {
    if (!waits.length) return;
    const waiting = (id) => model.entities.has(id) && model.entities.get(id).status === 'awaiting';
    const up = [...this.bubbles.entries()].filter(([, b]) => b.kind === 'awaiting' && !b.sticky && b.until > now);
    const ids = new Set(waits.map((e) => e.id));
    for (const [id, b] of up) for (const g of b.group || [id]) if (waiting(g)) ids.add(g);
    if (ids.size === 1) {
      const e = waits[0];
      this._bubble(e, describeEntity(e, { lang: this._l(), now }), 'awaiting', 7000);
      return;
    }
    const since = (e) => (Number.isFinite(e.lastActivityAt) && e.lastActivityAt > 0 ? e.lastActivityAt : Infinity);
    const people = [...ids].map((id) => model.entities.get(id)).sort((a, b) => since(a) - since(b) || (a.id < b.id ? -1 : 1));
    const drawn = people.filter((e) => !this.office || this.office.actors.has(e.id));
    for (const [id] of up) this.bubbles.delete(id);
    if (!drawn.length) return;
    this.bubbles.set(drawn[0].id, { text: this.t('waitingMany', { n: people.length }), kind: 'awaiting', until: now + 7000, group: people.map((e) => e.id) });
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
    const prev = this.viewport;
    this.viewport = v;
    this.dpr = v.dpr;
    const across = !prev || v.cw !== prev.cw || v.dpr !== prev.dpr;
    if (across || !this.fillCh) {
      // A new width (or screen) is laid out at once, at the height of this moment.
      this._stopFillTimer();
      const grew = this.fillCh !== v.ch;
      this.fillCh = v.ch;
      if ((across || grew) && !silent && this.model) this._ingest(this.snapshot);
    } else if (v.ch !== this.fillCh) this._settleHeight();
    else this._stopFillTimer(); // back to the height in use before the timer ran out
    // Resizing the canvas blanks it: draw it again at once (inside _ingest, once that is done).
    if (this.layout && this.renderer.resize(this.layout, this.scale, this.dpr)) {
      if (silent) this.blanked = true;
      else this._paint();
    }
  }

  /**
   * The window's height changed with the width the same (Cindy's sidebar or window made taller or
   * shorter, a notice or a second line of chips above the office): the building follows that
   * height once it has held for FILL_SETTLE_MS, so a bar that comes and goes leaves the floor be.
   */
  _settleHeight() {
    this._stopFillTimer();
    this.fillTimer = setTimeout(() => {
      this.fillTimer = null;
      const ch = this._viewport().ch;
      if (ch === this.fillCh) return;
      this.fillCh = ch;
      if (this.model) this._ingest(this.snapshot);
    }, FILL_SETTLE_MS);
  }

  _stopFillTimer() {
    if (this.fillTimer) clearTimeout(this.fillTimer);
    this.fillTimer = null;
  }

  /**
   * Pixel scale and width in tiles: the tile size is fixed for the screen and only the number of
   * tiles across follows the window, so widening the window re-wraps the plan instead of zooming it
   * (drawing a small office bigger made wider windows look like a zoom, with fewer rooms per row).
   */
  _chooseScale() {
    // One tile size per screen (see pickScale): a wider window only gets more tiles across.
    const { cw, dpr } = this.viewport;
    return pickScale(cw, dpr);
  }

  /**
   * Whole tiles that fit in the window's height at this scale: the building is stretched to at
   * least that (buildLayout's minHeight), never more, so no vertical scrollbar appears for it.
   */
  _heightTiles(scale) {
    const ch = this.fillCh || 0;
    return scale > 0 ? Math.floor(ch / (TILE * scale) + 1e-9) : 0;
  }

  _loop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = setInterval(() => this._frame(), TICK_MS);
  }

  _frame() {
    if (!this.visible || !this.office) return;
    const now = Date.now();
    this.tick++;
    if (this.prefs.demo && !this.fixedSnapshot && this.tick % 8 === 0) this._ingest(this._demoNow(now));
    else if (this.fixedSnapshot && this.tick % 8 === 0) this._ingest({ ...this.fixedSnapshot, observedAt: now });
    if (this.tick % 16 === 0) this._applyTheme(); // fallback: re-check every 2 s
    this._petHold(now);
    this.office.tick(now);
    for (const [id, b] of this.bubbles) if (b.until < now) this.bubbles.delete(id);
    if (this.tick % 80 === 40) this._rotateDoneBubble(now);
    if (this.tick % 80 === 20) {
      // The whiteboard without a new snapshot: past midnight it starts a new day, and waits go on.
      this._updateSummary(now);
      if (this.selectedId === BOARD_ID) this._renderPanel();
    }
    this._updateCountdown(now);
    this._paint(now);
    if (this.hoverId) this._positionHover();
    if (this.tick % 4 === 0) this._updateOffscreen();
  }

  /** Draw the current state (every frame, and right away while dragging in arrange mode). */
  _paint(now = Date.now()) {
    if (!this.office || !this.renderer) return;
    this.blanked = false;
    this.renderer.draw({
      reduced: this.reducedMotion,
      office: this.office,
      model: this.model,
      tick: this.tick,
      now,
      bubbles: this.bubbles,
      hoverId: this.hoverId,
      hoverDesk: this.hoverDesk,
      selectedId: this.selectedId,
      xmas: this._xmasOn(),
      santa: this._xmasOn() && santaWeek(new Date()), // the week before Christmas: Santa brings the tea (routines.js santaTea)
      spring: this._springOn(),
      snow: isWinter(new Date()),
      weather: weatherAt(new Date()), // the season and rain outside the north windows (weather.js)
      ...this._newYearState(now),
      ...this._newcomerState(now),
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
    // Top-bar buttons: the search, and More with every other switch (tips.js). No native `title` on
    // them (Cindy does not always show it, and it would sit on top of the page's own tip): the search
    // has a drawn tip that says what it finds and its keys.
    const find = $('searchToggle');
    setHtml(find, `${CHIP_ICONS.search}<span class="chip-label">${this._esc(t('search'))}</span>`);
    find.setAttribute('aria-label', t('search'));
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
      $('arrangeReset').disabled = !this._order().length;
    }
    // "Hide quiet projects": off by default; when on, say how many projects it hides.
    const hidden = this.prefs.hideQuiet && this.model ? this.model.hiddenTeams : 0;
    const note = $('quietNote');
    note.hidden = !hidden;
    if (hidden) {
      const txt = t('hiddenTeams', { n: hidden });
      if ($('quietNoteText').textContent !== txt) $('quietNoteText').textContent = txt;
      if ($('quietShow').textContent !== t('showQuiet')) $('quietShow').textContent = t('showQuiet');
    }
    // Muted sounds can be seen without opening the menu, as they could when the speaker was in the bar.
    const more = $('moreToggle');
    const muted = this.prefs.muted;
    setHtml(more, `${CHIP_ICONS.more}<span class="chip-label">${this._esc(t('more'))}</span>${muted ? `<span class="chip-muted">${CHIP_ICONS.soundMuted}</span>` : ''}`);
    more.setAttribute('aria-label', muted ? `${t('more')} · ${t('said_muted')}` : t('more'));
    if (this.menuOpen) this._renderMenu();
    this._renderTips(hidden);
    this._fitTopbar();
  }

  /**
   * When the title, the counters and the two buttons do not fit on one line, the buttons' labels go;
   * when that is not enough, the counters get a line of their own under the title and the buttons
   * (which then have room for their labels again), instead of the buttons wrapping alone to the right.
   * Narrow windows (sidebar) always use that layout, icons only, from the stylesheet.
   */
  _fitTopbar() {
    const tb = $('topbar');
    const brand = tb && tb.querySelector('.brand');
    if (!brand) return;
    tb.classList.remove('is-split', 'is-tight');
    // In Cindy's right sidebar the title is not shown; the counters and the buttons share a row there.
    if (window.innerWidth <= 640 || !brand.getClientRects().length) return;
    const wraps = () => $('tools').getBoundingClientRect().top > brand.getBoundingClientRect().top + 8;
    if (!wraps()) return;
    tb.classList.add('is-tight');
    if (wraps()) tb.classList.replace('is-tight', 'is-split');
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
      spring: this.prefs.spring,
      newYear: this.prefs.newYear,
      demo: this.prefs.demo,
      demoTime: this.demoTime || 'now',
      keep: standaloneKeepId(this.prefs.keepStandalone) || STANDALONE_KEEP_DEFAULT,
      standaloneAt: standaloneAtId(this.prefs.standaloneAt) || STANDALONE_AT_DEFAULT,
      open: this.prefs.style === 'open',
      arranging: this.arrange.on,
      muted: this.prefs.muted,
      arranged: Boolean(this._orderState().arranged),
      looks: PRESETS.length + Object.keys(this.lookLibrary || {}).length,
      year: reportYear(new Date()), // the year in review offered today (January: last year's)
      searchKey: searchKeyName(typeof navigator !== 'undefined' ? navigator.platform : ''),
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
      this._savePrefs('seen');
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

  // ── More: every switch but the search ──────────────────────────────────────────────────────
  // Switches that are not used all the time, so they leave the bar to the search. A menu button (Enter,
  // Space or the down arrow opens it on the first item, the up arrow on the last); arrows, Home and
  // End move (the list follows when it is taller than the window), Enter or Space picks, Esc closes
  // (focus back on More), Tab closes and moves on, a click elsewhere closes. The items come in groups
  // (tips.js MORE_GROUPS) with a thin line between two. Each says how its switch is set (on or off,
  // how many, the language); its title holds the switch's tip.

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
      if (!item) return;
      const id = item.dataset.item;
      // The "?" says what its item does (a tap or a click shows it, another hides it); it opens nothing.
      if (ev.target.closest('.menu-help')) {
        const on = this.help.tap !== id;
        this._helpBy('tap', on ? id : null);
        if (!on) this._helpBy('focus', null);
        return;
      }
      this._menuPick(id);
    });
    // Hovering the "?" (a mouse or a pen) and keyboard focus on its item show the tip too.
    menu.addEventListener('pointerover', (ev) => {
      if (ev.pointerType !== 'touch' && ev.target.closest('.menu-help')) this._helpBy('hover', helpItem(ev.target));
    });
    menu.addEventListener('pointerout', (ev) => {
      const h = ev.target.closest('.menu-help');
      if (h && !(ev.relatedTarget && h.contains(ev.relatedTarget))) this._helpBy('hover', null);
    });
    menu.addEventListener('focusin', (ev) => this._helpBy('focus', helpItem(ev.target)));
    menu.addEventListener('focusout', (ev) => {
      if (!helpItem(ev.target) || helpItem(ev.target) === helpItem(ev.relatedTarget)) return;
      this._helpBy('focus', null);
      this._helpBy('tap', null);
    });
    // Scrolled (by hand, or by the focus moving in a short window): the pointer's tip goes, the focused item's follows it.
    menu.addEventListener('scroll', () => {
      this.help.hover = this.help.tap = null;
      this._syncHelp();
    }, { passive: true });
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

  /**
   * Open the menu with focus on its first (or last) item; `list` 'time', 'keep' and 'at' are the
   * lists of choices of demo time, the conversation area's keep and where its row goes, in the same
   * place, with focus on the one set.
   */
  _openMenu(where, list = 'main') {
    if (this.menuOpen) return;
    this._hideTip();
    this._closeStyleNews();
    this.menuOpen = true;
    this.menuList = list;
    $('moreToggle').setAttribute('aria-expanded', 'true');
    this._renderMenu();
    $('moreMenu').hidden = false;
    this._placeMenu();
    const items = this._menuItems();
    const set = items.find((b) => b.getAttribute('role') === 'menuitemradio' && b.getAttribute('aria-checked') === 'true');
    const first = where === 'last' ? items[items.length - 1] : (set || items[0]);
    if (first) first.focus();
  }

  _closeMenu(refocus) {
    if (!this.menuOpen) return;
    this.menuOpen = false;
    this._helpClear();
    $('moreMenu').hidden = true;
    $('moreToggle').setAttribute('aria-expanded', 'false');
    if (refocus) $('moreToggle').focus();
  }

  /**
   * Which switches the menu has here: holiday decor only in December, the Spring Festival's only in
   * its days (util.js isSpringFestival), demo data only in Cindy.
   */
  _menuHas(id) {
    if (id === 'xmasToggle') return isDecember(new Date());
    if (id === 'springToggle') return isSpringFestival(new Date());
    if (id === 'newYearToggle') return isNewYearDays(new Date());
    if (id === 'demoToggle') return this.mode !== 'standalone';
    if (id === 'demoTime') return Boolean(this.prefs.demo);
    return true;
  }

  /**
   * What the menu lists now: the choices of one item, or every item the menu has here, with a line
   * ({ role: 'separator' }) between two groups that have any.
   */
  _menuContent(st) {
    if (this.menuList === 'time' && this.prefs.demo) return demoTimeItems(DEMO_TIMES, this.demoTime, this.t);
    if (this.menuList === 'keep') return keepItems(this.prefs.keepStandalone, this.t);
    if (this.menuList === 'at') return standaloneAtItems(this.prefs.standaloneAt, this.t);
    const groups = MORE_GROUPS.map((ids) => ids.filter((id) => this._menuHas(id)).map((id) => menuItem(id, st, this.t)).filter(Boolean)).filter((g) => g.length);
    return groups.flatMap((g, i) => (i ? [{ role: 'separator' }, ...g] : g));
  }

  /** The items, each with how its switch is set; made again only when that changes (focus stays). */
  _renderMenu() {
    const menu = $('moreMenu');
    const st = this._tipState();
    const items = this._menuContent(st);
    for (const it of items) if (it.help) this._fillHelpTip(it.id, st);
    const sig = JSON.stringify(items);
    if (menu.__sig === sig) return this._syncHelp();
    const had = document.activeElement && menu.contains(document.activeElement) ? document.activeElement.dataset.item : null;
    menu.__sig = sig;
    menu.textContent = '';
    for (const it of items) {
      if (it.role === 'separator') {
        const line = document.createElement('div');
        line.className = 'menu-sep';
        line.setAttribute('role', 'separator');
        menu.append(line);
        continue;
      }
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'menu-item' + (it.id === 'langToggle' ? ' is-lang' : '');
      b.setAttribute('role', it.role);
      if (it.role === 'menuitemcheckbox' || it.role === 'menuitemradio') b.setAttribute('aria-checked', String(it.checked));
      b.tabIndex = -1;
      b.dataset.item = it.id;
      if (it.title) b.title = it.title;
      // An item with a "?" is described by that tip (screen readers too).
      if (it.help) b.setAttribute('aria-describedby', HELP_TIPS[it.id]);
      // A switch or a choice says with aria-checked what "on", "off" and "current" show; anything else
      // (how many projects are hidden, how many looks, the language) is part of the item's name.
      const said = (it.role === 'menuitemcheckbox' || it.role === 'menuitemradio') && ['menu_on', 'menu_off', 'menu_current'].some((k) => this.t(k) === it.state);
      const state = it.state ? `<span class="menu-state"${said ? ' aria-hidden="true"' : ''}>${this._esc(it.state)}</span>` : '';
      const help = it.help ? '<span class="menu-help" aria-hidden="true">?</span>' : '';
      b.innerHTML = `${chipIcon(it)}<span class="menu-label">${this._esc(it.label)}</span>${state}${help}`;
      menu.append(b);
    }
    const back = had && this._menuItems().find((b) => b.dataset.item === had);
    if (back) back.focus();
    this._syncHelp();
  }

  /**
   * The tip of an item's "?" (role tooltip, above the menu), made on first use: what the setting does and
   * whom it is for, in two short lines; how it is set is on the item.
   */
  _fillHelpTip(id, st = this._tipState()) {
    let el = $(HELP_TIPS[id]);
    if (!el) {
      el = document.createElement('div');
      el.className = 'tip tip-help';
      el.id = HELP_TIPS[id];
      el.setAttribute('role', 'tooltip');
      el.hidden = true;
      $('app').appendChild(el);
    }
    const tip = chipTip(id, st, this.t);
    setHtml(el, this._tipHtml({ title: tip.title, body: tip.body })); // only when it changed
    return el;
  }

  /** Whose "?" tip is up and why: 'hover' (over the "?"), 'tap' (the "?" pressed), 'focus' (its item focused); null: not for that. */
  _helpBy(why, id) {
    this.help[why] = id;
    this._syncHelp();
  }

  _helpClear() {
    this.help = { hover: null, tap: null, focus: null };
    this._syncHelp();
  }

  /** Show that tip under its "?" (above when there is no room, kept inside the window), and only that one. */
  _syncHelp() {
    const menu = $('moreMenu');
    const id = this.menuOpen ? this.help.hover || this.help.tap || this.help.focus : null;
    const anchor = id ? menu.querySelector(`[data-item="${id}"] .menu-help`) : null;
    const a = anchor && anchor.getBoundingClientRect();
    const box = menu.getBoundingClientRect();
    // Not for a "?" scrolled out of the menu.
    const shown = a && (!box.height || (a.top >= box.top && a.bottom <= box.bottom)) ? id : null;
    for (const [other, tipId] of Object.entries(HELP_TIPS)) if (other !== shown && $(tipId)) $(tipId).hidden = true;
    if (!shown) return;
    const el = this._fillHelpTip(shown);
    el.hidden = false;
    const view = { w: document.documentElement.clientWidth || window.innerWidth, h: window.innerHeight };
    const place = placeTip({ anchor: { x: a.left, y: a.top, w: a.width, h: a.height }, tip: { w: el.offsetWidth, h: el.offsetHeight }, view });
    el.dataset.side = place.side;
    el.style.setProperty('--tip-arrow', place.arrow + 'px');
    el.style.left = place.x + 'px';
    el.style.top = place.y + 'px';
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
    // A long list (demo time's moments) scrolls instead of running off the bottom of the window.
    menu.style.maxHeight = Math.max(120, Math.round((window.innerHeight || 600) - a.bottom - 14)) + 'px';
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

  /**
   * An item picked: the menu closes (focus back on More) and its switch switches. Demo time, the
   * conversation area's keep and where its row goes open their list of choices in the same place; a
   * choice there sets it.
   */
  _menuPick(id) {
    const list = { demoTime: 'time', keepStandalone: 'keep', standaloneAt: 'at' }[id];
    if (list) {
      this._closeMenu(false);
      this._openMenu('first', list);
      return;
    }
    this._closeMenu(true);
    if (id.startsWith('time:')) this._setDemoTime(id.slice(5));
    else if (id.startsWith('keep:')) this._setKeep(id.slice(5));
    else if (id.startsWith('at:')) this._setStandaloneAt(id.slice(3));
    else if (id === 'libraryToggle') this._openGallery();
    else if (id === 'quietToggle') this._setHideQuiet(!this.prefs.hideQuiet);
    else if (id === 'soundToggle') this._toggleSound();
    else if (id === 'arrangeToggle') this._setArrange(!this.arrange.on);
    else if (id === 'photoShot') this._openPhoto();
    else if (id === 'yearReport') this._openReport();
    else if (id === 'styleToggle') this._toggleStyle();
    else if (id === 'xmasToggle') this._toggleXmas();
    else if (id === 'springToggle') this._toggleSpring();
    else if (id === 'newYearToggle') this._toggleNewYear();
    else if (id === 'demoToggle') this._toggleDemo();
    else if (id === 'langToggle') this._setLang(this.lang === 'en' ? 'zh-CN' : 'en');
  }

  // ── Search (top bar, `/`; searchui.js) ─────────────────────────────────────────────────────
  // A window like the look library's, near the top of the page (in the sidebar as wide as it, under the top
  // bar). Focus stays in its box, which points at the selected row (aria-activedescendant): the arrows, Home
  // and End move it, Enter or a click opens it, Esc (⌘K), the close button or a click beside the window
  // closes. The logic page answers (searchui.js SearchBox asks it), the demo by itself (demo.js demoSearch).
  // A row opens in Cindy (openRow): a message at the message itself from the title-bar view, where the window
  // stays open for the next one; from the full page the conversation, which takes the office's place, so the
  // window closes. What was typed and found is there when it is opened again, kept in this page's memory
  // only.

  _bindSearch() {
    const layer = $('searchLayer');
    const box = $('searchInput');
    const list = $('searchList');
    $('searchToggle').addEventListener('click', () => this._openSearch());
    $('searchClose').addEventListener('click', () => this._closeSearch());
    // What is typed; a word being put together with a Chinese input method counts once it is done.
    box.addEventListener('input', (ev) => {
      if (!ev.isComposing && this.search) this.search.type(box.value);
    });
    box.addEventListener('compositionend', () => {
      if (this.search) this.search.type(box.value);
    });
    const rowOf = (ev) => ev.target.closest('[data-key]');
    list.addEventListener('mousedown', (ev) => {
      if (rowOf(ev)) ev.preventDefault(); // the box keeps the focus
    });
    list.addEventListener('pointermove', (ev) => {
      const row = rowOf(ev);
      if (!row || !this.search || this.search.sel === row.dataset.key) return;
      list.classList.remove('is-keyboard');
      this.search.select(row.dataset.key);
      this._markSearch();
    });
    list.addEventListener('click', (ev) => {
      const row = rowOf(ev);
      if (row) this._searchPick(row.dataset.key);
    });
    $('searchClear').addEventListener('click', () => {
      box.value = '';
      this.search.type('');
      box.focus();
    });
    const change = (timeline, range) => {
      this._searchSettings(false);
      if (!timeline) this.searchScope = null;
      this.search.filter(timeline, range);
      $('searchBody').scrollTop = 0;
      if (!this.reducedMotion) list.animate?.([{ opacity: 0, transform: 'translateY(4px)' }, { opacity: 1, transform: 'none' }], { duration: 230, easing: 'ease-out' });
      box.focus();
    };
    $('searchScope').addEventListener('click', () => {
      this.searchScope = null;
      change(true);
    });
    $('searchByProject').addEventListener('click', () => change(false));
    $('searchByTime').addEventListener('click', () => change(true));
    $('searchFold').addEventListener('click', () => {
      box.focus();
      this._foldSearch(null);
    });
    $('searchRange').addEventListener('click', () => this._searchSettings(false, $('searchDates').hidden));
    $('searchDates').addEventListener('click', (ev) => {
      const choice = ev.target.closest('[data-days]');
      if (choice) change(this.search.timeline, Number(choice.dataset.days));
    });
    $('searchBody').addEventListener('pointerdown', () => {
      this._searchSettings(false);
      box.focus({ preventScroll: true });
    });
    $('searchSummaries').addEventListener('click', () => this._searchSettings($('searchSettings').hidden));
    $('searchModes').addEventListener('click', (ev) => {
      const choice = ev.target.closest('[data-mode]');
      if (choice && choice.dataset.mode !== this._summaries().mode) this._moveSum(() => { this._setSummaries(choice.dataset.mode); });
    });
    this._bindSum();
    box.addEventListener('focus', () => this._searchSettings(false));
    // Try again, look further or resume summaries.
    $('searchDialog').addEventListener('click', (ev) => {
      const act = ev.target.closest('[data-act]');
      if (!act || !this.search) return;
      const what = act.dataset.act;
      const choices = $('searchSettings');
      const open = !choices.hidden;
      const foot = choices.classList.contains('is-foot');
      box.focus(); // the button may be gone with its line; and this closes the choices
      if (what === 'enable') this._searchSettings(true);
      else if (what === 'summaries') this._searchSettings(!open, false, true);
      else if (what === 'resume') {
        if (choices.contains(act)) this._searchSettings(true, false, foot); // what comes of it is said there
        if (this.bridge) this.bridge.request('retry', {}, 30000);
      } else if (['retry', 'again', 'more', 'moreNames'].includes(what)) this.search[what]();
    });
    // A click beside the window closes it (one that began in it, selecting what was typed, does not).
    let beside = false;
    layer.addEventListener('pointerdown', (ev) => { beside = ev.target === layer; });
    layer.addEventListener('click', (ev) => {
      if (beside && ev.target === layer) this._closeSearch();
    });
    window.addEventListener('keydown', (ev) => {
      if (ev.key === 'Escape' && (ev.repeat || ev.isComposing || ev.keyCode === 229)) return; // once a press, and not the input method's
      this._searchKeydown(ev);
    }, true);
    document.addEventListener('focusin', (ev) => {
      if (this.searchOpen && !layer.contains(ev.target)) box.focus();
    });
  }

  /**
   * Cindy keeps Escape for itself where this page is in its window (it leaves full screen with it): a short press
   * never gets here, neither its keydown nor its keyup. Held, the key repeats, and that does get here: the first
   * repeat then stands for the press, for whatever in the office listens for it. The search also closes with the
   * keys that open it (_searchKeydown).
   */
  _bindHeldEscape() {
    let seen = false; // this press
    window.addEventListener('keyup', (ev) => {
      if (ev.key === 'Escape') seen = false;
    }, true);
    window.addEventListener('blur', () => { seen = false; });
    window.addEventListener('keydown', (ev) => {
      if (ev.key !== 'Escape' || seen) return;
      seen = true;
      if (!ev.repeat || ev.isComposing || ev.keyCode === 229) return;
      ev.preventDefault();
      ev.stopImmediatePropagation();
      ev.target.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true, cancelable: true }));
    }, true);
  }

  /** The key that closes the search, as it is called: Escape, or where that never gets here the one that opens it. */
  _searchCloseKey() {
    return this.mode === 'app' ? searchKeyName(navigator.platform) : 'Esc';
  }

  _searchEscape(ev) {
    ev.preventDefault();
    ev.stopPropagation();
    if ($('searchSettings').hidden && $('searchDates').hidden) this._closeSearch();
    else if (this.sumPage) this._openSum(null); // back to the choices first
    else {
      this._searchSettings(false);
      $('searchInput').focus();
    }
  }

  /** The keys that open the search from anywhere in the office, and those of the open window (Tab goes round inside it). */
  _searchKeydown(ev) {
    const box = $('searchInput');
    if (opensSearch(ev)) {
      if (this.searchOpen && ev.key !== '/' && ev.key !== '／') return this._searchEscape(ev); // the same keys again: back, and out
      if (!this.searchOpen && !this._openSearch()) return; // another window is open: the key is its own
      ev.preventDefault();
      ev.stopPropagation();
      box.focus();
      box.select();
      return;
    }
    if (!this.searchOpen) return;
    if (ev.key === 'Escape') return this._searchEscape(ev);
    if (ev.key === 'Tab') {
      this._lookTrap(ev, $('searchDialog'));
      return;
    }
    const what = searchKey(ev);
    if (!what || ev.target !== box) return;
    ev.preventDefault();
    ev.stopPropagation();
    if (what === 'open') this._searchPick(this.search.enter());
    else {
      $('searchList').classList.add('is-keyboard');
      this.search.move(what);
      this._markSearch(true);
    }
  }

  /** Open the search, with what was searched last still in it (and looked for again); false when another window is open. */
  _openSearch(scope = null) {
    if (this.searchOpen || this.lookOpen || this.galleryOpen || this.photoOpen || this.reportOpen) return false;
    this._hideTip();
    this._hideLabelTip();
    this._closeStyleNews();
    this._closeMenu(false);
    this._setHover(null);
    this.searchReturn = document.activeElement;
    if (scope || this.searchScope) {
      this.search?.stop();
      this.search = null;
      $('searchInput').value = '';
    }
    this.searchScope = scope;
    this.searchOpen = true;
    this.searchSaid = '';
    if (!this.search) this.search = new SearchBox({ ask: (...asked) => this._searchAsk(...asked), changed: (came) => (came ? this._glideRows(() => this._renderSearch()) : this._renderSearch()), pick: (key) => this._searchPick(key) });
    if (scope) {
      this.search.timeline = true;
      this.search.range = 0;
    }
    $('searchLayer').hidden = false;
    $('app').inert = true;
    this._placeSearch();
    $('searchBody').scrollTop = 0;
    $('searchList').classList.remove('is-keyboard');
    this.search.again();
    const box = $('searchInput');
    box.focus();
    box.select();
    return true;
  }

  /**
   * Close it; focus goes back to where it was. Not when the page no longer has the focus: a conversation
   * just opened from here has it now, in Cindy, and what is typed next belongs there.
   */
  _closeSearch() {
    if (!this.searchOpen) return;
    this.searchOpen = false;
    this.search.stop();
    this._searchSettings(false);
    $('searchLayer').hidden = true;
    $('app').inert = false;
    $('searchLive').textContent = '';
    const back = [this.searchReturn, $('searchToggle'), this.canvas].find((el) => el && el.isConnected && !el.disabled && el !== document.body && el.getClientRects().length);
    this.searchReturn = null;
    if (back && document.hasFocus()) back.focus({ preventScroll: true });
  }

  /** Forget what was searched and found (real data swapped for demo data, or back): nothing of it may come up again. */
  _dropSearch() {
    this._closeSearch();
    this.search = null;
    this.searchScope = null;
    this.exceptList = null;
    setHtml($('searchPage'), '');
    $('searchScope').textContent = '';
    $('searchStats').textContent = '';
    $('searchInput').value = '';
    for (const id of ['searchList', 'searchLines', 'searchFoot', 'searchBlank']) setHtml($(id), '');
    $('searchLive').textContent = '';
  }

  /** Keep the hint short enough to leave the summary control in sight. */
  _placeSearch() {
    $('searchInput').setAttribute('placeholder', this.t(window.innerWidth < 390 ? 'search_compact' : this.search?.timeline ? 'search_timeHint' : 'search_box'));
  }

  /** One question of the search to the logic page; the demo, or the preview without Cindy, answers from its own made-up data. */
  async _searchAsk(scope, q, cursor, refused, { days = 0, timeline = false, chats = [], chat = '' } = {}) {
    const stageSession = timeline ? this.searchScope?.id : null;
    if (this.prefs.demo || !this.bridge) return demoSearch(q, scope, this._l(), { age: Date.now() - this.demoStart, cursor, days, timeline, stageSession, chat, summaries: this._summaries().mode, except: this.demoExcept });
    // Refused before: the logic page asks Cindy again only once it hears that the owner wants to try.
    if (refused) await this.bridge.request('retry', {}, 30000);
    const payload = { q, scope };
    if (cursor) payload.cursor = cursor;
    if (!q || days) payload.days = days;
    if (timeline) payload.timeline = true;
    if (stageSession) payload.stageSession = stageSession;
    if (chats.length) payload.chats = chats;
    if (chat) payload.chat = chat;
    const answer = await this.bridge.request('search', payload, SEARCH_WAIT_MS[scope]);
    if (scope === 'names' && answer?.ok && this._summaries().mode === 'off') return { ...answer, summaries: [] };
    return answer;
  }

  /** The window as the search stands now; what it found is made again only when it changed. */
  _renderSearch() {
    const S = this.search;
    if (!S || !this.searchOpen) return;
    const t = this.t;
    const lang = this._l();
    const text = (id, s) => {
      if ($(id).textContent !== s) $(id).textContent = s;
    };
    text('searchTitle', t('search'));
    $('searchClose').setAttribute('aria-label', t('a11y_close'));
    $('searchClose').title = t(this.mode === 'app' ? 'search_closeHeld' : 'search_closeBy', { key: this._searchCloseKey() });
    const box = $('searchInput');
    box.setAttribute('aria-label', t('search_box'));
    this._placeSearch();
    $('searchClear').hidden = !box.value;
    $('searchClear').setAttribute('aria-label', t('search_clear'));
    $('searchScope').hidden = !this.searchScope;
    text('searchScope', this.searchScope?.title || '');
    $('searchScope').title = t('search_removeScope');
    text('searchProjectLabel', t('search_by_project'));
    text('searchTimeLabel', t('search_by_time'));
    $('searchTabs').classList.toggle('is-time', S.timeline);
    $('searchByProject').setAttribute('aria-pressed', String(!S.timeline));
    $('searchByTime').setAttribute('aria-pressed', String(S.timeline));
    const period = (days) => days === 0 ? t('search_all') : days === 1 ? t('search_today') : t('search_days', { n: days });
    text('searchRangeLabel', period(S.days()));
    setHtml($('searchDates'), [1, 3, 7, 30, 0].map((days) =>
      `<button type="button" data-days="${days}" aria-pressed="${S.days() === days}">${this._esc(period(days))}</button>`).join(''));
    const view = searchView(S, { t, lang, page: this.mode === 'plugin' && !this.prefs.demo, summaries: this._summaries(), closeKey: this._searchCloseKey() });
    const fold = $('searchFold');
    fold.hidden = S.timeline || !view.groups.length;
    const open = view.groups.some((g) => g.rows[0]?.expanded);
    fold.classList.toggle('is-closed', !open);
    fold.title = t(open ? 'search_collapse' : 'search_unfold');
    fold.setAttribute('aria-label', fold.title);
    const groups = view.groups.filter((g) => g.kind !== 'buddies');
    const n = groups.reduce((total, g) => total + g.total, 0);
    const buddies = S.names.buddies.length;
    text('searchStats', n ? t(S.timeline ? 'search_stageTotal' : 'search_totals', { n, groups: groups.length }) :
      buddies ? t(buddies === 1 ? 'search_n_buddies_one' : 'search_n_buddies', { n: buddies }) : '');
    setHtml($('searchBlank'), searchBlankHtml(view.blank));
    $('searchBlank').hidden = !view.blank;
    const list = $('searchList');
    list.setAttribute('aria-label', t('search_list'));
    const portrait = (id) => Boolean(this.model && this.model.entities.has(`companion:${id}`));
    if (setHtml(list, searchListHtml(view, { t, lang, now: Date.now(), portrait }))) this._searchPortraits();
    list.hidden = !view.groups.length;
    setHtml($('searchLines'), searchLinesHtml(view.lines));
    $('searchLines').hidden = !view.lines.length;
    this._renderSearchFoot(view);
    // Another search's results: from the top.
    if (this.searchShown !== S.names.q) $('searchBody').scrollTop = 0;
    this.searchShown = S.names.q;
    this._markSearch(this.searchOnMore && S.sel !== MORE_ROW);
    this.searchOnMore = S.sel === MORE_ROW;
    // For screen readers, once everything is in (and again only when it says something else).
    const said = searchSaid(S, view, { t, lang });
    if (said && said !== this.searchSaid) $('searchLive').textContent = said;
    if (said || !S.q) this.searchSaid = said;
  }

  /** Animate only the changed rows. The search field keeps focus and selection through layout. */
  _foldSearch(row) {
    const list = $('searchList');
    const rows = () => [...list.querySelectorAll('[data-key]')];
    const motion = this._glideRows(() => {
      if (row) this.search.toggle(row);
      else this.search.toggleAll();
      this._markSearch(true);
    });
    if (row && !row.expanded) {
      const body = $('searchBody');
      const current = rows().find((el) => el.dataset.key === row.key);
      if (current && body.scrollBy) {
        const bounds = body.getBoundingClientRect();
        const rect = current.getBoundingClientRect();
        const dy = Math.min(rect.top - bounds.top - 6, rect.bottom + 165 - bounds.bottom);
        if (dy > 0) body.scrollBy({ top: dy, behavior: motion ? 'smooth' : 'instant' });
      }
    }
    if (!motion || !row) return;
    const arrow = rows().find((x) => x.dataset.key === row.key)?.querySelector(row.kind === 'group' ? '.chip-svg:last-child' : '.search-ico svg');
    arrow?.animate([{ transform: row.expanded ? 'rotate(90deg)' : 'rotate(0)' }, { transform: row.expanded ? 'rotate(0)' : 'rotate(90deg)' }], ROWS_MOVE);
  }

  /** Change the rows, and let those that are still there glide to their new places and the new ones appear; returns whether they do. */
  _glideRows(change) {
    const list = $('searchList');
    const motion = !this.reducedMotion && typeof list.animate === 'function';
    const rows = () => [...list.querySelectorAll('[data-key]')];
    const before = motion && new Map(rows().map((el) => [el.dataset.key, el.getBoundingClientRect().top]));
    change();
    for (const el of motion ? rows() : []) {
      const y = before.get(el.dataset.key);
      const dy = y - el.getBoundingClientRect().top;
      if (y === undefined) el.animate([{ opacity: 0, transform: 'translateY(-5px)' }, { opacity: 1, transform: 'none' }], ROWS_MOVE);
      else if (dy) el.animate([{ transform: `translateY(${dy}px)` }, { transform: 'none' }], ROWS_MOVE);
    }
    return motion;
  }

  /** Open or close the two lists: the summaries' choices (`foot`: opened from the foot, so they stand there) and the dates. */
  _searchSettings(open, dates = false, foot = false) {
    if ($('searchSettings').hidden === open) {
      this._showSum(null); // always from the choices; rules not saved yet are kept (rulesDraft)
      if (open) this._readSum();
      // What can be left out is read ahead, so that its page opens at the size it has.
      if (!open) this.exceptTurn = null;
      else if (this._summaries().mode !== 'off') this._readExcept();
    }
    $('searchSettings').hidden = !open;
    $('searchSettings').classList.toggle('is-foot', foot);
    $('searchDates').hidden = !dates;
    $('searchSummaries').setAttribute('aria-expanded', String(open));
    const far = $('searchFoot').querySelector('[data-act="summaries"]');
    if (far) far.setAttribute('aria-expanded', String(open));
    $('searchSettings').style.bottom = foot && far ? far.closest('.search-footer').offsetHeight + 5 + 'px' : '';
    $('searchRange').setAttribute('aria-expanded', String(dates));
    if (open || dates) $(open ? 'searchModes' : 'searchDates').querySelector('[aria-pressed="true"]')?.focus();
  }

  /**
   * The current choice is visible with the query. Its list: how far the summaries are, the choices, and
   * what they cost and where they are kept; off, that comes first.
   */
  _renderSearchSetting() {
    const t = this.t;
    const sum = this._summaries();
    const { mode } = sum;
    const toggle = $('searchSummaries');
    const value = mode === 'off' ? t('menu_off') : t('summariesShort_' + mode);
    toggle.classList.toggle('is-on', mode !== 'off');
    setHtml(toggle, '<svg class="chip-svg" viewBox="0 0 16 16" aria-hidden="true"><path d="M6.5 3q0 5 5 5-5 0-5 5 0-5-5-5 5 0 5-5zM12 1v4m-2-2h4m-2 8v3m-1.5-1.5h3"/></svg>' + this._esc(t('search_ai')) + ' <span>' + this._esc(value) + '</span>');
    toggle.setAttribute('aria-label', t('search_ai') + ' ' + value);
    const far = summariesHtml(sum, { t, lang: this._l() });
    setButtons($('searchProgress'), far, 'act');
    $('searchProgress').hidden = !far;
    $('searchSettings').classList.toggle('is-on', mode !== 'off');
    $('searchPrivacy').textContent = t('summaries_note');
    const modes = $('searchModes');
    modes.setAttribute('aria-label', t('search_ai'));
    setHtml(modes, SUMMARIES_CHOICES.map((m) =>
      `<button type="button" data-mode="${m}" aria-label="${this._esc(t('summaries_' + m))}">${this._esc(t('summariesShort_' + m))}</button>`).join(''));
    for (const [i, b] of modes.querySelectorAll('[data-mode]').entries()) {
      b.setAttribute('aria-pressed', String(b.dataset.mode === mode));
      modes.classList.toggle('at-' + i, b.dataset.mode === mode);
    }
    const rules = this._rules();
    const rows = settingRowsHtml({ off: mode === 'off', rules: this.prefs.summaryRules.text, draft: rules.changed || rules.again, except: this._except(), model: sum.model, kept: sum.kept }, { t });
    $('searchRows').hidden = !rows;
    setButtons($('searchRows'), rows, 'page');
    this._renderSum();
  }

  // ── What the owner sets about the summaries ───────────────────────────────────────────────
  // Three rows under the choices open a page each in the same list: the rules (a draft until saved), what
  // is left out (each switch counts at once) and the model, which is picked on Cindy's plugin page. The
  // logic page reads the first two from /kv; the demo's own list of what is left out is never stored. A
  // fourth, also while they are off, is for the summaries there are: how long they stay, and deleting them.

  _bindSum() {
    const el = $('searchSettings');
    el.addEventListener('click', (ev) => {
      const b = ev.target.closest('button');
      if (!b || b.disabled) return;
      const { page, rules, except, list, model, kept } = b.dataset;
      if (page) this._openSum(page === 'main' ? null : page);
      else if (rules) this._rulesAct(rules);
      else if (except) this._leaveOut(except);
      else if (list) this._exceptAct(list);
      else if (model) this._openPlugins();
      else if (kept) this._keptAct(kept);
    });
    el.addEventListener('input', (ev) => {
      if (ev.target.id === 'rulesText') this._rulesTyped();
    });
    el.addEventListener('change', (ev) => {
      if (ev.target.id === 'rulesAgain') this._rulesTyped($('rulesAgain').checked);
    });
  }

  /** The rules and what is left out as they are stored now: another page of the office may have changed them. */
  async _readSum() {
    if (!this.kvFetch) return;
    const turn = this.sumTurn;
    let kv;
    try {
      kv = await readKv(this.kvFetch);
    } catch (_) {
      return;
    }
    if (turn !== this.sumTurn) return; // changed here meanwhile
    this.prefs.summaryRules = summaryRules(kv.summaryRules);
    this.prefs.summaryExcept = summaryExcept(kv.summaryExcept);
    if (this.searchOpen) this._renderSearchSetting();
  }

  /** Show a page in the list ('rules', 'except', 'model' or 'kept'), or the choices (null). */
  _showSum(page) {
    this.sumMove?.();
    this.sumPage = page;
    this.keptSure = false;
    $('searchSettings').classList.toggle('is-page', Boolean(page));
    $('sumMain').hidden = Boolean(page);
    $('searchPage').hidden = !page;
  }

  /** The same from a click or Escape: with its content, and the focus on the way back or on the row it was opened from. */
  _openSum(page) {
    const from = this.sumPage;
    this._moveSum(() => {
      this._showSum(page);
      this.rulesFrom = null;
      if (page === 'except') {
        this.exceptShown = EXCEPT_SHOWN;
        if (!this.exceptTurn) this._readExcept();
      }
      this._renderSearchSetting();
      const scroll = $('searchPage').querySelector('.sum-scroll');
      if (page && scroll) scroll.scrollTop = 0;
      const on = page ? $('searchPage').querySelector('.sum-back') :
        $('searchRows').querySelector(`[data-page="${from}"]`) || $('searchModes').querySelector('[aria-pressed="true"]');
      on?.focus({ preventScroll: true });
    }, true);
  }

  /**
   * Change what the list shows as one movement: the page slides in over the choices, or off them again, while the
   * list grows or shrinks from the size it has, all of it at the same pace. `turn`: from the choices to a page or
   * back; else it is the same one with more or less in it. Changed again on the way, it goes on from where it is.
   */
  _moveSum(change, turn = false) {
    const el = $('searchSettings');
    if (this.reducedMotion || el.hidden || typeof el.animate !== 'function') {
      change();
      return;
    }
    const main = $('sumMain');
    const page = $('searchPage');
    const shown = () => (main.hidden ? page : main);
    const size = () => ({ width: el.offsetWidth + 'px', height: el.offsetHeight + 'px' });
    // The list keeps one corner: it opens down from the box, or up from the foot.
    const foot = el.classList.contains('is-foot');
    const place = () => {
      const v = shown();
      const top = v.offsetTop - el.scrollTop;
      return { v, at: { width: v.offsetWidth, height: v.offsetHeight, right: el.clientWidth - v.offsetLeft - v.offsetWidth, ...(foot ? { bottom: el.clientHeight - top - v.offsetHeight } : { top }) } };
    };
    // The parts of the choices, each with how far it is from that corner as it is seen now.
    const parts = () => new Map(turn || main.hidden ? [] : [...main.children].filter((b) => !b.hidden).map((b) => [b, b.getBoundingClientRect().top - el.getBoundingClientRect()[foot ? 'bottom' : 'top']]));
    const half = this.sumMove ? new Map([main, page].map((v) => [v, { transform: getComputedStyle(v).transform }])) : null;
    const from = size();
    const stood = parts();
    let old = null;
    if (half && !turn) {
      const was = shown().textContent;
      change();
      if (shown().textContent === was) return; // nothing new after all: it goes on as it was
      this.sumMove();
    } else {
      this.sumMove?.();
      old = place();
      change();
    }
    const now = place();
    const to = size();
    if (!turn && !half && to.width === from.width && to.height === from.height) return;

    const stands = parts();
    el.classList.add('is-moving');
    for (const { v, at } of turn ? [old, now] : [now]) for (const [k, n] of Object.entries(at)) v.style[k] = n + 'px';
    const how = half ? { ...SUM_MOVE, easing: 'cubic-bezier(.15,.6,.2,1)' } : SUM_MOVE; // moving already: not from a standstill
    const here = { transform: 'none' };
    const moves = [el.animate([from, to], how)];
    if (turn) {
      old.v.classList.add('is-leaving');
      old.v.inert = true;
      const off = new Map([[main, { transform: 'translateX(-30%)' }], [page, { transform: 'translateX(100%)' }]]);
      moves.push(old.v.animate([half?.get(old.v) || here, off.get(old.v)], how), now.v.animate([half?.get(now.v) || off.get(now.v), here], how));
    } else if (half) moves.push(now.v.animate([half.get(now.v), here], how));
    // A part goes to its new place; one that is new, or would cross the choice of days, appears there.
    const modes = $('searchModes');
    for (const [b, y] of stands) {
      const was = stood.get(b);
      if (was === undefined || (was < stood.get(modes)) !== (y < stands.get(modes))) moves.push(b.animate([{ opacity: 0 }, { opacity: 1 }], how));
      else if (was !== y) moves.push(b.animate([{ transform: `translateY(${was - y}px)` }, here], how));
    }
    const done = () => {
      if (this.sumMove !== done) return;
      this.sumMove = null;
      for (const m of moves) m.cancel();
      for (const v of [main, page]) {
        for (const k of ['width', 'height', 'right', 'top', 'bottom']) v.style[k] = '';
        v.classList.remove('is-leaving');
        v.inert = false;
      }
      el.classList.remove('is-moving');
    };
    this.sumMove = done;
    Promise.all(moves.map((m) => m.finished)).then(done, () => {});
  }

  /** The open page as things stand. What is being typed and where the focus is stay. */
  _renderSum() {
    const el = $('searchPage');
    const t = this.t;
    if (this.sumPage === 'rules') {
      if (setHtml(el, rulesPageHtml({ t }))) this.rulesFrom = null;
      const text = this.rulesDraft ? this.rulesDraft.text : this._rulesKept();
      // Written only when it is not what stands there or was put there last: the cursor stays where it is.
      if (this.rulesFrom !== text && $('rulesText').value !== text) $('rulesText').value = text;
      this.rulesFrom = text;
      this._markRules();
    } else if (this.sumPage === 'except') {
      const inside = el.contains(document.activeElement);
      const top = $('exceptList')?.scrollTop || 0;
      if (!setSwitches(el, exceptPageHtml(this.exceptList || { state: 'loading', rows: [] }, this._except(), { t, lang: this._l(), now: Date.now(), shown: this.exceptShown }), 'except')) return;
      $('exceptList').scrollTop = top;
      if (inside && !el.contains(document.activeElement)) el.querySelector('.sum-back').focus({ preventScroll: true }); // what had it is gone
    } else if (this.sumPage === 'model') {
      const { model, plugins } = this._summaries();
      const open = Boolean(plugins && this.bridge && typeof this.bridge.openLink === 'function');
      setButtons(el, modelPageHtml({ model, open }, { t }), 'page', 'model');
    } else if (this.sumPage === 'kept') {
      const { kept = 0, mode } = this._summaries();
      setButtons(el, keptPageHtml({ n: kept, sure: this.keptSure, off: mode === 'off' }, { t }), 'page', 'kept');
    }
  }

  /** On the page of the summaries there are: asked to delete them ('ask'), called off ('no'), or really ('yes'). */
  _keptAct(what) {
    if (what === 'yes') {
      // Stopped as well, or they would all be written again at once; in one go, so that none is in between.
      this.sumTurn = (this.sumTurn || 0) + 1;
      this.prefs.summaryRules = summaryRules({ text: this.prefs.summaryRules.text, since: this._sumAnew() });
      this._setSummaries('off', 'summaryRules');
      this._openSum(null);
      $('searchModes').querySelector('[data-mode="off"]').focus();
      return;
    }
    this._moveSum(() => {
      this.keptSure = what === 'ask';
      this._renderSum();
      $('searchPage').querySelector('[data-kept]').focus({ preventScroll: true }); // the harmless one of the two
    });
  }

  /** The moment all summaries so far are to go (sumsettings.js `since`): later than the last time, whatever the clock says. */
  _sumAnew() {
    return Math.max(realNow(), this.prefs.summaryRules.since + 1);
  }

  /** The rules in force: the owner's, else the office's own. */
  _rulesKept() {
    return this.prefs.summaryRules.text || DEFAULT_RULES;
  }

  /** The rules in the box (searchui.js rulesState), or as they would be in it. */
  _rules() {
    return rulesState(this.rulesDraft || { text: this._rulesKept() }, this.prefs.summaryRules);
  }

  /** Typed in the box, or `again` ticked or not: kept until it is saved or called off, also when the list is closed meanwhile. */
  _rulesTyped(again = Boolean(this.rulesDraft?.again)) {
    const text = $('rulesText').value;
    this.rulesDraft = !again && text === this._rulesKept() ? null : { text, again };
    this._markRules();
  }

  /** What follows the typing: how long they are, whether they are the office's own, what the buttons do. */
  _markRules() {
    const s = this._rules();
    $('rulesCount').textContent = `${s.count} / ${RULES_MAX}`;
    $('rulesCount').classList.toggle('is-over', s.over);
    $('rulesWhich').textContent = this.t(summaryRules({ text: s.text }).text ? 'rules_isOwn' : 'rules_isDefault');
    $('rulesReset').disabled = s.text.trim() === DEFAULT_RULES;
    $('rulesAgain').checked = s.again;
    $('rulesSave').disabled = !s.save;
  }

  _rulesAct(what) {
    if (what === 'reset') {
      $('rulesText').value = DEFAULT_RULES;
      this._rulesTyped();
      $('rulesText').focus();
      return;
    }
    const s = this._rules();
    this.rulesDraft = null;
    this._openSum(null);
    if (what !== 'save') return;
    this.sumTurn = (this.sumTurn || 0) + 1;
    this.prefs.summaryRules = summaryRules({ text: s.text, since: s.again ? this._sumAnew() : this.prefs.summaryRules.since });
    this._renderSearchSetting();
    this._saveSum('summaryRules');
  }

  /** What the summaries leave out (sumsettings.js exceptKeys): the owner's list, or the demo's. */
  _except() {
    return this.prefs.demo ? this.demoExcept : this.prefs.summaryExcept;
  }

  /** This computer's conversations of late, from the names the search has, page after page; what was read before stays until then. */
  async _readExcept(tries = 0) {
    const turn = this.exceptTurn = {};
    const list = { state: 'ok', rows: [], more: false };
    const was = this.exceptList?.rows || [];
    this.exceptList = { state: 'loading', rows: was, more: false };
    let cursor = null;
    try {
      for (let i = 0; i < EXCEPT_PAGES; i++) {
        const a = cleanAnswer('names', await this._searchAsk('names', '', cursor, false, { days: EXCEPT_DAYS }));
        if (this.exceptTurn !== turn) return;
        if (!a.ok) throw new Error(a.error);
        list.rows.push(...a.sessions);
        if (a.titles === 'loading') list.more = true;
        if (!a.nextNames || a.nextNames === cursor) break;
        cursor = a.nextNames;
      }
    } catch (_) {
      if (this.exceptTurn !== turn) return;
      if (was.length) list.rows = was;
      else if (!list.rows.length) list.state = 'failed';
    }
    this.exceptList = list;
    if (this.sumPage === 'except') this._moveSum(() => this._renderSum());
    if (list.more && tries < TITLES_TRIES) setTimeout(() => { if (this.exceptTurn === turn) this._readExcept(tries + 1); }, TITLES_AGAIN_MS);
    else this.exceptTurn = null;
  }

  _exceptAct(what) {
    if (what === 'more') {
      const n = $('searchPage').querySelectorAll('.is-chat').length;
      this.exceptShown += EXCEPT_SHOWN;
      this._renderSum();
      $('searchPage').querySelectorAll('.is-chat')[n]?.focus();
      return;
    }
    if (what === 'retry') this._readExcept();
    else if (what === 'rest') {
      const { known } = exceptGroups(this.exceptList.rows);
      this._setExcept(this._except().filter((k) => known.has(k)));
      return;
    }
    this._renderSum();
  }

  /** A switch: leave it out, or have it summarised again. */
  _leaveOut(key) {
    const list = this._except();
    this._setExcept(list.includes(key) ? list.filter((k) => k !== key) : [...list, key]);
  }

  _setExcept(list) {
    if (this.prefs.demo) {
      this.demoExcept = summaryExcept(list);
      if (!this.fixedSnapshot) this._ingest(this._demoNow(Date.now()));
      this._renderSearchSetting();
      this.search.refreshNames();
      return;
    }
    this.sumTurn = (this.sumTurn || 0) + 1;
    this.prefs.summaryExcept = summaryExcept(list);
    this._renderSearchSetting();
    this._saveSum('summaryExcept');
  }

  /** Cindy's plugin page, where the model is picked (only the title-bar view can open it). */
  async _openPlugins() {
    const ok = await openPlugins(this._summaries().plugins, this.bridge);
    const said = $('modelSaid');
    if (said) said.textContent = ok ? '' : this.t('model_failed');
  }

  /** The foot: what else can be searched, how far the summaries are (which moves on with the snapshots). */
  _renderSearchFoot(view = null) {
    this._moveSum(() => this._renderSearchSetting());
    const { foot } = view || searchView(this.search, { t: this.t, lang: this._l(), page: this.mode === 'plugin' && !this.prefs.demo, summaries: this._summaries() });
    setButtons($('searchFoot'), searchFootHtml(foot, { t: this.t, open: !$('searchSettings').hidden }), 'act');
    $('searchFoot').hidden = !foot.length;
  }

  /** The selected row lit and named by the box; `reveal`: scrolled into view (moved with the keyboard). */
  _markSearch(reveal = false) {
    const S = this.search;
    const box = $('searchInput');
    const rows = [...$('searchList').querySelectorAll('[data-key]')];
    let on = null;
    for (const el of rows) {
      const is = el.dataset.key === S.sel;
      if (is) on = el;
      if (el.getAttribute('aria-selected') !== String(is)) el.setAttribute('aria-selected', String(is));
    }
    box.setAttribute('aria-expanded', String(rows.length > 0));
    if (on) box.setAttribute('aria-activedescendant', on.id);
    else box.removeAttribute('aria-activedescendant');
    if (!reveal || !on) return;
    if (on === rows[0]) $('searchBody').scrollTop = 0; // with its heading
    else on.scrollIntoView({ block: 'nearest' });
  }

  /** The buddies found, as their own little people (the side panel's portrait, the face out of it). */
  _searchPortraits() {
    for (const c of $('searchList').querySelectorAll('canvas[data-portrait]')) {
      const id = `companion:${c.dataset.portrait}`;
      this.renderer.drawPortrait(c, this.model && this.model.entities.get(id), this.office && this.office.actors.get(id));
    }
  }

  /** A row picked (Enter or a click): opened in Cindy, or the next page of messages. */
  async _searchPick(key) {
    const S = this.search;
    if (!S || !key) return;
    if (key === MORE_ROW) {
      S.select(key);
      S.more();
      return;
    }
    const row = S.row(key);
    if (row && (row.kind === 'group' || row.kind === 'session')) {
      this._foldSearch(row);
      return;
    }
    if (row && row.kind === 'older') {
      S.older(row);
      return;
    }
    const was = S.opened.get(key);
    if (!row || (was && was.state === 'busy')) return;
    S.select(key);
    if (this.prefs.demo || !this.bridge) {
      S.mark(key, { state: 'demo' });
      $('searchLive').textContent = this.t('demoNoOpen');
      return;
    }
    S.mark(key, { state: 'busy' });
    const how = await openRow(row, this.bridge);
    if (this.search !== S) return; // the data was switched meanwhile
    S.mark(key, how);
    if (how.state !== 'error' && this.mode === 'plugin') {
      this._closeSearch();
      return;
    }
    const note = this.searchOpen && $('searchList').querySelector('[aria-selected="true"] .search-note');
    if (note) $('searchLive').textContent = note.textContent;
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
        const day = dayLine(e, now, t);
        return `<li>${this._esc((e.kind === 'companion' ? e.name : e.title || t('untitled')) + ' — ' + this._withHelpers(desc, n, e) + (day ? ' ' + day : ''))}</li>`;
      })
      .join('');
    // The whiteboard first: the day so far (clicking it, or reaching it with Tab, shows the details).
    const board = this.summary ? `<li>${this._esc(t('board_sr') + ' — ' + [this._countdownSay(), this._boardSay()].filter(Boolean).join(' '))}</li>` : '';
    setHtml(el, board + rows);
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
    this._pointTo(hit ? hit.id : null, Boolean(hit && hit.desk));
    // The cat can be petted, and an empty bowl filled (no card: neither is someone at work).
    const cat = !hit && this.office && this.office.cat;
    const wx = p.x / this.scale;
    const wy = p.y / this.scale;
    const pointer = hit || (cat && (this.renderer.catAt(wx, wy) || (cat.bowl && !cat.bowl.full && this.renderer.bowlAt(wx, wy))));
    this.canvas.style.cursor = pointer ? 'pointer' : 'default';
  }

  /**
   * Over an area name: its full name in a tip when it is cut short, and for a buddy or a project how
   * long it has been here and how many tasks it has done (history.js; not while dragging).
   */
  _labelHover(p) {
    const r = this.arrange.drag ? null : this.renderer.labelAt(p.x, p.y);
    const zone = r && this.layout ? this.layout.zones.find((z) => z.key === r.key) : null;
    const desk = zone ? this._deskLine(zone.team) : '';
    if (r && (r.cut || desk)) this._showLabelTip(desk ? { ...r, full: `${r.full} · ${desk}` } : r);
    else if (this.labelTipKey) this._hideLabelTip();
  }

  /**
   * "来了 23 天，做过 87 个任务": how long a buddy or project has been here and how many tasks it has
   * done (the team's desk facts, model.js); either half alone when the other is not known, '' when
   * neither is.
   */
  _deskLine(team) {
    const d = team && team.desk;
    if (!d) return '';
    const t = this.t;
    const days = d.since ? daysIn(d.since, Date.now()) : 0;
    const parts = [];
    if (days) parts.push(t(days === 1 ? 'desk_days_one' : 'desk_days', { days }));
    if (d.n !== null && d.n !== undefined) parts.push(t(d.n === 1 ? 'desk_tasks_one' : 'desk_tasks', { n: d.n }));
    return parts.join(t('desk_join'));
  }

  /**
   * The pointer moved onto someone else, their desk, or off everyone: the hover as _setHover, and a
   * frame drawn at once rather than with the next tick, so the outline round the area pointed at
   * (render.js lightArea) comes and goes with the pointer.
   */
  _pointTo(id, desk = false) {
    const was = `${this.hoverId}|${this.hoverDesk}`;
    this._setHover(id, desk);
    if (`${this.hoverId}|${this.hoverDesk}` !== was) this._paint();
  }

  _setHover(id, desk = false) {
    this.hoverDesk = Boolean(id && desk); // also when the same one is pointed at, from them to their desk
    if (id === this.hoverId && !(id && id === this.selectedId)) return;
    this.hoverId = id;
    const card = $('hovercard');
    const fold = this._foldParent(id);
    const board = id === BOARD_ID && Boolean(this.summary);
    // The selected person already has the side panel; no need for a card on top of it.
    if (!id || id === this.selectedId || !this.model || (!fold && !board && !this.model.entities.get(id))) {
      card.hidden = true;
      const leader = $('hcLeader');
      if (leader) leader.hidden = true;
      return;
    }
    card.innerHTML = fold ? this._helpersCardHtml(fold, null) : board ? this._boardCardHtml() : this._cardHtml(this.model.entities.get(id));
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

  /** Where the canvas shows someone (canvas CSS px): their character, or their empty desk; or the whiteboard. */
  _focusOf(id) {
    if (id === BOARD_ID) {
      const box = this.renderer.boardBox();
      return box ? { box, anchor: this.renderer.boardAnchor() } : null;
    }
    // The +N badge, or a helper folded into one: the badge by the desk they help.
    const fold = this._foldParent(id) || this._foldedUnder(id);
    if (fold) {
      const box = this.renderer.foldBox(fold);
      return box ? { box, anchor: this.renderer.foldAnchor(fold) } : null;
    }
    const a = this.office && this.office.actors.get(id);
    if (a && a.mode === 'out') {
      // Out for lunch: their desk, with the sign on it.
      const box = this.renderer.quietBox(id);
      const anchor = this.renderer.quietAnchor(id);
      return box && anchor ? { box, anchor } : null;
    }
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
    const day = dayLine(e, now, t); // their 100th day, an anniversary, or new today (newcomers.js)
    const meta = [];
    if (e.delegatedBy) meta.push(t('via', { name: e.delegatedBy }));
    if (e.inBuddyWorkspace && team) meta.push(t('in_workspace', { name: team.title }));
    if (e.projectName && (!team || team.kind !== 'project')) meta.push(e.projectName);
    else if (team && e.kind !== 'companion') meta.push(this._teamTitle(team));
    if ((e.status === 'awaiting' || e.status === 'error') && e.lastActivityAt && now - e.lastActivityAt > 60000) meta.push(t('hc_waited', { d: formatDuration(now - e.lastActivityAt, this._l()) }));
    else if (e.status === 'running' && e.startedAt) meta.push(`${t('field_since')} ${formatDuration(now - e.startedAt, this._l())}`);
    else if (e.lastActivityAt) meta.push(formatAgo(e.lastActivityAt, now, this._l()));
    // The cat lying on their keyboard (cues.js) says why: nobody has waited longer.
    const visit = this.office && this.office.cat && this.office.cat.visit;
    if (visit && visit.id === e.id && visit.phase === 'on') meta.push(t('cat_longest'));
    // At work, but nothing new for a long time (cues.js): perhaps stuck.
    if (looksStuck(e, now)) meta.push(t('hc_quiet', { d: formatDuration(quietMs(e, now), this._l()) }));
    if (atLunch(this.office, e.id)) meta.push(t('lunch_out'));
    // A buddy: how long here and how many tasks done (a project's is on its name and in the panel).
    const desk = e.kind === 'companion' ? this._deskLine(team) : '';
    return (
      `<div class="hc-head"><span class="hc-name">${esc(name)}</span><span class="hc-kind">${esc(t('kind_' + e.kind))}</span></div>` +
      `<div class="hc-pill"><span class="pill ${pill}">${esc(t(statusKey))}${doing ? ' · ' + esc(doing) : ''}</span></div>` +
      `<div class="hc-line">${esc(line)}</div>` +
      (day ? `<div class="hc-line">${esc(day)}</div>` : '') +
      (meta.length ? `<div class="hc-meta">${esc(meta.join(' · '))}</div>` : '') +
      (desk ? `<div class="hc-meta hc-desk">${esc(desk)}</div>` : '')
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
    const skip = this.petClickSkip;
    this.petClickSkip = false;
    if (!hit && this.office && this.office.cat) {
      // Decorative: nothing selected and nothing announced. The cat is petted (on the press, so a
      // click that ends one pets it only once), or meows while a long wait has it; an empty bowl
      // is filled.
      const now = Date.now();
      const wx = p.x / this.scale;
      const wy = p.y / this.scale;
      if (this.renderer.catAt(wx, wy)) {
        if (!skip && !this._petCat(now)) this.office.catMeow(now);
        this._paintSoon();
        return;
      }
      if (this.renderer.bowlAt(wx, wy)) {
        if (this.office.feedCat(now)) this._paintSoon();
        return;
      }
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
    if (hit.board) {
      // The whiteboard: the day's details in the side panel.
      this._select(BOARD_ID);
      return;
    }
    const e = this.model.entities.get(hit.id);
    if (!e) return;
    const act = this._breakActivity(e);
    const label = act ? this.t('activity_' + act) : '';
    if (!e.quiet) this._bubble(e, describeEntity(e, { lang: this._l(), now: Date.now(), activityLabel: label }), 'say', 6000);
    this._select(hit.id);
  }

  // ── Petting the cat ─────────────────────────────────────────────────────────────────────
  // Clicked, the cat rolls over with little hearts; held, it purrs. The whiteboard counts the day's pets: back
  // to 0 at midnight, kept when the office is opened again. behavior.js petCat moves it, render.js draws it.

  /**
   * A press on the cat: petted at once (it rolls over), one more pet today; held, _frame goes on
   * petting it until the press ends or leaves the cat. Not while a long wait has it, nor through
   * someone standing in front of it (the click picks them, _onClick).
   */
  _petDown(ev) {
    if (ev.button !== 0 || !this.office || !this.office.cat || !this.office.catPettable()) return;
    const p = this._eventPos(ev);
    if (this.renderer.hitTest(p.x, p.y, this.office) || !this.renderer.catAt(p.x / this.scale, p.y / this.scale)) return;
    const now = Date.now();
    if (!this._petCat(now)) return;
    this.petClickSkip = true;
    this.petPress = { id: ev.pointerId, t0: now };
    try {
      this.canvas.setPointerCapture(ev.pointerId);
    } catch (_) { /* not capturable: the petting stops when the pointer leaves the canvas */ }
  }

  /** A press held on the cat: from PET_HOLD_AFTER_MS on, petted for as long as it lasts (it purrs). */
  _petHold(now) {
    const press = this.petPress;
    if (press && now - press.t0 >= PET_HOLD_AFTER_MS && !this.office.petCat(now, true)) this.petPress = null;
  }

  /** Pet the cat once (a click, or the start of a press): false while a long wait has it. */
  _petCat(now = Date.now()) {
    if (!this.office || !this.office.petCat(now)) return false;
    this._notePet(now);
    this._paintSoon();
    return true;
  }

  /** One more pet today: on the board at once, saved a moment later (several pets in one write). */
  _notePet(now = Date.now()) {
    if (this._petsDemo()) {
      // The demo office (demo data, the preview): counted in page memory only. Its clock may be set
      // to another day (a demo time), which must not leave pets on that day in what is stored.
      this.demoPets = addPets(this.demoPets, 1, now);
    } else {
      this.pets = addPets(this.pets, 1, now);
      this.petsPending += 1;
      clearTimeout(this.petsTimer);
      this.petsTimer = setTimeout(() => this._savePets(), PETS_SAVE_MS);
    }
    this._updateSummary(now);
    if (this.selectedId === BOARD_ID) this._renderPanel();
  }

  /** Whether the office shows demo data (always in the preview): its pets are not the real ones. */
  _petsDemo() {
    return this.mode === 'standalone' || Boolean(this.prefs && this.prefs.demo);
  }

  /**
   * Add this page's pets to the stored count: read and written under the lock the plugin's pages
   * share, so pets from another open office add up instead of overwriting each other. What could
   * not be written waits for the next pet.
   */
  async _savePets() {
    const add = this.petsPending;
    if (!add) return;
    this.petsPending = 0;
    // The real clock: these are live pets, and a demo time picked within the save delay must not
    // file them under the demo's day (democlock.js).
    const now = realNow();
    if (!this.kvFetch) return;
    try {
      const next = await updateKv((cur) => ({ pets: addPets(cur.pets, add, now) }), { fetchFn: this.kvFetch, locks: this.kvLocks });
      if (next && next.pets) {
        this.pets = addPets(next.pets, this.petsPending, realNow()); // with any pets since
        this._updateSummary();
      }
    } catch (_) {
      this.petsPending += add;
    }
  }

  /** Tab order: desk by desk (top to bottom, left to right), stable while people walk. */
  _navOrder() {
    const L = this.layout;
    const pos = (id) => {
      const e = this.model.entities.get(id);
      const d = L && L.desks.get(e && e.parentId ? e.parentId : id);
      return d ? [d.seat.y, d.seat.x, e && e.parentId ? 1 : 0] : [1e6, 0, 0];
    };
    const list = [...this.model.entities.keys()]
      .filter((id) => !this.office || this.office.actors.has(id) || this.model.entities.get(id).quiet)
      .map((id) => ({ id, p: pos(id) }));
    // The whiteboard where it stands among the desks, reached with Tab like a person.
    const board = L && this.summary && L.furniture.find((f) => f.type === 'summaryBoard');
    if (board) list.push({ id: BOARD_ID, p: [board.y, board.x, 0] });
    return list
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
    } else if (id === BOARD_ID && scroll) {
      const focus = this._focusOf(id);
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
    this.petClickSkip = false;
    if (!this.arrange.on) return this._petDown(ev);
    if (ev.button !== 0 || !this.layout) return;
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
    const press = this.petPress;
    if (press && press.id === ev.pointerId) {
      // Stroking it is fine; off the cat, the petting stops.
      const p = this._eventPos(ev);
      if (!this.renderer.catAt(p.x / this.scale, p.y / this.scale, 10)) this.petPress = null;
    }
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
    const sig = order.join(',') + '|' + this.widthTiles + '|' + this.prefs.standaloneAt;
    if (!this.trialRows || this.trialRows.sig !== this.layout.signature) this.trialRows = { sig: this.layout.signature, map: new Map() };
    const cache = this.trialRows.map;
    if (!cache.has(sig)) {
      const L = buildLayout(this.model.teams, this.widthTiles, new Map(this.seatMemory), { entities: this.model.entities, order, style: this.prefs.style, standaloneAt: this.prefs.standaloneAt, me: true, bowl: true, minHeight: this._heightTiles(this.scale) });
      cache.set(sig, rowOutcome(L.zones, key, target));
    }
    return cache.get(sig);
  }

  _onPointerUp(ev) {
    if (this.petPress && this.petPress.id === ev.pointerId) this.petPress = null;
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
    if (this.petPress && this.petPress.id === ev.pointerId) this.petPress = null;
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

  /**
   * The order of the blocks (arrange.js): with live data the saved one in the preferences, with demo
   * data one kept in this page only. Both say whether the owner arranged it by hand.
   */
  _orderState() {
    return this.prefs.demo ? this.demoOrder : this.prefs;
  }

  _order() {
    return this._orderState().order || [];
  }

  /** A new order (and whether it is the owner's own), saved with live data. */
  _setOrder(list, arranged) {
    const st = this._orderState();
    st.order = list;
    if (arranged !== undefined) st.arranged = arranged;
    if (!this.prefs.demo) this._savePrefs('order', 'arranged');
  }

  /**
   * Blocks keep their places once on the floor: one never seen before joins at the end of its tier,
   * nothing already placed moves (arrange.js keepOrder). Saved only when something new came, and
   * then only the order, merged with what is stored inside the shared lock: another open office page
   * may have kept or arranged it meanwhile (this page takes that on), and the switches are not this
   * page's to write when the owner did not touch them. Demo data's order stays in the page; nothing
   * is written when what is saved could not be read.
   */
  _keepOrder(teams) {
    const present = (teams || []).map((t) => blockKey(t)).filter(Boolean);
    const st = this._orderState();
    const cur = st.order || [];
    const next = keepOrder(cur, present);
    if (next === cur) return null;
    st.order = next;
    if (this.prefs.demo || !this.kvFetch || !this.prefsRead) return null;
    let mine = next; // what this page holds from this save, as long as nothing here changed it
    return updateKv((stored) => {
      const was = validateOrder(stored.order);
      const merged = keepOrder(was, present);
      // Taken on only when nothing changed it meanwhile (a drag in this page wins); again when the
      // title-bar view's write is refused after its lock ran out and this runs a second time
      // (apphost.js toolLocks), on what is stored by then.
      if (!this.prefs.demo && this.prefs.order === mine) this.prefs.order = mine = merged;
      return merged === was ? null : { order: merged };
    }, { fetchFn: this.kvFetch, locks: this.kvLocks }).catch(() => { /* kept in the page; saved with the next change */ });
  }

  /** Save a new order of the blocks on the floor (blocks away for now keep their place). */
  _applyOrder(next, key) {
    this._setOrder(rememberOrder(next, this._order()), true);
    if (this.snapshot) this._ingest(this.snapshot);
    if (key && this.layout.order.includes(key)) {
      this.arrange.sel = key;
      this._sayBlock('arrangeMoved', key);
      this._revealBlock(key);
    }
    this._renderChrome();
  }

  /** Back to the automatic order: laid out afresh (busy projects first), then kept from there. */
  _resetOrder() {
    if (!this._order().length) return;
    this._setOrder([], false);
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
    if (this.selectedId === BOARD_ID && this.summary) return this._renderBoardPanel();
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
    const day = dayLine(e, now, t); // their 100th day, an anniversary, or new today (newcomers.js)
    setText('spSay', describeEntity(e, { lang: this._l(), now, activityLabel: label }) + (day ? ' ' + day : ''));
    $('spNote').hidden = true; // the board's line only
    const rows = [];
    // What a task or conversation is about, as written for the search (`recap`; `summary` is what they are doing now, from Cindy).
    const recap = this._recapOf(e);
    if (recap) {
      const when = recap.at ? new Date(recap.at).toLocaleString(this._l() === 'en' ? 'en-US' : 'zh-CN', { dateStyle: 'short', timeStyle: 'short' }) :
        recap.made ? t('summary_made', { ago: formatAgo(recap.made, now, this._l()) }) : '';
      const stages = recap.count ? `<button type="button" class="sp-stages" data-stages="true">${this._esc(t('search_viewStages', { n: recap.count }))}</button>` : '';
      rows.push([t('field_summary'), this._esc(truncateText(recap.text, 400)) + (when ? ` <span class="sp-when">${this._esc(when)}</span>` : '') + stages]);
    }
    if (e.status === 'running' && e.summary) rows.push([t('field_doing'), this._esc(e.summary)]);
    if (e.status === 'running' && e.phase && e.phaseInferred) rows.push([t('field_doing'), this._esc(t('phase_' + e.phase) + ' ' + t('inferred'))]);
    if (e.status === 'running' && e.startedAt) rows.push([t('field_since'), this._esc(formatDuration(now - e.startedAt, this._l()))]);
    if (looksStuck(e, now)) rows.push([t('field_stuck'), this._esc(t('quiet_for', { d: formatDuration(quietMs(e, now), this._l()) }))]);
    if (atLunch(this.office, e.id)) rows.push([t('field_where'), this._esc(t('lunch_out'))]);
    if ((e.status === 'awaiting' || e.status === 'error') && e.lastActivityAt) rows.push([t('field_waiting'), this._esc(formatDuration(now - e.lastActivityAt, this._l()))]);
    if (e.status === 'error' && (e.errorText || e.usageLimit)) rows.push([t('field_error'), `<span class="sp-error-text">${this._esc(e.usageLimit ? t('usage_limit') : truncateText(e.errorText, 160))}</span>`]);
    if (e.lastActivityAt) rows.push([t('field_last'), this._esc(formatAgo(e.lastActivityAt, now, this._l()))]);
    // A buddy's requests answered right here (below the one-liner) are not listed again.
    const asks = this.model.canAnswer ? requestsFor(e, this.model.entities) : { items: [] };
    if (e.interactions && e.interactions.length && !asks.items.length) {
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
    // A buddy's time here and tasks done; on a project task, its project's (history.js).
    const desk = team && (e.kind === 'companion' || team.kind === 'project') ? this._deskLine(team) : '';
    if (desk) rows.push([t(e.kind === 'companion' ? 'field_tenure' : 'field_projectTenure'), this._esc(desk)]);
    if (e.agentKind) rows.push([t('field_engine'), this._esc(e.agentKind === 'cc' ? 'Claude Code' : e.agentKind === 'codex' ? 'Codex' : e.agentKind)]);
    const html = rows.map(([k, v]) => `<dt>${this._esc(k)}</dt><dd>${v}</dd>`).join('');
    setHtml($('spFields'), html);
    const open = $('spOpen');
    setText('spOpen', t('openInCindy'));
    open.hidden = false; // hidden on the whiteboard's panel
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
    this._renderAsks(asks);
    this.renderer.drawPortrait($('spPortrait'), e, this.office && this.office.actors.get(e.id));
    this._announce(e);
    this._fitSheet(wasHidden);
  }

  /**
   * The summary of a task or conversation: { text, made (ms, 0 when not known) }, or null. The demo has
   * its own, while the choice under More is on.
   */
  _recapOf(e) {
    if (e.kind !== 'task' && e.kind !== 'session') return null;
    const r = e.recap || (this.prefs.demo && this.prefs.summaries ? demoRecap(e.open && (e.open.taskId || e.open.sessionId), this._l()) : null);
    const text = r && typeof r.text === 'string' ? r.text.trim() : '';
    return text ? { text, at: Number.isFinite(r.at) ? r.at : 0, count: Number.isSafeInteger(r.count) ? r.count : 0, made: Number.isFinite(r.made) && r.made > 0 ? r.made : 0 } : null;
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

  // ── While you were away (away.js) ─────────────────────────────────────────────────────────
  // 「离开办公室超过 15 分钟再回来……角上弹一张小卡片……点哪一行就跳到对应的人……什么都没发生就不弹。
  // 卡片会自己收起，也能手动关。回来时，门口排队的人朝你挥挥手」. With demo data, 20 s away is enough.

  _bindAway() {
    const input = () => {
      // The first touch after a pause checks at once (a return); moves in between only keep the time.
      const now = Date.now();
      const was = this.lastInputAt;
      this.lastInputAt = now;
      if (now - was > 1000) this._checkPresence(now);
    };
    for (const ev of ['pointermove', 'pointerdown', 'keydown', 'wheel']) document.addEventListener(ev, input, { capture: true, passive: true });
    document.addEventListener('visibilitychange', () => this._checkPresence());
    window.addEventListener('focus', () => this._checkPresence());
    setInterval(() => this._checkPresence(), 1000);
    $('awayClose').addEventListener('click', () => this._hideAway(true));
    $('awayRows').addEventListener('click', (ev) => {
      const b = ev.target.closest('[data-away]');
      if (b) this._awayJump(b.getAttribute('data-away'));
    });
    $('away').addEventListener('keydown', (ev) => {
      if (ev.key === 'Escape') {
        ev.stopPropagation();
        this._hideAway(true);
      }
    });
  }

  /** What the page saw finish or fail (counted on the card if it happened while the owner was away). */
  _noteAwayEvent(e, now) {
    if (e.status !== 'done' && e.status !== 'error') return;
    this.awayEvents.push({ id: e.id, name: (e.kind === 'companion' ? e.name : e.title) || '', kind: e.status, at: now });
    const old = now - 24 * 3600 * 1000;
    while (this.awayEvents.length > 400 || (this.awayEvents.length && this.awayEvents[0].at < old)) this.awayEvents.shift();
  }

  _awayThreshold() {
    return this.prefs.demo || this.mode === 'standalone' ? AWAY_DEMO_MS : AWAY_MS;
  }

  /** Is the owner looking (away.js present)? Back after long enough: the line waves, and the card. */
  _checkPresence(now = Date.now()) {
    if (!this.model) return;
    const here = present({ visible: document.visibilityState !== 'hidden', focused: document.hasFocus(), lastInputAt: this.lastInputAt, now });
    const before = this.seenStatuses;
    const back = this.presence.check(here, now, this._awayThreshold());
    if (!here) return;
    if (back) this._cameBack(back, before, now);
    this.seenStatuses = new Map([...this.model.entities.values()].map((e) => [e.id, e.status]));
  }

  _cameBack(back, before, now) {
    if (this.office) this.office.greet(now);
    // A fresh snapshot is on its way (the page said hello as it came back; the demo moves on with
    // the next frame): the card is made from it.
    clearTimeout(this.awayTimer);
    this.awayTimer = setTimeout(() => this._showAway(back, before), 1200);
  }

  _showAway(back, before) {
    if (!this.model) return;
    const sum = awaySummary({ since: back.since, until: Date.now(), before, events: this.awayEvents, model: this.model });
    if (!sum.any) return;
    const card = awayCard(sum, this.t, this._l());
    this.awayRows = card.rows;
    this.awayNext = {};
    $('awayTitle').textContent = card.title;
    $('awayClose').setAttribute('aria-label', this.t('away_close'));
    $('away').setAttribute('aria-label', this.t('away_label'));
    const ico = { done: 'done', errors: 'error', waiting: 'wait' };
    setHtml($('awayRows'), card.rows.map((r) => `<button type="button" class="away-row" data-away="${r.key}"><span class="sico sico-${ico[r.key]}" aria-hidden="true"></span><span>${this._esc(r.text)}</span></button>`).join(''));
    $('away').hidden = false;
    this._say(this.t('said_away', { rows: card.rows.map((r) => r.text).join(this._l() === 'en' ? '; ' : '；') }));
    clearTimeout(this.awayFold);
    const fold = () => {
      const box = $('away');
      // Not while the pointer or the keyboard is on it: look again a little later.
      if (box.matches(':hover') || box.contains(document.activeElement)) this.awayFold = setTimeout(fold, 3000);
      else this._hideAway(false);
    };
    this.awayFold = setTimeout(fold, AWAY_CARD_MS);
  }

  _hideAway(byHand) {
    const box = $('away');
    clearTimeout(this.awayFold);
    if (box.hidden) return;
    const hadFocus = box.contains(document.activeElement);
    box.hidden = true;
    if (byHand || hadFocus) this.canvas.focus();
  }

  /**
   * "While you were away" from now on only (the clock jumped, or the data was switched): the owner has
   * just looked, nothing seen finish or fail before counts (with its name, perhaps of data no longer
   * shown), and the card goes, both the one on show and one about to come up (_cameBack makes it a
   * moment later from what was noted by then; closing it by hand or its folding away leaves that one).
   */
  _awayAfresh(now = Date.now()) {
    this.presence = new Presence(now);
    this.lastInputAt = now;
    this.awayEvents = [];
    this.seenStatuses = new Map();
    clearTimeout(this.awayTimer);
    this.awayTimer = null;
    this.awayRows = [];
    this._hideAway(false);
  }

  /** A row of the card: to the first of them, and on each click to the next. */
  _awayJump(key) {
    const row = this.awayRows.find((r) => r.key === key);
    const ids = row && this.model ? row.ids.filter((id) => this.model.entities.has(id)) : [];
    if (!ids.length) return;
    const i = (this.awayNext[key] || 0) % ids.length;
    this.awayNext[key] = i + 1;
    this._select(ids[i], true);
  }

  // ── Sounds (sounds.js) ─────────────────────────────────────────────────────────
  // A ding when someone starts waiting for you, a ding-dong when work is done, a dong on an error:
  // one sound for an update, whatever else changed with it. The page asks the logic page first,
  // which reads the mute switch and lets one page play (the full page and the title-bar view may both
  // be open); a page out of sight asks a little later, so one in sight plays when there is one.

  /** The speaker under More: mute, or sounds back on (kept with the switches in /kv). */
  _toggleSound() {
    this.prefs.muted = !this.prefs.muted;
    this._savePrefs('muted');
    this._renderChrome();
    this._say(this.t(this.prefs.muted ? 'said_muted' : 'said_unmuted'));
    // Back on: a soft ding to say so (the click lets the browser play it).
    if (!this.prefs.muted) this.sounds.play('wait');
  }

  _playSound(kind) {
    if (this.prefs.muted) return;
    if (!this.bridge) {
      if (this.soundGate.allow(kind, Date.now())) this.sounds.play(kind);
      return;
    }
    const ask = async () => {
      if (this.prefs.muted) return;
      const r = await this.bridge.request('sound', { name: kind }, 5000);
      if (r && r.ok && r.play && !this.prefs.muted) this.sounds.play(kind);
    };
    if (this.visible) ask();
    else setTimeout(ask, HIDDEN_CLAIM_DELAY_MS);
  }

  // ── Answering a buddy from the side panel ─────────────────────────────────────────────────
  // 「在办公室里直接答复伙伴……点他以后，侧栏里直接列出他的问题和选项，点一下就能答复。等你确认的工具
  // 可以直接拒绝；点允许会弹出 Cindy 自己的确认框」. A buddy's card, or that of a task a buddy sent out,
  // lists what it waits on (answers.js requestsFor): a question with a button per option (one click
  // answers a single question; otherwise pick, then send), a tool approval with Allow (Cindy asks
  // once more in its own box) and Deny, and anything else with a way into Cindy. Nothing goes out
  // but on a click; the answer goes through the logic page (answer()), which checks it again. A
  // request answered anywhere leaves the next snapshot, and its card with it.

  /** Forget the state of requests no longer listed (answered, here or elsewhere). */
  _pruneAsks(model) {
    if (!this.asks.size) return;
    const live = new Set();
    for (const e of model.entities.values()) for (const r of e.requests || []) live.add(r.ref);
    for (const ref of [...this.asks.keys()]) if (!live.has(ref)) this.asks.delete(ref);
  }

  _askState(ref) {
    if (!this.asks.has(ref)) this.asks.set(ref, { state: null, decision: null, code: null, picks: null });
    return this.asks.get(ref);
  }

  /** The line under a request saying how its answer went ('' when nothing was sent yet). */
  _askStatusText(st) {
    const t = this.t;
    if (!st || !st.state) return '';
    if (st.state === 'busy') return t(st.decision === 'allow' ? 'ask_busy_allow' : 'ask_busy');
    if (st.state === 'done') return t(st.demo ? 'ask_demo' : st.decision === 'allow' ? 'ask_done_allow' : st.decision === 'deny' ? 'ask_done_deny' : 'ask_done');
    if (st.state === 'cancelled') return t('ask_cancelled');
    return t(answerErrorKey(st.code), { code: st.code || '?' });
  }

  /** The requests section of the side panel; focus stays on the same button across updates. */
  _renderAsks(asks) {
    const box = $('spAsks');
    const list = $('spAskList');
    this.askItems = asks.items;
    // Whose card it is, and whether the requests are only known to be their buddy's: who the owner
    // walks over to after answering (_visitFor).
    this.askCard = { id: this.selectedId, loose: Boolean(asks.loose) };
    if (!asks.items.length) {
      box.hidden = true;
      setHtml(list, '');
      return;
    }
    box.hidden = false;
    const title = this.t('ask_title');
    if ($('spAsksTitle').textContent !== title) $('spAsksTitle').textContent = title;
    const note = asks.loose ? `<p class="sp-asks-note">${this._esc(this.t('ask_loose', { name: asks.buddy.name }))}</p>` : '';
    const active = document.activeElement;
    const key = active && list.contains(active) ? active.getAttribute('data-key') : null;
    if (!setHtml(list, note + asks.items.map((r, i) => this._askHtml(r, i)).join('')) || !key) return;
    const again = [...list.querySelectorAll('[data-key]')].find((el) => el.getAttribute('data-key') === key);
    const target = again && !again.disabled ? again : again ? again.closest('.ask') : null;
    if (target) target.focus();
  }

  /** One request as a card: what it asks and the buttons that answer it. */
  _askHtml(r, i) {
    const t = this.t;
    const esc = (x) => this._esc(x);
    const st = this.asks.get(r.ref) || {};
    const busy = st.state === 'busy';
    const locked = busy || st.state === 'done';
    const off = locked ? ' disabled' : '';
    const id = `ask${i}`;
    const at = (what) => ` data-i="${i}" data-ref="${esc(r.ref)}" data-key="${esc(r.ref + '|' + what)}"`;
    const d = r.detail;
    const kind = [t('req_' + r.kind)];
    if (r.kind === 'permission' && d && d.tool) kind.push(d.tool);
    if (r.from && r.from.title) kind.push(t('ask_from', { title: truncateText(r.from.title, 24) }));
    else if (r.maybeFrom) {
      // The buddy's card: the task or tasks it may be in, as the office can't tell (requestsFor).
      const n = r.maybeFrom.length;
      const [a, b] = r.maybeFrom.map((x) => truncateText(x.title || t('untitled'), n > 1 ? 16 : 24));
      kind.push(n === 1 ? t('ask_from_maybe', { title: a }) : n === 2 ? t('ask_from_either', { a, b }) : t('ask_from_one_of', { n }));
    }
    let label = `${id}-k ${id}-q`;
    let body = '';
    const open = (key) => `<div class="ask-btns"><button type="button" class="secondary is-small" data-act="open"${at('open')}>${esc(t(key))}</button></div>`;
    if (r.alsoAsking) {
      // On a task's card: another task of the buddy, or the buddy themselves (in their own
      // conversation or another chat), waits on the same words, so this may not be this task's
      // request. No answer from here (a click could answer the other one), only Cindy's way.
      const other = r.alsoAsking[0];
      const name = truncateText(other.title || t('untitled'), 24);
      const why = other.id === `companion:${r.companionId}` ? t('ask_also_buddy', { name }) : t('ask_also_asking', { title: name });
      body = `<p class="ask-q" id="${id}-q">${esc(friendlyRequestTitle(r, this._l()) || t('req_' + r.kind))}</p><p class="ask-hint">${esc(why)}</p>`;
      body += open(r.kind === 'question' ? 'ask_open_question' : 'ask_open');
    } else if (r.kind === 'question' && d && d.answerHere) {
      const one = oneClick(d);
      label = `${id}-k ${id}-q0`;
      body = d.questions.map((q, qi) => {
        const picks = (st.picks && st.picks[qi]) || [];
        const opts = q.options.map((o, oi) => {
          const pressed = one ? '' : ` aria-pressed="${picks.includes(o.label)}"`;
          const desc = o.description ? `<span class="ask-opt-desc">${esc(o.description)}</span>` : '';
          return `<button type="button" class="ask-opt" data-act="${one ? 'choose' : 'pick'}" data-q="${qi}" data-o="${oi}"${pressed}${at(`o${qi}:${oi}`)}${off}><span class="ask-opt-label">${esc(o.label)}</span>${desc}</button>`;
        }).join('');
        const head = (q.header ? `<span class="ask-tag">${esc(q.header)}</span>` : '') + esc(q.question || r.title || '') + (q.multiSelect ? ` <span class="ask-multi">${esc(t('ask_multi'))}</span>` : '');
        return `<p class="ask-q" id="${id}-q${qi}">${head}</p><div class="ask-opts" role="group" aria-labelledby="${id}-q${qi}">${opts}</div>`;
      }).join('');
      if (!one) {
        const ready = d.questions.every((q, qi) => ((st.picks && st.picks[qi]) || []).length > 0);
        body += `<div class="ask-btns"><button type="button" class="primary is-small" data-act="send"${at('send')}${locked || !ready ? ' disabled' : ''}>${esc(t('ask_send'))}</button></div>`;
      }
    } else if (r.kind === 'permission' && d) {
      const tool = d.tool || friendlyRequestTitle(r, this._l()) || t('req_permission');
      const what = d.preview || d.subject;
      body = `<p class="ask-q" id="${id}-q">${esc(t('ask_action_' + d.action, { tool }))}</p>`;
      if (what) body += `<pre class="ask-preview" tabindex="0" aria-labelledby="${id}-q">${esc(what)}</pre>`;
      const allow = d.allowHere
        ? `<button type="button" class="primary is-small" data-act="allow" aria-label="${esc(t('ask_allow_label', { tool }))}" aria-describedby="${id}-h"${at('allow')}${off}>${esc(t('ask_allow'))}</button>`
        : `<button type="button" class="secondary is-small" data-act="open" aria-describedby="${id}-h"${at('open')}>${esc(t('ask_allow_in_cindy'))}</button>`;
      body += `<div class="ask-btns">${allow}<button type="button" class="secondary is-small" data-act="deny" aria-label="${esc(t('ask_deny_label', { tool }))}"${at('deny')}${off}>${esc(t('ask_deny'))}</button></div>`;
      body += `<p class="ask-hint" id="${id}-h">${esc(t(d.allowHere ? 'ask_allow_hint' : 'ask_allow_in_cindy_hint'))}</p>`;
    } else {
      // A plan, Cindy's own confirmation, a question that needs typing, or one not read yet.
      const reading = !d && (r.kind === 'question' || r.kind === 'permission');
      const why = reading ? 'ask_loading' : r.kind === 'plan' ? 'ask_in_cindy_plan' : r.kind === 'other' ? 'ask_in_cindy_other' : 'ask_in_cindy_question';
      body = `<p class="ask-q" id="${id}-q">${esc(friendlyRequestTitle(r, this._l()) || t('req_' + r.kind))}</p><p class="ask-hint">${esc(t(why))}</p>`;
      body += open(r.kind === 'question' ? 'ask_open_question' : 'ask_open');
    }
    const said = this._askStatusText(st);
    if (said) {
      const tone = st.state === 'error' ? ' is-error' : st.state === 'done' ? ' is-done' : '';
      body += `<p class="ask-status${tone}">${esc(said)}</p>`;
      // After a failure the way into Cindy is right there (unless the request is gone anyway).
      if (st.state === 'error' && st.code !== 'TARGET_UNAVAILABLE' && !/data-act="open"/.test(body)) body += open('ask_open');
    }
    const cls = st.state === 'done' ? ' is-done' : '';
    return `<div class="ask${cls}" role="group" aria-labelledby="${label}" aria-busy="${busy}" tabindex="-1"${at('card')}><div class="ask-kind" id="${id}-k">${esc(kind.join(' · '))}</div>${body}</div>`;
  }

  _onAskClick(ev) {
    const btn = ev.target.closest('button[data-act]');
    if (!btn || btn.disabled) return;
    const r = this.askItems[Number(btn.getAttribute('data-i'))];
    if (!r || r.ref !== btn.getAttribute('data-ref')) return;
    const act = btn.getAttribute('data-act');
    if (act === 'open') {
      this._askOpen(r);
      return;
    }
    if (r.alsoAsking) return; // may not be this task's (requestsFor): answered in Cindy, not from this card
    if (act === 'allow' || act === 'deny') {
      this._sendAnswer(r, { kind: 'permission', decision: act });
      return;
    }
    const d = r.detail;
    if (!d || d.kind !== 'question') return;
    const q = d.questions[Number(btn.getAttribute('data-q'))];
    const qi = d.questions.indexOf(q);
    const opt = q ? q.options[Number(btn.getAttribute('data-o'))] : null;
    if (act === 'choose' && opt) {
      this._sendAnswer(r, { kind: 'question', answers: [{ choices: [opt.label] }] });
    } else if (act === 'pick' && opt) {
      // Pick (or unpick) an option; a question that is not multiple choice keeps one.
      const st = this._askState(r.ref);
      const picks = st.picks || d.questions.map(() => []);
      const cur = picks[qi] || [];
      picks[qi] = cur.includes(opt.label) ? cur.filter((x) => x !== opt.label) : q.multiSelect ? cur.concat(opt.label) : [opt.label];
      st.picks = picks;
      if (st.state === 'error' || st.state === 'cancelled') st.state = null;
      this._renderPanel();
    } else if (act === 'send') {
      const st = this.asks.get(r.ref) || {};
      this._sendAnswer(r, { kind: 'question', answers: d.questions.map((x, i) => ({ choices: (st.picks && st.picks[i]) || [] })) });
    }
  }

  /**
   * Send one answer (a click did it) and say how it went. In the demo, or the preview without Cindy,
   * the request is only marked answered here. An Allow waits while Cindy's own box is open.
   */
  async _sendAnswer(r, answer) {
    const st = this._askState(r.ref);
    if (st.state === 'busy' || st.state === 'done') return;
    const card = this.askCard; // the card it was answered on (a new snapshot may redraw it meanwhile)
    st.state = 'busy';
    st.decision = answer.kind === 'permission' ? answer.decision : null;
    st.code = null;
    st.demo = false;
    this._renderPanel();
    this._say(this._askStatusText(st));
    let res;
    if (this.prefs.demo || !this.bridge) {
      await new Promise((ok) => setTimeout(ok, 350));
      res = { ok: true, answered: true, demo: true };
    } else {
      res = await this.bridge.request('answer', { target: { companionId: r.companionId, interactionRef: r.ref, answer } }, ANSWER_TIMEOUT_MS);
    }
    if (res && res.ok && res.answered !== false) {
      st.state = 'done';
      st.demo = Boolean(res.demo);
      // In the demo the answer is only kept here: the one answered goes back to work as with Cindy.
      if (st.demo) this.demoAnswered.set(r.ref, { title: r.title || '' });
      this._visitFor(r, card);
    } else if (res && res.ok) {
      st.state = 'cancelled';
    } else {
      st.state = 'error';
      st.code = (res && (res.error || res.message)) || 'UNKNOWN';
    }
    // The request may have left the office meanwhile (answered): then there is no card to update.
    if (this.asks.get(r.ref) === st) this._renderPanel();
    this._say(this._askStatusText(st));
  }

  /**
   * The owner walks over to the one answered (behavior.js ownerVisit): the task the request came
   * from when the card says so, the task whose card it is, else the buddy. Only after an answer went
   * through (in the demo too); a failed one is not walked.
   */
  _visitFor(r, card) {
    if (!this.office || !r) return;
    const buddy = `companion:${r.companionId}`;
    const id = r.from && r.from.id ? r.from.id : card && card.id && !card.loose ? card.id : buddy;
    this.office.ownerVisit(this.office.actors.has(id) ? id : buddy, Date.now());
  }

  /** Open the conversation or task a request is in, in Cindy. */
  async _askOpen(r) {
    const err = $('spError');
    if (this.prefs.demo || !this.bridge) {
      err.hidden = false;
      err.textContent = this.t('demoNoOpen');
      return;
    }
    const res = await this.bridge.request('open', { target: { kind: 'companion', companionId: r.companionId, interactionRef: r.ref } });
    if (res && res.ok) err.hidden = true;
    else {
      err.hidden = false;
      err.textContent = this.t('openFailed', { why: (res && (res.message || res.error)) || '?' });
    }
  }

  // ── New Year's Eve and Day (跨年) ──────────────────────────────────────────────────────────
  // (newyear.js says when): on the 31st the whiteboard counts down and the last ten seconds are read
  // out big in the middle of the office; party hats from 6 pm on the 31st to the end of the 1st;
  // fireworks outside at midnight and on the evening of the 1st; on the 1st the new year on a banner
  // over the front door. All only while the 跨年装饰 switch is on.

  /** What the renderer is told about the New Year now: the board (counting down on the 31st), hats, fireworks, the banner. */
  /**
   * New colleagues and anniversaries (newcomers.js) as the office shows them now: the words on the
   * welcome banner at the door (a buddy made in the last day), whose desks have a newcomer's box on
   * them, and whose day it is (a cake on the desk, a birthday hat). Worked out once a minute, and
   * again with each snapshot.
   */
  _newcomerState(now) {
    const m = this.model;
    const key = Math.floor(now / 60000);
    const lang = this._l();
    const c = this.newcomers;
    if (c && c.model === m && c.key === key && c.lang === lang) return c.state;
    const state = { welcome: '', boxes: new Set(), birthdays: new Set() };
    if (m) {
      const names = welcomeNames(m.entities.values(), now).map((n) => truncateText(n || '?', 8));
      if (names.length) state.welcome = this.t(names.length > 1 ? 'welcome_two' : 'welcome_one', { name: names[0], name2: names[1] });
      for (const e of m.entities.values()) {
        if (hasBox(e, now)) state.boxes.add(e.id);
        if (e.kind === 'companion' && anniversaryOf(e.since, now)) state.birthdays.add(e.id);
      }
    }
    this.newcomers = { model: m, key, lang, state };
    return state;
  }

  _newYearState(now) {
    const d = new Date(now);
    if (!this._newYearOn(d)) return { board: this.boardView, party: false, fireworks: 0, banner: 0 };
    return { board: this._countdownBoard(d), party: partyTime(d), fireworks: fireworksLevel(d), banner: isNewYearsDay(d) ? newYearOf(d) : 0 };
  }

  /**
   * How long is left to the new year, in words: before the 31st days and hours ("6 天 5 小时"), on the
   * 31st hours and minutes ("5 小时 12 分"), in its last hour minutes, in its last minute seconds ("45
   * 秒"); '' when not counting down.
   */
  _countdownText(d) {
    const ms = this._newYearOn(d) ? msToNewYear(d) : null;
    if (ms == null) return '';
    const t = this.t;
    if (!isNewYearsEve(d)) {
      const days = Math.floor(ms / 86400000);
      const h = Math.floor((ms % 86400000) / 3600000);
      const one = days === 1 ? '_one' : '';
      return h ? t('ny_left_dh' + one, { d: days, h }) : t('ny_left_d' + one, { d: days });
    }
    if (ms >= 3600000) return t('ny_left_hm', { h: Math.floor(ms / 3600000), m: Math.floor((ms % 3600000) / 60000) });
    if (ms >= 60000) return t('ny_left_m', { m: Math.floor(ms / 60000) });
    return t('ny_left_s', { s: Math.max(1, Math.ceil(ms / 1000)) });
  }

  /** From 25 to 31 December the board counts down (render.js drawCountdownBoard), today's done and errors at its foot. */
  _countdownBoard(d) {
    const b = this.boardView;
    const left = this._countdownText(d);
    if (!b || !left) return b;
    const key = `${left}|${b.counts.map((c) => c.value).join(',')}|${this.lang}`;
    if (!this.countdownView || this.countdownView.key !== key || this.countdownView.from !== b) {
      const t = this.t;
      const countdown = { title: t('ny_board_title', { year: newYearOf(d) }), big: left, foot: t('ny_board_foot', { done: b.counts[0].value, errors: b.counts[1].value }) };
      // Perhaps stuck and the cat petted today (§30) stay on the board that day too, a line of their own.
      if (b.counts[2] && b.counts[3]) countdown.foot2 = t('ny_board_foot2', { stuck: b.counts[2].value, pets: b.counts[3].value });
      this.countdownView = { key, from: b, view: { ...b, countdown } };
    }
    return this.countdownView.view;
  }

  /** The countdown in one sentence for the hover card and screen readers ("离 2027 年还有 5 小时 12 分。"); '' otherwise. */
  _countdownSay(d = new Date()) {
    const left = this._countdownText(d);
    return left ? this.t('ny_say', { year: newYearOf(d), left }) : '';
  }

  /**
   * The last ten seconds of the year in big digits in the middle of what the office shows (an overlay
   * the pointer goes through, gone again at midnight), then the new year for its first four seconds;
   * redrawn only when the number changes.
   */
  _updateCountdown(now) {
    const el = $('nyCount');
    if (!el) return;
    const d = new Date(now);
    const on = this._newYearOn(d);
    const n = on ? countdownSecond(d) || yearFlash(d) : 0;
    if (n === this.countdownShown) return;
    this.countdownShown = n;
    el.hidden = !n;
    el.classList.toggle('is-year', n > 999);
    if (!n) return;
    const buf = paintDigits(String(n), { scale: 3, shadow: '#7a4a12' });
    const c = $('nyCountDigits');
    c.width = buf.w;
    c.height = buf.h;
    c.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(buf.data), buf.w, buf.h), 0, 0);
  }

  // ── The day's summary whiteboard (今日小结) ────────────────────────────────────────────────────
  // summary.js works it out from the model; the board in the lounge (render.js) shows it in short, the
  // side panel in full, the screen reader list and the hover card in one sentence. Clicking the board,
  // or Tab to it like to a person, opens the panel.

  /** Today's summary again: on every snapshot, and every 10 s (midnight, and waits going on). */
  _updateSummary(now = Date.now()) {
    this.summary = this.model ? daySummary(this.model, now) : null;
    if (this.summary) this.summary.pets = this._petsToday(now); // the cat petted today (not in the model)
    this.boardView = this._boardView();
  }

  /** How many times the cat was petted today (the stored count with what is not saved yet). */
  _petsToday(now = Date.now()) {
    return petsToday(this._petsDemo() ? this.demoPets : this.pets, now);
  }

  _nameOf(e) {
    return e.kind === 'companion' ? e.name : e.title || this.t('untitled');
  }

  /** What the board says (render.js drawSummaryBoard): the counts, then who was busiest and who waits longest. */
  _boardView() {
    const s = this.summary;
    if (!s) return null;
    const t = this.t;
    const busy = s.busiest[0];
    const wait = s.waiting[0];
    return {
      title: t('board_title'),
      counts: [
        { label: t('board_done'), value: String(s.done.length), tone: s.done.length ? 'done' : null },
        { label: t('board_errors'), value: String(s.errors.length), tone: s.errors.length ? 'error' : null },
        { label: t('board_stuck'), value: String(s.stuck.length), tone: s.stuck.length ? 'stuck' : null },
        { label: t('board_pets'), value: String(s.pets || 0), tone: s.pets ? 'pets' : null },
      ],
      lines: [
        { label: t('board_busiest'), value: busy ? busy.name : t('board_nobody') },
        { label: t('board_waiting'), value: wait ? this._nameOf(wait.e) : t('board_nobody') },
      ],
    };
  }

  /** The day in one sentence: done and errors, who was busiest and who has waited longest. */
  _boardSay() {
    const s = this.summary;
    if (!s) return '';
    const t = this.t;
    const zh = this._l() === 'zh';
    const parts = [t(s.errors.length === 1 ? 'board_say_one' : 'board_say', { done: s.done.length, errors: s.errors.length })];
    if (s.busiest[0]) parts.push(t('board_say_busy', { name: s.busiest[0].name, n: s.busiest[0].n }));
    if (s.waiting[0]) parts.push(t('board_say_wait', { name: this._nameOf(s.waiting[0].e), d: formatDuration(s.waiting[0].ms, this._l()) }));
    if (s.stuck.length) parts.push(t('board_say_stuck', { n: s.stuck.length }));
    if (s.pets) parts.push(t('board_say_pets', { n: s.pets }));
    return parts.join(zh ? '；' : '; ') + (zh ? '。' : '.');
  }

  /** Today's date for the panel ("12 月 10 日", "Dec 10"). */
  _dayLabel(now) {
    const d = new Date(now);
    const month = this._l() === 'zh' ? d.getMonth() + 1 : ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][d.getMonth()];
    return this.t('board_date', { month, day: d.getDate() });
  }

  _boardCardHtml() {
    const t = this.t;
    const esc = (v) => this._esc(v);
    return (
      `<div class="hc-head"><span class="hc-name">${esc(t('board_title'))}</span><span class="hc-kind">${esc(t('board_kind'))}</span></div>` +
      `<div class="hc-line">${esc([this._countdownSay(), this._boardSay()].filter(Boolean).join(' '))}</div>` +
      `<div class="hc-meta">${esc(t('board_hint'))}</div>`
    );
  }

  /**
   * The whiteboard's side panel: the date, done and errors as pills, the day in one sentence, then
   * what finished, what went wrong, who was busiest and who is waiting (each person a button that
   * goes to them), and how it is counted. Nothing to open in Cindy, no look to change.
   */
  _renderBoardPanel() {
    const panel = $('sidepanel');
    const s = this.summary;
    const t = this.t;
    const l = this._l();
    const esc = (v) => this._esc(v);
    const wasHidden = panel.hidden;
    panel.hidden = false;
    const setText = (id, v) => {
      const el = $(id);
      if (el.textContent !== v) el.textContent = v;
    };
    setText('spTitle', t('board_title'));
    setText('spSub', t('board_sub', { date: this._dayLabel(s.now) }));
    setHtml($('spStatus'), `<span class="pill${s.done.length ? ' done' : ''}">${esc(t('board_done'))} ${s.done.length}</span> <span class="pill${s.errors.length ? ' error' : ''}">${esc(t('board_errors'))} ${s.errors.length}</span>`);
    setText('spSay', this._boardSay());
    // While the board counts down, a small line says when the fireworks show is (newyear.js).
    const noteKey = fireworksNoteKey(new Date(), this.prefs.newYear, this.prefs.style);
    setText('spNote', noteKey ? t(noteKey) : '');
    $('spNote').hidden = !noteKey;
    const teamName = (e) => {
      const team = e.kind === 'companion' ? null : this.model.teams.find((x) => x.id === e.teamId);
      return team ? this._teamTitle(team) : '';
    };
    const pick = (e, more) => `<button type="button" class="sp-pick" data-pick="${esc(e.id)}">${esc(truncateText(this._nameOf(e), 28))}</button>${more ? ` · ${more}` : ''}`;
    const list = (items, max, line, none, more = true) => {
      if (!items.length) return `<span class="sp-none">${esc(t(none))}</span>`;
      const shown = items.slice(0, max);
      const rest = more ? items.length - shown.length : 0;
      return '<ul class="sp-picks">' + shown.map((x) => `<li>${line(x)}</li>`).join('') + (rest > 0 ? `<li>${esc(t('more_n', { n: rest }))}</li>` : '') + '</ul>';
    };
    const rows = [];
    rows.push([t('board_f_done', { n: s.done.length }), list(s.done, 8, (e) => pick(e, esc([teamName(e), formatAgo(e.lastActivityAt, s.now, l)].filter(Boolean).join(' · '))), 'board_none_done')]);
    rows.push([t('board_f_errors', { n: s.errors.length }), list(s.errors, 6, (e) => pick(e, [esc(teamName(e)), `<span class="sp-error-text">${esc(e.usageLimit ? t('usage_limit') : truncateText(e.errorText || t('status_error'), 60))}</span>`].filter(Boolean).join(' · ')), 'board_none_errors')]);
    rows.push([t('board_f_busiest'), list(s.busiest, 3, (r) => {
      const what = esc(t(r.running ? 'board_handled_running' : 'board_handled', { n: r.n, r: r.running }));
      // A buddy goes to the buddy; a project has nobody to go to.
      return this.model.entities.has(r.teamId) ? pick(this.model.entities.get(r.teamId), what) : `${esc(truncateText(r.name, 28))} · ${what}`;
    }, 'board_none_busy', false)]); // the first three: a ranking, not a list to go through
    rows.push([t('board_f_waiting'), list(s.waiting, 5, (w) => pick(w.e, esc(t('board_waited', { d: formatDuration(w.ms, l) }))), 'board_none_waiting')]);
    rows.push([t('board_f_stuck', { n: s.stuck.length }), list(s.stuck, 5, (w) => pick(w.e, esc(t('board_quiet', { d: formatDuration(w.ms, l) }))), 'board_none_stuck')]);
    rows.push([t('board_f_pets'), esc(t('board_pets_n', { n: s.pets || 0 }))]);
    rows.push([t('board_f_how'), `<span class="sp-how">${esc(t('board_how') + (l === 'zh' ? '' : ' ') + t('board_how_more'))}</span>`]);
    setHtml($('spFields'), rows.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${v}</dd>`).join(''));
    $('spOpen').hidden = true;
    $('spLook').hidden = true;
    $('spError').hidden = true;
    this._renderAsks({ items: [] }); // the requests of the person shown before are not the board's
    this.renderer.drawBoardPortrait($('spPortrait'));
    // Said again when a number or a name changes, not as the waits go on.
    const live = $('srLive');
    const key = ['board', s.done.length, s.errors.length, s.busiest[0] ? s.busiest[0].name : '', s.waiting[0] ? s.waiting[0].e.id : '', s.stuck.length, s.pets || 0].join('|');
    if (live && live.__key !== key) {
      live.__key = key;
      live.textContent = `${t('board_title')}${l === 'zh' ? '：' : ': '}${this._boardSay()}`;
    }
    this._fitSheet(wasHidden);
  }

  // ── Custom look window (换形象) ───────────────────────────────────────────────────────────
  // A buddy's little person drawn from the owner's own character; opened from anyone else, the
  // little people of the whole area they sit in, now and later (a project, the standalone
  // conversations, another computer, a buddy's own conversations). Three ways, in this order:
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
    if (this.menuOpen) this._renderMenu(); // the library's item counts the looks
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
    $('lookKeep').addEventListener('click', () => this._keepLook());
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
    L.saveOk = false;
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
   * The template, the same for everyone: her own pictures (lookpresets.js) in the 3 or 28 poses on
   * magenta (custom.js templateFromFrames), as a PNG at 8 screen pixels per art pixel, never
   * smoothed; a data: address, so it can be dragged out. '' until she is decoded (_useLooks).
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

  /**
   * The footer: Save (a picture: into the library and on; a look picked in the library: Put on),
   * Keep in library only (a picture: into the library, nobody puts it on), Restore, the message
   * (an error, or what keeping only did).
   */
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
    const keep = $('lookKeep');
    const canKeep = !putOn && Boolean(L.result && L.result.ok);
    keep.hidden = !canKeep;
    keep.textContent = L.saving === 'keep' ? t('custom_keeping') : t('custom_keepOnly');
    keep.disabled = L.busy || Boolean(L.saving) || !canKeep;
    keep.setAttribute('aria-busy', String(L.saving === 'keep'));
    $('lookCancel').textContent = t('custom_cancel');
    const restore = $('lookRestore');
    restore.hidden = !worn;
    restore.textContent = L.saving === 'restore' ? t('custom_restoring') : t('custom_restore');
    restore.setAttribute('aria-busy', String(L.saving === 'restore'));
    const msg = $('lookSaveMsg');
    msg.hidden = !L.saveMsg;
    msg.classList.toggle('is-ok', Boolean(L.saveMsg && L.saveOk));
    msg.setAttribute('role', L.saveOk ? 'status' : 'alert');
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
    L.saveOk = false;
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

  /**
   * Keep in library only: the converted picture goes into the library under the name typed (else
   * "My look N") and nobody puts it on. The window stays open with the new look picked in the
   * library row, its preview below and Put on ready, and says it was kept (the name it has there).
   */
  async _keepLook() {
    const L = this.lookUi;
    if (!L || L.saving || L.busy || L.pick) return;
    const r = L.result;
    if (!r || !r.ok) return;
    const name = L.name.trim() || nextLookName(this.lookLibrary, this.t); // the store tidies it
    L.saving = 'keep';
    L.saveMsg = '';
    L.saveOk = false;
    L.ask = null;
    this._renderLookAsk();
    this._renderLookFoot();
    let msg = this.t('custom_saveFailed');
    try {
      const look = await encodeLook(r.frames, r.kind, { outlined: Boolean(r.outlined) });
      // Null when it cannot be kept (more than 255 colours); never handed on.
      const res = look ? await keepLook({ look, name }, this._lookKv()) : { ok: false, code: 'look' };
      if (res && res.ok) {
        await this._useLooks(res.assign, res.library);
        if (this.lookUi !== L) return;
        const entry = this.lookLibrary[res.ref.slice(LIBRARY_REF.length)];
        L.saving = false;
        this.lookJob++; // nothing still being read takes its place
        L.result = null;
        L.fileName = '';
        L.name = '';
        L.pick = res.ref;
        L.saveOk = true;
        L.saveMsg = this.t('custom_kept', { name: (entry && entry.n) || name });
        $('lookManual').open = false;
        this._renderLookLib();
        this._renderLookPick();
        this._renderLookFile();
        this._renderLookResult();
        this._renderLookFoot();
        this._say(L.saveMsg);
        this._lookReveal($('lookLibList'), 'nearest');
        return;
      }
      if (res && res.code === 'budget') msg = budgetText(res, this.t, LOOKS_BUDGET);
    } catch (_) { /* said below */ }
    if (this.lookUi !== L) return;
    L.saving = false;
    L.saveOk = false;
    L.saveMsg = msg;
    this._renderLookFoot();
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
    L.saveOk = false;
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
    L.saveOk = false;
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

  // ── The look library (More → 形象库) ────────────────────────────────────────────────────────
  // Every look: the ones that come with the plugin, then the owner's, newest first; each with its front picture, name, kind and who wears it now.
  // The owner's own can be renamed (in place) and deleted (asked first, here; refused while anyone
  // wears it, saying who). Nothing is put on from here: that is done from someone's card, and the
  // window says so.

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
      else if (b.dataset.role === 'setMe') this._gallerySetMe(x, true);
      else if (b.dataset.role === 'unsetMe') this._gallerySetMe(x, false);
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
    const back = [$('moreToggle'), this.galleryReturn, this.canvas].find((el) => el && el.isConnected && !el.disabled && el !== document.body && el.getClientRects().length);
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
    const sig = JSON.stringify([th.floor, th.outline, this.lang, tiles.map((x, i) => { const o = this._lookOf(x.ref); return [x.ref, x.name, x.kind, who[i], o ? o.rev : '']; }), G.ask, G.deleting, G.rename && [G.rename.id, G.rename.saving, G.rename.error], this._lookWorn(ME_LOOK), G.meSaving]);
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
    const ask = !x.preset && G.ask && G.ask.id === x.id ? G.ask : null;
    if (ask) info.append(this._galleryAsk(x, ask, who, i));
    else {
      const actions = make('div', 'gallery-actions');
      // "Set as me": the owner in their own office wears this look.
      const mine = this._lookWorn(ME_LOOK) === x.ref;
      const me = make('button', 'secondary is-small', t(mine ? 'custom_lib_unsetMe' : 'custom_lib_setMe'));
      me.type = 'button';
      me.dataset.ref = x.ref;
      me.dataset.role = mine ? 'unsetMe' : 'setMe';
      me.setAttribute('aria-label', t(mine ? 'custom_lib_unsetMe_label' : 'custom_lib_setMe_label', { name: x.name }));
      me.disabled = Boolean(G.meSaving);
      actions.append(me);
      if (!x.preset) {
        const del = make('button', 'secondary is-small look-danger', t('custom_lib_deleteYes'));
        del.type = 'button';
        del.dataset.ref = x.ref;
        del.dataset.role = 'delete';
        del.setAttribute('aria-label', t('custom_lib_delete', { name: x.name }));
        actions.append(del);
      }
      info.append(actions);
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

  /**
   * "Set as me" (on) or "Not me" (off) on a card: the owner in their own office (layout.js placeMe)
   * wears this look, or the plain little person again. Kept with everyone's looks under ME_LOOK, in
   * /kv under the lock the plugin's pages share (through the plugin's tool in the title-bar view),
   * this page's own storage in the preview; the library then counts the owner among those wearing it.
   */
  async _gallerySetMe(x, on) {
    const G = this.galleryUi;
    if (!G || G.meSaving) return;
    const t = this.t;
    G.meSaving = true;
    this._renderGallery();
    let r = null;
    try {
      r = await saveLook(ME_LOOK, on ? { ref: x.ref } : null, this._lookKv());
    } catch (_) { r = null; }
    if (r && r.ok) await this._useLooks(r.assign, r.library);
    if (this.galleryUi !== G) return;
    G.meSaving = false;
    this._renderGallery();
    if (r && r.ok) this._galleryNote(on ? t('custom_lib_meSet', { name: x.name }) : t('custom_lib_meUnset'));
    else this._galleryNote(r && r.code === 'budget' ? budgetText(r, t, LOOKS_BUDGET) : t('custom_lib_meFailed'));
    this._galleryFocus(x.ref, ['unsetMe', 'setMe']);
  }

  _galleryNote(s) {
    const el = $('galleryNote');
    clearTimeout(this.galleryNoteTimer);
    el.textContent = s;
    this.galleryNoteTimer = setTimeout(() => { el.textContent = ''; }, 4000);
  }

  // ── The group photo (More → 拍合影; photo.js) ──────────────────────────────────────────────
  // A window over the page, like the look library: the photo as it was taken, what it shows, where
  // it went and how to save it as a file. Full page: the logic page keeps it in Cindy's media library;
  // a click on it (or Open in viewer) opens Cindy's own viewer, which has Save As, and a right click
  // on it has Cindy's download and copy (Cindy 0.1.168: previewGate.ts, ghostPanelBody.tsx). Title-bar
  // view: kept the same way through office_view, saved with Cindy's save dialog (app.downloadFile).
  // The preview without Cindy only shows it.

  _bindPhoto() {
    $('photoClose').addEventListener('click', () => this._closePhoto());
    $('photoDone').addEventListener('click', () => this._closePhoto());
    $('photoAgain').addEventListener('click', () => this._takePhoto());
    $('photoSave').addEventListener('click', () => this._savePhoto());
    $('photoNamesToggle').addEventListener('change', (ev) => this._setPhotoNames(ev.target.checked));
    // The kept picture did not load from the media library: the one taken stays on show.
    $('photoImg').addEventListener('error', () => {
      const P = this.photoUi;
      if (!P || !P.kept || P.mediaBroken) return;
      P.mediaBroken = true;
      this._renderPhoto();
    });
    // Esc closes it; Tab goes round inside.
    document.addEventListener('keydown', (ev) => {
      if (!this.photoOpen) return;
      if (ev.key === 'Escape') {
        if (ev.isComposing) return;
        ev.preventDefault();
        ev.stopPropagation();
        this._closePhoto();
      } else if (ev.key === 'Tab') this._lookTrap(ev, $('photoDialog'));
    }, true);
    document.addEventListener('focusin', (ev) => {
      if (!this.photoOpen || $('photoLayer').contains(ev.target)) return;
      const first = this._lookFocusables($('photoDialog'))[0];
      if (first) first.focus();
    });
  }

  _openPhoto() {
    if (this.photoOpen || this.reportOpen || this.galleryOpen || this.lookOpen || !this.layout || !this.office) return;
    this._hideTip();
    this._hideLabelTip();
    this._closeStyleNews();
    this._closeMenu(false);
    this._setHover(null);
    this.photoReturn = document.activeElement;
    this.photoOpen = true;
    $('photoLayer').hidden = false;
    $('app').inert = true;
    $('photoBody').scrollTop = 0;
    this._takePhoto();
    $('photoClose').focus();
  }

  _closePhoto() {
    if (!this.photoOpen) return;
    this.photoOpen = false;
    this.photoUi = null;
    this.photoSeq = (this.photoSeq || 0) + 1; // a photo still being taken or kept is no longer shown
    $('photoLayer').hidden = true;
    $('app').inert = false;
    const img = $('photoImg');
    img.hidden = true;
    img.removeAttribute('src');
    $('photoFrame').removeAttribute('href');
    const back = [$('moreToggle'), this.photoReturn, this.canvas].find((el) => el && el.isConnected && !el.disabled && el !== document.body && el.getClientRects().length);
    this.photoReturn = null;
    if (back) back.focus({ preventScroll: true });
  }

  /**
   * Take the photo of the office as it was last drawn, show it, and (in Cindy) have it kept in the
   * media library. Twice as many pixels as the office's art when that fits what Cindy takes at once
   * (PHOTO_MAX_BYTES), else at the art's own size. It is taken twice in the same instant, without and
   * with name plates: the switch only shows the other one, and the one kept is always the one on show
   * (_keepPhoto).
   */
  async _takePhoto() {
    if (!this.photoOpen || !this.layout || !this.office) return;
    const seq = (this.photoSeq = (this.photoSeq || 0) + 1);
    const P = (this.photoUi = { busy: 'taking', error: '', note: '', shots: null, view: this.prefs.photoNames ? 'names' : 'plain', kept: null, keeping: false, swapped: false, saving: false });
    this._renderPhoto();
    await afterPaint();
    if (seq !== this.photoSeq) return;
    const date = new Date();
    let shots = null;
    try {
      shots = await this._photoBytes(date);
    } catch (_) {
      shots = null;
    }
    if (seq !== this.photoSeq) return;
    P.busy = null;
    if (!shots) {
      P.error = this.t('photo_failed');
      this._renderPhoto();
      return;
    }
    Object.assign(P, { shots, date, fileName: photoFileName(date, this._l()) });
    this._renderPhoto();
    this._keepPhoto();
  }

  /** The photo on show: { bytes, b64, w, h, factor, tooBig? } without or with names (the switch). */
  _photoShown() {
    const P = this.photoUi;
    return P && P.shots ? P.shots[P.view] : null;
  }

  /**
   * Have the photo on show kept in Cindy's media library (not in the preview), in place of the one of
   * this shot kept before (the switch flipped): the logic page keeps the new one, then lets the old
   * one go (`replaces`), so a shot leaves one photo there however often the switch is flipped. One
   * at a time; flipped again meanwhile, the one then on show follows.
   */
  async _keepPhoto() {
    const P = this.photoUi;
    const shot = this._photoShown();
    if (!shot || this.mode === 'standalone' || P.keeping || (P.kept && P.kept.view === P.view)) return;
    const t = this.t;
    if (shot.tooBig) {
      P.error = t('photo_tooBig', { mb: (PHOTO_MAX_BYTES / 1e6).toFixed(1) });
      this._renderPhoto();
      return;
    }
    const seq = this.photoSeq;
    const view = P.view;
    const replaces = P.kept ? P.kept.hash : undefined;
    P.keeping = true;
    P.busy = 'saving';
    P.error = '';
    this._renderPhoto();
    let r;
    if (this.mode === 'app') {
      try {
        const d = await photoViaTool(this.host, shot.b64, P.fileName, replaces, this.bridge && this.bridge.viewId);
        r = { ok: true, hash: d.hash, link: d.link };
      } catch (e) {
        r = { ok: false, error: (e && e.code) || 'TOOL_FAILED' };
      }
    } else {
      r = this.bridge ? await this.bridge.request('photo', { data: shot.b64, fileName: P.fileName, ...(replaces ? { replaces } : {}) }, 60000) : { ok: false, error: 'NO_BRIDGE' };
    }
    P.keeping = false;
    if (seq !== this.photoSeq || this.photoUi !== P) return;
    P.busy = null;
    if (r && r.ok && typeof r.hash === 'string' && /^[0-9a-f]{64}$/.test(r.hash)) {
      P.kept = { view, hash: r.hash, link: r.link || null };
      P.mediaBroken = false;
    } else P.error = t('photo_saveFailed', { why: (r && (r.message || r.error)) || '?' });
    this._renderPhoto();
    if (P.view !== view && !P.error) this._keepPhoto(); // flipped while it was being kept
  }

  /** The 「显示名字」 switch: remembered for the next photo; the photo on show (and kept) follows at once. */
  _setPhotoNames(on) {
    this.prefs.photoNames = Boolean(on);
    this._savePrefs('photoNames');
    const P = this.photoUi;
    if (!P) return;
    P.view = on ? 'names' : 'plain';
    if (P.shots) P.swapped = true;
    P.note = '';
    this._renderPhoto();
    this._keepPhoto();
  }

  /**
   * The photo's PNGs, without and with name plates, drawn in the same instant: { plain, names }, each
   * { bytes, b64, w, h, factor }, at photoFactor's scale, or at 1 when either is over what Cindy takes
   * at once; marked tooBig when even that is (the preview takes any size).
   */
  async _photoBytes(date) {
    const state = this.renderer.lastState;
    if (!state) return null;
    const layout = this._photoLayout();
    const factors = [...new Set([photoFactor(layout), 1])];
    let shots = null;
    for (const factor of factors) {
      // Both drawn before either is encoded: the office moves on while a PNG is being made.
      const drawn = ['plain', 'names'].map((view) => {
        const canvas = document.createElement('canvas');
        return { view, canvas, size: renderPhoto(canvas, { layout, from: this.renderer, state, date, factor, names: view === 'names' }) };
      });
      shots = {};
      for (const d of drawn) shots[d.view] = { bytes: await photoPng(d.canvas), w: d.size.w, h: d.size.h, factor: d.size.factor };
      if (this.mode === 'standalone' || Object.values(shots).every((x) => x.bytes.length <= PHOTO_MAX_BYTES)) break;
    }
    for (const shot of Object.values(shots)) {
      shot.b64 = toBase64(shot.bytes);
      if (this.mode !== 'standalone' && shot.bytes.length > PHOTO_MAX_BYTES) shot.tooBig = true;
    }
    return shots;
  }

  /**
   * The floor plan the photo is taken of: the office as tall as what is in it. On screen the building
   * reaches the bottom of the window (open floor added above the entrance); the photo leaves that
   * floor out, so it frames the people and their areas the same in any window. The same seats, so
   * everyone is where they are on screen; anything else changed, the plan on screen.
   */
  _photoLayout() {
    const L = this.layout;
    if (!L || !(L.h > L.baseH) || !this.model) return L;
    const plain = buildLayout(this.model.teams, this.widthTiles, new Map(this.seatMemory), { entities: this.model.entities, order: this._order(), style: this.prefs.style, standaloneAt: this.prefs.standaloneAt, me: true, bowl: true });
    return plain.h === L.baseH && sameSeats(L, plain) ? plain : L;
  }

  /** The photo window as the photo stands: being taken, kept (or not), saved as a file (title-bar view). */
  _renderPhoto() {
    const P = this.photoUi;
    if (!P) return;
    const t = this.t;
    const text = (id, s) => {
      const el = $(id);
      if (el.textContent !== s) el.textContent = s;
    };
    const shot = this._photoShown();
    // Kept, and the photo on show is the one kept.
    const kept = P.kept && P.kept.view === P.view ? P.kept : null;
    text('photoTitle', t('photo_title'));
    $('photoClose').setAttribute('aria-label', t('a11y_close'));
    text('photoMeta', P.date && shot ? t('photo_meta', { date: photoDate(P.date), w: shot.w, h: shot.h }) : '');
    text('photoNames', t('photo_names'));
    const toggle = $('photoNamesToggle');
    toggle.checked = P.view === 'names';
    text('photoNamesLabel', t('photo_namesToggle'));
    // Full page, once kept: the picture from the media library, opening Cindy's viewer when clicked
    // (and Cindy's own right-click menu on it).
    const viewer = this.mode === 'plugin' && kept ? `/preview/${kept.hash}.png` : '';
    const img = $('photoImg');
    const src = this.mode === 'plugin' && kept && !P.mediaBroken ? `/media/${kept.hash}.png` : shot ? 'data:image/png;base64,' + shot.b64 : '';
    if (src && img.getAttribute('src') !== src) img.setAttribute('src', src);
    img.hidden = !src;
    img.alt = P.date ? t(P.view === 'names' ? 'photo_altNames' : 'photo_alt', { date: photoDate(P.date) }) : '';
    const frame = $('photoFrame');
    if (viewer) frame.setAttribute('href', viewer);
    else frame.removeAttribute('href');
    const open = $('photoOpen');
    open.hidden = !viewer;
    if (viewer) open.setAttribute('href', viewer);
    else open.removeAttribute('href');
    text('photoOpen', t('photo_open'));
    const save = $('photoSave');
    save.hidden = !(this.mode === 'app' && shot && !shot.tooBig);
    save.disabled = Boolean(P.busy || P.saving);
    text('photoSave', t('photo_save'));
    const again = $('photoAgain');
    again.disabled = Boolean(P.busy === 'taking' || P.saving);
    text('photoAgain', t('photo_again'));
    text('photoDone', t('photo_done'));
    const state = $('photoState');
    let said = P.busy === 'taking' ? t('photo_taking') : P.busy === 'saving' ? t('photo_saving') : P.error ? P.error : this.mode === 'standalone' ? t('photo_preview') : kept ? t(this.mode === 'app' ? 'photo_saved_app' : 'photo_saved_page') : '';
    // Flipped the switch: only the photo on show is in the media library.
    if (kept && P.swapped && !P.busy && !P.error) said += ' ' + t('photo_keptOne');
    text('photoState', [said, P.note].filter(Boolean).join(' '));
    state.classList.toggle('is-error', Boolean(P.error) && !P.busy);
  }

  /** Title-bar view: save the photo on show as a file where the owner says (Cindy's save dialog). */
  async _savePhoto() {
    const P = this.photoUi;
    const shot = this._photoShown();
    if (!P || !shot || P.busy || P.saving || this.mode !== 'app') return;
    const t = this.t;
    const kept = P.kept && P.kept.view === P.view ? P.kept : null;
    P.saving = true;
    P.note = '';
    this._renderPhoto();
    let saved = null;
    try {
      saved = await savePhotoFile(this.host, { link: kept && kept.link, data: shot.b64, fileName: P.fileName });
    } catch (_) {
      saved = null;
    }
    if (this.photoUi !== P) return;
    P.saving = false;
    P.note = saved === true ? t('photo_savedFile') : saved === false ? '' : t('photo_saveFileFailed');
    this._renderPhoto();
  }

  // ── The year in review (More → 「2026 年度报告」; report.js) ──────────────────────────────────
  // A window over the page like the group photo's: one page at a time (Previous / Next, ← →, Page Up /
  // Down, Home / End), the office's group photo as the last page, taken as the window opens the way
  // the group photo is (and again before it is saved). Opening it keeps nothing anywhere: only Save as
  // image puts every page on one sheet and has it kept as the group photo is (full page: by the logic
  // page, then Cindy's viewer; title-bar view: through office_view, then Cindy's save dialog; the
  // preview only shows it). The numbers are read once, as it opens (model.stats), so what is saved is
  // what was read; while this year's are still being counted the cover says so, and the pages come
  // when they do.

  _bindReport() {
    $('reportClose').addEventListener('click', () => this._closeReport());
    $('reportDone').addEventListener('click', () => this._closeReport());
    $('reportPrev').addEventListener('click', () => this._reportFlip(-1));
    $('reportNext').addEventListener('click', () => this._reportFlip(1));
    $('reportSave').addEventListener('click', () => this._saveReport());
    $('reportSaveFile').addEventListener('click', () => this._saveReportFile());
    // The kept picture did not load from the media library: the one made stays on show.
    $('reportImg').addEventListener('error', () => {
      const R = this.reportUi;
      if (!R || !R.saved || R.mediaBroken) return;
      R.mediaBroken = true;
      this._renderReport();
    });
    // A page turn done: the page under the new one goes.
    $('reportPage').addEventListener('animationend', () => {
      $('reportUnder').hidden = true;
      $('reportPage').classList.remove('is-next', 'is-prev');
    });
    // Esc closes; Tab goes round inside; the arrows (and Page Up / Down, Home, End) turn the pages.
    document.addEventListener('keydown', (ev) => {
      if (!this.reportOpen) return;
      if (ev.key === 'Escape') {
        if (ev.isComposing) return;
        ev.preventDefault();
        ev.stopPropagation();
        this._closeReport();
      } else if (ev.key === 'Tab') this._lookTrap(ev, $('reportDialog'));
      else if (!ev.altKey && !ev.ctrlKey && !ev.metaKey && !ev.shiftKey) {
        const R = this.reportUi;
        const to = R ? { ArrowLeft: R.at - 1, ArrowRight: R.at + 1, PageUp: R.at - 1, PageDown: R.at + 1, Home: 0, End: R.pages.length - 1 }[ev.key] : undefined;
        if (to === undefined) return;
        ev.preventDefault();
        this._reportGo(to);
      }
    }, true);
    document.addEventListener('focusin', (ev) => {
      if (!this.reportOpen || $('reportLayer').contains(ev.target)) return;
      const first = this._lookFocusables($('reportDialog'))[0];
      if (first) first.focus();
    });
    // The page fits the stage at a whole number of device pixels per art pixel: fitted again when the
    // stage changes size (the window, the sidebar) or the screen does.
    const refit = () => {
      if (this.reportOpen) this._renderReportPage();
    };
    if (window.ResizeObserver) new ResizeObserver(refit).observe($('reportStage'));
    window.addEventListener('resize', refit);
  }

  _openReport() {
    if (this.reportOpen || this.photoOpen || this.galleryOpen || this.lookOpen) return;
    this._hideTip();
    this._hideLabelTip();
    this._closeStyleNews();
    this._closeMenu(false);
    this._setHover(null);
    const date = new Date();
    this.reportReturn = document.activeElement;
    this.reportOpen = true;
    this.reportSeq = (this.reportSeq || 0) + 1;
    // The photo can be taken once the office has been drawn (as the group photo's window takes it).
    const canPhoto = Boolean(this.renderer && this.renderer.lastState && this.layout);
    const R = (this.reportUi = { year: reportYear(date), date, report: null, state: null, pages: [], at: 0, figure: null, photo: null, photoPending: canPhoto, busy: null, saving: false, error: '', note: '', saved: null });
    this._reportRead();
    $('reportLayer').hidden = false;
    $('app').inert = true;
    this._renderReport();
    this._renderReportPage();
    (R.pages.length > 1 ? $('reportNext') : $('reportClose')).focus();
    if (canPhoto) this._takeReportPhoto();
    this._checkReport();
  }

  /**
   * Have the sessions this report names by their title looked at again in the session list as it is
   * now (a conversation deleted or hidden since the last read must not end up in a saved report): as
   * the report opens, when its numbers come in, and again right
   * before it is saved. Save as image waits until it is done (R.checking). The pages follow what
   * comes back, and when that changed them, so does the group photo (it shows task titles too: taken
   * again from the office as it is now) and nothing made from the pages before is
   * kept. Resolves to true when checked, false when it could not be (the report is
   * then not saved). With demo data or in the preview there is nothing to check.
   */
  async _checkReport() {
    const R = this.reportUi;
    if (!R) return false;
    if (this.mode === 'standalone' || this.prefs.demo || !this.bridge || !R.report) return true;
    R.checking = true;
    this._renderReport();
    const r = await this.bridge.request('report-check', { year: R.year }, 30000);
    if (this.reportUi !== R) return false;
    R.checking = false;
    if (!r || r.ok !== true) {
      R.error = this.t('report_checkFailed');
      this._renderReport();
      return false;
    }
    if (R.error === this.t('report_checkFailed')) R.error = '';
    const report = r.report ? cleanReport(r.report) : null;
    if (JSON.stringify(report) !== JSON.stringify(R.report)) {
      // A titled conversation went, or got a new title: the pages as the list is now, the photo as
      // the office is now (one still to be taken just after the window opened is taken from it then).
      R.report = report;
      this._retakeReportPhoto();
      const at = R.at;
      R.pages = reportPages(R.report, { year: R.year, state: R.state, photo: Boolean(R.photo || R.photoPending) });
      R.at = Math.min(at, R.pages.length - 1);
      R.changed = true;
      this._renderReportPage();
    }
    this._renderReport();
    return true;
  }

  /** This year's numbers as the model has them now, and the pages they make (the cover alone while there are none). */
  _reportRead() {
    const R = this.reportUi;
    const stats = this.model ? this.model.stats : null;
    R.report = (stats && stats.reports.get(R.year)) || null;
    // No snapshot yet: still loading, like numbers still being counted.
    R.state = stats ? stats.state : this.model ? null : 'loading';
    const top = R.report && R.report.buddies[0];
    R.figure = top ? this._reportFigure(top.id) : null;
    R.pages = reportPages(R.report, { year: R.year, state: R.state, photo: Boolean(R.photo || R.photoPending) });
    R.at = Math.min(R.at, R.pages.length - 1);
  }

  /** The numbers came in (or could not be counted) while the window was open on a cover saying they were not there yet. */
  _reportRefresh() {
    const R = this.reportUi;
    if (!R || R.report || R.busy || R.b64) return;
    const stats = this.model ? this.model.stats : null;
    if (!(stats && stats.reports.get(R.year)) && (stats ? stats.state : this.model ? null : 'loading') === R.state) return;
    this._reportRead();
    this._renderReport();
    this._renderReportPage();
    this._checkReport();
  }

  /**
   * The buddy found most often, as the office draws them (their own look too, and the Santa hat or the
   * red scarf when the office has them on), standing, for the buddy page; null when they are not in
   * the office.
   */
  _reportFigure(id) {
    const e = this.model ? this.model.entities.get(`companion:${id}`) : null;
    if (!e || !this.renderer || !this.renderer.theme) return null;
    try {
      return this.renderer.charSprite({ ...e, status: 'idle' }, 'stand', 'down', 0, this._xmasOn(), this._springOn());
    } catch (_) {
      return null;
    }
  }

  /** The last page's group photo, taken just after the window shows: the office as last drawn. */
  async _takeReportPhoto() {
    const seq = this.reportSeq;
    await afterPaint();
    const R = this.reportUi;
    if (seq !== this.reportSeq || !R) return;
    let photo = null;
    try {
      photo = this._reportPhoto(R.date);
    } catch (_) {
      photo = null;
    }
    if (seq !== this.reportSeq) return;
    R.photo = photo;
    R.photoPending = false;
    if (!photo) {
      // No photo after all: no last page (and the cover no longer lists it).
      R.pages = R.pages.filter((p) => p.kind !== 'photo');
      R.at = Math.min(R.at, R.pages.length - 1);
    }
    this._renderReport();
    this._renderReportPage();
  }

  /**
   * The group photo exactly as the group photo's window takes it (_photoBytes): the office at its own
   * height (_photoLayout), at photoFactor's scale. { canvas, w, h, date }, null before the office is drawn.
   */
  _reportPhoto(date) {
    const state = this.renderer && this.renderer.lastState;
    if (!state || !this.layout) return null;
    const layout = this._photoLayout();
    const canvas = document.createElement('canvas');
    const size = renderPhoto(canvas, { layout, from: this.renderer, state, date, factor: photoFactor(layout) });
    return { canvas, w: size.w, h: size.h, date };
  }

  /**
   * The last page's group photo taken again, from the office as it is now (it shows task titles on
   * name tags, so the one taken as the window opened may show a
   * conversation deleted or hidden since): when the check changed the report, and right before the
   * picture to save is made. What was made from the pages before goes either way. A report with no
   * photo (none could be taken, or the first is still to come: it is taken from the office as it is
   * then) stays so; one that cannot be taken now takes its page with it rather than keep the old one.
   */
  _retakeReportPhoto() {
    const R = this.reportUi;
    this._dropReportImage();
    if (!R.photo) return;
    let photo = null;
    try {
      photo = this._reportPhoto(R.date);
    } catch (_) {
      photo = null;
    }
    R.photo = photo;
    if (!photo) {
      R.pages = R.pages.filter((p) => p.kind !== 'photo');
      R.at = Math.min(R.at, R.pages.length - 1);
    }
  }

  /**
   * The picture made from the pages (the sheet's PNG, as base64 and as shown) dropped once the pages
   * or their photo changed: what is saved is made again from them as they are (_reportFresh), never
   * one made before the latest check.
   */
  _dropReportImage() {
    Object.assign(this.reportUi, { b64: null, w: 0, h: 0, src: '' });
  }

  _closeReport() {
    if (!this.reportOpen) return;
    this.reportOpen = false;
    this.reportUi = null;
    this.reportSeq = (this.reportSeq || 0) + 1; // a photo or a picture still being made is no longer shown
    $('reportLayer').hidden = true;
    $('app').inert = false;
    $('reportImg').removeAttribute('src');
    $('reportFrame').removeAttribute('href');
    $('reportFrame').hidden = true;
    $('reportOpen').removeAttribute('href');
    for (const id of ['reportPage', 'reportUnder']) {
      // The pages' pixels go with the window.
      const c = $(id);
      c.classList.remove('is-next', 'is-prev');
      c.width = 0;
      c.height = 0;
    }
    $('reportUnder').hidden = true;
    $('reportText').textContent = '';
    $('reportLive').textContent = '';
    const back = [$('moreToggle'), this.reportReturn, this.canvas].find((el) => el && el.isConnected && !el.disabled && el !== document.body && el.getClientRects().length);
    this.reportReturn = null;
    if (back) back.focus({ preventScroll: true });
  }

  _reportFlip(d) {
    const R = this.reportUi;
    if (R) this._reportGo(R.at + d);
  }

  /** Turn to page `to` (kept within the pages): the page drawn, and said for screen readers. */
  _reportGo(to) {
    const R = this.reportUi;
    if (!R) return;
    const at = Math.max(0, Math.min(R.pages.length - 1, to));
    if (at === R.at) return;
    const dir = at > R.at ? 1 : -1;
    R.at = at;
    this._renderReport();
    const words = this._renderReportPage(dir);
    if (words) $('reportLive').textContent = `${this.t('report_pageOf', { i: at + 1, n: R.pages.length })}${this._l() === 'en' ? '. ' : '。'}${words.alt}`;
  }

  /** What a page is drawn with (report.js), `k` device pixels per art pixel. */
  _reportCtx(k) {
    const R = this.reportUi;
    return { t: this.t, lang: this._l(), year: R.year, date: R.date, pages: R.pages, count: R.pages.length, photo: R.photo, figure: R.figure, k };
  }

  /**
   * The page shown, at the largest whole number of device pixels per art pixel the stage takes
   * (report.js reportScale), its words beside it for screen readers. `dir` (1 forward, -1 back): a
   * page turn, the new page wiped in over the one before (not with reduced motion). Returns the
   * page's words.
   */
  _renderReportPage(dir = 0) {
    const R = this.reportUi;
    const page = R && R.pages[R.at];
    if (!page) return null;
    const stage = $('reportStage');
    const canvas = $('reportPage');
    const under = $('reportUnder');
    const dpr = window.devicePixelRatio || 1;
    const pad = 16; // the stage's padding, both sides together
    const k = reportScale(stage.clientWidth - pad, stage.clientHeight - pad, dpr);
    const turn = Boolean(dir) && !this.reducedMotion && canvas.width > 0 && canvas.height > 0;
    if (turn) {
      under.width = canvas.width;
      under.height = canvas.height;
      under.style.width = canvas.style.width;
      under.style.height = canvas.style.height;
      under.getContext('2d').drawImage(canvas, 0, 0);
      under.hidden = false;
    }
    const words = renderReportPage(canvas, page, { ...this._reportCtx(k), index: R.at + 1 });
    canvas.style.width = `${(REPORT_PAGE_W * k) / dpr}px`;
    canvas.style.height = `${(REPORT_PAGE_H * k) / dpr}px`;
    const label = $('reportText');
    if (label.textContent !== words.alt) label.textContent = words.alt;
    canvas.classList.remove('is-next', 'is-prev');
    if (turn) {
      void canvas.offsetWidth; // so the animation starts again on a quick second turn
      canvas.classList.add(dir > 0 ? 'is-next' : 'is-prev');
    } else under.hidden = true;
    return words;
  }

  /** The window around the page: its title, Previous / Next and where we are, the warning, what saving did, the buttons. */
  _renderReport() {
    const R = this.reportUi;
    if (!R) return;
    const t = this.t;
    const text = (id, s) => {
      const el = $(id);
      if (el.textContent !== s) el.textContent = s;
    };
    const n = R.pages.length;
    text('reportTitle', t('report_title', { year: R.year }));
    const meta = yearOver(R.year, R.date) ? 'report_meta' : 'report_meta_sofar';
    text('reportMeta', t(n === 1 ? `${meta}_one` : meta, { n }));
    $('reportClose').setAttribute('aria-label', t('a11y_close'));
    text('reportPrevText', t('report_prev'));
    text('reportNextText', t('report_next'));
    // At either end the button stays where it is (focus too), only saying it does nothing there.
    $('reportPrev').setAttribute('aria-disabled', String(R.at <= 0));
    $('reportNext').setAttribute('aria-disabled', String(R.at >= n - 1));
    text('reportCount', `${R.at + 1} / ${n}`);
    text('reportNames', t('report_names'));
    // The picture once made; in the full page, once kept, from the media library, opening Cindy's viewer.
    const viewer = this.mode === 'plugin' && R.saved ? `/preview/${R.saved.hash}.png` : '';
    const src = this.mode === 'plugin' && R.saved && !R.mediaBroken ? `/media/${R.saved.hash}.png` : R.src || '';
    const img = $('reportImg');
    if (src && img.getAttribute('src') !== src) img.setAttribute('src', src);
    else if (!src) img.removeAttribute('src');
    img.alt = src ? t('report_imgAlt', { year: R.year }) : '';
    const frame = $('reportFrame');
    frame.hidden = !src;
    if (viewer) frame.setAttribute('href', viewer);
    else frame.removeAttribute('href');
    const open = $('reportOpen');
    open.hidden = !viewer;
    if (viewer) open.setAttribute('href', viewer);
    else open.removeAttribute('href');
    text('reportOpen', t('photo_open'));
    const busy = Boolean(R.busy || R.saving);
    // Asked for once: kept (or, in the preview, shown), the button goes; failed, it stays to try again.
    const save = $('reportSave');
    save.hidden = Boolean(R.saved) || (this.mode === 'standalone' && Boolean(R.src));
    save.disabled = busy || R.photoPending || Boolean(R.checking);
    text('reportSave', t('report_save'));
    const file = $('reportSaveFile');
    file.hidden = !(this.mode === 'app' && R.b64);
    file.disabled = busy;
    text('reportSaveFile', t('photo_save'));
    text('reportDone', t('photo_done'));
    const said = R.busy === 'checking' || (R.checking && !R.busy) ? t('report_checking') : R.busy === 'making' ? t('report_making') : R.busy === 'saving' ? t('report_saving') : R.error ? R.error : this.mode === 'standalone' && R.src ? t('report_preview') : R.saved ? t(this.mode === 'app' ? 'report_saved_app' : 'report_saved_page') : '';
    const line = [said, R.note].filter(Boolean).join(' ');
    text('reportState', line);
    $('reportState').classList.toggle('is-error', Boolean(R.error) && !R.busy);
    $('reportSaved').classList.toggle('is-empty', !line && !src);
  }

  /**
   * Save as image: every page on one sheet, kept the way the group photo is (only now: opening the
   * window kept nothing). The full page hands it to the logic page; the title-bar view to office_view;
   * the preview only shows it.
   */
  async _saveReport() {
    const R = this.reportUi;
    if (!R || R.busy || R.saving || R.saved || R.photoPending || R.checking) return;
    const seq = this.reportSeq;
    const shot = await this._reportFresh(seq);
    if (!shot || seq !== this.reportSeq) return;
    const t = this.t;
    R.busy = this.mode === 'standalone' ? null : 'saving';
    this._renderReport();
    if (this.mode === 'standalone') {
      this._reportRefocus();
      return;
    }
    let r;
    if (this.mode === 'app') {
      try {
        const d = await photoViaTool(this.host, shot.b64, R.fileName);
        r = { ok: true, hash: d.hash, link: d.link };
      } catch (e) {
        r = { ok: false, error: (e && e.code) || 'TOOL_FAILED' };
      }
    } else {
      r = this.bridge ? await this.bridge.request('photo', { data: shot.b64, fileName: R.fileName }, 60000) : { ok: false, error: 'NO_BRIDGE' };
    }
    if (seq !== this.reportSeq) return;
    R.busy = null;
    if (r && r.ok && typeof r.hash === 'string' && /^[0-9a-f]{64}$/.test(r.hash)) R.saved = { hash: r.hash, link: r.link || null };
    else R.error = t('report_saveFailed', { why: (r && (r.message || r.error)) || '?' });
    this._renderReport();
    this._reportRefocus();
  }

  /**
   * The picture to save, made only now: nothing made before the latest check is saved. The titled conversations are looked at again: a conversation deleted or hidden
   * meanwhile stays out, and when that changed the pages they are shown first (the owner saves what
   * they have seen) and nothing is made. Then the group photo is taken again from the office as it
   * is now and every page goes on one sheet, which takes the place of any made before (R.b64, R.src).
   * Resolves to the sheet (_reportBytes), or null when it stopped (R.error or R.note says why, or
   * the window closed).
   */
  async _reportFresh(seq) {
    const R = this.reportUi;
    Object.assign(R, { busy: 'checking', error: '', note: '', changed: false });
    this._renderReport();
    const checked = await this._checkReport();
    if (seq !== this.reportSeq) return null;
    if (!checked || R.changed) {
      R.busy = null;
      if (checked) R.note = this.t('report_changed');
      this._renderReport();
      this._reportRefocus();
      return null;
    }
    Object.assign(R, { busy: 'making', error: '', note: '' });
    this._renderReport();
    await afterPaint();
    if (seq !== this.reportSeq) return null;
    this._retakeReportPhoto();
    this._renderReport();
    this._renderReportPage();
    let shot = null;
    try {
      shot = await this._reportBytes();
    } catch (_) {
      shot = null;
    }
    if (seq !== this.reportSeq) return null;
    const t = this.t;
    if (!shot || shot.tooBig) {
      R.busy = null;
      R.error = shot && shot.tooBig ? t('report_tooBig', { mb: (PHOTO_MAX_BYTES / 1e6).toFixed(1) }) : t('report_failed');
      this._renderReport();
      this._reportRefocus();
      return null;
    }
    Object.assign(R, { b64: shot.b64, w: shot.w, h: shot.h, fileName: reportFileName(R.year, this._l()), src: 'data:image/png;base64,' + shot.b64 });
    return shot;
  }

  /**
   * The sheet as PNG: { bytes, b64, w, h, factor }, at REPORT_SHEET_FACTOR sheet pixels per art pixel,
   * or smaller when that is over what Cindy takes at once; { tooBig: true, … } when even one is (the
   * preview takes any size).
   */
  async _reportBytes() {
    const R = this.reportUi;
    let shot = null;
    for (const factor of reportSheetFactors()) {
      const canvas = document.createElement('canvas');
      const size = renderReportSheet(canvas, R.pages, { ...this._reportCtx(factor), factor });
      const bytes = await photoPng(canvas);
      shot = { bytes, w: size.w, h: size.h, factor };
      if (this.mode === 'standalone' || bytes.length <= PHOTO_MAX_BYTES || this.reportUi !== R) break;
    }
    shot.b64 = toBase64(shot.bytes);
    if (this.mode !== 'standalone' && shot.bytes.length > PHOTO_MAX_BYTES) shot.tooBig = true;
    return shot;
  }

  /** Focus left on a button that went away or went off (saving hides or disables some): the next one there. */
  _reportRefocus() {
    const a = document.activeElement;
    if (a && a !== document.body && $('reportDialog').contains(a) && !a.disabled && !a.closest('[hidden]')) return;
    const next = ['reportOpen', 'reportSaveFile', 'reportSave', 'reportDone'].map((id) => $(id)).find((el) => el && !el.hidden && !el.disabled);
    if (next) next.focus();
  }

  /**
   * Title-bar view: save the picture as a file where the owner says (Cindy's save dialog), as the
   * group photo is. Once kept, the picture kept (no check comes after that). Not kept (Cindy's media
   * library did not take it), it is made again first, as Save as image makes it (_reportFresh): the
   * one made then may be older than the latest check, or show a conversation deleted since.
   */
  async _saveReportFile() {
    const R = this.reportUi;
    if (!R || R.busy || R.saving || R.checking || this.mode !== 'app' || !R.b64) return;
    const t = this.t;
    let data = R.b64;
    if (!R.saved) {
      const shot = await this._reportFresh(this.reportSeq);
      if (!shot || this.reportUi !== R) return;
      R.busy = null;
      data = shot.b64;
    }
    R.saving = true;
    R.note = '';
    this._renderReport();
    let saved = null;
    try {
      saved = await savePhotoFile(this.host, { link: R.saved && R.saved.link, data, fileName: R.fileName });
    } catch (_) {
      saved = null;
    }
    if (this.reportUi !== R) return;
    R.saving = false;
    R.note = saved === true ? t('photo_savedFile') : saved === false ? '' : t('photo_saveFileFailed');
    this._renderReport();
    this._reportRefocus();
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
    } else if (r && r.error === 'ARCHIVED') {
      // Archived in Cindy since the office last looked: it leaves with the next snapshot (which
      // closes this panel), so the note goes in the bar on top for a few seconds.
      err.hidden = true;
      this._flashNotice(this.t('openArchived'));
    } else {
      err.hidden = false;
      err.textContent = this.t('openFailed', { why: (r && (r.message || r.error)) || '?' });
    }
  }

  /** A short note in the bar on top that goes by itself, unless something else is shown there by then. */
  _flashNotice(text, ms = 6000) {
    this._showNotice(text);
    this._say(text);
    clearTimeout(this.flashTimer);
    this.flashTimer = setTimeout(() => {
      const n = $('notice');
      if (n && !n.hidden && n.textContent === text) this._showNotice(null);
    }, ms);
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
