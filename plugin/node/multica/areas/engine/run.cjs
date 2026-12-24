'use strict';

// One command of an area, and how it ended. The exit code and the program's own words come back whatever happened, so a value
// the program refuses by itself is told apart from a board that cannot be reached.
const { check, uuid, object, decode, refusalOf, plainWords, withoutKeys } = require('../../board/records.cjs');

const BYTES = 16 * 1024 * 1024;
// The board or the program said no: nothing was changed. After any other end a change may have been made, and only
// reading again tells.
const CERTAIN = ['REFUSED', 'CHANGED', 'TAKEN', 'NOT_ALLOWED', 'GONE', 'BUSY', 'CLI_UNSUPPORTED'];
// Thrown before the program was started.
const NOT_STARTED = ['UNSUPPORTED', 'INVALID_PARAMS', 'LINE_TOO_LONG'];

// The program's own refusal of what it was given: `--until must be in the future`, or `--until: "x" is not a time`.
const PROGRAM = new RegExp('^(?:error:\\s*)?(' + ['--[a-z0-9-]+ (?:is|are|must|cannot|can|needs?|requires?|and|path)', 'no fields to update',
  'invalid argument', 'required flag'].map(start => start + '\\b[^\\n]{0,240}').join('|') + '|--[a-z0-9-]+: [^\\n]{1,240})', 'im');

// Somebody else changed the record since the revision a change was made from. Every kind of record has the same words for it.
const CHANGED = /\bchanged\b[^\n]{0,60} since revision \d+, so nothing was [a-z]+/i;

const failed = (code, reason = '') => Object.assign(new Error(code), { code, ...(reason && { reason }) });
// That a name is taken is a code of its own: a page says it in its language, where the program may talk of its options.
const refusal = said => /\bnamed?\b[^\n]{0,160}\balready exists\b/i.test(said) ? failed('TAKEN') : failed('REFUSED', plainWords(said));

// Why a command failed: by its words first, then by its exit code (2 network, 3 sign-in or rights, 4 not found, 5 not valid).
// A changed record and `nothing`, what the command says when it did nothing, come before everything else, because a text of
// the board may follow them.
function outcome({ code, stdout, stderr }, nothing) {
  const said = stderr.trim() ? stderr : stdout;
  if (CHANGED.test(said)) return failed('CHANGED');
  const idle = nothing instanceof RegExp && nothing.exec(said);
  if (idle) return refusal(idle[0]);
  const refused = refusalOf(said) || PROGRAM.exec(said)?.[1];
  if (refused) return refusal(refused);
  const plain = withoutKeys(said);
  if (/\b(?:unknown (?:shorthand )?flag|unknown command|unrecognized option)\b/i.test(plain)) return failed('CLI_UNSUPPORTED');
  if (/\b(?:429|too many requests)\b/i.test(plain)) return failed('BUSY');
  // Exit code 3 is a missing right as well, and commands have words of their own for it.
  if (/\b(?:403|forbidden|permissions?)\b/i.test(plain) ||
      (code === 3 && !/\b(?:log(?:ged)?[- ]?in|sign(?:ed)?[- ]?in|session|token|credentials?)\b/i.test(plain))) return failed('NOT_ALLOWED');
  if (code === 3 || /\b(?:401|unauthorized|invalid_token|not (?:(?:logged|signed) in|authenticated)|token (?:is invalid or )?expired|session has expired)\b/i.test(plain)) {
    return failed('AUTH_REQUIRED');
  }
  if (code === 4 || /\b(?:404|not found)\b/i.test(plain)) return failed('GONE');
  if (code === 5) return failed('REFUSED');
  if (code === 2 || /\btim(?:ed|e) ?out\b/i.test(plain)) return failed('TIMEOUT');
  return failed('UNKNOWN');
}

// A record that names another workspace is never used.
function own(record, workspaceId) {
  const named = record.workspace_id;
  if (named != null) check(uuid(named) && named.toLowerCase() === workspaceId, 'SCOPE_MISMATCH');
}

// Nor is a list with such a row, plain or inside an answer that is no record itself, but for the lists in `others`.
function ownRows(answer, workspaceId, others = []) {
  const rows = Array.isArray(answer) ? answer : object(answer) && answer.id === undefined ?
    Object.entries(answer).filter(([name, list]) => Array.isArray(list) && !others.includes(name)).flatMap(([, list]) => list) : [];
  for (const x of rows) if (object(x)) own(x, workspaceId);
}

const start = (ctx, args, ms, stdin) => ctx.execute([...ctx.prefix, ...args], ms, BYTES,
  { ...ctx.online, raw: true, ...(stdin !== undefined && { stdin }) });

async function ask(ctx, args, { ms = 20000 } = {}) {
  const result = await start(ctx, [...args, '--output', 'json'], ms);
  if (result.code !== 0) throw outcome(result);
  // Output that was cut is not even looked at.
  check(!result.truncated);
  return decode(result.stdout);
}

// A change, sent once. Returns what the program printed, undefined when that is no JSON: the change is made all the same.
// Ends as EDIT_UNCERTAIN unless it is certain that nothing was changed.
async function tell(ctx, args, { ms = 30000, stdin, nothing } = {}) {
  let result;
  try { result = await start(ctx, args, ms, stdin); }
  catch (error) {
    check(NOT_STARTED.includes(error.code), 'EDIT_UNCERTAIN');
    throw error;
  }
  let answer;
  try { answer = result.truncated ? undefined : decode(result.stdout); } catch { /* No JSON. */ }
  const idle = typeof nothing === 'function' && object(answer) ? nothing(answer, result.code) : '';
  if (idle) throw failed('REFUSED', plainWords(idle));
  if (result.code !== 0) {
    const error = outcome(result, nothing);
    check(CERTAIN.includes(error.code), 'EDIT_UNCERTAIN');
    throw error;
  }
  return answer;
}

module.exports = { outcome, own, ownRows, ask, tell };
