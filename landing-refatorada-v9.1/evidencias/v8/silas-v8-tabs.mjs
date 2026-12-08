// Verificação final SILAS v8 — abas de Papéis (painéis hidden) + screenshot de evidência.
// Script próprio do auditor. Servidor externo em 8134 (já em execução).
import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const ROOT = '/home/hatch/workspace/Birth-Hub-360-Landing-v8';
const OUT = resolve(ROOT, 'evidencias/v8/screenshots');
const CHROME = '/home/hatch/.cache/ms-playwright/chromium-1248/chrome-linux/chrome';
const PORT = 8134, CDP_PORT = 9227;
const PROFILE = `/tmp/silas-v8-tabs-${Date.now()}`;
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
let ws, msgId = 0; const pending = new Map();
function cdpConnect(url) {
  return new Promise((res, rej) => { ws = new WebSocket(url); ws.onopen = () => res(); ws.onerror = () => rej(new Error('WS')); ws.onmessage = (ev) => { const m = JSON.parse(ev.data); if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.rej(new Error(JSON.stringify(m.error))) : p.res(m.result); } }; });
}
function cdpSend(method, params = {}) { return new Promise((res, rej) => { const id = ++msgId; pending.set(id, { res, rej }); ws.send(JSON.stringify({ id, method, params })); }); }
async function evalJs(expression) { const r = await cdpSend('Runtime.evaluate', { expression, returnByValue: true }); if (r.exceptionDetails) throw new Error('JS: ' + JSON.stringify(r.exceptionDetails).slice(0, 300)); return r.result.value; }
async function main() {
  const chrome = spawn(CHROME, ['--headless=new', '--no-sandbox', '--disable-gpu', '--hide-scrollbars', `--remote-debugging-port=${CDP_PORT}`, `--user-data-dir=${PROFILE}`, '--window-size=1440,900', 'about:blank'], { stdio: 'ignore' });
  try {
    await sleep(2500);
    const list = await (await fetch(`http://127.0.0.1:${CDP_PORT}/json/list`)).json();
    await cdpConnect(list.find(t => t.type === 'page').webSocketDebuggerUrl);
    await cdpSend('Page.enable'); await cdpSend('Runtime.enable');
    await cdpSend('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    await cdpSend('Page.navigate', { url: `http://127.0.0.1:${PORT}/` });
    await sleep(3000);
    const tab = async (id, panel, h3text, colorPart) => {
      await evalJs(`document.querySelector('#${id}').click()`);
      await sleep(500);
      const st = await evalJs(`(()=>{const p=document.querySelector('#${panel}');const h=p.querySelector('h3');const r=h.getBoundingClientRect();return {hidden:p.hasAttribute('hidden'),visible:r.width>0,sel:document.querySelector('#${id}').getAttribute('aria-selected'),h3:h.textContent.trim(),color:getComputedStyle(h).color,rect:{x:Math.round(r.x),y:Math.round(r.y),w:Math.round(r.width)}}})()`);
      const ok = !st.hidden && st.visible && st.sel === 'true' && st.h3 === h3text && st.color.includes(colorPart);
      console.log(`${ok ? 'PASS' : 'FAIL'}  aba ${id} -> ${panel}: ${JSON.stringify(st)}`);
      return ok;
    };
    let all = true;
    all = await tab('tab-closer', 'panel-closer', 'Feche com contexto total', '70, 56, 184') && all; // íris claro #4638B8
    const r1 = await cdpSend('Page.captureScreenshot', { format: 'png' });
    writeFileSync(resolve(OUT, 'silas-v8-roles-closer-1440-light.png'), Buffer.from(r1.data, 'base64'));
    all = await tab('tab-gestao', 'panel-gestao', 'Comande a receita', '110, 75, 0') && all; // dourado claro #6E4B00
    all = await tab('tab-sdr', 'panel-sdr', 'Encha o topo com precisão', '2, 100, 143') && all; // ciano claro #02648F
    console.log(all ? 'TABS: 3/3 PASS' : 'TABS: FALHA');
    process.exit(all ? 0 : 1);
  } finally { try { chrome.kill('SIGKILL'); } catch {} }
}
main().catch(e => { console.error('TABS CRASH:', e); process.exit(2); });
