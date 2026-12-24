import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * FIX-PIPELINES-DEALS-20261215 — overview/deals sem falso sucesso:
 * sem organização → 401 (não KPIs zerados/lista vazia com success), e falha real
 * do caso de uso propaga via next(error) em vez de virar "pipeline vazio".
 */

vi.mock('../../../../lib/logger.js', () => ({
  logger: { error: vi.fn(), info: vi.fn(), warn: vi.fn(), debug: vi.fn() },
}));
vi.mock('../../../../shared/services/crmEventBus.js', () => ({
  publishCrmStageChange: vi.fn(),
}));

const { Crm360Controller } = await import('../Crm360Controller.js');
const {
  crmDealItemSchema,
  crmDocumentSchema,
  crmDocumentSignatureRequestSchema,
  crmDocumentUpdateSchema,
  crmProductSchema,
} = await import('../../crm360.schema.js');

function makeRes() {
  const res: any = {};
  res.status = vi.fn(() => res);
  res.json = vi.fn(() => res);
  return res;
}

function makeController(overrides: Record<string, unknown> = {}) {
  const useCases = {
    getOverview: vi.fn().mockResolvedValue({ kpis: { openDeals: 3 } }),
    getDeals: vi.fn().mockResolvedValue([{ id: 'deal-1' }]),
    ...overrides,
  };
  return { controller: new Crm360Controller(useCases as never), useCases };
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe('Crm360Controller.getOverview — sem falso sucesso', () => {
  it('sem organização na sessão → 401 success:false, sem chamar o caso de uso', async () => {
    const { controller, useCases } = makeController();
    const res = makeRes();
    await controller.getOverview({ user: {} } as never, res, vi.fn());
    expect(res.status).toHaveBeenCalledWith(401);
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ success: false }));
    expect(useCases.getOverview).not.toHaveBeenCalled();
  });

  it('falha do caso de uso propaga via next(error), sem KPIs zerados', async () => {
    const boom = new Error('banco indisponível');
    const { controller } = makeController({
      getOverview: vi.fn().mockRejectedValue(boom),
    });
    const res = makeRes();
    const next = vi.fn();
    await controller.getOverview({ user: { organizationId: 'org-1' } } as never, res, next);
    expect(next).toHaveBeenCalledWith(boom);
    expect(res.json).not.toHaveBeenCalled();
  });

  it('caminho feliz devolve os dados da organização da sessão', async () => {
    const { controller, useCases } = makeController();
    const res = makeRes();
    await controller.getOverview({ user: { organizationId: 'org-1' } } as never, res, vi.fn());
    expect(useCases.getOverview).toHaveBeenCalledWith('org-1');
    expect(res.json).toHaveBeenCalledWith({
      success: true,
      data: { kpis: { openDeals: 3 } },
    });
  });
});

describe('Crm360Controller.getDeals — sem falso sucesso', () => {
  it('sem organização na sessão → 401, não 200 + []', async () => {
    const { controller, useCases } = makeController();
    const res = makeRes();
    await controller.getDeals({ user: {} } as never, res, vi.fn());
    expect(res.status).toHaveBeenCalledWith(401);
    expect(useCases.getDeals).not.toHaveBeenCalled();
  });

  it('falha do caso de uso propaga via next(error), não 200 + []', async () => {
    const boom = new Error('RLS negou a leitura');
    const { controller } = makeController({
      getDeals: vi.fn().mockRejectedValue(boom),
    });
    const res = makeRes();
    const next = vi.fn();
    await controller.getDeals({ user: { organizationId: 'org-1' } } as never, res, next);
    expect(next).toHaveBeenCalledWith(boom);
    expect(res.json).not.toHaveBeenCalled();
  });

  it('lista vazia real continua 200 + []', async () => {
    const { controller } = makeController({
      getDeals: vi.fn().mockResolvedValue([]),
    });
    const res = makeRes();
    await controller.getDeals({ user: { organizationId: 'org-1' } } as never, res, vi.fn());
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json).toHaveBeenCalledWith([]);
  });
});

