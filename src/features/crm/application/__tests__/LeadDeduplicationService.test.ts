import { afterEach, describe, expect, it, vi } from 'vitest';

/**
 * `LeadDeduplicationService.deduplicateByEmail` mescla leads duplicados do mesmo contato mantendo
 * o de MAIOR valor comercial (`orderBy: { amount: 'desc' }`) e removendo os demais — comportamento
 * destrutivo real, por isso vale travar com teste mesmo sem nenhum caller ainda wireado no app
 * hoje (busca por uso confirma que a classe não é referenciada em nenhuma rota/controller/worker
 * além deste arquivo — não é escopo desta rodada religar isso).
 *
 * CRM-002 (auditoria de débito técnico): esta suíte foi reescrita porque o serviço deixou de usar
 * um `new PrismaClient()` cru e passou a usar o singleton compartilhado (`src/lib/prisma.ts`)
 * dentro de `requestContext.run({ tenantId })` — o mesmo padrão de mock já usado por
 * `stagnation-scanner.service.test.ts` (mocka `lib/prisma.js`, usa o `requestContext` REAL para
 * poder inspecionar `getStore()` durante as chamadas). Os testes abaixo cobrem especificamente o
 * que o bug antigo quebrava: (a) toda query roda com o tenantId certo no contexto (prova que a
 * RLS real seria respeitada, não contornada por um client cru), e (b) o "delete" dos duplicados
 * não é mais um hard-delete que destrói dado dependente — Note/Activity/TimelineEvent são
 * reatribuídos para o lead sobrevivente ANTES do soft-delete dos duplicados, nunca descartados.
 */
const leadGroupBy = vi.fn();
const leadFindMany = vi.fn();
const leadDeleteMany = vi.fn();
const leadUpdate = vi.fn();
const auditLog = vi.fn();
const auditLogFindFirst = vi.fn();
const leadUpdateMany = vi.fn();
const txExecuteRaw = vi.fn(async () => 1);
const runInTransactionMock = vi.fn(
  async (fn: (tx: { $executeRaw: typeof txExecuteRaw }) => Promise<unknown>) =>
    fn({ $executeRaw: txExecuteRaw }),
);
const noteUpdateMany = vi.fn();
const timelineEventUpdateMany = vi.fn();
const activityUpdateMany = vi.fn();

// CRM-002/003 (merge completo, Onda CRM/RevOps): as ~19 relações restantes reatribuídas antes do
// soft-delete — um objeto por model, todas resolvendo `{count: 0}` por padrão (o teste principal
// abaixo confere algumas por nome; as demais só precisam existir pra não quebrar a chamada real).
const REMAINING_LEAD_RELATION_MODELS = [
  'attachment',
  'leadStageHistory',
  'leadFieldChange',
  'crmDealItem',
  'crmCommercialDocument',
  'callSuppression',
  'whatsAppMessage',
  'conversationSignal',
  'copilotoConversation',
  'copilotoDealHealthSnapshot',
  'bitrixSyncLog',
  'voiceCallLog',
  'optOutRecord',
  'prospect',
  'mesaTratamentoTreatment',
  'cadenceRun',
  'emailMessage',
  'cadenceCalendarEvent',
  'dealClosureEvent',
  // FIX-DEDUP-RESIDUO-20261215: as 10 relações com leadId que faltavam na lista de 22.
  'agentMemory',
  'multichannelCadenceEnrollment',
  'externalCrmSyncLog',
  'birthub360CallResult',
  'callAttempt',
  'leadTouchpoint',
  'publicLeadConsent',
  'flywheelApproachRecord',
  'rebalanceApproval',
  'flywheelFewShotExample',
] as const;
type UpdateManyMock = ReturnType<typeof vi.fn<(...args: unknown[]) => unknown>>;
const remainingUpdateManyMocks = Object.fromEntries(
  REMAINING_LEAD_RELATION_MODELS.map((model) => [model, vi.fn<(...args: unknown[]) => unknown>()]),
) as Record<(typeof REMAINING_LEAD_RELATION_MODELS)[number], UpdateManyMock>;
// FIX-CODIGO-5-20261215: findMany por relação para registrar IDs reatribuídos na trilha.
const noteFindMany = vi.fn<(...args: unknown[]) => unknown>(async () => []);
const remainingFindManyMocks = Object.fromEntries(
  REMAINING_LEAD_RELATION_MODELS.map((model) => [
    model,
    vi.fn<(...args: unknown[]) => unknown>(async () => []),
  ]),
) as Record<(typeof REMAINING_LEAD_RELATION_MODELS)[number], UpdateManyMock>;

