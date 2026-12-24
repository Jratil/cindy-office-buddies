'use strict';

// How builds of the multica CLI spell some commands differently. The worker uses the official spellings; a variant file says
// what else to look for:
//
//   spellings:  { 'issue timeline': ['issue history'] }: only for commands that are RESPELLABLE (../board/fields.cjs)
//   readLeaves: ['history']: last words of commands that only read, so that the command page need not ask first
//
// The official spelling comes first, and another one has to pass the same checks in the help. To describe another build, add
// such a file and list it in VARIANTS. A build that serves a feature with other commands is no variant: those are a way of
// the feature's own rows (../features/index.cjs).
const VARIANTS = [
  require('./official.cjs'),
  require('./self-hosted.cjs'),
];

const PATH = /^[a-z][a-z0-9_-]{0,47}(?: [a-z][a-z0-9_-]{0,47}){0,7}$/;
const LEAF = /^[a-z][a-z0-9_-]{0,47}$/;

// One table from several files. Another spelling stands for one command and is no official one itself.
function merge(list) {
  const spellings = new Map(), readLeaves = new Set(), owner = new Map();
  for (const variant of list) {
    const extra = Object.keys(variant).find(key => key !== 'spellings' && key !== 'readLeaves');
    if (extra) throw new Error('variant: unknown field ' + extra);
    for (const [path, others] of Object.entries(variant.spellings || {})) {
      if (!PATH.test(path) || !Array.isArray(others)) throw new Error('variant: bad spellings for ' + path);
      const known = spellings.get(path) || [];
      for (const other of others) {
        if (!PATH.test(other) || other === path || (owner.has(other) && owner.get(other) !== path)) {
          throw new Error('variant: bad spelling ' + other + ' of ' + path);
        }
        owner.set(other, path);
        if (!known.includes(other)) known.push(other);
      }
      spellings.set(path, known);
    }
    for (const leaf of variant.readLeaves || []) {
      if (!LEAF.test(leaf)) throw new Error('variant: bad read-only leaf ' + leaf);
      readLeaves.add(leaf);
    }
  }
  for (const other of owner.keys()) if (spellings.has(other)) throw new Error('variant: ' + other + ' is official elsewhere');
  return { spellings, readLeaves, alternatives: path => spellings.get(path) || [] };
}

module.exports = { VARIANTS, merge, ...merge(VARIANTS) };
