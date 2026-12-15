import { createHash } from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { teamInvite, user } = vi.hoisted(() => ({
  teamInvite: {
    create: vi.fn(),
    findUnique: vi.fn(),
    findMany: vi.fn(),
    updateMany: vi.fn(),
  },
  user: { findFirst: vi.fn(), findUnique: vi.fn(), update: vi.fn() },
}));
vi.mock('../../../lib/prisma.js', () => ({
  prisma: { teamInvite, user },
  runInTransaction: (fn: (tx: unknown) => unknown) => fn({ teamInvite, user }),
}));
vi.mock('../../../lib/audit/audit.service.js', () => ({
  AuditService: { log: vi.fn().mockResolvedValue(undefined) },
}));

import { TeamUseCases } from '../application/TeamUseCases.js';
import { TeamRole } from '../domain/TeamDomain.js';
import { PrismaTeamRepository } from '../infrastructure/PrismaTeamRepository.js';

const repo = new PrismaTeamRepository();
const useCases = new TeamUseCases(repo);

beforeEach(() => vi.clearAllMocks());

// Caracterização A2: convite persiste com tokenHash, aceite é uso único e
// usuário de outra organização nunca é movido silenciosamente.
describe('convite de equipe (A2)', () => {
  it('persiste convite guardando só o hash do token', async () => {
    user.findFirst.mockResolvedValue(null);
    teamInvite.create.mockImplementation(async ({ data }: any) => ({
      id: 'inv-1',
      ...data,
      acceptedAt: null,
      revokedAt: null,
      createdAt: new Date(),
    }));
    const invite = await useCases.inviteMember(
      'org-1',
      'admin-1',
      'Novo@Exemplo.com',
      TeamRole.SDR,
    );
    expect(invite.token).toBeTruthy();
    const data = teamInvite.create.mock.calls[0][0].data;
    expect(data.email).toBe('novo@exemplo.com');
    expect(data.tokenHash).toBe(createHash('sha256').update(invite.token).digest('hex'));
    expect(data.token).toBeUndefined();
  });

  it('bloqueia convite para usuário de outra organização', async () => {
    user.findFirst.mockResolvedValue({ id: 'u-2', organizationId: 'org-2', email: 'a@b.com' });
    await expect(
      useCases.inviteMember('org-1', 'admin-1', 'a@b.com', TeamRole.SDR),
    ).rejects.toMatchObject({ statusCode: 409 });
    expect(teamInvite.create).not.toHaveBeenCalled();
  });

  it('aceite consome uma vez e aplica o papel na mesma organização', async () => {
    teamInvite.findUnique.mockResolvedValue({
      id: 'inv-1',
      organizationId: 'org-1',
      email: 'a@b.com',
      role: 'SDR',
      invitedByUserId: 'admin-1',
      expiresAt: new Date(Date.now() + 60_000),
      acceptedAt: null,
      revokedAt: null,
      createdAt: new Date(),
    });
    teamInvite.updateMany.mockResolvedValue({ count: 1 });
    user.update.mockResolvedValue({ id: 'u-1', organizationId: 'org-1', role: 'SDR' });
    const accepted = await useCases.acceptInvite('token-bruto', {
      userId: 'u-1',
      email: 'a@b.com',
      organizationId: 'org-1',
    });
    expect(accepted.role).toBe('SDR');
    expect(teamInvite.findUnique).toHaveBeenCalledWith({
      where: { tokenHash: createHash('sha256').update('token-bruto').digest('hex') },
    });
  });

  it('aceite de usuário de outra organização é bloqueado sem consumir', async () => {
    teamInvite.findUnique.mockResolvedValue({
      id: 'inv-1',
      organizationId: 'org-1',
      email: 'a@b.com',
      role: 'SDR',
      invitedByUserId: 'admin-1',
      expiresAt: new Date(Date.now() + 60_000),
      acceptedAt: null,
      revokedAt: null,
      createdAt: new Date(),
    });
    await expect(
      useCases.acceptInvite('token-bruto', {
        userId: 'u-2',
        email: 'a@b.com',
        organizationId: 'org-2',
      }),
    ).rejects.toMatchObject({ statusCode: 409 });
    expect(teamInvite.updateMany).not.toHaveBeenCalled();
  });

  it('convite expirado/revogado/usado não aceita', async () => {
    teamInvite.findUnique.mockResolvedValue({
      id: 'inv-1',
      organizationId: 'org-1',
      email: 'a@b.com',
      role: 'SDR',
      invitedByUserId: 'admin-1',
      expiresAt: new Date(Date.now() - 60_000),
      acceptedAt: null,
      revokedAt: null,
      createdAt: new Date(),
    });
    await expect(
      useCases.acceptInvite('token-bruto', {
        userId: 'u-1',
        email: 'a@b.com',
        organizationId: 'org-1',
      }),
    ).rejects.toMatchObject({ statusCode: 410 });
  });
});
