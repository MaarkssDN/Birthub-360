// Capturas frescas (sem interações) para amostragem de pixels — SILAS v8.
import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const ROOT = '/home/hatch/workspace/Birth-Hub-360-Landing-v8';
const OUT = resolve(ROOT, 'evidencias/v8/screenshots');
const CHROME = '/home/hatch/.cache/ms-playwright/chromium-1248/chrome-linux/chrome';
const PORT = 8133, CDP_PORT = 9225;
const PROFILE = `/tmp/silas-v8-shots-${Date.now()}`;
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
let ws, msgId = 0; const pending = new Map();
function cdpConnect(url) {
  return new Promise((res, rej) => { ws = new WebSocket(url); ws.onopen = () => res(); ws.onerror = () => rej(new Error('WS')); ws.onmessage = (ev) => { const m = JSON.parse(ev.data); if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.rej(new Error(JSON.stringify(m.error))) : p.res(m.result); } }; });
}
function cdpSend(method, params = {}) { return new Promise((res, rej) => { const id = ++msgId; pending.set(id, { res, rej }); ws.send(JSON.stringify({ id, method, params })); }); }
async function evalJs(expression) { const r = await cdpSend('Runtime.evaluate', { expression, returnByValue: true }); return r.result.value; }
async function shot(name) {
  const r = await cdpSend('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true });
  writeFileSync(resolve(OUT, name), Buffer.from(r.data, 'base64'));
  console.log('shot: ' + name);
}
async function main() {
  const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1', '--directory', ROOT], { stdio: 'ignore' });
  const chrome = spawn(CHROME, ['--headless=new', '--no-sandbox', '--disable-gpu', '--hide-scrollbars', `--remote-debugging-port=${CDP_PORT}`, `--user-data-dir=${PROFILE}`, '--window-size=1440,900', 'about:blank'], { stdio: 'ignore' });
  try {
    await sleep(2500);
    const list = await (await fetch(`http://127.0.0.1:${CDP_PORT}/json/list`)).json();
    await cdpConnect(list.find(t => t.type === 'page').webSocketDebuggerUrl);
    await cdpSend('Page.enable'); await cdpSend('Runtime.enable');
    await cdpSend('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    await cdpSend('Page.navigate', { url: `http://127.0.0.1:${PORT}/` });
    await sleep(3500);
    await evalJs(`window.scrollTo({top:document.body.scrollHeight,behavior:'instant'})`); await sleep(800);
    await evalJs(`window.scrollTo({top:0,behavior:'instant'})`); await sleep(500);
    await shot('silas-v8-full-1440-light-fresh.png');
    await evalJs(`document.querySelector('#theme-btn').click()`); await sleep(600);
    await evalJs(`window.scrollTo({top:document.body.scrollHeight,behavior:'instant'})`); await sleep(800);
    await evalJs(`window.scrollTo({top:0,behavior:'instant'})`); await sleep(500);
    await shot('silas-v8-full-1440-dark-fresh.png');
    console.log('OK');
  } finally { try { chrome.kill('SIGKILL'); } catch {} try { server.kill('SIGKILL'); } catch {} }
}
main().catch(e => { console.error('SHOTS CRASH:', e); process.exit(2); });
