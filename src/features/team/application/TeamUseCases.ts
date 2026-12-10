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
    const existing = await this.teamRepository.findByEmail(normalizedEmail, organizationId);
    if (existing) {
      throw new AppError('Usuário já é membro desta organização', 409);
    }

    const token = crypto.randomUUID();
    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000); // 7 dias

    return this.teamRepository.createInvite({
      organizationId,
      invitedBy,
      email: normalizedEmail,
      role,
      token,
      expiresAt,
    });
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
