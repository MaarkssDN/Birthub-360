// silas-auditoria.mjs — Auditoria independente (Agente 09, Silas) da landing v9.1.
// CDP puro, sem dependências. NÃO reutiliza números do executor: tudo é medido aqui.
// Uso: node silas-auditoria.mjs
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';

const CHROME = process.env.HOME + '/.cache/ms-playwright/chromium-1248/chrome-linux/chrome';
const V91 = process.env.HOME + '/workspace/Birth-Hub-360-Landing-v9.1';
const V9 = process.env.HOME + '/workspace/Birth-Hub-360-Landing-v9';
const OUT = V91 + '/evidencias/v9.1';
const PORT91 = 8131, PORT9 = 8132, CDP_PORT = 9223;

const sleep = ms => new Promise(r => setTimeout(r, ms));
const results = { meta: { started: new Date().toISOString(), chrome: CHROME }, consoleErrors: [], header: [], headerV9: [], dojo: [], regression: {}, defaultTheme: {}, a11yName: {}, diff: {} };
const errors = []; // console/exception entries with phase tag
let phase = 'init';

function log(...a) { console.log(`[${phase}]`, ...a); }

// ---------- servidores HTTP locais (somente leitura) ----------
function serve(dir, port) {
  const p = spawn('python3', ['-m', 'http.server', String(port), '--directory', dir], { stdio: 'ignore' });
  return p;
}
async function waitHttp(port, tries = 40) {
  for (let i = 0; i < tries; i++) {
    try { await new Promise((res, rej) => { const r = http.get({ host: '127.0.0.1', port, path: '/' }, x => { x.resume(); res(); }); r.on('error', rej); }); return; }
    catch { await sleep(250); }
  }
  throw new Error('servidor não subiu na porta ' + port);
}

// ---------- cliente CDP mínimo ----------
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
log('servidores no ar: v9.1=:' + PORT91, 'v9=:' + PORT9);

// ---------- Chrome ----------
const chrome = spawn(CHROME, ['--headless=new', '--no-sandbox', '--disable-gpu', '--remote-debugging-port=' + CDP_PORT, '--user-data-dir=/tmp/silas-v91-audit', '--window-size=1440,900', 'about:blank'], { stdio: 'ignore' });
const browserWs = await getWsUrl(CDP_PORT);
const cdp = new CDP(browserWs); await cdp.ready;
cdp.on(m => {
  if (m.method === 'Runtime.consoleAPICalled' && (m.params.type === 'error' || m.params.type === 'warning')) {
    const txt = (m.params.args || []).map(a => a.value ?? a.description ?? '').join(' ');
    if (m.params.type === 'error') errors.push({ phase, kind: 'console.error', text: txt.slice(0, 400) });
  }
  if (m.method === 'Runtime.exceptionThrown') errors.push({ phase, kind: 'exception', text: JSON.stringify(m.params.exceptionDetails).slice(0, 500) });
  if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error') errors.push({ phase, kind: 'log.error', text: (m.params.entry.text || '') + ' ' + (m.params.entry.url || '') });
});
const { targetId } = await cdp.send('Target.createTarget', { url: 'about:blank' });
const { sessionId } = await cdp.send('Target.attachToTarget', { targetId, flatten: true });
const S = sessionId;
await cdp.send('Runtime.enable', {}, S); await cdp.send('Page.enable', {}, S); await cdp.send('Log.enable', {}, S);
async function nav(url) { await cdp.send('Page.navigate', { url }, S); await sleep(1200); await cdp.eval(`document.fonts ? document.fonts.ready : Promise.resolve()`, S, true).catch(() => {}); await sleep(300); }
async function setViewport(w, h = 900, mobile = false) { await cdp.send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile }, S); await sleep(250); }
async function shot(name, clip) { const r = await cdp.send('Page.captureScreenshot', { format: 'png', clip, captureBeyondViewport: true }, S); fs.writeFileSync(`${OUT}/${name}`, Buffer.from(r.data, 'base64')); return `${OUT}/${name}`; }
async function realClick(x, y) {
  await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, button: 'none' }, S); await sleep(80);
  await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 }, S); await sleep(60);
  await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 }, S); await sleep(250);
}
async function realTap(x, y) {
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y, id: 1 }] }, S); await sleep(80);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }, S); await sleep(400);
}
async function centerOf(sel) {
  return cdp.eval(`(()=>{const el=document.querySelector(${JSON.stringify(sel)}); if(!el) return null; const b=el.getBoundingClientRect(); return {x:b.x+b.width/2, y:b.y+b.height/2, w:b.width, h:b.height};})()`, S);
}
async function setTheme(theme) {
  await cdp.eval(`localStorage.setItem('birthhub_theme', ${JSON.stringify(theme)})`, S);
  await cdp.send('Page.reload', {}, S); await sleep(1100);
  await cdp.eval(`document.fonts ? document.fonts.ready : Promise.resolve()`, S, true).catch(() => {});
}

