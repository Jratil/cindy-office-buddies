// Screenshot helper for the standalone preview, driven over the Chrome DevTools Protocol with
// Node's built-in WebSocket (no dependencies). Used for design reviews and docs/screenshots.
//
//   node scripts/shot.mjs --out docs/screenshots/demo-light.png [--dark] [--width 1440]
//        [--height 900] [--wait 2500] [--dpr 2] [--url file:///...] [--eval "js"] [--click x,y]
//        [--hover x,y] [--date 2026-12-04T15:00:00]
//        [--upload "#lookFile=/path/picture.png" [--after 1500] [--then "js"]]
//
// --upload gives a file <input> a file as if it had been picked (after --eval), waits --after ms,
// then runs --then (e.g. to print the page's state) before the screenshot.

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const args = process.argv.slice(2);
const opt = (name, def) => {
  const i = args.indexOf('--' + name);
  if (i < 0) return def;
  const v = args[i + 1];
  return v === undefined || v.startsWith('--') ? true : v;
};

const CHROME = process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const width = Number(opt('width', 1440));
const height = Number(opt('height', 900));
const dpr = Number(opt('dpr', 2));
const wait = Number(opt('wait', 2500));
const dark = Boolean(opt('dark', false));
const out = path.resolve(root, String(opt('out', 'docs/screenshots/shot.png')));
const url = String(opt('url', 'file://' + path.join(root, 'docs/design/office-preview.html')));
const evalJs = opt('eval', null);
const clicks = args.reduce((acc, a, i) => (a === '--click' ? acc.concat([args[i + 1]]) : acc), []);
const hover = opt('hover', null);
const fullPage = Boolean(opt('full', false));
const port = 9300 + Math.floor(Math.random() * 500);
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'co-shot-'));

const chrome = spawn(CHROME, [
  '--headless=new',
  '--mute-audio', // the office has sounds: without it they play, and take over the headphones of whoever is at the computer
  `--remote-debugging-port=${port}`,
  `--user-data-dir=${profile}`,
  '--no-first-run',
  '--no-default-browser-check',
  '--hide-scrollbars',
  '--disable-gpu',
  `--window-size=${width},${height}`,
  'about:blank',
], { stdio: 'ignore' });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function target() {
  for (let i = 0; i < 60; i++) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
      const page = list.find((t) => t.type === 'page');
      if (page) return page.webSocketDebuggerUrl;
    } catch (_) { /* not up yet */ }
    await sleep(150);
  }
  throw new Error('Chrome did not start');
}

