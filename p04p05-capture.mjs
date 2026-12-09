// Captura + medição de cor computada — Expansão P04+P05, fase DEPOIS (Squad 30).
// Uso: node p04p05-capture.mjs <antes|depois> [lote]  (cwd = worktree mod-p04-p05)
// Senha do signup sintético: E2E_TEST_PASSWORD (opcional) ou gerada por
// execução — nunca há literal de senha neste arquivo (R-Q6-9).
// Lote: all | desktop-claro | desktop-escuro | mobile-claro | mobile-escuro | interacao
// (lotes separados para sobreviver ao OOM da VM — cada lote lança seu próprio
//  navegador e grava seu próprio JSON parcial; retomada por PNG existente)
// Servidor "depois" já no ar em http://localhost:3202 (NODE_ENV=test, dist/
// buildado nesta frente). Signup sintético via API (@birthhub360.com.br),
// seed best-effort de 8 empresas + 8 leads (1 empresa por lead).
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { chromium } from 'playwright';

const PHASE = process.argv[2] || 'depois';
const BATCH = process.argv[3] || 'all';
const BASE = 'http://localhost:3202';
const OUT = `/home/hatch/workspace/Birthub-360-redesign/evidencias/expansao/p04-p05/${PHASE}`;
mkdirSync(OUT, { recursive: true });

const ROUTES = [
  { mod: 'p04', label: 'analytics', path: '/app/analytics' },
  { mod: 'p04', label: 'winloss', path: '/app/winloss' },
  { mod: 'p04', label: 'reports', path: '/app/reports' },
  { mod: 'p04', label: 'gamification', path: '/app/gamification' },
  { mod: 'p04', label: 'war-room', path: '/app/war-room' },
  { mod: 'p05', label: 'forecast', path: '/app/forecast' },
  { mod: 'p05', label: 'metas', path: '/app/metas' },
  { mod: 'p05', label: 'pipeline-ponderado', path: '/app/pipeline_ponderado' },
];

let EMAIL;
let NAME; // único por sessão: o signup deriva o slug da org do nome (P2002 se repetir)
// Senha sintética de teste — NUNCA hardcoded: lida de E2E_TEST_PASSWORD ou
// gerada por execução (randomBytes). R-Q6-9: literal removido do arquivo.
// Conta descartável (@birthhub360.com.br, localhost:3202, NODE_ENV=test);
// a mesma senha vale para signup e signin dentro desta execução.
const PASSWORD = process.env.E2E_TEST_PASSWORD
  || `E2e-${randomBytes(12).toString('base64url')}-!1Aa`;

