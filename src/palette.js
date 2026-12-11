// Colour palettes for the office in Cindy's light and dark themes, plus per-character looks.
// Light = a calm daytime studio; dark = the same office at night with warm lamps and glowing
// screens. Status: amber waits (owner's choice), red errors and green done (Cindy tokens), blue runs.

import { makeRng } from './util.js';

export const THEMES = {
  light: {
    name: 'light',
    outline: '#2e2c33',
    floor: '#e9e4da',
    floorAlt: '#e2dccf',
    floorLine: '#d6cfc1',
    corridor: '#f2f2ed', // Cindy --surface (light)
    wallFace: '#fbfaf6',
    wallFaceShade: '#ece8df',
    wallTop: '#c9c2b5',
    wallTrim: '#aea594',
    wallBase: '#dcd5c8',
    windowFrame: '#b7ab99',
    sky: ['#cfe3f2', '#e6f1f7'],
    skyDetail: '#ffffff',
    carpets: ['#c6d3bd', '#dac7ba', '#c3d1dc', '#d6c5d1', '#d3cdb2', '#bdd2ce', '#d9ccb6'],
    loungeFloor: '#e3cfab',
    loungeFloorAlt: '#d7c19a',
    rugs: ['#b9cbdb', '#e0bfa9', '#c3d6b9', '#dbbfcd'],
    wood: '#b07e52',
    woodLight: '#c99a6c',
    woodDark: '#86603e',
    desk: '#e7e1d6',
    deskFront: '#d8cfc0',
    deskTop: '#f8f6f1',
    deskEdge: '#c5bbaa',
    deskLeg: '#a39784',
    metal: '#9aa3ad',
    metalDark: '#6c7480',
    screenOff: '#3b4250',
    screenBezel: '#2d323d',
    screenGlow: '#e9f2ff',
    chair: '#5f6b7a',
    chairDark: '#465160',
    plant: '#679f68',
    plantDark: '#4a8150',
    pot: '#cf8a62',
    potDark: '#ab6c49',
    paper: '#ffffff',
    textDark: '#2b2a33',
    textSoft: '#6c6a73',
    shadow: 'rgba(40, 32, 20, 0.18)',
    groundShadow: 'rgba(40, 32, 20, 0.16)',
    // Status: error/done follow Cindy (--error-fg, --status-success); waiting stays amber as the
    // owner asked, so running uses Cindy's information blue (--focus-ring) instead of orange.
    status: { running: '#417cdd', live: '#ea6b17', awaiting: '#d98a0b', error: '#d91f37', done: '#1f9d55', idle: '#9b978f', offline: '#a7a5a0' },
    statusInk: { running: '#ffffff', awaiting: '#2e1d00', error: '#ffffff', done: '#ffffff', idle: '#ffffff', offline: '#ffffff' },
    bubble: '#fdfdf8',
    bubbleEdge: 'rgba(0,0,0,0.12)',
    bubbleText: 'rgba(0,0,0,0.88)',
    label: 'rgba(0,0,0,0.72)',
    labelBg: 'rgba(253,253,248,0.94)',
    labelEdge: 'rgba(0,0,0,0.10)',
    selection: 'rgba(0,0,0,0.78)',
    night: false,
    dim: 0,
  },
  dark: {
    name: 'dark',
    outline: '#0c0c10',
    floor: '#232327',
    floorAlt: '#212125',
    floorLine: '#1c1c20',
    corridor: '#181818', // Cindy --surface (dark)
    wallFace: '#2b2b2f',
    wallFaceShade: '#262629',
    wallTop: '#3b3b41',
    wallTrim: '#4a4a52',
    wallBase: '#222226',
    windowFrame: '#4b4a55',
    sky: ['#0f1730', '#1b2546'],
    skyDetail: '#f3eecb',
    carpets: ['#323d35', '#3e3433', '#303742', '#3b3239', '#3a372e', '#2e3b3a', '#39342f'],
    loungeFloor: '#30271f',
    loungeFloorAlt: '#2a221b',
    rugs: ['#2c3d50', '#4d3a2e', '#344832', '#4a3442'],
    wood: '#6f5138',
    woodLight: '#86664a',
    woodDark: '#4d3826',
    desk: '#3a3a40',
    deskFront: '#323238',
    deskTop: '#46464d',
    deskEdge: '#2c2c31',
    deskLeg: '#26262b',
    metal: '#6c7480',
    metalDark: '#4b525c',
    screenOff: '#16191f',
    screenBezel: '#101216',
    screenGlow: '#cfe0ff',
    chair: '#3a4352',
    chairDark: '#2b323e',
    plant: '#4b8452',
    plantDark: '#35663d',
    pot: '#9b6447',
    potDark: '#764b35',
    paper: '#e6e3d8',
    textDark: '#f1efe8',
    textSoft: '#a9a6b3',
    shadow: 'rgba(0, 0, 0, 0.35)',
    groundShadow: 'rgba(0, 0, 0, 0.30)',
    status: { running: '#6e9ef0', live: '#ea6b17', awaiting: '#f2b33d', error: '#f25563', done: '#2aae5b', idle: '#7f7c88', offline: '#5d5b66' },
    statusInk: { running: '#0e1830', awaiting: '#2e1d00', error: '#ffffff', done: '#062814', idle: '#ffffff', offline: '#ffffff' },
    bubble: '#1f1f1f',
    bubbleEdge: 'rgba(255,255,255,0.12)',
    bubbleText: 'rgba(255,255,255,0.86)',
    label: 'rgba(255,255,255,0.78)',
    labelBg: 'rgba(31,31,31,0.94)',
    labelEdge: 'rgba(255,255,255,0.10)',
    selection: 'rgba(255,255,255,0.82)',
    night: true,
    lampGlow: 'rgba(255, 210, 140, 0.10)',
    dim: 0,
  },
};

