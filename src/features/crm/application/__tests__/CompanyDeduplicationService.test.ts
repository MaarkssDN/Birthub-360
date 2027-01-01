import { afterEach, describe, expect, it, vi } from 'vitest';

/**
 * `CompanyDeduplicationService` — ver o comentário grande em `CompanyDeduplicationService.ts` para
 * o raciocínio completo (por que a cadeia de Account Intelligence é apagada, não re-chaveada, e
 * por que precisa ser limpa ANTES de mover `Contact.companyId`). Estes testes cobrem
 * especificamente: (a) as duas fontes de agrupamento (CNPJ igual; nome fantasia igual quando CNPJ
 * é nulo), (b) critério de sobrevivente (enriquecido > mais antigo), (c) ordem de operações
 * (Account Intelligence limpa antes de mover Contact; tudo antes do soft-delete da empresa), e
 * (d) atomicidade/escalares/trilha COMPANY_MERGE (FIX-DEDUP-COMPANY-20261215).
 */
const companyFindMany = vi.fn();
const companyDeleteMany = vi.fn();
const contactUpdateMany = vi.fn();
const contactFindMany = vi.fn(async () => [] as Array<{ id: string; companyId?: string | null }>);
const leadFindMany = vi.fn(async () => [] as Array<{ id: string; companyId?: string | null }>);
const noteFindMany = vi.fn(async () => [] as Array<{ id: string; companyId?: string | null }>);
const enrichmentLogFindMany = vi.fn(
  async () => [] as Array<{ id: string; companyId?: string | null }>,
);
const attachmentFindMany = vi.fn(
  async () => [] as Array<{ id: string; companyId?: string | null }>,
);
const crmCommercialDocumentFindMany = vi.fn(
  async () => [] as Array<{ id: string; companyId?: string | null }>,
);
const copilotoConversationFindMany = vi.fn(
  async () => [] as Array<{ id: string; companyId?: string | null }>,
);
const prospectFindMany = vi.fn(async () => [] as Array<{ id: string; companyId?: string | null }>);
const leadUpdateMany = vi.fn();
const noteUpdateMany = vi.fn();
const enrichmentLogUpdateMany = vi.fn();
const attachmentUpdateMany = vi.fn();
const crmCommercialDocumentUpdateMany = vi.fn();
const copilotoConversationUpdateMany = vi.fn();
const accountRecommendationDeleteMany = vi.fn();
const accountScoreDeleteMany = vi.fn();
const intelligenceEvidenceDeleteMany = vi.fn();
const accountSignalDeleteMany = vi.fn();
const decisionMakerDeleteMany = vi.fn();
const economicRelationshipDeleteMany = vi.fn();
const accountIntelligenceSnapshotDeleteMany = vi.fn();
const prospectUpdateMany = vi.fn();
const companyUpdate = vi.fn();
const auditLog = vi.fn();
const auditLogFindFirst = vi.fn();
const companyUpdateMany = vi.fn();
const txExecuteRaw = vi.fn(async () => 1);
const runInTransactionMock = vi.fn(async (fn: (tx: unknown) => Promise<unknown>) =>
  fn({ $executeRaw: txExecuteRaw }),
);

vi.mock('../../../../lib/prisma.js', () => ({
  // FIX-DEDUP-COMPANY-20261215: no código real runInTransaction abre a transação do grupo
  // (rollback inteiro em falha); aqui o mock só executa o callback.
  runInTransaction: (...args: unknown[]) =>
    runInTransactionMock(...(args as [() => Promise<unknown>])),
  prisma: {
    company: {
      findMany: (...args: unknown[]) => companyFindMany(...args),
      deleteMany: (...args: unknown[]) => companyDeleteMany(...args),
      update: (...args: unknown[]) => companyUpdate(...args),
      updateMany: (...args: unknown[]) => companyUpdateMany(...args),
    },
    auditLog: { findFirst: (...args: unknown[]) => auditLogFindFirst(...args) },
    contact: {
      findMany: (...args: unknown[]) => contactFindMany(...(args as [])),
      updateMany: (...args: unknown[]) => contactUpdateMany(...args),
    },
    lead: {
      findMany: (...args: unknown[]) => leadFindMany(...(args as [])),
      updateMany: (...args: unknown[]) => leadUpdateMany(...args),
    },
    note: {
      findMany: (...args: unknown[]) => noteFindMany(...(args as [])),
      updateMany: (...args: unknown[]) => noteUpdateMany(...args),
    },
    enrichmentLog: {
      findMany: (...args: unknown[]) => enrichmentLogFindMany(...(args as [])),
      updateMany: (...args: unknown[]) => enrichmentLogUpdateMany(...args),
    },
    attachment: {
      findMany: (...args: unknown[]) => attachmentFindMany(...(args as [])),
      updateMany: (...args: unknown[]) => attachmentUpdateMany(...args),
    },
    crmCommercialDocument: {
      findMany: (...args: unknown[]) => crmCommercialDocumentFindMany(...(args as [])),
      updateMany: (...args: unknown[]) => crmCommercialDocumentUpdateMany(...args),
    },
    copilotoConversation: {
      findMany: (...args: unknown[]) => copilotoConversationFindMany(...(args as [])),
      updateMany: (...args: unknown[]) => copilotoConversationUpdateMany(...args),
    },
    accountRecommendation: {
      deleteMany: (...args: unknown[]) => accountRecommendationDeleteMany(...args),
    },
    accountScore: { deleteMany: (...args: unknown[]) => accountScoreDeleteMany(...args) },
    intelligenceEvidence: {
      deleteMany: (...args: unknown[]) => intelligenceEvidenceDeleteMany(...args),
    },
    accountSignal: { deleteMany: (...args: unknown[]) => accountSignalDeleteMany(...args) },
    decisionMaker: { deleteMany: (...args: unknown[]) => decisionMakerDeleteMany(...args) },
    economicRelationship: {
      deleteMany: (...args: unknown[]) => economicRelationshipDeleteMany(...args),
    },
    accountIntelligenceSnapshot: {
      deleteMany: (...args: unknown[]) => accountIntelligenceSnapshotDeleteMany(...args),
    },
    prospect: {
      findMany: (...args: unknown[]) => prospectFindMany(...(args as [])),
      updateMany: (...args: unknown[]) => prospectUpdateMany(...args),
    },
  },
}));
vi.mock('../../../../lib/logger', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));
vi.mock('../../../../lib/audit/audit.service.js', () => ({
  AuditService: { log: (...args: unknown[]) => auditLog(...args) },
}));

const allDeleteManyMocks = [
  companyDeleteMany,
  accountRecommendationDeleteMany,
  accountScoreDeleteMany,
  intelligenceEvidenceDeleteMany,
  accountSignalDeleteMany,
  decisionMakerDeleteMany,
  economicRelationshipDeleteMany,
  accountIntelligenceSnapshotDeleteMany,
];
for (const mock of allDeleteManyMocks) {
  mock.mockResolvedValue({ count: 0 });
}

const { requestContext } = await import('../../../../lib/async-context.js');
const {
  CompanyDeduplicationService,
  groupDuplicateCompanies,
  planCompanyScalarMerge,
  planCompanyUnmerge,
} = await import('../CompanyDeduplicationService.js');

