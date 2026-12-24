'use strict';

// The repositories agents may check out, each named by its address. One with a sign-in in it is shown without that and has no
// ID, so nothing can be done with it here.
const { asId, line, rowsOf } = require('./support.cjs');

const repo = x => line(x.url, 500) && { id: asId(x.url), url: line(x.url, 500), note: line(x.description, 500) };

module.exports = {
  key: 'repos',
  groups: ['repo'],
  // For an agent at work, in its own folder.
  skip: ['repo checkout'],
  reads: { list: { run: ['repo', 'list'], rows: answer => rowsOf(answer, 'repos'), row: repo } },
  acts: {
    // Git takes other addresses than those of the web. One that is in the list already gets the new note.
    add: { run: ['repo', 'add'], gives: 'list', fields: {
      url: { flag: 'url', kind: 'line', required: true },
      note: { flag: 'description', kind: 'line', clear: true },
    } },
    remove: { run: ['repo', 'remove', '{id}'], id: 'any', danger: true, gives: 'list' },
  },
};
