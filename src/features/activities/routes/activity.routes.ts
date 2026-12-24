import { Router } from 'express';
import { activitySchema } from '../../../lib/zod.js';
import { container } from '../../../shared/di/container.js';
import { requireRole } from '../../../shared/middlewares/requireRole.js';
import { validateRequest } from '../../../shared/middlewares/validateRequest.js';
import { activitySnoozeSchema } from '../domain/activitySnoozeSchema.js';
import { activityUpdateSchema } from '../domain/activityUpdateSchema.js';
import type { ActivityController } from '../presentation/ActivityController.js';

const router = Router();
const writeRoles = requireRole(['ADMIN', 'GESTOR', 'CLOSER', 'SDR']);

router.get('/', (req, res, next) =>
  container.resolve<ActivityController>('ActivityController').getActivities(req, res, next),
);

router.post('/', writeRoles, validateRequest(activitySchema), (req, res, next) =>
  container.resolve<ActivityController>('ActivityController').createActivity(req, res, next),
);

// Sem `activitySchema.partial()`: o default de status vazava para o PUT e
// ressuscitava Concluída/Cancelada para Pendente (ver activityUpdateSchema).
router.put('/:id', writeRoles, validateRequest(activityUpdateSchema), (req, res, next) =>
  container.resolve<ActivityController>('ActivityController').updateActivity(req, res, next),
);

router.get('/reminders', (req, res, next) =>
  container.resolve<ActivityController>('ActivityController').getReminders(req, res, next),
);

router.get('/templates', (req, res, next) =>
  container.resolve<ActivityController>('ActivityController').getTemplates(req, res, next),
);

router.get('/feed.ics', (req, res, next) =>
  container.resolve<ActivityController>('ActivityController').getIcalFeed(req, res, next),
);

// Sem validateRequest, body sem `duration` caía no default silencioso do
// controller e adiava para amanhã (ver activitySnoozeSchema).
router.post('/:id/snooze', writeRoles, validateRequest(activitySnoozeSchema), (req, res, next) =>
  container.resolve<ActivityController>('ActivityController').snoozeActivity(req, res, next),
);

router.delete('/:id', requireRole(['ADMIN', 'GESTOR']), (req, res, next) =>
  container.resolve<ActivityController>('ActivityController').deleteActivity(req, res, next),
);

export const activityRoutes = router;
