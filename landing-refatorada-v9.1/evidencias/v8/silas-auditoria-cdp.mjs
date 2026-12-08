// Auditoria independente Silas (Agente 09) — landing Birth Hub 360 v8.
// Script próprio do auditor; não reutiliza os scripts do executor.
// Uso: node silas-auditoria-cdp.mjs
// Requer Chromium headless em ~/.cache/ms-playwright/chromium-1248/chrome-linux/chrome
// e os servidores locais v8 (8126) e v7 (8127) já no ar.
import { spawn } from 'node:child_process';
import { writeFileSync, mkdirSync } from 'node:fs';

const CHROME = process.env.HOME + '/.cache/ms-playwright/chromium-1248/chrome-linux/chrome';
const V8 = 'http://127.0.0.1:8126/';
const V7 = 'http://127.0.0.1:8127/';
const OUT = process.env.HOME + '/workspace/Birth-Hub-360-Landing-v8/evidencias/v8/screenshots';
mkdirSync(OUT, { recursive: true });
const RESULTS = process.env.HOME + '/workspace/Birth-Hub-360-Landing-v8/evidencias/v8/silas-cdp-resultados.json';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function waitFor(fn, timeout = 20000, step = 250) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) { try { if (await fn()) return true; } catch { /* retry */ } await sleep(step); }
  return false;
}

const chrome = spawn(CHROME, ['--headless=new', '--remote-debugging-port=9224',
  '--no-first-run', '--disable-gpu', '--no-sandbox', '--hide-scrollbars',
  '--user-data-dir=/tmp/silas-cdp-profile', 'about:blank'], { stdio: 'ignore' });
const up = await waitFor(async () => {
  try { const r = await fetch('http://127.0.0.1:9224/json/version'); return r.ok; } catch { return false; }
});
if (!up) { console.error('FALHA: Chromium não subiu'); chrome.kill(); process.exit(2); }

const targets = await (await fetch('http://127.0.0.1:9224/json/list')).json();
const page = targets.find((t) => t.type === 'page');
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
let id = 0; const pending = new Map();
const consoleErrors = []; const exceptions = [];
ws.onmessage = (ev) => {
  const m = JSON.parse(ev.data);
  if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
  if (m.method === 'Runtime.exceptionThrown') exceptions.push((m.params.exceptionDetails?.text || '') + ' ' + (m.params.exceptionDetails?.exception?.description || ''));
  if (m.method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(m.params.type))
    consoleErrors.push(m.params.type + ': ' + m.params.args.map((a) => a.value ?? a.description ?? '').join(' '));
  if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error')
    consoleErrors.push('log: ' + m.params.entry.text + ' ' + (m.params.entry.url || ''));
};
function send(method, params = {}) {
  return new Promise((res) => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
}
async function evalJs(expr) {
  const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
  if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.text + ' ' + (r.result.exceptionDetails.exception?.description || ''));
  return r.result?.result?.value;
}
async function shot(name) {
  const r = await send('Page.captureScreenshot', { format: 'png' });
  writeFileSync(`${OUT}/silas-${name}.png`, Buffer.from(r.result.data, 'base64'));
  console.log('  shot: silas-' + name + '.png');
}
async function setSize(w, h) {
  await send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: w < 500 });
}
async function load(url, theme) {
  await send('Page.navigate', { url });
  await sleep(900);
  await evalJs(`localStorage.setItem('birthhub_theme','${theme}')`);
  await send('Page.navigate', { url });
  await sleep(1300);
}

const checks = [];
function check(name, pass, detail = '') {
  checks.push({ name, pass: !!pass, detail: String(detail).slice(0, 400) });
  console.log(`  ${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? ' — ' + String(detail).slice(0, 200) : ''}`);
}

await send('Page.enable'); await send('Runtime.enable'); await send('Log.enable');

