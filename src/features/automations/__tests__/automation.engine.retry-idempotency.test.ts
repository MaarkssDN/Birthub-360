import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Onda 7 (Agente 07) — dois gaps reais fechados nesta suíte:
// 1. Retry com backoff quando a ação de uma automação falha (antes: falhava uma vez e acabava).
// 2. Idempotência de disparo: o mesmo evento processado duas vezes (replay/corrida) só executa a
//    ação uma vez, via `automation-idempotency.service.ts` (dedupe por hash do evento no Redis).
//
// Mocks: `prisma`, `notificationService` e `automationHistoryService` são substituídos por
// dublês simples — o objetivo aqui é o COMPORTAMENTO do motor (quantas vezes a ação/efeito
// colateral roda, o que vai para o histórico), não a persistência real (já coberta noutro nível).
// `@/lib/queue/redis` usa um Redis falso em memória com semântica real de `SET NX EX`, para que o
// dedupe de idempotência seja exercitado de ponta a ponta (mesma lógica que roda em produção),
// não simulado por fora.

const mocks = vi.hoisted(() => ({
  automationFindMany: vi.fn(),
  automationFindFirst: vi.fn(async ({ where }: any) => ({
    id: where.id,
    updatedAt: new Date('2026-08-01T00:00:00.000Z'),
  })),
  automationUpdate: vi.fn(),
  activityCreate: vi.fn(),
  notificationCreate: vi.fn(),
  historyRecord: vi.fn(),
  auditLogCreate: vi.fn(async () => ({})),
  auditLogFindMany: vi.fn(async () => []),
  auditLogDeleteMany: vi.fn(async () => ({ count: 1 })),
  deadLetterRecord: vi.fn(),
  sendEmail: vi.fn(),
  loggerInfo: vi.fn(),
  loggerWarn: vi.fn(),
  loggerError: vi.fn(),
  redisStore: new Map<string, number>(),
  redisValues: new Map<string, string>(),
  releaseFailuresRemaining: 0,
}));

vi.mock('@/lib/prisma', () => ({
  prisma: {
    automation: {
      findMany: mocks.automationFindMany,
      findFirst: mocks.automationFindFirst,
      update: mocks.automationUpdate,
      updateMany: mocks.automationUpdate,
    },
    activity: { create: mocks.activityCreate },
    auditLog: {
      create: mocks.auditLogCreate,
      findMany: mocks.auditLogFindMany,
      deleteMany: mocks.auditLogDeleteMany,
    },
  },
}));

vi.mock('@/lib/logger', () => ({
  logger: { info: mocks.loggerInfo, warn: mocks.loggerWarn, error: mocks.loggerError },
}));

vi.mock('@/features/notifications/notification.service', () => ({
  notificationService: { create: mocks.notificationCreate },
}));

vi.mock('@/features/automations/automation-history.service', () => ({
  automationHistoryService: { record: mocks.historyRecord },
}));

vi.mock('@/lib/queue/deadLetter', () => ({
  recordDeadLetter: mocks.deadLetterRecord,
}));

vi.mock('@/lib/email/mailer', () => ({
  sendEmail: mocks.sendEmail,
  MailerNotConfiguredError: class MailerNotConfiguredError extends Error {},
}));

// Redis falso com a mesma semântica de `SET key value EX ttl NX` usada por
// `automation-idempotency.service.ts` — TTL real respeitado, para o teste de "conteúdo diferente
// não deduplica" ficar honesto (chave diferente => sempre aceita).
vi.mock('@/lib/queue/redis', () => ({
  redisConfigured: true,
  cacheConnection: {
    set: vi.fn(async (key: string, value: string, _ex: 'EX', ttlSeconds: number, _nx: 'NX') => {
      const now = Date.now();
      const expiresAt = mocks.redisStore.get(key);
      if (expiresAt !== undefined && expiresAt > now) return null;
      mocks.redisStore.set(key, now + ttlSeconds * 1000);
      mocks.redisValues.set(key, value);
      return 'OK';
    }),
    // Só o script compare-and-delete da liberação do claim é implementado; os
    // demais scripts (circuit/rate) seguem caindo no fallback em memória,
    // como antes deste fake ganhar `eval`.
    eval: vi.fn(async (script: string, _numKeys: number, key: string, token: string) => {
      if (!script.includes("redis.call('DEL'")) {
        throw new Error('eval não implementado no fake');
      }
      if (mocks.releaseFailuresRemaining > 0) {
        mocks.releaseFailuresRemaining -= 1;
        throw new Error('ECONNRESET');
      }
      if (mocks.redisValues.get(key) !== token) return 0;
      mocks.redisValues.delete(key);
      mocks.redisStore.delete(key);
      return 1;
    }),
    del: vi.fn(async (key: string) => {
      mocks.redisValues.delete(key);
      const existed = mocks.redisStore.delete(key);
      return existed ? 1 : 0;
    }),
  },
}));

