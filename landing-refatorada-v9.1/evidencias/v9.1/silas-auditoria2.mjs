// silas-auditoria2.mjs — Follow-up da auditoria v9.1 (Agente 09, Silas).
// 1) quebra de linha do nome a 320 px: confirmar em v9.1 e v9, e a largura em que para.
// 2) rolagem horizontal residual a 640 px: medir scroll real (scrollX) e achar o elemento culpado, v9.1 x v9.
// 3) formulário: re-teste com os ids corretos (#demo-nome etc.) e clique real no submit.
// 4) menu móvel: re-teste do link Simulador com espera longa.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';

const CHROME = process.env.HOME + '/.cache/ms-playwright/chromium-1248/chrome-linux/chrome';
const V91 = process.env.HOME + '/workspace/Birth-Hub-360-Landing-v9.1';
const V9 = process.env.HOME + '/workspace/Birth-Hub-360-Landing-v9';
const OUT = V91 + '/evidencias/v9.1';
const PORT91 = 8141, PORT9 = 8142, CDP_PORT = 9233;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const results = { meta: { started: new Date().toISOString() }, wrap320: [], overflow640: [], form: {}, mobileMenu2: {}, consoleErrors: [] };
const errors = [];
let phase = 'init';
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
  constructor(wsUrl) { this.ws = new WebSocket(wsUrl); this.id = 0; this.pending = new Map(); this.handlers = []; this.ready = new Promise((res, rej) => { this.ws.onopen = res; this.ws.onerror = rej; });
    this.ws.onmessage = ev => { const m = JSON.parse(ev.data); if (m.id && this.pending.has(m.id)) { const { res, rej } = this.pending.get(m.id); this.pending.delete(m.id); m.error ? rej(new Error(JSON.stringify(m.error))) : res(m.result); } else if (m.method) { for (const h of this.handlers) h(m); } }; }
  on(fn) { this.handlers.push(fn); }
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
const chrome = spawn(CHROME, ['--headless=new', '--no-sandbox', '--disable-gpu', '--remote-debugging-port=' + CDP_PORT, '--user-data-dir=/tmp/silas-v91-audit2', '--window-size=1440,900', 'about:blank'], { stdio: 'ignore' });
const cdp = new CDP(await getWsUrl(CDP_PORT)); await cdp.ready;
cdp.on(m => {
  if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') errors.push({ phase, kind: 'console.error', text: (m.params.args || []).map(a => a.value ?? a.description ?? '').join(' ').slice(0, 400) });
  if (m.method === 'Runtime.exceptionThrown') errors.push({ phase, kind: 'exception', text: JSON.stringify(m.params.exceptionDetails).slice(0, 500) });
});
const { targetId } = await cdp.send('Target.createTarget', { url: 'about:blank' });
const { sessionId: S } = await cdp.send('Target.attachToTarget', { targetId, flatten: true });
await cdp.send('Runtime.enable', {}, S); await cdp.send('Page.enable', {}, S);
async function nav(url) { await cdp.send('Page.navigate', { url }, S); await sleep(1200); await cdp.eval(`document.fonts ? document.fonts.ready : Promise.resolve()`, S, true).catch(() => {}); await sleep(300); }
async function setViewport(w, h = 900) { await cdp.send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: false }, S); await sleep(250); }
async function setTheme(t) { await cdp.eval(`localStorage.setItem('birthhub_theme', ${JSON.stringify(t)})`, S); await cdp.send('Page.reload', {}, S); await sleep(1100); }
async function realClick(x, y) {
  await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, button: 'none' }, S); await sleep(80);
  await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 }, S); await sleep(60);
  await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 }, S); await sleep(250);
}
async function centerOf(sel) { return cdp.eval(`(()=>{const el=document.querySelector(${JSON.stringify(sel)}); if(!el) return null; const b=el.getBoundingClientRect(); return {x:b.x+b.width/2, y:b.y+b.height/2};})()`, S); }

// ---------- 1) quebra de linha do nome em larguras pequenas ----------
phase = 'wrap320';
const WRAP_FN = `(()=>{
  const name=document.querySelector('.brand-name'), b=name.querySelector('b'), brand=document.querySelector('.brand');
  const rects=[...name.getClientRects()].map(r=>({x:+r.x.toFixed(1),y:+r.y.toFixed(1),w:+r.width.toFixed(1),h:+r.height.toFixed(1)}));
  const br=b.getBoundingClientRect();
  return { lines: rects.length, rects, nameW:+name.getBoundingClientRect().width.toFixed(2), nameScrollW:name.scrollWidth, nameClientW:name.clientWidth,
    brandW:+brand.getBoundingClientRect().width.toFixed(2), brandH:+brand.getBoundingClientRect().height.toFixed(2),
    boldY:+br.y.toFixed(1), nameFirstLineY:rects.length?rects[0].y:null, whiteSpace:getComputedStyle(name).whiteSpace,
    headerH:+document.querySelector('header').getBoundingClientRect().height.toFixed(2),
    overflowPx: document.documentElement.scrollWidth - innerWidth };
})()`;
for (const [label, port] of [['v9.1', PORT91], ['v9', PORT9]]) {
  for (const w of [320, 340, 360, 375, 390]) {
    await setViewport(w);
    await nav(`http://127.0.0.1:${port}/index.html`);
    await setTheme('light');
    const m = await cdp.eval(WRAP_FN, S);
    m.version = label; m.width = w; results.wrap320.push(m);
    log(`${label} ${w}px claro: linhas=${m.lines} nomeW=${m.nameW} brandH=${m.brandH} headerH=${m.headerH} boldY=${m.boldY} 1aLinhaY=${m.nameFirstLineY} overflow=${m.overflowPx}`);
    if (label === 'v9.1' && (w === 320 || w === 360)) {
      const r = await cdp.send('Page.captureScreenshot', { format: 'png', clip: { x: 0, y: 0, width: w, height: Math.min(m.headerH + 4, 900), scale: 1 }, captureBeyondViewport: true }, S);
      fs.writeFileSync(`${OUT}/silas-header-${w}-light-recheck.png`, Buffer.from(r.data, 'base64'));
    }
  }
}

