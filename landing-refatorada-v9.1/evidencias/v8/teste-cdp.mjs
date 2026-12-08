// Driver CDP sem dependências — testes e screenshots da landing v8 (e "antes" da v7).
// Uso: node teste-cdp.mjs --url http://127.0.0.1:8124/ --out evidencias/v8/screenshots --tag v8 [--shots-only]
// Requer o Chromium do cache do Playwright:
//   ~/.cache/ms-playwright/chromium-1248/chrome-linux/chrome
import { spawn } from 'node:child_process';
import { writeFileSync, mkdirSync } from 'node:fs';

const CHROME = process.env.HOME + '/.cache/ms-playwright/chromium-1248/chrome-linux/chrome';
const args = Object.fromEntries(process.argv.slice(2).map((a, i, arr) =>
  a.startsWith('--') ? [a.slice(2), arr[i + 1] && !arr[i + 1].startsWith('--') ? arr[i + 1] : '1'] : []).filter(Boolean));
const BASE = args.url || 'http://127.0.0.1:8124/';
const OUT = args.out || 'evidencias/v8/screenshots';
const TAG = args.tag || 'v8';
const SHOTS_ONLY = !!args['shots-only'];
mkdirSync(OUT, { recursive: true });

const sleep = ms => new Promise(r => setTimeout(r, ms));
async function waitFor(fn, timeout = 15000, step = 250) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) { try { if (await fn()) return true; } catch {} await sleep(step); }
  return false;
}

// ---- lança o Chromium ----
const chrome = spawn(CHROME, ['--headless=new', '--remote-debugging-port=9223',
  '--no-first-run', '--disable-gpu', '--no-sandbox', '--hide-scrollbars',
  '--user-data-dir=/tmp/v8-cdp-profile', 'about:blank'], { stdio: 'ignore' });
const ok = await waitFor(async () => {
  try { const r = await fetch('http://127.0.0.1:9223/json/version'); return r.ok; } catch { return false; }
});
if (!ok) { console.error('Chromium não subiu na porta 9223'); chrome.kill(); process.exit(1); }

// ---- conecta no alvo ----
const targets = await (await fetch('http://127.0.0.1:9223/json/list')).json();
const page = targets.find(t => t.type === 'page');
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
let id = 0; const pending = new Map();
const consoleErrors = []; const exceptions = [];
ws.onmessage = ev => {
  const m = JSON.parse(ev.data);
  if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
  if (m.method === 'Runtime.exceptionThrown') exceptions.push(m.params.exceptionDetails?.text + ' ' + (m.params.exceptionDetails?.exception?.description || ''));
  if (m.method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(m.params.type))
    consoleErrors.push(m.params.type + ': ' + m.params.args.map(a => a.value ?? a.description ?? '').join(' '));
  if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error')
    consoleErrors.push('log: ' + m.params.entry.text + ' ' + (m.params.entry.url || ''));
};
function send(method, params = {}) {
  return new Promise(res => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
}
async function evalJs(expr) {
  const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
  if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.text + ' ' + (r.result.exceptionDetails.exception?.description || ''));
  return r.result?.result?.value;
}
async function shot(name) {
  const r = await send('Page.captureScreenshot', { format: 'png' });
  writeFileSync(`${OUT}/${TAG}-${name}.png`, Buffer.from(r.result.data, 'base64'));
  console.log('  shot:', `${TAG}-${name}.png`);
}
async function setSize(w, h) {
  await send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: w < 500 });
}
async function setTheme(theme) {
  await evalJs(`localStorage.setItem('birthhub_theme','${theme}')`);
  await send('Page.navigate', { url: BASE });
  await sleep(1200);
}

await send('Page.enable'); await send('Runtime.enable'); await send('Log.enable');
await send('Page.navigate', { url: BASE });
await sleep(1500);

// ============ SCREENSHOTS (antes/depois do hero) ============
await setSize(1440, 900);
await setTheme('light');
await evalJs(`window.scrollTo(0,0)`);
await sleep(600);
await shot('hero-1440-light');
await setTheme('dark');
await evalJs(`window.scrollTo(0,0)`);
await sleep(600);
await shot('hero-1440-dark');
await setSize(390, 844);
await setTheme('light');
await evalJs(`window.scrollTo(0,0)`);
await sleep(600);
await shot('hero-390-light');

if (SHOTS_ONLY) { ws.close(); chrome.kill(); console.log('shots-only: fim'); process.exit(0); }

// ============ SUÍTE DE VERIFICAÇÃO (v8) ============
const results = [];
function check(name, pass, detail = '') { results.push({ name, pass: !!pass, detail }); console.log(`  ${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? ' — ' + detail : ''}`); }
console.log('== checks ==');
await setSize(1440, 900);
await setTheme('light');

// 1. console limpo
check('sem erros de console', consoleErrors.length === 0, consoleErrors.join(' | ').slice(0, 300));
check('sem exceções JS', exceptions.length === 0, exceptions.join(' | ').slice(0, 300));

