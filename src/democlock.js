// Demo time: while demo data is on, the page's clock can be moved to a chosen
// moment — New Year's Eve just before midnight, noon, an autumn afternoon, a full-moon night — so the scenes
// that hang on the date or the hour can be seen in Cindy without waiting for them. It works like
// scripts/shot.mjs --date: `Date` is swapped for a subclass whose now is the real now plus an offset, so
// every `new Date()` and `Date.now()` in the page sees the chosen moment, and time runs on from there (New
// Year's Eve counts down to midnight). Dates made from a given time (`new Date(ms)`, `Date.UTC`,
// `Date.parse`) are not moved. Only the page showing the demo is touched, and turning demo data off puts the
// real clock back: real data is never shown on a moved clock.

const RealDate = Date;
let offset = 0;

class DemoDate extends RealDate {
  constructor(...args) {
    if (args.length) super(...args);
    else super(RealDate.now() + offset);
  }

  static now() {
    return RealDate.now() + offset;
  }
}

/** The moments the demo can jump to, in the order the menu lists them. */
export const DEMO_TIMES = ['now', 'lunch', 'lunchBack', 'tea', 'night', 'xmasTea', 'xmas', 'nyeDays', 'nyeEvening', 'nye', 'newYear', 'springFestival', 'spring', 'summer', 'storm', 'autumn', 'fullMoon'];

/** Whether the page runs on a moved clock now. */
export function demoClockOn(g = globalThis) {
  return g.Date === DemoDate;
}

/** The real time, whatever the page's clock says. */
export function realNow() {
  return RealDate.now();
}

/**
 * Moves the page's clock so that it reads `target` (ms) now and runs on from there, or puts the real
 * clock back for null. `g` is the global object (a stand-in in tests).
 */
export function setDemoClock(target, g = globalThis) {
  if (target == null || !Number.isFinite(target)) {
    offset = 0;
    if (g.Date === DemoDate) g.Date = RealDate;
    return;
  }
  offset = target - RealDate.now();
  g.Date = DemoDate;
}

// A mean synodic month and a full moon to count from (2000-01-21 04:40 UTC). The mean moon is off the
// true one by up to about half a day, which is plenty for "a full-moon night".
const SYNODIC_MS = 29.530588853 * 86400000;
const FULL_MOON_EPOCH = RealDate.UTC(2000, 0, 21, 4, 40);

/** The first (mean) full moon after `ms`. */
export function nextFullMoon(ms) {
  const k = Math.ceil((ms - FULL_MOON_EPOCH) / SYNODIC_MS);
  return FULL_MOON_EPOCH + k * SYNODIC_MS;
}

// What the moments hang on is passed in (`opts` below), so this file needs nothing else.
function nextSpringFestival(now, table) {
  for (let y = now.getFullYear(); y <= now.getFullYear() + 2; y++) {
    const at = table && table[y];
    if (!at) continue;
    const day = new RealDate(y, at[0] - 1, at[1], 10, 0, 0);
    if (day.getTime() >= now.getTime() - 86400000) return day.getTime();
  }
  return null;
}

// The first rainy day of the coming summer (June to August), by the weather's own rule.
function rainySummerDay(now, rainyDay) {
  const d = new RealDate(now);
  let y = d.getFullYear();
  if (d.getTime() > new RealDate(y, 7, 31, 23, 59, 59).getTime()) y += 1;
  if (typeof rainyDay !== 'function') return null;
  for (let day = 0; day < 92; day++) {
    const at = new RealDate(y, 5, 1 + day, 15, 0, 0);
    if (rainyDay(at)) return at;
  }
  return null;
}