async function main() {
  const ws = new WebSocket(await target());
  await new Promise((r) => ws.addEventListener('open', r, { once: true }));
  let id = 0;
  const pending = new Map();
  ws.addEventListener('message', (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) {
      pending.get(m.id)(m);
      pending.delete(m.id);
    }
  });
  const send = (method, params = {}) => new Promise((resolve) => {
    const mid = ++id;
    pending.set(mid, resolve);
    ws.send(JSON.stringify({ id: mid, method, params }));
  });
  await send('Page.enable');
  await send('Runtime.enable');
  await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: dpr, mobile: false });
  await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: dark ? 'dark' : 'light' }] });
  // Collect page errors so callers can print them with --eval "JSON.stringify(window.__errs)".
  await send('Page.addScriptToEvaluateOnNewDocument', { source: "window.__errs=[];addEventListener('error',e=>__errs.push(String(e.message||e)));addEventListener('unhandledrejection',e=>__errs.push('rejection: '+String(e.reason&&e.reason.message||e.reason)));" });
  const date = opt('date', null);
  if (date) {
    const ts = Date.parse(date);
    await send('Page.addScriptToEvaluateOnNewDocument', { source: `(() => { const off = ${ts} - Date.now(); const R = Date; class D extends R { constructor(...a) { super(...(a.length ? a : [R.now() + off])); } static now() { return R.now() + off; } } window.Date = D; })();` });
  }
  await send('Page.navigate', { url });
  await sleep(wait);
  const entityPoint = async (id) => {
    const expr = `(() => { const app = window.CindyOfficeApp; const a = app && app.office && app.office.actors.get(${JSON.stringify(id)}); if (!a) return null; const p = app.renderer.screenPos(a); const r = document.getElementById('office').getBoundingClientRect(); const sc = document.getElementById('scroller'); const top = r.top + p.y; if (top < 80 || top > innerHeight - 40) { sc.scrollTop += top - innerHeight / 2; } const r2 = document.getElementById('office').getBoundingClientRect(); return [r2.left + p.x, r2.top + p.y + 12]; })()`;
    const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true });
    return r.result && r.result.result && r.result.result.value;
  };
  for (const name of ['hover-entity', 'click-entity']) {
    const id = opt(name, null);
    if (!id) continue;
    const pt = await entityPoint(id);
    if (!pt) {
      console.log('no actor', id);
      continue;
    }
    await sleep(200);
    const [x, y] = pt;
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
    if (name === 'click-entity') {
      await send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
      await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
    }
    await sleep(500);
  }
  if (hover) {
    const [x, y] = String(hover).split(',').map(Number);
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
    await sleep(400);
  }
  for (const c of clicks) {
    const [x, y] = String(c).split(',').map(Number);
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
    await send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
    await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
    await sleep(500);
  }
  if (evalJs) {
    const r = await send('Runtime.evaluate', { expression: String(evalJs), awaitPromise: true, returnByValue: true });
    const v = r.result && r.result.result;
    if (v && v.value !== undefined) console.log(typeof v.value === 'string' ? v.value : JSON.stringify(v.value));
    if (r.result && r.result.exceptionDetails) console.log('eval error:', JSON.stringify(r.result.exceptionDetails).slice(0, 400));
    await sleep(400);
  }
  const upload = opt('upload', null);
  if (upload) {
    const at = String(upload).lastIndexOf('=');
    const selector = String(upload).slice(0, at);
    const file = path.resolve(String(upload).slice(at + 1));
    const doc = await send('DOM.getDocument', { depth: 0 });
    const q = await send('DOM.querySelector', { nodeId: doc.result.root.nodeId, selector });
    if (q.result && q.result.nodeId) await send('DOM.setFileInputFiles', { nodeId: q.result.nodeId, files: [file] });
    else console.log('no element', selector);
    await sleep(Number(opt('after', 1500)));
    const then = opt('then', null);
    if (then) {
      const r = await send('Runtime.evaluate', { expression: String(then), awaitPromise: true, returnByValue: true });
      const v = r.result && r.result.result;
      if (v && v.value !== undefined) console.log(typeof v.value === 'string' ? v.value : JSON.stringify(v.value));
      if (r.result && r.result.exceptionDetails) console.log('then error:', JSON.stringify(r.result.exceptionDetails).slice(0, 400));
      await sleep(400);
    }
  }
  let clip;
  if (fullPage) {
    const r = await send('Runtime.evaluate', { expression: 'JSON.stringify({w: document.documentElement.scrollWidth, h: Math.max(document.documentElement.scrollHeight, document.getElementById("scroller") ? document.getElementById("scroller").scrollHeight + 60 : 0)})', returnByValue: true });
    const { w, h } = JSON.parse(r.result.result.value);
    await send('Emulation.setDeviceMetricsOverride', { width: Math.max(width, w), height: Math.max(height, h), deviceScaleFactor: dpr, mobile: false });
    await sleep(600);
  }
  const shot = await send('Page.captureScreenshot', { format: 'png', clip, captureBeyondViewport: fullPage });
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, Buffer.from(shot.result.data, 'base64'));
  console.log('saved', path.relative(root, out));
  ws.close();
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => {
    chrome.kill('SIGKILL');
    setTimeout(() => fs.rmSync(profile, { recursive: true, force: true }), 300);
  });