// --- cor: parse rgb()/oklch()/oklab()/hsl()/color(srgb) -> [r,g,b,a] 0..255 ---
function parseColor(s) {
  if (!s) return null;
  s = String(s).trim();
  if (s === 'transparent') return [0, 0, 0, 0];
  let m = s.match(/^rgba?\(([^)]+)\)$/);
  if (m) {
    const p = m[1].split(/[\s,\/]+/).filter(Boolean).map((v) => v.endsWith('%') ? parseFloat(v) * 2.55 : parseFloat(v));
    return [p[0], p[1], p[2], p.length > 3 ? p[3] : 1];
  }
  m = s.match(/^color\(srgb\s+([^)]+)\)$/);
  if (m) {
    const p = m[1].split(/[\s/]+/).filter(Boolean).map(parseFloat);
    return [p[0] * 255, p[1] * 255, p[2] * 255, p.length > 3 ? p[3] : 1];
  }
  m = s.match(/^oklch\(\s*([0-9.]+%?)\s+([0-9.]+)\s+([0-9.]+)(?:\s*\/\s*([0-9.]+%?))?\s*\)$/);
  if (m) return [...oklchToRgb(parseFloat(m[1]) / (m[1].includes('%') ? 100 : 1), parseFloat(m[2]), parseFloat(m[3])), m[4] ? parseFloat(m[4]) / (m[4].includes('%') ? 100 : 1) : 1];
  m = s.match(/^oklab\(\s*([0-9.]+%?)\s+([0-9.]+)\s+([0-9.]+)(?:\s*\/\s*([0-9.]+%?))?\s*\)$/);
  if (m) return [...oklabToRgb(parseFloat(m[1]) / (m[1].includes('%') ? 100 : 1), parseFloat(m[2]), parseFloat(m[3])), m[4] ? parseFloat(m[4]) / (m[4].includes('%') ? 100 : 1) : 1];
  m = s.match(/^hsla?\(\s*([0-9.]+)\s*,?\s*([0-9.]+)%\s*,?\s*([0-9.]+)%\s*(?:,\s*([0-9.]+))?\s*\)$/);
  if (m) {
    const [r, g, b] = hslToRgb(parseFloat(m[1]) / 360, parseFloat(m[2]) / 100, parseFloat(m[3]) / 100);
    return [r, g, b, m[4] ? parseFloat(m[4]) : 1];
  }
  const hex = s.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
  if (hex) {
    const h = hex[1].length === 3 ? hex[1].split('').map((c) => c + c).join('') : hex[1];
    return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16), 1];
  }
  return null;
}
function hslToRgb(h, s, l) {
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q;
  const f = (t) => { if (t < 0) t += 1; if (t > 1) t -= 1; if (t < 1 / 6) return p + (q - p) * 6 * t; if (t < 1 / 2) return q; if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6; return p; };
  return [f(h + 1 / 3) * 255, f(h) * 255, f(h - 1 / 3) * 255];
}
function oklabToRgb(L, a, b) {
  const l = L + 0.3963377774 * a + 0.2158037573 * b;
  const m = L - 0.1055613458 * a - 0.0638541728 * b;
  const s = L - 0.0894841775 * a - 1.2914855480 * b;
  const l3 = l ** 3, m3 = m ** 3, s3 = s ** 3;
  const r = +4.0767416621 * l3 - 3.3077115913 * m3 + 0.2309699292 * s3;
  const g = -1.2684380046 * l3 + 2.6097574011 * m3 - 0.3413193965 * s3;
  const bl = -0.0041960863 * l3 - 0.7034186147 * m3 + 1.7076147010 * s3;
  const f = (c) => c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(Math.max(c, 0), 1 / 2.4) - 0.055;
  return [f(r) * 255, f(g) * 255, f(bl) * 255];
}
function oklchToRgb(L, C, Hdeg) {
  const h = (Hdeg * Math.PI) / 180;
  return oklabToRgb(L, C * Math.cos(h), C * Math.sin(h));
}
function luminance([r, g, b]) {
  const f = (c) => { c /= 255; return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); };
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}
function contrast(fg, bg) {
  const l1 = luminance(fg), l2 = luminance(bg);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}
function composite(fg, bg) {
  const a = fg[3] ?? 1;
  return [fg[0] * a + bg[0] * (1 - a), fg[1] * a + bg[1] * (1 - a), fg[2] * a + bg[2] * (1 - a)];
}
function isNearBlackOrWhite([r, g, b]) {
  const nearBlack = r <= 23 && g <= 23 && b <= 23;
  const nearWhite = r >= 242 && g >= 242 && b >= 242;
  return nearBlack || nearWhite;
}
function hexOf([r, g, b]) {
  if ([r, g, b].some((v) => Number.isNaN(v))) return null;
  return '#' + [r, g, b].map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('').toUpperCase();
}

const MEASURE_FN = () => {
  const heads = [...document.querySelectorAll('h1,h2,h3,h4,h5,h6')].map((el) => {
    const cs = getComputedStyle(el);
    let node = el;
    const stack = [];
    while (node && node !== document.documentElement) {
      const b = getComputedStyle(node).backgroundColor;
      if (b && b !== 'rgba(0, 0, 0, 0)' && b !== 'transparent') stack.push(b);
      node = node.parentElement;
    }
    return {
      tag: el.tagName.toLowerCase(),
      text: (el.textContent || '').trim().slice(0, 80),
      colorRaw: cs.color,
      bgRaw: stack[0] || 'transparent',
      bgStack: stack,
    };
  });
  return { title: document.title, h1: heads.filter((h) => h.tag === 'h1').map((h) => h.text), headings: heads, pageErrors: window.__pageErrors || [] };
};

