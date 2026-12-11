import { hashPassword as hashBetterAuthScryptPassword } from 'better-auth/crypto';
import { describe, expect, it } from 'vitest';
import { auth } from '../../src/lib/auth';
import { isArgon2idHash, verifyPasswordHash } from '../../src/lib/auth/password-hash';
import { prisma } from '../../src/lib/prisma';
import { uniqueEmail, withRlsBypass } from '../helpers/rbac-e2e-helpers';

/**
 * DEM-20261211-012 (a) — prova, contra o Better Auth real e Postgres real, que o hook `after` de
 * /sign-in/email (src/lib/auth.ts) migra o hash scrypt legado para Argon2id no login bem-sucedido
 * e NÃO mexe no hash quando a senha está errada. A lógica isolada está coberta por
 * src/lib/auth/__tests__/rehash-on-login.unit.test.ts.
 */

const PASSWORD = 'LegacyScryptPassword123!';

async function createUserWithLegacyHash() {
  const email = uniqueEmail('rehash');
  const userId = await withRlsBypass(async () => {
    const res = (await auth.api.signUpEmail({
      body: { email, password: PASSWORD, name: `Rehash ${Date.now()}` },
    })) as { user: { id: string } };
    await prisma.user.update({ where: { id: res.user.id }, data: { emailVerified: true } });
    const legacy = await hashBetterAuthScryptPassword(PASSWORD);
    await prisma.account.updateMany({
      where: { userId: res.user.id, providerId: 'credential' },
      data: { password: legacy },
    });
    return res.user.id;
  });
  return { email, userId };
}

async function credentialHash(userId: string): Promise<string> {
  const account = await withRlsBypass(() =>
    prisma.account.findFirst({
      where: { userId, providerId: 'credential' },
      select: { password: true },
    }),
  );
  return account?.password ?? '';
}

describe('rehash-on-login scrypt → Argon2id (DEM-20261211-012)', () => {
  it('senha errada não migra o hash legado', { timeout: 60_000 }, async () => {
    const { email, userId } = await createUserWithLegacyHash();
    const before = await credentialHash(userId);
    expect(isArgon2idHash(before)).toBe(false);

    await expect(
      withRlsBypass(() => auth.api.signInEmail({ body: { email, password: 'senha-errada-000' } })),
    ).rejects.toBeTruthy();

    expect(await credentialHash(userId)).toBe(before);
  });

  it('login correto troca o hash por Argon2id e a senha continua valendo', {
    timeout: 60_000,
  }, async () => {
    const { email, userId } = await createUserWithLegacyHash();

    await withRlsBypass(() => auth.api.signInEmail({ body: { email, password: PASSWORD } }));

    const after = await credentialHash(userId);
    expect(isArgon2idHash(after)).toBe(true);
    await expect(verifyPasswordHash({ hash: after, password: PASSWORD })).resolves.toBe(true);

    // Segundo login com o hash já migrado continua funcionando.
    await expect(
      withRlsBypass(() => auth.api.signInEmail({ body: { email, password: PASSWORD } })),
    ).resolves.toBeTruthy();
  });
});