import type { AutomationEvent } from '../automation.engine.js';
import { __resetAutomationCircuitBreakerForTests, automationEngine } from '../automation.engine.js';
import { __resetAutomationRateLimitForTests } from '../automation-rate-limit.service.js';
import { __resetDeferredAutomationRedisCleanupsForTests } from '../automation-redis-retry.js';

function makeAutomation(overrides: Record<string, unknown> = {}) {
  return {
    id: 'auto-1',
    organizationId: 'org-1',
    name: 'Notifica time',
    enabled: true,
    trigger: 'Lead_Criado',
    conditions: null,
    action: 'Notificar_Equipe',
    actionConfig: { channel: 'in_app' },
    lastRunAt: null,
    runCount: 0,
    updatedAt: new Date('2026-08-01T00:00:00.000Z'),
    ...overrides,
  };
}

const baseEvent: AutomationEvent = {
  organizationId: 'org-1',
  trigger: 'Lead criado',
  entity: 'Lead',
  entityId: 'lead-1',
  data: { status: 'Novo', owner: 'Maria' },
};

describe('AutomationEngine — retry com backoff', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // clearAllMocks não limpa fila de *Once não consumida (ex.: e-mail do retry
    // barrado pelo kill-switch nunca é chamado) — reset explícito evita vazar
    // implementação de um teste para o seguinte.
    mocks.sendEmail.mockReset();
    mocks.automationFindFirst.mockReset();
    mocks.automationFindFirst.mockImplementation(async ({ where }: any) => ({
      id: where.id,
      updatedAt: new Date('2026-08-01T00:00:00.000Z'),
    }));
    __resetAutomationCircuitBreakerForTests();
    __resetAutomationRateLimitForTests();
    __resetDeferredAutomationRedisCleanupsForTests();
    mocks.redisStore.clear();
    mocks.redisValues.clear();
    mocks.releaseFailuresRemaining = 0;
    mocks.automationUpdate.mockResolvedValue({ count: 1 });
    mocks.historyRecord.mockResolvedValue(undefined);
    mocks.deadLetterRecord.mockResolvedValue(undefined);
    mocks.notificationCreate.mockResolvedValue({ id: 'notif-1' });
  });

  it('ação transitória falha 2 vezes e sucede na 3ª tentativa: histórico registra sucesso com retryCount=2, sem duplicar o efeito colateral já bem-sucedido', async () => {
    mocks.automationFindMany.mockResolvedValue([
      makeAutomation({ actionConfig: { channel: 'email', to: 'time@birthhub360.com.br' } }),
    ]);
    mocks.sendEmail
      .mockRejectedValueOnce(new Error('ECONNRESET'))
      .mockRejectedValueOnce(new Error('ECONNRESET'))
      .mockResolvedValueOnce({ id: 'email-1' });

    const executed = await automationEngine.handle(baseEvent);

    expect(executed).toBe(1);
    expect(mocks.sendEmail).toHaveBeenCalledTimes(3);
    // A notificação in-app é o efeito colateral que JÁ tinha sucedido na 1ª tentativa — o
    // retry (motivado só pela falha do e-mail) não pode recriá-la a cada tentativa.
    expect(mocks.notificationCreate).toHaveBeenCalledTimes(1);
    expect(mocks.automationUpdate).toHaveBeenCalledTimes(1);
    expect(mocks.historyRecord).toHaveBeenCalledTimes(1);
    const history = mocks.historyRecord.mock.calls[0][0];
    expect(history.status).toBe('success');
    expect(history.retryCount).toBe(2);
  }, 10_000);

  it('ação transitória falha em todas as tentativas: histórico registra failed com retryCount = tentativas-1, execução conta em runCount/lastRunAt mesmo falhando (G4)', async () => {
    mocks.automationFindMany.mockResolvedValue([
      makeAutomation({ actionConfig: { channel: 'email', to: 'time@birthhub360.com.br' } }),
    ]);
    mocks.sendEmail.mockRejectedValue(new Error('SMTP indisponível'));

    const executed = await automationEngine.handle(baseEvent);

    expect(executed).toBe(0);
    expect(mocks.sendEmail).toHaveBeenCalledTimes(3);
    expect(mocks.automationUpdate).toHaveBeenCalledTimes(1);
    // Verdade de estado: lastRunAt avança mesmo em falha (sem runCount de sucesso).
    expect(mocks.automationUpdate).toHaveBeenCalledWith({
      where: {
        id: 'auto-1',
        organizationId: 'org-1',
        updatedAt: new Date('2026-08-01T00:00:00.000Z'),
      },
      data: { lastRunAt: expect.any(Date), updatedAt: new Date('2026-08-01T00:00:00.000Z') },
    });
    expect(mocks.historyRecord).toHaveBeenCalledTimes(1);
    const history = mocks.historyRecord.mock.calls[0][0];
    expect(history.status).toBe('failed');
    expect(history.retryCount).toBe(2);
    expect(history.error).toBeInstanceOf(Error);
    // Sem a chave do claim no histórico/DLQ, um replay manual não sabe qual marca
    // Redis correlacionar/liberar após conferir efeitos parciais.
    expect(history.idempotencyKey).toMatch(/^[a-f0-9]{64}$/);
    expect(history.claim).toBe('claimed');
    // DLQ durável registrada e claim liberado após falha final: replay do mesmo evento reprocessa.
    expect(mocks.deadLetterRecord).toHaveBeenCalledWith(
      expect.objectContaining({
        queue: 'automation-action',
        organizationId: 'org-1',
        attemptsMade: 3,
      }),
    );
    expect(mocks.redisStore.has(`automation:trigger:${history.idempotencyKey}`)).toBe(false);
    mocks.sendEmail.mockReset().mockResolvedValue({ id: 'email-ok' });
    const replay = await automationEngine.handle(baseEvent);
    expect(replay).toBe(1);
  }, 10_000);

  it('kill-switch na janela lote→1ª tentativa: desativada após circuit/rate/claim não executa a 1ª tentativa', async () => {
    mocks.automationFindMany.mockResolvedValue([
      makeAutomation({ actionConfig: { channel: 'email', to: 'time@birthhub360.com.br' } }),
    ]);
    // 1ª releitura (vez no lote, antes de circuit/rate/claim): ativa.
    // 2ª (janela até a 1ª tentativa): operador desligou/excluiu nesse meio-tempo.
    mocks.automationFindFirst
      .mockResolvedValueOnce({ id: 'auto-1', updatedAt: new Date('2026-08-01T00:00:00.000Z') })
      .mockResolvedValueOnce(null);
    mocks.sendEmail.mockResolvedValue({ id: 'email-1' });

    const executed = await automationEngine.handle(baseEvent);

    expect(executed).toBe(0);
    expect(mocks.sendEmail).not.toHaveBeenCalled();
    expect(mocks.notificationCreate).not.toHaveBeenCalled();
    expect(mocks.historyRecord).toHaveBeenCalledTimes(1);
    const history = mocks.historyRecord.mock.calls[0][0];
    expect(history.status).toBe('skipped_disabled');
    expect(history.reason).toContain('primeira tentativa');
    expect(history.claim).toBe('claimed');
    expect(history.idempotencyKey).toMatch(/^[a-f0-9]{64}$/);
    // Nenhuma tentativa executou: telemetria de execução não avança.
    expect(mocks.automationUpdate).not.toHaveBeenCalled();
  }, 10_000);

  it('falha ao revalidar na janela lote→1ª tentativa é fail-closed: não executa a 1ª tentativa', async () => {
    mocks.automationFindMany.mockResolvedValue([
      makeAutomation({ actionConfig: { channel: 'email', to: 'time@birthhub360.com.br' } }),
    ]);
    mocks.automationFindFirst
      .mockResolvedValueOnce({ id: 'auto-1', updatedAt: new Date('2026-08-01T00:00:00.000Z') })
      .mockRejectedValueOnce(new Error('banco fora do ar'));
    mocks.sendEmail.mockResolvedValue({ id: 'email-1' });

    const executed = await automationEngine.handle(baseEvent);

    expect(executed).toBe(0);
    expect(mocks.sendEmail).not.toHaveBeenCalled();
    expect(mocks.notificationCreate).not.toHaveBeenCalled();
    const history = mocks.historyRecord.mock.calls[0][0];
    expect(history.status).toBe('skipped_disabled');
    expect(history.reason).toContain('revalidação');
    expect(history.reason).toContain('primeira tentativa');
    expect(mocks.automationUpdate).not.toHaveBeenCalled();
  }, 10_000);

  it('kill-switch na janela libera claim e cota: reativada, o replay do mesmo evento executa', async () => {
    process.env.AUTOMATION_RATE_LIMIT_MAX_PER_WINDOW = '1';
    process.env.AUTOMATION_RATE_LIMIT_WINDOW_SECONDS = '60';
    try {
      mocks.automationFindMany.mockResolvedValue([
        makeAutomation({ actionConfig: { channel: 'email', to: 'time@birthhub360.com.br' } }),
      ]);
      // Lote: ativa. Janela: desativada — nenhum efeito acontece, então claim
      // (dedupe de 30min) e cota (limite 1) não podem ficar consumidos.
      mocks.automationFindFirst
        .mockResolvedValueOnce({ id: 'auto-1', updatedAt: new Date('2026-08-01T00:00:00.000Z') })
        .mockResolvedValueOnce(null);
      mocks.sendEmail.mockResolvedValue({ id: 'email-1' });

      await expect(automationEngine.handle(baseEvent)).resolves.toBe(0);
      expect(mocks.sendEmail).not.toHaveBeenCalled();
      expect(mocks.redisStore.size).toBe(0);

      // Operador reativa e o mesmo evento é reprocessado: executa de verdade.
      await expect(automationEngine.handle(baseEvent)).resolves.toBe(1);
      expect(mocks.sendEmail).toHaveBeenCalledTimes(1);
    } finally {
      delete process.env.AUTOMATION_RATE_LIMIT_MAX_PER_WINDOW;
      delete process.env.AUTOMATION_RATE_LIMIT_WINDOW_SECONDS;
    }
  }, 10_000);

  it('falha ao revalidar na janela também libera o claim: replay posterior executa', async () => {
    mocks.automationFindMany.mockResolvedValue([
      makeAutomation({ actionConfig: { channel: 'email', to: 'time@birthhub360.com.br' } }),
    ]);
    mocks.automationFindFirst
      .mockResolvedValueOnce({ id: 'auto-1', updatedAt: new Date('2026-08-01T00:00:00.000Z') })
      .mockRejectedValueOnce(new Error('banco fora do ar'));
    mocks.sendEmail.mockResolvedValue({ id: 'email-1' });

    await expect(automationEngine.handle(baseEvent)).resolves.toBe(0);
    expect(mocks.redisStore.size).toBe(0);

    await expect(automationEngine.handle(baseEvent)).resolves.toBe(1);
    expect(mocks.sendEmail).toHaveBeenCalledTimes(1);
  }, 10_000);

  it('release transitório na janela é retentado: replay posterior executa', async () => {
    mocks.automationFindMany.mockResolvedValue([
      makeAutomation({ actionConfig: { channel: 'email', to: 'time@birthhub360.com.br' } }),
    ]);
    mocks.automationFindFirst
      .mockResolvedValueOnce({ id: 'auto-1', updatedAt: new Date('2026-08-01T00:00:00.000Z') })
      .mockResolvedValueOnce(null);
    mocks.releaseFailuresRemaining = 1;
    mocks.sendEmail.mockResolvedValue({ id: 'email-1' });

    await expect(automationEngine.handle(baseEvent)).resolves.toBe(0);
    expect(mocks.redisStore.size).toBe(0);
    expect(mocks.historyRecord.mock.calls[0][0].reason).toContain('claim liberado');

    await expect(automationEngine.handle(baseEvent)).resolves.toBe(1);
    expect(mocks.sendEmail).toHaveBeenCalledTimes(1);
  }, 10_000);

  it('release persistente na janela declara parcial: cota estornada, claim segue dedupando', async () => {
    mocks.automationFindMany.mockResolvedValue([
      makeAutomation({ actionConfig: { channel: 'email', to: 'time@birthhub360.com.br' } }),
    ]);
    mocks.automationFindFirst
      .mockResolvedValueOnce({ id: 'auto-1', updatedAt: new Date('2026-08-01T00:00:00.000Z') })
      .mockResolvedValueOnce(null);
    mocks.releaseFailuresRemaining = 99;
    mocks.sendEmail.mockResolvedValue({ id: 'email-1' });

    await expect(automationEngine.handle(baseEvent)).resolves.toBe(0);
    const history = mocks.historyRecord.mock.calls[0][0];
    expect(history.reason).toContain('cota estornada');
    expect(history.reason).toContain(
      'claim não liberado ainda (cleanup diferido agendado; dedupe segue valendo até liberar)',
    );
    expect(mocks.redisStore.has(`automation:trigger:${history.idempotencyKey}`)).toBe(true);
    expect(mocks.sendEmail).not.toHaveBeenCalled();
    // Descritor durável do cleanup diferido: restart não perde a liberação.
    expect(mocks.auditLogCreate).toHaveBeenCalledTimes(1);
    const descriptor = mocks.auditLogCreate.mock.calls[0][0].data;
    expect(descriptor.action).toBe('AUTOMATION_CLEANUP_PENDING');
    expect(descriptor.tenantId).toBe('org-1');
    const details = JSON.parse(descriptor.details);
    expect(details.claimDeferred).toBe(true);
    expect(details.idempotencyKey).toBe(history.idempotencyKey);
    expect(details.correlationId).toBe(history.correlationId);
  }, 10_000);

  it('kill-switch durante a ação: regra desativada após a 1ª tentativa não executa o retry', async () => {
    mocks.automationFindMany.mockResolvedValue([
      makeAutomation({ actionConfig: { channel: 'email', to: 'time@birthhub360.com.br' } }),
    ]);
    // Releituras do lote e da janela lote→1ª tentativa: ativa.
    // Antes do retry: desativada/excluída.
    mocks.automationFindFirst
      .mockResolvedValueOnce({ id: 'auto-1', updatedAt: new Date('2026-08-01T00:00:00.000Z') })
      .mockResolvedValueOnce({ id: 'auto-1', updatedAt: new Date('2026-08-01T00:00:00.000Z') })
      .mockResolvedValueOnce(null);
    mocks.sendEmail
      .mockRejectedValueOnce(new Error('ECONNRESET'))
      .mockResolvedValueOnce({ id: 'email-1' });

    const executed = await automationEngine.handle(baseEvent);

    expect(executed).toBe(0);
    // O retry não pode disparar e-mail de regra que o operador já desligou.
    expect(mocks.sendEmail).toHaveBeenCalledTimes(1);
    expect(mocks.historyRecord).toHaveBeenCalledTimes(1);
    const history = mocks.historyRecord.mock.calls[0][0];
    expect(history.status).toBe('skipped_disabled');
    expect(history.retryCount).toBe(0);
    expect(history.reason).toContain('retry');
    expect(history.claim).toBe('claimed');
    expect(history.idempotencyKey).toMatch(/^[a-f0-9]{64}$/);
    // A 1ª tentativa executou de verdade: telemetria de execução avança como numa falha.
    expect(mocks.automationUpdate).toHaveBeenCalledTimes(1);
    // E o claim NÃO é liberado: houve efeito, replay do mesmo evento segue duplicado.
    expect(mocks.redisStore.has(`automation:trigger:${history.idempotencyKey}`)).toBe(true);
  }, 10_000);

  it('kill-switch durante o backoff: desativada antes da 3ª tentativa para com retryCount das tentativas feitas', async () => {
    mocks.automationFindMany.mockResolvedValue([
      makeAutomation({ actionConfig: { channel: 'email', to: 'time@birthhub360.com.br' } }),
    ]);
    mocks.automationFindFirst
      .mockResolvedValueOnce({ id: 'auto-1', updatedAt: new Date('2026-08-01T00:00:00.000Z') })
      .mockResolvedValueOnce({ id: 'auto-1', updatedAt: new Date('2026-08-01T00:00:00.000Z') })
      .mockResolvedValueOnce({ id: 'auto-1', updatedAt: new Date('2026-08-01T00:00:00.000Z') })
      .mockResolvedValueOnce(null);
    mocks.sendEmail.mockRejectedValue(new Error('ECONNRESET'));

    const executed = await automationEngine.handle(baseEvent);

    expect(executed).toBe(0);
    expect(mocks.sendEmail).toHaveBeenCalledTimes(2);
    const history = mocks.historyRecord.mock.calls[0][0];
    expect(history.status).toBe('skipped_disabled');
    expect(history.retryCount).toBe(1);
  }, 10_000);

  it('falha ao revalidar antes do retry é fail-closed: não executa a tentativa seguinte', async () => {
    mocks.automationFindMany.mockResolvedValue([
      makeAutomation({ actionConfig: { channel: 'email', to: 'time@birthhub360.com.br' } }),
    ]);
    // Lote + janela: ativa. Antes do retry: releitura falha.
    mocks.automationFindFirst
      .mockResolvedValueOnce({ id: 'auto-1', updatedAt: new Date('2026-08-01T00:00:00.000Z') })
      .mockResolvedValueOnce({ id: 'auto-1', updatedAt: new Date('2026-08-01T00:00:00.000Z') })
      .mockRejectedValueOnce(new Error('banco fora do ar'));
    mocks.sendEmail
      .mockRejectedValueOnce(new Error('ECONNRESET'))
      .mockResolvedValueOnce({ id: 'email-1' });

    const executed = await automationEngine.handle(baseEvent);

    expect(executed).toBe(0);
    expect(mocks.sendEmail).toHaveBeenCalledTimes(1);
    const history = mocks.historyRecord.mock.calls[0][0];
    expect(history.status).toBe('skipped_disabled');
    expect(history.reason).toContain('revalidação');
    expect(history.reason).toContain('retry');
  }, 10_000);

  it('erro de configuração da própria regra (destinatário de e-mail ausente) não entra em retry: falha uma única vez, sem tentar de novo', async () => {
    mocks.automationFindMany.mockResolvedValue([
      makeAutomation({ actionConfig: { channel: 'email' } }), // sem "to"
    ]);

    const executed = await automationEngine.handle(baseEvent);

    expect(executed).toBe(0);
    expect(mocks.sendEmail).not.toHaveBeenCalled();
    const history = mocks.historyRecord.mock.calls[0][0];
    expect(history.status).toBe('failed');
    expect(history.retryCount).toBe(0);
  });

  it('telemetria preserva updatedAt guardado por tenant e, se edição real venceu, preserva o novo instante', async () => {
    const editedAt = new Date('2026-08-01T00:05:00.000Z');
    mocks.automationFindMany.mockResolvedValue([makeAutomation()]);
    mocks.automationUpdate.mockResolvedValueOnce({ count: 0 }).mockResolvedValueOnce({ count: 1 });
    // Revalidações kill-switch do lote e da janela (regra ainda no snapshot);
    // a edição vence durante a ação e a releitura da telemetria vê o novo instante.
    mocks.automationFindFirst
      .mockResolvedValueOnce({
        id: 'auto-1',
        updatedAt: new Date('2026-08-01T00:00:00.000Z'),
      })
      .mockResolvedValueOnce({
        id: 'auto-1',
        updatedAt: new Date('2026-08-01T00:00:00.000Z'),
      })
      .mockResolvedValue({ updatedAt: editedAt });

    const executed = await automationEngine.handle(baseEvent);

    expect(executed).toBe(1);
    expect(mocks.automationUpdate).toHaveBeenNthCalledWith(1, {
      where: {
        id: 'auto-1',
        organizationId: 'org-1',
        updatedAt: new Date('2026-08-01T00:00:00.000Z'),
      },
      data: {
        lastRunAt: expect.any(Date),
        runCount: { increment: 1 },
        updatedAt: new Date('2026-08-01T00:00:00.000Z'),
      },
    });
    expect(mocks.automationFindFirst).toHaveBeenCalledWith({
      where: { id: 'auto-1', organizationId: 'org-1' },
      select: { updatedAt: true },
    });
    expect(mocks.automationUpdate).toHaveBeenLastCalledWith({
      where: { id: 'auto-1', organizationId: 'org-1', updatedAt: editedAt },
      data: { lastRunAt: expect.any(Date), runCount: { increment: 1 }, updatedAt: editedAt },
    });
  });
});

