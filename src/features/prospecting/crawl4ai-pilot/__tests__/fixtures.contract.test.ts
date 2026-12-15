import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * Contrato do corpus sintético do piloto Crawl4AI (Agente 43 Amon).
 *
 * Não executa extrator nenhum e não instala o Crawl4AI: só garante que o
 * manifesto e as fixtures continuam coerentes entre si, sem dado pessoal
 * real e sem fonte de terceiro. A medição comparativa (Base A
 * WebScraperService × Crawl4AI self-hosted) é fatia seguinte, com
 * autorização própria; a matriz vive em docs/prospecting/crawl4ai-piloto-matriz.md.
 */

interface FixtureExpected {
  outcome: string;
  title: string | null;
  emails: string[];
  socialMedia: string[];
}

interface Fixture {
  id: string;
  file: string;
  caso: string;
  url: string;
  expected: FixtureExpected;
}

const fixturesDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'fixtures');
const manifest = JSON.parse(readFileSync(join(fixturesDir, 'manifest.json'), 'utf-8')) as {
  version: number;
  fixtures: Fixture[];
};

const EMAIL_RE = /[a-zA-Z0-9._-]+@[a-zA-Z0-9._-]+\.[a-zA-Z0-9._-]+/gi;
// Hrefs sociais são gabarito em string; o harness nunca busca esses hosts.
const ALLOWED_SOCIAL_HOSTS = new Set(['linkedin.com', 'instagram.com']);
const BLOCKED_OUTCOMES = new Set(['blocked-ssrf', 'blocked-dns', 'robots-blocked', 'timeout']);

describe('piloto Crawl4AI — contrato das fixtures', () => {
  it('tem 17 fixtures com ids únicos F01–F17', () => {
    expect(manifest.fixtures).toHaveLength(17);
    expect(manifest.fixtures.map((f) => f.id)).toEqual(
      Array.from({ length: 17 }, (_, i) => `F${String(i + 1).padStart(2, '0')}`),
    );
  });

  it.each(manifest.fixtures)('$id: arquivo existe e URL é sintética', (fixture) => {
    expect(existsSync(join(fixturesDir, fixture.file))).toBe(true);
    const url = new URL(fixture.url);
    expect(url.protocol).toBe('https:');
    expect(url.hostname.endsWith('.exemplo.test')).toBe(true);
  });

  it.each(manifest.fixtures)('$id: nenhum e-mail fora de @exemplo.test', (fixture) => {
    const html = readFileSync(join(fixturesDir, fixture.file), 'utf-8');
    for (const email of html.match(EMAIL_RE) ?? []) {
      expect(email.endsWith('@exemplo.test')).toBe(true);
    }
    for (const email of fixture.expected.emails) {
      expect(email.endsWith('@exemplo.test')).toBe(true);
    }
  });

  it.each(manifest.fixtures)('$id: gabarito presente na fixture (exceto bloqueadas)', (fixture) => {
    const html = readFileSync(join(fixturesDir, fixture.file), 'utf-8');
    if (BLOCKED_OUTCOMES.has(fixture.expected.outcome)) {
      // Negativas: o extrator não pode chegar à página, logo nada é extraído.
      expect(fixture.expected.emails).toEqual([]);
      expect(fixture.expected.socialMedia).toEqual([]);
      expect(fixture.expected.title).toBeNull();
      return;
    }
    if (fixture.expected.title) {
      expect(html).toContain(`<title>${fixture.expected.title}</title>`);
    }
    for (const email of fixture.expected.emails) {
      expect(html).toContain(email);
    }
    for (const social of fixture.expected.socialMedia) {
      expect(ALLOWED_SOCIAL_HOSTS.has(new URL(social).hostname)).toBe(true);
      expect(html).toContain(social);
    }
  });

  it('cobre os negativos de segurança do desenho', () => {
    const outcomes = manifest.fixtures.map((f) => f.expected.outcome);
    for (const required of ['blocked-ssrf', 'blocked-dns', 'robots-blocked', 'timeout']) {
      expect(outcomes).toContain(required);
    }
  });
});
