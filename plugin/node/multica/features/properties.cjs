'use strict';

// The custom properties of an issue: one value set or cleared at a time, by the type of a definition read just before.
const { check, uuid, unsafe, directoryRows } = require('../board/records.cjs');
const extras = require('../board/extras.cjs');
const { ID, NONE, displayed, calendar, target, attempt, settle } = require('./support.cjs');

// Whether a value could be one. Its type is checked against the definition.
function propertyInput(value) {
  const short = (v, max) => typeof v === 'string' && v.length <= max && !unsafe.test(v);
  if (value === null || typeof value === 'boolean') return true;
  if (typeof value === 'number') return Number.isFinite(value);
  if (typeof value === 'string') return short(value, 500);
  return Array.isArray(value) && value.length <= 50 && value.every(v => short(v, 200) && v.length > 0);
}

// The argument for a value of this definition, and the value expected back. An option or a member that is gone means that
// the page is out of date.
function propertyArg(definition, value, members) {
  const { type } = definition;
  const valid = ok => check(ok, 'INVALID_PARAMS');
  if (value === null || (Array.isArray(value) && !value.length && extras.MULTI.includes(type))) return { arg: null, expected: null };
  const option = v => {
    valid(typeof v === 'string' && !!v);
    const hits = (definition.options || []).filter(o => uuid(v) ? o.id === v.toLowerCase() : o.name === v);
    check(hits.length === 1, 'STALE');
    return hits[0].id;
  };
  const member = v => {
    valid(uuid(v));
    check(members.some(m => m.id === v.toLowerCase()), 'STALE');
    return v.toLowerCase();
  };
  const many = (list, one) => {
    valid(Array.isArray(list) && list.length <= 50);
    const ids = [...new Set(list.map(one))].sort();
    valid(ids.length === list.length);
    return { arg: ids.join(','), expected: ids };
  };
  if (type === 'select') {
    const id = option(value);
    return { arg: id, expected: id };
  }
  if (type === 'multi_select') return many(value, option);
  if (type === 'actor') {
    const id = member(value);
    return { arg: id, expected: id };
  }
  if (type === 'multi_actor') return many(value, member);
  if (type === 'checkbox') {
    valid(typeof value === 'boolean');
    return { arg: String(value), expected: value };
  }
  if (type === 'number') {
    valid(typeof value === 'number' && Number.isFinite(value) && /^-?\d{1,15}(?:\.\d{1,15})?$/.test(String(value)));
    return { arg: String(value), expected: value };
  }
  if (type === 'date') {
    valid(calendar(value));
    return { arg: value, expected: value };
  }
  valid((type === 'text' || type === 'url') && typeof value === 'string' && !!value && value === value.trim() &&
    value.length <= 500 && !unsafe.test(value));
  return { arg: value, expected: value };
}

async function property(ctx) {
  const { params, command } = ctx;
  const { issueId, propertyId } = params;
  const { key } = await target(ctx);
  const definitions = extras.definitionRows(await command(['property', 'list']), params).rows;
  const definition = definitions.find(d => d.id === propertyId);
  check(definition, 'STALE');
  const wanted = propertyArg(definition, params.value, directoryRows('member', ctx.members, params));
  const people = await ctx.people(false);
  const read = async () => extras.propertyRows(await command(['issue', 'property', 'list', issueId]), params, people, definitions);
  // An unchecked box may be stored as false or not at all.
  const settled = found => {
    const current = found.values.get(propertyId) ?? null;
    return JSON.stringify(current) === JSON.stringify(wanted.expected) ||
      (definition.type === 'checkbox' && wanted.expected === false && current === null);
  };
  const before = await read();
  if (settled(before)) return { issueId, key, changed: false, properties: before.rows };
  const args = wanted.arg === null ? ['issue', 'property', 'unset', issueId, '--name=' + propertyId] :
    ['issue', 'property', 'set', issueId, '--name=' + propertyId, '--value=' + wanted.arg];
  const tried = await attempt(ctx, args, 'EDIT_UNCERTAIN');
  const after = await settle(read, settled, tried, 'EDIT_UNCERTAIN');
  return { issueId, key, changed: true, properties: after.rows };
}

module.exports = {
  rows: [
    { key: 'properties', group: 'edit', cap: 'properties', needs: ['detail'], uses: ['issue property set --name', 'issue property set --value',
      'issue property unset --name', 'issue property list --output', 'property list --output'] },
  ],
  positionals: { 'issue get': ID, 'issue property set': ID, 'issue property unset': ID, 'issue property list': ID, 'property list': NONE },
  flags: { name: { types: ['string'] }, value: { types: ['string'] } },
  ops: {
    property: {
      params: ['issueId', 'key', 'propertyId', 'value'],
      validate(p, valid) {
        valid(displayed(p));
        valid(uuid(p.propertyId) && Object.hasOwn(p, 'value') && propertyInput(p.value));
      },
      capability: syntax => syntax.get && syntax.properties,
      run: property,
    },
  },
};
