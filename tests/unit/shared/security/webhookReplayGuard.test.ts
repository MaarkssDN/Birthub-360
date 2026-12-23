import { describe, it, expect, vi, beforeEach } from 'vitest';
import { validateWebhookTimestamp, webhookDeliveryFingerprint, claimWebhookDelivery, releaseWebhookDelivery } from '../../../../src/shared/security/webhookReplayGuard.js';
import { cacheConnection } from '../../../../src/lib/queue/redis.js';
import { logger } from '../../../../src/lib/logger.js';

vi.mock('../../../../src/lib/queue/redis.js', () => ({
  cacheConnection: {
    set: vi.fn(),
    del: vi.fn(),
  },
  redisConfigured: true,
}));

vi.mock('../../../../src/lib/logger.js', () => ({
  logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() },
}));

describe('webhookReplayGuard', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe('validateWebhookTimestamp', () => {
    it('returns missing if timestamp is not provided', () => {
      const result = validateWebhookTimestamp(undefined);
      expect(result.valid).toBe(true);
      if (result.valid) {
        expect(result.reason).toBe('missing');
      }
    });

    it('validates a fresh timestamp', () => {
      const now = Date.now();
      const result = validateWebhookTimestamp(now, 300, now);
      expect(result.valid).toBe(true);
    });

    it('rejects stale timestamp', () => {
      const now = Date.now();
      const stale = now - (6 * 60 * 1000); // 6 minutes ago
      const result = validateWebhookTimestamp(stale, 300, now);
      expect(result.valid).toBe(false);
      if (!result.valid) {
        expect(result.reason).toBe('expired');
      }
    });

    it('rejects future timestamp', () => {
      const now = Date.now();
      const future = now + (6 * 60 * 1000); // 6 minutes in future
      const result = validateWebhookTimestamp(future, 300, now);
      expect(result.valid).toBe(false);
      if (!result.valid) {
        expect(result.reason).toBe('future');
      }
    });

    it('accepts string epoch timestamp', () => {
      const now = Date.now();
      const nowStr = String(now);
      const result = validateWebhookTimestamp(nowStr, 300, now);
      expect(result.valid).toBe(true);
    });

    it('accepts string ISO timestamp', () => {
      const now = new Date();
      const nowStr = now.toISOString();
      const result = validateWebhookTimestamp(nowStr, 300, now.getTime());
      expect(result.valid).toBe(true);
    });

    // FIX-AUTH-104: NaN não pode validar (comparação com NaN é sempre falsa),
    // tipo fora de string/number não coage, e tolerância inválida não desliga a janela.
    it('rejects malformed timestamp shapes without coercing (FIX-AUTH-104)', () => {
      const now = Date.now();
      for (const bad of [Number.NaN, Number.POSITIVE_INFINITY, true, [now], { valueOf: () => now }]) {
        const result = validateWebhookTimestamp(bad as any, 300, now);
        expect(result.valid).toBe(false);
        if (!result.valid) expect(result.reason).toBe('malformed');
      }
      expect(validateWebhookTimestamp('   ', 300, now)).toEqual({ valid: true, reason: 'missing' });
      const stale = now - 6 * 60 * 1000;
      expect(validateWebhookTimestamp(stale, Number.NaN, now).valid).toBe(false);
      expect(validateWebhookTimestamp(stale, Number.POSITIVE_INFINITY, now).valid).toBe(false);
    });
  });

  describe('webhookDeliveryFingerprint', () => {
    it('generates consistent fingerprint for same parts', () => {
      const a = webhookDeliveryFingerprint('foo', 'bar');
      const b = webhookDeliveryFingerprint('foo', 'bar');
      expect(a).toBe(b);
    });

    it('generates different fingerprint for different parts', () => {
      const a = webhookDeliveryFingerprint('foo', 'bar');
      const b = webhookDeliveryFingerprint('foo', 'baz');
      expect(a).not.toBe(b);
    });

    // FIX-AUTH-104: pares que concatenados com ':' colidiriam não compartilham
    // fingerprint, e sem parte válida não há fingerprint constante compartilhado.
    it('does not collide on separator ambiguity and is empty without valid parts (FIX-AUTH-104)', () => {
      expect(webhookDeliveryFingerprint('a:b', 'c')).not.toBe(webhookDeliveryFingerprint('a', 'b:c'));
      expect(webhookDeliveryFingerprint()).toBe('');
      expect(webhookDeliveryFingerprint(null, undefined, '')).toBe('');
      expect(webhookDeliveryFingerprint(123 as any)).toBe('');
    });
  });

  describe('claimWebhookDelivery', () => {
    it('returns "fresh" when redis SET NX succeeds', async () => {
      vi.mocked(cacheConnection.set).mockResolvedValueOnce('OK');
      const result = await claimWebhookDelivery('test-namespace', 'test-fingerprint');
      expect(result).toBe('fresh');
      expect(cacheConnection.set).toHaveBeenCalledWith(
        'webhook:replay:test-namespace:test-fingerprint',
        '1',
        'EX',
        1800,
        'NX'
      );
    });

    it('returns "replay" when redis SET NX fails (returns null)', async () => {
      vi.mocked(cacheConnection.set).mockResolvedValueOnce(null as any);
      const result = await claimWebhookDelivery('test-namespace', 'test-fingerprint');
      expect(result).toBe('replay');
    });

    it('returns "unavailable" on redis error', async () => {
      vi.mocked(cacheConnection.set).mockRejectedValueOnce(new Error('Redis connection failed'));
      const result = await claimWebhookDelivery('test-namespace', 'test-fingerprint');
      expect(result).toBe('unavailable');
    });

    // FIX-AUTH-104: namespace/fingerprint inválidos não reivindicam chave
    // compartilhada/ambígua no Redis; TTL inválido cai no padrão em vez de
    // derrubar a proteção (EX inválido viraria fail-open).
    it('does not claim with invalid namespace/fingerprint and defaults invalid TTL (FIX-AUTH-104)', async () => {
      for (const [ns, fp] of [['', 'fp'], ['ns', ''], ['a:b', 'c'], ['ns', 'a:b'], [null, 'fp'], ['ns', 123]] as any[]) {
        expect(await claimWebhookDelivery(ns, fp)).toBe('unavailable');
      }
      expect(cacheConnection.set).not.toHaveBeenCalled();

      vi.mocked(cacheConnection.set).mockResolvedValueOnce('OK');
      expect(await claimWebhookDelivery('ns', 'fp', Number.NaN)).toBe('fresh');
      expect(cacheConnection.set).toHaveBeenCalledWith('webhook:replay:ns:fp', '1', 'EX', 1800, 'NX');
    });
  });

  describe('releaseWebhookDelivery', () => {
    const store = new Set<string>();
    beforeEach(() => {
      store.clear();
      vi.mocked(cacheConnection.set).mockImplementation(async (key: string) => {
        if (store.has(key)) return null as any;
        store.add(key);
        return 'OK' as any;
      });
      vi.mocked(cacheConnection.del).mockImplementation(async (key: string) => {
        return store.delete(key) ? 1 : 0;
      });
    });

    it('release válido apaga a chave exata', async () => {
      await releaseWebhookDelivery('email', 'fp1');
      expect(cacheConnection.del).toHaveBeenCalledTimes(1);
      expect(cacheConnection.del).toHaveBeenCalledWith('webhook:replay:email:fp1');
    });

    it('claim→release→claim volta fresh', async () => {
      expect(await claimWebhookDelivery('email', 'fp1')).toBe('fresh');
      await releaseWebhookDelivery('email', 'fp1');
      expect(await claimWebhookDelivery('email', 'fp1')).toBe('fresh');
    });

    it('release de outro canal não apaga claim email', async () => {
      expect(await claimWebhookDelivery('email', 'fp1')).toBe('fresh');
      await releaseWebhookDelivery('bitrix', 'fp1');
      expect(cacheConnection.del).toHaveBeenCalledWith('webhook:replay:bitrix:fp1');
      expect(await claimWebhookDelivery('email', 'fp1')).toBe('replay');
    });

    it.each(['email:org1', '', 'com espaço'])(
      'namespace inválido %j não apaga e loga',
      async (ns) => {
        await releaseWebhookDelivery(ns, 'fp1');
        expect(cacheConnection.del).not.toHaveBeenCalled();
        expect(logger.error).toHaveBeenCalled();
      },
    );

    it.each(['', '   '])('fingerprint inválido %j não apaga', async (fp) => {
      await releaseWebhookDelivery('email', fp);
      expect(cacheConnection.del).not.toHaveBeenCalled();
      expect(logger.error).toHaveBeenCalled();
    });

    it('del rejeitando resolve sem lançar e loga warn', async () => {
      vi.mocked(cacheConnection.del).mockRejectedValueOnce(new Error('redis fora'));
      await expect(releaseWebhookDelivery('email', 'fp1')).resolves.toBeUndefined();
      expect(logger.warn).toHaveBeenCalled();
    });

    it('release sem claim prévio é idempotente', async () => {
      await expect(releaseWebhookDelivery('email', 'fp-nunca')).resolves.toBeUndefined();
      expect(cacheConnection.del).toHaveBeenCalledWith('webhook:replay:email:fp-nunca');
    });

    it('sem Redis configurado não chama del nem lança', async () => {
      vi.resetModules();
      const del = vi.fn();
      vi.doMock('../../../../src/lib/queue/redis.js', () => ({
        cacheConnection: { set: vi.fn(), del },
        redisConfigured: false,
      }));
      const guard = await import('../../../../src/shared/security/webhookReplayGuard.js');
      await expect(guard.releaseWebhookDelivery('email', 'fp1')).resolves.toBeUndefined();
      expect(del).not.toHaveBeenCalled();
      vi.doUnmock('../../../../src/lib/queue/redis.js');
      vi.resetModules();
    });
  });
});

describe('webhookReplayGuard — bordas', () => {
  it('fingerprint não colide entre fronteiras de partes', () => {
    expect(webhookDeliveryFingerprint('a:b', 'c')).not.toBe(
      webhookDeliveryFingerprint('a', 'b:c'),
    );
    expect(webhookDeliveryFingerprint('a', undefined, 'c')).not.toBe(
      webhookDeliveryFingerprint('a', 'c'),
    );
  });

  it('maxSkew inválido não aceita timestamp antigo', () => {
    const old = Math.floor(Date.now() / 1000) - 86_400;
    expect(validateWebhookTimestamp(old, Number.NaN).valid).toBe(false);
  });
});
