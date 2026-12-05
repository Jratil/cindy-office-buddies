// Where to put a floating card (the hover card) next to someone it must never cover.
// Pure geometry so it can be tested: every rect is { x, y, w, h } in the same pixel space.

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

/** True when two rects overlap (touching edges do not count). */
export function overlaps(a, b) {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

/**
 * Place a card of size `card` ({ w, h }) inside `bounds` (the visible area) so it never covers
 * `target` (the person plus their marker and name tag). Tries beside the target (right, left),
 * then above and below it; when none of those fit — a narrow sidebar — the card docks to the
 * top or bottom edge of the visible area, on the side away from the target, with a leader line.
 *
 * `anchor` ({ x, y }, optional) is the point the pointer aims at; defaults to the target centre.
 * Returns { side, x, y, arrow, leader } or null when even a docked card would cover the target.
 *  side    'right' | 'left' | 'above' | 'below' | 'dockTop' | 'dockBottom' (card relative to target)
 *  arrow   offset of the pointer along the card edge that faces the target
 *  leader  { x, y1, y2 } vertical line from a docked card to the target, else null
 */
export function placeCard({ bounds, card, target, anchor = null, margin = 8, gap = 10 }) {
  const cw = card.w;
  const ch = card.h;
  const t = target;
  // The pointer aims at the person themselves (anchor), not the middle of person + name tag.
  const cx = anchor ? anchor.x : t.x + t.w / 2;
  const cy = anchor ? anchor.y : t.y + t.h / 2;
  const minX = bounds.x + margin;
  const maxX = bounds.x + bounds.w - margin - cw;
  const minY = bounds.y + margin;
  const maxY = bounds.y + bounds.h - margin - ch;
  if (maxX < minX || maxY < minY) return null; // the card does not fit at all
  const rect = (c) => ({ x: c.x, y: c.y, w: cw, h: ch });
  const inside = (c) => c.x >= minX - 0.5 && c.x <= maxX + 0.5 && c.y >= minY - 0.5 && c.y <= maxY + 0.5;
  const ok = (c) => inside(c) && !overlaps(rect(c), t);

  const beside = [
    { side: 'right', x: t.x + t.w + gap, y: clamp(cy - ch / 2, minY, maxY) },
    { side: 'left', x: t.x - gap - cw, y: clamp(cy - ch / 2, minY, maxY) },
    { side: 'above', x: clamp(cx - cw / 2, minX, maxX), y: t.y - gap - ch },
    { side: 'below', x: clamp(cx - cw / 2, minX, maxX), y: t.y + t.h + gap },
  ];
  for (const c of beside) if (ok(c)) return finish(c);

  // Docked: far edge first (person in the lower half → card at the top).
  const docks = [
    { side: 'dockTop', x: clamp(cx - cw / 2, minX, maxX), y: minY },
    { side: 'dockBottom', x: clamp(cx - cw / 2, minX, maxX), y: maxY },
  ];
  if (cy <= bounds.y + bounds.h / 2) docks.reverse();
  for (const c of docks) if (!overlaps(rect(c), t)) return finish(c);
  return null;

  function finish(c) {
    const vertical = c.side === 'right' || c.side === 'left';
    const arrow = vertical ? clamp(cy - c.y, 12, ch - 12) : clamp(cx - c.x, 14, cw - 14);
    let leader = null;
    if (c.side === 'dockTop' || c.side === 'above') {
      const y1 = c.y + ch;
      if (t.y - y1 > gap + 4) leader = { x: c.x + arrow, y1: y1 + 6, y2: t.y - 2 };
    } else if (c.side === 'dockBottom' || c.side === 'below') {
      const y2 = c.y;
      if (y2 - (t.y + t.h) > gap + 4) leader = { x: c.x + arrow, y1: t.y + t.h + 2, y2: y2 - 6 };
    }
    return { side: c.side, x: Math.round(c.x), y: Math.round(c.y), arrow: Math.round(arrow), leader };
  }
}