vi.mock('../../../../lib/prisma.js', () => ({
  // FIX-DEDUP-JADE-20261215: no código real `runInTransaction` abre a transação e roteia
  // toda operação do client estendido para ela (rollback do grupo inteiro em caso de falha).
  // Aqui o mock só executa o callback — a atomicidade real exige Postgres (integração).
  runInTransaction: (...args: unknown[]) =>
    runInTransactionMock(
      ...(args as [(tx: { $executeRaw: typeof txExecuteRaw }) => Promise<unknown>]),
    ),
  prisma: {
    lead: {
      groupBy: (...args: unknown[]) => leadGroupBy(...args),
      findMany: (...args: unknown[]) => leadFindMany(...args),
      deleteMany: (...args: unknown[]) => leadDeleteMany(...args),
      update: (...args: unknown[]) => leadUpdate(...args),
      updateMany: (...args: unknown[]) => leadUpdateMany(...args),
    },
    auditLog: { findFirst: (...args: unknown[]) => auditLogFindFirst(...args) },
    note: {
      updateMany: (...args: unknown[]) => noteUpdateMany(...args),
      findMany: (...args: unknown[]) => noteFindMany(...args),
    },
    timelineEvent: {
      updateMany: (...args: unknown[]) => timelineEventUpdateMany(...args),
      findMany: async () => [],
    },
    activity: {
      updateMany: (...args: unknown[]) => activityUpdateMany(...args),
      findMany: async () => [],
    },
    ...Object.fromEntries(
      REMAINING_LEAD_RELATION_MODELS.map((model) => [
        model,
        {
          updateMany: (...args: unknown[]) => remainingUpdateManyMocks[model](...args),
          findMany: (...args: unknown[]) => remainingFindManyMocks[model](...args),
        },
      ]),
    ),
  },
}));
vi.mock('../../../../lib/logger', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));
vi.mock('../../../../lib/audit/audit.service.js', () => ({
  AuditService: { log: (...args: unknown[]) => auditLog(...args) },
}));

const { requestContext } = await import('../../../../lib/async-context.js');
const { LeadDeduplicationService, planLeadScalarMerge, planLeadUnmerge } =
  await import('../LeadDeduplicationService.js');

afterEach(() => {
  vi.clearAllMocks();
  // clearAllMocks não remove implementação: o teste de falha deixa mockRejectedValue
  // em timelineEventUpdateMany, que vazaria para os testes seguintes.
  timelineEventUpdateMany.mockResolvedValue({ count: 0 });
  noteFindMany.mockResolvedValue([]);
  auditLogFindFirst.mockResolvedValue(null);
  leadUpdateMany.mockResolvedValue({ count: 0 });
  for (const mock of Object.values(remainingFindManyMocks)) mock.mockResolvedValue([]);
  runInTransactionMock.mockImplementation(
    async (fn: (tx: { $executeRaw: typeof txExecuteRaw }) => Promise<unknown>) =>
      fn({ $executeRaw: txExecuteRaw }),
  );
});

