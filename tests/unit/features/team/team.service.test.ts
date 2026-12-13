import { describe, it, expect, vi, beforeEach } from 'vitest';

/**
 * `team.service.ts` não tinha nenhum teste unitário antes do Piloto 024, apesar de concentrar a
 * lógica de negócio mais sensível do módulo (senha temporária, invalidação de sessão, bloqueio de
 * auto-exclusão). Cobre aqui especificamente os dois achados reais deste piloto: a trava contra
 * excluir o último ADMIN da organização (nova) e o desbloqueio de conta (`unlockTeamMember`, novo).
 */

const userFindFirst = vi.fn();
const userFindUnique = vi.fn();
const userCount = vi.fn();
const userCreate = vi.fn();
const userDelete = vi.fn();
const userUpdate = vi.fn();
const accountFindFirst = vi.fn();
const accountUpdate = vi.fn();
const sessionDeleteMany = vi.fn();

vi.mock('../../../../src/lib/prisma.js', () => ({
  isInActiveTransaction: () => false,
  prisma: {
    user: {
      findFirst: (...a: unknown[]) => userFindFirst(...a),
      findUnique: (...a: unknown[]) => userFindUnique(...a),
      count: (...a: unknown[]) => userCount(...a),
      create: (...a: unknown[]) => userCreate(...a),
      delete: (...a: unknown[]) => userDelete(...a),
      update: (...a: unknown[]) => userUpdate(...a),
    },
    account: {
      findFirst: (...a: unknown[]) => accountFindFirst(...a),
      update: (...a: unknown[]) => accountUpdate(...a),
    },
    session: {
      deleteMany: (...a: unknown[]) => sessionDeleteMany(...a),
    },
    auditLog: {
      create: vi.fn().mockResolvedValue({}),
    },
  },
}));

import {
  createTeamMember,
  resetTeamMemberPassword,
  deleteTeamMember,
  unlockTeamMember,
  TeamServiceError,
} from '../../../../src/features/team/services/team.service';

const ORG = 'org-1';

beforeEach(() => {
  vi.clearAllMocks();
});

describe('createTeamMember — R-Q6-3 (401 no sign-in com tempPassword)', () => {
  it('cria a conta de credencial com accountId = id do usuário (não o e-mail)', async () => {
    // Regressão R-Q6-3: o sign-in do better-auth 1.7.14 só encontra a conta de credencial
    // quando `accountId === user.id`. Com `accountId: email` (valor antigo) a conta existia
    // e o hash estava correto, mas o sign-in devolvia 401 antes de verificar a senha.
    userFindUnique.mockResolvedValue(null);
    userCreate.mockResolvedValue({ id: 'new-1', email: 'novo@birthhub360.com.br' });

    const { tempPassword } = await createTeamMember({
      organizationId: ORG,
      name: 'Novo',
      email: 'novo@birthhub360.com.br',
      role: 'VISUALIZADOR',
    });

    expect(tempPassword).toHaveLength(15);
    expect(userCreate).toHaveBeenCalledTimes(1);
    const data = userCreate.mock.calls[0][0].data as {
      id: string;
      accounts: { create: { accountId: string; providerId: string } };
    };
    expect(data.accounts.create.providerId).toBe('credential');
    expect(data.accounts.create.accountId).toBe(data.id);
    expect(data.accounts.create.accountId).not.toBe('novo@birthhub360.com.br');
  });
});

describe('resetTeamMemberPassword — R-Q6-3', () => {
  it('repara accountId legado (e-mail) para o id do usuário ao resetar', async () => {
    userFindFirst.mockResolvedValue({ id: 'user-1' });
    accountFindFirst.mockResolvedValue({ id: 'acc-1', accountId: 'user-1@birthhub360.com.br' });
    accountUpdate.mockResolvedValue({});
    sessionDeleteMany.mockResolvedValue({});
    userUpdate.mockResolvedValue({ id: 'user-1' });

    await resetTeamMemberPassword(ORG, 'user-1');

    expect(accountUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'acc-1' },
        data: expect.objectContaining({ accountId: 'user-1' }),
      }),
    );
  });

  it('não reescreve accountId quando já está correto', async () => {
    userFindFirst.mockResolvedValue({ id: 'user-1' });
    accountFindFirst.mockResolvedValue({ id: 'acc-1', accountId: 'user-1' });
    accountUpdate.mockResolvedValue({});
    sessionDeleteMany.mockResolvedValue({});
    userUpdate.mockResolvedValue({ id: 'user-1' });

    await resetTeamMemberPassword(ORG, 'user-1');

    const data = accountUpdate.mock.calls[0][0].data as Record<string, unknown>;
    expect(data).toHaveProperty('password');
    expect(data).not.toHaveProperty('accountId');
  });
});