async function measure(page) {
  await page.evaluate(() => { window.__pageErrors = window.__pageErrors || []; });
  const raw = await page.evaluate(MEASURE_FN);
  const rows = raw.headings.map((h) => {
    const fg = parseColor(h.colorRaw);
    let bg = [255, 255, 255];
    for (let i = h.bgStack.length - 1; i >= 0; i--) {
      const c = parseColor(h.bgStack[i]);
      if (c) bg = composite(c, [...bg, 1]);
    }
    if (!fg) return { ...h, color: null, bg: hexOf(bg), ratio: null, problem: 'cor-nao-parseavel' };
    const fgEff = composite(fg, [...bg, 1]);
    let ratio = +contrast(fgEff, bg).toFixed(2);
    if (Number.isNaN(ratio)) ratio = null;
    const problem = ratio === null ? 'cor-nao-parseavel' : isNearBlackOrWhite(fgEff) ? 'quase-preto/branco' : ratio < 4.5 ? 'contraste<4.5' : null;
    return { ...h, color: hexOf(fgEff), colorRawFull: h.colorRaw, bg: hexOf(bg), ratio, problem };
  });
  return { title: raw.title, h1: raw.h1, headings: rows, problems: rows.filter((r) => r.problem) };
}

async function setTheme(page, theme) {
  await page.evaluate((t) => {
    window.localStorage.setItem('birthhub360_theme', t);
    document.documentElement.dataset.theme = t;
    document.documentElement.classList.toggle('dark', t === 'dark');
    document.documentElement.classList.toggle('light', t === 'light');
  }, theme);
  await page.waitForTimeout(600);
}

