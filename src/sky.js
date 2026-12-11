// The view through the north windows (open plan; owner, 2026-12-08: "北边加个窗户…窗外如果能随时间
// 变化就好了，比如太阳升起落下夕阳", then "改成 cbd 那种高楼大厦，需要视野近一点"): the colours of the
// sky and of a business district's towers (hazy ones further off, glass ones up close) for a moment
// of the day by the local clock, and where the sun or the moon is. Pure, so it can be tested;
// render.js paints it.

import { mixHex } from './palette.js';

// Rough sunrise and sunset (hours, local time) for each month, mid-latitude northern hemisphere.
const SUNRISE = [6.9, 6.6, 6.1, 5.6, 5.1, 4.9, 5.0, 5.3, 5.6, 5.9, 6.3, 6.7];
const SUNSET = [17.3, 17.8, 18.1, 18.4, 18.7, 19.0, 19.0, 18.7, 18.1, 17.6, 17.1, 17.0];

// Colours at moments of the day: sky top and bottom, the hazy towers further off (far), the light
// over the glass of the towers up close (glass, cast over each tower's own tint by `cast`), the sky
// the glass reflects towards the top (sheen), the sunlight it catches on the sun's side and in its
// reflections (glow, `warm` how strongly), clouds, and how many of the offices are lit.
// The glass keeps its blue in every light (owner, 2026-12-08: "为什么背景的建筑是灰色，因为现在是
// 15 点 50 的原因吗"): late in the day the sun warms the towers' edges and reflections, it is not
// mixed into the glass (blue and orange make grey).
const NIGHT = { top: '#0b1530', bottom: '#1b2a4e', far: '#1c2440', glass: '#141a2a', cast: 0.85, sheen: '#26314d', glow: '#ffffff', warm: 0, cloud: '#2a3350', lit: 0.7, stars: 1 };
const PREDAWN = { top: '#1c2550', bottom: '#5a4e7a', far: '#2e3050', glass: '#1d2236', cast: 0.8, sheen: '#3a3d63', glow: '#ffffff', warm: 0, cloud: '#4a4a6e', lit: 0.45, stars: 0.4 };
const DAWN = { top: '#4a5a8e', bottom: '#f2a46f', far: '#7a6c8c', glass: '#46506e', cast: 0.6, sheen: '#c7a3c9', glow: '#ffb48a', warm: 0.45, cloud: '#f6c3a0', lit: 0.25, stars: 0 };
const MORNING = { top: '#7bb6e6', bottom: '#d3ecf7', far: '#a3c0df', glass: '#6c8fb6', cast: 0.35, sheen: '#bfe0f6', glow: '#fff1d2', warm: 0.2, cloud: '#ffffff', lit: 0, stars: 0 };
const NOON = { top: '#5aa6e6', bottom: '#c4e4f7', far: '#9dbbdc', glass: '#668cb8', cast: 0.35, sheen: '#b8dcf6', glow: '#ffffff', warm: 0.12, cloud: '#ffffff', lit: 0, stars: 0 };
const GOLDEN = { top: '#79a8d6', bottom: '#f3d6a0', far: '#a6b0d0', glass: '#5b78a3', cast: 0.4, sheen: '#b7d0ea', glow: '#ffc56e', warm: 0.55, cloud: '#fff1d6', lit: 0, stars: 0 };
const SUNSET_SKY = { top: '#4b3f78', bottom: '#f2804f', far: '#7a5770', glass: '#463d5c', cast: 0.6, sheen: '#d98fb0', glow: '#ff8f55', warm: 0.6, cloud: '#f7a27a', lit: 0.3, stars: 0 };
const DUSK = { top: '#1f2550', bottom: '#53406f', far: '#33304e', glass: '#1c1f33', cast: 0.8, sheen: '#4a3f66', glow: '#c98aa8', warm: 0.15, cloud: '#3b3a5e', lit: 0.6, stars: 0.5 };
const COLOUR_KEYS = ['top', 'bottom', 'far', 'glass', 'sheen', 'glow', 'cloud'];
const NUMBER_KEYS = ['cast', 'warm', 'lit', 'stars'];

// The glass of the towers up close, one tint each: blue, teal, deep blue and pale blue.
export const GLASS_TINTS = ['#4f86c6', '#3f8f9e', '#2f5f9a', '#78a9d8'];

/** The glass of a tower up close with tint `i` under `sky` (skyAt), before its shading. */
export function glassOf(sky, i) {
  return mixHex(GLASS_TINTS[((i % GLASS_TINTS.length) + GLASS_TINTS.length) % GLASS_TINTS.length], sky.glass, sky.cast);
}

/** Sunrise and sunset (hours) for the date's month. */
export function sunTimes(date) {
  const m = date.getMonth();
  return { rise: SUNRISE[m], set: SUNSET[m] };
}

function blend(a, b, t) {
  const out = {};
  for (const k of COLOUR_KEYS) out[k] = mixHex(a[k], b[k], t);
  for (const k of NUMBER_KEYS) out[k] = a[k] + (b[k] - a[k]) * t;
  return out;
}