describe('LeadDeduplicationService.deduplicateByEmail', () => {
  it('retorna merged=0 e não toca no banco quando não há grupos duplicados', async () => {
    leadGroupBy.mockResolvedValue([]);

    const service = new LeadDeduplicationService();
    const result = await service.deduplicateByEmail('org-1');

    expect(result).toEqual({
      merged: 0,
      groupsProcessed: 0,
      groupsSkippedStale: 0,
      groupsRemaining: 0,
    });
    expect(leadFindMany).not.toHaveBeenCalled();
    expect(leadDeleteMany).not.toHaveBeenCalled();
  });

  it('roda a query de agrupamento com o tenantId da organização setado no requestContext (RLS real seria respeitada)', async () => {
    let tenantIdDuranteBusca: string | undefined;
    leadGroupBy.mockImplementation(async () => {
      tenantIdDuranteBusca = requestContext.getStore()?.tenantId;
      return [];
    });

    const service = new LeadDeduplicationService();
    await service.deduplicateByEmail('org-1');

    expect(tenantIdDuranteBusca).toBe('org-1');
  });

  it('mantém o lead de maior valor (primeiro da lista ordenada por amount desc), reatribui notes/activities/timeline pro sobrevivente e só então soft-deleta os outros', async () => {
    leadGroupBy.mockResolvedValue([{ contactId: 'contact-1' }]);
    leadFindMany.mockResolvedValue([
      { id: 'lead-high-value', amount: 5000 },
      { id: 'lead-mid-value', amount: 2000 },
      { id: 'lead-low-value', amount: 100 },
    ]);
    leadDeleteMany.mockResolvedValue({ count: 2 });

    const service = new LeadDeduplicationService();
    const result = await service.deduplicateByEmail('org-1');

    expect(leadFindMany).toHaveBeenCalledWith({
      where: { organizationId: 'org-1', contactId: 'contact-1', deletedAt: null },
      orderBy: { amount: 'desc' },
    });

    // Dado dependente (notas, atividades, timeline) é reatribuído pro lead sobrevivente, não
    // destruído junto com os leads duplicados (comportamento do bug antigo, via hard cascade
    // delete).
    expect(noteUpdateMany).toHaveBeenCalledWith({
      where: { leadId: { in: ['lead-mid-value', 'lead-low-value'] } },
      data: { leadId: 'lead-high-value' },
    });
    expect(timelineEventUpdateMany).toHaveBeenCalledWith({
      where: { leadId: { in: ['lead-mid-value', 'lead-low-value'] } },
      data: { leadId: 'lead-high-value' },
    });
    expect(activityUpdateMany).toHaveBeenCalledWith({
      where: { leadId: { in: ['lead-mid-value', 'lead-low-value'] }, organizationId: 'org-1' },
      data: { leadId: 'lead-high-value' },
    });

    // Merge completo (CRM-002/003): as ~19 relações restantes também são reatribuídas, não só
    // notes/activities/timeline — confere uma amostra representativa (schema/DB, comunicação,
    // fechamento de negócio) pra não deixar a lista degradar silenciosamente se alguém remover
    // uma chamada por engano.
    for (const model of [
      'leadStageHistory',
      'crmDealItem',
      'cadenceRun',
      'dealClosureEvent',
      'attachment',
    ] as const) {
      expect(remainingUpdateManyMocks[model]).toHaveBeenCalledWith({
        where: { leadId: { in: ['lead-mid-value', 'lead-low-value'] }, organizationId: 'org-1' },
        data: { leadId: 'lead-high-value' },
      });
    }
    // As 29 relações restantes foram todas chamadas (nenhuma esquecida silenciosamente).
    for (const mock of Object.values(remainingUpdateManyMocks)) {
      expect(mock).toHaveBeenCalledTimes(1);
    }

    // FIX-DEDUP-RESIDUO-20261215: amostra das 10 relações incluídas — com organizationId
    // quando o model tem a coluna; CallAttempt não tem (tenant via leadId/RLS).
    for (const model of [
      'agentMemory',
      'multichannelCadenceEnrollment',
      'externalCrmSyncLog',
      'birthub360CallResult',
      'leadTouchpoint',
      'publicLeadConsent',
      'flywheelApproachRecord',
      'rebalanceApproval',
      'flywheelFewShotExample',
    ] as const) {
      expect(remainingUpdateManyMocks[model]).toHaveBeenCalledWith({
        where: { leadId: { in: ['lead-mid-value', 'lead-low-value'] }, organizationId: 'org-1' },
        data: { leadId: 'lead-high-value' },
      });
    }
    expect(remainingUpdateManyMocks.callAttempt).toHaveBeenCalledWith({
      where: { leadId: { in: ['lead-mid-value', 'lead-low-value'] } },
      data: { leadId: 'lead-high-value' },
    });

    // A reatribuição do dado dependente acontece ANTES do delete dos leads duplicados — senão a
    // policy de RLS de Note/TimelineEvent (que resolve o tenant via join com Lead) já não
    // enxergaria mais o lead de origem depois do soft-delete.
    const noteOrder = noteUpdateMany.mock.invocationCallOrder[0];
    const lastReassignOrder = Math.max(
      ...Object.values(remainingUpdateManyMocks).map((m) => m.mock.invocationCallOrder[0]),
    );
    const deleteOrder = leadDeleteMany.mock.invocationCallOrder[0];
    expect(noteOrder).toBeLessThan(deleteOrder);
    expect(lastReassignOrder).toBeLessThan(deleteOrder);

    expect(leadDeleteMany).toHaveBeenCalledWith({
      where: { id: { in: ['lead-mid-value', 'lead-low-value'] }, organizationId: 'org-1' },
    });
    expect(result).toEqual({
      merged: 2,
      groupsProcessed: 1,
      groupsSkippedStale: 0,
      groupsRemaining: 0,
    });
  });

  it('soma o mergedCount de vários grupos de contato duplicados', async () => {
    leadGroupBy.mockResolvedValue([{ contactId: 'contact-1' }, { contactId: 'contact-2' }]);
    const grupoA = [
      { id: 'a1', amount: 10 },
      { id: 'a2', amount: 5 },
    ];
    const grupoB = [
      { id: 'b1', amount: 30 },
      { id: 'b2', amount: 20 },
      { id: 'b3', amount: 10 },
    ];
    // 2 chamadas por grupo: leitura inicial + revalidação anti-TOCTOU dentro da transação.
    leadFindMany
      .mockResolvedValueOnce(grupoA)
      .mockResolvedValueOnce(grupoA)
      .mockResolvedValueOnce(grupoB)
      .mockResolvedValueOnce(grupoB);
    leadDeleteMany.mockResolvedValue({ count: 1 });

    const service = new LeadDeduplicationService();
    const result = await service.deduplicateByEmail('org-1');

    expect(result).toEqual({
      merged: 1 + 2,
      groupsProcessed: 2,
      groupsSkippedStale: 0,
      groupsRemaining: 0,
    });
  });

  it('pula defensivamente um grupo sem contactId em vez de quebrar', async () => {
    leadGroupBy.mockResolvedValue([{ contactId: null }]);

    const service = new LeadDeduplicationService();
    const result = await service.deduplicateByEmail('org-1');

    expect(leadFindMany).not.toHaveBeenCalled();
    expect(result).toEqual({
      merged: 0,
      groupsProcessed: 0,
      groupsSkippedStale: 0,
      groupsRemaining: 0,
    });
  });

  it('não apaga nada se, ao buscar de novo, sobrar só 1 lead para o contato (condição de corrida)', async () => {
    leadGroupBy.mockResolvedValue([{ contactId: 'contact-1' }]);
    leadFindMany.mockResolvedValue([{ id: 'lead-only', amount: 10 }]);

    const service = new LeadDeduplicationService();
    const result = await service.deduplicateByEmail('org-1');

    expect(leadDeleteMany).not.toHaveBeenCalled();
    expect(noteUpdateMany).not.toHaveBeenCalled();
    expect(result).toEqual({
      merged: 0,
      groupsProcessed: 0,
      groupsSkippedStale: 0,
      groupsRemaining: 0,
    });
  });

  it('propaga o erro quando a consulta ao banco falha (não mascara a falha como sucesso parcial)', async () => {
    leadGroupBy.mockRejectedValue(new Error('conexão perdida'));

    const service = new LeadDeduplicationService();

    await expect(service.deduplicateByEmail('org-1')).rejects.toThrow('conexão perdida');
  });
});

