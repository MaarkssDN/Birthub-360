import { describe, expect, it, vi } from 'vitest';
import { requestContext } from '../../../../lib/async-context.js';
import { CopilotoIaUseCases, canAccessConversation } from '../CopilotoIaUseCases.js';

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

describe('ownership em lookup/busca de leads da extensão', () => {
  it('SDR não resolve nem lista lead alheio; GESTOR resolve', async () => {
    const lead = { id: 'lead-1', title: 'Lead', companyName: null, contactName: null };
    const repository = {
      findLeadByLookup: vi.fn(async () => lead),
      searchLeadsByName: vi.fn(async () => [lead]),
      leadOwnership: vi.fn(async () => 'other'),
    };
    const uc = new CopilotoIaUseCases(repository as never);
    await expect(
      requestContext.run({ tenantId: 'org-1', userId: 'outro', role: 'SDR' }, () =>
        uc.lookupLead('org-1', 'lead-1'),
      ),
    ).resolves.toBeNull();
    await expect(
      requestContext.run({ tenantId: 'org-1', userId: 'outro', role: 'SDR' }, () =>
        uc.searchLeads('org-1', 'Lead'),
      ),
    ).resolves.toEqual([]);
    await expect(
      requestContext.run({ tenantId: 'org-1', userId: 'g-1', role: 'GESTOR' }, () =>
        uc.lookupLead('org-1', 'lead-1'),
      ),
    ).resolves.toMatchObject({ id: 'lead-1' });
  });
});
