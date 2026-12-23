import { describe, expect, it } from 'vitest';
import {
  auditCnpjContaminationForAllTenants,
  auditCnpjContaminationForTenant,
  type CnpjContaminationAuditClient,
} from '../../../scripts/audit-cnpj-discovery-contamination.core.js';

// Dados sintéticos de dois tenants: mesma estrutura, empresas distintas.
// O fake honra o filtro de tenant presente no where (relação company.organizationId
// no EnrichmentLog, organizationId direto na Company) e registra todas as chamadas.
function syntheticClient(calls: unknown[]): CnpjContaminationAuditClient {
  const logsByTenant: Record<string, Array<Record<string, unknown>>> = {
    'tenant-a': [
      { companyId: 'comp-a', field: 'cnpj', status: 'success', dataOrigin: 'confirmado', source: 'CNPJ-Discovery' },
      { companyId: 'comp-a', field: 'dados-cadastrais', status: 'success', dataOrigin: 'confirmado', source: 'BrasilAPI-CNPJ', rawData: { razao_social: 'Empresa A Sintetica LTDA' } },
    ],
    'tenant-b': [
      { companyId: 'comp-b', field: 'cnpj', status: 'success', dataOrigin: 'confirmado', source: 'CNPJ-Discovery' },
      { companyId: 'comp-b', field: 'dados-cadastrais', status: 'success', dataOrigin: 'confirmado', source: 'BrasilAPI-CNPJ', rawData: { razao_social: 'Outra Empresa B LTDA' } },
    ],
  };
  const companiesByTenant: Record<string, Array<Record<string, unknown>>> = {
    'tenant-a': [
      { id: 'comp-a', organizationId: 'tenant-a', legalName: 'Empresa A Sintetica LTDA', tradeName: 'Empresa A', cnpj: '11111111000111' },
    ],
    'tenant-b': [
      { id: 'comp-b', organizationId: 'tenant-b', legalName: 'Empresa B Sintetica LTDA', tradeName: 'Empresa B', cnpj: '22222222000122' },
    ],
  };

  const tenantOf = (args: any): string =>
    args?.where?.company?.organizationId ?? args?.where?.organizationId;

  return {
    enrichmentLog: {
      findMany: async (args: any) => {
        calls.push(args);
        const tenantId = tenantOf(args);
        if (!tenantId) throw new Error('findMany sem escopo de tenant');
        return (logsByTenant[tenantId] ?? []).filter(
          (log) =>
            log.source === args.where.source &&
            (!args.where.field || log.field === args.where.field) &&
            (!args.where.dataOrigin || log.dataOrigin === args.where.dataOrigin),
        );
      },
      groupBy: async (args: any) => {
        calls.push(args);
        const tenantId = tenantOf(args);
        if (!tenantId) throw new Error('groupBy sem escopo de tenant');
        const rows = (logsByTenant[tenantId] ?? []).filter(
          (log) => log.source === 'BrasilAPI-CNPJ',
        );
        return rows.length
          ? [{ dataOrigin: 'confirmado', appliedToCompany: true, _count: { _all: rows.length } }]
          : [];
      },
    },
    company: {
      findMany: async (args: any) => {
        calls.push(args);
        const tenantId = tenantOf(args);
        if (!tenantId) throw new Error('company.findMany sem escopo de tenant');
        return (companiesByTenant[tenantId] ?? []) as never[];
      },
    },
  };
}

describe('auditoria CNPJ por tenant (DEC-02)', () => {
  it('escopa todas as leituras ao tenant e não mistura os dois tenants sintéticos', async () => {
    const calls: unknown[] = [];
    const client = syntheticClient(calls);

    const reportA = await auditCnpjContaminationForTenant(client, 'tenant-a');
    const reportB = await auditCnpjContaminationForTenant(client, 'tenant-b');

    expect(reportA.totals.companiesWithDiscoveryAndConfirmedCnpj).toBe(1);
    expect(reportA.sample.map((row) => row.companyId)).toEqual(['comp-a']);
    expect(reportB.totals.companiesWithDiscoveryAndConfirmedCnpj).toBe(1);
    expect(reportB.sample.map((row) => row.companyId)).toEqual(['comp-b']);
    // Toda chamada carrega o tenant no where — nenhuma leitura cross-tenant.
    for (const call of calls as any[]) {
      const tenantId = call?.where?.company?.organizationId ?? call?.where?.organizationId;
      expect(['tenant-a', 'tenant-b']).toContain(tenantId);
    }
  });

  it('falha em um tenant vira partial-failure com totais incompletos, nunca sucesso zero', async () => {
    const calls: unknown[] = [];
    const client = syntheticClient(calls);

    const report = await auditCnpjContaminationForAllTenants({
      listTenantIds: async () => ['tenant-a', 'tenant-b'],
      auditTenant: async (tenantId) => {
        if (tenantId === 'tenant-b') throw new Error('falha sintética de leitura');
        return auditCnpjContaminationForTenant(client, tenantId);
      },
    });

    expect(report.status).toBe('partial-failure');
    expect(report.totalsComplete).toBe(false);
    expect(report.tenantsSucceeded).toBe(1);
    expect(report.tenantsFailed).toBe(1);
    expect(report.failures).toEqual([
      { tenantId: 'tenant-b', error: 'falha sintética de leitura' },
    ]);
    // O tenant que leu continua contado; o que falhou não vira zero silencioso.
    expect(report.totals.companiesWithDiscoveryAndConfirmedCnpj).toBe(1);
  });

  it('zero tenants descobertos não vira ok com totais zero', async () => {
    let auditCalls = 0;
    const report = await auditCnpjContaminationForAllTenants({
      listTenantIds: async () => [],
      auditTenant: async () => {
        auditCalls += 1;
        throw new Error('não deveria auditar tenant inexistente');
      },
    });

    expect(auditCalls).toBe(0);
    expect(report.status).toBe('no-tenants-discovered');
    expect(report.totalsComplete).toBe(false);
    expect(report.tenantsScanned).toBe(0);
    expect(report.tenantsSucceeded).toBe(0);
    expect(report.tenantsFailed).toBe(0);
    expect(report.caveats.join(' ')).toMatch(/Nenhum tenant foi descoberto/);
  });

  it('tenant vazio é recusado antes de qualquer leitura', async () => {
    const calls: unknown[] = [];
    await expect(
      auditCnpjContaminationForTenant(syntheticClient(calls), '  '),
    ).rejects.toThrow(/tenantId é obrigatório/);
    expect(calls).toHaveLength(0);
  });
});
