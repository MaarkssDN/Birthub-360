export interface DailyCohortRollupRow {
  tenantId: string;
  cohortMonth: string; // YYYY-MM
  activeCustomers: number;
  retainedCustomers: number;
  mrrCents: number;
  churnedCents: number;
}

export interface DailyCohortAggregationStorePort {
  readPreAggregatedRollups(tenantId: string, monthsWindow: number): Promise<DailyCohortRollupRow[]>;
}

function cleanCopyId(value: unknown): string {
  return typeof value === 'string'
    ? value
        .normalize('NFKC')
        .replace(/[\u200b-\u200d\ufeff\u00ad]/g, '')
        .trim()
    : '';
}

function normalizeRow(row: DailyCohortRollupRow): DailyCohortRollupRow {
  return { ...row, tenantId: cleanCopyId(row.tenantId), cohortMonth: cleanCopyId(row.cohortMonth) };
}

function validateRow(row: DailyCohortRollupRow, tenantId: string): void {
  // Linha de outro tenant ou número impossível não vira relatório: seria
  // receita/retenção fabricada a partir de rollup inconsistente.
  if (row.tenantId !== tenantId) {
    throw new Error('Coorte inválida: rollup de outro tenant na leitura.');
  }
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(row.cohortMonth)) {
    throw new Error(`Coorte inválida: cohortMonth fora de YYYY-MM (${row.cohortMonth}).`);
  }
  for (const [field, value] of [
    ['activeCustomers', row.activeCustomers],
    ['retainedCustomers', row.retainedCustomers],
    ['mrrCents', row.mrrCents],
    ['churnedCents', row.churnedCents],
  ] as const) {
    // Inteiro não seguro perde centavos/clientes em silêncio no relatório
    // (mesmo contrato isSafeInteger de deals/forecast): rejeita, não arredonda.
    if (!Number.isSafeInteger(value) || value < 0) {
      throw new Error(
        `Coorte inválida: ${field} deve ser inteiro seguro >= 0 em ${row.cohortMonth}.`,
      );
    }
  }
  if (row.retainedCustomers > row.activeCustomers) {
    throw new Error(
      `Coorte inválida: retainedCustomers maior que activeCustomers em ${row.cohortMonth}.`,
    );
  }
}

export class DailyAggregatedCohortService {
  constructor(private readonly store: DailyCohortAggregationStorePort) {}

  async getCommercialCohortReport(
    tenantId: string,
    monthsWindow: number = 12,
  ): Promise<{
    rows: (DailyCohortRollupRow & { retentionRatePct: number })[];
    usedPreAggregatedTable: true;
  }> {
    const normalizedTenantId = cleanCopyId(tenantId);
    if (!normalizedTenantId) {
      throw new Error('tenantId é obrigatório para leitura de coorte comercial.');
    }
    if (!Number.isInteger(monthsWindow) || monthsWindow < 1 || monthsWindow > 36) {
      throw new Error('monthsWindow deve ser um inteiro entre 1 e 36.');
    }
    const rollups = await this.store.readPreAggregatedRollups(normalizedTenantId, monthsWindow);
    const seenMonths = new Set<string>();
    const rows = rollups.map((inputRow) => {
      const row = normalizeRow(inputRow);
      validateRow(row, normalizedTenantId);
      if (seenMonths.has(row.cohortMonth)) {
        throw new Error(`Coorte inválida: cohortMonth duplicado (${row.cohortMonth}).`);
      }
      seenMonths.add(row.cohortMonth);
      return {
        ...row,
        retentionRatePct:
          row.activeCustomers > 0
            ? Number(((row.retainedCustomers / row.activeCustomers) * 100).toFixed(2))
            : 0,
      };
    });
    return {
      rows,
      usedPreAggregatedTable: true,
    };
  }
}
