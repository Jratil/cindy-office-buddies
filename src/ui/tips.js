// The words of the top bar's tips and of the "More" menu, and where a tip goes. The page draws the tips itself, because
// Cindy does not always show a native `title`.

import { reportYear } from '../office/history.js';
import { STANDALONE_KEEP_IDS, STANDALONE_KEEP_DEFAULT, standaloneKeepId, STANDALONE_AT_IDS, STANDALONE_AT_DEFAULT, standaloneAtId } from '../office/model.js';
import { officeSizeId } from '../office/layout.js';
import { LOUNGE_PLACES, loungeAtId } from '../office/lounge.js';
import { CORNER_NAMES } from '../office/corners.js';
import { THIS_VERSION } from './changes.js';

/** The top bar's buttons with a tip, and the id of its element. */
export const TIP_FOR = {
  searchToggle: 'searchTip',
};

/** The "More" menu in its groups, with a thin line between two. */
export const MORE_GROUPS = [
  ['libraryToggle', 'quietToggle', 'soundToggle'],
  ['arrangeToggle', 'requirements', 'photoShot', 'yearReport'],
  ['styleToggle', 'officeSize', 'officeParts', 'loungeAt', 'keepStandalone', 'standaloneAt'],
  ['xmasToggle', 'newYearToggle', 'springToggle'],
  ['demoToggle', 'demoTime', 'langToggle'],
  ['changes'],
];
export const MORE_ITEMS = MORE_GROUPS.flat();

/** The groups in the order they are shown: what is new comes first while nobody has read it. */
export const moreGroups = (news) => (news ? [MORE_GROUPS.at(-1), ...MORE_GROUPS.slice(0, -1)] : MORE_GROUPS);

function keepOf(s) {
  return standaloneKeepId(s && s.keep) || STANDALONE_KEEP_DEFAULT;
}

function atOf(s) {
  return standaloneAtId(s && s.standaloneAt) || STANDALONE_AT_DEFAULT;
}

const many = (t, key, n) => t(n === 1 ? key + '_one' : key, { n });

/** What the office can show or not: [{ id, on }]: the requirements at its edge, the areas' names, and in the open plan each corner. */
function partsOf(s) {
  const corners = s.open ? CORNER_NAMES.map((id) => ({ id, on: !(s.cornersOff || []).includes(id) })) : [];
  return [{ id: 'reqs', on: s.reqHandle !== false }, { id: 'names', on: s.areaNames !== false }, ...corners];
}

function partsWord(s, t) {
  const off = partsOf(s).filter((x) => !x.on).length;
  return off ? many(t, 'parts_off', off) : t('parts_all');
}

function yearOf(s) {
  return s && Number.isSafeInteger(s.year) ? s.year : reportYear(new Date());
}

/**
 * The tip of one switch: { title, body, now, click }, or null for an unknown one. `s`, the state: { hideQuiet, hidden, xmas,
 * spring, newYear, demo, demoTime, keep, standaloneAt, loungeAt, size, open, areaNames, cornersOff, reqHandle, arranging, arranged, looks and reqs (how many), muted, year (of
 * the year in review), news (whether the changes of this version are still to be read), searchKey (the second way to open the search) }.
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
    case 'keepStandalone': // how long the conversation area keeps finished or idle conversations (office/model.js STANDALONE_KEEP)
      return {
        title: t('keep_title'),
        body: t('tip_keep'),
        now: t('tip_now_keep', { name: t('keepShort_' + keepOf(s)) }),
        click: t('tip_click_keep'),
      };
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
    case 'loungeAt': // where the lounge stands (office/layout.js LOUNGE_PLACES)
      return { title: t('lounge_title'), body: t('tip_lounge'), now: t('tip_now_at', { name: t('loungeShort_' + (loungeAtId(s.loungeAt) || 'middle')) }), click: t('tip_click_at') };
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
      return { id, label: t('demoTime'), role: 'menuitem', checked: null, state: t('demoTimeShort_' + (s.demoTime || 'now')), title, more: true };
    case 'keepStandalone':
      return { id, label: t('keep'), role: 'menuitem', checked: null, state: t('keepShort_' + keepOf(s)), title, more: true };
    case 'officeSize':
      return { id, label: t('size'), role: 'menuitem', checked: null, state: t('sizeShort_' + (officeSizeId(s.size) || 'normal')), title, more: true };
    case 'officeParts':
      return { id, label: t('parts'), role: 'menuitem', checked: null, state: partsWord(s, t), title, more: true };
    case 'loungeAt':
      return { id, label: t('lounge_at'), role: 'menuitem', checked: null, state: t('loungeShort_' + (loungeAtId(s.loungeAt) || 'middle')), title, more: true };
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

/** The list for where the conversation area's row goes: `at:<place>` (office/model.js STANDALONE_AT_IDS). */
export const standaloneAtItems = (current, t) => choices('at', STANDALONE_AT_IDS, standaloneAtId(current) || STANDALONE_AT_DEFAULT, 'at_', t);

/** The list for where the lounge stands: `lounge:<place>` (office/layout.js LOUNGE_PLACES). */
export const loungeItems = (current, t) => choices('lounge', LOUNGE_PLACES, loungeAtId(current) || 'middle', 'loungeAt_', t);

/** The list of what the office shows: a switch `part:<id>` each (partsOf), the corners apart. */
export function partsItems(s, t) {
  const items = partsOf(s).map(({ id, on }) => ({ id: `part:${id}`, label: t('part_' + id), role: 'menuitemcheckbox', checked: on, state: t(on ? 'menu_on' : 'menu_off'), title: '' }));
  return items.length > 2 ? [...items.slice(0, 2), { role: 'separator' }, ...items.slice(2)] : items;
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
