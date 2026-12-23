import { beforeEach, describe, expect, it, vi } from 'vitest';
import { requestContext } from '../../async-context.js';
import { logger } from '../../logger.js';
import { isInActiveTransaction, prisma } from '../../prisma.js';
import { AuditService } from '../audit.service.js';

vi.mock('../../logger', () => ({
  logger: {
    error: vi.fn(),
  },
}));

vi.mock('../../prisma', () => ({
  isInActiveTransaction: vi.fn().mockReturnValue(false),
  prisma: {
    auditLog: {
      create: vi.fn().mockResolvedValue({ id: 'test-log-id' }),
    },
  },
}));

describe('AuditService', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(isInActiveTransaction).mockReturnValue(false);
    vi.mocked(prisma.auditLog.create).mockResolvedValue({ id: 'test-log-id' } as never);
  });

  it('should call prisma.auditLog.create with correct data', async () => {
    const spy = vi.spyOn(prisma.auditLog, 'create');

    await AuditService.log({
      action: 'LOGIN',
      entity: 'User',
      actorId: 'user-1',
      tenantId: 'org-1',
      ipAddress: '127.0.0.1',
    });

    expect(spy).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          action: 'LOGIN',
          entity: 'User',
          actorId: 'user-1',
          ipAddress: '127.0.0.1',
        }),
      }),
    );
  });

  it('mascara PII em beforeState/afterState antes de persistir em details', async () => {
    const spy = vi.spyOn(prisma.auditLog, 'create');

    await AuditService.log({
      action: 'UPDATE',
      entity: 'Contact',
      entityId: 'contact-1',
      actorId: 'user-1',
      tenantId: 'org-1',
      beforeState: { name: 'Ana', email: 'ana.silva@example.com', phone: '11987654321' },
      afterState: { name: 'Ana', email: 'ana.nova@example.com', cpf: '123.456.789-09' },
    });

    const call = spy.mock.calls.at(-1)?.[0] as { data: { details: string } };
    const details = JSON.parse(call.data.details);
    const serialized = JSON.stringify(details);
    expect(serialized).not.toContain('ana.silva@example.com');
    expect(serialized).not.toContain('ana.nova@example.com');
    expect(serialized).not.toContain('123.456.789-09');
    expect(details.afterState.email).toBe('[EMAIL_OCULTO]');
    expect(details.afterState.cpf).toBe('[CPF_OCULTO]');
    // Campos sem PII preservam o valor (trilha de auditoria continua útil).
    expect(details.afterState.name).toBe('Ana');
  });

  it('redacta chaves sensíveis e preserva campos forenses de audit', async () => {
    const spy = vi.spyOn(prisma.auditLog, 'create');

    await AuditService.log({
      action: 'UPDATE',
      entity: 'Lead',
      entityId: 'lead-1',
      actorId: 'user-1',
      tenantId: 'org-1',
      ipAddress: '10.0.0.1',
      afterState: {
        status: 'qualified',
        password: 'senha-secreta',
        config: { apiKey: 'chave-real', nested: { token: 'tok-123' } },
      },
    });

    const call = spy.mock.calls.at(-1)?.[0] as {
      data: Record<string, unknown> & { details: string };
    };
    const details = JSON.parse(call.data.details);
    expect(details.afterState.password).toBe('[REDACTED]');
    expect(details.afterState.config.apiKey).toBe('[REDACTED]');
    expect(details.afterState.config.nested.token).toBe('[REDACTED]');
    expect(details.afterState.status).toBe('qualified');
    // Campos de auditoria fora de details permanecem intactos.
    expect(call.data.action).toBe('UPDATE');
    expect(call.data.entity).toBe('Lead');
    expect(call.data.actorId).toBe('user-1');
    expect(call.data.tenantId).toBe('org-1');
    expect(call.data.ipAddress).toBe('10.0.0.1');
    expect(JSON.stringify(details)).not.toContain('senha-secreta');
    expect(JSON.stringify(details)).not.toContain('chave-real');
    expect(JSON.stringify(details)).not.toContain('tok-123');
  });

  it.each([
    ['ausente', {}],
    ['tenantId vazio', { tenantId: '' }],
    ['organizationId vazio', { organizationId: '' }],
    ['só espaços', { tenantId: '   ', organizationId: '  ' }],
    [
      'tenant apenas no estado não confiável',
      { afterState: { tenantId: 'org-forjada', organizationId: 'org-forjada' } },
    ],
  ])('não persiste auditoria sem tenant confiável: %s (B2-05)', async (_label, tenantFields) => {
    await expect(
      AuditService.log({
        action: 'AGENT_EXECUTED',
        entity: 'Tool',
        entityId: 'tool-1',
        actorId: 'agent-1',
        ...tenantFields,
      }),
    ).resolves.toBeUndefined();

    expect(prisma.auditLog.create).not.toHaveBeenCalled();
    expect(logger.error).toHaveBeenCalled();
  });

  it('dentro de transação ativa, tenant vazio lança erro explícito e não persiste (B2-05)', async () => {
    vi.mocked(isInActiveTransaction).mockReturnValue(true);

    await expect(
      AuditService.log({
        action: 'UPDATE',
        entity: 'Lead',
        entityId: 'lead-1',
        tenantId: '   ',
      }),
    ).rejects.toThrow(/tenant/i);

    expect(prisma.auditLog.create).not.toHaveBeenCalled();
  });

  it('usa tenantId confiável normalizado e não organizationId/estado de outro tenant (B2-04/B2-05)', async () => {
    await AuditService.log({
      action: 'AGENT_EXECUTED',
      entity: 'Tool',
      entityId: 'tool-1',
      tenantId: ' org-confiavel ',
      organizationId: 'org-outra',
      afterState: { tenantId: 'org-forjada', organizationId: 'org-forjada' },
    });

    expect(prisma.auditLog.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ tenantId: 'org-confiavel' }),
      }),
    );
  });

  it('usa tenant do contexto confiável quando chamador omite (TimelineEvent/middleware)', async () => {
    await requestContext.run({ tenantId: ' org-contexto ' }, async () => {
      await AuditService.log({ action: 'UPDATE', entity: 'TimelineEvent', entityId: 'ev-1' });
    });
    expect(prisma.auditLog.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ tenantId: 'org-contexto' }) }),
    );
  });

  it('aceita organizationId confiável quando tenantId está vazio', async () => {
    await AuditService.log({
      action: 'LOGIN',
      entity: 'User',
      tenantId: ' ',
      organizationId: ' org-2 ',
    });

    expect(prisma.auditLog.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ tenantId: 'org-2' }),
      }),
    );
  });
});
