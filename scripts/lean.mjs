// Takes out of the scripts and styles what only explains them or lays them out: comments, indentation, blank lines, and blanks
// beside a sign that keeps things apart by itself. The same names, values and signs stay on the same lines, so the shipped
// code can still be read, and compared with the sources.

import vm from 'node:vm';

const BLANK = /(?:\s+|\/\/.*|\/\*[^]*?\*\/)*/y;
const STRING = /'(?:[^'\\]|\\[^])*'|"(?:[^"\\]|\\[^])*"/y;
const TEMPLATE = /[`}](?:[^`\\$]|\\[^]|\$(?!\{))*(?:`|\$\{)/y; // a template's text, from "`" or "}" to "`" or "${"
const REGEXP = /\/(?:[^/\\[]|\\.|\[(?:[^\]\\]|\\.)*\])+\/\w*/y;
const WORD = /(?:[\w$\\]|[^\0-\x7f\s])+/y; // a name, a keyword or a number
const SIGN = /\+\+|--|\.\.\.|[^]/y;
const LINE_BREAK = /[\n\r\u2028\u2029]/;

// "/" divides after a value, which ends with a string, a word or one of these signs. After any other sign, and after
// these words, there has to be a value, so there it begins a regular expression.
const ENDS_VALUE = new Set([')', ']', '}', '.', '++', '--']);
const BEFORE_VALUE = new Set(['case', 'delete', 'do', 'else', 'in', 'instanceof', 'new', 'return', 'throw', 'typeof', 'void']);

// Brackets, commas, semicolons and colons are tokens by themselves whatever stands beside them, so a blank there
// separates nothing. It goes after the first of these, before the second, and between the third and a "(".
const OPENS = new Set(['(', '[', '{', ',']);
const CLOSES = new Set([')', ']', '}', ',', ';']);
const HEADS = new Set(['if', 'for', 'while', 'switch', 'catch', 'function']);

// The text of a comment that compiles only as a comment: in a string `\x` is a bad escape, in a template (a tagged
// one too) `${@}` a bad expression, and a regular expression ends at the comment's "/" or has the bad range `z-a`.
const MARK = 'z-a\\x${@}';

const compile = (code) => new vm.Script(code);

/**
 * Whether the compiler reads a script the way `parts` split it: a blank, a token, a blank, a token and so on, "/" by
 * itself being a division. It gets a marked comment for each blank, which compiles only between tokens, and "%" for
 * each division, which compiles only after a value, where no regular expression can begin. Up to the first wrong
 * part all is split rightly, so that is where the compiler would stop.
 */
export function readsAs(parts) {
  const mark = (blank) => (!blank ? '' : LINE_BREAK.test(blank) ? ` //${MARK}\n` : ` /*${MARK}*/ `);
  try {
    compile(parts.map((part, i) => (i % 2 === 0 ? mark(part) : part === '/' ? '%' : part)).join(''));
    return true;
  } catch {
    return false;
  }
}

/** Reads a classic script: its tokens, each with the line break before it where there is one, and its lean copy. */
function readScript(code, name) {
  const refuse = () => {
    try {
      compile(code);
    } catch (error) {
      return new Error(`${name}: does not compile: ${error.message}`);
    }
    return new Error(`${name}: a regular expression in it reads like a division; write it as (/…/)`);
  };
  const parts = [];
  const tokens = [];
  const lean = [];
  const braces = []; // the open ones: "{", or "`" for an expression in a template
  let at = 0;
  let last = '';
  let value = false; // whether a value ends with `last`
  let label = false; // whether `last` is the ":" of a property or a case, written without a blank before it
  const next = (kind) => {
    kind.lastIndex = at;
    const text = kind.exec(code)?.[0] ?? '';
    at += text.length;
    return text;
  };
  for (;;) {
    const blank = next(BLANK);
    parts.push(blank);
    if (at === code.length) break;
    const before = last;
    const c = code[at];
    if (c === '`' || (c === '}' && braces.pop() === '`')) {
      last = next(TEMPLATE);
      value = !last.endsWith('${');
      if (!value) braces.push('`');
    } else if (c === '"' || c === "'") {
      last = next(STRING);
      value = true;
    } else if (c === '/' && !value) {
      last = next(REGEXP);
      value = true;
    } else if ((last = next(WORD))) {
      value = before === '.' || before === '#' || !BEFORE_VALUE.has(last);
    } else {
      last = next(SIGN);
      value = ENDS_VALUE.has(last);
      if (last === '{') braces.push('{');
    }
    if (!last) throw refuse();
    const close = OPENS.has(before) || CLOSES.has(last) || (before === ':' && label) || (last === '(' && HEADS.has(before)) || (last === '{' && before === ')');
    const broken = LINE_BREAK.test(blank);
    lean.push(!before || !blank ? '' : broken ? '\n' : close ? '' : ' ', last);
    tokens.push(before && broken ? `\n${last}` : last);
    parts.push(last);
    label = last === ':' && !blank;
  }
  if (!readsAs(parts)) throw refuse();
  return { tokens, lean: lean.join('') };
}

