// Colour palettes for the office in Cindy's light and dark themes, and everyone's looks.

import { makeRng } from '../shared/util.js';

export const THEMES = {
  light: {
    name: 'light',
    outline: '#2e2c33',
    floor: '#e9e4da',
    corridor: '#f2f2ed', // Cindy --surface (light)
    wallFace: '#fbfaf6',
    wallFaceShade: '#ece8df',
    wallTop: '#c9c2b5',
    wallTrim: '#aea594',
    wallBase: '#dcd5c8',
    sky: ['#cfe3f2', '#e6f1f7'],
    carpets: ['#c6d3bd', '#dac7ba', '#c3d1dc', '#d6c5d1', '#d3cdb2', '#bdd2ce', '#d9ccb6'],
    loungeFloor: '#e3cfab',
    loungeFloorAlt: '#d7c19a',
    rugs: ['#b9cbdb', '#e0bfa9', '#c3d6b9', '#dbbfcd'],
    wood: '#b07e52',
    woodLight: '#c99a6c',
    woodDark: '#86603e',
    desk: '#e7e1d6',
    deskTop: '#f8f6f1',
    deskEdge: '#c5bbaa',
    deskLeg: '#a39784',
    metal: '#9aa3ad',
    metalDark: '#6c7480',
    screenOff: '#3b4250',
    screenBezel: '#2d323d',
    chair: '#5f6b7a',
    plant: '#679f68',
    plantDark: '#4a8150',
    pot: '#cf8a62',
    paper: '#ffffff',
    textSoft: '#6c6a73',
    shadow: 'rgba(40, 32, 20, 0.18)',
    groundShadow: 'rgba(40, 32, 20, 0.16)',
    // Error and done follow Cindy's colours. Waiting is amber, so running is blue instead of Cindy's orange: the two would look alike.
    status: { running: '#417cdd', live: '#ea6b17', awaiting: '#d98a0b', error: '#d91f37', done: '#1f9d55', idle: '#9b978f', offline: '#a7a5a0' },
    statusInk: { running: '#ffffff', awaiting: '#2e1d00', error: '#ffffff', done: '#ffffff', idle: '#ffffff', offline: '#ffffff' },
    bubble: '#fdfdf8',
    bubbleText: 'rgba(0,0,0,0.88)',
    label: 'rgba(0,0,0,0.72)',
    labelBg: 'rgba(253,253,248,0.94)',
    labelEdge: 'rgba(0,0,0,0.10)',
    areaMat: 'rgba(120,96,66,0.10)', // on the planks, which show through
    areaEdge: 'rgba(120,96,66,0.26)',
    areaInk: 'rgba(74,58,40,0.82)',
    selection: 'rgba(0,0,0,0.78)',
    night: false,
  },
  dark: {
    name: 'dark',
    outline: '#0c0c10',
    floor: '#232327',
    corridor: '#181818', // Cindy --surface (dark)
    wallFace: '#2b2b2f',
    wallFaceShade: '#262629',
    wallTop: '#3b3b41',
    wallTrim: '#4a4a52',
    wallBase: '#222226',
    sky: ['#0f1730', '#1b2546'],
    carpets: ['#323d35', '#3e3433', '#303742', '#3b3239', '#3a372e', '#2e3b3a', '#39342f'],
    loungeFloor: '#30271f',
    loungeFloorAlt: '#2a221b',
    rugs: ['#2c3d50', '#4d3a2e', '#344832', '#4a3442'],
    wood: '#6f5138',
    woodLight: '#86664a',
    woodDark: '#4d3826',
    desk: '#3a3a40',
    deskTop: '#46464d',
    deskEdge: '#2c2c31',
    deskLeg: '#26262b',
    metal: '#6c7480',
    metalDark: '#4b525c',
    screenOff: '#16191f',
    screenBezel: '#101216',
    chair: '#3a4352',
    plant: '#4b8452',
    plantDark: '#35663d',
    pot: '#9b6447',
    paper: '#e6e3d8',
    textSoft: '#a9a6b3',
    shadow: 'rgba(0, 0, 0, 0.35)',
    groundShadow: 'rgba(0, 0, 0, 0.30)',
    status: { running: '#6e9ef0', live: '#ea6b17', awaiting: '#f2b33d', error: '#f25563', done: '#2aae5b', idle: '#7f7c88', offline: '#5d5b66' },
    statusInk: { running: '#0e1830', awaiting: '#2e1d00', error: '#ffffff', done: '#062814', idle: '#ffffff', offline: '#ffffff' },
    bubble: '#1f1f1f',
    bubbleText: 'rgba(255,255,255,0.86)',
    label: 'rgba(255,255,255,0.78)',
    labelBg: 'rgba(31,31,31,0.94)',
    labelEdge: 'rgba(255,255,255,0.10)',
    areaMat: 'rgba(255,255,255,0.045)',
    areaEdge: 'rgba(255,255,255,0.13)',
    areaInk: 'rgba(255,255,255,0.72)',
    selection: 'rgba(255,255,255,0.82)',
    night: true,
  },
};

