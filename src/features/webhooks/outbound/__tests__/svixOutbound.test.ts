import { describe, expect, it, vi } from 'vitest';
import type { DomainEventEnvelope } from '../../../../shared/contracts/domainEventMesh.contract.js';
import { toExternalMessage } from '../catalog.js';
import { expungeDeliveredMessages } from '../expungeJob.js';
import { validateEndpointUrl } from '../portal.routes.js';
import { SvixClient } from '../svixClient.js';
import { createSvixOutboundHandler, idempotencyKeyFor } from '../svixConsumer.js';

const event: DomainEventEnvelope = {
  eventId: 'evt-1',
  eventType: 'DEAL_WON',
  eventVersion: '1.0.0',
  organizationId: 'org-a',
  correlationId: 'corr-1',
  occurredAt: '2026-12-13T00:00:00.000Z',
  producer: 'crm',
  aggregateId: 'deal-1',
  payload: { dealId: 'deal-1', value: 100, customerEmail: 'pii@example.com' },
  traceContext: { userId: 'user-1' },
};

describe('catálogo externo', () => {
  it('mapeia DEAL_WON com payload mínimo, sem PII nem campos internos', () => {
    const msg = toExternalMessage(event);
    expect(msg?.eventType).toBe('deal.won');
    expect(msg?.payload).toMatchObject({ id: 'evt-1', dealId: 'deal-1', value: 100 });
    expect(msg?.payload).not.toHaveProperty('customerEmail');
    expect(JSON.stringify(msg)).not.toContain('user-1');
  });

  it('tipo fora do catálogo não publica', () => {
    expect(toExternalMessage({ ...event, eventType: 'VOICE_CALL_COMPLETED' })).toBeNull();
  });
});

describe('consumidor svix-outbound', () => {
  it('flag off conclui sem publicar (sem backfill)', async () => {
    const client = { ensureApplication: vi.fn(), createMessage: vi.fn() };
    const handler = createSvixOutboundHandler({
      client,
      resolveMode: async () => 'off',
    });
    await handler(event);
    expect(client.createMessage).not.toHaveBeenCalled();
  });

  it('shadow publica com idempotency-key determinística e tenant do evento', async () => {
    const client = {
      ensureApplication: vi.fn(async () => undefined),
      createMessage: vi.fn(async () => ({ id: 'msg-1' })),
    };
    const handler = createSvixOutboundHandler({
      client,
      resolveMode: async () => 'shadow',
    });
    await handler(event);
    expect(client.ensureApplication).toHaveBeenCalledWith('org-a');
    expect(client.createMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        organizationId: 'org-a',
        eventId: 'evt-1',
        eventType: 'deal.won',
        idempotencyKey: idempotencyKeyFor('org-a', 'evt-1'),
      }),
    );
  });

  it('falha do Svix propaga para retry da outbox', async () => {
    const client = {
      ensureApplication: vi.fn(async () => undefined),
      createMessage: vi.fn(async () => {
        throw new Error('svix down');
      }),
    };
    const handler = createSvixOutboundHandler({ client, resolveMode: async () => 'on' });
    await expect(handler(event)).rejects.toThrow('svix down');
  });
});

describe('cliente Svix (shadow sintético com fetch falso)', () => {
  it('cria mensagem com retenção 90 e header de idempotência', async () => {
    const calls: Array<{ url: string; init: RequestInit }> = [];
    const fetchFn = vi.fn(async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      return new Response(JSON.stringify({ id: 'msg-1' }), { status: 201 });
    });
    const client = new SvixClient({
      baseUrl: 'http://127.0.0.1:8071',
      authToken: 'jwt-sintetico',
      fetchFn: fetchFn as unknown as typeof fetch,
    });
    await client.createMessage({
      organizationId: 'org-a',
      eventId: 'evt-1',
      eventType: 'deal.won',
      payload: { id: 'evt-1' },
      idempotencyKey: 'key-1',
    });
    expect(calls[0].url).toContain('/api/v1/app/bh360-org-org-a/msg');
    const body = JSON.parse(String(calls[0].init.body));
    expect(body.payloadRetentionPeriod).toBe(90);
    expect((calls[0].init.headers as Record<string, string>)['idempotency-key']).toBe('key-1');
  });
});

describe('expurgo 30/90', () => {
  it('expurga só entregues com mais de 30 dias; falha fica até 90', async () => {
    const now = new Date('2026-12-13T00:00:00.000Z');
    const client = {
      listMessages: vi.fn(async () => ({
        data: [
          { id: 'old-ok', timestamp: '2026-10-01T00:00:00.000Z' },
          { id: 'old-fail', timestamp: '2026-10-01T00:00:00.000Z' },
          { id: 'recent-ok', timestamp: '2026-12-10T00:00:00.000Z' },
        ],
      })),
      listAttempts: vi.fn(async (_org: string, id: string) => ({
        data: [{ id: 'a1', status: id === 'old-fail' ? 2 : 0 }],
      })),
      bulkExpunge: vi.fn(async () => ({})),
    };
    const result = await expungeDeliveredMessages(client, 'org-a', now);
    expect(result.expunged).toBe(1);
    expect(client.bulkExpunge).toHaveBeenCalledWith('org-a', ['old-ok']);
  });
});

describe('validação de URL de endpoint (BFF)', () => {
  it('aceita https público e rejeita http, privado e credencial embutida', () => {
    expect(validateEndpointUrl('https://cliente.example.com/hook')).toContain('https://');
    expect(validateEndpointUrl('http://cliente.example.com/hook')).toBeNull();
    expect(validateEndpointUrl('https://127.0.0.1/hook')).toBeNull();
    expect(validateEndpointUrl('https://169.254.169.254/latest')).toBeNull();
    expect(validateEndpointUrl('https://user:pass@cliente.example.com/hook')).toBeNull();
  });
});
