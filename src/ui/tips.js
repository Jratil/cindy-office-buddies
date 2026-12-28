// The words of the top bar's tips and of the "More" menu, and where a tip goes. The page draws the tips itself, because
// Cindy does not always show a native `title`.

import { reportYear } from '../office/history.js';
import { STANDALONE_KEEP_IDS, STANDALONE_KEEP_DEFAULT, standaloneKeepId, STANDALONE_AT_IDS, STANDALONE_AT_DEFAULT, standaloneAtId, DESK_STAY_IDS, DESK_STAY_DEFAULT, deskStayId } from '../office/model.js';
import { officeSizeId } from '../office/layout.js';
import { LOUNGE_CLASSIC_PLACES, BREAK_PLACES, breakKey } from '../office/lounge.js';
import { CORNER_NAMES, FUTURE_CORNER_NAMES } from '../office/corners.js';
import { OFFICE_FLOORS } from '../office/openplan.js';
import { pickOf } from '../shared/util.js';
import { AREAS_EXPLAINED } from '../office/model.js';
import { THIS_VERSION } from './changes.js';

/** The top bar's buttons with a tip, and the id of its element. */
export const TIP_FOR = {
  searchToggle: 'searchTip',
};

/** The "More" menu organized by category, each with a subtle section heading and thin separator. */
export const MORE_SECTIONS = [
  { key: 'menuCat_work', items: ['requirements', 'libraryToggle', 'arrangeToggle', 'photoShot', 'yearReport'] },
  { key: 'menuCat_layout', items: ['styleToggle', 'detailsToggle', 'officeSize', 'officeParts', 'loungeAt', 'sportsAt', 'floors'] },
  { key: 'menuCat_sessions', items: ['quietToggle', 'deskStay', 'keepStandalone', 'standaloneAt'] },
  { key: 'menuCat_season', items: ['xmasToggle', 'newYearToggle', 'springToggle'] },
  { key: 'menuCat_prefs', items: ['soundToggle', 'demoToggle', 'demoTime', 'langToggle', 'changes'] },
];
export const MORE_ITEMS = MORE_SECTIONS.flatMap((s) => s.items);

/** Categorized sections in the order shown (unread release notes float to the top without a category header). */
export const moreSections = (news) => (
  news
    ? [{ key: null, items: ['changes'] }, ...MORE_SECTIONS.map((s) => ({ ...s, items: s.items.filter((id) => id !== 'changes') }))]
    : MORE_SECTIONS
);

function keepOf(s) {
  return standaloneKeepId(s && s.keep) || STANDALONE_KEEP_DEFAULT;
}

const stayOf = (s) => deskStayId(s && s.deskStay) || DESK_STAY_DEFAULT;

function atOf(s) {
  return standaloneAtId(s && s.standaloneAt) || STANDALONE_AT_DEFAULT;
}

/** What is on the floors in short, once when both are the same. */
const floorWord = ({ own }, t) => [...new Set(Object.keys(OFFICE_FLOORS).map((key) => t('floorShort_' + pickOf(OFFICE_FLOORS[key], own[key]))))].join(' · ');

const many = (t, key, n) => t(n === 1 ? key + '_one' : key, { n });

/** What the office can show or not: [{ id, on }]. Future mode shows Orca idle toggle + gym/tennis/garden; Classic mode shows the 4 classic corners. */
function partsOf(s) {
  const future = s.future !== false;
  const names = future ? FUTURE_CORNER_NAMES : CORNER_NAMES;
  const corners = names.map((id) => ({ id, on: !(s.cornersOff || []).includes(id) }));
  const base = [{ id: 'reqs', on: s.reqHandle !== false }, { id: 'names', on: s.areaNames !== false }];
  if (future) base.push({ id: 'orca', on: Boolean(s.orcaIdle) });
  return [...base, ...corners];
}

/** How many of them are off; the idle collab island is not counted, as it is only there for who asks for it. */
function partsWord(s, t) {
  const off = partsOf(s).filter((x) => !x.on && x.id !== 'orca').length;
  return off ? many(t, 'parts_off', off) : t('parts_all');
}

function yearOf(s) {
  return s && Number.isSafeInteger(s.year) ? s.year : reportYear(new Date());
}