describe('Crm360Controller pipelines/board/mover/converter — 401/400, não 500 (8ª frente)', () => {
  it('sem usuário/organização → 401 nos quatro handlers, sem chamar caso de uso', async () => {
    const useCases = {
      getPipelines: vi.fn(),
      getBoardLeads: vi.fn(),
      updateLeadStage: vi.fn(),
      convertLead: vi.fn(),
    };
    const { controller } = makeController(useCases);
    for (const handler of [
      controller.getPipelines,
      controller.getBoardLeads,
      controller.moveRecord,
      controller.convertLead,
    ]) {
      const res = makeRes();
      await handler({ query: {}, params: { id: 'lead-1' }, body: {} } as never, res, vi.fn());
      expect(res.status).toHaveBeenCalledWith(401);
      expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ success: false }));
    }
    expect(useCases.getPipelines).not.toHaveBeenCalled();
    expect(useCases.getBoardLeads).not.toHaveBeenCalled();
    expect(useCases.updateLeadStage).not.toHaveBeenCalled();
    expect(useCases.convertLead).not.toHaveBeenCalled();
  });

  it('board com funnel/pipelineId não-string (query repetida) → 400', async () => {
    const getBoardLeads = vi.fn();
    const { controller } = makeController({ getBoardLeads });
    const res = makeRes();
    await controller.getBoardLeads(
      { user: { organizationId: 'org-1' }, query: { pipelineId: ['a', 'b'] } } as never,
      res,
      vi.fn(),
    );
    expect(res.status).toHaveBeenCalledWith(400);
    expect(getBoardLeads).not.toHaveBeenCalled();
  });

  it('board normaliza funnel/pipelineId com trim e vazio vira ausente', async () => {
    const getBoardLeads = vi.fn().mockResolvedValue({ stages: [], leads: [] });
    const { controller } = makeController({ getBoardLeads });
    const res = makeRes();
    await controller.getBoardLeads(
      { user: { organizationId: 'org-1' }, query: { funnel: ' Lead ', pipelineId: '  ' } } as never,
      res,
      vi.fn(),
    );
    expect(getBoardLeads).toHaveBeenCalledWith('org-1', 'Lead', undefined);
    expect(res.json).toHaveBeenCalledWith({ success: true, data: { stages: [], leads: [] } });
  });

  it('mover sem body/stageId válido → 400, sem chamar caso de uso', async () => {
    const updateLeadStage = vi.fn();
    const { controller } = makeController({ updateLeadStage });
    for (const body of [null, {}, { stageId: '  ' }, { stageId: 42 }]) {
      const res = makeRes();
      await controller.moveRecord(
        {
          user: { organizationId: 'org-1', id: 'user-1' },
          params: { id: 'lead-1' },
          body,
        } as never,
        res,
        vi.fn(),
      );
      expect(res.status).toHaveBeenCalledWith(400);
    }
    expect(updateLeadStage).not.toHaveBeenCalled();
  });

  it('mover com stageId válido normaliza trim e repassa ator', async () => {
    const updateLeadStage = vi.fn().mockResolvedValue({ id: 'lead-1' });
    const { controller } = makeController({ updateLeadStage });
    const res = makeRes();
    await controller.moveRecord(
      {
        user: { organizationId: 'org-1', id: 'user-1' },
        params: { id: 'lead-1' },
        body: { stageId: ' stage-1 ' },
      } as never,
      res,
      vi.fn(),
    );
    expect(updateLeadStage).toHaveBeenCalledWith('org-1', 'lead-1', 'stage-1', undefined, 'user-1');
    expect(res.json).toHaveBeenCalledWith({ success: true, data: { id: 'lead-1' } });
  });

  it('FIX-PIPELINES-38: artefato de cópia em funnel/pipelineId/stageId normaliza; só-invisível é ausente/400', async () => {
    const getBoardLeads = vi.fn().mockResolvedValue({ stages: [], leads: [] });
    const updateLeadStage = vi.fn().mockResolvedValue({ id: 'lead-1' });
    const { controller } = makeController({ getBoardLeads, updateLeadStage });
    await controller.getBoardLeads(
      {
        user: { organizationId: 'org-1' },
        query: { funnel: 'Ｌｅａｄ', pipelineId: '\u200b\ufeff' },
      } as never,
      makeRes(),
      vi.fn(),
    );
    expect(getBoardLeads).toHaveBeenCalledWith('org-1', 'Lead', undefined);
    await controller.moveRecord(
      {
        user: { organizationId: 'org-1', id: 'user-1' },
        params: { id: 'lead-1' },
        body: { stageId: 'ｓｔａｇｅ\u200b-１' },
      } as never,
      makeRes(),
      vi.fn(),
    );
    expect(updateLeadStage).toHaveBeenCalledWith('org-1', 'lead-1', 'stage-1', undefined, 'user-1');
    const res = makeRes();
    await controller.moveRecord(
      {
        user: { organizationId: 'org-1', id: 'user-1' },
        params: { id: 'lead-1' },
        body: { stageId: '\u200b\ufeff' },
      } as never,
      res,
      vi.fn(),
    );
    expect(res.status).toHaveBeenCalledWith(400);
    expect(updateLeadStage).toHaveBeenCalledTimes(1);
  });

  it('FIX-PIPELINES-39: leadId/expectedCloseDate de cópia normalizam; só-invisível é ausente/400', async () => {
    const updateLeadStage = vi.fn().mockResolvedValue({ id: 'lead-1' });
    const convertLead = vi.fn().mockResolvedValue({ id: 'lead-1' });
    const { controller } = makeController({ updateLeadStage, convertLead });
    await controller.moveRecord(
      {
        user: { organizationId: 'org-1', id: 'user-1' },
        params: { id: 'ｌｅａｄ\u200b-１' },
        body: { stageId: 'stage-1', expectedCloseDate: '２０２６-１２-３１\ufeff' },
      } as never,
      makeRes(),
      vi.fn(),
    );
    expect(updateLeadStage).toHaveBeenCalledWith(
      'org-1',
      'lead-1',
      'stage-1',
      new Date('2026-12-31'),
      'user-1',
    );
    await controller.moveRecord(
      {
        user: { organizationId: 'org-1', id: 'user-1' },
        params: { id: 'lead-1' },
        body: { stageId: 'stage-1', expectedCloseDate: '\u200b\ufeff' },
      } as never,
      makeRes(),
      vi.fn(),
    );
    expect(updateLeadStage).toHaveBeenLastCalledWith(
      'org-1',
      'lead-1',
      'stage-1',
      undefined,
      'user-1',
    );
    await controller.convertLead(
      {
        user: { organizationId: 'org-1', id: 'user-1' },
        params: { id: 'ｌｅａｄ-１' },
      } as never,
      makeRes(),
      vi.fn(),
    );
    expect(convertLead).toHaveBeenCalledWith('org-1', 'lead-1');
    for (const request of [
      {
        params: { id: 'lead-1' },
        body: { stageId: 'stage-1', expectedCloseDate: 'ｎａｏ-ｄａｔａ' },
      },
      {
        params: { id: '\u200b\ufeff' },
        body: { stageId: 'stage-1' },
      },
    ]) {
      const res = makeRes();
      await controller.moveRecord(
        {
          user: { organizationId: 'org-1', id: 'user-1' },
          ...request,
        } as never,
        res,
        vi.fn(),
      );
      expect(res.status).toHaveBeenCalledWith(400);
    }
    expect(updateLeadStage).toHaveBeenCalledTimes(2);
  });

  it('FIX-PIPELINES-40: leadId/id dos itens do deal de cópia normalizam; só-invisível é 400', async () => {
    const getDealItems = vi.fn().mockResolvedValue([{ id: 'item-1' }]);
    const addDealItem = vi.fn().mockResolvedValue({ id: 'item-1' });
    const removeDealItem = vi.fn().mockResolvedValue(undefined);
    const { controller } = makeController({ getDealItems, addDealItem, removeDealItem });
    const user = { organizationId: 'org-1', id: 'user-1' };
    await controller.getDealItems(
      { user, params: { leadId: 'ｌｅａｄ\u200b-１' } } as never,
      makeRes(),
      vi.fn(),
    );
    expect(getDealItems).toHaveBeenCalledWith('org-1', 'lead-1');
    await controller.addDealItem(
      { user, params: { leadId: 'ｌｅａｄ-１' }, body: { productId: 'prod-1' } } as never,
      makeRes(),
      vi.fn(),
    );
    expect(addDealItem).toHaveBeenCalledWith('org-1', 'lead-1', { productId: 'prod-1' }, 'user-1');
    const removeRes = makeRes();
    removeRes.send = vi.fn(() => removeRes);
    await controller.removeDealItem(
      { user, params: { leadId: 'lead-1', id: 'ｉｔｅｍ\ufeff-１' } } as never,
      removeRes,
      vi.fn(),
    );
    expect(removeDealItem).toHaveBeenCalledWith('org-1', 'lead-1', 'item-1');
    for (const [handler, request] of [
      [controller.getDealItems, { params: { leadId: '\u200b\ufeff' } }],
      [controller.addDealItem, { params: { leadId: '\u200b\ufeff' }, body: {} }],
      [controller.removeDealItem, { params: { leadId: 'lead-1', id: '\u200b\ufeff' } }],
    ] as const) {
      const res = makeRes();
      res.send = vi.fn(() => res);
      await handler({ user, ...request } as never, res, vi.fn());
      expect(res.status).toHaveBeenCalledWith(400);
    }
    expect(getDealItems).toHaveBeenCalledTimes(1);
    expect(addDealItem).toHaveBeenCalledTimes(1);
    expect(removeDealItem).toHaveBeenCalledTimes(1);
  });

  it('FIX-PIPELINES-41: id/leadId/status dos documentos de cópia normalizam; só-invisível é 400/ausente', async () => {
    const listDocuments = vi.fn().mockResolvedValue([{ id: 'doc-1' }]);
    const updateDocumentContent = vi.fn().mockResolvedValue({ id: 'doc-1' });
    const listDocumentVersions = vi.fn().mockResolvedValue([{ id: 'v-1' }]);
    const updateDocumentStatus = vi.fn().mockResolvedValue({ id: 'doc-1' });
    const requestDocumentSignature = vi.fn().mockResolvedValue({ id: 'sig-1' });
    const { controller } = makeController({
      listDocuments,
      updateDocumentContent,
      listDocumentVersions,
      updateDocumentStatus,
      requestDocumentSignature,
    });
    const user = { organizationId: 'org-1', id: 'user-1' };
    await controller.listDocuments(
      { user, query: { leadId: 'ｌｅａｄ\u200b-１' } } as never,
      makeRes(),
      vi.fn(),
    );
    expect(listDocuments).toHaveBeenCalledWith('org-1', 'lead-1');
    await controller.listDocuments(
      { user, query: { leadId: '\u200b\ufeff' } } as never,
      makeRes(),
      vi.fn(),
    );
    expect(listDocuments).toHaveBeenLastCalledWith('org-1', undefined);
    await controller.updateDocumentContent(
      { user, params: { id: 'ｄｏｃ\u200b-１' }, body: { content: 'x' } } as never,
      makeRes(),
      vi.fn(),
    );
    expect(updateDocumentContent).toHaveBeenCalledWith(
      'org-1',
      'doc-1',
      { content: 'x' },
      'user-1',
    );
    await controller.listDocumentVersions(
      { user, params: { id: 'ｄｏｃ-１' } } as never,
      makeRes(),
      vi.fn(),
    );
    expect(listDocumentVersions).toHaveBeenCalledWith('org-1', 'doc-1');
    await controller.updateDocumentStatus(
      { user, params: { id: 'ｄｏｃ-１' }, body: { status: 'ＡＰＰＲＯＶＥＤ\ufeff' } } as never,
      makeRes(),
      vi.fn(),
    );
    expect(updateDocumentStatus).toHaveBeenCalledWith('org-1', 'doc-1', 'APPROVED', 'user-1');
    await controller.requestDocumentSignature(
      { user, params: { id: 'ｄｏｃ-１' }, body: {} } as never,
      makeRes(),
      vi.fn(),
    );
    expect(requestDocumentSignature).toHaveBeenCalledWith('org-1', 'doc-1', 'user-1', {});
    for (const [handler, request] of [
      [controller.updateDocumentContent, { params: { id: '\u200b\ufeff' }, body: {} }],
      [controller.listDocumentVersions, { params: { id: '\u200b\ufeff' } }],
      [
        controller.updateDocumentStatus,
        { params: { id: 'doc-1' }, body: { status: '\u200b\ufeff' } },
      ],
      [controller.requestDocumentSignature, { params: { id: '\u200b\ufeff' }, body: {} }],
    ] as const) {
      const res = makeRes();
      await handler({ user, ...request } as never, res, vi.fn());
      expect(res.status).toHaveBeenCalledWith(400);
    }
    expect(updateDocumentContent).toHaveBeenCalledTimes(1);
    expect(listDocumentVersions).toHaveBeenCalledTimes(1);
    expect(updateDocumentStatus).toHaveBeenCalledTimes(1);
    expect(requestDocumentSignature).toHaveBeenCalledTimes(1);
  });

  it('FIX-PIPELINES-42: busca/campos máquina de produto de cópia normalizam; só-invisível é ausente/400', async () => {
    const listProducts = vi.fn().mockResolvedValue([{ id: 'prod-1' }]);
    const createProduct = vi.fn().mockResolvedValue({ id: 'prod-1' });
    const { controller } = makeController({ listProducts, createProduct });
    const user = { organizationId: 'org-1', id: 'user-1' };
    await controller.listProducts(
      { user, query: { q: 'ＳＫＵ\u200b-１' } } as never,
      makeRes(),
      vi.fn(),
    );
    expect(listProducts).toHaveBeenCalledWith('org-1', 'SKU-1');
    await controller.listProducts(
      { user, query: { q: '\u200b\ufeff' } } as never,
      makeRes(),
      vi.fn(),
    );
    expect(listProducts).toHaveBeenLastCalledWith('org-1', undefined);
    await controller.createProduct(
      {
        user,
        body: {
          name: 'Ｐｌａｎｏ\u200b Pro',
          sku: 'ＳＫＵ-１',
          type: 'Ｓｅｒｖｉｃｏ',
          category: 'Ｓａúｄｅ\ufeff',
          unit: 'ｕｎ',
          currency: 'ｂｒｌ',
          price: 10,
        },
      } as never,
      makeRes(),
      vi.fn(),
    );
    expect(createProduct).toHaveBeenCalledWith(
      'org-1',
      expect.objectContaining({
        name: 'Plano Pro',
        sku: 'SKU-1',
        type: 'Servico',
        category: 'Saúde',
        unit: 'un',
        currency: 'brl',
        price: 10,
      }),
    );
    const res = makeRes();
    await controller.createProduct(
      { user, body: { name: 'Plano', type: '\u200b\ufeff', price: 10 } } as never,
      res,
      vi.fn(),
    );
    expect(res.status).toHaveBeenCalledWith(400);
    expect(createProduct).toHaveBeenCalledTimes(1);
  });

  it('FIX-PIPELINES-43: campos máquina da criação de documento de cópia normalizam; só-invisível é ausente/400', async () => {
    const createDocument = vi.fn().mockResolvedValue({ id: 'doc-1' });
    const { controller } = makeController({ createDocument });
    const user = { organizationId: 'org-1', id: 'user-1' };
    await controller.createDocument(
      {
        user,
        body: {
          number: 'ＰＲＯＰ\u200b-１',
          type: 'Ｐｒｏｐｏｓｔａ',
          status: 'Ｒａｓｃｕｎｈｏ\ufeff',
          title: 'Ｐｒｏｐｏｓｔａ\u200b Ｃｏｍｅｒｃｉａｌ',
          currency: 'ｂｒｌ',
          leadId: 'ｌｅａｄ\u200b-１',
          companyId: 'ｃｏｍｐａｎｙ-１',
          contactId: '\u200b\ufeff',
          lineItems: [
            {
              productId: 'ｐｒｏｄ\u200b-１',
              name: 'Ｐｌａｎｏ\u200b Pro',
              sku: 'ＳＫＵ-１',
              quantity: 1,
              unitPrice: 10,
            },
          ],
        },
      } as never,
      makeRes(),
      vi.fn(),
    );
    expect(createDocument).toHaveBeenCalledWith(
      'org-1',
      expect.objectContaining({
        number: 'PROP-1',
        type: 'Proposta',
        status: 'Rascunho',
        title: 'Proposta Comercial',
        currency: 'brl',
        leadId: 'lead-1',
        companyId: 'company-1',
        contactId: null,
        lineItems: [
          expect.objectContaining({
            productId: 'prod-1',
            name: 'Plano Pro',
            sku: 'SKU-1',
          }),
        ],
      }),
      'user-1',
    );
    const res = makeRes();
    await controller.createDocument(
      {
        user,
        body: {
          type: '\u200b\ufeff',
          title: 'Proposta',
          lineItems: [{ name: 'Plano', quantity: 1, unitPrice: 10 }],
        },
      } as never,
      res,
      vi.fn(),
    );
    expect(res.status).toHaveBeenCalledWith(400);
    expect(createDocument).toHaveBeenCalledTimes(1);
    // Parse da rota (antes do controller) também normaliza enum/moeda/id de cópia.
    const parsed = crmDocumentSchema.parse({
      type: 'Ｐｒｏｐｏｓｔａ',
      status: '\u200b\ufeff',
      title: 'Ｐｒｏｐｏｓｔａ',
      currency: 'ｂｒｌ',
      leadId: 'ｌｅａｄ\u200b-１',
      contactId: '\u200b\ufeff',
      lineItems: [{ name: 'Ｐｌａｎｏ', sku: 'ＳＫＵ-１', quantity: 1, unitPrice: 10 }],
    });
    expect(parsed).toMatchObject({
      type: 'Proposta',
      status: 'Rascunho',
      title: 'Proposta',
      currency: 'brl',
      leadId: 'lead-1',
      contactId: null,
      lineItems: [expect.objectContaining({ name: 'Plano', sku: 'SKU-1' })],
    });
  });

  it('FIX-PIPELINES-44: produto/item/edição/assinatura de cópia normalizam; só-invisível é ausente/400', async () => {
    const addDealItem = vi.fn().mockResolvedValue({ id: 'item-1' });
    const updateDocumentContent = vi.fn().mockResolvedValue({ id: 'doc-1' });
    const requestDocumentSignature = vi.fn().mockResolvedValue({ id: 'sig-1' });
    const { controller } = makeController({
      addDealItem,
      updateDocumentContent,
      requestDocumentSignature,
    });
    const user = { organizationId: 'org-1', id: 'user-1' };

    await controller.addDealItem(
      {
        user,
        params: { leadId: 'lead-1' },
        body: {
          productId: 'ｐｒｏｄ\u200b-１',
          name: 'Ｐｌａｎｏ\u200b Pro',
          sku: 'ＳＫＵ-１',
          quantity: 1,
          unitPrice: 10,
        },
      } as never,
      makeRes(),
      vi.fn(),
    );
    expect(addDealItem).toHaveBeenCalledWith(
      'org-1',
      'lead-1',
      expect.objectContaining({ productId: 'prod-1', name: 'Plano Pro', sku: 'SKU-1' }),
      'user-1',
    );

    await controller.updateDocumentContent(
      {
        user,
        params: { id: 'doc-1' },
        body: {
          title: 'Ｐｒｏｐｏｓｔａ\u200b Ｒｅｖｉｓａｄａ',
          currency: 'ｂｒｌ',
          validUntil: '２０２７-０１-３１Ｔ００:００:００.０００Ｚ',
          dueDate: '\u200b\ufeff',
          changeReason: 'Ａｊｕｓｔｅ\u200b comercial',
          lineItems: [
            {
              productId: 'ｐｒｏｄ-１',
              name: 'Ｐｌａｎｏ',
              sku: '\u200b\ufeff',
              quantity: 1,
              unitPrice: 10,
            },
          ],
        },
      } as never,
      makeRes(),
      vi.fn(),
    );
    expect(updateDocumentContent).toHaveBeenCalledWith(
      'org-1',
      'doc-1',
      expect.objectContaining({
        title: 'Proposta Revisada',
        currency: 'brl',
        validUntil: '2027-01-31T00:00:00.000Z',
        dueDate: null,
        changeReason: 'Ajuste comercial',
        lineItems: [expect.objectContaining({ productId: 'prod-1', name: 'Plano', sku: null })],
      }),
      'user-1',
    );

    await controller.requestDocumentSignature(
      {
        user,
        params: { id: 'doc-1' },
        body: {
          signerEmail: 'ａｎａ\u200b＠ｅｘｅｍｐｌｏ.ｃｏｍ.ｂｒ',
          signerName: 'Ａｎａ\u200b Silva',
        },
      } as never,
      makeRes(),
      vi.fn(),
    );
    expect(requestDocumentSignature).toHaveBeenCalledWith('org-1', 'doc-1', 'user-1', {
      signerEmail: 'ana@exemplo.com.br',
      signerName: 'Ana Silva',
    });
    await controller.requestDocumentSignature(
      {
        user,
        params: { id: 'doc-1' },
        body: { signerEmail: '\u200b\ufeff', signerName: '\u200b\ufeff' },
      } as never,
      makeRes(),
      vi.fn(),
    );
    expect(requestDocumentSignature).toHaveBeenLastCalledWith('org-1', 'doc-1', 'user-1', {});

    const res = makeRes();
    await controller.updateDocumentContent(
      {
        user,
        params: { id: 'doc-1' },
        body: {
          title: '\u200b\ufeff',
          lineItems: [{ name: 'Plano', quantity: 1, unitPrice: 10 }],
        },
      } as never,
      res,
      vi.fn(),
    );
    expect(res.status).toHaveBeenCalledWith(400);
    expect(updateDocumentContent).toHaveBeenCalledTimes(1);

    expect(
      crmProductSchema.parse({
        name: 'Ｐｌａｎｏ',
        sku: '\u200b\ufeff',
        type: 'Ｓｅｒｖｉｃｏ',
        category: 'Ｓａúｄｅ',
        unit: 'ｕｎ',
        currency: 'ｂｒｌ',
        price: 10,
      }),
    ).toMatchObject({
      name: 'Plano',
      sku: null,
      type: 'Servico',
      category: 'Saúde',
      unit: 'un',
      currency: 'brl',
    });
    expect(
      crmDealItemSchema.parse({
        productId: '\u200b\ufeff',
        name: 'Ｐｌａｎｏ',
        sku: 'ＳＫＵ-１',
        unitPrice: 10,
      }),
    ).toMatchObject({ productId: null, name: 'Plano', sku: 'SKU-1' });
    expect(
      crmDocumentUpdateSchema.parse({
        title: 'Ｐｒｏｐｏｓｔａ',
        currency: 'ｂｒｌ',
        validUntil: '２０２７-０１-３１Ｔ００:００:００.０００Ｚ',
        dueDate: '\u200b\ufeff',
        changeReason: '\u200b\ufeff',
        lineItems: [{ name: 'Ｐｌａｎｏ', quantity: 1, unitPrice: 10 }],
      }),
    ).toMatchObject({
      title: 'Proposta',
      currency: 'brl',
      validUntil: '2027-01-31T00:00:00.000Z',
      dueDate: null,
      changeReason: null,
    });
    expect(
      crmDocumentSignatureRequestSchema.parse({
        signerEmail: 'ａｎａ＠ｅｘｅｍｐｌｏ.ｃｏｍ',
        signerName: '\u200b\ufeff',
      }),
    ).toEqual({ signerEmail: 'ana@exemplo.com' });
  });
});

