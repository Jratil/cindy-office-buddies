'use strict';

// The metadata of one issue: plain values under names of their own, where agents note how far they are. The ID of a request is
// that of the issue, the ID of a row its key.
const { check } = require('../board/records.cjs');
const { object, line } = require('./support.cjs');

const LONG = 2000;
const KINDS = { string: 'string', number: 'number', boolean: 'bool' };
// Values under such a name are nobody's to look at.
const SECRET = /(?:^|[^a-z])(?:secrets?|token|passwords?|passwd|passphrase|credentials?|cookies?|(?:api|access|private|signing|deploy|ssh)[_.-]?keys?)(?:[^a-z]|$)/i;

// `hidden` as in texts() of support.cjs.
function entry({ key, value }) {
  const kind = KINDS[typeof value];
  if (kind !== 'string') return kind ? { id: key, key, value: String(value), kind } : null;
  const shown = SECRET.test(key.replace(/([a-z])([A-Z])/g, '$1_$2')) ? '' : line(value, LONG);
  return { id: key, key, value: shown, kind, ...(shown !== value.trim() && { hidden: ['value'] }) };
}

const KEY = { flag: 'key', kind: 'line', max: 64, required: true };

module.exports = {
  key: 'metadata',
  groups: ['issue metadata'],
  skip: ['issue metadata get'],
  reads: {
    list: {
      run: ['issue', 'metadata', 'list', '{id}'], row: entry,
      rows: answer => {
        check(object(answer));
        return Object.entries(answer).map(([key, value]) => ({ key, value }));
      },
    },
  },
  acts: {
    // Without a `kind` the program makes a number of 42 and a yes of true.
    set: {
      run: ['issue', 'metadata', 'set', '{id}'], gives: 'list', nothing: /^(?:value "|key must)[^\n]*/m,
      fields: { key: KEY, value: { flag: 'value', kind: 'line', max: LONG, required: true },
        kind: { flag: 'type', kind: 'choice', values: ['string', 'number', 'bool'] } },
    },
    // It prints what is left, or {"deleted": true} when that cannot be read, which looks like a value of that name.
    remove: { run: ['issue', 'metadata', 'delete', '{id}'], after: 'list', fields: { key: KEY } },
  },
};