/**
 * The tip of one switch: { title, body, now, click }, or null for an unknown one. `s`, the state: { hideQuiet, hidden, xmas,
 * spring, newYear, demo, demoTime, keep, deskStay, standaloneAt, loungeAt and sportsAt (where they are now), wide (whether the window has a side for them),
 * own (what was picked in this layout: app.js _own), details ('card' | 'list'), size, future (false: the classic layout), areaNames, orcaIdle, cornersOff,
 * reqHandle, arranging, arranged, looks and reqs (how many), muted, year (of the year in review), news (whether the changes of this version are still to be read), searchKey (the second way to open the search) }.
 */
export function chipTip(id, s, t) {
  switch (id) {
    case 'searchToggle':
      return { title: t('search'), body: t('tip_search'), now: t('tip_now_search', { key: s.searchKey }), click: t('tip_click_search') };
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
        now: s.future !== false ? t('tip_now_future') : t('tip_now_classic'),
        click: s.future !== false ? t('tip_click_classic') : t('tip_click_future'),
      };
    case 'detailsToggle': // what opens on a click on somebody (ui/personcard.js DETAILS)
      return { title: t('details'), body: t('tip_details'), now: t(s.details === 'list' ? 'tip_now_classic' : 'tip_now_future'), click: t(s.details === 'list' ? 'tip_click_future' : 'tip_click_classic') };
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
    case 'keepStandalone': // how long the conversation area keeps finished or idle conversations (office/model.js STANDALONE_KEEP)
      return {
        title: t('keep_title'),
        body: t('tip_keep'),
        now: t('tip_now_keep', { name: t('keepShort_' + keepOf(s)) }),
        click: t('tip_click_keep'),
      };
    case 'deskStay': // how long someone stays at their desk once they are done (office/model.js DESK_STAY)
      return { title: t('stay_title'), body: t('tip_stay'), now: t('tip_now_keep', { name: t('stayShort_' + stayOf(s)) }), click: t('tip_click_keep') };
    case 'standaloneAt': // where the conversation area's row goes: below every project area or above them (office/model.js STANDALONE_AT_IDS)
      return {
        title: t('at_title'),
        body: t('tip_at'),
        now: t('tip_now_at', { name: t('atShort_' + atOf(s)) }),
        click: t('tip_click_at'),
      };
    case 'officeSize': // how big the office is drawn (office/render.js sizeScale)
      return { title: t('size_title'), body: t('tip_size'), now: t('tip_now_at', { name: t('sizeShort_' + (officeSizeId(s.size) || 'normal')) }), click: t('tip_click_size') };
    case 'officeParts': // what the office shows: the requirements at its edge, the areas' names, the corners (office/corners.js)
      return { title: t('parts_title'), body: t('tip_parts'), now: t('tip_now_at', { name: partsWord(s, t) }), click: t('tip_click_parts') };
    case 'loungeAt':
      return { title: t('lounge_title'), body: t(s.future !== false ? 'tip_lounge' : 'tip_loungeClassic'), now: t('tip_now_at', { name: t('placeShort_' + s.loungeAt) }), click: t('tip_click_at') };
    case 'sportsAt':
      return { title: t('sports_title'), body: t('tip_sports'), now: t('tip_now_at', { name: t('placeShort_' + s.sportsAt) }), click: t('tip_click_at') };
    case 'floors': // of the row along the windows and of the desks (office/openplan.js OFFICE_FLOORS)
      return { title: t('floor_title'), body: t('tip_floor'), now: t('tip_now_at', { name: floorWord(s, t) }), click: t('tip_click_floor') };
    case 'demoTime': // demo data only: the moment the office clock is set to (demo/democlock.js)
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
    case 'requirements': // a window: the owner's groups of tasks and conversations (requirements/requirements.js)
      return { title: t('reqs_title'), body: t('reqs_tip'), now: many(t, 'reqs_tipNow', Math.max(0, Number(s.reqs) || 0)), click: t('reqs_tipClick') };
    case 'changes': // what each version changed (ui/changes.js)
      return { title: t('changes'), body: t('tip_changes'), now: t('tip_now_changes', { version: THIS_VERSION }), click: t('tip_click_changes') };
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
 * One item of the "More" menu: { id, label, role ('menuitemcheckbox' for a switch, else 'menuitem'), checked, state (the
 * short word at its end), title (its tip in one text), more (choices behind it, with its tip under a "?" at their head: app.js),
 * fresh (what is behind it is still to be read) }, or null.
 * `s` as for chipTip.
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
    case 'requirements':
      return { id, label: t('reqs_title'), role: 'menuitem', checked: null, state: many(t, 'reqs_menu', Math.max(0, Number(s.reqs) || 0)), title };
    case 'changes':
      return { id, label: t('changes'), role: 'menuitem', checked: null, state: s.news ? t('changes_new') : THIS_VERSION, title, more: true, fresh: Boolean(s.news) };
    case 'photoShot':
      return { id, label: t('photo'), role: 'menuitem', checked: null, state: '', title };
    case 'yearReport':
      return { id, label: t('report_title', { year: yearOf(s) }), role: 'menuitem', checked: null, state: '', title };
    case 'styleToggle': {
      const future = s.future !== false;
      return { id, label: t('openPlan'), role: 'menuitemcheckbox', checked: future, state: t(future ? 'version_future' : 'version_classic'), title };
    }
    case 'detailsToggle': {
      const card = s.details !== 'list';
      return { id, label: t('details'), role: 'menuitemcheckbox', checked: card, state: t(card ? 'version_future' : 'version_classic'), title };
    }
    case 'xmasToggle':
      return { id, label: t('xmas'), ...onOff(s.xmas), title };
    case 'newYearToggle':
      return { id, label: t('newYear'), ...onOff(s.newYear), title };
    case 'springToggle':
      return { id, label: t('spring'), ...onOff(s.spring), title };
    case 'demoToggle':
      return { id, label: t('demo'), ...onOff(s.demo), title };
    case 'demoTime':
      return { id, label: t('demoTime'), role: 'menuitem', checked: null, state: t('demoTimeShort_' + (s.demoTime || 'now')), title, more: true };
    case 'keepStandalone':
      return { id, label: t('keep'), role: 'menuitem', checked: null, state: t('keepShort_' + keepOf(s)), title, more: true };
    case 'deskStay':
      return { id, label: t('stay'), role: 'menuitem', checked: null, state: t('stayShort_' + stayOf(s)), title, more: true };
    case 'officeSize':
      return { id, label: t('size'), role: 'menuitem', checked: null, state: t('sizeShort_' + (officeSizeId(s.size) || 'normal')), title, more: true };
    case 'officeParts':
      return { id, label: t('parts'), role: 'menuitem', checked: null, state: partsWord(s, t), title, more: true };
    case 'loungeAt':
      return { id, label: t('lounge_at'), role: 'menuitem', checked: null, state: t('placeShort_' + s.loungeAt), title, more: true };
    case 'sportsAt':
      return { id, label: t('sports_at'), role: 'menuitem', checked: null, state: t('placeShort_' + s.sportsAt), title, more: true };
    case 'floors':
      return { id, label: t('floor'), role: 'menuitem', checked: null, state: floorWord(s, t), title, more: true };
    case 'standaloneAt':
      return { id, label: t('at'), role: 'menuitem', checked: null, state: t('atShort_' + atOf(s)), title, more: true };
    default:
      return { id, label: t('lang'), role: 'menuitem', checked: null, state: t('langName'), title };
  }
}

