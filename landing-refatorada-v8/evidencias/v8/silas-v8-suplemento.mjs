// Suplemento SILAS v8 — rects para amostragem de pixels, cores das linhas do h1,
// centralização pelo retângulo do TEXTO (Range) e lista completa de URLs de rede.
// Script próprio do auditor.
import { spawn } from 'node:child_process';
import { writeFileSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';

const ROOT = '/home/hatch/workspace/Birth-Hub-360-Landing-v8';
const JSON_OUT = resolve(ROOT, 'evidencias/v8/silas-v8-suplemento.json');
const CHROME = '/home/hatch/.cache/ms-playwright/chromium-1248/chrome-linux/chrome';
const PORT = Number(process.env.SILAS_PORT || 8134), CDP_PORT = Number(process.env.SILAS_CDP || 9226);
const PROFILE = `/tmp/silas-v8-sup-${Date.now()}`;
const log = (...a) => console.error('[sup]', ...a);
setTimeout(() => { log('WATCHDOG 150s — abortando'); process.exit(3); }, 150000).unref();
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const out = { light: null, dark: null, networkUrls: [] };

let ws, msgId = 0; const pending = new Map(); const events = [];
function cdpConnect(url) {
  return new Promise((res, rej) => {
    ws = new WebSocket(url);
    ws.onopen = () => res(); ws.onerror = () => rej(new Error('WS error'));
    ws.onmessage = (ev) => {
      const m = JSON.parse(ev.data);
      if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.rej(new Error(JSON.stringify(m.error))) : p.res(m.result); }
      else if (m.method) events.push(m);
    };
  });
}
function cdpSend(method, params = {}) {
  return new Promise((res, rej) => { const id = ++msgId; pending.set(id, { res, rej }); ws.send(JSON.stringify({ id, method, params })); });
}
async function evalJs(expression, awaitPromise = false) {
  const r = await cdpSend('Runtime.evaluate', { expression, returnByValue: true, awaitPromise });
  if (r.exceptionDetails) throw new Error('JS: ' + JSON.stringify(r.exceptionDetails).slice(0, 400));
  return r.result.value;
}

const COLLECT = `(() => {
  const sy = window.scrollY;
  function rect(el){const r=el.getBoundingClientRect();return {x:r.x,y:r.y+sy,w:r.width,h:r.height,cx:r.x+r.width/2};}
  function textRect(el){const range=document.createRange();range.selectNodeContents(el);const r=range.getBoundingClientRect();return {x:r.x,y:r.y+sy,w:r.width,h:r.height,cx:r.x+r.width/2};}
  function container(el){let n=el.parentElement;while(n&&['SECTION','DIV','ARTICLE','DETAILS','HEADER','FOOTER'].indexOf(n.tagName)<0)n=n.parentElement;const r=(n||document.body).getBoundingClientRect();return {tag:(n||document.body).tagName,cx:r.x+r.width/2,w:r.width};}
  function item(el,label){const cs=getComputedStyle(el);return {label,sel:el.id?'#'+el.id:el.tagName.toLowerCase()+'.'+String(el.className).split(' ')[0],text:(el.textContent||'').trim().replace(/\\s+/g,' ').slice(0,50),color:cs.color,size:parseFloat(cs.fontSize),rect:rect(el),textRect:textRect(el),container:container(el)};}
  const res={theme:document.documentElement.dataset.theme,atmo:{},headings:[],rows:[],subs:[],plate:null};
  const root=getComputedStyle(document.documentElement);
  res.atmo={iris:root.getPropertyValue('--atmo-iris').trim(),cyan:root.getPropertyValue('--atmo-cyan').trim(),pink:root.getPropertyValue('--atmo-pink').trim(),bg:root.getPropertyValue('--bg').trim()};
  document.querySelectorAll('h1,h2,h3').forEach(h=>res.headings.push(item(h)));
  document.querySelectorAll('#headline .row').forEach(row=>{
    const w=row.querySelector('.w'),t=row.querySelector('.tag');
    res.rows.push({row:row.className,colorW:getComputedStyle(w).color,colorT:getComputedStyle(t).color,rectW:rect(w),rectT:rect(t),rectRow:rect(row),h1rect:rect(document.querySelector('#headline'))});
  });
  const seen=new Set();
  document.querySelectorAll('p[class*="sub"],p.lead,p.demo-note,.sim-note,.agents-note').forEach(p=>{if(!seen.has(p)){seen.add(p);res.subs.push(item(p));}});
  document.querySelectorAll('h2').forEach(h=>{let s=h.nextElementSibling;while(s&&s.tagName!=='P')s=s.nextElementSibling;if(s&&!seen.has(s)){seen.add(s);res.subs.push(item(s));}});
  const plate=document.querySelector('.plate');
  if(plate){const cs=getComputedStyle(plate);res.plate={bg:cs.backgroundColor,rect:rect(plate)};}
  return res;
})()`;

