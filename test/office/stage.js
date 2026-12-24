// For tests that draw: canvases without a DOM, and a clock that stands still.

export class FakeImageData {
  constructor(data, width, height) {
    Object.assign(this, { data, width, height });
  }
}

/** What is called and what is set on its 2D context goes to called() and set(). */
export class TestCanvas {
  constructor(width = 0, height = 0) {
    Object.assign(this, { width, height, style: {}, ops: [] });
  }
  /** `now`: the context's properties as they are set. */
  called(op, args, now) {}
  set(name, value) {}
  widthOf(text) {
    return String(text).length * 6;
  }
  getContext() {
    if (!this.ctx) {
      this.ctx = new Proxy({}, {
        get: (t, k) => (k === 'canvas' ? this : k === 'measureText' ? (s) => ({ width: this.widthOf(s) }) : k in t ? t[k] : (...args) => this.called(String(k), args, t)),
        set: (t, k, v) => {
          t[k] = v;
          this.set(String(k), v);
          return true;
        },
      });
    }
    return this.ctx;
  }
}

/** The canvases the renderer makes for itself are of this kind too. */
export function drawOn(Canvas) {
  globalThis.OffscreenCanvas = Canvas;
  globalThis.ImageData = FakeImageData;
}

/** `fn` with the clock at `when` (ms): the windows of the office read the time themselves. */
export function onClock(when, fn) {
  const RealDate = Date;
  globalThis.Date = class extends RealDate {
    constructor(...a) {
      super(...(a.length ? a : [when]));
    }
    static now() {
      return when;
    }
  };
  try {
    return fn();
  } finally {
    globalThis.Date = RealDate;
  }
}
