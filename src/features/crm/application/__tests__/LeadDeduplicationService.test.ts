import { afterEach, describe, expect, it, vi } from 'vitest';

/**
 * `LeadDeduplicationService.deduplicateByEmail` mescla leads duplicados do mesmo contato mantendo
 * o de MAIOR valor comercial (`orderBy: { amount: 'desc' }`) e removendo os demais — comportamento
 * destrutivo real, por isso vale travar com teste. Callers reais:
 * POST /api/leads/dedup/preview|merge|unmerge (LeadDedupController/leadDedup.routes).
 * Suíte = testes da main (chunking R2, FIX-DEDUP-36/40/46) adaptados às assinaturas
 * finais + testes do PR #1171 (atomicidade/escalares/trilha/unmerge/tetos) adaptados
 * à descoberta em lote e ao escopo pelo pai de Note/TimelineEvent.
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
const { LeadDeduplicationService, planLeadScalarMerge, planLeadUnmerge } = await import(
  '../LeadDeduplicationService.js'
);

afterEach(() => {
  vi.clearAllMocks();
  // clearAllMocks não remove implementação: o teste de falha deixa mockRejectedValue
  // em timelineEventUpdateMany, que vazaria para os testes seguintes.
  timelineEventUpdateMany.mockResolvedValue({ count: 0 });
  noteFindMany.mockResolvedValue([]);
  auditLogFindFirst.mockResolvedValue(null);
  leadUpdateMany.mockResolvedValue({ count: 0 });
  leadUpdate.mockResolvedValue({});
  auditLog.mockResolvedValue(undefined);
  noteUpdateMany.mockResolvedValue({ count: 0 });
  activityUpdateMany.mockResolvedValue({ count: 0 });
  for (const mock of Object.values(remainingUpdateManyMocks)) mock.mockResolvedValue({ count: 0 });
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

  // FIX-DEDUP-36: organizationId copiado fullwidth/invisível consultava tenant fantasma
  // (preview/merge vazios em silêncio); só-invisível passava como tenant presente.
  it('FIX-DEDUP-36: organizationId fullwidth/invisível casa a forma limpa; só-invisível rejeita sem consultar', async () => {
    leadGroupBy.mockResolvedValue([]);
    const service = new LeadDeduplicationService();

    await service.deduplicateByEmail('ｏｒｇ-１\u200b');
    expect(leadGroupBy).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { organizationId: 'org-1', contactId: { not: null }, deletedAt: null },
      }),
    );

    await expect(service.previewDuplicates('\u200b\ufeff')).rejects.toThrow(/organizationId/);
    expect(leadGroupBy).toHaveBeenCalledTimes(1);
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
      { id: 'lead-high-value', contactId: 'contact-1', amount: 5000 },
      { id: 'lead-mid-value', contactId: 'contact-1', amount: 2000 },
      { id: 'lead-low-value', contactId: 'contact-1', amount: 100 },
    ]);
    leadDeleteMany.mockResolvedValue({ count: 2 });

    const service = new LeadDeduplicationService();
    const result = await service.deduplicateByEmail('org-1');

    // P1-2 (Cora 16): descoberta em lote — 1 findMany p/ todos os grupos do chunk,
    // select enxuto; + 1 findMany de revalidação anti-TOCTOU dentro da transação
    // do grupo (linha inteira, p/ plano escalar/snapshot frescos).
    expect(leadFindMany).toHaveBeenCalledTimes(2);
    expect(leadFindMany).toHaveBeenNthCalledWith(1, {
      where: { organizationId: 'org-1', contactId: { in: ['contact-1'] }, deletedAt: null },
      select: { id: true, contactId: true, amount: true, createdAt: true },
      orderBy: { amount: 'desc' },
    });
    expect(leadFindMany).toHaveBeenNthCalledWith(2, {
      where: {
        id: { in: ['lead-high-value', 'lead-mid-value', 'lead-low-value'] },
        organizationId: 'org-1',
        deletedAt: null,
      },
    });

    // Dado dependente (notas, atividades, timeline) é reatribuído pro lead sobrevivente, não
    // destruído junto com os leads duplicados (comportamento do bug antigo, via hard cascade
    // delete).
    expect(noteUpdateMany).toHaveBeenCalledWith({
      where: {
        leadId: { in: ['lead-mid-value', 'lead-low-value'] },
        lead: { organizationId: 'org-1' },
      },
      data: { leadId: 'lead-high-value' },
    });
    expect(timelineEventUpdateMany).toHaveBeenCalledWith({
      where: {
        leadId: { in: ['lead-mid-value', 'lead-low-value'] },
        lead: { organizationId: 'org-1' },
      },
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
    // FIX-DEDUP-RESIDUO-20261215: as 10 relações que faltavam também são reatribuídas,
    // com organizationId quando o model tem a coluna; CallAttempt não tem (leadId/RLS).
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
    // As 29 relações restantes foram todas chamadas (nenhuma esquecida silenciosamente).
    for (const mock of Object.values(remainingUpdateManyMocks)) {
      expect(mock).toHaveBeenCalledTimes(1);
    }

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
    // Descoberta em lote (já ordenada por amount desc, como o banco devolveria;
    // agrupamento por contato em memória) + revalidação por grupo filtrando por id.
    const rows = [
      { id: 'b1', contactId: 'contact-2', amount: 30 },
      { id: 'b2', contactId: 'contact-2', amount: 20 },
      { id: 'a1', contactId: 'contact-1', amount: 10 },
      { id: 'b3', contactId: 'contact-2', amount: 10 },
      { id: 'a2', contactId: 'contact-1', amount: 5 },
    ];
    leadFindMany.mockImplementation(async (args: any) =>
      args.where.id ? rows.filter((row) => args.where.id.in.includes(row.id)) : rows,
    );
    leadDeleteMany.mockResolvedValue({ count: 1 });

    const service = new LeadDeduplicationService();
    const result = await service.deduplicateByEmail('org-1');

    expect(result).toEqual({
      merged: 1 + 2,
      groupsProcessed: 2,
      groupsSkippedStale: 0,
      groupsRemaining: 0,
    });
    // 1 descoberta em lote + 1 revalidação por grupo.
    expect(leadFindMany).toHaveBeenCalledTimes(3);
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
    leadFindMany.mockResolvedValue([{ id: 'lead-only', contactId: 'contact-1', amount: 10 }]);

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

  it('R2: descoberta em chunks de 500 grupos, processando chunk a chunk', async () => {
    const contactIds = Array.from({ length: 1200 }, (_, i) => `contact-${i}`);
    leadGroupBy.mockResolvedValue(contactIds.map((contactId) => ({ contactId })));
    leadFindMany.mockImplementation(async (args: any) =>
      args.where.id
        ? args.where.id.in.map((id: string) => ({
            id,
            contactId: id.replace(/-[ab]$/, ''),
            amount: id.endsWith('-a') ? 10 : 5,
          }))
        : args.where.contactId.in.flatMap((contactId: string) => [
            { id: `${contactId}-a`, contactId, amount: 10 },
            { id: `${contactId}-b`, contactId, amount: 5 },
          ]),
    );
    leadDeleteMany.mockResolvedValue({ count: 1 });

    const service = new LeadDeduplicationService();
    const result = await service.deduplicateByEmail('org-1');

    // Sem maxGroups não há teto de lote (contrato da main): os 1200 grupos mesclam.
    expect(result).toEqual({
      merged: 1200,
      groupsProcessed: 1200,
      groupsSkippedStale: 0,
      groupsRemaining: 0,
    });
    const discoveryCalls = leadFindMany.mock.calls.filter((c: any) => c[0].where.contactId);
    expect(discoveryCalls).toHaveLength(3);
    expect(discoveryCalls.map((c: any) => c[0].where.contactId.in.length)).toEqual([500, 500, 200]);
  });

  it('R2: falha no 2º chunk propaga e não busca o 3º', async () => {
    const contactIds = Array.from({ length: 1200 }, (_, i) => `contact-${i}`);
    leadGroupBy.mockResolvedValue(contactIds.map((contactId) => ({ contactId })));
    let discoveryCalls = 0;
    leadFindMany.mockImplementation(async (args: any) => {
      if (args.where.id) {
        return args.where.id.in.map((id: string) => ({
          id,
          contactId: id.replace(/-[ab]$/, ''),
          amount: id.endsWith('-a') ? 10 : 5,
        }));
      }
      discoveryCalls += 1;
      if (discoveryCalls === 2) throw new Error('chunk falhou');
      return args.where.contactId.in.flatMap((contactId: string) => [
        { id: `${contactId}-a`, contactId, amount: 10 },
        { id: `${contactId}-b`, contactId, amount: 5 },
      ]);
    });
    leadDeleteMany.mockResolvedValue({ count: 1 });

    const service = new LeadDeduplicationService();
    await expect(service.deduplicateByEmail('org-1')).rejects.toThrow('chunk falhou');
    // Descoberta só dos chunks 1 e 2 — o 3º nunca é buscado.
    expect(discoveryCalls).toBe(2);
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
        contactId: 'contact-1',
        title: 'Negócio A',
        amount: 5000,
        currency: 'BRL',
        status: 'Lead_Recebido',
        createdAt: new Date('2026-01-01'),
      },
      {
        id: 'lead-low-value',
        contactId: 'contact-1',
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
    expect(result.totalGroups).toBe(1);
    expect(result.groupsRemaining).toBe(0);
    expect(leadDeleteMany).not.toHaveBeenCalled();
    expect(noteUpdateMany).not.toHaveBeenCalled();
  });

  it('R2: preview em chunks de 500 grupos com resultado idêntico ao lote único', async () => {
    const contactIds = Array.from({ length: 1200 }, (_, i) => `contact-${i}`);
    leadGroupBy.mockResolvedValue(contactIds.map((contactId) => ({ contactId })));
    leadFindMany.mockImplementation(async (args: any) =>
      args.where.contactId.in.flatMap((contactId: string) => [
        {
          id: `${contactId}-a`,
          contactId,
          title: 'A',
          amount: 10,
          currency: 'BRL',
          status: 'Lead_Recebido',
          createdAt: new Date('2026-01-01'),
        },
        {
          id: `${contactId}-b`,
          contactId,
          title: 'B',
          amount: 5,
          currency: 'BRL',
          status: 'Lead_Recebido',
          createdAt: new Date('2026-01-02'),
        },
      ]),
    );

    const service = new LeadDeduplicationService();
    const result = await service.previewDuplicates('org-1');

    expect(leadFindMany).toHaveBeenCalledTimes(3);
    // Sem maxGroups o preview retorna todos os grupos (contrato da main).
    expect(result.totalGroups).toBe(1200);
    expect(result.groupsRemaining).toBe(0);
    expect(result.groups).toHaveLength(1200);
    expect(result.groups[0].survivorId).toBe('contact-0-a');
    expect(result.groups[1199].duplicateIds).toEqual(['contact-1199-b']);
  });

  it('R1 (unitário): preview chunked equivale ao lote único em volume sintético determinístico', async () => {
    // 1.300 grupos de 2–4 leads, amounts pseudo-aleatórios com seed fixa:
    // o esperado é calculado pela lógica de lote único (pré-chunking) e
    // comparado grupo a grupo com a saída chunked.
    let seed = 42;
    const rand = () => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed / 2147483648;
    };
    const allRows: any[] = [];
    for (let g = 0; g < 1300; g++) {
      const size = 2 + Math.floor(rand() * 3);
      for (let i = 0; i < size; i++) {
        allRows.push({
          id: `lead-${g}-${i}`,
          contactId: `contact-${g}`,
          title: `Negócio ${g}`,
          amount: Math.floor(rand() * 100000),
          currency: 'BRL',
          status: 'Lead_Recebido',
          createdAt: new Date('2026-01-01'),
        });
      }
    }
    const contactIds = Array.from({ length: 1300 }, (_, g) => `contact-${g}`);
    leadGroupBy.mockResolvedValue(contactIds.map((contactId) => ({ contactId })));
    leadFindMany.mockImplementation(async (args: any) =>
      allRows
        .filter((row) => args.where.contactId.in.includes(row.contactId))
        .sort((a, b) => b.amount - a.amount),
    );

    // Esperado (lote único): agrupar tudo de uma vez, amount desc por grupo.
    const expected = contactIds.map((contactId) => {
      const leads = allRows
        .filter((row) => row.contactId === contactId)
        .sort((a, b) => b.amount - a.amount)
        .map(({ contactId: _c, ...lead }) => lead);
      return {
        contactId,
        survivorId: leads[0].id,
        duplicateIds: leads.slice(1).map((l) => l.id),
        leads,
      };
    });

    const service = new LeadDeduplicationService();
    const result = await service.previewDuplicates('org-1');

    expect(leadFindMany).toHaveBeenCalledTimes(3);
    expect(result.groups).toEqual(expected);
  });

  it('não inclui grupos onde só sobrou 1 lead ao reconsultar', async () => {
    leadGroupBy.mockResolvedValue([{ contactId: 'contact-1' }]);
    leadFindMany.mockResolvedValue([{ id: 'lead-only', contactId: 'contact-1', amount: 10 }]);

    const service = new LeadDeduplicationService();
    const result = await service.previewDuplicates('org-1');

    expect(result.groups).toEqual([]);
  });
});

describe('FIX-DEDUP-40: contactId fantasma/variante no agrupamento de leads', () => {
  it('preview: variante fullwidth e forma limpa do mesmo contato formam um grupo só; só-invisível/vazio não agrupa', async () => {
    leadGroupBy.mockResolvedValue([
      { contactId: 'contact-1', _count: { _all: 1 } },
      { contactId: 'ｃｏｎｔａｃｔ-１\u200b', _count: { _all: 1 } },
      { contactId: '\u200b\ufeff', _count: { _all: 5 } },
      { contactId: '', _count: { _all: 3 } },
    ]);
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

    expect(leadFindMany).toHaveBeenCalledTimes(1);
    expect(leadFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          organizationId: 'org-1',
          contactId: { in: ['contact-1', 'ｃｏｎｔａｃｔ-１\u200b'] },
          deletedAt: null,
        },
      }),
    );
    expect(result.groups).toHaveLength(1);
    expect(result.groups[0].contactId).toBe('contact-1');
    expect(result.groups[0].survivorId).toBe('lead-high-value');
    expect(result.groups[0].duplicateIds).toEqual(['lead-low-value']);
  });

  it('merge: contactId só-invisível não mescla leads sem relação; variante mescla com a forma limpa', async () => {
    leadGroupBy.mockResolvedValue([
      { contactId: '\u200b\ufeff', _count: { _all: 4 } },
      { contactId: 'ｃｏｎｔａｃｔ-１\u200b', _count: { _all: 1 } },
      { contactId: 'contact-1', _count: { _all: 1 } },
    ]);
    leadFindMany.mockResolvedValue([
      { id: 'lead-high-value', contactId: 'contact-1', amount: 5000 },
      { id: 'lead-low-value', contactId: 'ｃｏｎｔａｃｔ-１\u200b', amount: 100 },
    ]);
    leadDeleteMany.mockResolvedValue({ count: 1 });

    const service = new LeadDeduplicationService();
    const result = await service.deduplicateByEmail('org-1');

    // 1 descoberta em lote + 1 revalidação do grupo.
    expect(leadFindMany).toHaveBeenCalledTimes(2);
    expect(leadFindMany).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        where: {
          organizationId: 'org-1',
          contactId: { in: ['ｃｏｎｔａｃｔ-１\u200b', 'contact-1'] },
          deletedAt: null,
        },
      }),
    );
    expect(leadDeleteMany).toHaveBeenCalledWith({
      where: { id: { in: ['lead-low-value'] }, organizationId: 'org-1' },
    });
    expect(result).toEqual({
      merged: 1,
      groupsProcessed: 1,
      groupsSkippedStale: 0,
      groupsRemaining: 0,
    });
  });
});

describe('FIX-DEDUP-46: critério de sobrevivente do lead determinístico', () => {
  it('preview: lead sem valor (amount null) não sobrevive ao de maior valor; valor em variante conta', async () => {
    leadGroupBy.mockResolvedValue([{ contactId: 'contact-1', _count: { _all: 3 } }]);
    // Ordem como o Postgres devolve com `amount desc` (NULL primeiro) — o
    // sobrevivente não pode depender dessa ordem crua.
    leadFindMany.mockResolvedValue([
      { id: 'lead-sem-valor', amount: null, createdAt: new Date('2025-01-01') },
      { id: 'lead-valor-variante', amount: '５０００', createdAt: new Date('2025-06-01') },
      { id: 'lead-valor-menor', amount: 100, createdAt: new Date('2024-01-01') },
    ]);

    const service = new LeadDeduplicationService();
    const result = await service.previewDuplicates('org-1');

    expect(result.groups[0].survivorId).toBe('lead-valor-variante');
    expect(result.groups[0].duplicateIds).toEqual(['lead-valor-menor', 'lead-sem-valor']);
  });

  it('empate de valor: mais antigo sobrevive (createdAt em variante casa); preview e merge concordam', async () => {
    leadGroupBy.mockResolvedValue([{ contactId: 'contact-1', _count: { _all: 2 } }]);
    const leads = [
      { id: 'lead-novo', contactId: 'contact-1', amount: 5000, createdAt: new Date('2026-01-01') },
      {
        id: 'lead-antigo',
        contactId: 'contact-1',
        amount: 5000,
        createdAt: '２０２５-０１-０１T00:00:00.000Z',
      },
    ];
    leadFindMany.mockResolvedValue(leads);
    leadDeleteMany.mockResolvedValue({ count: 1 });

    const service = new LeadDeduplicationService();
    const preview = await service.previewDuplicates('org-1');
    expect(preview.groups[0].survivorId).toBe('lead-antigo');

    const result = await service.deduplicateByEmail('org-1');
    expect(result).toEqual({
      merged: 1,
      groupsProcessed: 1,
      groupsSkippedStale: 0,
      groupsRemaining: 0,
    });
    expect(leadDeleteMany).toHaveBeenCalledWith({
      where: { id: { in: ['lead-novo'] }, organizationId: 'org-1' },
    });
  });

  it('valor inválido/só-invisível vale como sem valor; empate total desempata pelo id limpo', async () => {
    leadGroupBy.mockResolvedValue([{ contactId: 'contact-1', _count: { _all: 3 } }]);
    leadFindMany.mockResolvedValue([
      { id: 'lead-b', amount: '​', createdAt: new Date('2025-01-01') },
      { id: 'lead-a', amount: Number.NaN, createdAt: new Date('2025-01-01') },
      { id: 'ｌｅａｄ-c', amount: null, createdAt: 'data-invalida' },
    ]);

    const service = new LeadDeduplicationService();
    const result = await service.previewDuplicates('org-1');

    expect(result.groups[0].survivorId).toBe('lead-a');
    expect(result.groups[0].duplicateIds).toEqual(['lead-b', 'ｌｅａｄ-c']);
  });
});

describe('FIX-DEDUP-JADE-20261215 — atomicidade, escalares e auditoria do merge', () => {
  it('preenche só campos vazios do sobrevivente, une tags/customFields, não sobrescreve conflito e grava LEAD_MERGE com ator e snapshot', async () => {
    leadGroupBy.mockResolvedValue([{ contactId: 'contact-1' }]);
    // contactId nas linhas: a revalidação anti-TOCTOU exige a linha fresca ainda
    // no mesmo contato (forma limpa) — sem ele o grupo é pulado como stale.
    leadFindMany.mockResolvedValue([
      {
        id: 'survivor',
        contactId: 'contact-1',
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
        contactId: 'contact-1',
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
      { id: 'survivor', contactId: 'contact-1', amount: 10 },
      { id: 'dup-1', contactId: 'contact-1', amount: 5 },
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
      { id: 'survivor', contactId: 'contact-1', amount: 10 },
      { id: 'dup-1', contactId: 'contact-1', amount: 5 },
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
      { id: 'survivor', contactId: 'contact-1', amount: 10 },
      { id: 'dup-1', contactId: 'contact-1', amount: 5 },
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
        { id: 'survivor', contactId: 'contact-1', amount: 10 },
        { id: 'dup-1', contactId: 'contact-1', amount: 5 },
      ])
      // Revalidação: duplicado foi soft-deletado/mesclado por outra rodada no meio.
      .mockResolvedValueOnce([{ id: 'survivor', contactId: 'contact-1', amount: 10 }]);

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
        { id: 'survivor', contactId: 'contact-1', amount: 10, title: null },
        { id: 'dup-1', contactId: 'contact-1', amount: 5, title: 'Título velho' },
      ])
      .mockResolvedValueOnce([
        { id: 'survivor', contactId: 'contact-1', amount: 10, title: null },
        { id: 'dup-1', contactId: 'contact-1', amount: 5, title: 'Título fresco' },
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
    { id: 'survivor', contactId: 'contact-1', amount: 10 },
    { id: 'dup-1', contactId: 'contact-1', amount: 5 },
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
      { id: 'lead-1', contactId: 'contact-1', amount: 100 },
      { id: 'lead-2', contactId: 'contact-1', amount: 50 },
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
      { id: 'lead-1', contactId: 'contact-1', amount: 100 },
      { id: 'lead-2', contactId: 'contact-1', amount: 50 },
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
    // Trilha malformada/adulterada nunca vira plano: sobrevivente entre os
    // duplicados, duplicado repetido, ID de duplicado desconhecido, ids não-texto.
    expect(() => planLeadUnmerge(mergeDetails({ duplicateIds: ['lead-1'] }))).toThrow(/incompleta/);
    expect(() => planLeadUnmerge(mergeDetails({ duplicateIds: ['lead-2', 'lead-2'] }))).toThrow(
      /incompleta/,
    );
    expect(() =>
      planLeadUnmerge(mergeDetails({ reassignedIds: { note: { 'lead-x': ['note-1'] } } })),
    ).toThrow(/incompleta/);
    expect(() =>
      planLeadUnmerge(mergeDetails({ reassignedIds: { note: { 'lead-2': [42] } } })),
    ).toThrow(/incompleta/);
    expect(() => planLeadUnmerge('não-json')).toThrow(/JSON válido/);
    expect(() => planLeadUnmerge(null)).toThrow(/sem details/);
  });

  it('B1: trilha antiga só com reassignmentCounts (sem reassignedIds) rejeita sem escrever', async () => {
    // Formato exato da trilha pré-unmerge: contagens, sem o campo de IDs.
    const oldTrail = JSON.stringify({
      afterState: {
        survivorId: 'lead-1',
        duplicateIds: ['lead-2'],
        filledFields: [],
        conflicts: [],
        reassignmentCounts: { note: 3, activity: 1 },
      },
    });
    expect(() => planLeadUnmerge(oldTrail)).toThrow(/trilha antiga sem reassignedIds/);

    auditLogFindFirst.mockResolvedValueOnce({ id: 'audit-1', details: oldTrail });
    await expect(
      new LeadDeduplicationService().executeLeadUnmerge('org-1', 'audit-1'),
    ).rejects.toThrow(/trilha antiga sem reassignedIds/);
    expect(noteUpdateMany).not.toHaveBeenCalled();
    expect(leadUpdateMany).not.toHaveBeenCalled();
    expect(auditLog).not.toHaveBeenCalled();
  });

  it('B1: reassignedIds vazio com contagens > 0 é incoerente; vazio com contagens zeradas é legítimo', () => {
    expect(() =>
      planLeadUnmerge(mergeDetails({ reassignedIds: {}, reassignmentCounts: { note: 2 } })),
    ).toThrow(/incoerente/);
    // Merge sem nenhuma linha reatribuída grava {} + contagens zeradas: plano válido.
    expect(
      planLeadUnmerge(
        mergeDetails({ reassignedIds: {}, reassignmentCounts: { note: 0, activity: 0 } }),
      ).reassignedIds,
    ).toEqual({});
  });

  it('executeLeadUnmerge devolve linhas, restaura duplicado e audita LEAD_UNMERGE', async () => {
    auditLogFindFirst
      .mockResolvedValueOnce({ id: 'audit-1', details: mergeDetails() })
      .mockResolvedValueOnce(null);
    leadFindMany.mockImplementation(async (args: any) =>
      args.where.deletedAt === null
        ? [{ id: 'lead-1', deletedAt: null }]
        : [{ id: 'lead-2', deletedAt: new Date('2026-12-15') }],
    );
    noteUpdateMany.mockResolvedValue({ count: 1 });
    leadUpdateMany.mockResolvedValue({ count: 1 });

    const result = await new LeadDeduplicationService().executeLeadUnmerge('org-1', 'audit-1');

    // Note escopada pelo pai (FIX-LEADS-TENANT-5 da main), como no merge.
    expect(noteUpdateMany).toHaveBeenCalledWith({
      where: { id: { in: ['note-1'] }, leadId: 'lead-1', lead: { organizationId: 'org-1' } },
      data: { leadId: 'lead-2' },
    });
    expect(leadUpdateMany).toHaveBeenCalledWith({
      where: { id: { in: ['lead-2'] }, organizationId: 'org-1', deletedAt: { not: null } },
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
    // Duplicado já restaurado: a busca com deletedAt: { not: null } não o encontra.
    leadFindMany.mockImplementation(async (args: any) =>
      args.where.deletedAt === null ? [{ id: 'lead-1', deletedAt: null }] : [],
    );
    await expect(
      new LeadDeduplicationService().executeLeadUnmerge('org-1', 'audit-1'),
    ).rejects.toThrow(/já restaurado/);
    expect(leadUpdateMany).not.toHaveBeenCalled();
  });
});

describe('FIX-CODIGO-9-20261215 — teto de exibição do preview', () => {
  it('com maxGroups, limita grupos exibidos e reporta total/restantes sem consultar além do teto', async () => {
    leadGroupBy.mockResolvedValue([
      { contactId: 'contact-1' },
      { contactId: 'contact-2' },
      { contactId: 'contact-3' },
    ]);
    leadFindMany.mockImplementation(async (args: any) =>
      args.where.contactId.in.flatMap((contactId: string) => [
        { id: `${contactId}-a`, contactId, amount: 10 },
        { id: `${contactId}-b`, contactId, amount: 5 },
      ]),
    );

    const result = await new LeadDeduplicationService().previewDuplicates('org-1', {
      maxGroups: 2,
    });

    expect(result.groups).toHaveLength(2);
    expect(result.totalGroups).toBe(3);
    expect(result.groupsRemaining).toBe(1);
    // Descoberta em lote do chunk exibido: o grupo além do teto nem é buscado.
    expect(leadFindMany).toHaveBeenCalledTimes(1);
    expect(leadFindMany.mock.calls[0][0].where.contactId.in).toEqual(['contact-1', 'contact-2']);
  });
});
