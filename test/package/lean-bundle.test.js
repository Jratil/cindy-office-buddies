// The code and the styles without comments and layout (scripts/lean.mjs): first the awkward cases one by one, then what is
// shipped beside the same with every comment.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import vm from 'node:vm';
import { leanScript, leanStyle, readsAs } from '../../scripts/lean.mjs';
import { buildBundle, outputs, styles, LOGIC_MODULES, PACKAGES, VIEW_MODULES } from '../../scripts/build.mjs';

const digest = (text) => createHash('sha256').update(text).digest('hex').slice(0, 16);
/** What a script makes of `names`, as text. */
const run = (code, names) => vm.runInNewContext(`${code}\n;JSON.stringify([${names}].map((v) => (typeof v === 'function' ? v() : v) ?? 'nothing'))`);

test('comments, indentation, blank lines and the blanks beside brackets go; each line stays a line', () => {
  const code = [
    '// a note',
    'const a = 1; // a note after code',
    '',
    '  /** a block',
    '   * over lines',
    '   */',
    'function f(x , { y = 2, z } = {}) {',
    '  // inside a function',
    '  if (x > a) {',
    "    return { x, sum: x + y, kind: z ? 'z' : 'none', list: [x, -y] };  ",
    '  } else if (!x) return (y);',
    '  for (let i = 0; i < 2; i++) x += i;',
    '\treturn x +',
    '    // between operands',
    '    y; /* a block after code,',
    '    its end on the next line */',
    '}',
    '',
  ].join('\n');
  assert.deepEqual(leanScript(code).split('\n'), [
    'const a = 1;',
    'function f(x,{y = 2,z} = {}){',
    'if(x > a){',
    "return {x,sum:x + y,kind:z ? 'z' : 'none',list:[x,-y]};",
    '} else if(!x) return (y);',
    'for(let i = 0; i < 2; i++) x += i;',
    'return x +',
    'y;',
    '}',
  ]);
});

test('strings, templates and regular expressions keep every character, whatever they look like', () => {
  const kept = [
    '`first\n    // not a comment\n  /* nor this */\n\n  last  `',
    'String.raw`\n    // \\x  ${1}\n`',
    '`$ {  } \\` \\${ // no  $`',
    "'one \\\n    // in a continued string  \\\n  two'",
    "'https://a.b//c  , d'",
    '"/* no */  it\'s ` ${x}"',
    "'it\\'s  \"two\" \\\\'",
    '/[/"\'`]  +\\/\\/ [\\]/ ] {2}/g',
    "/it's  `${/",
  ];
  const lean = leanScript(`const all = [\n  ${kept.join(',\n  ')},\n];`);
  assert.equal(lean, `const all = [\n${kept.join(',\n')},\n];`);
});

