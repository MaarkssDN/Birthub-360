// Verificação v9.1 — driver CDP sem dependências.
// Uso: node teste-v91-cdp.mjs  (servidor http já deve estar no ar em 127.0.0.1:8125
// servindo ~/workspace/Birth-Hub-360-Landing-v9.1/)
// Cobre: cabeçalho 1440/1024/768/700/640/622/601 × claro/escuro + 390 × claro/escuro,
// contraste WCAG do nome no claro, nome acessível único, e Dojo com CLIQUE REAL
// DE MOUSE via Input.dispatchMouseEvent (nunca .click()).
import { spawn } from 'node:child_process';
import { writeFileSync, mkdirSync } from 'node:fs';

const CHROME = process.env.HOME + '/.cache/ms-playwright/chromium-1248/chrome-linux/chrome';
const BASE = 'http://127.0.0.1:8125/';
const OUT = 'evidencias/v9.1/execucao';
mkdirSync(OUT, { recursive: true });

const sleep = ms => new Promise(r => setTimeout(r, ms));
async function waitFor(fn, timeout = 15000, step = 250) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) { try { if (await fn()) return true; } catch {} await sleep(step); }
  return false;
}

const chrome = spawn(CHROME, ['--headless=new', '--remote-debugging-port=9226',
  '--no-first-run', '--disable-gpu', '--no-sandbox', '--hide-scrollbars',
  '--user-data-dir=/tmp/v91-cdp-profile', 'about:blank'], { stdio: 'ignore' });
const ok = await waitFor(async () => { try { const r = await fetch('http://127.0.0.1:9226/json/version'); return r.ok; } catch { return false; } });
if (!ok) { console.error('Chromium não subiu na porta 9226'); chrome.kill(); process.exit(1); }

const targets = await (await fetch('http://127.0.0.1:9226/json/list')).json();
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
};
function send(method, params = {}) {
  return new Promise(res => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
}
async function evalJs(expr) {
  const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
  if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.text + ' ' + (r.result.exceptionDetails.exception?.description || ''));
  return r.result?.result?.value;
}
async function shot(name, clip) {
  const params = { format: 'png' };
  if (clip) params.clip = { ...clip, scale: 1 };
  const r = await send('Page.captureScreenshot', params);
  writeFileSync(`${OUT}/${name}.png`, Buffer.from(r.result.data, 'base64'));
  console.log('  shot:', `${name}.png`);
}
const r2 = n => Math.round(n * 100) / 100;

await send('Page.enable');
await send('Runtime.enable');

// ---------- medidas do cabeçalho ----------
const MEASURE_FN = `(() => {
  const lum = c => { const [r,g,b] = c.match(/\\d+(\\.\\d+)?/g).map(Number).map(v => { v/=255; return v<=0.03928 ? v/12.92 : Math.pow((v+0.055)/1.055,2.4); }); return 0.2126*r+0.7152*g+0.0722*b; };
  const ratio = (a,b) => { const l1=lum(a), l2=lum(b); return Math.round(((Math.max(l1,l2)+0.05)/(Math.min(l1,l2)+0.05))*100)/100; };
  const h = document.querySelector('header');
  const brand = document.querySelector('.brand');
  const sym = document.querySelector('.brand-symbol');
  const logo = document.querySelector('.brand-logo');
  const name = document.querySelector('.brand-name');
  const nav = document.querySelector('header nav');
  const R = el => { const r = el.getBoundingClientRect(); return {x:Math.round(r.x*100)/100, y:Math.round(r.y*100)/100, w:Math.round(r.width*100)/100, h:Math.round(r.height*100)/100, right:Math.round(r.right*100)/100, bottom:Math.round(r.bottom*100)/100}; };
  const cs = el => getComputedStyle(el);
  const rootCs = getComputedStyle(document.documentElement);
  const bg = rootCs.getPropertyValue('--bg').trim();
  const nameColor = cs(name).color, bColor = cs(name.querySelector('b')).color;
  const bgRgb = cs(document.body).backgroundColor;
  return {
    theme: document.documentElement.dataset.theme,
    vw: innerWidth, scrollW: document.documentElement.scrollWidth, hOverflow: document.documentElement.scrollWidth > innerWidth,
    header: R(h), headerH: Math.round(h.getBoundingClientRect().height),
    brand: R(brand),
    symbol: { ...R(sym), display: cs(sym).display, naturalW: sym.naturalWidth },
    logo: { ...R(logo), display: cs(logo).display, naturalW: logo.naturalWidth },
    name: { ...R(name), display: cs(name).display, fontSize: cs(name).fontSize, color: nameColor,
            contrastVsBg: ratio(nameColor, bgRgb), bColor, bContrastVsBg: ratio(bColor, bgRgb),
            singleLine: name.getBoundingClientRect().height <= parseFloat(cs(name).fontSize) * 1.3 || cs(name).display === 'none' },
    nav: R(nav),
    brandNavGap: Math.round((nav.getBoundingClientRect().left - brand.getBoundingClientRect().right)*100)/100,
    brandFitsHeaderVertically: brand.getBoundingClientRect().top >= h.getBoundingClientRect().top - 0.5 && brand.getBoundingClientRect().bottom <= h.getBoundingClientRect().bottom + 0.5,
    brandAriaLabel: brand.getAttribute('aria-label'),
    brandTitleAttr: brand.getAttribute('title'),
    brandChildrenWithTitleOrAria: [...brand.querySelectorAll('[title],[aria-label]')].map(e => e.className + ':' + (e.getAttribute('title') || e.getAttribute('aria-label'))),
    brandAriaLabelCount: document.querySelectorAll('.brand[aria-label]').length,
    cssVars: { bg, text: rootCs.getPropertyValue('--text').trim() }
  };
})()`;