/**
 * The local moment a demo time stands for, worked out from the real `now` (ms): null for 'now' (the
 * real clock) and for an unknown id. Today's hours are today; the days of the year are the coming ones
 * (spring is next April when it is December), except New Year's Eve and Christmas, which are this
 * year's, and the New Year's evening after that Eve. `opts`: { spring: util.js SPRING_FESTIVAL,
 * rainyDay(date) and nextLightning(ms, withinMs) from weather.js } — summer is the coming summer's
 * first rainy afternoon (mid-July without them), the storm that day's night eight seconds before its
 * first flash, and the full moon the next one that is not hidden behind a rainy day's clouds.
 */
/**
 * How old the demo is (ms) when it starts at a demo time. A minute for afternoon tea: its newcomer (at 16 s)
 * and new project (at 36 s: another floor plan, everyone moved along) are in already, instead of coming
 * while the tea is on its way to the table.
 */
export function demoAge(id) {
  return id === 'tea' || id === 'xmasTea' ? 60000 : 0;
}

export function demoTimeAt(id, now, opts = {}) {
  const springTable = opts && opts.spring;
  const d = new RealDate(now);
  const y = d.getFullYear();
  const today = (h, m = 0, s = 0) => new RealDate(y, d.getMonth(), d.getDate(), h, m, s).getTime();
  // The next time it is this month and day (this year if still to come, else next year).
  const coming = (month, day, h) => {
    const t = new RealDate(y, month - 1, day, h, 0, 0).getTime();
    return t >= now ? t : new RealDate(y + 1, month - 1, day, h, 0, 0).getTime();
  };
  switch (id) {
    case 'lunch':
      return today(11, 59, 30);
    case 'lunchBack':
      return today(12, 59, 30); // out for lunch, back from one o'clock (routines.js)
    case 'tea':
      return today(14, 59, 50); // (the demo a minute old by then: demoAge)
    case 'night':
      return today(21);
    case 'xmasTea':
      // Christmas Eve just before three, as 'tea': Santa rides in with the tea (routines.js santaTea).
      return new RealDate(y, 11, 24, 14, 59, 50).getTime();
    case 'xmas':
      return new RealDate(y, 11, 24, 20, 0, 0).getTime();
    case 'nyeDays':
      // A few days before New Year's Eve: the whiteboard counts down in days and hours (newyear.js).
      return new RealDate(y, 11, 27, 15, 0, 0).getTime();
    case 'nyeEvening':
      return new RealDate(y, 11, 31, 20, 0, 0).getTime();
    case 'nye':
      return new RealDate(y, 11, 31, 23, 59, 40).getTime();
    case 'newYear':
      return new RealDate(y + 1, 0, 1, 20, 0, 0).getTime();
    case 'springFestival':
      return nextSpringFestival(d, springTable);
    case 'spring':
      return coming(4, 5, 10);
    case 'summer': {
      const day = rainySummerDay(now, opts && opts.rainyDay);
      return day ? day.getTime() : coming(7, 15, 16);
    }
    case 'storm': {
      const day = rainySummerDay(now, opts && opts.rainyDay);
      const night = day ? new RealDate(day.getFullYear(), day.getMonth(), day.getDate(), 21, 0, 0) : new RealDate(coming(7, 15, 21));
      // Eight seconds before the night's first flash, so it comes while the owner is looking.
      const flash = opts && typeof opts.nextLightning === 'function' ? opts.nextLightning(night.getTime(), 3 * 3600000) : null;
      return Number.isFinite(flash) ? Math.max(night.getTime(), flash - 8000) : night.getTime();
    }
    case 'autumn':
      return coming(10, 20, 15);
    case 'fullMoon': {
      // The evening of the coming full moon's local day, the moon up and round; one on a rainy
      // summer day is behind the clouds, so the next one.
      let from = now;
      for (let i = 0; i < 6; i++) {
        const full = new RealDate(nextFullMoon(from));
        const evening = new RealDate(full.getFullYear(), full.getMonth(), full.getDate(), 21, 0, 0);
        if (!(opts && typeof opts.rainyDay === 'function' && opts.rainyDay(evening))) return evening.getTime();
        from = full.getTime() + 86400000;
      }
      return null;
    }
    default:
      return null;
  }
}
