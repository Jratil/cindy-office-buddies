// Tips for the top bar, drawn by the page itself: Cindy does not always show native `title` tooltips,
// and a name alone does not say what a button does. Each tip says what it is, what it does, how it is
// set now (the search: its keys) and what a click will do. Only the search has a button of its own
// beside "More"; every other switch sits in the "More" menu, where the same words say what each item does. Pure functions (the words, the menu
// items and where a tip goes) so they can be tested.

import { reportYear } from './history.js';
import { STANDALONE_KEEP_IDS, STANDALONE_KEEP_DEFAULT, standaloneKeepId, STANDALONE_AT_IDS, STANDALONE_AT_DEFAULT, standaloneAtId } from './model.js';

/** The top bar's buttons that have a tip, with the id of their tip element (aria-describedby). */
export const TIP_FOR = {
  searchToggle: 'searchTip',
};

/**
 * The "More" menu in its groups, a thin line between two: the three that used to have a button of their
 * own; what is done to the office or made of it (arrange, the group photo, the year in review, whose
 * last page is the group photo); how it looks and how much it keeps (its style, how long the
 * conversation area keeps its people and where that area's row goes); the decorations, in their days;
 * demo data with its time, and the language.
 */
export const MORE_GROUPS = [
  ['libraryToggle', 'quietToggle', 'soundToggle'],
  ['arrangeToggle', 'photoShot', 'yearReport'],
  ['styleToggle', 'keepStandalone', 'standaloneAt'],
  ['xmasToggle', 'newYearToggle', 'springToggle'],
  ['demoToggle', 'demoTime', 'langToggle'],
];
/** Every item of the "More" menu, in its order. */
export const MORE_ITEMS = MORE_GROUPS.flat();

/** The conversation area's keep in the state (`s.keep`), the default when not set or unknown. */
function keepOf(s) {
  return standaloneKeepId(s && s.keep) || STANDALONE_KEEP_DEFAULT;
}

/** Where the conversation area's row goes in the state (`s.standaloneAt`), below when not set or unknown. */
function atOf(s) {
  return standaloneAtId(s && s.standaloneAt) || STANDALONE_AT_DEFAULT;
}

/** A number in words that know one from many. */
const many = (t, key, n) => t(n === 1 ? key + '_one' : key, { n });

/** The year the "More" menu's report is of (`s.year`), else the one it offers today (history.js reportYear). */
function yearOf(s) {
  return s && Number.isSafeInteger(s.year) ? s.year : reportYear(new Date());
}

/**
 * The tip of one switch: { title, body, now, click }, or null for an unknown switch.
 * `s` is the current state: { hideQuiet, hidden, xmas, spring, newYear, demo, demoTime, keep, standaloneAt,
 * open, arranging, arranged, looks, muted, year (of the year in review), searchKey (the
 * second way to open the search, as this computer writes it) }.
 */
