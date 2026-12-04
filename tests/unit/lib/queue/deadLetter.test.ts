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

// NP-O02-S01 / Sanitizer anti-PII WhatsApp: job.data de comandos 'send' carrega
// `number` (telefone) e `text` (corpo da mensagem) — PII real que não casa com
// SENSITIVE_KEY. Antes da correção, details.data ia para AuditLog.details cru.
describe('recordDeadLetter — máscara anti-PII (WhatsApp/DLQ)', () => {
  it('mascara CPF, e-mail e telefone em mensagens de erro', () => {
    const failure = buildFailureState({
      queue: 'whatsapp-command',
      jobId: 'job-pii-1',
      jobName: 'send',
      attemptsMade: 3,
      error: new Error(
        'envio falhou para joao.silva@empresa.com.br cpf 123.456.789-09 tel +55 11 98765-4321',
      ),
      correlationId: 'corr-pii',
    });

    expect(failure.lastError).not.toContain('joao.silva@empresa.com.br');
    expect(failure.lastError).not.toContain('123.456.789-09');
    expect(failure.lastError).not.toContain('98765-4321');
    expect(failure.lastError).not.toContain('+55 11 98765-4321');
    expect(failure.lastError).toContain('[EMAIL_OCULTO]');
    expect(failure.lastError).toContain('[CPF_OCULTO]');
    expect(failure.lastError).toContain('[TELEFONE_OCULTO]');
  });

  it('mascara PII dentro de data do job (number/text/phoneE164/body)', async () => {
    await recordDeadLetter({
      queue: 'whatsapp-command',
      jobId: 'job-pii-2',
      jobName: 'send',
      organizationId: 'org-1',
      attemptsMade: 3,
      error: new Error('timeout'),
      data: {
        type: 'send',
        organizationId: 'org-1',
        number: '5511987654321',
        text: 'Olá Maria, seu cpf é 123.456.789-09 e e-mail maria@cliente.com.br',
        context: { leadId: 'lead-1', email: 'maria@cliente.com.br' },
      },
    });

    const details = JSON.parse(auditLogCreateMock.mock.calls[0][0].data.details);
    const serialized = JSON.stringify(details.data);
    expect(serialized).not.toContain('5511987654321');
    expect(serialized).not.toContain('123.456.789-09');
    expect(serialized).not.toContain('maria@cliente.com.br');
    // Estrutura preservada para reprocessamento/leitura do failure state.
    expect(details.data.type).toBe('send');
    expect(details.data.context.leadId).toBe('lead-1');
  });

  it('mascara telefone em variantes +55, DDD e JID do WhatsApp', async () => {
    await recordDeadLetter({
      queue: 'whatsapp-command',
      jobId: 'job-pii-3',
      jobName: 'send',
      attemptsMade: 1,
      error: new Error('jid 5511912345678@s.whatsapp.net falhou tel (11) 91234-5678'),
      data: { remoteJid: '5511912345678@s.whatsapp.net', phone: '(11) 91234-5678' },
    });

    const details = JSON.parse(auditLogCreateMock.mock.calls[0][0].data.details);
    const serialized = JSON.stringify(details);
    expect(serialized).not.toContain('5511912345678');
    expect(serialized).not.toContain('91234-5678');
    expect(details.lastError).toContain('[TELEFONE_OCULTO]');
  });
});