afterEach(() => {
  vi.clearAllMocks();
  runInTransactionMock.mockImplementation(async (fn: (tx: unknown) => Promise<unknown>) =>
    fn({ $executeRaw: txExecuteRaw }),
  );
  for (const mock of allDeleteManyMocks) {
    mock.mockResolvedValue({ count: 0 });
  }
  for (const mock of [
    contactFindMany,
    leadFindMany,
    noteFindMany,
    enrichmentLogFindMany,
    attachmentFindMany,
    crmCommercialDocumentFindMany,
    copilotoConversationFindMany,
    prospectFindMany,
  ]) {
    mock.mockResolvedValue([]);
  }
  auditLogFindFirst.mockResolvedValue(null);
  companyUpdateMany.mockResolvedValue({ count: 0 });
});

const enriched = (overrides: Record<string, unknown> = {}) => ({
  enrichmentStatus: 'Enriquecido',
  createdAt: new Date('2026-01-01'),
  ...overrides,
});

describe('CompanyDeduplicationService.deduplicate', () => {
  it('retorna merged=0 e não toca no banco quando não há duplicidade', async () => {
    companyFindMany.mockResolvedValue([
      { id: 'c1', legalName: 'A', tradeName: 'A', cnpj: '11111111000111', ...enriched() },
      { id: 'c2', legalName: 'B', tradeName: 'B', cnpj: '22222222000122', ...enriched() },
    ]);

    const service = new CompanyDeduplicationService();
    const result = await service.deduplicate('org-1');

    expect(result).toEqual({
      merged: 0,
      groups: 0,
      groupsProcessed: 0,
      groupsSkippedStale: 0,
      groupsRemaining: 0,
    });
    expect(companyDeleteMany).not.toHaveBeenCalled();
    expect(contactUpdateMany).not.toHaveBeenCalled();
  });

  // FIX-DEDUP-36: organizationId copiado fullwidth/invisível consultava tenant fantasma
  // (preview/merge vazios em silêncio); só-invisível passava como tenant presente.
  it('FIX-DEDUP-36: organizationId fullwidth/invisível casa a forma limpa; só-invisível rejeita sem consultar', async () => {
    companyFindMany.mockResolvedValue([]);
    const service = new CompanyDeduplicationService();

    await service.deduplicate('ｏｒｇ-１\u200b');
    expect(companyFindMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { organizationId: 'org-1', deletedAt: null } }),
    );

    await expect(service.previewDuplicates('\u200b\ufeff')).rejects.toThrow(/organizationId/);
    expect(companyFindMany).toHaveBeenCalledTimes(1);
  });

  it('roda a busca de empresas com o tenantId no requestContext', async () => {
    let tenantIdDuranteBusca: string | undefined;
    companyFindMany.mockImplementation(async () => {
      tenantIdDuranteBusca = requestContext.getStore()?.tenantId;
      return [];
    });

    const service = new CompanyDeduplicationService();
    await service.deduplicate('org-1');

    expect(tenantIdDuranteBusca).toBe('org-1');
  });

  it('agrupa por CNPJ igual e mantém a empresa Enriquecida como sobrevivente', async () => {
    companyFindMany.mockResolvedValue([
      {
        id: 'c-old-not-enriched',
        legalName: 'Acme LTDA',
        tradeName: 'Acme',
        cnpj: '11222333000181',
        enrichmentStatus: 'Pendente',
        createdAt: new Date('2026-01-01'),
      },
      {
        id: 'c-enriched',
        legalName: 'Acme LTDA',
        tradeName: 'Acme',
        cnpj: '11222333000181',
        enrichmentStatus: 'Enriquecido',
        createdAt: new Date('2026-02-01'),
      },
    ]);

    const service = new CompanyDeduplicationService();
    const result = await service.deduplicate('org-1');

    expect(contactUpdateMany).toHaveBeenCalledWith({
      where: { companyId: { in: ['c-old-not-enriched'] }, organizationId: 'org-1' },
      data: { companyId: 'c-enriched' },
    });
    expect(companyDeleteMany).toHaveBeenCalledWith({
      where: { id: { in: ['c-old-not-enriched'] }, organizationId: 'org-1' },
    });
    expect(result).toEqual({
      merged: 1,
      groups: 1,
      groupsProcessed: 1,
      groupsSkippedStale: 0,
      groupsRemaining: 0,
    });
  });

  it('agrupa por nome fantasia igual só quando CNPJ é nulo nas duas', async () => {
    const companies = [
      {
        id: 'c-manual',
        legalName: 'Beta Comércio',
        tradeName: 'Beta',
        cnpj: null,
        ...enriched({ createdAt: new Date('2026-01-01') }),
      },
      {
        id: 'c-bitrix-import',
        legalName: 'Beta Comércio Ltda',
        tradeName: 'beta', // mesma string normalizada (trim + lowercase)
        cnpj: null,
        enrichmentStatus: 'Pendente',
        createdAt: new Date('2026-03-01'),
      },
      {
        id: 'c-unrelated',
        legalName: 'Gamma',
        tradeName: 'Gamma',
        cnpj: null,
        ...enriched(),
      },
    ];
    // Mock respeita o filtro por IDs da revalidação anti-TOCTOU.
    companyFindMany.mockImplementation(async (args: { where?: { id?: { in?: string[] } } }) =>
      args?.where?.id?.in ? companies.filter((c) => args.where!.id!.in!.includes(c.id)) : companies,
    );

    const service = new CompanyDeduplicationService();
    const result = await service.deduplicate('org-1');

    // c-manual já está Enriquecido -> sobrevivente, mesmo sendo mais antigo.
    expect(companyDeleteMany).toHaveBeenCalledWith({
      where: { id: { in: ['c-bitrix-import'] }, organizationId: 'org-1' },
    });
    expect(result).toEqual({
      merged: 1,
      groups: 1,
      groupsProcessed: 1,
      groupsSkippedStale: 0,
      groupsRemaining: 0,
    });
  });

  it('limpa toda a cadeia de Account Intelligence da duplicada ANTES de mover Contact/Lead, e tudo antes do soft-delete', async () => {
    companyFindMany.mockResolvedValue([
      { id: 'survivor', tradeName: 'X', cnpj: '11222333000181', ...enriched() },
      {
        id: 'dup',
        tradeName: 'X',
        cnpj: '11222333000181',
        enrichmentStatus: 'Pendente',
        createdAt: new Date('2026-03-01'),
      },
    ]);

    const service = new CompanyDeduplicationService();
    await service.deduplicate('org-1');

    for (const mock of [
      accountRecommendationDeleteMany,
      accountScoreDeleteMany,
      intelligenceEvidenceDeleteMany,
      accountSignalDeleteMany,
      decisionMakerDeleteMany,
    ]) {
      expect(mock).toHaveBeenCalledWith({
        where: { organizationId: 'org-1', companyId: { in: ['dup'] } },
      });
    }
    expect(economicRelationshipDeleteMany).toHaveBeenCalledWith({
      where: {
        organizationId: 'org-1',
        OR: [{ sourceCompanyId: { in: ['dup'] } }, { targetCompanyId: { in: ['dup'] } }],
      },
    });
    expect(accountIntelligenceSnapshotDeleteMany).toHaveBeenCalledWith({
      where: { organizationId: 'org-1', companyId: { in: ['dup'] } },
    });

    // DecisionMaker precisa sumir ANTES do Contact ser movido (ver doc da classe — FK composta).
    const decisionMakerOrder = decisionMakerDeleteMany.mock.invocationCallOrder[0];
    const contactOrder = contactUpdateMany.mock.invocationCallOrder[0];
    expect(decisionMakerOrder).toBeLessThan(contactOrder);

    // Toda reatribuição/limpeza acontece antes do soft-delete da empresa duplicada.
    const companyDeleteOrder = companyDeleteMany.mock.invocationCallOrder[0];
    expect(contactOrder).toBeLessThan(companyDeleteOrder);
    expect(leadUpdateMany.mock.invocationCallOrder[0]).toBeLessThan(companyDeleteOrder);
  });

  it('reatribui Note e EnrichmentLog sem filtrar por organizationId (não têm essa coluna)', async () => {
    companyFindMany.mockResolvedValue([
      { id: 'survivor', tradeName: 'X', cnpj: '11222333000181', ...enriched() },
      {
        id: 'dup',
        tradeName: 'X',
        cnpj: '11222333000181',
        enrichmentStatus: 'Pendente',
        createdAt: new Date('2026-03-01'),
      },
    ]);

    const service = new CompanyDeduplicationService();
    await service.deduplicate('org-1');

    expect(noteUpdateMany).toHaveBeenCalledWith({
      where: { companyId: { in: ['dup'] }, company: { organizationId: 'org-1' } },
      data: { companyId: 'survivor' },
    });
    expect(enrichmentLogUpdateMany).toHaveBeenCalledWith({
      where: { companyId: { in: ['dup'] }, company: { organizationId: 'org-1' } },
      data: { companyId: 'survivor' },
    });
  });

  it('reatribui Prospect com organizationId explícito (schema atual tem org NOT NULL)', async () => {
    companyFindMany.mockResolvedValue([
      { id: 'survivor', tradeName: 'X', cnpj: '11222333000181', ...enriched() },
      {
        id: 'dup',
        tradeName: 'X',
        cnpj: '11222333000181',
        enrichmentStatus: 'Pendente',
        createdAt: new Date('2026-03-01'),
      },
    ]);

    const service = new CompanyDeduplicationService();
    await service.deduplicate('org-1');

    expect(prospectUpdateMany).toHaveBeenCalledWith({
      where: { companyId: { in: ['dup'] }, organizationId: 'org-1' },
      data: { companyId: 'survivor' },
    });
  });

  it('propaga o erro quando a consulta ao banco falha', async () => {
    companyFindMany.mockRejectedValue(new Error('conexão perdida'));

    const service = new CompanyDeduplicationService();

    await expect(service.deduplicate('org-1')).rejects.toThrow('conexão perdida');
  });
});

