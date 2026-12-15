/**
 * Team & RBAC Infrastructure Layer — BirthHub 360
 * Clean Architecture Modular Prisma Implementation of ITeamRepository
 */

import { createHash } from 'node:crypto';
import { requestContext } from '../../../lib/async-context.js';
import { prisma, runInTransaction } from '../../../lib/prisma.js';
import {
  type ITeamRepository,
  type TeamMember,
  TeamRole,
  type MemberInvite,
} from '../domain/TeamDomain.js';

export class PrismaTeamRepository implements ITeamRepository {
  async findByOrganizationId(organizationId: string): Promise<TeamMember[]> {
    const users = await prisma.user.findMany({
      where: { organizationId },
      orderBy: { createdAt: 'asc' },
    });

    return users.map((u) => this.mapToDomain(u));
  }

  async findById(id: string, organizationId: string): Promise<TeamMember | null> {
    const user = await prisma.user.findFirst({
      where: { id, organizationId },
    });

    return user ? this.mapToDomain(user) : null;
  }

  async findByEmail(email: string, organizationId: string): Promise<TeamMember | null> {
    const user = await prisma.user.findFirst({
      where: { email, organizationId },
    });

    return user ? this.mapToDomain(user) : null;
  }

  async createMember(
    member: Omit<TeamMember, 'id' | 'createdAt' | 'updatedAt'>,
  ): Promise<TeamMember> {
    const created = await prisma.user.create({
      data: {
        organizationId: member.organizationId,
        name: member.name,
        email: member.email,
        role: member.role as any,
      },
    });

    return this.mapToDomain(created);
  }

  async updateRole(id: string, _organizationId: string, role: TeamRole): Promise<TeamMember> {
    const updated = await prisma.user.update({
      where: { id },
      data: { role: role as any },
    });

    return this.mapToDomain(updated);
  }

  async updateStatus(
    id: string,
    organizationId: string,
    _status: TeamMember['status'],
  ): Promise<TeamMember> {
    const user = await prisma.user.findFirst({ where: { id, organizationId } });
    if (!user) throw new Error('Membro não encontrado');
    return this.mapToDomain(user);
  }

  async removeMember(id: string, organizationId: string): Promise<void> {
    await prisma.user.deleteMany({
      where: { id, organizationId },
    });
  }

  async countOwners(organizationId: string): Promise<number> {
    return prisma.user.count({
      where: {
        organizationId,
        role: TeamRole.OWNER as any,
      },
    });
  }

  async findMemberByEmailGlobal(email: string): Promise<TeamMember | null> {
    // Bypass só para saber se o e-mail já pertence a outra organização e
    // bloquear a transferência silenciosa — nenhum dado além disso é exposto.
    const user = await requestContext.run({ bypassRls: true }, () =>
      prisma.user.findFirst({ where: { email } }),
    );
    return user ? this.mapToDomain(user) : null;
  }

  async createInvite(
    invite: Omit<MemberInvite, 'id' | 'createdAt' | 'acceptedAt' | 'revokedAt'>,
  ): Promise<MemberInvite> {
    const row = await prisma.teamInvite.create({
      data: {
        organizationId: invite.organizationId,
        email: invite.email,
        role: invite.role,
        tokenHash: hashInviteToken(invite.token),
        invitedByUserId: invite.invitedBy || null,
        expiresAt: invite.expiresAt,
      },
    });
    return { ...this.mapInvite(row), token: invite.token };
  }

  async findInviteByToken(token: string): Promise<MemberInvite | null> {
    const row = await requestContext.run({ bypassRls: true }, () =>
      prisma.teamInvite.findUnique({ where: { tokenHash: hashInviteToken(token) } }),
    );
    return row ? this.mapInvite(row) : null;
  }

  async listInvites(organizationId: string): Promise<MemberInvite[]> {
    const rows = await prisma.teamInvite.findMany({
      where: { organizationId },
      orderBy: { createdAt: 'desc' },
    });
    return rows.map((row) => this.mapInvite(row));
  }

  async revokeInvite(organizationId: string, inviteId: string): Promise<boolean> {
    const result = await prisma.teamInvite.updateMany({
      where: { id: inviteId, organizationId, acceptedAt: null, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    return result.count > 0;
  }

  async consumeInvite(invite: MemberInvite, userId: string): Promise<boolean> {
    return runInTransaction(
      async (tx) => {
        const consumed = await tx.teamInvite.updateMany({
          where: {
            id: invite.id,
            organizationId: invite.organizationId,
            acceptedAt: null,
            revokedAt: null,
            expiresAt: { gt: new Date() },
          },
          data: { acceptedAt: new Date(), acceptedByUserId: userId },
        });
        if (consumed.count === 0) return false;
        await tx.user.update({
          where: { id: userId },
          data: { role: invite.role as any },
        });
        return true;
      },
      { organizationId: invite.organizationId },
    );
  }

  private mapInvite(row: any): MemberInvite {
    return {
      id: row.id,
      organizationId: row.organizationId,
      email: row.email,
      role: row.role as TeamRole,
      invitedBy: row.invitedByUserId ?? '',
      token: '',
      expiresAt: row.expiresAt,
      acceptedAt: row.acceptedAt ?? null,
      revokedAt: row.revokedAt ?? null,
      createdAt: row.createdAt,
    };
  }

  private mapToDomain(user: any): TeamMember {
    return {
      id: user.id,
      organizationId: user.organizationId || '',
      userId: user.id,
      name: user.name || '',
      email: user.email,
      role: (user.role as TeamRole) || TeamRole.VIEWER,
      status: 'ACTIVE',
      avatarUrl: user.avatarUrl || user.image || undefined,
      customPermissions: [],
      createdAt: user.createdAt,
      updatedAt: user.updatedAt,
    };
  }
}

// Token de convite é segredo de alta entropia: SHA-256 determinístico para
// lookup por hash, mesmo padrão das API keys. O bruto nunca é gravado.
function hashInviteToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}
