import { type NextFunction, type Request, type Response, Router } from 'express';
import { hasRequiredRole } from '../../lib/auth/authorization.js';
import { routeParam } from '../../shared/http/routeParams.js';
import type { AuthRequest } from '../../shared/middlewares/authenticateToken.js';
import { z } from 'zod';
import { notificationService } from './notification.service.js';
import { effectivePreferences, upsertPreference } from './preferences/preference.service.js';
import {
  acknowledgeAlert,
  buildWeeklyConsolidation,
  ingestAlert,
  listOccurrences,
  resolveAlert,
} from './alerts/alert.service.js';

const router = Router();

/** GET /api/notifications?unread=1 */
router.get('/', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { organizationId, id: userId } = (req as AuthRequest).user;
    const onlyUnread = req.query.unread === '1' || req.query.unread === 'true';
    const limit = Number(req.query.limit);
    const offset = Number(req.query.offset);
    const [items, unread] = await Promise.all([
      notificationService.list(organizationId, userId, onlyUnread, {
        limit: Number.isFinite(limit) && limit > 0 ? limit : undefined,
        offset: Number.isFinite(offset) && offset >= 0 ? offset : undefined,
        kind: typeof req.query.kind === 'string' ? req.query.kind : undefined,
        q: typeof req.query.q === 'string' ? req.query.q : undefined,
      }),
      notificationService.unreadCount(organizationId, userId),
    ]);
    res.json({ success: true, data: { items, unread } });
  } catch (error: any) {
    next(error);
  }
});

const preferenceSchema = z.object({
  channel: z.enum(['in_app', 'email', 'push']),
  kind: z.enum(['Info', 'Sucesso', 'Alerta', 'Erro']).nullish(),
  enabled: z.boolean(),
  digest: z.enum(['imediato', 'diario', 'semanal', 'desligado']),
  quietHoursStart: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).nullish(),
  quietHoursEnd: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).nullish(),
  timezone: z.string().max(64).optional(),
});

/** GET /api/notifications/preferences — efetivas por canal (padrão aplicado). */
router.get('/preferences', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { organizationId, id: userId } = (req as AuthRequest).user;
    const preferences = await effectivePreferences(organizationId, userId);
    res.json({ success: true, data: { preferences } });
  } catch (error: any) {
    next(error);
  }
});

/** PUT /api/notifications/preferences — grava a preferência do próprio usuário. */
router.put('/preferences', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const parsed = preferenceSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ success: false, error: 'Preferência inválida.' });
      return;
    }
    const { organizationId, id: userId } = (req as AuthRequest).user;
    const preference = await upsertPreference(organizationId, userId, parsed.data);
    res.json({ success: true, data: { preference } });
  } catch (error: any) {
    next(error);
  }
});

const alertSchema = z.object({
  alertname: z.string().min(1).max(120),
  severity: z.enum(['P0', 'P1', 'P2', 'P3']),
  entity: z.string().min(1).max(200),
  reason: z.string().min(1).max(500),
  responsavel: z.string().max(120).optional(),
  count: z.number().int().nonnegative().optional(),
});

/**
 * POST /api/notifications/alerts — Central como destino de alertas P0–P2
 * (P3 só consolida). Despacho externo é SIMULADO nesta fase, sem envio real.
 */
router.post('/alerts', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const parsed = alertSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ success: false, error: 'Alerta inválido.' });
      return;
    }
    const { organizationId } = (req as AuthRequest).user;
    const result = await ingestAlert({ organizationId, ...parsed.data });
    res.json({ success: true, data: result });
  } catch (error: any) {
    next(error);
  }
});

/** GET /api/notifications/alerts — registro de ocorrências da organização. */
router.get('/alerts', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { organizationId } = (req as AuthRequest).user;
    const occurrences = await listOccurrences(organizationId);
    res.json({ success: true, data: { occurrences } });
  } catch (error: any) {
    next(error);
  }
});

const alertActionSchema = z.object({
  dedupKey: z.string().min(1),
  note: z.string().max(500).optional(),
});

/** GET /api/notifications/alerts/consolidado — relatório semanal P3 (só leitura). */
router.get('/alerts/consolidado', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { organizationId } = (req as AuthRequest).user;
    const occurrences = await listOccurrences(organizationId);
    res.json({ success: true, data: buildWeeklyConsolidation(occurrences) });
  } catch (err) {
    next(err);
  }
});

/** POST /api/notifications/alerts/ack — reconhecimento para a repetição P0/P1. */
router.post('/alerts/ack', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const parsed = alertActionSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ success: false, error: 'Ação inválida.' });
      return;
    }
    const { organizationId, role } = (req as AuthRequest).user;
    if (!hasRequiredRole(role, ['ADMIN', 'GESTOR'])) {
      res.status(403).json({ success: false, error: 'Só ADMIN/GESTOR pode agir em alertas.' });
      return;
    }
    const occurrence = await acknowledgeAlert(organizationId, parsed.data.dedupKey);
    if (!occurrence) {
      res.status(404).json({ success: false, error: 'Ocorrência não encontrada.' });
      return;
    }
    res.json({ success: true, data: { occurrence } });
  } catch (error: any) {
    next(error);
  }
});

/** POST /api/notifications/alerts/resolve — fecha com responsável e nota. */
router.post('/alerts/resolve', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const parsed = alertActionSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ success: false, error: 'Ação inválida.' });
      return;
    }
    const { organizationId, id: userId, role } = (req as AuthRequest).user;
    if (!hasRequiredRole(role, ['ADMIN', 'GESTOR'])) {
      res.status(403).json({ success: false, error: 'Só ADMIN/GESTOR pode agir em alertas.' });
      return;
    }
    const occurrence = await resolveAlert(organizationId, parsed.data.dedupKey, {
      by: userId,
      note: parsed.data.note ?? '',
    });
    if (!occurrence) {
      res.status(404).json({ success: false, error: 'Ocorrência não encontrada.' });
      return;
    }
    res.json({ success: true, data: { occurrence } });
  } catch (error: any) {
    next(error);
  }
});

/** POST /api/notifications/:id/read */
router.post('/:id/read', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { organizationId, id: userId } = (req as AuthRequest).user;
    const notificationId = routeParam(req.params.id, 'id');
    const ok = await notificationService.markRead(organizationId, notificationId, userId);
    if (!ok) {
      res.status(404).json({ success: false, error: 'Notificação não encontrada ou já lida.' });
      return;
    }
    res.json({ success: true, data: { id: notificationId } });
  } catch (error: any) {
    next(error);
  }
});

/** POST /api/notifications/read-all */
router.post('/read-all', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { organizationId, id: userId } = (req as AuthRequest).user;
    const count = await notificationService.markAllRead(organizationId, userId);
    res.json({ success: true, data: { count } });
  } catch (error: any) {
    next(error);
  }
});

router.delete('/:id', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { organizationId, id: userId, role } = (req as AuthRequest).user;
    const canManageBroadcast = hasRequiredRole(role, ['ADMIN', 'GESTOR']);
    const ok = await notificationService.remove(
      organizationId,
      routeParam(req.params.id, 'id'),
      userId,
      canManageBroadcast,
    );
    if (!ok) {
      res.status(404).json({
        success: false,
        error: canManageBroadcast
          ? 'Notificação não encontrada.'
          : 'Notificação não encontrada, ou é um aviso da organização inteira (só ADMIN/GESTOR pode excluir).',
      });
      return;
    }
    res.status(204).send();
  } catch (error: any) {
    next(error);
  }
});

export const notificationRoutes = router;
