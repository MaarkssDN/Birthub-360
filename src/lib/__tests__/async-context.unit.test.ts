import { describe, expect, it } from 'vitest';
import {
  TenantContextMissingError,
  getTenantId,
  requireTenantId,
  requestContext,
  runWithContext,
  withTenantContext,
} from '../async-context.js';

/**
 * FIX-RLS-7-20261215 (Nilo 13) — ancoragem de tenant no AsyncLocalStorage.
 *
 * A extensão Prisma lê `requestContext.getStore()` quando a query lazy realmente
 * executa, não quando é construída. Se a store vazar/trocar entre construção e
 * execução, a query roda com o tenant errado (ou com bypass herdado). Estes testes
 * travam o contrato de `TenantAwareAsyncLocalStorage.run` e dos helpers.
 */
describe('requestContext — ancoragem de tenant', () => {
  it('thenable lazy executado depois do run() ainda enxerga o tenant do run', async () => {
    const lazy = requestContext.run({ tenantId: 'org-a' }, () => ({
      then(resolve: (value: string | undefined) => void) {
        setTimeout(() => resolve(getTenantId()), 5);
      },
    }));
    // Contexto ambiente muda antes de o thenable executar de verdade.
    const seen = await requestContext.run({ tenantId: 'org-b' }, async () => await lazy);
    expect(seen).toBe('org-a');
  });

  it('contextos concorrentes não se misturam', async () => {
    const read = (tenantId: string, delay: number) =>
      requestContext.run({ tenantId }, async () => {
        await new Promise((resolve) => setTimeout(resolve, delay));
        return getTenantId();
      });
    await expect(Promise.all([read('org-a', 10), read('org-b', 1)])).resolves.toEqual([
      'org-a',
      'org-b',
    ]);
  });

  it('callback síncrono não ganha overhead nem perde a store', () => {
    expect(requestContext.run({ tenantId: 'org-a' }, () => getTenantId())).toBe('org-a');
    expect(getTenantId()).toBeUndefined();
  });
});

describe('withTenantContext / runWithContext', () => {
  it('rejeita tenant vazio ou só espaços', () => {
    expect(() => withTenantContext('', () => 1)).toThrow(TenantContextMissingError);
    expect(() => withTenantContext('   ', () => 1)).toThrow(TenantContextMissingError);
  });

  it('normaliza espaços e NÃO herda bypassRls do contexto pai', async () => {
    const seen = await requestContext.run({ tenantId: 'org-pai', bypassRls: true }, () =>
      withTenantContext('  org-filho  ', () => requestContext.getStore()),
    );
    expect(seen?.tenantId).toBe('org-filho');
    expect(seen?.bypassRls).toBeUndefined();
  });

  it('runWithContext aceita organizationId e também não propaga bypass', async () => {
    const seen = await requestContext.run({ bypassRls: true }, () =>
      runWithContext({ organizationId: 'org-x', userId: 'u1' }, () => requestContext.getStore()),
    );
    expect(seen).toEqual({ tenantId: 'org-x', userId: 'u1', role: undefined });
  });
});

describe('requireTenantId — fail-closed (Nilo 13, 16/12)', () => {
  it('sem contexto lança TenantContextMissingError', () => {
    expect(() => requireTenantId()).toThrow(TenantContextMissingError);
  });

  it('com tenant no contexto retorna o tenant (trim)', () => {
    const tenantId = requestContext.run({ tenantId: ' org-a ' }, () => requireTenantId());
    expect(tenantId).toBe('org-a');
  });

  it('tenant só com espaços lança', () => {
    expect(() => requestContext.run({ tenantId: '   ' }, () => requireTenantId())).toThrow(
      TenantContextMissingError,
    );
  });
});
