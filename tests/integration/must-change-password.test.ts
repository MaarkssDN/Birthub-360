import { afterAll, describe, expect, it } from 'vitest';
import { auth } from '../../src/lib/auth';
import { prisma } from '../../src/lib/prisma';
import { uniqueEmail, withRlsBypass } from '../helpers/rbac-e2e-helpers';

/**
 * DEM-20261211-005 — prova, contra o Better Auth real e Postgres real, que:
 *  1. o usuário NÃO consegue limpar a própria flag `mustChangePassword` via updateUser (input:false);
 *  2. change-password com senha atual ERRADA não libera a flag;
 *  3. change-password bem-sucedido libera a flag (hook `after` em src/lib/auth.ts).
 * O bloqueio da API em si (authenticateToken) é coberto por
 * src/shared/middlewares/__tests__/authenticateToken.mustChangePassword.unit.test.ts.
 */

const TEMP_PASSWORD = 'TempPasswordForTest123!';
const NEW_PASSWORD = 'BrandNewPasswordForTest456!';

async function createFlaggedUser() {
  const email = uniqueEmail('must-change');
  const signUp = (await withRlsBypass(() =>
    auth.api.signUpEmail({ body: { email, password: TEMP_PASSWORD, name: `Must Change ${email}` } }),
  )) as unknown as { user: { id: string; organizationId: string } };
  await withRlsBypass(() =>
    prisma.user.update({
      where: { id: signUp.user.id },
      data: { mustChangePassword: true, emailVerified: true },
    }),
  );
  const signIn = await withRlsBypass(() =>
    auth.api.signInEmail({ body: { email, password: TEMP_PASSWORD }, returnHeaders: true }),
  );
  const cookie = signIn.headers
    .getSetCookie()
    .map((c) => c.split(';')[0])
    .join('; ');
  return { email, userId: signUp.user.id, orgId: signUp.user.organizationId, cookie };
}

describe('mustChangePassword — liberação só pela troca de senha (servidor)', () => {
  const userIds: string[] = [];
  const orgIds: string[] = [];

  afterAll(async () => {
    await withRlsBypass(async () => {
      await prisma.user.deleteMany({ where: { id: { in: userIds } } });
      await prisma.organization.deleteMany({ where: { id: { in: orgIds } } });
    });
  });

  async function flagOf(userId: string) {
    const row = await withRlsBypass(() =>
      prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { mustChangePassword: true } }),
    );
    return row.mustChangePassword;
  }

  it('updateUser({ mustChangePassword: false }) NÃO limpa a flag', async () => {
    const u = await createFlaggedUser();
    userIds.push(u.userId);
    orgIds.push(u.orgId);

    await withRlsBypass(() =>
      auth.api
        .updateUser({
          body: { mustChangePassword: false } as never,
          headers: new Headers({ cookie: u.cookie }),
        })
        .catch(() => undefined),
    );

    expect(await flagOf(u.userId)).toBe(true);
  });

  it('change-password com senha atual errada NÃO libera a flag', async () => {
    const u = await createFlaggedUser();
    userIds.push(u.userId);
    orgIds.push(u.orgId);

    await expect(
      withRlsBypass(() =>
        auth.api.changePassword({
          body: { currentPassword: 'senha-atual-errada', newPassword: NEW_PASSWORD },
          headers: new Headers({ cookie: u.cookie }),
        }),
      ),
    ).rejects.toBeTruthy();

    expect(await flagOf(u.userId)).toBe(true);
  });

  it('change-password bem-sucedido libera a flag', async () => {
    const u = await createFlaggedUser();
    userIds.push(u.userId);
    orgIds.push(u.orgId);

    await withRlsBypass(() =>
      auth.api.changePassword({
        body: {
          currentPassword: TEMP_PASSWORD,
          newPassword: NEW_PASSWORD,
          revokeOtherSessions: true,
        },
        headers: new Headers({ cookie: u.cookie }),
      }),
    );

    expect(await flagOf(u.userId)).toBe(false);
  });
});
