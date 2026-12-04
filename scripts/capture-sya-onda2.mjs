import { chromium } from 'playwright';
import fs from 'fs';
import path from 'path';

const OUT = path.resolve('shots-sya');
fs.mkdirSync(OUT, { recursive: true });
const BASE = 'http://localhost:4173';
const chromePath = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';

async function shot(page, name, fullPage = true) {
  const p = path.join(OUT, name);
  await page.screenshot({ path: p, fullPage });
  console.log('salvo:', name);
}

const browser = await chromium.launch({ headless: true, executablePath: chromePath });

// --- Público: desktop dark ---
const ctxD = await browser.newContext({ viewport: { width: 1440, height: 900 } });
await ctxD.addInitScript(() => {
  localStorage.setItem('birthhub360_theme', 'dark');
  localStorage.setItem('theme', 'dark');
  document.documentElement.classList.add('dark');
});
const pD = await ctxD.newPage();
const errors = [];
pD.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
pD.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });

await pD.goto(BASE + '/', { waitUntil: 'domcontentloaded', timeout: 120000 });
await pD.waitForTimeout(2500);
await shot(pD, '01-landing-root-desktop-dark.png');

await pD.goto(BASE + '/welcome', { waitUntil: 'domcontentloaded', timeout: 120000 });
await pD.waitForTimeout(2000);
await shot(pD, '02-welcome-desktop-dark.png');

await pD.goto(BASE + '/login', { waitUntil: 'domcontentloaded', timeout: 120000 });
await pD.waitForTimeout(2000);
await shot(pD, '03-login-desktop.png');

// --- Público: mobile dark ---
const ctxM = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
await ctxM.addInitScript(() => {
  localStorage.setItem('birthhub360_theme', 'dark');
  localStorage.setItem('theme', 'dark');
  document.documentElement.classList.add('dark');
});
const pM = await ctxM.newPage();
await pM.goto(BASE + '/', { waitUntil: 'domcontentloaded', timeout: 120000 });
await pM.waitForTimeout(2500);
await shot(pM, '04-landing-root-mobile-dark.png');

// --- Flags OFF (simula prod): forçar localStorage não resolve pois DEV=ON; capturar estado atual apenas ---
// --- Landing com flags explicitamente ligadas (dev já ON) — mesmo resultado ---

console.log('ERROS DE CONSOLE/PAGINA:', errors.length ? errors.slice(0, 20) : 'nenhum');
await browser.close();
console.log('FIM');