test('the reading follows templates into their expressions, and tells a division from a regular expression', () => {
  const code = [
    "const list = [ { n: 1, s: '}' }, { n: 2, s: '`' } ];",
    'const nested = `<ul>${ list.map((x) => `',
    '    <li title="${ x.s /* the text */ }">${ `  ${ { a: { n: x.n } }.a.n }  ` }</li>',
    "    // ${ x.n > 1 ? `it's` : \"`\" }`).join(' , ') }",
    '  </ul>`;',
    'let n = 8, g = 2, 数 = 4, it = { return: 16 };',
    "const divided = [ n / 2 / g, 数 / g, (n) / g, list.length / g, [n][0] / g, { valueOf() { return 6 } } / g, `${n}` / g, n++ / g, it.return / g ]; // '",
    "const matched = [ /a /g, 'a b/ c'.split(/ b\\/ /), typeof /[`'\"/]/, `x`.replace(/`|'|x/g, '\"'), .../ '/.source ].map(String);",
    "const sides = ((a, b) => a / b)(6, 3) / 1 + (() => /'/)().source.length;",
    "function f(s) { return /[ ']/.test(s) / 1; }",
    'class K { #in = 8; get half() { return this.#in / (1 , g) / 1; } }',
    'n /= 3 / 1; // `',
  ].join('\n');
  const lean = leanScript(code);
  const names = 'nested, divided, matched, sides, f("a b"), f("ab"), new K().half, n';
  assert.equal(run(lean, names), run(code, names));
  assert.equal(JSON.parse(run(lean, 'nested'))[0], '<ul>\n    <li title="}">  1  </li>\n    // ` , \n    <li title="`">  2  </li>\n    // it\'s\n  </ul>');
  assert.ok(lean.includes('const divided = [n / 2 / g,数 / g,(n) / g,list.length / g,[n][0] / g,{valueOf(){return 6}} / g,`${n}` / g,n++ / g,it.return / g];'));
  assert.ok(lean.includes('return this.#in / (1,g) / 1;'));
  assert.doesNotMatch(lean, /the text|\/\/ ['`]$/m);
});

test('a line break stays where there is one, with or without a comment, so automatic semicolons do not move', () => {
  const code = ['let x = 1', 'let z = 5', 'let y = x', '/* note */', 'y++', 'x', '// note', '', '++z', 'function g() {', '  return /* why', '  */ 1', '}', 'function h() {', '  return', '  // why', '  1', '}', 'const s = x /* a', 'b */ - 1'].join('\n');
  const lean = leanScript(code);
  assert.deepEqual(lean.split('\n'), ['let x = 1', 'let z = 5', 'let y = x', 'y++', 'x', '++z', 'function g(){', 'return', '1', '}', 'function h(){', 'return', '1', '}', 'const s = x', '- 1']);
  assert.equal(run(lean, 'y, z, g, h, s'), run(code, 'y, z, g, h, s'));
  assert.equal(run(lean, 'y, z, g, h, s'), '[2,6,"nothing","nothing",0]');
});

test('a blank stays where two signs or words would run together', () => {
  const code = 'let a = 3, b = 2; const all = [ a + +b, a - -b, a + ++b, a - --b, a+ + +b, 1 .toFixed( 1 ), typeof a, a in [ 0, 1, 2, 3 ], a < !b, a / /1/.source, a/**/in/**/{ 3: 1 } ];';
  const lean = leanScript(code);
  assert.equal(lean, 'let a = 3,b = 2; const all = [a + +b,a - -b,a + ++b,a - --b,a+ + +b,1 .toFixed(1),typeof a,a in [0,1,2,3],a < !b,a / /1/.source,a in {3:1}];');
  assert.equal(run(lean, 'all'), run(code, 'all'));
});

test('the compiler confirms a reading: no part of a string, template or regular expression passes for a blank, and no regular expression for a division', () => {
  const split = (text) => text.split('|'); // a blank, a token, a blank, a token …
  for (const right of ["|a| |=| /* c */ |b|\n  // d\n|++||c|", '|a| |=| |`x  ${| |b| |}  ${|| 1||} y`', "|a| |=| |'b  c'|\t|/| |/[d  e]/|", '|(||a||)| |/| |2| |/| |/3/|']) assert.ok(readsAs(split(right)), right);
  for (const wrong of ["|'a| |b'", '|"a| |b"', "|'a\\|\n|b'", '|`a| |b`', '|`a|\n  |b`', '|String.raw`a| |b`', '|`${1} a| |b`', '|x = /a| |b/', '|x = /[a| |b]/', '|x = /[ -| |]/u', '|if (a) ||/||b||/||.test(c)', '|{ }|\n|/||b||/||g']) {
    new vm.Script(wrong.replaceAll('|', '')); // the code is fine
    assert.ok(!readsAs(split(wrong)), wrong);
  }
});

test('code that does not compile is refused, and so is code it cannot be sure of', () => {
  assert.throws(() => leanScript('const = ;\n// note', 'a.js'), /^Error: a\.js: does not compile: /);
  assert.throws(() => leanScript("const a = 'no end;", 'a.js'), /does not compile/);
  assert.throws(() => leanScript('const a = `${1', 'a.js'), /does not compile/);
  // After a bracket or a name only the meaning of the code tells what "/" is.
  for (const code of ["if (a) /it's  /.test(b);", 'if (a) /x  y/.test(b);', 'if (a) { }\n/[ `]/.test(b);', 'function* g() { yield /a  b/; }']) {
    new vm.Script(code); // it is fine
    assert.throws(() => leanScript(code, 'a.js'), /^Error: a\.js: a regular expression in it reads like a division; write it as \(\/…\/\)$/, code);
  }
  assert.equal(leanScript("if (a) (/it's  /).test(b);"), "if(a) (/it's  /).test(b);");
});

test('styles: strings, url(), calc() and custom properties stay whole; a blank goes only where the grammar skips it', () => {
  const css = [
    '/* a note with "quotes", { and } */',
    ':root {',
    '  --gap:  calc(1px  +  2px);   /* a script may read this value: it stays as it is */',
    '  --font: "A; B",  serif;',
    '}',
    '',
    '.a  .b > .c, .a :hover, .d:not(.e) .f,',
    '.k   ~  .l {',
    '    color: red;',
    "    content: \"/* no */  ; } // 'x'\";",
    '    width: calc( 100%  -  (2 * 8px) );   margin: -1px  0 ;',
    '    background: url(data:image/png;base64,a//b/*c*/), url("a  b.png");',
    '    transition: color 1s,',
    '      /* and then */',
    '      top 2s',
    '}',
    '@media screen and (min-width: 10px)  and (max-width: 20px) { .g { top: 0; } .h { left: 0 } }',
    '.i/**/.j { top: 0 }  .k/* a */ .l { top: 0 } /* the',
    'end */',
    ".m::before { content: '\\'  \\\\'; } .p\\:q[data-x=\"a  b\"] { font: 12px/1.5 var(--font, serif) !important }",
  ].join('\n');
  assert.deepEqual(leanStyle(css).split('\n'), [
    ':root{',
    '--gap:calc(1px  +  2px);',
    '--font:"A; B",  serif;',
    '}',
    '.a .b > .c, .a :hover, .d:not(.e) .f,',
    '.k ~ .l{',
    'color:red;',
    "content:\"/* no */  ; } // 'x'\";",
    'width:calc( 100% - (2 * 8px) );margin:-1px 0;',
    'background:url(data:image/png;base64,a//b/*c*/), url("a  b.png");',
    'transition:color 1s,',
    'top 2s',
    '}',
    '@media screen and (min-width: 10px) and (max-width: 20px){.g{top:0;}.h{left:0}}',
    '.i/**/.j{top:0}.k .l{top:0}',
    ".m::before{content:'\\'  \\\\';}.p\\:q[data-x=\"a  b\"]{font:12px/1.5 var(--font, serif) !important}",
  ]);
  assert.equal(leanStyle(leanStyle(css)), leanStyle(css), 'there is nothing left to take out');
  assert.throws(() => leanStyle('.a { content: "no end; }'), /styles: no end to "no end/);
});

// ── What is shipped ─────────────────────────────────────────────────────────────────────────────

const built = outputs();
const lean = built.get('plugin/office.js');
const full = buildBundle(VIEW_MODULES, 'CindyOffice', 'The same with every comment.', '', false);
const logic = built.get('plugin/main.js');
/** How many notes a bundle has: its banner's two lines, and the name of each module, those inside a package included. */
const notes = (modules) => 2 + modules.reduce((n, name) => n + 1 + (PACKAGES[name]?.[0].length || 0), 0);

test('both pages of the office, the preview and the logic page carry the lean code, with the names of its modules', () => {
  const modules = (code) => Array.from(code.matchAll(/^\/\/ ---- (.+)\.js ----$/gm), ([, name]) => name);
  assert.ok(full.split('\n').filter((line) => /^\s*\/\//.test(line)).length > 1000, 'there is something to take out');
  for (const [code, names, title] of [[lean, VIEW_MODULES, 'view bundle.'], [logic, LOGIC_MODULES, 'logic page (main.js).']]) {
    assert.ok(code.startsWith('// Cindy Office Buddies ' + title), 'the banner stays');
    assert.deepEqual(modules(code), names);
    assert.equal(code.split('\n').filter((line) => /^\s*(?:\/\/|\/\*)/.test(line)).length, notes(names), 'no other note');
  }
  assert.ok(lean.length < full.length * 0.75, `${lean.length} of ${full.length}`);
  for (const file of ['plugin/app-view.html', 'docs/design/office-preview.html']) {
    const page = built.get(file);
    assert.ok(page.includes(`<script>\n${lean}\n</script>`), file);
    assert.ok(page.includes(`<style>\n${built.get('plugin/office.css')}\n</style>`), file);
  }
  for (const [file, text] of built) if (file.endsWith('.html')) assert.equal(text.includes('<!--'), false, `${file}: a note in the markup`);
});

test('and the rules of the styles, word for word', () => {
  const css = styles(), shipped = built.get('plugin/office.css');
  const code = (text) => text.replace(/\/\*[^]*?\*\//g, ' ');
  const strings = (text) => code(text).match(/"[^"]*"|'[^']*'/g);
  const rules = (text) => code(text).replace(/\s+/g, ' ').replace(/ ?([{};]) ?/g, '$1').replace(/: /g, ':').trim();
  assert.ok(strings(css).length > 100);
  assert.equal(digest(strings(shipped).join()), digest(strings(css).join()));
  assert.equal(digest(rules(shipped)), digest(rules(css)));
  assert.ok(shipped.length < css.length * 0.9, `${shipped.length} of ${css.length}`);
});

/**
 * Runs in a Node of its own, where the parser Node carries for itself can be had: a digest of the syntax tree of
 * each statement, how many comments there are, and a digest of the text of every template that spans lines.
 */
function trees() {
  let parse;
  try {
    ({ parse } = require('internal/deps/acorn/acorn/dist/acorn'));
  } catch {
    return process.stdout.write('null');
  }
  const { createHash } = require('node:crypto');
  const digest = (text) => createHash('sha256').update(text).digest('hex').slice(0, 16);
  const read = (code) => {
    const spanning = [];
    const plain = (key, v) => {
      if (v?.type === 'TemplateElement' && v.value.cooked?.includes('\n')) spanning.push(v.value.cooked);
      return key === 'start' || key === 'end' || key === 'raw' ? undefined : v;
    };
    let comments = 0;
    const program = parse(code, { ecmaVersion: 'latest', onComment: () => comments++ });
    const statements = program.body[0].expression.callee.body.body.map((statement) => digest(JSON.stringify(statement, plain)));
    return { statements, comments, templates: spanning.length, text: digest(JSON.stringify(spanning)) };
  };
  process.stdout.write(JSON.stringify(JSON.parse(require('node:fs').readFileSync(0, 'utf8')).map(read)));
}

test('another parser reads the same code from both: every statement, name, string, template and regular expression', (t) => {
  const logicFull = buildBundle(LOGIC_MODULES, null, 'The same with every comment.', 'startLogicPage();', false);
  const child = spawnSync(process.execPath, ['--expose-internals', '-e', `(${trees})()`], { input: JSON.stringify([full, lean, logicFull, logic]), encoding: 'utf8' });
  assert.equal(child.status, 0, child.stderr.slice(-400));
  const read = JSON.parse(child.stdout);
  if (!read) return t.skip('this Node has no parser to ask');
  assert.ok(read[0].templates > 30, `${read[0].templates} pieces of templates span lines`);
  for (const [a, b, modules, end] of [[read[0], read[1], VIEW_MODULES, 'root.CindyOffice'], [read[2], read[3], LOGIC_MODULES, 'startLogicPage()']]) {
    const names = ['"use strict"', ...modules, end];
    assert.deepEqual([a.statements.length, b.statements.length], [names.length, names.length]);
    assert.deepEqual(names.filter((_, i) => a.statements[i] !== b.statements[i]), []);
    assert.deepEqual([b.templates, b.text], [a.templates, a.text]);
    assert.equal(b.comments, notes(modules), 'no comment but the banner and the names of the modules');
  }
});

/** The names of a function's parameters; `{}` for one taken apart in its head. */
function parameters(f) {
  const text = String(f);
  const names = [];
  let depth = 0, from = 0;
  for (let i = text.indexOf('('); ; i++) {
    if ('([{'.includes(text[i]) && depth++ === 0) from = i + 1;
    const end = ')]}'.includes(text[i]) && --depth === 0;
    if (end || (text[i] === ',' && depth === 1)) {
      names.push(text.slice(from, i).replace(/=[^]*/, '').trim());
      from = i + 1;
    }
    if (end) return names.filter(Boolean).map((name) => (name.startsWith('{') ? '{}' : name));
  }
}

/** Runs in a bundle's own world before it: the clock stands still, dice fall the same way, canvases note what is drawn. */
function still() {
  const at = new Date(2026, 11, 22, 14, 30).getTime();
  globalThis.Date = class extends Date { constructor(...a) { super(...(a.length ? a : [at])); } static now() { return at; } };
  let seed = 7;
  Math.random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  globalThis.ImageData = class { constructor(data, width, height) { Object.assign(this, { data, width, height }); } };
  globalThis.drawn = [];
  const say = (v) => (typeof v === 'object' ? (v?.data ? v.data.join() : `${v?.width} × ${v?.height}`) : v);
  globalThis.OffscreenCanvas = class {
    constructor(width = 0, height = 0) { Object.assign(this, { width, height, style: {} }); }
    getContext() {
      return this.context ??= new Proxy({ canvas: this }, {
        get: (o, k) => (k in o ? o[k] : k === 'measureText' ? (s) => ({ width: String(s).length * 6 }) : (...a) => { drawn.push(k + a.map(say)); }),
        set: (o, k, v) => { o[k] = v; drawn.push(`${k}=${say(v)}`); return true; },
      });
    }
  };
}

/** Runs there after it: draws the demo office a few seconds in, and lets `trial` call a function with values that go by its parameters' names. */
function office(co, digest) {
  const now = Date.now(), DAY = 864e5, t = co.makeT('zh-CN'), canvas = new OffscreenCanvas(900, 700);
  const snapshot = co.demoSnapshot(0, now, 'zh'), model = co.buildModel(snapshot, { now }), { entities, teams } = model, people = [...entities.values()];
  const layout = co.buildLayout(teams, 60, new Map(), { entities, style: 'open', me: true });
  const hall = new co.Office(layout, { now, seed: 7 }), renderer = new co.Renderer(canvas);
  hall.setQueue(co.ownerQueue(model));
  hall.sync(entities, now);
  for (let tick = 1; tick <= 60; tick++) hall.tick(now + tick * co.TICK_MS);
  renderer.setTheme(co.THEMES.light);
  renderer.setLayout(layout);
  renderer.resize(layout, 1, 2);
  renderer.draw({ reduced: false, office: hall, model, tick: 60, now: now + 60 * co.TICK_MS, bubbles: new Map([[people[0].id, { text: '改好了', kind: 'say', until: Infinity }]]), hoverId: people[0].id, selectedId: people[0].id, xmas: true, t, lang: 'zh', helpers: co.planHelpers(entities, layout.desks) });

  const rows = [
    { id: 'i1', key: 'ABC-12', name: '小满', path: 'issue', title: '修 <登录>', status: 'in_progress', priority: 'high', kind: 'comment', body: '见 `a b`', author: '小满', assignee: '小满', project: '官网', labels: ['bug'], when: now, at: now, updatedAt: now, facts: { properties: [{ name: '大小', value: 'L' }], blockedBy: ['ABC-1'] } },
    { id: 'i2', key: 'ABC-13', name: '小周', path: 'issue list', title: '写周报', status: 'done', kind: 'read', body: '@小满 改好了吗？', parentId: 'i1', summary: '看', group: 'core', when: now - DAY, at: now - DAY },
  ];
  const wall = co.demoRequirements('zh', now), blocks = teams.map(co.blockKey);
  const values = {};
  const given = (names, ...some) => { for (const name of names.split(' ')) values[name] = some; };
  given('t', t);
  given('model', model);
  given('entities', entities);
  given('e a b entity', ...people);
  given('team', ...teams);
  given('teams', teams);
  given('order', blocks);
  given('key keys', blocks[0], 'status');
  given('list items rows comments', rows, wall);
  given('issue item detail s view', ...rows);
  given('v value raw', 3, 'open', wall, rows, rows[0], null);
  given('now ts at since', now, now - 5e6, now - 3 * DAY, now - 100 * DAY);
  given('ms', 0, 61000, 2 * DAY);
  given('date d', new Date(), new Date(2027, 0, 1, 0, 3), new Date(2026, 6, 1, 23), new Date(2026, 1, 17));
  given('lang uiLocale', 'zh', 'en');
  given('pref reduced grey full big outlined', true, false, null);
  given('text str content body title query label name path', '', '# 今天\n- [x] 改 **登录页** `a b`\n\n> 引用 <b> & "c"\n| a | b |\n| - | - |\n| 1 | 2 |', 'issue list', '/Users/x/官网', 'https://example.com/x?y=1#z', '@小满 改好了吗？');
  given('status kind id code', 'done', 'in_progress', 'agent', 'demo', 'full', 'TIMEOUT');
  given('th theme', ...Object.values(co.THEMES));
  given('facing', 'down', 'up', 'left', 'right');
  given('fill hex c', '#417cdd', '#fff', 'rgba(1, 2, 3, 0.5)');
  given('g', canvas.getContext());
  given('addLink', () => 0);
  given('ctx opts', { t, now, lang: 'en', year: 2026 });
  given('x y w h r n i size frame dpr level year days max delta cx cy rx ry x0 y0 x1 y1 lo hi seed', 1, 4, 3, 12);
  given('{}', Object.fromEntries(Object.entries(values).map(([name, [first]]) => [name, first])));

  const show = (v, around = []) => {
    if (typeof v === 'function') return `function ${v.name} ${v.length}`;
    if (v === null || typeof v !== 'object') return `${typeof v} ${Object.is(v, -0) ? '-0' : String(v)}`;
    if (around.includes(v) || around.length > 6) return '…';
    if (ArrayBuffer.isView(v)) return v.constructor.name + v.join();
    if (v instanceof Date || v instanceof Error) return String(v);
    if (v instanceof Map || v instanceof Set) return v.constructor.name + [...v].map((x) => show(x, [...around, v]));
    return `${v.constructor?.name}{${Object.keys(v).map((k) => `${k}:${show(v[k], [...around, v])}`)}}`;
  };
  globalThis.known = (names) => names.every((name) => Object.hasOwn(values, name));
  globalThis.trial = (f, names) => {
    let answers = 0;
    const said = Array.from({ length: 12 }, (_, i) => {
      try {
        const answer = co[f](...names.map((name, j) => values[name][(i * (j + 1) + j) % values[name].length]));
        answer?.catch?.(() => {});
        answers++;
        return show(answer);
      } catch (error) {
        return String(error);
      }
    });
    return { answers, said: digest(said.join('\n')) };
  };
}

test('both bundles draw the same office, and their exported functions say the same for the same values', () => {
  const [a, b] = [full, lean].map((code) => {
    const world = vm.createContext({ digest });
    vm.runInContext(`(${still})()`, world);
    vm.runInContext(code, world);
    vm.runInContext(`(${office})(CindyOffice, digest)`, world);
    return world;
  });
  assert.ok(a.drawn.length > 10000, `${a.drawn.length} calls of the canvases`);
  assert.deepEqual([b.drawn.length, digest(b.drawn.join('\n'))], [a.drawn.length, digest(a.drawn.join('\n'))]);

  const kinds = (co) => digest(Object.entries(co).map(([name, v]) => name + typeof v).join());
  assert.equal(kinds(b.CindyOffice), kinds(a.CindyOffice));
  let answered = 0;
  const differ = [];
  for (const [name, f] of Object.entries(a.CindyOffice)) {
    if (typeof f !== 'function' || /^class\b/.test(String(f))) continue;
    const names = parameters(f);
    if (!a.known(names)) continue; // it takes what only a page has, or what there is no value for here
    const [x, y] = [a, b].map((world) => {
      try {
        return vm.runInContext(`trial(${JSON.stringify(name)}, ${JSON.stringify(names)})`, world, { timeout: 5000 });
      } catch (error) {
        throw new Error(`${name}: ${error.message}`);
      }
    });
    if (x.answers) answered++;
    if (x.said !== y.said || x.answers !== y.answers) differ.push(name);
  }
  assert.deepEqual(differ, []);
  assert.ok(answered > 200, `${answered} functions answered`);
});
