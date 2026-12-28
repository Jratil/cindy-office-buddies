// Bundles the modules of src/ into one classic script for the plugin's page (Cindy only runs scripts from files of the same
// origin there), one for the logic page, the self-contained page Cindy opens from its title bar, and a preview on demo data.
//
// Each module becomes a function that returns its exports; its ID is its path below src/ without `.js`. Imports have to be
// `import { a, b } from './x.js';`, exports `export function|const|let|class name`, and an exported name is unique.
//
// The board comes from vendor/multica (scripts/multica.mjs): its modules are bundled into one function that gives out the names
// its scripts/parts.mjs lists, and its styles, its worker and its tools go into the plugin as they are.
//
// The comments and the layout of the sources stay behind (lean.mjs): a browser keeps the text of a script for as long as the
// page is open, and the page in the sidebar may have 4 MB at most.

import fs from 'node:fs';
import path from 'node:path';
import { leanScript, leanStyle } from './lean.mjs';
import { VENDOR, problem } from './multica.mjs';

const root = path.resolve(import.meta.dirname, '..');
const src = path.join(root, 'src');

if (problem()) throw new Error(`vendor/multica ${problem()}: node scripts/multica.mjs`);
const parts = await import(path.join(VENDOR, 'scripts', 'parts.mjs'));
/** What stands in for a module of the office: the modules of the board, and the names that can be imported from them. */
export const PACKAGES = { 'multica/page': [parts.PAGE_MODULES, parts.PAGE_EXPORTS], 'multica/logic': [parts.LOGIC_MODULES, parts.LOGIC_EXPORTS] };

// A module may only import from modules listed before it.
export const VIEW_MODULES = [
  'shared/util',
  'ui/motion',
  'demo/democlock',
  'office/path',
  'shared/i18n',
  'office/arrange',
  'office/answers',
  'office/sounds',
  'office/history',
  'office/newcomers',
  'requirements/groups',
  'office/sentwork',
  'office/model',
  'requirements/requirements',
  'requirements/message',
  'office/only',
  'office/oneliner',
  'office/corners',
  'office/grid',
  'office/lounge',
  'office/benches',
  'office/openplan',
  'office/classicplan',
  'office/roomsplan',
  'office/layout',
  'office/helpers',
  'office/cues',
  'office/routines',
  'office/summary',
  'office/palette',
  'office/myoffice',
  'office/seasons/sky',
  'office/seasons/weather',
  'office/sprites',
  'office/openart',
  'office/seasons/santa',
  'office/seasons/newyear',
  'looks/custom',
  'looks/lookpresets',
  'office/robot',
  'office/cornerart',
  'office/meetingview',
  'office/furniture',
  'office/away',
  'office/watering',
  'office/meeting',
  'office/meetingpanel',
  'office/behavior',
  'office/render',
  'shared/png',
  'report/photo',
  'report/report',
  'search/search',
  'summaries/sumsettings',
  'demo/demo',
  'demo/demohandouts',
  'host/opening',
  'ui/placement',
  'search/searchui',
  'ui/changes',
  'ui/tips',
  'host/kvstore',
  'looks/customstore',
  'looks/customui',
  'host/pictures',
  'host/apphost',
  'office/notes',
  'multica/page',
  'workbench/parts',
  'ui/askedwords',
  'ui/sentlist',
  'ui/personcard',
  'workbench/reqform',
  'workbench/reqs',
  'workbench/handle',
  'workbench/frame',
  'ui/officemenu',
  'ui/notespanel',
  'ui/trycard',
  'app',
];
export const LOGIC_MODULES = ['shared/util', 'office/arrange', 'shared/i18n', 'office/answers', 'office/sounds', 'office/history', 'office/newcomers', 'requirements/groups', 'office/sentwork', 'office/model', 'office/palette', 'office/sprites', 'looks/custom', 'looks/lookpresets', 'host/origins', 'host/folders', 'host/handed', 'host/opening', 'host/asked', 'host/ownwords', 'host/sessions', 'requirements/requirements', 'host/senders', 'host/stats', 'host/kvstore', 'requirements/message', 'requirements/book', 'requirements/joined', 'requirements/handout', 'requirements/reqcard', 'requirements/reqtools', 'looks/customstore', 'looks/customui', 'shared/png', 'looks/looktools', 'search/search', 'host/viewtool', 'search/chatsearch', 'summaries/sumsettings', 'summaries/summaries', 'multica/logic', 'logic'];

