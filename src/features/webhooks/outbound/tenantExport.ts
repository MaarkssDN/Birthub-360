/**
 * Escopo de tenant para exportação/relatórios (Lia 29) — defesa em profundidade.
 *
 * A query já deve filtrar por organizationId no data layer (AGENTS.md §26); esta
 * barreira roda sobre o resultado ANTES de serializar/assinar/enviar e falha fechado
 * se qualquer linha pertencer a outro tenant (ou não tiver tenant): exportar parcial
 * em silêncio esconderia o bug de filtro que vazou a linha. A mensagem de erro leva
 * só a contagem — nunca ids de outro tenant.
 */

export interface TenantScopedRow {
  organizationId?: unknown;
}

function requireOrganizationId(organizationId: unknown): string {
  if (typeof organizationId !== 'string' || organizationId.trim().length === 0) {
    throw new Error('Export organizationId is required (fail-closed, no unscoped export)');
  }
  return organizationId.trim();
}

/** Where mínimo para a query de exportação — tenant sempre presente e validado. */
export function tenantExportWhere(organizationId: string): { organizationId: string } {
  return { organizationId: requireOrganizationId(organizationId) };
}

export function assertExportRowsBelongToTenant<T extends TenantScopedRow>(
  rows: readonly T[],
  organizationId: string,
): readonly T[] {
  const expected = requireOrganizationId(organizationId);
  let foreign = 0;
  for (const row of rows) {
    if (!row || row.organizationId !== expected) foreign += 1;
  }
  if (foreign > 0) {
    throw new Error(
      `Export aborted: ${foreign} row(s) outside tenant scope (possible cross-tenant leak)`,
    );
  }
  return rows;
}