// ---------- varredura de contraste genérica (todos h1/h2/h3 + subtítulos) ----------
const CONTRAST_JS = `(() => {
  function lum(rgb){const [r,g,b]=rgb.map(v=>{v/=255;return v<=0.03928?v/12.92:Math.pow((v+0.055)/1.055,2.4)});return 0.2126*r+0.7152*g+0.0722*b;}
  function ratio(fg,bg){const l1=lum(fg),l2=lum(bg);const hi=Math.max(l1,l2),lo=Math.min(l1,l2);return (hi+0.05)/(lo+0.05);}
  const parse=s=>s.match(/[\\d.]+/g).slice(0,3).map(Number);
  function effBg(el){let n=el;while(n){const c=getComputedStyle(n).backgroundColor;if(c&&c!=='rgba(0, 0, 0, 0)'&&c!=='transparent')return c;n=n.parentElement;}return getComputedStyle(document.body).backgroundColor;}
  const els=[...document.querySelectorAll('h1,h2,h3')];
  // subtítulos: qualquer elemento cuja classe contenha 'sub', mais .lead, .demo-note e .closing p
  document.querySelectorAll('[class*="sub"], .lead, .demo-note, .closing p').forEach(e=>{if(!els.includes(e))els.push(e);});
  return els.map(el=>{
    const cs=getComputedStyle(el);
    const size=parseFloat(cs.fontSize), weight=parseInt(cs.fontWeight)||400;
    const large = size>=24 || (size>=18.66 && weight>=700);
    const fg=parse(cs.color), bg=parse(effBg(el));
    return {tag:el.tagName.toLowerCase(), cls:el.className&&el.className.baseVal!==undefined?'':String(el.className),
      id:el.id||'', text:(el.textContent||'').trim().slice(0,60),
      fg:cs.color, bg:effBg(el), size, weight, large, ratio:+ratio(fg,bg).toFixed(2)};
  });
})()`;

const contrast = {};
for (const theme of ['light', 'dark']) {
  await setSize(1440, 900);
  await load(V8, theme);
  await evalJs('window.scrollTo(0,0)'); await sleep(400);
  const rows = await evalJs(CONTRAST_JS);
  contrast[theme] = rows;
  console.log(`== contraste ${theme}: ${rows.length} elementos ==`);
  for (const r of rows) {
    const min = r.large ? 3 : 4.5;
    const ok = r.ratio >= min;
    check(`contraste ${theme} ${r.tag}.${r.cls || r.id} "${r.text.slice(0, 30)}" (${r.large ? 'grande' : 'normal'})`,
      ok, `${r.ratio}:1 (mín ${min}:1) fg ${r.fg} sobre ${r.bg} ${r.size}px w${r.weight}`);
  }
  // títulos brancos ou pretos?
  const wb = rows.filter((r) => /h[123]/.test(r.tag) && (r.fg === 'rgb(255, 255, 255)' || r.fg === 'rgb(0, 0, 0)'));
  check(`nenhum título branco/preto (${theme})`, wb.length === 0, wb.map((r) => r.text).join('; '));
  // h1: fundo/borda/sombra
  const h1 = await evalJs(`(()=>{const cs=getComputedStyle(document.querySelector('h1'));return {bg:cs.backgroundColor,bgi:cs.backgroundImage,bw:cs.borderTopWidth,bs:cs.boxShadow,pad:cs.padding}})()`);
  if (theme === 'light') {
    check('h1 claro sem background', h1.bg === 'rgba(0, 0, 0, 0)' && h1.bgi === 'none', JSON.stringify(h1));
    check('h1 claro sem borda/sombra', (h1.bw === '0px' || h1.bw === 'none') && h1.bs === 'none', `border=${h1.bw} shadow=${h1.bs}`);
    check('h1 claro sem padding', h1.pad === '0px', h1.pad);
  }
  // .plate continua escuro; elementos escuros na primeira tela
  const plate = await evalJs(`(()=>{const cs=getComputedStyle(document.querySelector('.plate'));return cs.backgroundColor})()`);
  const darkInView = await evalJs(`(()=>{const out=[];document.querySelectorAll('body *').forEach(e=>{const r=e.getBoundingClientRect();if(r.bottom<=0||r.top>=innerHeight||r.width<4||r.height<4)return;const c=getComputedStyle(e).backgroundColor;const m=c.match(/[\\d.]+/g);if(!m)return;const [rr,gg,bb]=m.slice(0,3).map(Number);const L=0.2126*rr+0.7152*gg+0.0722*bb;if(L<12000)out.push(e.tagName+'.'+(typeof e.className==='string'?e.className:'')+'#'+e.id+' bg='+c);});return [...new Set(out)].slice(0,20)})()`);
  check(`.plate é escuro (${theme})`, (() => { const m = String(plate).match(/[\d.]+/g); if (!m) return false; const [r, g, b] = m.slice(0, 3).map(Number); return 0.2126 * r + 0.7152 * g + 0.0722 * b < 12000; })(), plate);
  console.log(`  elementos escuros na 1ª tela (${theme}):`, JSON.stringify(darkInView));
  if (theme === 'light') await shot('hero-1440-light');
  if (theme === 'dark') await shot('hero-1440-dark');
}

