// Tile grid + incremental A* pathfinding.
// Searches can be paused after a node budget and resumed on a later frame, so path planning is
// spread across frames instead of spiking one frame. 4-neighbour moves, Manhattan heuristic.

export const TILE_FREE = 0;
export const TILE_BLOCKED = 1;
/** Seats and activity spots: may start or end a path, but are never walked through. */
export const TILE_GOAL_ONLY = 2;

export class TileGrid {
  constructor(w, h) {
    this.w = w;
    this.h = h;
    this.cells = new Uint8Array(w * h);
  }
  inBounds(x, y) {
    return x >= 0 && y >= 0 && x < this.w && y < this.h;
  }
  get(x, y) {
    return this.inBounds(x, y) ? this.cells[y * this.w + x] : TILE_BLOCKED;
  }
  set(x, y, v) {
    if (this.inBounds(x, y)) this.cells[y * this.w + x] = v;
  }
  fillRect(x, y, w, h, v) {
    for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) this.set(i, j, v);
  }
  isFree(x, y) {
    return this.get(x, y) === TILE_FREE;
  }
  /** Nearest free tile to (x, y) by BFS ring search; null when none within maxRadius. */
  nearestFree(x, y, maxRadius = 12) {
    if (this.isFree(x, y)) return { x, y };
    for (let r = 1; r <= maxRadius; r++) {
      for (let dy = -r; dy <= r; dy++) {
        const dx = r - Math.abs(dy);
        for (const sx of dx === 0 ? [0] : [-dx, dx]) {
          if (this.isFree(x + sx, y + dy)) return { x: x + sx, y: y + dy };
        }
      }
    }
    return null;
  }
}

// Binary min-heap over node indices keyed by f-score.
class NodeHeap {
  constructor() {
    this.items = [];
    this.keys = [];
  }
  get size() {
    return this.items.length;
  }
  push(item, key) {
    const items = this.items;
    const keys = this.keys;
    let i = items.length;
    items.push(item);
    keys.push(key);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (keys[p] <= key) break;
      items[i] = items[p];
      keys[i] = keys[p];
      i = p;
    }
    items[i] = item;
    keys[i] = key;
  }
  pop() {
    const items = this.items;
    const keys = this.keys;
    const top = items[0];
    const lastItem = items.pop();
    const lastKey = keys.pop();
    if (items.length) {
      let i = 0;
      const n = items.length;
      for (;;) {
        const l = 2 * i + 1;
        if (l >= n) break;
        const r = l + 1;
        const c = r < n && keys[r] < keys[l] ? r : l;
        if (keys[c] >= lastKey) break;
        items[i] = items[c];
        keys[i] = keys[c];
        i = c;
      }
      items[i] = lastItem;
      keys[i] = lastKey;
    }
    return top;
  }
}

const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]];
/** What a step onto a tile to keep off (`avoid`) costs: a way round up to this many tiles longer is taken instead. */
export const AVOID_COST = 40;

/**
 * Create a resumable A* search from (sx, sy) to (tx, ty).
 * Call step(budget) repeatedly; it returns 'running', 'found' or 'failed'. When found, `path`
 * holds the tiles from the first step after the start to the goal (empty if start === goal).
 * `avoid`: tile indices (y * w + x) to go round where there is a way round (never a reason to fail).
 */