/**
 * Overlay live Cindy tokens on a base theme: page surface for corridors (so the office blends into
 * the page), and Cindy's status colours where the host provides them. Only opaque hex colours are
 * taken; anything else keeps the built-in value.
 */
export function themeWithTokens(base, tokens) {
  const t = { ...base, status: { ...base.status } };
  const hex = (v) => (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v.trim()) ? v.trim().toLowerCase() : null);
  if (hex(tokens.surface)) t.corridor = hex(tokens.surface);
  if (hex(tokens.error)) t.status.error = hex(tokens.error);
  if (hex(tokens.success)) t.status.done = hex(tokens.success);
  if (hex(tokens.info)) t.status.running = hex(tokens.info);
  if (hex(tokens.accent)) t.status.live = hex(tokens.accent); // Cindy's running orange (--status-bar-accent)
  if (hex(tokens.elevated)) t.bubble = hex(tokens.elevated);
  return t;
}

// Skin: two fair and two light-yellow tones (the owner's choice, 2026-12-08).
export const SKINS = ['#f8e0cf', '#f6d7bf', '#f3d6ab', '#edca9c'];
const HAIRS = ['#2b2525', '#4a3426', '#6b4a2f', '#a5683b', '#d8b26a', '#7c7f87', '#3b3f63', '#8b3f3f'];
const CLOTHES = ['#5b84c4', '#cf7d64', '#5c9a78', '#bf9c50', '#8a72b8', '#c46f8f', '#4f9daa', '#7a8291', '#b8735f', '#6b9455'];
const PANTS = ['#3c4252', '#4a4036', '#2f3b4a', '#55505e'];
export const HAIR_STYLES = ['short', 'bob', 'spiky', 'bun', 'long', 'cap'];
// Men and women: the hairstyle says which, and women also wear a small hair clip.
export const FEMALE_STYLES = ['bob', 'bun', 'long'];
export const HAIR_CLIP = '#e8577a';
export const ACCESSORIES = ['none', 'none', 'glasses', 'headphones', 'none', 'scarf'];

