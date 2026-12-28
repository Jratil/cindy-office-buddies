// The office page: where its data comes from (the logic page over a channel, or over the plugin's tool in the
// title-bar view; or the demo), the bars, cards, panels and windows around the canvas, and the loop of frames.
// office/render.js draws.

import { truncateText, formatDuration, formatAgo, isXmasDays, xmasOn, isSpringFestival, springOn, isWinter, SPRING_FESTIVAL, isObj, jsonBytes, plainReply, pickOf } from './shared/util.js';
import { DEMO_TIMES, demoAge, demoTimeAt, setDemoClock, realNow } from './demo/democlock.js';
import { makeT, resolveLang, hasString } from './shared/i18n.js';
import { buildModel, attentionList, ME_LOOK, standaloneKeepId, standaloneKeepMs, STANDALONE_KEEP_DEFAULT, standaloneAtId, STANDALONE_AT_DEFAULT, deskStayId, deskStayMs } from './office/model.js';
import { validateGroups, cleanGroupName, sentGroupName, withPieces } from './requirements/groups.js';
import { goTo, sentLine, helpsIn, peopleList, workList, OWN_CHAT, SENT_SHOWN } from './ui/sentlist.js';
import { DETAILS, ROWS_SHOWN, CARD_BACK, cardState, cardSay, cardRows, cardWork, cardBoard, cardMore, cardFacts, factFrom, factRecap, factReq, cardOpens } from './ui/personcard.js';
import { openTarget } from './host/opening.js';
import { AskedWords, askedHtml, followAsked, fromGroup } from './ui/askedwords.js';
import { windowIn, windowOut, popIn, popOut, expandIn, canMove, MOTION, playMotion, stopMotion, withoutMotion,
  appear, disappear, toggleSurface, statusText, swapContent, turnPage, rowMotion, foldPart } from './ui/motion.js';
import { escHtml, setHtml, setAttrs, pillClass, reqStyle, reqSwatch, reqSource, counted, joinNames, menuBack, MENU_MORE, reqFormHtml } from './workbench/parts.js';
import { Workbench } from './workbench/frame.js';
import { handlePlace } from './workbench/handle.js';
import { NoticeStack, WAIT, copyText, findKeyName, waitButton, waitLayer } from './multica/page.js';
import { REQ_MAX, reqMemberKey, cleanReqName, validateRequirements, newReqId, applyReqOp, reqAssignable, requirementView, reqsAt, openReqs, pieceOf } from './requirements/requirements.js';
import { cleanReqText } from './requirements/message.js';
import { describeEntity, friendlyRequestTitle } from './office/oneliner.js';
import { buildLayout, layoutSignature, officeStyle, officeSizeId, OFFICE_SIZES } from './office/layout.js';
import { hasSide, OFFICE_FLOORS } from './office/openplan.js';
import { loungeAtId, LOUNGE_CLASSIC_PLACES, BREAK_PLACES, breakKey } from './office/lounge.js';
import { CORNER_NAMES, cornersOff } from './office/corners.js';
import { THEMES, themeWithTokens } from './office/palette.js';
import { Office, TICK_MS, TILE, sameSeats } from './office/behavior.js';
import { demoSnapshot, applyDemoAnswers, demoSearch, demoSummaries, demoRecap, demoRequirements, relabelDemoRequirements, shiftDemoRequirements, demoNotes } from './demo/demo.js';
import { DemoHandouts, demoAsked } from './demo/demohandouts.js';
import { Renderer, pickScale, sizeScale, blockName } from './office/render.js';
import { placeCard } from './ui/placement.js';
import { validateOrder, rememberOrder, keepOrder, blockKey, moveInTier, moveNextTo, rowOutcome, tierOfKey, tierPosition } from './office/arrange.js';
import { SearchBox, MORE_ROW, TITLES_AGAIN_MS, TITLES_TRIES, EXCEPT_SHOWN, cleanAnswer, opensSearch, searchKey, openRow, openModelSettings, searchView, searchSaid, searchListHtml, searchLinesHtml, searchFootHtml, searchBlankHtml, SUMMARIES_CHOICES, summariesPick, summariesNow, summariesHtml, settingRowsHtml, rulesState, rulesPageHtml, exceptGroups, exceptPageHtml, modelPageHtml, keptPageHtml } from './search/searchui.js';
import { RULES_MAX, DEFAULT_RULES, summaryRules, summaryExcept } from './summaries/sumsettings.js';
import { TIP_FOR, moreSections, chipTip, menuItem, demoTimeItems, keepItems, stayItems, standaloneAtItems, breakItems, floorItems, areaHelp, partsItems, cornerName, sizeItems, statTip, placeTip } from './ui/tips.js';
import { CHANGES, LOOKS_SINCE, THIS_VERSION, isLater, isVersion, newsNames, updatedFrom } from './ui/changes.js';
import { planHelpers } from './office/helpers.js';
import { daySummary, BOARD_ID } from './office/summary.js';
import { MEET_ID } from './office/meeting.js';
import { MeetingRoom, crewName } from './office/meetingpanel.js';
import { looksStuck, quietMs, petsToday, addPets } from './office/cues.js';
import { newYearOn, isNewYearDays, isNewYearsEve, isNewYearsDay, newYearOf, msToNewYear, partyTime, countdownSecond, yearFlash, fireworksLevel, paintDigits, fireworksNoteKey } from './office/seasons/newyear.js';
import { welcomeNames, hasBox, anniversaryOf, dayLine } from './office/newcomers.js';
import { weatherAt, seasonOf, rainyDay, nextLightning } from './office/seasons/weather.js';
import { convertPicture, frameFor, templateFromFrames, STAND, MAX_SIDE } from './looks/custom.js';
import { PRESETS, PRESET_REF, TEMPLATE_PRESET } from './looks/lookpresets.js';
import { updateKv, readKv, pageLocks } from './host/kvstore.js';
import { Pictures } from './host/pictures.js';
import { encodeLook, decodeLook, looksFromStore, resolveLook, saveLook, keepLook, deleteLibraryLook, renameLibraryLook, LOOKS_BUDGET, LIBRARY_REF } from './looks/customstore.js';
import { MAX_PICTURE_BYTES, LOOKS_LOCAL_KEY, LOOK_NAME_MAX, pictureProblem, pickPictureFile, lookTarget, lookWords, lookMessages, recognisedText, budgetText, lookPrompt, copyKeys, looksBackend, localKvFetch, lookRev, libraryTiles, ownerNames, inUseText, cindyMessage, nextLookName, libraryUseText, previewRows, walkLoop, previewTile } from './looks/customui.js';
import { AppBridge, toolKvFetch, toolLocks, hostTheme, hostLocale, hostStyleVariables, photoViaTool, savePhotoFile, PHOTO_MAX_BYTES, KV_BODY_MAX, ANSWER_TIMEOUT_MS, SEARCH_TIMEOUT_MS, HELLO_HIDDEN_MS } from './host/apphost.js';
import { requestsFor, requestOfTask, oneClick, answerErrorKey } from './office/answers.js';
import { soundOf, SoundGate, SoundPlayer, HIDDEN_CLAIM_DELAY_MS } from './office/sounds.js';
import { ROBOT_ID } from './office/robot.js';
import { AWAY_MS, AWAY_DEMO_MS, AWAY_CARD_MS, present, Presence, awaySummary, awayCard } from './office/away.js';
import { ownerQueue } from './office/myoffice.js';
import { santaTea } from './office/routines.js';
import { daysIn, cleanReport, reportYear } from './office/history.js';
import { renderPhoto, photoPng, photoFactor, photoDate, photoFileName } from './report/photo.js';
import { reportPages, renderReportPage, renderReportSheet, reportScale, reportSheetFactors, reportFileName, yearOver, REPORT_PAGE_W, REPORT_PAGE_H } from './report/report.js';
import { toBase64 } from './shared/png.js';
import { onlyThis, onlyName } from './office/only.js';
import { OfficeMenu } from './ui/officemenu.js';
import { Notes } from './office/notes.js';
import { NotesPanel } from './ui/notespanel.js';
import { TryCard, TRIES } from './ui/trycard.js';

const CHANNEL_NAME = 'office-buddies-v1';

const HEARTBEAT_MS = 5000;
/** The breathing dots' opacity, frame by frame: a second and a half for one breath (office.css --co-breath). */
const BREATH = Array.from({ length: 12 }, (_, i) => (1 - 0.325 * (1 - Math.cos((i * Math.PI) / 6))).toFixed(2));
// Behind the whole window the office rests: a look at it this often (_rest), and so much made up for at most (_catchUp).
const REST_MS = 2000;
const CATCH_UP_MS = 60000;
// A new height counts once it has held this long: a bar above the office that comes and goes does not move the floor.
const FILL_SETTLE_MS = 800;
/** A floor plan's signature without the window height it was stretched to and the lounges on that floor (office/layout.js). */
const unstretched = (sig) => String(sig || '').replace(/(?:\|extra:[^|]*)?\|h\d+$/, '');
// The switches kept in /kv. `arranged`: the blocks are in the owner's own order; `photoNames`: names on the group photo; `orcaIdle`: keep an empty Orca collab island when idle.
const PREF_KEYS = ['xmas', 'spring', 'newYear', 'demo', 'hideQuiet', 'muted', 'arranged', 'photoNames', 'orcaIdle'];
// A press held on the cat this long keeps petting it. The day's count is written a moment after the last pet.
const PET_HOLD_AFTER_MS = 400;
const PETS_SAVE_MS = 1500;
const REST_STOP = 'rest:'; // with its area's id, where the keys stop at a "+2" (_navOrder)
const FINGER = 12; // px beside it that a finger may be
// The note after an update shows this long after the office opened, and goes by itself when it was up this long.
const NEWS_AFTER_MS = 1500;
const NEWS_SHOWN_MS = 20000;
// Someone finished repeats their last line now and then for this long only: people stay on the floor for hours.
const DONE_TALK_MS = 60 * 60000;
// The items under More with a "?", and the id of each one's tip.
/** The items of 「更多」 with choices behind them, and what the list of those is called here. */
const MENU_LISTS = { demoTime: 'time', keepStandalone: 'keep', deskStay: 'stay', standaloneAt: 'at', loungeAt: 'lounge', sportsAt: 'sports', floors: 'floor', officeSize: 'size', officeParts: 'parts', changes: 'changes' };
// The side panel's room at the edge of the office, and how far in it stands, there and beside the handle of the requirements (office.css .sidepanel).
const PANEL_W = 336;
const PANEL_IN = 10;
const PANEL_BESIDE = 42;
// How long a search may take: names are in memory, messages are looked for on every computer, some of them slow.
const SEARCH_WAIT_MS = { names: 10000, messages: SEARCH_TIMEOUT_MS };
// A choice of summaries made here counts this long before the snapshot has it.
const SUMMARIES_FRESH_MS = 20000;
// What can be left out of the summaries is listed so many days back, from so many pages of the names search at most.
const EXCEPT_DAYS = 30;
const EXCEPT_PAGES = 12;
const ROWS_MOVE = MOTION.tab; // the rows found, when some come or go
// Requirements are read again when the page is shown or focused, at most this often.
const REQ_READ_GAP_MS = 5000;
// What the logic page has of them is asked for again this long after it did not answer.
const REQ_INFO_GAP_MS = 10000;
/** The parts of the requirements' page, in its order. */
const REQ_PARTS = ['review', 'open', 'done'];
// The summaries' list turning from one of its pages to another.
const SUM_MOVE = Object.freeze({ ...MOTION.move, fill: 'both' });

/**
 * What was picked for the new layout: where its breaks are (office/lounge.js BREAK_PLACES), its floors (office/openplan.js OFFICE_FLOORS), and what
 * of it is switched off. It is kept apart from the classic layout's `loungeAt` and `cornersOff`, which are about another office.
 */
export function futurePlaces(stored) {
  const s = isObj(stored) ? stored : {};
  const picked = Object.entries({ ...BREAK_PLACES, ...OFFICE_FLOORS }).map(([key, ids]) => [key, ids.includes(s[key]) ? s[key] : null]);
  return { ...Object.fromEntries(picked), cornersOff: cornersOff(s.cornersOff) };
}

/** The saved preferences over `defaults`, each value checked: anything odd keeps the default. */
export function prefsFromStore(stored, defaults) {
  const s = stored && typeof stored === 'object' ? stored : {};
  const prefs = { ...defaults };
  for (const k of PREF_KEYS) if (typeof s[k] === 'boolean') prefs[k] = s[k];
  prefs.order = validateOrder(s.order);
  // An older version stored an order only once the owner had arranged it by hand.
  if (typeof s.arranged !== 'boolean') prefs.arranged = prefs.order.length > 0;
  prefs.lang = s.lang === 'zh-CN' || s.lang === 'en' ? s.lang : null;
  prefs.style = officeStyle(s.style);
  prefs.styleChosen = s.style === 'classic' || s.style === 'future';
  prefs.version = isVersion(s.version) ? s.version : null;
  prefs.news = s.news === true;
  prefs.keepStandalone = standaloneKeepId(s.keepStandalone);
  prefs.deskStay = deskStayId(s.deskStay);
  prefs.standaloneAt = standaloneAtId(s.standaloneAt);
  prefs.loungeAt = loungeAtId(s.loungeAt);
  prefs.areaNames = s.areaNames !== false;
  prefs.cornersOff = cornersOff(s.cornersOff);
  prefs.details = DETAILS.includes(s.details) ? s.details : null;
  prefs.tries = Number.isInteger(s.tries) && s.tries > 0 && s.tries <= TRIES ? s.tries : 0;
  prefs.future = futurePlaces(s.future);
  prefs.reqHandle = s.reqHandle !== false;
  prefs.reqHandleAt = handlePlace(s.reqHandleAt);
  prefs.reqFold = REQ_PARTS.filter((k) => Array.isArray(s.reqFold) && s.reqFold.includes(k));
  prefs.size = officeSizeId(s.size);
  prefs.summaries = summariesPick(s.summaries);
  prefs.summaryRules = summaryRules(s.summaryRules);
  prefs.summaryExcept = summaryExcept(s.summaryExcept);
  return prefs;
}

/**
 * What is saved. The office style, the language and the like only once the owner picked one, so that a new default
 * reaches everyone who has not.
 */
export function prefsToStore(prefs) {
  const data = {};
  for (const k of PREF_KEYS) data[k] = prefs[k];
  data.order = validateOrder(prefs.order);
  data.lang = prefs.lang || undefined;
  if (prefs.styleChosen) data.style = officeStyle(prefs.style);
  if (isVersion(prefs.version)) data.version = prefs.version;
  if (prefs.news) data.news = true;
  const keep = standaloneKeepId(prefs.keepStandalone);
  if (keep) data.keepStandalone = keep;
  if (deskStayId(prefs.deskStay)) data.deskStay = prefs.deskStay;
  const at = standaloneAtId(prefs.standaloneAt);
  if (at) data.standaloneAt = at;
  if (loungeAtId(prefs.loungeAt)) data.loungeAt = prefs.loungeAt;
  if (prefs.areaNames === false) data.areaNames = false;
  const off = cornersOff(prefs.cornersOff);
  if (off.length) data.cornersOff = off;
  if (DETAILS.includes(prefs.details)) data.details = prefs.details;
  if (prefs.tries) data.tries = prefs.tries;
  const own = Object.entries(futurePlaces(prefs.future)).filter(([, v]) => v && v.length);
  if (own.length) data.future = Object.fromEntries(own);
  if (prefs.reqHandle === false) data.reqHandle = false;
  if (handlePlace(prefs.reqHandleAt)) data.reqHandleAt = handlePlace(prefs.reqHandleAt);
  if (prefs.reqFold?.length) data.reqFold = prefs.reqFold;
  if (officeSizeId(prefs.size)) data.size = prefs.size;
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

/** An element's text, written only when it is another one. */
function setText(id, s) {
  const el = $(id);
  if (el.textContent === s && !el.children?.length) return;
  el.textContent = s;
  el.__html = null; // setHtml writes again
}

/** The focus on the first of these that can have it: for a window that closes. */
function focusBack(...els) {
  els.find((el) => el && el.isConnected && !el.disabled && el !== document.body && el.getClientRects().length)?.focus({ preventScroll: true });
}

/** Arrows, Home and End among the items of an open menu. */
function moveInMenu(items, ev) {
  const i = items.indexOf(document.activeElement);
  const to = { ArrowDown: (i + 1) % items.length, ArrowUp: (i - 1 + items.length) % items.length, Home: 0, End: items.length - 1 }[ev.key];
  if (to === undefined) return;
  ev.preventDefault();
  items[to].focus();
}

/** A tip beside its `anchor`, a box as getBoundingClientRect() gives it (`opts` as for ui/tips.js placeTip). */
function putTip(el, { left, top, width, height }, opts) {
  const view = { w: document.documentElement.clientWidth || window.innerWidth, h: window.innerHeight };
  const place = placeTip({ anchor: { x: left, y: top, w: width, h: height }, tip: { w: el.offsetWidth, h: el.offsetHeight }, view, ...opts });
  el.dataset.side = place.side;
  el.style.setProperty('--tip-arrow', place.arrow + 'px');
  el.style.left = place.x + 'px';
  el.style.top = place.y + 'px';
}

/** A picture of ours ({ w, h, data }) on a canvas of its size. */
function putPixels(canvas, { w, h, data }) {
  canvas.width = w;
  canvas.height = h;
  canvas.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(data), w, h), 0, 0);
  return canvas;
}

/** Whether someone is out for lunch, from setting off until they are back in. */
function atLunch(office, id) {
  const a = office && office.actors && office.actors.get(id);
  return Boolean(a && a.lunch);
}

/** Icons of the top bar's two buttons and of the items under More (stroked, 16 × 16). */
const CHIP_ICONS = {
  search: '<svg class="chip-svg" viewBox="0 0 16 16" aria-hidden="true"><circle cx="7" cy="7" r="4.5"/><path d="M10.25 10.25l3.25 3.25"/></svg>',
  libraryToggle: '<svg class="chip-svg" viewBox="0 0 16 16" aria-hidden="true"><rect x="2.25" y="2.25" width="11.5" height="11.5" rx="2.5"/><circle cx="8" cy="6.6" r="2"/><path d="M4.6 12.1c.6-1.6 1.9-2.5 3.4-2.5s2.8.9 3.4 2.5"/></svg>',
  more: '<svg class="chip-svg" viewBox="0 0 16 16" aria-hidden="true"><circle cx="3.5" cy="8" r="1"/><circle cx="8" cy="8" r="1"/><circle cx="12.5" cy="8" r="1"/></svg>',
  quietToggle: '<svg class="chip-svg" viewBox="0 0 16 16" aria-hidden="true"><path d="M1.5 8s2.4-4.5 6.5-4.5S14.5 8 14.5 8 12.1 12.5 8 12.5 1.5 8 1.5 8z"/><circle cx="8" cy="8" r="1.9"/></svg>',
  quietHidden: '<svg class="chip-svg" viewBox="0 0 16 16" aria-hidden="true"><path d="M1.5 8s2.4-4.5 6.5-4.5S14.5 8 14.5 8 12.1 12.5 8 12.5 1.5 8 1.5 8z"/><circle cx="8" cy="8" r="1.9"/><path d="M2.5 2.5l11 11"/></svg>',
  soundToggle: '<svg class="chip-svg" viewBox="0 0 16 16" aria-hidden="true"><path d="M2.25 6.1h2.6l3.4-2.85v9.5l-3.4-2.85h-2.6z"/><path d="M10.6 5.9c.65.6 1 1.3 1 2.1s-.35 1.5-1 2.1M12.4 4.2c1.2 1.05 1.85 2.35 1.85 3.8s-.65 2.75-1.85 3.8"/></svg>',
  soundMuted: '<svg class="chip-svg" viewBox="0 0 16 16" aria-hidden="true"><path d="M2.25 6.1h2.6l3.4-2.85v9.5l-3.4-2.85h-2.6z"/><path d="M10.75 6.25l3.5 3.5M14.25 6.25l-3.5 3.5"/></svg>',
  photoShot: '<svg class="chip-svg" viewBox="0 0 16 16" aria-hidden="true"><path d="M2.25 5.5c0-.69.56-1.25 1.25-1.25h1.75l1.1-1.5h3.3l1.1 1.5h1.75c.69 0 1.25.56 1.25 1.25v6.25c0 .69-.56 1.25-1.25 1.25h-9c-.69 0-1.25-.56-1.25-1.25z"/><circle cx="8" cy="8.5" r="2.25"/></svg>',
  yearReport: '<svg class="chip-svg" viewBox="0 0 16 16" aria-hidden="true"><path d="M2.75 3.25h8.5v9c0 .55.45 1 1 1H3.75c-.55 0-1-.45-1-1z"/><path d="M11.25 6.25h2v6c0 .55-.45 1-1 1"/><path d="M4.75 5.5h4.5M4.75 8h4.5M4.75 10.5h2.75"/></svg>',
  changes: '<svg class="chip-svg" viewBox="0 0 16 16" aria-hidden="true"><path d="M2 4.75h12v2.5H2zM2.9 7.25h10.2v5.9c0 .47-.38.85-.85.85h-8.5a.85.85 0 0 1-.85-.85zM8 4.75V14M8 4.75C7 2.2 4.65 1.65 4.45 3.2 4.3 4.3 5.8 4.75 8 4.75zM8 4.75c1-2.55 3.35-3.1 3.55-1.55.15 1.1-1.35 1.55-3.55 1.55z"/></svg>',
  requirements: '<svg class="chip-svg" viewBox="0 0 16 16" aria-hidden="true"><path d="M3.75 14.25V1.75M3.75 2.5h8.5l-1.9 3.1 1.9 3.1h-8.5"/></svg>',
  arrangeToggle: '<svg class="chip-svg" viewBox="0 0 16 16" aria-hidden="true"><path d="M8 1.75v12.5M1.75 8h12.5M6.1 3.65 8 1.75l1.9 1.9M6.1 12.35 8 14.25l1.9-1.9M3.65 6.1 1.75 8l1.9 1.9M12.35 6.1 14.25 8l-1.9 1.9"/></svg>',
  detailsToggle: '<svg class="chip-svg" viewBox="0 0 16 16" aria-hidden="true"><rect x="2.25" y="2.75" width="11.5" height="10.5" rx="2"/><circle cx="5.6" cy="6.3" r="1.35"/><path d="M8.75 6.3h2.5M4.5 10.2h7"/></svg>',
  styleToggle: '<svg class="chip-svg" viewBox="0 0 16 16" aria-hidden="true"><rect x="1.75" y="2.25" width="12.5" height="11.5" rx="1.5"/><path d="M4.25 6.25h2.5M9.25 6.25h2.5M4.25 10.25h2.5M9.25 10.25h2.5"/></svg>',
  xmasToggle: '<svg class="chip-svg" viewBox="0 0 16 16" aria-hidden="true"><path d="M8 1.5v13M2.4 4.75l11.2 6.5M2.4 11.25l11.2-6.5M6.2 2.6 8 4.2l1.8-1.6M6.2 13.4 8 11.8l1.8 1.6"/></svg>',
  newYearToggle: '<svg class="chip-svg" viewBox="0 0 16 16" aria-hidden="true"><path d="M8 2v2.5M8 11.5V14M2 8h2.5M11.5 8H14M3.75 3.75l1.75 1.75M10.5 10.5l1.75 1.75M3.75 12.25 5.5 10.5M10.5 5.5l1.75-1.75"/><circle cx="8" cy="8" r="1.25"/></svg>',
  springToggle: '<svg class="chip-svg" viewBox="0 0 16 16" aria-hidden="true"><path d="M8 1v1.5M6 2.5h4M6 12.5h4M8 12.5V15M4.25 7.5c0-2.76 1.68-5 3.75-5s3.75 2.24 3.75 5-1.68 5-3.75 5-3.75-2.24-3.75-5zM8 2.5c-1.2 1.2-1.7 3-1.7 5s.5 3.8 1.7 5c1.2-1.2 1.7-3 1.7-5s-.5-3.8-1.7-5z"/></svg>',
  demoToggle: '<svg class="chip-svg" viewBox="0 0 16 16" aria-hidden="true"><rect x="2.25" y="3.25" width="11.5" height="8.5" rx="1.5"/><path d="M5.5 14h5M8 11.75V14M6.75 5.75 9.75 7.5 6.75 9.25z"/></svg>',
  demoTime: '<svg class="chip-svg" viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="5.75"/><path d="M8 4.75V8l2.25 1.5"/></svg>',
  keepStandalone: '<svg class="chip-svg" viewBox="0 0 16 16" aria-hidden="true"><path d="M4.25 1.75h7.5M4.25 14.25h7.5M5 1.75v2.1c0 1.2.6 2.3 1.6 3L8 8l1.4-1.15c1-.7 1.6-1.8 1.6-3v-2.1M5 14.25v-2.1c0-1.2.6-2.3 1.6-3L8 8l1.4 1.15c1 .7 1.6 1.8 1.6 3v2.1"/></svg>',
  deskStay: '<svg class="chip-svg" viewBox="0 0 16 16" aria-hidden="true"><path d="M5 2.25h6v5.5H5zM3.5 8.75h9M8 8.75v3.25M4.5 14 8 12l3.5 2"/></svg>',
  standaloneAt: '<svg class="chip-svg" viewBox="0 0 16 16" aria-hidden="true"><path d="M2.25 4h6M2.25 8h6M2.25 12h6M12.5 2.75v10.5M10.5 4.75l2-2 2 2M10.5 11.25l2 2 2-2"/></svg>',
  officeSize: '<svg class="chip-svg" viewBox="0 0 16 16" aria-hidden="true"><circle cx="7" cy="7" r="4.75"/><path d="M10.5 10.5l3.75 3.75M5 7h4M7 5v4"/></svg>',
  officeParts: '<svg class="chip-svg" viewBox="0 0 16 16" aria-hidden="true"><path d="M2.25 4.5 3.5 5.75 5.75 3.25M2.25 11.25l1.25 1.25L5.75 10M8.25 4.5h5.5M8.25 11.25h5.5"/></svg>',
  loungeAt: '<svg class="chip-svg" viewBox="0 0 16 16" aria-hidden="true"><path d="M3.25 7V5.25a1.5 1.5 0 0 1 1.5-1.5h6.5a1.5 1.5 0 0 1 1.5 1.5V7M1.75 8.25a1.25 1.25 0 0 1 2.5 0V10h7.5V8.25a1.25 1.25 0 0 1 2.5 0v4h-12.5zM3.75 12.25v1.5M12.25 12.25v1.5"/></svg>',
  floors: '<svg class="chip-svg" viewBox="0 0 16 16" aria-hidden="true"><rect x="1.75" y="2.75" width="12.5" height="10.5" rx="1"/><path d="M1.75 6.25h12.5M1.75 9.75h12.5M6 2.75v3.5M10.5 6.25v3.5M5 9.75v3.5"/></svg>',
  sportsAt: '<svg class="chip-svg" viewBox="0 0 16 16" aria-hidden="true"><path d="M2.25 6.25v3.5M4.25 4.75v6.5M4.25 8h7.5M11.75 4.75v6.5M13.75 6.25v3.5"/></svg>',
  langToggle: '<svg class="chip-svg" viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="6.25"/><path d="M1.75 8h12.5M8 1.75c1.9 1.8 2.8 3.9 2.8 6.25S9.9 12.45 8 14.25M8 1.75C6.1 3.55 5.2 5.65 5.2 8s.9 4.45 2.8 6.25"/></svg>',
};

/** An item's icon under More; the eye and the speaker show how they are set. */
function chipIcon(item) {
  if (item.id === 'quietToggle' && item.checked) return CHIP_ICONS.quietHidden;
  if (item.id === 'soundToggle' && !item.checked) return CHIP_ICONS.soundMuted;
  return CHIP_ICONS[item.id] || '';
}

/** Once the page had a chance to paint, so that a "working…" line shows before a long step. */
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

/** setHtml for buttons drawn again as things go on: the focus stays on the same one (by one of the data-`keys`). */
function setButtons(el, html, ...keys) {
  const was = el.contains(document.activeElement) ? document.activeElement.dataset : {};
  const key = keys.find((k) => was[k] !== undefined);
  const on = was[key];
  if (!setHtml(el, html)) return false;
  if (key) [...el.querySelectorAll('button')].find((b) => b.dataset[key] === on && !b.disabled)?.focus({ preventScroll: true });
  return true;
}

/** The same for switches: when only their state changed they are turned in place, so that they are seen to move. */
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
 * Light or dark as Cindy means it: the color-scheme it injects into plugin pages. The system's is only a fallback, until
 * that lands and in the preview.
 */
function detectDark(doc, win) {
  try {
    const cs = String(win.getComputedStyle(doc.documentElement).colorScheme || '').trim();
    if (cs === 'dark') return true;
    if (cs === 'light') return false;
  } catch (_) { /* ignore */ }
  return Boolean(win.matchMedia && win.matchMedia('(prefers-color-scheme: dark)').matches);
}

