// Tips for the switches in the top bar, drawn by the page itself: Cindy does not always show
// native `title` tooltips, and a name alone does not say what a switch does. Each tip says what
// the switch is, what it does, how it is set now and what a click will do. Pure functions (the
// words and where the tip goes) so they can be tested.

/** The switches that have a tip, with the id of their tip element (aria-describedby). */
export const TIP_FOR = {
  arrangeToggle: 'arrangeTip',
  styleToggle: 'styleTip',
  quietToggle: 'quietTip',
  xmasToggle: 'xmasTip',
  demoToggle: 'demoTip',
  langToggle: 'langTip',
};

/**
 * The tip of one switch: { title, body, now, click }, or null for an unknown switch.
 * `s` is the current state: { hideQuiet, hidden, xmas, demo, open, arranging, arranged }.
 */
export function chipTip(id, s, t) {
  switch (id) {
    case 'quietToggle':
      return {
        title: t('hideQuiet'),
        body: t('tip_hideQuiet'),
        now: !s.hideQuiet ? t('tip_now_allShown') : s.hidden ? t('tip_now_hidden', { n: s.hidden }) : t('tip_now_hiddenNone'),
        click: s.hideQuiet ? t('tip_click_showQuiet') : t('tip_click_hideQuiet'),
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
    case 'demoToggle':
      return {
        title: t('demo'),
        body: t('tip_demo'),
        now: s.demo ? t('tip_now_demo') : t('tip_now_live'),
        click: s.demo ? t('tip_click_live') : t('tip_click_demo'),
      };
    case 'langToggle':
      return {
        title: t('lang'),
        body: t('tip_lang'),
        now: t('tip_now_lang', { name: t('langName') }),
        click: t('tip_click_lang', { name: t('langOther') }),
      };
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