describe('AutomationEngine — idempotência de disparo', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.sendEmail.mockReset();
    mocks.automationFindFirst.mockReset();
    mocks.automationFindFirst.mockImplementation(async ({ where }: any) => ({
      id: where.id,
      updatedAt: new Date('2026-08-01T00:00:00.000Z'),
    }));
    mocks.redisStore.clear();
    mocks.redisValues.clear();
    mocks.releaseFailuresRemaining = 0;
    mocks.automationUpdate.mockResolvedValue({ count: 1 });
    mocks.historyRecord.mockResolvedValue(undefined);
    mocks.deadLetterRecord.mockResolvedValue(undefined);
    mocks.notificationCreate.mockResolvedValue({ id: 'notif-1' });
    mocks.automationFindMany.mockResolvedValue([makeAutomation()]);
  });

  it('o mesmo evento de disparo, processado duas vezes (replay/corrida), só executa a ação uma vez', async () => {
    const firstRun = await automationEngine.handle(baseEvent);
    const secondRun = await automationEngine.handle({ ...baseEvent, data: { ...baseEvent.data } });

    expect(firstRun).toBe(1);
    expect(secondRun).toBe(0);
    expect(mocks.notificationCreate).toHaveBeenCalledTimes(1);
    // A segunda chamada não roda a ação nem avança telemetria, mas a não-execução
    // fica no histórico como skipped_duplicate (G4), correlacionada ao claim.
    expect(mocks.automationUpdate).toHaveBeenCalledTimes(1);
    expect(mocks.historyRecord).toHaveBeenCalledTimes(2);
    const skip = mocks.historyRecord.mock.calls[1][0];
    expect(skip.status).toBe('skipped_duplicate');
    expect(skip.claim).toBe('duplicate');
    expect(skip.idempotencyKey).toMatch(/^[a-f0-9]{64}$/);
    expect(skip.reason).toContain('dedupe');
  });

  it('dois eventos com conteúdo distinto (mesma automação/entidade) NÃO são deduplicados — cada um é um evento de negócio real', async () => {
    const firstRun = await automationEngine.handle(baseEvent);
    const secondRun = await automationEngine.handle({
      ...baseEvent,
      data: { status: 'Proposta Enviada', owner: 'Maria' },
    });

    expect(firstRun).toBe(1);
    expect(secondRun).toBe(1);
    expect(mocks.notificationCreate).toHaveBeenCalledTimes(2);
  });

  it('eventos de organizações diferentes para o "mesmo" conteúdo nunca colidem', async () => {
    const firstRun = await automationEngine.handle(baseEvent);
    const secondRun = await automationEngine.handle({ ...baseEvent, organizationId: 'org-2' });

    expect(firstRun).toBe(1);
    // org-2 não tem automação nenhuma no mock (findMany sempre devolve a mesma automação de
    // org-1 neste teste) — o ponto aqui é só confirmar que a idempotência não bloqueou por
    // engano; `handleScoped` já filtra por organizationId na query real.
    expect(secondRun).toBe(1);
    expect(mocks.notificationCreate).toHaveBeenCalledTimes(2);
  });
});

