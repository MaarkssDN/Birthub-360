// @vitest-environment node
/**
 * Regressão do fuzz Schemathesis (PR #567): leitura/gravação do Slack usava colunas que não
 * existem em `SlackConnection` (`enabled`, `channelName`) — o Prisma rejeitava com validation
 * error e GET /agent/ecosystem/connectors respondia 500. O canal mora em `defaultChannel`.
 */
import { PrismaClient } from '@prisma/client';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { type DeepMockProxy, mockDeep, mockReset } from 'vitest-mock-extended';

vi.mock('../../../src/lib/prisma.js', () => ({ prisma: mockDeep<PrismaClient>() }));
vi.mock('../../../src/features/integrations/bitrix/service/settings.js', () => ({
  getBitrixSettings: vi.fn().mockResolvedValue({ webhookUrl: null }),
}));
vi.mock('../../../src/lib/security/url-validator.js', () => ({
  validateWebhookUrl: vi.fn().mockResolvedValue(true),
}));

import {
  listUniversalConnectorsStatus,
  saveUniversalConnectorConfig,
} from '../../../src/features/intelligence/services/universalConnectors.service.js';
import { requestContext } from '../../../src/lib/async-context.js';
import { prisma } from '../../../src/lib/prisma.js';

const prismaMock = prisma as unknown as DeepMockProxy<PrismaClient>;
const ORG = 'org-slack-22';
const inTenant = <T>(fn: () => Promise<T>) => requestContext.run({ tenantId: ORG }, fn);

beforeEach(() => {
  mockReset(prismaMock);
  prismaMock.setting.findMany.mockResolvedValue([]);
  prismaMock.emailMessage.count.mockResolvedValue(0);
  prismaMock.whatsAppMessage.count.mockResolvedValue(0);
  prismaMock.publicBookingLink.count.mockResolvedValue(0);
});

describe('Slack no Hub Universal usa só colunas reais de SlackConnection', () => {
  it('leitura filtra por organizationId e seleciona defaultChannel', async () => {
    prismaMock.slackConnection.findFirst.mockResolvedValue({
      defaultChannel: '#vendas',
      webhookUrl: 'https://hooks.slack.com/services/T/B/x',
      updatedAt: new Date(),
    } as never);
    const list = await inTenant(() => listUniversalConnectorsStatus(ORG));
    const args = prismaMock.slackConnection.findFirst.mock.calls[0]?.[0] as {
      where: Record<string, unknown>;
      select: Record<string, unknown>;
    };
    expect(args.where).toEqual({ organizationId: ORG });
    expect(Object.keys(args.select)).toEqual(['defaultChannel', 'webhookUrl', 'updatedAt']);
    const slack = list.find((c) => c.provider === 'slack') as unknown as { connected: boolean };
    expect(slack.connected).toBe(true);
  });

  it('gravação cria com defaultChannel (sem enabled/channelName)', async () => {
    prismaMock.slackConnection.findFirst.mockResolvedValue(null);
    await inTenant(() =>
      saveUniversalConnectorConfig(ORG, 'slack', {
        webhookUrl: 'https://hooks.slack.com/services/T/B/x',
        channelName: '#alertas',
      }),
    );
    expect(prismaMock.slackConnection.create).toHaveBeenCalledWith({
      data: {
        organizationId: ORG,
        webhookUrl: 'https://hooks.slack.com/services/T/B/x',
        defaultChannel: '#alertas',
      },
    });
  });

  it('gravação atualiza conexão existente com defaultChannel', async () => {
    prismaMock.slackConnection.findFirst.mockResolvedValue({ id: 'sc1' } as never);
    await inTenant(() =>
      saveUniversalConnectorConfig(ORG, 'slack', {
        webhookUrl: 'https://hooks.slack.com/services/T/B/y',
      }),
    );
    expect(prismaMock.slackConnection.update).toHaveBeenCalledWith({
      where: { id: 'sc1' },
      data: {
        webhookUrl: 'https://hooks.slack.com/services/T/B/y',
        defaultChannel: '#vendas-swarm',
      },
    });
  });
});
