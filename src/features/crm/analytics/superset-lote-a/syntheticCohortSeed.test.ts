import { describe, expect, it } from 'vitest';
import {
  assertSyntheticCohortSeed,
  generateSyntheticCohortSeed,
  SUPERSET_LOTE_A_DATASET,
  SYNTHETIC_TENANT_ID,
  syntheticCohortSeedToCsv,
} from './syntheticCohortSeed.js';

describe('Superset Lote A — seed sintético de cohort', () => {
  it('gera dataset marcado como sintético, sem PII e no tenant fictício', () => {
    const seedData = generateSyntheticCohortSeed();
    expect(seedData.synthetic).toBe(true);
    expect(seedData.dataset).toBe(SUPERSET_LOTE_A_DATASET);
    expect(seedData.tenantId).toBe(SYNTHETIC_TENANT_ID);
    expect(seedData.rows).toHaveLength(12);
    for (const row of seedData.rows) {
      expect(row.synthetic).toBe(true);
      expect(row.tenantId).toBe(SYNTHETIC_TENANT_ID);
      expect(Object.keys(row)).not.toContain('email');
      expect(Object.keys(row)).not.toContain('name');
      expect(Object.keys(row)).not.toContain('document');
    }
  });

  it('é determinístico para a mesma semente e muda com outra semente', () => {
    expect(generateSyntheticCohortSeed({ seed: 49 })).toEqual(
      generateSyntheticCohortSeed({ seed: 49 }),
    );
    expect(generateSyntheticCohortSeed({ seed: 7 }).rows).not.toEqual(
      generateSyntheticCohortSeed({ seed: 49 }).rows,
    );
  });

  it('respeita invariantes de contagem, valores e janela de meses', () => {
    const seedData = generateSyntheticCohortSeed({ months: 36, endMonth: '2026-11' });
    expect(seedData.rows).toHaveLength(36);
    expect(seedData.rows[0]?.cohortMonth).toBe('2023-12');
    expect(seedData.rows.at(-1)?.cohortMonth).toBe('2026-11');
    for (const row of seedData.rows) {
      expect(row.retainedCustomers).toBeLessThanOrEqual(row.activeCustomers);
      expect(row.mrrCents).toBeGreaterThanOrEqual(0);
      expect(row.churnedCents).toBeGreaterThanOrEqual(0);
    }
    expect(() => assertSyntheticCohortSeed(seedData)).not.toThrow();
    // Teto de 36 meses, mesmo limite do DailyAggregatedCohortService.
    expect(generateSyntheticCohortSeed({ months: 99 }).rows).toHaveLength(36);
  });

  it('rejeita dataset sem marcador sintético ou fora do tenant fictício', () => {
    const seedData = generateSyntheticCohortSeed();
    expect(() => assertSyntheticCohortSeed({ ...seedData, synthetic: false as never })).toThrow(
      /marcador sintético/,
    );
    expect(() =>
      assertSyntheticCohortSeed({ ...seedData, tenantId: 'tenant-real' as never }),
    ).toThrow(/tenant sintético/);
  });

  it('exporta CSV com cabeçalho, marcador synthetic e uma linha por mês', () => {
    const csv = syntheticCohortSeedToCsv(generateSyntheticCohortSeed({ months: 3 }));
    const lines = csv.split('\n');
    expect(lines).toHaveLength(4);
    expect(lines[0]).toContain('synthetic');
    expect(lines[1]).toContain(SYNTHETIC_TENANT_ID);
    expect(lines[1]).toContain(',true,');
    expect(lines[1]).toContain(SUPERSET_LOTE_A_DATASET);
  });
});
