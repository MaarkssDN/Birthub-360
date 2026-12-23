import { describe, expect, it, vi } from 'vitest';
import { requestContext } from '../../../../lib/async-context.js';
import {
  CopilotoIaUseCases,
  canAccessConversation,
  runWithCopilotoSystemActor,
} from '../CopilotoIaUseCases.js';

const conversation = { id: 'conv-1', createdBy: 'dono-1' };

function useCases() {
  const repository = {
    getConversationById: vi.fn(async () => conversation),
    listConversations: vi.fn(async () => [conversation]),
  };
  return { repository, uc: new CopilotoIaUseCases(repository as never) };
}

describe('ownership intra-tenant do copiloto-ia', () => {
  it('SDR não acessa conversa alheia (404) nem legado sem dono; dono e GESTOR acessam', async () => {
    const { uc } = useCases();
    await expect(
      uc.getConversation('org-1', 'conv-1', { userId: 'outro', role: 'SDR' }),
    ).rejects.toMatchObject({ statusCode: 404 });
    await expect(
      uc.getConversation('org-1', 'conv-1', { userId: 'dono-1', role: 'SDR' }),
    ).resolves.toMatchObject({ id: 'conv-1' });
    await expect(
      uc.getConversation('org-1', 'conv-1', { userId: 'gestor', role: 'GESTOR' }),
    ).resolves.toMatchObject({ id: 'conv-1' });
    expect(canAccessConversation({ userId: 'x', role: 'CLOSER' }, null)).toBe(false);
  });

  it('listagem de SDR é escopada ao próprio createdBy; GESTOR lista o tenant', async () => {
    const { repository, uc } = useCases();
    await uc.listConversations('org-1', {}, { userId: 'sdr-1', role: 'SDR' });
    expect(repository.listConversations).toHaveBeenLastCalledWith('org-1', {
      createdBy: 'sdr-1',
    });
    await uc.listConversations('org-1', {}, { userId: 'g-1', role: 'GESTOR' });
    expect(repository.listConversations).toHaveBeenLastCalledWith('org-1', {});
  });

  it.each(['admin', 'gestor', ' ADMIN ', ' GESTOR ', 'UNVERIFIED', 'desconhecido'])(
    'papel legado/desconhecido %s não ganha acesso amplo de gestor',
    async (role) => {
      const { repository, uc } = useCases();
      await expect(
        uc.getConversation('org-1', 'conv-1', { userId: 'outro', role }),
      ).rejects.toMatchObject({ statusCode: 404 });
      await uc.listConversations('org-1', {}, { userId: 'outro', role });
      expect(repository.listConversations).toHaveBeenLastCalledWith('org-1', {
        createdBy: 'outro',
      });
      expect(canAccessConversation({ userId: 'outro', role }, null)).toBe(false);
    },
  );
});

describe('ownership nas mutações (requireState via AsyncLocalStorage)', () => {
  it('SDR alheio não inicia captura em conversa de outro operador; dono inicia', async () => {
    const repository = {
      getConversationState: vi.fn(async () => ({
        status: 'SCHEDULED',
        consentStatus: 'GRANTED',
        title: null,
        audioObjectKey: null,
        audioMimeType: null,
        leadId: null,
        createdBy: 'dono-1',
      })),
      updateConversationStatus: vi.fn(async () => ({ id: 'conv-1' })),
    };
    const uc = new CopilotoIaUseCases(repository as never);
    await expect(
      requestContext.run({ tenantId: 'org-1', userId: 'outro', role: 'SDR' }, () =>
        uc.startCapture('org-1', 'conv-1'),
      ),
    ).rejects.toMatchObject({ statusCode: 404 });
    expect(repository.updateConversationStatus).not.toHaveBeenCalled();
    await expect(
      requestContext.run({ tenantId: 'org-1', userId: 'dono-1', role: 'SDR' }, () =>
        uc.startCapture('org-1', 'conv-1'),
      ),
    ).resolves.toMatchObject({ id: 'conv-1' });
  });
});