describe('CompanyDeduplicationService.previewDuplicates', () => {
  it('é somente leitura — nunca chama updateMany/deleteMany', async () => {
    companyFindMany.mockResolvedValue([
      { id: 'survivor', tradeName: 'X', cnpj: '11222333000181', ...enriched() },
      {
        id: 'dup',
        tradeName: 'X',
        cnpj: '11222333000181',
        enrichmentStatus: 'Pendente',
        createdAt: new Date('2026-03-01'),
      },
    ]);

    const service = new CompanyDeduplicationService();
    const result = await service.previewDuplicates('org-1');

    expect(result.groups).toHaveLength(1);
    expect(result.groups[0]).toMatchObject({
      matchedBy: 'cnpj',
      survivorId: 'survivor',
      duplicateIds: ['dup'],
    });
    expect(companyDeleteMany).not.toHaveBeenCalled();
    expect(contactUpdateMany).not.toHaveBeenCalled();
    expect(decisionMakerDeleteMany).not.toHaveBeenCalled();
  });

  // FIX-DEDUP-45: status de enriquecimento legado/importado em variante
  // (fullwidth/zero-width) não casava 'Enriquecido' no critério cru — a
  // empresa enriquecida perdia a sobrevivência para a pendente mais antiga
  // e o merge destrutivo mantinha o registro pobre.
  it('FIX-DEDUP-45: Enriquecido em variante vence Pendente mais antiga; só-invisível não vence', async () => {
    companyFindMany.mockResolvedValue([
      {
        id: 'pendente-antiga',
        tradeName: 'X',
        cnpj: '11222333000181',
        enrichmentStatus: 'Pendente',
        createdAt: new Date('2025-01-01'),
      },
      {
        id: 'enriquecida-variante',
        tradeName: 'X',
        cnpj: '11222333000181',
        enrichmentStatus: 'Ｅｎｒｉｑｕｅｃｉｄｏ\u200b',
        createdAt: new Date('2026-03-01'),
      },
    ]);
    const service = new CompanyDeduplicationService();
    const result = await service.previewDuplicates('org-1');
    expect(result.groups[0]).toMatchObject({
      survivorId: 'enriquecida-variante',
      duplicateIds: ['pendente-antiga'],
    });

    companyFindMany.mockResolvedValue([
      {
        id: 'pendente-antiga',
        tradeName: 'X',
        cnpj: '11222333000181',
        enrichmentStatus: 'Pendente',
        createdAt: new Date('2025-01-01'),
      },
      {
        id: 'invisivel-nova',
        tradeName: 'X',
        cnpj: '11222333000181',
        enrichmentStatus: '\u200b\ufeff',
        createdAt: new Date('2026-03-01'),
      },
    ]);
    const result2 = await service.previewDuplicates('org-1');
    expect(result2.groups[0].survivorId).toBe('pendente-antiga');
  });

  // FIX-DEDUP-45: createdAt legado como string em variante quebrava o
  // getTime() cru (preview/merge caíam) e data inválida ordenava como NaN.
  it('FIX-DEDUP-45: createdAt string em variante ordena; inválido não é o mais antigo', async () => {
    companyFindMany.mockResolvedValue([
      {
        id: 'nova',
        tradeName: 'X',
        cnpj: '11222333000181',
        enrichmentStatus: 'Pendente',
        createdAt: new Date('2026-03-01'),
      },
      {
        id: 'antiga-variante',
        tradeName: 'X',
        cnpj: '11222333000181',
        enrichmentStatus: 'Pendente',
        createdAt: '２０２５-０１-０１Ｔ００:００:００.０００Ｚ',
      },
    ]);
    const service = new CompanyDeduplicationService();
    const result = await service.previewDuplicates('org-1');
    expect(result.groups[0].survivorId).toBe('antiga-variante');

    companyFindMany.mockResolvedValue([
      {
        id: 'invalida',
        tradeName: 'X',
        cnpj: '11222333000181',
        enrichmentStatus: 'Pendente',
        createdAt: 'não-é-data',
      },
      {
        id: 'valida',
        tradeName: 'X',
        cnpj: '11222333000181',
        enrichmentStatus: 'Pendente',
        createdAt: new Date('2026-03-01'),
      },
    ]);
    const result2 = await service.previewDuplicates('org-1');
    expect(result2.groups[0].survivorId).toBe('valida');
  });
});