// 2. overflow
for (const w of [320, 360, 390, 768, 1024, 1440]) {
  await setSize(w, 900); await sleep(300);
  const ow = await evalJs(`document.documentElement.scrollWidth <= window.innerWidth`);
  check(`sem overflow horizontal @${w}px`, ow);
}
await setSize(1440, 900);

// 3. Ajuste 2 — nenhuma promessa restante no texto da página
const bodyText = await evalJs(`document.body.innerText`);
for (const termo of ['1 dia útil', 'resposta em até', 'Sessão guiada', 'sessão guiada', 'sessão de 30 minutos']) {
  check(`texto livre de "${termo}"`, !bodyText.includes(termo));
}
// 4. hero: CTA único
const heroCtas = await evalJs(`[...document.querySelectorAll('.hero-copy .acts a')].map(a=>a.textContent.trim()+'|'+a.getAttribute('href')).join(';')`);
check('hero tem só o CTA primário p/ o sandbox', heroCtas === 'Experimentar a demonstração|#sandbox', heroCtas);
check('sem link p/ #demo no hero', !(await evalJs(`!!document.querySelector('.hero-copy a[href="#demo"]')`)));
const closingCta = await evalJs(`[...document.querySelectorAll('.closing .acts a')].map(a=>a.textContent.trim()+'|'+a.getAttribute('href')).join(';')`);
check('closing aponta p/ o sandbox (ação demonstrativa)', closingCta.includes('Experimentar a demonstração|#sandbox'), closingCta);
check('nenhum link p/ #demo restante na página', !(await evalJs(`!!document.querySelector('a[href="#demo"]')`)));

// 5. Ajuste 1 — h1 claro sem painel
const h1 = await evalJs(`(()=>{const h=document.querySelector('h1');const cs=getComputedStyle(h);return {bg:cs.backgroundColor,bgi:cs.backgroundImage,border:cs.borderTopWidth,shadow:cs.boxShadow,pad:cs.padding}})()`);
check('h1 claro sem background', h1.bg === 'rgba(0, 0, 0, 0)' && h1.bgi === 'none', JSON.stringify(h1));
check('h1 claro sem borda/sombra', (h1.border === '0px' || h1.border === 'none') && h1.shadow === 'none', `border=${h1.border} shadow=${h1.shadow}`);
const wordColors = await evalJs(`[...document.querySelectorAll('h1 .row')].map(r=>{const w=r.querySelector('.w');const t=r.querySelector('.tag');return getComputedStyle(w).color+' / tag '+getComputedStyle(t).color}).join(' ; ')`);
console.log('  cores h1 claro:', wordColors);

// 6. mailto honesto
await evalJs(`document.querySelector('#demo').scrollIntoView(); document.querySelector('#demo-nome').value='Teste Nome'; document.querySelector('#demo-email').value='teste@empresa.com'; document.querySelector('#demo-empresa').value='Empresa Teste'; document.querySelector('#demo-form').dispatchEvent(new Event('submit',{cancelable:true}))`);
await sleep(500);
const mailto = await evalJs(`document.querySelector('#demo-form').dataset.mailto||''`);
const mailtoBody = mailto ? decodeURIComponent(mailto.split('body=')[1] || '') : '';
check('mailto gerado', !!mailto);
check('mailto sem "1 dia útil"', !mailtoBody.includes('1 dia útil'), mailtoBody.slice(-120));
check('mailto registra canal pendente', mailtoBody.includes('canal oficial de contato pendente'), mailtoBody.slice(-120));
check('status do form não finge sucesso', (await evalJs(`document.querySelector('#form-status').textContent`)).includes('Abrindo seu aplicativo de e-mail'));

