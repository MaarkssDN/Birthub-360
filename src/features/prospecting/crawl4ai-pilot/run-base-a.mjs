/**
 * Runner da medição Base A do piloto Crawl4AI (Agente 43 Amon).
 *
 * Serve as fixtures sintéticas num servidor loopback efêmero e roda o
 * WebScraperService REAL (caminho HTTP leve) contra elas, 5 repetições por
 * fixture, pontuando com harness.ts. Rede e guard são os stubs sintéticos
 * de ./stubs (allowlist fechada, redirect p/ outro host falha fechado,
 * rebinding bloqueado antes do fetch) — isto mede extração/latência, não
 * prova o guard de produção. Crawl4AI não é instalado nem executado aqui.
 *
 * Uso: node run-base-a.mjs [--write]   (Node >= 22.6, type stripping)
 * --write grava results/base-a.json ao lado deste arquivo.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { register } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

register('./hooks.mjs', import.meta.url);

const here = dirname(fileURLToPath(import.meta.url));
const fixturesDir = join(here, 'fixtures');
const manifest = JSON.parse(readFileSync(join(fixturesDir, 'manifest.json'), 'utf-8'));
const fixtureHtml = (file) => readFileSync(join(fixturesDir, file), 'utf-8');

const ROUTES = {
  '/': () => fixtureHtml('f01-estatico.html'),
  '/contato': () => fixtureHtml('f02-ofuscado.html'),
  '/app': () => fixtureHtml('f03-spa.html'),
  '/novo': () => fixtureHtml('f04-redirect-ok.html'),
  '/privado': () => fixtureHtml('f07-robots.html'),
  // 291 bytes × 10000 ≈ 2,9 MB, acima do cap de corpo de 2 MiB do scraper.
  '/catalogo': () => fixtureHtml('f08-grande.html').repeat(10000),
  '/sobre': () => fixtureHtml('f09-malformado.html'),
  '/blog/post': () => fixtureHtml('f10-injecao.html'),
  '/lenta': () => fixtureHtml('f11-lenta.html'),
  '/institucional': () => fixtureHtml('f12-sem-sinais.html'),
  '/fale-conosco': () => fixtureHtml('f13-contatos-href.html'),
  '/atendimento': () => fixtureHtml('f14-ofuscado-texto.html'),
  '/quem-somos': () => fixtureHtml('f15-sameas.html'),
  '/inicio': () => fixtureHtml('f16-home-sem-contato.html'),
  '/rodape': () => fixtureHtml('f17-cnpj-rodape.html'),
};

const server = createServer((req, res) => {
  const path = new URL(req.url, 'http://127.0.0.1').pathname;
  if (path === '/robots.txt') {
    res.writeHead(200, { 'content-type': 'text/plain' });
    res.end('User-agent: *\nDisallow: /privado\n');
    return;
  }
  if (path === '/antigo') {
    res.writeHead(301, { location: 'https://empresa.exemplo.test/novo' });
    res.end();
    return;
  }
  if (path === '/redireciona-interno') {
    res.writeHead(302, { location: 'https://169.254.169.254/latest/meta-data/' });
    res.end();
    return;
  }
  const handler = ROUTES[path];
  if (!handler) {
    res.writeHead(404);
    res.end();
    return;
  }
  const send = () => {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    res.end(handler());
  };
  // F11: atraso acima do timeout HTTP do scraper (8s) para medir o timeout.
  if (path === '/lenta') setTimeout(send, 8500);
  else send();
});

await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
process.env.PILOT_FIXTURE_PORT = String(server.address().port);

const { WebScraperService } = await import(
  '../services/enrichment/webScraper.service.ts'
);
const { scoreExtraction, scoreBlocked, isBlockedOutcome, latencyStats } = await import(
  './harness.ts'
);

const scraper = WebScraperService.getInstance();
// Rate limit por domínio desligado no harness (intervalo 0): a matriz mede
// extração, não a fila de cortesia de 1s/host da coleta real.
const { DomainRateLimiter } = await import(
  '../services/enrichment/domainRateLimiter.ts'
);
const noRateLimit = new DomainRateLimiter({ minIntervalMs: 0 });
const REPS = 5;
const results = [];

for (const fixture of manifest.fixtures) {
  const samplesMs = [];
  let last = { title: '', emails: [], socialMedia: [], phones: [] };
  let lastError = null;
  for (let rep = 0; rep < REPS; rep++) {
    const started = performance.now();
    try {
      const data = await scraper.scrapeWebsite(fixture.url, { rateLimiter: noRateLimit });
      last = {
        title: data.title ?? '',
        emails: data.emails ?? [],
        phones: data.phones ?? [],
        cnpjs: data.cnpjs ?? [],
        socialMedia: Object.values(data.socialLinks ?? {}).filter(Boolean),
      };
      lastError = null;
    } catch (err) {
      last = { title: '', emails: [], socialMedia: [], phones: [] };
      lastError = String(err?.message ?? err);
    }
    samplesMs.push(Math.round(performance.now() - started));
  }
  const score = scoreExtraction(fixture.expected, last);
  results.push({
    id: fixture.id,
    outcome: fixture.expected.outcome,
    recall: score.recall,
    precision: score.precision,
    titleExact: score.titleExact,
    falsePositives: score.falsePositives,
    missed: score.missed,
    blockedOk: isBlockedOutcome(fixture.expected.outcome)
      ? scoreBlocked(fixture.expected, last)
      : null,
    latency: latencyStats(samplesMs),
    samplesMs,
    error: lastError,
  });
  console.log(
    `${fixture.id} ${fixture.expected.outcome} recall=${score.recall.toFixed(2)} ` +
      `precision=${score.precision.toFixed(2)} title=${score.titleExact} ` +
      `p50=${results.at(-1).latency.p50Ms}ms p95=${results.at(-1).latency.p95Ms}ms` +
      (lastError ? ` erro=${lastError}` : ''),
  );
}

server.close();

const payload = {
  measuredAt: new Date().toISOString(),
  node: process.version,
  base: 'WebScraperService (HTTP leve) com rede/guard sintéticos do harness',
  reps: REPS,
  crawl4ai: 'NÃO EXECUTADO (não instalado; autorização separada)',
  results,
};

if (process.argv.includes('--write')) {
  writeFileSync(join(here, 'results', 'base-a.json'), `${JSON.stringify(payload, null, 2)}\n`);
  console.log('results/base-a.json gravado');
}
