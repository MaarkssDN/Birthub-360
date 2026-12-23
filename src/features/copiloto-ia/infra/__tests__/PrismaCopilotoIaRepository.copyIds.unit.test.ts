import { afterEach, describe, expect, it, vi } from 'vitest';

/** FIX-LEADS-68: demais métodos do repositório normalizam ids com artefato de cópia. */
const prismaMock = {
  copilotoConversation: {
    create: vi.fn(),
    findFirst: vi.fn(),
    findMany: vi.fn(),
    update: vi.fn(),
  },
  copilotoConsentRecord: { create: vi.fn() },
  copilotoInsight: { create: vi.fn(), findMany: vi.fn() },
  copilotoCrmFieldSuggestion: { create: vi.fn(), findFirst: vi.fn(), update: vi.fn() },
  copilotoDealHealthSnapshot: { create: vi.fn(), findFirst: vi.fn(), findMany: vi.fn() },
  copilotoBitrixFieldMapping: {
    upsert: vi.fn(),
    findMany: vi.fn(),
    deleteMany: vi.fn(),
    findFirst: vi.fn(),
  },
  copilotoCoachingEvaluation: { create: vi.fn(), findFirst: vi.fn() },
  lead: { findFirst: vi.fn() },
  company: { findFirst: vi.fn() },
  contact: { findFirst: vi.fn() },
  whatsAppMessage: { findMany: vi.fn() },
};
vi.mock('../../../../lib/prisma.js', () => ({ prisma: prismaMock }));
vi.mock('../../../../lib/crypto/piiIndex.js', () => ({
  contactSearchIndexClauses: vi.fn(() => []),
}));

const { PrismaCopilotoIaRepository } = await import('../PrismaCopilotoIaRepository.js');

afterEach(() => {
  vi.clearAllMocks();
});

