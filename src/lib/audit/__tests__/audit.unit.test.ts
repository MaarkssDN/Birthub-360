import { describe, expect, it, vi } from 'vitest';
import { prisma } from '../../prisma.js';
import { AuditService } from '../audit.service.js';

vi.mock('../../prisma', () => ({
  prisma: {
    auditLog: {
      create: vi.fn().mockResolvedValue({ id: 'test-log-id' }),
    },
  },
}));

describe('AuditService', () => {
  it('should call prisma.auditLog.create with correct data', async () => {
    const spy = vi.spyOn(prisma.auditLog, 'create');

    await AuditService.log({
      action: 'LOGIN',
      entity: 'User',
      actorId: 'user-1',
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

  it('persiste correlationId e source (lineage) quando informados', async () => {
    const spy = vi.spyOn(prisma.auditLog, 'create');
    await AuditService.log({
      action: 'EXPORT',
      entity: 'Lead',
      actorId: 'user-1',
      tenantId: 'org-1',
      correlationId: 'corr-123',
      source: 'api',
    });
    const call = spy.mock.calls.at(-1)?.[0] as { data: Record<string, unknown> };
    expect(call.data.correlationId).toBe('corr-123');
    expect(call.data.source).toBe('api');
  });

  it('capa correlationId em 128 chars e descarta source fora da allowlist', async () => {
    const spy = vi.spyOn(prisma.auditLog, 'create');
    await AuditService.log({
      action: 'UPDATE',
      entity: 'Lead',
      tenantId: 'org-1',
      correlationId: 'x'.repeat(500),
      // @ts-expect-error source invalido de proposito (runtime guard)
      source: 'origem-inventada',
    });
    const call = spy.mock.calls.at(-1)?.[0] as { data: Record<string, unknown> };
    expect(String(call.data.correlationId)).toHaveLength(128);
    expect(call.data.source).toBeUndefined();
  });
});
