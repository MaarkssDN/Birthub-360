import { describe, it, expect, vi, beforeEach } from 'vitest';

const auditLogCreateMock = vi.fn();
vi.mock('../../../../src/lib/prisma.js', () => ({
  prisma: { auditLog: { create: (...args: unknown[]) => auditLogCreateMock(...args) } },
}));

vi.mock('../../../../src/lib/logger.js', () => ({
  logger: { error: vi.fn() },
}));

const { recordDeadLetter, isFinalAttempt, buildFailureState } =
  await import('../../../../src/lib/queue/deadLetter.js');

beforeEach(() => {
  vi.clearAllMocks();
  auditLogCreateMock.mockResolvedValue({ id: 'audit-1' });
});

describe('isFinalAttempt', () => {
  it('é falso enquanto ainda há tentativas configuradas pela frente', () => {
    expect(isFinalAttempt(1, 3)).toBe(false);
    expect(isFinalAttempt(2, 3)).toBe(false);
  });

  it('é verdadeiro quando as tentativas configuradas se esgotaram', () => {
    expect(isFinalAttempt(3, 3)).toBe(true);
    expect(isFinalAttempt(4, 3)).toBe(true);
  });

  it('assume 1 tentativa quando attempts não foi configurado', () => {
    expect(isFinalAttempt(1, undefined)).toBe(true);
  });
});

describe('failure state', () => {
  it('gera contrato comum com attempts, lastError, failedAt, correlationId e chave idempotente', () => {
    const first = buildFailureState({
      queue: 'q',
      jobId: 'job-1',
      jobName: 'run',
      attemptsMade: 3,
      error: new Error('token=sk-abcdefghijklmnop expirado'),
      correlationId: 'corr-1',
    });
    const second = buildFailureState({
      queue: 'q',
      jobId: 'job-1',
      jobName: 'run',
      attemptsMade: 3,
      error: new Error('outro erro'),
      correlationId: 'corr-1',
    });

    expect(first.attempts).toBe(3);
    expect(first.lastError).toContain('[REDACTED]');
    expect(first.lastError).not.toContain('sk-abcdefghijklmnop');
    expect(first.failedAt).toEqual(expect.any(String));
    expect(first.correlationId).toBe('corr-1');
    expect(first.reprocessKey).toBe(second.reprocessKey);
  });
});

describe('recordDeadLetter', () => {
  it('persiste a falha normalizada e mantém campos legados compatíveis', async () => {
    await recordDeadLetter({
      queue: 'leads-enrichment',
      jobId: 'job-1',
      jobName: 'qualify-lead',
      organizationId: 'org-1',
      attemptsMade: 3,
      correlationId: 'corr-1',
      error: new Error('token=sk-abcdefghijklmnop expirado'),
      data: { leadId: 'lead-1' },
    });

    expect(auditLogCreateMock).toHaveBeenCalledTimes(1);
    const data = auditLogCreateMock.mock.calls[0][0].data;
    expect(data.action).toBe('QUEUE_DEAD_LETTER');
    expect(data.entity).toBe('Queue');
    expect(data.entityId).toBe('job-1');
    expect(data.tenantId).toBe('org-1');

    const details = JSON.parse(data.details);
    expect(details.queue).toBe('leads-enrichment');
    expect(details.attempts).toBe(3);
    expect(details.attemptsMade).toBe(3);
    expect(details.lastError).toContain('[REDACTED]');
    expect(details.error).toBe(details.lastError);
    expect(details.failedAt).toEqual(expect.any(String));
    expect(details.correlationId).toBe('corr-1');
    expect(details.reprocessKey).toMatch(/^[a-f0-9]{64}$/);
    expect(details.scope).toBe('tenant');
    expect(details.data).toEqual({ leadId: 'lead-1' });
  });

  it('nunca lança se AuditLog estiver indisponível', async () => {
    auditLogCreateMock.mockRejectedValue(new Error('AuditLog indisponível'));
    await expect(
      recordDeadLetter({
        queue: 'search-indexing',
        jobId: 'job-2',
        jobName: 'add',
        attemptsMade: 1,
        error: new Error('x'),
      }),
    ).resolves.toBeUndefined();
  });

  it('mascara PII (e-mail, telefone, CPF) em strings do payload e no erro', async () => {
    await recordDeadLetter({
      queue: 'whatsapp-outbound',
      jobId: 'job-pii',
      organizationId: 'org-1',
      jobName: 'send',
      attemptsMade: 3,
      error: new Error('falha ao enviar para cliente.teste@example.com tel (11) 98765-4321'),
      data: {
        phoneE164: '+5511987654321',
        body: 'Olá, seu CPF é 123.456.789-09',
        nested: { email: 'contato@empresa.com.br' },
      },
    });

    const details = JSON.parse(auditLogCreateMock.mock.calls[0][0].data.details);
    const serialized = JSON.stringify(details);
    expect(serialized).not.toContain('cliente.teste@example.com');
    expect(serialized).not.toContain('11987654321');
    expect(serialized).not.toContain('123.456.789-09');
    expect(serialized).not.toContain('contato@empresa.com.br');
    expect(details.data.phoneE164).toContain('[TELEFONE_OCULTO]');
    expect(details.data.body).toContain('[CPF_OCULTO]');
    expect(details.data.nested.email).toContain('[EMAIL_OCULTO]');
    expect(details.lastError).toContain('[EMAIL_OCULTO]');
    expect(details.lastError).toContain('[TELEFONE_OCULTO]');
  });

  it('redige chaves sensíveis dentro do payload do job', async () => {
    await recordDeadLetter({
      queue: 'enrichment-queue',
      jobId: 'job-3',
      organizationId: 'org-1',
      jobName: 'enrich',
      attemptsMade: 3,
      error: new Error('falhou'),
      data: { companyId: 'c1', apiKey: 'segredo-real' },
    });

    const details = JSON.parse(auditLogCreateMock.mock.calls[0][0].data.details);
    expect(details.data.apiKey).toBe('[REDACTED]');
    expect(details.data.companyId).toBe('c1');
  });
});