describe('ownership em sugestão CRM e coaching', () => {
  it('SDR alheio não aprova sugestão nem lê coaching de conversa de outro operador', async () => {
    const repository = {
      getCrmFieldSuggestionById: vi.fn(async () => ({
        id: 'sug-1',
        conversationId: 'conv-1',
        status: 'PENDING',
      })),
      getConversationState: vi.fn(async () => ({
        status: 'READY',
        consentStatus: 'GRANTED',
        title: null,
        audioObjectKey: null,
        audioMimeType: null,
        leadId: null,
        createdBy: 'dono-1',
      })),
      updateCrmFieldSuggestionStatus: vi.fn(async () => ({ id: 'sug-1' })),
      getCoachingEvaluationByConversation: vi.fn(async () => ({ id: 'coach-1' })),
    };
    const uc = new CopilotoIaUseCases(repository as never);
    const asOther = <T>(fn: () => Promise<T>) =>
      requestContext.run({ tenantId: 'org-1', userId: 'outro', role: 'SDR' }, fn);
    await expect(
      asOther(() => uc.approveCrmFieldSuggestion('org-1', 'sug-1', 'outro')),
    ).rejects.toMatchObject({ statusCode: 404 });
    await expect(asOther(() => uc.getCoachingEvaluation('org-1', 'conv-1'))).rejects.toMatchObject({
      statusCode: 404,
    });
    expect(repository.updateCrmFieldSuggestionStatus).not.toHaveBeenCalled();
    expect(repository.getCoachingEvaluationByConversation).not.toHaveBeenCalled();
  });
});

describe('ownership de lead nos snapshots de deal health', () => {
  it('SDR não cria nem lista snapshot de lead alheio; dono cria', async () => {
    const repository = {
      leadExists: vi.fn(async () => true),
      leadOwnership: vi.fn(async (_org: string, _lead: string, userId: string) =>
        userId === 'dono-1' ? 'own' : 'other',
      ),
      createDealHealthSnapshot: vi.fn(async () => ({ id: 'snap-1' })),
      listDealHealthSnapshots: vi.fn(async () => []),
    };
    const uc = new CopilotoIaUseCases(repository as never);
    const input = { leadId: 'lead-1', score: 80 } as never;
    await expect(
      requestContext.run({ tenantId: 'org-1', userId: 'outro', role: 'SDR' }, () =>
        uc.recordDealHealthSnapshot('org-1', input),
      ),
    ).rejects.toMatchObject({ statusCode: 404 });
    await expect(
      requestContext.run({ tenantId: 'org-1', userId: 'outro', role: 'CLOSER' }, () =>
        uc.listDealHealthSnapshots('org-1', 'lead-1'),
      ),
    ).rejects.toMatchObject({ statusCode: 404 });
    expect(repository.createDealHealthSnapshot).not.toHaveBeenCalled();
    await expect(
      requestContext.run({ tenantId: 'org-1', userId: 'dono-1', role: 'SDR' }, () =>
        uc.recordDealHealthSnapshot('org-1', input),
      ),
    ).resolves.toMatchObject({ id: 'snap-1' });
  });
});

describe('ownership de lead em criação/NBA/SLA WhatsApp', () => {
  it('SDR não vincula conversa nem lê NBA/SLA de lead alheio', async () => {
    const repository = {
      leadExists: vi.fn(async () => true),
      leadOwnership: vi.fn(async () => 'other'),
      createConversation: vi.fn(async () => ({ id: 'conv-9' })),
      latestDealHealthSnapshot: vi.fn(async () => null),
      getWhatsAppMessageTimingsForLead: vi.fn(async () => []),
    };
    const uc = new CopilotoIaUseCases(repository as never);
    const asSdr = <T>(fn: () => Promise<T>) =>
      requestContext.run({ tenantId: 'org-1', userId: 'outro', role: 'SDR' }, fn);
    await expect(
      asSdr(() => uc.createConversation('org-1', { source: 'MANUAL', leadId: 'lead-1' }, 'outro')),
    ).rejects.toMatchObject({ statusCode: 404 });
    await expect(asSdr(() => uc.getNextBestAction('org-1', 'lead-1'))).rejects.toMatchObject({
      statusCode: 404,
    });
    await expect(
      asSdr(() => uc.getWhatsAppResponseTimeStats('org-1', 'lead-1')),
    ).rejects.toMatchObject({ statusCode: 404 });
    expect(repository.createConversation).not.toHaveBeenCalled();
    expect(repository.getWhatsAppMessageTimingsForLead).not.toHaveBeenCalled();
  });
});

