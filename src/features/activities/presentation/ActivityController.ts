import type { NextFunction, Request, Response } from 'express';
import { hasRequiredRole } from '../../../lib/auth/authorization.js';
import type { ActivityStatus, ActivityType } from '../../../lib/zod.js';
import { routeParam } from '../../../shared/http/routeParams.js';
import type { AuthRequest } from '../../../shared/middlewares/authenticateToken.js';
import type { ActivityUseCases } from '../application/ActivityUseCases.js';

export class ActivityController {
  constructor(private activityUseCases: ActivityUseCases) {}

  getActivities = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { organizationId: orgId } = (req as AuthRequest).user;
      const { from, to, date, page, limit, leadId, status, type } = req.query as Record<
        string,
        string | undefined
      >;

      // `from`/`to` alimentam a grade do Calendário (um mês por requisição, sem paginação —
      // volume já é limitado pela janela de datas); os demais parâmetros servem a lista de
      // Agenda paginada.
      if (from && to) {
        const activities = await this.activityUseCases.findActivitiesRange(orgId, from, to);
        res.json({ success: true, data: activities });
        return;
      }

      const pageNum = page ? Number.parseInt(page, 10) : undefined;
      const limitNum = limit ? Number.parseInt(limit, 10) : undefined;

      const result = await this.activityUseCases.findActivitiesPaginated(
        orgId,
        date,
        pageNum !== undefined && Number.isFinite(pageNum) && pageNum > 0 ? pageNum : undefined,
        limitNum !== undefined && Number.isFinite(limitNum) && limitNum > 0 ? limitNum : undefined,
        {
          leadId,
          status: status as ActivityStatus | undefined,
          type: type as ActivityType | undefined,
        },
      );

      res.json({ success: true, data: result.data, meta: result.meta });
    } catch (error: any) {
      next(error);
    }
  };

  createActivity = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { organizationId: orgId } = (req as AuthRequest).user;
      const activity = await this.activityUseCases.createActivity(orgId, req.body);
      res.status(201).json({ success: true, data: activity });
    } catch (error: any) {
      next(error);
    }
  };

  updateActivity = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { organizationId: orgId } = (req as AuthRequest).user;
      const activity = await this.activityUseCases.updateActivity(
        orgId,
        routeParam(req.params.id, 'id'),
        req.body,
      );
      res.json({ success: true, data: activity });
    } catch (error: any) {
      next(error);
    }
  };

  deleteActivity = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { organizationId: orgId } = (req as AuthRequest).user;
      await this.activityUseCases.deleteActivity(orgId, routeParam(req.params.id, 'id'));
      res.status(204).send();
    } catch (error: any) {
      next(error);
    }
  };

  snoozeActivity = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { organizationId: orgId } = (req as AuthRequest).user;
      const { duration } = req.body as { duration: '2h' | 'tomorrow' | 'next_week' };
      const activity = await this.activityUseCases.snoozeActivity(
        orgId,
        routeParam(req.params.id, 'id'),
        duration || 'tomorrow',
      );
      res.json({ success: true, data: activity });
    } catch (error: any) {
      next(error);
    }
  };

  getTemplates = async (_req: Request, res: Response, next: NextFunction) => {
    try {
      const templates = this.activityUseCases.getFollowUpTemplates();
      res.json({ success: true, data: templates });
    } catch (error: any) {
      next(error);
    }
  };

  getIcalFeed = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const user = (req as AuthRequest).user;
      const orgId = user.organizationId;
      const userName = (user as unknown as { name?: string }).name || user.email;
      // `?owner=` era string livre: qualquer autenticado exportava a agenda de qualquer colega
      // (vazamento cross-user, handoff 45 item 4). O feed passa a ser sempre a agenda do
      // próprio usuário autenticado — parâmetro ignorado de propósito.
      if (!userName) {
        res
          .status(400)
          .json({ success: false, error: 'Usuário sem nome/e-mail para gerar a agenda.' });
        return;
      }
      const ics = await this.activityUseCases.generateIcalFeed(orgId, userName);
      res.setHeader('Content-Type', 'text/calendar; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="agenda.ics"');
      res.send(ics);
    } catch (error: any) {
      next(error);
    }
  };
}
