// Where to put the hover card so that it never covers whom it is about. Every rect is { x, y, w, h }.

const MARGIN = 8; // px between the card and the edge of the visible area
const GAP = 10; // and between the card and the person

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

export function overlaps(a, b) {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

/**
 * A card ({ w, h }) inside `bounds` (what is visible) and off `target` (the person with marker and name tag): right or left
 * of it, else above or below, else (in a narrow sidebar) docked to the top or bottom edge, away from the target. Null when
 * even that would cover it. `anchor`: the point the pointer aims at, else the middle of the target.
 *  side    'right' | 'left' | 'above' | 'below' | 'dockTop' | 'dockBottom'
 *  arrow   where the pointer is along the card's edge
 *  leader  { x, y1, y2 }: a line from a docked card to the target, else null
 */
export function placeCard({ bounds, card, target, anchor = null }) {
  const cw = card.w;
  const ch = card.h;
  const t = target;
  const cx = anchor ? anchor.x : t.x + t.w / 2;
  const cy = anchor ? anchor.y : t.y + t.h / 2;
  const minX = bounds.x + MARGIN;
  const maxX = bounds.x + bounds.w - MARGIN - cw;
  const minY = bounds.y + MARGIN;
  const maxY = bounds.y + bounds.h - MARGIN - ch;
  if (maxX < minX || maxY < minY) return null;
  const rect = (c) => ({ x: c.x, y: c.y, w: cw, h: ch });
  const inside = (c) => c.x >= minX - 0.5 && c.x <= maxX + 0.5 && c.y >= minY - 0.5 && c.y <= maxY + 0.5;
  const ok = (c) => inside(c) && !overlaps(rect(c), t);

  const beside = [
    { side: 'right', x: t.x + t.w + GAP, y: clamp(cy - ch / 2, minY, maxY) },
    { side: 'left', x: t.x - GAP - cw, y: clamp(cy - ch / 2, minY, maxY) },
    { side: 'above', x: clamp(cx - cw / 2, minX, maxX), y: t.y - GAP - ch },
    { side: 'below', x: clamp(cx - cw / 2, minX, maxX), y: t.y + t.h + GAP },
  ];
  for (const c of beside) if (ok(c)) return finish(c);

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
    if (c.side === 'dockTop') {
      const y1 = c.y + ch;
      if (t.y - y1 > GAP + 4) leader = { x: c.x + arrow, y1: y1 + 6, y2: t.y - 2 };
    } else if (c.side === 'dockBottom') {
      const y2 = c.y;
      if (y2 - (t.y + t.h) > GAP + 4) leader = { x: c.x + arrow, y1: t.y + t.h + 2, y2: y2 - 6 };
    }
    return { side: c.side, x: Math.round(c.x), y: Math.round(c.y), arrow: Math.round(arrow), leader };
  }
}