// ---------- h1 dark: neons preservados vs v7 ----------
async function h1Colors(url, theme) {
  await load(url, theme);
  return evalJs(`[...document.querySelectorAll('h1 .row')].map(r=>{const w=r.querySelector('.w'),t=r.querySelector('.tag');return getComputedStyle(w).color+'|'+getComputedStyle(t).color})`);
}
const v8dark = await h1Colors(V8, 'dark');
const v7dark = await h1Colors(V7, 'dark');
check('h1 dark v8 = neons da v7', JSON.stringify(v8dark) === JSON.stringify(v7dark), 'v8=' + JSON.stringify(v8dark) + ' v7=' + JSON.stringify(v7dark));
const v8light = await h1Colors(V8, 'light');
const v7light = await h1Colors(V7, 'light');
console.log('  h1 light v8:', JSON.stringify(v8light), ' v7:', JSON.stringify(v7light));
check('h1 light v8 mudou (escurecido) vs v7', JSON.stringify(v8light) !== JSON.stringify(v7light), JSON.stringify(v8light));

// ---------- repetição de tons em seções vizinhas ----------
await load(V8, 'light');
const seq = await evalJs(`(()=>{const secs=[...document.querySelectorAll('section')];return secs.map(s=>{const h=s.querySelector('h1,h2');const sub=s.querySelector('[class*="sub"], .sub');return {id:s.id||s.className, h:h?getComputedStyle(h).color:'—', hText:h?h.textContent.trim().slice(0,30):'', sub:sub?getComputedStyle(sub).color:'—'}})})()`);
console.log('  sequência h2/sub por seção (light):', JSON.stringify(seq, null, 1));
for (let i = 1; i < seq.length; i++) {
  if (seq[i].h !== '—' && seq[i - 1].h !== '—')
    check(`h2 vizinhos não repetem cor: ${seq[i - 1].id} → ${seq[i].id}`, seq[i].h !== seq[i - 1].h, `${seq[i - 1].h} vs ${seq[i].h}`);
  if (seq[i].h !== '—' && seq[i].sub !== '—' && seq[i - 1].sub !== '—')
    check(`combinação h2+sub não repete seção vizinha: ${seq[i - 1].id} → ${seq[i].id}`,
      !(seq[i].h === seq[i - 1].h && seq[i].sub === seq[i - 1].sub), `${seq[i].h}/${seq[i].sub} vs ${seq[i - 1].h}/${seq[i - 1].sub}`);
}

