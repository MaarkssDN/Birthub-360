import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Onda 7 (Agente 07) — gap real de idempotência: o mesmo evento de gatilho podia chegar ao motor
// mais de uma vez (replay, corrida entre workers) e rodar a ação duas vezes. Este arquivo testa o
// primitivo de dedupe isoladamente (a integração completa com `automation.engine.ts` está em
// `automation.engine.retry-idempotency.test.ts`).

const mocks = vi.hoisted(() => ({
  redisConfigured: true,
  set: vi.fn<
    (key: string, value: string, ex: string, ttl: number, nx: string) => Promise<'OK' | null>
  >(),
  eval: vi.fn<(script: string, numKeys: number, key: string, token: string) => Promise<number>>(),
  del: vi.fn<(key: string) => Promise<number>>(),
  loggerWarn: vi.fn(),
}));

vi.mock('../../../lib/queue/redis.js', () => ({
  get redisConfigured() {
    return mocks.redisConfigured;
  },
  cacheConnection: {
    set: mocks.set,
    eval: mocks.eval,
    del: mocks.del,
  },
}));

vi.mock('../../../lib/logger.js', () => ({
  logger: { info: vi.fn(), warn: mocks.loggerWarn, error: vi.fn() },
}));

import {
  buildTriggerIdempotencyKey,
  claimAutomationTrigger,
  releaseAutomationTrigger,
  releaseAutomationTriggerClaim,
  TRIGGER_IDEMPOTENCY_TTL_SECONDS,
} from '../automation-idempotency.service.js';
import { __resetDeferredAutomationRedisCleanupsForTests } from '../automation-redis-retry.js';

describe('buildTriggerIdempotencyKey', () => {
  const identity = {
    automationId: 'auto-1',
    organizationId: 'org-1',
    entity: 'Lead',
    entityId: 'lead-1',
    trigger: 'Lead criado',
    data: { status: 'Novo', owner: 'Maria' },
  };

  it('é determinístico: a mesma identidade sempre produz a mesma chave', () => {
    expect(buildTriggerIdempotencyKey(identity)).toBe(buildTriggerIdempotencyKey({ ...identity }));
  });

  it('é indiferente à ordem das chaves de `data` (hash estável, não string bruta)', () => {
    const reordered = { ...identity, data: { owner: 'Maria', status: 'Novo' } };
    expect(buildTriggerIdempotencyKey(identity)).toBe(buildTriggerIdempotencyKey(reordered));
  });

  it('muda quando o conteúdo do evento muda — dois disparos legítimos e distintos nunca colidem', () => {
    const distinct = { ...identity, data: { status: 'Proposta Enviada', owner: 'Maria' } };
    expect(buildTriggerIdempotencyKey(identity)).not.toBe(buildTriggerIdempotencyKey(distinct));
  });

  it('muda por automationId, entityId ou trigger — nunca cruza automação/entidade/gatilho diferentes', () => {
    expect(buildTriggerIdempotencyKey(identity)).not.toBe(
      buildTriggerIdempotencyKey({ ...identity, automationId: 'auto-2' }),
    );
    expect(buildTriggerIdempotencyKey(identity)).not.toBe(
      buildTriggerIdempotencyKey({ ...identity, entityId: 'lead-2' }),
    );
    expect(buildTriggerIdempotencyKey(identity)).not.toBe(
      buildTriggerIdempotencyKey({ ...identity, trigger: 'Lead mudou de status' }),
    );
  });
});