// ---------- 2) rolagem horizontal a 640 px ----------
phase = 'overflow640';
const OVER_FN = `(()=>{
  const de=document.documentElement;
  const cw=de.clientWidth, sw=de.scrollWidth;
  window.scrollTo(50,0);
  const scrollXAfter=window.scrollX;
  window.scrollTo(0,0);
  // elementos que ultrapassam a largura de layout
  const bad=[];
  document.querySelectorAll('body *').forEach(el=>{
    const r=el.getBoundingClientRect();
    if (r.width>0 && (r.right>cw+0.5 || r.left<-0.5)) {
      const cs=getComputedStyle(el);
      if (cs.position!=='fixed' || r.right>cw+0.5) bad.push({tag:el.tagName, cls:(el.className&&el.className.baseVal!==undefined?el.className.baseVal:String(el.className)).slice(0,40), id:el.id||'', left:+r.left.toFixed(1), right:+r.right.toFixed(1), pos:cs.position});
    }
  });
  return {innerWidth, clientWidth:cw, scrollWidth:sw, excessVsClient:sw-cw, maxScrollX:scrollXAfter, culprits:bad.slice(0,12), culpritCount:bad.length};
})()`;
for (const [label, port] of [['v9.1', PORT91], ['v9', PORT9]]) {
  for (const theme of ['light', 'dark']) {
    for (const w of [622, 640, 700]) {
      await setViewport(w);
      await nav(`http://127.0.0.1:${port}/index.html`);
      await setTheme(theme);
      const m = await cdp.eval(OVER_FN, S);
      m.version = label; m.width = w; m.theme = theme; results.overflow640.push(m);
      log(`${label} ${theme} ${w}px: clientW=${m.clientWidth} scrollW=${m.scrollWidth} excesso=${m.excessVsClient}px maxScrollX=${m.maxScrollX} culpados=${m.culpritCount} ${JSON.stringify(m.culprits.slice(0,3))}`);
    }
  }
}

// ---------- 3) formulário com ids corretos ----------
phase = 'form';
await setViewport(1440);
await nav(`http://127.0.0.1:${PORT91}/index.html`);
await setTheme('light');
await cdp.eval(`(()=>{
  const set=(id,v)=>{const el=document.getElementById(id); el.value=v; el.dispatchEvent(new Event('input',{bubbles:true}));};
  set('demo-nome','Teste Silas'); set('demo-email','silas@teste.local'); set('demo-empresa','Empresa Teste'); set('demo-whatsapp','(11) 99999-9999');
})()`, S);
await cdp.eval(`document.querySelector('#demo-form').scrollIntoView({behavior:'instant',block:'center'})`, S); await sleep(500);
const sub = await centerOf('#demo-submit');
await realClick(sub.x, sub.y); await sleep(500);
results.form = await cdp.eval(`(()=>{
  const f=document.querySelector('#demo-form');
  return { mailto: f.dataset.mailto||null,
    status: document.querySelector('#form-status')?.textContent?.trim()||'',
    invalid: [...f.querySelectorAll('[aria-invalid="true"]')].map(e=>e.id) };
})()`, S);
results.form.mailtoOk = !!results.form.mailto && results.form.mailto.startsWith('mailto:?subject=') && decodeURIComponent(results.form.mailto).includes('Solicitação de demonstração');
log('form mailtoOk=' + results.form.mailtoOk, JSON.stringify(results.form).slice(0, 500));

// ---------- 4) menu móvel: link Simulador com espera longa ----------
phase = 'menu2';
await setViewport(390);
await nav(`http://127.0.0.1:${PORT91}/index.html`);
await setTheme('light');
const mb = await centerOf('#menu-btn');
await realClick(mb.x, mb.y); await sleep(400);
const linkPt = await cdp.eval(`(()=>{const a=[...document.querySelectorAll('#mobile-nav a')].find(x=>x.getAttribute('href')==='#simulator'); const b=a.getBoundingClientRect(); return {x:b.x+b.width/2, y:b.y+b.height/2};})()`, S);
await realClick(linkPt.x, linkPt.y);
await sleep(2500);
results.mobileMenu2 = await cdp.eval(`({hash: location.hash, menuStillOpen: !document.querySelector('#mobile-nav').hidden,
  simTop: +document.querySelector('#simulator').getBoundingClientRect().top.toFixed(1),
  simInView: (()=>{const b=document.querySelector('#simulator').getBoundingClientRect(); return b.top>=0 && b.top<innerHeight;})()})`, S);
log('menu2:', JSON.stringify(results.mobileMenu2));

results.consoleErrors = errors;
results.meta.finished = new Date().toISOString();
fs.writeFileSync(`${OUT}/silas-resultados2.json`, JSON.stringify(results, null, 2));
log('salvo silas-resultados2.json. Erros: ' + errors.length);
await cdp.send('Target.closeTarget', { targetId });
chrome.kill(); srv91.kill(); srv9.kill();
process.exit(0);
