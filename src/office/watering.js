// Now and then somebody on a break waters the plants at the ends of the desk rows: with the can from the garden corner (office/corners.js),
// or one from beside a water cooler, one plant or two; then the can goes back, and they to their break. One person at a time. Only for the
// eye: work comes first, and the can is simply back in its place then.

import { hashStr, makeRng } from '../shared/util.js';

/** Between one round and the next (ms): from, and up to this much more. */
export const WATER_GAP_MS = 150000;
export const WATER_GAP_SPAN_MS = 210000;
/** Nobody free, or nothing to water: looked again after this (ms). */
const AGAIN_MS = 20000;
/** Taking the can, or putting it back, and watering one plant (ms). */
const TAKE_MS = 800;
export const WATER_MS = 5500;
/** Longer than this (ms) and it is given up. */
const LIMIT_MS = 120000;

export class Watering {
  constructor(office) {
    this.office = office;
    this.rng = makeRng(hashStr('watering'));
    this.who = null; // the id of whoever is at it (their `chore`)
    this.nextAt = (office.now || 0) + WATER_GAP_MS / 2 + this.rng() * WATER_GAP_SPAN_MS;
  }

  tick(now) {
    const o = this.office;
    if (this.who) {
      const a = o.actors.get(this.who);
      if (a && a.chore) return;
      this.who = null;
      this.nextAt = now + WATER_GAP_MS + this.rng() * WATER_GAP_SPAN_MS;
      return;
    }
    if (now < this.nextAt || o.reduced || !o.routines || o.settling()) return;
    this.nextAt = now + AGAIN_MS;
    const from = this._can();
    if (!from) return;
    const plants = this._plants(1 + Math.floor(this.rng() * 2));
    const free = plants.length ? [...o.actors.values()].filter((a) => a.mode === 'activity' && a.entity && a.entity.status === 'idle' && !a.cup && o._offFree(a)) : [];
    if (!free.length) return;
    const a = free[Math.floor(this.rng() * free.length)];
    this.who = a.id;
    a.chore = { phase: 'fetch', since: now, at: 0, garden: from.garden, plants };
    this._goto(a, from);
  }

  /** The garden's own can is not in its place: somebody has it. */
  get canOut() {
    const a = this.who ? this.office.actors.get(this.who) : null;
    return Boolean(a && a.carry === 'can' && a.chore && a.chore.garden);
  }

  /** Where the can is taken from and brought back to: beside the garden's, or beside a cooler. Null without either. */
  _can() {
    const L = this.office.layout;
    const garden = (L.corners || []).find((c) => c.can);
    const at = garden ? garden.can : L.furniture.find((f) => f.type === 'waterCooler');
    const stand = at ? this._beside(at) : null;
    return stand ? { ...stand, garden: Boolean(garden) } : null;
  }

  /** Open floor to the right or left of a tile, and the way to face it from there; null without. */
  _beside(t) {
    const { grid } = this.office.layout;
    const right = grid.isFree(t.x + 1, t.y);
    return right || grid.isFree(t.x - 1, t.y) ? { x: t.x + (right ? 1 : -1), y: t.y, facing: right ? 'left' : 'right' } : null;
  }

  /**
   * `n` plants at the ends of desk rows, or where the areas have no room for any, by the front door and along the walls: any one of them,
   * then the nearest to it. Where to stand for each.
   */
  _plants(n) {
    const plants = this.office.layout.furniture.filter((f) => f.type === 'plant' || f.type === 'plantTall');
    const ends = plants.filter((f) => f.lounge === 'pantry');
    const all = (ends.length ? ends : plants.filter((f) => !f.lounge && !f.me && !f.meet && !f.teamId)).map((f) => this._beside(f)).filter(Boolean);
    if (!all.length) return [];
    const first = all[Math.floor(this.rng() * all.length)];
    const far = (p) => Math.abs(p.x - first.x) + Math.abs(p.y - first.y);
    return all.sort((p, q) => far(p) - far(q)).slice(0, n);
  }

  _goto(a, to) {
    this.office._goto(a, { kind: 'chore', x: to.x, y: to.y, facing: to.facing });
  }

  /** Given up, or done: true to false, so that whoever it was goes on with what they would do. */
  end(a) {
    a.chore = null;
    if (a.carry === 'can') a.carry = null;
    if (a.target && a.target.kind === 'chore') {
      a.target = null;
      a.path = null;
    }
    return false;
  }

  /** One tick of whoever is at it; false when it is over. */
  step(a, now) {
    const o = this.office;
    const job = a.chore;
    if (now - job.since > LIMIT_MS || !a.target || a.target.kind !== 'chore') return this.end(a); // too long, or needed elsewhere
    if (a.mode === 'walking') {
      o._walk(a);
      return true;
    }
    if (a.mode === 'waiting') return true; // its way is being looked for
    if (!job.at) {
      // Just there.
      job.at = now;
      if (job.phase === 'pour') Object.assign(a, { mode: 'activity', activity: 'water', activityUntil: now + WATER_MS });
      return true;
    }
    if (now - job.at < (job.phase === 'pour' ? WATER_MS : TAKE_MS)) return true;
    job.at = 0;
    a.activity = null;
    if (job.phase === 'back') return this.end(a);
    a.carry = 'can';
    const plant = job.plants.shift();
    const to = plant || this._can();
    if (!to) return this.end(a);
    job.phase = plant ? 'pour' : 'back';
    this._goto(a, to);
    return true;
  }
}