const results = { header: [], dojo: null, consoleErrors, exceptions };
const widths = [1440, 1024, 768, 700, 640, 622, 601];
for (const theme of ['light', 'dark']) {
  for (const w of widths) {
    await send('Emulation.setDeviceMetricsOverride', { width: w, height: 900, deviceScaleFactor: 1, mobile: false });
    await send('Page.navigate', { url: BASE });
    await sleep(900);
    await evalJs(`localStorage.setItem('birthhub_theme','${theme}')`);
    await send('Page.navigate', { url: BASE });
    await sleep(900);
    const m = await evalJs(MEASURE_FN);
    m.scenario = `${w}-${theme}`;
    results.header.push(m);
    console.log(`${m.scenario}: brand=${JSON.stringify(m.brand)} sym=${m.symbol.display} ${m.symbol.w}x${m.symbol.h} logo=${m.logo.display} ${m.logo.w}x${m.logo.h} name=${m.name.display} ${m.name.w}px ${m.name.fontSize} gap=${m.brandNavGap} overflow=${m.hOverflow}`);
    if (w === 1440 || w === 700 || w === 640) {
      await shot(`header-${w}-${theme}`, { x: 0, y: 0, width: w, height: m.headerH, scale: 1 });
    }
  }
  // mobile 390
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await send('Page.navigate', { url: BASE });
  await sleep(900);
  await evalJs(`localStorage.setItem('birthhub_theme','${theme}')`);
  await send('Page.navigate', { url: BASE });
  await sleep(900);
  const m = await evalJs(MEASURE_FN);
  m.scenario = `390-${theme}`;
  results.header.push(m);
  console.log(`${m.scenario}: brand=${JSON.stringify(m.brand)} sym=${m.symbol.display} ${m.symbol.w}x${m.symbol.h} logo=${m.logo.display} name=${m.name.display} ${m.name.w}px gap=${m.brandNavGap} overflow=${m.hOverflow}`);
  await shot(`header-390-${theme}`, { x: 0, y: 0, width: 390, height: m.headerH, scale: 1 });
}

// ---------- Dojo: clique REAL de mouse via CDP ----------
await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
await send('Page.navigate', { url: BASE });
await sleep(900);
await evalJs(`localStorage.setItem('birthhub_theme','light')`);
await send('Page.navigate', { url: BASE });
await sleep(1200);

const DOJO_STATE = `(() => {
  const btns = [...document.querySelectorAll('.dojo-opt')].map(b => ({ key: b.dataset.dojo, pressed: b.getAttribute('aria-pressed') }));
  const fb = document.querySelector('#dojo-feedback');
  const dims = [...fb.querySelectorAll('.dojo-dim')].map(d => d.querySelector('.lbl').textContent.trim());
  return { pressed: btns, feedback: fb.textContent.trim().replace(/\\s+/g,' ').slice(0, 300), dims,
    beforePointerEvents: getComputedStyle(document.querySelector('.dojo-visual'), '::before').pointerEvents };
})()`;

await evalJs(`document.querySelector('#dojo-widget').scrollIntoView({block:'center', behavior:'instant'})`);
await sleep(1000); // rolagem instantânea + tempo para animações .reveal assentarem
const before = await evalJs(DOJO_STATE);
console.log('DOJO antes:', JSON.stringify(before));

async function realClick(selector) {
  const pt = await evalJs(`(() => { const el = document.querySelector('${selector}'); const r = el.getBoundingClientRect();
    const cx = r.left + r.width/2, cy = r.top + r.height/2;
    const hit = document.elementFromPoint(cx, cy);
    return { x: Math.round(cx), y: Math.round(cy), hitIsButton: hit === el, hit: hit ? (hit.className + '#' + (hit.id||'') + ' <' + hit.tagName + '>') : 'null' }; })()`);
  console.log('  clique em', selector, '->', JSON.stringify(pt));
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: pt.x, y: pt.y, button: 'left', clickCount: 1 });
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: pt.x, y: pt.y, button: 'left', clickCount: 1 });
  await sleep(400);
  return pt;
}

const click1 = await realClick('.dojo-opt[data-dojo="investigar"]');
let after1 = await evalJs(DOJO_STATE);
console.log('DOJO após investigar:', JSON.stringify(after1));
if (after1.pressed.find(p => p.key === 'investigar').pressed !== 'true') {
  console.log('  investigar não registrou — repetindo o clique real uma vez para descartar rolagem residual');
  await sleep(800);
  await realClick('.dojo-opt[data-dojo="investigar"]');
  after1 = await evalJs(DOJO_STATE);
  console.log('DOJO após investigar (2ª tentativa):', JSON.stringify(after1));
}
const click2 = await realClick('.dojo-opt[data-dojo="desconto"]');
const after2 = await evalJs(DOJO_STATE);
console.log('DOJO após desconto:', JSON.stringify(after2));
// terceira opção, para fechar o ciclo
const click3 = await realClick('.dojo-opt[data-dojo="valor"]');
const after3 = await evalJs(DOJO_STATE);
console.log('DOJO após valor:', JSON.stringify(after3));
await shot('dojo-after-valor', null);

results.dojo = { before, click1, after1, click2, after2, click3, after3 };
results.consoleErrors = consoleErrors;
results.exceptions = exceptions;
writeFileSync(`${OUT}/resultados-v91.json`, JSON.stringify(results, null, 2));
console.log('OK — resultados em', `${OUT}/resultados-v91.json`);
chrome.kill();
process.exit(0);