/**
 * Live Cindy tokens over a base theme: the page's surface for the corridors, so that the office blends into the page, and Cindy's status
 * colours. Only opaque hex colours are taken.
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

export const SKINS = ['#f8e0cf', '#f6d7bf', '#f3d6ab', '#edca9c'];
const HAIRS = ['#2b2525', '#4a3426', '#6b4a2f', '#a5683b', '#d8b26a', '#7c7f87', '#3b3f63', '#8b3f3f'];
const CLOTHES = ['#5b84c4', '#cf7d64', '#5c9a78', '#bf9c50', '#8a72b8', '#c46f8f', '#4f9daa', '#7a8291', '#b8735f', '#6b9455'];
const PANTS = ['#3c4252', '#4a4036', '#2f3b4a', '#55505e'];
export const HAIR_STYLES = ['short', 'bob', 'spiky', 'bun', 'long', 'cap'];
// Men and women: the hairstyle says which, and women also wear a small hair clip.
export const FEMALE_STYLES = ['bob', 'bun', 'long'];
export const HAIR_CLIP = '#e8577a';
const ACCESSORIES = ['none', 'none', 'glasses', 'headphones', 'none', 'scarf'];

/** Signature looks for companions. */
const COMPANION_LOOKS = [
  { clothes: '#3f6fd1', trim: '#f2c14e', hair: '#2b2525', style: 'spiky', accessory: 'headphones' },
  { clothes: '#e0703f', trim: '#ffffff', hair: '#6b4a2f', style: 'bun', accessory: 'glasses' },
  { clothes: '#3f9e6f', trim: '#f6e3a1', hair: '#d8b26a', style: 'bob', accessory: 'scarf' },
  { clothes: '#9a5fc9', trim: '#ffd6f0', hair: '#3b3f63', style: 'long', accessory: 'none' },
  { clothes: '#c9475b', trim: '#ffe2c4', hair: '#4a3426', style: 'short', accessory: 'glasses' },
  { clothes: '#2f8fa3', trim: '#d8f4f7', hair: '#a5683b', style: 'cap', accessory: 'none' },
];

const withClip = (look) => ({ ...look, clip: FEMALE_STYLES.includes(look.style) ? HAIR_CLIP : null });

/** Signature look `i` in skin tone `s` (an index into SKINS); also a look anyone may wear (looks/lookpresets.js). */
export function companionLook(i, s) {
  const base = COMPANION_LOOKS[((i % COMPANION_LOOKS.length) + COMPANION_LOOKS.length) % COMPANION_LOOKS.length];
  return withClip({ skin: SKINS[((s % SKINS.length) + SKINS.length) % SKINS.length], pants: '#2f3442', badge: true, ...base });
}

/** Deterministic appearance from an id seed. */
export function lookFor(seed, kind, companionIndex = -1) {
  const r = makeRng(seed);
  const skinIndex = Math.floor(r() * SKINS.length);
  const skin = SKINS[skinIndex];
  if (kind === 'companion' && companionIndex >= 0) return companionLook(companionIndex, skinIndex);
  return withClip({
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

/** Grey, for offline characters. */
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