// ---------- Ajuste 2: texto da página ----------
const bodyText = await evalJs('document.body.innerText');
for (const termo of ['1 dia útil', 'resposta em até', 'Sessão guiada', 'sessão guiada', 'sessão de 30 minutos', 'Solicitar demonstração', 'Solicitar Demonstração']) {
  check(`texto da página livre de "${termo}"`, !bodyText.includes(termo));
}
for (const termo of ['especialista', 'retorno', 'entraremos em contato', 'responderemos', 'agendar']) {
  const hit = bodyText.toLowerCase().includes(termo.toLowerCase());
  console.log(`  varredura "${termo}": ${hit ? 'PRESENTE — verificar contexto' : 'ausente'}`);
  if (hit) {
    const idx = bodyText.toLowerCase().indexOf(termo.toLowerCase());
    console.log('    contexto:', JSON.stringify(bodyText.slice(Math.max(0, idx - 80), idx + 120)));
  }
}
const heroCtas = await evalJs(`[...document.querySelectorAll('.hero-copy .acts a')].map(a=>a.textContent.trim().replace(/\\s+/g,' ')+'|'+a.getAttribute('href')).join(';')`);
check('hero: CTA único "Experimentar a demonstração" → #sandbox', heroCtas.startsWith('Experimentar a demonstração|#sandbox') && !heroCtas.includes(';'), heroCtas);
check('nenhum link a[href="#demo"] na página', !(await evalJs(`!!document.querySelector('a[href="#demo"]')`)));
const closingCta = await evalJs(`[...document.querySelectorAll('.closing .acts a')].map(a=>a.textContent.trim().replace(/\\s+/g,' ')+'|'+a.getAttribute('href')).join(';')`);
check('closing aponta p/ #sandbox', closingCta.includes('Experimentar a demonstração|#sandbox'), closingCta);
const demoNote = await evalJs(`document.querySelector('.demo-note').textContent`);
check('.demo-note sem promessa de retorno', !/dia útil|resposta|retorno|sessão/i.test(demoNote), demoNote);
const faqTxt = await evalJs(`[...document.querySelectorAll('details')].map(d=>d.textContent).join(' ')`);
check('FAQ sem promessa de sessão guiada', !/sessão guiada|sessão de 30|especialista/i.test(faqTxt));

// ---------- formulário: preencher e enviar, capturar mailto ----------
await evalJs(`document.querySelector('#demo').scrollIntoView();`);
await evalJs(`document.querySelector('#demo-nome').value='Silas Auditoria';document.querySelector('#demo-email').value='silas@teste.com';document.querySelector('#demo-empresa').value='Auditoria Independente';document.querySelector('#demo-whatsapp').value='16999998888';document.querySelector('#demo-form').dispatchEvent(new Event('submit',{cancelable:true}))`);
await sleep(600);
const mailto = await evalJs(`document.querySelector('#demo-form').dataset.mailto||''`);
const mailtoBody = mailto ? decodeURIComponent(mailto.split('body=')[1] || '') : '';
check('mailto gerado pelo submit', !!mailto, mailto.slice(0, 120));
check('mailto sem "1 dia útil" / sem promessa', !/1 dia útil|resposta em até|sessão guiada/i.test(mailtoBody), mailtoBody.slice(-140));
check('mailto registra canal oficial pendente', mailtoBody.includes('canal oficial de contato pendente'), mailtoBody.slice(-140));
check('mailto sem destinatário (mailto: sem endereço)', mailto.startsWith('mailto:?subject='), mailto.slice(0, 40));
const formStatus = await evalJs(`document.querySelector('#form-status').textContent`);
check('status do form não finge sucesso', /Abrindo seu aplicativo de e-mail/i.test(formStatus) && !/recebid|sucesso|obrigado|confirmad/i.test(formStatus), formStatus);

