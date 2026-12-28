// Movements on the page. Nothing waits for them: what closes is hidden at once, and an inert picture of it leaves.
export const EASE_OUT = 'cubic-bezier(.2,.8,.2,1)';
const exit = 'cubic-bezier(.4,0,1,1)';
const shift = 'cubic-bezier(.3,0,.2,1)';
const preset = (duration, easing = EASE_OUT) => Object.freeze({ duration, easing });
export const MOTION = Object.freeze({
  veil: preset(140, 'linear'), veilOut: preset(100, 'linear'),
  window: preset(200), windowOut: preset(120, exit),
  search: preset(160), searchOut: preset(100, exit),
  searchVeil: preset(120, 'linear'), searchVeilOut: preset(90, 'linear'),
  popover: preset(130), popoverOut: preset(90, exit),
  edge: preset(150), edgeOut: preset(100, exit),
  expand: preset(170), collapse: preset(120, shift),
  tab: preset(140, shift), tabPage: preset(90), swap: preset(60, 'linear'), move: preset(160, shift),
  row: preset(140), rowOut: preset(100, exit), tip: preset(100), tipOut: preset(70, exit),
  fly: preset(300, 'cubic-bezier(.4,0,.2,1)'),
  fade: preset(100, 'linear'), fadeOut: preset(70, 'linear'), preview: preset(110),
  menuPage: preset(240, 'cubic-bezier(.32,.72,.12,1)'), settingsPage: preset(120), panelPage: preset(80, 'linear'),
  undo: Object.freeze({ ...preset(105), delay: 25, fill: 'backwards' }),
});
const active = new Map();
const leaving = new Map();
const here = { opacity: 1, transform: 'none' };
let suppressed = false;

// When the data is another one, or may not be shown any more, no picture of the previous one may stay for a single frame.
export function withoutMotion(change) {
  const previous = suppressed;
  suppressed = true;
  stopMotion();
  try { return change(); } finally { suppressed = previous; }
}

export function canMove(el, reduced = false) {
  return !suppressed && !reduced && Boolean(el) && typeof el.animate === 'function';
}

// The cleanup runs at once: a cancel event that comes later must not reset the styles of the next animation.
export function stopMotion(root) {
  for (const [el, run] of active) {
    if (!root || root === el || root.contains?.(el) || root === run.scope || root === run.owner || root.contains?.(run.owner)) run.stop();
  }
}

export function playMotion(el, frames, timing, { reduced = false, done, owner = el } = {}) {
  if (!canMove(el, reduced)) { done?.(); return null; }
  active.get(el)?.stop();
  let a;
  try { a = el.animate(frames, timing); } catch { done?.(); return null; }
  const clear = () => {
    if (active.get(el)?.animation !== a) return;
    active.delete(el);
    done?.();
  };
  const scope = owner.closest?.('.look-layer');
  active.set(el, { animation: a, owner, scope, stop() { clear(); a.cancel?.(); } });
  a.onfinish = clear;
  a.oncancel = clear;
  return a;
}

export function originIn(el, box) {
  const at = el.getBoundingClientRect();
  return `${Math.round(box.left + box.width / 2 - at.left)}px ${Math.round(box.top + box.height / 2 - at.top)}px`;
}

const measurable = (el, reduced) => canMove(el, reduced) && el.isConnected && el.ownerDocument?.defaultView?.getComputedStyle && el.getClientRects?.().length;
const styleOf = (el, pseudo) => el.ownerDocument.defaultView.getComputedStyle(el, pseudo);
const px = (n) => n + 'px';
function frame(el) {
  return { rect: el.getBoundingClientRect(), opacity: Number(styleOf(el).opacity) };
}

// Where `sample` was, as a transform of `box`. Both are measured with the transforms they have.
function relative(sample, box) {
  if (!box.width || !box.height) return here;
  const r = sample.rect;
  const x = r.left - box.left + (r.width - box.width) / 2;
  const y = r.top - box.top + (r.height - box.height) / 2;
  return { opacity: sample.opacity, transform: `translate(${x}px,${y}px) scale(${r.width / box.width},${r.height / box.height})` };
}