describe('deleteTeamMember', () => {
  it('bloqueia excluir o único ADMIN da organização (achado real do Piloto 024)', async () => {
    userFindFirst.mockResolvedValue({ id: 'admin-1', role: 'ADMIN' });
    userCount.mockResolvedValue(1);

    await expect(deleteTeamMember(ORG, 'admin-1', 'requester-1')).rejects.toThrow(/único ADMIN/);
    expect(userDelete).not.toHaveBeenCalled();
  });

  it('permite excluir um ADMIN quando existe outro ADMIN na organização', async () => {
    userFindFirst.mockResolvedValue({ id: 'admin-1', role: 'ADMIN' });
    userCount.mockResolvedValue(2);
    userDelete.mockResolvedValue({});

    await deleteTeamMember(ORG, 'admin-1', 'requester-1');
    expect(userDelete).toHaveBeenCalledWith({ where: { id: 'admin-1' } });
  });

  it('não conta ADMINs ao excluir um não-ADMIN (evita query desnecessária)', async () => {
    userFindFirst.mockResolvedValue({ id: 'sdr-1', role: 'SDR' });
    userDelete.mockResolvedValue({});

    await deleteTeamMember(ORG, 'sdr-1', 'requester-1');
    expect(userCount).not.toHaveBeenCalled();
    expect(userDelete).toHaveBeenCalledWith({ where: { id: 'sdr-1' } });
  });

  it('continua bloqueando auto-exclusão antes mesmo de checar o papel', async () => {
    await expect(deleteTeamMember(ORG, 'self-1', 'self-1')).rejects.toThrow(/própria conta/);
    expect(userFindFirst).not.toHaveBeenCalled();
  });

  it('devolve 404 quando o usuário não pertence à organização', async () => {
    userFindFirst.mockResolvedValue(null);
    const err = await deleteTeamMember(ORG, 'outro-1', 'requester-1').catch((e) => e);
    expect(err).toBeInstanceOf(TeamServiceError);
    expect((err as TeamServiceError).statusCode).toBe(404);
  });
});

describe('unlockTeamMember', () => {
  it('zera lockedUntil e failedLoginAttempts', async () => {
    userFindFirst.mockResolvedValue({ id: 'user-1' });
    userUpdate.mockResolvedValue({ id: 'user-1', lockedUntil: null, failedLoginAttempts: 0 });

    await unlockTeamMember(ORG, 'user-1');

    expect(userUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'user-1' },
        data: { lockedUntil: null, failedLoginAttempts: 0 },
      }),
    );
  });

  it('404 quando o usuário não pertence à organização', async () => {
    userFindFirst.mockResolvedValue(null);
    await expect(unlockTeamMember(ORG, 'outro-1')).rejects.toThrow(/não encontrado/);
    expect(userUpdate).not.toHaveBeenCalled();
  });
});

describe('DEM-20261211-012 (a) — senha temporária com hash Argon2id', () => {
  // Antes, createTeamMember/resetTeamMemberPassword usavam o `hashPassword` scrypt default do
  // Better Auth: toda conta provisionada pelo time nascia com hash legado. Argon2id é caro de
  // propósito (m=19456,t=2), daí o timeout explícito.
  it('createTeamMember grava hash Argon2id que verifica a tempPassword', {
    timeout: 60_000,
  }, async () => {
    const { isArgon2idHash, verifyPasswordHash } = await import(
      '../../../../src/lib/auth/password-hash.js'
    );
    userFindUnique.mockResolvedValue(null);
    userCreate.mockResolvedValue({ id: 'new-2', email: 'argon@birthhub360.com.br' });

    const { tempPassword } = await createTeamMember({
      organizationId: ORG,
      name: 'Argon',
      email: 'argon@birthhub360.com.br',
      role: 'VISUALIZADOR',
    });

    const hash = (userCreate.mock.calls[0][0].data as { accounts: { create: { password: string } } })
      .accounts.create.password;
    expect(isArgon2idHash(hash)).toBe(true);
    await expect(verifyPasswordHash({ hash, password: tempPassword })).resolves.toBe(true);
  });

  it('resetTeamMemberPassword grava hash Argon2id que verifica a nova tempPassword', {
    timeout: 60_000,
  }, async () => {
    const { isArgon2idHash, verifyPasswordHash } = await import(
      '../../../../src/lib/auth/password-hash.js'
    );
    userFindFirst.mockResolvedValue({ id: 'user-1' });
    accountFindFirst.mockResolvedValue({ id: 'acc-1', accountId: 'user-1' });
    accountUpdate.mockResolvedValue({});
    sessionDeleteMany.mockResolvedValue({});
    userUpdate.mockResolvedValue({ id: 'user-1' });

    const { tempPassword } = await resetTeamMemberPassword(ORG, 'user-1');

    const hash = (accountUpdate.mock.calls[0][0].data as { password: string }).password;
    expect(isArgon2idHash(hash)).toBe(true);
    await expect(verifyPasswordHash({ hash, password: tempPassword })).resolves.toBe(true);
  });
});