// ---------- medição de cabeçalho (in-page) ----------
const HEADER_FN = `(()=>{
  const q=s=>document.querySelector(s);
  const rect=el=>{if(!el)return null;const b=el.getBoundingClientRect();const cs=getComputedStyle(el);return {x:+b.x.toFixed(2),y:+b.y.toFixed(2),w:+b.width.toFixed(2),h:+b.height.toFixed(2),display:cs.display,visibility:cs.visibility};};
  const name=q('.brand-name');
  function effBg(el){let n=el;while(n){const c=getComputedStyle(n).backgroundColor;if(c&&c!=='rgba(0, 0, 0, 0)'&&c!=='transparent')return c;n=n.parentElement;}return 'rgb(255, 255, 255)';}
  function parseRgb(s){const m=s.match(/rgba?\\((\\d+),\\s*(\\d+),\\s*(\\d+)/);return m?[+m[1],+m[2],+m[3]]:null;}
  function lum([r,g,b]){const f=c=>{c/=255;return c<=0.03928?c/12.92:Math.pow((c+0.055)/1.055,2.4)};return 0.2126*f(r)+0.7152*f(g)+0.0722*f(b);}
  function ratio(fg,bg){const l1=lum(parseRgb(fg)),l2=lum(parseRgb(bg));const a=Math.max(l1,l2),c=Math.min(l1,l2);return +((a+0.05)/(c+0.05)).toFixed(2);}
  const bg=effBg(name);
  const nameColor=getComputedStyle(name).color;
  const bEl=name.querySelector('b');
  const bColor=bEl?getComputedStyle(bEl).color:null;
  const brand=rect(q('.brand')), nav=rect(q('header nav')), header=rect(q('header'));
  const nameRect=rect(name);
  return {
    innerWidth, scrollW: document.documentElement.scrollWidth, bodyScrollW: document.body.scrollWidth,
    overflowPx: document.documentElement.scrollWidth - innerWidth,
    theme: document.documentElement.dataset.theme,
    headerH: header?header.h:null, brand, symbol: rect(q('.brand-symbol')), logo: rect(q('.brand-logo')),
    name: nameRect, nameFontPx: name?parseFloat(getComputedStyle(name).fontSize):null,
    nameSingleLine: name? (name.getClientRects().length===1) : null,
    nameColor, nameBg: bg, contrastName: ratio(nameColor,bg), contrastBold: bColor?ratio(bColor,bg):null, boldColor: bColor,
    nav, gapBrandNav: (brand&&nav)? +(nav.x-(brand.x+brand.w)).toFixed(2):null,
    brandInsideHeader: brand&&header? (brand.y>=header.y-0.5 && brand.y+brand.h<=header.y+header.h+0.5):null,
    brandLabel: q('.brand')?q('.brand').getAttribute('aria-label'):null,
    brandAriaCount: document.querySelectorAll('.brand[aria-label]').length
  };
})()`;