describe('claimAutomationTrigger', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.redisConfigured = true;
  });

  it('primeira reivindicação (SET NX bem-sucedido) retorna "claimed"', async () => {
    mocks.set.mockResolvedValue('OK');
    const result = await claimAutomationTrigger('chave-1');
    expect(result).toBe('claimed');
    expect(mocks.set).toHaveBeenCalledWith(
      'automation:trigger:chave-1',
      '1',
      'EX',
      TRIGGER_IDEMPOTENCY_TTL_SECONDS,
      'NX',
    );
  });

  it('segunda reivindicação da mesma chave (SET NX recusado) retorna "duplicate"', async () => {
    mocks.set.mockResolvedValue(null);
    const result = await claimAutomationTrigger('chave-1');
    expect(result).toBe('duplicate');
  });

  it('sem Redis configurado, não chama o Redis e falha aberto ("unavailable")', async () => {
    mocks.redisConfigured = false;
    const result = await claimAutomationTrigger('chave-1');
    expect(result).toBe('unavailable');
    expect(mocks.set).not.toHaveBeenCalled();
  });

  it('Redis indisponível (erro na chamada) falha aberto ("unavailable") e loga o problema', async () => {
    mocks.set.mockRejectedValue(new Error('ECONNREFUSED'));
    const result = await claimAutomationTrigger('chave-1');
    expect(result).toBe('unavailable');
    expect(mocks.loggerWarn).toHaveBeenCalledTimes(1);
  });

  it('aceita um TTL customizado', async () => {
    mocks.set.mockResolvedValue('OK');
    await claimAutomationTrigger('chave-1', 60);
    expect(mocks.set).toHaveBeenCalledWith('automation:trigger:chave-1', '1', 'EX', 60, 'NX');
  });

  it('grava o token do reivindicante quando informado', async () => {
    mocks.set.mockResolvedValue('OK');
    await claimAutomationTrigger('chave-1', undefined, 'token-a');
    expect(mocks.set).toHaveBeenCalledWith(
      'automation:trigger:chave-1',
      'token-a',
      'EX',
      TRIGGER_IDEMPOTENCY_TTL_SECONDS,
      'NX',
    );
  });
});

