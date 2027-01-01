import { describe, expect, it, vi } from 'vitest';
import { DailyAggregatedCohortService, type DailyCohortRollupRow } from '../cohort.service.js';

function row(overrides: Partial<DailyCohortRollupRow> = {}): DailyCohortRollupRow {
  return {
    tenantId: 'tenant-1',
    cohortMonth: '2026-11',
    activeCustomers: 10,
    retainedCustomers: 8,
    mrrCents: 100_000,
    churnedCents: 5_000,
    ...overrides,
  };
}

function makeService(rows: DailyCohortRollupRow[]) {
  const store = { readPreAggregatedRollups: vi.fn().mockResolvedValue(rows) };
  return { service: new DailyAggregatedCohortService(store), store };
}

describe('[40 · Ravi] DailyAggregatedCohortService — verdade da coorte', () => {
  it('calcula retenção do tenant solicitado', async () => {
    const { service, store } = makeService([row()]);
    const report = await service.getCommercialCohortReport(' tenant-1 ', 12);
    expect(store.readPreAggregatedRollups).toHaveBeenCalledWith('tenant-1', 12);
    expect(report.rows[0].retentionRatePct).toBe(80);
  });

  it.each([0, 37, 1.5, Number.NaN])('rejeita monthsWindow inválido (%s)', async (months) => {
    const { service, store } = makeService([row()]);
    await expect(service.getCommercialCohortReport('tenant-1', months)).rejects.toThrow(
      /monthsWindow/,
    );
    expect(store.readPreAggregatedRollups).not.toHaveBeenCalled();
  });

  it('rejeita rollup de outro tenant, mês duplicado e retenção impossível', async () => {
    await expect(
      makeService([row({ tenantId: 'tenant-2' })]).service.getCommercialCohortReport('tenant-1'),
    ).rejects.toThrow(/outro tenant/);
    await expect(
      makeService([row(), row()]).service.getCommercialCohortReport('tenant-1'),
    ).rejects.toThrow(/duplicado/);
    await expect(
      makeService([row({ retainedCustomers: 11 })]).service.getCommercialCohortReport('tenant-1'),
    ).rejects.toThrow(/retainedCustomers maior/);
  });

  it('FIX-CRM-RECEITA-15: tenant/mês fullwidth ou invisível casam a forma limpa', async () => {
    const { service, store } = makeService([
      row({ tenantId: 'ｔｅｎａｎｔ-１', cohortMonth: '２０２６-１１' }),
    ]);
    const report = await service.getCommercialCohortReport('tenant\u200b-1', 12);
    expect(store.readPreAggregatedRollups).toHaveBeenCalledWith('tenant-1', 12);
    expect(report.rows[0]).toMatchObject({ tenantId: 'tenant-1', cohortMonth: '2026-11' });
    await expect(
      makeService([row()]).service.getCommercialCohortReport('\u200b\ufeff'),
    ).rejects.toThrow(/tenantId é obrigatório/);
    await expect(
      makeService([row(), row({ cohortMonth: '２０２６-１１' })]).service.getCommercialCohortReport(
        'tenant-1',
      ),
    ).rejects.toThrow(/duplicado/);
  });

  it('rejeita centavos/contagens fora do inteiro seguro', async () => {
    await expect(
      makeService([row({ mrrCents: Number.MAX_SAFE_INTEGER + 2 })]).service.getCommercialCohortReport(
        'tenant-1',
      ),
    ).rejects.toThrow(/inteiro seguro/);
    await expect(
      makeService([
        row({ activeCustomers: Number.MAX_SAFE_INTEGER + 2 }),
      ]).service.getCommercialCohortReport('tenant-1'),
    ).rejects.toThrow(/inteiro seguro/);
  });

  it('rejeita mês inválido e valores negativos ou fracionários', async () => {
    await expect(
      makeService([row({ cohortMonth: '2026-13' })]).service.getCommercialCohortReport('tenant-1'),
    ).rejects.toThrow(/cohortMonth/);
    await expect(
      makeService([row({ mrrCents: -1 })]).service.getCommercialCohortReport('tenant-1'),
    ).rejects.toThrow(/mrrCents/);
    await expect(
      makeService([row({ activeCustomers: 1.5 })]).service.getCommercialCohortReport('tenant-1'),
    ).rejects.toThrow(/activeCustomers/);
  });
});