/** Cindy's theme tokens the canvas needs, as #rrggbb ('' when they cannot be). */
function readTokens(doc, win) {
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

/** What the logic page may send: a welcome, word of changed looks, a result, or a snapshot of the right shape. */
export function validLogicMessage(m) {
  if (!isObj(m)) return false;
  if (m.type === 'welcome') return true;
  if (m.type === 'looks') return true; // a custom look was changed from a chat: read them again
  if (m.type === 'result') return typeof m.reqId === 'string' && m.reqId.length <= 120;
  if (m.type !== 'snapshot') return false;
  const snap = m.snapshot;
  if (!isObj(snap) || snap.v !== 1) return false;
  if (m.pictures !== undefined && !isObj(m.pictures)) return false;
  for (const k of ['companions', 'projects', 'sessions']) {
    const src = snap[k];
    if (src === undefined || src === null) continue;
    if (!isObj(src) || (src.items !== undefined && !Array.isArray(src.items))) return false;
  }
  return true;
}

/** Who else is in a group chat, for the hover card: its other buddies in the office and how many colleagues; '' for nobody. */
function groupWithLine(others, colleagues, t, lang) {
  const n = colleagues > 0 ? colleagues : 0;
  if (!others.length) return n ? counted(t, 'reqs_grpHcColleagues', n) : '';
  const names = joinNames(others.slice(0, 3), lang);
  if (others.length > 3) return n ? counted(t, 'reqs_grpHcWithMore', n, { names, m: others.length }) : t('reqs_hcWithMore', { names, n: others.length });
  if (!n) return t('reqs_hcWith', { names });
  // The sentence's own "and" comes before the colleagues: "With A, B and 2 colleagues".
  return counted(t, 'reqs_grpHcWith', n, { names: others.join(lang === 'zh' ? '、' : ', ') });
}

/**
 * The hover card's last part: the requirements someone is in (two at most), each with who else of it is in the office;
 * '' for none. `view`: requirementView over `model`; `lang` 'zh' or 'en'.
 */
export function reqHoverHtml(view, model, id, t, lang) {
  const qs = reqsAt(view, id);
  if (!qs.length || !model) return '';
  const esc = escHtml;
  const parts = qs.slice(0, 2).map((q) => {
    const all = (view.members.get(q.id) || []).map((x) => model.entities.get(x)).filter(Boolean);
    // Of a group chat its buddies are named, and what they sent from it is counted.
    const sent = q.auto ? all.filter((x) => x.kind !== 'companion').length : 0;
    const others = all.filter((x) => x.id !== id && !(q.auto && x.kind !== 'companion'))
      .map((x) => (x.kind === 'companion' ? x.name : truncateText(x.title || t('untitled'), 16)));
    const names = joinNames(others.slice(0, 3), lang);
    const line = q.auto ? groupWithLine(others, q.colleagues, t, lang) : !others.length ? '' : others.length <= 3 ? t('reqs_hcWith', { names }) : t('reqs_hcWithMore', { names, n: others.length });
    return `<div class="hc-req${q.auto ? ' is-group' : ''}" style="${reqStyle(q.color)}"><div class="hc-req-name">${reqSwatch(q)}<span class="hc-req-text">${esc(t(q.auto ? 'reqs_grpHc' : 'reqs_hc', { name: q.name }))}</span>${reqSource(q)}</div>` +
      (line ? `<div class="hc-meta">${esc(line)}</div>` : '') + (sent ? `<div class="hc-meta">${esc(counted(t, 'sent_ofGroup', sent))}</div>` : '') + '</div>';
  });
  // The rest is counted: requirements, group chats, or both.
  const rest = qs.slice(parts.length);
  const groups = rest.filter((q) => q.auto).length;
  const more = !rest.length ? '' : counted(t, !groups ? 'reqs_hcMore' : groups === rest.length ? 'reqs_grpHcMore' : 'reqs_grpHcMoreBoth', rest.length);
  return `<div class="hc-reqs">${parts.join('')}${more ? `<div class="hc-meta">${esc(more)}</div>` : ''}</div>`;
}

function sameReqs(a, b) {
  return a === b || JSON.stringify(a) === JSON.stringify(b);
}

export class Bridge {
  // The plugin's own pages reach the logic page over a BroadcastChannel; the title-bar view, on an origin of its own, has
  // AppBridge (host/apphost.js). The other pages are heard too when they saved something in /kv (onPrefs).
  constructor(onSnapshot, onConnected) {
    this.viewId = Math.random().toString(36).slice(2) + Date.now().toString(36);
    this.ch = new BroadcastChannel(CHANNEL_NAME);
    this.pending = new Map();
    this.onSnapshot = onSnapshot;
    this.onConnected = onConnected;
    this.onPrefs = null;
    this.connected = false;
    this.pictures = new Pictures();
    this.asked = ''; // the pictures asked for, once each
    this.ch.onmessage = (ev) => this._onMessage(ev.data);
    this.hb = null;
    this.stopped = false;
  }
  async start() {
    try {
      await fetch('/wake');
    } catch (_) { /* asked again below */ }
    this._hello();
    // Keep nudging until the logic page answers (it may still be booting).
    let tries = 0;
    const nudge = setInterval(() => {
      if (this.connected || ++tries > 40) return clearInterval(nudge);
      if (tries % 8 === 0) fetch('/wake').catch(() => {});
      this._hello();
    }, 400);
  }
  /**
   * Says hello, and again in a while: the logic page forgets a page on show within seconds, a hidden one only after
   * minutes. Not after the goodbye: a page that closes is told it is hidden once more, and would be kept that long.
   */
  _hello() {
    if (this.stopped) return;
    const visible = document.visibilityState !== 'hidden';
    clearTimeout(this.hb);
    this.hb = setTimeout(() => this._hello(), visible ? HEARTBEAT_MS : HELLO_HIDDEN_MS);
    this.ch.postMessage({ type: 'hello', viewId: this.viewId, visible });
  }
  stop() {
    this.stopped = true;
    clearTimeout(this.hb);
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
    // Another page saved something in /kv.
    if (m && m.type === 'prefs' && typeof m.viewId === 'string' && m.viewId !== this.viewId) {
      if (this.onPrefs) this.onPrefs();
      return;
    }
    if (!validLogicMessage(m)) return;
    if (m.type === 'snapshot') {
      this.connected = true;
      this.onConnected();
      const { pictures } = m.snapshot;
      const complete = this.pictures.into(m.snapshot, m.pictures);
      this.onSnapshot(m.snapshot);
      if (complete || this.asked === pictures) return;
      this.asked = pictures;
      this.ch.postMessage({ type: 'pictures', viewId: this.viewId }); // this page never got these
    } else if (m.type === 'result' && m.reqId && this.pending.has(m.reqId)) {
      const done = this.pending.get(m.reqId);
      this.pending.delete(m.reqId);
      done(m);
    } else if (m.type === 'welcome') {
      this.connected = true;
      this.onConnected();
    } else if (m.type === 'looks' && this.onLooks) {
      this.onLooks();
    }
  }
}

export class App {
  constructor(opts) {
    // 'plugin': a page of the plugin's own in Cindy; 'app': the view Cindy opens from its title bar; 'standalone': the
    // preview on demo data, without Cindy.
    this.mode = opts.mode;
    this.host = opts.host || null; // app: the connected MCP Apps App
    this.fixedSnapshot = opts.snapshot || null; // standalone: render a given snapshot instead of demo
    // How this page reads and writes /kv, and the lock the plugin's pages share around it: through the plugin's tool in
    // the title-bar view, which can reach neither by itself.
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
    // What of these is saved: prefsToStore. `lang` null: Cindy's.
    this.prefs = { xmas: true, spring: true, newYear: true, demo: this.mode === 'standalone', hideQuiet: false, muted: false, photoNames: false, orcaIdle: false, reqHandleAt: null, order: [], arranged: false, lang: null, style: 'future', styleChosen: false, version: null, news: false, keepStandalone: null, deskStay: null, standaloneAt: null, loungeAt: null, size: null, areaNames: true, cornersOff: [], details: null, tries: 0, future: futurePlaces(null), reqHandle: true, reqFold: [], summaries: null, summaryRules: summaryRules(null), summaryExcept: [] };
    // The demo's own order and exceptions stay in this page: made-up projects never go into storage.
    this.demoOrder = { order: [], arranged: false };
    this.demoExcept = [];
    // Arrange mode: the block picked, the drag under way and where it would land.
    this.arrange = { on: false, sel: null, drag: null, drop: null };
    this.tipId = null; // the tip on show, by its id
    this.seatMemory = new Map();
    this.pets = null; // the cat petted today: { day, n } (office/cues.js)
    this.demoPets = null; // the demo's own, never stored: its clock may be on another day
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
    this.selectedChat = ''; // the chat of theirs that the details were opened for
    this.selectedDesk = false; // picked by their desk, which they need not be at
    this.hoverId = null;
    this.hoverDesk = false; // the pointer is on their desk, not on them: it is in their area
    this.hoverRest = ''; // the area whose "+2" the pointer is on, and the one whose the keys are at
    this.restStop = '';
    this.sentAll = null; // of whom the details list everything they sent out (ui/sentlist.js)
    // On the card (ui/personcard.js): whose long text is there in full, whose empty desks are unfolded, and which request is.
    Object.assign(this, { sayWhole: null, recapWhole: null, quietOf: null, askOpen: null });
    this.bubbles = new Map(); // entity id → { text, until, kind }
    this.meetRoom = new MeetingRoom(this);
    this.pinch = { at: 0, sum: 0, done: false }; // the pinch under way (_onPinch)
    this.lastStatus = new Map();
    this.primed = false;
    this.tick = 0;
    this.timer = null; // the frames, and whether the owner is looking (_loop)
    this.presenceTimer = null;
    this.visible = true;
    this.folded = false; // the frame this page sits in is folded away, though the page counts as visible
    this.covered = false; // the workbench is over the whole page: the office behind it rests (_cover)
    this.steppedAt = 0; // when the office took its last step
    this.stale = true; // the picture is behind what it should show (_frame)
    this.renderer = null;
    this.bridge = null;
    // Custom looks: who wears which (look key → reference, looks/customstore.js), the owner's library, the pictures decoded
    // so far (by version), and the window while it is open.
    this.lookAssign = {};
    this.lookLibrary = {};
    this.lookCache = new Map();
    this.looksSeq = 0;
    this.lookOpen = false;
    this.lookUi = null;
    this.lookJob = 0;
    this.lookTpl = new Map();
    // Requests answered here: ref → { state: 'busy' | 'done' | 'cancelled' | 'error', decision, code, picks }; and those
    // on show.
    this.asks = new Map();
    this.askItems = [];
    // The page's own gate counts only where there is no logic page to ask (the preview).
    this.sounds = new SoundPlayer(typeof window !== 'undefined' ? window : globalThis);
    this.soundGate = new SoundGate();
    // While you were away (office/away.js): when the owner last looked, everyone's status then, what ended since.
    this.presence = new Presence(Date.now());
    this.lastInputAt = Date.now();
    this.seenStatuses = new Map();
    this.awayEvents = [];
    this.awayRows = [];
    this.awayNext = {};
    this.demoAnswered = new Map(); // the demo's requests answered in this page
    // The search as last typed and found: in this page's memory only, made when it is first opened.
    this.search = null;
    this.searchOpen = false;
    this.searchSaid = ''; // what screen readers were last told of it
    this.searchShown = ''; // the search whose results the list shows
    this.summariesAt = 0; // when a choice of summaries was last picked here (real clock)
    this.help = {}; // why the tip of the "?" is up in the menu (_helpBy)
    // Requirements (requirements/requirements.js): the owner's, and the demo's in this page only; `reqs` is the list in use.
    // A change is an op, applied here at once and merged into what is stored under the shared lock (_saveReqs); reqUnsaved:
    // not written yet. reqView: what they make of the office now.
    this.liveReqs = [];
    this.demoReqs = null;
    // What only the logic page has of them (requirements/book.js tellItem): the texts, whom each was handed to, what an agent handed in; and what a
    // new conversation starts with. As of its revision `rev`. The demo has its own, in this page only.
    this.liveInfo = { rev: null, items: new Map(), sends: new Map(), start: null, pieces: new Map() };
    this.demoInfo = null;
    this.infoReading = null; // the reading under way, and whether something is new since it began
    this.infoStale = false;
    this.infoFor = undefined; // the revision a snapshot told of when it was asked for last
    this.infoFailed = 0; // when it got no answer
    this.reqTurning = false;
    this.reqUnsaved = [];
    this.reqView = null;
    this.groups = validateGroups(null); // the group chats of the last snapshot
    this.reqWrite = null; // the write under way
    this.reqAgain = false; // another change came while it was
    this.reqSeq = 0; // up with every change here and every write: a read from before one is dropped
    this.reqReading = false;
    this.reqReadAgain = false;
    this.reqReadAt = 0;
    this.reqMenu = null; // the details panel's menu: { id (whose), form (the new requirement's name, while it is one) }
    this.bench = new Workbench(this._benchHost()); // the requirements and the board, in one window beside the office or over it
    // What a group chat said that somebody is at.
    this.askedWords = new AskedWords({ ask: (id) => (this.prefs.demo || !this.bridge ? demoAsked(id, this._l()) : this.bridge.request('asked', { id })), came: (id) => this._askedCame(id) });
    this.only = null; // what alone is at full strength, as office/only.js onlyThis has it
    this.officeMenu = new OfficeMenu(this, CHIP_ICONS); // the menu on a right-click in the office, and the double click
    this.notes = new Notes(this._notesHost()); // the owner's notes on the whiteboard, and their part of its details
    this.notesPanel = new NotesPanel(this._notesHost());
    this.tryCard = new TryCard(this);
  }

  /** The requirements of the data in use: the demo's (page memory only) or the owner's. */
  get reqs() {
    if (!this.prefs.demo) return this.liveReqs;
    if (!this.demoReqs) this.demoReqs = demoRequirements(this._l());
    return this.demoReqs;
  }

  set reqs(list) {
    if (this.prefs.demo) this.demoReqs = list;
    else this.liveReqs = list;
  }

  /**
   * What there is to them besides, of the data in use: { items (id → { text, sends, report }), sends (id → those alone), start, pieces (what the
   * conversations of the group chats are called that wait or were accepted, by their id in requirementView: requirements/book.js pieceNote) }.
   */
  get reqInfo() {
    if (!this.prefs.demo) return this.liveInfo;
    if (!this.demoInfo) this.demoInfo = new DemoHandouts(this._l());
    return this.demoInfo;
  }

  /** The requirements over the office as it is now; null without one. */
  _viewReqs(now = Date.now()) {
    return this.model ? requirementView(this.reqs, this.model.entities, withPieces(this.groups, this.reqInfo.pieces), now, this.reqInfo.sends, this.reqInfo.pieces) : null;
  }

  async start() {
    this.canvas = $('office');
    const motion = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    this.reducedMotion = Boolean(motion?.matches);
    motion?.addEventListener?.('change', ev => this._motionPreference(ev.matches));
    window.addEventListener('pagehide', () => {
      this._finishOfficeWait(false);
      this._settleMotion();
    });
    this.renderer = new Renderer(this.canvas);
    if (this.mode === 'app') {
      // The theme and the language are known at once, but the saved switches may have to wake the plugin first: no light
      // flash in a dark sidebar meanwhile.
      await this._loadLang();
      this._applyTheme();
      this._waitForOffice();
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
      const onConnected = () => { if (!this.prefs.demo) this._showNotice(null); };
      this.bridge = this.mode === 'app'
        ? new AppBridge(this.host, onSnapshot, onConnected, { validSnapshot: (s) => validLogicMessage({ type: 'snapshot', snapshot: s }) })
        : new Bridge(onSnapshot, onConnected);
      this.bridge.onLooks = () => this._loadLooks(null);
      this.bridge.onPrefs = () => this._readReqs(true);
      this.bridge.start();
      this._waitForOffice();
      window.addEventListener('pagehide', () => {
        this.bench.end();
        if (this.bridge) this.bridge.stop();
      });
    }
    if (this.fixedSnapshot) {
      this.prefs.demo = false;
      this._ingest(this.fixedSnapshot);
    } else if (this.prefs.demo || this.mode === 'standalone') this._useDemo();
    this._resize();
    this._loop();
    this.ready = true; // from here on a change of the host context is applied (hostContextChanged)
    this._startNews();
  }

  /** The owner's language, else Cindy's (/app-context, or the host context in the title-bar view; the preview: `?lang=en`). */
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
    this.lang = this.prefs.lang || auto;
    this._applyLang();
  }

  _applyLang() {
    this.t = makeT(this.lang);
    document.documentElement.lang = this.lang;
  }

  _setLang(lang) {
    if (lang !== 'zh-CN' && lang !== 'en') return;
    this.prefs.lang = lang;
    this._savePrefs('lang');
    this._switchLang(lang);
  }

  /** Everything on screen in another language at once. */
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
    this.bench.settings();
    // Those the owner named keep their name.
    if (this.demoReqs) this.demoReqs = relabelDemoRequirements(this.demoReqs, this._l());
    this.demoInfo?.relabel(this._l());
    if (this.prefs.demo) this.askedWords.clear(); // the demo's words, in the other language
    this.notes.demo = demoNotes(this._l(), this.notes.demo);
    const now = Date.now();
    if (this.prefs.demo && !this.fixedSnapshot) this._ingest(this._demoNow(now));
    else if (this.snapshot) this._ingest(this.snapshot);
    this._renderChrome();
    this._renderSearch();
    this._paint();
    this._say(this.t('langChanged', { name: this.t('langName') }));
  }

  /** The labels for screen readers written in the page's markup, in the interface language. */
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
    this.newsFrom = updatedFrom(stored);
    if (this.mode === 'standalone') this.prefs.demo = true;
    this.liveReqs = validateRequirements(stored.requirements);
    this.notes.take(stored.notes);
    this.pets = this.kvFetch ? stored.pets || null : null;
    // From the object just read, or read again when that failed.
    this.looksLoaded = this._loadLooks(this._looksWhere() === 'kv' && this.prefsRead ? stored : null);
  }

  /**
   * Saves the switches named (`keys`; all when none are), merged with what is stored under the shared lock. Only those:
   * every page has its own copy, and writing all would put an old value back over one just changed in another page.
   */
  async _savePrefs(...keys) {
    const all = prefsToStore(this.prefs);
    const data = keys.length ? Object.fromEntries(keys.map((k) => [k, all[k]])) : all;
    if (this.kvFetch) {
      try {
        await updateKv(data, { fetchFn: this.kvFetch, locks: this.kvLocks });
      } catch (_) { /* best effort */ }
    } else {
      try {
        let cur = {};
        try {
          cur = JSON.parse(localStorage.getItem('office-buddies-prefs') || '{}') || {};
        } catch (_) { cur = {}; }
        const next = { ...(isObj(cur) ? cur : {}) };
        for (const [k, v] of Object.entries(data)) {
          if (v === undefined) delete next[k];
          else next[k] = v;
        }
        localStorage.setItem('office-buddies-prefs', JSON.stringify(next));
      } catch (_) { /* ignore */ }
    }
  }

  _settleMotion() {
    stopMotion();
    this.sumMove?.();
  }

  _motionPreference(reduced) {
    this.reducedMotion = reduced;
    this.officeWait?.host.classList.toggle('co-still', reduced);
    if (this.office) this.office.reduced = reduced;
    this.bench.settings();
    this.notices?.setReduced(reduced);
    if (!reduced) return;
    this._settleMotion();
    clearInterval(this.lookWalkTimer);
    clearInterval(this.lookPickTimer);
    $('reportUnder').hidden = true;
    $('reportPage').classList.remove('is-prev', 'is-next');
    for (const id of ['scroller', 'searchBody', 'lookBody', 'galleryBody', 'reqBody']) {
      const el = $(id);
      el?.scrollTo?.({ top: el.scrollTop, left: el.scrollLeft, behavior: 'instant' });
    }
  }

  _applyTheme() {
    const dark = this.mode === 'app' ? this._applyHostStyles() : detectDark(document, window);
    document.documentElement.classList.toggle('theme-dark', dark);
    // In the title-bar view office.css maps them from the host's --color-* variables.
    const tokens = this.mode === 'plugin' || this.mode === 'app' ? readTokens(document, window) : {};
    const sig = `${dark}|${tokens.surface}|${tokens.error}|${tokens.success}|${tokens.info}|${tokens.elevated}|${tokens.accent}`;
    if (sig !== this.themeSig || !this.theme) {
      if (this.themeSig) this._settleMotion();
      this.themeSig = sig;
      this.theme = themeWithTokens(THEMES[dark ? 'dark' : 'light'], tokens);
      this.renderer.setTheme(this.theme);
      this.stale = true;
      this._renderBrand();
      this._renderChrome();
      if (this.lookOpen) {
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
      if (this.renderer.setWallpaper(bg === 'rgba(0, 0, 0, 0)' || bg === 'transparent')) this.stale = true;
    }
    if (this.covered && this.stale) this._paint(); // no frame follows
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
   * The title-bar view's theme and colours, from the host context: Cindy injects none into a page on an origin of its own.
   * office.css takes them from data-host-theme and the variables set here. Returns whether it is dark.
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

  /** Cindy's theme, colours or language changed. Before the office is up there is nothing to do: start() reads them. */
  hostContextChanged() {
    if (this.mode !== 'app' || !this.ready) return;
    this._applyTheme();
    const locale = hostLocale(this._hostContext());
    if (locale && !this.prefs.lang) this._switchLang(resolveLang(locale));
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
    this._bindReqs();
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
      this._settleMotion();
      this.bench.fit();
      this._fitTopbar();
      this._resize();
      if (this.tipId) this._placeTip();
      if (this.newsOpen) this._placeNews();
      if (this.menuOpen) this._placeMenu();
      if (this.searchOpen) this._placeSearch();
    });
    if (window.ResizeObserver) new ResizeObserver(() => this._resize()).observe($('stage'));
    if (window.IntersectionObserver) {
      new IntersectionObserver((seen) => {
        this.folded = !seen.at(-1).isIntersecting;
        this._loop();
      }).observe($('stage'));
    }
    this.visible = document.visibilityState !== 'hidden';
    document.addEventListener('visibilitychange', () => {
      this.visible = document.visibilityState !== 'hidden';
      this._loop();
      if (!this.visible) this._settleMotion();
      if (this.bridge) this.bridge._hello();
      if (!this.visible) return;
      this._readReqs(); // another page may have changed the requirements meanwhile
      this.bench.news(); // the board may have moved on while nobody looked
    });
    const c = this.canvas;
    c.addEventListener('mousemove', (ev) => this._onHover(ev));
    $('scroller').addEventListener('wheel', (ev) => this._onPinch(ev), { passive: false });
    c.addEventListener('mouseleave', () => {
      this._pointTo(null);
      this._hideLabelTip();
    });
    $('scroller').addEventListener('scroll', () => {
      this._hideLabelTip();
      if (this.reqMenu?.at) this._closeReqMenu(false); // opened in the office, not under a button
    }, { passive: true });
    c.addEventListener('click', (ev) => this._onClick(ev));
    c.addEventListener('keydown', (ev) => this._onKey(ev));
    c.addEventListener('focusout', () => {
      if (!this.restStop || this.officeMenu.at) return;
      this.restStop = '';
      this._paint();
    });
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
    for (const id of ['spFrom', 'spSay', 'spWork', 'spFields']) $(id).addEventListener('click', (ev) => this._onDetails(ev));
    this._bindNews();
    $('quietShow').addEventListener('click', () => this._setHideQuiet(false));
    // Browsers may keep sounds quiet until the page is clicked: every click or key wakes the player.
    const unlock = () => this.sounds.unlock();
    document.addEventListener('pointerdown', unlock, true);
    document.addEventListener('keydown', unlock, true);
    // The ring round what has the focus is for whoever uses the keys. The browser draws it after a press with the pointer as well, where the page
    // moves the focus on by itself.
    const byPointer = (on) => document.documentElement.classList.toggle('by-pointer', on);
    document.addEventListener('pointerdown', () => byPointer(true), true);
    document.addEventListener('keydown', (ev) => {
      if (/^(?:Tab|Enter|Escape|Home|End| |Arrow\w+|Page\w+)$/.test(ev.key)) byPointer(false);
    }, true);
    $('stats').addEventListener('click', (ev) => {
      const btn = ev.target.closest('[data-stat]');
      if (!btn || !this.model) return;
      const key = btn.getAttribute('data-stat');
      if (key === 'only') return this._setOnly(null);
      const status = { waiting: 'awaiting', errors: 'error', busy: 'running', done: 'done' }[key];
      if (status) this._cycleStatus(status);
    });
    this.officeMenu.bind();
    this.notesPanel.bind();
    this.tryCard.bind();
    // Esc ends 「只看」, wherever the focus is when nothing else took the key; on the office the details go first (_onKey).
    document.addEventListener('keydown', (ev) => {
      if (ev.key === 'Escape' && this.only && !ev.defaultPrevented && !ev.isComposing && ev.target !== this.canvas) this._setOnly(null);
    });
  }

  /** A press on something in the details: somebody or a chat to go to, more of a list or a text, a way out to Cindy. */
  _onDetails(ev) {
    const at = (attr) => ev.target.closest(`[data-${attr}]`);
    const who = this.model?.entities.get(this.selectedId);
    const id = this._cardOf(who)?.id || this.selectedId;
    const toggle = (what) => {
      this[what] = this[what] === id ? null : id;
      this._renderPanel();
    };
    if (at('stages')) {
      const open = who?.open?.taskId || who?.open?.sessionId;
      if (open) this._openSearch({ id: open, title: who.title || this.t('untitled') });
      return;
    }
    if (at('sent-more')) {
      this.sentAll = this.selectedId;
      this._renderPanel();
      const [list, n] = this._details() === 'card' ? [$('spWork').querySelectorAll('.pc-go'), ROWS_SHOWN] : [$('spFields').querySelectorAll('.sp-work [data-pick]'), SENT_SHOWN];
      return list[n]?.focus({ preventScroll: true });
    }
    if (at('whole')) return toggle('sayWhole');
    if (at('recap')) return toggle('recapWhole');
    if (at('quiet')) {
      toggle('quietOf');
      const rows = $('spWork').querySelectorAll('.pc-row');
      if (this.quietOf) rows[rows.length - 1]?.scrollIntoView({ block: 'nearest', behavior: this.reducedMotion ? 'auto' : 'smooth' });
      return;
    }
    const asked = at('asked');
    if (asked) return asked.dataset.asked === 'go' ? void this._toGroup(id) : toggle('askedWhole');
    const chat = at('chat');
    // A chat that a task was sent from is the buddy's who sent it.
    if (chat) return void this._openChat(who?.kind === 'companion' ? who : this.model?.entities.get(who?.sentBy) || who, chat.dataset.chat);
    const out = at('out')?.dataset.out;
    if (out) return void (this.model?.entities.has(out) ? this._openInCindy(this.model.entities.get(out).open) : this._openChat(who, out));
    const meet = ev.target.closest('[data-meet], [data-meet-copy]');
    if (meet) return void this._meetAct(meet);
    const lane = at('lane'), pick = at('pick');
    if (lane && who) this._select(who.id, false, lane.dataset.lane);
    else if (pick && this.model?.entities.has(pick.dataset.pick)) this._select(pick.dataset.pick, true);
    else return;
    if (!(lane || pick).isConnected) $('spClose').focus({ preventScroll: true }); // the name went with the panel it was in
  }

  /** Hides the projects with nothing new for a while, or shows them again. */
  _setHideQuiet(on) {
    this.prefs.hideQuiet = on;
    this._savePrefs('hideQuiet');
    if (this.snapshot) this._ingest(this.snapshot);
    this._renderChrome();
  }

  /** Demo data on or off; the preview has nothing else. `sure`: asked about an unsaved draft already. */
  _toggleDemo(sure = false) {
    if (this.mode === 'standalone' || (!sure && this.bench.guard(() => this._toggleDemo(true)))) return;
    this.prefs.demo = !this.prefs.demo;
    this._savePrefs('demo');
    if (!this.prefs.demo) this._clockBack(); // real data only on the real clock
    else {
      this.demoOrder = { order: [], arranged: false };
      this.demoExcept = [];
      this.demoReqs = null;
      this.demoInfo = null;
    }
    withoutMotion(() => {
      this._dataSwitched();
      this._freshOffice();
    });
    if (this.prefs.demo) this._useDemo();
    else {
      this._useLive();
      this._readReqs(true); // what another page changed while the demo was on
    }
    this._renderChrome();
  }

  /**
   * Real data swapped for the demo, or back. The demo is there to show the office to others, so nothing of the other data
   * may stay on screen or come up later: the card of what happened while away, the words last said, a photo or report, what
   * was searched. The people and what hangs on them go with _freshOffice.
   */
  _dataSwitched() {
    this.askedWords.clear();
    this.askedWhole = null;
    this._awayAfresh();
    const live = $('srLive');
    if (live) live.textContent = '';
    this._closePhoto();
    this._closeReport();
    this._dropSearch();
    this._closeReqMenu(false);
    this.only = null;
    this.notesPanel.reset();
    this.bench.end();
  }

  /** Demo data only: the office clock at one of the demo's times, or the real one for 'now'. The demo starts again from there. */
  _setDemoTime(id) {
    if (!this.prefs.demo) return;
    const target = demoTimeAt(id, realNow(), { spring: SPRING_FESTIVAL, rainyDay, nextLightning });
    this.demoTime = target == null ? 'now' : id;
    const was = Date.now();
    setDemoClock(target);
    this._clockJumped();
    // What was made or accepted in the demo stays as long ago as it was.
    this.demoReqs = shiftDemoRequirements(this.reqs, Date.now() - was);
    this.reqInfo.shift(Date.now() - was);
    this._freshOffice();
    this._useDemo(demoAge(id));
    this._renderChrome();
    this.renderer.invalidate();
    this._paint();
  }

  _clockBack() {
    const moved = this.demoTime && this.demoTime !== 'now';
    this.demoTime = 'now';
    setDemoClock(null);
    if (moved) this._clockJumped();
  }

  /** What remembers a moment of the old clock starts again: the jump would read as days away, or as a sound hours ahead. */
  _clockJumped() {
    this._awayAfresh();
    this.soundGate = new SoundGate();
  }

  _toggleStyle() {
    this.prefs.style = this.prefs.style === 'classic' ? 'future' : 'classic';
    this.prefs.styleChosen = true;
    this._savePrefs('style');
    // Another layout version starts with everyone in place, instead of the whole cast walking across.
    this._freshOffice();
    if (this.snapshot) this._ingest(this.snapshot);
    this._renderChrome();
  }

  /** What the details of somebody are (ui/personcard.js DETAILS): 'card' or 'list'. */
  _details() {
    return pickOf(DETAILS, this.prefs.details);
  }

  _toggleDetails() {
    this.prefs.details = this._details() === 'card' ? 'list' : 'card';
    this._savePrefs('details');
    this._renderChrome();
    if (this.selectedId) this._renderPanel();
  }

  _toggleXmas() {
    this.prefs.xmas = !this.prefs.xmas;
    this._savePrefs('xmas');
    this._renderChrome();
    this.renderer.invalidate();
  }

  _toggleSpring() {
    this.prefs.spring = !this.prefs.spring;
    this._savePrefs('spring');
    this._renderChrome();
    this._paint();
  }

  _toggleNewYear() {
    this.prefs.newYear = !this.prefs.newYear;
    this._savePrefs('newYear');
    this._renderChrome();
    this._paint();
  }

  /** How long the conversation area keeps its people. The logic page reads it again, for how far back it looks. */
  async _setKeep(id) {
    const v = standaloneKeepId(id);
    if (!v) return;
    this.prefs.keepStandalone = v;
    if (this.snapshot) this._ingest(this.snapshot);
    this._renderChrome();
    await this._savePrefs('keepStandalone');
    this._tellSaved();
  }

  /** How long someone stays at their desk once they are done; for whoever is on a break, or still sits there, it counts at once. */
  async _setDeskStay(id) {
    const v = deskStayId(id);
    if (!v) return;
    this.prefs.deskStay = v;
    if (this.office) this.office.stayMs = deskStayMs(v);
    this._renderChrome();
    await this._savePrefs('deskStay');
  }

  /** Where the conversation area's row goes. All areas move with it, so the office starts afresh when it is another place. */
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

  /** The settings of the layout in use, of which each has its own: where the breaks are and cornersOff. */
  _own() {
    return this.prefs.style === 'classic' ? this.prefs : this.prefs.future;
  }

  _saveOwn(key) {
    return this._savePrefs(this.prefs.style === 'classic' ? key : 'future');
  }

  /**
   * Where the lounge stands in the classic layout ('loungeAt'), or it and the sports rooms in the new one (BREAK_PLACES): like the conversations'
   * row, but nothing moves for what is about windows of the other width.
   */
  async _setBreaksAt(key, v) {
    if (!(BREAK_PLACES[key] || LOUNGE_CLASSIC_PLACES).includes(v)) return;
    const now = () => Object.values(this._breaksAt()).join();
    const was = now();
    this._own()[key] = v;
    if (now() !== was) {
      this._freshOffice();
      if (this.snapshot) this._ingest(this.snapshot);
    }
    this._renderChrome();
    await this._saveOwn(key);
  }

  /** Where they are in a window `width` tiles wide, the one there is now. */
  _breaksAt(width = this.widthTiles) {
    const { style, loungeAt, future } = this.prefs;
    if (style === 'classic') return { loungeAt: pickOf(LOUNGE_CLASSIC_PLACES, loungeAt) };
    const [lounge, sports] = ['lounge', 'sports'].map((what) => breakKey(what, hasSide(width))).map((key) => pickOf(BREAK_PLACES[key], future[key]));
    return { loungeAt: lounge, sportsAt: sports };
  }

  /** What one of the new layout's floors is (OFFICE_FLOORS); everybody stays where they are. */
  async _setFloor(key, v) {
    if (!OFFICE_FLOORS[key].includes(v)) return;
    this.prefs.future[key] = v;
    if (this.office) this._replan();
    this._renderChrome();
    await this._savePrefs('future');
  }

  /** Whether the office shows a part of it: the requirements at its edge ('reqs'), the areas' names ('names'), the idle Orca island ('orca'), or one of the corners. */
  async _setPart(id, on) {
    const { prefs } = this;
    const kept = { reqs: 'reqHandle', names: 'areaNames', orca: 'orcaIdle' }[id];
    if (kept) {
      prefs[kept] = on;
      if (id === 'orca' && this.office) this._replan();
    } else {
      const own = this._own();
      own.cornersOff = cornersOff(on ? own.cornersOff.filter((x) => x !== id) : [...own.cornersOff, id]);
      if (this.office) this._replan();
    }
    this._renderChrome();
    this._paint();
    await (kept ? this._savePrefs(kept) : this._saveOwn('cornersOff'));
  }

  /** A corner put away where it stands; a word on where it can be had back. */
  _hideCorner(name) {
    this._setPart(name, false);
    this._flashNotice(this.t('corner_hidden', { name: cornerName(name, this.prefs.style !== 'classic', this.t) }));
  }

  /** The same people on another floor plan: everyone is in their place at once, and the desk in the middle of the view stays there. */
  _replan() {
    const held = this._viewAnchor();
    this.office = null;
    this.layout = null;
    this._setHover(null);
    this._hideLabelTip();
    this._ingest(this.snapshot);
    const now = held && this.layout.desks.get(held.id);
    if (now) $('scroller').scrollTop = now.desk.y * TILE * this.scale - held.y;
  }

  /** The sizes of the office this screen can draw (office/render.js sizeScale). */
  _sizes() {
    const { dpr } = this.viewport || this._viewport();
    return OFFICE_SIZES.filter((size) => sizeScale(size, dpr));
  }

  /** The office drawn smaller or bigger. */
  async _setSize(id) {
    if (!this._sizes().includes(id)) return;
    const from = this.prefs.size;
    this.prefs.size = id;
    if (this.office && this._chooseScale().scale !== this.scale) this._replan();
    if (id === from) return;
    this._renderChrome();
    this._say(this.t('size_now', { name: this.t('sizeShort_' + id) }));
    await this._savePrefs('size');
  }

  /** The size in use: the one picked, where the screen has it, else what the office is drawn at. */
  _sizeNow() {
    const sizes = this._sizes();
    return sizes.includes(this.prefs.size) ? this.prefs.size : sizes.find((s) => sizeScale(s, this.dpr) === this.scale) || 'normal';
  }

  /** One size smaller (-1) or bigger (1). */
  _stepSize(by) {
    const sizes = this._sizes();
    const next = sizes[sizes.indexOf(this._sizeNow()) + by];
    if (next) this._setSize(next);
  }

  /** The desk nearest the middle of the view and how far down the view it is (CSS px); null at the top, which stays the top. */
  _viewAnchor() {
    const sc = $('scroller');
    if (!sc.scrollTop) return null;
    const mid = sc.scrollTop + sc.clientHeight / 2;
    let best = null;
    for (const [id, d] of this.layout.desks) {
      const y = d.desk.y * TILE * this.scale;
      if (!best || Math.abs(y - mid) < best.off) best = { id, y: y - sc.scrollTop, off: Math.abs(y - mid) };
    }
    return best;
  }

  /** A pinch on the trackpad (a wheel with Ctrl): one size per pinch. */
  _onPinch(ev) {
    if (!ev.ctrlKey) return;
    ev.preventDefault();
    const now = performance.now();
    if (now - this.pinch.at > 250) this.pinch = { at: now, sum: 0, done: false };
    this.pinch.at = now;
    this.pinch.sum -= ev.deltaY;
    if (this.pinch.done || Math.abs(this.pinch.sum) < 12) return;
    this.pinch.done = true;
    this._stepSize(Math.sign(this.pinch.sum));
  }

  /** What gets a summary, saved with `also` what else changed. The logic page writes what is missing, or stops. */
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

  /** Saves settings of the summaries and has the logic page read them (it sees what the title-bar view saves anyway). */
  async _saveSum(...keys) {
    await this._savePrefs(...keys);
    await this._tellSaved();
    if (this.searchOpen) {
      this.search.refreshNames();
      this._renderSearch();
    }
  }

  /** How the summaries stand (search/searchui.js summariesNow): as the snapshot says, or as just picked here. */
  _summaries() {
    return summariesNow(this.snapshot && this.snapshot.summaries, this.prefs.summaries, realNow() - this.summariesAt < SUMMARIES_FRESH_MS);
  }

  /** Forget who is where: the next snapshot places everyone. */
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
    // The pointer need not have moved, and the area it named goes.
    this._hideLabelTip();
  }

  /** The demo from its start, or as it is `age` ms in. */
  _useDemo(age = 0) {
    const now = Date.now();
    this.demoStart = now - age;
    this.demoAnswered = new Map();
    this.notes.demo = demoNotes(this._l());
    this._ingest(this._demoNow(now));
  }

  /** The demo now, with what was answered in this page. A request it no longer lists is forgotten: its next round asks again. */
  _demoNow(now) {
    const { snapshot, listed } = applyDemoAnswers(demoSnapshot(now - this.demoStart, now, this._l()), this.demoAnswered);
    for (const ref of [...this.demoAnswered.keys()]) if (!listed.has(ref)) this.demoAnswered.delete(ref);
    return { ...snapshot, summaries: demoSummaries(this.prefs.summaries || 'off', this.demoExcept) };
  }

  _useLive() {
    if (this.liveSnapshot) this._ingest(this.liveSnapshot);
    else {
      this._ingest({ v: 1, observedAt: Date.now(), companions: { state: 'loading', items: [] }, projects: { state: 'loading', items: [] }, sessions: { state: 'off', items: [] } });
      this._waitForOffice();
    }
  }

  _onLive(snapshot) {
    const previous = this.liveSnapshot?.multica;
    const privacyChanged = snapshot.multica?.privacy !== previous?.privacy;
    const over = this.bench.outdated(snapshot.multica, previous);
    if (privacyChanged || over) return withoutMotion(() => this._applyLive(snapshot, privacyChanged, over));
    this._applyLive(snapshot, false, false);
  }

  _applyLive(snapshot, privacyChanged, over) {
    const changed = privacyChanged || snapshot.summaryRevision !== this.liveSnapshot?.summaryRevision ||
      snapshot.summaries?.mode !== this.liveSnapshot?.summaries?.mode || snapshot.summaries?.left !== this.liveSnapshot?.summaries?.left;
    const previous = this.liveSnapshot?.multica;
    const listed = this.liveSnapshot?.reqs?.rev;
    this.liveSnapshot = snapshot;
    if (this.prefs.demo) return;
    if ((snapshot.multica?.requirementsRev && previous?.requirementsRev !== snapshot.multica.requirementsRev) || (snapshot.reqs?.rev && listed !== snapshot.reqs.rev)) {
      this._readReqs(true);
    }
    this._readReqInfo();
    if (privacyChanged && previous) {
      // Another view may have protected a title after these images were rendered.
      if (this.photoOpen) this._closePhoto();
      if (this.reportOpen) this._closeReport();
    }
    this.bench.live(snapshot.multica, previous, over);
    this._ingest(snapshot);
    if (changed && this.search) {
      if (privacyChanged || snapshot.summaries?.mode === 'off') {
        this.search.names.summaries = [];
        this._renderSearch();
      }
      if (this.searchOpen) this.search.refreshNames();
    }
  }

  _xmasOn() {
    return xmasOn(this.prefs.xmas, new Date());
  }

  _springOn() {
    return springOn(this.prefs.spring, new Date());
  }

  _newYearOn(d) {
    return newYearOn(this.prefs.newYear, d);
  }

  /** A new snapshot: the model, a new floor plan when it needs one, who is where, and everything that shows them. */
  _ingest(snapshot) {
    this.snapshot = snapshot;
    this.stale = true;
    const now = Date.now();
    if (this.covered) this._catchUp(now);
    const model = buildModel(snapshot, { now, hideQuiet: this.prefs.hideQuiet, standaloneKeepMs: standaloneKeepMs(this.prefs.keepStandalone), orcaIdle: this.prefs.orcaIdle && this.prefs.style !== 'classic' }); // its switch is the new layout's
    this.model = model;
    // Once per model, not per frame.
    this.groups = validateGroups(snapshot.groups);
    if (this.prefs.demo) this.reqInfo.goOn(now);
    this.reqView = this._viewReqs(now);
    this._syncOnly();
    this._pruneAsks(model);
    this._updateSummary(now);
    this._resize(true);
    // A new floor plan only when something it is made of changed.
    const v = this.viewport;
    this._keepOrder(model.teams);
    let pick = this._chooseScale();
    const teamsSig = layoutSignature(model.teams, 0, this._order()) + '|' + this.prefs.style + '|' + (standaloneAtId(this.prefs.standaloneAt) || STANDALONE_AT_DEFAULT) + '|' + Object.values(this._breaksAt(pick.widthTiles)).join('|') + '|' + seasonOf(new Date());
    const viewKey = `${v.cw}x${this.fillCh}@${v.dpr}/${this.prefs.size || ''}`;
    let relaid = false;
    if (!this.layout || teamsSig !== this.teamsSig || viewKey !== this.viewKey) {
      this.teamsSig = teamsSig;
      this.viewKey = viewKey;
      const plan = () => this._floorPlan(pick.widthTiles, this.seatMemory, this._heightTiles(pick.scale));
      let next = plan();
      // No size picked and a pane narrower than the office without its side walls: drawn small, all of it fits.
      if (!officeSizeId(this.prefs.size) && sizeScale('small', v.dpr) && (next.w - 2) * TILE * pick.scale > v.cw) {
        pick = pickScale(v.cw, v.dpr, 'small');
        next = plan();
      }
      if (!this.layout || next.signature !== this.layout.signature || pick.scale !== this.scale) {
        // Only stretched to another window height: the same office, everyone carries on.
        const stretched = Boolean(this.layout) && pick.scale === this.scale && next.w === this.layout.w && next.baseH === this.layout.baseH && unstretched(next.signature) === unstretched(this.layout.signature);
        this.scale = pick.scale;
        this.widthTiles = pick.widthTiles;
        this.layout = next;
        if (!this.office) {
          this.office = new Office(this.layout, { now, seed: 7 });
          this.office.reduced = this.reducedMotion;
          this.office.stayMs = deskStayMs(this.prefs.deskStay);
          this.office.routines = true; // lunch at noon, afternoon tea at three (office/routines.js)
          this.office.santa = () => santaTea(this._xmasOn()); // who brings the tea that day
          this.office.meetings.crews = () => this.meetRoom.crews();
          this._lookedAt();
          this.office.inSight = (p) => p.y >= this.rowsSeen[0] && p.y + 1 <= this.rowsSeen[1];
        }
        else if (stretched) this.office.extendFloor(this.layout);
        else this.office.setLayout(this.layout);
        this.renderer.setLayout(this.layout);
        this.renderer.resize(this.layout, this.scale, this.dpr);
        this._trimSides();
        relaid = true;
      }
    }
    // The areas hold the teams of when the plan was made: give them the latest, so that a new name shows at once.
    if (this.layout) {
      const byId = new Map(model.teams.map((tm) => [tm.id, tm]));
      for (const z of this.layout.zones) if (z.teamId && byId.has(z.teamId)) z.team = byId.get(z.teamId);
    }
    if (this.arrange.sel && !this.layout.order.includes(this.arrange.sel)) this.arrange.sel = null;
    // Helpers without a stool beside the desk they help fold into a "+N" badge and get no character.
    this.helpers = planHelpers(model.entities, this.layout.desks, this.helpers ? this.helpers.seated : new Set());
    const folded = new Set([...this.helpers.folded.values()].flat().map((w) => w.id));
    // Quiet tasks keep their desk but nobody sits there: they get no character at all.
    const present = new Map([...model.entities].filter(([id, e]) => !e.quiet && !folded.has(id)));
    // Whoever is waiting for the owner lines up at the owner's own office (office/myoffice.js).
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
    this.bench.news(); // who is in the office for each requirement, and at which issue
    this.officeMenu.sync();
    if (this.restStop && !this._restLine(this.restStop)) this.restStop = '';
    // A new floor plan blanks the canvas, and behind the whole window no next frame comes.
    if (relaid || this.blanked || this.covered) this._paint(now);
    this._turnReqs();
  }

  _noteChanges(model, now) {
    const waits = []; // one bubble for them all (_waitBubble)
    const changed = { wait: 0, done: 0, error: 0 }; // for the one sound of this update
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
    // Only what changes once the office is open, not what the first snapshots bring in.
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

  /** Every ten seconds or so one of those who finished says their last line, in turn. */
  _rotateDoneBubble(now) {
    if (!this.model || [...this.bubbles.values()].some((b) => !b.sticky)) return;
    const recent = (e) => e.unread || now - (e.lastActivityAt || 0) < DONE_TALK_MS;
    const done = [...this.model.entities.values()].filter((e) => e.status === 'done' && !e.quiet && e.reply && e.reply.firstLine && !this.bubbles.has(e.id) && recent(e));
    if (!done.length) return;
    done.sort((a, b) => (a.id < b.id ? -1 : 1));
    this.doneCursor = ((this.doneCursor ?? -1) + 1) % done.length;
    const e = done[this.doneCursor];
    this._bubble(e, describeEntity(e, { lang: this._l(), now }), 'done', 5000, now);
  }

  _bubble(e, text, kind, ms, now = Date.now()) {
    this.bubbles.set(e.id, { text, kind, until: now + ms });
  }

  /** Who started waiting for the owner says so. Several share one bubble, with their number, over whoever waited longest. */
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
    if (this.layout) this._trimSides();
    this.tryCard.place();
    // Resizing the canvas blanks it: draw it again at once (inside _ingest, once that is done).
    if (this.layout && this.renderer.resize(this.layout, this.scale, this.dpr)) {
      if (silent) this.blanked = true;
      else this._paint();
    }
  }

  /** The building follows a new height once it has held for FILL_SETTLE_MS. */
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

  /** In a pane a little narrower than the office both its side walls are cut alike, so that it need not scroll sideways. */
  _trimSides() {
    const over = this.layout.w * TILE * this.scale - this.viewport.cw;
    const trim = over > 0 && over <= 2 * TILE * this.scale;
    $('scroller').classList.toggle('is-trimmed', trim);
    this.canvas.style.marginLeft = trim ? `${-Math.round(over / 2)}px` : '';
  }

  /** The floor plan of this office, `width` tiles wide and at least `minHeight` high. `seats`: who sits where, kept up to date. */
  _floorPlan(width, seats, minHeight, order = this._order()) {
    const { style, standaloneAt, future: { floor, deskFloor } } = this.prefs;
    const corners = CORNER_NAMES.filter((name) => !this._own().cornersOff.includes(name));
    return buildLayout(this.model.teams, width, seats, { order, style, standaloneAt, ...this._breaksAt(width), floor, deskFloor, me: true, meet: true, corners, bowl: true, minHeight, season: seasonOf(new Date()) });
  }

  /** The tile size is fixed for the screen: a wider window gets more tiles across, not a bigger picture. */
  _chooseScale() {
    const { cw, dpr } = this.viewport;
    return pickScale(cw, dpr, officeSizeId(this.prefs.size) || 'normal');
  }

  /** Whole tiles in the window's height, never more: the building is stretched to that without a scrollbar. */
  _heightTiles(scale) {
    const ch = this.fillCh || 0;
    return scale > 0 ? Math.floor(ch / (TILE * scale) + 1e-9) : 0;
  }

  /** The page's two clocks run only while there is somebody to see. */
  _loop() {
    clearInterval(this.timer);
    clearInterval(this.presenceTimer);
    this.timer = !this.visible || this.folded ? null : this.covered ? setInterval(() => this._rest(), REST_MS) : setInterval(() => this._frame(), TICK_MS);
    this.presenceTimer = this.visible ? setInterval(() => this._checkPresence(), 1000) : null;
  }

  /**
   * The workbench covers the whole page now, or no longer does. Behind it the office rests, and is drawn once when something
   * is new; uncovered, its first frame is as if it had gone on.
   */
  _cover(on) {
    if (on === this.covered) return;
    this.covered = on;
    if (!this.presenceTimer) return; // out of sight, or not started: the clocks are set when they start (_loop)
    this._loop();
    this._breathe();
    if (on || !this.office) return;
    const now = Date.now();
    this._catchUp(now);
    this._updateCountdown(now);
    this._paint(now);
    this._updateOffscreen();
  }

  /** While it rests: another theme nobody told of, the demo going on, a group chat that is over. */
  _rest() {
    if (!this.office) return;
    const now = Date.now();
    this._applyTheme();
    this._again(now);
    this._reqsOver(now);
  }

  /** Work nothing has gone on in for long enough is over without a new snapshot to say so. */
  _reqsOver(now) {
    if (this.reqView && now >= this.reqView.next) this._reqsChanged();
  }

  /** The steps the office did not take while it rested, up to `now`: all of them, or those of the last CATCH_UP_MS. */
  _catchUp(now) {
    if (!this.office) return;
    for (let at = Math.max(this.steppedAt, now - CATCH_UP_MS) + TICK_MS; at <= now; at += TICK_MS) {
      this.tick++;
      this._step(at);
    }
  }

  /** One step of the office, and an end to the bubbles that are over by then. */
  _step(now) {
    this.steppedAt = now;
    this.office.tick(now);
    if (this.meetRoom.tick(now) && this.selectedId === MEET_ID) this._renderPanel();
    for (const [id, b] of this.bubbles) if (b.until < now) this.bubbles.delete(id);
    if (this.tick % 80 === 40) this._rotateDoneBubble(now);
  }

  /** Where no logic page tells what is new: the snapshot this page was given, or the demo as it goes on. */
  _again(now) {
    if (this.fixedSnapshot) this._ingest({ ...this.fixedSnapshot, observedAt: now });
    else if (this.prefs.demo) this._ingest(this._demoNow(now));
  }

  _frame() {
    if (!this.visible || !this.office) return;
    const now = Date.now();
    this.tick++;
    if (this.tick % 8 === 0) this._again(now);
    if (this.tick % 16 === 0) this._applyTheme(); // fallback: re-check every 2 s
    this._reqsOver(now);
    this._petHold(now);
    this.officeMenu.hold(now);
    this._step(now);
    if (this.tick % 80 === 20) {
      // The whiteboard without a new snapshot: past midnight it starts a new day, and waits go on.
      this._updateSummary(now);
      if (this.selectedId === BOARD_ID) this._renderPanel();
    }
    this._updateCountdown(now);
    // With reduced motion nothing moves by itself: drawn when something is new, and twice a second for what time changes.
    if (!this.reducedMotion || this.stale || this.tick % 4 === 0) this._paint(now);
    this._breathe();
    if (this.hoverId) this._positionHover();
    if (this.tick % 4 === 0) this._updateOffscreen();
  }

  /** The dots of whoever is at work, a step further with each frame; lit while the office rests. */
  _breathe() {
    this.dots ||= ['sico-live', 'pill running'].map((names) => document.getElementsByClassName(names));
    const now = this.reducedMotion || this.covered ? BREATH[0] : BREATH[this.tick % BREATH.length];
    for (const list of this.dots) for (const el of list) el.style.setProperty('--co-breath', now);
    this.tryCard.wag();
  }

  _paint(now = Date.now()) {
    if (!this.office || !this.renderer) return;
    this.blanked = false;
    this.stale = false;
    const menu = this.officeMenu?.lit; // whom or which area the menu is about
    const lit = menu ? null : this.bench?.lit; // pointed at in the workbench: a requirement, or someone's desk
    this.renderer.draw({
      reduced: this.reducedMotion,
      office: this.office,
      model: this.model,
      tick: this.tick,
      now,
      bubbles: this.bubbles,
      handle: this.bench?.handle?.over(this.canvas) || null,
      hoverId: menu ? menu.who || null : lit?.desk || this.hoverId,
      hoverDesk: menu ? Boolean(menu.onDesk) : Boolean(lit?.desk) || this.hoverDesk,
      area: menu?.area || this.restStop || null,
      rest: (menu ? menu.rest && menu.area : this.hoverRest || this.restStop) || '',
      only: this.only,
      selectedId: this.selectedId,
      selectedDesk: this.selectedDesk,
      areaNames: this.prefs.areaNames,
      xmas: this._xmasOn(),
      santa: santaTea(this._xmasOn()),
      spring: this._springOn(),
      snow: isWinter(new Date()),
      weather: weatherAt(new Date()),
      ...this._newYearState(now),
      ...this._newcomerState(now),
      t: this.t,
      lang: this._l(),
      arrange: this.arrange,
      helpers: this.helpers,
      reqs: this.reqView,
      reqPreview: lit?.req || null,
      reqPreviewIds: lit?.ids || null, // of a group chat only these
      meeting: this.meetRoom.shown(),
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

  /** The part of the canvas in the window and not under the side panel, from top to bottom (CSS px); keeps the rows of the office that are. */
  _lookedAt() {
    const sc = $('scroller');
    const top = sc.scrollTop || 0;
    const bottom = top + (sc.clientHeight || 0) - (this._sheetHeight() || 0);
    this.rowsSeen = [top, bottom].map((v) => v / (TILE * this.scale));
    return [top, bottom];
  }

  /** "↓ 1 error · 2 need you" while people who need the owner are scrolled out of view; with none, that a meeting is on out there. */
  _updateOffscreen() {
    const el = $('offscreen');
    if (!el || !this.model || !this.office) return;
    const [top, bottom] = this._lookedAt();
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
      const m = this.meetRoom.shown();
      const box = m && this.renderer.meetBox();
      const dir = !box ? '' : box.y + box.h / 2 > bottom ? '↓' : box.y + box.h / 2 < top ? '↑' : '';
      if (dir) {
        setHtml(el, `${dir} <span class="dot" style="background:${this.renderer.meetColour(m)}"></span>${this._esc(this.t('meet_away', { name: m.title }))}`);
        el.classList.toggle('is-up', dir === '↑');
        el.dataset.target = MEET_ID;
      }
      el.hidden = !dir;
      return;
    }
    const st = this.theme.status;
    const parts = [];
    const count = (key, n) => this._esc(this.t(n === 1 ? key + '_one' : key, { n: Number(n) }));
    if (pick.b.error) parts.push(`<span class="dot" style="background:${st.error}"></span>${count('off_errors', pick.b.error)}`);
    if (pick.b.awaiting) parts.push(`<span class="dot" style="background:${st.awaiting}"></span>${count('off_waiting', pick.b.awaiting)}`);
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

  // ── Status bar ──
  _renderBrand() {
    const c = $('brandMark');
    if (!c || !this.renderer) return;
    this.renderer.drawBrand(c);
    $('brandTitle').textContent = this.t('appTitle');
    document.title = this.t('appTitle');
  }

  _renderChrome() {
    const t = this.t;
    const counts = (this.only || this.model)?.counts || { teams: 0, companions: 0, busy: 0, waiting: 0, errors: 0, done: 0 };
    // Attention first (waiting, errors), then work in progress, then the headcount. What is looked at alone comes before them all.
    const only = this.only ? this._onlyName() : '';
    const items = [
      only ? { key: 'only', label: t('only_one', { name: only }), n: '✕', quiet: true, aria: t('only_chip', { name: only }) } : null,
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
      // Made again when a chip comes or goes, the focus kept on the same one.
      const focused = document.activeElement && stats.contains(document.activeElement) ? document.activeElement.getAttribute('data-stat') : null;
      stats.__sig = sig;
      stats.innerHTML = items
        .map((it) => {
          const ico = it.ico ? `<span class="sico sico-${it.ico}" aria-hidden="true"></span>` : '';
          return `<button type="button" class="stat${it.key === 'only' ? ' is-only' : it.quiet ? ' is-quiet' : ''}" data-stat="${it.key}" data-tip="tip-stat-${it.key}" aria-describedby="tip-stat-${it.key}">${ico}<span class="stat-label"></span><b></b></button>`;
        })
        .join('');
      if (focused) {
        const b = stats.querySelector(`[data-stat="${focused}"]`) || stats.querySelector('.stat');
        if (b) b.focus();
      }
    }
    for (const it of items) {
      const b = stats.querySelector(`[data-stat="${it.key}"]`);
      if (!b) continue;
      const label = b.querySelector('.stat-label');
      const num = b.querySelector('b');
      if (label.textContent !== it.label) label.textContent = it.label;
      if (num.textContent !== String(it.n)) {
        const update = num.textContent && !it.quiet;
        num.textContent = String(it.n);
        if (update) appear(num, 'translateY(2px)', MOTION.tip, this.reducedMotion, num, .45);
      }
      const aria = it.aria || `${it.label} ${it.n}`;
      if (b.getAttribute('aria-label') !== aria) b.setAttribute('aria-label', aria);
    }
    // No native `title` on the buttons: Cindy does not always show it, and it would sit on top of the page's own tip.
    const find = $('searchToggle');
    setHtml(find, `${CHIP_ICONS.search}<span class="chip-label">${this._esc(t('search'))}</span>`);
    find.setAttribute('aria-label', t('search'));
    const bar = $('arrangeBar');
    toggleSurface(bar, this.arrange.on, this.reducedMotion);
    if (this.arrange.on) {
      setText('arrangeText', t('arrangeBar'));
      setText('arrangeKeys', t('arrangeKeys'));
      setText('arrangeReset', t('arrangeReset'));
      setText('arrangeDone', t('arrangeDone'));
      $('arrangeReset').disabled = !this._order().length;
    }
    const hidden = this.prefs.hideQuiet && this.model ? this.model.hiddenTeams : 0;
    const note = $('quietNote');
    toggleSurface(note, hidden, this.reducedMotion);
    if (hidden) {
      setText('quietNoteText', t('hiddenTeams', { n: hidden }));
      setText('quietShow', t('showQuiet'));
    }
    // That sounds are muted is seen without opening the menu.
    const more = $('moreToggle');
    const muted = this.prefs.muted;
    const said = [muted && t('said_muted'), this.prefs.news && t('said_news')].filter(Boolean);
    more.classList.toggle('has-news', this.prefs.news);
    setHtml(more, `${CHIP_ICONS.more}<span class="chip-label">${this._esc(t('more'))}</span>${muted ? `<span class="chip-muted">${CHIP_ICONS.soundMuted}</span>` : ''}`);
    more.setAttribute('aria-label', [t('more'), ...said].join(' · '));
    if (this.menuOpen) this._renderMenu();
    this.tryCard.draw();
    this._renderTips(hidden);
    this._fitTopbar();
    this.bench.draw();
  }

  /**
   * Too narrow for one line: the buttons lose their labels, then the counters get a line of their own. The stylesheet does
   * it by itself for narrow pages.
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

  // ── Tips for the top bar ──
  // Drawn by the page and named by data-tip: on hover and on keyboard focus, gone on leave, blur or Esc.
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
      deskStay: this.prefs.deskStay,
      standaloneAt: standaloneAtId(this.prefs.standaloneAt) || STANDALONE_AT_DEFAULT,
      ...this._breaksAt(),
      wide: hasSide(this.widthTiles),
      own: this._own(),
      size: this._sizeNow(),
      open: true,
      future: this.prefs.style !== 'classic',
      details: this._details(),
      areaNames: this.prefs.areaNames,
      orcaIdle: Boolean(this.prefs.orcaIdle),
      cornersOff: this._own().cornersOff,
      reqHandle: this.prefs.reqHandle,
      arranging: this.arrange.on,
      muted: this.prefs.muted,
      news: this.prefs.news,
      arranged: Boolean(this._orderState().arranged),
      looks: PRESETS.length + Object.keys(this.lookLibrary || {}).length,
      reqs: openReqs(this.reqs).length,
      year: reportYear(new Date()), // the year in review offered today (January: last year's)
      searchKey: findKeyName(),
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
      setHtml(this._tipEl(tipId), this._tipHtml(tip));
    }
    const counts = (this.only || this.model)?.counts || {};
    for (const btn of $('stats').querySelectorAll('[data-stat]')) {
      const key = btn.getAttribute('data-stat');
      const tip = key === 'only' ? { title: this.t('only_one', { name: this._onlyName() }), body: this.t('only_tip'), click: this.t('only_tipClick') } : statTip(key, Number(counts[key]) || 0, this.t);
      if (!tip) continue;
      setHtml(this._tipEl(btn.getAttribute('data-tip')), this._tipHtml(tip));
    }
    if (this.tipId) this._placeTip();
    if (this.newsOpen) {
      this._renderNews();
      this._placeNews();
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
      const id = b.getAttribute('data-tip');
      this._showTip(id);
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
        this._closeNews();
        ev.stopPropagation();
      }
    }, true);
    window.addEventListener('blur', () => {
      this._hideTip();
      this._hideLabelTip();
    });
  }

  // ── After an update (ui/changes.js) ──
  // A note under More names what changed, once. It goes by itself; the dot on More stays until the list was opened, or the
  // note was answered.

  _bindNews() {
    $('newsOk').addEventListener('click', () => {
      this._closeNews();
      this._newsRead();
    });
    $('newsMore').addEventListener('click', () => this._openMenu('changes'));
    document.addEventListener('pointerdown', (ev) => {
      if (this.newsOpen && !$('news').contains(ev.target)) this._closeNews();
    }, true);
  }

  /** As the office opens in Cindy. Never when what is kept could not be read: the defaults would be written over it. */
  _startNews() {
    if (this.mode === 'standalone' || !this.prefsRead) return;
    // An update that brought new looks lets everybody try them and the old ones, instead of only telling.
    const tries = this.newsFrom && isLater(LOOKS_SINCE, this.newsFrom) ? TRIES : this.prefs.tries;
    if (tries) this._trySoon(tries);
    else if (this.newsFrom) this._newsSoon();
    else if (!this.prefs.version) {
      // The first time here, or the first version that notes this: nothing to tell.
      this.prefs.version = THIS_VERSION;
      this._savePrefs('version');
    }
  }

  /** The card with both versions, as soon as somebody sees the office with nothing over it; `tries`: this time is one of so many. */
  _trySoon(tries) {
    this.newsTimer = setTimeout(() => {
      if (document.visibilityState === 'hidden') document.addEventListener('visibilitychange', () => this._trySoon(tries), { once: true });
      else if (!this.layout || this.menuOpen || this._inWindow()) this._trySoon(tries);
      else {
        Object.assign(this.prefs, { tries: tries - 1 }, this.newsFrom && { version: THIS_VERSION, news: true });
        this._savePrefs('tries', 'version', 'news');
        this._renderChrome();
        if (!this.tryCard.on) this.tryCard.open();
      }
    }, NEWS_AFTER_MS);
  }

  /** It was answered. */
  _triedLooks() {
    if (!this.prefs.tries) return;
    this.prefs.tries = 0;
    this._savePrefs('tries');
  }

  _newsSoon() {
    this.newsTimer = setTimeout(() => {
      if (document.visibilityState === 'hidden') document.addEventListener('visibilitychange', () => this._newsSoon(), { once: true });
      else this._showNews();
    }, NEWS_AFTER_MS);
  }

  /** Told as soon as it shows, so that it never comes back; still to be read. */
  _showNews() {
    const btn = $('moreToggle');
    const el = $('news');
    if (btn.hidden || this.newsOpen) return;
    this._hideTip();
    Object.assign(this.prefs, { version: THIS_VERSION, news: true });
    this._savePrefs('version', 'news');
    this._renderChrome();
    if (this.menuOpen || this._inWindow()) return; // the menu has it, or something lies over the office: the dot is enough
    this.newsOpen = true;
    this._renderNews();
    el.hidden = false;
    btn.classList.add('is-news');
    this._placeNews();
    popIn(el, { dy: el.dataset.side === 'above' ? 4 : -4, reduced: this.reducedMotion });
    this._newsGoes(NEWS_SHOWN_MS);
  }

  /** Away by itself, but not from under the pointer or the focus, and not while nobody can see it. */
  _newsGoes(ms) {
    this.newsTimer = setTimeout(() => {
      const el = $('news');
      if (document.visibilityState === 'hidden' || el.matches(':hover') || el.contains(document.activeElement)) this._newsGoes(NEWS_SHOWN_MS / 4);
      else this._closeNews();
    }, ms);
  }

  _renderNews() {
    const t = this.t;
    $('newsTitle').textContent = t('changes_to', { version: THIS_VERSION });
    $('newsBody').textContent = newsNames(this.newsFrom, this._changesLang()).join(' · ');
    $('newsOk').textContent = t('news_ok');
    $('newsMore').textContent = t('changes_show');
  }

  _placeNews() {
    if ($('moreToggle').hidden) return this._closeNews();
    this._underMore($('news'));
  }

  _underMore(tip) {
    putTip(tip, $('moreToggle').getBoundingClientRect(), { gap: 10 });
  }

  _closeNews() {
    if (!this.newsOpen) return;
    clearTimeout(this.newsTimer);
    this.newsOpen = false;
    const el = $('news');
    popOut(el, this.reducedMotion, 0, el.dataset.side === 'above' ? 4 : -4);
    el.hidden = true;
    $('moreToggle').classList.remove('is-news');
  }

  /** The dot goes; `save: false`: another page of the plugin has written that already. */
  _newsRead(save = true) {
    if (!this.prefs.news) return;
    this.prefs.news = false;
    if (save) this._savePrefs('news');
    this._renderChrome();
  }

  /** Whether a window lies over the whole office. */
  _inWindow() {
    return this.searchOpen || this.lookOpen || this.galleryOpen || this.photoOpen || this.reportOpen || this.bench.size === 'full';
  }

  _changesLang() { return this.lang === 'en' ? 'en' : 'zh'; }

  /** The list of what changed, a part for each version. */
  _changesHtml() {
    const esc = (x) => this._esc(x);
    const part = (c) => `<h3>${esc(c.version)}${c.big ? ` <b>${esc(this.t('changes_big'))}</b>` : ''}</h3><dl>${c[this._changesLang()].map(([name, text]) => `<div><dt>${esc(name)}</dt><dd>${esc(text)}</dd></div>`).join('')}</dl>`;
    return `<div class="changes"><button type="button" class="secondary is-small" data-try="true">${esc(this.t('try_again'))}</button>${CHANGES.map(part).join('')}</div>`;
  }

  // ── More ──
  // A menu button with the usual keys. The items come in groups (ui/tips.js moreSections) and say how they are set.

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
      if (ev.target.closest('[data-try]')) {
        this._closeMenu(false);
        return this.tryCard.open(true);
      }
      // The "?" at the head of a list says what the list is about.
      if (ev.target.closest('.menu-help')) {
        const on = !this.help.tap;
        if (!on) this.help = { tap: true };
        this._helpBy('tap', on);
      } else if (ev.target.closest('.menu-back')) this._turnMenu('main');
      else {
        const item = ev.target.closest('[data-item]');
        if (item) this._menuPick(item.dataset.item);
      }
    });
    // A press on it does not take the focus from the row that has it.
    menu.addEventListener('mousedown', (ev) => {
      if (ev.target.closest('.menu-help')) ev.preventDefault();
    });
    // So do the pointer over it and the focus beside it, on the way back.
    menu.addEventListener('pointerover', (ev) => {
      if (ev.pointerType !== 'touch' && ev.target.closest('.menu-help')) this._helpBy('hover', true);
    });
    menu.addEventListener('pointerout', (ev) => {
      const h = ev.target.closest('.menu-help');
      if (h && !(ev.relatedTarget && h.contains(ev.relatedTarget))) this._helpBy('hover', false);
    });
    menu.addEventListener('focusin', (ev) => this._helpBy('focus', ev.target.matches('.menu-back:focus-visible')));
    menu.addEventListener('focusout', (ev) => {
      if (!ev.target.matches('.menu-back')) return;
      this._helpBy('focus', false);
      this._helpBy('tap', false);
    });
    // Scrolled (by hand, or by the focus moving in a short window): the pointer's tip goes, the focused row's follows it.
    menu.addEventListener('scroll', () => {
      this.help.hover = this.help.tap = false;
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
      if (this.menuList === 'main') this._closeMenu(true);
      else this._turnMenu('main');
    }, true);
    window.addEventListener('blur', () => this._closeMenu(false));
  }

  /** Opens the menu, the focus on its 'first' or 'last' item; or at what is new ('changes'). */
  _openMenu(where) {
    if (this.menuOpen) return;
    this._hideTip();
    this._closeNews();
    this.tryCard.hush();
    this.menuOpen = true;
    this.menuNews = this.prefs.news; // its place in the menu stays while that is open
    this.menuTop = 0;
    this.menuList = where === 'changes' ? where : 'main';
    $('moreToggle').setAttribute('aria-expanded', 'true');
    this._renderMenu();
    const menu = $('moreMenu');
    menu.hidden = false;
    this._placeMenu();
    const b = $('moreToggle').getBoundingClientRect();
    const m = menu.getBoundingClientRect();
    popIn(menu, { origin: `${Math.round(b.left + b.width / 2 - m.left)}px 0`, dy: -4, reduced: this.reducedMotion });
    const items = this._menuItems();
    (where === 'last' ? items[items.length - 1] : items[0])?.focus();
    if (where === 'changes') this._newsRead();
  }

  /**
   * On to the choices of an item ('time', 'keep', 'at', 'lounge', 'size'), its switches ('parts') or what is new ('changes'), which come in
   * from the right, the focus on the one that is set; or back to that item ('main').
   */
  _turnMenu(list) {
    const menu = $('moreMenu');
    const back = list === 'main';
    const was = this.menuList;
    this._helpClear();
    const finish = turnPage(menu, back, this.reducedMotion);
    if (!back) this.menuTop = menu.scrollTop;
    menu.style.minWidth = back ? '' : menu.offsetWidth + 'px'; // the choices take no less room than what they lie over
    this.menuList = list;
    this._renderMenu();
    menu.scrollTop = back ? this.menuTop : 0;
    this._placeMenu();
    const items = this._menuItems();
    const at = back ? items.find((b) => MENU_LISTS[b.dataset.item] === was) : items.find((b) => b.getAttribute('role') === 'menuitemradio' && b.getAttribute('aria-checked') === 'true' && !b.classList.contains('is-aside')) || items[1];
    (at || items[0]).focus();
    finish?.();
    if (list === 'changes') this._newsRead();
  }

  _closeMenu(refocus) {
    if (!this.menuOpen) return;
    this.menuOpen = false;
    this._helpClear();
    const menu = $('moreMenu');
    popOut(menu, this.reducedMotion);
    menu.hidden = true;
    menu.style.minWidth = '';
    $('moreToggle').setAttribute('aria-expanded', 'false');
    if (refocus) $('moreToggle').focus();
  }

  /** Whether the menu has an item today: decorations only in their days, demo data only in Cindy. */
  _menuHas(id) {
    if (id === 'xmasToggle') return isXmasDays(new Date());
    if (id === 'springToggle') return isSpringFestival(new Date());
    if (id === 'newYearToggle') return isNewYearDays(new Date());
    if (id === 'demoToggle') return this.mode !== 'standalone';
    if (id === 'demoTime') return Boolean(this.prefs.demo);
    if (id === 'sportsAt' || id === 'floors') return this.prefs.style !== 'classic';
    return true;
  }

  /** What the menu lists now: the choices of one item, or the categorized sections with headers and separators. */
  _menuContent(st) {
    if (this.menuList === 'time') return demoTimeItems(DEMO_TIMES, this.demoTime, this.t);
    if (this.menuList === 'keep') return keepItems(this.prefs.keepStandalone, this.t);
    if (this.menuList === 'stay') return stayItems(this.prefs.deskStay, this.t);
    if (this.menuList === 'at') return standaloneAtItems(this.prefs.standaloneAt, this.t);
    if (this.menuList === 'lounge' || this.menuList === 'sports') return breakItems(this.menuList, st, this.t);
    if (this.menuList === 'floor') return floorItems(st, this.t);
    if (this.menuList === 'parts') return partsItems(st, this.t);
    if (this.menuList === 'size') return sizeItems(this._sizes(), this._sizeNow(), this.t);
    const sections = moreSections(this.menuNews)
      .map((sec) => ({ key: sec.key, items: sec.items.filter((id) => this._menuHas(id)).map((id) => menuItem(id, st, this.t)).filter(Boolean) }))
      .filter((sec) => sec.items.length);
    return sections.flatMap((sec, i) => [
      ...(i ? [{ role: 'separator' }] : []),
      ...(sec.key ? [{ role: 'heading', label: this.t(sec.key) }] : []),
      ...sec.items,
    ]);
  }

  /** Made again only when something in it changed; the focus stays. */
  _renderMenu() {
    const page = $('moreMenu').querySelector('.menu-page');
    const st = this._tipState();
    if (this.menuList === 'time' && !this.prefs.demo) this.menuList = 'main';
    const changes = this.menuList === 'changes' ? this._changesHtml() : ''; // words to read, not items
    const items = changes ? [] : this._menuContent(st);
    const of = this._menuOf();
    const head = of ? menuBack(menuItem(of, st, this.t).label, this.t, !changes) + changes : '';
    const sig = head + JSON.stringify(items);
    $('moreMenu').setAttribute('role', changes ? 'dialog' : 'menu');
    if (page.__sig === sig) return this._syncHelp();
    const had = document.activeElement && page.contains(document.activeElement) ? document.activeElement.dataset.item || 'back' : null;
    page.__sig = sig;
    page.innerHTML = head;
    for (const it of items) {
      if (it.role === 'separator') {
        const line = document.createElement('div');
        line.className = 'menu-sep';
        line.setAttribute('role', 'separator');
        page.append(line);
        continue;
      }
      if (it.role === 'heading') {
        const cat = document.createElement('div');
        cat.className = 'menu-cat';
        cat.setAttribute('role', 'presentation');
        cat.textContent = it.label;
        page.append(cat);
        continue;
      }
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'menu-item' + (it.id === 'langToggle' ? ' is-lang' : it.more ? ' is-more' : '') + (it.fresh ? ' is-fresh' : '') + (it.aside ? ' is-aside' : '');
      b.setAttribute('role', it.role);
      if (it.role === 'menuitemcheckbox' || it.role === 'menuitemradio') b.setAttribute('aria-checked', String(it.checked));
      b.tabIndex = -1;
      b.dataset.item = it.id;
      if (it.title) b.title = it.title;
      if (it.name) b.setAttribute('aria-label', it.name);
      if (it.more) b.setAttribute('aria-haspopup', 'menu');
      if (it.role === 'menuitemradio') b.dataset.set = this.t(it.aside ? 'menu_picked' : 'menu_current');
      // On, off, current and picked are said by aria-checked; any other state is part of the item's name.
      const said = (it.role === 'menuitemcheckbox' || it.role === 'menuitemradio') && ['menu_on', 'menu_off', 'menu_current', 'menu_picked'].some((k) => this.t(k) === it.state);
      const state = it.state ? `<span class="menu-state"${said ? ' aria-hidden="true"' : ''}>${this._esc(it.state)}</span>` : '';
      b.innerHTML = `${of ? '<span class="menu-mark"></span>' : chipIcon(it)}<span class="menu-label">${this._esc(it.label)}</span>${state}${it.more ? MENU_MORE : ''}`;
      page.append(b);
    }
    if (had) this._menuItems().find((b) => (b.dataset.item || 'back') === had)?.focus();
    this._syncHelp();
  }

  /** The item whose choices are in, or undefined. */
  _menuOf() {
    return Object.keys(MENU_LISTS).find((id) => MENU_LISTS[id] === this.menuList);
  }

  /** Why the tip of the "?" is up, or no longer: 'hover' (over it), 'tap' (pressed) or 'focus' (on the row it is in). */
  _helpBy(why, on) {
    const was = this.help[why];
    this.help[why] = on;
    this._syncHelp(why === 'tap' && Boolean(was) !== on);
  }

  _helpClear() {
    const { tap } = this.help;
    this.help = {};
    this._syncHelp(Boolean(tap));
  }

  /** Shows that tip under its "?", or takes it away; with a `tap` it comes and goes in motion. */
  _syncHelp(tap = false) {
    const menu = $('moreMenu');
    const el = $('menuTip');
    const of = this.menuOpen && (this.help.hover || this.help.tap || this.help.focus) ? this._menuOf() : null;
    const a = of && menu.querySelector('.menu-help')?.getBoundingClientRect();
    const box = menu.getBoundingClientRect();
    // Not for a "?" scrolled out of the menu.
    if (!a || (box.height && (a.top < box.top || a.bottom > box.bottom))) {
      if (el.hidden) return;
      if (tap) disappear(el, this._tipOffset(el), MOTION.tipOut, this.reducedMotion);
      el.hidden = true;
      return;
    }
    const { title, body } = chipTip(of, this._tipState(), this.t);
    setHtml(el, this._tipHtml({ title, body }));
    const entering = el.hidden;
    el.hidden = false;
    putTip(el, a);
    if (entering && tap) appear(el, this._tipOffset(el), MOTION.tip, this.reducedMotion);
    else if (entering) stopMotion(el);
  }

  _menuItems() {
    return [...$('moreMenu').querySelector('.menu-page').querySelectorAll('.menu-item')];
  }

  /** Under More, its right edge on More's, kept inside the window. */
  _placeMenu() {
    const btn = $('moreToggle');
    const menu = $('moreMenu');
    const a = btn.getBoundingClientRect();
    const vw = document.documentElement.clientWidth || window.innerWidth;
    menu.style.left = '0px'; // measured where nothing squeezes it
    const x = Math.max(8, Math.min(vw - 8 - menu.offsetWidth, a.right - menu.offsetWidth));
    menu.style.left = Math.round(x) + 'px';
    menu.style.top = Math.round(a.bottom + 6) + 'px';
    // A long list scrolls instead of running off the window.
    menu.style.maxHeight = Math.max(120, Math.round((window.innerHeight || 600) - a.bottom - 14)) + 'px';
  }

  _menuKey(ev) {
    const items = this._menuItems();
    if (!items.length) return;
    const on = document.activeElement;
    const tries = ev.key === 'Tab' && !ev.shiftKey && !on?.dataset.try && $('moreMenu').querySelector('[data-try]');
    if (tries) {
      ev.preventDefault();
      tries.focus();
    } else if (ev.key === 'Tab') this._closeMenu(true); // Tab goes on from More
    else if (ev.key === 'ArrowLeft' && this.menuList !== 'main') this._turnMenu('main');
    else if (this.menuList === 'changes') return; // the other keys scroll it
    else if (ev.key === 'ArrowRight' && MENU_LISTS[on?.dataset.item]) this._turnMenu(MENU_LISTS[on.dataset.item]);
    else moveInMenu(items, ev);
  }

  /** An item picked: its choices come in over the menu; a choice or a switch counts at once and the menu stays; anything else closes it. */
  _menuPick(id) {
    if (MENU_LISTS[id]) return void this._turnMenu(MENU_LISTS[id]);
    const [what, v] = id.split(':');
    const set = what === 'loungeAt' || BREAK_PLACES[what] ? () => this._setBreaksAt(what, v) : OFFICE_FLOORS[what] ? () => this._setFloor(what, v) : {
      part: () => this._setPart(v, !partsItems(this._tipState(), this.t).find((x) => x.id === id)?.checked),
      time: () => this._setDemoTime(v),
      keep: () => this._setKeep(v),
      stay: () => this._setDeskStay(v),
      at: () => this._setStandaloneAt(v),
      size: () => this._setSize(v),
      quietToggle: () => this._setHideQuiet(!this.prefs.hideQuiet),
      soundToggle: () => this._toggleSound(),
      styleToggle: () => this._toggleStyle(),
      detailsToggle: () => this._toggleDetails(),
      xmasToggle: () => this._toggleXmas(),
      springToggle: () => this._toggleSpring(),
      newYearToggle: () => this._toggleNewYear(),
      demoToggle: () => this._toggleDemo(),
      langToggle: () => this._setLang(this.lang === 'en' ? 'zh-CN' : 'en'),
    }[what];
    if (set) {
      set(); // the menu is made again with the rest of the page
      if (this.menuOpen) this._placeMenu();
      return;
    }
    // Measured while the menu still shows: a window it opens grows out of it.
    const from = this._menuItems().find((x) => x.dataset.item === id)?.getBoundingClientRect() || null;
    this._closeMenu(true);
    if (id === 'libraryToggle') this._openGallery(from);
    else if (id === 'arrangeToggle') this._setArrange(!this.arrange.on);
    else if (id === 'requirements') this.bench.open('reqs', { whole: true, from });
    else if (id === 'photoShot') this._openPhoto(from);
    else if (id === 'yearReport') this._openReport(from);
  }

  // ── Search (search/searchui.js) ──
  // The focus stays in the box, which points at the selected row (aria-activedescendant). In the title-bar view the window
  // stays open for the next row; from the full page a conversation opens in the office's place, so it closes. What was
  // typed and found is in this page's memory only.

  _bindSearch() {
    const layer = $('searchLayer');
    const box = $('searchInput');
    const list = $('searchList');
    $('searchToggle').addEventListener('click', () => this._openSearch());
    $('searchClose').addEventListener('click', () => this._closeSearch());
    // A word being put together with an input method counts once it is done.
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
      const swap = swapContent($('searchBody'), () => [list], this.reducedMotion);
      this.search.filter(timeline, range);
      $('searchBody').scrollTop = 0;
      swap?.();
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
   * Where this page is in its window, Cindy keeps a short press of Escape for itself. Held, the key repeats, and that does
   * get here: the first repeat stands for the press.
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
    return this.mode === 'app' ? findKeyName() : 'Esc';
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

  /** The keys that open the search from anywhere, and those of its window. */
  _searchKeydown(ev) {
    const box = $('searchInput');
    if (opensSearch(ev)) {
      if (this.searchOpen && ev.key !== '/' && ev.key !== '／') return this._searchEscape(ev); // the same keys again: back, and out
      if (!this.searchOpen && (this.bench.owns(ev) || !this._openSearch())) return; // another window is open: the key is its own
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

  /** Before a window opens: no tip, note, menu or card stays over the office. */
  _clearFloats() {
    this._hideTip();
    this._hideLabelTip();
    this._closeNews();
    this._closeMenu(false);
    this._closeReqMenu(false);
    this.officeMenu.close(false);
    this._setHover(null);
  }

  /** Open the search, with what was searched last still in it (and looked for again); false when another window is open. */
  _openSearch(scope = null) {
    if (this._inWindow()) return false;
    this._clearFloats();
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
    this._windowIn('searchLayer', 'searchDialog');
    return true;
  }

  /**
   * The focus goes back to where it was, unless the page no longer has it: a conversation just opened from here has it now,
   * and what is typed next belongs there.
   */
  _closeSearch() {
    if (!this.searchOpen) return;
    this.searchOpen = false;
    this.search.stop();
    this.sumMove?.();
    this._windowStill('searchLayer', 'searchDialog');
    this._searchSettings(false);
    $('searchLayer').hidden = true;
    $('app').inert = false;
    $('searchLive').textContent = '';
    if (document.hasFocus()) focusBack(this.searchReturn, $('searchToggle'), this.canvas);
    this.searchReturn = null;
  }

  /** The data was switched: nothing of what was searched may come up again. */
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

  /** One question to the logic page; the demo answers by itself. */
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

  _renderSearch() {
    const S = this.search;
    if (!S || !this.searchOpen) return;
    const t = this.t;
    const lang = this._l();
    setText('searchTitle', t('search'));
    $('searchClose').setAttribute('aria-label', t('a11y_close'));
    $('searchClose').title = t(this.mode === 'app' ? 'search_closeHeld' : 'search_closeBy', { key: this._searchCloseKey() });
    const box = $('searchInput');
    box.setAttribute('aria-label', t('search_box'));
    this._placeSearch();
    $('searchClear').hidden = !box.value;
    $('searchClear').setAttribute('aria-label', t('search_clear'));
    $('searchScope').hidden = !this.searchScope;
    setText('searchScope', this.searchScope?.title || '');
    $('searchScope').title = t('search_removeScope');
    setText('searchProjectLabel', t('search_by_project'));
    setText('searchTimeLabel', t('search_by_time'));
    $('searchTabs').classList.toggle('is-time', S.timeline);
    $('searchByProject').setAttribute('aria-pressed', String(!S.timeline));
    $('searchByTime').setAttribute('aria-pressed', String(S.timeline));
    const period = (days) => days === 0 ? t('search_all') : days === 1 ? t('search_today') : t('search_days', { n: days });
    setText('searchRangeLabel', period(S.days()));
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
    setText('searchStats', n ? t(S.timeline ? 'search_stageTotal' : 'search_totals', { n, groups: groups.length }) :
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
    // Said once everything is in, and again only when it says something else.
    const said = searchSaid(S, view, { t, lang });
    if (said && said !== this.searchSaid) $('searchLive').textContent = said;
    if (said || !S.q) this.searchSaid = said;
  }

  /** Folds or unfolds one row, or all of them (null). */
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
    playMotion(arrow, [{ transform: row.expanded ? 'rotate(90deg)' : 'rotate(0)' }, { transform: row.expanded ? 'rotate(0)' : 'rotate(90deg)' }], ROWS_MOVE);
  }

  /** Change the rows, and let those that are still there glide to their new places and the new ones appear; returns whether they do. */
  _glideRows(change) {
    const list = $('searchList');
    const finish = rowMotion(list, '[data-key]', el => el.dataset.key, this.reducedMotion, 'search');
    change();
    finish?.();
    return Boolean(finish);
  }

  /** Open or close the two lists: the summaries' choices (`foot`: opened from the foot, so they stand there) and the dates. */
  _searchSettings(open, dates = false, foot = false) {
    const settings = $('searchSettings');
    const calendar = $('searchDates');
    const showOptions = open && settings.hidden;
    const showDates = dates && calendar.hidden;
    if (this.searchOpen && !open && !settings.hidden) popOut(settings, this.reducedMotion, 0, settings.classList.contains('is-foot') ? 4 : -4);
    if (this.searchOpen && !dates && !calendar.hidden) popOut(calendar, this.reducedMotion);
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
    if (showOptions) popIn(settings, { dy: foot ? 4 : -4, origin: foot ? 'right bottom' : 'right top', reduced: this.reducedMotion });
    if (showDates) popIn(calendar, { origin: 'right top', reduced: this.reducedMotion });
    if (open || dates) $(open ? 'searchModes' : 'searchDates').querySelector('[aria-pressed="true"]')?.focus();
  }

  /** The button with the choice of summaries, and its list: how far they are, the choices, the rows to their settings. */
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

  // ── What the owner sets about the summaries ──
  // Rows under the choices open a page each in the same list: the rules (a draft until saved), what is left out (each switch
  // counts at once), the model (picked in Cindy's settings) and the summaries there are.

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
      else if (model) this._openModelSettings();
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

  /** The same from a click or Escape, with its content and the focus. */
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
   * Changes what the list shows in one movement, from the size it has to the new one. `turn`: from the choices to a page or
   * back, which slides; else the same one with more or less in it. Changed again on the way, it goes on from where it is.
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
    const half = this.sumMove ? new Map([main, page].map(v => {
      const { transform, opacity } = getComputedStyle(v);
      return [v, { transform, opacity }];
    })) : null;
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
      const dir = now.v === page ? 1 : -1;
      moves.push(old.v.animate([half?.get(old.v) || here, { transform: `translateX(${-4 * dir}px)`, opacity: 0 }], { ...MOTION.fadeOut, fill: 'both' }),
        now.v.animate([half?.get(now.v) || { transform: `translateX(${8 * dir}px)`, opacity: 0 }, { ...here, opacity: 1 }],
          { ...MOTION.settingsPage, delay: 40, fill: 'both' }));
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
      const { model, modelLink } = this._summaries();
      const open = Boolean(modelLink && this.bridge && typeof this.bridge.openLink === 'function');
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

  /** The moment all summaries so far are to go (summaries/sumsettings.js `since`): later than the last time, whatever the clock says. */
  _sumAnew() {
    return Math.max(realNow(), this.prefs.summaryRules.since + 1);
  }

  /** The rules in force: the owner's, else the office's own. */
  _rulesKept() {
    return this.prefs.summaryRules.text || DEFAULT_RULES;
  }

  /** The rules in the box (search/searchui.js rulesState), or as they would be in it. */
  _rules() {
    return rulesState(this.rulesDraft || { text: this._rulesKept() }, this.prefs.summaryRules);
  }

  /** Typed in the box, or `again` ticked or not: kept until it is saved or called off, also when the list is closed meanwhile. */
  _rulesTyped(again = Boolean(this.rulesDraft?.again)) {
    const text = $('rulesText').value;
    this.rulesDraft = !again && text === this._rulesKept() ? null : { text, again };
    this._markRules();
  }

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

  /** What the summaries leave out: the owner's list, or the demo's. */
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

  /** Where in Cindy's settings the model is picked (only the title-bar view can open them). */
  async _openModelSettings() {
    const ok = await openModelSettings(this._summaries().modelLink, this.bridge);
    const said = $('modelSaid');
    if (said) said.textContent = ok ? '' : this.t('model_failed');
  }

  /** The foot and the setting, which move on with the snapshots too. */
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

  /** The buddies' portraits in a part of the page (data-face: whose), each drawn once, and again when the theme or the looks are other ones. */
  _faces(root) {
    const now = `${this.themeSig}|${this.looksSeq}`;
    for (const c of root.querySelectorAll('canvas[data-face]')) {
      if (c.__face === now) continue;
      c.__face = now;
      this.renderer.drawPortrait(c, this.model?.entities.get(c.dataset.face));
    }
  }

  /** The buddies found, as their own little people. */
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
    if (this.menuOpen) return; // the menu says it
    const btn = this._tipButton(id);
    if (!btn || btn.hidden) return;
    if (this.tipId && this.tipId !== id) this._hideTip();
    this.tipId = id;
    this._tipEl(id).hidden = false;
    this._placeTip();
  }

  _hideTip(id) {
    if (!this.tipId || (id && id !== this.tipId)) return;
    const el = $(this.tipId);
    if (el) el.hidden = true;
    this.tipId = null;
  }

  _tipOffset(tip) {
    return tip.dataset.side === 'above' ? 'translateY(3px)' : 'translateY(-3px)';
  }

  _placeTip() {
    const btn = this._tipButton(this.tipId);
    const el = $(this.tipId);
    if (!btn || !el || btn.hidden) return this._hideTip();
    putTip(el, btn.getBoundingClientRect());
  }

  /** The full name of an area whose name is cut short on the canvas. */
  _showLabelTip(r) {
    const el = $('labelTip');
    if (!el || !r) return this._hideLabelTip();
    if (this.labelTipKey !== r.full) {
      if (r.about) setHtml(el, `<div class="tip-title">${this._esc(r.full)}</div><div class="tip-body">${this._esc(r.about)}</div>`);
      else el.textContent = r.full;
      this.labelTipKey = r.full;
    }
    el.hidden = false;
    const c = this.canvas.getBoundingClientRect();
    putTip(el, { left: c.left + r.x, top: c.top + r.y, width: r.w, height: r.h }, { prefer: 'above' });
  }

  _hideLabelTip() {
    const el = $('labelTip');
    if (el) el.hidden = true;
    this.labelTipKey = null;
  }

  _renderProblems(model) {
    if (this.prefs.demo || this.liveSnapshot || this.fixedSnapshot || model.entities.size) this._finishOfficeWait();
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

  _waitForOffice() {
    if (this.officeWait || this.liveSnapshot) return;
    const host = $('stage');
    const ticket = this.officeWait = { host };
    host.setAttribute('aria-busy', 'true');
    ticket.delay = setTimeout(() => {
      if (this.officeWait !== ticket || !host.isConnected) return;
      host.classList.add('co-wait-host');
      host.classList.toggle('co-still', this.reducedMotion);
      ticket.visual = waitLayer({ host, targets: [host], size: 'screen', label: this.t('loading') });
    }, WAIT.showAfter);
  }

  _finishOfficeWait(animate = true) {
    const ticket = this.officeWait;
    if (!ticket) return;
    this.officeWait = null;
    clearTimeout(ticket.delay);
    ticket.host.removeAttribute('aria-busy');
    ticket.visual?.dispose(animate && !this.reducedMotion);
  }

  async _retry() {
    const button = $('noticeAction');
    if (!this.bridge || !button || button.disabled) return;
    button.disabled = true;
    button.setAttribute('aria-busy', 'true');
    let visual;
    const delay = setTimeout(() => {
      if (button.isConnected && !$('notice').hidden) visual = waitButton(button);
    }, WAIT.showAfter);
    try { await this.bridge.request('retry', {}, 30000); }
    finally {
      clearTimeout(delay);
      visual?.dispose();
      button.removeAttribute('aria-busy');
      button.disabled = false;
    }
  }

  /** Everyone and their status as a list for screen readers: the canvas has no DOM. */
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
    // The whiteboard first.
    const notes = this.notes.open.map((n) => n.text).join(this._l() === 'zh' ? '；' : '; ');
    const board = this.summary ? `<li>${this._esc(t('board_sr') + ' — ' + [this._countdownSay(), this._boardSay(), notes && t('note_sr', { notes })].filter(Boolean).join(' '))}</li>` : '';
    const rest = model.teams.map((x) => [x, [x.members.length && areaHelp(x.kind, t), this._restLine(x.id)].filter(Boolean).join(' ')]).filter(([, line]) => line).map(([x, line]) => `<li>${this._esc(`${this._teamTitle(x)} — ${line}`)}</li>`).join('');
    setHtml(el, board + rows + rest);
  }

  _showNotice(text, action) {
    const n = $('notice');
    if (!text) {
      toggleSurface(n, false, this.reducedMotion);
      return;
    }
    toggleSurface(n, true, this.reducedMotion);
    const html = this._esc(text) + (action ? ` <button type="button" class="notice-btn" id="noticeAction"><span>${this._esc(action)}</span></button>` : '');
    if (setHtml(n, html)) {
      const b = $('noticeAction');
      if (b) b.addEventListener('click', () => this._retry());
    }
  }

  /** The next one with that status, after the one selected; those who need the owner in the order of attentionList. */
  _cycleStatus(status) {
    const { model } = this.only || this; // only through those looked at
    const all = status === 'awaiting' || status === 'error' ? attentionList(model) : [...model.entities.values()];
    const list = all.filter((e) => e.status === status);
    if (list.length) this._select(list[(list.findIndex((e) => e.id === this.selectedId) + 1) % list.length].id, true);
  }

  // ── Pointer + keyboard ──
  _eventPos(ev) {
    const r = this.canvas.getBoundingClientRect();
    return { x: ev.clientX - r.left, y: ev.clientY - r.top };
  }

  _onHover(ev) {
    const p = this._eventPos(ev);
    this._labelHover(p);
    if (this.arrange.on) return; // arrange mode: no cards; the pointer handlers set the cursor
    const hit = this.renderer.hitTest(p.x, p.y, this.office);
    const rest = hit ? null : this.renderer.restAt(p.x, p.y);
    this._pointTo(hit ? hit.id : null, Boolean(hit && hit.desk), rest ? rest.team : '');
    // The cat can be petted, and an empty bowl filled.
    const cat = !hit && this.office && this.office.cat;
    const wx = p.x / this.scale;
    const wy = p.y / this.scale;
    const pointer = hit || rest || this._buddyNamed(p) || (cat && (this.renderer.catAt(wx, wy) || (cat.bowl && !cat.bowl.full && this.renderer.bowlAt(wx, wy))));
    this.canvas.style.cursor = pointer ? 'pointer' : this.renderer.helpAt(p.x, p.y) ? 'help' : 'default';
  }

  /** The buddy whose name plate is at a point of the canvas, or null. */
  _buddyNamed(p) {
    const z = this.model && this.layout && this.officeMenu.named(p.x, p.y);
    return z && this.model.entities.has(z.teamId) ? z.teamId : null;
  }

  /**
   * Over an area's name: all of it when it is cut short, how many have no desk there, and how long a buddy or project has been here and what it
   * did; of an area with a "?" behind its name what it is for. `finger`: how far beside the "?" still counts.
   */
  _labelHover(p, finger = 0) {
    const { renderer } = this;
    const r = this.arrange.drag ? null : renderer.labelAt(p.x, p.y) || renderer.restAt(p.x, p.y) || renderer.helpAt(p.x, p.y, finger);
    const zone = r && this.layout ? this.layout.zones.find((z) => z.key === r.key) : null;
    const more = zone ? [this._restLine(zone.teamId), this._deskLine(zone.team)].filter(Boolean) : [];
    const about = zone && areaHelp(zone.kind, this.t);
    if (r && (r.cut || more.length || about)) this._showLabelTip({ ...r, full: [r.full || this._teamTitle(zone.team), ...more].join(' · '), about });
    else if (this.labelTipKey) this._hideLabelTip();
  }

  /** "2 earlier tasks have no desk" of an area; '' when everybody there has one. */
  _restLine(id) {
    const rest = this.model?.teams.find((x) => x.id === id)?.rest || [];
    return rest.length ? counted(this.t, rest.every((e) => e.kind === 'task') ? 'rest_tasks' : 'rest_chats', rest.length) : '';
  }

  /** The list of those, under the "+2" of their area (ui/officemenu.js). */
  _openRest(id, byKey = false) {
    const r = this.renderer.restRects.find((x) => x.team === id);
    if (!r) return;
    const c = this.canvas.getBoundingClientRect();
    this.officeMenu.open({ kind: 'rest', team: id, x: c.left + r.x, y: c.top + r.y + r.h + 4, from: { w: r.w, h: r.h + 8 } }, byKey);
  }

  /** The keys go to the "+2" of an area: in sight, lit, and said. */
  _goRest(id) {
    this._select(null);
    this.restStop = id;
    this._paint();
    const r = this.renderer.restRects.find((x) => x.team === id);
    if (r) this._scrollTo({ x: r.x + r.w / 2, y: r.y });
    this._say(this.t('rest_go', { name: this._teamTitle(this.model.teams.find((x) => x.id === id)), line: this._restLine(id) }));
  }

  /** "Here for 23 days, 87 tasks done": either half alone when the other is not known, '' for neither. */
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

  /** Onto someone else, or between them and their desk: drawn at once, so that the outline goes with the pointer. */
  _pointTo(id, desk = false, rest = '') {
    const at = () => `${this.hoverId}|${this.hoverDesk}|${this.hoverRest}`;
    const was = at();
    this._setHover(id, desk);
    this.hoverRest = rest;
    if (at() !== was) this._paint();
  }

  _setHover(id, desk = false) {
    this.hoverDesk = Boolean(id && desk); // also when the same one is pointed at, from them to their desk
    this.hoverRest = '';
    if (id === this.hoverId && !(id && id === this.selectedId)) return;
    this.hoverId = id;
    const card = $('hovercard');
    const fold = this._foldParent(id);
    const board = id === BOARD_ID && Boolean(this.summary);
    const robot = id === ROBOT_ID && this.office?.robot;
    const meet = id === MEET_ID;
    // The one selected has the side panel already.
    if (!id || id === this.selectedId || !this.model || (!fold && !board && !meet && !robot && !this.model.entities.get(id))) {
      card.hidden = true;
      const leader = $('hcLeader');
      if (leader) leader.hidden = true;
      return;
    }
    card.innerHTML = robot ? `<div class="hc-line">${escHtml(`${this.t('robot')} · ${this.t(robot.words())}`)}</div>` : fold ? this._helpersCardHtml(fold, null) : board ? this._boardCardHtml() : meet ? this.meetRoom.cardHtml() : this._cardHtml(this.model.entities.get(id));
    card.hidden = false;
    this._positionHover();
  }

  /** A description for screen readers, with who sent the task and how many are helping. */
  _withHelpers(desc, n, e) {
    const zh = this._l() === 'zh';
    const more = [];
    const sent = sentLine(e, this.model.entities, this.t, this.groups);
    if (sent) more.push(sent);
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
   * Beside the person when there is room, else docked at the top or bottom with a leader line: they, the marker over their
   * head and their name are never covered. No card at all when even the compact one has no room.
   */
  _positionHover() {
    const card = $('hovercard');
    const leader = $('hcLeader');
    const hide = () => {
      card.hidden = true;
      if (leader) leader.hidden = true;
    };
    let focus = this.hoverId && this.hoverId !== this.selectedId ? this._focusOf(this.hoverId) : null;
    if (!focus) return hide();
    // They are out of sight, and it is their desk that is pointed at: beside that.
    const [top, bottom] = this.hoverDesk ? this._lookedAt() : [];
    if (focus.box.y > bottom || focus.box.y + focus.box.h < top) focus = this._focusOf(this.hoverId, true);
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

  /**
   * Where the canvas shows someone (canvas CSS px): their character, or with `desk` the desk they are not at; or the whiteboard, or the
   * meeting room.
   */
  _focusOf(id, desk = false) {
    if (id === MEET_ID) {
      const box = this.renderer.meetBox();
      return box ? { box, anchor: { x: box.x + box.w / 2, y: box.y + 6 } } : null;
    }
    if (id === BOARD_ID) {
      const box = this.renderer.boardBox();
      return box ? { box, anchor: this.renderer.boardAnchor() } : null;
    }
    if (id === ROBOT_ID) return this.renderer.robotFocus();
    // The +N badge, or a helper folded into one: the badge by the desk they help.
    const fold = this._foldParent(id) || this._foldedUnder(id);
    if (fold) {
      const box = this.renderer.foldBox(fold);
      return box ? { box, anchor: this.renderer.foldAnchor(fold) } : null;
    }
    const a = this.office && this.office.actors.get(id);
    if (a && a.mode !== 'out' && !(desk && a.mode !== 'sitting' && this.layout?.desks.has(id))) {
      const box = this.renderer.personRect(a);
      return box ? { box, anchor: this.renderer.screenPos(a) } : null;
    }
    // Out for lunch, or a quiet project's: also their desk, with the sign on it.
    if (!a && !this.model?.entities.get(id)?.quiet) return null;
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
    const esc = escHtml;
    const statusKey = e.quiet ? 'status_quiet' : e.unread && e.status === 'done' ? 'status_unread' : `status_${e.status}`;
    const pill = pillClass(e);
    const team = this.model.teams.find((x) => x.id === e.teamId);
    // Cut short: the full title is in the side panel.
    const name = e.kind === 'companion' ? e.name : truncateText(e.title || t('untitled'), 24);
    const breakAct = this._breakActivity(e);
    const doing = e.status === 'running' && e.phase ? t(`phase_${e.phase}`) : breakAct ? t('on_break', { what: t('activity_' + breakAct) }) : '';
    const line = describeEntity(e, { lang: this._l(), now, activityLabel: breakAct ? t('activity_' + breakAct) : '' });
    const day = dayLine(e, now, t); // their 100th day, an anniversary, or new today (office/newcomers.js)
    const meta = [];
    const sent = sentLine(e, this.model.entities, t, this.groups);
    if (sent) meta.push(sent);
    if (e.inBuddyWorkspace && team) meta.push(t('in_workspace', { name: team.title }));
    if (e.projectName && (!team || team.kind !== 'project')) meta.push(e.projectName);
    else if (team && e.kind !== 'companion') meta.push(this._teamTitle(team));
    if ((e.status === 'awaiting' || e.status === 'error') && e.lastActivityAt && now - e.lastActivityAt > 60000) meta.push(t('hc_waited', { d: formatDuration(now - e.lastActivityAt, this._l()) }));
    else if (e.status === 'running' && e.startedAt) meta.push(`${t('field_since')} ${formatDuration(now - e.startedAt, this._l())}`);
    else if (e.lastActivityAt) meta.push(formatAgo(e.lastActivityAt, now, this._l()));
    // The cat is on their keyboard: nobody has waited longer.
    const visit = this.office && this.office.cat && this.office.cat.visit;
    if (visit && visit.id === e.id && visit.phase === 'on') meta.push(t('cat_longest'));
    if (looksStuck(e, now)) meta.push(t('hc_quiet', { d: formatDuration(quietMs(e, now), this._l()) }));
    if (atLunch(this.office, e.id)) meta.push(t('lunch_out'));
    // A project's is on its name.
    const desk = e.kind === 'companion' ? this._deskLine(team) : '';
    return (
      `<div class="hc-head"><span class="hc-name">${esc(name)}</span><span class="hc-kind">${esc(t('kind_' + e.kind))}</span></div>` +
      `<div class="hc-pill"><span class="pill ${pill}">${esc(t(statusKey))}${doing ? ' · ' + esc(doing) : ''}</span></div>` +
      `<div class="hc-line">${esc(line)}</div>` +
      (day ? `<div class="hc-line">${esc(day)}</div>` : '') +
      (meta.length ? `<div class="hc-meta">${esc(meta.join(' · '))}</div>` : '') +
      (desk ? `<div class="hc-meta hc-desk">${esc(desk)}</div>` : '') +
      (this.reqView ? reqHoverHtml(this.reqView, this.model, e.id, t, this._l()) : '')
    );
  }

  /** Everyone helping one desk, for one of them (`current`) or for the "+N" badge. */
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
        const req = w.status === 'awaiting' && w.interactions && w.interactions[0];
        const reqTitle = req ? friendlyRequestTitle(req, this._l()) : '';
        let doing = '';
        if (req) doing = t('req_' + (req.kind || 'other')) + (reqTitle ? '：' + truncateText(reqTitle, 16) : '');
        else if (w.status === 'error') doing = w.usageLimit ? t('usage_limit') : truncateText(w.errorText || '', 20);
        else if (w.status === 'running' && w.phase && hasString(this.lang, `phase_${w.phase}`)) doing = t(`phase_${w.phase}`);
        else if (w.summary) doing = truncateText(w.summary, 24);
        if (doing === title) doing = '';
        const where = helpsIn(w, t, this.groups);
        return `<li class="hc-helper${w.id === current ? ' is-current' : ''}"><span class="pill ${pillClass(w)}">${esc(t('status_' + w.status))}</span><span class="hc-helper-text">${esc(title)}${doing ? ` · ${esc(doing)}` : ''}${where ? `<small>${esc(where)}</small>` : ''}</span></li>`;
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
    if (team.kind === 'companion') return t('team_companion_open', { name: team.title }); // both layout versions seat buddies at open benches
    if (team.kind === 'standalone') return t('team_standalone');
    if (team.kind === 'orca') return t('team_orca');
    if (team.kind === 'remote') return t('team_remote', { name: team.title });
    return team.title;
  }

  _onClick(ev) {
    if (this.arrange.on) return; // the pointer events pick and drag blocks
    if (ev.pointerType === 'touch') this._hideLabelTip(); // a finger leaves nothing it hovered over
    const p = this._eventPos(ev);
    const hit = this.renderer.hitTest(p.x, p.y, this.office);
    const skip = this.petClickSkip;
    this.petClickSkip = false;
    if (!hit && this.office && this.office.cat) {
      // Nothing selected and nothing said. A press on the cat petted it already; it meows while a long wait has it.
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
      const finger = ev.pointerType === 'touch' ? FINGER : 0;
      if (this.renderer.helpAt(p.x, p.y, finger)) return this._labelHover(p, finger); // for a finger, which hovers over nothing
      const named = this._buddyNamed(p);
      const rest = this.renderer.restAt(p.x, p.y) || (!named && finger && this.renderer.restAt(p.x, p.y, finger));
      if (rest) this._openRest(rest.team);
      else this._select(named, false, '', true);
      return;
    }
    if (hit.fold) {
      this._select(hit.fold, false, '', true);
      return;
    }
    if (hit.board || hit.meet) {
      this._select(hit.id);
      return;
    }
    if (hit.robot) {
      // It beeps and says what it is doing; nothing selected.
      this.office.robot.beep(Date.now());
      if (!this.prefs.muted) this.sounds.play('beep');
      this._paintSoon();
      return;
    }
    const e = this.model.entities.get(hit.id);
    if (!e) return;
    this._sayDoing(e);
    this._select(hit.id, false, '', hit.desk);
  }

  /** What someone is doing, in a bubble over them. */
  _sayDoing(e) {
    if (e.quiet) return;
    const act = this._breakActivity(e);
    this._bubble(e, describeEntity(e, { lang: this._l(), now: Date.now(), activityLabel: act ? this.t('activity_' + act) : '' }), 'say', 6000);
  }

  // ── Petting the cat ──
  // Clicked, it rolls over with little hearts; held, it purrs. The whiteboard counts the day's pets.

  /** A press pets it at once, and goes on while it is held (_petHold). Not through someone standing in front of it. */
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

  _petHold(now) {
    const press = this.petPress;
    if (press && now - press.t0 >= PET_HOLD_AFTER_MS && !this.office.petCat(now, true)) this.petPress = null;
  }

  /** Pets it once; false while a long wait has it. */
  _petCat(now) {
    if (!this.office || !this.office.petCat(now)) return false;
    this._notePet(now);
    this._paintSoon();
    return true;
  }

  /** One more today: on the board at once, saved a moment later. */
  _notePet(now) {
    if (this._petsDemo()) {
      // The demo's clock may be on another day, which must not get into what is stored.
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

  _petsDemo() {
    return this.mode === 'standalone' || Boolean(this.prefs && this.prefs.demo);
  }

  /**
   * Adds this page's pets to the stored count under the shared lock, so that those of another open office add up. What could
   * not be written goes with the next one.
   */
  async _savePets() {
    const add = this.petsPending;
    if (!add) return;
    this.petsPending = 0;
    // The real clock: a demo time picked meanwhile must not file them under its day.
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
      // Of the faded only who keeps the mark over their head (office/render.js draw).
      .filter((id) => !this.only || this.only.ids.has(id) || ['awaiting', 'error'].includes(this.model.entities.get(id).status))
      .map((id) => ({ id, p: pos(id) }));
    // The "+2" of an area comes before its desks, a buddy's after the buddy.
    for (const team of this.model.teams) {
      const z = team.overflow && L && L.zones.find((q) => q.teamId === team.id);
      if (!z || (this.only && !team.members.some((id) => this.only.ids.has(id)))) continue;
      list.push({ id: REST_STOP + team.id, p: team.kind === 'companion' ? [...pos(team.id).slice(0, 2), 2] : [z.y, z.x, 0] });
    }
    // The whiteboard and the meeting room are reached like a person.
    const board = L && this.summary && L.furniture.find((f) => f.type === 'summaryBoard');
    if (board) list.push({ id: BOARD_ID, p: [board.y, board.x, 0] });
    if (L && L.meet) list.push({ id: MEET_ID, p: [L.meet.y, L.meet.x, 0] });
    return list
      .sort((a, b) => a.p[0] - b.p[0] || a.p[1] - b.p[1] || a.p[2] - b.p[2] || (a.id < b.id ? -1 : 1))
      .map((x) => x.id);
  }

  _onKey(ev) {
    if (!this.model) return;
    if (this.arrange.on) return this._arrangeKey(ev);
    const ids = this._navOrder();
    if (!ids.length) return;
    const on = this.restStop ? REST_STOP + this.restStop : this.selectedId;
    const go = (id) => (id.startsWith(REST_STOP) ? this._goRest(id.slice(REST_STOP.length)) : this._select(id, true));
    if (ev.key === 'Tab' && !ev.shiftKey && on !== ids[ids.length - 1]) {
      ev.preventDefault();
      go(ids[ids.indexOf(on) + 1] || ids[0]);
    } else if (ev.key === 'Tab' && ev.shiftKey && on && on !== ids[0]) {
      ev.preventDefault();
      go(ids[Math.max(0, ids.indexOf(on) - 1)]);
    } else if (this.restStop && (ev.key === 'Enter' || ev.key === ' ')) {
      ev.preventDefault();
      this._openRest(this.restStop, true);
    } else if (['+', '=', '-', '_', '0'].includes(ev.key) && !ev.metaKey && !ev.ctrlKey && !ev.altKey) {
      ev.preventDefault();
      if (ev.key === '0') this._setSize('normal');
      else this._stepSize(ev.key === '-' || ev.key === '_' ? -1 : 1);
    } else if (ev.key === 'Enter' && this.selectedId) {
      this._openSelected();
    } else if (ev.key === 'Escape') {
      if (this.only && !on) this._setOnly(null); // the details first
      else this._select(null);
    }
  }

  // ── What the menu on a right-click does (ui/officemenu.js), and the double click ──

  /** Someone in Cindy, as the button in their details does it; those come up too, for what there is to say when it does not work. */
  _openPerson(id, desk = false) {
    if (this.selectedId !== id || this.selectedChat) this._select(id, false, '', desk); // the person, not one of their chats
    return this._openSelected();
  }

  /** Copies a text, from the click itself; a short word over the office says how it went. */
  async _copy(text, said) {
    const ok = await copyText(document, text, $('app'));
    this.notices ||= new NoticeStack({ host: $('stage'), restore: () => focusBack(this.canvas), closeLabel: '', reduced: this.reducedMotion });
    this.notices.closeLabel = this.t('a11y_close');
    this.notices.show({ kind: ok ? 'success' : 'info', title: this.t(ok ? said : 'menu_copyFailed') });
  }

  /** A block to the front of its own band, as arranged by hand. */
  _toFront(key) {
    const { order } = this.layout;
    this._applyOrder(moveInTier(order, key, -order.length), key);
    if (!this.arrange.on) this.arrange.sel = null;
    this._paint();
  }

  /** 「只看」: one thing at full strength and everybody else faded, or everybody again (null). Not kept. */
  _setOnly(what) {
    if (!what && !this.only) return;
    this.only = onlyThis(what, this.model, this.reqView);
    this._say(this.only ? this.t('only_said', { name: this._onlyName() }) : this.t('only_saidAll'));
    this._renderChrome();
    const chip = $('stats').querySelector('.is-only');
    if (chip) {
      $('stats').scrollLeft = 0; // a narrow page has the counters in one row that scrolls
      appear(chip, 'translateY(-4px)', MOTION.popover, this.reducedMotion);
    }
    this._paint();
  }

  /** The same with the office and the requirements as they are now; it ends when nothing of it is left. */
  _syncOnly() {
    if (!this.only) return;
    this.only = onlyThis(this.only.what, this.model, this.reqView);
    if (!this.only) this._say(this.t('only_saidAll'));
  }

  // The notes on the whiteboard (office/notes.js, ui/notespanel.js).

  _notesHost() {
    const app = this;
    return {
      get notes() { return app.notes; },
      get t() { return app.t; },
      get reduced() { return app.reducedMotion; },
      get demo() { return app.prefs.demo; },
      get now() { return app.prefs.demo ? Date.now() : realNow(); }, // the demo's clock may be on another day
      get kv() { return app.kvFetch ? { fetchFn: app.kvFetch, locks: app.kvLocks } : null; },
      changed: () => app._notesChanged(),
      saved: () => app._tellSaved(),
      full: () => app._flashNotice(app.t('note_noRoom')),
      // The board's own line for screen readers counts as said (_renderBoardPanel): it does not come again after this one.
      say: (text) => {
        const said = $('srLive').__key;
        app._say(text);
        $('srLive').__key = said;
      },
      leave: () => app.canvas.focus({ preventScroll: true }),
    };
  }

  /** They changed, here or in another window: the board, its details and its card follow at once. */
  _notesChanged() {
    if (!this.model) return;
    this._updateSummary();
    if (this.selectedId === BOARD_ID) this._renderPanel();
    if (this.hoverId === BOARD_ID && !$('hovercard').hidden) {
      this.hoverId = null;
      this._setHover(BOARD_ID);
    }
    this._renderMirror(this.model, Date.now());
    this._paint();
  }

  /** The whiteboard's details with the line for a new note. */
  _writeNote() {
    this._select(BOARD_ID);
    this.notesPanel.write();
  }

  _onlyName() {
    return truncateText(onlyName(this.only.what, this.model, this.reqView, this.t), 40);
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

  /**
   * `scroll`: named somewhere else than on the office, which then goes to where they are now. `chat`: the id of a buddy's chat that it
   * is about, which the details then open. `desk`: picked by their desk, wherever they are themselves.
   */
  _select(id, scroll, chat = '', desk = false) {
    // Going to someone ends arrange mode.
    if (id && this.arrange.on) this._setArrange(false);
    this.restStop = '';
    this.selectedId = id;
    this.selectedChat = chat;
    this.selectedDesk = Boolean(id && desk);
    this.stale = true;
    if (id && id === this.hoverId) $('hovercard').hidden = true;
    const e = id && scroll ? this.model?.entities.get(id) : null;
    if (e) this._sayDoing(e);
    const goes = e || ((id === BOARD_ID || id === MEET_ID) && scroll);
    // For someone picked on the office itself it does not move, also when the details come over them: the owner is looking right there.
    const focus = goes && this._focusOf(id);
    if (focus) this._scrollTo(focus.anchor);
    this._renderPanel();
    if (chat) $('spFields').querySelector('.sp-lane.is-picked')?.scrollIntoView({ block: 'nearest' });
  }

  /** Scroll so a point on the canvas (CSS px) sits in the middle of the visible area. */
  _scrollTo(p) {
    const sc = $('scroller');
    // Above the bottom sheet of a narrow page.
    requestAnimationFrame(() => {
      const visible = sc.clientHeight - this._sheetHeight();
      const top = p.y - visible / 2;
      const left = p.x - sc.clientWidth / 2;
      sc.scrollTo({ top: Math.max(0, top), left: Math.max(0, left), behavior: this.reducedMotion ? 'auto' : 'smooth' });
    });
  }

  // ── Arrange mode ──
  // A whole block is dragged next to another; the plan still wraps by itself. By keyboard Tab picks one, the arrows move it,
  // Enter or Esc ends it. The order is saved with the switches (office/arrange.js).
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

  /** Where a block let go at this point would land: the order that makes, and in which row. Null when nothing would change. */
  _dropFor(key, p) {
    const drop = this.renderer.dropAt(p.x, p.y, key);
    if (!drop) return null;
    // Another tier, or an area that is not dragged: nothing moves, and the words are about this one's tier or about that area.
    if (drop.blocked) return { blocked: true, tier: drop.tier === 'fixed' || drop.tier === 'orca' ? drop.tier : tierOfKey(key) };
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
      const L = this._floorPlan(this.widthTiles, new Map(this.seatMemory), this._heightTiles(this.scale), order);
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

  /** What holds the order of the blocks: the preferences, or with demo data this page only. */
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
    st.arranged = arranged;
    if (!this.prefs.demo) this._savePrefs('order', 'arranged');
  }

  /**
   * A block never seen before joins at the end of its tier, nothing placed moves (office/arrange.js keepOrder). Only the order
   * is written, merged with what is stored: another page may have changed it meanwhile. Nothing when that could not be read.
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
      // Taken on only when nothing changed it meanwhile (a drag in this page wins). This may run twice (host/apphost.js toolLocks).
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
      // Its neighbours in the row.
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

  // ── Side panel ──
  _renderPanel() {
    const panel = $('sidepanel');
    const wasHidden = panel.hidden;
    const showing = this.selectedId === BOARD_ID ? this.summary : this.selectedId === MEET_ID ? this.layout?.meet : this.model?.entities.get(this.selectedId);
    const shows = this._details() === 'card' && this.selectedChat ? `${this.selectedId} ${this.selectedChat}` : this.selectedId;
    const other = this.panelId !== shows;
    if (showing && other) this._sidePanel(panel);
    const direction = document.documentElement.clientWidth <= 640 ? 'translateY(16px)' : panel.classList.contains('is-left') ? 'translateX(-16px)' : 'translateX(16px)';
    const swap = !wasHidden && showing && other && swapContent(panel, () => [...panel.children], this.reducedMotion, 'panel');
    if (!wasHidden && !showing && !this.selectedId) disappear(panel, direction, MOTION.windowOut, this.reducedMotion);
    this._drawPanel();
    if (other && this._details() === 'card') {
      panel.scrollTop = 0;
      $('spError').hidden = true; // it was about the one before
    }
    this.panelId = shows;
    if (wasHidden && !panel.hidden) appear(panel, direction, MOTION.expand, this.reducedMotion);
    if (swap) swap();
    this.tryCard.place();
  }

  /**
   * The side panel stands on the right, or on the left where it would cover whoever it is about there; it changes sides only for that.
   * The handle of the requirements it leaves free.
   */
  _sidePanel(panel) {
    const stage = $('stage');
    const focus = this._focusOf(this.selectedId, this.selectedDesk);
    if (panel.hidden) panel.classList.remove('is-left');
    const w = stage.clientWidth;
    const [inLeft, inRight] = this.bench.handle.right ? [PANEL_IN, PANEL_BESIDE] : [PANEL_BESIDE, PANEL_IN];
    panel.style.setProperty('--sp-left', `${stage.offsetLeft + inLeft}px`);
    panel.style.setProperty('--sp-right', `${document.documentElement.clientWidth - stage.offsetLeft - stage.offsetWidth + inRight}px`);
    if (!focus || w < 2 * PANEL_W) return;
    const x = this.canvas.getBoundingClientRect().left - stage.getBoundingClientRect().left + focus.box.x;
    const covers = (left) => (left ? x < PANEL_W + inLeft : x + focus.box.w > w - PANEL_W - inRight + PANEL_IN);
    const left = panel.classList.contains('is-left');
    if (covers(left) && !covers(!left)) panel.classList.toggle('is-left', !left);
  }

  _drawPanel() {
    $('spFields').classList.toggle('is-stacked', this.selectedId === MEET_ID);
    const panel = $('sidepanel');
    this._dressPanel(panel, this._details() === 'card');
    if (this.selectedId === BOARD_ID && this.summary) {
      this._renderBoardPanel();
      this._syncReqMenu(); // its button was on the person's panel
      return;
    }
    if (this.selectedId === MEET_ID && this.layout && this.layout.meet) {
      this.notesPanel.hide(); // the board's
      this._renderMeetPanel();
      this._syncReqMenu();
      return;
    }
    const e = this.selectedId && this.model ? this.model.entities.get(this.selectedId) : null;
    if (!e) {
      panel.hidden = true;
      if (this.selectedId && this.model && !this.model.entities.get(this.selectedId)) this.selectedId = null;
      const spacer = $('sheetSpacer');
      if (spacer) spacer.style.height = '0px';
      this._announce(null);
      this._syncReqMenu(); // its button went with the panel
      return;
    }
    const wasHidden = panel.hidden;
    panel.hidden = false;
    this.notesPanel.hide(); // the board's
    const team = this.model.teams.find((x) => x.id === e.teamId);
    if (wasHidden) $('spError').hidden = true;
    if (this._details() === 'card') this._drawCard(e, team, Date.now());
    else this._drawList(e, team, Date.now());
    this.renderer.drawPortrait($('spPortrait'), e, this.office && this.office.actors.get(e.id));
    this._announce(e);
    this._fitSheet();
    this._syncReqMenu(); // under its button, as the panel is now
  }

  /** The details look like a card or like a list; what one of them wrote the other does not take for its own. The board's and the meeting room's too. */
  _dressPanel(panel, card) {
    if (panel.classList.contains('is-card') === card) return;
    panel.classList.toggle('is-card', card);
    setAttrs($('spPortrait'), { 'data-px': card ? '60' : null });
    for (const id of ['spSub', 'spStatus', 'spSay', 'spAskList', 'spWork', 'spFields']) setHtml($(id), '');
    for (const id of ['spFrom', 'spDays', 'spWork']) $(id).hidden = true;
    for (const id of ['spStatus', 'spSay', 'spFields']) $(id).hidden = false;
    $('spOpen').className = 'primary';
  }

  /** What only somebody's card has: the board's and the meeting room's do without it. */
  _bareCard() {
    for (const id of ['spFrom', 'spDays', 'spWork']) $(id).hidden = true;
    for (const id of ['spStatus', 'spSay', 'spFields']) $(id).hidden = false;
    $('sidepanel').removeAttribute('data-tone');
  }

  /** Whom a card is about: the chat of a buddy's that was picked, else `e`. The list is about `e` with that chat marked. */
  _cardOf(e) {
    return (this._details() === 'card' && e?.sideChats?.find((c) => c.id === this.selectedChat)) || e;
  }

  /** The group chat somebody, a buddy's chat or what one of them sent goes with: { name, color, auto }, or null. */
  _groupOf(x) {
    const [g] = this.reqView?.laneGroups.get(x.id) || [];
    if (g?.auto) return g;
    const from = x.kind === 'worker' ? x.helpsIn : x.sentIn;
    const name = x.inGroup?.name || (from?.group && sentGroupName(from, x.kind === 'worker' ? x.parentCompanion : x.delegatedById, this.groups?.items));
    return name ? { name, auto: true } : null;
  }

  /** The button that opens them in Cindy, and the one for their look: on anyone's but a buddy's that of everyone in the area they sit in, or of that buddy's conversations; its name says whose. */
  _drawButtons(e, team, word) {
    const open = $('spOpen');
    setText('spOpen', this.t(word));
    open.hidden = false; // hidden on the whiteboard's panel
    open.disabled = !e.open;
    const look = lookTarget(e, e.lookTeam ? this.model.teams.find((x) => x.id === e.lookTeam) : team, { mode: this.mode, demo: this.prefs.demo });
    const lookBtn = $('spLook');
    lookBtn.hidden = !look;
    if (!look) return;
    setText('spLook', this.t('custom_open'));
    const label = lookWords(look, this.t).title;
    if (lookBtn.getAttribute('aria-label') !== label) lookBtn.setAttribute('aria-label', label);
  }

  /** Those who help somebody, on stools or not. */
  _helpersOf(e) {
    return this.helpers?.byParent.get(e.id) || [...this.model.entities.values()].filter((x) => x.parentId === e.id);
  }

  /** The details as a card (ui/personcard.js): of somebody, or of the chat of theirs that was picked. */
  _drawCard(e, team, now) {
    const { t, model: { entities, canAnswer } } = this;
    const lang = this._l();
    const esc = escHtml;
    const x = this._cardOf(e);
    const chat = x === e ? null : x;
    const buddy = e.kind === 'companion' && !chat;
    const title = chat ? chat.title || t('untitled') : this._nameOf(e);
    const asks = canAnswer ? requestsFor(e, entities) : { items: [] };
    if (chat) asks.items = asks.items.filter((r) => requestOfTask(r, chat));
    const ask = this._askShown(asks.items);
    // Who, and how they are doing.
    const by = chat ? e : entities.get(e.kind === 'worker' ? e.parentId : e.sentBy);
    const from = $('spFrom');
    from.hidden = !by;
    setHtml(from, by ? CARD_BACK + esc(truncateText(this._nameOf(by), 24)) : '');
    if (by) from.dataset.pick = by.id;
    setText('spTitle', title);
    const days = buddy && team?.desk?.since ? daysIn(team.desk.since, now) : 0;
    setText('spDays', days ? t(days === 1 ? 'desk_days_one' : 'desk_days', { days }) : '');
    $('spDays').hidden = !days;
    const act = this._breakActivity(e);
    const away = chat ? '' : atLunch(this.office, e.id) ? t('lunch_out') : act ? t('on_break', { what: t('activity_' + act) }) : '';
    const asker = ask?.from ? entities.get(ask.from.id) : x.status === 'awaiting' ? x : null;
    const { tone, word, more } = cardState(x, { t, lang, now, ask, askedAt: asker?.lastActivityAt || 0, away });
    $('sidepanel').dataset.tone = tone;
    setHtml($('spSub'), `<b>${esc(word)}</b>${more ? ` ${esc(more)}` : ''}`);
    setHtml($('spStatus'), '');
    $('spStatus').hidden = true;
    $('spNote').hidden = true; // the board's line only
    // The one thing to read: what they ask, or what there is to say.
    const rows = chat ? [] : cardRows(e, entities, this._helpersOf(e), buddy && Boolean(this._chatOf(e) || (ask && e.status === 'done' && e.reply)));
    const recap = chat ? null : this._recapOf(e);
    const at = recap && (recap.at || recap.made);
    const when = at ? new Date(at).toLocaleString(lang === 'en' ? 'en-US' : 'zh-CN', { dateStyle: 'short', timeStyle: 'short' }) : '';
    const say = ask ? '' : cardSay(x, {
      t, lang, recap, when, alone: !rows.length, day: chat ? '' : dayLine(e, now, t), whole: this.sayWhole === x.id,
    });
    setButtons($('spSay'), say, 'whole', 'stages');
    $('spSay').hidden = !say;
    this._renderAsks(asks);
    // What they have going, and where it belongs.
    setButtons($('spWork'), cardWork(rows, {
      t, lang, now, all: this.sentAll === e.id, quietOpen: this.quietOf === x.id,
      title: t(buddy ? 'pc_work' : rows.every((r) => r.what === 'helper') ? 'field_specialists' : 'field_delegated'),
      total: buddy ? team?.desk?.n || 0 : 0,
      groupOf: (y) => this._groupOf(y),
      chatName: (y) => y.sentIn.title,
      name: (y, g) => (g && y.group === true && cleanGroupName(y.title) === g.name ? t('reqs_grpHc', { name: g.name }) : y.title || y.subagentType || t(y.kind === 'worker' ? 'kind_worker' : 'untitled')),
    }), 'pick', 'lane', 'chat', 'out', 'quiet', 'sentMore');
    $('spWork').hidden = !rows.length;
    const facts = [];
    const group = this._groupOf(x), short = truncateText(title, 40);
    const sentIn = chat ? null : e.kind === 'worker' ? e.helpsIn : e.sentIn;
    if (group) facts.push(factFrom({ group, title: short, words: fromGroup(x) ? askedHtml(this._askedOf(x.id), { t, lang, whole: this.askedWhole === x.id, attrs: 'data-asked="words"' }) : '' }, t));
    else if (sentIn && !sentIn.group) facts.push(factFrom({ chat: sentIn }, t));
    else if (!by && e.delegatedBy) facts.push([t('sent_from'), esc(e.delegatedBy)]);
    if (!buddy && !chat && (team?.kind === 'project' || e.projectName)) facts.push([t('field_project'), esc(e.projectName || this._teamTitle(team))]);
    if (!chat && e.device && (!e.device.isSelf || e.status === 'offline')) facts.push([t('field_device'), esc(e.device.name + (e.device.online ? '' : ` · ${t('status_offline')}`))]);
    if (chat || reqAssignable(e)) facts.push(factReq(this._reqOf(x.id), x.id, short, t));
    const about = factRecap(x, recap, when, this.recapWhole === x.id, t);
    if (about) facts.push(about);
    setButtons($('spFields'), cardFacts(facts), 'reqFor', 'asked', 'chat', 'recap', 'stages');
    $('spFields').hidden = !facts.length;
    // Answering is the thing to do while there is something to answer.
    this._drawButtons(e, team, ask ? 'pc_open' : cardOpens(x, now));
    $('spOpen').className = ask ? 'secondary is-main' : 'primary';
    if (chat) $('spLook').hidden = true;
  }

  /** The details as a list of all there is. */
  _drawList(e, team, now) {
    const t = this.t;
    $('spSay').hidden = false;
    $('spStatus').hidden = false;
    $('spFields').hidden = false;
    setText('spTitle', e.kind === 'companion' ? e.name : e.title || t('untitled'));
    const sub = [t('kind_' + e.kind)];
    if (team && e.kind !== 'companion') sub.push(this._teamTitle(team));
    setText('spSub', sub.join(' · '));
    const statusKey = e.quiet ? 'status_quiet' : e.unread && e.status === 'done' ? 'status_unread' : `status_${e.status}`;
    const breakAct = this._breakActivity(e);
    const doing = e.status === 'running' && e.phase ? ' · ' + t(`phase_${e.phase}`) : breakAct ? ' · ' + t('on_break', { what: t('activity_' + breakAct) }) : '';
    const stHtml = `<span class="pill ${pillClass(e)}">${this._esc(t(statusKey) + doing)}</span>`;
    setHtml($('spStatus'), stHtml);
    const label = breakAct ? t('activity_' + breakAct) : '';
    const day = dayLine(e, now, t);
    setText('spSay', describeEntity(e, { lang: this._l(), now, activityLabel: label }) + (day ? ' ' + day : ''));
    $('spNote').hidden = true; // the board's line only
    const rows = [];
    // Its requirement, or a way to put it in one, comes first.
    if (reqAssignable(e)) rows.push([t('reqs_field'), this._reqControl(e.id, e.title || t('untitled'))]);
    const sender = sentLine(e, this.model.entities, t, this.groups, true);
    if (sender) rows.push([t('sent_from'), sender + this._askedPart(e)]);
    // `recap`: its summary as written for the search; `summary`: what they are doing now, from Cindy.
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
    // Requests that can be answered right here are not listed again.
    const asks = this.model.canAnswer ? requestsFor(e, this.model.entities) : { items: [] };
    if (e.interactions && e.interactions.length && !asks.items.length) {
      rows.push([t('field_requests'), '<ul>' + e.interactions.map((r) => { const title = friendlyRequestTitle(r, this._l()); return `<li>${this._esc(t('req_' + (r.kind || 'other')))}${title ? '：' + this._esc(title) : ''}</li>`; }).join('') + '</ul>']);
    }
    if (e.delegatedBy && e.projectName) rows.push([t('field_project'), this._esc(e.projectName)]);
    if (e.kind === 'worker' && e.parentId) {
      const parent = this.model.entities.get(e.parentId);
      const where = helpsIn(e, t, this.groups);
      if (parent) rows.push([t('field_helping'), goTo(parent.id, truncateText(this._nameOf(parent), 30)) + (where ? ' ' + this._esc(where) : '')]);
    }
    if (e.reply && e.reply.text && (e.status === 'done' || e.kind === 'companion')) rows.push([t('field_reply'), `<div class="sp-reply">${this._esc(plainReply(e.reply.text))}</div>`]);
    const helpers = this._helpersOf(e);
    if (helpers.length) {
      rows.push([t('field_specialists'), `<ul class="sp-sent">${peopleList(helpers, {
        t, name: (w) => truncateText(w.title || w.subagentType || t('kind_worker'), 30),
        more: (w) => {
          const where = helpsIn(w, t, this.groups);
          return (w.status === 'running' && w.phase && hasString(this.lang, `phase_${w.phase}`) ? ' · ' + this._esc(t(`phase_${w.phase}`)) : '') + (where ? `<small>${this._esc(where)}</small>` : '');
        },
      })}</ul>`]);
    }
    if (e.device && (!e.device.isSelf || e.status === 'offline')) rows.push([t('field_device'), this._esc(e.device.name + (e.device.online ? '' : ` · ${t('status_offline')}`))]);
    // On a project's task its project's.
    const desk = team && (e.kind === 'companion' || team.kind === 'project') ? this._deskLine(team) : '';
    if (desk) rows.push([t(e.kind === 'companion' ? 'field_tenure' : 'field_projectTenure'), this._esc(desk)]);
    if (e.agentKind) rows.push([t('field_engine'), this._esc(e.agentKind === 'cc' ? 'Claude Code' : e.agentKind === 'codex' ? 'Codex' : e.agentKind)]);
    // A buddy's chats are listed instead of drawn as more people, each with what was sent from it and a requirement of its own.
    const work = workList(e, this.model.entities, {
      t, all: this.sentAll === e.id, picked: this.selectedChat, name: (x) => truncateText(this._nameOf(x), 28),
      control: (c, bare) => this._reqControl(c.id, c.title || t('untitled'), bare),
      group: (c) => {
        const gs = (c.group && this.reqView && this.reqView.laneGroups.get(c.id)) || [];
        return gs.length === 1 && gs[0].name === cleanGroupName(c.title) ? gs[0] : null;
      },
    });
    if (work) rows.push([t(work.key), work.html, work.wide]);
    const html = rows.map(([k, v, wide]) => `<dt${wide ? ' class="is-wide"' : ''}>${this._esc(k)}</dt><dd${wide ? ' class="is-wide"' : ''}>${v}</dd>`).join('');
    setButtons($('spFields'), html, 'reqFor', 'pick', 'chat', 'asked');
    const chat = this._chatOf(e);
    this._drawButtons(e, team, !chat ? 'openInCindy' : chat.group ? 'openGroupChat' : 'openThisChat');
    this._renderAsks(asks);
  }

  // ── What a group chat said that somebody is at (ui/askedwords.js) ──

  /** Whose an id is: someone in the office, or a buddy's chat. */
  _whose(id) {
    const { who, chat } = this.model ? this.bench.whose(id) : {};
    return chat || who || null;
  }

  _askedOf(id) {
    return this.askedWords.of(id, this._askedMark(this._whose(id)));
  }

  /** Another one when there may be other words by now: a buddy's chat goes on in the same conversation, a task is given more work. */
  _askedMark(e) {
    return (e?.group === true ? e.lastActivityAt : e?.handedAt) || 0;
  }

  /** In the details of someone who was sent from a group chat: what was said there, and the way to it. */
  _askedPart(e) {
    if (!fromGroup(e)) return '';
    const t = this.t;
    const words = askedHtml(this._askedOf(e.id), { t, lang: this._l(), whole: this.askedWhole === e.id, attrs: 'data-asked="words"' });
    return `${words}<button type="button" class="secondary is-small" data-asked="go" aria-label="${this._esc(t('reqs_toGroupLabel', { title: truncateText(this._nameOf(e), 40) }))}">${this._esc(t('reqs_toGroup'))}</button>`;
  }

  _askedCame(id) {
    if (this.selectedId === id || this.selectedChat === id) this._renderPanel();
    this.bench.reqs.askedCame(id);
  }

  /** To what the group chat said, in Cindy: as near to it as that lets the page. What opened, or why nothing did, is told. */
  async _toGroup(id) {
    const e = this._whose(id);
    if (!e) return;
    const asked = await this.askedWords.found(id, this._askedMark(e));
    const tell = (text) => this._tell(text);
    if (!asked) {
      // Then at least the conversation in that chat that it came from.
      const buddy = this.model?.entities.get(e.sentBy);
      const chat = e.sentIn?.id || '';
      return e.group === true ? this._openInCindy(e.open, tell) : buddy && chat.startsWith('session:') ? this._openChat(buddy, chat, tell) : tell(this.t('asked_none'));
    }
    const link = !this.prefs.demo && this.bridge && await followAsked(this.bridge, asked);
    if (!link) return this._openInCindy(asked.open, tell);
    const buddy = this.model?.entities.get(`companion:${asked.open.fallbackCompanionId}`);
    tell(asked.itself ? this.t('asked_itself') : this.t('asked_atLane', { name: buddy?.name || this.t('kind_companion') }));
  }

  /** The latest there is to say of somebody, or of a buddy's chat: { what, text, at (ms, 0: not known) }, or null. */
  _latestOf(e) {
    if (!e) return null;
    const t = this.t;
    const [ask] = e.interactions || [];
    if (e.status === 'awaiting' && ask) return { what: t('reqs_is_awaiting'), text: friendlyRequestTitle(ask, this._l()) || t('req_' + (ask.kind || 'other')), at: 0 };
    if (e.status === 'error' && (e.errorText || e.usageLimit)) return { what: t('reqs_is_error'), text: e.usageLimit ? t('usage_limit') : e.errorText, at: 0 };
    const recap = this._recapOf(e);
    if (recap) return { what: t('field_summary'), text: recap.text, at: recap.at || recap.made };
    const text = e.reply && plainReply(e.reply.text);
    return text ? { what: t('field_reply'), text, at: 0 } : null;
  }

  /** The summary of a task or conversation: { text, at, count, made (ms, 0: not known) }, or null. The demo has its own. */
  _recapOf(e) {
    if (e.kind !== 'task' && e.kind !== 'session') return null;
    const r = e.recap || (this.prefs.demo && this.prefs.summaries ? demoRecap(e.open && (e.open.taskId || e.open.sessionId), this._l()) : null);
    const text = r && typeof r.text === 'string' ? r.text.trim() : '';
    return text ? { text, at: Number.isFinite(r.at) ? r.at : 0, count: Number.isSafeInteger(r.count) ? r.count : 0, made: Number.isFinite(r.made) && r.made > 0 ? r.made : 0 } : null;
  }

  /** Narrow layouts: room under the office for the sheet, so that its last rows can stand above it. */
  _fitSheet() {
    const spacer = $('sheetSpacer');
    const want = this._sheetHeight() + 'px';
    if (spacer && spacer.style.height !== want) spacer.style.height = want;
  }

  // ── While you were away (office/away.js) ──
  // Back after a while, the owner finds a small card of what finished, failed or waits; a row goes to whom it is about.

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
    window.addEventListener('focus', () => this._checkPresence()); // and every second while the page shows (_loop)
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

  /** What the page saw finish or fail, for the card. */
  _noteAwayEvent(e, now) {
    if (e.status !== 'done' && e.status !== 'error') return;
    this.awayEvents.push({ id: e.id, name: (e.kind === 'companion' ? e.name : e.title) || '', kind: e.status, at: now });
    const old = now - 24 * 3600 * 1000;
    while (this.awayEvents.length > 400 || (this.awayEvents.length && this.awayEvents[0].at < old)) this.awayEvents.shift();
  }

  _awayThreshold() {
    return this.prefs.demo || this.mode === 'standalone' ? AWAY_DEMO_MS : AWAY_MS;
  }

  /** Is the owner looking (office/away.js present)? Back after long enough: the line waves, and the card. */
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
    // A fresh snapshot is on its way: the card is made from it.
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
    toggleSurface($('away'), true, this.reducedMotion);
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
    toggleSurface(box, false, this.reducedMotion);
    if (byHand || hadFocus) this.canvas.focus();
  }

  /** "While you were away" from now on only: the clock jumped, or the data was switched. No card, on show or about to be. */
  _awayAfresh() {
    const now = Date.now();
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

  // ── Sounds (office/sounds.js) ──
  // One sound for an update. The logic page is asked first: it reads the mute switch and lets one page play. A page out of
  // sight asks a little later, so that one in sight plays when there is one.

  _toggleSound() {
    this.prefs.muted = !this.prefs.muted;
    this._savePrefs('muted');
    this._renderChrome();
    this._say(this.t(this.prefs.muted ? 'said_muted' : 'said_unmuted'));
    // The click lets the browser play it.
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

  // ── Answering a buddy from the side panel ──
  // A buddy's card, or that of a task it sent out, lists what it waits on (office/answers.js requestsFor). Nothing goes out
  // but on a click, the logic page checks the answer again, and an Allow is asked once more in Cindy's own box.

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
    // Whom the owner walks over to after answering (_visitFor).
    this.askCard = { id: this.selectedId, loose: Boolean(asks.loose) };
    if (!asks.items.length) {
      box.hidden = true;
      setHtml(list, '');
      return;
    }
    box.hidden = false;
    setText('spAsksTitle', this.t('ask_title'));
    const note = asks.loose ? `<p class="sp-asks-note">${this._esc(this.t('ask_loose', { name: asks.buddy.name }))}</p>` : '';
    const active = document.activeElement;
    const key = active && list.contains(active) ? active.getAttribute('data-key') : null;
    const open = this._askShown(asks.items).ref;
    if (!setHtml(list, note + asks.items.map((r, i) => this._askHtml(r, i, r.ref === open)).join('')) || !key) return;
    const again = [...list.querySelectorAll('[data-key]')].find((el) => el.getAttribute('data-key') === key);
    const target = again && !again.disabled ? again : again ? again.closest('.ask') : null;
    if (target) target.focus();
  }

  /** One request as a card: what it asks and the buttons that answer it. */
  _askHtml(r, i, open) {
    const t = this.t;
    const card = this._details() === 'card';
    const esc = (x) => this._esc(x);
    const st = this.asks.get(r.ref) || {};
    const busy = st.state === 'busy';
    const locked = busy || st.state === 'done';
    const off = locked ? ' disabled' : '';
    const id = `ask${i}`;
    const at = (what) => ` data-i="${i}" data-ref="${esc(r.ref)}" data-key="${esc(r.ref + '|' + what)}"`;
    const d = r.detail;
    if (card && !open) return `<button type="button" class="pc-next" data-act="unfold"${at('card')}><span class="sico sico-wait" aria-hidden="true"></span><span>${esc(this._askLine(r))}</span>${MENU_MORE}</button>`;
    // The card says itself what kind of request it is.
    const kind = card ? [] : [t('req_' + r.kind)];
    if (!card && r.kind === 'permission' && d && d.tool) kind.push(d.tool);
    if (r.from && r.from.title) kind.push(t('ask_from', { title: truncateText(r.from.title, 24) }));
    else if (r.maybeFrom) {
      // It may be from any of these: the office cannot tell.
      const n = r.maybeFrom.length;
      const [a, b] = r.maybeFrom.map((x) => truncateText(x.title || t('untitled'), n > 1 ? 16 : 24));
      kind.push(n === 1 ? t('ask_from_maybe', { title: a }) : n === 2 ? t('ask_from_either', { a, b }) : t('ask_from_one_of', { n }));
    }
    let label = `${id}-k ${id}-q`;
    let body = '';
    const opens = (key) => `<div class="ask-btns"><button type="button" class="secondary is-small" data-act="open"${at('open')}>${esc(t(key))}</button></div>`;
    if (r.alsoAsking) {
      // Another task of the buddy, or the buddy itself, waits on the same words: a click here could answer that one. Only
      // Cindy's own way in.
      const other = r.alsoAsking[0];
      const name = truncateText(other.title || t('untitled'), 24);
      const why = other.id === `companion:${r.companionId}` ? t('ask_also_buddy', { name }) : t('ask_also_asking', { title: name });
      body = `<p class="ask-q" id="${id}-q">${esc(friendlyRequestTitle(r, this._l()) || t('req_' + r.kind))}</p><p class="ask-hint">${esc(why)}</p>`;
      body += opens(r.kind === 'question' ? 'ask_open_question' : 'ask_open');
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
        return `<p class="ask-q" id="${id}-q${qi}">${head}</p><div class="ask-opts${q.multiSelect ? '' : ' is-one'}" role="group" aria-labelledby="${id}-q${qi}">${opts}</div>`;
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
      body += opens(r.kind === 'question' ? 'ask_open_question' : 'ask_open');
    }
    const said = this._askStatusText(st);
    if (said) {
      const tone = st.state === 'error' ? ' is-error' : st.state === 'done' ? ' is-done' : '';
      body += `<p class="ask-status${tone}">${esc(said)}</p>`;
      // After a failure the way into Cindy is right there (unless the request is gone anyway).
      if (st.state === 'error' && st.code !== 'TARGET_UNAVAILABLE' && !/data-act="open"/.test(body)) body += opens('ask_open');
    }
    const cls = st.state === 'done' ? ' is-done' : '';
    return `<div class="ask${cls}" role="group" aria-labelledby="${label}" aria-busy="${busy}" tabindex="-1"${at('card')}><div class="ask-kind" id="${id}-k">${esc(kind.join(' · '))}</div>${body}</div>`;
  }

  /** The request of these that is there in full on the card: the one asked for, else the first. */
  _askShown(items) {
    return items.find((r) => r.ref === this.askOpen) || items[0];
  }

  /** A request in one line. */
  _askLine(r) {
    const { t } = this;
    const [q] = r.detail?.questions || [];
    if (r.kind === 'permission' && r.detail) return t('ask_action_' + r.detail.action, { tool: r.detail.tool || t('req_permission') });
    return q?.question || friendlyRequestTitle(r, this._l()) || t('req_' + r.kind);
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
    if (act === 'unfold') {
      this.askOpen = r.ref;
      return this._renderPanel(); // the focus goes to it: it has the same key
    }
    if (r.alsoAsking) return; // may be another task's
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
      // A question that is not multiple choice keeps one.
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

  /** Sends one answer and says how it went; in the demo it is only marked here. An Allow waits while Cindy's box is open. */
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

  /** The owner walks over to the one answered: the task the request came from, else the one whose card it is, else the buddy. */
  _visitFor(r, card) {
    if (!this.office || !r) return;
    const buddy = `companion:${r.companionId}`;
    const id = r.from && r.from.id ? r.from.id : card && card.id && !card.loose ? card.id : buddy;
    this.office.ownerVisit(this.office.actors.has(id) ? id : buddy, Date.now());
  }

  /** Open the conversation or task a request is in, in Cindy. */
  _askOpen(r) {
    return this._openInCindy({ kind: 'companion', companionId: r.companionId, interactionRef: r.ref });
  }

  // ── New Year's Eve and Day (office/seasons/newyear.js) ──
  // From 25 December the whiteboard counts down; the last ten seconds are big in the middle of the office.

  /** New colleagues and anniversaries as the office shows them now: worked out once a minute and with each snapshot. */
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

  /** What is left to the new year in words: days and hours, on the 31st hours and minutes, then seconds; '' for no countdown. */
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

  /** The whiteboard while it counts down: the days, on the 31st the hours and minutes ("8:25"), then as in _countdownText. */
  _countdownBoard(d) {
    const b = this.boardView;
    const ms = b && this._newYearOn(d) ? msToNewYear(d) : null;
    if (ms == null) return b;
    const days = Math.floor(ms / 86400000);
    const m = Math.floor(ms / 60000);
    const big = !isNewYearsEve(d) ? this.t('ny_left_d' + (days === 1 ? '_one' : ''), { d: days }) : m >= 60 ? `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}` : this._countdownText(d);
    return { ...b, countdown: { title: this.t('ny_board_title', { year: newYearOf(d) }), big } };
  }

  /** The countdown in one sentence; '' when there is none. */
  _countdownSay(d = new Date()) {
    const left = this._countdownText(d);
    return left ? this.t('ny_say', { year: newYearOf(d), left }) : '';
  }

  /** The year's last ten seconds in big digits over the office, then the new year for a moment; drawn when it changes. */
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
    putPixels($('nyCountDigits'), paintDigits(String(n), { scale: 3, shadow: '#7a4a12' }));
  }

  // ── The day's whiteboard (office/summary.js) ──
  // In short on the board in the lounge, in full in the side panel, in one sentence for screen readers and the hover card.

  /** Today's summary again: on every snapshot, and every 10 s (midnight, and waits going on). */
  _updateSummary(now = Date.now()) {
    this.summary = this.model ? daySummary(this.model, now) : null;
    if (this.summary) this.summary.pets = this._petsToday(now); // the cat petted today (not in the model)
    this.boardView = this._boardView();
  }

  _petsToday(now) {
    return petsToday(this._petsDemo() ? this.demoPets : this.pets, now);
  }

  _nameOf(e) {
    return e.kind === 'companion' ? e.name : e.title || this.t('untitled');
  }

  /** What the board says (office/render.js drawSummaryBoard). */
  _boardView() {
    const s = this.summary;
    return s && { title: this.t('board_title'), done: s.done.length, errors: s.errors.length, notes: this.notes.open.length };
  }

  /** The day in one sentence. */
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
      (this.notes.open.length ? `<ul class="hc-notes">${this.notes.open.map((n) => `<li>${esc(n.text)}</li>`).join('')}</ul>` : '') +
      `<div class="hc-meta">${esc(t('board_hint'))}</div>`
    );
  }

  /** The whiteboard's side panel: the people in it are buttons that go to them. */
  _renderBoardPanel() {
    const panel = $('sidepanel');
    const s = this.summary;
    const t = this.t;
    const l = this._l();
    const esc = (v) => this._esc(v);
    panel.hidden = false;
    this._bareCard();
    setText('spTitle', t('board_title'));
    setText('spSub', t('board_sub', { date: this._dayLabel(s.now) }));
    setHtml($('spStatus'), `<span class="pill${s.done.length ? ' done' : ''}">${esc(t('board_done'))} ${s.done.length}</span> <span class="pill${s.errors.length ? ' error' : ''}">${esc(t('board_errors'))} ${s.errors.length}</span>`);
    setText('spSay', this._boardSay());
    // While it counts down: when the fireworks are.
    const noteKey = fireworksNoteKey(new Date(), this.prefs.newYear, 'open');
    setText('spNote', noteKey ? t(noteKey) : '');
    $('spNote').hidden = !noteKey;
    this.notesPanel.draw();
    const teamName = (e) => {
      const team = e.kind === 'companion' ? null : this.model.teams.find((x) => x.id === e.teamId);
      return team ? this._teamTitle(team) : '';
    };
    if (this._details() === 'card') return this._boardCard(s, teamName);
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
    this._boardSaid(s);
  }

  /** The same as a card: only the lists there is something in. */
  _boardCard(s, team) {
    const { t } = this;
    const lang = this._l();
    $('spStatus').hidden = true; // the sentence says how many
    setButtons($('spWork'), cardBoard(s, { t, lang, team, name: (e) => this._nameOf(e), has: (id) => this.model.entities.has(id) }) +
      `<section>${s.pets ? `<p class="pc-how">${escHtml(`${t('board_f_pets')} ${t('board_pets_n', { n: s.pets })}`)}</p>` : ''}${cardMore(t('board_f_how'), t('board_how') + (lang === 'zh' ? '' : ' ') + t('board_how_more'), this.sayWhole === BOARD_ID)}</section>`, 'pick', 'whole');
    $('spWork').hidden = false;
    $('spFields').hidden = true;
    this._boardSaid(s);
  }

  _boardSaid(s) {
    const t = this.t;
    const l = this._l();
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
    this._fitSheet();
  }

  /** The meeting room's side panel (office/meetingpanel.js). */
  _renderMeetPanel() {
    const t = this.t;
    $('sidepanel').hidden = false;
    this._bareCard();
    const m = this.meetRoom.current;
    const say = this.meetRoom.say();
    setText('spTitle', t('meet_room'));
    setText('spSub', m ? crewName(m.crew, t) : '');
    const [card, state] = [this._details() === 'card', this._esc(t(m ? 'meet_on' : 'meet_free'))];
    setHtml($('spStatus'), card ? '' : `<span class="pill${m ? ' running' : ''}">${state}</span>`);
    if (card) {
      $('spStatus').hidden = true;
      if (m) $('sidepanel').dataset.tone = 'live';
      $('spSub').__html = null; // the crew's name was written over it
      setHtml($('spSub'), `<b>${state}</b>${m ? ` ${this._esc(crewName(m.crew, t))}` : ''}`);
    }
    setText('spSay', say);
    setButtons($('spFields'), this.meetRoom.rows(Date.now()).map(([k, v]) => `<dt>${this._esc(k)}</dt><dd>${v}</dd>`).join(''), 'meet');
    for (const id of ['spNote', 'spOpen', 'spLook', 'spError']) $(id).hidden = true;
    this._renderAsks({ items: [] });
    this.renderer.drawMeetPortrait($('spPortrait'));
    const live = $('srLive');
    if (live && live.__key !== say) {
      live.__key = say;
      live.textContent = `${t('meet_room')}${this._l() === 'zh' ? '：' : ': '}${say}`;
    }
    this._fitSheet();
  }

  /** A button in the meeting room's panel: calls a crew together, or copies what was said the last time. */
  async _meetAct(b) {
    if (b.dataset.meet) {
      if (this.meetRoom.call(b.dataset.meet, Date.now())) this._renderPanel();
      return;
    }
    if (await copyText(document, this.meetRoom.notes(), $('sidepanel'))) statusText(b, this.t('meet_copied'));
  }

  // ── Custom look window ──
  // A character of the owner's own for a buddy, or for everyone in an area, now and later. Three ways: a look from the
  // library, or one that comes with the plugin; a message that has Cindy draw one (looks/looktools.js); by hand, with a
  // template for any image AI and the converter (looks/custom.js). A picture is read and converted in this page and let go;
  // only the frames are kept (looks/customstore.js).

  _looksWhere() {
    return looksBackend(this.mode, typeof location !== 'undefined' ? location.protocol : '');
  }

  /** How looks are read and saved: /kv under the pages' shared lock, or this page's storage. */
  _lookKv() {
    if (this._looksWhere() === 'kv') return { fetchFn: this.kvFetch, locks: this.kvLocks };
    return { fetchFn: localKvFetch(window.localStorage, LOOKS_LOCAL_KEY), locks: null };
  }

  /** The saved looks, from the /kv object given or read anew. When they cannot be read, what is shown stays. */
  async _loadLooks(stored) {
    let state = null;
    try {
      state = looksFromStore(stored || (await readKv(this._lookKv().fetchFn)));
    } catch (_) { /* everyone keeps what they wear (at start-up, the office's own little people) */ }
    await this._useLooks(state ? state.assign : this.lookAssign, state ? state.library : this.lookLibrary);
  }

  /**
   * Takes on who wears which look and the library, and gives the office the pictures: look key → { rev, frames, outlined }.
   * Every look is decoded once per version. Whoever wears one that cannot be read keeps the office's own little person.
   */
  async _useLooks(assign, library) {
    const seq = ++this.looksSeq;
    const decoded = new Map(); // rev → { kind, outlined, frames }, or null when it cannot be read
    const decode = async (ref) => {
      const obj = resolveLook(ref, library);
      if (!obj) return null;
      const rev = lookRev(obj);
      if (!decoded.has(rev)) decoded.set(rev, this.lookCache.has(rev) ? this.lookCache.get(rev) : await decodeLook(obj)); // never throws
      return decoded.get(rev) ? { rev, d: decoded.get(rev) } : null;
    };
    for (const p of PRESETS) await decode(PRESET_REF + p.id);
    for (const id of Object.keys(library)) await decode(LIBRARY_REF + id);
    const shown = new Map();
    for (const [key, ref] of Object.entries(assign)) {
      const x = await decode(ref);
      if (x) shown.set(key, { rev: x.rev, frames: x.d.frames, outlined: Boolean(x.d.outlined) });
    }
    if (seq !== this.looksSeq) return;
    this.lookAssign = assign;
    this.lookLibrary = library;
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
    $('spLook').addEventListener('click', () => this._openLook($('spLook').getBoundingClientRect()));
    const manual = $('lookManual');
    manual.querySelector('summary')?.addEventListener('click', ev => {
      if (!canMove(manual, this.reducedMotion)) return;
      ev.preventDefault();
      const finish = foldPart(manual, !manual.open, false);
      manual.open = !manual.open;
      finish?.();
    });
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
    const lib = $('lookLibList');
    lib.addEventListener('click', (ev) => {
      const del = ev.target.closest('.look-lib-del');
      if (del) return this._lookAskDelete(del.dataset.id);
      const tile = ev.target.closest('.look-lib-tile');
      if (tile) this._lookPick(tile.dataset.ref, ev.detail > 0);
    });
    lib.addEventListener('keydown', (ev) => this._lookLibKey(ev));
    $('lookLibAskNo').addEventListener('click', () => this._lookAskClose());
    $('lookLibAskYes').addEventListener('click', () => this._lookDelete());
    const name = $('lookName');
    name.addEventListener('input', () => {
      if (this.lookUi) this.lookUi.name = name.value;
    });
    name.addEventListener('keydown', (ev) => {
      if (ev.key !== 'Enter' || ev.isComposing) return; // that Enter ends a word being typed in Chinese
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
    // Esc closes the delete question first.
    document.addEventListener('keydown', (ev) => {
      if (!this.lookOpen) return;
      if (ev.key === 'Escape') {
        if (ev.isComposing) return; // drops a word being typed in Chinese
        ev.preventDefault();
        ev.stopPropagation();
        if (this.lookUi && this.lookUi.ask && !this.lookUi.deleting) this._lookAskClose();
        else this._closeLook();
      } else if (ev.key === 'Tab') this._lookTrap(ev);
    }, true);
    this._holdFocus('lookOpen', 'lookLayer', 'lookDialog');
  }

  /** The custom look window for the one selected, or `id`. */
  _openLook(from, id = this.selectedId) {
    const e = id && this.model ? this.model.entities.get(id) : null;
    const team = e ? this.model.teams.find((x) => x.id === (e.lookTeam || e.teamId)) : null;
    const target = lookTarget(e, team, { mode: this.mode, demo: this.prefs.demo });
    if (!target || this.lookOpen) return;
    this._clearFloats();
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
    this._windowIn('lookLayer', 'lookDialog', from);
  }

  /** A picture still being read is dropped. */
  _closeLook() {
    if (!this.lookOpen) return;
    this.lookOpen = false;
    this.lookJob++;
    this.lookUi = null;
    this.lookDragOut = false;
    clearInterval(this.lookWalkTimer);
    clearInterval(this.lookPickTimer);
    for (const k of Object.keys(this.lookCopyTimers || {})) clearTimeout(this.lookCopyTimers[k]);
    clearTimeout(this.libraryNoteTimer);
    this._windowStill('lookLayer', 'lookDialog');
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
    focusBack($('spLook'), this.lookReturn, this.canvas);
    this.lookReturn = null;
  }

  _renderLook() {
    const L = this.lookUi;
    const t = this.t;
    const words = lookWords(L.target, t);
    setText('lookTitle', words.title);
    setText('lookWho', words.who);
    $('lookWho').hidden = !words.who;
    setText('lookIntro', words.intro);
    $('lookClose').setAttribute('aria-label', t('a11y_close'));
    setText('lookLibTitleText', t('custom_put_title'));
    setText('lookLibHint', t('custom_put_hint'));
    setText('lookLibEmpty', t('custom_lib_empty'));
    $('lookLibList').setAttribute('aria-label', t('custom_lib_title'));
    setText('lookCindyTitleText', t('custom_cindy_title'));
    for (const n of [1, 2, 3]) setText('lookCindyStep' + n, t('custom_cindy_step' + n));
    setText('lookAskLabel', t('custom_cindy_label'));
    $('lookAsk').value = cindyMessage(L.target, t);
    setText('lookAskCopy', t('custom_copyMessage'));
    setText('lookCindyAfter', t('custom_cindy_after'));
    setText('lookManualTitle', t('custom_manual_title'));
    setText('lookManualHint', t('custom_manual_hint'));
    setText('lookStep1Text', t('custom_step1'));
    setText('lookStep2Text', t('custom_step2'));
    setText('lookStep3Text', t('custom_step3'));
    setText('lookKindLabel', t('custom_kind'));
    setText('lookKindThreeText', t('custom_kind_three'));
    setText('lookKindFullText', t('custom_kind_full'));
    setText('lookTemplateHint', t('custom_templateHint'));
    setText('lookPromptLabel', t('custom_promptLabel'));
    setText('lookCopy', t('custom_copy'));
    setText('lookAdvice', t('custom_advice'));
    setText('lookDropText', t('custom_drop'));
    setText('lookPick', t('custom_pick'));
    setText('lookNameLabel', t('custom_name_label'));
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
    this._renderLookKind(); // the template, once it is decoded
    this._renderLookResult(); // the name field's "My look N"
    this._renderLookFoot();
  }

  /** The library: a tile per look, how much room they take, the delete question. Made again only when the tiles change. */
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
    setText('lookLibUse', use.text);
    $('lookLibUse').classList.toggle('is-high', use.high);
    $('lookLibEmpty').hidden = tiles.some((x) => !x.preset);
    const list = $('lookLibList');
    const sig = JSON.stringify([th.floor, th.outline, tiles.map((x) => { const o = this._lookOf(x.ref); return [x.ref, x.name, x.kind, x.current, o ? o.rev : '']; })]);
    if (list.__sig !== sig) {
      const rows = rowMotion(list, '.look-lib-item', el => el.querySelector('.look-lib-tile').dataset.ref, this.reducedMotion);
      const active = document.activeElement;
      const had = active && list.contains(active) ? { ref: active.dataset.ref, cls: active.className } : null;
      list.__sig = sig;
      list.textContent = '';
      for (const x of tiles) list.append(this._lookLibItem(x));
      rows?.();
      const back = had && [...list.querySelectorAll('button')].find((b) => b.dataset.ref === had.ref && b.className === had.cls);
      if (back) back.focus({ preventScroll: true });
    }
    for (const b of list.querySelectorAll('.look-lib-tile')) b.setAttribute('aria-pressed', String(b.dataset.ref === L.pick));
    this._renderLookAsk();
  }

  /** One tile: the picture, name and kind, and for the owner's own a delete button. */
  _lookLibItem(x) {
    const t = this.t;
    const li = document.createElement('li');
    li.className = 'look-lib-item';
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'look-lib-tile';
    btn.dataset.ref = x.ref;
    if (x.current) btn.dataset.current = '1';
    const meta = x.preset ? t('custom_lib_builtin') : t('custom_lib_kind_' + x.kind);
    btn.setAttribute('aria-label', [x.name, meta, x.current ? t('custom_lib_current') : ''].filter(Boolean).join(this._l() === 'zh' ? '，' : ', '));
    const c = this._lookTile(x.ref);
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

  /** A look's front picture at 2× on the office floor. */
  _lookTile(ref) {
    const th = this.theme;
    const o = this._lookOf(ref);
    const c = putPixels(document.createElement('canvas'), previewTile(o ? frameFor(o.d.frames, STAND.down) : null, { floor: th.floor, outline: th.outline, outlined: Boolean(o && o.d.outlined) }));
    c.setAttribute('aria-hidden', 'true');
    return c;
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
   * A tile picked, or let go when it was picked already. The newest choice wins: a picture uploaded before is dropped. Picked
   * with the keyboard, the page stays where it is.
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
    if (L.pick) appear($('lookPickPreview'), 'translateY(2px) scale(.97)', MOTION.preview, this.reducedMotion, $('lookPickPreview'), .65);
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
    setText('lookPickState', s);
    const o = picked ? this._lookOf(picked.ref) : null;
    // Checked when it was kept: just how it looks.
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
    const opening = box.hidden && ask;
    if (!box.hidden && !ask) disappear(box, 'none', MOTION.collapse, this.reducedMotion);
    box.hidden = !ask;
    if (!ask) return;
    const t = this.t;
    const refused = ask.what === 'inUse';
    box.classList.toggle('is-refused', refused);
    const s = refused ? inUseText(ask.name, ask.users, this.model, t, this._l()) : t('custom_lib_confirm', { name: ask.name });
    setText('lookLibAskText', s);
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
    if (opening) expandIn(box, { reduced: this.reducedMotion });
  }

  /** Close the question; focus goes back to the delete button it came from (or its tile). */
  _lookAskClose() {
    const L = this.lookUi;
    if (!L || !L.ask || L.deleting) return;
    const ref = LIBRARY_REF + L.ask.id;
    L.ask = null;
    this._renderLookAsk();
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
    const r = await this._changeLooks((kv) => deleteLibraryLook(ask.id, kv)); // refused while anyone wears it
    if (this.lookUi !== L) return;
    L.deleting = false;
    if (r && r.ok) {
      L.ask = null;
      this._lookLibChanged();
      this._libraryNote('lookLibNote', t('custom_lib_deleted', { name: ask.name }));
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

  /** Changes the looks in the store: its answer (null: that failed), what is stored now taken on. */
  async _changeLooks(change) {
    let r = null;
    try {
      r = await change(this._lookKv());
      if (r && r.ok) await this._useLooks(r.assign, r.library);
    } catch (_) { /* what it came to stands in `r` */ }
    return r;
  }

  /** A short line under the library (`id`: in which window), gone after a few seconds. */
  _libraryNote(id, s) {
    clearTimeout(this.libraryNoteTimer);
    statusText($(id), s, this.reducedMotion);
    this.libraryNoteTimer = setTimeout(() => { statusText($(id), '', this.reducedMotion); }, 4000);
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

  /** The template: her pictures on magenta at 8 px per art pixel, as a data: address to drag out; '' until she is decoded. */
  _lookTemplateUrl(kind) {
    const th = this.theme;
    const tpl = this._lookOf(PRESET_REF + TEMPLATE_PRESET);
    if (!tpl) return '';
    const key = `${kind}|${th.outline}|${tpl.rev}`;
    if (this.lookTpl.has(key)) return this.lookTpl.get(key);
    const sheet = templateFromFrames(tpl.d.frames, tpl.d.outlined, kind, th.outline);
    const k = 8;
    const art = putPixels(document.createElement('canvas'), sheet);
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
    $('lookFileName').hidden = !L.fileName;
    setText('lookFileName', L.fileName ? this.t('custom_file', { name: truncateText(L.fileName, 60) }) : '');
    $('lookDrop').setAttribute('aria-busy', String(Boolean(L.busy)));
  }

  /** Step 3 of the way by hand: working, nothing yet, or what the converter found, its preview and the name field. */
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

  /** The name field, for a picture that can be saved. */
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

  /** A little person on the office floor: a walk round first (on the timer named `timer`), then a few poses, or all 28. */
  _renderLookPreview(r, box, timer, small) {
    const th = this.theme;
    const tile = (frame, flip) => previewTile(frame, { floor: th.floor, outline: th.outline, outlined: Boolean(r.outlined), flip });
    const canvasOf = (buf) => {
      const c = putPixels(document.createElement('canvas'), buf);
      c.className = small ? 'look-tile is-small' : 'look-tile';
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
      statusText(el, s, this.reducedMotion);
    }
  }

  /** The footer: Save (Put on, for a look of the library), keep it in the library only, restore, and what came of it. */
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
    setText('lookSaveMsg', L.saveMsg);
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

  /** The picture's pixels, or { error }: PNG, JPEG or WebP, its size read from the header before it is decoded. */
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

  /** Puts on the look picked, or takes the converted picture into the library and puts that on. */
  async _saveLook() {
    const L = this.lookUi;
    if (!L || L.saving || L.busy) return;
    if (L.pick) {
      const ref = L.pick;
      if (ref === this._lookWorn(L.id)) return;
      await this._lookStore(L, 'save', () => saveLook(L.id, { ref }, this._lookKv()));
      return;
    }
    if (L.result && L.result.ok) await this._lookStore(L, 'save', async () => saveLook(L.id, await this._lookMade(L), this._lookKv()));
  }

  /** The converted picture as the store takes it (which tidies the name). No look: more than 255 colours, refused there. */
  async _lookMade(L) {
    const { frames, kind, outlined } = L.result;
    const name = L.name.trim() || nextLookName(this.lookLibrary, this.t);
    return { look: await encodeLook(frames, kind, { outlined: Boolean(outlined) }), name };
  }

  /** The converted picture goes into the library, and nobody puts it on: the window stays, with it picked. */
  async _keepLook() {
    const L = this.lookUi;
    if (!L || L.saving || L.busy || L.pick || !L.result || !L.result.ok) return;
    await this._lookStore(L, 'keep', async () => keepLook(await this._lookMade(L), this._lookKv()), (r) => {
      if (this.lookUi !== L) return;
      const entry = this.lookLibrary[r.ref.slice(LIBRARY_REF.length)];
      L.saving = false;
      this.lookJob++; // nothing still being read takes its place
      L.saveOk = true;
      L.saveMsg = this.t('custom_kept', { name: (entry && entry.n) || L.name.trim() });
      L.result = null;
      L.fileName = '';
      L.name = '';
      L.pick = r.ref;
      $('lookManual').open = false;
      this._renderLookLib();
      this._renderLookPick();
      this._renderLookFile();
      this._renderLookResult();
      this._renderLookFoot();
      this._say(L.saveMsg);
      this._lookReveal($('lookLibList'), 'nearest');
    });
  }

  async _restoreLook() {
    const L = this.lookUi;
    if (!L || L.saving || !this._lookWorn(L.id)) return;
    await this._lookStore(L, 'restore', () => saveLook(L.id, null, this._lookKv()));
  }

  /** Keep, save or restore: the looks go to the office, then `done`, or the window closes. Refused, it says why. */
  async _lookStore(L, what, run, done) {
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
        await this._useLooks(r.assign, r.library);
        if (done) return done(r);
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

  /** Copies a field's text (`key` names its note); when that cannot be done it is selected, and the note says which keys copy. */
  async _copyField(fieldId, key) {
    const L = this.lookUi;
    if (!L) return;
    const text = $(fieldId).value;
    const ok = await copyText(document, text, $('lookDialog'));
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

  /** Tab and Shift+Tab go round inside a dialog. */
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

  /** While a window is open (`open`: its flag here), the focus cannot leave its layer. */
  _holdFocus(open, layerId, dialogId) {
    document.addEventListener('focusin', (ev) => {
      if (this[open] && !$(layerId).contains(ev.target)) this._lookFocusables($(dialogId))[0]?.focus();
    });
  }

  _lookFocusables(dialog) {
    return [...dialog.querySelectorAll('button, input, select, textarea, summary, [tabindex]')].filter((el) => !el.disabled && el.tabIndex >= 0 && !el.closest('[hidden], [inert]') && el.getClientRects().length > 0);
  }

  // ── The look library (More) ──
  // Every look and who wears it. The owner's own are renamed and deleted here; putting one on is done from someone's card.

  _bindGallery() {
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
      else if (b.dataset.role === 'askNo') this._galleryAskClose();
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
    // Leaving the name field keeps what was typed; Esc puts the old name back.
    list.addEventListener('focusout', (ev) => {
      if (ev.target.dataset.role === 'name' && this.galleryOpen) this._galleryRenameDone(false);
    });
    // Esc: the name being typed or the question first, then the library.
    document.addEventListener('keydown', (ev) => {
      if (!this.galleryOpen) return;
      if (ev.key === 'Escape') {
        if (ev.isComposing) return;
        ev.preventDefault();
        ev.stopPropagation();
        const G = this.galleryUi;
        if (G && G.rename && !G.rename.saving) this._galleryRenameCancel();
        else if (G && G.ask && !G.deleting) this._galleryAskClose();
        else this._closeGallery();
      } else if (ev.key === 'Tab') this._lookTrap(ev, $('galleryDialog'));
    }, true);
    this._holdFocus('galleryOpen', 'galleryLayer', 'galleryDialog');
  }

  _openGallery(from = null) {
    if (this.galleryOpen || this.lookOpen) return;
    this._clearFloats();
    this.galleryReturn = document.activeElement;
    this.galleryOpen = true;
    this.galleryUi = { tiles: [], ask: null, deleting: false, rename: null };
    this._renderGallery();
    $('galleryLayer').hidden = false;
    $('app').inert = true;
    $('galleryBody').scrollTop = 0;
    $('galleryClose').focus();
    this._windowIn('galleryLayer', 'galleryDialog', from);
  }

  _closeGallery() {
    if (!this.galleryOpen) return;
    this.galleryOpen = false;
    this.galleryUi = null;
    clearTimeout(this.libraryNoteTimer);
    this._windowStill('galleryLayer', 'galleryDialog');
    $('galleryLayer').hidden = true;
    $('app').inert = false;
    const list = $('galleryList');
    list.textContent = '';
    list.__sig = '';
    $('galleryNote').textContent = '';
    focusBack($('moreToggle'), this.galleryReturn, this.canvas);
    this.galleryReturn = null;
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
    setText('galleryTitle', t('custom_lib_title'));
    const use = libraryUseText(state, t, LOOKS_BUDGET);
    setText('galleryUse', use.text);
    $('galleryUse').classList.toggle('is-high', use.high);
    setText('galleryHint', t('custom_gallery_hint'));
    $('galleryClose').setAttribute('aria-label', t('a11y_close'));
    const list = $('galleryList');
    list.setAttribute('aria-label', t('custom_lib_title'));
    const who = tiles.map((x) => ownerNames(x.users, this.model, t, this._l()));
    const sig = JSON.stringify([th.floor, th.outline, this.lang, tiles.map((x, i) => { const o = this._lookOf(x.ref); return [x.ref, x.name, x.kind, who[i], o ? o.rev : '']; }), G.ask, G.deleting, G.rename && [G.rename.id, G.rename.saving, G.rename.error], this._lookWorn(ME_LOOK), G.meSaving]);
    if (list.__sig === sig) return;
    const rows = rowMotion(list, '.gallery-item', el => el.dataset.ref, this.reducedMotion);
    const previous = new Map([...list.children].map(el => [el.dataset.ref, {
      asked: Boolean(el.querySelector('.look-lib-ask')), users: el.querySelector('.gallery-users')?.textContent,
      height: el.querySelector('.look-lib-ask')?.offsetHeight || el.querySelector('.gallery-actions')?.offsetHeight,
    }]));
    const active = document.activeElement;
    const had = active && list.contains(active) ? { ref: active.dataset.ref, role: active.dataset.role } : null;
    list.__sig = sig;
    list.textContent = '';
    tiles.forEach((x, i) => list.append(this._galleryItem(x, who[i], i)));
    for (const el of list.children) {
      const prev = previous.get(el.dataset.ref);
      if (!prev || this.reducedMotion) continue;
      const ask = el.querySelector('.look-lib-ask');
      if (prev.asked !== Boolean(ask)) {
        const part = ask || el.querySelector('.gallery-actions');
        if (part) playMotion(part, [{ height: prev.height + 'px', opacity: 0 }, { height: part.offsetHeight + 'px', opacity: 1 }], ask ? MOTION.expand : MOTION.collapse);
      }
      const users = el.querySelector('.gallery-users');
      if (users && users.textContent !== prev.users) {
        appear(users, 'none', MOTION.tip, false);
        appear(el.querySelector('canvas'), 'translateY(2px) scale(.97)', MOTION.preview, false, el, .65);
      }
    }
    rows?.();
    const back = had && [...list.querySelectorAll('[data-role]')].find((el) => el.dataset.ref === had.ref && el.dataset.role === had.role);
    if (back) back.focus({ preventScroll: true });
  }

  _galleryItem(x, who, i) {
    const G = this.galleryUi;
    const t = this.t;
    const make = (tag, cls, s) => {
      const el = document.createElement(tag);
      if (cls) el.className = cls;
      if (s !== undefined) el.textContent = s;
      return el;
    };
    const li = make('li', 'gallery-item');
    li.dataset.ref = x.ref;
    const c = this._lookTile(x.ref);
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

  _galleryAskClose() {
    const G = this.galleryUi;
    if (!G || !G.ask || G.deleting) return;
    const ref = LIBRARY_REF + G.ask.id;
    G.ask = null;
    this._renderGallery();
    this._galleryFocus(ref, ['delete', 'rename']);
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
    const r = await this._changeLooks((kv) => deleteLibraryLook(ask.id, kv)); // refused while anyone wears it
    if (this.galleryUi !== G) return;
    G.deleting = false;
    if (r && r.ok) {
      G.ask = null;
      this._renderGallery();
      this._libraryNote('galleryNote', t('custom_lib_deleted', { name }));
      if (!next || !this._galleryFocus(next, ['rename', 'delete'])) $('galleryClose').focus();
      return;
    }
    if (r && r.code === 'inUse') {
      G.ask = { what: 'inUse', id: ask.id, users: Array.isArray(r.targets) ? r.targets : [] };
      this._loadLooks(null);
    } else ask.error = t('custom_lib_deleteFailed');
    this._renderGallery();
    this._galleryFocus(LIBRARY_REF + ask.id, ['askNo']);
  }

  /** The name becomes a field: Enter or leaving it keeps what was typed, Esc puts it back. */
  _galleryRename(x) {
    const G = this.galleryUi;
    if (!G || x.preset || G.deleting || (G.rename && G.rename.saving)) return;
    G.ask = null;
    G.rename = { id: x.id, ref: x.ref, value: x.named ? x.name : '', before: x.named ? x.name : '', saving: false, error: '' };
    this._renderGallery();
    if (this._galleryFocus(x.ref, ['name'])) document.activeElement.select();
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
    const r = await this._changeLooks((kv) => renameLibraryLook(rn.id, name, kv));
    if (this.galleryUi !== G) return;
    if (r && r.ok) {
      G.rename = null;
      this._renderGallery();
      const x = G.tiles.find((y) => y.ref === rn.ref);
      this._libraryNote('galleryNote', t('custom_lib_renamed', { name: x ? x.name : name }));
      if (byKey) this._galleryFocus(rn.ref, ['rename']);
      return;
    }
    rn.saving = false;
    rn.error = r && r.code === 'budget' ? budgetText(r, t, LOOKS_BUDGET) : t('custom_lib_renameFailed');
    this._renderGallery();
    this._galleryFocus(rn.ref, ['name']);
  }

  /** The owner in their own office wears this look, or the plain little person again: kept like everyone's, under ME_LOOK. */
  async _gallerySetMe(x, on) {
    const G = this.galleryUi;
    if (!G || G.meSaving) return;
    const t = this.t;
    G.meSaving = true;
    this._renderGallery();
    const r = await this._changeLooks((kv) => saveLook(ME_LOOK, on ? { ref: x.ref } : null, kv));
    if (this.galleryUi !== G) return;
    G.meSaving = false;
    this._renderGallery();
    if (r && r.ok) this._libraryNote('galleryNote', on ? t('custom_lib_meSet', { name: x.name }) : t('custom_lib_meUnset'));
    else this._libraryNote('galleryNote', r && r.code === 'budget' ? budgetText(r, t, LOOKS_BUDGET) : t('custom_lib_meFailed'));
    this._galleryFocus(x.ref, ['unsetMe', 'setMe']);
  }

  // ── Requirements (requirements/requirements.js) ──
  // The owner groups the tasks and conversations that work on one thing. One is put into a requirement from its details
  // panel; the workbench (workbench/reqs.js) lists and edits them.

  /** One change (requirements/requirements.js applyReqOp), applied at once and merged into what is stored. Whether it changed anything. */
  _reqOp(op, applied) {
    const cur = this.reqs;
    const next = applyReqOp(cur, op);
    if (next === cur) return false;
    this.reqs = next;
    const live = !this.prefs.demo;
    if (live) {
      this.reqSeq++;
      if (this.kvFetch) this.reqUnsaved.push(op);
    }
    applied?.();
    this._reqsChanged(op.kind);
    if (live) this._saveReqs();
    return true;
  }

  /**
   * Applies the changes not written yet to what is stored, under the shared lock, one write at a time. What is stored then is
   * taken on when nothing changed here meanwhile. Refused, or /kv out of reach, they stay here and go with the next one.
   */
  _saveReqs() {
    if (!this.kvFetch || !this.reqUnsaved.length) return;
    if (this.reqWrite) {
      this.reqAgain = true;
      return;
    }
    const ops = this.reqUnsaved.slice();
    let mine = this.liveReqs;
    let full = false;
    this.reqSeq++;
    this.reqWrite = updateKv((stored) => {
      full = false;
      const was = validateRequirements(stored.requirements);
      const merged = ops.reduce((list, op) => applyReqOp(list, op), was);
      // Also when this runs a second time (host/apphost.js toolLocks): what was taken on then is no change made here.
      if (this.liveReqs === mine) {
        this._takeReqs(merged);
        mine = this.liveReqs;
      }
      if (sameReqs(merged, was)) return null; // what is stored already (made and taken out again, say)
      // Never a write that leaves the whole object more than the title-bar view can write back: every page's next save
      // would fail then. One that makes it no bigger always goes.
      const next = { ...stored, requirements: merged };
      if (jsonBytes(next) > KV_BODY_MAX && jsonBytes(next) > jsonBytes(stored)) {
        full = true;
        return null;
      }
      return { requirements: merged };
    }, { fetchFn: this.kvFetch, locks: this.kvLocks }).then((written) => {
      if (full) return this._reqsFull(); // kept in the page; tried again with the next change
      this.reqUnsaved = this.reqUnsaved.filter((op) => !ops.includes(op));
      if (written) this._tellSaved();
    }, () => { /* kept in the page; saved with the next change */ }).finally(() => {
      this.reqWrite = null;
      this.reqSeq++;
      if (this.reqAgain) {
        this.reqAgain = false;
        this._saveReqs();
      }
    });
  }

  /** Settles once nothing is being written. */
  async _reqsSaved() {
    while (this.reqWrite) await this.reqWrite;
  }

  /**
   * Has the logic page and the plugin's other pages read again what is stored. The title-bar view has no such word to give,
   * nor to hear: it reads again when it is shown or focused.
   */
  _tellSaved() {
    return this.mode === 'plugin' && this.bridge ? this.bridge.request('prefs', {}, 5000) : null;
  }

  /** The plugin's storage has no room for a change. */
  _reqsFull() {
    this._tell(this.t('reqs_tooBig'));
  }

  /** A short word in the requirements' page while it is on show, else over the office. */
  _tell(text) {
    if (!this.bench.say(text)) this._flashNotice(text);
  }

  /**
   * Reads the requirements again, this page's unwritten changes on top. Never while a write is under way, and what was read is
   * dropped when something changed here meanwhile.
   */
  async _readReqs(force = false) {
    if (!this.kvFetch || this.prefs.demo) return;
    if (!force && realNow() - this.reqReadAt < REQ_READ_GAP_MS) return;
    if (this.reqReading) {
      this.reqReadAgain = true;
      return;
    }
    if (this.reqWrite) return;
    this.reqReading = true;
    this.reqReadAt = realNow();
    const seq = this.reqSeq;
    const notes = this.notes.seq;
    let stored = null;
    try {
      stored = await readKv(this.kvFetch);
    } catch (_) { stored = null; }
    this.reqReading = false;
    if (stored) {
      this.notes.take(stored.notes, notes); // the notes of the whiteboard are read along
      if (stored.version === THIS_VERSION && !stored.news) this._newsRead(false);
    }
    if (stored && seq === this.reqSeq && !this.reqWrite && !this.prefs.demo) {
      this._takeReqs(this.reqUnsaved.reduce((list, op) => applyReqOp(list, op), validateRequirements(stored.requirements)));
    }
    if (this.reqReadAgain) {
      this.reqReadAgain = false;
      await this._readReqs(true);
    }
  }

  /** The owner's requirements as stored; shown unless the demo is on. */
  _takeReqs(list) {
    if (sameReqs(list, this.liveReqs)) return;
    this.liveReqs = list;
    if (!this.prefs.demo) this._reqsChanged();
  }

  /** The requirements changed (here, or as read from what is stored): whatever shows them follows at once. */
  _reqsChanged(kind = 'sync') {
    this.reqView = this._viewReqs();
    if (this.only) {
      this._syncOnly();
      this._renderChrome();
    }
    this._renderPanel();
    this.bench.sync(kind);
    if (this.menuOpen) this._renderMenu();
    if (this.hoverId && !$('hovercard').hidden) {
      const id = this.hoverId;
      this.hoverId = null;
      this._setHover(id, this.hoverDesk);
    }
    this._paint();
    this._turnReqs();
  }

  /**
   * Keeps what the office shows and /kv does not say yet (requirementView `turn`): work that is over waits for the owner from now on, and what goes
   * on again no longer does. Only with everything known that it hangs on: who is in the office, and who is at one that was handed out.
   */
  _turnReqs() {
    const { review = [], resume = [] } = this.reqView?.turn || {};
    if (this.reqTurning || !(review.length || resume.length) || !this._reqsKnown()) return;
    this.reqTurning = true;
    const own = review.filter((id) => !pieceOf(id));
    if (own.length) this._reqOp({ kind: 'review', ids: own, now: Date.now() });
    if (own.length < review.length) this._reqOp({ kind: 'review', ids: review.filter(pieceOf), now: this._pieceNow(review) });
    if (resume.length) this._reqOp({ kind: 'resume', ids: resume });
    this.reqTurning = false;
  }

  /** Now, for something to say of these pieces of the group chats: not before the last thing in any of them, which may bear the time of another computer. */
  _pieceNow(ids) {
    const at = [...(this.reqView?.pieces.values() || [])].flat().filter((p) => ids.includes(p.id)).map((p) => p.at);
    return Math.max(Date.now(), ...at);
  }

  _reqsKnown() {
    if (this.prefs.demo || !this.liveSnapshot) return true;
    const { reqs, ...parts } = this.liveSnapshot;
    if (reqs && this.liveReqs.length && this.liveInfo.rev === null) return false;
    return ['companions', 'projects', 'sessions'].every((k) => parts[k]?.state !== 'loading');
  }

  /**
   * Asks the logic page for what only it has of the requirements: once for each revision that a snapshot tells of, and only while there is a use for
   * it, a requirement of the owner's or their window. `force`: it was changed from here just now. Settles once it is here.
   */
  async _readReqInfo(force = false) {
    const told = this.liveSnapshot?.reqs?.info;
    const due = told !== undefined && told !== this.infoFor && told !== this.liveInfo.rev && (this.liveReqs.length > 0 || Boolean(this.bench.size)) && realNow() - this.infoFailed > REQ_INFO_GAP_MS;
    if (this.prefs.demo || !this.bridge || !(force || due)) return;
    this.infoStale = true;
    this.infoReading ||= this._takeReqInfo();
    await this.infoReading;
  }

  /** Reads until nothing is new since. Its end is seen at once (`infoReading`), or what is asked for just then would be nobody's. */
  async _takeReqInfo() {
    try {
      while (this.infoStale) {
        this.infoStale = false;
        const told = this.liveSnapshot?.reqs?.info;
        const r = await this.bridge.request('req-info', {});
        this.infoFailed = r && r.ok ? 0 : realNow();
        if (this.infoFailed) continue;
        const items = new Map(Object.entries(isObj(r.items) ? r.items : {}).filter(([, x]) => isObj(x) && Array.isArray(x.sends)));
        const pieces = new Map(Object.entries(isObj(r.pieces) ? r.pieces : {}).filter(([id, x]) => pieceOf(id) && isObj(x) && x.title && x.group));
        this.liveInfo = { rev: r.rev ?? told, items, sends: new Map([...items].map(([id, x]) => [id, x.sends])), start: isObj(r.start) ? r.start : null, pieces };
        this.infoFor = told;
        if (!this.prefs.demo) this._reqsChanged();
      }
    } finally {
      this.infoReading = null;
    }
  }

  /** Something the logic page does with the requirements: its answer, with what is new of them read already. */
  async _askReqs(type, payload, ms) {
    const r = this.bridge ? await this.bridge.request(type, payload, ms) : null;
    await this._readReqInfo(true);
    return r || { ok: false, error: 'HOST_NOT_READY' };
  }

  /** What is to be done, as typed: { ok, error }. */
  async _reqText(id, text) {
    if (!this.prefs.demo) return this._askReqs('req-text', { id, text: cleanReqText(text) });
    this.reqInfo.write(id, cleanReqText(text));
    this._reqsChanged();
    return { ok: true };
  }

  /** Hands one out, or has it go on: { id, name, say, to, again, known, issue } to { ok, error }. */
  async _reqSend(what) {
    if (this.prefs.demo) {
      if (!this._reqOp(this.reqInfo.send(what, Date.now()))) this._reqsChanged();
      return { ok: true };
    }
    // The logic page finds it in what is stored, and counts from there.
    await this._reqsSaved();
    if (this.reqUnsaved.some((op) => op.id === what.id)) return { ok: false, error: 'STORE_FAILED' };
    const r = await this._askReqs('req-send', what, ANSWER_TIMEOUT_MS);
    await this._readReqs(true);
    return r;
  }

  /** What a new conversation starts with: { set: 'model' } has Cindy ask, { set: 'permission', permission } does not. */
  async _reqStart(what) {
    if (this.prefs.demo) {
      return { ok: true, start: this.reqInfo.choose(what) };
    }
    const r = await this._askReqs('req-start', what, ANSWER_TIMEOUT_MS);
    if (r.ok && isObj(r.start)) this.liveInfo.start = r.start;
    return r;
  }

  /** The requirement in progress a task, conversation or buddy's chat (its entity id) is in, or null. */
  _reqOf(id) {
    const key = reqMemberKey(id);
    return openReqs(this.reqs).find((q) => q.members.includes(key)) || null;
  }

  /** The title of a task, conversation or buddy's chat in the office, by its id ('' when it is not there). */
  _reqTitle(id) {
    const e = this.model && this.model.entities.get(id);
    if (e) return e.title || '';
    for (const b of this.model ? this.model.entities.values() : []) {
      const c = b.kind === 'companion' && Array.isArray(b.sideChats) ? b.sideChats.find((x) => x.id === id) : null;
      if (c) return c.title || '';
    }
    return '';
  }

  _newReqId() {
    let id = newReqId(realNow());
    while (this.reqs.some((q) => q.id === id)) id = newReqId(realNow());
    return id;
  }

  /** In the details panel: the requirement something is in, or the group it goes with (not when `bare`), and the button to its menu. */
  _reqControl(id, title, bare = false) {
    const t = this.t;
    const esc = (v) => this._esc(v);
    const q = this._reqOf(id);
    const name = truncateText(title, 40);
    // aria-expanded is set on the button itself while its menu is open (_syncReqMenu): opening or closing it makes nothing again.
    const attrs = `type="button" data-req-for="${esc(id)}" aria-haspopup="menu" aria-expanded="false"`;
    if (!q) {
      const add = `<button ${attrs} class="secondary is-small sp-req-add" aria-label="${esc(t('reqs_assignLabel', { title: name }))}">${esc(t('reqs_assign'))}</button>`;
      const gs = this.reqView && this.reqView.laneGroups.get(id);
      if (bare || !gs || !gs.length) return add;
      const [first] = gs;
      const said = gs.length > 1 ? t('reqs_grpLaneMore', { name: first.name, n: gs.length }) : t('reqs_grpHc', { name: first.name });
      return `<span class="sp-req is-group" style="${reqStyle(first.color)}">${reqSwatch(first)}<span class="sp-req-name">${esc(said)}</span>${add}</span>`;
    }
    return `<span class="sp-req" style="${reqStyle(q.color)}"><span class="req-swatch" aria-hidden="true"></span><span class="sp-req-name">${esc(q.name)}</span>${reqSource(q)}` +
      `<button ${attrs} class="req-text-btn" aria-label="${esc(t('reqs_changeLabel', { title: name, name: q.name }))}">${esc(t('reqs_change'))}</button></span>`;
  }

  // The menu under that button, with the usual keys: each requirement, a new one (the menu turns into a name field), none.

  _bindReqs() {
    const fields = $('spFields');
    fields.addEventListener('click', (ev) => {
      const b = ev.target.closest('[data-req-for]');
      if (b) this._openReqMenu(b.dataset.reqFor);
    });
    fields.addEventListener('keydown', (ev) => {
      const b = ev.target.closest('[data-req-for]');
      if (!b || (ev.key !== 'ArrowDown' && ev.key !== 'ArrowUp')) return;
      ev.preventDefault();
      if (!this.reqMenu || this.reqMenu.id !== b.dataset.reqFor) this._openReqMenu(b.dataset.reqFor, ev.key === 'ArrowUp' ? 'last' : 'set');
    });
    const menu = $('reqMenu');
    menu.addEventListener('click', (ev) => {
      if (ev.target.closest('.menu-back')) return this._turnReqMenu(null);
      if (ev.target.closest('[data-req-form="create"]')) return this._reqMenuCreate();
      const b = ev.target.closest('[data-req-pick], [data-req-act]');
      if (b) this._reqMenuPick(b);
    });
    menu.addEventListener('input', (ev) => {
      if (this.reqMenu && this.reqMenu.form && ev.target.dataset.reqForm === 'name') this.reqMenu.form.value = ev.target.value;
    });
    menu.addEventListener('keydown', (ev) => this._reqMenuKey(ev));
    document.addEventListener('pointerdown', (ev) => {
      if (!this.reqMenu || menu.contains(ev.target)) return;
      const anchor = this._reqAnchor();
      if (anchor && anchor.contains(ev.target)) return; // its button opens and closes it
      this._closeReqMenu(false);
    }, true);
    document.addEventListener('keydown', (ev) => {
      if (!this.reqMenu || ev.key !== 'Escape' || ev.isComposing) return;
      ev.preventDefault();
      ev.stopPropagation();
      if (this.reqMenu.form) this._turnReqMenu(null);
      else this._closeReqMenu(true);
    }, true);
    // A name being typed stays.
    window.addEventListener('blur', () => {
      if (this.reqMenu && !this.reqMenu.form) this._closeReqMenu(false);
    });
    window.addEventListener('resize', () => {
      if (this.reqMenu) this._placeReqMenu();
    });
    $('sidepanel').addEventListener('scroll', () => {
      if (this.reqMenu) this._placeReqMenu();
    }, { passive: true });
    // Another page may have changed them meanwhile.
    window.addEventListener('focus', () => this._readReqs());
    this.bench.bind();
  }

  /** The panel's button the menu is for (made again with the panel), or null. */
  _reqAnchor() {
    const id = this.reqMenu && this.reqMenu.id;
    return id ? [...$('spFields').querySelectorAll('[data-req-for]')].find((b) => b.dataset.reqFor === id) || null : null;
  }

  /** The menu for a task, conversation or chat; its button again closes it. `where`: the focus on the one set, or the 'last'. */
  _openReqMenu(id, where = 'set') {
    if (this.reqMenu) {
      const same = this.reqMenu.id === id;
      this._closeReqMenu(same);
      if (same) return;
    }
    this._closeMenu(false);
    this._hideTip();
    this.reqMenu = { id, form: null };
    const menu = $('reqMenu');
    this._renderReqMenu();
    menu.hidden = false;
    this._syncReqMenu();
    if (!this.reqMenu) return; // its button is not there after all
    popIn(menu, { dy: this.reqMenuUp ? 4 : -4, origin: this.reqMenuUp ? 'left bottom' : 'left top', reduced: this.reducedMotion });
    const items = this._reqMenuItems();
    const set = items.find((b) => b.getAttribute('aria-checked') === 'true');
    const first = where === 'last' ? items[items.length - 1] : set || items[0];
    if (first) first.focus();
  }

  _closeReqMenu(refocus) {
    if (!this.reqMenu) return;
    const anchor = this._reqAnchor();
    this.reqMenu = null;
    const menu = $('reqMenu');
    popOut(menu, this.reducedMotion, 0, this.reqMenuUp ? 4 : -4);
    menu.hidden = true;
    menu.style.minWidth = '';
    setHtml(menu.querySelector('.menu-page'), '');
    if (anchor) anchor.setAttribute('aria-expanded', 'false');
    if (refocus && anchor && !$('sidepanel').hidden) anchor.focus();
  }

  /** After the panel is made again: the menu goes with its button (gone, or the panel hidden), else follows it. */
  _syncReqMenu() {
    if (!this.reqMenu) return;
    const anchor = this._reqAnchor();
    if (!anchor || $('sidepanel').hidden) return this._closeReqMenu(false);
    if (anchor.getAttribute('aria-expanded') !== 'true') anchor.setAttribute('aria-expanded', 'true');
    this._renderReqMenu();
    this._placeReqMenu();
  }

  /** Its items, or the new requirement's name field; made again only when they change. */
  _renderReqMenu() {
    const M = this.reqMenu;
    if (!M) return;
    const t = this.t;
    const esc = (v) => this._esc(v);
    const menu = $('reqMenu');
    const page = menu.querySelector('.menu-page');
    menu.setAttribute('role', M.form ? 'dialog' : 'menu');
    menu.setAttribute('aria-label', M.form ? t('reqs_newForm') : t('reqs_menuLabel', { title: truncateText(this._reqTitle(M.id) || t('untitled'), 40) }));
    if (M.form) {
      if (setHtml(page, menuBack(t('reqs_newForm'), t) + reqFormHtml(t))) page.querySelector('input').value = M.form.value;
      return;
    }
    const cur = this._reqOf(M.id);
    const open = openReqs(this.reqs); // a finished one takes nothing in
    const full = open.length >= REQ_MAX;
    const rows = open.map((q) => {
      const on = Boolean(cur && cur.id === q.id);
      return `<button type="button" class="menu-item" role="menuitemradio" aria-checked="${on}" tabindex="-1" data-req-pick="${esc(q.id)}" style="${reqStyle(q.color)}">` +
        `<span class="req-swatch" aria-hidden="true"></span><span class="menu-label">${esc(q.name)}</span>${reqSource(q)}${on ? `<span class="menu-state" aria-hidden="true">${esc(t('menu_current'))}</span>` : ''}</button>`;
    });
    if (rows.length) rows.push('<div class="menu-sep" role="separator"></div>');
    rows.push(`<button type="button" class="menu-item" role="menuitem" tabindex="-1" data-req-act="new"${full ? ' disabled' : ' aria-haspopup="menu"'}><span class="menu-label">${esc(t('reqs_newMenu').replace(/…$/, full ? '…' : ''))}</span>${full ? `<span class="menu-state">${esc(t('reqs_full'))}</span>` : MENU_MORE}</button>`);
    if (cur) rows.push(`<button type="button" class="menu-item" role="menuitem" tabindex="-1" data-req-act="none"><span class="menu-label">${esc(t('reqs_none'))}</span></button>`);
    const a = document.activeElement;
    const had = a && page.contains(a) ? a.dataset.reqPick || a.dataset.reqAct : null;
    if (setHtml(page, rows.join('')) && had) this._reqMenuItems().find((b) => (b.dataset.reqPick || b.dataset.reqAct) === had)?.focus();
  }

  _reqMenuItems() {
    return [...$('reqMenu').querySelector('.menu-page').querySelectorAll('.menu-item')].filter((b) => !b.disabled);
  }

  /** Under its button, its left edge on the button's, kept inside the window; above it when there is more room there. */
  _placeReqMenu() {
    const menu = $('reqMenu');
    const b = this._reqAnchor();
    if (!b) return this._closeReqMenu(false);
    if (menu.hidden) return;
    const a = b.getBoundingClientRect();
    const vw = document.documentElement.clientWidth || window.innerWidth;
    const vh = window.innerHeight || 600;
    // Measured at the window's left edge, where nothing squeezes it (its words turned into a field are wider).
    menu.style.left = '0px';
    const below = vh - a.bottom - 14;
    const above = a.top - 14;
    const up = below < Math.min(menu.scrollHeight || 0, 200) && above > below;
    this.reqMenuUp = up;
    const room = Math.max(120, Math.round(up ? above : below));
    menu.style.maxHeight = room + 'px';
    const x = Math.max(8, Math.min(vw - 8 - menu.offsetWidth, a.left));
    menu.style.left = Math.round(x) + 'px';
    menu.style.top = Math.round(up ? a.top - 6 - Math.min(menu.offsetHeight, room) : a.bottom + 6) + 'px';
  }

  _reqMenuKey(ev) {
    const M = this.reqMenu;
    if (!M) return;
    if (M.form) {
      if (ev.key === 'Enter' && !ev.isComposing && ev.target.dataset.reqForm === 'name') {
        ev.preventDefault();
        this._reqMenuCreate();
      } else if (ev.key === 'Tab') {
        // Past the way back, the field and its button: closed, and on from the button that opened it.
        const els = [...$('reqMenu').querySelector('.menu-page').querySelectorAll('input, button')];
        if (ev.target === (ev.shiftKey ? els[0] : els[els.length - 1])) this._closeReqMenu(true);
      }
      return;
    }
    const items = this._reqMenuItems();
    if (!items.length) return;
    if (ev.key === 'Tab') this._closeReqMenu(true); // Tab goes on from its button
    else if (ev.key === 'ArrowRight' && document.activeElement?.dataset.reqAct === 'new') this._turnReqMenu({ value: '' });
    else moveInMenu(items, ev);
  }

  /** On to the name of a new one (`form`: what is typed), or back (null). */
  _turnReqMenu(form) {
    const M = this.reqMenu;
    if (!M || Boolean(M.form) === Boolean(form)) return;
    const menu = $('reqMenu');
    const finish = turnPage(menu, !form, this.reducedMotion);
    menu.style.minWidth = form ? menu.offsetWidth + 'px' : '';
    M.form = form;
    this._renderReqMenu();
    this._placeReqMenu();
    if (!this.reqMenu) return;
    const page = menu.querySelector('.menu-page');
    page.querySelector(form ? 'input' : '[data-req-act="new"]')?.focus({ preventScroll: true });
    finish?.();
  }

  /** Into that requirement, into none, or on to the name of a new one. */
  _reqMenuPick(b) {
    const M = this.reqMenu;
    if (!M || b.disabled) return;
    if (b.dataset.reqAct === 'new') return this._turnReqMenu({ value: '' });
    this._reqPut(M.id, b.dataset.reqAct === 'none' ? null : b.dataset.reqPick);
    this._closeReqMenu(true);
  }

  /** The new requirement, named in the menu, made with this one in it. */
  _reqMenuCreate() {
    const M = this.reqMenu;
    if (!M || !M.form) return;
    const field = $('reqMenu').querySelector('.menu-page input');
    if (this._reqMake(M.id, field)) this._closeReqMenu(true);
    else field.focus();
  }

  /** Puts someone into a requirement, or (null) into none, and says so. */
  _reqPut(entityId, id) {
    const title = truncateText(this._reqTitle(entityId) || this.t('untitled'), 40);
    if (!this._reqOp({ kind: 'assign', entityId, id })) return;
    const q = id ? openReqs(this.reqs).find((x) => x.id === id) : null;
    this._say(q ? this.t('reqs_saidIn', { title, name: q.name }) : this.t('reqs_saidOut', { title }));
  }

  /** A new requirement with that one in it, called what is in `field`; false when nothing is. */
  _reqMake(entityId, field) {
    const name = cleanReqName(field.value);
    if (!name) return false;
    const title = truncateText(this._reqTitle(entityId) || this.t('untitled'), 40);
    if (this._reqOp({ kind: 'add', id: this._newReqId(), name, members: [entityId], now: Date.now() })) this._say(this.t('reqs_saidIn', { title, name }));
    return true;
  }

  // ── The workbench (workbench/frame.js) ──

  /** What it needs of the office, as things are when it asks. */
  _benchHost() {
    const app = this;
    return {
      get t() { return app.t; },
      get lang() { return app._l(); },
      get reduced() { return app.reducedMotion; },
      get model() { return app.model; },
      get view() { return app.reqView; },
      get groups() { return app.groups; },
      get reqs() { return app.reqs; },
      get info() { return app.reqInfo; },
      pieceNow: (ids) => app._pieceNow(ids),
      /** Whether this Cindy sends anything for a plugin: not when the logic page has nothing that a new conversation could start with. */
      get canSend() { return app.reqInfo.rev === null || Boolean(app.reqInfo.start); },
      /** The parts of the requirements' page that are folded, and whether the requirements are at the office's edge. */
      get fold() { return app.prefs.reqFold; },
      get reqHandle() { return app.prefs.reqHandle; },
      /** Where the handle was dragged to (workbench/handle.js handlePlace). */
      get handleAt() { return app.prefs.reqHandleAt; },
      putHandle(at) {
        app.prefs.reqHandleAt = at;
        app._savePrefs('reqHandleAt');
      },
      setFold(list) {
        app.prefs.reqFold = REQ_PARTS.filter((k) => list.includes(k));
        app._savePrefs('reqFold');
      },
      /** The projects a new conversation can be opened in: [{ path, name }]. */
      get projects() { return (app.snapshot?.projects?.items || []).filter((p) => p && p.path).map(({ path, name }) => ({ path, name: name || path.split('/').pop() })); },
      get demo() { return app.prefs.demo; },
      get arranging() { return app.arrange.on; },
      // The board belongs to the plugin: neither the demo nor the preview without Cindy has one.
      get bridge() { return app.prefs.demo || app.mode === 'standalone' ? null : app.bridge; },
      get multica() { return app.liveSnapshot?.multica; },
      get sidebar() { return app.mode === 'app'; },
      // Another window is over the office, and over the workbench beside it.
      get covered() { return Boolean(app.searchOpen || app.lookOpen || app.galleryOpen || app.photoOpen || app.reportOpen); },
      get homes() { return [$('moreToggle'), app.canvas]; }, // where the focus goes back to when nothing better is left
      paint: () => app._paint(),
      covers: (on) => app._cover(on),
      unhover: () => app._setHover(null),
      select: (id, chat) => app._select(id, true, chat),
      open: (target) => app._openInCindy(target, (text) => app._tell(text)),
      askedOf: (id) => app._askedOf(id),
      latestOf: (e) => app._latestOf(e),
      toGroup: (id) => app._toGroup(id),
      tell: (text) => app._tell(text),
      get only() { return app.only && app.only.what; },
      lookAt: (what) => app._setOnly(what),
      opening: () => app._clearFloats(),
      windowIn: (from) => app._windowIn('reqLayer', 'reqDialog', from),
      windowOut: () => app._windowStill('reqLayer', 'reqDialog'),
      trap: (ev, root) => app._lookTrap(ev, root),
      change: (op, applied) => app._reqOp(op, applied),
      write: (id, text) => app._reqText(id, text),
      send: (what) => app._reqSend(what),
      startWith: (what) => app._reqStart(what),
      faces: (root) => app._faces(root),
      newId: () => app._newReqId(),
      reread: () => {
        app._readReqInfo();
        return app._readReqs(true);
      },
      inReq: (id) => app._inReq(id),
      makeReq: (...of) => app._makeReq(...of),
    };
  }

  /** Whether a task or conversation is in a requirement, one that is kept (not only tried so far). */
  _inReq(entity) {
    const key = reqMemberKey(entity);
    return openReqs(this.reqs).some((q) => q.members.includes(key) &&
      !this.reqUnsaved.some((op) => op.id === q.id && op.onlyUnassigned));
  }

  /**
   * A requirement called `alias` for what was started from the board (`originKey`: of its link there). Tried again, one that
   * could not be kept is kept in its place: never a second one, nor another task. Whether it is kept now.
   */
  async _makeReq(entity, alias, originKey) {
    const key = reqMemberKey(entity);
    const name = cleanReqName(alias);
    if (!name || !this.kvFetch || this.prefs.demo || !this.model) return false;
    for (const id of this.model.entities.keys()) if (id !== entity && reqMemberKey(id) === key) return false;
    const waiting = this.reqUnsaved.find((op) => op.onlyUnassigned && op.members.includes(entity));
    const id = waiting?.id || this._newReqId();
    if (waiting) this._saveReqs();
    else if (!this._reqOp({ kind: 'add', id, name, members: [entity], now: realNow(), onlyUnassigned: true, ...(originKey && { source: 'multica', originKey }) })) return false;
    await this._reqsSaved();
    return !this.reqUnsaved.some((op) => op.id === id) && this.liveReqs.some((q) => q.id === id && q.members.includes(key));
  }

  /**
   * A window just shown over the page comes into sight, out of `from` (the box of what opened it) or rising into place. Called
   * once it has its focus and scroll.
   */
  _windowIn(layerId, dialogId, from = null) {
    windowIn($(layerId), $(dialogId), { from, reduced: this.reducedMotion, search: layerId === 'searchLayer' });
  }

  /** Called before the window is hidden and emptied: what is seen leaving is a copy of it. */
  _windowStill(layerId, dialogId) {
    windowOut($(layerId), $(dialogId), this.reducedMotion, layerId === 'searchLayer');
    $(dialogId).style.transformOrigin = '';
  }

  // ── The group photo (report/photo.js) ──
  // The logic page keeps it in Cindy's media library. From the full page it opens in Cindy's own viewer; the title-bar view
  // saves it with Cindy's save dialog; the preview only shows it.

  _bindPhoto() {
    $('photoImg').addEventListener('load', () => {
      const img = $('photoImg');
      if (!this.photoOpen || img.hidden || !img.naturalWidth) return;
      appear(img, 'scale(.99)', this.photoUi?.swapped ? MOTION.tip : MOTION.row, this.reducedMotion, img, .2);
    });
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
    document.addEventListener('keydown', (ev) => {
      if (!this.photoOpen) return;
      if (ev.key === 'Escape') {
        if (ev.isComposing) return;
        ev.preventDefault();
        ev.stopPropagation();
        this._closePhoto();
      } else if (ev.key === 'Tab') this._lookTrap(ev, $('photoDialog'));
    }, true);
    this._holdFocus('photoOpen', 'photoLayer', 'photoDialog');
  }

  _openPhoto(from = null) {
    if (this.photoOpen || this.reportOpen || this.galleryOpen || this.lookOpen || !this.layout || !this.office) return;
    this._clearFloats();
    this.photoReturn = document.activeElement;
    this.photoOpen = true;
    $('photoLayer').hidden = false;
    $('app').inert = true;
    $('photoBody').scrollTop = 0;
    this._takePhoto();
    $('photoClose').focus();
    this._windowIn('photoLayer', 'photoDialog', from);
  }

  _closePhoto() {
    if (!this.photoOpen) return;
    this.photoOpen = false;
    this.photoUi = null;
    this.photoSeq = (this.photoSeq || 0) + 1; // a photo still being taken or kept is no longer shown
    this._windowStill('photoLayer', 'photoDialog');
    $('photoLayer').hidden = true;
    $('app').inert = false;
    const img = $('photoImg');
    img.hidden = true;
    img.removeAttribute('src');
    $('photoFrame').removeAttribute('href');
    focusBack($('moreToggle'), this.photoReturn, this.canvas);
    this.photoReturn = null;
  }

  /**
   * The office as it was last drawn, shown and kept. It is taken twice in the same instant, with and without names: the switch
   * only shows the other one.
   */
  async _takePhoto() {
    if (!this.photoOpen || !this.layout || !this.office) return;
    const seq = (this.photoSeq = (this.photoSeq || 0) + 1);
    const P = (this.photoUi = { busy: 'taking', error: '', note: '', shots: null, view: this.prefs.photoNames ? 'names' : 'plain', kept: null, keeping: false, swapped: false, saving: false });
    const current = $('photoImg');
    if (!current.hidden && current.naturalWidth) P.preview = P.view;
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

  /** The photo on show, without or with names: { bytes, b64, w, h, tooBig? }. */
  _photoShown() {
    const P = this.photoUi;
    return P && P.shots ? P.shots[P.view] : null;
  }

  /**
   * Has the photo on show kept, in place of the one of this shot kept before. One at a time: with the switch flipped again
   * meanwhile, the one then on show follows.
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
    P.keeping = true;
    P.busy = 'saving';
    P.error = '';
    this._renderPhoto();
    const r = await this._deposit(shot.b64, P.fileName, P.kept?.hash, this.bridge?.viewId);
    P.keeping = false;
    if (seq !== this.photoSeq || this.photoUi !== P) return;
    P.busy = null;
    if (r.hash) {
      P.kept = { view, ...r };
      P.mediaBroken = false;
    } else P.error = t('photo_saveFailed', r);
    this._renderPhoto();
    if (P.view !== view && !P.error) this._keepPhoto(); // flipped while it was being kept
  }

  /** Has Cindy's media library keep a picture (a PNG as base64): { hash, link }, or { why } it did not. */
  async _deposit(b64, fileName, replaces, viewId) {
    let r;
    if (this.mode === 'app') {
      r = await photoViaTool(this.host, b64, fileName, replaces, viewId).then((d) => ({ ok: true, ...d }), (e) => ({ error: (e && e.code) || 'TOOL_FAILED' }));
    } else r = await this.bridge.request('photo', { data: b64, fileName, ...(replaces ? { replaces } : {}) }, 60000);
    return r && r.ok && /^[0-9a-f]{64}$/.test(r.hash) ? { hash: r.hash, link: r.link || null } : { why: (r && (r.message || r.error)) || '?' };
  }

  /** Title-bar view: a picture as a file where the owner says (Cindy's save dialog). What to say of it, '' when called off. */
  async _saveFile(link, data, fileName) {
    try {
      return await savePhotoFile(this.host, { link, data, fileName }) ? this.t('photo_savedFile') : '';
    } catch (_) {
      return this.t('photo_saveFileFailed');
    }
  }

  /** The switch for the names: remembered, and the photo on show follows. */
  _setPhotoNames(on) {
    this.prefs.photoNames = Boolean(on);
    this._savePrefs('photoNames');
    const P = this.photoUi;
    if (!P) return;
    P.view = on ? 'names' : 'plain';
    if (P.shots) P.swapped = true;
    P.note = '';
    // Do not leave a name-bearing frame on screen while the replacement decodes.
    if (!on) $('photoImg').removeAttribute('src');
    this._renderPhoto();
    this._keepPhoto();
  }

  /** The PNGs without and with names: { plain, names }, at photoFactor's scale, or at 1 when one is over what Cindy takes. */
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
      for (const d of drawn) shots[d.view] = { bytes: await photoPng(d.canvas), w: d.size.w, h: d.size.h };
      if (this.mode === 'standalone' || Object.values(shots).every((x) => x.bytes.length <= PHOTO_MAX_BYTES)) break;
    }
    for (const shot of Object.values(shots)) {
      shot.b64 = toBase64(shot.bytes);
      if (this.mode !== 'standalone' && shot.bytes.length > PHOTO_MAX_BYTES) shot.tooBig = true;
    }
    return shots;
  }

  /**
   * The floor plan the photo is taken of: without the open floor that stretches the building to the window, but for the lounges
   * on it. With other seats than on screen, the one on screen.
   */
  _photoLayout() {
    const L = this.layout;
    if (!L || !(L.h > L.extrasH) || !this.model) return L;
    const plain = this._floorPlan(this.widthTiles, new Map(this.seatMemory), L.extrasH);
    return plain.h === L.extrasH && sameSeats(L, plain) ? plain : L;
  }

  _renderPhoto() {
    const P = this.photoUi;
    if (!P) return;
    const t = this.t;
    const shot = this._photoShown();
    const kept = P.kept && P.kept.view === P.view ? P.kept : null;
    setText('photoTitle', t('photo_title'));
    $('photoClose').setAttribute('aria-label', t('a11y_close'));
    setText('photoMeta', P.date && shot ? t('photo_meta', { date: photoDate(P.date), w: shot.w, h: shot.h }) : '');
    setText('photoNames', t('photo_names'));
    const toggle = $('photoNamesToggle');
    toggle.checked = P.view === 'names';
    setText('photoNamesLabel', t('photo_namesToggle'));
    // From the media library the picture has Cindy's viewer behind it, and Cindy's own right-click menu.
    const viewer = this.mode === 'plugin' && kept ? `/preview/${kept.hash}.png` : '';
    const img = $('photoImg');
    const src = this.mode === 'plugin' && kept && !P.mediaBroken ? `/media/${kept.hash}.png` : shot ? 'data:image/png;base64,' + shot.b64 : '';
    if (src && img.getAttribute('src') !== src) img.setAttribute('src', src);
    img.hidden = !src && !(P.busy === 'taking' && P.preview === P.view);
    img.alt = P.date ? t(P.view === 'names' ? 'photo_altNames' : 'photo_alt', { date: photoDate(P.date) }) : '';
    const frame = $('photoFrame');
    if (viewer) frame.setAttribute('href', viewer);
    else frame.removeAttribute('href');
    const open = $('photoOpen');
    open.hidden = !viewer;
    if (viewer) open.setAttribute('href', viewer);
    else open.removeAttribute('href');
    setText('photoOpen', t('photo_open'));
    const save = $('photoSave');
    save.hidden = !(this.mode === 'app' && shot && !shot.tooBig);
    save.disabled = Boolean(P.busy || P.saving);
    setText('photoSave', t('photo_save'));
    const again = $('photoAgain');
    again.disabled = Boolean(P.busy === 'taking' || P.saving);
    setText('photoAgain', t('photo_again'));
    setText('photoDone', t('photo_done'));
    const state = $('photoState');
    let said = P.busy === 'taking' ? t('photo_taking') : P.busy === 'saving' ? t('photo_saving') : P.error ? P.error : this.mode === 'standalone' ? t('photo_preview') : kept ? t(this.mode === 'app' ? 'photo_saved_app' : 'photo_saved_page') : '';
    // Flipped the switch: only the photo on show is in the media library.
    if (kept && P.swapped && !P.busy && !P.error) said += ' ' + t('photo_keptOne');
    statusText(state, [said, P.note].filter(Boolean).join(' '), this.reducedMotion || Boolean(P.error || P.busy));
    state.classList.toggle('is-error', Boolean(P.error) && !P.busy);
  }

  /** Title-bar view: save the photo on show as a file where the owner says (Cindy's save dialog). */
  async _savePhoto() {
    const P = this.photoUi;
    const shot = this._photoShown();
    if (!P || !shot || P.busy || P.saving || this.mode !== 'app') return;
    const kept = P.kept && P.kept.view === P.view ? P.kept : null;
    P.saving = true;
    P.note = '';
    this._renderPhoto();
    const note = await this._saveFile(kept && kept.link, shot.b64, P.fileName);
    if (this.photoUi !== P) return;
    P.saving = false;
    P.note = note;
    this._renderPhoto();
  }

  // ── The year in review (report/report.js) ──
  // One page at a time, the group photo last. Opening it keeps nothing; only Save as image puts every page on one sheet and
  // has it kept like the group photo. The numbers are read once, as it opens: what is saved is what was read.

  _bindReport() {
    $('reportClose').addEventListener('click', () => this._closeReport());
    $('reportDone').addEventListener('click', () => this._closeReport());
    $('reportPrev').addEventListener('click', () => this._reportFlip(-1));
    $('reportNext').addEventListener('click', () => this._reportFlip(1));
    $('reportSave').addEventListener('click', () => this._saveReport());
    $('reportSaveFile').addEventListener('click', () => this._saveReportFile());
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
    // The arrows, Page Up and Down, Home and End turn the pages.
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
    this._holdFocus('reportOpen', 'reportLayer', 'reportDialog');
    // Fitted again when the stage or the screen changes.
    const refit = () => {
      if (this.reportOpen) this._renderReportPage();
    };
    if (window.ResizeObserver) new ResizeObserver(refit).observe($('reportStage'));
    window.addEventListener('resize', refit);
  }

  _openReport(from = null) {
    if (this.reportOpen || this.photoOpen || this.galleryOpen || this.lookOpen) return;
    this._clearFloats();
    const date = new Date();
    this.reportReturn = document.activeElement;
    this.reportOpen = true;
    this.reportSeq = (this.reportSeq || 0) + 1;
    // Only once the office has been drawn.
    const canPhoto = Boolean(this.renderer && this.renderer.lastState && this.layout);
    const R = (this.reportUi = { year: reportYear(date), date, report: null, state: null, pages: [], at: 0, figure: null, photo: null, photoPending: canPhoto, busy: null, saving: false, error: '', note: '', saved: null });
    this._reportRead();
    $('reportLayer').hidden = false;
    $('app').inert = true;
    this._renderReport();
    this._renderReportPage();
    (R.pages.length > 1 ? $('reportNext') : $('reportClose')).focus();
    this._windowIn('reportLayer', 'reportDialog', from);
    if (canPhoto) this._takeReportPhoto();
    this._checkReport();
  }

  /**
   * The conversations the report names by title are looked at again: one deleted or hidden meanwhile must not end up in a saved
   * report. When that changed it, the pages and the photo follow and nothing made before is kept. False when it could not be
   * checked: the report is then not saved.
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

  /** The numbers as the model has them now, and the pages they make: the cover alone without any. */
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

  /** The numbers came in while the window was open on a cover saying they were not there yet. */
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

  /** The buddy found most often, as the office draws them, for their page; null when they are not in the office. */
  _reportFigure(id) {
    const e = this.model ? this.model.entities.get(`companion:${id}`) : null;
    if (!e || !this.renderer || !this.renderer.theme) return null;
    try {
      return this.renderer.charSprite({ ...e, status: 'idle' }, 'stand', 'down', 0, this._xmasOn(), this._springOn());
    } catch (_) {
      return null;
    }
  }

  /** The last page's group photo, just after the window shows. */
  async _takeReportPhoto() {
    const seq = this.reportSeq;
    await afterPaint();
    const R = this.reportUi;
    if (seq !== this.reportSeq || !R) return;
    R.photoPending = false;
    this._setReportPhoto();
    this._renderReport();
    this._renderReportPage();
  }

  /** The photo as the group photo's window takes it: { canvas, w, h, date }, or null before the office is drawn. */
  _reportPhoto(date) {
    const state = this.renderer && this.renderer.lastState;
    if (!state || !this.layout) return null;
    const layout = this._photoLayout();
    const canvas = document.createElement('canvas');
    const size = renderPhoto(canvas, { layout, from: this.renderer, state, date, factor: photoFactor(layout) });
    return { canvas, w: size.w, h: size.h, date };
  }

  /** The photo again, from the office as it is now: the one taken as the window opened may show a conversation deleted since. */
  _retakeReportPhoto() {
    const R = this.reportUi;
    this._dropReportImage();
    if (!R.photo) return;
    this._setReportPhoto();
  }

  /** The office as last drawn, for the last page; without a photo that page goes, and the cover no longer lists it. */
  _setReportPhoto() {
    const R = this.reportUi;
    try {
      R.photo = this._reportPhoto(R.date);
    } catch (_) {
      R.photo = null;
    }
    if (R.photo) return;
    R.pages = R.pages.filter((p) => p.kind !== 'photo');
    R.at = Math.min(R.at, R.pages.length - 1);
  }

  /** What is saved is made from the pages as they are, never from before the latest check. */
  _dropReportImage() {
    Object.assign(this.reportUi, { b64: null, src: '' });
  }

  _closeReport() {
    if (!this.reportOpen) return;
    this.reportOpen = false;
    this.reportUi = null;
    this.reportSeq = (this.reportSeq || 0) + 1; // a photo or a picture still being made is no longer shown
    this._windowStill('reportLayer', 'reportDialog');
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
    focusBack($('moreToggle'), this.reportReturn, this.canvas);
    this.reportReturn = null;
  }

  _reportFlip(d) {
    const R = this.reportUi;
    if (R) this._reportGo(R.at + d);
  }

  /** To page `to`, kept within the pages, and said for screen readers. */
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

  /** What a page is drawn with (report/report.js), `k` device pixels per art pixel. */
  _reportCtx(k) {
    const R = this.reportUi;
    return { t: this.t, lang: this._l(), year: R.year, date: R.date, pages: R.pages, count: R.pages.length, photo: R.photo, figure: R.figure, k };
  }

  /**
   * The page shown, at the largest whole number of device pixels per art pixel the stage takes. `dir` (1 or -1): wiped in over
   * the one before. Returns its words.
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
    setText('reportText', words.alt);
    canvas.classList.remove('is-next', 'is-prev');
    if (turn) {
      void canvas.offsetWidth; // so the animation starts again on a quick second turn
      canvas.classList.add(dir > 0 ? 'is-next' : 'is-prev');
    } else under.hidden = true;
    return words;
  }

  _renderReport() {
    const R = this.reportUi;
    if (!R) return;
    const t = this.t;
    const n = R.pages.length;
    setText('reportTitle', t('report_title', { year: R.year }));
    const meta = yearOver(R.year, R.date) ? 'report_meta' : 'report_meta_sofar';
    setText('reportMeta', t(n === 1 ? `${meta}_one` : meta, { n }));
    $('reportClose').setAttribute('aria-label', t('a11y_close'));
    setText('reportPrevText', t('report_prev'));
    setText('reportNextText', t('report_next'));
    // At either end the button stays where it is (focus too), only saying it does nothing there.
    $('reportPrev').setAttribute('aria-disabled', String(R.at <= 0));
    $('reportNext').setAttribute('aria-disabled', String(R.at >= n - 1));
    setText('reportCount', `${R.at + 1} / ${n}`);
    setText('reportNames', t('report_names'));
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
    setText('reportOpen', t('photo_open'));
    const busy = Boolean(R.busy || R.saving);
    // Asked for once: kept (or, in the preview, shown), the button goes; failed, it stays to try again.
    const save = $('reportSave');
    save.hidden = Boolean(R.saved) || (this.mode === 'standalone' && Boolean(R.src));
    save.disabled = busy || R.photoPending || Boolean(R.checking);
    setText('reportSave', t('report_save'));
    const file = $('reportSaveFile');
    file.hidden = !(this.mode === 'app' && R.b64);
    file.disabled = busy;
    setText('reportSaveFile', t('photo_save'));
    setText('reportDone', t('photo_done'));
    const said = R.busy === 'checking' || (R.checking && !R.busy) ? t('report_checking') : R.busy === 'making' ? t('report_making') : R.busy === 'saving' ? t('report_saving') : R.error ? R.error : this.mode === 'standalone' && R.src ? t('report_preview') : R.saved ? t(this.mode === 'app' ? 'report_saved_app' : 'report_saved_page') : '';
    const line = [said, R.note].filter(Boolean).join(' ');
    statusText($('reportState'), line, this.reducedMotion || Boolean(R.error || R.busy));
    $('reportState').classList.toggle('is-error', Boolean(R.error) && !R.busy);
    $('reportSaved').classList.toggle('is-empty', !line && !src);
  }

  /** Every page on one sheet, kept the way the group photo is. */
  async _saveReport() {
    const R = this.reportUi;
    if (!R || R.busy || R.saving || R.saved || R.photoPending || R.checking) return;
    const seq = this.reportSeq;
    const shot = await this._reportFresh(seq);
    if (!shot || seq !== this.reportSeq) return;
    R.busy = this.mode === 'standalone' ? null : 'saving';
    this._renderReport();
    if (this.mode === 'standalone') {
      this._reportRefocus();
      return;
    }
    const r = await this._deposit(shot.b64, R.fileName);
    if (seq !== this.reportSeq) return;
    R.busy = null;
    if (r.hash) R.saved = r;
    else R.error = this.t('report_saveFailed', r);
    this._renderReport();
    this._reportRefocus();
  }

  /**
   * The sheet to save. The titles are checked again first: when that changed the pages, they are shown and nothing is made, as
   * the owner saves what they have seen. Null when it stopped (R.error or R.note says why, or the window closed).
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
    Object.assign(R, { b64: shot.b64, fileName: reportFileName(R.year, this._l()), src: 'data:image/png;base64,' + shot.b64 });
    return shot;
  }

  /** The sheet as a PNG, smaller when it is over what Cindy takes at once; { tooBig: true, … } when even the smallest is. */
  async _reportBytes() {
    const R = this.reportUi;
    let shot = null;
    for (const factor of reportSheetFactors()) {
      const canvas = document.createElement('canvas');
      renderReportSheet(canvas, R.pages, { ...this._reportCtx(factor), factor });
      const bytes = await photoPng(canvas);
      shot = { bytes };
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
   * Title-bar view: as a file where the owner says. A sheet Cindy did not keep is made again first: it may be older than the
   * latest check.
   */
  async _saveReportFile() {
    const R = this.reportUi;
    if (!R || R.busy || R.saving || R.checking || this.mode !== 'app' || !R.b64) return;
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
    const note = await this._saveFile(R.saved && R.saved.link, data, R.fileName);
    if (this.reportUi !== R) return;
    R.saving = false;
    R.note = note;
    this._renderReport();
    this._reportRefocus();
  }

  _esc(s) {
    return escHtml(s);
  }

  async _openSelected() {
    const e = this.selectedId && this.model ? this.model.entities.get(this.selectedId) : null;
    if (!e || !e.open) return;
    const target = { ...(this._chatOf(e) || e).open };
    if (target.kind === 'companion' && e.status === 'awaiting' && e.interactions[0]) target.interactionRef = e.interactions[0].ref;
    const btn = $('spOpen');
    btn.disabled = true;
    await this._openInCindy(target);
    btn.disabled = false;
  }

  /**
   * The chat that the button of a buddy's details opens: the one they were opened for, or the one an error or a request that
   * cannot be gone to comes from. Null: the chat with the owner.
   */
  _chatOf(e) {
    const chats = e.sideChats || [];
    const asked = chats.find((c) => c.id === this.selectedChat);
    if (asked) return asked;
    const stuck = e.status === 'error' || (e.status === 'awaiting' && !(e.interactions[0] && e.interactions[0].ref));
    return (stuck && chats.find((c) => c.id === e.viaId)) || null;
  }

  /** Opens one of a buddy's chats, by its id: one on them, one that work was sent from earlier, or their own with the owner. */
  _openChat(e, id, say = null) {
    if (!e || !e.open) return null;
    if (id === OWN_CHAT) return this._openInCindy(e.open);
    const known = (e.sideChats || []).find((c) => c.id === id);
    return this._openInCindy(known ? known.open : { kind: 'session', sessionId: id.replace(/^session:/, ''), fallbackCompanionId: e.open.companionId }, say);
  }

  /** Opens something in Cindy. What there is to say about it, when it did not work or something else opened, stands in the details, or goes to `say`. */
  async _openInCindy(target, say = null) {
    const demo = this.prefs.demo || !this.bridge;
    const r = demo ? null : await openTarget(this.bridge, target);
    // An archived one leaves with the next snapshot, which closes this panel: the note goes in the bar on top.
    const archived = r?.error === 'ARCHIVED';
    const instead = r?.ok && r.fallback === 'companion';
    const text = demo ? this.t('demoNoOpen') : archived ? this.t('openArchived') :
      instead ? this.t(this.mode === 'app' ? 'openedBuddy' : 'openedBuddyFull', { name: this.model?.entities.get(`companion:${target.fallbackCompanionId}`)?.name || this.t('kind_companion') }) :
        r?.ok ? '' : this.t('openFailed', { why: (r && (r.message || r.error)) || '?' });
    const note = $('spError');
    note.hidden = !text || archived || Boolean(say);
    note.classList.toggle('is-note', Boolean(instead));
    if (!note.hidden) note.textContent = text;
    if (text && (archived || say)) (say || ((x) => this._flashNotice(x)))(text);
  }

  /** A short note in the bar on top that goes by itself, unless something else is shown there by then. */
  _flashNotice(text) {
    this._showNotice(text);
    this._say(text);
    clearTimeout(this.flashTimer);
    this.flashTimer = setTimeout(() => {
      const n = $('notice');
      if (n && !n.hidden && n.textContent === text) this._showNotice(null);
    }, 6000);
  }
}

let booted = null; // the page boot() started, for hostContextChanged()

/** The entry point: boot.js, the title-bar view's module script (`app`: the connected MCP Apps App) and the preview. */
export function boot(opts = {}) {
  const app = new App({ mode: opts.mode || 'plugin', snapshot: opts.snapshot || null, host: opts.app || null });
  booted = app;
  if (typeof window !== 'undefined') window.CindyOfficeApp = app; // for screenshots and debugging
  const go = () => app.start();
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', go);
  else go();
  return app;
}

/** Called by the title-bar view's module script. */
export function hostContextChanged() {
  if (booted) booted.hostContextChanged();
}
