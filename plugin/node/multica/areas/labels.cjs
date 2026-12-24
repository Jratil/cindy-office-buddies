'use strict';

// The labels for issues.
const { idOf, line, count, color, rowsOf } = require('./support.cjs');

const label = x => idOf(x.id) && { id: idOf(x.id), name: line(x.name, 120), color: color(x.color), note: line(x.description, 500),
  count: count(x.usage_count) };

const FIELDS = {
  name: { flag: 'name', kind: 'line', max: 60 },
  color: { flag: 'color', kind: 'color' },
  note: { flag: 'description', kind: 'line', clear: true },
};

module.exports = {
  key: 'labels',
  groups: ['label'],
  reads: {
    list: { run: ['label', 'list'], rows: answer => rowsOf(answer, 'labels'), row: label },
    open: { run: ['label', 'get', '{id}'], row: label, known: ['workspace_id', 'resource_type', 'created_at', 'updated_at'] },
  },
  acts: {
    // That option would make one for skills, which are not in this list.
    create: { run: ['label', 'create'], makes: true, gives: 'open', known: ['resource-type'],
      fields: { ...FIELDS, name: { ...FIELDS.name, required: true }, color: { ...FIELDS.color, required: true } } },
    update: { run: ['label', 'update', '{id}'], some: true, gives: 'open', fields: FIELDS },
    delete: { run: ['label', 'delete', '{id}'], danger: true },
  },
};
