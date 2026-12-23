import { type NextFunction, type Request, type Response, Router } from 'express';
import { hasRequiredRole } from '../../lib/auth/authorization.js';
import { routeParam } from '../../shared/http/routeParams.js';
import type { AuthRequest } from '../../shared/middlewares/authenticateToken.js';
import { notificationService } from './notification.service.js';
import {
  PushDeviceConflictError,
  PushDeviceValidationError,
  type PushPlatform,
  pushDeviceService,
} from './push/pushDevice.service.js';

const router = Router();

/** quietHours do body: objeto com 3 números, null (limpar) ou undefined (não mexer). */
function parseDisabledKinds(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  return value.filter((kind): kind is string => typeof kind === 'string');
}

function parseQuietHours(value: unknown) {
  if (value === undefined || value === null) return value;
  const q = value as Record<string, unknown>;
  if (
    typeof q.startHour !== 'number' ||
    typeof q.endHour !== 'number' ||
    typeof q.utcOffsetMinutes !== 'number'
  ) {
    return undefined;
  }
  return {
    startHour: q.startHour,
    endHour: q.endHour,
    utcOffsetMinutes: q.utcOffsetMinutes,
  };
}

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

/**
 * Registro de device token de push (FIX-PUSH-MOBILE-20261215).
 * organizationId/userId vêm da autenticação — body nunca define o dono.
 * Registrar NÃO significa que push será entregue: FCM/APNS ainda não têm
 * credencial/sender (ver docs/mobile/PUSH-DEEP-LINK-EXTERNAL-REQUIREMENTS.md).
 */
router.post('/push-devices', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { organizationId, id: userId } = (req as AuthRequest).user;
    const body = (req.body ?? {}) as Record<string, unknown>;
    const device = await pushDeviceService.register({
      organizationId,
      userId,
      platform: body.platform as PushPlatform,
      token: body.token as string,
      appVersion: typeof body.appVersion === 'string' ? body.appVersion.slice(0, 32) : null,
      enabled: typeof body.enabled === 'boolean' ? body.enabled : undefined,
      showBodyOnLockScreen:
        typeof body.showBodyOnLockScreen === 'boolean' ? body.showBodyOnLockScreen : undefined,
      quietHours: parseQuietHours(body.quietHours),
      disabledKinds: parseDisabledKinds(body.disabledKinds),
      previousToken: typeof body.previousToken === 'string' ? body.previousToken : null,
    });
    res.status(201).json({ success: true, data: device });
  } catch (error: any) {
    if (error instanceof PushDeviceValidationError) {
      res.status(400).json({ success: false, error: error.message });
      return;
    }
    if (error instanceof PushDeviceConflictError) {
      res.status(409).json({ success: false, error: error.message });
      return;
    }
    next(error);
  }
});

/** GET /api/notifications/push-devices — dispositivos do próprio usuário, sem token. */
router.get('/push-devices', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { organizationId, id: userId } = (req as AuthRequest).user;
    const items = await pushDeviceService.listOwn(organizationId, userId);
    res.json({ success: true, data: { items } });
  } catch (error: any) {
    next(error);
  }
});

/** DELETE /api/notifications/push-devices — desregistro no logout, body { token }. */
router.delete('/push-devices', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { organizationId, id: userId } = (req as AuthRequest).user;
    const body = (req.body ?? {}) as Record<string, unknown>;
    const removed = await pushDeviceService.unregister(
      organizationId,
      userId,
      body.token as string,
    );
    if (!removed) {
      res
        .status(404)
        .json({ success: false, error: 'Dispositivo não encontrado para esta conta.' });
      return;
    }
    res.status(204).send();
  } catch (error: any) {
    if (error instanceof PushDeviceValidationError) {
      res.status(400).json({ success: false, error: error.message });
      return;
    }
    next(error);
  }
});

/** PATCH /api/notifications/push-devices/:deviceId — opt-out/lock screen do próprio aparelho. */
router.patch('/push-devices/:deviceId', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { organizationId, id: userId } = (req as AuthRequest).user;
    const body = (req.body ?? {}) as Record<string, unknown>;
    const ok = await pushDeviceService.updatePreferences(
      organizationId,
      userId,
      routeParam(req.params.deviceId, 'deviceId'),
      {
        enabled: typeof body.enabled === 'boolean' ? body.enabled : undefined,
        showBodyOnLockScreen:
          typeof body.showBodyOnLockScreen === 'boolean' ? body.showBodyOnLockScreen : undefined,
      },
    );
    if (!ok) {
      res
        .status(404)
        .json({ success: false, error: 'Dispositivo não encontrado para esta conta.' });
      return;
    }
    res.json({ success: true, data: { id: routeParam(req.params.deviceId, 'deviceId') } });
  } catch (error: any) {
    if (error instanceof PushDeviceValidationError) {
      res.status(400).json({ success: false, error: error.message });
      return;
    }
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