export function chipTip(id, s, t) {
  switch (id) {
    case 'searchToggle':
      return { title: t('search'), body: t('tip_search'), now: t('tip_now_search', { key: s.searchKey || '⌘K' }), click: t('tip_click_search') };
    case 'libraryToggle':
      return { title: t('custom_lib_title'), body: t('tip_library'), now: many(t, 'tip_now_looks', Math.max(0, Number(s.looks) || 0)), click: t('tip_click_library') };
    case 'quietToggle':
      return {
        title: t('hideQuiet'),
        body: t('tip_hideQuiet'),
        now: !s.hideQuiet ? t('tip_now_allShown') : s.hidden ? t('tip_now_hidden', { n: s.hidden }) : t('tip_now_hiddenNone'),
        click: s.hideQuiet ? t('tip_click_showQuiet') : t('tip_click_hideQuiet'),
      };
    case 'soundToggle':
      return {
        title: t('sound'),
        body: t('tip_sound'),
        now: s.muted ? t('tip_now_soundOff') : t('tip_now_soundOn'),
        click: s.muted ? t('tip_click_unmute') : t('tip_click_mute'),
      };
    case 'styleToggle':
      return {
        title: t('openPlan'),
        body: t('tip_openPlan'),
        now: s.open ? t('tip_now_openPlan') : t('tip_now_rooms'),
        click: s.open ? t('tip_click_rooms') : t('tip_click_openPlan'),
      };
    case 'xmasToggle':
      return {
        title: t('xmas'),
        body: t('tip_xmas'),
        now: s.xmas ? t('tip_now_on') : t('tip_now_off'),
        click: s.xmas ? t('tip_click_off') : t('tip_click_on'),
      };
    case 'newYearToggle':
      return {
        title: t('newYear'),
        body: t('tip_newYear'),
        now: s.newYear ? t('tip_now_on') : t('tip_now_off'),
        click: s.newYear ? t('tip_click_off') : t('tip_click_on'),
      };
    case 'springToggle':
      return {
        title: t('spring'),
        body: t('tip_spring'),
        now: s.spring ? t('tip_now_on') : t('tip_now_off'),
        click: s.spring ? t('tip_click_off') : t('tip_click_on'),
      };
    case 'demoToggle':
      return {
        title: t('demo'),
        body: t('tip_demo'),
        now: s.demo ? t('tip_now_demo') : t('tip_now_live'),
        click: s.demo ? t('tip_click_live') : t('tip_click_demo'),
      };
    case 'keepStandalone': // how long the conversation area keeps finished or idle conversations (model.js STANDALONE_KEEP)
      return {
        title: t('keep_title'),
        body: t('tip_keep'),
        now: t('tip_now_keep', { name: t('keepShort_' + keepOf(s)) }),
        click: t('tip_click_keep'),
      };
    case 'standaloneAt': // where the conversation area's row goes: below every project area or above them (model.js STANDALONE_AT_IDS)
      return {
        title: t('at_title'),
        body: t('tip_at'),
        now: t('tip_now_at', { name: t('atShort_' + atOf(s)) }),
        click: t('tip_click_at'),
      };
    case 'demoTime': // demo data only: the moment the office clock is set to (democlock.js)
      return {
        title: t('demoTime'),
        body: t('tip_demoTime'),
        now: t('tip_now_demoTime', { name: t('demoTime_' + (s.demoTime || 'now')) }),
        click: t('tip_click_demoTime'),
      };
    case 'langToggle':
      return {
        title: t('lang'),
        body: t('tip_lang'),
        now: t('tip_now_lang', { name: t('langName') }),
        click: t('tip_click_lang', { name: t('langOther') }),
      };
    case 'photoShot': // an action: nothing is on or off
      return { title: t('photo'), body: t('tip_photo'), now: t('tip_now_photo'), click: t('tip_click_photo') };
    case 'yearReport': // an action too: opening it keeps nothing
      return { title: t('report_title', { year: yearOf(s) }), body: t('report_tip'), now: t('report_tipNow'), click: t('report_tipClick') };
    case 'arrangeToggle':
      return {
        title: t('arrange'),
        body: t('tip_arrange'),
        now: s.arranging ? t('tip_now_arranging') : s.arranged ? t('tip_now_ownOrder') : t('tip_now_autoOrder'),
        click: s.arranging ? t('tip_click_arrangeDone') : t('tip_click_arrange'),
      };
    default:
      return null;
  }
}

/**
 * One item of the "More" menu: { id, label, role ('menuitemcheckbox' for an on/off switch, else
 * 'menuitem'), checked (for a switch), state (the short word shown at its end: on or off, how many
 * looks there are or projects are hidden, the interface language), title (the switch's tip in one text:
 * what it does, how it is set, what a click does), help (it has a "?" instead of a title) }. Arrange is
 * an action whose label says what a click does (start, or finish). Null for an unknown id. `s` as for
 * chipTip.
 */
export function menuItem(id, s, t) {
  const tip = chipTip(id, s, t);
  if (!tip || !MORE_ITEMS.includes(id)) return null;
  const title = [tip.body, tip.now, tip.click].filter(Boolean).join('\n');
  const onOff = (on) => ({ role: 'menuitemcheckbox', checked: Boolean(on), state: t(on ? 'menu_on' : 'menu_off') });
  switch (id) {
    case 'libraryToggle':
      return { id, label: t('custom_lib_title'), role: 'menuitem', checked: null, state: many(t, 'menu_looks', Math.max(0, Number(s.looks) || 0)), title };
    case 'quietToggle':
      // On, it says how many projects it hides (none now: just that it is on).
      return { id, label: t('hideQuiet'), ...onOff(s.hideQuiet), ...(s.hideQuiet && s.hidden ? { state: many(t, 'menu_hidden', s.hidden) } : {}), title };
    case 'soundToggle':
      return { id, label: t('sound'), ...onOff(!s.muted), title };
    case 'arrangeToggle':
      return { id, label: s.arranging ? t('menu_arrangeDone') : t('arrange'), role: 'menuitem', checked: null, state: '', title };
    case 'photoShot':
      return { id, label: t('photo'), role: 'menuitem', checked: null, state: '', title };
    case 'yearReport':
      return { id, label: t('report_title', { year: yearOf(s) }), role: 'menuitem', checked: null, state: '', title };
    case 'styleToggle':
      return { id, label: t('openPlan'), ...onOff(s.open), title };
    case 'xmasToggle':
      return { id, label: t('xmas'), ...onOff(s.xmas), title };
    case 'newYearToggle':
      return { id, label: t('newYear'), ...onOff(s.newYear), title };
    case 'springToggle':
      return { id, label: t('spring'), ...onOff(s.spring), title };
    case 'demoToggle':
      return { id, label: t('demo'), ...onOff(s.demo), title };
    case 'demoTime':
      return { id, label: t('demoTime'), role: 'menuitem', checked: null, state: t('demoTimeShort_' + (s.demoTime || 'now')), title };
    case 'keepStandalone':
      // Its tip is the "?" at its end (hover, focus or a tap: app.js), not the item's title.
      return { id, label: t('keep'), role: 'menuitem', checked: null, state: t('keepShort_' + keepOf(s)), title: '', help: true };
    case 'standaloneAt':
      // Like the keep: the place it is set to at its end, its tip under the "?".
      return { id, label: t('at'), role: 'menuitem', checked: null, state: t('atShort_' + atOf(s)), title: '', help: true };
    default:
      return { id, label: t('lang'), role: 'menuitem', checked: null, state: t('langName'), title };
  }
}

