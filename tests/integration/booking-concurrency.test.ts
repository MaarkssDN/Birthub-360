import { describe, expect, it } from 'vitest';
import { bookingLockKey } from '../../src/features/calendar/booking-lock';
import { runInTransaction } from '../../src/lib/prisma';

/**
 * Prova de concorrência do lock do booking (ressalva G4 Silas / R4 Nico):
 * duas transações simultâneas com a mesma chave host+dia serializam — a
 * segunda só entra depois que a primeira commita, que é o que faz o segundo
 * POST enxergar a Activity do primeiro e responder 409 sem duplicar.
 * Chaves de outro host/dia não bloqueiam. Roda na suíte de integração
 * (Postgres real); sem banco local, fica declarado como não executado.
 */
describe('booking advisory lock — concorrência (integração)', () => {
  it('mesma chave serializa; chave diferente não bloqueia', async () => {
    const key = bookingLockKey('org-sintetica', 'host-1', '2026-12-14');
    const otherKey = bookingLockKey('org-sintetica', 'host-2', '2026-12-14');
    const order: string[] = [];

    const first = runInTransaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${key}))`;
      order.push('first-enter');
      await tx.$executeRaw`SELECT pg_sleep(0.3)`;
      order.push('first-exit');
    });
    // Garante que a primeira pegou o lock antes de disparar as outras.
    await new Promise((resolve) => setTimeout(resolve, 100));

    const second = runInTransaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${key}))`;
      order.push('second-enter');
    });
    const other = runInTransaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${otherKey}))`;
      order.push('other-enter');
    });

    await Promise.all([first, second, other]);

    expect(order.indexOf('first-exit')).toBeLessThan(order.indexOf('second-enter'));
    expect(order.indexOf('other-enter')).toBeLessThan(order.indexOf('first-exit'));
  });
});