describe('PrismaCopilotoIaRepository — ids de conversa/insight/consentimento com artefato de cópia', () => {
  it('leituras casam organização/id/lead na forma limpa', async () => {
    prismaMock.copilotoConversation.findFirst.mockResolvedValue({ id: 'conv-1' });
    prismaMock.copilotoConversation.findMany.mockResolvedValue([]);
    prismaMock.lead.findFirst.mockResolvedValue({ bitrixLeadId: '123', probability: 40 });
    prismaMock.whatsAppMessage.findMany.mockResolvedValue([]);
    const repo = new PrismaCopilotoIaRepository();

    await repo.getConversationById('ｏｒｇ-１', 'ｃｏｎｖ-１');
    expect(prismaMock.copilotoConversation.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'conv-1', organizationId: 'org-1' } }),
    );

    await repo.listConversations('org-1', { leadId: 'ｌｅａｄ-１\u200b' });
    expect(prismaMock.copilotoConversation.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ organizationId: 'org-1', leadId: 'lead-1' }),
      }),
    );

    await expect(repo.getLeadBitrixId('org-1', 'ｌｅａｄ-１')).resolves.toBe('123');
    await expect(repo.getLeadProbability('org-1', 'ｌｅａｄ-１')).resolves.toBe(40);
    await repo.getWhatsAppMessageTimingsForLead('ｏｒｇ-１', 'ｌｅａｄ-１');
    expect(prismaMock.whatsAppMessage.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { organizationId: 'org-1', leadId: 'lead-1' } }),
    );
  });

  it('leitura só-invisível vale ausente sem consultar tenant fantasma nem alargar filtro', async () => {
    const repo = new PrismaCopilotoIaRepository();

    await expect(repo.getConversationById('\u200b', 'conv-1')).resolves.toBeNull();
    await expect(repo.getConversationState('org-1', '\ufeff')).resolves.toBeNull();
    await expect(repo.listConversations('org-1', { leadId: '\u200b' })).resolves.toEqual([]);
    await expect(repo.listInsights('org-1', '\u200b')).resolves.toEqual([]);
    await expect(repo.getLeadBitrixId('org-1', '\u200b')).resolves.toBeNull();
    await expect(repo.latestDealHealthSnapshot('\u200b', 'lead-1')).resolves.toBeNull();
    expect(prismaMock.copilotoConversation.findFirst).not.toHaveBeenCalled();
    expect(prismaMock.copilotoConversation.findMany).not.toHaveBeenCalled();
    expect(prismaMock.copilotoInsight.findMany).not.toHaveBeenCalled();
    expect(prismaMock.lead.findFirst).not.toHaveBeenCalled();
    expect(prismaMock.copilotoDealHealthSnapshot.findFirst).not.toHaveBeenCalled();
  });

  it('escritas gravam ids na forma limpa e opcional só-invisível vale ausente', async () => {
    prismaMock.copilotoConversation.create.mockResolvedValue({ id: 'conv-1' });
    prismaMock.copilotoConsentRecord.create.mockResolvedValue({ id: 'consent-1' });
    prismaMock.copilotoInsight.create.mockResolvedValue({ id: 'insight-1' });
    prismaMock.copilotoDealHealthSnapshot.create.mockResolvedValue({ id: 'snap-1' });
    const repo = new PrismaCopilotoIaRepository();

    await repo.createConversation('ｏｒｇ-１', {
      source: 'CHROME_EXTENSION' as never,
      leadId: 'ｌｅａｄ-１',
      companyId: '\u200b',
      contactId: 'ｃｏｎｔａｃｔ-１',
      consentStatus: 'GRANTED' as never,
      createdBy: 'ｕｓｅｒ-１',
    });
    expect(prismaMock.copilotoConversation.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        organizationId: 'org-1',
        leadId: 'lead-1',
        companyId: undefined,
        contactId: 'contact-1',
        createdBy: 'user-1',
      }),
    });

    await repo.createConsentRecord('org-1', 'ｃｏｎｖ-１', {
      method: 'VERBAL',
      textVersion: 'v1',
      actorId: 'ｕｓｅｒ-１',
      granted: true,
    });
    expect(prismaMock.copilotoConsentRecord.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        organizationId: 'org-1',
        conversationId: 'conv-1',
        actorId: 'user-1',
      }),
    });

    await repo.createInsight('org-1', 'conv-1', {
      type: 'OBJECTION',
      valueJson: {},
      evidenceSegmentIds: ['ｓｅｇ-１', '\u200b', 'seg-1'],
    });
    expect(prismaMock.copilotoInsight.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ evidenceSegmentIds: ['seg-1'] }),
    });

    await repo.createDealHealthSnapshot('ｏｒｇ-１', {
      leadId: 'ｌｅａｄ-１',
      score: 80,
      factorsJson: {},
    });
    expect(prismaMock.copilotoDealHealthSnapshot.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ organizationId: 'org-1', leadId: 'lead-1' }),
    });
  });

  it('escrita com id obrigatório só-invisível falha explícito sem gravar', async () => {
    const repo = new PrismaCopilotoIaRepository();

    await expect(
      repo.createConversation('\u200b', {
        source: 'CHROME_EXTENSION' as never,
        consentStatus: 'GRANTED' as never,
      }),
    ).rejects.toThrow(/organizationId/);
    await expect(
      repo.updateConversationStatus('org-1', '\u200b', { status: 'ENDED' as never }),
    ).rejects.toThrow(/id/);
    await expect(
      repo.createConsentRecord('org-1', '\ufeff', {
        method: 'VERBAL',
        textVersion: 'v1',
        granted: true,
      }),
    ).rejects.toThrow(/conversationId/);
    await expect(
      repo.createDealHealthSnapshot('org-1', { leadId: '\u200b', score: 1, factorsJson: {} }),
    ).rejects.toThrow(/leadId/);
    expect(prismaMock.copilotoConversation.create).not.toHaveBeenCalled();
    expect(prismaMock.copilotoConversation.update).not.toHaveBeenCalled();
    expect(prismaMock.copilotoConsentRecord.create).not.toHaveBeenCalled();
    expect(prismaMock.copilotoDealHealthSnapshot.create).not.toHaveBeenCalled();
  });
});
