// @vitest-environment node
/**
 * Reposição 16/12 (Agente 84 — Pia): log idempotente do plano de despacho.
 * Mesmo alerta duas vezes = duplicate, sem segundo registro nem vazamento
 * cross-tenant; registro nunca carrega título/corpo.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const delegate = vi.hoisted(() => ({
  create: vi.fn(),
  findUnique: vi.fn(),
}));

vi.mock('../../../../src/lib/prisma.js', () => ({
  prisma: { pushDispatchLog: delegate },
}));

import { planPushDispatch } from '../../../../src/features/notifications/push/pushDispatch.js';
import { recordDispatchPlan } from '../../../../src/features/notifications/push/pushDispatchLog.service.js';

const plan = planPushDispatch({
  organizationId: 'org-1',
  userId: 'user-1',
  notificationId: 'notif-1',
  title: 'Lead quente',
  body: 'Cliente X pediu proposta',
  entity: 'lead',
  entityId: 'lead-1',
  devices: [],
  providerConfigured: false,
});
const input = {
  organizationId: 'org-1',
  userId: 'user-1',
  notificationId: 'notif-1',
  plan,
};

beforeEach(() => {
  vi.clearAllMocks();
  delegate.create.mockResolvedValue({ id: 'log-1' });
});

describe('recordDispatchPlan', () => {
  it('registra sem conteúdo/PII e retorna duplicate=false', async () => {
    await expect(recordDispatchPlan(input)).resolves.toEqual({
      id: 'log-1',
      duplicate: false,
    });
    const data = delegate.create.mock.calls[0][0].data;
    expect(data.dedupKey).toBe(plan.dedupKey);
    expect(JSON.stringify(data)).not.toContain('Cliente X');
    expect(JSON.stringify(data)).not.toContain('Lead quente');
  });

  it('repetição (P2002) retorna o registro existente como duplicate', async () => {
    delegate.create.mockRejectedValue({ code: 'P2002' });
    delegate.findUnique.mockResolvedValue({
      id: 'log-1',
      organizationId: 'org-1',
      userId: 'user-1',
    });
    await expect(recordDispatchPlan(input)).resolves.toEqual({
      id: 'log-1',
      duplicate: true,
    });
  });

  it('conflito de outro tenant não revela o registro', async () => {
    delegate.create.mockRejectedValue({ code: 'P2002' });
    delegate.findUnique.mockResolvedValue({
      id: 'log-alheio',
      organizationId: 'org-2',
      userId: 'user-9',
    });
    await expect(recordDispatchPlan(input)).resolves.toEqual({
      id: '',
      duplicate: true,
    });
  });
});
