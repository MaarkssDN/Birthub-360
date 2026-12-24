import { beforeEach, describe, expect, it, vi } from 'vitest';

// FIX-CADENCIAS-42: a ferramenta universal da IA consultava OptOutRecord direto
// com leadId cru e só por lead — lead/telefone copiados (fullwidth/invisível)
// ou opt-out só por telefone pulavam o bloqueio e a proposta era enfileirada.

const getTenantIdMock = vi.fn<() => string | undefined>();
vi.mock('../../../../lib/async-context.js', () => ({
  getTenantId: () => getTenantIdMock(),
}));

const pendingCreateMock = vi.fn();
const optOutFindFirstMock = vi.fn();
vi.mock('../../../../lib/prisma.js', () => ({
  prisma: {
    optOutRecord: { findFirst: (...a: unknown[]) => optOutFindFirstMock(...a) },
    aIPendingAction: { create: (...a: unknown[]) => pendingCreateMock(...a) },
    whatsAppMessage: { findMany: vi.fn(async () => []) },
    conversationSignal: { findMany: vi.fn(async () => []) },
    slackConnection: { findFirst: vi.fn(async () => null) },
  },
}));

const findMatchesMock = vi.fn();
vi.mock('../../../../shared/infra/PrismaOptOutRepository.js', () => ({
  prismaOptOutRepository: { findMatches: (...a: unknown[]) => findMatchesMock(...a) },
}));

vi.mock('../../../../lib/http.js', () => ({ fetchWithTimeout: vi.fn() }));
vi.mock('../../../../lib/integrations/integrationSettings.repository.js', () => ({
  integrationSettingsRepository: { lookup: vi.fn(async () => ({ state: 'unconfigured' })) },
}));
vi.mock('../../../../shared/security/urlGuard.js', () => ({
  assertSafeExternalUrl: vi.fn(),
  safeFetch: vi.fn(),
}));
vi.mock('../../integrations/slack/slack.service.js', () => ({ sendSlackMessage: vi.fn() }));

import { universalMessagingTool } from '../universalMessagingTool.js';

const record = (scope: string) => ({
  id: 'opt-1',
  organizationId: 'org-1',
  scope,
  leadId: 'lead-1',
  email: null,
  phoneE164: '+5511999998888',
  originChannel: 'manual',
  reason: null,
  evidence: null,
  requestedBy: null,
  createdAt: new Date(),
});

describe('universalMessagingTool — consentimento copiado (FIX-CADENCIAS-42)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getTenantIdMock.mockReturnValue('org-1');
    optOutFindFirstMock.mockResolvedValue(null);
    findMatchesMock.mockResolvedValue([]);
    pendingCreateMock.mockResolvedValue({ id: 'pending-1' });
  });

  it('WhatsApp com lead/telefone fullwidth casa o opt-out global e não enfileira', async () => {
    findMatchesMock.mockResolvedValue([record('global')]);
    const result = JSON.parse(
      await universalMessagingTool.invoke({
        action: 'send_or_propose_message',
        platform: 'whatsapp',
        leadId: 'ｌｅａｄ-１​',
        recipientOrChannel: '（１１） ９９９９９-８８８８',
        message: 'Olá!',
      }),
    );
    expect(result.success).toBe(false);
    expect(findMatchesMock).toHaveBeenCalledWith('org-1', {
      leadId: 'lead-1',
      email: null,
      phoneE164: '+5511999998888',
    });
    expect(pendingCreateMock).not.toHaveBeenCalled();
  });

  it('SMS só com telefone copiado é bloqueado por opt-out de voz do mesmo número', async () => {
    findMatchesMock.mockResolvedValue([record('voice')]);
    const result = JSON.parse(
      await universalMessagingTool.invoke({
        action: 'send_or_propose_message',
        platform: 'sms',
        recipientOrChannel: '１１９９９９９８８８８​',
        message: 'Olá!',
      }),
    );
    expect(result.success).toBe(false);
    expect(pendingCreateMock).not.toHaveBeenCalled();
  });

  it('Telegram para lead copiado é bloqueado por opt-out global', async () => {
    findMatchesMock.mockResolvedValue([record('global')]);
    const result = JSON.parse(
      await universalMessagingTool.invoke({
        action: 'send_or_propose_message',
        platform: 'telegram',
        leadId: 'ｌｅａｄ-１',
        recipientOrChannel: '@cliente',
        message: 'Olá!',
      }),
    );
    expect(result.success).toBe(false);
    expect(pendingCreateMock).not.toHaveBeenCalled();
  });

  it('mensagem só-invisível é recusada sem enfileirar', async () => {
    const result = JSON.parse(
      await universalMessagingTool.invoke({
        action: 'send_or_propose_message',
        platform: 'whatsapp',
        leadId: 'lead-1',
        recipientOrChannel: '11999998888',
        message: '​﻿',
      }),
    );
    expect(result.success).toBe(false);
    expect(pendingCreateMock).not.toHaveBeenCalled();
  });

  it('sem opt-out, proposta grava lead/destinatário/mensagem na forma limpa', async () => {
    const result = JSON.parse(
      await universalMessagingTool.invoke({
        action: 'send_or_propose_message',
        platform: 'whatsapp',
        leadId: 'ｌｅａｄ-１​',
        recipientOrChannel: '（１１） ９９９９９-８８８８',
        message: 'Olá​!',
      }),
    );
    expect(result.success).toBe(true);
    expect(pendingCreateMock).toHaveBeenCalledWith({
      data: expect.objectContaining({
        organizationId: 'org-1',
        payload: expect.objectContaining({
          leadId: 'lead-1',
          recipient: '(11) 99999-8888',
          message: 'Olá!',
        }),
      }),
    });
  });
});