describe('Crm360Controller identidade da sessão/token público — FIX-PIPELINES-45', () => {
  it('org/ator/token/reconcile de cópia normalizam; só-invisível não consulta fantasma', async () => {
    const getOverview = vi.fn().mockResolvedValue({ kpis: {} });
    const updateDocumentStatus = vi.fn().mockResolvedValue({ id: 'doc-1' });
    const recordDocumentView = vi.fn().mockResolvedValue({ id: 'doc-1' });
    const reconcileFaturaStripePayment = vi.fn().mockResolvedValue({ id: 'doc-1' });
    const { controller } = makeController({
      getOverview,
      updateDocumentStatus,
      recordDocumentView,
      reconcileFaturaStripePayment,
    });
    const user = { organizationId: 'ｏｒｇ\u200b-１', id: 'ｕｓｅｒ\ufeff-１' };

    await controller.getOverview({ user } as never, makeRes(), vi.fn());
    expect(getOverview).toHaveBeenCalledWith('org-1');

    await controller.updateDocumentStatus(
      { user, params: { id: 'ｄｏｃ-１' }, body: { status: 'Ａｐｒｏｖａｄｏ' } } as never,
      makeRes(),
      vi.fn(),
    );
    expect(updateDocumentStatus).toHaveBeenCalledWith('org-1', 'doc-1', 'Aprovado', 'user-1');

    await controller.viewPublicDocument(
      { params: { token: 'ｔｏｋ\u200b-１２３' } } as never,
      makeRes(),
      vi.fn(),
    );
    expect(recordDocumentView).toHaveBeenCalledWith('tok-123');

    const resInvisible = makeRes();
    await controller.viewPublicDocument(
      { params: { token: '\u200b\ufeff' } } as never,
      resInvisible,
      vi.fn(),
    );
    expect(resInvisible.status).toHaveBeenCalledWith(404);
    expect(recordDocumentView).toHaveBeenCalledTimes(1);

    await controller.reconcileFaturaStripePayment(
      {
        user,
        params: { id: 'ｄｏｃ-１' },
        body: { connectionId: 'ｃｏｎｎ\u200b-１', paymentIntentId: 'ｐｉ\ufeff_１２３' },
      } as never,
      makeRes(),
      vi.fn(),
    );
    expect(reconcileFaturaStripePayment).toHaveBeenCalledWith(
      'org-1',
      'doc-1',
      'conn-1',
      'pi_123',
      'user-1',
    );

    const resOrg = makeRes();
    await controller.getOverview(
      { user: { organizationId: '\u200b\ufeff', id: 'user-1' } } as never,
      resOrg,
      vi.fn(),
    );
    expect(resOrg.status).toHaveBeenCalledWith(401);
    expect(getOverview).toHaveBeenCalledTimes(1);
  });
});