/** 'f' for the women's hairstyles, 'm' otherwise. */
export function genderOf(style) {
  return FEMALE_STYLES.includes(style) ? 'f' : 'm';
}

/** Signature looks for companions: richer, more distinct combos. */
const COMPANION_LOOKS = [
  { clothes: '#3f6fd1', trim: '#f2c14e', hair: '#2b2525', style: 'spiky', accessory: 'headphones' },
  { clothes: '#e0703f', trim: '#ffffff', hair: '#6b4a2f', style: 'bun', accessory: 'glasses' },
  { clothes: '#3f9e6f', trim: '#f6e3a1', hair: '#d8b26a', style: 'bob', accessory: 'scarf' },
  { clothes: '#9a5fc9', trim: '#ffd6f0', hair: '#3b3f63', style: 'long', accessory: 'none' },
  { clothes: '#c9475b', trim: '#ffe2c4', hair: '#4a3426', style: 'short', accessory: 'glasses' },
  { clothes: '#2f8fa3', trim: '#d8f4f7', hair: '#a5683b', style: 'cap', accessory: 'none' },
];

/** How many signature looks the buddies have. */
export const COMPANION_LOOK_COUNT = COMPANION_LOOKS.length;

function withGender(look) {
  const gender = genderOf(look.style);
  return { ...look, gender, clip: gender === 'f' ? HAIR_CLIP : null };
}

/**
 * Buddy signature look number i in skin tone s (an index into SKINS): what lookFor gives a buddy.
 * Also the looks that come with the plugin for anyone to wear (lookpresets.js).
 */
export function companionLook(i, s) {
  const base = COMPANION_LOOKS[((i % COMPANION_LOOKS.length) + COMPANION_LOOKS.length) % COMPANION_LOOKS.length];
  return withGender({ skin: SKINS[((s % SKINS.length) + SKINS.length) % SKINS.length], pants: '#2f3442', badge: true, ...base });
}

/** Deterministic appearance from an id seed. Companions get a signature look by index. */
export function lookFor(seed, kind, companionIndex = -1) {
  const r = makeRng(seed);
  const skinIndex = Math.floor(r() * SKINS.length);
  const skin = SKINS[skinIndex];
  if (kind === 'companion' && companionIndex >= 0) return companionLook(companionIndex, skinIndex);
  return withGender({
    skin,
    hair: HAIRS[Math.floor(r() * HAIRS.length)],
    style: HAIR_STYLES[Math.floor(r() * HAIR_STYLES.length)],
    clothes: CLOTHES[Math.floor(r() * CLOTHES.length)],
    trim: null,
    pants: PANTS[Math.floor(r() * PANTS.length)],
    accessory: kind === 'worker' ? 'visor' : ACCESSORIES[Math.floor(r() * ACCESSORIES.length)],
    badge: false,
  });
}

/** Mix two hex colours (t = 0 → a, 1 → b). */
export function mixHex(a, b, t) {
  const pa = parseInt(a.slice(1), 16);
  const pb = parseInt(b.slice(1), 16);
  const ch = (p, s) => (p >> s) & 255;
  const m = (s) => Math.round(ch(pa, s) + (ch(pb, s) - ch(pa, s)) * t);
  return '#' + ((1 << 24) | (m(16) << 16) | (m(8) << 8) | m(0)).toString(16).slice(1);
}

/** Desaturate + lighten/darken toward grey for offline characters. */
export function greyHex(hex, theme) {
  const p = parseInt(hex.slice(1), 16);
  const r = (p >> 16) & 255;
  const g = (p >> 8) & 255;
  const b = p & 255;
  const y = Math.round(0.3 * r + 0.59 * g + 0.11 * b);
  const target = theme && theme.night ? Math.round(y * 0.55 + 40) : Math.round(y * 0.45 + 120);
  const v = Math.max(0, Math.min(255, target));
  return '#' + ((1 << 24) | (v << 16) | (v << 8) | v).toString(16).slice(1);
}
