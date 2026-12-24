'use strict';

// Lists that ask only for the columns the page shows. The handler asks for them; without the flag whole records come back.
const { NONE } = require('./support.cjs');

module.exports = {
  rows: [
    { key: 'listFields', group: 'agent', uses: ['issue list --fields'] },
  ],
  positionals: { 'issue list': NONE },
  flags: { fields: { types: ['string', 'strings'] } },
};