/** A list of choices under an item: `<kind>:<choice>`, the current one marked; `words`: the start of each one's label. */
const choices = (kind, ids, now, words, t) => ids.map((k) => ({
  id: `${kind}:${k}`,
  label: t(words + k),
  role: 'menuitemradio',
  checked: now === k,
  state: now === k ? t('menu_current') : '',
  title: '',
}));

/** The list under "Demo time": an item `time:<moment>` for each of `ids` (demo/democlock.js DEMO_TIMES). */
export const demoTimeItems = (ids, current, t) => choices('time', ids, current || 'now', 'demoTime_', t);

/** The list for how long the conversation area keeps its people: `keep:<choice>` (office/model.js STANDALONE_KEEP_IDS). */
export const keepItems = (current, t) => choices('keep', STANDALONE_KEEP_IDS, standaloneKeepId(current) || STANDALONE_KEEP_DEFAULT, 'keep_', t);

/** The list for how long someone stays at their desk once they are done: `stay:<choice>` (office/model.js DESK_STAY_IDS). */
export const stayItems = (current, t) => choices('stay', DESK_STAY_IDS, deskStayId(current) || DESK_STAY_DEFAULT, 'stay_', t);

/** The list for where the conversation area's row goes: `at:<place>` (office/model.js STANDALONE_AT_IDS). */
export const standaloneAtItems = (current, t) => choices('at', STANDALONE_AT_IDS, standaloneAtId(current) || STANDALONE_AT_DEFAULT, 'at_', t);

/** The choices of one setting, `<setting>:<choice>`: the first is the one without a choice, and says so. */
const settingItems = (key, ids, own, words, t) => choices(key, ids, pickOf(ids, own[key]), words, t).map((x, i) => (i ? x : { ...x, label: x.label + t('menu_default') }));

