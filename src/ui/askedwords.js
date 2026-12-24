// What a group chat said that somebody in the office is at, where the owner looks at them: on their row of the requirements' page, and in their
// details. The logic page finds it (host/asked.js) once it is looked at; it stays in this page's memory for a while.

import { followed } from '../host/opening.js';
import { plainReply } from '../shared/util.js';
import { doneWhen, escHtml } from '../workbench/parts.js';

const KEPT = 40; // the last looked at
const AGAIN_MS = 60000; // looked for again at most this often, when there may be something newer

/** Whether what a group chat said is worth looking for: somebody who was sent there from one (office/sentwork.js), or a buddy's chat in one. */
export const fromGroup = (e) => Boolean(e && (e.sentIn ? e.sentIn.group : e.group === true));

export class AskedWords {
  /** `ask(session)`: the logic page's answer, { ok, asked }; `came(id)`: there is something new to show of that one. */
  constructor({ ask, came, now = Date.now }) {
    Object.assign(this, { ask, came, now, known: new Map() });
  }

  /**
   * What is known of one of the office, or of a buddy's chat, by its id: { busy (being looked for), asked (host/asked.js, null: not found) }.
   * Looked for when it is not known, and again when `mark` changed: it may be at something else.
   */
  of(id, mark = 0) {
    const k = this.known.get(id);
    if (!k || (!k.busy && k.mark !== mark && this.now() - k.at > AGAIN_MS)) this.look(id, mark);
    return this.known.get(id);
  }

  look(id, mark) {
    const k = { ...this.known.get(id), busy: true, mark, at: this.now() };
    this.known.delete(id); // the last looked at goes last
    this.known.set(id, k);
    while (this.known.size > KEPT) this.known.delete(this.known.keys().next().value);
    k.found = Promise.resolve(this.ask(id.replace(/^(?:task|session):/, ''))).catch(() => null).then((r) => {
      Object.assign(k, { busy: false, ...(r?.ok ? { asked: r.asked || null } : { mark: null }) }); // it failed: what is known stays, and it is looked for again
      if (this.known.get(id) === k) this.came(id);
      return k.asked || null;
    });
    return k.found;
  }

  /** What there is, once it was looked for; for somebody who wants to go there it is looked for once more when there was none. */
  async found(id, mark = 0) {
    const k = this.of(id, mark);
    return (await (k.busy || k.asked ? k.found : this.look(id, mark))) || null;
  }

  clear() {
    this.known.clear();
  }
}

/**
 * Follows the link to what the group chat said, as near to it as Cindy lets a plugin (host/asked.js); whether Cindy took it. Where the page cannot
 * follow links there is only the conversation to open.
 */
export async function followAsked(bridge, asked) {
  return typeof bridge.openLink === 'function' && followed(await bridge.openLink(asked.url));
}

/** Text of which only the first lines are seen: no empty ones among them. */
export const fewLines = (text) => text.replace(/\n\s*\n/g, '\n');

/** The words as they are shown, `k` as AskedWords has them: who said it and when, and what, in a few lines until it is pressed (`whole`). '' for none. */
export function askedHtml(k, { t, lang, attrs, whole = false }) {
  if (!k.asked) return k.busy ? `<p class="said is-busy"><small>${escHtml(t('asked_busy'))}</small></p>` : '';
  const { by, text, at } = k.asked;
  const head = [t('asked_head'), by, at && doneWhen(at, Date.now(), t, lang)].filter(Boolean).join(' · ');
  const words = plainReply(text) || t('asked_empty');
  return `<button type="button" class="said${whole ? ' is-whole' : ''}" ${attrs} aria-expanded="${whole}"><small>${escHtml(head)}</small><span>${escHtml(whole ? words : fewLines(words))}</span></button>`;
}
