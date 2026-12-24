// The seasons outside the north windows (open plan), by the local date: spring petals, summer rain on some days with a rare flash of
// lightning at night, autumn leaves, winter snow. Which days it rains comes from the date alone, the same in every window and on every
// computer: the plugin asks no weather service.

import { hashStr, makeRng } from '../../shared/util.js';
import { sunTimes } from './sky.js';

/** About this share of summer days rain, all day. */
export const RAIN_CHANCE = 0.35;
/** On a rainy night, one chance of lightning in each slot this long… */
export const FLASH_SLOT_MS = 20000;
/** …taken this often: about one flash every two minutes. */
export const FLASH_CHANCE = 0.16;
/** A flash, its two pulses and their fading, lasts this long (ms). */
export const FLASH_MS = 450;

export function seasonOf(d) {
  const m = d.getMonth();
  return m >= 2 && m <= 4 ? 'spring' : m >= 5 && m <= 7 ? 'summer' : m >= 8 && m <= 10 ? 'autumn' : 'winter';
}

/** A rainy day: summer only, about RAIN_CHANCE of them. */
export function rainyDay(d) {
  if (seasonOf(d) !== 'summer') return false;
  return makeRng(hashStr(`rain:${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`))() < RAIN_CHANCE;
}

/** Night by the sky's clock (office/seasons/sky.js): from dusk's end to just before dawn. */
export function isNight(d) {
  const h = d.getHours() + d.getMinutes() / 60 + d.getSeconds() / 3600;
  const { rise, set } = sunTimes(d);
  return h < rise - 0.5 || h >= set + 0.6;
}

export function weatherAt(d) {
  const season = seasonOf(d);
  return { season, rain: season === 'summer' && rainyDay(d) };
}

/**
 * Lightning at `now` (ms) on a rainy night: { k: how bright, 0–1; x: where across the wall, 0–1; seed: the shape of the bolt } while a
 * flash lasts, else null. Each slot has one chance, at a moment of its own; a flash is two quick pulses, the second dimmer, then it fades.
 */
export function lightningAt(now) {
  const d = new Date(now);
  if (!rainyDay(d) || !isNight(d)) return null;
  const slot = Math.floor(now / FLASH_SLOT_MS);
  const r = makeRng(hashStr(`flash:${slot}`));
  if (r() >= FLASH_CHANCE) return null;
  const t = now - (slot * FLASH_SLOT_MS + Math.floor(r() * (FLASH_SLOT_MS - FLASH_MS)));
  if (t < 0 || t >= FLASH_MS) return null;
  const k = t < 90 ? 1 : t < 160 ? 0.15 : t < 300 ? 0.6 : (0.6 * (FLASH_MS - t)) / (FLASH_MS - 300);
  return { k, x: r(), seed: Math.floor(r() * 1e6) };
}

/** When the next flash starts at or after `ms`, or null: for the demo clock to land a few seconds before one. */
export function nextLightning(ms, withinMs = 2 * 86400000) {
  for (let slot = Math.floor(ms / FLASH_SLOT_MS); slot * FLASH_SLOT_MS < ms + withinMs; slot++) {
    const r = makeRng(hashStr(`flash:${slot}`));
    if (r() >= FLASH_CHANCE) continue;
    const start = slot * FLASH_SLOT_MS + Math.floor(r() * (FLASH_SLOT_MS - FLASH_MS));
    if (start < ms) continue;
    const d = new Date(start);
    if (rainyDay(d) && isNight(d)) return start;
  }
  return null;
}

