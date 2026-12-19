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
const contactFindMany = vi.fn(async () => [] as Array<{ id: string }>);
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
    lead: { findMany: async () => [], updateMany: (...args: unknown[]) => leadUpdateMany(...args) },
    note: { findMany: async () => [], updateMany: (...args: unknown[]) => noteUpdateMany(...args) },
    enrichmentLog: {
      findMany: async () => [],
      updateMany: (...args: unknown[]) => enrichmentLogUpdateMany(...args),
    },
    attachment: {
      findMany: async () => [],
      updateMany: (...args: unknown[]) => attachmentUpdateMany(...args),
    },
    crmCommercialDocument: {
      findMany: async () => [],
      updateMany: (...args: unknown[]) => crmCommercialDocumentUpdateMany(...args),
    },
    copilotoConversation: {
      findMany: async () => [],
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
      findMany: async () => [],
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
const { CompanyDeduplicationService, groupDuplicateCompanies, planCompanyUnmerge } =
  await import('../CompanyDeduplicationService.js');

afterEach(() => {
  vi.clearAllMocks();
  runInTransactionMock.mockImplementation(async (fn: (tx: unknown) => Promise<unknown>) =>
    fn({ $executeRaw: txExecuteRaw }),
  );
  for (const mock of allDeleteManyMocks) {
    mock.mockResolvedValue({ count: 0 });
  }
  contactFindMany.mockResolvedValue([]);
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
      where: { companyId: { in: ['dup'] } },
      data: { companyId: 'survivor' },
    });
    expect(enrichmentLogUpdateMany).toHaveBeenCalledWith({
      where: { companyId: { in: ['dup'] } },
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
      where: { id: { in: ['a-dup'] }, organizationId: 'org-1' },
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

describe('preview Company — teto de exibição (paridade Lead FIX-CODIGO-9)', () => {
  it('corta no maxGroups e reporta total/restantes', async () => {
    const companies = [1, 2, 3].flatMap((n) => [
      {
        id: `s${n}`,
        tradeName: `Empresa ${n}`,
        cnpj: `1122233300018${n}`,
        enrichmentStatus: 'Enriquecido',
        createdAt: new Date('2026-01-01'),
      },
      {
        id: `d${n}`,
        tradeName: `Empresa ${n}`,
        cnpj: `1122233300018${n}`,
        enrichmentStatus: 'Pendente',
        createdAt: new Date('2026-02-01'),
      },
    ]);
    companyFindMany.mockResolvedValue(companies);
    const result = await new CompanyDeduplicationService().previewDuplicates('org-1', {
      maxGroups: 2,
    });
    expect(result.groups).toHaveLength(2);
    expect(result.totalGroups).toBe(3);
    expect(result.groupsRemaining).toBe(1);
    expect(companyDeleteMany).not.toHaveBeenCalled();
  });
});

describe('FIX-DEDUP-9 — varredura de agrupamento com select mínimo', () => {
  it('findGroups não carrega PII/escalares de todas as empresas; merge relê completo sob lock', async () => {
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
    await new CompanyDeduplicationService().deduplicate('org-1');
    const [scanCall, revalidationCall] = companyFindMany.mock.calls;
    expect(Object.keys(scanCall[0].select).sort()).toEqual(
      ['cnpj', 'createdAt', 'enrichmentStatus', 'id', 'legalName', 'tradeName'].sort(),
    );
    // Revalidação do grupo continua com select completo (escalares/snapshot).
    expect(revalidationCall[0].select).toHaveProperty('customFields');
    expect(revalidationCall[0].select).toHaveProperty('phones');
  });
});