describe('FIX-DEDUP-COMPANY-20261215 — atomicidade, escalares e trilha', () => {
  const group = () => [
    {
      id: 'survivor',
      legalName: 'Acme LTDA',
      tradeName: 'Acme',
      cnpj: '11222333000181',
      phones: ['111'],
      emails: [],
      tags: ['a'],
      customFields: { x: 1 },
      website: null,
      city: 'São Paulo',
      bitrixCompanyId: 'B1',
      ...enriched(),
    },
    {
      id: 'dup',
      legalName: 'Acme Outra',
      tradeName: 'Acme',
      cnpj: '11222333000181',
      phones: ['111', '222'],
      emails: ['a@acme.com'],
      tags: ['b'],
      customFields: { x: 2, y: 3 },
      website: 'https://acme.com',
      city: 'Campinas',
      bitrixCompanyId: 'B2',
      enrichmentStatus: 'Pendente',
      createdAt: new Date('2026-03-01'),
    },
  ];

  it('preenche só vazios, une arrays/customFields, registra conflito e grava COMPANY_MERGE', async () => {
    companyFindMany.mockResolvedValue(group());
    const service = new CompanyDeduplicationService();
    const result = await service.deduplicate('org-1');
    expect(result).toEqual({
      merged: 1,
      groups: 1,
      groupsProcessed: 1,
      groupsSkippedStale: 0,
      groupsRemaining: 0,
    });
    // Busca inicial e revalidação filtram soft-deletadas.
    for (const call of companyFindMany.mock.calls) {
      expect(call[0].where.deletedAt).toBeNull();
    }
    expect(companyUpdate).toHaveBeenCalledWith({
      where: { id: 'survivor' },
      data: expect.objectContaining({
        website: 'https://acme.com',
        phones: ['111', '222'],
        emails: ['a@acme.com'],
        tags: ['a', 'b'],
        customFields: { x: 1, y: 3 },
      }),
    });
    const updateData = companyUpdate.mock.calls[0][0].data;
    expect(updateData.city).toBeUndefined();
    expect(updateData.bitrixCompanyId).toBeUndefined();
    expect(auditLog).toHaveBeenCalledTimes(1);
    const audit = auditLog.mock.calls[0][0];
    expect(audit.action).toBe('COMPANY_MERGE');
    expect(audit.entityId).toBe('survivor');
    expect(audit.afterState.duplicateIds).toEqual(['dup']);
    expect(audit.afterState.conflicts.map((c: { field: string }) => c.field)).toEqual(
      expect.arrayContaining(['legalName', 'city', 'bitrixCompanyId', 'customFields.x']),
    );
    expect(audit.afterState.reassignmentCounts).toHaveProperty('prospect');
    expect(audit.afterState.reassignmentCounts).toHaveProperty('decisionMaker');
  });

  it('falha no meio propaga e nunca chega ao soft-delete nem à trilha', async () => {
    companyFindMany.mockResolvedValue(group());
    contactUpdateMany.mockRejectedValueOnce(new Error('falha reatribuição'));
    const service = new CompanyDeduplicationService();
    await expect(service.deduplicate('org-1')).rejects.toThrow('falha reatribuição');
    expect(companyDeleteMany).not.toHaveBeenCalled();
    expect(auditLog).not.toHaveBeenCalled();
  });

  it('grupo que mudou na revalidação é pulado sem apagar nem auditar (anti-TOCTOU)', async () => {
    const [survivor, dup] = group();
    companyFindMany
      .mockResolvedValueOnce([survivor, dup])
      .mockResolvedValueOnce([survivor, { ...dup, cnpj: '99999999000199' }]);
    const service = new CompanyDeduplicationService();
    const result = await service.deduplicate('org-1');
    expect(result).toEqual({
      merged: 0,
      groups: 1,
      groupsProcessed: 0,
      groupsSkippedStale: 1,
      groupsRemaining: 0,
    });
    expect(decisionMakerDeleteMany).not.toHaveBeenCalled();
    expect(companyDeleteMany).not.toHaveBeenCalled();
    expect(auditLog).not.toHaveBeenCalled();
  });
});

