import { chromium } from 'playwright';
import fs from 'fs';
import path from 'path';

const OUT = path.resolve('shots-sya');
fs.mkdirSync(OUT, { recursive: true });
const BASE = 'http://127.0.0.1:4174';
const chromePath = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';

const browser = await chromium.launch({ headless: true, executablePath: chromePath });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const p = await ctx.newPage();

const pages = [
  ['/design-lab/identidade-v2/index.html', '20-brandbook-indice.png'],
  ['/design-lab/identidade-v2/02-brandbook/index.html', '21-brandbook-oficial.png'],
  ['/design-lab/identidade-v2/09-decisoes-humanas/index.html', '22-decisoes-humanas.png'],
  ['/design-lab/components-v2/index.html', '23-components-v2.png'],
];
for (const [url, name] of pages) {
  try {
    await p.goto(BASE + url, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await p.waitForTimeout(2500);
    await p.screenshot({ path: path.join(OUT, name), fullPage: false });
    console.log('salvo:', name);
  } catch (e) { console.log('FALHOU', url, e.message.slice(0, 120)); }
}
await browser.close();
console.log('FIM');