function transform(name, MODULES, from = src) {
  const file = path.join(from, `${name}.js`);
  // What follows goes line by line, so an import over several lines becomes one.
  const code = fs
    .readFileSync(file, 'utf8')
    .replace(/^import\s*\{([^}]*)\}\s*from\s*('[^']+');/gm, (_, names, from) => `import { ${names.replace(/\s+/g, ' ').trim()} } from ${from};`);
  const exportsList = [];
  const lines = code.split('\n').map((line) => {
    if (/^import\s/.test(line)) {
      const at = line.match(/^import\s*\{[^}]*\}\s*from\s*'((?:\.\/|(?:\.\.\/)+)(?:[\w-]+\/)*[\w-]+)\.js';\s*$/);
      if (!at) {
        throw new Error(`${name}.js: unsupported import form: ${line}`);
      }
      const dep = path.posix.join(path.posix.dirname(name), at[1]);
      if (dep.startsWith('../')) throw new Error(`${name}.js imports ${at[1]}.js, which is outside src/`);
      if (MODULES.indexOf(dep) < 0 || MODULES.indexOf(dep) >= MODULES.indexOf(name)) {
        throw new Error(`${name}.js imports ${dep}.js which is not built before it`);
      }
      return '';
    }
    const m = line.match(/^export\s+(?:async\s+)?(function\*?|const|let|class)\s+([A-Za-z_$][\w$]*)/);
    if (m) {
      exportsList.push(m[2]);
      return line.replace(/^export\s+/, '');
    }
    if (/^export\s/.test(line)) throw new Error(`${name}.js: unsupported export form: ${line}`);
    return line;
  });
  return { name, body: lines.join('\n'), exportsList };
}

const scope = (exportsList, body) => `const { ${exportsList.join(', ')} } = (function () {\n${body}\nreturn { ${exportsList.join(', ')} };\n})();`;

/** The modules of a package in a function of their own, which returns `names`. */
function bundlePackage([modules, names], print) {
  const inner = modules.map((name) => {
    const mod = transform(name, modules, path.join(VENDOR, 'src'));
    return `// -- ${name}.js --\n` + print(scope(mod.exportsList, mod.body), `multica: ${name}.js`);
  });
  return `const {${names}} = (function(){\n${inner.join('\n')}\nreturn {${names}};\n})();`;
}

/** The modules as one classic script, with every comment when it is not `lean` (for test/package/lean-bundle.test.js). */
export function buildBundle(MODULES, globalName, banner, tail = '', lean = true) {
  const print = lean ? leanScript : (code) => code;
  const seen = new Map();
  const scripts = [];
  const all = [];
  for (const name of MODULES) {
    const board = PACKAGES[name], mod = board ? { exportsList: board[1] } : transform(name, MODULES);
    for (const e of mod.exportsList) {
      if (seen.has(e)) throw new Error(`export "${e}" defined in both ${seen.get(e)}.js and ${name}.js`);
      seen.set(e, name);
      all.push(e);
    }
    scripts.push(`// ---- ${name}.js ----\n` + (board ? bundlePackage(board, print) : print(scope(mod.exportsList, mod.body), `${name}.js`)));
  }
  if (globalName) scripts.push(print(`root.${globalName} = { ${all.join(', ')} };`));
  // Not in a block comment: the "*/" in "src/**/*.js" would end it.
  return (
    `// ${banner} Generated by scripts/build.mjs from src/**/*.js; do not edit by hand.\n` +
    (lean ? '// The comments are in the sources; the names and lines here are theirs (scripts/lean.mjs).\n' : '') +
    `(function (root) {\n"use strict";\n${scripts.join('\n\n')}` +
    (tail ? `\n${tail}` : '') +
    `\n})(typeof self !== 'undefined' ? self : globalThis);\n`
  );
}

function read(p) {
  return fs.readFileSync(p, 'utf8');
}

function write(p, content) {
  fs.mkdirSync(path.dirname(p), { recursive: true });
  const prev = fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : null;
  if (prev !== content) fs.writeFileSync(p, content);
  return p;
}

/** `s` with `from` replaced by `to`, whatever `$` stands in it. */
function put(s, from, to, what) {
  const at = s.indexOf(from);
  if (at < 0) throw new Error(`office.html: ${from} not found for ${what}`);
  return s.slice(0, at) + to + s.slice(at + from.length);
}

/** The bundle as the text of an inline script, where nothing may end the element. */
function inlineScript(bundle) {
  if (bundle.includes('<!--')) throw new Error('view bundle: "<!--" would change how an inline script ends');
  return bundle.replace(/<\/script/gi, '<\\/script');
}

function inlineStyle(css) {
  if (/<\/style/i.test(css)) throw new Error('office.css: "</style" would end an inline stylesheet');
  return css;
}

/**
 * The page Cindy opens in its right sidebar from the button in the title bar (an MCP Apps view). Cindy serves it as one
 * document of at most 4 MB on an origin of its own, so styles and code are inline, and gives it the MCP Apps SDK under its
 * bare name. The handlers are set before it connects, so that no notification is missed. Cindy sizes the tab itself.
 */
