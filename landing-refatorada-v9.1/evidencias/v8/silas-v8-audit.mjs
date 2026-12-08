// Auditoria independente SILAS — Landing Birth Hub 360 v8
// Script PRÓPRIO do auditor (não reutiliza medir-contraste.js nem teste-cdp.mjs
// do executor). Mede contraste via getComputedStyle no navegador, testa
// regressões e grava evidências em evidencias/v8/.
// Uso: node /tmp/silas-v8-audit.mjs
import { spawn } from 'node:child_process';
import { writeFileSync, mkdirSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = '/home/hatch/workspace/Birth-Hub-360-Landing-v8';
const OUT = resolve(ROOT, 'evidencias/v8/screenshots');
const JSON_OUT = resolve(ROOT, 'evidencias/v8/silas-v8-audit-resultados.json');
const CHROME = '/home/hatch/.cache/ms-playwright/chromium-1248/chrome-linux/chrome';
const PORT = 8131, CDP_PORT = 9223;
const PROFILE = `/tmp/silas-v8-profile-${Date.now()}`;
mkdirSync(OUT, { recursive: true });

const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const results = { checks: [], contrast: { light: [], dark: [] }, sequences: {}, consoleErrors: [], networkHosts: [], screenshots: [] };
function check(name, pass, detail = '') {
  results.checks.push({ name, pass: !!pass, detail: String(detail).slice(0, 400) });
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? ' — ' + String(detail).slice(0, 200) : ''}`);
}

// ---------- CDP client (WebSocket nativo do Node 24) ----------
let ws, msgId = 0; const pending = new Map();
const cdpEvents = [];
function cdpConnect(url) {
  return new Promise((resolveCdp, rejectCdp) => {
    ws = new WebSocket(url);
    ws.onopen = () => resolveCdp();
    ws.onerror = (e) => rejectCdp(new Error('WS error'));
    ws.onmessage = (ev) => {
      const m = JSON.parse(ev.data);
      if (m.id && pending.has(m.id)) { const { res, rej } = pending.get(m.id); pending.delete(m.id); m.error ? rej(new Error(JSON.stringify(m.error))) : res(m.result); }
      else if (m.method) cdpEvents.push(m);
    };
  });
}
function cdpSend(method, params = {}) {
  return new Promise((res, rej) => { const id = ++msgId; pending.set(id, { res, rej }); ws.send(JSON.stringify({ id, method, params })); });
}
async function evalJs(expression, awaitPromise = false) {
  const r = await cdpSend('Runtime.evaluate', { expression, returnByValue: true, awaitPromise });
  if (r.exceptionDetails) throw new Error('JS exception: ' + JSON.stringify(r.exceptionDetails).slice(0, 500));
  return r.result.value;
}
async function shot(name, fullPage = false) {
  const p = resolve(OUT, name);
  const r = await cdpSend('Page.captureScreenshot', { format: 'png', captureBeyondViewport: fullPage });
  writeFileSync(p, Buffer.from(r.data, 'base64'));
  results.screenshots.push(name);
  console.log('shot: ' + name);
}
async function setWidth(w, h = 900) {
  await cdpSend('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: w < 500 });
  await cdpSend('Page.reload', { ignoreCache: true });
  await sleep(1200);
}
async function reload() { await cdpSend('Page.reload', { ignoreCache: true }); await sleep(1200); }

// ---------- coletor em página (contraste + estrutura) ----------
const COLLECTOR = `(() => {
  function parseRGB(s){const m=s&&s.match(/rgba?\\(([^)]+)\\)/);if(!m)return null;const p=m[1].split(',').map(Number);return [p[0],p[1],p[2],p.length>3?p[3]:1];}
  function lum(c){const f=v=>{v/=255;return v<=0.03928?v/12.92:Math.pow((v+0.055)/1.055,2.4)};return 0.2126*f(c[0])+0.7152*f(c[1])+0.0722*f(c[2]);}
  function ratio(fg,bg){const a=lum(fg),b=lum(bg);return (Math.max(a,b)+0.05)/(Math.min(a,b)+0.05);}
  function effBg(el){let n=el,img=null;while(n&&n!==document.documentElement){const cs=getComputedStyle(n);if(cs.backgroundImage&&cs.backgroundImage!=='none'&&!img)img=cs.backgroundImage;const c=parseRGB(cs.backgroundColor);if(c&&c[3]>0)return{bg:c.slice(0,3),img};n=n.parentElement;}return{bg:parseRGB(getComputedStyle(document.documentElement).backgroundColor).slice(0,3),img};}
  function sel(el){if(el.id)return '#'+el.id;let s=el.tagName.toLowerCase();if(el.className&&typeof el.className==='string'){const c=el.className.trim().split(/\\s+/).filter(x=>x&&!x.startsWith('reveal')).slice(0,2).join('.');if(c)s+='.'+c;}return s;}
  function measure(el){const cs=getComputedStyle(el);const fg=parseRGB(cs.color);const {bg,img}=effBg(el);const r=fg?ratio(fg,bg):null;return{sel:sel(el),tag:el.tagName,text:(el.textContent||'').trim().replace(/\\s+/g,' ').slice(0,60),size:parseFloat(cs.fontSize),weight:cs.fontWeight,color:cs.color,bg:'rgb('+bg.join(', ')+')',bgImage:img?String(img).slice(0,80):null,ratio:r?+r.toFixed(2):null,align:cs.textAlign,visible:el.getBoundingClientRect().width>0&&getComputedStyle(el).visibility!=='hidden'};}
  const out={theme:document.documentElement.dataset.theme,headings:[],subs:[],h1box:null,plate:null};
  document.querySelectorAll('h1,h2,h3').forEach(h=>out.headings.push(measure(h)));
  const seen=new Set();
  document.querySelectorAll('p[class*="sub"],p.lead,p.demo-note,.sim-note,.agents-note').forEach(p=>{if(!seen.has(p)){seen.add(p);out.subs.push(measure(p));}});
  document.querySelectorAll('h2').forEach(h=>{let s=h.nextElementSibling;while(s&&s.tagName!=='P')s=s.nextElementSibling;if(s&&!seen.has(s)){seen.add(s);out.subs.push(measure(s));}});
  const h1=document.querySelector('h1');if(h1){const cs=getComputedStyle(h1);out.h1box={backgroundColor:cs.backgroundColor,backgroundImage:cs.backgroundImage,borderWidth:cs.borderWidth,boxShadow:cs.boxShadow,padding:cs.padding};}
  const plate=document.querySelector('.plate');if(plate){const cs=getComputedStyle(plate);out.plate={bg:cs.backgroundColor};}
  const modStrong=document.querySelector('.summary-main strong');if(modStrong)out.modulesTitle=measure(modStrong);
  return out;
})()`;

// ---------- sequência de tons (h2 e subs em ordem de página) ----------
const SEQUENCES = `(() => {
  const seq={h2:[],sub:[]};
  const h2s=[...document.querySelectorAll('.dor-h,.agents-h,.player-h,.gov-h,.dojo-h,.roles-h,.sim-h,.story-h,#faq-title,#demo-title,#closing-title')];
  h2s.forEach(h=>seq.h2.push({t:(h.textContent||'').trim().slice(0,30),c:getComputedStyle(h).color}));
  const subs=[...document.querySelectorAll('.dor-sub,.agents-sub,.player-sub,.gov-sub,.dojo-sub,.sim-sub,.story-sub,.faq-sub,.demo-sec .sub,.closing-sub')];
  const byClass=['.dor-h','.agents-h','.player-h','.gov-h','.dojo-h','.roles-h','.sim-h','.story-h','#faq-title','#demo-title','#closing-title'];
  // subs: p seguinte a cada h2 da sequência
  byClass.forEach(s=>{const h=document.querySelector(s);if(!h)return;let n=h.nextElementSibling;while(n&&n.tagName!=='P')n=n.nextElementSibling;if(n)seq.sub.push({t:(n.textContent||'').trim().slice(0,30),c:getComputedStyle(n).color});});
  return seq;
})()`;

async function contrastPass(theme) {
  const data = await evalJs(COLLECTOR);
  results.contrast[theme] = data;
  let worst = 99; const fails = [];
  const all = [...data.headings, ...data.subs];
  for (const m of all) {
    if (m.ratio == null) { fails.push(m.sel + ' (sem razão)'); continue; }
    if (m.ratio < worst) worst = m.ratio;
    if (m.ratio < 4.5) fails.push(`${m.sel} ${m.ratio}:1 "${m.text}"`);
    if (m.color === 'rgb(255, 255, 255)' || m.color === 'rgb(0, 0, 0)') fails.push(`${m.sel} título branco/preto`);
    if (m.bgImage) fails.push(`${m.sel} fundo com imagem/gradiente atrás do texto`);
  }
  check(`Contraste ${theme}: ${all.length} pares (h1/h2/h3+subs) todos ≥4,5:1`, fails.length === 0, fails.length ? fails.join(' | ') : `pior ${worst.toFixed(2)}:1`);
  // h1 sem painel no claro
  if (theme === 'light') {
    const b = data.h1box;
    check('h1 claro sem painel (bg/borda/sombra)', b.backgroundColor === 'rgba(0, 0, 0, 0)' && b.backgroundImage === 'none' && b.boxShadow === 'none' && parseFloat(b.borderWidth) === 0, JSON.stringify(b));
    check('Centro de comando (.plate) continua escuro no claro', /rgb\(1[0-9], 1[0-9], 2[0-9]\)/.test(data.plate.bg), data.plate.bg);
  }
  // títulos centralizados
  const notCenter = data.headings.filter(h => h.align !== 'center').map(h => h.sel + ':' + h.align);
  check(`Títulos centralizados (${theme})`, notCenter.length === 0, notCenter.join(' | ') || `${data.headings.length} headings center`);
  // sequência sem repetição entre vizinhos
  const sq = await evalJs(SEQUENCES);
  results.sequences[theme] = sq;
  const h2c = sq.h2.map(x => x.c), subc = sq.sub.map(x => x.c);
  const repH = h2c.filter((c, i) => i > 0 && c === h2c[i - 1]);
  const repS = subc.filter((c, i) => i > 0 && c === subc[i - 1]);
  check(`Matriz de tons sem repetição vizinha (${theme})`, repH.length === 0 && repS.length === 0, `h2:[${h2c.join(' | ')}] sub:[${subc.join(' | ')}]${repH.length ? ' REP-H2!' : ''}${repS.length ? ' REP-SUB!' : ''}`);
  return { fails, worst };
}

async function main() {
  const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1', '--directory', ROOT], { stdio: 'ignore' });
  const chrome = spawn(CHROME, ['--headless=new', '--no-sandbox', '--disable-gpu', '--hide-scrollbars', `--remote-debugging-port=${CDP_PORT}`, `--user-data-dir=${PROFILE}`, '--window-size=1440,900', 'about:blank'], { stdio: 'ignore' });
  try {
    await sleep(2500);
    const list = await (await fetch(`http://127.0.0.1:${CDP_PORT}/json/list`)).json();
    const page = list.find(t => t.type === 'page');
    await cdpConnect(page.webSocketDebuggerUrl);
    await cdpSend('Page.enable'); await cdpSend('Runtime.enable'); await cdpSend('Network.enable');
    await cdpSend('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    await cdpSend('Page.navigate', { url: `http://127.0.0.1:${PORT}/` });
    await sleep(3500); // load + sequência do hero (520/1020/1650ms)

    // ---- baseline: tema padrão claro ----
    check('Tema padrão é claro (fresh profile)', (await evalJs(`document.documentElement.dataset.theme`)) === 'light');
    check('birthhub_theme ausente no 1º acesso', (await evalJs(`localStorage.getItem('birthhub_theme')`)) === null);
    check('Sem overflow horizontal @1440 claro', (await evalJs(`document.documentElement.scrollWidth<=window.innerWidth`)) === true, await evalJs(`'scrollW='+document.documentElement.scrollWidth+' innerW='+window.innerWidth`));

    // ---- contradição: texto renderizado ----
    const FORBIDDEN = ['1 dia útil', 'Solicitar demonstração', 'Sessão guiada', 'sessão guiada', 'sessão de 30 minutos', 'resposta em até'];
    const found = await evalJs(`(()=>{const t=document.body.innerText;return ${JSON.stringify(FORBIDDEN)}.filter(s=>t.includes(s));})()`);
    check('Texto renderizado sem contradição (6 termos)', found.length === 0, found.join(', ') || 'nenhum encontrado');
    const heroCta = await evalJs(`(()=>{const a=document.querySelector('.acts .primary');return {text:a.textContent.trim().replace(/\\s+/g,' '),href:a.getAttribute('href')}})()`);
    check('Hero tem CTA único "Experimentar a demonstração" → #sandbox', heroCta.text.includes('Experimentar a demonstração') && heroCta.href === '#sandbox', JSON.stringify(heroCta));
    check('Nenhum link href="#demo" na página', (await evalJs(`document.querySelectorAll('a[href="#demo"]').length`)) === 0);
    check('demo-note honesta', (await evalJs(`document.querySelector('#demo-note').textContent`)).includes('nenhum envio externo'));

    // ---- contraste claro ----
    await contrastPass('light');

    // ---- sandbox ----
    await evalJs(`document.querySelector('.opp-btn[data-opp="1038"]').click()`);
    await sleep(400);
    check('Sandbox troca para #1038', (await evalJs(`document.querySelector('#opp-title').textContent`)).includes('#1038'));
    const tlBefore = await evalJs(`document.querySelectorAll('#timeline li').length`);
    await evalJs(`document.querySelector('#approve-btn').click()`);
    await sleep(400);
    const tlAfter = await evalJs(`document.querySelectorAll('#timeline li').length`);
    const tlText = await evalJs(`document.querySelector('#timeline').textContent`);
    check('Aprovar registra entrada na timeline', tlAfter > tlBefore && /aprov/i.test(tlText), `${tlBefore}→${tlAfter} itens`);
    await evalJs(`document.querySelector('#reset-btn').click()`);
    await sleep(400);
    check('Reset restaura #1042', (await evalJs(`document.querySelector('#opp-title').textContent`)).includes('#1042'));

    // ---- módulos ----
    await evalJs(`document.querySelector('.mod-btn[data-mod="p05"]').click()`);
    await sleep(400);
    const modPanel = await evalJs(`(()=>{const p=document.querySelector('#mod-panel');const cs=getComputedStyle(p);return {visible:cs.display!=='none'&&p.getBoundingClientRect().height>0,text:p.textContent.slice(0,120),expanded:document.querySelector('.mod-btn[data-mod="p05"]').getAttribute('aria-expanded')}})()`);
    check('Módulo P05 abre painel com conteúdo', modPanel.visible && modPanel.text.length > 20 && modPanel.expanded === 'true', JSON.stringify(modPanel).slice(0, 200));

    // ---- simulador ----
    const simDefault = await evalJs(`({h:document.querySelector('#sim-hours-month').textContent,v:document.querySelector('#sim-value-month').textContent})`);
    check('Simulador padrão 156 h/mês · R$ 10.920', simDefault.h.includes('156') && simDefault.v.includes('10.920'), JSON.stringify(simDefault));
    await evalJs(`(()=>{const i=document.querySelector('#sim-people');const setter=Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype,'value').set;setter.call(i,'20');i.dispatchEvent(new Event('input',{bubbles:true}));})()`);
    await sleep(400);
    const sim20 = await evalJs(`({h:document.querySelector('#sim-hours-month').textContent,v:document.querySelector('#sim-value-month').textContent})`);
    check('Simulador recalcula (20 pessoas → 208 h/mês · R$ 14.560)', sim20.h.includes('208') && sim20.v.includes('14.560'), JSON.stringify(sim20));
    await evalJs(`(()=>{const i=document.querySelector('#sim-people');const setter=Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype,'value').set;setter.call(i,'15');i.dispatchEvent(new Event('input',{bubbles:true}));})()`);

    // ---- dojo ----
    await evalJs(`document.querySelector('.dojo-opt[data-dojo="valor"]').click()`);
    await sleep(400);
    const dojoTxt = await evalJs(`document.querySelector('#dojo-feedback').textContent`);
    check('Dojo exibe feedback ao escolher resposta', dojoTxt.includes('Escolha uma resposta') === false && dojoTxt.length > 60, dojoTxt.slice(0, 120));

    // ---- vídeo ----
    const vidMeta = await evalJs(`(()=>{const v=document.querySelector('video');return {count:document.querySelectorAll('video').length,autoplay:v.hasAttribute('autoplay'),loop:v.hasAttribute('loop'),preload:v.getAttribute('preload'),poster:v.getAttribute('poster'),muted:v.muted,src:v.currentSrc||v.querySelector('source')?.src}})()`);
    check('Um único <video>, sem autoplay/loop, preload none, poster local', vidMeta.count === 1 && !vidMeta.autoplay && !vidMeta.loop && vidMeta.preload === 'none' && !!vidMeta.poster, JSON.stringify(vidMeta));
    const vidPlay = await evalJs(`(async()=>{const v=document.querySelector('video');v.muted=true;try{await v.play();}catch(e){return{err:String(e)}}await new Promise(r=>setTimeout(r,900));const t1=v.currentTime;await new Promise(r=>setTimeout(r,600));const t2=v.currentTime;v.pause();return{duration:v.duration,readyState:v.readyState,t1:+t1.toFixed(2),t2:+t2.toFixed(2),paused:v.paused};})()`, true);
    check('Vídeo real toca (tempo avança) e dura ~10 s', vidPlay.duration && Math.abs(vidPlay.duration - 10) < 0.6 && vidPlay.t2 > vidPlay.t1, JSON.stringify(vidPlay));

    // ---- screenshots claro ----
    await evalJs(`window.scrollTo({top:document.body.scrollHeight,behavior:'instant'})`); await sleep(700);
    await evalJs(`window.scrollTo({top:0,behavior:'instant'})`); await sleep(500);
    await shot('silas-v8-hero-1440-light.png');
    await shot('silas-v8-full-1440-light.png', true);

    // ---- tema escuro: toggle + persistência ----
    await evalJs(`document.querySelector('#theme-btn').click()`);
    await sleep(600);
    check('Toggle muda para dark e persiste (localStorage)', (await evalJs(`document.documentElement.dataset.theme`)) === 'dark' && (await evalJs(`localStorage.getItem('birthhub_theme')`)) === 'dark');
    await reload();
    check('Dark persiste após reload', (await evalJs(`document.documentElement.dataset.theme`)) === 'dark');
    await contrastPass('dark');
    await evalJs(`window.scrollTo({top:document.body.scrollHeight,behavior:'instant'})`); await sleep(700);
    await evalJs(`window.scrollTo({top:0,behavior:'instant'})`); await sleep(500);
    await shot('silas-v8-hero-1440-dark.png');
    await shot('silas-v8-full-1440-dark.png', true);
    await evalJs(`document.querySelector('#theme-btn').click()`);
    await sleep(400);
    check('Toggle volta para light', (await evalJs(`document.documentElement.dataset.theme`)) === 'light');

    // ---- overflow em várias larguras (claro) ----
    for (const w of [320, 360, 390, 768, 1024, 1440]) {
      await setWidth(w, 900);
      const ow = await evalJs(`({sw:document.documentElement.scrollWidth,iw:window.innerWidth})`);
      check(`Sem overflow horizontal @${w}px`, ow.sw <= ow.iw, `scrollW=${ow.sw} innerW=${ow.iw}`);
    }

    // ---- menu móvel @390 ----
    await setWidth(390, 844);
    await evalJs(`document.querySelector('#menu-btn').click()`);
    await sleep(400);
    const menu = await evalJs(`(()=>{const n=document.querySelector('#mobile-nav');const cs=getComputedStyle(n);return {expanded:document.querySelector('#menu-btn').getAttribute('aria-expanded'),visible:cs.display!=='none'&&n.getBoundingClientRect().height>0,label:document.querySelector('#menu-btn').getAttribute('aria-label')}})()`);
    check('Menu móvel abre @390px', menu.expanded === 'true' && menu.visible, JSON.stringify(menu));
    await shot('silas-v8-hero-390-light.png');
    await evalJs(`document.querySelector('#menu-btn').click()`);
    await sleep(300);

    // ---- formulário (por último: mailto pode navegar) ----
    await setWidth(1440, 900);
    const errBefore = results.consoleErrors.length;
    // validação negativa
    await evalJs(`document.querySelector('#demo-form').requestSubmit()`);
    await sleep(400);
    const neg = await evalJs(`({status:document.querySelector('#form-status').textContent,mailto:document.querySelector('#demo-form').dataset.mailto||null,invalid:document.querySelectorAll('[aria-invalid="true"]').length})`);
    check('Form vazio: valida e NÃO gera mailto', !neg.mailto && neg.invalid >= 3, JSON.stringify(neg));
    // positivo
    await evalJs(`(()=>{const set=(id,v)=>{const el=document.querySelector(id);const s=Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype,'value').set;s.call(el,v);el.dispatchEvent(new Event('input',{bubbles:true}));};set('#demo-nome','Ana Teste');set('#demo-email','ana@empresa.com');set('#demo-email','ana@empresa.com');set('#demo-empresa','Empresa Teste');set('#demo-whatsapp','11999999999');})()`);
    await evalJs(`document.querySelector('#demo-form').requestSubmit()`);
    await sleep(600);
    const pos = await evalJs(`(()=>{const f=document.querySelector('#demo-form');const m=f.dataset.mailto||'';return {mailto:m.slice(0,120),hasName:m.includes('Ana%20Teste')||m.includes('Ana Teste'),hasEmail:m.includes('ana%40empresa.com'),hasPendente:m.includes('canal%20oficial%20de%20contato%20pendente'),hasDiaUtil:m.includes('dia%20%C3%BAtil')||m.includes('1 dia'),status:document.querySelector('#form-status').textContent,hasRecebido:document.body.innerText.includes('Recebido.')}})()`);
    check('Form gera mailto com dados reais + aviso de canal pendente', pos.hasName && pos.hasEmail && pos.hasPendente && !pos.hasDiaUtil, JSON.stringify(pos).slice(0, 300));
    check('Form sem sucesso fingido ("Recebido")', pos.hasRecebido === false && pos.status.includes('Abrindo seu aplicativo'), pos.status);
    await shot('silas-v8-form-1440-light.png');

    // ---- rede: só local ----
    const hosts = new Set();
    for (const e of cdpEvents) {
      if (e.method === 'Network.requestWillBeSent') { try { hosts.add(new URL(e.params.request.url).host); } catch {} }
      if (e.method === 'Runtime.exceptionThrown') results.consoleErrors.push('exception: ' + JSON.stringify(e.params.exceptionDetails).slice(0, 300));
      if (e.method === 'Runtime.consoleAPICalled' && e.params.type === 'error') results.consoleErrors.push('console.error: ' + JSON.stringify(e.params.args).slice(0, 300));
    }
    results.networkHosts = [...hosts];
    check('Rede: só requisições locais (127.0.0.1)', [...hosts].every(h => h.startsWith('127.0.0.1') || h === 'localhost'), [...hosts].join(', '));
    const errs = results.consoleErrors.filter(e => !/mailto/i.test(e));
    check('Zero erros de console / exceções JS (exceto mailto externo)', errs.length === 0, errs.slice(0, 3).join(' | ') || 'nenhum');
  } finally {
    try { chrome.kill('SIGKILL'); } catch {}
    try { server.kill('SIGKILL'); } catch {}
  }
  writeFileSync(JSON_OUT, JSON.stringify(results, null, 2));
  const failed = results.checks.filter(c => !c.pass);
  console.log(`\n==== RESUMO SILAS v8: ${results.checks.length - failed.length}/${results.checks.length} PASS; ${failed.length} FAIL ====`);
  failed.forEach(f => console.log('  FAIL: ' + f.name + ' — ' + f.detail));
  process.exit(failed.length ? 1 : 0);
}
main().catch(e => { console.error('AUDIT CRASH:', e); process.exit(2); });