describe('ownership de lead em lookup/busca e listagem via ALS', () => {
  it('SDR não resolve nem lista lead alheio; dono e GESTOR resolvem', async () => {
    const lead = { id: 'lead-1', title: 'Alheio', companyName: null, contactName: null };
    const repository = {
      findLeadByLookup: vi.fn(async () => lead),
      searchLeadsByName: vi.fn(async () => [lead]),
      leadOwnership: vi.fn(async (_org: string, _lead: string, userId: string) =>
        userId === 'dono-1' ? 'own' : 'other',
      ),
      listConversations: vi.fn(async () => []),
    };
    const uc = new CopilotoIaUseCases(repository as never);
    const as = <T>(userId: string, role: string, fn: () => Promise<T>) =>
      requestContext.run({ tenantId: 'org-1', userId, role }, fn);
    await expect(as('outro', 'SDR', () => uc.lookupLead('org-1', 'lead-1'))).resolves.toBeNull();
    await expect(as('outro', 'SDR', () => uc.searchLeads('org-1', 'alheio'))).resolves.toEqual([]);
    await expect(as('dono-1', 'SDR', () => uc.lookupLead('org-1', 'lead-1'))).resolves.toEqual(
      lead,
    );
    await expect(as('gestor', 'GESTOR', () => uc.searchLeads('org-1', 'alheio'))).resolves.toEqual([
      lead,
    ]);
    await as('sdr-1', 'SDR', () => uc.listConversations('org-1', {}));
    expect(repository.listConversations).toHaveBeenLastCalledWith('org-1', {
      createdBy: 'sdr-1',
    });
  });

  it('busca de SDR filtra ownership antes do limite: 10 próprios mesmo com alheios antes', async () => {
    const mk = (id: string) => ({ id, title: id, companyName: null, contactName: null });
    const dataset = [
      ...Array.from({ length: 10 }, (_, i) => ({ ...mk(`alheio-${i}`), owner: 'outro' })),
      ...Array.from({ length: 10 }, (_, i) => ({ ...mk(`proprio-${i}`), owner: 'dono-1' })),
    ];
    const repository = {
      // Simula a query real: ownership na query (antes do take) só quando ownerUserId é passado.
      searchLeadsByName: vi.fn(
        async (_org: string, _query: string, limit: number, ownerUserId?: string) =>
          dataset
            .filter((lead) => !ownerUserId || lead.owner === ownerUserId)
            .slice(0, limit)
            .map(({ owner: _owner, ...lead }) => lead),
      ),
      leadOwnership: vi.fn(async (_org: string, leadId: string, userId: string) =>
        leadId.startsWith('proprio-') && userId === 'dono-1' ? 'own' : 'other',
      ),
    };
    const uc = new CopilotoIaUseCases(repository as never);
    const as = <T>(userId: string, role: string, fn: () => Promise<T>) =>
      requestContext.run({ tenantId: 'org-1', userId, role }, fn);

    const sdr = await as('dono-1', 'SDR', () => uc.searchLeads('org-1', 'lead'));
    expect(sdr.map((lead) => lead.id)).toEqual(
      Array.from({ length: 10 }, (_, i) => `proprio-${i}`),
    );
    expect(repository.searchLeadsByName).toHaveBeenLastCalledWith('org-1', 'lead', 10, 'dono-1');

    const gestor = await as('gestor', 'GESTOR', () => uc.searchLeads('org-1', 'lead'));
    expect(gestor).toHaveLength(10);
    expect(repository.searchLeadsByName).toHaveBeenLastCalledWith('org-1', 'lead', 10, undefined);

    const worker = await runWithCopilotoSystemActor(() => uc.searchLeads('org-1', 'lead'));
    expect(worker).toHaveLength(10);
    expect(repository.searchLeadsByName).toHaveBeenLastCalledWith('org-1', 'lead', 10, undefined);
  });

  it('handoff de conversa própria omite deal health de lead que não é mais do operador', async () => {
    const repository = {
      getConversationById: vi.fn(async () => ({
        id: 'conv-1',
        createdBy: 'dono-1',
        leadId: 'lead-1',
        status: 'READY',
        insights: [{ type: 'resumo', valueJson: { text: 'ok' } }],
      })),
      leadOwnership: vi.fn(async () => 'other'),
      latestDealHealthSnapshot: vi.fn(async () => ({ id: 'snap-1', score: 90 })),
      getCoachingEvaluationByConversation: vi.fn(async () => null),
    };
    const uc = new CopilotoIaUseCases(repository as never);
    const handoff = await requestContext.run(
      { tenantId: 'org-1', userId: 'dono-1', role: 'SDR' },
      () => uc.getHandoffSummary('org-1', 'conv-1'),
    );
    expect(handoff.latestDealHealth).toBeNull();
    expect(repository.latestDealHealthSnapshot).not.toHaveBeenCalled();
  });
});

