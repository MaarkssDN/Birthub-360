import { scoreCompanyNameMatch } from '../src/features/prospecting/services/enrichment/cnpjDiscovery.js';

export const SAMPLE_SIZE = 25;

interface RawCnpjData {
  razao_social?: string;
  nome_fantasia?: string;
  [key: string]: unknown;
}

interface DiscoveryLog {
  companyId: string;
  field: string;
  status: string;
  dataOrigin: string | null;
}

interface CnpjGroup {
  dataOrigin: string | null;
  appliedToCompany: boolean | null;
  _count: { _all: number };
}

interface CompanyRow {
  id: string;
  organizationId: string;
  legalName: string;
  tradeName: string;
  cnpj: string | null;
}

export interface CnpjContaminationAuditClient {
  enrichmentLog: {
    findMany(args: unknown): Promise<unknown[]>;
    groupBy(args: unknown): Promise<CnpjGroup[]>;
  };
  company: {
    findMany(args: unknown): Promise<CompanyRow[]>;
  };
}

export interface TenantAuditReport {
  tenantId: string;
  totals: {
    discoveryDistinctCompanyStates: number;
    enrichmentCnpjSuccessEvents: number;
    cnpjEventsByOrigin: Record<string, number>;
    discoveryEventsByKey: Record<string, number>;
    companiesWithDiscoveryAndConfirmedCnpj: number;
  };
  sampleSize: number;
  sample: Array<Record<string, unknown>>;
}

export interface TenantAuditFailure {
  tenantId: string;
  error: string;
}

export interface AllTenantsAuditReport {
  generatedAt: string;
  status: 'ok' | 'partial-failure' | 'no-tenants-discovered';
  totalsComplete: boolean;
  tenantsScanned: number;
  tenantsSucceeded: number;
  tenantsFailed: number;
  totals: {
    discoveryDistinctCompanyStates: number;
    enrichmentCnpjSuccessEvents: number;
    companiesWithDiscoveryAndConfirmedCnpj: number;
  };
  tenants: TenantAuditReport[];
  failures: TenantAuditFailure[];
  caveats: string[];
}

function requireTenantId(tenantId: string): string {
  const normalized = tenantId?.trim();
  if (!normalized) throw new Error('tenantId é obrigatório para a auditoria CNPJ');
  return normalized;
}

export async function auditCnpjContaminationForTenant(
  client: CnpjContaminationAuditClient,
  tenantIdInput: string,
  sampleSize = SAMPLE_SIZE,
): Promise<TenantAuditReport> {
  const tenantId = requireTenantId(tenantIdInput);
  // EnrichmentLog não tem organizationId próprio: o escopo explícito é a relação
  // com Company do tenant, além do requestContext { tenantId } aberto pelo chamador.
  const tenantCompany = { company: { organizationId: tenantId } };

  const discoveryLogs = (await client.enrichmentLog.findMany({
    where: { source: 'CNPJ-Discovery', ...tenantCompany },
    select: { companyId: true, field: true, status: true, dataOrigin: true },
    distinct: ['companyId', 'field', 'status', 'dataOrigin'],
  })) as DiscoveryLog[];
  const discoveryByState = new Map<string, number>();
  for (const log of discoveryLogs) {
    const key = `${log.field}|${log.status}|${log.dataOrigin ?? 'null'}`;
    discoveryByState.set(key, (discoveryByState.get(key) ?? 0) + 1);
  }

  const cnpjGroups = await client.enrichmentLog.groupBy({
    by: ['dataOrigin', 'appliedToCompany'],
    where: {
      source: 'BrasilAPI-CNPJ',
      field: 'dados-cadastrais',
      status: 'success',
      ...tenantCompany,
    },
    _count: { _all: true },
  });
  const cnpjByOrigin = new Map<string, number>();
  let cnpjSuccessEvents = 0;
  for (const group of cnpjGroups) {
    const key = `${group.dataOrigin ?? 'null'}|applied=${group.appliedToCompany ?? 'null'}`;
    cnpjByOrigin.set(key, group._count._all);
    cnpjSuccessEvents += group._count._all;
  }

  const confirmedRows = (await client.enrichmentLog.findMany({
    where: {
      source: 'BrasilAPI-CNPJ',
      field: 'dados-cadastrais',
      status: 'success',
      dataOrigin: 'confirmado',
      ...tenantCompany,
    },
    select: { companyId: true },
    distinct: ['companyId'],
  })) as Array<{ companyId: string }>;

  const discoveryCompanyIds = new Set(discoveryLogs.map((log) => log.companyId));
  const suspectCompanyIds = confirmedRows
    .map((row) => row.companyId)
    .filter((id) => discoveryCompanyIds.has(id));
  const sampleCompanyIds = suspectCompanyIds.slice(0, sampleSize);

  const sampleLogs = (await client.enrichmentLog.findMany({
    where: {
      source: 'BrasilAPI-CNPJ',
      field: 'dados-cadastrais',
      status: 'success',
      companyId: { in: sampleCompanyIds },
      ...tenantCompany,
    },
    select: { companyId: true, rawData: true },
    orderBy: { createdAt: 'desc' },
  })) as Array<{ companyId: string; rawData: unknown }>;

  const companies = await client.company.findMany({
    where: { id: { in: sampleCompanyIds }, organizationId: tenantId },
    select: { id: true, organizationId: true, legalName: true, tradeName: true, cnpj: true },
  });
  const latestCnpjLogByCompany = new Map<string, (typeof sampleLogs)[number]>();
  for (const log of sampleLogs) {
    if (!latestCnpjLogByCompany.has(log.companyId)) latestCnpjLogByCompany.set(log.companyId, log);
  }

  const sample = companies.map((company) => {
    const log = latestCnpjLogByCompany.get(company.id);
    const raw = (log?.rawData ?? null) as RawCnpjData | null;
    const receiptNames = [raw?.razao_social, raw?.nome_fantasia].filter(
      (name): name is string => typeof name === 'string' && name.length > 0,
    );
    const scores = receiptNames.flatMap((receiptName) => [
      scoreCompanyNameMatch(company.tradeName || '', receiptName),
      scoreCompanyNameMatch(company.legalName || '', receiptName),
    ]);
    const bestScore = scores.length > 0 ? Math.max(...scores) : null;
    return {
      companyId: company.id,
      organizationId: company.organizationId,
      companyTradeName: company.tradeName,
      companyLegalName: company.legalName,
      companyCnpj: company.cnpj,
      receiptRazaoSocial: raw?.razao_social ?? null,
      receiptNomeFantasia: raw?.nome_fantasia ?? null,
      identityScore: bestScore,
      classification:
        bestScore == null
          ? 'sem-dados-receita'
          : bestScore >= 0.6
            ? 'identidade-provavel-ok'
            : bestScore < 0.34
              ? 'SUSPEITO-FORTE-divergente'
              : 'ambiguo-revisar',
    };
  });

  return {
    tenantId,
    totals: {
      discoveryDistinctCompanyStates: discoveryLogs.length,
      enrichmentCnpjSuccessEvents: cnpjSuccessEvents,
      cnpjEventsByOrigin: Object.fromEntries(cnpjByOrigin),
      discoveryEventsByKey: Object.fromEntries(discoveryByState),
      companiesWithDiscoveryAndConfirmedCnpj: suspectCompanyIds.length,
    },
    sampleSize: sample.length,
    sample,
  };
}