/**
 * `code` (a classic script) without its comments, indentation and blank lines, and without the blanks next to brackets,
 * after commas and after the ":" of a property. A line break stays wherever there is one, so automatic semicolons fall
 * where they did. Strings, templates and regular expressions keep every character. The copy is read again, and refused
 * with other tokens or line breaks than the code has.
 */
export function leanScript(code, name = 'script') {
  const { tokens, lean } = readScript(code, name);
  const again = readScript(lean, name).tokens;
  if (again.length !== tokens.length || again.some((token, i) => token !== tokens[i])) throw new Error(`${name}: its lean copy reads differently`);
  return lean;
}

const STYLE_BLANK = /(?:[ \t\r\n\f]+|\/\*[^]*?\*\/)*/y;
const STYLE_TOKEN = /"(?:[^"\\]|\\[^])*"|'(?:[^'\\]|\\[^])*'|url\([ \t\r\n\f]*[^"' \t\r\n\f)](?:[^)\\]|\\[^])*\)|[{}();:]|(?:[^ \t\r\n\f{}();:"'/\\]|\\[^]|\/(?!\*))+/iy;
// A custom property with its value, which a script may read as it is written.
const CUSTOM_PROPERTY = /(--[^ \t\r\n\f{}();:"'/\\]+)[ \t\r\n\f]*:[ \t\r\n\f]*((?:\/\*[^]*?\*\/|"(?:[^"\\]|\\[^])*"|'(?:[^'\\]|\\[^])*'|\\[^]|[^;{}"'\\])*)/y;

/**
 * `css` in the same way. Blanks go beside "{", "}" and ";" and after the ":" of a declaration, where the grammar skips
 * them; anywhere else one stays, as between selectors or in `calc()`. Strings, `url()` and the values of custom properties
 * keep every character.
 */
export function leanStyle(css) {
  const lean = [];
  let at = 0;
  let last = '';
  let inside = 0; // how many "(" are open
  const next = (kind) => {
    kind.lastIndex = at;
    const found = kind.exec(css);
    if (found) at = kind.lastIndex;
    return found;
  };
  for (;;) {
    const [blank] = next(STYLE_BLANK);
    if (at === css.length) break;
    const before = last;
    const custom = ['', '{', '}', ';'].includes(before) && next(CUSTOM_PROPERTY);
    last = custom ? `${custom[1]}:${custom[2]}` : next(STYLE_TOKEN)?.[0];
    if (!last) throw new Error(`styles: no end to ${css.slice(at, at + 60)}`);
    if (blank && before) {
      const space = blank.replace(/\/\*[^]*?\*\//g, '');
      const close = '{};'.includes(before) || '{};'.includes(last) || (before === ':' && !inside);
      // A comment alone is no blank, but it keeps two words apart.
      lean.push(/[\r\n\f]/.test(space) ? '\n' : close ? '' : space ? ' ' : '/**/');
    }
    lean.push(last);
    if (last === '(') inside++;
    if (last === ')') inside--;
  }
  return lean.join('');
}