describe('LeadDeduplicationService.previewDuplicates', () => {
  it('é somente leitura — nunca chama updateMany/deleteMany', async () => {
    leadGroupBy.mockResolvedValue([{ contactId: 'contact-1' }]);
    leadFindMany.mockResolvedValue([
      {
        id: 'lead-high-value',
        title: 'Negócio A',
        amount: 5000,
        currency: 'BRL',
        status: 'Lead_Recebido',
        createdAt: new Date('2026-01-01'),
      },
      {
        id: 'lead-low-value',
        title: 'Negócio A (dup)',
        amount: 100,
        currency: 'BRL',
        status: 'Lead_Recebido',
        createdAt: new Date('2026-01-02'),
      },
    ]);

    const service = new LeadDeduplicationService();
    const result = await service.previewDuplicates('org-1');

    expect(result.groups).toEqual([
      {
        contactId: 'contact-1',
        survivorId: 'lead-high-value',
        duplicateIds: ['lead-low-value'],
        leads: [
          {
            id: 'lead-high-value',
            title: 'Negócio A',
            amount: 5000,
            currency: 'BRL',
            status: 'Lead_Recebido',
            createdAt: new Date('2026-01-01'),
          },
          {
            id: 'lead-low-value',
            title: 'Negócio A (dup)',
            amount: 100,
            currency: 'BRL',
            status: 'Lead_Recebido',
            createdAt: new Date('2026-01-02'),
          },
        ],
      },
    ]);
    expect(leadDeleteMany).not.toHaveBeenCalled();
    expect(noteUpdateMany).not.toHaveBeenCalled();
  });

  it('não inclui grupos onde só sobrou 1 lead ao reconsultar', async () => {
    leadGroupBy.mockResolvedValue([{ contactId: 'contact-1' }]);
    leadFindMany.mockResolvedValue([{ id: 'lead-only', amount: 10 }]);

    const service = new LeadDeduplicationService();
    const result = await service.previewDuplicates('org-1');

    expect(result.groups).toEqual([]);
  });
});