export async function auditCnpjContaminationForAllTenants(deps: {
  listTenantIds: () => Promise<string[]>;
  auditTenant: (tenantId: string) => Promise<TenantAuditReport>;
}): Promise<AllTenantsAuditReport> {
  const tenantIds = await deps.listTenantIds();
  const tenants: TenantAuditReport[] = [];
  const failures: TenantAuditFailure[] = [];

  for (const tenantId of tenantIds) {
    try {
      tenants.push(await deps.auditTenant(tenantId));
    } catch (error) {
      failures.push({
        tenantId,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }

  const totals = tenants.reduce(
    (acc, tenant) => ({
      discoveryDistinctCompanyStates:
        acc.discoveryDistinctCompanyStates + tenant.totals.discoveryDistinctCompanyStates,
      enrichmentCnpjSuccessEvents:
        acc.enrichmentCnpjSuccessEvents + tenant.totals.enrichmentCnpjSuccessEvents,
      companiesWithDiscoveryAndConfirmedCnpj:
        acc.companiesWithDiscoveryAndConfirmedCnpj +
        tenant.totals.companiesWithDiscoveryAndConfirmedCnpj,
    }),
    {
      discoveryDistinctCompanyStates: 0,
      enrichmentCnpjSuccessEvents: 0,
      companiesWithDiscoveryAndConfirmedCnpj: 0,
    },
  );

  // Zero tenants descobertos não é varredura concluída com totais zero: pode ser
  // descoberta cega (RLS/allowlist/conexão), então o relatório sai incompleto.
  const noTenantsDiscovered = tenantIds.length === 0;

  return {
    generatedAt: new Date().toISOString(),
    status: noTenantsDiscovered
      ? 'no-tenants-discovered'
      : failures.length > 0
        ? 'partial-failure'
        : 'ok',
    totalsComplete: !noTenantsDiscovered && failures.length === 0,
    tenantsScanned: tenantIds.length,
    tenantsSucceeded: tenants.length,
    tenantsFailed: failures.length,
    totals,
    tenants,
    failures,
    caveats: [
      'O marcador CNPJ-Discovery só existe em eventos de discovery logados pelo fluxo atual; contaminações anteriores à introdução do log podem não ter marcador — a contagem é um PISO, não o total.',
      'scoreCompanyNameMatch é heurística de similaridade de nomes; a amostra deve ser revisada por humano antes de qualquer saneamento.',
      'Nenhuma escrita foi executada — somente leituras escopadas por tenant.',
      ...(failures.length > 0
        ? [
            'Há tenant(s) com falha: os totais estão INCOMPLETOS e não devem ser lidos como zero nem como varredura concluída.',
          ]
        : []),
      ...(noTenantsDiscovered
        ? [
            'Nenhum tenant foi descoberto: os totais estão INCOMPLETOS e não devem ser lidos como zero nem como varredura concluída — verificar a descoberta de Organization (RLS/allowlist/conexão) antes de concluir ausência de contaminação.',
          ]
        : []),
    ],
  };
}