describe('ownership do alvo da sugestão CRM', () => {
  function suggestionUseCases() {
    const repository = {
      getConversationState: vi.fn(async () => ({
        status: 'READY',
        consentStatus: 'GRANTED',
        title: null,
        audioObjectKey: null,
        audioMimeType: null,
        leadId: 'lead-1',
        createdBy: 'dono-1',
      })),
      leadExists: vi.fn(async () => true),
      leadOwnership: vi.fn(async (_org: string, _lead: string, userId: string) =>
        userId === 'dono-1' ? 'own' : 'other',
      ),
      companyExists: vi.fn(async () => false),
      contactExists: vi.fn(async () => true),
      createCrmFieldSuggestion: vi.fn(async () => ({ id: 'sug-1' })),
      getCrmFieldSuggestionById: vi.fn(async () => ({
        id: 'sug-1',
        conversationId: 'conv-1',
        entityType: 'LEAD',
        entityId: 'lead-1',
        status: 'PENDING',
      })),
      updateCrmFieldSuggestionStatus: vi.fn(async () => ({ id: 'sug-1', status: 'APPROVED' })),
    };
    return { repository, uc: new CopilotoIaUseCases(repository as never) };
  }
  const as = <T>(userId: string, role: string, fn: () => Promise<T>) =>
    requestContext.run({ tenantId: 'org-1', userId, role }, fn);
  const input = {
    entityType: 'LEAD' as const,
    entityId: 'lead-1',
    fieldCode: 'principal_dor',
    suggestedValue: 'x',
  };

  it('SDR dono da conversa não cria nem aprova sugestão para lead alheio; dono e GESTOR sim', async () => {
    const { repository, uc } = suggestionUseCases();
    // Conversa própria, lead alvo de outro operador (ex.: lead reassinalado após a conversa).
    repository.leadOwnership.mockResolvedValue('other');
    await expect(
      as('dono-1', 'SDR', () => uc.createCrmFieldSuggestion('org-1', 'conv-1', input)),
    ).rejects.toMatchObject({ statusCode: 404 });
    expect(repository.createCrmFieldSuggestion).not.toHaveBeenCalled();
    repository.leadOwnership.mockImplementation(async (_o: string, _l: string, userId: string) =>
      userId === 'dono-1' ? 'own' : 'other',
    );
    await expect(
      as('dono-1', 'SDR', () => uc.createCrmFieldSuggestion('org-1', 'conv-1', input)),
    ).resolves.toMatchObject({ id: 'sug-1' });
    await expect(
      as('gestor', 'GESTOR', () => uc.createCrmFieldSuggestion('org-1', 'conv-1', input)),
    ).resolves.toMatchObject({ id: 'sug-1' });
  });

  it('aprovação é barrada quando o lead alvo não é mais do operador da conversa', async () => {
    const { repository, uc } = suggestionUseCases();
    repository.leadOwnership.mockResolvedValue('other');
    await expect(
      as('dono-1', 'SDR', () => uc.approveCrmFieldSuggestion('org-1', 'sug-1', 'dono-1')),
    ).rejects.toMatchObject({ statusCode: 404 });
    expect(repository.updateCrmFieldSuggestionStatus).not.toHaveBeenCalled();
    await expect(
      as('gestor', 'GESTOR', () => uc.approveCrmFieldSuggestion('org-1', 'sug-1', 'gestor')),
    ).resolves.toMatchObject({ id: 'sug-1' });
  });

  it('sugestão para company inexistente no tenant é 404 sem gravar', async () => {
    const { repository, uc } = suggestionUseCases();
    await expect(
      as('dono-1', 'SDR', () =>
        uc.createCrmFieldSuggestion('org-1', 'conv-1', {
          ...input,
          entityType: 'COMPANY' as const,
          entityId: 'company-x',
        }),
      ),
    ).rejects.toMatchObject({ statusCode: 404 });
    expect(repository.createCrmFieldSuggestion).not.toHaveBeenCalled();
  });
});

