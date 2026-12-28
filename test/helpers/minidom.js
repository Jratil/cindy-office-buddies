// Just enough of a page for the tests that drive the office on its real markup, without a browser: elements, innerHTML, the
// selectors the page uses, focus, and events that go down the tree and up again. A key or a click does what a browser does
// with it unless it was prevented. No layout: everything that shows has a box of 10 × 10 at the origin.
import fs from 'node:fs';

const VOID = new Set(['area', 'br', 'col', 'hr', 'img', 'input', 'link', 'meta', 'source', 'wbr']);
const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'" };
const decode = (s) => s.replace(/&(amp|lt|gt|quot|#39);/g, (_, n) => ENTITIES[n]);
const encode = (s) => s.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]);
const TOKEN = /<!--[\s\S]*?-->|<!doctype[^>]*>|<\/([a-zA-Z][\w-]*)\s*>|<([a-zA-Z][\w-]*)((?:\s+[^\s=>"'/]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+))?)*)\s*(\/?)>|[^<]+|</gi;
const ATTR = /([^\s=>"'/]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g;

// What a failed comparison prints of a node is the node by itself. With the tree it hangs in, it would print whole
// pages and compare them line by line, which takes more memory than a computer has.
const apart = (o, ...names) => {
  for (const name of names) Object.defineProperty(o, name, { value: o[name], writable: true, configurable: true, enumerable: false });
};

class Text {
  get nodeType() { return 3; }
  get ownerDocument() { return this.parentNode && this.parentNode.ownerDocument; }
  constructor(text) {
    this.data = text;
    this.parentNode = null;
    apart(this, 'parentNode');
  }
  get textContent() { return this.data; }
}

/** One compound selector (tag, #id, .class, [attr], [attr="v"], :hover, :focus-visible) as a test of an element. */
function compound(sel) {
  const tests = [];
  const rest = sel.replace(/\[([\w-]+)(?:(\^?)=["']?([^"'\]]*)["']?)?\]|#([\w-]+)|\.([\w-]+)|:([\w-]+)|^([a-zA-Z][\w-]*|\*)/g, (_, attr, starts, value, id, cls, pseudo, tag) => {
    if (attr) tests.push((e) => (value === undefined ? e.hasAttribute(attr) : starts ? String(e.getAttribute(attr)).startsWith(value) : e.getAttribute(attr) === value));
    else if (id) tests.push((e) => e.id === id);
    else if (cls) tests.push((e) => e.classList.contains(cls));
    else if (pseudo === 'focus-visible') tests.push((e) => e.ownerDocument.activeElement === e && e.ownerDocument.byKeyboard);
    else if (pseudo) tests.push(() => false);
    else if (tag !== '*') tests.push((e) => e.tagName === tag.toUpperCase());
    return '';
  });
  if (rest.trim()) throw new Error(`minidom: selector not known: ${sel}`);
  return (e) => tests.every((t) => t(e));
}

const SELECTORS = new Map();
/** A selector list with descendant combinators, as a test of an element. */
function selector(list) {
  if (!SELECTORS.has(list)) {
    const each = list.split(/,(?![^[]*\])/).map((one) => one.trim().split(/\s+(?![^[]*\])/).map(compound));
    SELECTORS.set(list, (el) => each.some((chain) => {
      if (!chain[chain.length - 1](el)) return false;
      let i = chain.length - 2;
      for (let up = el.parentNode; i >= 0 && up instanceof Element; up = up.parentNode) if (chain[i](up)) i--;
      return i < 0;
    }));
  }
  return SELECTORS.get(list);
}

const camel = (s) => s.replace(/-([a-z])/g, (_, c) => c.toUpperCase());
const kebab = (s) => s.replace(/[A-Z]/g, (c) => '-' + c.toLowerCase());

class Target {
  constructor() {
    this.listeners = [];
  }
  addEventListener(type, fn, opts) {
    const heard = opts && opts.once ? (ev) => {
      this.removeEventListener(type, heard);
      fn(ev);
    } : fn;
    this.listeners.push({ type, fn: heard, capture: opts === true || Boolean(opts && opts.capture) });
  }
  removeEventListener(type, fn) {
    this.listeners = this.listeners.filter((l) => l.type !== type || l.fn !== fn);
  }
}

class Element extends Target {
  constructor(doc, tag) {
    super();
    this.ownerDocument = doc;
    this.tagName = tag.toUpperCase();
    this.attrs = new Map();
    this.childNodes = [];
    this.parentNode = null;
    this.inert = false;
    this.value = '';
    this.scrollTop = 0;
    this.selected = null; // [from, to] of a field's text once select() was called
    apart(this, 'ownerDocument', 'childNodes', 'parentNode', 'listeners');
    this.style = { setProperty: (k, v) => { this.style[k] = v; }, removeProperty: (k) => { delete this.style[k]; }, getPropertyValue: (k) => this.style[k] ?? '' };
    this.dataset = new Proxy({}, {
      get: (_, k) => (typeof k === 'string' && this.attrs.has('data-' + kebab(k)) ? this.attrs.get('data-' + kebab(k)) : undefined),
      set: (_, k, v) => { this.attrs.set('data-' + kebab(k), String(v)); return true; },
      deleteProperty: (_, k) => this.attrs.delete('data-' + kebab(k)),
      ownKeys: () => [...this.attrs.keys()].filter((k) => k.startsWith('data-')).map((k) => camel(k.slice(5))),
      getOwnPropertyDescriptor: (_, k) => (this.attrs.has('data-' + kebab(k)) ? { value: this.attrs.get('data-' + kebab(k)), writable: true, enumerable: true, configurable: true } : undefined),
    });
    const list = () => (this.attrs.get('class') || '').split(/\s+/).filter(Boolean);
    const put = (a) => this.attrs.set('class', [...new Set(a)].join(' '));
    this.classList = {
      add: (...c) => put(list().concat(c)), remove: (...c) => put(list().filter((x) => !c.includes(x))), contains: (c) => list().includes(c),
      toggle: (c, on = !list().includes(c)) => { put(on ? list().concat(c) : list().filter((x) => x !== c)); return on; },
      replace: (a, b) => { if (list().includes(a)) put(list().map((x) => (x === a ? b : x))); },
    };
  }

  getAttribute(k) { return this.attrs.has(k) ? this.attrs.get(k) : null; }
  setAttribute(k, v) { this.attrs.set(k, String(v)); }
  removeAttribute(k) { this.attrs.delete(k); }
  hasAttribute(k) { return this.attrs.has(k); }
  get nodeType() { return 1; }
  get localName() { return this.tagName.toLowerCase(); }
  get attributes() { return [...this.attrs].map(([name, value]) => ({ name, value })); }
  get id() { return this.attrs.get('id') || ''; }
  set id(v) { this.attrs.set('id', String(v)); }
  get className() { return this.attrs.get('class') || ''; }
  set className(v) { this.attrs.set('class', String(v)); }
  get hidden() { return this.attrs.has('hidden'); }
  set hidden(v) { v ? this.attrs.set('hidden', '') : this.attrs.delete('hidden'); }
  get disabled() { return this.attrs.has('disabled'); }
  set disabled(v) { v ? this.attrs.set('disabled', '') : this.attrs.delete('disabled'); }
  get type() { return this.attrs.get('type') || ''; }
  set type(v) { this.attrs.set('type', String(v)); }
  get title() { return this.attrs.get('title') || ''; }
  set title(v) { this.attrs.set('title', String(v)); }
  get tabIndex() { return this.attrs.has('tabindex') ? Number(this.attrs.get('tabindex')) : /^(BUTTON|INPUT|TEXTAREA|SELECT|A|SUMMARY)$/.test(this.tagName) ? 0 : -1; }
  set tabIndex(v) { this.attrs.set('tabindex', String(v)); }

  get children() { return this.childNodes.filter((n) => n instanceof Element); }
  get textContent() { return this.childNodes.map((n) => n.textContent).join(''); }
  set textContent(v) { this._set(v === '' || v == null ? [] : [new Text(String(v))]); }
  get innerHTML() { return this.childNodes.map((n) => (n instanceof Element ? n.outerHTML : encode(n.data))).join(''); }
  set innerHTML(html) { this._set(parse(this.ownerDocument, String(html))); }
  get outerHTML() {
    const tag = this.tagName.toLowerCase();
    const attrs = [...this.attrs].map(([k, v]) => ` ${k}="${v.replace(/&/g, '&amp;').replace(/"/g, '&quot;')}"`).join('');
    return VOID.has(tag) ? `<${tag}${attrs}>` : `<${tag}${attrs}>${this.innerHTML}</${tag}>`;
  }

  _set(nodes) {
    for (const n of this.childNodes) n.parentNode = null;
    this.childNodes = [];
    this.append(...nodes);
    const doc = this.ownerDocument;
    if (doc.activeElement && !doc.activeElement.isConnected) doc.activeElement = doc.body; // the focused one is gone
  }
  append(...nodes) {
    for (const n of nodes) {
      const node = typeof n === 'string' ? new Text(n) : n;
      if (node.parentNode) node.parentNode.childNodes = node.parentNode.childNodes.filter((x) => x !== node);
      node.parentNode = this;
      this.childNodes.push(node);
    }
  }
  appendChild(n) { this.append(n); return n; }
  insertBefore(n, at) {
    this.append(n);
    if (at) this.childNodes = this.childNodes.filter((x) => x !== n).flatMap((x) => (x === at ? [n, x] : [x]));
    return n;
  }
  remove() { if (this.parentNode) this.parentNode.childNodes = this.parentNode.childNodes.filter((x) => x !== this); this.parentNode = null; }
  contains(el) { for (let n = el; n; n = n.parentNode) if (n === this) return true; return false; }
  get isConnected() { return this.ownerDocument.documentElement.contains(this); }
  matches(sel) { return selector(sel)(this); }
  closest(sel) { for (let n = this; n instanceof Element; n = n.parentNode) if (n.matches(sel)) return n; return null; }
  querySelectorAll(sel) {
    const test = selector(sel);
    const out = [];
    const walk = (el) => { for (const c of el.children) { if (test(c)) out.push(c); walk(c); } };
    walk(this);
    return out;
  }
  querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }

  /** On show: neither it nor anything around it hidden. */
  get shows() { for (let n = this; n instanceof Element; n = n.parentNode) if (n.hidden) return false; return this.isConnected; }
  /** Out of reach: in a part of the page that is inert. */
  get blocked() { for (let n = this; n instanceof Element; n = n.parentNode) if (n.inert) return true; return false; }
  getClientRects() { return this.shows ? [1] : []; }
  getBoundingClientRect() { const n = this.shows ? 10 : 0; return { left: 0, top: 0, right: n, bottom: n, width: n, height: n, x: 0, y: 0 }; }
  get offsetWidth() { return this.shows ? 10 : 0; }
  get offsetHeight() { return this.shows ? 10 : 0; }
  get clientWidth() { return 800; }
  get clientHeight() { return 600; }
  scrollIntoView() { this.ownerDocument.scrolled.push(this); }
  scrollTo() {}
  setPointerCapture() {}
  getContext() { return new Proxy({}, { get: (o, k) => (k in o ? o[k] : () => ({ width: 0 })), set: (o, k, v) => ((o[k] = v), true) }); }
  select() { this.selected = [0, this.value.length]; }
  focus() { this.ownerDocument.focusOn(this); }
  blur() { if (this.ownerDocument.activeElement === this) this.ownerDocument.focusOn(null); }
  click() { fire(this, 'click', { detail: 0 }); }
  dispatchEvent(ev) { return !fire(this, ev.type, { ...ev }).defaultPrevented; }
}

/** HTML as nodes. Nothing is fixed up: an element that is never closed holds the rest. */
function parse(doc, html) {
  const root = { childNodes: [] };
  const open = [root];
  const put = (n) => {
    const at = open[open.length - 1];
    n.parentNode = at === root ? null : at;
    at.childNodes.push(n);
  };
  for (const m of html.matchAll(TOKEN)) {
    const [token, close, tag, attrs, self] = m;
    if (close) {
      const i = open.findLastIndex((e) => e.tagName === close.toUpperCase());
      if (i > 0) open.length = i;
    } else if (tag) {
      const el = new Element(doc, tag);
      for (const [, k, a, b, c] of (attrs || '').matchAll(ATTR)) el.attrs.set(k.toLowerCase(), decode(a ?? b ?? c ?? ''));
      put(el);
      if (!self && !VOID.has(tag.toLowerCase())) open.push(el);
    } else if (!/^<!/.test(token)) put(new Text(decode(token)));
  }
  return root.childNodes;
}

/** Send an event to `target`: down the tree (capture), at it, and up again. Returns the event. */
function fire(target, type, init = {}) {
  const doc = target.ownerDocument || target;
  const ev = {
    type, target, defaultPrevented: false, stopped: false, isComposing: false, key: '', ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, relatedTarget: null, pointerType: 'mouse',
    ...init,
    preventDefault() { this.defaultPrevented = true; },
    stopPropagation() { this.stopped = true; },
    stopImmediatePropagation() { this.stopped = this.stoppedAtOnce = true; },
  };
  const path = [];
  for (let n = target; n; n = n.parentNode) path.push(n);
  if (target !== doc) path.push(doc);
  if (doc.defaultView) path.push(doc.defaultView); // (sent to the window itself: only that)
  const run = (node, capture) => { for (const l of [...node.listeners]) if (l.type === type && l.capture === capture && !ev.stoppedAtOnce) l.fn(ev); };
  for (const n of [...path].reverse()) if (!ev.stopped) run(n, true);
  for (const n of path) if (!ev.stopped) run(n, false);
  return ev;
}

/**
 * The page of src/view/office.html, put in the globals app.js reads (document, window,
 * requestAnimationFrame), with what a person does to it: click(el), press(key, { meta, … }), type(text).
 */
export function openPage() {
  const win = Object.assign(new Target(), { devicePixelRatio: 1, innerWidth: 1200, innerHeight: 800, matchMedia: () => ({ matches: false }) });
  const doc = Object.assign(new Target(), { defaultView: win, visibilityState: 'visible', byKeyboard: false, scrolled: [], hasFocus: () => true, createElement: (tag) => new Element(doc, tag), createElementNS: (_, tag) => new Element(doc, tag), createTextNode: (text) => new Text(text) });
  const html = fs.readFileSync(new URL('../../src/view/office.html', import.meta.url), 'utf8');
  doc.documentElement = parse(doc, html).find((n) => n.tagName === 'HTML');
  Object.defineProperty(doc.documentElement, 'clientWidth', { value: 1200 });
  doc.body = doc.documentElement.querySelector('body');
  doc.activeElement = doc.body;
  apart(doc, 'defaultView', 'documentElement', 'body', 'activeElement', 'scrolled', 'listeners');
  doc.querySelectorAll = (s) => doc.documentElement.querySelectorAll(s);
  doc.querySelector = (s) => doc.documentElement.querySelector(s);
  doc.getElementById = (id) => doc.querySelector(`#${id}`);
  // As in a browser, the list stays up to date with the page.
  doc.getElementsByClassName = (names) => ({ [Symbol.iterator]: () => doc.querySelectorAll('.' + names.split(' ').join('.'))[Symbol.iterator]() });
  doc.focusOn = (el) => {
    const to = el && el.shows && !el.blocked && !el.disabled && (el.tabIndex >= 0 || el.hasAttribute('tabindex')) ? el : el ? undefined : doc.body;
    const was = doc.activeElement;
    if (to === undefined || to === was) return;
    if (was && was !== doc.body) fire(was, 'focusout', { relatedTarget: to });
    doc.activeElement = to;
    if (to !== doc.body) fire(to, 'focusin', { relatedTarget: was });
  };
  Object.assign(globalThis, { document: doc, window: win, requestAnimationFrame: (cb) => setTimeout(cb, 16), KeyboardEvent: class { constructor(type, init) { Object.assign(this, { type, ...init }); } } });
  if (!globalThis.ImageData) globalThis.ImageData = class { constructor(data, w, h) { Object.assign(this, { data, width: w, height: h }); } };
  const $ = (id) => doc.getElementById(id);

  const click = (el) => {
    if (!el.shows || el.blocked) throw new Error(`minidom: #${el.id || el.className} cannot be clicked: ${el.shows ? 'inert' : 'not on show'}`);
    doc.byKeyboard = false;
    fire(el, 'pointerdown', { button: 0 });
    if (!fire(el, 'mousedown', { button: 0 }).defaultPrevented) {
      let to = el;
      while (to instanceof Element && to.tabIndex < 0 && !to.hasAttribute('tabindex')) to = to.parentNode;
      doc.focusOn(to instanceof Element ? to : null);
    }
    fire(el, 'mouseup', { button: 0 });
    if (!el.disabled) fire(el, 'click', { detail: 1 });
  };
  const field = (el) => el.tagName === 'INPUT' || el.tagName === 'TEXTAREA';
  const put = (el, text, init) => {
    const [from, to] = el.selected || [el.value.length, el.value.length];
    el.value = el.value.slice(0, from) + text + el.value.slice(to);
    el.selected = null;
    fire(el, 'input', init);
  };
  const press = (key, { meta = false, ctrl = false, alt = false, shift = false, ...init } = {}) => {
    doc.byKeyboard = true;
    const at = doc.activeElement || doc.body;
    const ev = fire(at, 'keydown', { key, metaKey: meta, ctrlKey: ctrl, altKey: alt, shiftKey: shift, ...init });
    if (ev.defaultPrevented || meta || ctrl) return ev;
    if ((key === 'Enter' || key === ' ') && at.tagName === 'BUTTON' && !at.disabled) fire(at, 'click', { detail: 0 });
    else if (Array.from(key).length === 1 && field(at)) put(at, key);
    return ev;
  };
  /** Text typed into the field with focus, a key each. */
  const type = (text) => { for (const c of text) press(c); };
  return { doc, win, $, click, press, type, fire, put };
}

/** A renderer that draws nothing, for pages that only need the office to carry on. */
export function stubRenderer() {
  const portraits = [];
  return {
    portraits, lastState: null,
    setLayout() {}, setTheme() {}, setCustomLooks() {}, invalidate() {}, drawBoardPortrait() {}, drawMeetPortrait() {}, resize: () => false,
    draw(state) { this.lastState = state; },
    drawPortrait(canvas, e) { if (e) portraits.push(e.id); },
    personRect: () => ({ x: 100, y: 100, w: 16, h: 24 }), screenPos: () => ({ x: 108, y: 112 }),
    quietBox: () => null, quietAnchor: () => null, boardBox: () => null, boardAnchor: () => null, meetBox: () => null, meetColour: () => '#5f7fa8', foldBox: () => null, foldAnchor: () => null, hitTest: () => null, labelAt: () => null, restAt: () => null, helpAt: () => null, restRects: [],
  };
}
