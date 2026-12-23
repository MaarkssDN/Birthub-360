/**
 * FIX-LEADS-69 — fronteira HTTP do Copiloto: artefato de cópia (fullwidth/invisível)
 * em enum/id/código/filtro casa a forma limpa; só-invisível falha explícito sem
 * alargar filtro nem chegar ao use case. Texto livre preserva a grafia.
 */
import { describe, expect, it, vi } from 'vitest';

vi.mock('../../../../lib/audit/audit.service.js', () => ({
  AuditService: { log: vi.fn().mockResolvedValue(undefined) },
}));
vi.mock('../../../../lib/storage/index.js', () => ({
  getUploadUrl: vi.fn().mockResolvedValue({ signedUrl: 'https://example.invalid/upload' }),
}));
vi.mock('../../jobs/transcribeConversation.worker.js', () => ({
  enqueueTranscribeConversationJob: vi.fn().mockResolvedValue(undefined),
}));

import { CopilotoIaController } from '../CopilotoIaController.js';

const ZW = '\u200b';

function makeController() {
  const useCases = {
    createConversation: vi.fn().mockResolvedValue({ id: 'conv-1' }),
    listConversations: vi.fn().mockResolvedValue([]),
    getConversation: vi.fn().mockResolvedValue({ id: 'conv-1' }),
    createInsight: vi.fn().mockResolvedValue({ id: 'ins-1' }),
    createCrmFieldSuggestion: vi.fn().mockResolvedValue({ id: 'sug-1' }),
    getNextBestAction: vi.fn().mockResolvedValue({ action: 'CALL' }),
  };
  const writebackUseCases = {
    upsertFieldMapping: vi.fn().mockResolvedValue({ id: 'map-1' }),
  };
  const controller = new CopilotoIaController(useCases as never, writebackUseCases as never);
  return { controller, useCases, writebackUseCases };
}

function invoke(handler: (req: never, res: never, next: never) => Promise<void>, req: object) {
  const res = {
    status: vi.fn().mockReturnThis(),
    json: vi.fn().mockReturnThis(),
    send: vi.fn().mockReturnThis(),
  };
  const next = vi.fn();
  const fullReq = { user: { id: 'user-1', organizationId: 'org-1' }, ip: '127.0.0.1', ...req };
  return handler(fullReq as never, res as never, next as never).then(() => ({ res, next }));
}