// 7. contraste via getComputedStyle nos dois temas (h2/h3/subtítulos)
function lumRgb(rgb) {
  const [r, g, b] = rgb.map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function ratioRgb(fg, bg) {
  const l1 = lumRgb(fg), l2 = lumRgb(bg); const [hi, lo] = l1 > l2 ? [l1, l2] : [l2, l1];
  return (hi + 0.05) / (lo + 0.05);
}
const parseRgb = s => s.match(/[\d.]+/g).slice(0, 3).map(Number);
const selectors = [
  ['h1 .r1 .w', 'grande'], ['h1 .r1 .tag', 'normal'], ['h1 .r2 .w', 'grande'], ['h1 .r2 .tag', 'normal'],
  ['h1 .r3 .w', 'grande'], ['h1 .r3 .tag', 'normal'],
  ['.principle.p-cyan h2', 'grande'], ['.principle.p-iris h2', 'grande'], ['.principle.p-gold h2', 'grande'],
  ['.dor-h', 'grande'], ['.dor-sub', 'normal'], ['.agents-h', 'grande'], ['.agents-sub', 'normal'],
  ['.player-h', 'grande'], ['.player-sub', 'normal'], ['.gov-h', 'grande'], ['.gov-sub', 'normal'],
  ['.dojo-h', 'grande'], ['.dojo-sub', 'normal'], ['.roles-h', 'grande'],
  ['#panel-sdr .role-card h3', 'normal'], ['#panel-closer .role-card h3', 'normal'], ['#panel-gestao .role-card h3', 'normal'],
  ['.sim-h', 'grande'], ['.sim-sub', 'normal'], ['.summary-main strong', 'grande'],
  ['.group h3', 'normal'], ['.group-alt h3', 'normal'],
  ['.story-h', 'grande'], ['.story-sub', 'normal'], ['.faq-sec h2', 'grande'], ['.faq-sec .sub', 'normal'],
  ['.demo-sec h2', 'grande'], ['.demo-sec .sub', 'normal'], ['.closing h2', 'grande'], ['.closing p', 'normal'],
  ['.gov-card h3.c', 'normal'], ['.gov-card h3.p', 'normal'], ['.gov-card h3.g', 'normal'],
];
for (const theme of ['light', 'dark']) {
  await setTheme(theme); await sleep(400);
  console.log(`== contraste ${theme} (fundo efetivo medido por elemento) ==`);
  for (const [sel, tipo] of selectors) {
    const v = await evalJs(`(()=>{const el=document.querySelector('${sel}');if(!el)return null;let bg=null;let n=el;while(n){const c=getComputedStyle(n).backgroundColor;if(c&&c!=='rgba(0, 0, 0, 0)'&&c!=='transparent'){bg=c;break;}n=n.parentElement;}if(!bg)bg=getComputedStyle(document.body).backgroundColor;return {fg:getComputedStyle(el).color,bg}})()`);
    if (!v) { check(`contraste ${theme} ${sel}`, false, 'seletor não encontrado'); continue; }
    const r = ratioRgb(parseRgb(v.fg), parseRgb(v.bg));
    const min = tipo === 'grande' ? 3 : 4.5;
    check(`contraste ${theme} ${sel} (${tipo})`, r >= min, `${r.toFixed(2)}:1 (fg ${v.fg} sobre ${v.bg})`);
  }
}

// 8. funcionalidades que não podem quebrar
await setTheme('light');
check('tema padrão é light', (await evalJs(`document.documentElement.dataset.theme`)) === 'light');
await evalJs(`document.querySelector('.theme').click()`); await sleep(400);
check('toggle tema -> dark persiste', (await evalJs(`document.documentElement.dataset.theme+'/'+localStorage.getItem('birthhub_theme')`)) === 'dark/dark');
await evalJs(`document.querySelector('.theme').click()`); await sleep(400);
check('toggle tema -> light', (await evalJs(`document.documentElement.dataset.theme`)) === 'light');
check('sandbox troca p/ #1038', await evalJs(`(()=>{document.querySelector('[data-opp="1038"]').click();return document.querySelector('#opp-title').textContent.includes('1038')})()`));
check('sandbox aprovar registra timeline', await evalJs(`(()=>{document.querySelector('#approve-btn').click();return document.querySelector('.timeline').textContent.length>0})()`));
check('sandbox reset restaura #1042', await evalJs(`(()=>{document.querySelector('#reset-btn').click();return document.querySelector('#opp-title').textContent.includes('1042')})()`));
check('módulo P05 abre painel', await evalJs(`(()=>{document.querySelector('[data-mod="p05"]').click();return document.querySelector('#mod-panel').textContent.includes('Previsibilidade')})()`));
check('simulador padrão 156 h/mês · R$ 10.920', await evalJs(`document.querySelector('#sim-hours-month').textContent.includes('156') && document.querySelector('#sim-value-month').textContent.includes('10.920')`));
check('dojo feedback aparece', await evalJs(`(()=>{document.querySelector('[data-dojo="investigar"]').click();return document.querySelector('#dojo-feedback').textContent.length>40})()`));
check('vídeo sem autoplay, preload none, poster', await evalJs(`(()=>{const v=document.querySelector('video');return !v.autoplay&&!v.loop&&v.preload==='none'&&!!v.poster})()`));
await setSize(390, 844); await sleep(400);
check('menu abre @390px', await evalJs(`(()=>{document.querySelector('.menu-btn').click();return getComputedStyle(document.querySelector('.mobile-nav')).display!=='none'})()`));
await evalJs(`window.scrollTo(0,0)`);

// full-page após rolar (dispara .reveal)
await setSize(1440, 900);
const pageH = await evalJs(`document.body.scrollHeight`);
for (let y = 0; y <= pageH; y += 700) { await evalJs(`window.scrollTo(0,${y})`); await sleep(120); }
await evalJs(`window.scrollTo(0,0)`); await sleep(400);
await shot('full-1440-light');
await setTheme('dark');
for (let y = 0; y <= pageH; y += 700) { await evalJs(`window.scrollTo(0,${y})`); await sleep(120); }
await evalJs(`window.scrollTo(0,0)`); await sleep(400);
await shot('full-1440-dark');

const fails = results.filter(r => !r.pass);
console.log(`\nTOTAL: ${results.length - fails.length}/${results.length} PASS`);
if (fails.length) { console.log('FALHAS:'); fails.forEach(f => console.log(' -', f.name, f.detail)); }
ws.close(); chrome.kill();
process.exit(fails.length ? 1 : 0);
