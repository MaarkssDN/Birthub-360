import { hashPassword as hashBetterAuthScryptPassword } from 'better-auth/crypto';
import { describe, expect, it, vi } from 'vitest';
import { hashPasswordArgon2id, isArgon2idHash, verifyPasswordHash } from '../password-hash.js';
import { type RehashDeps, rehashLegacyPasswordOnLogin } from '../rehash-on-login.js';

// DEM-20261211-012 (a) — rehash-on-login scrypt → Argon2id (Agente 96, Nera).

function makeDeps(account: { id: string; password: string | null } | null, changed = 1) {
  const replacePasswordHash = vi.fn<RehashDeps['replacePasswordHash']>().mockResolvedValue(changed);
  const deps: RehashDeps = {
    findCredentialAccount: vi.fn().mockResolvedValue(account),
    replacePasswordHash,
    onError: vi.fn(),
  };
  return { deps, replacePasswordHash };
}

// Hash Argon2id canônico nos parâmetros vigentes (salt 16 B, chave 32 B):
// desde a FIX-AUTH-72 o rehash só grava hash novo que não precise de rehash.
const STRONG_FAKE_HASH = `$argon2id$v=19$m=19456,t=2,p=1$${Buffer.alloc(16, 7)
  .toString('base64')
  .replace(/=+$/, '')}$${Buffer.alloc(32, 9).toString('base64').replace(/=+$/, '')}`;

