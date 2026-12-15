/**
 * Team & RBAC Application Layer — BirthHub 360
 * UseCases implementing business rules for membership, roles and permissions
 */

import { AuditService } from '../../../lib/audit/audit.service.js';
import { isKnownRole } from '../../../lib/auth/authorization.js';
import { AppError } from '../../../shared/middlewares/errorHandler.js';
import {
  type ITeamRepository,
  type TeamMember,
  TeamRole,
  type MemberInvite,
} from '../domain/TeamDomain.js';

// Quem executa a mudança de papel — alimenta actorId/ipAddress do AuditLog (MEL-10,
// DEM-20261113-003). User não é modelo auditável pela extensão do Prisma, então a trilha de
// ROLE_CHANGE é registrada explicitamente aqui.
export interface TeamAuditActor {
  userId?: string;
  ipAddress?: string;
}

export class TeamUseCases {
  constructor(private readonly teamRepository: ITeamRepository) {}

  /**
   * List members within the given tenant organization boundary
   */
  async listMembers(organizationId: string): Promise<TeamMember[]> {
    if (!organizationId) {
      throw new Error('Identificador da organização é obrigatório');
    }
    return this.teamRepository.findByOrganizationId(organizationId);
  }

  /**
   * Invite a new team member with RBAC role validation
   */
  async inviteMember(
    organizationId: string,
    invitedBy: string,
    email: string,
    role: TeamRole,
  ): Promise<MemberInvite> {
    if (!isKnownRole(role as string)) {
      throw new AppError('Papel (role) inválido', 400);
    }
    const normalizedEmail = email.trim().toLowerCase();
    const existing = await this.teamRepository.findMemberByEmailGlobal(normalizedEmail);
    if (existing?.organizationId === organizationId) {
      throw new AppError('Usuário já é membro desta organização', 409);
    }
    if (existing) {
      // Decisão A2: nunca mover usuário de outra organização silenciosamente.
      throw new AppError('Usuário já pertence a outra organização', 409);
    }

    const token = crypto.randomUUID();
    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000); // 7 dias

    const invite = await this.teamRepository.createInvite({
      organizationId,
      invitedBy,
      email: normalizedEmail,
      role,
      token,
      expiresAt,
    });
    await AuditService.log({
      action: 'TEAM_INVITE_CREATED',
      entity: 'TeamInvite',
      entityId: invite.id,
      actorId: invitedBy,
      tenantId: organizationId,
      afterState: { email: normalizedEmail, role },
    });
    return invite;
  }

  async listInvites(organizationId: string): Promise<MemberInvite[]> {
    return this.teamRepository.listInvites(organizationId);
  }

  async revokeInvite(organizationId: string, inviteId: string, actorId?: string): Promise<void> {
    const revoked = await this.teamRepository.revokeInvite(organizationId, inviteId);
    if (!revoked) {
      throw new AppError('Convite não encontrado ou já utilizado/revogado', 404);
    }
    await AuditService.log({
      action: 'TEAM_INVITE_REVOKED',
      entity: 'TeamInvite',
      entityId: inviteId,
      actorId,
      tenantId: organizationId,
    });
  }

  /**
   * Aceite autenticado, uso único, mesmo e-mail. Usuário de outra
   * organização é bloqueado (A2) — o convite não é consumido.
   */
  async acceptInvite(
    token: string,
    user: { userId: string; email: string; organizationId: string },
  ): Promise<MemberInvite> {
    const invite = await this.teamRepository.findInviteByToken(token);
    if (!invite) {
      throw new AppError('Convite inválido', 404);
    }
    if (invite.acceptedAt || invite.revokedAt || invite.expiresAt.getTime() <= Date.now()) {
      throw new AppError('Convite expirado, revogado ou já utilizado', 410);
    }
    if (invite.email !== user.email.trim().toLowerCase()) {
      throw new AppError('Convite destinado a outro e-mail', 403);
    }
    if (invite.organizationId !== user.organizationId) {
      throw new AppError('Usuário já pertence a outra organização', 409);
    }
    const consumed = await this.teamRepository.consumeInvite(invite, user.userId);
    if (!consumed) {
      throw new AppError('Convite expirado, revogado ou já utilizado', 410);
    }
    await AuditService.log({
      action: 'TEAM_INVITE_ACCEPTED',
      entity: 'TeamInvite',
      entityId: invite.id,
      actorId: user.userId,
      tenantId: invite.organizationId,
      afterState: { email: invite.email, role: invite.role },
    });
    return { ...invite, acceptedAt: new Date() };
  }

  /**
   * Update role preventing removing the last OWNER
   */
  async updateMemberRole(
    organizationId: string,
    targetMemberId: string,
    newRole: TeamRole,
    actor?: TeamAuditActor,
  ): Promise<TeamMember> {
    if (!isKnownRole(newRole as string)) {
      throw new AppError('Papel (role) inválido', 400);
    }
    const member = await this.teamRepository.findById(targetMemberId, organizationId);
    if (!member) {
      throw new AppError('Membro não encontrado nesta organização', 404);
    }

    if (member.role === TeamRole.OWNER && newRole !== TeamRole.OWNER) {
      const ownerCount = await this.teamRepository.countOwners(organizationId);
      if (ownerCount <= 1) {
        throw new AppError(
          'Não é permitido rebaixar o único proprietário (OWNER) da organização',
          409,
        );
      }
    }

    const updated = await this.teamRepository.updateRole(targetMemberId, organizationId, newRole);

    await AuditService.log({
      action: 'ROLE_CHANGE',
      entity: 'User',
      entityId: targetMemberId,
      actorId: actor?.userId,
      tenantId: organizationId,
      ipAddress: actor?.ipAddress,
      beforeState: { role: member.role },
      afterState: { role: updated.role },
    });

    return updated;
  }

  /**
   * Remove member respecting organization safety
   */
  async removeMember(organizationId: string, targetMemberId: string): Promise<void> {
    const member = await this.teamRepository.findById(targetMemberId, organizationId);
    if (!member) {
      throw new AppError('Membro não encontrado nesta organização', 404);
    }

    if (member.role === TeamRole.OWNER) {
      const ownerCount = await this.teamRepository.countOwners(organizationId);
      if (ownerCount <= 1) {
        throw new AppError(
          'Não é possível remover o único proprietário (OWNER) da organização',
          409,
        );
      }
    }

    await this.teamRepository.removeMember(targetMemberId, organizationId);
  }
}
