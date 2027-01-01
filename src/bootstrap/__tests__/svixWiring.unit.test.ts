import express from 'express';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { EXTERNAL_EVENT_CATALOG } from '../../features/webhooks/outbound/catalog.js';
import type { SvixClient } from '../../features/webhooks/outbound/svixClient.js';
import {
  mountSvixPortal,
  registerSvixConsumer,
  SVIX_PORTAL_PATH,
  svixModeCounters,
} from '../svixWiring.js';

/** Wiring Svix sintético: dormente sem env, montado/assinado com env, parcial fail-closed. */
const fakeClient = {} as SvixClient;

describe('svixWiring', () => {
  it('sem env: portal não monta e consumidor não assina', async () => {
    const app = express();
    expect(mountSvixPortal(app, { env: {} })).toBe(false);
    const subscribe = vi.fn();
    expect(registerSvixConsumer({ env: {}, mesh: { subscribe } })).toBe(false);
    expect(subscribe).not.toHaveBeenCalled();
    const res = await request(app).get(`${SVIX_PORTAL_PATH}/event-types`);
    expect(res.status).toBe(404);
  });

  it('env parcial (só URL) é fail-closed', () => {
    expect(() =>
      mountSvixPortal(express(), { env: { SVIX_SERVER_URL: 'http://svix:8071' } }),
    ).toThrow(/devem vir juntos/);
  });

  it('com cliente: portal montado atrás de autenticação (401 sem token)', async () => {
    const app = express();
    expect(mountSvixPortal(app, { client: fakeClient })).toBe(true);
    const res = await request(app).get(`${SVIX_PORTAL_PATH}/event-types`);
    expect(res.status).toBe(401);
  });

  it('com cliente: consumidor assina todos os tipos do catálogo como svix-outbound', () => {
    const subscribe = vi.fn();
    const resolveMode = vi.fn(async () => 'off' as const);
    expect(registerSvixConsumer({ client: fakeClient, mesh: { subscribe }, resolveMode })).toBe(
      true,
    );
    expect(subscribe).toHaveBeenCalledTimes(EXTERNAL_EVENT_CATALOG.length);
    for (const entry of EXTERNAL_EVENT_CATALOG) {
      expect(subscribe).toHaveBeenCalledWith(
        entry.internalType,
        expect.any(Function),
        'svix-outbound',
      );
    }
  });

  it('contador por modo incrementa em shadow sem publicar (R2 do G4)', async () => {
    const handlers = new Map<string, (event: never) => Promise<void>>();
    const subscribe = vi.fn((type: string, handler: (event: never) => Promise<void>) => {
      handlers.set(type, handler);
    });
    const client = {
      ensureApplication: vi.fn(async () => undefined),
      createMessage: vi.fn(async () => undefined),
    };
    const before = svixModeCounters.shadow;
    registerSvixConsumer({
      client: client as never,
      mesh: { subscribe: subscribe as never },
      resolveMode: async () => 'shadow',
    });
    await handlers.get('DEAL_WON')?.({
      eventId: 'evt-1',
      eventType: 'DEAL_WON',
      eventVersion: '1',
      organizationId: 'org-1',
      correlationId: 'corr-1',
      occurredAt: '2026-12-13T00:00:00.000Z',
      producer: 'test',
      aggregateId: 'deal-1',
      payload: { dealId: 'deal-1' },
    } as never);
    expect(svixModeCounters.shadow).toBe(before + 1);
    expect(client.createMessage).toHaveBeenCalledWith(
      expect.objectContaining({ payload: expect.objectContaining({ mode: 'shadow' }) }),
    );
  });
});
