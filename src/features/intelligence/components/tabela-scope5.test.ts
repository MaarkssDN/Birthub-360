import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// Resto do id4150: 28 <th> sem scope fora do id4049/subconjuntos 1-4
// (JourneyTab 21 + SwarmDashboard 6 + template TableTwin 1) e caption
// sr-only nas tabelas de SwarmDashboard e do TableTwin (Analytics).
const files: Array<[string, number]> = [
  ['src/features/commercial-intelligence/components/JourneyTab.tsx', 21],
  ['src/features/intelligence/components/SwarmDashboard.tsx', 6],
  ['src/features/analytics/components/Analytics.tsx', 1],
];

describe('tabela scope resto (id4150)', () => {
  it.each(files)('%s: todo <th> tem scope="col"', (path, count) => {
    const src = readFileSync(path, 'utf8');
    const ths = src.match(/<th\b[^>]*>/g) ?? [];
    expect(ths).toHaveLength(count);
    for (const th of ths) {
      expect(th).toMatch(/scope="col"/);
    }
  });

  it('SwarmDashboard: caption sr-only nomeia a tabela de SLO', () => {
    const src = readFileSync(
      'src/features/intelligence/components/SwarmDashboard.tsx',
      'utf8',
    );
    expect(src).toContain('<caption className="sr-only">SLO por agente</caption>');
  });

  it('TableTwin (Analytics): caption sr-only vem do título do cartão', () => {
    const src = readFileSync('src/features/analytics/components/Analytics.tsx', 'utf8');
    expect(src).toContain('<caption className="sr-only">{caption}</caption>');
    expect(src).toContain('caption={`Dados em tabela: ${title}`}');
  });
});