describe('FIX-DEDUP-JADE-20261215 — atomicidade, escalares e auditoria do merge', () => {
  it('preenche só campos vazios do sobrevivente, une tags/customFields, não sobrescreve conflito e grava LEAD_MERGE com ator e snapshot', async () => {
    leadGroupBy.mockResolvedValue([{ contactId: 'contact-1' }]);
    leadFindMany.mockResolvedValue([
      {
        id: 'survivor',
        amount: 5000,
        currency: 'BRL',
        title: null,
        owner: 'ana',
        status: 'Lead_Recebido',
        tags: ['a'],
        customFields: { origem: 'site' },
      },
      {
        id: 'dup-1',
        amount: 100,
        currency: 'BRL',
        title: 'Título do duplicado',
        owner: 'bruno',
        status: 'Qualificado',
        tags: ['a', 'b'],
        customFields: { origem: 'indicacao', segmento: 'transporte' },
      },
    ]);
    noteUpdateMany.mockResolvedValue({ count: 3 });
    leadDeleteMany.mockResolvedValue({ count: 1 });
    auditLog.mockResolvedValue(undefined);

    const service = new LeadDeduplicationService();
    const result = await requestContext.run(
      { tenantId: 'org-1', userId: 'user-42', role: 'ADMIN' },
      () => service.deduplicateByEmail('org-1'),
    );

    expect(result).toEqual({
      merged: 1,
      groupsProcessed: 1,
      groupsSkippedStale: 0,
      groupsRemaining: 0,
    });
    // Grupo inteiro dentro de uma transação (rollback em falha — prova real é integração PG).
    expect(runInTransactionMock).toHaveBeenCalledTimes(1);
    expect(runInTransactionMock.mock.calls[0][1]).toEqual({ organizationId: 'org-1' });

    // Escalar vazio preenchido; owner preenchido NÃO sobrescrito; tags unidas;
    // customFields completado por chave ausente sem trocar a existente.
    expect(leadUpdate).toHaveBeenCalledWith({
      where: { id: 'survivor' },
      data: {
        title: 'Título do duplicado',
        tags: ['a', 'b'],
        customFields: { origem: 'site', segmento: 'transporte' },
      },
    });

    // Trilha completa na mesma transação, com ator preservado do contexto.
    expect(auditLog).toHaveBeenCalledTimes(1);
    const auditArg = auditLog.mock.calls[0][0] as Record<string, any>;
    expect(auditArg.action).toBe('LEAD_MERGE');
    expect(auditArg.entity).toBe('Lead');
    expect(auditArg.entityId).toBe('survivor');
    expect(auditArg.actorId).toBe('user-42');
    expect(auditArg.tenantId).toBe('org-1');
    expect(auditArg.beforeState.contactId).toBe('contact-1');
    expect(auditArg.beforeState.duplicates).toEqual([
      expect.objectContaining({ id: 'dup-1', title: 'Título do duplicado', owner: 'bruno' }),
    ]);
    expect(auditArg.afterState.duplicateIds).toEqual(['dup-1']);
    expect(auditArg.afterState.filledFields).toEqual(
      expect.arrayContaining(['title', 'tags', 'customFields']),
    );
    expect(auditArg.afterState.reassignmentCounts.note).toBe(3);
    const conflictFields = (auditArg.afterState.conflicts as Array<{ field: string }>).map(
      (c) => c.field,
    );
    expect(conflictFields).toEqual(
      expect.arrayContaining(['owner', 'status', 'customFields.origem']),
    );

    // Auditoria depois do soft-delete e ainda dentro do callback transacional:
    // se ela falhar, o rollback desfaz o merge inteiro.
    expect(leadDeleteMany.mock.invocationCallOrder[0]).toBeLessThan(
      auditLog.mock.invocationCallOrder[0],
    );
  });

  it('falha no meio das reatribuições propaga e nunca chega ao soft-delete nem à trilha (grupo não mescla parcial)', async () => {
    leadGroupBy.mockResolvedValue([{ contactId: 'contact-1' }]);
    leadFindMany.mockResolvedValue([
      { id: 'survivor', amount: 10 },
      { id: 'dup-1', amount: 5 },
    ]);
    noteUpdateMany.mockResolvedValue({ count: 1 });
    timelineEventUpdateMany.mockRejectedValue(new Error('falha na reatribuição'));

    const service = new LeadDeduplicationService();
    await expect(service.deduplicateByEmail('org-1')).rejects.toThrow('falha na reatribuição');

    expect(leadDeleteMany).not.toHaveBeenCalled();
    expect(auditLog).not.toHaveBeenCalled();
    expect(leadUpdate).not.toHaveBeenCalled();
  });

  it('preserva userId/role do contexto durante as queries (ator não se perde no merge)', async () => {
    let storeDuranteBusca: { tenantId?: string; userId?: string } | undefined;
    leadGroupBy.mockImplementation(async () => {
      storeDuranteBusca = requestContext.getStore();
      return [];
    });

    const service = new LeadDeduplicationService();
    await requestContext.run({ tenantId: 'org-1', userId: 'user-42', role: 'ADMIN' }, () =>
      service.deduplicateByEmail('org-1'),
    );

    expect(storeDuranteBusca?.tenantId).toBe('org-1');
    expect(storeDuranteBusca?.userId).toBe('user-42');
  });

  it('planLeadScalarMerge: amount vazio só preenche na mesma moeda; bitrixLeadId nunca é copiado', () => {
    const mesmaMoeda = planLeadScalarMerge(
      { id: 's', amount: null, currency: 'BRL', bitrixLeadId: null },
      [{ id: 'd', amount: 900, currency: 'BRL', bitrixLeadId: '123' }],
    );
    expect(mesmaMoeda.data).toEqual({ amount: 900 });
    expect(mesmaMoeda.conflicts.map((c) => c.field)).toContain('bitrixLeadId');

    const moedaDiferente = planLeadScalarMerge({ id: 's', amount: null, currency: 'BRL' }, [
      { id: 'd', amount: 900, currency: 'USD' },
    ]);
    expect(moedaDiferente.data).toEqual({});
    expect(moedaDiferente.conflicts.map((c) => c.field)).toEqual(
      expect.arrayContaining(['amount', 'currency']),
    );
  });
});