describe('CopilotoIaController — artefato de cópia na fronteira HTTP (FIX-LEADS-69)', () => {
  it('createConversation: source/leadId em variante casam a forma limpa, opcional só-invisível vale ausente, título preserva grafia', async () => {
    const { controller, useCases } = makeController();
    const { next } = await invoke(controller.createConversation, {
      body: {
        source: `ＷＨＡＴＳＡＰＰ${ZW}`,
        title: 'Ｒｅｕｎｉãｏ semanal',
        leadId: `ｌｅａｄ-１${ZW}`,
        companyId: ZW,
      },
    });
    expect(next).not.toHaveBeenCalled();
    expect(useCases.createConversation).toHaveBeenCalledWith(
      'org-1',
      expect.objectContaining({
        source: 'WHATSAPP',
        title: 'Ｒｅｕｎｉãｏ semanal',
        leadId: 'lead-1',
        companyId: undefined,
      }),
      'user-1',
    );
  });

  it('listConversations: status/leadId em variante filtram pela forma limpa', async () => {
    const { controller, useCases } = makeController();
    const { next } = await invoke(controller.listConversations, {
      query: { status: `ＲＥＡＤＹ${ZW}`, leadId: `ｌｅａｄ-１${ZW}` },
    });
    expect(next).not.toHaveBeenCalled();
    expect(useCases.listConversations).toHaveBeenCalledWith('org-1', {
      status: 'READY',
      leadId: 'lead-1',
      companyId: undefined,
      contactId: undefined,
    });
  });

  it('listConversations: filtro informado só-invisível falha explícito sem alargar a lista', async () => {
    const { controller, useCases } = makeController();
    const { next } = await invoke(controller.listConversations, {
      query: { status: ZW },
    });
    expect(useCases.listConversations).not.toHaveBeenCalled();
    expect(next).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 400 }));
  });

  it('createCrmFieldSuggestion: entityType/entityId/fieldCode em variante casam a forma limpa', async () => {
    const { controller, useCases } = makeController();
    const { next } = await invoke(controller.createCrmFieldSuggestion, {
      params: { id: `ｃｏｎｖ-１${ZW}` },
      body: {
        entityType: `ＬＥＡＤ${ZW}`,
        entityId: `ｌｅａｄ-１${ZW}`,
        fieldCode: `ｐｈｏｎｅ${ZW}`,
        suggestedValue: '+55 11 99999-0000',
      },
    });
    expect(next).not.toHaveBeenCalled();
    expect(useCases.createCrmFieldSuggestion).toHaveBeenCalledWith(
      'org-1',
      'conv-1',
      expect.objectContaining({ entityType: 'LEAD', entityId: 'lead-1', fieldCode: 'phone' }),
    );
  });

  it('createCrmFieldSuggestion: suggestedValue só-invisível é campo obrigatório ausente (400, sem use case)', async () => {
    const { controller, useCases } = makeController();
    const { next } = await invoke(controller.createCrmFieldSuggestion, {
      params: { id: 'conv-1' },
      body: {
        entityType: 'LEAD',
        entityId: 'lead-1',
        fieldCode: 'phone',
        suggestedValue: ZW,
      },
    });
    expect(useCases.createCrmFieldSuggestion).not.toHaveBeenCalled();
    expect(next).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 400 }));
  });

  it('upsertBitrixFieldMapping: entityType/semanticField/bitrixFieldCode em variante casam a forma limpa', async () => {
    const { controller, writebackUseCases } = makeController();
    const { next } = await invoke(controller.upsertBitrixFieldMapping, {
      body: {
        entityType: `ＬＥＡＤ${ZW}`,
        semanticField: `ｐｈｏｎｅ${ZW}`,
        bitrixFieldCode: `ＵＦ＿ＣＲＭ＿１２３${ZW}`,
      },
    });
    expect(next).not.toHaveBeenCalled();
    expect(writebackUseCases.upsertFieldMapping).toHaveBeenCalledWith('org-1', {
      entityType: 'LEAD',
      semanticField: 'phone',
      bitrixFieldCode: 'UF_CRM_123',
    });
  });

  it('createInsight: type em variante casa a forma limpa e evidenceSegmentIds limpa/deduplica/descarta não-string e só-invisível', async () => {
    const { controller, useCases } = makeController();
    const { next } = await invoke(controller.createInsight, {
      params: { id: 'conv-1' },
      body: {
        type: `ＯＢＪＥＣＴＩＯＮ${ZW}`,
        valueJson: {},
        evidenceSegmentIds: [`ｓｅｇ-１${ZW}`, 'seg-1', ZW, 42, null],
      },
    });
    expect(next).not.toHaveBeenCalled();
    expect(useCases.createInsight).toHaveBeenCalledWith(
      'org-1',
      'conv-1',
      expect.objectContaining({ type: 'OBJECTION', evidenceSegmentIds: ['seg-1'] }),
    );
  });

  it('parâmetro de rota em variante casa a forma limpa; só-invisível falha explícito', async () => {
    const { controller, useCases } = makeController();
    const ok = await invoke(controller.getNextBestAction, {
      params: { leadId: `ｌｅａｄ-１${ZW}` },
    });
    expect(ok.next).not.toHaveBeenCalled();
    expect(useCases.getNextBestAction).toHaveBeenCalledWith('org-1', 'lead-1');

    const bad = await invoke(controller.getConversation, { params: { id: ZW } });
    expect(useCases.getConversation).not.toHaveBeenCalled();
    expect(bad.next).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 400 }));
  });
});
