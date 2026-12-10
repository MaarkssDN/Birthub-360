import { chromium } from 'playwright';
import fs from 'fs';
import path from 'path';

const OUT = path.resolve('shots-sya');
fs.mkdirSync(OUT, { recursive: true });
const BASE = 'http://localhost:4173';
const chromePath = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';

const FLAGS = [
  'design.newTokens', 'design.newComponents', 'design.newNavigation',
  'design.newUIStates', 'design.newLanding', 'design.newOnboarding',
  'design.newDashboards', 'design.newMotion', 'design.newBrandAssets',
  'design.v2Enabled',
];

async function shot(page, name, fullPage = true) {
  await page.screenshot({ path: path.join(OUT, name), fullPage });
  console.log('salvo:', name);
}

const browser = await chromium.launch({ headless: true, executablePath: chromePath });

// Contexto PROD-simulado: build de produção + flags via localStorage (mecanismo real de prod)
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
await ctx.addInitScript((flags) => {
  localStorage.setItem('birthhub360_theme', 'dark');
  localStorage.setItem('theme', 'dark');
  document.documentElement.classList.add('dark');
  for (const f of flags) localStorage.setItem(f, 'true');
}, FLAGS);
const p = await ctx.newPage();
const errors = [];
p.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
p.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text().slice(0, 200)); });

const nav = async (url, name, wait = 3000) => {
  await p.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await p.waitForTimeout(wait);
  await shot(p, name);
};

await nav(BASE + '/', '10-prodflags-landing-desktop-dark.png');
await nav(BASE + '/welcome', '11-prodflags-welcome-desktop-dark.png');
await nav(BASE + '/login', '12-prodflags-login-desktop.png');
// Estáticos do design-lab (brandbook oficial — evidência de referência)
await nav(BASE + '/design-lab/components-v2/index.html', '13-designlab-components-v2.png');
await nav(BASE + '/design-lab/identidade-v2/index.html', '14-designlab-identidade-v2.png');

// Mobile
const ctxM = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
await ctxM.addInitScript((flags) => {
  localStorage.setItem('birthhub360_theme', 'dark');
  localStorage.setItem('theme', 'dark');
  document.documentElement.classList.add('dark');
  for (const f of flags) localStorage.setItem(f, 'true');
}, FLAGS);
const pM = await ctxM.newPage();
await pM.goto(BASE + '/', { waitUntil: 'domcontentloaded', timeout: 60000 });
await pM.waitForTimeout(3000);
await shot(pM, '15-prodflags-landing-mobile-dark.png');

console.log('ERROS:', errors.length ? errors.slice(0, 15) : 'nenhum');
await browser.close();
console.log('FIM');