describe('AutomationEngine — contador de execução (G4)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.redisStore.clear();
    mocks.redisValues.clear();
    mocks.releaseFailuresRemaining = 0;
    mocks.historyRecord.mockResolvedValue(undefined);
    mocks.notificationCreate.mockResolvedValue({ id: 'notif-1' });
    mocks.automationFindMany.mockResolvedValue([makeAutomation()]);
  });

  it('falha ao gravar lastRunAt/runCount não derruba a execução nem o histórico', async () => {
    mocks.automationUpdate.mockRejectedValue(new Error('DB fora do ar'));

    const executed = await automationEngine.handle(baseEvent);

    expect(executed).toBe(1);
    expect(mocks.historyRecord).toHaveBeenCalledTimes(1);
    expect(mocks.historyRecord.mock.calls[0][0].status).toBe('success');
  });
});

describe('AutomationEngine — teto de regras ativas (G4)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.redisStore.clear();
    mocks.redisValues.clear();
    mocks.releaseFailuresRemaining = 0;
    mocks.automationUpdate.mockResolvedValue({ count: 1 });
    mocks.historyRecord.mockResolvedValue(undefined);
    mocks.notificationCreate.mockResolvedValue({ id: 'notif-1' });
    mocks.automationFindMany.mockResolvedValue([makeAutomation()]);
  });

  it('busca regras com take/orderBy determinísticos, nunca ilimitada', async () => {
    await automationEngine.handle(baseEvent);

    // take = teto+1: a regra extra só prova truncamento (skipped_cap_exceeded),
    // nunca é avaliada; exatamente 200 regras não gera skip falso.
    expect(mocks.automationFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        take: 201,
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      }),
    );
  });
});