describe('FIX-DEDUP-COMPANY-2-20261215 — lock, CNPJ normalizado e agrupamento transitivo', () => {
  it('advisory lock por organização é o primeiro passo da transação do grupo', async () => {
    companyFindMany.mockResolvedValue([
      { id: 'survivor', tradeName: 'X', cnpj: '11222333000181', ...enriched() },
      {
        id: 'dup',
        tradeName: 'X',
        cnpj: '11222333000181',
        enrichmentStatus: 'Pendente',
        createdAt: new Date('2026-03-01'),
      },
    ]);
    const service = new CompanyDeduplicationService();
    await service.deduplicate('org-1');
    expect(txExecuteRaw).toHaveBeenCalledTimes(1);
    const [strings, key] = txExecuteRaw.mock.calls[0] as unknown as [string[], string];
    expect(strings.join('')).toContain('pg_advisory_xact_lock');
    expect(key).toBe('company-dedup:org-1');
    expect(txExecuteRaw.mock.invocationCallOrder[0]).toBeLessThan(
      decisionMakerDeleteMany.mock.invocationCallOrder[0],
    );
  });

  it('CNPJ legado formatado agrupa com o normalizado (só dígitos)', async () => {
    companyFindMany.mockResolvedValue([
      { id: 'survivor', tradeName: 'X', cnpj: '11222333000181', ...enriched() },
      {
        id: 'dup',
        tradeName: 'X',
        cnpj: '11.222.333/0001-81',
        enrichmentStatus: 'Pendente',
        createdAt: new Date('2026-03-01'),
      },
    ]);
    const service = new CompanyDeduplicationService();
    const result = await service.deduplicate('org-1');
    expect(result).toEqual({
      merged: 1,
      groups: 1,
      groupsProcessed: 1,
      groupsSkippedStale: 0,
      groupsRemaining: 0,
    });
    expect(companyDeleteMany).toHaveBeenCalledWith({
      where: { id: { in: ['dup'] }, organizationId: 'org-1' },
    });
  });

  it('empresa sem CNPJ entra no grupo da homônima com CNPJ (matchedBy mixed)', () => {
    const groups = groupDuplicateCompanies([
      { id: 'a', tradeName: 'Beta', cnpj: '11222333000181' },
      { id: 'b', tradeName: 'beta', cnpj: null },
      { id: 'c', tradeName: 'Beta', cnpj: '11.222.333/0001-81' },
    ] as never);
    expect(groups).toHaveLength(1);
    expect(groups[0].matchedBy).toBe('mixed');
    expect(groups[0].companies.map((c) => c.id).sort()).toEqual(['a', 'b', 'c']);
  });

  it('tradeName igual com CNPJs distintos nunca mescla, nem via empresa sem CNPJ', () => {
    const groups = groupDuplicateCompanies([
      { id: 'a', tradeName: 'Beta', cnpj: '11111111000111' },
      { id: 'b', tradeName: 'Beta', cnpj: null },
      { id: 'c', tradeName: 'Beta', cnpj: '22222222000122' },
    ] as never);
    for (const g of groups) {
      const cnpjs = new Set(g.companies.map((c) => c.cnpj).filter(Boolean));
      expect(cnpjs.size).toBeLessThanOrEqual(1);
    }
    expect(groups.flatMap((g) => g.companies.map((c) => c.id))).not.toContain('c');
  });

  it('FIX-DEDUP-20: CNPJ alfanumérico preserva letras — mesmos dígitos, empresas distintas', () => {
    const groups = groupDuplicateCompanies([
      { id: 'a', tradeName: 'Alfa', cnpj: 'AB.123.456/7801-07' },
      { id: 'b', tradeName: 'Alfa', cnpj: 'CD123456780107' },
      { id: 'c', tradeName: 'Alfa', cnpj: 'ab123456780107' },
    ] as never);
    expect(groups).toHaveLength(1);
    expect(groups[0].companies.map((c) => c.id).sort()).toEqual(['a', 'c']);
  });

  it('FIX-DEDUP-20: CNPJ sem zero à esquerda (planilha) casa com o cadastro completo', () => {
    const groups = groupDuplicateCompanies([
      { id: 'a', tradeName: 'Gama', cnpj: '01.234.567/0001-95' },
      { id: 'b', tradeName: 'Gama Filial', cnpj: '1234567000195' },
    ] as never);
    expect(groups).toHaveLength(1);
    expect(groups[0].matchedBy).toBe('cnpj');
    expect(groups[0].companies.map((c) => c.id).sort()).toEqual(['a', 'b']);
  });

  it('FIX-DEDUP-21: tradeName com acento/espaçamento/pontuação divergentes agrupa sem CNPJ', () => {
    const groups = groupDuplicateCompanies([
      { id: 'a', tradeName: 'São Paulo  Logística', cnpj: null },
      { id: 'b', tradeName: 'sao paulo logistica', cnpj: null },
      { id: 'c', tradeName: 'Acme Ltda.', cnpj: null },
      { id: 'd', tradeName: 'ACME LTDA', cnpj: null },
      { id: 'e', tradeName: 'Acme S.A.', cnpj: null },
    ] as never);
    expect(groups).toHaveLength(2);
    const byIds = groups
      .map((g) =>
        g.companies
          .map((c) => c.id)
          .sort()
          .join(','),
      )
      .sort();
    expect(byIds).toEqual(['a,b', 'c,d']);
  });

  it('FIX-DEDUP-24: sigla/iniciais com ponto ou espaço agrupam sem CNPJ', () => {
    const groups = groupDuplicateCompanies([
      { id: 'a', tradeName: 'Acme S.A.', cnpj: null },
      { id: 'b', tradeName: 'ACME SA', cnpj: null },
      { id: 'c', tradeName: 'A.B. Logística', cnpj: null },
      { id: 'd', tradeName: 'AB Logistica', cnpj: null },
      // Sufixo societário segue na chave: SA não vira Ltda.
      { id: 'e', tradeName: 'Acme Ltda.', cnpj: null },
    ] as never);
    const byIds = groups
      .map((g) =>
        g.companies
          .map((c) => c.id)
          .sort()
          .join(','),
      )
      .sort();
    expect(byIds).toEqual(['a,b', 'c,d']);
  });

  it('FIX-DEDUP-31: tradeName fullwidth/NBSP de cópia agrupa sem CNPJ', () => {
    const groups = groupDuplicateCompanies([
      { id: 'a', tradeName: 'Acme Logistica Ltda', cnpj: null },
      { id: 'b', tradeName: 'Ａｃｍｅ　Ｌｏｇｉｓｔｉｃａ　Ｌｔｄａ', cnpj: null },
      { id: 'c', tradeName: 'Beta\u00A0Comercial', cnpj: null },
      { id: 'd', tradeName: 'beta comercial', cnpj: null },
    ] as never);
    const byIds = groups
      .map((g) =>
        g.companies
          .map((c) => c.id)
          .sort()
          .join(','),
      )
      .sort();
    expect(byIds).toEqual(['a,b', 'c,d']);
  });
});

describe('FIX-DEDUP-32 — merge de empresa: valor só-branco/invisível é vazio', () => {
  it('escalar/custom só-branco do sobrevivente é preenchido; doador só-invisível não preenche nem conflita', () => {
    const plan = planCompanyScalarMerge(
      { id: 'a', website: ' \u200B', city: null, customFields: { origem: '\uFEFF' } } as never,
      [
        {
          id: 'b',
          website: 'https://acme.example',
          city: '\u200B\u00AD',
          customFields: { origem: 'feira' },
        },
      ] as never,
    );
    expect(plan.data.website).toBe('https://acme.example');
    expect(plan.data.city).toBeUndefined();
    expect((plan.data.customFields as Record<string, unknown>).origem).toBe('feira');
    expect(plan.conflicts).toEqual([]);
  });
});

describe('FIX-DEDUP-33 — merge de empresa: união de arrays sem variante de cópia', () => {
  it('item só-invisível sai, variante fullwidth/invisível não duplica e o real do doador entra limpo', () => {
    const plan = planCompanyScalarMerge(
      {
        id: 'a',
        phones: ['\u200B\uFEFF'],
        emails: ['ana@empresa.com'],
        tags: ['VIP'],
      } as never,
      [
        {
          id: 'b',
          phones: ['（１１） ９８７６５-４３２１', '(11) 98765-4321'],
          emails: ['ａｎａ＠ｅｍｐｒｅｓａ．ｃｏｍ', ' vendas\u200B@empresa.com '],
          tags: [' vip\u200B ', '\u00AD'],
        },
      ] as never,
    );
    expect(plan.data.phones).toEqual(['(11) 98765-4321']);
    expect(plan.data.emails).toEqual(['ana@empresa.com', 'vendas@empresa.com']);
    // Tags do sobrevivente já estavam limpas: variante do doador não duplica
    // e nada é escrito.
    expect(plan.data.tags).toBeUndefined();
  });
});

describe('FIX-DEDUP-34 — merge de empresa: customFields sem variante de cópia', () => {
  it('chave/valor fullwidth/invisível casa a forma limpa, só-invisível sai e divergente real conflita uma vez', () => {
    const plan = planCompanyScalarMerge(
      {
        id: 'a',
        customFields: {
          ｏｒｉｇｅｍ: 'ｆｅｉｒａ',
          '\u200B\uFEFF': 'fantasma',
          canal: 'direto',
        },
      } as never,
      [
        {
          id: 'b',
          customFields: {
            origem: 'feira',
            'ｃａｎａｌ\u200B': 'parceiro',
            ｓｅｇｍｅｎｔｏ: 'ｌｏｇｉｓｔｉｃａ',
            vazio: '\u00AD',
          },
        },
      ] as never,
    );
    expect(plan.data.customFields).toEqual({
      origem: 'feira',
      canal: 'direto',
      segmento: 'logistica',
    });
    expect(plan.conflicts).toEqual([
      {
        field: 'customFields.canal',
        duplicateId: 'b',
        survivorValue: 'direto',
        duplicateValue: 'parceiro',
      },
    ]);
  });
});

