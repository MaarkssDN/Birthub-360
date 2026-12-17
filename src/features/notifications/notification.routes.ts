import { type NextFunction, type Request, type Response, Router } from 'express';
import { hasRequiredRole } from '../../lib/auth/authorization.js';
import { routeParam } from '../../shared/http/routeParams.js';
import type { AuthRequest } from '../../shared/middlewares/authenticateToken.js';
import { notificationService } from './notification.service.js';

const router = Router();

/** GET /api/notifications?unread=1 */
router.get('/', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { organizationId, id: userId } = (req as AuthRequest).user;
    const onlyUnread = req.query.unread === '1' || req.query.unread === 'true';
    const cursor =
      typeof req.query.cursor === 'string' && req.query.cursor.length <= 200
        ? req.query.cursor
        : null;
    const [items, unread] = await Promise.all([
      notificationService.list(organizationId, userId, onlyUnread, cursor),
      notificationService.unreadCount(organizationId, userId),
    ]);
    res.json({ success: true, data: { items, unread } });
  } catch (error: any) {
    next(error);
  }
});

/** GET /api/notifications/unread-count — sino sem baixar a lista inteira. */
router.get('/unread-count', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { organizationId, id: userId } = (req as AuthRequest).user;
    const unread = await notificationService.unreadCount(organizationId, userId);
    res.json({ success: true, data: { unread } });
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
