// The buddies' pictures are most of what a snapshot of the office would weigh, some 20 KB each, and they hardly ever
// change. So a snapshot only says which they are (`pictures`). They come beside it: to a page that has none, and to all
// of them when one has changed (logic.js picturesNow). This is the page's side of it, the same for both of its bridges.

export class Pictures {
  constructor() {
    Object.assign(this, { rev: '', of: {} }); // which these are, as a snapshot says it, and each buddy's by their id
  }

  /**
   * Puts them into a snapshot, where the office looks for them (each buddy's `avatar.src`): the ones that `came` with it,
   * else the ones kept here. False when those are not the ones the snapshot means: the page has to ask for them.
   */
  into(snapshot, came = null) {
    if (snapshot.pictures === undefined) return true;
    if (came) Object.assign(this, { rev: snapshot.pictures, of: came });
    for (const c of snapshot.companions?.items || []) if (c?.avatar) c.avatar.src = this.of[c.id] || null;
    return this.rev === snapshot.pictures;
  }
}
