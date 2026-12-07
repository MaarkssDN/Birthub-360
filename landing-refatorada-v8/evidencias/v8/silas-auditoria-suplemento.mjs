// Suplemento Silas: hero mobile 390 com menu FECHADO + captura da seção do formulário.
// Script próprio do auditor.
import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';

const CHROME = process.env.HOME + '/.cache/ms-playwright/chromium-1248/chrome-linux/chrome';
const V8 = 'http://127.0.0.1:8126/';
const OUT = process.env.HOME + '/workspace/Birth-Hub-360-Landing-v8/evidencias/v8/screenshots';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function waitFor(fn, timeout = 20000, step = 250) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) { try { if (await fn()) return true; } catch { /* retry */ } await sleep(step); }
  return false;
}
const chrome = spawn(CHROME, ['--headless=new', '--remote-debugging-port=9225',
  '--no-first-run', '--disable-gpu', '--no-sandbox', '--hide-scrollbars',
  '--user-data-dir=/tmp/silas-cdp-profile2', 'about:blank'], { stdio: 'ignore' });
const up = await waitFor(async () => { try { const r = await fetch('http://127.0.0.1:9225/json/version'); return r.ok; } catch { return false; } });
if (!up) { console.error('Chromium não subiu'); chrome.kill(); process.exit(2); }
const targets = await (await fetch('http://127.0.0.1:9225/json/list')).json();
const page = targets.find((t) => t.type === 'page');
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
let id = 0; const pending = new Map();
ws.onmessage = (ev) => { const m = JSON.parse(ev.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } };
function send(method, params = {}) {
  return new Promise((res) => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
}
async function evalJs(expr) {
  const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
  if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.text);
  return r.result?.result?.value;
}
async function shot(name) {
  const r = await send('Page.captureScreenshot', { format: 'png' });
  writeFileSync(`${OUT}/silas-${name}.png`, Buffer.from(r.result.data, 'base64'));
  console.log('  shot: silas-' + name + '.png');
}
await send('Page.enable'); await send('Runtime.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
await send('Page.navigate', { url: V8 }); await sleep(900);
await evalJs(`localStorage.setItem('birthhub_theme','light')`);
await send('Page.navigate', { url: V8 }); await sleep(1300);
await evalJs('window.scrollTo(0,0)'); await sleep(400);
console.log('menu fechado?', await evalJs(`document.querySelector('#mobile-nav').hidden`));
await shot('hero-390-light-menu-fechado');
// seção do formulário (1440 light) — rolagem instantânea
await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
await evalJs(`document.documentElement.style.scrollBehavior='auto';window.scrollTo(0,document.querySelector('#demo').getBoundingClientRect().top+window.scrollY-70)`); await sleep(900);
await shot('form-1440-light');
console.log('form h2:', await evalJs(`document.querySelector('.demo-sec h2').textContent.trim()`));
console.log('form sub:', await evalJs(`document.querySelector('.demo-sec .sub').textContent.trim()`));
console.log('botão:', await evalJs(`document.querySelector('#demo-submit').textContent.trim()`));
ws.close(); chrome.kill();
console.log('fim');