describe('FIX-DEDUP-35 — merge de empresa: escalar sem variante de cópia', () => {
  it('variante fullwidth/invisível casa a forma limpa, doador entra limpo e divergente real conflita uma vez', () => {
    const plan = planCompanyScalarMerge(
      {
        id: 'a',
        website: 'ｈｔｔｐｓ：／／ａｃｍｅ．ｅｘａｍｐｌｅ',
        city: null,
        state: 'ＲＪ',
        legalName: 'Ａｃｍｅ\u200B Ｌｔｄａ',
      } as never,
      [
        {
          id: 'b',
          website: 'https://acme.example',
          city: 'Ｓãｏ\u200B Ｐａｕｌｏ',
          state: 'SP',
          legalName: 'Acme Ltda',
        },
      ] as never,
    );
    // Sobrevivente fullwidth é regravado limpo; doador igual não conflita.
    expect(plan.data.website).toBe('https://acme.example');
    // Doador fullwidth/invisível preenche já limpo (acento preservado).
    expect(plan.data.city).toBe('São Paulo');
    // Divergente real conflita uma vez, com valores limpos na trilha.
    expect(plan.conflicts).toEqual([
      { field: 'state', duplicateId: 'b', survivorValue: 'RJ', duplicateValue: 'SP' },
    ]);
  });
});

describe('FIX-DEDUP-38 — agrupamento de empresa: id/CNPJ fora de formato sem variante de cópia', () => {
  it('CNPJ fora de formato fullwidth preserva identidade: casa a forma limpa e não colide com distinto', () => {
    const groups = groupDuplicateCompanies([
      { id: 'a', tradeName: 'Alfa', cnpj: 'ＡＢ１２３' },
      { id: 'b', tradeName: 'Alfa', cnpj: 'ＣＤ１２３' },
      { id: 'c', tradeName: 'Alfa Filial', cnpj: 'ab123' },
    ] as never);
    expect(groups).toHaveLength(1);
    expect(groups[0].companies.map((c) => c.id).sort()).toEqual(['a', 'c']);
  });

  it('id em variante é o mesmo registro uma vez só, na forma limpa; só-invisível rejeita', () => {
    const groups = groupDuplicateCompanies([
      { id: 'ｃｏ-１', tradeName: 'Beta', cnpj: null },
      { id: 'co-1\u200b', tradeName: 'Beta', cnpj: null },
      { id: 'co-2', tradeName: 'beta', cnpj: null },
    ] as never);
    expect(groups).toHaveLength(1);
    expect(groups[0].companies.map((c) => c.id).sort()).toEqual(['co-1', 'co-2']);
    expect(() =>
      groupDuplicateCompanies([{ id: '\u200b\ufeff', tradeName: 'Beta', cnpj: null }] as never),
    ).toThrow(/id/);
  });

  it('conflito do merge escalar registra duplicateId na forma limpa', () => {
    const plan = planCompanyScalarMerge(
      { id: 'a', state: 'RJ' } as never,
      [{ id: 'ｄｕｐ-１\u200b', state: 'SP' }] as never,
    );
    expect(plan.conflicts).toEqual([
      { field: 'state', duplicateId: 'dup-1', survivorValue: 'RJ', duplicateValue: 'SP' },
    ]);
  });
});

describe('FIX-DEDUP-43 — agrupamento de empresa: placeholder compartilhado sem chave', () => {
  it('CNPJ placeholder repetido não agrupa empresas distintas nem vira guarda', () => {
    const groups = groupDuplicateCompanies([
      { id: 'a', tradeName: 'Alfa', cnpj: '00.000.000/0000-00' },
      { id: 'b', tradeName: 'Beta', cnpj: '00000000000000' },
      { id: 'c', tradeName: 'Gama', cnpj: '11.111.111/1111-11' },
      { id: 'd', tradeName: 'Delta', cnpj: '11111111111111' },
      // CNPJ real igual segue agrupando, mesmo com placeholder no lote.
      { id: 'e', tradeName: 'Epsilon', cnpj: '11.222.333/0001-81' },
      { id: 'f', tradeName: 'Epsilon Filial', cnpj: '11222333000181' },
    ] as never);
    expect(groups).toHaveLength(1);
    expect(groups[0].companies.map((c) => c.id).sort()).toEqual(['e', 'f']);
  });

  it('tradeName placeholder não agrupa empresas distintas sem CNPJ', () => {
    const groups = groupDuplicateCompanies([
      { id: 'a', tradeName: 'Não informado', cnpj: null },
      { id: 'b', tradeName: 'nao-informado', cnpj: null },
      { id: 'c', tradeName: 'Sem nome', cnpj: null },
      { id: 'd', tradeName: 'SEM NOME', cnpj: null },
      { id: 'e', tradeName: 'Desconhecida', cnpj: null },
      { id: 'f', tradeName: 'desconhecida', cnpj: null },
      // Nome real igual segue agrupando.
      { id: 'g', tradeName: 'Acme Logistica', cnpj: null },
      { id: 'h', tradeName: 'acme logistica', cnpj: null },
    ] as never);
    expect(groups).toHaveLength(1);
    expect(groups[0].companies.map((c) => c.id).sort()).toEqual(['g', 'h']);
  });

  it('placeholder de CNPJ não bloqueia homônima com CNPJ real nem o contrário', () => {
    const groups = groupDuplicateCompanies([
      { id: 'a', tradeName: 'Beta', cnpj: '00.000.000/0000-00' },
      { id: 'b', tradeName: 'beta', cnpj: '11.222.333/0001-81' },
      { id: 'c', tradeName: 'Beta', cnpj: '11.222.333/0001-81' },
    ] as never);
    expect(groups).toHaveLength(1);
    expect(groups[0].companies.map((c) => c.id).sort()).toEqual(['a', 'b', 'c']);
  });
});

describe('FIX-DEDUP-9 — varredura de agrupamento com select mínimo', () => {
  it('findGroups não carrega PII/escalares de todas as empresas; merge relê completo sob lock', async () => {
    companyFindMany.mockResolvedValue([
      { id: 'survivor', legalName: 'X', tradeName: 'X', cnpj: '11222333000181', ...enriched() },
      {
        id: 'dup',
        legalName: 'X',
        tradeName: 'X',
        cnpj: '11222333000181',
        enrichmentStatus: 'Pendente',
        createdAt: new Date('2026-03-01'),
      },
    ]);
    await new CompanyDeduplicationService().deduplicate('org-1');
    const [scanCall, revalidationCall] = companyFindMany.mock.calls;
    expect(scanCall[0].where).toEqual({ organizationId: 'org-1', deletedAt: null });
    expect(Object.keys(scanCall[0].select).sort()).toEqual(
      ['cnpj', 'createdAt', 'enrichmentStatus', 'id', 'legalName', 'tradeName'].sort(),
    );
    // Revalidação do grupo continua com select completo (escalares/snapshot).
    expect(revalidationCall[0].select).toHaveProperty('customFields');
    expect(revalidationCall[0].select).toHaveProperty('phones');
  });
});