/**
 * The choices of two settings, each under its own head: [{ key, ids, head, aside }]. In a part that is not about the office as it is now (`aside`)
 * the one that is set is not called the current one.
 */
const settingParts = (parts, own, words, t) => parts.flatMap(({ key, ids, head, aside }, i) => [
  ...(i ? [{ role: 'separator' }] : []),
  { role: 'heading', label: head },
  ...settingItems(key, ids, own, words, t).map((x) => ({ ...x, name: `${head} · ${x.label}`, ...(aside ? { aside, state: x.checked ? t('menu_picked') : '' } : {}) })),
]);

/**
 * The list for where the lounge ('lounge') or the sports rooms ('sports') stand (office/lounge.js). The new layout has a part for narrow windows
 * and one for wide ones; only that of the window as it is now counts now.
 */
export function breakItems(what, { future, wide, own }, t) {
  if (future === false) return settingItems('loungeAt', LOUNGE_CLASSIC_PLACES, own, 'place_', t);
  const parts = [false, true].map((side) => ({ key: breakKey(what, side), head: t(side ? 'window_wide' : 'window_narrow'), aside: side !== wide }));
  return settingParts(parts.map((x) => ({ ...x, ids: BREAK_PLACES[x.key] })), own, 'place_', t);
}

/** The list of floors, for the row along the windows and for the desks (office/openplan.js OFFICE_FLOORS). */
export const floorItems = ({ own }, t) => settingParts(Object.entries(OFFICE_FLOORS).map(([key, ids]) => ({ key, ids, head: t('floorOf_' + key) })), own, 'floor_', t);

/** What an area is for whose name does not say so (a "?" stands behind it), or ''. */
export const areaHelp = (kind, t) => (AREAS_EXPLAINED.includes(kind) ? t('area_help_' + kind) : '');

/** What a corner of the office is called: a room or the garden in the future layout, a corner in the classic one. */
export const cornerName = (id, future, t) => t(!future && ['gym', 'garden', 'tennis'].includes(id) ? `part_classic_${id}` : `part_${id}`);

/** The list of what the office shows: a switch `part:<id>` each (partsOf), the rooms/corners apart. */
export function partsItems(s, t) {
  const future = s.future !== false;
  const split = future ? 3 : 2;
  const items = partsOf(s).map(({ id, on }) => ({
    id: `part:${id}`,
    label: cornerName(id, future, t),
    role: 'menuitemcheckbox',
    checked: on,
    state: t(on ? 'menu_on' : 'menu_off'),
    title: '',
  }));
  return items.length > split ? [...items.slice(0, split), { role: 'separator' }, ...items.slice(split)] : items;
}

/** The list for how big the office is drawn: `size:<size>` for each of `ids`, the sizes this screen has. */
export const sizeItems = (ids, current, t) => choices('size', ids, ids.includes(current) ? current : 'normal', 'size_', t);

/** What a click on a counter does, for those it does something with. */
const STAT_CLICK = { waiting: 'tip_click_waiting', errors: 'tip_click_errors', busy: 'tip_click_busy', done: 'tip_click_done' };

/** The tip of one counter: { title, body, now, click }, or null for an unknown one. */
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

const TIP_MARGIN = 8; // px between a tip and the edge of the window

/**
 * Where a tip goes (viewport px): below the switch when it fits, else above (the other way round with prefer: 'above'),
 * slid sideways to stay inside the window. { x, y, side: 'below' | 'above', arrow (x of the pointer inside the tip) }.
 */
export function placeTip({ anchor, tip, view, gap = 8, prefer = 'below' }) {
  const below = anchor.y + anchor.h + gap;
  const above = anchor.y - gap - tip.h;
  const fitsBelow = below + tip.h <= view.h - TIP_MARGIN;
  const fitsAbove = above >= TIP_MARGIN;
  const side = prefer === 'above' ? (fitsAbove || !fitsBelow ? 'above' : 'below') : fitsBelow || !fitsAbove ? 'below' : 'above';
  const cx = anchor.x + anchor.w / 2;
  const maxX = Math.max(TIP_MARGIN, view.w - TIP_MARGIN - tip.w);
  const x = Math.round(Math.min(maxX, Math.max(TIP_MARGIN, cx - tip.w / 2)));
  const arrow = Math.round(Math.min(Math.max(12, tip.w - 12), Math.max(12, cx - x)));
  return { x, y: Math.round(side === 'below' ? below : above), side, arrow };
}