describe('AutomationEngine — circuit-breaker por regra (G4)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.redisStore.clear();
    mocks.redisValues.clear();
    mocks.releaseFailuresRemaining = 0;
    __resetAutomationCircuitBreakerForTests();
    mocks.automationUpdate.mockResolvedValue({ count: 1 });
    mocks.historyRecord.mockResolvedValue(undefined);
    mocks.notificationCreate.mockResolvedValue({ id: 'notif-1' });
    // channel email sem destinatário = PermanentAutomationError (falha final sem retry)
    mocks.automationFindMany.mockResolvedValue([
      makeAutomation({ actionConfig: { channel: 'email' } }),
    ]);
  });

  it('após 5 falhas finais consecutivas, pula a regra sem executar a ação', async () => {
    for (let i = 0; i < 5; i++) {
      await automationEngine.handle({ ...baseEvent, data: { status: `S${i}`, owner: 'Maria' } });
    }
    const callsAfterOpen = mocks.notificationCreate.mock.calls.length;

    const executed = await automationEngine.handle({
      ...baseEvent,
      data: { status: 'S5', owner: 'Maria' },
    });

    expect(executed).toBe(0);
    expect(mocks.notificationCreate.mock.calls.length).toBe(callsAfterOpen);
  });
});

describe('AutomationEngine — rate-limit por tenant+regra (G4)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.redisStore.clear();
    mocks.redisValues.clear();
    mocks.releaseFailuresRemaining = 0;
    __resetAutomationCircuitBreakerForTests();
    __resetAutomationRateLimitForTests();
    __resetDeferredAutomationRedisCleanupsForTests();
    mocks.automationUpdate.mockResolvedValue({ count: 1 });
    mocks.historyRecord.mockResolvedValue(undefined);
    mocks.notificationCreate.mockResolvedValue({ id: 'notif-1' });
    mocks.automationFindMany.mockResolvedValue([makeAutomation()]);
    process.env.AUTOMATION_RATE_LIMIT_MAX_PER_WINDOW = '2';
    process.env.AUTOMATION_RATE_LIMIT_WINDOW_SECONDS = '60';
  });

  afterEach(() => {
    delete process.env.AUTOMATION_RATE_LIMIT_MAX_PER_WINDOW;
    delete process.env.AUTOMATION_RATE_LIMIT_WINDOW_SECONDS;
  });

  it('dentro do limite executa; excesso pula sem ação e sem consumir o claim de idempotência', async () => {
    // Eventos distintos (conteúdo diferente) para o dedupe não mascarar o rate-limit.
    const e1 = { ...baseEvent, entityId: 'lead-1', data: { status: 'Novo', owner: 'Maria' } };
    const e2 = { ...baseEvent, entityId: 'lead-2', data: { status: 'Novo', owner: 'Maria' } };
    const e3 = { ...baseEvent, entityId: 'lead-3', data: { status: 'Novo', owner: 'Maria' } };

    await expect(automationEngine.handle(e1)).resolves.toBe(1);
    await expect(automationEngine.handle(e2)).resolves.toBe(1);
    await expect(automationEngine.handle(e3)).resolves.toBe(0);

    expect(mocks.notificationCreate).toHaveBeenCalledTimes(2);
    // Só 2 claims gravados: o excesso foi barrado ANTES do claim, então o mesmo evento
    // pode executar numa janela seguinte em vez de cair como duplicado.
    expect(mocks.redisStore.size).toBe(2);
    expect(mocks.loggerWarn).toHaveBeenCalledWith(
      expect.objectContaining({ automationId: 'auto-1', limit: 2, windowSeconds: 60 }),
      expect.stringContaining('rate-limit'),
    );
  });

  it('replay duplicado não consome cota: evento distinto seguinte ainda executa no limite', async () => {
    const e1 = { ...baseEvent, entityId: 'lead-1', data: { status: 'Novo', owner: 'Maria' } };
    const e2 = { ...baseEvent, entityId: 'lead-2', data: { status: 'Novo', owner: 'Maria' } };

    await expect(automationEngine.handle(e1)).resolves.toBe(1);
    // Replay do mesmo evento: barrado no claim, sem efeito — a cota que a
    // checagem de rate-limit consumiu antes do claim tem de ser estornada.
    await expect(automationEngine.handle(e1)).resolves.toBe(0);
    await expect(automationEngine.handle(e2)).resolves.toBe(1);

    expect(mocks.notificationCreate).toHaveBeenCalledTimes(2);
    const statuses = mocks.historyRecord.mock.calls.map((call: any) => call[0].status);
    expect(statuses).toEqual(['success', 'skipped_duplicate', 'success']);
  });
});