describe('ausência de ator não é worker (fail-closed)', () => {
  it('sem ator HTTP nem contexto de sistema explícito, não lê conversa/lead nem aprova sugestão', async () => {
    const repository = {
      getConversationById: vi.fn(async () => conversation),
      listConversations: vi.fn(async (_org: string, filter: { createdBy?: string }) =>
        filter.createdBy === conversation.createdBy ? [conversation] : [],
      ),
      getConversationState: vi.fn(async () => ({
        status: 'READY',
        consentStatus: 'GRANTED',
        title: null,
        audioObjectKey: null,
        audioMimeType: null,
        leadId: 'lead-1',
        createdBy: 'dono-1',
      })),
      findLeadByLookup: vi.fn(async () => ({
        id: 'lead-1',
        title: 'Lead',
        companyName: null,
        contactName: null,
      })),
      searchLeadsByName: vi.fn(async () => [
        { id: 'lead-1', title: 'Lead', companyName: null, contactName: null },
      ]),
      leadExists: vi.fn(async () => true),
      getCrmFieldSuggestionById: vi.fn(async () => ({
        id: 'sug-1',
        conversationId: 'conv-1',
        entityType: 'LEAD',
        entityId: 'lead-1',
        status: 'PENDING',
      })),
      updateCrmFieldSuggestionStatus: vi.fn(async () => ({ id: 'sug-1' })),
      createDealHealthSnapshot: vi.fn(async () => ({ id: 'snap-1' })),
    };
    const uc = new CopilotoIaUseCases(repository as never);

    await expect(uc.getConversation('org-1', 'conv-1')).rejects.toMatchObject({
      statusCode: 404,
    });
    await expect(uc.listConversations('org-1', {})).resolves.toEqual([]);
    expect(repository.listConversations).toHaveBeenLastCalledWith('org-1', {
      createdBy: '__sem_ator__',
    });
    await expect(uc.lookupLead('org-1', 'lead-1')).resolves.toBeNull();
    await expect(uc.searchLeads('org-1', 'lead')).resolves.toEqual([]);
    await expect(uc.approveCrmFieldSuggestion('org-1', 'sug-1', 'sem-ator')).rejects.toMatchObject({
      statusCode: 404,
    });
    await expect(
      uc.recordDealHealthSnapshot('org-1', { leadId: 'lead-1', score: 80 } as never),
    ).rejects.toMatchObject({ statusCode: 404 });
    expect(repository.updateCrmFieldSuggestionStatus).not.toHaveBeenCalled();
    expect(repository.createDealHealthSnapshot).not.toHaveBeenCalled();
  });

  it('system actor explícito mantém o fluxo interno amplo (worker/ponte de voz)', async () => {
    const repository = {
      getConversationById: vi.fn(async () => conversation),
      listConversations: vi.fn(async () => [conversation]),
      leadExists: vi.fn(async () => true),
      createDealHealthSnapshot: vi.fn(async () => ({ id: 'snap-1' })),
    };
    const uc = new CopilotoIaUseCases(repository as never);
    await expect(
      runWithCopilotoSystemActor(() => uc.getConversation('org-1', 'conv-1')),
    ).resolves.toMatchObject({ id: 'conv-1' });
    await expect(
      runWithCopilotoSystemActor(() => uc.listConversations('org-1', {})),
    ).resolves.toEqual([conversation]);
    expect(repository.listConversations).toHaveBeenLastCalledWith('org-1', {});
    await expect(
      runWithCopilotoSystemActor(() =>
        uc.recordDealHealthSnapshot('org-1', { leadId: 'lead-1', score: 80 } as never),
      ),
    ).resolves.toMatchObject({ id: 'snap-1' });
  });
});