describe('FIX-DEDUP-RESIDUO-20261215 — cobertura de relações leadId no schema', () => {
  it('toda relação com leadId no schema está na lista de reatribuição e nenhuma tem unique envolvendo leadId', async () => {
    const { readFileSync } = await import('node:fs');
    const { join } = await import('node:path');
    const schema = readFileSync(join(process.cwd(), 'prisma/schema.prisma'), 'utf8');
    const camel = (name: string) =>
      name === 'WhatsAppMessage' ? 'whatsAppMessage' : name[0].toLowerCase() + name.slice(1);
    const withLeadId: string[] = [];
    for (const match of schema.matchAll(/^model (\w+) \{([\s\S]*?)^\}/gm)) {
      const [, model, body] = match;
      if (!/^\s*leadId\b/m.test(body)) continue;
      withLeadId.push(camel(model));
      // Unique envolvendo leadId faria o updateMany em lote colidir com o sobrevivente.
      for (const unique of body.matchAll(/@@unique\(\[([^\]]+)\]\)/g)) {
        expect(unique[1], `${model} @@unique`).not.toContain('leadId');
      }
      expect(body, `${model} leadId @unique`).not.toMatch(/^\s*leadId\b.*@unique/m);
    }
    const covered = ['note', 'timelineEvent', 'activity', ...REMAINING_LEAD_RELATION_MODELS].sort();
    expect(withLeadId.sort()).toEqual(covered);
    expect(withLeadId).toHaveLength(32);
  });
});

describe('FIX-CODIGO-2-20261215 — deletedAt explícito, lock por org e revalidação anti-TOCTOU', () => {
  it('groupBy e findMany de merge e preview filtram deletedAt: null explicitamente', async () => {
    leadGroupBy.mockResolvedValue([{ contactId: 'contact-1' }]);
    leadFindMany.mockResolvedValue([
      { id: 'survivor', amount: 10 },
      { id: 'dup-1', amount: 5 },
    ]);
    leadDeleteMany.mockResolvedValue({ count: 1 });

    const service = new LeadDeduplicationService();
    await service.deduplicateByEmail('org-1');
    await service.previewDuplicates('org-1');

    for (const call of leadGroupBy.mock.calls) {
      expect((call[0] as { where: Record<string, unknown> }).where.deletedAt).toBeNull();
    }
    for (const call of leadFindMany.mock.calls) {
      expect((call[0] as { where: Record<string, unknown> }).where.deletedAt).toBeNull();
    }
  });

  it('adquire advisory lock transacional por organização antes de reatribuir', async () => {
    leadGroupBy.mockResolvedValue([{ contactId: 'contact-1' }]);
    leadFindMany.mockResolvedValue([
      { id: 'survivor', amount: 10 },
      { id: 'dup-1', amount: 5 },
    ]);
    leadDeleteMany.mockResolvedValue({ count: 1 });

    const service = new LeadDeduplicationService();
    await service.deduplicateByEmail('org-1');

    expect(txExecuteRaw).toHaveBeenCalledTimes(1);
    const [strings, key] = txExecuteRaw.mock.calls[0] as unknown as [string[], string];
    expect(strings.join('?')).toContain('pg_advisory_xact_lock');
    expect(key).toBe('lead-dedup:org-1');
    expect(txExecuteRaw.mock.invocationCallOrder[0]).toBeLessThan(
      noteUpdateMany.mock.invocationCallOrder[0],
    );
  });

  it('grupo que mudou entre leitura e transação (TOCTOU) é pulado sem reatribuir, deletar ou auditar', async () => {
    leadGroupBy.mockResolvedValue([{ contactId: 'contact-1' }]);
    leadFindMany
      .mockResolvedValueOnce([
        { id: 'survivor', amount: 10 },
        { id: 'dup-1', amount: 5 },
      ])
      // Revalidação: duplicado foi soft-deletado/mesclado por outra rodada no meio.
      .mockResolvedValueOnce([{ id: 'survivor', amount: 10 }]);

    const service = new LeadDeduplicationService();
    const result = await service.deduplicateByEmail('org-1');

    expect(result).toEqual({
      merged: 0,
      groupsProcessed: 0,
      groupsSkippedStale: 1,
      groupsRemaining: 0,
    });
    expect(noteUpdateMany).not.toHaveBeenCalled();
    expect(leadDeleteMany).not.toHaveBeenCalled();
    expect(auditLog).not.toHaveBeenCalled();
    expect(leadUpdate).not.toHaveBeenCalled();
  });

  it('plano escalar usa dado fresco da revalidação, não o da leitura inicial', async () => {
    leadGroupBy.mockResolvedValue([{ contactId: 'contact-1' }]);
    leadFindMany
      .mockResolvedValueOnce([
        { id: 'survivor', amount: 10, title: null },
        { id: 'dup-1', amount: 5, title: 'Título velho' },
      ])
      .mockResolvedValueOnce([
        { id: 'survivor', amount: 10, title: null },
        { id: 'dup-1', amount: 5, title: 'Título fresco' },
      ]);
    leadDeleteMany.mockResolvedValue({ count: 1 });

    const service = new LeadDeduplicationService();
    await service.deduplicateByEmail('org-1');

    expect(leadUpdate).toHaveBeenCalledWith({
      where: { id: 'survivor' },
      data: { title: 'Título fresco' },
    });
  });
});