export function appViewPage({ template, css, bundle, version }) {
  if (!/^[0-9A-Za-z.+-]{1,40}$/.test(String(version))) throw new Error(`package.json: odd version ${version}`);
  const boot = [
    "import { App } from '@modelcontextprotocol/ext-apps';",
    `const app = new App({ name: 'Cindy Office Buddies', version: '${version}' }, {}, { autoResize: false });`,
    'app.onhostcontextchanged = () => CindyOffice.hostContextChanged && CindyOffice.hostContextChanged();',
    'app.onteardown = async () => ({});',
    'await app.connect();',
    "CindyOffice.boot({ mode: 'app', app });",
  ].join('\n');
  let page = put(template, '<html lang="zh-CN">', '<html lang="zh-CN" data-surface="app">', 'app-view.html');
  // The page follows the host's theme (app.js sets color-scheme by it).
  page = put(page, '<meta name="viewport" content="width=device-width, initial-scale=1">', '<meta name="viewport" content="width=device-width, initial-scale=1">\n<meta name="color-scheme" content="light dark">', 'app-view.html');
  page = put(page, '<!--STYLE-->', `<style>\n${inlineStyle(css)}\n</style>`, 'app-view.html');
  return put(page, '<!--SCRIPT-->', `<script>\n${inlineScript(bundle)}\n</script>\n<script type="module">\n${boot}\n</script>`, 'app-view.html');
}

/** The page's styles as they are written, in the order they apply. */
export const styles = () => [path.join(src, 'view/office.css'), ...parts.STYLES.map((file) => path.join(VENDOR, 'src', file)), path.join(src, 'workbench/frame.css')].map(read).join('\n');

/** The files of a folder, by their paths in it. */
function filesOf(folder, at = '') {
  return fs.readdirSync(path.join(folder, at), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? filesOf(folder, path.posix.join(at, e.name)) : [path.posix.join(at, e.name)])).sort();
}

// The tools of the board, and what they are called in Chinese, are the package's.
function withTools(file) {
  const own = JSON.parse(read(path.join(root, file))), given = JSON.parse(read(path.join(VENDOR, file)));
  if (Array.isArray(own.tools)) own.tools = own.tools.map((tool) => (parts.TOOLS.includes(tool.name) ? given.tools.find((x) => x.name === tool.name) : tool));
  else for (const name of parts.TOOLS) own.tools[name] = given.tools[name];
  return JSON.stringify(own, null, 2) + '\n';
}

/** Everything the build writes, by its path. */
export function outputs() {
  const bundle = buildBundle(VIEW_MODULES, 'CindyOffice', 'Cindy Office Buddies view bundle.');
  const logic = buildBundle(LOGIC_MODULES, null, 'Cindy Office Buddies logic page (main.js).', 'startLogicPage();');
  const css = leanStyle(styles());
  // Without the notes in the markup.
  const template = read(path.join(src, 'view', 'office.html')).replace(/^[ \t]*<!--(?!STYLE-->|SCRIPT-->)(?:(?!-->)[\s\S])*-->[ \t]*\n/gm, '');
  const { version } = JSON.parse(read(path.join(root, 'package.json')));
  const out = new Map();

  // The plugin's page: files of the same origin only, no inline script.
  out.set('plugin/office.js', bundle);
  out.set('plugin/main.js', logic);
  out.set('plugin/boot.js', "/* Starts the office view inside Cindy. */\nCindyOffice.boot({ mode: 'plugin' });\n");
  out.set('plugin/office.css', css);
  const page = template
    .replace('<!--STYLE-->', '<link rel="stylesheet" href="office.css">')
    .replace('<!--SCRIPT-->', '<script src="office.js"></script>\n<script src="boot.js"></script>');
  out.set('plugin/main-view.html', page);
  out.set('plugin/app-view.html', appViewPage({ template, css, bundle, version }));
  for (const file of ['plugin/ghost.json', 'plugin/locales/zh-CN.json']) out.set(file, withTools(file));
  for (const file of filesOf(path.join(VENDOR, parts.WORKER))) out.set(`plugin/node/${file}`, read(path.join(VENDOR, parts.WORKER, file)));

  // For development: the real logic page and view against a fake `cindy`.
  out.set(
    'dev/harness.html',
    template
      .replace('<!--STYLE-->', '<link rel="stylesheet" href="../plugin/office.css">')
      .replace(
        '<!--SCRIPT-->',
        '<script src="fake-cindy.js"></script>\n<script src="../plugin/main.js"></script>\n<script src="../plugin/office.js"></script>\n<script>CindyOffice.boot({ mode: \'plugin\' });</script>',
      ),
  );

  // The preview: one file on demo data.
  const preview = put(
    put(template, '<!--STYLE-->', `<style>\n${inlineStyle(css)}\n</style>`, 'the preview'),
    '<!--SCRIPT-->',
    `<script>\n${inlineScript(bundle)}\n</script>\n<script>CindyOffice.boot({ mode: 'standalone' });</script>`,
    'the preview',
  );
  out.set('docs/design/office-preview.html', preview);
  return out;
}

export function build() {
  const files = outputs();
  for (const file of filesOf(path.join(root, 'plugin/node'))) if (!files.has(`plugin/node/${file}`)) fs.rmSync(path.join(root, 'plugin/node', file));
  return [...files].map(([file, content]) => write(path.join(root, file), content));
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const files = build();
  for (const f of files) console.log('built', path.relative(root, f));
}
