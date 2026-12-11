// Sounds (owner, 2026-12-11: 「提示音（需要加个静音开关）」): someone starting to wait for you goes
// "ding", work done "ding-dong", an error "dong" — short pixel-game blips made on the spot with Web
// Audio (no audio files), quietly. Only for changes that happen while an office is open (not what is
// already so when it opens), one sound per update however many people changed, and never over and
// over. The logic page holds the one gate the pages ask before playing (SoundGate), so with the full
// page and the title-bar view both open only one of them plays; it also reads the mute switch (the
// top bar's speaker, kept in /kv as `muted`), so muting in one page silences the other at once.

export const SOUND_KINDS = ['wait', 'done', 'error'];
/** Any two sounds are at least this far apart. */
export const SOUND_GAP_MS = 8000;
/** The same sound again only after this. */
export const SOUND_REPEAT_MS = 30000;
/** A page out of sight asks this much later, so that one in sight (if any) is the one that plays. */
export const HIDDEN_CLAIM_DELAY_MS = 700;
/** How loud (the peak of the gain), on a 0–1 scale: quiet. */
export const SOUND_VOLUME = 0.05;

/**
 * The one sound for an update, from how many people changed in it ({ wait, done, error }: started
 * waiting for you, finished, failed): the most pressing first — waiting (you can do something about
 * it), then an error, then done. Null when nothing did.
 */
export function soundOf(changes) {
  const c = changes || {};
  if (c.wait > 0) return 'wait';
  if (c.error > 0) return 'error';
  if (c.done > 0) return 'done';
  return null;
}

/**
 * Whether a sound may play now: none within SOUND_GAP_MS of the last, and the same one not within
 * SOUND_REPEAT_MS. A sound let through counts as played. `now` in ms.
 */
export class SoundGate {
  constructor() {
    this.last = -Infinity;
    this.lastOf = {};
  }

  /** Whether a sound of this kind may play now, without using the gate up (allow() does). */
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
 * The notes of a sound: [{ f (Hz), at (s from its start), len (s), type (oscillator), slide (Hz
 * the pitch falls to, or none) }]. A ding is one high square note (E6); ding-dong the same note and
 * then a lower one (C6), like a doorbell; a dong one low triangle note (G3) falling to D3.
 */
export function tonesFor(kind) {
  if (kind === 'wait') return [{ f: 1318.5, at: 0, len: 0.16, type: 'square' }];
  if (kind === 'done') return [{ f: 1318.5, at: 0, len: 0.12, type: 'square' }, { f: 1046.5, at: 0.13, len: 0.24, type: 'square' }];
  if (kind === 'error') return [{ f: 196, at: 0, len: 0.28, type: 'triangle', slide: 146.8 }];
  return [];
}

/**
 * Schedule a sound in an AudioContext (from now). Each note rises in 8 ms and fades out over its
 * length, so it never clicks; a square wave is louder than a triangle for its amplitude, so it is
 * played softer.
 */
export function playTones(ctx, kind, volume = SOUND_VOLUME) {
  const t0 = ctx.currentTime + 0.01;
  for (const n of tonesFor(kind)) {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    const start = t0 + n.at;
    const end = start + n.len;
    osc.type = n.type;
    osc.frequency.setValueAtTime(n.f, start);
    if (n.slide) osc.frequency.exponentialRampToValueAtTime(n.slide, end);
    const peak = Math.max(0.0002, volume * (n.type === 'square' ? 0.55 : 1));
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
 * A page's player. Its AudioContext is made when first needed. Browsers may keep a context quiet
 * until the page has been clicked (autoplay rules): the page calls unlock() on the owner's clicks
 * and keys, and a sound asked for while the context is still asleep plays only if it wakes within a
 * second (else it is dropped: never a stale sound later). `win`: where AudioContext lives (tests).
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

  /** Play a sound now. Returns whether it was played (or will be, once the context wakes). */
  play(kind, now = Date.now()) {
    if (!SOUND_KINDS.includes(kind)) return false;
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