describe('recordDeadLetter — escopo system/global (B2-15)', () => {
  it('sem organização, guarda só metadados e nunca o payload do job', async () => {
    await recordDeadLetter({
      queue: 'search-indexing',
      jobId: 'job-system',
      jobName: 'add',
      attemptsMade: 3,
      error: new Error('meilisearch indisponível'),
      data: { index: 'leads', data: [{ id: 'lead-1', organizationId: 'org-secreta' }] },
    });

    const data = auditLogCreateMock.mock.calls[0][0].data;
    expect(data.tenantId).toBe('');
    const details = JSON.parse(data.details);
    expect(details.scope).toBe('system');
    expect(details.data).toBeUndefined();
    expect(JSON.stringify(details)).not.toContain('org-secreta');
    expect(JSON.stringify(details)).not.toContain('lead-1');
  });
});

describe('idempotência e isolamento tenant da DLQ (B2-15/B2-16)', () => {
  it('reprocessKey difere entre organizações com mesmo job/correlação', () => {
    const base = {
      queue: 'q',
      jobId: 'job-1',
      jobName: 'run',
      attemptsMade: 3,
      error: new Error('x'),
      correlationId: 'corr-1',
    };
    const orgA = buildFailureState({ ...base, organizationId: 'org-a' });
    const orgB = buildFailureState({ ...base, organizationId: 'org-b' });
    const system = buildFailureState({ ...base, organizationId: null });
    expect(orgA.reprocessKey).not.toBe(orgB.reprocessKey);
    expect(orgA.reprocessKey).not.toBe(system.reprocessKey);
  });

  it('grava com id determinístico derivado da reprocessKey', async () => {
    await recordDeadLetter({
      queue: 'q',
      jobId: 'job-1',
      jobName: 'run',
      organizationId: 'org-a',
      attemptsMade: 3,
      correlationId: 'corr-1',
      error: new Error('x'),
    });
    const data = auditLogCreateMock.mock.calls[0][0].data;
    const details = JSON.parse(data.details);
    expect(data.id).toBe(`dlq_${details.reprocessKey}`);
  });

  it('evento de falha repetido (P2002) é idempotente e não lança', async () => {
    auditLogCreateMock.mockRejectedValue(
      Object.assign(new Error('unique violation'), { code: 'P2002' }),
    );
    await expect(
      recordDeadLetter({
        queue: 'q',
        jobId: 'job-1',
        jobName: 'run',
        organizationId: 'org-a',
        attemptsMade: 3,
        error: new Error('x'),
      }),
    ).resolves.toBeUndefined();
  });

  it('organizationId só com espaços cai em escopo system sem payload', async () => {
    await recordDeadLetter({
      queue: 'q',
      jobId: 'job-blank',
      jobName: 'run',
      organizationId: '   ',
      attemptsMade: 1,
      error: new Error('x'),
      data: { leadId: 'lead-secreto' },
    });
    const data = auditLogCreateMock.mock.calls[0][0].data;
    expect(data.tenantId).toBe('');
    const details = JSON.parse(data.details);
    expect(details.scope).toBe('system');
    expect(details.data).toBeUndefined();
describe('recordDeadLetter — valores não-JSON no payload (cobertura delta)', () => {
  it('serializa bigint/function como string sem lançar', async () => {
      queue: 'enrichment-queue',
      jobId: 'job-nonjson',
      organizationId: 'org-1',
      jobName: 'enrich',
      error: new Error('falhou'),
      data: { total: 42n, callback: () => 'x' },
    const details = JSON.parse(auditLogCreateMock.mock.calls[0][0].data.details);
    expect(details.data.total).toBe('42');
    expect(typeof details.data.callback).toBe('string');
  });
});
