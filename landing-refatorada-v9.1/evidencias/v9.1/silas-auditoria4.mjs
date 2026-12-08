// silas-auditoria4.mjs — Follow-up 3 (Agente 09, Silas).
// Recaptura LIMPA do cabeçalho a 601/622 px (sem nenhuma rolagem) para documentar
// o corte do botão de tema no estado inicial, e captura do Dojo após clique real.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';

const CHROME = process.env.HOME + '/.cache/ms-playwright/chromium-1248/chrome-linux/chrome';
const V91 = process.env.HOME + '/workspace/Birth-Hub-360-Landing-v9.1';
const OUT = V91 + '/evidencias/v9.1';
const PORT91 = 8161, CDP_PORT = 9253;
const sleep = ms => new Promise(r => setTimeout(r, ms));
function log(...a) { console.log(...a); }

function serve(dir, port) { return spawn('python3', ['-m', 'http.server', String(port), '--directory', dir], { stdio: 'ignore' }); }
async function waitHttp(port, tries = 40) {
  for (let i = 0; i < tries; i++) {
    try { await new Promise((res, rej) => { const r = http.get({ host: '127.0.0.1', port, path: '/' }, x => { x.resume(); res(); }); r.on('error', rej); }); return; }
    catch { await sleep(250); }
  }
  throw new Error('servidor não subiu');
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

const srv91 = serve(V91, PORT91);
await waitHttp(PORT91);
const chrome = spawn(CHROME, ['--headless=new', '--no-sandbox', '--disable-gpu', '--remote-debugging-port=' + CDP_PORT, '--user-data-dir=/tmp/silas-v91-audit4', '--window-size=1440,900', 'about:blank'], { stdio: 'ignore' });
const cdp = new CDP(await getWsUrl(CDP_PORT)); await cdp.ready;
const { targetId } = await cdp.send('Target.createTarget', { url: 'about:blank' });
const { sessionId: S } = await cdp.send('Target.attachToTarget', { targetId, flatten: true });
await cdp.send('Runtime.enable', {}, S); await cdp.send('Page.enable', {}, S);

for (const w of [601, 622]) {
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: w, height: 900, deviceScaleFactor: 1, mobile: false }, S);
  await cdp.send('Page.navigate', { url: `http://127.0.0.1:${PORT91}/index.html` }, S); await sleep(1300);
  await cdp.eval(`localStorage.setItem('birthhub_theme','light')`, S);
  await cdp.send('Page.reload', {}, S); await sleep(1100);
  const st = await cdp.eval(`(()=>{
    const b=document.querySelector('#theme-btn').getBoundingClientRect();
    const nav=document.querySelector('header nav').getBoundingClientRect();
    return {scrollX: window.scrollX, clientWidth: document.documentElement.clientWidth,
      themeBtnDocLeft: +(b.left+window.scrollX).toFixed(1), themeBtnDocRight: +(b.right+window.scrollX).toFixed(1),
      themeBtnVisibleUnscrolled: +(Math.min(b.right, innerWidth)-Math.max(b.left,0)).toFixed(1),
      navDocRight: +(nav.right+window.scrollX).toFixed(1)};
  })()`, S);
  log(`${w}px claro sem rolagem: scrollX=${st.scrollX} clientW=${st.clientWidth} botão-tema doc ${st.themeBtnDocLeft}–${st.themeBtnDocRight} visível=${st.themeBtnVisibleUnscrolled}/44 navDocRight=${st.navDocRight}`);
  const hh = await cdp.eval(`document.querySelector('header').getBoundingClientRect().height`, S);
  const r = await cdp.send('Page.captureScreenshot', { format: 'png', clip: { x: 0, y: 0, width: w, height: Math.min(hh + 4, 900), scale: 1 } }, S);
  fs.writeFileSync(`${OUT}/silas-header-${w}-light-sem-rolagem.png`, Buffer.from(r.data, 'base64'));
  log(`captura silas-header-${w}-light-sem-rolagem.png`);
}
await cdp.send('Target.closeTarget', { targetId });
chrome.kill(); srv91.kill();
process.exit(0);