// Página NOVA por rota: reutilizar a mesma page nas 8 rotas faz o heap do
// renderer crescer até o crash (OOM da VM) — com página fresca por rota o
// navegador sobrevive ao lote inteiro.
async function visitAll(ctx, viewport, theme, suffix) {
  const results = [];
  const done = new Set();
  for (const r of ROUTES) {
    if (existsSync(`${OUT}/${r.label}-${suffix}.png`)) {
      console.log(`[${suffix}] ${r.path}: já capturado (retomada)`);
      results.push({ ...r, viewport, theme, retomada: true });
      done.add(r.path);
    }
  }
  for (const r of ROUTES) {
    if (done.has(r.path)) continue;
    const errors = [];
    const page = await ctx.newPage();
    page.on('pageerror', (e) => { const s = String(e); if (!s.includes('WebSocket closed without opened')) errors.push(s.slice(0, 200)); });
    try {
      await page.goto(`${BASE}${r.path}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
      await page.getByTestId('page-fallback').waitFor({ state: 'detached', timeout: 60000 }).catch(() => {});
      await page.locator('h1').first().waitFor({ state: 'attached', timeout: 120000 }).catch(() => {});
      await setTheme(page, theme);
      await page.waitForTimeout(5000);
      const m = await measure(page);
      if (m.headings.length === 0) throw new Error('sem titulos medidos (render incompleto)');
      await page.screenshot({ path: `${OUT}/${r.label}-${suffix}.png`, fullPage: false });
      results.push({ ...r, viewport, theme, ...m, pageErrors: errors });
      console.log(`[${suffix}] ${r.path}: h1=${JSON.stringify(m.h1)} titulos=${m.headings.length} problemas=${m.problems.length} erros=${errors.length}`);
    } catch (e) {
      results.push({ ...r, viewport, theme, error: String(e).slice(0, 300), pageErrors: errors });
      console.log(`[${suffix}] ${r.path}: ERRO ${String(e).slice(0, 120)}`);
    }
    await page.close().catch(() => {});
    writeFileSync(`${OUT}/${PHASE}-medicoes${BATCH === 'all' ? '' : '-' + BATCH}.parcial.json`, JSON.stringify({ phase: PHASE, batch: BATCH, visitas: results.length, rotas: results }, null, 2));
  }
  return results;
}

let browser;
let ctx;
let page;
let savedCookies = [];

// Signup/signin via API (ctx.request compartilha os cookies do contexto).
// Seed best-effort: 8 empresas + 8 leads (1 empresa por lead — uma empresa
// só pode ter um lead); falha de seed NÃO aborta a captura (os títulos das
// vistas P04/P05 existem sem dados; o seed só enriquece o conteúdo).
async function apiSignUp() {
  const api = ctx.request;
  const su = await api.post(`${BASE}/api/auth/sign-up/email`, { data: { name: NAME, email: EMAIL, password: PASSWORD }, headers: { Origin: BASE } });
  if (!su.ok()) throw new Error(`api signup HTTP ${su.status()}`);
  const si = await api.post(`${BASE}/api/auth/sign-in/email`, { data: { email: EMAIL, password: PASSWORD }, headers: { Origin: BASE } });
  if (!si.ok()) throw new Error(`api signin HTTP ${si.status()}`);
  const complete = await api.post(`${BASE}/api/organization-modules/onboarding/complete`, { headers: { Origin: BASE } });
  if (!complete.ok()) console.log('onboarding/complete HTTP', complete.status());
  let companies = 0, leads = 0;
  try {
    for (let i = 0; i < 8; i++) {
      const tag = randomBytes(3).toString('hex');
      const c = await api.post(`${BASE}/api/companies`, { data: { legalName: `Sintetica P04 ${tag} LTDA`, tradeName: `Sintetica P04 ${tag}` }, headers: { Origin: BASE } });
      if (!c.ok()) { console.log(`seed company ${i} HTTP ${c.status()}`); break; }
      const company = (await c.json()).data;
      const l = await api.post(`${BASE}/api/leads`, { data: { status: 'Lead Recebido', companyId: company.id, source: 'e2e-p04p05' }, headers: { Origin: BASE } });
      if (!l.ok()) { console.log(`seed lead ${i} HTTP ${l.status()}`); break; }
      companies++; leads++;
    }
  } catch (e) { console.log('seed falhou (best-effort):', String(e).slice(0, 120)); }
  console.log(`seed ok {"companies":${companies},"leads":${leads}}`);
  await page.goto(`${BASE}/app`, { waitUntil: 'commit', timeout: 300000 });
  await page.waitForTimeout(3000);
  console.log('signup OK (API, email sintético, omitido do relatório)');
}

async function startSession() {
  await browser?.close().catch(() => {});
  EMAIL = `e2e-p04p05-${Date.now()}-${randomBytes(4).toString('hex')}@birthhub360.com.br`;
  NAME = `Sintetico P04 P05 ${randomBytes(3).toString('hex')}`;
  browser = await chromium.launch({ args: ['--no-sandbox', '--renderer-process-limit=2', '--disable-dev-shm-usage', '--js-flags=--max-old-space-size=512'], timeout: 180000 });
  ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, extraHTTPHeaders: { Origin: BASE } });
  await ctx.addInitScript(() => window.localStorage.setItem('@prospector:has_seen_tour', 'true'));
  page = await ctx.newPage();
  page.on('pageerror', (e) => { const s = String(e); if (!s.includes('WebSocket closed without opened')) console.log('PAGEERROR', s.slice(0, 200)); });
  await apiSignUp();
  savedCookies = await ctx.cookies();
}

async function withRetry(label, fn) {
  for (let attempt = 1; attempt <= 3; attempt++) {
    const base = all.length;
    try {
      if (attempt > 1) await startSession();
      return await fn();
    } catch (e) {
      all.length = base;
      console.log(`[${label}] tentativa ${attempt} falhou: ${String(e).slice(0, 140)}`);
      if (attempt === 3) throw e;
    }
  }
}

for (let i = 1; i <= 3; i++) {
  try { await startSession(); break; }
  catch (e) { console.log(`startSession inicial tentativa ${i} falhou: ${String(e).slice(0, 120)}`); if (i === 3) throw e; }
}

const all = [];
if (BATCH === 'all' || BATCH === 'desktop-claro') {
  await withRetry('desktop-claro', async () => {
    await setTheme(page, 'light');
    all.push(...await visitAll(ctx, 'desktop', 'light', 'desktop-claro'));
  });
}
if (BATCH === 'all' || BATCH === 'desktop-escuro') {
  await withRetry('desktop-escuro', async () => {
    await setTheme(page, 'dark');
    all.push(...await visitAll(ctx, 'desktop', 'dark', 'desktop-escuro'));
  });
}

if (BATCH === 'all' || BATCH === 'mobile-claro' || BATCH === 'mobile-escuro') {
  await withRetry('mobile', async () => {
    const mctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, extraHTTPHeaders: { Origin: BASE } });
    await mctx.addInitScript(() => window.localStorage.setItem('@prospector:has_seen_tour', 'true'));
    for (const c of savedCookies) await mctx.addCookies([c]);
    await ctx.close().catch(() => {});
    try {
      if (BATCH === 'all' || BATCH === 'mobile-claro') {
        all.push(...await visitAll(mctx, 'mobile', 'light', 'mobile-claro'));
      }
      if (BATCH === 'all' || BATCH === 'mobile-escuro') {
        all.push(...await visitAll(mctx, 'mobile', 'dark', 'mobile-escuro'));
      }
    } finally {
      await mctx.close().catch(() => {});
    }
  });
}

// --- interação: cliques rápidos Analytics + entrada no War Room + reduced-motion ---
const ix = {};
if (BATCH === 'all' || BATCH === 'interacao') try {
  const ixctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, extraHTTPHeaders: { Origin: BASE } });
  await ixctx.addInitScript(() => window.localStorage.setItem('@prospector:has_seen_tour', 'true'));
  for (const c of savedCookies) await ixctx.addCookies([c]);
  const ipage = await ixctx.newPage();
  // Cliques rápidos entre as rotas P04/P05 (navegação SPA, 120 ms entre cliques).
  const hrefs = ['/app/analytics', '/app/winloss', '/app/reports', '/app/gamification', '/app/war-room'];
  await ipage.goto(`${BASE}/app/analytics`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await ipage.locator('h1').first().waitFor({ state: 'attached', timeout: 120000 }).catch(() => {});
  for (let i = 0; i < 5; i++) {
    await ipage.goto(`${BASE}${hrefs[i % hrefs.length]}`, { waitUntil: 'domcontentloaded', timeout: 60000 }).catch((e) => { ix[`goto${i}`] = 'falhou: ' + String(e).slice(0, 100); });
    await ipage.waitForTimeout(120);
  }
  await ipage.waitForTimeout(1500);
  ix.cliques_rapidos_url_final = ipage.url();
  ix.cliques_rapidos_h1 = await ipage.locator('h1').first().textContent().catch(() => null);
  ix.cliques_rapidos_interativo = await ipage.locator('h1').first().isVisible().catch(() => false);
  // War Room: entrar na arena e medir os títulos do estado de duelo.
  await ipage.goto(`${BASE}/app/war-room`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await ipage.locator('h1').first().waitFor({ state: 'attached', timeout: 120000 }).catch(() => {});
  await ipage.waitForTimeout(2000);
  const enterBtn = ipage.getByRole('button', { name: /arena|entrar|duelo/i }).first();
  const hasEnter = await enterBtn.isVisible().catch(() => false);
  ix.war_room_botao_entrada_visivel = hasEnter;
  if (hasEnter) {
    await enterBtn.click({ timeout: 10000 }).catch((e) => { ix.war_room_entrada = 'falhou: ' + String(e).slice(0, 100); });
    await ipage.waitForTimeout(2500);
    const wm = await measure(ipage);
    ix.war_room_apos_entrada_titulos = wm.headings.length;
    ix.war_room_apos_entrada_problemas = wm.problems.length;
    ix.war_room_apos_entrada_h1 = wm.h1;
    await ipage.screenshot({ path: `${OUT}/war-room-interacao.png` });
  }
  // prefers-reduced-motion: a entrada de 240 ms deve ser ~0 com reduce.
  await ipage.emulateMedia({ reducedMotion: 'reduce' });
  await ipage.goto(`${BASE}/app/analytics`, { waitUntil: 'domcontentloaded' });
  await ipage.waitForTimeout(1200);
  ix.reduced_motion_match = await ipage.evaluate(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  ix.reduced_motion_duracao = await ipage.evaluate(() => {
    const el = document.querySelector('.bh-module-panel-enter, [class*="enter"]');
    return el ? getComputedStyle(el).transitionDuration + ' / ' + getComputedStyle(el).animationDuration : 'sem-elemento';
  });
  await ipage.close();
  await ixctx.close();
} catch (e) {
  ix.erro = String(e).slice(0, 300);
}

const summary = {
  phase: PHASE,
  base: BASE,
  emailDominio: '@birthhub360.com.br (sintético)',
  totalRotas: ROUTES.length,
  totalVisitas: all.length,
  totalTitulos: all.reduce((a, r) => a + (r.headings?.length || 0), 0),
  totalProblemas: all.reduce((a, r) => a + (r.problems?.length || 0), 0),
  problemas: all.flatMap((r) => (r.problems || []).map((p) => ({ rota: r.path, viewport: r.viewport, theme: r.theme, ...p }))),
  pageErrors: all.flatMap((r) => (r.pageErrors || []).map((e) => ({ rota: r.path, erro: e }))),
  interacao: ix,
  rotas: all,
};
writeFileSync(`${OUT}/${PHASE}-medicoes${BATCH === 'all' ? '' : '-' + BATCH}.json`, JSON.stringify(summary, null, 2));
console.log(`\nRESUMO ${PHASE}: visitas=${all.length} titulos=${summary.totalTitulos} problemas=${summary.totalProblemas}`);
await browser.close();
