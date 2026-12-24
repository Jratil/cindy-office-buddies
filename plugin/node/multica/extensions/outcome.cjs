'use strict';

// What a finished command says: its JSON answer or the start of what it printed, its last words, and the sign-in command it
// names when it failed. Colours, control characters and tokens in its words end here.
const { UNSAFE, cut } = require('../board/records.cjs');

const TEXT = 2000, MESSAGE = 300;
// The end of a long output that is looked through for words. An answer is always read whole.
const TAIL = 64 * 1024;
// Nobody names a field deeper than this, and copying an answer without a limit could run out of stack.
const DEPTH = 64;
const ESCAPES = /\x1b(?:\[[0-?]*[ -/]*[@-~]|\][^\x07\x1b]*(?:\x07|\x1b\\)|[ -/]*[0-~])|\x9b[0-?]*[ -/]*[@-~]/g;
const WORD = /[\p{L}\p{N}]/u;
const FAILURE = /^[^\p{L}\p{N}]*(?:error|fatal|panic|failed|failure|错误|失败)/iu;
const SECRETS = [
  [/\b[a-z][a-z\d+.-]{0,20}:\/\/[^\s/?#@]+@/gi, s => s.slice(0, s.indexOf('//') + 2) + '…@'],
  [/\beyJ[\w-]{8,}(?:\.[\w-]*){0,2}/g, '…'],
  [/((?:proxy-)?authorization["']?\s*[:=]\s*["']?)(?:[a-z]+\s+)?[^\s"',;]+/gi, '$1…'],
  [/\b(bearer)\s+(?=\S{0,80}\d)[^\s"',;]+/gi, '$1 …'],
  [/((?:token|secret|passw(?:or)?d|pwd|passphrase|credentials?|cookie|(?:api|access|private|auth|client)[-_ ]?key)["']?\s*[:=]\s*)(?:"[^"]*"|'[^']*'|[^\s"',;&]+)/gi, '$1…'],
  [/(?<![\w-])(--?[a-z-]{0,40}(?:token|secret|password|passwd|key)\s+)[^\s"',;-][^\s"',;]*/gi, '$1…'],
  [/\b(?:gh[oprsu]_|github_pat_|glpat-|xox[a-z]-|[spr]k[-_]|AKIA|ASIA)(?=[\w-]{0,80}\d)[\w-]{12,}/g, '…'],
  // A long word of letters and digits is a token or a digest, never something to read.
  [/(?<![A-Za-z\d])(?=[A-Za-z]*\d)(?=\d*[A-Za-z])[A-Za-z\d]{24,}/g, '…'],
];

const masked = text => SECRETS.reduce((s, [pattern, rest]) => s.replace(pattern, rest), text);
const line = text => text.replace(/\s+/g, ' ').trim();
// Lines without what only a terminal acts on.
const lines = output => output.replace(ESCAPES, '').split(/\r\n|\n|\r/).map(s => s.replace(/\t/g, ' ').replace(UNSAFE, '').trimEnd());
const shallow = (v, room = DEPTH) => !v || typeof v !== 'object' || (room > 0 && Object.values(v).every(x => shallow(x, room - 1)));

function parsed(output) {
  try {
    const value = JSON.parse(output);
    return shallow(value) ? value : undefined;
  } catch { return undefined; }
}

// A tool that answers in JSON often reports a failure in JSON too: the sentence in it.
function sentence(value, room = 3) {
  if (typeof value === 'string') return value;
  if (!value || typeof value !== 'object' || !room) return '';
  for (const name of ['message', 'msg', 'error_description', 'error', 'errors', 'detail', 'reason', '0']) {
    const found = Object.hasOwn(value, name) && sentence(value[name], room - 1);
    if (found) return found;
  }
  return '';
}

// The line that says how it went: the last one with a word in it. After a failure the last one that calls itself an error,
// because command line libraries like to print the usage below it.
function lastWords(output, failed) {
  const whole = parsed(output);
  const readable = lines(output.slice(-TAIL)).map(line).filter(s => WORD.test(s));
  if (whole !== undefined) return (Array.isArray(whole) ? '' : sentence(whole)) || (failed ? readable.join(' ') : '');
  const last = (failed && readable.findLast(s => FAILURE.test(s))) || readable.at(-1) || '';
  return sentence(parsed(last)) || last;
}

// `devtool auth login` in what the program printed. Between quotes any words may stand in the middle, in a sentence only those
// that group such commands.
function signIn(command, output) {
  const name = command.replace(/[.-]/g, '\\$&');
  const last = '(?:login|log-in|signin|sign-in)(?![\\w-])';
  const found = new RegExp(`(?<=[\`'"‘“「]\\$? ?)${name}(?: [a-z][a-z\\d-]{0,30}){0,3} ${last}|` +
    `(?<![\\w.-])${name}(?: (?:auth|account|user|session|sso|identity)){0,2} ${last}`).exec(lines(output).map(line).join('\n'));
  return found ? found[0] : '';
}

function outcome(command, { code, stdout, stderr }) {
  const failed = code !== 0;
  const answer = parsed(stdout);
  const text = answer === undefined ? cut(masked(lines(stdout.slice(0, 16 * TEXT)).join('\n').trim()), TEXT) : '';
  const words = lastWords(lines(stderr).some(s => WORD.test(s)) ? stderr : stdout, failed);
  const login = failed ? signIn(command, stderr + '\n' + stdout.slice(-TAIL)) : '';
  return { code, ...(answer !== undefined && { answer }), ...(text && { text }),
    message: cut(masked(line(words.replace(UNSAFE, ' ')).slice(0, 16 * MESSAGE)), MESSAGE), ...(login && { login }) };
}

module.exports = { outcome };