export function createSearch(grid, sx, sy, tx, ty, avoid = null) {
  const w = grid.w;
  const n = grid.w * grid.h;
  const search = {
    state: 'running',
    path: null,
    expanded: 0,
    step: null,
  };
  if (!grid.inBounds(sx, sy) || !grid.inBounds(tx, ty) || grid.get(tx, ty) === TILE_BLOCKED) {
    search.state = 'failed';
    search.step = () => 'failed';
    return search;
  }
  const start = sy * w + sx;
  const goal = ty * w + tx;
  if (start === goal) {
    search.state = 'found';
    search.path = [];
    search.step = () => 'found';
    return search;
  }
  const g = new Float64Array(n).fill(Infinity);
  const came = new Int32Array(n).fill(-1);
  const closed = new Uint8Array(n);
  const open = new NodeHeap();
  const h = (i) => Math.abs((i % w) - tx) + Math.abs(((i / w) | 0) - ty);
  g[start] = 0;
  open.push(start, h(start));

  search.step = function step(budget = Infinity) {
    if (search.state !== 'running') return search.state;
    let spent = 0;
    while (open.size) {
      if (spent >= budget) return 'running';
      const cur = open.pop();
      if (closed[cur]) continue;
      closed[cur] = 1;
      spent++;
      search.expanded++;
      if (cur === goal) {
        const out = [];
        for (let i = goal; i !== start; i = came[i]) out.push({ x: i % w, y: (i / w) | 0 });
        out.reverse();
        search.path = out;
        search.state = 'found';
        return 'found';
      }
      const cx = cur % w;
      const cy = (cur / w) | 0;
      for (const [dx, dy] of DIRS) {
        const nx = cx + dx;
        const ny = cy + dy;
        if (!grid.inBounds(nx, ny)) continue;
        const ni = ny * w + nx;
        if (closed[ni]) continue;
        const cell = grid.cells[ni];
        if (cell === TILE_BLOCKED) continue;
        if (cell === TILE_GOAL_ONLY && ni !== goal) continue;
        // Small turn penalty keeps routes in tidy straight corridors.
        const prev = came[cur];
        const turning = prev >= 0 && (prev % w === cx) !== (dx === 0);
        const ng = g[cur] + 1 + (turning ? 0.05 : 0) + (avoid && avoid.has(ni) ? AVOID_COST : 0);
        if (ng < g[ni]) {
          g[ni] = ng;
          came[ni] = cur;
          open.push(ni, ng + h(ni) * 1.001);
        }
      }
    }
    search.state = 'failed';
    return 'failed';
  };
  return search;
}

/** Convenience: run a search to completion. Returns the path array or null. */
export function findPath(grid, sx, sy, tx, ty, avoid = null) {
  const s = createSearch(grid, sx, sy, tx, ty, avoid);
  s.step(Infinity);
  return s.state === 'found' ? s.path : null;
}

/**
 * Queue of path requests sharing a per-tick node budget. One search runs at a time; it may span
 * several ticks. Re-requesting for the same agent replaces its pending request.
 */
export class PathPlanner {
  constructor(grid, budgetPerTick = 600) {
    this.grid = grid;
    this.budget = budgetPerTick;
    this.queue = [];
    this.current = null;
    this.avoid = null; // tiles to go round for now (createSearch), of this grid
  }
  /** New floor plan: pending searches are dropped without a callback; callers re-plan. */
  setGrid(grid) {
    this.grid = grid;
    this.avoid = null;
    this.queue = [];
    this.current = null;
  }
  request(agentId, from, to, done) {
    this.cancel(agentId);
    this.queue.push({ agentId, from, to, done, search: null });
  }
  cancel(agentId) {
    this.queue = this.queue.filter((r) => r.agentId !== agentId);
    if (this.current && this.current.agentId === agentId) this.current = null;
  }
  pending(agentId) {
    return (this.current && this.current.agentId === agentId) || this.queue.some((r) => r.agentId === agentId);
  }
  /** Spend up to the budget; returns the number of node expansions used. */
  tick() {
    let left = this.budget;
    while (left > 0) {
      if (!this.current) {
        this.current = this.queue.shift() || null;
        if (!this.current) break;
        const { from, to } = this.current;
        this.current.search = createSearch(this.grid, from.x, from.y, to.x, to.y, this.avoid);
      }
      const req = this.current;
      const before = req.search.expanded;
      const state = req.search.step(left);
      left -= Math.max(1, req.search.expanded - before);
      if (state === 'running') break;
      this.current = null;
      if (req.done) req.done(state === 'found' ? req.search.path : null);
    }
    return this.budget - left;
  }
}