describe('rehashLegacyPasswordOnLogin', () => {
  it('migra hash scrypt legado para Argon2id que verifica a mesma senha', {
    timeout: 60_000,
  }, async () => {
    const legacy = await hashBetterAuthScryptPassword('Senha-Legada-123!');
    expect(isArgon2idHash(legacy)).toBe(false);
    const { deps, replacePasswordHash } = makeDeps({ id: 'acc-1', password: legacy });

    const outcome = await rehashLegacyPasswordOnLogin(
      { userId: 'user-1', password: 'Senha-Legada-123!' },
      deps,
    );

    expect(outcome).toBe('rehashed');
    expect(deps.findCredentialAccount).toHaveBeenCalledWith('user-1');
    expect(replacePasswordHash).toHaveBeenCalledTimes(1);
    const { accountId, expectedHash, newHash } = replacePasswordHash.mock.calls[0][0];
    expect(accountId).toBe('acc-1');
    // compare-and-swap: só troca se o hash persistido ainda for o legado lido
    expect(expectedHash).toBe(legacy);
    expect(isArgon2idHash(newHash)).toBe(true);
    await expect(
      verifyPasswordHash({ hash: newHash, password: 'Senha-Legada-123!' }),
    ).resolves.toBe(true);
  });

  it('não toca hash que já é Argon2id', { timeout: 60_000 }, async () => {
    const current = await hashPasswordArgon2id('Senha-Atual-123!');
    const { deps, replacePasswordHash } = makeDeps({ id: 'acc-1', password: current });

    await expect(
      rehashLegacyPasswordOnLogin({ userId: 'user-1', password: 'Senha-Atual-123!' }, deps),
    ).resolves.toBe('already-argon2id');
    expect(replacePasswordHash).not.toHaveBeenCalled();
  });

  it('sem conta de credencial (só OAuth) não faz nada', async () => {
    const { deps, replacePasswordHash } = makeDeps(null);
    await expect(
      rehashLegacyPasswordOnLogin({ userId: 'user-1', password: 'x' }, deps),
    ).resolves.toBe('no-credential-account');
    expect(replacePasswordHash).not.toHaveBeenCalled();
  });

  it('entrada inválida (sem userId ou senha não-string) não consulta o banco', async () => {
    const { deps } = makeDeps({ id: 'acc-1', password: 'salt:key' });
    await expect(rehashLegacyPasswordOnLogin({ userId: null, password: 'x' }, deps)).resolves.toBe(
      'invalid-input',
    );
    await expect(
      rehashLegacyPasswordOnLogin({ userId: 'user-1', password: undefined }, deps),
    ).resolves.toBe('invalid-input');
    expect(deps.findCredentialAccount).not.toHaveBeenCalled();
  });

  it('troca concorrente (0 linhas atualizadas) é reportada sem lançar', async () => {
    const { deps } = makeDeps({ id: 'acc-1', password: 'aa:bb' }, 0);
    deps.hash = vi.fn().mockResolvedValue(STRONG_FAKE_HASH);
    await expect(
      rehashLegacyPasswordOnLogin({ userId: 'user-1', password: 'x' }, deps),
    ).resolves.toBe('concurrent-change');
  });

  it('falha no banco NÃO derruba o login: devolve "error" e avisa via onError', async () => {
    const { deps } = makeDeps({ id: 'acc-1', password: 'aa:bb' });
    deps.hash = vi.fn().mockResolvedValue(STRONG_FAKE_HASH);
    const boom = new Error('db down');
    deps.replacePasswordHash = vi.fn().mockRejectedValue(boom);

    await expect(
      rehashLegacyPasswordOnLogin({ userId: 'user-1', password: 'x' }, deps),
    ).resolves.toBe('error');
    expect(deps.onError).toHaveBeenCalledWith(boom);
  });

  it('FIX-AUTH-63: Argon2id com parâmetros fracos migra; mais forte não é rebaixado', async () => {
    const salt16 = Buffer.alloc(16, 7).toString('base64').replace(/=+$/, '');
    const key32 = Buffer.alloc(32, 9).toString('base64').replace(/=+$/, '');
    const weak = `$argon2id$v=19$m=8,t=1,p=1$${salt16}$${key32}`;
    const weakDeps = makeDeps({ id: 'acc-1', password: weak });
    weakDeps.deps.hash = vi.fn().mockResolvedValue(STRONG_FAKE_HASH);
    await expect(
      rehashLegacyPasswordOnLogin({ userId: 'user-1', password: 'x' }, weakDeps.deps),
    ).resolves.toBe('rehashed');
    expect(weakDeps.replacePasswordHash).toHaveBeenCalledWith(
      expect.objectContaining({ expectedHash: weak }),
    );

    const strong = `$argon2id$v=19$m=38912,t=3,p=2$${salt16}$${key32}`;
    const strongDeps = makeDeps({ id: 'acc-1', password: strong });
    await expect(
      rehashLegacyPasswordOnLogin({ userId: 'user-1', password: 'x' }, strongDeps.deps),
    ).resolves.toBe('already-argon2id');
    expect(strongDeps.replacePasswordHash).not.toHaveBeenCalled();
  });

  it('FIX-AUTH-72: hash novo inválido/fraco não é gravado e onError que lança não derruba o login', async () => {
    const salt16 = Buffer.alloc(16, 7).toString('base64').replace(/=+$/, '');
    const key32 = Buffer.alloc(32, 9).toString('base64').replace(/=+$/, '');
    const invalidHashes: unknown[] = [
      '',
      '   ',
      'aa:bb',
      `$argon2id$v=19$m=8,t=1,p=1$${salt16}$${key32}`,
      null,
      123,
    ];
    for (const invalid of invalidHashes) {
      const { deps, replacePasswordHash } = makeDeps({ id: 'acc-1', password: 'aa:bb' });
      deps.hash = vi.fn().mockResolvedValue(invalid);
      await expect(
        rehashLegacyPasswordOnLogin({ userId: 'user-1', password: 'x' }, deps),
      ).resolves.toBe('error');
      expect(replacePasswordHash).not.toHaveBeenCalled();
      expect(deps.onError).toHaveBeenCalledTimes(1);
    }

    const { deps } = makeDeps({ id: 'acc-1', password: 'aa:bb' });
    deps.replacePasswordHash = vi.fn().mockRejectedValue(new Error('db down'));
    deps.onError = vi.fn(() => {
      throw new Error('logger down');
    });
    await expect(
      rehashLegacyPasswordOnLogin({ userId: 'user-1', password: 'x' }, deps),
    ).resolves.toBe('error');
  });

  it('FIX-AUTH-82: entrada/deps/conta malformados não lançam nem gravam', async () => {
    const { deps, replacePasswordHash } = makeDeps({ id: 'acc-1', password: 'aa:bb' });
    const malformedInputs: unknown[] = [
      null,
      undefined,
      'user-1',
      { userId: ['user-1'], password: 'x' },
      { userId: { toString: () => 'user-1' }, password: 'x' },
      { userId: '   ', password: 'x' },
      { userId: 42, password: 'x' },
    ];
    for (const input of malformedInputs) {
      await expect(rehashLegacyPasswordOnLogin(input as never, deps)).resolves.toBe(
        'invalid-input',
      );
    }
    expect(deps.findCredentialAccount).not.toHaveBeenCalled();

    // deps ausentes/sem funções: 'error' sem lançar (contrato nunca-lança).
    for (const badDeps of [null, undefined, {}, { findCredentialAccount: 'x' }]) {
      await expect(
        rehashLegacyPasswordOnLogin({ userId: 'user-1', password: 'x' }, badDeps as never),
      ).resolves.toBe('error');
    }

    // Conta fora da forma (id em branco/não-string, password não-string):
    // não grava por cima de registro malformado.
    for (const account of [
      { id: '   ', password: 'aa:bb' },
      { id: 42, password: 'aa:bb' },
      { id: 'acc-1', password: 42 },
      { id: 'acc-1', password: { toString: () => 'aa:bb' } },
    ]) {
      const bad = makeDeps(account as never);
      bad.deps.hash = vi.fn().mockResolvedValue(STRONG_FAKE_HASH);
      await expect(
        rehashLegacyPasswordOnLogin({ userId: 'user-1', password: 'x' }, bad.deps),
      ).resolves.toBe('error');
      expect(bad.replacePasswordHash).not.toHaveBeenCalled();
      expect(bad.deps.onError).toHaveBeenCalledTimes(1);
    }

    // Contagem de linhas malformada não vira 'rehashed' por coerção.
    for (const changed of ['1', Number.NaN, -1, 0.5, null]) {
      const bad = makeDeps({ id: 'acc-1', password: 'aa:bb' }, changed as never);
      bad.deps.hash = vi.fn().mockResolvedValue(STRONG_FAKE_HASH);
      await expect(
        rehashLegacyPasswordOnLogin({ userId: 'user-1', password: 'x' }, bad.deps),
      ).resolves.toBe('error');
    }
    expect(replacePasswordHash).not.toHaveBeenCalled();
  });
});