describe('FIX-CODIGO-3-20261215 — IDs confirmados preview→merge e teto de lote', () => {
  const grupo = [
    { id: 'survivor', amount: 10 },
    { id: 'dup-1', amount: 5 },
  ];

  it('com confirmedGroups, mescla só o grupo confirmado e conta confirmado sumido como stale', async () => {
    leadGroupBy.mockResolvedValue([{ contactId: 'contact-1' }, { contactId: 'contact-2' }]);
    leadFindMany.mockResolvedValue(grupo);
    leadDeleteMany.mockResolvedValue({ count: 1 });

    const service = new LeadDeduplicationService();
    const result = await service.deduplicateByEmail('org-1', {
      confirmedGroups: [
        { contactId: 'contact-1', survivorId: 'survivor', duplicateIds: ['dup-1'] },
        { contactId: 'contact-sumiu', survivorId: 'x', duplicateIds: ['y'] },
      ],
    });

    // contact-2 existe mas não foi confirmado: nunca mescla nesta rodada.
    expect(result).toEqual({
      merged: 1,
      groupsProcessed: 1,
      groupsSkippedStale: 1,
      groupsRemaining: 0,
    });
    expect(leadDeleteMany).toHaveBeenCalledTimes(1);
  });

  it('grupo confirmado que mudou (sobrevivente ou conjunto diferente) é pulado sem mesclar', async () => {
    leadGroupBy.mockResolvedValue([{ contactId: 'contact-1' }]);
    leadFindMany.mockResolvedValue(grupo);

    const service = new LeadDeduplicationService();
    const result = await service.deduplicateByEmail('org-1', {
      confirmedGroups: [
        { contactId: 'contact-1', survivorId: 'outro-sobrevivente', duplicateIds: ['dup-1'] },
      ],
    });

    expect(result).toEqual({
      merged: 0,
      groupsProcessed: 0,
      groupsSkippedStale: 1,
      groupsRemaining: 0,
    });
    expect(noteUpdateMany).not.toHaveBeenCalled();
    expect(leadDeleteMany).not.toHaveBeenCalled();
    expect(auditLog).not.toHaveBeenCalled();
  });

  it('confirmedGroups vazio significa nada confirmado: não consulta nem mescla', async () => {
    const service = new LeadDeduplicationService();
    const result = await service.deduplicateByEmail('org-1', { confirmedGroups: [] });

    expect(result).toEqual({
      merged: 0,
      groupsProcessed: 0,
      groupsSkippedStale: 0,
      groupsRemaining: 0,
    });
    expect(leadGroupBy).not.toHaveBeenCalled();
    expect(leadDeleteMany).not.toHaveBeenCalled();
  });

  it('teto de lote processa no máximo maxGroups e reporta groupsRemaining para retomada', async () => {
    leadGroupBy.mockResolvedValue([{ contactId: 'contact-1' }, { contactId: 'contact-2' }]);
    leadFindMany.mockResolvedValue(grupo);
    leadDeleteMany.mockResolvedValue({ count: 1 });

    const service = new LeadDeduplicationService();
    const result = await service.deduplicateByEmail('org-1', { maxGroups: 1 });

    expect(result).toEqual({
      merged: 1,
      groupsProcessed: 1,
      groupsSkippedStale: 0,
      groupsRemaining: 1,
    });
    expect(leadDeleteMany).toHaveBeenCalledTimes(1);
  });
});

describe('FIX-CODIGO-5-20261215 — IDs reatribuídos na trilha LEAD_MERGE', () => {
  it('registra IDs por relação e flag de truncamento false', async () => {
    leadGroupBy.mockResolvedValue([{ contactId: 'contact-1' }]);
    leadFindMany.mockResolvedValue([
      { id: 'lead-1', amount: 100 },
      { id: 'lead-2', amount: 50 },
    ]);
    leadDeleteMany.mockResolvedValue({ count: 1 });
    noteFindMany.mockResolvedValue([
      { id: 'note-1', leadId: 'lead-2' },
      { id: 'note-2', leadId: 'lead-2' },
    ]);
    remainingFindManyMocks.attachment.mockResolvedValue([{ id: 'att-1', leadId: 'lead-2' }]);

    await new LeadDeduplicationService().deduplicateByEmail('org-1');

    const audit = auditLog.mock.calls[0][0] as {
      afterState: {
        reassignedIds: Record<string, Record<string, string[]>>;
        reassignedIdsTruncated: boolean;
      };
    };
    expect(audit.afterState.reassignedIds).toEqual({
      note: { 'lead-2': ['note-1', 'note-2'] },
      attachment: { 'lead-2': ['att-1'] },
    });
    expect(audit.afterState.reassignedIdsTruncated).toBe(false);
  });

  it('trunca em 5000 IDs com flag, mas reatribui tudo mesmo assim', async () => {
    leadGroupBy.mockResolvedValue([{ contactId: 'contact-1' }]);
    leadFindMany.mockResolvedValue([
      { id: 'lead-1', amount: 100 },
      { id: 'lead-2', amount: 50 },
    ]);
    leadDeleteMany.mockResolvedValue({ count: 1 });
    noteFindMany.mockResolvedValue(
      Array.from({ length: 5001 }, (_, i) => ({ id: `note-${i}`, leadId: 'lead-2' })),
    );

    const result = await new LeadDeduplicationService().deduplicateByEmail('org-1');

    expect(result.merged).toBe(1);
    expect(noteUpdateMany).toHaveBeenCalled();
    const audit = auditLog.mock.calls[0][0] as {
      afterState: {
        reassignedIds: Record<string, Record<string, string[]>>;
        reassignedIdsTruncated: boolean;
      };
    };
    expect(audit.afterState.reassignedIds.note['lead-2']).toHaveLength(5000);
    expect(audit.afterState.reassignedIdsTruncated).toBe(true);
  });
});