describe('FIX-CODIGO-6-20261215 — confirmados, teto e IDs na trilha (paridade Lead)', () => {
  const pair = (prefix: string, cnpj: string) => [
    {
      id: `${prefix}-survivor`,
      legalName: 'Acme LTDA',
      tradeName: 'Acme',
      cnpj,
      enrichmentStatus: 'Enriquecido',
      createdAt: new Date('2026-01-01'),
    },
    {
      id: `${prefix}-dup`,
      legalName: 'Acme LTDA',
      tradeName: 'Acme',
      cnpj,
      enrichmentStatus: 'Pendente',
      createdAt: new Date('2026-02-01'),
    },
  ];

  it('confirmedGroups vazio não mescla nem consulta', async () => {
    const result = await new CompanyDeduplicationService().deduplicate('org-1', {
      confirmedGroups: [],
    });
    expect(result.merged).toBe(0);
    expect(companyFindMany).not.toHaveBeenCalled();
  });

  // findGroups lê tudo; mergeGroup relê só os IDs do grupo (anti-TOCTOU).
  const mockCompanies = (companies: Array<Record<string, unknown>>) => {
    companyFindMany.mockImplementation(async (args?: { where?: { id?: { in?: string[] } } }) => {
      const ids = args?.where?.id?.in;
      return ids ? companies.filter((c) => ids.includes(c.id as string)) : companies;
    });
  };
  it('só mescla grupo idêntico ao confirmado; divergente conta stale', async () => {
    mockCompanies([...pair('a', '11222333000181'), ...pair('b', '04252011000110')]);
    const result = await new CompanyDeduplicationService().deduplicate('org-1', {
      confirmedGroups: [
        { survivorId: 'a-survivor', duplicateIds: ['a-dup'] },
        { survivorId: 'b-survivor', duplicateIds: ['b-outro'] },
      ],
    });
    expect(result).toMatchObject({ merged: 1, groupsProcessed: 1, groupsSkippedStale: 1 });
    expect(companyDeleteMany).toHaveBeenCalledTimes(1);
  });

  it('maxGroups limita a rodada e reporta restantes', async () => {
    mockCompanies([...pair('a', '11222333000181'), ...pair('b', '04252011000110')]);
    const result = await new CompanyDeduplicationService().deduplicate('org-1', {
      maxGroups: 1,
    });
    expect(result).toMatchObject({ merged: 1, groups: 1, groupsRemaining: 1 });
  });

  it('trilha COMPANY_MERGE registra reassignedIds', async () => {
    mockCompanies(pair('a', '11222333000181'));
    contactFindMany.mockResolvedValue([{ id: 'contact-1', companyId: 'a-dup' }]);
    await new CompanyDeduplicationService().deduplicate('org-1');
    const audit = auditLog.mock.calls[0][0] as {
      afterState: {
        reassignedIds: Record<string, Record<string, string[]>>;
        reassignedIdsTruncated: boolean;
      };
    };
    expect(audit.afterState.reassignedIds).toEqual({ contact: { 'a-dup': ['contact-1'] } });
    expect(audit.afterState.reassignedIdsTruncated).toBe(false);
  });
});

describe('FIX-CODIGO-8-20261215 — unmerge Company a partir da trilha', () => {
  const mergeDetails = (over: Record<string, unknown> = {}) =>
    JSON.stringify({
      afterState: {
        survivorId: 'a-survivor',
        duplicateIds: ['a-dup'],
        reassignedIds: { contact: { 'a-dup': ['contact-1'] } },
        reassignedIdsTruncated: false,
        ...over,
      },
    });

  it('planCompanyUnmerge rejeita truncada e formato antigo', () => {
    expect(() => planCompanyUnmerge(mergeDetails({ reassignedIdsTruncated: true }))).toThrow(
      /truncada/,
    );
    expect(() =>
      planCompanyUnmerge(mergeDetails({ reassignedIds: { contact: ['contact-1'] } })),
    ).toThrow(/sem IDs por duplicado/);
  });

  it('B1: trilha antiga da main só com reassignmentCounts (sem reassignedIds) rejeita sem escrever', async () => {
    // Formato exato que a main gravava em COMPANY_MERGE (só contagens).
    const oldTrail = JSON.stringify({
      afterState: {
        survivorId: 'a-survivor',
        duplicateIds: ['a-dup'],
        filledFields: [],
        conflicts: [],
        reassignmentCounts: { contact: 4, lead: 2, accountScore: 1 },
      },
    });
    expect(() => planCompanyUnmerge(oldTrail)).toThrow(/trilha antiga sem reassignedIds/);

    auditLogFindFirst.mockResolvedValueOnce({ id: 'audit-1', details: oldTrail });
    await expect(
      new CompanyDeduplicationService().executeCompanyUnmerge('org-1', 'audit-1'),
    ).rejects.toThrow(/trilha antiga sem reassignedIds/);
    expect(contactUpdateMany).not.toHaveBeenCalled();
    expect(companyUpdateMany).not.toHaveBeenCalled();
    expect(auditLog).not.toHaveBeenCalled();
  });

  it('B1: reassignedIds vazio com contagens de relação > 0 é incoerente; só Account Intelligence é legítimo', () => {
    expect(() =>
      planCompanyUnmerge(mergeDetails({ reassignedIds: {}, reassignmentCounts: { contact: 2 } })),
    ).toThrow(/incoerente/);
    // Merge que só limpou Account Intelligence (deleção física, não devolvida)
    // grava {} com contagens de intelligence > 0: plano válido.
    expect(
      planCompanyUnmerge(
        mergeDetails({
          reassignedIds: {},
          reassignmentCounts: { contact: 0, accountScore: 3, decisionMaker: 1 },
        }),
      ).reassignedIds,
    ).toEqual({});
  });

  it('executeCompanyUnmerge devolve, restaura e declara intelligence não restaurada', async () => {
    auditLogFindFirst
      .mockResolvedValueOnce({ id: 'audit-1', details: mergeDetails() })
      .mockResolvedValueOnce(null);
    companyFindMany.mockResolvedValue([
      { id: 'a-survivor', deletedAt: null },
      { id: 'a-dup', deletedAt: new Date('2026-12-15') },
    ]);
    contactUpdateMany.mockResolvedValue({ count: 1 });
    companyUpdateMany.mockResolvedValue({ count: 1 });

    const result = await new CompanyDeduplicationService().executeCompanyUnmerge(
      'org-1',
      'audit-1',
    );

    expect(contactUpdateMany).toHaveBeenCalledWith({
      where: { id: { in: ['contact-1'] }, companyId: 'a-survivor', organizationId: 'org-1' },
      data: { companyId: 'a-dup' },
    });
    expect(companyUpdateMany).toHaveBeenCalledWith({
      where: { id: { in: ['a-dup'] }, organizationId: 'org-1', deletedAt: { not: null } },
      data: { deletedAt: null, deletedBy: null, deleteReason: null },
    });
    expect(result).toMatchObject({
      restoredDuplicateIds: ['a-dup'],
      accountIntelligenceRestored: false,
      scalarReverted: false,
    });
    expect(auditLog.mock.calls[0][0]).toMatchObject({ action: 'COMPANY_UNMERGE' });
  });

  it('aborta se já desfeito', async () => {
    auditLogFindFirst
      .mockResolvedValueOnce({ id: 'audit-1', details: mergeDetails() })
      .mockResolvedValueOnce({ id: 'audit-2' });
    await expect(
      new CompanyDeduplicationService().executeCompanyUnmerge('org-1', 'audit-1'),
    ).rejects.toThrow(/já desfeito/);
    expect(companyUpdateMany).not.toHaveBeenCalled();
  });
});