// ---------- A. CABEÇALHO v9.1 ----------
phase = 'A-header-v91';
const widths = [320, 390, 599, 600, 601, 622, 640, 700, 767, 768, 1024, 1440];
for (const theme of ['light', 'dark']) {
  for (const w of widths) {
    await setViewport(w);
    if (w === 320 && theme === 'light') await nav(`http://127.0.0.1:${PORT91}/index.html`);
    if (w === 320 && theme === 'dark') await nav(`http://127.0.0.1:${PORT91}/index.html`);
    await setTheme(theme);
    const m = await cdp.eval(HEADER_FN, S);
    m.width = w; results.header.push(m);
    log(`${theme} ${w}px: marca ${m.brand ? m.brand.w + 'x' + m.brand.h : '-'} símbolo ${m.symbol ? m.symbol.w + 'x' + m.symbol.h + '/' + m.symbol.display : '-'} logo ${m.logo ? m.logo.display : '-'} nome ${m.name ? m.name.w + 'px/' + m.nameFontPx + 'px 1linha=' + m.nameSingleLine : '-'} overflow=${m.overflowPx} gap=${m.gapBrandNav}`);
    if ([1440, 390].includes(w) || (w === 320 && theme === 'light') || [599, 600, 767, 768].includes(w)) {
      const hh = m.headerH || 80;
      await shot(`silas-header-${w}-${theme}.png`, { x: 0, y: 0, width: w, height: Math.min(hh + 4, 900), scale: 1 });
      // guarda rect do nome para amostragem de pixels (relativo ao clip)
      fs.writeFileSync(`${OUT}/silas-header-${w}-${theme}.json`, JSON.stringify({ width: w, theme, nameRect: m.name, headerH: hh, bg: m.nameBg, nameColor: m.nameColor, boldColor: m.boldColor }, null, 2));
    }
  }
}

// ---------- A2. v9 para comparação do overflow ----------
phase = 'A-header-v9';
for (const theme of ['light', 'dark']) {
  for (const w of [601, 622, 640, 700, 768, 1440]) {
    await setViewport(w);
    await nav(`http://127.0.0.1:${PORT9}/index.html`);
    await setTheme(theme);
    const m = await cdp.eval(HEADER_FN, S);
    m.width = w; results.headerV9.push(m);
    log(`v9 ${theme} ${w}px: overflow=${m.overflowPx} marca=${m.brand ? m.brand.w : '-'} gap=${m.gapBrandNav}`);
  }
}

// ---------- A3. tema padrão em perfil limpo ----------
phase = 'A-default-theme';
// novo alvo com perfil limpo: usa outro user-data-dir via segunda instância do Chrome
const chrome2 = spawn(CHROME, ['--headless=new', '--no-sandbox', '--disable-gpu', '--remote-debugging-port=9224', '--user-data-dir=/tmp/silas-v91-clean', '--window-size=1440,900', 'about:blank'], { stdio: 'ignore' });
const ws2 = await getWsUrl(9224);
const cdp2 = new CDP(ws2); await cdp2.ready;
const { targetId: t2 } = await cdp2.send('Target.createTarget', { url: 'about:blank' });
const { sessionId: s2 } = await cdp2.send('Target.attachToTarget', { targetId: t2, flatten: true });
await cdp2.send('Runtime.enable', {}, s2); await cdp2.send('Page.enable', {}, s2);
await cdp2.send('Page.navigate', { url: `http://127.0.0.1:${PORT91}/index.html` }, s2); await sleep(1500);
results.defaultTheme = await cdp2.eval(`({theme: document.documentElement.dataset.theme, stored: localStorage.getItem('birthhub_theme'), prefersDark: matchMedia('(prefers-color-scheme: dark)').matches})`, s2);
log('perfil limpo:', JSON.stringify(results.defaultTheme));
await cdp2.send('Target.closeTarget', { targetId: t2 }); chrome2.kill();

// ---------- A4. nome acessível único após alternar tema ----------
phase = 'A-a11y-name';
await setViewport(1440); await nav(`http://127.0.0.1:${PORT91}/index.html`); await setTheme('light');
async function clickThemeBtn() { const c = await centerOf('#theme-btn'); if (c) await realClick(c.x, c.y); await sleep(400); }
await clickThemeBtn(); // claro -> escuro
await clickThemeBtn(); // escuro -> claro
results.a11yName = await cdp.eval(`(()=>{
  const brand=document.querySelector('.brand');
  const kids=[...brand.querySelectorAll('*')];
  return { theme: document.documentElement.dataset.theme,
    ariaCount: document.querySelectorAll('.brand[aria-label]').length,
    ariaLabel: brand.getAttribute('aria-label'),
    brandTitle: brand.getAttribute('title'),
    kidsWithTitleOrAria: kids.filter(e=>e.hasAttribute('title')||e.hasAttribute('aria-label')).map(e=>e.tagName+'.'+e.className),
    brandText: brand.textContent.trim() };
})()`, S);
log('nome acessível:', JSON.stringify(results.a11yName));

