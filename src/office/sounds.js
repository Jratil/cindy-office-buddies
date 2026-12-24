// Sounds made on the spot with Web Audio: short blips when someone starts to wait for you, finishes or fails while an office is open, one
// per update. The logic page holds the one gate the pages ask before playing, so that of two open pages only one plays, and reads the mute
// switch.

export const SOUND_KINDS = ['wait', 'done', 'error'];
/** Any two sounds are at least this far apart. */
export const SOUND_GAP_MS = 8000;
/** The same sound again only after this. */
export const SOUND_REPEAT_MS = 30000;
/** A page out of sight asks this much later, so that one in sight (if any) is the one that plays. */
export const HIDDEN_CLAIM_DELAY_MS = 700;
/** The peak of the gain, 0–1. */
export const SOUND_VOLUME = 0.05;

/** The one sound for an update ({ wait, done, error }: how many people changed so), the most pressing first; null when nothing did. */
export function soundOf(changes) {
  const c = changes || {};
  if (c.wait > 0) return 'wait';
  if (c.error > 0) return 'error';
  if (c.done > 0) return 'done';
  return null;
}

/** Whether a sound may play now: none within SOUND_GAP_MS of the last, and the same one not within SOUND_REPEAT_MS. */
export class SoundGate {
  constructor() {
    this.last = -Infinity;
    this.lastOf = {};
  }

  /** Whether allow() would let it through, without using the gate up. */
  wouldAllow(kind, now) {
    if (!SOUND_KINDS.includes(kind) || !Number.isFinite(now)) return false;
    if (now - this.last < SOUND_GAP_MS) return false;
    return now - (this.lastOf[kind] ?? -Infinity) >= SOUND_REPEAT_MS;
  }

  allow(kind, now) {
    if (!this.wouldAllow(kind, now)) return false;
    this.last = now;
    this.lastOf[kind] = now;
    return true;
  }
}

/**
 * The notes of a sound: [{ f (Hz), at (s from its start), len (s), type (oscillator), slide (Hz the pitch falls to, or none), soft (half as
 * loud) }]. 'beep' is the cleaning robot's, clicked: only for the click, never for something that happened, so not one of SOUND_KINDS.
 */
export function tonesFor(kind) {
  if (kind === 'wait') return [{ f: 1318.5, at: 0, len: 0.16, type: 'square' }];
  if (kind === 'done') return [{ f: 1318.5, at: 0, len: 0.12, type: 'square' }, { f: 1046.5, at: 0.13, len: 0.24, type: 'square' }];
  if (kind === 'error') return [{ f: 196, at: 0, len: 0.28, type: 'triangle', slide: 146.8 }];
  if (kind === 'beep') return [{ f: 1568, at: 0, len: 0.07, type: 'triangle', soft: true }, { f: 2093, at: 0.1, len: 0.1, type: 'triangle', soft: true }];
  return [];
}

/**
 * Each note rises in 8 ms and fades out over its length, so that it never clicks. A square wave is louder than a triangle for its
 * amplitude: played softer.
 */
export function playTones(ctx, kind) {
  const t0 = ctx.currentTime + 0.01;
  for (const n of tonesFor(kind)) {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    const start = t0 + n.at;
    const end = start + n.len;
    osc.type = n.type;
    osc.frequency.setValueAtTime(n.f, start);
    if (n.slide) osc.frequency.exponentialRampToValueAtTime(n.slide, end);
    const peak = SOUND_VOLUME * (n.type === 'square' ? 0.55 : 1) * (n.soft ? 0.5 : 1);
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(peak, start + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, end);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(start);
    osc.stop(end + 0.02);
  }
}

/**
 * A page's player. A browser may keep an AudioContext asleep until the page has been clicked (unlock()); a sound asked for meanwhile plays
 * only if it wakes within a second, never stale. `win`: where AudioContext lives (tests).
 */
export class SoundPlayer {
  constructor(win = globalThis) {
    this.win = win;
    this.ctx = null;
  }

  _context() {
    if (this.ctx) return this.ctx;
    const C = this.win && (this.win.AudioContext || this.win.webkitAudioContext);
    if (!C) return null;
    try {
      this.ctx = new C();
    } catch (_) {
      this.ctx = null;
    }
    return this.ctx;
  }

  /** The owner clicked or typed: the context may play from now on. */
  unlock() {
    const c = this._context();
    if (c && c.state === 'suspended' && typeof c.resume === 'function') c.resume().catch(() => {});
  }

  /** Whether the sound was played, or will be once the context wakes. */
  play(kind, now = Date.now()) {
    if (!tonesFor(kind).length) return false;
    const c = this._context();
    if (!c) return false;
    if (c.state !== 'suspended') {
      playTones(c, kind);
      return true;
    }
    if (typeof c.resume !== 'function') return false;
    c.resume().then(() => {
      if (Date.now() - now < 1000) playTones(c, kind);
    }, () => {});
    return true;
  }
}