describe('porte #1127 — adaptações sobre a main (tenant/hardening)', () => {
  const mergeDetails = (over: Record<string, unknown> = {}) =>
    JSON.stringify({
      afterState: {
        survivorId: 'a-survivor',
        duplicateIds: ['a-dup'],
        reassignedIds: { contact: { 'a-dup': ['contact-1'] } },
        reassignedIdsTruncated: false,
        ...over,
      },
    });

  it('unmerge de Note escopa pelo pai sobrevivente (FIX-LEADS-TENANT-5), não só companyId', async () => {
    auditLogFindFirst
      .mockResolvedValueOnce({
        id: 'audit-1',
        details: mergeDetails({ reassignedIds: { note: { 'a-dup': ['note-1'] } } }),
      })
      .mockResolvedValueOnce(null);
    companyFindMany.mockResolvedValue([
      { id: 'a-survivor', deletedAt: null },
      { id: 'a-dup', deletedAt: new Date('2026-12-15') },
    ]);
    noteUpdateMany.mockResolvedValue({ count: 1 });
    companyUpdateMany.mockResolvedValue({ count: 1 });

    await new CompanyDeduplicationService().executeCompanyUnmerge('org-1', 'audit-1');

    expect(noteUpdateMany).toHaveBeenCalledWith({
      where: {
        id: { in: ['note-1'] },
        companyId: 'a-survivor',
        company: { organizationId: 'org-1' },
      },
      data: { companyId: 'a-dup' },
    });
  });

  it('unmerge aborta em relação desconhecida na trilha, sem restaurar nada', async () => {
    auditLogFindFirst.mockResolvedValueOnce({
      id: 'audit-1',
      details: mergeDetails({ reassignedIds: { relacaoNova: { 'a-dup': ['x-1'] } } }),
    });
    await expect(
      new CompanyDeduplicationService().executeCompanyUnmerge('org-1', 'audit-1'),
    ).rejects.toThrow(/relação desconhecida/);
    expect(companyUpdateMany).not.toHaveBeenCalled();
    expect(auditLog).not.toHaveBeenCalled();
  });

  it('planCompanyUnmerge rejeita survivor entre duplicados e IDs fora da trilha', () => {
    expect(() => planCompanyUnmerge(mergeDetails({ duplicateIds: ['a-survivor'] }))).toThrow(
      /incompleta/,
    );
    // R3 (G4 #1445): duplicado repetido rejeita, paridade com o Lead.
    expect(() => planCompanyUnmerge(mergeDetails({ duplicateIds: ['a-dup', 'a-dup'] }))).toThrow(
      /incompleta/,
    );
    expect(() =>
      planCompanyUnmerge(mergeDetails({ reassignedIds: { contact: { outro: ['c-1'] } } })),
    ).toThrow(/incompleta/);
    expect(() =>
      planCompanyUnmerge(mergeDetails({ reassignedIds: { contact: { 'a-dup': [42] } } })),
    ).toThrow(/incompleta/);
  });

  it('executeCompanyUnmerge limpa organizationId de cópia como preview/merge (FIX-DEDUP-36)', async () => {
    auditLogFindFirst
      .mockResolvedValueOnce({ id: 'audit-1', details: mergeDetails() })
      .mockResolvedValueOnce(null);
    companyFindMany.mockResolvedValue([
      { id: 'a-survivor', deletedAt: null },
      { id: 'a-dup', deletedAt: new Date('2026-12-15') },
    ]);
    contactUpdateMany.mockResolvedValue({ count: 1 });
    companyUpdateMany.mockResolvedValue({ count: 1 });

    await new CompanyDeduplicationService().executeCompanyUnmerge('ｏｒｇ-１\u200b', 'audit-1');

    expect(auditLogFindFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ tenantId: 'org-1', action: 'COMPANY_MERGE' }),
      }),
    );
  });

  it('trilha trunca em 5000 IDs com flag (captura para no teto; Note não é lida)', async () => {
    companyFindMany.mockResolvedValue([
      {
        id: 'a-survivor',
        legalName: 'Acme LTDA',
        tradeName: 'Acme',
        cnpj: '11222333000181',
        enrichmentStatus: 'Enriquecido',
        createdAt: new Date('2026-01-01'),
      },
      {
        id: 'a-dup',
        legalName: 'Acme LTDA',
        tradeName: 'Acme',
        cnpj: '11222333000181',
        enrichmentStatus: 'Pendente',
        createdAt: new Date('2026-02-01'),
      },
    ]);
    contactFindMany.mockResolvedValue(
      Array.from({ length: 5001 }, (_, i) => ({ id: `contact-${i}`, companyId: 'a-dup' })),
    );

    await new CompanyDeduplicationService().deduplicate('org-1');

    const audit = auditLog.mock.calls[0][0] as {
      afterState: {
        reassignedIds: Record<string, Record<string, string[]>>;
        reassignedIdsTruncated: boolean;
      };
    };
    expect(audit.afterState.reassignedIdsTruncated).toBe(true);
    expect(audit.afterState.reassignedIds.contact['a-dup']).toHaveLength(5000);
    // contact (1ª relação) já estoura o teto: a captura para de propósito —
    // trilha truncada é rejeitada no unmerge, ler mais IDs seria inútil.
    // A captura de Note com escopo pelo pai é provada no teste seguinte,
    // sem truncamento.
    expect(noteFindMany).not.toHaveBeenCalled();
  });

  it('captura Note com escopo pelo pai na trilha (sem truncamento)', async () => {
    companyFindMany.mockResolvedValue([
      {
        id: 'a-survivor',
        legalName: 'Acme LTDA',
        tradeName: 'Acme',
        cnpj: '11222333000181',
        enrichmentStatus: 'Enriquecido',
        createdAt: new Date('2026-01-01'),
      },
      {
        id: 'a-dup',
        legalName: 'Acme LTDA',
        tradeName: 'Acme',
        cnpj: '11222333000181',
        enrichmentStatus: 'Pendente',
        createdAt: new Date('2026-02-01'),
      },
    ]);
    noteFindMany.mockResolvedValue([{ id: 'note-1', companyId: 'a-dup' }]);

    await new CompanyDeduplicationService().deduplicate('org-1');

    expect(noteFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { companyId: { in: ['a-dup'] }, company: { organizationId: 'org-1' } },
      }),
    );
    const audit = auditLog.mock.calls[0][0] as {
      afterState: {
        reassignedIds: Record<string, Record<string, string[]>>;
        reassignedIdsTruncated: boolean;
      };
    };
    expect(audit.afterState.reassignedIdsTruncated).toBe(false);
    expect(audit.afterState.reassignedIds.note['a-dup']).toEqual(['note-1']);
  });
});