// ---------- B. DOJO — clique real de mouse ----------
phase = 'B-dojo-mouse';
await setViewport(1440); await setTheme('light');
await cdp.eval(`window.scrollTo({top: document.querySelector('#dojo-widget').getBoundingClientRect().top + window.scrollY - 120, behavior:'instant'})`, S); await sleep(700);
const dojoState = () => cdp.eval(`(()=>{
  const opts=[...document.querySelectorAll('.dojo-opt')].map(b=>({key:b.dataset.dojo, pressed:b.getAttribute('aria-pressed')}));
  const fb=document.querySelector('#dojo-feedback');
  return { opts, interp: fb?fb.querySelector('.dojo-interp')?.textContent?.trim()||'':null,
    dims: [...document.querySelectorAll('#dojo-feedback .dojo-dim')].map(d=>d.textContent.replace(/\\s+/g,' ').trim()),
    disclaimer: document.querySelector('.dojo-disclaimer')?.textContent?.trim()||null };
})()`, S);
const dojoBefore = await cdp.eval(`getComputedStyle(document.querySelector('.dojo-visual'),'::before').pointerEvents`, S);
results.dojo.push({ method: 'setup', beforePointerEvents: dojoBefore, state: await dojoState() });
log('::before pointer-events =', dojoBefore, '| estado inicial:', JSON.stringify(results.dojo[0].state.opts));
for (const key of ['investigar', 'desconto', 'valor']) {
  const sel = `.dojo-opt[data-dojo="${key}"]`;
  const hit = await cdp.eval(`(()=>{const el=document.querySelector(${JSON.stringify(sel)}); const b=el.getBoundingClientRect(); const cx=b.x+b.width/2, cy=b.y+b.height/2; const at=document.elementFromPoint(cx,cy); return {cx:+cx.toFixed(1), cy:+cy.toFixed(1), hitIsButton: at===el, hitTag: at?at.tagName+'.'+(at.className||''):null};})()`, S);
  const before = await dojoState();
  await realClick(hit.cx, hit.cy);
  const after = await dojoState();
  results.dojo.push({ method: 'mouse real (Input.dispatchMouseEvent)', key, elementFromPoint: hit, before: before.opts, after: after.opts, interp: after.interp, dims: after.dims });
  log(`mouse ${key}: hitIsButton=${hit.hitIsButton} pressed=${JSON.stringify(after.opts.map(o=>o.key+':'+o.pressed))} dims=${JSON.stringify(after.dims)}`);
}
await shot('silas-dojo-after-valor-mouse.png', { x: 0, y: 0, width: 1440, height: 900, scale: 1 });

// ---------- B2. DOJO — toque emulado (mobile) ----------
phase = 'B-dojo-touch';
await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 }, S);
await cdp.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true }, S);
await nav(`http://127.0.0.1:${PORT91}/index.html`); await setTheme('light');
await cdp.eval(`window.scrollTo({top: document.querySelector('#dojo-widget').getBoundingClientRect().top + window.scrollY - 80, behavior:'instant'})`, S); await sleep(700);
const tapSel = '.dojo-opt[data-dojo="valor"]';
const tapPt = await cdp.eval(`(()=>{const el=document.querySelector(${JSON.stringify(tapSel)}); const b=el.getBoundingClientRect(); const cx=b.x+b.width/2, cy=b.y+b.height/2; const at=document.elementFromPoint(cx,cy); return {cx:+cx.toFixed(1), cy:+cy.toFixed(1), hitIsButton: at===el, hitTag: at?at.tagName+'.'+(at.className||''):null};})()`, S);
const beforeTap = await dojoState();
await realTap(tapPt.cx, tapPt.cy);
const afterTap = await dojoState();
results.dojo.push({ method: 'toque emulado (Input.dispatchTouchEvent, viewport 390x844 mobile, deviceScaleFactor 2)', key: 'valor', elementFromPoint: tapPt, before: beforeTap.opts, after: afterTap.opts, interp: afterTap.interp, dims: afterTap.dims });
log(`toque valor: hitIsButton=${tapPt.hitIsButton} pressed=${JSON.stringify(afterTap.opts.map(o=>o.key+':'+o.pressed))}`);
await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: false }, S);
await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false }, S);