describe('FIX-CODIGO-7-20261215 — unmerge a partir da trilha LEAD_MERGE', () => {
  const mergeDetails = (over: Record<string, unknown> = {}) =>
    JSON.stringify({
      afterState: {
        survivorId: 'lead-1',
        duplicateIds: ['lead-2'],
        reassignedIds: { note: { 'lead-2': ['note-1'] } },
        reassignedIdsTruncated: false,
        ...over,
      },
    });

  it('planLeadUnmerge rejeita trilha truncada e formato antigo plano', () => {
    expect(() => planLeadUnmerge(mergeDetails({ reassignedIdsTruncated: true }))).toThrow(
      /truncada/,
    );
    expect(() => planLeadUnmerge(mergeDetails({ reassignedIds: { note: ['note-1'] } }))).toThrow(
      /formato antigo|sem IDs por duplicado/,
    );
    expect(planLeadUnmerge(mergeDetails()).survivorId).toBe('lead-1');
  });

  it('executeLeadUnmerge devolve linhas, restaura duplicado e audita LEAD_UNMERGE', async () => {
    auditLogFindFirst
      .mockResolvedValueOnce({ id: 'audit-1', details: mergeDetails() })
      .mockResolvedValueOnce(null);
    leadFindMany.mockResolvedValue([
      { id: 'lead-1', deletedAt: null },
      { id: 'lead-2', deletedAt: new Date('2026-12-15') },
    ]);
    noteUpdateMany.mockResolvedValue({ count: 1 });
    leadUpdateMany.mockResolvedValue({ count: 1 });

    const result = await new LeadDeduplicationService().executeLeadUnmerge('org-1', 'audit-1');

    expect(noteUpdateMany).toHaveBeenCalledWith({
      where: { id: { in: ['note-1'] }, leadId: 'lead-1' },
      data: { leadId: 'lead-2' },
    });
    expect(leadUpdateMany).toHaveBeenCalledWith({
      where: { id: { in: ['lead-2'] }, organizationId: 'org-1' },
      data: { deletedAt: null, deletedBy: null, deleteReason: null },
    });
    expect(result).toMatchObject({ survivorId: 'lead-1', restoredDuplicateIds: ['lead-2'] });
    expect(auditLog.mock.calls[0][0]).toMatchObject({ action: 'LEAD_UNMERGE' });
  });

  it('executeLeadUnmerge aborta se já desfeito ou duplicado já restaurado', async () => {
    auditLogFindFirst
      .mockResolvedValueOnce({ id: 'audit-1', details: mergeDetails() })
      .mockResolvedValueOnce({ id: 'audit-2' });
    await expect(
      new LeadDeduplicationService().executeLeadUnmerge('org-1', 'audit-1'),
    ).rejects.toThrow(/já desfeito/);

    auditLogFindFirst
      .mockResolvedValueOnce({ id: 'audit-1', details: mergeDetails() })
      .mockResolvedValueOnce(null);
    leadFindMany.mockResolvedValue([
      { id: 'lead-1', deletedAt: null },
      { id: 'lead-2', deletedAt: null },
    ]);
    await expect(
      new LeadDeduplicationService().executeLeadUnmerge('org-1', 'audit-1'),
    ).rejects.toThrow(/já restaurado/);
    expect(leadUpdateMany).not.toHaveBeenCalled();
  });
});

describe('FIX-CODIGO-9-20261215 — teto de exibição do preview', () => {
  it('limita grupos exibidos e reporta total/restantes sem consultar além do teto', async () => {
    leadGroupBy.mockResolvedValue([
      { contactId: 'contact-1' },
      { contactId: 'contact-2' },
      { contactId: 'contact-3' },
    ]);
    leadFindMany.mockImplementation(async (args: { where: { contactId: string } }) => [
      { id: `${args.where.contactId}-a`, amount: 10 },
      { id: `${args.where.contactId}-b`, amount: 5 },
    ]);

    const result = await new LeadDeduplicationService().previewDuplicates('org-1', {
      maxGroups: 2,
    });

    expect(result.groups).toHaveLength(2);
    expect(result.totalGroups).toBe(3);
    expect(result.groupsRemaining).toBe(1);
    expect(leadFindMany).toHaveBeenCalledTimes(2);
  });
});
