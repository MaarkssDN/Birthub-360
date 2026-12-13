/**
 * Team & RBAC Presentation Layer — BirthHub 360
 * Clean Architecture Modular HTTP / Route Controller
 */

import type { Request, Response, NextFunction } from 'express';
import type { AuthRequest } from '../../../shared/middlewares/authenticateToken.js';
import { ASSIGNABLE_ROLES } from '../services/team.service.js';
import type { TeamUseCases } from '../application/TeamUseCases.js';
import type { TeamRole } from '../domain/TeamDomain.js';

export class TeamController {
  constructor(private readonly teamUseCases: TeamUseCases) {}

  async getMembers(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      // Tenant vem só da sessão autenticada — nunca de query/body (o cliente não escolhe tenant).
      const organizationId = (req as AuthRequest).user?.organizationId;
      if (!organizationId) {
        res.status(400).json({ success: false, error: 'Contexto de organizacao obrigatorio' });
        return;
      }
      const members = await this.teamUseCases.listMembers(organizationId);
      res.json({ success: true, data: { members, assignableRoles: ASSIGNABLE_ROLES } });
    } catch (error) {
      next(error);
    }
  }

  async inviteMember(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const organizationId = (req as AuthRequest).user?.organizationId;
      if (!organizationId) {
        res.status(400).json({ success: false, error: 'Contexto de organizacao obrigatorio' });
        return;
      }
      const invitedBy = (req as AuthRequest).user?.id || 'system';
      const { email, role } = req.body ?? {};

      if (typeof email !== 'string' || !email.trim() || typeof role !== 'string' || !role) {
        res.status(400).json({ success: false, error: 'Email e papel (role) sao obrigatorios' });
        return;
      }

      const invite = await this.teamUseCases.inviteMember(
        organizationId,
        invitedBy,
        email,
        role as TeamRole,
      );
      res.status(201).json({ success: true, data: invite });
    } catch (error) {
      next(error);
    }
  }

  async listInvites(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const organizationId = (req as AuthRequest).user?.organizationId;
      if (!organizationId) {
        res.status(400).json({ success: false, error: 'Contexto de organizacao obrigatorio' });
        return;
      }
      const invites = await this.teamUseCases.listInvites(organizationId);
      res.json({ success: true, data: { invites } });
    } catch (error) {
      next(error);
    }
  }

  async revokeInvite(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const organizationId = (req as AuthRequest).user?.organizationId;
      const inviteId = req.params.inviteId as string;
      if (!organizationId || !inviteId) {
        res.status(400).json({ success: false, error: 'Contexto de organizacao obrigatorio' });
        return;
      }
      await this.teamUseCases.revokeInvite(organizationId, inviteId, (req as AuthRequest).user?.id);
      res.json({ success: true });
    } catch (error) {
      next(error);
    }
  }

  async acceptInvite(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const user = (req as AuthRequest).user;
      const { token } = req.body ?? {};
      if (!user?.id || typeof token !== 'string' || !token.trim()) {
        res.status(400).json({ success: false, error: 'Token do convite obrigatorio' });
        return;
      }
      const invite = await this.teamUseCases.acceptInvite(token.trim(), {
        userId: user.id,
        email: user.email,
        organizationId: user.organizationId,
      });
      res.json({ success: true, data: invite });
    } catch (error) {
      next(error);
    }
  }

  async updateRole(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const organizationId = (req as AuthRequest).user?.organizationId;
      const { memberId } = req.params;
      const { role } = req.body ?? {};

      if (!organizationId) {
        res.status(400).json({ success: false, error: 'Contexto de organizacao obrigatorio' });
        return;
      }

      if (!memberId || typeof role !== 'string' || !role) {
        res
          .status(400)
          .json({ success: false, error: 'ID do membro e novo papel sao obrigatorios' });
        return;
      }

      const updated = await this.teamUseCases.updateMemberRole(
        organizationId,
        memberId as string,
        role as TeamRole,
        {
          userId: (req as AuthRequest).user?.id,
          ipAddress: req.ip,
        },
      );
      res.json({ success: true, data: updated });
    } catch (error) {
      next(error);
    }
  }

  async removeMember(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const organizationId = (req as AuthRequest).user?.organizationId;
      const { memberId } = req.params;

      if (!organizationId) {
        res.status(400).json({ success: false, error: 'Contexto de organizacao obrigatorio' });
        return;
      }
      if (!memberId) {
        res.status(400).json({ success: false, error: 'ID do membro obrigatorio' });
        return;
      }

      await this.teamUseCases.removeMember(organizationId, memberId as string);
      res.status(200).json({ success: true, message: 'Membro removido com sucesso' });
    } catch (error) {
      next(error);
    }
  }
}