/**
 * The view at `date`: colours (see above), `phase` ('night', 'dawn', 'day' or 'dusk'), `sun` and
 * `moon` as { x, alt } (x 0–1 across the wall from east to west, alt 0 at the horizon to 1 at the
 * top of the sky) or null when below the horizon.
 */
export function skyAt(date) {
  const h = date.getHours() + date.getMinutes() / 60 + date.getSeconds() / 3600;
  const { rise, set } = sunTimes(date);
  const keys = [
    [rise - 1.5, NIGHT],
    [rise - 0.5, PREDAWN],
    [rise, DAWN],
    [rise + 1, MORNING],
    [(rise + set) / 2, NOON],
    [set - 1, GOLDEN],
    [set, SUNSET_SKY],
    [set + 0.6, DUSK],
    [set + 1.5, NIGHT],
  ];
  let colours = NIGHT;
  for (let i = 0; i + 1 < keys.length; i++) {
    const [t0, a] = keys[i];
    const [t1, b] = keys[i + 1];
    if (h >= t0 && h < t1) {
      colours = blend(a, b, (h - t0) / (t1 - t0));
      break;
    }
  }
  if (h < keys[0][0] || h >= keys[keys.length - 1][0]) colours = blend(NIGHT, NIGHT, 0);
  const phase = h < rise - 0.5 || h >= set + 0.6 ? 'night' : h < rise + 1 ? 'dawn' : h < set - 1 ? 'day' : 'dusk';
  // The sun crosses from east (left) to west (right), lowest at sunrise and sunset.
  let sun = null;
  if (h > rise - 0.25 && h < set + 0.25) {
    const f = (h - rise) / (set - rise);
    sun = { x: Math.min(1, Math.max(0, f)), alt: Math.max(0, Math.sin(Math.PI * Math.min(1, Math.max(0, f)))) };
  }
  // The moon crosses the night sky the same way.
  let moon = null;
  const nightLen = 24 - (set + 0.6) + (rise - 0.5);
  const intoNight = h >= set + 0.6 ? h - (set + 0.6) : h < rise - 0.5 ? h + 24 - (set + 0.6) : -1;
  if (intoNight >= 0) {
    const f = intoNight / nightLen;
    moon = { x: f, alt: Math.sin(Math.PI * f) };
  }
  return { ...colours, phase, sun, moon };
}

/**
 * The same sky under rain clouds (weather.js): greyer and duller, no sun, moon or stars to be seen,
 * the sunset's warmth all but gone. The glass towers keep their own blue.
 */
export function overcast(sky) {
  const grey = sky.phase === 'night' ? '#1e232c' : sky.phase === 'day' ? '#98a1ac' : '#565b69';
  return {
    ...sky,
    top: mixHex(sky.top, grey, 0.7),
    bottom: mixHex(sky.bottom, grey, 0.55),
    far: mixHex(sky.far, grey, 0.45),
    cloud: mixHex(sky.cloud, grey, 0.55),
    sheen: mixHex(sky.sheen, grey, 0.45),
    warm: sky.warm * 0.15,
    stars: 0,
    sun: null,
    moon: null,
    overcast: true,
  };
}

/** The mean length of a lunar month (new moon to new moon), days. */
export const SYNODIC_DAYS = 29.530588853;

/**
 * The moon's phase at `date` (owner, 2026-12-11: 「夜里的月亮按真实月相画：农历十五前后圆，初一看不见」),
 * from where the moon stands from the sun (Meeus, Astronomical Algorithms, ch. 47–48: the mean
 * elongation and the two mean anomalies, and the largest terms of the phase angle; within a degree
 * or so, an hour or two on the calendar): `lit` the fraction of its disc in sunlight (0 at the new
 * moon, 1 at the full), `waxing` from new to full (lit on the right, as seen from the northern
 * hemisphere), `age` days since the new moon. The same at the same moment on every computer.
 */
export function moonPhase(date) {
  const T = (date.getTime() / 86400000 - 10957.5) / 36525; // Julian centuries since 2000-01-01 12:00
  const r = Math.PI / 180;
  const D = 297.8501921 + 445267.1114034 * T - 0.0018819 * T * T + (T * T * T) / 545868;
  const M = 357.5291092 + 35999.0502909 * T - 0.0001536 * T * T;
  const Mp = 134.9633964 + 477198.8675055 * T + 0.0087414 * T * T + (T * T * T) / 69699;
  // The phase angle (sun–moon–earth): 180° at the new moon, 0° at the full.
  const i = 180 - D - 6.289 * Math.sin(Mp * r) + 2.1 * Math.sin(M * r) - 1.274 * Math.sin((2 * D - Mp) * r) - 0.658 * Math.sin(2 * D * r) - 0.214 * Math.sin(2 * Mp * r) - 0.11 * Math.sin(D * r);
  const elong = (((180 - i) % 360) + 360) % 360; // how far east of the sun: 0 new, 180 full
  return { lit: (1 + Math.cos(i * r)) / 2, waxing: elong < 180, age: (elong / 360) * SYNODIC_DAYS };
}