function take(key) {
  const old = leaving.get(key);
  if (!old) return null;
  const sample = frame(old.node);
  if (old.veil) sample.veil = Number(styleOf(old.host, '::before').opacity);
  old.remove();
  return sample;
}

function shorter(timing, fraction) {
  return fraction >= 1 ? timing : { ...timing, duration: Math.max(45, Math.round(timing.duration * fraction)) };
}

function veilMotion(layer, from, to, timing, owner) {
  const options = layer.classList?.contains('look-layer') && layer.ownerDocument?.defaultView
    ? { ...timing, pseudoElement: '::before' } : timing;
  return playMotion(layer, [{ opacity: from }, { opacity: to }], options, { owner });
}

export function windowIn(layer, dialog, { from = null, reduced = false, search = false } = {}) {
  const last = take(dialog);
  for (const old of leaving.values()) if (old.veil) old.remove();
  if (!canMove(dialog, reduced)) return null;
  active.get(dialog)?.stop();
  if (canMove(layer)) veilMotion(layer, last?.veil ?? 0, 1, search ? MOTION.searchVeil : MOTION.veil, layer);
  dialog.style.transformOrigin = from && !last ? originIn(dialog, from) : '';
  const start = last ? relative(last, dialog.getBoundingClientRect()) : {
    opacity: 0, transform: search ? 'translateY(6px) scale(.985)' : from ? 'scale(.84)' : 'translateY(6px) scale(.975)',
  };
  return playMotion(dialog, [start, here], shorter(search ? MOTION.search : MOTION.window, 1 - start.opacity),
    { done: () => { dialog.style.transformOrigin = ''; } });
}

