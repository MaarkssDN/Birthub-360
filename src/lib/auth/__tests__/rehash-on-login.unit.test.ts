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
    deps.hash = vi.fn().mockResolvedValue('$argon2id$fake');
    await expect(
      rehashLegacyPasswordOnLogin({ userId: 'user-1', password: 'x' }, deps),
    ).resolves.toBe('concurrent-change');
  });

  it('falha no banco NÃO derruba o login: devolve "error" e avisa via onError', async () => {
    const { deps } = makeDeps({ id: 'acc-1', password: 'aa:bb' });
    deps.hash = vi.fn().mockResolvedValue('$argon2id$fake');
    const boom = new Error('db down');
    deps.replacePasswordHash = vi.fn().mockRejectedValue(boom);

    await expect(
      rehashLegacyPasswordOnLogin({ userId: 'user-1', password: 'x' }, deps),
    ).resolves.toBe('error');
    expect(deps.onError).toHaveBeenCalledWith(boom);
  });
});