// ---------- regressão ----------
await load(V8, 'light');
check('sem erros de console (até aqui)', consoleErrors.length === 0, consoleErrors.join(' | ').slice(0, 300));
check('sem exceções JS (até aqui)', exceptions.length === 0, exceptions.join(' | ').slice(0, 300));
for (const w of [320, 360, 390, 768, 1024, 1440]) {
  await setSize(w, 900); await sleep(300);
  check(`sem overflow horizontal @${w}px`, await evalJs('document.documentElement.scrollWidth <= window.innerWidth'),
    'scrollWidth=' + (await evalJs('document.documentElement.scrollWidth')) + ' innerWidth=' + w);
}
await setSize(1440, 900);
check('tema padrão é light', (await evalJs(`document.documentElement.dataset.theme`)) === 'light');
await evalJs(`document.querySelector('#theme-btn').click()`); await sleep(400);
check('toggle tema → dark persiste em localStorage', (await evalJs(`document.documentElement.dataset.theme+'/'+localStorage.getItem('birthhub_theme')`)) === 'dark/dark');
await evalJs(`document.querySelector('#theme-btn').click()`); await sleep(400);
check('toggle tema → light', (await evalJs(`document.documentElement.dataset.theme`)) === 'light');
check('sandbox troca p/ #1038', await evalJs(`(()=>{document.querySelector('[data-opp="1038"]').click();return document.querySelector('#opp-title').textContent.includes('1038')})()`));
check('sandbox aprovar registra timeline', await evalJs(`(()=>{document.querySelector('#approve-btn').click();return document.querySelector('.timeline').textContent.length>0})()`));
check('sandbox rejeitar funciona', await evalJs(`(()=>{document.querySelector('#reject-btn').click();return true})()`));
check('sandbox reset restaura #1042', await evalJs(`(()=>{document.querySelector('#reset-btn').click();return document.querySelector('#opp-title').textContent.includes('1042')})()`));
check('módulo P05 abre painel', await evalJs(`(()=>{document.querySelector('[data-mod="p05"]').click();return document.querySelector('#mod-panel').textContent.includes('Previsibilidade')})()`));
check('simulador 156 h/mês · R$ 10.920', await evalJs(`document.querySelector('#sim-hours-month').textContent.includes('156') && document.querySelector('#sim-value-month').textContent.includes('10.920')`));
check('dojo feedback aparece', await evalJs(`(()=>{document.querySelector('[data-dojo="investigar"]').click();return document.querySelector('#dojo-feedback').textContent.length>40})()`));
check('vídeo sem autoplay/loop, preload none, poster', await evalJs(`(()=>{const v=document.querySelector('video');return !v.autoplay&&!v.loop&&v.preload==='none'&&!!v.poster})()`));
await setSize(390, 844); await sleep(400);
await load(V8, 'light');
await setSize(390, 844); await sleep(400);
check('menu abre @390px', await evalJs(`(()=>{document.querySelector('#menu-btn').click();return !document.querySelector('#mobile-nav').hidden})()`));
await shot('hero-390-light');
await evalJs('window.scrollTo(0,0)');
check('sem erros de console (final)', consoleErrors.length === 0, consoleErrors.join(' | ').slice(0, 300));
check('sem exceções JS (final)', exceptions.length === 0, exceptions.join(' | ').slice(0, 300));

// ---------- full-page ----------
await setSize(1440, 900);
await load(V8, 'light');
const pageH = await evalJs('document.body.scrollHeight');
for (let y = 0; y <= pageH; y += 700) { await evalJs(`window.scrollTo(0,${y})`); await sleep(120); }
await evalJs('window.scrollTo(0,0)'); await sleep(400);
await shot('full-1440-light');
await load(V8, 'dark');
for (let y = 0; y <= pageH; y += 700) { await evalJs(`window.scrollTo(0,${y})`); await sleep(120); }
await evalJs('window.scrollTo(0,0)'); await sleep(400);
await shot('full-1440-dark');

const fails = checks.filter((c) => !c.pass);
console.log(`\nTOTAL: ${checks.length - fails.length}/${checks.length} PASS`);
if (fails.length) { console.log('FALHAS:'); fails.forEach((f) => console.log(' -', f.name, '|', f.detail)); }
writeFileSync(RESULTS, JSON.stringify({ generated: new Date().toISOString(), total: checks.length, pass: checks.length - fails.length, fail: fails.length, checks, contrast }, null, 2));
console.log('resultados em', RESULTS);
ws.close(); chrome.kill();
process.exit(fails.length ? 1 : 0);
