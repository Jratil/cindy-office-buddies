// Makes the data of the looks that come with the plugin (src/looks/lookpresets.js, between the <buddy-look-data> marks): all 28
// poses of each buddy look as the office paints them, kept like a saved look. Run it after changing how people are drawn;
// test/looks/lookpresets.test.js fails until then:
//
//   node scripts/presets.mjs

import fs from 'node:fs';
import path from 'node:path';
import { companionLook } from '../src/office/palette.js';
import { paintCharacter } from '../src/office/sprites.js';
import { SLOTS } from '../src/looks/custom.js';
import { encodeLook } from '../src/looks/customstore.js';
import { BUDDY_LOOKS } from '../src/looks/lookpresets.js';

const file = path.resolve(import.meta.dirname, '..', 'src', 'looks', 'lookpresets.js');
const START = '// <buddy-look-data> made by scripts/presets.mjs; do not edit by hand\n';
const END = '// </buddy-look-data>';

/** The 28 pictures of a buddy look, [look, skin tone], without hat, coat and outline. */
export function buddyFrames(buddy) {
  const look = companionLook(buddy[0], buddy[1]);
  return SLOTS.map((s) => paintCharacter(look, s.pose, s.facing, s.frame, { gesture: s.gesture, eyes: s.eyes }));
}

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
  if (a < 0 || z < a) throw new Error('src/looks/lookpresets.js: the <buddy-look-data> marks are missing');
  const next = text.slice(0, a + START.length) + (await buddyLookData()) + text.slice(z);
  if (next !== text) fs.writeFileSync(file, next);
  console.log(next !== text ? 'updated src/looks/lookpresets.js' : 'src/looks/lookpresets.js is up to date');
}
