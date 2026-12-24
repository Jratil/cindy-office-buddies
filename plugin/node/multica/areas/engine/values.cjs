'use strict';

// What a person typed or picked, checked by the kind of its field and turned into arguments. Nothing of another shape passes,
// so a value never becomes an option, a second argument or a path.
const { check, uuid, unsafe } = require('../../board/records.cjs');
const { calendar } = require('../../features/support.cjs');
const { blockedFlag } = require('../../cli/scan.cjs');
const { object } = require('../support.cjs');
const { has } = require('./help.cjs');

const PEOPLE = ['member', 'agent', 'squad'];
const LIST = 100;
const oneLine = (v, max) => typeof v === 'string' && v.length <= max && !unsafe.test(v);
// A name for a record that is no UUID, such as a repository's address: plain text that cannot be read as an option.
const plainId = v => oneLine(v, 500) && v === v.trim() && v !== '' && !v.startsWith('-');
const list = one => (v, field) => {
  if (!Array.isArray(v) || v.length > LIST) return undefined;
  const all = v.map(x => one(x, field));
  return all.includes(undefined) || new Set(all.map(x => JSON.stringify(x))).size !== all.length ? undefined : all;
};

// Each kind: the value as it is used, undefined for one that is refused.
const KINDS = {
  line: (v, { max = 500 }) => oneLine(v, max) ? v.trim() : undefined,
  text: (v, { max = 24000 }) => typeof v === 'string' && v.length <= max && !unsafe.test(v.replace(/\r\n?/g, '\n').replace(/[\n\t]/g, ' ')) ?
    v.replace(/\r\n?/g, '\n') : undefined,
  id: (v, { any }) => any ? plainId(v) ? v : undefined : uuid(v) ? v.toLowerCase() : undefined,
  person: (v, { of = PEOPLE }) => object(v) && Object.keys(v).sort().join() === 'id,kind' && of.includes(v.kind) && uuid(v.id) ?
    { kind: v.kind, id: v.id.toLowerCase() } : undefined,
  date: v => calendar(v) ? v : undefined,
  number: (v, { min = 0, max = 1e9 }) => Number.isSafeInteger(v) && v >= min && v <= max ? v : undefined,
  bool: v => typeof v === 'boolean' ? v : undefined,
  choice: (v, { values }) => typeof v === 'string' && (Array.isArray(values) ? values.includes(v) : Object.hasOwn(values, v)) ? v : undefined,
  color: v => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v.toLowerCase() : undefined,
  url: v => {
    if (!oneLine(v, 2000) || !/^https?:\/\/[^\s@]+$/i.test(v)) return undefined;
    try { return new URL(v).hostname ? v : undefined; } catch { return undefined; }
  },
};
Object.assign(KINDS, { ids: list(KINDS.id), people: list(KINDS.person), lines: list((v, field) => KINDS.line(v, field) || undefined) });

const empty = v => v === null || (typeof v === 'string' && !v.trim()) || (Array.isArray(v) && !v.length);

// A value as it is used: null for an empty one, which clears the field.
function parse(field, value) {
  if (empty(value)) {
    check(field.clear, 'INVALID_PARAMS');
    return null;
  }
  const used = KINDS[field.kind](value, field);
  check(used !== undefined, 'INVALID_PARAMS');
  return used;
}

// All options a field may use, for telling them from those the file does not know.
function optionsOf({ flag, type, clear, place, values }) {
  const own = typeof flag === 'string' ? [flag] : Object.values(flag || {});
  const sets = object(values) ? Object.values(values).filter(object).flatMap(Object.keys) : [];
  return [...own, ...sets, ...(type ? [type] : []), ...(typeof clear === 'string' && !place ? [clear] : object(clear) ? Object.keys(clear) : [])];
}

const TAKEN = { bool: ['bool'], number: ['int', 'float', 'string'], ids: ['strings', 'string'], people: ['strings', 'string'], lines: ['strings', 'string'] };

const complete = (set, node) => Object.entries(set).every(([name, v]) => has(node, name, v === true ? ['bool'] : ['string']));

