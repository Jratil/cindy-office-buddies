// Where the office shows in Cindy: the full page from the left navigation (main-view.html), and next to
// any page, a new conversation included, in the right sidebar from the Office Buddies button in Cindy's
// window title bar. Cindy 0.1.168 opens that only as an MCP Apps view: one self-contained document
// Cindy serves on an origin of its own (no relative files, at most 4 MB), reaching the plugin only
// through its office_view tool (src/apphost.js). It replaces the right-sidebar panel (panel.html),
// which is gone. The page is checked as the build makes it (scripts/build.mjs outputs()), so these
// tests do not depend on the generated files being up to date.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { outputs } from '../scripts/build.mjs';

const plugin = path.resolve(import.meta.dirname, '..', 'plugin');
const json = (file) => JSON.parse(fs.readFileSync(path.join(plugin, file), 'utf8'));
const built = outputs();
const appView = built.get('plugin/app-view.html');
const css = built.get('plugin/office.css');

test('the office is a full page of its own file; the sidebar panel is gone', () => {
  const g = json('ghost.json');
  assert.equal(g.mainView.html, 'main-view.html');
  assert.equal(g.panel, undefined, 'no right-sidebar panel: the title-bar view replaces it');
  assert.ok(!fs.existsSync(path.join(plugin, 'panel.html')), 'panel.html is no longer shipped');
  assert.ok(!built.has('plugin/panel.html'), 'nor written by the build');
  const page = built.get('plugin/main-view.html');
  assert.match(page, /<html lang="zh-CN">/, 'the full page has no surface mark');
  assert.match(page, /<script src="office.js"><\/script>\n<script src="boot.js"><\/script>/);
  assert.doesNotMatch(page, /<script>(?!<\/script>)|https?:\/\//, 'same files, no inline script, nothing from outside');
});

test('the title-bar view is one self-contained page: the stylesheet and the bundle inline, nothing loaded from a file or elsewhere', () => {
  assert.match(appView, /^<!doctype html>\n<html lang="zh-CN" data-surface="app">\n<head>\n/);
  const head = appView.slice(0, appView.indexOf('</head>'));
  assert.match(head, /<meta name="color-scheme" content="light dark">/, 'light and dark both');
  assert.ok(appView.includes(`<style>\n${css}\n</style>`), 'office.css inline');
  assert.match(appView, /<script>\n\/\* Cindy Office Buddies view bundle\./, 'the view bundle inline, as a classic script');
  const global = appView.match(/root\.CindyOffice = \{([^}]*)\};/);
  assert.ok(global, 'the bundle sets CindyOffice');
  for (const name of ['boot', 'hostContextChanged']) assert.match(global[1], new RegExp(`\\b${name}\\b`), `CindyOffice.${name}`);
  // Two scripts, neither from a file; nothing else loaded.
  assert.equal((appView.match(/<script\b/gi) || []).length, 2);
  assert.equal((appView.match(/<\/script/gi) || []).length, 2, 'no "</script" inside a script ends it early');
  assert.doesNotMatch(appView, /\b(?:src|href)\s*=\s*["']/i, 'no src= or href= to a file');
  assert.doesNotMatch(appView, /<link\b|@import|https?:\/\//i, 'no stylesheet link, import or address outside');
  assert.doesNotMatch(appView, /<script type="importmap"/, 'Cindy maps the SDK: no import map of our own');
  // Well under Cindy's 4 MB for an MCP Apps page, with room for the SDK Cindy adds.
  assert.ok(Buffer.byteLength(appView) < 2 * 1024 * 1024, `${Buffer.byteLength(appView)} bytes`);
});

test('the title-bar view connects with the SDK Cindy provides, handlers first, then starts the office in app mode', () => {
  const at = appView.indexOf('<script type="module">\n');
  assert.ok(at > appView.indexOf('/* Cindy Office Buddies view bundle.'), 'after the bundle, which defines CindyOffice');
  const mod = appView.slice(at, appView.indexOf('</script>', at));
  const { version } = JSON.parse(fs.readFileSync(path.resolve(import.meta.dirname, '..', 'package.json'), 'utf8'));
  const lines = [
    "import { App } from '@modelcontextprotocol/ext-apps';",
    `const app = new App({ name: 'Cindy Office Buddies', version: '${version}' }, {}, { autoResize: false });`,
    'app.onhostcontextchanged = () => CindyOffice.hostContextChanged && CindyOffice.hostContextChanged();',
    'app.onteardown = async () => ({});',
    'await app.connect();',
    "CindyOffice.boot({ mode: 'app', app });",
  ];
  let from = 0;
  for (const line of lines) {
    const i = mod.indexOf(line, from);
    assert.ok(i >= 0, `in order: ${line}`);
    from = i + line.length;
  }
  assert.equal((mod.match(/\bimport\b/g) || []).length, 1, 'only the SDK, by its bare name');
});

test('in the title-bar view the title is left to the tab, the counters and switches share a row', () => {
  assert.match(css, /html\[data-surface="app"\] \.brand \{ display: none; \}/);
  assert.match(css, /html\[data-surface="app"\] \.stats \{ grid-column: 1; grid-row: 1; \}/);
  assert.match(css, /html\[data-surface="app"\] \.tools \{ grid-column: 2; grid-row: 1;/);
  assert.doesNotMatch(css, /data-surface="panel"/, 'the panel surface is gone');
});

test("the title-bar view takes Cindy's colours from the host variables, with light and dark fallbacks", () => {
  const block = (selector) => {
    const i = css.indexOf(`${selector} {`);
    assert.ok(i >= 0, selector);
    return css.slice(i, css.indexOf('}', i));
  };
  const light = block('html[data-surface="app"]');
  const dark = block('html[data-surface="app"][data-host-theme="dark"]');
  const tokens = {
    '--surface': '--color-background-primary',
    '--surface-elevated': '--color-background-secondary',
    '--text-primary': '--color-text-primary',
    '--text-secondary': '--color-text-secondary',
    '--border-default': '--color-border-primary',
  };
  for (const [token, host] of Object.entries(tokens)) {
    for (const [name, rules] of [['light', light], ['dark', dark]]) {
      const m = rules.match(new RegExp(`${token}: var\\(${host}, ([^;]+)\\);`));
      assert.ok(m, `${name}: ${token} from ${host}`);
      assert.ok(m[1].trim(), `${name}: ${token} has a fallback`);
    }
  }
  assert.match(dark, /color-scheme: dark;/);
  assert.match(css, /html\[data-surface="app"\]\[data-host-theme="light"\] \{ color-scheme: light; \}/);
  // The tokens the page's colours are made of are the ones mapped.
  assert.match(css, /--co-bg: var\(--panel-bg, var\(--surface,/);
  assert.match(css, /--co-paper: var\(--surface-elevated,/);
  assert.match(css, /--co-line: var\(--border-default,/);
});

test('a headless browser started by a script is muted: the office has sounds, and they would take over the owner\'s headphones', () => {
  const dir = path.join(plugin, '../scripts');
  const starts = fs.readdirSync(dir).filter((f) => /\.m?js$/.test(f)).map((f) => [f, fs.readFileSync(path.join(dir, f), 'utf8')]).filter(([, code]) => code.includes('--headless'));
  assert.ok(starts.length, 'there is one (scripts/shot.mjs)');
  for (const [f, code] of starts) assert.ok(code.includes("'--mute-audio'"), f);
});

test('ghost.json: what Cindy lets the plugin do, and no more', () => {
  const g = json('ghost.json');
  assert.deepEqual(g.agent, { companions: true, observe: true, tasks: true, targets: true, hostTools: ['history'] });
  // A picture into the media library; its quick model, for the summaries of conversations (off unless the owner turns them on).
  assert.deepEqual(g.cindy, { media: ['deposit'], text: ['oneshot'] });
  // The plugin's own data folder, for those summaries (summaries.json) and nothing else.
  assert.equal(g.fs, true);
  for (const k of ['network', 'browser', 'shell', 'setup', 'oauth', 'secrets']) assert.equal(g[k], undefined, k);
});

test('ghost.json: a button in the window title bar opens the office page in the right sidebar, through a tool only that page sees', () => {
  const g = json('ghost.json');
  const ui = g.mcpApps.ui;
  assert.deepEqual(ui.resources, [{ uri: 'ui://office-buddies/office', file: 'app-view.html' }]);
  // Only the page can call office_view; the custom-look tools stay the AI's (no UI declaration).
  assert.deepEqual(ui.tools, { office_view: { visibility: ['app'] } });
  const tool = g.tools.find((t) => t.name === 'office_view');
  assert.ok(tool, 'office_view is declared');
  assert.equal(tool.approval, undefined);
  assert.deepEqual(tool.parameters.required, ['op']);
  assert.deepEqual(tool.parameters.properties.op.enum, ['hello', 'bye', 'open', 'retry', 'kv-get', 'kv-put', 'lock', 'unlock', 'answer', 'photo', 'sound', 'report-check', 'search', 'link']);
  assert.deepEqual(tool.parameters.properties.year, { type: 'integer', minimum: 2000, maximum: 2100 }, 'the year a report check asks about');
  assert.equal(tool.parameters.properties.body.maxLength, 60000);
  // A search's words, where it looks, and where it carries on (its own checks: viewtool.js searchArgs).
  assert.deepEqual(tool.parameters.properties.q, { type: 'string', maxLength: 400 });
  assert.deepEqual(tool.parameters.properties.scope, { type: 'string', enum: ['names', 'messages'] });
  assert.deepEqual(tool.parameters.properties.cursor, { type: 'string', maxLength: 4000 });
  const host = g.mcpApps.host;
  assert.deepEqual(host.views, [{ id: 'office', title: 'Office Buddies', resourceUri: 'ui://office-buddies/office', scope: 'global' }]);
  // A global view: the button works on every page, a new conversation included (a task view would not).
  assert.deepEqual(host.contributions, [{ id: 'office-titlebar', title: 'Office Buddies', position: 'window.titlebar', view: 'office', icon: 'contact-round' }]);
  assert.equal(host.capabilities, undefined, 'no context, draft, appearance or visibility capabilities');
  assert.ok(fs.existsSync(path.join(plugin, 'app-view.html')), 'the page the resource names is built');
  // No CSP domains and no network: the page loads nothing.
  assert.equal(ui.resources[0].csp, undefined);
  assert.equal(g.network, undefined);
  assert.equal(json('locales/zh-CN.json').panel, undefined);
  assert.equal(json('locales/en.json').panel, undefined);
});
