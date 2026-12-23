import { afterEach, describe, expect, it, vi } from 'vitest';

/**
 * `LeadDeduplicationService.deduplicateByEmail` mescla leads duplicados do mesmo contato mantendo
 * o de MAIOR valor comercial (`amount DESC NULLS LAST, id ASC` — RES-002: lead com amount vence
 * lead sem amount, empate pelo menor id) e removendo os demais — comportamento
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
] as const;
type UpdateManyMock = ReturnType<typeof vi.fn<(...args: unknown[]) => unknown>>;
const remainingUpdateManyMocks = Object.fromEntries(
  REMAINING_LEAD_RELATION_MODELS.map((model) => [model, vi.fn<(...args: unknown[]) => unknown>()]),
) as Record<(typeof REMAINING_LEAD_RELATION_MODELS)[number], UpdateManyMock>;

vi.mock('../../../../lib/prisma.js', () => ({
  prisma: {
    lead: {
      groupBy: (...args: unknown[]) => leadGroupBy(...args),
      findMany: (...args: unknown[]) => leadFindMany(...args),
      deleteMany: (...args: unknown[]) => leadDeleteMany(...args),
    },
    note: {
      updateMany: (...args: unknown[]) => noteUpdateMany(...args),
    },
    timelineEvent: {
      updateMany: (...args: unknown[]) => timelineEventUpdateMany(...args),
    },
    activity: {
      updateMany: (...args: unknown[]) => activityUpdateMany(...args),
    },
    ...Object.fromEntries(
      REMAINING_LEAD_RELATION_MODELS.map((model) => [
        model,
        { updateMany: (...args: unknown[]) => remainingUpdateManyMocks[model](...args) },
      ]),
    ),
  },
}));
vi.mock('../../../../lib/logger', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

const { requestContext } = await import('../../../../lib/async-context.js');
const { LeadDeduplicationService } = await import('../LeadDeduplicationService.js');

afterEach(() => {
  vi.clearAllMocks();
});

describe('LeadDeduplicationService.deduplicateByEmail', () => {
  it('retorna merged=0 e não toca no banco quando não há grupos duplicados', async () => {
    leadGroupBy.mockResolvedValue([]);

    const service = new LeadDeduplicationService();
    const result = await service.deduplicateByEmail('org-1');

    expect(result).toEqual({ merged: 0 });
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
      expect.objectContaining({ where: { organizationId: 'org-1', contactId: { not: null } } }),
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

    // P1-2 (Cora 16): descoberta em lote — 1 findMany p/ todos os grupos,
    // select enxuto (linhas inteiras não são mais materializadas).
    expect(leadFindMany).toHaveBeenCalledTimes(1);
    expect(leadFindMany).toHaveBeenCalledWith({
      where: { organizationId: 'org-1', contactId: { in: ['contact-1'] } },
      select: { id: true, contactId: true, amount: true, createdAt: true },
      orderBy: { amount: 'desc' },
    // RES-002: NULLS LAST (lead sem amount nunca sobrevive sobre lead com amount) e desempate
    // determinístico pelo menor id — mesma ordenação na prévia e no merge.
      where: { organizationId: 'org-1', contactId: 'contact-1' },
      orderBy: [{ amount: { sort: 'desc', nulls: 'last' } }, { id: 'asc' }],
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
    // As 19 relações restantes foram todas chamadas (nenhuma esquecida silenciosamente).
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
    expect(result).toEqual({ merged: 2 });
  });

  it('soma o mergedCount de vários grupos de contato duplicados', async () => {
    leadGroupBy.mockResolvedValue([{ contactId: 'contact-1' }, { contactId: 'contact-2' }]);
    // Resposta única em lote, já ordenada por amount desc (como o banco
    // devolveria); o agrupamento por contato acontece em memória.
    leadFindMany.mockResolvedValue([
      { id: 'b1', contactId: 'contact-2', amount: 30 },
      { id: 'b2', contactId: 'contact-2', amount: 20 },
      { id: 'a1', contactId: 'contact-1', amount: 10 },
      { id: 'b3', contactId: 'contact-2', amount: 10 },
      { id: 'a2', contactId: 'contact-1', amount: 5 },
    ]);
    leadDeleteMany.mockResolvedValue({ count: 1 });

    const service = new LeadDeduplicationService();
    const result = await service.deduplicateByEmail('org-1');

    expect(result).toEqual({ merged: 1 + 2 });
    expect(leadFindMany).toHaveBeenCalledTimes(1);
  });

  it('pula defensivamente um grupo sem contactId em vez de quebrar', async () => {
    leadGroupBy.mockResolvedValue([{ contactId: null }]);

    const service = new LeadDeduplicationService();
    const result = await service.deduplicateByEmail('org-1');

    expect(leadFindMany).not.toHaveBeenCalled();
    expect(result).toEqual({ merged: 0 });
  });

  it('não apaga nada se, ao buscar de novo, sobrar só 1 lead para o contato (condição de corrida)', async () => {
    leadGroupBy.mockResolvedValue([{ contactId: 'contact-1' }]);
    leadFindMany.mockResolvedValue([{ id: 'lead-only', contactId: 'contact-1', amount: 10 }]);

    const service = new LeadDeduplicationService();
    const result = await service.deduplicateByEmail('org-1');

    expect(leadDeleteMany).not.toHaveBeenCalled();
    expect(noteUpdateMany).not.toHaveBeenCalled();
    expect(result).toEqual({ merged: 0 });
  });

  it('R2: descoberta em chunks de 500 grupos, processando chunk a chunk', async () => {
    const contactIds = Array.from({ length: 1200 }, (_, i) => `contact-${i}`);
    leadGroupBy.mockResolvedValue(contactIds.map((contactId) => ({ contactId })));
    leadFindMany.mockImplementation(async (args: any) =>
      args.where.contactId.in.flatMap((contactId: string) => [
        { id: `${contactId}-a`, contactId, amount: 10 },
        { id: `${contactId}-b`, contactId, amount: 5 },
      ]),
    );
    leadDeleteMany.mockResolvedValue({ count: 1 });

    const service = new LeadDeduplicationService();
    const result = await service.deduplicateByEmail('org-1');

    expect(result).toEqual({ merged: 1200 });
    expect(leadFindMany).toHaveBeenCalledTimes(3);
    expect(leadFindMany.mock.calls.map((c: any) => c[0].where.contactId.in.length)).toEqual([
      500, 500, 200,
    ]);
  });

  it('R2: falha no 2º chunk propaga e não busca o 3º', async () => {
    const contactIds = Array.from({ length: 1200 }, (_, i) => `contact-${i}`);
    leadGroupBy.mockResolvedValue(contactIds.map((contactId) => ({ contactId })));
    leadFindMany
      .mockResolvedValueOnce(
        contactIds.slice(0, 500).flatMap((contactId) => [
          { id: `${contactId}-a`, contactId, amount: 10 },
          { id: `${contactId}-b`, contactId, amount: 5 },
        ]),
      )
      .mockRejectedValueOnce(new Error('chunk falhou'));
    leadDeleteMany.mockResolvedValue({ count: 1 });

    const service = new LeadDeduplicationService();
    await expect(service.deduplicateByEmail('org-1')).rejects.toThrow('chunk falhou');
    expect(leadFindMany).toHaveBeenCalledTimes(2);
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

    // RES-002: prévia usa exatamente a mesma ordenação do merge (sobrevivente idêntico).
    expect(leadFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { organizationId: 'org-1', contactId: 'contact-1' },
        orderBy: [{ amount: { sort: 'desc', nulls: 'last' } }, { id: 'asc' }],
      }),
    );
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

    // RES-002: prévia usa exatamente a mesma ordenação do merge (sobrevivente idêntico).
    expect(leadFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { organizationId: 'org-1', contactId: 'contact-1' },
        orderBy: [{ amount: { sort: 'desc', nulls: 'last' } }, { id: 'asc' }],
      }),
    );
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
      { id: 'lead-high-value', amount: 5000 },
      { id: 'lead-low-value', amount: 100 },
    ]);
    leadDeleteMany.mockResolvedValue({ count: 1 });

    const service = new LeadDeduplicationService();
    const result = await service.deduplicateByEmail('org-1');

    expect(leadFindMany).toHaveBeenCalledTimes(1);
    expect(leadFindMany).toHaveBeenCalledWith({
      where: {
        organizationId: 'org-1',
        contactId: { in: ['ｃｏｎｔａｃｔ-１\u200b', 'contact-1'] },
      },
    });
    expect(leadFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          organizationId: 'org-1',
          contactId: { in: ['ｃｏｎｔａｃｔ-１\u200b', 'contact-1'] },
        },
      }),
    );
    expect(leadDeleteMany).toHaveBeenCalledWith({
      where: { id: { in: ['lead-low-value'] }, organizationId: 'org-1' },
    });
    expect(result).toEqual({ merged: 1 });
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
      { id: 'lead-novo', amount: 5000, createdAt: new Date('2026-01-01') },
      { id: 'lead-antigo', amount: 5000, createdAt: '２０２５-０１-０１T00:00:00.000Z' },
    ];
    leadFindMany.mockResolvedValue(leads);
    leadDeleteMany.mockResolvedValue({ count: 1 });

    const service = new LeadDeduplicationService();
    const preview = await service.previewDuplicates('org-1');
    expect(preview.groups[0].survivorId).toBe('lead-antigo');

    const result = await service.deduplicateByEmail('org-1');
    expect(result).toEqual({ merged: 1 });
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