// The field as this program can take it, null when it cannot.
function offer(field, node) {
  const { flag, type, clear, kind, place, values } = field;
  if (place) return field;
  const clears = typeof clear === 'string' ? has(node, clear, ['bool']) : !object(clear) || complete(clear, node);
  const lasting = clears ? field : { ...field, clear: undefined };
  if (kind === 'choice' && !flag) {
    // Every value is a set of options, all of which have to be there.
    const kept = Object.entries(values).filter(([, set]) => complete(set, node));
    return kept.length ? { ...lasting, values: Object.fromEntries(kept) } : null;
  }
  const taken = TAKEN[kind] || ['string', 'strings', 'duration'];
  if (object(flag)) {
    const kept = Object.entries(flag).filter(([, name]) => has(node, name, taken));
    return kept.length ? { ...lasting, flag: Object.fromEntries(kept), of: kept.map(([who]) => who) } : null;
  }
  return has(node, flag, taken) && (!type || has(node, type, ['string'])) ? lasting : null;
}

// What the page has to know to ask for the field.
function describe(name, { kind, required, values, of, clear, min, max, place }) {
  return { name, kind, ...(required && { required: true }), ...(values && { values: Array.isArray(values) ? [...values] : Object.keys(values) }),
    ...(kind === 'person' || kind === 'people' ? { of: [...(of || PEOPLE)] } : {}), ...(clear && { clear: true }),
    ...(min !== undefined && { min }), ...(max !== undefined && { max }) };
}

// One entry of an option that takes a list. Options of the `strings` type read theirs as CSV.
const entry = (v, { type }) => type === 'stringArray' || !/[",\n]/.test(v) ? v : '"' + v.replaceAll('"', '""') + '"';

// Some programs read \n and the like in the text of an option as what they stand for, and say so in its help. There a
// backslash is doubled, so that every text arrives as it was written.
const written = (text, node, name) => typeof text === 'string' && /\bdecodes \\n/.test(node.flags.get(name)?.desc) ? text.replaceAll('\\', '\\\\') : text;

// The arguments for a value: `place` among the positional ones, `flags`, and `stdin` for a long text while that is free.
function send(field, value, node, stdinFree) {
  const { flag, type, clear, kind, place, values } = field;
  const chosen = kind === 'choice' && value !== null && (Array.isArray(values) ? value : values[value]);
  if (place) {
    const text = value === null ? (clear === true ? '' : clear) : kind === 'person' ? value.id : chosen || String(value);
    check(!text.startsWith('-'), 'INVALID_PARAMS');
    return { place: [text] };
  }
  const option = (name, v) => v === true ? '--' + name : '--' + name + '=' + v;
  const all = set => Object.entries(set).map(([name, v]) => option(name, v));
  if (value === null) {
    return { flags: object(clear) ? all(clear) : [clear === true ? option(typeof flag === 'string' ? flag : Object.values(flag)[0], '') : option(clear, true)] };
  }
  if (chosen) return { flags: object(chosen) ? all(chosen) : [option(flag, chosen)] };
  if (kind === 'person') return { flags: [option(typeof flag === 'string' ? flag : flag[value.kind], value.id), ...(type ? [option(type, value.kind)] : [])] };
  if (Array.isArray(value)) {
    const each = value.map(x => object(x) ? x.id : x), to = node.flags.get(flag);
    return { flags: to.kind === 'strings' ? each.map(x => option(flag, entry(x, to))) : [option(flag, each.join(','))] };
  }
  if (kind === 'text' && stdinFree && has(node, flag + '-stdin', ['bool'])) return { flags: [option(flag + '-stdin', true)], stdin: value };
  return { flags: [option(flag, written(value, node, flag))] };
}

// The options a file does not know are offered under their own names, but for those that read or write files, take a secret,
// change what the command prints, keep it running or have it do nothing.
const SECRET = /(?:^|-)(?:env|secrets?|tokens?|passwords?|passphrase|credentials?|cookies?|headers?|(?:mcp|server)-config|(?:api|access|private|signing|secret)-keys?)(?:-|$)/;
const TOLD = /\b(?:secret|credential|password|passphrase|bearer|api key|access token|environment variable)s?\b/i;
const APART = new Set(['out', 'full-id', 'fields', 'compact', 'format', 'json', 'resolve-properties', 'show-values', 'wait', 'watch', 'follow',
  'interactive', 'web', 'editor', 'dry-run']);
const offered = (name, flag) => !flag.inherited && !blockedFlag(name) && !SECRET.test(name) && !TOLD.test(flag.desc) && !APART.has(name);

module.exports = { KINDS, plainId, parse, optionsOf, offer, describe, send, offered };
