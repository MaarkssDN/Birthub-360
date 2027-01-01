import { describe, expect, it, vi } from 'vitest';
import { requestContext, runPreTenantIdentity } from '../async-context.js';

describe('runPreTenantIdentity (ST101)', () => {
  it('expõe somente bypassRls, sem tenant/user/role', () => {
    const store = runPreTenantIdentity(() => requestContext.getStore());
    expect(store).toEqual({ bypassRls: true });
  });

  it('mantém o bypass durante callback assíncrono e devolve o valor', async () => {
    const value = await runPreTenantIdentity(async () => {
      await Promise.resolve();
      expect(requestContext.getStore()).toEqual({ bypassRls: true });
      return 42;
    });
    expect(value).toBe(42);
  });

  it('propaga erro do callback sem vazar contexto para fora', async () => {
    await expect(
      runPreTenantIdentity(async () => {
        throw new Error('infra indisponível');
      }),
    ).rejects.toThrow('infra indisponível');
    expect(requestContext.getStore()).toBeUndefined();
  });

  it('hook before: findUnique rejeitando vira erro genérico fail-closed, sem 500', async () => {
    const findUnique = vi.fn().mockRejectedValue(new Error('RLS/DB indisponível'));
    const before = async () => {
      try {
        return await runPreTenantIdentity(() => findUnique());
      } catch {
        throw new Error('Invalid email or password');
      }
    };
    await expect(before()).rejects.toThrow('Invalid email or password');
    expect(findUnique).toHaveBeenCalledTimes(1);
  });

  it('hook after: findUnique rejeitando é absorvido sem virar 500', async () => {
    const findUnique = vi.fn().mockRejectedValue(new Error('RLS/DB indisponível'));
    const warn = vi.fn();
    const after = async () => {
      try {
        return await runPreTenantIdentity(() => findUnique());
      } catch (error) {
        warn({ err: error }, 'sign-in: leitura pós-tentativa indisponível');
        return undefined;
      }
    };
    await expect(after()).resolves.toBeUndefined();
    expect(warn).toHaveBeenCalledTimes(1);
  });
});