/**
 * The second list under More, for demo time: one item per moment (`ids`, democlock.js DEMO_TIMES), the
 * one the clock is set to checked. Their ids are `time:<moment>`.
 */
export function demoTimeItems(ids, current, t) {
  return ids.map((k) => ({
    id: 'time:' + k,
    label: t('demoTime_' + k),
    role: 'menuitemradio',
    checked: (current || 'now') === k,
    state: (current || 'now') === k ? t('menu_current') : '',
    title: '',
  }));
}

/**
 * The second list under More, for how long the conversation area keeps its people: one item per
 * choice (model.js STANDALONE_KEEP_IDS), the one set checked. Their ids are `keep:<choice>`.
 */
export function keepItems(current, t) {
  const now = standaloneKeepId(current) || STANDALONE_KEEP_DEFAULT;
  return STANDALONE_KEEP_IDS.map((k) => ({
    id: 'keep:' + k,
    label: t('keep_' + k),
    role: 'menuitemradio',
    checked: now === k,
    state: now === k ? t('menu_current') : '',
    title: '',
  }));
}

/**
 * The second list under More, for where the conversation area's row goes: below the projects (the
 * default) or above them (model.js STANDALONE_AT_IDS), the one set checked. Their ids are `at:<place>`.
 */
export function standaloneAtItems(current, t) {
  const now = standaloneAtId(current) || STANDALONE_AT_DEFAULT;
  return STANDALONE_AT_IDS.map((k) => ({
    id: 'at:' + k,
    label: t('at_' + k),
    role: 'menuitemradio',
    checked: now === k,
    state: now === k ? t('menu_current') : '',
    title: '',
  }));
}

/** The counters in the top bar that can be clicked, and what a click does. */
const STAT_CLICK = { waiting: 'tip_click_waiting', errors: 'tip_click_errors', busy: 'tip_click_busy', done: 'tip_click_done' };

/**
 * The tip of one counter (waiting, errors, busy, done, teams, buddies): { title, body, now,
 * click }, `click` only for the ones a click does something with. Null for an unknown key.
 */
export function statTip(key, n, t) {
  if (!['waiting', 'errors', 'busy', 'done', 'teams', 'companions'].includes(key)) return null;
  const count = Math.max(0, Number(n) || 0);
  return {
    title: t(key),
    body: t('tipb_' + key),
    now: t(key === 'teams' ? 'tip_now_teams' : 'tip_now_people', { n: count }),
    click: STAT_CLICK[key] ? (count ? t(STAT_CLICK[key]) : t('tip_click_nobody')) : null,
  };
}

/**
 * Where a tip goes (viewport px). Below the switch when it fits, else above (or the other way
 * round with prefer: 'above'); centred on the switch and slid sideways to stay `margin` px inside
 * the window, so a switch in the top-right corner gets a tip that opens to its left. The tip never
 * covers the switch.
 * Returns { x, y, side: 'below' | 'above', arrow } (arrow: x of the pointer inside the tip).
 */
export function placeTip({ anchor, tip, view, gap = 8, margin = 8, prefer = 'below' }) {
  const below = anchor.y + anchor.h + gap;
  const above = anchor.y - gap - tip.h;
  const fitsBelow = below + tip.h <= view.h - margin;
  const fitsAbove = above >= margin;
  const side = prefer === 'above' ? (fitsAbove || !fitsBelow ? 'above' : 'below') : fitsBelow || !fitsAbove ? 'below' : 'above';
  const cx = anchor.x + anchor.w / 2;
  const maxX = Math.max(margin, view.w - margin - tip.w);
  const x = Math.round(Math.min(maxX, Math.max(margin, cx - tip.w / 2)));
  const arrow = Math.round(Math.min(Math.max(12, tip.w - 12), Math.max(12, cx - x)));
  return { x, y: Math.round(side === 'below' ? below : above), side, arrow };
}
