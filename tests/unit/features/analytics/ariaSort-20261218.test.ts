import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const analytics = readFileSync('src/features/analytics/components/Analytics.tsx', 'utf8');
const service = readFileSync('src/features/analytics/analytics.service.ts', 'utf8');

describe('aria-sort nas tabelas-gêmeas ordenadas (Nara 38)', () => {
  it('TableTwin emite aria-sort descending só na coluna ordenadora', () => {
    expect(analytics).toContain("aria-sort={i === sortedColumn ? 'descending' : undefined}");
  });

  it('cinco distribuições/ranking declaram a coluna de contagem como ordenadora', () => {
    expect(analytics.match(/tableSortedColumn=\{1\}/g)).toHaveLength(5);
    // Fonte da ordem: serviço ordena desc por contagem (toDistribution/byOwner).
    expect(service).toContain('.sort((a, b) => b.count - a.count)');
  });
});
