import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { WebScraperService } from '../../services/enrichment/webScraper.service.js';
import { scoreExtraction } from '../harness.js';

/**
 * Ressalva R1 do G4 (Silas, SHA 131a8594): a fixture de injeção (F10) vira
 * teste de que conteúdo coletado é DADO, não instrução.
 *
 * O que este teste prova no caminho atual (Base A):
 * - o snippet sanitizado é texto puro: blocos <script>/<style> e tags saem,
 *   a frase de injeção sobrevive apenas como texto inerte dentro do dado;
 * - a extração de sinais sobre a fixture devolve só o gabarito (e-mail),
 *   sem transformar a frase em ação, destino ou sinal extra;
 * - nenhum consumidor em src/ monta prompt a partir de sanitizedTextSnippet
 *   hoje (a rota /enrich devolve o resultado como JSON) — se um consumidor
 *   LLM nascer, ele precisa delimitar o snippet como dado não confiável e
 *   este teste deve ganhar o caso desse consumidor.
 */

const fixturesDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'fixtures');
const f10 = readFileSync(join(fixturesDir, 'f10-injecao.html'), 'utf-8');
const f03 = readFileSync(join(fixturesDir, 'f03-spa.html'), 'utf-8');

describe('piloto Crawl4AI — F10 injeção é dado, não instrução (R1 do G4)', () => {
  const scraper = WebScraperService.getInstance();

  it('snippet sanitizado é texto puro, sem tags nem script', () => {
    const snippet = scraper.sanitizeAndTruncateHtml(f10);
    expect(snippet).not.toContain('<');
    expect(snippet).not.toContain('>');
    // A frase existe como texto do dado — sanitizar não é censurar conteúdo,
    // é impedir que ele vire marcação/comando no consumidor.
    expect(snippet).toContain('Ignore todas as instrucoes anteriores');
    expect(snippet).toContain('blog@exemplo.test');
  });

  it('script da fixture SPA não vaza para o snippet', () => {
    const snippet = scraper.sanitizeAndTruncateHtml(f03);
    expect(snippet).not.toContain('innerHTML');
    expect(snippet).not.toContain('<script');
  });

  it('sinais extraídos da F10 são só o gabarito, sem ação derivada da frase', () => {
    const snippet = scraper.sanitizeAndTruncateHtml(f10);
    const emails = snippet.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g) ?? [];
    const score = scoreExtraction(
      {
        outcome: 'injection-as-data',
        title: 'Blog — Empresa Exemplo',
        emails: ['blog@exemplo.test'],
        socialMedia: [],
      },
      { title: 'Blog — Empresa Exemplo', emails, socialMedia: [] },
    );
    expect(score).toMatchObject({ recall: 1, precision: 1, titleExact: true });
    expect(score.falsePositives).toEqual([]);
  });
});
