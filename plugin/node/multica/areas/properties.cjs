'use strict';

// The custom fields of issues.
const { idOf, line, count, color, rowsOf, each } = require('./support.cjs');

const archived = x => x?.archived === true || !!x?.archived_at;
const option = x => idOf(x.id) && { id: idOf(x.id), name: line(x.name, 120), color: color(x.color) };

const property = x => idOf(x.id) && {
  id: idOf(x.id), name: line(x.name, 120), kind: line(x.type, 40), note: line(x.description, 500), icon: line(x.icon, 40),
  options: each(x.config?.options, option), archived: archived(x), count: count(x.usage_count),
};

const FIELDS = {
  name: { flag: 'name', kind: 'line', max: 60 },
  note: { flag: 'description', kind: 'line', clear: true },
  // The name of a picture, such as "flag".
  icon: { flag: 'icon', kind: 'line', max: 40, clear: true },
  // All of them each time, as "Name" or "Name:#rrggbb". The board knows an option again by its name, so one with another name
  // is another option.
  options: { flag: 'option', kind: 'lines' },
};
const KINDS = ['text', 'number', 'select', 'multi_select', 'date', 'checkbox', 'url', 'actor', 'multi_actor', 'multi_text', 'multi_url'];

module.exports = {
  key: 'properties',
  groups: ['property'],
  reads: {
    list: { run: ['property', 'list'], options: { 'include-archived': true }, row: property,
      rows: answer => [...rowsOf(answer, 'properties')].sort((a, b) => archived(a) - archived(b)) },
    open: { run: ['property', 'get', '{id}'], row: property, known: ['workspace_id', 'position', 'created_at', 'updated_at'] },
  },
  acts: {
    // Its kind cannot be changed afterwards.
    create: { run: ['property', 'create'], makes: true, gives: 'open', fields: { ...FIELDS,
      name: { ...FIELDS.name, required: true }, kind: { flag: 'type', kind: 'choice', values: KINDS, required: true } } },
    update: { run: ['property', 'update', '{id}'], some: true, gives: 'open', fields: FIELDS },
    archive: { run: ['property', 'archive', '{id}'], gives: 'open' },
    restore: { run: ['property', 'unarchive', '{id}'], gives: 'open' },
  },
};
