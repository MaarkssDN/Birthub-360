// silas-auditoria3.mjs — Follow-up 2 (Agente 09, Silas).
// Rolagem horizontal real a 601/622/640 px: scrollTo com behavior:'instant' + espera,
// e capturas do cabeçalho para documentar o corte do botão de tema.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';

const CHROME = process.env.HOME + '/.cache/ms-playwright/chromium-1248/chrome-linux/chrome';
const V91 = process.env.HOME + '/workspace/Birth-Hub-360-Landing-v9.1';
const V9 = process.env.HOME + '/workspace/Birth-Hub-360-Landing-v9';
const OUT = V91 + '/evidencias/v9.1';
const PORT91 = 8151, PORT9 = 8152, CDP_PORT = 9243;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const results = { scrollReal: [] };
let phase = 'scroll-real';
function log(...a) { console.log(`[${phase}]`, ...a); }

function serve(dir, port) { return spawn('python3', ['-m', 'http.server', String(port), '--directory', dir], { stdio: 'ignore' }); }
async function waitHttp(port, tries = 40) {
  for (let i = 0; i < tries; i++) {
    try { await new Promise((res, rej) => { const r = http.get({ host: '127.0.0.1', port, path: '/' }, x => { x.resume(); res(); }); r.on('error', rej); }); return; }
    catch { await sleep(250); }
  }
  throw new Error('servidor não subiu na porta ' + port);
}
class CDP {
  constructor(wsUrl) { this.ws = new WebSocket(wsUrl); this.id = 0; this.pending = new Map(); this.ready = new Promise((res, rej) => { this.ws.onopen = res; this.ws.onerror = rej; });
    this.ws.onmessage = ev => { const m = JSON.parse(ev.data); if (m.id && this.pending.has(m.id)) { const { res, rej } = this.pending.get(m.id); this.pending.delete(m.id); m.error ? rej(new Error(JSON.stringify(m.error))) : res(m.result); } }; }
  send(method, params = {}, sessionId) { const id = ++this.id; return new Promise((res, rej) => { this.pending.set(id, { res, rej }); this.ws.send(JSON.stringify({ id, method, params, sessionId })); }); }
  async eval(expr, sessionId, awaitPromise = false) {
    const r = await this.send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise }, sessionId);
    if (r.exceptionDetails) throw new Error('JS exception: ' + JSON.stringify(r.exceptionDetails).slice(0, 600));
    return r.result.value;
  }
}
async function getWsUrl(port) {
  for (let i = 0; i < 40; i++) {
    try { const j = await new Promise((res, rej) => { http.get({ host: '127.0.0.1', port, path: '/json/version' }, r => { let d = ''; r.on('data', c => d += c); r.on('end', () => res(JSON.parse(d))); }).on('error', rej); }); return j.webSocketDebuggerUrl; }
    catch { await sleep(250); }
  }
  throw new Error('CDP não respondeu');
}

const srv91 = serve(V91, PORT91), srv9 = serve(V9, PORT9);
await waitHttp(PORT91); await waitHttp(PORT9);
const chrome = spawn(CHROME, ['--headless=new', '--no-sandbox', '--disable-gpu', '--remote-debugging-port=' + CDP_PORT, '--user-data-dir=/tmp/silas-v91-audit3', '--window-size=1440,900', 'about:blank'], { stdio: 'ignore' });
const cdp = new CDP(await getWsUrl(CDP_PORT)); await cdp.ready;
const { targetId } = await cdp.send('Target.createTarget', { url: 'about:blank' });
const { sessionId: S } = await cdp.send('Target.attachToTarget', { targetId, flatten: true });
await cdp.send('Runtime.enable', {}, S); await cdp.send('Page.enable', {}, S);
async function nav(url) { await cdp.send('Page.navigate', { url }, S); await sleep(1200); await cdp.eval(`document.fonts ? document.fonts.ready : Promise.resolve()`, S, true).catch(() => {}); await sleep(300); }
async function setViewport(w, h = 900) { await cdp.send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: false }, S); await sleep(250); }
async function setTheme(t) { await cdp.eval(`localStorage.setItem('birthhub_theme', ${JSON.stringify(t)})`, S); await cdp.send('Page.reload', {}, S); await sleep(1100); }

for (const [label, port] of [['v9.1', PORT91], ['v9', PORT9]]) {
  for (const theme of ['light', 'dark']) {
    for (const w of [601, 622, 640]) {
      await setViewport(w);
      await nav(`http://127.0.0.1:${port}/index.html`);
      await setTheme(theme);
      const m = await cdp.eval(`(async ()=>{
        const de=document.documentElement;
        const before=window.scrollX;
        window.scrollTo({left:100, top:0, behavior:'instant'});
        await new Promise(r=>setTimeout(r,400));
        const after=window.scrollX;
        const themeBtn=document.querySelector('#theme-btn').getBoundingClientRect();
        const visibleW=Math.min(themeBtn.right, innerWidth)-Math.max(themeBtn.left,0);
        window.scrollTo({left:0, top:0, behavior:'instant'});
        return {clientWidth:de.clientWidth, scrollWidth:de.scrollWidth, excesso:de.scrollWidth-de.clientWidth,
          scrollXAntes:before, scrollXApos:Math.round(after*10)/10,
          themeBtnRight:+themeBtn.right.toFixed(1), themeBtnVisibleW:+visibleW.toFixed(1), themeBtnW:+themeBtn.width.toFixed(1)};
      })()`, S, true);
      m.version = label; m.width = w; m.theme = theme; results.scrollReal.push(m);
      log(`${label} ${theme} ${w}px: excesso=${m.excesso}px scrollX 0->${m.scrollXApos} botão-tema visível ${m.themeBtnVisibleW}/${m.themeBtnW}px (right=${m.themeBtnRight})`);
      if (label === 'v9.1') {
        const hh = await cdp.eval(`document.querySelector('header').getBoundingClientRect().height`, S);
        const r = await cdp.send('Page.captureScreenshot', { format: 'png', clip: { x: 0, y: 0, width: w, height: Math.min(hh + 4, 900), scale: 1 }, captureBeyondViewport: true }, S);
        fs.writeFileSync(`${OUT}/silas-header-${w}-${theme}-clip.png`, Buffer.from(r.data, 'base64'));
      }
    }
  }
}
fs.writeFileSync(`${OUT}/silas-resultados3.json`, JSON.stringify(results, null, 2));
log('salvo silas-resultados3.json');
await cdp.send('Target.closeTarget', { targetId });
chrome.kill(); srv91.kill(); srv9.kill();
process.exit(0);
