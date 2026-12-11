// Makes the data of the buddies' looks that come with the plugin (src/lookpresets.js, between the
// <buddy-look-data> marks): the six signature looks the office draws its buddies in, all 28 poses
// painted by the office's own code, kept like a saved look. Run it after changing how people are
// drawn (test/lookpresets.test.js fails until then):
//
//   node scripts/presets.mjs

import fs from 'node:fs';
import path from 'node:path';
import { companionLook } from '../src/palette.js';
import { paintCharacter } from '../src/sprites.js';
import { SLOTS } from '../src/custom.js';
import { encodeLook } from '../src/customstore.js';
import { BUDDY_LOOKS } from '../src/lookpresets.js';

const file = path.resolve(import.meta.dirname, '..', 'src', 'lookpresets.js');
const START = '// <buddy-look-data> made by scripts/presets.mjs; do not edit by hand\n';
const END = '// </buddy-look-data>';

/**
 * A buddy look's 28 pictures as the office paints them (as the template does: no hat, no coat, the
 * sofa's gestures and closed eyes as their slots ask), not outlined. buddy: [look, skin tone].
 */
export function buddyFrames(buddy) {
  const look = companionLook(buddy[0], buddy[1]);
  return SLOTS.map((s) => paintCharacter(look, s.pose, s.facing, s.frame, { gesture: s.gesture, eyes: s.eyes }));
}

/** The data block: one stored look per buddy look, in BUDDY_LOOKS order. */
export async function buddyLookData() {
  const lines = [];
  for (const b of BUDDY_LOOKS) {
    const look = await encodeLook(buddyFrames(b.buddy), 'full', { outlined: false });
    if (!look) throw new Error(`${b.id}: cannot be kept as a look`);
    lines.push(`  ${JSON.stringify(b.id)}: ${JSON.stringify(look)},`);
  }
  return `const BUDDY_LOOK_DATA = {\n${lines.join('\n')}\n};\n`;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const text = fs.readFileSync(file, 'utf8');
  const a = text.indexOf(START);
  const z = text.indexOf(END);
  if (a < 0 || z < a) throw new Error('src/lookpresets.js: the <buddy-look-data> marks are missing');
  const next = text.slice(0, a + START.length) + (await buddyLookData()) + text.slice(z);
  if (next !== text) fs.writeFileSync(file, next);
  console.log(next !== text ? 'updated src/lookpresets.js' : 'src/lookpresets.js is up to date');
}