// A copy to look at only: no address, no value of a field, no action, no focus, not the office. `scroll` collects what is
// to be scrolled once the copy has a layout.
function picture(source, scroll) {
  const doc = source.ownerDocument;
  if (source.nodeType === 3) return doc.createTextNode(source.data);
  if (source.nodeType !== 1 || source.hidden || source.matches('script,style,iframe,object,embed,video,audio,source,link,#office,input[type=file],.co-wait,.co-wait-ring,.co-wait-announcement,.co-notices-live,.co-notice[inert],.co-feedback,.mc-link-cover,.menu-page.is-leaving')) return null;
  const image = source.localName === 'img';
  const node = image ? doc.createElement('span') : doc.createElementNS(source.namespaceURI, source.localName);
  for (const { name, value } of source.attributes) {
    if (/^(class|style|viewBox|d|fill|stroke|stroke-width|stroke-linecap|stroke-linejoin|points|x|y|x1|x2|y1|y2|cx|cy|r|rx|ry|width|height|type|open|disabled|aria-pressed|aria-checked|aria-expanded|placeholder)$/.test(name) && !/url\s*\(/i.test(value)) node.setAttribute(name, value);
  }
  if (source.id && /^[a-zA-Z][a-zA-Z0-9_-]*$/.test(source.id)) node.classList.add('co-id-' + source.id);
  if (source.localName === 'input' && source.type === 'checkbox') node.checked = source.checked;
  // Only their space for rows out of sight, and for what a buddy asks permission for.
  if (source.isConnected && source.matches('.req-card,.req-done-row,.gallery-item,.look-lib-item,.search-row,.req-pick-group,.ask-preview,.mc-prose')) {
    const r = source.getBoundingClientRect();
    const view = source.closest('.look-body,.search-body,.req-picker-rows,.sidepanel');
    const bounds = view?.getBoundingClientRect();
    if (source.matches('.ask-preview,.mc-prose') || (bounds && (r.bottom <= bounds.top || r.top >= bounds.bottom))) {
      node.style.height = px(source.offsetHeight);
      return node;
    }
  }
  if (source.dataset.side === 'above' || source.dataset.side === 'below') node.dataset.side = source.dataset.side;
  if (image) {
    Object.assign(node.style, { display: 'block', width: px(source.offsetWidth), height: px(source.offsetHeight) });
  } else if (source.localName === 'canvas' && source.width && source.height && (source.getClientRects().length || !source.isConnected)) {
    node.getContext('2d')?.drawImage(source, 0, 0);
  } else if (!source.matches('textarea,[contenteditable]')) {
    for (const child of source.childNodes) {
      const copy = picture(child, scroll);
      if (copy) node.append(copy);
    }
  }
  if (source.matches('.look-body,.menu,.sidepanel,.search-body,.req-picker-rows,.req-pop-list,.report-stage,.search-settings,[data-mc-scroll]') && (source.scrollTop || source.scrollLeft)) {
    scroll.push([node, source.scrollTop, source.scrollLeft]);
  }
  return node;
}

// The picture of something on its way out, in the page itself, outside of everything that listens to clicks.
function snapshot(el, { layer, clip, owner = el, key = el, reduced = false, before, under = false } = {}) {
  if (!canMove(el, reduced) || (!before && !measurable(el, false))) return null;
  const sample = before || frame(el);
  const r = sample.rect;
  if (!r.width || !r.height || sample.opacity <= 0) return null;
  const doc = el.ownerDocument;
  const host = doc.createElement('div');
  const scroll = [];
  try {
    const node = picture(el, scroll);
    if (!node) return null;
    host.className = 'co-copy';
    host.inert = true;
    host.setAttribute('aria-hidden', 'true');
    if (layer) host.classList.add(...layer.classList);
    else {
      const dialog = owner.closest?.('.look-layer');
      const z = el.isConnected ? parseInt(styleOf(el).zIndex, 10) : 0;
      host.style.zIndex = String(dialog ? 41 : z || 12);
      if (dialog?.classList.contains('search-layer')) host.classList.add('co-search-copy');
    }
    if (clip) {
      const c = clip.getBoundingClientRect();
      host.style.clipPath = `inset(${c.top}px calc(100% - ${c.right}px) calc(100% - ${c.bottom}px) ${c.left}px)`;
    }
    Object.assign(node.style, { position: 'absolute', inset: 'auto', margin: '0', left: px(r.left), top: px(r.top),
      width: px(r.width), height: px(r.height), maxWidth: 'none', maxHeight: 'none', minWidth: '0',
      transformOrigin: 'center', transform: 'none', translate: 'none', scale: 'none', opacity: String(sample.opacity) });
    host.append(node);
    leaving.get(key)?.remove();
    // `under`: over the paper of the window, below the rows that close the gap.
    const stack = under && owner.closest('.look-layer');
    if (stack) {
      host.style.zIndex = '1';
      stack.append(host);
    } else doc.body.append(host);
    for (const [copy, top, left] of scroll) { copy.scrollTop = top; copy.scrollLeft = left; }
    const remove = () => {
      if (leaving.get(key)?.host !== host) return;
      leaving.delete(key);
      host.remove();
      active.get(host)?.stop();
      active.get(node)?.stop();
    };
    const ghost = { node, host, owner, remove, sample, veil: Boolean(layer) };
    leaving.set(key, ghost);
    return ghost;
  } catch {
    host.remove();
    return null;
  }
}

function depart(ghost, end, timing, start = {}) {
  if (!ghost) return;
  const { node, owner, remove, sample } = ghost;
  playMotion(node, [{ ...here, opacity: sample.opacity, ...start }, end], { ...shorter(timing, sample.opacity), fill: 'forwards' }, { owner, done: remove });
}

export function windowOut(layer, dialog, reduced = false, search = false) {
  const sample = measurable(dialog, reduced) && frame(dialog);
  const veil = sample && Number(styleOf(layer, '::before').opacity);
  stopMotion(layer);
  if (!sample || !sample.opacity) return;
  const box = dialog.getBoundingClientRect();
  const ghost = snapshot(dialog, { layer, owner: layer, before: { rect: box, opacity: sample.opacity } });
  if (!ghost) return;
  const how = shorter(search ? MOTION.searchVeilOut : MOTION.veilOut, sample.opacity);
  veilMotion(ghost.host, veil, 0, { ...how, fill: 'forwards' }, layer);
  depart(ghost, { opacity: 0, transform: search ? 'translateY(4px) scale(.985)' : 'translateY(4px) scale(.975)' },
    search ? MOTION.searchOut : MOTION.windowOut, relative(sample, box));
}

export function appear(el, transform, timing, reduced, key = el, opacity = 0) {
  const last = take(key);
  if (!canMove(el, reduced)) return null;
  active.get(el)?.stop();
  const start = last ? relative(last, el.getBoundingClientRect()) : { opacity, transform };
  return playMotion(el, [start, here], shorter(timing, last ? 1 - start.opacity : 1));
}

export function disappear(el, transform, timing, reduced, options = {}) {
  const ghost = snapshot(el, { reduced, ...options });
  if (!ghost) return;
  active.get(el)?.stop();
  depart(ghost, { opacity: 0, transform }, timing);
}

export function popIn(el, { origin = null, dx = 0, dy = -4, reduced = false } = {}) {
  if (!canMove(el, reduced)) return null;
  if (origin) el.style.transformOrigin = origin;
  return appear(el, `translate(${dx}px, ${dy}px) scale(.97)`, MOTION.popover, reduced);
}

export function popOut(el, reduced, dx = 0, dy = -4) {
  disappear(el, `translate(${dx}px, ${dy}px) scale(.98)`, MOTION.popoverOut, reduced);
}

export function edgeIn(el, { reduced = false, right = false } = {}) {
  if (!canMove(el, reduced)) return null;
  const last = take(el);
  const start = last ? relative(last, el.getBoundingClientRect()) : { transform: `translateX(${right ? '' : '-'}100%)` };
  return playMotion(el, [start, { transform: 'none' }], MOTION.edge);
}

export function edgeOut(el, reduced, right = false) {
  depart(snapshot(el, { reduced }), { transform: `translateX(${right ? '' : '-'}100%)`, opacity: 1 }, MOTION.edgeOut);
}

/** What closes goes into `to`, a button elsewhere: its picture gets smaller on the way there. */
export function flyInto(el, to, reduced) {
  const ghost = snapshot(el, { reduced });
  if (!ghost) return;
  const [a, b] = [ghost.sample.rect, to.getBoundingClientRect()];
  const [x, y] = [b.left + b.width / 2 - a.left - a.width / 2, b.top + b.height / 2 - a.top - a.height / 2];
  depart(ghost, { opacity: 0.2, transform: `translate(${Math.round(x)}px, ${Math.round(y)}px) scale(.08)` }, MOTION.fly);
}

/** `el` is in another place now: it glides there from `was`, its box before. */
export function glide(el, was, reduced) {
  const now = el.getBoundingClientRect();
  const [x, y] = [was.left - now.left, was.top - now.top];
  if (x || y) playMotion(el, [{ transform: `translate(${x}px, ${y}px)` }, { transform: 'none' }], MOTION.move, { reduced });
}

export function expandIn(el, { reduced = false, from = 0 } = {}) {
  if (!canMove(el, reduced)) return null;
  active.get(el)?.stop();
  const h = el.getBoundingClientRect().height;
  if (!(h > 0)) return null;
  const was = el.style.overflow;
  el.style.overflow = 'clip';
  return playMotion(el, [{ height: px(from), opacity: 0 }, { height: px(Math.round(h)), opacity: 1 }], MOTION.expand,
    { done: () => { el.style.overflow = was || ''; } });
}

// Other content in the same place, which leaves as pictures: called before the change, it returns what to call after it.
export function swapContent(root, items, reduced, kind = 'tabs') {
  if (!measurable(root, reduced)) return null;
  const panel = kind === 'panel';
  const old = items().filter(el => el.getClientRects().length);
  const skip = old.length && Number(styleOf(old[0]).opacity) < .15;
  for (const ghost of leaving.values()) if (ghost.owner === root) ghost.remove();
  const ghosts = skip ? [] : old.map(el => snapshot(el, { owner: root, clip: root, key: el }));
  for (const el of old) active.get(el)?.stop();
  return () => {
    const current = items().filter(el => el.getClientRects().length);
    for (const el of current) {
      if (!old.includes(el)) leaving.get(el)?.remove();
    }
    if (skip) return;
    for (const ghost of ghosts) depart(ghost, { opacity: 0, transform: 'none' }, MOTION.swap);
    for (const el of current) {
      playMotion(el, [{ opacity: 0, transform: 'none' }, here], { ...(panel ? MOTION.panelPage : MOTION.tabPage), delay: panel ? 40 : 50, fill: 'backwards' });
    }
  };
}

/** A place on the screen as a menu's own `left` and `top` have it: they count from what the menu lies in, which for a fixed one is the window. */
function placesOf(menu) {
  const r = menu.getBoundingClientRect();
  const [x, y] = menu.offsetParent ? [r.left - menu.offsetLeft, r.top - menu.offsetTop] : [0, 0];
  return (at) => ({ left: px(at.left - x), top: px(at.top - y), width: px(at.width), height: px(at.height) });
}

// A menu whose contents change takes its new size and place. Its .menu-page has the new size from the start, so that no list in it is
// squeezed, and shows a scrollbar, on the way. Called before the change, it returns what to call after it.
export function fitMenu(menu, reduced, timing = MOTION.tab) {
  if (!measurable(menu, reduced)) return null;
  const from = menu.getBoundingClientRect();
  active.get(menu)?.stop();
  return () => {
    const page = menu.querySelector('.menu-page');
    const to = menu.getBoundingClientRect();
    if (['left', 'top', 'width', 'height'].every((k) => Math.abs(from[k] - to[k]) < 1)) return;
    const place = placesOf(menu);
    page.style.height = px(page.offsetHeight);
    menu.classList.add('is-fitting');
    playMotion(menu, [place(from), place(to)], timing, { done: () => {
      page.style.height = '';
      menu.classList.remove('is-fitting');
    } });
  };
}

// A menu shows another of its tabs: what `list` had leaves a little to one side, what it has now comes in from the other (`dir` 1: from the
// right), the light of the tab (its ::before) goes over to the new one, and the menu takes its new size. `tab()`: the one that is on. Called
// before the change, it returns what to call after it.
export function turnTab(menu, list, tab, dir, reduced) {
  const fit = fitMenu(menu, reduced);
  if (!fit) return null;
  const was = tab()?.getBoundingClientRect().left;
  const scroll = [];
  const old = picture(list, scroll);
  // In the menu itself, whose styles are its own.
  if (old) Object.assign(old.style, { position: 'absolute', left: px(list.offsetLeft), top: px(list.offsetTop), width: px(list.offsetWidth), height: px(list.offsetHeight), pointerEvents: 'none' });
  return () => {
    fit();
    if (old) {
      menu.append(old);
      for (const [copy, y, x] of scroll) { copy.scrollTop = y; copy.scrollLeft = x; }
      playMotion(old, [here, { opacity: 0, transform: `translateX(${-dir * 14}px)` }], { ...MOTION.fadeOut, fill: 'forwards' }, { owner: menu, done: () => old.remove() });
    }
    playMotion(list, [{ opacity: 0, transform: `translateX(${dir * 14}px)` }, here], { ...MOTION.tab, delay: 40, fill: 'backwards' }, { owner: menu });
    const on = tab();
    const by = on ? was - on.getBoundingClientRect().left : 0;
    if (by) playMotion(on, [{ transform: `translateX(${by}px)` }, { transform: 'none' }], { ...MOTION.tab, pseudoElement: '::before' }, { owner: menu });
  };
}

const turns = new WeakMap(); // menu → the turn under way: { old (the picture of the page that leaves), back }
const shiftOf = (el) => Number(/^matrix\((?:[^,]+,){4}([^,]+)/.exec(styleOf(el).transform)?.[1]) || 0;

// A menu goes on to a page further in, or `back` to the one before it. What it shows is one .menu-page. The page further in lies over the
// other: it comes in from the right and leaves to there, while the menu takes its new size and place. Called before the change, it returns
// what to call after it. Turned round on the way, both go back from where they are.
export function turnPage(menu, back, reduced) {
  const page = menu.querySelector('.menu-page');
  if (!page || !measurable(menu, reduced)) return null;
  const from = menu.getBoundingClientRect();
  const top = page.offsetTop - menu.scrollTop;
  const wide = page.offsetWidth;
  const last = turns.get(menu);
  const left = shiftOf(page);
  const met = last && last.back !== back ? shiftOf(last.old) : null;
  active.get(menu)?.stop();
  const scroll = [];
  const old = picture(page, scroll);
  if (!old) return null;
  return () => {
    const next = menu.querySelector('.menu-page');
    const to = menu.getBoundingClientRect();
    const [over, under] = back ? [old, next] : [next, old];
    const far = Math.max(from.width, to.width);
    const tall = px(Math.max(from.height, to.height));
    const turn = { old, back };
    // With a list of its own that scrolls it is no taller than that.
    Object.assign(old.style, { left: px(page.offsetLeft), top: px(top + menu.scrollTop), width: px(wide), minHeight: tall, ...(scroll.length ? { maxHeight: tall } : {}) });
    old.classList.add('is-leaving');
    old.inert = true;
    old.setAttribute('aria-hidden', 'true');
    const box = placesOf(menu);
    next.style.width = px(next.offsetWidth);
    if (next.querySelector('.req-pop-list')) next.style.height = px(next.offsetHeight); // or its list is squeezed on the way
    menu.classList.add('is-turning');
    over.classList.add('is-over');
    menu.append(old);
    for (const [copy, y, x] of scroll) { copy.scrollTop = y; copy.scrollLeft = x; }
    turns.set(menu, turn);
    const how = (el) => (el === old ? { ...MOTION.menuPage, fill: 'forwards' } : MOTION.menuPage);
    const x = (n) => `translateX(${Math.round(n)}px)`;
    const aside = -far / 4; // how far the page below makes way
    const done = () => {
      if (turns.get(menu) !== turn) return;
      turns.delete(menu);
      for (const el of [over, under]) active.get(el)?.stop();
      old.remove();
      Object.assign(next.style, { width: '', height: '' });
      next.classList.remove('is-over');
      menu.classList.remove('is-turning');
    };
    playMotion(over, [{ transform: x(back ? left : met ?? far) }, { transform: x(back ? far : 0) }], how(over), { owner: menu });
    playMotion(under, [{ transform: x(back ? met ?? aside : left), opacity: back ? .4 : 1 }, { transform: x(back ? 0 : aside), opacity: back ? 1 : .4 }], how(under), { owner: menu });
    playMotion(menu, [box(from), box(to)], how(menu), { done });
  };
}

// While its height changes a box is clipped, not `hidden`: a field in it that gets the focus would scroll that.

// A box whose contents become others: it grows or shrinks to its new height while they clear. Called before the change, it returns what to
// call after it; `parts()`: what is new in it.
export function reshape(box, reduced, parts) {
  if (!canMove(box, reduced) || !box.offsetHeight) return null;
  const from = box.getBoundingClientRect().height;
  active.get(box)?.stop();
  return () => {
    const to = box.getBoundingClientRect().height;
    const { overflow } = box.style;
    box.style.overflow = 'clip';
    playMotion(box, [{ height: px(from) }, { height: px(to) }], MOTION.expand, { done: () => { box.style.overflow = overflow; } });
    for (const el of parts()) playMotion(el, [{ opacity: 0 }, { opacity: 1 }], MOTION.fade, { owner: box });
  };
}

// A part that opens or closes in place: called before the change, it returns what to call after it.
export function foldPart(box, opening, reduced) {
  if (!canMove(box, reduced) || !box.offsetHeight) return null;
  const from = box.offsetHeight;
  const old = !opening && snapshot(box, { clip: box.closest('.look-body'), key: box });
  if (opening) leaving.get(box)?.remove();
  active.get(box)?.stop();
  return () => {
    const to = box.offsetHeight;
    const timing = opening ? MOTION.expand : MOTION.collapse;
    const overflow = box.style.overflow;
    box.style.overflow = 'clip';
    playMotion(box, [{ height: px(from) }, { height: px(to) }], timing,
      { done: () => { box.style.overflow = overflow; } });
    const child = box.matches('details') ? box.querySelector('.look-manual-body') : box.children[0];
    if (child) playMotion(child, [{ opacity: 0 }, { opacity: 1 }], opening ? MOTION.fade :
      { duration: 55, delay: 65, easing: 'linear', fill: 'backwards' });
    if (old) depart(old, { clipPath: `inset(0 0 ${Math.max(0, from - to)}px 0)`, opacity: 0 }, timing, { clipPath: 'inset(0)' });
  };
}

// Rows that come, go and move up: called before they are made again, it returns what to call after it. Only the places of
// those in sight are read; one that is gone is copied from the element that was there. `paced`: the cards whose own height changes
// along with it (reshape), known by then.
export function rowMotion(root, selector, keyOf, reduced, kind = 'list', paced = null) {
  if (!canMove(root, reduced)) return null;
  const clip = root.closest('.look-body,.search-body') || root;
  if (!measurable(clip, false)) return null;
  const viewport = clip.getBoundingClientRect();
  const scroll = clip.scrollTop;
  const rows = () => new Map([...root.querySelectorAll(selector)].map(el => [keyOf(el), el]));
  const parent = el => el.closest('.req-card')?.dataset.req;
  const old = rows();
  const visible = r => r.height && r.bottom > viewport.top && r.top < viewport.bottom;
  const before = new Map();
  for (const [key, el] of old) {
    const rect = el.getBoundingClientRect();
    if (visible(rect)) before.set(key, { rect, card: parent(el), opacity: Number(styleOf(el).opacity) });
  }
  const search = kind === 'search';
  const id = key => root.id + ':' + key;
  return () => {
    const next = rows();
    if (Math.abs(scroll - clip.scrollTop) >= viewport.height) return;
    const changes = [];
    // A movement still under way is in the old places already: it ends before the new ones are measured.
    const keys = [...next.keys()];
    if (keys.length !== old.size || [...old.keys()].some((key, i) => keys[i] !== key) || kind === 'expire') {
      for (const el of next.values()) active.get(el)?.stop();
    }
    const moved = new Map();
    for (const [key, el] of next) {
      const r = el.getBoundingClientRect();
      if (!visible(r)) continue;
      const was = before.get(key);
      const card = parent(el);
      if (!was) {
        if (!old.has(key) && (!card || el.matches('.req-card') || old.has(card))) changes.push({ el, key });
        continue;
      }
      let dx = was.rect.left - r.left;
      let dy = was.rect.top - r.top + scroll - clip.scrollTop;
      if (el.matches('.req-card')) moved.set(card, { dx, dy });
      else if (moved.has(card)) { dx -= moved.get(card).dx; dy -= moved.get(card).dy; }
      if ((Math.abs(dx) > .5 || Math.abs(dy) > .5) && Math.abs(dy) < viewport.height) changes.push({ el, key, dx, dy });
    }
    if (changes.length > 45 || before.size > 60) return;
    // What is folded away is gone at once: the rows below come into its very place, and both could be read over each other.
    for (const [key, sample] of kind === 'fold' ? [] : before) {
      if (next.has(key)) continue;
      const el = old.get(key);
      if (sample.card && key !== sample.card && !next.has(sample.card)) continue;
      const under = el.matches('.req-card,.req-done-row,.gallery-item,.look-lib-item');
      const ghost = snapshot(el, { owner: root, clip, key: id(key), before: sample, under });
      const done = kind === 'accept' && el.matches('.req-card');
      if (ghost && done) {
        // 「撤销」 stands where the first card's head was.
        const head = ghost.node.querySelector('.req-card-head');
        if (head) playMotion(head, [{ opacity: 1 }, { opacity: 0 }], { duration: MOTION.undo.delay, fill: 'forwards' }, { owner: root });
      }
      const transform = search ? 'translateY(-4px)' : done ? 'translate(8px,-2px) scale(.985)' : kind === 'unaccept' || kind === 'again' ? 'translateX(-8px) scale(.99)' : 'scale(.975)';
      depart(ghost, { opacity: 0, transform }, search ? MOTION.popoverOut : MOTION.rowOut);
    }
    for (const { el, key, dx, dy } of changes) {
      if (dx === undefined) appear(el, 'translateY(5px) scale(.99)', MOTION.row, false, id(key));
      // One that opens or closes inside a card pushes those below it along with the card's edge.
      else playMotion(el, [{ transform: `translate(${dx}px,${dy}px)` }, { transform: 'none' }], search ? MOTION.tab : kind === 'member' || paced?.size ? MOTION.expand : MOTION.move);
    }
  };
}

export function toggleSurface(el, show, reduced, transform = 'translateY(-4px)', enter = MOTION.popover, leave = MOTION.popoverOut) {
  if (el.hidden !== Boolean(show)) return;
  if (!show) disappear(el, transform, leave, reduced);
  el.hidden = !show;
  if (show) appear(el, transform, enter, reduced);
}

export function statusText(el, text, reduced) {
  if (el.textContent === text) return;
  if (!text) disappear(el, 'none', MOTION.fadeOut, reduced);
  el.textContent = text;
  if (text) appear(el, 'translateY(3px)', MOTION.tip, reduced);
}

// The window takes another size at once (`change`). Grown, it opens out of the place it had. Made smaller, a picture of the
// large one closes on the new place and only then gives way: two texts over each other are none.
export function resizeWindow(layer, dialog, change, { grows = false, reduced = false } = {}) {
  stopMotion(layer);
  const from = measurable(dialog, reduced) && dialog.getBoundingClientRect();
  const old = from && !grows && snapshot(dialog, { layer, owner: layer });
  change();
  if (!from || !(grows || old)) return;
  const to = dialog.getBoundingClientRect();
  const [small, large] = grows ? [from, to] : [to, from];
  const shut = {
    opacity: grows ? .7 : 0, transform: `translate(${px(small.left - large.left)},${px(small.top - large.top)})`,
    clipPath: `inset(0 ${px(large.width - small.width)} ${px(large.height - small.height)} 0 round 14px)`,
  };
  const open = { ...here, clipPath: 'inset(0 round 14px)' };
  if (grows) {
    veilMotion(layer, 0, 1, MOTION.veil, layer);
    playMotion(dialog, [shut, open], MOTION.expand);
  } else {
    veilMotion(old.host, 1, 0, { ...MOTION.veilOut, fill: 'forwards' }, layer);
    playMotion(old.node, [open, { ...shut, opacity: 1, offset: .7 }, shut], { ...MOTION.collapse, fill: 'forwards' }, { owner: layer, done: old.remove });
  }
}
