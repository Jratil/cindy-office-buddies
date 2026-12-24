// What the page's stylesheet says of an element of minidom.js: the declarations of the rules that fit it, as the cascade has them. There is no layout in
// it, but it tells which padding, border or place an element has while the page is in some state.
import { styles } from '../../scripts/build.mjs';

/** Splits at `sep` (a pattern for one character) outside brackets. */
function split(s, sep) {
  const out = [''];
  let deep = 0;
  for (const c of s) {
    if (c === '(' || c === '[') deep++;
    if (!deep && sep.test(c)) out.push('');
    else out[out.length - 1] += c;
    if (c === ')' || c === ']') deep--;
  }
  return out.map((x) => x.trim()).filter(Boolean);
}

/** [{ selectors, body, at: the @-rules around it }] of a stylesheet, in its order. */
function rulesOf(css, at = []) {
  const out = [];
  for (let i = 0; i < css.length;) {
    const open = css.indexOf('{', i);
    if (open < 0) break;
    let end = open + 1;
    for (let deep = 1; deep; end++) deep += css[end] === '{' ? 1 : css[end] === '}' ? -1 : 0;
    const head = css.slice(i, open).replace(/^[^;{}]*;/, '').trim();
    const body = css.slice(open + 1, end - 1);
    if (/^@(media|container|supports|layer)/.test(head)) out.push(...rulesOf(body, [...at, head]));
    else if (!head.startsWith('@')) out.push({ selectors: split(head, /,/), body, at });
    i = end;
  }
  return out;
}

const PART = /::?([\w-]+)(?:\(((?:[^()]|\([^()]*\))*)\))?|\[[^\]]*\]|[#.][\w-]+|\*|[a-zA-Z][\w-]*/g;
const fits = (el, list) => split(list, /,/).some((one) => fit(el, one));

/** Whether one compound selector fits: what minidom.js knows, :is(), :where(), :not() and :has(). A state nobody is in (:hover) does not. */
function plain(el, compound) {
  return [...compound.matchAll(PART)].every(([text, name, inner]) => {
    if (text.startsWith('::')) return false;
    if (!name) return el.matches(text);
    if (name === 'root') return el.tagName === 'HTML';
    if (name === 'is' || name === 'where') return fits(el, inner);
    if (name === 'not') return !fits(el, inner);
    if (name === 'has') return el.querySelectorAll('*').some((x) => fits(x, inner));
    return false;
  });
}

/** Whether a selector with its combinators fits. */
function fit(el, selector) {
  const steps = split(selector.replace(/\s*([>~+])\s*(?![^([]*[)\]])/g, ' $1 '), /\s/);
  const from = (node, i) => {
    if (!plain(node, steps[i])) return false;
    if (!i) return true;
    const how = '>~+'.includes(steps[i - 1]) ? steps[i - 1] : ' ';
    const next = how === ' ' ? i - 1 : i - 2;
    const all = node.parentNode?.children || [];
    const before = all.slice(0, all.indexOf(node));
    const up = [];
    for (let n = node.parentNode; n?.matches; n = n.parentNode) up.push(n);
    const where = { '>': up.slice(0, 1), '~': before, '+': before.slice(-1), ' ': up }[how];
    return where.some((n) => from(n, next));
  };
  return from(el, steps.length - 1);
}

/** Its weight as one number: ids, then classes, attributes and states, then tags. */
function weight(selector) {
  let sum = 0;
  for (const [text, name, inner] of selector.matchAll(PART)) {
    if (name === 'where') continue;
    if (['is', 'not', 'has'].includes(name)) sum += Math.max(...split(inner, /,/).map(weight));
    else sum += text[0] === '#' ? 1e6 : /^[.[:]/.test(text) && !text.startsWith('::') ? 1e3 : text === '*' ? 0 : 1;
  }
  return sum;
}

const SIDES = ['top', 'right', 'bottom', 'left'];
/** `padding: 6px 8px` as its four sides, a border as its widths, all else as it is. */
function longhand(name, value) {
  if (name === 'padding' || name === 'margin') {
    const v = split(value, /\s/);
    return SIDES.map((side, i) => [`${name}-${side}`, v[i] ?? v[i - 2] ?? v[0]]);
  }
  const border = /^border(?:-(top|right|bottom|left))?$/.exec(name);
  if (border) return (border[1] ? [border[1]] : SIDES).map((side) => [`border-${side}-width`, split(value, /\s/)[0]]);
  return [[name, value]];
}

/** A length as styleOf() has it, in px: calc(), max() and min() worked out, a var() as it is set on `el` or on what it stands in. */
export function pixels(el, value = '0') {
  const set = (name) => {
    for (let n = el; n?.style; n = n.parentNode) if (n.style[name] !== undefined) return n.style[name];
    return undefined;
  };
  const sum = String(value)
    .replace(/var\((--[\w-]+)(?:,\s*([^()]*))?\)/g, (_, name, other) => set(name) ?? other ?? '0')
    .replace(/(\d)px\b/g, '$1').replace(/\bcalc\(/g, '(').replace(/\b(max|min)\(/g, 'Math.$1(');
  if (!/^[\d\s.+\-*/(),]+$/.test(sum.replace(/Math\.(?:max|min)\(/g, '('))) throw new Error(`styles: not a length: ${value}`);
  return Number(new Function(`return ${sum}`)());
}

let rules = null;
/** { property: value } of `el`. `at` says which @-rules hold, by their first line; none does otherwise. */
export function styleOf(el, at = () => false) {
  rules ||= rulesOf(styles().replace(/\/\*[\s\S]*?\*\//g, ''));
  const found = [];
  rules.forEach((rule, order) => {
    if (!rule.at.every(at)) return;
    const own = rule.selectors.filter((s) => fit(el, s)).map(weight);
    if (own.length) found.push({ rule, order, heavy: Math.max(...own) });
  });
  found.sort((a, b) => a.heavy - b.heavy || a.order - b.order);
  const out = {}, firm = new Set();
  for (const { rule } of found) {
    for (const line of split(rule.body, /;/)) {
      const [, prop, raw] = /^([\w-]+)\s*:\s*([\s\S]*)$/.exec(line) || [];
      if (!prop) continue;
      const strong = /!important$/.test(raw);
      for (const [name, value] of longhand(prop, raw.replace(/\s*!important$/, ''))) {
        if (firm.has(name) && !strong) continue;
        if (strong) firm.add(name);
        out[name] = value;
      }
    }
  }
  return out;
}