async function main() {
  log('servidor externo esperado em', PORT, '(já verificado via curl)');
  const chrome = spawn(CHROME, ['--headless=new', '--no-sandbox', '--disable-gpu', '--hide-scrollbars', `--remote-debugging-port=${CDP_PORT}`, `--user-data-dir=${PROFILE}`, '--window-size=1440,900', 'about:blank'], { stdio: 'ignore' });
  try {
    await sleep(2500);
    log('buscando /json/list...');
    const list = await (await fetch(`http://127.0.0.1:${CDP_PORT}/json/list`)).json();
    const pg = list.find(t => t.type === 'page');
    log('page target:', pg ? pg.url : 'NENHUM');
    await cdpConnect(pg.webSocketDebuggerUrl);
    log('CDP conectado');
    await cdpSend('Page.enable'); await cdpSend('Runtime.enable'); await cdpSend('Network.enable');
    await cdpSend('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    log('navegando...');
    await cdpSend('Page.navigate', { url: `http://127.0.0.1:${PORT}/` });
    await sleep(3500);
    log('coletando light...');
    // dispara .reveal como nas capturas, para os rects coincidirem com os screenshots
    await evalJs(`window.scrollTo({top:document.body.scrollHeight,behavior:'instant'})`); await sleep(800);
    await evalJs(`window.scrollTo({top:0,behavior:'instant'})`); await sleep(500);
    out.light = await evalJs(COLLECT);
    log('light OK, indo para dark...');
    // dark
    await evalJs(`document.querySelector('#theme-btn').click()`); await sleep(600);
    await evalJs(`window.scrollTo({top:document.body.scrollHeight,behavior:'instant'})`); await sleep(800);
    await evalJs(`window.scrollTo({top:0,behavior:'instant'})`); await sleep(500);
    out.dark = await evalJs(COLLECT);
    log('dark OK');
    for (const e of events) if (e.method === 'Network.requestWillBeSent') out.networkUrls.push(e.params.request.url);
    out.networkUrls = [...new Set(out.networkUrls)];
    console.log('network URLs (' + out.networkUrls.length + '):');
    out.networkUrls.forEach(u => console.log('  ' + u));
    console.log('light rows: ' + JSON.stringify(out.light.rows.map(r => ({ row: r.row, w: r.colorW, t: r.colorT }))));
    console.log('dark rows: ' + JSON.stringify(out.dark.rows.map(r => ({ row: r.row, w: r.colorW, t: r.colorT }))));
    console.log('atmo light: ' + JSON.stringify(out.light.atmo));
    console.log('atmo dark: ' + JSON.stringify(out.dark.atmo));
  } finally {
    try { chrome.kill('SIGKILL'); } catch {}
  }
  writeFileSync(JSON_OUT, JSON.stringify(out, null, 2));
  console.log('JSON: ' + JSON_OUT);
}
main().catch(e => { console.error('SUPLEMENTO CRASH:', e); process.exit(2); });