// ---------- C. REGRESSÃO ----------
phase = 'C-regressao';
await setViewport(1440); await nav(`http://127.0.0.1:${PORT91}/index.html`); await setTheme('light');
const reg = results.regression;
// centralização dos títulos de grupo
reg.centering = await cdp.eval(`(()=>{
  const out={};
  for (const id of ['pillars-title','complementary-title']) {
    const el=document.getElementById(id);
    const sec=el.closest('section');
    const b=el.getBoundingClientRect(), s=sec.getBoundingClientRect();
    out[id]={ textAlign:getComputedStyle(el).textAlign, centerOffsetPx:+((b.x+b.width/2)-(s.x+s.width/2)).toFixed(2), elW:+b.width.toFixed(1), secW:+s.width.toFixed(1) };
  }
  return out;
})()`, S);
log('centralização:', JSON.stringify(reg.centering));
// CTA hero -> sandbox
{
  const c = await centerOf('.hero .primary[href="#sandbox"]');
  await cdp.eval(`window.scrollTo({top:0,behavior:'instant'})`, S); await sleep(400);
  await realClick(c.x, c.y); await sleep(600);
  reg.cta = await cdp.eval(`({hash: location.hash, sandboxInView: (()=>{const b=document.querySelector('#sandbox').getBoundingClientRect(); return b.top>=0 && b.top<innerHeight;})()})`, S);
  log('CTA:', JSON.stringify(reg.cta));
}
// sandbox: trocar oportunidade + aprovar
{
  await cdp.eval(`document.querySelector('#sandbox').scrollIntoView({behavior:'instant', block:'start'})`, S); await sleep(600);
  const opp = await centerOf('.opp-btn[data-opp="1038"]');
  await realClick(opp.x, opp.y);
  const afterOpp = await cdp.eval(`({pressed: [...document.querySelectorAll('.opp-btn')].map(b=>[b.dataset.opp, b.getAttribute('aria-pressed')]), title: document.querySelector('#opp-title').textContent})`, S);
  const ap = await centerOf('#approve-btn');
  await realClick(ap.x, ap.y); await sleep(400);
  const afterAp = await cdp.eval(`({status: document.querySelector('#sandbox-status').textContent.trim(), timelineItems: document.querySelectorAll('#timeline li').length})`, S);
  reg.sandbox = { afterOpp, afterAp };
  log('sandbox:', JSON.stringify(reg.sandbox));
}
// simulador: valores padrão + perturbação
{
  reg.simulator = await cdp.eval(`(()=>{
    const read=()=>({people:document.querySelector('#sim-people').value, hours:document.querySelector('#sim-hours').value, pct:document.querySelector('#sim-pct').value, cost:document.querySelector('#sim-cost').value, outH:document.querySelector('#sim-hours-month').textContent, outV:document.querySelector('#sim-value-month').textContent});
    const def=read();
    const el=document.querySelector('#sim-people'); el.value='30'; el.dispatchEvent(new Event('input',{bubbles:true}));
    const pert=read();
    el.value='15'; el.dispatchEvent(new Event('input',{bubbles:true}));
    const back=read();
    return {default:def, perturbed30:pert, restored:back};
  })()`, S);
  log('simulador:', JSON.stringify(reg.simulator));
}
// vídeo 10 s
{
  reg.video = await cdp.eval(`(async ()=>{
    const v=document.querySelector('.video-wrap video');
    v.muted=true; v.load();
    await new Promise(r=>{ if(v.readyState>=1) r(); else v.addEventListener('loadedmetadata', r, {once:true}); setTimeout(r, 5000); });
    const meta={duration: v.duration, readyState: v.readyState, src: v.currentSrc.split('/').pop(), hasSource: !!v.querySelector('source')};
    let playOk=false, t0=0, t1=0;
    try { await v.play(); playOk=true; t0=v.currentTime; await new Promise(r=>setTimeout(r,2000)); t1=v.currentTime; v.pause(); } catch(e){ meta.playError=String(e); }
    return {...meta, playOk, t0:+t0.toFixed(2), t1:+t1.toFixed(2), advanced: +(t1-t0).toFixed(2)};
  })()`, S, true);
  log('vídeo:', JSON.stringify(reg.video));
}
// formulário + ausência da promessa
{
  reg.form = await cdp.eval(`(()=>{
    const f=document.querySelector('#demo-form');
    const inputs=[...f.querySelectorAll('input')].map(i=>({name:i.name||i.id, type:i.type, required:i.required}));
    return { inputs, note: document.querySelector('#demo-note')?.textContent?.trim(), pageHasDiaUtil: document.body.innerText.toLowerCase().includes('dia útil'), pageHasRespostaEm: document.body.innerText.toLowerCase().includes('resposta em') };
  })()`, S);
  // preenche e envia com clique real no submit
  await cdp.eval(`(()=>{const f=document.querySelector('#demo-form'); const set=(sel,v)=>{const el=f.querySelector(sel); if(!el) return; el.value=v; el.dispatchEvent(new Event('input',{bubbles:true}));}; set('input[name="name"], #demo-name', 'Teste Silas'); set('input[type="email"]', 'silas@teste.local'); set('input[name="company"], #demo-company', 'Empresa Teste');})()`, S);
  const sub = await centerOf('#demo-submit');
  // rola o form para a vista antes de clicar
  await cdp.eval(`document.querySelector('#demo-form').scrollIntoView({behavior:'instant',block:'center'})`, S); await sleep(500);
  const sub2 = await centerOf('#demo-submit');
  await realClick(sub2.x, sub2.y); await sleep(400);
  reg.form.mailto = await cdp.eval(`document.querySelector('#demo-form').dataset.mailto || null`, S);
  reg.form.mailtoOk = !!reg.form.mailto && reg.form.mailto.startsWith('mailto:?subject=') && reg.form.mailto.includes(encodeURIComponent('Solicitação de demonstração'));
  log('form:', JSON.stringify(reg.form));
}
// menu móvel
{
  phase = 'C-menu-mobile';
  await setViewport(390); await nav(`http://127.0.0.1:${PORT91}/index.html`); await setTheme('light');
  const mb = await centerOf('#menu-btn');
  await realClick(mb.x, mb.y); await sleep(400);
  reg.mobileMenu = await cdp.eval(`(()=>{
    const nav=document.querySelector('#mobile-nav');
    const links=[...nav.querySelectorAll('a')].map(a=>({text:a.textContent.trim(), href:a.getAttribute('href'), visible: a.getBoundingClientRect().height>0}));
    return { hidden: nav.hidden, ariaExpanded: document.querySelector('#menu-btn').getAttribute('aria-expanded'), links };
  })()`, S);
  log('menu móvel:', JSON.stringify(reg.mobileMenu));
  // clica no link Simulador do menu móvel com clique real
  const linkPt = await cdp.eval(`(()=>{const a=[...document.querySelectorAll('#mobile-nav a')].find(x=>x.getAttribute('href')==='#simulator'); const b=a.getBoundingClientRect(); return {x:b.x+b.width/2, y:b.y+b.height/2};})()`, S);
  await realClick(linkPt.x, linkPt.y); await sleep(600);
  reg.mobileMenu.afterClick = await cdp.eval(`({hash: location.hash, simInView: (()=>{const b=document.querySelector('#simulator').getBoundingClientRect(); return b.top>=0 && b.top<innerHeight;})()})`, S);
  log('menu móvel pós-clique:', JSON.stringify(reg.mobileMenu.afterClick));
}

// ---------- D. diff v9 x v9.1 (arquivos) ----------
phase = 'D-diff';
results.diff = await new Promise(res => {
  const p = spawn('diff', ['-u', V9 + '/index.html', V91 + '/index.html']);
  let out = ''; p.stdout.on('data', d => out += d); p.on('close', () => res({ diffLines: out.split('\n').length, adds: (out.match(/^\+[^+]/gm) || []).length, dels: (out.match(/^-[^-]/gm) || []).length, hunks: out }));
});
results.consoleErrors = errors;
results.meta.finished = new Date().toISOString();
fs.writeFileSync(`${OUT}/silas-resultados.json`, JSON.stringify(results, null, 2));
log('resultados salvos em silas-resultados.json. Erros de console/exceção: ' + errors.length);
await cdp.send('Target.closeTarget', { targetId });
chrome.kill(); srv91.kill(); srv9.kill();
process.exit(0);
