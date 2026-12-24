'use strict';

// A new description for an issue. The operation is `edit` of fields.cjs; this row gives the capability it checks.
const { ID } = require('./support.cjs');

module.exports = {
  rows: [
    { key: 'titleDescription', group: 'edit', cap: 'description', needs: ['detail'], uses: ['issue update --title', 'issue update --description-stdin',
      'issue update --no-start'] },
  ],
  positionals: { 'issue get': ID, 'issue update': ID },
  flags: { title: { types: ['string'] }, 'description-stdin': { types: ['bool'] }, 'no-start': { types: ['bool'] } },
};