describe('releaseAutomationTriggerClaim', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    __resetDeferredAutomationRedisCleanupsForTests();
    mocks.redisConfigured = true;
  });

  afterEach(() => {
    __resetDeferredAutomationRedisCleanupsForTests();
    vi.useRealTimers();
  });

  it('libera só com compare-and-delete pelo token do reivindicante', async () => {
    mocks.eval.mockResolvedValue(1);
    await expect(releaseAutomationTriggerClaim('chave-1', 'token-a')).resolves.toBe('released');
    const [script, numKeys, key, token] = mocks.eval.mock.calls[0];
    expect(script).toContain("local current = redis.call('GET', KEYS[1])");
    expect(script).toContain('if current == ARGV[1] then');
    expect(script).toContain('return -1');
    expect(script).toContain("redis.call('DEL', KEYS[1])");
    expect(numKeys).toBe(1);
    expect(key).toBe('automation:trigger:chave-1');
    expect(token).toBe('token-a');
  });

  it('token divergente (claim de outro processo) não libera', async () => {
    mocks.eval.mockResolvedValue(0);
    await expect(releaseAutomationTriggerClaim('chave-1', 'token-b')).resolves.toBe('failed');
  });

  it('sem Redis falha; outage persistente agenda diferido sem lançar', async () => {
    mocks.redisConfigured = false;
    await expect(releaseAutomationTriggerClaim('chave-1', 'token-a')).resolves.toBe('failed');
    expect(mocks.eval).not.toHaveBeenCalled();

    mocks.redisConfigured = true;
    mocks.eval.mockRejectedValue(new Error('ECONNREFUSED'));
    await expect(releaseAutomationTriggerClaim('chave-1', 'token-a')).resolves.toBe('deferred');
    expect(mocks.eval).toHaveBeenCalledTimes(3);
    expect(mocks.loggerWarn).toHaveBeenCalledTimes(1);
  });

  it('falha transitória no release é retentada e libera o claim', async () => {
    mocks.eval.mockRejectedValueOnce(new Error('ECONNRESET')).mockResolvedValueOnce(1);
    await expect(releaseAutomationTriggerClaim('chave-1', 'token-a')).resolves.toBe('released');
    expect(mocks.eval).toHaveBeenCalledTimes(2);
    expect(mocks.loggerWarn).not.toHaveBeenCalled();
  });

  it('erro de autenticação não é retentado', async () => {
    mocks.eval.mockRejectedValue(new Error('NOAUTH Authentication required'));
    await expect(releaseAutomationTriggerClaim('chave-1', 'token-a')).resolves.toBe('failed');
    expect(mocks.eval).toHaveBeenCalledTimes(1);
    expect(mocks.loggerWarn).toHaveBeenCalledTimes(1);
  });

  it('sucesso ambíguo: erro após apagar e retry encontra claim ausente', async () => {
    mocks.eval.mockRejectedValueOnce(new Error('resposta perdida')).mockResolvedValueOnce(-1);
    await expect(releaseAutomationTriggerClaim('chave-1', 'token-a')).resolves.toBe('released');
    expect(mocks.eval).toHaveBeenCalledTimes(2);
  });

  it('outage além do retry curto agenda release diferido deduplicado e libera ao Redis voltar', async () => {
    vi.useFakeTimers();
    try {
      mocks.eval.mockRejectedValue(new Error('ECONNREFUSED'));
      const first = releaseAutomationTriggerClaim('chave-outage', 'token-a');
      await vi.advanceTimersByTimeAsync(400);
      await expect(first).resolves.toBe('deferred');
      expect(mocks.eval).toHaveBeenCalledTimes(3);

      const duplicate = releaseAutomationTriggerClaim('chave-outage', 'token-a');
      await vi.advanceTimersByTimeAsync(400);
      await expect(duplicate).resolves.toBe('deferred');
      expect(mocks.eval).toHaveBeenCalledTimes(6);

      mocks.eval.mockResolvedValue(1);
      await vi.advanceTimersByTimeAsync(5_000);
      // Uma única operação diferida para a mesma identidade, apesar dos dois pedidos.
      expect(mocks.eval).toHaveBeenCalledTimes(7);
      await vi.advanceTimersByTimeAsync(60_000);
      expect(mocks.eval).toHaveBeenCalledTimes(7);
    } finally {
      vi.useRealTimers();
    }
  });

  it('erro de autenticação não agenda release diferido', async () => {
    vi.useFakeTimers();
    try {
      mocks.eval.mockRejectedValue(new Error('NOAUTH Authentication required'));
      await expect(releaseAutomationTriggerClaim('chave-auth', 'token-a')).resolves.toBe('failed');
      await vi.advanceTimersByTimeAsync(60_000);
      expect(mocks.eval).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('buildTriggerIdempotencyKey — campos voláteis (A2)', () => {
  const identity = {
    automationId: 'auto-1',
    organizationId: 'org-1',
    entity: 'Lead',
    entityId: 'lead-1',
    trigger: 'Lead mudou de status',
    data: { status: 'Qualificado', owner: 'Ana', updatedAt: '2026-12-16T10:00:00Z' },
  };

  it('replay com updatedAt diverso gera a MESMA chave (deduplica)', () => {
    const replay = {
      ...identity,
      data: { ...identity.data, updatedAt: '2026-12-16T10:05:00Z', lastInteraction: 'x' },
    };
    expect(buildTriggerIdempotencyKey(replay)).toBe(buildTriggerIdempotencyKey(identity));
  });

  it('fato de negócio diverso gera chave diferente', () => {
    const outro = { ...identity, data: { ...identity.data, status: 'Fechado' } };
    expect(buildTriggerIdempotencyKey(outro)).not.toBe(buildTriggerIdempotencyKey(identity));
  });
});

describe('releaseAutomationTrigger', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.redisConfigured = true;
    mocks.del.mockResolvedValue(1);
  });

  it('apaga o claim para replay legítimo após falha final', async () => {
    await releaseAutomationTrigger('chave-1');
    expect(mocks.del).toHaveBeenCalledWith('automation:trigger:chave-1');
  });

  it('sem Redis configurado, não chama o Redis e não lança', async () => {
    mocks.redisConfigured = false;
    await expect(releaseAutomationTrigger('chave-1')).resolves.toBeUndefined();
    expect(mocks.del).not.toHaveBeenCalled();
  });

  it('erro do Redis não lança (claim expira pelo TTL)', async () => {
    mocks.del.mockRejectedValue(new Error('ECONNREFUSED'));
    await expect(releaseAutomationTrigger('chave-1')).resolves.toBeUndefined();
    expect(mocks.loggerWarn).toHaveBeenCalledTimes(1);
  });
});
